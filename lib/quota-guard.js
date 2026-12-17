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
 * It never upgrades a session back to a guarded provider, never writes the
 * Magpie file, and never logs quotas, account identifiers, credentials or
 * free-form user content.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { profileDomainName, Notice, CONFLICT_MESSAGE, canonical, fingerprint } from './store.js'
import { runtime as defaultRuntime } from './runtime.js'

export const GUARD_FORMAT = 1
export const GUARD_DOMAIN_VERSION = 1
export const GUARD_DOMAIN_SUFFIX = '_guard'
export const GUARD_STORAGE = 'profile'
export const QUOTA_FILE_MAX_BYTES = 2 * 1024 * 1024
export const GUARD_POLL_MS = 10000
export const GUARDED_PROVIDERS = Object.freeze(['magpie-responses', 'magpie'])
export const GUARD_FALLBACK = Object.freeze({ provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' })
export const DEFAULT_GUARD_SETTINGS = Object.freeze({
  enabled: true,
  reserve5hPercent: 5,
  reserve7dPercent: 5,
  quotasPath: '~/.config/magpie/quotas.json',
})

const QUOTA_ERROR_CODES = new Set(['QUOTA', 'ACCOUNT_QUOTA'])
const SETTING_KEYS = ['enabled', 'reserve5hPercent', 'reserve7dPercent', 'quotasPath']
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
 * Strict validation for settings arriving through RPC. All four fields are
 * required; unknown fields are rejected instead of being stored. Errors never
 * echo user-supplied values.
 */
export function validateGuardSettings(input) {
  if (!isPlainRecord(input)) throw new GuardSettingsError('配额守卫设置必须是对象。')
  for (const key of Object.keys(input)) {
    if (!SETTING_KEYS.includes(key)) throw new GuardSettingsError('配额守卫设置包含不支持的字段。')
  }
  for (const key of SETTING_KEYS) {
    if (!Object.hasOwn(input, key)) throw new GuardSettingsError('配额守卫设置缺少必填字段。')
  }
  if (typeof input.enabled !== 'boolean') throw new GuardSettingsError('配额守卫设置的 enabled 必须为布尔值。')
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
      const next = { format: GUARD_FORMAT, settings: clean }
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
  let timer = null
  const disposers = []
  /** Per-agent explicit backup chain memory for error rotation; never persisted. */
  const agentChains = new Map()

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
    return { ...base, status: 'ok', issue, pressure }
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
    return true
  }

  function evaluateAndGuardAgent(agent) {
    if (disposed || !agent) return false
    // Cheap checks first: sessions outside our managed presets or not on a
    // codex/* route never read the quota file on every step.
    if (!eligibleSelectionOf(agent)) return false
    try {
      const settingsView = store.view()
      if (!settingsView.canSave || !settingsView.settings.enabled) return false
    } catch {
      return false
    }
    const evaluation = evaluate()
    return attemptSwitch(agent, evaluation, false)
  }

  function refresh() {
    if (disposed) return view()
    let evaluation
    try {
      // One quota file read for the whole refresh, shared by every candidate.
      evaluation = evaluate()
      if (evaluation.canSave && evaluation.settings.enabled && evaluation.status === 'ok'
        && evaluation.pressure && evaluation.pressure.over === true) {
        for (const agent of agentList()) {
          if (disposed) break
          try { attemptSwitch(agent, evaluation, false) } catch {}
        }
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
    try {
      await store.save(settings, expectedRevision)
    } catch (error) {
      if (error instanceof Notice) throw error
      if (error instanceof GuardSettingsError) throw new Notice(error.message)
      throw new Notice(WRITE_FAILED_MESSAGE)
    }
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
    lastSwitch = null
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
    try { if (!disposed && payload && payload.agent) evaluateAndGuardAgent(payload.agent) } catch {}
    return typeof next === 'function' ? next() : undefined
  })
  // Prepend so QUOTA is owned before the retry policy schedules a long wait.
  register('agent/request-error', handleRequestError, { prepend: true })
  register('agent/disposed', payload => {
    try {
      const id = payload && payload.agent && payload.agent.id
      if (id !== undefined && id !== null) agentChains.delete(String(id))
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
