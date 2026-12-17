import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { defaults as sourceDefaults } from '../lib/defaults.js';

const SOURCE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const COPIED_FILES = ['cli.mjs', 'lib/compile.mjs', 'lib/defaults.js', 'examples/relay.json'];

function hashBuffer(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function snapshotTree(root) {
  const entries = {};
  const walk = (directory) => {
    const items = fs.readdirSync(directory, { withFileTypes: true }).sort((left, right) => left.name.localeCompare(right.name));
    for (const item of items) {
      const full = path.join(directory, item.name);
      const relative = path.relative(root, full).split(path.sep).join('/');
      if (item.isDirectory()) {
        entries[relative] = { type: 'dir' };
        walk(full);
      } else if (item.isFile()) {
        const buffer = fs.readFileSync(full);
        entries[relative] = {
          type: 'file',
          size: buffer.length,
          mtimeMs: fs.statSync(full).mtimeMs,
          hash: hashBuffer(buffer),
        };
      } else {
        entries[relative] = { type: 'other' };
      }
    }
  };
  if (fs.existsSync(root)) walk(root);
  return entries;
}

function changedPaths(before, after) {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const changed = [];
  for (const key of [...keys].sort()) {
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) changed.push(key);
  }
  return changed;
}

function assertOnlyBindWrites(before, after, configRelative) {
  const directory = path.posix.dirname(configRelative);
  const backupRelative = (directory === '.' ? '' : directory + '/') + '.relay-backups';
  for (const relative of changedPaths(before, after)) {
    if (relative === configRelative || relative.endsWith('/' + configRelative)) continue;
    if (relative === backupRelative || relative.endsWith('/' + backupRelative)) continue;
    if (relative.includes('/' + backupRelative + '/')) continue;
    assert.fail('unexpected write outside target JSON and its backups: ' + relative);
  }
}

function writeFixtureFile(fixture, relative, value) {
  const full = path.join(fixture.workDir, ...relative.split('/'));
  fs.mkdirSync(path.dirname(full), { recursive: true });
  const raw = typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n';
  fs.writeFileSync(full, raw, 'utf8');
  return full;
}

function readText(file) {
  return fs.readFileSync(file, 'utf8');
}

function readJson(file) {
  return JSON.parse(readText(file));
}

function backupFiles(directory) {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory).filter((name) => /\.json$/.test(name)).sort();
}

function capture() {
  const chunks = [];
  return {
    write(value) { chunks.push(String(value)); return true; },
    text() { return chunks.join(''); },
  };
}

async function makeFixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'model-relay-cli-'));
  t.after(() => {
    try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best-effort temp cleanup */ }
  });
  const pluginDir = path.join(root, 'plugin fixture');
  const workDir = path.join(root, 'work cwd 中文');
  fs.mkdirSync(pluginDir, { recursive: true });
  fs.mkdirSync(workDir, { recursive: true });
  for (const relative of COPIED_FILES) {
    const destination = path.join(pluginDir, ...relative.split('/'));
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(path.join(SOURCE_ROOT, ...relative.split('/')), destination);
  }
  // Sentinels prove the CLI never touches a profile or sibling application files.
  fs.mkdirSync(path.join(root, 'fake-profile'), { recursive: true });
  fs.writeFileSync(path.join(root, 'fake-profile', 'package.json'), '{"name":"sentinel-profile"}\n');
  fs.writeFileSync(path.join(root, 'fake-profile', 'cordis.patch.yml'), '[]\n');
  const moduleUrl = pathToFileURL(path.join(pluginDir, 'cli.mjs')).href;
  const cli = await import(moduleUrl);
  assert.equal(typeof cli.runCli, 'function', 'cli.mjs should export runCli for in-process tests');
  return { root, pluginDir, workDir, runCli: cli.runCli };
}

function invoke(fixture, argv, cwd = fixture.workDir) {
  const stdout = capture();
  const stderr = capture();
  const code = fixture.runCli(argv, { cwd, stdout, stderr });
  return { code, stdout: stdout.text(), stderr: stderr.text(), output: stdout.text() + stderr.text() };
}

test('help and usage errors use documented exit codes and never touch files', async (t) => {
  const fixture = await makeFixture(t);
  const before = snapshotTree(fixture.root);

  for (const args of [['help'], [], ['--help'], ['-h']]) {
    const result = invoke(fixture, args);
    assert.equal(result.code, 0, result.output);
    assert.equal(result.stderr, '');
    for (const expected of [
      'node cli.mjs init [file]',
      'node cli.mjs check [file]',
      'node cli.mjs bind <mode> <primary|executor|helper|reviewer> <alias> [file]',
      'node cli.mjs undo [file]',
      'examples/relay.json',
      '.relay-backups/',
      '不修改 DSH Profile',
      'API 密钥',
      '模型协作中心手动导入',
      '退出码：0 成功',
    ]) assert.ok(result.stdout.includes(expected), 'help should mention ' + expected);
  }

  const invalidCases = [
    ['unknown-command'],
    ['init', 'one.json', 'two.json'],
    ['init', ''],
    ['check', 'one.json', 'two.json'],
    ['check', ''],
    ['bind'],
    ['bind', 'fast', 'helper'],
    ['bind', 'fast', 'owner', 'analyst'],
    ['bind', 'fast', 'helper', 'analyst', 'relay.json', 'extra'],
    ['bind', '', 'helper', 'analyst'],
    ['bind', 'fast', 'helper', ''],
    ['undo', 'one.json', 'two.json'],
    ['help', 'extra'],
  ];
  for (const args of invalidCases) {
    const result = invoke(fixture, args);
    assert.equal(result.code, 2, args.join(' ') + '\n' + result.output);
    assert.equal(result.stdout, '', 'usage errors should go to stderr only');
    assert.ok(result.stderr.includes('错误 [USAGE]'), result.stderr);
    assert.ok(result.stderr.includes('用法：'), result.stderr);
    assert.equal(result.stderr.includes('\n    at '), false, 'usage errors must not include stack traces');
  }
  assert.deepEqual(snapshotTree(fixture.root), before, 'help and usage failures must not write files');
});

test('init creates a fresh canonical default and refuses to overwrite existing files', async (t) => {
  const fixture = await makeFixture(t);
  const before = snapshotTree(fixture.root);
  const defaultFile = path.join(fixture.workDir, 'relay.json');
  const expected = JSON.stringify(sourceDefaults(), null, 2) + '\n';

  const created = invoke(fixture, ['init']);
  assert.equal(created.code, 0, created.output);
  assert.equal(created.stderr, '');
  assert.ok(created.stdout.includes('已创建默认配置：relay.json'));
  assert.ok(created.stdout.includes('模型协作中心手动导入'));
  assert.equal(readText(defaultFile), expected);
  assert.deepEqual(readJson(defaultFile), sourceDefaults());
  assert.equal(readText(defaultFile).charCodeAt(0) === 0xFEFF, false);
  assert.deepEqual(changedPaths(before, snapshotTree(fixture.root)), ['work cwd 中文/relay.json']);

  const afterInit = snapshotTree(fixture.root);
  const refused = invoke(fixture, ['init']);
  assert.equal(refused.code, 1);
  assert.equal(refused.stdout, '');
  assert.ok(refused.stderr.includes('错误 [FILE_EXISTS]'), refused.stderr);
  assert.deepEqual(snapshotTree(fixture.root), afterInit, 'existing default file must not be replaced');

  const nested = 'nested/deeper/custom relay.json';
  const nestedResult = invoke(fixture, ['init', nested]);
  assert.equal(nestedResult.code, 0, nestedResult.output);
  assert.equal(readText(path.join(fixture.workDir, ...nested.split('/'))), expected);
  assert.equal(invoke(fixture, ['init', nested]).code, 1);

  writeFixtureFile(fixture, 'keep.json', 'not json; DO NOT OVERWRITE');
  const keepBefore = snapshotTree(fixture.root);
  const keepResult = invoke(fixture, ['init', 'keep.json']);
  assert.equal(keepResult.code, 1);
  assert.ok(keepResult.stderr.includes('错误 [FILE_EXISTS]'));
  assert.equal(readText(path.join(fixture.workDir, 'keep.json')), 'not json; DO NOT OVERWRITE');
  assert.deepEqual(snapshotTree(fixture.root), keepBefore);
  assert.equal(fs.existsSync(path.join(fixture.workDir, '.relay-backups')), false);
});

test('check defaults to the script-relative example, prints routes only, and is strictly read-only', async (t) => {
  const fixture = await makeFixture(t);
  const localConfig = sourceDefaults();
  localConfig.models.analyst.provider = 'cwd-only-provider';
  localConfig.modes['cwd-only-mode'] = { name: 'CWD Only', role: 'execute', primary: 'worker' };
  writeFixtureFile(fixture, 'relay.json', localConfig);

  const before = snapshotTree(fixture.root);
  const result = invoke(fixture, ['check']);
  assert.equal(result.code, 0, result.output);
  assert.equal(result.stderr, '');
  for (const expected of [
    '配置有效：examples/relay.json（v1，3 个模型别名，3 个模式）',
    'quality [lead] 主模型 analyst -> magpie-responses/codex/gpt-6.3-astra (high)',
    'relay_execute -> worker -> deepseek-account/deepseek-flash (high)',
    'relay_quick -> helper -> deepseek-account/deepseek-flash (low)',
    'relay_review -> analyst -> magpie-responses/codex/gpt-6.3-astra (high)',
    'fast [execute] 主模型 worker -> deepseek-account/deepseek-flash (high)',
    'review [review] 主模型 analyst -> magpie-responses/codex/gpt-6.3-astra (high)',
    '未修改 DSH Profile',
    '模型协作中心手动导入',
  ]) assert.ok(result.stdout.includes(expected), 'check output should include ' + expected + '\n' + result.stdout);
  assert.equal(result.output.includes('cwd-only-provider'), false, 'default check must use examples/relay.json, not cwd relay.json');
  assert.equal(result.output.includes('cwd-only-mode'), false);
  assert.deepEqual(snapshotTree(fixture.root), before, 'check must not modify plugin, config or profile sentinels');

  const exported = sourceDefaults();
  exported.instruction = 'TOP_LEVEL_INSTRUCTION_MARKER_DO_NOT_PRINT';
  exported.modes.quality.instruction = 'MODE_INSTRUCTION_MARKER_DO_NOT_PRINT';
  exported.modes.fast.name = 'FAST_NAME_MARKER_DO_NOT_PRINT';
  writeFixtureFile(fixture, 'export with space.json', exported);
  const beforeExport = snapshotTree(fixture.root);
  const customResult = invoke(fixture, ['check', 'export with space.json']);
  assert.equal(customResult.code, 0, customResult.output);
  assert.equal(customResult.stderr, '');
  assert.ok(customResult.stdout.includes('配置有效：export with space.json'));
  assert.ok(customResult.stdout.includes('fast [execute]'));
  assert.equal(customResult.stdout.includes('INSTRUCTION_MARKER_DO_NOT_PRINT'), false, 'check must not echo instructions');
  assert.equal(customResult.stdout.includes('FAST_NAME_MARKER_DO_NOT_PRINT'), false);
  assert.equal(customResult.output.includes('"instruction"'), false);
  assert.deepEqual(snapshotTree(fixture.root), beforeExport);

  writeFixtureFile(fixture, 'bom.json', '\uFEFF' + JSON.stringify(sourceDefaults(), null, 2) + '\n');
  const bomResult = invoke(fixture, ['check', 'bom.json']);
  assert.equal(bomResult.code, 0, bomResult.output);
  assert.ok(bomResult.stdout.includes('3 个模型别名，3 个模式'));
});

test('check reports stable error codes without leaking sensitive values, parser text or stack traces', async (t) => {
  const fixture = await makeFixture(t);
  const cases = [];

  cases.push({
    name: 'broken.json',
    raw: '{"apiKey":"INVALID_JSON_SECRET_MARKER", "instruction": "not closed',
    code: 'INVALID_JSON',
    absent: ['INVALID_JSON_SECRET_MARKER', 'not closed', 'Unexpected token', 'position '],
  });

  {
    const config = sourceDefaults();
    config.models.analyst.apiKey = 'CREDENTIAL_SECRET_MARKER_123';
    cases.push({ name: 'credential.json', value: config, code: 'CREDENTIALS_NOT_ALLOWED', path: '$.models.analyst.apiKey', absent: ['CREDENTIAL_SECRET_MARKER_123'] });
  }
  {
    const config = sourceDefaults();
    config.instruction = 'api_key = SECRETVALUE123456';
    cases.push({ name: 'instruction-secret.json', value: config, code: 'CREDENTIALS_NOT_ALLOWED', path: '$.instruction', absent: ['SECRETVALUE123456'] });
  }
  {
    const config = sourceDefaults();
    config.modes.fast.role = 'ROLE_MARKER_X';
    cases.push({ name: 'bad-enum.json', value: config, code: 'INVALID_ENUM', path: '$.modes.fast.role', absent: ['ROLE_MARKER_X'] });
  }
  {
    const config = sourceDefaults();
    config.modes.fast.executor = 'missing-secret-alias';
    cases.push({ name: 'dangling.json', value: config, code: 'DANGLING_REFERENCE', path: '$.modes.fast.executor', absent: ['missing-secret-alias'] });
  }
  {
    const config = sourceDefaults();
    config.modes.review.reviewer = 'analyst';
    cases.push({ name: 'review-delegate.json', value: config, code: 'REVIEW_CANNOT_DELEGATE', path: '$.modes.review.reviewer', absent: [] });
  }
  {
    const config = sourceDefaults();
    config.unknownField = 'UNKNOWN_SECRET_VALUE';
    cases.push({ name: 'unknown-key.json', value: config, code: 'UNKNOWN_KEY', path: '$.unknownField', absent: ['UNKNOWN_SECRET_VALUE'] });
  }
  {
    const config = sourceDefaults();
    delete config.version;
    cases.push({ name: 'missing-key.json', value: config, code: 'MISSING_KEY', path: '$.version', absent: [] });
  }

  for (const entry of cases) {
    const target = writeFixtureFile(fixture, entry.name, entry.value !== undefined ? entry.value : entry.raw);
    const before = snapshotTree(fixture.root);
    const result = invoke(fixture, ['check', entry.name]);
    assert.equal(result.code, 1, entry.name + '\n' + result.output);
    assert.equal(result.stdout, '', entry.name + ' should fail without a route preview');
    assert.ok(result.stderr.includes('错误 [' + entry.code + ']'), entry.name + ': ' + result.stderr);
    if (entry.path) assert.ok(result.stderr.includes(entry.path), entry.name + ': ' + result.stderr);
    assert.equal(result.stderr.includes('\n    at '), false, 'must not print stack traces');
    for (const secret of entry.absent) {
      assert.equal(result.output.includes(secret), false, entry.name + ' leaked ' + secret + ': ' + result.output);
    }
    assert.deepEqual(snapshotTree(fixture.root), before, entry.name + ' check must be read-only');
    assert.equal(readText(target).length > 0, true);
  }

  const missing = invoke(fixture, ['check', 'does-not-exist.json']);
  assert.equal(missing.code, 1);
  assert.equal(missing.stdout, '');
  assert.ok(missing.stderr.includes('错误 [FILE_READ_FAILED]'));
  assert.equal(missing.stderr.includes('\n    at '), false);
});

test('bind edits only the target JSON, keeps unrelated settings, and undo walks back exact versions', async (t) => {
  const fixture = await makeFixture(t);
  const configRelative = 'configs/relay export.json';
  const configFile = writeFixtureFile(fixture, configRelative, (() => {
    const config = sourceDefaults();
    config.instruction = 'BIND_TOP_LEVEL_INSTRUCTION_DO_NOT_PRINT';
    config.modes.quality.name = '质量 · 保留';
    config.models.custom = { provider: 'public-provider', model: 'public/model:1' };
    return config;
  })());
  const originalRaw = readText(configFile);
  const original = readJson(configFile);
  const backupDir = path.join(fixture.workDir, 'configs', '.relay-backups');
  const untouchedSnapshot = snapshotTree(fixture.root);

  let before = snapshotTree(fixture.root);
  const bind1 = invoke(fixture, ['bind', 'fast', 'reviewer', 'helper', configRelative]);
  assert.equal(bind1.code, 0, bind1.output);
  assert.equal(bind1.stderr, '');
  assert.ok(bind1.stdout.includes('已更新配置：' + configRelative));
  assert.ok(bind1.stdout.includes('fast.reviewer: analyst -> helper'));
  assert.ok(bind1.stdout.includes('已保存回滚备份：'));
  assert.ok(bind1.stdout.includes('模型协作中心手动导入'));
  assert.equal(bind1.output.includes('BIND_TOP_LEVEL_INSTRUCTION_DO_NOT_PRINT'), false);
  assertOnlyBindWrites(before, snapshotTree(fixture.root), configRelative);
  const afterBind1 = readText(configFile);
  const expected1 = structuredClone(original);
  expected1.modes.fast.reviewer = 'helper';
  assert.deepEqual(JSON.parse(afterBind1), expected1);
  assert.equal(JSON.parse(afterBind1).instruction, original.instruction);
  let backups = backupFiles(backupDir);
  assert.equal(backups.length, 1);
  assert.match(backups[0], /^relay export\.json\.bind-0001-[a-f0-9]{12}\.json$/);
  assert.equal(readText(path.join(backupDir, backups[0])), originalRaw);

  before = snapshotTree(fixture.root);
  const bind2 = invoke(fixture, ['bind', 'quality', 'helper', 'worker', configRelative]);
  assert.equal(bind2.code, 0, bind2.output);
  assert.equal(bind2.stderr, '');
  assert.ok(bind2.stdout.includes('quality.helper: helper -> worker'));
  assert.equal(bind2.output.includes('BIND_TOP_LEVEL_INSTRUCTION_DO_NOT_PRINT'), false);
  assertOnlyBindWrites(before, snapshotTree(fixture.root), configRelative);
  const afterBind2 = readText(configFile);
  backups = backupFiles(backupDir);
  assert.equal(backups.length, 2);
  assert.equal(readText(path.join(backupDir, backups[1])), afterBind1);

  before = snapshotTree(fixture.root);
  const bind3 = invoke(fixture, ['bind', 'fast', 'helper', 'worker', configRelative]);
  assert.equal(bind3.code, 0, bind3.output);
  assert.ok(bind3.stdout.includes('fast.helper: （未设置） -> worker'));
  assertOnlyBindWrites(before, snapshotTree(fixture.root), configRelative);
  const afterBind3 = readText(configFile);
  assert.equal(JSON.parse(afterBind3).modes.fast.helper, 'worker');
  assert.equal(JSON.parse(afterBind3).instruction, original.instruction);
  backups = backupFiles(backupDir);
  assert.equal(backups.length, 3);

  const undo1 = invoke(fixture, ['undo', configRelative]);
  assert.equal(undo1.code, 0, undo1.output);
  assert.equal(undo1.stderr, '');
  assert.ok(undo1.stdout.includes('已回滚配置：' + configRelative));
  assert.ok(undo1.stdout.includes('模型协作中心手动导入'));
  assert.equal(undo1.output.includes('BIND_TOP_LEVEL_INSTRUCTION_DO_NOT_PRINT'), false);
  assert.equal(readText(configFile), afterBind2);
  assert.equal(backupFiles(backupDir).length, 2);

  const undo2 = invoke(fixture, ['undo', configRelative]);
  assert.equal(undo2.code, 0, undo2.output);
  assert.equal(readText(configFile), afterBind1);
  assert.equal(backupFiles(backupDir).length, 1);

  const undo3 = invoke(fixture, ['undo', configRelative]);
  assert.equal(undo3.code, 0, undo3.output);
  assert.equal(readText(configFile), originalRaw, 'undo must restore exact original bytes');
  assert.equal(backupFiles(backupDir).length, 0);

  const snapBeforeExtraUndo = snapshotTree(fixture.root);
  const undo4 = invoke(fixture, ['undo', configRelative]);
  assert.equal(undo4.code, 1);
  assert.equal(undo4.stdout, '');
  assert.ok(undo4.stderr.includes('错误 [UNDO_UNAVAILABLE]'), undo4.stderr);
  assert.equal(readText(configFile), originalRaw);
  assert.deepEqual(snapshotTree(fixture.root), snapBeforeExtraUndo);

  // Plugin code, example, fake profile and sentinels are never modified by bind/undo.
  const finalSnapshot = snapshotTree(fixture.root);
  const outsideWork = (snapshot) => Object.fromEntries(Object.entries(snapshot).filter(([key]) => !key.startsWith('work cwd 中文/')));
  assert.deepEqual(outsideWork(finalSnapshot), outsideWork(untouchedSnapshot));
  assert.ok(Object.keys(outsideWork(finalSnapshot)).some((key) => key.startsWith('plugin fixture/')));
  assert.ok(finalSnapshot['fake-profile/package.json']);
});

test('bind rejects no-ops, invalid targets and role violations without writing, and default path works', async (t) => {
  const fixture = await makeFixture(t);
  const defaultFile = writeFixtureFile(fixture, 'relay.json', (() => {
    const config = sourceDefaults();
    config.instruction = 'REJECT_CASE_INSTRUCTION_DO_NOT_PRINT';
    return config;
  })());
  const originalRaw = readText(defaultFile);
  const before = snapshotTree(fixture.root);

  const noChange = invoke(fixture, ['bind', 'fast', 'reviewer', 'analyst']);
  assert.equal(noChange.code, 0, noChange.output);
  assert.equal(noChange.stderr, '');
  assert.ok(noChange.stdout.includes('未变化'));
  assert.ok(noChange.stdout.includes('未写入文件，也未新增备份'));
  assert.equal(noChange.output.includes('REJECT_CASE_INSTRUCTION_DO_NOT_PRINT'), false);
  assert.deepEqual(snapshotTree(fixture.root), before, 'no-op bind must not create backups or files');

  const aliasMissing = invoke(fixture, ['bind', 'fast', 'reviewer', 'missing-alias']);
  assert.equal(aliasMissing.code, 1);
  assert.equal(aliasMissing.stdout, '');
  assert.ok(aliasMissing.stderr.includes('错误 [ALIAS_NOT_FOUND]'), aliasMissing.stderr);
  assert.equal(aliasMissing.output.includes('missing-alias'), false);
  assert.deepEqual(snapshotTree(fixture.root), before);

  const modeMissing = invoke(fixture, ['bind', 'absent-mode', 'reviewer', 'analyst']);
  assert.equal(modeMissing.code, 1);
  assert.ok(modeMissing.stderr.includes('错误 [MODE_NOT_FOUND]'), modeMissing.stderr);
  assert.equal(modeMissing.output.includes('absent-mode'), false);
  assert.deepEqual(snapshotTree(fixture.root), before);

  const reviewDelegate = invoke(fixture, ['bind', 'review', 'reviewer', 'analyst']);
  assert.equal(reviewDelegate.code, 1);
  assert.equal(reviewDelegate.stdout, '');
  assert.ok(reviewDelegate.stderr.includes('错误 [REVIEW_CANNOT_DELEGATE]'), reviewDelegate.stderr);
  assert.ok(reviewDelegate.stderr.includes('$.modes.review.reviewer'), reviewDelegate.stderr);
  assert.deepEqual(snapshotTree(fixture.root), before);

  const credentialAlias = invoke(fixture, ['bind', 'fast', 'reviewer', 'apiKey']);
  assert.equal(credentialAlias.code, 1);
  assert.ok(credentialAlias.stderr.includes('错误 [ALIAS_NOT_FOUND]'), credentialAlias.stderr);
  assert.deepEqual(snapshotTree(fixture.root), before);

  const badSlot = invoke(fixture, ['bind', 'fast', 'owner', 'analyst']);
  assert.equal(badSlot.code, 2);
  assert.ok(badSlot.stderr.includes('错误 [USAGE]'));
  assert.deepEqual(snapshotTree(fixture.root), before);

  const bound = invoke(fixture, ['bind', 'fast', 'reviewer', 'helper']);
  assert.equal(bound.code, 0, bound.output);
  assert.equal(bound.stderr, '');
  assert.ok(bound.stdout.includes('已更新配置：relay.json'));
  assert.equal(JSON.parse(readText(defaultFile)).modes.fast.reviewer, 'helper');
  assert.equal(JSON.parse(readText(defaultFile)).instruction, 'REJECT_CASE_INSTRUCTION_DO_NOT_PRINT');
  assert.equal(bound.output.includes('REJECT_CASE_INSTRUCTION_DO_NOT_PRINT'), false);
  assert.equal(backupFiles(path.join(fixture.workDir, '.relay-backups')).length, 1);

  const undone = invoke(fixture, ['undo']);
  assert.equal(undone.code, 0, undone.output);
  assert.equal(readText(defaultFile), originalRaw);
  assert.equal(undone.output.includes('REJECT_CASE_INSTRUCTION_DO_NOT_PRINT'), false);
  assert.equal(backupFiles(path.join(fixture.workDir, '.relay-backups')).length, 0);
});

test('undo refuses to overwrite manual edits and becomes available again after restoring matching bytes', async (t) => {
  const fixture = await makeFixture(t);
  const file = writeFixtureFile(fixture, 'manual.json', sourceDefaults());
  const originalRaw = readText(file);
  const bound = invoke(fixture, ['bind', 'fast', 'reviewer', 'helper', 'manual.json']);
  assert.equal(bound.code, 0, bound.output);
  const postBindRaw = readText(file);
  const backupDir = path.join(fixture.workDir, '.relay-backups');
  const backupsAfterBind = backupFiles(backupDir);
  assert.equal(backupsAfterBind.length, 1);

  const edited = JSON.parse(postBindRaw);
  edited.modes.fast.name = '手动修改后的名称';
  fs.writeFileSync(file, JSON.stringify(edited, null, 2) + '\n', 'utf8');
  const manualRaw = readText(file);
  const before = snapshotTree(fixture.root);
  const refused = invoke(fixture, ['undo', 'manual.json']);
  assert.equal(refused.code, 1);
  assert.equal(refused.stdout, '');
  assert.ok(refused.stderr.includes('错误 [UNDO_UNAVAILABLE]'), refused.stderr);
  assert.equal(readText(file), manualRaw, 'undo must not overwrite manual edits');
  assert.deepEqual(backupFiles(backupDir), backupsAfterBind, 'matching backup should remain available');
  assert.deepEqual(snapshotTree(fixture.root), before);

  fs.writeFileSync(file, postBindRaw, 'utf8');
  const undone = invoke(fixture, ['undo', 'manual.json']);
  assert.equal(undone.code, 0, undone.output);
  assert.equal(readText(file), originalRaw);
  assert.equal(backupFiles(backupDir).length, 0);
});

test('check and bind accept per-alias candidates and preserve candidate/cost metadata and legacy shorthand', async (t) => {
  const fixture = await makeFixture(t);
  const config = sourceDefaults();
  config.models.worker = { candidates: [
    { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high', tier: 3, price: 0.2 },
    { provider: 'magpie-responses', model: 'codex/gpt-6.2-sol', reasoningEffort: 'low', tier: 2, price: 0.5, peakAware: true },
  ] };
  config.models.helper = { candidates: [
    { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'low', tier: 1, price: 0 },
  ] };
  config.costScheduler = {
    timezone: 'UTC',
    roleTiers: { executor: 2 },
    peak: { weekdays: [1, 2, 3, 4, 5], windows: [{ start: '09:00', end: '12:00' }], multiplier: 1.5 },
  };
  const file = writeFixtureFile(fixture, 'candidates.json', config);
  const originalRaw = readText(file);
  const before = snapshotTree(fixture.root);
  const checked = invoke(fixture, ['check', 'candidates.json']);
  assert.equal(checked.code, 0, checked.output);
  assert.ok(checked.output.includes('配置有效'));
  assert.ok(checked.output.includes('deepseek-account/deepseek-flash'));
  assert.deepEqual(snapshotTree(fixture.root), before, 'check never writes files');

  const bound = invoke(fixture, ['bind', 'quality', 'executor', 'helper', 'candidates.json']);
  assert.equal(bound.code, 0, bound.output);
  const next = readJson(file);
  assert.equal(next.modes.quality.executor, 'helper');
  assert.deepEqual(next.models, config.models, 'bind preserves candidate metadata and legacy shorthand alias definitions');
  assert.deepEqual(next.costScheduler, config.costScheduler, 'bind preserves resolved costScheduler input without adding candidates')
  assert.equal(Object.hasOwn(next.costScheduler, 'candidates'), false);
  assert.equal(next.modes.quality.name, config.modes.quality.name);
  assert.equal(next.modes.quality.primary, config.modes.quality.primary);
  const undone = invoke(fixture, ['undo', 'candidates.json']);
  assert.equal(undone.code, 0, undone.output);
  assert.equal(readText(file), originalRaw);

  const invalid = sourceDefaults();
  invalid.models.worker = { candidates: [] };
  const invalidFile = writeFixtureFile(fixture, 'invalid-candidates.json', invalid);
  const invalidRaw = readText(invalidFile);
  const rejected = invoke(fixture, ['check', 'invalid-candidates.json']);
  assert.equal(rejected.code, 1);
  assert.ok(rejected.stderr.includes('INVALID_CANDIDATE'), rejected.stderr);
  assert.ok(rejected.stderr.includes('$.models.worker.candidates'), rejected.stderr);
  assert.equal(rejected.stderr.includes('SECRET'), false);
  assert.equal(readText(invalidFile), invalidRaw, 'failed check never writes the file');

  const removed = sourceDefaults();
  removed.modes.quality.primaryBackups = ['worker'];
  writeFixtureFile(fixture, 'removed-backups.json', removed);
  const removedResult = invoke(fixture, ['check', 'removed-backups.json']);
  assert.equal(removedResult.code, 1);
  assert.ok(removedResult.stderr.includes('UNKNOWN_KEY'), removedResult.stderr);
  assert.ok(removedResult.stderr.includes('$.modes.quality.primaryBackups'), removedResult.stderr);
});
