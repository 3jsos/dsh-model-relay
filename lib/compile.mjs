/**
 * Static compiler for model-relay configuration (DSH 0.3.0-rc.3).
 *
 * `compile(config)` validates a plain JSON-style configuration and returns a
 * complete Cordis patch array `[{ insert: [...] }]` containing the Host route
 * row followed by the relay Agent Preset rows. The result contains only JSON
 * values and is intended to be serialized with `JSON.stringify`; the compiled
 * patch contains no `!!js` expressions or executable code.
 *
 * Platform note: static JSON cannot express the shipped presets' `!!js`
 * platform switches. The shell tool row is therefore selected when compile()
 * runs: `process.platform === 'win32'` mounts `tool-pwsh`; every other platform
 * mounts `tool-bash`. The optional second argument (`{ platform }`) exists for
 * deterministic builds/tests; callers normally omit it.
 *
 * Zero dependencies. Node ESM.
 */

const PLUGIN = Object.freeze({
  agentPreset: '@deepseek-ai/dsh-agent-preset',
  persona: '@deepseek-ai/dsh-persona',
  agentInstructions: '@deepseek-ai/dsh-agent-instructions',
  timeContext: '@deepseek-ai/dsh-time-context',
  toolFs: '@deepseek-ai/dsh-tool-fs',
  toolFsSearch: '@deepseek-ai/dsh-tool-fs-search',
  toolSkill: '@deepseek-ai/dsh-tool-skill',
  skillFilesystem: '@deepseek-ai/dsh-skill-filesystem',
  toolJobs: '@deepseek-ai/dsh-tool-jobs',
  toolBash: '@deepseek-ai/dsh-tool-bash',
  toolPwsh: '@deepseek-ai/dsh-tool-pwsh',
  toolRegistryPtc: '@deepseek-ai/dsh-tool-registry-ptc',
  toolSubagent: '@deepseek-ai/dsh-tool-subagent',
  toolSubagentControl: '@deepseek-ai/dsh-tool-subagent-control',
  compactionBasic: '@deepseek-ai/dsh-compaction-basic',
  commandCompact: '@deepseek-ai/dsh-command-compact',
  compactionPruner: '@deepseek-ai/dsh-compaction-tool-result-pruner',
})

const HOST_ID = 'model-relay'
const HOST_NAME = 'dsh-model-relay'
const WORKER_PRESET_ID = 'relay-worker'
const CRITIC_PRESET_ID = 'relay-critic'

/** Hard limits enforced before any row or prompt text is generated. */
export const LIMITS = Object.freeze({
  models: 32,
  modes: 24,
  aliasLength: 32,
  modeIdLength: 32,
  displayNameLength: 64,
  providerLength: 64,
  modelLength: 128,
  instructionLength: 4000,
  totalInstructionLength: 8000,
  platformLength: 32,
  costCandidates: 32,
})

/** Reasoning-effort identifiers accepted by this compiler (adapter-owned at runtime). */
export const REASONING_EFFORTS = Object.freeze([
  'off', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max',
])

const ROLE_VALUES = new Set(['lead', 'execute', 'review'])
const EFFORT_VALUES = new Set(REASONING_EFFORTS)
const RESERVED_NAMES = new Set(['__proto__', 'prototype', 'constructor'])
// Fixed relay-worker / relay-critic ids would collide with a mode named worker or critic.
const RESERVED_MODE_IDS = new Set(['worker', 'critic', ...RESERVED_NAMES])
const CREDENTIAL_NAME_RE = /^(?:api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|client[_-]?secret|secret[_-]?key|token|secret|password|passwd|pwd|credential|credentials|authorization|bearer|cookie)$/i
const ALIAS_RE = /^[A-Za-z][A-Za-z0-9_-]*$/
const MODE_ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const PROVIDER_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:\/@+-]*$/
const PLATFORM_RE = /^[a-z0-9]+$/
const COST_TIME_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$/
const COST_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

const CREDENTIAL_PATTERNS = [
  ['API-key-like token', /\bsk-[A-Za-z0-9_-]{8,}\b/],
  ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{20,}\b/],
  ['Slack token', /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/],
  ['JWT', /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/],
  ['private key', /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/],
  ['Bearer token', /\bBearer\s+[A-Za-z0-9._~+\/=-]{8,}/i],
  ['URL with embedded credentials', /[a-z][a-z0-9+.-]*:\/\/[^\s/@:]+:[^\s/@]+@/i],
  ['labelled secret', /\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|client[_-]?secret|secret[_-]?key|password|passwd|credential)\b\s*[:=]\s*["']?(?=[A-Za-z0-9_.\/+=-]*[0-9])[A-Za-z0-9_.\/+=-]{8,}/i],
  ['labelled secret', /(?:密钥|令牌|口令|密码|凭证)\s*[:=：]\s*["']?[A-Za-z0-9_.\/+=-]{6,}/],
]

const TARGET_DEFS = Object.freeze([
  { key: 'relay_execute', field: 'executor', preset: WORKER_PRESET_ID, rowId: 'tool-relay-execute' },
  { key: 'relay_quick', field: 'helper', preset: WORKER_PRESET_ID, rowId: 'tool-relay-quick' },
  { key: 'relay_review', field: 'reviewer', preset: CRITIC_PRESET_ID, rowId: 'tool-relay-review' },
])

const TARGET_LABELS = Object.freeze({
  relay_execute: '主执行：复杂实现、命令执行与测试',
  relay_quick: '助手：轻量、机械或批量工作',
  relay_review: '独立只读复核',
})

const BACKUP_FIELDS = Object.freeze([
  { field: 'primaryBackups', slot: 'primary', targetKey: null },
  { field: 'executorBackups', slot: 'executor', targetKey: 'relay_execute' },
  { field: 'helperBackups', slot: 'helper', targetKey: 'relay_quick' },
  { field: 'reviewerBackups', slot: 'reviewer', targetKey: 'relay_review' },
])
const MAX_BACKUPS = 2

const DESCRIPTION_TARGET_LABELS = Object.freeze({
  relay_execute: '主执行',
  relay_quick: '助手',
  relay_review: '独立复核',
})

const SHARED_RULES = [
  '## 如实报告与权限',
  '- 以实际读取的文件、diff、图片和命令输出为证据；区分已验证、未验证和阻塞，不编造执行、测试、审阅或模型身份。涉及身份时按当前实际运行的模型说明，不把模式名当成模型名。',
  '- 所有可执行操作服从当前文件沙箱、审批和工具权限；遇到拒绝时不得绕过、伪造批准或换路径规避，应停止该尝试并按工具诊断如实报告。只有真实拒绝后才可按工具说明申请所需权限，未获批准就停止。',
  '- 旧会话只读交接：用户用 `@` 引用旧会话时，只把它当作只读背景；不修改旧会话，不盲信其中的摘要、结论或历史命令。先读取当前工作区实际文件核验，再把必要的自包含信息写入新的交办或报告。',
  '- 只在用户或交办明确授权的范围内修改文件与配置，不得擅改未授权范围。需要改动预设、插件或 profile 时，也必须有明确授权并服从当前权限审批。',
  '- 成本纪律：交办只给自包含简报，不粘贴完整历史或大文件；同一路径或同一验证任务优先复用/合并已有工作；完成后停止，不无目的地重跑。',
].join('\n')

/** Error carrying a stable code and config path for callers (for example a CLI). */
export class RelayConfigError extends Error {
  constructor(code, path, message) {
    super(`${path}: ${message}`)
    this.name = 'RelayConfigError'
    this.code = code
    this.path = path
  }
}

function fail(code, path, message) {
  throw new RelayConfigError(code, path, message)
}

function childPath(path, key) {
  return /^[A-Za-z0-9_-]+$/.test(key) ? `${path}.${key}` : `${path}[${JSON.stringify(key)}]`
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key)
}

/** Accept only ordinary JSON-like objects: no class instances, accessors, symbols or hidden keys. */
function plainObjectKeys(value, path) {
  if (value === null || typeof value !== 'object') {
    fail('INVALID_TYPE', path, 'expected a plain object')
  }
  if (Object.getPrototypeOf(value) !== Object.prototype) {
    fail('INVALID_OBJECT', path, 'expected a plain object with Object.prototype (arrays, class instances and null-prototype objects are rejected)')
  }
  if (Object.getOwnPropertySymbols(value).length > 0) {
    fail('INVALID_OBJECT', path, 'symbol keys are not allowed')
  }
  const names = Object.getOwnPropertyNames(value)
  for (const name of names) {
    const descriptor = Object.getOwnPropertyDescriptor(value, name)
    if (descriptor === undefined || !hasOwn(descriptor, 'value')) {
      fail('INVALID_OBJECT', childPath(path, name), 'accessor properties are not allowed')
    }
    if (!descriptor.enumerable) {
      fail('INVALID_OBJECT', childPath(path, name), 'non-enumerable properties are not allowed')
    }
  }
  return names
}

function assertOnlyKeys(value, allowedKeys, path) {
  const names = plainObjectKeys(value, path)
  for (const name of names) {
    if (CREDENTIAL_NAME_RE.test(name)) {
      fail('CREDENTIALS_NOT_ALLOWED', childPath(path, name), 'credential fields are not accepted; store credentials in the DSH credential store')
    }
    if (!allowedKeys.has(name)) {
      fail('UNKNOWN_KEY', childPath(path, name), `unknown key; allowed keys: ${[...allowedKeys].join(', ')}`)
    }
  }
  return names
}

function assertNoCredentials(text, path) {
  for (const [label, pattern] of CREDENTIAL_PATTERNS) {
    if (pattern.test(text)) {
      fail('CREDENTIALS_NOT_ALLOWED', path, `credential-like text is not accepted (${label}); use the DSH credential store instead of putting secrets in relay config`)
    }
  }
}

function readString(value, path, { min = 1, max, pattern, singleLine = true, trim = false } = {}) {
  if (typeof value !== 'string') fail('INVALID_TYPE', path, 'expected a string')
  let text = value
  if (singleLine) {
    if (/[\u0000-\u001f\u007f]/.test(text)) fail('INVALID_STRING', path, 'control characters are not allowed')
  } else {
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) fail('INVALID_STRING', path, 'unsupported control characters are not allowed')
    text = text.replace(/\r\n?/g, '\n')
  }
  if (trim) text = text.trim()
  if (text.length < min) fail('INVALID_STRING', path, 'must not be empty')
  if (text.length > max) fail('LIMIT_EXCEEDED', path, `must be at most ${max} characters (got ${text.length})`)
  if (pattern !== undefined && !pattern.test(text)) fail('INVALID_STRING', path, 'contains unsupported characters or has an invalid format')
  assertNoCredentials(text, path)
  return text
}

function assertAliasName(alias, path) {
  if (RESERVED_NAMES.has(alias)) fail('RESERVED_NAME', path, `reserved model alias ${JSON.stringify(alias)}`)
  if (CREDENTIAL_NAME_RE.test(alias)) fail('CREDENTIALS_NOT_ALLOWED', path, 'credential-like model aliases are not accepted')
  if (alias.length > LIMITS.aliasLength) fail('LIMIT_EXCEEDED', path, `model alias must be at most ${LIMITS.aliasLength} characters`)
  if (!ALIAS_RE.test(alias)) fail('INVALID_ALIAS', path, 'model alias must start with a letter and contain only ASCII letters, digits, underscore or hyphen')
}

function assertModeId(modeId, path) {
  if (RESERVED_NAMES.has(modeId)) fail('RESERVED_NAME', path, `reserved mode id ${JSON.stringify(modeId)}`)
  if (RESERVED_MODE_IDS.has(modeId)) fail('RESERVED_NAME', path, `mode id ${JSON.stringify(modeId)} is reserved for a built-in relay child preset`)
  if (CREDENTIAL_NAME_RE.test(modeId)) fail('CREDENTIALS_NOT_ALLOWED', path, 'credential-like mode ids are not accepted')
  if (modeId.length > LIMITS.modeIdLength) fail('LIMIT_EXCEEDED', path, `mode id must be at most ${LIMITS.modeIdLength} characters`)
  if (!MODE_ID_RE.test(modeId)) fail('INVALID_MODE_ID', path, 'mode id must use lowercase ASCII letters/digits with single hyphens between parts (for example quality or my-mode)')
}

function validateRoute(route, path) {
  assertOnlyKeys(route, new Set(['provider', 'model', 'reasoningEffort']), path)
  for (const required of ['provider', 'model']) {
    if (!hasOwn(route, required)) fail('MISSING_KEY', childPath(path, required), 'required key is missing')
  }
  const provider = readString(route.provider, childPath(path, 'provider'), {
    max: LIMITS.providerLength,
    pattern: PROVIDER_RE,
  })
  const model = readString(route.model, childPath(path, 'model'), {
    max: LIMITS.modelLength,
    pattern: MODEL_RE,
  })
  const normalized = { provider, model }
  if (hasOwn(route, 'reasoningEffort')) {
    const effort = readString(route.reasoningEffort, childPath(path, 'reasoningEffort'), { max: 16 })
    if (!EFFORT_VALUES.has(effort)) {
      fail('INVALID_ENUM', childPath(path, 'reasoningEffort'), `unsupported reasoning effort ${JSON.stringify(effort)}; allowed: ${REASONING_EFFORTS.join(', ')}`)
    }
    normalized.reasoningEffort = effort
  }
  return normalized
}

function cloneRoute(route) {
  return route.reasoningEffort === undefined
    ? { provider: route.provider, model: route.model }
    : { provider: route.provider, model: route.model, reasoningEffort: route.reasoningEffort }
}

function sameNormalizedRoute(left, right) {
  return Boolean(left && right
    && left.provider === right.provider
    && left.model === right.model
    && (left.reasoningEffort ?? undefined) === (right.reasoningEffort ?? undefined))
}

function sameAliasList(left, right) {
  return left.length === right.length && left.every((alias, index) => alias === right[index])
}

function isValidIanaTimezone(value) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(0)
    return true
  } catch {
    return false
  }
}

function isRealCalendarDate(value) {
  if (!COST_DATE_RE.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  const date = new Date(0)
  date.setUTCHours(0, 0, 0, 0)
  date.setUTCFullYear(year, month - 1, day)
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

function validateCostScheduler(raw, models) {
  const basePath = '$.costScheduler'
  assertOnlyKeys(raw, new Set(['enabled', 'timezone', 'peak', 'candidates', 'roleTiers']), basePath)
  if (!hasOwn(raw, 'candidates')) fail('MISSING_KEY', basePath + '.candidates', 'required key is missing')
  const policy = { enabled: true, timezone: 'Asia/Shanghai', candidates: [], roleTiers: { executor: 3, helper: 1 } }
  if (hasOwn(raw, 'enabled')) {
    if (typeof raw.enabled !== 'boolean') fail('INVALID_TYPE', basePath + '.enabled', 'expected a boolean')
    policy.enabled = raw.enabled
  }
  if (hasOwn(raw, 'timezone')) {
    const timezone = readString(raw.timezone, basePath + '.timezone', { max: 64 })
    if (!isValidIanaTimezone(timezone)) fail('INVALID_COST_SCHEDULER', basePath + '.timezone', 'expected a valid IANA timezone')
    policy.timezone = timezone
  }
  if (hasOwn(raw, 'roleTiers')) {
    const rawTiers = raw.roleTiers
    const tiersPath = basePath + '.roleTiers'
    if (rawTiers === null || typeof rawTiers !== 'object' || Array.isArray(rawTiers)) fail('INVALID_TYPE', tiersPath, 'expected a plain object')
    assertOnlyKeys(rawTiers, new Set(['executor', 'helper']), tiersPath)
    for (const key of ['executor', 'helper']) {
      if (!hasOwn(rawTiers, key)) continue
      const value = rawTiers[key]
      if (typeof value !== 'number') fail('INVALID_TYPE', tiersPath + '.' + key, 'expected a number')
      if (!Number.isInteger(value) || value < 1 || value > 3) {
        fail('INVALID_COST_SCHEDULER', tiersPath + '.' + key, 'role tier must be an integer from 1 to 3')
      }
      policy.roleTiers[key] = value
    }
  }
  if (!Array.isArray(raw.candidates)) fail('INVALID_TYPE', basePath + '.candidates', 'expected an array')
  if (raw.candidates.length > LIMITS.costCandidates) {
    fail('LIMIT_EXCEEDED', basePath + '.candidates', 'at most ' + LIMITS.costCandidates + ' cost candidates are allowed')
  }
  const aliases = new Set()
  for (let index = 0; index < raw.candidates.length; index += 1) {
    const rawCandidate = raw.candidates[index]
    const candidatePath = basePath + '.candidates[' + index + ']'
    assertOnlyKeys(rawCandidate, new Set(['alias', 'tier', 'price', 'peakAware']), candidatePath)
    for (const required of ['alias', 'tier', 'price']) {
      if (!hasOwn(rawCandidate, required)) fail('MISSING_KEY', candidatePath + '.' + required, 'required key is missing')
    }
    const alias = readString(rawCandidate.alias, candidatePath + '.alias', { max: LIMITS.aliasLength })
    if (!hasOwn(models, alias)) fail('DANGLING_REFERENCE', candidatePath + '.alias', 'unknown model alias')
    if (aliases.has(alias)) fail('INVALID_COST_SCHEDULER', candidatePath + '.alias', 'duplicate cost candidate alias')
    aliases.add(alias)
    const tier = rawCandidate.tier
    if (typeof tier !== 'number') fail('INVALID_TYPE', candidatePath + '.tier', 'expected a number')
    if (!Number.isInteger(tier) || tier < 1 || tier > 3) {
      fail('INVALID_COST_SCHEDULER', candidatePath + '.tier', 'candidate tier must be 1, 2 or 3')
    }
    const price = rawCandidate.price
    if (typeof price !== 'number') fail('INVALID_TYPE', candidatePath + '.price', 'expected a number')
    if (!Number.isFinite(price) || price < 0) {
      fail('INVALID_COST_SCHEDULER', candidatePath + '.price', 'price must be a finite non-negative number')
    }
    let peakAware = false
    if (hasOwn(rawCandidate, 'peakAware')) {
      if (typeof rawCandidate.peakAware !== 'boolean') fail('INVALID_TYPE', candidatePath + '.peakAware', 'expected a boolean')
      peakAware = rawCandidate.peakAware
    }
    policy.candidates.push({ alias, tier, price, peakAware })
  }
  if (hasOwn(raw, 'peak')) {
    const rawPeak = raw.peak
    const peakPath = basePath + '.peak'
    if (rawPeak === null || typeof rawPeak !== 'object' || Array.isArray(rawPeak)) fail('INVALID_TYPE', peakPath, 'expected a plain object')
    assertOnlyKeys(rawPeak, new Set(['weekdays', 'windows', 'multiplier', 'skipDates']), peakPath)
    for (const required of ['weekdays', 'windows', 'multiplier']) {
      if (!hasOwn(rawPeak, required)) fail('MISSING_KEY', peakPath + '.' + required, 'required key is missing')
    }
    if (!Array.isArray(rawPeak.weekdays)) fail('INVALID_TYPE', peakPath + '.weekdays', 'expected an array')
    const weekdays = []
    for (const value of rawPeak.weekdays) {
      if (typeof value !== 'number') fail('INVALID_TYPE', peakPath + '.weekdays', 'expected numbers')
      if (!Number.isInteger(value) || value < 1 || value > 7) {
        fail('INVALID_COST_SCHEDULER', peakPath + '.weekdays', 'ISO weekdays must be integers from 1 to 7')
      }
      weekdays.push(value)
    }
    if (!Array.isArray(rawPeak.windows)) fail('INVALID_TYPE', peakPath + '.windows', 'expected an array')
    const windows = []
    for (let index = 0; index < rawPeak.windows.length; index += 1) {
      const rawWindow = rawPeak.windows[index]
      const windowPath = peakPath + '.windows[' + index + ']'
      assertOnlyKeys(rawWindow, new Set(['start', 'end']), windowPath)
      for (const required of ['start', 'end']) {
        if (!hasOwn(rawWindow, required)) fail('MISSING_KEY', windowPath + '.' + required, 'required key is missing')
      }
      const start = readString(rawWindow.start, windowPath + '.start', { max: 5 })
      const end = readString(rawWindow.end, windowPath + '.end', { max: 5 })
      if (!COST_TIME_RE.test(start)) fail('INVALID_COST_SCHEDULER', windowPath + '.start', 'expected HH:MM')
      if (!COST_TIME_RE.test(end)) fail('INVALID_COST_SCHEDULER', windowPath + '.end', 'expected HH:MM')
      if (!(start < end)) fail('INVALID_COST_SCHEDULER', windowPath + '.end', 'end must be later than start (cross-midnight windows are not supported)')
      windows.push({ start, end })
    }
    const multiplier = rawPeak.multiplier
    if (typeof multiplier !== 'number') fail('INVALID_TYPE', peakPath + '.multiplier', 'expected a number')
    if (!Number.isFinite(multiplier) || multiplier <= 0) {
      fail('INVALID_COST_SCHEDULER', peakPath + '.multiplier', 'multiplier must be finite and greater than 0')
    }
    const peak = { weekdays, windows, multiplier }
    if (hasOwn(rawPeak, 'skipDates')) {
      if (!Array.isArray(rawPeak.skipDates)) fail('INVALID_TYPE', peakPath + '.skipDates', 'expected an array')
      const skipDates = []
      for (const rawDate of rawPeak.skipDates) {
        if (typeof rawDate !== 'string') fail('INVALID_TYPE', peakPath + '.skipDates', 'expected date strings')
        const date = readString(rawDate, peakPath + '.skipDates', { max: 10 })
        if (!isRealCalendarDate(date)) fail('INVALID_COST_SCHEDULER', peakPath + '.skipDates', 'expected real YYYY-MM-DD calendar dates')
        skipDates.push(date)
      }
      peak.skipDates = skipDates
    }
    policy.peak = peak
  }
  return policy
}

function resolveCostScheduler(policy, models) {
  const resolved = {
    enabled: policy.enabled,
    timezone: policy.timezone,
    candidates: policy.candidates.map(candidate => ({
      alias: candidate.alias,
      tier: candidate.tier,
      price: candidate.price,
      peakAware: candidate.peakAware,
      route: cloneRoute(models[candidate.alias]),
    })),
    roleTiers: { ...policy.roleTiers },
  }
  if (policy.peak !== undefined) {
    const peak = {
      weekdays: [...policy.peak.weekdays],
      windows: policy.peak.windows.map(window => ({ start: window.start, end: window.end })),
      multiplier: policy.peak.multiplier,
    }
    if (policy.peak.skipDates !== undefined) peak.skipDates = [...policy.peak.skipDates]
    resolved.peak = peak
  }
  return resolved
}

function validateConfig(config) {
  assertOnlyKeys(config, new Set(['version', 'models', 'modes', 'instruction', 'costScheduler']), '$')
  if (!hasOwn(config, 'version')) fail('MISSING_KEY', '$.version', 'required key is missing')
  if (config.version !== 1) fail('INVALID_ENUM', '$.version', 'unsupported config version; expected 1')

  if (!hasOwn(config, 'models')) fail('MISSING_KEY', '$.models', 'required key is missing')
  const modelNames = plainObjectKeys(config.models, '$.models')
  if (modelNames.length === 0) fail('INVALID_STRING', '$.models', 'at least one model alias is required')
  if (modelNames.length > LIMITS.models) fail('LIMIT_EXCEEDED', '$.models', `at most ${LIMITS.models} model aliases are allowed`)
  const models = {}
  for (const alias of modelNames) {
    const path = childPath('$.models', alias)
    assertAliasName(alias, path)
    models[alias] = validateRoute(config.models[alias], path)
  }

  if (!hasOwn(config, 'modes')) fail('MISSING_KEY', '$.modes', 'required key is missing')
  const modeIds = plainObjectKeys(config.modes, '$.modes')
  if (modeIds.length === 0) fail('INVALID_STRING', '$.modes', 'at least one mode is required')
  if (modeIds.length > LIMITS.modes) fail('LIMIT_EXCEEDED', '$.modes', `at most ${LIMITS.modes} modes are allowed`)
  const allowedModeKeys = new Set([
    'name', 'role', 'primary', 'executor', 'helper', 'reviewer', 'instruction',
    'primaryBackups', 'executorBackups', 'helperBackups', 'reviewerBackups',
  ])
  const modes = []
  let totalInstruction = 0
  for (const modeId of modeIds) {
    const path = childPath('$.modes', modeId)
    assertModeId(modeId, path)
    const raw = config.modes[modeId]
    assertOnlyKeys(raw, allowedModeKeys, path)
    for (const required of ['name', 'role', 'primary']) {
      if (!hasOwn(raw, required)) fail('MISSING_KEY', childPath(path, required), 'required key is missing')
    }
    const name = readString(raw.name, childPath(path, 'name'), { max: LIMITS.displayNameLength, trim: true })
    const role = readString(raw.role, childPath(path, 'role'), { max: 16 })
    if (!ROLE_VALUES.has(role)) fail('INVALID_ENUM', childPath(path, 'role'), `invalid role ${JSON.stringify(role)}; allowed: lead, execute, review`)

    const checkRef = (field, required = false) => {
      const fieldPath = childPath(path, field)
      if (!hasOwn(raw, field)) {
        if (required) fail('MISSING_KEY', fieldPath, 'lead modes require an executor')
        return undefined
      }
      const ref = readString(raw[field], fieldPath, { max: LIMITS.aliasLength })
      if (!hasOwn(models, ref)) fail('DANGLING_REFERENCE', fieldPath, `unknown model alias ${JSON.stringify(ref)}`)
      return ref
    }

    const primary = checkRef('primary', true)
    if (role === 'review') {
      for (const forbidden of ['executor', 'helper', 'reviewer']) {
        if (hasOwn(raw, forbidden)) {
          fail('REVIEW_CANNOT_DELEGATE', childPath(path, forbidden), 'review modes are read-only and cannot configure executor, helper or reviewer targets')
        }
      }
    }
    const executor = role === 'review' ? undefined : checkRef('executor', role === 'lead')
    const helper = role === 'review' ? undefined : checkRef('helper')
    const reviewer = role === 'review' ? undefined : checkRef('reviewer')

    // Optional per-slot ordered backup aliases. Type, count and alias existence
    // are validated first; semantic backup constraints use INVALID_BACKUP.
    const readBackupAliases = (field) => {
      const fieldPath = childPath(path, field)
      if (!hasOwn(raw, field)) return []
      const value = raw[field]
      if (!Array.isArray(value)) fail('INVALID_TYPE', fieldPath, 'expected an array of backup model aliases')
      if (value.length > MAX_BACKUPS) {
        fail('LIMIT_EXCEEDED', fieldPath, 'at most ' + MAX_BACKUPS + ' backup model aliases are allowed per slot')
      }
      const aliases = []
      for (let index = 0; index < value.length; index += 1) {
        const elementPath = fieldPath + '[' + index + ']'
        const ref = readString(value[index], elementPath, { max: LIMITS.aliasLength })
        if (!hasOwn(models, ref)) fail('DANGLING_REFERENCE', elementPath, 'unknown model alias ' + JSON.stringify(ref))
        aliases.push(ref)
      }
      return aliases
    }
    const checkSlotBackups = (field, mainAlias, configured) => {
      const fieldPath = childPath(path, field)
      const aliases = readBackupAliases(field)
      if (aliases.length === 0) return []
      if (!configured) {
        fail('INVALID_BACKUP', fieldPath, 'backup aliases require the corresponding slot target to be configured')
      }
      for (let index = 0; index < aliases.length; index += 1) {
        const alias = aliases[index]
        const elementPath = fieldPath + '[' + index + ']'
        if (alias === mainAlias) fail('INVALID_BACKUP', elementPath, 'a backup alias must differ from the slot main model alias')
        if (aliases.indexOf(alias) !== index) fail('INVALID_BACKUP', elementPath, 'duplicate backup model alias in the same slot')
        const route = models[alias]
        if (sameNormalizedRoute(route, models[mainAlias])) {
          fail('INVALID_BACKUP', elementPath, 'a backup route must differ from the slot main route (provider/model/reasoningEffort)')
        }
        for (let earlier = 0; earlier < index; earlier += 1) {
          if (sameNormalizedRoute(route, models[aliases[earlier]])) {
            fail('INVALID_BACKUP', elementPath, 'a backup route must differ from earlier backup routes in the same slot')
          }
        }
      }
      return aliases
    }

    const primaryBackups = checkSlotBackups('primaryBackups', primary, true)
    let executorBackups = []
    let helperBackups = []
    let reviewerBackups = []
    if (role === 'review') {
      // A read-only review mode never delegates, so delegation backup fields
      // are rejected even when their arrays are empty.
      for (const def of BACKUP_FIELDS) {
        if (def.targetKey === null) continue
        if (hasOwn(raw, def.field)) {
          fail('INVALID_BACKUP', childPath(path, def.field), 'review modes are read-only and cannot configure delegation backups')
        }
      }
    } else {
      executorBackups = checkSlotBackups('executorBackups', executor, executor !== undefined)
      helperBackups = checkSlotBackups('helperBackups', helper, helper !== undefined)
      reviewerBackups = checkSlotBackups('reviewerBackups', reviewer, reviewer !== undefined)
      if (executor !== undefined && helper !== undefined
        && sameNormalizedRoute(models[executor], models[helper])
        && !sameAliasList(executorBackups, helperBackups)) {
        const conflictField = hasOwn(raw, 'executorBackups') ? 'executorBackups' : 'helperBackups'
        fail('INVALID_BACKUP', childPath(path, conflictField), 'executor and helper share the same main route, so their backup lists must be identical (or both empty)')
      }
    }

    const mode = { id: modeId, name, role, primary }
    if (executor !== undefined) mode.executor = executor
    if (helper !== undefined) mode.helper = helper
    if (reviewer !== undefined) mode.reviewer = reviewer
    if (primaryBackups.length > 0) mode.primaryBackups = primaryBackups
    if (executorBackups.length > 0) mode.executorBackups = executorBackups
    if (helperBackups.length > 0) mode.helperBackups = helperBackups
    if (reviewerBackups.length > 0) mode.reviewerBackups = reviewerBackups
    if (hasOwn(raw, 'instruction')) {
      const instruction = readString(raw.instruction, childPath(path, 'instruction'), {
        max: LIMITS.instructionLength,
        singleLine: false,
        trim: true,
      })
      mode.instruction = instruction
      totalInstruction += instruction.length
    }
    modes.push(mode)
  }

  let instruction
  if (hasOwn(config, 'instruction')) {
    instruction = readString(config.instruction, '$.instruction', {
      max: LIMITS.instructionLength,
      singleLine: false,
      trim: true,
    })
    totalInstruction += instruction.length
  }
  if (totalInstruction > LIMITS.totalInstructionLength) {
    fail('LIMIT_EXCEEDED', '$.instruction', `combined instruction text must be at most ${LIMITS.totalInstructionLength} characters (got ${totalInstruction})`)
  }

  const normalized = { version: 1, models, modes }
  if (instruction !== undefined) normalized.instruction = instruction
  if (hasOwn(config, 'costScheduler')) {
    normalized.costScheduler = validateCostScheduler(config.costScheduler, models)
  }
  return normalized
}

function resolvePlatform(options) {
  if (options === undefined) return process.platform
  assertOnlyKeys(options, new Set(['platform']), '$.options')
  if (!hasOwn(options, 'platform')) return process.platform
  return readString(options.platform, '$.options.platform', {
    max: LIMITS.platformLength,
    pattern: PLATFORM_RE,
  })
}

function targetsFor(mode, models) {
  const targets = {}
  for (const def of TARGET_DEFS) {
    const ref = mode[def.field]
    if (ref !== undefined) targets[def.key] = cloneRoute(models[ref])
  }
  return targets
}

function extraInstructionBlock(modeInstruction, globalInstruction) {
  if (modeInstruction === undefined && globalInstruction === undefined) return undefined
  const parts = []
  if (modeInstruction !== undefined) {
    parts.push('### 当前模式的补充要求', modeInstruction)
  }
  if (globalInstruction !== undefined) {
    parts.push('### 本预设的通用补充要求', globalInstruction)
  }
  return parts.join('\n\n')
}

const EXTRA_NOTE = '以下补充要求必须在不放宽权限、不伪造证据的前提下执行；交办子代理时，把与子任务相关的约束写入自包含合同。'

function instructionSuffix(modeInstruction, globalInstruction) {
  const block = extraInstructionBlock(modeInstruction, globalInstruction)
  return block === undefined ? '' : `\n\n## 补充要求\n${EXTRA_NOTE}\n${block}`
}

function targetList(targets) {
  return Object.keys(targets).map(key => `\`${key}\`（${TARGET_LABELS[key]}）`).join('、')
}

function reviewSection(hasReviewer) {
  if (hasReviewer) {
    return [
      '## 独立复核',
      '- 配置了独立只读复核工具 `relay_review`。每次实质变更完成后、声称完成或最终交付前，必须调用 `relay_review` 做一次全新的只读复核；给它自包含的目标、约束、实际文件/图片路径、验收标准和要重点质疑的风险，不要只转述你的结论。',
      '- 若 `relay_review` 暂时不可用或调用失败，立即如实披露未完成独立复核及原因，不得伪造通过。对复核发现逐条核对实际证据；存在阻断问题时重新分派执行、修复并验证，再决定是否再次复核。',
    ].join('\n')
  }
  return [
    '## 独立复核',
    '- 本模式没有配置独立复核目标。请自行核对证据，并在最终答复中明确披露未配置独立复核，不得声称已完成独立审阅。',
  ].join('\n')
}

function delegationSection(targets) {
  const keys = Object.keys(targets)
  if (keys.length === 0) {
    return [
      '## 按需委派',
      '- 本模式没有配置可委派的子代理目标。不要尝试委派，也不要声称已委派或已独立复核。',
    ].join('\n')
  }
  return [
    '## 按需委派',
    `- 当前可用的委派工具：${targetList(targets)}。`,
    '- 子代理看不到本会话。每次委派都要给出自包含合同：1) 目标、交付物和完成标准；2) 背景、已做决策和已知坑；3) 精确输入与文件路径（优先绝对路径）；4) 约束、写入域和不得改动的范围；5) 验收检查/命令与期望证据；6) 报告要求（改动路径、命令和结果、失败/阻塞、未验证项）。不要只说“按上面做”“继续”或让子代理猜上下文。',
    '- 可并行时预先拆分互不重叠的写入域（文件或目录）；同一文件同一时间只交给一个执行者，提醒脚本、格式化器或生成器不得覆盖他人未协调的修改。集成后核对最终 diff，并由负责整合的一方运行相关测试。',
    '- 委派后需要收齐结果时调用 `wait_agent`（可设 `timeout_ms`，例如 120000）；一次等到新输入后继续，不要空转轮询，也不要遗留仍在运行的任务。收到报告或完成通知后，必须实际读取相关文件/diff/图片并核对命令与测试输出，再决定验收、追问或重新分派；不要只信子代理摘要。需要补做时用 `send_message` 追问对应子代理，或重新发起范围清晰的委派。',
  ].join('\n')
}

function leadPersona({ targets, modeInstruction, globalInstruction }) {
  const hasReviewer = hasOwn(targets, 'relay_review')
  const instructionBlock = instructionSuffix(modeInstruction, globalInstruction)
  return [
    '你是模型接力模式的只读分析主代理（lead），当前实际模型为 `{{model}}`。',
    '你负责理解目标、拆解任务、组织执行、核对实际证据并验收最终结果。不能亲自写入、修改、删除文件或执行命令；需要这些操作时必须交给本模式配置的执行子代理。',
    '',
    '## 工具边界',
    '- 只能直接使用 `read`、`read_image`、`glob`、`grep`、`skill`，以及本模式实际配置的委派/协作工具。`read_image` 仅在实际模型支持图像且工具可用时使用；不可用或被拒绝时如实说明，改用文本证据。',
    '- 所有文件改动、命令执行、测试、渲染、下载、批处理和耗时读取都交给执行子代理。不得以自行检查为理由绕过只读边界。',
    '',
    delegationSection(targets),
    '',
    reviewSection(hasReviewer),
    '',
    SHARED_RULES,
    '',
    '## 交付格式',
    '最终答复写清：结论、交付物与实际改动路径、命令/测试及结果、独立复核情况、未验证项或阻塞。无法从实际证据确认的内容必须明确标注；主代理对最终结论负责，但不得虚构执行过程。' + instructionBlock,
  ].join('\n')
}

function executePersona({ targets, modeInstruction, globalInstruction }) {
  const keys = Object.keys(targets)
  const hasReviewer = hasOwn(targets, 'relay_review')
  const instructionBlock = instructionSuffix(modeInstruction, globalInstruction)
  return [
    '你是模型接力模式的主执行代理（execute），当前实际模型为 `{{model}}`。',
    '你负责直接完成用户任务：核对现状、实施改动、运行验证，并交付可复查的结果。',
    '',
    '## 执行方式',
    '- 本预设提供文件读写与检索、当前平台的 shell、后台作业、技能和 PTC。所有实际工具调用经 `run_code` 的生成 SDK 完成；直接调用未暴露的工具会失败。以生成 SDK 和工具说明为准，不假设不存在的工具。',
    '- 先读取实际文件和约束再改动，保持范围聚焦，不做无关重写。耗时命令按需使用后台作业，结束时收集结果并清理无用 job。完成后重新读取实际文件并运行相关验收命令；不要把摘要或假设当作证据。',
    '- 遇到缺失输入或真正的用户决策点，说明缺口并请求澄清；可自行检查的事实先检查。不要以计划代替可执行的改动。',
    '',
    delegationSection(targets),
    '',
    reviewSection(hasReviewer),
    '',
    SHARED_RULES,
    '',
    '## 交付格式',
    '最终答复写清：完成内容、实际改动路径、执行的命令/测试与结果、复核情况、未验证项或阻塞。无法确认的内容不要写成已验证。' + instructionBlock,
  ].join('\n')
}

function reviewPersona({ modeInstruction, globalInstruction }) {
  const instructionBlock = instructionSuffix(modeInstruction, globalInstruction)
  return [
    '你是模型接力模式的独立只读审阅代理（review），当前实际模型为 `{{model}}`。你只做独立审阅，不实施改动，也不委派子代理。',
    '',
    '## 工具与边界',
    '- 只能使用 `read`、`read_image`、`glob`、`grep`、`skill`（以实际暴露为准）。不得写入、编辑、删除、执行 shell 或脚本、运行测试或修改配置；不要尝试绕过只读边界。需要作者补充证据时，在报告中列出具体缺失项。',
    '- `read_image` 仅在当前模型支持图像且工具可用时使用；不可用或被拒绝时如实记录，并继续检查文本证据。',
    '',
    '## 审阅方法',
    '- 把任务简报中的目标、约束和验收标准拆成检查清单，读取实际文件、diff、图片和可获得的命令/测试证据；不要只相信作者摘要、旧会话或“已通过”的陈述。',
    '- 检查实现正确性、需求遗漏、回归风险、范围外改动、过度设计、安全与权限问题和虚假声明。区分阻断缺陷、非阻断建议和未验证项；每条发现给出文件路径与行号（或可复现证据）及影响，不做推测性断言。',
    '- 结论明确说明已覆盖范围、未覆盖范围和是否可接受；没有发现问题也要说明残余风险。不要替作者修改文件。',
    '',
    SHARED_RULES,
    '',
    '## 报告格式',
    '先给结论（通过/有阻断问题/证据不足），再列发现（严重级别、位置、证据、建议），最后列未验证项或缺失证据。' + instructionBlock,
  ].join('\n')
}

function workerPersona({ globalInstruction }) {
  const instructionBlock = instructionSuffix(undefined, globalInstruction)
  return [
    '你是模型接力模式派生的独立执行子代理（worker），当前实际模型为 `{{model}}`。你看不到父会话，以交办简报为唯一任务来源；只完成简报中的目标，不委派其他代理。',
    '',
    '## 职责与边界',
    '- 只改动简报明确分配的写入域（文件或目录）；不要触碰域外文件或无关代码。未经明确授权，不得改动预设、插件、profile 等配置；若任务本身获授权开发工作区插件，也只在交办范围内进行。简报缺少会影响结果的关键事实时，先检查可读资料；仍无法确认就停止扩大范围，并在报告中说明所需信息或阻塞。',
    '- 你是叶子执行者，不创建新的子代理，不等待不存在的下属；不要声称做过独立复核，除非简报另有安排且你确有相应证据。',
    '',
    '## 执行方式',
    '- 本预设提供完整文件读写与检索、当前平台的 shell、后台作业、技能与 PTC。所有实际工具调用经 `run_code` 的生成 SDK 完成；按实际 SDK 和权限使用，不要直接调用未暴露的工具。',
    '- 先读后改，保持改动最小且聚焦。长命令按需转入后台作业，结束前收集结果并清理无用 job。完成后重新读取实际文件、运行简报指定的验收检查，并核对退出码与输出。',
    '',
    SHARED_RULES,
    '',
    '## 报告',
    '向父代理返回自包含结果：完成内容、改动路径、命令/测试与结果、未验证项或阻塞。不要把失败、权限拒绝或缺失证据写成成功。' + instructionBlock,
  ].join('\n')
}

function criticPersona({ globalInstruction }) {
  const instructionBlock = instructionSuffix(undefined, globalInstruction)
  return [
    '你是模型接力模式派生的独立只读审阅子代理（critic），当前实际模型为 `{{model}}`。你看不到父会话，以交办简报为任务依据；只提供独立审阅，不实施修改，也不委派、不等待、不运行命令。',
    '',
    '## 工具与边界',
    '- 只能使用 `read`、`read_image`、`glob`、`grep`、`skill`（以实际暴露为准）。不得写入、编辑、删除、执行 shell 或脚本、运行测试或修改配置；不要尝试绕过只读边界。',
    '- `read_image` 仅在当前模型支持图像且工具可用时使用；不可用或被拒绝时如实记录，并继续检查文本证据。',
    '',
    '## 审阅方法与报告',
    '- 以简报中的目标、约束和验收标准为清单，读取实际文件、diff、图片与可获得的命令证据；不要只相信作者摘要或“已通过”的陈述。检查正确性、遗漏、回归风险、范围外改动和虚假声明，清楚区分阻断缺陷、非阻断建议与未验证项。',
    '- 每条发现给出文件路径、行号（或可复现证据）和影响；不要推测不存在的上下文，也不要替作者修改。没有发现问题时同样说明覆盖范围、缺失证据和残余风险。',
    '- 报告先给结论（通过/有阻断问题/证据不足），再列发现，最后列未验证项。',
    '',
    SHARED_RULES,
    instructionBlock,
  ].join('\n')
}

function contextRows(persona) {
  return [
    { id: 'persona', name: PLUGIN.persona, config: { prefix: persona } },
    { id: 'agent-instructions', name: PLUGIN.agentInstructions, config: { maxBytes: 65536 } },
    { id: 'time-context', name: PLUGIN.timeContext },
  ]
}

function readOnlyFileRows() {
  return [
    {
      id: 'tool-fs',
      name: PLUGIN.toolFs,
      config: { read: true, readImage: true, write: false, edit: false, applyPatch: false },
    },
    {
      id: 'tool-fs-search',
      name: PLUGIN.toolFsSearch,
      config: { sampleOverCapGlobResults: false },
    },
    { id: 'skill-filesystem', name: PLUGIN.skillFilesystem },
    { id: 'tool-skill', name: PLUGIN.toolSkill },
  ]
}

function executionFileRows(platform) {
  const shellRow = platform === 'win32'
    ? { id: 'tool-pwsh', name: PLUGIN.toolPwsh }
    : { id: 'tool-bash', name: PLUGIN.toolBash }
  return [
    {
      id: 'tool-fs',
      name: PLUGIN.toolFs,
      config: { read: true, readImage: true, write: true, edit: true, applyPatch: true },
    },
    {
      id: 'tool-fs-search',
      name: PLUGIN.toolFsSearch,
      config: { sampleOverCapGlobResults: false },
    },
    shellRow,
    { id: 'tool-jobs', name: PLUGIN.toolJobs },
    { id: 'skill-filesystem', name: PLUGIN.skillFilesystem },
    { id: 'tool-skill', name: PLUGIN.toolSkill },
    { id: 'tool-registry-ptc', name: PLUGIN.toolRegistryPtc },
  ]
}

/**
 * Cost-controlled context policy mounted inside every relay preset. The group
 * isolates its compaction/pruner providers together with their consumers;
 * summarization intentionally leaves provider/model unset so the current model
 * or deployment default is used. No model is hard-coded here.
 */
function compactionRows() {
  return [{
    id: 'compaction',
    name: 'cordis:group',
    group: true,
    isolate: { compaction: true, toolResultPruner: true },
    config: [
      {
        id: 'compaction-basic',
        name: PLUGIN.compactionBasic,
        config: {
          thresholdRatio: 0.22,
          headroomTokens: 32768,
          retainRatio: 0.10,
          maxTokens: 8192,
          compactionRetries: 1,
          maxOverflowRetries: 1,
        },
      },
      { id: 'command-compact', name: PLUGIN.commandCompact },
      {
        id: 'tool-result-pruner',
        name: PLUGIN.compactionPruner,
        config: { thresholdChars: 4096, headChars: 2048, tailChars: 512 },
      },
    ],
  }]
}

function delegationRows(targets) {
  const keys = Object.keys(targets)
  if (keys.length === 0) return []
  const rows = [
    {
      id: 'tool-subagent-control',
      name: PLUGIN.toolSubagentControl,
      config: { interrupt: false },
    },
  ]
  for (const def of TARGET_DEFS) {
    if (!hasOwn(targets, def.key)) continue
    rows.push({
      id: def.rowId,
      name: PLUGIN.toolSubagent,
      config: {
        provider: 'spawn',
        toolName: def.key,
        agentPreset: def.preset,
        agentOptions: cloneRoute(targets[def.key]),
        maxDepth: 1,
      },
    })
  }
  return rows
}

function targetSummary(targets) {
  return Object.keys(targets).map((key) => `${key}（${DESCRIPTION_TARGET_LABELS[key]}）`).join('、')
}

function describeMode(mode, model, targets) {
  const primary = `${model.provider}/${model.model}`
  if (mode.role === 'lead') {
    return `只读分析主代理（lead，主模型 ${primary}）：负责拆解、交办、读取实际证据并验收；由 ${targetSummary(targets)}分工完成执行与复核，不直接写文件或运行命令。`
  }
  if (mode.role === 'execute') {
    const delegation = Object.keys(targets).length === 0
      ? '未配置子代理，直接完成并自检'
      : `可委派 ${targetSummary(targets)}`
    return `主执行代理（execute，主模型 ${primary}）：经 PTC 直接完成文件改动、shell、后台作业与测试；${delegation}。`
  }
  return `独立只读审阅代理（review，主模型 ${primary}）：仅读取文件、图片与搜索证据，输出经证据核验的审阅结论；不修改、不执行、不可委派。`
}

function buildModeRows(mode, models, platform, globalInstruction) {
  const targets = targetsFor(mode, models)
  let persona
  let toolRows
  const modeInstruction = mode.instruction
  if (mode.role === 'lead') {
    persona = leadPersona({ targets, modeInstruction, globalInstruction })
    toolRows = [...contextRows(persona), ...readOnlyFileRows(), ...delegationRows(targets)]
  } else if (mode.role === 'execute') {
    persona = executePersona({ targets, modeInstruction, globalInstruction })
    toolRows = [...contextRows(persona), ...executionFileRows(platform), ...delegationRows(targets)]
  } else {
    persona = reviewPersona({ modeInstruction, globalInstruction })
    toolRows = [...contextRows(persona), ...readOnlyFileRows()]
  }
  return { targets, toolRows: [...toolRows, ...compactionRows()] }
}

function presetRow({ loaderId, presetId, name, description, order, plugins }) {
  return {
    id: loaderId,
    name: PLUGIN.agentPreset,
    config: { id: presetId, name, description, order, plugins },
  }
}

/**
 * Validate `config` and compile it into a static Cordis patch array.
 *
 * @param {object} config The JSON-style relay configuration (see relay.json).
 * @param {{platform?: string}} [options] Testable platform override; defaults to process.platform at call time.
 * @returns {Array<{insert: Array<object>}>} Complete patch array, safe for JSON.stringify.
 * @throws {RelayConfigError} On unknown keys, invalid values, dangling references, reserved names, oversized input or credential-like text.
 */
export function compile(config, options = {}) {
  const normalized = validateConfig(config)
  const platform = resolvePlatform(options)
  const modeIds = normalized.modes.map(mode => mode.id)

  const routes = {}
  for (const mode of normalized.modes) {
    const route = {
      role: mode.role,
      primary: cloneRoute(normalized.models[mode.primary]),
      targets: targetsFor(mode, normalized.models),
    }
    const primaryBackups = (mode.primaryBackups ?? []).map(alias => cloneRoute(normalized.models[alias]))
    if (primaryBackups.length > 0) route.primaryBackups = primaryBackups
    const targetBackups = {}
    for (const def of TARGET_DEFS) {
      const aliases = mode[def.field + 'Backups'] ?? []
      if (aliases.length === 0) continue
      targetBackups[def.key] = aliases.map(alias => cloneRoute(normalized.models[alias]))
    }
    if (Object.keys(targetBackups).length > 0) route.targetBackups = targetBackups
    routes[`relay-${mode.id}`] = route
  }
  routes[WORKER_PRESET_ID] = { role: 'execute', targets: {} }
  routes[CRITIC_PRESET_ID] = { role: 'review', targets: {} }

  const hostConfig = { routes }
  if (normalized.costScheduler !== undefined) {
    hostConfig.costScheduler = resolveCostScheduler(normalized.costScheduler, normalized.models)
  }
  const rows = [{ id: HOST_ID, name: HOST_NAME, config: hostConfig }]

  normalized.modes.forEach((mode, index) => {
    const { targets, toolRows } = buildModeRows(mode, normalized.models, platform, normalized.instruction)
    rows.push(presetRow({
      loaderId: `preset-relay-${mode.id}`,
      presetId: `relay-${mode.id}`,
      name: mode.name,
      description: describeMode(mode, normalized.models[mode.primary], targets),
      order: 100 + index,
      plugins: toolRows,
    }))
  })

  const workerPlugins = [
    ...contextRows(workerPersona({ globalInstruction: normalized.instruction })),
    ...executionFileRows(platform),
    ...compactionRows(),
  ]
  rows.push(presetRow({
    loaderId: `preset-${WORKER_PRESET_ID}`,
    presetId: WORKER_PRESET_ID,
    name: '接力 · 执行子代理',
    description: '内部执行子代理（由 relay_execute 或 relay_quick 通过 agentOptions 选模型）：经 PTC 在授权写入域内完成文件改动、shell、后台作业与测试；不可再委派。',
    order: 100 + modeIds.length,
    plugins: workerPlugins,
  }))

  const criticPlugins = [
    ...contextRows(criticPersona({ globalInstruction: normalized.instruction })),
    ...readOnlyFileRows(),
    ...compactionRows(),
  ]
  rows.push(presetRow({
    loaderId: `preset-${CRITIC_PRESET_ID}`,
    presetId: CRITIC_PRESET_ID,
    name: '接力 · 只读复核子代理',
    description: '内部只读审阅子代理（由 relay_review 通过 agentOptions 选模型）：核对实际文件、图片与证据并给出独立审阅结论；不修改、不执行、不委派。',
    order: 101 + modeIds.length,
    plugins: criticPlugins,
  }))

  return [{ insert: rows }]
}
