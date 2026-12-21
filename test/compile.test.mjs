import test from 'node:test';
import assert from 'node:assert/strict';
import { compile, RelayConfigError, LIMITS, REASONING_EFFORTS } from '../lib/compile.mjs';
import { defaults as createDefaults, QUALITY_INSTRUCTION } from '../lib/defaults.js';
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
      quality: { name: '接力 · 质量协作', role: 'lead', primary: 'analyst', executor: 'worker', helper: 'helper', reviewer: 'analyst', instruction: QUALITY_INSTRUCTION },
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
    '独立复核', '按需独立复核', '不要无条件全量复核', '针对性复核', '不可用', '披露',
    '旧会话只读交接', '如实报告', '权限', 'read_image',
  ]) assert.ok(text.includes(token), 'quality persona must mention ' + token);
  assert.equal(text.includes('run_code'), false, 'lead preset is not PTC');
});

test('default quality mode carries the tested Astra-plan / DSF-execute / automatic-acceptance / evidence-escalation policy', () => {
  const insert = insertOf();
  const quality = personaOf(findPreset(insert, 'relay-quality'));
  for (const token of [
    '默认质量协作策略（依据 2026-12-21 Astra × DSF 谷价实测）',
    '任务分类与风险识别',
    'relay_quick（helper 别名首选 DSF Low）',
    'relay_execute（executor 别名首选 DSF High）',
    '可复用的验收清单',
    '自动验收优先',
    '证据驱动升级与提前终止',
    '不要无条件全量复核',
    '1.9 万 token',
  ]) assert.ok(quality.includes(token), 'default quality policy must mention ' + token);
  assert.ok(quality.includes('### 当前模式的补充要求\n\n默认质量协作策略'), 'the policy rides the quality mode instruction block');
  assert.equal(quality.includes('每次实质变更完成后'), false, 'the old unconditional review mandate must be gone');
  for (const row of insert.slice(1)) {
    assert.equal(personaOf(row).includes('每次实质变更完成后'), false, row.id + ' must use on-demand review wording');
  }
  assert.equal(personaOf(findPreset(insert, 'relay-fast')).includes('默认质量协作策略'), false, 'quality policy must not leak into fast');
  assert.equal(personaOf(findPreset(insert, 'relay-worker')).includes('默认质量协作策略'), false, 'quality policy must not leak into worker');
  assert.equal(personaOf(findPreset(insert, 'relay-critic')).includes('默认质量协作策略'), false, 'quality policy must not leak into critic');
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
  for (const token of ['run_code', 'PTC', 'relay_review', 'wait_agent', '自包含合同', '写入域', '按需独立复核', '不要无条件全量复核', '披露', '旧会话只读交接', '权限']) {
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
  assert.equal(leadMinText.includes('按需独立复核'), false);

  const leadFull = findPreset(insert, 'relay-lead-full');
  assert.deepEqual(subagentToolNames(leadFull), ['relay_execute', 'relay_quick', 'relay_review']);
  assert.deepEqual(subagentRows(leadFull).map((entry) => entry.config.agentPreset), ['relay-worker', 'relay-worker', 'relay-critic']);
  assert.ok(personaOf(leadFull).includes('按需独立复核'));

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
  // The built-in quality policy is tested separately; clear it to isolate the
  // generic mode/top-level instruction placement behavior here.
  delete config.modes.quality.instruction;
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
  assert.equal(quality.includes('### 当前模式的补充要求\n\n模式补充'), false);

  for (const presetId of ['relay-worker', 'relay-critic']) {
    const text = personaOf(findPreset(insert, presetId));
    assert.ok(text.includes('### 本预设的通用补充要求\n\n顶层补充\n第二行'));
    assert.equal(text.includes('### 当前模式的补充要求\n\n模式补充'), false);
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

test('models.<alias>.candidates compile in order and keep legacy shorthand shape without extra metadata', () => {
  const plain = compile(fresh())[0].insert[0].config.routes;
  for (const presetId of ['relay-quality', 'relay-fast', 'relay-review', 'relay-worker', 'relay-critic']) {
    const route = plain[presetId];
    assert.equal(Object.hasOwn(route, 'primaryCandidates'), false, presetId + ' shorthand primary has no metadata field');
    assert.equal(Object.hasOwn(route, 'targetCandidates'), false, presetId + ' shorthand target has no metadata field');
    assert.equal(Object.hasOwn(route, 'primaryBackups'), false);
    assert.equal(Object.hasOwn(route, 'targetBackups'), false);
  }

  const config = fresh();
  config.models.worker = {
    candidates: [
      { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high', tier: 3, price: 0.2 },
      { provider: 'magpie-responses', model: 'codex/gpt-6.2-sol', reasoningEffort: 'low' },
      { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'low', tier: 1, price: 0, peakAware: true },
    ],
  };
  config.models.helper = {
    candidates: [{ provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'low' }],
  };
  const routes = compile(config)[0].insert[0].config.routes;
  const fast = routes['relay-fast'];
  assert.deepEqual(fast.primary, { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' });
  assert.equal(Object.hasOwn(fast.primary, 'tier'), false, 'route primary remains a pure model selection');
  assert.deepEqual(fast.primaryCandidates, [
    { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high', tier: 3, price: 0.2, peakAware: false },
    { provider: 'magpie-responses', model: 'codex/gpt-6.2-sol', reasoningEffort: 'low', tier: 3, peakAware: false },
    { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'low', tier: 1, price: 0, peakAware: true },
  ]);
  assert.equal(Object.hasOwn(fast.primaryCandidates[1], 'price'), false, 'omitted price is not normalized to zero or included');
  assert.equal(fast.primaryCandidates[1].tier, 3, 'tier defaults to 3');
  assert.equal(fast.primaryCandidates[1].peakAware, false, 'peakAware defaults to false');
  assert.equal(fast.primaryCandidates[2].price, 0, 'explicit price zero is preserved');

  const quality = routes['relay-quality'];
  assert.deepEqual(quality.targets.relay_execute, { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' });
  assert.deepEqual(quality.targetCandidates.relay_execute, fast.primaryCandidates);
  assert.deepEqual(quality.targets.relay_quick, { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'low' });
  assert.deepEqual(quality.targetCandidates.relay_quick, [
    { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'low', tier: 3, peakAware: false },
  ], 'candidates form with one item still produces an explicit candidate metadata list');
  assert.equal(Object.hasOwn(quality.targetCandidates, 'relay_review'), false, 'shorthand targets keep no metadata field');

  const single = fresh();
  single.models.helper = { candidates: [{ provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'low', price: 0.4 }] };
  single.modes.fast.primary = 'helper';
  const singleFast = compile(single)[0].insert[0].config.routes['relay-fast'];
  assert.deepEqual(singleFast.primaryCandidates, [
    { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'low', tier: 3, price: 0.4, peakAware: false },
  ]);

  assert.notEqual(fast.primaryCandidates[0], config.models.worker.candidates[0], 'candidate metadata objects are clones');
  fast.primaryCandidates[0].model = 'mutated';
  assert.equal(config.models.worker.candidates[0].model, 'deepseek-flash');
  assert.equal(compile(config)[0].insert[0].config.routes['relay-fast'].primaryCandidates[0].model, 'deepseek-flash');

  const built = buildConfig(config);
  assert.deepEqual(built.routes['relay-fast'].primaryCandidates, compile(config)[0].insert[0].config.routes['relay-fast'].primaryCandidates);
  assert.ok(built.content.includes('primaryCandidates'));
  const noCost = compile(config)[0].insert[0].config;
  assert.equal(Object.hasOwn(noCost, 'costScheduler'), false);

  // Identical normalized routes are allowed across different aliases, not within one alias.
  const shared = fresh();
  shared.models.helper = { candidates: [{ provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high', price: 0.1 }] };
  assert.doesNotThrow(() => compile(shared));
});

test('model candidate validation rejects malformed candidates, duplicate routes and removed fields with safe paths', () => {
  const withCandidates = (mutate) => {
    const config = fresh();
    config.models.worker = {
      candidates: [
        { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high', tier: 3, price: 0.2 },
        { provider: 'magpie-responses', model: 'codex/gpt-6.2-sol', reasoningEffort: 'low' },
      ],
    };
    if (mutate) mutate(config);
    return config;
  };
  const expectCandidate = (mutate, code, pathPart) => {
    assertRelayError(() => compile(withCandidates(mutate)), code, '$.models.worker.candidates' + pathPart);
  };

  for (const bad of [null, 'x', 3, {}]) {
    expectCandidate(c => { c.models.worker.candidates = bad; }, 'INVALID_TYPE', '');
  }
  expectCandidate(c => { c.models.worker.candidates = []; }, 'INVALID_CANDIDATE', '');
  expectCandidate(c => {
    c.models.worker.candidates.push(
      { provider: 'p-a', model: 'm-a' },
      { provider: 'p-b', model: 'm-b' },
      { provider: 'p-c', model: 'm-c' },
    );
  }, 'LIMIT_EXCEEDED', '');
  const three = withCandidates(c => {
    c.models.worker.candidates = [
      { provider: 'p-a', model: 'm-a' },
      { provider: 'p-b', model: 'm-b', tier: 1, price: 0 },
      { provider: 'p-c', model: 'm-c', tier: 2, price: 1.25, peakAware: true },
    ];
  });
  const threeMeta = compile(three)[0].insert[0].config.routes['relay-fast'].primaryCandidates;
  assert.deepEqual(threeMeta.map(item => [item.tier, item.price, item.peakAware]), [
    [3, undefined, false], [1, 0, false], [2, 1.25, true],
  ]);
  assert.equal(Object.hasOwn(threeMeta[0], 'price'), false);

  assertRelayError(() => compile(withCandidates(c => { c.models.worker.provider = 'x'; })), 'UNKNOWN_KEY', '$.models.worker.provider');
  assertRelayError(() => compile(withCandidates(c => { c.models.worker.model = 'x'; })), 'UNKNOWN_KEY', '$.models.worker.model');
  expectCandidate(c => { c.models.worker.candidates[0] = null; }, 'INVALID_TYPE', '[0]');
  expectCandidate(c => { c.models.worker.candidates[0].extra = true; }, 'UNKNOWN_KEY', '[0].extra');
  for (const missing of ['provider', 'model']) {
    expectCandidate(c => { delete c.models.worker.candidates[0][missing]; }, 'MISSING_KEY', '[0].' + missing);
  }
  expectCandidate(c => { c.models.worker.candidates[0].provider = 'bad provider'; }, 'INVALID_STRING', '[0].provider');
  expectCandidate(c => { c.models.worker.candidates[0].model = 'bad model'; }, 'INVALID_STRING', '[0].model');
  expectCandidate(c => { c.models.worker.candidates[0].reasoningEffort = 'turbo'; }, 'INVALID_ENUM', '[0].reasoningEffort');
  for (const badTier of [0, 4, 1.5]) expectCandidate(c => { c.models.worker.candidates[0].tier = badTier; }, 'INVALID_CANDIDATE', '[0].tier');
  expectCandidate(c => { c.models.worker.candidates[0].tier = '3'; }, 'INVALID_TYPE', '[0].tier');
  for (const badPrice of [-0.1, Number.POSITIVE_INFINITY, Number.NaN]) expectCandidate(c => { c.models.worker.candidates[0].price = badPrice; }, 'INVALID_CANDIDATE', '[0].price');
  expectCandidate(c => { c.models.worker.candidates[0].price = '1'; }, 'INVALID_TYPE', '[0].price');
  expectCandidate(c => { c.models.worker.candidates[0].peakAware = 'true'; }, 'INVALID_TYPE', '[0].peakAware');

  expectCandidate(c => {
    c.models.worker.candidates[1] = { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high', tier: 1 };
  }, 'INVALID_CANDIDATE', '[1]');
  const normalizedDuplicate = withCandidates();
  normalizedDuplicate.models.worker.candidates[1] = { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' };
  assertRelayError(() => compile(normalizedDuplicate), 'INVALID_CANDIDATE', '$.models.worker.candidates[1]');
  assert.doesNotThrow(() => compile(withCandidates(c => { c.models.worker.candidates[1].reasoningEffort = 'medium'; })));

  for (const field of ['primaryBackups', 'executorBackups', 'helperBackups', 'reviewerBackups']) {
    for (const value of [[], ['worker'], 'worker']) {
      assertRelayError(() => compile(withCandidates(c => { c.modes.quality[field] = value; })), 'UNKNOWN_KEY', '$.modes.quality.' + field);
    }
  }
  assertRelayError(() => compile(withCandidates(c => { c.modes.review.reviewerBackups = ['analyst']; })), 'UNKNOWN_KEY', '$.modes.review.reviewerBackups');
  assertRelayError(() => compile(withCandidates(c => { c.modes.fast.executorBackups = ['analyst']; })), 'UNKNOWN_KEY', '$.modes.fast.executorBackups');

  const secret = 'sk-CANDIDATES_SECRET_1234567890';
  const credentialErrorConfig = withCandidates(c => { c.models.worker.candidates[0].model = secret; });
  let credentialError;
  try { compile(credentialErrorConfig); } catch (error) { credentialError = error; }
  assert.ok(credentialError);
  assert.equal(credentialError.code, 'CREDENTIALS_NOT_ALLOWED');
  const describedCredential = describeConfigError(credentialError);
  assert.ok(describedCredential.includes('CREDENTIALS_NOT_ALLOWED'));
  assert.ok(describedCredential.includes('$.models.<alias>.candidates[0].model'));
  assert.equal(describedCredential.includes(secret), false);

  let tierError;
  try { compile(withCandidates(c => { c.models.worker.candidates[0].tier = 0; })); } catch (error) { tierError = error; }
  const describedTier = describeConfigError(tierError);
  assert.ok(describedTier.includes('INVALID_CANDIDATE'));
  assert.ok(describedTier.includes('$.models.<alias>.candidates[0].tier'));
  assert.equal(describedTier.includes('candidate tier'), false, 'compiler message details are not included');

  let extraError;
  try { compile(withCandidates(c => { c.models.worker.candidates[0].SECRET_FIELD = 'SECRET_CANDIDATE_VALUE'; })); } catch (error) { extraError = error; }
  const describedExtra = describeConfigError(extraError);
  assert.ok(describedExtra.includes('UNKNOWN_KEY'));
  assert.ok(describedExtra.includes('$.models.<alias>.candidates[0].<field>'));
  assert.equal(describedExtra.includes('SECRET_FIELD'), false);
  assert.equal(describedExtra.includes('SECRET_CANDIDATE_VALUE'), false);
});

test('normalizeRoutes accepts only controlled candidate metadata and at most three candidates', () => {
  const raw = {
    'relay-x': {
      role: 'lead',
      primary: { provider: 'p', model: 'main' },
      primaryCandidates: [
        { provider: 'p', model: 'main', tier: 2, price: 0.1, peakAware: true, extra: 'ignored' },
        { provider: 'p', model: 'c1', tier: 9, price: -1, peakAware: 'yes' },
        { provider: 'p', model: 'c2', tier: 1, price: 0, peakAware: false },
        { provider: 'p', model: 'c3' },
      ],
      primaryBackups: [{ provider: 'p', model: 'ignored-old-backup' }],
      targets: {
        relay_execute: { provider: 'p', model: 'exec' },
        relay_quick: { provider: 'p', model: 'quick' },
        relay_review: { provider: 'p', model: 'review' },
        arbitrary: { provider: 'p', model: 'nope' },
      },
      targetCandidates: {
        relay_execute: [
          { provider: 'p', model: 'e1', tier: 3, price: 0.3, extra: 'ignored' },
          { provider: 'p', model: 'e2', tier: 2, price: 0.2, peakAware: true },
          { provider: 'p', model: 'e3', tier: 1, price: 0.1 },
          { provider: 'p', model: 'e4' },
        ],
        relay_quick: [{ provider: 'p', model: 'q1', tier: 1, price: 0.05, peakAware: true }],
        relay_review: [{ bad: true }],
        arbitrary: [{ provider: 'p', model: 'evil' }],
      },
      targetBackups: {
        relay_execute: [{ provider: 'p', model: 'ignored-target-backup' }],
      },
    },
    'relay-old': { role: 'execute', primary: { provider: 'p', model: 'old' }, targets: {} },
    'relay-candidate-primary': {
      role: 'execute',
      primaryCandidates: [{ provider: 'p', model: 'from-candidates' }],
      targets: {},
    },
  };
  const routes = normalizeRoutes(raw);
  assert.equal(routes.size, 3);
  const route = routes.get('relay-x');
  assert.deepEqual(route.primary, { provider: 'p', model: 'main' });
  assert.deepEqual(route.primaryCandidates, [
    { route: { provider: 'p', model: 'main' }, tier: 2, price: 0.1, peakAware: true },
    { route: { provider: 'p', model: 'c1' }, tier: 3, peakAware: false },
    { route: { provider: 'p', model: 'c2' }, tier: 1, price: 0, peakAware: false },
  ]);
  assert.equal(route.primaryCandidates.length, 3, 'metadata beyond three candidates is dropped');
  assert.equal(Object.hasOwn(route, 'primaryBackups'), false);
  assert.equal(Object.hasOwn(route, 'targetBackups'), false);
  assert.equal(Object.hasOwn(route, 'targetsBackups'), false);
  assert.deepEqual([...route.targets.keys()], ['relay_execute', 'relay_quick', 'relay_review']);
  assert.deepEqual([...route.targetCandidates.keys()].sort(), ['relay_execute', 'relay_quick']);
  assert.deepEqual(route.targetCandidates.get('relay_execute'), [
    { route: { provider: 'p', model: 'e1' }, tier: 3, price: 0.3, peakAware: false },
    { route: { provider: 'p', model: 'e2' }, tier: 2, price: 0.2, peakAware: true },
    { route: { provider: 'p', model: 'e3' }, tier: 1, price: 0.1, peakAware: false },
  ]);
  assert.deepEqual(route.targetCandidates.get('relay_quick'), [
    { route: { provider: 'p', model: 'q1' }, tier: 1, price: 0.05, peakAware: true },
  ]);
  assert.equal(route.targetCandidates.has('relay_review'), false, 'candidate list with only invalid items is dropped');
  assert.equal(route.targetCandidates.has('arbitrary'), false, 'arbitrary target candidate keys are dropped');

  const old = routes.get('relay-old');
  assert.deepEqual(old.primaryCandidates, []);
  assert.equal(old.targetCandidates.size, 0);
  const fromCandidates = routes.get('relay-candidate-primary');
  assert.deepEqual(fromCandidates.primary, { provider: 'p', model: 'from-candidates' });
  assert.deepEqual(fromCandidates.primaryCandidates, [{ route: { provider: 'p', model: 'from-candidates' }, tier: 3, peakAware: false }]);
  const invalid = normalizeRoutes({ 'relay-y': { role: 'lead', primary: { provider: 'p', model: 'm' }, targets: {}, primaryCandidates: { not: 'array' }, targetCandidates: [] } });
  assert.deepEqual(invalid.get('relay-y').primaryCandidates, []);
  assert.equal(invalid.get('relay-y').targetCandidates.size, 0);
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

test('costScheduler compiles defaults without global candidates and persists through buildConfig', () => {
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
    roleTiers: { helper: 2 },
  };
  const policy = compile(config)[0].insert[0].config.costScheduler;
  assert.deepEqual(policy, {
    enabled: true,
    timezone: 'Asia/Shanghai',
    roleTiers: { executor: 3, helper: 2 },
    peak: {
      weekdays: [1, 2, 3, 4, 5],
      windows: [{ start: '09:00', end: '12:00' }, { start: '14:00', end: '18:00' }],
      multiplier: 2,
      skipDates: ['2026-10-01'],
    },
  });
  assert.equal(Object.hasOwn(policy, 'candidates'), false, 'costScheduler carries no global candidate list');
  const built = buildConfig(config);
  assert.deepEqual(built.costScheduler, policy);
  assert.notEqual(built.hash, plainHash, 'the hash includes the resolved costScheduler');
  assert.ok(built.content.includes('costScheduler'));
  built.costScheduler.roleTiers.executor = 1;
  built.costScheduler.peak.windows[0].start = '08:00';
  const rebuilt = buildConfig(config);
  assert.equal(rebuilt.costScheduler.roleTiers.executor, 3);
  assert.equal(rebuilt.costScheduler.peak.windows[0].start, '09:00');
  assert.equal(rebuilt.hash, built.hash);
  assert.equal(rebuilt.costScheduler.enabled, true);

  const minimal = fresh();
  minimal.costScheduler = {};
  assert.deepEqual(compile(minimal)[0].insert[0].config.costScheduler, {
    enabled: true, timezone: 'Asia/Shanghai', roleTiers: { executor: 3, helper: 1 },
  });

  const custom = fresh();
  custom.costScheduler = {
    enabled: false,
    timezone: 'UTC',
    peak: { weekdays: [], windows: [], multiplier: 0.5 },
    roleTiers: { executor: 2 },
  };
  assert.deepEqual(compile(custom)[0].insert[0].config.costScheduler, {
    enabled: false,
    timezone: 'UTC',
    peak: { weekdays: [], windows: [], multiplier: 0.5 },
    roleTiers: { executor: 2, helper: 1 },
  });

  // A costScheduler change alone changes the published hash even when routes stay the same.
  const changed = fresh();
  changed.costScheduler = { enabled: false };
  assert.notEqual(buildConfig(changed).hash, plainHash);
  assert.equal(Object.hasOwn(buildConfig(changed), 'costScheduler'), true);
});

test('costScheduler validation rejects removed candidates, wrong types, bounds, unknown fields and invalid schedules safely', () => {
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
  expectCost(c => { c.costScheduler.candidates = []; }, 'UNKNOWN_KEY', '$.costScheduler.candidates');
  expectCost(c => { c.costScheduler.candidates = [{ alias: 'worker', tier: 3, price: 0.2 }]; }, 'UNKNOWN_KEY', '$.costScheduler.candidates');
  expectCost(c => { c.costScheduler.enabled = 'yes'; }, 'INVALID_TYPE', '$.costScheduler.enabled');
  expectCost(c => { c.costScheduler.timezone = 'Not/AZone'; }, 'INVALID_COST_SCHEDULER', '$.costScheduler.timezone');
  expectCost(c => { c.costScheduler.timezone = 8; }, 'INVALID_TYPE', '$.costScheduler.timezone');
  expectCost(c => { c.costScheduler.roleTiers = []; }, 'INVALID_TYPE', '$.costScheduler.roleTiers');
  expectCost(c => { c.costScheduler.roleTiers.extra = 1; }, 'UNKNOWN_KEY', '$.costScheduler.roleTiers.extra');
  for (const badTier of [0, 4, 1.5]) expectCost(c => { c.costScheduler.roleTiers.executor = badTier; }, 'INVALID_COST_SCHEDULER', '$.costScheduler.roleTiers.executor');
  expectCost(c => { c.costScheduler.roleTiers.helper = '1'; }, 'INVALID_TYPE', '$.costScheduler.roleTiers.helper');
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
  for (const badMultiplier of [0, -1, Number.POSITIVE_INFINITY, Number.NaN]) expectCost(c => { c.costScheduler.peak.multiplier = badMultiplier; }, 'INVALID_COST_SCHEDULER', '$.costScheduler.peak.multiplier');
  expectCost(c => { c.costScheduler.peak.multiplier = '2'; }, 'INVALID_TYPE', '$.costScheduler.peak.multiplier');
  expectCost(c => { c.costScheduler.peak.skipDates = '2026-10-01'; }, 'INVALID_TYPE', '$.costScheduler.peak.skipDates');
  for (const badDate of ['2026-02-30', '2026-13-01', '2026-10-32', 'not-a-date', '2026-1-01']) {
    expectCost(c => { c.costScheduler.peak.skipDates = [badDate]; }, 'INVALID_COST_SCHEDULER', '$.costScheduler.peak.skipDates');
  }
  expectCost(c => { c.costScheduler.peak.skipDates = [123]; }, 'INVALID_TYPE', '$.costScheduler.peak.skipDates');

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

  const removedCandidates = valid();
  removedCandidates.costScheduler.candidates = [{ alias: 'SECRET_ALIAS_VALUE', tier: 3, price: 1 }];
  let removedError;
  try { compile(removedCandidates); } catch (error) { removedError = error; }
  assert.equal(removedError.code, 'UNKNOWN_KEY');
  assert.equal(removedError.path, '$.costScheduler.candidates');
  const removedText = describeConfigError(removedError);
  assert.ok(removedText.includes('$.costScheduler.<field>'));
  assert.equal(removedText.includes('SECRET_ALIAS_VALUE'), false);
  assert.equal(removedText.includes('candidates'), false);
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
  assert.equal(/[A-Za-z]:\\\\/.test(JSON.stringify(example)), false, 'examples must not contain Windows local paths');
  assert.equal(/https?:\/\//i.test(JSON.stringify(example)), false, 'examples must not contain URLs');
  assert.equal(/api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password/i.test(JSON.stringify(example)), false);
  assert.doesNotThrow(() => compile(second), 'public defaults must compile');
});

test('collaboration personas teach factual discipline without giving read-only/worker roles wait tools', () => {
  const insert = insertOf(fresh(), { platform: 'win32' });
  const persona = id => personaOf(findPreset(insert, id));
  const shared = ['先锁定术语与验收标准', '单测通过不等于', '不凭相似名称', '协作按需', '不空转', '实际核对交付', '复用现有子代理'];
  for (const id of ['relay-quality', 'relay-fast', 'relay-review', 'relay-worker', 'relay-critic']) {
    const text = persona(id);
    for (const token of shared) assert.ok(text.includes(token), id + ' persona must include discipline token ' + token);
  }
  for (const id of ['relay-quality', 'relay-fast']) {
    const text = persona(id);
    for (const token of ['wait_agent', 'send_message', '不要用连续', '不要反复新启子代理重做同一职责', '每次收到报告或完成通知', '真实用户路径', '未验证项']) {
      assert.ok(text.includes(token), id + ' persona must include collaboration token ' + token);
    }
  }
  for (const id of ['relay-review', 'relay-worker', 'relay-critic']) {
    const text = persona(id);
    assert.equal(text.includes('wait_agent'), false, id + ' persona must not mention wait_agent');
    assert.equal(text.includes('send_message'), false, id + ' persona must not mention send_message');
  }
});

test('wait guidance follows installed DSH 0.3.0-rc.3 semantics: native completion wake first, single long wait_agent only when blocked in-turn', () => {
  const insert = insertOf(fresh(), { platform: 'win32' });
  const persona = id => personaOf(findPreset(insert, id));
  for (const id of ['relay-quality', 'relay-fast']) {
    const text = persona(id);
    for (const token of [
      '等待与唤醒',
      '优先直接结束当前轮次',
      '自动把完成通知投递到你的下一步输入并唤醒空闲父代理',
      '仅父代理在线时递送',
    ]) assert.ok(text.includes(token), id + ' waiting guidance must mention ' + token);
    for (const token of [
      '不要用 list_agents、短 wait_agent 或 sleep 反复轮询',
      '不要用连续',
      '不要用连续 `wait_agent` 空转轮询',
      '只有必须在同一轮次或同一次工具调用内收齐结果时，才调用 `wait_agent`',
      'timeout_ms`（10000–3600000 的整数',
      '`{timedOut:false}` 后立即结束等待和本次代码执行',
      '只返回是否超时，不返回正文也不消费输入',
      '不能据此宣称子代理成功',
      '若超时或本宿主未自动递送完成通知，改用一次长阻塞',
      '核对 list_agents、实际工具记录与交付物，收齐全部结果，不丢结果',
    ]) assert.ok(text.includes(token), id + ' waiting guidance must include host fact: ' + token);
  }
  for (const id of ['relay-review', 'relay-worker', 'relay-critic']) {
    const text = persona(id);
    assert.equal(text.includes('wait_agent'), false, id + ' must not teach wait_agent without delegation tools');
    assert.equal(text.includes('优先直接结束当前轮次'), false, id + ' does not delegate so must not mention waiting for child results');
  }
  // The control row stays mounted but without interrupt; DSH still registers wait_agent for it.
  for (const id of ['relay-quality', 'relay-fast']) {
    const row = findPreset(insert, id);
    assert.deepEqual(plugin(row, 'tool-subagent-control').config, { interrupt: false });
  }
});
