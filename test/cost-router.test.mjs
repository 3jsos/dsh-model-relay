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
import { createQuotaGuard, GUARD_RESTORE_STABLE_MS } from '../lib/quota-guard.js'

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
    roleTiers: { executor: 3, helper: 1 },
    ...overrides,
  }
}

function standardCandidates() {
  return [
    { alias: 'cheapLow', tier: 1, price: 0.2, peakAware: false, route: { provider: 'p-reg', model: 'low' } },
    { alias: 'peakAware', tier: 3, price: 0.3, peakAware: true, route: { provider: 'p-reg', model: 'peak' } },
    { alias: 'tieA', tier: 3, price: 0.4, peakAware: false, route: { provider: 'p-reg', model: 'a' } },
    { alias: 'tieB', tier: 3, price: 0.4, peakAware: false, route: { provider: 'p-reg', model: 'b' } },
    { alias: 'unregistered', tier: 3, price: 0.01, peakAware: false, route: { provider: 'p-unreg', model: 'x' } },
    { alias: 'expensiveTier2', tier: 2, price: 0.1, peakAware: false, route: { provider: 'p-reg', model: 'exp' } },
  ]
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

test('chooseCandidate filters role candidates by tier, registration and price, applies peakAware, and keeps candidate order on ties', () => {
  const providers = new Set(['p-reg'])
  const peak = Date.UTC(2026, 8, 30, 10, 0)
  const offpeak = Date.UTC(2026, 8, 30, 13, 0)
  const candidates = standardCandidates()
  const peakChoice = chooseCandidate(policy(), 'executor', candidates, providers, peak)
  assert.equal(peakChoice.alias, 'tieA')
  assert.equal(peakChoice.effective, 0.4)
  assert.deepEqual(peakChoice.route, { provider: 'p-reg', model: 'a' })
  const offpeakChoice = chooseCandidate(policy(), 'executor', candidates, providers, offpeak)
  assert.equal(offpeakChoice.alias, 'peakAware')
  assert.equal(offpeakChoice.effective, 0.3)
  assert.equal(peakChoice.price, 0.4, 'original configured price is preserved')
  assert.equal(peakChoice.peakAware, false)

  const helperChoice = chooseCandidate(policy(), 'helper', candidates, providers, peak)
  assert.equal(helperChoice.alias, 'expensiveTier2', 'helper default tier is 1, so tier 2 is eligible')
  assert.equal(helperChoice.effective, 0.1)

  const executorTier2 = policy({ roleTiers: { executor: 2, helper: 1 } })
  assert.equal(chooseCandidate(executorTier2, 'executor', candidates, providers, peak).alias, 'expensiveTier2')
  const helperTier3 = policy({ roleTiers: { executor: 3, helper: 3 } })
  assert.equal(chooseCandidate(helperTier3, 'helper', candidates, providers, peak).alias, 'tieA')
  assert.equal(chooseCandidate(policy(), 'executor', [candidates[3], candidates[2]], providers, peak).alias, 'tieB', 'equal prices keep candidate order')

  assert.equal(chooseCandidate(policy({ enabled: false }), 'executor', candidates, providers, peak), null)
  assert.equal(chooseCandidate(policy(), 'lead', candidates, providers, peak), null)
  assert.equal(chooseCandidate(policy(), 'executor', candidates, new Set(), peak), null, 'unregistered providers are skipped')
  assert.equal(chooseCandidate(policy({ timezone: 'Not/AZone' }), 'executor', candidates, providers, peak), null, 'invalid timezone fails safe')
  assert.equal(chooseCandidate(policy(), 'executor', [], providers, peak), null, 'no candidates means no selection')
  const onlyUnregistered = [{ alias: 'u', tier: 3, price: 0, route: { provider: 'absent', model: 'm' } }]
  assert.equal(chooseCandidate(policy(), 'executor', onlyUnregistered, providers, peak), null)
  const multiplierOne = policy({ peak: { weekdays: [3], windows: [{ start: '09:00', end: '12:00' }], multiplier: 1 } })
  assert.equal(chooseCandidate(multiplierOne, 'executor', candidates, providers, peak).alias, 'peakAware')

  // price omitted or invalid is not treated as zero: those candidates remain fallback-only.
  const missingPrice = [
    { alias: 'noPrice', tier: 3, route: { provider: 'p-reg', model: 'free-guess' } },
    { alias: 'priced', tier: 3, price: 0.9, route: { provider: 'p-reg', model: 'priced' } },
  ]
  assert.equal(chooseCandidate(policy(), 'executor', missingPrice, providers, peak).alias, 'priced')
  const allMissing = [{ alias: 'noPrice', tier: 3, route: { provider: 'p-reg', model: 'free-guess' } }]
  assert.equal(chooseCandidate(policy(), 'executor', allMissing, providers, peak), null)
  assert.equal(chooseCandidate(policy(), 'executor', [{ ...missingPrice[1], price: -1 }], providers, peak), null)
  assert.equal(chooseCandidate(policy(), 'executor', [{ ...missingPrice[1], price: Number.NaN }], providers, peak), null)
  assert.equal(chooseCandidate(policy(), 'executor', [{ ...missingPrice[1], tier: 2 }], providers, peak), null)
})

test('non-peakAware candidates stay constant and helper threshold includes all higher tiers', () => {
  const providers = new Set(['p-a', 'p-b'])
  const candidates = [
    { alias: 'steady', tier: 3, price: 0.25, peakAware: false, route: { provider: 'p-a', model: 'steady' } },
    { alias: 'peaky', tier: 3, price: 0.1, peakAware: true, route: { provider: 'p-b', model: 'peaky' } },
  ]
  const base = policy({
    peak: { weekdays: [1, 2, 3, 4, 5], windows: [{ start: '09:00', end: '18:00' }], multiplier: 3 },
    roleTiers: { executor: 3, helper: 1 },
  })
  const mondayEarly = Date.UTC(2024, 0, 1, 8, 0) // Monday 08:00 UTC, outside 09:00-18:00
  assert.equal(chooseCandidate(base, 'executor', candidates, providers, mondayEarly).alias, 'peaky')
  assert.equal(chooseCandidate(base, 'executor', candidates, providers, MONDAY_PEAK).alias, 'steady', '0.1*3=0.3 > 0.25')
  assert.equal(chooseCandidate(base, 'helper', candidates, providers, MONDAY_PEAK).alias, 'steady')
})

function makeFakeAgent({ id, managedPreset = 'relay-quality', role = null, selection, candidateList } = {}) {
  const state = { selection: selection ? { ...selection } : undefined, selected: [], events: [] }
  const agent = {
    id,
    managedPreset,
    role,
    candidateList,
    memory: [],
    forgotten: 0,
    session: { header: { agentPreset: managedPreset }, snapshotEvents: () => state.events },
    model: {
      current: () => state.selection ? { ...state.selection } : undefined,
      select(next) {
        state.selection = { ...next }
        state.selected.push({ ...next })
        state.events.push({ type: 'model/selection', data: { ...next } })
      },
    },
  }
  return { agent, state }
}

function makeHarness(t, { initialPolicy, providers = ['p-a', 'p-b', 'p-c'], candidates = [], helperCandidates = candidates } = {}) {
  const state = { hooks: new Map() }
  const policyRef = { current: initialPolicy }
  const providerSet = new Set(providers)
  let executorCandidates = candidates
  let helperRoleCandidates = helperCandidates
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
    costCandidatesFor: agent => {
      if (!agent || !agent.role) return null
      const list = agent.candidateList !== undefined
        ? agent.candidateList
        : agent.role === 'executor' ? executorCandidates : agent.role === 'helper' ? helperRoleCandidates : null
      return list ? JSON.parse(JSON.stringify(list)) : null
    },
    rememberScheduledSlot: (agent, preset, slot) => { agent.memory.push({ preset, slot }); return true },
    forgetScheduledSlot: agent => { agent.forgotten += 1 },
  }
  const clock = { now: MONDAY_OFFPEAK }
  const router = createCostRouter(ctx, { runtime, now: () => clock.now })
  t.after(async () => { try { await router.dispose() } catch {} })
  return {
    ctx, state, policyRef, runtime, clock, router,
    setCandidates(value) { executorCandidates = value; helperRoleCandidates = value },
    setRoleCandidates(value) { executorCandidates = value.executor ?? []; helperRoleCandidates = value.helper ?? [] },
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

test('first creation selects the cheapest priced candidate only within the role alias list; executor and helper lists do not mix', async t => {
  const initial = policy({ peak: undefined })
  const executorCandidates = [
    { alias: 'execExpensive', tier: 3, price: 0.9, route: { provider: 'p-a', model: 'expensive' } },
    { alias: 'execTieFirst', tier: 3, price: 0.3, route: { provider: 'p-b', model: 'tie-first' } },
    { alias: 'execTieSecond', tier: 3, price: 0.3, route: { provider: 'p-c', model: 'tie-second' } },
    { alias: 'execLowTier', tier: 2, price: 0.01, route: { provider: 'p-a', model: 'low-tier' } },
  ]
  const helperCandidates = [
    { alias: 'helperCheapest', tier: 1, price: 0.001, route: { provider: 'p-c', model: 'helper-cheapest' } },
    { alias: 'helperOther', tier: 2, price: 0.02, route: { provider: 'p-b', model: 'helper-other' } },
  ]
  const h = makeHarness(t, { initialPolicy: initial, candidates: executorCandidates, helperCandidates })
  const primary = { provider: 'p-a', model: 'primary' }
  const executor = makeFakeAgent({ id: 'exec', role: 'executor', selection: primary })
  await fireEvent(h.state, 'agent/created', { agent: executor.agent })
  assert.deepEqual(executor.state.selection, { provider: 'p-b', model: 'tie-first' })
  assert.deepEqual(executor.state.selected, [{ provider: 'p-b', model: 'tie-first' }], 'executor uses its own alias candidates only')

  const helper = makeFakeAgent({ id: 'help', role: 'helper', selection: primary })
  await fireEvent(h.state, 'agent/created', { agent: helper.agent })
  assert.deepEqual(helper.state.selection, { provider: 'p-c', model: 'helper-cheapest' }, 'helper uses its own alias candidates, not executor candidates')
  assert.equal(helper.state.selected.length, 1)

  const lead = makeFakeAgent({ id: 'lead', role: null, selection: primary })
  await fireEvent(h.state, 'agent/created', { agent: lead.agent })
  assert.equal(lead.state.selected.length, 0, 'lead/review roles are never scheduled')

  const external = makeFakeAgent({ id: 'external', managedPreset: null, role: 'executor', selection: primary })
  await fireEvent(h.state, 'agent/created', { agent: external.agent })
  assert.equal(external.state.selected.length, 0, 'non-managed sessions are never touched')

  const missingRuntimeCandidates = makeFakeAgent({ id: 'no-runtime-list', role: 'executor', selection: primary, candidateList: null })
  await fireEvent(h.state, 'agent/created', { agent: missingRuntimeCandidates.agent })
  assert.equal(missingRuntimeCandidates.state.selected.length, 0, 'no role candidate metadata means no scheduling')
})

test('unregistered candidates, missing prices, disabled/empty policies and provider failures leave selections unchanged', async t => {
  const initial = policy({ peak: undefined })
  const candidates = [
    { alias: 'missingProvider', tier: 3, price: 0.001, route: { provider: 'p-missing', model: 'cheap' } },
    { alias: 'noPrice', tier: 3, route: { provider: 'p-b', model: 'no-price' } },
    { alias: 'registered', tier: 3, price: 0.5, route: { provider: 'p-b', model: 'registered' } },
  ]
  const h = makeHarness(t, { initialPolicy: initial, candidates, providers: ['p-b'] })
  const primary = { provider: 'p-a', model: 'primary' }
  const agent = makeFakeAgent({ id: 'skip-unregistered', role: 'executor', selection: primary })
  await fireEvent(h.state, 'agent/created', { agent: agent.agent })
  assert.deepEqual(agent.state.selection, { provider: 'p-b', model: 'registered' }, 'unregistered provider and missing price are skipped')

  h.policyRef.current = { ...initial, enabled: false }
  const disabled = makeFakeAgent({ id: 'disabled', role: 'executor', selection: primary })
  await fireEvent(h.state, 'agent/created', { agent: disabled.agent })
  assert.equal(disabled.state.selected.length, 0)

  h.policyRef.current = initial
  h.setCandidates([])
  const empty = makeFakeAgent({ id: 'empty', role: 'executor', selection: primary })
  await fireEvent(h.state, 'agent/created', { agent: empty.agent })
  assert.equal(empty.state.selected.length, 0, 'no candidate metadata means no selection')

  h.setCandidates(candidates)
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

  h.setListProviders(() => [...['p-a', 'p-b']].map(id => ({ id })))
  h.policyRef.current = { ...initial, timezone: 'Not/AZone' }
  const badTimezone = makeFakeAgent({ id: 'bad-timezone', role: 'executor', selection: primary })
  await fireEvent(h.state, 'agent/created', { agent: badTimezone.agent })
  assert.equal(badTimezone.state.selected.length, 0, 'invalid runtime timezone never schedules')

  h.policyRef.current = initial
  const allPriceless = makeFakeAgent({ id: 'all-priceless', role: 'executor', selection: primary, candidateList: [
    { alias: 'a', tier: 3, route: { provider: 'p-a', model: 'a' } },
    { alias: 'b', tier: 3, route: { provider: 'p-b', model: 'b' } },
  ] })
  await fireEvent(h.state, 'agent/created', { agent: allPriceless.agent })
  assert.deepEqual(allPriceless.state.selection, primary, 'all prices missing leaves the configured primary untouched')
  assert.equal(allPriceless.state.selected.length, 0)
})

test('peak/off-peak reselection happens only while current equals lastManaged, switching both ways and only once per change', async t => {
  const initial = policy({
    peak: { weekdays: [1, 2, 3, 4, 5], windows: [{ start: '09:00', end: '12:00' }], multiplier: 2 },
  })
  const candidates = [
    { alias: 'peakAwareCheap', tier: 3, price: 0.3, peakAware: true, route: { provider: 'p-a', model: 'peak-aware' } },
    { alias: 'steady', tier: 3, price: 0.5, peakAware: false, route: { provider: 'p-b', model: 'steady' } },
  ]
  const h = makeHarness(t, { initialPolicy: initial, candidates })
  h.clock.now = MONDAY_OFFPEAK
  const { agent, state } = makeFakeAgent({ id: 'toggle', role: 'executor', selection: { provider: 'p-c', model: 'primary' } })
  await fireEvent(h.state, 'agent/created', { agent })
  assert.deepEqual(state.selection, { provider: 'p-a', model: 'peak-aware' })
  assert.equal(state.selected.length, 1)

  for (let index = 0; index < 4; index += 1) await firePreStep(h.state, { agent })
  assert.deepEqual(state.selection, { provider: 'p-a', model: 'peak-aware' })
  assert.equal(state.selected.length, 1, 'stable off-peak pre-steps do not repeat model.select')

  h.clock.now = MONDAY_PEAK
  await fireEvent(h.state, 'agent/status', { agent, status: 'idle' })
  assert.equal(state.selected.length, 1, 'idle status does not trigger scheduling')
  await fireEvent(h.state, 'agent/status', { agent, status: 'running' })
  assert.deepEqual(state.selection, { provider: 'p-b', model: 'steady' }, 'peak makes the peakAware candidate more expensive')
  assert.equal(state.selected.length, 2)

  for (let index = 0; index < 3; index += 1) await firePreStep(h.state, { agent })
  await fireEvent(h.state, 'agent/status', { agent, status: 'running' })
  assert.equal(state.selected.length, 2, 'stable peak triggers do not repeat model.select')

  h.clock.now = MONDAY_OFFPEAK
  await firePreStep(h.state, { agent })
  assert.deepEqual(state.selection, { provider: 'p-a', model: 'peak-aware' })
  assert.equal(state.selected.length, 3)
  for (let index = 0; index < 3; index += 1) await firePreStep(h.state, { agent })
  await fireEvent(h.state, 'agent/status', { agent, status: 'running' })
  assert.equal(state.selected.length, 3, 'off-peak switch happens exactly once')

  h.clock.now = MONDAY_PEAK
  await firePreStep(h.state, { agent })
  assert.deepEqual(state.selection, { provider: 'p-b', model: 'steady' })
  assert.equal(state.selected.length, 4, 'second peak transition selects once')
  await firePreStep(h.state, { agent })
  assert.equal(state.selected.length, 4)
})

test('manual/quota-style selections are not taken back; policy changes and candidate-list updates apply on the next trigger', async t => {
  const initial = policy({ peak: undefined, roleTiers: { executor: 3, helper: 1 } })
  const candidates = [
    { alias: 'tier2Cheap', tier: 2, price: 0.1, route: { provider: 'p-b', model: 'tier2' } },
    { alias: 'tier3', tier: 3, price: 0.2, route: { provider: 'p-a', model: 'tier3' } },
  ]
  const h = makeHarness(t, { initialPolicy: initial, candidates })
  const { agent, state } = makeFakeAgent({ id: 'manual', role: 'executor', selection: { provider: 'p-c', model: 'primary' } })
  await fireEvent(h.state, 'agent/created', { agent })
  assert.deepEqual(state.selection, { provider: 'p-a', model: 'tier3' }, 'executor tier 3 excludes the cheaper tier 2 candidate')
  const countAfterSchedule = state.selected.length

  state.selection = { provider: 'p-b', model: 'manual-quota-fallback' }
  await fireEvent(h.state, 'agent/status', { agent, status: 'running' })
  await firePreStep(h.state, { agent })
  assert.deepEqual(state.selection, { provider: 'p-b', model: 'manual-quota-fallback' })
  assert.equal(state.selected.length, countAfterSchedule, 'router never calls select when current differs from lastManaged')

  const h2 = makeHarness(t, { initialPolicy: initial, candidates })
  const managed = makeFakeAgent({ id: 'policy-change', role: 'executor', selection: { provider: 'p-c', model: 'primary' } })
  await fireEvent(h2.state, 'agent/created', { agent: managed.agent })
  assert.deepEqual(managed.state.selection, { provider: 'p-a', model: 'tier3' })
  h2.policyRef.current = { ...initial, roleTiers: { executor: 2, helper: 1 } }
  await fireEvent(h2.state, 'agent/status', { agent: managed.agent, status: 'running' })
  assert.deepEqual(managed.state.selection, { provider: 'p-b', model: 'tier2' }, 'roleTiers policy change reselects on next trigger')
  h2.policyRef.current = { ...h2.policyRef.current, enabled: false }
  await fireEvent(h2.state, 'agent/status', { agent: managed.agent, status: 'running' })
  assert.deepEqual(managed.state.selection, { provider: 'p-b', model: 'tier2' }, 'disabled policy does not change the current model')
  h2.policyRef.current = { ...h2.policyRef.current, enabled: true }
  h2.setCandidates([])
  await fireEvent(h2.state, 'agent/status', { agent: managed.agent, status: 'running' })
  assert.deepEqual(managed.state.selection, { provider: 'p-b', model: 'tier2' }, 'no role candidates does not change the current model')
  h2.setCandidates(candidates)
  h2.policyRef.current = { ...h2.policyRef.current, roleTiers: { executor: 3, helper: 1 } }
  await fireEvent(h2.state, 'agent/status', { agent: managed.agent, status: 'running' })
  assert.deepEqual(managed.state.selection, { provider: 'p-a', model: 'tier3' }, 'lastManaged keeps governing when candidates/policy recover')
})

test('a winner equal to the current selection is not re-selected, yet still records lastManaged and worker slot memory', async t => {
  const initial = policy({ peak: undefined })
  const candidates = [
    { alias: 'tieFirstLowerTier', tier: 2, price: 0.3, route: { provider: 'p-b', model: 'tie-first' } },
    { alias: 'tieSecondHigherTier', tier: 3, price: 0.3, route: { provider: 'p-c', model: 'tie-second' } },
  ]
  const h = makeHarness(t, { initialPolicy: initial, candidates })
  const alreadyCheapest = { provider: 'p-c', model: 'tie-second' }
  const { agent, state } = makeFakeAgent({ id: 'same-winner', role: 'executor', selection: alreadyCheapest })
  await fireEvent(h.state, 'agent/created', { agent })
  assert.deepEqual(state.selection, alreadyCheapest)
  assert.equal(state.selected.length, 0, 'created does not call select when the chosen candidate equals current')
  for (let index = 0; index < 4; index += 1) await firePreStep(h.state, { agent })
  assert.equal(state.selected.length, 0, 'stable pre-steps do not repeat the same selection')

  // lastManaged was still recorded on creation: lowering the executor threshold makes the earlier equal-price candidate eligible.
  h.policyRef.current = { ...initial, roleTiers: { executor: 2, helper: 1 } }
  await firePreStep(h.state, { agent })
  assert.deepEqual(state.selection, { provider: 'p-b', model: 'tie-first' })
  assert.equal(state.selected.length, 1)
  await firePreStep(h.state, { agent })
  assert.equal(state.selected.length, 1, 'new winner is selected only once while it stays cheapest')

  const worker = makeFakeAgent({
    id: 'same-winner-worker',
    managedPreset: 'relay-worker',
    role: 'helper',
    selection: { provider: 'p-b', model: 'tie-first' },
    candidateList: [{ alias: 'helperWinner', tier: 1, price: 0.1, route: { provider: 'p-b', model: 'tie-first' } }],
  })
  await fireEvent(h.state, 'agent/created', { agent: worker.agent })
  assert.deepEqual(worker.agent.memory, [{ preset: 'relay-worker', slot: 'helper' }])
  assert.equal(worker.state.selected.length, 0)
})

test('select failure leaves lastManaged and worker slot memory untouched', async t => {
  const initial = policy({ peak: undefined })
  const candidates = [{ alias: 'win', tier: 3, price: 0.1, route: { provider: 'p-a', model: 'win' } }]
  const h = makeHarness(t, { initialPolicy: initial, candidates })
  const { agent, state } = makeFakeAgent({ id: 'select-fails', managedPreset: 'relay-worker', role: 'helper', selection: { provider: 'p-b', model: 'primary' } })
  const originalSelect = agent.model.select
  agent.model.select = () => { throw new Error('select failed') }
  await fireEvent(h.state, 'agent/created', { agent })
  assert.equal(state.selected.length, 0)
  assert.deepEqual(agent.memory, [], 'failed select does not remember a worker slot')
  agent.model.select = originalSelect
  await fireEvent(h.state, 'agent/status', { agent, status: 'running' })
  await firePreStep(h.state, { agent })
  assert.equal(state.selected.length, 0, 'no lastManaged record was written by the failed select')
  assert.deepEqual(agent.memory, [])
})

test('worker scheduling role memory is recorded and cleared on agent disposal and router dispose', async t => {
  const initial = policy({ peak: undefined })
  const candidates = [{ alias: 'win', tier: 3, price: 0.1, route: { provider: 'p-a', model: 'win' } }]
  const h = makeHarness(t, { initialPolicy: initial, candidates })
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
  savedHandler({ agent: second.agent, status: 'running' })
  assert.equal(second.state.selected.length, 1)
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

test('real runtime uses per-alias candidate chains and role metadata for main, worker, critic and remembered slots', async t => {
  const workerCandidates = [
    { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high', tier: 3, price: 0.5 },
    { provider: 'magpie-responses', model: 'codex/gpt-6.2-sol', reasoningEffort: 'low', tier: 3, price: 0.1 },
  ]
  const analystCandidates = [
    { provider: 'magpie-responses', model: 'codex/gpt-6.2-sol', reasoningEffort: 'high', tier: 3, price: 0.5 },
    { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high', tier: 3, price: 0.01, peakAware: true },
  ]
  const helperCandidates = [
    { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'low', tier: 1, price: 0.4 },
    { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high', tier: 1, price: 0.02 },
  ]
  const config = {
    version: 1,
    models: {
      worker: { candidates: workerCandidates },
      analyst: { candidates: analystCandidates },
      helper: { candidates: helperCandidates },
    },
    modes: {
      pilot: { name: 'Pilot', role: 'execute', primary: 'worker', executor: 'analyst', helper: 'helper', reviewer: 'analyst' },
      leadit: { name: 'Lead', role: 'lead', primary: 'analyst', executor: 'worker', helper: 'helper', reviewer: 'analyst' },
    },
    costScheduler: { timezone: 'UTC' },
  }
  const { ctx, state } = makeRuntimeCtx()
  const rt = createRelayRuntime(ctx)
  const built = buildConfig(config)
  await rt.publish(built, true)
  t.after(async () => { try { await rt.dispose() } catch {} })

  const livePolicy = rt.costPolicy()
  assert.deepEqual(livePolicy, { enabled: true, timezone: 'UTC', roleTiers: { executor: 3, helper: 1 } })
  assert.equal(Object.hasOwn(livePolicy, 'candidates'), false, 'cost policy has no global candidate list')
  livePolicy.roleTiers.executor = 1
  assert.equal(rt.costPolicy().roleTiers.executor, 3, 'costPolicy returns clones and live state is retained')

  const router = createCostRouter(ctx, { runtime: rt, now: () => MONDAY_OFFPEAK })
  t.after(async () => { try { await router.dispose() } catch {} })

  const parent = createRealAgent(ctx, { id: 'pilot-parent', preset: 'relay-pilot' })
  await fireEvent(state, 'agent/created', { agent: parent.agent })
  assert.deepEqual(parent.state.selection, { provider: 'magpie-responses', model: 'codex/gpt-6.2-sol', reasoningEffort: 'low' },
    'execute main agent chooses the cheapest priced candidate within its primary alias (worker)')
  const parentMeta = rt.costCandidatesFor(parent.agent, parent.state.selection)
  assert.deepEqual(parentMeta, workerCandidates.map(candidate => ({
    route: { provider: candidate.provider, model: candidate.model, reasoningEffort: candidate.reasoningEffort },
    tier: candidate.tier,
    price: candidate.price,
    peakAware: false,
  })))
  const parentChain = rt.fallbackChainFor(parent.agent, parent.state.selection)
  assert.equal(parentChain.slot, 'primary')
  assert.deepEqual(parentChain.chain, workerCandidates.map(candidate => ({ provider: candidate.provider, model: candidate.model, reasoningEffort: candidate.reasoningEffort })))

  const workerExec = createRealAgent(ctx, {
    id: 'worker-exec', preset: 'relay-worker',
    selection: { provider: analystCandidates[0].provider, model: analystCandidates[0].model, reasoningEffort: analystCandidates[0].reasoningEffort },
    parentSession: 'pilot-parent', origin: 'subagent',
  })
  await fireEvent(state, 'agent/created', { agent: workerExec.agent })
  assert.deepEqual(workerExec.state.selection, { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' },
    'relay_execute worker is scheduled from the executor target alias candidates only')
  assert.equal(rt.schedulingRoleFor(workerExec.agent, workerExec.state.selection), 'executor')
  const execMeta = rt.costCandidatesFor(workerExec.agent, workerExec.state.selection)
  assert.deepEqual(execMeta.map(item => [item.route.provider, item.route.model, item.route.reasoningEffort, item.tier, item.price, item.peakAware]), [
    ['magpie-responses', 'codex/gpt-6.2-sol', 'high', 3, 0.5, false],
    ['deepseek-account', 'deepseek-flash', 'high', 3, 0.01, true],
  ])
  const execChain = rt.fallbackChainFor(workerExec.agent, workerExec.state.selection)
  assert.equal(execChain.slot, 'executor')
  assert.deepEqual(execChain.chain, analystCandidates.map(candidate => ({ provider: candidate.provider, model: candidate.model, reasoningEffort: candidate.reasoningEffort })))

  const workerHelper = createRealAgent(ctx, {
    id: 'worker-helper', preset: 'relay-worker',
    selection: { provider: helperCandidates[0].provider, model: helperCandidates[0].model, reasoningEffort: helperCandidates[0].reasoningEffort },
    parentSession: 'pilot-parent', origin: 'subagent',
  })
  await fireEvent(state, 'agent/created', { agent: workerHelper.agent })
  assert.deepEqual(workerHelper.state.selection, { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' },
    'relay_quick worker is scheduled from the helper target alias candidates only')
  assert.equal(rt.schedulingRoleFor(workerHelper.agent, workerHelper.state.selection), 'helper', 'remembered slot disambiguates a route shared by two aliases')
  const helperMeta = rt.costCandidatesFor(workerHelper.agent, workerHelper.state.selection)
  assert.deepEqual(helperMeta.map(item => [item.route.reasoningEffort, item.tier, item.price, item.peakAware]), [
    ['low', 1, 0.4, false], ['high', 1, 0.02, false],
  ])
  const helperChain = rt.fallbackChainFor(workerHelper.agent, workerHelper.state.selection)
  assert.equal(helperChain.slot, 'helper')
  assert.deepEqual(helperChain.chain, [
    { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'low' },
    { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' },
  ])

  const lead = createRealAgent(ctx, {
    id: 'lead-session', preset: 'relay-leadit',
    selection: { provider: analystCandidates[0].provider, model: analystCandidates[0].model, reasoningEffort: analystCandidates[0].reasoningEffort },
  })
  await fireEvent(state, 'agent/created', { agent: lead.agent })
  assert.deepEqual(lead.state.selection, { provider: 'magpie-responses', model: 'codex/gpt-6.2-sol', reasoningEffort: 'high' }, 'lead main agent is never scheduled')
  assert.equal(rt.schedulingRoleFor(lead.agent, lead.state.selection), null)
  assert.equal(rt.costCandidatesFor(lead.agent, lead.state.selection), null)
  assert.deepEqual(rt.fallbackChainFor(lead.agent, lead.state.selection), {
    slot: 'primary', preset: 'relay-leadit',
    chain: analystCandidates.map(candidate => ({ provider: candidate.provider, model: candidate.model, reasoningEffort: candidate.reasoningEffort })),
  }, 'a shared analyst alias supplies the same ordered chain to another mode')

  const critic = createRealAgent(ctx, {
    id: 'critic-child', preset: 'relay-critic',
    selection: { provider: analystCandidates[0].provider, model: analystCandidates[0].model, reasoningEffort: analystCandidates[0].reasoningEffort },
    parentSession: 'pilot-parent', origin: 'subagent',
  })
  await fireEvent(state, 'agent/created', { agent: critic.agent })
  assert.equal(critic.state.selection.provider, 'magpie-responses', 'relay-critic is never scheduled')
  assert.equal(rt.schedulingRoleFor(critic.agent, critic.state.selection), null)
  assert.equal(rt.costCandidatesFor(critic.agent, critic.state.selection), null)
  const criticChain = rt.fallbackChainFor(critic.agent, critic.state.selection)
  assert.equal(criticChain.slot, 'reviewer')
  assert.deepEqual(criticChain.chain, analystCandidates.map(candidate => ({ provider: candidate.provider, model: candidate.model, reasoningEffort: candidate.reasoningEffort })))

  const realStats = router.stats()
  assert.ok(realStats.recent.some(event => event.kind === 'selected' && event.preset === 'relay-pilot' && event.role === 'executor' && event.alias === 'worker'
    && event.from.provider === 'deepseek-account' && event.to.provider === 'magpie-responses'), 'real runtime records selected outcome with alias name and from/to routes')
  assert.ok(realStats.recent.some(event => event.kind === 'selected' && event.preset === 'relay-worker' && event.role === 'executor' && event.alias === 'analyst'),
    'worker executor event records its parent target alias name')
  assert.ok(realStats.recent.some(event => event.kind === 'selected' && event.preset === 'relay-worker' && event.role === 'helper' && event.alias === 'helper'),
    'worker helper event records its parent target alias name')
  const ambiguousWorker = createRealAgent(ctx, {
    id: 'worker-ambiguous-shared', preset: 'relay-worker',
    selection: { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' },
    parentSession: 'pilot-parent', origin: 'subagent',
  })
  await fireEvent(state, 'agent/created', { agent: ambiguousWorker.agent })
  const afterAmbiguous = router.stats()
  const unresolvedEvents = afterAmbiguous.recent.filter(event => event.kind === 'unresolved' && event.preset === 'relay-worker')
  assert.equal(afterAmbiguous.counts.unresolvedWorkers, 1)
  assert.equal(unresolvedEvents.length, 1)
  assert.deepEqual(unresolvedEvents[0].from, { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' })
  assert.equal(unresolvedEvents[0].role, null)
  assert.equal(unresolvedEvents[0].alias, null)
  assert.equal(unresolvedEvents[0].to, null)
  assert.ok(unresolvedEvents[0].reason.includes('executor/helper'))
  await fireEvent(state, 'agent/status', { agent: ambiguousWorker.agent, status: 'running' })
  await firePreStep(state, { agent: ambiguousWorker.agent })
  assert.equal(router.stats().counts.unresolvedWorkers, 1, 'repeated pre-steps do not spam unresolved diagnostics')
  assert.equal(router.stats().recent.filter(event => event.kind === 'unresolved').length, 1)
  assert.equal(JSON.stringify(router.stats()).includes('worker-ambiguous-shared'), false, 'telemetry contains no agent ids')

  // Clearing runtime memory makes the shared deepseek/high route ambiguous without remembered slot support.
  rt.forgetScheduledSlot(workerHelper.agent)
  assert.equal(rt.schedulingRoleFor(workerHelper.agent, workerHelper.state.selection), null)
  assert.equal(rt.fallbackChainFor(workerHelper.agent, workerHelper.state.selection), null)
})

test('real runtime listener order lets quota guard fall back along alias candidates after scheduling without the router taking it back', async t => {
  const config = createDefaults()
  config.models.worker = {
    candidates: [
      { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high', tier: 3, price: 0.9 },
      { provider: 'magpie-responses', model: 'codex/gpt-6.2-sol', reasoningEffort: 'high', tier: 3, price: 0.1 },
      { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'low', tier: 3, price: 0.5 },
    ],
  }
  config.costScheduler = { timezone: 'UTC' }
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
  assert.deepEqual(parent.state.selection, { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'low' },
    'guard.js binds worker first candidate, cost router selects the cheaper Magpie candidate within the alias, then quota guard falls back to the next available alias candidate')
  const selectedAfterCreated = parent.state.selected.map(item => JSON.stringify(item))
  assert.ok(selectedAfterCreated.includes(JSON.stringify({ provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' })), 'guard.js bound the first candidate')
  assert.ok(selectedAfterCreated.includes(JSON.stringify({ provider: 'magpie-responses', model: 'codex/gpt-6.2-sol', reasoningEffort: 'high' })), 'scheduler selected the Magpie alias candidate')
  assert.ok(selectedAfterCreated.includes(JSON.stringify({ provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'low' })), 'quota guard rotated to the candidate after the exhausted one within the same alias')

  quotaState.text = JSON.stringify({
    'codex/account@example.invalid': {
      quota: {
        provider: 'codex',
        windows: [{ name: '5 hours', used: 0 }, { name: '7 days', used: 20 }],
      },
    },
  })
  await fireEvent(state, 'agent/status', { agent: parent.agent, status: 'running' })
  assert.deepEqual(parent.state.selection, { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'low' },
    'after quota fallback the router does not take the session back even when quota pressure clears')
  const magpieSelections = parent.state.selected.filter(item => item.provider === 'magpie-responses' && item.model === 'codex/gpt-6.2-sol')
  assert.equal(magpieSelections.length, 1, 'router did not re-select the scheduled Magpie route after quota fallback')
})

test('stats records selected/kept events with safe route details, caps recent entries, and clears on reset/dispose', async t => {
  const initial = policy({ peak: undefined })
  const candidates = [
    { alias: 'cheapAlias', tier: 3, price: 0.2, route: { provider: 'p-a', model: 'cheap' } },
    { alias: 'otherAlias', tier: 3, price: 0.5, route: { provider: 'p-b', model: 'other' } },
  ]
  const h = makeHarness(t, { initialPolicy: initial, candidates })
  h.clock.now = 123456
  const { agent, state } = makeFakeAgent({ id: 'stats-agent-LONG-ID-DO-NOT-LEAK', role: 'executor', selection: { provider: 'p-c', model: 'primary' } })
  await fireEvent(h.state, 'agent/created', { agent })
  let snapshot = h.router.stats()
  assert.deepEqual(snapshot.counts, { evaluated: 1, changed: 1, kept: 0, unresolvedWorkers: 0 })
  assert.deepEqual(snapshot.recent, [{
    at: 123456, kind: 'selected', preset: 'relay-quality', role: 'executor', alias: 'cheapAlias',
    from: { provider: 'p-c', model: 'primary' }, to: { provider: 'p-a', model: 'cheap' },
  }])
  assert.equal(JSON.stringify(snapshot).includes('stats-agent-LONG-ID-DO-NOT-LEAK'), false, 'recent never stores agent ids')
  assert.equal(Object.hasOwn(snapshot.recent[0].to, 'tier'), false, 'recent route omits cost metadata')

  h.clock.now = 123457
  await fireEvent(h.state, 'agent/status', { agent, status: 'running' })
  snapshot = h.router.stats()
  assert.deepEqual(snapshot.counts, { evaluated: 2, changed: 1, kept: 1, unresolvedWorkers: 0 })
  assert.deepEqual(snapshot.recent[1], {
    at: 123457, kind: 'kept', preset: 'relay-quality', role: 'executor', alias: 'cheapAlias',
    from: { provider: 'p-a', model: 'cheap' }, to: { provider: 'p-a', model: 'cheap' },
  })
  await firePreStep(h.state, { agent })
  assert.equal(h.router.stats().counts.kept, 2)
  for (let index = 0; index < 25; index += 1) {
    h.clock.now += 1
    await firePreStep(h.state, { agent })
  }
  snapshot = h.router.stats()
  assert.equal(snapshot.recent.length, 20, 'recent keeps at most 20 events')
  assert.equal(snapshot.counts.evaluated, 28)
  assert.equal(snapshot.counts.kept, 27)
  assert.equal(snapshot.recent.at(-1).at, 123482, 'events are appended oldest to newest; last is newest')
  assert.ok(snapshot.recent.every(event => event.kind === 'kept'))
  snapshot.recent[0].alias = 'mutated'
  snapshot.counts.changed = 999
  assert.equal(h.router.stats().recent[0].alias, 'cheapAlias', 'stats returns a detached snapshot')
  assert.equal(h.router.stats().counts.changed, 1)

  h.router.resetStats()
  assert.deepEqual(h.router.stats(), { counts: { evaluated: 0, changed: 0, kept: 0, unresolvedWorkers: 0 }, recent: [] })
  h.clock.now = 200000
  await firePreStep(h.state, { agent })
  snapshot = h.router.stats()
  assert.deepEqual(snapshot.counts, { evaluated: 1, changed: 0, kept: 1, unresolvedWorkers: 0 }, 'resetStats clears counters without losing lastManaged behavior')
  assert.equal(snapshot.recent[0].at, 200000)
  await fireEvent(h.state, 'agent/disposed', { agent })
  await firePreStep(h.state, { agent })
  assert.deepEqual(h.router.stats().counts, { evaluated: 1, changed: 0, kept: 1, unresolvedWorkers: 0 }, 'disposed agent is no longer governed or evaluated')
  await h.router.dispose()
  assert.deepEqual(h.router.stats(), { counts: { evaluated: 0, changed: 0, kept: 0, unresolvedWorkers: 0 }, recent: [] })
})

test('autoRestore and cost router cooperate: restore original once, never let the router take it back or re-schedule it', async t => {
  const config = createDefaults()
  config.models.worker = {
    candidates: [
      { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high', tier: 3, price: 0.9 },
      { provider: 'magpie-responses', model: 'codex/gpt-6.2-sol', reasoningEffort: 'high', tier: 3, price: 0.1 },
      { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'low', tier: 3, price: 0.5 },
    ],
  }
  config.costScheduler = { timezone: 'UTC' }
  const { ctx, state } = makeRuntimeCtx({ providers: ['magpie-responses', 'deepseek-account'] })
  const rt = createRelayRuntime(ctx)
  const built = buildConfig(config)
  await rt.publish(built, true)
  let nowValue = MONDAY_OFFPEAK
  const quotaText = (used5h, issuedAt) => JSON.stringify({
    'codex/account@example.invalid': {
      at: new Date(issuedAt).toISOString(),
      quota: {
        provider: 'codex',
        readAt: new Date(issuedAt).toISOString(),
        windows: [{ name: '5 hours', used: used5h }, { name: '7 days', used: 20 }],
      },
    },
  })
  const quotaState = { text: quotaText(95, nowValue) }
  const settings = { enabled: true, reserve5hPercent: 5, reserve7dPercent: 5, quotasPath: 'unused-quotas.json', autoRestore: true }
  const fakeStore = {
    view: () => ({ settings, revision: 'r', canSave: true, issue: '' }),
    async save() {},
    async close() {},
  }
  const costGuard = createCostGuard(ctx, { runtime: rt, now: () => nowValue })
  const router = createCostRouter(ctx, { runtime: rt, now: () => nowValue })
  const quotaGuard = await createQuotaGuard(ctx, {
    runtime: rt,
    store: fakeStore,
    readText: () => quotaState.text,
    timers: { setInterval() { return { unref() {} } }, clearInterval() {} },
    pollMs: 0,
    now: () => nowValue,
  })
  t.after(async () => {
    try { await router.dispose() } catch {}
    try { await costGuard.dispose() } catch {}
    try { await quotaGuard.dispose() } catch {}
    try { await rt.dispose() } catch {}
  })
  const MAGPIE = { provider: 'magpie-responses', model: 'codex/gpt-6.2-sol', reasoningEffort: 'high' }
  const DEEPSEEK_LOW = { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'low' }
  const parent = createRealAgent(ctx, { id: 'auto-restore-parent', preset: 'relay-fast' })
  await fireEvent(state, 'agent/created', { agent: parent.agent, source: 'startup' })
  assert.deepEqual(parent.state.selection, DEEPSEEK_LOW, 'router selected Magpie, then the quota guard fell back within the alias')
  assert.equal(quotaGuard.view().pendingRestores, 1)
  const beforeRestore = parent.state.selected.length

  nowValue += 1000
  quotaState.text = quotaText(20, nowValue)
  quotaGuard.refresh()
  nowValue += GUARD_RESTORE_STABLE_MS
  quotaGuard.refresh()
  assert.deepEqual(parent.state.selection, DEEPSEEK_LOW, 'repeating one healthy snapshot never restores')
  quotaState.text = quotaText(21, nowValue)
  quotaGuard.refresh()
  assert.deepEqual(parent.state.selection, DEEPSEEK_LOW, 'polling only makes recovery ready; it does not switch')
  await firePreStep(state, { agent: parent.agent })
  assert.deepEqual(parent.state.selection, MAGPIE, 'autoRestore returns to the router-scheduled original route at pre-step')
  assert.equal(parent.state.selected.length, beforeRestore + 1)
  assert.equal(quotaGuard.view().lastRestore.to.provider, 'magpie-responses')
  assert.equal(quotaGuard.view().pendingRestores, 0)

  const afterRestore = parent.state.selected.length
  await fireEvent(state, 'agent/status', { agent: parent.agent, status: 'running' })
  await firePreStep(state, { agent: parent.agent })
  assert.deepEqual(parent.state.selection, MAGPIE, 'router does not take back or re-schedule after autoRestore')
  assert.equal(parent.state.selected.length, afterRestore)

  // A later quota dip safely falls back again and can recover again once fresh snapshots stabilize.
  nowValue += 1000
  quotaState.text = quotaText(99, nowValue)
  quotaGuard.refresh()
  assert.deepEqual(parent.state.selection, DEEPSEEK_LOW)
  assert.equal(quotaGuard.view().pendingRestores, 1)
  nowValue += 1000
  quotaState.text = quotaText(30, nowValue)
  quotaGuard.refresh()
  nowValue += GUARD_RESTORE_STABLE_MS
  quotaState.text = quotaText(31, nowValue)
  quotaGuard.refresh()
  await firePreStep(state, { agent: parent.agent })
  assert.deepEqual(parent.state.selection, MAGPIE)
  assert.equal(quotaGuard.view().pendingRestores, 0)
})

test('peak/offpeak scheduling never takes back manual choices, away-and-back external changes, or resumed sessions', async t => {
  const initial = policy({
    peak: { weekdays: [1, 2, 3, 4, 5], windows: [{ start: '09:00', end: '12:00' }], multiplier: 2 },
  })
  const candidates = [
    { alias: 'peakAwareCheap', tier: 3, price: 0.3, peakAware: true, route: { provider: 'p-a', model: 'peak-aware' } },
    { alias: 'steady', tier: 3, price: 0.5, peakAware: false, route: { provider: 'p-b', model: 'steady' } },
    { alias: 'manual', tier: 3, price: 0.9, peakAware: false, route: { provider: 'p-c', model: 'manual' } },
  ]
  const h = makeHarness(t, { initialPolicy: initial, candidates })
  h.clock.now = MONDAY_OFFPEAK
  // Resumed/cleared/compacted sessions keep their durable (possibly manual) selection.
  for (const source of ['resume', 'clear', 'compact']) {
    const resumed = makeFakeAgent({ id: 'resume-' + source, role: 'executor', selection: { provider: 'p-c', model: 'manual-persisted' } })
    await fireEvent(h.state, 'agent/created', { agent: resumed.agent, source })
    await fireEvent(h.state, 'agent/status', { agent: resumed.agent, status: 'running' })
    await firePreStep(h.state, { agent: resumed.agent })
    assert.deepEqual(resumed.state.selection, { provider: 'p-c', model: 'manual-persisted' }, source + ' creation never overrides persisted selection')
    assert.equal(resumed.state.selected.length, 0)
  }
  // Fresh startup still schedules and peak/offpeak still switches both ways.
  const fresh = makeFakeAgent({ id: 'fresh-toggle', role: 'executor', selection: { provider: 'p-c', model: 'primary' } })
  await fireEvent(h.state, 'agent/created', { agent: fresh.agent, source: 'startup' })
  assert.deepEqual(fresh.state.selection, { provider: 'p-a', model: 'peak-aware' })
  h.clock.now = MONDAY_PEAK
  await fireEvent(h.state, 'agent/status', { agent: fresh.agent, status: 'running' })
  assert.deepEqual(fresh.state.selection, { provider: 'p-b', model: 'steady' })
  h.clock.now = MONDAY_OFFPEAK
  await firePreStep(h.state, { agent: fresh.agent })
  assert.deepEqual(fresh.state.selection, { provider: 'p-a', model: 'peak-aware' })
  // A manual selection appends a model/selection event; the router lets go and
  // even a later manual return to the old managed route is never reclaimed.
  const beforeManual = fresh.state.selected.length
  fresh.agent.model.select({ provider: 'p-c', model: 'manual' })
  await fireEvent(h.state, 'agent/status', { agent: fresh.agent, status: 'running' })
  await firePreStep(h.state, { agent: fresh.agent })
  assert.deepEqual(fresh.state.selection, { provider: 'p-c', model: 'manual' })
  fresh.agent.model.select({ provider: 'p-a', model: 'peak-aware' })
  h.clock.now = MONDAY_PEAK
  await fireEvent(h.state, 'agent/status', { agent: fresh.agent, status: 'running' })
  await firePreStep(h.state, { agent: fresh.agent })
  assert.deepEqual(fresh.state.selection, { provider: 'p-a', model: 'peak-aware' }, 'manual choice that happens to match an old managed route is not taken back')
  assert.equal(fresh.state.selected.length, beforeManual + 2)

  // External away-and-back events without a visible net route change are caught by the event anchor.
  const h2 = makeHarness(t, { initialPolicy: initial, candidates })
  h2.clock.now = MONDAY_OFFPEAK
  const anchored = makeFakeAgent({ id: 'away-back', role: 'executor', selection: { provider: 'p-c', model: 'primary' } })
  await fireEvent(h2.state, 'agent/created', { agent: anchored.agent, source: 'startup' })
  assert.deepEqual(anchored.state.selection, { provider: 'p-a', model: 'peak-aware' })
  anchored.agent.model.select({ provider: 'p-c', model: 'manual' })
  anchored.agent.model.select({ provider: 'p-a', model: 'peak-aware' })
  h2.clock.now = MONDAY_PEAK
  await fireEvent(h2.state, 'agent/status', { agent: anchored.agent, status: 'running' })
  await firePreStep(h2.state, { agent: anchored.agent })
  assert.deepEqual(anchored.state.selection, { provider: 'p-a', model: 'peak-aware' }, 'away-and-back external selection blocks peak rescheduling')
  assert.equal(anchored.state.selected.length, 3, 'router selected once; two manual selections were not followed by another router select')

  // Manual selection that does not equal lastManaged is dropped immediately and remains dropped.
  const h3 = makeHarness(t, { initialPolicy: initial, candidates })
  h3.clock.now = MONDAY_OFFPEAK
  const direct = makeFakeAgent({ id: 'manual-direct', role: 'executor', selection: { provider: 'p-c', model: 'primary' } })
  await fireEvent(h3.state, 'agent/created', { agent: direct.agent, source: 'startup' })
  direct.state.selection = { provider: 'p-b', model: 'manual-direct' }
  await fireEvent(h3.state, 'agent/status', { agent: direct.agent, status: 'running' })
  assert.deepEqual(direct.state.selection, { provider: 'p-b', model: 'manual-direct' })
  direct.agent.model.select({ provider: 'p-a', model: 'peak-aware' })
  h3.clock.now = MONDAY_PEAK
  await firePreStep(h3.state, { agent: direct.agent })
  assert.deepEqual(direct.state.selection, { provider: 'p-a', model: 'peak-aware' })
  assert.equal(direct.state.selected.length, 2, 'only the initial schedule and explicit manual select ran')
})


test('unresolved relay-worker diagnostics are logged once per agent, cleared on dispose/reset, and ignore disabled policies or non-worker roles', async t => {
  const initial = policy({ peak: undefined })
  const h = makeHarness(t, { initialPolicy: initial, candidates: [] })
  h.clock.now = 222222
  const worker = makeFakeAgent({ id: 'unresolved-worker-secret-id', managedPreset: 'relay-worker', role: null, selection: { provider: 'p-c', model: 'shared' } })
  await fireEvent(h.state, 'agent/created', { agent: worker.agent })
  let snapshot = h.router.stats()
  assert.deepEqual(snapshot.counts, { evaluated: 0, changed: 0, kept: 0, unresolvedWorkers: 1 })
  assert.deepEqual(snapshot.recent, [{
    at: 222222, kind: 'unresolved', preset: 'relay-worker', role: null, alias: null,
    from: { provider: 'p-c', model: 'shared' }, to: null,
    reason: '无法识别 executor/helper 角色（父会话、目标不匹配或候选共享导致不唯一）',
  }])
  for (let index = 0; index < 5; index += 1) await firePreStep(h.state, { agent: worker.agent })
  await fireEvent(h.state, 'agent/status', { agent: worker.agent, status: 'running' })
  assert.equal(h.router.stats().counts.unresolvedWorkers, 1, 'pre-step/status repeats are suppressed')
  assert.equal(h.router.stats().recent.length, 1)
  assert.equal(JSON.stringify(snapshot).includes('unresolved-worker-secret-id'), false, 'unresolved telemetry never stores agent ids')

  h.policyRef.current = { ...initial, enabled: false }
  const disabledWorker = makeFakeAgent({ id: 'disabled-worker', managedPreset: 'relay-worker', role: null, selection: { provider: 'p-c', model: 'shared' } })
  await fireEvent(h.state, 'agent/created', { agent: disabledWorker.agent })
  assert.equal(h.router.stats().counts.unresolvedWorkers, 1, 'disabled policy does not log unresolved')
  h.policyRef.current = initial
  const lead = makeFakeAgent({ id: 'lead-role', managedPreset: 'relay-quality', role: null, selection: { provider: 'p-c', model: 'shared' } })
  await fireEvent(h.state, 'agent/created', { agent: lead.agent })
  assert.equal(h.router.stats().counts.unresolvedWorkers, 1, 'lead/review non-worker roles are not unresolved worker diagnostics')

  h.router.resetStats()
  assert.deepEqual(h.router.stats(), { counts: { evaluated: 0, changed: 0, kept: 0, unresolvedWorkers: 0 }, recent: [] })
  await firePreStep(h.state, { agent: worker.agent })
  assert.equal(h.router.stats().counts.unresolvedWorkers, 1, 'reset clears the per-agent marker and stats')
  await fireEvent(h.state, 'agent/disposed', { agent: worker.agent })
  await fireEvent(h.state, 'agent/created', { agent: worker.agent })
  assert.equal(h.router.stats().counts.unresolvedWorkers, 2, 'agent dispose clears the marker so a recreated agent can be diagnosed once')
  await h.router.dispose()
  assert.deepEqual(h.router.stats(), { counts: { evaluated: 0, changed: 0, kept: 0, unresolvedWorkers: 0 }, recent: [] })
})
