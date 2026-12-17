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
  const errorCodes = ['tooLarge', 'invalidJson', 'invalidShape', 'invalidVersion', 'invalidType', 'missingKey', 'missingModels', 'missingModes', 'limitExceeded', 'invalidAlias', 'invalidModeId', 'invalidValue', 'danglingReference', 'missingExecutor', 'reviewDelegation', 'credentials', 'unknownKey', 'unverified']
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

console.log('PASS  ' + checks + ' test groups passed (offline, Node built-ins only)')
