#!/usr/bin/env node
'use strict';
/*
 * dsh-model-relay native offline check for Windows DSH Desktop (0.3.0-rc.3).
 *
 * Scope: read-only with respect to the repository and the user's DSH profile.
 * The only writes are in a fresh temporary directory used for the native
 * dsh-storage-json contract check; it is removed before exit. No Host plugin
 * is activated in a real DSH runtime, no server or browser is started, no
 * credentials are read, and no network or model calls are made.
 *
 * Trust boundary: only repository files reachable from this checkout
 * (package.json, cordis.patch.yml, index.js and the lib modules they import)
 * and allowlisted @deepseek-ai packages resolved through DSH_INSTALL_DIR are
 * imported. Native parsers, patch composition, Config validation, preset-entry
 * validation and the storage hub/backend/domain come from the running install.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');
const { pathToFileURL } = require('node:url');
const { isDeepStrictEqual } = require('node:util');

const TOOL = 'dsh-model-relay/check-desktop';
const REPO_ROOT = path.resolve(__dirname, '..');
const TARGET_DSH = '0.3.0-rc.3';
const BUNDLE_NAME = 'dsh-model-relay';
const BUNDLE_ROW_ID = 'dsh-model-relay:center';
const PRESET_PLUGIN = '@deepseek-ai/dsh-agent-preset';
const GROUP_PLUGIN = 'cordis:group';
const COMPILED_HOST_ID = 'model-relay';
const NESTED_ALLOWED = new Set([
  '@deepseek-ai/dsh-persona',
  '@deepseek-ai/dsh-agent-instructions',
  '@deepseek-ai/dsh-time-context',
  '@deepseek-ai/dsh-tool-fs',
  '@deepseek-ai/dsh-tool-fs-search',
  '@deepseek-ai/dsh-tool-skill',
  '@deepseek-ai/dsh-skill-filesystem',
  '@deepseek-ai/dsh-tool-jobs',
  '@deepseek-ai/dsh-tool-bash',
  '@deepseek-ai/dsh-tool-pwsh',
  '@deepseek-ai/dsh-tool-registry-ptc',
  '@deepseek-ai/dsh-tool-subagent',
  '@deepseek-ai/dsh-tool-subagent-control',
  '@deepseek-ai/dsh-compaction-basic',
  '@deepseek-ai/dsh-command-compact',
  '@deepseek-ai/dsh-compaction-tool-result-pruner',
]);
const PROBE_PACKAGES = new Set([
  '@deepseek-ai/cordis-plugin-include',
  '@deepseek-ai/cordis-plugin-loader',
  '@deepseek-ai/cordis',
  '@deepseek-ai/dsh-app-boot',
  '@deepseek-ai/dsh-agent-preset-registry',
  '@deepseek-ai/dsh-storage',
  '@deepseek-ai/dsh-storage-json',
  '@deepseek-ai/dsh-storage-domain',
  PRESET_PLUGIN,
  ...NESTED_ALLOWED,
]);
const USAGE = [
  'dsh-model-relay native offline DSH Desktop check',
  '',
  'Run through the bundled PowerShell wrapper in a DSH-spawned shell:',
  '  pwsh -NoProfile -File tools/check-desktop.ps1 [-Config <file>] [-Json]',
  '',
  'Options:',
  '  -Config <file> / --config <file>  Relay config JSON to compile. Default: lib/defaults.js defaults().',
  '  -Json / --json                    Print one JSON report on stdout.',
  '  -Help / --help                    Show this help.',
  '',
  'Requirements: DSH_NODE_EXECUTABLE (Desktop Electron) and DSH_INSTALL_DIR (the running @deepseek-ai/dsh package).',
  'Exit codes: 0 = checks passed (warnings may remain); 1 = check failure; 2 = usage or runtime prerequisite failure.',
].join('\n');

class UsageError extends Error {}
class FatalError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

function isPlainRecord(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function firstLines(text, maxLines = 10, maxChars = 1800) {
  const all = String(text).split(/\r?\n/);
  let out = all.slice(0, maxLines).join('\n');
  if (all.length > maxLines) out += '\n... (' + (all.length - maxLines) + ' more lines)';
  return out.length > maxChars ? out.slice(0, maxChars) + '...' : out;
}
function isInside(child, parent) {
  const norm = (value) => process.platform === 'win32' ? value.toLowerCase() : value;
  const c = norm(path.resolve(child));
  const p = norm(path.resolve(parent));
  return c === p || c.startsWith(p + path.sep);
}
function samePath(left, right) {
  const a = path.resolve(left); const b = path.resolve(right);
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}
function findNearestManifest(filePath) {
  let dir = path.dirname(filePath);
  while (true) {
    const candidate = path.join(dir, 'package.json');
    if (fs.existsSync(candidate)) return { path: candidate, dir };
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}
function readJson(file, label) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (error) { throw new Error('cannot read ' + label + ': ' + (error.code || error.message)); }
  try { return JSON.parse(text); } catch (error) { throw new Error(label + ' is not valid JSON: ' + error.message); }
}
function countExpressions(value, isJsExpr, seen) {
  if (isJsExpr(value)) return 1;
  if (!value || typeof value !== 'object') return 0;
  if (seen.has(value)) return 0;
  seen.add(value);
  let total = 0;
  if (Array.isArray(value)) { for (const item of value) total += countExpressions(item, isJsExpr, seen); }
  else { for (const item of Object.values(value)) total += countExpressions(item, isJsExpr, seen); }
  return total;
}
function parseArgs(argv) {
  const opts = { json: false, help: false, config: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json') { opts.json = true; continue; }
    if (arg === '--help' || arg === '-h') { opts.help = true; continue; }
    if (arg === '--config') {
      const value = argv[++i];
      if (!value || value.startsWith('--')) throw new UsageError('missing value for --config');
      opts.config = value; continue;
    }
    if (arg.startsWith('-')) throw new UsageError('unknown option ' + arg);
    if (opts.config) throw new UsageError('unexpected extra argument');
    opts.config = arg;
  }
  return opts;
}

async function loadRuntime() {
  if (!process.versions.electron) throw new FatalError('NOT_DSH_NODE', 'run this with the running Desktop DSH Electron executable (ELECTRON_RUN_AS_NODE=1), normally through check-desktop.ps1; do not use a Node from PATH.');
  const installDir = process.env.DSH_INSTALL_DIR;
  if (!installDir) throw new FatalError('DSH_INSTALL_DIR_MISSING', 'DSH_INSTALL_DIR is not set; cannot anchor the running DSH installation.');
  const manifestPath = path.resolve(installDir, 'package.json');
  let cliManifest;
  try { cliManifest = readJson(manifestPath, 'DSH CLI manifest'); } catch (error) { throw new FatalError('DSH_INSTALL_ANCHOR_INVALID', error.message); }
  if (!isPlainRecord(cliManifest) || cliManifest.name !== '@deepseek-ai/dsh') throw new FatalError('DSH_INSTALL_ANCHOR_INVALID', 'DSH_INSTALL_DIR/package.json must name @deepseek-ai/dsh, got ' + JSON.stringify(cliManifest && cliManifest.name) + '.');
  const exe = process.env.DSH_NODE_EXECUTABLE;
  if (!exe) throw new FatalError('DSH_NODE_EXECUTABLE_MISSING', 'DSH_NODE_EXECUTABLE is not set; cannot prove which runtime executed this check.');
  if (!fs.existsSync(exe) || !fs.statSync(exe).isFile()) throw new FatalError('DSH_NODE_EXECUTABLE_INVALID', 'DSH_NODE_EXECUTABLE does not name an existing file.');
  if (!samePath(exe, process.execPath)) throw new FatalError('DSH_NODE_EXECUTABLE_MISMATCH', 'this process was not started by DSH_NODE_EXECUTABLE.');
  const installRequire = createRequire(manifestPath);
  const nodeModulesRoot = path.dirname(path.dirname(path.resolve(installDir)));

  async function importDep(dep) {
    if (!PROBE_PACKAGES.has(dep)) throw new FatalError('DSH_PACKAGE_NOT_ALLOWED', 'package ' + dep + ' is outside the native-check allowlist.');
    let file;
    try {
      file = path.resolve(installRequire.resolve(dep));
      if (!isInside(file, nodeModulesRoot)) throw new FatalError('DSH_PACKAGE_OUTSIDE_INSTALL', dep + ' resolved outside the running DSH node_modules.');
      if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new FatalError('DSH_PACKAGE_MISSING', dep + ' did not resolve to an existing file.');
      const manifestInfo = findNearestManifest(file);
      if (!manifestInfo) throw new FatalError('DSH_PACKAGE_MISSING', 'no package.json above ' + dep + '.');
      const manifest = readJson(manifestInfo.path, 'package manifest');
      if (!manifest || manifest.name !== dep) throw new FatalError('DSH_PACKAGE_NAME_MISMATCH', 'resolved package manifest does not match ' + dep + '.');
    } catch (error) {
      if (error instanceof FatalError) throw error;
      throw new FatalError('DSH_PACKAGE_RESOLVE_FAILED', 'cannot resolve ' + dep + ' from the DSH installation anchor: ' + (error.code || error.message));
    }
    try { return await import(pathToFileURL(file).href); }
    catch (error) { throw new FatalError('DSH_PACKAGE_IMPORT_FAILED', 'cannot import ' + dep + ' from the installation anchor: ' + firstLines(error && error.stack || error, 8)); }
  }

  const inc = await importDep('@deepseek-ai/cordis-plugin-include');
  const loader = await importDep('@deepseek-ai/cordis-plugin-loader');
  const cordis = await importDep('@deepseek-ai/cordis');
  const boot = await importDep('@deepseek-ai/dsh-app-boot');
  const presetRegistry = await importDep('@deepseek-ai/dsh-agent-preset-registry');
  const storageMod = await importDep('@deepseek-ai/dsh-storage');
  const storageJsonMod = await importDep('@deepseek-ai/dsh-storage-json');
  const storageDomainMod = await importDep('@deepseek-ai/dsh-storage-domain');

  const required = [
    [inc, 'parseEntryYaml'], [inc, 'applyEntryPatches'],
    [loader, 'Loader'], [loader, 'validateOptions'], [loader, 'isJsExpr'],
    [cordis, 'Context'], [cordis, 'resolveConfig'],
    [boot, 'getDshRuntimeVersion'], [boot, 'evaluatePluginCompatibility'],
    [presetRegistry, 'entryListProblem'],
    [storageMod, 'default'], [storageJsonMod, 'apply'], [storageDomainMod, 'apply'],
  ];
  for (const [mod, name] of required) {
    if (!mod || (typeof mod[name] !== 'function' && typeof mod[name] !== 'object')) throw new FatalError('DSH_API_MISSING', 'running DSH does not expose required API ' + name + '; this checker is incompatible with this build.');
  }
  let runtimeVersion;
  try { runtimeVersion = boot.getDshRuntimeVersion(); } catch (error) { throw new FatalError('DSH_RUNTIME_VERSION_INVALID', 'cannot read DSH runtime version from app-boot: ' + error.message); }
  return {
    installDir: path.resolve(installDir), manifestPath, installRequire, nodeModulesRoot,
    cliVersion: cliManifest.version || null, runtimeVersion,
    inc, loader, cordis, boot, presetRegistry, storageMod, storageJsonMod, storageDomainMod,
  };
}

async function checkStorage(options) {
  const { repoStore, repoGuard, defaults, rt, record } = options;
  const tempPrefix = 'dsh-model-relay-check-';
  let tempRoot = null;
  let cordisRoot = null;
  const stores = [];
  const guardStores = [];
  const failures = [];
  let assertions = 0;
  const expect = (condition, message) => { assertions += 1; if (!condition) failures.push(message); };

  try {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), tempPrefix));
    const resolvedTemp = path.resolve(tempRoot);
    if (!isInside(resolvedTemp, path.resolve(os.tmpdir())) || !path.basename(resolvedTemp).startsWith(tempPrefix)) {
      throw new Error('unsafe temporary storage path');
    }

    cordisRoot = new rt.cordis.Context();
    await cordisRoot.plugin(rt.storageMod.default);
    await cordisRoot.plugin(rt.storageJsonMod, { root: resolvedTemp });
    await cordisRoot.plugin(rt.storageDomainMod, { backend: 'json' });
    const facility = cordisRoot.get('storageDomain');
    if (!facility || typeof facility.open !== 'function') throw new Error('native storageDomain facility did not mount in the isolated Cordis root');

    const isolatedProfile = { name: 'check-desktop', dir: path.join(resolvedTemp, 'profile') };
    const hostCtx = { get(name) { if (name === 'profileContext') return isolatedProfile; return cordisRoot.get(name); } };
    const domainName = repoStore.profileDomainName(hostCtx);
    expect(typeof domainName === 'string' && /^dsh_model_relay_[0-9a-f]{24}$/.test(domainName), 'profileDomainName did not produce the expected opaque domain hash');
    expect(typeof domainName !== 'string' || (domainName.indexOf('check-desktop') === -1 && domainName.indexOf(path.basename(resolvedTemp)) === -1), 'domain name leaked isolated profile identity');

    const identity = (dir, name) => ({ get(key) { return key === 'profileContext' ? { name, dir } : cordisRoot.get(key); } });
    const alphaDir = path.join(resolvedTemp, 'profiles', 'alpha');
    const betaDir = path.join(resolvedTemp, 'profiles', 'beta');
    const alpha = repoStore.profileDomainName(identity(alphaDir, 'desktop'));
    const beta = repoStore.profileDomainName(identity(betaDir, 'desktop'));
    const alphaRenamed = repoStore.profileDomainName(identity(alphaDir, 'renamed-profile'));
    expect(alpha !== domainName && alpha !== beta, 'different profile directories must map to distinct domains');
    expect(alpha === alphaRenamed, 'profile directory must take precedence over profile display name');
    if (process.platform === 'win32') {
      const variant = alphaDir.toUpperCase() + path.sep;
      expect(alpha === repoStore.profileDomainName(identity(variant, 'desktop')), 'Windows case/trailing-separator variants of one profile directory must normalize to the same domain');
    }

    const first = await repoStore.openProfileStore(hostCtx);
    stores.push(first);
    const initial = first.view();
    expect(first.canSave === true && !first.issue, 'native storage open did not yield a writable store: ' + String(first.issue));
    expect(initial.storage === 'profile' && initial.applied === null && initial.count === 0 && Array.isArray(initial.history), 'unexpected initial store view');
    expect(initial.config && isDeepStrictEqual(initial.config, defaults), 'initial draft differs from lib/defaults.js defaults()');
    const stateFile = path.join(resolvedTemp, domainName + '.json');
    expect(!fs.existsSync(stateFile), 'storage state materialized before the first write');

    const cfg = JSON.parse(JSON.stringify(initial.config));
    cfg.models.worker.reasoningEffort = 'low';
    const saved = await first.saveDraft({ expectedRevision: initial.revision, config: cfg });
    expect(saved && saved.changed === true, 'saveDraft did not report a change');
    expect(isDeepStrictEqual(saved.state.config, cfg), 'saveDraft view did not reflect the new draft');
    expect(saved.state.history.length === 1 && isDeepStrictEqual(saved.state.history[0], initial.config), 'history did not retain the previous draft');
    expect(saved.state.revision !== initial.revision, 'revision did not change after saveDraft');
    expect(fs.existsSync(stateFile), 'native JSON backend did not write ' + domainName + '.json');

    let raw = '';
    let persisted = null;
    if (fs.existsSync(stateFile)) {
      raw = fs.readFileSync(stateFile, 'utf8');
      try { persisted = JSON.parse(raw); } catch { persisted = null; }
    }
    expect(persisted && persisted.unit && persisted.unit.name === domainName && persisted.unit.version === 1, 'persisted unit identity/version mismatch');
    expect(persisted && persisted.global && persisted.global.format === 1 && isDeepStrictEqual(persisted.global.draft, cfg) && persisted.global.applied === null, 'persisted global did not contain the saved state');
    expect(raw.indexOf('check-desktop') === -1 && raw.indexOf(resolvedTemp) === -1 && raw.indexOf(resolvedTemp.replaceAll('\\', '/')) === -1, 'persisted state leaked isolated profile identity');

    const beforeStale = first.view();
    let conflictRejected = false;
    try {
      await first.saveDraft({ expectedRevision: initial.revision, config: Object.assign({}, cfg, { instruction: 'stale write must not land' }) });
    } catch (error) { conflictRejected = error instanceof repoStore.Notice; }
    expect(conflictRejected, 'stale expectedRevision was not rejected with Notice');
    expect(isDeepStrictEqual(first.view(), beforeStale), 'stale write changed the store view');

    const applied = await first.markApplied({ expectedRevision: saved.state.revision });
    expect(applied && applied.approved === true && isDeepStrictEqual(applied.applied, cfg), 'markApplied did not record the approved config');
    if (fs.existsSync(stateFile)) {
      try { persisted = JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch { persisted = null; }
    }
    expect(persisted && isDeepStrictEqual(persisted.global.applied, cfg) && isDeepStrictEqual(persisted.global.draft, cfg), 'applied state was not persisted by the native backend');

    // Dual-domain contract: the quota guard owns a separate profile-scoped
    // domain. Open it while the relay store is open, save guard-only settings,
    // and verify the relay domain state and file stay untouched.
    const primaryBeforeGuard = first.view();
    const primaryRawBeforeGuard = fs.readFileSync(stateFile, 'utf8');
    let guardSettings = null;
    expect(repoGuard && typeof repoGuard.openGuardStore === 'function', 'lib/quota-guard.js does not export openGuardStore');
    if (repoGuard && typeof repoGuard.openGuardStore === 'function') {
      const guard = await repoGuard.openGuardStore(hostCtx);
      guardStores.push(guard);
      const guardDomain = domainName + repoGuard.GUARD_DOMAIN_SUFFIX;
      const guardInitial = guard.view();
      expect(guard.domainName === guardDomain, 'quota guard opened a different storage domain than the profile-isolated _guard domain');
      expect(guard.canSave === true && guardInitial.canSave === true && !guardInitial.issue, 'native storage open did not yield a writable quota guard store: ' + String(guardInitial.issue));
      expect(isDeepStrictEqual(guardInitial.settings, repoGuard.defaultGuardSettings()), 'initial quota guard settings differ from lib/quota-guard.js defaults');
      const guardFile = path.join(resolvedTemp, guardDomain + '.json');
      expect(!fs.existsSync(guardFile), 'guard storage state materialized before the first write');
      guardSettings = { enabled: false, reserve5hPercent: 7, reserve7dPercent: 9, quotasPath: '~/.config/magpie/guard-test-quotas.json' };
      const guardSaved = await guard.save(guardSettings, guardInitial.revision);
      expect(guardSaved && guardSaved.canSave === true && isDeepStrictEqual(guardSaved.settings, guardSettings) && guardSaved.revision !== guardInitial.revision, 'guard save did not persist settings and change its revision');
      expect(fs.existsSync(guardFile), 'native JSON backend did not write the separate guard domain file ' + guardDomain + '.json');
      let guardRaw = '';
      let guardPersisted = null;
      if (fs.existsSync(guardFile)) {
        guardRaw = fs.readFileSync(guardFile, 'utf8');
        try { guardPersisted = JSON.parse(guardRaw); } catch { guardPersisted = null; }
      }
      expect(guardPersisted && guardPersisted.unit && guardPersisted.unit.name === guardDomain && guardPersisted.unit.version === 1, 'persisted guard unit identity/version mismatch');
      expect(guardPersisted && guardPersisted.global && guardPersisted.global.format === 1 && isDeepStrictEqual(guardPersisted.global.settings, guardSettings), 'persisted guard global did not contain the saved settings');
      expect(guardRaw.indexOf('check-desktop') === -1 && guardRaw.indexOf(resolvedTemp) === -1 && guardRaw.indexOf(resolvedTemp.replaceAll('\\', '/')) === -1, 'persisted guard state leaked isolated profile identity');
      expect(isDeepStrictEqual(first.view(), primaryBeforeGuard), 'writing the guard domain changed the relay domain view');
      expect(fs.readFileSync(stateFile, 'utf8') === primaryRawBeforeGuard, 'writing the guard domain changed the relay domain file');
      await guard.close();
      guardStores.pop();
    }

    await first.close();
    stores.pop();
    const second = await repoStore.openProfileStore(hostCtx);
    stores.push(second);
    const reopened = second.view();
    expect(second.canSave === true && reopened.count === 1 && isDeepStrictEqual(reopened.config, cfg) && isDeepStrictEqual(reopened.applied, cfg) && reopened.approved === true, 'reopened store did not load the persisted draft/applied state');
    if (guardSettings && repoGuard && typeof repoGuard.openGuardStore === 'function') {
      const guardAgain = await repoGuard.openGuardStore(hostCtx);
      guardStores.push(guardAgain);
      const guardReopened = guardAgain.view();
      expect(guardAgain.canSave === true && guardReopened.canSave === true && isDeepStrictEqual(guardReopened.settings, guardSettings), 'reopened guard store did not load the persisted settings');
      expect(isDeepStrictEqual(second.view(), reopened), 'reopening the guard store changed the relay store view');
      await guardAgain.close();
      guardStores.pop();
    }
    await second.close();
    stores.pop();

    const readonly = await repoStore.openProfileStore({ get() { return undefined; }, profileContext: { name: 'check-desktop-readonly' } });
    stores.push(readonly);
    const roView = readonly.view();
    expect(readonly.canSave === false && typeof readonly.issue === 'string' && readonly.issue.length > 0 && roView.canSave === false, 'missing storageDomain did not degrade to a read-only diagnostic store');
    let readonlyRejected = false;
    try { await readonly.saveDraft({ expectedRevision: roView.revision, config: roView.config }); }
    catch (error) { readonlyRejected = error instanceof repoStore.Notice; }
    expect(readonlyRejected, 'read-only store accepted a write');
    await readonly.close();
    stores.pop();
    if (repoGuard && typeof repoGuard.openGuardStore === 'function') {
      const readonlyGuard = await repoGuard.openGuardStore({ get() { return undefined; } });
      guardStores.push(readonlyGuard);
      const roGuardView = readonlyGuard.view();
      expect(readonlyGuard.canSave === false && roGuardView.canSave === false && typeof roGuardView.issue === 'string' && roGuardView.issue.length > 0, 'missing storageDomain did not degrade the guard store to a read-only diagnostic store');
      let readonlyGuardRejected = false;
      try { await readonlyGuard.save(repoGuard.defaultGuardSettings(), roGuardView.revision); }
      catch (error) { readonlyGuardRejected = error instanceof repoStore.Notice; }
      expect(readonlyGuardRejected, 'read-only guard store accepted a write');
      await readonlyGuard.close();
      guardStores.pop();
    }
  } catch (error) {
    failures.push(error && error.message || String(error));
  } finally {
    for (const guardStore of guardStores.reverse()) {
      try { await guardStore.close(); } catch { /* best-effort close before cleanup */ }
    }
    for (const store of stores.reverse()) {
      try { await store.close(); } catch { /* best-effort close before cleanup */ }
    }
    if (cordisRoot) {
      try { await cordisRoot.fiber.dispose(); } catch { /* isolated container disposal */ }
    }
    if (tempRoot) {
      const resolvedTemp = path.resolve(tempRoot);
      const safe = isInside(resolvedTemp, path.resolve(os.tmpdir())) && path.basename(resolvedTemp).startsWith(tempPrefix);
      let cleanupOk = false;
      let cleanupDetail = 'unsafe temporary path was not removed';
      if (safe) {
        try {
          fs.rmSync(resolvedTemp, { recursive: true, force: true });
          cleanupOk = !fs.existsSync(resolvedTemp);
          cleanupDetail = cleanupOk ? 'isolated temporary storage root removed after use' : 'temporary storage root still exists after cleanup';
        } catch (error) { cleanupDetail = 'cleanup failed: ' + (error.message || String(error)); }
      }
      record('storage.temp-cleanup', cleanupOk, cleanupDetail);
    }
  }
  if (failures.length) record('storage.native-contract', false, failures.join('; '));
  else record('storage.native-contract', true, assertions + ' assertions passed with native dsh-storage + dsh-storage-json + dsh-storage-domain over an isolated temporary root');
}

async function run(opts) {
  const issues = [];
  const checks = [];
  const addIssue = (severity, code, message) => { issues.push({ severity, code, message: String(message) }); };
  const warn = (code, message) => addIssue('warning', code, message);
  const record = (name, ok, detail = '') => {
    checks.push({ name, ok: Boolean(ok), detail: String(detail) });
    if (!ok) addIssue('error', name, detail || name);
    return Boolean(ok);
  };

  const rt = await loadRuntime();
  const runtime = {
    dshVersion: rt.runtimeVersion, cliManifestVersion: rt.cliVersion,
    electron: process.versions.electron || null, node: process.versions.node || null,
    platform: process.platform, arch: process.arch, installDir: rt.installDir,
  };
  const report = {
    tool: TOOL, reportVersion: 1, ok: false, exitCode: 2, runtime,
    configSource: null, checks, issues, summary: null, compiled: null, coverage: null,
  };
  if (rt.runtimeVersion !== TARGET_DSH) warn('dsh-version-not-target', 'DSH runtime version is ' + rt.runtimeVersion + ', not the targeted ' + TARGET_DSH + '; results describe this runtime only.');
  if (rt.cliVersion !== rt.runtimeVersion) warn('dsh-version-mismatch', 'CLI manifest version ' + rt.cliVersion + ' differs from app-boot runtime version ' + rt.runtimeVersion + '; compatibility checks use the runtime version.');

  // ---- Repository manifest and entry ----
  let repoManifest = null;
  try { repoManifest = readJson(path.join(REPO_ROOT, 'package.json'), 'repository package.json'); }
  catch (error) { record('manifest.readable', false, error.message); }
  if (repoManifest) {
    const manifestProblems = [];
    if (repoManifest.name !== BUNDLE_NAME) manifestProblems.push('name must be ' + BUNDLE_NAME);
    if (!repoManifest.engines || typeof repoManifest.engines.dsh !== 'string') manifestProblems.push('engines.dsh is missing');
    if (!repoManifest.dsh || !isPlainRecord(repoManifest.dsh.bundle) || typeof repoManifest.dsh.bundle.patch !== 'string') manifestProblems.push('dsh.bundle.patch declaration is missing');
    record('manifest.contract', manifestProblems.length === 0, manifestProblems.length ? manifestProblems.join('; ') : (repoManifest.name + '@' + repoManifest.version + ' declares dsh.bundle.patch'));
    try {
      const unmet = rt.boot.evaluatePluginCompatibility(repoManifest, {}, rt.runtimeVersion);
      record('manifest.compatibility', !unmet, unmet ? 'unmet requirements ' + JSON.stringify(unmet.requirements) + ' against DSH ' + unmet.runtimeVersion : 'native evaluatePluginCompatibility accepts engines.dsh ' + repoManifest.engines.dsh + ' on DSH ' + rt.runtimeVersion);
    } catch (error) { record('manifest.compatibility', false, 'native evaluatePluginCompatibility failed: ' + error.message); }
  }

  function resolveRepoEntry(manifest) {
    let rel = null;
    const exp = manifest.exports;
    if (typeof exp === 'string') rel = exp;
    else if (isPlainRecord(exp)) {
      const dot = exp['.'];
      if (typeof dot === 'string') rel = dot;
      else if (isPlainRecord(dot)) {
        for (const key of ['import', 'default', 'node']) if (typeof dot[key] === 'string') { rel = dot[key]; break; }
      }
    }
    if (!rel && typeof manifest.main === 'string') rel = manifest.main;
    if (!rel) rel = './index.js';
    const file = path.resolve(REPO_ROOT, rel);
    if (!isInside(file, REPO_ROOT)) throw new Error('bundle entry escapes the repository');
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new Error('bundle entry does not exist: ' + rel);
    const realFile = fs.realpathSync(file);
    if (!isInside(realFile, fs.realpathSync(REPO_ROOT))) throw new Error('bundle entry real path escapes the repository');
    return { filePath: realFile, relative: path.relative(REPO_ROOT, realFile).split(path.sep).join('/') };
  }

  function parsePatchText(text, label) {
    const parsed = rt.inc.parseEntryYaml(text);
    if (!Array.isArray(parsed) || parsed.length === 0) throw new Error(label + ' must be a non-empty YAML array of insert patches');
    const shapeErrors = [];
    parsed.forEach((entry, i) => {
      if (!isPlainRecord(entry)) { shapeErrors.push('patch[' + i + '] is not a mapping'); return; }
      const keys = Object.keys(entry);
      if (keys.length !== 1 || keys[0] !== 'insert') { shapeErrors.push('patch[' + i + '] must contain only insert'); return; }
      if (!Array.isArray(entry.insert) || entry.insert.length === 0) { shapeErrors.push('patch[' + i + '].insert must be a non-empty array'); return; }
      entry.insert.forEach((row, j) => { if (!isPlainRecord(row)) shapeErrors.push('patch[' + i + '].insert[' + j + '] is not a mapping'); });
    });
    if (shapeErrors.length) throw new Error(label + ' is outside the insert-only scope: ' + shapeErrors.join('; '));
    const expressions = countExpressions(parsed, rt.loader.isJsExpr, new Set());
    if (expressions > 0) throw new Error(label + ' contains ' + expressions + ' !!js expression(s)');
    const warnings = [];
    const applied = rt.inc.applyEntryPatches([], parsed, (message, ...args) => {
      warnings.push(String(message) + (args.length ? ' ' + args.map((value) => { try { return JSON.stringify(value); } catch { return String(value); } }).join(' ') : ''));
    });
    if (!applied || !Array.isArray(applied.data)) throw new Error(label + ' applyEntryPatches did not return rows');
    if (applied.data.length === 0) throw new Error(label + ' produced no effective rows');
    if (warnings.length) throw new Error(label + ' applyEntryPatches warnings: ' + warnings.join('; '));
    const optionIssues = [];
    for (const row of applied.data) {
      for (const issue of rt.loader.validateOptions(row, '.', false)) {
        optionIssues.push(String(issue.message) + (Array.isArray(issue.path) && issue.path.length ? ' at ' + issue.path.join('.') : ''));
      }
    }
    if (optionIssues.length) throw new Error(label + ' failed native validateOptions: ' + optionIssues.join('; '));
    return { parsed, rows: applied.data, expressions, warnings };
  }

  // ---- Repository cordis.patch.yml ----
  let repoRows = null;
  if (repoManifest) {
    try {
      const rel = repoManifest.dsh && repoManifest.dsh.bundle && repoManifest.dsh.bundle.patch;
      if (typeof rel !== 'string') throw new Error('dsh.bundle.patch is not declared');
      const patchFile = path.resolve(REPO_ROOT, rel);
      if (!isInside(patchFile, REPO_ROOT)) throw new Error('dsh.bundle.patch escapes the repository');
      if (!fs.existsSync(patchFile) || !fs.statSync(patchFile).isFile()) throw new Error('declared patch file does not exist: ' + rel);
      const parsed = parsePatchText(fs.readFileSync(patchFile, 'utf8'), 'repository patch');
      repoRows = parsed.rows;
      const row = repoRows[0];
      const ok = repoRows.length === 1 && row.id === BUNDLE_ROW_ID && row.name === BUNDLE_NAME && row.config === undefined;
      record('repo-patch.native', ok, ok
        ? 'native parseEntryYaml + applyEntryPatches + validateOptions accepted one insert-only row ' + BUNDLE_ROW_ID + ' -> ' + BUNDLE_NAME
        : 'expected exactly one row id=' + BUNDLE_ROW_ID + ' name=' + BUNDLE_NAME + ' without config; got ' + JSON.stringify(repoRows.map((item) => ({ id: item.id, name: item.name, hasConfig: item.config !== undefined }))));
    } catch (error) { record('repo-patch.native', false, error.message); }
  }

  // ---- Host entry import and optional native Config schema ----
  let hostPlugin = null;
  let hostSchema;
  let hostSchemaMode = 'no-schema';
  function checkSchema(schema, raw, label) {
    if (schema === undefined || schema === null) return 'no-schema';
    let standard;
    try { standard = schema['~standard']; } catch (error) { throw new Error(label + ': reading Config[~standard] failed: ' + error.message); }
    if (!standard || typeof standard.validate !== 'function') throw new Error(label + ': Config is not a Standard Schema (~standard.validate missing)');
    try { rt.cordis.resolveConfig({ Config: schema }, raw); return 'valid'; }
    catch (error) { throw new Error(label + ': native Config validation failed: ' + firstLines(error && error.message || String(error), 8, 1500)); }
  }
  if (repoManifest) {
    try {
      const entry = resolveRepoEntry(repoManifest);
      const ns = await import(pathToFileURL(entry.filePath).href);
      hostPlugin = rt.loader.Loader.prototype.unwrapExports(ns);
      if (hostPlugin === undefined || hostPlugin === null) throw new Error('no usable export after Loader.unwrapExports');
      try { hostSchema = hostPlugin.Config; } catch (error) { throw new Error('reading Host Config failed: ' + error.message); }
      const actionable = typeof hostPlugin === 'function' || typeof hostPlugin.apply === 'function';
      record('host.import', actionable, 'imported ' + entry.relative + ' via Loader.unwrapExports; ' + (actionable ? 'apply() is present' : 'no apply() function found'));
      if (hostSchema === undefined || hostSchema === null) {
        record('host.config-schema', true, 'Host exports no Config schema; DSH performs no schema validation for this row');
      } else {
        hostSchemaMode = 'schema-present';
        if (repoRows && repoRows[0]) {
          try { const status = checkSchema(hostSchema, repoRows[0].config, 'repository patch host row'); record('host.config-schema.bundle-row', status === 'valid' || status === 'no-schema', 'Host Config schema accepts the bundle patch row config (' + status + ')'); }
          catch (error) { record('host.config-schema.bundle-row', false, error.message); }
        }
      }
    } catch (error) { record('host.import', false, error.message); }
  }

  // ---- Compile defaults (or explicit --config) and walk compiled presets ----
  let defaults = null;
  let compile = null;
  let config = null;
  let repoStore = null;
  try {
    const compileMod = await import(pathToFileURL(path.join(REPO_ROOT, 'lib', 'compile.mjs')).href);
    const defaultsMod = await import(pathToFileURL(path.join(REPO_ROOT, 'lib', 'defaults.js')).href);
    compile = compileMod.compile;
    if (typeof compile !== 'function') throw new Error('lib/compile.mjs does not export compile()');
    if (typeof defaultsMod.defaults !== 'function') throw new Error('lib/defaults.js does not export defaults()');
    defaults = defaultsMod.defaults();
    record('repo.lib-import', true, 'imported lib/compile.mjs and lib/defaults.js from this repository');
  } catch (error) { record('repo.lib-import', false, error.message); }

  try {
    const storeMod = await import(pathToFileURL(path.join(REPO_ROOT, 'lib', 'store.js')).href);
    repoStore = storeMod;
    const missing = ['profileDomainName', 'openProfileStore', 'buildConfig'].filter((name) => typeof storeMod[name] !== 'function');
    if (typeof storeMod.Notice !== 'function') missing.push('Notice');
    record('repo.store-import', missing.length === 0, missing.length ? 'lib/store.js missing exports: ' + missing.join(', ') : 'imported lib/store.js (openProfileStore/profileDomainName/buildConfig/Notice present)');
  } catch (error) { record('repo.store-import', false, error.message); }
  let repoGuard = null;
  try {
    const guardMod = await import(pathToFileURL(path.join(REPO_ROOT, 'lib', 'quota-guard.js')).href);
    repoGuard = guardMod;
    const missing = [];
    if (typeof guardMod.openGuardStore !== 'function') missing.push('openGuardStore');
    if (typeof guardMod.defaultGuardSettings !== 'function') missing.push('defaultGuardSettings');
    if (typeof guardMod.GUARD_DOMAIN_SUFFIX !== 'string') missing.push('GUARD_DOMAIN_SUFFIX');
    record('repo.guard-import', missing.length === 0, missing.length ? 'lib/quota-guard.js missing exports: ' + missing.join(', ') : 'imported lib/quota-guard.js (openGuardStore/defaultGuardSettings/GUARD_DOMAIN_SUFFIX present)');
  } catch (error) { record('repo.guard-import', false, error.message); }

  try {
    const costGuardMod = await import(pathToFileURL(path.join(REPO_ROOT, 'lib', 'cost-guard.js')).href);
    const missing = [];
    if (typeof costGuardMod.createCostGuard !== 'function') missing.push('createCostGuard');
    const limits = costGuardMod.COST_GUARD_LIMITS;
    if (!isPlainRecord(limits)) missing.push('COST_GUARD_LIMITS');
    else {
      if (limits.subagentMaxSteps !== 200) missing.push('subagentMaxSteps=200');
      if (limits.maxActiveChildrenPerParent !== 3) missing.push('maxActiveChildrenPerParent=3');
      if (limits.duplicateWindowMs !== 600000) missing.push('duplicateWindowMs=600000');
      if (limits.pendingTtlMs !== 15000) missing.push('pendingTtlMs=15000');
    }
    record('repo.cost-guard-import', missing.length === 0, missing.length ? 'lib/cost-guard.js missing/invalid: ' + missing.join(', ') : 'imported lib/cost-guard.js (createCostGuard and fixed 200/3/600000/15000 limits present)');
  } catch (error) { record('repo.cost-guard-import', false, error.message); }

  try {
    const costRouterMod = await import(pathToFileURL(path.join(REPO_ROOT, 'lib', 'cost-router.js')).href);
    const missing = ['createCostRouter', 'chooseCandidate', 'isPeakAt'].filter((name) => typeof costRouterMod[name] !== 'function');
    if (missing.length === 0) {
      const probePolicy = {
        enabled: true,
        timezone: 'UTC',
        roleTiers: { executor: 3, helper: 1 },
        peak: { weekdays: [3], windows: [{ start: '09:00', end: '12:00' }], multiplier: 2 },
      };
      const probeCandidates = [
        { alias: 'peakAware', tier: 3, price: 0.3, peakAware: true, route: { provider: 'probe', model: 'peak' } },
        { alias: 'steadyFirst', tier: 3, price: 0.4, peakAware: false, route: { provider: 'probe', model: 'steady-1' } },
        { alias: 'steadySecond', tier: 3, price: 0.4, peakAware: false, route: { provider: 'probe', model: 'steady-2' } },
      ];
      const providers = new Set(['probe']);
      const peakAt = Date.UTC(2026, 8, 30, 10, 0);
      const offPeakAt = Date.UTC(2026, 8, 30, 13, 0);
      if (!costRouterMod.isPeakAt(probePolicy, peakAt)) missing.push('peak window start');
      if (costRouterMod.isPeakAt(probePolicy, Date.UTC(2026, 8, 30, 12, 0))) missing.push('peak window end');
      if (costRouterMod.chooseCandidate(probePolicy, 'executor', probeCandidates, providers, peakAt)?.alias !== 'steadyFirst') missing.push('peak effective price/tie-break within alias candidates');
      if (costRouterMod.chooseCandidate(probePolicy, 'executor', probeCandidates, providers, offPeakAt)?.alias !== 'peakAware') missing.push('off-peak base price');
      if (costRouterMod.chooseCandidate(probePolicy, 'executor', probeCandidates, new Set(['missing']), peakAt) !== null) missing.push('unregistered provider filter');
      if (costRouterMod.chooseCandidate(probePolicy, 'executor', [{ alias: 'unpriced', tier: 3, route: { provider: 'probe', model: 'unpriced' } }], providers, peakAt) !== null) missing.push('missing price excluded from cost selection');
    }
    record('repo.cost-router-import', missing.length === 0, missing.length ? 'lib/cost-router.js missing/invalid: ' + missing.join(', ') : 'imported lib/cost-router.js (createCostRouter, per-alias peak/effective-price/tie/unregistered/unpriced selection probes passed)');
  } catch (error) { record('repo.cost-router-import', false, error.message); }

  if (typeof compile === 'function' && defaults !== null) {
    try {
      if (opts.config) {
        const configFile = path.resolve(process.cwd(), opts.config);
        config = readJson(configFile, 'config file');
        report.configSource = configFile;
      } else { config = defaults; report.configSource = 'lib/defaults.js defaults()'; }
      if (!isPlainRecord(config)) throw new Error('config must be a JSON object');
      const compiled = compile(config);
      const parsed = parsePatchText(JSON.stringify(compiled), 'compiled patch');
      const rows = parsed.rows;
      const hostRows = rows.filter((row) => row.id === COMPILED_HOST_ID || row.name !== PRESET_PLUGIN);
      const presetRows = rows.filter((row) => row.name === PRESET_PLUGIN);
      const presetIds = new Set();
      const presetFailures = [];
      const nestedFailures = [];
      const stats = { presets: presetRows.length, nestedRows: 0, groupRows: 0, uniquePlugins: 0, pluginResolved: 0, configValid: 0, configNoSchema: 0, configInvalid: 0, delegationRows: 0 };

      const hostRow = hostRows.length === 1 ? hostRows[0] : null;
      let hostOk = Boolean(hostRow) && hostRow.name === BUNDLE_NAME;
      if (hostRow) {
        if (hostRow.id !== COMPILED_HOST_ID) hostOk = false;
        if (!isPlainRecord(hostRow.config) || !isPlainRecord(hostRow.config.routes)) hostOk = false;
        if (hostSchema !== undefined && hostSchema !== null) {
          try { checkSchema(hostSchema, hostRow.config, 'compiled host route-carrier row'); }
          catch (error) { hostOk = false; record('host.config-schema.compiled-row', false, error.message); }
        }
      }
      record('compiled.patch-native', hostRows.length === 1 && hostRow && hostOk, hostRow && hostOk
        ? 'native parseEntryYaml + applyEntryPatches + validateOptions accepted the compiled insert patch (host route carrier + ' + presetRows.length + ' presets)'
        : 'compiled patch must contain one host route-carrier row (id ' + COMPILED_HOST_ID + ', name ' + BUNDLE_NAME + ', literal routes) and only agent-preset rows');

      const pluginCache = new Map();
      async function loadPlugin(name) {
        if (!NESTED_ALLOWED.has(name) && name !== PRESET_PLUGIN) throw new Error('plugin ' + name + ' is outside the DSH builtin allowlist');
        if (!pluginCache.has(name)) {
          pluginCache.set(name, (async () => {
            let file;
            try { file = path.resolve(rt.installRequire.resolve(name)); }
            catch (error) { throw new Error('cannot resolve ' + name + ' from DSH installation anchor: ' + (error.code || error.message)); }
            if (!isInside(file, rt.nodeModulesRoot)) throw new Error(name + ' resolved outside the running DSH node_modules');
            if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new Error(name + ' did not resolve to an existing file');
            const manifestInfo = findNearestManifest(file);
            if (!manifestInfo) throw new Error('no package.json above resolved file for ' + name);
            const manifest = readJson(manifestInfo.path, 'plugin manifest');
            if (!manifest || manifest.name !== name) throw new Error('resolved package manifest does not match ' + name);
            let plugin;
            try {
              const ns = await import(pathToFileURL(file).href);
              plugin = rt.loader.Loader.prototype.unwrapExports(ns);
              if (plugin === undefined || plugin === null) throw new Error('no usable export after Loader.unwrapExports');
            } catch (error) { throw new Error('importing ' + name + ' failed: ' + firstLines(error && error.message || String(error), 8)); }
            let schema;
            try { schema = plugin.Config; } catch (error) { throw new Error('reading Config for ' + name + ' failed: ' + error.message); }
            return { name, file, manifest, plugin, schema };
          })());
        }
        return pluginCache.get(name);
      }

      const seenPluginNames = new Set();
      async function inspectNestedRows(rows, baseLabel, presetId, depth = 0) {
        if (!Array.isArray(rows)) { nestedFailures.push(baseLabel + ': rows must be an array'); return; }
        if (depth > 4) { nestedFailures.push(baseLabel + ': nested group depth exceeds 4'); return; }
        for (let index = 0; index < rows.length; index++) {
          const nested = rows[index];
          const label = baseLabel + '[' + index + ']' + (nested && typeof nested.id === 'string' ? '#' + nested.id : '');
          stats.nestedRows += 1;
          if (!isPlainRecord(nested)) { nestedFailures.push(label + ': not a mapping'); continue; }
          if (typeof nested.name === 'string') seenPluginNames.add(nested.name);
          for (const issue of rt.loader.validateOptions(nested, '.', false)) {
            nestedFailures.push(label + ': native validateOptions: ' + issue.message + (Array.isArray(issue.path) && issue.path.length ? ' at ' + issue.path.join('.') : ''));
          }
          const isGroup = nested.name === GROUP_PLUGIN;
          if (!isGroup && !NESTED_ALLOWED.has(nested.name)) { nestedFailures.push(label + ': plugin ' + String(nested.name) + ' is outside the compile.mjs allowlist'); continue; }
          if (nested.disabled !== undefined) { nestedFailures.push(label + ': compiled nested rows must not be disabled or carry expressions'); continue; }
          if (isGroup) {
            if (nested.group !== true) { nestedFailures.push(label + ': cordis:group rows must set group: true'); continue; }
            if (!Array.isArray(nested.config)) { nestedFailures.push(label + ': cordis:group config must be an array of child plugin rows'); continue; }
            if (nested.isolate !== undefined && (!isPlainRecord(nested.isolate) || Object.values(nested.isolate).some((value) => typeof value !== 'boolean'))) {
              nestedFailures.push(label + ': group isolate must map service names to booleans'); continue;
            }
            stats.groupRows += 1;
            await inspectNestedRows(nested.config, label + '.config', presetId, depth + 1);
            continue;
          }
          if (nested.group === true) { nestedFailures.push(label + ': only cordis:group rows may set group: true'); continue; }
          if (nested.name === '@deepseek-ai/dsh-tool-subagent') { stats.delegationRows += 1; delegation.push({ label, presetId, target: nested.config && nested.config.agentPreset }); }
          let loaded;
          try { loaded = await loadPlugin(nested.name); }
          catch (error) { nestedFailures.push(label + ': ' + error.message); stats.configInvalid += 1; continue; }
          stats.pluginResolved += 1;
          if (!compatibility.has(nested.name)) {
            let unmet = null; let compatError = null;
            try { unmet = rt.boot.evaluatePluginCompatibility(loaded.manifest, {}, rt.runtimeVersion); }
            catch (error) { compatError = error; }
            if (unmet) nestedFailures.push(label + ': plugin ' + nested.name + ' is incompatible with DSH ' + rt.runtimeVersion + ': ' + JSON.stringify(unmet.requirements));
            if (compatError) nestedFailures.push(label + ': compatibility check for ' + nested.name + ' failed: ' + compatError.message);
            compatibility.set(nested.name, !unmet && !compatError);
          } else if (!compatibility.get(nested.name)) {
            nestedFailures.push(label + ': plugin ' + nested.name + ' failed compatibility');
          }
          try {
            const status = checkSchema(loaded.schema, nested.config, label);
            if (status === 'valid') stats.configValid += 1;
            else stats.configNoSchema += 1;
          } catch (error) { stats.configInvalid += 1; nestedFailures.push(error.message); }
        }
      }

      // Collect preset identities and validate each preset row with the native AgentPreset Config schema.
      const presetRowsById = new Map();
      let presetSchemaFailures = 0;
      let presetModule = null;
      try { presetModule = await loadPlugin(PRESET_PLUGIN); }
      catch (error) { presetSchemaFailures += 1; presetFailures.push(error.message); }
      for (const row of presetRows) {
        const def = row.config;
        if (!isPlainRecord(def) || typeof def.id !== 'string' || def.id.length === 0 || !Array.isArray(def.plugins)) { presetFailures.push((row.id || 'preset row') + ': config must contain id and plugins'); presetSchemaFailures += 1; continue; }
        if (presetRowsById.has(def.id)) { presetFailures.push('duplicate preset id ' + def.id); presetSchemaFailures += 1; continue; }
        presetRowsById.set(def.id, row);
        if (row.id !== 'preset-' + def.id) presetFailures.push('preset ' + def.id + ': loader id should be preset-' + def.id + ', got ' + row.id);
        if (presetModule) {
          try { checkSchema(presetModule.schema, def, 'preset ' + def.id); }
          catch (error) { presetSchemaFailures += 1; presetFailures.push(error.message); }
        }
        const entryProblem = rt.presetRegistry.entryListProblem(def.plugins, 'preset ' + def.id);
        if (entryProblem !== undefined) { presetSchemaFailures += 1; presetFailures.push('preset ' + def.id + ': native entryListProblem: ' + entryProblem); }
      }
      record('compiled.preset-config', presetFailures.length === 0, presetFailures.length === 0
        ? presetRows.length + ' compiled preset rows passed native agent-preset Config validation and entryListProblem'
        : presetFailures.join('; '));
      record('compiled.preset-ids', presetRowsById.has('relay-worker') && presetRowsById.has('relay-critic'), 'compiled preset ids: ' + [...presetRowsById.keys()].join(', '));

      // Host routes must cover exactly the compiled presets, and store.buildConfig must expose them one layer deep.
      if (hostRow && hostOk) {
        const routeKeys = Object.keys(hostRow.config.routes).sort();
        const presetsSorted = [...presetRowsById.keys()].sort();
        const routesMatch = isDeepStrictEqual(routeKeys, presetsSorted);
        record('compiled.routes-match', routesMatch, routesMatch ? 'host routes cover exactly the compiled preset ids' : 'host routes ' + JSON.stringify(routeKeys) + ' do not match presets ' + JSON.stringify(presetsSorted));
        if (repoStore && typeof repoStore.buildConfig === 'function') {
          try {
            const built = repoStore.buildConfig(config);
            const expectedDefs = presetRows.map((row) => row.config);
            const consumed = isDeepStrictEqual(built.routes, hostRow.config.routes) && isDeepStrictEqual(built.defs, expectedDefs) && typeof built.hash === 'string' && built.hash.length === 64 && typeof built.content === 'string';
            record('compiled.store-consumption', consumed, consumed ? 'store.buildConfig() exposes the compiled routes and one-layer preset defs with a 64-character hash' : 'store.buildConfig() routes/defs/hash do not match the compiled patch');
          } catch (error) { record('compiled.store-consumption', false, error.message); }
        }
      }

      // Resolve and Config-validate every nested plugin row (including isolated groups); check delegation targets.
      const compatibility = new Map();
      const delegation = [];
      for (const [presetId, row] of presetRowsById) {
        await inspectNestedRows(row.config.plugins, presetId + '.plugins', presetId);
      }
      stats.uniquePlugins = seenPluginNames.size;
      record('compiled.nested-plugins', nestedFailures.length === 0, nestedFailures.length === 0
        ? stats.nestedRows + ' nested rows (' + stats.groupRows + ' group rows, ' + stats.pluginResolved + ' resolved plugin rows) across ' + stats.presets + ' presets resolved from the DSH installation anchor (' + stats.uniquePlugins + ' unique allowlisted plugins, native compatibility checked)'
        : nestedFailures.join('; '));
      record('compiled.nested-config', nestedFailures.length === 0 && stats.configInvalid === 0, 'native Config validation: valid=' + stats.configValid + ', no-schema=' + stats.configNoSchema + ', invalid=' + stats.configInvalid + ', groups=' + stats.groupRows);
      const badDelegation = delegation.filter((item) => typeof item.target !== 'string' || !presetRowsById.has(item.target));
      record('compiled.delegation-targets', badDelegation.length === 0, badDelegation.length === 0
        ? delegation.length + ' nested delegation tool row(s) reference compiled preset ids' + (delegation.length ? ' (' + [...new Set(delegation.map((item) => item.target))].join(', ') + ')' : '')
        : badDelegation.map((item) => item.label + ' references unknown preset ' + JSON.stringify(item.target)).join('; '));
      report.compiled = { configSource: report.configSource, presets: stats.presets, presetIds: [...presetRowsById.keys()], nestedRows: stats.nestedRows, groupRows: stats.groupRows, uniquePlugins: stats.uniquePlugins, config: { valid: stats.configValid, noSchema: stats.configNoSchema, invalid: stats.configInvalid }, delegationRows: stats.delegationRows };
    } catch (error) { record('compiled.patch-native', false, firstLines(error && error.message || String(error), 12)); }
  }

  // ---- Native storage contract with lib/store.js ----
  if (repoStore && typeof repoStore.openProfileStore === 'function' && typeof repoStore.profileDomainName === 'function' && defaults !== null) {
    await checkStorage({ repoStore, repoGuard, defaults, rt, record, warn });
  } else {
    record('storage.native-contract', false, 'lib/store.js exports or defaults are unavailable; storage contract not checked');
  }

  // ---- Finalize ----
  const errors = issues.filter((issue) => issue.severity === 'error').length;
  const warnings = issues.filter((issue) => issue.severity === 'warning').length;
  report.ok = errors === 0;
  report.exitCode = report.ok ? 0 : 1;
  report.summary = { checks: checks.length, passed: checks.filter((item) => item.ok).length, errors, warnings };
  report.coverage = {
    verified: [
      'Runtime anchor: DSH_NODE_EXECUTABLE (Desktop Electron as Node) matches process.execPath; DSH_INSTALL_DIR/package.json names @deepseek-ai/dsh; native app-boot getDshRuntimeVersion()=' + rt.runtimeVersion + '.',
      'Repository manifest compatibility via native evaluatePluginCompatibility, repository cordis.patch.yml and compiled defaults via native parseEntryYaml + applyEntryPatches + validateOptions, with !!js expressions rejected.',
      'Host entry import through Loader.unwrapExports; optional Host Config schema validated with native resolveConfig; compiled presets validated with native agent-preset Config and registry entryListProblem; every nested plugin resolved and imported from the DSH install anchor with manifest/compatibility/native Config checks.',
      'lib/store.js persistence contract exercised with native Cordis + dsh-storage + dsh-storage-json + dsh-storage-domain in a throwaway in-process container over an isolated temporary root: global.get/set via openProfileStore, native JSON file contents, stale-revision conflict, markApplied persistence, close and reopen, missing-storageDomain read-only fallback, and temporary directory cleanup.',
      'Dual-domain persistence contract: lib/quota-guard.js openGuardStore opens its separate profile-scoped _guard domain concurrently with the open relay store, writes and reloads guard-only settings after reopening, keeps the relay domain view and file unchanged, and degrades to a read-only guard store without storageDomain.',
    ],
    notVerified: [
      'No real DSH activation, profile/config/secret access, installation, login, server start, UI rendering, network call, model request, or session change. The Host plugin apply() is never invoked in a real DSH runtime.',
      'No live profile storage path or user profile identity is used; the storage stack is mounted only inside an isolated temporary Cordis container, not in the Desktop runtime and not against the real profile storage.',
      'Provider/model existence, credentials, runtime permissions, RPC authorization, client behavior, and actual preset activation remain outside this offline static/native-contract check.',
      'Quota guard policy evaluation, listeners, polling, model switching, RPC and UI behavior are not exercised by this native check; only its independent native storage domain is verified.',
    ],
  };
  return report;
}

function printHuman(report) {
  const lines = [];
  lines.push(TOOL + ' - offline native DSH Desktop check (no activation, no profile access, no network)');
  if (report.runtime) {
    const r = report.runtime;
    lines.push('Runtime: DSH ' + (r.dshVersion || '?') + ' (CLI manifest ' + (r.cliManifestVersion || '?') + ') | Electron ' + (r.electron || '?') + ' / Node ' + (r.node || '?') + ' | ' + (r.platform || '?') + '/' + (r.arch || '?'));
    lines.push('Install: ' + (r.installDir || '(unknown)'));
  }
  if (report.configSource) lines.push('Config: ' + report.configSource);
  if (report.error) { lines.push('', '[FATAL] ' + report.error.code + ': ' + report.error.message); return lines.join('\n'); }
  lines.push('');
  for (const check of report.checks) lines.push('[' + (check.ok ? 'PASS' : 'FAIL') + '] ' + check.name + (check.detail ? ': ' + check.detail : ''));
  const errors = report.issues.filter((issue) => issue.severity === 'error');
  const warnings = report.issues.filter((issue) => issue.severity === 'warning');
  if (errors.length) {
    lines.push(''); lines.push('Errors (' + errors.length + '):');
    for (const issue of errors.slice(0, 40)) lines.push('  [ERROR] ' + issue.code + ': ' + issue.message);
    if (errors.length > 40) lines.push('  ... ' + (errors.length - 40) + ' more error(s) in the JSON report');
  }
  if (warnings.length) {
    lines.push(''); lines.push('Warnings (' + warnings.length + '):');
    for (const issue of warnings.slice(0, 20)) lines.push('  [WARN] ' + issue.code + ': ' + issue.message);
  }
  if (report.coverage) {
    lines.push('', 'Verified:'); for (const line of report.coverage.verified) lines.push('  + ' + line);
    lines.push('Not verified:'); for (const line of report.coverage.notVerified) lines.push('  - ' + line);
  }
  if (report.compiled) {
    const c = report.compiled;
    lines.push('', 'Compiled summary: presets=' + c.presets + ' (' + c.presetIds.join(', ') + '), nestedRows=' + c.nestedRows + ', uniquePlugins=' + c.uniquePlugins + ', nested Config valid=' + c.config.valid + ' / no-schema=' + c.config.noSchema + ' / invalid=' + c.config.invalid);
  }
  lines.push('', 'Result: ' + (report.ok ? 'PASS' : 'FAIL') + ' (exit ' + report.exitCode + ') - checks=' + report.summary.checks + ' passed=' + report.summary.passed + ' errors=' + report.summary.errors + ' warnings=' + report.summary.warnings);
  return lines.join('\n');
}

(async function main() {
  let opts;
  try { opts = parseArgs(process.argv.slice(2)); }
  catch (error) { process.stderr.write(TOOL + ': ' + error.message + '\n\n' + USAGE + '\n'); process.exitCode = 2; return; }
  if (opts.help) { process.stdout.write(USAGE + '\n'); return; }
  let report;
  try { report = await run(opts); }
  catch (error) {
    const code = error instanceof FatalError ? error.code : 'INTERNAL_ERROR';
    const message = error instanceof FatalError ? error.message : firstLines(error && error.stack || String(error), 16, 3000);
    report = { tool: TOOL, reportVersion: 1, ok: false, exitCode: 2, error: { code, message }, checks: [], issues: [], summary: null, coverage: null };
  }
  if (opts.json) process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  else process.stdout.write(printHuman(report) + '\n');
  process.exitCode = report.exitCode;
})().catch((error) => { process.stderr.write(TOOL + ': unexpected error: ' + (error && error.stack || error) + '\n'); process.exitCode = 2; });
