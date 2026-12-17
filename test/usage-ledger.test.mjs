import test from 'node:test'
import assert from 'node:assert/strict'

import {
  attach,
  BudgetSettingsError,
  budgetRevisionOf,
  createInitialUsageLedgerState,
  createUsageLedger,
  createUsageLedgerDomainSpec,
  DEFAULT_BUDGET_SETTINGS,
  normalizeUsage,
  parseUsageLedgerState,
  TOKEN_BUDGET_ERROR_CODE,
  usageRootKeyOf,
  usageSampleOfEvent,
  usageSessionTagOf,
  USAGE_LEDGER_DOMAIN_SUFFIX,
  USAGE_LEDGER_LIMITS,
  UsageLedgerStore,
  validateBudgetSettings,
} from '../lib/usage-ledger.js'
import { Notice, profileDomainName } from '../lib/store.js'
import { apply, METHOD } from '../index.js'

const clone = value => JSON.parse(JSON.stringify(value))
const flush = () => new Promise(resolve => setTimeout(resolve, 0))

// ---------------------------------------------------------------------------
// Offline fakes with the DSH storage-domain single-global contract.
// ---------------------------------------------------------------------------
function makeStorage(options = {}) {
  const state = {
    opened: new Set(),
    openNames: [],
    writes: 0,
    files: new Map(),
    failOpen: options.failOpen ?? null,
    failSetAt: options.failSetAt ?? null,
  }
  return {
    state,
    async open(spec) {
      if (state.failOpen) {
        const error = new Error('injected open failure')
        error.code = state.failOpen
        throw error
      }
      if (!/^[a-z][a-z0-9_]*$/.test(spec.name) || spec.version !== 1 || spec.layout !== 'single'
        || !spec.global || typeof spec.global.schema?.parse !== 'function' || Object.keys(spec.tables ?? {}).length !== 0) {
        const error = new Error('unexpected domain spec')
        error.code = 'malformed-medium'
        throw error
      }
      if (state.opened.has(spec.name)) {
        const error = new Error('already open')
        error.code = 'already-open'
        throw error
      }
      let current
      if (state.files.has(spec.name)) {
        try {
          current = spec.global.schema.parse(state.files.get(spec.name))
        } catch {
          const error = new Error('invalid record')
          error.code = 'invalid-record'
          throw error
        }
      } else {
        current = spec.global.schema.parse(spec.global.initial)
      }
      state.opened.add(spec.name)
      state.openNames.push(spec.name)
      let closed = false
      return {
        name: spec.name,
        async close() {
          if (closed) return
          closed = true
          state.opened.delete(spec.name)
        },
        global: {
          get() {
            if (closed) throw new Error('domain closed')
            return current
          },
          async set(next) {
            if (closed) throw new Error('domain closed')
            state.writes += 1
            if (state.failSetAt !== null && state.writes === state.failSetAt) {
              const error = new Error('injected write failure')
              error.code = 'unknown-state'
              throw error
            }
            const parsed = spec.global.schema.parse(next)
            current = clone(parsed)
            state.files.set(spec.name, current)
          },
        },
      }
    },
  }
}

function makeCtx({ storage = null, subagents = undefined } = {}) {
  const state = { hooks: new Map(), agents: [], effects: [] }
  const ctx = {
    _state: state,
    profileContext: { name: 'usage-test', dir: '/virtual/usage-profile' },
    storageDomain: storage ?? undefined,
    get(key) { return this[key] },
    on(event, handler, options) {
      const list = state.hooks.get(event) ?? []
      const entry = { handler, options: options ?? {} }
      if (options && options.prepend) list.unshift(entry)
      else list.push(entry)
      state.hooks.set(event, list)
      return () => {
        const now = state.hooks.get(event) ?? []
        const next = now.filter(item => item !== entry)
        if (next.length) state.hooks.set(event, next)
        else state.hooks.delete(event)
      }
    },
    agents: {
      list: () => state.agents,
      get: id => state.agents.find(agent => agent.id === id),
    },
  }
  if (subagents) ctx.subagents = subagents
  return { ctx, state }
}

const runtime = {
  managedPresetFor(agent) {
    return agent && typeof agent.managedPreset === 'string' && agent.managedPreset ? agent.managedPreset : null
  },
}

function makeAgent(ctxOrState, { id, preset = 'relay-quality', managedPreset = preset, parentSession, sessionId = id } = {}) {
  const ctx = ctxOrState && ctxOrState._state ? ctxOrState : { _state: ctxOrState }
  const header = { agentPreset: preset }
  if (parentSession !== undefined) header.parentSession = parentSession
  const session = { id: sessionId, header }
  const agent = {
    id,
    ctx: { presetId: preset },
    preset,
    managedPreset,
    session,
    model: { current: () => undefined, select() {} },
  }
  ctx._state.agents.push(agent)
  return agent
}

function handlersOf(state, event) {
  return (state.hooks.get(event) ?? []).map(entry => entry.handler)
}

function emitSession(state, session, event) {
  for (const handler of [...handlersOf(state, 'session/event')]) handler(session, event)
}

const usageChunk = usage => ({ type: 'chunk', time: 1, chunk: { type: 'usage', usage } })

function usageEvent(seq, {
  type = 'assistant/message',
  usage,
  stream,
  includeDataUsage = usage !== undefined && type === 'assistant/message',
  time = 1790000000000 + seq,
  turn = 1,
  step = seq,
} = {}) {
  const data = { turn, step, time }
  if (type === 'assistant/message') {
    data.message = { role: 'assistant', content: [] }
    data.stream = stream ?? (usage !== undefined ? [usageChunk(usage)] : [])
    if (includeDataUsage) data.usage = usage
  } else {
    data.stream = stream ?? (usage !== undefined ? [usageChunk(usage)] : [])
  }
  return { type, seq, time, data }
}

async function preStepFor(state, agent) {
  const handlers = [...(state.hooks.get('agent/pre-step') ?? [])]
  let nextCalls = 0
  const payload = { agent, messages: [], turn: 1, step: 1, signal: new AbortController().signal, modelSelection: {} }
  const invoke = async index => {
    if (index >= handlers.length) {
      nextCalls += 1
      return { kind: 'enter', messages: [] }
    }
    return handlers[index].handler(payload, () => invoke(index + 1))
  }
  let error = null
  let result
  try {
    result = await invoke(0)
  } catch (caught) {
    error = caught
  }
  return { result, error, nextCalls }
}

async function makeLedger(t, { storage = makeStorage(), ctxOptions = {}, ledgerOptions = {} } = {}) {
  const { ctx, state } = makeCtx({ storage, ...ctxOptions })
  const clock = { now: 1790000000000 }
  const ledger = await createUsageLedger(ctx, { runtime, now: () => clock.now, ...ledgerOptions })
  t.after(async () => { try { await ledger.dispose() } catch {} })
  return { ledger, ctx, state, storage, clock }
}

function sumView(view, role) {
  const bucket = role ? view.usage.byRole[role] : view.usage
  return {
    input: bucket.inputTokens,
    output: bucket.outputTokens,
    cacheRead: bucket.cacheReadTokens,
    cacheWrite: bucket.cacheWriteTokens,
    total: bucket.totalTokens,
    requests: bucket.requests,
  }
}

// ---------------------------------------------------------------------------
// 1. Module surface, pure normalization, domain spec.
// ---------------------------------------------------------------------------
test('usage ledger exports, strict budget validation, disjoint usage normalization and domain spec', () => {
  assert.equal(typeof createUsageLedger, 'function')
  assert.equal(attach, createUsageLedger)
  assert.equal(USAGE_LEDGER_DOMAIN_SUFFIX, '_usage')
  assert.equal(TOKEN_BUDGET_ERROR_CODE, 'MODEL_RELAY_TOKEN_BUDGET')
  assert.deepEqual({ ...DEFAULT_BUDGET_SETTINGS }, { maxTokens: 0 })
  assert.deepEqual({ ...USAGE_LEDGER_LIMITS }, { maxRoots: 100, maxSessionsPerRoot: 32 })
  assert.equal(Object.isFrozen(USAGE_LEDGER_LIMITS), true)

  assert.deepEqual(validateBudgetSettings({ maxTokens: 0 }), { maxTokens: 0 })
  assert.deepEqual(validateBudgetSettings({ maxTokens: 12345 }), { maxTokens: 12345 })
  for (const bad of [
    null, undefined, [], {}, { maxTokens: -1 }, { maxTokens: 1.5 }, { maxTokens: '10' },
    { maxTokens: true }, { maxTokens: Number.NaN }, { maxTokens: Infinity },
    { maxTokens: Number.MAX_SAFE_INTEGER + 1 }, { maxTokens: 0, extra: true },
  ]) {
    assert.throws(() => validateBudgetSettings(bad), error => error instanceof BudgetSettingsError && error.code === 'INVALID_BUDGET_SETTINGS')
  }
  assert.throws(() => validateBudgetSettings({ maxTokens: -1 }), error => !String(error.message).includes('-1'), 'errors never echo values')

  // TokenUsage buckets are disjoint: input is uncached, cache read/write separate, reasoning is an output subset.
  const full = normalizeUsage({
    inputTokens: 10, outputTokens: 4, cacheReadTokens: 3, cacheWriteTokens: 2, reasoningTokens: 1, totalTokens: 19,
  })
  assert.equal(full.ok, true)
  assert.deepEqual(full.usage, {
    inputTokens: 10, outputTokens: 4, cacheReadTokens: 3, cacheWriteTokens: 2, unattributedTokens: 0, totalTokens: 19,
    missingCacheRead: false, missingCacheWrite: false,
  })
  assert.equal(full.usage.totalTokens, 10 + 4 + 3 + 2, 'total is input+output+cacheRead+cacheWrite; reasoning is not added again')

  // totalTokens is authoritative: omitted cache fields that match the reported total are complete (no missing flags).
  const completeWithoutCache = normalizeUsage({ inputTokens: 5, outputTokens: 2, totalTokens: 7 })
  assert.equal(completeWithoutCache.ok, true)
  assert.deepEqual(completeWithoutCache.usage, {
    inputTokens: 5, outputTokens: 2, cacheReadTokens: 0, cacheWriteTokens: 0, unattributedTokens: 0, totalTokens: 7,
    missingCacheRead: false, missingCacheWrite: false,
  })
  // No totalTokens: omitted cache buckets are flagged missing and total is a known lower bound.
  const noTotalNoCache = normalizeUsage({ inputTokens: 5, outputTokens: 2 })
  assert.equal(noTotalNoCache.ok, true)
  assert.deepEqual(noTotalNoCache.usage, {
    inputTokens: 5, outputTokens: 2, cacheReadTokens: 0, cacheWriteTokens: 0, unattributedTokens: 0, totalTokens: 7,
    missingCacheRead: true, missingCacheWrite: true,
  })
  const onlyRead = normalizeUsage({ inputTokens: 5, outputTokens: 2, cacheReadTokens: 3 })
  assert.equal(onlyRead.ok, true)
  assert.equal(onlyRead.usage.cacheReadTokens, 3)
  assert.equal(onlyRead.usage.missingCacheRead, false)
  assert.equal(onlyRead.usage.missingCacheWrite, true)
  assert.equal(onlyRead.usage.totalTokens, 10)
  assert.equal(onlyRead.usage.unattributedTokens, 0)
  // Reported total above the itemized buckets: authoritative total, difference explicitly unattributed, never undercounted.
  const hiddenCache = normalizeUsage({ inputTokens: 5, outputTokens: 2, cacheReadTokens: 1, totalTokens: 12 })
  assert.equal(hiddenCache.ok, true)
  assert.deepEqual(hiddenCache.usage, {
    inputTokens: 5, outputTokens: 2, cacheReadTokens: 1, cacheWriteTokens: 0, unattributedTokens: 4, totalTokens: 12,
    missingCacheRead: false, missingCacheWrite: false,
  })
  const bothCachesButBiggerTotal = normalizeUsage({ inputTokens: 1, outputTokens: 1, cacheReadTokens: 1, cacheWriteTokens: 1, totalTokens: 5 })
  assert.equal(bothCachesButBiggerTotal.ok, true)
  assert.equal(bothCachesButBiggerTotal.usage.unattributedTokens, 1)
  assert.equal(bothCachesButBiggerTotal.usage.totalTokens, 5)

  for (const bad of [
    null, [], {}, { inputTokens: 1 }, { inputTokens: 1, outputTokens: 1.5 },
    { inputTokens: -1, outputTokens: 1 }, { inputTokens: 1, outputTokens: 1, cacheReadTokens: -1 },
    { inputTokens: 1, outputTokens: 1, cacheWriteTokens: '2' },
    { inputTokens: 1, outputTokens: 1, reasoningTokens: 2 },
    { inputTokens: 1, outputTokens: 1, cacheReadTokens: 1, cacheWriteTokens: 1, totalTokens: 3 },
    { inputTokens: 1, outputTokens: 1, totalTokens: 1.5 },
    { inputTokens: 1, outputTokens: 1, totalTokens: 0 },
  ]) {
    assert.equal(normalizeUsage(bad).ok, false, 'invalid usage must be rejected: ' + JSON.stringify(bad))
  }

  // Sample extraction: assistant/message prefers data.usage; otherwise both event types fall back to the last stream usage chunk.
  const u1 = { inputTokens: 1, outputTokens: 2 }
  const u2 = { inputTokens: 9, outputTokens: 9 }
  const message = usageEvent(7, { usage: u1, stream: [usageChunk(u2)] })
  assert.equal(usageSampleOfEvent(message).usage, u1, 'data.usage wins over stream chunk; the same sample is never double counted')
  const fallback = { type: 'assistant/message', seq: 8, data: { turn: 1, step: 1, stream: [{ type: 'chunk', time: 1, chunk: { type: 'text-delta', index: 0, text: 'x' } }, usageChunk(u2)] } }
  assert.equal(usageSampleOfEvent(fallback).usage, u2)
  const attempt = { type: 'assistant/attempt', seq: 9, data: { turn: 1, step: 1, stream: [usageChunk(u1)] } }
  assert.deepEqual(usageSampleOfEvent(attempt), { kind: 'sample', usage: u1 })
  assert.deepEqual(usageSampleOfEvent({ type: 'assistant/message', seq: 10, data: { stream: [] } }), { kind: 'none' })
  assert.deepEqual(usageSampleOfEvent({ type: 'assistant/attempt', seq: 11, data: { stream: [] } }), { kind: 'none' })
  assert.deepEqual(usageSampleOfEvent({ type: 'user/message', seq: 12, data: {} }), { kind: 'ignore' })
  assert.deepEqual(usageSampleOfEvent(null), { kind: 'ignore' })

  // Separate storage domain: version 1, single global, no tables, strict parse.
  const domainName = profileDomainName({ get: key => key === 'profileContext' ? { dir: '/virtual/usage-profile' } : undefined }) + '_usage'
  assert.match(domainName, /^[a-z][a-z0-9_]*$/)
  const spec = createUsageLedgerDomainSpec(domainName)
  assert.equal(spec.name, domainName)
  assert.equal(spec.version, 1)
  assert.equal(spec.layout, 'single')
  assert.deepEqual(spec.tables, {})
  assert.deepEqual(parseUsageLedgerState(spec.global.initial), createInitialUsageLedgerState())
  assert.equal(spec.global.initial.settings.maxTokens, 0)
  assert.throws(() => parseUsageLedgerState({ format: 2, settings: { maxTokens: 0 }, roots: {} }))
  assert.throws(() => parseUsageLedgerState({ format: 1, settings: { maxTokens: -1 }, roots: {} }))
  assert.throws(() => parseUsageLedgerState({ format: 1, settings: { maxTokens: 0, extra: 1 }, roots: {} }))
  assert.throws(() => parseUsageLedgerState({ format: 1, settings: { maxTokens: 0 }, roots: { rawSessionId: {} } }))
  assert.equal(budgetRevisionOf({ maxTokens: 0 }), budgetRevisionOf({ maxTokens: 0 }))
  assert.notEqual(budgetRevisionOf({ maxTokens: 0 }), budgetRevisionOf({ maxTokens: 1 }))
  assert.equal(budgetRevisionOf({ maxTokens: 5 }), budgetRevisionOf({ maxTokens: 5, ignored: true }), 'revision depends on budget settings only')
  assert.equal(usageRootKeyOf('root-1').length, 32)
  assert.equal(usageSessionTagOf('root-1').length, 24)
  assert.notEqual(usageRootKeyOf('root-1'), usageRootKeyOf('root-2'))
})

// ---------------------------------------------------------------------------
// 2. Root aggregation across main + worker/critic, roles, dedupe, missing data, no id leaks.
// ---------------------------------------------------------------------------
test('aggregates a managed root across main, worker and critic attempts, dedupes redelivery, and flags missing or invalid usage', async t => {
  const { ledger, state, storage } = await makeLedger(t)
  const root = makeAgent(state, { id: 'root-1', preset: 'relay-quality' })
  const worker = makeAgent(state, { id: 'worker-1', preset: 'relay-worker', parentSession: 'root-1' })
  const nested = makeAgent(state, { id: 'worker-nested', preset: 'relay-worker', parentSession: 'worker-1' })
  const critic = makeAgent(state, { id: 'critic-1', preset: 'relay-critic', parentSession: 'root-1' })
  const otherRoot = makeAgent(state, { id: 'root-2', preset: 'relay-fast' })

  // data.usage plus an identical stream usage chunk must count once.
  const mainEvent1 = usageEvent(1, { usage: { inputTokens: 10, outputTokens: 4, cacheReadTokens: 3, cacheWriteTokens: 2, totalTokens: 19 } })
  emitSession(state, root.session, mainEvent1)
  // Redelivering the same durable event (same session + seq) must be ignored.
  emitSession(state, root.session, mainEvent1)
  assert.equal(ledger.recordSessionEvent(root.session, mainEvent1).duplicate, true)

  // Worker reports only input/output: missing cache buckets are explicit, not guessed.
  emitSession(state, worker.session, usageEvent(1, { usage: { inputTokens: 5, outputTokens: 2 } }))
  // A nested relay-worker still belongs to the same root and role.
  emitSession(state, nested.session, usageEvent(1, { usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 2 } }))
  // Critic reports usage only through a failed assistant/attempt's embedded stream.
  emitSession(state, critic.session, usageEvent(1, {
    type: 'assistant/attempt',
    usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 2 },
  }))
  // Main fallback: assistant/message without data.usage uses the last stream usage chunk.
  emitSession(state, root.session, usageEvent(2, {
    usage: { inputTokens: 2, outputTokens: 3, cacheReadTokens: 1, cacheWriteTokens: 1, totalTokens: 7 },
    includeDataUsage: false,
  }))
  // Missing usage entirely: flagged; total unchanged.
  emitSession(state, root.session, usageEvent(3, { type: 'assistant/message' }))
  emitSession(state, root.session, usageEvent(3, { type: 'assistant/message' }), 'duplicate missing event')
  // Malformed usage: flagged invalid; total unchanged.
  emitSession(state, root.session, usageEvent(4, { usage: { inputTokens: -5, outputTokens: 2 } }))

  let view = ledger.view('root-1')
  assert.equal(view.scope, 'managed')
  assert.equal(view.managed, true)
  assert.equal(view.role, 'main')
  assert.equal(view.cost, null)
  assert.equal(typeof view.costNote, 'string')
  assert.deepEqual(view.retention, { maxRoots: 100, maxSessionsPerRoot: 32 })
  assert.deepEqual(sumView(view), { input: 19, output: 11, cacheRead: 4, cacheWrite: 3, total: 37, requests: 5 })
  assert.deepEqual(sumView(view, 'main'), { input: 12, output: 7, cacheRead: 4, cacheWrite: 3, total: 26, requests: 2 })
  assert.deepEqual(sumView(view, 'worker'), { input: 6, output: 3, cacheRead: 0, cacheWrite: 0, total: 9, requests: 2 })
  assert.deepEqual(sumView(view, 'critic'), { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, total: 2, requests: 1 })
  assert.equal(view.usage.byRole.main.totalTokens + view.usage.byRole.worker.totalTokens + view.usage.byRole.critic.totalTokens, view.usage.totalTokens)
  assert.equal(view.usage.unattributedTokens, 0)
  assert.deepEqual(view.usage.missing, { usage: 1, cacheRead: 1, cacheWrite: 1, invalid: 1 })
  assert.equal(view.usage.incomplete, true)
  assert.equal(view.usage.trimmed, false)
  assert.equal(view.usage.requests, 5)
  assert.equal(typeof view.usage.firstAt, 'string')
  assert.equal(typeof view.usage.lastAt, 'string')
  assert.equal(view.settings.maxTokens, 0)
  assert.equal(view.revision, budgetRevisionOf({ maxTokens: 0 }))
  assert.equal(view.canSave, true)
  assert.equal(view.budget.enabled, false)
  assert.equal(view.budget.used, 37)
  assert.equal(view.budget.remaining, null)
  assert.equal(view.budget.exhausted, false)
  assert.equal(view.budget.blocking, false)

  // A child session diagnoses the same root ledger and reports its own role.
  const workerView = ledger.view('worker-1')
  assert.equal(workerView.scope, 'managed')
  assert.equal(workerView.role, 'worker')
  assert.equal(workerView.usage.totalTokens, 37)
  assert.equal(ledger.view('worker-nested').role, 'worker')
  const criticView = ledger.view('critic-1')
  assert.equal(criticView.role, 'critic')
  assert.equal(criticView.usage.totalTokens, 37)

  // Another managed root is separate and is opened only by its own session.
  emitSession(state, otherRoot.session, usageEvent(1, { usage: { inputTokens: 9, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 10 } }))
  assert.deepEqual(sumView(ledger.view('root-2')), { input: 9, output: 1, cacheRead: 0, cacheWrite: 0, total: 10, requests: 1 })
  assert.equal(ledger.view('root-1').usage.totalTokens, 37, 'root-1 never includes root-2 usage')
  assert.equal(ledger.view('root-2').usage.totalTokens, 10, 'root-2 never includes root-1 usage')
  assert.equal(ledger.view('root-2').usage.missing.cacheRead, 0, 'cache zeros are reported, not missing')

  // No current session / unmanaged / unknown session returns zeros and never another root's numbers.
  for (const sessionInput of [undefined, '', 'unknown-session-id']) {
    const empty = ledger.view(sessionInput)
    assert.equal(empty.scope, sessionInput ? 'unmanaged' : 'none')
    assert.equal(empty.usage.totalTokens, 0)
    assert.equal(empty.usage.requests, 0)
    assert.equal(empty.usage.byRole.main.totalTokens, 0)
  }

  // Diagnostics and durable record contain hashed labels and numeric buckets only, never raw session ids.
  const viewJson = JSON.stringify(ledger.view('root-1'))
  for (const raw of ['root-1', 'root-2', 'worker-1', 'critic-1', 'rootKey', 'sessionTag']) {
    assert.equal(viewJson.includes(raw), false, 'view must not leak ' + raw)
  }
  await flush()
  await flush()
  const rawStore = JSON.stringify([...storage.state.files.values()])
  assert.ok(rawStore.includes('"format":1'))
  for (const raw of ['root-1', 'root-2', 'worker-1', 'worker-nested', 'critic-1', 'relay-quality', 'assistant/message']) {
    assert.equal(rawStore.includes(raw), false, 'persisted ledger must not contain ' + raw)
  }
})

// ---------------------------------------------------------------------------
// 3. Non-managed sessions and orphan/unmanaged children are never recorded.
// ---------------------------------------------------------------------------
test('non-managed roots and orphan or foreign-parent workers are ignored and never exposed another root', async t => {
  const { ledger, state } = await makeLedger(t)
  const managed = makeAgent(state, { id: 'managed-root', preset: 'relay-quality' })
  emitSession(state, managed.session, usageEvent(1, { usage: { inputTokens: 40, outputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 50 } }))

  const standard = makeAgent(state, { id: 'standard-root', preset: 'standard', managedPreset: null })
  emitSession(state, standard.session, usageEvent(1, { usage: { inputTokens: 100, outputTokens: 100 } }))
  const orphan = makeAgent(state, { id: 'orphan-worker', preset: 'relay-worker', parentSession: 'missing-parent' })
  emitSession(state, orphan.session, usageEvent(1, { usage: { inputTokens: 20, outputTokens: 5 } }))
  const foreignParent = makeAgent(state, { id: 'foreign-parent', preset: 'standard', managedPreset: null })
  const foreignChild = makeAgent(state, { id: 'foreign-child', preset: 'relay-worker', parentSession: 'foreign-parent' })
  emitSession(state, foreignChild.session, usageEvent(1, { usage: { inputTokens: 7, outputTokens: 3 } }))
  // A preset that looks relay-* but is not registered by this runtime is not managed.
  const foreignRoot = makeAgent(state, { id: 'foreign-relay', preset: 'relay-quality', managedPreset: null })
  emitSession(state, foreignRoot.session, usageEvent(1, { usage: { inputTokens: 8, outputTokens: 2 } }))
  // Unrelated event types are ignored.
  emitSession(state, managed.session, { type: 'user/message', seq: 99, time: 1790000000099, data: { content: [] } })

  assert.equal(ledger.view('managed-root').usage.totalTokens, 50, 'managed root records only its own reported usage')
  for (const [id, role] of [['standard-root', null], ['orphan-worker', null], ['foreign-child', null], ['foreign-relay', null]]) {
    const view = ledger.view(id)
    assert.equal(view.scope, 'unmanaged', id + ' must be unmanaged')
    assert.equal(view.managed, false)
    assert.equal(view.role, role)
    assert.equal(view.usage.totalTokens, 0, id + ' must not expose managed root usage')
    assert.equal(view.usage.requests, 0)
  }
  assert.equal(ledger.stats().roots, 1)

  // No managed root at all => nothing recorded, still observable.
  const fresh = await makeLedger(t)
  const onlyStandard = makeAgent(fresh.state, { id: 'plain', preset: 'standard', managedPreset: null })
  emitSession(fresh.state, onlyStandard.session, usageEvent(1, { usage: { inputTokens: 1, outputTokens: 1 } }))
  assert.equal(fresh.ledger.stats().roots, 0)
  assert.equal(fresh.ledger.view('plain').usage.totalTokens, 0)
})

// ---------------------------------------------------------------------------
// 4. Budget persistence, revision conflicts, per-root enforcement and gating.
// ---------------------------------------------------------------------------
test('budget is off by default, saves with revision CAS, enforces per managed root and blocks main/worker/critic steps', async t => {
  const { ledger, state, storage } = await makeLedger(t)
  const root = makeAgent(state, { id: 'root-a', preset: 'relay-quality' })
  const worker = makeAgent(state, { id: 'worker-a', preset: 'relay-worker', parentSession: 'root-a' })
  const critic = makeAgent(state, { id: 'critic-a', preset: 'relay-critic', parentSession: 'root-a' })
  const rootB = makeAgent(state, { id: 'root-b', preset: 'relay-fast' })
  const standard = makeAgent(state, { id: 'std-a', preset: 'standard', managedPreset: null })

  // Default maxTokens=0: observe only, never block.
  let view = ledger.view('root-a')
  assert.equal(view.budget.enabled, false)
  assert.equal(view.budget.remaining, null)
  let step = await preStepFor(state, root)
  assert.equal(step.error, null)
  assert.equal(step.nextCalls, 1)

  emitSession(state, root.session, usageEvent(1, { usage: { inputTokens: 60, outputTokens: 20, cacheReadTokens: 10, cacheWriteTokens: 10, totalTokens: 100 } }))
  await flush()
  await flush()
  view = ledger.view('root-a')
  assert.equal(view.usage.totalTokens, 100)
  assert.equal(view.budget.used, 100)
  assert.equal(view.budget.exhausted, false)
  assert.equal((await preStepFor(state, root)).nextCalls, 1, 'observation-only budget never blocks')
  assert.equal((await preStepFor(state, worker)).nextCalls, 1)

  // Wrong revision is rejected without writing.
  const baseRevision = view.revision
  const writesBefore = storage.state.writes
  await assert.rejects(() => ledger.save({ maxTokens: 100 }, 'stale-revision', 'root-a'), error => error instanceof Notice)
  await assert.rejects(() => ledger.save({ maxTokens: 100 }, '', 'root-a'), error => error instanceof Notice)
  assert.equal(storage.state.writes, writesBefore)
  assert.equal(ledger.view('root-a').settings.maxTokens, 0)

  // Invalid settings are rejected before any write.
  for (const bad of [{ maxTokens: -1 }, { maxTokens: 1.5 }, { maxTokens: '100' }, { maxTokens: 0, extra: true }, null]) {
    await assert.rejects(() => ledger.save(bad, baseRevision, 'root-a'))
  }
  await flush()
  const writesAfterInvalid = storage.state.writes
  assert.equal(storage.state.writes, writesBefore, 'invalid saves write nothing')

  // Save a generous limit: persisted, live snapshot returned for the selected session.
  let saved = await ledger.save({ maxTokens: 150 }, baseRevision, 'root-a')
  assert.equal(saved.settings.maxTokens, 150)
  assert.equal(saved.revision, budgetRevisionOf({ maxTokens: 150 }))
  assert.notEqual(saved.revision, baseRevision)
  assert.equal(saved.budget.enabled, true)
  assert.equal(saved.budget.used, 100)
  assert.equal(saved.budget.remaining, 50)
  assert.equal(saved.budget.exhausted, false)
  assert.equal(saved.budget.blocking, false)
  assert.equal(saved.scope, 'managed')
  const persisted = JSON.parse(JSON.stringify(storage.state.files.get([...storage.state.files.keys()][0])))
  assert.equal(Object.values(persisted.roots)[0].totals.inputTokens, 60)
  assert.equal(persisted.settings.maxTokens, 150)
  assert.equal((await preStepFor(state, root)).nextCalls, 1)
  assert.equal((await preStepFor(state, worker)).nextCalls, 1)

  // Lower the limit to exactly the reported total: all managed members of the root are blocked.
  saved = await ledger.save({ maxTokens: 100 }, saved.revision, 'worker-a')
  assert.equal(saved.budget.used, 100)
  assert.equal(saved.budget.remaining, 0)
  assert.equal(saved.budget.exhausted, true)
  assert.equal(saved.budget.blocking, true)
  assert.equal(saved.role, 'worker')
  for (const member of [root, worker, critic]) {
    const blocked = await preStepFor(state, member)
    assert.equal(blocked.nextCalls, 0, 'no next() / no model request when the root budget is exhausted')
    assert.ok(blocked.error instanceof Error)
    assert.equal(blocked.error.code, TOKEN_BUDGET_ERROR_CODE)
    assert.ok(blocked.error.message.includes('100'))
  }
  // Non-managed sessions are never blocked even while a managed root is exhausted.
  assert.equal((await preStepFor(state, standard)).nextCalls, 1)
  assert.equal((await preStepFor(state, standard)).error, null)

  // Per-root: another managed root starts at zero and is allowed under the same global limit.
  assert.equal((await preStepFor(state, rootB)).nextCalls, 1)
  emitSession(state, rootB.session, usageEvent(1, { usage: { inputTokens: 4, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 5 } }))
  assert.equal(ledger.view('root-b').budget.used, 5)
  assert.equal(ledger.view('root-b').budget.remaining, 95)
  assert.equal((await preStepFor(state, rootB)).nextCalls, 1)
  assert.equal(ledger.view('root-a').budget.exhausted, true)

  // Stale revision after a successful save conflicts and writes nothing.
  const revision100 = saved.revision
  const writesAt100 = storage.state.writes
  saved = await ledger.save({ maxTokens: 200 }, revision100, 'root-a')
  await assert.rejects(() => ledger.save({ maxTokens: 50 }, revision100, 'root-a'), error => error instanceof Notice)
  await assert.rejects(() => ledger.save({ maxTokens: 50 }, budgetRevisionOf({ maxTokens: 0 }), 'root-a'), error => error instanceof Notice)
  assert.equal(storage.state.writes, writesAt100 + 1, 'only the successful save wrote')
  assert.equal(ledger.view('root-a').settings.maxTokens, 200)
  assert.equal((await preStepFor(state, root)).nextCalls, 1, 'raising the limit immediately unblocks')
  assert.equal((await preStepFor(state, worker)).nextCalls, 1)

  // 0 disables enforcement again and preserves usage observation.
  saved = await ledger.save({ maxTokens: 0 }, saved.revision, 'root-a')
  assert.equal(saved.settings.maxTokens, 0)
  assert.equal(saved.budget.enabled, false)
  assert.equal(saved.budget.exhausted, false)
  assert.equal(saved.budget.blocking, false)
  assert.equal(saved.budget.remaining, null)
  assert.equal(saved.usage.totalTokens, 100)
  assert.equal((await preStepFor(state, root)).nextCalls, 1)
})

// ---------------------------------------------------------------------------
// 5. Reload / disposal restores usage and budget; dedupe survives reopening; out-of-order older events ignored.
// ---------------------------------------------------------------------------
test('usage and budget survive dispose and reload without resetting, and duplicate or older seq events stay ignored', async t => {
  const storage = makeStorage()
  const { ctx, state } = makeCtx({ storage })
  const runtimeStub = runtime
  let ledger = await createUsageLedger(ctx, { runtime: runtimeStub, now: () => 1790000000000 })
  const root1 = makeAgent(ctx, { id: 'reload-root', preset: 'relay-quality' })
  const worker1 = makeAgent(ctx, { id: 'reload-worker', preset: 'relay-worker', parentSession: 'reload-root' })
  emitSession(state, root1.session, usageEvent(1, { usage: { inputTokens: 50, outputTokens: 30, cacheReadTokens: 10, cacheWriteTokens: 10, totalTokens: 100 } }))
  emitSession(state, worker1.session, usageEvent(1, { usage: { inputTokens: 5, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 10 } }))
  let before = ledger.view('reload-root')
  assert.equal(before.usage.totalTokens, 110)
  const saved = await ledger.save({ maxTokens: 120 }, before.revision, 'reload-root')
  assert.equal(saved.settings.maxTokens, 120)
  const savedRevision = saved.revision
  assert.equal(storage.state.opened.size, 1)
  assert.equal(storage.state.openNames[0], profileDomainName({ get: key => key === 'profileContext' ? { dir: '/virtual/usage-profile' } : undefined }) + '_usage')
  await ledger.dispose()
  assert.equal(storage.state.opened.size, 0, 'ledger closes its own storage domain')
  assert.equal((state.hooks.get('session/event') ?? []).length, 0, 'dispose removes session/event listeners')
  assert.equal((state.hooks.get('agent/pre-step') ?? []).length, 0, 'dispose removes agent/pre-step listeners')

  // Reopen with the same storage (plugin reload): totals, settings, revision and gating remain.
  const second = makeCtx({ storage })
  ledger = await createUsageLedger(second.ctx, { runtime: runtimeStub, now: () => 1790000001000 })
  t.after(async () => { try { await ledger.dispose() } catch {} })
  const root2 = makeAgent(second.ctx, { id: 'reload-root', preset: 'relay-quality' })
  const worker2 = makeAgent(second.ctx, { id: 'reload-worker', preset: 'relay-worker', parentSession: 'reload-root' })
  let reloaded = ledger.view('reload-root')
  assert.equal(reloaded.scope, 'managed')
  assert.equal(reloaded.usage.totalTokens, 110)
  assert.equal(reloaded.usage.byRole.worker.totalTokens, 10)
  assert.equal(reloaded.settings.maxTokens, 120)
  assert.equal(reloaded.revision, savedRevision)
  assert.equal(reloaded.budget.used, 110)
  assert.equal(reloaded.budget.remaining, 10)
  assert.equal(reloaded.budget.exhausted, false)
  assert.equal((await preStepFor(second.state, root2)).nextCalls, 1)

  // Redelivering persisted events after reload is ignored via stored per-session lastSeq.
  emitSession(second.state, root2.session, usageEvent(1, { usage: { inputTokens: 999, outputTokens: 999 } }))
  emitSession(second.state, worker2.session, usageEvent(1, { usage: { inputTokens: 999, outputTokens: 999 } }))
  reloaded = ledger.view('reload-root')
  assert.equal(reloaded.usage.totalTokens, 110, 'replayed persisted events are not double counted')
  assert.equal(reloaded.usage.requests, 2)

  // New usage pushes the root over the persisted limit; worker and main are blocked.
  emitSession(second.state, root2.session, usageEvent(2, { usage: { inputTokens: 8, outputTokens: 4, cacheReadTokens: 2, cacheWriteTokens: 1, totalTokens: 15 } }))
  reloaded = ledger.view('reload-root')
  assert.equal(reloaded.usage.totalTokens, 125)
  assert.equal(reloaded.budget.exhausted, true)
  assert.equal(reloaded.budget.remaining, 0)
  for (const member of [root2, worker2]) {
    const blocked = await preStepFor(second.state, member)
    assert.equal(blocked.nextCalls, 0)
    assert.equal(blocked.error?.code, TOKEN_BUDGET_ERROR_CODE)
  }
  // An older out-of-order seq for a known session is ignored.
  emitSession(second.state, root2.session, usageEvent(1, { usage: { inputTokens: 1, outputTokens: 1 } }))
  assert.equal(ledger.view('reload-root').usage.totalTokens, 125)
  await ledger.dispose()

  // Third open: the exhausted state and budget are still there without any new usage event.
  const third = makeCtx({ storage })
  ledger = await createUsageLedger(third.ctx, { runtime: runtimeStub, now: () => 1790000002000 })
  t.after(async () => { try { await ledger.dispose() } catch {} })
  const root3 = makeAgent(third.ctx, { id: 'reload-root', preset: 'relay-quality' })
  const persistedView = ledger.view('reload-root')
  assert.equal(persistedView.usage.totalTokens, 125)
  assert.equal(persistedView.settings.maxTokens, 120)
  assert.equal(persistedView.budget.exhausted, true)
  const stillBlocked = await preStepFor(third.state, root3)
  assert.equal(stillBlocked.nextCalls, 0)
  assert.equal(stillBlocked.error?.code, TOKEN_BUDGET_ERROR_CODE)
  // A new session on the same root starts from persisted lastSeq, not from zero.
  const child3 = makeAgent(third.ctx, { id: 'reload-worker', preset: 'relay-worker', parentSession: 'reload-root' })
  emitSession(third.state, child3.session, usageEvent(1, { usage: { inputTokens: 10, outputTokens: 1 } }))
  assert.equal(ledger.view('reload-root').usage.totalTokens, 125)
})

// ---------------------------------------------------------------------------
// 6. Missing storage, open failure, event write failure and save write failure.
// ---------------------------------------------------------------------------
test('missing storage, open failures and write failures degrade to bounded in-memory observation without throwing into callers', async t => {
  // (a) No storageDomain service.
  {
    const { ctx, state } = makeCtx({ storage: null })
    const ledger = await createUsageLedger(ctx, { runtime, now: () => 1790000000000 })
    t.after(async () => { try { await ledger.dispose() } catch {} })
    const root = makeAgent(ctx, { id: 'nostore-root', preset: 'relay-quality' })
    const initial = ledger.view('nostore-root')
    assert.equal(initial.canSave, false)
    assert.equal(initial.storageAvailable, false)
    assert.ok(initial.issue.includes('storageDomain'))
    assert.equal((await preStepFor(state, root)).nextCalls, 1)
    emitSession(state, root.session, usageEvent(1, { usage: { inputTokens: 7, outputTokens: 3, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 10 } }))
    const observed = ledger.view('nostore-root')
    assert.equal(observed.usage.totalTokens, 10, 'in-memory observation still works without storage')
    assert.equal(observed.canSave, false)
    await assert.rejects(() => ledger.save({ maxTokens: 5 }, observed.revision, 'nostore-root'), error => error instanceof Notice)
    assert.equal(ledger.view('nostore-root').settings.maxTokens, 0)
    assert.equal(ledger.stats().maxTokens, 0)
  }

  // (b) Storage domain open rejects (e.g. incompatible stored version).
  {
    const storage = makeStorage({ failOpen: 'version-mismatch' })
    const { ledger, state } = await makeLedger(t, { storage })
    const root = makeAgent(state, { id: 'openfail-root', preset: 'relay-quality' })
    const view = ledger.view('openfail-root')
    assert.equal(view.canSave, false)
    assert.ok(view.issue.includes('version-mismatch'))
    emitSession(state, root.session, usageEvent(1, { usage: { inputTokens: 3, outputTokens: 2, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 5 } }))
    assert.equal(ledger.view('openfail-root').usage.totalTokens, 5)
    await assert.rejects(() => ledger.save({ maxTokens: 1 }, view.revision, 'openfail-root'), error => error instanceof Notice)
    assert.equal(storage.state.writes, 0)
  }

  // (c) Event write failure after a budget was persisted: memory keeps observing and gating.
  {
    const storage = makeStorage()
    const { ctx, state } = makeCtx({ storage })
    const ledger = await createUsageLedger(ctx, { runtime, now: () => 1790000000000 })
    t.after(async () => { try { await ledger.dispose() } catch {} })
    const root = makeAgent(ctx, { id: 'writefail-root', preset: 'relay-quality' })
    let view = ledger.view('writefail-root')
    const saved = await ledger.save({ maxTokens: 10 }, view.revision, 'writefail-root')
    assert.equal(saved.settings.maxTokens, 10)
    // Next write (the queued usage event) fails.
    storage.state.failSetAt = storage.state.writes + 1
    emitSession(state, root.session, usageEvent(1, { usage: { inputTokens: 6, outputTokens: 4, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 10 } }))
    await flush()
    await flush()
    view = ledger.view('writefail-root')
    assert.equal(view.usage.totalTokens, 10, 'usage remains in memory after the durable write fails')
    assert.equal(view.canSave, false)
    assert.ok(view.issue.includes('写入失败'))
    assert.equal(view.budget.exhausted, true)
    const blocked = await preStepFor(state, root)
    assert.equal(blocked.nextCalls, 0)
    assert.equal(blocked.error?.code, TOKEN_BUDGET_ERROR_CODE)
    await assert.rejects(() => ledger.save({ maxTokens: 0 }, view.revision, 'writefail-root'), error => error instanceof Notice)
    assert.equal(ledger.view('writefail-root').settings.maxTokens, 10, 'failed save never applies in memory')
  }

  // (d) Budget save write failure: setting is not applied and no enforcement starts.
  {
    const storage = makeStorage()
    const { ctx, state } = makeCtx({ storage })
    const ledger = await createUsageLedger(ctx, { runtime, now: () => 1790000000000 })
    t.after(async () => { try { await ledger.dispose() } catch {} })
    const root = makeAgent(ctx, { id: 'savefail-root', preset: 'relay-quality' })
    emitSession(state, root.session, usageEvent(1, { usage: { inputTokens: 20, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 25 } }))
    await flush()
    await flush()
    const view = ledger.view('savefail-root')
    storage.state.failSetAt = storage.state.writes + 1
    await assert.rejects(() => ledger.save({ maxTokens: 10 }, view.revision, 'savefail-root'), error => error instanceof Notice)
    const after = ledger.view('savefail-root')
    assert.equal(after.settings.maxTokens, 0)
    assert.equal(after.canSave, false)
    assert.ok(after.issue.includes('未保存') || after.issue.includes('写入失败'))
    assert.equal(after.usage.totalTokens, 25)
    assert.equal((await preStepFor(state, root)).nextCalls, 1)
  }

  // (e) Storage closed externally/facility unavailable after boot: read cannot persist.
  {
    const store = new UsageLedgerStore({ initial: createInitialUsageLedgerState(), canPersist: false, issue: 'injected' })
    assert.equal(store.view().canSave, false)
    await store.close()
    assert.equal(store.view().canSave, false)
  }
})

// ---------------------------------------------------------------------------
// 7. Bounded retention: root cap and per-root session dedupe cap, explicitly flagged.
// ---------------------------------------------------------------------------
test('retention caps roots and per-root session dedupe entries and marks trimmed roots explicitly', async t => {
  const { ledger, state, storage } = await makeLedger(t, { ledgerOptions: { limits: { maxRoots: 2, maxSessionsPerRoot: 2 } } })
  const root1 = makeAgent(state, { id: 'cap-root-1', preset: 'relay-quality' })
  const s1 = makeAgent(state, { id: 'cap-s1', preset: 'relay-worker', parentSession: 'cap-root-1' })
  const s2 = makeAgent(state, { id: 'cap-s2', preset: 'relay-worker', parentSession: 'cap-root-1' })
  const s3 = makeAgent(state, { id: 'cap-s3', preset: 'relay-critic', parentSession: 'cap-root-1' })
  emitSession(state, root1.session, usageEvent(1, { time: 1790000001000, usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 2 } }))
  emitSession(state, s1.session, usageEvent(1, { time: 1790000002000, usage: { inputTokens: 2, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 3 } }))
  assert.equal(ledger.view('cap-root-1').usage.trimmed, false)
  assert.deepEqual(sumView(ledger.view('cap-root-1')), { input: 3, output: 2, cacheRead: 0, cacheWrite: 0, total: 5, requests: 2 })
  // Third session exceeds per-root session cap: oldest session entry is evicted, totals stay intact, trimmed flag set.
  emitSession(state, s2.session, usageEvent(1, { time: 1790000003000, usage: { inputTokens: 3, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 4 } }))
  let afterTrim = ledger.view('cap-root-1')
  assert.equal(afterTrim.usage.trimmed, true)
  assert.deepEqual(sumView(afterTrim), { input: 6, output: 3, cacheRead: 0, cacheWrite: 0, total: 9, requests: 3 })
  emitSession(state, s3.session, usageEvent(1, { time: 1790000004000, usage: { inputTokens: 4, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 5 } }))
  afterTrim = ledger.view('cap-root-1')
  assert.equal(afterTrim.usage.trimmed, true)
  assert.deepEqual(sumView(afterTrim), { input: 10, output: 4, cacheRead: 0, cacheWrite: 0, total: 14, requests: 4 })
  assert.equal(afterTrim.usage.byRole.critic.totalTokens, 5)
  // Retained session entries still dedupe redelivery.
  emitSession(state, s3.session, usageEvent(1, { time: 1790000004000, usage: { inputTokens: 4, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 5 } }))
  assert.equal(ledger.view('cap-root-1').usage.totalTokens, 14)

  // Root cap: a third managed root evicts the oldest-touched root.
  const root2 = makeAgent(state, { id: 'cap-root-2', preset: 'relay-fast' })
  const root3 = makeAgent(state, { id: 'cap-root-3', preset: 'relay-quality' })
  emitSession(state, root2.session, usageEvent(1, { time: 1790000005000, usage: { inputTokens: 5, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 5 } }))
  assert.ok(ledger.view('cap-root-1').usage.totalTokens > 0)
  assert.equal(ledger.view('cap-root-2').usage.totalTokens, 5)
  emitSession(state, root3.session, usageEvent(1, { time: 1790000006000, usage: { inputTokens: 6, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 6 } }))
  assert.equal(ledger.stats().roots, 2)
  assert.equal(ledger.view('cap-root-1').usage.totalTokens, 0, 'oldest root ledger is evicted at the root cap')
  assert.equal(ledger.view('cap-root-1').usage.requests, 0)
  assert.deepEqual(ledger.view('cap-root-1').retention, { maxRoots: 2, maxSessionsPerRoot: 2 })
  assert.equal(ledger.view('cap-root-2').usage.totalTokens, 5)
  assert.equal(ledger.view('cap-root-3').usage.totalTokens, 6)
  await flush()
  await flush()
  const stored = parseUsageLedgerState([...storage.state.files.values()][0])
  assert.equal(Object.keys(stored.roots).length, 2, 'the durable ledger is also bounded to the root cap')
})

// ---------------------------------------------------------------------------
// 7b. Authoritative totalTokens, unattributedTokens and budget accounting.
// ---------------------------------------------------------------------------
test('reported totalTokens is authoritative: hidden cache difference is counted as unattributedTokens and budgets never undercount it', async t => {
  const { ledger, state } = await makeLedger(t)
  const root = makeAgent(state, { id: 'total-root', preset: 'relay-quality' })
  const worker = makeAgent(state, { id: 'total-worker', preset: 'relay-worker', parentSession: 'total-root' })

  // Cache read is itemized, cache write is omitted, but the provider reports totalTokens=18 above the known 10+2+3=15.
  emitSession(state, root.session, usageEvent(1, { usage: { inputTokens: 10, outputTokens: 2, cacheReadTokens: 3, totalTokens: 18 } }))
  let view = ledger.view('total-root')
  assert.deepEqual(sumView(view), { input: 10, output: 2, cacheRead: 3, cacheWrite: 0, total: 18, requests: 1 })
  assert.equal(view.usage.unattributedTokens, 3)
  assert.equal(view.usage.byRole.main.unattributedTokens, 3)
  assert.equal(view.usage.byRole.main.totalTokens, 18)
  assert.equal(view.usage.totalTokens, view.usage.inputTokens + view.usage.outputTokens + view.usage.cacheReadTokens + view.usage.cacheWriteTokens + view.usage.unattributedTokens)
  assert.deepEqual(view.usage.missing, { usage: 0, cacheRead: 0, cacheWrite: 0, invalid: 0 }, 'a reported total makes omitted cache detail complete')
  assert.equal(view.usage.incomplete, false)
  assert.equal(view.budget.used, 18, 'budget uses the authoritative total including unattributed tokens')

  // Worker omits both cache fields but reports totalTokens equal to input+output: complete, no missing flag.
  emitSession(state, worker.session, usageEvent(1, { usage: { inputTokens: 5, outputTokens: 2, totalTokens: 7 } }))
  view = ledger.view('total-root')
  assert.equal(view.usage.totalTokens, 25)
  assert.equal(view.usage.unattributedTokens, 3)
  assert.equal(view.usage.requests, 2)
  assert.equal(view.usage.byRole.worker.unattributedTokens, 0)
  assert.deepEqual(view.usage.missing, { usage: 0, cacheRead: 0, cacheWrite: 0, invalid: 0 })
  assert.equal(view.usage.incomplete, false)

  // Without totalTokens, omitted cache buckets are explicitly missing and the total is a lower bound.
  emitSession(state, worker.session, usageEvent(2, { usage: { inputTokens: 4, outputTokens: 1 } }))
  view = ledger.view('total-root')
  assert.deepEqual(sumView(view), { input: 19, output: 5, cacheRead: 3, cacheWrite: 0, total: 30, requests: 3 })
  assert.equal(view.usage.unattributedTokens, 3)
  assert.equal(view.usage.missing.cacheRead, 1)
  assert.equal(view.usage.missing.cacheWrite, 1)
  assert.equal(view.usage.incomplete, true)
  assert.equal(view.usage.byRole.worker.totalTokens, 12)

  // Budget enforcement uses 30 (including 3 unattributed), not the 27 itemized buckets.
  let saved = await ledger.save({ maxTokens: 29 }, view.revision, 'total-root')
  assert.equal(saved.budget.used, 30)
  assert.equal(saved.budget.exhausted, true)
  assert.equal(saved.budget.blocking, true)
  const blocked = await preStepFor(state, root)
  assert.equal(blocked.nextCalls, 0)
  assert.equal(blocked.error?.code, TOKEN_BUDGET_ERROR_CODE)
  saved = await ledger.save({ maxTokens: 30 }, saved.revision, 'total-root')
  assert.equal(saved.budget.exhausted, true, 'reaching the limit exactly counts as reached')
  saved = await ledger.save({ maxTokens: 31 }, saved.revision, 'total-root')
  assert.equal(saved.budget.exhausted, false)
  assert.equal(saved.budget.remaining, 1)
  assert.equal((await preStepFor(state, root)).nextCalls, 1)
})

// ---------------------------------------------------------------------------
// 7c. Same turn/step replacement, llm/retry-started, and slot persistence across reloads.
// ---------------------------------------------------------------------------
const retryStarted = (seq, turn, step, time = 1790000000000 + seq) => ({
  type: 'llm/retry-started', seq, time, data: { retryId: 'retry-' + seq, turn, step, retry: 1 },
})

test('same turn/step settlement replaces buckets, total, requests and missing flags; llm/retry-started opens a new slot; both survive reload', async t => {
  const storage = makeStorage()
  const first = makeCtx({ storage })
  let ledger = await createUsageLedger(first.ctx, { runtime, now: () => 1790000000000 })
  const root1 = makeAgent(first.ctx, { id: 'slot-root', preset: 'relay-quality' })
  const worker1 = makeAgent(first.ctx, { id: 'slot-worker', preset: 'relay-worker', parentSession: 'slot-root' })
  const critic1 = makeAgent(first.ctx, { id: 'slot-critic', preset: 'relay-critic', parentSession: 'slot-root' })

  // First settlement lacks totalTokens and cache detail -> missing flags, counted as 7.
  emitSession(first.state, root1.session, usageEvent(1, { type: 'assistant/attempt', turn: 1, step: 1, usage: { inputTokens: 5, outputTokens: 2 } }))
  let view = ledger.view('slot-root')
  assert.deepEqual(sumView(view), { input: 5, output: 2, cacheRead: 0, cacheWrite: 0, total: 7, requests: 1 })
  assert.deepEqual(view.usage.missing, { usage: 0, cacheRead: 1, cacheWrite: 1, invalid: 0 })
  assert.equal(view.usage.incomplete, true)

  // Higher seq settlement for the same turn/step replaces it: 7 -> 10, requests stay 1, missing flags revoked.
  emitSession(first.state, root1.session, usageEvent(2, { turn: 1, step: 1, usage: { inputTokens: 6, outputTokens: 2, cacheReadTokens: 1, cacheWriteTokens: 1, totalTokens: 10 } }))
  view = ledger.view('slot-root')
  assert.deepEqual(sumView(view), { input: 6, output: 2, cacheRead: 1, cacheWrite: 1, total: 10, requests: 1 })
  assert.deepEqual(sumView(view, 'main'), { input: 6, output: 2, cacheRead: 1, cacheWrite: 1, total: 10, requests: 1 })
  assert.deepEqual(view.usage.missing, { usage: 0, cacheRead: 0, cacheWrite: 0, invalid: 0 })
  assert.equal(view.usage.incomplete, false)
  // Duplicate higher seq and stale older seq are both ignored.
  emitSession(first.state, root1.session, usageEvent(2, { turn: 1, step: 1, usage: { inputTokens: 999, outputTokens: 999, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 1998 } }))
  emitSession(first.state, root1.session, usageEvent(1, { type: 'assistant/attempt', turn: 1, step: 1, usage: { inputTokens: 555, outputTokens: 555 } }))
  assert.equal(ledger.view('slot-root').usage.totalTokens, 10)

  // Worker attempt with missing cache detail is counted and its slot is persisted.
  emitSession(first.state, worker1.session, usageEvent(1, { type: 'assistant/attempt', turn: 1, step: 1, usage: { inputTokens: 2, outputTokens: 1 } }))
  // Critic attempt without usage is flagged missing; total unchanged.
  emitSession(first.state, critic1.session, usageEvent(1, { type: 'assistant/attempt', turn: 1, step: 1 }))
  view = ledger.view('slot-root')
  assert.deepEqual(sumView(view), { input: 8, output: 3, cacheRead: 1, cacheWrite: 1, total: 13, requests: 2 })
  assert.deepEqual(view.usage.missing, { usage: 1, cacheRead: 1, cacheWrite: 1, invalid: 0 })
  assert.equal(view.usage.incomplete, true)
  await ledger.dispose()

  // Reload: replacement slots, totals, requests and missing flags are restored from storage.
  const second = makeCtx({ storage })
  ledger = await createUsageLedger(second.ctx, { runtime, now: () => 1790000001000 })
  t.after(async () => { try { await ledger.dispose() } catch {} })
  const root2 = makeAgent(second.ctx, { id: 'slot-root', preset: 'relay-quality' })
  const worker2 = makeAgent(second.ctx, { id: 'slot-worker', preset: 'relay-worker', parentSession: 'slot-root' })
  const critic2 = makeAgent(second.ctx, { id: 'slot-critic', preset: 'relay-critic', parentSession: 'slot-root' })
  view = ledger.view('slot-root')
  assert.deepEqual(sumView(view), { input: 8, output: 3, cacheRead: 1, cacheWrite: 1, total: 13, requests: 2 })
  assert.deepEqual(view.usage.missing, { usage: 1, cacheRead: 1, cacheWrite: 1, invalid: 0 })
  assert.equal(view.usage.byRole.main.totalTokens, 10)
  assert.equal(view.usage.byRole.worker.totalTokens, 3)
  assert.equal(view.usage.byRole.critic.totalTokens, 0)

  // llm/retry-started for the root's matching turn/step closes the persisted replacement slot.
  emitSession(second.state, root2.session, retryStarted(3, 1, 1))
  // The retried attempt now adds to the earlier 10 rather than replacing it.
  emitSession(second.state, root2.session, usageEvent(4, { type: 'assistant/attempt', turn: 1, step: 1, usage: { inputTokens: 4, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 5 } }))
  view = ledger.view('slot-root')
  assert.deepEqual(sumView(view, 'main'), { input: 10, output: 3, cacheRead: 1, cacheWrite: 1, total: 15, requests: 2 })
  assert.deepEqual(sumView(view), { input: 12, output: 4, cacheRead: 1, cacheWrite: 1, total: 18, requests: 3 })

  // A retry-started for a different turn/step leaves the worker's persisted slot open.
  emitSession(second.state, worker2.session, retryStarted(2, 2, 1))
  assert.equal(ledger.view('slot-root').usage.byRole.worker.totalTokens, 3)
  // Worker same turn/step settlement replaces its missing-cache attempt across the reload: 3 -> 4, missing flags revoked.
  emitSession(second.state, worker2.session, usageEvent(3, { turn: 1, step: 1, usage: { inputTokens: 3, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 4 } }))
  view = ledger.view('slot-root')
  assert.deepEqual(sumView(view, 'worker'), { input: 3, output: 1, cacheRead: 0, cacheWrite: 0, total: 4, requests: 1 })
  assert.deepEqual(sumView(view), { input: 13, output: 4, cacheRead: 1, cacheWrite: 1, total: 19, requests: 3 })
  assert.deepEqual(view.usage.missing, { usage: 1, cacheRead: 0, cacheWrite: 0, invalid: 0 })

  // Critic's missing marker is replaced by a higher seq settlement for the same turn/step: missing.usage is revoked.
  emitSession(second.state, critic2.session, usageEvent(2, { turn: 1, step: 1, usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 2 } }))
  view = ledger.view('slot-root')
  assert.deepEqual(sumView(view, 'critic'), { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, total: 2, requests: 1 })
  assert.deepEqual(sumView(view), { input: 14, output: 5, cacheRead: 1, cacheWrite: 1, total: 21, requests: 4 })
  assert.deepEqual(view.usage.missing, { usage: 0, cacheRead: 0, cacheWrite: 0, invalid: 0 })
  assert.equal(view.usage.incomplete, false)
  // Replaying the root retry-started with an already consumed seq is ignored and cannot clear the newer slot.
  emitSession(second.state, root2.session, retryStarted(3, 1, 1))
  await ledger.dispose()

  // Reload again: the root slot now holds the retried attempt (5). A higher-seq same turn/step settlement replaces it.
  const third = makeCtx({ storage })
  ledger = await createUsageLedger(third.ctx, { runtime, now: () => 1790000002000 })
  t.after(async () => { try { await ledger.dispose() } catch {} })
  const root3 = makeAgent(third.ctx, { id: 'slot-root', preset: 'relay-quality' })
  makeAgent(third.ctx, { id: 'slot-worker', preset: 'relay-worker', parentSession: 'slot-root' })
  makeAgent(third.ctx, { id: 'slot-critic', preset: 'relay-critic', parentSession: 'slot-root' })
  view = ledger.view('slot-root')
  assert.deepEqual(sumView(view), { input: 14, output: 5, cacheRead: 1, cacheWrite: 1, total: 21, requests: 4 })
  assert.equal(view.usage.missing.usage, 0)
  emitSession(third.state, root3.session, usageEvent(5, { turn: 1, step: 1, usage: { inputTokens: 7, outputTokens: 3, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 10 } }))
  view = ledger.view('slot-root')
  // Root main becomes 10 (first settlement) + 10 (replacement of the 5-token retried attempt) = 20; requests stay 2.
  assert.deepEqual(sumView(view, 'main'), { input: 13, output: 5, cacheRead: 1, cacheWrite: 1, total: 20, requests: 2 })
  assert.deepEqual(sumView(view), { input: 17, output: 7, cacheRead: 1, cacheWrite: 1, total: 26, requests: 4 })
  assert.deepEqual(sumView(view, 'worker').total, 4)
  assert.deepEqual(sumView(view, 'critic').total, 2)
})

test('missing settlement is revoked by a same turn/step usage settlement, while a later sample-less settlement never erases a counted one', async t => {
  const { ledger, state } = await makeLedger(t)
  const root = makeAgent(state, { id: 'missing-slot-root', preset: 'relay-quality' })
  emitSession(state, root.session, usageEvent(1, { type: 'assistant/attempt', turn: 1, step: 1 }))
  let view = ledger.view('missing-slot-root')
  assert.equal(view.usage.missing.usage, 1)
  assert.equal(view.usage.requests, 0)
  assert.equal(view.usage.totalTokens, 0)
  // Duplicate missing event is ignored by seq.
  emitSession(state, root.session, usageEvent(1, { type: 'assistant/attempt', turn: 1, step: 1 }))
  assert.equal(ledger.view('missing-slot-root').usage.missing.usage, 1)

  // Same turn/step higher seq with usage replaces the missing marker: missing.usage revoked, one counted request.
  emitSession(state, root.session, usageEvent(2, { turn: 1, step: 1, usage: { inputTokens: 3, outputTokens: 2, totalTokens: 5 } }))
  view = ledger.view('missing-slot-root')
  assert.deepEqual(sumView(view), { input: 3, output: 2, cacheRead: 0, cacheWrite: 0, total: 5, requests: 1 })
  assert.deepEqual(view.usage.missing, { usage: 0, cacheRead: 0, cacheWrite: 0, invalid: 0 })
  assert.equal(view.usage.incomplete, false)

  // Token-meter ignores settlements without a usage sample: a later sample-less event keeps the counted slot and does not flag missing.
  emitSession(state, root.session, usageEvent(3, { type: 'assistant/attempt', turn: 1, step: 1 }))
  view = ledger.view('missing-slot-root')
  assert.deepEqual(sumView(view), { input: 3, output: 2, cacheRead: 0, cacheWrite: 0, total: 5, requests: 1 })
  assert.equal(view.usage.missing.usage, 0)

  // A different turn/step is a new slot; its missing event is counted.
  emitSession(state, root.session, usageEvent(4, { type: 'assistant/attempt', turn: 1, step: 2 }))
  view = ledger.view('missing-slot-root')
  assert.equal(view.usage.missing.usage, 1)
  assert.equal(view.usage.totalTokens, 5)
  // Invalid usage on a fresh turn/step is flagged invalid without changing totals; its replacement revokes the flag.
  emitSession(state, root.session, usageEvent(5, { type: 'assistant/message', turn: 1, step: 3, usage: { inputTokens: -1, outputTokens: 2 } }))
  view = ledger.view('missing-slot-root')
  assert.equal(view.usage.missing.invalid, 1)
  assert.equal(view.usage.totalTokens, 5)
  emitSession(state, root.session, usageEvent(6, { type: 'assistant/message', turn: 1, step: 3, usage: { inputTokens: 2, outputTokens: 2, totalTokens: 4 } }))
  view = ledger.view('missing-slot-root')
  assert.equal(view.usage.missing.invalid, 0)
  assert.equal(view.usage.totalTokens, 9)
  assert.equal(view.usage.requests, 2)
  assert.equal(view.usage.missing.usage, 1)
})

// ---------------------------------------------------------------------------
// 8. Real RPC integration: read session selection, budgetSave, config re-apply, reload.
// ---------------------------------------------------------------------------
function makeHostCtx(storage) {
  const state = { hooks: new Map(), agents: [], presets: new Map(), tools: new Map(), commands: new Map(), route: null, effects: [], llmCalls: 0 }
  const ctx = {
    _state: state,
    profileContext: { name: 'usage-rpc', dir: '/virtual/usage-rpc-profile' },
    storageDomain: storage,
    get(key) { return this[key] },
    effect(fn) { const off = fn(); state.effects.push(off); return off },
    on(event, handler, options) {
      const list = state.hooks.get(event) ?? []
      const entry = { handler, options: options ?? {} }
      if (options && options.prepend) list.unshift(entry)
      else list.push(entry)
      state.hooks.set(event, list)
      return () => {
        const now = state.hooks.get(event) ?? []
        const next = now.filter(item => item !== entry)
        if (next.length) state.hooks.set(event, next)
        else state.hooks.delete(event)
      }
    },
    tools: {
      register(tool) {
        if (state.tools.has(tool.name)) throw new Error('tool already registered')
        state.tools.set(tool.name, tool)
        return () => { state.tools.delete(tool.name) }
      },
      guard(fn) { return () => {} },
    },
    commands: {
      register(command) {
        if (state.commands.has(command.name)) throw new Error('command already registered')
        state.commands.set(command.name, command)
        return () => { state.commands.delete(command.name) }
      },
      find(_agent, name) { return state.commands.get(name) },
      list() { return [...state.commands.values()].map(command => ({ name: command.name, description: command.description })) },
    },
    agentPresets: {
      async register(definition) {
        if (state.presets.has(definition.id)) throw new Error('duplicate preset ' + definition.id)
        state.presets.set(definition.id, definition)
        return async () => { state.presets.delete(definition.id) }
      },
      async list() {
        return [...state.presets.values()].map(definition => ({ id: definition.id, name: definition.name, description: definition.description, order: definition.order }))
      },
      composedPreset(agentCtx) { return agentCtx?.presetId },
      presetForSession(session) { return session?.header?.agentPreset },
    },
    agents: {
      list: () => state.agents,
      get: id => state.agents.find(agent => agent.id === id),
    },
    connection: {
      fetch: {
        register(route) {
          state.route = route
          return async () => { if (state.route === route) state.route = null }
        },
      },
    },
    llm: {
      listProviders: () => [{ id: 'magpie-responses', name: 'Magpie' }, { id: 'deepseek-account', name: 'DeepSeek' }],
      listConfigurableProviders: () => [],
      listModels: async provider => (provider === 'magpie-responses' ? ['codex/gpt-6.3-astra'] : ['deepseek-flash']).map(id => ({ id })),
      resolveModelInfo: async () => undefined,
      resolveCallConfig: async route => ({ ...route }),
      async *stream() { state.llmCalls += 1; yield { type: 'finish', reason: { kind: 'stop' } } },
    },
  }
  return { ctx, state }
}

async function rpcCall(ctx, payload) {
  const route = ctx._state.route
  assert.ok(route, 'RPC route must be registered')
  const body = JSON.stringify({ type: 'client-request', method: METHOD, rpcId: 'rpc-usage', payload })
  const response = await route.fetch(new Request('http://localhost' + route.path, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body,
  }))
  return response.json().then(envelope => envelope.result)
}
async function rpcOk(ctx, payload) {
  const result = await rpcCall(ctx, payload)
  assert.equal(result.ok, true, 'expected ok but got ' + JSON.stringify(result.error))
  return result.value
}
async function rpcFail(ctx, payload) {
  const result = await rpcCall(ctx, payload)
  assert.equal(result.ok, false, 'expected relay error but call succeeded')
  assert.equal(result.error.code, 'relay')
  assert.deepEqual(result.error.details, {})
  return result.error
}
async function disposeHost(ctx) {
  for (const off of ctx._state.effects.splice(0).reverse()) {
    if (typeof off === 'function') await off()
  }
}
const quietQuotaGuard = {
  readText: () => { const error = new Error('missing'); error.code = 'ENOENT'; throw error },
  timers: { setInterval() { return { unref() {} } }, clearInterval() {} },
}
function addHostAgent(ctx, { id, preset, parentSession }) {
  const header = { agentPreset: preset }
  if (parentSession !== undefined) header.parentSession = parentSession
  const session = { id, header }
  const agent = {
    id,
    session,
    ctx: { presetId: preset },
    options: {},
    model: { current: () => ({ provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' }), select() {} },
  }
  ctx._state.agents.push(agent)
  return agent
}

test('RPC read returns session-scoped usageLedger, budgetSave uses revision CAS without touching relay config, and re-apply or reload keeps budget and usage', async t => {
  const storage = makeStorage()
  const first = makeHostCtx(storage)
  await apply(first.ctx, { quotaGuard: quietQuotaGuard, usageLedger: {} })
  t.after(async () => { try { await disposeHost(first.ctx) } catch {} })

  const configDomain = profileDomainName(first.ctx)
  const usageDomain = configDomain + '_usage'
  const guardDomain = configDomain + '_guard'
  let snap = await rpcOk(first.ctx, { action: 'read', session: 'rpc-root' })
  assert.ok(snap.usageLedger, 'read must expose usageLedger')
  assert.equal(snap.usageLedger.scope, 'unmanaged', 'no managed relay preset is applied/registered yet')
  assert.equal(snap.usageLedger.canSave, true)
  assert.equal(snap.usageLedger.storage, 'profile')
  assert.equal(snap.usageLedger.settings.maxTokens, 0)
  assert.equal(snap.usageLedger.usage.totalTokens, 0)
  assert.equal(snap.usageLedger.cost, null)
  assert.equal(storage.state.openNames.includes(usageDomain), true, 'ledger opens its own separate DSH storage domain')
  assert.equal(storage.state.openNames.includes(guardDomain), true)
  assert.equal(new Set(storage.state.openNames).size, storage.state.openNames.length, 'each domain is opened once')

  // Apply the default relay config via real RPC; this registers the managed presets.
  const appliedRevision = snap.revision
  let result = await rpcOk(first.ctx, { action: 'save', saveOnly: false, config: clone(snap.config), revision: appliedRevision })
  if (!result.message.includes('已保存并应用')) {
    const debugSnap = await rpcOk(first.ctx, { action: 'read', session: 'rpc-root' })
    assert.fail(JSON.stringify({ result, runtime: debugSnap.runtime, telemetry: debugSnap.telemetry }))
  }
  const root = addHostAgent(first.ctx, { id: 'rpc-root', preset: 'relay-quality' })
  const worker = addHostAgent(first.ctx, { id: 'rpc-worker', preset: 'relay-worker', parentSession: 'rpc-root' })
  const critic = addHostAgent(first.ctx, { id: 'rpc-critic', preset: 'relay-critic', parentSession: 'rpc-root' })
  const other = addHostAgent(first.ctx, { id: 'rpc-other', preset: 'relay-fast' })
  const standard = addHostAgent(first.ctx, { id: 'rpc-standard', preset: 'standard' })

  snap = await rpcOk(first.ctx, { action: 'read', session: 'rpc-root' })
  let ledgerView = snap.usageLedger
  assert.equal(ledgerView.scope, 'managed')
  assert.equal(ledgerView.managed, true)
  assert.equal(ledgerView.role, 'main')
  assert.equal(ledgerView.usage.totalTokens, 0)
  assert.equal(snap.diagnostic.preset, 'relay-quality', 'existing diagnostic still works alongside usage ledger')

  // Real session/event notifications with main + worker + critic usage.
  emitSession(first.state, root.session, usageEvent(1, { usage: { inputTokens: 100, outputTokens: 40, cacheReadTokens: 20, cacheWriteTokens: 10, totalTokens: 170 } }))
  emitSession(first.state, worker.session, usageEvent(1, { usage: { inputTokens: 20, outputTokens: 10, cacheReadTokens: 5, cacheWriteTokens: 5, totalTokens: 40 } }))
  emitSession(first.state, critic.session, usageEvent(1, { usage: { inputTokens: 15, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 20 } }))
  emitSession(first.state, other.session, usageEvent(1, { usage: { inputTokens: 7, outputTokens: 3, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 10 } }))
  emitSession(first.state, standard.session, usageEvent(1, { usage: { inputTokens: 500, outputTokens: 500, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 1000 } }))

  // Session selection: root, child sessions map to the same root; other root and unmanaged stay isolated.
  snap = await rpcOk(first.ctx, { action: 'read', session: 'rpc-root' })
  const configRevisionAfterApply = snap.revision
  ledgerView = snap.usageLedger
  assert.equal(ledgerView.scope, 'managed')
  assert.equal(ledgerView.usage.totalTokens, 230)
  assert.deepEqual(sumView(ledgerView), { input: 135, output: 55, cacheRead: 25, cacheWrite: 15, total: 230, requests: 3 })
  assert.equal(ledgerView.usage.byRole.worker.totalTokens, 40)
  assert.equal(ledgerView.usage.byRole.critic.totalTokens, 20)
  assert.equal(ledgerView.usage.missing.cacheRead, 0)
  assert.equal(ledgerView.usage.incomplete, false)
  for (const [sessionId, role] of [['rpc-worker', 'worker'], ['rpc-critic', 'critic']]) {
    const child = (await rpcOk(first.ctx, { action: 'read', session: sessionId })).usageLedger
    assert.equal(child.scope, 'managed')
    assert.equal(child.role, role)
    assert.equal(child.usage.totalTokens, 230)
  }
  const otherView = (await rpcOk(first.ctx, { action: 'read', session: 'rpc-other' })).usageLedger
  assert.equal(otherView.scope, 'managed')
  assert.equal(otherView.role, 'main')
  assert.equal(otherView.usage.totalTokens, 10, 'another managed root reports only its own usage')
  const standardView = (await rpcOk(first.ctx, { action: 'read', session: 'rpc-standard' })).usageLedger
  assert.equal(standardView.scope, 'unmanaged')
  assert.equal(standardView.usage.totalTokens, 0)
  assert.equal(standardView.usage.requests, 0)
  const noSessionView = (await rpcOk(first.ctx, { action: 'read' })).usageLedger
  assert.equal(noSessionView.scope, 'none')
  assert.equal(noSessionView.usage.totalTokens, 0)
  assert.equal(noSessionView.settings.maxTokens, 0)
  assert.equal(JSON.stringify(snap.usageLedger).includes('rpc-root'), false, 'RPC usageLedger never exposes raw session ids')
  assert.equal(JSON.stringify(snap.usageLedger).includes('relay-quality'), false, 'RPC usageLedger never exposes preset names')
  assert.equal(JSON.stringify(snap.usageLedger).includes('deepseek'), false, 'RPC usageLedger never exposes provider/model identifiers')

  // Pre-step via the real listener waterfall: allowed while maxTokens=0.
  const preStep = async agent => {
    const handlers = [...(first.state.hooks.get('agent/pre-step') ?? [])]
    let baseCalls = 0
    const payload = { agent, messages: [], turn: 1, step: 1, signal: new AbortController().signal, modelSelection: agent.model.current() }
    const invoke = async index => {
      if (index >= handlers.length) { baseCalls += 1; return { kind: 'enter', messages: [] } }
      return handlers[index].handler(payload, () => invoke(index + 1))
    }
    let error = null
    let decision
    try { decision = await invoke(0) } catch (caught) { error = caught }
    return { decision, error, baseCalls }
  }
  let step = await preStep(root)
  assert.equal(step.error, null)
  assert.equal(step.baseCalls, 1)

  // budgetSave validation and CAS: stale, malformed and unknown fields reject and write nothing.
  const baseRevision = ledgerView.revision
  await flush()
  await flush()
  const writesAtBase = storage.state.writes
  for (const badPayload of [
    { action: 'budgetSave', settings: { maxTokens: 230 }, revision: 'stale' },
    { action: 'budgetSave', settings: { maxTokens: -1 }, revision: baseRevision },
    { action: 'budgetSave', settings: { maxTokens: 1.5 }, revision: baseRevision },
    { action: 'budgetSave', settings: { maxTokens: '230' }, revision: baseRevision },
    { action: 'budgetSave', settings: { maxTokens: 230, extra: true }, revision: baseRevision },
    { action: 'budgetSave', settings: null, revision: baseRevision },
    { action: 'budgetSave', revision: baseRevision },
    { action: 'budgetSave', settings: { maxTokens: 230 }, revision: baseRevision, extra: 'x' },
    { action: 'budgetSave', settings: { maxTokens: 230 }, revision: baseRevision, session: 42 },
    { action: 'budgetSave', settings: { maxTokens: 230 }, revision: 42 },
  ]) {
    const failure = await rpcFail(first.ctx, badPayload)
    assert.ok(failure.message.length > 0)
  }
  assert.equal(storage.state.writes, writesAtBase, 'rejected budgetSave writes nothing')
  assert.equal((await rpcOk(first.ctx, { action: 'read', session: 'rpc-root' })).usageLedger.settings.maxTokens, 0)

  // Real budgetSave RPC: response is exactly message/warn/usageLedger and scoped to the session argument.
  result = await rpcOk(first.ctx, { action: 'budgetSave', settings: { maxTokens: 230 }, revision: baseRevision, session: 'rpc-worker' })
  assert.deepEqual(Object.keys(result).sort(), ['message', 'usageLedger', 'warn'])
  assert.equal(result.message, 'Token 预算设置已保存。')
  assert.equal(result.warn, false)
  assert.equal(result.usageLedger.scope, 'managed')
  assert.equal(result.usageLedger.role, 'worker')
  assert.equal(result.usageLedger.settings.maxTokens, 230)
  assert.equal(result.usageLedger.usage.totalTokens, 230)
  assert.equal(result.usageLedger.budget.used, 230)
  assert.equal(result.usageLedger.budget.remaining, 0)
  assert.equal(result.usageLedger.budget.exhausted, true)
  assert.equal(result.usageLedger.budget.blocking, true)
  const savedRevision = result.usageLedger.revision
  assert.equal(savedRevision, budgetRevisionOf({ maxTokens: 230 }))
  const afterBudgetSave = await rpcOk(first.ctx, { action: 'read', session: 'rpc-root' })
  assert.equal(afterBudgetSave.revision, configRevisionAfterApply, 'budgetSave never changes the relay config revision')
  assert.equal(afterBudgetSave.approved, true)
  assert.equal(afterBudgetSave.usageLedger.revision, savedRevision)
  assert.equal(afterBudgetSave.usageLedger.budget.exhausted, true)
  // No session argument still updates global settings and returns a safe no-session view.
  const noSessionSave = await rpcOk(first.ctx, { action: 'budgetSave', settings: { maxTokens: 0 }, revision: savedRevision })
  assert.equal(noSessionSave.usageLedger.scope, 'none')
  assert.equal(noSessionSave.usageLedger.usage.totalTokens, 0)
  assert.equal(noSessionSave.usageLedger.settings.maxTokens, 0)
  assert.equal(noSessionSave.usageLedger.revision, budgetRevisionOf({ maxTokens: 0 }))
  result = await rpcOk(first.ctx, { action: 'budgetSave', settings: { maxTokens: 230 }, revision: noSessionSave.usageLedger.revision, session: 'rpc-root' })
  assert.equal(result.usageLedger.budget.exhausted, true)

  // Real pre-step waterfall now rejects the next request on root and children, without reaching model call.
  for (const member of [root, worker, critic]) {
    const blocked = await preStep(member)
    assert.equal(blocked.baseCalls, 0, 'blocked request never reaches the end of the pre-step waterfall')
    assert.equal(blocked.error?.code, TOKEN_BUDGET_ERROR_CODE)
  }
  const standardStep = await preStep(standard)
  assert.equal(standardStep.error, null)
  assert.equal(standardStep.baseCalls, 1, 'unmanaged session is never blocked')
  const otherStep = await preStep(other)
  assert.equal(otherStep.error, null)
  assert.equal(otherStep.baseCalls, 1, 'other managed root has its own per-root budget')
  assert.equal(first.state.llmCalls, 0, 'no real or fake model stream call happened')

  // Re-applying a new relay config must not reset usage, budget or its revision.
  snap = await rpcOk(first.ctx, { action: 'read', session: 'rpc-root' })
  const nextConfig = clone(snap.config)
  nextConfig.modes.quality.name = 'usage re-apply'
  result = await rpcOk(first.ctx, { action: 'save', saveOnly: false, config: nextConfig, revision: snap.revision })
  assert.ok(result.message.includes('已保存并应用'))
  const afterReapply = await rpcOk(first.ctx, { action: 'read', session: 'rpc-root' })
  assert.equal(afterReapply.usageLedger.settings.maxTokens, 230, 're-applying relay routes never resets the budget')
  assert.equal(afterReapply.usageLedger.revision, savedRevision)
  assert.equal(afterReapply.usageLedger.usage.totalTokens, 230, 're-applying never resets usage')
  assert.equal(afterReapply.usageLedger.budget.exhausted, true)
  assert.equal((await preStep(root)).error?.code, TOKEN_BUDGET_ERROR_CODE, 'budget still blocks after re-apply')
  assert.equal((await preStep(worker)).error?.code, TOKEN_BUDGET_ERROR_CODE)

  // Dispose and reload the plugin with the same profile/storage: usage, budget and blocking persist.
  await disposeHost(first.ctx)
  assert.equal(storage.state.opened.size, 0, 'all domains closed on dispose')
  const second = makeHostCtx(storage)
  await apply(second.ctx, { quotaGuard: quietQuotaGuard, usageLedger: {} })
  t.after(async () => { try { await disposeHost(second.ctx) } catch {} })
  const root2 = addHostAgent(second.ctx, { id: 'rpc-root', preset: 'relay-quality' })
  const worker2 = addHostAgent(second.ctx, { id: 'rpc-worker', preset: 'relay-worker', parentSession: 'rpc-root' })
  addHostAgent(second.ctx, { id: 'rpc-critic', preset: 'relay-critic', parentSession: 'rpc-root' })
  addHostAgent(second.ctx, { id: 'rpc-other', preset: 'relay-fast' })
  addHostAgent(second.ctx, { id: 'rpc-standard', preset: 'standard' })
  const reloaded = await rpcOk(second.ctx, { action: 'read', session: 'rpc-worker' })
  assert.equal(reloaded.approved, true)
  assert.equal(reloaded.usageLedger.scope, 'managed')
  assert.equal(reloaded.usageLedger.role, 'worker')
  assert.equal(reloaded.usageLedger.settings.maxTokens, 230)
  assert.equal(reloaded.usageLedger.revision, savedRevision)
  assert.equal(reloaded.usageLedger.usage.totalTokens, 230)
  assert.equal(reloaded.usageLedger.budget.exhausted, true)
  assert.equal(reloaded.usageLedger.usage.byRole.main.totalTokens, 170)
  assert.equal(reloaded.usageLedger.usage.byRole.worker.totalTokens, 40)
  assert.equal(reloaded.usageLedger.usage.byRole.critic.totalTokens, 20)
  // Redelivery of already-counted event after reload stays deduped via persisted session seq.
  emitSession(second.state, root2.session, usageEvent(1, { usage: { inputTokens: 999, outputTokens: 999 } }))
  assert.equal((await rpcOk(second.ctx, { action: 'read', session: 'rpc-root' })).usageLedger.usage.totalTokens, 230)
  const reloadedPreStep = async agent => {
    const handlers = [...(second.state.hooks.get('agent/pre-step') ?? [])]
    let baseCalls = 0
    const payload = { agent, messages: [], turn: 1, step: 1, signal: new AbortController().signal, modelSelection: agent.model.current() }
    const invoke = async index => {
      if (index >= handlers.length) { baseCalls += 1; return { kind: 'enter', messages: [] } }
      return handlers[index].handler(payload, () => invoke(index + 1))
    }
    let error = null
    try { await invoke(0) } catch (caught) { error = caught }
    return { error, baseCalls }
  }
  const blockedAfterReload = await reloadedPreStep(root2)
  assert.equal(blockedAfterReload.baseCalls, 0)
  assert.equal(blockedAfterReload.error?.code, TOKEN_BUDGET_ERROR_CODE)
  assert.equal((await reloadedPreStep(worker2)).error?.code, TOKEN_BUDGET_ERROR_CODE)
  // And the persisted model-only tool still omits usageLedger/quotaGuard details.
  const tool = second.ctx._state.tools?.get?.('dsh_relay_config')
  if (tool) {
    const toolRead = await tool.execute({ action: 'read' }, { signal: new AbortController().signal })
    assert.equal('usageLedger' in toolRead, false)
  }
})
