import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import {
  register,
  parseRelayImport,
  createRelayExport,
  stableStringify,
  relayRunState,
  RelayFormatError,
  RELAY_IMPORT_LIMIT,
  RELAY_EXPORT_NAME,
  GUARD_DEFAULTS,
  guardSnapshotView,
  guardFormFromSettings,
  validateGuardForm,
  guardSavePayload,
  mergeGuardSnapshot,
  guardRuleView,
  reconcileGuardForm,
  preferredModelAlias,
  validateDraftModels,
  modelCandidatesOf,
  primaryModelRoute,
  costBoundAliases,
  defaultCostScheduler,
  defaultCostPeak,
  validateCostScheduler,
  costLocalParts,
  costPeakState,
  costRoleTier,
  costPreview,
  TOKEN_BUDGET_MAX,
  USAGE_RETENTION_DEFAULTS,
  usageLedgerView,
  tokenBudgetFormFromView,
  validateTokenBudgetForm,
  budgetSavePayload,
  mergeUsageLedgerSnapshot,
  reconcileTokenBudgetForm,
} from '../register.mjs'
import { buildClientSource, checkClient } from '../build.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = name => fs.readFileSync(path.join(root, name), 'utf8')
const key = 'dsh-model-relay:center'
let checks = 0
function pass(label) { checks += 1; console.log('PASS  ' + label) }

// 1. Deterministic build, syntax, metadata, icon and source hygiene
const client = read('client.js')
assert.equal(buildClientSource(), client, 'client.js must equal a fresh deterministic build')
assert.equal(checkClient().ok, true)
assert.equal(client.includes('\r'), false, 'generated client must use LF')
new Function(read('panel.js'))
new Function(client)
assert.equal(client.includes('id: \'dsh-model-relay\''), true)
assert.equal(client.includes("const endpoint = 'dsh-model-relay-v1'"), true)
for (const fragment of [
  "action: 'read'",
  "action: 'check'",
  "action: 'save', saveOnly: true",
  "action: 'save', saveOnly: false",
  "action: 'undo'",
  "action: 'model'",
  "action: 'test'",
  "action: 'login'",
  "action: 'authorization'",
  "data.storage === 'profile'",
  "data.canSave === true",
  "data.canUndo === true",
  "settings.section.view",
  'model.providerUnregistered',
  'overview.unregistered',
  'overview.configureModels',
]) assert.equal(client.includes(fragment), true, 'missing RPC/read contract fragment: ' + fragment)
pass('deterministic LF build, browser/ESM syntax, package id, endpoint, and RPC protocol')

const productFiles = ['panel.js', 'panel.css', 'register.mjs', 'build.mjs', 'client.js', 'icon.svg', 'locale/zh.json', 'locale/en.json']
const textFiles = productFiles.filter(name => !name.endsWith('.svg'))
const allText = textFiles.map(read).join('\n')
assert.equal(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(allText), false, 'UUID must not appear in product files')
const localUserPathPattern = /(?:[A-Za-z]:[\\/]Users[\\/][^\\/\s]+|\/(?:Users|home)\/[^/\s]+)/i
assert.equal(localUserPathPattern.test(allText), false, 'local user-directory path must not appear in product files')
for (const banned of ['@dsh-local/', '.dsh-created-plugins', 'model-relay-4a', '/relay_status', '.dsh/skills', 'skills/model-relay', 'localStorage', 'sessionStorage', 'document.body', 'dangerouslySetInnerHTML', '项目', 'Skill', '旧 CLI', "require('@deepseek-ai"]) {
  assert.equal(allText.includes(banned), false, 'forbidden legacy content: ' + banned)
}
assert.equal(/require\(['"]@deepseek-ai/.test(client), false)
assert.equal(/(^|\n)\s*import\s+[A-Za-z_$*{]/.test(client), false, 'browser client must not use static imports')
assert.equal(/(^|\n)\s*export\s/.test(client), false, 'browser client must not use static exports')
const css = read('panel.css')
assert.equal(/#[0-9a-f]{3,8}\b/i.test(css), false, 'panel CSS must not contain literal hex colors')
assert.equal(/rgba?\(|hsla?\(/.test(css), false, 'panel CSS must not contain literal rgb/hsl colors')
assert.equal(css.includes('color-mix(in srgb, var(--accent)'), true)
assert.equal(css.includes('@container dmr'), true)
const declaredVars = new Set([...css.matchAll(/--([a-z0-9-]+)\s*:/g)].map(match => '--' + match[1]))
for (const match of css.matchAll(/var\((--[a-z0-9-]+)/g)) {
  const name = match[1]
  assert.ok(declaredVars.has(name) || name.startsWith('--dsw-alias-') || name.startsWith('--dsw-radius-') || name === '--dsh-frame-top-clearance', 'unexpected CSS variable ' + name)
}
pass('no UUID, private path, legacy command/project/skill copy, browser storage, or DOM takeover; theme-token CSS only')

const zhMeta = JSON.parse(read('locale/zh.json')).meta
const enMeta = JSON.parse(read('locale/en.json')).meta
assert.equal(zhMeta.title, '模型协作中心 · Relay')
assert.equal(enMeta.title, 'Model Relay')
for (const meta of [zhMeta, enMeta]) {
  assert.equal(typeof meta.title, 'string')
  assert.ok(meta.description.length > 80)
  assert.equal(meta.detail, undefined)
}
for (const phrase of ['保存草稿', '保存并应用', '新建会话', 'relay.json', '凭据', '停用或卸载']) assert.equal(zhMeta.description.includes(phrase), true, 'zh description missing ' + phrase)
for (const phrase of ['Save draft', 'Save and apply', 'new sessions', 'relay.json', 'credentials', 'Disabling or uninstalling']) assert.equal(enMeta.description.includes(phrase), true, 'en description missing ' + phrase)
assert.equal(zhMeta.description.includes('不会删除'), true, 'uninstall copy must not promise deleting persisted configuration')
assert.equal(zhMeta.description.includes('恢复上次已应用的版本'), true)
assert.equal(enMeta.description.includes('remain'), true)
assert.equal(enMeta.description.includes('restores the last applied version'), true)
assert.ok(zhMeta.description.includes('每个模型别名') && zhMeta.description.includes('候选模型') && zhMeta.description.includes('角色只绑定一个模型别名'), 'zh description should explain candidates inside each alias')
assert.ok(enMeta.description.includes('primary model') && enMeta.description.includes('candidate backups') && enMeta.description.includes('binds a single alias'), 'en description should explain candidates inside each alias')
assert.equal(zhMeta.description.includes('协作模式可为已配置的角色设置最多两个备选模型'), false, 'zh description must not keep the removed per-role backup model claim')
assert.equal(enMeta.description.includes('Modes can give each configured role up to two backup models'), false, 'en description must not keep the removed per-role backup model claim')
assert.ok(zhMeta.description.includes('成本调度') && zhMeta.description.includes('有效成本单位') && zhMeta.description.includes('不读取真实账单'), 'zh description should mention cost routing')
assert.ok(enMeta.description.includes('Cost routing') && enMeta.description.includes('effective cost units') && enMeta.description.includes('does not read actual billing'), 'en description should mention cost routing')
const icon = read('icon.svg')
assert.equal(crypto.createHash('sha256').update(icon).digest('hex'), 'd7ca219616773f8ffd82e1464d459b05dcb0212d5eb30180e11e4685e7b1f5dc', 'reviewed original icon must stay unchanged')
assert.ok(Buffer.byteLength(icon, 'utf8') < 262144)
assert.ok(icon.includes('<svg'))
assert.ok(icon.includes('viewBox="0 0 36 36"'))
assert.ok(icon.includes('http://www.w3.org/2000/svg'))
assert.ok(icon.includes('linearGradient'))
assert.ok(icon.includes('rect'))
for (const banned of [/<script/i, /\son[a-z]+\s*=/i, /<style/i, /<text/i, /<image/i, /<foreignObject/i, /<animate/i]) assert.equal(banned.test(icon), false, 'unsafe SVG feature ' + String(banned))
pass('localized metadata explains workflow and limits; original icon is valid, self-contained, and unchanged')

// 2. Legacy import preview, limits, credential rejection, and guarded export
const sample = {
  version: 1,
  models: {
    analyst: { provider: 'demo-provider', model: 'demo/model-a', reasoningEffort: 'high' },
    worker: { provider: 'demo-provider', model: 'demo/model-b' },
  },
  modes: {
    quality: { name: '质量协作', role: 'lead', primary: 'analyst', executor: 'worker', reviewer: 'analyst' },
    review: { name: '只读审阅', role: 'review', primary: 'analyst' },
  },
  instruction: '先说明假设，再开始执行。',
}
const parsed = parseRelayImport(JSON.stringify(sample))
assert.deepEqual(parsed.config, sample)
assert.deepEqual(parsed.summary, { models: 2, modes: 2, aliases: ['analyst', 'worker'], modeNames: ['质量协作', '只读审阅'] })
assert.deepEqual(parseRelayImport('\uFEFF' + JSON.stringify(sample)).config, sample, 'BOM should be ignored')
const crlf = structuredClone(sample)
crlf.instruction = '  第一行\r\n第二行  '
crlf.modes.quality.instruction = '  模式要求\r\n继续  '
const normalized = parseRelayImport(JSON.stringify(crlf)).config
assert.equal(normalized.instruction, '第一行\n第二行')
assert.equal(normalized.modes.quality.instruction, '模式要求\n继续')
const expectCode = (fn, code) => assert.throws(fn, error => {
  assert.ok(error instanceof RelayFormatError, 'expected RelayFormatError, got ' + error)
  assert.equal(error.code, code)
  return true
})
expectCode(() => parseRelayImport('{'), 'invalidJson')
expectCode(() => parseRelayImport(' '.repeat(RELAY_IMPORT_LIMIT + 1)), 'tooLarge')
expectCode(() => parseRelayImport('[]'), 'invalidShape')
let bad = structuredClone(sample); bad.version = 2; expectCode(() => parseRelayImport(JSON.stringify(bad)), 'invalidVersion')
bad = structuredClone(sample); delete bad.models; expectCode(() => parseRelayImport(JSON.stringify(bad)), 'missingKey')
bad = structuredClone(sample); delete bad.modes; expectCode(() => parseRelayImport(JSON.stringify(bad)), 'missingKey')
bad = structuredClone(sample); bad.models = {}; expectCode(() => parseRelayImport(JSON.stringify(bad)), 'missingModels')
bad = structuredClone(sample); bad.modes = {}; expectCode(() => parseRelayImport(JSON.stringify(bad)), 'missingModes')
bad = structuredClone(sample); bad.extra = true; expectCode(() => parseRelayImport(JSON.stringify(bad)), 'unknownKey')
bad = structuredClone(sample); bad.models.analyst.headers = { Authorization: 'x' }; expectCode(() => parseRelayImport(JSON.stringify(bad)), 'unknownKey')
bad = structuredClone(sample); bad.models.analyst.apiKey = 'not-a-real-key'; expectCode(() => parseRelayImport(JSON.stringify(bad)), 'credentials')
bad = structuredClone(sample); bad.models.analyst = { provider: 'demo-provider', model: 'sk-12345678' }; expectCode(() => parseRelayImport(JSON.stringify(bad)), 'credentials')
bad = structuredClone(sample); bad.models.apiKey = { provider: 'demo-provider', model: 'demo/model-c' }; expectCode(() => parseRelayImport(JSON.stringify(bad)), 'credentials')
bad = structuredClone(sample); bad.instruction = 'api_key: abcdef123456'; expectCode(() => parseRelayImport(JSON.stringify(bad)), 'credentials')
bad = structuredClone(sample); delete bad.models; bad.models = { 'bad alias': { provider: 'demo-provider', model: 'demo/model' } }; expectCode(() => parseRelayImport(JSON.stringify(bad)), 'invalidAlias')
bad = structuredClone(sample); bad.modes.worker = { name: 'Worker', role: 'execute', primary: 'analyst' }; expectCode(() => parseRelayImport(JSON.stringify(bad)), 'invalidModeId')
bad = structuredClone(sample); bad.modes.quality.reviewer = 'missing'; expectCode(() => parseRelayImport(JSON.stringify(bad)), 'danglingReference')
bad = structuredClone(sample); delete bad.modes.quality.executor; expectCode(() => parseRelayImport(JSON.stringify(bad)), 'missingExecutor')
bad = structuredClone(sample); bad.modes.review.executor = 'worker'; expectCode(() => parseRelayImport(JSON.stringify(bad)), 'reviewDelegation')
bad = structuredClone(sample); bad.instruction = 'x'.repeat(4001); expectCode(() => parseRelayImport(JSON.stringify(bad)), 'limitExceeded')
bad = structuredClone(sample); bad.models = {}; for (let i = 0; i < 33; i += 1) bad.models['m' + i] = { provider: 'demo-provider', model: 'demo/model' }; bad.modes = { many: { name: 'Many', role: 'execute', primary: 'm0' } }; expectCode(() => parseRelayImport(JSON.stringify(bad)), 'limitExceeded')
const pollutedText = '{"version":1,"models":{"__proto__":{"provider":"demo-provider","model":"demo/model"}},"modes":{"safe":{"name":"Safe","role":"execute","primary":"__proto__"}}}'
expectCode(() => parseRelayImport(pollutedText), 'invalidAlias')
assert.equal({}.polluted, undefined)
assert.equal(stableStringify({ b: 1, a: { d: 2, c: 3 } }), '{"a":{"c":3,"d":2},"b":1}')

const signature = stableStringify(sample)
const validation = { ok: true, signature, revision: 'rev-1', warnings: [] }
const exported = createRelayExport(sample, validation, signature, 'rev-1')
assert.equal(exported.filename, RELAY_EXPORT_NAME)
assert.ok(exported.text.endsWith('\n'))
assert.deepEqual(JSON.parse(exported.text), sample)
assert.deepEqual(Object.keys(JSON.parse(exported.text)).sort(), ['instruction', 'models', 'modes', 'version'])
assert.equal(/apiKey|authorization|accessToken|refreshToken|password|secret|cookie|providerStatus/i.test(exported.text), false)
expectCode(() => createRelayExport(sample, null, signature, 'rev-1'), 'unverified')
expectCode(() => createRelayExport(sample, { ok: false }, signature, 'rev-1'), 'unverified')
expectCode(() => createRelayExport(sample, validation, signature, 'rev-2'), 'unverified')
const changed = structuredClone(sample); changed.instruction = 'changed'; const changedSignature = stableStringify(changed)
expectCode(() => createRelayExport(changed, validation, changedSignature, 'rev-1'), 'unverified')
const leaky = structuredClone(sample); leaky.models.analyst.apiKey = 'not-a-real-key'
expectCode(() => createRelayExport(leaky, validation, signature, 'rev-1'), 'credentials')
pass('legacy relay.json import stays a safe preview; rejects secrets, malformed/dangerous data and limits; export only matches validated unchanged draft')

// 2b. Candidate models inside each alias: schema, validation, import/export, legacy compatibility, mode cleanup
const candModels = {
  worker: { candidates: [
    { provider: 'magpie', model: 'deepseek-flash', reasoningEffort: 'high' },
    { provider: 'magpie', model: 'gpt-6.2-sol', reasoningEffort: 'low', tier: 2, price: 0.75, peakAware: true },
  ] },
  alpha: { provider: 'magpie-responses', model: 'codex/alpha', reasoningEffort: 'high' },
  beta: { provider: 'deepseek-account', model: 'deepseek-flash' },
}
const candModes = {
  chain: { name: '链路', role: 'lead', primary: 'worker', executor: 'beta', helper: 'alpha' },
  simple: { name: '执行', role: 'execute', primary: 'alpha' },
  review: { name: '审阅', role: 'review', primary: 'worker' },
}
const candConfig = { version: 1, models: candModels, modes: candModes }
const candParsed = parseRelayImport(JSON.stringify(candConfig))
assert.deepEqual(candParsed.config.models.worker, { candidates: [
  { provider: 'magpie', model: 'deepseek-flash', reasoningEffort: 'high', tier: 3, peakAware: false },
  { provider: 'magpie', model: 'gpt-6.2-sol', reasoningEffort: 'low', tier: 2, price: 0.75, peakAware: true },
] }, 'candidate form normalizes tier/peakAware defaults and optional price while preserving order')
assert.equal('price' in candParsed.config.models.worker.candidates[0], false, 'omitted price stays omitted (not zero)')
assert.deepEqual(candParsed.config.models.alpha, { provider: 'magpie-responses', model: 'codex/alpha', reasoningEffort: 'high' }, 'legacy shorthand keeps its old shape')
assert.deepEqual(candParsed.config.models.beta, { provider: 'deepseek-account', model: 'deepseek-flash' })
assert.deepEqual(candParsed.config.modes, candModes, 'modes contain only role alias bindings, no backup fields')
assert.deepEqual(modelCandidatesOf(candParsed.config.models.worker).map(candidate => candidate.model), ['deepseek-flash', 'gpt-6.2-sol'], 'candidate order is primary then backups')
assert.deepEqual(modelCandidatesOf(candParsed.config.models.alpha).map(candidate => candidate.model), ['codex/alpha'], 'legacy alias reads as one candidate')
assert.deepEqual(primaryModelRoute(candParsed.config.models.worker), { provider: 'magpie', model: 'deepseek-flash', reasoningEffort: 'high' }, 'primary route is the first candidate')
assert.deepEqual(primaryModelRoute(candParsed.config.models.beta), { provider: 'deepseek-account', model: 'deepseek-flash' })
const candSig = stableStringify(candParsed.config)
const candVal = { ok: true, signature: candSig, revision: 'rev-cand', warnings: [] }
const candExport = createRelayExport(candParsed.config, candVal, candSig, 'rev-cand')
assert.deepEqual(JSON.parse(candExport.text), candParsed.config, 'export round-trips candidate models')
assert.equal(JSON.parse(candExport.text).models.worker.candidates.length, 2)
assert.equal('candidates' in JSON.parse(candExport.text).models.alpha, false, 'export keeps legacy shorthand as shorthand')
assert.equal(JSON.stringify(candParsed.config).includes('Backups'), false, 'normalized config never carries mode backup fields')
const singleZeroModel = parseRelayImport(JSON.stringify({ version: 1, models: { z: { candidates: [{ provider: 'p', model: 'm', price: 0, tier: 1 }] } }, modes: { run: { name: 'Run', role: 'execute', primary: 'z' } } }))
assert.equal(singleZeroModel.config.models.z.candidates[0].price, 0, 'explicit zero price is preserved as a priced candidate')
assert.equal(singleZeroModel.config.models.z.candidates[0].tier, 1)
assert.equal(singleZeroModel.config.models.z.candidates[0].peakAware, false)
const candDraft = validateDraftModels({ worker: { candidates: [
  { provider: 'magpie', model: 'deepseek-flash', reasoningEffort: 'high', tier: 3, price: '0.75', peakAware: true },
  { provider: 'magpie', model: 'gpt-6.2-sol', reasoningEffort: 'low', price: '' },
] } }, { allowNumericText: true })
assert.equal(candDraft.ok, true)
assert.deepEqual(candDraft.models.worker.candidates[0], { provider: 'magpie', model: 'deepseek-flash', reasoningEffort: 'high', tier: 3, price: 0.75, peakAware: true }, 'editor numeric price text normalizes to a number')
assert.deepEqual(candDraft.models.worker.candidates[1], { provider: 'magpie', model: 'gpt-6.2-sol', reasoningEffort: 'low', tier: 3, peakAware: false }, 'empty editor price normalizes to omitted price and default tier 3')
assert.equal(candDraft.models.worker.candidates[1].price, undefined, 'empty editor price is not treated as zero')
const candDraftBad = validateDraftModels({ worker: { candidates: [{ provider: 'magpie', model: 'deepseek-flash', tier: 3, price: '-1' }] } }, { allowNumericText: true })
assert.equal(candDraftBad.ok, false)
assert.equal(candDraftBad.errors[0].alias, 'worker')
assert.equal(candDraftBad.errors[0].path, 'candidates[0].price')
assert.equal(candDraftBad.errors[0].code, 'invalidCandidate')
assert.equal(validateDraftModels({ worker: { candidates: [{ provider: 'magpie', model: 'deepseek-flash', price: '0.5' }] } }).ok, false, 'strict import model validation rejects numeric strings')

const expectInvalidModel = (mutate, code, pathPart) => {
  const raw = structuredClone(candConfig)
  mutate(raw)
  assert.throws(() => parseRelayImport(JSON.stringify(raw)), error => {
    assert.ok(error instanceof RelayFormatError, 'expected RelayFormatError for ' + code)
    assert.equal(error.code, code, code + ' ' + JSON.stringify(error.params))
    if (pathPart) assert.ok(String(error.params && error.params.path).includes(pathPart), 'expected path ' + pathPart + ' in ' + JSON.stringify(error.params))
    return true
  }, code + ' at ' + pathPart)
}
expectInvalidModel(c => { c.models.worker = { candidates: [] } }, 'invalidCandidate', '$.models.worker.candidates')
expectInvalidModel(c => { c.models.worker = { candidates: 'x' } }, 'invalidType', '$.models.worker.candidates')
expectInvalidModel(c => { c.models.worker = { candidates: [1, 2, 3, 4].map(index => ({ provider: 'p', model: 'm' + index })) } }, 'limitExceeded', '$.models.worker.candidates')
expectInvalidModel(c => { delete c.models.worker.candidates[0].provider }, 'missingKey', '$.models.worker.candidates[0].provider')
expectInvalidModel(c => { delete c.models.worker.candidates[0].model }, 'missingKey', '$.models.worker.candidates[0].model')
expectInvalidModel(c => { c.models.worker.candidates[0].provider = 'bad provider!' }, 'invalidValue', '$.models.worker.candidates[0].provider')
expectInvalidModel(c => { c.models.worker.candidates[0].model = '-bad' }, 'invalidValue', '$.models.worker.candidates[0].model')
expectInvalidModel(c => { c.models.worker.candidates[0].reasoningEffort = 'turbo' }, 'invalidValue', '$.models.worker.candidates[0].reasoningEffort')
expectInvalidModel(c => { c.models.worker.candidates[0].tier = 0 }, 'invalidCandidate', '$.models.worker.candidates[0].tier')
expectInvalidModel(c => { c.models.worker.candidates[0].tier = 4 }, 'invalidCandidate', '$.models.worker.candidates[0].tier')
expectInvalidModel(c => { c.models.worker.candidates[0].tier = 1.5 }, 'invalidCandidate', '$.models.worker.candidates[0].tier')
expectInvalidModel(c => { c.models.worker.candidates[0].tier = '2' }, 'invalidType', '$.models.worker.candidates[0].tier')
expectInvalidModel(c => { c.models.worker.candidates[0].price = -0.1 }, 'invalidCandidate', '$.models.worker.candidates[0].price')
expectInvalidModel(c => { c.models.worker.candidates[0].price = NaN }, 'invalidType', '$.models.worker.candidates[0].price')
expectInvalidModel(c => { c.models.worker.candidates[0].price = Infinity }, 'invalidType', '$.models.worker.candidates[0].price')
for (const nonFinite of [NaN, Infinity, -Infinity]) {
  const strictPrice = validateDraftModels({ worker: { candidates: [{ provider: 'p', model: 'm', price: nonFinite }] } })
  assert.equal(strictPrice.ok, false)
  assert.equal(strictPrice.errors[0].path, 'candidates[0].price')
  assert.equal(strictPrice.errors[0].code, 'invalidCandidate')
}
expectInvalidModel(c => { c.models.worker.candidates[0].price = '0.5' }, 'invalidType', '$.models.worker.candidates[0].price')
expectInvalidModel(c => { c.models.worker.candidates[0].peakAware = 'yes' }, 'invalidType', '$.models.worker.candidates[0].peakAware')
expectInvalidModel(c => { c.models.worker.candidates[0].extra = true }, 'unknownKey', '$.models.worker.candidates[0].extra')
expectInvalidModel(c => { c.models.worker.candidates[0].apiKey = 'sk-secret123456789' }, 'credentials', '$.models.worker.candidates[0].apiKey')
expectInvalidModel(c => { c.models.worker.candidates[1] = { provider: 'magpie', model: 'deepseek-flash', reasoningEffort: 'high', tier: 1, price: 2 } }, 'invalidCandidate', '$.models.worker.candidates[1]')
expectInvalidModel(c => { c.models.worker.extra = true }, 'unknownKey', '$.models.worker.extra')
expectInvalidModel(c => { c.models.alpha.candidates = [{ provider: 'magpie', model: 'codex/alpha' }] }, 'unknownKey', '$.models.alpha.provider')
expectInvalidModel(c => { c.models.worker.provider = 'magpie' }, 'unknownKey', '$.models.worker.provider')
const candDuplicateAcrossAliases = structuredClone(candConfig)
candDuplicateAcrossAliases.models.beta = { provider: 'magpie', model: 'deepseek-flash', reasoningEffort: 'high' }
assert.equal(parseRelayImport(JSON.stringify(candDuplicateAcrossAliases)).config.models.beta.reasoningEffort, 'high', 'candidate route may repeat across aliases')
const candDifferentEffort = structuredClone(candConfig)
candDifferentEffort.models.worker.candidates.push({ provider: 'magpie', model: 'deepseek-flash', reasoningEffort: 'low' })
assert.equal(parseRelayImport(JSON.stringify(candDifferentEffort)).config.models.worker.candidates.length, 3, 'same provider/model with different effort is a distinct route')

for (const field of ['primaryBackups', 'executorBackups', 'helperBackups', 'reviewerBackups']) {
  for (const value of [[], ['alpha']]) {
    const stamped = structuredClone(candConfig)
    stamped.modes.simple[field] = value
    assert.throws(() => parseRelayImport(JSON.stringify(stamped)), error => {
      assert.ok(error instanceof RelayFormatError)
      assert.equal(error.code, 'modeBackupsRemoved', 'old ' + field + ' must be rejected, never migrated')
      assert.equal(error.params.path, '$.modes.simple.' + field)
      return true
    }, field + ' ' + JSON.stringify(value))
  }
}
const candUnknownMode = structuredClone(candConfig); candUnknownMode.modes.simple.extra = true
expectCode(() => parseRelayImport(JSON.stringify(candUnknownMode)), 'unknownKey')
const candBrokenDraft = structuredClone(candParsed.config)
candBrokenDraft.models.worker.candidates[1].provider = 'magpie'
candBrokenDraft.models.worker.candidates[1].model = 'deepseek-flash'
candBrokenDraft.models.worker.candidates[1].reasoningEffort = 'high'
expectCode(() => createRelayExport(candBrokenDraft, candVal, candSig, 'rev-cand'), 'invalidCandidate')
pass('candidate models validate/normalize inside each alias (1..3, defaults, optional price, duplicate routes) and legacy modes/shorthand stay compatible')

// 2c. Candidate editor wiring, mode binding cleanup, primary route reads
const panelSource = read('panel.js')
const candidateWiring = [
  "function CandidateRow({ alias, index, count, candidate, providers, onChange, onMove, onMakePrimary, onRemove, errors, call, report, busy, run, t, focusModel }) {",
  "function ModelEditor({ name, model, providers, change, call, report, busy, run, t, errors }) {",
  "const route = candidateRoute(candidate)",
  "const data = await call({ action: 'model', model: route })",
  "const { ms } = await call({ action: 'test', model: route })",
  "change(c => fn(c.models[name]))",
  "if (!Array.isArray(m.candidates)) {",
  "delete m.provider; delete m.model; delete m.reasoningEffort",
  "copy.tier = 3; copy.peakAware = false",
  "if (list.length >= 3) return",
  "if (list.length > 1 && index >= 0 && index < list.length) { list.splice(index, 1); removed = true }",
  "key: rowIds[index], alias: name, index, count: candidates.length, candidate",
  "const rowIdsRef = useRef([])",
  "const ids = rowIdsRef.current; [ids[index], ids[other]] = [ids[other], ids[index]]",
  "const ids = rowIdsRef.current; ids.unshift(ids.splice(index, 1)[0])",
  "rowIdsRef.current.splice(index, 1)",
  "ids.push(nextRowId())",
  "const rowIds = rowIdsRef.current",
  "while (rowIds.length < candidates.length) rowIds.push(nextRowId())",
  "[list[index], list[other]] = [list[other], list[index]]",
  "const makePrimary = index => {",
  "const item = list.splice(index, 1)[0]; list.unshift(item)",
  "const provider = primary.provider || ((providers.find(p => p.registered) || providers[0] || {}).id || '')",
  "list.push({ provider, model: '', tier: 3, peakAware: false })",
  "setFocusIndex(addedIndex)",
  "autoFocus: !!focusModel",
  "className: 'dmr-input' + (focusModel ? ' dmr-candidate-model-focus' : '')",
  "focusModel: focusIndex === index",
  "t('candidate.addBackup')",
  "t('candidate.addBackupTitle')",
  "t('candidate.makePrimary')",
  "t('candidate.makePrimaryTitle')",
  "t('candidate.labelPrimary')",
  "t('candidate.labelBackup', { number: index })",
  "t('candidate.addHint')",
  "t('candidate.moveUpHint')",
  "t('candidate.moveDownHint')",
  "t('candidate.remove')",
  "t('candidate.moveUp')",
  "t('candidate.moveDown')",
  "t('candidate.pricePlaceholder')",
  "t('candidate.tier')",
  "t('candidate.peakAware')",
  "t('candidate.keepOne')",
  "t('candidate.addLimit')",
  "t('candidate.testName', { alias, index: index + 1 })",
  "t('candidate.providerAria', { index: index + 1 })",
  "t('candidate.modelAria', { index: index + 1 })",
  "t('candidate.effortAria', { index: index + 1 })",
  "t('candidate.catalogAria', { index: index + 1 })",
  "t('candidate.tierAria', { index: index + 1 })",
  "t('candidate.priceAria', { index: index + 1 })",
  "t('candidate.peakAwareAria', { index: index + 1 })",
  "t('candidate.error.duplicate')",
  "candidate.error.tier",
  "candidate.error.price",
  "t('candidate.costDetails')",
  "t('candidate.costDetailsHint')",
  "t('candidate.costSummary.none')",
  "t('candidate.costSummary.price', { price: displayPrice })",
  "t('candidate.costSummary.tier', { tier: tierValue })",
  "h('details', { className: 'dmr-candidate-cost', open: costOpen, onToggle:",
  "h('summary', { className: 'dmr-candidate-cost-summary' }",
  "validateDraftModels(draft.models, { allowNumericText: true })",
  "const modelInvalid = !!(modelCheckResult && !modelCheckResult.ok)",
  "const invalidTitle = modelInvalid ? t('candidate.fixBeforeSubmit') : costInvalid ? t('cost.fixBeforeSubmit') : undefined",
  "canSaveDraft = canSave && dirty && !busyKey && !modelInvalid && !costInvalid",
  "const draftState = normalizeDraftForSubmit()",
  "draftState.scope === 'models' ? t('candidate.invalidBeforeSubmit') : t('cost.invalidBeforeSubmit')",
  "const modelChecked = validateDraftModels(current.models, { allowNumericText: true })",
  "next.models = modelChecked.models",
  "errors: modelCheckResult && !modelCheckResult.ok ? modelCheckResult.errors.filter(error => error.alias === name) : []",
  "const name = models.includes(alias) ? alias : preferredModelAlias(draft.models, draft.modes)",
  "function openAlias(target) {",
  "setAlias(target)",
  "setSection('alias')",
  "go('models')",
  "mainRoute(model)",
  "primaryModelRoute(model)",
  "modelCandidatesOf(model)",
]
for (const wiring of candidateWiring) assert.equal(client.includes(wiring), true, 'missing candidate model wiring: ' + wiring)
for (const stale of ['primaryBackups', 'executorBackups', 'helperBackups', 'reviewerBackups', 'reconcileModeBackups', 'assignModeBackup', 'backupAliasOptions', 'backupFieldOf', 'backupSlotsForMode', 'changeBackup', 'setModeBackup', 'flow.backupLabel', 'flow.backupNone', 'flow.backupAria', 'flow.backupPickFirst', 'flow.backupsLabel', 'flow.backupsHelpTitle', 'flow.backupsHelpGuard', 'flow.backupsHelpFallback', 'flow.backupsHelpLimits', 'import.error.invalidBackup', 'cost.candidatesTitle', 'cost.candidatesEmpty', 'cost.candidateLabel', 'cost.addCandidate', 'cost.moveUp', 'cost.moveDown', 'cost.peakAwareOn', 'costScheduler.candidates.map', 'costScheduler.candidates[0]']) {
  assert.equal(panelSource.includes(stale), false, 'removed backup/global-candidate UI/copy must not remain in panel.js: ' + stale)
}
for (const wiring of ["t('flow.candidateCount', { count: list.length })", "t('flow.candidateSummary', { index: index + 2", "t('flow.candidatesInAlias')", "t('flow.editCandidates')", "t('flow.editCandidatesTitle', { alias })", 'h(Flow, { config: draft, mode: id, t, change: setModeField, onEditAlias: openAlias })', 'h(Flow, { config: draft, mode: id, t })']) assert.equal(client.includes(wiring), true, 'missing Flow candidate summary/edit wiring: ' + wiring)
const panelCss = read('panel.css')
assert.equal(panelCss.includes('.dmr-cost-candidate-grid'), false, 'removed global cost candidate table CSS must be gone')
assert.equal(panelCss.includes('.dmr-backup'), false, 'removed mode backup CSS must be gone')
assert.ok(panelCss.includes('.dmr-candidate-row') && panelCss.includes('.dmr-candidate-fields') && panelCss.includes('.dmr-candidate-pricing'), 'candidate editor CSS should exist')
pass('model alias candidate editor wiring, Flow readonly candidate summary/edit CTA, primary-route diagnostics and removal of mode/global backup UI are in place')
// 2d. Cost scheduling policy (no global candidates) and role-bound alias candidate previews
const costDefault = defaultCostScheduler()
assert.deepEqual(costDefault, { enabled: true, timezone: 'Asia/Shanghai', peak: { weekdays: [1, 2, 3, 4, 5], windows: [{ start: '09:00', end: '12:00' }, { start: '14:00', end: '18:00' }], multiplier: 2, skipDates: [] }, roleTiers: { executor: 3, helper: 1 } }, 'cost defaults hold only scheduling fields; candidates live on aliases')
assert.equal('candidates' in costDefault, false, 'costScheduler must not contain global candidates')
assert.deepEqual(defaultCostPeak(), costDefault.peak)
assert.deepEqual(validateCostScheduler(costDefault), { ok: true, settings: costDefault, errors: [] })
assert.deepEqual(validateCostScheduler({ enabled: false }).settings, { enabled: false, timezone: 'Asia/Shanghai', roleTiers: { executor: 3, helper: 1 } }, 'disabled policy may omit timezone/peak and defaults roleTiers')
assert.equal('peak' in validateCostScheduler({ enabled: false }).settings, false)
assert.deepEqual(validateCostScheduler({}).settings, { enabled: true, timezone: 'Asia/Shanghai', roleTiers: { executor: 3, helper: 1 } }, 'an empty object is a valid policy with no peak')
assert.deepEqual(validateCostScheduler({ roleTiers: { executor: 2 } }).settings.roleTiers, { executor: 2, helper: 1 }, 'partial roleTiers keep defaults for missing roles')
assert.equal('costScheduler' in parseRelayImport(JSON.stringify({ version: 1, models: candModels, modes: { simple: candModes.simple } })).config, false, 'legacy drafts without costScheduler stay valid and unchanged')

const costRawValid = {
  enabled: true,
  timezone: ' Asia/Shanghai ',
  roleTiers: { executor: 2, helper: 1 },
  peak: { weekdays: [5, 1, 3, 3, 2, 4], windows: [{ start: '09:00', end: '12:00' }, { start: '14:00', end: '18:00' }], multiplier: 2, skipDates: ['2026-12-17', '2026-12-17'] },
}
const costNormalized = validateCostScheduler(costRawValid)
assert.equal(costNormalized.ok, true)
assert.equal(costNormalized.settings.timezone, 'Asia/Shanghai')
assert.deepEqual(costNormalized.settings.roleTiers, { executor: 2, helper: 1 })
assert.deepEqual(costNormalized.settings.peak.weekdays, [5, 1, 3, 3, 2, 4], 'weekday order and duplicates are preserved like the backend')
assert.deepEqual(costNormalized.settings.peak.skipDates, ['2026-12-17', '2026-12-17'], 'skip date order and duplicates are preserved like the backend')
assert.equal('candidates' in costNormalized.settings, false)
const costNoSkip = validateCostScheduler({ peak: { weekdays: [], windows: [], multiplier: 2 } })
assert.equal(costNoSkip.ok, true)
assert.equal('skipDates' in costNoSkip.settings.peak, false, 'an omitted skipDates stays omitted')
assert.deepEqual(costNoSkip.settings.peak.weekdays, [], 'empty weekdays are allowed (no peak days)')
assert.deepEqual(costNoSkip.settings.peak.windows, [], 'empty windows are allowed (no peak windows)')
const costTextOk = validateCostScheduler({ peak: { weekdays: [], windows: [], multiplier: '2.5' } }, undefined, { allowNumericText: true })
assert.equal(costTextOk.ok, true)
assert.equal(costTextOk.settings.peak.multiplier, 2.5, 'editor text multiplier normalizes before submission')
assert.equal(validateCostScheduler({ peak: { weekdays: [], windows: [], multiplier: '2.5' } }).ok, false, 'strict validation rejects numeric strings')
assert.equal(validateCostScheduler({ peak: { weekdays: [], windows: [], multiplier: 2, skipDates: ['2028-02-29', '2026-12-17'] } }).ok, true, 'leap-day skip dates are valid')

const costExpectError = (raw, path, code, options) => {
  const checked = validateCostScheduler(raw, undefined, options)
  assert.equal(checked.ok, false, 'expected invalid costScheduler at ' + path)
  assert.equal(checked.settings, null, 'invalid costScheduler must not return normalized settings')
  assert.ok(checked.errors.some(item => item.path === path && item.code === code), 'expected ' + code + ' at ' + path + ', got ' + JSON.stringify(checked.errors))
}
costExpectError(null, '', 'object')
costExpectError([], '', 'object')
costExpectError({ enabled: 'yes' }, 'enabled', 'boolean')
costExpectError({ candidates: [] }, 'candidates', 'unknownField')
costExpectError({ candidates: [{ alias: 'beta', tier: 1, price: 0 }] }, 'candidates', 'unknownField')
costExpectError({ timezone: 'Mars/Nowhere' }, 'timezone', 'timezone')
costExpectError({ timezone: '' }, 'timezone', 'timezone')
costExpectError({ timezone: 7 }, 'timezone', 'timezone')
costExpectError({ roleTiers: [] }, 'roleTiers', 'object')
costExpectError({ roleTiers: { executor: 4 } }, 'roleTiers.executor', 'tier')
costExpectError({ roleTiers: { helper: 0 } }, 'roleTiers.helper', 'tier')
costExpectError({ roleTiers: { helper: '1' } }, 'roleTiers.helper', 'tier')
costExpectError({ roleTiers: { reviewer: 1 } }, 'roleTiers.reviewer', 'unknownField')
costExpectError({ peak: null }, 'peak', 'object')
costExpectError({ peak: [] }, 'peak', 'object')
costExpectError({ peak: { windows: [], multiplier: 2 } }, 'peak.weekdays', 'required')
costExpectError({ peak: { weekdays: [], multiplier: 2 } }, 'peak.windows', 'required')
costExpectError({ peak: { weekdays: [], windows: [] } }, 'peak.multiplier', 'required')
costExpectError({ peak: { weekdays: [0], windows: [], multiplier: 2 } }, 'peak.weekdays[0]', 'weekday')
costExpectError({ peak: { weekdays: [8], windows: [], multiplier: 2 } }, 'peak.weekdays[0]', 'weekday')
costExpectError({ peak: { weekdays: [1.2], windows: [], multiplier: 2 } }, 'peak.weekdays[0]', 'weekday')
costExpectError({ peak: { weekdays: [], windows: 'x', multiplier: 2 } }, 'peak.windows', 'array')
costExpectError({ peak: { weekdays: [], windows: [null], multiplier: 2 } }, 'peak.windows[0]', 'object')
costExpectError({ peak: { weekdays: [], windows: [{ start: '9:00', end: '10:00' }], multiplier: 2 } }, 'peak.windows[0].start', 'time')
costExpectError({ peak: { weekdays: [], windows: [{ start: '09:00', end: '24:00' }], multiplier: 2 } }, 'peak.windows[0].end', 'time')
costExpectError({ peak: { weekdays: [], windows: [{ start: '12:00', end: '09:00' }], multiplier: 2 } }, 'peak.windows[0].end', 'windowOrder')
costExpectError({ peak: { weekdays: [], windows: [{ start: '09:00', end: '09:00' }], multiplier: 2 } }, 'peak.windows[0].end', 'windowOrder')
costExpectError({ peak: { weekdays: [], windows: [{ start: '09:00', end: '10:00', zone: 'x' }], multiplier: 2 } }, 'peak.windows[0].zone', 'unknownField')
costExpectError({ peak: { weekdays: [], windows: [], multiplier: 0 } }, 'peak.multiplier', 'multiplier')
costExpectError({ peak: { weekdays: [], windows: [], multiplier: -2 } }, 'peak.multiplier', 'multiplier')
costExpectError({ peak: { weekdays: [], windows: [], multiplier: '2' } }, 'peak.multiplier', 'number')
costExpectError({ peak: { weekdays: [], windows: [], multiplier: 'abc' } }, 'peak.multiplier', 'number', { allowNumericText: true })
costExpectError({ peak: { weekdays: [], windows: [], multiplier: '' } }, 'peak.multiplier', 'number', { allowNumericText: true })
costExpectError({ peak: { weekdays: [], windows: [], multiplier: 2, skipDates: ['2026-02-30'] } }, 'peak.skipDates[0]', 'date')
costExpectError({ peak: { weekdays: [], windows: [], multiplier: 2, skipDates: ['2026-2-3'] } }, 'peak.skipDates[0]', 'date')
costExpectError({ peak: { weekdays: [], windows: [], multiplier: 2, skipDates: '2026-12-17' } }, 'peak.skipDates', 'array')
costExpectError({ peak: { weekdays: [], windows: [], multiplier: 2, extra: true } }, 'peak.extra', 'unknownField')

const costConfigRaw = { version: 1, models: structuredClone(candModels), modes: { simple: structuredClone(candModes.simple) }, costScheduler: structuredClone(costRawValid) }
const costParsed = parseRelayImport(JSON.stringify(costConfigRaw))
assert.deepEqual(costParsed.config.costScheduler, costNormalized.settings, 'import normalizes and preserves scheduling policy')
assert.deepEqual(costParsed.config.models, candParsed.config.models, 'import normalizes candidate models alongside costScheduler')
assert.deepEqual(costParsed.config.modes, { simple: candModes.simple })
assert.equal(JSON.stringify(costParsed.config).includes('costScheduler.candidates'), false)
const costSignature = stableStringify(costParsed.config)
const costValidation = { ok: true, signature: costSignature, revision: 'rev-cost', warnings: [] }
const costExported = createRelayExport(costParsed.config, costValidation, costSignature, 'rev-cost')
assert.deepEqual(JSON.parse(costExported.text), costParsed.config, 'export round-trips costScheduler and candidate models')
assert.deepEqual(Object.keys(JSON.parse(costExported.text)).sort(), ['costScheduler', 'models', 'modes', 'version'])
assert.equal('candidates' in JSON.parse(costExported.text).costScheduler, false)
assert.equal(JSON.parse(costExported.text).models.worker.candidates.length, 2)
const costBrokenDraft = structuredClone(costParsed.config)
costBrokenDraft.costScheduler.peak.multiplier = 0
expectCode(() => createRelayExport(costBrokenDraft, costValidation, costSignature, 'rev-cost'), 'invalidCostScheduler')
const expectInvalidCost = (mutate, label, expected = 'invalidCostScheduler') => {
  const raw = structuredClone(costConfigRaw)
  mutate(raw.costScheduler, raw)
  assert.throws(() => parseRelayImport(JSON.stringify(raw)), error => {
    assert.ok(error instanceof RelayFormatError, label + ': expected RelayFormatError')
    assert.equal(error.code, expected, label + ': ' + JSON.stringify(error.params))
    assert.ok(error.params && typeof error.params.path === 'string' && error.params.path.startsWith('$.costScheduler'), label + ': path ' + JSON.stringify(error.params))
    return true
  }, label)
}
expectInvalidCost((cost) => { cost.candidates = [] }, 'old global candidates are rejected clearly', 'costCandidatesMoved')
expectInvalidCost((cost) => { cost.candidates = [{ alias: 'alpha', tier: 3, price: 1 }] }, 'old global candidates even with rows are rejected clearly', 'costCandidatesMoved')
expectInvalidCost((cost) => { cost.enabled = 'yes' }, 'enabled type')
expectInvalidCost((cost) => { cost.timezone = 'Mars/Nowhere' }, 'invalid timezone')
expectInvalidCost((cost) => { cost.roleTiers.executor = 4 }, 'roleTier out of range')
expectInvalidCost((cost) => { cost.roleTiers.reviewer = 1 }, 'unknown roleTier key')
expectInvalidCost((cost) => { cost.peak.weekdays = [0] }, 'invalid weekday')
expectInvalidCost((cost) => { cost.peak.windows[0].start = '12:00'; cost.peak.windows[0].end = '09:00' }, 'window start after end')
expectInvalidCost((cost) => { cost.peak.multiplier = 0 }, 'multiplier must be positive')
expectInvalidCost((cost) => { cost.peak.skipDates = ['2026-02-30'] }, 'invalid skip date')
expectInvalidCost((cost) => { cost.peak.extra = true }, 'unknown peak field')
expectInvalidCost((cost, raw) => { raw.costScheduler = null }, 'null costScheduler')
const costNoModelChanges = parseRelayImport(JSON.stringify({ version: 1, models: { alpha: { provider: 'p', model: 'm' } }, modes: { run: { name: 'Run', role: 'execute', primary: 'alpha' } }, costScheduler: { enabled: false } }))
assert.deepEqual(costNoModelChanges.config.costScheduler, { enabled: false, timezone: 'Asia/Shanghai', roleTiers: { executor: 3, helper: 1 } }, 'disabled policy needs no peak or candidates')

// Preview helpers (timezone-aware, static, no rounding; candidates come from role-bound aliases)
const costInstant = new Date(Date.UTC(2026, 11, 17, 2, 0)) // Thursday 10:00 in Asia/Shanghai
const costNoon = new Date(Date.UTC(2026, 11, 17, 4, 0)) // Thursday 12:00 (window end exclusive)
const costWeekend = new Date(Date.UTC(2026, 11, 19, 2, 0)) // Saturday 10:00
assert.deepEqual(costLocalParts(costInstant, 'Asia/Shanghai'), { weekday: 4, date: '2026-12-17', time: '10:00' })
assert.deepEqual(costLocalParts(costInstant, 'UTC'), { weekday: 4, date: '2026-12-17', time: '02:00' })
assert.equal(costLocalParts(costInstant, 'Mars/Nowhere'), null)
const costPeakSettings = defaultCostScheduler()
assert.equal(costPeakState(costPeakSettings, costInstant).inPeak, true)
assert.equal(costPeakState(costPeakSettings, new Date(Date.UTC(2026, 11, 17, 1, 0))).inPeak, true, 'window start is inclusive')
assert.equal(costPeakState(costPeakSettings, costNoon).inPeak, false, 'window end is exclusive')
assert.equal(costPeakState(costPeakSettings, costNoon).reason, 'outside-window')
assert.equal(costPeakState(costPeakSettings, new Date(Date.UTC(2026, 11, 17, 0, 59))).inPeak, false)
assert.equal(costPeakState(costPeakSettings, new Date(Date.UTC(2026, 11, 17, 6, 0))).inPeak, true, '14:00 starts the second window')
assert.equal(costPeakState(costPeakSettings, new Date(Date.UTC(2026, 11, 17, 9, 59))).inPeak, true, '17:59 is inside the second window')
assert.equal(costPeakState(costPeakSettings, new Date(Date.UTC(2026, 11, 17, 10, 0))).inPeak, false, '18:00 ends the second window')
assert.equal(costPeakState(costPeakSettings, costWeekend).inPeak, false)
assert.equal(costPeakState(costPeakSettings, costWeekend).reason, 'non-peak-weekday')
const costSkipSettings = { ...costPeakSettings, peak: { ...costPeakSettings.peak, skipDates: ['2026-12-17'] } }
assert.equal(costPeakState(costSkipSettings, costInstant).inPeak, false)
assert.equal(costPeakState(costSkipSettings, costInstant).reason, 'skip-date')
assert.equal(costPeakState({ enabled: true }, costInstant).reason, 'no-peak')
assert.equal(costPeakState({ ...costPeakSettings, timezone: 'Mars/Nowhere' }, costInstant).reason, 'invalid-timezone')
assert.equal(costPeakState({ ...costPeakSettings, timezone: 'UTC' }, costInstant).inPeak, false, 'timezone changes the local time')
assert.equal(costRoleTier({}, 'executor'), 3)
assert.equal(costRoleTier({}, 'helper'), 1)
assert.equal(costRoleTier({ roleTiers: { executor: 2, helper: 3 } }, 'executor'), 2)
assert.equal(costRoleTier({ roleTiers: { executor: 9 } }, 'executor'), 3)

const previewModels = {
  worker: { candidates: [
    { provider: 'magpie', model: 'deepseek-flash', reasoningEffort: 'high', tier: 3, peakAware: false },
    { provider: 'magpie', model: 'gpt-6.2-sol', reasoningEffort: 'low', tier: 3, price: 1, peakAware: true },
  ] },
  exec: { candidates: [
    { provider: 'p', model: 'exec-main', tier: 3, price: 1.5, peakAware: false },
    { provider: 'p', model: 'exec-mid', tier: 2, price: 0.01, peakAware: true },
  ] },
  helper: { candidates: [
    { provider: 'p', model: 'helper-main', tier: 1, price: 0.5, peakAware: true },
    { provider: 'p', model: 'helper-alt', tier: 1, price: 0.8, peakAware: false },
  ] },
  plain: { provider: 'p', model: 'plain' },
  reviewOnly: { candidates: [{ provider: 'p', model: 'review-main', tier: 3, price: 0.01, peakAware: false }] },
}
const previewModes = {
  lead: { name: 'Lead', role: 'lead', primary: 'plain', executor: 'worker', helper: 'helper', reviewer: 'exec' },
  run: { name: 'Run', role: 'execute', primary: 'exec', helper: 'helper' },
  review: { name: 'Review', role: 'review', primary: 'worker', reviewer: 'reviewOnly' },
}
assert.deepEqual(costBoundAliases(previewModels, previewModes, 'executor'), ['worker', 'exec'], 'executor binds execute primary plus executor targets, never lead/review primary or reviewers')
assert.deepEqual(costBoundAliases(previewModels, previewModes, 'helper'), ['helper'], 'helper binds helper targets only; reviewer aliases never participate')
const costPeakPreview = costPreview(costPeakSettings, previewModels, previewModes, costInstant)
assert.equal(costPeakPreview.enabled, true)
assert.equal(costPeakPreview.peak.inPeak, true)
assert.equal(costPeakPreview.local.time, '10:00')
assert.deepEqual(costPeakPreview.bindings, { executor: ['worker', 'exec'], helper: ['helper'] })
assert.equal(costPeakPreview.roles.executor.alias, 'exec', 'executor uses candidates of executor-bound aliases only at peak')
assert.equal(costPeakPreview.roles.executor.effectiveCost, 1.5, 'peakAware false keeps base price in peak')
assert.equal(costPeakPreview.roles.executor.basePrice, 1.5)
assert.equal(costPeakPreview.roles.executor.appliedMultiplier, 1)
assert.equal(costPeakPreview.roles.executor.peakAware, false)
assert.equal(costPeakPreview.roles.executor.inPeak, false)
assert.equal(costPeakPreview.roles.executor.candidateIndex, 0)
assert.equal(costPeakPreview.roles.executor.tier, 3)
assert.equal(costPeakPreview.roles.helper.alias, 'helper', 'helper picks its own alias candidates and never cheaper executor-bound tiers')
assert.equal(costPeakPreview.roles.helper.effectiveCost, 0.8, 'non-peak-aware helper-alt beats peak-priced helper-main at peak')
assert.equal(costPeakPreview.roles.helper.basePrice, 0.8)
assert.equal(costPeakPreview.roles.helper.appliedMultiplier, 1)
assert.equal(costPeakPreview.roles.helper.candidateIndex, 1)
assert.notEqual(costPeakPreview.roles.helper.alias, 'exec', 'helper must never read executor-bound alias candidates')
assert.notEqual(costPeakPreview.roles.executor.alias, 'helper', 'executor must never read helper-bound alias candidates')
assert.notEqual(costPeakPreview.roles.executor.effectiveCost, 0.02, 'tier-2 exec candidate is excluded for the executor tier 3 threshold')
const costNoonPreview = costPreview(costPeakSettings, previewModels, previewModes, costNoon)
assert.equal(costNoonPreview.peak.inPeak, false)
assert.equal(costNoonPreview.roles.executor.alias, 'worker', 'outside peak the priced backup in worker wins')
assert.equal(costNoonPreview.roles.executor.candidateIndex, 1, 'unpriced primary is skipped; priced backup is candidate index 1')
assert.equal(costNoonPreview.roles.executor.effectiveCost, 1)
assert.equal(costNoonPreview.roles.executor.basePrice, 1)
assert.equal(costNoonPreview.roles.executor.peakAware, true)
assert.equal(costNoonPreview.roles.executor.inPeak, false)
assert.equal(costNoonPreview.roles.executor.appliedMultiplier, 1)
assert.equal(costNoonPreview.roles.helper.alias, 'helper')
assert.equal(costNoonPreview.roles.helper.candidateIndex, 0)
assert.equal(costNoonPreview.roles.helper.effectiveCost, 0.5, 'outside peak the peak-aware helper-main is cheaper')
assert.equal(costNoonPreview.roles.helper.basePrice, 0.5)
assert.equal(costNoonPreview.roles.helper.appliedMultiplier, 1)
assert.equal(costPeakPreview.roles.helper.peakAware, false)
const costWeekendPreview = costPreview(costPeakSettings, previewModels, previewModes, costWeekend)
assert.equal(costWeekendPreview.peak.inPeak, false)
assert.equal(costWeekendPreview.roles.executor.alias, 'worker')
const costSkippedPreview = costPreview(costSkipSettings, previewModels, previewModes, costInstant)
assert.equal(costSkippedPreview.peak.reason, 'skip-date')
assert.equal(costSkippedPreview.roles.executor.effectiveCost, 1, 'skip date disables the peak multiplier')
const costNoPeakPreview = costPreview({ enabled: true }, previewModels, previewModes, costInstant)
assert.equal(costNoPeakPreview.peak.reason, 'no-peak')
assert.equal(costNoPeakPreview.roles.executor.alias, 'worker')
assert.equal(costNoPeakPreview.roles.executor.effectiveCost, 1)
assert.equal(costNoPeakPreview.roles.helper.effectiveCost, 0.5)
const costDisabledPreview = costPreview({ ...costPeakSettings, enabled: false }, previewModels, previewModes, costInstant)
assert.equal(costDisabledPreview.enabled, false)
assert.equal(costDisabledPreview.roles.executor, null)
assert.equal(costDisabledPreview.roles.helper, null)
assert.equal(costDisabledPreview.peak.inPeak, true, 'peak state is still reported while disabled')
const costTierPreview = costPreview({ ...costPeakSettings, roleTiers: { executor: 2, helper: 3 } }, previewModels, previewModes, costInstant)
assert.equal(costTierPreview.roles.executor.alias, 'exec', 'lower executor threshold admits the cheap tier-2 candidate')
assert.equal(costTierPreview.roles.executor.candidateIndex, 1)
assert.equal(costTierPreview.roles.executor.tier, 2)
assert.equal(costTierPreview.roles.executor.effectiveCost, 0.02)
assert.equal(costTierPreview.roles.helper, null, 'helper tier 3 rejects tier-1 candidates even though helper aliases are bound')
assert.deepEqual(costTierPreview.bindings.helper, ['helper'])
const unpricedModels = { plain: { candidates: [{ provider: 'p', model: 'unpriced', tier: 3 }] } }
const unpricedModes = { run: { name: 'Run', role: 'execute', primary: 'plain' } }
const unpricedPreview = costPreview(costPeakSettings, unpricedModels, unpricedModes, costInstant)
assert.deepEqual(unpricedPreview.bindings.executor, ['plain'])
assert.equal(unpricedPreview.roles.executor, null, 'candidates without price never participate in cost routing')
assert.equal(unpricedPreview.roles.helper, null)
const noBindingsPreview = costPreview(costPeakSettings, previewModels, { review: previewModes.review }, costInstant)
assert.deepEqual(noBindingsPreview.bindings, { executor: [], helper: [] }, 'lead/review primaries and reviewers are not scheduled')
assert.equal(noBindingsPreview.roles.executor, null)
assert.equal(noBindingsPreview.roles.helper, null)
const zeroModels = { z: { candidates: [{ provider: 'p', model: 'z1', tier: 1, price: 0, peakAware: true }] } }
const zeroPreview = costPreview(costPeakSettings, zeroModels, { run: { name: 'Run', role: 'execute', primary: 'z', helper: 'z' } }, costInstant)
assert.equal(zeroPreview.roles.helper.alias, 'z')
assert.equal(zeroPreview.roles.helper.basePrice, 0, 'explicit zero price participates; it is not unpriced')
assert.equal(zeroPreview.roles.helper.effectiveCost, 0)
assert.equal(zeroPreview.roles.helper.candidateIndex, 0)
assert.equal(zeroPreview.roles.executor, null, 'tier-1 candidate does not meet the executor threshold')
const tieModels = {
  a: { candidates: [{ provider: 'p', model: 'a1', tier: 3, price: 1, peakAware: false }, { provider: 'p', model: 'a2', tier: 3, price: 1, peakAware: false }] },
  b: { candidates: [{ provider: 'p', model: 'b1', tier: 3, price: 1, peakAware: false }] },
  plain: { provider: 'p', model: 'plain' },
}
const tieSettings = { enabled: true, timezone: 'Asia/Shanghai', roleTiers: { executor: 3, helper: 1 } }
const tieWithinAlias = costPreview(tieSettings, tieModels, { run: { role: 'execute', primary: 'a' } }, costInstant)
assert.equal(tieWithinAlias.roles.executor.alias, 'a')
assert.equal(tieWithinAlias.roles.executor.candidateIndex, 0, 'equal effective cost keeps candidate order within an alias')
const tieAliasAB = costPreview(tieSettings, tieModels, { one: { role: 'execute', primary: 'a' }, two: { role: 'lead', primary: 'plain', executor: 'b' } }, costInstant)
assert.equal(tieAliasAB.roles.executor.alias, 'a', 'equal effective cost keeps bound-alias order')
const tieAliasBA = costPreview(tieSettings, tieModels, { one: { role: 'lead', primary: 'plain', executor: 'b' }, two: { role: 'execute', primary: 'a' } }, costInstant)
assert.equal(tieAliasBA.roles.executor.alias, 'b', 'earlier bound alias wins an equal-cost tie')
const costInvalidTimezonePreview = costPreview({ ...costPeakSettings, timezone: 'Mars/Nowhere' }, previewModels, previewModes, costInstant)
assert.equal(costInvalidTimezonePreview.local, null)
assert.equal(costInvalidTimezonePreview.peak.valid, false)
assert.equal(costInvalidTimezonePreview.roles.executor.alias, 'worker')
assert.equal(costInvalidTimezonePreview.roles.executor.effectiveCost, 1)
pass('costScheduler policy excludes global candidates; static previews select priced, tier-eligible candidates from role-bound aliases only')

// 2e. Cost routing UI wiring and draft gating
const costTabMatch = client.match(/const tabs = \[[^\n]+\]/)
assert.ok(costTabMatch, 'tab list must exist in the built client for cost ordering')
const costTabs = costTabMatch[0]
const costTabAt = costTabs.indexOf("['cost', t('nav.cost')]")
assert.ok(costTabAt > costTabs.indexOf("['guard', t('nav.guard')]") && costTabAt < costTabs.indexOf("['diagnostics'"), 'cost tab must sit between Quota guard and Diagnostics')
for (const wiring of [
  "if (page === 'cost') return h(Cost, { draft, t, change, check: costCheckResult, onEditAlias: openAlias })",
  "function Cost({ draft, t, change, check, onEditAlias }) {",
  "const enableCost = () => change(c => {",
  "c.costScheduler.enabled = true",
  "if (!cs || cs.enabled === false) {",
  "t('cost.emptyStep1')",
  "t('cost.emptyStep2')",
  "t('cost.emptyStep3')",
  "t('cost.valueTitle')",
  "t('cost.valueBody')",
  "t('cost.emptyTitle')",
  "t('cost.emptyBody')",
  "t('cost.editCandidates', { alias: executorAlias })",
  "t('cost.editCandidatesTitle')",
  "const executorAlias = costBoundAliases(models, modes, 'executor')[0] || preferredModelAlias(models, modes)",
  "if (!c.costScheduler || typeof c.costScheduler !== 'object' || Array.isArray(c.costScheduler)) c.costScheduler = defaultCostScheduler()",
  "validateCostScheduler(cs, draft.models, { allowNumericText: true })",
  "validateCostScheduler(draft.costScheduler, draft.models, { allowNumericText: true })",
  "const costInvalid = !!(costCheckResult && !costCheckResult.ok)",
  "const canApply = canSave && validated && !runtimeForeign && !busyKey && (dirty || runState.kind !== 'applied') && !modelInvalid && !costInvalid",
  "costPreview(settings, draft.models, draft.modes, Date.now())",
  "t('cost.previewBoundAliases', { aliases: bound.join(' · ') })",
  "t('cost.previewNoBound')",
  "t('cost.previewCandidate', { index: pick.candidateIndex + 1 })",
  "t('cost.candidatesMoved')",
  "t('cost.previewNote')",
  "t('cost.roleScope')",
  "t('cost.costExplanation')",
  "t('cost.fixBeforeSubmit')",
]) assert.equal(client.includes(wiring), true, 'missing cost UI wiring: ' + wiring)
for (const wiring of ["t('cost.previewBoundAliases', { aliases: bound.join(' · ') })", "t('cost.previewNoCandidate')", "t('cost.previewUnavailable')", "t('cost.previewDisclaimer')", "costPreview(settings, draft.models, draft.modes, Date.now())", 'draftState = normalizeDraftForSubmit()', 'validateCostScheduler(current.costScheduler, current.models, { allowNumericText: true })', 'next.costScheduler = costChecked.settings']) assert.equal(client.includes(wiring), true, 'missing cost preview/status wiring: ' + wiring)
const costUiStart = panelSource.indexOf('function Cost({ draft, t, change, check, onEditAlias }) {')
const costUiEnd = panelSource.indexOf('function Center(', costUiStart)
assert.ok(costUiStart >= 0 && costUiEnd > costUiStart, 'cost component must exist before Center')
const costUiSource = panelSource.slice(costUiStart, costUiEnd)
for (const forbidden of ['cost.addCandidate', 'cost.candidatesTitle', 'cost.candidateLabel', 'cost.candidatesEmpty', 'cost.peakAware', 'candidate.add', 'candidate.price', 'candidate.makePrimary', 'costScheduler.candidates', 'settings.candidates', 'cost.moveUp', 'cost.addLimit', 'cost.previewDisabled']) {
  assert.equal(costUiSource.includes(forbidden), false, 'disabled/cost page must stay compact and free of global candidate controls: ' + forbidden)
}
for (const required of ['dmr-cost-weekdays', 'dmr-cost-windows', 'peak.multiplier', 'roleTiers.executor', 'roleTiers.helper', 'cost.weekday.', 'cost.peakReason.', 'dmr-cost-steps', 'cost.editCandidates', 'cost.valueTitle', 'cost.enable']) assert.equal(costUiSource.includes(required), true, 'cost page should keep scheduling controls, quick steps and edit CTA: ' + required)
// Compact disabled branch returns before detailed peak/preview controls; enabling flips the existing policy on without losing settings.
const compactAt = costUiSource.indexOf('if (!cs || cs.enabled === false) {')
const detailedAt = costUiSource.indexOf('let peakCard')
const compactEndAt = costUiSource.indexOf('const edit = fn =>', compactAt)
assert.ok(compactEndAt > compactAt, 'compact branch ends before detailed settings helpers')
const compactSource = costUiSource.slice(compactAt, compactEndAt)
assert.ok(compactAt >= 0 && detailedAt > compactAt, 'compact cost branch must exist before detailed settings')
for (const required of ['cost.emptyTitle', 'cost.emptyBody', 'cost.valueTitle', 'cost.valueBody', 'quickSteps', 'cost.enable', 'editButton']) assert.equal(compactSource.includes(required), true, 'compact cost branch missing ' + required)
for (const forbidden of ['dmr-cost-weekdays', 'dmr-cost-windows', 'cost.previewTitle', 'cost.addWindow', 'cost.peakTitle', 'cost.settingsTitle']) assert.equal(compactSource.includes(forbidden), false, 'compact disabled cost page must not show detailed peak/preview controls: ' + forbidden)
pass('cost routing tab/editor keeps only enabled, timezone, peak and roleTiers; disabled page is compact with enable/steps/edit CTA and preview uses bound alias candidates')

// 2f. beta.6 usability: default alias, add-backup catalog path, clear labels/make primary, collapsible cost fields, steps and bounded footer
assert.equal(preferredModelAlias({ analyst: {}, worker: {}, helper: {} }, { quality: { role: 'lead', primary: 'analyst', executor: 'worker' }, fast: { role: 'execute', primary: 'worker' } }), 'worker', 'models page defaults to the first mode executor alias')
assert.equal(preferredModelAlias({ helper: {}, worker: {}, analyst: {} }, { fast: { role: 'execute', primary: 'worker', executor: 'helper' } }), 'helper', 'first mode executor wins over model insertion order')
assert.equal(preferredModelAlias({ analyst: {}, helper: {} }, { quality: { role: 'lead', primary: 'analyst' } }), 'analyst', 'without a first-mode executor alias, fall back to the first alias')
assert.equal(preferredModelAlias({}, { fast: { executor: 'worker' } }), '', 'empty models returns no selection')
assert.equal(panelSource.includes("t('candidate.addBackup')"), true, 'prominent Add backup button exists')
assert.equal(panelSource.includes("btn(t('candidate.addBackup'), addCandidate, { icon: 'plus', kind: 'primary'") , true, 'Add backup button is a primary action near the alias title')
assert.equal(panelSource.includes("list.push({ provider, model: '', tier: 3, peakAware: false })"), true, 'new backups use an empty model instead of cloning the primary route')
assert.equal(panelSource.includes("const provider = primary.provider || ((providers.find(p => p.registered) || providers[0] || {}).id || '')"), true, 'new backup defaults provider from primary or first registered provider')
assert.equal(panelSource.includes('autoFocus: !!focusModel'), true, 'new backup model field autofocuses')
assert.equal(panelSource.includes("className: 'dmr-input' + (focusModel ? ' dmr-candidate-model-focus' : '')"), true, 'new backup model field is highlighted')
assert.equal(panelSource.includes("focusModel: focusIndex === index"), true, 'only the newly added row receives model focus')
assert.equal(panelSource.includes("const label = index === 0 ? t('candidate.labelPrimary') : t('candidate.labelBackup', { number: index })"), true, 'candidate labels are Primary model / Backup 1 / Backup 2')
assert.equal(panelSource.includes("t('candidate.makePrimary')") && panelSource.includes("t('candidate.makePrimaryTitle')"), true, 'non-primary candidates expose Make primary')
assert.equal(panelSource.includes('const item = list.splice(index, 1)[0]; list.unshift(item)'), true, 'Make primary moves the candidate to first position')
assert.equal(panelSource.includes("index > 0 ? btn(t('candidate.makePrimary'), () => onMakePrimary(index)"), true, 'Make primary is only offered on non-primary rows')
assert.equal(panelSource.includes("disabled: count <= 1, title: count <= 1 ? t('candidate.keepOne') : undefined"), true, 'last candidate removal stays disabled')
assert.equal(panelSource.includes("candidates.length >= 3, title: candidates.length >= 3 ? t('candidate.addLimit')"), true, 'Add backup disables at three candidates')
// Collapsible optional cost settings keep core fields uncluttered.
assert.equal(panelSource.includes("h('details', { className: 'dmr-candidate-cost', open: costOpen, onToggle:"), true, 'candidate cost fields live in a details element')
assert.equal(panelSource.includes("h('summary', { className: 'dmr-candidate-cost-summary' } , wrap(strong(t('candidate.costDetails'))"), false)
assert.equal(panelSource.includes("h('summary', { className: 'dmr-candidate-cost-summary' }, wrap(strong(t('candidate.costDetails')), badge(costSummary, hasCost ? 'blue' : '')))"), true, 'details summary shows the title and current cost summary')
assert.equal(panelSource.includes("t('candidate.costSummary.none')") && panelSource.includes("t('candidate.costSummary.price', { price: displayPrice })") && panelSource.includes("t('candidate.costSummary.tier', { tier: tierValue })"), true, 'cost summary computes unset/priced/tier/peak text')
assert.equal(panelSource.includes("t('candidate.costDetailsHint')"), true, 'cost details explain empty price still works for fallback')
assert.equal(panelSource.includes("t('candidate.priceOverview')"), false, 'always-visible price overview row is gone; summary replaces it')
const pricingAt = panelSource.indexOf("box('dmr-candidate-pricing',")
const detailsAt = panelSource.indexOf("h('details', { className: 'dmr-candidate-cost'", 0)
const detailsClose = panelSource.indexOf('        ...general.map', detailsAt)
assert.ok(detailsAt >= 0 && detailsClose > detailsAt, 'candidate cost details block found')
assert.ok(pricingAt > detailsAt && pricingAt < detailsClose, 'tier/price/peakAware fields are nested inside details, not among core fields')
assert.equal(panelSource.slice(0, detailsAt).includes("box('dmr-candidate-pricing'"), false, 'no pricing grid renders before the details summary')
// Cross-page edit CTAs and progress hint.
assert.equal(panelSource.includes("t('flow.editCandidates')") && panelSource.includes("onEditAlias(alias)"), true, 'Flow edit-candidates CTA jumps to the bound alias')
assert.equal(panelSource.includes("onEditAlias: openAlias") && panelSource.match(/onEditAlias: openAlias/g).length >= 2, true, 'Flow modes and Cost receive the openAlias navigation callback')
assert.equal(panelSource.includes("t('steps.aria')") && panelSource.includes("['steps.one', 'steps.two', 'steps.three']"), true, 'three-step progress bar is rendered on every page inside the scroll area')
assert.equal(panelSource.includes("box('dmr-navwrap'"), true, 'tabs and progress hint share a sticky nav wrapper')
assert.equal(panelSource.includes("setPage(id); setAdding(false); setConfirm(null)"), true, 'navigation still resets scroll instead of changing save semantics')
// Bounded layout: outer flex column cannot spill, body alone scrolls, footer stays in flow with space below content.
const cssBlock = selector => { const start = panelCss.indexOf(selector + ' {'); assert.ok(start >= 0, 'missing CSS block ' + selector); return panelCss.slice(start, panelCss.indexOf('}', start) + 1) }
const centerCss = cssBlock('.dmr-center')
const bodyCss = cssBlock('.dmr-body')
const footerCss = cssBlock('.dmr-footer')
const contentCss = cssBlock('.dmr-content')
const navCss = cssBlock('.dmr-navwrap')
for (const phrase of ['display: flex', 'flex-direction: column', 'min-height: 0', 'height: 100%', 'max-height: 100%', 'overflow: hidden']) assert.equal(centerCss.includes(phrase), true, 'outer center must be strictly bounded: ' + phrase)
for (const phrase of ['flex: 1 1 0%', 'min-height: 0', 'overflow-y: auto', 'overscroll-behavior: contain', 'scroll-padding-bottom: 72px']) assert.equal(bodyCss.includes(phrase), true, 'body is the independent scroll region with bottom scroll padding: ' + phrase)
for (const phrase of ['position: relative', 'z-index: 4', 'flex: 0 0 auto', 'max-height: 45%', 'overflow: auto']) assert.equal(footerCss.includes(phrase), true, 'footer stays in normal flex flow and scrolls itself if tall: ' + phrase)
assert.equal(/position:\s*(fixed|sticky|absolute)/.test(footerCss), false, 'footer must not be fixed/absolute/sticky over content')
assert.equal(contentCss.includes('padding: 22px 0 72px'), true, 'content has bottom breathing room so controls are never under the footer')
assert.equal(navCss.includes('position: sticky') && navCss.includes('top: 0') && navCss.includes('z-index: 3'), true, 'tabs/progress stay reachable while scrolling')
assert.ok(panelCss.includes('.dmr-candidate-cost > summary') && panelCss.includes('.dmr-candidate-cost-body') && panelCss.includes('.dmr-candidate-model-focus'), 'collapsible cost and focus highlight have theme-token styles')
// 2g. beta.7 regression: reject plain-object children (real React throws; fake React must never swallow them).
const objectChildPattern = /\b(?:box|row|wrap|sub|strong)\(\s*(?:['"][^'"\n]*['"]\s*,\s*)?\{/g
const objectChildLines = [...panelSource.matchAll(objectChildPattern)].map(match => panelSource.slice(0, match.index).split('\n').length)
assert.deepEqual(objectChildLines, [], 'props-like plain objects must never be passed as helper children (invalid React child); offending line(s): ' + objectChildLines.join(', '))
assert.equal(panelSource.includes("box('dmr-steps', {"), false, 'dmr-steps must use h(div, props, children), not pass its props object to box() as a child')
const stepsElement = "h('div', { className: 'dmr-steps', 'aria-label': t('steps.aria') }, ...['steps.one', 'steps.two', 'steps.three'].map(key => h('span', { key, className: 'dmr-step' }, t(key))))"
assert.equal(client.includes(stepsElement), true, 'dmr-steps must be a real element carrying className and aria-label')
assert.equal(panelSource.includes('box(\'dmr-steps\''), false, 'box() is a className-only helper and must not receive the dmr-steps props object')
// Minimal strict fake React: renders the real built Panel initial tree and throws on any non-element plain-object child.
let strictLoaded = null
const strictSandbox = {
  window: { __ModuleLoader__: { load(entry) { strictLoaded = entry } } },
  console, TextEncoder, TextDecoder, Blob, URL, setTimeout, clearTimeout, structuredClone, AbortController,
}
strictSandbox.globalThis = strictSandbox
vm.runInNewContext(client, strictSandbox, { filename: 'client.js' })
assert.equal(strictLoaded.id, 'dsh-model-relay')
const strictReact = {
  Fragment: Symbol('StrictFragment'),
  createElement(type, props, ...children) { return { __strictElement: true, type, props: props || {}, children } },
  useState(initial) { return [typeof initial === 'function' ? initial() : initial, () => {}] },
  useRef(initial) { return { current: initial } },
  useEffect() {},
}
const strictPlugin = strictLoaded.factory(name => { assert.equal(name, 'react'); return strictReact })
let strictPanel = null, strictLocale = null
const strictEffects = []
const strictCtx = {
  effect(fn) { const dispose = fn(); strictEffects.push(typeof dispose === 'function' ? dispose : () => {}); return () => {} },
  slots: {
    inject(_name, create) { return create() },
    register(options, component) { if (options && options.name === 'main') strictPanel = component; return () => {} },
    entries() { return [] },
  },
  locale: {
    register(ns, dict) { strictLocale = { ns, dict }; return () => {} },
    bind() { return (name, params = {}) => { const raw = strictLocale && strictLocale.dict && strictLocale.dict.zh[name]; if (raw === undefined) return name; return raw.replace(/\{(\w+)\}/g, (_, field) => params[field] === undefined ? '' : String(params[field])) } },
  },
  connection: { rpc: { call: async () => { throw new Error('strict initial smoke must not call RPC') } } },
  layout: { selectPanel() {} },
}
strictPlugin.apply(strictCtx)
assert.equal(typeof strictPanel, 'function', 'strict smoke must obtain the real registered main Panel')
const strictText = []
function renderStrict(value) {
  if (value === null || value === undefined || typeof value === 'boolean') return
  if (typeof value === 'string' || typeof value === 'number') { strictText.push(String(value)); return }
  if (Array.isArray(value)) { for (const item of value) renderStrict(item); return }
  if (!value || typeof value !== 'object' || value.__strictElement !== true) {
    const keys = value && typeof value === 'object' ? Object.keys(value).join(', ') : typeof value
    throw new Error('Objects are not valid as a React child (found: object with keys {' + keys + '})')
  }
  if (typeof value.type === 'function') { renderStrict(value.type(value.props)); return }
  if (value.type === strictReact.Fragment) { renderStrict(value.children); return }
  for (const child of value.children) renderStrict(child)
}
assert.throws(() => renderStrict({ 'aria-label': 'not an element' }), /Objects are not valid as a React child/, 'strict renderer must reject plain-object children rather than return null')
assert.doesNotThrow(() => renderStrict(strictReact.createElement(strictPanel, {})), 'initial Panel render must not contain plain-object children')
const strictRenderedText = strictText.join(' ').replace(/\s+/g, ' ')
assert.ok(strictRenderedText.includes('1 校验草稿') && strictRenderedText.includes('2 保存并应用') && strictRenderedText.includes('3 新会话选择接力预设'), 'strict initial render must visibly contain all three progress steps')
for (const dispose of strictEffects.reverse()) { try { dispose() } catch {} }
pass('beta.7 regression: dmr-steps renders via h(div, props, children); static child-shape scan and strict real-Panel initial render reject plain-object children and show all three steps')

// 2h. beta.8: legacy coexistence warning, read-only runtime telemetry, stable candidate row keys
const legacyStart = panelSource.indexOf('const legacyNoticeOf = (data, t) => {')
const telemetryStart = panelSource.indexOf('const telemetryTimeMs = entry => {', legacyStart)
assert.ok(legacyStart >= 0 && telemetryStart > legacyStart, 'legacy warning helper must exist before telemetry helpers')
const legacyHelperSource = panelSource.slice(legacyStart, telemetryStart)
for (const required of ['runtime.legacy', 'item.detected === true', 'presets.slice(0, 8)', "strong(t('legacy.title'))", "sub(t('legacy.body'))", "sub(t('legacy.presetsLabel'))", "badge(name, 'warn')", "t('legacy.more', { count: rest })"]) assert.equal(legacyHelperSource.includes(required), true, 'legacy coexistence warning missing ' + required)
assert.equal(legacyHelperSource.includes('if (!legacy) return null'), true, 'legacy warning must hide when data is absent or detected is false')
for (const forbidden of ['report(', 'setMessage', 'change(', 'call(', 'canSave', 'canApply', 'btn(', 'onClick', '重启', 'restart']) assert.equal(legacyHelperSource.includes(forbidden), false, 'legacy warning must stay non-blocking/read-only: ' + forbidden)
assert.equal(panelSource.split('legacyNoticeOf(data, t)').length - 1 >= 2, true, 'legacy warning should be rendered on Overview and Diagnostics through the shared helper')
const telemetryEnd = panelSource.indexOf('const mainRoute = model => primaryModelRoute(model)', telemetryStart)
assert.ok(telemetryEnd > telemetryStart, 'telemetry helpers must end before route helpers')
const telemetrySource = panelSource.slice(telemetryStart, telemetryEnd)
for (const required of [
  'const telemetryParts = (data, t) => {',
  'const telemetry = data && data.telemetry',
  'if (!telemetry || typeof telemetry !== \'object\' || Array.isArray(telemetry)) return []',
  'if (!router && !guard) return []',
  'counts.unresolvedWorkers',
  "['evaluated', 'changed', 'kept', 'unresolved']",
  'entry.at',
  'const kindRaw = entry.kind',
  'entry.preset',
  'entry.role',
  'entry.alias',
  'entry.from',
  'entry.to',
  '.slice(0, 8)',
  'new Date(ms).toLocaleString()',
  "countValue('unresolved') > 0",
  "t('diag.telemetry.unresolved')",
  "t('diag.telemetry.noRecent')",
  'limits.subagentMaxSteps',
  'guard.counts',
  'stats.pendingDelegations',
  'budgetDenied', 'concurrencyDenied', 'duplicateDenied', 'trackedChildren',
  "t('diag.telemetry.guardLimit', { steps: guard.maxSteps })",
  "t('diag.telemetry.disclaimer')",
]) assert.equal(telemetrySource.includes(required), true, 'runtime telemetry renderer missing ' + required)
for (const forbidden of ['btn(', 'onClick', 'report(', 'setMessage', 'change(', 'call(', 'fetch(']) assert.equal(telemetrySource.includes(forbidden), false, 'telemetry section must be read-only and button-free: ' + forbidden)
assert.equal(panelSource.includes('...telemetryParts(data, t), heading(t(\'diag.boundProviders\'))') || panelSource.includes('...telemetryParts(data, t), heading(t(\'diag.boundProviders\'))'), true)
assert.ok(panelSource.includes('...telemetryParts(data, t)'), 'Diagnostics must mount the telemetry section')
// Candidate row keys use a component-local id list aligned with candidate order, never the array index or schema data.
assert.equal(panelSource.includes("key: name + '-candidate-' + index"), false, 'CandidateRow must not be keyed by array index')
assert.equal(panelSource.includes('key: rowIds[index], alias: name'), true, 'CandidateRow must use the stable row id as React key')
for (const required of ['const rowIdsRef = useRef([])', 'const rowIdSeqRef = useRef(0)', "const nextRowId = () => 'candidate-row-' + (rowIdSeqRef.current += 1)", 'const rowIds = rowIdsRef.current', 'while (rowIds.length < candidates.length) rowIds.push(nextRowId())', 'const ids = rowIdsRef.current; [ids[index], ids[other]] = [ids[other], ids[index]]', 'const ids = rowIdsRef.current; ids.unshift(ids.splice(index, 1)[0])', 'rowIdsRef.current.splice(index, 1)', 'ids.push(nextRowId())']) assert.equal(panelSource.includes(required), true, 'stable candidate row key bookkeeping missing ' + required)
assert.equal(panelSource.includes('candidate.rowId') || panelSource.includes('candidate._rowId') || panelSource.includes('candidate.__rowId'), false, 'row ids must stay out of the candidate config schema')
assert.equal(panelCss.includes('.dmr-legacy-notice') && panelCss.includes('.dmr-telemetry-decision') && panelCss.includes('.dmr-telemetry-counts'), true, 'legacy/telemetry sections have theme-token styling')
pass('beta.8: legacy coexistence notice is conditional/non-blocking; runtime telemetry renders router counts/recent decisions (incl. unresolved warning) and guard budget stats read-only; candidate rows use stable component-local ids')

// 3. Run-state resolution: recorded application is not the same as active routing
const stateOf = (approved, runtime) => relayRunState({ approved, runtime }).kind
assert.equal(stateOf(true, { appliedActive: true, draftActive: true, active: true }), 'applied')
assert.equal(stateOf(true, { appliedActive: false, draftActive: false, active: false }), 'startup-failed')
assert.equal(stateOf(false, { appliedActive: true, draftActive: false, active: true }), 'old-running')
assert.equal(stateOf(false, { appliedActive: false, draftActive: true, active: false }), 'draft-running')
assert.equal(stateOf(false, { appliedActive: false, draftActive: false, active: false }), 'inactive')
assert.equal(stateOf(true, { active: true }), 'applied', 'legacy runtime.active fallback')
assert.equal(stateOf(true, { active: false }), 'startup-failed', 'legacy active=false must never be called applied')
assert.equal(stateOf(false, { active: true }), 'old-running', 'legacy old running state')
assert.deepEqual(relayRunState(null), { kind: 'inactive', approved: false, appliedActive: false, draftActive: false, foreign: false })
assert.equal(relayRunState({ approved: true, runtime: { appliedActive: false, foreign: true, draftActive: false } }).foreign, true)
assert.equal(client.includes('relayRunState(data)'), true, 'panel must derive state through relayRunState')
assert.equal(client.includes('isAppliedData'), false, 'old approved-only applied helper must be gone')
assert.equal(client.includes('relayRunState(fresh).kind'), true, 'apply/undo success must resolve fresh run state')
assert.equal(client.includes("freshKind !== 'applied'"), true, 'apply/undo success must require active applied state')
assert.equal(client.includes('outcome.warn === true || relayRunState(fresh)'), false, 'backend success message must not bypass fresh run-state checks')
pass('approved+inactive is startup-failed, approved+active is applied, old active is old-running; panel consumes the resolver')


// 4. Magpie Codex quota guard: defaults, validation, RPC payload, snapshot privacy and trigger states
const guardDefaultSettings = { enabled: true, reserve5hPercent: 5, reserve7dPercent: 5, quotasPath: '~/.config/magpie/quotas.json', autoRestore: false }
const guardEditable = guardFormFromSettings(guardDefaultSettings)
assert.deepEqual(guardEditable, { enabled: true, reserve5hPercent: '5', reserve7dPercent: '5', quotasPath: '~/.config/magpie/quotas.json', autoRestore: false }, 'guard defaults must be enabled 5%/5% at the default Magpie path with opt-in autoRestore off')
const legacyGuardSettings = { enabled: true, reserve5hPercent: 5, reserve7dPercent: 5, quotasPath: '~/.config/magpie/quotas.json' }
assert.equal(GUARD_DEFAULTS.autoRestore, false, 'legacy profiles default to autoRestore false')
assert.deepEqual(guardFormFromSettings(legacyGuardSettings), guardEditable, 'legacy saved settings without autoRestore load with autoRestore false')
assert.deepEqual(validateGuardForm({ ...guardEditable, autoRestore: undefined }), { ok: true, settings: guardDefaultSettings, errors: {} }, 'legacy form values without autoRestore validate as false')
const legacyPayload = guardSavePayload({ enabled: true, reserve5hPercent: '5', reserve7dPercent: '5', quotasPath: '~/.config/magpie/quotas.json' }, { revision: 'legacy-rev' })
assert.equal(legacyPayload.settings.autoRestore, false, 'new client sends an explicit boolean autoRestore even from a legacy form')
assert.equal(validateGuardForm({ ...guardEditable, autoRestore: 'yes' }).errors.autoRestore, 'invalid', 'non-boolean autoRestore must be rejected')
assert.deepEqual(validateGuardForm({ ...guardEditable, autoRestore: true }).settings, { ...guardDefaultSettings, autoRestore: true })
assert.deepEqual(GUARD_DEFAULTS.fallback, { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' })
assert.equal(GUARD_DEFAULTS.quotasPath, '~/.config/magpie/quotas.json')
assert.deepEqual(validateGuardForm(guardEditable), { ok: true, settings: guardDefaultSettings, errors: {} })
for (const value of ['0', '1', '5', '37', '100', ' 42 ']) {
  const checked = validateGuardForm({ ...guardEditable, reserve5hPercent: value, reserve7dPercent: value })
  assert.equal(checked.ok, true, 'valid threshold ' + value)
  assert.equal(checked.settings.reserve5hPercent, Number(value))
  assert.equal(checked.settings.reserve7dPercent, Number(value))
}
assert.equal(validateGuardForm({ ...guardEditable, reserve5hPercent: '0' }).settings.reserve5hPercent, 0, '0 is a real value, not a fallback')
assert.equal(validateGuardForm({ ...guardEditable, reserve5hPercent: '100' }).settings.reserve5hPercent, 100)
for (const [field, value, code] of [
  ['reserve5hPercent', '', 'integer'], ['reserve5hPercent', '-1', 'integer'], ['reserve5hPercent', '5.5', 'integer'],
  ['reserve5hPercent', 'abc', 'integer'], ['reserve5hPercent', '1e2', 'integer'], ['reserve5hPercent', '5%', 'integer'],
  ['reserve5hPercent', '101', 'range'], ['reserve7dPercent', '1000', 'integer'], ['reserve7dPercent', '101', 'range'], ['reserve7dPercent', '-0.1', 'integer'],
]) {
  const checked = validateGuardForm({ ...guardEditable, [field]: value })
  assert.equal(checked.ok, false, field + ' must reject ' + JSON.stringify(value))
  assert.equal(checked.settings, null, 'invalid guard input must never produce settings')
  assert.equal(checked.errors[field], code)
}
for (const [value, code] of [['', 'required'], ['   ', 'required'], ['line1\nline2', 'control'], ['bad\u0000path', 'control'], ['p'.repeat(4097), 'limit']]) {
  const checked = validateGuardForm({ ...guardEditable, quotasPath: value })
  assert.equal(checked.ok, false)
  assert.equal(checked.settings, null)
  assert.equal(checked.errors.quotasPath, code)
}
assert.equal(validateGuardForm({ ...guardEditable, quotasPath: '  /opt/magpie/quotas.json  ' }).settings.quotasPath, '/opt/magpie/quotas.json')
assert.equal(validateGuardForm({ ...guardEditable, quotasPath: 'D:\\\\magpie\\\\quotas.json' }).ok, true, 'local drive paths are allowed')
assert.equal(validateGuardForm({ ...guardEditable, quotasPath: './magpie/quotas.json' }).ok, true, 'local relative paths are allowed')
for (const unsafePath of ['//server/share/quotas.json', '\\\\server\\share\\quotas.json', '\\\\?\\C:\\magpie\\quotas.json', '\\\\.\\pipe\\quotas.json', '\\Device\\HarddiskVolume1\\quotas.json', '\\Device', '\\GLOBAL??\\quotas.json', '\\\\.\\quotas.json', '\\??\\C:\\quotas.json']) {
  const checked = validateGuardForm({ ...guardEditable, quotasPath: unsafePath })
  assert.equal(checked.ok, false, 'unsafe path must be rejected: ' + JSON.stringify(unsafePath))
  assert.equal(checked.settings, null)
  assert.equal(checked.errors.quotasPath, 'unsafe')
}
assert.deepEqual(validateGuardForm({ ...guardEditable, enabled: false }).settings, { ...guardDefaultSettings, enabled: false })
assert.equal(validateGuardForm(null).ok, false)
assert.equal(validateGuardForm(null).errors.form, 'invalid')
assert.equal(guardFormFromSettings(null), null)
const guardBase = { settings: guardDefaultSettings, revision: 'guard-rev-7', canSave: true, guardedProviders: ['magpie-responses', 'magpie'], fallback: { ...GUARD_DEFAULTS.fallback }, status: 'ok', issue: '', pressure: { over: false, accounts: 2, best5hRemaining: 61.5, best7dRemaining: 23, reason: 'ok' }, lastSwitch: null }
const guardPayload = guardSavePayload(guardEditable, guardBase)
assert.deepEqual(guardPayload, { action: 'guardSave', settings: guardDefaultSettings, revision: 'guard-rev-7' })
assert.deepEqual(Object.keys(guardPayload).sort(), ['action', 'revision', 'settings'])
assert.deepEqual(Object.keys(guardPayload.settings).sort(), ['autoRestore', 'enabled', 'quotasPath', 'reserve5hPercent', 'reserve7dPercent'], 'guardSave settings carry the four legacy fields plus boolean autoRestore')
assert.equal(guardSavePayload({ ...guardEditable, reserve5hPercent: '101' }, guardBase), null)
assert.equal(guardSavePayload(guardEditable, { ...guardBase, revision: 7 }), null)
assert.equal(guardSavePayload(guardEditable, null), null)


// Unsaved guard edits keep their base revision: an external guard update is a conflict, never a silent overwrite.
const guardInitialDraft = reconcileGuardForm({ snapshot: guardBase })
assert.deepEqual(guardInitialDraft, { form: guardEditable, baseRevision: 'guard-rev-7', dirty: false, conflict: false })
const guardLocalEdit = { ...guardEditable, reserve5hPercent: '9' }
const guardSameRevision = reconcileGuardForm({ localForm: guardLocalEdit, baseRevision: 'guard-rev-7', snapshot: guardBase })
assert.equal(guardSameRevision.dirty, true)
assert.equal(guardSameRevision.conflict, false)
assert.deepEqual(guardSameRevision.form, guardLocalEdit)
assert.equal(guardSameRevision.baseRevision, 'guard-rev-7')
const guardExternalBase = { ...guardBase, revision: 'guard-rev-8', settings: { ...guardDefaultSettings, reserve5hPercent: 20 }, pressure: { over: true, accounts: 0, best5hRemaining: null, best7dRemaining: null, reason: 'no-usable-codex-account' } }
const guardConflictDraft = reconcileGuardForm({ localForm: guardLocalEdit, baseRevision: 'guard-rev-7', snapshot: guardExternalBase })
assert.equal(guardConflictDraft.dirty, true)
assert.equal(guardConflictDraft.conflict, true, 'external guard update while editing must be reported as a conflict')
assert.deepEqual(guardConflictDraft.form, guardLocalEdit, 'conflict must preserve local edits')
assert.equal(guardConflictDraft.baseRevision, 'guard-rev-7', 'conflict must keep the revision the local edits are based on')
assert.equal(guardSavePayload(guardConflictDraft.form, { revision: guardConflictDraft.baseRevision }).revision, 'guard-rev-7')
const guardMatchedDraft = reconcileGuardForm({ localForm: { ...guardEditable, reserve5hPercent: '20' }, baseRevision: 'guard-rev-7', snapshot: guardExternalBase })
assert.deepEqual(guardMatchedDraft, { form: { ...guardEditable, reserve5hPercent: '20' }, baseRevision: 'guard-rev-8', dirty: false, conflict: false }, 'matching incoming settings rebase cleanly')
const guardDiscardDraft = reconcileGuardForm({ localForm: guardLocalEdit, baseRevision: 'guard-rev-7', snapshot: guardExternalBase, discard: true })
assert.deepEqual(guardDiscardDraft, { form: guardFormFromSettings(guardExternalBase.settings), baseRevision: 'guard-rev-8', dirty: false, conflict: false })
assert.deepEqual(reconcileGuardForm({ snapshot: null }), { form: null, baseRevision: null, dirty: false, conflict: false })
assert.equal(reconcileGuardForm({ localForm: guardLocalEdit, baseRevision: null, snapshot: guardExternalBase }).conflict, false, 'unknown base revision is not a conflict')
pass('reconcileGuardForm keeps the base revision of unsaved guard edits, flags external updates as conflicts instead of rebasing them, and only adopts incoming revisions when clean or discarded')
const guardRaw = {
  ...guardBase,
  settings: { ...guardDefaultSettings, extraSetting: 'drop' },
  issue: '提示：账号 user@example.com 无法读取；sk-abcdefghijklmnop',
  pressure: { over: true, accounts: 1, best5hRemaining: 4, best7dRemaining: 51, reason: '5h-reserve', accountsDetail: [{ email: 'user@example.com' }], raw: 'file text' },
  lastSwitch: { at: '2026-12-17T01:02:03.000Z', from: { provider: 'magpie-responses', model: 'codex/gpt-5', reasoningEffort: 'high', apiKey: 'sk-abcdefghijklmnop' }, to: { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' }, reason: 'quota-error', forced: true, email: 'user@example.com' },
  pendingRestores: 2,
  lastRestore: { at: '2026-12-17T01:05:06.000Z', from: { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high', apiKey: 'sk-abcdefghijklmnop' }, to: { provider: 'magpie-responses', model: 'codex/gpt-5', reasoningEffort: 'high' }, reason: 'quota-recovered', email: 'user@example.com', extra: 'drop' },
  accounts: [{ email: 'user@example.com' }],
  apiKey: 'sk-abcdefghijklmnop',
  fileText: 'raw secret file text',
}
const guardView = guardSnapshotView(guardRaw)
assert.deepEqual(Object.keys(guardView).sort(), ['canSave', 'fallback', 'guardedProviders', 'issue', 'lastRestore', 'lastSwitch', 'pendingRestores', 'pressure', 'revision', 'settings', 'status'], 'guard snapshot must be projected to allow-listed fields only')
assert.deepEqual(guardView.settings, guardDefaultSettings)
assert.deepEqual(guardView.fallback, { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' })
assert.deepEqual(guardView.guardedProviders, ['magpie-responses', 'magpie'])
assert.deepEqual(Object.keys(guardView.pressure).sort(), ['accounts', 'best5hRemaining', 'best7dRemaining', 'over', 'reason'])
assert.equal(guardView.pressure.over, true)
assert.equal(guardView.pressure.accounts, 1)
assert.equal(guardView.pressure.best5hRemaining, 4)
assert.equal(guardView.pressure.best7dRemaining, 51)
assert.equal(guardView.pressure.reason, '5h-reserve')
assert.equal(guardView.issue.includes('@'), false, 'issue must redact account emails')
assert.equal(guardView.issue.includes('sk-'), false, 'issue must redact token-like secrets')
assert.equal(guardView.lastSwitch.forced, true)
assert.deepEqual(Object.keys(guardView.lastSwitch).sort(), ['at', 'forced', 'from', 'reason', 'to'])
assert.deepEqual(guardView.lastSwitch.from, { provider: 'magpie-responses', model: 'codex/gpt-5', reasoningEffort: 'high' })
assert.equal(guardView.lastSwitch.reason, 'quota-error')
assert.equal(guardView.pendingRestores, 2)
assert.deepEqual(guardView.lastRestore, { at: '2026-12-17T01:05:06.000Z', from: { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' }, to: { provider: 'magpie-responses', model: 'codex/gpt-5', reasoningEffort: 'high' }, reason: 'quota-recovered' }, 'lastRestore is projected to allow-listed fields only')
assert.deepEqual(Object.keys(guardView.lastRestore).sort(), ['at', 'from', 'reason', 'to'])
const legacyGuardView = guardSnapshotView({ settings: legacyGuardSettings, revision: 'old', canSave: true, status: 'ok', issue: '', pressure: null })
assert.equal(legacyGuardView.settings.autoRestore, false, 'old snapshot without autoRestore reads as false')
assert.equal(legacyGuardView.lastRestore, null)
assert.equal(legacyGuardView.pendingRestores, 0, 'old snapshot without pendingRestores reads as 0')
assert.equal(guardSnapshotView({ ...guardRaw, lastRestore: { ...guardRaw.lastRestore, reason: 'other' } }).lastRestore, null, 'unknown restoration reason is dropped')
assert.equal(guardSnapshotView({ ...guardRaw, pendingRestores: -2 }).pendingRestores, 0)
assert.equal(guardSnapshotView({ ...guardRaw, pendingRestores: '3' }).pendingRestores, 0)
const guardViewText = JSON.stringify(guardView)
for (const leaked of ['@', 'sk-', 'user@example.com', 'apiKey', 'accountsDetail', 'fileText', 'raw secret', 'extraSetting']) assert.equal(guardViewText.includes(leaked), false, 'guard snapshot leaked ' + leaked)
assert.equal(JSON.stringify(guardRaw).includes('user@example.com'), true, 'fixture must contain an email so redaction is meaningful')
assert.equal(guardSnapshotView({ ...guardRaw, status: 'bogus' }).status, 'unreadable')
assert.equal(guardSnapshotView({ ...guardRaw, guardedProviders: ['magpie', 7, '', 'magpie', 'x'.repeat(200)] }).guardedProviders.join(','), 'magpie')
assert.equal(guardSnapshotView(null), null)
const guardNullWindow = guardSnapshotView({ ...guardRaw, pressure: { over: true, accounts: 2, best5hRemaining: null, best7dRemaining: 4, reason: '7d-reserve' } })
assert.equal(guardNullWindow.pressure.best5hRemaining, null, 'an unknown window must stay null')
assert.equal(guardNullWindow.pressure.best7dRemaining, 4)
assert.notEqual(guardNullWindow.pressure.best5hRemaining, 0, 'an unknown window must never become 0')
assert.equal(guardRuleView(guardNullWindow).rule, 'trigger')
assert.equal(guardRuleView(guardNullWindow).canTrigger, true)

assert.deepEqual(guardRuleView(guardView), { status: 'ok', rule: 'trigger', tone: 'warn', canTrigger: true })
const guardClearView = guardSnapshotView({ ...guardRaw, pressure: { ...guardRaw.pressure, over: false, best5hRemaining: 5, reason: 'ok' } })
assert.deepEqual(guardRuleView(guardClearView), { status: 'ok', rule: 'clear', tone: 'good', canTrigger: true })
assert.equal(guardRuleView(guardSnapshotView({ ...guardRaw, pressure: null })).rule, 'unknown')
assert.equal(guardRuleView(guardSnapshotView({ ...guardRaw, pressure: null })).canTrigger, false)
for (const missingStatus of ['missing', 'unreadable', 'invalid', 'storage-unavailable']) {
  const state = guardRuleView(guardSnapshotView({ ...guardRaw, status: missingStatus, pressure: null }))
  assert.equal(state.rule, 'unavailable')
  assert.equal(state.canTrigger, false, missingStatus + ' must not trigger from missing data')
  assert.equal(state.tone, 'warn')
  assert.equal(state.status, missingStatus)
}
assert.deepEqual(guardRuleView(guardSnapshotView({ ...guardRaw, status: 'disabled', pressure: null })), { status: 'disabled', rule: 'disabled', tone: '', canTrigger: false })
assert.equal(guardRuleView(null).canTrigger, false)

const guardDraftBefore = structuredClone(sample)
const guardDraftSignature = stableStringify(guardDraftBefore)
const guardReadData = { config: structuredClone(sample), revision: 'rev-config-9', canSave: true, canUndo: true, providers: [], diagnostic: null, runtime: {}, storage: 'profile', quotaGuard: guardRaw }
const guardMerged = mergeGuardSnapshot(guardReadData, guardRaw)
assert.notEqual(guardMerged, guardReadData)
assert.equal(guardMerged.config, guardReadData.config, 'model config reference must be preserved by guard updates')
assert.equal(guardMerged.revision, 'rev-config-9')
assert.equal(guardMerged.canSave, true)
assert.equal(stableStringify(guardMerged.config), guardDraftSignature)
assert.deepEqual(guardMerged.config, guardDraftBefore)
assert.equal(JSON.stringify(guardMerged).includes('user@example.com'), false, 'merged read data must not carry account emails')
assert.equal(JSON.stringify(guardMerged).includes('sk-'), false, 'merged read data must not carry token-like secrets')
assert.equal(guardReadData.quotaGuard.accounts.length, 1, 'merge must not mutate the caller data')
assert.deepEqual(guardReadData.config, guardDraftBefore, 'merge must not mutate the model config')
assert.equal(guardSavePayload(guardFormFromSettings(guardBase.settings), guardMerged.quotaGuard).revision, 'guard-rev-7')
const guardUpdatedRaw = { ...guardRaw, revision: 'guard-rev-8', settings: { ...guardDefaultSettings, reserve5hPercent: 12, enabled: false, autoRestore: true }, pressure: null, status: 'disabled', lastSwitch: null, lastRestore: null, pendingRestores: 0 }
const guardAfterSave = mergeGuardSnapshot(guardReadData, guardUpdatedRaw)
assert.equal(guardAfterSave.revision, guardReadData.revision)
assert.equal(guardAfterSave.config, guardReadData.config, 'saving guard settings must leave the model draft/config path untouched')
assert.equal(guardAfterSave.quotaGuard.revision, 'guard-rev-8')
assert.equal(guardAfterSave.quotaGuard.settings.reserve5hPercent, 12)
assert.equal(guardAfterSave.quotaGuard.status, 'disabled')
assert.equal(guardAfterSave.quotaGuard.canSave, true)
assert.equal(guardAfterSave.quotaGuard.lastSwitch, null)
assert.equal(guardAfterSave.quotaGuard.lastRestore, null)
assert.equal(guardAfterSave.quotaGuard.pendingRestores, 0)
assert.equal(guardAfterSave.quotaGuard.settings.autoRestore, true)
assert.equal(stableStringify(guardAfterSave.config), guardDraftSignature)
assert.deepEqual(guardFormFromSettings(guardAfterSave.quotaGuard.settings), { enabled: false, reserve5hPercent: '12', reserve7dPercent: '5', quotasPath: '~/.config/magpie/quotas.json', autoRestore: true })
assert.equal(mergeGuardSnapshot(null, guardRaw), null)
assert.equal(mergeGuardSnapshot(guardReadData, null), guardReadData)
pass('quota guard defaults are enabled 5%/5%, thresholds accept only integers 0..100, payload is exact, snapshots drop accounts/raw data, and draft/config identity is preserved')

// 5. Guard tab wiring and isolation from the model draft workflow
const guardTabsMatch = client.match(/const tabs = \[[^\n]+\]/)
assert.ok(guardTabsMatch, 'tab list must exist in the built client')
const guardTabs = guardTabsMatch[0]
const guardTabAt = guardTabs.indexOf("['guard', t('nav.guard')]")
assert.ok(guardTabAt > guardTabs.indexOf("['modes'") && guardTabAt < guardTabs.indexOf("['diagnostics'"), 'guard tab must sit between Modes and Diagnostics')
for (const wiring of [
  "if (page === 'guard') return h(Guard, {",
  "mergeGuardSnapshot(dataRef.current, latest)",
  "guardSnapshotView(data && data.quotaGuard)",
  "snapshot(reset, reset, reset)",
  "snapshot(true, false)",
  "if (!dirty && !guardDirty && !budgetDirty) return undefined",
  "[dirty, guardDirty, budgetDirty]",
  "const guardDraftState = reconcileGuardForm({ localForm: guardForm, baseRevision: guardBaseRevision, snapshot: guardSnapshot })",
  "const guardConflict = guardDraftState.conflict",
  "conflict: guardConflict",
  "guardCheck.ok === true && guardDirty && !guardConflict && !busyKey",
  "if (state.conflict) { report(t('guard.saveDisabled.conflict'), true); return }",
  "t('guard.conflictTitle')",
  "guardSavePayload(guardRef.current, { revision: guardBaseRevisionRef.current })",
  "applyGuardDraft(reconcileGuardForm({",
  "t('guard.conflictBody')",
  "t('action.reloadGuard')",
  "kind === 'refresh' || kind === 'refreshBoth' || kind === 'guardRefresh'",
  "kind === 'exit' || kind === 'exitBoth' || kind === 'guardExit'",
  "setConfirm({ kind: 'guardRefresh' })",
  "setConfirm({ kind: 'guardExit' })",
  "setConfirm({ kind: 'refreshBoth' })",
  "setConfirm({ kind: 'exitBoth' })",
  "t('guard.accounts')",
  "t('guard.best5h')",
  "t('guard.best7d')",
  "t('guard.ruleClear')",
  "t('guard.ruleTrigger')",
  "pressure.best5hRemaining === null ? t('guard.unknown')",
  "pressure.best7dRemaining === null ? t('guard.unknown')",
  "t('guard.ruleReason', { reason: triggerReason })",
  "t('guard.lastSwitchTitle')",
  "t('guard.lastSwitchNone')",
  "t('guard.lastSwitchForced')",
  "t('guard.heldNote')",
  "t('guard.status.' + statusKey)",
  "t('guard.error.' + result.errors[name])",
  "t('guard.saveHint')",
  "const footerVisible = !!busyKey || !!message || !!confirm || (!!draft && page !== 'guard')",
  "draft && data && page !== 'guard' && box('dmr-actions'",
  "t('action.saveGuard')",
  "action: 'guardSave'",
  "f.autoRestore = e.target.checked",
  "t('guard.autoRestore')",
  "t('guard.lastRestoreTitle')",
  "snapshot.pendingRestores",
  "t('guard.lastRestoreReasonValue')",
  "t('action.saveBudget')",
  "action: 'budgetSave'",
  "mergeUsageLedgerSnapshot(dataRef.current, latest)",
  "usageLedgerView(data && data.usageLedger)",
  "h(TokenBudget, {",
]) assert.equal(client.includes(wiring), true, 'missing guard wiring: ' + wiring)
assert.equal(client.includes('snapshot(true)'), false, 'draft save/apply/undo snapshots must preserve local guard edits')
assert.equal(client.includes('snapshot(false, false, true)'), false, 'guard saves must not re-read and skip the model draft revision check')
assert.equal(client.includes('allowDraftRevisionChange'), false, 'no snapshot path may bypass the model draft revision conflict check')
const guardSaveStart = client.indexOf('function saveGuard()')
const guardSaveEnd = client.indexOf('function go(', guardSaveStart)
assert.ok(guardSaveStart > 0 && guardSaveEnd > guardSaveStart, 'saveGuard function should exist')
const guardSaveSource = client.slice(guardSaveStart, guardSaveEnd)
assert.equal(guardSaveSource.includes('snapshot('), false, 'guard save never refreshes the model config revision or draft')
assert.equal(guardSaveSource.includes('await call({ action: \'read\''), false, 'guard save uses only the guardSave response')
assert.equal(guardSaveSource.includes('setDraft('), false, 'guard save never writes the model draft state')
assert.equal(guardSaveSource.includes('applyValidation('), false, 'guard save never touches model draft validation')
assert.equal(guardSaveSource.includes('mergeGuardSnapshot(dataRef.current, latest)'), true, 'guard save merges only the returned quotaGuard into read data')
assert.equal(guardSaveSource.includes('guardSavePayload(guardRef.current, { revision: guardBaseRevisionRef.current })'), true, 'guard save sends the base revision of local guard edits')
assert.equal(client.includes("t('guard.saveDisabled.conflict')"), true)
assert.equal(client.includes('accountsDetail'), false, 'guard UI must not render raw account details')
assert.equal(client.includes('pressure.accountsDetail'), false)
assert.equal(client.includes('client.quotaGuard'), false)
assert.equal(client.includes('guard.footerDraftNote'), false, 'the guard tab hides the model footer instead of leaving a conflicting note')
const guardFooterActions = client.indexOf('draft && data && page !== \'guard\' && box(\'dmr-actions\'')
assert.ok(guardFooterActions > 0, 'model draft footer actions must be gated off the guard tab')
pass('guard tab is wired between Modes and Diagnostics; guard saves use guardSave, preserve guard edits across draft saves, and confirm refresh/exit for unsaved guard edits')
// 3. Registration, locale binding, teardown scope and no implicit navigation
const regs = []
const directCtx = {
  slots: {
    register(options, component) {
      const entry = { options, component }
      regs.push(entry)
      return () => { const at = regs.indexOf(entry); if (at >= 0) regs.splice(at, 1) }
    },
    inject(name, create) { assert.ok(name === 'main' || name === 'sidebar.panellist'); return create() },
  },
}
const directOff = register(directCtx, key, () => '模型协作中心 · Relay', () => null, () => null)
assert.deepEqual(regs.map(entry => entry.options.name).sort(), ['main', 'sidebar.panellist'])
const directMain = regs.find(entry => entry.options.name === 'main')
const directSide = regs.find(entry => entry.options.name === 'sidebar.panellist')
assert.equal(directMain.options.key, key)
assert.equal(directSide.options.id, key)
assert.equal(directSide.options.order, 40)
assert.equal(directSide.options.label(), '模型协作中心 · Relay')
assert.equal('layout' in directCtx, false, 'register must not require layout/navigation services')
directOff()
assert.equal(regs.length, 0)
pass('official root main + sidebar.panellist registration requires no layout and removes only its two entries')

let loadedModule, lastController = null
class TrackedAbortController extends AbortController {
  constructor() { super(); lastController = this }
}
const sandbox = {
  window: { __ModuleLoader__: { load(entry) { loadedModule = entry } } },
  console, TextEncoder, TextDecoder, Blob, URL, setTimeout, clearTimeout, structuredClone,
  AbortController: TrackedAbortController,
}
sandbox.globalThis = sandbox
vm.runInNewContext(client, sandbox, { filename: 'client.js' })
assert.equal(loadedModule.id, 'dsh-model-relay')
const fakeReact = {
  createElement(type, props, ...children) { return { type, props, children } },
  useState(initial) { return [typeof initial === 'function' ? initial() : initial, () => {}] },
  useEffect() {},
  useRef(value) { return { current: value } },
  Fragment: Symbol('Fragment'),
}
const plugin = loadedModule.factory(name => { assert.equal(name, 'react'); return fakeReact })
assert.deepEqual([...plugin.inject].sort(), ['connection', 'layout', 'locale', 'slots'])

function makeHarness(selected) {
  const effects = []
  const entries = new Map([['unrelated', { options: { name: 'unrelated' }, component: 'untouched' }]])
  let activePanel = selected, selectCalls = 0, activeLocale = 'zh', localeRegistration = null
  const ctx = {
    get() { return undefined },
    effect(fn, label) {
      let done = false, dispose
      const run = () => { if (done) return undefined; done = true; if (typeof dispose === 'function') return dispose() }
      dispose = fn()
      effects.push({ run, label })
      return run
    },
    slots: {
      register(options, component) {
        const token = Symbol('slot')
        const entry = { options, component }
        entries.set(token, entry)
        return () => { entries.delete(token) }
      },
      inject(name, create) { return ctx.effect(create, 'slots.inject:' + name) },
      entries(name) { return [...entries.values()].filter(entry => entry.options && entry.options.name === name) },
    },
    locale: {
      register(ns, dict) {
        localeRegistration = { ns, dict }
        return () => { if (localeRegistration && localeRegistration.ns === ns) localeRegistration = null }
      },
      bind(ns) {
        return (keyName, params) => {
          const dict = localeRegistration && localeRegistration.ns === ns ? localeRegistration.dict[activeLocale] : null
          const raw = dict && dict[keyName]
          if (raw === undefined) return keyName
          return raw.replace(/\{(\w+)\}/g, (match, name) => params && Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match)
        }
      },
    },
    connection: { rpc: { call: async () => { throw new Error('registration test must not call RPC') } } },
    layout: { selectPanel(id) { selectCalls += 1; activePanel = id } },
  }
  lastController = null
  plugin.apply(ctx)
  return {
    ctx, effects, entries, setLocale(value) { activeLocale = value },
    get activePanel() { return activePanel },
    get selectCalls() { return selectCalls },
    get localeRegistration() { return localeRegistration },
    get controller() { return lastController },
    async dispose() { for (let i = effects.length - 1; i >= 0; i -= 1) await effects[i].run() },
  }
}

for (const selected of ['other', key]) {
  const harness = makeHarness(selected)
  const main = harness.entries.values().find(entry => entry.options && entry.options.name === 'main' && entry.options.key === key)
  const sidebar = harness.entries.values().find(entry => entry.options && entry.options.name === 'sidebar.panellist' && entry.options.id === key)
  assert.ok(main, 'main panel missing')
  assert.ok(sidebar, 'sidebar entry missing')
  assert.equal(typeof main.component, 'function')
  assert.equal(typeof sidebar.component, 'function')
  assert.equal(harness.entries.size, 3, 'only own main and sidebar entries are added')
  assert.equal(harness.selectCalls, 0, 'apply must not select a panel')
  assert.equal(harness.activePanel, selected)
  assert.ok(harness.localeRegistration, 'locale dictionary not registered')
  assert.equal(harness.localeRegistration.ns, key)
  const { zh, en } = harness.localeRegistration.dict
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort(), 'zh/en dictionary keys differ')
  assert.equal(zh.title, '模型协作中心 · Relay')
  assert.equal(en.title, 'Model Relay')
  assert.equal(zh['summary.startupFailed.title'], '已保存，但启动失败')
  assert.equal(zh['summary.oldRunning.title'], '旧版仍在运行')
  assert.equal(zh['summary.active.title'], '已应用正在运行')
  assert.notEqual(zh['summary.startupFailed.title'], zh['summary.active.title'])
  assert.notEqual(zh['status.startupFailed'], zh['status.applied'])
  assert.ok(Object.keys(zh).length > 200)
  assert.equal(zh['diag.cleanupNote'].includes('仍保留'), true, 'cleanup copy must preserve persisted profile state')
  assert.equal(zh['diag.cleanupNote'].includes('恢复上次已应用的版本'), true)
  assert.equal(en['diag.cleanupNote'].includes('remain'), true)
  for (const value of [...Object.values(zh), ...Object.values(en)]) assert.ok(typeof value === 'string' && value.length > 0)
  const dictionaryText = [...Object.values(zh), ...Object.values(en)].join('\n')
  for (const banned of ['项目', '/relay_status', '旧 CLI', '.dsh-created-plugins']) assert.equal(dictionaryText.includes(banned), false, 'forbidden UI copy ' + banned)
  assert.equal(localUserPathPattern.test(dictionaryText), false, 'local user-directory path must not appear in UI copy')
  for (const phrase of ['现有外部预设会保留', '不会自动接管', '等待现有任务结束', '由你本人停用旧插件', '保存草稿']) assert.equal(zh['runtime.foreign'].includes(phrase), true, 'foreign copy missing ' + phrase)
  for (const phrase of ['Existing external presets are preserved', 'will not take over automatically', 'Wait for current tasks to finish', 'disable the old plugin yourself']) assert.equal(en['runtime.foreign'].includes(phrase), true, 'foreign copy missing ' + phrase)
  assert.equal(client.includes("t('runtime.foreign')"), true, 'foreign explanation must be rendered by the panel')
  assert.equal(client.includes('apply.foreign'), false, 'removed tooltip key must not remain')
  for (const banned of ['CLI', 'Skill']) assert.equal(new RegExp('\\b' + banned + '\\b').test(dictionaryText), false, 'forbidden UI copy ' + banned)
  assert.equal(sidebar.options.label(), '模型协作中心 · Relay')
  harness.setLocale('en')
  assert.equal(sidebar.options.label(), 'Model Relay')
  harness.setLocale('zh')
  const staticKeys = new Set([...client.matchAll(/(?<![A-Za-z0-9_$])t\('([^'\n]+)'/g)].map(match => match[1]))
  for (const used of staticKeys) {
    if (used.endsWith('.')) continue
    assert.ok(Object.prototype.hasOwnProperty.call(zh, used), 'missing zh key ' + used)
    assert.ok(Object.prototype.hasOwnProperty.call(en, used), 'missing en key ' + used)
  }
  const errorCodes = ['tooLarge', 'invalidJson', 'invalidShape', 'invalidVersion', 'invalidType', 'missingKey', 'missingModels', 'missingModes', 'limitExceeded', 'invalidAlias', 'invalidModeId', 'invalidValue', 'danglingReference', 'missingExecutor', 'reviewDelegation', 'credentials', 'unknownKey', 'unverified', 'invalidCandidate', 'modeBackupsRemoved', 'costCandidatesMoved']
  for (const suffix of errorCodes) assert.ok(Object.prototype.hasOwnProperty.call(zh, 'import.error.' + suffix), 'missing import error ' + suffix)
  for (const role of ['lead', 'execute', 'review']) assert.ok(Object.prototype.hasOwnProperty.call(zh, 'mode.role.' + role))
  for (const kind of ['apply', 'undo', 'discard', 'refresh', 'exit', 'import']) for (const part of ['title', 'body', 'button']) assert.ok(Object.prototype.hasOwnProperty.call(zh, 'confirm.' + kind + '.' + part), 'missing confirm copy ' + kind + '.' + part)
  const controller = harness.controller
  assert.ok(controller instanceof AbortController)
  await harness.dispose()
  assert.equal(harness.selectCalls, 0, 'disposal must not navigate or close another panel')
  assert.equal(harness.activePanel, selected, 'disposal must not alter the selected panel')
  assert.equal(harness.entries.size, 1)
  assert.ok(harness.entries.has('unrelated'), 'unrelated slot entry must survive')
  assert.equal(harness.localeRegistration, null, 'locale registration must be released')
  assert.equal(controller.signal.aborted, true, 'lifetime abort signal must fire on unload')
}
pass('client factory id/inject/localization complete; scoped apply/dispose leaves unrelated and active navigation untouched')


// 6. Bilingual guard copy: defaults, read-only data, held/codex scope, states, validation and draft independence
const guardLocaleHarness = makeHarness('other')
const guardDictZh = guardLocaleHarness.localeRegistration.dict.zh
const guardDictEn = guardLocaleHarness.localeRegistration.dict.en
assert.deepEqual(Object.keys(guardDictZh).sort(), Object.keys(guardDictEn).sort(), 'zh/en guard dictionary keys differ')
assert.equal(guardDictZh['nav.guard'], '配额守卫')
assert.equal(guardDictEn['nav.guard'], 'Quota guard')
assert.equal(guardDictZh['action.saveGuard'], '保存守卫设置')
assert.equal(guardDictEn['action.saveGuard'], 'Save guard settings')
assert.ok(guardDictZh['busy.guardSave'] && guardDictEn['busy.guardSave'])
for (const keyName of ['guard.enabled', 'guard.reserve5h', 'guard.reserve7d', 'guard.pathLabel', 'guard.settingsTitle', 'guard.statusTitle', 'guard.ruleTitle']) {
  assert.ok(guardDictZh[keyName], 'missing zh key ' + keyName)
  assert.ok(guardDictEn[keyName], 'missing en key ' + keyName)
}
assert.ok(guardDictZh['guard.reserve5h'].includes('5 小时窗口') && guardDictZh['guard.reserve5h'].includes('剩余阈值 %'))
assert.ok(guardDictZh['guard.reserve7d'].includes('7 天窗口') && guardDictZh['guard.reserve7d'].includes('剩余阈值 %'))
assert.ok(guardDictEn['guard.reserve5h'].includes('5-hour window') && guardDictEn['guard.reserve5h'].includes('remaining threshold %'))
assert.ok(guardDictEn['guard.reserve7d'].includes('7-day window') && guardDictEn['guard.reserve7d'].includes('remaining threshold %'))
assert.ok(guardDictZh['guard.reserveHint'].includes('整数 0–100') && guardDictZh['guard.reserveHint'].includes('默认 5'))
assert.ok(guardDictEn['guard.reserveHint'].includes('Integer 0–100') && guardDictEn['guard.reserveHint'].includes('default 5'))
assert.ok(guardDictZh['guard.pathHint'].includes('~/.config/magpie/quotas.json') && guardDictZh['guard.pathHint'].includes('用户主目录') && guardDictZh['guard.pathHint'].includes('自定义路径') && guardDictZh['guard.pathHint'].includes('只读'))
assert.ok(guardDictEn['guard.pathHint'].includes('~/.config/magpie/quotas.json') && guardDictEn['guard.pathHint'].includes('home directory') && guardDictEn['guard.pathHint'].includes('custom paths') && guardDictEn['guard.pathHint'].includes('read-only'))
for (const phrase of ['可选的 Magpie Codex 配额守卫', '默认启用', '5%', '不读取凭据', '不修改 Magpie', '自动恢复默认关闭', '下一步前', '并非必然恢复', '只读']) assert.equal(guardDictZh['guard.intro'].includes(phrase), true, 'zh intro missing ' + phrase)
for (const phrase of ['Optional Magpie Codex quota guard', 'enabled by default', '5%', 'never reads credentials', 'modifies Magpie', 'Automatic restoration is off by default', 'before a safe next step', 'never guaranteed', 'read-only']) assert.equal(guardDictEn['guard.intro'].includes(phrase), true, 'en intro missing ' + phrase)
assert.equal(guardDictZh['guard.intro'].includes('也不会自动升级回 GPT'), false, 'absolute no-restore claim must be removed')
assert.equal(guardDictEn['guard.intro'].includes('or automatically upgrade back to GPT'), false, 'absolute no-restore claim must be removed')
for (const phrase of ['仅对此插件管理的 relay 预设', 'guardedProviders', 'codex/', 'magpie-responses', 'magpie', '所绑定模型别名内的候选顺序', '未配置额外候选', 'deepseek-account / deepseek-flash / high']) assert.equal(guardDictZh['guard.scope'].includes(phrase), true, 'zh scope missing ' + phrase)
for (const phrase of ['relay presets managed by this plugin', 'guardedProviders', 'codex/', 'magpie-responses', 'magpie', 'candidate order inside the bound model alias', 'without extra candidates', 'deepseek-account / deepseek-flash / high']) assert.equal(guardDictEn['guard.scope'].includes(phrase), true, 'en scope missing ' + phrase)
assert.equal(guardDictZh['guard.scope'].includes('回退目标固定为'), false, 'old fixed fallback copy must be gone')
assert.equal(guardDictEn['guard.scope'].includes('fallback target is fixed'), false, 'old fixed fallback copy must be gone')
assert.equal(guardDictZh['guard.fallbackTitle'], '默认兜底（别名未配置额外候选时）')
assert.equal(guardDictEn['guard.fallbackTitle'], 'Default fallback (when the alias has no extra candidates)')
for (const phrase of ['held', 'QUOTA', 'ACCOUNT_QUOTA', '不按阈值回退', '文件缺失或无效', '强制回退', '按别名候选顺序接替仅在守卫启用时生效', '关闭守卫不会自动切换或触发自动恢复']) assert.equal(guardDictZh['guard.edges'].includes(phrase), true, 'zh edges missing ' + phrase)
for (const phrase of ['all Codex accounts are held', 'QUOTA', 'ACCOUNT_QUOTA', 'does not trigger threshold fallback', 'missing or invalid', 'force it', 'Following alias candidate order applies only while the guard is enabled', 'turning it off neither switches automatically nor triggers automatic restoration']) assert.equal(guardDictEn['guard.edges'].includes(phrase), true, 'en edges missing ' + phrase)
for (const phrase of ['立即生效', '保存并应用', '模型草稿']) assert.equal(guardDictZh['guard.immediate'].includes(phrase), true, 'zh immediate missing ' + phrase)
for (const phrase of ['takes effect immediately', 'Save & apply', 'model draft']) assert.equal(guardDictEn['guard.immediate'].includes(phrase), true, 'en immediate missing ' + phrase)
for (const phrase of ['手动切回 GPT', '新建会话', '仍受守卫检查', '自动恢复默认关闭', '下一步前', '并非保证', '仍可手动切回']) assert.equal(guardDictZh['guard.afterFallback'].includes(phrase), true, 'zh after-fallback missing ' + phrase)
for (const phrase of ['switch back to GPT manually', 'new session', 'still checked by the guard', 'Automatic restoration is off by default', 'before a safe next step', 'never guaranteed', 'switch back manually']) assert.equal(guardDictEn['guard.afterFallback'].includes(phrase), true, 'en after-fallback missing ' + phrase)
assert.equal(guardDictZh['guard.heldNote'].includes('held 账号已由 Magpie 排除'), true)
assert.equal(guardDictEn['guard.heldNote'].includes('Held accounts are already excluded by Magpie'), true)
assert.equal(guardDictZh['guard.formBadge'].includes('独立于模型配置草稿'), true)
assert.equal(guardDictEn['guard.formBadge'].includes('Separate from model config drafts'), true)
assert.equal(guardDictZh['guard.footerDraftNote'], undefined)
assert.equal(guardDictEn['guard.footerDraftNote'], undefined)
for (const statusKey of ['ok', 'disabled', 'missing', 'invalid', 'unreadable', 'storage-unavailable', 'unavailable']) {
  assert.ok(guardDictZh['guard.status.' + statusKey], 'missing zh guard status ' + statusKey)
  assert.ok(guardDictEn['guard.status.' + statusKey], 'missing en guard status ' + statusKey)
}
for (const ruleKey of ['guard.ruleClear', 'guard.ruleTrigger', 'guard.ruleDisabled', 'guard.ruleUnavailable', 'guard.ruleUnknown', 'guard.ruleTitle']) {
  assert.ok(guardDictZh[ruleKey] && guardDictEn[ruleKey], 'missing rule copy ' + ruleKey)
}
assert.equal(guardDictZh['guard.ruleClear'], '未触发')
assert.ok(guardDictZh['guard.ruleTrigger'].includes('将触发回退'))
assert.ok(guardDictZh['guard.ruleUnavailable'].includes('不会按阈值回退'))
assert.ok(guardDictEn['guard.ruleUnavailable'].includes('no threshold fallback'))
assert.ok(guardDictZh['guard.unavailableNote'].includes('不会按阈值自动回退') && guardDictZh['guard.unavailableNote'].includes('0%') && guardDictZh['guard.unavailableNote'].includes('ACCOUNT_QUOTA'))
assert.ok(guardDictEn['guard.unavailableNote'].includes('no threshold-based fallback') && guardDictEn['guard.unavailableNote'].includes('0%') && guardDictEn['guard.unavailableNote'].includes('ACCOUNT_QUOTA'))
assert.ok(guardDictZh['guard.disabledNote'].includes('已停用') && guardDictZh['guard.disabledNote'].includes('不会自动回退'))
assert.ok(guardDictEn['guard.disabledNote'].includes('disabled') && guardDictEn['guard.disabledNote'].includes('will not trigger a fallback'))
assert.equal(guardDictZh['guard.accounts'], '可用账号')
assert.equal(guardDictZh['guard.accountsValue'], '{count} 个')
assert.equal(guardDictZh['guard.best5h'], '5 小时最佳剩余')
assert.equal(guardDictZh['guard.best7d'], '7 天最佳剩余')
assert.ok(guardDictZh['guard.percentValue'].includes('{value}%') && guardDictEn['guard.percentValue'].includes('{value}%'))
assert.equal(guardDictEn['guard.accounts'], 'Usable accounts')
assert.equal(guardDictEn['guard.best5h'], 'Best 5-hour remaining')
assert.equal(guardDictEn['guard.best7d'], 'Best 7-day remaining')
for (const keyName of ['guard.lastSwitchTitle', 'guard.lastSwitchNone', 'guard.lastSwitchAt', 'guard.lastSwitchRoute', 'guard.lastSwitchReason', 'guard.lastSwitchMode', 'guard.lastSwitchForced', 'guard.lastSwitchAuto', 'guard.lastSwitchNote']) {
  assert.ok(guardDictZh[keyName] && guardDictEn[keyName], 'missing last-switch copy ' + keyName)
}
for (const keyName of ['guard.autoRestore', 'guard.autoRestoreOn', 'guard.autoRestoreOff', 'guard.autoRestoreHint', 'guard.autoRestoreState', 'guard.pendingRestores', 'guard.lastRestoreTitle', 'guard.lastRestoreNone', 'guard.lastRestoreAt', 'guard.lastRestoreRoute', 'guard.lastRestoreReason', 'guard.lastRestoreReasonValue', 'guard.lastRestoreNote']) {
  assert.ok(guardDictZh[keyName] && guardDictEn[keyName], 'missing autoRestore copy ' + keyName)
}
assert.equal(guardDictZh['guard.autoRestore'], '配额恢复后自动切回原模型')
assert.equal(guardDictEn['guard.autoRestore'], 'Restore the original model after quota recovery')
assert.equal(guardDictZh['guard.autoRestoreOn'], '已开启')
assert.equal(guardDictEn['guard.autoRestoreOff'], 'Off (default)')
for (const phrase of ['本守卫曾把会话自动降级', '仍保持该降级', '同一合格账号', '5 小时与 7 天', '高于各自保留阈值', '连续 2 次新鲜配额更新', '至少 60 秒', '下一次安全步骤前', '并非保证', '手动切换、策略变化、重载或重启会取消待恢复记录']) assert.equal(guardDictZh['guard.autoRestoreHint'].includes(phrase), true, 'zh autoRestore hint missing ' + phrase)
for (const phrase of ['this guard itself downgraded', 'still uses that fallback', 'same eligible account', '5-hour and 7-day', 'above their reserve thresholds', '2 fresh updates', 'at least 60 seconds', 'before the next safe step', 'not guaranteed', 'manual switch, policy change, reload, or restart cancels pending restoration']) assert.equal(guardDictEn['guard.autoRestoreHint'].includes(phrase), true, 'en autoRestore hint missing ' + phrase)
assert.ok(guardDictZh['guard.lastRestoreNone'].includes('尚未') && guardDictEn['guard.lastRestoreNone'].includes('No automatic restoration'))
assert.ok(guardDictZh['guard.pendingRestores'].includes('待恢复') && guardDictEn['guard.pendingRestores'].includes('pending restoration'))
assert.ok(guardDictZh['guard.lastSwitchForced'].includes('QUOTA 强制'))
assert.equal(guardDictZh['guard.lastSwitchAuto'], '自动')
assert.equal(guardDictEn['guard.lastSwitchAuto'], 'Automatic')
for (const reason of ['5h-reserve', '7d-reserve', 'ok', 'no-usable-codex-account', 'quota-error']) {
  assert.ok(guardDictZh['guard.reason.' + reason], 'missing zh guard reason ' + reason)
  assert.ok(guardDictEn['guard.reason.' + reason], 'missing en guard reason ' + reason)
}
for (const code of ['integer', 'range', 'required', 'control', 'unsafe', 'limit', 'invalid']) {
  assert.ok(guardDictZh['guard.error.' + code], 'missing zh guard error ' + code)
  assert.ok(guardDictEn['guard.error.' + code], 'missing en guard error ' + code)
}
assert.ok(guardDictZh['guard.error.integer'].includes('整数'))
assert.ok(guardDictZh['guard.error.range'].includes('0 到 100'))
assert.ok(guardDictEn['guard.error.range'].includes('0 and 100'))
assert.ok(guardDictZh['guard.error.unsafe'].includes('UNC') && guardDictZh['guard.error.unsafe'].includes('命名空间'))
assert.ok(guardDictEn['guard.error.unsafe'].includes('UNC') && guardDictEn['guard.error.unsafe'].includes('namespace'))
assert.ok(guardDictZh['guard.pathHint'].includes('本机本地路径') && guardDictZh['guard.pathLabel'].includes('Magpie'))
assert.ok(guardDictEn['guard.pathHint'].includes('local filesystem paths'))
for (const kind of ['guardRefresh', 'refreshBoth', 'guardExit', 'exitBoth']) for (const part of ['title', 'body', 'button']) {
  assert.ok(guardDictZh['confirm.' + kind + '.' + part], 'missing zh confirm ' + kind + '.' + part)
  assert.ok(guardDictEn['confirm.' + kind + '.' + part], 'missing en confirm ' + kind + '.' + part)
}
assert.ok(guardDictZh['confirm.guardRefresh.body'].includes('模型配置草稿保持不变'))
assert.ok(guardDictEn['confirm.guardRefresh.body'].includes('model configuration draft is unchanged'))
assert.ok(guardDictZh['msg.guardSaved'].includes('立即生效') && guardDictZh['msg.guardSaved'].includes('模型草稿保持不变'))
assert.ok(guardDictEn['msg.guardSaved'].includes('now in effect') && guardDictEn['msg.guardSaved'].includes('model draft is unchanged'))
assert.ok(guardDictZh['guard.conflictBody'].includes('不会覆盖外部更新') && guardDictZh['guard.conflictBody'].includes('重新载入已保存设置'))
assert.ok(guardDictEn['guard.conflictBody'].includes('cannot overwrite the external update') && guardDictEn['guard.conflictBody'].includes('Reload the saved settings'))
assert.ok(guardDictZh['guard.saveDisabled.conflict'].includes('重新载入') && guardDictEn['guard.saveDisabled.conflict'].includes('Reload'))
assert.equal(guardDictZh['action.reloadGuard'], '重新载入已保存设置')
assert.equal(guardDictEn['action.reloadGuard'], 'Reload saved settings')
const guardCopyAll = Object.keys(guardDictZh).filter(name => name.startsWith('guard.') || name.includes('guard')).map(name => guardDictZh[name] + '\n' + guardDictEn[name]).join('\n')
assert.equal(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(guardCopyAll), false, 'guard UI copy must not include an email address')
assert.equal(/sk-[A-Za-z0-9_-]{8,}/.test(guardCopyAll), false, 'guard UI copy must not include a token-like secret')
await guardLocaleHarness.dispose()
pass('bilingual guard copy covers optional defaults, read-only scope, codex/held rules, warning states, validation and draft separation without leaking accounts or secrets')

// 7. Bilingual candidate model copy: alias editor, readonly Flow summary, guard scope and migration errors
const candidateKeys = [
  'flow.candidateCount', 'flow.candidateSummary', 'flow.candidatesInAlias',
  'candidate.label', 'candidate.primaryBadge', 'candidate.backupBadge', 'candidate.countBadge', 'candidate.help', 'candidate.add', 'candidate.addLimit', 'candidate.addHint',
  'candidate.labelPrimary', 'candidate.labelBackup', 'candidate.addBackup', 'candidate.addBackupTitle', 'candidate.makePrimary', 'candidate.makePrimaryTitle',
  'candidate.moveUpHint', 'candidate.moveDownHint', 'candidate.costDetails', 'candidate.costDetailsHint',
  'candidate.costSummary.none', 'candidate.costSummary.price', 'candidate.costSummary.unpriced', 'candidate.costSummary.tier', 'candidate.costSummary.peak',
  'flow.editCandidates', 'flow.editCandidatesTitle', 'steps.aria', 'steps.one', 'steps.two', 'steps.three',
  'candidate.remove', 'candidate.keepOne', 'candidate.moveUp', 'candidate.moveDown', 'candidate.testName',
  'candidate.providerAria', 'candidate.modelAria', 'candidate.effortAria', 'candidate.catalogAria',
  'candidate.tier', 'candidate.tierAria', 'candidate.tier1', 'candidate.tier2', 'candidate.tier3',
  'candidate.price', 'candidate.priceAria', 'candidate.pricePlaceholder', 'candidate.priceHint',
  'candidate.peakAware', 'candidate.peakAwareAria', 'candidate.peakAwareOn', 'candidate.peakAwareOff', 'candidate.peakAwareHint',
  'candidate.priceOverview', 'candidate.unpriced', 'candidate.pricedSummary', 'candidate.pricedSummaryPeak',
  'candidate.error.tier', 'candidate.error.price', 'candidate.error.effort', 'candidate.error.provider', 'candidate.error.model', 'candidate.error.peakAware',
  'candidate.error.empty', 'candidate.error.limit', 'candidate.error.duplicate', 'candidate.error.general',
  'candidate.invalidBeforeSubmit', 'candidate.fixBeforeSubmit',
  'import.error.invalidCandidate', 'import.error.modeBackupsRemoved', 'import.error.costCandidatesMoved',
]
for (const keyName of candidateKeys) {
  assert.ok(guardDictZh[keyName], 'missing zh candidate key ' + keyName)
  assert.ok(guardDictEn[keyName], 'missing en candidate key ' + keyName)
}
for (const oldKey of ['flow.backupLabel', 'flow.backupNone', 'flow.backupAria', 'flow.backupPickFirst', 'flow.backupsLabel', 'flow.backupsHelpTitle', 'flow.backupsHelpGuard', 'flow.backupsHelpFallback', 'flow.backupsHelpLimits', 'import.error.invalidBackup', 'cost.candidatesTitle', 'cost.candidatesEmpty', 'cost.candidateLabel', 'cost.addCandidate', 'cost.moveUp', 'cost.moveDown', 'cost.peakAware', 'cost.peakAwareOn', 'cost.peakAwareHint']) {
  assert.equal(guardDictZh[oldKey], undefined, 'removed zh key must be gone: ' + oldKey)
  assert.equal(guardDictEn[oldKey], undefined, 'removed en key must be gone: ' + oldKey)
}
for (const keyName of ['candidate.label', 'candidate.providerAria', 'candidate.modelAria', 'candidate.effortAria', 'candidate.tierAria', 'candidate.priceAria', 'candidate.peakAwareAria', 'candidate.testName', 'candidate.error.limit']) {
  assert.ok(guardDictZh[keyName].includes('{index}') || guardDictZh[keyName].includes('{max}'), 'zh ' + keyName + ' placeholder')
  assert.ok(guardDictEn[keyName].includes('{index}') || guardDictEn[keyName].includes('{max}'), 'en ' + keyName + ' placeholder')
}
for (const phrase of ['第一个是主模型', '按顺序回退', '最多 3 个', '分时成本设置（可选）', '仅在启用成本调度时使用']) assert.equal(guardDictZh['candidate.help'].includes(phrase), true, 'zh candidate help missing ' + phrase)
for (const phrase of ['first candidate is the primary', 'fall back in order', 'up to 3 candidates', 'Time-of-day cost settings (optional)', 'only when cost routing is enabled']) assert.equal(guardDictEn['candidate.help'].includes(phrase), true, 'en candidate help missing ' + phrase)
for (const phrase of ['沿用主候选的提供商', '模型 ID 留空并自动聚焦', '不同的模型', '目录选择']) assert.equal(guardDictZh['candidate.addHint'].includes(phrase), true, 'zh add hint missing ' + phrase)
for (const phrase of ['keeps the primary’s provider', 'empty and focused', 'different model', 'catalog is available']) assert.equal(guardDictEn['candidate.addHint'].includes(phrase), true, 'en add hint missing ' + phrase)
assert.equal(guardDictZh['candidate.labelPrimary'], '主模型')
assert.equal(guardDictEn['candidate.labelPrimary'], 'Primary model')
assert.ok(guardDictZh['candidate.labelBackup'].includes('备选 {number}') && guardDictEn['candidate.labelBackup'].includes('Backup {number}'))
assert.equal(guardDictZh['candidate.addBackup'], '添加备选')
assert.equal(guardDictEn['candidate.addBackup'], 'Add backup')
assert.equal(guardDictZh['candidate.makePrimary'], '设为主模型')
assert.equal(guardDictEn['candidate.makePrimary'], 'Make primary')
for (const phrase of ['分时成本设置（可选）']) assert.ok(guardDictZh['candidate.costDetails'].includes(phrase))
assert.ok(guardDictEn['candidate.costDetails'].includes('Time-of-day cost settings (optional)'))
for (const phrase of ['留空', '备选', '回退', '仅成本调度需要单价']) assert.equal(guardDictZh['candidate.costDetailsHint'].includes(phrase), true, 'zh cost details hint missing ' + phrase)
for (const phrase of ['empty', 'backups', 'fallback', 'only cost routing needs a price']) assert.equal(guardDictEn['candidate.costDetailsHint'].includes(phrase), true, 'en cost details hint missing ' + phrase)
assert.equal(guardDictZh['candidate.costSummary.none'], '未设置')
assert.equal(guardDictEn['candidate.costSummary.none'], 'Not set')
for (const [keyName, holder, phrase] of [['price', 'candidate.costSummary.price', '{price}'], ['tier', 'candidate.costSummary.tier', '{tier}'], ['peak', 'candidate.costSummary.peak', '峰时']]) { assert.ok(guardDictZh[holder].includes(phrase), 'zh ' + keyName) }
assert.ok(guardDictEn['candidate.costSummary.price'].includes('{price}') && guardDictEn['candidate.costSummary.tier'].includes('{tier}') && guardDictEn['candidate.costSummary.peak'].includes('Peak'))
for (const keyName of ['steps.one', 'steps.two', 'steps.three']) { assert.ok(guardDictZh[keyName] && guardDictEn[keyName], 'missing progress step ' + keyName) }
assert.ok(guardDictZh['steps.one'].includes('校验草稿') && guardDictZh['steps.two'].includes('保存并应用') && guardDictZh['steps.three'].includes('新会话'))
assert.ok(guardDictEn['steps.one'].includes('Validate draft') && guardDictEn['steps.two'].includes('Save & apply') && guardDictEn['steps.three'].includes('new session'))
assert.equal(guardDictZh['flow.editCandidates'], '编辑候选')
assert.equal(guardDictEn['flow.editCandidates'], 'Edit candidates')
assert.ok(guardDictZh['flow.editCandidatesTitle'].includes('{alias}') && guardDictEn['flow.editCandidatesTitle'].includes('{alias}'))
assert.ok(guardDictZh['msg.appliedWithNewSession'].includes('新会话生效') && guardDictEn['msg.appliedWithNewSession'].includes('Takes effect in new sessions'))
for (const phrase of ['留空', '不参与成本调度']) assert.equal(guardDictZh['candidate.pricePlaceholder'].includes(phrase), true, 'zh price placeholder missing ' + phrase)
for (const phrase of ['Empty', 'excluded from cost routing']) assert.equal(guardDictEn['candidate.pricePlaceholder'].includes(phrase), true, 'en price placeholder missing ' + phrase)
for (const phrase of ['未定价', '不参与成本调度']) assert.equal(guardDictZh['candidate.unpriced'].includes(phrase), true, 'zh unpriced summary missing ' + phrase)
for (const phrase of ['Unpriced', 'excluded from cost routing']) assert.equal(guardDictEn['candidate.unpriced'].includes(phrase), true, 'en unpriced summary missing ' + phrase)
for (const phrase of ['有限非负', '回退', '不参与成本调度']) assert.equal(guardDictZh['candidate.priceHint'].includes(phrase), true, 'zh price hint missing ' + phrase)
for (const phrase of ['finite non-negative', 'fallback', 'excluded from cost routing']) assert.equal(guardDictEn['candidate.priceHint'].includes(phrase), true, 'en price hint missing ' + phrase)
for (const phrase of ['价', '{price}']) assert.equal(guardDictZh['candidate.pricedSummary'].includes(phrase), true, 'zh priced summary missing ' + phrase)
for (const phrase of ['Effective price', '{price}']) assert.equal(guardDictEn['candidate.pricedSummary'].includes(phrase), true, 'en priced summary missing ' + phrase)
for (const phrase of ['候选模型在“模型与账号 → 模型别名”中配置', '模式角色只绑定一个别名', '不跨别名选择备选']) assert.equal(guardDictZh['flow.candidatesInAlias'].includes(phrase), true, 'zh flow hint missing ' + phrase)
for (const phrase of ['Models & accounts → Model aliases', 'a mode role binds one alias', 'never picks backups across aliases']) assert.equal(guardDictEn['flow.candidatesInAlias'].includes(phrase), true, 'en flow hint missing ' + phrase)
for (const phrase of ['{count}']) assert.equal(guardDictZh['flow.candidateCount'].includes(phrase), true)
for (const phrase of ['{index}', '{model}', '{provider}', '{effort}']) assert.equal(guardDictZh['flow.candidateSummary'].includes(phrase), true)
for (const phrase of ['{index}', '{model}', '{provider}', '{effort}']) assert.equal(guardDictEn['flow.candidateSummary'].includes(phrase), true)
assert.ok(guardDictZh['candidate.error.duplicate'].includes('同一模型别名'))
assert.ok(guardDictEn['candidate.error.duplicate'].includes('one alias'))
assert.ok(guardDictZh['candidate.error.price'].includes('不参与成本调度'))
assert.ok(guardDictEn['candidate.error.price'].includes('exclude from cost routing'))
assert.ok(guardDictZh['candidate.keepOne'].includes('至少保留一个'))
assert.ok(guardDictEn['candidate.keepOne'].includes('at least one'))
assert.ok(guardDictZh['candidate.addLimit'].includes('最多 3'))
assert.ok(guardDictEn['candidate.addLimit'].includes('at most 3'))
for (const phrase of ['模型与账号 → 模型别名', '候选模型配置存在错误', '校验、保存或应用']) assert.equal(guardDictZh['candidate.invalidBeforeSubmit'].includes(phrase), true, 'zh candidate gate missing ' + phrase)
for (const phrase of ['Models & accounts → Model aliases', 'Candidate models have invalid settings', 'validating, saving, or applying']) assert.equal(guardDictEn['candidate.invalidBeforeSubmit'].includes(phrase), true, 'en candidate gate missing ' + phrase)
for (const phrase of ['{path}', '1–3', '档位', '单价', '峰时计价', '同一别名']) assert.equal(guardDictZh['import.error.invalidCandidate'].includes(phrase), true, 'zh invalidCandidate missing ' + phrase)
for (const phrase of ['{path}', '1–3', 'tier', 'price', 'peak-aware', 'one alias']) assert.equal(guardDictEn['import.error.invalidCandidate'].includes(phrase), true, 'en invalidCandidate missing ' + phrase)
for (const phrase of ['已移除', '*Backups', 'candidates', '模型别名']) assert.equal(guardDictZh['import.error.modeBackupsRemoved'].includes(phrase), true, 'zh modeBackupsRemoved missing ' + phrase)
for (const phrase of ['removed', '*Backups', 'model alias']) assert.equal(guardDictEn['import.error.modeBackupsRemoved'].includes(phrase), true, 'en modeBackupsRemoved missing ' + phrase)
for (const phrase of ['已移除', 'candidates', '模型别名']) assert.equal(guardDictZh['import.error.costCandidatesMoved'].includes(phrase), true, 'zh costCandidatesMoved missing ' + phrase)
for (const phrase of ['removed', 'candidates', 'model alias']) assert.equal(guardDictEn['import.error.costCandidatesMoved'].includes(phrase), true, 'en costCandidatesMoved missing ' + phrase)
const candidateCopyAll = [...candidateKeys, 'guard.scope', 'guard.edges', 'guard.fallbackTitle'].map(keyName => guardDictZh[keyName] + '\n' + guardDictEn[keyName]).join('\n')
assert.equal(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(candidateCopyAll), false, 'candidate copy must not include an email address')
assert.equal(/sk-[A-Za-z0-9_-]{8,}/.test(candidateCopyAll), false, 'candidate copy must not include a token-like secret')
pass('bilingual candidate copy explains in-alias primary/backups, unpriced exclusion, duplicate/uniqueness errors and removed legacy fields')

// 8. Bilingual cost routing copy: scheduling-only fields, bound aliases and migrated candidates
for (const keyName of ['nav.cost', 'cost.heading', 'cost.badgeEnabled', 'cost.badgeDisabled', 'cost.emptyTitle', 'cost.emptyBody', 'cost.valueTitle', 'cost.valueBody', 'cost.emptyStep1', 'cost.emptyStep2', 'cost.emptyStep3', 'cost.editCandidates', 'cost.editCandidatesTitle', 'cost.enable', 'cost.intro', 'cost.roleScope', 'cost.costExplanation', 'cost.runtimeNote', 'cost.settingsTitle', 'cost.enabled', 'cost.enabledOn', 'cost.enabledOff', 'cost.enabledHint', 'cost.timezone', 'cost.timezoneAria', 'cost.timezoneHint', 'cost.roleTiers.executor', 'cost.roleTiers.helper', 'cost.roleTierHint', 'cost.tier1', 'cost.tier2', 'cost.tier3', 'cost.peakTitle', 'cost.peakMissing', 'cost.addPeak', 'cost.weekdays', 'cost.weekdaysHint', 'cost.windows', 'cost.windowsHint', 'cost.windowStart', 'cost.windowEnd', 'cost.windowAriaStart', 'cost.windowAriaEnd', 'cost.addWindow', 'cost.removeWindow', 'cost.remove', 'cost.multiplier', 'cost.multiplierHint', 'cost.skipDates', 'cost.skipDatesPlaceholder', 'cost.skipDatesHint', 'cost.candidatesMoved', 'cost.previewTitle', 'cost.previewNow', 'cost.previewNote', 'cost.previewPeakActive', 'cost.previewPeakInactive', 'cost.previewDisabled', 'cost.previewRoleExecutor', 'cost.previewRoleHelper', 'cost.previewRoleTier', 'cost.previewChoice', 'cost.previewEffective', 'cost.previewDetail', 'cost.previewCandidate', 'cost.previewNoCandidate', 'cost.previewNoBound', 'cost.previewBoundAliases', 'cost.previewUnavailable', 'cost.previewDisclaimer', 'cost.invalidBeforeSubmit', 'cost.fixBeforeSubmit', 'import.error.invalidCostScheduler']) {
  assert.ok(guardDictZh[keyName], 'missing zh cost key ' + keyName)
  assert.ok(guardDictEn[keyName], 'missing en cost key ' + keyName)
}
for (const oldKey of ['cost.candidatesTitle', 'cost.candidatesEmpty', 'cost.candidateLabel', 'cost.candidateAlias', 'cost.candidatePrice', 'cost.peakAware', 'cost.addCandidate', 'cost.addLimit', 'cost.addNoAlias', 'cost.aliasMissingHint', 'cost.invalidAliasOption', 'cost.chooseAlias', 'cost.candidateCount']) {
  assert.equal(guardDictZh[oldKey], undefined, 'zh global cost candidate key must be gone: ' + oldKey)
  assert.equal(guardDictEn[oldKey], undefined, 'en global cost candidate key must be gone: ' + oldKey)
}
for (let day = 1; day <= 7; day += 1) {
  assert.ok(guardDictZh['cost.weekday.' + day] && guardDictEn['cost.weekday.' + day], 'missing cost weekday ' + day)
}
for (const code of ['object', 'unknownField', 'boolean', 'required', 'array', 'weekday', 'timezone', 'tier', 'number', 'time', 'windowOrder', 'multiplier', 'date']) {
  assert.ok(guardDictZh['cost.error.' + code], 'missing zh cost error ' + code)
  assert.ok(guardDictEn['cost.error.' + code], 'missing en cost error ' + code)
}
for (const reason of ['peak', 'no-peak', 'non-peak-weekday', 'skip-date', 'outside-window', 'invalid-timezone']) {
  assert.ok(guardDictZh['cost.peakReason.' + reason], 'missing zh peak reason ' + reason)
  assert.ok(guardDictEn['cost.peakReason.' + reason], 'missing en peak reason ' + reason)
}
assert.equal(guardDictZh['nav.cost'], '成本调度')
assert.equal(guardDictEn['nav.cost'], 'Cost routing')
assert.ok(guardDictZh['cost.tier1'].includes('轻量') && guardDictZh['cost.tier2'].includes('标准') && guardDictZh['cost.tier3'].includes('高能力'))
assert.ok(guardDictEn['cost.tier1'].includes('Light') && guardDictEn['cost.tier2'].includes('Standard') && guardDictEn['cost.tier3'].includes('High capability'))
for (const phrase of ['有效成本单位 / 每百万 token', '不读取真实账单', '模型别名']) assert.equal(guardDictZh['cost.intro'].includes(phrase), true, 'zh cost intro missing ' + phrase)
for (const phrase of ['effective cost units per million tokens', 'does not read actual billing', 'model alias']) assert.equal(guardDictEn['cost.intro'].includes(phrase), true, 'en cost intro missing ' + phrase)
for (const phrase of ['execute', 'executor', 'helper', 'lead/review', 'critic', '不会跨别名挑选']) assert.equal(guardDictZh['cost.roleScope'].includes(phrase), true, 'zh cost scope missing ' + phrase)
for (const phrase of ['executor tier', 'helper tier', 'lead/review', 'critic', 'never chosen across aliases']) assert.equal(guardDictEn['cost.roleScope'].includes(phrase), true, 'en cost scope missing ' + phrase)
for (const phrase of ['主模型', '备选', '有效单价', '最低档位', '峰时窗口', '跳过日期', '峰时倍率', '最低有效成本']) assert.equal(guardDictZh['cost.costExplanation'].includes(phrase), true, 'zh cost explanation missing ' + phrase)
for (const phrase of ['primary', 'backups', 'configured price', 'role minimum', 'peak window', 'skip date', 'peak multiplier', 'lowest effective cost']) assert.equal(guardDictEn['cost.costExplanation'].includes(phrase), true, 'en cost explanation missing ' + phrase)
for (const phrase of ['新 agent 创建', '手工选择模型或配额守卫回退后不会抢回', '模型草稿', '校验并保存或应用', '关闭时保留配置但不调度']) assert.equal(guardDictZh['cost.runtimeNote'].includes(phrase), true, 'zh cost runtime note missing ' + phrase)
for (const phrase of ['new agent is created', 'quota guard fallbacks are not taken back', 'model draft', 'require validation and save or apply', 'turning it off keeps the configuration']) assert.equal(guardDictEn['cost.runtimeNote'].includes(phrase), true, 'en cost runtime note missing ' + phrase)
for (const phrase of ['成本调度当前关闭', '保留配置', '不参与调度']) assert.equal(guardDictZh['cost.emptyBody'].includes(phrase), true, 'zh cost empty body missing ' + phrase)
for (const phrase of ['Cost routing is off', 'settings are kept', 'nothing is scheduled']) assert.equal(guardDictEn['cost.emptyBody'].includes(phrase), true, 'en cost empty body missing ' + phrase)
for (const phrase of ['便宜的时段', '执行模型']) assert.equal(guardDictZh['cost.valueTitle'].includes(phrase), true, 'zh cost value title missing ' + phrase)
for (const phrase of ['cheaper capacity', 'right executor']) assert.equal(guardDictEn['cost.valueTitle'].includes(phrase), true, 'en cost value title missing ' + phrase)
for (const phrase of ['有效成本', '绑定别名', '不读取真实账单']) assert.equal(guardDictZh['cost.valueBody'].includes(phrase), true, 'zh cost value body missing ' + phrase)
for (const phrase of ['effective cost', 'bound alias', 'does not read actual billing']) assert.equal(guardDictEn['cost.valueBody'].includes(phrase), true, 'en cost value body missing ' + phrase)
for (const keyName of ['cost.emptyStep1', 'cost.emptyStep2', 'cost.emptyStep3']) { assert.ok(guardDictZh[keyName].length > 10 && guardDictEn[keyName].length > 10, 'cost quick step should be concise but useful: ' + keyName) }
assert.ok(guardDictZh['cost.emptyStep1'].includes('模型别名') && guardDictZh['cost.emptyStep2'].includes('峰时') && guardDictZh['cost.emptyStep3'].includes('新会话'))
assert.ok(guardDictEn['cost.emptyStep1'].includes('Model aliases') && guardDictEn['cost.emptyStep2'].includes('peak') && guardDictEn['cost.emptyStep3'].includes('new sessions'))
assert.ok(guardDictZh['cost.editCandidates'].includes('{alias}') && guardDictZh['cost.editCandidates'].includes('候选'))
assert.ok(guardDictEn['cost.editCandidates'].includes('{alias}') && guardDictEn['cost.editCandidates'].includes('candidates'))
for (const phrase of ['模型与账号 → 模型别名', '候选模型', '档位', '有效单价', '峰时计价', '本页只配置分时规则']) assert.equal(guardDictZh['cost.candidatesMoved'].includes(phrase), true, 'zh cost moved hint missing ' + phrase)
for (const phrase of ['Models & accounts → Model aliases', 'Candidate models', 'tiers', 'effective prices', 'This page only configures scheduling']) assert.equal(guardDictEn['cost.candidatesMoved'].includes(phrase), true, 'en cost moved hint missing ' + phrase)
for (const phrase of ['绑定', '最低有效价', '候选顺序']) assert.equal(guardDictZh['cost.previewNote'].includes(phrase), true, 'zh preview note missing ' + phrase)
for (const phrase of ['bound', 'lowest effective cost', 'candidate order']) assert.equal(guardDictEn['cost.previewNote'].includes(phrase), true, 'en preview note missing ' + phrase)
for (const phrase of ['不会自动计时', '不是真实货币', '不代表真实账单']) assert.equal(guardDictZh['cost.previewDisclaimer'].includes(phrase), true, 'zh cost preview disclaimer missing ' + phrase)
for (const phrase of ['does not tick automatically', 'not real currency', 'actual billing']) assert.equal(guardDictEn['cost.previewDisclaimer'].includes(phrase), true, 'en cost preview disclaimer missing ' + phrase)
for (const [name, holder] of [['{date}', 'cost.previewNow'], ['{weekday}', 'cost.previewNow'], ['{time}', 'cost.previewNow'], ['{timezone}', 'cost.previewNow'], ['{multiplier}', 'cost.previewPeakActive'], ['{alias}', 'cost.previewChoice'], ['{cost}', 'cost.previewEffective'], ['{tier}', 'cost.previewDetail'], ['{basePrice}', 'cost.previewDetail'], ['{multiplier}', 'cost.previewDetail'], ['{index}', 'cost.previewCandidate'], ['{aliases}', 'cost.previewBoundAliases'], ['{tier}', 'cost.previewRoleTier']]) {
  assert.ok(guardDictZh[holder].includes(name), 'zh ' + holder + ' missing ' + name)
  assert.ok(guardDictEn[holder].includes(name), 'en ' + holder + ' missing ' + name)
}
assert.ok(guardDictZh['cost.invalidBeforeSubmit'].includes('成本调度'))
assert.ok(guardDictEn['cost.invalidBeforeSubmit'].includes('Cost routing'))
assert.ok(guardDictZh['import.error.invalidCostScheduler'].includes('{path}') && guardDictZh['import.error.invalidCostScheduler'].includes('模型别名'))
assert.ok(guardDictEn['import.error.invalidCostScheduler'].includes('{path}') && guardDictEn['import.error.invalidCostScheduler'].includes('model aliases'))
assert.equal(guardDictZh['cost.candidatesMoved'].includes('候选模型、档位、有效单价和峰时计价'), true)
pass('bilingual cost copy keeps only scheduling fields, points candidates to model aliases and explains role-bound previews without billing claims')
// 9. Bilingual beta.8 legacy coexistence warning and runtime observation copy
const beta8Keys = ['legacy.title', 'legacy.body', 'legacy.presetsLabel', 'legacy.more', 'diag.telemetry.title', 'diag.telemetry.inMemory', 'diag.telemetry.routerTitle', 'diag.telemetry.recentLimit', 'diag.telemetry.evaluated', 'diag.telemetry.changed', 'diag.telemetry.kept', 'diag.telemetry.unresolvedCount', 'diag.telemetry.unresolved', 'diag.telemetry.noRecent', 'diag.telemetry.metaRole', 'diag.telemetry.metaPreset', 'diag.telemetry.metaAlias', 'diag.telemetry.from', 'diag.telemetry.to', 'diag.telemetry.guardTitle', 'diag.telemetry.guardLimit', 'diag.telemetry.trackedChildren', 'diag.telemetry.pending', 'diag.telemetry.budgetDenied', 'diag.telemetry.concurrencyDenied', 'diag.telemetry.duplicateDenied', 'diag.telemetry.disclaimer']
for (const keyName of beta8Keys) {
  assert.ok(guardDictZh[keyName], 'missing zh beta.8 key ' + keyName)
  assert.ok(guardDictEn[keyName], 'missing en beta.8 key ' + keyName)
}
for (const phrase of ['检测到旧协作插件仍在启用']) assert.ok(guardDictZh['legacy.title'].includes(phrase))
for (const phrase of ['Older collaboration plugin', 'still enabled']) assert.ok(guardDictEn['legacy.title'].includes(phrase))
for (const phrase of ['旧版协作预设仍在运行', '两套窗口或配额守卫', 'dsh-ai-collab', 'DSH 插件页', '不会自动停用或改动旧配置']) assert.equal(guardDictZh['legacy.body'].includes(phrase), true, 'zh legacy body missing ' + phrase)
for (const phrase of ['Legacy collaboration presets are still active', 'two sets of windows or quota guards', 'dsh-ai-collab', 'DSH plugins page', 'does not disable it or change legacy configuration']) assert.equal(guardDictEn['legacy.body'].includes(phrase), true, 'en legacy body missing ' + phrase)
assert.equal(guardDictZh['legacy.body'].includes('重启') || guardDictEn['legacy.body'].toLowerCase().includes('restart'), false, 'legacy warning must never ask for a restart')
assert.ok(guardDictZh['legacy.more'].includes('{count}') && guardDictEn['legacy.more'].includes('{count}'))
assert.equal(guardDictZh['diag.telemetry.title'], '运行观察')
assert.equal(guardDictEn['diag.telemetry.title'], 'Runtime observations')
for (const phrase of ['该 worker 未能识别 executor/helper', '共享主路由', '未由成本调度接管']) assert.equal(guardDictZh['diag.telemetry.unresolved'].includes(phrase), true, 'zh unresolved copy missing ' + phrase)
for (const phrase of ['This worker could not be identified as an executor or helper', 'shares the primary route', 'did not take it over']) assert.equal(guardDictEn['diag.telemetry.unresolved'].includes(phrase), true, 'en unresolved copy missing ' + phrase)
for (const phrase of ['仅内存统计', '重载或重新应用后清零', '不是账单', '不读取真实花费']) assert.equal(guardDictZh['diag.telemetry.disclaimer'].includes(phrase), true, 'zh telemetry disclaimer missing ' + phrase)
for (const phrase of ['In-memory statistics only', 'cleared on reload or re-apply', 'not a bill', 'do not read actual spending']) assert.equal(guardDictEn['diag.telemetry.disclaimer'].includes(phrase), true, 'en telemetry disclaimer missing ' + phrase)
for (const [name, holder] of [['{count}', 'diag.telemetry.recentLimit'], ['{role}', 'diag.telemetry.metaRole'], ['{preset}', 'diag.telemetry.metaPreset'], ['{alias}', 'diag.telemetry.metaAlias'], ['{steps}', 'diag.telemetry.guardLimit']]) {
  assert.ok(guardDictZh[holder].includes(name), 'zh ' + holder + ' missing ' + name)
  assert.ok(guardDictEn[holder].includes(name), 'en ' + holder + ' missing ' + name)
}
assert.ok(guardDictZh['diag.telemetry.evaluated'].includes('已评估') && guardDictZh['diag.telemetry.changed'].includes('已切换') && guardDictZh['diag.telemetry.kept'].includes('保持原路由') && guardDictZh['diag.telemetry.unresolvedCount'].includes('未决'))
assert.ok(guardDictEn['diag.telemetry.evaluated'].includes('Evaluated') && guardDictEn['diag.telemetry.changed'].includes('Changed') && guardDictEn['diag.telemetry.kept'].includes('Kept') && guardDictEn['diag.telemetry.unresolvedCount'].includes('Unresolved'))
pass('bilingual beta.8 copy covers legacy coexistence warning, unresolved worker explanation, read-only in-memory telemetry disclaimer and placeholder fields')
// 10. Per-root token budget and usage diagnostics helpers (new and legacy snapshots, privacy, unmanaged, empty)
const zeroRoleTokens = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, unattributedTokens: 0, totalTokens: 0, requests: 0 }
const tokenUsageFixture = {
  inputTokens: 90, outputTokens: 35, cacheReadTokens: 20, cacheWriteTokens: 10, unattributedTokens: 5, totalTokens: 160, requests: 3,
  byRole: {
    main: { inputTokens: 60, outputTokens: 20, cacheReadTokens: 16, cacheWriteTokens: 8, unattributedTokens: 5, totalTokens: 109, requests: 2 },
    worker: { inputTokens: 30, outputTokens: 15, cacheReadTokens: 4, cacheWriteTokens: 2, unattributedTokens: 0, totalTokens: 51, requests: 1 },
    critic: { ...zeroRoleTokens },
  },
  missing: { usage: 1, cacheRead: 2, cacheWrite: 1, invalid: 1 },
  incomplete: false, trimmed: true, firstAt: '2026-12-17T01:00:00.000Z', lastAt: '2026-12-17T02:00:00.000Z',
  accountsDetail: [{ email: 'user@example.com' }], raw: 'raw secret prompt', extra: 'drop',
}
const tokenLedgerRaw = {
  scope: 'managed', managed: false, role: 'main',
  settings: { maxTokens: 1000, extra: 'drop' }, revision: 'budget-rev-1', canSave: true, storageAvailable: true, storage: 'profile',
  issue: '提示：账号 user@example.com 不可用；sk-abcdefghijklmnop', usage: tokenUsageFixture,
  budget: { maxTokens: 999999, used: 0, remaining: 0, exhausted: false, blocking: false },
  retention: { maxRoots: 50, maxSessionsPerRoot: 8, extra: 9 },
  cost: { usd: 123.45 }, costNote: 'raw cost user@example.com sk-abcdefghijklmnop',
  accounts: [{ email: 'user@example.com' }], apiKey: 'sk-abcdefghijklmnop', fileText: 'raw secret file text', extra: 'drop',
}
const safeTokenView = usageLedgerView(tokenLedgerRaw)
assert.deepEqual(Object.keys(safeTokenView).sort(), ['budget', 'canSave', 'cost', 'costNote', 'issue', 'managed', 'retention', 'revision', 'role', 'scope', 'settings', 'storage', 'storageAvailable', 'usage'], 'usage ledger view must be allow-listed')
assert.deepEqual(Object.keys(safeTokenView.usage).sort(), ['byRole', 'cacheReadTokens', 'cacheWriteTokens', 'firstAt', 'incomplete', 'inputTokens', 'lastAt', 'missing', 'outputTokens', 'requests', 'totalTokens', 'trimmed', 'unattributedTokens'], 'usage projection must be allow-listed')
assert.equal(safeTokenView.scope, 'managed')
assert.equal(safeTokenView.managed, true)
assert.equal(safeTokenView.role, 'main')
assert.deepEqual(safeTokenView.settings, { maxTokens: 1000 })
assert.equal(safeTokenView.revision, 'budget-rev-1')
assert.equal(safeTokenView.canSave, true)
assert.equal(safeTokenView.storageAvailable, true)
assert.equal(safeTokenView.storage, 'profile')
assert.deepEqual(safeTokenView.usage.missing, { usage: 1, cacheRead: 2, cacheWrite: 1, invalid: 1 })
assert.equal(safeTokenView.usage.incomplete, true, 'incomplete is derived from sanitized missing counters, not trusted raw incomplete=false')
assert.equal(safeTokenView.usage.trimmed, true)
assert.equal(safeTokenView.usage.totalTokens, 160)
assert.equal(safeTokenView.usage.unattributedTokens, 5)
assert.equal(safeTokenView.usage.requests, 3)
assert.equal(safeTokenView.usage.inputTokens + safeTokenView.usage.outputTokens + safeTokenView.usage.cacheReadTokens + safeTokenView.usage.cacheWriteTokens + safeTokenView.usage.unattributedTokens, safeTokenView.usage.totalTokens)
assert.deepEqual(safeTokenView.usage.byRole.main, { inputTokens: 60, outputTokens: 20, cacheReadTokens: 16, cacheWriteTokens: 8, unattributedTokens: 5, totalTokens: 109, requests: 2 })
assert.deepEqual(safeTokenView.usage.byRole.worker, { inputTokens: 30, outputTokens: 15, cacheReadTokens: 4, cacheWriteTokens: 2, unattributedTokens: 0, totalTokens: 51, requests: 1 })
assert.deepEqual(safeTokenView.usage.byRole.critic, zeroRoleTokens)
assert.deepEqual(safeTokenView.budget, { maxTokens: 1000, enabled: true, used: 160, remaining: 840, exhausted: false, blocking: false }, 'budget is derived from sanitized settings and usage, not raw budget fields')
assert.deepEqual(safeTokenView.retention, { maxRoots: 50, maxSessionsPerRoot: 8 })
assert.equal(safeTokenView.cost, null, 'cost is always null even if an untrusted snapshot supplies a cost object')
assert.equal(safeTokenView.issue.includes('@'), false, 'issue email must be redacted')
assert.equal(safeTokenView.issue.includes('sk-'), false, 'issue token-like secret must be redacted')
assert.equal(safeTokenView.costNote.includes('@') || safeTokenView.costNote.includes('sk-'), false, 'costNote must be redacted')
const safeTokenText = JSON.stringify(safeTokenView)
for (const leaked of ['user@example.com', 'sk-abcdefghijklmnop', 'accountsDetail', 'apiKey', 'fileText', 'raw secret', 'extraSetting', '123.45']) {
  assert.equal(safeTokenText.includes(leaked), false, 'usage ledger projection leaked ' + leaked)
}
assert.equal(Object.prototype.hasOwnProperty.call(safeTokenView, 'managed'), true)
assert.equal(JSON.stringify(safeTokenView).includes('"raw":'), false)
assert.equal(usageLedgerView(undefined), null, 'old backend without usageLedger is null, not fabricated zeros')
assert.equal(usageLedgerView(null), null)
assert.equal(usageLedgerView([]), null)
const tokenUnmanagedView = usageLedgerView({ ...tokenLedgerRaw, scope: 'unmanaged', role: 'main' })
assert.equal(tokenUnmanagedView.scope, 'unmanaged')
assert.equal(tokenUnmanagedView.managed, false)
assert.equal(tokenUnmanagedView.role, null)
assert.equal(tokenUnmanagedView.usage.totalTokens, 0, 'unmanaged snapshots never expose usage numbers')
assert.equal(tokenUnmanagedView.usage.requests, 0)
assert.deepEqual(tokenUnmanagedView.usage.byRole, { main: zeroRoleTokens, worker: zeroRoleTokens, critic: zeroRoleTokens })
assert.equal(tokenUnmanagedView.usage.incomplete, false)
assert.equal(tokenUnmanagedView.budget.used, 0)
assert.equal(tokenUnmanagedView.settings.maxTokens, 1000, 'global budget settings remain readable on an unmanaged session')
assert.equal(tokenUnmanagedView.cost, null)
const tokenNoneView = usageLedgerView({ ...tokenLedgerRaw, scope: 'none' })
assert.equal(tokenNoneView.scope, 'none')
assert.equal(tokenNoneView.managed, false)
assert.equal(tokenNoneView.role, null)
assert.equal(tokenNoneView.usage.totalTokens, 0, 'no-session snapshots never expose usage numbers')
assert.equal(tokenNoneView.usage.requests, 0)
const tokenUnknownScope = usageLedgerView({ ...tokenLedgerRaw, scope: 'something-else' })
assert.equal(tokenUnknownScope.scope, 'unmanaged', 'unknown scope is conservatively treated as unmanaged')
assert.equal(tokenUnknownScope.usage.totalTokens, 0)
const tokenEmptyView = usageLedgerView({ scope: 'managed', role: 'worker', settings: { maxTokens: 0 }, revision: 'budget-rev-0', canSave: true, storageAvailable: true, storage: 'profile', usage: {}, retention: {} })
assert.deepEqual(tokenEmptyView.settings, { maxTokens: 0 })
assert.equal(tokenEmptyView.role, 'worker')
assert.equal(tokenEmptyView.usage.totalTokens, 0)
assert.equal(tokenEmptyView.usage.unattributedTokens, 0)
assert.equal(tokenEmptyView.usage.requests, 0)
assert.equal(tokenEmptyView.usage.incomplete, false)
assert.equal(tokenEmptyView.usage.trimmed, false)
assert.deepEqual(tokenEmptyView.usage.missing, { usage: 0, cacheRead: 0, cacheWrite: 0, invalid: 0 })
assert.deepEqual(tokenEmptyView.usage.byRole, { main: zeroRoleTokens, worker: zeroRoleTokens, critic: zeroRoleTokens })
assert.equal(tokenEmptyView.usage.firstAt, null)
assert.equal(tokenEmptyView.usage.lastAt, null)
assert.deepEqual(tokenEmptyView.budget, { maxTokens: 0, enabled: false, used: 0, remaining: null, exhausted: false, blocking: false })
assert.deepEqual(tokenEmptyView.retention, { ...USAGE_RETENTION_DEFAULTS })
assert.equal(USAGE_RETENTION_DEFAULTS.maxRoots, 100)
assert.equal(USAGE_RETENTION_DEFAULTS.maxSessionsPerRoot, 32)
const tokenBadCounts = usageLedgerView({ scope: 'managed', role: 'bogus', settings: { maxTokens: -5 }, revision: 'r', canSave: true, usage: { inputTokens: -1, outputTokens: 1.5, cacheReadTokens: '2', cacheWriteTokens: NaN, unattributedTokens: Infinity, totalTokens: -9, requests: -1, missing: { usage: -1, cacheRead: 1.2, cacheWrite: '3', invalid: null }, byRole: { main: { inputTokens: -4, totalTokens: 'x' }, worker: null } }, retention: { maxRoots: 0, maxSessionsPerRoot: -1 } })
assert.equal(tokenBadCounts.role, null)
assert.equal(tokenBadCounts.settings.maxTokens, 0)
assert.equal(tokenBadCounts.usage.totalTokens, 0)
assert.equal(tokenBadCounts.usage.outputTokens, 0)
assert.equal(tokenBadCounts.usage.requests, 0)
assert.deepEqual(tokenBadCounts.usage.missing, { usage: 0, cacheRead: 0, cacheWrite: 0, invalid: 0 })
assert.equal(tokenBadCounts.usage.incomplete, false)
assert.deepEqual(tokenBadCounts.usage.byRole.main, zeroRoleTokens)
assert.deepEqual(tokenBadCounts.usage.byRole.worker, zeroRoleTokens)
assert.deepEqual(tokenBadCounts.retention, { ...USAGE_RETENTION_DEFAULTS })
// Budget form validation, exact payloads, conflict reconciliation and merge isolation.
assert.deepEqual(tokenBudgetFormFromView(safeTokenView), { maxTokens: '1000' })
assert.deepEqual(tokenBudgetFormFromView(tokenEmptyView), { maxTokens: '0' })
assert.equal(tokenBudgetFormFromView(null), null)
for (const [input, expected] of [['0', 0], ['1', 1], ['1000', 1000], [' 42 ', 42], [0, 0], [42, 42], ['9007199254740991', 9007199254740991], ['0007', 7], ['0'.repeat(20) + '5', 5]]) {
  const checked = validateTokenBudgetForm({ maxTokens: input })
  assert.equal(checked.ok, true, 'valid token budget ' + JSON.stringify(input))
  assert.deepEqual(checked.settings, { maxTokens: expected })
  assert.deepEqual(checked.errors, {})
}
for (const [input, code] of [['', 'required'], ['   ', 'required'], [null, 'required'], [undefined, 'required'], ['-1', 'integer'], ['1.5', 'integer'], ['1e3', 'integer'], ['+5', 'integer'], ['5,000', 'integer'], ['0x10', 'integer'], ['abc', 'integer'], ['5 tokens', 'integer'], ['9007199254740992', 'range'], ['99999999999999999999', 'range'], [-1, 'integer'], [1.5, 'integer'], [Infinity, 'integer']]) {
  const checked = validateTokenBudgetForm({ maxTokens: input })
  assert.equal(checked.ok, false, 'invalid token budget ' + JSON.stringify(input))
  assert.equal(checked.settings, null)
  assert.equal(checked.errors.maxTokens, code)
}
assert.equal(validateTokenBudgetForm(null).ok, false)
assert.equal(validateTokenBudgetForm(null).errors.form, 'invalid')
const tokenForm = { maxTokens: '2500', extra: 'drop' }
assert.deepEqual(budgetSavePayload(tokenForm, { revision: 'budget-rev-1', session: 'session-main' }), { action: 'budgetSave', settings: { maxTokens: 2500 }, revision: 'budget-rev-1', session: 'session-main' })
assert.deepEqual(Object.keys(budgetSavePayload(tokenForm, { revision: 'budget-rev-1', session: 'session-main' })).sort(), ['action', 'revision', 'session', 'settings'])
assert.deepEqual(Object.keys(budgetSavePayload(tokenForm, { revision: 'budget-rev-1', session: 'session-main' }).settings), ['maxTokens'], 'budgetSave settings carry only maxTokens')
assert.deepEqual(budgetSavePayload(tokenForm, { revision: 'budget-rev-1' }), { action: 'budgetSave', settings: { maxTokens: 2500 }, revision: 'budget-rev-1' })
assert.equal('session' in budgetSavePayload(tokenForm, { revision: 'budget-rev-1', session: '' }), false, 'empty session is omitted')
assert.equal('session' in budgetSavePayload(tokenForm, { revision: 'budget-rev-1', session: 7 }), false, 'non-string session is omitted')
assert.equal(budgetSavePayload(tokenForm, { revision: '', session: 's' }), null)
assert.equal(budgetSavePayload(tokenForm, { revision: 7, session: 's' }), null)
assert.equal(budgetSavePayload(tokenForm, null), null)
assert.equal(budgetSavePayload({ maxTokens: '1.5' }, { revision: 'r' }), null)
assert.equal(budgetSavePayload({ maxTokens: '1', extra: true }, { revision: 'r' }).settings.extra, undefined)
const budgetInitial = reconcileTokenBudgetForm({ snapshot: safeTokenView })
assert.deepEqual(budgetInitial, { form: { maxTokens: '1000' }, baseRevision: 'budget-rev-1', dirty: false, conflict: false })
const budgetEdit = { maxTokens: '2500' }
const budgetSameRev = reconcileTokenBudgetForm({ localForm: budgetEdit, baseRevision: 'budget-rev-1', snapshot: safeTokenView })
assert.deepEqual(budgetSameRev, { form: budgetEdit, baseRevision: 'budget-rev-1', dirty: true, conflict: false })
const budgetExternalView = { ...tokenLedgerRaw, revision: 'budget-rev-2', settings: { maxTokens: 3000, extra: 'drop' } }
const budgetConflict = reconcileTokenBudgetForm({ localForm: budgetEdit, baseRevision: 'budget-rev-1', snapshot: budgetExternalView })
assert.equal(budgetConflict.dirty, true)
assert.equal(budgetConflict.conflict, true, 'an external budget update while editing is a conflict')
assert.deepEqual(budgetConflict.form, budgetEdit, 'conflict preserves local budget edits')
assert.equal(budgetConflict.baseRevision, 'budget-rev-1', 'conflict keeps the base revision of local edits')
assert.equal(budgetSavePayload(budgetConflict.form, { revision: budgetConflict.baseRevision, session: 's' }).revision, 'budget-rev-1')
const budgetMatched = reconcileTokenBudgetForm({ localForm: { maxTokens: '3000' }, baseRevision: 'budget-rev-1', snapshot: budgetExternalView })
assert.deepEqual(budgetMatched, { form: { maxTokens: '3000' }, baseRevision: 'budget-rev-2', dirty: false, conflict: false }, 'matching incoming budget rebases cleanly')
assert.deepEqual(reconcileTokenBudgetForm({ localForm: budgetEdit, baseRevision: 'budget-rev-1', snapshot: budgetExternalView, discard: true }), { form: { maxTokens: '3000' }, baseRevision: 'budget-rev-2', dirty: false, conflict: false })
assert.deepEqual(reconcileTokenBudgetForm({ snapshot: null }), { form: null, baseRevision: null, dirty: false, conflict: false })
assert.equal(reconcileTokenBudgetForm({ localForm: budgetEdit, baseRevision: null, snapshot: safeTokenView }).conflict, false)
assert.equal(reconcileTokenBudgetForm({ localForm: budgetEdit, baseRevision: 'budget-rev-1', snapshot: usageLedgerView({ ...tokenLedgerRaw, scope: 'unmanaged' }) }).conflict, false, 'scope-only changes with the same budget revision do not create a form conflict')
const tokenMergeBase = { config: sample, revision: 'config-rev-9', canSave: true, canUndo: true, providers: [], diagnostic: null, runtime: {}, storage: 'profile', quotaGuard: guardView, usageLedger: tokenLedgerRaw }
const configBeforeMerge = tokenMergeBase.config
const guardBeforeMerge = tokenMergeBase.quotaGuard
const tokenMerged = mergeUsageLedgerSnapshot(tokenMergeBase, budgetExternalView)
assert.notEqual(tokenMerged, tokenMergeBase)
assert.equal(tokenMerged.config, configBeforeMerge, 'budget merge preserves model config identity')
assert.equal(tokenMerged.quotaGuard, guardBeforeMerge, 'budget merge preserves guard snapshot identity')
assert.equal(tokenMerged.revision, 'config-rev-9', 'budget merge never changes config revision')
assert.equal(tokenMerged.usageLedger.revision, 'budget-rev-2')
assert.equal(tokenMerged.usageLedger.settings.maxTokens, 3000)
assert.equal(tokenMergeBase.usageLedger.revision, 'budget-rev-1', 'merge does not mutate input read data')
assert.equal(JSON.stringify(tokenMerged.usageLedger).includes('user@example.com'), false)
assert.equal(mergeUsageLedgerSnapshot(tokenMergeBase, null), tokenMergeBase)
assert.equal(mergeUsageLedgerSnapshot(null, tokenLedgerRaw), null)
assert.equal(Object.prototype.hasOwnProperty.call(mergeGuardSnapshot(tokenMergeBase, guardUpdatedRaw), 'usageLedger'), true, 'guard merge keeps usageLedger intact')
assert.equal(mergeGuardSnapshot(tokenMergeBase, guardUpdatedRaw).usageLedger, tokenLedgerRaw, 'guard merge must not alter the usage ledger')
pass('token ledger projection drops raw ids/secrets/costs, treats unmanaged/none as no-usage and old snapshots as unavailable; budget form validation, strict payloads, conflicts and merge isolation hold')

// 11. Interactive component harness: execute the real built bundle with stateful hooks and synthetic events (no DOM dependency).
function createInteractivePanel({ responder, sessionId = 'session-main', locale = 'zh' } = {}) {
  let loaded = null
  const listeners = new Map()
  const sandboxWindow = {
    __ModuleLoader__: { load(entry) { loaded = entry } },
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn) },
    removeEventListener(type, fn) { if (listeners.has(type)) listeners.get(type).delete(fn) },
  }
  const sandbox = { window: sandboxWindow, console, TextEncoder, TextDecoder, Blob, URL, setTimeout, clearTimeout, structuredClone, AbortController }
  sandbox.globalThis = sandbox
  vm.runInNewContext(client, sandbox, { filename: 'client.js' })
  assert.equal(loaded && loaded.id, 'dsh-model-relay')
  let activeInstance = null
  let needsRender = false
  let tree = null
  let mainPanel = null
  let localeRegistration = null
  let activeLocale = locale
  const instances = new Map()
  const calls = []
  const state = { sessionId }
  const Fragment = Symbol('InteractiveFragment')
  function createElement(type, props, ...children) {
    const next = { ...(props || {}) }
    if (children.length === 1) next.children = children[0]
    else if (children.length > 1) next.children = children
    return { type, props: next }
  }
  function useState(initial) {
    const inst = activeInstance
    const index = inst.hookIndex++
    if (!inst.hooks[index]) {
      const slot = { value: typeof initial === 'function' ? initial() : initial }
      slot.set = next => {
        const value = typeof next === 'function' ? next(slot.value) : next
        if (Object.is(value, slot.value)) return
        slot.value = value
        needsRender = true
      }
      inst.hooks[index] = slot
    }
    return [inst.hooks[index].value, inst.hooks[index].set]
  }
  function useRef(initial) {
    const inst = activeInstance
    const index = inst.hookIndex++
    if (!inst.hooks[index]) inst.hooks[index] = { current: initial }
    return inst.hooks[index]
  }
  function useEffect(fn, deps) {
    const inst = activeInstance
    const index = inst.hookIndex++
    inst.pendingEffects.push({ index, fn, deps })
  }
  const React = { Fragment, createElement, useState, useRef, useEffect }
  function renderNode(node, path, seen) {
    if (node === null || node === undefined || typeof node === 'boolean') return null
    if (typeof node === 'string' || typeof node === 'number') return String(node)
    if (Array.isArray(node)) {
      const out = []
      node.forEach((child, index) => { const rendered = renderNode(child, path + '/' + index, seen); if (rendered !== null) out.push(rendered) })
      return out
    }
    if (node.type === Fragment) return renderNode(node.props.children, path + '/fragment', seen)
    if (typeof node.type === 'function') {
      const name = node.type.name || 'Anonymous'
      const key = path + '/C:' + name
      let inst = instances.get(key)
      if (!inst || inst.type !== node.type) {
        inst = { type: node.type, hooks: [], hookIndex: 0, pendingEffects: [], effectSlots: new Map() }
        instances.set(key, inst)
      }
      seen.add(key)
      const previous = activeInstance
      activeInstance = inst
      inst.hookIndex = 0
      inst.pendingEffects = []
      let output
      try { output = node.type(node.props) } finally { activeInstance = previous }
      return renderNode(output, key + '/out', seen)
    }
    const props = { ...(node.props || {}) }
    const children = props.children
    delete props.children
    const renderedChildren = renderNode(children, path + '/' + String(node.type), seen)
    const flat = []
    const push = value => { if (value === null || value === undefined || typeof value === 'boolean') return; if (Array.isArray(value)) value.forEach(push); else flat.push(value) }
    push(renderedChildren)
    return { tag: String(node.type), props, children: flat }
  }
  function renderNow() {
    let rounds = 0
    do {
      needsRender = false
      const seen = new Set()
      tree = renderNode(rootElement, 'root', seen)
      for (const [key, inst] of [...instances]) {
        if (seen.has(key)) continue
        for (const slot of inst.effectSlots.values()) if (slot && typeof slot.cleanup === 'function') { try { slot.cleanup() } catch {} }
        instances.delete(key)
      }
      const jobs = []
      for (const key of seen) {
        const inst = instances.get(key)
        if (!inst) continue
        const nextSlots = new Map()
        for (const effect of inst.pendingEffects) {
          const previous = inst.effectSlots.get(effect.index)
          const same = previous && effect.deps && previous.deps && effect.deps.length === previous.deps.length && effect.deps.every((dep, index) => Object.is(dep, previous.deps[index]))
          if (same) { nextSlots.set(effect.index, previous); continue }
          if (previous && typeof previous.cleanup === 'function') { try { previous.cleanup() } catch {} }
          const slot = { deps: effect.deps, cleanup: null }
          nextSlots.set(effect.index, slot)
          jobs.push(() => { const cleanup = effect.fn(); if (typeof cleanup === 'function') slot.cleanup = cleanup })
        }
        inst.effectSlots = nextSlots
      }
      for (const job of jobs) job()
      if (++rounds > 80) throw new Error('interactive harness render did not settle')
    } while (needsRender)
  }
  async function flush() {
    for (let round = 0; round < 30; round += 1) {
      if (needsRender) renderNow()
      await Promise.resolve()
      await new Promise(resolve => setImmediate(resolve))
      if (needsRender) { renderNow(); continue }
      await Promise.resolve()
      if (!needsRender) break
    }
    if (needsRender) renderNow()
  }
  const collector = { nodes: [] }
  function collect(node = tree, tag = null) {
    const out = []
    const walk = value => {
      if (value === null || value === undefined || typeof value !== 'object') return
      if (Array.isArray(value)) { value.forEach(walk); return }
      if (value.tag) {
        if (!tag || value.tag === tag) out.push(value)
        value.children.forEach(walk)
      }
    }
    walk(node)
    return out
  }
  function textOf(node = tree) {
    if (node === null || node === undefined) return ''
    if (typeof node === 'string') return node
    if (Array.isArray(node)) return node.map(textOf).join(' ')
    if (typeof node === 'object' && (node.tag === 'style' || node.tag === 'script')) return ''
    if (typeof node === 'object') return (node.children || []).map(textOf).join(' ')
    return ''
  }
  const norm = value => String(value).replace(/\s+/g, ' ').trim()
  function visibleText() { return norm(textOf()) }
  function buttonNode(label, index = 0) {
    const matches = collect(tree, 'button').filter(node => {
      const own = norm(textOf(node))
      return own === label || node.props['aria-label'] === label || own.includes(label)
    })
    const node = matches[index]
    if (!node) throw new Error('button not found: ' + label + '; available: ' + collect(tree, 'button').map(b => norm(textOf(b))).join(' | '))
    return node
  }
  function inputNode(label) {
    const node = collect(tree, 'input').find(item => item.props['aria-label'] === label)
    if (!node) throw new Error('input not found: ' + label + '; available aria labels: ' + collect(tree, 'input').map(i => i.props['aria-label']).join(' | '))
    return node
  }
  async function click(label, index = 0) {
    const node = buttonNode(label, index)
    assert.notEqual(node.props.disabled, true, 'button is disabled: ' + label)
    assert.equal(typeof node.props.onClick, 'function', 'button has no onClick: ' + label)
    await node.props.onClick({ preventDefault() {}, stopPropagation() {}, target: {} })
    await flush()
  }
  async function setInput(label, value) {
    const node = inputNode(label)
    assert.notEqual(node.props.disabled, true, 'input is disabled: ' + label)
    await node.props.onChange({ target: { value }, currentTarget: { value } })
    await flush()
  }
  async function toggle(label, checked) {
    const node = inputNode(label)
    assert.notEqual(node.props.disabled, true, 'checkbox is disabled: ' + label)
    await node.props.onChange({ target: { checked }, currentTarget: { checked } })
    await flush()
  }
  function inputValue(label) { return inputNode(label).props.value }
  function buttonDisabled(label) { const matches = collect(tree, 'button').filter(node => norm(textOf(node)) === label || node.props['aria-label'] === label || norm(textOf(node)).includes(label)); if (!matches[0]) throw new Error('button not found: ' + label); return matches[0].props.disabled === true }
  function checkboxChecked(label) { return inputNode(label).props.checked === true }
  function hasText(part) { return visibleText().includes(norm(part)) }
  function matches(pattern) { return pattern.test(visibleText()) }
  const plugin = loaded.factory(name => { assert.equal(name, 'react'); return React })
  const effectDisposers = []
  const ctx = {
    get() { return undefined },
    effect(fn) { const dispose = fn(); effectDisposers.push(typeof dispose === 'function' ? dispose : () => {}); return dispose || (() => {}) },
    slots: {
      inject(_name, create) { return create() },
      register(options, component) { if (options && options.name === 'main') mainPanel = component; return () => {} },
      entries() { return [] },
    },
    locale: {
      register(ns, dict) { localeRegistration = { ns, dict }; return () => {} },
      bind() { return (keyName, params = {}) => { const raw = localeRegistration && localeRegistration.dict && localeRegistration.dict[activeLocale] && localeRegistration.dict[activeLocale][keyName]; if (raw === undefined) return keyName; return raw.replace(/\{(\w+)\}/g, (_, field) => params[field] === undefined ? '' : String(params[field])) } },
    },
    connection: { rpc: { call: async (url, endpoint, payload) => {
      calls.push(payload)
      assert.equal(endpoint, 'dsh-model-relay-v1')
      const value = await responder(payload, harness)
      if (value && value.rpcEnvelope === true) return value.envelope
      return { ok: true, value }
    } } },
    layout: { selectPanel() {} },
  }
  const harness = {
    calls,
    text: visibleText,
    hasText,
    matches,
    nodes(tag) { return collect(tree, tag) },
    buttons() { return collect(tree, 'button').map(node => norm(textOf(node))) },
    buttonNode,
    inputNode,
    inputValue,
    checkboxChecked,
    buttonDisabled,
    click,
    setInput,
    toggle,
    flush,
    get sessionId() { return state.sessionId },
    set sessionId(value) { state.sessionId = value },
    async setLocale(value) { activeLocale = value; needsRender = true; await flush() },
    dispose() {
      for (const inst of instances.values()) for (const slot of inst.effectSlots.values()) if (slot && typeof slot.cleanup === 'function') { try { slot.cleanup() } catch {} }
      instances.clear()
      for (let i = effectDisposers.length - 1; i >= 0; i -= 1) { try { effectDisposers[i]() } catch {} }
    },
  }
  const useSessions = selector => selector({ byId: state.sessionId ? { [state.sessionId]: { id: state.sessionId, retainedBy: { mainView: 1 } } } : {} })
  let rootElement = null
  plugin.apply(ctx)
  rootElement = createElement(mainPanel, { useSessions })
  renderNow()
  return harness
}
// 12. Interactive: legacy guard autoRestore + independent budget editor (managed session).
function makeInteractiveRead({ usageLedger, quotaGuard = null } = {}) {
  return {
    config: structuredClone(sample), revision: 'config-rev-1', canSave: true, canUndo: false, approved: true,
    providers: [], diagnostic: null, runtime: { presets: [], appliedActive: false, active: false, foreign: false, issue: '' }, storage: 'profile',
    quotaGuard: quotaGuard || guardRaw, usageLedger,
  }
}
const legacyGuardRaw = {
  settings: { enabled: true, reserve5hPercent: 5, reserve7dPercent: 5, quotasPath: '~/.config/magpie/quotas.json' },
  revision: 'guard-rev-legacy', canSave: true, guardedProviders: ['magpie-responses', 'magpie'], fallback: { ...GUARD_DEFAULTS.fallback }, status: 'ok', issue: '',
  pressure: { over: false, accounts: 2, best5hRemaining: 60, best7dRemaining: 50, reason: 'ok' }, lastSwitch: null,
}
const managedServer = { guardRev: 'guard-rev-legacy', autoRestore: false, pending: 0, lastRestore: null, maxTokens: 1000, budgetRev: 'budget-rev-1' }
const managedResponder = (payload, harness) => {
  if (payload.action === 'read') {
    assert.equal(payload.session, 'session-main', 'the initial read and every view refresh must send the current session')
    const quotaGuard = { ...legacyGuardRaw, revision: managedServer.guardRev, settings: { ...legacyGuardRaw.settings, autoRestore: managedServer.autoRestore }, pendingRestores: managedServer.pending, lastRestore: managedServer.lastRestore }
    return makeInteractiveRead({ quotaGuard, usageLedger: { ...tokenLedgerRaw, revision: managedServer.budgetRev, settings: { maxTokens: managedServer.maxTokens } } })
  }
  if (payload.action === 'guardSave') {
    assert.deepEqual({ ...payload.settings }, { enabled: true, reserve5hPercent: 5, reserve7dPercent: 5, quotasPath: '~/.config/magpie/quotas.json', autoRestore: true })
    assert.equal(payload.revision, 'guard-rev-legacy')
    assert.equal('session' in payload, false)
    managedServer.guardRev = 'guard-rev-new'
    managedServer.autoRestore = payload.settings.autoRestore
    managedServer.pending = 1
    managedServer.lastRestore = { at: '2026-12-17T01:05:06.000Z', from: { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' }, to: { provider: 'magpie-responses', model: 'codex/gpt-5', reasoningEffort: 'high' }, reason: 'quota-recovered' }
    const quotaGuard = { ...legacyGuardRaw, revision: managedServer.guardRev, settings: { ...legacyGuardRaw.settings, ...payload.settings }, pendingRestores: managedServer.pending, lastRestore: managedServer.lastRestore }
    return { message: 'saved', warn: false, quotaGuard }
  }
  if (payload.action === 'budgetSave') {
    assert.deepEqual({ ...payload.settings }, { maxTokens: 2600 })
    assert.equal(payload.revision, 'budget-rev-1')
    assert.equal(payload.session, 'session-main')
    assert.equal(harness.sessionId, 'session-main')
    managedServer.maxTokens = payload.settings.maxTokens
    managedServer.budgetRev = 'budget-rev-2'
    return { message: 'saved', warn: false, usageLedger: { ...tokenLedgerRaw, revision: managedServer.budgetRev, settings: { maxTokens: managedServer.maxTokens } } }
  }
  throw new Error('unexpected interactive RPC action: ' + payload.action)
}
const ui = createInteractivePanel({ responder: managedResponder })
await ui.flush()
assert.equal(ui.calls.filter(call => call.action === 'read').length, 1, 'initial mount reads once')
assert.equal(ui.calls[0].session, 'session-main')
await ui.click('配额守卫')
assert.equal(ui.calls.filter(call => call.action === 'read').length, 1, 'switching tabs must not issue a stale read')
assert.equal(ui.checkboxChecked('配额恢复后自动切回原模型'), false, 'legacy snapshot without autoRestore renders unchecked')
assert.equal(ui.hasText('已关闭（默认）'), true)
assert.equal(ui.hasText('待恢复的降级会话 0'), true)
assert.equal(ui.hasText('尚未发生自动恢复'), true)
await ui.toggle('配额恢复后自动切回原模型', true)
assert.equal(ui.checkboxChecked('配额恢复后自动切回原模型'), true)
assert.equal(ui.hasText('守卫设置未保存'), true)
assert.equal(ui.buttonDisabled('保存守卫设置'), false)
await ui.click('保存守卫设置')
const guardSaveCalls = ui.calls.filter(call => call.action === 'guardSave')
assert.equal(guardSaveCalls.length, 1)
assert.equal(ui.checkboxChecked('配额恢复后自动切回原模型'), true, 'saved autoRestore stays checked')
assert.equal(ui.hasText('已开启'), true)
assert.equal(ui.hasText('待恢复的降级会话 1'), true)
assert.equal(ui.hasText('2026-12-17T01:05:06.000Z'), true)
assert.equal(ui.hasText('配额恢复（下一步前）'), true)
assert.equal(ui.hasText('守卫设置未保存'), false)
await ui.click('运行诊断')
assert.equal(ui.calls.filter(call => call.action === 'budgetSave').length, 0, 'opening the editor must not auto-save')
assert.equal(ui.calls.filter(call => call.action === 'read').length, 1, 'tab switching keeps the already loaded session snapshot')
assert.equal(ui.hasText('Token 预算'), true)
assert.equal(ui.hasText('同一上限分别用于每个受管根会话，主代理和子代理共用。保存不影响模型或配额守卫草稿。'), true)
assert.equal(ui.hasText('Token 预算已保存') && ui.calls.some(call => call.action === 'budgetSave'), false)
const budgetLabel = '每个受管根会话的 Token 上限（tokens）'
assert.equal(ui.inputValue(budgetLabel), '1000', 'budget form starts from the saved snapshot')
assert.equal(ui.hasText('160'), true, 'reported total is visible')
assert.equal(ui.hasText('未细分 tokens'), true)
assert.equal(ui.hasText('数据不完整'), true)
assert.equal(ui.hasText('会话条目已裁剪'), true)
assert.equal(ui.hasText('50 个根 / 每根 8 个会话'), true)
assert.equal(ui.hasText('120'), false)
assert.equal(ui.text().includes('budgetSave'), false, 'UI copy hides RPC names')
assert.equal(ui.text().includes('usageLedger'), false, 'UI copy hides snapshot field names')
assert.equal(ui.text().split('保存不影响模型或配额守卫草稿').length - 1, 1, 'shared per-root budget note appears once')
await ui.setInput(budgetLabel, '2500')
assert.equal(ui.inputValue(budgetLabel), '2500')
assert.equal(ui.hasText('预算未保存'), true)
assert.equal(ui.buttonDisabled('保存 Token 预算'), false)
assert.equal(ui.calls.filter(call => call.action === 'budgetSave').length, 0, 'editing the budget never auto-saves')
// Unsaved guard edits and budget edits are independent through tab switches and budget save.
await ui.click('配额守卫')
assert.equal(ui.calls.some(call => call.action === 'guardSave'), true)
assert.equal(ui.hasText('2026-12-17T01:05:06.000Z'), true, 'guard snapshot stays current after budget editing starts')
const guardReserveLabel = '5 小时窗口 · 剩余阈值 %'
await ui.setInput(guardReserveLabel, '9')
assert.equal(ui.inputValue(guardReserveLabel), '9')
assert.equal(ui.hasText('守卫设置未保存'), true, 'unsaved guard edits are created before saving the budget')
await ui.click('运行诊断')
assert.equal(ui.inputValue(budgetLabel), '2500', 'budget draft survives switching tabs')
assert.equal(ui.hasText('预算未保存'), true)
await ui.setInput(budgetLabel, '2600')
assert.equal(ui.inputValue(budgetLabel), '2600')
await ui.click('保存 Token 预算')
assert.equal(ui.calls.filter(call => call.action === 'budgetSave').length, 1, 'saving budget sends exactly one budgetSave')
assert.equal(ui.calls.filter(call => call.action === 'guardSave').length, 1, 'saving budget must not save or alter guard settings')
assert.equal(ui.inputValue(budgetLabel), '2600', 'saved budget becomes the clean form value')
assert.equal(ui.hasText('预算未保存'), false)
assert.equal(ui.hasText('Token 预算已保存'), true)
assert.equal(ui.hasText('2600'), true)
assert.equal(ui.hasText('2440'), true, 'remaining is derived from the updated budget snapshot')
assert.deepEqual(ui.calls.filter(call => call.action === 'read').map(call => call.session), ['session-main'])
assert.equal(ui.calls.some(call => call.action === 'save' || call.action === 'apply'), false, 'budget save never saves/applies model config')
await ui.click('配额守卫')
assert.equal(ui.inputValue(guardReserveLabel), '9', 'unsaved guard edits survive a budget save')
assert.equal(ui.hasText('守卫设置未保存'), true)
assert.equal(ui.calls.filter(call => call.action === 'guardSave').length, 1, 'budget save did not submit or discard guard changes')
ui.dispose()
pass('interactive managed page: legacy autoRestore defaults render unchecked, save sends explicit boolean, restored status renders; budget draft/save is independent of guard and model actions, read uses current session, and copy is user-facing')
// 13. Bilingual token budget copy is complete, concise and hides implementation names.
const tokenCopyKeys = ['heading', 'badgeIndependent', 'badgeReported', 'badgeNotBill', 'scope.managed', 'scope.unmanaged', 'scope.none', 'unavailableBackend', 'noneTitle', 'noneNote', 'nonManagedTitle', 'nonManagedNote', 'budgetTitle', 'formBadge', 'unsaved', 'savedState', 'saveHint', 'maxLabel', 'maxHint', 'maxPlaceholder', 'error.required', 'error.integer', 'error.range', 'error.invalid', 'saveDisabled.readOnly', 'saveDisabled.conflict', 'saveDisabled.invalid', 'saveDisabled.unchanged', 'conflictTitle', 'conflictBody', 'issueTitle', 'usageTitle', 'total', 'requests', 'input', 'output', 'cacheRead', 'cacheWrite', 'unattributed', 'role.main', 'role.worker', 'role.critic', 'roleTotal', 'rolesTitle', 'budgetStatusTitle', 'budgetOff', 'budgetActive', 'budgetExhaustedBadge', 'budgetBlockingBadge', 'budgetUsed', 'budgetMax', 'budgetRemaining', 'budgetRemainingUnlimited', 'budgetExhaustedNote', 'budgetActiveNote', 'offNote', 'usedNote', 'integrityTitle', 'integrityComplete', 'integrityIncomplete', 'integrityNoRecords', 'missing.usage', 'missing.cacheRead', 'missing.cacheWrite', 'missing.invalid', 'missingNote', 'noMissing', 'unattributedNote', 'trimmedBadge', 'trimmedNote', 'zeroNote', 'disclaimerTitle', 'disclaimerReported', 'disclaimerNonBill', 'disclaimerInFlight', 'disclaimerMissing', 'disclaimerRetention', 'retentionLabel', 'retentionValue']
for (const suffix of tokenCopyKeys) {
  assert.ok(guardDictZh['token.' + suffix], 'missing zh token copy ' + suffix)
  assert.ok(guardDictEn['token.' + suffix], 'missing en token copy ' + suffix)
}
assert.equal(guardDictZh['token.usedNote'], '同一上限分别用于每个受管根会话，主代理和子代理共用。保存不影响模型或配额守卫草稿。')
assert.equal(guardDictEn['token.usedNote'], 'The same limit applies separately to each managed root session, shared by the main agent and its subagents. Saving does not affect the model or quota guard drafts.')
assert.equal(guardDictZh['token.saveHint'], '这里只编辑 Token 上限；保存后立即生效，不影响模型配置草稿或配额守卫设置。')
assert.ok(guardDictEn['token.saveHint'].includes('does not affect the model draft or quota guard settings'))
assert.equal(guardDictZh['token.maxLabel'].includes('每根受管根会话'), false, 'awkward phrase must be gone')
assert.equal(guardDictZh['token.integrityNoRecords'], '无有效记录')
assert.equal(guardDictEn['token.integrityNoRecords'], 'No valid records')
for (const keyName of Object.keys(guardDictZh).filter(name => name.startsWith('token.') || /^guard\.(intro|afterFallback|edges|autoRestore|autoRestoreHint|lastRestore)/.test(name))) {
  for (const internal of ['budgetSave', 'usageLedger', 'totalTokens', 'TokenUsage', 'autoRestore']) {
    assert.equal(String(guardDictZh[keyName]).includes(internal), false, 'zh user copy must not expose ' + internal + ' in ' + keyName)
    assert.equal(String(guardDictEn[keyName]).includes(internal), false, 'en user copy must not expose ' + internal + ' in ' + keyName)
  }
}
for (const phrase of ['同一合格账号', '5 小时与 7 天', '保留阈值', '连续 2 次新鲜配额更新', '至少 60 秒', '下一次安全步骤前', '并非保证', '手动切换、策略变化、重载或重启会取消待恢复记录']) assert.equal(guardDictZh['guard.autoRestoreHint'].includes(phrase), true, 'zh concise hint missing ' + phrase)
pass('bilingual token/autoRestore copy is complete, concise, user-facing and hides internal RPC/snapshot names')

// 14. Interactive conflict, budget-only confirmations and session-matched reads.
const switchUiSession = { label: '每个受管根会话的 Token 上限（tokens）' }
const otherRootUsage = {
  ...tokenLedgerRaw.usage, inputTokens: 20, outputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, unattributedTokens: 0, totalTokens: 30, requests: 1,
  byRole: { main: { inputTokens: 20, outputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, unattributedTokens: 0, totalTokens: 30, requests: 1 }, worker: { ...zeroRoleTokens }, critic: { ...zeroRoleTokens } },
  missing: { usage: 0, cacheRead: 0, cacheWrite: 0, invalid: 0 }, incomplete: false, trimmed: false,
}
const switchResponder = payload => {
  if (payload.action === 'read') {
    if (payload.session === 'session-main') return makeInteractiveRead({ usageLedger: { ...tokenLedgerRaw, revision: 'budget-rev-1', settings: { maxTokens: 1000 } } })
    if (payload.session === 'session-other') return makeInteractiveRead({ usageLedger: { ...tokenLedgerRaw, revision: 'budget-rev-2', settings: { maxTokens: 500 }, usage: otherRootUsage } })
    throw new Error('unexpected session ' + payload.session)
  }
  throw new Error('unexpected conflict-test RPC action: ' + payload.action)
}
const switchUi = createInteractivePanel({ responder: switchResponder })
await switchUi.flush()
await switchUi.click('运行诊断')
await switchUi.setInput(switchUiSession.label, '2500')
assert.equal(switchUi.hasText('预算未保存'), true)
assert.equal(switchUi.buttonDisabled('保存 Token 预算'), false)
await switchUi.click('刷新')
assert.equal(switchUi.hasText('刷新并放弃未保存的 Token 预算修改？'), true, 'budget-only refresh must confirm and name only the budget draft')
assert.equal(switchUi.hasText('模型配置草稿与配额守卫草稿保持不变'), true)
assert.equal(switchUi.buttonDisabled('刷新并放弃'), false)
await switchUi.click('取消')
assert.equal(switchUi.hasText('刷新并放弃未保存的 Token 预算修改？'), false)
assert.equal(switchUi.inputValue(switchUiSession.label), '2500')
assert.equal(switchUi.hasText('预算未保存'), true)
assert.equal(switchUi.calls.filter(call => call.action === 'read').length, 1, 'cancelled refresh performs no read')
await switchUi.click('返回会话')
assert.equal(switchUi.hasText('离开并放弃未保存的 Token 预算修改？'), true, 'budget-only exit must confirm and name only the budget draft')
assert.equal(switchUi.hasText('尚未保存的 Token 预算会恢复为当前已保存的值'), true)
await switchUi.click('取消')
assert.equal(switchUi.hasText('离开并放弃未保存的 Token 预算修改？'), false)
assert.equal(switchUi.inputValue(switchUiSession.label), '2500')
switchUi.sessionId = 'session-other'
await switchUi.click('配额守卫')
await switchUi.flush()
assert.deepEqual(switchUi.calls.filter(call => call.action === 'read').map(call => call.session), ['session-main', 'session-other'], 'switching session must read with the newly selected session and never the old one')
await switchUi.click('运行诊断')
assert.equal(switchUi.hasText('Token 预算版本冲突'), true, 'stale budget draft against a newer incoming revision shows a conflict')
assert.equal(switchUi.hasText('保存已停用，不会覆盖外部更新'), true)
assert.equal(switchUi.inputValue(switchUiSession.label), '2500', 'conflicting local budget draft is preserved')
assert.equal(switchUi.hasText('预算未保存'), true)
assert.equal(switchUi.buttonDisabled('保存 Token 预算'), true, 'conflicting budget cannot be saved')
assert.equal(switchUi.buttonDisabled('载入最新预算'), false)
assert.equal(switchUi.calls.some(call => call.action === 'budgetSave'), false)
await switchUi.click('载入最新预算')
assert.equal(switchUi.inputValue(switchUiSession.label), '500', 'reloading adopts the newer saved budget')
assert.equal(switchUi.hasText('Token 预算版本冲突'), false)
assert.equal(switchUi.hasText('预算未保存'), false)
assert.equal(switchUi.buttonDisabled('保存 Token 预算'), true)
assert.equal(switchUi.hasText('30'), true, 'usage shown after the session switch comes from the new root snapshot')
switchUi.dispose()
pass('interactive conflict: budget-only refresh/exit confirmations cancel safely; changing session sends the new session on read, preserves the stale draft, flags conflict, disables save and reload adopts the new budget')

// 15. Interactive failures, read-only, old backend, unmanaged/none/empty and English runtime.
const budgetLabelZh = '每个受管根会话的 Token 上限（tokens）'
let failureSaveAttempts = 0
const failureUi = createInteractivePanel({ responder: payload => {
  if (payload.action === 'read') return makeInteractiveRead({ usageLedger: { ...tokenLedgerRaw, revision: 'fail-r', settings: { maxTokens: 1000 } } })
  if (payload.action === 'budgetSave') { failureSaveAttempts += 1; return { rpcEnvelope: true, envelope: { ok: false, error: { message: '模拟预算写入失败' } } } }
  throw new Error('unexpected failure-test RPC action: ' + payload.action)
} })
await failureUi.flush()
await failureUi.click('运行诊断')
await failureUi.setInput(budgetLabelZh, '500')
assert.equal(failureUi.buttonDisabled('保存 Token 预算'), false)
await failureUi.click('保存 Token 预算')
assert.equal(failureSaveAttempts, 1)
assert.equal(failureUi.hasText('模拟预算写入失败'), true, 'server failure is surfaced to the user')
assert.equal(failureUi.inputValue(budgetLabelZh), '500', 'failed save keeps the local draft')
assert.equal(failureUi.hasText('预算未保存'), true)
assert.equal(failureUi.hasText('Token 预算已保存'), false)
failureUi.dispose()

const readOnlyUi = createInteractivePanel({ responder: payload => {
  if (payload.action === 'read') return makeInteractiveRead({ usageLedger: { ...tokenLedgerRaw, revision: 'ro-r', canSave: false, storageAvailable: false, issue: '配置目录不可写', settings: { maxTokens: 1000 } } })
  throw new Error('unexpected read-only RPC action: ' + payload.action)
} })
await readOnlyUi.flush()
await readOnlyUi.click('运行诊断')
assert.equal(readOnlyUi.inputNode(budgetLabelZh).props.disabled, true, 'read-only ledger disables budget input')
assert.equal(readOnlyUi.buttonDisabled('保存 Token 预算'), true, 'read-only ledger disables budget save')
assert.equal(readOnlyUi.hasText('Token 账本当前只读'), true)
assert.equal(readOnlyUi.hasText('配置目录不可写'), true)
assert.equal(readOnlyUi.hasText('已报告合计 tokens'), true, 'usage remains visible when the budget cannot be saved')
readOnlyUi.dispose()

const oldBackendUi = createInteractivePanel({ responder: payload => {
  if (payload.action === 'read') return makeInteractiveRead({ usageLedger: undefined })
  throw new Error('unexpected old-backend RPC action: ' + payload.action)
} })
await oldBackendUi.flush()
await oldBackendUi.click('运行诊断')
assert.equal(oldBackendUi.hasText('当前后端未返回用量账本数据'), true, 'old backend shows an unavailable state instead of fabricated zeros')
assert.equal(oldBackendUi.nodes('input').some(node => node.props['aria-label'] === budgetLabelZh), false, 'old backend renders no editable budget')
assert.equal(oldBackendUi.buttons().includes('保存 Token 预算'), false)
assert.equal(oldBackendUi.hasText('已报告合计 tokens'), false)
assert.equal(oldBackendUi.hasText('Token 预算'), true)
oldBackendUi.dispose()

async function openDiagnosticsFor(usageLedger, locale = 'zh') {
  const h = createInteractivePanel({ responder: payload => { if (payload.action === 'read') return makeInteractiveRead({ usageLedger }); throw new Error('unexpected RPC action: ' + payload.action) }, locale })
  await h.flush()
  await h.click(locale === 'en' ? 'Diagnostics' : '运行诊断')
  return h
}
const emptyRoleUsage = {
  inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, unattributedTokens: 0, totalTokens: 0, requests: 0,
  byRole: { main: { ...zeroRoleTokens }, worker: { ...zeroRoleTokens }, critic: { ...zeroRoleTokens } },
  missing: { usage: 0, cacheRead: 0, cacheWrite: 0, invalid: 0 }, incomplete: false, trimmed: false, firstAt: null, lastAt: null,
}
const unmanagedUi = await openDiagnosticsFor({ ...tokenLedgerRaw, scope: 'unmanaged', revision: 'u-r', settings: { maxTokens: 1000 }, usage: { ...emptyRoleUsage, totalTokens: 987654321, inputTokens: 987654321, requests: 77 } })
assert.equal(unmanagedUi.hasText('当前会话不受插件管理，不显示其用量'), true)
assert.equal(unmanagedUi.hasText('非受管会话不会被计入，也不会显示为 0 用量'), true)
assert.equal(unmanagedUi.hasText('987654321'), false, 'unmanaged session must not display misleading usage')
assert.equal(unmanagedUi.hasText('当前受管根会话的已报告用量'), false)
assert.equal(unmanagedUi.hasText('已报告合计 tokens'), false)
assert.equal(unmanagedUi.inputValue(budgetLabelZh), '1000', 'budget can still be edited for managed roots from an unmanaged session')
unmanagedUi.dispose()

const noneUi = await openDiagnosticsFor({ ...tokenLedgerRaw, scope: 'none', revision: 'n-r', settings: { maxTokens: 0 } })
assert.equal(noneUi.hasText('未选择当前会话，不显示用量'), true)
assert.equal(noneUi.hasText('当前受管根会话的已报告用量'), false)
assert.equal(noneUi.hasText('当前根的已报告用量为 0'), false, 'no-session state must not show fabricated zero usage')
assert.equal(noneUi.inputValue(budgetLabelZh), '0')
noneUi.dispose()

const zeroUi = await openDiagnosticsFor({ ...tokenLedgerRaw, revision: 'zero-r', settings: { maxTokens: 0 }, usage: emptyRoleUsage })
assert.equal(zeroUi.hasText('无有效记录'), true, 'zero settlements with no missing data are not badged as complete')
assert.equal(zeroUi.hasText('已报告数据齐全'), false)
assert.equal(zeroUi.hasText('数据不完整'), false)
assert.equal(zeroUi.hasText('未启用拦截 · 仅观测'), true)
assert.equal(zeroUi.hasText('当前根的已报告用量为 0'), true)
assert.equal(zeroUi.hasText('没有记录到缺失或无效的结算'), true)
zeroUi.dispose()

const missingOnlyUi = await openDiagnosticsFor({ ...tokenLedgerRaw, revision: 'missing-r', settings: { maxTokens: 0 }, usage: { ...emptyRoleUsage, missing: { usage: 1, cacheRead: 0, cacheWrite: 0, invalid: 1 } } })
assert.equal(missingOnlyUi.hasText('数据不完整'), true, 'zero valid settlements with missing/invalid samples keep the warning')
assert.equal(missingOnlyUi.hasText('无有效记录'), false)
assert.equal(missingOnlyUi.hasText('没有记录到缺失或无效的结算'), false)
assert.equal(missingOnlyUi.hasText('缺失或无效的样本不会被冒充为 0 计入用量'), true)
missingOnlyUi.dispose()

const englishUi = await openDiagnosticsFor({ ...tokenLedgerRaw, revision: 'en-r', settings: { maxTokens: 1000 } }, 'en')
assert.equal(englishUi.hasText('Session token budget and usage'), true)
assert.equal(englishUi.hasText('The same limit applies separately to each managed root session, shared by the main agent and its subagents. Saving does not affect the model or quota guard drafts.'), true)
assert.equal(englishUi.inputValue('Token limit per managed root session (tokens)'), '1000')
assert.equal(englishUi.hasText('Data incomplete'), true)
assert.equal(englishUi.hasText('Not a bill'), true)
assert.equal(englishUi.hasText('Unattributed tokens'), true)
englishUi.dispose()
pass('interactive states: failed save keeps the draft and surfaces the error, read-only disables editing, old backend is unavailable, unmanaged/none hide usage, empty uses neutral no-records or warning, English runtime copy works')

// 26. Relay @ reference split: main conversations stay in the built-in reference
// source; subagent conversations live in a clickable, initially collapsed
// submenu source that reopens through the input-trigger controller.
{
  const sid = 'session-self'
  const subagentRows = [
    { sessionId: 'sub-one', label: '子对话一', displayTitle: '子对话一', mention: '@[子对话一](dsh-session:InN1Yi1vbmUi)', cwd: '/workspace', sameWorkspace: true, createdAt: 1 },
    { sessionId: 'sub-two', label: '子对话二', displayTitle: '子对话二', mention: '@[子对话二](dsh-session:InN1Yi10d28i)', cwd: '/other', sameWorkspace: false, createdAt: 2 },
  ]
  let hostRows = subagentRows
  let failRpc = false
  const listeners = new Set()
  let menuState = { open: false, hit: null, groups: [], highlight: null }
  let launcher = null
  const toggleCalls = []
  const rpcCalls = []
  const menu = {
    getSnapshot: () => menuState,
    subscribe(fn) { listeners.add(fn); return () => { listeners.delete(fn) } },
  }
  function setMenu(next) {
    menuState = next
    for (const fn of listeners) fn()
  }
  const controller = {
    menu,
    launcher: { getSnapshot: () => launcher },
    toggleSource(sourceName, hit) {
      toggleCalls.push({ source: sourceName, hit })
      launcher = sourceName
      setMenu({ open: true, hit, groups: [], highlight: null })
    },
  }
  const effects = []
  let registeredSource = null
  let injectedDeps = null
  const localeText = {
    'menu.subagents.section': '子对话',
    'menu.subagents.toggle': '展开 {count} 个',
    'menu.subagents.toggleHint': '点击展开子智能体对话',
    'menu.subagents.back': '返回主对话',
    'menu.subagents.backHint': '回到文件和主对话',
  }
  const ctx = {
    effect(fn, label) {
      const dispose = fn()
      const run = () => { if (typeof dispose === 'function') dispose() }
      effects.push({ run, label })
      return run
    },
    slots: {
      register() { return () => {} },
      inject(_name, create) { return ctx.effect(create, 'slots.inject') },
    },
    locale: {
      register() { return () => {} },
      bind() { return (keyName, params) => {
        const raw = localeText[keyName]
        if (raw === undefined) return keyName
        return raw.replace(/\{(\w+)\}/g, (match, name) => params && Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match)
      } },
    },
    connection: { rpc: { async call(_api, _endpoint, payload) {
      rpcCalls.push(payload)
      if (failRpc) throw new Error('rpc unavailable')
      return { ok: true, value: { candidates: payload.query ? hostRows.slice(0, 1) : hostRows } }
    } } },
    layout: { selectPanel() {} },
    inject(deps, callback) { injectedDeps = [...deps]; callback(ctx); return { dispose() {} } },
    sessions: { scope(id) { return id === sid ? {} : undefined } },
    inputTriggers: {
      registerSource(source) { registeredSource = source; return () => { if (registeredSource === source) registeredSource = null } },
      sessionOf(actx) { if (actx === undefined) throw new Error('no scope'); return controller },
    },
  }
  plugin.apply(ctx)
  assert.deepEqual(injectedDeps, ['inputTriggers', 'sessions'], 'the optional @ source follows InputTriggerService/sessions lifecycle')
  assert.ok(registeredSource, 'the sub-conversation @ source must be registered')
  assert.equal(registeredSource.trigger, '@')
  assert.equal(registeredSource.name, 'relay-subagents')
  assert.equal(registeredSource.order, 0.5, 'the hidden group appears after reference and before plugin entries')
  assert.equal(registeredSource.showGroupTitle, false)

  const session = { sessionId: sid }
  const signal = new AbortController().signal
  const req = query => ({ query, quoted: false, position: 'inline', drilled: false, signal })
  const collapsed = await registeredSource.candidates(session, req(''))
  assert.equal(collapsed.length, 1, 'collapsed state shows one clickable toggle row')
  assert.equal(collapsed[0].name, '展开 2 个')
  assert.equal(collapsed[0].description, '点击展开子智能体对话')
  assert.equal(collapsed[0].section, '子对话')
  assert.equal(typeof collapsed[0].icon, 'function')
  assert.equal(rpcCalls.at(-1).action, 'referenceSubagents')
  assert.equal(rpcCalls.at(-1).session, sid)
  assert.equal(rpcCalls.at(-1).query, '')
  assert.equal((await registeredSource.candidates(session, req('子'))).map(row => row.name).join(','), '展开 1 个', 'query filtering and the shown count follow the host result')
  await registeredSource.candidates(session, req(''))

  const span = { start: 0, end: 1, draftRev: 4 }
  const toggleOutcome = registeredSource.onPick({ candidate: collapsed[0], session, position: 'leading', via: 'menu', action: 'pick', span })
  assert.equal(toggleOutcome, 'handled', 'toggle does not edit the draft')
  assert.equal(toggleCalls.length, 0, 're-open is deferred until settle() closed the previous menu')
  setMenu({ open: false, hit: null, groups: [], highlight: null })
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(toggleCalls.length, 1, 'the hidden submenu opens on the next microtask')
  assert.equal(toggleCalls[0].source, 'relay-subagents')
  assert.deepEqual(JSON.parse(JSON.stringify(toggleCalls[0].hit)), { trigger: '@', query: '', quoted: false, position: 'leading', span })

  const expanded = await registeredSource.candidates(session, req(''))
  assert.equal(expanded[0].name, '返回主对话')
  assert.equal(typeof expanded[0].icon, 'function')
  assert.equal(expanded[1].name, '子对话一')
  assert.equal(expanded[1].section, '子对话')
  assert.equal(expanded[1].icon, 'session')
  assert.equal(expanded[2].description, '/other', 'cross-workspace subagent rows keep their location')
  assert.equal(expanded[1].description, undefined)

  const picked = registeredSource.onPick({ candidate: expanded[1], session, position: 'leading', via: 'menu', action: 'pick', span })
  assert.deepEqual(JSON.parse(JSON.stringify(picked)), {
    insert: {
      source: 'reference',
      ref: '@[子对话一](dsh-session:InN1Yi1vbmUi)',
      label: '子对话一',
      appearance: 'session',
      clipboardText: '@[子对话一](dsh-session:InN1Yi1vbmUi)',
    },
  }, 'picking a subagent inserts a normal session reference through the built-in reference codec')

  setMenu({ open: false, hit: null, groups: [], highlight: null })
  assert.equal((await registeredSource.candidates(session, req('')))[0].name, '展开 2 个', 'closing the menu collapses the hidden group again')

  // Re-expand, then use the back row: it returns to the ordinary reference list.
  const again = await registeredSource.candidates(session, req(''))
  registeredSource.onPick({ candidate: again[0], session, position: 'leading', via: 'menu', action: 'pick', span })
  setMenu({ open: false, hit: null, groups: [], highlight: null })
  await Promise.resolve()
  await Promise.resolve()
  const expandedAgain = await registeredSource.candidates(session, req(''))
  registeredSource.onPick({ candidate: expandedAgain[0], session, position: 'leading', via: 'menu', action: 'pick', span })
  setMenu({ open: false, hit: null, groups: [], highlight: null })
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(toggleCalls.at(-1).source, 'reference', 'back opens the normal reference group (files + main conversations)')
  assert.deepEqual(JSON.parse(JSON.stringify(toggleCalls.at(-1).hit)), { trigger: '@', query: '', quoted: false, position: 'leading', span })

  hostRows = []
  assert.equal((await registeredSource.candidates(session, req(''))).length, 0, 'no toggle row when the host reports no subagent candidates')
  hostRows = subagentRows
  failRpc = true
  assert.equal((await registeredSource.candidates(session, req(''))).length, 0, 'an RPC failure hides the group instead of breaking the menu')
  failRpc = false

  for (const { run } of effects.reverse()) run()
  assert.equal(registeredSource, null, 'plugin disposal removes only the relay @ source')
  pass('relay main @ menu splits main conversations and a clickable collapsed 子对话 submenu; toggle/back reopen through the controller, subagent picks insert normal session references, state resets on close, and non-relay/RPC failures stay silent')
}
console.log('PASS  ' + checks + ' test groups passed (offline, Node built-ins only)')
