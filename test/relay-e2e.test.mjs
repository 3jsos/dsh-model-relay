import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { verifyRelayE2E, parseCliArgs } from '../tools/check-relay-e2e.mjs';

const CLI = fileURLToPath(new URL('../tools/check-relay-e2e.mjs', import.meta.url));
const ROOT_ID = 'session-11111111-1111-4111-8111-111111111111';
const CHILD_ID = '22222222-2222-4222-8222-222222222222';
const CALL_ID = 'call_relay_quick_0001';
const PHRASE = 'relay-7QK3-mint';
const DESCRIPTION = '只复述随机短语';
const CHILD_NAME = 'quick-one';
const PROMPT = `请只回复这个随机短语，不要读写文件、运行命令、访问网络或调用其他工具：${PHRASE}`;
const SUMMARY = `Background subagent ${CHILD_NAME} finished and will do no further work unless you send it more.`;
const CREATED = 1700000000000;

function clone(value) { return structuredClone(value); }

function fixture() {
  const settlement = {
    role: 'user',
    id: 'msg-settled-0001',
    content: [
      { type: 'text', text: SUMMARY },
      { type: 'text', text: 'Its closing message:' },
      { type: 'text', text: PHRASE },
    ],
    source: { kind: 'subagent-settled', form: 'notice', summary: SUMMARY, stopReason: 'completed', senderSessionId: CHILD_ID },
  };
  const promptMessage = {
    role: 'user',
    id: 'msg-child-task-0001',
    content: [{ type: 'text', text: 'Agent lead sent a message: ' }, { type: 'text', text: PROMPT }],
    source: { kind: 'agent-message', form: 'relay', senderSessionId: ROOT_ID },
  };
  const root = {
    header: {
      type: 'session', version: 4, id: ROOT_ID, createdAt: CREATED, cwd: 'C:\\work\\sandbox',
      isSeeded: false, delegationDepth: 0, agentPreset: 'relay-quality',
    },
    events: [
      { type: 'user/message', data: { role: 'user', id: 'msg-user-0001', source: { kind: 'user', rpcId: 'rpc-1' }, content: [{ type: 'text', text: `只复述 ${PHRASE}` }] } },
      { type: 'turn/start', data: { turn: 1 } },
      { type: 'tool/call', data: { turn: 1, step: 1, callId: CALL_ID, name: 'relay_quick', arguments: JSON.stringify({ description: DESCRIPTION, name: CHILD_NAME, prompt: PROMPT }) } },
      { type: 'subagent/catalog', data: { version: 3, childId: CHILD_ID, childCreatedAt: CREATED + 1000, mode: 'continuable', label: DESCRIPTION, name: CHILD_NAME } },
      { type: 'tool/result', data: { turn: 1, step: 1, message: { role: 'tool', source: { kind: 'tool', callId: CALL_ID }, toolCallId: CALL_ID, content: [{ type: 'text', text: `started subagent ${CHILD_NAME}` }], isError: false, id: 'msg-tool-result-0001' } } },
      { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
      { type: 'agent/inbox/spliced', data: { target: 'next-turn', start: 0, inserted: [clone(settlement)] } },
      { type: 'user/message', data: clone(settlement) },
      { type: 'turn/start', data: { turn: 2 } },
      { type: 'assistant/message', data: { turn: 2, step: 1, message: { role: 'assistant', content: [{ type: 'text', text: PHRASE }], source: { kind: 'model', provider: 'mock-provider', model: 'mock-model' } } } },
      { type: 'turn/end', data: { turn: 2, reason: { kind: 'completed' } } },
    ],
  };
  const child = {
    header: {
      type: 'session', version: 4, id: CHILD_ID, createdAt: CREATED + 1000, cwd: 'C:\\work\\sandbox',
      parentSession: ROOT_ID, isSeeded: false, origin: 'subagent', delegationDepth: 1, agentPreset: 'relay-worker',
    },
    events: [
      { type: 'agent-preset/selected', data: { agentPreset: 'relay-worker' } },
      { type: 'subagent/descriptor', data: { version: 3, mode: 'continuable', provider: 'spawn', label: DESCRIPTION } },
      { type: 'model/selection', data: { provider: 'mock-provider', model: 'mock-model', reasoningEffort: 'low' } },
      { type: 'agent/inbox/spliced', data: { target: 'next-turn', start: 0, inserted: [clone(promptMessage)] } },
      { type: 'turn/start', data: { turn: 1 } },
      { type: 'user/message', data: clone(promptMessage) },
      { type: 'assistant/message', data: { turn: 1, step: 1, message: { role: 'assistant', content: [{ type: 'reasoning', text: 'Only repeat the required phrase.' }, { type: 'text', text: PHRASE }], source: { kind: 'model', provider: 'mock-provider', model: 'mock-model' } } } },
      { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
    ],
  };
  return { root, child };
}

function serialize(record) {
  const lines = [JSON.stringify(record.header)];
  record.events.forEach((event, index) => {
    lines.push(JSON.stringify({ ...event, seq: index, time: CREATED + 2000 + index }));
  });
  return lines.join('\n') + '\n';
}

function materialize(t, data, { compress = false, asDirectory = false, suffix = '' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-e2e-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (name, record) => {
    let text = serialize(record);
    let extension = '.jsonl';
    if (compress) {
      assert.equal(typeof zlib.zstdCompressSync, 'function', 'test runtime must support zstd');
      text = zlib.zstdCompressSync(Buffer.from(text, 'utf8'));
      extension = '.jsonl.zstd';
    }
    if (asDirectory) {
      const target = path.join(dir, name + suffix);
      fs.mkdirSync(target, { recursive: true });
      const file = path.join(target, `session.v4${extension}`);
      fs.writeFileSync(file, text);
      return target;
    }
    const file = path.join(dir, `${name}${extension}`);
    fs.writeFileSync(file, text);
    return file;
  };
  return { rootPath: write('root', data.root), childPath: write('child', data.child) };
}

function rejected(t, mutate, expectedCode, options = {}) {
  const data = fixture();
  mutate(data);
  const { rootPath, childPath } = materialize(t, data, options);
  const report = verifyRelayE2E({ rootPath, childPath, phrase: PHRASE });
  assert.equal(report.ok, false, 'expected rejection with ' + expectedCode);
  assert.ok(report.failures.includes(expectedCode), `expected ${expectedCode}, got ${JSON.stringify(report.failures)}`);
  assertSanitized(report);
  return report;
}

function assertSanitized(value) {
  const text = JSON.stringify(value);
  assert.equal(text.includes(PHRASE), false, 'raw phrase must not be echoed');
  assert.equal(text.includes(PROMPT), false, 'raw prompt must not be echoed');
  assert.equal(text.includes('C:\\\\work\\\\sandbox'), false, 'cwd must not be echoed');
}

test('accepts a complete real-shaped relay-quality -> relay_quick -> relay-worker chain', (t) => {
  const { rootPath, childPath } = materialize(t, fixture());
  const report = verifyRelayE2E({ rootPath, childPath, phrase: PHRASE });
  assert.deepEqual(report.failures, []);
  assert.equal(report.ok, true);
  assert.equal(report.schema, 'dsh-model-relay/e2e-v1');
  assert.equal(report.summary.rootPreset, 'relay-quality');
  assert.equal(report.summary.workerPreset, 'relay-worker');
  assert.equal(report.summary.delegationTool, 'relay_quick');
  assert.equal(report.summary.rootSessionId, ROOT_ID);
  assert.equal(report.summary.childSessionId, CHILD_ID);
  assert.equal(report.summary.toolCallId, CALL_ID);
  assert.equal(report.summary.childName, CHILD_NAME);
  assert.equal(report.summary.settlementSource, 'subagent-settled');
  assert.equal(report.summary.stopReason, 'completed');
  assert.deepEqual(report.summary.phraseMatched, {
    delegation: true, workerTask: true, workerReply: true, settlementNotice: true, rootFinalReply: true,
  });
  assert.equal(report.summary.rootFinalReplyExact, true);
  assert.equal(report.summary.wakePath, 'native-auto-wake');
  assert.deepEqual(report.summary.rootToolCalls, { relay_quick: 1 });
  assert.deepEqual(report.summary.workerToolCalls, {});
  assert.equal(report.summary.phraseSha256, crypto.createHash('sha256').update(PHRASE).digest('hex'));
  assert.match(report.summary.recordSha256.root, /^[0-9a-f]{64}$/);
  assert.match(report.summary.recordSha256.child, /^[0-9a-f]{64}$/);
  assertSanitized(report);
});

test('accepts .zstd records and session directories, and rejects a missing child record', (t) => {
  const { rootPath, childPath } = materialize(t, fixture(), { compress: true, asDirectory: true });
  const report = verifyRelayE2E({ rootPath, childPath, phrase: PHRASE });
  assert.equal(report.ok, true);
  assert.deepEqual(report.failures, []);
  const missing = verifyRelayE2E({ rootPath, childPath: path.join(path.dirname(rootPath), 'missing-child'), phrase: PHRASE });
  assert.equal(missing.ok, false);
  assert.ok(missing.failures.includes('CHILD_RECORD_MISSING'));
});

test('CLI is repeatable, exits 0 only on success, and prints no phrase, prompt, reply or path', (t) => {
  const { rootPath, childPath } = materialize(t, fixture());
  const first = spawnSync(process.execPath, [CLI, '--root', rootPath, '--child', childPath, '--phrase', PHRASE], { encoding: 'utf8' });
  const second = spawnSync(process.execPath, [CLI, rootPath, childPath, PHRASE], { encoding: 'utf8' });
  assert.equal(first.status, 0, first.stderr);
  assert.equal(second.status, 0, second.stderr);
  assert.equal(first.stdout, second.stdout, 'same records and phrase must yield identical output');
  assert.equal(first.stdout.includes(PHRASE), false, 'stdout must not contain phrase');
  assert.equal(first.stdout.includes(PROMPT), false, 'stdout must not contain prompt');
  assert.equal(first.stdout.includes('cwd'), false);
  assert.equal(first.stdout.includes(path.dirname(rootPath)), false, 'stdout must not contain temp paths');
  const parsed = JSON.parse(first.stdout);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.summary.phraseMatched.rootFinalReply, true);

  const missing = spawnSync(process.execPath, [CLI, '--root', rootPath, '--child', path.join(path.dirname(rootPath), 'absent'), '--phrase', PHRASE], { encoding: 'utf8' });
  assert.equal(missing.status, 1);
  assert.equal(JSON.parse(missing.stdout).ok, false);
  assert.ok(JSON.parse(missing.stdout).failures.includes('CHILD_RECORD_MISSING'));
  const usage = spawnSync(process.execPath, [CLI, '--root', rootPath], { encoding: 'utf8' });
  assert.equal(usage.status, 1);
  assert.equal(JSON.parse(usage.stdout).failures.includes('USAGE'), true);
  assert.equal(parseCliArgs(['--help']).help, true);
});

test('accepts wait_agent as an allowed collaboration control and reports that path', (t) => {
  const data = fixture();
  const call = { type: 'tool/call', data: { turn: 1, step: 2, callId: 'call_wait_agent_0001', name: 'wait_agent', arguments: JSON.stringify({ timeout_ms: 120000 }) } };
  const result = { type: 'tool/result', data: { turn: 1, step: 2, message: { role: 'tool', source: { kind: 'tool', callId: 'call_wait_agent_0001' }, toolCallId: 'call_wait_agent_0001', content: [{ type: 'text', text: '{"timedOut":false}' }], isError: false, id: 'msg-tool-result-0002' } } };
  // Insert before the first turn end so the notice is consumed inside the same turn.
  const turnEndIndex = data.root.events.findIndex(event => event.type === 'turn/end');
  data.root.events.splice(turnEndIndex, 0, call, result);
  data.root.events = data.root.events.filter(event => event.type !== 'agent/inbox/spliced' || !Array.isArray(event.data.inserted) || !event.data.inserted.some(message => message.source.kind === 'subagent-settled'));
  const spliceIndex = data.root.events.findIndex(event => event.type === 'user/message' && event.data.source.kind === 'subagent-settled');
  const settlement = data.root.events[spliceIndex].data;
  data.root.events.splice(spliceIndex, 0, { type: 'agent/inbox/spliced', data: { target: 'next-step', start: 0, inserted: [clone(settlement)] } });
  // With wait_agent in the same turn, the final reply follows the notice in that turn.
  data.root.events = data.root.events.filter(event => !(event.type === 'turn/start' && event.data.turn === 2));
  const lastTurnEnd = data.root.events.pop();
  assert.equal(lastTurnEnd.type, 'turn/end');
  data.root.events = data.root.events.filter(event => event.type !== 'turn/end');
  lastTurnEnd.data.turn = 1;
  data.root.events.push(lastTurnEnd);
  const { rootPath, childPath } = materialize(t, data);
  const report = verifyRelayE2E({ rootPath, childPath, phrase: PHRASE });
  assert.equal(report.ok, true, JSON.stringify(report.failures));
  assert.equal(report.summary.wakePath, 'wait_agent');
  assert.deepEqual(report.summary.rootToolCalls, { relay_quick: 1, wait_agent: 1 });
});

test('rejects a wrong preset chain (collab-quality root or wrong worker preset)', (t) => {
  rejected(t, data => { data.root.header.agentPreset = 'collab-quality'; }, 'ROOT_PRESET_MISMATCH');
  rejected(t, data => { data.child.header.agentPreset = 'relay-critic'; }, 'WORKER_PRESET_MISMATCH');
  rejected(t, data => { data.child.header.parentSession = 'session-99999999-9999-4999-8999-999999999999'; }, 'CHILD_PARENT_MISMATCH');
  rejected(t, data => { data.child.header.delegationDepth = 2; }, 'CHILD_DEPTH_MISMATCH');
});

test('rejects a simulated text-only chain with no real relay_quick tool call', (t) => {
  rejected(t, data => {
    data.root.events = data.root.events.filter(event => event.type !== 'tool/call' && event.type !== 'tool/result' && event.type !== 'subagent/catalog'
      && !(event.type === 'user/message' && event.data.source && event.data.source.kind === 'subagent-settled')
      && !(event.type === 'agent/inbox/spliced' && Array.isArray(event.data.inserted) && event.data.inserted.some(m => m.source && m.source.kind === 'subagent-settled')));
    data.root.events.push({ type: 'assistant/message', data: { turn: 1, step: 1, message: { role: 'assistant', content: [{ type: 'text', text: `relay_quick returned ${PHRASE} successfully from relay-worker.` }] } } });
  }, 'MISSING_RELAY_QUICK_CALL');
});

test('rejects failed or forged activation receipts and mismatched child links', (t) => {
  rejected(t, data => {
    const result = data.root.events.find(event => event.type === 'tool/result');
    result.data.message.isError = true;
  }, 'TOOL_RESULT_ERROR');
  rejected(t, data => {
    const result = data.root.events.find(event => event.type === 'tool/result');
    result.data.message.content[0].text = `relay_quick returned ${PHRASE}`;
  }, 'TOOL_RESULT_NOT_ACTIVATION');
  rejected(t, data => {
    const result = data.root.events.find(event => event.type === 'tool/result');
    result.data.message.toolCallId = 'call_some_other_tool';
  }, 'TOOL_RESULT_MISSING');
  rejected(t, data => {
    const catalog = data.root.events.find(event => event.type === 'subagent/catalog');
    catalog.data.childId = '33333333-3333-4333-8333-333333333333';
  }, 'CATALOG_CHILD_MISMATCH');
  rejected(t, data => {
    data.root.events = data.root.events.filter(event => event.type !== 'subagent/catalog');
  }, 'MISSING_CATALOG');
  rejected(t, data => {
    const descriptor = data.child.events.find(event => event.type === 'subagent/descriptor');
    descriptor.data.label = 'different task';
  }, 'CHILD_LABEL_MISMATCH');
});

test('rejects missing, error or forged settlement notices', (t) => {
  rejected(t, data => {
    const splice = data.root.events.find(event => event.type === 'agent/inbox/spliced' && Array.isArray(event.data.inserted) && event.data.inserted.some(m => m.source && m.source.kind === 'subagent-settled'));
    splice.type = 'agent/inbox/spliced-noop';
  }, 'MISSING_SETTLEMENT_INBOX');
  rejected(t, data => {
    data.root.events = data.root.events.filter(event => !(event.type === 'user/message' && event.data.source && event.data.source.kind === 'subagent-settled')
      && !(event.type === 'agent/inbox/spliced' && Array.isArray(event.data.inserted) && event.data.inserted.some(m => m.source && m.source.kind === 'subagent-settled')));
  }, 'MISSING_SETTLEMENT');
  // The settlement reached the parent inbox but was never consumed into a durable user/message.
  const unconsumed = rejected(t, data => {
    data.root.events = data.root.events.filter(event => !(event.type === 'user/message' && event.data.source && event.data.source.kind === 'subagent-settled'));
  }, 'SETTLEMENT_NOT_CONSUMED');
  assert.equal(unconsumed.summary.settlementInboxReceived, true);
  assert.equal(unconsumed.summary.settlementConsumed, false);
  assert.equal(unconsumed.summary.settlementState, 'inbox-received-not-consumed');
  assert.equal(unconsumed.failures.includes('MISSING_SETTLEMENT'), false);
  assert.equal(unconsumed.failures.includes('MISSING_SETTLEMENT_INBOX'), false);
  assert.ok(unconsumed.failures.includes('FINAL_REPLY_MISSING'));
  rejected(t, data => {
    for (const event of data.root.events) {
      if (event.type === 'user/message' && event.data.source && event.data.source.kind === 'subagent-settled') event.data.source.stopReason = 'error';
      if (event.type === 'agent/inbox/spliced' && Array.isArray(event.data.inserted)) {
        for (const message of event.data.inserted) if (message.source && message.source.kind === 'subagent-settled') message.source.stopReason = 'error';
      }
    }
  }, 'SETTLEMENT_STOP_REASON_MISMATCH');
  rejected(t, data => {
    for (const event of data.root.events) {
      if (event.type === 'user/message' && event.data.source && event.data.source.kind === 'subagent-settled') event.data.source.senderSessionId = '33333333-3333-4333-8333-333333333333';
    }
  }, 'UNRELATED_SETTLEMENT');
  rejected(t, data => {
    for (const event of data.root.events) {
      if (event.type === 'user/message' && event.data.source && event.data.source.kind === 'subagent-settled') {
        event.data.content[2].text = 'relay-other-phrase';
      }
      if (event.type === 'agent/inbox/spliced' && Array.isArray(event.data.inserted)) {
        for (const message of event.data.inserted) if (message.source && message.source.kind === 'subagent-settled') message.content[2].text = 'relay-other-phrase';
      }
    }
  }, 'PHRASE_NOT_IN_SETTLEMENT');
});

test('rejects incomplete worker runs, wrong phrase replies and missing final replies', (t) => {
  rejected(t, data => {
    const childAssistant = data.child.events.find(event => event.type === 'assistant/message');
    childAssistant.data.message.content[1].text = 'relay-other-phrase';
  }, 'WORKER_REPLY_MISMATCH');
  // Missing child final assistant message while a completed turn/end exists must
  // reject cleanly (never dereference null) with WORKER_REPLY_MISSING.
  const noChildFinal = rejected(t, data => {
    data.child.events = data.child.events.filter(event => event.type !== 'assistant/message');
  }, 'WORKER_REPLY_MISSING');
  assert.equal(noChildFinal.failures.includes('WORKER_NOT_COMPLETED'), false);
  assert.equal(noChildFinal.summary.phraseMatched.workerReply, false);
  rejected(t, data => {
    const childEnd = data.child.events.find(event => event.type === 'turn/end');
    childEnd.data.reason = { kind: 'error' };
  }, 'WORKER_NOT_COMPLETED');
  rejected(t, data => {
    const rootFinal = data.root.events.filter(event => event.type === 'assistant/message').at(-1);
    rootFinal.data.message.content[0].text = '完成，但没有复述短语。';
  }, 'FINAL_REPLY_MISMATCH');
  // A parent sentence that merely contains the phrase is not an exact echo.
  const explained = rejected(t, data => {
    const rootFinal = data.root.events.filter(event => event.type === 'assistant/message').at(-1);
    rootFinal.data.message.content[0].text = `我没有得到结果，期望是 ${PHRASE}`;
  }, 'FINAL_REPLY_MISMATCH');
  assert.equal(explained.summary.phraseMatched.rootFinalReply, false);
  assert.equal(explained.summary.rootFinalReplyExact, false);
  rejected(t, data => {
    data.root.events = data.root.events.filter(event => event.type !== 'assistant/message');
  }, 'FINAL_REPLY_MISSING');
  rejected(t, data => {
    data.root.events = data.root.events.filter(event => !(event.type === 'turn/end' && event.data.turn === 2));
  }, 'ROOT_NOT_COMPLETED');
});

test('accepts a parent echo with surrounding whitespace after trimming', (t) => {
  const data = fixture();
  const rootFinal = data.root.events.filter(event => event.type === 'assistant/message').at(-1);
  rootFinal.data.message.content[0].text = `  \n${PHRASE}\t `;
  const { rootPath, childPath } = materialize(t, data);
  const report = verifyRelayE2E({ rootPath, childPath, phrase: PHRASE });
  assert.equal(report.ok, true, JSON.stringify(report.failures));
  assert.equal(report.summary.phraseMatched.rootFinalReply, true);
  assert.equal(report.summary.rootFinalReplyExact, true);
});

test('rejects unauthorized tools in root or worker, repeated relay_quick and phrase in worker tools', (t) => {
  rejected(t, data => {
    data.root.events.splice(2, 0, { type: 'tool/call', data: { turn: 1, step: 1, callId: 'call_read_0001', name: 'read', arguments: '{"file_path":"secret.txt"}' } });
  }, 'ROOT_UNEXPECTED_TOOL');
  rejected(t, data => {
    data.root.events.splice(2, 0, { type: 'tool/call', data: { turn: 1, step: 1, callId: 'call_exec_0001', name: 'relay_execute', arguments: '{"description":"x","prompt":"y"}' } });
  }, 'ROOT_UNEXPECTED_TOOL');
  rejected(t, data => {
    data.child.events.splice(6, 0, { type: 'tool/call', data: { turn: 1, step: 1, callId: 'call_pwsh_0001', name: 'pwsh', arguments: '{"command":"echo nope"}' } });
  }, 'WORKER_USED_TOOLS');
  rejected(t, data => {
    data.child.events.splice(6, 0, { type: 'tool/ptc-dispatch', data: { rootCallId: 'call_run_code_1', parentCallId: 'c', subCallId: 's', name: 'pwsh', arguments: {}, isError: false, content: [] } });
  }, 'WORKER_USED_TOOLS');
  rejected(t, data => {
    data.root.events.splice(3, 0, { type: 'tool/call', data: { turn: 1, step: 1, callId: 'call_relay_quick_0002', name: 'relay_quick', arguments: JSON.stringify({ description: 'again', prompt: PHRASE }) } });
  }, 'MULTIPLE_RELAY_QUICK_CALLS');
  rejected(t, data => {
    const call = data.root.events.find(event => event.type === 'tool/call');
    call.data.arguments = JSON.stringify({ description: DESCRIPTION, prompt: '只回复 good-morning' });
  }, 'PHRASE_NOT_IN_DELEGATION');
});

test('rejects malformed records, invalid phrases and bad sequence order', (t) => {
  const data = fixture();
  const { rootPath, childPath } = materialize(t, data);
  const bad = verifyRelayE2E({ rootPath, childPath, phrase: 'bad phrase with spaces' });
  assert.equal(bad.ok, false);
  assert.ok(bad.failures.includes('INVALID_PHRASE'));
  assert.equal(JSON.stringify(bad).includes('bad phrase with spaces'), false);

  const malformedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-e2e-bad-'));
  t.after(() => fs.rmSync(malformedDir, { recursive: true, force: true }));
  const malformedRoot = path.join(malformedDir, 'root.jsonl');
  fs.writeFileSync(malformedRoot, serialize(data.root).replace('"type":"tool/call"', '"type":"tool/call",broken'));
  const malformed = verifyRelayE2E({ rootPath: malformedRoot, childPath, phrase: PHRASE });
  assert.equal(malformed.ok, false);
  assert.ok(malformed.failures.includes('ROOT_RECORD_MALFORMED'));

  const seqDir = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-e2e-seq-'));
  t.after(() => fs.rmSync(seqDir, { recursive: true, force: true }));
  const seqRoot = path.join(seqDir, 'root.jsonl');
  fs.writeFileSync(seqRoot, serialize(data.root).replace('"seq":2', '"seq":1'));
  const seqBad = verifyRelayE2E({ rootPath: seqRoot, childPath, phrase: PHRASE });
  assert.equal(seqBad.ok, false);
  assert.ok(seqBad.failures.includes('ROOT_SEQUENCE_INVALID'));

  const missingRoot = verifyRelayE2E({ rootPath: path.join(malformedDir, 'none.jsonl'), childPath, phrase: PHRASE });
  assert.equal(missingRoot.ok, false);
  assert.ok(missingRoot.failures.includes('ROOT_RECORD_MISSING'));
  const dir = spawnSync(process.execPath, [CLI, '--root', rootPath, '--child', childPath, '--phrase', 'bad phrase with spaces'], { encoding: 'utf8' });
  assert.equal(dir.status, 1);
  assert.equal(dir.stdout.includes('bad phrase with spaces'), false);
});

test('accepts DSH multi-frame zstd and a New Session default header overridden by agent-preset/selected', (t) => {
  const data = fixture();
  // Real Web/Desktop New Session starts with the profile-default header preset;
  // picking relay-quality before the first turn records agent-preset/selected.
  data.root.header.agentPreset = 'collab-quality';
  data.root.events.unshift({ type: 'agent-preset/selected', data: { agentPreset: 'relay-quality' } });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-e2e-frames-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const rootFile = path.join(dir, 'root.jsonl.zstd');
  const childFile = path.join(dir, 'child.jsonl.zstd');
  const rawRoot = Buffer.from(serialize(data.root), 'utf8');
  const cut1 = Math.floor(rawRoot.length / 3);
  const cut2 = Math.floor((rawRoot.length * 2) / 3);
  // DSH flushes independent zstd frames over time; Node zstdDecompressSync
  // would only return the first frame, so the checker must decode them all.
  fs.writeFileSync(rootFile, Buffer.concat([
    zlib.zstdCompressSync(rawRoot.subarray(0, cut1)),
    zlib.zstdCompressSync(rawRoot.subarray(cut1, cut2)),
    zlib.zstdCompressSync(rawRoot.subarray(cut2)),
  ]));
  const rawChild = Buffer.from(serialize(data.child), 'utf8');
  const half = Math.floor(rawChild.length / 2);
  fs.writeFileSync(childFile, Buffer.concat([
    zlib.zstdCompressSync(rawChild.subarray(0, half)),
    zlib.zstdCompressSync(rawChild.subarray(half)),
  ]));
  const report = verifyRelayE2E({ rootPath: rootFile, childPath: childFile, phrase: PHRASE });
  assert.equal(report.ok, true, JSON.stringify(report.failures));
  assert.equal(report.summary.rootPreset, 'relay-quality');
  assert.equal(report.summary.workerPreset, 'relay-worker');
  assert.equal(report.summary.wakePath, 'native-auto-wake');

  // A later preset switch away from relay-quality before the tool call must fail.
  const switched = fixture();
  switched.root.events.unshift({ type: 'agent-preset/selected', data: { agentPreset: 'relay-quality' } });
  switched.root.events.splice(2, 0, { type: 'agent-preset/selected', data: { agentPreset: 'collab-quality' } });
  const switchedFiles = materialize(t, switched);
  const rejectedSwitch = verifyRelayE2E({ rootPath: switchedFiles.rootPath, childPath: switchedFiles.childPath, phrase: PHRASE });
  assert.equal(rejectedSwitch.ok, false);
  assert.ok(rejectedSwitch.failures.includes('ROOT_PRESET_MISMATCH'));
});
