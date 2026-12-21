window.__ModuleLoader__.load({
  id: 'dsh-model-relay',
  factory(require) {
    const React = require('react')
    const { createElement: h, useState, useEffect, useRef, Fragment } = React
    const key = 'dsh-model-relay:center'
    // Registration and client-side shape guards shared by the built browser module.
// The build inlines this file; no runtime imports or platform services live here.
const RELAY_IMPORT_LIMIT = 512 * 1024
const RELAY_EXPORT_NAME = 'dsh-model-relay.json'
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

class RelayFormatError extends Error {
  constructor(code, params = {}) {
    super(code)
    this.name = 'RelayFormatError'
    this.code = code
    this.params = params
  }
}

/** Register the root sidebar entry and main panel with only this caller's slot effects. */
function register(ctx, key, t, Panel, Icon) {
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
function validateDraftModels(rawModels, options = {}) {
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
function modelCandidatesOf(model) {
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
function primaryModelRoute(model) {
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
function defaultCostPeak() {
  return { weekdays: [1, 2, 3, 4, 5], windows: [{ start: '09:00', end: '12:00' }, { start: '14:00', end: '18:00' }], multiplier: 2, skipDates: [] }
}

/** Default cost scheduling policy (form defaults; candidates live on each model alias). */
function defaultCostScheduler() {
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
function validateCostScheduler(raw, models, options = {}) {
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
function costLocalParts(now, timezone) {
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
function costPeakState(settings, now) {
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
function costRoleTier(settings, role) {
  const raw = costIsRecord(settings) && costIsRecord(settings.roleTiers) ? settings.roleTiers : {}
  const value = raw[role]
  if (Number.isInteger(value) && value >= 1 && value <= 3) return value
  return role === 'helper' ? COST_DEFAULT_ROLE_TIERS.helper : COST_DEFAULT_ROLE_TIERS.executor
}

/** Model aliases bound to a scheduled role (executor or helper), in mode-binding order. */
function costBoundAliases(models, modes, role) {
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
function costPreview(settings, models, modes, now) {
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
function parseRelayImport(input) {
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
function relayRunState(data) {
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

const GUARD_DEFAULTS = Object.freeze({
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
function guardSnapshotView(raw) {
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
function guardFormFromSettings(settings) {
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
function validateGuardForm(form) {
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
function guardSavePayload(form, quotaGuard) {
  const checked = validateGuardForm(form)
  if (!checked.ok) return null
  if (!quotaGuard || typeof quotaGuard !== 'object' || typeof quotaGuard.revision !== 'string') return null
  return { action: 'guardSave', settings: checked.settings, revision: quotaGuard.revision }
}

/** Merge a fresh guard snapshot into read data without altering config, draft, or other fields. */
function mergeGuardSnapshot(data, quotaGuard) {
  const safe = guardSnapshotView(quotaGuard)
  if (!data || typeof data !== 'object' || !safe) return data
  return { ...data, quotaGuard: safe }
}

/** Derive the rule badge state from a guard snapshot; unavailable data never becomes a trigger. */
function guardRuleView(snapshot) {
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
function reconcileGuardForm({ localForm = null, baseRevision = null, snapshot = null, discard = false } = {}) {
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

const TOKEN_BUDGET_MAX = Number.MAX_SAFE_INTEGER
const USAGE_RETENTION_DEFAULTS = Object.freeze({ maxRoots: 100, maxSessionsPerRoot: 32 })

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
function usageLedgerView(raw) {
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
function tokenBudgetFormFromView(view) {
  const safe = usageLedgerView(view)
  if (!safe) return null
  return { maxTokens: String(safe.settings.maxTokens) }
}

/** Validate the local budget form; nonnegative safe integer, 0 = observation-only. */
function validateTokenBudgetForm(form) {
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
function budgetSavePayload(form, context = {}) {
  const checked = validateTokenBudgetForm(form)
  if (!checked.ok) return null
  if (!context || typeof context !== 'object' || Array.isArray(context)) return null
  if (typeof context.revision !== 'string' || context.revision.length === 0) return null
  const payload = { action: 'budgetSave', settings: checked.settings, revision: context.revision }
  if (typeof context.session === 'string' && context.session.length > 0) payload.session = context.session
  return payload
}

/** Merge a fresh usageLedger response into read data without touching config, guard or other fields. */
function mergeUsageLedgerSnapshot(data, usageLedger) {
  const safe = usageLedgerView(usageLedger)
  if (!data || typeof data !== 'object' || !safe) return data
  return { ...data, usageLedger: safe }
}

/**
 * Reconcile an incoming usageLedger snapshot with local budget edits. Local edits
 * keep the revision they started from so a concurrent budget save is a conflict.
 */
function reconcileTokenBudgetForm({ localForm = null, baseRevision = null, snapshot = null, discard = false } = {}) {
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
function preferredModelAlias(models, modes) {
  const names = models && typeof models === 'object' && !Array.isArray(models) ? Object.keys(models) : []
  if (names.length === 0) return ''
  const firstMode = modes && typeof modes === 'object' && !Array.isArray(modes) ? modes[Object.keys(modes)[0]] : null
  const executorAlias = firstMode && firstMode.executor && names.includes(firstMode.executor) ? firstMode.executor : ''
  return executorAlias || names[0]
}
/** Stable JSON for draft comparison and validation fingerprints. */
function stableStringify(value) {
  if (value === undefined) return 'null'
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return '[' + value.map(item => stableStringify(item)).join(',') + ']'
  const keys = Object.keys(value).filter(key => value[key] !== undefined).sort()
  return '{' + keys.map(key => JSON.stringify(key) + ':' + stableStringify(value[key])).join(',') + '}'
}

/** Build a download only when validation still matches the current draft and revision. */
function createRelayExport(draft, validation, signature, revision) {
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
    const endpoint = 'dsh-model-relay-v1'
    const css = "/* Model relay center — all colors resolve through DSH theme tokens. */\n.dmr-center {\n  --fg: var(--dsw-alias-label-primary);\n  --muted: var(--dsw-alias-label-secondary);\n  --subtle: var(--dsw-alias-label-tertiary);\n  --base: var(--dsw-alias-bg-base);\n  --card: var(--dsw-alias-bg-layer-1);\n  --line: var(--dsw-alias-border-l1);\n  --edge: var(--dsw-alias-border-l2);\n  --edge-strong: var(--dsw-alias-border-l3);\n  --accent: var(--dsw-alias-brand-primary);\n  --primary: var(--dsw-alias-button-primary-fill);\n  --primary-hover: var(--dsw-alias-button-primary-hover);\n  --on-primary: var(--dsw-alias-label-primary-inverted);\n  --hover: var(--dsw-alias-button-ghost-active-fill);\n  --hover-strong: var(--dsw-alias-button-ghost-active-hover);\n  --good: var(--dsw-alias-state-success-primary);\n  --warn: var(--dsw-alias-state-warn-primary);\n  --danger: var(--dsw-alias-state-error-primary);\n  --accent-soft: color-mix(in srgb, var(--accent) 9%, var(--base));\n  --good-soft: color-mix(in srgb, var(--good) 10%, var(--base));\n  --warn-soft: color-mix(in srgb, var(--warn) 13%, var(--base));\n  --danger-soft: color-mix(in srgb, var(--danger) 10%, var(--base));\n  container: dmr / inline-size;\n  display: flex;\n  flex-direction: column;\n  min-height: 0;\n  height: 100%;\n  max-height: 100%;\n  width: 100%;\n  overflow: hidden;\n  color: var(--fg);\n  background: var(--base);\n  font: inherit;\n  font-size: 14px;\n  line-height: 1.55;\n  overflow-wrap: anywhere;\n}\n.dmr-body { flex: 1 1 0%; min-height: 0; overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain; scroll-padding-bottom: 72px; }\n.dmr-width { box-sizing: border-box; width: 100%; max-width: 1000px; margin: auto; padding-inline: clamp(20px, 4vw, 44px); }\n.dmr-center h1, .dmr-center h2 { margin: 0; color: var(--fg); font-weight: 600; line-height: 1.4; }\n.dmr-center h1 { font-size: 24px; letter-spacing: 0.01em; }\n.dmr-center h2 { font-size: 16px; }\n.dmr-center strong { font-weight: 600; }\n.dmr-center a { color: var(--accent); }\n.dmr-center p { margin: 0; }\n.dmr-center summary { cursor: pointer; font-weight: 500; }\n.dmr-center pre { box-sizing: border-box; margin: 12px 0 0; padding: 12px 14px; border: 1px solid var(--line); border-radius: var(--dsw-radius-sm); background: var(--base); color: var(--fg); font-size: 13px; line-height: 1.7; white-space: pre-wrap; overflow-wrap: anywhere; }\n.dmr-center progress { accent-color: var(--accent); }\n.dmr-hidden { display: none !important; }\n.dmr-header { display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap; padding-top: max(28px, var(--dsh-frame-top-clearance, 0px)); padding-bottom: 16px; }\n.dmr-brand { display: flex; align-items: center; gap: 12px; min-width: 0; }\n.dmr-brand-mark { display: grid; place-items: center; flex: none; width: 42px; height: 42px; border-radius: var(--dsw-radius-md); color: var(--accent); background: var(--accent-soft); }\n.dmr-brand-copy { display: flex; flex-direction: column; gap: 2px; min-width: 0; }\n.dmr-brand-copy .dmr-sub { font-size: 13px; }\n.dmr-tabs { display: flex; gap: 26px; overflow-x: auto; border-bottom: 1px solid var(--line); scrollbar-width: thin; }\n.dmr-tabs button { appearance: none; flex: none; padding: 8px 0 11px; border: 0; border-bottom: 2px solid transparent; border-radius: 0; background: transparent; color: var(--muted); cursor: pointer; font: inherit; white-space: nowrap; transition: color 0.12s, border-color 0.12s; }\n.dmr-tabs button[aria-current='page'] { border-color: var(--accent); color: var(--fg); font-weight: 600; }\n.dmr-tabs button:disabled { opacity: 0.5; cursor: default; }\n.dmr-content { display: block; box-sizing: border-box; min-width: 0; margin: 0; padding: 22px 0 72px; border: 0; }\n.dmr-navwrap { position: sticky; top: 0; z-index: 3; padding-top: 2px; background: var(--base); }\n.dmr-steps { display: flex; flex-wrap: wrap; gap: 4px 10px; padding: 8px 0 10px; color: var(--muted); font-size: 12px; line-height: 1.45; }\n.dmr-step { white-space: nowrap; }\n.dmr-stack { display: flex; flex-direction: column; gap: 18px; min-width: 0; }\n.dmr-stack > .dmr-heading:not(:first-child) { margin-top: 6px; }\n.dmr-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; min-width: 0; }\n.dmr-row, .dmr-wrap, .dmr-btn { display: flex; align-items: center; gap: 8px; min-width: 0; }\n.dmr-wrap { flex-wrap: wrap; }\n.dmr-row > svg, .dmr-wrap > svg, .dmr-line > svg, .dmr-btn > svg { flex: none; }\n.dmr-row > svg { color: var(--muted); }\n.dmr-sub { color: var(--muted); font-size: 13px; font-weight: 400; line-height: 1.55; }\n.dmr-description { display: flex; flex-direction: column; gap: 2px; min-width: 0; }\n.dmr-description > .dmr-sub { font-size: 12px; }\n.dmr-card, .dmr-list { box-sizing: border-box; min-width: 0; padding: 20px; border: 1px solid var(--edge); border-radius: var(--dsw-radius-lg); background: var(--card); }\n.dmr-list { padding: 0; overflow: hidden; }\n.dmr-list:empty { display: none; }\n.dmr-line { appearance: none; display: flex; align-items: center; gap: 12px; box-sizing: border-box; width: 100%; padding: 14px 18px; border: 0; border-radius: 0; background: transparent; color: inherit; cursor: pointer; font: inherit; text-align: left; transition: background-color 0.12s; }\n.dmr-line + .dmr-line { border-top: 1px solid var(--line); }\n.dmr-line > .dmr-description { flex: 1 1 120px; }\n.dmr-line > strong, .dmr-line > .dmr-sub { flex: 1 1 auto; min-width: 0; }\n.dmr-line > svg { color: var(--muted); }\n.dmr-line > svg:last-child { color: var(--subtle); }\n.dmr-stat { appearance: none; display: flex; flex-direction: column; gap: 4px; box-sizing: border-box; min-width: 0; padding: 8px 12px; border: 0; border-radius: var(--dsw-radius-md); background: transparent; color: inherit; cursor: pointer; font: inherit; text-align: left; transition: background-color 0.12s; }\n.dmr-stat > .dmr-sub { font-size: 12px; }\n.dmr-stat strong { font-size: 22px; font-variant-numeric: tabular-nums; line-height: 1.3; }\n.dmr-stats .dmr-row { justify-content: space-between; }\n.dmr-btn { appearance: none; justify-content: center; flex-shrink: 0; box-sizing: border-box; min-height: 34px; padding: 6px 12px; border: 1px solid var(--edge); border-radius: var(--dsw-radius-sm); background: var(--base); color: var(--fg); cursor: pointer; font: inherit; font-size: 13px; font-weight: 500; line-height: 1.4; transition: background-color 0.12s, border-color 0.12s, color 0.12s; }\n.dmr-btn.primary { border-color: var(--primary); background: var(--primary); color: var(--on-primary); }\n.dmr-btn.quiet, .dmr-btn.link { border-color: transparent; background: transparent; }\n.dmr-btn.quiet { color: var(--muted); }\n.dmr-btn.link { padding: 4px 6px; color: var(--accent); }\n.dmr-btn.quiet, .dmr-btn.link { min-height: 30px; }\n.dmr-btn:disabled, .dmr-segments button:disabled, .dmr-input:disabled, .dmr-line:disabled, .dmr-stat:disabled { opacity: 0.5; cursor: default; }\n.dmr-center :is(.dmr-btn, .dmr-input, .dmr-line, .dmr-stat, .dmr-tabs button, .dmr-segments button, summary):focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }\n.dmr-callout { box-sizing: border-box; padding: 11px 12px; border: 1px solid color-mix(in srgb, var(--accent) 20%, var(--line)); border-radius: var(--dsw-radius-md); background: var(--accent-soft); color: var(--fg); font-size: 13px; }\n.dmr-callout.info { border-color: color-mix(in srgb, var(--accent) 24%, var(--line)); background: var(--accent-soft); }\n.dmr-callout.good { border-color: color-mix(in srgb, var(--good) 24%, var(--line)); background: var(--good-soft); }\n.dmr-callout.warn { border-color: color-mix(in srgb, var(--warn) 28%, var(--line)); background: var(--warn-soft); }\n.dmr-callout.dmr-stack { gap: 10px; }\n.dmr-badge { display: inline-flex; align-items: center; gap: 6px; box-sizing: border-box; max-width: 100%; padding: 3px 8px; border-radius: 7px; background: var(--hover); color: var(--muted); font-size: 12px; font-weight: 400; line-height: 1.5; }\n.dmr-badge.good, .dmr-badge.warn, .dmr-badge.blue { color: var(--fg); background: var(--hover); }\n.dmr-badge.good { background: var(--good-soft); }\n.dmr-badge.warn { background: var(--warn-soft); }\n.dmr-badge.blue { background: var(--accent-soft); }\n.dmr-badge.good::before, .dmr-badge.warn::before, .dmr-badge.blue::before { content: ''; flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--muted); }\n.dmr-badge.good::before { background: var(--good); }\n.dmr-badge.warn::before { background: var(--warn); }\n.dmr-badge.blue::before { background: var(--accent); }\n.dmr-summary { display: flex; flex-direction: column; gap: 16px; background: linear-gradient(115deg, var(--accent-soft), var(--card) 72%); }\n.dmr-summary-main { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px 18px; flex-wrap: wrap; }\n.dmr-summary-copy { flex: 1 1 280px; gap: 10px; }\n.dmr-summary-copy .dmr-heading { justify-content: flex-start; }\n.dmr-summary-copy strong { font-size: 16px; }\n.dmr-stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; padding-top: 14px; border-top: 1px solid var(--line); }\n.dmr-stats .dmr-sub { font-size: 12px; }\n.dmr-fields { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr) minmax(0, 0.8fr); gap: 12px; }\n.dmr-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; color: var(--muted); font-size: 13px; }\n.dmr-field-label { font-weight: 500; }\n.dmr-input { box-sizing: border-box; width: 100%; min-width: 0; max-width: 100%; height: 38px; padding: 7px 10px; border: 1px solid var(--edge); border-radius: var(--dsw-radius-sm); background: var(--base); color: var(--fg); font: inherit; font-size: 14px; line-height: 1.45; text-overflow: ellipsis; }\n.dmr-input::placeholder { color: var(--subtle); }\ntextarea.dmr-input { min-height: 104px; height: auto; resize: vertical; }\n.dmr-segments { display: flex; gap: 4px; box-sizing: border-box; width: fit-content; max-width: 100%; padding: 4px; border-radius: var(--dsw-radius-md); background: var(--hover); overflow-x: auto; }\n.dmr-segments button { appearance: none; flex: none; padding: 6px 14px; border: 1px solid transparent; border-radius: var(--dsw-radius-sm); background: transparent; color: var(--muted); cursor: pointer; font: inherit; font-size: 13px; transition: background-color 0.12s, color 0.12s; }\n.dmr-segments button[aria-pressed='true'] { border-color: var(--line); background: var(--base); color: var(--fg); font-weight: 600; }\n.dmr-flow { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr); align-items: center; gap: 64px; padding: 20px; border: 1px solid var(--line); border-radius: var(--dsw-radius-md); background: radial-gradient(var(--line) 0.85px, transparent 0.95px) 0 0 / 15px 15px, var(--base); }\n.dmr-node { position: relative; display: flex; flex-direction: column; gap: 8px; box-sizing: border-box; min-width: 0; padding: 14px; border: 1px solid var(--edge); border-radius: var(--dsw-radius-md); background: var(--card); }\n.dmr-node.primary { border-color: color-mix(in srgb, var(--accent) 38%, var(--line)); background: var(--accent-soft); }\n.dmr-node.primary > .dmr-row svg { color: var(--accent); }\n.dmr-node.optional { border-style: dashed; }\n.dmr-node > .dmr-row { flex-wrap: wrap; }\n.dmr-node > strong { font-size: 16px; }\n.dmr-branches { display: flex; flex-direction: column; gap: 12px; min-width: 0; }\n.dmr-branches .dmr-node::before, .dmr-flow:not(.single) .dmr-node.primary::after { content: ''; position: absolute; right: 100%; top: 50%; width: 33px; border-top: 1.5px solid var(--accent); }\n.dmr-flow:not(.single) .dmr-node.primary::after { right: auto; left: 100%; }\n.dmr-branches .dmr-node:not(:only-child)::after { content: ''; position: absolute; right: calc(100% + 32px); top: -8px; bottom: -8px; border-left: 1.5px solid var(--accent); }\n.dmr-branches .dmr-node:first-child::after { top: 50%; }\n.dmr-branches .dmr-node:last-child::after { bottom: 50%; }\n.dmr-fact { display: grid; grid-template-columns: minmax(120px, 30%) minmax(0, 1fr); gap: 16px; align-items: baseline; }\n.dmr-center details > .dmr-stack { margin-top: 14px; }\n.dmr-migration-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }\n.dmr-migration-row > .dmr-description { flex: 1 1 300px; }\n.dmr-empty { align-items: center; padding: 44px 20px; text-align: center; }\n.dmr-empty progress { width: 240px; max-width: 100%; }\n.dmr-center > .dmr-hidden { display: none; }\n.dmr-footer { position: relative; z-index: 4; flex: 0 0 auto; max-height: 45%; overflow: auto; border-top: 1px solid var(--line); background: var(--base); }\n.dmr-footer .dmr-width { display: flex; flex-direction: column; gap: 10px; padding-block: 12px; }\n.dmr-busy { display: flex; align-items: center; gap: 10px; color: var(--muted); font-size: 13px; }\n.dmr-busy progress { flex: 1; height: 4px; }\n.dmr-feedback { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; padding: 9px 12px; border-radius: 9px; font-size: 13px; }\n.dmr-feedback > span { flex: 1; min-width: 0; white-space: pre-line; }\n.dmr-feedback.good { background: var(--good-soft); }\n.dmr-feedback.warn { background: var(--warn-soft); }\n.dmr-feedback .dmr-btn { min-height: 24px; padding-block: 0; }\n.dmr-confirm { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px 18px; flex-wrap: wrap; padding: 12px 14px; border: 1px solid color-mix(in srgb, var(--accent) 30%, var(--line)); border-radius: var(--dsw-radius-md); background: var(--accent-soft); }\n.dmr-confirm > .dmr-description { flex: 1 1 300px; gap: 4px; }\n.dmr-confirm > .dmr-wrap { justify-content: flex-end; }\n.dmr-actions { display: flex; align-items: center; justify-content: space-between; gap: 12px 18px; flex-wrap: wrap; }\n.dmr-actions-status { display: flex; flex-direction: column; flex: 1 1 280px; gap: 6px; min-width: 0; }\n.dmr-actions > .dmr-wrap { flex: 1 1 auto; justify-content: flex-end; }\n.dmr-native { min-width: 0; max-width: 100%; }\n.dmr-details-body { gap: 14px; }\n@media (hover: hover) {\n  .dmr-btn:not(:disabled):hover, .dmr-line:hover, .dmr-stat:hover, .dmr-segments button:hover { background-color: var(--hover); }\n  .dmr-btn.primary:not(:disabled):hover { border-color: var(--primary-hover); background-color: var(--primary-hover); }\n  .dmr-btn.quiet:not(:disabled):hover, .dmr-btn.link:not(:disabled):hover { background-color: var(--hover); color: var(--fg); }\n  .dmr-tabs button:hover { color: var(--fg); }\n}\n@media (prefers-reduced-motion: reduce) {\n  .dmr-center *, .dmr-center *::before, .dmr-center *::after { transition: none !important; }\n}\n.dmr-legacy-notice { border-color: var(--warn); }\n.dmr-legacy-presets { display: flex; flex-direction: column; gap: 6px; min-width: 0; }\n.dmr-legacy-presets > .dmr-wrap { gap: 6px; }\n.dmr-telemetry { gap: 14px; }\n.dmr-telemetry-router, .dmr-telemetry-guard { display: flex; flex-direction: column; gap: 10px; min-width: 0; }\n.dmr-telemetry-router + .dmr-telemetry-guard { padding-top: 14px; border-top: 1px solid var(--line); }\n.dmr-telemetry-counts { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }\n.dmr-telemetry-guard-counts { grid-template-columns: repeat(5, minmax(0, 1fr)); }\n.dmr-telemetry-stat { display: flex; flex-direction: column; gap: 2px; min-width: 0; padding: 9px 11px; border: 1px solid var(--line); border-radius: var(--dsw-radius-sm); background: var(--base); }\n.dmr-telemetry-stat strong { font-size: 18px; line-height: 1.3; font-variant-numeric: tabular-nums; }\n.dmr-telemetry-stat .dmr-sub { font-size: 11px; line-height: 1.35; }\n.dmr-telemetry-stat.warn { border-color: var(--warn); background: var(--warn-soft); }\n.dmr-telemetry-list { display: flex; flex-direction: column; gap: 8px; min-width: 0; }\n.dmr-telemetry-decision { display: flex; flex-direction: column; gap: 6px; min-width: 0; padding: 10px 12px; border: 1px solid var(--line); border-radius: var(--dsw-radius-sm); background: var(--base); }\n.dmr-telemetry-decision.unresolved { border-color: var(--warn); }\n.dmr-telemetry-decision > .dmr-wrap { gap: 6px 10px; }\n.dmr-telemetry-decision .dmr-sub { font-size: 12px; }\n.dmr-telemetry-decision .dmr-callout { padding: 6px 9px; font-size: 12px; }\n.dmr-telemetry-unresolved { font-size: 13px; }\n.dmr-telemetry > .dmr-sub { font-size: 12px; }\n@container dmr (max-width: 700px) {\n  .dmr-telemetry-counts, .dmr-telemetry-guard-counts { grid-template-columns: repeat(2, minmax(0, 1fr)); }\n  .dmr-width { padding-inline: 16px; }\n  .dmr-center h1 { font-size: 21px; }\n  .dmr-fields { grid-template-columns: 1fr; }\n  .dmr-tabs { gap: 18px; }\n  .dmr-card, .dmr-summary { padding: 14px; }\n  .dmr-list { padding: 0; }\n  .dmr-flow { grid-template-columns: 1fr; gap: 18px; padding: 14px; }\n  .dmr-branches { padding-left: 20px; }\n  .dmr-branches .dmr-node::before { width: 11px; }\n  .dmr-branches .dmr-node:not(:only-child)::after, .dmr-branches .dmr-node:only-child::after { content: ''; position: absolute; right: calc(100% + 10px); border-left: 1.5px solid var(--accent); }\n  .dmr-flow .dmr-branches .dmr-node:first-child::after { top: -20px; }\n  .dmr-flow .dmr-branches .dmr-node:last-child::after { bottom: 50%; }\n  .dmr-flow:not(.single) .dmr-node.primary::after { display: none; }\n  .dmr-stat { padding: 4px; }\n  .dmr-stat svg { display: none; }\n  .dmr-stat strong { font-size: 18px; }\n  .dmr-stats .dmr-sub { font-size: 12px; }\n  .dmr-line { padding: 12px; gap: 8px; }\n  .dmr-line > svg:first-child { display: none; }\n  .dmr-heading { gap: 8px; }\n  .dmr-wrap { gap: 6px; }\n  .dmr-fact { grid-template-columns: 1fr; gap: 4px; }\n  .dmr-actions { align-items: stretch; }\n  .dmr-actions > .dmr-wrap { justify-content: flex-start; }\n  .dmr-confirm { padding: 12px; }\n  .dmr-confirm > .dmr-wrap { justify-content: flex-start; }\n  .dmr-migration-row { align-items: flex-start; }\n}\n@container dmr (max-width: 470px) {\n  .dmr-center h1 { font-size: 20px; }\n  .dmr-header { padding-bottom: 8px; }\n  .dmr-content { padding-top: 16px; }\n  .dmr-tabs { gap: 14px; font-size: 13px; }\n  .dmr-btn { padding-inline: 9px; }\n  .dmr-branches { padding-left: 12px; }\n  .dmr-line { flex-wrap: wrap; }\n  .dmr-line > .dmr-description:first-of-type { flex-basis: 100%; }\n  .dmr-stats { gap: 0; }\n  .dmr-stats .dmr-sub { font-size: 11px; }\n  .dmr-stats strong { font-size: 16px; }\n  .dmr-confirm > .dmr-wrap, .dmr-actions > .dmr-wrap { width: 100%; }\n}\n@media (pointer: coarse) { .dmr-input { font-size: 16px; } }\n\n/* Quota guard page — reuses the same DSH theme tokens and card system. */\n.dmr-guard-intro { gap: 12px; }\n.dmr-guard-check { display: inline-flex; align-items: center; gap: 8px; min-height: 38px; color: var(--fg); font-size: 14px; }\n.dmr-guard-check input { flex: none; width: 16px; height: 16px; margin: 0; accent-color: var(--accent); }\n.dmr-guard-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }\n.dmr-field-error { color: var(--danger); font-size: 12px; font-weight: 500; line-height: 1.5; }\n.dmr-input[aria-invalid='true'] { border-color: var(--warn); }\n.dmr-guard-path { display: inline-block; max-width: 100%; padding: 2px 6px; border: 1px solid var(--line); border-radius: var(--dsw-radius-sm); background: var(--base); color: var(--fg); font-size: 12px; line-height: 1.6; white-space: normal; overflow-wrap: anywhere; word-break: break-word; }\n.dmr-guard-route { color: var(--fg); font-weight: 500; overflow-wrap: anywhere; }\n.dmr-guard-metrics { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }\n.dmr-guard-metric { display: flex; flex-direction: column; gap: 2px; min-width: 0; padding: 12px; border: 1px solid var(--line); border-radius: var(--dsw-radius-md); background: var(--base); }\n.dmr-guard-metric strong { font-size: 22px; font-variant-numeric: tabular-nums; line-height: 1.3; }\n.dmr-guard-metric .dmr-sub { font-size: 12px; }\n.dmr-guard-section { gap: 10px; padding-top: 14px; border-top: 1px solid var(--line); }\n@container dmr (max-width: 700px) {\n  .dmr-guard-grid { grid-template-columns: 1fr; }\n  .dmr-guard-metrics { gap: 6px; }\n  .dmr-guard-metric { padding: 8px; }\n  .dmr-guard-metric strong { font-size: 18px; }\n}\n@container dmr (max-width: 470px) {\n  .dmr-guard-metrics { grid-template-columns: 1fr; }\n  .dmr-guard-metric { flex-direction: row; align-items: baseline; justify-content: space-between; gap: 10px; }\n  .dmr-guard-metric strong { font-size: 17px; }\n}\n\n/* Token budget and usage diagnostics — reuse the guard metric/card/theme tokens. */\n.dmr-token-copy { margin: 0; color: var(--fg); font-size: 13px; line-height: 1.6; overflow-wrap: anywhere; }\n.dmr-token-total { font-variant-numeric: tabular-nums; }\n\n/* Candidate model editor inside each model alias. */\n.dmr-flow-candidates { display: flex; flex-direction: column; gap: 4px; min-width: 0; padding-top: 6px; border-top: 1px dashed var(--line); }\n.dmr-flow-candidates .dmr-sub { font-size: 11px; line-height: 1.45; overflow-wrap: anywhere; }\n.dmr-model-editor { gap: 14px; }\n.dmr-model-editor-head { align-items: center; justify-content: space-between; gap: 10px 14px; }\n.dmr-model-editor-head > .dmr-wrap { gap: 8px; flex-wrap: wrap; }\n.dmr-candidate-row { padding: 14px; border: 1px solid var(--line); border-radius: var(--dsw-radius-md); background: var(--base); gap: 12px; min-width: 0; }\n.dmr-candidate-row.primary { border-color: color-mix(in srgb, var(--accent) 34%, var(--line)); }\n.dmr-candidate-row.invalid { border-color: var(--warn); }\n.dmr-candidate-head { display: flex; align-items: center; justify-content: space-between; gap: 8px 12px; flex-wrap: wrap; min-width: 0; }\n.dmr-candidate-fields { grid-template-columns: repeat(3, minmax(0, 1fr)); }\n.dmr-candidate-pricing { display: grid; grid-template-columns: minmax(0, 0.55fr) minmax(0, 1.1fr) minmax(0, 1fr); gap: 12px; align-items: start; min-width: 0; }\n.dmr-candidate-pricing .dmr-guard-check { min-height: 38px; }\n.dmr-candidate-row .dmr-sub { font-size: 12px; }\n.dmr-candidate-row > .dmr-wrap { gap: 8px; }\n.dmr-candidate-row > .dmr-wrap > .dmr-badge { max-width: 100%; }\n.dmr-candidate-cost { border: 1px solid var(--line); border-radius: var(--dsw-radius-md); background: color-mix(in srgb, var(--accent) 4%, var(--base)); }\n.dmr-candidate-cost > summary { display: list-item; padding: 10px 12px; color: var(--fg); font-size: 13px; }\n.dmr-candidate-cost-summary .dmr-wrap { justify-content: space-between; gap: 8px; }\n.dmr-candidate-cost-body { margin-top: 0; padding: 10px 12px 12px; border-top: 1px solid var(--line); }\n.dmr-candidate-cost-body > .dmr-sub { font-size: 12px; color: var(--muted); }\n.dmr-candidate-row.focus-model { border-color: var(--accent); }\n.dmr-candidate-model-focus { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }\n\n/* Cost routing page — compact off state, peak policy controls and bound-alias static preview. */\n.dmr-cost-steps { display: flex; flex-direction: column; gap: 4px; margin: 0; padding-left: 20px; color: var(--fg); font-size: 13px; line-height: 1.55; }\n.dmr-cost-value { margin-top: 4px; color: var(--fg); }\n.dmr-cost-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; align-items: start; }\n.dmr-cost-grid.dmr-cost-two { grid-template-columns: minmax(0, 0.7fr) minmax(0, 1.3fr); }\n.dmr-cost-weekdays { display: flex; flex-wrap: wrap; gap: 6px; }\n.dmr-cost-day { display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 4px 9px; border: 1px solid var(--line); border-radius: var(--dsw-radius-sm); background: var(--base); color: var(--fg); cursor: pointer; font-size: 13px; }\n.dmr-cost-day input { flex: none; width: 15px; height: 15px; margin: 0; accent-color: var(--accent); }\n.dmr-cost-windows { display: flex; flex-direction: column; gap: 8px; }\n.dmr-cost-window { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto; gap: 8px; align-items: end; min-width: 0; }\n.dmr-cost-window .dmr-field { gap: 4px; font-size: 12px; }\n.dmr-cost-window .dmr-input { height: 34px; padding: 5px 8px; }\n.dmr-cost-preview-now { display: flex; flex-direction: column; gap: 8px; min-width: 0; color: var(--fg); font-size: 13px; }\n.dmr-cost-preview-role { display: flex; flex-direction: column; gap: 8px; min-width: 0; padding: 12px; border: 1px solid var(--line); border-radius: var(--dsw-radius-md); background: var(--base); }\n.dmr-cost-preview-role-head { display: flex; flex-direction: column; gap: 6px; }\n.dmr-cost-preview-role .dmr-wrap { gap: 6px; }\n@container dmr (max-width: 700px) {\n  .dmr-candidate-fields, .dmr-candidate-pricing, .dmr-cost-grid, .dmr-cost-grid.dmr-cost-two { grid-template-columns: 1fr; }\n  .dmr-cost-window { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }\n  .dmr-cost-window > .dmr-btn { grid-column: 1 / -1; justify-self: start; }\n}\n@container dmr (max-width: 470px) {\n  .dmr-candidate-row { padding: 12px; }\n  .dmr-candidate-head > .dmr-wrap { width: 100%; }\n  .dmr-model-editor-head > .dmr-btn { width: 100%; justify-content: center; }\n  .dmr-candidate-cost-summary .dmr-wrap { flex-direction: column; align-items: flex-start; }\n  .dmr-cost-day { flex: 1 1 auto; justify-content: center; }\n  .dmr-cost-window { grid-template-columns: 1fr; }\n  .dmr-cost-window > .dmr-btn { justify-self: stretch; }\n}\n"
    const icons = {
      cluster: 'M9 4a3 3 0 1 0 6 0a3 3 0 1 0-6 0M2 19a3 3 0 1 0 6 0a3 3 0 1 0-6 0M16 19a3 3 0 1 0 6 0a3 3 0 1 0-6 0M12 7v2q0 3-3 3H7q-2 0-2 2v2m7-7q0 3 3 3h2q2 0 2 2v2',
      back: 'M20 12H4m7-7-7 7 7 7',
      refresh: 'M20 9a8.4 8.4 0 1 0 0 6M20 3v6h-6',
      next: 'm9 5 7 7-7 7',
      check: 'm5 12 5 5L20 6',
      plus: 'M5 12h14M12 5v14',
      shield: 'M12 2 4 5v6c0 5 4 9 8 11 4-2 8-6 8-11V5zM8 11l3 3 5-5',
      layers: 'm2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
      pulse: 'M2 12h5l3-8 4 16 3-8h5',
      run: 'm6 4 13 8-13 8z',
      edit: 'm4 16 12-12q2-2 4 0t0 4L8 20l-5 1zM14 6l4 4',
      undo: 'M4 11h10a6 6 0 0 1 0 12M10 5l-6 6 6 6',
      external: 'M14 4h6v6m0-6L9 15M9 5H4v15h15v-5',
      download: 'M12 3v12m0 0 4-4m-4 4-4-4M4 20h16',
      upload: 'M12 16V4m0 0 4 4m-4-4-4 4M4 20h16',
      alert: 'M12 3 2.5 20h19zM12 9v5m0 3v.5',
      save: 'M5 3h11l3 3v15H5zM8 3v6h8V3M8 21v-7h8v7',
    }
    const glyph = (name, size = 16, stroke = 1.7) => h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: stroke, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, h('path', { d: icons[name] }))
    const box = (cls, ...items) => h('div', { className: cls }, ...items)
    const row = (...items) => box('dmr-row', ...items)
    const wrap = (...items) => box('dmr-wrap', ...items)
    const sub = (...items) => h('span', { className: 'dmr-sub' }, ...items)
    const strong = (...items) => h('strong', null, ...items)
    const badge = (s, tone = '') => h('span', { className: 'dmr-badge' + (tone ? ' ' + tone : '') }, s)
    const btn = (s, onClick, opts = {}) => h('button', { type: 'button', onClick, className: 'dmr-btn' + (opts.kind ? ' ' + opts.kind : ''), disabled: !!opts.disabled, title: opts.title, 'aria-label': opts.ariaLabel, autoFocus: !!opts.autoFocus }, opts.icon && glyph(opts.icon, 15), h('span', null, s))
    const heading = (title, right) => box('dmr-heading', h('h2', null, title), right)
    const field = (label, control, hint) => h('label', { className: 'dmr-field' }, h('span', { className: 'dmr-field-label' }, label), control, hint && h('span', { className: 'dmr-sub' }, hint))
    const input = (value, change, extra = {}) => h('input', { className: 'dmr-input', autoComplete: 'off', spellCheck: false, value: value || '', onChange: e => change(e.target.value), ...extra })
    const select = (value, list, change, extra = {}) => h('select', { className: 'dmr-input', value: value || '', onChange: e => change(e.target.value), ...extra }, list.map(([v, s]) => h('option', { key: v, value: v }, s)))

    // Relay main conversations split the built-in @ reference menu: DSH's
    // reference source keeps hiding subagent sessions, while this additional
    // @ source exposes them under a clickable, initially collapsed "子对话"
    // group. The submenu is still the same input-trigger menu (same keyboard,
    // pointer, codec and mention insertion), opened for this source alone via
    // InputTriggerController.toggleSource without touching the draft text.
    const SUBAGENT_MENU_SOURCE = 'relay-subagents'
    const SUBAGENT_MENU_ORDER = 0.5
    function registerSubagentReferenceSource(scope, translate, call) {
      const expanded = new Set()
      const queries = new Map()
      const observed = new WeakSet()
      const unsubs = []
      const chevronIcon = props => glyph('next', (props && props.size) || 14, 1.8)
      const backIcon = props => glyph('back', (props && props.size) || 14, 1.8)
      function encode(value) { return JSON.stringify(value) }
      function controlOf(id) {
        let actx
        try { actx = scope.sessions.scope(id) } catch { return undefined }
        if (!actx) return undefined
        let ctrl
        try { ctrl = scope.inputTriggers.sessionOf(actx) } catch { return undefined }
        if (!ctrl) return undefined
        if (!observed.has(ctrl)) {
          observed.add(ctrl)
          try {
            if (ctrl.menu && typeof ctrl.menu.subscribe === 'function') {
              const off = ctrl.menu.subscribe(() => {
                let open = true
                try { open = ctrl.menu.getSnapshot().open === true } catch {}
                if (!open) {
                  expanded.delete(id)
                  queries.delete(id)
                }
              })
              if (typeof off === 'function') unsubs.push(off)
            }
          } catch {}
        }
        return ctrl
      }
      const source = {
        trigger: '@',
        name: SUBAGENT_MENU_SOURCE,
        order: SUBAGENT_MENU_ORDER,
        showGroupTitle: false,
        async candidates(session, req) {
          const id = session && session.sessionId
          if (typeof id !== 'string' || id.length === 0) return []
          const ctrl = controlOf(id)
          if (!ctrl || typeof ctrl.toggleSource !== 'function') return []
          const query = req && typeof req.query === 'string' ? req.query : ''
          queries.set(id, query)
          let data
          try { data = await call({ action: 'referenceSubagents', session: id, query }) } catch { return [] }
          const rows = data && Array.isArray(data.candidates) ? data.candidates : []
          if (rows.length === 0) return []
          if (!expanded.has(id)) {
            return [{
              name: translate('menu.subagents.toggle', { count: rows.length }),
              description: translate('menu.subagents.toggleHint'),
              icon: chevronIcon,
              section: translate('menu.subagents.section'),
              value: encode({ kind: 'toggle' }),
            }]
          }
          const out = [{
            name: translate('menu.subagents.back'),
            description: translate('menu.subagents.backHint'),
            icon: backIcon,
            value: encode({ kind: 'back' }),
          }]
          for (const row of rows) {
            if (!row || typeof row.mention !== 'string') continue
            const title = typeof row.displayTitle === 'string' && row.displayTitle
              ? row.displayTitle
              : (typeof row.label === 'string' && row.label ? row.label : row.sessionId)
            if (typeof title !== 'string' || title.length === 0) continue
            const item = {
              name: title,
              icon: 'session',
              section: translate('menu.subagents.section'),
              value: encode({ kind: 'session', mention: row.mention, label: title }),
            }
            if (row.sameWorkspace === false && typeof row.cwd === 'string' && row.cwd) item.description = row.cwd
            out.push(item)
          }
          return out
        },
        onPick(pick) {
          let value
          try { value = JSON.parse(pick && pick.candidate && pick.candidate.value) } catch { return undefined }
          if (!value || typeof value !== 'object') return undefined
          if (value.kind === 'session') {
            if (typeof value.mention !== 'string' || typeof value.label !== 'string') return undefined
            return {
              insert: {
                source: 'reference',
                ref: value.mention,
                label: value.label,
                appearance: 'session',
                clipboardText: value.mention,
              },
            }
          }
          if (value.kind !== 'toggle' && value.kind !== 'back') return undefined
          const id = pick && pick.session && pick.session.sessionId
          if (typeof id !== 'string') return undefined
          const hit = {
            trigger: '@',
            query: queries.get(id) || '',
            quoted: false,
            position: pick.position,
            span: pick.span,
          }
          const sourceName = value.kind === 'toggle' ? SUBAGENT_MENU_SOURCE : 'reference'
          // settle() closes the menu after this handler returns; re-open it on
          // the next microtask through the public controller route: the hidden
          // submenu for a toggle, or the normal reference list for "back".
          Promise.resolve().then(() => {
            try {
              const ctrl = controlOf(id)
              if (!ctrl || typeof ctrl.toggleSource !== 'function') return
              if (value.kind === 'toggle') expanded.add(id)
              ctrl.toggleSource(sourceName, hit)
            } catch {}
          })
          return 'handled'
        },
      }
      const off = scope.inputTriggers.registerSource(source)
      return () => {
        try { off() } catch {}
        for (const unsubscribe of unsubs.splice(0)) { try { unsubscribe() } catch {} }
        expanded.clear()
        queries.clear()
      }
    }
    const segments = (choices, value, change, label) => h('div', { className: 'dmr-segments', role: 'group', 'aria-label': label }, ...choices.map(([id, text]) => h('button', { type: 'button', key: id, 'aria-pressed': id === value, onClick: () => change(id) }, text)))
    const nonempty = (o, k, v) => { if (v) o[k] = v; else delete o[k] }
    const effortKeys = { off: 'effort.off', none: 'effort.none', minimal: 'effort.minimal', low: 'effort.low', medium: 'effort.medium', high: 'effort.high', xhigh: 'effort.xhigh', max: 'effort.max' }
    const effortName = (id, t) => effortKeys[id] ? t(effortKeys[id]) : id
    const effortsLabel = (id, t) => id ? effortName(id, t) + ' · ' + id : t('flow.adapterDefault')
    const guardReasonKeys = { '5h-reserve': 'guard.reason.5h-reserve', '7d-reserve': 'guard.reason.7d-reserve', 'ok': 'guard.reason.ok', 'no-usable-codex-account': 'guard.reason.no-usable-codex-account', 'quota-error': 'guard.reason.quota-error' }
    const guardReasonText = (reason, t) => { const key = guardReasonKeys[reason]; return key ? t(key) : (typeof reason === 'string' ? reason : '') }
    const routeText = (r, t) => r ? [r.provider, r.model, r.reasoningEffort ? effortName(r.reasoningEffort, t) + ' · ' + r.reasoningEffort : t('flow.adapterDefault')].join(' / ') : t('route.empty')
    const sameRoute = (a, b) => !!a && !!b && a.provider === b.provider && a.model === b.model && (!a.reasoningEffort || a.reasoningEffort === b.reasoningEffort)
    const legacyNoticeOf = (data, t) => {
      const runtime = data && data.runtime && typeof data.runtime === 'object' ? data.runtime : {}
      let legacy = null
      for (const item of [data && data.legacy, runtime.legacy]) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) continue
        const presets = Array.isArray(item.presets) ? item.presets.map(preset => {
          if (typeof preset === 'string' || typeof preset === 'number') return String(preset).trim()
          if (preset && typeof preset === 'object') return String(preset.name || preset.label || preset.id || preset.preset || preset.key || '').trim()
          return ''
        }).filter(Boolean) : []
        if (item.detected === true || (item.detected === undefined && presets.length > 0)) { legacy = { presets }; break }
      }
      if (!legacy) return null
      const shown = legacy.presets.slice(0, 8), rest = legacy.presets.length - shown.length
      return box('dmr-callout warn dmr-stack dmr-legacy-notice',
        strong(t('legacy.title')), sub(t('legacy.body')),
        shown.length > 0 ? box('dmr-legacy-presets', sub(t('legacy.presetsLabel')), box('dmr-wrap', ...shown.map((name, index) => badge(name, 'warn')), rest > 0 ? badge(t('legacy.more', { count: rest })) : null)) : null)
    }
    const telemetryTimeMs = entry => {
      const raw = entry && typeof entry === 'object' ? (entry.time !== undefined ? entry.time : entry.at !== undefined ? entry.at : entry.timestamp !== undefined ? entry.timestamp : entry.ts !== undefined ? entry.ts : entry.recordedAt) : entry
      if (raw === undefined || raw === null || raw === '') return NaN
      if (typeof raw === 'number' && Number.isFinite(raw)) return raw < 100000000000 ? raw * 1000 : raw
      const parsed = Date.parse(String(raw))
      return Number.isFinite(parsed) ? parsed : NaN
    }
    const telemetryTimeText = entry => {
      const ms = telemetryTimeMs(entry)
      if (!Number.isFinite(ms)) { const raw = entry && typeof entry === 'object' ? (entry.time !== undefined ? entry.time : entry.at) : entry; return typeof raw === 'string' ? raw : '' }
      try { return new Date(ms).toLocaleString() } catch { return '' }
    }
    const telemetryRouteText = (value, t) => {
      if (value === undefined || value === null || value === '') return '—'
      if (typeof value === 'string' || typeof value === 'number') return String(value)
      if (typeof value === 'object' && !Array.isArray(value)) {
        if ('provider' in value || 'model' in value) return routeText({ provider: value.provider || '', model: value.model || '', reasoningEffort: value.reasoningEffort || '' }, t)
        if (value.alias) return String(value.alias)
      }
      return String(value)
    }
    const telemetryGuardOf = guard => {
      if (!guard || typeof guard !== 'object' || Array.isArray(guard)) return null
      const stats = guard.counts && typeof guard.counts === 'object' && !Array.isArray(guard.counts) ? guard.counts : (guard.stats && typeof guard.stats === 'object' && !Array.isArray(guard.stats) ? guard.stats : guard)
      const limits = guard.limits && typeof guard.limits === 'object' && !Array.isArray(guard.limits) ? guard.limits : {}
      const rawOf = name => name === 'pending' ? (stats.pendingDelegations !== undefined ? stats.pendingDelegations : stats.pending) : stats[name]
      const names = ['trackedChildren', 'pending', 'budgetDenied', 'concurrencyDenied', 'duplicateDenied']
      const hasStats = names.some(name => rawOf(name) !== undefined) || !!(guard.counts && typeof guard.counts === 'object')
      const hasLimits = Object.keys(limits).length > 0
      if (!hasStats && !hasLimits) return null
      const rawLimit = limits.subagentMaxSteps !== undefined ? limits.subagentMaxSteps : limits.stepsPerChild !== undefined ? limits.stepsPerChild : limits.maxSteps !== undefined ? limits.maxSteps : limits.steps !== undefined ? limits.steps : undefined
      const maxSteps = rawLimit !== undefined && rawLimit !== null && rawLimit !== '' && Number.isFinite(Number(rawLimit)) ? Number(rawLimit) : null
      const counts = {}
      for (const name of names) { const raw = rawOf(name); counts[name] = raw !== undefined && raw !== null && Number.isFinite(Number(raw)) ? Number(raw) : 0 }
      return { counts, maxSteps }
    }
    const telemetryParts = (data, t) => {
      const telemetry = data && data.telemetry
      if (!telemetry || typeof telemetry !== 'object' || Array.isArray(telemetry)) return []
      const router = telemetry.router && typeof telemetry.router === 'object' && !Array.isArray(telemetry.router) ? telemetry.router : null
      const guard = telemetryGuardOf(telemetry.guard)
      if (!router && !guard) return []
      const blocks = []
      if (router) {
        const counts = router.counts && typeof router.counts === 'object' && !Array.isArray(router.counts) ? router.counts : {}
        const countValue = name => { const raw = name === 'unresolved' ? (counts.unresolvedWorkers !== undefined ? counts.unresolvedWorkers : counts.unresolved) : counts[name]; return raw !== undefined && raw !== null && Number.isFinite(Number(raw)) ? Math.max(0, Number(raw)) : 0 }
        let recent = Array.isArray(router.recent) ? router.recent.filter(entry => entry && typeof entry === 'object' && !Array.isArray(entry)) : []
        const stamped = recent.map((entry, index) => ({ entry, index, ms: telemetryTimeMs(entry) }))
        if (stamped.some(item => Number.isFinite(item.ms))) recent = stamped.sort((a, b) => (Number.isFinite(b.ms) ? b.ms : -Infinity) - (Number.isFinite(a.ms) ? a.ms : -Infinity) || a.index - b.index).slice(0, 8).map(item => item.entry)
        else recent = recent.slice(-8).reverse()
        blocks.push(box('dmr-telemetry-router dmr-stack',
          box('dmr-heading', strong(t('diag.telemetry.routerTitle')), sub(t('diag.telemetry.recentLimit', { count: 8 }))),
          box('dmr-telemetry-counts', ...['evaluated', 'changed', 'kept', 'unresolved'].map(name => box('dmr-telemetry-stat' + (name === 'unresolved' && countValue(name) > 0 ? ' warn' : ''), sub(t(name === 'unresolved' ? 'diag.telemetry.unresolvedCount' : 'diag.telemetry.' + name)), strong(String(countValue(name)))))),
          countValue('unresolved') > 0 ? box('dmr-callout warn dmr-telemetry-unresolved', t('diag.telemetry.unresolved')) : null,
          recent.length === 0 ? sub(t('diag.telemetry.noRecent')) : box('dmr-telemetry-list', ...recent.map((entry, index) => {
            const kindRaw = entry.kind !== undefined ? entry.kind : entry.decision !== undefined ? entry.decision : entry.outcome
            const kindText = kindRaw === undefined || kindRaw === null ? '' : String(kindRaw)
            const unresolved = kindText.toLowerCase() === 'unresolved'
            const timeText = telemetryTimeText(entry)
            const roleText = entry.role !== undefined && entry.role !== null && entry.role !== '' ? String(entry.role) : ''
            const presetText = entry.preset !== undefined && entry.preset !== null && entry.preset !== '' ? String(entry.preset) : ''
            const aliasText = entry.alias !== undefined && entry.alias !== null && entry.alias !== '' ? String(entry.alias) : ''
            const fromRaw = entry.from !== undefined ? entry.from : entry.fromRoute !== undefined ? entry.fromRoute : entry.previous
            const toRaw = entry.to !== undefined ? entry.to : entry.toRoute !== undefined ? entry.toRoute : entry.selected !== undefined ? entry.selected : entry.route
            const tone = unresolved ? 'warn' : kindText.toLowerCase() === 'changed' || kindText.toLowerCase() === 'selected' ? 'good' : ''
            return box('dmr-telemetry-decision' + (unresolved ? ' unresolved' : ''),
              wrap(timeText ? sub(timeText) : null, badge(kindText || '—', tone), roleText ? sub(t('diag.telemetry.metaRole', { role: roleText })) : null, presetText ? sub(t('diag.telemetry.metaPreset', { preset: presetText })) : null, aliasText ? sub(t('diag.telemetry.metaAlias', { alias: aliasText })) : null),
              wrap(sub(t('diag.telemetry.from')), strong(telemetryRouteText(fromRaw, t)), sub('→'), sub(t('diag.telemetry.to')), strong(telemetryRouteText(toRaw, t))),
              unresolved ? box('dmr-callout warn', t('diag.telemetry.unresolved')) : null)
          }))))
      }
      if (guard) {
        blocks.push(box('dmr-telemetry-guard dmr-stack',
          box('dmr-heading', strong(t('diag.telemetry.guardTitle')), guard.maxSteps !== null ? badge(t('diag.telemetry.guardLimit', { steps: guard.maxSteps }), 'blue') : null),
          box('dmr-telemetry-counts dmr-telemetry-guard-counts', ...['trackedChildren', 'pending', 'budgetDenied', 'concurrencyDenied', 'duplicateDenied'].map(name => box('dmr-telemetry-stat', sub(t('diag.telemetry.' + name)), strong(String(guard.counts[name])))))))
      }
      blocks.push(sub(t('diag.telemetry.disclaimer')))
      return [heading(t('diag.telemetry.title'), badge(t('diag.telemetry.inMemory'), 'blue')), box('dmr-card dmr-stack dmr-telemetry', ...blocks)]
    }
    const mainRoute = model => primaryModelRoute(model)
    const candidateRoute = candidate => {
      const route = {}
      if (candidate && typeof candidate === 'object') {
        if (candidate.provider !== undefined) route.provider = candidate.provider
        if (candidate.model !== undefined) route.model = candidate.model
        if (candidate.reasoningEffort) route.reasoningEffort = candidate.reasoningEffort
      }
      return route
    }
    const formatPrice = value => {
      const number = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN
      return Number.isFinite(number) ? String(Math.round(number * 10000) / 10000) : ''
    }
    const candidateCountOf = model => model && Array.isArray(model.candidates) ? model.candidates.length : (model && typeof model === 'object' ? 1 : 0)
    const isCandidateForm = model => !!(model && Array.isArray(model.candidates))
    const warningText = item => typeof item === 'string' ? item : item && item.message ? String(item.message) : JSON.stringify(item)
    const UI = {
      zh: {
        title: '模型协作中心 · Relay',
        subtitle: '管理当前 DSH Profile 的模型别名、协作模式与运行状态。',
        'menu.subagents.section': '子对话',
        'menu.subagents.toggle': '展开 {count} 个',
        'menu.subagents.toggleHint': '点击展开子智能体对话',
        'menu.subagents.back': '返回主对话',
        'menu.subagents.backHint': '回到文件和主对话',
        'nav.overview': '概览', 'nav.models': '模型与账号', 'nav.modes': '协作模式', 'nav.guard': '配额守卫', 'nav.cost': '成本调度', 'nav.diagnostics': '运行诊断',
        'storage.profile': 'DSH Profile 独立存储', 'storage.unknown': '存储位置未确认', 'storage.readOnly': '当前存储只读',
        'action.refresh': '刷新', 'action.back': '返回会话', 'action.retry': '重试', 'action.close': '关闭', 'action.cancel': '取消',
        'action.undo': '撤销上次更改', 'action.discard': '放弃修改', 'action.validate': '校验草稿', 'action.saveDraft': '保存草稿', 'action.apply': '保存并应用',
        'action.import': '导入旧版 JSON', 'action.export': '导出已验证 JSON', 'action.addAlias': '新增别名', 'action.addMode': '新建模式',
        'action.manageModels': '模型管理', 'action.openDiagnostics': '运行诊断', 'action.editBindings': '编辑绑定', 'action.manageProviders': '管理 API、密钥与账号',
        'action.test': '测试连接', 'action.confirmTest': '确认测试', 'action.submitAuth': '提交授权信息', 'action.openAuth': '打开提供商授权页 ↗',
        'action.login': '登录 {name}', 'action.cancelLogin': '取消登录', 'action.refreshStatus': '刷新状态', 'action.copyAlias': '从当前别名复制', 'action.createMode': '创建模式',
        'summary.dirty.title': '草稿有未保存修改',
        'summary.dirty.body': '以下修改仅存在于当前页面。先校验草稿，再选择保存草稿或保存并应用。未保存草稿只保留在此页面。',
        'summary.dirty.validated': '当前草稿已通过校验。保存草稿只会暂存；保存并应用后，请新建会话并选择接力预设。',
        'summary.active.title': '已应用正在运行', 'summary.active.body': '当前已应用版本正在运行。新建会话并选择接力预设即可使用；已有会话保留原绑定。',
        'summary.startupFailed.title': '已保存，但启动失败', 'summary.startupFailed.body': '当前配置已记录为已应用，但运行中的接力预设没有启动。请查看运行诊断；修复后重新校验并保存并应用。已有会话保留原绑定。',
        'summary.oldRunning.title': '旧版仍在运行', 'summary.oldRunning.body': '当前草稿尚未应用，正在运行的是上一份已应用版本。校验并保存并应用后，请新建会话并选择接力预设；已有会话保留原绑定。',
        'summary.draftRunning.title': '草稿版本正在运行，但尚未记录为已应用', 'summary.draftRunning.body': '请查看运行诊断，并重新校验、保存并应用以记录此版本；已有会话保留原绑定。',
        'summary.pending.title': '当前配置尚未应用', 'summary.pending.body': '保存并应用后，新建会话并选择接力预设；已有会话保留原绑定。',
        'summary.readOnly': '当前 DSH Profile 存储不可写。仍可查看配置和运行诊断，但无法保存、应用或撤销。',
        'runtime.foreign': '检测到外部接力注册。现有外部预设会保留，本插件不会自动接管；你仍可编辑并保存草稿。请等待现有任务结束，由你本人停用旧插件后，再回到这里校验并保存并应用。',
        'summary.stat.providers': '绑定提供商已注册', 'summary.stat.models': '模型别名', 'summary.stat.modes': '协作模式',
        'status.dirty': '草稿未保存', 'status.validated': '草稿已校验', 'status.applied': '已应用正在运行', 'status.startupFailed': '已保存但启动失败', 'status.oldRunning': '旧版运行', 'status.draftRunning': '草稿版本运行中', 'status.foreign': '外部注册保留', 'status.savedPending': '草稿已保存，尚未应用', 'status.readOnly': '只读',
        'tabs.aliases': '模型别名', 'tabs.providers': '提供商与账号', 'heading.chooseModel': '选择模型',
        'section.flow': '角色分工', 'section.aliases': '模型别名', 'section.migration': '导入与导出',
        'overview.modeAria': '选择协作模式', 'overview.noModes': '当前没有可预览的协作模式。', 'overview.noModels': '当前没有模型别名。', 'overview.unregistered': '有 {count} 个绑定提供商尚未注册。无需先处理默认示例：请打开模型管理，选择已注册的提供商与可用模型，或在“提供商与账号”中完成原生接入后再校验草稿。', 'overview.configureModels': '配置模型',
        'migration.importTitle': '导入旧版 relay.json', 'migration.importDesc': '仅作为草稿预览，不会写入、测试或应用。文件中的凭据字段会被拒绝。',
        'migration.exportTitle': '导出已验证草稿', 'migration.exportDesc': '只导出通过校验且未再修改的当前草稿；不包含 API 密钥、账号授权或提供商状态。',
        'import.previewTitle': '已导入为草稿预览', 'import.previewText': '来自 {name} 的草稿尚未保存、尚未应用：{models} 个模型别名，{modes} 个模式。请先校验草稿。',
        'import.fileAria': '选择旧版 relay.json 文件', 'import.reading': '正在读取所选文件…',
        'export.needValidate': '请先校验当前草稿，校验通过后才能导出。', 'export.stale': '草稿或版本已变化，请重新校验后再导出。', 'export.done': '已生成已验证草稿的 JSON 下载。', 'export.failed': '无法生成下载，请检查浏览器是否允许本地文件下载。',
        'primary.lead': '只读分析', 'primary.execute': '主执行', 'primary.review': '只读审阅',
        'slot.executor': '主执行', 'slot.helper': '轻量执行', 'slot.reviewer': '独立审阅',
        'primaryBadge': '主代理', 'flow.off': '不启用', 'flow.optional': '可选角色', 'flow.aliasLabel': '{title}的模型别名',
        'flow.reviewOnly': '只读审阅禁止派工、写入和运行命令。', 'flow.direct': '此模式由主代理直接完成任务。', 'flow.adapterDefault': '适配器默认',
        'effort.off': '关闭', 'effort.none': '无', 'effort.minimal': '最低', 'effort.low': '低', 'effort.medium': '中', 'effort.high': '高', 'effort.xhigh': '超高', 'effort.max': '最高',
        'route.empty': '暂无记录',
        'mode.role.lead': '主代理只读，必须绑定主执行。只允许向已配置的角色派工。',
        'mode.role.execute': '主代理可执行任务，仍受当前沙箱、审批和配额策略约束。',
        'mode.role.review': '只允许读取和检索，禁用所有执行及派工工具。',
        'mode.nameLabel': '预设名称', 'mode.extra': '补充要求', 'mode.currentInstruction': '当前模式补充要求', 'mode.allInstruction': '所有模式补充要求', 'mode.instructionHint': '补充要求不会放宽工具权限。请勿输入密钥或令牌。',
        'mode.roleLabel': '主代理权限 · 创建后固定', 'mode.note': '调整角色绑定后先校验草稿。独立审阅始终只读；保存并应用后，新建会话使用新绑定，已有会话保留原来的预设版本。',
        'add.aliasLabel': '新别名', 'add.aliasPlaceholder': '字母开头，可用数字、下划线和短横线', 'add.modeLabel': '模式 ID', 'add.modePlaceholder': '小写字母或数字，可用短横线连接', 'add.reserved': '这个名称已保留。', 'add.exists': '名称已存在。', 'add.invalid': '名称格式无效，请按输入框提示填写。',
        'aliases.usedByModes': '使用此别名的模式', 'aliases.notBound': '尚未绑定，前往协作模式选择角色。', 'aliases.needProvider': '找不到模型或需要新地址？', 'aliases.empty': '当前没有模型别名。请新增别名，或从旧版 JSON 导入草稿。',
        'field.provider': '提供商', 'field.modelId': '模型 ID', 'field.effort': '推理强度', 'field.catalog': '从提供商目录选择', 'field.currentMode': '当前模式', 'field.allModes': '所有模式',
        'provider.registered': '已注册', 'provider.unregistered': '未注册', 'provider.configError': '配置异常',
        'provider.effortUnconfirmed': '未确认',
        'model.catalogPlaceholder': '选择模型以填入 ID', 'model.confirmTitle': '发送一次模型请求？', 'model.confirmBody': '仅发送“Reply OK.”，最多生成 32 个令牌。会消耗额度，不发送会话内容。', 'model.testBadge': '连接成功 · {ms} ms', 'model.testSuccess': '{name} 的模型已响应，耗时 {ms} 毫秒。', 'model.testDisabled': '需要模型 ID 和已注册的提供商。', 'model.providerUnregistered': '此提供商尚未注册，模型目录与连接测试暂不可用。请切换到已注册的提供商，或从下方进入“提供商与账号”完成 DSH 原生接入；修改后再校验草稿。',
        'accounts.heading': '账号与提供商', 'accounts.statusLabel': '查看接入状态',
        'accounts.note': '下方使用 DSH 原生设置，修改会影响共用该提供商的所有会话。添加自定义模型 API 时选择协议并填写 Base URL、模型 ID 与密钥。凭据由 DSH 保管。完成后刷新状态，再绑定别名。',
        'accounts.loginDeepSeek': '登录 DeepSeek 账号', 'accounts.loginHelp': '登录完成后刷新状态。账号路由由 DSH 管理，不支持自定义地址。', 'accounts.loginUnavailable': '当前 DSH 没有可用的账号登录入口。', 'accounts.noSignIn': '当前 DSH 未提供账号登录服务，可直接使用下方原生设置。', 'accounts.none': '当前没有可读取的提供商状态。', 'native.missing': '当前 DSH 未加载模型设置，无法在这里编辑提供商。',
        'oauth.notAvailable': '此提供商未开放账号登录。可用的 API 接入方式见下方原生设置。', 'oauth.override': '该路由优先使用 API 密钥。账号授权不会覆盖现有密钥。', 'oauth.waiting': '等待授权', 'oauth.progressAria': '等待授权', 'oauth.open': '打开提供商授权页 ↗', 'oauth.submit': '提交授权信息', 'oauth.saved': '授权已保存。请检查提供商注册和密钥覆盖状态。', 'oauth.cancelled': '已取消登录。', 'oauth.incomplete': '授权未完成，请重新登录。',
        'diag.currentSession': '当前会话', 'diag.localBadge': '本地读取', 'diag.noSession': '当前没有可读取的活动会话。打开一个会话后刷新。', 'diag.noPreset': '未选择预设', 'diag.retained': '沿用旧版本', 'diag.matches': '请求与保存配置一致', 'diag.differs': '请求与保存配置不同',
        'diag.savedPrimary': '已保存草稿的主模型', 'diag.expected': '会话绑定目标', 'diag.actual': '当前选择', 'diag.header': '最近请求头', 'diag.headerNote': '请求头反映最近一次准备的调用。手动选择、独立配额守卫和旧会话可能让实际路由发生变化。',
        'diag.viewDetails': '查看运行详情', 'diag.noDetails': '当前没有可用的运行详情。',
        'diag.application': '应用与注册状态', 'diag.storage': '配置存储', 'diag.storageProfile': '当前 DSH Profile（独立存储）', 'diag.storageUnknown': '未确认（需要更新后端）', 'diag.runtime': '运行中的版本', 'diag.runtime.applied': '已应用版本正在运行', 'diag.runtime.draft': '草稿版本正在运行（尚未记录为已应用）', 'diag.runtime.oldApplied': '上一份已应用版本仍在运行；当前草稿尚未应用', 'diag.runtime.none': '当前没有运行中的接力预设', 'diag.runtime.startupFailed': '已保存但启动失败；已应用版本未在运行', 'diag.noPresets': '尚未注册接力预设。保存并应用后，新建会话可选择协作模式。', 'diag.cleanupNote': '应用只注册此插件管理的接力预设。停用或卸载只释放本插件自己的运行时注册；当前 Profile 中保存的草稿、已应用配置与历史仍保留，同一 Profile 再次启用时恢复上次已应用的版本。', 'diag.boundProviders': '绑定提供商',
        'save.needDirty': '没有需要保存的草稿修改。', 'save.readOnly': '当前 DSH Profile 存储不可写。', 'apply.needValidate': '请先校验当前草稿，再保存并应用。', 'apply.readOnly': '当前 DSH Profile 存储不可写。',  'apply.noChanges': '当前配置已应用，没有需要应用的更改。', 'undo.none': '没有可撤销的历史。', 'undo.readOnly': '当前 DSH Profile 存储不可写。',
        'footer.persistNote': '保存草稿只写入当前 Profile，不改变运行中的路由。保存并应用不会自动测试模型或开始授权。', 'footer.applyHint': '保存并应用会更新此插件管理的接力预设，并使新会话可选择它们。',
        'busy.read': '正在读取配置', 'busy.validate': '正在校验配置、模型目录与推理强度', 'busy.saveDraft': '正在保存草稿', 'busy.apply': '正在保存并应用', 'busy.undo': '正在撤销并重新应用', 'busy.test': '正在测试连接', 'busy.import': '正在读取所选文件',
        'msg.validationPassed': '校验通过。现在可以导出已验证草稿；确认后可保存并应用。', 'msg.validationFailed': '校验发现 {count} 个问题：', 'msg.draftSaved': '草稿已保存到当前 Profile，尚未应用。新会话不会使用未应用的草稿。', 'msg.appliedWithNewSession': '已保存并应用，新会话生效：请新建会话并选择接力预设；已有会话保留原绑定。', 'msg.undoneWithNewSession': '已撤销并应用上一版本。请新建会话并选择接力预设；已有会话保留原绑定。', 'msg.savedNotApplied': '配置已保存，但尚未应用。请查看运行诊断。', 'msg.draftSavedApplied': '草稿已保存；当前已应用版本正在运行。', 'msg.startupFailed': '配置已保存，但接力预设启动失败或未在运行。请查看运行诊断，修复后重新校验并保存并应用。',
        'msg.externalChanged': '配置已被其他页面或操作更新。请先保存草稿，或放弃修改后刷新。', 'msg.sessionChanged': '活动会话已变化；未保存的草稿仍然保留。需要最新诊断时请先保存或放弃草稿后刷新。', 'msg.imported': '已载入为草稿预览，尚未保存或应用。请校验草稿。', 'msg.discarded': '已放弃未保存的修改。',
        'confirm.apply.title': '保存并应用当前配置？', 'confirm.apply.body': '将保存草稿并更新本插件管理的接力预设。已在运行的会话保留原绑定；请新建会话选择接力预设。此操作不会发送测试请求。', 'confirm.apply.button': '确认保存并应用',
        'confirm.undo.title': '撤销最近一次配置变更？', 'confirm.undo.body': '将恢复上一版本并尝试重新应用。仅影响本插件的配置与注册；现有会话保留原绑定。', 'confirm.undo.button': '确认撤销',
        'confirm.discard.title': '放弃未保存的修改？', 'confirm.discard.body': '草稿将恢复为当前 Profile 中已保存的配置。', 'confirm.discard.button': '放弃修改',
        'confirm.refresh.title': '刷新并放弃未保存的修改？', 'confirm.refresh.body': '将重新读取当前 Profile，并丢弃页面里的草稿。', 'confirm.refresh.button': '刷新并放弃',
        'confirm.exit.title': '离开并放弃未保存的修改？', 'confirm.exit.body': '保存草稿后才能保留这些修改。返回会话会丢弃当前草稿。', 'confirm.exit.button': '离开并放弃',
        'confirm.import.title': '导入会替换当前草稿，是否继续？', 'confirm.import.body': '所选旧版 JSON 只作为新的草稿预览，不会自动保存、测试或应用。', 'confirm.import.button': '选择文件',
        'error.connect': '无法连接模型协作中心。请检查当前 DSH 页面与插件状态。', 'error.unknown': '操作失败，请稍后重试。', 'error.loadTitle': '无法读取配置', 'error.loadBody': '请检查插件状态和当前页面权限，然后重试。', 'error.importRead': '无法读取所选文件。',
        'flow.candidateCount': '{count} 个候选',
        'flow.candidateSummary': '候选 {index}：{model} · {provider} · {effort}',
        'flow.candidatesInAlias': '候选模型在“模型与账号 → 模型别名”中配置；模式角色只绑定一个别名，不跨别名选择备选。',
        'candidate.label': '候选 {index}',
        'candidate.primaryBadge': '主模型 · primary',
        'candidate.backupBadge': '备选',
        'candidate.countBadge': '{count} 个候选',
        'candidate.help': '第一个是主模型；后面的备选按顺序回退，最多 3 个。档位与有效单价在各项的“分时成本设置（可选）”里，仅在启用成本调度时使用。',
        'candidate.add': '添加候选',
        'candidate.addLimit': '每个模型别名最多 3 个候选。',
        'candidate.addHint': '新备选沿用主候选的提供商，模型 ID 留空并自动聚焦；请选择或填写一个不同的模型（可从目录选择），默认使用适配器推理强度。',
        'candidate.remove': '移除',
        'candidate.keepOne': '每个别名至少保留一个候选。',
        'candidate.moveUp': '上移',
        'candidate.moveDown': '下移',
        'candidate.testName': '{alias} · 候选 {index}',
        'candidate.providerAria': '候选 {index} 的提供商',
        'candidate.modelAria': '候选 {index} 的模型 ID',
        'candidate.effortAria': '候选 {index} 的推理强度',
        'candidate.catalogAria': '从目录为候选 {index} 选择模型',
        'candidate.tier': '档位',
        'candidate.tierAria': '候选 {index} 的档位',
        'candidate.tier1': '1 · 轻量',
        'candidate.tier2': '2 · 标准',
        'candidate.tier3': '3 · 高能力',
        'candidate.price': '有效单价（成本单位 / 每百万 token）',
        'candidate.priceAria': '候选 {index} 的有效单价',
        'candidate.pricePlaceholder': '留空 = 未定价，不参与成本调度',
        'candidate.priceHint': '可选的有限非负数；留空或未定价的候选仍可作为显式备选或回退，但不参与成本调度。',
        'candidate.peakAware': '峰时按倍率计价',
        'candidate.peakAwareAria': '候选 {index} 是否按峰时倍率计价',
        'candidate.peakAwareOn': '是',
        'candidate.peakAwareOff': '否',
        'candidate.peakAwareHint': '仅在启用的峰时窗口内，有效成本 = 单价 × 峰时倍率；未定价时无效果。',
        'candidate.priceOverview': '当前定价概览：',
        'candidate.unpriced': '未定价，不参与成本调度',
        'candidate.pricedSummary': '有效单价 {price}（成本单位 / 每百万 token）',
        'candidate.pricedSummaryPeak': '有效单价 {price} · 峰时按倍率计价',
        'candidate.error.tier': '档位必须是 1、2 或 3。',
        'candidate.error.price': '有效单价必须是非负的有限数，或留空表示不参与成本调度。',
        'candidate.error.effort': '推理强度无效。',
        'candidate.error.provider': '提供商无效或缺失。',
        'candidate.error.model': '模型 ID 无效或缺失。',
        'candidate.error.peakAware': '峰时计价开关必须是布尔值。',
        'candidate.error.empty': '候选列表不能为空，至少保留一个候选。',
        'candidate.error.limit': '每个模型别名最多 {max} 个候选。',
        'candidate.error.duplicate': '同一模型别名内不能重复相同的提供商、模型 ID 与推理强度。',
        'candidate.error.general': '候选模型配置无效。',
        'candidate.invalidBeforeSubmit': '候选模型配置存在错误，请先在“模型与账号 → 模型别名”修正后再校验、保存或应用。',
        'candidate.fixBeforeSubmit': '请先修正模型别名中的候选模型错误。',
        'cost.candidatesMoved': '候选模型、档位、有效单价和峰时计价已移到每个模型别名：请到“模型与账号 → 模型别名”编辑；本页只配置分时规则与角色最低档位。',
        'cost.previewNote': '预览汇总各模式绑定的可调度别名，取合格且已定价候选中的最低有效价；实际新 agent 只在其角色绑定的别名内按候选顺序选择。',
        'cost.previewCandidate': '该别名第 {index} 候选',
        'cost.previewNoBound': '没有模式把该角色绑定到模型别名，不调度。',
        'cost.previewBoundAliases': '绑定别名：{aliases}',
        'import.error.invalidCandidate': '候选模型配置无效：{path}。每个模型别名包含 1–3 个候选；档位须为 1/2/3（省略为 3）、单价须为非负有限数（省略表示不参与成本调度）、峰时计价为布尔值；同一别名内候选的提供商/模型/推理强度不能重复。',
        'import.error.modeBackupsRemoved': '旧版模式备选字段已移除：{path}。请删除模式上的 *Backups 字段，把候选模型配置到对应模型别名的 candidates 中。',
        'import.error.costCandidatesMoved': '旧版成本调度全局 candidates 已移除：{path}。请删除该字段，把档位、有效单价与峰时计价配置到各模型别名的 candidates 中。',
        'steps.aria': '应用步骤',
        'steps.one': '1 校验草稿',
        'steps.two': '2 保存并应用',
        'steps.three': '3 新会话选择接力预设',
        'candidate.labelPrimary': '主模型',
        'candidate.labelBackup': '备选 {number}',
        'candidate.addBackup': '添加备选',
        'candidate.addBackupTitle': '添加一个备选候选，然后选择或填写不同的模型',
        'candidate.makePrimary': '设为主模型',
        'candidate.makePrimaryTitle': '移到第一位并作为主模型',
        'candidate.moveUpHint': '向前移动一位',
        'candidate.moveDownHint': '向后移动一位',
        'candidate.costDetails': '分时成本设置（可选）',
        'candidate.costDetailsHint': '留空仍可用作备选/回退；仅成本调度需要单价。',
        'candidate.costSummary.none': '未设置',
        'candidate.costSummary.price': '价 {price}',
        'candidate.costSummary.unpriced': '未定价',
        'candidate.costSummary.tier': '档位 {tier}',
        'candidate.costSummary.peak': '峰时倍率',
        'flow.editCandidates': '编辑候选',
        'flow.editCandidatesTitle': '在模型别名页编辑 {alias} 的候选',
        'cost.valueTitle': '把便宜的时段留给合适的执行模型',
        'cost.valueBody': '可选：根据时段与有效成本，从角色绑定别名内的候选中自动选择更划算的模型；不读取真实账单。',
        'cost.emptyStep1': '在“模型与账号 → 模型别名”中为候选填写档位与有效单价（留空不参与）。',
        'cost.emptyStep2': '启用后，按需调整峰时工作日、时段、倍率与角色最低档位。',
        'cost.emptyStep3': '校验草稿并保存、应用；新会话生效。',
        'cost.editCandidates': '前往配置 {alias} 候选',
        'cost.editCandidatesTitle': '在模型别名页编辑候选模型、档位与单价',
        'legacy.title': '检测到旧协作插件仍在启用',
        'legacy.body': '另有旧版协作预设仍在运行，可能与新版并存两套窗口或配额守卫。确认新版接力预设可用后，可在 DSH 插件页停用旧 dsh-ai-collab；本页不会自动停用或改动旧配置。',
        'legacy.presetsLabel': '仍在运行的旧预设',
        'legacy.more': '另有 {count} 个未显示',
        'diag.telemetry.title': '运行观察',
        'diag.telemetry.inMemory': '仅内存',
        'diag.telemetry.routerTitle': '实际路由决策',
        'diag.telemetry.recentLimit': '最近 {count} 条',
        'diag.telemetry.evaluated': '已评估',
        'diag.telemetry.changed': '已切换',
        'diag.telemetry.kept': '保持原路由',
        'diag.telemetry.unresolvedCount': '未决 worker',
        'diag.telemetry.unresolved': '该 worker 未能识别 executor/helper 或共享主路由，未由成本调度接管。',
        'diag.telemetry.noRecent': '暂无路由决策记录。',
        'diag.telemetry.metaRole': '角色：{role}',
        'diag.telemetry.metaPreset': '预设：{preset}',
        'diag.telemetry.metaAlias': '别名：{alias}',
        'diag.telemetry.from': '从',
        'diag.telemetry.to': '到',
        'diag.telemetry.guardTitle': '子代理预算统计',
        'diag.telemetry.guardLimit': '每子代理最多 {steps} 步',
        'diag.telemetry.trackedChildren': '已跟踪子代理',
        'diag.telemetry.pending': '等待中委派',
        'diag.telemetry.budgetDenied': '预算拒绝',
        'diag.telemetry.concurrencyDenied': '并发拒绝',
        'diag.telemetry.duplicateDenied': '重复拒绝',
        'diag.telemetry.disclaimer': '仅内存统计，重载或重新应用后清零；不是账单，也不读取真实花费。',
        'import.error.tooLarge': '文件超过 {max} KB 的导入上限。', 'import.error.invalidJson': '文件不是有效的 JSON。', 'import.error.invalidShape': '文件不是可识别的接力配置草稿。', 'import.error.invalidVersion': '仅支持 version 为 1 的旧版 relay.json。', 'import.error.invalidType': '配置项类型无效：{path}。', 'import.error.missingKey': '缺少必填配置项：{path}。', 'import.error.missingModels': '配置至少需要一个模型别名。', 'import.error.missingModes': '配置至少需要一个协作模式。', 'import.error.limitExceeded': '内容超过允许的长度或数量上限（最多 {max}）。', 'import.error.invalidAlias': '模型别名格式无效：{path}。', 'import.error.invalidModeId': '模式 ID 格式无效或使用了保留名称：{path}。', 'import.error.invalidValue': '配置值无效：{path}。', 'import.error.danglingReference': '存在指向未知模型别名的绑定：{path}。', 'import.error.missingExecutor': '主代理为 lead 的模式必须绑定主执行。', 'import.error.reviewDelegation': '只读审阅模式不能配置派工对象。', 'import.error.credentials': '文件中包含疑似凭据或凭据字段，已拒绝导入。请在 DSH 的模型设置中管理密钥和账号授权。', 'import.error.unknownKey': '包含不支持的字段：{field}。', 'import.error.unverified': '只有通过校验且未再修改的当前草稿可以导出，请重新校验。',
        'action.saveGuard': '保存守卫设置',
        'action.reloadGuard': '重新载入已保存设置',
        'action.discardGuard': '放弃守卫修改',
        'action.saveBudget': '保存 Token 预算',
        'action.reloadBudget': '载入最新预算',
        'action.discardBudget': '放弃预算修改',
        'busy.guardSave': '正在保存配额守卫设置',
        'busy.budgetSave': '正在保存 Token 预算',
        'guard.heading': 'Magpie Codex 配额守卫',
        'guard.optionalBadge': '可选功能',
        'guard.intro': '可选的 Magpie Codex 配额守卫，默认启用，5 小时与 7 天窗口的剩余阈值均为 5%。只读本机配额快照，不读取凭据、不修改 Magpie。自动恢复默认关闭；开启后仅在配额健康稳定且安全时、下一步前尝试切回，并非必然恢复。',
        'guard.scope': '仅对此插件管理的 relay 预设生效，且当前提供商必须属于 guardedProviders、模型 ID 以 codex/ 开头（例如 magpie-responses、magpie）。守卫按所绑定模型别名内的候选顺序（主模型 → 备选）接替；未配置额外候选的受保护 Magpie Codex 角色仍使用默认兜底 deepseek-account / deepseek-flash / high。',
        'guard.immediate': '保存守卫设置后立即生效，不需要“保存草稿”或“保存并应用”，也不会改动模型草稿。',
        'guard.afterFallback': '默认需手动切回 GPT 或新建会话才有机会再次使用 GPT；新会话的主模型仍受守卫检查。自动恢复默认关闭，开启后也只可能在下一步前按下方条件尝试，并非保证；不满足时仍可手动切回。',
        'guard.edges': '所有 Codex 账号均为 held 时回退；配额数据为空或无法识别、文件缺失或无效时不按阈值回退，但明确的 QUOTA / ACCOUNT_QUOTA 错误仍可强制回退。按别名候选顺序接替仅在守卫启用时生效；关闭守卫不会自动切换或触发自动恢复。',
        'guard.reason.no-usable-codex-account': '没有可用或未被 held 的 Codex 账号',
        'guard.settingsTitle': '守卫设置',
        'guard.formBadge': '独立于模型配置草稿',
        'guard.saveHint': '这里只编辑配额守卫设置；“保存草稿”和“保存并应用”仍然只作用于模型配置草稿。',
        'guard.enabled': '启用配额守卫',
        'guard.enabledOn': '已启用',
        'guard.enabledOff': '已关闭',
        'guard.enabledHint': '关闭后不检查配额，也不会自动回退。保存后立即生效。',
        'guard.reserve5h': '5 小时窗口 · 剩余阈值 %',
        'guard.reserve7d': '7 天窗口 · 剩余阈值 %',
        'guard.reserveHint': '整数 0–100，默认 5。当最佳账号该窗口的剩余百分比不高于此阈值时触发回退；0 和 100 也是合法值。',
        'guard.pathLabel': 'Magpie 配额文件路径',
        'guard.pathHint': '默认 ~/.config/magpie/quotas.json；~ 代表你的用户主目录，支持自定义路径。守卫只读 Magpie 生成的 quotas.json 配额快照，不读取凭据、不修改 Magpie；仅支持本机本地路径（不接受 UNC、设备或命名空间路径）。路径不可用或文件异常时只显示警告，不会自动回退。',
        'guard.pathPlaceholder': '~/.config/magpie/quotas.json',
        'guard.error.integer': '请输入 0–100 的整数。',
        'guard.error.range': '请输入 0 到 100 之间的整数。',
        'guard.error.required': '请填写 Magpie 配额文件路径。',
        'guard.error.control': '路径不能包含换行或控制字符。',
        'guard.error.unsafe': '只支持本机本地路径，不能使用 UNC、设备或命名空间路径。',
        'guard.error.limit': '路径过长，请缩短后重试。',
        'guard.error.invalid': '守卫设置无效，请修正后再保存。',
        'guard.unsaved': '守卫设置未保存',
        'guard.savedState': '守卫设置已保存',
        'guard.saveDisabled.invalid': '请先修正表单中的错误。',
        'guard.saveDisabled.unchanged': '守卫设置没有修改。',
        'guard.saveDisabled.readOnly': '当前无法保存守卫设置。',
        'guard.saveDisabled.conflict': '守卫设置已在别处更新，请先重新载入已保存设置。',
        'guard.conflictTitle': '守卫设置已在别处更新',
        'guard.conflictBody': '你在本页未保存的修改基于旧版本，已保留但不会覆盖外部更新；保存已停用。请重新载入已保存设置，或刷新后再编辑。',
        'guard.statusTitle': '当前 Magpie 状态',
        'guard.status.ok': '正常',
        'guard.status.disabled': '已停用',
        'guard.status.missing': '配额文件未找到',
        'guard.status.invalid': '配额文件无效',
        'guard.status.unreadable': '配额文件不可读',
        'guard.status.storage-unavailable': '守卫设置存储不可用',
        'guard.status.unavailable': '没有守卫数据',
        'guard.disabledNote': '配额守卫已停用，不会自动回退。',
        'guard.unavailableTitle': '无法读取 Magpie 配额快照',
        'guard.unavailableNote': '状态异常时不会按阈值自动回退；不会把缺失数据当作 0% 或默认阈值来伪造触发。明确的 QUOTA 或 ACCOUNT_QUOTA 错误仍可触发强制回退。',
        'guard.storageUnavailableNote': '守卫设置存储当前不可用，不能保存修改，也不会自动回退。',
        'guard.unavailableBackend': '当前后端没有返回 quotaGuard 数据，无法显示或保存守卫设置。请确认后端已更新后刷新。',
        'guard.issueTitle': '提示',
        'guard.ruleTitle': '当前规则',
        'guard.ruleClear': '未触发',
        'guard.ruleTrigger': '将触发回退',
        'guard.ruleDisabled': '已停用，不触发',
        'guard.ruleUnavailable': '数据不可用，不会按阈值回退',
        'guard.ruleUnknown': '暂无压力数据，未判断是否触发',
        'guard.ruleReason': '原因：{reason}',
        'guard.accounts': '可用账号',
        'guard.accountsValue': '{count} 个',
        'guard.unknown': '—',
        'guard.best5h': '5 小时最佳剩余',
        'guard.best7d': '7 天最佳剩余',
        'guard.percentValue': '{value}%',
        'guard.heldNote': 'held 账号已由 Magpie 排除，不计入可用账号或最佳剩余。',
        'guard.currentPath': '当前生效路径',
        'guard.fallbackTitle': '默认兜底（别名未配置额外候选时）',
        'guard.scopeTitle': '生效范围',
        'guard.guardedProviders': '守卫生效的提供商',
        'guard.noGuardedProviders': '后端未提供 guardedProviders。',
        'guard.lastSwitchTitle': '最近一次回退切换',
        'guard.lastSwitchNone': '尚未发生回退切换。',
        'guard.lastSwitchAt': '时间',
        'guard.lastSwitchRoute': '切换',
        'guard.lastSwitchReason': '原因',
        'guard.lastSwitchMode': '方式',
        'guard.lastSwitchForced': 'QUOTA 强制',
        'guard.lastSwitchAuto': '自动',
        'guard.lastSwitchNote': '仅显示后端记录的最近一次回退切换；本页不会模拟模型调用，也不包含自动恢复记录。',
        'guard.autoRestore': '配额恢复后自动切回原模型',
        'guard.autoRestoreOn': '已开启',
        'guard.autoRestoreOff': '已关闭（默认）',
        'guard.autoRestoreHint': '仅当本守卫曾把会话自动降级、该会话仍保持该降级，且同一合格账号的 5 小时与 7 天剩余额度都高于各自保留阈值、连续 2 次新鲜配额更新稳定至少 60 秒时，才在下一次安全步骤前尝试切回原模型，并非保证。手动切换、策略变化、重载或重启会取消待恢复记录。',
        'guard.autoRestoreState': '自动恢复设置',
        'guard.pendingRestores': '待恢复的降级会话',
        'guard.lastRestoreTitle': '最近一次自动恢复',
        'guard.lastRestoreNone': '尚未发生自动恢复。',
        'guard.lastRestoreAt': '时间',
        'guard.lastRestoreRoute': '恢复',
        'guard.lastRestoreReason': '原因',
        'guard.lastRestoreReasonValue': '配额恢复（下一步前）',
        'guard.lastRestoreNote': '仅显示最近一次成功自动恢复；不会即时切回，也不保证发生。',
        'guard.reason.5h-reserve': '5 小时窗口剩余达到或低于保留阈值',
        'guard.reason.7d-reserve': '7 天窗口剩余达到或低于保留阈值',
        'guard.reason.ok': '在保留阈值范围内',

        'guard.reason.quota-error': '配额错误触发的强制回退',
        'msg.guardSaved': '配额守卫设置已保存，立即生效；模型草稿保持不变。',
        'msg.guardSavedWarn': '配额守卫设置已保存，但后端返回了警告，请检查当前状态。',
        'msg.guardDiscarded': '已放弃未保存的守卫修改。',
        'error.guardSave': '保存配额守卫设置失败。',
        'msg.budgetSaved': 'Token 预算已保存并立即生效；模型草稿与配额守卫草稿保持不变。',
        'msg.budgetSavedWarn': 'Token 预算已保存，但后端返回了警告，请检查当前状态。',
        'msg.budgetDiscarded': '已放弃未保存的 Token 预算修改。',
        'error.budgetSave': '保存 Token 预算失败。',
        'confirm.guardRefresh.title': '刷新并放弃未保存的守卫修改？',
        'confirm.guardRefresh.body': '将重新读取当前状态，并重置守卫页里尚未保存的修改。模型配置草稿保持不变。',
        'confirm.guardRefresh.button': '刷新并放弃',
        'confirm.refreshBoth.title': '刷新并放弃未保存的修改？',
        'confirm.refreshBoth.body': '将重新读取当前状态，并丢弃模型配置草稿与尚未保存的守卫修改。',
        'confirm.refreshBoth.button': '刷新并放弃',
        'confirm.guardExit.title': '离开并放弃未保存的守卫修改？',
        'confirm.guardExit.body': '尚未保存的守卫设置会恢复为当前已保存的值。模型配置草稿保持不变。',
        'confirm.guardExit.button': '离开并放弃',
        'confirm.exitBoth.title': '离开并放弃未保存的修改？',
        'confirm.exitBoth.body': '返回会话会丢弃当前模型配置草稿与尚未保存的守卫修改。',
        'confirm.exitBoth.button': '离开并放弃',
        'confirm.budgetRefresh.title': '刷新并放弃未保存的 Token 预算修改？',
        'confirm.budgetRefresh.body': '将重新读取当前状态，并重置 Token 预算草稿中尚未保存的修改。模型配置草稿与配额守卫草稿保持不变。',
        'confirm.budgetRefresh.button': '刷新并放弃',
        'confirm.budgetExit.title': '离开并放弃未保存的 Token 预算修改？',
        'confirm.budgetExit.body': '尚未保存的 Token 预算会恢复为当前已保存的值。模型配置草稿与配额守卫草稿保持不变。',
        'confirm.budgetExit.button': '离开并放弃',
        'confirm.refreshAll.title': '刷新并放弃未保存的修改？',
        'confirm.refreshAll.body': '将重新读取当前状态，并丢弃模型配置草稿、配额守卫修改以及 Token 预算草稿中的所有未保存内容。',
        'confirm.refreshAll.button': '刷新并放弃',
        'confirm.exitAll.title': '离开并放弃未保存的修改？',
        'confirm.exitAll.body': '返回会话会丢弃当前模型配置草稿、未保存的配额守卫修改以及 Token 预算草稿。',
        'confirm.exitAll.button': '离开并放弃',
        'token.heading': '会话 Token 预算与用量',
        'token.badgeIndependent': '独立于模型与守卫草稿',
        'token.badgeReported': '已报告用量口径',
        'token.badgeNotBill': '非账单',
        'token.scope.managed': '受管根会话',
        'token.scope.unmanaged': '非受管会话',
        'token.scope.none': '未选择当前会话',
        'token.unavailableBackend': '当前后端未返回用量账本数据，无法显示用量或编辑 Token 预算。请确认后端已更新后刷新。',
        'token.noneTitle': '未选择当前会话，不显示用量',
        'token.noneNote': '当前没有可用的会话选择。下面的 Token 上限仍可编辑，并适用于每个受管根会话。',
        'token.nonManagedTitle': '当前会话不受插件管理，不显示其用量',
        'token.nonManagedNote': 'Token 账本只统计本插件管理的接力根会话及其 relay-worker / relay-critic 子会话；非受管会话不会被计入，也不会显示为 0 用量。下面的 Token 上限仍可编辑，并适用于每个受管根会话。',
        'token.budgetTitle': 'Token 预算',
        'token.formBadge': '独立草稿 · 不自动保存',
        'token.unsaved': '预算未保存',
        'token.savedState': '预算已保存',
        'token.saveHint': '这里只编辑 Token 上限；保存后立即生效，不影响模型配置草稿或配额守卫设置。',
        'token.maxLabel': '每个受管根会话的 Token 上限（tokens）',
        'token.maxHint': '非负安全整数；0 表示关闭拦截、仅观测（默认）。达到或超过上限后，下一次 agent 步骤在模型请求前被拦截。',
        'token.maxPlaceholder': '0',
        'token.error.required': '请填写 Token 上限（0 表示关闭拦截）。',
        'token.error.integer': '请输入非负整数 Token 数，不能包含小数、负号、科学计数法或字母。',
        'token.error.range': '数值超出安全整数范围（最大 9007199254740991）。',
        'token.error.invalid': 'Token 预算输入无效，请修正后再保存。',
        'token.saveDisabled.readOnly': 'Token 账本当前只读（存储不可用或写入失败），无法保存预算。',
        'token.saveDisabled.conflict': 'Token 预算已在别处更新。请先载入最新预算，再重新编辑。',
        'token.saveDisabled.invalid': '预算输入无效，修正后才能保存。',
        'token.saveDisabled.unchanged': 'Token 预算没有修改。',
        'token.conflictTitle': 'Token 预算版本冲突',
        'token.conflictBody': '当前已保存的预算已在别处更新。你在本页的草稿仍基于旧版本且已保留，但保存已停用，不会覆盖外部更新；请载入最新预算后再编辑。',
        'token.issueTitle': '账本提示',
        'token.usageTitle': '当前受管根会话的已报告用量',
        'token.total': '已报告合计 tokens',
        'token.requests': '有效结算次数',
        'token.input': '未缓存输入 tokens',
        'token.output': '输出 tokens（含 reasoning）',
        'token.cacheRead': '缓存读取 tokens',
        'token.cacheWrite': '缓存写入 tokens',
        'token.unattributed': '未细分 tokens',
        'token.role.main': '主会话',
        'token.role.worker': 'Worker 子会话',
        'token.role.critic': 'Critic 子会话',
        'token.roleTotal': '{role}：{total} tokens · {requests} 次有效结算',
        'token.rolesTitle': '按角色拆分（主会话 + 各子会话）',
        'token.budgetStatusTitle': '当前根的预算状态',
        'token.budgetOff': '未启用拦截 · 仅观测',
        'token.budgetActive': '已启用下一步拦截',
        'token.budgetExhaustedBadge': '已达上限 · 新步骤被拦截',
        'token.budgetBlockingBadge': '到上限后拦截',
        'token.budgetUsed': '已用已报告 tokens',
        'token.budgetMax': '每根上限',
        'token.budgetRemaining': '剩余（仅显示）',
        'token.budgetRemainingUnlimited': '—（未启用）',
        'token.budgetExhaustedNote': '当前根已报告用量已达到或超过上限；该根的后续步骤会在模型请求前被拦截，直到提高上限或账本重置。',
        'token.budgetActiveNote': '上限已启用：该根已报告用量达到上限后，下一步将在模型请求前被拦截。',
        'token.offNote': '上限为 0：不拦截，只观测并累计。',
        'token.usedNote': '同一上限分别用于每个受管根会话，主代理和子代理共用。保存不影响模型或配额守卫草稿。',
        'token.integrityTitle': '数据完整性与缺失',
        'token.integrityComplete': '已报告数据齐全',
        'token.integrityIncomplete': '数据不完整',
        'token.integrityNoRecords': '无有效记录',
        'token.missing.usage': '缺少 usage 的结算',
        'token.missing.cacheRead': '缺少缓存读取桶的结算',
        'token.missing.cacheWrite': '缺少缓存写入桶的结算',
        'token.missing.invalid': '无效 usage 结算',
        'token.missingNote': '缺失或无效的样本不会被冒充为 0 计入用量；缺少缓存桶且没有报告总数时，合计只是已报告下界，真实消耗可能更高。',
        'token.noMissing': '没有记录到缺失或无效的结算。',
        'token.unattributedNote': '未细分 tokens：提供商报告的合计大于已知互斥桶之和（例如缓存未细分）；差额已计入合计与预算，不当作缺失，也不猜分桶。',
        'token.trimmedBadge': '会话条目已裁剪',
        'token.trimmedNote': '当前根的会话去重/替换槽条目曾因留存上限被淘汰；旧会话重放可能不再被去重。',
        'token.zeroNote': '当前根的已报告用量为 0：可能尚未收到任何 usage 结算；若同时存在缺失样本，真实消耗可能高于 0。',
        'token.disclaimerTitle': '口径、范围与限制',
        'token.disclaimerReported': '这里只显示已报告的 Token 用量：来自宿主会话事件，各桶互斥，reasoning 属于 output 不重复相加；报告的合计优先于已知分桶之和。不是账单，不代表实际计费金额。',
        'token.disclaimerNonBill': '非账单：cost 始终为 null，不显示货币金额，也不按相对单价推算真实费用。',
        'token.disclaimerInFlight': '在途请求、并发 worker/critic，以及已准入步骤内的重试可能超过上限；守卫只在下一步的 pre-step 检查，不是单次调用的硬上限。',
        'token.disclaimerMissing': '未报告或无效样本不会记作 0 消耗：会标记为缺失/不完整；没有报告总数时合计只是已报告下界。',
        'token.disclaimerRetention': '留存有上限：最多保留 {maxRoots} 个根、每根 {maxSessions} 个会话条目，按最近触达淘汰最旧项。根被淘汰后，其用量与已消耗预算消失；若之后恢复该旧会话，会以新账本从 0 重新计数，可能绕过原预算。',
        'token.retentionLabel': '账本留存上限',
        'token.retentionValue': '{maxRoots} 个根 / 每根 {maxSessions} 个会话',
        'nav.cost': '成本调度',
        'cost.heading': '成本调度',
        'cost.badgeEnabled': '已开启',
        'cost.badgeDisabled': '已关闭',
        'cost.emptyTitle': '尚未启用成本调度',
        'cost.emptyBody': '成本调度当前关闭；关闭时保留配置但不参与调度。',
        'cost.enable': '启用成本调度',
        'cost.intro': '可选的成本调度：仅在已配置并开启时，按峰时与有效成本为执行角色从其模型别名内的候选中择优。它不读取真实账单；候选的有效单价是你自定义的“有效成本单位 / 每百万 token”，配置在每个模型别名里。',
        'cost.roleScope': '只调度执行角色：execute 模式主代理与 executor 目标使用 executor 档，helper 目标使用 helper 档；lead/review 主代理、reviewer 与 critic 不调度。候选属于所绑定的模型别名，不会跨别名挑选；helper 通常较轻量，executor 承担更重任务。',
        'cost.costExplanation': '每个模型别名内第一项为主模型，后续为备选；只有填写了有效单价且档位不低于角色最低档位的候选参与成本调度。处于峰时窗口内（按所选时区、工作日且不在跳过日期中）时，峰时计价候选的单价乘以峰时倍率；否则按基础单价；取最低有效成本，同价按别名绑定顺序及候选顺序。',
        'cost.runtimeNote': '只在新 agent 创建、或该 agent 仍由调度器管理且时段变化时切换；手工选择模型或配额守卫回退后不会抢回。修改属于模型草稿，需校验并保存或应用；关闭时保留配置但不调度。',
        'cost.settingsTitle': '调度设置',
        'cost.enabled': '启用成本调度',
        'cost.enabledOn': '已启用',
        'cost.enabledOff': '已关闭',
        'cost.enabledHint': '关闭后保留全部配置，但不会调度。',
        'cost.timezone': '时区',
        'cost.timezoneAria': '成本调度时区',
        'cost.timezoneHint': 'IANA 时区，例如 Asia/Shanghai。',
        'cost.roleTiers.executor': '执行角色最低档位',
        'cost.roleTiers.helper': '助手角色最低档位',
        'cost.roleTierHint': '低于该档位的候选不会用于此角色。',
        'cost.tier1': '1 · 轻量',
        'cost.tier2': '2 · 标准',
        'cost.tier3': '3 · 高能力',
        'cost.peakTitle': '峰时与倍率',
        'cost.peakMissing': '未配置峰时设置：所有候选都按基础单价计算，不应用峰时倍率。',
        'cost.addPeak': '添加峰时设置',
        'cost.weekdays': '峰值工作日',
        'cost.weekdaysHint': 'ISO 星期：周一=1 … 周日=7；全部不选表示无峰时。',
        'cost.weekday.1': '周一',
        'cost.weekday.2': '周二',
        'cost.weekday.3': '周三',
        'cost.weekday.4': '周四',
        'cost.weekday.5': '周五',
        'cost.weekday.6': '周六',
        'cost.weekday.7': '周日',
        'cost.windows': '峰时窗口',
        'cost.windowsHint': '左闭右开 [start, end)，start 必须早于 end；不支持跨午夜。空列表表示无峰时。',
        'cost.windowStart': '开始',
        'cost.windowEnd': '结束',
        'cost.windowAriaStart': '峰时窗口 {index} 开始时间',
        'cost.windowAriaEnd': '峰时窗口 {index} 结束时间',
        'cost.addWindow': '添加窗口',
        'cost.removeWindow': '移除此窗口',
        'cost.remove': '移除',
        'cost.multiplier': '峰时倍率',
        'cost.multiplierHint': '有限数且大于 0；仅对勾选峰时计价的候选生效。',
        'cost.skipDates': '跳过日期',
        'cost.skipDatesPlaceholder': 'YYYY-MM-DD, YYYY-MM-DD',
        'cost.skipDatesHint': '可选；用逗号分隔有效 YYYY-MM-DD 日期，这些日期不按峰时计费。',
        'cost.previewTitle': '实时预览',
        'cost.previewNow': '当前：{date}（{weekday}）{time}，时区 {timezone}',
        'cost.previewPeakActive': '当前处于峰时（倍率 ×{multiplier}）',
        'cost.previewPeakInactive': '当前不处于峰时（按基础单价）',
        'cost.peakReason.peak': '峰时窗口内',
        'cost.peakReason.no-peak': '未配置峰时设置',
        'cost.peakReason.non-peak-weekday': '当前工作日不在峰时列表',
        'cost.peakReason.skip-date': '当前日期在跳过日期中',
        'cost.peakReason.outside-window': '当前不在峰时窗口内',
        'cost.peakReason.invalid-timezone': '时区无效',
        'cost.previewDisabled': '成本调度已关闭，不调度任何角色。',
        'cost.previewRoleExecutor': '执行角色（executor）',
        'cost.previewRoleHelper': '助手角色（helper）',
        'cost.previewRoleTier': '最低档位 {tier}',
        'cost.previewChoice': '最低有效价：{alias}',
        'cost.previewEffective': '有效成本 {cost}',
        'cost.previewDetail': '档位 {tier} · 基础单价 {basePrice} · 倍率 ×{multiplier}',
        'cost.previewNoCandidate': '绑定别名中没有满足最低档位且已定价的候选，不调度。',
        'cost.previewUnavailable': '修正下方字段错误后显示预览。',
        'cost.previewDisclaimer': '预览仅基于当前表单与当前时刻，不会自动计时；有效成本单位不是真实货币，也不代表真实账单。',
        'cost.invalidBeforeSubmit': '成本调度设置存在错误，请先在“成本调度”页修正后再校验、保存或应用。',
        'cost.fixBeforeSubmit': '请先修正“成本调度”页中的错误。',
        'cost.error.object': '必须是一个对象。',
        'cost.error.unknownField': '包含不支持的字段。',
        'cost.error.boolean': '必须是布尔值。',
        'cost.error.required': '此项为必填项。',
        'cost.error.array': '必须是数组。',
        'cost.error.limit': '最多允许 32 个候选。',
        'cost.error.alias': '请选择草稿中已有的模型别名。',
        'cost.error.duplicateAlias': '同一别名不能在候选列表中重复。',
        'cost.error.tier': '档位必须是 1、2 或 3。',
        'cost.error.number': '请输入有效数字。',
        'cost.error.price': '单价必须大于或等于 0。',
        'cost.error.timezone': '请输入有效的 IANA 时区，例如 Asia/Shanghai。',
        'cost.error.weekday': '工作日必须是 1 到 7 的整数（周一=1）。',
        'cost.error.time': '时间格式必须为 HH:MM。',
        'cost.error.windowOrder': '开始时间必须早于结束时间（不支持跨午夜）。',
        'cost.error.multiplier': '倍率必须是大于 0 的有限数。',
        'cost.error.date': '跳过日期必须是有效的 YYYY-MM-DD 日期。',
        'import.error.invalidCostScheduler': '成本调度配置无效：{path}。请检查时区、峰时工作日/窗口/倍率、跳过日期与角色最低档位；候选模型与有效单价请在模型别名内配置。',
      },
      en: {
        title: 'Model Relay',
        subtitle: 'Manage model aliases, collaboration modes, and runtime status for the current DSH profile.',
        'menu.subagents.section': 'Sub-conversations',
        'menu.subagents.toggle': 'Expand {count}',
        'menu.subagents.toggleHint': 'Click to expand subagent conversations',
        'menu.subagents.back': 'Back to main conversations',
        'menu.subagents.backHint': 'Return to files and main conversations',
        'nav.overview': 'Overview', 'nav.models': 'Models & accounts', 'nav.modes': 'Modes', 'nav.guard': 'Quota guard', 'nav.cost': 'Cost routing', 'nav.diagnostics': 'Diagnostics',
        'storage.profile': 'Stored in the DSH profile', 'storage.unknown': 'Storage location not confirmed', 'storage.readOnly': 'Current storage is read-only',
        'action.refresh': 'Refresh', 'action.back': 'Back to chat', 'action.retry': 'Retry', 'action.close': 'Close', 'action.cancel': 'Cancel',
        'action.undo': 'Undo last change', 'action.discard': 'Discard changes', 'action.validate': 'Validate draft', 'action.saveDraft': 'Save draft', 'action.apply': 'Save & apply',
        'action.import': 'Import legacy JSON', 'action.export': 'Export validated JSON', 'action.addAlias': 'Add alias', 'action.addMode': 'New mode',
        'action.manageModels': 'Manage models', 'action.openDiagnostics': 'View diagnostics', 'action.editBindings': 'Edit bindings', 'action.manageProviders': 'Manage APIs, keys & accounts',
        'action.test': 'Test connection', 'action.confirmTest': 'Confirm test', 'action.submitAuth': 'Submit authorization', 'action.openAuth': 'Open provider authorization page ↗',
        'action.login': 'Sign in to {name}', 'action.cancelLogin': 'Cancel sign-in', 'action.refreshStatus': 'Refresh status', 'action.copyAlias': 'Copy from current alias', 'action.createMode': 'Create mode',
        'summary.dirty.title': 'Draft has unsaved changes',
        'summary.dirty.body': 'These changes exist only on this page. Validate the draft, then choose Save draft or Save & apply. An unsaved draft stays only on this page.',
        'summary.dirty.validated': 'The current draft passed validation. Save draft only stages it; after Save & apply, start a new session and choose a relay preset.',
        'summary.active.title': 'Applied and running', 'summary.active.body': 'The applied version is running. Start a new session and choose a relay preset to use it; existing sessions keep their bindings.',
        'summary.startupFailed.title': 'Saved, but failed to start', 'summary.startupFailed.body': 'The current configuration is recorded as applied, but its relay presets are not running. Check diagnostics, then validate and Save & apply again after fixing the issue. Existing sessions keep their bindings.',
        'summary.oldRunning.title': 'The previous version is still running', 'summary.oldRunning.body': 'The current draft is not applied; the previous applied version is still running. Validate and Save & apply, then start a new session and choose a relay preset; existing sessions keep their bindings.',
        'summary.draftRunning.title': 'The draft version is running, but not recorded as applied', 'summary.draftRunning.body': 'Check diagnostics and validate and Save & apply again to record this version; existing sessions keep their bindings.',
        'summary.pending.title': 'Current configuration is not applied', 'summary.pending.body': 'After Save & apply, start a new session and choose a relay preset; existing sessions keep their bindings.',
        'summary.readOnly': 'The current DSH profile storage is not writable. You can inspect configuration and diagnostics, but cannot save, apply, or undo.',
        'runtime.foreign': 'An external relay registration was detected. Existing external presets are preserved and this plugin will not take over automatically; you can still edit and save drafts. Wait for current tasks to finish, then disable the old plugin yourself before returning here to validate and Save & apply.',
        'summary.stat.providers': 'Registered bound providers', 'summary.stat.models': 'Model aliases', 'summary.stat.modes': 'Collaboration modes',
        'status.dirty': 'Draft unsaved', 'status.validated': 'Draft validated', 'status.applied': 'Applied and running', 'status.startupFailed': 'Saved but failed to start', 'status.oldRunning': 'Previous version running', 'status.draftRunning': 'Draft version running', 'status.foreign': 'External registration preserved', 'status.savedPending': 'Draft saved, not applied', 'status.readOnly': 'Read-only',
        'tabs.aliases': 'Model aliases', 'tabs.providers': 'Providers & accounts', 'heading.chooseModel': 'Choose a model',
        'section.flow': 'Role assignments', 'section.aliases': 'Model aliases', 'section.migration': 'Import and export',
        'overview.modeAria': 'Choose a collaboration mode', 'overview.noModes': 'There is no collaboration mode to preview.', 'overview.noModels': 'There are no model aliases yet.', 'overview.unregistered': '{count} bound provider(s) are not registered. You do not need to validate the default example first: open model management, choose a registered provider and available model, or finish native setup in Providers & accounts, then validate the draft.', 'overview.configureModels': 'Configure models',
        'migration.importTitle': 'Import a legacy relay.json', 'migration.importDesc': 'Previewed as a draft only; it is never saved, tested, or applied automatically. Credential fields are rejected.',
        'migration.exportTitle': 'Export a validated draft', 'migration.exportDesc': 'Only the current validated and unchanged draft is exported. API keys, account grants, and provider status are excluded.',
        'import.previewTitle': 'Imported as a draft preview', 'import.previewText': 'The draft from {name} is neither saved nor applied: {models} model aliases and {modes} modes. Validate the draft first.',
        'import.fileAria': 'Choose a legacy relay.json file', 'import.reading': 'Reading the selected file…',
        'export.needValidate': 'Validate the current draft before exporting it.', 'export.stale': 'The draft or revision changed. Validate again before exporting.', 'export.done': 'Downloaded JSON for the validated draft.', 'export.failed': 'Could not create the download. Check whether the browser allows local file downloads.',
        'primary.lead': 'Read-only planner', 'primary.execute': 'Primary executor', 'primary.review': 'Read-only reviewer',
        'slot.executor': 'Executor', 'slot.helper': 'Helper', 'slot.reviewer': 'Reviewer',
        'primaryBadge': 'Primary agent', 'flow.off': 'Disabled', 'flow.optional': 'Optional role', 'flow.aliasLabel': '{title} model alias',
        'flow.reviewOnly': 'Read-only review cannot delegate, write, or run commands.', 'flow.direct': 'The primary agent completes work directly in this mode.', 'flow.adapterDefault': 'Adapter default',
        'effort.off': 'Off', 'effort.none': 'None', 'effort.minimal': 'Minimal', 'effort.low': 'Low', 'effort.medium': 'Medium', 'effort.high': 'High', 'effort.xhigh': 'Extra high', 'effort.max': 'Max',
        'route.empty': 'No record yet',
        'mode.role.lead': 'The lead is read-only and requires an executor. It can delegate only to configured roles.',
        'mode.role.execute': 'The primary agent can execute work within the current sandbox, approval, and quota policies.',
        'mode.role.review': 'Read and search only; all execution and delegation tools are disabled.',
        'mode.nameLabel': 'Preset name', 'mode.extra': 'Additional instructions', 'mode.currentInstruction': 'Instructions for this mode', 'mode.allInstruction': 'Instructions for all modes', 'mode.instructionHint': 'Additional instructions never relax tool permissions. Do not enter keys or tokens.',
        'mode.roleLabel': 'Primary agent permissions · fixed after creation', 'mode.note': 'Validate the draft after changing role bindings. Independent review stays read-only. After Save & apply, new sessions use the new bindings while existing sessions keep their earlier preset version.',
        'add.aliasLabel': 'New alias', 'add.aliasPlaceholder': 'Start with a letter; use letters, numbers, underscores, or hyphens', 'add.modeLabel': 'Mode ID', 'add.modePlaceholder': 'Lowercase letters or digits, joined by single hyphens', 'add.reserved': 'This name is reserved.', 'add.exists': 'That name already exists.', 'add.invalid': 'That name has an invalid format. Follow the hint in the field.',
        'aliases.usedByModes': 'Modes using this alias', 'aliases.notBound': 'Not bound yet. Choose a role in Modes.', 'aliases.needProvider': 'Cannot find a model or need a new endpoint?', 'aliases.empty': 'There are no model aliases. Add one or import a legacy JSON draft.',
        'field.provider': 'Provider', 'field.modelId': 'Model ID', 'field.effort': 'Reasoning effort', 'field.catalog': 'Choose from provider catalog', 'field.currentMode': 'Current mode', 'field.allModes': 'All modes',
        'provider.registered': 'Registered', 'provider.unregistered': 'Not registered', 'provider.configError': 'Configuration error',
        'provider.effortUnconfirmed': 'not confirmed',
        'model.catalogPlaceholder': 'Choose a model to fill the ID', 'model.confirmTitle': 'Send one model request?', 'model.confirmBody': 'Sends only “Reply OK.” with at most 32 tokens. This consumes quota and sends no conversation content.', 'model.testBadge': 'Connected · {ms} ms', 'model.testSuccess': 'The model for {name} responded in {ms} ms.', 'model.testDisabled': 'A model ID and a registered provider are required.', 'model.providerUnregistered': 'This provider is not registered, so its model catalog and connection test are unavailable. Choose a registered provider, or open Providers & accounts below to finish native DSH setup; validate the draft after editing.',
        'accounts.heading': 'Accounts & providers', 'accounts.statusLabel': 'View connection status',
        'accounts.note': 'The native DSH settings below affect every session sharing this provider. To add a custom model API, choose its protocol and fill in Base URL, model ID, and key. DSH stores credentials. Refresh status when done, then bind an alias.',
        'accounts.loginDeepSeek': 'Sign in to DeepSeek account', 'accounts.loginHelp': 'Refresh status after signing in. DSH manages account routing and does not support a custom endpoint for it.', 'accounts.loginUnavailable': 'This DSH has no account sign-in entry available.', 'accounts.noSignIn': 'This DSH does not provide account sign-in here. Use the native settings below.', 'accounts.none': 'No provider status is available.', 'native.missing': 'Model settings are not loaded in this DSH, so providers cannot be edited here.',
        'oauth.notAvailable': 'This provider does not offer account sign-in. Use the native settings below for available API options.', 'oauth.override': 'This route prefers its API key. Account authorization will not override the existing key.', 'oauth.waiting': 'Waiting for authorization', 'oauth.progressAria': 'Waiting for authorization', 'oauth.open': 'Open provider authorization page ↗', 'oauth.submit': 'Submit authorization', 'oauth.saved': 'Authorization saved. Check provider registration and key override status.', 'oauth.cancelled': 'Sign-in cancelled.', 'oauth.incomplete': 'Authorization did not complete. Please sign in again.',
        'diag.currentSession': 'Current session', 'diag.localBadge': 'Read locally', 'diag.noSession': 'There is no active session to read. Open a session and refresh.', 'diag.noPreset': 'No preset selected', 'diag.retained': 'Earlier version retained', 'diag.matches': 'Request matches saved configuration', 'diag.differs': 'Request differs from saved configuration',
        'diag.savedPrimary': 'Saved draft primary model', 'diag.expected': 'Bound session target', 'diag.actual': 'Current selection', 'diag.header': 'Latest request header', 'diag.headerNote': 'The header reflects the most recently prepared call. Manual selection, independent quota guards, and older sessions can change the effective route.',
        'diag.viewDetails': 'View runtime details', 'diag.noDetails': 'No runtime details are available.',
        'diag.application': 'Application and registration status', 'diag.storage': 'Configuration storage', 'diag.storageProfile': 'Current DSH profile (independent storage)', 'diag.storageUnknown': 'Not confirmed (backend update required)', 'diag.runtime': 'Running version', 'diag.runtime.applied': 'Applied version is running', 'diag.runtime.draft': 'Draft version is running (not recorded as applied)', 'diag.runtime.oldApplied': 'The previous applied version is still running; the current draft is not applied', 'diag.runtime.none': 'No relay presets are currently running', 'diag.runtime.startupFailed': 'Saved but failed to start; the applied version is not running', 'diag.noPresets': 'No relay presets are registered. After Save & apply, new sessions can choose collaboration modes.', 'diag.cleanupNote': 'Applying registers only relay presets managed by this plugin. Disabling or uninstalling releases only this plugin’s own runtime registrations; drafts, the applied configuration, and history in the current profile remain, and re-enabling in the same profile restores the last applied version.', 'diag.boundProviders': 'Bound providers',
        'save.needDirty': 'There are no draft changes to save.', 'save.readOnly': 'The current DSH profile storage is not writable.', 'apply.needValidate': 'Validate the current draft before saving and applying.', 'apply.readOnly': 'The current DSH profile storage is not writable.', 'apply.noChanges': 'The current configuration is applied; there are no changes to apply.', 'undo.none': 'There is no history to undo.', 'undo.readOnly': 'The current DSH profile storage is not writable.',
        'footer.persistNote': 'Save draft writes only to the current profile and leaves active routing unchanged. Save & apply never tests models or starts authorization automatically.', 'footer.applyHint': 'Save & apply updates the relay presets managed by this plugin and makes them available to new sessions.',
        'busy.read': 'Reading configuration', 'busy.validate': 'Validating configuration, model catalog, and reasoning effort', 'busy.saveDraft': 'Saving draft', 'busy.apply': 'Saving and applying', 'busy.undo': 'Undoing and applying again', 'busy.test': 'Testing connection', 'busy.import': 'Reading the selected file',
        'msg.validationPassed': 'Validation passed. You can now export the validated draft, or confirm Save & apply.', 'msg.validationFailed': 'Validation found {count} issue(s):', 'msg.draftSaved': 'Draft saved to the current profile; it is not applied yet. New sessions will not use an unapplied draft.', 'msg.appliedWithNewSession': 'Saved and applied. Takes effect in new sessions: start a new session and choose a relay preset; existing sessions keep their bindings.', 'msg.undoneWithNewSession': 'Undid and applied the previous version. Start a new session and choose a relay preset; existing sessions keep their bindings.', 'msg.savedNotApplied': 'Configuration saved, but not applied yet. Check runtime diagnostics.', 'msg.draftSavedApplied': 'Draft saved; the applied version is currently running.', 'msg.startupFailed': 'Configuration saved, but its relay presets failed to start or are not running. Check diagnostics, fix the issue, then validate and Save & apply again.',
        'msg.externalChanged': 'Another page or operation changed the configuration. Save your draft first, or discard changes and refresh.', 'msg.sessionChanged': 'The active session changed; your unsaved draft is still here. Save or discard it, then refresh for the latest diagnostics.', 'msg.imported': 'Loaded as a draft preview; not saved or applied yet. Validate the draft.', 'msg.discarded': 'Discarded the unsaved changes.',
        'confirm.apply.title': 'Save and apply the current configuration?', 'confirm.apply.body': 'This saves the draft and updates the relay presets managed by this plugin. Running sessions keep their bindings; start a new session and choose a relay preset. It sends no test requests.', 'confirm.apply.button': 'Confirm save & apply',
        'confirm.undo.title': 'Undo the most recent configuration change?', 'confirm.undo.body': 'This restores the previous version and tries to apply it again. It affects only this plugin’s configuration and registrations; existing sessions keep their bindings.', 'confirm.undo.button': 'Confirm undo',
        'confirm.discard.title': 'Discard unsaved changes?', 'confirm.discard.body': 'The draft will return to the configuration saved in the current profile.', 'confirm.discard.button': 'Discard changes',
        'confirm.refresh.title': 'Refresh and discard unsaved changes?', 'confirm.refresh.body': 'This rereads the current profile and discards the draft on this page.', 'confirm.refresh.button': 'Refresh and discard',
        'confirm.exit.title': 'Leave and discard unsaved changes?', 'confirm.exit.body': 'Save the draft to keep these changes. Returning to chat discards the current draft.', 'confirm.exit.button': 'Leave and discard',
        'confirm.import.title': 'Importing replaces the current draft. Continue?', 'confirm.import.body': 'The selected legacy JSON becomes a new draft preview only; it is not saved, tested, or applied automatically.', 'confirm.import.button': 'Choose file',
        'error.connect': 'Cannot connect to the model relay center. Check the current DSH page and plugin status.', 'error.unknown': 'The operation failed. Please try again.', 'error.loadTitle': 'Cannot read configuration', 'error.loadBody': 'Check the plugin status and page permissions, then retry.', 'error.importRead': 'The selected file could not be read.',
        'flow.candidateCount': '{count} candidates',
        'flow.candidateSummary': 'Candidate {index}: {model} · {provider} · {effort}',
        'flow.candidatesInAlias': 'Candidates are configured under Models & accounts → Model aliases; a mode role binds one alias and never picks backups across aliases.',
        'candidate.label': 'Candidate {index}',
        'candidate.primaryBadge': 'Primary model',
        'candidate.backupBadge': 'Backup',
        'candidate.countBadge': '{count} candidates',
        'candidate.help': 'The first candidate is the primary; backups fall back in order, up to 3 candidates. Tier and effective price live under “Time-of-day cost settings (optional)” in each candidate and matter only when cost routing is enabled.',
        'candidate.add': 'Add candidate',
        'candidate.addLimit': 'Each model alias allows at most 3 candidates.',
        'candidate.addHint': 'A new backup keeps the primary’s provider; its model ID is empty and focused. Choose or enter a different model (the catalog is available), using the adapter default effort.',
        'candidate.remove': 'Remove',
        'candidate.keepOne': 'Keep at least one candidate per alias.',
        'candidate.moveUp': 'Move up',
        'candidate.moveDown': 'Move down',
        'candidate.testName': '{alias} · candidate {index}',
        'candidate.providerAria': 'Provider for candidate {index}',
        'candidate.modelAria': 'Model ID for candidate {index}',
        'candidate.effortAria': 'Reasoning effort for candidate {index}',
        'candidate.catalogAria': 'Choose a catalog model for candidate {index}',
        'candidate.tier': 'Tier',
        'candidate.tierAria': 'Tier for candidate {index}',
        'candidate.tier1': '1 · Light',
        'candidate.tier2': '2 · Standard',
        'candidate.tier3': '3 · High capability',
        'candidate.price': 'Effective price (cost units / million tokens)',
        'candidate.priceAria': 'Effective price for candidate {index}',
        'candidate.pricePlaceholder': 'Empty = unpriced, excluded from cost routing',
        'candidate.priceHint': 'Optional finite non-negative number; unpriced candidates can still serve as explicit backups or fallback, but are excluded from cost routing.',
        'candidate.peakAware': 'Peak-aware pricing',
        'candidate.peakAwareAria': 'Peak-aware pricing for candidate {index}',
        'candidate.peakAwareOn': 'Yes',
        'candidate.peakAwareOff': 'Off',
        'candidate.peakAwareHint': 'Only inside an enabled peak window, effective cost = price × peak multiplier; has no effect when unpriced.',
        'candidate.priceOverview': 'Current pricing summary:',
        'candidate.unpriced': 'Unpriced — excluded from cost routing',
        'candidate.pricedSummary': 'Effective price {price} (cost units / million tokens)',
        'candidate.pricedSummaryPeak': 'Effective price {price} · peak-aware',
        'candidate.error.tier': 'Tier must be 1, 2, or 3.',
        'candidate.error.price': 'Price must be a finite non-negative number, or empty to exclude from cost routing.',
        'candidate.error.effort': 'Invalid reasoning effort.',
        'candidate.error.provider': 'Invalid or missing provider.',
        'candidate.error.model': 'Invalid or missing model ID.',
        'candidate.error.peakAware': 'Peak-aware must be true or false.',
        'candidate.error.empty': 'The candidate list cannot be empty; keep at least one candidate.',
        'candidate.error.limit': 'Each model alias allows at most {max} candidates.',
        'candidate.error.duplicate': 'Candidates in one alias cannot repeat the same provider, model ID, and reasoning effort.',
        'candidate.error.general': 'Invalid candidate configuration.',
        'candidate.invalidBeforeSubmit': 'Candidate models have invalid settings. Fix them under Models & accounts → Model aliases before validating, saving, or applying.',
        'candidate.fixBeforeSubmit': 'Fix the candidate model errors in Model aliases first.',
        'cost.candidatesMoved': 'Candidate models, tiers, effective prices, and peak-aware pricing live inside each model alias: edit them under Models & accounts → Model aliases. This page only configures scheduling and role minimum tiers.',
        'cost.previewNote': 'The preview aggregates the scheduled aliases bound by modes and shows the lowest effective cost among eligible, priced candidates; an actual new agent chooses within the alias bound to its role only, in candidate order.',
        'cost.previewCandidate': 'Candidate {index} of that alias',
        'cost.previewNoBound': 'No mode binds this role to a model alias; not scheduled.',
        'cost.previewBoundAliases': 'Bound aliases: {aliases}',
        'import.error.invalidCandidate': 'Invalid candidate model configuration: {path}. Each model alias contains 1–3 candidates; tier must be 1, 2, or 3 (default 3), price must be finite and non-negative (omitted means excluded from cost routing), and peak-aware must be a boolean; provider/model/effort routes cannot repeat inside one alias.',
        'import.error.modeBackupsRemoved': 'Legacy mode backup fields were removed: {path}. Delete the *Backups field from the mode and configure candidate models inside the corresponding model alias instead.',
        'import.error.costCandidatesMoved': 'Legacy global costScheduler candidates were removed: {path}. Delete this field and configure tier, effective price, and peak-aware pricing inside each model alias instead.',
        'steps.aria': 'Apply steps',
        'steps.one': '1 Validate draft',
        'steps.two': '2 Save & apply',
        'steps.three': '3 Pick the relay preset in a new session',
        'candidate.labelPrimary': 'Primary model',
        'candidate.labelBackup': 'Backup {number}',
        'candidate.addBackup': 'Add backup',
        'candidate.addBackupTitle': 'Add a backup candidate, then choose or enter a different model',
        'candidate.makePrimary': 'Make primary',
        'candidate.makePrimaryTitle': 'Move to first position and use as primary',
        'candidate.moveUpHint': 'Move one position earlier',
        'candidate.moveDownHint': 'Move one position later',
        'candidate.costDetails': 'Time-of-day cost settings (optional)',
        'candidate.costDetailsHint': 'Leaving price empty still works for backups and fallback; only cost routing needs a price.',
        'candidate.costSummary.none': 'Not set',
        'candidate.costSummary.price': 'Price {price}',
        'candidate.costSummary.unpriced': 'Unpriced',
        'candidate.costSummary.tier': 'Tier {tier}',
        'candidate.costSummary.peak': 'Peak multiplier',
        'flow.editCandidates': 'Edit candidates',
        'flow.editCandidatesTitle': 'Edit candidates for {alias} on the Model aliases page',
        'cost.valueTitle': 'Use cheaper capacity for the right executor',
        'cost.valueBody': 'Optional: automatically pick a better-value model from candidates inside each role’s bound alias based on time window and effective cost. It does not read actual billing.',
        'cost.emptyStep1': 'Under Models & accounts → Model aliases, set a tier and effective price on candidates (empty price is excluded).',
        'cost.emptyStep2': 'Enable it, then adjust peak weekdays, windows, multiplier, and role minimum tiers as needed.',
        'cost.emptyStep3': 'Validate, save and apply; changes take effect in new sessions.',
        'cost.editCandidates': 'Edit {alias} candidates',
        'cost.editCandidatesTitle': 'Edit candidate models, tiers, and prices on the Model aliases page',
        'legacy.title': 'Older collaboration plugin is still enabled',
        'legacy.body': 'Legacy collaboration presets are still active and may run alongside the new version as two sets of windows or quota guards. After confirming the new relay presets work, you can disable the old dsh-ai-collab on the DSH plugins page; this page does not disable it or change legacy configuration.',
        'legacy.presetsLabel': 'Legacy presets still active',
        'legacy.more': '{count} more not shown',
        'diag.telemetry.title': 'Runtime observations',
        'diag.telemetry.inMemory': 'In-memory',
        'diag.telemetry.routerTitle': 'Observed routing decisions',
        'diag.telemetry.recentLimit': 'Latest {count}',
        'diag.telemetry.evaluated': 'Evaluated',
        'diag.telemetry.changed': 'Changed',
        'diag.telemetry.kept': 'Kept',
        'diag.telemetry.unresolvedCount': 'Unresolved workers',
        'diag.telemetry.unresolved': 'This worker could not be identified as an executor or helper, or shares the primary route, so cost routing did not take it over.',
        'diag.telemetry.noRecent': 'No routing decisions recorded yet.',
        'diag.telemetry.metaRole': 'Role: {role}',
        'diag.telemetry.metaPreset': 'Preset: {preset}',
        'diag.telemetry.metaAlias': 'Alias: {alias}',
        'diag.telemetry.from': 'From',
        'diag.telemetry.to': 'To',
        'diag.telemetry.guardTitle': 'Subagent budget statistics',
        'diag.telemetry.guardLimit': 'Up to {steps} steps per subagent',
        'diag.telemetry.trackedChildren': 'Tracked children',
        'diag.telemetry.pending': 'Pending delegations',
        'diag.telemetry.budgetDenied': 'Budget denied',
        'diag.telemetry.concurrencyDenied': 'Concurrency denied',
        'diag.telemetry.duplicateDenied': 'Duplicate denied',
        'diag.telemetry.disclaimer': 'In-memory statistics only; cleared on reload or re-apply. They are not a bill and do not read actual spending.',
        'import.error.tooLarge': 'The file exceeds the {max} KB import limit.', 'import.error.invalidJson': 'The file is not valid JSON.', 'import.error.invalidShape': 'The file is not a recognizable relay configuration draft.', 'import.error.invalidVersion': 'Only legacy relay.json files with version 1 are supported.', 'import.error.invalidType': 'A setting has the wrong type: {path}.', 'import.error.missingKey': 'A required setting is missing: {path}.', 'import.error.missingModels': 'Configuration needs at least one model alias.', 'import.error.missingModes': 'Configuration needs at least one collaboration mode.', 'import.error.limitExceeded': 'Content exceeds the allowed limit (at most {max}).', 'import.error.invalidAlias': 'Invalid model alias name: {path}.', 'import.error.invalidModeId': 'Invalid or reserved mode ID: {path}.', 'import.error.invalidValue': 'Invalid configuration value: {path}.', 'import.error.danglingReference': 'A binding points to an unknown model alias: {path}.', 'import.error.missingExecutor': 'A mode with the lead role requires an executor.', 'import.error.reviewDelegation': 'Read-only review modes cannot configure delegation targets.', 'import.error.credentials': 'The file contains a credential or credential-like field and was rejected. Manage keys and account authorization in DSH model settings.', 'import.error.unknownKey': 'Unsupported field: {field}.', 'import.error.unverified': 'Only the current validated and unchanged draft can be exported. Validate it again.',
        'action.saveGuard': 'Save guard settings',
        'action.reloadGuard': 'Reload saved settings',
        'action.discardGuard': 'Discard guard edits',
        'action.saveBudget': 'Save token budget',
        'action.reloadBudget': 'Load latest budget',
        'action.discardBudget': 'Discard budget edits',
        'busy.guardSave': 'Saving quota guard settings',
        'busy.budgetSave': 'Saving token budget',
        'guard.heading': 'Magpie Codex quota guard',
        'guard.optionalBadge': 'Optional',
        'guard.intro': 'Optional Magpie Codex quota guard, enabled by default with a 5% remaining threshold for both windows. It only reads the local quota snapshot (read-only), never reads credentials or modifies Magpie. Automatic restoration is off by default; when enabled, it is only attempted before a safe next step and is never guaranteed.',
        'guard.scope': 'It applies only to relay presets managed by this plugin, and only when the current provider is listed in guardedProviders and the model ID starts with codex/ (for example magpie-responses or magpie). The guard follows candidate order inside the bound model alias (primary → backups); protected Magpie Codex roles without extra candidates still use the default deepseek-account / deepseek-flash / high fallback.',
        'guard.immediate': 'Saving guard settings takes effect immediately. It does not require Save draft or Save & apply, and it never changes the model draft.',
        'guard.afterFallback': 'By default you must switch back to GPT manually or start a new session; a new session is still checked by the guard. Automatic restoration is off by default and, when on, is only attempted before a safe next step under the conditions below. It is never guaranteed; you can still switch back manually.',
        'guard.edges': 'Fallback triggers when all Codex accounts are held. Empty or unrecognized quota data, or a missing or invalid file, does not trigger threshold fallback; explicit QUOTA or ACCOUNT_QUOTA errors can still force it. Following alias candidate order applies only while the guard is enabled; turning it off neither switches automatically nor triggers automatic restoration.',
        'guard.reason.no-usable-codex-account': 'No usable, non-held Codex account',
        'guard.settingsTitle': 'Guard settings',
        'guard.formBadge': 'Separate from model config drafts',
        'guard.saveHint': 'This form edits only quota guard settings. Save draft and Save & apply still apply only to the model configuration draft.',
        'guard.enabled': 'Enable the quota guard',
        'guard.enabledOn': 'Enabled',
        'guard.enabledOff': 'Off',
        'guard.enabledHint': 'When off, quota is not checked and no automatic fallback occurs. Saving takes effect immediately.',
        'guard.reserve5h': '5-hour window · remaining threshold %',
        'guard.reserve7d': '7-day window · remaining threshold %',
        'guard.reserveHint': 'Integer 0–100, default 5. Fallback triggers when the best account’s remaining percentage in the window is at or below this threshold; 0 and 100 are valid.',
        'guard.pathLabel': 'Magpie quota file path',
        'guard.pathHint': 'Default ~/.config/magpie/quotas.json; ~ means your home directory, and custom paths are supported. The guard only reads the Magpie quotas.json quota snapshot as read-only — it does not read credentials or modify Magpie. A missing or invalid path/file shows a warning and never triggers automatic fallback. Only local filesystem paths are accepted (UNC, device, and namespace paths are rejected).',
        'guard.pathPlaceholder': '~/.config/magpie/quotas.json',
        'guard.error.integer': 'Enter an integer from 0 to 100.',
        'guard.error.range': 'Enter an integer between 0 and 100.',
        'guard.error.required': 'Enter the Magpie quota file path.',
        'guard.error.control': 'The path cannot contain line breaks or control characters.',
        'guard.error.unsafe': 'Only local filesystem paths are supported; UNC, device, and namespace paths are not allowed.',
        'guard.error.limit': 'The path is too long. Shorten it and try again.',
        'guard.error.invalid': 'The guard settings are invalid. Fix the form before saving.',
        'guard.unsaved': 'Guard settings have unsaved edits',
        'guard.savedState': 'Guard settings saved',
        'guard.saveDisabled.invalid': 'Fix the errors in the form first.',
        'guard.saveDisabled.unchanged': 'There are no guard changes to save.',
        'guard.saveDisabled.readOnly': 'Guard settings cannot be saved right now.',
        'guard.saveDisabled.conflict': 'Guard settings changed elsewhere. Reload the saved settings first.',
        'guard.conflictTitle': 'Guard settings changed elsewhere',
        'guard.conflictBody': 'Your unsaved edits here are based on an older version. They are kept, but saving is disabled so they cannot overwrite the external update. Reload the saved settings or refresh the page before editing again.',
        'guard.statusTitle': 'Current Magpie status',
        'guard.status.ok': 'Healthy',
        'guard.status.disabled': 'Disabled',
        'guard.status.missing': 'Quota file not found',
        'guard.status.invalid': 'Quota file invalid',
        'guard.status.unreadable': 'Quota file unreadable',
        'guard.status.storage-unavailable': 'Guard storage unavailable',
        'guard.status.unavailable': 'No guard data',
        'guard.disabledNote': 'The quota guard is disabled and will not trigger a fallback.',
        'guard.unavailableTitle': 'Cannot read the Magpie quota snapshot',
        'guard.unavailableNote': 'When the snapshot is unavailable, no threshold-based fallback occurs. Missing data is never treated as 0% or a default threshold to fabricate a trigger. Explicit QUOTA or ACCOUNT_QUOTA errors can still force a fallback.',
        'guard.storageUnavailableNote': 'Quota guard storage is currently unavailable. Settings cannot be saved, and no automatic fallback occurs.',
        'guard.unavailableBackend': 'The current backend did not return quotaGuard data, so guard settings cannot be shown or saved. Confirm the backend is updated, then refresh.',
        'guard.issueTitle': 'Notice',
        'guard.ruleTitle': 'Current rule',
        'guard.ruleClear': 'Not triggered',
        'guard.ruleTrigger': 'Fallback will trigger',
        'guard.ruleDisabled': 'Disabled — not triggered',
        'guard.ruleUnavailable': 'Data unavailable — no threshold fallback',
        'guard.ruleUnknown': 'No pressure data yet; trigger state unknown',
        'guard.ruleReason': 'Reason: {reason}',
        'guard.accounts': 'Usable accounts',
        'guard.accountsValue': '{count}',
        'guard.unknown': '—',
        'guard.best5h': 'Best 5-hour remaining',
        'guard.best7d': 'Best 7-day remaining',
        'guard.percentValue': '{value}%',
        'guard.heldNote': 'Held accounts are already excluded by Magpie and are not counted in usable accounts or best remaining percentages.',
        'guard.currentPath': 'Active path',
        'guard.fallbackTitle': 'Default fallback (when the alias has no extra candidates)',
        'guard.scopeTitle': 'Scope',
        'guard.guardedProviders': 'Providers covered by the guard',
        'guard.noGuardedProviders': 'The backend did not provide guardedProviders.',
        'guard.lastSwitchTitle': 'Most recent fallback switch',
        'guard.lastSwitchNone': 'No fallback switch has occurred yet.',
        'guard.lastSwitchAt': 'Time',
        'guard.lastSwitchRoute': 'Switch',
        'guard.lastSwitchReason': 'Reason',
        'guard.lastSwitchMode': 'Mode',
        'guard.lastSwitchForced': 'QUOTA forced',
        'guard.lastSwitchAuto': 'Automatic',
        'guard.lastSwitchNote': 'This shows only the most recent fallback switch recorded by the backend; this page never simulates model calls, and restoration records are shown separately.',
        'guard.autoRestore': 'Restore the original model after quota recovery',
        'guard.autoRestoreOn': 'On',
        'guard.autoRestoreOff': 'Off (default)',
        'guard.autoRestoreHint': 'Only if this guard itself downgraded the session and it still uses that fallback, and the same eligible account’s 5-hour and 7-day remaining quota are both above their reserve thresholds across 2 fresh updates stable for at least 60 seconds, may it try to restore the original model before the next safe step. Restoration is not guaranteed. A manual switch, policy change, reload, or restart cancels pending restoration.',
        'guard.autoRestoreState': 'Automatic restoration setting',
        'guard.pendingRestores': 'Downgraded sessions pending restoration',
        'guard.lastRestoreTitle': 'Most recent automatic restoration',
        'guard.lastRestoreNone': 'No automatic restoration has occurred yet.',
        'guard.lastRestoreAt': 'Time',
        'guard.lastRestoreRoute': 'Restore',
        'guard.lastRestoreReason': 'Reason',
        'guard.lastRestoreReasonValue': 'Quota recovered (before next step)',
        'guard.lastRestoreNote': 'Shows only the most recent successful restoration. It is not an immediate switch and is not guaranteed.',
        'guard.reason.5h-reserve': '5-hour remaining reached or fell below the reserve threshold',
        'guard.reason.7d-reserve': '7-day remaining reached or fell below the reserve threshold',
        'guard.reason.ok': 'Within reserve thresholds',

        'guard.reason.quota-error': 'Forced fallback after a quota error',
        'msg.guardSaved': 'Quota guard settings saved and now in effect; the model draft is unchanged.',
        'msg.guardSavedWarn': 'Quota guard settings saved, but the backend returned a warning. Check the current status.',
        'msg.guardDiscarded': 'Discarded unsaved guard edits.',
        'error.guardSave': 'Could not save quota guard settings.',
        'msg.budgetSaved': 'Token budget saved and now in effect; the model draft and quota guard edits are unchanged.',
        'msg.budgetSavedWarn': 'Token budget saved, but the backend returned a warning. Check the current status.',
        'msg.budgetDiscarded': 'Discarded unsaved token budget edits.',
        'error.budgetSave': 'Could not save the token budget.',
        'confirm.guardRefresh.title': 'Refresh and discard unsaved guard edits?',
        'confirm.guardRefresh.body': 'This rereads the current status and resets unsaved edits on the guard page. The model configuration draft is unchanged.',
        'confirm.guardRefresh.button': 'Refresh and discard',
        'confirm.refreshBoth.title': 'Refresh and discard unsaved changes?',
        'confirm.refreshBoth.body': 'This rereads the current status and discards both the model configuration draft and unsaved guard edits.',
        'confirm.refreshBoth.button': 'Refresh and discard',
        'confirm.guardExit.title': 'Leave and discard unsaved guard edits?',
        'confirm.guardExit.body': 'Unsaved guard settings return to their currently saved values. The model configuration draft is unchanged.',
        'confirm.guardExit.button': 'Leave and discard',
        'confirm.exitBoth.title': 'Leave and discard unsaved changes?',
        'confirm.exitBoth.body': 'Returning to chat discards the current model configuration draft and unsaved guard edits.',
        'confirm.exitBoth.button': 'Leave and discard',
        'confirm.budgetRefresh.title': 'Refresh and discard unsaved token budget edits?',
        'confirm.budgetRefresh.body': 'This re-reads the current state and resets unsaved token budget edits. The model configuration draft and quota guard edits are left unchanged.',
        'confirm.budgetRefresh.button': 'Refresh and discard',
        'confirm.budgetExit.title': 'Leave and discard unsaved token budget edits?',
        'confirm.budgetExit.body': 'The unsaved token budget returns to its currently saved value. The model configuration draft and quota guard edits are left unchanged.',
        'confirm.budgetExit.button': 'Leave and discard',
        'confirm.refreshAll.title': 'Refresh and discard all unsaved changes?',
        'confirm.refreshAll.body': 'This re-reads the current state and discards all unsaved model configuration draft, quota guard edits, and token budget edits.',
        'confirm.refreshAll.button': 'Refresh and discard',
        'confirm.exitAll.title': 'Leave and discard all unsaved changes?',
        'confirm.exitAll.body': 'Returning to chat discards the current model configuration draft, unsaved quota guard edits, and token budget edits.',
        'confirm.exitAll.button': 'Leave and discard',
        'token.heading': 'Session token budget and usage',
        'token.badgeIndependent': 'Separate from model and guard drafts',
        'token.badgeReported': 'Reported usage only',
        'token.badgeNotBill': 'Not a bill',
        'token.scope.managed': 'Managed root session',
        'token.scope.unmanaged': 'Unmanaged session',
        'token.scope.none': 'No current session',
        'token.unavailableBackend': 'The current backend did not return usage ledger data, so usage cannot be shown and the token budget cannot be edited. Confirm the backend is updated, then refresh.',
        'token.noneTitle': 'No current session selected, so no usage is shown',
        'token.noneNote': 'There is no current session selection. The token limit below can still be edited and applies to every managed root session.',
        'token.nonManagedTitle': 'This session is not managed by the plugin, so its usage is not shown',
        'token.nonManagedNote': 'The token ledger counts only relay root sessions managed by this plugin and their relay-worker / relay-critic child sessions. Unmanaged sessions are neither counted nor displayed as zero usage. The token limit below can still be edited and applies to every managed root session.',
        'token.budgetTitle': 'Token budget',
        'token.formBadge': 'Independent draft · never auto-saved',
        'token.unsaved': 'Budget unsaved',
        'token.savedState': 'Budget saved',
        'token.saveHint': 'This form edits only the token limit. Saving takes effect immediately and does not affect the model draft or quota guard settings.',
        'token.maxLabel': 'Token limit per managed root session (tokens)',
        'token.maxHint': 'Nonnegative safe integer; 0 disables blocking and only observes (default). At or above the limit, the next agent step is blocked before its model request.',
        'token.maxPlaceholder': '0',
        'token.error.required': 'Enter a token limit (0 disables blocking).',
        'token.error.integer': 'Enter a nonnegative whole number of tokens; decimals, signs, scientific notation, and letters are not allowed.',
        'token.error.range': 'The value exceeds the safe integer range (maximum 9007199254740991).',
        'token.error.invalid': 'The token budget input is invalid. Fix it before saving.',
        'token.saveDisabled.readOnly': 'The token ledger is currently read-only (storage unavailable or a write failed), so the budget cannot be saved.',
        'token.saveDisabled.conflict': 'The token budget changed elsewhere. Load the latest budget before editing again.',
        'token.saveDisabled.invalid': 'Fix the invalid budget input before saving.',
        'token.saveDisabled.unchanged': 'There are no token budget changes to save.',
        'token.conflictTitle': 'Token budget version conflict',
        'token.conflictBody': 'The saved budget changed elsewhere. Your local edits are still based on the older version and are kept, but saving is disabled so they cannot overwrite the external update. Load the latest budget before editing again.',
        'token.issueTitle': 'Ledger notice',
        'token.usageTitle': 'Reported usage for the current managed root session',
        'token.total': 'Reported total tokens',
        'token.requests': 'Counted settlements',
        'token.input': 'Uncached input tokens',
        'token.output': 'Output tokens (including reasoning)',
        'token.cacheRead': 'Cache read tokens',
        'token.cacheWrite': 'Cache write tokens',
        'token.unattributed': 'Unattributed tokens',
        'token.role.main': 'Main session',
        'token.role.worker': 'Worker child session',
        'token.role.critic': 'Critic child session',
        'token.roleTotal': '{role}: {total} tokens · {requests} counted settlements',
        'token.rolesTitle': 'Breakdown by role (main + children)',
        'token.budgetStatusTitle': 'Budget status for the current root',
        'token.budgetOff': 'Observation only · blocking off',
        'token.budgetActive': 'Next-step blocking on',
        'token.budgetExhaustedBadge': 'Limit reached · new steps blocked',
        'token.budgetBlockingBadge': 'Blocks on reaching the limit',
        'token.budgetUsed': 'Reported tokens used',
        'token.budgetMax': 'Limit per root',
        'token.budgetRemaining': 'Remaining (display only)',
        'token.budgetRemainingUnlimited': '— (off)',
        'token.budgetExhaustedNote': 'Reported usage for this root has reached or exceeded its limit. Later steps on this root are blocked before the model request until the limit is raised or the ledger resets.',
        'token.budgetActiveNote': 'A limit is enabled. Once reported usage for this root reaches it, the next step is blocked before the model request.',
        'token.offNote': 'Limit is 0: nothing is blocked; usage is only observed and accumulated.',
        'token.usedNote': 'The same limit applies separately to each managed root session, shared by the main agent and its subagents. Saving does not affect the model or quota guard drafts.',
        'token.integrityTitle': 'Data completeness and missing usage',
        'token.integrityComplete': 'Reported data complete',
        'token.integrityIncomplete': 'Data incomplete',
        'token.integrityNoRecords': 'No valid records',
        'token.missing.usage': 'Settlements missing usage',
        'token.missing.cacheRead': 'Settlements missing the cache-read bucket',
        'token.missing.cacheWrite': 'Settlements missing the cache-write bucket',
        'token.missing.invalid': 'Invalid usage settlements',
        'token.missingNote': 'Missing or invalid samples are never counted as zero usage. When cache buckets are missing and no total was reported, the sum is only a reported lower bound and actual consumption may be higher.',
        'token.noMissing': 'No missing or invalid usage settlements were recorded.',
        'token.unattributedNote': 'Unattributed tokens: the provider-reported total exceeds the sum of the known disjoint buckets (for example, un-itemized cache). The difference is included in the total and budget, is not treated as missing, and no bucket is guessed.',
        'token.trimmedBadge': 'Session entries trimmed',
        'token.trimmedNote': 'Session dedupe/replacement-slot entries for this root were evicted because of the retention cap; replay of old sessions may no longer be deduplicated.',
        'token.zeroNote': 'Reported usage for this root is 0: no usage settlement may have arrived yet. If missing samples also exist, actual consumption may be above 0.',
        'token.disclaimerTitle': 'Scope, accounting, and limitations',
        'token.disclaimerReported': 'This shows only reported token usage from host session events. Buckets are disjoint, reasoning is part of output and never added twice, and a reported total takes precedence over the sum of known buckets. It is not a bill and does not represent actual billed amounts.',
        'token.disclaimerNonBill': 'Not a bill: cost is always null; no currency amount is shown and real cost is never derived from relative prices.',
        'token.disclaimerInFlight': 'In-flight requests, concurrent workers/critics, and retries inside an already admitted step may exceed the limit. The guard checks only at the next step’s pre-step, so this is not a hard per-call cap.',
        'token.disclaimerMissing': 'Unreported or invalid samples are not recorded as zero consumption: they are flagged as missing/incomplete. Without a reported total, the sum is only a reported lower bound.',
        'token.disclaimerRetention': 'Retention is bounded: at most {maxRoots} roots and {maxSessions} session entries per root, evicting the oldest-touched first. When a root is evicted, its usage and consumed budget disappear; resuming that old session later starts a new ledger at 0 and recounts usage, which can bypass the former budget.',
        'token.retentionLabel': 'Ledger retention cap',
        'token.retentionValue': '{maxRoots} roots / {maxSessions} sessions each',
        'nav.cost': 'Cost routing',
        'cost.heading': 'Cost routing',
        'cost.badgeEnabled': 'On',
        'cost.badgeDisabled': 'Off',
        'cost.emptyTitle': 'Cost routing is not enabled yet',
        'cost.emptyBody': 'Cost routing is off. Its settings are kept, but nothing is scheduled while off.',
        'cost.enable': 'Enable cost routing',
        'cost.intro': 'Optional cost routing: only when configured and enabled, it uses peak periods and effective cost to pick among the candidates inside each executor role’s bound model alias. It does not read actual billing; candidate prices are configurable effective cost units per million tokens, set inside each model alias.',
        'cost.roleScope': 'Only execution roles are scheduled: the primary agent in execute modes and executor targets use the executor tier, while helper targets use the helper tier; lead/review primaries, reviewer, and critic are not scheduled. Candidates live inside the bound model alias and are never chosen across aliases; helper is typically lighter while executor takes heavier work.',
        'cost.costExplanation': 'Inside each model alias the first candidate is primary and the rest are backups. Only candidates with a configured price and a tier at or above the role minimum participate in cost routing. During a peak window (per the chosen timezone, weekday, and not a skip date), peak-aware candidates multiply their price by the peak multiplier; otherwise the base price applies. The lowest effective cost wins, with bound-alias order and then candidate order breaking ties.',
        'cost.runtimeNote': 'Switching happens only when a new agent is created or while a scheduler-managed agent crosses a period change; manual model choices and quota guard fallbacks are not taken back. Changes are part of the model draft and require validation and save or apply; turning it off keeps the configuration but schedules nothing.',
        'cost.settingsTitle': 'Scheduling settings',
        'cost.enabled': 'Enable cost routing',
        'cost.enabledOn': 'Enabled',
        'cost.enabledOff': 'Off',
        'cost.enabledHint': 'When off, all settings are kept but nothing is scheduled.',
        'cost.timezone': 'Timezone',
        'cost.timezoneAria': 'Cost routing timezone',
        'cost.timezoneHint': 'IANA timezone, for example Asia/Shanghai.',
        'cost.roleTiers.executor': 'Executor minimum tier',
        'cost.roleTiers.helper': 'Helper minimum tier',
        'cost.roleTierHint': 'Candidates below this tier are not used for this role.',
        'cost.tier1': '1 · Light',
        'cost.tier2': '2 · Standard',
        'cost.tier3': '3 · High capability',
        'cost.peakTitle': 'Peak periods and multiplier',
        'cost.peakMissing': 'No peak policy: every candidate uses its base price and no peak multiplier applies.',
        'cost.addPeak': 'Add peak policy',
        'cost.weekdays': 'Peak weekdays',
        'cost.weekdaysHint': 'ISO weekdays: Monday=1 … Sunday=7; clearing all means no peak days.',
        'cost.weekday.1': 'Monday',
        'cost.weekday.2': 'Tuesday',
        'cost.weekday.3': 'Wednesday',
        'cost.weekday.4': 'Thursday',
        'cost.weekday.5': 'Friday',
        'cost.weekday.6': 'Saturday',
        'cost.weekday.7': 'Sunday',
        'cost.windows': 'Peak windows',
        'cost.windowsHint': 'Start inclusive, end exclusive [start, end); start must be earlier than end. Overnight windows are not supported. An empty list means no peak windows.',
        'cost.windowStart': 'Start',
        'cost.windowEnd': 'End',
        'cost.windowAriaStart': 'Peak window {index} start time',
        'cost.windowAriaEnd': 'Peak window {index} end time',
        'cost.addWindow': 'Add window',
        'cost.removeWindow': 'Remove this window',
        'cost.remove': 'Remove',
        'cost.multiplier': 'Peak multiplier',
        'cost.multiplierHint': 'A finite number greater than 0; applies only to peak-aware candidates during peak.',
        'cost.skipDates': 'Skip dates',
        'cost.skipDatesPlaceholder': 'YYYY-MM-DD, YYYY-MM-DD',
        'cost.skipDatesHint': 'Optional; comma-separated valid YYYY-MM-DD dates that never use peak pricing.',
        'cost.previewTitle': 'Live preview',
        'cost.previewNow': 'Now: {time} on {date} ({weekday}), timezone {timezone}',
        'cost.previewPeakActive': 'Currently in peak (×{multiplier} multiplier)',
        'cost.previewPeakInactive': 'Currently outside peak (base price)',
        'cost.peakReason.peak': 'Inside a peak window',
        'cost.peakReason.no-peak': 'No peak policy configured',
        'cost.peakReason.non-peak-weekday': 'Weekday is not a peak weekday',
        'cost.peakReason.skip-date': 'Today is a skipped date',
        'cost.peakReason.outside-window': 'Outside the peak windows',
        'cost.peakReason.invalid-timezone': 'Invalid timezone',
        'cost.previewDisabled': 'Cost routing is off; no role is scheduled.',
        'cost.previewRoleExecutor': 'Executor role',
        'cost.previewRoleHelper': 'Helper role',
        'cost.previewRoleTier': 'Minimum tier {tier}',
        'cost.previewChoice': 'Lowest effective cost: {alias}',
        'cost.previewEffective': 'Effective cost {cost}',
        'cost.previewDetail': 'Tier {tier} · base price {basePrice} · multiplier ×{multiplier}',
        'cost.previewNoCandidate': 'No priced candidate in the bound aliases meets the minimum tier; not scheduled.',
        'cost.previewUnavailable': 'Fix the field errors below to show the preview.',
        'cost.previewDisclaimer': 'The preview reflects the current form at this instant and does not tick automatically; effective cost units are not real currency or actual billing.',
        'cost.invalidBeforeSubmit': 'Cost routing has invalid settings. Fix them on the Cost routing tab before validating, saving, or applying.',
        'cost.fixBeforeSubmit': 'Fix the errors on the Cost routing tab first.',
        'cost.error.object': 'Must be an object.',
        'cost.error.unknownField': 'This field is not supported.',
        'cost.error.boolean': 'Must be true or false.',
        'cost.error.required': 'This field is required.',
        'cost.error.array': 'Must be a list.',
        'cost.error.limit': 'At most 32 candidates are allowed.',
        'cost.error.alias': 'Choose an alias that exists in this draft.',
        'cost.error.duplicateAlias': 'The same alias cannot appear twice.',
        'cost.error.tier': 'Tier must be 1, 2, or 3.',
        'cost.error.number': 'Enter a valid number.',
        'cost.error.price': 'Price must be greater than or equal to 0.',
        'cost.error.timezone': 'Enter a valid IANA timezone, such as Asia/Shanghai.',
        'cost.error.weekday': 'Weekdays must be integers from 1 to 7 (Monday=1).',
        'cost.error.time': 'Time must use HH:MM.',
        'cost.error.windowOrder': 'Start must be earlier than end (overnight windows are not supported).',
        'cost.error.multiplier': 'Multiplier must be a finite number greater than 0.',
        'cost.error.date': 'Skip dates must be valid YYYY-MM-DD dates.',
        'import.error.invalidCostScheduler': 'Invalid cost routing configuration: {path}. Check the timezone, peak weekdays/windows/multiplier, skip dates, and role minimum tiers; candidates and effective prices belong inside model aliases.',
      },
    }
    function relayErrorText(error, t) {
      if (!error || !error.code) return t('error.importRead')
      const message = t('import.error.' + error.code, error.params || {})
      return message === 'import.error.' + error.code ? (error.message || t('error.unknown')) : message
    }
    function Flow({ config, mode, t, change, onEditAlias }) {
      const m = config.modes[mode]
      if (!m) return null
      const primaryNames = { lead: t('primary.lead'), execute: t('primary.execute'), review: t('primary.review') }
      const slotNames = { executor: t('slot.executor'), helper: t('slot.helper'), reviewer: t('slot.reviewer') }
      const children = m.role === 'review' ? [] : Object.keys(slotNames).filter(id => change || m[id])
      const models = Object.keys(config.models)
      function candidateSummary(alias) {
        const model = config.models[alias]
        const list = modelCandidatesOf(model)
        if (list.length === 0 || (!isCandidateForm(model) && list.length <= 1)) return null
        return box('dmr-flow-candidates',
          sub(t('flow.candidateCount', { count: list.length })),
          ...list.slice(1).map((candidate, index) => sub(t('flow.candidateSummary', { index: index + 2, model: candidate.model || '—', provider: candidate.provider || '—', effort: effortsLabel(candidate.reasoningEffort, t) }))))
      }
      function node(slot) {
        const primary = slot === 'primary'
        const required = primary || (m.role === 'lead' && slot === 'executor')
        const title = primary ? primaryNames[m.role] : slotNames[slot]
        const alias = primary ? m.primary : m[slot]
        const model = config.models[alias]
        const route = mainRoute(model)
        const options = models.map(k => [k, k])
        if (!required) options.unshift(['', t('flow.off')])
        return h('div', { className: 'dmr-node' + (primary ? ' primary' : '') + (!alias ? ' optional' : ''), key: slot },
          row(glyph(primary ? 'cluster' : slot === 'reviewer' ? 'shield' : 'layers'), strong(title), primary && badge(t('primaryBadge'), 'blue')),
          wrap(change ? select(alias, options, v => change(slot, v), { 'aria-label': t('flow.aliasLabel', { title }) }) : strong(alias),
            alias && onEditAlias ? btn(t('flow.editCandidates'), () => onEditAlias(alias), { kind: 'quiet', icon: 'edit', title: t('flow.editCandidatesTitle', { alias }) }) : null),
          route ? box('dmr-description', route.model, sub(route.provider + ' · ' + effortsLabel(route.reasoningEffort, t))) : sub(t('flow.optional')),
          candidateSummary(alias))
      }
      return box('dmr-stack',
        box('dmr-flow' + (children.length ? '' : ' single'), node('primary'), children.length > 0 && box('dmr-branches', ...children.map(node)),
          children.length === 0 && sub(m.role === 'review' ? t('flow.reviewOnly') : t('flow.direct'))),
        sub(t('flow.candidatesInAlias')))
    }
    function Authorization({ provider, call, done, report, t }) {
      const [attempt, setAttempt] = useState(null)
      const answer = useRef(null)
      const id = attempt && attempt.id
      async function begin() {
        try { setAttempt({ state: 'starting' }); setAttempt(await call({ action: 'login', provider: provider.id })) }
        catch (e) { setAttempt(null); report(e.message, true) }
      }
      useEffect(() => {
        if (!id) return
        let alive = true, timer, finished = false
        async function follow() {
          try {
            const part = await call({ action: 'authorization', id })
            if (!alive) return
            if (part.state !== 'waiting') {
              finished = true; setAttempt(null)
              if (part.state === 'authorized') done(t('oauth.saved'))
              else report(part.state === 'cancelled' ? t('oauth.cancelled') : t('oauth.incomplete'), true)
            } else { setAttempt({ ...part, id }); timer = setTimeout(follow, 1200) }
          } catch (e) { if (alive) { setAttempt(null); report(e.message, true) } }
        }
        follow()
        return () => { alive = false; clearTimeout(timer); if (!finished) call({ action: 'authorization', id, stop: true }).catch(() => {}) }
      }, [id])
      async function submit(e) {
        e.preventDefault()
        if (!answer.current) return
        const value = answer.current.value
        answer.current.value = ''
        try { await call({ action: 'authorization', id, prompt: attempt.prompt.id, answer: value }) }
        catch (e) { report(e.message, true) }
      }
      const q = attempt && attempt.prompt
      if (!provider.oauth) return sub(t('oauth.notAvailable'))
      return box('dmr-stack', provider.override && sub(t('oauth.override')),
        !attempt ? wrap(btn(t('action.login', { name: provider.name }), begin, { icon: 'external' })) : box('dmr-callout info dmr-stack',
          h('progress', { 'aria-label': t('oauth.progressAria') }), wrap(strong(t('oauth.waiting')), btn(t('action.cancelLogin'), () => setAttempt(null), { kind: 'quiet' })),
          attempt.message, attempt.url && h('a', { href: attempt.url, target: '_blank', rel: 'noopener noreferrer' }, t('action.openAuth')), attempt.code && strong(attempt.code),
          q && h('form', { key: q.id, onSubmit: submit }, field(q.message, q.options ? h('select', { ref: answer, className: 'dmr-input', defaultValue: '' }, q.options.map(o => h('option', { key: o.id, value: o.id }, o.label))) : h('input', { ref: answer, className: 'dmr-input', type: 'password', autoComplete: 'new-password', required: true })), h('button', { className: 'dmr-btn', type: 'submit' }, t('action.submitAuth')))))
    }
    function Providers({ data, call, ctx, t, render, report, refresh }) {
      const [pid, choose] = useState('deepseek-account')
      const list = Array.isArray(data.providers) ? data.providers : []
      const selected = list.find(p => p.id === pid) || list[0]
      let login, native = false
      try { login = ctx.get && ctx.get('accountSignIn') } catch { login = undefined }
      try { native = !!ctx.slots.entries && ctx.slots.entries('settings.section').some(e => e.options && e.options.id === 'models') } catch { native = false }
      return box('dmr-stack', heading(t('accounts.heading'), btn(t('action.refreshStatus'), () => refresh(), { icon: 'refresh' })),
        selected ? box('dmr-card dmr-stack', field(t('accounts.statusLabel'), select(selected.id, list.map(p => [p.id, p.id + (p.registered ? '' : ' · ' + t('provider.unregistered'))]), choose)),
          wrap(strong(selected.name), badge(selected.registered ? t('provider.registered') : t('provider.unregistered'), selected.registered ? 'good' : 'warn'), selected.auth && badge(selected.auth), selected.protocol && badge(selected.protocol), selected.error && badge(t('provider.configError'), 'warn')),
          selected.id === 'deepseek-account' ? wrap(btn(t('accounts.loginDeepSeek'), () => { try { login.open() } catch (e) { report(e.message || t('error.unknown'), true) } }, { disabled: !login, icon: 'external' }), sub(login ? t('accounts.loginHelp') : t('accounts.loginUnavailable'))) :
            h(Authorization, { key: selected.id, provider: selected, call, report, t, done: text => refresh(text) }),
          login === undefined && selected.id === 'deepseek-account' && sub(t('accounts.noSignIn'))) : box('dmr-card', sub(t('accounts.none'))),
        box('dmr-callout', t('accounts.note')),
        native && typeof render === 'function' ? h('div', { className: 'dmr-native' }, render('settings.section.view', { id: 'models', close: () => refresh() })) : badge(t('native.missing'), 'warn'))
    }
    function CandidateRow({ alias, index, count, candidate, providers, onChange, onMove, onMakePrimary, onRemove, errors, call, report, busy, run, t, focusModel }) {
      const [meta, setMeta] = useState(null), [confirm, setConfirm] = useState(false), [tested, setTested] = useState(''), [costOpen, setCostOpen] = useState(false)
      const route = candidateRoute(candidate)
      const provider = providers.find(p => p.id === candidate.provider)
      const signature = JSON.stringify(candidate)
      const providerOptions = providers.map(p => [p.id, (p.name && p.name !== p.id ? p.name + ' · ' + p.id : p.id) + (p.registered ? '' : ' · ' + t('provider.unregistered'))])
      if (!providers.some(p => p.id === candidate.provider)) providerOptions.unshift([candidate.provider || '', (candidate.provider || '—') + ' · ' + t('provider.unregistered')])
      const listId = 'dmr-model-ids-' + alias + '-' + index
      useEffect(() => {
        let alive = true
        setMeta(null)
        const timer = setTimeout(async () => {
          if (!candidate.model) return
          try { const data = await call({ action: 'model', model: route }); if (alive) setMeta(data) }
          catch (e) { if (alive) setMeta({ error: e.message, models: [], efforts: [] }) }
        }, 200)
        return () => { alive = false; clearTimeout(timer) }
      }, [candidate.provider, candidate.model, providers])
      useEffect(() => { setConfirm(false); setTested('') }, [signature, providers])
      const levels = Array.from(new Set([...(meta && meta.efforts ? meta.efforts : []), ...(candidate.reasoningEffort ? [candidate.reasoningEffort] : [])]))
      const general = errors && Array.isArray(errors.general) ? errors.general : []
      const errorOf = name => errors && errors[name] ? errors[name] : ''
      const errorNode = name => errorOf(name) ? h('span', { className: 'dmr-field-error', role: 'alert' }, errorOf(name)) : null
      const invalid = name => errorOf(name) ? true : undefined
      function test() {
        setConfirm(false); setTested('')
        run('busy.test', async () => {
          const { ms } = await call({ action: 'test', model: route })
          setTested(t('model.testBadge', { ms }))
          report(t('model.testSuccess', { name: t('candidate.testName', { alias, index: index + 1 }), ms }))
        })
      }
      const priceText = candidate.price === undefined || candidate.price === null ? '' : String(candidate.price)
      const displayPrice = formatPrice(candidate.price)
      const tierValue = Number.isInteger(candidate.tier) ? candidate.tier : 3
      const hasCost = displayPrice !== '' || tierValue !== 3 || candidate.peakAware === true
      const costSummary = hasCost
        ? [(displayPrice !== '' ? t('candidate.costSummary.price', { price: displayPrice }) : t('candidate.costSummary.unpriced')), t('candidate.costSummary.tier', { tier: tierValue }), ...(candidate.peakAware === true ? [t('candidate.costSummary.peak')] : [])].join(' · ')
        : t('candidate.costSummary.none')
      const label = index === 0 ? t('candidate.labelPrimary') : t('candidate.labelBackup', { number: index })
      return box('dmr-candidate-row dmr-stack' + (index === 0 ? ' primary' : '') + (general.length > 0 ? ' invalid' : '') + (focusModel ? ' focus-model' : ''),
        h('div', { className: 'dmr-candidate-head' },
          wrap(strong(label), !(provider && provider.registered) ? badge(t('provider.unregistered'), 'warn') : null),
          wrap(
            index > 0 ? btn(t('candidate.makePrimary'), () => onMakePrimary(index), { kind: 'quiet', title: t('candidate.makePrimaryTitle') }) : null,
            btn(t('candidate.moveUp'), () => onMove(index, -1), { kind: 'quiet', disabled: index === 0, title: index === 0 ? undefined : t('candidate.moveUpHint') }),
            btn(t('candidate.moveDown'), () => onMove(index, 1), { kind: 'quiet', disabled: index === count - 1, title: index === count - 1 ? undefined : t('candidate.moveDownHint') }),
            btn(t('candidate.remove'), () => onRemove(index), { kind: 'quiet', disabled: count <= 1, title: count <= 1 ? t('candidate.keepOne') : undefined }))),
        box('dmr-fields dmr-candidate-fields',
          field(t('field.provider'), h(Fragment, null, select(candidate.provider || '', providerOptions, id => onChange(index, c => { c.provider = id; delete c.reasoningEffort }), { 'aria-label': t('candidate.providerAria', { index: index + 1 }), 'aria-invalid': invalid('provider') || undefined }), errorNode('provider'))),
          field(t('field.modelId'), h(Fragment, null, input(candidate.model || '', v => onChange(index, c => { c.model = v }), { list: listId, maxLength: 128, autoFocus: !!focusModel, className: 'dmr-input' + (focusModel ? ' dmr-candidate-model-focus' : ''), 'aria-label': t('candidate.modelAria', { index: index + 1 }), 'aria-invalid': invalid('model') || undefined }), h('datalist', { id: listId }, (meta && meta.models || []).map(id => h('option', { key: id, value: id }))), errorNode('model'))),
          field(t('field.effort'), h(Fragment, null, select(candidate.reasoningEffort || '', [['', t('flow.adapterDefault')], ...levels.map(id => [id, effortName(id, t) + ' · ' + id + (meta && !(meta.efforts || []).includes(id) ? ' · ' + t('provider.effortUnconfirmed') : '')])], v => onChange(index, c => nonempty(c, 'reasoningEffort', v)), { 'aria-label': t('candidate.effortAria', { index: index + 1 }), 'aria-invalid': invalid('reasoningEffort') || undefined }), errorNode('reasoningEffort')))),
        meta && meta.models && meta.models.length > 0 && field(t('field.catalog'), select('', [['', t('model.catalogPlaceholder')], ...meta.models.map(id => [id, id])], v => { if (v) onChange(index, c => { c.model = v; delete c.reasoningEffort }) }, { 'aria-label': t('candidate.catalogAria', { index: index + 1 }) })),
        h('details', { className: 'dmr-candidate-cost', open: costOpen, onToggle: e => { const next = e && e.currentTarget && typeof e.currentTarget.open === 'boolean' ? e.currentTarget.open : !costOpen; setCostOpen(next) } },
          h('summary', { className: 'dmr-candidate-cost-summary' }, wrap(strong(t('candidate.costDetails')), badge(costSummary, hasCost ? 'blue' : ''))),
          box('dmr-candidate-cost-body dmr-stack',
            sub(t('candidate.costDetailsHint')),
            box('dmr-candidate-pricing',
              field(t('candidate.tier'), h(Fragment, null, select(String(candidate.tier === undefined ? 3 : candidate.tier), [['1', t('candidate.tier1')], ['2', t('candidate.tier2')], ['3', t('candidate.tier3')]], v => onChange(index, c => { c.tier = Number(v) }), { 'aria-label': t('candidate.tierAria', { index: index + 1 }), 'aria-invalid': invalid('tier') || undefined }), errorNode('tier'))),
              field(t('candidate.price'), h(Fragment, null, input(priceText, v => onChange(index, c => { if (v === '') delete c.price; else c.price = v }), { type: 'number', min: 0, step: 'any', inputMode: 'decimal', placeholder: t('candidate.pricePlaceholder'), 'aria-label': t('candidate.priceAria', { index: index + 1 }), 'aria-invalid': invalid('price') || undefined }), errorNode('price')), sub(t('candidate.priceHint'))),
              field(t('candidate.peakAware'), h(Fragment, null, h('span', { className: 'dmr-guard-check' }, h('input', { type: 'checkbox', checked: candidate.peakAware === true, onChange: e => onChange(index, c => { c.peakAware = e.target.checked }), 'aria-label': t('candidate.peakAwareAria', { index: index + 1 }) }), h('span', null, candidate.peakAware === true ? t('candidate.peakAwareOn') : t('candidate.peakAwareOff'))), errorNode('peakAware')), t('candidate.peakAwareHint'))))),
        ...general.map((message, i) => h('span', { key: 'candidate-general-' + i, className: 'dmr-field-error', role: 'alert' }, message)),
        !(provider && provider.registered) && box('dmr-callout warn', t('model.providerUnregistered')),
        meta && meta.error && box('dmr-callout warn', meta.error),
        wrap(btn(t('action.test'), () => setConfirm(true), { disabled: busy || !candidate.model || !(provider && provider.registered), icon: 'pulse', title: (!candidate.model || !(provider && provider.registered)) ? t('model.testDisabled') : undefined }), tested && badge(tested, 'good')),
        confirm && box('dmr-callout info dmr-stack', strong(t('model.confirmTitle')), sub(routeText(route, t)), sub(t('model.confirmBody')), wrap(btn(t('action.cancel'), () => setConfirm(false), { autoFocus: true }), btn(t('action.confirmTest'), test, { kind: 'primary' }))))
    }
    function ModelEditor({ name, model, providers, change, call, report, busy, run, t, errors }) {
      const candidates = modelCandidatesOf(model)
      const [focusIndex, setFocusIndex] = useState(null)
      // Stable per-row keys live only in this component: never written into the config schema.
      // The id list is reordered/spliced by the same operation as the candidate list so a row keeps its state.
      const rowIdsRef = useRef([])
      const rowIdSeqRef = useRef(0)
      const nextRowId = () => 'candidate-row-' + (rowIdSeqRef.current += 1)
      const rowIds = rowIdsRef.current
      while (rowIds.length < candidates.length) rowIds.push(nextRowId())
      if (rowIds.length > candidates.length) rowIds.length = candidates.length
      const commit = fn => {
        let ran = false
        change(m => {
          if (!Array.isArray(m.candidates)) {
            const list = modelCandidatesOf(m).map(candidate => {
              const copy = { provider: candidate.provider || '', model: candidate.model || '' }
              if (candidate.reasoningEffort) copy.reasoningEffort = candidate.reasoningEffort
              copy.tier = 3; copy.peakAware = false
              return copy
            })
            delete m.provider; delete m.model; delete m.reasoningEffort
            m.candidates = list
          }
          ran = true
          fn(m.candidates)
        })
        return ran
      }
      const changeCandidate = (index, fn) => { const ran = commit(list => { if (list[index]) fn(list[index]) }); if (ran && focusIndex === index) setFocusIndex(null) }
      const moveCandidate = (index, direction) => {
        let moved = false
        const other = index + direction
        const ran = commit(list => { if (other < 0 || other >= list.length) return; [list[index], list[other]] = [list[other], list[index]]; moved = true })
        if (!ran || !moved) return
        const ids = rowIdsRef.current; [ids[index], ids[other]] = [ids[other], ids[index]]
        setFocusIndex(null)
      }
      const makePrimary = index => {
        let moved = false
        const ran = commit(list => { if (index > 0 && index < list.length) { const item = list.splice(index, 1)[0]; list.unshift(item); moved = true } })
        if (!ran || !moved) return
        const ids = rowIdsRef.current; ids.unshift(ids.splice(index, 1)[0])
        setFocusIndex(null)
      }
      const removeCandidate = index => {
        let removed = false
        const ran = commit(list => { if (list.length > 1 && index >= 0 && index < list.length) { list.splice(index, 1); removed = true } })
        if (!ran || !removed) return
        rowIdsRef.current.splice(index, 1)
        setFocusIndex(null)
      }
      const addCandidate = () => {
        let addedIndex = -1
        const ran = commit(list => {
          if (list.length >= 3) return
          const primary = list[0] || {}
          const provider = primary.provider || ((providers.find(p => p.registered) || providers[0] || {}).id || '')
          list.push({ provider, model: '', tier: 3, peakAware: false })
          addedIndex = list.length - 1
        })
        if (!ran || addedIndex < 0) return
        const ids = rowIdsRef.current
        while (ids.length < addedIndex) ids.push(nextRowId())
        ids.push(nextRowId())
        setFocusIndex(addedIndex)
      }
      const rowErrors = {}, globalErrors = []
      const messageFor = (entry, field) => {
        if (field === 'tier') return t('candidate.error.tier')
        if (field === 'price') return t('candidate.error.price')
        if (field === 'reasoningEffort') return t('candidate.error.effort')
        if (field === 'provider') return t('candidate.error.provider')
        if (field === 'model') return t('candidate.error.model')
        if (field === 'peakAware') return t('candidate.error.peakAware')
        if (entry.path === 'candidates' && entry.code === 'invalidCandidate') return t('candidate.error.empty')
        if (entry.path === 'candidates' && entry.code === 'limitExceeded') return t('candidate.error.limit', { max: 3 })
        if (/^candidates\[\d+\]$/.test(entry.path || '')) return t('candidate.error.duplicate')
        return t('candidate.error.general')
      }
      for (const entry of errors || []) {
        let index = null, field = ''
        const matched = /^candidates\[(\d+)\](?:\.([A-Za-z]+))?$/.exec(entry.path || '')
        if (matched) { index = Number(matched[1]); field = matched[2] || '' }
        else if (['provider', 'model', 'reasoningEffort', 'tier', 'price', 'peakAware'].includes(entry.path || '')) { index = 0; field = entry.path }
        else { globalErrors.push(messageFor(entry, '')); continue }
        const bucket = rowErrors[index] || (rowErrors[index] = { general: [] })
        if (!field) bucket.general.push(messageFor(entry, ''))
        else if (!bucket[field]) bucket[field] = messageFor(entry, field)
      }
      return box('dmr-card dmr-stack dmr-model-editor',
        h('div', { className: 'dmr-wrap dmr-model-editor-head' },
          wrap(strong(name), badge(t('candidate.countBadge', { count: candidates.length }), 'blue')),
          btn(t('candidate.addBackup'), addCandidate, { icon: 'plus', kind: 'primary', disabled: candidates.length >= 3, title: candidates.length >= 3 ? t('candidate.addLimit') : t('candidate.addBackupTitle') })),
        sub(t('candidate.help')),
        ...candidates.map((candidate, index) => h(CandidateRow, { key: rowIds[index], alias: name, index, count: candidates.length, candidate, providers, onChange: changeCandidate, onMove: moveCandidate, onMakePrimary: makePrimary, onRemove: removeCandidate, errors: rowErrors[index] || { general: [] }, call, report, busy, run, t, focusModel: focusIndex === index })),
        ...globalErrors.map((message, i) => h('div', { key: 'model-editor-error-' + i, className: 'dmr-field-error', role: 'alert' }, message)),
        sub(t('candidate.addHint')))
    }
        function Add({ kind, t, create }) {
      const [id, setId] = useState(''), [role, setRole] = useState('lead'), [error, show] = useState('')
      const isModel = kind === 'model'
      const roleChoices = [['lead', t('primary.lead')], ['execute', t('primary.execute')], ['review', t('primary.review')]]
      return h('form', { className: 'dmr-card dmr-stack', onSubmit: e => {
        e.preventDefault()
        const value = id.trim()
        const valid = isModel ? /^[A-Za-z][A-Za-z0-9_-]*$/.test(value) : /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)
        if (!valid) { show(t('add.invalid')); return }
        if (['constructor', 'prototype', '__proto__', 'worker', 'critic'].includes(value) && (!isModel || !['worker', 'critic'].includes(value))) { show(t('add.reserved')); return }
        if (!create(value, role)) show(t('add.exists'))
      } },
        field(isModel ? t('add.aliasLabel') : t('add.modeLabel'), input(id, setId, { autoFocus: true, required: true, maxLength: 32, pattern: isModel ? '[A-Za-z][A-Za-z0-9_-]*' : '[a-z0-9]+(-[a-z0-9]+)*', placeholder: isModel ? t('add.aliasPlaceholder') : t('add.modePlaceholder') })),
        !isModel && field(t('mode.roleLabel'), select(role, roleChoices, setRole)), error && box('dmr-callout warn', error), wrap(h('button', { className: 'dmr-btn primary', type: 'submit' }, isModel ? t('action.copyAlias') : t('action.createMode'))))
    }
    function Diagnostics({ data, t }) {
      const d = data.diagnostic, rt = data.runtime || {}
      const item = (label, value) => box('dmr-fact', sub(label), h('span', null, value))
      const plan = d && typeof d.preset === 'string' && d.preset.startsWith('relay-') && data.config.modes[d.preset.slice(6)]
      const planned = plan && data.config.models[plan.primary]
      const plannedRoute = planned ? mainRoute(planned) : null
      const presets = Array.isArray(rt.presets) ? rt.presets : []
      const used = [...new Set(Object.values(data.config.models).flatMap(model => modelCandidatesOf(model).map(candidate => candidate.provider).filter(Boolean)))]
      const runState = relayRunState(data)
      const runtimeText = runState.kind === 'applied' ? t('diag.runtime.applied')
        : runState.kind === 'startup-failed' ? t('diag.runtime.startupFailed')
        : runState.kind === 'old-running' ? t('diag.runtime.oldApplied')
        : runState.kind === 'draft-running' ? t('diag.runtime.draft')
        : t('diag.runtime.none')
      const runtimeTone = runState.kind === 'applied' ? 'good' : ['startup-failed', 'old-running', 'draft-running'].includes(runState.kind) ? 'warn' : ''
      return box('dmr-stack', legacyNoticeOf(data, t), heading(t('diag.currentSession'), badge(t('diag.localBadge'))),
        d ? box('dmr-card dmr-stack', wrap(strong(d.preset || t('diag.noPreset')), d.retained && badge(t('diag.retained'), 'warn'), plannedRoute && d.header && badge(sameRoute(plannedRoute, d.header) ? t('diag.matches') : t('diag.differs'), sameRoute(plannedRoute, d.header) ? 'good' : 'warn')),
          item(t('diag.savedPrimary'), routeText(plannedRoute, t)), item(t('diag.expected'), routeText(d.expected, t)), item(t('diag.actual'), routeText(d.actual, t)), item(t('diag.header'), routeText(d.header, t)),
          sub(t('diag.headerNote')),
          d.status ? h('details', null, h('summary', null, t('diag.viewDetails')), h('pre', null, d.status)) : sub(t('diag.noDetails'))) :
          box('dmr-callout', t('diag.noSession')),
        heading(t('diag.application')), box('dmr-card dmr-stack',
          item(t('diag.storage'), data.storage === 'profile' ? t('diag.storageProfile') : t('diag.storageUnknown')),
          item(t('diag.runtime'), badge(runtimeText, runtimeTone)),
          ...presets.map(p => item(p.id, badge(p.state, p.state === '中心托管' || p.state === 'managed' ? 'good' : p.state === '加载失败' || p.state === 'failed' ? 'warn' : ''))),
          presets.length === 0 && sub(t('diag.noPresets')), runState.foreign ? box('dmr-callout warn', t('runtime.foreign')) : rt.issue && box('dmr-callout warn', rt.issue), sub(t('diag.cleanupNote'))),
        ...telemetryParts(data, t), heading(t('diag.boundProviders')), box('dmr-card dmr-stack', ...data.providers.filter(p => used.includes(p.id)).map(p => item(p.id, (p.registered ? t('provider.registered') : t('provider.unregistered')) + ' · ' + p.auth))))
    }
    function Guard({ data, t, form, dirty, conflict, check, busy, canSave, change, save, discard }) {
      const snapshot = guardSnapshotView(data && data.quotaGuard)
      const rule = guardRuleView(snapshot)
      const statusKey = snapshot ? snapshot.status : 'unavailable'
      const statusLabel = t('guard.status.' + statusKey)
      const statusTone = !snapshot ? 'warn' : snapshot.status === 'ok' ? (rule.rule === 'trigger' ? 'warn' : 'good') : snapshot.status === 'disabled' ? '' : 'warn'
      const formReady = !!snapshot && !!form
      const locked = !snapshot || snapshot.canSave !== true
      const result = check || (formReady ? validateGuardForm(form) : { ok: false, errors: {} })
      const errorOf = name => result.errors && result.errors[name] ? t('guard.error.' + result.errors[name]) : ''
      const errorsFor = name => errorOf(name) ? h('span', { className: 'dmr-field-error', role: 'alert' }, errorOf(name)) : null
      const ruleLabel = rule.rule === 'clear' ? t('guard.ruleClear') : rule.rule === 'trigger' ? t('guard.ruleTrigger') : rule.rule === 'disabled' ? t('guard.ruleDisabled') : rule.rule === 'unknown' ? t('guard.ruleUnknown') : t('guard.ruleUnavailable')
      const ruleTone = rule.rule === 'clear' ? 'good' : rule.rule === 'trigger' ? 'warn' : rule.rule === 'unavailable' ? 'warn' : ''
      const pressure = snapshot && snapshot.pressure ? snapshot.pressure : null
      const triggerReason = pressure && pressure.over === true ? guardReasonText(pressure.reason, t) : ''
      const fallback = snapshot ? snapshot.fallback : GUARD_DEFAULTS.fallback
      const fallbackText = [fallback.provider, fallback.model, fallback.reasoningEffort].filter(Boolean).join(' / ')
      const routeShort = route => route ? [route.provider, route.model, route.reasoningEffort].filter(Boolean).join(' / ') : t('guard.unknown')
      const metric = (label, value) => box('dmr-guard-metric', sub(label), strong(value))
      const saveTitle = locked ? t('guard.saveDisabled.readOnly') : conflict ? t('guard.saveDisabled.conflict') : !result.ok ? t('guard.saveDisabled.invalid') : !dirty ? t('guard.saveDisabled.unchanged') : t('guard.saveHint')
      const statusFacts = snapshot ? box('dmr-stack dmr-guard-section',
        box('dmr-fact', sub(t('guard.currentPath')), h('code', { className: 'dmr-guard-path' }, snapshot.settings.quotasPath)),
        box('dmr-fact', sub(t('guard.fallbackTitle')), h('span', { className: 'dmr-guard-route' }, fallbackText)),
        box('dmr-fact', sub(t('guard.guardedProviders')), snapshot.guardedProviders.length > 0 ? wrap(...snapshot.guardedProviders.map(id => badge(id, 'blue'))) : sub(t('guard.noGuardedProviders'))),
        box('dmr-fact', sub(t('guard.autoRestoreState')), badge(snapshot.settings.autoRestore ? t('guard.autoRestoreOn') : t('guard.autoRestoreOff'), snapshot.settings.autoRestore ? 'blue' : '')),
        box('dmr-fact', sub(t('guard.pendingRestores')), h('span', null, String(snapshot.pendingRestores)))) : null
      const lastSwitch = snapshot ? box('dmr-stack dmr-guard-section',
        box('dmr-heading', strong(t('guard.lastSwitchTitle'))),
        snapshot.lastSwitch ? box('dmr-stack',
          box('dmr-fact', sub(t('guard.lastSwitchAt')), h('span', null, snapshot.lastSwitch.at || t('guard.unknown'))),
          box('dmr-fact', sub(t('guard.lastSwitchRoute')), wrap(h('span', null, routeShort(snapshot.lastSwitch.from)), glyph('next', 13), h('span', null, routeShort(snapshot.lastSwitch.to)))),
          box('dmr-fact', sub(t('guard.lastSwitchReason')), h('span', null, guardReasonText(snapshot.lastSwitch.reason, t) || t('guard.unknown'))),
          box('dmr-fact', sub(t('guard.lastSwitchMode')), badge(snapshot.lastSwitch.forced ? t('guard.lastSwitchForced') : t('guard.lastSwitchAuto'), snapshot.lastSwitch.forced ? 'warn' : 'blue')),
          sub(t('guard.lastSwitchNote'))) : box('dmr-stack', sub(t('guard.lastSwitchNone')), sub(t('guard.lastSwitchNote')))) : null
      const lastRestore = snapshot ? box('dmr-stack dmr-guard-section',
        box('dmr-heading', strong(t('guard.lastRestoreTitle'))),
        snapshot.lastRestore ? box('dmr-stack',
          box('dmr-fact', sub(t('guard.lastRestoreAt')), h('span', null, snapshot.lastRestore.at)),
          box('dmr-fact', sub(t('guard.lastRestoreRoute')), wrap(h('span', null, routeShort(snapshot.lastRestore.from)), glyph('next', 13), h('span', null, routeShort(snapshot.lastRestore.to)))),
          box('dmr-fact', sub(t('guard.lastRestoreReason')), h('span', null, t('guard.lastRestoreReasonValue'))),
          sub(t('guard.lastRestoreNote'))) : box('dmr-stack', sub(t('guard.lastRestoreNone')), sub(t('guard.lastRestoreNote')))) : null
      return box('dmr-stack',
        heading(t('guard.heading'), wrap(badge(t('guard.optionalBadge'), 'blue'), badge(statusLabel, statusTone))),
        box('dmr-card dmr-stack dmr-guard-intro',
          h('p', null, t('guard.intro')), h('p', null, t('guard.scope')), h('p', null, t('guard.immediate')), h('p', null, t('guard.afterFallback')), h('p', null, t('guard.edges'))),
        box('dmr-card dmr-stack',
          box('dmr-heading', wrap(strong(t('guard.settingsTitle')), badge(t('guard.formBadge'), 'blue'), dirty && badge(t('guard.unsaved'), 'warn')), !dirty && formReady && !locked && result.ok ? badge(t('guard.savedState'), 'good') : null),
          sub(t('guard.saveHint')),
          conflict ? box('dmr-callout warn dmr-stack', strong(t('guard.conflictTitle')), sub(t('guard.conflictBody')), wrap(btn(t('action.reloadGuard'), discard, { icon: 'refresh', disabled: busy }))) : null,
          !snapshot ? box('dmr-callout warn', t('guard.unavailableBackend')) : null,
          formReady ? box('dmr-stack',
            field(t('guard.enabled'), h('span', { className: 'dmr-guard-check' }, h('input', { type: 'checkbox', checked: !!form.enabled, disabled: locked || busy, onChange: e => change(f => { f.enabled = e.target.checked }) }), h('span', null, form.enabled ? t('guard.enabledOn') : t('guard.enabledOff'))), t('guard.enabledHint')),
            field(t('guard.autoRestore'), h('span', { className: 'dmr-guard-check' }, h('input', { type: 'checkbox', checked: form.autoRestore === true, disabled: locked || busy, 'aria-label': t('guard.autoRestore'), onChange: e => change(f => { f.autoRestore = e.target.checked }) }), h('span', null, form.autoRestore ? t('guard.autoRestoreOn') : t('guard.autoRestoreOff'))), t('guard.autoRestoreHint')),
            box('dmr-guard-grid',
              field(t('guard.reserve5h'), h(Fragment, null, input(form.reserve5hPercent, v => change(f => { f.reserve5hPercent = v }), { type: 'number', inputMode: 'numeric', min: 0, max: 100, step: 1, disabled: locked || busy, 'aria-label': t('guard.reserve5h'), 'aria-invalid': errorOf('reserve5hPercent') ? 'true' : undefined }), errorsFor('reserve5hPercent')), t('guard.reserveHint')),
              field(t('guard.reserve7d'), h(Fragment, null, input(form.reserve7dPercent, v => change(f => { f.reserve7dPercent = v }), { type: 'number', inputMode: 'numeric', min: 0, max: 100, step: 1, disabled: locked || busy, 'aria-label': t('guard.reserve7d'), 'aria-invalid': errorOf('reserve7dPercent') ? 'true' : undefined }), errorsFor('reserve7dPercent')), t('guard.reserveHint'))),
            field(t('guard.pathLabel'), h(Fragment, null, input(form.quotasPath, v => change(f => { f.quotasPath = v }), { placeholder: t('guard.pathPlaceholder'), maxLength: 4096, disabled: locked || busy, 'aria-invalid': errorOf('quotasPath') ? 'true' : undefined }), errorsFor('quotasPath')), t('guard.pathHint')),
            result.errors && result.errors.form ? box('dmr-callout warn', t('guard.error.' + result.errors.form)) : null) : snapshot ? box('dmr-callout warn', t('guard.error.invalid')) : null,
          locked && snapshot ? box('dmr-callout warn', t('guard.saveDisabled.readOnly')) : null,
          wrap(btn(t('action.saveGuard'), save, { kind: 'primary', icon: 'save', disabled: !canSave || busy, title: saveTitle }), btn(t('action.discardGuard'), discard, { kind: 'quiet', disabled: !dirty || busy }))),
        box('dmr-card dmr-stack',
          box('dmr-heading', strong(t('guard.statusTitle')), badge(statusLabel, statusTone)),
          snapshot ? box('dmr-stack',
            snapshot.status === 'ok'
              ? box('dmr-stack',
                  pressure ? box('dmr-guard-metrics',
                    metric(t('guard.accounts'), pressure.accounts === null ? t('guard.unknown') : t('guard.accountsValue', { count: pressure.accounts })),
                    metric(t('guard.best5h'), pressure.best5hRemaining === null ? t('guard.unknown') : t('guard.percentValue', { value: pressure.best5hRemaining })),
                    metric(t('guard.best7d'), pressure.best7dRemaining === null ? t('guard.unknown') : t('guard.percentValue', { value: pressure.best7dRemaining }))) : null,
                  box('dmr-wrap', sub(t('guard.ruleTitle')), badge(ruleLabel, ruleTone), triggerReason ? sub(t('guard.ruleReason', { reason: triggerReason })) : null),
                  sub(t('guard.heldNote')))
              : box('dmr-stack',
                  snapshot.status === 'disabled' ? box('dmr-callout', t('guard.disabledNote')) : snapshot.status === 'storage-unavailable' ? box('dmr-callout warn', t('guard.storageUnavailableNote')) : box('dmr-callout warn dmr-stack', strong(t('guard.unavailableTitle')), sub(t('guard.unavailableNote'))),
                  box('dmr-wrap', sub(t('guard.ruleTitle')), badge(ruleLabel, ruleTone))),
            snapshot.issue ? box('dmr-callout warn dmr-stack', strong(t('guard.issueTitle')), sub(snapshot.issue)) : null,
            statusFacts) : box('dmr-callout warn', t('guard.unavailableBackend')),
          lastSwitch,
          lastRestore
        )
      )
    }
    function TokenBudget({ data, t, form, dirty, conflict, check, busy, canSave, change, save, discard }) {
      const snapshot = usageLedgerView(data && data.usageLedger)
      if (!snapshot) return box('dmr-stack',
        heading(t('token.heading')),
        box('dmr-card dmr-stack', box('dmr-callout warn', t('token.unavailableBackend')))
      )
      const usage = snapshot.usage
      const budget = snapshot.budget
      const locked = snapshot.canSave !== true
      const formReady = !!form
      const result = check || (formReady ? validateTokenBudgetForm(form) : { ok: false, errors: {} })
      const errorOf = name => result.errors && result.errors[name] ? t('token.error.' + result.errors[name]) : ''
      const errorsFor = name => errorOf(name) ? h('span', { className: 'dmr-field-error', role: 'alert' }, errorOf(name)) : null
      const format = value => typeof value === 'number' && Number.isFinite(value) ? String(Math.floor(value)) : '0'
      const metric = (label, value) => box('dmr-guard-metric', sub(label), strong(format(value)))
      const saveTitle = locked ? t('token.saveDisabled.readOnly') : conflict ? t('token.saveDisabled.conflict') : !result.ok ? t('token.saveDisabled.invalid') : !dirty ? t('token.saveDisabled.unchanged') : t('token.saveHint')
      const roleLine = role => { const roleUsage = usage.byRole[role]; return box('dmr-fact', sub(t('token.role.' + role)), h('span', null, t('token.roleTotal', { role: t('token.role.' + role), total: format(roleUsage.totalTokens), requests: format(roleUsage.requests) }))) }
      return box('dmr-stack',
        heading(t('token.heading'), wrap(badge(t('token.badgeIndependent'), 'blue'), badge(t('token.scope.' + snapshot.scope), snapshot.managed ? 'good' : ''))),
        box('dmr-card dmr-stack',
          box('dmr-heading', wrap(strong(t('token.budgetTitle')), badge(t('token.formBadge'), 'blue'), dirty && badge(t('token.unsaved'), 'warn')), !dirty && formReady && !locked && result.ok ? badge(t('token.savedState'), 'good') : null),
          sub(t('token.saveHint')),
          conflict ? box('dmr-callout warn dmr-stack', strong(t('token.conflictTitle')), sub(t('token.conflictBody')), wrap(btn(t('action.reloadBudget'), discard, { icon: 'refresh', disabled: busy }))) : null,
          locked ? box('dmr-callout warn', t('token.saveDisabled.readOnly')) : null,
          formReady ? box('dmr-stack',
            field(t('token.maxLabel'), h(Fragment, null, input(form.maxTokens, value => change(value), { type: 'text', inputMode: 'numeric', placeholder: t('token.maxPlaceholder'), maxLength: 24, disabled: locked || busy, 'aria-label': t('token.maxLabel'), 'aria-invalid': errorOf('maxTokens') ? 'true' : undefined }), errorsFor('maxTokens')), t('token.maxHint')),
            wrap(btn(t('action.saveBudget'), save, { kind: 'primary', icon: 'save', disabled: !canSave || busy, title: saveTitle }), btn(t('action.discardBudget'), discard, { kind: 'quiet', disabled: !dirty || busy }))
          ) : box('dmr-callout warn', t('token.error.invalid')),
          box('dmr-callout', t('token.usedNote'))
        ),
        snapshot.managed ? box('dmr-stack',
          box('dmr-card dmr-stack',
            box('dmr-heading', wrap(strong(t('token.usageTitle')), badge(t('token.badgeReported'), 'blue'), badge(t('token.badgeNotBill'), 'warn'), snapshot.role && badge(t('token.role.' + snapshot.role), 'good'))),
            box('dmr-guard-metrics',
              metric(t('token.total'), usage.totalTokens), metric(t('token.input'), usage.inputTokens), metric(t('token.output'), usage.outputTokens),
              metric(t('token.cacheRead'), usage.cacheReadTokens), metric(t('token.cacheWrite'), usage.cacheWriteTokens), metric(t('token.unattributed'), usage.unattributedTokens),
              metric(t('token.requests'), usage.requests)),
            box('dmr-heading', strong(t('token.rolesTitle'))), roleLine('main'), roleLine('worker'), roleLine('critic')
          ),
          box('dmr-card dmr-stack',
            box('dmr-heading', wrap(strong(t('token.budgetStatusTitle')), badge(budget.enabled ? t('token.budgetActive') : t('token.budgetOff'), budget.exhausted ? 'warn' : budget.enabled ? 'blue' : ''), budget.exhausted && badge(t('token.budgetExhaustedBadge'), 'warn'))),
            box('dmr-fact', sub(t('token.budgetUsed')), h('strong', { className: 'dmr-token-total' }, format(budget.used))),
            box('dmr-fact', sub(t('token.budgetMax')), h('span', null, format(budget.maxTokens))),
            box('dmr-fact', sub(t('token.budgetRemaining')), h('span', null, budget.enabled ? format(budget.remaining) : t('token.budgetRemainingUnlimited'))),
            budget.exhausted ? box('dmr-callout warn', t('token.budgetExhaustedNote')) : budget.enabled ? box('dmr-callout', t('token.budgetActiveNote')) : box('dmr-callout', t('token.offNote'))
          ),
          box('dmr-card dmr-stack',
            box('dmr-heading', wrap(strong(t('token.integrityTitle')), badge(usage.incomplete ? t('token.integrityIncomplete') : usage.requests === 0 ? t('token.integrityNoRecords') : t('token.integrityComplete'), usage.incomplete ? 'warn' : usage.requests === 0 ? '' : 'good'), usage.trimmed && badge(t('token.trimmedBadge'), 'warn'))),
            box('dmr-fact', sub(t('token.missing.usage')), h('span', null, format(usage.missing.usage))),
            box('dmr-fact', sub(t('token.missing.cacheRead')), h('span', null, format(usage.missing.cacheRead))),
            box('dmr-fact', sub(t('token.missing.cacheWrite')), h('span', null, format(usage.missing.cacheWrite))),
            box('dmr-fact', sub(t('token.missing.invalid')), h('span', null, format(usage.missing.invalid))),
            usage.incomplete ? box('dmr-callout warn', t('token.missingNote')) : sub(t('token.noMissing')),
            usage.unattributedTokens > 0 ? box('dmr-callout', t('token.unattributedNote')) : null,
            usage.trimmed ? box('dmr-callout warn', t('token.trimmedNote')) : null,
            usage.totalTokens === 0 && usage.requests === 0 ? box('dmr-callout', t('token.zeroNote')) : null
          )
        ) : box('dmr-card dmr-stack',
          box('dmr-callout warn dmr-stack', strong(t(snapshot.scope === 'none' ? 'token.noneTitle' : 'token.nonManagedTitle')), sub(t(snapshot.scope === 'none' ? 'token.noneNote' : 'token.nonManagedNote')))
        ),
        snapshot.issue ? box('dmr-callout warn dmr-stack', strong(t('token.issueTitle')), sub(snapshot.issue)) : null,
        box('dmr-card dmr-stack',
          box('dmr-heading', strong(t('token.disclaimerTitle'))),
          h('p', { className: 'dmr-token-copy' }, t('token.disclaimerReported')),
          h('p', { className: 'dmr-token-copy' }, t('token.disclaimerNonBill')),
          h('p', { className: 'dmr-token-copy' }, t('token.disclaimerInFlight')),
          h('p', { className: 'dmr-token-copy' }, t('token.disclaimerMissing')),
          h('p', { className: 'dmr-token-copy' }, t('token.disclaimerRetention', { maxRoots: snapshot.retention.maxRoots, maxSessions: snapshot.retention.maxSessionsPerRoot })),
          box('dmr-fact', sub(t('token.retentionLabel')), h('span', null, t('token.retentionValue', { maxRoots: snapshot.retention.maxRoots, maxSessions: snapshot.retention.maxSessionsPerRoot })))
        )
      )
    }
    function Cost({ draft, t, change, check, onEditAlias }) {
      const cs = draft && draft.costScheduler
      const checkResult = check || (cs ? validateCostScheduler(cs, draft.models, { allowNumericText: true }) : { ok: false, settings: null, errors: [] })
      const errors = checkResult && Array.isArray(checkResult.errors) ? checkResult.errors : []
      const errorFor = path => { const item = errors.find(entry => entry.path === path); return item ? t('cost.error.' + item.code) : '' }
      const errorForPrefix = prefix => { const item = errors.find(entry => entry.path === prefix || entry.path.startsWith(prefix + '.') || entry.path.startsWith(prefix + '[')); return item ? t('cost.error.' + item.code) : '' }
      const errorNode = path => errorFor(path) ? h('span', { className: 'dmr-field-error', role: 'alert' }, errorFor(path)) : null
      const prefixErrorNode = prefix => errorForPrefix(prefix) ? h('span', { className: 'dmr-field-error', role: 'alert' }, errorForPrefix(prefix)) : null
      const tierOptions = [['1', t('cost.tier1')], ['2', t('cost.tier2')], ['3', t('cost.tier3')]]
      const fmt = value => typeof value === 'number' && Number.isFinite(value) ? String(Math.round(value * 10000) / 10000) : '—'
      const models = draft && draft.models ? draft.models : {}
      const modes = draft && draft.modes ? draft.modes : {}
      const executorAlias = costBoundAliases(models, modes, 'executor')[0] || preferredModelAlias(models, modes)
      const editButton = executorAlias && onEditAlias ? btn(t('cost.editCandidates', { alias: executorAlias }), () => onEditAlias(executorAlias), { kind: 'quiet', icon: 'edit', title: t('cost.editCandidatesTitle') }) : null
      const enableCost = () => change(c => {
        if (!c.costScheduler || typeof c.costScheduler !== 'object' || Array.isArray(c.costScheduler)) c.costScheduler = defaultCostScheduler()
        else c.costScheduler.enabled = true
      })
      const quickSteps = h('ol', { className: 'dmr-cost-steps' }, h('li', { key: 'step1' }, t('cost.emptyStep1')), h('li', { key: 'step2' }, t('cost.emptyStep2')), h('li', { key: 'step3' }, t('cost.emptyStep3')))
      if (!cs || cs.enabled === false) {
        return box('dmr-stack',
          heading(t('cost.heading'), badge(t('cost.badgeDisabled'), '')),
          box('dmr-card dmr-stack',
            strong(t('cost.emptyTitle')),
            sub(t('cost.emptyBody')),
            strong(t('cost.valueTitle')),
            sub(t('cost.valueBody')),
            quickSteps,
            wrap(btn(t('cost.enable'), enableCost, { icon: 'plus', kind: 'primary' }), editButton)),
          box('dmr-callout', t('cost.candidatesMoved')))
      }
      const edit = fn => change(c => { if (c.costScheduler && typeof c.costScheduler === 'object') fn(c.costScheduler, c) })
      const setRoleTier = (role, value) => edit(cost => { const next = { executor: costRoleTier(cost, 'executor'), helper: costRoleTier(cost, 'helper') }; next[role] = Number(value); cost.roleTiers = next })
      const enabled = cs.enabled !== false
      const intro = box('dmr-card dmr-stack dmr-guard-intro',
        h('p', null, t('cost.intro')), h('p', null, t('cost.roleScope')), h('p', null, t('cost.costExplanation')), h('p', null, t('cost.runtimeNote')))
      const settingsCard = box('dmr-card dmr-stack',
        box('dmr-heading', strong(t('cost.settingsTitle'))),
        field(t('cost.enabled'), h(Fragment, null, h('span', { className: 'dmr-guard-check' }, h('input', { type: 'checkbox', checked: enabled, onChange: e => edit(cost => { cost.enabled = e.target.checked }) }), h('span', null, enabled ? t('cost.enabledOn') : t('cost.enabledOff'))), errorNode('enabled')), t('cost.enabledHint')),
        box('dmr-cost-grid',
          field(t('cost.timezone'), h(Fragment, null, input(cs.timezone ?? '', v => edit(cost => { cost.timezone = v }), { placeholder: 'Asia/Shanghai', maxLength: 80, spellCheck: false, 'aria-label': t('cost.timezoneAria') }), errorNode('timezone')), t('cost.timezoneHint')),
          field(t('cost.roleTiers.executor'), h(Fragment, null, select(String(costRoleTier(cs, 'executor')), tierOptions, v => setRoleTier('executor', v), { 'aria-label': t('cost.roleTiers.executor') }), errorNode('roleTiers.executor')), t('cost.roleTierHint')),
          field(t('cost.roleTiers.helper'), h(Fragment, null, select(String(costRoleTier(cs, 'helper')), tierOptions, v => setRoleTier('helper', v), { 'aria-label': t('cost.roleTiers.helper') }), errorNode('roleTiers.helper')), t('cost.roleTierHint'))))
      let peakCard
      if (!cs.peak || typeof cs.peak !== 'object' || Array.isArray(cs.peak)) {
        peakCard = box('dmr-card dmr-stack', box('dmr-heading', strong(t('cost.peakTitle'))), box('dmr-callout', t('cost.peakMissing')), wrap(btn(t('cost.addPeak'), () => edit(cost => { cost.peak = defaultCostPeak() }), { icon: 'plus' })))
      } else {
        const peak = cs.peak
        const weekdays = Array.isArray(peak.weekdays) ? peak.weekdays : []
        const windows = Array.isArray(peak.windows) ? peak.windows : []
        const weekdayChecks = [1, 2, 3, 4, 5, 6, 7].map(day => h('label', { key: 'cost-weekday-' + day, className: 'dmr-cost-day' },
          h('input', { type: 'checkbox', checked: weekdays.includes(day), onChange: e => edit(cost => { const current = Array.isArray(cost.peak.weekdays) ? cost.peak.weekdays : []; const next = e.target.checked ? [...new Set([...current, day])] : current.filter(item => item !== day); cost.peak.weekdays = next.sort((a, b) => a - b) }) }),
          h('span', null, t('cost.weekday.' + day))))
        const windowRows = windows.map((window, index) => h('div', { key: 'cost-window-' + index, className: 'dmr-cost-window' },
          field(t('cost.windowStart'), h(Fragment, null, input((window && window.start) || '', v => edit(cost => { cost.peak.windows[index].start = v }), { placeholder: '09:00', maxLength: 5, 'aria-label': t('cost.windowAriaStart', { index: index + 1 }) }), errorNode('peak.windows[' + index + '].start'))),
          field(t('cost.windowEnd'), h(Fragment, null, input((window && window.end) || '', v => edit(cost => { cost.peak.windows[index].end = v }), { placeholder: '12:00', maxLength: 5, 'aria-label': t('cost.windowAriaEnd', { index: index + 1 }) }), errorNode('peak.windows[' + index + '].end'))),
          btn(t('cost.remove'), () => edit(cost => { cost.peak.windows.splice(index, 1) }), { kind: 'quiet', title: t('cost.removeWindow') })))
        const skipDatesValue = Array.isArray(peak.skipDates) ? peak.skipDates.join(', ') : ''
        peakCard = box('dmr-card dmr-stack',
          box('dmr-heading', strong(t('cost.peakTitle'))),
          field(t('cost.weekdays'), h(Fragment, null, box('dmr-cost-weekdays', ...weekdayChecks), prefixErrorNode('peak.weekdays')), t('cost.weekdaysHint')),
          box('dmr-field', h('span', { className: 'dmr-field-label' }, t('cost.windows')), box('dmr-cost-windows', ...windowRows), wrap(btn(t('cost.addWindow'), () => edit(cost => { if (!Array.isArray(cost.peak.windows)) cost.peak.windows = []; cost.peak.windows.push({ start: '09:00', end: '10:00' }) }), { icon: 'plus' })), prefixErrorNode('peak.windows'), sub(t('cost.windowsHint'))),
          box('dmr-cost-grid dmr-cost-two',
            field(t('cost.multiplier'), h(Fragment, null, input(String(peak.multiplier ?? ''), v => edit(cost => { cost.peak.multiplier = v }), { type: 'number', min: 0, step: 'any', inputMode: 'decimal', 'aria-label': t('cost.multiplier') }), errorNode('peak.multiplier')), t('cost.multiplierHint')),
            field(t('cost.skipDates'), h(Fragment, null, input(skipDatesValue, v => edit(cost => { cost.peak.skipDates = v.split(/[,，\s]+/).map(item => item.trim()).filter(Boolean) }), { placeholder: t('cost.skipDatesPlaceholder'), spellCheck: false, 'aria-label': t('cost.skipDates') }), prefixErrorNode('peak.skipDates')), t('cost.skipDatesHint'))))
      }
      let previewCard
      if (!checkResult || !checkResult.ok) {
        previewCard = box('dmr-card dmr-stack', box('dmr-heading', strong(t('cost.previewTitle'))), box('dmr-callout warn', t('cost.previewUnavailable')))
      } else {
        const settings = checkResult.settings
        const preview = costPreview(settings, draft.models, draft.modes, Date.now())
        previewCard = box('dmr-card dmr-stack',
          box('dmr-heading', strong(t('cost.previewTitle'))),
          sub(t('cost.previewNote')),
          h('div', { className: 'dmr-cost-preview-now' },
            preview.local ? h('span', null, t('cost.previewNow', { date: preview.local.date, weekday: t('cost.weekday.' + preview.local.weekday), time: preview.local.time, timezone: settings.timezone })) : null,
            h('span', { className: 'dmr-wrap' }, badge(preview.peak.inPeak ? t('cost.previewPeakActive', { multiplier: fmt(preview.peak.multiplier) }) : t('cost.previewPeakInactive'), preview.peak.inPeak ? 'warn' : ''), sub(t('cost.peakReason.' + preview.peak.reason)))),
          ...['executor', 'helper'].map(role => {
            const pick = preview.roles[role]
            const bound = preview.bindings[role] || []
            const roleLabel = t(role === 'executor' ? 'cost.previewRoleExecutor' : 'cost.previewRoleHelper')
            return box('dmr-cost-preview-role',
              h('div', { className: 'dmr-cost-preview-role-head' }, wrap(strong(roleLabel), badge(t('cost.previewRoleTier', { tier: costRoleTier(settings, role) }), 'blue'))),
              pick ? h(Fragment, null,
                wrap(strong(t('cost.previewChoice', { alias: pick.alias })), badge(t('cost.previewEffective', { cost: fmt(pick.effectiveCost) }), pick.inPeak ? 'warn' : 'good')),
                sub(t('cost.previewDetail', { tier: pick.tier, basePrice: fmt(pick.basePrice), multiplier: fmt(pick.appliedMultiplier) })),
                sub(t('cost.previewCandidate', { index: pick.candidateIndex + 1 })))
                : sub(bound.length === 0 ? t('cost.previewNoBound') : t('cost.previewNoCandidate')),
              bound.length > 0 ? sub(t('cost.previewBoundAliases', { aliases: bound.join(' · ') })) : null)
          }),
          sub(t('cost.previewDisclaimer')))
      }
      return box('dmr-stack',
        heading(t('cost.heading'), wrap(badge(enabled ? t('cost.badgeEnabled') : t('cost.badgeDisabled'), enabled ? 'good' : ''), editButton)),
        intro, box('dmr-callout', t('cost.candidatesMoved')), settingsCard, peakCard, previewCard)
    }
        function Center({ ctx, t, props, call }) {
      const selectSession = props.useSessions
      const session = typeof selectSession === 'function' ? selectSession(s => Object.values((s && s.byId) || {}).find(v => v && v.retainedBy && v.retainedBy.mainView > 0)?.id) : undefined
      const [data, setData] = useState(null)
      const [draft, setDraft] = useState(null)
      const [busyKey, setBusyKey] = useState('busy.read')
      const [page, setPage] = useState('overview')
      const [section, setSection] = useState('alias')
      const [alias, setAlias] = useState('')
      const [mode, setMode] = useState('')
      const [message, setMessage] = useState(null)
      const [confirm, setConfirm] = useState(null)
      const [adding, setAdding] = useState(false)
      const [validation, setValidation] = useState(null)
      const [importPreview, setImportPreview] = useState(null)
      const [guardForm, setGuardForm] = useState(null)
      const [guardBaseRevision, setGuardBaseRevision] = useState(null)
      const [budgetForm, setBudgetForm] = useState(null)
      const [budgetBaseRevision, setBudgetBaseRevision] = useState(null)
      const bodyRef = useRef(null)
      const lock = useRef(false)
      const dataRef = useRef(null)
      const draftRef = useRef(null)
      const dirtyRef = useRef(false)
      const validationRef = useRef(null)
      const guardRef = useRef(null)
      const guardDirtyRef = useRef(false)
      const guardBaseRevisionRef = useRef(null)
      const budgetRef = useRef(null)
      const budgetDirtyRef = useRef(false)
      const budgetBaseRevisionRef = useRef(null)
      const fileRef = useRef(null)
      const downloadRef = useRef(null)
      const mountedRef = useRef(true)
      const initializedRef = useRef(false)
      const dataConfigSignature = data ? stableStringify(data.config) : ''
      const draftSignature = draft ? stableStringify(draft) : ''
      const dirty = !!draft && !!data && dataConfigSignature !== draftSignature
      const validated = !!validation && validation.ok === true && validation.signature === draftSignature && validation.revision === data?.revision
      const canSave = !!data && data.canSave === true
      const canUndo = canSave && !!data && (data.canUndo === true || (typeof data.count === 'number' && data.count > 0))
      const canExport = !!draft && validated
      const modelCheckResult = draft ? validateDraftModels(draft.models, { allowNumericText: true }) : null
      const modelInvalid = !!(modelCheckResult && !modelCheckResult.ok)
      const costCheckResult = draft && draft.costScheduler ? validateCostScheduler(draft.costScheduler, draft.models, { allowNumericText: true }) : null
      const costInvalid = !!(costCheckResult && !costCheckResult.ok)
      const invalidTitle = modelInvalid ? t('candidate.fixBeforeSubmit') : costInvalid ? t('cost.fixBeforeSubmit') : undefined
      const canSaveDraft = canSave && dirty && !busyKey && !modelInvalid && !costInvalid
      const runState = relayRunState(data)
      const runtimeForeign = runState.foreign
      const canApply = canSave && validated && !runtimeForeign && !busyKey && (dirty || runState.kind !== 'applied') && !modelInvalid && !costInvalid
      const guardSnapshot = data ? guardSnapshotView(data.quotaGuard) : null
      const guardDraftState = reconcileGuardForm({ localForm: guardForm, baseRevision: guardBaseRevision, snapshot: guardSnapshot })
      const guardDirty = guardDraftState.dirty
      const guardConflict = guardDraftState.conflict
      const guardCheck = guardForm && guardSnapshot ? validateGuardForm(guardForm) : { ok: false, settings: null, errors: {} }
      const canSaveGuard = !!guardSnapshot && guardSnapshot.canSave === true && guardCheck.ok === true && guardDirty && !guardConflict && !busyKey
      const budgetSnapshot = data ? usageLedgerView(data.usageLedger) : null
      const budgetDraftState = reconcileTokenBudgetForm({ localForm: budgetForm, baseRevision: budgetBaseRevision, snapshot: budgetSnapshot })
      const budgetDirty = budgetDraftState.dirty
      const budgetConflict = budgetDraftState.conflict
      const budgetCheck = budgetForm && budgetSnapshot ? validateTokenBudgetForm(budgetForm) : { ok: false, settings: null, errors: {} }
      const canSaveBudget = !!budgetSnapshot && budgetSnapshot.canSave === true && budgetCheck.ok === true && budgetDirty && !budgetConflict && !busyKey
      const runBadge = runState.kind === 'applied' ? { text: t('status.applied'), tone: 'good' }
        : runState.kind === 'startup-failed' ? { text: t('status.startupFailed'), tone: 'warn' }
        : runState.kind === 'old-running' ? { text: t('status.oldRunning'), tone: 'warn' }
        : runState.kind === 'draft-running' ? { text: t('status.draftRunning'), tone: 'warn' }
        : null
      const statusBadges = [
        runtimeForeign && badge(t('status.foreign'), 'warn'),
        !canSave && badge(t('status.readOnly'), 'warn'),
        runBadge && badge(runBadge.text, runBadge.tone),
        dirty && badge(t('status.dirty'), 'warn'),
        validated && badge(t('status.validated'), 'good'),
        !runBadge && !dirty && !validated && canSave && badge(t('status.savedPending')),
      ].filter(Boolean)
      const busy = busyKey ? t(busyKey) : ''
      dataRef.current = data
      draftRef.current = draft
      dirtyRef.current = dirty
      validationRef.current = validation
      guardRef.current = guardForm
      guardDirtyRef.current = guardDirty
      guardBaseRevisionRef.current = guardBaseRevision
      budgetRef.current = budgetForm
      budgetDirtyRef.current = budgetDirty
      budgetBaseRevisionRef.current = budgetBaseRevision
      const report = (text, warn = false) => setMessage({ text, warn })
      const applyValidation = next => { validationRef.current = next; setValidation(next) }
      const errorText = error => error && error.message ? error.message : t('error.unknown')

      async function run(labelKey, fn) {
        if (lock.current) return undefined
        lock.current = true
        setBusyKey(labelKey); setMessage(null); setConfirm(null)
        try { return await fn() }
        catch (error) { report(errorText(error), true); return undefined }
        finally { lock.current = false; if (mountedRef.current) setBusyKey(null) }
      }

      function applyGuardDraft(next) {
        guardRef.current = next.form
        guardDirtyRef.current = next.dirty
        guardBaseRevisionRef.current = next.baseRevision
        setGuardForm(next.form)
        setGuardBaseRevision(next.baseRevision)
      }

      function applyBudgetDraft(next) {
        budgetRef.current = next.form
        budgetDirtyRef.current = next.dirty
        budgetBaseRevisionRef.current = next.baseRevision
        setBudgetForm(next.form)
        setBudgetBaseRevision(next.baseRevision)
      }

      function normalizeDraftForSubmit() {
        const current = draftRef.current
        if (!current) return { ok: true }
        const modelChecked = validateDraftModels(current.models, { allowNumericText: true })
        if (!modelChecked.ok) return { ok: false, scope: 'models', errors: modelChecked.errors }
        let costChecked = null
        if (current.costScheduler) {
          costChecked = validateCostScheduler(current.costScheduler, current.models, { allowNumericText: true })
          if (!costChecked.ok) return { ok: false, scope: 'cost', errors: costChecked.errors }
        }
        const modelsChanged = stableStringify(current.models) !== stableStringify(modelChecked.models)
        const costChanged = !!(costChecked && stableStringify(current.costScheduler) !== stableStringify(costChecked.settings))
        if (modelsChanged || costChanged) {
          const next = structuredClone(current)
          next.models = modelChecked.models
          if (costChecked) next.costScheduler = costChecked.settings
          draftRef.current = next
          dirtyRef.current = stableStringify(next) !== (dataRef.current ? stableStringify(dataRef.current.config) : '')
          setDraft(next)
          applyValidation(null)
        }
        return { ok: true }
      }

      async function snapshot(reset = false, discardGuard = false, discardBudget = false) {
        const raw = await call({ action: 'read', session })
        if (!raw || typeof raw.config !== 'object') throw new Error(t('error.loadTitle'))
        const result = { ...raw, quotaGuard: guardSnapshotView(raw.quotaGuard), usageLedger: usageLedgerView(raw.usageLedger) }
        const hadData = !!dataRef.current
        if (!reset && dirtyRef.current && hadData && result.revision !== dataRef.current.revision) throw new Error(t('msg.externalChanged'))
        dataRef.current = result
        setData(result)
        if (reset || !dirtyRef.current || !hadData) {
          const next = structuredClone(result.config)
          draftRef.current = next
          dirtyRef.current = false
          setDraft(next)
          applyValidation(null)
          setAdding(false)
          if (reset) setImportPreview(null)
        }
        applyGuardDraft(reconcileGuardForm({
          localForm: guardDirtyRef.current && !discardGuard ? guardRef.current : null,
          baseRevision: guardBaseRevisionRef.current,
          snapshot: result.quotaGuard,
          discard: discardGuard,
        }))
        applyBudgetDraft(reconcileTokenBudgetForm({
          localForm: budgetDirtyRef.current && !discardBudget ? budgetRef.current : null,
          baseRevision: budgetBaseRevisionRef.current,
          snapshot: result.usageLedger,
          discard: discardBudget,
        }))
        return result
      }

      function refreshFromServer(reset = false, noticeKey = null) {
        return run('busy.read', async () => {
          await snapshot(reset, reset, reset)
          if (noticeKey) report(t(noticeKey), false)
        })
      }

      function refreshProviders(notice) {
        if (typeof notice === 'string') return run('busy.read', async () => { await snapshot(false); report(notice, false) })
        return refreshFromServer(false)
      }

      function change(fn) {
        if (lock.current || !draftRef.current) return
        const next = structuredClone(draftRef.current)
        fn(next)
        draftRef.current = next
        dirtyRef.current = stableStringify(next) !== (dataRef.current ? stableStringify(dataRef.current.config) : '')
        setDraft(next)
        applyValidation(null)
        setMessage(null)
        setConfirm(null)
        setImportPreview(null)
      }

      function changeGuard(fn) {
        if (lock.current || !guardRef.current || !dataRef.current) return
        const next = { ...guardRef.current }
        fn(next)
        const wasDirty = guardDirtyRef.current
        const baseRevision = wasDirty ? guardBaseRevisionRef.current : (dataRef.current.quotaGuard ? dataRef.current.quotaGuard.revision : null)
        applyGuardDraft(reconcileGuardForm({ localForm: next, baseRevision, snapshot: dataRef.current.quotaGuard }))
        setMessage(null)
        setConfirm(null)
      }

      function discardGuard() {
        if (lock.current || !dataRef.current) return
        applyGuardDraft(reconcileGuardForm({ snapshot: dataRef.current.quotaGuard, discard: true }))
        report(t('msg.guardDiscarded'), false)
      }

      function saveGuard() {
        if (lock.current || !dataRef.current || !dataRef.current.quotaGuard) return
        const state = reconcileGuardForm({ localForm: guardRef.current, baseRevision: guardBaseRevisionRef.current, snapshot: dataRef.current.quotaGuard })
        if (state.conflict) { report(t('guard.saveDisabled.conflict'), true); return }
        const payload = guardSavePayload(guardRef.current, { revision: guardBaseRevisionRef.current })
        if (!payload) { report(t('guard.error.invalid'), true); return }
        if (dataRef.current.quotaGuard.canSave !== true) { report(t('guard.saveDisabled.readOnly'), true); return }
        return run('busy.guardSave', async () => {
          const outcome = (await call(payload)) || {}
          const latest = guardSnapshotView(outcome.quotaGuard)
          if (!latest) throw new Error(t('error.guardSave'))
          const merged = mergeGuardSnapshot(dataRef.current, latest)
          dataRef.current = merged
          setData(merged)
          applyGuardDraft(reconcileGuardForm({ snapshot: latest }))
          if (outcome.warn === true) report(outcome.message || t('msg.guardSavedWarn'), true)
          else report(t('msg.guardSaved'), false)
        })
      }

      function changeBudget(value) {
        if (lock.current || !budgetRef.current || !dataRef.current) return
        const next = { ...budgetRef.current, maxTokens: value }
        const snapshot = usageLedgerView(dataRef.current.usageLedger)
        const wasDirty = budgetDirtyRef.current
        const baseRevision = wasDirty ? budgetBaseRevisionRef.current : (snapshot ? snapshot.revision : null)
        applyBudgetDraft(reconcileTokenBudgetForm({ localForm: next, baseRevision, snapshot }))
        setMessage(null)
        setConfirm(null)
      }

      function discardBudget() {
        if (lock.current || !dataRef.current) return
        applyBudgetDraft(reconcileTokenBudgetForm({ snapshot: dataRef.current.usageLedger, discard: true }))
        report(t('msg.budgetDiscarded'), false)
      }

      function saveBudget() {
        if (lock.current || !dataRef.current) return
        const snapshot = usageLedgerView(dataRef.current.usageLedger)
        if (!snapshot) { report(t('token.unavailableBackend'), true); return }
        const state = reconcileTokenBudgetForm({ localForm: budgetRef.current, baseRevision: budgetBaseRevisionRef.current, snapshot })
        if (state.conflict) { report(t('token.saveDisabled.conflict'), true); return }
        const payload = budgetSavePayload(budgetRef.current, { revision: budgetBaseRevisionRef.current, session })
        if (!payload) { report(t('token.error.invalid'), true); return }
        if (snapshot.canSave !== true) { report(t('token.saveDisabled.readOnly'), true); return }
        return run('busy.budgetSave', async () => {
          const outcome = (await call(payload)) || {}
          const latest = usageLedgerView(outcome.usageLedger)
          if (!latest) throw new Error(t('error.budgetSave'))
          const merged = mergeUsageLedgerSnapshot(dataRef.current, latest)
          dataRef.current = merged
          setData(merged)
          applyBudgetDraft(reconcileTokenBudgetForm({ snapshot: latest }))
          if (outcome.warn === true) report(t('msg.budgetSavedWarn'), true)
          else report(t('msg.budgetSaved'), false)
        })
      }

      function go(id, part) {
        if (lock.current) return
        if (part) setSection(part)
        setPage(id); setAdding(false); setConfirm(null)
        if (bodyRef.current) bodyRef.current.scrollTop = 0
      }

      function openAlias(target) {
        if (lock.current || !draftRef.current || !target || !draftRef.current.models || !draftRef.current.models[target]) return
        setAlias(target)
        setSection('alias')
        go('models')
      }

      function exitCenter() {
        if (ctx.layout && typeof ctx.layout.selectPanel === 'function') ctx.layout.selectPanel(null)
      }

      function requestExit() {
        if (lock.current) return
        const draftEdited = dirtyRef.current, guardEdited = guardDirtyRef.current, budgetEdited = budgetDirtyRef.current
        if (budgetEdited) setConfirm({ kind: draftEdited || guardEdited ? 'exitAll' : 'budgetExit' })
        else if (draftEdited && guardEdited) setConfirm({ kind: 'exitBoth' })
        else if (draftEdited) setConfirm({ kind: 'exit' })
        else if (guardEdited) setConfirm({ kind: 'guardExit' })
        else exitCenter()
      }

      function requestRefresh() {
        if (lock.current) return
        const draftEdited = dirtyRef.current, guardEdited = guardDirtyRef.current, budgetEdited = budgetDirtyRef.current
        if (budgetEdited) setConfirm({ kind: draftEdited || guardEdited ? 'refreshAll' : 'budgetRefresh' })
        else if (draftEdited && guardEdited) setConfirm({ kind: 'refreshBoth' })
        else if (draftEdited) setConfirm({ kind: 'refresh' })
        else if (guardEdited) setConfirm({ kind: 'guardRefresh' })
        else refreshFromServer(false)
      }

      function discardDraft() {
        if (!dataRef.current) return
        const next = structuredClone(dataRef.current.config)
        draftRef.current = next
        dirtyRef.current = false
        setDraft(next)
        applyValidation(null)
        setImportPreview(null)
        setAdding(false)
        report(t('msg.discarded'), false)
      }

      function checkDraft() {
        if (!draftRef.current || !dataRef.current) return
        const draftState = normalizeDraftForSubmit()
        if (!draftState.ok) { report(draftState.scope === 'models' ? t('candidate.invalidBeforeSubmit') : t('cost.invalidBeforeSubmit'), true); return }
        return run('busy.validate', async () => {
          const signature = stableStringify(draftRef.current)
          const revision = dataRef.current.revision
          const result = (await call({ action: 'check', config: draftRef.current, revision })) || {}
          const warnings = Array.isArray(result.warnings) ? result.warnings.map(warningText) : []
          const next = { ok: warnings.length === 0, warnings, signature, revision }
          applyValidation(next)
          if (!next.ok) report(t('msg.validationFailed', { count: warnings.length }) + '\n' + warnings.join('\n'), true)
          else report(t('msg.validationPassed'), false)
        })
      }

      function saveDraft() {
        if (!canSave || lock.current || !draftRef.current || !dataRef.current) return
        const draftState = normalizeDraftForSubmit()
        if (!draftState.ok) { report(draftState.scope === 'models' ? t('candidate.invalidBeforeSubmit') : t('cost.invalidBeforeSubmit'), true); return }
        return run('busy.saveDraft', async () => {
          const outcome = (await call({ action: 'save', saveOnly: true, config: draftRef.current, revision: dataRef.current.revision })) || {}
          const fresh = await snapshot(true, false)
          const freshKind = relayRunState(fresh).kind
          if (outcome.warn === true) report(outcome.message || (freshKind === 'startup-failed' ? t('msg.startupFailed') : t('msg.savedNotApplied')), true)
          else if (freshKind === 'applied') report(t('msg.draftSavedApplied'), false)
          else if (freshKind === 'startup-failed') report(t('msg.startupFailed'), true)
          else report(t('msg.draftSaved'), false)
        })
      }

      function applyDraft() {
        if (!canSave || lock.current || !draftRef.current || !dataRef.current) return
        const draftState = normalizeDraftForSubmit()
        if (!draftState.ok) { report(draftState.scope === 'models' ? t('candidate.invalidBeforeSubmit') : t('cost.invalidBeforeSubmit'), true); return }
        return run('busy.apply', async () => {
          const signature = stableStringify(draftRef.current)
          const ok = validationRef.current && validationRef.current.ok === true && validationRef.current.signature === signature && validationRef.current.revision === dataRef.current.revision
          if (!ok) { report(t('apply.needValidate'), true); return }
          const outcome = (await call({ action: 'save', saveOnly: false, config: draftRef.current, revision: dataRef.current.revision })) || {}
          const fresh = await snapshot(true, false)
          const freshKind = relayRunState(fresh).kind
          if (outcome.warn === true) report(outcome.message || (freshKind === 'startup-failed' ? t('msg.startupFailed') : t('msg.savedNotApplied')), true)
          else if (freshKind !== 'applied') report(freshKind === 'startup-failed' ? t('msg.startupFailed') : t('msg.savedNotApplied'), true)
          else report(t('msg.appliedWithNewSession'), false)
        })
      }

      function undoChange() {
        if (!canUndo || lock.current || !dataRef.current) return
        return run('busy.undo', async () => {
          const outcome = (await call({ action: 'undo', revision: dataRef.current.revision })) || {}
          const fresh = await snapshot(true, false)
          const freshKind = relayRunState(fresh).kind
          if (outcome.warn === true) report(outcome.message || (freshKind === 'startup-failed' ? t('msg.startupFailed') : t('msg.savedNotApplied')), true)
          else if (freshKind !== 'applied') report(freshKind === 'startup-failed' ? t('msg.startupFailed') : t('msg.savedNotApplied'), true)
          else report(t('msg.undoneWithNewSession'), false)
        })
      }

      function requestUndo() { if (canUndo) setConfirm({ kind: 'undo' }) }
      function requestDiscard() { if (dirty) setConfirm({ kind: 'discard' }) }
      function requestApply() { if (canApply) setConfirm({ kind: 'apply' }) }

      function acceptConfirm() {
        const kind = confirm && confirm.kind
        setConfirm(null)
        if (kind === 'apply') applyDraft()
        else if (kind === 'undo') undoChange()
        else if (kind === 'discard') discardDraft()
        else if (kind === 'refresh' || kind === 'refreshBoth' || kind === 'guardRefresh' || kind === 'budgetRefresh' || kind === 'refreshAll') refreshFromServer(true)
        else if (kind === 'exit' || kind === 'exitBoth' || kind === 'guardExit' || kind === 'budgetExit' || kind === 'exitAll') exitCenter()
        else if (kind === 'import' && fileRef.current) fileRef.current.click()
      }

      function requestImport() {
        if (lock.current) return
        if (dirtyRef.current) { setConfirm({ kind: 'import' }); return }
        if (fileRef.current) fileRef.current.click()
      }

      function onFileChange(event) {
        const file = event.target.files && event.target.files[0]
        event.target.value = ''
        if (!file) return undefined
        return run('busy.import', async () => {
          try {
            if (file.size > RELAY_IMPORT_LIMIT) throw new RelayFormatError('tooLarge', { max: 512 })
            const parsed = parseRelayImport(await file.text())
            if (!dataRef.current) throw new Error(t('error.loadTitle'))
            const next = structuredClone(parsed.config)
            draftRef.current = next
            dirtyRef.current = stableStringify(next) !== stableStringify(dataRef.current.config)
            setDraft(next)
            applyValidation(null)
            setImportPreview({ name: file.name, summary: parsed.summary })
            setAdding(false)
            report(t('msg.imported'), false)
          } catch (error) {
            report(error instanceof RelayFormatError ? relayErrorText(error, t) : t('error.importRead'), true)
          }
        })
      }

      function downloadJson() {
        if (lock.current) return
        try {
          const current = draftRef.current
          const revision = dataRef.current ? dataRef.current.revision : undefined
          const payload = createRelayExport(current, validationRef.current, stableStringify(current), revision)
          const blob = new Blob([payload.text], { type: 'application/json;charset=utf-8' })
          const url = URL.createObjectURL(blob)
          const anchor = downloadRef.current
          if (!anchor) throw new Error('download anchor unavailable')
          anchor.href = url
          anchor.download = payload.filename
          anchor.click()
          setTimeout(() => URL.revokeObjectURL(url), 1000)
          report(t('export.done'), false)
        } catch (error) {
          report(error instanceof RelayFormatError ? relayErrorText(error, t) : t('export.failed'), true)
        }
      }

      useEffect(() => {
        mountedRef.current = true
        return () => { mountedRef.current = false }
      }, [])

      useEffect(() => {
        if (initializedRef.current && dirtyRef.current) { report(t('msg.sessionChanged'), true); return }
        initializedRef.current = true
        refreshFromServer(false)
      }, [session])

      useEffect(() => {
        if (!dirty && !guardDirty && !budgetDirty) return undefined
        const handler = event => { event.preventDefault(); event.returnValue = '' }
        window.addEventListener('beforeunload', handler)
        return () => window.removeEventListener('beforeunload', handler)
      }, [dirty, guardDirty, budgetDirty])

      useEffect(() => {
        if (!confirm) return undefined
        const handler = event => { if (event.key === 'Escape') { event.preventDefault(); setConfirm(null) } }
        window.addEventListener('keydown', handler)
        return () => window.removeEventListener('keydown', handler)
      }, [confirm])

      function pageContent() {
        if (!draft) return null
        const dataProviders = Array.isArray(data.providers) ? data.providers : []
        const models = Object.keys(draft.models || {})
        const modes = Object.keys(draft.modes || {})
        const id = modes.includes(mode) ? mode : modes[0]
        const name = models.includes(alias) ? alias : preferredModelAlias(draft.models, draft.modes)
        const m = id ? draft.modes[id] : null
        const rt = data.runtime || {}
        const primaryNames = { lead: t('primary.lead'), execute: t('primary.execute'), review: t('primary.review') }
        const slotNames = { executor: t('slot.executor'), helper: t('slot.helper'), reviewer: t('slot.reviewer') }
        const modePick = id ? select(id, modes.map(k => [k, draft.modes[k].name]), v => { setMode(v); setAdding(false) }, { 'aria-label': t('overview.modeAria') }) : null
        const setModeField = (k, v) => change(c => {
          nonempty(c.modes[id], k, v)
        })

        if (page === 'overview') {
          const used = new Set(Object.values(draft.models || {}).flatMap(model => modelCandidatesOf(model).map(candidate => candidate.provider).filter(Boolean)))
          const ready = dataProviders.filter(p => used.has(p.id) && p.registered).length
          const summaryKeys = runState.kind === 'applied' ? ['summary.active.title', 'summary.active.body']
            : runState.kind === 'startup-failed' ? ['summary.startupFailed.title', 'summary.startupFailed.body']
            : runState.kind === 'old-running' ? ['summary.oldRunning.title', 'summary.oldRunning.body']
            : runState.kind === 'draft-running' ? ['summary.draftRunning.title', 'summary.draftRunning.body']
            : ['summary.pending.title', 'summary.pending.body']
          const summaryTitle = dirty ? t('summary.dirty.title') : t(summaryKeys[0])
          const summaryBody = dirty ? t(validated ? 'summary.dirty.validated' : 'summary.dirty.body') : t(summaryKeys[1])
          const stat = (label, value, target, part) => h('button', { type: 'button', className: 'dmr-stat', onClick: () => go(target, part) }, sub(label), row(strong(value), glyph('next', 14)))
          const exportTitle = canExport ? t('migration.exportDesc') : validation && validation.ok ? t('export.stale') : t('export.needValidate')
          return box('dmr-stack',
            box('dmr-card dmr-summary dmr-stack',
              box('dmr-summary-main',
                box('dmr-stack dmr-summary-copy',
                  box('dmr-heading', wrap(strong(summaryTitle), badge(data.storage === 'profile' ? t('storage.profile') : t('storage.unknown'), data.storage === 'profile' ? 'blue' : 'warn'), ...statusBadges),
                  sub(summaryBody))),
                wrap(btn(t('action.openDiagnostics'), () => go('diagnostics'), { icon: 'pulse', kind: 'quiet' }))),
              !canSave && box('dmr-callout warn', t('summary.readOnly')),
              runtimeForeign ? box('dmr-callout warn', t('runtime.foreign')) : rt.issue && box('dmr-callout warn', rt.issue),
              used.size > ready && box('dmr-callout warn dmr-wrap', h('span', null, t('overview.unregistered', { count: used.size - ready })), btn(t('overview.configureModels'), () => go('models', 'alias'), { icon: 'layers' })),
              box('dmr-stats', stat(t('summary.stat.providers'), ready + ' / ' + used.size, 'models', 'provider'), stat(t('summary.stat.models'), models.length, 'models'), stat(t('summary.stat.modes'), modes.length, 'modes'))),
            legacyNoticeOf(data, t),
            heading(t('section.flow'), modePick),
            id ? box('dmr-card dmr-stack',
              box('dmr-heading', wrap(strong(m.name), badge('relay-' + id), badge(primaryNames[m.role] || m.role, 'blue')), btn(t('action.editBindings'), () => { setMode(id); go('modes') }, { icon: 'edit' })),
              h(Flow, { config: draft, mode: id, t })) : box('dmr-card dmr-stack', sub(t('overview.noModes')), wrap(btn(t('action.addMode'), () => go('modes'), { icon: 'plus' }))),
            heading(t('section.aliases'), btn(t('action.manageModels'), () => go('models'), { kind: 'quiet' })),
            box('dmr-list', ...models.map(k => {
              const model = draft.models[k]
              const route = mainRoute(model)
              const provider = dataProviders.find(p => p.id === (route && route.provider))
              return h('button', { key: k, className: 'dmr-line', type: 'button', onClick: () => { setAlias(k); go('models', 'alias') } }, glyph('layers'), box('dmr-description', strong(k), sub(route ? route.provider : t('flow.optional'))), box('dmr-description', route ? route.model : '—', sub(route ? effortsLabel(route.reasoningEffort, t) : t('flow.adapterDefault'))), badge(provider && provider.registered ? t('provider.registered') : t('provider.unregistered'), provider && provider.registered ? 'good' : 'warn'), glyph('next', 15))
            })),
            models.length === 0 && box('dmr-card', sub(t('overview.noModels'))),
            box('dmr-card dmr-stack dmr-migration',
              heading(t('section.migration')),
              box('dmr-migration-row', box('dmr-description', strong(t('migration.importTitle')), sub(t('migration.importDesc'))), btn(t('action.import'), requestImport, { icon: 'upload', disabled: !!busyKey })),
              box('dmr-migration-row', box('dmr-description', strong(t('migration.exportTitle')), sub(t('migration.exportDesc'))), btn(t('action.export'), downloadJson, { icon: 'download', disabled: !canExport || !!busyKey, title: exportTitle })),
              importPreview && box('dmr-callout good dmr-stack', strong(t('import.previewTitle')), sub(t('import.previewText', { name: importPreview.name, models: importPreview.summary.models, modes: importPreview.summary.modes }))))
          )
        }

        if (page === 'guard') return h(Guard, { data, t, form: guardForm, dirty: guardDirty, conflict: guardConflict, check: guardCheck, busy: !!busyKey, canSave: canSaveGuard, change: changeGuard, save: saveGuard, discard: discardGuard })

        if (page === 'cost') return h(Cost, { draft, t, change, check: costCheckResult, onEditAlias: openAlias })

        if (page === 'diagnostics') return box('dmr-stack', h(Diagnostics, { data, t }), h(TokenBudget, { data, t, form: budgetForm, dirty: budgetDirty, conflict: budgetConflict, check: budgetCheck, busy: !!busyKey, canSave: canSaveBudget, change: changeBudget, save: saveBudget, discard: discardBudget }))

        if (page === 'models') {
          return box('dmr-stack',
            segments([['alias', t('tabs.aliases')], ['provider', t('tabs.providers')]], section, v => { setSection(v); setAdding(false) }, t('nav.models')),
            section === 'provider' ? h(Providers, { ctx, t, call, report, refresh: refreshProviders, render: props.renderFactorySlot, data }) :
            box('dmr-stack',
              heading(t('heading.chooseModel'), btn(adding ? t('action.cancel') : t('action.addAlias'), () => setAdding(!adding), { icon: adding ? null : 'plus', disabled: models.length >= 32 })),
              models.length > 0 ? segments(models.map(k => [k, k]), name, k => { setAlias(k); setAdding(false) }, t('tabs.aliases')) : sub(t('aliases.empty')),
              adding && h(Add, { key: 'add-model', kind: 'model', t, create: k => {
                if (models.includes(k)) return false
                const base = name ? draft.models[name] : { provider: dataProviders[0] ? dataProviders[0].id : '', model: '' }
                const copy = structuredClone(base)
                change(c => { c.models[k] = copy })
                setAlias(k); setAdding(false); return true
              } }),
              name ? h(ModelEditor, { key: name, name, model: draft.models[name], providers: dataProviders, change: fn => change(c => fn(c.models[name])), call, report, busy: !!busyKey, run, t, errors: modelCheckResult && !modelCheckResult.ok ? modelCheckResult.errors.filter(error => error.alias === name) : [] }) : box('dmr-card', sub(t('aliases.empty'))),
              wrap(sub(t('aliases.needProvider')), btn(t('action.manageProviders'), () => go('models', 'provider'), { kind: 'link' })),
              heading(t('aliases.usedByModes')),
              box('dmr-list', ...modes.filter(k => ['primary', 'executor', 'helper', 'reviewer'].some(field => draft.modes[k][field] === name)).map(k => {
                const entry = draft.modes[k]
                const boundNames = Object.entries({ primary: primaryNames[entry.role], ...slotNames }).filter(([field]) => entry[field] === name).map(pair => pair[1])
                return h('button', { className: 'dmr-line', type: 'button', key: k, onClick: () => { setMode(k); go('modes') } }, strong(entry.name), sub(boundNames.join(' / ')), glyph('next'))
              })),
              !modes.some(k => ['primary', 'executor', 'helper', 'reviewer'].some(field => draft.modes[k][field] === name)) && sub(t('aliases.notBound'))
            )
          )
        }

        return box('dmr-stack',
          heading(t('nav.modes'), wrap(modePick, btn(adding ? t('action.cancel') : t('action.addMode'), () => setAdding(!adding), { icon: adding ? null : 'plus', disabled: modes.length >= 24 || models.length === 0 }))),
          adding && h(Add, { key: 'add-mode', kind: 'mode', t, create: (k, role) => {
            if (modes.includes(k)) return false
            const base = m || draft.modes[modes[0]] || { primary: models[0] }
            if (!base) return false
            change(c => {
              const next = { name: k, role, primary: base.primary || models[0] }
              if (role === 'lead') next.executor = base.executor || base.primary || models[0]
              c.modes[k] = next
            })
            setMode(k); setAdding(false); return true
          } }),
          m ? box('dmr-card dmr-stack',
            box('dmr-heading', strong('relay-' + id), badge(primaryNames[m.role] || m.role, 'blue')),
            field(t('mode.nameLabel'), input(m.name, v => setModeField('name', v), { maxLength: 64 })),
            row(glyph('shield'), sub(t('mode.role.' + m.role))),
            h(Flow, { config: draft, mode: id, t, change: setModeField, onEditAlias: openAlias }),
            h('details', null, h('summary', null, t('mode.extra')), box('dmr-stack dmr-details-body',
              field(t('mode.currentInstruction'), h('textarea', { className: 'dmr-input', maxLength: 4000, value: m.instruction || '', onChange: e => setModeField('instruction', e.target.value) })),
              field(t('mode.allInstruction'), h('textarea', { className: 'dmr-input', maxLength: 4000, value: draft.instruction || '', onChange: e => change(c => nonempty(c, 'instruction', e.target.value)) })),
              sub(t('mode.instructionHint'))))) : box('dmr-card', sub(t('overview.noModes'))),
          box('dmr-callout', t('mode.note'))
        )
      }

      const tabs = [['overview', t('nav.overview')], ['models', t('nav.models')], ['modes', t('nav.modes')], ['guard', t('nav.guard')], ['cost', t('nav.cost')], ['diagnostics', t('nav.diagnostics')]]
      let content = null
      if (!draft) content = box('dmr-card dmr-empty dmr-stack', strong(busyKey ? t('busy.read') : t('error.loadTitle')), sub(t('error.loadBody')), busyKey && h('progress', { 'aria-label': busy }), !busyKey && wrap(btn(t('action.retry'), () => refreshFromServer(false), { icon: 'refresh' })))
      else content = pageContent()
      const footerVisible = !!busyKey || !!message || !!confirm || (!!draft && page !== 'guard')
      const label = t('action.close')
      return h('section', { className: 'dmr-center', 'aria-label': t('title') },
        h('style', null, css),
        h('input', { ref: fileRef, type: 'file', accept: '.json,application/json', className: 'dmr-hidden', tabIndex: -1, 'aria-label': t('import.fileAria'), onChange: onFileChange }),
        h('a', { ref: downloadRef, className: 'dmr-hidden', hidden: true, tabIndex: -1, 'aria-hidden': true, download: RELAY_EXPORT_NAME }, RELAY_EXPORT_NAME),
        h('div', { className: 'dmr-body', ref: bodyRef }, box('dmr-width',
          h('header', { className: 'dmr-header' },
            box('dmr-brand', box('dmr-brand-mark', glyph('cluster', 23)), box('dmr-brand-copy', h('h1', null, t('title')), sub(t('subtitle')))),
            wrap(btn(t('action.refresh'), requestRefresh, { icon: 'refresh', kind: 'quiet', disabled: !!busyKey }), btn(t('action.back'), requestExit, { icon: 'back', kind: 'quiet', disabled: !!busyKey }))),
          box('dmr-navwrap',
            h('nav', { className: 'dmr-tabs', 'aria-label': t('title') }, ...tabs.map(([id, title]) => h('button', { type: 'button', key: id, disabled: !!busyKey, onClick: () => go(id), 'aria-current': id === page ? 'page' : undefined }, title))),
            h('div', { className: 'dmr-steps', 'aria-label': t('steps.aria') }, ...['steps.one', 'steps.two', 'steps.three'].map(key => h('span', { key, className: 'dmr-step' }, t(key))))),
          h('fieldset', { className: 'dmr-content', disabled: !!busyKey }, content))),
        footerVisible && h('footer', { className: 'dmr-footer' }, box('dmr-width',
          busyKey && box('dmr-busy', h('progress', { 'aria-label': busy }), h('span', null, busy)),
          message && h('div', { className: 'dmr-feedback ' + (message.warn ? 'warn' : 'good'), role: message.warn ? 'alert' : 'status' }, h('span', null, message.text), btn(t('action.close'), () => setMessage(null), { kind: 'quiet', ariaLabel: label })),
          confirm && !busyKey ? h('div', { className: 'dmr-confirm', role: 'alertdialog', 'aria-label': t('confirm.' + confirm.kind + '.title') },
            box('dmr-description', strong(t('confirm.' + confirm.kind + '.title')), sub(t('confirm.' + confirm.kind + '.body'))),
            wrap(btn(t('action.cancel'), () => setConfirm(null), { autoFocus: true }), btn(t('confirm.' + confirm.kind + '.button'), acceptConfirm, { kind: confirm.kind === 'discard' ? '' : 'primary' }))) :
          (draft && data && page !== 'guard' && box('dmr-actions',
            box('dmr-actions-status', wrap(
              ...statusBadges,
              dirty && btn(t('action.discard'), requestDiscard, { kind: 'quiet', disabled: !!busyKey })
            ), sub(runtimeForeign ? t('runtime.foreign') : t('footer.persistNote'))),
            wrap(
              btn(t('action.undo'), requestUndo, { icon: 'undo', kind: 'quiet', disabled: !canUndo || !!busyKey, title: !canSave ? t('undo.readOnly') : !canUndo ? t('undo.none') : t('confirm.undo.body') }),
              btn(t('action.validate'), checkDraft, { icon: 'check', disabled: !!busyKey || modelInvalid || costInvalid, title: invalidTitle }),
              btn(t('action.saveDraft'), saveDraft, { icon: 'save', disabled: !canSaveDraft, title: invalidTitle || (!canSave ? t('save.readOnly') : !dirty ? t('save.needDirty') : t('footer.persistNote')) }),
              btn(t('action.apply'), requestApply, { kind: 'primary', icon: 'check', disabled: !canApply, title: invalidTitle || (!canSave ? t('apply.readOnly') : runtimeForeign ? t('runtime.foreign') : !validated ? t('apply.needValidate') : runState.kind === 'applied' && !dirty ? t('apply.noChanges') : t('footer.applyHint')) })
            )
          ))
        ))
      )
    }

    return {
      inject: ['slots', 'locale', 'connection', 'layout'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(key, { zh: UI.zh, en: UI.en }), 'model relay center locale')
        const t = ctx.locale.bind(key)
        const abort = new AbortController()
        async function call(payload) {
          let result
          try { result = await ctx.connection.rpc.call('/api', endpoint, payload, abort.signal) }
          catch { throw new Error(t('error.connect')) }
          if (!result || !result.ok) throw new Error(result && result.error && result.error.message ? result.error.message : t('error.unknown'))
          return result.value
        }
        const Panel = props => h(Center, { ctx, t, props, call })
        const Icon = ({ size, active }) => glyph('cluster', size || 20, active ? 2 : 1.65)
        register(ctx, key, t, Panel, Icon)
        if (typeof ctx.inject === 'function') {
          try {
            ctx.inject(['inputTriggers', 'sessions'], (scope) => {
              if (!scope.inputTriggers || typeof scope.inputTriggers.registerSource !== 'function') return
              scope.effect(() => registerSubagentReferenceSource(scope, t, call), 'model relay @ sub-conversations')
            })
          } catch {}
        }
        ctx.effect(() => () => abort.abort(), 'model relay center lifetime')
      },
    }
  },
})
