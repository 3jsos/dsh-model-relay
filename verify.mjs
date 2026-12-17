import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.dirname(fileURLToPath(import.meta.url))
process.chdir(root)
const absolute = (relative) => path.join(root, relative)
const readText = (relative) => fs.readFileSync(absolute(relative), 'utf8')
const readJson = (relative) => JSON.parse(readText(relative))
let passed = 0
const pass = (message) => {
  passed += 1
  process.stdout.write(`PASS  ${message}\n`)
}

const requiredFiles = [
  '.gitattributes',
  '.gitignore',
  '.github/workflows/check.yml',
  '.github/workflows/release.yml',
  'CHANGELOG.md',
  'LICENSE',
  'README.md',
  'SECURITY.md',
  'build.mjs',
  'cli.mjs',
  'client.js',
  'cordis.patch.yml',
  'docs/PROVIDERS.md',
  'docs/RELEASE.md',
  'docs/RETROSPECTIVE.md',
  'examples/relay.json',
  'icon.svg',
  'index.js',
  'lib/quota-guard.js',
  'lib/cost-guard.js',
  'lib/cost-router.js',
  'locale/en.json',
  'locale/zh.json',
  'package.json',
  'skills/model-relay-config/SKILL.md',
  'test/quota-guard.test.mjs',
  'test/cost-guard.test.mjs',
  'test/cost-router.test.mjs',
  'tools/package.mjs',
  'verify.mjs',
]
for (const relative of requiredFiles) {
  const stat = fs.statSync(absolute(relative), { throwIfNoEntry: false })
  assert.ok(stat && stat.isFile(), `missing required file: ${relative}`)
}
const libFiles = fs.readdirSync(absolute('lib'), { withFileTypes: true })
  .filter((entry) => entry.isFile() && /\.(?:js|mjs)$/.test(entry.name))
assert.ok(libFiles.length > 0, 'lib/ must contain JavaScript runtime modules')
assert.ok(libFiles.some((entry) => entry.name === 'quota-guard.js'), 'lib/ must include the quota guard runtime')
assert.ok(libFiles.some((entry) => entry.name === 'cost-guard.js'), 'lib/ must include the cost guard runtime')
assert.ok(libFiles.some((entry) => entry.name === 'cost-router.js'), 'lib/ must include the cost router runtime')
pass('required repository and runtime files are present')

// Manifest contract. Keep npm publication disabled and runtime dependencies at zero.
const pkg = readJson('package.json')
assert.equal(pkg.name, 'dsh-model-relay')
assert.match(pkg.version, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/)
assert.equal(pkg.private, true, 'private: true must block npm publication')
assert.equal(pkg.license, 'MIT')
assert.equal(pkg.type, 'module')
assert.equal(pkg.main, './index.js')
assert.deepEqual(pkg.engines, { dsh: '^0.3.0-rc.3', node: '>=22' })
const expectedExports = {
  '.': './index.js',
  './client': './client.js',
  './icon': './icon.svg',
  './locale/*.json': './locale/*.json',
  './cordis.patch.yml': './cordis.patch.yml',
  './package.json': './package.json',
}
for (const [key, value] of Object.entries(expectedExports)) {
  assert.equal(pkg.exports?.[key], value, `exports[${JSON.stringify(key)}]`)
}
const expectedFiles = [
  'index.js',
  'lib',
  'client.js',
  'locale/*.json',
  'icon.svg',
  'cordis.patch.yml',
  'README.md',
  'SECURITY.md',
  'LICENSE',
  'docs/PROVIDERS.md',
  'docs/RELEASE.md',
  'docs/RETROSPECTIVE.md',
  'examples/relay.json',
  'skills/model-relay-config/SKILL.md',
  'cli.mjs',
]
for (const entry of expectedFiles) assert.ok(pkg.files?.includes(entry), `package.json files must include ${entry}`)
assert.ok(!pkg.files.some((entry) => entry === 'tools' || entry.startsWith('tools/') || entry.includes('check-desktop')), 'package.json files must exclude optional tools/check-desktop.* helpers')
for (const key of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies', 'bundledDependencies', 'bundleDependencies']) {
  assert.ok(!pkg[key] || Object.keys(pkg[key]).length === 0, `package must not declare ${key}`)
}
for (const hook of ['preinstall', 'install', 'postinstall', 'prepare', 'prepack', 'postpack', 'prepublish', 'prepublishOnly', 'publish']) {
  assert.ok(!(hook in (pkg.scripts || {})), `package must not define lifecycle script ${hook}`)
}
assert.equal(pkg.scripts?.build, 'node build.mjs')
assert.equal(pkg.scripts?.test, 'node verify.mjs')
assert.equal(pkg.scripts?.check, 'node cli.mjs check')
assert.deepEqual(pkg.dsh, {
  bundle: { patch: './cordis.patch.yml' },
  client: {
    platform: 'web',
    immediately: true,
    inject: [
      '@deepseek-ai/dsh-client-ui-layout',
      '@deepseek-ai/dsh-client-connection',
      '@deepseek-ai/dsh-client-ui-sidebar',
    ],
  },
})
const patch = readJson('cordis.patch.yml')
assert.deepEqual(patch, [{ insert: [{ id: 'dsh-model-relay:center', name: 'dsh-model-relay' }] }])
assert.ok(readText('README.md').trim().length > 0, 'README.md must not be empty')
const license = readText('LICENSE')
assert.ok(license.startsWith('MIT License\n'), 'LICENSE must be the standard MIT license')
assert.ok(license.includes('Copyright (c) 2026 Model Relay contributors'), 'LICENSE copyright line')
assert.ok(readText('skills/model-relay-config/SKILL.md').trim().length > 0, 'skill must not be empty')
const example = readJson('examples/relay.json')
assert.equal(example.version, 1)
assert.ok(readText('cli.mjs').trim().length > 0)
const changelogText = readText('CHANGELOG.md')
assert.ok(changelogText.includes(`## [${pkg.version}]`), 'CHANGELOG must document the package version')
assert.ok(changelogText.includes('成本护栏') && changelogText.includes('costScheduler'), 'CHANGELOG must document the cost guard and costScheduler')
assert.ok(changelogText.includes('Breaking Changes') && changelogText.includes('models.<alias>.candidates'), 'CHANGELOG must document the beta.5 candidate schema break')
assert.ok(changelogText.includes('React child') && changelogText.includes('严格渲染回归测试'), 'CHANGELOG must document the beta.7 blank-render regression and strict render test')
assert.ok(changelogText.includes('runtime.legacy') && changelogText.includes('telemetry.router') && changelogText.includes('telemetry.guard') && changelogText.includes('parentSession'), 'CHANGELOG must document beta.8 coexistence, telemetry, and parentSession normalization')
for (const historical of ['1.0.0-beta.1', '1.0.0-beta.2', '1.0.0-beta.3', '1.0.0-beta.4', '1.0.0-beta.5', '1.0.0-beta.6', '1.0.0-beta.7']) {
  assert.ok(changelogText.includes(`## [${historical}]`), `CHANGELOG must retain the ${historical} history entry`)
}
const releaseGuide = readText('docs/RELEASE.md')
const releaseTag = `v${pkg.version}`
assert.ok(releaseGuide.includes('`' + releaseTag + '`'), 'docs/RELEASE.md must document the current tag')
assert.ok(releaseGuide.includes(`dsh-model-relay-${pkg.version}.tgz`), 'docs/RELEASE.md must document the current archive name')
assert.ok(releaseGuide.includes(`dsh-model-relay-${pkg.version}.tgz.sha256`), 'docs/RELEASE.md must document the current checksum name')
for (const historical of ['v1.0.0-beta.1', 'v1.0.0-beta.2', 'v1.0.0-beta.3', 'v1.0.0-beta.4', 'v1.0.0-beta.5', 'v1.0.0-beta.6', 'v1.0.0-beta.7']) {
  assert.ok(releaseGuide.includes(historical), `docs/RELEASE.md must preserve historical tag ${historical}`)
}
assert.ok(releaseGuide.includes('候选编辑器') && releaseGuide.includes('模型别名'), 'docs/RELEASE.md must cover per-alias candidate editor manual acceptance')
assert.ok(releaseGuide.includes('models.<alias>.candidates'), 'docs/RELEASE.md must document the new per-alias candidate schema')
assert.ok(releaseGuide.includes('RATE_LIMIT') && releaseGuide.includes('ACCOUNT_QUOTA'), 'docs/RELEASE.md must document backup trigger boundaries')
assert.ok(releaseGuide.includes('成本护栏') && releaseGuide.includes('成本调度'), 'docs/RELEASE.md must cover cost guard and cost scheduler acceptance')
assert.ok(releaseGuide.includes('costScheduler') && releaseGuide.includes('有效成本'), 'docs/RELEASE.md must describe costScheduler and effective cost')
assert.ok(releaseGuide.includes('三步进度提示') && releaseGuide.includes('设为主模型') && releaseGuide.includes('添加备选') && releaseGuide.includes('分时成本设置（可选）') && releaseGuide.includes('新会话生效'), 'docs/RELEASE.md must cover beta.6 usability manual acceptance')
assert.ok(releaseGuide.includes('打开空白回归') && releaseGuide.includes('严格渲染回归测试'), 'docs/RELEASE.md must cover beta.7 blank-render regression and strict render test')
assert.ok(releaseGuide.includes('旧新插件共存') && releaseGuide.includes('telemetry.router') && releaseGuide.includes('telemetry.guard') && releaseGuide.includes('稳定行状态'), 'docs/RELEASE.md must cover beta.8 coexistence, telemetry, and stable-key manual acceptance')
const readmeText = readText('README.md')
assert.ok(readmeText.includes('`v' + pkg.version + '`'), 'README.md must document the current version')
assert.ok(readmeText.includes(`dsh-model-relay-${pkg.version}.tgz`), 'README.md must document the current archive name')
const securityText = readText('SECURITY.md')
assert.ok(securityText.includes('`v' + pkg.version + '`'), 'SECURITY.md must document the target version')
const skillText = readText('skills/model-relay-config/SKILL.md')
for (const field of ['candidates', 'tier', 'price', 'peakAware']) {
  assert.ok(skillText.includes(field), `config skill must describe per-alias candidate field ${field}`)
}
// Every Markdown guide linked from README must exist and ship in the package.
const readmeDocs = [...new Set([...readText('README.md').matchAll(/\]\((?:\.\/)?([^)#\s]+\.md)(?:#[^)]*)?\)/g)].map((match) => match[1]))]
  .filter((link) => !/^[a-z][a-z0-9+.-]*:/i.test(link))
for (const relative of readmeDocs) {
  assert.ok(!relative.startsWith('/') && !relative.split('/').includes('..'), `README link must stay inside the package: ${relative}`)
  const stat = fs.statSync(absolute(relative), { throwIfNoEntry: false })
  assert.ok(stat && stat.isFile() && stat.size > 0, `README-linked document must exist and be nonempty: ${relative}`)
  assert.ok(pkg.files.includes(relative), `package.json files must include README-linked document ${relative}`)
}
pass('manifest, zero-dependency/no-install-hooks, bundle patch, example, and package inclusion contract')

// Host display resources must be readable before activation.
for (const locale of ['en', 'zh']) {
  const messages = readJson(`locale/${locale}.json`)
  assert.ok(messages.meta && typeof messages.meta.title === 'string' && messages.meta.title.trim(), `${locale} meta.title`)
  assert.ok(typeof messages.meta.description === 'string' && messages.meta.description.trim(), `${locale} meta.description`)
}
const icon = readText('icon.svg')
const iconSize = fs.statSync(absolute('icon.svg')).size
assert.ok(iconSize > 0 && iconSize <= 256 * 1024, 'icon.svg must be nonempty and at most 256 KiB')
assert.match(icon, /<svg\b/i)
assert.match(icon, /<\/svg>/i)
pass('bilingual locale metadata, example JSON, and icon resource checks')

// The quota guard runtime and its defaults are part of the shipped contract.
const quotaGuard = await import(pathToFileURL(absolute('lib/quota-guard.js')).href)
for (const name of ['createQuotaGuard', 'computeQuotaPressure', 'openGuardStore', 'defaultGuardSettings']) {
  assert.equal(typeof quotaGuard[name], 'function', `lib/quota-guard.js must export ${name}()`)
}
assert.deepEqual(quotaGuard.defaultGuardSettings(), {
  enabled: true,
  reserve5hPercent: 5,
  reserve7dPercent: 5,
  quotasPath: '~/.config/magpie/quotas.json',
})
assert.deepEqual([...quotaGuard.GUARDED_PROVIDERS].sort(), ['magpie', 'magpie-responses'])
assert.deepEqual({ ...quotaGuard.GUARD_FALLBACK }, { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' })
pass('quota guard runtime loads in-process with 5% defaults, guarded providers, and fixed fallback')

// Per-alias model candidates are compiled in order and keep legacy shorthand configs unchanged.
const compileModule = await import(pathToFileURL(absolute('lib/compile.mjs')).href)
const exampleConfig = readJson('examples/relay.json')
const cloneExample = () => JSON.parse(JSON.stringify(exampleConfig))
const compiledExample = compileModule.compile(cloneExample())[0].insert[0].config.routes
for (const presetId of ['relay-quality', 'relay-fast', 'relay-review', 'relay-worker', 'relay-critic']) {
  const route = compiledExample[presetId]
  for (const field of ['primaryBackups', 'targetBackups', 'primaryCandidates', 'targetCandidates']) {
    assert.equal(Object.hasOwn(route, field), false, 'default shorthand example must not add ' + field + ' to ' + presetId)
  }
}
const candidateWorker = [
  { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high', tier: 3, price: 0.2 },
  { provider: 'magpie-responses', model: 'codex/gpt-6.2-sol', reasoningEffort: 'low', tier: 2, price: 0.5, peakAware: true },
]
const candidateHelper = [{ provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'low', tier: 1, price: 0 }]
const withCandidates = cloneExample()
withCandidates.models.worker = { candidates: candidateWorker }
withCandidates.models.helper = { candidates: candidateHelper }
const candidateRoutes = compileModule.compile(withCandidates)[0].insert[0].config.routes
const expectedWorkerMeta = [
  { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high', tier: 3, price: 0.2, peakAware: false },
  { provider: 'magpie-responses', model: 'codex/gpt-6.2-sol', reasoningEffort: 'low', tier: 2, price: 0.5, peakAware: true },
]
assert.deepEqual(candidateRoutes['relay-quality'].targetCandidates.relay_execute, expectedWorkerMeta, 'executor target alias candidates must compile normalized metadata')
assert.deepEqual(candidateRoutes['relay-fast'].primaryCandidates, expectedWorkerMeta, 'primary alias candidates must compile normalized metadata')
assert.deepEqual(candidateRoutes['relay-quality'].targets.relay_execute, { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' }, 'route primary/target remains the first candidate selection')
assert.deepEqual(candidateRoutes['relay-fast'].primary, { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' })
assert.deepEqual(candidateRoutes['relay-quality'].targetCandidates.relay_quick, [
  { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'low', tier: 1, price: 0, peakAware: false },
], 'single-item candidates form still emits candidate metadata')
assert.equal(Object.hasOwn(candidateRoutes['relay-quality'], 'primaryCandidates'), false, 'shorthand primary alias has no candidate metadata')
assert.equal(Object.hasOwn(candidateRoutes['relay-quality'].targetCandidates, 'relay_review'), false, 'shorthand reviewer target has no candidate metadata')
const expectCompileConfigError = (mutate, code, pathPart) => {
  const config = cloneExample()
  mutate(config)
  assert.throws(() => compileModule.compile(config), error => error instanceof compileModule.RelayConfigError && error.code === code && (pathPart === undefined || error.path.includes(pathPart)), 'validation must reject with ' + code)
}
for (const field of ['primaryBackups', 'executorBackups', 'helperBackups']) {
  expectCompileConfigError((config) => { config.modes.quality[field] = [] }, 'UNKNOWN_KEY', '$.modes.quality.' + field)
}
expectCompileConfigError((config) => { config.modes.review.reviewerBackups = ['worker'] }, 'UNKNOWN_KEY', '$.modes.review.reviewerBackups')
expectCompileConfigError((config) => { config.models.worker = { candidates: [] } }, 'INVALID_CANDIDATE', '$.models.worker.candidates')
expectCompileConfigError((config) => { config.models.worker = { candidates: [{ provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' }, { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' }] } }, 'INVALID_CANDIDATE', '$.models.worker.candidates[1]')
expectCompileConfigError((config) => { config.models.worker = { candidates: [1, 2, 3, 4].map(index => ({ provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: ['low', 'medium', 'high', 'low'][index - 1] })) } }, 'LIMIT_EXCEEDED', '$.models.worker.candidates')
expectCompileConfigError((config) => { config.models.worker = { provider: 'deepseek-account', model: 'deepseek-flash', candidates: [{ provider: 'deepseek-account', model: 'deepseek-flash' }] } }, 'UNKNOWN_KEY', '$.models.worker.provider')
expectCompileConfigError((config) => { config.models.worker = { candidates: [{ provider: 'deepseek-account', model: 'deepseek-flash', tier: 4 }] } }, 'INVALID_CANDIDATE', '$.models.worker.candidates[0].tier')
expectCompileConfigError((config) => { config.models.worker = { candidates: [{ provider: 'deepseek-account', model: 'deepseek-flash', price: -1 }] } }, 'INVALID_CANDIDATE', '$.models.worker.candidates[0].price')
expectCompileConfigError((config) => { config.costScheduler = { candidates: [] } }, 'UNKNOWN_KEY', '$.costScheduler.candidates')
pass('per-alias model candidate fields compile in order and reject invalid routes, limits, removed backups, and removed global cost candidates')

// Cost guard fixed limits and cost router selection are shipped contracts.
const costGuardModule = await import(pathToFileURL(absolute('lib/cost-guard.js')).href)
assert.equal(typeof costGuardModule.createCostGuard, 'function', 'lib/cost-guard.js must export createCostGuard()')
assert.deepEqual({ ...costGuardModule.COST_GUARD_LIMITS }, {
  subagentMaxSteps: 200,
  maxActiveChildrenPerParent: 3,
  duplicateWindowMs: 600000,
  pendingTtlMs: 15000,
})
const costRouterModule = await import(pathToFileURL(absolute('lib/cost-router.js')).href)
for (const name of ['createCostRouter', 'chooseCandidate', 'isPeakAt']) {
  assert.equal(typeof costRouterModule[name], 'function', 'lib/cost-router.js must export ' + name + '()')
}
const costPolicyProbe = {
  enabled: true,
  timezone: 'UTC',
  roleTiers: { executor: 3, helper: 1 },
  peak: { weekdays: [3], windows: [{ start: '09:00', end: '12:00' }], multiplier: 2 },
}
assert.equal(Object.hasOwn(costPolicyProbe, 'candidates'), false, 'cost policy has no global candidates field')
const costCandidatesProbe = [
  { alias: 'peakAware', tier: 3, price: 0.3, peakAware: true, route: { provider: 'p', model: 'peak' } },
  { alias: 'steadyFirst', tier: 3, price: 0.4, peakAware: false, route: { provider: 'p', model: 'steady-1' } },
  { alias: 'steadySecond', tier: 3, price: 0.4, peakAware: false, route: { provider: 'p', model: 'steady-2' } },
  { alias: 'lowTier', tier: 1, price: 0, route: { provider: 'p', model: 'low' } },
  { alias: 'missingPrice', tier: 3, route: { provider: 'p', model: 'missing-price' } },
]
const costProviders = new Set(['p'])
const peakAt = Date.UTC(2026, 8, 30, 10, 0)
const offPeakAt = Date.UTC(2026, 8, 30, 13, 0)
assert.equal(costRouterModule.isPeakAt(costPolicyProbe, peakAt), true, 'peak window start must be inclusive')
assert.equal(costRouterModule.isPeakAt(costPolicyProbe, Date.UTC(2026, 8, 30, 12, 0)), false, 'peak window end must be exclusive')
assert.equal(costRouterModule.chooseCandidate(costPolicyProbe, 'executor', costCandidatesProbe, costProviders, peakAt).alias, 'steadyFirst', 'equal effective prices keep candidate order within the role alias list')
assert.equal(costRouterModule.chooseCandidate(costPolicyProbe, 'executor', costCandidatesProbe, costProviders, offPeakAt).alias, 'peakAware', 'off-peak uses base effective price')
assert.equal(costRouterModule.chooseCandidate(costPolicyProbe, 'helper', costCandidatesProbe, costProviders, peakAt).alias, 'lowTier', 'helper accepts tier 1 candidates')
assert.equal(costRouterModule.chooseCandidate(costPolicyProbe, 'executor', costCandidatesProbe, new Set(['missing']), peakAt), null, 'unregistered providers are skipped')
assert.equal(costRouterModule.chooseCandidate(costPolicyProbe, 'executor', [{ alias: 'onlyMissingPrice', tier: 3, route: { provider: 'p', model: 'free' } }], costProviders, peakAt), null, 'missing price does not participate in cost selection')
pass('cost guard fixed limits and cost router per-alias peak/tie/role/missing-price selection contract')

// Cost-controlled presets carry fixed compaction/pruner defaults; costScheduler compiles and validates without global candidates.
const compiledInsert = compileModule.compile(cloneExample())[0].insert
assert.equal(Object.hasOwn(compiledInsert[0].config, 'costScheduler'), false, 'legacy/default config must not add costScheduler')
for (const presetId of ['relay-quality', 'relay-fast', 'relay-review', 'relay-worker', 'relay-critic']) {
  const row = compiledInsert.find(candidate => candidate.config && candidate.config.id === presetId)
  assert.ok(row, 'missing compiled preset ' + presetId)
  const group = row.config.plugins.find(entry => entry.id === 'compaction')
  assert.ok(group && group.name === 'cordis:group', presetId + ' must mount the isolated compaction group')
  assert.deepEqual(group.config.find(entry => entry.id === 'compaction-basic')?.config, {
    thresholdRatio: 0.22,
    headroomTokens: 32768,
    retainRatio: 0.1,
    maxTokens: 8192,
    compactionRetries: 1,
    maxOverflowRetries: 1,
  }, presetId + ' compaction defaults')
  assert.deepEqual(group.config.find(entry => entry.id === 'tool-result-pruner')?.config, {
    thresholdChars: 4096,
    headChars: 2048,
    tailChars: 512,
  }, presetId + ' tool-result pruner defaults')
  const prefix = row.config.plugins.find(entry => entry.id === 'persona')?.config.prefix || ''
  assert.ok(prefix.includes('成本纪律'), presetId + ' must include cost discipline')
  for (const token of ['先锁定术语与验收标准', '单测通过不等于', '不凭相似名称', '协作按需', '不空转']) {
    assert.ok(prefix.includes(token), presetId + ' persona must include beta.8 factual discipline token ' + token)
  }
  if (presetId === 'relay-quality' || presetId === 'relay-fast') {
    for (const token of ['wait_agent', 'send_message', '不要反复新启子代理重做同一职责', '真实用户路径', '未验证项']) {
      assert.ok(prefix.includes(token), presetId + ' persona must include collaboration discipline token ' + token)
    }
  } else {
    assert.equal(prefix.includes('wait_agent'), false, presetId + ' must not mention wait_agent')
    assert.equal(prefix.includes('send_message'), false, presetId + ' must not mention send_message')
  }
}
const routerStatsProbe = costRouterModule.createCostRouter({}, { now: () => 123 })
assert.deepEqual(routerStatsProbe.stats(), { counts: { evaluated: 0, changed: 0, kept: 0, unresolvedWorkers: 0 }, recent: [] }, 'cost router stats starts empty')
await routerStatsProbe.dispose()
assert.deepEqual(routerStatsProbe.stats(), { counts: { evaluated: 0, changed: 0, kept: 0, unresolvedWorkers: 0 }, recent: [] }, 'cost router stats clears on dispose')
const guardStatsProbe = costGuardModule.createCostGuard({}, { now: () => 123, runtime: { managedPresetFor: () => null } })
assert.deepEqual(guardStatsProbe.stats(), { limits: { subagentMaxSteps: 200, maxActiveChildrenPerParent: 3, duplicateWindowMs: 600000, pendingTtlMs: 15000 }, counts: { trackedChildren: 0, pendingDelegations: 0, budgetDenied: 0, duplicateDenied: 0, concurrencyDenied: 0 } }, 'cost guard stats exposes limits and zero counters')
await guardStatsProbe.dispose()
assert.deepEqual(guardStatsProbe.stats().counts, { trackedChildren: 0, pendingDelegations: 0, budgetDenied: 0, duplicateDenied: 0, concurrencyDenied: 0 }, 'cost guard counters clear on dispose')
const runtimeSource = readText('lib/runtime.js')
assert.ok(runtimeSource.includes('legacy: legacyInfo(list)'), 'runtime status must expose legacy coexistence hint')
assert.ok(runtimeSource.includes('costAliasFor'), 'runtime must expose candidate alias names for telemetry')
const hostSourceForTelemetry = readText('index.js')
assert.ok(hostSourceForTelemetry.includes('telemetrySnapshot()'), 'host readSnapshot must expose safe telemetry snapshot')
assert.ok(hostSourceForTelemetry.includes('legacySnapshot(status)'), 'host readSnapshot must expose legacy hint')
pass('beta.8 prompt discipline markers, legacy coexistence fields, and in-memory telemetry stats shape')
const costConfig = cloneExample()
costConfig.costScheduler = {
  enabled: true,
  timezone: 'UTC',
  roleTiers: { executor: 2 },
  peak: { weekdays: [3], windows: [{ start: '09:00', end: '12:00' }], multiplier: 2 },
}
costConfig.models.worker = { candidates: [
  { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high', tier: 3, price: 0.6, peakAware: true },
  { provider: 'magpie-responses', model: 'codex/gpt-6.2-sol', reasoningEffort: 'low', tier: 2, price: 0.2 },
] }
const compiledCostConfig = compileModule.compile(costConfig)[0].insert[0].config
const compiledCost = compiledCostConfig.costScheduler
assert.deepEqual(compiledCost, {
  enabled: true,
  timezone: 'UTC',
  roleTiers: { executor: 2, helper: 1 },
  peak: { weekdays: [3], windows: [{ start: '09:00', end: '12:00' }], multiplier: 2 },
})
assert.equal(Object.hasOwn(compiledCost, 'candidates'), false, 'compiled costScheduler must not contain global candidates')
assert.deepEqual(compiledCostConfig.routes['relay-quality'].targetCandidates.relay_execute, [
  { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high', tier: 3, price: 0.6, peakAware: true },
  { provider: 'magpie-responses', model: 'codex/gpt-6.2-sol', reasoningEffort: 'low', tier: 2, price: 0.2, peakAware: false },
], 'cost scheduling metadata comes from the role alias candidates')
const invalidCost = cloneExample()
invalidCost.costScheduler = { timezone: 'Not/AZone' }
assert.throws(() => compileModule.compile(invalidCost), error => error instanceof compileModule.RelayConfigError && error.code === 'INVALID_COST_SCHEDULER', 'invalid costScheduler timezone must be rejected')
const invalidCostWindow = cloneExample()
invalidCostWindow.costScheduler = { peak: { weekdays: [1], windows: [{ start: '12:00', end: '09:00' }], multiplier: 2 } }
assert.throws(() => compileModule.compile(invalidCostWindow), error => error instanceof compileModule.RelayConfigError && error.code === 'INVALID_COST_SCHEDULER', 'invalid costScheduler window must be rejected')
pass('cost-controlled presets mount fixed compaction/pruner defaults and costScheduler compiles safely without global candidates')

// Identity and connection contract shared by Host and Client.
const client = readText('client.js')
const host = readText('index.js')
assert.ok(client.trim().length > 0, 'client.js must contain the built artifact')
assert.ok(!client.includes('\r'), 'client.js must be checked in with LF line endings')
assert.match(client, /window\.__ModuleLoader__\.load\s*\(\s*\{/)
assert.match(client, /\bid\s*:\s*['"]dsh-model-relay['"]/, 'native client module id must be dsh-model-relay')
assert.ok(client.includes('dsh-model-relay:center'), 'client must use page key dsh-model-relay:center')
assert.ok(client.includes('dsh-model-relay-v1'), 'client must use endpoint dsh-model-relay-v1')
assert.ok(host.includes('dsh-model-relay-v1'), 'Host must register endpoint dsh-model-relay-v1')
pass('client module id, page key, Host endpoint, and LF artifact checks')

// Import the build module in this process: Windows sandbox child process creation is EPERM.
// checkClient() is read-only and compares deterministic expected text with client.js.
const buildModule = await import(pathToFileURL(absolute('build.mjs')).href)
assert.equal(typeof buildModule.checkClient, 'function', 'build.mjs must export checkClient()')
const buildResult = await buildModule.checkClient()
assert.ok(buildResult && typeof buildResult === 'object', 'checkClient() must return a result object')
assert.equal(buildResult.ok, true, 'committed client.js is out of sync with its frontend sources')
assert.equal(buildResult.expected, client, 'checkClient().expected must equal committed client.js')
assert.equal(buildResult.actual, client, 'checkClient().actual must equal committed client.js')
pass('committed client.js is byte-identical to deterministic frontend build output')

// Release automation must remain tag-only, least-privilege, local-only, and publish-free.
const checkYml = readText('.github/workflows/check.yml').replaceAll('\r\n', '\n')
const releaseYml = readText('.github/workflows/release.yml').replaceAll('\r\n', '\n')
const packer = readText('tools/package.mjs')
assert.match(checkYml, /ubuntu-latest/)
assert.match(checkYml, /windows-latest/)
for (const workflow of [checkYml, releaseYml]) {
  assert.match(workflow, /uses: actions\/checkout@v6/, 'checkout action must use the Node 24-capable v6 major')
  assert.match(workflow, /uses: actions\/setup-node@v6/, 'setup-node action must use the Node 24-capable v6 major')
  assert.doesNotMatch(workflow, /uses: actions\/(?:checkout|setup-node)@v[0-5](?:\b|\.)/)
}
assert.match(checkYml, /node:\s*\[22\]/)
assert.match(checkYml, /node build\.mjs/)
assert.match(checkYml, /git diff --exit-code -- client\.js/)
assert.match(checkYml, /node verify\.mjs/)
assert.match(checkYml, /node cli\.mjs check/)
assert.match(checkYml, /node tools\/package\.mjs --out dist/)
assert.match(checkYml, /npm pack --ignore-scripts --pack-destination dist/)
assert.match(checkYml, /node tools\/package\.mjs --sha256 --out dist/)
assert.match(checkYml, /permissions:\s*\n\s+contents:\s*read/)
assert.match(releaseYml, /tags:\s*\n\s+-\s+['"]?v\*['"]?/)
assert.doesNotMatch(releaseYml, /(?:workflow_dispatch|pull_request|pull_request_target|schedule)\s*:/)
assert.match(releaseYml, /contents:\s*write/)
assert.doesNotMatch(releaseYml, /write-all/)
assert.match(releaseYml, /--verify-tag/)
assert.match(releaseYml, /node tools\/package\.mjs --tag "\$GITHUB_REF_NAME" --out dist/)
assert.match(releaseYml, /npm pack --ignore-scripts --pack-destination dist/)
assert.match(releaseYml, /node tools\/package\.mjs --sha256 --tag "\$GITHUB_REF_NAME" --out dist/)
assert.doesNotMatch(packer, /(?:node:)?child_process|spawn(?:Sync)?\s*\(/)
assert.doesNotMatch(releaseYml, /\bnpm\s+publish\b/i)
assert.doesNotMatch(packer, /\bnpm\s+publish\b/i)
pass('CI matrix, tag-only release trigger, least privilege, pack-only workflow, no npm publish')

// Walk text files (excluding ignored/local outputs) for machine-specific paths,
// accidental credentials in distributable sources, and known telemetry hosts.
const skippedDirectories = new Set(['.git', 'node_modules', 'dist', 'coverage', '.relay-backups'])
function walk(directory) {
  const found = []
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (skippedDirectories.has(entry.name) || entry.name.startsWith('.relay-check-') || entry.name.startsWith('.verify-')) continue
      found.push(...walk(path.join(directory, entry.name)))
    } else if (entry.isFile()) {
      found.push(path.join(directory, entry.name))
    }
  }
  return found
}
const normalizedLocalPaths = [root, os.homedir(), process.env.USERPROFILE, process.env.HOME]
  .filter((value) => typeof value === 'string' && value.length > 0)
  .map((value) => path.resolve(value).replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase())
  .filter((value, index, all) => value.length >= 6 && all.indexOf(value) === index)
const localPathPatterns = [
  { label: 'Windows absolute path', pattern: /(?:^|[^A-Za-z])[A-Za-z]:[\\/](?![\\/])/ },
  { label: 'Unix home-directory path', pattern: /(?:^|[\s"'(=])\/(?:Users|home)\/[A-Za-z0-9._-]+\// },
]
const telemetryPattern = /(?:google-analytics\.com|googletagmanager\.com|posthog\.com|sentry\.io|segment\.(?:io|com)|mixpanel\.com|amplitude\.com|datadoghq\.com|bugsnag\.com|fullstory\.com|hotjar\.com|clarity\.ms)/i
const secretPatterns = [
  { label: 'private key material', pattern: /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/ },
  { label: 'GitHub token', pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})\b/ },
  { label: 'AWS access key', pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { label: 'Slack token', pattern: /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/ },
]
const privacyViolations = []
for (const file of walk(root)) {
  const relative = path.relative(root, file).split(path.sep).join('/')
  if (relative.startsWith('dist/') || /\.(?:tgz|jpg|jpeg|png|webp|gif|ico|woff2?)$/i.test(relative)) continue
  const bytes = fs.readFileSync(file)
  if (bytes.includes(0)) continue
  const text = bytes.toString('utf8')
  const lower = text.replaceAll('\\', '/').toLowerCase()
  if (normalizedLocalPaths.some((needle) => lower.includes(needle))) {
    privacyViolations.push(`${relative}: contains a path from this machine`)
  }
  for (const { label, pattern } of localPathPatterns) {
    if (pattern.test(text)) privacyViolations.push(`${relative}: ${label}`)
  }
  if (telemetryPattern.test(text)) privacyViolations.push(`${relative}: known telemetry endpoint`)
  if (!relative.startsWith('test/')) {
    for (const { label, pattern } of secretPatterns) {
      if (pattern.test(text)) privacyViolations.push(`${relative}: possible ${label}`)
    }
  }
}
assert.deepEqual(privacyViolations, [], `privacy/local-path scan failed:\n${privacyViolations.join('\n')}`)
pass('no machine-specific local paths, known telemetry hosts, or accidental high-confidence secrets')

// The CLI exposes runCli for a true in-process default-example check.
const { runCli } = await import(pathToFileURL(absolute('cli.mjs')).href)
assert.equal(typeof runCli, 'function', 'cli.mjs must export runCli')
let cliOut = ''
let cliErr = ''
const cliStatus = runCli(['check'], {
  cwd: root,
  stdout: { write(value) { cliOut += value } },
  stderr: { write(value) { cliErr += value } },
})
assert.equal(cliStatus, 0, `node cli.mjs check failed for the default example: ${cliErr || cliOut}`)
assert.equal(cliErr, '', 'default example check must not emit stderr')
assert.match(cliOut, /examples\/relay\.json/)
assert.match(cliOut, /\bquality\b/)
pass('CLI checks the bundled default examples/relay.json in-process without writes')

// Windows sandbox-safe: import each test module into this same Node process.
const testDirectory = absolute('test')
const testFiles = fs.existsSync(testDirectory)
  ? fs.readdirSync(testDirectory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.test.mjs'))
    .map((entry) => entry.name)
    .sort()
  : []
assert.ok(testFiles.length > 0, 'test/ must contain at least one *.test.mjs module')
assert.ok(testFiles.includes('quota-guard.test.mjs'), 'test/quota-guard.test.mjs must exist and be loaded by verify.mjs')
assert.match(readText('test/quota-guard.test.mjs'), /from\s+['"]node:test['"]/, 'test/quota-guard.test.mjs must use node:test')
for (const name of testFiles) {
  await import(pathToFileURL(path.join(testDirectory, name)).href)
  pass(`loaded test/${name} in-process`)
}
process.stdout.write(`PASS  ${passed} verify checks completed; node:test exit status governs scheduled tests\n`)
