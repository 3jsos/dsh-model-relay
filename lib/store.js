/**
 * Durable configuration state for dsh-model-relay on DSH 0.3.0-rc.3.
 *
 * Persistence uses the native profile-scoped application storage already
 * mounted by dsh-base: ctx.storageDomain over dsh-storage-json. Nothing is
 * read from or written to user skills, the profile package.json, or the
 * profile cordis.patch.yml. The storage domain name carries only a hash of
 * the current DSH profile identity, so switching profiles cannot activate or
 * overwrite another profile's saved relay state.
 */
import { createHash } from 'node:crypto'
import { compile, RelayConfigError } from './compile.mjs'
import { defaults } from './defaults.js'

export const STORAGE = 'profile'
export const DOMAIN_VERSION = 1
export const STATE_FORMAT = 1
export const MAX_HISTORY = 20
export const CONFLICT_MESSAGE = '配置已在其他页面或进程中修改，请重新载入。'
export const READ_ONLY_MESSAGE = '持久化存储当前不可用，未保存或应用任何配置。请检查 DSH 存储后重新加载插件。'

export class Notice extends Error {}

export const fingerprint = value => createHash('sha256').update(value).digest('hex')

const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value))
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const isPlainRecord = value => {
  if (!isRecord(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

/** Stable JSON spelling used for equality and revision checks, independent of key order. */
export function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (isRecord(value)) {
    const parts = []
    for (const key of Object.keys(value).sort()) {
      if (value[key] === undefined) continue
      parts.push(JSON.stringify(key) + ':' + canonical(value[key]))
    }
    return '{' + parts.join(',') + '}'
  }
  return JSON.stringify(value)
}

export function sameConfig(left, right) {
  return canonical(left) === canonical(right)
}

const SAFE_CODE = /^[A-Z][A-Z0-9_]{1,48}$/
const SAFE_FIELD = /^(?:provider|model|reasoningEffort|name|role|primary|executor|helper|reviewer|instruction|tier|price|peakAware)$/

/**
 * Describe a compiler error without echoing any submitted value or arbitrary
 * key. Compiler messages can contain raw enum values, aliases or keys; only a
 * stable error code and a whitelisted location skeleton are returned.
 */
export function describeConfigError(error) {
  const code = typeof error?.code === 'string' && SAFE_CODE.test(error.code) ? error.code : 'INVALID_CONFIG'
  const rawPath = typeof error?.path === 'string' ? error.path : '$'
  let path = '$'
  let match
  if (rawPath === '$.version' || rawPath === '$.models' || rawPath === '$.modes' || rawPath === '$.instruction') {
    path = rawPath
  } else if ((match = /^\$\.models\.[^.\[\]]+\.candidates(?:\[(\d+)\])?(?:\.([^.\[\]]+))?$/.exec(rawPath))) {
    path = '$.models.<alias>.candidates'
      + (match[1] !== undefined ? '[' + match[1] + ']' : '')
      + (match[2] !== undefined ? (SAFE_FIELD.test(match[2]) ? '.' + match[2] : '.<field>') : '')
  } else if ((match = /^\$\.models\.[^.\[\]]+(?:\.([^.\[\]]+))?$/.exec(rawPath))) {
    path = '$.models.<alias>' + (match[1] !== undefined ? (SAFE_FIELD.test(match[1]) ? '.' + match[1] : '.<field>') : '')
  } else if ((match = /^\$\.modes\.[^.\[\]]+(?:\.([^.\[\]]+))?(?:\[(\d+)\])?$/.exec(rawPath))) {
    path = '$.modes.<mode>' + (match[1] !== undefined ? (SAFE_FIELD.test(match[1]) ? '.' + match[1] : '.<field>') : '')
      + (match[1] !== undefined && match[2] !== undefined ? '[' + match[2] + ']' : '')
  } else if (rawPath === '$.costScheduler' || /^\$\.costScheduler(?:\.(?:enabled|timezone|roleTiers(?:\.(?:executor|helper))?|peak(?:\.(?:weekdays|windows(?:\[\d+\])?(?:\.(?:start|end))?|multiplier|skipDates))?))?$/.test(rawPath)) {
    path = rawPath
  } else if (/^\$\.costScheduler\.[^.\[\]]+$/.test(rawPath)) {
    path = '$.costScheduler.<field>'
  } else if (/^\$\.costScheduler\.peak\.[^.\[\]]+$/.test(rawPath)) {
    path = '$.costScheduler.peak.<field>'
  } else if (/^\$\.costScheduler\.roleTiers\.[^.\[\]]+$/.test(rawPath)) {
    path = '$.costScheduler.roleTiers.<field>'
  } else if (/^\$\.costScheduler\.peak\.windows\[\d+\]\.[^.\[\]]+$/.test(rawPath)) {
    path = rawPath.replace(/\.[^.\[\]]+$/, '.<field>')
  }
  const text = {
    INVALID_TYPE: '字段类型不正确。',
    INVALID_OBJECT: '对象格式不受支持。',
    CREDENTIALS_NOT_ALLOWED: '不接受凭据字段或疑似密钥文本；请改用 DSH 凭据存储。',
    UNKNOWN_KEY: '包含未知字段。',
    INVALID_STRING: '字符串不符合要求。',
    LIMIT_EXCEEDED: '超过长度或数量限制。',
    RESERVED_NAME: '使用了保留名称。',
    INVALID_ALIAS: '模型别名格式不正确。',
    INVALID_MODE_ID: '模式 ID 格式不正确。',
    MISSING_KEY: '缺少必填字段。',
    INVALID_ENUM: '枚举值不受支持。',
    DANGLING_REFERENCE: '引用了未定义的模型别名。',
    REVIEW_CANNOT_DELEGATE: '只读审阅模式不能配置派工目标。',
    INVALID_CANDIDATE: '模型候选配置无效（请检查候选顺序、provider/model/reasoningEffort 不得重复、档位与价格范围）。',
    INVALID_COST_SCHEDULER: '分时成本调度配置无效（请检查档位、倍率、时段、时区与日期）。',
  }[code] || '请检查配置格式。'
  return '配置未通过校验（' + code + '，位置 ' + path + '）。' + text
}

/** Compile a config into the in-memory route definition used for publication. */
export function buildConfig(config) {
  let patch
  try {
    patch = compile(config)
  } catch (error) {
    throw new Notice(describeConfigError(error))
  }
  try {
    const rows = patch?.[0]?.insert
    if (!Array.isArray(rows) || rows.length === 0) throw new Error('empty patch')
    const [host, ...defs] = rows
    const routes = host?.config?.routes
    if (!isPlainRecord(routes)) throw new Error('missing routes')
    // Each compiled child row wraps its preset definition in row.config.
    // Take exactly one layer: runtime registry.register() consumes a preset
    // definition (id/name/description/order/plugins), not a loader row.
    const definitions = defs.map(row => row?.config)
    if (definitions.some(definition => !isPlainRecord(definition) || typeof definition.id !== 'string' || !Array.isArray(definition.plugins))) {
      throw new Error('invalid preset definition')
    }
    const content = JSON.stringify(patch, null, 2) + '\n'
    const result = { routes, defs: definitions, content, hash: fingerprint(content) }
    // Internal, non-enumerable alias map for runtime role telemetry. It is not
    // part of the published patch, hash, stored config, or public result shape.
    try {
      const aliases = {}
      if (config && typeof config === 'object' && config.modes && typeof config.modes === 'object' && !Array.isArray(config.modes)) {
        for (const [modeId, mode] of Object.entries(config.modes)) {
          if (!mode || typeof mode !== 'object') continue
          const targets = {}
          for (const [field, key] of [['executor', 'relay_execute'], ['helper', 'relay_quick'], ['reviewer', 'relay_review']]) {
            if (typeof mode[field] === 'string' && mode[field]) targets[key] = mode[field]
          }
          aliases['relay-' + modeId] = {
            primary: typeof mode.primary === 'string' && mode.primary ? mode.primary : null,
            targets,
          }
        }
      }
      Object.defineProperty(result, 'aliases', { value: aliases, enumerable: false })
    } catch {}
    const costScheduler = host?.config?.costScheduler
    if (costScheduler !== undefined) result.costScheduler = JSON.parse(JSON.stringify(costScheduler))
    return result
  } catch {
    throw new Notice('配置无法编译。')
  }
}

function parseStoredState(raw) {
  if (!isPlainRecord(raw)) throw new Error('invalid relay state')
  if (raw.format !== STATE_FORMAT) throw new Error('unsupported relay state')
  if (!isPlainRecord(raw.draft)) throw new Error('invalid relay draft')
  if (raw.applied !== null && !isPlainRecord(raw.applied)) throw new Error('invalid applied relay config')
  if (!Array.isArray(raw.history) || raw.history.length > MAX_HISTORY || raw.history.some(item => !isPlainRecord(item))) {
    throw new Error('invalid relay history')
  }
  // Older format-1 records predate the saved flag. A stored record has, by
  // definition, been saved; only the unmaterialized initial state is unsaved.
  if (raw.saved !== undefined && typeof raw.saved !== 'boolean') throw new Error('invalid relay state flag')
  const saved = raw.saved === undefined ? true : raw.saved
  return {
    format: STATE_FORMAT,
    draft: clone(raw.draft),
    applied: raw.applied === null ? null : clone(raw.applied),
    history: raw.history.map(clone),
    saved,
  }
}

function createInitialState(configFactory) {
  const draft = configFactory()
  if (!isPlainRecord(draft)) throw new Error('defaults() must return a plain object')
  return { format: STATE_FORMAT, draft: clone(draft), applied: null, history: [], saved: false }
}

function revisionOf(state) {
  return fingerprint(canonical({ format: state.format, draft: state.draft, applied: state.applied, history: state.history, saved: state.saved }))
}

function normalizeProfileDir(dir) {
  let text = String(dir).replace(/\\/g, '/').replace(/\/+$/, '')
  if (process.platform === 'win32') text = text.toLowerCase()
  return text
}

/**
 * Stable, opaque storage domain name for the current DSH profile. The raw
 * profile directory or name never appears in the domain name or its file
 * name; only a SHA-256 prefix does. Profiles therefore get separate domains
 * even though dsh-storage-json shares one `storages` root.
 */
export function profileDomainName(ctx) {
  let profile
  try {
    profile = typeof ctx?.get === 'function' ? ctx.get('profileContext') : ctx?.profileContext
  } catch {
    profile = undefined
  }
  let identity
  if (profile && typeof profile === 'object' && typeof profile.dir === 'string' && profile.dir.trim() !== '') {
    identity = 'dir:' + normalizeProfileDir(profile.dir.trim())
  } else if (profile && typeof profile === 'object' && typeof profile.name === 'string' && profile.name.trim() !== '') {
    identity = 'name:' + profile.name.trim()
  } else {
    identity = 'no-profile'
  }
  return 'dsh_model_relay_' + fingerprint('dsh-model-relay/profile-domain/v1\0' + identity).slice(0, 24)
}

/** Domain spec accepted structurally by dsh-storage-domain's ctx.storageDomain.open(). */
export function createDomainSpec(domainName, configFactory = defaults) {
  return {
    name: domainName,
    version: DOMAIN_VERSION,
    layout: 'single',
    tables: {},
    global: {
      // DomainFacility calls schema.parse(raw) and wraps a throw as invalid-record.
      schema: { parse: raw => parseStoredState(raw) },
      initial: createInitialState(configFactory),
    },
  }
}

const storageFailure = error => {
  const code = typeof error?.code === 'string' && /^[a-z][a-z0-9-]{0,40}$/.test(error.code) ? error.code : 'unavailable'
  return 'DSH 持久化存储不可用（' + code + '），当前为只读诊断，不会写入或自动应用配置。'
}

/**
 * Open the profile-isolated relay domain. A missing or unusable storage
 * service yields a read-only in-memory view (canSave=false); it never applies
 * default configuration and never writes outside the storage service.
 */
export async function openProfileStore(ctx, options = {}) {
  const configFactory = options.configFactory ?? defaults
  let initial
  try {
    initial = createInitialState(configFactory)
  } catch {
    return new ProfileStore({ initial: { format: STATE_FORMAT, draft: {}, applied: null, history: [], saved: true }, canSave: false, issue: '默认配置不可用。' })
  }
  const domainName = options.domainName ?? profileDomainName(ctx)
  let facility
  try {
    facility = typeof ctx?.get === 'function' ? ctx.get('storageDomain') : undefined
  } catch {
    facility = undefined
  }
  if (!facility || typeof facility.open !== 'function') {
    return new ProfileStore({ initial, canSave: false, issue: '未检测到 DSH 持久化存储服务（storageDomain），当前为只读诊断，不会写入或自动应用配置。', domainName })
  }
  let domain
  try {
    domain = await facility.open(createDomainSpec(domainName, configFactory))
    if (!domain || typeof domain.global?.get !== 'function' || typeof domain.global?.set !== 'function') {
      throw new Error('invalid storage domain')
    }
    const state = parseStoredState(domain.global.get())
    return new ProfileStore({ domain, initial: state, canSave: true, issue: '', domainName })
  } catch (error) {
    if (domain && typeof domain.close === 'function') {
      try { await domain.close() } catch {}
    }
    return new ProfileStore({ initial, canSave: false, issue: storageFailure(error), domainName })
  }
}

/**
 * One open relay store. Reads are synchronous from the domain's in-memory
 * value. Every mutation is queued on one promise chain, re-reads the current
 * revision at its slot, and replaces the single global record in one atomic
 * backend write. Draft and applied configuration are separate fields.
 */
export class ProfileStore {
  constructor({ domain = null, initial, canSave, issue = '', domainName = null }) {
    this.domain = domain
    this.domainName = domainName
    this.canSave = canSave
    this.issue = issue
    this.closed = false
    this.memory = parseStoredState(initial)
    this.queue = Promise.resolve()
  }

  _current() {
    if (this.closed) throw new Notice('配置存储已关闭。')
    if (!this.domain) return parseStoredState(this.memory)
    return parseStoredState(this.domain.global.get())
  }

  _enqueue(job) {
    const run = this.queue.then(job, job)
    this.queue = run.then(() => {}, () => {})
    return run
  }

  async _write(next, expectedRevision) {
    const current = this._current()
    if (revisionOf(current) !== expectedRevision) throw new Notice(CONFLICT_MESSAGE)
    const state = parseStoredState(next)
    if (!this.domain || !this.canSave) throw new Notice(READ_ONLY_MESSAGE)
    try {
      await this.domain.global.set(state)
    } catch {
      this.canSave = false
      this.issue = '配置写入失败，已停止继续保存；请重新载入并检查 DSH 存储。'
      throw new Notice('无法将配置写入 DSH 持久化存储，草稿未保存。旧的应用版本保持不变。')
    }
  }

  /** Snapshot used by RPC read and the read-only model tool. */
  view() {
    const state = this._current()
    return {
      config: clone(state.draft),
      applied: state.applied === null ? null : clone(state.applied),
      history: state.history.map(clone),
      count: state.history.length,
      previous: state.history.length ? clone(state.history[state.history.length - 1]) : null,
      revision: revisionOf(state),
      canSave: Boolean(this.canSave && this.domain && !this.closed),
      storage: STORAGE,
      approved: state.applied !== null && sameConfig(state.draft, state.applied),
      // Pristine: never saved and never applied. Only then may the built-in
      // example modes be replaced during the first import.
      saved: state.saved,
      pristine: !state.saved && state.applied === null && state.history.length === 0,
      issue: this.issue,
    }
  }

  build(config) {
    return buildConfig(config)
  }

  /**
   * Preserve real mode identities and their permission roles. A draft may add
   * modes or change models, but once a configuration has been saved/applied it
   * cannot remove an existing mode or change an existing role. Only a pristine
   * built-in example state (never saved or applied) may drop built-in example
   * modes; built-in IDs that remain in the candidate must still keep their
   * correct role, so an imported quality/fast/review cannot widen permissions.
   */
  protect(before, next, options = {}) {
    const pristine = options?.pristine === true
    const beforeModes = isRecord(before?.modes) ? before.modes : {}
    const nextModes = isRecord(next?.modes) ? next.modes : {}
    if (!pristine) {
      for (const [id, mode] of Object.entries(beforeModes)) {
        if (!Object.hasOwn(nextModes, id) || nextModes[id]?.role !== mode?.role) {
          throw new Notice('不能移除现有模式或改变其权限角色。')
        }
      }
    }
    for (const [id, role] of Object.entries({ quality: 'lead', fast: 'execute', review: 'review' })) {
      if (nextModes[id] && nextModes[id].role !== role) throw new Notice('内置模式角色与原权限定义不符。')
    }
  }

  /** Save a new draft. Does not change the applied configuration. */
  async saveDraft({ expectedRevision, config }) {
    return this._enqueue(async () => {
      if (!this.canSave) throw new Notice(READ_ONLY_MESSAGE)
      const current = this._current()
      if (revisionOf(current) !== expectedRevision) throw new Notice(CONFLICT_MESSAGE)
      const result = buildConfig(config)
      const draft = clone(config)
      const semanticSame = sameConfig(draft, current.draft)
      const exactSame = JSON.stringify(draft) === JSON.stringify(current.draft)
      if (exactSame && current.saved) return { state: this.view(), result, changed: false }
      let history = current.history
      if (!semanticSame) {
        history = [...current.history, clone(current.draft)]
        if (history.length > MAX_HISTORY) history = history.slice(history.length - MAX_HISTORY)
      }
      // Any save, even of the untouched example, makes the real modes protected.
      await this._write({ format: STATE_FORMAT, draft, applied: current.applied, history, saved: true }, expectedRevision)
      return { state: this.view(), result, changed: true }
    })
  }

  /** Pop the newest history entry into the draft. Does not change applied. */
  async undoDraft({ expectedRevision }) {
    return this._enqueue(async () => {
      if (!this.canSave) throw new Notice(READ_ONLY_MESSAGE)
      const current = this._current()
      if (revisionOf(current) !== expectedRevision) throw new Notice(CONFLICT_MESSAGE)
      if (current.history.length === 0) throw new Notice('没有可撤销的更改。')
      const target = clone(current.history[current.history.length - 1])
      const result = buildConfig(target)
      const history = current.history.slice(0, -1)
      await this._write({ format: STATE_FORMAT, draft: target, applied: current.applied, history, saved: true }, expectedRevision)
      return { state: this.view(), result, changed: true }
    })
  }

  /** Record the current draft as the explicitly applied version after publication. */
  async markApplied({ expectedRevision }) {
    return this._enqueue(async () => {
      if (!this.canSave) throw new Notice(READ_ONLY_MESSAGE)
      const current = this._current()
      if (revisionOf(current) !== expectedRevision) throw new Notice(CONFLICT_MESSAGE)
      if (current.applied !== null && sameConfig(current.applied, current.draft)) return this.view()
      await this._write({ format: STATE_FORMAT, draft: current.draft, applied: clone(current.draft), history: current.history, saved: true }, expectedRevision)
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
