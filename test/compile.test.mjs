import test from 'node:test';
import assert from 'node:assert/strict';
import { compile, RelayConfigError, LIMITS, REASONING_EFFORTS } from '../lib/compile.mjs';
import { defaults as createDefaults } from '../lib/defaults.js';
import { normalizeRoutes } from '../lib/guard.js';
import { buildConfig, describeConfigError } from '../lib/store.js';
import fs from 'node:fs';

// Self-contained fixture: tests must keep passing when the user customizes relay.json.
const defaults = createDefaults();

function fresh() {
  return structuredClone(defaults);
}

function assertRelayError(fn, code, pathPart) {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof RelayConfigError, 'expected RelayConfigError, got ' + (error && error.name) + ': ' + (error && error.message));
    if (code !== undefined) assert.equal(error.code, code, error.message);
    if (pathPart !== undefined) assert.ok(error.path.includes(pathPart), 'expected path ' + error.path + ' to include ' + pathPart);
    return true;
  });
}

function expectError(config, code, pathPart) {
  assertRelayError(() => compile(config), code, pathPart);
}

function expectMutationError(mutate, code, pathPart) {
  const config = fresh();
  mutate(config);
  expectError(config, code, pathPart);
}

function insertOf(config = fresh(), options = undefined) {
  const patch = compile(config, options);
  assert.ok(Array.isArray(patch));
  assert.equal(patch.length, 1);
  assert.deepEqual(Object.keys(patch[0]), ['insert']);
  assert.ok(Array.isArray(patch[0].insert));
  return patch[0].insert;
}

function findPreset(insert, presetId) {
  const row = insert.find((candidate) => candidate.id !== 'model-relay' && candidate.config && candidate.config.id === presetId);
  assert.ok(row, 'missing preset ' + presetId);
  return row;
}

function plugin(row, id) {
  const found = row.config.plugins.find((candidate) => candidate.id === id);
  assert.ok(found, 'missing plugin row ' + id + ' in ' + row.id);
  return found;
}

function pluginNames(row) {
  return row.config.plugins.map((candidate) => candidate.name);
}

function subagentRows(row) {
  return row.config.plugins.filter((candidate) => candidate.name === '@deepseek-ai/dsh-tool-subagent');
}

function subagentToolNames(row) {
  return subagentRows(row).map((candidate) => candidate.config.toolName);
}

function personaOf(row) {
  return plugin(row, 'persona').config.prefix;
}

function deepFreeze(value) {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

const READ_ONLY_FS = { read: true, readImage: true, write: false, edit: false, applyPatch: false };
const FULL_FS = { read: true, readImage: true, write: true, edit: true, applyPatch: true };
const READ_ONLY_PLUGINS = [
  '@deepseek-ai/dsh-persona',
  '@deepseek-ai/dsh-agent-instructions',
  '@deepseek-ai/dsh-time-context',
  '@deepseek-ai/dsh-tool-fs',
  '@deepseek-ai/dsh-tool-fs-search',
  '@deepseek-ai/dsh-skill-filesystem',
  '@deepseek-ai/dsh-tool-skill',
];

test('self-contained fixture matches the agreed default configuration', () => {
  assert.deepEqual(defaults, {
    version: 1,
    models: {
      analyst: { provider: 'magpie-responses', model: 'codex/gpt-6.3-astra', reasoningEffort: 'high' },
      worker: { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' },
      helper: { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'low' },
    },
    modes: {
      quality: { name: '接力 · 质量协作', role: 'lead', primary: 'analyst', executor: 'worker', helper: 'helper', reviewer: 'analyst' },
      fast: { name: '接力 · 快省协作', role: 'execute', primary: 'worker', reviewer: 'analyst' },
      review: { name: '接力 · 只读审阅', role: 'review', primary: 'analyst' },
    },
  });
});

test('default compile returns one insert patch, Host route row first, then five preset rows', () => {
  const insert = insertOf();
  const routes = insert[0].config.routes;
  assert.deepEqual(insert[0], {
    id: 'model-relay',
    name: 'dsh-model-relay',
    config: {
      routes: {
        'relay-quality': {
          role: 'lead',
          primary: { provider: 'magpie-responses', model: 'codex/gpt-6.3-astra', reasoningEffort: 'high' },
          targets: {
            relay_execute: { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' },
            relay_quick: { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'low' },
            relay_review: { provider: 'magpie-responses', model: 'codex/gpt-6.3-astra', reasoningEffort: 'high' },
          },
        },
        'relay-fast': {
          role: 'execute',
          primary: { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' },
          targets: {
            relay_review: { provider: 'magpie-responses', model: 'codex/gpt-6.3-astra', reasoningEffort: 'high' },
          },
        },
        'relay-review': {
          role: 'review',
          primary: { provider: 'magpie-responses', model: 'codex/gpt-6.3-astra', reasoningEffort: 'high' },
          targets: {},
        },
        'relay-worker': { role: 'execute', targets: {} },
        'relay-critic': { role: 'review', targets: {} },
      },
    },
  });
  assert.equal(Object.hasOwn(routes['relay-worker'], 'primary'), false);
  assert.equal(Object.hasOwn(routes['relay-critic'], 'primary'), false);
  assert.deepEqual(Object.keys(routes), ['relay-quality', 'relay-fast', 'relay-review', 'relay-worker', 'relay-critic']);

  assert.deepEqual(insert.slice(1).map((row) => [row.id, row.name, row.config.id]), [
    ['preset-relay-quality', '@deepseek-ai/dsh-agent-preset', 'relay-quality'],
    ['preset-relay-fast', '@deepseek-ai/dsh-agent-preset', 'relay-fast'],
    ['preset-relay-review', '@deepseek-ai/dsh-agent-preset', 'relay-review'],
    ['preset-relay-worker', '@deepseek-ai/dsh-agent-preset', 'relay-worker'],
    ['preset-relay-critic', '@deepseek-ai/dsh-agent-preset', 'relay-critic'],
  ]);
  assert.equal(new Set(insert.map((row) => row.id)).size, insert.length);
  for (const row of insert.slice(1)) {
    assert.deepEqual(Object.keys(row).sort(), ['config', 'id', 'name']);
    assert.deepEqual(Object.keys(row.config).sort(), ['description', 'id', 'name', 'order', 'plugins']);
    assert.equal(row.id, 'preset-' + row.config.id);
    assert.ok(Number.isFinite(row.config.order));
    assert.ok(row.config.name.length > 0);
    assert.ok(row.config.description.length > 0);
    assert.ok(Array.isArray(row.config.plugins));
    const ids = row.config.plugins.map((entry) => entry.id);
    assert.equal(new Set(ids).size, ids.length, 'plugin row ids must be unique in ' + row.id);
    for (const entry of row.config.plugins) {
      assert.equal(typeof entry.id, 'string');
      assert.equal(typeof entry.name, 'string');
    }
  }
  assert.deepEqual(Object.keys(routes), insert.slice(1).map((row) => row.config.id));
});

test('compiled patch is pure JSON with no !!js interpolation or old collaboration plugin rows', () => {
  const patch = compile(fresh());
  const serialized = JSON.stringify(patch);
  assert.deepEqual(JSON.parse(serialized), patch);
  assert.equal(serialized.includes('!!js'), false);
  assert.equal(serialized.includes('dsh-ai-collab'), false);
  assert.equal(serialized.includes('collab-fast'), false);
  assert.equal(serialized.includes('collab-quality'), false);
  assert.equal(serialized.includes('dsh-tool-subagent-fork'), false);
  assert.equal(serialized.includes('dsh-tool-workflow'), false);
});

test('preset descriptions state the actual role, bound main model, and division of labor', () => {
  const insert = insertOf();
  const quality = findPreset(insert, 'relay-quality');
  const fast = findPreset(insert, 'relay-fast');
  const review = findPreset(insert, 'relay-review');
  const worker = findPreset(insert, 'relay-worker');
  const critic = findPreset(insert, 'relay-critic');

  assert.ok(quality.config.description.includes('只读分析主代理（lead'));
  assert.ok(quality.config.description.includes('magpie-responses/codex/gpt-6.3-astra'));
  assert.ok(quality.config.description.includes('relay_execute（主执行）'));
  assert.ok(quality.config.description.includes('relay_quick（助手）'));
  assert.ok(quality.config.description.includes('relay_review（独立复核）'));
  assert.ok(quality.config.description.includes('不直接写文件或运行命令'));

  assert.ok(fast.config.description.includes('主执行代理（execute'));
  assert.ok(fast.config.description.includes('deepseek-account/deepseek-flash'));
  assert.ok(fast.config.description.includes('经 PTC'));
  assert.ok(fast.config.description.includes('relay_review（独立复核）'));
  assert.equal(fast.config.description.includes('relay_execute'), false);
  assert.equal(fast.config.description.includes('relay_quick'), false);

  assert.ok(review.config.description.includes('独立只读审阅代理（review'));
  assert.ok(review.config.description.includes('不可委派'));
  assert.ok(review.config.description.includes('不修改、不执行'));

  assert.ok(worker.config.description.includes('内部执行子代理'));
  assert.ok(worker.config.description.includes('relay_execute 或 relay_quick'));
  assert.ok(worker.config.description.includes('agentOptions'));
  assert.ok(worker.config.description.includes('PTC'));
  assert.ok(worker.config.description.includes('不可再委派'));

  assert.ok(critic.config.description.includes('内部只读审阅子代理'));
  assert.ok(critic.config.description.includes('relay_review'));
  assert.ok(critic.config.description.includes('agentOptions'));
  assert.ok(critic.config.description.includes('不修改、不执行、不委派'));

  const custom = {
    version: 1,
    models: { a: { provider: 'p', model: 'm' } },
    modes: {
      solo: { name: 'Solo', role: 'execute', primary: 'a' },
      lead: { name: 'Lead', role: 'lead', primary: 'a', executor: 'a' },
      leadall: { name: 'Lead All', role: 'lead', primary: 'a', executor: 'a', helper: 'a', reviewer: 'a' },
    },
  };
  const customInsert = insertOf(custom);
  assert.ok(findPreset(customInsert, 'relay-solo').config.description.includes('未配置子代理'));
  const leadMinDescription = findPreset(customInsert, 'relay-lead').config.description;
  assert.ok(leadMinDescription.includes('relay_execute（主执行）'));
  assert.equal(leadMinDescription.includes('relay_quick'), false);
  assert.equal(leadMinDescription.includes('relay_review'), false);
  const leadAllDescription = findPreset(customInsert, 'relay-leadall').config.description;
  assert.ok(leadAllDescription.includes('relay_execute（主执行）'));
  assert.ok(leadAllDescription.includes('relay_quick（助手）'));
  assert.ok(leadAllDescription.includes('relay_review（独立复核）'));
});

test('permission wording allows explicitly authorized workspace plugin work and respects approvals', () => {
  const insert = insertOf();
  const qualityText = personaOf(findPreset(insert, 'relay-quality'));
  const workerText = personaOf(findPreset(insert, 'relay-worker'));
  for (const text of [qualityText, workerText]) {
    assert.ok(text.includes('明确授权'));
    assert.ok(text.includes('不得擅改未授权范围'));
    assert.ok(text.includes('权限审批'));
    assert.equal(text.includes('插件或工作区之外'), false);
  }
  assert.ok(workerText.includes('若任务本身获授权开发工作区插件'));
  assert.ok(workerText.includes('也只在交办范围内进行'));
});

test('quality lead has only read/search/skill tools and delegates to all configured targets', () => {
  const insert = insertOf();
  const row = findPreset(insert, 'relay-quality');
  const names = pluginNames(row);
  for (const name of [
    ...READ_ONLY_PLUGINS,
    '@deepseek-ai/dsh-tool-subagent-control',
    '@deepseek-ai/dsh-tool-subagent',
  ]) assert.ok(names.includes(name), 'missing ' + name);
  for (const forbidden of [
    '@deepseek-ai/dsh-tool-bash',
    '@deepseek-ai/dsh-tool-pwsh',
    '@deepseek-ai/dsh-tool-jobs',
    '@deepseek-ai/dsh-tool-registry-ptc',
    '@deepseek-ai/dsh-tool-subagent-fork',
  ]) assert.equal(names.includes(forbidden), false, 'lead must not mount ' + forbidden);

  assert.deepEqual(plugin(row, 'tool-fs').config, READ_ONLY_FS);
  assert.deepEqual(plugin(row, 'tool-fs-search').config, { sampleOverCapGlobResults: false });
  assert.deepEqual(plugin(row, 'tool-subagent-control').config, { interrupt: false });
  assert.equal(row.config.plugins.filter((entry) => entry.name === '@deepseek-ai/dsh-tool-subagent-control').length, 1);

  const subagents = subagentRows(row);
  assert.deepEqual(subagents.map((entry) => entry.config), [
    {
      provider: 'spawn',
      toolName: 'relay_execute',
      agentPreset: 'relay-worker',
      agentOptions: { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' },
      maxDepth: 1,
    },
    {
      provider: 'spawn',
      toolName: 'relay_quick',
      agentPreset: 'relay-worker',
      agentOptions: { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'low' },
      maxDepth: 1,
    },
    {
      provider: 'spawn',
      toolName: 'relay_review',
      agentPreset: 'relay-critic',
      agentOptions: { provider: 'magpie-responses', model: 'codex/gpt-6.3-astra', reasoningEffort: 'high' },
      maxDepth: 1,
    },
  ]);
  for (const entry of subagents) {
    assert.equal(entry.config.maxDepth, 1);
    assert.equal(entry.config.provider, 'spawn');
    assert.notEqual(entry.config.toolName, 'subagent');
  }

  const text = personaOf(row);
  for (const token of [
    '{{model}}', 'relay_execute', 'relay_quick', 'relay_review',
    '自包含合同', '写入域', 'wait_agent', '实际读取', 'send_message',
    '独立复核', '每次实质变更完成后', '不可用', '披露',
    '旧会话只读交接', '如实报告', '权限', 'read_image',
  ]) assert.ok(text.includes(token), 'quality persona must mention ' + token);
  assert.equal(text.includes('run_code'), false, 'lead preset is not PTC');
});

test('fast execute mode uses full PTC toolchain and only the configured reviewer target', () => {
  const insert = insertOf(fresh(), { platform: 'win32' });
  const row = findPreset(insert, 'relay-fast');
  const names = pluginNames(row);
  for (const name of [
    '@deepseek-ai/dsh-persona',
    '@deepseek-ai/dsh-agent-instructions',
    '@deepseek-ai/dsh-time-context',
    '@deepseek-ai/dsh-tool-fs',
    '@deepseek-ai/dsh-tool-fs-search',
    '@deepseek-ai/dsh-tool-pwsh',
    '@deepseek-ai/dsh-tool-jobs',
    '@deepseek-ai/dsh-skill-filesystem',
    '@deepseek-ai/dsh-tool-skill',
    '@deepseek-ai/dsh-tool-registry-ptc',
    '@deepseek-ai/dsh-tool-subagent-control',
    '@deepseek-ai/dsh-tool-subagent',
  ]) assert.ok(names.includes(name), 'missing ' + name);
  assert.equal(names.includes('@deepseek-ai/dsh-tool-bash'), false);
  assert.equal(names.includes('@deepseek-ai/dsh-tool-subagent-fork'), false);
  assert.deepEqual(plugin(row, 'tool-fs').config, FULL_FS);
  assert.deepEqual(plugin(row, 'tool-subagent-control').config, { interrupt: false });
  assert.deepEqual(subagentToolNames(row), ['relay_review']);
  assert.deepEqual(subagentRows(row)[0].config, {
    provider: 'spawn',
    toolName: 'relay_review',
    agentPreset: 'relay-critic',
    agentOptions: { provider: 'magpie-responses', model: 'codex/gpt-6.3-astra', reasoningEffort: 'high' },
    maxDepth: 1,
  });
  const text = personaOf(row);
  for (const token of ['run_code', 'PTC', 'relay_review', 'wait_agent', '自包含合同', '写入域', '每次实质变更完成后', '披露', '旧会话只读交接', '权限']) {
    assert.ok(text.includes(token), 'fast persona must mention ' + token);
  }
  assert.equal(text.includes('relay_execute'), false);
  assert.equal(text.includes('relay_quick'), false);
});

test('worker and critic child presets never mount delegation tools and have the right tool domains', () => {
  const insert = insertOf(fresh(), { platform: 'win32' });
  const worker = findPreset(insert, 'relay-worker');
  const critic = findPreset(insert, 'relay-critic');

  assert.deepEqual(pluginNames(worker), [
    '@deepseek-ai/dsh-persona',
    '@deepseek-ai/dsh-agent-instructions',
    '@deepseek-ai/dsh-time-context',
    '@deepseek-ai/dsh-tool-fs',
    '@deepseek-ai/dsh-tool-fs-search',
    '@deepseek-ai/dsh-tool-pwsh',
    '@deepseek-ai/dsh-tool-jobs',
    '@deepseek-ai/dsh-skill-filesystem',
    '@deepseek-ai/dsh-tool-skill',
    '@deepseek-ai/dsh-tool-registry-ptc',
    'cordis:group',
  ]);
  assert.deepEqual(plugin(worker, 'tool-fs').config, FULL_FS);
  assert.equal(subagentRows(worker).length, 0, 'worker must not delegate');
  assert.equal(pluginNames(worker).includes('@deepseek-ai/dsh-tool-subagent-control'), false);
  assert.ok(pluginNames(worker).includes('@deepseek-ai/dsh-tool-registry-ptc'));
  const workerText = personaOf(worker);
  for (const token of ['run_code', 'PTC', '旧会话只读交接', '如实报告', '权限', '写入域', '不委派']) {
    assert.ok(workerText.includes(token), 'worker persona must mention ' + token);
  }
  for (const forbidden of ['wait_agent', 'relay_execute', 'relay_quick', 'relay_review', '每次实质变更完成后']) {
    assert.equal(workerText.includes(forbidden), false, 'worker persona must not mention ' + forbidden);
  }

  assert.deepEqual(pluginNames(critic), [...READ_ONLY_PLUGINS, 'cordis:group']);
  assert.deepEqual(plugin(critic, 'tool-fs').config, READ_ONLY_FS);
  assert.equal(subagentRows(critic).length, 0, 'critic must not delegate');
  assert.equal(pluginNames(critic).includes('@deepseek-ai/dsh-tool-subagent-control'), false);
  for (const forbidden of ['@deepseek-ai/dsh-tool-bash', '@deepseek-ai/dsh-tool-pwsh', '@deepseek-ai/dsh-tool-jobs', '@deepseek-ai/dsh-tool-registry-ptc']) {
    assert.equal(pluginNames(critic).includes(forbidden), false);
  }
  const criticText = personaOf(critic);
  for (const token of ['read', 'read_image', 'glob', 'grep', 'skill', '不委派', '旧会话只读交接', '如实报告', '权限', '未验证']) {
    assert.ok(criticText.includes(token), 'critic persona must mention ' + token);
  }
  assert.equal(criticText.includes('wait_agent'), false);
  assert.equal(criticText.includes('run_code'), false);
});

test('review mode is read-only and cannot delegate even when top-level instruction is present', () => {
  const config = fresh();
  config.instruction = '任何情况下都不要改动文件。';
  const insert = insertOf(config);
  const row = findPreset(insert, 'relay-review');
  assert.deepEqual(pluginNames(row), [...READ_ONLY_PLUGINS, 'cordis:group']);
  assert.deepEqual(plugin(row, 'tool-fs').config, READ_ONLY_FS);
  assert.equal(subagentRows(row).length, 0);
  assert.equal(pluginNames(row).includes('@deepseek-ai/dsh-tool-subagent-control'), false);
  assert.equal(pluginNames(row).includes('@deepseek-ai/dsh-tool-subagent-fork'), false);
  assert.equal(pluginNames(row).includes('@deepseek-ai/dsh-tool-registry-ptc'), false);
  const text = personaOf(row);
  for (const token of ['read', 'read_image', 'glob', 'grep', 'skill', '不委派', '旧会话只读交接', '如实报告', '权限', '任何情况下都不要改动文件。']) {
    assert.ok(text.includes(token), 'review persona must mention ' + token);
  }
  assert.equal(text.includes('wait_agent'), false);
  assert.equal(text.includes('run_code'), false);
  assert.equal(text.includes('## 补充要求'), true);
  assert.equal(text.includes('### 本预设的通用补充要求'), true);
  assert.equal(text.includes('### 当前模式的补充要求'), false);
});

test('shell row is chosen at compile time: win32 uses pwsh, all other platforms use bash', () => {
  const win = insertOf(fresh(), { platform: 'win32' });
  const linux = insertOf(fresh(), { platform: 'linux' });
  const mac = insertOf(fresh(), { platform: 'darwin' });
  const auto = insertOf(fresh());
  const autoShell = '@deepseek-ai/dsh-' + (process.platform === 'win32' ? 'tool-pwsh' : 'tool-bash');
  for (const presetId of ['relay-fast', 'relay-worker']) {
    assert.ok(pluginNames(findPreset(auto, presetId)).includes(autoShell));
  }
  for (const [insert, shell, other] of [[win, 'tool-pwsh', 'tool-bash'], [linux, 'tool-bash', 'tool-pwsh'], [mac, 'tool-bash', 'tool-pwsh']]) {
    for (const presetId of ['relay-fast', 'relay-worker']) {
      const names = pluginNames(findPreset(insert, presetId));
      assert.ok(names.includes('@deepseek-ai/dsh-' + shell), presetId + ' should mount ' + shell);
      assert.equal(names.includes('@deepseek-ai/dsh-' + other), false, presetId + ' must not mount ' + other);
    }
  }
  assert.equal(JSON.stringify(win).includes('"disabled":'), false, 'no serialized disabled flags are needed');
  assert.equal(JSON.stringify(win).includes('!!js'), false);
});

test('custom modes, custom aliases, omitted efforts and omitted targets compile strictly from configured references', () => {
  const config = {
    version: 1,
    instruction: '所有回复保持简洁。',
    models: {
      alpha: { provider: 'vendor-a', model: 'family/model-1' },
      beta: { provider: 'vendor-b', model: 'model-b', reasoningEffort: 'medium' },
      gamma: { provider: 'vendor-c', model: 'm.c:tag' },
    },
    modes: {
      'solo-exec': { name: 'Solo Execute', role: 'execute', primary: 'alpha' },
      'lead-min': { name: 'Lead Minimal', role: 'lead', primary: 'beta', executor: 'alpha' },
      'lead-full': { name: 'Lead Full', role: 'lead', primary: 'beta', executor: 'alpha', helper: 'beta', reviewer: 'gamma' },
      'review-x': { name: 'Review X', role: 'review', primary: 'gamma', instruction: '只检查安全边界。' },
    },
  };
  const insert = insertOf(config, { platform: 'linux' });
  const routes = insert[0].config.routes;
  assert.deepEqual(routes['relay-solo-exec'], {
    role: 'execute',
    primary: { provider: 'vendor-a', model: 'family/model-1' },
    targets: {},
  });
  assert.equal(Object.hasOwn(routes['relay-solo-exec'].primary, 'reasoningEffort'), false);
  assert.deepEqual(routes['relay-lead-min'], {
    role: 'lead',
    primary: { provider: 'vendor-b', model: 'model-b', reasoningEffort: 'medium' },
    targets: { relay_execute: { provider: 'vendor-a', model: 'family/model-1' } },
  });
  assert.equal(Object.hasOwn(routes['relay-lead-min'].targets.relay_execute, 'reasoningEffort'), false);
  assert.deepEqual(routes['relay-lead-full'], {
    role: 'lead',
    primary: { provider: 'vendor-b', model: 'model-b', reasoningEffort: 'medium' },
    targets: {
      relay_execute: { provider: 'vendor-a', model: 'family/model-1' },
      relay_quick: { provider: 'vendor-b', model: 'model-b', reasoningEffort: 'medium' },
      relay_review: { provider: 'vendor-c', model: 'm.c:tag' },
    },
  });
  assert.equal(Object.hasOwn(routes['relay-lead-full'].targets.relay_review, 'reasoningEffort'), false);
  assert.deepEqual(routes['relay-review-x'], {
    role: 'review',
    primary: { provider: 'vendor-c', model: 'm.c:tag' },
    targets: {},
  });
  assert.deepEqual(Object.keys(routes).slice(-2), ['relay-worker', 'relay-critic']);

  assert.deepEqual(insert.slice(1).map((row) => row.id), [
    'preset-relay-solo-exec', 'preset-relay-lead-min', 'preset-relay-lead-full',
    'preset-relay-review-x', 'preset-relay-worker', 'preset-relay-critic',
  ]);

  const solo = findPreset(insert, 'relay-solo-exec');
  assert.ok(pluginNames(solo).includes('@deepseek-ai/dsh-tool-registry-ptc'));
  assert.ok(pluginNames(solo).includes('@deepseek-ai/dsh-tool-bash'));
  assert.equal(subagentRows(solo).length, 0);
  assert.equal(pluginNames(solo).includes('@deepseek-ai/dsh-tool-subagent-control'), false);
  const soloText = personaOf(solo);
  assert.ok(soloText.includes('所有回复保持简洁。'));
  assert.ok(soloText.includes('### 本预设的通用补充要求'));
  assert.equal(soloText.includes('只检查安全边界。'), false);
  assert.equal(soloText.includes('wait_agent'), false);
  assert.equal(soloText.includes('relay_review'), false);
  assert.equal(soloText.includes('### 当前模式的补充要求'), false);

  const leadMin = findPreset(insert, 'relay-lead-min');
  assert.deepEqual(subagentToolNames(leadMin), ['relay_execute']);
  assert.ok(pluginNames(leadMin).includes('@deepseek-ai/dsh-tool-subagent-control'));
  const leadMinText = personaOf(leadMin);
  assert.ok(leadMinText.includes('relay_execute'));
  assert.ok(leadMinText.includes('wait_agent'));
  assert.ok(leadMinText.includes('未配置独立复核'));
  assert.equal(leadMinText.includes('relay_quick'), false);
  assert.equal(leadMinText.includes('relay_review'), false);
  assert.equal(leadMinText.includes('每次实质变更完成后'), false);

  const leadFull = findPreset(insert, 'relay-lead-full');
  assert.deepEqual(subagentToolNames(leadFull), ['relay_execute', 'relay_quick', 'relay_review']);
  assert.deepEqual(subagentRows(leadFull).map((entry) => entry.config.agentPreset), ['relay-worker', 'relay-worker', 'relay-critic']);
  assert.ok(personaOf(leadFull).includes('每次实质变更完成后'));

  const reviewX = findPreset(insert, 'relay-review-x');
  assert.equal(subagentRows(reviewX).length, 0);
  const reviewText = personaOf(reviewX);
  assert.equal(reviewText.split('## 补充要求').length, 2);
  const modeAt = reviewText.indexOf('### 当前模式的补充要求');
  const globalAt = reviewText.indexOf('### 本预设的通用补充要求');
  assert.ok(modeAt > 0 && globalAt > modeAt);
  assert.ok(reviewText.includes('只检查安全边界。'));
  assert.ok(reviewText.includes('所有回复保持简洁。'));

  const worker = findPreset(insert, 'relay-worker');
  const critic = findPreset(insert, 'relay-critic');
  for (const row of [worker, critic]) {
    const text = personaOf(row);
    assert.ok(text.includes('所有回复保持简洁。'));
    assert.ok(text.includes('### 本预设的通用补充要求'));
    assert.equal(text.includes('只检查安全边界。'), false);
    assert.equal(text.includes('### 当前模式的补充要求'), false);
  }
});

test('mode and top-level instructions are trimmed, newline-normalized, and kept only on the intended presets', () => {
  const config = fresh();
  config.instruction = '  顶层补充\r\n第二行  ';
  config.modes.fast.instruction = '  模式补充\r\n第二行  ';
  const insert = insertOf(config);

  const fast = personaOf(findPreset(insert, 'relay-fast'));
  assert.equal(fast.includes('\r'), false);
  assert.ok(fast.includes('### 当前模式的补充要求\n\n模式补充\n第二行'));
  assert.ok(fast.includes('### 本预设的通用补充要求\n\n顶层补充\n第二行'));
  assert.equal(fast.split('## 补充要求').length, 2);
  assert.equal(fast.includes('  模式补充'), false);

  const quality = personaOf(findPreset(insert, 'relay-quality'));
  assert.ok(quality.includes('### 本预设的通用补充要求\n\n顶层补充\n第二行'));
  assert.equal(quality.includes('### 当前模式的补充要求'), false);
  assert.equal(quality.includes('模式补充'), false);

  for (const presetId of ['relay-worker', 'relay-critic']) {
    const text = personaOf(findPreset(insert, presetId));
    assert.ok(text.includes('### 本预设的通用补充要求\n\n顶层补充\n第二行'));
    assert.equal(text.includes('模式补充'), false);
  }
});

test('blank or malformed instruction values are rejected', () => {
  for (const bad of ['', '   ', ' \n\t ', '\u0000']) {
    expectMutationError((config) => { config.instruction = bad; }, 'INVALID_STRING', '$.instruction');
    expectMutationError((config) => { config.modes.quality.instruction = bad; }, 'INVALID_STRING', '$.modes.quality.instruction');
  }
  expectMutationError((config) => { config.instruction = 42; }, 'INVALID_TYPE', '$.instruction');
  expectMutationError((config) => { config.modes.quality.instruction = ['x']; }, 'INVALID_TYPE', '$.modes.quality.instruction');
  expectMutationError((config) => { config.instruction = 'ok\u0001bad'; }, 'INVALID_STRING', '$.instruction');
  const ok = fresh();
  ok.instruction = '第一段\n\n第二段\t缩进';
  assert.doesNotThrow(() => compile(ok));
});

test('root, model, mode and route objects reject unknown, missing, wrong-typed and wrongly enumerated fields', () => {
  for (const [bad, code] of [
    [null, 'INVALID_TYPE'], [undefined, 'INVALID_TYPE'], ['x', 'INVALID_TYPE'], [42, 'INVALID_TYPE'],
    [[], 'INVALID_OBJECT'], [new Date(), 'INVALID_OBJECT'], [Object.create(null), 'INVALID_OBJECT'], [() => {}, 'INVALID_TYPE'],
  ]) expectError(bad, code);

  expectMutationError((c) => { c.extra = true; }, 'UNKNOWN_KEY', '$.extra');
  expectMutationError((c) => { c.models.analyst.temperature = 0; }, 'UNKNOWN_KEY', '$.models.analyst.temperature');
  expectMutationError((c) => { c.modes.quality.note = 'x'; }, 'UNKNOWN_KEY', '$.modes.quality.note');
  assertRelayError(() => compile(fresh(), { platform: 'win32', extra: true }), 'UNKNOWN_KEY', '$.options.extra');

  for (const key of ['version', 'models', 'modes']) {
    expectMutationError((c) => { delete c[key]; }, 'MISSING_KEY', '$.'.slice(0, 2) + key);
  }
  for (const key of ['name', 'role', 'primary']) {
    expectMutationError((c) => { delete c.modes.quality[key]; }, 'MISSING_KEY', '$.modes.quality.' + key);
  }
  for (const key of ['provider', 'model']) {
    expectMutationError((c) => { delete c.models.analyst[key]; }, 'MISSING_KEY', '$.models.analyst.' + key);
  }
  expectMutationError((c) => { delete c.modes.quality.executor; }, 'MISSING_KEY', '$.modes.quality.executor');
  expectMutationError((c) => { delete c.modes.quality.name; c.modes.quality.role = 'lead'; }, 'MISSING_KEY', '$.modes.quality.name');

  expectMutationError((c) => { c.version = 2; }, 'INVALID_ENUM', '$.version');
  expectMutationError((c) => { c.version = '1'; }, 'INVALID_ENUM', '$.version');
  expectMutationError((c) => { c.version = Number.NaN; }, 'INVALID_ENUM', '$.version');
  expectMutationError((c) => { c.modes.quality.role = 'worker'; }, 'INVALID_ENUM', '$.modes.quality.role');
  expectMutationError((c) => { c.modes.quality.role = 'admin'; }, 'INVALID_ENUM', '$.modes.quality.role');
  expectMutationError((c) => { c.modes.quality.role = 1; }, 'INVALID_TYPE', '$.modes.quality.role');
  expectMutationError((c) => { c.models.analyst.reasoningEffort = 'ultra'; }, 'INVALID_ENUM', '$.models.analyst.reasoningEffort');
  expectMutationError((c) => { c.models.analyst.reasoningEffort = ''; }, 'INVALID_STRING', '$.models.analyst.reasoningEffort');
  expectMutationError((c) => { c.models.analyst.reasoningEffort = true; }, 'INVALID_TYPE', '$.models.analyst.reasoningEffort');
  expectMutationError((c) => { c.models.analyst.reasoningEffort = undefined; }, 'INVALID_TYPE', '$.models.analyst.reasoningEffort');
  expectMutationError((c) => { c.modes.quality.helper = undefined; }, 'INVALID_TYPE', '$.modes.quality.helper');
  for (const effort of REASONING_EFFORTS) {
    const c = fresh();
    c.models.analyst.reasoningEffort = effort;
    assert.equal(compile(c)[0].insert[0].config.routes['relay-quality'].primary.reasoningEffort, effort);
  }

  for (const [mutate, code, path] of [
    [(c) => { c.models.analyst.provider = 'bad provider'; }, 'INVALID_STRING', '$.models.analyst.provider'],
    [(c) => { c.models.analyst.provider = 'bad/provider'; }, 'INVALID_STRING', '$.models.analyst.provider'],
    [(c) => { c.models.analyst.model = 'bad model'; }, 'INVALID_STRING', '$.models.analyst.model'],
    [(c) => { c.models.analyst.model = 'line\nbreak'; }, 'INVALID_STRING', '$.models.analyst.model'],
    [(c) => { c.models.analyst.model = 7; }, 'INVALID_TYPE', '$.models.analyst.model'],
    [(c) => { c.models.analyst.provider = null; }, 'INVALID_TYPE', '$.models.analyst.provider'],
    [(c) => { c.modes.quality.name = '   '; }, 'INVALID_STRING', '$.modes.quality.name'],
    [(c) => { c.modes.quality.name = 'bad\nname'; }, 'INVALID_STRING', '$.modes.quality.name'],
    [(c) => { c.modes.quality.name = 5; }, 'INVALID_TYPE', '$.modes.quality.name'],
  ]) expectMutationError(mutate, code, path);
});

test('invalid mode ids, model aliases and options are rejected', () => {
  const validMode = fresh().modes.fast;
  for (const bad of ['Quality', 'has_underscore', '-fast', 'fast-', 'fast--x', 'has space', '']) {
    const c = fresh();
    c.modes[bad] = structuredClone(validMode);
    expectError(c, 'INVALID_MODE_ID', '$.modes');
  }
  {
    const c = fresh();
    c.modes['x'.repeat(LIMITS.modeIdLength + 1)] = structuredClone(validMode);
    expectError(c, 'LIMIT_EXCEEDED', '$.modes');
  }
  for (const bad of ['1st', 'has space', 'dot.name', 'bad/alias', '_hidden', '']) {
    const c = fresh();
    c.models[bad] = { provider: 'p', model: 'm' };
    expectError(c, 'INVALID_ALIAS', '$.models');
  }
  {
    const c = fresh();
    c.models['a'.repeat(LIMITS.aliasLength + 1)] = { provider: 'p', model: 'm' };
    expectError(c, 'LIMIT_EXCEEDED', '$.models');
  }
  const upper = fresh();
  upper.models['MixedCase_Alias-1'] = { provider: 'p', model: 'm' };
  assert.doesNotThrow(() => compile(upper));

  for (const bad of [null, 'win32', 5]) {
    assertRelayError(() => compile(fresh(), bad), 'INVALID_TYPE', '$.options');
  }
  assertRelayError(() => compile(fresh(), []), 'INVALID_OBJECT', '$.options');
  assertRelayError(() => compile(fresh(), { platform: 'WIN32' }), 'INVALID_STRING', '$.options.platform');
  assertRelayError(() => compile(fresh(), { platform: '' }), 'INVALID_STRING', '$.options.platform');
  assertRelayError(() => compile(fresh(), { platform: 'a'.repeat(LIMITS.platformLength + 1) }), 'LIMIT_EXCEEDED', '$.options.platform');
  assertRelayError(() => compile(fresh(), { platform: undefined }), 'INVALID_TYPE', '$.options.platform');
});

test('dangling model references and invalid role target combinations are rejected', () => {
  expectMutationError((c) => { c.modes.fast.primary = 'missing'; }, 'DANGLING_REFERENCE', '$.modes.fast.primary');
  expectMutationError((c) => { c.modes.fast.executor = 'missing'; }, 'DANGLING_REFERENCE', '$.modes.fast.executor');
  expectMutationError((c) => { c.modes.fast.helper = 'missing'; }, 'DANGLING_REFERENCE', '$.modes.fast.helper');
  expectMutationError((c) => { c.modes.fast.reviewer = 'missing'; }, 'DANGLING_REFERENCE', '$.modes.fast.reviewer');
  expectMutationError((c) => { c.modes.quality.executor = 'toString'; }, 'DANGLING_REFERENCE', '$.modes.quality.executor');
  expectMutationError((c) => { c.modes.fast.primary = 7; }, 'INVALID_TYPE', '$.modes.fast.primary');
  expectMutationError((c) => { c.modes.fast.primary = ''; }, 'INVALID_STRING', '$.modes.fast.primary');
  for (const field of ['executor', 'helper', 'reviewer']) {
    expectMutationError((c) => { c.modes.review[field] = 'worker'; }, 'REVIEW_CANNOT_DELEGATE', '$.modes.review.' + field);
  }
  expectMutationError((c) => { c.modes.review.executor = null; }, 'REVIEW_CANNOT_DELEGATE', '$.modes.review.executor');
});

test('reserved mode ids and dangerous alias names are rejected without prototype pollution', () => {
  for (const bad of ['worker', 'critic', 'constructor', 'prototype', '__proto__']) {
    const c = fresh();
    Object.defineProperty(c.modes, bad, { value: structuredClone(c.modes.fast), enumerable: true, writable: true, configurable: true });
    expectError(c, 'RESERVED_NAME', '$.modes');
  }
  for (const bad of ['constructor', 'prototype', '__proto__']) {
    const c = fresh();
    Object.defineProperty(c.models, bad, { value: { provider: 'p', model: 'm' }, enumerable: true, writable: true, configurable: true });
    expectError(c, 'RESERVED_NAME', '$.models');
  }
  const polluted = JSON.parse(JSON.stringify(defaults).replace('"models":{', '"models":{"__proto__":{"polluted":true},'));
  expectError(polluted, 'RESERVED_NAME', '$.models');
  assert.equal(({}).polluted, undefined);
});

test('size and count limits are enforced', () => {
  const manyModels = fresh();
  for (let i = 0; Object.keys(manyModels.models).length <= LIMITS.models; i++) {
    manyModels.models['model' + i] = { provider: 'p', model: 'm' };
  }
  expectError(manyModels, 'LIMIT_EXCEEDED', '$.models');

  const manyModes = fresh();
  for (let i = 0; Object.keys(manyModes.modes).length <= LIMITS.modes; i++) {
    manyModes.modes['mode-' + i] = structuredClone(manyModes.modes.fast);
  }
  expectError(manyModes, 'LIMIT_EXCEEDED', '$.modes');

  expectMutationError((c) => { c.models.analyst.provider = 'p'.repeat(LIMITS.providerLength + 1); }, 'LIMIT_EXCEEDED', '$.models.analyst.provider');
  expectMutationError((c) => { c.models.analyst.model = 'm'.repeat(LIMITS.modelLength + 1); }, 'LIMIT_EXCEEDED', '$.models.analyst.model');
  expectMutationError((c) => { c.modes.quality.name = '名'.repeat(LIMITS.displayNameLength + 1); }, 'LIMIT_EXCEEDED', '$.modes.quality.name');
  expectMutationError((c) => { c.modes.quality.instruction = 'a'.repeat(LIMITS.instructionLength + 1); }, 'LIMIT_EXCEEDED', '$.modes.quality.instruction');
  expectMutationError((c) => { c.instruction = 'a'.repeat(LIMITS.instructionLength + 1); }, 'LIMIT_EXCEEDED', '$.instruction');

  const combined = fresh();
  combined.instruction = 'a'.repeat(LIMITS.instructionLength);
  combined.modes.quality.instruction = 'b'.repeat(LIMITS.instructionLength);
  combined.modes.fast.instruction = 'c';
  assert.ok(LIMITS.totalInstructionLength === 2 * LIMITS.instructionLength);
  expectError(combined, 'LIMIT_EXCEEDED', '$.instruction');
});

test('non-plain, accessor, sparse/odd, symbol-keyed and hidden objects are rejected without invoking getters', () => {
  expectMutationError((c) => { c.models = new Map(); }, 'INVALID_OBJECT', '$.models');
  expectMutationError((c) => { c.models.analyst = Object.assign(Object.create(null), { provider: 'p', model: 'm' }); }, 'INVALID_OBJECT', '$.models.analyst');
  expectMutationError((c) => { c.models.analyst = []; }, 'INVALID_OBJECT', '$.models.analyst');
  expectMutationError((c) => { c.models.analyst = new (class Route { constructor() { this.provider = 'p'; this.model = 'm'; } })(); }, 'INVALID_OBJECT', '$.models.analyst');
  expectMutationError((c) => { const raw = c.modes.quality; c.modes.quality = Object.assign(Object.create({ role: 'lead' }), raw); }, 'INVALID_OBJECT', '$.modes.quality');

  let getterRan = false;
  const getterConfig = fresh();
  const route = getterConfig.models.analyst;
  delete route.model;
  Object.defineProperty(route, 'model', {
    enumerable: true,
    configurable: true,
    get() { getterRan = true; throw new Error('getter must not run'); },
  });
  assertRelayError(() => compile(getterConfig), 'INVALID_OBJECT', '$.models.analyst.model');
  assert.equal(getterRan, false, 'validation must reject accessors before reading them');

  expectMutationError((c) => { c.models.analyst[Symbol('hidden')] = 'x'; }, 'INVALID_OBJECT', '$.models.analyst');
  expectMutationError((c) => { Object.defineProperty(c.models.analyst, 'hidden', { value: 'x', enumerable: false }); }, 'INVALID_OBJECT', '$.models.analyst.hidden');
  expectMutationError((c) => { Object.defineProperty(c, 'hidden', { value: 'x', enumerable: false }); }, 'INVALID_OBJECT', '$.hidden');

  const frozen = deepFreeze(fresh());
  assert.doesNotThrow(() => compile(frozen));
});

test('credentials and credential-like text are refused in fields, names and instructions', () => {
  expectMutationError((c) => { c.apiKey = 'x'; }, 'CREDENTIALS_NOT_ALLOWED', '$.apiKey');
  expectMutationError((c) => { c.token = 'abc'; }, 'CREDENTIALS_NOT_ALLOWED', '$.token');
  expectMutationError((c) => { c.models.analyst.apiKey = 'x'; }, 'CREDENTIALS_NOT_ALLOWED', '$.models.analyst.apiKey');
  expectMutationError((c) => { c.models.apiKey = { provider: 'p', model: 'm' }; }, 'CREDENTIALS_NOT_ALLOWED', '$.models.apiKey');
  expectMutationError((c) => { c.modes['api-key'] = structuredClone(c.modes.fast); }, 'CREDENTIALS_NOT_ALLOWED', '$.modes.api-key');

  const cases = [
    [(c) => { c.models.analyst.provider = 'sk-1234567890abcdef'; }, '$.models.analyst.provider'],
    [(c) => { c.models.analyst.model = 'ghp_abcdefghijklmnopqrstuvwxyz1234567890'; }, '$.models.analyst.model'],
    [(c) => { c.modes.quality.name = 'Bearer abcdefghijklmnop'; }, '$.modes.quality.name'],
    [(c) => { c.instruction = 'Authorization: Bearer abcdefghijklmnop'; }, '$.instruction'],
    [(c) => { c.modes.quality.instruction = '-----BEGIN RSA PRIVATE KEY-----\nabc'; }, '$.modes.quality.instruction'],
    [(c) => { c.instruction = '访问 https://user:secretpass@example.com/path'; }, '$.instruction'],
    [(c) => { c.instruction = 'api_key = abcdefgh12345'; }, '$.instruction'],
    [(c) => { c.instruction = '密码：12345678'; }, '$.instruction'],
  ];
  for (const [mutate, path] of cases) expectMutationError(mutate, 'CREDENTIALS_NOT_ALLOWED', path);

  const harmless = fresh();
  harmless.instruction = '请遵守 token 预算，不要把凭证写进文件；参考资料见 https://example.com/docs。';
  assert.doesNotThrow(() => compile(harmless));

  for (const text of ['密码：不要写入文件。', 'api_key = process.env.MY_API_KEY', '密码：使用密码管理器保存，不要写进说明。']) {
    const wording = fresh();
    wording.instruction = text;
    assert.doesNotThrow(() => compile(wording), 'harmless wording was rejected: ' + text);
  }
});

test('compile is pure, clones model routes, and cannot leak mutations into config or other targets', () => {
  const config = deepFreeze(fresh());
  const before = JSON.stringify(config);
  const first = compile(config);
  const second = compile(config);
  assert.equal(JSON.stringify(config), before);
  assert.deepEqual(first, second);

  const routes = first[0].insert[0].config.routes;
  assert.notEqual(routes['relay-quality'].primary, config.models.analyst);
  assert.notEqual(routes['relay-quality'].primary, routes['relay-quality'].targets.relay_review);
  routes['relay-quality'].primary.model = 'mutated';
  assert.equal(routes['relay-quality'].targets.relay_review.model, 'codex/gpt-6.3-astra');
  assert.equal(config.models.analyst.model, 'codex/gpt-6.3-astra');
  assert.equal(compile(config)[0].insert[0].config.routes['relay-quality'].primary.model, 'codex/gpt-6.3-astra');

  const noEffort = fresh();
  delete noEffort.models.analyst.reasoningEffort;
  const output = compile(noEffort)[0].insert[0].config.routes;
  assert.equal(Object.hasOwn(output['relay-quality'].primary, 'reasoningEffort'), false);
  assert.equal(Object.hasOwn(output['relay-quality'].targets.relay_review, 'reasoningEffort'), false);
  assert.equal(Object.hasOwn(noEffort.models.analyst, 'reasoningEffort'), false);
});

test('optional per-slot backups compile in order and empty/default forms add no route fields', () => {
  const plain = compile(fresh())[0].insert[0].config.routes['relay-quality'];
  assert.equal(Object.hasOwn(plain, 'primaryBackups'), false);
  assert.equal(Object.hasOwn(plain, 'targetBackups'), false);

  const config = fresh();
  config.modes.quality.primaryBackups = ['worker', 'helper'];
  config.modes.quality.executorBackups = ['analyst'];
  config.modes.quality.helperBackups = ['analyst'];
  config.modes.quality.reviewerBackups = ['worker', 'helper'];
  const routes = compile(config)[0].insert[0].config.routes;
  const quality = routes['relay-quality'];
  assert.deepEqual(quality.primaryBackups, [config.models.worker, config.models.helper]);
  assert.deepEqual(quality.targetBackups, {
    relay_execute: [config.models.analyst],
    relay_quick: [config.models.analyst],
    relay_review: [config.models.worker, config.models.helper],
  });
  assert.deepEqual(quality.targets.relay_execute, config.models.worker);
  assert.notEqual(quality.primaryBackups[0], config.models.worker, 'backup routes are cloned');
  assert.notEqual(quality.primaryBackups[0], routes['relay-fast'].primary);
  assert.equal(quality.primaryBackups[0].provider, 'deepseek-account');
  assert.equal(quality.primaryBackups[0].model, 'deepseek-flash');

  const single = fresh();
  single.modes.fast.primaryBackups = ['analyst'];
  single.modes.fast.executorBackups = [];
  single.modes.fast.helperBackups = [];
  const singleRoute = compile(single)[0].insert[0].config.routes['relay-fast'];
  assert.deepEqual(singleRoute.primaryBackups, [single.models.analyst]);
  assert.equal(Object.hasOwn(singleRoute, 'targetBackups'), false, 'empty backup arrays are omitted');
  assert.deepEqual(singleRoute.targets, {
    relay_review: { provider: 'magpie-responses', model: 'codex/gpt-6.3-astra', reasoningEffort: 'high' },
  });

  quality.primaryBackups[0].model = 'mutated';
  assert.equal(compile(config)[0].insert[0].config.routes['relay-quality'].primaryBackups[0].model, 'deepseek-flash');
  assert.equal(config.models.worker.model, 'deepseek-flash');

  const sameChains = fresh();
  sameChains.modes.quality.helper = 'worker';
  sameChains.modes.quality.executorBackups = ['analyst'];
  sameChains.modes.quality.helperBackups = ['analyst'];
  assert.doesNotThrow(() => compile(sameChains), 'identical executor/helper primary and backup chains stay distinguishable');
});

test('backup validation uses INVALID_BACKUP and existing stable codes at safe paths', () => {
  expectMutationError((c) => { c.modes.quality.primaryBackups = 'worker'; }, 'INVALID_TYPE', '$.modes.quality.primaryBackups');
  expectMutationError((c) => { c.modes.quality.primaryBackups = null; }, 'INVALID_TYPE', '$.modes.quality.primaryBackups');
  expectMutationError((c) => { c.modes.quality.primaryBackups = {}; }, 'INVALID_TYPE', '$.modes.quality.primaryBackups');
  expectMutationError((c) => { c.modes.quality.primaryBackups = [123]; }, 'INVALID_TYPE', '$.modes.quality.primaryBackups[0]');
  expectMutationError((c) => { c.modes.quality.primaryBackups = ['']; }, 'INVALID_STRING', '$.modes.quality.primaryBackups[0]');
  expectMutationError((c) => { c.modes.quality.primaryBackups = ['worker', 'helper', 'analyst']; }, 'LIMIT_EXCEEDED', '$.modes.quality.primaryBackups');
  expectMutationError((c) => { c.modes.quality.executorBackups = ['analyst', 'analyst', 'worker']; }, 'LIMIT_EXCEEDED', '$.modes.quality.executorBackups');
  expectMutationError((c) => { c.modes.quality.primaryBackups = ['missingAlias']; }, 'DANGLING_REFERENCE', '$.modes.quality.primaryBackups[0]');
  expectMutationError((c) => { c.modes.quality.primaryBackups = ['analyst']; }, 'INVALID_BACKUP', '$.modes.quality.primaryBackups[0]');
  expectMutationError((c) => { c.modes.quality.primaryBackups = ['worker', 'worker']; }, 'INVALID_BACKUP', '$.modes.quality.primaryBackups[1]');
  // Different aliases resolving to the same normalized route are also rejected within one slot.
  expectMutationError((c) => {
    c.models.analystCopy = { ...c.models.analyst };
    c.modes.quality.primaryBackups = ['analystCopy'];
  }, 'INVALID_BACKUP', '$.modes.quality.primaryBackups[0]');
  expectMutationError((c) => {
    c.models.workerCopy = { ...c.models.worker };
    c.modes.quality.executorBackups = ['workerCopy'];
  }, 'INVALID_BACKUP', '$.modes.quality.executorBackups[0]');
  expectMutationError((c) => {
    c.models.workerCopy = { ...c.models.worker };
    c.modes.quality.primaryBackups = ['worker', 'workerCopy'];
  }, 'INVALID_BACKUP', '$.modes.quality.primaryBackups[1]');
  // A backup route equal to another slot's main route remains allowed (cross-slot reuse).
  const crossSlotRoute = fresh();
  crossSlotRoute.modes.quality.executorBackups = ['analyst'];
  assert.doesNotThrow(() => compile(crossSlotRoute));
  expectMutationError((c) => { c.modes.quality.reviewerBackups = ['analyst']; }, 'INVALID_BACKUP', '$.modes.quality.reviewerBackups[0]');
  expectMutationError((c) => { c.modes.fast.executorBackups = ['analyst']; }, 'INVALID_BACKUP', '$.modes.fast.executorBackups');
  expectMutationError((c) => { c.modes.fast.helperBackups = ['analyst']; }, 'INVALID_BACKUP', '$.modes.fast.helperBackups');
  for (const field of ['executorBackups', 'helperBackups', 'reviewerBackups']) {
    expectMutationError((c) => { c.modes.review[field] = ['worker']; }, 'INVALID_BACKUP', '$.modes.review.' + field);
    expectMutationError((c) => { c.modes.review[field] = []; }, 'INVALID_BACKUP', '$.modes.review.' + field);
  }
  // Existing review main-field error remains REVIEW_CANNOT_DELEGATE.
  expectMutationError((c) => { c.modes.review.executor = 'worker'; }, 'REVIEW_CANNOT_DELEGATE', '$.modes.review.executor');

  // executor/helper cannot share the same main route while carrying different backup chains.
  expectMutationError((c) => {
    c.modes.quality.helper = 'worker';
    c.modes.quality.executorBackups = ['analyst'];
    c.modes.quality.helperBackups = ['helper'];
  }, 'INVALID_BACKUP', '$.modes.quality.executorBackups');
  expectMutationError((c) => {
    c.models.workerCopy = { ...c.models.worker };
    c.modes.quality.helper = 'workerCopy';
    c.modes.quality.executorBackups = ['analyst'];
    c.modes.quality.helperBackups = ['helper'];
  }, 'INVALID_BACKUP', '$.modes.quality.executorBackups');
  expectMutationError((c) => {
    c.modes.quality.helper = 'worker';
    c.modes.quality.helperBackups = ['analyst'];
  }, 'INVALID_BACKUP', '$.modes.quality.helperBackups');
  expectMutationError((c) => {
    c.modes.quality.helper = 'worker';
    c.modes.quality.executorBackups = ['analyst', 'helper'];
    c.modes.quality.helperBackups = ['helper', 'analyst'];
  }, 'INVALID_BACKUP', '$.modes.quality.executorBackups');


  const secretAlias = 'SECRET_ALIAS_VALUE_DO_NOT_ECHO';
  const dangling = fresh();
  dangling.modes.quality.primaryBackups = [secretAlias];
  let danglingError;
  try { compile(dangling); } catch (error) { danglingError = error; }
  assert.ok(danglingError);
  assert.equal(danglingError.code, 'DANGLING_REFERENCE');
  assert.equal(danglingError.path, '$.modes.quality.primaryBackups[0]');
  const describedDangling = describeConfigError(danglingError);
  assert.ok(describedDangling.includes('DANGLING_REFERENCE'));
  assert.ok(describedDangling.includes('$.modes.<mode>.primaryBackups[0]'));
  assert.equal(describedDangling.includes(secretAlias), false);

  const self = fresh();
  self.modes.quality.primaryBackups = ['analyst'];
  let selfError;
  try { compile(self); } catch (error) { selfError = error; }
  assert.ok(selfError);
  const describedSelf = describeConfigError(selfError);
  assert.ok(describedSelf.includes('INVALID_BACKUP'));
  assert.ok(describedSelf.includes('$.modes.<mode>.primaryBackups[0]'));
  assert.equal(describedSelf.includes('analyst'), false);
});

test('normalizeRoutes accepts only controlled target keys and at most two backup routes', () => {
  const raw = {
    'relay-x': {
      role: 'lead',
      primary: { provider: 'p', model: 'main' },
      primaryBackups: [
        { provider: 'p', model: 'b1', extra: 'ignored' },
        { provider: 'p', model: 'b2' },
        { provider: 'p', model: 'b3' },
        { bad: true },
      ],
      targets: {
        relay_execute: { provider: 'p', model: 'exec' },
        relay_review: { provider: 'p', model: 'review' },
        arbitrary: { provider: 'p', model: 'nope' },
      },
      targetBackups: {
        relay_execute: [{ provider: 'p', model: 'eb1' }, { provider: 'p', model: 'eb2' }, { provider: 'p', model: 'eb3' }],
        relay_review: [{ provider: 'p', model: 'rb1' }, { bad: true }],
        relay_quick: [{ provider: 'p', model: 'unconfigured-target' }],
        arbitrary: [{ provider: 'p', model: 'evil' }],
      },
    },
    'relay-old': { role: 'execute', primary: { provider: 'p', model: 'old' }, targets: {} },
  };
  const routes = normalizeRoutes(raw);
  assert.equal(routes.size, 2);
  const route = routes.get('relay-x');
  assert.deepEqual(route.primary, { provider: 'p', model: 'main' });
  assert.deepEqual(route.primaryBackups, [{ provider: 'p', model: 'b1' }, { provider: 'p', model: 'b2' }]);
  assert.deepEqual([...route.targets.keys()], ['relay_execute', 'relay_review']);
  assert.deepEqual([...route.targetBackups.keys()].sort(), ['relay_execute', 'relay_review']);
  assert.deepEqual(route.targetBackups.get('relay_execute'), [{ provider: 'p', model: 'eb1' }, { provider: 'p', model: 'eb2' }]);
  assert.deepEqual(route.targetBackups.get('relay_review'), [{ provider: 'p', model: 'rb1' }]);
  assert.equal(route.targetBackups.has('relay_quick'), false, 'backups for an unconfigured target are dropped');
  assert.equal(route.targetBackups.has('arbitrary'), false, 'arbitrary target backup keys are dropped');
  const old = routes.get('relay-old');
  assert.deepEqual(old.primaryBackups, []);
  assert.equal(old.targetBackups.size, 0);
  const invalid = normalizeRoutes({ 'relay-y': { role: 'lead', primary: { provider: 'p', model: 'm' }, targets: {}, primaryBackups: { not: 'array' }, targetBackups: [] } });
  assert.deepEqual(invalid.get('relay-y').primaryBackups, []);
  assert.equal(invalid.get('relay-y').targetBackups.size, 0);
});

test('all relay presets mount the isolated compaction/pruner group with cost thresholds and cost-discipline prompt', () => {
  const insert = insertOf(fresh(), { platform: 'win32' });
  const expected = {
    id: 'compaction',
    name: 'cordis:group',
    group: true,
    isolate: { compaction: true, toolResultPruner: true },
    config: [
      {
        id: 'compaction-basic',
        name: '@deepseek-ai/dsh-compaction-basic',
        config: {
          thresholdRatio: 0.22,
          headroomTokens: 32768,
          retainRatio: 0.1,
          maxTokens: 8192,
          compactionRetries: 1,
          maxOverflowRetries: 1,
        },
      },
      { id: 'command-compact', name: '@deepseek-ai/dsh-command-compact' },
      {
        id: 'tool-result-pruner',
        name: '@deepseek-ai/dsh-compaction-tool-result-pruner',
        config: { thresholdChars: 4096, headChars: 2048, tailChars: 512 },
      },
    ],
  };
  const groups = [];
  for (const presetId of ['relay-quality', 'relay-fast', 'relay-review', 'relay-worker', 'relay-critic']) {
    const row = findPreset(insert, presetId);
    const found = row.config.plugins.filter(entry => entry.name === 'cordis:group');
    assert.equal(found.length, 1, presetId + ' must mount exactly one compaction group');
    assert.deepEqual(found[0], expected);
    assert.equal(Object.hasOwn(found[0].config[0].config, 'auto'), false, 'auto uses the default true');
    assert.equal(Object.hasOwn(found[0].config[0].config, 'summarizationProvider'), false);
    assert.equal(Object.hasOwn(found[0].config[0].config, 'summarizationModel'), false);
    assert.ok(found[0].config[0].config.retainRatio < found[0].config[0].config.thresholdRatio);
    assert.ok(found[0].config[0].config.thresholdRatio < 0.8, 'compaction starts before default long-context pressure');
    groups.push(found[0]);
    const text = personaOf(row);
    for (const token of ['成本纪律', '自包含简报', '不粘贴完整历史', '大文件', '同一路径', '同一验证任务', '完成后停止', '不无目的地重跑']) {
      assert.ok(text.includes(token), presetId + ' persona must mention ' + token);
    }
  }
  for (let index = 1; index < groups.length; index += 1) {
    assert.notEqual(groups[index], groups[0], 'each preset owns fresh compaction row objects');
    assert.notEqual(groups[index].config[0].config, groups[0].config[0].config);
  }
  // The group contains only compaction/pruner plugins; it never grants tools or delegation.
  for (const group of groups) {
    assert.deepEqual(group.config.map(entry => entry.name), [
      '@deepseek-ai/dsh-compaction-basic',
      '@deepseek-ai/dsh-command-compact',
      '@deepseek-ai/dsh-compaction-tool-result-pruner',
    ]);
  }
});

test('costScheduler compiles resolved candidates, defaults and persists through buildConfig', () => {
  const plainHost = compile(fresh())[0].insert[0].config;
  assert.equal(Object.hasOwn(plainHost, 'costScheduler'), false, 'legacy configs keep the old host config shape');
  assert.equal(Object.hasOwn(buildConfig(fresh()), 'costScheduler'), false);
  const plainHash = buildConfig(fresh()).hash;

  const config = fresh();
  config.costScheduler = {
    peak: {
      weekdays: [1, 2, 3, 4, 5],
      windows: [{ start: '09:00', end: '12:00' }, { start: '14:00', end: '18:00' }],
      multiplier: 2,
      skipDates: ['2026-10-01'],
    },
    candidates: [
      { alias: 'analyst', tier: 3, price: 0.9, peakAware: true },
      { alias: 'worker', tier: 2, price: 0.2 },
      { alias: 'helper', tier: 1, price: 0 },
    ],
  };
  const policy = compile(config)[0].insert[0].config.costScheduler;
  assert.equal(policy.enabled, true);
  assert.equal(policy.timezone, 'Asia/Shanghai');
  assert.deepEqual(policy.roleTiers, { executor: 3, helper: 1 });
  assert.deepEqual(policy.peak, {
    weekdays: [1, 2, 3, 4, 5],
    windows: [{ start: '09:00', end: '12:00' }, { start: '14:00', end: '18:00' }],
    multiplier: 2,
    skipDates: ['2026-10-01'],
  });
  assert.deepEqual(policy.candidates, [
    { alias: 'analyst', tier: 3, price: 0.9, peakAware: true, route: { provider: 'magpie-responses', model: 'codex/gpt-6.3-astra', reasoningEffort: 'high' } },
    { alias: 'worker', tier: 2, price: 0.2, peakAware: false, route: { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' } },
    { alias: 'helper', tier: 1, price: 0, peakAware: false, route: { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'low' } },
  ]);
  assert.notEqual(policy.candidates[0].route, config.models.analyst, 'candidate routes are cloned');
  assert.notEqual(policy.candidates[0].route, policy.candidates[1].route);
  policy.candidates[0].route.model = 'mutated';
  assert.equal(config.models.analyst.model, 'codex/gpt-6.3-astra');
  assert.equal(compile(config)[0].insert[0].config.costScheduler.candidates[0].route.model, 'codex/gpt-6.3-astra');

  const built = buildConfig(config);
  assert.deepEqual(built.costScheduler, compile(config)[0].insert[0].config.costScheduler);
  assert.notEqual(built.hash, plainHash, 'the hash includes the resolved costScheduler');
  assert.ok(built.content.includes('"costScheduler"'));
  built.costScheduler.candidates[0].route.model = 'built-mutated';
  const rebuilt = buildConfig(config);
  assert.equal(rebuilt.costScheduler.candidates[0].route.model, 'codex/gpt-6.3-astra');
  assert.equal(rebuilt.hash, built.hash);
  assert.equal(rebuilt.costScheduler.enabled, true);

  const minimal = fresh();
  minimal.costScheduler = { candidates: [] };
  const minimalPolicy = compile(minimal)[0].insert[0].config.costScheduler;
  assert.deepEqual(minimalPolicy, { enabled: true, timezone: 'Asia/Shanghai', candidates: [], roleTiers: { executor: 3, helper: 1 } });
  assert.equal(Object.hasOwn(minimalPolicy, 'peak'), false);

  const custom = fresh();
  custom.costScheduler = {
    enabled: false,
    timezone: 'UTC',
    peak: { weekdays: [], windows: [], multiplier: 0.5 },
    candidates: [],
    roleTiers: { executor: 2 },
  };
  const customPolicy = compile(custom)[0].insert[0].config.costScheduler;
  assert.deepEqual(customPolicy, {
    enabled: false,
    timezone: 'UTC',
    peak: { weekdays: [], windows: [], multiplier: 0.5 },
    candidates: [],
    roleTiers: { executor: 2, helper: 1 },
  });

  const maxModels = fresh();
  for (let index = 0; index < 29; index += 1) maxModels.models['extra' + index] = { provider: 'p', model: 'm' };
  maxModels.costScheduler = {
    candidates: Object.keys(maxModels.models).map((alias, index) => ({ alias, tier: (index % 3) + 1, price: index / 10 })),
  };
  assert.equal(Object.keys(maxModels.models).length, 32);
  assert.equal(compile(maxModels)[0].insert[0].config.costScheduler.candidates.length, 32);
});

test('costScheduler validation rejects wrong types, bounds, unknown fields and invalid schedules safely', () => {
  const valid = () => {
    const config = fresh();
    config.costScheduler = {
      enabled: true,
      timezone: 'UTC',
      peak: {
        weekdays: [1, 2, 3, 4, 5],
        windows: [{ start: '09:00', end: '12:00' }],
        multiplier: 2,
        skipDates: ['2026-10-01'],
      },
      candidates: [{ alias: 'worker', tier: 3, price: 1, peakAware: true }, { alias: 'helper', tier: 1, price: 0.5 }],
      roleTiers: { executor: 3, helper: 1 },
    };
    return config;
  };
  const expectCost = (mutate, code, pathPart) => {
    const config = valid();
    mutate(config);
    assertRelayError(() => compile(config), code, pathPart);
  };
  for (const bad of [null, 'x', 3]) {
    const config = fresh();
    config.costScheduler = bad;
    assertRelayError(() => compile(config), 'INVALID_TYPE', '$.costScheduler');
  }
  const arrayPolicy = fresh();
  arrayPolicy.costScheduler = [];
  assertRelayError(() => compile(arrayPolicy), 'INVALID_OBJECT', '$.costScheduler');
  expectCost(c => { c.costScheduler.extra = true; }, 'UNKNOWN_KEY', '$.costScheduler.extra');
  expectCost(c => { delete c.costScheduler.candidates; }, 'MISSING_KEY', '$.costScheduler.candidates');
  expectCost(c => { c.costScheduler.candidates = {}; }, 'INVALID_TYPE', '$.costScheduler.candidates');
  expectCost(c => { c.costScheduler.candidates = Array.from({ length: 33 }, () => ({ alias: 'worker', tier: 1, price: 0 })); }, 'LIMIT_EXCEEDED', '$.costScheduler.candidates');
  expectCost(c => { c.costScheduler.enabled = 'yes'; }, 'INVALID_TYPE', '$.costScheduler.enabled');
  expectCost(c => { c.costScheduler.timezone = 'Not/AZone'; }, 'INVALID_COST_SCHEDULER', '$.costScheduler.timezone');
  expectCost(c => { c.costScheduler.timezone = 8; }, 'INVALID_TYPE', '$.costScheduler.timezone');
  expectCost(c => { c.costScheduler.roleTiers = []; }, 'INVALID_TYPE', '$.costScheduler.roleTiers');
  expectCost(c => { c.costScheduler.roleTiers.extra = 1; }, 'UNKNOWN_KEY', '$.costScheduler.roleTiers.extra');
  for (const badTier of [0, 4, 1.5]) expectCost(c => { c.costScheduler.roleTiers.executor = badTier; }, 'INVALID_COST_SCHEDULER', '$.costScheduler.roleTiers.executor');
  expectCost(c => { c.costScheduler.roleTiers.helper = '1'; }, 'INVALID_TYPE', '$.costScheduler.roleTiers.helper');
  expectCost(c => { c.costScheduler.candidates[0] = null; }, 'INVALID_TYPE', '$.costScheduler.candidates[0]');
  expectCost(c => { c.costScheduler.candidates[0].extra = 1; }, 'UNKNOWN_KEY', '$.costScheduler.candidates[0].extra');
  for (const missing of ['alias', 'tier', 'price']) {
    expectCost(c => { delete c.costScheduler.candidates[0][missing]; }, 'MISSING_KEY', '$.costScheduler.candidates[0].' + missing);
  }
  expectCost(c => { c.costScheduler.candidates[0].alias = 'missingModel'; }, 'DANGLING_REFERENCE', '$.costScheduler.candidates[0].alias');
  expectCost(c => { c.costScheduler.candidates[0].alias = 5; }, 'INVALID_TYPE', '$.costScheduler.candidates[0].alias');
  expectCost(c => { c.costScheduler.candidates[1].alias = 'worker'; }, 'INVALID_COST_SCHEDULER', '$.costScheduler.candidates[1].alias');
  for (const badTier of [0, 4, 1.5]) expectCost(c => { c.costScheduler.candidates[0].tier = badTier; }, 'INVALID_COST_SCHEDULER', '$.costScheduler.candidates[0].tier');
  expectCost(c => { c.costScheduler.candidates[0].tier = '3'; }, 'INVALID_TYPE', '$.costScheduler.candidates[0].tier');
  for (const badPrice of [-0.1, Number.POSITIVE_INFINITY, Number.NaN]) expectCost(c => { c.costScheduler.candidates[0].price = badPrice; }, 'INVALID_COST_SCHEDULER', '$.costScheduler.candidates[0].price');
  expectCost(c => { c.costScheduler.candidates[0].price = '1'; }, 'INVALID_TYPE', '$.costScheduler.candidates[0].price');
  expectCost(c => { c.costScheduler.candidates[0].peakAware = 'true'; }, 'INVALID_TYPE', '$.costScheduler.candidates[0].peakAware');
  expectCost(c => { c.costScheduler.peak = null; }, 'INVALID_TYPE', '$.costScheduler.peak');
  expectCost(c => { c.costScheduler.peak.extra = true; }, 'UNKNOWN_KEY', '$.costScheduler.peak.extra');
  for (const missing of ['weekdays', 'windows', 'multiplier']) {
    expectCost(c => { delete c.costScheduler.peak[missing]; }, 'MISSING_KEY', '$.costScheduler.peak.' + missing);
  }
  expectCost(c => { c.costScheduler.peak.weekdays = '1'; }, 'INVALID_TYPE', '$.costScheduler.peak.weekdays');
  for (const badDay of [0, 8, 1.5]) expectCost(c => { c.costScheduler.peak.weekdays = [badDay]; }, 'INVALID_COST_SCHEDULER', '$.costScheduler.peak.weekdays');
  expectCost(c => { c.costScheduler.peak.weekdays = ['1']; }, 'INVALID_TYPE', '$.costScheduler.peak.weekdays');
  expectCost(c => { c.costScheduler.peak.windows = 'x'; }, 'INVALID_TYPE', '$.costScheduler.peak.windows');
  expectCost(c => { c.costScheduler.peak.windows[0] = null; }, 'INVALID_TYPE', '$.costScheduler.peak.windows[0]');
  expectCost(c => { c.costScheduler.peak.windows[0].extra = 1; }, 'UNKNOWN_KEY', '$.costScheduler.peak.windows[0].extra');
  expectCost(c => { delete c.costScheduler.peak.windows[0].start; }, 'MISSING_KEY', '$.costScheduler.peak.windows[0].start');
  expectCost(c => { delete c.costScheduler.peak.windows[0].end; }, 'MISSING_KEY', '$.costScheduler.peak.windows[0].end');
  for (const [start, end, part] of [['9:00', '12:00', 'start'], ['09:00', '24:00', 'end'], ['09:60', '12:00', 'start']]) {
    expectCost(c => { c.costScheduler.peak.windows[0] = { start, end }; }, 'INVALID_COST_SCHEDULER', '$.costScheduler.peak.windows[0].' + part);
  }
  expectCost(c => { c.costScheduler.peak.windows[0] = { start: '12:00', end: '12:00' }; }, 'INVALID_COST_SCHEDULER', '$.costScheduler.peak.windows[0].end');
  expectCost(c => { c.costScheduler.peak.windows[0] = { start: '14:00', end: '12:00' }; }, 'INVALID_COST_SCHEDULER', '$.costScheduler.peak.windows[0].end');
  for (const badMultiplier of [0, -1, Number.POSITIVE_INFINITY]) expectCost(c => { c.costScheduler.peak.multiplier = badMultiplier; }, 'INVALID_COST_SCHEDULER', '$.costScheduler.peak.multiplier');
  expectCost(c => { c.costScheduler.peak.multiplier = '2'; }, 'INVALID_TYPE', '$.costScheduler.peak.multiplier');
  expectCost(c => { c.costScheduler.peak.skipDates = '2026-10-01'; }, 'INVALID_TYPE', '$.costScheduler.peak.skipDates');
  for (const badDate of ['2026-02-30', '2026-13-01', '2026-10-32', 'not-a-date', '2026-1-01']) {
    expectCost(c => { c.costScheduler.peak.skipDates = [badDate]; }, 'INVALID_COST_SCHEDULER', '$.costScheduler.peak.skipDates');
  }
  expectCost(c => { c.costScheduler.peak.skipDates = [123]; }, 'INVALID_TYPE', '$.costScheduler.peak.skipDates');

  const secretAlias = 'SECRET_MODEL_ALIAS_FOR_COST';
  const secretConfig = valid();
  secretConfig.costScheduler.candidates[0].alias = secretAlias;
  let aliasError;
  try { compile(secretConfig); } catch (error) { aliasError = error; }
  assert.ok(aliasError);
  const aliasText = describeConfigError(aliasError);
  assert.ok(aliasText.includes('DANGLING_REFERENCE'));
  assert.ok(aliasText.includes('$.costScheduler.candidates[0].alias'));
  assert.equal(aliasText.includes(secretAlias), false);

  const secretTimezone = valid();
  secretTimezone.costScheduler.timezone = 'SECRET_TZ_VALUE';
  let tzError;
  try { compile(secretTimezone); } catch (error) { tzError = error; }
  const tzText = describeConfigError(tzError);
  assert.ok(tzText.includes('INVALID_COST_SCHEDULER'));
  assert.ok(tzText.includes('$.costScheduler.timezone'));
  assert.equal(tzText.includes('SECRET_TZ_VALUE'), false);

  const secretExtra = valid();
  secretExtra.costScheduler.extra = 'SECRET_EXTRA_VALUE';
  let extraError;
  try { compile(secretExtra); } catch (error) { extraError = error; }
  const extraText = describeConfigError(extraError);
  assert.ok(extraText.includes('UNKNOWN_KEY'));
  assert.ok(extraText.includes('$.costScheduler.<field>'));
  assert.equal(extraText.includes('SECRET_EXTRA_VALUE'), false);
  assert.equal(extraText.includes('extra'), false);
});

test('defaults() returns fresh v1 defaults that match the public example and carry no secrets or local paths', () => {
  const first = createDefaults();
  const second = createDefaults();
  assert.notEqual(first, second);
  assert.notEqual(first.models, second.models);
  assert.notEqual(first.models.analyst, second.models.analyst);
  assert.notEqual(first.modes, second.modes);
  assert.notEqual(first.modes.quality, second.modes.quality);
  assert.deepEqual(first, defaults);
  assert.deepEqual(Object.keys(first.models), ['analyst', 'worker', 'helper']);
  assert.deepEqual(Object.keys(first.modes), ['quality', 'fast', 'review']);
  assert.equal(first.version, 1);
  first.version = 99;
  first.models.analyst.provider = 'changed';
  first.modes.quality.primary = 'helper';
  first.extra = true;
  assert.deepEqual(second, defaults);
  assert.equal(second.version, 1);
  assert.equal(second.models.analyst.provider, 'magpie-responses');
  assert.equal(second.modes.quality.primary, 'analyst');
  assert.equal(Object.hasOwn(second, 'extra'), false);

  const example = JSON.parse(fs.readFileSync(new URL('../examples/relay.json', import.meta.url), 'utf8'));
  assert.deepEqual(example, second);
  assert.equal(JSON.stringify(example).includes('\\'), false, 'examples must not contain Windows local paths');
  assert.equal(/https?:\/\//i.test(JSON.stringify(example)), false, 'examples must not contain URLs');
  assert.equal(/api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password/i.test(JSON.stringify(example)), false);
  assert.doesNotThrow(() => compile(second), 'public defaults must compile');
});
