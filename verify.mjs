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
  'lib/usage-ledger.js',
  'lib/reference-filter.js',
  'locale/en.json',
  'locale/zh.json',
  'package.json',
  'skills/model-relay-config/SKILL.md',
  'test/quota-guard.test.mjs',
  'test/cost-guard.test.mjs',
  'test/cost-router.test.mjs',
  'test/usage-ledger.test.mjs',
  'test/relay-e2e.test.mjs',
  'test/reference-filter.test.mjs',
  'tools/package.mjs',
  'tools/check-relay-e2e.mjs',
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
assert.ok(libFiles.some((entry) => entry.name === 'usage-ledger.js'), 'lib/ must include the token usage ledger runtime')
assert.ok(libFiles.some((entry) => entry.name === 'reference-filter.js'), 'lib/ must include the process-local @ reference candidate filter runtime')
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
assert.ok(!pkg.files.some((entry) => entry === 'tools' || entry.startsWith('tools/') || entry.includes('check-relay-e2e')), 'package.json files must exclude the offline relay E2E checker tool')
assert.ok(!pkg.files.some((entry) => entry === 'test' || entry.startsWith('test/') || entry.includes('.test.') || entry === 'verify.mjs' || entry === 'build.mjs' || entry === 'dist' || entry.startsWith('dist/')), 'package.json files must exclude tests, verify/build helpers, and dist outputs')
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
assert.ok(changelogText.includes('autoRestore') && changelogText.includes('Token 用量') && changelogText.includes('usage-ledger') && changelogText.includes('check-relay-e2e'), 'CHANGELOG must document beta.9 opt-in autoRestore, token usage ledger/budget, and offline relay E2E checker')
assert.ok(changelogText.includes('reference-filter') && changelogText.includes('sessionReferenceResolver') && changelogText.includes("header.origin === 'subagent'") && changelogText.includes('fail-open'), 'CHANGELOG must document beta.10 process-local @ reference candidate filter and fail-open scope')
assert.ok(changelogText.includes('不是权限隔离') && changelogText.includes('prepare'), 'CHANGELOG must document beta.10 @ reference filter non-permission and prepare boundaries')
assert.ok(changelogText.includes('relay-subagents') && changelogText.includes('referenceSubagents') && changelogText.includes('toggleSource') && changelogText.includes('listSubagentReferenceCandidates'), 'CHANGELOG must document beta.11 sub-conversation hidden menu source, RPC, toggleSource and helper')
assert.ok(changelogText.includes('QUALITY_INSTRUCTION') && changelogText.includes('默认质量协作策略') && changelogText.includes('按需独立复核') && changelogText.includes('自动验收优先'), 'CHANGELOG must document beta.12 default quality collaboration policy and on-demand review')
for (const historical of ['1.0.0-beta.1', '1.0.0-beta.2', '1.0.0-beta.3', '1.0.0-beta.4', '1.0.0-beta.5', '1.0.0-beta.6', '1.0.0-beta.7', '1.0.0-beta.8', '1.0.0-beta.9', '1.0.0-beta.10', '1.0.0-beta.11']) {
  assert.ok(changelogText.includes(`## [${historical}]`), `CHANGELOG must retain the ${historical} history entry`)
}
const releaseGuide = readText('docs/RELEASE.md')
const releaseTag = `v${pkg.version}`
assert.ok(releaseGuide.includes('`' + releaseTag + '`'), 'docs/RELEASE.md must document the current tag')
assert.ok(releaseGuide.includes(`dsh-model-relay-${pkg.version}.tgz`), 'docs/RELEASE.md must document the current archive name')
assert.ok(releaseGuide.includes(`dsh-model-relay-${pkg.version}.tgz.sha256`), 'docs/RELEASE.md must document the current checksum name')
for (const historical of ['v1.0.0-beta.1', 'v1.0.0-beta.2', 'v1.0.0-beta.3', 'v1.0.0-beta.4', 'v1.0.0-beta.5', 'v1.0.0-beta.6', 'v1.0.0-beta.7', 'v1.0.0-beta.8', 'v1.0.0-beta.9', 'v1.0.0-beta.10', 'v1.0.0-beta.11']) {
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
for (const token of ['autoRestore', '_usage', 'MODEL_RELAY_TOKEN_BUDGET', 'tools/check-relay-e2e.mjs', '等待与唤醒']) {
  assert.ok(releaseGuide.includes(token), `docs/RELEASE.md must cover beta.9 capability/boundary: ${token}`)
}
for (const token of ['lib/reference-filter.js', 'test/reference-filter.test.mjs', 'sessionReferenceResolver', 'fail-open', '不是权限隔离', 'prepare', '真实模型 E2E']) {
  assert.ok(releaseGuide.includes(token), `docs/RELEASE.md must cover beta.10 @ reference filter capability/boundary: ${token}`)
}
for (const token of ['relay-subagents', 'referenceSubagents', '子对话', 'beta.11']) {
  assert.ok(releaseGuide.includes(token), `docs/RELEASE.md must cover beta.11 sub-conversation menu: ${token}`)
}
for (const token of ['beta.12', 'QUALITY_INSTRUCTION', '默认质量协作策略', '按需复核', 'v1.0.0-beta.12']) {
  assert.ok(releaseGuide.includes(token), `docs/RELEASE.md must cover beta.12 default quality policy: ${token}`)
}
const readmeText = readText('README.md')
assert.ok(readmeText.includes('`v' + pkg.version + '`'), 'README.md must document the current version')
assert.ok(readmeText.includes(`dsh-model-relay-${pkg.version}.tgz`), 'README.md must document the current archive name')
for (const token of ['autoRestore', '_usage', 'MODEL_RELAY_TOKEN_BUDGET', 'tools/check-relay-e2e.mjs', '等待与唤醒']) {
  assert.ok(readmeText.includes(token), `README.md must document beta.9 capability/boundary: ${token}`)
}
for (const token of ['reference-filter', 'sessionReferenceResolver', 'fail-open', '不是权限隔离', 'prepare', '真实模型 E2E']) {
  assert.ok(readmeText.includes(token), `README.md must document beta.10 @ reference filter capability/boundary: ${token}`)
}
for (const token of ['relay-subagents', 'referenceSubagents', 'toggleSource', 'listSubagentReferenceCandidates', '子对话']) {
  assert.ok(readmeText.includes(token), `README.md must document beta.11 sub-conversation menu: ${token}`)
}
for (const token of ['beta.12', 'QUALITY_INSTRUCTION', '默认 `quality` 质量协作策略', '按需独立复核', '自动验收优先']) {
  assert.ok(readmeText.includes(token), `README.md must document beta.12 default quality policy: ${token}`)
}
const securityText = readText('SECURITY.md')
assert.ok(securityText.includes('`v' + pkg.version + '`'), 'SECURITY.md must document the target version')
for (const token of ['autoRestore', '_usage', 'MODEL_RELAY_TOKEN_BUDGET']) {
  assert.ok(securityText.includes(token), `SECURITY.md must document beta.9 security boundary: ${token}`)
}
for (const token of ['reference-filter', 'sessionReferenceResolver', 'fail-open', '不是权限隔离', 'prepare']) {
  assert.ok(securityText.includes(token), `SECURITY.md must document beta.10 @ reference filter security boundary: ${token}`)
}
for (const token of ['relay-subagents', 'referenceSubagents', 'toggleSource', '不是权限隔离']) {
  assert.ok(securityText.includes(token), `SECURITY.md must document beta.11 sub-conversation menu boundary: ${token}`)
}
for (const token of ['beta.12', 'quality', 'relay_review', '按需复核', '不放宽工具权限']) {
  assert.ok(securityText.includes(token), `SECURITY.md must document beta.12 default quality policy boundary: ${token}`)
}
const providersGuide = readText('docs/PROVIDERS.md')
assert.ok(providersGuide.includes('`v' + pkg.version + '`'), 'docs/PROVIDERS.md must document the target version')
for (const token of ['autoRestore', '_usage', 'MODEL_RELAY_TOKEN_BUDGET']) {
  assert.ok(providersGuide.includes(token), `docs/PROVIDERS.md must document beta.9 capability/boundary: ${token}`)
}
for (const token of ['reference-filter', 'sessionReferenceResolver', 'fail-open', '不是权限隔离', 'prepare']) {
  assert.ok(providersGuide.includes(token), `docs/PROVIDERS.md must document beta.10 @ reference filter capability/boundary: ${token}`)
}
for (const token of ['relay-subagents', 'referenceSubagents', 'toggleSource', 'listSubagentReferenceCandidates']) {
  assert.ok(providersGuide.includes(token), `docs/PROVIDERS.md must document beta.11 sub-conversation menu: ${token}`)
}
for (const token of ['beta.12', 'QUALITY_INSTRUCTION', '默认质量协作策略', '按需独立复核', '自动验收优先']) {
  assert.ok(providersGuide.includes(token), `docs/PROVIDERS.md must document beta.12 default quality policy: ${token}`)
}
const retrospectiveText = readText('docs/RETROSPECTIVE.md')
for (const token of ['beta.10', 'reference-filter', 'sessionReferenceResolver', 'fail-open', '不是权限隔离', '真实模型 E2E']) {
  assert.ok(retrospectiveText.includes(token), `docs/RETROSPECTIVE.md must document beta.10 status/boundary: ${token}`)
}
for (const token of ['beta.11', 'relay-subagents', 'referenceSubagents', 'toggleSource', 'listSubagentReferenceCandidates']) {
  assert.ok(retrospectiveText.includes(token), `docs/RETROSPECTIVE.md must document beta.11 sub-conversation menu: ${token}`)
}
for (const token of ['beta.12', 'QUALITY_INSTRUCTION', 'quality', '按需独立复核', '自动验收优先']) {
  assert.ok(retrospectiveText.includes(token), `docs/RETROSPECTIVE.md must document beta.12 default quality policy: ${token}`)
}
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
for (const name of ['createQuotaGuard', 'computeQuotaPressure', 'computeQuotaRecoveryHealth', 'openGuardStore', 'defaultGuardSettings', 'validateGuardSettings', 'attach']) {
  assert.equal(typeof quotaGuard[name], 'function', `lib/quota-guard.js must export ${name}()`)
}
assert.deepEqual(quotaGuard.defaultGuardSettings(), {
  enabled: true,
  reserve5hPercent: 5,
  reserve7dPercent: 5,
  quotasPath: '~/.config/magpie/quotas.json',
  autoRestore: false,
})
assert.deepEqual([...quotaGuard.GUARDED_PROVIDERS].sort(), ['magpie', 'magpie-responses'])
assert.deepEqual({ ...quotaGuard.GUARD_FALLBACK }, { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' })
// Legacy four-field clients still validate and default autoRestore to false; opt-in true stays explicit.
const legacyGuardSettings = { enabled: true, reserve5hPercent: 5, reserve7dPercent: 5, quotasPath: '~/.config/magpie/quotas.json' }
assert.deepEqual(quotaGuard.validateGuardSettings(legacyGuardSettings), { ...legacyGuardSettings, autoRestore: false }, 'legacy guard settings must default autoRestore to false')
assert.deepEqual(quotaGuard.validateGuardSettings({ ...legacyGuardSettings, autoRestore: true }), { ...legacyGuardSettings, autoRestore: true }, 'explicit autoRestore true must round-trip validation')
for (const [name, value] of Object.entries({ GUARD_POLL_MS: 10000, GUARD_RESTORE_STABLE_MS: 60000, GUARD_RESTORE_MIN_SAMPLES: 2, GUARD_RESTORE_MAX_AGE_MS: 120000, GUARD_RESTORE_TIME_SKEW_MS: 5000 })) {
  assert.equal(quotaGuard[name], value, `quota guard recovery constant ${name}`)
}
assert.equal(quotaGuard.computeQuotaRecoveryHealth({ 'codex/probe': { quota: { held: false, windows: [{ name: '5 hours', used: 20 }, { name: '7 days', used: 20 }] } } }, quotaGuard.defaultGuardSettings()), true, 'one non-held account strictly above both reserves proves recovery health')
assert.equal(quotaGuard.computeQuotaRecoveryHealth({ 'codex/a': { quota: { held: false, windows: [{ name: '5 hours', used: 20 }, { name: '7 days', used: 99 }] } }, 'codex/b': { quota: { held: false, windows: [{ name: '5 hours', used: 99 }, { name: '7 days', used: 20 }] } } }, quotaGuard.defaultGuardSettings()), false, 'cross-account 5h/7d health must never be spliced for recovery')
pass('quota guard runtime loads with 5% defaults, autoRestore false, legacy compatibility, guarded providers, fixed fallback, and single-account recovery contract')

// The beta.10 process-local @ reference candidate filter is a shipped DSH 0.3.0-rc.3 contract.
const referenceFilterModule = await import(pathToFileURL(absolute('lib/reference-filter.js')).href)
for (const name of ['installReferenceFilter', 'createReferenceFilter']) {
  assert.equal(typeof referenceFilterModule[name], 'function', 'lib/reference-filter.js must export ' + name + '()')
}
assert.equal(typeof referenceFilterModule.listSubagentReferenceCandidates, 'function', 'lib/reference-filter.js must export listSubagentReferenceCandidates()')
assert.equal(referenceFilterModule.SUBAGENT_CANDIDATE_LIMIT, 500, 'the subagent menu has a fixed 500 candidate host cap')
const refProbeRecords = [
  { header: { id: 'self', origin: 'user' }, title: 'alpha self' },
  { header: { id: 'normal-a', origin: 'user', parentSession: 'self' }, title: 'alpha normal A' },
  { header: { id: 'sub-direct', origin: 'subagent', parentSession: 'self' }, title: 'alpha direct' },
  { header: { id: 'sub-nested', origin: 'subagent', parentSession: 'sub-direct' }, title: 'alpha nested' },
  { header: { id: 'normal-b', origin: 'user' }, title: 'alpha normal B' },
  { header: { id: 'sub-other', origin: 'subagent', parentSession: 'other-root' }, title: 'alpha other' },
  { header: { id: 'legacy-normal', origin: 'user', parentSession: 'old-root' }, title: 'beta legacy' },
]
function makeRefProbeResolver(sessionQuery) {
  const calls = []
  const resolver = {
    config: { candidateLimit: 2 },
    ctx: sessionQuery === undefined ? { sessionQuery: { async listSessions() { return refProbeRecords } } } : { sessionQuery },
    async listCandidates(agent, query = '', limit = this.config.candidateLimit, signal) {
      calls.push({ self: this, args: Array.from(arguments) })
      if (signal && signal.aborted) {
        const error = new Error('candidate discovery cancelled')
        error.code = 'SESSION_REFERENCE_CANCELLED'
        throw error
      }
      const rows = refProbeRecords
        .filter(record => record.header.id !== agent.id)
        .filter(record => !query || record.title.includes(query) || record.header.id.includes(query))
        .slice(0, limit)
        .map(record => ({ sessionId: record.header.id, displayTitle: record.title }))
      this.last = rows
      return rows
    },
    async remoteExportCandidates(agent, query, signal) {
      const candidates = await this.listCandidates(agent, query, this.config.candidateLimit, signal)
      return candidates.map(candidate => ({ ...candidate, mention: '@[' + candidate.displayTitle + ']' }))
    },
  }
  return { resolver, calls, original: resolver.listCandidates }
}
const refProbeRuntime = { managedPresetFor(agent) { return agent && agent.managedPreset || null } }
const refManagedProbe = makeRefProbeResolver()
const refRelease = referenceFilterModule.installReferenceFilter(refManagedProbe.resolver, { runtime: refProbeRuntime })
try {
  const managedAgent = { id: 'self', managedPreset: 'relay-quality' }
  const page = await refManagedProbe.resolver.listCandidates(managedAgent, 'alpha', 2)
  const pageIds = page.map(candidate => candidate.sessionId)
  assert.deepEqual(pageIds, ['normal-a', 'normal-b'], 'managed relay main must hide direct/nested/other subagents, keep order and refill the caller limit')
  assert.ok(!pageIds.includes('self') && !pageIds.includes('sub-direct') && !pageIds.includes('sub-nested') && !pageIds.includes('sub-other'))
  assert.ok(refManagedProbe.calls.some(call => call.args[2] > 2), 'refill must expand the original candidate limit after hidden rows consume the first page')
  assert.equal(refManagedProbe.calls[0].args[0], managedAgent, 'original call must receive the requesting agent')
  assert.equal(refManagedProbe.calls[0].args[1], 'alpha', 'original call must keep the query')
  const remote = await refManagedProbe.resolver.remoteExportCandidates(managedAgent, '', undefined)
  assert.deepEqual(remote.map(candidate => candidate.sessionId), ['normal-a', 'normal-b'], 'remote candidates must call through the wrapped this.listCandidates')
  assert.deepEqual(remote.map(candidate => candidate.mention), ['@[alpha normal A]', '@[alpha normal B]'])
  for (const untouched of [undefined, null, '', 'relay-worker', 'relay-critic']) {
    const probe = makeRefProbeResolver()
    const off = referenceFilterModule.installReferenceFilter(probe.resolver, { runtime: refProbeRuntime })
    try {
      const out = await probe.resolver.listCandidates({ id: 'self', managedPreset: untouched }, 'alpha', 2)
      assert.equal(out, probe.resolver.last, 'non-relay/internal presets must keep original result identity')
      assert.deepEqual(out.map(candidate => candidate.sessionId), ['normal-a', 'sub-direct'], 'non-relay/internal presets must stay unfiltered')
    } finally {
      off()
    }
    assert.equal(probe.resolver.listCandidates, probe.original, 'dispose must restore the original resolver method')
  }
  const failOpenProbe = makeRefProbeResolver({ async listSessions() { throw new Error('origin unavailable') } })
  const offFailOpen = referenceFilterModule.installReferenceFilter(failOpenProbe.resolver, { runtime: refProbeRuntime })
  try {
    const out = await failOpenProbe.resolver.listCandidates(managedAgent, 'alpha', 2)
    assert.deepEqual(out.map(candidate => candidate.sessionId), ['normal-a', 'sub-direct'], 'origin lookup failure must fail open to original candidates')
  } finally {
    offFailOpen()
  }
  assert.equal(failOpenProbe.resolver.listCandidates, failOpenProbe.original, 'dispose after fail-open must restore the original resolver method')
} finally {
  refRelease()
}
assert.equal(refManagedProbe.resolver.listCandidates, refManagedProbe.original, 'dispose must restore the original instance method')
const subagentProbe = makeRefProbeResolver()
const subagentRelease = referenceFilterModule.installReferenceFilter(subagentProbe.resolver, { runtime: refProbeRuntime })
try {
  const subagentRows = await referenceFilterModule.listSubagentReferenceCandidates(
    { get: name => name === 'sessionReferenceResolver' ? subagentProbe.resolver : undefined },
    { id: 'self', managedPreset: 'relay-quality' },
    'alpha',
    100,
  )
  assert.deepEqual(subagentRows.map(row => row.sessionId), ['sub-direct', 'sub-nested', 'sub-other'], 'the helper reads the un-wrapped original list and keeps only durable subagent origins')
  assert.equal(subagentRows[0].displayTitle, 'alpha direct')
  assert.equal(subagentRows[0].mention, '@[alpha direct](dsh-session:' + Buffer.from(JSON.stringify('sub-direct'), 'utf8').toString('base64url') + ')', 'the helper emits the canonical session mention')
  const ordinary = await subagentProbe.resolver.listCandidates({ id: 'self', managedPreset: 'relay-quality' }, 'alpha', 100)
  assert.deepEqual(ordinary.map(row => row.sessionId), ['normal-a', 'normal-b'], 'the wrapped list simultaneously hides subagents from the main reference source')
  assert.deepEqual(await referenceFilterModule.listSubagentReferenceCandidates({ get: () => undefined }, { id: 'self' }, '', 5), [], 'a missing resolver returns no subagents')
  assert.deepEqual(await referenceFilterModule.listSubagentReferenceCandidates({ get: () => subagentProbe.resolver }, null, '', 5), [], 'a missing agent returns no subagents')
  const abortController = new AbortController()
  abortController.abort()
  await assert.rejects(
    () => referenceFilterModule.listSubagentReferenceCandidates({ get: () => subagentProbe.resolver }, { id: 'self' }, '', 5, abortController.signal),
    error => error && (error.name === 'AbortError' || error.code === 'SESSION_REFERENCE_CANCELLED'),
    'an aborted menu request is not silently turned into an ordinary list',
  )
} finally {
  subagentRelease()
}
assert.equal(subagentProbe.resolver.listCandidates, subagentProbe.original, 'dispose restores the original resolver after helper probes')
const hostRefSource = readText('index.js')
for (const token of ["from './lib/reference-filter.js'", 'createReferenceFilter(ctx, { runtime: engine })', 'await referenceFilter.dispose()', 'listSubagentReferenceCandidates', 'SUBAGENT_CANDIDATE_LIMIT', 'referenceSubagents', 'relay-worker', 'relay-critic']) {
  assert.ok(hostRefSource.includes(token), 'index.js must wire the process-local @ reference filter: ' + token)
}
for (const token of ['name: SUBAGENT_MENU_SOURCE', "'relay-subagents'", 'referenceSubagents', 'toggleSource', 'menu.subagents.toggle', 'appearance: \'session\'']) {
  assert.ok(readText('panel.js').includes(token), 'panel.js must carry the beta.11 sub-conversation @ source: ' + token)
}
for (const token of ["'relay-subagents'", 'toggleSource', 'referenceSubagents', "menu.subagents.section"]) {
  assert.ok(readText('client.js').includes(token), 'built client.js must carry the beta.11 sub-conversation @ source: ' + token)
}
pass('beta.10/beta.11 process-local @ reference filter hides subagent candidates only for managed relay main presets, preserves limit/remote/order, delegates non-relay/worker/critic, fails open, and restores on dispose; the subagent helper bypasses the wrapper, keeps durable subagent origins and canonical mentions, and rejects aborted requests')

// Per-alias model candidates are compiled in order and keep legacy shorthand configs unchanged.
const compileModule = await import(pathToFileURL(absolute('lib/compile.mjs')).href)
const exampleConfig = readJson('examples/relay.json')
const cloneExample = () => JSON.parse(JSON.stringify(exampleConfig))
const compiledExample = compileModule.compile(cloneExample())[0].insert[0].config.routes
const defaultsProbe = await import(pathToFileURL(absolute('lib/defaults.js')).href)
assert.ok(typeof defaultsProbe.QUALITY_INSTRUCTION === 'string' && defaultsProbe.QUALITY_INSTRUCTION.length > 500 && defaultsProbe.QUALITY_INSTRUCTION.length <= compileModule.LIMITS.instructionLength, 'QUALITY_INSTRUCTION must be a bounded non-empty policy')
assert.equal(exampleConfig.modes.quality.instruction, defaultsProbe.QUALITY_INSTRUCTION, 'the public example carries the same default quality policy as defaults()')
const qualityPolicyInsert = compileModule.compile(cloneExample())[0].insert
const qualityPresetRow = qualityPolicyInsert.find(row => row.id === 'preset-relay-quality')
const qualityPersona = qualityPresetRow.config.plugins.find(plugin => plugin.id === 'persona').config.prefix
for (const token of ['默认质量协作策略（依据 2026-12-21 Astra × DSF 谷价实测）', '任务分类与风险识别', 'relay_quick（helper 别名首选 DSF Low）', 'relay_execute（executor 别名首选 DSF High）', '自动验收优先', '证据驱动升级与提前终止', '按需独立复核', '不要无条件全量复核', '1.9 万 token']) {
  assert.ok(qualityPersona.includes(token), 'compiled default quality persona must include ' + token)
}
assert.equal(qualityPersona.includes('每次实质变更完成后'), false, 'the old unconditional review mandate must be absent')
for (const row of qualityPolicyInsert.slice(1)) {
  if (row.id === 'preset-relay-quality') continue
  const text = row.config.plugins.find(plugin => plugin.id === 'persona')?.config?.prefix ?? ''
  assert.equal(text.includes('默认质量协作策略'), false, 'default quality policy must not leak into ' + row.id)
}
pass('default quality mode embeds the recommended Astra-plan / DSF-execute / automatic-acceptance / evidence-escalation policy and on-demand review wording')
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

// The root-scoped token usage ledger and optional budget are shipped contracts.
const usageLedgerModule = await import(pathToFileURL(absolute('lib/usage-ledger.js')).href)
for (const name of ['createUsageLedger', 'openUsageLedgerStore', 'UsageLedgerStore', 'attach', 'defaultBudgetSettings', 'validateBudgetSettings', 'budgetRevisionOf', 'normalizeUsage', 'usageSampleOfEvent', 'usageRootKeyOf', 'usageSessionTagOf', 'createInitialUsageLedgerState', 'createUsageLedgerDomainSpec', 'parseUsageLedgerState']) {
  assert.equal(typeof usageLedgerModule[name], 'function', 'lib/usage-ledger.js must export ' + name + '()')
}
assert.equal(usageLedgerModule.attach, usageLedgerModule.createUsageLedger, 'usage ledger attach alias must match createUsageLedger')
assert.equal(usageLedgerModule.USAGE_LEDGER_DOMAIN_SUFFIX, '_usage', 'usage ledger uses its own _usage profile domain suffix')
assert.equal(usageLedgerModule.TOKEN_BUDGET_ERROR_CODE, 'MODEL_RELAY_TOKEN_BUDGET', 'token budget uses the stable error code')
assert.deepEqual({ ...usageLedgerModule.DEFAULT_BUDGET_SETTINGS }, { maxTokens: 0 }, 'budget defaults to 0 (observe only)')
assert.deepEqual(usageLedgerModule.defaultBudgetSettings(), { maxTokens: 0 }, 'defaultBudgetSettings returns maxTokens 0')
assert.notEqual(usageLedgerModule.defaultBudgetSettings(), usageLedgerModule.defaultBudgetSettings(), 'defaultBudgetSettings returns fresh objects')
assert.deepEqual({ ...usageLedgerModule.USAGE_LEDGER_LIMITS }, { maxRoots: 100, maxSessionsPerRoot: 32 }, 'usage retention caps are 100 roots and 32 sessions per root')
assert.equal(Object.isFrozen(usageLedgerModule.USAGE_LEDGER_LIMITS), true, 'USAGE_LEDGER_LIMITS must be frozen')
assert.deepEqual(usageLedgerModule.createInitialUsageLedgerState(), { format: 1, settings: { maxTokens: 0 }, roots: {} }, 'initial ledger state has format 1, maxTokens 0, and no roots')
assert.deepEqual(usageLedgerModule.validateBudgetSettings({ maxTokens: 0 }), { maxTokens: 0 }, 'budget validation accepts 0')
assert.deepEqual(usageLedgerModule.validateBudgetSettings({ maxTokens: 150 }), { maxTokens: 150 }, 'budget validation accepts positive safe integers')
for (const bad of [null, {}, { maxTokens: -1 }, { maxTokens: 1.5 }, { maxTokens: '10' }, { maxTokens: true }, { maxTokens: Number.MAX_SAFE_INTEGER + 1 }, { maxTokens: 0, extra: true }]) {
  assert.throws(() => usageLedgerModule.validateBudgetSettings(bad), error => error instanceof usageLedgerModule.BudgetSettingsError && error.code === 'INVALID_BUDGET_SETTINGS', 'invalid budget settings must be rejected by whitelist validation')
}
assert.throws(() => usageLedgerModule.parseUsageLedgerState({ format: 1, settings: { maxTokens: 0 }, roots: {}, extra: true }), 'stored ledger state rejects unknown top-level fields')
assert.throws(() => usageLedgerModule.parseUsageLedgerState({ format: 1, settings: { maxTokens: 0, extra: 1 }, roots: {} }), 'stored ledger settings reject unknown fields')
const usageProbe = usageLedgerModule.normalizeUsage({ inputTokens: 10, outputTokens: 4, cacheReadTokens: 3, cacheWriteTokens: 2, reasoningTokens: 1, totalTokens: 22 })
assert.equal(usageProbe.ok, true, 'valid provider TokenUsage normalizes')
assert.equal(usageProbe.usage.totalTokens, 22, 'reported totalTokens is authoritative')
assert.equal(usageProbe.usage.unattributedTokens, 3, 'total above itemized buckets becomes unattributedTokens')
assert.equal(usageProbe.usage.reasoningTokens, undefined, 'reasoning is never added as a separate bucket')
const hostUsageInterface = readText('index.js')
assert.ok(hostUsageInterface.includes('createUsageLedger'), 'host must attach the usage ledger')
assert.ok(hostUsageInterface.includes("input.action === 'budgetSave'"), 'host RPC must support budgetSave')
assert.ok(hostUsageInterface.includes('usageLedger: usageLedgerView(session)'), 'host read snapshot must expose session-scoped usageLedger')
pass('usage ledger exports, _usage domain, default maxTokens 0, strict whitelist validation, retention 100/32, reporting buckets, and host budgetSave interface')
// The offline relay E2E checker is a repository test tool, not a runtime dependency or shipped file.
const relayE2ESource = readText('tools/check-relay-e2e.mjs')
assert.ok(relayE2ESource.includes('Usage: node tools/check-relay-e2e.mjs --root <session-dir-or-file> --child <session-dir-or-file> --phrase <random-phrase>'), 'tools/check-relay-e2e.mjs must document its actual CLI usage')
assert.ok(relayE2ESource.includes('Offline validation of a real relay-quality -> relay_quick -> relay-worker run.'), 'tools/check-relay-e2e.mjs must state its offline validation scope')
const relayE2EModule = await import(pathToFileURL(absolute('tools/check-relay-e2e.mjs')).href)
assert.equal(relayE2EModule.SCHEMA, 'dsh-model-relay/e2e-v1', 'relay E2E report schema')
assert.equal(typeof relayE2EModule.verifyRelayE2E, 'function', 'tools/check-relay-e2e.mjs must export verifyRelayE2E()')
assert.equal(typeof relayE2EModule.parseCliArgs, 'function', 'tools/check-relay-e2e.mjs must export parseCliArgs()')
assert.ok([...relayE2EModule.ALLOWED_ROOT_TOOLS].includes('wait_agent'), 'relay E2E checker must accept wait_agent as a collaboration control')
pass('offline relay E2E checker exists, exports its verifier, documents CLI usage, and stays outside the shipped package')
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
    for (const token of [
      '等待与唤醒', '优先直接结束当前轮次', '自动把完成通知投递到你的下一步输入并唤醒空闲父代理', '仅父代理在线时递送',
      '不要用 list_agents、短 wait_agent 或 sleep 反复轮询', '不要用连续 `wait_agent` 空转轮询',
      '只有必须在同一轮次或同一次工具调用内收齐结果时，才调用 `wait_agent`', 'timeout_ms`（10000–3600000 的整数',
      '`{timedOut:false}` 后立即结束等待和本次代码执行', '只返回是否超时，不返回正文也不消费输入', '不能据此宣称子代理成功',
      '若超时或本宿主未自动递送完成通知，改用一次长阻塞', '核对 list_agents、实际工具记录与交付物，收齐全部结果，不丢结果',
    ]) {
      assert.ok(prefix.includes(token), presetId + ' persona must include DSH 0.3.0-rc.3 waiting guidance: ' + token)
    }
  } else {
    assert.equal(prefix.includes('wait_agent'), false, presetId + ' must not mention wait_agent')
    assert.equal(prefix.includes('send_message'), false, presetId + ' must not mention send_message')
    assert.equal(prefix.includes('优先直接结束当前轮次'), false, presetId + ' must not mention waiting for child results without delegation tools')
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
pass('beta.8 legacy coexistence/telemetry and beta.9 DSH 0.3.0-rc.3 waiting guidance markers, with no wait teaching in read-only/worker/critic personas')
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
assert.ok(testFiles.includes('usage-ledger.test.mjs'), 'test/usage-ledger.test.mjs must exist and be loaded by verify.mjs')
assert.match(readText('test/usage-ledger.test.mjs'), /from\s+['"]node:test['"]/, 'test/usage-ledger.test.mjs must use node:test')
assert.ok(testFiles.includes('relay-e2e.test.mjs'), 'test/relay-e2e.test.mjs must exist and be loaded by verify.mjs')
assert.match(readText('test/relay-e2e.test.mjs'), /from\s+['"]node:test['"]/, 'test/relay-e2e.test.mjs must use node:test')
assert.ok(testFiles.includes('reference-filter.test.mjs'), 'test/reference-filter.test.mjs must exist and be loaded by verify.mjs')
assert.match(readText('test/reference-filter.test.mjs'), /from\s+['"]node:test['"]/, 'test/reference-filter.test.mjs must use node:test')
for (const name of testFiles) {
  await import(pathToFileURL(path.join(testDirectory, name)).href)
  pass(`loaded test/${name} in-process`)
}
process.stdout.write(`PASS  ${passed} verify checks completed; node:test exit status governs scheduled tests\n`)
