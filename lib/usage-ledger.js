/**
 * Root-session token usage ledger and optional persistent token budget for
 * dsh-model-relay on DSH 0.3.0-rc.3.
 *
 * Accounting source: durable provider-reported TokenUsage attached to live
 * `session/event` notifications for `assistant/message` (data.usage, falling
 * back to the last embedded `usage` stream chunk) and `assistant/attempt`
 * (last embedded `usage` stream chunk). TokenUsage buckets are disjoint:
 * inputTokens is uncached input; cache read/write are separate; reasoning is
 * an output subset and is never added again. When totalTokens is reported it
 * is authoritative: a total larger than the itemized buckets adds the
 * difference as unattributedTokens (never undercounted); omitted cache fields
 * whose reported total equals the known buckets are treated as complete.
 *
 * Like dsh-token-meter's usage projection, a later usage-bearing settlement
 * for the same session and same turn/step replaces the previous contribution
 * (buckets, total, unattributed, requests and missing flags). A durable
 * `llm/retry-started` event for that turn/step closes the replacement slot so
 * the retried attempt adds to the total. The replacement slot is persisted in
 * the session's dedupe entry and survives reload.
 *
 * The ledger aggregates only managed relay trees: a managed root preset plus
 * descendants using the relay-worker / relay-critic presets whose parent chain
 * resolves back to that managed root. It stores only hashed root/session
 * labels and numeric buckets in its own profile-scoped DSH storage domain. No
 * prompts, model names, providers, credentials or raw session ids are stored
 * or returned. Diagnostics return only the current session's root.
 *
 * Budget: one persisted global maxTokens value applies independently to every
 * managed root (0 = disabled, observe only). Reaching the limit rejects later
 * requests at `agent/pre-step` with TOKEN_BUDGET_ERROR_CODE. Missing usage is
 * flagged, never fabricated; already in-flight or retried requests may overshoot.
 *
 * Retention is bounded (USAGE_LEDGER_LIMITS: 100 roots, 32 sessions per root,
 * oldest-touched evicted first). When a root is evicted its totals and consumed
 * budget are gone: resuming that old session later starts an empty ledger, so a
 * budget could be bypassed after >maxRoots other managed roots were touched.
 * When a session entry is evicted the root's `trimmed` flag is set and replay
 * dedupe for that session is no longer guaranteed. Limits are exposed in the
 * view `retention` field so callers do not treat this as unbounded history.
 *
 * No monetary cost is recorded or inferred from relative prices: DSH's
 * TokenUsage carries no reliable host-billed cost field.
 */
import { profileDomainName, Notice, CONFLICT_MESSAGE, canonical, fingerprint } from './store.js'
import { runtime as defaultRuntime } from './runtime.js'

export const USAGE_LEDGER_FORMAT = 1
export const USAGE_LEDGER_DOMAIN_VERSION = 1
export const USAGE_LEDGER_DOMAIN_SUFFIX = '_usage'
export const USAGE_LEDGER_STORAGE = 'profile'
export const TOKEN_BUDGET_ERROR_CODE = 'MODEL_RELAY_TOKEN_BUDGET'
export const USAGE_LEDGER_LIMITS = Object.freeze({ maxRoots: 100, maxSessionsPerRoot: 32 })
export const DEFAULT_BUDGET_SETTINGS = Object.freeze({ maxTokens: 0 })
export const RELAY_CHILD_PRESETS = Object.freeze(['relay-worker', 'relay-critic'])

export const USAGE_LEDGER_READ_ONLY_MESSAGE = 'Token 预算账本存储当前不可用，预算设置未保存；当前仅在本进程内存观测，重启后不保留。请检查 DSH 存储后重新加载插件。'
const WRITE_FAILED_MESSAGE = '无法将 Token 预算账本写入 DSH 持久化存储，预算设置未保存；已停止继续写入，当前仅在本进程内存观测。请重新加载并检查 DSH 存储。'
const EVENT_WRITE_FAILED_ISSUE = 'Token 账本写入失败，已停止继续写入 DSH 存储；当前仅在本进程内存观测，重启后不保留。'
const STORE_READ_FAILED_MESSAGE = 'Token 预算账本存储读取失败，当前仅在本进程内存观测，预算保持关闭；重新加载并检查 DSH 存储。'
const EMPTY_USAGE_STORAGE_ISSUE = '未检测到 DSH 持久化存储服务（storageDomain），Token 预算账本为只读内存观测，不保存预算设置；重启后数据不保留。'
const COST_NOTE = '宿主未提供可靠费用字段，未记录费用，也不按相对单价推算费用。'

const ROLE_SET = new Set(['main', 'worker', 'critic'])
const CHILD_PRESET_SET = new Set(RELAY_CHILD_PRESETS)
const BUCKET_KEYS = ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens']
const BUCKET_STATE_KEYS = [...BUCKET_KEYS, 'unattributedTokens', 'totalTokens', 'requests']
const SETTLEMENT_TYPES = new Set(['assistant/message', 'assistant/attempt'])
const RETRY_STARTED_TYPE = 'llm/retry-started'
const OUTCOME_SET = new Set(['counted', 'missing', 'invalid'])

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const isPlainRecord = value => {
  if (!isRecord(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}
const isCount = value => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const clone = value => JSON.parse(JSON.stringify(value))

export class BudgetSettingsError extends Error {
  constructor(message, code = 'INVALID_BUDGET_SETTINGS') {
    super(message)
    this.name = 'BudgetSettingsError'
    this.code = code
  }
}

export function defaultBudgetSettings() {
  return { ...DEFAULT_BUDGET_SETTINGS }
}

/** Strict validation for budget settings arriving over RPC or the controller. */
export function validateBudgetSettings(input) {
  if (!isPlainRecord(input)) throw new BudgetSettingsError('Token 预算设置必须是对象。')
  for (const key of Object.keys(input)) {
    if (key !== 'maxTokens') throw new BudgetSettingsError('Token 预算设置包含不支持的字段。')
  }
  if (!Object.hasOwn(input, 'maxTokens')) throw new BudgetSettingsError('Token 预算设置缺少必填字段 maxTokens。')
  if (!isCount(input.maxTokens)) {
    throw new BudgetSettingsError('Token 预算 maxTokens 必须是大于等于 0 的安全整数（0 表示关闭拦截，仅观测）。')
  }
  return { maxTokens: input.maxTokens }
}

function parseStoredSettings(raw) {
  if (!isPlainRecord(raw)) throw new Error('invalid budget settings')
  for (const key of Object.keys(raw)) {
    if (key !== 'maxTokens') throw new Error('unknown budget setting')
  }
  if (!isCount(raw.maxTokens)) throw new Error('invalid maxTokens')
  return { maxTokens: raw.maxTokens }
}

/** Revision is derived from the budget settings only, so usage events do not conflict with a budget save. */
export function budgetRevisionOf(settings) {
  const maxTokens = isPlainRecord(settings) ? settings.maxTokens : settings
  return fingerprint('dsh-model-relay/budget-settings/v1\0' + canonical({ maxTokens }))
}

/**
 * Normalize one provider-reported TokenUsage sample.
 * Returns { ok: true, usage } with disjoint itemized buckets, the authoritative
 * total (totalTokens when reported, otherwise the known bucket sum), the
 * un-itemized difference as unattributedTokens, and missing-cache flags only
 * when the total itself is absent and a cache bucket was omitted.
 * Returns { ok: false, reason } for malformed or inconsistent samples.
 */
export function normalizeUsage(raw) {
  if (!isPlainRecord(raw)) return { ok: false, reason: 'shape' }
  const { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, reasoningTokens, totalTokens } = raw
  if (!isCount(inputTokens) || !isCount(outputTokens)) return { ok: false, reason: 'required' }
  if (cacheReadTokens !== undefined && !isCount(cacheReadTokens)) return { ok: false, reason: 'cacheRead' }
  if (cacheWriteTokens !== undefined && !isCount(cacheWriteTokens)) return { ok: false, reason: 'cacheWrite' }
  if (reasoningTokens !== undefined && (!isCount(reasoningTokens) || reasoningTokens > outputTokens)) {
    return { ok: false, reason: 'reasoning' }
  }
  const cacheRead = cacheReadTokens === undefined ? 0 : cacheReadTokens
  const cacheWrite = cacheWriteTokens === undefined ? 0 : cacheWriteTokens
  const knownTotal = inputTokens + outputTokens + cacheRead + cacheWrite
  if (!Number.isSafeInteger(knownTotal)) return { ok: false, reason: 'range' }
  if (totalTokens !== undefined) {
    if (!isCount(totalTokens) || totalTokens < knownTotal) return { ok: false, reason: 'total' }
    const unattributed = totalTokens - knownTotal
    return {
      ok: true,
      usage: {
        inputTokens,
        outputTokens,
        cacheReadTokens: cacheRead,
        cacheWriteTokens: cacheWrite,
        unattributedTokens: unattributed,
        totalTokens,
        // A reported total that equals the known buckets proves omitted caches are zero.
        missingCacheRead: false,
        missingCacheWrite: false,
      },
    }
  }
  return {
    ok: true,
    usage: {
      inputTokens,
      outputTokens,
      cacheReadTokens: cacheRead,
      cacheWriteTokens: cacheWrite,
      unattributedTokens: 0,
      totalTokens: knownTotal,
      missingCacheRead: cacheReadTokens === undefined,
      missingCacheWrite: cacheWriteTokens === undefined,
    },
  }
}

function lastUsageChunk(stream) {
  if (!Array.isArray(stream)) return undefined
  for (let index = stream.length - 1; index >= 0; index -= 1) {
    const record = stream[index]
    if (record && record.type === 'chunk' && record.chunk && record.chunk.type === 'usage') return record.chunk.usage
  }
  return undefined
}

/**
 * Extract the usage sample carried by a durable session event.
 * - assistant/message: data.usage, else last embedded usage stream chunk.
 * - assistant/attempt: last embedded usage stream chunk.
 * Returns { kind: 'sample', usage } | { kind: 'none' } | { kind: 'ignore' }.
 */
export function usageSampleOfEvent(event) {
  if (!isRecord(event) || !isRecord(event.data)) return { kind: 'ignore' }
  if (event.type === 'assistant/message') {
    if (Object.hasOwn(event.data, 'usage') && event.data.usage !== undefined) {
      return { kind: 'sample', usage: event.data.usage }
    }
    const fromStream = lastUsageChunk(event.data.stream)
    return fromStream === undefined ? { kind: 'none' } : { kind: 'sample', usage: fromStream }
  }
  if (event.type === 'assistant/attempt') {
    const fromStream = lastUsageChunk(event.data.stream)
    return fromStream === undefined ? { kind: 'none' } : { kind: 'sample', usage: fromStream }
  }
  return { kind: 'ignore' }
}

export const usageRootKeyOf = rootId => fingerprint('dsh-model-relay/usage-root/v1\0' + String(rootId)).slice(0, 32)
export const usageSessionTagOf = sessionId => fingerprint('dsh-model-relay/usage-session/v1\0' + String(sessionId)).slice(0, 24)

function zeroBuckets() {
  return {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    unattributedTokens: 0,
    totalTokens: 0,
    requests: 0,
  }
}
function zeroRoles() {
  return { main: zeroBuckets(), worker: zeroBuckets(), critic: zeroBuckets() }
}
function zeroMissing() {
  return { usage: 0, cacheRead: 0, cacheWrite: 0, invalid: 0 }
}
function createRootState(iso) {
  return {
    totals: zeroBuckets(),
    roles: zeroRoles(),
    missing: zeroMissing(),
    sessions: {},
    firstAt: iso,
    lastAt: iso,
    trimmed: false,
  }
}

export function createInitialUsageLedgerState() {
  return { format: USAGE_LEDGER_FORMAT, settings: defaultBudgetSettings(), roots: {} }
}

function parseBuckets(raw, label) {
  if (!isPlainRecord(raw)) throw new Error('invalid ' + label)
  const out = {}
  for (const key of BUCKET_STATE_KEYS) {
    if (!isCount(raw[key])) throw new Error('invalid ' + label + '.' + key)
    out[key] = raw[key]
  }
  for (const key of Object.keys(raw)) {
    if (!BUCKET_STATE_KEYS.includes(key)) throw new Error('unknown ' + label + ' field')
  }
  const known = out.inputTokens + out.outputTokens + out.cacheReadTokens + out.cacheWriteTokens
  if (!Number.isSafeInteger(known) || out.totalTokens !== known + out.unattributedTokens) {
    throw new Error('inconsistent ' + label + ' total')
  }
  return out
}

function parseSlot(raw) {
  if (raw === undefined || raw === null) return null
  if (!isPlainRecord(raw)) throw new Error('invalid ledger slot')
  const allowed = ['turn', 'step', 'role', 'outcome', ...BUCKET_STATE_KEYS, 'missingCacheRead', 'missingCacheWrite']
  for (const key of Object.keys(raw)) {
    if (!allowed.includes(key)) throw new Error('unknown ledger slot field')
  }
  if (!isCount(raw.turn) || !isCount(raw.step) || !ROLE_SET.has(raw.role) || !OUTCOME_SET.has(raw.outcome)) {
    throw new Error('invalid ledger slot identity')
  }
  const out = { turn: raw.turn, step: raw.step, role: raw.role, outcome: raw.outcome }
  for (const key of BUCKET_STATE_KEYS) {
    if (!isCount(raw[key])) throw new Error('invalid ledger slot.' + key)
    out[key] = raw[key]
  }
  if (raw.missingCacheRead !== 0 && raw.missingCacheRead !== 1) throw new Error('invalid ledger slot.missingCacheRead')
  if (raw.missingCacheWrite !== 0 && raw.missingCacheWrite !== 1) throw new Error('invalid ledger slot.missingCacheWrite')
  out.missingCacheRead = raw.missingCacheRead
  out.missingCacheWrite = raw.missingCacheWrite
  const known = out.inputTokens + out.outputTokens + out.cacheReadTokens + out.cacheWriteTokens
  if (!Number.isSafeInteger(known) || out.totalTokens !== known + out.unattributedTokens) throw new Error('inconsistent ledger slot total')
  if (out.outcome === 'counted') {
    if (out.requests !== 1) throw new Error('invalid ledger slot requests')
  } else if (out.requests !== 0 || out.totalTokens !== 0 || out.unattributedTokens !== 0
    || out.inputTokens !== 0 || out.outputTokens !== 0 || out.cacheReadTokens !== 0 || out.cacheWriteTokens !== 0
    || out.missingCacheRead !== 0 || out.missingCacheWrite !== 0) {
    throw new Error('invalid ledger non-counted slot')
  }
  return out
}

function parseMissing(raw) {
  if (!isPlainRecord(raw)) throw new Error('invalid ledger missing')
  const out = {}
  for (const key of ['usage', 'cacheRead', 'cacheWrite', 'invalid']) {
    if (!isCount(raw[key])) throw new Error('invalid ledger missing.' + key)
    out[key] = raw[key]
  }
  for (const key of Object.keys(raw)) {
    if (!['usage', 'cacheRead', 'cacheWrite', 'invalid'].includes(key)) throw new Error('unknown ledger missing field')
  }
  return out
}

function parseRoot(raw) {
  if (!isPlainRecord(raw)) throw new Error('invalid ledger root')
  const totals = parseBuckets(raw.totals, 'totals')
  if (!isPlainRecord(raw.roles)) throw new Error('invalid ledger roles')
  const roles = {}
  for (const role of ['main', 'worker', 'critic']) roles[role] = parseBuckets(raw.roles[role], 'roles.' + role)
  for (const key of Object.keys(raw.roles)) {
    if (!ROLE_SET.has(key)) throw new Error('unknown ledger role')
  }
  const missing = parseMissing(raw.missing)
  if (!isPlainRecord(raw.sessions)) throw new Error('invalid ledger sessions')
  const sessions = {}
  for (const [tag, entry] of Object.entries(raw.sessions)) {
    if (!/^[a-f0-9]{16,64}$/.test(tag)) throw new Error('invalid session tag')
    if (!isPlainRecord(entry) || !isCount(entry.lastSeq) || !ROLE_SET.has(entry.role) || typeof entry.lastAt !== 'string' || entry.lastAt.length === 0) {
      throw new Error('invalid ledger session entry')
    }
    for (const key of Object.keys(entry)) {
      if (!['lastSeq', 'role', 'lastAt', 'slot'].includes(key)) throw new Error('unknown ledger session field')
    }
    sessions[tag] = { lastSeq: entry.lastSeq, role: entry.role, lastAt: entry.lastAt, slot: parseSlot(entry.slot) }
  }
  if (raw.firstAt !== null && typeof raw.firstAt !== 'string') throw new Error('invalid ledger firstAt')
  if (raw.lastAt !== null && typeof raw.lastAt !== 'string') throw new Error('invalid ledger lastAt')
  if (typeof raw.trimmed !== 'boolean') throw new Error('invalid ledger trimmed')
  for (const key of Object.keys(raw)) {
    if (!['totals', 'roles', 'missing', 'sessions', 'firstAt', 'lastAt', 'trimmed'].includes(key)) throw new Error('unknown ledger root field')
  }
  return { totals, roles, missing, sessions, firstAt: raw.firstAt, lastAt: raw.lastAt, trimmed: raw.trimmed }
}

/** Parse and validate stored ledger state at the durable boundary. */
export function parseUsageLedgerState(raw) {
  if (!isPlainRecord(raw)) throw new Error('invalid usage ledger state')
  if (raw.format !== USAGE_LEDGER_FORMAT) throw new Error('unsupported usage ledger state')
  const settings = parseStoredSettings(raw.settings)
  if (!isPlainRecord(raw.roots)) throw new Error('invalid usage ledger roots')
  const roots = {}
  for (const [rootKey, value] of Object.entries(raw.roots)) {
    if (!/^[a-f0-9]{16,64}$/.test(rootKey)) throw new Error('invalid root key')
    roots[rootKey] = parseRoot(value)
  }
  for (const key of Object.keys(raw)) {
    if (!['format', 'settings', 'roots'].includes(key)) throw new Error('unknown usage ledger field')
  }
  return { format: USAGE_LEDGER_FORMAT, settings, roots }
}

export function createUsageLedgerDomainSpec(domainName) {
  return {
    name: domainName,
    version: USAGE_LEDGER_DOMAIN_VERSION,
    layout: 'single',
    tables: {},
    global: {
      schema: { parse: raw => parseUsageLedgerState(raw) },
      initial: createInitialUsageLedgerState(),
    },
  }
}

function eventTimeMs(event, now) {
  const raw = event && event.time
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw
  if (typeof raw === 'string') {
    const parsed = Date.parse(raw)
    if (Number.isFinite(parsed)) return parsed
  }
  try {
    const value = typeof now === 'function' ? now() : Date.now()
    if (typeof value === 'number' && Number.isFinite(value)) return value
  } catch {}
  return Date.now()
}
function isoOf(ms) {
  try { return new Date(ms).toISOString() } catch { return new Date(0).toISOString() }
}

function blankSlot(turn, step, role, outcome) {
  return {
    turn,
    step,
    role,
    outcome,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    unattributedTokens: 0,
    totalTokens: 0,
    requests: 0,
    missingCacheRead: 0,
    missingCacheWrite: 0,
  }
}

function applySlotDelta(root, slot, sign) {
  if (!slot) return
  if (slot.outcome === 'counted') {
    for (const target of [root.totals, root.roles[slot.role]]) {
      target.inputTokens += sign * slot.inputTokens
      target.outputTokens += sign * slot.outputTokens
      target.cacheReadTokens += sign * slot.cacheReadTokens
      target.cacheWriteTokens += sign * slot.cacheWriteTokens
      target.unattributedTokens += sign * slot.unattributedTokens
      target.totalTokens += sign * slot.totalTokens
      target.requests += sign * slot.requests
    }
    root.missing.cacheRead += sign * slot.missingCacheRead
    root.missing.cacheWrite += sign * slot.missingCacheWrite
  } else if (slot.outcome === 'missing') {
    root.missing.usage += sign
  } else if (slot.outcome === 'invalid') {
    root.missing.invalid += sign
  }
}

function normalizeLimits(options) {
  const limits = {}
  for (const [key, fallback] of Object.entries(USAGE_LEDGER_LIMITS)) {
    const raw = options && options[key] !== undefined ? options[key] : fallback
    limits[key] = Number.isSafeInteger(raw) && raw > 0 ? raw : fallback
  }
  return limits
}

function storageFailure(error) {
  const code = typeof error?.code === 'string' && /^[a-z][a-z0-9-]{0,40}$/.test(error.code) ? error.code : 'unavailable'
  return 'Token 预算账本持久化存储不可用（' + code + '），当前仅在本进程内存观测，不保存预算设置。'
}

/** Plain numeric view of one bucket set plus its derived total. */
function bucketsView(b) {
  return {
    inputTokens: b.inputTokens,
    outputTokens: b.outputTokens,
    cacheReadTokens: b.cacheReadTokens,
    cacheWriteTokens: b.cacheWriteTokens,
    unattributedTokens: b.unattributedTokens,
    totalTokens: b.totalTokens,
    requests: b.requests,
  }
}

function emptyUsageView() {
  const zero = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, unattributedTokens: 0, totalTokens: 0, requests: 0 }
  return {
    ...zero,
    byRole: { main: { ...zero }, worker: { ...zero }, critic: { ...zero } },
    missing: zeroMissing(),
    incomplete: false,
    trimmed: false,
    firstAt: null,
    lastAt: null,
  }
}

function usageViewOf(root) {
  if (!root) return emptyUsageView()
  const totals = bucketsView(root.totals)
  const byRole = {
    main: bucketsView(root.roles.main),
    worker: bucketsView(root.roles.worker),
    critic: bucketsView(root.roles.critic),
  }
  const missing = { ...root.missing }
  return {
    ...totals,
    byRole,
    missing,
    incomplete: missing.usage > 0 || missing.cacheRead > 0 || missing.cacheWrite > 0 || missing.invalid > 0,
    trimmed: root.trimmed === true,
    firstAt: root.firstAt,
    lastAt: root.lastAt,
  }
}

/**
 * One open usage ledger over its own storage domain global. Event ingestion
 * updates memory synchronously and serializes durable whole-state writes on a
 * single queue. Budget saves are revision-checked at their queue slot.
 */
export class UsageLedgerStore {
  constructor({ domain = null, initial, canPersist, issue = '', domainName = null, limits, now = Date.now }) {
    this.domain = domain
    this.domainName = domainName
    this.canPersist = Boolean(canPersist && domain)
    this.issue = issue
    this.closed = false
    this.closing = false
    this.memory = parseUsageLedgerState(initial)
    this.limits = normalizeLimits(limits)
    this.now = typeof now === 'function' ? now : Date.now
    this.queue = Promise.resolve()
  }

  get state() {
    return this.memory
  }

  _enqueue(job) {
    const run = this.queue.then(job, job)
    this.queue = run.then(() => {}, () => {})
    return run
  }

  _schedulePersist() {
    if (!this.canPersist || !this.domain || this.closed || this.closing) return
    this._enqueue(async () => {
      if (!this.canPersist || !this.domain || this.closed) return
      let snapshot
      try { snapshot = clone(this.memory) } catch { return }
      try {
        await this.domain.global.set(snapshot)
      } catch {
        this.canPersist = false
        this.issue = EVENT_WRITE_FAILED_ISSUE
      }
    })
  }

  _evictRootsForNew() {
    const keys = Object.keys(this.memory.roots)
    if (keys.length < this.limits.maxRoots) return
    keys.sort((left, right) => {
      const a = String(this.memory.roots[left].lastAt || '')
      const b = String(this.memory.roots[right].lastAt || '')
      return a < b ? -1 : a > b ? 1 : 0
    })
    const removeCount = keys.length - this.limits.maxRoots + 1
    for (let index = 0; index < removeCount; index += 1) delete this.memory.roots[keys[index]]
  }

  /**
   * Ingest one durable assistant event into a managed root. Synchronous and
   * non-throwing. Duplicate/out-of-order (seq <= lastSeq) events are ignored.
   */
  recordEvent(input) {
    try {
      if (this.closed || this.closing) return { accepted: false, reason: 'closed' }
      if (!isRecord(input)) return { accepted: false, reason: 'invalid' }
      const { rootKey, sessionTag, role, event } = input
      if (typeof rootKey !== 'string' || !rootKey || typeof sessionTag !== 'string' || !sessionTag) {
        return { accepted: false, reason: 'invalid' }
      }
      if (!isRecord(event)) return { accepted: false, reason: 'invalid' }
      const isRetry = event.type === RETRY_STARTED_TYPE
      if (!isRetry && !SETTLEMENT_TYPES.has(event.type)) return { accepted: false, reason: 'ignored' }
      const sample = isRetry ? null : usageSampleOfEvent(event)
      if (sample && sample.kind === 'ignore') return { accepted: false, reason: 'ignored' }
      const seq = event.seq
      if (!isCount(seq)) return { accepted: false, reason: 'invalid-seq' }
      const cleanRole = ROLE_SET.has(role) ? role : 'main'
      const data = isRecord(event.data) ? event.data : null
      const turn = data && isCount(data.turn) ? data.turn : null
      const step = data && isCount(data.step) ? data.step : null
      if (isRetry && (turn === null || step === null)) return { accepted: false, reason: 'invalid' }
      const iso = isoOf(eventTimeMs(event, this.now))
      let root = this.memory.roots[rootKey]
      if (!root) {
        this._evictRootsForNew()
        root = createRootState(iso)
        this.memory.roots[rootKey] = root
      }
      const existing = root.sessions[sessionTag]
      if (existing && seq <= existing.lastSeq) return { accepted: false, duplicate: true }
      if (!existing) {
        const keys = Object.keys(root.sessions)
        if (keys.length >= this.limits.maxSessionsPerRoot) {
          let victimKey = null
          let victimAt = null
          for (const key of keys) {
            const at = root.sessions[key].lastAt
            if (victimAt === null || at < victimAt) { victimAt = at; victimKey = key }
          }
          if (victimKey !== null) delete root.sessions[victimKey]
          root.trimmed = true
        }
      }
      const previousLastAt = existing ? existing.lastAt : null
      const lastAt = previousLastAt !== null && previousLastAt > iso ? previousLastAt : iso
      const slotMatches = Boolean(existing && existing.slot && turn !== null && step !== null
        && existing.slot.turn === turn && existing.slot.step === step)
      let outcome
      if (isRetry) {
        // Durable retry start closes the replacement slot so the next attempt adds.
        if (slotMatches) existing.slot = null
        if (existing) {
          existing.lastSeq = seq
          existing.lastAt = lastAt
        } else {
          root.sessions[sessionTag] = { lastSeq: seq, role: cleanRole, lastAt, slot: null }
        }
        outcome = 'retry'
      } else {
        const hasSlotKey = turn !== null && step !== null
        const nextSlot = blankSlot(hasSlotKey ? turn : 0, hasSlotKey ? step : 0, cleanRole, 'missing')
        if (sample.kind === 'sample') {
          const normalized = normalizeUsage(sample.usage)
          if (!normalized.ok) {
            nextSlot.outcome = 'invalid'
          } else {
            const usage = normalized.usage
            nextSlot.outcome = 'counted'
            nextSlot.inputTokens = usage.inputTokens
            nextSlot.outputTokens = usage.outputTokens
            nextSlot.cacheReadTokens = usage.cacheReadTokens
            nextSlot.cacheWriteTokens = usage.cacheWriteTokens
            nextSlot.unattributedTokens = usage.unattributedTokens
            nextSlot.totalTokens = usage.totalTokens
            nextSlot.requests = 1
            nextSlot.missingCacheRead = usage.missingCacheRead ? 1 : 0
            nextSlot.missingCacheWrite = usage.missingCacheWrite ? 1 : 0
          }
        }
        // Same session + same turn/step replaces the previous contribution (buckets,
        // total, unattributed, requests and missing flags), matching token-meter.
        const previous = slotMatches ? existing.slot : null
        if (nextSlot.outcome === 'missing' && previous && previous.outcome === 'counted') {
          // Token-meter ignores a settlement without a usage sample; it neither
          // erases an already counted sample nor opens the replacement slot.
          if (existing) {
            existing.lastSeq = seq
            existing.lastAt = lastAt
          }
          outcome = 'missing'
        } else {
          if (previous) applySlotDelta(root, previous, -1)
          applySlotDelta(root, nextSlot, 1)
          const keepSlot = hasSlotKey ? nextSlot : (existing ? existing.slot : null)
          if (existing) {
            existing.lastSeq = seq
            existing.role = cleanRole
            existing.lastAt = lastAt
            existing.slot = keepSlot
          } else {
            root.sessions[sessionTag] = { lastSeq: seq, role: cleanRole, lastAt, slot: keepSlot }
          }
          outcome = nextSlot.outcome
        }
      }
      if (root.firstAt === null || iso < root.firstAt) root.firstAt = iso
      if (root.lastAt === null || iso > root.lastAt) root.lastAt = iso
      this._schedulePersist()
      return { accepted: true, outcome, rootKey, role: cleanRole }
    } catch {
      return { accepted: false, reason: 'error' }
    }
  }

  rootSnapshot(rootKey) {
    const root = this.memory.roots[rootKey]
    return root || null
  }

  findRootKeyBySessionTag(sessionTag) {
    if (typeof sessionTag !== 'string' || !sessionTag) return null
    for (const [rootKey, root] of Object.entries(this.memory.roots)) {
      if (root.sessions && root.sessions[sessionTag]) {
        return { rootKey, role: root.sessions[sessionTag].role }
      }
    }
    return null
  }

  view() {
    const state = this.memory
    const canWrite = Boolean(this.canPersist && this.domain && !this.closed && !this.closing)
    return {
      settings: { ...state.settings },
      revision: budgetRevisionOf(state.settings),
      canSave: canWrite,
      storageAvailable: Boolean(this.domain && !this.closed),
      storage: USAGE_LEDGER_STORAGE,
      issue: this.closed || this.closing ? USAGE_LEDGER_READ_ONLY_MESSAGE : this.issue,
    }
  }

  async saveBudget(settings, expectedRevision) {
    const clean = validateBudgetSettings(settings)
    if (typeof expectedRevision !== 'string' || expectedRevision.length === 0) {
      throw new Notice('缺少有效的 Token 预算设置版本，请重新载入后再保存。')
    }
    return this._enqueue(async () => {
      if (!this.canPersist || !this.domain || this.closed || this.closing) {
        throw new Notice(USAGE_LEDGER_READ_ONLY_MESSAGE)
      }
      if (budgetRevisionOf(this.memory.settings) !== expectedRevision) throw new Notice(CONFLICT_MESSAGE)
      const next = clone(this.memory)
      next.settings = { ...clean }
      next.settings = parseStoredSettings(next.settings)
      try {
        await this.domain.global.set(next)
      } catch {
        this.canPersist = false
        this.issue = WRITE_FAILED_MESSAGE
        throw new Notice(WRITE_FAILED_MESSAGE)
      }
      // Events may have landed while domain.global.set awaited: only apply the
      // setting to the latest memory, never overwrite accumulated usage.
      this.memory.settings = { ...clean }
      return this.view()
    })
  }

  async close() {
    if (this.closed) return
    this.closing = true
    try { await this.queue } catch {}
    this.closed = true
    if (this.domain && typeof this.domain.close === 'function') {
      try { await this.domain.close() } catch {}
    }
  }
}

export async function openUsageLedgerStore(ctx, options = {}) {
  const domainName = options.domainName ?? (profileDomainName(ctx) + USAGE_LEDGER_DOMAIN_SUFFIX)
  const limits = normalizeLimits(options.limits)
  const now = typeof options.now === 'function' ? options.now : Date.now
  const initial = createInitialUsageLedgerState()
  let facility
  try {
    facility = typeof ctx?.get === 'function' ? ctx.get('storageDomain') : ctx?.storageDomain
  } catch {
    facility = undefined
  }
  if (!facility || typeof facility.open !== 'function') {
    return new UsageLedgerStore({ initial, canPersist: false, domainName, limits, now, issue: EMPTY_USAGE_STORAGE_ISSUE })
  }
  let domain
  try {
    domain = await facility.open(createUsageLedgerDomainSpec(domainName))
    if (!domain || typeof domain.global?.get !== 'function' || typeof domain.global?.set !== 'function') {
      throw new Error('invalid usage ledger storage domain')
    }
    const state = parseUsageLedgerState(domain.global.get())
    return new UsageLedgerStore({ domain, initial: state, canPersist: true, issue: '', domainName, limits, now })
  } catch (error) {
    if (domain && typeof domain.close === 'function') {
      try { await domain.close() } catch {}
    }
    return new UsageLedgerStore({ initial, canPersist: false, domainName, limits, now, issue: storageFailure(error) })
  }
}

function service(ctx, name) {
  try {
    if (typeof ctx?.get === 'function') return ctx.get(name)
    return ctx ? ctx[name] : undefined
  } catch {
    return undefined
  }
}

function agentList(ctx) {
  try {
    const agents = service(ctx, 'agents')
    const list = agents && typeof agents.list === 'function' ? agents.list() : []
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

function findAgent(ctx, id) {
  if (id === undefined || id === null) return null
  const key = String(id)
  try {
    const agents = service(ctx, 'agents')
    if (agents && typeof agents.get === 'function') {
      const found = agents.get(key)
      if (found) return found
    }
  } catch {}
  for (const agent of agentList(ctx)) {
    if (!agent) continue
    if (agent.id !== undefined && agent.id !== null && String(agent.id) === key) return agent
    if (agent.session && agent.session.id !== undefined && agent.session.id !== null && String(agent.session.id) === key) return agent
  }
  return null
}

function findAgentForSession(ctx, session) {
  if (!session || typeof session !== 'object') return null
  for (const agent of agentList(ctx)) {
    if (agent && (agent.session === session || (agent.session && session.id !== undefined && agent.session.id === session.id))) return agent
  }
  if (session.id !== undefined && session.id !== null) return findAgent(ctx, session.id)
  return null
}

function parentIdOfHeader(header) {
  try {
    if (!header || typeof header !== 'object') return null
    const raw = header.parentSession
    if (typeof raw === 'string') return raw || null
    if (!raw || typeof raw !== 'object') return null
    if (typeof raw.id === 'string') return raw.id || null
    if (typeof raw.sessionId === 'string') return raw.sessionId || null
    return null
  } catch {
    return null
  }
}

function sessionIdOf(input) {
  if (typeof input === 'string') return input.length > 0 ? input : null
  if (isRecord(input)) {
    if (typeof input.id === 'string' && input.id.length > 0) return input.id
    if (typeof input.sessionId === 'string' && input.sessionId.length > 0) return input.sessionId
  }
  return null
}

function managedPresetFor(runtime, agent) {
  try {
    if (!runtime || typeof runtime.managedPresetFor !== 'function') return null
    const preset = runtime.managedPresetFor(agent)
    return typeof preset === 'string' && preset ? preset : null
  } catch {
    return null
  }
}

function rootAgentFor(ctx, runtime, agent) {
  try {
    if (!agent) return null
    const preset = managedPresetFor(runtime, agent)
    if (!preset) return null
    if (!CHILD_PRESET_SET.has(preset)) return agent
    const subagents = service(ctx, 'subagents')
    if (subagents && typeof subagents.rootOf === 'function') {
      try {
        const root = subagents.rootOf(agent)
        if (root && root !== agent) {
          const rootPreset = managedPresetFor(runtime, root)
          if (rootPreset && !CHILD_PRESET_SET.has(rootPreset)) return root
        }
      } catch {}
    }
    let current = agent
    const visited = new Set()
    for (let depth = 0; depth < 16; depth += 1) {
      const currentId = current && current.id !== undefined && current.id !== null ? String(current.id) : null
      if (currentId !== null) {
        if (visited.has(currentId)) return null
        visited.add(currentId)
      }
      const header = current && current.session ? current.session.header : null
      const parentId = parentIdOfHeader(header)
      if (!parentId) return null
      const parent = findAgent(ctx, parentId)
      if (!parent || parent === agent) return null
      const parentPreset = managedPresetFor(runtime, parent)
      if (!parentPreset) return null
      if (!CHILD_PRESET_SET.has(parentPreset)) return parent
      current = parent
    }
    return null
  } catch {
    return null
  }
}

function treeForAgent(ctx, runtime, agent) {
  const preset = managedPresetFor(runtime, agent)
  if (!preset) return null
  const root = rootAgentFor(ctx, runtime, agent)
  if (!root) return null
  const rootPreset = managedPresetFor(runtime, root)
  if (!rootPreset || CHILD_PRESET_SET.has(rootPreset)) return null
  const rootId = root.id !== undefined && root.id !== null ? root.id : (root.session ? root.session.id : null)
  if (rootId === undefined || rootId === null || String(rootId).length === 0) return null
  const role = preset === 'relay-worker' ? 'worker' : preset === 'relay-critic' ? 'critic' : 'main'
  return { rootId: String(rootId), rootKey: usageRootKeyOf(rootId), role }
}

/**
 * Create and attach the usage ledger controller. Subscribes to session/event
 * for provider-reported usage and to agent/pre-step for budget enforcement.
 * Never throws into the agent or session pipeline.
 */
export async function createUsageLedger(ctx, options = {}) {
  let runtime
  try { runtime = options.runtime ?? defaultRuntime(ctx) } catch { runtime = null }
  const now = typeof options.now === 'function' ? options.now : Date.now
  const limits = normalizeLimits(options.limits)
  let store
  try {
    store = options.store ?? await openUsageLedgerStore(ctx, {
      domainName: options.domainName,
      limits,
      now,
    })
    if (!store || typeof store.view !== 'function' || typeof store.recordEvent !== 'function' || typeof store.saveBudget !== 'function' || typeof store.close !== 'function') {
      throw new Error('invalid usage ledger store')
    }
  } catch {
    store = new UsageLedgerStore({
      initial: createInitialUsageLedgerState(),
      canPersist: false,
      issue: STORE_READ_FAILED_MESSAGE,
      domainName: options.domainName ?? null,
      limits,
      now,
    })
  }

  let disposed = false
  const disposers = []

  function register(eventName, handler) {
    try {
      if (typeof ctx?.on !== 'function') return
      const off = ctx.on(eventName, handler)
      if (typeof off === 'function') disposers.push(off)
      else if (off && typeof off.dispose === 'function') disposers.push(() => off.dispose())
    } catch {}
  }

  function resolveSessionTree(sessionInput) {
    const sessionId = sessionIdOf(sessionInput)
    if (!sessionId) return { scope: 'none', tree: null }
    const agent = findAgent(ctx, sessionId)
    if (agent) {
      const tree = treeForAgent(ctx, runtime, agent)
      return tree ? { scope: 'managed', tree } : { scope: 'unmanaged', tree: null }
    }
    // A closed/offline session may still be diagnosed from its persisted
    // hashed session tag; live agents always take precedence above.
    const mapping = typeof store.findRootKeyBySessionTag === 'function'
      ? store.findRootKeyBySessionTag(usageSessionTagOf(sessionId))
      : null
    if (mapping && mapping.rootKey && store.rootSnapshot(mapping.rootKey)) {
      return { scope: 'managed', tree: { rootKey: mapping.rootKey, role: mapping.role } }
    }
    return { scope: 'unmanaged', tree: null }
  }

  function view(sessionInput) {
    try {
      const base = store.view()
      const resolved = resolveSessionTree(sessionInput)
      const root = resolved.tree ? store.rootSnapshot(resolved.tree.rootKey) : null
      const usage = usageViewOf(root)
      const maxTokens = base.settings.maxTokens
      const enabled = maxTokens > 0
      const used = usage.totalTokens
      const exhausted = enabled && used >= maxTokens
      return {
        scope: resolved.scope,
        managed: resolved.scope === 'managed',
        role: resolved.tree ? resolved.tree.role : null,
        settings: base.settings,
        revision: base.revision,
        canSave: base.canSave,
        storageAvailable: base.storageAvailable,
        storage: base.storage,
        issue: base.issue,
        usage,
        budget: {
          maxTokens,
          enabled,
          used,
          remaining: enabled ? Math.max(0, maxTokens - used) : null,
          exhausted,
          blocking: exhausted,
        },
        retention: {
          maxRoots: store.limits.maxRoots,
          maxSessionsPerRoot: store.limits.maxSessionsPerRoot,
        },
        cost: null,
        costNote: COST_NOTE,
      }
    } catch {
      return null
    }
  }

  function recordSessionEvent(session, event) {
    try {
      if (disposed || !event || typeof event !== 'object' || !isRecord(event)) return { accepted: false, reason: 'disposed' }
      if (!SETTLEMENT_TYPES.has(event.type) && event.type !== RETRY_STARTED_TYPE) return { accepted: false, reason: 'ignored' }
      const agent = findAgentForSession(ctx, session)
      if (!agent) return { accepted: false, reason: 'unattributed' }
      const tree = treeForAgent(ctx, runtime, agent)
      if (!tree) return { accepted: false, reason: 'unmanaged' }
      const sessionId = session && session.id !== undefined && session.id !== null
        ? session.id
        : (agent.session && agent.session.id !== undefined && agent.session.id !== null ? agent.session.id : agent.id)
      if (sessionId === undefined || sessionId === null || String(sessionId).length === 0) return { accepted: false, reason: 'unattributed' }
      return store.recordEvent({
        rootKey: tree.rootKey,
        sessionTag: usageSessionTagOf(sessionId),
        role: tree.role,
        event,
      })
    } catch {
      return { accepted: false, reason: 'error' }
    }
  }

  async function save(settings, expectedRevision, sessionInput) {
    try {
      await store.saveBudget(settings, expectedRevision)
    } catch (error) {
      if (error instanceof Notice) throw error
      if (error instanceof BudgetSettingsError) throw new Notice(error.message)
      throw new Notice(WRITE_FAILED_MESSAGE)
    }
    return view(sessionInput)
  }

  async function dispose() {
    if (disposed) return
    disposed = true
    for (const off of disposers.splice(0).reverse()) {
      try {
        const result = typeof off === 'function' ? off() : undefined
        if (result && typeof result.then === 'function') await result
      } catch {}
    }
    try { await store.close() } catch {}
  }

  function onSessionEvent(session, event) {
    try { if (!disposed) recordSessionEvent(session, event) } catch {}
  }

  function onPreStep(payload, next) {
    try {
      if (!disposed && payload && payload.agent) {
        const tree = treeForAgent(ctx, runtime, payload.agent)
        if (tree) {
          const settings = store.state ? store.state.settings : null
          const maxTokens = settings && typeof settings.maxTokens === 'number' ? settings.maxTokens : 0
          if (maxTokens > 0) {
            const root = store.rootSnapshot(tree.rootKey)
            const used = root ? root.totals.totalTokens : 0
            if (used >= maxTokens) {
              const error = new Error('model-relay root token 总预算已用尽（上限 ' + maxTokens + '，已报告 ' + used
                + ' tokens）。本次模型请求不会发送；请提高 Token 预算，或开始新的受管会话。')
              error.code = TOKEN_BUDGET_ERROR_CODE
              throw error
            }
          }
        }
      }
    } catch (error) {
      if (error && error.code === TOKEN_BUDGET_ERROR_CODE) throw error
    }
    return typeof next === 'function' ? next() : undefined
  }

  register('session/event', onSessionEvent)
  register('agent/pre-step', onPreStep)

  return {
    view,
    save,
    recordSessionEvent,
    dispose,
    /** Read-only in-memory diagnostics for this process; never exposes ids or free text. */
    stats() {
      const roots = Object.values(store.state ? store.state.roots : {})
      return {
        roots: roots.length,
        sessions: roots.reduce((sum, root) => sum + Object.keys(root.sessions || {}).length, 0),
        maxTokens: store.state ? store.state.settings.maxTokens : 0,
        canSave: Boolean(store.view().canSave),
      }
    },
  }
}

/** Alias matching the attach-style naming used by the other host guards. */
export const attach = createUsageLedger
