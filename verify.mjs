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
  'examples/relay.json',
  'icon.svg',
  'index.js',
  'lib/quota-guard.js',
  'locale/en.json',
  'locale/zh.json',
  'package.json',
  'skills/model-relay-config/SKILL.md',
  'test/quota-guard.test.mjs',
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
assert.ok(readText('CHANGELOG.md').includes(`## [${pkg.version}]`), 'CHANGELOG must document the package version')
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
