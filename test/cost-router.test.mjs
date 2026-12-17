import test from 'node:test'
import assert from 'node:assert/strict'

import {
  attach,
  chooseCandidate,
  createCostRouter,
  isPeakAt,
} from '../lib/cost-router.js'
import { runtime as createRelayRuntime } from '../lib/runtime.js'
import { buildConfig } from '../lib/store.js'
import { defaults as createDefaults } from '../lib/defaults.js'
import { createCostGuard } from '../lib/cost-guard.js'
import { createQuotaGuard } from '../lib/quota-guard.js'

const MONDAY_OFFPEAK = Date.UTC(2024, 0, 1, 13, 0) // Monday 13:00 UTC, outside 09:00-12:00
const MONDAY_PEAK = Date.UTC(2024, 0, 1, 10, 0)

function policy(overrides = {}) {
  return {
    enabled: true,
    timezone: 'UTC',
    peak: {
      weekdays: [1, 2, 3, 4, 5],
      windows: [{ start: '09:00', end: '12:00' }, { start: '14:00', end: '18:00' }],
      multiplier: 2,
      skipDates: ['2026-10-01'],
    },
    candidates: [
      { alias: 'cheapLow', tier: 1, price: 0.2, peakAware: false, route: { provider: 'p-reg', model: 'low' } },
      { alias: 'peakAware', tier: 3, price: 0.3, peakAware: true, route: { provider: 'p-reg', model: 'peak' } },
      { alias: 'tieA', tier: 3, price: 0.4, peakAware: false, route: { provider: 'p-reg', model: 'a' } },
      { alias: 'tieB', tier: 3, price: 0.4, peakAware: false, route: { provider: 'p-reg', model: 'b' } },
      { alias: 'unregistered', tier: 3, price: 0.01, peakAware: false, route: { provider: 'p-unreg', model: 'x' } },
      { alias: 'expensiveTier2', tier: 2, price: 0.1, peakAware: false, route: { provider: 'p-reg', model: 'exp' } },
    ],
    roleTiers: { executor: 3, helper: 1 },
    ...overrides,
  }
}

test('cost router exports and peak boundaries are left-closed/right-open with timezone, weekday and skipDates', () => {
  assert.equal(typeof createCostRouter, 'function')
  assert.equal(attach, createCostRouter)
  const base = policy()
  // Wednesday 2026-09-30 in UTC.
  const at = (hour, minute = 0, day = 30) => Date.UTC(2026, 8, day, hour, minute)
  assert.equal(isPeakAt(base, at(9, 0)), true, 'window start is inclusive')
  assert.equal(isPeakAt(base, at(9, 1)), true)
  assert.equal(isPeakAt(base, at(11, 59)), true)
  assert.equal(isPeakAt(base, at(12, 0)), false, 'window end is exclusive')
  assert.equal(isPeakAt(base, at(13, 59)), false)
  assert.equal(isPeakAt(base, at(14, 0)), true)
  assert.equal(isPeakAt(base, at(17, 59)), true)
  assert.equal(isPeakAt(base, at(18, 0)), false)
  const inOctober = (hour, minute = 0, day) => Date.UTC(2026, 9, day, hour, minute)
  assert.equal(isPeakAt(base, inOctober(10, 0, 3)), false, 'Saturday is not in weekdays')
  assert.equal(isPeakAt(base, inOctober(10, 0, 2)), true, 'Friday is in weekdays')
  assert.equal(isPeakAt(base, inOctober(10, 0, 1)), false, 'skipDates excludes 2026-10-01 Thursday')
  assert.equal(isPeakAt(policy({ peak: undefined }), at(10, 0)), false)
  assert.equal(isPeakAt(policy({ peak: { weekdays: [], windows: [], multiplier: 2 } }), at(10, 0)), false)
  assert.equal(isPeakAt(policy({ peak: { weekdays: [3], windows: [], multiplier: 2 } }), at(10, 0)), false)

  const ny = policy({ timezone: 'America/New_York' })
  const instant = Date.UTC(2026, 8, 30, 13, 30) // 09:30 EDT Wednesday
  assert.equal(isPeakAt(ny, instant), true)
  assert.equal(isPeakAt(policy({ timezone: 'Asia/Shanghai' }), instant), false, '21:30 in Shanghai is outside windows')
  assert.equal(isPeakAt(policy({ timezone: 'Asia/Shanghai' }), Date.UTC(2026, 8, 30, 1, 0)), true, '09:00 Shanghai')
  assert.throws(() => isPeakAt(policy({ timezone: 'Not/AZone' }), instant), RangeError)
})

test('chooseCandidate filters tier and registration, applies peakAware multiplier, and keeps candidate order on ties', () => {
  const providers = new Set(['p-reg'])
  const peak = Date.UTC(2026, 8, 30, 10, 0)
  const offpeak = Date.UTC(2026, 8, 30, 13, 0)
  const peakChoice = chooseCandidate(policy(), 'executor', providers, peak)
  assert.equal(peakChoice.alias, 'tieA')
  assert.equal(peakChoice.effective, 0.4)
  assert.deepEqual(peakChoice.route, { provider: 'p-reg', model: 'a' })
  const offpeakChoice = chooseCandidate(policy(), 'executor', providers, offpeak)
  assert.equal(offpeakChoice.alias, 'peakAware')
  assert.equal(offpeakChoice.effective, 0.3)
  assert.equal(peakChoice.price, 0.4, 'original configured price is preserved')
  assert.equal(peakChoice.peakAware, false)

  const helperChoice = chooseCandidate(policy(), 'helper', providers, peak)
  assert.equal(helperChoice.alias, 'expensiveTier2', 'helper default tier is 1, so tier 2 is eligible')
  assert.equal(helperChoice.effective, 0.1)

  const executorTier2 = policy({ roleTiers: { executor: 2, helper: 1 } })
  assert.equal(chooseCandidate(executorTier2, 'executor', providers, peak).alias, 'expensiveTier2')
  const helperTier3 = policy({ roleTiers: { executor: 3, helper: 3 } })
  assert.equal(chooseCandidate(helperTier3, 'helper', providers, peak).alias, 'tieA')
  const tieReversed = policy()
  tieReversed.candidates = [tieReversed.candidates[3], tieReversed.candidates[2]]
  assert.equal(chooseCandidate(tieReversed, 'executor', providers, peak).alias, 'tieB', 'equal prices keep candidate order')

  assert.equal(chooseCandidate(policy({ enabled: false }), 'executor', providers, peak), null)
  assert.equal(chooseCandidate(policy(), 'lead', providers, peak), null)
  assert.equal(chooseCandidate(policy(), 'executor', new Set(), peak), null, 'unregistered providers are skipped')
  assert.equal(chooseCandidate(policy({ timezone: 'Not/AZone' }), 'executor', providers, peak), null, 'invalid timezone fails safe')
  assert.equal(chooseCandidate(policy({ candidates: [] }), 'executor', providers, peak), null)
  const onlyUnregistered = policy({ candidates: [{ alias: 'u', tier: 3, price: 0, route: { provider: 'absent', model: 'm' } }] })
  assert.equal(chooseCandidate(onlyUnregistered, 'executor', providers, peak), null)
  const multiplierOne = policy({ peak: { weekdays: [3], windows: [{ start: '09:00', end: '12:00' }], multiplier: 1 } })
  assert.equal(chooseCandidate(multiplierOne, 'executor', providers, peak).alias, 'peakAware')
})

test('non-peakAware candidates stay constant and helper threshold includes all higher tiers', () => {
  const providers = new Set(['p-a', 'p-b'])
  const base = policy({
    peak: { weekdays: [1, 2, 3, 4, 5], windows: [{ start: '09:00', end: '18:00' }], multiplier: 3 },
    candidates: [
      { alias: 'steady', tier: 3, price: 0.25, peakAware: false, route: { provider: 'p-a', model: 'steady' } },
      { alias: 'peaky', tier: 3, price: 0.1, peakAware: true, route: { provider: 'p-b', model: 'peaky' } },
    ],
    roleTiers: { executor: 3, helper: 1 },
  })
  const mondayEarly = Date.UTC(2024, 0, 1, 8, 0) // Monday 08:00 UTC, outside 09:00-18:00
  assert.equal(chooseCandidate(base, 'executor', providers, mondayEarly).alias, 'peaky')
  assert.equal(chooseCandidate(base, 'executor', providers, MONDAY_PEAK).alias, 'steady', '0.1*3=0.3 > 0.25')
  assert.equal(chooseCandidate(base, 'helper', providers, MONDAY_PEAK).alias, 'steady')
})

function makeFakeAgent({ id, managedPreset = 'relay-quality', role = null, selection } = {}) {
  const state = { selection: selection ? { ...selection } : undefined, selected: [] }
  const agent = {
    id,
    managedPreset,
    role,
    memory: [],
    forgotten: 0,
    session: { header: { agentPreset: managedPreset } },
    model: {
      current: () => state.selection ? { ...state.selection } : undefined,
      select(next) { state.selection = { ...next }; state.selected.push({ ...next }) },
    },
  }
  return { agent, state }
}

function makeHarness(t, { initialPolicy, providers = ['p-a', 'p-b', 'p-c'] } = {}) {
  const state = { hooks: new Map() }
  const policyRef = { current: initialPolicy }
  const providerSet = new Set(providers)
  let listProviders = () => [...providerSet].map(id => ({ id }))
  const ctx = {
    get(key) { return key === 'llm' ? ctx.llm : this[key] },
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
    llm: { listProviders: () => listProviders() },
  }
  const runtime = {
    managedPresetFor: agent => agent && typeof agent.managedPreset === 'string' ? agent.managedPreset : null,
    costPolicy: () => policyRef.current ? JSON.parse(JSON.stringify(policyRef.current)) : null,
    schedulingRoleFor: agent => agent ? agent.role : null,
    rememberScheduledSlot: (agent, preset, slot) => { agent.memory.push({ preset, slot }); return true },
    forgetScheduledSlot: agent => { agent.forgotten += 1 },
  }
  const clock = { now: MONDAY_OFFPEAK }
  const router = createCostRouter(ctx, { runtime, now: () => clock.now })
  t.after(async () => { try { await router.dispose() } catch {} })
  return {
    ctx, state, policyRef, runtime, clock, router,
    setProviders(value) { providerSet.clear(); for (const id of value) providerSet.add(id) },
    setListProviders(fn) { listProviders = fn },
  }
}

function hookHandlers(state, event) {
  return (state.hooks.get(event) ?? []).map(entry => entry.handler)
}

async function fireEvent(state, event, payload) {
  for (const handler of [...hookHandlers(state, event)]) await handler(payload)
}

async function firePreStep(state, payload) {
  let index = 0
  const list = [...hookHandlers(state, 'agent/pre-step')]
  const next = () => {
    const handler = list[index]
    index += 1
    if (!handler) return { kind: 'enter' }
    return handler(payload, next)
  }
  return await next()
}

test('first creation selects the cheapest eligible candidate and supports executor/helper/tie behavior', async t => {
  const initial = policy({
    peak: undefined,
    candidates: [
      { alias: 'expensive', tier: 3, price: 0.9, route: { provider: 'p-a', model: 'expensive' } },
      { alias: 'tieFirst', tier: 3, price: 0.3, route: { provider: 'p-b', model: 'tie-first' } },
      { alias: 'tieSecond', tier: 3, price: 0.3, route: { provider: 'p-c', model: 'tie-second' } },
      { alias: 'lowTier', tier: 2, price: 0.01, route: { provider: 'p-a', model: 'low-tier' } },
    ],
  })
  const h = makeHarness(t, { initialPolicy: initial })
  const primary = { provider: 'p-a', model: 'primary' }
  const executor = makeFakeAgent({ id: 'exec', role: 'executor', selection: primary })
  await fireEvent(h.state, 'agent/created', { agent: executor.agent })
  assert.deepEqual(executor.state.selection, { provider: 'p-b', model: 'tie-first' })
  assert.deepEqual(executor.state.selected, [{ provider: 'p-b', model: 'tie-first' }])

  const helper = makeFakeAgent({ id: 'help', role: 'helper', selection: primary })
  await fireEvent(h.state, 'agent/created', { agent: helper.agent })
  assert.deepEqual(helper.state.selection, { provider: 'p-a', model: 'low-tier' }, 'helper default tier 1 accepts tier 2 and picks the cheaper price')

  const lead = makeFakeAgent({ id: 'lead', role: null, selection: primary })
  await fireEvent(h.state, 'agent/created', { agent: lead.agent })
  assert.equal(lead.state.selected.length, 0, 'lead/review roles are never scheduled')

  const external = makeFakeAgent({ id: 'external', managedPreset: null, role: 'executor', selection: primary })
  await fireEvent(h.state, 'agent/created', { agent: external.agent })
  assert.equal(external.state.selected.length, 0, 'non-managed sessions are never touched')
})

test('unregistered candidates are skipped and disabled/empty/no-provider policies leave selections unchanged', async t => {
  const initial = policy({
    peak: undefined,
    candidates: [
      { alias: 'missingProvider', tier: 3, price: 0.001, route: { provider: 'p-missing', model: 'cheap' } },
      { alias: 'registered', tier: 3, price: 0.5, route: { provider: 'p-b', model: 'registered' } },
    ],
  })
  const h = makeHarness(t, { initialPolicy: initial, providers: ['p-b'] })
  const primary = { provider: 'p-a', model: 'primary' }
  const agent = makeFakeAgent({ id: 'skip-unregistered', role: 'executor', selection: primary })
  await fireEvent(h.state, 'agent/created', { agent: agent.agent })
  assert.deepEqual(agent.state.selection, { provider: 'p-b', model: 'registered' })

  h.policyRef.current = { ...initial, enabled: false }
  const disabled = makeFakeAgent({ id: 'disabled', role: 'executor', selection: primary })
  await fireEvent(h.state, 'agent/created', { agent: disabled.agent })
  assert.equal(disabled.state.selected.length, 0)

  h.policyRef.current = { ...initial, candidates: [] }
  const empty = makeFakeAgent({ id: 'empty', role: 'executor', selection: primary })
  await fireEvent(h.state, 'agent/created', { agent: empty.agent })
  assert.equal(empty.state.selected.length, 0)

  h.policyRef.current = initial
  h.setProviders([])
  const unregistered = makeFakeAgent({ id: 'all-unregistered', role: 'executor', selection: primary })
  await fireEvent(h.state, 'agent/created', { agent: unregistered.agent })
  assert.deepEqual(unregistered.state.selection, primary)
  assert.equal(unregistered.state.selected.length, 0)

  h.setProviders(['p-a', 'p-b'])
  h.setListProviders(() => { throw new Error('llm unavailable') })
  const unavailable = makeFakeAgent({ id: 'llm-unavailable', role: 'executor', selection: primary })
  await fireEvent(h.state, 'agent/created', { agent: unavailable.agent })
  assert.equal(unavailable.state.selected.length, 0, 'provider lookup failures fail safe')

  h.setProviders(['p-a', 'p-b'])
  h.policyRef.current = { ...initial, timezone: 'Not/AZone' }
  const badTimezone = makeFakeAgent({ id: 'bad-timezone', role: 'executor', selection: primary })
  await fireEvent(h.state, 'agent/created', { agent: badTimezone.agent })
  assert.equal(badTimezone.state.selected.length, 0, 'invalid runtime timezone never schedules')
})

test('peak/off-peak reselection happens only while current equals lastManaged, switching both ways', async t => {
  const initial = policy({
    peak: { weekdays: [1, 2, 3, 4, 5], windows: [{ start: '09:00', end: '12:00' }], multiplier: 2 },
    candidates: [
      { alias: 'peakAwareCheap', tier: 3, price: 0.3, peakAware: true, route: { provider: 'p-a', model: 'peak-aware' } },
      { alias: 'steady', tier: 3, price: 0.5, peakAware: false, route: { provider: 'p-b', model: 'steady' } },
    ],
  })
  const h = makeHarness(t, { initialPolicy: initial })
  h.clock.now = MONDAY_OFFPEAK
  const { agent, state } = makeFakeAgent({ id: 'toggle', role: 'executor', selection: { provider: 'p-c', model: 'primary' } })
  await fireEvent(h.state, 'agent/created', { agent })
  assert.deepEqual(state.selection, { provider: 'p-a', model: 'peak-aware' })
  assert.equal(state.selected.length, 1)

  // Stable off-peak period: consecutive pre-steps must not keep re-selecting the same winner.
  for (let index = 0; index < 4; index += 1) await firePreStep(h.state, { agent })
  assert.deepEqual(state.selection, { provider: 'p-a', model: 'peak-aware' })
  assert.equal(state.selected.length, 1, 'stable off-peak pre-steps do not repeat model.select')

  h.clock.now = MONDAY_PEAK
  await fireEvent(h.state, 'agent/status', { agent, status: 'idle' })
  assert.equal(state.selected.length, 1, 'idle status does not trigger scheduling')
  await fireEvent(h.state, 'agent/status', { agent, status: 'running' })
  assert.deepEqual(state.selection, { provider: 'p-b', model: 'steady' }, 'peak makes peakAware candidate more expensive')
  assert.equal(state.selected.length, 2)

  // Peak -> off-peak -> peak transitions after a switch must stay quiet until the price winner changes.
  for (let index = 0; index < 3; index += 1) await firePreStep(h.state, { agent })
  await fireEvent(h.state, 'agent/status', { agent, status: 'running' })
  assert.deepEqual(state.selection, { provider: 'p-b', model: 'steady' })
  assert.equal(state.selected.length, 2, 'stable peak triggers do not repeat model.select')

  h.clock.now = MONDAY_OFFPEAK
  await firePreStep(h.state, { agent })
  assert.deepEqual(state.selection, { provider: 'p-a', model: 'peak-aware' }, 'off-peak switches back to the cheaper peakAware candidate')
  assert.equal(state.selected.length, 3)
  for (let index = 0; index < 3; index += 1) await firePreStep(h.state, { agent })
  await fireEvent(h.state, 'agent/status', { agent, status: 'running' })
  assert.equal(state.selected.length, 3, 'the off-peak switch happens exactly once until peak returns')

  h.clock.now = MONDAY_PEAK
  await firePreStep(h.state, { agent })
  assert.deepEqual(state.selection, { provider: 'p-b', model: 'steady' })
  assert.equal(state.selected.length, 4, 'the second peak transition selects once')
  await firePreStep(h.state, { agent })
  assert.equal(state.selected.length, 4, 'repeated peak pre-step does not select again')
})

test('a winner equal to the current selection is not re-selected, yet still records lastManaged and worker slot memory', async t => {
  const initial = policy({
    peak: undefined,
    candidates: [
      { alias: 'tieFirst', tier: 3, price: 0.3, route: { provider: 'p-b', model: 'tie-first' } },
      { alias: 'tieSecond', tier: 3, price: 0.3, route: { provider: 'p-c', model: 'tie-second' } },
    ],
  })
  const h = makeHarness(t, { initialPolicy: initial })
  const alreadyCheapest = { provider: 'p-b', model: 'tie-first' }
  const { agent, state } = makeFakeAgent({ id: 'same-winner', role: 'executor', selection: alreadyCheapest })
  await fireEvent(h.state, 'agent/created', { agent })
  assert.deepEqual(state.selection, alreadyCheapest)
  assert.equal(state.selected.length, 0, 'created does not call select when the chosen tie winner equals the current selection')
  for (let index = 0; index < 4; index += 1) await firePreStep(h.state, { agent })
  assert.equal(state.selected.length, 0, 'stable pre-steps do not select the same tie winner again')

  // lastManaged was still recorded on creation: a policy change can now select on the next pre-step exactly once.
  h.policyRef.current = {
    ...initial,
    candidates: [
      { alias: 'tieSecond', tier: 3, price: 0.2, route: { provider: 'p-c', model: 'tie-second' } },
      { alias: 'tieFirst', tier: 3, price: 0.3, route: { provider: 'p-b', model: 'tie-first' } },
    ],
  }
  await firePreStep(h.state, { agent })
  assert.deepEqual(state.selection, { provider: 'p-c', model: 'tie-second' })
  assert.equal(state.selected.length, 1)
  await firePreStep(h.state, { agent })
  assert.equal(state.selected.length, 1, 'new winner is also selected only once while it stays cheapest')

  // A relay worker whose scheduled winner already equals current still gets its remembered slot.
  const worker = makeFakeAgent({ id: 'same-winner-worker', managedPreset: 'relay-worker', role: 'helper', selection: state.selection })
  await fireEvent(h.state, 'agent/created', { agent: worker.agent })
  assert.deepEqual(worker.agent.memory, [{ preset: 'relay-worker', slot: 'helper' }])
  assert.equal(worker.state.selected.length, 0)
})

test('select failure leaves lastManaged and worker slot memory untouched', async t => {
  const initial = policy({
    peak: undefined,
    candidates: [{ alias: 'win', tier: 3, price: 0.1, route: { provider: 'p-a', model: 'win' } }],
  })
  const h = makeHarness(t, { initialPolicy: initial })
  const { agent, state } = makeFakeAgent({ id: 'select-fails', managedPreset: 'relay-worker', role: 'helper', selection: { provider: 'p-b', model: 'primary' } })
  const originalSelect = agent.model.select
  agent.model.select = () => { throw new Error('select failed') }
  await fireEvent(h.state, 'agent/created', { agent })
  assert.equal(state.selected.length, 0)
  assert.deepEqual(agent.memory, [], 'failed select does not remember a worker slot')
  agent.model.select = originalSelect
  await fireEvent(h.state, 'agent/status', { agent, status: 'running' })
  await firePreStep(h.state, { agent })
  assert.equal(state.selected.length, 0, 'no lastManaged record was written by the failed select, so status/pre-step stay out')
  assert.deepEqual(agent.memory, [])
})

test('manual selections and quota-style fallbacks are not taken back', async t => {
  const initial = policy({
    peak: undefined,
    candidates: [
      { alias: 'scheduled', tier: 3, price: 0.1, route: { provider: 'p-a', model: 'scheduled' } },
      { alias: 'other', tier: 3, price: 0.2, route: { provider: 'p-b', model: 'other' } },
    ],
  })
  const h = makeHarness(t, { initialPolicy: initial })
  const { agent, state } = makeFakeAgent({ id: 'manual', role: 'executor', selection: { provider: 'p-c', model: 'primary' } })
  await fireEvent(h.state, 'agent/created', { agent })
  assert.deepEqual(state.selection, { provider: 'p-a', model: 'scheduled' })
  const countAfterSchedule = state.selected.length

  state.selection = { provider: 'p-b', model: 'manual-quota-fallback' }
  await fireEvent(h.state, 'agent/status', { agent, status: 'running' })
  await firePreStep(h.state, { agent })
  assert.deepEqual(state.selection, { provider: 'p-b', model: 'manual-quota-fallback' })
  assert.equal(state.selected.length, countAfterSchedule, 'router never calls select when current differs from lastManaged')

  // Policy changes only apply to sessions still governed by the router's lastManaged selection.
  const h2 = makeHarness(t, { initialPolicy: initial })
  const managed = makeFakeAgent({ id: 'policy-change', role: 'executor', selection: { provider: 'p-c', model: 'primary' } })
  await fireEvent(h2.state, 'agent/created', { agent: managed.agent })
  assert.deepEqual(managed.state.selection, { provider: 'p-a', model: 'scheduled' })
  h2.policyRef.current = {
    ...initial,
    candidates: [{ alias: 'newCheapest', tier: 3, price: 0.01, route: { provider: 'p-b', model: 'new-cheapest' } }, ...initial.candidates],
  }
  await fireEvent(h2.state, 'agent/status', { agent: managed.agent, status: 'running' })
  assert.deepEqual(managed.state.selection, { provider: 'p-b', model: 'new-cheapest' }, 'policy change reselects on next trigger')
  h2.policyRef.current = { ...h2.policyRef.current, enabled: false }
  await fireEvent(h2.state, 'agent/status', { agent: managed.agent, status: 'running' })
  assert.deepEqual(managed.state.selection, { provider: 'p-b', model: 'new-cheapest' }, 'disabled policy does not change the current model')
  h2.policyRef.current = { ...h2.policyRef.current, enabled: true, candidates: [] }
  await fireEvent(h2.state, 'agent/status', { agent: managed.agent, status: 'running' })
  assert.deepEqual(managed.state.selection, { provider: 'p-b', model: 'new-cheapest' }, 'no candidate does not change the current model')
  h2.policyRef.current = {
    ...h2.policyRef.current,
    candidates: [{ alias: 'recovered', tier: 3, price: 0.05, route: { provider: 'p-a', model: 'recovered' } }],
  }
  await fireEvent(h2.state, 'agent/status', { agent: managed.agent, status: 'running' })
  assert.deepEqual(managed.state.selection, { provider: 'p-a', model: 'recovered' }, 'lastManaged keeps governing when candidates return')
})

test('worker scheduling role memory is recorded and cleared on agent disposal and router dispose', async t => {
  const initial = policy({
    peak: undefined,
    candidates: [{ alias: 'win', tier: 3, price: 0.1, route: { provider: 'p-a', model: 'win' } }],
  })
  const h = makeHarness(t, { initialPolicy: initial })
  const { agent, state } = makeFakeAgent({
    id: 'worker-role',
    managedPreset: 'relay-worker',
    role: 'helper',
    selection: { provider: 'p-b', model: 'primary' },
  })
  await fireEvent(h.state, 'agent/created', { agent })
  assert.deepEqual(state.selection, { provider: 'p-a', model: 'win' })
  assert.deepEqual(agent.memory, [{ preset: 'relay-worker', slot: 'helper' }])

  const before = state.selected.length
  await fireEvent(h.state, 'agent/disposed', { agent })
  assert.equal(agent.forgotten, 1)
  await fireEvent(h.state, 'agent/status', { agent, status: 'running' })
  assert.equal(state.selected.length, before, 'disposed agent lastManaged record is cleared')

  const second = makeFakeAgent({ id: 'worker-dispose', managedPreset: 'relay-worker', role: 'executor', selection: { provider: 'p-b', model: 'primary' } })
  await fireEvent(h.state, 'agent/created', { agent: second.agent })
  assert.equal(second.agent.memory.length, 1)
  const savedHandler = hookHandlers(h.state, 'agent/status')[0]
  await h.router.dispose()
  assert.equal(h.state.hooks.size, 0, 'dispose removes all router listeners')
  assert.equal(second.agent.forgotten, 1, 'dispose clears remembered slots for tracked agents')
  let nextCalls = 0
  savedHandler({ agent: second.agent, status: 'running' })
  assert.equal(second.state.selected.length, 1)
  assert.equal(nextCalls, 0)
})

function makeRuntimeCtx({ providers = ['magpie-responses', 'deepseek-account'] } = {}) {
  const state = { hooks: new Map(), agents: [], presets: new Map(), commands: new Map(), guarded: new Set(), providers: new Set(providers) }
  const ctx = {
    _state: state,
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
    effect(fn) { const off = typeof fn === 'function' ? fn() : undefined; return typeof off === 'function' ? off : () => {} },
    agentPresets: {
      async register(definition) {
        if (state.presets.has(definition.id)) throw new Error('duplicate preset ' + definition.id)
        state.presets.set(definition.id, definition)
        return () => { state.presets.delete(definition.id) }
      },
      async list() {
        return [...state.presets.values()].map(definition => ({ id: definition.id, name: definition.name, description: definition.description, order: definition.order }))
      },
      composedPreset(agentCtx) { return agentCtx ? agentCtx.presetId : undefined },
      presetForSession(session) { return session && session.header ? session.header.agentPreset : undefined },
    },
    agents: { list: () => state.agents, get: id => state.agents.find(agent => agent.id === id) },
    tools: {
      guard(fn) { state.guarded.add(fn); return () => state.guarded.delete(fn) },
      register() { return () => {} },
    },
    commands: {
      register(command) { state.commands.set(command.name, command); return () => state.commands.delete(command.name) },
      find(_agent, name) { return state.commands.get(name) },
    },
    llm: { listProviders: () => [...state.providers].map(id => ({ id })) },
  }
  return { ctx, state }
}

function createRealAgent(ctx, { id, preset, selection, parentSession, origin }) {
  const state = { selection: selection ? { ...selection } : undefined, events: [], selected: [] }
  const header = { agentPreset: preset }
  if (parentSession !== undefined) header.parentSession = parentSession
  if (origin !== undefined) header.origin = origin
  const agent = {
    id,
    status: 'idle',
    ctx: { presetId: preset },
    session: {
      header,
      snapshotEvents: () => state.events,
      requestHeader: () => ({ config: state.selection }),
    },
    model: {
      current: () => state.selection ? { ...state.selection } : undefined,
      select(next) {
        state.selection = { ...next }
        state.selected.push({ ...next })
        state.events.push({ type: 'model/selection', data: { ...next } })
      },
    },
  }
  ctx._state.agents.push(agent)
  return { agent, state }
}

test('real runtime maps relay-worker executor/helper slots and remembered scheduling keeps quota fallback chains correct', async t => {
  const config = {
    version: 1,
    models: {
      analyst: { provider: 'magpie-responses', model: 'codex/gpt-6.3-astra', reasoningEffort: 'high' },
      worker: { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' },
      helper: { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'low' },
    },
    modes: {
      pilot: {
        name: 'Pilot',
        role: 'execute',
        primary: 'worker',
        executor: 'analyst',
        executorBackups: ['worker'],
        helper: 'helper',
        helperBackups: ['analyst'],
      },
    },
    costScheduler: {
      timezone: 'UTC',
      candidates: [
        { alias: 'analyst', tier: 3, price: 0.5 },
        { alias: 'helper', tier: 3, price: 0.01 },
        { alias: 'worker', tier: 1, price: 0.001 },
      ],
    },
  }
  const { ctx, state } = makeRuntimeCtx()
  const rt = createRelayRuntime(ctx)
  const built = buildConfig(config)
  await rt.publish(built, true)
  t.after(async () => { try { await rt.dispose() } catch {} })
  const livePolicy = rt.costPolicy()
  assert.equal(livePolicy.candidates.length, 3)
  assert.deepEqual(livePolicy.candidates[0].route, config.models.analyst)
  livePolicy.candidates.length = 0
  assert.equal(rt.costPolicy().candidates.length, 3, 'costPolicy returns clones and live state is retained')
  const router = createCostRouter(ctx, { runtime: rt, now: () => MONDAY_OFFPEAK })
  t.after(async () => { try { await router.dispose() } catch {} })

  const parent = createRealAgent(ctx, { id: 'pilot-parent', preset: 'relay-pilot', selection: config.models.worker })
  await fireEvent(state, 'agent/created', { agent: parent.agent })
  assert.deepEqual(parent.state.selection, config.models.helper, 'execute main agent is scheduled as executor (tier>=3 picks helper alias)')

  const workerExec = createRealAgent(ctx, { id: 'worker-exec', preset: 'relay-worker', selection: config.models.analyst, parentSession: 'pilot-parent', origin: 'subagent' })
  await fireEvent(state, 'agent/created', { agent: workerExec.agent })
  assert.deepEqual(workerExec.state.selection, config.models.helper, 'relay_execute worker is scheduled as executor')
  assert.equal(rt.schedulingRoleFor(workerExec.agent, workerExec.state.selection), 'executor', 'remembered slot survives a scheduled candidate outside the original chain')
  const execChain = rt.fallbackChainFor(workerExec.agent, workerExec.state.selection)
  assert.equal(execChain.slot, 'executor')
  assert.deepEqual(execChain.chain, [config.models.analyst, config.models.worker])

  const workerHelper = createRealAgent(ctx, { id: 'worker-helper', preset: 'relay-worker', selection: config.models.helper, parentSession: 'pilot-parent', origin: 'subagent' })
  await fireEvent(state, 'agent/created', { agent: workerHelper.agent })
  assert.deepEqual(workerHelper.state.selection, config.models.worker, 'relay_quick worker is scheduled as helper (tier>=1 picks the cheapest worker alias)')
  assert.equal(rt.schedulingRoleFor(workerHelper.agent, workerHelper.state.selection), 'helper')
  const helperChain = rt.fallbackChainFor(workerHelper.agent, workerHelper.state.selection)
  assert.equal(helperChain.slot, 'helper', 'remembered helper slot wins even though the scheduled route equals the executor backup route')
  assert.deepEqual(helperChain.chain, [config.models.helper, config.models.analyst])

  const critic = createRealAgent(ctx, { id: 'critic-child', preset: 'relay-critic', selection: config.models.analyst, parentSession: 'pilot-parent', origin: 'subagent' })
  await fireEvent(state, 'agent/created', { agent: critic.agent })
  assert.deepEqual(critic.state.selection, config.models.analyst, 'relay-critic is never scheduled')
  assert.equal(rt.schedulingRoleFor(critic.agent, critic.state.selection), null)

  // Clearing the runtime memory falls back to selection-based mapping (current helper route matches relay_quick).
  rt.forgetScheduledSlot(workerHelper.agent)
  const remapped = rt.fallbackChainFor(workerHelper.agent, config.models.worker)
  assert.equal(remapped.slot, 'executor', 'without memory the scheduled worker route would be misclassified through the executor backup chain')
})

test('real runtime listener order lets quota guard fall back after scheduling and prevents the cost router from taking it back', async t => {
  const config = createDefaults()
  config.costScheduler = {
    timezone: 'UTC',
    candidates: [
      { alias: 'analyst', tier: 3, price: 0.1 },
      { alias: 'worker', tier: 3, price: 0.9 },
    ],
  }
  const { ctx, state } = makeRuntimeCtx()
  const rt = createRelayRuntime(ctx)
  const built = buildConfig(config)
  await rt.publish(built, true)
  const quotaState = {
    text: JSON.stringify({
      'codex/account@example.invalid': {
        quota: {
          provider: 'codex',
          windows: [{ name: '5 hours', used: 95 }, { name: '7 days', used: 20 }],
        },
      },
    }),
  }
  const settings = { enabled: true, reserve5hPercent: 5, reserve7dPercent: 5, quotasPath: 'unused-quotas.json' }
  const fakeStore = {
    view: () => ({ settings, revision: 'r', canSave: true, issue: '' }),
    async save() {},
    async close() {},
  }
  const costGuard = createCostGuard(ctx, { runtime: rt, now: () => MONDAY_OFFPEAK })
  const router = createCostRouter(ctx, { runtime: rt, now: () => MONDAY_OFFPEAK })
  const quotaGuard = await createQuotaGuard(ctx, {
    runtime: rt,
    store: fakeStore,
    readText: () => quotaState.text,
    timers: { setInterval() { return { unref() {} } }, clearInterval() {} },
    pollMs: 0,
    now: () => MONDAY_OFFPEAK,
  })
  t.after(async () => {
    try { await router.dispose() } catch {}
    try { await costGuard.dispose() } catch {}
    try { await quotaGuard.dispose() } catch {}
    try { await rt.dispose() } catch {}
  })

  const parent = createRealAgent(ctx, { id: 'ordered-parent', preset: 'relay-fast' })
  await fireEvent(state, 'agent/created', { agent: parent.agent })
  assert.deepEqual(parent.state.selection, { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' },
    'guard.js binds worker, cost router selects cheapest analyst, then quota guard falls back from exhausted Magpie codex')
  const selectedAfterCreated = parent.state.selected.map(item => JSON.stringify(item))
  assert.ok(selectedAfterCreated.includes(JSON.stringify(config.models.analyst)), 'scheduler selection happened before quota fallback')

  quotaState.text = JSON.stringify({
    'codex/account@example.invalid': {
      quota: {
        provider: 'codex',
        windows: [{ name: '5 hours', used: 0 }, { name: '7 days', used: 20 }],
      },
    },
  })
  await fireEvent(state, 'agent/status', { agent: parent.agent, status: 'running' })
  assert.deepEqual(parent.state.selection, { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' },
    'after quota fallback the router does not steal the session back even when quota pressure clears')
  const selectionsAfterStatus = parent.state.selected.filter(item => item.provider === 'magpie-responses' && item.model === 'codex/gpt-6.3-astra')
  assert.equal(selectionsAfterStatus.length, 1, 'router did not re-select the scheduled Magpie route after quota fallback')
})
