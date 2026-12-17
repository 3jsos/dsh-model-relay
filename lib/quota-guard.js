/**
 * Magpie Codex quota guard for dsh-model-relay on DSH 0.3.0-rc.3.
 *
 * This module is self-contained (ESM, Node built-ins only). It:
 *  - reads the local Magpie quotas file read-only and computes an aggregate
 *    pool pressure snapshot for codex accounts;
 *  - persists the guard's own optional settings in a separate profile-scoped
 *    DSH storage domain (never in the relay config domain or Magpie files);
 *  - switches only sessions using this plugin's own managed relay presets and
 *    currently selecting a guarded provider to the fixed DeepSeek fallback.
 *
 * It never automatically upgrades a session back to a guarded provider unless
 * the opt-in autoRestore setting is enabled and this same guard can prove that
 * its own fallback is still in place, the quota reading has recovered on one
 * eligible account with fresh snapshots stable over time, and every safety
 * condition still holds. It never writes the Magpie file, and never logs
 * quotas, account identifiers, credentials or free-form user content.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { profileDomainName, Notice, CONFLICT_MESSAGE, canonical, fingerprint } from './store.js'
import { runtime as defaultRuntime } from './runtime.js'

export const GUARD_FORMAT = 1
export const GUARD_DOMAIN_VERSION = 1
export const GUARD_DOMAIN_SUFFIX = '_guard'
export const GUARD_STORAGE = 'profile'
export const QUOTA_FILE_MAX_BYTES = 2 * 1024 * 1024
export const GUARD_POLL_MS = 10000
export const GUARD_RESTORE_STABLE_MS = 60000
export const GUARD_RESTORE_MIN_SAMPLES = 2
export const GUARD_RESTORE_MAX_AGE_MS = 120000
export const GUARD_RESTORE_TIME_SKEW_MS = 5000
export const GUARDED_PROVIDERS = Object.freeze(['magpie-responses', 'magpie'])
export const GUARD_FALLBACK = Object.freeze({ provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' })
export const DEFAULT_GUARD_SETTINGS = Object.freeze({
  enabled: true,
  reserve5hPercent: 5,
  reserve7dPercent: 5,
  quotasPath: '~/.config/magpie/quotas.json',
  autoRestore: false,
})

const QUOTA_ERROR_CODES = new Set(['QUOTA', 'ACCOUNT_QUOTA'])
const SETTING_KEYS = ['enabled', 'reserve5hPercent', 'reserve7dPercent', 'quotasPath', 'autoRestore']
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/
const READ_ONLY_GUARD_MESSAGE = '配额守卫设置存储当前不可用，未保存任何设置，也不会自动切换模型。请检查 DSH 存储后重新加载插件。'
const WRITE_FAILED_MESSAGE = '无法将配额守卫设置写入 DSH 持久化存储，设置未保存。'
const STORE_READ_FAILED_MESSAGE = '配额守卫设置读取失败，当前为只读诊断，不会保存设置或自动切换模型。'
const UNSAFE_PATH_ISSUE = '配额文件路径不是安全的本地路径；无法按快照阈值回退（fail-open）。'

export class GuardSettingsError extends Error {
  constructor(message, code = 'INVALID_GUARD_SETTINGS') {
    super(message)
    this.name = 'GuardSettingsError'
    this.code = code
  }
}

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const isPlainRecord = value => {
  if (!isRecord(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}
const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value))

export function defaultGuardSettings() {
  return { ...DEFAULT_GUARD_SETTINGS }
}

function validReserve(value) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100
}

/** Reject UNC, namespace and device paths; only local filesystem paths are opened. */
export function isSafeLocalQuotasPath(value) {
  if (typeof value !== 'string') return false
  const text = value.replace(/^\s+/, '')
  if (text.startsWith('\\\\') || text.startsWith('//')) return false
  if (/^\\(?:\?\?|\.|Device(?:\\|$)|GLOBAL\?\?(?:\\|$))/i.test(text)) return false
  return true
}

function validQuotasPath(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 4096
    && value.trim().length > 0 && !CONTROL_CHARS.test(value) && isSafeLocalQuotasPath(value)
}

/**
 * Strict validation for settings arriving through RPC. The four legacy fields
 * are required; autoRestore is optional so older clients keep working and
 * defaults to false when absent. Unknown fields are rejected instead of being
 * stored. Errors never echo user-supplied values.
 */
export function validateGuardSettings(input) {
  if (!isPlainRecord(input)) throw new GuardSettingsError('配额守卫设置必须是对象。')
  for (const key of Object.keys(input)) {
    if (!SETTING_KEYS.includes(key)) throw new GuardSettingsError('配额守卫设置包含不支持的字段。')
  }
  for (const key of ['enabled', 'reserve5hPercent', 'reserve7dPercent', 'quotasPath']) {
    if (!Object.hasOwn(input, key)) throw new GuardSettingsError('配额守卫设置缺少必填字段。')
  }
  if (typeof input.enabled !== 'boolean') throw new GuardSettingsError('配额守卫设置的 enabled 必须为布尔值。')
  if (Object.hasOwn(input, 'autoRestore') && typeof input.autoRestore !== 'boolean') {
    throw new GuardSettingsError('配额守卫设置的 autoRestore 必须为布尔值。')
  }
  if (!validReserve(input.reserve5hPercent) || !validReserve(input.reserve7dPercent)) {
    throw new GuardSettingsError('配额守卫设置的保留百分比必须是 0 到 100 的整数。')
  }
  if (!validQuotasPath(input.quotasPath)) {
    throw new GuardSettingsError('配额守卫设置的配额文件路径必须是非空本地路径，不超过 4096 个字符且不含控制字符。')
  }
  return {
    enabled: input.enabled,
    reserve5hPercent: input.reserve5hPercent,
    reserve7dPercent: input.reserve7dPercent,
    quotasPath: input.quotasPath,
    autoRestore: input.autoRestore === true,
  }
}

/** Stored records may predate newer fields; missing fields migrate to defaults. */
function parseStoredSettings(raw) {
  if (raw === undefined) return defaultGuardSettings()
  if (!isPlainRecord(raw)) throw new Error('invalid guard settings')
  const settings = defaultGuardSettings()
  if (Object.hasOwn(raw, 'enabled')) {
    if (typeof raw.enabled !== 'boolean') throw new Error('invalid guard enabled')
    settings.enabled = raw.enabled
  }
  if (Object.hasOwn(raw, 'reserve5hPercent')) {
    if (!validReserve(raw.reserve5hPercent)) throw new Error('invalid guard 5h reserve')
    settings.reserve5hPercent = raw.reserve5hPercent
  }
  if (Object.hasOwn(raw, 'reserve7dPercent')) {
    if (!validReserve(raw.reserve7dPercent)) throw new Error('invalid guard 7d reserve')
    settings.reserve7dPercent = raw.reserve7dPercent
  }
  if (Object.hasOwn(raw, 'quotasPath')) {
    if (!validQuotasPath(raw.quotasPath)) throw new Error('invalid guard quotas path')
    settings.quotasPath = raw.quotasPath
  }
  if (Object.hasOwn(raw, 'autoRestore')) {
    if (typeof raw.autoRestore !== 'boolean') throw new Error('invalid guard autoRestore')
    settings.autoRestore = raw.autoRestore
  }
  return settings
}

export function parseGuardState(raw) {
  if (!isPlainRecord(raw)) throw new Error('invalid quota guard state')
  if (raw.format !== GUARD_FORMAT) throw new Error('unsupported quota guard state')
  const settings = parseStoredSettings(Object.hasOwn(raw, 'settings') ? raw.settings : undefined)
  return { format: GUARD_FORMAT, settings }
}

function createInitialState() {
  return { format: GUARD_FORMAT, settings: defaultGuardSettings() }
}

export function guardRevisionOf(state) {
  return fingerprint(canonical(state))
}

export function createGuardDomainSpec(domainName) {
  return {
    name: domainName,
    version: GUARD_DOMAIN_VERSION,
    layout: 'single',
    tables: {},
    global: {
      schema: { parse: raw => parseGuardState(raw) },
      initial: createInitialState(),
    },
  }
}

/** Expand a leading ~ (or ~/ / ~\\) to the current user's home directory; resolve relative paths. */
export function expandQuotasPath(value) {
  const text = typeof value === 'string' ? value : ''
  if (text === '~') return os.homedir()
  if (text.startsWith('~/') || text.startsWith('~\\')) {
    const segments = text.slice(2).split(/[\\/]+/).filter(segment => segment.length > 0)
    return path.join(os.homedir(), ...segments)
  }
  return path.resolve(text)
}

function reserveOrDefault(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100
    ? value
    : DEFAULT_GUARD_SETTINGS.reserve5hPercent
}

/** Parse one account's recognised windows from the same snapshot entry. */
function accountRemaining(entry) {
  if (!isPlainRecord(entry)) return null
  const quota = entry.quota
  if (!isPlainRecord(quota) || quota.held === true || !Array.isArray(quota.windows)) return null
  let remaining5h = null
  let remaining7d = null
  for (const window of quota.windows) {
    if (!isPlainRecord(window) || typeof window.name !== 'string') continue
    const name = window.name.trim().toLowerCase()
    const kind = name === '5 hours' ? '5h' : (name === '7 days' || name === 'weekly') ? '7d' : null
    if (kind === null) continue
    const used = window.used
    let remaining
    if (typeof used === 'number' && Number.isFinite(used) && used >= 0) {
      remaining = Math.max(0, 100 - used)
    } else if (typeof window.remaining === 'number' && Number.isFinite(window.remaining)
      && window.remaining >= 0 && window.remaining <= 100) {
      remaining = window.remaining
    } else {
      continue
    }
    if (kind === '5h') remaining5h = remaining5h === null ? remaining : Math.max(remaining5h, remaining)
    else remaining7d = remaining7d === null ? remaining : Math.max(remaining7d, remaining)
  }
  return { remaining5h, remaining7d }
}

/**
 * Recovery health is stricter than aggregate pressure: one single non-held
 * codex account must provide both recognised windows, each strictly above its
 * own reserve. Taking best5h from one account and best7d from another never
 * counts as recovered, and held/invalid entries never contribute.
 */
export function computeQuotaRecoveryHealth(quotas, settings = DEFAULT_GUARD_SETTINGS) {
  const reserve5h = reserveOrDefault(settings && settings.reserve5hPercent)
  const reserve7d = reserveOrDefault(settings && settings.reserve7dPercent)
  if (!isPlainRecord(quotas)) return false
  for (const key of Object.keys(quotas)) {
    if (!key.startsWith('codex/')) continue
    const remaining = accountRemaining(quotas[key])
    if (!remaining || remaining.remaining5h === null || remaining.remaining7d === null) continue
    if (remaining.remaining5h > reserve5h && remaining.remaining7d > reserve7d) return true
  }
  return false
}

/** Strict ISO-8601 datetime with an explicit zone; anything else is untrusted. */
function parseTrustedTime(value) {
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/.test(text)) return null
  const ms = Date.parse(text)
  return Number.isFinite(ms) ? ms : null
}

function accountTrustedUpdate(entry) {
  if (!isPlainRecord(entry) || !isPlainRecord(entry.quota)) return null
  // Actual Magpie snapshots carry quota.readAt (per-account read time) and an
  // entry.at timestamp. Prefer readAt; when the field exists its value must be
  // a valid ISO datetime. Only fall back to entry.at when readAt is absent.
  if (Object.hasOwn(entry.quota, 'readAt')) {
    const updatedAt = parseTrustedTime(entry.quota.readAt)
    return updatedAt === null ? null : { source: 'quota.readAt', updatedAt }
  }
  if (Object.hasOwn(entry, 'at')) {
    const updatedAt = parseTrustedTime(entry.at)
    return updatedAt === null ? null : { source: 'entry.at', updatedAt }
  }
  return null
}

/**
 * Healthy accounts with a trusted, parseable update time. The token is an
 * opaque hash so freshness state never retains or exposes account identifiers
 * or quota values. A snapshot without a usable time produces no candidate.
 */
function computeQuotaRecoveryCandidates(quotas, settings = DEFAULT_GUARD_SETTINGS) {
  const reserve5h = reserveOrDefault(settings && settings.reserve5hPercent)
  const reserve7d = reserveOrDefault(settings && settings.reserve7dPercent)
  const out = []
  if (!isPlainRecord(quotas)) return out
  for (const key of Object.keys(quotas)) {
    if (!key.startsWith('codex/')) continue
    const entry = quotas[key]
    const remaining = accountRemaining(entry)
    if (!remaining || remaining.remaining5h === null || remaining.remaining7d === null) continue
    if (!(remaining.remaining5h > reserve5h && remaining.remaining7d > reserve7d)) continue
    const trusted = accountTrustedUpdate(entry)
    if (!trusted) continue
    out.push({
      token: createHash('sha256').update(key, 'utf8').digest('hex').slice(0, 32),
      source: trusted.source,
      updatedAt: trusted.updatedAt,
    })
  }
  out.sort((left, right) => right.updatedAt - left.updatedAt || (left.token < right.token ? -1 : left.token > right.token ? 1 : 0))
  return out
}

/**
 * Pure pool-pressure calculation. Only codex/* accounts with a quota object,
 * quota.held !== true, and at least one recognisable valid used percentage
 * ("5 hours" -> 5h; "7 days" or "Weekly" -> 7d) are usable. best*Remaining are
 * the best (maximum) remaining percentages across accounts and may come from
 * different accounts. An unknown other window stays null and never triggers.
 * All codex accounts explicitly held => exhausted/no-usable. No codex account
 * at all, an empty file object, or no recognisable window data => reason
 * 'invalid' (over:false), so callers fail open with pressure:null and never
 * threshold-switch on unrecognised data.
 * Reasons: invalid | no-usable-codex-account | 5h-reserve | 7d-reserve | ok.
 */
export function computeQuotaPressure(quotas, settings = DEFAULT_GUARD_SETTINGS) {
  const reserve5h = reserveOrDefault(settings && settings.reserve5hPercent)
  const reserve7d = reserveOrDefault(settings && settings.reserve7dPercent)
  let codexAccounts = 0
  let heldAccounts = 0
  let accounts = 0
  let best5hRemaining = null
  let best7dRemaining = null

  if (isPlainRecord(quotas)) {
    for (const key of Object.keys(quotas)) {
      if (!key.startsWith('codex/')) continue
      codexAccounts += 1
      const entry = quotas[key]
      if (!isPlainRecord(entry)) continue
      const quota = entry.quota
      if (!isPlainRecord(quota)) continue
      if (quota.held === true) { heldAccounts += 1; continue }
      if (!Array.isArray(quota.windows)) continue
      let remaining5h = null
      let remaining7d = null
      for (const window of quota.windows) {
        if (!isPlainRecord(window) || typeof window.name !== 'string') continue
        const name = window.name.trim().toLowerCase()
        const kind = name === '5 hours' ? '5h' : (name === '7 days' || name === 'weekly') ? '7d' : null
        if (kind === null) continue
        // Magpie's Go JSON may omit used=0, so accept an explicit remaining
        // percentage when used is not a valid number (used takes precedence).
        const used = window.used
        let remaining
        if (typeof used === 'number' && Number.isFinite(used) && used >= 0) {
          remaining = Math.max(0, 100 - used)
        } else if (typeof window.remaining === 'number' && Number.isFinite(window.remaining)
          && window.remaining >= 0 && window.remaining <= 100) {
          remaining = window.remaining
        } else {
          continue
        }
        if (kind === '5h') remaining5h = remaining5h === null ? remaining : Math.max(remaining5h, remaining)
        else remaining7d = remaining7d === null ? remaining : Math.max(remaining7d, remaining)
      }
      if (remaining5h === null && remaining7d === null) continue
      accounts += 1
      if (remaining5h !== null) best5hRemaining = best5hRemaining === null ? remaining5h : Math.max(best5hRemaining, remaining5h)
      if (remaining7d !== null) best7dRemaining = best7dRemaining === null ? remaining7d : Math.max(best7dRemaining, remaining7d)
    }
  }

  if (accounts === 0) {
    // Only explicit held=true on every codex account means the pool is
    // exhausted. Missing/empty/unrecognisable data must never look exhausted.
    if (codexAccounts > 0 && heldAccounts === codexAccounts) {
      return { over: true, accounts: 0, best5hRemaining: null, best7dRemaining: null, reason: 'no-usable-codex-account' }
    }
    return { over: false, accounts: 0, best5hRemaining: null, best7dRemaining: null, reason: 'invalid' }
  }
  const over5h = best5hRemaining !== null && best5hRemaining <= reserve5h
  const over7d = best7dRemaining !== null && best7dRemaining <= reserve7d
  return {
    over: over5h || over7d,
    accounts,
    best5hRemaining,
    best7dRemaining,
    reason: over5h ? '5h-reserve' : over7d ? '7d-reserve' : 'ok',
  }
}

function quotaIssue(status, detail) {
  if (status === 'missing') return '未检测到 Magpie 配额文件；无法按快照阈值回退。'
  if (status === 'unreadable') return '无法读取 Magpie 配额文件；无法按快照阈值回退（fail-open）。'
  if (detail === 'too-large') return 'Magpie 配额文件超过 2 MB 上限；无法按快照阈值回退（fail-open）。'
  return 'Magpie 配额文件格式无效；无法按快照阈值回退（fail-open）。'
}

/**
 * Read a quota file read-only, bounded to 2 MB. options.readText is an optional
 * injected (absolutePath) => string reader used by tests; production uses the
 * real filesystem. Never throws: returns {status, quotas?, issue?}.
 */
function readQuotaFile(absolutePath, readText) {
  if (!isSafeLocalQuotasPath(absolutePath)) {
    return { status: 'invalid', issue: UNSAFE_PATH_ISSUE }
  }
  let text
  if (typeof readText === 'function') {
    try {
      text = readText(absolutePath)
    } catch (error) {
      const code = error && typeof error.code === 'string' ? error.code : ''
      const status = code === 'ENOENT' || code === 'ENOTDIR' ? 'missing' : 'unreadable'
      return { status, issue: quotaIssue(status) }
    }
    if (typeof text !== 'string') return { status: 'invalid', issue: quotaIssue('invalid') }
    if (Buffer.byteLength(text, 'utf8') > QUOTA_FILE_MAX_BYTES) {
      return { status: 'invalid', issue: quotaIssue('invalid', 'too-large') }
    }
  } else {
    let fd
    try {
      const flags = process.platform === 'win32'
        ? fs.constants.O_RDONLY
        : (fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK ?? 0))
      fd = fs.openSync(absolutePath, flags)
      const stat = fs.fstatSync(fd)
      if (!stat.isFile() || stat.size > QUOTA_FILE_MAX_BYTES) {
        const tooLarge = stat.isFile() && stat.size > QUOTA_FILE_MAX_BYTES
        return tooLarge
          ? { status: 'invalid', issue: quotaIssue('invalid', 'too-large') }
          : { status: 'unreadable', issue: quotaIssue('unreadable') }
      }
      const buffer = Buffer.allocUnsafe(Math.max(1, stat.size + 1))
      let total = 0
      while (total < buffer.length) {
        const read = fs.readSync(fd, buffer, total, buffer.length - total, null)
        if (read <= 0) break
        total += read
      }
      if (total > QUOTA_FILE_MAX_BYTES) {
        return { status: 'invalid', issue: quotaIssue('invalid', 'too-large') }
      }
      text = buffer.subarray(0, total).toString('utf8')
    } catch (error) {
      const code = error && typeof error.code === 'string' ? error.code : ''
      const status = code === 'ENOENT' || code === 'ENOTDIR' ? 'missing' : 'unreadable'
      return { status, issue: quotaIssue(status) }
    } finally {
      if (fd !== undefined) {
        try { fs.closeSync(fd) } catch {}
      }
    }
  }
  try {
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
    const parsed = JSON.parse(text)
    if (!isPlainRecord(parsed)) return { status: 'invalid', issue: quotaIssue('invalid') }
    return { status: 'ok', quotas: parsed }
  } catch {
    return { status: 'invalid', issue: quotaIssue('invalid') }
  }
}

const storageFailure = error => {
  const code = typeof error?.code === 'string' && /^[a-z][a-z0-9-]{0,40}$/.test(error.code) ? error.code : 'unavailable'
  return '配额守卫持久化存储不可用（' + code + '），当前为只读诊断，不会保存设置或自动切换。'
}

/**
 * One open guard settings store. Reads are synchronous from the domain value;
 * writes are serialized, revision-checked and applied atomically through
 * domain.global.set. Storage failure yields a read-only in-memory default.
 */
export class GuardStore {
  constructor({ domain = null, initial, canSave, issue = '', domainName = null }) {
    this.domain = domain
    this.domainName = domainName
    this.canSave = Boolean(canSave && domain)
    this.issue = issue
    this.closed = false
    this.memory = parseGuardState(initial)
    this.queue = Promise.resolve()
  }

  _current() {
    if (this.closed) throw new Error('closed')
    if (!this.domain) return parseGuardState(this.memory)
    return parseGuardState(this.domain.global.get())
  }

  view() {
    let state
    try {
      state = this._current()
    } catch {
      state = this.memory
      if (!this.closed && this.domain) {
        this.canSave = false
        this.issue = STORE_READ_FAILED_MESSAGE
      }
    }
    return {
      settings: { ...state.settings },
      revision: guardRevisionOf(state),
      canSave: Boolean(this.canSave && this.domain && !this.closed),
      storage: GUARD_STORAGE,
      issue: this.closed ? READ_ONLY_GUARD_MESSAGE : this.issue,
    }
  }

  _enqueue(job) {
    const run = this.queue.then(job, job)
    this.queue = run.then(() => {}, () => {})
    return run
  }

  async save(settings, expectedRevision) {
    const clean = validateGuardSettings(settings)
    // Older clients submit only the four legacy fields. Their omission of
    // autoRestore means "not managed by this client", not "turn it off":
    // preserve an already-enabled autoRestore instead of silently disabling it.
    const legacyAutoRestore = isPlainRecord(settings) && !Object.hasOwn(settings, 'autoRestore')
    if (typeof expectedRevision !== 'string' || expectedRevision.length === 0) {
      throw new GuardSettingsError('缺少有效的配额守卫设置版本，请重新载入后再保存。')
    }
    return this._enqueue(async () => {
      if (!this.canSave || !this.domain || this.closed) throw new Notice(READ_ONLY_GUARD_MESSAGE)
      let current
      try {
        current = this._current()
      } catch {
        this.canSave = false
        this.issue = STORE_READ_FAILED_MESSAGE
        throw new Notice(READ_ONLY_GUARD_MESSAGE)
      }
      if (guardRevisionOf(current) !== expectedRevision) throw new Notice(CONFLICT_MESSAGE)
      const effective = legacyAutoRestore && current.settings.autoRestore === true
        ? { ...clean, autoRestore: true }
        : clean
      const next = { format: GUARD_FORMAT, settings: effective }
      try {
        await this.domain.global.set(next)
      } catch {
        this.canSave = false
        this.issue = '配额守卫设置写入失败，已停止继续保存；请重新载入并检查 DSH 存储。'
        throw new Notice(WRITE_FAILED_MESSAGE)
      }
      return this.view()
    })
  }

  async close() {
    if (this.closed) return
    try { await this.queue } catch {}
    this.closed = true
    if (this.domain && typeof this.domain.close === 'function') {
      try { await this.domain.close() } catch {}
    }
  }
}

export async function openGuardStore(ctx, options = {}) {
  const domainName = options.domainName ?? (profileDomainName(ctx) + GUARD_DOMAIN_SUFFIX)
  const initial = createInitialState()
  let facility
  try {
    facility = typeof ctx?.get === 'function' ? ctx.get('storageDomain') : ctx?.storageDomain
  } catch {
    facility = undefined
  }
  if (!facility || typeof facility.open !== 'function') {
    return new GuardStore({
      initial,
      canSave: false,
      domainName,
      issue: '未检测到 DSH 持久化存储服务（storageDomain），配额守卫为只读诊断，不会保存设置或自动切换。',
    })
  }
  let domain
  try {
    domain = await facility.open(createGuardDomainSpec(domainName))
    if (!domain || typeof domain.global?.get !== 'function' || typeof domain.global?.set !== 'function') {
      throw new Error('invalid guard storage domain')
    }
    const state = parseGuardState(domain.global.get())
    return new GuardStore({ domain, initial: state, canSave: true, issue: '', domainName })
  } catch (error) {
    if (domain && typeof domain.close === 'function') {
      try { await domain.close() } catch {}
    }
    return new GuardStore({ initial, canSave: false, domainName, issue: storageFailure(error) })
  }
}

function sanitizeSelection(raw) {
  if (!isRecord(raw) || typeof raw.provider !== 'string' || !raw.provider || typeof raw.model !== 'string' || !raw.model) return null
  const selection = { provider: raw.provider, model: raw.model }
  if (typeof raw.reasoningEffort === 'string' && raw.reasoningEffort) selection.reasoningEffort = raw.reasoningEffort
  return selection
}

/**
 * Create and start the quota guard. The returned controller is intentionally
 * defensive: listeners, polling, file reads, storage and model switches never
 * throw into the agent pipeline. The guard is active only for agents whose
 * current preset is one of this plugin's own managed relay presets.
 */
export async function createQuotaGuard(ctx, options = {}) {
  let runtime
  try {
    runtime = options.runtime ?? defaultRuntime(ctx)
  } catch {
    runtime = null
  }
  const now = typeof options.now === 'function' ? options.now : Date.now
  const readText = typeof options.readText === 'function' ? options.readText : undefined
  const pollMs = Number.isFinite(options.pollMs) && options.pollMs >= 0 ? Math.floor(options.pollMs) : GUARD_POLL_MS
  const timers = options.timers ?? { setInterval: globalThis.setInterval, clearInterval: globalThis.clearInterval }

  let store
  try {
    store = options.store ?? await openGuardStore(ctx)
    if (!store || typeof store.view !== 'function' || typeof store.save !== 'function' || typeof store.close !== 'function') {
      throw new Error('invalid guard store')
    }
  } catch {
    store = new GuardStore({ initial: createInitialState(), canSave: false, issue: STORE_READ_FAILED_MESSAGE })
  }

  let disposed = false
  let lastSwitch = null
  let lastRestore = null
  let timer = null
  const disposers = []
  /** Per-agent explicit backup chain memory for error rotation; never persisted. */
  const agentChains = new Map()
  /** Per-agent downgrade records eligible for the opt-in autoRestore; never persisted. */
  const recoveries = new Map()

  function service(serviceName) {
    try {
      if (typeof ctx?.get === 'function') return ctx.get(serviceName)
      return ctx ? ctx[serviceName] : undefined
    } catch {
      return undefined
    }
  }

  function agentList() {
    try {
      const agents = service('agents')
      const list = agents && typeof agents.list === 'function' ? agents.list() : []
      return Array.isArray(list) ? list : []
    } catch {
      return []
    }
  }

  function providerInfo() {
    const llm = service('llm')
    if (!llm || typeof llm.listProviders !== 'function') return { known: false, ids: new Set() }
    try {
      const list = llm.listProviders()
      if (!Array.isArray(list)) return { known: false, ids: new Set() }
      const ids = new Set()
      for (const item of list) {
        const id = typeof item === 'string' ? item : item && typeof item.id === 'string' ? item.id : undefined
        if (id) ids.add(id)
      }
      return { known: true, ids }
    } catch {
      return { known: false, ids: new Set() }
    }
  }

  function fallbackAvailability() {
    const info = providerInfo()
    return { known: info.known, available: info.known && info.ids.has(GUARD_FALLBACK.provider) }
  }

  function managedPresetFor(agent) {
    if (!agent || !runtime || typeof runtime.managedPresetFor !== 'function') return null
    try {
      const id = runtime.managedPresetFor(agent)
      return typeof id === 'string' && id ? id : null
    } catch {
      return null
    }
  }

  function currentSelectionOf(agent) {
    try {
      if (!agent || !agent.model || typeof agent.model.current !== 'function') return null
      return sanitizeSelection(agent.model.current())
    } catch {
      return null
    }
  }

  function selectionKey(selection) {
    if (!selection) return ''
    return JSON.stringify([selection.provider, selection.model, selection.reasoningEffort ?? null])
  }

  function agentKeyOf(agent) {
    const id = agent && agent.id
    return id === undefined || id === null ? null : String(id)
  }

  function isProviderRegistered(provider) {
    const info = providerInfo()
    return Boolean(info.known && info.ids.has(provider))
  }

  function roleChainFor(agent, current) {
    if (!runtime || typeof runtime.fallbackChainFor !== 'function') return null
    try {
      const result = runtime.fallbackChainFor(agent, current)
      if (!result || !Array.isArray(result.chain)) return null
      const chain = []
      const seen = new Set()
      for (const item of result.chain) {
        const selection = sanitizeSelection(item)
        if (!selection) continue
        const key = selectionKey(selection)
        if (seen.has(key)) continue
        seen.add(key)
        chain.push(selection)
      }
      if (chain.length === 0) return null
      return { slot: typeof result.slot === 'string' ? result.slot : null, chain }
    } catch {
      return null
    }
  }

  function activeChainRecord(agent, preset, current) {
    const key = agentKeyOf(agent)
    if (!key) return null
    const record = agentChains.get(key)
    if (!record) return null
    const currentKey = selectionKey(current)
    if (record.preset !== preset || selectionKey(record.lastSelection) !== currentKey
      || !record.chain.some(item => selectionKey(item) === currentKey)) {
      agentChains.delete(key)
      return null
    }
    return record
  }

  function resolveRoleChain(agent, preset, current) {
    const record = activeChainRecord(agent, preset, current)
    if (record) return { slot: record.slot, chain: record.chain.map(item => ({ ...item })), remembered: true }
    const info = roleChainFor(agent, current)
    return info ? { slot: info.slot, chain: info.chain, remembered: false } : null
  }

  /** Backups after the current chain entry; the main route is never a backup candidate. */
  function backupCandidates(chain, current) {
    if (!Array.isArray(chain) || chain.length <= 1) return []
    const currentKey = selectionKey(current)
    let index = -1
    for (let i = 1; i < chain.length; i += 1) {
      if (selectionKey(chain[i]) === currentKey) { index = i; break }
    }
    if (index >= 0) return chain.slice(index + 1)
    // Current selection is the main route or an external/manual choice: try the
    // explicit backup chain from its first entry, never the old fixed default.
    return chain.slice(1)
  }

  function rememberSwitch(agent, preset, chain, slot, candidate, current) {
    const key = agentKeyOf(agent)
    if (!key) return
    const candidateKey = selectionKey(candidate)
    const index = chain.findIndex(item => selectionKey(item) === candidateKey)
    const tried = chain.slice(0, index >= 0 ? index + 1 : chain.length).map(selectionKey)
    if (!tried.includes(candidateKey)) tried.push(candidateKey)
    if (current) {
      const currentKey = selectionKey(current)
      if (!tried.includes(currentKey)) tried.unshift(currentKey)
    }
    agentChains.set(key, {
      preset,
      slot: slot ?? null,
      chain: chain.map(item => ({ ...item })),
      lastSelection: { ...candidate },
      tried,
    })
  }

  /** Only fixed guarded providers' codex/* routes are eligible (magpie also routes deepseek/*). */
  function isGuardedSelection(selection) {
    return Boolean(selection && GUARDED_PROVIDERS.includes(selection.provider)
      && typeof selection.model === 'string' && selection.model.startsWith('codex/'))
  }

  /**
   * Anchor the session's durable model/selection log. DSH records no actor or
   * origin on these events, so authorship cannot be attributed; instead we
   * remember the exact count and last entry right after this guard's own
   * successful select. Any later extra entry (including an external change
   * that was later reverted to the same route) invalidates the recovery.
   */
  function selectionAnchorOf(agent) {
    try {
      if (!agent || !agent.session || typeof agent.session.snapshotEvents !== 'function') return null
      const events = agent.session.snapshotEvents()
      if (!Array.isArray(events)) return null
      let count = 0
      let lastKey = ''
      for (const event of events) {
        if (!event || event.type !== 'model/selection') continue
        count += 1
        const selection = sanitizeSelection(event.data)
        lastKey = selection ? selectionKey(selection) : ''
      }
      return { count, lastKey }
    } catch {
      return null
    }
  }

  function anchorMatches(agent, anchor) {
    if (!anchor) return false
    const current = selectionAnchorOf(agent)
    return Boolean(current && current.count === anchor.count && current.lastKey === anchor.lastKey)
  }

  function anchorAdvancedFor(anchor, history, selection) {
    if (!anchor || !history) return false
    // Test doubles whose select() does not append a session event leave the
    // anchor unchanged. Real DSH appends exactly one model/selection event.
    if (history.count === anchor.count && history.lastKey === anchor.lastKey) return true
    return history.count === anchor.count + 1 && history.lastKey === selectionKey(selection)
  }

  function chainFingerprint(role) {
    if (!role || !Array.isArray(role.chain)) return 'none'
    return JSON.stringify([role.slot ?? null, role.chain.map(item => selectionKey(item))])
  }

  function guardPolicyKey(settings) {
    return JSON.stringify([
      settings.enabled === true,
      settings.reserve5hPercent,
      settings.reserve7dPercent,
      settings.quotasPath,
      settings.autoRestore === true,
    ])
  }

  function costPolicyFingerprint() {
    try {
      if (!runtime || typeof runtime.costPolicy !== 'function') return 'na'
      const policy = runtime.costPolicy()
      return policy === null || policy === undefined ? 'none' : JSON.stringify(policy)
    } catch {
      return 'error'
    }
  }

  function isLiveAgent(agent) {
    try {
      const list = agentList()
      return Array.isArray(list) && list.includes(agent)
    } catch {
      return false
    }
  }

  function sampleNow() {
    try {
      const value = now()
      return typeof value === 'number' && Number.isFinite(value) ? value : null
    } catch {
      return null
    }
  }

  function resetStability(record) {
    record.healthySince = null
    record.lastSampleAt = null
    record.samples = 0
  }

  function dropRecovery(key) {
    if (key) recoveries.delete(key)
  }

  /** Record (or extend) a recovery only after this guard's own select succeeded. */
  function registerRecovery(agent, preset, from, to, role, evaluation) {
    const key = agentKeyOf(agent)
    if (!key || disposed) return
    const settings = evaluation && evaluation.settings ? evaluation.settings : null
    if (!settings || settings.autoRestore !== true) { dropRecovery(key); return }
    const policyKey = guardPolicyKey(settings)
    const costKey = costPolicyFingerprint()
    const chainKey = chainFingerprint(role)
    const historyNow = selectionAnchorOf(agent)
    if (!historyNow) { dropRecovery(key); return }
    const existing = recoveries.get(key)
    let original = null
    if (existing && existing.agent === agent && existing.preset === preset
      && selectionKey(existing.fallback) === selectionKey(from)
      && existing.policyKey === policyKey && existing.costPolicyKey === costKey
      && existing.chainKey === chainKey
      && anchorAdvancedFor(existing.anchor, historyNow, to)) {
      original = { ...existing.original }
    }
    if (!original && isGuardedSelection(from)) original = { ...from }
    if (!original) { dropRecovery(key); return }
    const downgradedAt = sampleNow()
    if (downgradedAt === null) { dropRecovery(key); return }
    recoveries.set(key, {
      agent,
      preset,
      original,
      fallback: { ...to },
      chainKey,
      policyKey,
      costPolicyKey: costKey,
      anchor: historyNow,
      downgradedAt,
      accountToken: null,
      timestampSource: null,
      watermarks: new Map(),
      healthySince: null,
      lastSampleAt: null,
      samples: 0,
      restoring: false,
    })
  }

  /**
   * Verify safety and accumulate freshness state from one evaluation. The route
   * is only changed when allowSelect is true, which is reserved for the
   * agent/pre-step safe boundary. Poll/status evaluations may accumulate health
   * but never call agent.model.select.
   */
  function maybeRestore(agent, evaluation, allowSelect = false) {
    if (disposed || !agent) return false
    const key = agentKeyOf(agent)
    if (!key) return false
    const record = recoveries.get(key)
    if (!record) return false
    if (record.agent !== agent) { dropRecovery(key); return false }
    if (record.restoring) return false
    let preset
    try { preset = managedPresetFor(agent) } catch { preset = null }
    if (!preset || preset !== record.preset) { dropRecovery(key); return false }
    if (!isLiveAgent(agent)) { dropRecovery(key); return false }
    const current = currentSelectionOf(agent)
    if (!current || selectionKey(current) !== selectionKey(record.fallback)) { dropRecovery(key); return false }
    if (!anchorMatches(agent, record.anchor)) { dropRecovery(key); return false }
    const settings = evaluation && evaluation.settings ? evaluation.settings : null
    if (!settings || settings.autoRestore !== true || settings.enabled !== true
      || guardPolicyKey(settings) !== record.policyKey) { dropRecovery(key); return false }
    if (costPolicyFingerprint() !== record.costPolicyKey) { dropRecovery(key); return false }
    const role = roleChainFor(agent, current)
    if (chainFingerprint(role) !== record.chainKey) { dropRecovery(key); return false }
    const providers = providerInfo()
    if (!providers.known) { resetStability(record); return false }
    if (!providers.ids.has(record.original.provider)) { dropRecovery(key); return false }
    if (selectionKey(record.original) === selectionKey(current)) { dropRecovery(key); return false }
    const candidates = evaluation && Array.isArray(evaluation.recoveryCandidates) ? evaluation.recoveryCandidates : null
    const healthy = Boolean(evaluation && evaluation.status === 'ok' && evaluation.pressure
      && evaluation.pressure.over === false && candidates && candidates.length > 0)
    if (!healthy) { resetStability(record); return false }
    let chosen = null
    if (record.accountToken !== null) {
      const sameAccount = candidates.find(candidate => candidate && candidate.token === record.accountToken)
      if (!sameAccount || sameAccount.source !== record.timestampSource) {
        // The bound account is no longer healthy/trusted, or its timestamp
        // field disappeared. Do not splice another account into the same
        // stability sequence; start over conservatively.
        record.accountToken = null
        record.timestampSource = null
        resetStability(record)
        return false
      }
      chosen = sameAccount
    } else {
      chosen = candidates[0]
      if (!chosen || typeof chosen.token !== 'string' || typeof chosen.updatedAt !== 'number'
        || !Number.isFinite(chosen.updatedAt) || (chosen.source !== 'quota.readAt' && chosen.source !== 'entry.at')) {
        resetStability(record)
        return false
      }
      record.accountToken = chosen.token
      record.timestampSource = chosen.source
      resetStability(record)
    }
    const at = sampleNow()
    if (at === null) { resetStability(record); return false }
    const updatedAt = chosen.updatedAt
    const downgradedAt = record.downgradedAt
    if (typeof updatedAt !== 'number' || !Number.isFinite(updatedAt)
      || typeof downgradedAt !== 'number' || !Number.isFinite(downgradedAt)) { resetStability(record); return false }
    // The account's trusted update time must originate after (or at) this
    // guard's downgrade, must not be far in the future, and must not be stale
    // relative to this observation. A pre-existing old healthy snapshot cannot
    // become fresh just because the file was copied/reordered/touched.
    if (updatedAt + GUARD_RESTORE_TIME_SKEW_MS < downgradedAt) { resetStability(record); return false }
    if (updatedAt > at + GUARD_RESTORE_TIME_SKEW_MS) { resetStability(record); return false }
    if (at - updatedAt > GUARD_RESTORE_MAX_AGE_MS) { resetStability(record); return false }
    if (record.lastSampleAt !== null && at < record.lastSampleAt) resetStability(record)
    const highWater = record.watermarks.has(chosen.token) ? record.watermarks.get(chosen.token) : null
    if (highWater !== null && updatedAt <= highWater) {
      // Same or older trusted account update time: not a fresh sample. An
      // older snapshot regression also clears any accumulated stability.
      if (updatedAt < highWater) resetStability(record)
    } else {
      if (record.healthySince === null || record.lastSampleAt === null) {
        record.healthySince = at
        record.lastSampleAt = at
        record.samples = 1
      } else {
        record.samples += 1
        record.lastSampleAt = at
      }
      record.watermarks.set(chosen.token, updatedAt)
    }
    const stable = record.samples >= GUARD_RESTORE_MIN_SAMPLES
      && record.healthySince !== null && record.lastSampleAt !== null
      // Measure the stable window between the first and the last FRESH account
      // sample observations, never from the current wall clock. Re-reading the
      // same latest snapshot at t=60s must not turn a 1s-old sequence stable.
      && record.lastSampleAt - record.healthySince >= GUARD_RESTORE_STABLE_MS
    if (!stable) return false
    // A poll or status observation may make the candidate ready, but only the
    // pre-step safe boundary is allowed to actually change the selection.
    if (allowSelect !== true) return false
    // Final synchronous re-verification immediately before mutating the route.
    const finalCurrent = currentSelectionOf(agent)
    if (!finalCurrent || selectionKey(finalCurrent) !== selectionKey(record.fallback)) { dropRecovery(key); return false }
    if (!anchorMatches(agent, record.anchor)) { dropRecovery(key); return false }
    if (!isLiveAgent(agent)) { dropRecovery(key); return false }
    if (!isProviderRegistered(record.original.provider)) { dropRecovery(key); return false }
    if (chainFingerprint(roleChainFor(agent, finalCurrent)) !== record.chainKey) { dropRecovery(key); return false }
    if (costPolicyFingerprint() !== record.costPolicyKey) { dropRecovery(key); return false }
    record.restoring = true
    dropRecovery(key)
    try {
      if (!agent.model || typeof agent.model.select !== 'function') return false
      agent.model.select({ ...record.original })
    } catch {
      return false
    }
    const after = currentSelectionOf(agent)
    if (!after || selectionKey(after) !== selectionKey(record.original)) return false
    lastRestore = {
      at: timestamp(),
      from: { ...record.fallback },
      to: { ...record.original },
      reason: 'quota-recovered',
    }
    return true
  }

  function eligibleSelectionOf(agent) {
    if (!managedPresetFor(agent)) return null
    const current = currentSelectionOf(agent)
    return isGuardedSelection(current) ? current : null
  }

  function evaluate() {
    let storeView
    try {
      storeView = store.view()
    } catch {
      storeView = { settings: defaultGuardSettings(), revision: guardRevisionOf(createInitialState()), canSave: false, issue: STORE_READ_FAILED_MESSAGE }
    }
    const settings = { ...storeView.settings }
    const base = {
      settings,
      revision: storeView.revision,
      canSave: Boolean(storeView.canSave),
      storageAvailable: Boolean(storeView.canSave),
    }
    if (!storeView.canSave) {
      return { ...base, status: 'storage-unavailable', issue: storeView.issue || READ_ONLY_GUARD_MESSAGE, pressure: null }
    }
    if (!settings.enabled) {
      return { ...base, status: 'disabled', issue: '', pressure: null }
    }
    // Validate the raw configured spelling before any tilde/relative expansion:
    // an unsafe Windows-style form must not become a harmless POSIX-relative
    // path just because it was resolved on Linux/macOS.
    const unsafePath = { ...base, status: 'invalid', issue: UNSAFE_PATH_ISSUE, pressure: null }
    if (typeof settings.quotasPath !== 'string' || !isSafeLocalQuotasPath(settings.quotasPath)) return unsafePath
    const absolutePath = expandQuotasPath(settings.quotasPath)
    if (!isSafeLocalQuotasPath(absolutePath)) return unsafePath
    const read = readQuotaFile(absolutePath, readText)
    if (read.status !== 'ok') {
      return { ...base, status: read.status, issue: read.issue || quotaIssue(read.status), pressure: null }
    }
    const pressure = computeQuotaPressure(read.quotas, settings)
    if (pressure.reason === 'invalid') {
      return { ...base, status: 'invalid', issue: 'Magpie 配额文件中没有可识别的 Codex 窗口数据；无法按快照阈值回退，不按耗尽处理（fail-open）。', pressure: null }
    }
    let issue = ''
    if (pressure.over) {
      const availability = fallbackAvailability()
      if (!availability.known) {
        issue = '无法确认默认兜底提供商 deepseek-account 是否已注册；未配置备选的角色不会回退，已配置可用备选的角色仍会按备选切换。'
      } else if (!availability.available) {
        issue = '已达到切换阈值，但默认兜底提供商 deepseek-account 未注册；未配置备选的角色不会回退，已配置可用备选的角色仍会按备选切换。'
      }
    }
    return {
      ...base,
      status: 'ok',
      issue,
      pressure,
      recoveryHealthy: computeQuotaRecoveryHealth(read.quotas, settings),
      recoveryCandidates: computeQuotaRecoveryCandidates(read.quotas, settings),
    }
  }

  function timestamp() {
    try {
      return new Date(now()).toISOString()
    } catch {
      try { return new Date().toISOString() } catch { return '' }
    }
  }

  function attemptSwitch(agent, evaluation, forced = false) {
    if (disposed || !evaluation) return false
    if (!evaluation.canSave || !evaluation.settings.enabled) return false
    if (!forced) {
      if (evaluation.status !== 'ok' || !evaluation.pressure || evaluation.pressure.over !== true) return false
    }
    const preset = managedPresetFor(agent)
    if (!preset) return false
    const current = currentSelectionOf(agent)
    if (!current) return false
    if (!forced && !isGuardedSelection(current)) return false
    const role = resolveRoleChain(agent, preset, current)
    const chain = role ? role.chain : null
    const explicitBackups = Array.isArray(chain) && chain.length > 1
    const trySelect = (candidate) => {
      if (!candidate || selectionKey(candidate) === selectionKey(current)) return false
      if (!isProviderRegistered(candidate.provider)) return false
      if (!forced && isGuardedSelection(candidate)) return false
      try {
        if (!agent.model || typeof agent.model.select !== 'function') return false
        agent.model.select({ ...candidate })
        return true
      } catch {
        return false
      }
    }
    if (explicitBackups) {
      for (const candidate of backupCandidates(chain, current)) {
        if (!trySelect(candidate)) continue
        rememberSwitch(agent, preset, chain, role.slot, candidate, current)
        lastSwitch = {
          at: timestamp(),
          from: { ...current },
          to: { ...candidate },
          reason: forced ? 'quota-error' : evaluation.pressure.reason,
          forced: Boolean(forced),
        }
        registerRecovery(agent, preset, current, candidate, role, evaluation)
        return true
      }
      // This slot has explicit backups: never append or fall through to the old fixed default.
      return false
    }
    // No explicit backups: preserve beta2 fixed fallback for guarded Magpie codex selections only.
    if (!isGuardedSelection(current)) return false
    const fallback = { ...GUARD_FALLBACK }
    if (!isProviderRegistered(fallback.provider)) return false
    try {
      if (!agent.model || typeof agent.model.select !== 'function') return false
      agent.model.select({ ...fallback })
    } catch {
      return false
    }
    lastSwitch = {
      at: timestamp(),
      from: { ...current },
      to: { ...fallback },
      reason: forced ? 'quota-error' : evaluation.pressure.reason,
      forced: Boolean(forced),
    }
    registerRecovery(agent, preset, current, fallback, role, evaluation)
    return true
  }

  function evaluateAndGuardAgent(agent, allowRestore = false) {
    if (disposed || !agent) return false
    // Cheap checks first: sessions outside our managed presets, not on a
    // codex/* route, and without a pending recovery never read the quota file
    // on every step.
    const preset = managedPresetFor(agent)
    if (!preset) return false
    const key = agentKeyOf(agent)
    const hasRecovery = Boolean(key && recoveries.has(key))
    const current = currentSelectionOf(agent)
    const guarded = isGuardedSelection(current)
    if (!guarded && !hasRecovery) return false
    try {
      const settingsView = store.view()
      if (!settingsView.canSave || !settingsView.settings.enabled) return false
    } catch {
      return false
    }
    const evaluation = evaluate()
    if (guarded && evaluation.status === 'ok' && evaluation.pressure && evaluation.pressure.over === true) {
      if (attemptSwitch(agent, evaluation, false)) return true
    }
    if (hasRecovery) return maybeRestore(agent, evaluation, allowRestore)
    return false
  }

  function refresh() {
    if (disposed) return view()
    let evaluation
    try {
      // One quota file read for the whole refresh, shared by every candidate.
      evaluation = evaluate()
      const liveAgents = agentList()
      if (evaluation.canSave && evaluation.settings.enabled) {
        if (evaluation.status === 'ok' && evaluation.pressure && evaluation.pressure.over === true) {
          for (const agent of liveAgents) {
            if (disposed) break
            try { attemptSwitch(agent, evaluation, false) } catch {}
          }
        }
        for (const agent of liveAgents) {
          if (disposed) break
          try {
            const key = agentKeyOf(agent)
            if (key && recoveries.has(key)) maybeRestore(agent, evaluation, false)
          } catch {}
        }
      }
      for (const [key, record] of [...recoveries]) {
        if (!record || !liveAgents.includes(record.agent)) recoveries.delete(key)
      }
    } catch {
      // Guard failures are diagnostics only; never interrupt the host or agents.
      evaluation = unavailableEvaluation()
    }
    return snapshotFrom(evaluation)
  }

  function handleRequestError(payload, next) {
    try {
      if (!disposed && payload) {
        const failure = payload.failure
        const code = failure && typeof failure.code === 'string' ? failure.code : ''
        const aborted = payload.aborted === true || Boolean(payload.signal && payload.signal.aborted === true)
        if (!aborted && QUOTA_ERROR_CODES.has(code)) {
          const agent = payload.agent
          const preset = managedPresetFor(agent)
          const current = preset ? currentSelectionOf(agent) : null
          // Only act on a fresh error for the provider currently selected; stale
          // errors after a switch must continue the normal retry chain.
          if (preset && current && typeof payload.provider === 'string' && payload.provider === current.provider) {
            let settingsView
            try { settingsView = store.view() } catch { settingsView = null }
            if (settingsView && settingsView.canSave && settingsView.settings.enabled) {
              let switched = false
              try {
                switched = attemptSwitch(agent, { canSave: true, settings: settingsView.settings }, true)
              } catch {
                switched = false
              }
              if (switched) return undefined
            }
          }
        }
      }
    } catch {
      // Fall through to the normal retry chain.
    }
    return typeof next === 'function' ? next() : undefined
  }

  function register(eventName, handler, eventOptions) {
    try {
      if (typeof ctx?.on !== 'function') return
      const off = eventOptions === undefined ? ctx.on(eventName, handler) : ctx.on(eventName, handler, eventOptions)
      if (typeof off === 'function') disposers.push(off)
      else if (off && typeof off.dispose === 'function') disposers.push(() => off.dispose())
    } catch {
      // A missing event service disables only that trigger.
    }
  }

  function unavailableEvaluation() {
    return {
      settings: defaultGuardSettings(),
      revision: guardRevisionOf(createInitialState()),
      canSave: false,
      status: 'storage-unavailable',
      issue: STORE_READ_FAILED_MESSAGE,
      pressure: null,
    }
  }

  function snapshotFrom(evaluation) {
    return {
      settings: { ...evaluation.settings },
      revision: evaluation.revision,
      canSave: evaluation.canSave,
      guardedProviders: [...GUARDED_PROVIDERS],
      fallback: { ...GUARD_FALLBACK },
      status: evaluation.status,
      issue: evaluation.issue,
      pressure: evaluation.pressure ? { ...evaluation.pressure } : null,
      lastSwitch: lastSwitch ? clone(lastSwitch) : null,
      lastRestore: lastRestore ? clone(lastRestore) : null,
      pendingRestores: recoveries.size,
    }
  }

  function view() {
    let evaluation
    try {
      evaluation = evaluate()
    } catch {
      evaluation = unavailableEvaluation()
    }
    return snapshotFrom(evaluation)
  }

  async function save(settings, expectedRevision) {
    let before = null
    try { before = JSON.stringify(store.view().settings) } catch { before = null }
    try {
      await store.save(settings, expectedRevision)
    } catch (error) {
      if (error instanceof Notice) throw error
      if (error instanceof GuardSettingsError) throw new Notice(error.message)
      throw new Notice(WRITE_FAILED_MESSAGE)
    }
    // Any guard policy/settings change invalidates pending auto-restores; the
    // caller must observe a new downgrade under the new settings.
    let changed = true
    try { changed = before === null || before !== JSON.stringify(store.view().settings) } catch { changed = true }
    if (changed) recoveries.clear()
    // Apply the new enabled/threshold settings to live managed sessions now.
    return refresh()
  }

  async function dispose() {
    if (disposed) return
    disposed = true
    if (timer !== null) {
      try {
        if (timers && typeof timers.clearInterval === 'function') timers.clearInterval(timer)
        else clearInterval(timer)
      } catch {}
      timer = null
    }
    for (const off of disposers.splice(0).reverse()) {
      try {
        const result = typeof off === 'function' ? off() : undefined
        if (result && typeof result.then === 'function') await result
      } catch {}
    }
    try { await store.close() } catch {}
    agentChains.clear()
    recoveries.clear()
    lastSwitch = null
    lastRestore = null
  }

  // Not prepended: guard.js binds new-session/managed presets on
  // agent/created, agent/status and agent/pre-step with prepend, so those run
  // before this evaluation. The quota guard only ever sees an already bound
  // selection and never overrides the first-bind step.
  register('agent/created', payload => {
    try { if (!disposed && payload && payload.agent) evaluateAndGuardAgent(payload.agent) } catch {}
  })
  register('agent/status', payload => {
    try {
      if (!disposed && payload && payload.status === 'running' && payload.agent) evaluateAndGuardAgent(payload.agent)
    } catch {}
  })
  register('agent/pre-step', (payload, next) => {
    try { if (!disposed && payload && payload.agent) evaluateAndGuardAgent(payload.agent, true) } catch {}
    return typeof next === 'function' ? next() : undefined
  })
  // Prepend so QUOTA is owned before the retry policy schedules a long wait.
  register('agent/request-error', handleRequestError, { prepend: true })
  register('agent/disposed', payload => {
    try {
      const id = payload && payload.agent && payload.agent.id
      if (id !== undefined && id !== null) {
        agentChains.delete(String(id))
        recoveries.delete(String(id))
      }
    } catch {}
  })

  if (pollMs > 0) {
    try {
      if (timers && typeof timers.setInterval === 'function') {
        timer = timers.setInterval(() => { try { refresh() } catch {} }, pollMs)
        if (timer && typeof timer.unref === 'function') timer.unref()
      }
    } catch {
      timer = null
    }
  }

  return { view, refresh, save, dispose }
}

/** Alias matching the attach-style naming used by runtime guards. */
export const attach = createQuotaGuard
