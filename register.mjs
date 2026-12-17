// Registration and client-side shape guards shared by the built browser module.
// The build inlines this file; no runtime imports or platform services live here.
export const RELAY_IMPORT_LIMIT = 512 * 1024
export const RELAY_EXPORT_NAME = 'dsh-model-relay.json'
const TOP_KEYS = new Set(['version', 'models', 'modes', 'instruction', 'costScheduler'])
const ROUTE_KEYS = new Set(['provider', 'model', 'reasoningEffort'])
const CANDIDATE_KEYS = new Set(['provider', 'model', 'reasoningEffort', 'tier', 'price', 'peakAware'])
const MAX_MODEL_CANDIDATES = 3
const MODE_KEYS = new Set(['name', 'role', 'primary', 'executor', 'helper', 'reviewer', 'instruction'])
const LEGACY_MODE_BACKUP_FIELDS = ['primaryBackups', 'executorBackups', 'helperBackups', 'reviewerBackups']
const ROLES = new Set(['lead', 'execute', 'review'])
const EFFORTS = new Set(['off', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'])
const RESERVED_NAMES = new Set(['__proto__', 'prototype', 'constructor'])
const RESERVED_MODE_IDS = new Set(['worker', 'critic', '__proto__', 'prototype', 'constructor'])
const COST_DEFAULT_TIMEZONE = 'Asia/Shanghai'
const COST_DEFAULT_ROLE_TIERS = Object.freeze({ executor: 3, helper: 1 })
const COST_SCHEDULER_KEYS = new Set(['enabled', 'timezone', 'peak', 'roleTiers'])
const COST_PEAK_KEYS = new Set(['weekdays', 'windows', 'multiplier', 'skipDates'])
const COST_WINDOW_KEYS = new Set(['start', 'end'])
const COST_ROLE_KEYS = new Set(['executor', 'helper'])
const ALIAS_RE = /^[A-Za-z][A-Za-z0-9_-]*$/
const MODE_ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const PROVIDER_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:@+\/-]*$/
const CREDENTIAL_NAME_RE = /^(?:api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|client[_-]?secret|secret[_-]?key|token|secret|password|passwd|pwd|credential|credentials|authorization|bearer|cookie)$/i
const CREDENTIAL_PATTERNS = [
  /\bsk-[A-Za-z0-9_-]{8,}\b/,
  /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bAIza[0-9A-Za-z_-]{20,}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/,
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/,
  /\bBearer\s+[A-Za-z0-9._~+\/=-]{8,}/i,
  /[a-z][a-z0-9+.-]*:\/\/[^\s/@:]+:[^\s/@]+@/i,
  /\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|client[_-]?secret|secret[_-]?key|password|passwd|credential)\b\s*[:=]\s*["']?(?=[A-Za-z0-9_.\/+=-]*[0-9])[A-Za-z0-9_.\/+=-]{8,}/i,
  /(?:密钥|令牌|口令|密码|凭证)\s*[:=：]\s*["']?[A-Za-z0-9_.\/+=-]{6,}/,
]

export class RelayFormatError extends Error {
  constructor(code, params = {}) {
    super(code)
    this.name = 'RelayFormatError'
    this.code = code
    this.params = params
  }
}

/** Register the root sidebar entry and main panel with only this caller's slot effects. */
export function register(ctx, key, t, Panel, Icon) {
  const offMain = ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key,
  }, Panel))
  const offIcon = ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: key,
    order: 40,
    label: () => t('title'),
  }, Icon))
  return () => {
    offIcon()
    offMain()
  }
}

function own(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key)
}

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function pathOf(base, key) {
  return /^[A-Za-z0-9_-]+$/.test(key) ? base + '.' + key : base + '[' + JSON.stringify(key) + ']'
}

function assertOnly(object, allowed, path) {
  for (const key of Object.keys(object)) {
    if (CREDENTIAL_NAME_RE.test(key)) throw new RelayFormatError('credentials', { path: pathOf(path, key) })
    if (!allowed.has(key)) throw new RelayFormatError('unknownKey', { path: pathOf(path, key), field: key })
  }
}

function assertNoCredentials(text) {
  for (const pattern of CREDENTIAL_PATTERNS) {
    if (pattern.test(text)) throw new RelayFormatError('credentials')
  }
}

function text(value, path, max, pattern, multiline = false) {
  if (typeof value !== 'string') throw new RelayFormatError('invalidType', { path })
  let result = value
  if (multiline) {
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(result)) throw new RelayFormatError('invalidValue', { path })
    result = result.replace(/\r\n?/g, '\n').trim()
  } else {
    if (/[\u0000-\u001f\u007f]/.test(result)) throw new RelayFormatError('invalidValue', { path })
    result = result.trim()
  }
  if (!result.length) throw new RelayFormatError('missingKey', { path })
  if (result.length > max) throw new RelayFormatError('limitExceeded', { path, max })
  if (pattern && !pattern.test(result)) throw new RelayFormatError('invalidValue', { path })
  assertNoCredentials(result)
  return result
}

function requireKey(object, key, path) {
  if (!own(object, key)) throw new RelayFormatError('missingKey', { path: pathOf(path, key) })
  return object[key]
}

/** Normalize and validate one candidate model (tier default 3, price optional, peakAware default false). */
function normalizeModelCandidate(rawCandidate, path, options = {}) {
  const allowNumericText = options && options.allowNumericText === true
  if (!record(rawCandidate)) throw new RelayFormatError('invalidType', { path })
  assertOnly(rawCandidate, CANDIDATE_KEYS, path)
  const provider = text(requireKey(rawCandidate, 'provider', path), pathOf(path, 'provider'), 64, PROVIDER_RE)
  const model = text(requireKey(rawCandidate, 'model', path), pathOf(path, 'model'), 128, MODEL_RE)
  const candidate = { provider, model }
  if (own(rawCandidate, 'reasoningEffort')) {
    const effort = requireKey(rawCandidate, 'reasoningEffort', path)
    if (typeof effort !== 'string' || !EFFORTS.has(effort)) throw new RelayFormatError('invalidValue', { path: pathOf(path, 'reasoningEffort') })
    candidate.reasoningEffort = effort
  }
  let tier = 3
  if (own(rawCandidate, 'tier')) {
    const value = rawCandidate.tier
    if (typeof value !== 'number') throw new RelayFormatError('invalidType', { path: pathOf(path, 'tier') })
    if (!Number.isInteger(value) || value < 1 || value > 3) throw new RelayFormatError('invalidCandidate', { path: pathOf(path, 'tier') })
    tier = value
  }
  candidate.tier = tier
  let price
  let hasPrice = false
  if (own(rawCandidate, 'price')) {
    const rawPrice = rawCandidate.price
    if (typeof rawPrice === 'number') { price = rawPrice; hasPrice = true }
    else if (allowNumericText && typeof rawPrice === 'string') {
      const trimmed = rawPrice.trim()
      if (trimmed !== '') { price = Number(trimmed); hasPrice = true }
    } else throw new RelayFormatError('invalidType', { path: pathOf(path, 'price') })
    if (hasPrice && (!Number.isFinite(price) || price < 0)) throw new RelayFormatError('invalidCandidate', { path: pathOf(path, 'price') })
  }
  if (hasPrice) candidate.price = price
  let peakAware = false
  if (own(rawCandidate, 'peakAware')) {
    if (typeof rawCandidate.peakAware !== 'boolean') throw new RelayFormatError('invalidType', { path: pathOf(path, 'peakAware') })
    peakAware = rawCandidate.peakAware
  }
  candidate.peakAware = peakAware
  return candidate
}

/** Normalize one model alias: legacy shorthand route, or an exclusive candidates array (1..3, no duplicate normalized route). */
function normalizeModelEntry(rawRoute, path, options = {}) {
  if (!record(rawRoute)) throw new RelayFormatError('invalidShape')
  if (own(rawRoute, 'candidates')) {
    for (const key of Object.keys(rawRoute)) {
      if (key === 'candidates') continue
      if (CREDENTIAL_NAME_RE.test(key)) throw new RelayFormatError('credentials', { path: pathOf(path, key) })
      throw new RelayFormatError('unknownKey', { path: pathOf(path, key), field: key })
    }
    const rawCandidates = rawRoute.candidates
    const candidatesPath = pathOf(path, 'candidates')
    if (!Array.isArray(rawCandidates)) throw new RelayFormatError('invalidType', { path: candidatesPath })
    if (rawCandidates.length === 0) throw new RelayFormatError('invalidCandidate', { path: candidatesPath })
    if (rawCandidates.length > MAX_MODEL_CANDIDATES) throw new RelayFormatError('limitExceeded', { path: candidatesPath, max: MAX_MODEL_CANDIDATES })
    const candidates = []
    const seen = new Set()
    rawCandidates.forEach((rawCandidate, index) => {
      const base = candidatesPath + '[' + index + ']'
      const candidate = normalizeModelCandidate(rawCandidate, base, options)
      const routeKey = [candidate.provider, candidate.model, candidate.reasoningEffort || ''].join('\u0000')
      if (seen.has(routeKey)) throw new RelayFormatError('invalidCandidate', { path: base })
      seen.add(routeKey)
      candidates.push(candidate)
    })
    return { candidates }
  }
  assertOnly(rawRoute, ROUTE_KEYS, path)
  const provider = text(requireKey(rawRoute, 'provider', path), pathOf(path, 'provider'), 64, PROVIDER_RE)
  const model = text(requireKey(rawRoute, 'model', path), pathOf(path, 'model'), 128, MODEL_RE)
  const route = { provider, model }
  if (own(rawRoute, 'reasoningEffort')) {
    const effort = requireKey(rawRoute, 'reasoningEffort', path)
    if (typeof effort !== 'string' || !EFFORTS.has(effort)) throw new RelayFormatError('invalidValue', { path: pathOf(path, 'reasoningEffort') })
    route.reasoningEffort = effort
  }
  return route
}

/**
 * Validate and normalize a draft models map for the editor. Prices may still be numeric text;
 * empty text means unpriced. Errors carry alias-relative paths for inline candidate feedback.
 */
export function validateDraftModels(rawModels, options = {}) {
  const allowNumericText = options && options.allowNumericText === true
  if (!record(rawModels)) return { ok: false, models: null, errors: [{ alias: null, path: '', code: 'invalidShape', params: {} }] }
  const errors = []
  const models = {}
  for (const alias of Object.keys(rawModels)) {
    const basePath = pathOf('$.models', alias)
    try {
      if (CREDENTIAL_NAME_RE.test(alias)) throw new RelayFormatError('credentials', { path: basePath })
      if (RESERVED_NAMES.has(alias) || alias.length > 32 || !ALIAS_RE.test(alias)) throw new RelayFormatError('invalidAlias', { path: basePath })
      const normalized = normalizeModelEntry(rawModels[alias], basePath, { allowNumericText })
      Object.defineProperty(models, alias, { value: normalized, enumerable: true, writable: true, configurable: true })
    } catch (error) {
      if (!(error instanceof RelayFormatError)) throw error
      const full = error.params && typeof error.params.path === 'string' ? error.params.path : ''
      let rel = ''
      if (full.startsWith(basePath + '.')) rel = full.slice(basePath.length + 1)
      else if (full.startsWith(basePath + '[')) rel = full.slice(basePath.length)
      errors.push({ alias, path: rel, code: error.code, params: { ...(error.params || {}), path: rel } })
    }
  }
  if (errors.length > 0) return { ok: false, models: null, errors }
  return { ok: true, models, errors: [] }
}

/** Ordered candidate view of an alias; a legacy shorthand route appears as one candidate. */
export function modelCandidatesOf(model) {
  if (!record(model)) return []
  if (Array.isArray(model.candidates)) return model.candidates.map(candidate => record(candidate) ? candidate : {})
  if (!own(model, 'provider') && !own(model, 'model')) return []
  const candidate = {}
  if (own(model, 'provider')) candidate.provider = model.provider
  if (own(model, 'model')) candidate.model = model.model
  if (model.reasoningEffort) candidate.reasoningEffort = model.reasoningEffort
  candidate.tier = 3
  candidate.peakAware = false
  return [candidate]
}

/** Flat provider/model/reasoningEffort route of the primary (first) candidate of an alias. */
export function primaryModelRoute(model) {
  if (!record(model)) return null
  const first = Array.isArray(model.candidates) ? model.candidates[0] : model
  if (!record(first)) return null
  const route = {}
  if (own(first, 'provider')) route.provider = first.provider
  if (own(first, 'model')) route.model = first.model
  if (first.reasoningEffort) route.reasoningEffort = first.reasoningEffort
  return (own(route, 'provider') || own(route, 'model')) ? route : null
}
/** Default peak policy used when the scheduler editor is first enabled. */
export function defaultCostPeak() {
  return { weekdays: [1, 2, 3, 4, 5], windows: [{ start: '09:00', end: '12:00' }, { start: '14:00', end: '18:00' }], multiplier: 2, skipDates: [] }
}

/** Default cost scheduling policy (form defaults; candidates live on each model alias). */
export function defaultCostScheduler() {
  return { enabled: true, timezone: COST_DEFAULT_TIMEZONE, peak: defaultCostPeak(), roleTiers: { ...COST_DEFAULT_ROLE_TIERS } }
}

function costIsRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function costParseNumber(value, allowNumericText) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (allowNumericText && typeof value === 'string') {
    const text = value.trim()
    if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) return null
    const parsed = Number(text)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function costValidTime(value) {
  return typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
}

function costValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  const date = new Date(0)
  date.setUTCHours(0, 0, 0, 0)
  date.setUTCFullYear(year, month - 1, day)
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

function costValidTimezone(value) {
  if (typeof value !== 'string' || !value.trim()) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value.trim() }).format(0)
    return true
  } catch {
    return false
  }
}

/**
 * Validate and normalize a costScheduler object. Import/export uses strict numeric
 * types; the editor passes allowNumericText so intermediate input strings can be
 * shown with local errors and normalized before a draft is submitted.
 */
export function validateCostScheduler(raw, models, options = {}) {
  const allowNumericText = options && options.allowNumericText === true
  const errors = []
  const add = (path, code) => { errors.push({ path, code }) }
  const failed = () => ({ ok: false, settings: null, errors })
  if (!costIsRecord(raw)) { add('', 'object'); return failed() }
  for (const key of Object.keys(raw)) if (!COST_SCHEDULER_KEYS.has(key)) add(key, 'unknownField')
  let enabled = true
  if (own(raw, 'enabled')) {
    if (typeof raw.enabled !== 'boolean') add('enabled', 'boolean')
    else enabled = raw.enabled
  }
  let timezone = COST_DEFAULT_TIMEZONE
  if (own(raw, 'timezone')) {
    if (typeof raw.timezone !== 'string' || !raw.timezone.trim()) add('timezone', 'timezone')
    else if (!costValidTimezone(raw.timezone)) add('timezone', 'timezone')
    else timezone = raw.timezone.trim()
  }
  const roleTiers = { ...COST_DEFAULT_ROLE_TIERS }
  if (own(raw, 'roleTiers')) {
    if (!costIsRecord(raw.roleTiers)) add('roleTiers', 'object')
    else {
      for (const key of Object.keys(raw.roleTiers)) if (!COST_ROLE_KEYS.has(key)) add('roleTiers.' + key, 'unknownField')
      for (const role of ['executor', 'helper']) {
        if (!own(raw.roleTiers, role)) continue
        const value = raw.roleTiers[role]
        if (!Number.isInteger(value) || value < 1 || value > 3) add('roleTiers.' + role, 'tier')
        else roleTiers[role] = value
      }
    }
  }
  let peak = null
  if (own(raw, 'peak')) {
    const rawPeak = raw.peak
    if (!costIsRecord(rawPeak)) add('peak', 'object')
    else {
      for (const key of Object.keys(rawPeak)) if (!COST_PEAK_KEYS.has(key)) add('peak.' + key, 'unknownField')
      let weekdays = []
      if (!own(rawPeak, 'weekdays')) add('peak.weekdays', 'required')
      else if (!Array.isArray(rawPeak.weekdays)) add('peak.weekdays', 'array')
      else {
        rawPeak.weekdays.forEach((day, index) => {
          if (!Number.isInteger(day) || day < 1 || day > 7) add('peak.weekdays[' + index + ']', 'weekday')
          else weekdays.push(day)
        })
      }
      const windows = []
      if (!own(rawPeak, 'windows')) add('peak.windows', 'required')
      else if (!Array.isArray(rawPeak.windows)) add('peak.windows', 'array')
      else {
        rawPeak.windows.forEach((window, index) => {
          const base = 'peak.windows[' + index + ']'
          if (!costIsRecord(window)) { add(base, 'object'); return }
          for (const key of Object.keys(window)) if (!COST_WINDOW_KEYS.has(key)) add(base + '.' + key, 'unknownField')
          let start = null, end = null
          if (!own(window, 'start')) add(base + '.start', 'required')
          else if (!costValidTime(window.start)) add(base + '.start', 'time')
          else start = window.start
          if (!own(window, 'end')) add(base + '.end', 'required')
          else if (!costValidTime(window.end)) add(base + '.end', 'time')
          else end = window.end
          if (start && end && start >= end) add(base + '.end', 'windowOrder')
          windows.push({ start: start || '', end: end || '' })
        })
      }
      let multiplier = 2
      if (!own(rawPeak, 'multiplier')) add('peak.multiplier', 'required')
      else {
        const parsed = costParseNumber(rawPeak.multiplier, allowNumericText)
        if (parsed === null) add('peak.multiplier', 'number')
        else if (!(parsed > 0)) add('peak.multiplier', 'multiplier')
        else multiplier = parsed
      }
      let skipDates = []
      const hasSkipDates = own(rawPeak, 'skipDates')
      if (hasSkipDates) {
        if (!Array.isArray(rawPeak.skipDates)) add('peak.skipDates', 'array')
        else {
          rawPeak.skipDates.forEach((date, index) => {
            if (!costValidDate(date)) add('peak.skipDates[' + index + ']', 'date')
            else skipDates.push(date)
          })
        }
      }
      peak = { weekdays, windows, multiplier }
      if (hasSkipDates) peak.skipDates = skipDates
    }
  }
  if (errors.length > 0) return failed()
  const settings = { enabled, timezone, roleTiers }
  if (peak) settings.peak = peak
  return { ok: true, settings, errors: [] }
}
/** Local weekday/date/time for an instant in an IANA timezone (no external libraries). */
export function costLocalParts(now, timezone) {
  const zone = typeof timezone === 'string' && timezone.trim() ? timezone.trim() : COST_DEFAULT_TIMEZONE
  const instant = now instanceof Date ? now : new Date(now)
  if (!Number.isFinite(instant.getTime())) return null
  let parts
  try {
    parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(instant)
  } catch {
    return null
  }
  const read = type => { const part = parts.find(item => item.type === type); return part ? part.value : '' }
  const weekdayNames = { Sun: 7, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }
  const weekday = weekdayNames[read('weekday')]
  const year = read('year'), month = read('month'), day = read('day')
  let hour = read('hour'), minute = read('minute') || '00'
  if (hour === '24') hour = '00'
  if (!weekday || !/^\d{4}$/.test(year) || !/^\d{2}$/.test(month) || !/^\d{2}$/.test(day) || !/^\d{2}$/.test(hour)) return null
  return { weekday, date: year + '-' + month + '-' + day, time: hour.padStart(2, '0') + ':' + minute.padStart(2, '0') }
}

/** Current peak state for a scheduler snapshot; start is inclusive and end is exclusive. */
export function costPeakState(settings, now) {
  const raw = costIsRecord(settings) ? settings : {}
  const timezone = typeof raw.timezone === 'string' && raw.timezone.trim() ? raw.timezone.trim() : COST_DEFAULT_TIMEZONE
  const local = costLocalParts(now, timezone)
  if (!local) return { valid: false, inPeak: false, reason: 'invalid-timezone', local: null, multiplier: 1, timezone }
  const peak = costIsRecord(raw.peak) ? raw.peak : null
  if (!peak) return { valid: true, inPeak: false, reason: 'no-peak', local, multiplier: 1, timezone }
  const multiplier = typeof peak.multiplier === 'number' && Number.isFinite(peak.multiplier) && peak.multiplier > 0 ? peak.multiplier : 1
  const weekdays = Array.isArray(peak.weekdays) ? peak.weekdays : []
  if (!weekdays.includes(local.weekday)) return { valid: true, inPeak: false, reason: 'non-peak-weekday', local, multiplier, timezone }
  const skipDates = Array.isArray(peak.skipDates) ? peak.skipDates : []
  if (skipDates.includes(local.date)) return { valid: true, inPeak: false, reason: 'skip-date', local, multiplier, timezone }
  const windows = Array.isArray(peak.windows) ? peak.windows : []
  const inWindow = windows.some(window => costIsRecord(window) && typeof window.start === 'string' && typeof window.end === 'string' && window.start <= local.time && local.time < window.end)
  return { valid: true, inPeak: inWindow, reason: inWindow ? 'peak' : 'outside-window', local, multiplier, timezone }
}

/** Minimum tier a role requires; missing or invalid values fall back to 3/1. */
export function costRoleTier(settings, role) {
  const raw = costIsRecord(settings) && costIsRecord(settings.roleTiers) ? settings.roleTiers : {}
  const value = raw[role]
  if (Number.isInteger(value) && value >= 1 && value <= 3) return value
  return role === 'helper' ? COST_DEFAULT_ROLE_TIERS.helper : COST_DEFAULT_ROLE_TIERS.executor
}

/** Model aliases bound to a scheduled role (executor or helper), in mode-binding order. */
export function costBoundAliases(models, modes, role) {
  const aliases = []
  const add = alias => { if (typeof alias === 'string' && alias && models && own(models, alias) && !aliases.includes(alias)) aliases.push(alias) }
  if (!costIsRecord(models) || !costIsRecord(modes)) return aliases
  for (const modeId of Object.keys(modes)) {
    const mode = modes[modeId]
    if (!costIsRecord(mode)) continue
    if (role === 'executor') {
      if (mode.role === 'execute') add(mode.primary)
      if (mode.role === 'lead' || mode.role === 'execute') add(mode.executor)
    } else if (role === 'helper') {
      if (mode.role === 'lead' || mode.role === 'execute') add(mode.helper)
    }
  }
  return aliases
}

/**
 * Static preview from the draft costScheduler, models and modes at `now`.
 * Candidates are read only from aliases bound to scheduled role slots:
 * executor = execute primary + executor targets; helper = helper targets.
 * Unpriced candidates never participate; effective cost is price times the peak multiplier when peak-aware.
 */
export function costPreview(settings, models, modes, now) {
  const raw = costIsRecord(settings) ? settings : {}
  const peak = costPeakState(raw, now)
  const enabled = raw.enabled !== false
  const roles = { executor: null, helper: null }
  const bindings = { executor: costBoundAliases(models, modes, 'executor'), helper: costBoundAliases(models, modes, 'helper') }
  if (enabled) {
    for (const role of ['executor', 'helper']) {
      const minTier = costRoleTier(raw, role)
      let best = null
      for (const alias of bindings[role]) {
        const model = models[alias]
        const candidates = Array.isArray(model && model.candidates) ? model.candidates : []
        candidates.forEach((candidate, index) => {
          if (!costIsRecord(candidate)) return
          const tier = candidate.tier === undefined ? 3 : candidate.tier
          if (!Number.isInteger(tier) || tier < minTier) return
          if (typeof candidate.price !== 'number' || !Number.isFinite(candidate.price) || candidate.price < 0) return
          const peakAware = candidate.peakAware === true
          const appliedMultiplier = peakAware && peak.inPeak && peak.multiplier > 0 ? peak.multiplier : 1
          const effectiveCost = candidate.price * appliedMultiplier
          if (!best || effectiveCost < best.effectiveCost) {
            best = { alias, tier, basePrice: candidate.price, effectiveCost, peakAware, inPeak: peakAware && peak.inPeak, appliedMultiplier, candidateIndex: index }
          }
        })
      }
      roles[role] = best
    }
  }
  return { enabled, local: peak.local, peak: { valid: peak.valid, inPeak: peak.inPeak, reason: peak.reason, multiplier: peak.multiplier }, bindings, roles }
}
function normalizeDraft(raw) {
  if (!record(raw)) throw new RelayFormatError('invalidShape')
  assertOnly(raw, TOP_KEYS, '$')
  if (requireKey(raw, 'version', '$') !== 1) throw new RelayFormatError('invalidVersion')
  const rawModels = requireKey(raw, 'models', '$')
  if (!record(rawModels)) throw new RelayFormatError('invalidShape')
  const aliases = Object.keys(rawModels)
  if (!aliases.length) throw new RelayFormatError('missingModels')
  if (aliases.length > 32) throw new RelayFormatError('limitExceeded', { path: '$.models', max: 32 })
  const models = {}
  for (const alias of aliases) {
    if (CREDENTIAL_NAME_RE.test(alias)) throw new RelayFormatError('credentials', { path: pathOf('$.models', alias) })
    if (RESERVED_NAMES.has(alias) || alias.length > 32 || !ALIAS_RE.test(alias)) throw new RelayFormatError('invalidAlias', { path: pathOf('$.models', alias) })
    const path = pathOf('$.models', alias)
    const normalizedModel = normalizeModelEntry(rawModels[alias], path)
    Object.defineProperty(models, alias, { value: normalizedModel, enumerable: true, writable: true, configurable: true })
  }
  const rawModes = requireKey(raw, 'modes', '$')
  if (!record(rawModes)) throw new RelayFormatError('invalidShape')
  const modeIds = Object.keys(rawModes)
  if (!modeIds.length) throw new RelayFormatError('missingModes')
  if (modeIds.length > 24) throw new RelayFormatError('limitExceeded', { path: '$.modes', max: 24 })
  const modes = {}
  let instructionTotal = 0
  for (const modeId of modeIds) {
    if (CREDENTIAL_NAME_RE.test(modeId)) throw new RelayFormatError('credentials', { path: pathOf('$.modes', modeId) })
    if (RESERVED_MODE_IDS.has(modeId) || modeId.length > 32 || !MODE_ID_RE.test(modeId)) throw new RelayFormatError('invalidModeId', { path: pathOf('$.modes', modeId) })
    const rawMode = rawModes[modeId]
    const path = pathOf('$.modes', modeId)
    if (!record(rawMode)) throw new RelayFormatError('invalidShape')
    for (const legacyField of LEGACY_MODE_BACKUP_FIELDS) {
      if (own(rawMode, legacyField)) throw new RelayFormatError('modeBackupsRemoved', { path: pathOf(path, legacyField) })
    }
    assertOnly(rawMode, MODE_KEYS, path)
    const name = text(requireKey(rawMode, 'name', path), pathOf(path, 'name'), 64)
    const role = requireKey(rawMode, 'role', path)
    if (typeof role !== 'string' || !ROLES.has(role)) throw new RelayFormatError('invalidValue', { path: pathOf(path, 'role') })
    const ref = (field, required = false) => {
      if (!own(rawMode, field)) {
        if (required) throw new RelayFormatError(field === 'executor' && role === 'lead' ? 'missingExecutor' : 'missingKey', { path: pathOf(path, field) })
        return undefined
      }
      const value = requireKey(rawMode, field, path)
      if (typeof value !== 'string' || !own(models, value)) throw new RelayFormatError('danglingReference', { path: pathOf(path, field) })
      return value
    }
    const primary = ref('primary', true)
    if (role === 'review' && ['executor', 'helper', 'reviewer'].some(field => own(rawMode, field))) throw new RelayFormatError('reviewDelegation', { path })
    const mode = { name, role, primary }
    for (const field of ['executor', 'helper', 'reviewer']) {
      const value = ref(field, role === 'lead' && field === 'executor')
      if (value !== undefined) mode[field] = value
    }
    if (own(rawMode, 'instruction')) {
      const instruction = text(requireKey(rawMode, 'instruction', path), pathOf(path, 'instruction'), 4000, undefined, true)
      instructionTotal += instruction.length
      mode.instruction = instruction
    }
    Object.defineProperty(modes, modeId, { value: mode, enumerable: true, writable: true, configurable: true })
  }
  const normalized = { version: 1, models, modes }
  if (own(raw, 'instruction')) {
    const instruction = text(requireKey(raw, 'instruction', '$'), '$.instruction', 4000, undefined, true)
    instructionTotal += instruction.length
    normalized.instruction = instruction
  }
  if (instructionTotal > 8000) throw new RelayFormatError('limitExceeded', { path: '$.instruction', max: 8000 })
  if (own(raw, 'costScheduler')) {
    if (record(raw.costScheduler) && own(raw.costScheduler, 'candidates')) throw new RelayFormatError('costCandidatesMoved', { path: '$.costScheduler.candidates' })
    const checked = validateCostScheduler(raw.costScheduler, models)
    if (!checked.ok) {
      const first = checked.errors[0] || { path: '' }
      throw new RelayFormatError('invalidCostScheduler', { path: first.path ? '$.costScheduler.' + first.path : '$.costScheduler' })
    }
    normalized.costScheduler = checked.settings
  }
  return normalized
}

/** Parse a legacy relay.json as a preview draft. No credentials or unknown fields pass. */
export function parseRelayImport(input) {
  if (typeof input !== 'string') throw new RelayFormatError('invalidJson')
  const source = input.replace(/^\uFEFF/, '')
  const bytes = new TextEncoder().encode(source).length
  if (bytes > RELAY_IMPORT_LIMIT) throw new RelayFormatError('tooLarge', { max: 512 })
  let raw
  try { raw = JSON.parse(source) } catch { throw new RelayFormatError('invalidJson') }
  const config = normalizeDraft(raw)
  const modeNames = Object.keys(config.modes).map(id => config.modes[id].name)
  return {
    config,
    summary: {
      models: Object.keys(config.models).length,
      modes: Object.keys(config.modes).length,
      aliases: Object.keys(config.models),
      modeNames,
    },
  }
}

/** Resolve the run state from the Host snapshot without conflating recorded vs active. */
export function relayRunState(data) {
  const runtime = data && data.runtime && typeof data.runtime === 'object' ? data.runtime : {}
  const approved = !!(data && data.approved === true)
  const appliedActive = runtime.appliedActive === true || (runtime.appliedActive === undefined && runtime.active === true)
  const draftActive = runtime.draftActive === true
  const foreign = runtime.foreign === true
  const kind = approved && appliedActive ? 'applied'
    : approved ? 'startup-failed'
    : appliedActive ? 'old-running'
    : draftActive ? 'draft-running'
    : 'inactive'
  return { kind, approved, appliedActive, draftActive, foreign }
}

export const GUARD_DEFAULTS = Object.freeze({
  enabled: true,
  reserve5hPercent: 5,
  reserve7dPercent: 5,
  quotasPath: '~/.config/magpie/quotas.json',
  autoRestore: false,
  fallback: Object.freeze({ provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' }),
})

const GUARD_STATUSES = new Set(['ok', 'disabled', 'missing', 'invalid', 'unreadable', 'storage-unavailable'])
const GUARD_EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g
const GUARD_SECRET_RE = /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{8,}\b|\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b|\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b|\bBearer\s+[A-Za-z0-9._~+\/=-]{8,}/gi

function guardText(value, max = 1000) {
  return typeof value === 'string' ? value.slice(0, max) : ''
}

function guardCopy(value, max = 1000) {
  return guardText(value, max).replace(GUARD_SECRET_RE, '…').replace(GUARD_EMAIL_RE, '…').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
}

function guardPercent(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && value >= 0 && value <= 100 ? value : fallback
}

function guardRemaining(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function guardRouteValue(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const provider = guardText(raw.provider, 128)
  const model = guardText(raw.model, 256)
  if (!provider && !model) return null
  const route = { provider, model }
  const effort = guardText(raw.reasoningEffort, 32)
  if (effort) route.reasoningEffort = effort
  return route
}

/** Project a backend quotaGuard snapshot onto display-safe fields only (never accounts or file text). */
export function guardSnapshotView(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const rawSettings = raw.settings && typeof raw.settings === 'object' && !Array.isArray(raw.settings) ? raw.settings : {}
  const settings = {
    enabled: rawSettings.enabled !== false,
    reserve5hPercent: guardPercent(rawSettings.reserve5hPercent, GUARD_DEFAULTS.reserve5hPercent),
    reserve7dPercent: guardPercent(rawSettings.reserve7dPercent, GUARD_DEFAULTS.reserve7dPercent),
    quotasPath: guardText(rawSettings.quotasPath, 4096) || GUARD_DEFAULTS.quotasPath,
    autoRestore: rawSettings.autoRestore === true,
  }
  const status = GUARD_STATUSES.has(raw.status) ? raw.status : 'unreadable'
  const pressureRaw = raw.pressure && typeof raw.pressure === 'object' && !Array.isArray(raw.pressure) ? raw.pressure : null
  const pressure = pressureRaw ? {
    over: pressureRaw.over === true,
    accounts: typeof pressureRaw.accounts === 'number' && Number.isFinite(pressureRaw.accounts) && pressureRaw.accounts >= 0 ? Math.floor(pressureRaw.accounts) : null,
    best5hRemaining: guardRemaining(pressureRaw.best5hRemaining),
    best7dRemaining: guardRemaining(pressureRaw.best7dRemaining),
    reason: guardCopy(pressureRaw.reason, 500),
  } : null
  const lastRaw = raw.lastSwitch && typeof raw.lastSwitch === 'object' && !Array.isArray(raw.lastSwitch) ? raw.lastSwitch : null
  const lastSwitch = lastRaw ? {
    at: guardText(lastRaw.at, 80),
    from: guardRouteValue(lastRaw.from),
    to: guardRouteValue(lastRaw.to),
    reason: guardCopy(lastRaw.reason, 500),
    forced: lastRaw.forced === true,
  } : null
  const lastRestoreRaw = raw.lastRestore && typeof raw.lastRestore === 'object' && !Array.isArray(raw.lastRestore) ? raw.lastRestore : null
  let lastRestore = null
  if (lastRestoreRaw && lastRestoreRaw.reason === 'quota-recovered' && typeof lastRestoreRaw.at === 'string') {
    const restoredFrom = guardRouteValue(lastRestoreRaw.from)
    const restoredTo = guardRouteValue(lastRestoreRaw.to)
    if (restoredFrom && restoredTo && lastRestoreRaw.at.length > 0) {
      lastRestore = { at: guardText(lastRestoreRaw.at, 80), from: restoredFrom, to: restoredTo, reason: 'quota-recovered' }
    }
  }
  const pendingRestores = typeof raw.pendingRestores === 'number' && Number.isFinite(raw.pendingRestores) && raw.pendingRestores >= 0
    ? Math.min(Math.floor(raw.pendingRestores), Number.MAX_SAFE_INTEGER)
    : 0
  const providerSet = new Set()
  if (Array.isArray(raw.guardedProviders)) {
    for (const item of raw.guardedProviders) {
      if (providerSet.size >= 32) break
      if (typeof item === 'string' && item.length > 0 && item.length <= 128) providerSet.add(item)
    }
  }
  return {
    settings,
    revision: guardText(raw.revision, 256),
    canSave: raw.canSave === true,
    guardedProviders: [...providerSet],
    fallback: guardRouteValue(raw.fallback) || { provider: GUARD_DEFAULTS.fallback.provider, model: GUARD_DEFAULTS.fallback.model, reasoningEffort: GUARD_DEFAULTS.fallback.reasoningEffort },
    status,
    issue: guardCopy(raw.issue, 1000),
    pressure,
    lastSwitch,
    lastRestore,
    pendingRestores,
  }
}

/** Convert saved guard settings into editable local form values (numeric inputs stay strings). */
export function guardFormFromSettings(settings) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return null
  const text = (value, fallback) => typeof value === 'number' && Number.isFinite(value) ? String(value) : String(fallback)
  return {
    enabled: settings.enabled !== false,
    reserve5hPercent: text(settings.reserve5hPercent, GUARD_DEFAULTS.reserve5hPercent),
    reserve7dPercent: text(settings.reserve7dPercent, GUARD_DEFAULTS.reserve7dPercent),
    quotasPath: typeof settings.quotasPath === 'string' ? settings.quotasPath : GUARD_DEFAULTS.quotasPath,
    autoRestore: settings.autoRestore === true,
  }
}

/** Validate the untrusted local guard form; never returns settings unless every field is valid. */
export function validateGuardForm(form) {
  if (!form || typeof form !== 'object' || Array.isArray(form)) {
    return { ok: false, settings: null, errors: { form: 'invalid' } }
  }
  const errors = {}
  const percent = (raw, field) => {
    const value = typeof raw === 'number' && Number.isFinite(raw) ? String(raw) : typeof raw === 'string' ? raw.trim() : ''
    if (!/^\d{1,3}$/.test(value)) { errors[field] = 'integer'; return null }
    const parsed = Number(value)
    if (parsed < 0 || parsed > 100) { errors[field] = 'range'; return null }
    return parsed
  }
  const reserve5hPercent = percent(form.reserve5hPercent, 'reserve5hPercent')
  const reserve7dPercent = percent(form.reserve7dPercent, 'reserve7dPercent')
  let autoRestore = false
  if (form.autoRestore !== undefined && typeof form.autoRestore !== 'boolean') errors.autoRestore = 'invalid'
  else autoRestore = form.autoRestore === true
  const quotasPath = typeof form.quotasPath === 'string' ? form.quotasPath.trim() : ''
  if (!quotasPath) errors.quotasPath = 'required'
  else if (/[\u0000-\u001f\u007f]/.test(quotasPath)) errors.quotasPath = 'control'
  else if (quotasPath.length > 4096) errors.quotasPath = 'limit'
  else if (quotasPath.startsWith('\\\\') || quotasPath.startsWith('//') || /^\\(?:\?\?|\.|Device(?:\\|$)|GLOBAL\?\?(?:\\|$))/i.test(quotasPath)) errors.quotasPath = 'unsafe'
  if (Object.keys(errors).length > 0) return { ok: false, settings: null, errors }
  return {
    ok: true,
    settings: {
      enabled: form.enabled !== false,
      reserve5hPercent,
      reserve7dPercent,
      quotasPath,
      autoRestore,
    },
    errors: {},
  }
}

/** Build the guardSave RPC payload from valid local input and the current guard revision. */
export function guardSavePayload(form, quotaGuard) {
  const checked = validateGuardForm(form)
  if (!checked.ok) return null
  if (!quotaGuard || typeof quotaGuard !== 'object' || typeof quotaGuard.revision !== 'string') return null
  return { action: 'guardSave', settings: checked.settings, revision: quotaGuard.revision }
}

/** Merge a fresh guard snapshot into read data without altering config, draft, or other fields. */
export function mergeGuardSnapshot(data, quotaGuard) {
  const safe = guardSnapshotView(quotaGuard)
  if (!data || typeof data !== 'object' || !safe) return data
  return { ...data, quotaGuard: safe }
}

/** Derive the rule badge state from a guard snapshot; unavailable data never becomes a trigger. */
export function guardRuleView(snapshot) {
  const guard = snapshot && typeof snapshot === 'object' ? snapshot : null
  if (!guard) return { status: 'unavailable', rule: 'unavailable', tone: 'warn', canTrigger: false }
  if (guard.status === 'ok') {
    const pressure = guard.pressure && typeof guard.pressure === 'object' ? guard.pressure : null
    if (!pressure) return { status: 'ok', rule: 'unknown', tone: '', canTrigger: false }
    return {
      status: 'ok',
      rule: pressure.over === true ? 'trigger' : 'clear',
      tone: pressure.over === true ? 'warn' : 'good',
      canTrigger: true,
    }
  }
  if (guard.status === 'disabled') return { status: 'disabled', rule: 'disabled', tone: '', canTrigger: false }
  return { status: guard.status, rule: 'unavailable', tone: 'warn', canTrigger: false }
}

/**
 * Reconcile a read/saved guard snapshot with local edits. Unsaved local edits keep
 * the guard revision they started from, so a concurrent server-side update is shown
 * as a conflict instead of being overwritten by a stale save.
 */
export function reconcileGuardForm({ localForm = null, baseRevision = null, snapshot = null, discard = false } = {}) {
  const safe = guardSnapshotView(snapshot)
  const incomingForm = safe ? guardFormFromSettings(safe.settings) : null
  const incomingRevision = safe ? safe.revision : null
  if (!localForm || !incomingForm || discard) {
    return { form: incomingForm, baseRevision: incomingRevision, dirty: false, conflict: false }
  }
  const dirty = stableStringify(localForm) !== stableStringify(incomingForm)
  if (!dirty) return { form: incomingForm, baseRevision: incomingRevision, dirty: false, conflict: false }
  return {
    form: { ...localForm },
    baseRevision,
    dirty: true,
    conflict: typeof baseRevision === 'string' && baseRevision !== incomingRevision,
  }
}

// ---------------------------------------------------------------------------
// Per-root token budget and usage diagnostics (independent of model/guard drafts)
// ---------------------------------------------------------------------------

export const TOKEN_BUDGET_MAX = Number.MAX_SAFE_INTEGER
export const USAGE_RETENTION_DEFAULTS = Object.freeze({ maxRoots: 100, maxSessionsPerRoot: 32 })

function usagePlain(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : null
}

function usageCount(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0
}

function usagePositiveCount(value, fallback) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 ? value : fallback
}

function usageBucketsOf(raw) {
  const source = usagePlain(raw) || {}
  return {
    inputTokens: usageCount(source.inputTokens),
    outputTokens: usageCount(source.outputTokens),
    cacheReadTokens: usageCount(source.cacheReadTokens),
    cacheWriteTokens: usageCount(source.cacheWriteTokens),
    unattributedTokens: usageCount(source.unattributedTokens),
    totalTokens: usageCount(source.totalTokens),
    requests: usageCount(source.requests),
  }
}

/**
 * Project an untrusted usageLedger snapshot onto allow-listed, display-safe fields.
 * Returns null for an old backend that has no usageLedger. Only a managed scope may
 * carry usage; unmanaged/none results are forced to zero and the UI never renders
 * them as a usage reading. Budget numbers are derived from the sanitized settings
 * and usage, not trusted from raw budget fields.
 */
export function usageLedgerView(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const scope = raw.scope === 'managed' || raw.scope === 'unmanaged' || raw.scope === 'none' ? raw.scope : 'unmanaged'
  const managed = scope === 'managed'
  const role = managed && (raw.role === 'main' || raw.role === 'worker' || raw.role === 'critic') ? raw.role : null
  const rawSettings = usagePlain(raw.settings) || {}
  const maxTokens = usageCount(rawSettings.maxTokens)
  const rawUsage = managed ? (usagePlain(raw.usage) || {}) : {}
  const byRoleRaw = usagePlain(rawUsage.byRole) || {}
  const missingRaw = usagePlain(rawUsage.missing) || {}
  const missing = {
    usage: usageCount(missingRaw.usage),
    cacheRead: usageCount(missingRaw.cacheRead),
    cacheWrite: usageCount(missingRaw.cacheWrite),
    invalid: usageCount(missingRaw.invalid),
  }
  const usage = {
    ...usageBucketsOf(rawUsage),
    byRole: {
      main: usageBucketsOf(byRoleRaw.main),
      worker: usageBucketsOf(byRoleRaw.worker),
      critic: usageBucketsOf(byRoleRaw.critic),
    },
    missing,
    incomplete: missing.usage > 0 || missing.cacheRead > 0 || missing.cacheWrite > 0 || missing.invalid > 0,
    trimmed: rawUsage.trimmed === true,
    firstAt: typeof rawUsage.firstAt === 'string' ? guardText(rawUsage.firstAt, 80) || null : null,
    lastAt: typeof rawUsage.lastAt === 'string' ? guardText(rawUsage.lastAt, 80) || null : null,
  }
  const enabled = maxTokens > 0
  const used = usage.totalTokens
  const exhausted = enabled && used >= maxTokens
  const rawRetention = usagePlain(raw.retention) || {}
  return {
    scope,
    managed,
    role,
    settings: { maxTokens },
    revision: guardText(raw.revision, 256),
    canSave: raw.canSave === true,
    storageAvailable: raw.storageAvailable === true,
    storage: raw.storage === 'profile' ? 'profile' : '',
    issue: guardCopy(raw.issue, 1000),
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
      maxRoots: usagePositiveCount(rawRetention.maxRoots, USAGE_RETENTION_DEFAULTS.maxRoots),
      maxSessionsPerRoot: usagePositiveCount(rawRetention.maxSessionsPerRoot, USAGE_RETENTION_DEFAULTS.maxSessionsPerRoot),
    },
    cost: null,
    costNote: guardCopy(raw.costNote, 500),
  }
}

/** Editable local form values for the independent token-budget draft (input stays text). */
export function tokenBudgetFormFromView(view) {
  const safe = usageLedgerView(view)
  if (!safe) return null
  return { maxTokens: String(safe.settings.maxTokens) }
}

/** Validate the local budget form; nonnegative safe integer, 0 = observation-only. */
export function validateTokenBudgetForm(form) {
  if (!form || typeof form !== 'object' || Array.isArray(form)) {
    return { ok: false, settings: null, errors: { form: 'invalid' } }
  }
  const raw = form.maxTokens
  let text = ''
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || !Number.isInteger(raw) || raw < 0) return { ok: false, settings: null, errors: { maxTokens: 'integer' } }
    text = String(raw)
  } else if (typeof raw === 'string') text = raw.trim()
  if (!text) return { ok: false, settings: null, errors: { maxTokens: 'required' } }
  if (!/^\d+$/.test(text)) return { ok: false, settings: null, errors: { maxTokens: 'integer' } }
  const value = Number(text)
  if (!Number.isSafeInteger(value) || value < 0 || value > TOKEN_BUDGET_MAX) {
    return { ok: false, settings: null, errors: { maxTokens: 'range' } }
  }
  return { ok: true, settings: { maxTokens: value }, errors: {} }
}

/** Build the strict budgetSave RPC payload; include the current session only when it is a nonempty string. */
export function budgetSavePayload(form, context = {}) {
  const checked = validateTokenBudgetForm(form)
  if (!checked.ok) return null
  if (!context || typeof context !== 'object' || Array.isArray(context)) return null
  if (typeof context.revision !== 'string' || context.revision.length === 0) return null
  const payload = { action: 'budgetSave', settings: checked.settings, revision: context.revision }
  if (typeof context.session === 'string' && context.session.length > 0) payload.session = context.session
  return payload
}

/** Merge a fresh usageLedger response into read data without touching config, guard or other fields. */
export function mergeUsageLedgerSnapshot(data, usageLedger) {
  const safe = usageLedgerView(usageLedger)
  if (!data || typeof data !== 'object' || !safe) return data
  return { ...data, usageLedger: safe }
}

/**
 * Reconcile an incoming usageLedger snapshot with local budget edits. Local edits
 * keep the revision they started from so a concurrent budget save is a conflict.
 */
export function reconcileTokenBudgetForm({ localForm = null, baseRevision = null, snapshot = null, discard = false } = {}) {
  const safe = usageLedgerView(snapshot)
  const incomingForm = safe ? tokenBudgetFormFromView(safe) : null
  const incomingRevision = safe ? safe.revision : null
  if (!localForm || !incomingForm || discard) {
    return { form: incomingForm, baseRevision: incomingRevision, dirty: false, conflict: false }
  }
  const dirty = stableStringify(localForm) !== stableStringify(incomingForm)
  if (!dirty) return { form: incomingForm, baseRevision: incomingRevision, dirty: false, conflict: false }
  return {
    form: { ...localForm },
    baseRevision,
    dirty: true,
    conflict: typeof baseRevision === 'string' && baseRevision !== incomingRevision,
  }
}

/** Model-alias page default: first mode's executor-bound alias, otherwise the first model alias. */
export function preferredModelAlias(models, modes) {
  const names = models && typeof models === 'object' && !Array.isArray(models) ? Object.keys(models) : []
  if (names.length === 0) return ''
  const firstMode = modes && typeof modes === 'object' && !Array.isArray(modes) ? modes[Object.keys(modes)[0]] : null
  const executorAlias = firstMode && firstMode.executor && names.includes(firstMode.executor) ? firstMode.executor : ''
  return executorAlias || names[0]
}
/** Stable JSON for draft comparison and validation fingerprints. */
export function stableStringify(value) {
  if (value === undefined) return 'null'
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return '[' + value.map(item => stableStringify(item)).join(',') + ']'
  const keys = Object.keys(value).filter(key => value[key] !== undefined).sort()
  return '{' + keys.map(key => JSON.stringify(key) + ':' + stableStringify(value[key])).join(',') + '}'
}

/** Build a download only when validation still matches the current draft and revision. */
export function createRelayExport(draft, validation, signature, revision) {
  if (!validation || validation.ok !== true || validation.signature !== signature || validation.revision !== revision) {
    throw new RelayFormatError('unverified')
  }
  let serialized
  try { serialized = JSON.stringify(draft) } catch { throw new RelayFormatError('invalidShape') }
  const parsed = parseRelayImport(serialized)
  return {
    filename: RELAY_EXPORT_NAME,
    text: JSON.stringify(parsed.config, null, 2) + '\n',
    config: parsed.config,
  }
}
