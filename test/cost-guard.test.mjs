import test from 'node:test'
import assert from 'node:assert/strict'

import {
  attach,
  COST_GUARD_LIMITS,
  createCostGuard,
  RELAY_DELEGATION_TOOLS,
} from '../lib/cost-guard.js'

const FAKE_RUNTIME = {
  managedPresetFor: agent => agent && typeof agent.managedPreset === 'string' ? agent.managedPreset : null,
}

function makeCtx() {
  const state = { hooks: new Map(), agents: [] }
  const ctx = {
    _state: state,
    get(key) {
      if (key === 'agents') return ctx.agents
      return this[key]
    },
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
  return { ctx, state }
}

function makeGuard(t, options = {}) {
  const { ctx, state } = makeCtx()
  const clock = { now: 1000000 }
  const guard = createCostGuard(ctx, { runtime: FAKE_RUNTIME, now: () => clock.now, ...options })
  t.after(async () => { try { await guard.dispose() } catch {} })
  return { guard, ctx, state, clock }
}

function makeAgent({
  id = 'agent',
  preset = 'relay-quality',
  managedPreset = preset,
  origin,
  parentSession,
  status = 'idle',
} = {}) {
  const header = { agentPreset: preset }
  if (origin !== undefined) header.origin = origin
  if (parentSession !== undefined) header.parentSession = parentSession
  return { id, status, managedPreset, session: { header } }
}

function runningChild(id, parentId) {
  return makeAgent({ id, preset: 'relay-worker', managedPreset: 'relay-worker', origin: 'subagent', parentSession: parentId, status: 'running' })
}

function handlersFor(state, event) {
  return (state.hooks.get(event) ?? []).map(entry => entry.handler)
}

function preHandler(state) {
  const handlers = handlersFor(state, 'tools/pre-execute')
  assert.equal(handlers.length, 1)
  return handlers[0]
}

function postHandler(state) {
  const handlers = handlersFor(state, 'tools/post-execute')
  assert.equal(handlers.length, 1)
  return handlers[0]
}

function stepHandler(state) {
  const handlers = handlersFor(state, 'agent/pre-step')
  assert.equal(handlers.length, 1)
  return handlers[0]
}

function disposedHandler(state) {
  const handlers = handlersFor(state, 'agent/disposed')
  assert.equal(handlers.length, 1)
  return handlers[0]
}

function delegationExec(agent, {
  prompt = 'Do the task',
  description = 'Do task',
  name = 'relay_execute',
  callId = 'call-1',
  extra = {},
} = {}) {
  return { name, callId, arguments: { prompt, description }, agent, ...extra }
}

function successResult(metaOnly = false) {
  return metaOnly
    ? { isError: false, value: { kind: 'other' }, content: [], meta: { kind: 'activation', name: 'agent-1' } }
    : { isError: false, value: { kind: 'activation', name: 'agent-1' }, content: [], meta: { kind: 'activation', name: 'agent-1' } }
}

function failureResult() {
  return { isError: true, error: { message: 'startup failed' }, content: [] }
}

async function runPre(state, exec, decision = { kind: 'allow' }) {
  let called = 0
  const result = await preHandler(state)(exec, async () => { called += 1; return decision })
  return { result, called }
}

async function runPost(state, exec, result, decision = { kind: 'accept' }) {
  let called = 0
  const returned = await postHandler(state)(exec, result, async () => { called += 1; return decision })
  return { result: returned, called }
}

async function runStep(state, agent, decision = { kind: 'enter' }) {
  let called = 0
  const result = await stepHandler(state)({ agent }, async () => { called += 1; return decision })
  return { result, called }
}

test('cost guard exports fixed limits and attach alias', () => {
  assert.deepEqual(COST_GUARD_LIMITS, {
    subagentMaxSteps: 200,
    maxActiveChildrenPerParent: 3,
    duplicateWindowMs: 600000,
    pendingTtlMs: 15000,
  })
  assert.ok(Object.isFrozen(COST_GUARD_LIMITS))
  assert.deepEqual([...RELAY_DELEGATION_TOOLS], ['relay_execute', 'relay_quick', 'relay_review'])
  assert.equal(typeof createCostGuard, 'function')
  assert.equal(attach, createCostGuard)
})

test('managed relay subagents may take 200 model steps; the 201st throws without calling next', async t => {
  const { state } = makeGuard(t)
  const child = makeAgent({ id: 'child-200', preset: 'relay-worker', origin: 'subagent', parentSession: 'parent' })
  let nextCalls = 0
  for (let index = 1; index <= 200; index += 1) {
    const { result, called } = await runStep(state, child)
    assert.equal(result.kind, 'enter')
    assert.equal(called, 1)
    nextCalls += called
  }
  assert.equal(nextCalls, 200)
  await assert.rejects(
    () => stepHandler(state)({ agent: child }, async () => { nextCalls += 1; return { kind: 'enter' } }),
    error => {
      assert.match(error.message, /model-relay 子代理步数预算已用尽/)
      assert.equal(error.code, 'MODEL_RELAY_SUBAGENT_STEP_BUDGET')
      return true
    },
  )
  assert.equal(nextCalls, 200, 'the step over budget never calls next')
})

test('step budget skips top-level and non-managed children, counts subagent-origin managed agents, rolls back rejects, and clears on disposal', async t => {
  const { guard, state } = makeGuard(t, { limits: { subagentMaxSteps: 2 } })
  const top = makeAgent({ id: 'top-level', preset: 'relay-quality' })
  for (let index = 0; index < 5; index += 1) {
    const { result } = await runStep(state, top)
    assert.equal(result.kind, 'enter')
  }
  const standardChild = makeAgent({ id: 'standard-child', preset: 'standard', managedPreset: null, origin: 'subagent', parentSession: 'top-level' })
  for (let index = 0; index < 4; index += 1) {
    const { result } = await runStep(state, standardChild)
    assert.equal(result.kind, 'enter')
  }
  const inheritedManaged = makeAgent({ id: 'inherited-managed', preset: 'relay-quality', managedPreset: 'relay-quality', origin: 'subagent', parentSession: 'top-level' })
  const rejected = await runStep(state, inheritedManaged, { kind: 'reject' })
  assert.equal(rejected.result.kind, 'reject')
  const first = await runStep(state, inheritedManaged)
  const second = await runStep(state, inheritedManaged)
  assert.equal(first.called, 1)
  assert.equal(second.called, 1)
  await assert.rejects(() => stepHandler(state)({ agent: inheritedManaged }, async () => ({ kind: 'enter' })), /步数预算已用尽/)
  disposedHandler(state)({ agent: inheritedManaged })
  const afterReset = await runStep(state, inheritedManaged)
  assert.equal(afterReset.called, 1)

  const workerWithoutOrigin = makeAgent({ id: 'worker-no-origin', preset: 'relay-worker', managedPreset: 'relay-worker' })
  assert.equal((await runStep(state, workerWithoutOrigin)).called, 1)
  assert.equal((await runStep(state, workerWithoutOrigin)).called, 1)
  await assert.rejects(() => stepHandler(state)({ agent: workerWithoutOrigin }, async () => ({ kind: 'enter' })), /步数预算已用尽/)

  const late = stepHandler(state)
  await guard.dispose()
  assert.equal(state.hooks.size, 0, 'dispose removes every event listener')
  const afterDispose = await late({ agent: workerWithoutOrigin }, async () => ({ kind: 'enter' }))
  assert.deepEqual(afterDispose, { kind: 'enter' }, 'a captured handler is inert after dispose')
})

test('delegation dedupe normalizes whitespace, preserves case, scopes by parent, and expires by window', async t => {
  const { state, clock } = makeGuard(t, { limits: { duplicateWindowMs: 10000, pendingTtlMs: 5000 } })
  const parent = makeAgent({ id: 'parent-1', preset: 'relay-quality' })
  const otherParent = makeAgent({ id: 'parent-2', preset: 'relay-quality' })
  const firstExec = delegationExec(parent, { prompt: '  Do   the task  ', callId: 'c1' })
  assert.deepEqual((await runPre(state, firstExec)).result, { kind: 'allow' })
  assert.deepEqual((await runPost(state, firstExec, successResult())).result, { kind: 'accept' })

  const duplicate = await runPre(state, delegationExec(parent, { prompt: 'Do the task', callId: 'c2' }))
  assert.equal(duplicate.result.kind, 'deny')
  assert.equal(duplicate.called, 0)
  assert.ok(duplicate.result.reason.includes('wait_agent'))
  assert.ok(duplicate.result.reason.includes('send_message'))

  const differentCase = await runPre(state, delegationExec(parent, { prompt: 'do the task', callId: 'c3' }))
  assert.deepEqual(differentCase.result, { kind: 'allow' })
  await runPost(state, delegationExec(parent, { prompt: 'do the task', callId: 'c3' }), failureResult())
  const differentPrompt = await runPre(state, delegationExec(parent, { prompt: 'Another task', callId: 'c4' }))
  assert.deepEqual(differentPrompt.result, { kind: 'allow' })
  await runPost(state, delegationExec(parent, { prompt: 'Another task', callId: 'c4' }), failureResult())
  const differentParent = await runPre(state, delegationExec(otherParent, { prompt: 'Do the task', callId: 'c5' }))
  assert.deepEqual(differentParent.result, { kind: 'allow' })
  await runPost(state, delegationExec(otherParent, { prompt: 'Do the task', callId: 'c5' }), failureResult())

  clock.now += 10001
  const expired = await runPre(state, delegationExec(parent, { prompt: 'Do the task', callId: 'c6' }))
  assert.deepEqual(expired.result, { kind: 'allow' })

  const longPrompt = 'UNIQUE_PROMPT_TOKEN_' + 'x'.repeat(300)
  const longDescription = 'DESCRIPTION_TOKEN_' + 'y'.repeat(120)
  const longExec = delegationExec(parent, { prompt: longPrompt, description: longDescription, callId: 'c7' })
  assert.deepEqual((await runPre(state, longExec)).result, { kind: 'allow' })
  await runPost(state, longExec, successResult())
  const leakCheck = await runPre(state, delegationExec(parent, { prompt: longPrompt, description: longDescription, callId: 'c8' }))
  assert.equal(leakCheck.result.kind, 'deny')
  assert.equal(leakCheck.result.reason.includes(longPrompt), false, 'deny reason must never include the prompt')
  assert.equal(leakCheck.result.reason.includes(longDescription), false, 'description is safely truncated')
  assert.equal(leakCheck.result.reason.includes('DESCRIPTION_TOKEN_'), true)
})

test('pending reservations catch same-batch duplicates and expire after pending TTL', async t => {
  const { state, clock } = makeGuard(t, { limits: { duplicateWindowMs: 10000, pendingTtlMs: 1000 } })
  const parent = makeAgent({ id: 'batch-parent', preset: 'relay-quality' })
  const first = await runPre(state, delegationExec(parent, { prompt: 'Batch task', callId: 'p1' }))
  assert.deepEqual(first.result, { kind: 'allow' })
  const second = await runPre(state, delegationExec(parent, { prompt: '  Batch   task ', callId: 'p2' }))
  assert.equal(second.result.kind, 'deny')
  assert.equal(second.called, 0)
  assert.ok(second.result.reason.includes('正在提交或运行'))
  const other = await runPre(state, delegationExec(parent, { prompt: 'Different batch task', callId: 'p3' }))
  assert.deepEqual(other.result, { kind: 'allow' })

  clock.now += 1001
  const afterTtl = await runPre(state, delegationExec(parent, { prompt: 'Batch task', callId: 'p4' }))
  assert.deepEqual(afterTtl.result, { kind: 'allow' }, 'expired pending reservations no longer block duplicates or concurrency')
})

test('post-execute success records recent; failure or ambiguous results release pending without blacklisting', async t => {
  const { state } = makeGuard(t, { limits: { duplicateWindowMs: 10000 } })
  const parent = makeAgent({ id: 'post-parent', preset: 'relay-quality' })
  let exec = delegationExec(parent, { prompt: 'Will fail', callId: 'f1' })
  assert.deepEqual((await runPre(state, exec)).result, { kind: 'allow' })
  assert.deepEqual((await runPost(state, exec, failureResult())).result, { kind: 'accept' })

  exec = delegationExec(parent, { prompt: 'Will fail', callId: 'f2' })
  assert.deepEqual((await runPre(state, exec)).result, { kind: 'allow' }, 'failure removes pending and never records recent')
  const ambiguous = { isError: false, value: { kind: 'other' }, content: [] }
  assert.deepEqual((await runPost(state, exec, ambiguous)).result, { kind: 'accept' })

  exec = delegationExec(parent, { prompt: 'Will fail', callId: 'f3' })
  assert.deepEqual((await runPre(state, exec)).result, { kind: 'allow' }, 'ambiguous success is also not blacklisted')
  assert.deepEqual((await runPost(state, exec, successResult())).result, { kind: 'accept' })
  const duplicate = await runPre(state, delegationExec(parent, { prompt: 'Will fail', callId: 'f4' }))
  assert.equal(duplicate.result.kind, 'deny', 'successful activation records recent')

  exec = delegationExec(parent, { prompt: 'Meta only success', callId: 'm1' })
  assert.deepEqual((await runPre(state, exec)).result, { kind: 'allow' })
  await runPost(state, exec, successResult(true))
  assert.equal((await runPre(state, delegationExec(parent, { prompt: 'Meta only success', callId: 'm2' }))).result.kind, 'deny')
})

test('concurrency counts running subagent children of the same parent plus pending reservations', async t => {
  const { state } = makeGuard(t, { limits: { maxActiveChildrenPerParent: 3, pendingTtlMs: 5000 } })
  const parent = makeAgent({ id: 'conc-parent', preset: 'relay-quality' })
  const otherParent = makeAgent({ id: 'other-parent', preset: 'relay-quality' })
  state.agents.push(
    runningChild('child-1', 'conc-parent'),
    runningChild('child-2', 'conc-parent'),
    makeAgent({ id: 'child-idle', preset: 'relay-worker', origin: 'subagent', parentSession: 'conc-parent', status: 'idle' }),
    runningChild('child-other', 'other-parent'),
    makeAgent({ id: 'top-running', preset: 'relay-quality', status: 'running' }),
  )
  const firstExec = delegationExec(parent, { prompt: 'Concurrency one', callId: 'cc1' })
  assert.deepEqual((await runPre(state, firstExec)).result, { kind: 'allow' })
  const second = await runPre(state, delegationExec(parent, { prompt: 'Concurrency two', callId: 'cc2' }))
  assert.equal(second.result.kind, 'deny')
  assert.ok(second.result.reason.includes('并发上限'))
  assert.ok(second.result.reason.includes('wait_agent'))
  assert.equal(second.result.reason.includes('Concurrency two'), false)
  await runPost(state, firstExec, failureResult())
  const afterRelease = await runPre(state, delegationExec(parent, { prompt: 'Concurrency two', callId: 'cc3' }))
  assert.deepEqual(afterRelease.result, { kind: 'allow' }, 'failed activation releases the pending slot')
  state.agents.push(runningChild('child-3', 'conc-parent'))
  const third = await runPre(state, delegationExec(parent, { prompt: 'Concurrency three', callId: 'cc4' }))
  assert.equal(third.result.kind, 'deny', 'three running children reach the default cap of three')
  assert.equal(third.called, 0)
})

test('a pending reservation is released when next denies or throws, and downstream decisions pass through', async t => {
  const { state } = makeGuard(t, { limits: { maxActiveChildrenPerParent: 1, pendingTtlMs: 5000 } })
  const parent = makeAgent({ id: 'release-parent', preset: 'relay-quality' })
  const first = await runPre(state, delegationExec(parent, { prompt: 'Release one', callId: 'r1' }), { kind: 'deny', reason: 'blocked downstream' })
  assert.deepEqual(first.result, { kind: 'deny', reason: 'blocked downstream' })
  const second = await runPre(state, delegationExec(parent, { prompt: 'Release two', callId: 'r2' }))
  assert.deepEqual(second.result, { kind: 'allow' }, 'denied downstream releases the pending slot')
  await runPost(state, delegationExec(parent, { prompt: 'Release two', callId: 'r2' }), failureResult())

  await assert.rejects(
    () => preHandler(state)(delegationExec(parent, { prompt: 'Throws downstream', callId: 'r3' }), async () => { throw new Error('downstream boom') }),
    /downstream boom/,
  )
  const afterThrow = await runPre(state, delegationExec(parent, { prompt: 'After throw', callId: 'r4' }))
  assert.deepEqual(afterThrow.result, { kind: 'allow' }, 'a thrown downstream hook releases the pending slot')
})

test('only managed relay delegation tools are tracked; PTC-style nested calls are included', async t => {
  const { state } = makeGuard(t, { limits: { maxActiveChildrenPerParent: 1, duplicateWindowMs: 10000 } })
  const parent = makeAgent({ id: 'managed-parent', preset: 'relay-quality' })
  const standard = makeAgent({ id: 'standard-parent', preset: 'standard', managedPreset: null })
  assert.deepEqual((await runPre(state, delegationExec(parent, { name: 'run_code', prompt: 'Same ordinary tool', callId: 'n1' }))).result, { kind: 'allow' })
  assert.deepEqual((await runPre(state, delegationExec(parent, { name: 'run_code', prompt: 'Same ordinary tool', callId: 'n2' }))).result, { kind: 'allow' }, 'non-relay tools are never tracked')
  assert.deepEqual((await runPre(state, delegationExec(standard, { prompt: 'Non managed', callId: 'n3' }))).result, { kind: 'allow' })
  assert.deepEqual((await runPre(state, delegationExec(standard, { prompt: 'Non managed', callId: 'n4' }))).result, { kind: 'allow' }, 'non-managed agents are never tracked')
  const ptcExec = delegationExec(parent, { prompt: 'PTC nested task', callId: 'ptc:1', extra: { parent: { token: 'outer' }, rootCallId: 'outer' } })
  assert.deepEqual((await runPre(state, ptcExec)).result, { kind: 'allow' })
  const ptcDuplicate = await runPre(state, delegationExec(parent, { prompt: 'PTC nested task', callId: 'ptc:2' }))
  assert.equal(ptcDuplicate.result.kind, 'deny', 'PTC nested subcalls share the same dedupe/concurrency accounting')
})

test('agent disposal clears recent/pending delegation memory and step counts; dispose makes captured handlers inert', async t => {
  const { guard, state } = makeGuard(t, { limits: { subagentMaxSteps: 1, maxActiveChildrenPerParent: 1, duplicateWindowMs: 10000, pendingTtlMs: 5000 } })
  const parent = makeAgent({ id: 'cleanup-parent', preset: 'relay-quality' })
  const firstExec = delegationExec(parent, { prompt: 'Remember me', callId: 'd1' })
  assert.deepEqual((await runPre(state, firstExec)).result, { kind: 'allow' })
  await runPost(state, firstExec, successResult())
  assert.equal((await runPre(state, delegationExec(parent, { prompt: 'Remember me', callId: 'd2' }))).result.kind, 'deny')
  assert.deepEqual((await runPre(state, delegationExec(parent, { prompt: 'Pending task', callId: 'd3' }))).result, { kind: 'allow' })
  assert.equal((await runPre(state, delegationExec(parent, { prompt: 'Limit task', callId: 'd4' }))).result.kind, 'deny')

  disposedHandler(state)({ agent: parent })
  assert.deepEqual((await runPre(state, delegationExec(parent, { prompt: 'Remember me', callId: 'd5' }))).result, { kind: 'allow' }, 'parent disposal clears recent memory')
  const child = makeAgent({ id: 'cleanup-child', preset: 'relay-worker', origin: 'subagent', parentSession: 'cleanup-parent' })
  assert.equal((await runStep(state, child)).called, 1)
  await assert.rejects(() => stepHandler(state)({ agent: child }, async () => ({ kind: 'enter' })), /步数预算已用尽/)
  disposedHandler(state)({ agent: child })
  assert.equal((await runStep(state, child)).called, 1, 'child disposal clears its step count')

  const savedPre = preHandler(state)
  const savedPost = postHandler(state)
  const savedStep = stepHandler(state)
  await guard.dispose()
  assert.equal(state.hooks.size, 0)
  let nextCalls = 0
  assert.deepEqual(await savedPre(delegationExec(parent, { prompt: 'After dispose', callId: 'after-1' }), async () => { nextCalls += 1; return { kind: 'allow' } }), { kind: 'allow' })
  assert.deepEqual(await savedPost(delegationExec(parent, { prompt: 'After dispose', callId: 'after-1' }), successResult(), async () => { nextCalls += 1; return { kind: 'accept' } }), { kind: 'accept' })
  assert.deepEqual(await savedStep({ agent: child }, async () => { nextCalls += 1; return { kind: 'enter' } }), { kind: 'enter' })
  assert.equal(nextCalls, 3, 'captured handlers simply delegate after dispose')
})

test('internal guard exceptions fail open without touching the tool or step pipeline', async t => {
  const throwingRuntime = { managedPresetFor() { throw new Error('runtime unavailable') } }
  const broken = makeGuard(t, { runtime: throwingRuntime })
  const parent = makeAgent({ id: 'broken-parent', preset: 'relay-quality' })
  const pre = await runPre(broken.state, delegationExec(parent, { prompt: 'No tracking', callId: 'x1' }))
  assert.deepEqual(pre.result, { kind: 'allow' })
  assert.equal(pre.called, 1)
  const child = makeAgent({ id: 'broken-child', preset: 'relay-worker', origin: 'subagent' })
  const step = await runStep(broken.state, child)
  assert.deepEqual(step.result, { kind: 'enter' })
  assert.equal(step.called, 1)

  const normal = makeGuard(t)
  const healthyParent = makeAgent({ id: 'exception-parent', preset: 'relay-quality' })
  const badArgsExec = { name: 'relay_execute', callId: 'ex1', agent: healthyParent, arguments: {} }
  Object.defineProperty(badArgsExec.arguments, 'prompt', { enumerable: true, get() { throw new Error('prompt getter failed') } })
  const badArgs = await runPre(normal.state, badArgsExec)
  assert.deepEqual(badArgs.result, { kind: 'allow' })
  assert.equal(badArgs.called, 1)

  const postExec = delegationExec(healthyParent, { prompt: 'Post exceptional', callId: 'ex2' })
  assert.deepEqual((await runPre(normal.state, postExec)).result, { kind: 'allow' })
  const badResult = { content: [] }
  Object.defineProperty(badResult, 'isError', { enumerable: true, get() { throw new Error('result getter failed') } })
  const post = await runPost(normal.state, postExec, badResult)
  assert.deepEqual(post.result, { kind: 'accept' })
  assert.equal(post.called, 1, 'post-execute tracking failures never interrupt next')
})

test('stats exposes effective limits, live tracked/pending state, exact denial counts, and clears on reset/dispose', async t => {
  const { guard, state } = makeGuard(t, { limits: { subagentMaxSteps: 1, maxActiveChildrenPerParent: 1, duplicateWindowMs: 10000, pendingTtlMs: 5000 } })
  const initial = guard.stats()
  assert.deepEqual(initial.limits, { subagentMaxSteps: 1, maxActiveChildrenPerParent: 1, duplicateWindowMs: 10000, pendingTtlMs: 5000 })
  assert.deepEqual(initial.counts, { trackedChildren: 0, pendingDelegations: 0, budgetDenied: 0, duplicateDenied: 0, concurrencyDenied: 0 })
  const parent = makeAgent({ id: 'stats-parent', preset: 'relay-quality' })
  const child = makeAgent({ id: 'stats-child', preset: 'relay-worker', managedPreset: 'relay-worker', origin: 'subagent', parentSession: 'stats-parent' })
  const child2 = makeAgent({ id: 'stats-child-2', preset: 'relay-worker', managedPreset: 'relay-worker', origin: 'subagent', parentSession: 'stats-parent' })

  const rejected = await runStep(state, child, { kind: 'reject' })
  assert.equal(rejected.result.kind, 'reject')
  assert.equal(guard.stats().counts.budgetDenied, 0, 'ordinary downstream reject is not a budget denial')
  assert.equal(guard.stats().counts.trackedChildren, 0, 'reject rolls back the reserved step count')
  await runStep(state, child)
  assert.equal(guard.stats().counts.trackedChildren, 1)
  await assert.rejects(() => stepHandler(state)({ agent: child }, async () => ({ kind: 'enter' })), /步数预算已用尽/)
  assert.equal(guard.stats().counts.budgetDenied, 1, 'only exceeded step budget counts as budgetDenied')
  assert.equal(guard.stats().counts.trackedChildren, 1)

  const firstExec = delegationExec(parent, { prompt: 'Stats task one', callId: 's1' })
  assert.deepEqual((await runPre(state, firstExec)).result, { kind: 'allow' })
  assert.equal(guard.stats().counts.pendingDelegations, 1)
  const pendingDuplicate = await runPre(state, delegationExec(parent, { prompt: 'Stats task one', callId: 's2' }))
  assert.equal(pendingDuplicate.result.kind, 'deny')
  assert.equal(guard.stats().counts.duplicateDenied, 1, 'pending duplicate is counted exactly once')
  const concurrency = await runPre(state, delegationExec(parent, { prompt: 'Stats task two', callId: 's3' }))
  assert.equal(concurrency.result.kind, 'deny')
  assert.equal(guard.stats().counts.concurrencyDenied, 1, 'running/pending active child limit denial is counted')
  assert.equal(guard.stats().counts.duplicateDenied, 1)

  await runPost(state, firstExec, successResult())
  assert.equal(guard.stats().counts.pendingDelegations, 0)
  const historyDuplicate = await runPre(state, delegationExec(parent, { prompt: 'Stats task one', callId: 's4' }))
  assert.equal(historyDuplicate.result.kind, 'deny')
  assert.equal(guard.stats().counts.duplicateDenied, 2, 'historical duplicate is counted separately')
  const downstreamDeny = await runPre(state, delegationExec(parent, { prompt: 'Stats task three', callId: 's5' }), { kind: 'deny' })
  assert.equal(downstreamDeny.result.kind, 'deny')
  assert.deepEqual(guard.stats().counts, { trackedChildren: 1, pendingDelegations: 0, budgetDenied: 1, duplicateDenied: 2, concurrencyDenied: 1 },
    'normal downstream decisions never increment denial counters')
  const ordinaryReject = await runStep(state, child2, { kind: 'reject' })
  assert.equal(ordinaryReject.result.kind, 'reject')
  assert.deepEqual(guard.stats().counts, { trackedChildren: 1, pendingDelegations: 0, budgetDenied: 1, duplicateDenied: 2, concurrencyDenied: 1 })

  guard.resetStats()
  assert.deepEqual(guard.stats().counts, { trackedChildren: 1, pendingDelegations: 0, budgetDenied: 0, duplicateDenied: 0, concurrencyDenied: 0 })
  disposedHandler(state)({ agent: child })
  assert.equal(guard.stats().counts.trackedChildren, 0, 'agent disposal clears only that child live step state')
  await runStep(state, child2)
  await assert.rejects(() => stepHandler(state)({ agent: child2 }, async () => ({ kind: 'enter' })), /步数预算已用尽/)
  assert.deepEqual(guard.stats().counts, { trackedChildren: 1, pendingDelegations: 0, budgetDenied: 1, duplicateDenied: 0, concurrencyDenied: 0 })
  const snapshot = guard.stats()
  snapshot.counts.budgetDenied = 999
  snapshot.limits.subagentMaxSteps = 999
  assert.equal(guard.stats().counts.budgetDenied, 1, 'stats returns a detached snapshot')
  assert.equal(guard.stats().limits.subagentMaxSteps, 1)
  const text = JSON.stringify(guard.stats())
  assert.equal(text.includes('stats-child'), false, 'stats contains no agent ids')
  assert.equal(text.includes('Stats task'), false, 'stats contains no prompts')
  await guard.dispose()
  assert.deepEqual(guard.stats(), { limits: { subagentMaxSteps: 1, maxActiveChildrenPerParent: 1, duplicateWindowMs: 10000, pendingTtlMs: 5000 }, counts: { trackedChildren: 0, pendingDelegations: 0, budgetDenied: 0, duplicateDenied: 0, concurrencyDenied: 0 } })
})

test('parentSession string/id/sessionId forms normalize the same for advisory concurrency accounting', async t => {
  const { guard, state } = makeGuard(t, { limits: { maxActiveChildrenPerParent: 4, pendingTtlMs: 5000 } })
  const parent = makeAgent({ id: 'norm-parent', preset: 'relay-quality' })
  const running = (id, parentSession) => makeAgent({ id, preset: 'relay-worker', origin: 'subagent', parentSession, status: 'running' })
  state.agents.push(
    running('norm-child-1', { id: 'norm-parent' }),
    running('norm-child-2', { sessionId: 'norm-parent' }),
    running('norm-child-3', 'norm-parent'),
    running('norm-child-other', { id: 'other-parent' }),
  )
  const first = await runPre(state, delegationExec(parent, { prompt: 'Normalize one', callId: 'nm1' }))
  assert.deepEqual(first.result, { kind: 'allow' }, 'three active children counted through string/id/sessionId forms plus one pending stays below four')
  assert.equal(guard.stats().counts.pendingDelegations, 1)
  const second = await runPre(state, delegationExec(parent, { prompt: 'Normalize two', callId: 'nm2' }))
  assert.equal(second.result.kind, 'deny')
  assert.ok(second.result.reason.includes('并发上限'))
  assert.equal(guard.stats().counts.concurrencyDenied, 1)
  assert.equal(guard.stats().counts.duplicateDenied, 0)
})
