#!/usr/bin/env node
// Release preflight and post-pack checksum helper for GitHub Release assets only.
// Actual archiving is delegated to `npm pack --ignore-scripts` in a workflow step.
// This tool never runs a package manager and never publishes anything.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const packagePath = path.join(root, 'package.json')

function fail(message) {
  process.stderr.write(`package error: ${message}\n`)
  process.exit(1)
}

function usage() {
  process.stdout.write([
    'Usage: node tools/package.mjs [--tag v<version>] [--out <directory>] [--sha256]',
    '',
    'Without --sha256: validates the manifest, license, package inputs, tag, and',
    'output directory before the workflow runs npm pack --ignore-scripts.',
    'With --sha256: verifies the packed tgz is a complete gzip stream and writes',
    '<name>-<version>.tgz.sha256 beside it. --tag, when supplied, must equal',
    'v<package version>. This tool never publishes to npm or any registry.',
  ].join('\n') + '\n')
}

let outArgument = 'dist'
let tag
let checksumMode = false
const args = process.argv.slice(2)
for (let index = 0; index < args.length; index += 1) {
  const argument = args[index]
  if (argument === '--help' || argument === '-h') {
    usage()
    process.exit(0)
  }
  if (argument === '--sha256') {
    checksumMode = true
    continue
  }
  if (argument === '--out' || argument === '--tag') {
    const value = args[index + 1]
    if (!value || value.startsWith('--')) fail(`${argument} requires a value`)
    index += 1
    if (argument === '--out') outArgument = value
    else tag = value
    continue
  }
  fail(`unknown argument: ${argument}`)
}

let pkg
try {
  pkg = JSON.parse(fs.readFileSync(packagePath, 'utf8'))
} catch (error) {
  fail(`cannot read package.json: ${error.message}`)
}
if (pkg.name !== 'dsh-model-relay') fail('package name must be dsh-model-relay')
if (pkg.private !== true) fail('package.json must stay private to block npm publication')
if (pkg.license !== 'MIT') fail('package.json license must be MIT')
if (typeof pkg.version !== 'string' || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(pkg.version)) {
  fail('package.json version must be valid SemVer')
}
if (tag !== undefined && tag !== `v${pkg.version}`) {
  fail(`tag ${JSON.stringify(tag)} does not match package version v${pkg.version}`)
}

const requiredFiles = [
  'index.js',
  'lib',
  'client.js',
  'icon.svg',
  'cordis.patch.yml',
  'locale/en.json',
  'locale/zh.json',
  'README.md',
  'SECURITY.md',
  'docs/PROVIDERS.md',
  'docs/RELEASE.md',
  'LICENSE',
  'examples/relay.json',
  'skills/model-relay-config/SKILL.md',
  'cli.mjs',
]
if (!Array.isArray(pkg.files)) fail('package.json files must be an array')
if (pkg.files.some((entry) => typeof entry === 'string' && (entry === 'tools' || entry.startsWith('tools/') || entry.includes('check-desktop') || entry.includes('check-relay-e2e')))) {
  fail('optional tools/ helpers (check-desktop, check-relay-e2e) are not part of the npm package')
}
if (pkg.files.some((entry) => typeof entry === 'string' && (entry === 'test' || entry.startsWith('test/') || entry.includes('.test.') || entry === 'verify.mjs' || entry === 'build.mjs' || entry === 'dist' || entry.startsWith('dist/')))) {
  fail('tests, verify/build helpers, and local dist outputs are not part of the npm package')
}
for (const required of requiredFiles) {
  if (required === 'lib') {
    if (!pkg.files.includes('lib')) fail('package.json files must include lib')
  } else if (required.startsWith('locale/')) {
    if (!pkg.files.includes('locale/*.json')) fail('package.json files must include locale/*.json')
  } else if (!pkg.files.includes(required)) {
    fail(`package.json files must include ${required}`)
  }
}
const requiredOnDisk = [
  'package.json',
  'index.js',
  'lib/compile.mjs',
  'lib/quota-guard.js',
  'lib/usage-ledger.js',
  'lib/cost-guard.js',
  'lib/cost-router.js',
  'lib/reference-filter.js',
  'client.js',
  'icon.svg',
  'cordis.patch.yml',
  'locale/en.json',
  'locale/zh.json',
  'README.md',
  'SECURITY.md',
  'docs/PROVIDERS.md',
  'docs/RELEASE.md',
  'LICENSE',
  'examples/relay.json',
  'skills/model-relay-config/SKILL.md',
  'cli.mjs',
]
for (const relative of requiredOnDisk) {
  const stat = fs.statSync(path.join(root, relative), { throwIfNoEntry: false })
  if (!stat || !stat.isFile() || stat.size === 0) fail(`missing or empty package input: ${relative}`)
}
// Every Markdown document linked from README must exist and ship with the package,
// so installed copies do not contain dead links to security or release guidance.
const readmeDocs = [...new Set([...fs.readFileSync(path.join(root, 'README.md'), 'utf8')
  .matchAll(/\]\((?:\.\/)?([^)#\s]+\.md)(?:#[^)]*)?\)/g)].map((match) => match[1]))]
  .filter((link) => !/^[a-z][a-z0-9+.-]*:/i.test(link))
for (const relative of readmeDocs) {
  if (relative.startsWith('/') || relative.split('/').includes('..')) fail(`README-linked document must stay inside the package: ${relative}`)
  const stat = fs.statSync(path.join(root, relative), { throwIfNoEntry: false })
  if (!stat || !stat.isFile() || stat.size === 0) fail(`README-linked document is missing or empty: ${relative}`)
  if (!pkg.files.includes(relative)) fail(`package.json files must include README-linked document ${relative}`)
}
const licenseText = fs.readFileSync(path.join(root, 'LICENSE'), 'utf8')
if (!licenseText.startsWith('MIT License\n') || !licenseText.includes('Copyright (c) 2026 Model Relay contributors')) {
  fail('LICENSE must contain the standard MIT text and agreed copyright line')
}
for (const hook of ['preinstall', 'install', 'postinstall', 'prepare', 'prepack', 'postpack', 'prepublish', 'prepublishOnly', 'publish']) {
  if (pkg.scripts && hook in pkg.scripts) fail(`package must not define lifecycle script ${hook}`)
}

const tgzName = `${pkg.name}-${pkg.version}.tgz`
const checksumName = `${tgzName}.sha256`
const out = path.resolve(root, outArgument)
const relativeOut = path.relative(root, out)
if (!relativeOut || relativeOut.startsWith('..') || path.isAbsolute(relativeOut)) {
  fail('--out must be a subdirectory inside the package root')
}
fs.mkdirSync(out, { recursive: true })
const tgzPath = path.join(out, tgzName)
const checksumPath = path.join(out, checksumName)

if (!checksumMode) {
  process.stdout.write(`Preflight OK for ${pkg.name}@${pkg.version}\n`)
  process.stdout.write(`Expected archive: ${path.relative(root, tgzPath)}\n`)
  process.stdout.write(`Expected checksum: ${path.relative(root, checksumPath)}\n`)
  process.exit(0)
}

const stat = fs.statSync(tgzPath, { throwIfNoEntry: false })
if (!stat || !stat.isFile() || stat.size === 0) {
  fail(`expected packed archive is missing: ${path.relative(root, tgzPath)}; run npm pack --ignore-scripts --pack-destination ${relativeOut} first`)
}
const archive = fs.readFileSync(tgzPath)
if (archive.length < 18 || archive[0] !== 0x1f || archive[1] !== 0x8b) {
  fail('packed archive is not a gzip file')
}
try {
  gunzipSync(archive)
} catch (error) {
  fail(`packed archive failed gzip integrity check: ${error.message}`)
}
const digest = createHash('sha256').update(archive).digest('hex')
fs.writeFileSync(checksumPath, `${digest}  ${tgzName}\n`, 'utf8')
process.stdout.write(`SHA256 ${digest}\n`)
process.stdout.write(`Wrote ${path.relative(root, checksumPath)}\n`)
