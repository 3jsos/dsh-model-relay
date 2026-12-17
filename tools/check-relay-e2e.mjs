/**
 * Offline acceptance checker for the real DSH session records of the
 * relay-quality -> relay_quick -> relay-worker smoke chain.
 *
 * The CLI takes explicit record paths (a session directory or its
 * session.v4.jsonl[.zstd] file) plus the random phrase used for the run. It
 * validates the durable host records only; it never contacts a model, reads
 * credentials, writes the profile, installs anything or touches the network.
 * Output is a sanitized JSON report: no prompt, reply, path or phrase text is
 * printed. Exit code 0 means every check passed; any missing, mismatched or
 * simulated link is rejected with exit code 1.
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const SCHEMA = 'dsh-model-relay/e2e-v1';
export const ROOT_PRESET = 'relay-quality';
export const WORKER_PRESET = 'relay-worker';
export const DELEGATION_TOOL = 'relay_quick';
// relay-quality is read-only; for this minimal smoke run the parent may only
// delegate once and use DSH's collaboration controls to await the result.
export const ALLOWED_ROOT_TOOLS = Object.freeze(['relay_quick', 'wait_agent', 'list_agents', 'send_message']);
const PHRASE_PATTERN = /^[\x21-\x7e]{4,64}$/;
const SAFE_ID_PATTERN = /^[A-Za-z0-9_.:|=-]{1,200}$/;
const SAFE_NAME_PATTERN = /^[A-Za-z0-9_.:-]{1,80}$/;
const SESSION_FILE_CANDIDATES = ['session.v4.jsonl.zstd', 'session.v4.jsonl'];

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function sha256Text(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest('hex');
}

function sha256Buffer(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function safeId(value) {
  if (typeof value === 'string' && SAFE_ID_PATTERN.test(value)) return value;
  if (typeof value === 'string' && value.length > 0) return 'sha256:' + sha256Text(value).slice(0, 16);
  return null;
}

function safeName(value) {
  if (typeof value === 'string' && SAFE_NAME_PATTERN.test(value)) return value;
  return 'redacted';
}

function safePreset(value) {
  return typeof value === 'string' && SAFE_NAME_PATTERN.test(value) ? value : null;
}

function textBlocks(content) {
  if (typeof content === 'string') return [content];
  if (!Array.isArray(content)) return [];
  return content
    .filter(block => isObject(block) && block.type === 'text' && typeof block.text === 'string')
    .map(block => block.text);
}

function textOf(content) {
  return textBlocks(content).join('');
}

function assistantText(event) {
  return textOf(event && event.data && event.data.message && event.data.message.content);
}

/**
 * DSH appends one independent zstd frame per flushed batch. Node's
 * zstdDecompressSync stops after the first frame, so walk each frame's own
 * header/block structure (RFC 8878) and decompress every frame in order.
 */
function zstdFrameEnd(buffer, start) {
  if (start + 4 > buffer.length) throw new Error('truncated zstd frame');
  if (buffer[start] !== 0x28 || buffer[start + 1] !== 0xb5 || buffer[start + 2] !== 0x2f || buffer[start + 3] !== 0xfd) {
    throw new Error('invalid zstd magic');
  }
  if (start + 5 > buffer.length) throw new Error('truncated frame header');
  const descriptor = buffer[start + 4];
  const fcsFlag = descriptor >> 6;
  const singleSegment = (descriptor >> 5) & 1;
  const checksumFlag = (descriptor >> 2) & 1;
  const dictIdFlag = descriptor & 3;
  let pos = start + 5;
  if (singleSegment === 0) pos += 1; // Window_Descriptor
  pos += [0, 1, 2, 4][dictIdFlag]; // Dictionary_ID
  pos += fcsFlag === 0 ? (singleSegment === 1 ? 1 : 0) : fcsFlag === 1 ? 2 : fcsFlag === 2 ? 4 : 8;
  for (;;) {
    if (pos + 3 > buffer.length) throw new Error('truncated block header');
    const header = buffer[pos] | (buffer[pos + 1] << 8) | (buffer[pos + 2] << 16);
    pos += 3;
    const lastBlock = header & 1;
    const blockType = (header >> 1) & 3;
    const blockSize = header >> 3;
    if (blockType === 3) throw new Error('reserved zstd block');
    pos += blockType === 1 ? 1 : blockSize; // RLE stores one byte, raw/compressed store blockSize
    if (pos > buffer.length) throw new Error('truncated block payload');
    if (lastBlock === 1) break;
  }
  if (checksumFlag === 1) pos += 4;
  if (pos > buffer.length) throw new Error('truncated checksum');
  return pos;
}

function decodeZstdFrames(buffer) {
  const chunks = [];
  let start = 0;
  while (start < buffer.length) {
    // Tolerate zero padding after a final frame (some writers pad files).
    if (buffer[start] === 0) {
      let probe = start;
      while (probe < buffer.length && buffer[probe] === 0) probe += 1;
      if (probe === buffer.length) break;
    }
    if (start + 4 > buffer.length) throw new Error('trailing bytes after zstd frame');
    const magicLE = buffer.readUInt32LE(start);
    if (magicLE === 0xfd2fb528) {
      const end = zstdFrameEnd(buffer, start);
      chunks.push(zlib.zstdDecompressSync(buffer.subarray(start, end)));
      start = end;
      continue;
    }
    // Skippable frame: 0x184D2A50..0x184D2A5F followed by a 4-byte size.
    if ((magicLE & 0xfffffff0) === 0x184d2a50) {
      if (start + 8 > buffer.length) throw new Error('truncated skippable frame');
      const skip = buffer.readUInt32LE(start + 4);
      if (start + 8 + skip > buffer.length) throw new Error('truncated skippable payload');
      start += 8 + skip;
      continue;
    }
    throw new Error('unexpected zstd frame boundary');
  }
  return Buffer.concat(chunks);
}

function readRecord(inputPath, label, failures) {
  const fail = code => failures.push(`${label}_${code}`);
  if (typeof inputPath !== 'string' || inputPath.trim().length === 0) {
    fail('RECORD_MISSING');
    return null;
  }
  const resolved = path.resolve(inputPath);
  let stat;
  try {
    stat = fs.statSync(resolved);
  } catch {
    fail('RECORD_MISSING');
    return null;
  }
  let file = resolved;
  if (stat.isDirectory()) {
    file = SESSION_FILE_CANDIDATES.map(name => path.join(resolved, name))
      .find(candidate => {
        try { return fs.statSync(candidate).isFile(); } catch { return false; }
      });
    if (!file) {
      fail('RECORD_MISSING');
      return null;
    }
  } else if (!stat.isFile()) {
    fail('RECORD_UNREADABLE');
    return null;
  }
  let buffer;
  try {
    buffer = fs.readFileSync(file);
  } catch {
    fail('RECORD_UNREADABLE');
    return null;
  }
  const digest = sha256Buffer(buffer);
  let text;
  const zstdMagic = buffer.length >= 4 && buffer[0] === 0x28 && buffer[1] === 0xb5 && buffer[2] === 0x2f && buffer[3] === 0xfd;
  if (zstdMagic) {
    if (typeof zlib.zstdDecompressSync !== 'function') {
      fail('RECORD_DECODE_FAILED');
      return { digest, header: null, events: null };
    }
    try {
      const decoded = decodeZstdFrames(buffer);
      text = decoded.toString('utf8');
    } catch {
      fail('RECORD_DECODE_FAILED');
      return { digest, header: null, events: null };
    }
  } else {
    text = buffer.toString('utf8');
  }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const lines = text.split(/\r?\n/).filter(line => line.trim().length > 0);
  if (lines.length === 0) {
    fail('RECORD_MALFORMED');
    return { digest, header: null, events: null };
  }
  const parsed = [];
  for (const line of lines) {
    let value;
    try {
      value = JSON.parse(line);
    } catch {
      fail('RECORD_MALFORMED');
      return { digest, header: null, events: null };
    }
    if (!isObject(value)) {
      fail('RECORD_MALFORMED');
      return { digest, header: null, events: null };
    }
    parsed.push(value);
  }
  const header = parsed[0];
  if (header.type !== 'session') {
    fail('RECORD_MALFORMED');
    return { digest, header: null, events: null };
  }
  if (header.version !== 4) {
    fail('VERSION_UNSUPPORTED');
  }
  const events = parsed.slice(1);
  let previousSeq = -Infinity;
  for (const event of events) {
    if (typeof event.type !== 'string' || !Number.isSafeInteger(event.seq)) {
      fail('RECORD_MALFORMED');
      return { digest, header, events: null };
    }
    if (event.seq <= previousSeq) {
      fail('SEQUENCE_INVALID');
      return { digest, header, events: null };
    }
    previousSeq = event.seq;
  }
  return { digest, header, events };
}

function emptySummary() {
  return {
    rootPreset: null,
    workerPreset: null,
    delegationTool: null,
    rootSessionId: null,
    childSessionId: null,
    toolCallId: null,
    childName: null,
    settlementSource: null,
    stopReason: null,
    settlementInboxReceived: false,
    settlementConsumed: false,
    settlementState: 'missing',
    phraseMatched: {
      delegation: false,
      workerTask: false,
      workerReply: false,
      settlementNotice: false,
      rootFinalReply: false,
    },
    rootFinalReplyExact: false,
    wakePath: 'unknown',
    rootToolCalls: {},
    workerToolCalls: {},
    recordSha256: { root: null, child: null },
    phraseSha256: null,
  };
}

/**
 * Validate one relay-quality -> relay_quick -> relay-worker smoke run from its
 * root and worker session records. Pure apart from explicit file reads.
 * @returns sanitized JSON-safe report with `ok` and failure codes.
 */
export function verifyRelayE2E({ rootPath, childPath, phrase } = {}) {
  const failures = [];
  const fail = code => failures.push(code);
  const summary = emptySummary();
  const phraseValid = typeof phrase === 'string' && PHRASE_PATTERN.test(phrase);
  if (!phraseValid) fail('INVALID_PHRASE');
  if (phraseValid) summary.phraseSha256 = sha256Text(phrase);

  const root = readRecord(rootPath, 'ROOT', failures);
  const child = readRecord(childPath, 'CHILD', failures);
  if (root && root.digest) summary.recordSha256.root = root.digest;
  if (child && child.digest) summary.recordSha256.child = child.digest;
  if (!root || !root.header || !root.events || !child || !child.header || !child.events) {
    return finalize(failures, summary);
  }

  const rootHeader = root.header;
  const childHeader = child.header;
  const rootId = typeof rootHeader.id === 'string' ? rootHeader.id : null;
  const childId = typeof childHeader.id === 'string' ? childHeader.id : null;
  summary.rootSessionId = safeId(rootHeader.id);
  summary.childSessionId = safeId(childHeader.id);
  summary.rootPreset = safePreset(rootHeader.agentPreset);
  summary.workerPreset = safePreset(childHeader.agentPreset);

  // 1. Session identity and preset chain. A fresh Web/Desktop Session may be
  // created with the host's default header preset (for example collab-quality);
  // choosing relay-quality in the New Session UI records agent-preset/selected
  // before the first turn. The effective preset is therefore the latest
  // selection before the turn/tool call, falling back to the header value.
  if (rootId === null) fail('ROOT_SESSION_ID_INVALID');
  const rootPresetSelections = root.events.filter(event => event.type === 'agent-preset/selected');
  for (const event of rootPresetSelections) {
    if (!isObject(event.data) || typeof event.data.agentPreset !== 'string') fail('ROOT_PRESET_EVENT_INVALID');
  }
  const rootPresetBefore = seq => {
    let selected = null;
    for (const event of rootPresetSelections) {
      if (event.seq < seq && isObject(event.data) && typeof event.data.agentPreset === 'string') selected = event.data.agentPreset;
    }
    return selected !== null ? selected : rootHeader.agentPreset;
  };
  summary.rootPreset = safePreset(rootPresetBefore(Infinity));
  if (rootHeader.origin === 'subagent' || rootHeader.parentSession !== undefined
    || (rootHeader.delegationDepth !== undefined && rootHeader.delegationDepth !== 0)) {
    fail('ROOT_NOT_TOP_LEVEL');
  }
  if (childId === null) fail('CHILD_SESSION_ID_INVALID');
  if (childHeader.agentPreset !== WORKER_PRESET) fail('WORKER_PRESET_MISMATCH');
  if (childHeader.origin !== 'subagent') fail('CHILD_ORIGIN_MISMATCH');
  if (childHeader.parentSession !== rootId) fail('CHILD_PARENT_MISMATCH');
  if (childHeader.delegationDepth !== 1) fail('CHILD_DEPTH_MISMATCH');
  if (rootId !== null && rootId === childId) fail('SESSION_ID_COLLISION');

  // 2. Root tool calls: only relay_quick once plus collaboration controls.
  const rootCalls = [];
  for (const event of root.events) {
    if (event.type === 'tool/call') {
      const data = isObject(event.data) ? event.data : {};
      const name = typeof data.name === 'string' ? data.name : '';
      const display = name.length > 0 ? safeName(name) : 'invalid';
      summary.rootToolCalls[display] = (summary.rootToolCalls[display] || 0) + 1;
      if (!ALLOWED_ROOT_TOOLS.includes(name)) fail('ROOT_UNEXPECTED_TOOL');
      if (typeof data.callId !== 'string' || data.callId.length === 0) fail('ROOT_TOOL_CALL_INVALID');
      rootCalls.push({ event, data, name });
    } else if (event.type === 'tool/ptc-dispatch' || event.type === 'tool/ptc-dispatch-start') {
      // relay-quality is not a PTC preset; any nested dispatch is outside its authority.
      fail('ROOT_UNEXPECTED_TOOL');
    }
  }
  const callIdCounts = new Map();
  for (const call of rootCalls) {
    if (typeof call.data.callId === 'string') callIdCounts.set(call.data.callId, (callIdCounts.get(call.data.callId) || 0) + 1);
  }
  for (const count of callIdCounts.values()) if (count > 1) fail('DUPLICATE_TOOL_CALL_ID');

  const quickCalls = rootCalls.filter(call => call.name === DELEGATION_TOOL);
  if (quickCalls.length === 0) fail('MISSING_RELAY_QUICK_CALL');
  else if (quickCalls.length > 1) fail('MULTIPLE_RELAY_QUICK_CALLS');
  if (quickCalls.length === 0) return finalize(failures, summary);
  summary.delegationTool = DELEGATION_TOOL;
  const call = quickCalls[0];
  const callId = call.data.callId;
  const rootPresetAtCall = rootPresetBefore(call.event.seq);
  summary.rootPreset = safePreset(rootPresetAtCall);
  if (rootPresetAtCall !== ROOT_PRESET) fail('ROOT_PRESET_MISMATCH');
  summary.toolCallId = safeId(callId);

  // 3. Actual delegation arguments must carry the random phrase in the prompt.
  let args = null;
  if (typeof call.data.arguments === 'string') {
    try {
      args = JSON.parse(call.data.arguments);
    } catch {
      fail('DELEGATION_ARGUMENTS_INVALID');
    }
  } else if (isObject(call.data.arguments)) {
    args = call.data.arguments;
  } else {
    fail('DELEGATION_ARGUMENTS_INVALID');
  }
  const description = isObject(args) && typeof args.description === 'string' ? args.description : null;
  const prompt = isObject(args) && typeof args.prompt === 'string' ? args.prompt : null;
  if (description === null || description.trim().length === 0 || prompt === null || prompt.trim().length === 0) {
    fail('DELEGATION_ARGUMENTS_INVALID');
  }
  const requestedName = isObject(args) && typeof args.name === 'string' ? args.name : null;
  if (requestedName !== null && !/^[a-z][a-z0-9-]{0,31}$/.test(requestedName)) fail('DELEGATION_ARGUMENTS_INVALID');
  if (phraseValid && prompt !== null) {
    summary.phraseMatched.delegation = prompt.includes(phrase);
    if (!summary.phraseMatched.delegation) fail('PHRASE_NOT_IN_DELEGATION');
  }

  // 4. Actual successful activation receipt for this exact callId.
  const resultEvents = root.events.filter(event => {
    const message = event.type === 'tool/result' && isObject(event.data) ? event.data.message : null;
    return isObject(message) && message.toolCallId === callId;
  });
  if (resultEvents.length === 0) fail('TOOL_RESULT_MISSING');
  else if (resultEvents.length > 1) fail('DUPLICATE_TOOL_RESULT');
  let toolResult = null;
  let startedName = null;
  if (resultEvents.length > 0) {
    toolResult = resultEvents[0];
    const message = isObject(toolResult.data) && isObject(toolResult.data.message) ? toolResult.data.message : {};
    if (!isObject(message.source) || message.source.kind !== 'tool' || message.source.callId !== callId) fail('TOOL_RESULT_SOURCE_MISMATCH');
    if (toolResult.seq <= call.event.seq) fail('TOOL_RESULT_ORDER_INVALID');
    if (message.isError === true) fail('TOOL_RESULT_ERROR');
    const rendered = textOf(message.content).trim();
    const match = /^started subagent ([^\s]+)$/.exec(rendered);
    if (!match) fail('TOOL_RESULT_NOT_ACTIVATION');
    else startedName = match[1];
  }

  // 5. Host catalog entry ties this call's returned name to a durable child id.
  const catalogEvents = root.events.filter(event => event.type === 'subagent/catalog');
  if (catalogEvents.length === 0) fail('MISSING_CATALOG');
  else if (catalogEvents.length > 1) fail('UNEXPECTED_CATALOG');
  const catalogEvent = catalogEvents[0] || null;
  const catalog = catalogEvent && isObject(catalogEvent.data) ? catalogEvent.data : null;
  if (catalog !== null) {
    if (startedName !== null && catalog.name !== startedName) fail('CATALOG_NAME_MISMATCH');
    if (description !== null && catalog.label !== description) fail('CATALOG_LABEL_MISMATCH');
    if (requestedName !== null && catalog.name !== requestedName) fail('CATALOG_NAME_MISMATCH');
    if (typeof catalog.name === 'string') summary.childName = safeName(catalog.name);
    if (catalog.childId !== childId) fail('CATALOG_CHILD_MISMATCH');
    if (catalog.mode !== 'continuable') fail('CATALOG_MODE_MISMATCH');
    if (typeof catalog.childCreatedAt === 'number' && typeof childHeader.createdAt === 'number'
      && catalog.childCreatedAt !== childHeader.createdAt) fail('CHILD_CREATED_AT_MISMATCH');
    if (catalogEvent.seq <= call.event.seq) fail('CATALOG_ORDER_INVALID');
    if (toolResult && catalogEvent.seq >= toolResult.seq) fail('CATALOG_ORDER_INVALID');
  }

  // 6. Worker preset evidence: real spawn backend and matching label.
  const descriptors = child.events.filter(event => event.type === 'subagent/descriptor');
  if (descriptors.length === 0) fail('MISSING_CHILD_DESCRIPTOR');
  else if (descriptors.length > 1) fail('DUPLICATE_CHILD_DESCRIPTOR');
  if (descriptors.length > 0) {
    const descriptor = isObject(descriptors[0].data) ? descriptors[0].data : {};
    if (descriptor.provider !== 'spawn') fail('CHILD_PROVIDER_MISMATCH');
    if (descriptor.mode !== 'continuable') fail('CHILD_DESCRIPTOR_MISMATCH');
    if (description !== null && descriptor.label !== description) fail('CHILD_LABEL_MISMATCH');
  }
  for (const event of child.events) {
    if (event.type === 'agent-preset/selected') {
      const selected = isObject(event.data) ? event.data.agentPreset : undefined;
      if (selected !== WORKER_PRESET) fail('WORKER_PRESET_MISMATCH');
    }
  }

  // 7. Worker must have received the parent's task (relay message), with phrase.
  const childInboxMatches = [];
  for (const event of child.events) {
    if (event.type !== 'agent/inbox/spliced' || !isObject(event.data) || !Array.isArray(event.data.inserted)) continue;
    for (const message of event.data.inserted) {
      if (!isObject(message) || !isObject(message.source)) continue;
      if (message.source.kind === 'agent-message' && message.source.senderSessionId === rootId
        && message.source.form === 'relay' && phraseValid && textOf(message.content).includes(phrase)) {
        childInboxMatches.push({ event, message });
      }
    }
  }
  if (childInboxMatches.length === 0) fail('MISSING_WORKER_INBOX');
  else if (childInboxMatches.length > 1) fail('DUPLICATE_WORKER_INBOX');
  if (childInboxMatches.length > 0) {
    summary.phraseMatched.workerTask = true;
    const initial = childInboxMatches[0];
    const taskMessage = initial.message;
    const durable = child.events.find(event => event.type === 'user/message' && isObject(event.data)
      && event.data.id === taskMessage.id && isObject(event.data.source)
      && event.data.source.kind === 'agent-message' && event.data.source.form === 'relay'
      && event.data.source.senderSessionId === rootId && textOf(event.data.content).includes(phrase));
    if (!durable) fail('WORKER_PROMPT_MISMATCH');
    else if (durable.seq <= initial.event.seq) fail('WORKER_PROMPT_ORDER_INVALID');
  }

  // 8. Worker must not use any tools (only the phrase reply is allowed).
  let workerToolUse = false;
  for (const event of child.events) {
    if (event.type === 'tool/call') {
      workerToolUse = true;
      const name = isObject(event.data) && typeof event.data.name === 'string' ? safeName(event.data.name) : 'invalid';
      summary.workerToolCalls[name] = (summary.workerToolCalls[name] || 0) + 1;
    } else if (event.type === 'tool/ptc-dispatch' || event.type === 'tool/ptc-dispatch-start') {
      workerToolUse = true;
      const name = isObject(event.data) && typeof event.data.name === 'string' ? safeName(event.data.name) : 'invalid';
      summary.workerToolCalls[name] = (summary.workerToolCalls[name] || 0) + 1;
    } else if (event.type === 'tool/result') {
      workerToolUse = true;
    }
  }
  if (workerToolUse) fail('WORKER_USED_TOOLS');

  // 9. Worker final assistant reply is exactly the phrase and its turn completed.
  const childAssistants = child.events.filter(event => event.type === 'assistant/message');
  const childFinal = childAssistants[childAssistants.length - 1] || null;
  let workerFinalText = '';
  if (!childFinal) fail('WORKER_REPLY_MISSING');
  else {
    workerFinalText = assistantText(childFinal).trim();
    if (workerFinalText.length === 0) fail('WORKER_REPLY_MISSING');
    else if (phraseValid) {
      summary.phraseMatched.workerReply = workerFinalText === phrase;
      if (!summary.phraseMatched.workerReply) fail('WORKER_REPLY_MISMATCH');
    }
  }
  const childTurnEnds = child.events.filter(event => event.type === 'turn/end');
  if (childTurnEnds.length === 0) fail('WORKER_NOT_COMPLETED');
  else {
    for (const turnEnd of childTurnEnds) {
      const reason = isObject(turnEnd.data) && isObject(turnEnd.data.reason) ? turnEnd.data.reason.kind : null;
      if (reason !== 'completed') fail('WORKER_NOT_COMPLETED');
    }
    const lastTurnEnd = childTurnEnds[childTurnEnds.length - 1];
    if (lastTurnEnd && childFinal && lastTurnEnd.seq <= childFinal.seq) fail('WORKER_NOT_COMPLETED');
    // childFinal === null is already reported as WORKER_REPLY_MISSING; never
    // dereference it here when a worker turn/end event is present.
  }

  // 10. Runtime-owned settlement notice in the root log, correlated to the child.
  const settledInboxEvents = [];
  for (const event of root.events) {
    if (event.type !== 'agent/inbox/spliced' || !isObject(event.data) || !Array.isArray(event.data.inserted)) continue;
    for (const message of event.data.inserted) {
      if (isObject(message) && isObject(message.source) && message.source.kind === 'subagent-settled') {
        settledInboxEvents.push({ event, message });
      }
    }
  }
  const settledUsers = root.events.filter(event => event.type === 'user/message'
    && isObject(event.data) && isObject(event.data.source) && event.data.source.kind === 'subagent-settled');
  for (const entry of settledInboxEvents) {
    if (entry.message.source.senderSessionId !== childId) fail('UNRELATED_SETTLEMENT');
  }
  for (const event of settledUsers) {
    if (event.data.source.senderSessionId !== childId) fail('UNRELATED_SETTLEMENT');
  }
  const childSettlements = settledUsers.filter(event => event.data.source.senderSessionId === childId);
  const childInboxSettled = settledInboxEvents.filter(entry => entry.message.source.senderSessionId === childId);
  summary.settlementInboxReceived = childInboxSettled.length > 0;
  summary.settlementConsumed = childSettlements.length > 0;
  summary.settlementState = summary.settlementConsumed
    ? (summary.settlementInboxReceived ? 'consumed' : 'consumed-without-inbox')
    : (summary.settlementInboxReceived ? 'inbox-received-not-consumed' : 'missing');
  if (childSettlements.length === 0) {
    // An inbox splice is only delivery to the parent's queue. Until the durable
    // user/message exists the parent has not consumed the completion notice.
    fail(summary.settlementInboxReceived ? 'SETTLEMENT_NOT_CONSUMED' : 'MISSING_SETTLEMENT');
  } else if (childSettlements.length > 1) fail('DUPLICATE_SETTLEMENT');
  let notice = childSettlements[0] || null;
  if (notice) {
    const source = notice.data.source;
    summary.settlementSource = source.kind;
    summary.stopReason = typeof source.stopReason === 'string' ? safeName(source.stopReason) : null;
    if (source.form !== 'notice') fail('SETTLEMENT_SOURCE_INVALID');
    if (source.stopReason !== 'completed') fail('SETTLEMENT_STOP_REASON_MISMATCH');
    if (toolResult && notice.seq <= toolResult.seq) fail('SETTLEMENT_ORDER_INVALID');
    const expectedChildName = catalog && typeof catalog.name === 'string' ? catalog.name : startedName;
    if (typeof source.summary !== 'string' || expectedChildName === null
      || !source.summary.startsWith(`Background subagent ${expectedChildName} finished`)) {
      fail('SETTLEMENT_SUMMARY_MISMATCH');
    }
    const blocks = textBlocks(notice.data.content);
    const markerIndex = blocks.indexOf('Its closing message:');
    if (markerIndex < 0) fail('SETTLEMENT_CLOSING_MISSING');
    else {
      const closing = blocks.slice(markerIndex + 1)
        .filter(block => !block.startsWith('Structured result:') && !block.startsWith('Subagent failure')
          && !block.startsWith('The user stopped') && block !== 'It left no closing message.')
        .join('').trim();
      if (closing !== workerFinalText || closing.length === 0) fail('SETTLEMENT_CLOSING_MISMATCH');
      if (phraseValid && closing.includes(phrase)) summary.phraseMatched.settlementNotice = true;
      else fail('PHRASE_NOT_IN_SETTLEMENT');
    }
    if (typeof notice.data.id !== 'string' || notice.data.id.length === 0) fail('SETTLEMENT_ID_MISSING');
    // The same runtime message must first have been injected into the parent inbox.
    const matchingInbox = settledInboxEvents.filter(entry => entry.message.source.senderSessionId === childId
      && entry.message.id === notice.data.id);
    if (matchingInbox.length === 0) fail('MISSING_SETTLEMENT_INBOX');
    else if (matchingInbox.length > 1) fail('DUPLICATE_SETTLEMENT_INBOX');
    else {
      const injected = matchingInbox[0];
      const injectedSource = injected.message.source;
      if (injected.event.seq >= notice.seq) fail('SETTLEMENT_ORDER_INVALID');
      if (!['next-step', 'next-turn'].includes(injected.event.data.target)) fail('SETTLEMENT_INBOX_MISMATCH');
      if (injectedSource.form !== 'notice' || injectedSource.stopReason !== 'completed') fail('SETTLEMENT_INBOX_MISMATCH');
      if (textOf(injected.message.content).trim() !== textOf(notice.data.content).trim()) fail('SETTLEMENT_INBOX_MISMATCH');
    }
  }

  // 11. Root final reply happens after the settlement notice and repeats the phrase.
  let finalReply = null;
  let finalText = '';
  if (notice) {
    for (let index = root.events.length - 1; index >= 0; index -= 1) {
      const event = root.events[index];
      if (event.seq <= notice.seq || event.type !== 'assistant/message') continue;
      const text = assistantText(event).trim();
      if (text.length > 0) {
        finalReply = event;
        finalText = text;
        break;
      }
    }
  }
  if (!finalReply) fail('FINAL_REPLY_MISSING');
  else if (phraseValid) {
    // finalText is already trimmed: the parent must echo only the phrase. A
    // sentence that merely mentions the phrase (for example "expected <phrase>")
    // is not a successful echo. Keep both existing properties and the error code.
    summary.phraseMatched.rootFinalReply = finalText === phrase;
    summary.rootFinalReplyExact = finalText === phrase;
    if (!summary.rootFinalReplyExact) fail('FINAL_REPLY_MISMATCH');
  }
  const rootTurnEnds = root.events.filter(event => event.type === 'turn/end');
  if (rootTurnEnds.length === 0) fail('ROOT_NOT_COMPLETED');
  else {
    for (const turnEnd of rootTurnEnds) {
      const reason = isObject(turnEnd.data) && isObject(turnEnd.data.reason) ? turnEnd.data.reason.kind : null;
      if (reason !== 'completed') fail('ROOT_NOT_COMPLETED');
    }
    const lastRootTurnEnd = rootTurnEnds[rootTurnEnds.length - 1];
    if (finalReply && lastRootTurnEnd.seq <= finalReply.seq) fail('ROOT_NOT_COMPLETED');
  }

  // 12. Descriptive wait path (no polling content is printed).
  if (rootCalls.some(item => item.name === 'wait_agent')) summary.wakePath = 'wait_agent';
  else if (notice) {
    const endedBeforeNotice = root.events.some(event => event.type === 'turn/end'
      && event.seq < notice.seq && (!toolResult || event.seq > toolResult.seq));
    summary.wakePath = endedBeforeNotice ? 'native-auto-wake' : 'in-turn-delivery';
  }

  return finalize(failures, summary);
}

function finalize(failures, summary) {
  const unique = [...new Set(failures)];
  return {
    ok: unique.length === 0,
    schema: SCHEMA,
    chain: { rootPreset: ROOT_PRESET, tool: DELEGATION_TOOL, workerPreset: WORKER_PRESET },
    summary,
    failures: unique,
  };
}

export const HELP = [
  'Usage: node tools/check-relay-e2e.mjs --root <session-dir-or-file> --child <session-dir-or-file> --phrase <random-phrase>',
  '   or: node tools/check-relay-e2e.mjs <root-record> <child-record> <random-phrase>',
  '',
  'Offline validation of a real relay-quality -> relay_quick -> relay-worker run.',
  'Accepts v4 DSH session JSONL files, .zstd compressed records, or session directories.',
  'Prints a sanitized JSON report (no prompts, replies, paths or phrase text). Exit 0 = pass.',
  '--help shows this message.',
  '',
  'Allowed root tools for this minimal smoke run: relay_quick (exactly once), wait_agent, list_agents, send_message.',
  'The worker must use no tools and reply with exactly the random phrase.',
].join('\n');

export function parseCliArgs(argv) {
  const parsed = { help: false, rootPath: undefined, childPath: undefined, phrase: undefined, error: null };
  const positionals = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      parsed.help = true;
      return parsed;
    }
    if (arg === '--json') continue;
    if (arg === '--root' || arg === '--session') {
      if (index + 1 >= argv.length) { parsed.error = 'MISSING_OPTION_VALUE'; return parsed; }
      parsed.rootPath = argv[++index];
    } else if (arg === '--child') {
      if (index + 1 >= argv.length) { parsed.error = 'MISSING_OPTION_VALUE'; return parsed; }
      parsed.childPath = argv[++index];
    } else if (arg === '--phrase') {
      if (index + 1 >= argv.length) { parsed.error = 'MISSING_OPTION_VALUE'; return parsed; }
      parsed.phrase = argv[++index];
    } else if (arg.startsWith('--')) {
      parsed.error = 'UNKNOWN_OPTION';
      return parsed;
    } else {
      positionals.push(arg);
    }
  }
  if (parsed.rootPath === undefined) parsed.rootPath = positionals.shift();
  if (parsed.childPath === undefined) parsed.childPath = positionals.shift();
  if (parsed.phrase === undefined) parsed.phrase = positionals.shift();
  if (positionals.length > 0) parsed.error = 'UNEXPECTED_ARGUMENT';
  return parsed;
}

export function main(argv = process.argv.slice(2), io = process) {
  const parsed = parseCliArgs(argv);
  if (parsed.help) {
    io.stdout.write(HELP + '\n');
    return 0;
  }
  if (parsed.error !== null || parsed.rootPath === undefined || parsed.childPath === undefined || parsed.phrase === undefined) {
    const report = {
      ok: false,
      schema: SCHEMA,
      failures: [parsed.error || 'USAGE'],
      summary: null,
    };
    io.stdout.write(JSON.stringify(report, null, 2) + '\n');
    return 1;
  }
  let report;
  try {
    report = verifyRelayE2E({ rootPath: parsed.rootPath, childPath: parsed.childPath, phrase: parsed.phrase });
  } catch {
    report = { ok: false, schema: SCHEMA, failures: ['INTERNAL_ERROR'], summary: null };
  }
  io.stdout.write(JSON.stringify(report, null, 2) + '\n');
  return report.ok ? 0 : 1;
}

const invoked = process.argv[1] ? path.resolve(process.argv[1]) : '';
const self = fileURLToPath(import.meta.url);
const isMain = invoked.length > 0 && (process.platform === 'win32'
  ? invoked.toLowerCase() === self.toLowerCase()
  : invoked === self);
if (isMain) {
  process.exitCode = main(process.argv.slice(2));
}
