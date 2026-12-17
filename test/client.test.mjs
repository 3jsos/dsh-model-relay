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
  backupFieldOf,
  backupSlotsForMode,
  routesEquivalent,
  reconcileModeBackups,
  assignModeBackup,
  backupAliasOptions,
  defaultCostScheduler,
  defaultCostPeak,
  validateCostScheduler,
  costLocalParts,
  costPeakState,
  costRoleTier,
  costPreview,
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
assert.ok(zhMeta.description.includes('备选模型') && zhMeta.description.includes('按顺序接替'), 'zh description should mention backup models')
assert.ok(enMeta.description.includes('backup models') && enMeta.description.includes('take over in order'), 'en description should mention backup models')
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

// 2b. Role backup slots: import/export validation, defaults, UI helpers and route coupling
const backupModels = {
  alpha: { provider: 'magpie-responses', model: 'codex/alpha', reasoningEffort: 'high' },
  beta: { provider: 'magpie', model: 'codex/beta' },
  gamma: { provider: 'magpie', model: 'codex/gamma' },
  delta: { provider: 'magpie', model: 'codex/delta' },
  twin: { provider: 'magpie', model: 'codex/beta' },
  solo: { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' },
}
const backupConfig = {
  version: 1,
  models: structuredClone(backupModels),
  modes: {
    chain: { name: '链路', role: 'lead', primary: 'alpha', executor: 'beta', helper: 'gamma', primaryBackups: ['delta', 'solo'], executorBackups: ['delta'], helperBackups: ['delta'], reviewerBackups: [], instruction: '保持顺序。' },
    review: { name: '审阅', role: 'review', primary: 'alpha', primaryBackups: ['beta'] },
    simple: { name: '简单', role: 'execute', primary: 'gamma', primaryBackups: [] },
  },
}
const backupParsed = parseRelayImport(JSON.stringify(backupConfig))
assert.deepEqual(backupParsed.config.modes.chain.primaryBackups, ['delta', 'solo'], 'backup order must be preserved')
assert.deepEqual(backupParsed.config.modes.chain.executorBackups, ['delta'])
assert.deepEqual(backupParsed.config.modes.chain.helperBackups, ['delta'])
assert.equal('reviewerBackups' in backupParsed.config.modes.chain, false, 'empty backup arrays normalize away')
assert.equal('primaryBackups' in backupParsed.config.modes.simple, false, 'empty primary backups normalize away')
assert.deepEqual(backupParsed.config.modes.review.primaryBackups, ['beta'])
assert.equal(JSON.stringify(backupParsed.config).includes('[]'), false, 'normalized draft never keeps empty backup arrays')
assert.deepEqual(backupParsed.config.models, backupModels, 'backup fields must not change the models block')
const backupSignature = stableStringify(backupParsed.config)
const backupValidation = { ok: true, signature: backupSignature, revision: 'rev-backup', warnings: [] }
const backupExported = createRelayExport(backupParsed.config, backupValidation, backupSignature, 'rev-backup')
assert.deepEqual(JSON.parse(backupExported.text).modes.chain.primaryBackups, ['delta', 'solo'])
assert.deepEqual(JSON.parse(backupExported.text).modes.review.primaryBackups, ['beta'])
assert.deepEqual(JSON.parse(backupExported.text), backupParsed.config, 'export round-trips backups')
assert.equal(JSON.stringify(JSON.parse(backupExported.text)).includes('[]'), false)
const backupBrokenDraft = structuredClone(backupParsed.config)
backupBrokenDraft.modes.chain.primaryBackups = ['ghost']
expectCode(() => createRelayExport(backupBrokenDraft, backupValidation, backupSignature, 'rev-backup'), 'invalidBackup')

const backupEmptyUnbound = structuredClone(backupConfig)
backupEmptyUnbound.modes.simple.helperBackups = []
backupEmptyUnbound.modes.simple.reviewerBackups = []
const backupEmptyParsed = parseRelayImport(JSON.stringify(backupEmptyUnbound))
assert.equal('helperBackups' in backupEmptyParsed.config.modes.simple, false, 'empty backups on an unconfigured optional slot are accepted and omitted')
assert.equal('reviewerBackups' in backupEmptyParsed.config.modes.simple, false)
const backupEmptyReview = structuredClone(backupConfig)
backupEmptyReview.modes.review.primaryBackups = []
assert.equal('primaryBackups' in parseRelayImport(JSON.stringify(backupEmptyReview)).config.modes.review, false)
const backupCross = structuredClone(backupConfig)
backupCross.modes.chain.executorBackups = ['alpha']
backupCross.modes.chain.helperBackups = ['alpha']
const backupCrossParsed = parseRelayImport(JSON.stringify(backupCross))
assert.deepEqual(backupCrossParsed.config.modes.chain.executorBackups, ['alpha'], 'cross-slot aliases are allowed')
assert.deepEqual(backupCrossParsed.config.modes.chain.helperBackups, ['alpha'])
const backupUnboundRole = structuredClone(backupConfig)
backupUnboundRole.modes.simple.helper = 'gamma'
backupUnboundRole.modes.simple.helperBackups = ['beta']
assert.deepEqual(parseRelayImport(JSON.stringify(backupUnboundRole)).config.modes.simple.helperBackups, ['beta'], 'a newly configured helper slot may carry backups')

const expectInvalidBackup = (mutate, label) => {
  const draft = structuredClone(backupConfig)
  mutate(draft)
  assert.throws(() => parseRelayImport(JSON.stringify(draft)), error => {
    assert.ok(error instanceof RelayFormatError, label + ': expected RelayFormatError')
    assert.equal(error.code, 'invalidBackup', label)
    assert.equal(typeof error.params.path, 'string', label + ': invalidBackup needs a path')
    return true
  }, label)
}
expectInvalidBackup(d => { d.modes.chain.primaryBackups = ['delta', 'solo', 'beta'] }, 'more than two backups')
expectInvalidBackup(d => { d.modes.chain.primaryBackups = ['alpha'] }, 'backup equals the slot primary')
expectInvalidBackup(d => { d.modes.chain.primaryBackups = ['delta', 'delta'] }, 'duplicate backup within one slot')
expectInvalidBackup(d => { d.modes.chain.primaryBackups = ['ghost'] }, 'unknown backup alias')
expectInvalidBackup(d => { d.modes.chain.primaryBackups = ['delta', 7] }, 'non-string backup alias')
expectInvalidBackup(d => { d.modes.chain.primaryBackups = 'delta' }, 'backup field must be an array')
expectInvalidBackup(d => { d.modes.chain.primaryBackups = [null] }, 'null backup alias')
expectInvalidBackup(d => { d.modes.chain.executorBackups = ['beta'] }, 'backup equals executor primary')
expectInvalidBackup(d => { d.modes.review.primaryBackups = ['alpha'] }, 'review backup equals review primary')
expectInvalidBackup(d => { d.modes.review.primary = 'beta'; d.modes.review.primaryBackups = ['twin'] }, 'backup route equals the slot primary route with a different alias')
expectInvalidBackup(d => { d.modes.review.primaryBackups = ['beta', 'twin'] }, 'Backup 2 route equals Backup 1 route with a different alias')
expectInvalidBackup(d => { d.modes.chain.executorBackups = ['twin'] }, 'executor backup route equals the executor primary route')
expectInvalidBackup(d => { d.modes.simple.helperBackups = ['beta'] }, 'backup on an unbound helper slot')
expectInvalidBackup(d => { d.modes.simple.reviewerBackups = ['beta'] }, 'backup on an unbound reviewer slot')
expectInvalidBackup(d => { d.modes.review.executorBackups = [] }, 'review mode rejects even empty executor backups')
expectInvalidBackup(d => { d.modes.review.helperBackups = ['beta'] }, 'review mode rejects helper backups')
expectInvalidBackup(d => { d.modes.review.reviewerBackups = ['beta'] }, 'review mode rejects reviewer backups')
expectInvalidBackup(d => {
  d.modes.pair = { name: '配对', role: 'lead', primary: 'alpha', executor: 'beta', helper: 'twin', executorBackups: ['delta'], helperBackups: ['solo'] }
}, 'equivalent executor/helper routes need identical backup lists')
expectInvalidBackup(d => {
  d.modes.pair = { name: '配对', role: 'lead', primary: 'alpha', executor: 'beta', helper: 'twin', executorBackups: ['delta'] }
}, 'equivalent routes with only one backup list')
const backupReviewDelegated = structuredClone(backupConfig)
backupReviewDelegated.modes.review.executor = 'beta'
expectCode(() => parseRelayImport(JSON.stringify(backupReviewDelegated)), 'reviewDelegation')
const backupCoupled = structuredClone(backupConfig)
backupCoupled.modes.pair = { name: '配对', role: 'lead', primary: 'alpha', executor: 'beta', helper: 'twin', executorBackups: ['delta', 'solo'], helperBackups: ['delta', 'solo'] }
const backupCoupledParsed = parseRelayImport(JSON.stringify(backupCoupled))
assert.deepEqual(backupCoupledParsed.config.modes.pair.executorBackups, ['delta', 'solo'])
assert.deepEqual(backupCoupledParsed.config.modes.pair.helperBackups, ['delta', 'solo'])
const backupCoupledEmpty = structuredClone(backupConfig)
backupCoupledEmpty.modes.pair = { name: '配对', role: 'lead', primary: 'alpha', executor: 'beta', helper: 'twin', executorBackups: [], helperBackups: [] }
const backupCoupledEmptyParsed = parseRelayImport(JSON.stringify(backupCoupledEmpty))
assert.equal('executorBackups' in backupCoupledEmptyParsed.config.modes.pair, false)
assert.equal('helperBackups' in backupCoupledEmptyParsed.config.modes.pair, false)

// Pure helpers used by the Flow editor
assert.equal(backupFieldOf('primary'), 'primaryBackups')
assert.equal(backupFieldOf('executor'), 'executorBackups')
assert.equal(backupFieldOf('helper'), 'helperBackups')
assert.equal(backupFieldOf('reviewer'), 'reviewerBackups')
assert.equal(backupFieldOf('other'), null)
assert.deepEqual(backupSlotsForMode({ role: 'lead', primary: 'alpha', executor: 'beta', helper: 'gamma' }), ['primary', 'executor', 'helper'])
assert.deepEqual(backupSlotsForMode({ role: 'review', primary: 'alpha' }), ['primary'], 'review modes only allow primary backups')
assert.deepEqual(backupSlotsForMode({ role: 'execute', primary: 'alpha', helper: 'gamma' }), ['primary', 'helper'])
assert.deepEqual(backupSlotsForMode({ role: 'lead', primary: 'alpha', executor: 'beta', helper: '', reviewer: 'delta' }), ['primary', 'executor', 'reviewer'])
assert.deepEqual(backupSlotsForMode(null), [])
const routeProbe = { sameA: { provider: 'p', model: 'm' }, sameB: { provider: 'p', model: 'm' }, high: { provider: 'p', model: 'm', reasoningEffort: 'high' }, other: { provider: 'q', model: 'm' } }
assert.equal(routesEquivalent(routeProbe, 'sameA', 'sameB'), true)
assert.equal(routesEquivalent(routeProbe, 'sameA', 'high'), false, 'missing effort is not the same route as high')
assert.equal(routesEquivalent(routeProbe, 'sameA', 'other'), false)
assert.equal(routesEquivalent(routeProbe, 'missing', 'sameB'), false)
assert.equal(routesEquivalent(backupModels, 'beta', 'twin'), true)
const backupOptionNames = ['alpha', 'beta', 'gamma', 'delta']
const backupOptionMode = { name: 'x', role: 'lead', primary: 'alpha', executor: 'beta', helper: 'gamma' }
assert.deepEqual(backupAliasOptions(backupOptionMode, 'primary', 0, backupOptionNames, backupModels), ['beta', 'gamma', 'delta'])
backupOptionMode.primaryBackups = ['beta', 'gamma']
assert.deepEqual(backupAliasOptions(backupOptionMode, 'primary', 0, backupOptionNames, backupModels), ['beta', 'delta'], 'Backup 1 hides the alias chosen in Backup 2')
assert.deepEqual(backupAliasOptions(backupOptionMode, 'primary', 1, backupOptionNames, backupModels), ['gamma', 'delta'], 'Backup 2 hides the alias chosen in Backup 1')
assert.deepEqual(backupAliasOptions(backupOptionMode, 'helper', 0, backupOptionNames, backupModels), ['alpha', 'beta', 'delta'], 'helper primary is hidden; other slots are allowed')
assert.deepEqual(backupAliasOptions({ role: 'review', primary: 'alpha' }, 'executor', 0, backupOptionNames, backupModels), [])
assert.deepEqual(backupAliasOptions(backupOptionMode, 'primary', 2, backupOptionNames, backupModels), [])
const backupOptionSyncMode = { name: 'x', role: 'lead', primary: 'alpha', executor: 'beta', helper: 'twin' }
assert.deepEqual(backupAliasOptions(backupOptionSyncMode, 'executor', 0, ['beta', 'gamma', 'twin', 'delta'], backupModels), ['gamma', 'delta'], 'shared executor/helper routes hide the sibling primary')
assert.deepEqual(backupAliasOptions(backupOptionSyncMode, 'helper', 0, ['beta', 'gamma', 'twin', 'delta'], backupModels), ['gamma', 'delta'])

const backupAssignMode = { name: 'x', role: 'lead', primary: 'alpha', executor: 'beta', helper: 'gamma' }
assert.equal(assignModeBackup(backupAssignMode, 'primary', 0, '', backupOptionNames, backupModels), backupAssignMode)
assert.equal('primaryBackups' in backupAssignMode, false, 'choosing None must not create an empty backup field')
assignModeBackup(backupAssignMode, 'primary', 0, 'beta', backupOptionNames, backupModels)
assert.deepEqual(backupAssignMode.primaryBackups, ['beta'])
assignModeBackup(backupAssignMode, 'primary', 1, 'gamma', backupOptionNames, backupModels)
assert.deepEqual(backupAssignMode.primaryBackups, ['beta', 'gamma'])
assignModeBackup(backupAssignMode, 'primary', 0, 'gamma', backupOptionNames, backupModels)
assert.deepEqual(backupAssignMode.primaryBackups, ['beta', 'gamma'], 'duplicate choices are ignored')
assignModeBackup(backupAssignMode, 'primary', 0, 'alpha', backupOptionNames, backupModels)
assert.deepEqual(backupAssignMode.primaryBackups, ['beta', 'gamma'], 'the slot primary cannot become a backup')
assignModeBackup(backupAssignMode, 'primary', 0, 'ghost', backupOptionNames, backupModels)
assert.deepEqual(backupAssignMode.primaryBackups, ['beta', 'gamma'], 'unknown aliases are ignored')
assignModeBackup(backupAssignMode, 'primary', 0, '', backupOptionNames, backupModels)
assert.deepEqual(backupAssignMode.primaryBackups, ['gamma'], 'clearing Backup 1 promotes Backup 2 to keep order contiguous')
assignModeBackup(backupAssignMode, 'primary', 0, '', backupOptionNames, backupModels)
assert.equal('primaryBackups' in backupAssignMode, false, 'clearing the last backup removes the field')

const backupUnboundMode = { name: 'x', role: 'lead', primary: 'alpha', executor: 'beta' }
assignModeBackup(backupUnboundMode, 'helper', 0, 'delta', backupOptionNames, backupModels)
assert.equal('helperBackups' in backupUnboundMode, false, 'unbound roles cannot keep backups')
const backupReviewMode = { name: 'x', role: 'review', primary: 'alpha' }
assignModeBackup(backupReviewMode, 'executor', 0, 'beta', backupOptionNames, backupModels)
assert.equal('executorBackups' in backupReviewMode, false, 'review modes cannot gain delegation backups')
assignModeBackup(backupReviewMode, 'primary', 0, 'beta', backupOptionNames, backupModels)
assert.deepEqual(backupReviewMode.primaryBackups, ['beta'])
const backupPrimaryChange = { name: 'x', role: 'execute', primary: 'alpha', primaryBackups: ['beta', 'gamma'] }
backupPrimaryChange.primary = 'beta'
reconcileModeBackups(backupPrimaryChange, backupModels)
assert.deepEqual(backupPrimaryChange.primaryBackups, ['gamma'], 'changing the primary drops its alias from backups')
const backupDropTarget = { name: 'x', role: 'lead', primary: 'alpha', executor: 'beta', helper: 'gamma', executorBackups: ['delta'], helperBackups: ['delta'] }
delete backupDropTarget.helper
reconcileModeBackups(backupDropTarget, backupModels)
assert.equal('helperBackups' in backupDropTarget, false, 'removing a role target removes its backups')
assert.deepEqual(backupDropTarget.executorBackups, ['delta'])

const syncModels = { a: { provider: 'p', model: 'm' }, b: { provider: 'p', model: 'm' }, c: { provider: 'q', model: 'n' }, d: { provider: 'r', model: 'n' }, e: { provider: 'q', model: 'n' } }
const syncAliases = ['a', 'b', 'c', 'd', 'e']
const backupSyncMode = { name: 'x', role: 'lead', primary: 'c', executor: 'a', helper: 'b' }
assignModeBackup(backupSyncMode, 'executor', 0, 'd', syncAliases, syncModels)
assert.deepEqual(backupSyncMode.executorBackups, ['d'])
assert.deepEqual(backupSyncMode.helperBackups, ['d'], 'equivalent executor/helper routes keep identical backup lists')
assignModeBackup(backupSyncMode, 'helper', 1, 'c', syncAliases, syncModels)
assert.deepEqual(backupSyncMode.executorBackups, ['d', 'c'], 'editing helper backups mirrors them to executor')
assert.deepEqual(backupSyncMode.helperBackups, ['d', 'c'])
assignModeBackup(backupSyncMode, 'executor', 0, '', syncAliases, syncModels)
assert.deepEqual(backupSyncMode.executorBackups, ['c'])
assert.deepEqual(backupSyncMode.helperBackups, ['c'])
assert.deepEqual(backupAliasOptions(backupSyncMode, 'executor', 1, syncAliases, syncModels), ['d'], 'options hide aliases whose route matches the earlier backup')
assignModeBackup(backupSyncMode, 'helper', 1, 'e', syncAliases, syncModels)
assert.deepEqual(backupSyncMode.executorBackups, ['c'], 'a second backup with the same route as Backup 1 is ignored')
assert.deepEqual(backupSyncMode.helperBackups, ['c'])
const backupIndependentMode = { name: 'x', role: 'lead', primary: 'c', executor: 'a', helper: 'c' }
assignModeBackup(backupIndependentMode, 'executor', 0, 'd', syncAliases, syncModels)
assert.deepEqual(backupIndependentMode.executorBackups, ['d'])
assert.equal('helperBackups' in backupIndependentMode, false, 'different routes keep backups independent')
const backupAssignSyncMode = { name: 'x', role: 'lead', primary: 'd', executor: 'a', helper: 'b' }
assignModeBackup(backupAssignSyncMode, 'executor', 0, 'b', syncAliases, syncModels)
assert.equal('executorBackups' in backupAssignSyncMode, false, 'the equivalent sibling primary cannot be chosen as a backup')
const backupSharedSource = { name: 'x', role: 'lead', primary: 'c', executor: 'a', helper: 'b', executorBackups: ['b', 'd'] }
reconcileModeBackups(backupSharedSource, syncModels)
assert.deepEqual(backupSharedSource.executorBackups, ['d'], 'shared lists drop the helper primary')
assert.deepEqual(backupSharedSource.helperBackups, ['d'])
const backupRouteJoin = { name: 'x', role: 'lead', primary: 'c', executor: 'a', helper: 'c', executorBackups: ['d'] }
backupRouteJoin.helper = 'b'
reconcileModeBackups(backupRouteJoin, syncModels)
assert.deepEqual(backupRouteJoin.executorBackups, ['d'], 'existing backups propagate when routes become equivalent')
assert.deepEqual(backupRouteJoin.helperBackups, ['d'])
const backupRouteJoinConflict = { name: 'x', role: 'lead', primary: 'c', executor: 'a', helper: 'c', executorBackups: ['b', 'd'] }
backupRouteJoinConflict.helper = 'b'
reconcileModeBackups(backupRouteJoinConflict, syncModels)
assert.deepEqual(backupRouteJoinConflict.executorBackups, ['d'], 'a backup that becomes the sibling primary is removed from both lists')
assert.deepEqual(backupRouteJoinConflict.helperBackups, ['d'])
const routeOptionMode = { name: 'x', role: 'review', primary: 'beta' }
assert.deepEqual(backupAliasOptions(routeOptionMode, 'primary', 0, ['alpha', 'beta', 'gamma', 'twin', 'delta'], backupModels), ['alpha', 'gamma', 'delta'], 'an alias with the primary route is hidden even when the alias differs')
const routeDupOptions = { name: 'x', role: 'review', primary: 'alpha', primaryBackups: ['beta'] }
assert.deepEqual(backupAliasOptions(routeDupOptions, 'primary', 1, ['alpha', 'beta', 'gamma', 'twin', 'delta'], backupModels), ['gamma', 'delta'], 'Backup 2 hides aliases with the earlier backup route')
const routeAssignMode = { name: 'x', role: 'review', primary: 'beta' }
assignModeBackup(routeAssignMode, 'primary', 0, 'twin', ['alpha', 'beta', 'gamma', 'twin', 'delta'], backupModels)
assert.equal('primaryBackups' in routeAssignMode, false, 'an alias sharing the primary route is ignored')
const routeAssignMode2 = { name: 'x', role: 'review', primary: 'alpha' }
assignModeBackup(routeAssignMode2, 'primary', 0, 'beta', ['alpha', 'beta', 'gamma', 'twin', 'delta'], backupModels)
assert.deepEqual(routeAssignMode2.primaryBackups, ['beta'])
assignModeBackup(routeAssignMode2, 'primary', 1, 'twin', ['alpha', 'beta', 'gamma', 'twin', 'delta'], backupModels)
assert.deepEqual(routeAssignMode2.primaryBackups, ['beta'], 'a second backup that shares the earlier route is ignored')
const routeReconcileMode = { name: 'x', role: 'review', primary: 'alpha', primaryBackups: ['beta', 'twin', 'gamma'] }
reconcileModeBackups(routeReconcileMode, backupModels)
assert.deepEqual(routeReconcileMode.primaryBackups, ['beta', 'gamma'], 'reconcile drops same-route later backups and applies the two-backup limit')
const routePrimaryReconcileMode = { name: 'x', role: 'review', primary: 'beta', primaryBackups: ['twin', 'gamma'] }
reconcileModeBackups(routePrimaryReconcileMode, backupModels)
assert.deepEqual(routePrimaryReconcileMode.primaryBackups, ['gamma'], 'reconcile drops backups sharing the primary route even with another alias')
pass('role backups validate and normalize on import/export, keep empty/absent slots default, and UI helpers clear conflicts and sync equivalent executor/helper routes')

// 2c. Backup UI wiring: editable selects in Flow, readonly summaries and localized help
for (const wiring of [
  "backupFieldOf(slot)",
  "backupAliasOptions(m, slot, index, models, config.models)",
  "assignModeBackup(c.modes[id], slot, index, value, models, c.models)",
  "reconcileModeBackups(c.modes[id], c.models)",
  "changeBackup: setModeBackup",
  "t('flow.backupLabel', { index: index + 1 })",
  "t('flow.backupNone')",
  "t('flow.backupAria', { title, index: index + 1 })",
  "t('flow.backupPickFirst')",
  "t('flow.backupsLabel')",
  "t('flow.backupsHelpTitle')",
  "t('flow.backupsHelpGuard')",
  "t('flow.backupsHelpFallback')",
  "t('flow.backupsHelpLimits')",
  "!changeBackup ? backupSummary(slot) : null",
  "if (next.modes[modeId] && typeof next.modes[modeId] === 'object') reconcileModeBackups(next.modes[modeId], next.models)",
  "h(Flow, { config: draft, mode: id, t })",
  "badge(t('flow.backupLabel', { index: index + 1 }), 'blue')",
  "const fallbackText = [fallback.provider, fallback.model, fallback.reasoningEffort].filter(Boolean).join(' / ')",
  "t('guard.fallbackTitle')",
]) assert.equal(client.includes(wiring), true, 'missing backup UI wiring: ' + wiring)
assert.equal(client.includes("'guard.fallbackTitle': '固定回退目标'"), false)
assert.equal(client.includes("'guard.fallbackTitle': 'Fixed fallback target'"), false)
pass('Flow renders two backup selects for configured role slots and readonly backup summaries on the overview chain; guard page uses the new default-fallback label')

// 2d. Cost routing: defaults, validation, import/export and static peak previews
const costModels = {
  alpha: { provider: 'magpie-responses', model: 'codex/alpha', reasoningEffort: 'high' },
  beta: { provider: 'magpie', model: 'codex/beta' },
  gamma: { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' },
}
const costBaseMode = { name: '执行', role: 'execute', primary: 'alpha' }
const costDefault = defaultCostScheduler()
assert.deepEqual(costDefault, { enabled: true, timezone: 'Asia/Shanghai', peak: { weekdays: [1, 2, 3, 4, 5], windows: [{ start: '09:00', end: '12:00' }, { start: '14:00', end: '18:00' }], multiplier: 2, skipDates: [] }, candidates: [], roleTiers: { executor: 3, helper: 1 } }, 'cost defaults must match the backend contract')
assert.deepEqual(defaultCostPeak(), costDefault.peak)
assert.deepEqual(validateCostScheduler(costDefault, costModels), { ok: true, settings: costDefault, errors: [] })
assert.equal('costScheduler' in parseRelayImport(JSON.stringify({ version: 1, models: costModels, modes: { simple: costBaseMode } })).config, false, 'legacy drafts without costScheduler stay valid and unchanged')
assert.deepEqual(validateCostScheduler({ candidates: [] }, costModels).settings, { enabled: true, timezone: 'Asia/Shanghai', candidates: [], roleTiers: { executor: 3, helper: 1 } }, 'optional fields default and omitted peak means no peak policy')
assert.equal('peak' in validateCostScheduler({ candidates: [] }, costModels).settings, false)
assert.deepEqual(validateCostScheduler({ candidates: [], roleTiers: { executor: 2 } }, costModels).settings.roleTiers, { executor: 2, helper: 1 }, 'partial roleTiers keep defaults for missing roles')

const costRawValid = {
  enabled: true,
  timezone: ' Asia/Shanghai ',
  candidates: [
    { alias: 'beta', tier: 1, price: 0.5, peakAware: true },
    { alias: 'alpha', tier: 3, price: 0.75 },
  ],
  roleTiers: { executor: 3, helper: 1 },
  peak: { weekdays: [5, 1, 3, 3, 2, 4], windows: [{ start: '09:00', end: '12:00' }, { start: '14:00', end: '18:00' }], multiplier: 2, skipDates: ['2026-12-17', '2026-12-17'] },
}
const costNormalized = validateCostScheduler(costRawValid, costModels)
assert.equal(costNormalized.ok, true)
assert.equal(costNormalized.settings.timezone, 'Asia/Shanghai')
assert.deepEqual(costNormalized.settings.peak.weekdays, [5, 1, 3, 3, 2, 4], 'weekday order and duplicates are preserved like the backend')
assert.deepEqual(costNormalized.settings.peak.skipDates, ['2026-12-17', '2026-12-17'], 'skip date order and duplicates are preserved like the backend')
assert.deepEqual(costNormalized.settings.candidates, [{ alias: 'beta', tier: 1, price: 0.5, peakAware: true }, { alias: 'alpha', tier: 3, price: 0.75, peakAware: false }], 'candidate order is preserved and peakAware defaults to false')
const costNoSkip = validateCostScheduler({ candidates: [], peak: { weekdays: [], windows: [], multiplier: 2 } }, costModels)
assert.equal(costNoSkip.ok, true)
assert.equal('skipDates' in costNoSkip.settings.peak, false, 'an omitted skipDates stays omitted')
assert.deepEqual(costNoSkip.settings.peak.weekdays, [], 'empty weekdays are allowed (no peak days)')
assert.deepEqual(costNoSkip.settings.peak.windows, [], 'empty windows are allowed (no peak windows)')
const costTextOk = validateCostScheduler({ candidates: [{ alias: 'beta', tier: 1, price: '0.75', peakAware: false }], peak: { weekdays: [], windows: [], multiplier: '2.5' } }, costModels, { allowNumericText: true })
assert.equal(costTextOk.ok, true)
assert.equal(costTextOk.settings.candidates[0].price, 0.75, 'editor text numerics normalize before submission')
assert.equal(costTextOk.settings.peak.multiplier, 2.5)
assert.equal(validateCostScheduler({ candidates: [{ alias: 'beta', tier: 1, price: '0.75' }] }, costModels).ok, false, 'import validation rejects numeric strings')
assert.equal(validateCostScheduler({ candidates: [{ alias: 'beta', tier: 1, price: 0 }], peak: { weekdays: [], windows: [], multiplier: 2, skipDates: ['2028-02-29', '2026-12-17'] } }, costModels).ok, true, 'leap-day skip dates are valid')

const costExpectError = (raw, path, code, options) => {
  const checked = validateCostScheduler(raw, costModels, options)
  assert.equal(checked.ok, false, 'expected invalid costScheduler at ' + path)
  assert.equal(checked.settings, null, 'invalid costScheduler must not return normalized settings')
  assert.ok(checked.errors.some(item => item.path === path && item.code === code), 'expected ' + code + ' at ' + path + ', got ' + JSON.stringify(checked.errors))
}
costExpectError(null, '', 'object')
costExpectError([], '', 'object')
let costBad = structuredClone(costDefault); costBad.extra = true; costExpectError(costBad, 'extra', 'unknownField')
costExpectError({ enabled: 'yes', candidates: [] }, 'enabled', 'boolean')
costExpectError({}, 'candidates', 'required')
costExpectError({ candidates: {} }, 'candidates', 'array')
costExpectError({ candidates: Array.from({ length: 33 }, () => ({ alias: 'alpha', tier: 1, price: 0 })) }, 'candidates', 'limit')
costExpectError({ candidates: [], timezone: 'Mars/Nowhere' }, 'timezone', 'timezone')
costExpectError({ candidates: [], timezone: '' }, 'timezone', 'timezone')
costExpectError({ candidates: [], timezone: 7 }, 'timezone', 'timezone')
costExpectError({ candidates: [], roleTiers: [] }, 'roleTiers', 'object')
costExpectError({ candidates: [], roleTiers: { executor: 4 } }, 'roleTiers.executor', 'tier')
costExpectError({ candidates: [], roleTiers: { helper: 0 } }, 'roleTiers.helper', 'tier')
costExpectError({ candidates: [], roleTiers: { helper: '1' } }, 'roleTiers.helper', 'tier')
costExpectError({ candidates: [], roleTiers: { reviewer: 1 } }, 'roleTiers.reviewer', 'unknownField')
costExpectError({ candidates: [null] }, 'candidates[0]', 'object')
costExpectError({ candidates: [{}] }, 'candidates[0].alias', 'required')
costExpectError({ candidates: [{ alias: 'ghost', tier: 1, price: 0 }] }, 'candidates[0].alias', 'alias')
costExpectError({ candidates: [{ alias: 'beta', tier: 1, price: 0 }, { alias: 'beta', tier: 1, price: 0 }] }, 'candidates[1].alias', 'duplicateAlias')
costExpectError({ candidates: [{ alias: 'beta', tier: 0, price: 0 }] }, 'candidates[0].tier', 'tier')
costExpectError({ candidates: [{ alias: 'beta', tier: 4, price: 0 }] }, 'candidates[0].tier', 'tier')
costExpectError({ candidates: [{ alias: 'beta', tier: 1.5, price: 0 }] }, 'candidates[0].tier', 'tier')
costExpectError({ candidates: [{ alias: 'beta', tier: '1', price: 0 }] }, 'candidates[0].tier', 'tier')
costExpectError({ candidates: [{ alias: 'beta', tier: 1, price: -0.1 }] }, 'candidates[0].price', 'price')
costExpectError({ candidates: [{ alias: 'beta', tier: 1, price: '0' }] }, 'candidates[0].price', 'number')
costExpectError({ candidates: [{ alias: 'beta', tier: 1, price: NaN }] }, 'candidates[0].price', 'number')
costExpectError({ candidates: [{ alias: 'beta', tier: 1, price: 0, peakAware: 'yes' }] }, 'candidates[0].peakAware', 'boolean')
costExpectError({ candidates: [{ alias: 'beta', tier: 1, price: 0, extra: true }] }, 'candidates[0].extra', 'unknownField')
costExpectError({ candidates: [{ alias: 'beta', tier: 1 }] }, 'candidates[0].price', 'required')
costExpectError({ candidates: [], peak: null }, 'peak', 'object')
costExpectError({ candidates: [], peak: [] }, 'peak', 'object')
costExpectError({ candidates: [], peak: { windows: [], multiplier: 2 } }, 'peak.weekdays', 'required')
costExpectError({ candidates: [], peak: { weekdays: [], multiplier: 2 } }, 'peak.windows', 'required')
costExpectError({ candidates: [], peak: { weekdays: [], windows: [] } }, 'peak.multiplier', 'required')
costExpectError({ candidates: [], peak: { weekdays: [0], windows: [], multiplier: 2 } }, 'peak.weekdays[0]', 'weekday')
costExpectError({ candidates: [], peak: { weekdays: [8], windows: [], multiplier: 2 } }, 'peak.weekdays[0]', 'weekday')
costExpectError({ candidates: [], peak: { weekdays: [1.2], windows: [], multiplier: 2 } }, 'peak.weekdays[0]', 'weekday')
costExpectError({ candidates: [], peak: { weekdays: [], windows: 'x', multiplier: 2 } }, 'peak.windows', 'array')
costExpectError({ candidates: [], peak: { weekdays: [], windows: [null], multiplier: 2 } }, 'peak.windows[0]', 'object')
costExpectError({ candidates: [], peak: { weekdays: [], windows: [{ start: '9:00', end: '10:00' }], multiplier: 2 } }, 'peak.windows[0].start', 'time')
costExpectError({ candidates: [], peak: { weekdays: [], windows: [{ start: '09:00', end: '24:00' }], multiplier: 2 } }, 'peak.windows[0].end', 'time')
costExpectError({ candidates: [], peak: { weekdays: [], windows: [{ start: '12:00', end: '09:00' }], multiplier: 2 } }, 'peak.windows[0].end', 'windowOrder')
costExpectError({ candidates: [], peak: { weekdays: [], windows: [{ start: '09:00', end: '09:00' }], multiplier: 2 } }, 'peak.windows[0].end', 'windowOrder')
costExpectError({ candidates: [], peak: { weekdays: [], windows: [{ start: '09:00', end: '10:00', zone: 'x' }], multiplier: 2 } }, 'peak.windows[0].zone', 'unknownField')
costExpectError({ candidates: [], peak: { weekdays: [], windows: [], multiplier: 0 } }, 'peak.multiplier', 'multiplier')
costExpectError({ candidates: [], peak: { weekdays: [], windows: [], multiplier: -2 } }, 'peak.multiplier', 'multiplier')
costExpectError({ candidates: [], peak: { weekdays: [], windows: [], multiplier: '2' } }, 'peak.multiplier', 'number')
costExpectError({ candidates: [], peak: { weekdays: [], windows: [], multiplier: 2, skipDates: ['2026-02-30'] } }, 'peak.skipDates[0]', 'date')
costExpectError({ candidates: [], peak: { weekdays: [], windows: [], multiplier: 2, skipDates: ['2026-2-3'] } }, 'peak.skipDates[0]', 'date')
costExpectError({ candidates: [], peak: { weekdays: [], windows: [], multiplier: 2, skipDates: '2026-12-17' } }, 'peak.skipDates', 'array')
costExpectError({ candidates: [], peak: { weekdays: [], windows: [], multiplier: 2, extra: true } }, 'peak.extra', 'unknownField')
costExpectError({ candidates: [{ alias: 'beta', tier: 1, price: '' }] }, 'candidates[0].price', 'number', { allowNumericText: true })
costExpectError({ candidates: [], peak: { weekdays: [], windows: [], multiplier: '' } }, 'peak.multiplier', 'number', { allowNumericText: true })
costExpectError({ candidates: [], peak: { weekdays: [], windows: [], multiplier: 'abc' } }, 'peak.multiplier', 'number', { allowNumericText: true })

const costConfigRaw = { version: 1, models: costModels, modes: { simple: costBaseMode }, costScheduler: structuredClone(costRawValid) }
const costParsed = parseRelayImport(JSON.stringify(costConfigRaw))
assert.deepEqual(costParsed.config.costScheduler, costNormalized.settings, 'import normalizes and preserves costScheduler')
assert.deepEqual(costParsed.config.models, costModels)
assert.deepEqual(costParsed.config.modes, { simple: costBaseMode })
const costSignature = stableStringify(costParsed.config)
const costValidation = { ok: true, signature: costSignature, revision: 'rev-cost', warnings: [] }
const costExported = createRelayExport(costParsed.config, costValidation, costSignature, 'rev-cost')
assert.deepEqual(JSON.parse(costExported.text), costParsed.config, 'export round-trips costScheduler')
assert.deepEqual(Object.keys(JSON.parse(costExported.text)).sort(), ['costScheduler', 'models', 'modes', 'version'])
assert.deepEqual(JSON.parse(costExported.text).costScheduler.candidates.map(candidate => candidate.alias), ['beta', 'alpha'])
const costBrokenDraft = structuredClone(costParsed.config)
costBrokenDraft.costScheduler.candidates[0].alias = 'ghost'
expectCode(() => createRelayExport(costBrokenDraft, costValidation, costSignature, 'rev-cost'), 'invalidCostScheduler')
const expectInvalidCost = (mutate, label) => {
  const raw = structuredClone(costConfigRaw)
  mutate(raw.costScheduler, raw)
  assert.throws(() => parseRelayImport(JSON.stringify(raw)), error => {
    assert.ok(error instanceof RelayFormatError, label + ': expected RelayFormatError')
    assert.equal(error.code, 'invalidCostScheduler', label)
    assert.ok(error.params && typeof error.params.path === 'string' && error.params.path.startsWith('$.costScheduler'), label + ': path ' + JSON.stringify(error.params))
    return true
  }, label)
}
expectInvalidCost((cost) => { delete cost.candidates }, 'missing candidates')
expectInvalidCost((cost) => { cost.candidates = 'none' }, 'candidates not an array')
expectInvalidCost((cost) => { cost.timezone = 'Mars/Nowhere' }, 'invalid timezone')
expectInvalidCost((cost) => { cost.peak.weekdays = [0] }, 'invalid weekday')
expectInvalidCost((cost) => { cost.peak.windows[0].start = '12:00'; cost.peak.windows[0].end = '09:00' }, 'window start after end')
expectInvalidCost((cost) => { cost.peak.multiplier = 0 }, 'multiplier must be positive')
expectInvalidCost((cost) => { cost.peak.skipDates = ['2026-02-30'] }, 'invalid skip date')
expectInvalidCost((cost) => { cost.roleTiers.executor = 4 }, 'roleTier out of range')
expectInvalidCost((cost) => { cost.candidates[0].alias = 'ghost' }, 'candidate alias missing from models')
expectInvalidCost((cost) => { cost.candidates[1].alias = 'beta' }, 'duplicate candidate alias')
expectInvalidCost((cost) => { cost.candidates[0].tier = 0 }, 'candidate tier out of range')
expectInvalidCost((cost) => { cost.candidates[0].price = -1 }, 'candidate price negative')
expectInvalidCost((cost) => { cost.candidates[0].price = '0.5' }, 'candidate price must be numeric on import')
expectInvalidCost((cost) => { cost.unknown = true }, 'unknown scheduler field')
expectInvalidCost((cost) => { cost.candidates[0].extra = true }, 'unknown candidate field')
expectInvalidCost((cost, raw) => { raw.costScheduler = null }, 'null costScheduler')

// Preview helpers (timezone-aware, static, no rounding)
const costInstant = new Date(Date.UTC(2026, 11, 17, 2, 0)) // Thursday 10:00 in Asia/Shanghai
assert.deepEqual(costLocalParts(costInstant, 'Asia/Shanghai'), { weekday: 4, date: '2026-12-17', time: '10:00' })
assert.deepEqual(costLocalParts(costInstant, 'UTC'), { weekday: 4, date: '2026-12-17', time: '02:00' })
assert.equal(costLocalParts(costInstant, 'Mars/Nowhere'), null)
const costPeakSettings = defaultCostScheduler()
assert.equal(costPeakState(costPeakSettings, costInstant).inPeak, true)
assert.equal(costPeakState(costPeakSettings, new Date(Date.UTC(2026, 11, 17, 1, 0))).inPeak, true, 'window start is inclusive')
assert.equal(costPeakState(costPeakSettings, new Date(Date.UTC(2026, 11, 17, 4, 0))).inPeak, false, 'window end is exclusive')
assert.equal(costPeakState(costPeakSettings, new Date(Date.UTC(2026, 11, 17, 4, 0))).reason, 'outside-window')
assert.equal(costPeakState(costPeakSettings, new Date(Date.UTC(2026, 11, 17, 0, 59))).inPeak, false)
assert.equal(costPeakState(costPeakSettings, new Date(Date.UTC(2026, 11, 17, 6, 0))).inPeak, true, '14:00 starts the second window')
assert.equal(costPeakState(costPeakSettings, new Date(Date.UTC(2026, 11, 17, 9, 59))).inPeak, true, '17:59 is inside the second window')
assert.equal(costPeakState(costPeakSettings, new Date(Date.UTC(2026, 11, 17, 10, 0))).inPeak, false, '18:00 ends the second window')
const costWeekendInstant = new Date(Date.UTC(2026, 11, 19, 2, 0)) // Saturday 10:00
assert.equal(costPeakState(costPeakSettings, costWeekendInstant).inPeak, false)
assert.equal(costPeakState(costPeakSettings, costWeekendInstant).reason, 'non-peak-weekday')
const costSkipSettings = { ...costPeakSettings, peak: { ...costPeakSettings.peak, skipDates: ['2026-12-17'] } }
assert.equal(costPeakState(costSkipSettings, costInstant).inPeak, false)
assert.equal(costPeakState(costSkipSettings, costInstant).reason, 'skip-date')
const costNoPeakSettings = { candidates: [] }
assert.equal(costPeakState(costNoPeakSettings, costInstant).inPeak, false)
assert.equal(costPeakState(costNoPeakSettings, costInstant).reason, 'no-peak')
assert.equal(costPeakState({ ...costPeakSettings, timezone: 'Mars/Nowhere' }, costInstant).reason, 'invalid-timezone')
assert.equal(costPeakState({ ...costPeakSettings, timezone: 'UTC' }, costInstant).inPeak, false, 'timezone changes the local time')
assert.equal(costRoleTier({}, 'executor'), 3)
assert.equal(costRoleTier({}, 'helper'), 1)
assert.equal(costRoleTier({ roleTiers: { executor: 2, helper: 3 } }, 'executor'), 2)
assert.equal(costRoleTier({ roleTiers: { executor: 9 } }, 'executor'), 3)

const costSwing = {
  enabled: true, timezone: 'Asia/Shanghai', peak: defaultCostPeak(),
  candidates: [
    { alias: 'beta', tier: 1, price: 0.5, peakAware: true },
    { alias: 'gamma', tier: 3, price: 1.5, peakAware: false },
    { alias: 'alpha', tier: 3, price: 1, peakAware: true },
  ], roleTiers: { executor: 3, helper: 1 },
}
const costPeakPreview = costPreview(costSwing, costInstant)
assert.equal(costPeakPreview.enabled, true)
assert.equal(costPeakPreview.peak.inPeak, true)
assert.equal(costPeakPreview.local.time, '10:00')
assert.equal(costPeakPreview.roles.executor.alias, 'gamma', 'peakAware false keeps its base price in peak')
assert.equal(costPeakPreview.roles.executor.effectiveCost, 1.5)
assert.equal(costPeakPreview.roles.executor.basePrice, 1.5)
assert.equal(costPeakPreview.roles.executor.appliedMultiplier, 1)
assert.equal(costPeakPreview.roles.executor.peakAware, false)
assert.equal(costPeakPreview.roles.executor.inPeak, false)
assert.equal(costPeakPreview.roles.executor.candidateIndex, 1)
assert.equal(costPeakPreview.roles.helper.alias, 'beta')
assert.equal(costPeakPreview.roles.helper.effectiveCost, 1)
assert.equal(costPeakPreview.roles.helper.basePrice, 0.5)
assert.equal(costPeakPreview.roles.helper.appliedMultiplier, 2)
assert.equal(costPeakPreview.roles.helper.inPeak, true)
const costNoonPreview = costPreview(costSwing, new Date(Date.UTC(2026, 11, 17, 4, 0)))
assert.equal(costNoonPreview.peak.inPeak, false)
assert.equal(costNoonPreview.roles.executor.alias, 'alpha')
assert.equal(costNoonPreview.roles.executor.effectiveCost, 1)
assert.equal(costNoonPreview.roles.executor.appliedMultiplier, 1)
assert.equal(costNoonPreview.roles.helper.alias, 'beta')
assert.equal(costNoonPreview.roles.helper.effectiveCost, 0.5)
const costSwingNoPeak = { ...costSwing }; delete costSwingNoPeak.peak
const costNoPeakPreview = costPreview(costSwingNoPeak, costInstant)
assert.equal(costNoPeakPreview.peak.reason, 'no-peak')
assert.equal(costNoPeakPreview.roles.executor.alias, 'alpha')
assert.equal(costNoPeakPreview.roles.executor.effectiveCost, 1)
assert.equal(costNoPeakPreview.roles.helper.effectiveCost, 0.5)
const costDisabledPreview = costPreview({ ...costSwing, enabled: false }, costInstant)
assert.equal(costDisabledPreview.enabled, false)
assert.equal(costDisabledPreview.roles.executor, null)
assert.equal(costDisabledPreview.roles.helper, null)
assert.equal(costDisabledPreview.peak.inPeak, true, 'peak state is still reported while disabled')
const costTierPreview = costPreview({ ...costSwing, roleTiers: { executor: 3, helper: 2 } }, costInstant)
assert.equal(costTierPreview.roles.helper.alias, 'gamma', 'helper minimum tier excludes tier-1 candidates')
assert.equal(costTierPreview.roles.helper.effectiveCost, 1.5)
const costTieA = { enabled: true, timezone: 'Asia/Shanghai', peak: defaultCostPeak(), candidates: [{ alias: 'gamma', tier: 3, price: 1, peakAware: true }, { alias: 'alpha', tier: 3, price: 2, peakAware: false }], roleTiers: { executor: 3, helper: 1 } }
assert.equal(costPreview(costTieA, costInstant).roles.executor.alias, 'gamma', 'equal effective cost keeps candidate order')
assert.equal(costPreview(costTieA, costInstant).roles.executor.effectiveCost, 2)
const costTieB = { ...costTieA, candidates: [costTieA.candidates[1], costTieA.candidates[0]] }
assert.equal(costPreview(costTieB, costInstant).roles.executor.alias, 'alpha', 'equal effective cost prefers the earlier candidate')
const costNoEligible = costPreview({ ...costSwing, candidates: [{ alias: 'beta', tier: 1, price: 0.5, peakAware: false }] }, costInstant)
assert.equal(costNoEligible.roles.executor, null)
assert.equal(costNoEligible.roles.helper.alias, 'beta')
const costEmptyCandidates = costPreview({ ...costSwing, candidates: [] }, costInstant)
assert.equal(costEmptyCandidates.roles.executor, null)
assert.equal(costEmptyCandidates.roles.helper, null)
assert.equal(costPreview(null, costInstant).roles.executor, null)
pass('costScheduler defaults, strict/editor validation, import/export normalization and timezone peak previews match the backend contract')

// 2e. Cost routing UI wiring and draft gating
const costTabMatch = client.match(/const tabs = \[[^\n]+\]/)
assert.ok(costTabMatch, 'tab list must exist in the built client for cost ordering')
const costTabs = costTabMatch[0]
const costTabAt = costTabs.indexOf("['cost', t('nav.cost')]")
assert.ok(costTabAt > costTabs.indexOf("['guard', t('nav.guard')]") && costTabAt < costTabs.indexOf("['diagnostics'"), 'cost tab must sit between Quota guard and Diagnostics')
for (const wiring of [
  "if (page === 'cost') return h(Cost, { draft, t, change, check: costCheckResult })",
  "function Cost({ draft, t, change, check }) {",
  "c.costScheduler = defaultCostScheduler()",
  "t('cost.enable')",
  "validateCostScheduler(draft.costScheduler, draft.models, { allowNumericText: true })",
  "const costInvalid = !!(costCheckResult && !costCheckResult.ok)",
  "canSaveDraft = canSave && dirty && !busyKey && !costInvalid",
  "runState.kind !== 'applied') && !costInvalid",
  "function normalizeCostDraftForSubmit() {",
  "const costState = normalizeCostDraftForSubmit()",
  "if (!costState.ok) { report(t('cost.invalidBeforeSubmit'), true); return }",
  "next.costScheduler = checked.settings",
  "costPreview(settings, Date.now())",
  "t('cost.previewPeakActive', { multiplier: fmt(preview.peak.multiplier) })",
  "'cost.previewRoleExecutor'",
  "'cost.previewRoleHelper'",
  "t('cost.previewNoCandidate')",
  "t('cost.previewDisabled')",
  "t('cost.previewUnavailable')",
  "t('cost.candidatesEmpty')",
  "t('cost.addCandidate')",
  "t('cost.moveUp')",
  "t('cost.moveDown')",
  "t('cost.remove')",
  "t('cost.candidateAliasAria', { index: index + 1 })",
  "t('cost.weekday.' + day)",
  "t('cost.peakReason.' + preview.peak.reason)",
  "t('cost.error.' + item.code)",
  "t('cost.fixBeforeSubmit')",
  "cost.candidates.push({ alias, tier: 1, price: 0, peakAware: false })",
  "const costCheckResult = draft && draft.costScheduler ? validateCostScheduler(draft.costScheduler, draft.models, { allowNumericText: true }) : null",
]) assert.equal(client.includes(wiring), true, 'missing cost UI wiring: ' + wiring)
pass('cost routing tab, default-enable action, validated draft gating and static preview are wired into the panel')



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
const guardDefaultSettings = { enabled: true, reserve5hPercent: 5, reserve7dPercent: 5, quotasPath: '~/.config/magpie/quotas.json' }
const guardEditable = guardFormFromSettings(guardDefaultSettings)
assert.deepEqual(guardEditable, { enabled: true, reserve5hPercent: '5', reserve7dPercent: '5', quotasPath: '~/.config/magpie/quotas.json' }, 'guard defaults must be enabled 5%/5% at the default Magpie path')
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
assert.deepEqual(Object.keys(guardPayload.settings).sort(), ['enabled', 'quotasPath', 'reserve5hPercent', 'reserve7dPercent'], 'guardSave settings must have exactly the four backend fields')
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
  accounts: [{ email: 'user@example.com' }],
  apiKey: 'sk-abcdefghijklmnop',
  fileText: 'raw secret file text',
}
const guardView = guardSnapshotView(guardRaw)
assert.deepEqual(Object.keys(guardView).sort(), ['canSave', 'fallback', 'guardedProviders', 'issue', 'lastSwitch', 'pressure', 'revision', 'settings', 'status'], 'guard snapshot must be projected to allow-listed fields only')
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
const guardUpdatedRaw = { ...guardRaw, revision: 'guard-rev-8', settings: { ...guardDefaultSettings, reserve5hPercent: 12, enabled: false }, pressure: null, status: 'disabled', lastSwitch: null }
const guardAfterSave = mergeGuardSnapshot(guardReadData, guardUpdatedRaw)
assert.equal(guardAfterSave.revision, guardReadData.revision)
assert.equal(guardAfterSave.config, guardReadData.config, 'saving guard settings must leave the model draft/config path untouched')
assert.equal(guardAfterSave.quotaGuard.revision, 'guard-rev-8')
assert.equal(guardAfterSave.quotaGuard.settings.reserve5hPercent, 12)
assert.equal(guardAfterSave.quotaGuard.status, 'disabled')
assert.equal(guardAfterSave.quotaGuard.canSave, true)
assert.equal(guardAfterSave.quotaGuard.lastSwitch, null)
assert.equal(stableStringify(guardAfterSave.config), guardDraftSignature)
assert.deepEqual(guardFormFromSettings(guardAfterSave.quotaGuard.settings), { enabled: false, reserve5hPercent: '12', reserve7dPercent: '5', quotasPath: '~/.config/magpie/quotas.json' })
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
  "snapshot(reset, reset)",
  "snapshot(true, false)",
  "if (!dirty && !guardDirty) return undefined",
  "[dirty, guardDirty]",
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
  const errorCodes = ['tooLarge', 'invalidJson', 'invalidShape', 'invalidVersion', 'invalidType', 'missingKey', 'missingModels', 'missingModes', 'limitExceeded', 'invalidAlias', 'invalidModeId', 'invalidValue', 'danglingReference', 'missingExecutor', 'reviewDelegation', 'credentials', 'unknownKey', 'unverified', 'invalidBackup']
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
for (const phrase of ['可选的 Magpie Codex 配额守卫', '默认启用', '5%', '不读取凭据', '不修改 Magpie', '不会自动升级回 GPT', '只读']) assert.equal(guardDictZh['guard.intro'].includes(phrase), true, 'zh intro missing ' + phrase)
for (const phrase of ['optional Magpie Codex quota guard', 'enabled by default', '5%', 'does not read credentials', 'modify Magpie', 'automatically upgrade back to GPT', 'read-only']) assert.equal(guardDictEn['guard.intro'].includes(phrase), true, 'en intro missing ' + phrase)
for (const phrase of ['仅对此插件管理的 relay 预设', 'guardedProviders', 'codex/', 'magpie-responses', 'magpie', '备选位', '优先按备选链接替', '未配置备选', 'deepseek-account / deepseek-flash / high']) assert.equal(guardDictZh['guard.scope'].includes(phrase), true, 'zh scope missing ' + phrase)
for (const phrase of ['relay presets managed by this plugin', 'guardedProviders', 'codex/', 'magpie-responses', 'magpie', 'backup models', 'prefers that backup chain', 'without backups', 'deepseek-account / deepseek-flash / high']) assert.equal(guardDictEn['guard.scope'].includes(phrase), true, 'en scope missing ' + phrase)
assert.equal(guardDictZh['guard.scope'].includes('回退目标固定为'), false, 'old fixed fallback copy must be gone')
assert.equal(guardDictEn['guard.scope'].includes('fallback target is fixed'), false, 'old fixed fallback copy must be gone')
assert.equal(guardDictZh['guard.fallbackTitle'], '默认兜底（未配置备选时）')
assert.equal(guardDictEn['guard.fallbackTitle'], 'Default fallback (when no backups are configured)')
for (const phrase of ['held', 'QUOTA', 'ACCOUNT_QUOTA', '不按阈值回退', '文件缺失或无效', '备选接替仅在配额守卫启用时生效', '关闭守卫不会自动切换', '不会自动切回原模型']) assert.equal(guardDictZh['guard.edges'].includes(phrase), true, 'zh edges missing ' + phrase)
for (const phrase of ['all Codex accounts are held', 'QUOTA', 'ACCOUNT_QUOTA', 'does not trigger threshold fallback', 'missing or invalid', 'Backups apply only while the quota guard is enabled', 'turning the guard off stops automatic switching', 'never automatically switches back to the original model']) assert.equal(guardDictEn['guard.edges'].includes(phrase), true, 'en edges missing ' + phrase)
for (const phrase of ['立即生效', '保存并应用', '模型草稿']) assert.equal(guardDictZh['guard.immediate'].includes(phrase), true, 'zh immediate missing ' + phrase)
for (const phrase of ['takes effect immediately', 'Save & apply', 'model draft']) assert.equal(guardDictEn['guard.immediate'].includes(phrase), true, 'en immediate missing ' + phrase)
for (const phrase of ['手动切回 GPT', '新建会话', '仍会接受守卫检查']) assert.equal(guardDictZh['guard.afterFallback'].includes(phrase), true, 'zh after-fallback missing ' + phrase)
for (const phrase of ['manually switch back to GPT', 'new session', 'still checked by the guard']) assert.equal(guardDictEn['guard.afterFallback'].includes(phrase), true, 'en after-fallback missing ' + phrase)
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

// 7. Bilingual backup copy: slot labels, None option, guard-driven takeover, default fallback and validation text
for (const keyName of ['flow.backupLabel', 'flow.backupNone', 'flow.backupAria', 'flow.backupPickFirst', 'flow.backupsLabel', 'flow.backupsHelpTitle', 'flow.backupsHelpGuard', 'flow.backupsHelpFallback', 'flow.backupsHelpLimits', 'import.error.invalidBackup']) {
  assert.ok(guardDictZh[keyName], 'missing zh backup key ' + keyName)
  assert.ok(guardDictEn[keyName], 'missing en backup key ' + keyName)
}
assert.equal(guardDictZh['flow.backupLabel'], '备选 {index}')
assert.equal(guardDictEn['flow.backupLabel'], 'Backup {index}')
assert.equal(guardDictZh['flow.backupNone'], '不使用')
assert.equal(guardDictEn['flow.backupNone'], 'None')
assert.ok(guardDictZh['flow.backupAria'].includes('{title}') && guardDictZh['flow.backupAria'].includes('{index}'))
assert.ok(guardDictEn['flow.backupAria'].includes('{title}') && guardDictEn['flow.backupAria'].includes('{index}'))
assert.ok(guardDictZh['flow.backupPickFirst'].includes('备选 1') && guardDictEn['flow.backupPickFirst'].includes('Backup 1'))
for (const phrase of ['配额守卫启用', '保留阈值', 'QUOTA', 'ACCOUNT_QUOTA', '按备选 1、备选 2 的顺序', '直接 API 无法在请求前读取余额', '下一轮或后续步骤']) assert.equal(guardDictZh['flow.backupsHelpGuard'].includes(phrase), true, 'zh backup guard help missing ' + phrase)
for (const phrase of ['quota guard is enabled', 'reserve threshold', 'QUOTA', 'ACCOUNT_QUOTA', 'Backup 1, then Backup 2', 'cannot read balances before a request', 'next turn or later steps']) assert.equal(guardDictEn['flow.backupsHelpGuard'].includes(phrase), true, 'en backup guard help missing ' + phrase)
for (const phrase of ['不再自动追加默认 DeepSeek 兜底', '未配置备选时维持原来的默认兜底']) assert.equal(guardDictZh['flow.backupsHelpFallback'].includes(phrase), true, 'zh backup fallback help missing ' + phrase)
for (const phrase of ['default DeepSeek fallback', 'without backups', 'previous default fallback remains']) assert.equal(guardDictEn['flow.backupsHelpFallback'].includes(phrase), true, 'en backup fallback help missing ' + phrase)
for (const phrase of ['最多两个备选', '不能与主模型相同或互相重复', '只能为已配置的角色槽设置', '备选的路由（provider/model/reasoningEffort）不能与该槽主模型或更早的备选相同', '即使别名不同也不行', '主执行与助手的主路由相同时', '备选链必须一致', '关闭配额守卫后不会自动切换', '不会自动切回原模型']) assert.equal(guardDictZh['flow.backupsHelpLimits'].includes(phrase), true, 'zh backup limits help missing ' + phrase)
for (const phrase of ['up to two backups', 'differ from the primary and from each other', 'configured role slot', 'route (provider/model/reasoningEffort) must differ from its slot primary and from earlier backups', 'even when the alias differs', 'executor and helper share the same primary route', 'backup lists must match', 'Turning the quota guard off stops automatic switching', 'never restored automatically']) assert.equal(guardDictEn['flow.backupsHelpLimits'].includes(phrase), true, 'en backup limits help missing ' + phrase)
for (const phrase of ['{path}', '最多 2 个', '互不重复', '备选路由不能与该槽主模型或更早的备选相同', '即使别名不同', '主执行与助手主路由相同时']) assert.equal(guardDictZh['import.error.invalidBackup'].includes(phrase), true, 'zh invalidBackup message missing ' + phrase)
for (const phrase of ['{path}', 'at most two', 'distinct', 'backup route must differ from its slot primary and earlier backups', 'even with a different alias', 'backup lists must match']) assert.equal(guardDictEn['import.error.invalidBackup'].includes(phrase), true, 'en invalidBackup message missing ' + phrase)
assert.equal(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test([guardDictZh['flow.backupsHelpGuard'], guardDictEn['flow.backupsHelpGuard'], guardDictZh['import.error.invalidBackup'], guardDictEn['import.error.invalidBackup']].join('\n')), false)
pass('bilingual backup copy covers slot labels, None option, guard-dependent takeover, default fallback and validation text')

// 8. Bilingual cost routing copy: labels, validation errors, preview states and disclaimers
for (const keyName of ['nav.cost', 'cost.heading', 'cost.badgeEnabled', 'cost.badgeDisabled', 'cost.emptyTitle', 'cost.emptyBody', 'cost.enable', 'cost.intro', 'cost.roleScope', 'cost.costExplanation', 'cost.runtimeNote', 'cost.settingsTitle', 'cost.enabled', 'cost.enabledOn', 'cost.enabledOff', 'cost.enabledHint', 'cost.timezone', 'cost.timezoneAria', 'cost.timezoneHint', 'cost.roleTiers.executor', 'cost.roleTiers.helper', 'cost.roleTierHint', 'cost.tier1', 'cost.tier2', 'cost.tier3', 'cost.peakTitle', 'cost.peakMissing', 'cost.addPeak', 'cost.weekdays', 'cost.weekdaysHint', 'cost.windows', 'cost.windowsHint', 'cost.windowStart', 'cost.windowEnd', 'cost.windowAriaStart', 'cost.windowAriaEnd', 'cost.addWindow', 'cost.removeWindow', 'cost.remove', 'cost.multiplier', 'cost.multiplierHint', 'cost.skipDates', 'cost.skipDatesPlaceholder', 'cost.skipDatesHint', 'cost.candidatesTitle', 'cost.candidateCount', 'cost.candidatesHint', 'cost.candidatesEmpty', 'cost.candidateLabel', 'cost.candidateAlias', 'cost.candidateAliasAria', 'cost.candidateTier', 'cost.candidateTierAria', 'cost.candidatePrice', 'cost.candidatePriceAria', 'cost.peakAware', 'cost.peakAwareOn', 'cost.peakAwareOff', 'cost.peakAwareHint', 'cost.chooseAlias', 'cost.invalidAliasOption', 'cost.aliasMissingHint', 'cost.addCandidate', 'cost.addLimit', 'cost.addNoAlias', 'cost.moveUp', 'cost.moveDown', 'cost.previewTitle', 'cost.previewNow', 'cost.previewPeakActive', 'cost.previewPeakInactive', 'cost.previewDisabled', 'cost.previewRoleExecutor', 'cost.previewRoleHelper', 'cost.previewRoleTier', 'cost.previewChoice', 'cost.previewEffective', 'cost.previewDetail', 'cost.previewNoCandidate', 'cost.previewUnavailable', 'cost.previewDisclaimer', 'cost.invalidBeforeSubmit', 'cost.fixBeforeSubmit', 'import.error.invalidCostScheduler']) {
  assert.ok(guardDictZh[keyName], 'missing zh cost key ' + keyName)
  assert.ok(guardDictEn[keyName], 'missing en cost key ' + keyName)
}
for (let day = 1; day <= 7; day += 1) {
  assert.ok(guardDictZh['cost.weekday.' + day] && guardDictEn['cost.weekday.' + day], 'missing cost weekday ' + day)
}
for (const code of ['object', 'unknownField', 'boolean', 'required', 'array', 'limit', 'alias', 'duplicateAlias', 'tier', 'number', 'price', 'timezone', 'weekday', 'time', 'windowOrder', 'multiplier', 'date']) {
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
for (const phrase of ['有效成本单位 / 每百万 token', '不读取真实账单']) assert.equal(guardDictZh['cost.intro'].includes(phrase), true, 'zh cost intro missing ' + phrase)
for (const phrase of ['effective cost units per million tokens', 'does not read actual billing']) assert.equal(guardDictEn['cost.intro'].includes(phrase), true, 'en cost intro missing ' + phrase)
for (const phrase of ['execute', 'executor', 'helper', 'lead/review', 'critic']) assert.equal(guardDictZh['cost.roleScope'].includes(phrase), true, 'zh cost scope missing ' + phrase)
for (const phrase of ['executor tier', 'helper tier', 'lead/review', 'critic']) assert.equal(guardDictEn['cost.roleScope'].includes(phrase), true, 'en cost scope missing ' + phrase)
for (const phrase of ['最低档位', '峰时窗口', '跳过日期', '峰时倍率', '有效成本最低', '同价按候选顺序']) assert.equal(guardDictZh['cost.costExplanation'].includes(phrase), true, 'zh cost explanation missing ' + phrase)
for (const phrase of ['minimum tier', 'peak window', 'skip date', 'peak multiplier', 'lowest effective cost', 'candidate order breaking ties']) assert.equal(guardDictEn['cost.costExplanation'].includes(phrase), true, 'en cost explanation missing ' + phrase)
for (const phrase of ['新 agent 创建', '手工选择模型或配额守卫回退后不会抢回', '模型草稿', '校验并保存或应用', '关闭时保留配置但不调度']) assert.equal(guardDictZh['cost.runtimeNote'].includes(phrase), true, 'zh cost runtime note missing ' + phrase)
for (const phrase of ['new agent is created', 'quota guard fallbacks are not taken back', 'model draft', 'require validation and save or apply', 'turning it off keeps the configuration']) assert.equal(guardDictEn['cost.runtimeNote'].includes(phrase), true, 'en cost runtime note missing ' + phrase)
for (const phrase of ['Asia/Shanghai', '09:00–12:00', '14:00–18:00', '倍率 2']) assert.equal(guardDictZh['cost.emptyBody'].includes(phrase), true, 'zh cost empty body missing ' + phrase)
for (const phrase of ['Asia/Shanghai', '09:00–12:00', '14:00–18:00', 'multiplier 2']) assert.equal(guardDictEn['cost.emptyBody'].includes(phrase), true, 'en cost empty body missing ' + phrase)
for (const phrase of ['不会自动计时', '不是真实货币', '不代表真实账单']) assert.equal(guardDictZh['cost.previewDisclaimer'].includes(phrase), true, 'zh cost preview disclaimer missing ' + phrase)
for (const phrase of ['does not tick automatically', 'not real currency', 'actual billing']) assert.equal(guardDictEn['cost.previewDisclaimer'].includes(phrase), true, 'en cost preview disclaimer missing ' + phrase)
for (const [name, holder] of [['{date}', 'cost.previewNow'], ['{weekday}', 'cost.previewNow'], ['{time}', 'cost.previewNow'], ['{timezone}', 'cost.previewNow'], ['{multiplier}', 'cost.previewPeakActive'], ['{alias}', 'cost.previewChoice'], ['{cost}', 'cost.previewEffective'], ['{tier}', 'cost.previewDetail'], ['{basePrice}', 'cost.previewDetail'], ['{multiplier}', 'cost.previewDetail'], ['{count}', 'cost.candidateCount'], ['{alias}', 'cost.invalidAliasOption'], ['{index}', 'cost.candidateLabel'], ['{tier}', 'cost.previewRoleTier']]) {
  assert.ok(guardDictZh[holder].includes(name), 'zh ' + holder + ' missing ' + name)
  assert.ok(guardDictEn[holder].includes(name), 'en ' + holder + ' missing ' + name)
}
assert.ok(guardDictZh['cost.invalidBeforeSubmit'].includes('成本调度'))
assert.ok(guardDictEn['cost.invalidBeforeSubmit'].includes('Cost routing'))
assert.ok(guardDictZh['import.error.invalidCostScheduler'].includes('{path}') && guardDictZh['import.error.invalidCostScheduler'].includes('成本调度'))
assert.ok(guardDictEn['import.error.invalidCostScheduler'].includes('{path}') && guardDictEn['import.error.invalidCostScheduler'].includes('cost routing'))
pass('bilingual cost routing copy covers defaults, labeled fields, validation errors, peak reasons, preview roles and billing disclaimers')
console.log('PASS  ' + checks + ' test groups passed (offline, Node built-ins only)')
