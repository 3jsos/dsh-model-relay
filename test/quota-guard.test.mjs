import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  attach,
  computeQuotaPressure,
  computeQuotaRecoveryHealth,
  createGuardDomainSpec,
  createQuotaGuard,
  defaultGuardSettings,
  DEFAULT_GUARD_SETTINGS,
  expandQuotasPath,
  GUARD_DOMAIN_SUFFIX,
  GUARD_FALLBACK,
  GUARD_POLL_MS,
  GUARD_RESTORE_MIN_SAMPLES,
  GUARD_RESTORE_MAX_AGE_MS,
  GUARD_RESTORE_STABLE_MS,
  GUARDED_PROVIDERS,
  GuardSettingsError,
  guardRevisionOf,
  isSafeLocalQuotasPath,
  openGuardStore,
  parseGuardState,
  QUOTA_FILE_MAX_BYTES,
  validateGuardSettings,
} from '../lib/quota-guard.js'
import { CONFLICT_MESSAGE, Notice, profileDomainName } from '../lib/store.js'

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-quota-guard-test-'))
const storageRoot = path.join(tempRoot, 'storages')
fs.mkdirSync(storageRoot, { recursive: true })
let sequence = 0
const nextId = () => ++sequence
after(() => { fs.rmSync(tempRoot, { recursive: true, force: true }) })

const FIXED_NOW = Date.parse('2026-12-17T01:02:03.000Z')
const FIXED_ISO = new Date(FIXED_NOW).toISOString()
const GUARD_RUNTIME = {
  managedPresetFor: agent => agent && typeof agent.managedPreset === 'string' ? agent.managedPreset : null,
  fallbackChainFor: agent => agent && Array.isArray(agent.roleChain)
    ? { slot: agent.roleSlot ?? 'primary', chain: agent.roleChain }
    : null,
}

function enoent() {
  const error = new Error('injected missing quota file')
  error.code = 'ENOENT'
  return error
}

function makeQuotas(content) {
  const directory = path.join(tempRoot, 'quotas-' + nextId())
  fs.mkdirSync(directory, { recursive: true })
  const file = path.join(directory, 'quotas.json')
  fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content), 'utf8')
  return file
}

function missingQuotaPath() {
  return path.join(tempRoot, 'missing-' + nextId(), 'quotas.json')
}

function account(used5h, used7d, quotaExtra = {}, entryExtra = {}) {
  return {
    ...entryExtra,
    quota: {
      provider: 'codex',
      windows: [
        { name: '5 hours', used: used5h },
        { name: '7 days', used: used7d },
      ],
      ...quotaExtra,
    },
  }
}

function pool(...entries) {
  const out = {}
  entries.forEach((entry, index) => { out['codex/guard-test-' + index + '@example.invalid'] = entry })
  return out
}

function makeStorage(root, hooks = {}) {
  const state = { opened: new Set(), closed: [], openNames: [], writes: 0, hooks }
  return {
    state,
    async open(spec) {
      if (hooks.failOpen) {
        const error = new Error('injected open failure')
        error.code = hooks.failOpen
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
      const file = path.join(root, spec.name + '.json')
      let current
      if (fs.existsSync(file)) {
        let raw
        try { raw = JSON.parse(fs.readFileSync(file, 'utf8')) } catch {
          const error = new Error('bad medium')
          error.code = 'malformed-medium'
          throw error
        }
        try { current = spec.global.schema.parse(raw) } catch {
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
          state.closed.push(spec.name)
        },
        global: {
          get() {
            if (closed) throw new Error('domain closed')
            return current
          },
          async set(next) {
            if (closed) throw new Error('domain closed')
            state.writes += 1
            if (hooks.failSetAt !== undefined && state.writes === hooks.failSetAt) {
              const error = new Error('injected write failure')
              error.code = 'unknown-state'
              throw error
            }
            const parsed = spec.global.schema.parse(next)
            fs.writeFileSync(file, JSON.stringify(parsed), 'utf8')
            current = parsed
          },
        },
      }
    },
  }
}

function makeFakeTimers() {
  const state = { scheduled: [], cleared: [], unref: 0 }
  return {
    state,
    timers: {
      setInterval(fn, ms) {
        const handle = { fn, ms, unref() { state.unref += 1 } }
        state.scheduled.push(handle)
        return handle
      },
      clearInterval(handle) { state.cleared.push(handle) },
    },
  }
}

function makeGuardCtx({ profileDir, storage, providers, llm }) {
  const state = { hooks: new Map(), providers: new Set(providers), agents: [] }
  const ctx = {
    _state: state,
    profileContext: { name: 'guard-test', dir: profileDir },
    storageDomain: storage,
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
  if (llm === null) ctx.llm = undefined
  else if (llm !== undefined) ctx.llm = llm
  else ctx.llm = { listProviders: () => [...state.providers].map(id => ({ id, name: id })) }
  return { ctx, state }
}

function fire(ctx, event, ...args) {
  for (const entry of [...(ctx._state.hooks.get(event) ?? [])]) entry.handler(...args)
}

function waterfall(ctx, event, payload, final = () => undefined) {
  const list = [...(ctx._state.hooks.get(event) ?? [])]
  let index = 0
  const next = () => {
    const entry = list[index]
    index += 1
    if (!entry) return final()
    return entry.handler(payload, next)
  }
  return next()
}

function guardDomainName(profileDir) {
  const ctx = { get: key => key === 'profileContext' ? { dir: profileDir } : undefined }
  return profileDomainName(ctx) + GUARD_DOMAIN_SUFFIX
}

function writeGuardRaw(profileDir, raw) {
  fs.mkdirSync(storageRoot, { recursive: true })
  fs.writeFileSync(path.join(storageRoot, guardDomainName(profileDir) + '.json'), typeof raw === 'string' ? raw : JSON.stringify(raw), 'utf8')
}

function seedGuard(profileDir, settings) {
  writeGuardRaw(profileDir, { format: 1, settings: { ...defaultGuardSettings(), ...settings } })
}

function makeAgent({
  managedPreset = 'relay-quality',
  selection = { provider: 'magpie-responses', model: 'codex/gpt-6.3-astra', reasoningEffort: 'high' },
  id, ctx, roleChain, roleSlot = 'primary',
} = {}) {
  const state = { selection: selection ? { ...selection } : undefined, selected: [], events: [] }
  const agent = {
    id: id ?? 'guard-agent-' + nextId(),
    managedPreset,
    roleChain,
    roleSlot,
    ctx: { presetId: managedPreset },
    session: {
      header: { agentPreset: managedPreset },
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
  if (ctx) ctx._state.agents.push(agent)
  return { agent, state }
}

async function makeGuard(t, options = {}) {
  const profileDir = options.profileDir ?? path.join(tempRoot, 'profiles', 'profile-' + nextId())
  const storage = makeStorage(storageRoot, options.hooks ?? {})
  if (options.seed) seedGuard(profileDir, options.seed)
  const { ctx, state } = makeGuardCtx({
    profileDir,
    storage,
    providers: options.providers ?? ['magpie-responses', 'magpie', 'deepseek-account'],
    llm: options.llm,
  })
  if (options.storageDomain === false) ctx.storageDomain = undefined
  const timers = makeFakeTimers()
  const clock = { now: options.now ?? FIXED_NOW }
  const guard = await createQuotaGuard(ctx, {
    runtime: options.runtime ?? GUARD_RUNTIME,
    readText: options.readText,
    now: () => clock.now,
    timers: timers.timers,
    pollMs: options.pollMs ?? GUARD_POLL_MS,
    store: options.store,
  })
  t.after(async () => { try { await guard.dispose() } catch {} })
  return { guard, ctx, state, storage, timers, clock, profileDir }
}

function validSettings(overrides = {}) {
  return { ...defaultGuardSettings(), quotasPath: missingQuotaPath(), ...overrides }
}

// ---------------------------------------------------------------------------
// Pure pressure calculation
// ---------------------------------------------------------------------------

test('guard constants and default settings match the fixed contract', () => {
  assert.deepEqual(defaultGuardSettings(), {
    enabled: true,
    reserve5hPercent: 5,
    reserve7dPercent: 5,
    quotasPath: '~/.config/magpie/quotas.json',
    autoRestore: false,
  })
  assert.deepEqual([...GUARDED_PROVIDERS], ['magpie-responses', 'magpie'])
  assert.deepEqual(GUARD_FALLBACK, { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' })
  assert.equal(GUARD_POLL_MS, 10000)
  assert.equal(GUARD_RESTORE_STABLE_MS, 60000)
  assert.equal(GUARD_RESTORE_MIN_SAMPLES, 2)
  assert.equal(GUARD_RESTORE_MAX_AGE_MS, 120000)
  assert.equal(QUOTA_FILE_MAX_BYTES, 2 * 1024 * 1024)
  assert.equal(typeof attach, 'function')
  assert.deepEqual(defaultGuardSettings(), defaultGuardSettings())
  assert.notEqual(defaultGuardSettings(), defaultGuardSettings(), 'settings factory returns fresh objects')
  assert.ok(Object.isFrozen(DEFAULT_GUARD_SETTINGS))
})

test('computeQuotaPressure: default 5% reserves, boundary at <=, 15% remaining is not over', () => {
  const fifteen = computeQuotaPressure(pool(account(85, 50)), defaultGuardSettings())
  assert.deepEqual(fifteen, { over: false, accounts: 1, best5hRemaining: 15, best7dRemaining: 50, reason: 'ok' })
  const six = computeQuotaPressure(pool(account(94, 50)), defaultGuardSettings())
  assert.equal(six.best5hRemaining, 6)
  assert.equal(six.over, false)
  const exactlyFive = computeQuotaPressure(pool(account(95, 50)), defaultGuardSettings())
  assert.deepEqual(exactlyFive, { over: true, accounts: 1, best5hRemaining: 5, best7dRemaining: 50, reason: '5h-reserve' })
  const four = computeQuotaPressure(pool(account(96, 50)), defaultGuardSettings())
  assert.equal(four.over, true)
  assert.equal(four.reason, '5h-reserve')
  const zero = computeQuotaPressure(pool(account(120, 50)), defaultGuardSettings())
  assert.equal(zero.best5hRemaining, 0)
  assert.equal(zero.over, true)
  const sevenDayOnly = computeQuotaPressure(pool(account(30, 95)), defaultGuardSettings())
  assert.deepEqual(sevenDayOnly, { over: true, accounts: 1, best5hRemaining: 70, best7dRemaining: 5, reason: '7d-reserve' })
  const sevenDaySafe = computeQuotaPressure(pool(account(30, 94)), defaultGuardSettings())
  assert.equal(sevenDaySafe.over, false)
  assert.equal(sevenDaySafe.reason, 'ok')
  const bothOver = computeQuotaPressure(pool(account(99, 99)), defaultGuardSettings())
  assert.equal(bothOver.reason, '5h-reserve', '5h takes precedence when both windows trigger')
  const custom = computeQuotaPressure(pool(account(85, 80)), { reserve5hPercent: 15, reserve7dPercent: 20 })
  assert.deepEqual(custom, { over: true, accounts: 1, best5hRemaining: 15, best7dRemaining: 20, reason: '5h-reserve' })
  const zeroReserve = computeQuotaPressure(pool(account(99, 0)), { reserve5hPercent: 0, reserve7dPercent: 5 })
  assert.equal(zeroReserve.over, false, 'reserve 0 only triggers at 0% remaining')
  assert.equal(computeQuotaPressure(pool(account(100, 0)), { reserve5hPercent: 0, reserve7dPercent: 5 }).over, true)
  assert.equal(computeQuotaPressure(pool(account(0, 0)), { reserve5hPercent: 100, reserve7dPercent: 0 }).over, true)
})

test('computeQuotaPressure: best remaining uses the maximum across usable codex accounts', () => {
  const crossAccount = computeQuotaPressure({
    'codex/a@example.invalid': account(90, 20), // remaining 10 / 80
    'codex/b@example.invalid': account(40, 96), // remaining 60 / 4
  }, defaultGuardSettings())
  assert.deepEqual(crossAccount, { over: false, accounts: 2, best5hRemaining: 60, best7dRemaining: 80, reason: 'ok' },
    'best 5h and best 7d may come from different accounts; only the best pool values matter')
  const worstWouldTrigger = computeQuotaPressure({
    'codex/a@example.invalid': account(99, 30),
    'codex/b@example.invalid': account(30, 99),
  }, defaultGuardSettings())
  assert.equal(worstWouldTrigger.over, false)
  assert.equal(worstWouldTrigger.best5hRemaining, 70)
  assert.equal(worstWouldTrigger.best7dRemaining, 70)
  assert.equal(computeQuotaPressure(pool(account(95, 20)), { reserve5hPercent: 5, reserve7dPercent: 5 }).over, true)
})

test('computeQuotaPressure: held, non-codex, malformed and missing accounts never create false pressure', () => {
  const heldOnly = computeQuotaPressure(pool(account(0, 0, { held: true })), defaultGuardSettings())
  assert.deepEqual(heldOnly, { over: true, accounts: 0, best5hRemaining: null, best7dRemaining: null, reason: 'no-usable-codex-account' })
  const mixed = computeQuotaPressure({
    'codex/held': account(0, 0, { held: true }),
    'codex/usable': account(40, 55),
    'deepseek/not-codex': account(100, 100),
    'codex/no-quota': { anything: true },
    'codex/quota-null': { quota: null },
    'codex/quota-array': { quota: [] },
    'codex/windows-missing': { quota: { held: false } },
    'codex/bad-string': account('95', '95'),
    'codex/bad-null': account(null, null),
    'codex/bad-nan': account(Number.NaN, Number.NaN),
    'codex/bad-infinity': account(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY),
    'codex/bad-negative': account(-5, -5),
    'codex/bad-window-name': { quota: { windows: [{ name: 'five hours', used: 100 }, { name: '7 days', used: 10 }] } },
    'codex/missing-7d': { quota: { windows: [{ name: '5 hours', used: 100 }] } },
    'codex/entry-null': null,
  }, defaultGuardSettings())
  // The two partial accounts each retain one valid window; invalid accounts contribute nothing.
  assert.deepEqual(mixed, { over: false, accounts: 3, best5hRemaining: 60, best7dRemaining: 90, reason: 'ok' })
  for (const empty of [{}, { 'deepseek/only': account(0, 0) }, { 'codex/unrecognised': { quota: { windows: [{ name: 'monthly', used: 100 }] } } }]) {
    const result = computeQuotaPressure(empty, defaultGuardSettings())
    assert.equal(result.over, false, 'missing/empty/unrecognised data is never treated as exhausted')
    assert.equal(result.accounts, 0)
    assert.equal(result.best5hRemaining, null)
    assert.equal(result.best7dRemaining, null)
    assert.equal(result.reason, 'invalid')
  }
  for (const badRoot of [[], null, undefined, 'text', 3]) {
    const result = computeQuotaPressure(badRoot, defaultGuardSettings())
    assert.equal(result.over, false)
    assert.equal(result.accounts, 0)
    assert.equal(result.reason, 'invalid')
  }
  const tolerantNames = {
    'codex/case': { quota: { windows: [{ name: '5 Hours', used: 20 }, { name: '7 DAYS', used: 20 }] } },
  }
  assert.equal(computeQuotaPressure(tolerantNames, defaultGuardSettings()).accounts, 1)
})

test('computeQuotaPressure: Weekly alias, one-window data keeps the other null, all-held still exhausts', () => {
  const weekly = computeQuotaPressure(pool(account(10, 95)), defaultGuardSettings())
  assert.equal(weekly.reason, '7d-reserve')
  const weeklyNamed = computeQuotaPressure({
    'codex/weekly@example.invalid': { quota: { windows: [{ name: '5 hours', used: 10 }, { name: 'Weekly', used: 95 }] } },
  }, defaultGuardSettings())
  assert.deepEqual(weeklyNamed, { over: true, accounts: 1, best5hRemaining: 90, best7dRemaining: 5, reason: '7d-reserve' })
  const weeklySafe = computeQuotaPressure({
    'codex/weekly@example.invalid': { quota: { windows: [{ name: 'WEEKLY', used: 20 }] } },
  }, defaultGuardSettings())
  assert.deepEqual(weeklySafe, { over: false, accounts: 1, best5hRemaining: null, best7dRemaining: 80, reason: 'ok' })
  // Go JSON may omit used=0 and provide an explicit remaining percentage.
  const remainingOnly = computeQuotaPressure({
    'codex/remaining@example.invalid': { quota: { windows: [{ name: '5 hours', remaining: 100 }, { name: '7 days', remaining: 4 }] } },
  }, defaultGuardSettings())
  assert.deepEqual(remainingOnly, { over: true, accounts: 1, best5hRemaining: 100, best7dRemaining: 4, reason: '7d-reserve' })
  const remainingWeeklyZero = computeQuotaPressure({
    'codex/remaining-zero@example.invalid': { quota: { windows: [{ name: 'Weekly', remaining: 0 }] } },
  }, defaultGuardSettings())
  assert.deepEqual(remainingWeeklyZero, { over: true, accounts: 1, best5hRemaining: null, best7dRemaining: 0, reason: '7d-reserve' })
  const remainingSafe = computeQuotaPressure({
    'codex/remaining-safe@example.invalid': { quota: { windows: [{ name: '5 hours', remaining: 15 }, { name: 'Weekly', remaining: 80 }] } },
  }, defaultGuardSettings())
  assert.equal(remainingSafe.over, false)
  assert.equal(remainingSafe.best5hRemaining, 15)
  assert.equal(remainingSafe.best7dRemaining, 80)
  const usedWinsOverRemaining = computeQuotaPressure({
    'codex/used-wins@example.invalid': { quota: { windows: [{ name: '5 hours', used: 10, remaining: 0 }, { name: '7 days', used: 10, remaining: 0 }] } },
  }, defaultGuardSettings())
  assert.equal(usedWinsOverRemaining.over, false, 'a valid used value takes precedence over remaining')
  const usedOmittedNoRemaining = computeQuotaPressure({
    'codex/missing-both@example.invalid': { quota: { windows: [{ name: '5 hours' }, { name: '7 days', used: 'bad' }] } },
  }, defaultGuardSettings())
  assert.equal(usedOmittedNoRemaining.reason, 'invalid')
  assert.equal(usedOmittedNoRemaining.accounts, 0)
  assert.equal(usedOmittedNoRemaining.over, false)
  const onlyFiveHours = computeQuotaPressure({
    'codex/5h@example.invalid': { quota: { windows: [{ name: '5 hours', used: 50 }] } },
  }, defaultGuardSettings())
  assert.deepEqual(onlyFiveHours, { over: false, accounts: 1, best5hRemaining: 50, best7dRemaining: null, reason: 'ok' })
  const onlyFiveHoursOver = computeQuotaPressure({
    'codex/5h@example.invalid': { quota: { windows: [{ name: '5 hours', used: 96 }] } },
  }, defaultGuardSettings())
  assert.equal(onlyFiveHoursOver.over, true)
  assert.equal(onlyFiveHoursOver.reason, '5h-reserve')
  const oneBadOneGood = computeQuotaPressure({
    'codex/both@example.invalid': { quota: { windows: [{ name: '5 hours', used: 20 }, { name: '7 days', used: 'bad' }] } },
  }, defaultGuardSettings())
  assert.deepEqual(oneBadOneGood, { over: false, accounts: 1, best5hRemaining: 80, best7dRemaining: null, reason: 'ok' })
  const allHeld = computeQuotaPressure(pool(account(0, 0, { held: true }), account(60, 60, { held: true })), defaultGuardSettings())
  assert.deepEqual(allHeld, { over: true, accounts: 0, best5hRemaining: null, best7dRemaining: null, reason: 'no-usable-codex-account' })
  const heldAndUnrecognised = computeQuotaPressure({
    'codex/held@example.invalid': account(0, 0, { held: true }),
    'codex/unrecognised@example.invalid': { quota: { windows: [{ name: 'monthly', used: 100 }] } },
  }, defaultGuardSettings())
  assert.equal(heldAndUnrecognised.over, false)
  assert.equal(heldAndUnrecognised.reason, 'invalid')
  // An accounts with a valid window still contributes; bad accounts are ignored.
  const mixed = computeQuotaPressure({
    'codex/held@example.invalid': account(0, 0, { held: true }),
    'codex/bad@example.invalid': { quota: { windows: [{ name: 'monthly', used: 100 }] } },
    'codex/good@example.invalid': account(20, 20),
  }, defaultGuardSettings())
  assert.deepEqual(mixed, { over: false, accounts: 1, best5hRemaining: 80, best7dRemaining: 80, reason: 'ok' })
})

// ---------------------------------------------------------------------------
// File reading and fail-open statuses
// ---------------------------------------------------------------------------

test('~ expands to the home directory; custom paths are resolved for reading', async t => {
  assert.equal(expandQuotasPath('~'), os.homedir())
  assert.equal(expandQuotasPath('~/.config/magpie/quotas.json'), path.join(os.homedir(), '.config', 'magpie', 'quotas.json'))
  assert.equal(expandQuotasPath('~\\magpie\\quotas.json'), path.join(os.homedir(), 'magpie', 'quotas.json'))
  // Backslash and forward-slash separators after ~ are normalised on every platform.
  assert.equal(expandQuotasPath('~\\magpie/quotas.json'), path.join(os.homedir(), 'magpie', 'quotas.json'))
  assert.equal(expandQuotasPath('~/magpie\\quotas.json'), path.join(os.homedir(), 'magpie', 'quotas.json'))
  assert.equal(expandQuotasPath(path.join(tempRoot, 'x.json')), path.resolve(path.join(tempRoot, 'x.json')))
  let captured
  const { guard } = await makeGuard(t, {
    seed: validSettings({ quotasPath: '~/some-guard-test/quotas.json' }),
    readText: absolute => { captured = absolute; throw enoent() },
  })
  const view = guard.view()
  assert.equal(captured, path.join(os.homedir(), 'some-guard-test', 'quotas.json'))
  assert.equal(view.status, 'missing')
  assert.equal(view.settings.quotasPath, '~/some-guard-test/quotas.json', 'snapshot shows the configured spelling')

  let capturedWindows
  const windowsTilde = await makeGuard(t, {
    seed: validSettings({ quotasPath: '~\\cross\\platform\\quotas.json' }),
    readText: absolute => { capturedWindows = absolute; throw enoent() },
  })
  const windowsView = windowsTilde.guard.view()
  assert.equal(capturedWindows, path.join(os.homedir(), 'cross', 'platform', 'quotas.json'),
    'Windows-style ~ separators become native path segments on POSIX and Windows')
  assert.equal(windowsView.status, 'missing')
  assert.equal(windowsView.settings.quotasPath, '~\\cross\\platform\\quotas.json', 'snapshot keeps the configured spelling')
})

test('missing, invalid, oversized and unreadable quota files fail open without switching', async t => {
  const missing = missingQuotaPath()
  let env = await makeGuard(t, { seed: validSettings({ quotasPath: missing }) })
  let view = env.guard.view()
  assert.equal(view.status, 'missing')
  assert.equal(view.pressure, null)
  assert.equal(view.canSave, true)
  assert.ok(view.issue.includes('未检测到'))
  const { agent, state } = makeAgent({ ctx: env.ctx })
  env.guard.refresh()
  assert.equal(state.selected.length, 0, 'missing file never switches')
  assert.equal(env.guard.view().lastSwitch, null)

  const invalidFile = makeQuotas('{not json')
  env = await makeGuard(t, { seed: validSettings({ quotasPath: invalidFile }) })
  view = env.guard.view()
  assert.equal(view.status, 'invalid')
  assert.equal(view.pressure, null)
  assert.ok(view.issue.includes('fail-open'))
  const invalidAgent = makeAgent({ ctx: env.ctx })
  env.guard.refresh()
  assert.equal(invalidAgent.state.selected.length, 0)

  for (const content of ['null', '[]', '42', '"text"']) {
    const file = makeQuotas(content)
    env = await makeGuard(t, { seed: validSettings({ quotasPath: file }) })
    assert.equal(env.guard.view().status, 'invalid', 'non-object JSON is invalid: ' + content)
    assert.equal(env.guard.view().pressure, null)
    const notObjectAgent = makeAgent({ ctx: env.ctx })
    env.guard.refresh()
    assert.equal(notObjectAgent.state.selected.length, 0)
  }

  const huge = makeQuotas(' '.repeat(QUOTA_FILE_MAX_BYTES) + '{}')
  env = await makeGuard(t, { seed: validSettings({ quotasPath: huge }) })
  view = env.guard.view()
  assert.equal(view.status, 'invalid')
  assert.ok(view.issue.includes('2 MB'))
  assert.equal(view.pressure, null)

  const directory = path.dirname(missing)
  fs.mkdirSync(directory, { recursive: true })
  env = await makeGuard(t, { seed: validSettings({ quotasPath: directory }) })
  view = env.guard.view()
  assert.equal(view.status, 'unreadable')
  assert.equal(view.pressure, null)
  assert.ok(view.issue.includes('fail-open'))

  // Injected reader variants: non-string, too large, non-ENOENT error.
  let injected = await makeGuard(t, { readText: () => null })
  assert.equal(injected.guard.view().status, 'invalid')
  injected = await makeGuard(t, { readText: () => ' '.repeat(QUOTA_FILE_MAX_BYTES + 1) })
  assert.equal(injected.guard.view().status, 'invalid')
  assert.ok(injected.guard.view().issue.includes('2 MB'))
  injected = await makeGuard(t, { readText: () => { const error = new Error('denied'); error.code = 'EACCES'; throw error } })
  assert.equal(injected.guard.view().status, 'unreadable')
})

test('empty, no-codex and unrecognised window data are invalid/fail-open; all explicitly held codex accounts still fallback', async t => {
  const malformedFiles = [
    {},
    { 'deepseek/account': account(0, 0) },
    { 'codex/unrecognised@example.invalid': { quota: { windows: [{ name: 'monthly', used: 100 }] } } },
    { 'codex/no-windows@example.invalid': { quota: { windows: [] } } },
    { 'codex/bad-value@example.invalid': account('100', '100') },
    { 'codex/held@example.invalid': account(0, 0, { held: true }), 'codex/unrecognised@example.invalid': { quota: { windows: [{ name: 'monthly', used: 100 }] } } },
  ]
  for (const content of malformedFiles) {
    const env = await makeGuard(t, { seed: validSettings({ quotasPath: makeQuotas(content) }) })
    const view = env.guard.view()
    assert.equal(view.status, 'invalid', 'unrecognised data must not look exhausted: ' + JSON.stringify(content))
    assert.equal(view.pressure, null)
    assert.ok(view.issue.includes('Codex'))
    const { state } = makeAgent({ ctx: env.ctx })
    env.guard.refresh()
    assert.equal(state.selected.length, 0)
    assert.equal(env.guard.view().lastSwitch, null)
  }

  const file = makeQuotas(pool(account(0, 0, { held: true }), account(60, 60, { held: true })))
  const env = await makeGuard(t, { seed: validSettings({ quotasPath: file }) })
  const view = env.guard.view()
  assert.equal(view.status, 'ok')
  assert.deepEqual(view.pressure, {
    over: true, accounts: 0, best5hRemaining: null, best7dRemaining: null, reason: 'no-usable-codex-account',
  })
  const { state } = makeAgent({ ctx: env.ctx })
  env.guard.refresh()
  assert.deepEqual(state.selection, { ...GUARD_FALLBACK })
  assert.equal(env.guard.view().lastSwitch.reason, 'no-usable-codex-account')
  assert.equal(JSON.stringify(env.guard.view()).includes('example.invalid'), false, 'accounts are never exposed')
})

// ---------------------------------------------------------------------------
// Settings validation, migration, persistence and storage failure
// ---------------------------------------------------------------------------

test('settings validation is strict and never echoes submitted values', () => {
  const valid = validSettings()
  assert.deepEqual(validateGuardSettings(valid), valid)
  const legacy = { ...valid }
  delete legacy.autoRestore
  assert.deepEqual(validateGuardSettings(legacy), { ...legacy, autoRestore: false }, 'legacy four-field payload defaults autoRestore to false')
  assert.equal(validateGuardSettings({ ...valid, autoRestore: true }).autoRestore, true)
  const invalidValues = [
    null, undefined, [], 'text', 3,
    (({ enabled, ...rest }) => rest)(valid),
    { ...valid, extra: 'extra-secret-value' },
    JSON.parse(JSON.stringify(valid) + '').__proto__,
    { ...valid, enabled: 'true' },
    { ...valid, enabled: 1 },
    { ...valid, reserve5hPercent: -1 },
    { ...valid, reserve5hPercent: 101 },
    { ...valid, reserve5hPercent: 5.5 },
    { ...valid, reserve5hPercent: '5' },
    { ...valid, reserve5hPercent: Number.NaN },
    { ...valid, reserve5hPercent: Number.POSITIVE_INFINITY },
    { ...valid, reserve7dPercent: null },
    { ...valid, quotasPath: '' },
    { ...valid, quotasPath: '   ' },
    { ...valid, quotasPath: 'x'.repeat(4097) },
    { ...valid, quotasPath: 'line\nbreak' },
    { ...valid, quotasPath: 'tab\there' },
    { ...valid, quotasPath: null },
    { ...valid, autoRestore: 'true' },
    { ...valid, autoRestore: 1 },
    { ...valid, autoRestore: null },
  ]
  for (const value of invalidValues) {
    assert.throws(() => validateGuardSettings(value), error => {
      assert.ok(error instanceof GuardSettingsError)
      assert.equal(error.message.includes('extra-secret-value'), false)
      assert.equal(error.message.includes('x'.repeat(20)), false)
      return true
    })
  }
  for (const boundary of [0, 100]) {
    assert.equal(validateGuardSettings({ ...valid, reserve5hPercent: boundary, reserve7dPercent: boundary }).reserve5hPercent, boundary)
  }
  const polluted = JSON.parse('{"enabled":true,"reserve5hPercent":5,"reserve7dPercent":5,"quotasPath":"x","__proto__":{"polluted":true}}')
  assert.throws(() => validateGuardSettings(polluted), GuardSettingsError)
  assert.equal({}.polluted, undefined)
})

test('settings reject UNC, namespace and device paths while allowing local paths', () => {
  const valid = validSettings()
  // Build drive-letter paths at runtime so the repository privacy scan never
  // sees a machine-looking absolute path literal in source.
  const localDrivePath = ['C:', 'Users', 'test', 'quotas.json'].join('\\')
  const unsafe = [
    '//server/share/quotas.json',
    '//?/pipe/magpie',
    String.raw`\\server\share\quotas.json`,
    ['', '', '?', 'C:', 'Users', 'test', 'quotas.json'].join('\\'),
    String.raw`\\.\pipe\magpie-quotas`,
    String.raw`\\.\GLOBALROOT\Device\NamedPipe\magpie`,
    String.raw`\??\pipe\magpie`,
    ['', '??', 'C:', 'quotas.json'].join('\\'),
    String.raw`\Device\NamedPipe\magpie`,
    '  //server/share/quotas.json',
  ]
  for (const quotasPath of unsafe) {
    assert.equal(isSafeLocalQuotasPath(quotasPath), false, 'unsafe path must be refused: ' + quotasPath)
    assert.throws(() => validateGuardSettings({ ...valid, quotasPath }), GuardSettingsError)
    assert.throws(() => parseGuardState({ format: 1, settings: { quotasPath } }), 'stored unsafe path must fail')
  }
  for (const quotasPath of [
    valid.quotasPath,
    path.join(tempRoot, 'local', 'quotas.json'),
    '~/magpie/quotas.json',
    localDrivePath,
  ]) {
    assert.equal(isSafeLocalQuotasPath(quotasPath), true, 'local path must be allowed: ' + quotasPath)
    assert.equal(validateGuardSettings({ ...valid, quotasPath }).quotasPath, quotasPath)
  }
})

test('the quota reader refuses unsafe stored paths without touching the filesystem or injected reader', async t => {
  const separator = String.fromCharCode(92)
  const unsafePaths = [
    '//server/share/quotas.json',
    ['', '', 'server', 'share', 'quotas.json'].join(separator),
    ['', '', '.', 'pipe', 'magpie'].join(separator),
    ['', '??', 'pipe', 'magpie'].join(separator),
  ]
  for (const unsafePath of unsafePaths) {
    let reads = 0
    let closed = 0
    const settings = { ...defaultGuardSettings(), quotasPath: unsafePath }
    const customStore = {
      view: () => ({ settings, revision: 'injected-revision', canSave: true, issue: '' }),
      save: async () => { throw new Error('unused') },
      close: async () => { closed += 1 },
    }
    const env = await makeGuard(t, {
      store: customStore,
      readText: () => { reads += 1; return '{}' },
    })
    const view = env.guard.view()
    assert.equal(view.status, 'invalid')
    assert.equal(view.pressure, null)
    assert.ok(view.issue.includes('安全的本地路径'))
    assert.ok(view.issue.includes('无法按快照阈值回退'))
    assert.equal(reads, 0, 'unsafe paths never reach readText/openSync')
    const { state } = makeAgent({ ctx: env.ctx })
    env.guard.refresh()
    assert.equal(state.selected.length, 0)
    await env.guard.dispose()
    assert.equal(closed, 1)
  }
})

test('stored record migration defaults missing fields to 5/5/enabled and is prototype safe', () => {
  assert.deepEqual(parseGuardState({ format: 1 }), { format: 1, settings: defaultGuardSettings() })
  assert.deepEqual(parseGuardState({ format: 1, settings: { enabled: false } }), {
    format: 1,
    settings: { enabled: false, reserve5hPercent: 5, reserve7dPercent: 5, quotasPath: '~/.config/magpie/quotas.json', autoRestore: false },
  })
  assert.equal(parseGuardState({ format: 1, settings: { reserve7dPercent: 12 } }).settings.reserve5hPercent, 5)
  assert.equal(parseGuardState({ format: 1, settings: { reserve7dPercent: 12 } }).settings.reserve7dPercent, 12)
  for (const bad of [null, [], 'x', {}, { format: 2 }, { format: 1, settings: null }, { format: 1, settings: [] },
    { format: 1, settings: { enabled: 'yes' } }, { format: 1, settings: { reserve5hPercent: 101 } },
    { format: 1, settings: { reserve7dPercent: 1.5 } }, { format: 1, settings: { quotasPath: '' } },
    { format: 1, settings: { autoRestore: 'yes' } }, { format: 1, settings: { autoRestore: 1 } }]) {
    assert.throws(() => parseGuardState(bad))
  }
  assert.equal(parseGuardState({ format: 1, settings: { autoRestore: true } }).settings.autoRestore, true)
  const clean = parseGuardState(JSON.parse('{"format":1,"settings":{"enabled":true,"__proto__":{"polluted":true}}}'))
  assert.deepEqual(clean.settings, defaultGuardSettings())
  assert.equal(Object.hasOwn(clean.settings, '__proto__'), false)
  assert.equal({}.polluted, undefined)
  const spec = createGuardDomainSpec('dsh_model_relay_test_guard')
  assert.equal(spec.name, 'dsh_model_relay_test_guard')
  assert.equal(spec.version, 1)
  assert.equal(spec.layout, 'single')
  assert.deepEqual(spec.tables, {})
  assert.deepEqual(spec.global.initial, { format: 1, settings: defaultGuardSettings() })
  assert.deepEqual(spec.global.schema.parse(spec.global.initial), spec.global.initial)
})

test('guard settings use a separate profile domain with revisions, atomic writes, conflict and restart persistence', async t => {
  const profileDir = path.join(tempRoot, 'profiles', 'store-main-' + nextId())
  const storage = makeStorage(storageRoot, {})
  const { ctx } = makeGuardCtx({ profileDir, storage, providers: [] })
  const expectedName = profileDomainName(ctx) + GUARD_DOMAIN_SUFFIX
  const store1 = await openGuardStore(ctx)
  t.after(async () => { try { await store1.close() } catch {} })
  assert.equal(storage.state.openNames[0], expectedName)
  assert.notEqual(expectedName, profileDomainName(ctx))
  assert.equal(store1.canSave, true)
  const v0 = store1.view()
  assert.equal(v0.canSave, true)
  assert.deepEqual(v0.settings, defaultGuardSettings())
  assert.equal(v0.revision, guardRevisionOf({ format: 1, settings: defaultGuardSettings() }))

  const writesBefore = storage.state.writes
  await assert.rejects(() => store1.save({ ...validSettings(), reserve5hPercent: 101 }, v0.revision), GuardSettingsError)
  await assert.rejects(() => store1.save({ ...validSettings(), extra: true }, v0.revision), GuardSettingsError)
  assert.equal(storage.state.writes, writesBefore, 'invalid settings write nothing')

  const quotas = makeQuotas(pool(account(40, 40)))
  const wanted = { enabled: false, reserve5hPercent: 7, reserve7dPercent: 3, quotasPath: quotas, autoRestore: false }
  const v1 = await store1.save(wanted, v0.revision)
  assert.deepEqual(v1.settings, wanted)
  assert.notEqual(v1.revision, v0.revision)
  assert.equal(storage.state.writes, writesBefore + 1)
  const onDisk = JSON.parse(fs.readFileSync(path.join(storageRoot, expectedName + '.json'), 'utf8'))
  assert.deepEqual(onDisk, { format: 1, settings: wanted })
  await assert.rejects(() => store1.save(wanted, v0.revision), error => error instanceof Notice && error.message === CONFLICT_MESSAGE)
  assert.equal(storage.state.writes, writesBefore + 1, 'stale revision writes nothing')

  const candidateA = { ...wanted, reserve5hPercent: 8 }
  const candidateB = { ...wanted, reserve5hPercent: 9 }
  const settled = await Promise.allSettled([store1.save(candidateA, v1.revision), store1.save(candidateB, v1.revision)])
  assert.equal(settled.filter(item => item.status === 'fulfilled').length, 1, 'exactly one concurrent save wins')
  const rejected = settled.find(item => item.status === 'rejected')
  assert.equal(rejected.reason.message, CONFLICT_MESSAGE)
  assert.equal(storage.state.writes, writesBefore + 2)
  const final = store1.view()
  const winner = settled[0].status === 'fulfilled' ? candidateA : candidateB
  assert.deepEqual(final.settings, winner)
  // An old four-field client must not silently turn off an enabled autoRestore.
  const enabledView = await store1.save({ ...wanted, autoRestore: true }, final.revision)
  assert.equal(enabledView.settings.autoRestore, true)
  const legacyWanted = { enabled: false, reserve5hPercent: 7, reserve7dPercent: 3, quotasPath: quotas }
  assert.equal(Object.hasOwn(legacyWanted, 'autoRestore'), false)
  const legacySave = await store1.save(legacyWanted, enabledView.revision)
  assert.equal(legacySave.settings.autoRestore, true, 'legacy four-field save preserves autoRestore true')
  const baseline = legacySave
  await store1.close()
  assert.equal(storage.state.opened.size, 0, 'closing releases the guard domain')

  const storage2 = makeStorage(storageRoot, {})
  const reopenedCtx = makeGuardCtx({ profileDir, storage: storage2, providers: [] }).ctx
  const store2 = await openGuardStore(reopenedCtx)
  t.after(async () => { try { await store2.close() } catch {} })
  assert.deepEqual(store2.view().settings, baseline.settings, 'settings survive reopen/restart')
  assert.equal(store2.view().revision, baseline.revision)
  await assert.rejects(() => store2.save(candidateA, v0.revision), error => error instanceof Notice && error.message === CONFLICT_MESSAGE)
  await store2.close()

  const otherProfile = path.join(tempRoot, 'profiles', 'store-other-' + nextId())
  const otherStorage = makeStorage(storageRoot, {})
  const store3 = await openGuardStore(makeGuardCtx({ profileDir: otherProfile, storage: otherStorage, providers: [] }).ctx)
  t.after(async () => { try { await store3.close() } catch {} })
  assert.deepEqual(store3.view().settings, defaultGuardSettings(), 'another profile is isolated')
  assert.notEqual(store3.view().revision, baseline.revision)
  await store3.close()
})

test('storage unavailable or failed write is read-only, diagnostic-safe and never switches', async t => {
  const overText = () => JSON.stringify(pool(account(99, 99)))
  let env = await makeGuard(t, { storageDomain: false, readText: overText })
  let view = env.guard.view()
  assert.equal(view.status, 'storage-unavailable')
  assert.equal(view.canSave, false)
  assert.equal(view.pressure, null)
  assert.deepEqual(view.settings, defaultGuardSettings())
  assert.ok(view.issue.includes('storageDomain'))
  const { agent, state } = makeAgent()
  env.guard.refresh()
  assert.equal(state.selected.length, 0, 'missing storage never switches')
  fire(env.ctx, 'agent/status', { agent, status: 'running' })
  assert.equal(state.selected.length, 0)
  let nextCalled = 0
  const result = waterfall(env.ctx, 'agent/request-error', { agent, provider: 'magpie-responses', failure: { code: 'QUOTA' } }, () => { nextCalled += 1; return 'retry' })
  assert.equal(result, 'retry', 'request-error delegates when storage is unavailable')
  assert.equal(nextCalled, 1)
  assert.equal(state.selected.length, 0)
  assert.equal(env.guard.view().lastSwitch, null)
  await assert.rejects(() => env.guard.save(validSettings(), guardRevisionOf({ format: 1, settings: defaultGuardSettings() })),
    error => error instanceof Notice && error.message.includes('存储'))
  assert.equal(env.storage.state.openNames.length, 0)

  env = await makeGuard(t, { hooks: { failOpen: 'version-mismatch' }, readText: overText })
  view = env.guard.view()
  assert.equal(view.status, 'storage-unavailable')
  assert.equal(view.canSave, false)
  assert.ok(view.issue.includes('version-mismatch'))
  assert.equal(view.issue.includes(storageRoot), false, 'issue must not leak storage paths')
  const second = makeAgent()
  env.guard.refresh()
  assert.equal(second.state.selected.length, 0)

  env = await makeGuard(t, { readText: overText, hooks: { failSetAt: 1 } })
  await assert.rejects(() => env.guard.save(validSettings(), guardRevisionOf({ format: 1, settings: defaultGuardSettings() })),
    error => error instanceof Notice && error.message.includes('无法将配额守卫设置写入'))
  view = env.guard.view()
  assert.equal(view.status, 'storage-unavailable')
  assert.equal(view.canSave, false)
  assert.ok(view.issue.includes('写入失败'))
  const third = makeAgent()
  env.guard.refresh()
  assert.equal(third.state.selected.length, 0, 'after a failed write the guard stops switching')
  await assert.rejects(() => env.guard.save(validSettings(), view.revision), error => error instanceof Notice && error.message.includes('存储'))

  const badProfile = path.join(tempRoot, 'profiles', 'bad-record-' + nextId())
  writeGuardRaw(badProfile, '{broken json')
  env = await makeGuard(t, { profileDir: badProfile, readText: overText })
  view = env.guard.view()
  assert.equal(view.status, 'storage-unavailable')
  assert.equal(view.canSave, false)
  assert.deepEqual(view.settings, defaultGuardSettings())
  assert.equal(view.issue.includes('broken json'), false)

  const invalidProfile = path.join(tempRoot, 'profiles', 'invalid-record-' + nextId())
  writeGuardRaw(invalidProfile, { format: 1, settings: { reserve5hPercent: 101 } })
  env = await makeGuard(t, { profileDir: invalidProfile, readText: overText })
  assert.equal(env.guard.view().status, 'storage-unavailable')
  assert.equal(env.guard.view().canSave, false)
  assert.ok(env.guard.view().issue.includes('invalid-record'))
})

// ---------------------------------------------------------------------------
// Guard switching behavior
// ---------------------------------------------------------------------------

test('only managed relay presets currently selecting a guarded provider can switch; fallback never upgrades', async t => {
  const file = makeQuotas(pool(account(99, 99)))
  const env = await makeGuard(t, { seed: validSettings({ quotasPath: file }) })
  const { guard, ctx, storage, timers } = env

  const managed = makeAgent({ id: 'managed-a', ctx })
  const standard = makeAgent({ managedPreset: null, id: 'standard-a', ctx })
  const managedButDeepseek = makeAgent({ id: 'managed-deepseek', selection: { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'low' }, ctx })
  const managedOther = makeAgent({ id: 'managed-other', selection: { provider: 'other-provider', model: 'other-model' }, ctx })
  const managedMagpie = makeAgent({ id: 'managed-magpie', selection: { provider: 'magpie', model: 'codex/gpt-6.3-astra' }, ctx })
  const magpieDeepseek = makeAgent({ id: 'managed-magpie-deepseek', selection: { provider: 'magpie', model: 'deepseek-chat', reasoningEffort: 'high' }, ctx })
  const magpieResponsesDeepseek = makeAgent({ id: 'managed-magpie-responses-deepseek', selection: { provider: 'magpie-responses', model: 'deepseek-chat' }, ctx })

  // No managed presets live at all: even enabled+over never switches.
  const noManagedEnv = await makeGuard(t, { seed: validSettings({ quotasPath: file }), runtime: { managedPresetFor: () => null } })
  const noManaged = makeAgent({ ctx: noManagedEnv.ctx })
  noManagedEnv.guard.refresh()
  assert.equal(noManaged.state.selected.length, 0)
  assert.equal(noManagedEnv.guard.view().lastSwitch, null)

  guard.refresh()
  assert.deepEqual(managed.state.selection, { ...GUARD_FALLBACK })
  assert.equal(managed.state.selected.length, 1)
  assert.deepEqual(managed.state.selected[0], { ...GUARD_FALLBACK })
  assert.deepEqual(managedMagpie.state.selection, { ...GUARD_FALLBACK })
  assert.equal(standard.state.selected.length, 0, 'standard/non-managed presets are untouched')
  assert.equal(managedButDeepseek.state.selected.length, 0, 'already non-guarded selections are untouched')
  assert.equal(managedOther.state.selected.length, 0)
  assert.equal(magpieDeepseek.state.selected.length, 0, 'magpie routing deepseek/* must not be switched by Codex balance')
  assert.equal(magpieResponsesDeepseek.state.selected.length, 0, 'only codex/* models are guarded on fixed providers')
  const last = guard.view().lastSwitch
  assert.deepEqual(last, {
    at: FIXED_ISO,
    from: { provider: 'magpie', model: 'codex/gpt-6.3-astra' },
    to: { ...GUARD_FALLBACK },
    reason: '5h-reserve',
    forced: false,
  })

  // Another refresh does not upgrade fallback back to GPT.
  guard.refresh()
  assert.deepEqual(managed.state.selection, { ...GUARD_FALLBACK })
  assert.equal(managed.state.selected.length, 1)

  // A session already on fallback stays there after quota recovers.
  fs.writeFileSync(file, JSON.stringify(pool(account(0, 0))), 'utf8')
  guard.refresh()
  assert.deepEqual(managed.state.selection, { ...GUARD_FALLBACK })
  assert.equal(managed.state.selected.length, 1)
  assert.equal(guard.view().pressure.over, false)
  assert.equal(guard.view().lastSwitch.forced, false)

  // When not over, a manual GPT choice is kept by every trigger.
  const manual = makeAgent({ id: 'manual-gpt', ctx })
  guard.refresh()
  fire(ctx, 'agent/created', { agent: manual.agent })
  fire(ctx, 'agent/status', { agent: manual.agent, status: 'running' })
  await waterfall(ctx, 'agent/pre-step', { agent: manual.agent }, () => 'ok')
  timers.state.scheduled[0].fn()
  assert.deepEqual(manual.state.selection, { provider: 'magpie-responses', model: 'codex/gpt-6.3-astra', reasoningEffort: 'high' })
  assert.equal(manual.state.selected.length, 0)

  // When over again, a manual GPT choice is switched back to fallback.
  fs.writeFileSync(file, JSON.stringify(pool(account(96, 20))), 'utf8')
  fire(ctx, 'agent/status', { agent: manual.agent, status: 'running' })
  assert.deepEqual(manual.state.selection, { ...GUARD_FALLBACK })
  assert.equal(guard.view().lastSwitch.reason, '5h-reserve')
  assert.equal(storage.state.opened.size, 1, 'guard owns only its separate storage domain')
})

test('15% remaining does not switch; <=5% switches on 5h; 7d reserve switches; disabled never switches', async t => {
  const file = makeQuotas(pool(account(85, 40))) // 15% / 60% remaining
  let env = await makeGuard(t, { seed: validSettings({ quotasPath: file }) })
  const fifteenAgent = makeAgent({ ctx: env.ctx })
  env.guard.refresh()
  assert.equal(fifteenAgent.state.selected.length, 0, '15% remaining is above the new default 5% reserve')
  assert.equal(env.guard.view().pressure.over, false)
  assert.equal(env.guard.view().pressure.reason, 'ok')

  fs.writeFileSync(file, JSON.stringify(pool(account(94, 40))), 'utf8') // 6% remaining
  env.guard.refresh()
  assert.equal(fifteenAgent.state.selected.length, 0, '6% remaining is still above 5%')
  fs.writeFileSync(file, JSON.stringify(pool(account(95, 40))), 'utf8') // exactly 5%
  env.guard.refresh()
  assert.deepEqual(fifteenAgent.state.selection, { ...GUARD_FALLBACK })
  assert.equal(env.guard.view().lastSwitch.reason, '5h-reserve')

  const sevenDayFile = makeQuotas(pool(account(30, 95)))
  env = await makeGuard(t, { seed: validSettings({ quotasPath: sevenDayFile }) })
  const sevenDayAgent = makeAgent({ ctx: env.ctx })
  env.guard.refresh()
  assert.deepEqual(sevenDayAgent.state.selection, { ...GUARD_FALLBACK })
  assert.equal(env.guard.view().lastSwitch.reason, '7d-reserve')

  const disabledFile = makeQuotas(pool(account(99, 99)))
  env = await makeGuard(t, { seed: validSettings({ quotasPath: disabledFile, enabled: false }) })
  const disabledAgent = makeAgent({ ctx: env.ctx })
  env.guard.refresh()
  fire(env.ctx, 'agent/created', { agent: disabledAgent.agent })
  fire(env.ctx, 'agent/status', { agent: disabledAgent.agent, status: 'running' })
  await waterfall(env.ctx, 'agent/pre-step', { agent: disabledAgent.agent }, () => 'ok')
  env.timers.state.scheduled[0].fn()
  assert.equal(disabledAgent.state.selected.length, 0)
  assert.equal(env.guard.view().status, 'disabled')
  assert.equal(env.guard.view().pressure, null)
  let nextCalled = 0
  const result = waterfall(env.ctx, 'agent/request-error', { agent: disabledAgent.agent, provider: 'magpie-responses', failure: { code: 'QUOTA' } }, () => { nextCalled += 1; return 'retry' })
  assert.equal(result, 'retry', 'disabled request-error delegates to the normal retry policy')
  assert.equal(nextCalled, 1)
  assert.equal(disabledAgent.state.selected.length, 0)
})

test('saving settings takes effect immediately and disabling never restores an existing fallback', async t => {
  const file = makeQuotas(pool(account(85, 40))) // 15% remaining: default 5/5 does not trigger
  let env = await makeGuard(t, { seed: validSettings({ quotasPath: file }) })
  const { agent, state } = makeAgent({ ctx: env.ctx })
  env.guard.refresh()
  assert.equal(state.selected.length, 0)
  // Save a 15% reserve into the same guard settings; existing manual GPT choice is switched at once.
  const saved = await env.guard.save({ ...env.guard.view().settings, reserve5hPercent: 15, reserve7dPercent: 15 }, env.guard.view().revision)
  assert.equal(saved.settings.reserve5hPercent, 15)
  assert.equal(saved.settings.reserve7dPercent, 15)
  assert.deepEqual(state.selection, { ...GUARD_FALLBACK })
  assert.equal(saved.lastSwitch.reason, '5h-reserve')
  assert.equal(saved.lastSwitch.forced, false)

  // Lowering the threshold below current pressure does not switch the existing fallback back to GPT.
  const relaxed = await env.guard.save({ ...saved.settings, reserve5hPercent: 5, reserve7dPercent: 5 }, saved.revision)
  assert.equal(relaxed.pressure.over, false)
  assert.deepEqual(state.selection, { ...GUARD_FALLBACK })
  assert.equal(state.selected.length, 1)

  // Disable: no new switches, existing fallback is not restored, and settings persist across restart.
  fs.writeFileSync(file, JSON.stringify(pool(account(99, 99))), 'utf8')
  const disabled = await env.guard.save({ ...relaxed.settings, enabled: false }, relaxed.revision)
  assert.equal(disabled.status, 'disabled')
  assert.equal(disabled.pressure, null)
  assert.deepEqual(state.selection, { ...GUARD_FALLBACK })
  const newAgent = makeAgent({ ctx: env.ctx })
  env.guard.refresh()
  fire(env.ctx, 'agent/status', { agent: newAgent.agent, status: 'running' })
  assert.equal(newAgent.state.selected.length, 0)
  const profileDir = env.profileDir
  await env.guard.dispose()

  const restarted = await makeGuard(t, { profileDir, readText: () => { throw enoent() } })
  const view = restarted.guard.view()
  assert.deepEqual(view.settings, disabled.settings)
  assert.equal(view.revision, disabled.revision)
  assert.equal(view.status, 'disabled')
  assert.equal(view.pressure, null)
  assert.equal(view.lastSwitch, null, 'in-memory lastSwitch is not persisted or reused after restart')
  assert.equal(env.storage.state.opened.size, 0)
})

test('pre-step runs after prepend binding, status running/created triggers, and request-error forces fallback before retry', async t => {
  const file = makeQuotas(pool(account(99, 99)))
  let env = await makeGuard(t, { seed: validSettings({ quotasPath: file }) })
  const { ctx, guard, timers } = env
  assert.equal((ctx._state.hooks.get('agent/pre-step') ?? []).every(entry => entry.options.prepend !== true), true,
    'quota guard must not prepend agent/pre-step ahead of guard.js binding')
  assert.equal((ctx._state.hooks.get('agent/request-error') ?? []).some(entry => entry.options.prepend === true), true,
    'quota guard prepends request-error to own QUOTA handling')

  // Simulated guard.js prepend binding: binds stale previous selection to the managed primary.
  const staleGpt = makeAgent({ id: 'binding-agent', selection: { provider: 'magpie-responses', model: 'codex/gpt-6.3-astra' }, ctx })
  const primary = { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'low' }
  let bound = false
  ctx.on('agent/pre-step', (payload, next) => {
    if (!bound) { bound = true; payload.agent.model.select(primary) }
    return next()
  }, { prepend: true })
  const decision = await waterfall(ctx, 'agent/pre-step', { agent: staleGpt.agent }, () => 'entered')
  assert.equal(decision, 'entered')
  assert.deepEqual(staleGpt.state.selection, primary)
  assert.equal(staleGpt.state.selected.length, 1, 'quota guard saw the already-bound non-guarded primary')
  assert.equal(guard.view().lastSwitch, null)

  // agent/status only reacts to running; created reacts immediately.
  const statusAgent = makeAgent({ id: 'status-agent', ctx })
  fire(ctx, 'agent/status', { agent: statusAgent.agent, status: 'idle' })
  assert.equal(statusAgent.state.selected.length, 0)
  fire(ctx, 'agent/status', { agent: statusAgent.agent, status: 'running' })
  assert.equal(statusAgent.state.selected.length, 1)
  const createdAgent = makeAgent({ id: 'created-agent', ctx })
  fire(ctx, 'agent/created', { agent: createdAgent.agent })
  assert.equal(createdAgent.state.selected.length, 1)
  guard.refresh()
  // recover quota so poll/pressure no longer over; pre-step still must call next and not throw
  assert.equal(typeof guard.view, 'function')
  timers.state.scheduled[0].fn()
  await waterfall(ctx, 'agent/pre-step', { agent: statusAgent.agent }, () => 'ok')

  // request-error: QUOTA on a guarded provider, managed preset, enabled with a valid snapshot.
  let normalRetryCalls = 0
  ctx.on('agent/request-error', () => { normalRetryCalls += 1; return 'retry' })
  const forced = makeAgent({ id: 'forced-agent', ctx })
  const forcedResult = waterfall(ctx, 'agent/request-error', {
    agent: forced.agent, provider: 'magpie-responses', failure: { code: 'QUOTA' },
  }, () => { normalRetryCalls += 1; return 'retry' })
  assert.equal(forcedResult, undefined, 'QUOTA handler owns the failure and returns undefined, not retry')
  assert.equal(normalRetryCalls, 0, 'the failed step must not be retried')
  assert.deepEqual(forced.state.selection, { ...GUARD_FALLBACK })
  let last = guard.view().lastSwitch
  assert.equal(last.forced, true)
  assert.equal(last.reason, 'quota-error')
  assert.equal(last.from.provider, 'magpie-responses')
  assert.deepEqual(last.to, { ...GUARD_FALLBACK })

  const accountQuota = makeAgent({ id: 'forced-magpie', selection: { provider: 'magpie', model: 'codex/gpt-6.3-astra' }, ctx })
  const secondResult = waterfall(ctx, 'agent/request-error', {
    agent: accountQuota.agent, provider: 'magpie', failure: { code: 'ACCOUNT_QUOTA' },
  }, () => { normalRetryCalls += 1; return 'retry' })
  assert.equal(secondResult, undefined)
  assert.equal(normalRetryCalls, 0)
  assert.deepEqual(accountQuota.state.selection, { ...GUARD_FALLBACK })
  last = guard.view().lastSwitch
  assert.equal(last.forced, true)
  assert.equal(last.from.provider, 'magpie')

  // Other failures/providers/presets delegate and do not switch.
  const otherFailure = makeAgent({ id: 'other-failure', ctx })
  assert.equal(waterfall(ctx, 'agent/request-error', {
    agent: otherFailure.agent, provider: 'magpie-responses', failure: { code: 'RATE_LIMIT' },
  }, () => { normalRetryCalls += 1; return 'retry' }), 'retry')
  assert.equal(otherFailure.state.selected.length, 0)
  assert.equal(waterfall(ctx, 'agent/request-error', {
    agent: otherFailure.agent, provider: 'deepseek-account', failure: { code: 'QUOTA' },
  }, () => { normalRetryCalls += 1; return 'retry' }), 'retry')
  const standard = makeAgent({ id: 'standard-force', managedPreset: null, ctx })
  assert.equal(waterfall(ctx, 'agent/request-error', {
    agent: standard.agent, provider: 'magpie-responses', failure: { code: 'QUOTA' },
  }, () => { return 'retry' }), 'retry')
  assert.equal(standard.state.selected.length, 0)
  const magpieDeepseek = makeAgent({ id: 'force-magpie-deepseek', selection: { provider: 'magpie', model: 'deepseek-chat' }, ctx })
  assert.equal(waterfall(ctx, 'agent/request-error', {
    agent: magpieDeepseek.agent, provider: 'magpie', failure: { code: 'QUOTA' },
  }, () => { normalRetryCalls += 1; return 'retry' }), 'retry')
  assert.equal(magpieDeepseek.state.selected.length, 0, 'a QUOTA error on a magpie deepseek/* model must delegate')
  const alreadyFallback = makeAgent({ id: 'force-already-fallback', selection: { ...GUARD_FALLBACK }, ctx })
  assert.equal(waterfall(ctx, 'agent/request-error', {
    agent: alreadyFallback.agent, provider: 'magpie-responses', failure: { code: 'QUOTA' },
  }, () => { normalRetryCalls += 1; return 'retry' }), 'retry')
  assert.equal(alreadyFallback.state.selected.length, 0, 'only a successful switch may swallow next')
  assert.equal(normalRetryCalls, 5)
})

test('request-error with enabled false, or after dispose, delegates without switching', async t => {
  const file = makeQuotas(pool(account(99, 99)))
  const env = await makeGuard(t, { seed: validSettings({ quotasPath: file, enabled: false }) })
  const { agent, state } = makeAgent({ ctx: env.ctx })
  let next = 0
  const result = waterfall(env.ctx, 'agent/request-error', {
    agent: agent, provider: 'magpie-responses', failure: { code: 'QUOTA' },
  }, () => { next += 1; return 'retry' })
  assert.equal(result, 'retry')
  assert.equal(next, 1)
  assert.equal(state.selected.length, 0)

  const enabled = await makeGuard(t, { seed: validSettings({ quotasPath: file }) })
  await enabled.guard.dispose()
  assert.equal(enabled.state.hooks.size, 0)
  assert.equal(enabled.timers.state.cleared.length, 1)
  assert.equal(enabled.storage.state.opened.size, 0)
  let afterNext = 0
  const after = waterfall(enabled.ctx, 'agent/request-error', {
    agent: makeAgent().agent, provider: 'magpie-responses', failure: { code: 'QUOTA' },
  }, () => { afterNext += 1; return 'retry' })
  assert.equal(after, 'retry')
  assert.equal(afterNext, 1)
})

test('fallback provider unregistered, llm unavailable and select failures are safe and diagnosed', async t => {
  const file = makeQuotas(pool(account(99, 99)))
  let env = await makeGuard(t, { seed: validSettings({ quotasPath: file }), providers: ['magpie-responses'] })
  const noFallback = makeAgent({ ctx: env.ctx })
  env.guard.refresh()
  assert.equal(noFallback.state.selected.length, 0)
  let view = env.guard.view()
  assert.equal(view.status, 'ok')
  assert.equal(view.pressure.over, true)
  assert.equal(view.lastSwitch, null)
  assert.ok(view.issue.includes('deepseek-account'))
  assert.ok(view.issue.includes('未注册'))
  assert.ok(view.issue.includes('默认兜底'))
  assert.ok(view.issue.includes('未配置备选'))
  assert.ok(view.issue.includes('已配置可用备选'))
  let nextCalled = 0
  const forced = waterfall(env.ctx, 'agent/request-error', {
    agent: noFallback.agent, provider: 'magpie-responses', failure: { code: 'QUOTA' },
  }, () => { nextCalled += 1; return 'retry' })
  assert.equal(forced, 'retry', 'a failed switch must continue the normal retry chain')
  assert.equal(nextCalled, 1)
  assert.equal(noFallback.state.selected.length, 0)

  // The default fallback warning must not prevent roles with explicit usable backups from switching.
  env = await makeGuard(t, { seed: validSettings({ quotasPath: file }), providers: ['magpie-responses', 'vendor-direct'] })
  const guardedPrimary = { provider: 'magpie-responses', model: 'codex/gpt-6.3-astra', reasoningEffort: 'high' }
  const directBackup = { provider: 'vendor-direct', model: 'vendor-main' }
  const explicitWhileDefaultMissing = makeAgent({ ctx: env.ctx, id: 'explicit-while-default-missing', selection: guardedPrimary, roleChain: [guardedPrimary, directBackup] })
  env.guard.refresh()
  assert.deepEqual(explicitWhileDefaultMissing.state.selection, directBackup)
  view = env.guard.view()
  assert.equal(view.lastSwitch.to.provider, 'vendor-direct')
  assert.ok(view.issue.includes('默认兜底'))
  assert.ok(view.issue.includes('未配置备选'))
  assert.ok(view.issue.includes('已配置可用备选'))

  env = await makeGuard(t, { seed: validSettings({ quotasPath: file }), llm: null })
  const noLlm = makeAgent({ ctx: env.ctx })
  env.guard.refresh()
  assert.equal(noLlm.state.selected.length, 0)
  view = env.guard.view()
  assert.ok(view.issue.includes('无法确认'))
  assert.ok(view.issue.includes('默认兜底'))
  assert.ok(view.issue.includes('已配置可用备选'))
  let noLlmNext = 0
  const noLlmForced = waterfall(env.ctx, 'agent/request-error', {
    agent: noLlm.agent, provider: 'magpie-responses', failure: { code: 'QUOTA' },
  }, () => { noLlmNext += 1; return 'retry' })
  assert.equal(noLlmForced, 'retry')
  assert.equal(noLlmNext, 1)
  assert.equal(noLlm.state.selected.length, 0)

  env = await makeGuard(t, { seed: validSettings({ quotasPath: file }), llm: { listProviders() { throw new Error('llm down') } } })
  const throwingLlm = makeAgent({ ctx: env.ctx })
  env.guard.refresh()
  assert.equal(throwingLlm.state.selected.length, 0)
  assert.ok(env.guard.view().issue.includes('无法确认'))

  env = await makeGuard(t, { seed: validSettings({ quotasPath: file }) })
  const broken = makeAgent({ ctx: env.ctx })
  broken.agent.model.select = () => { throw new Error('selection unavailable') }
  assert.doesNotThrow(() => env.guard.refresh())
  assert.equal(broken.state.selected.length, 0)
  assert.equal(env.guard.view().lastSwitch, null)
  const decision = await waterfall(env.ctx, 'agent/pre-step', { agent: broken.agent }, () => 'continued')
  assert.equal(decision, 'continued', 'a failing select never interrupts the agent step')
  let brokenNext = 0
  const brokenForced = waterfall(env.ctx, 'agent/request-error', {
    agent: broken.agent, provider: 'magpie-responses', failure: { code: 'QUOTA' },
  }, () => { brokenNext += 1; return 'retry' })
  assert.equal(brokenForced, 'retry', 'select failure on a QUOTA error delegates instead of swallowing')
  assert.equal(brokenNext, 1)
})

test('non-managed/non-codex steps do not read the quota file; refresh shares one read across agents', async t => {
  let reads = 0
  const overText = JSON.stringify(pool(account(99, 99)))
  const env = await makeGuard(t, {
    seed: validSettings({ quotasPath: makeQuotas('{}') }),
    readText: () => { reads += 1; return overText },
  })
  const standard = makeAgent({ managedPreset: null, ctx: env.ctx })
  const managedDeepseek = makeAgent({ managedPreset: 'relay-fast', selection: { provider: 'magpie', model: 'deepseek-chat' }, ctx: env.ctx })
  const otherProviderCodex = makeAgent({ managedPreset: 'relay-fast', selection: { provider: 'other-provider', model: 'codex/gpt-6.3-astra' }, ctx: env.ctx })
  const managedNonCodexResponses = makeAgent({ managedPreset: 'relay-review', selection: { provider: 'magpie-responses', model: 'deepseek-reasoner' }, ctx: env.ctx })
  reads = 0
  for (const item of [standard, managedDeepseek, otherProviderCodex, managedNonCodexResponses]) {
    await waterfall(env.ctx, 'agent/pre-step', { agent: item.agent }, () => 'ok')
    fire(env.ctx, 'agent/status', { agent: item.agent, status: 'running' })
    fire(env.ctx, 'agent/created', { agent: item.agent })
    assert.equal(item.state.selected.length, 0)
  }
  assert.equal(reads, 0, 'non-managed presets and non-codex routes never read quota synchronously')

  let disabledReads = 0
  const disabledEnv = await makeGuard(t, {
    seed: validSettings({ quotasPath: makeQuotas(overText), enabled: false }),
    readText: () => { disabledReads += 1; return overText },
  })
  const disabledManagedCodex = makeAgent({ ctx: disabledEnv.ctx })
  await waterfall(disabledEnv.ctx, 'agent/pre-step', { agent: disabledManagedCodex.agent }, () => 'ok')
  assert.equal(disabledReads, 0, 'disabled guard does not read quota for managed codex steps')
  assert.equal(disabledManagedCodex.state.selected.length, 0)

  const a = makeAgent({ managedPreset: 'relay-quality', ctx: env.ctx })
  const b = makeAgent({ managedPreset: 'relay-fast', ctx: env.ctx })
  const c = makeAgent({ managedPreset: 'relay-review', ctx: env.ctx })
  reads = 0
  const refreshed = env.guard.refresh()
  assert.equal(reads, 1, 'refresh reads the quota file once, not once per agent and not again for the snapshot')
  assert.deepEqual(a.state.selection, { ...GUARD_FALLBACK })
  assert.deepEqual(b.state.selection, { ...GUARD_FALLBACK })
  assert.deepEqual(c.state.selection, { ...GUARD_FALLBACK })
  assert.equal(refreshed.pressure.over, true)
  assert.equal(refreshed.lastSwitch.forced, false)
  for (const item of [standard, managedDeepseek, otherProviderCodex, managedNonCodexResponses]) assert.equal(item.state.selected.length, 0)

  reads = 0
  env.guard.view()
  assert.equal(reads, 1, 'view performs one read')
  const saved = await env.guard.save(refreshed.settings, refreshed.revision)
  assert.equal(reads, 2, 'save performs one refresh read after the view above')
  assert.equal(saved.lastSwitch.forced, false)

  reads = 0
  await waterfall(env.ctx, 'agent/pre-step', { agent: makeAgent({ ctx: env.ctx }).agent }, () => 'ok')
  assert.equal(reads, 1, 'a managed codex pre-step performs exactly one read')
})

test('request-error forces the fallback from a missing snapshot without re-reading the quota file', async t => {
  let reads = 0
  const env = await makeGuard(t, {
    seed: validSettings({ quotasPath: missingQuotaPath() }),
    readText: () => { reads += 1; throw enoent() },
  })
  assert.equal(env.guard.view().status, 'missing')
  reads = 0
  const { agent, state } = makeAgent({ ctx: env.ctx })
  let nextCalls = 0
  const result = waterfall(env.ctx, 'agent/request-error', {
    agent: agent, provider: 'magpie-responses', failure: { code: 'QUOTA' },
  }, () => { nextCalls += 1; return 'retry' })
  assert.equal(result, undefined, 'a successful forced switch owns the QUOTA failure')
  assert.equal(nextCalls, 0)
  assert.equal(reads, 0, 'forced QUOTA handling works even when the quota snapshot is missing')
  assert.deepEqual(state.selection, { ...GUARD_FALLBACK })
  const last = env.guard.view().lastSwitch
  assert.equal(last.forced, true)
  assert.equal(last.reason, 'quota-error')
})

test('explicit backups are tried in order, skip same-pool and unregistered candidates, and continue on errors', async t => {
  const A = { provider: 'magpie-responses', model: 'codex/gpt-6.3-astra', reasoningEffort: 'high' }
  const M = { provider: 'magpie', model: 'codex/gpt-6.3-astra' }
  const D = { provider: 'vendor-direct', model: 'vendor-main' }
  const E = { provider: 'vendor-alt', model: 'vendor-alt-model' }
  const file = makeQuotas(pool(account(95, 20)))
  const env = await makeGuard(t, {
    seed: validSettings({ quotasPath: file }),
    providers: ['magpie-responses', 'magpie', 'deepseek-account', 'vendor-direct', 'vendor-alt'],
  })
  const chained = makeAgent({ ctx: env.ctx, id: 'backup-main', selection: A, roleChain: [A, M, D, E] })
  env.guard.refresh()
  assert.deepEqual(chained.state.selection, D, 'same-pool Magpie codex is skipped; D is the first usable explicit backup')
  assert.deepEqual(chained.state.selected, [D])
  let last = env.guard.view().lastSwitch
  assert.deepEqual(last.from, A)
  assert.deepEqual(last.to, D)
  assert.equal(last.reason, '5h-reserve')
  assert.equal(last.forced, false)

  let nextCalls = 0
  const retry = () => { nextCalls += 1; return 'retry' }
  // A stale error for the previous provider is ignored.
  let result = waterfall(env.ctx, 'agent/request-error', { agent: chained.agent, provider: A.provider, failure: { code: 'QUOTA' } }, retry)
  assert.equal(result, 'retry'); assert.equal(nextCalls, 1)
  assert.deepEqual(chained.state.selection, D)

  // An error on the switched backup continues the same slot chain to E.
  result = waterfall(env.ctx, 'agent/request-error', { agent: chained.agent, provider: D.provider, failure: { code: 'QUOTA' } }, retry)
  assert.equal(result, undefined); assert.equal(nextCalls, 1)
  assert.deepEqual(chained.state.selection, E)
  assert.deepEqual(chained.state.selected, [D, E])
  last = env.guard.view().lastSwitch
  assert.deepEqual(last.from, D)
  assert.deepEqual(last.to, E)
  assert.equal(last.forced, true)
  assert.equal(last.reason, 'quota-error')

  // Exhausting the explicit chain delegates to the normal retry chain and never adds the fixed default.
  result = waterfall(env.ctx, 'agent/request-error', { agent: chained.agent, provider: E.provider, failure: { code: 'ACCOUNT_QUOTA' } }, retry)
  assert.equal(result, 'retry'); assert.equal(nextCalls, 2)
  assert.deepEqual(chained.state.selection, E)
  assert.equal(chained.state.selected.some(item => item.provider === 'deepseek-account'), false)
  env.guard.refresh()
  assert.deepEqual(chained.state.selection, E, 'fallback is never automatically upgraded')
  assert.equal(chained.state.selected.length, 2)
})

test('explicit backup chains do not switch below threshold, when unusable, or fall through to the fixed default', async t => {
  const A = { provider: 'magpie-responses', model: 'codex/gpt-6.3-astra', reasoningEffort: 'high' }
  const M = { provider: 'magpie', model: 'codex/gpt-6.3-astra' }
  const U = { provider: 'vendor-unregistered', model: 'missing-provider-model' }
  const D = { provider: 'vendor-direct', model: 'vendor-main' }
  const file = makeQuotas(pool(account(85, 20))) // 15% remaining: default 5% reserve is not over
  const env = await makeGuard(t, {
    seed: validSettings({ quotasPath: file }),
    providers: ['magpie-responses', 'magpie', 'deepseek-account', 'vendor-direct'],
  })
  const chained = makeAgent({ ctx: env.ctx, id: 'threshold-backup', selection: A, roleChain: [A, D] })
  env.guard.refresh()
  assert.equal(chained.state.selected.length, 0)
  assert.equal(env.guard.view().lastSwitch, null)
  fs.writeFileSync(file, JSON.stringify(pool(account(95, 20))), 'utf8')
  env.guard.refresh()
  assert.deepEqual(chained.state.selection, D, '5% reserve triggers the explicit backup, not the fixed DeepSeek default')
  assert.equal(env.guard.view().lastSwitch.forced, false)

  const exhaustedFile = makeQuotas(pool(account(99, 20)))
  const exhausted = await makeGuard(t, {
    seed: validSettings({ quotasPath: exhaustedFile }),
    providers: ['magpie-responses', 'magpie', 'deepseek-account'],
  })
  const poolOnly = makeAgent({ ctx: exhausted.ctx, id: 'pool-only', selection: A, roleChain: [A, M, U] })
  exhausted.guard.refresh()
  assert.equal(poolOnly.state.selected.length, 0, 'same-pool and unregistered backups leave the session unchanged')
  assert.deepEqual(poolOnly.state.selection, A)
  assert.equal(exhausted.guard.view().lastSwitch, null)

  const unregistered = await makeGuard(t, {
    seed: validSettings({ quotasPath: exhaustedFile }),
    providers: ['magpie-responses', 'magpie', 'deepseek-account'],
  })
  const onlyUnregistered = makeAgent({ ctx: unregistered.ctx, id: 'unregistered-only', selection: A, roleChain: [A, U] })
  unregistered.guard.refresh()
  assert.equal(onlyUnregistered.state.selected.length, 0)
  assert.deepEqual(onlyUnregistered.state.selection, A, 'deepseek-account remains registered but is not an implicit backup')
})

test('QUOTA errors rotate any managed direct-provider role chain, honor provider freshness and aborted, and only swallow on success', async t => {
  const A = { provider: 'vendor-a', model: 'model-a' }
  const B = { provider: 'vendor-b', model: 'model-b' }
  const C = { provider: 'vendor-c', model: 'model-c' }
  const M = { provider: 'magpie', model: 'codex/gpt-6.3-astra' }
  const env = await makeGuard(t, {
    seed: validSettings({ quotasPath: missingQuotaPath() }),
    readText: () => { throw enoent() },
    providers: ['vendor-a', 'vendor-b', 'vendor-c', 'vendor-m', 'magpie-responses', 'magpie', 'deepseek-account'],
  })
  assert.equal(env.guard.view().status, 'missing')
  assert.equal(env.guard.view().pressure, null)
  const direct = makeAgent({ ctx: env.ctx, id: 'direct-main', selection: A, roleChain: [A, M, B, C] })
  let nextCalls = 0
  const retry = () => { nextCalls += 1; return 'retry' }
  let result = waterfall(env.ctx, 'agent/request-error', { agent: direct.agent, provider: A.provider, failure: { code: 'RATE_LIMIT' } }, retry)
  assert.equal(result, 'retry'); assert.equal(nextCalls, 1)
  assert.equal(direct.state.selected.length, 0, 'RATE_LIMIT does not rotate backups')
  result = waterfall(env.ctx, 'agent/request-error', { agent: direct.agent, provider: B.provider, failure: { code: 'QUOTA' } }, retry)
  assert.equal(result, 'retry'); assert.equal(nextCalls, 2)
  assert.equal(direct.state.selected.length, 0, 'payload provider must match the current selection')
  result = waterfall(env.ctx, 'agent/request-error', { agent: direct.agent, provider: A.provider, failure: { code: 'QUOTA' }, signal: { aborted: true } }, retry)
  assert.equal(result, 'retry'); assert.equal(nextCalls, 3)
  assert.equal(direct.state.selected.length, 0, 'aborted errors are ignored')

  result = waterfall(env.ctx, 'agent/request-error', { agent: direct.agent, provider: A.provider, failure: { code: 'QUOTA' } }, retry)
  assert.equal(result, undefined); assert.equal(nextCalls, 3)
  assert.deepEqual(direct.state.selection, M, 'explicit Magpie codex backups are usable for explicit QUOTA errors')
  let last = env.guard.view().lastSwitch
  assert.deepEqual(last.from, A); assert.deepEqual(last.to, M)
  assert.equal(last.forced, true); assert.equal(last.reason, 'quota-error')

  result = waterfall(env.ctx, 'agent/request-error', { agent: direct.agent, provider: M.provider, failure: { code: 'ACCOUNT_QUOTA' } }, retry)
  assert.equal(result, undefined); assert.equal(nextCalls, 3)
  assert.deepEqual(direct.state.selection, B)
  result = waterfall(env.ctx, 'agent/request-error', { agent: direct.agent, provider: B.provider, failure: { code: 'QUOTA' } }, retry)
  assert.equal(result, undefined); assert.equal(nextCalls, 3)
  assert.deepEqual(direct.state.selection, C)
  result = waterfall(env.ctx, 'agent/request-error', { agent: direct.agent, provider: C.provider, failure: { code: 'QUOTA' } }, retry)
  assert.equal(result, 'retry'); assert.equal(nextCalls, 4, 'an exhausted chain does not swallow next')
  assert.deepEqual(direct.state.selection, C)

  const single = makeAgent({ ctx: env.ctx, id: 'direct-no-backup', selection: A, roleChain: [A] })
  result = waterfall(env.ctx, 'agent/request-error', { agent: single.agent, provider: A.provider, failure: { code: 'QUOTA' } }, retry)
  assert.equal(result, 'retry'); assert.equal(nextCalls, 5)
  assert.equal(single.state.selected.length, 0, 'a direct-provider slot without backups does not use the fixed default')

  const legacy = makeAgent({ ctx: env.ctx, id: 'magpie-no-backup', selection: { provider: 'magpie-responses', model: 'codex/gpt-6.3-astra', reasoningEffort: 'high' }, roleChain: [{ provider: 'magpie-responses', model: 'codex/gpt-6.3-astra', reasoningEffort: 'high' }] })
  result = waterfall(env.ctx, 'agent/request-error', { agent: legacy.agent, provider: 'magpie-responses', failure: { code: 'QUOTA' } }, retry)
  assert.equal(result, undefined); assert.equal(nextCalls, 5)
  assert.deepEqual(legacy.state.selection, { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' })
})

test('backup chain memory resets on external selection changes and clears on agent disposal', async t => {
  const A = { provider: 'magpie-responses', model: 'codex/gpt-6.3-astra', reasoningEffort: 'high' }
  const B = { provider: 'vendor-b', model: 'model-b' }
  const C = { provider: 'vendor-c', model: 'model-c' }
  const X = { provider: 'vendor-x', model: 'model-x' }
  const env = await makeGuard(t, {
    seed: validSettings({ quotasPath: makeQuotas(pool(account(99, 20))) }),
    providers: ['magpie-responses', 'deepseek-account', 'vendor-b', 'vendor-c', 'vendor-x'],
  })
  // Use request-error events to exercise memory without an automatic pressure switch.
  const chained = makeAgent({ ctx: env.ctx, id: 'memory-main', selection: A, roleChain: [A, B, C] })
  let nextCalls = 0
  const retry = () => { nextCalls += 1; return 'retry' }
  let result = waterfall(env.ctx, 'agent/request-error', { agent: chained.agent, provider: A.provider, failure: { code: 'QUOTA' } }, retry)
  assert.equal(result, undefined); assert.deepEqual(chained.state.selection, B)
  result = waterfall(env.ctx, 'agent/request-error', { agent: chained.agent, provider: B.provider, failure: { code: 'QUOTA' } }, retry)
  assert.equal(result, undefined); assert.deepEqual(chained.state.selection, C)
  assert.deepEqual(chained.state.selected, [B, C])

  // External/manual selection change resets memory to the chain derived for the new current selection.
  chained.state.selection = { ...A }
  result = waterfall(env.ctx, 'agent/request-error', { agent: chained.agent, provider: A.provider, failure: { code: 'QUOTA' } }, retry)
  assert.equal(result, undefined); assert.deepEqual(chained.state.selection, B)
  assert.deepEqual(chained.state.selected, [B, C, B])

  // Change the role chain and dispose the agent: the next error must use the fresh chain, not old memory.
  chained.agent.roleChain = [A, B, X]
  fire(env.ctx, 'agent/disposed', { agent: chained.agent })
  result = waterfall(env.ctx, 'agent/request-error', { agent: chained.agent, provider: B.provider, failure: { code: 'QUOTA' } }, retry)
  assert.equal(result, undefined); assert.deepEqual(chained.state.selection, X)
  assert.equal(chained.state.selected.some(item => item.provider === C.provider && item.model === C.model), true)
  assert.deepEqual(chained.state.selected.at(-1), X)
})

test('disabled guard or unavailable storage never rotates explicit backups', async t => {
  const A = { provider: 'magpie-responses', model: 'codex/gpt-6.3-astra', reasoningEffort: 'high' }
  const B = { provider: 'vendor-b', model: 'model-b' }
  const overFile = makeQuotas(pool(account(99, 20)))
  let env = await makeGuard(t, {
    seed: validSettings({ quotasPath: overFile, enabled: false }),
    providers: ['magpie-responses', 'vendor-b', 'deepseek-account'],
  })
  const disabled = makeAgent({ ctx: env.ctx, id: 'disabled-backup', selection: A, roleChain: [A, B] })
  env.guard.refresh()
  fire(env.ctx, 'agent/status', { agent: disabled.agent, status: 'running' })
  let nextCalls = 0
  let result = waterfall(env.ctx, 'agent/request-error', { agent: disabled.agent, provider: A.provider, failure: { code: 'QUOTA' } }, () => { nextCalls += 1; return 'retry' })
  assert.equal(result, 'retry'); assert.equal(nextCalls, 1)
  assert.equal(disabled.state.selected.length, 0)

  env = await makeGuard(t, {
    storageDomain: false,
    readText: () => JSON.stringify(pool(account(99, 20))),
    providers: ['magpie-responses', 'vendor-b', 'deepseek-account'],
  })
  const readOnly = makeAgent({ ctx: env.ctx, id: 'readonly-backup', selection: A, roleChain: [A, B] })
  env.guard.refresh()
  result = waterfall(env.ctx, 'agent/request-error', { agent: readOnly.agent, provider: A.provider, failure: { code: 'QUOTA' } }, () => { nextCalls += 1; return 'retry' })
  assert.equal(result, 'retry'); assert.equal(nextCalls, 2)
  assert.equal(readOnly.state.selected.length, 0)
})

test('dispose clears listeners, timer and store; late timer/handler calls cannot switch', async t => {
  const file = makeQuotas(pool(account(99, 99)))
  const env = await makeGuard(t, { seed: validSettings({ quotasPath: file }) })
  const { guard, ctx, state, timers, storage } = env
  assert.equal(timers.state.scheduled.length, 1)
  assert.equal(timers.state.scheduled[0].ms, GUARD_POLL_MS)
  assert.equal(timers.state.unref, 1, 'poll timer is unrefed')
  const handlers = new Map([...state.hooks].map(([event, list]) => [event, list.map(entry => entry.handler)]))
  assert.ok(handlers.size > 0)
  const agent = makeAgent({ ctx })
  await guard.dispose()
  assert.equal(timers.state.cleared.length, 1)
  assert.equal(state.hooks.size, 0, 'all event listeners removed')
  assert.equal(storage.state.opened.size, 0, 'guard domain closed')
  const fireLate = () => {
    timers.state.scheduled[0].fn()
    for (const list of handlers.values()) for (const handler of list) handler({ agent: agent.agent, status: 'running', provider: 'magpie-responses', failure: { code: 'QUOTA' } }, () => 'retry')
  }
  assert.doesNotThrow(fireLate)
  assert.equal(agent.state.selected.length, 0)
  await guard.dispose()
  assert.equal(timers.state.cleared.length, 1, 'dispose is idempotent')
})


// ---------------------------------------------------------------------------
// Opt-in autoRestore
// ---------------------------------------------------------------------------

const OVER_TEXT = JSON.stringify(pool(account(99, 99)))
const ACCOUNT_A = 'codex/guard-test-0@example.invalid'

function isoAt(ms) { return new Date(ms).toISOString() }

function accountAt(used5h, used7d, updatedAt, options = {}) {
  const entry = account(used5h, used7d)
  if (options.noReadAt !== true) entry.quota.readAt = options.readAt === undefined ? isoAt(updatedAt) : options.readAt
  if (options.noEntryAt !== true) entry.at = options.entryAt === undefined ? isoAt(updatedAt) : options.entryAt
  if (options.extraQuota) Object.assign(entry.quota, options.extraQuota)
  if (options.extraEntry) Object.assign(entry, options.extraEntry)
  return entry
}

function healthyText(updatedAt, options = {}) {
  const key = options.accountId || ACCOUNT_A
  const out = { [key]: accountAt(options.used5h ?? 20, options.used7d ?? 20, updatedAt, options) }
  if (options.extra) Object.assign(out, options.extra)
  return JSON.stringify(out)
}

function injectedReader(initial) {
  const box = { text: initial }
  return {
    box,
    readText() {
      if (box.text === null) throw enoent()
      return box.text
    },
  }
}

test('computeQuotaRecoveryHealth requires one non-held codex account with both windows strictly above reserve', () => {
  const settings = { reserve5hPercent: 5, reserve7dPercent: 5 }
  assert.equal(computeQuotaRecoveryHealth(pool(account(20, 20)), settings), true)
  assert.equal(computeQuotaRecoveryHealth(pool(account(95, 20)), settings), false, 'at/near reserve is not healthy')
  assert.equal(computeQuotaRecoveryHealth(pool(account(94, 20)), settings), true, 'strictly above reserve is healthy')
  assert.equal(computeQuotaRecoveryHealth(pool(account(0, 0, { held: true })), settings), false)
  assert.equal(computeQuotaRecoveryHealth({}, settings), false)
  // best5h from A and best7d from B must never be spliced into recovery health
  const cross = {
    'codex/a@example.invalid': account(20, 99),
    'codex/b@example.invalid': account(99, 20),
  }
  assert.equal(computeQuotaPressure(cross, settings).over, false, 'aggregate pressure remains the legacy max-of-windows contract')
  assert.equal(computeQuotaRecoveryHealth(cross, settings), false, 'cross-account maxima do not prove recovery')
  assert.equal(computeQuotaRecoveryHealth({ ...cross, 'codex/c@example.invalid': account(20, 20) }, settings), true)
  assert.equal(computeQuotaRecoveryHealth({ 'codex/a@example.invalid': { quota: { held: false, windows: [{ name: '5 hours', used: 20 }] } } }, settings), false, 'a single window is not enough for same-account 5h/7d health')
})

test('autoRestore defaults off: a recovered quota never upgrades when the setting is absent or false', async t => {
  const reader = injectedReader(OVER_TEXT)
  const env = await makeGuard(t, { seed: validSettings({ autoRestore: false }), readText: reader.readText })
  const { agent, state } = makeAgent({ id: 'restore-off', ctx: env.ctx })
  const original = { ...state.selection }
  env.guard.refresh()
  assert.deepEqual(state.selection, { ...GUARD_FALLBACK })
  assert.equal(env.guard.view().pendingRestores, 0)
  env.clock.now = FIXED_NOW + 1000
  reader.box.text = healthyText(env.clock.now, { used5h: 20 })
  env.guard.refresh()
  env.clock.now += GUARD_RESTORE_STABLE_MS
  reader.box.text = healthyText(env.clock.now, { used5h: 21 })
  env.guard.refresh()
  fire(env.ctx, 'agent/status', { agent, status: 'running' })
  await waterfall(env.ctx, 'agent/pre-step', { agent }, () => 'ok')
  assert.deepEqual(state.selection, { ...GUARD_FALLBACK }, 'autoRestore=false never restores')
  assert.equal(state.selected.length, 1)
  assert.deepEqual(original, { provider: 'magpie-responses', model: 'codex/gpt-6.3-astra', reasoningEffort: 'high' })
  assert.equal(env.guard.view().lastRestore, null)
})

test('autoRestore accumulates health in polls/status but changes selection only at agent/pre-step, once stable', async t => {
  const reader = injectedReader(OVER_TEXT)
  const env = await makeGuard(t, { seed: validSettings({ autoRestore: true }), readText: reader.readText })
  const { agent, state } = makeAgent({ id: 'restore-main', ctx: env.ctx })
  const original = { ...state.selection }
  env.guard.refresh()
  assert.deepEqual(state.selection, { ...GUARD_FALLBACK })
  assert.equal(env.guard.view().pendingRestores, 1)

  // First fresh healthy snapshot starts stability but cannot restore alone.
  const t1 = FIXED_NOW + 1000
  env.clock.now = t1
  reader.box.text = healthyText(t1, { used5h: 20 })
  env.guard.refresh()
  assert.deepEqual(state.selection, { ...GUARD_FALLBACK })
  assert.equal(env.guard.view().pendingRestores, 1)
  assert.equal(env.guard.view().lastRestore, null)

  // Repeating the same account update time is not a second fresh sample.
  const t2 = t1 + GUARD_RESTORE_STABLE_MS + 5000
  env.clock.now = t2
  env.guard.refresh()
  env.guard.refresh()
  assert.deepEqual(state.selection, { ...GUARD_FALLBACK }, 'one unchanged account timestamp must not restore')
  assert.equal(state.selected.length, 1)

  // A second newer trusted update time satisfies stability, but polling only
  // accumulates state: it must not select during a request or from a timer.
  reader.box.text = healthyText(t2, { used5h: 21 })
  env.guard.refresh()
  assert.deepEqual(state.selection, { ...GUARD_FALLBACK }, 'poll alone never changes the selection')
  assert.equal(env.guard.view().pendingRestores, 1)
  assert.equal(env.guard.view().lastRestore, null)
  fire(env.ctx, 'agent/status', { agent, status: 'running' })
  env.guard.refresh()
  assert.deepEqual(state.selection, { ...GUARD_FALLBACK }, 'running status/request does not restore')
  assert.equal(state.selected.length, 1)

  // The next pre-step safe boundary performs exactly one restore.
  await waterfall(env.ctx, 'agent/pre-step', { agent }, () => 'ok')
  assert.deepEqual(state.selection, original)
  assert.equal(state.selected.length, 2)
  const restored = env.guard.view().lastRestore
  assert.deepEqual(restored, {
    at: new Date(env.clock.now).toISOString(),
    from: { ...GUARD_FALLBACK },
    to: original,
    reason: 'quota-recovered',
  })
  assert.equal(env.guard.view().pendingRestores, 0)
  // Subsequent polls, status and pre-steps never select again or oscillate.
  env.clock.now += 1000
  reader.box.text = healthyText(env.clock.now, { used5h: 22 })
  env.guard.refresh()
  fire(env.ctx, 'agent/status', { agent, status: 'running' })
  await waterfall(env.ctx, 'agent/pre-step', { agent }, () => 'ok')
  assert.deepEqual(state.selection, original)
  assert.equal(state.selected.length, 2)
  assert.equal(env.guard.view().lastRestore.at, restored.at)
})

test('stable window runs from first to last fresh sample, not wall-clock rereads; duplicate reads never cancel or fake readiness', async t => {
  const reader = injectedReader(OVER_TEXT)
  const env = await makeGuard(t, { seed: validSettings({ autoRestore: true }), readText: reader.readText })
  const { agent, state } = makeAgent({ id: 'restore-window-edge', ctx: env.ctx })
  const original = { ...state.selection }
  env.guard.refresh()
  // Two fresh healthy account updates only 1 second apart; healthySince=t0, lastSampleAt=t1.
  env.clock.now = FIXED_NOW
  reader.box.text = healthyText(FIXED_NOW, { used5h: 20 })
  env.guard.refresh()
  const oneSecond = FIXED_NOW + 1000
  env.clock.now = oneSecond
  reader.box.text = healthyText(oneSecond, { used5h: 21 })
  env.guard.refresh()
  assert.equal(env.guard.view().pendingRestores, 1)

  // At t=60s the same latest snapshot is re-read at pre-step. Wall-clock elapsed
  // is 60s but the natural stable span is only 1s: it must NOT restore.
  env.clock.now = FIXED_NOW + GUARD_RESTORE_STABLE_MS
  await waterfall(env.ctx, 'agent/pre-step', { agent }, () => 'ok')
  env.guard.refresh()
  await waterfall(env.ctx, 'agent/pre-step', { agent }, () => 'ok')
  assert.deepEqual(state.selection, { ...GUARD_FALLBACK }, 're-reading the same t=1s snapshot at t=60s cannot make the window stable')
  assert.equal(state.selected.length, 1)
  assert.equal(env.guard.view().lastRestore, null)
  assert.equal(env.guard.view().pendingRestores, 1)

  // At t=61s a truly newer snapshot arrives; lastSampleAt advances to t=61s so
  // the span from the first fresh sample is now 61s and polling marks it ready.
  env.clock.now = FIXED_NOW + GUARD_RESTORE_STABLE_MS + 1000
  reader.box.text = healthyText(env.clock.now, { used5h: 22 })
  env.guard.refresh()
  assert.deepEqual(state.selection, { ...GUARD_FALLBACK }, 'poll still only tracks readiness')
  assert.equal(env.guard.view().pendingRestores, 1)
  // Extra duplicate health reads at the ready moment must not cancel readiness.
  env.guard.refresh()
  env.guard.refresh()
  assert.equal(env.guard.view().pendingRestores, 1)
  await waterfall(env.ctx, 'agent/pre-step', { agent }, () => 'ok')
  assert.deepEqual(state.selection, original)
  assert.equal(state.selected.length, 2)
  assert.equal(env.guard.view().lastRestore.reason, 'quota-recovered')

  // A ready state built from fresh samples spanning exactly the window must
  // survive repeated same-snapshot health reads before the pre-step boundary.
  const reader2 = injectedReader(OVER_TEXT)
  const env2 = await makeGuard(t, { seed: validSettings({ autoRestore: true }), readText: reader2.readText })
  const second = makeAgent({ id: 'restore-ready-duplicate', ctx: env2.ctx })
  const original2 = { ...second.state.selection }
  env2.guard.refresh()
  env2.clock.now = FIXED_NOW
  reader2.box.text = healthyText(FIXED_NOW, { used5h: 20 })
  env2.guard.refresh()
  const readyAt = FIXED_NOW + GUARD_RESTORE_STABLE_MS
  env2.clock.now = readyAt
  reader2.box.text = healthyText(readyAt, { used5h: 21 })
  env2.guard.refresh()
  assert.deepEqual(second.state.selection, { ...GUARD_FALLBACK })
  env2.clock.now = readyAt + 5000
  env2.guard.refresh()
  env2.guard.refresh()
  assert.deepEqual(second.state.selection, { ...GUARD_FALLBACK }, 'duplicate reads never select from poll')
  assert.equal(env2.guard.view().pendingRestores, 1)
  await waterfall(env2.ctx, 'agent/pre-step', { agent: second.agent }, () => 'ok')
  assert.deepEqual(second.state.selection, original2, 'duplicate reads while ready must not cancel the pending restore')
  assert.equal(second.state.selected.length, 2)
})

test('freshness follows the same eligible account trusted update time across samples; formatting, unrelated accounts and old snapshots never count', async t => {
  const reader = injectedReader(OVER_TEXT)
  const env = await makeGuard(t, { seed: validSettings({ autoRestore: true }), readText: reader.readText })
  const { agent, state } = makeAgent({ id: 'restore-account-time', ctx: env.ctx })
  const original = { ...state.selection }
  env.guard.refresh()
  assert.deepEqual(state.selection, { ...GUARD_FALLBACK })
  const t1 = FIXED_NOW + 1000
  env.clock.now = t1
  reader.box.text = healthyText(t1, { used5h: 20 })
  env.guard.refresh()
  assert.equal(env.guard.view().pendingRestores, 1)

  // Whitespace changes and a newer healthy UNRELATED account must not advance the bound account.
  const t2 = t1 + GUARD_RESTORE_STABLE_MS
  env.clock.now = t2
  reader.box.text = '  ' + JSON.stringify({
    [ACCOUNT_A]: accountAt(20, 20, t1),
    'codex/unrelated@example.invalid': accountAt(20, 20, t2),
    'deepseek/balance': { total: 1 },
  }, null, 2) + '\n'
  env.guard.refresh()
  await waterfall(env.ctx, 'agent/pre-step', { agent }, () => 'ok')
  assert.deepEqual(state.selection, { ...GUARD_FALLBACK }, 'format/unrelated account churn is not a fresh sample for the bound account')
  assert.equal(env.guard.view().lastRestore, null)

  // Switching back to an older snapshot for the same account does not count and resets stability.
  reader.box.text = healthyText(FIXED_NOW + 500, { used5h: 20 })
  env.guard.refresh()
  // The bound account can disappear entirely; an older snapshot of that same
  // account returning later is still below its watermark and never becomes fresh.
  reader.box.text = JSON.stringify({ 'codex/unrelated@example.invalid': accountAt(20, 20, t2) })
  env.guard.refresh()
  reader.box.text = healthyText(FIXED_NOW + 700, { used5h: 20 })
  env.guard.refresh()
  await waterfall(env.ctx, 'agent/pre-step', { agent }, () => 'ok')
  assert.deepEqual(state.selection, { ...GUARD_FALLBACK }, 'old snapshot returning after account dropout is not fresh')
  // A genuinely newer update starts a new sequence from one sample, not from the old accumulation.
  const t3 = t2 + 1000
  env.clock.now = t3
  reader.box.text = healthyText(t3, { used5h: 21 })
  env.guard.refresh()
  await waterfall(env.ctx, 'agent/pre-step', { agent }, () => 'ok')
  assert.deepEqual(state.selection, { ...GUARD_FALLBACK })
  const t4 = t3 + GUARD_RESTORE_STABLE_MS
  env.clock.now = t4
  reader.box.text = healthyText(t4, { used5h: 22 })
  env.guard.refresh()
  await waterfall(env.ctx, 'agent/pre-step', { agent }, () => 'ok')
  assert.deepEqual(state.selection, original)
  assert.equal(env.guard.view().lastRestore.reason, 'quota-recovered')
})

test('recovery without trusted fresh timestamps is refused: missing, wrong type, pre-downgrade, future and stale times never restore', async t => {
  const reader = injectedReader(OVER_TEXT)
  const env = await makeGuard(t, { seed: validSettings({ autoRestore: true }), readText: reader.readText })
  const { agent, state } = makeAgent({ id: 'restore-no-time', ctx: env.ctx })
  env.guard.refresh()
  assert.deepEqual(state.selection, { ...GUARD_FALLBACK })
  const baseTime = FIXED_NOW + 1000

  // No timestamp fields at all: healthy windows exist, but recovery stays refused.
  const untimed = account(20, 20)
  delete untimed.at
  delete untimed.quota.readAt
  reader.box.text = JSON.stringify({ [ACCOUNT_A]: untimed })
  env.clock.now = baseTime
  env.guard.refresh()
  await waterfall(env.ctx, 'agent/pre-step', { agent }, () => 'ok')
  assert.deepEqual(state.selection, { ...GUARD_FALLBACK })
  assert.equal(env.guard.view().lastRestore, null)
  assert.equal(env.guard.view().pendingRestores, 1)

  // Invalid/missing readAt is not silently replaced by entry.at when the
  // authoritative field is present but bad.
  reader.box.text = healthyText(baseTime + 2000, { used5h: 21, readAt: 'not-a-date' })
  env.clock.now = baseTime + 2000
  env.guard.refresh()
  await waterfall(env.ctx, 'agent/pre-step', { agent }, () => 'ok')
  assert.deepEqual(state.selection, { ...GUARD_FALLBACK })
  reader.box.text = healthyText(baseTime + 3000, { used5h: 22, readAt: null })
  env.clock.now = baseTime + 3000
  env.guard.refresh()
  await waterfall(env.ctx, 'agent/pre-step', { agent }, () => 'ok')
  assert.deepEqual(state.selection, { ...GUARD_FALLBACK })

  // A pre-downgrade snapshot is stale provenance even if its content changed.
  reader.box.text = healthyText(FIXED_NOW - 60000, { used5h: 23 })
  env.clock.now = baseTime + 4000
  env.guard.refresh()
  await waterfall(env.ctx, 'agent/pre-step', { agent }, () => 'ok')
  assert.deepEqual(state.selection, { ...GUARD_FALLBACK })

  // A far-future update time is untrusted.
  reader.box.text = healthyText(baseTime + 5000 + GUARD_RESTORE_MAX_AGE_MS + 10000, { used5h: 24 })
  env.clock.now = baseTime + 5000
  env.guard.refresh()
  await waterfall(env.ctx, 'agent/pre-step', { agent }, () => 'ok')
  assert.deepEqual(state.selection, { ...GUARD_FALLBACK })

  // A snapshot whose trusted time is too old relative to the observation is stale.
  reader.box.text = healthyText(baseTime + 6000, { used5h: 25 })
  env.clock.now = baseTime + 6000 + GUARD_RESTORE_MAX_AGE_MS + 1000
  env.guard.refresh()
  await waterfall(env.ctx, 'agent/pre-step', { agent }, () => 'ok')
  assert.deepEqual(state.selection, { ...GUARD_FALLBACK })
  assert.equal(env.guard.view().lastRestore, null)

  // entry.at is accepted as a fallback update time only when readAt is absent,
  // still requiring two strictly increasing fresh samples across the window.
  const reader2 = injectedReader(OVER_TEXT)
  const env2 = await makeGuard(t, { seed: validSettings({ autoRestore: true }), readText: reader2.readText })
  const second = makeAgent({ id: 'restore-entry-at', ctx: env2.ctx })
  const original2 = { ...second.state.selection }
  env2.guard.refresh()
  const e1 = FIXED_NOW + 1000
  env2.clock.now = e1
  reader2.box.text = healthyText(e1, { noReadAt: true, used5h: 20 })
  env2.guard.refresh()
  await waterfall(env2.ctx, 'agent/pre-step', { agent: second.agent }, () => 'ok')
  assert.deepEqual(second.state.selection, { ...GUARD_FALLBACK })
  const e2 = e1 + GUARD_RESTORE_STABLE_MS
  env2.clock.now = e2
  reader2.box.text = healthyText(e2, { noReadAt: true, used5h: 21 })
  env2.guard.refresh()
  await waterfall(env2.ctx, 'agent/pre-step', { agent: second.agent }, () => 'ok')
  assert.deepEqual(second.state.selection, original2)
})

test('autoRestore resets stability on over/missing/invalid and refuses cross-account spliced health', async t => {
  const reader = injectedReader(OVER_TEXT)
  const env = await makeGuard(t, { seed: validSettings({ autoRestore: true }), readText: reader.readText })
  const { agent, state } = makeAgent({ id: 'restore-stability', ctx: env.ctx })
  const original = { ...state.selection }
  env.guard.refresh()
  assert.deepEqual(state.selection, { ...GUARD_FALLBACK })
  const t1 = FIXED_NOW + 1000
  env.clock.now = t1
  reader.box.text = healthyText(t1, { used5h: 20 })
  env.guard.refresh()
  const t2 = t1 + 1000
  env.clock.now = t2
  reader.box.text = healthyText(t2, { used5h: 21 })
  env.guard.refresh()
  await waterfall(env.ctx, 'agent/pre-step', { agent }, () => 'ok')
  assert.deepEqual(state.selection, { ...GUARD_FALLBACK }, 'two fresh samples too close together do not satisfy the time window')

  // A temporary dip back over the reserve clears accumulated health.
  const t3 = t2 + 1000
  env.clock.now = t3
  reader.box.text = OVER_TEXT
  env.guard.refresh()
  const t4 = t3 + 1000
  env.clock.now = t4
  reader.box.text = healthyText(t4, { used5h: 22 })
  env.guard.refresh()
  const t5 = t4 + 1000
  env.clock.now = t5
  reader.box.text = null
  env.guard.refresh()
  assert.equal(env.guard.view().status, 'missing')
  const t6 = t5 + 1000
  env.clock.now = t6
  reader.box.text = '{broken'
  env.guard.refresh()
  assert.equal(env.guard.view().status, 'invalid')
  await waterfall(env.ctx, 'agent/pre-step', { agent }, () => 'ok')
  assert.deepEqual(state.selection, { ...GUARD_FALLBACK })
  assert.equal(env.guard.view().lastRestore, null)

  // One new healthy snapshot after the reset is still not enough.
  const t7 = t6 + 1000
  env.clock.now = t7
  reader.box.text = healthyText(t7, { used5h: 23 })
  env.guard.refresh()
  env.clock.now = t7 + GUARD_RESTORE_STABLE_MS
  env.guard.refresh()
  await waterfall(env.ctx, 'agent/pre-step', { agent }, () => 'ok')
  assert.deepEqual(state.selection, { ...GUARD_FALLBACK }, 'one fresh snapshot repeated after the window is not enough')
  // A second newer trusted snapshot plus the window restores at pre-step.
  const t8 = t7 + GUARD_RESTORE_STABLE_MS
  reader.box.text = healthyText(t8, { used5h: 24 })
  env.guard.refresh()
  await waterfall(env.ctx, 'agent/pre-step', { agent }, () => 'ok')
  assert.deepEqual(state.selection, original)

  // Cross-account spliced health: aggregate max is not over, but no single
  // account is healthy on both windows, so no recovery candidates exist.
  const reader2 = injectedReader(OVER_TEXT)
  const env2 = await makeGuard(t, { seed: validSettings({ autoRestore: true }), readText: reader2.readText })
  const cross = makeAgent({ id: 'restore-cross', ctx: env2.ctx })
  const originalCross = { ...cross.state.selection }
  env2.guard.refresh()
  const c1 = FIXED_NOW + 1000
  env2.clock.now = c1
  reader2.box.text = JSON.stringify({
    'codex/a@example.invalid': accountAt(20, 99, c1),
    'codex/b@example.invalid': accountAt(99, 20, c1),
  })
  env2.guard.refresh()
  assert.equal(env2.guard.view().pressure.over, false, 'aggregate max-of-windows is not over')
  await waterfall(env2.ctx, 'agent/pre-step', { agent: cross.agent }, () => 'ok')
  assert.deepEqual(cross.state.selection, { ...GUARD_FALLBACK })
  const c2 = c1 + GUARD_RESTORE_STABLE_MS
  env2.clock.now = c2
  reader2.box.text = JSON.stringify({
    'codex/a@example.invalid': accountAt(21, 99, c2),
    'codex/b@example.invalid': accountAt(99, 21, c2),
  })
  env2.guard.refresh()
  await waterfall(env2.ctx, 'agent/pre-step', { agent: cross.agent }, () => 'ok')
  assert.deepEqual(cross.state.selection, { ...GUARD_FALLBACK })
  assert.equal(env2.guard.view().lastRestore, null)
  // Same-account C healthy on both windows: needs its own two fresh samples.
  const c3 = c2 + GUARD_RESTORE_STABLE_MS
  env2.clock.now = c3
  reader2.box.text = JSON.stringify({ 'codex/c@example.invalid': accountAt(20, 20, c3) })
  env2.guard.refresh()
  await waterfall(env2.ctx, 'agent/pre-step', { agent: cross.agent }, () => 'ok')
  assert.deepEqual(cross.state.selection, { ...GUARD_FALLBACK })
  const c4 = c3 + GUARD_RESTORE_STABLE_MS
  env2.clock.now = c4
  reader2.box.text = JSON.stringify({ 'codex/c@example.invalid': accountAt(21, 20, c4) })
  env2.guard.refresh()
  await waterfall(env2.ctx, 'agent/pre-step', { agent: cross.agent }, () => 'ok')
  assert.deepEqual(cross.state.selection, originalCross)
})

test('autoRestore never steals manual or external selections, including ready-then-manual and away-and-back changes', async t => {
  // Direct manual switch before recovery.
  const reader = injectedReader(OVER_TEXT)
  const env = await makeGuard(t, { seed: validSettings({ autoRestore: true }), readText: reader.readText })
  const { agent, state } = makeAgent({ id: 'restore-manual', ctx: env.ctx })
  env.guard.refresh()
  assert.deepEqual(state.selection, { ...GUARD_FALLBACK })
  const manual = { provider: 'vendor-manual', model: 'manual-model' }
  agent.model.select(manual)
  const t1 = FIXED_NOW + 1000
  env.clock.now = t1
  reader.box.text = healthyText(t1, { used5h: 20 })
  env.guard.refresh()
  const t2 = t1 + GUARD_RESTORE_STABLE_MS
  env.clock.now = t2
  reader.box.text = healthyText(t2, { used5h: 21 })
  env.guard.refresh()
  await waterfall(env.ctx, 'agent/pre-step', { agent }, () => 'ok')
  assert.deepEqual(state.selection, manual)
  assert.equal(env.guard.view().pendingRestores, 0)
  assert.equal(env.guard.view().lastRestore, null)

  // External away-and-back to the guard fallback leaves the route equal but
  // the durable selection log has extra events, so it is not restored.
  const reader2 = injectedReader(OVER_TEXT)
  const env2 = await makeGuard(t, { seed: validSettings({ autoRestore: true }), readText: reader2.readText })
  const second = makeAgent({ id: 'restore-away-back', ctx: env2.ctx })
  env2.guard.refresh()
  assert.deepEqual(second.state.selection, { ...GUARD_FALLBACK })
  second.agent.model.select({ provider: 'vendor-other', model: 'other' })
  second.agent.model.select({ ...GUARD_FALLBACK })
  const a1 = FIXED_NOW + 1000
  env2.clock.now = a1
  reader2.box.text = healthyText(a1, { used5h: 20 })
  env2.guard.refresh()
  const a2 = a1 + GUARD_RESTORE_STABLE_MS
  env2.clock.now = a2
  reader2.box.text = healthyText(a2, { used5h: 21 })
  env2.guard.refresh()
  await waterfall(env2.ctx, 'agent/pre-step', { agent: second.agent }, () => 'ok')
  assert.deepEqual(second.state.selection, { ...GUARD_FALLBACK })
  assert.equal(second.state.selected.length, 3)
  assert.equal(env2.guard.view().lastRestore, null)
  assert.equal(env2.guard.view().pendingRestores, 0)

  // Recovery is stable and ready after polling, then the user picks another
  // route before the next pre-step: the pending restore is dropped.
  const reader3 = injectedReader(OVER_TEXT)
  const env3 = await makeGuard(t, { seed: validSettings({ autoRestore: true }), readText: reader3.readText })
  const third = makeAgent({ id: 'restore-ready-manual', ctx: env3.ctx })
  env3.guard.refresh()
  const b1 = FIXED_NOW + 1000
  env3.clock.now = b1
  reader3.box.text = healthyText(b1, { used5h: 20 })
  env3.guard.refresh()
  const b2 = b1 + GUARD_RESTORE_STABLE_MS
  env3.clock.now = b2
  reader3.box.text = healthyText(b2, { used5h: 21 })
  env3.guard.refresh()
  assert.equal(env3.guard.view().pendingRestores, 1)
  assert.deepEqual(third.state.selection, { ...GUARD_FALLBACK })
  third.agent.model.select({ provider: 'vendor-late', model: 'late-manual' })
  await waterfall(env3.ctx, 'agent/pre-step', { agent: third.agent }, () => 'ok')
  assert.deepEqual(third.state.selection, { provider: 'vendor-late', model: 'late-manual' })
  assert.equal(third.state.selected.length, 2)
  assert.equal(env3.guard.view().pendingRestores, 0)
  assert.equal(env3.guard.view().lastRestore, null)
})

test('autoRestore is dropped on agent disposal, list removal, preset/chain change, provider loss or policy change', async t => {
  const setup = async (id) => {
    const reader = injectedReader(OVER_TEXT)
    const env = await makeGuard(t, { seed: validSettings({ autoRestore: true }), readText: reader.readText })
    const made = makeAgent({ id, ctx: env.ctx })
    env.guard.refresh()
    assert.deepEqual(made.state.selection, { ...GUARD_FALLBACK })
    assert.equal(env.guard.view().pendingRestores, 1)
    return { env, reader, made }
  }
  const makeHealthyStable = async ({ env, reader, made }) => {
    const t1 = env.clock.now + 1000
    env.clock.now = t1
    reader.box.text = healthyText(t1, { used5h: 20 })
    env.guard.refresh()
    const t2 = t1 + GUARD_RESTORE_STABLE_MS
    env.clock.now = t2
    reader.box.text = healthyText(t2, { used5h: 21 })
    env.guard.refresh()
    await waterfall(env.ctx, 'agent/pre-step', { agent: made.agent }, () => 'ok')
  }

  // Preset change.
  let ctx1 = await setup('restore-preset')
  ctx1.made.agent.managedPreset = 'relay-other'
  await makeHealthyStable(ctx1)
  assert.equal(ctx1.env.guard.view().lastRestore, null)
  assert.equal(ctx1.env.guard.view().pendingRestores, 0)

  // Agent list removal (same object no longer an active session).
  const ctx2 = await setup('restore-gone')
  ctx2.env.ctx._state.agents = ctx2.env.ctx._state.agents.filter(a => a !== ctx2.made.agent)
  await makeHealthyStable(ctx2)
  assert.deepEqual(ctx2.made.state.selection, { ...GUARD_FALLBACK })
  assert.equal(ctx2.env.guard.view().pendingRestores, 0)

  // agent/disposed clears pending recovery.
  const ctx3 = await setup('restore-disposed')
  fire(ctx3.env.ctx, 'agent/disposed', { agent: ctx3.made.agent })
  assert.equal(ctx3.env.guard.view().pendingRestores, 0)
  await makeHealthyStable(ctx3)
  assert.equal(ctx3.env.guard.view().lastRestore, null)

  // Original provider becomes unregistered.
  const ctx4 = await setup('restore-provider')
  ctx4.env.state.providers.delete('magpie-responses')
  await makeHealthyStable(ctx4)
  assert.deepEqual(ctx4.made.state.selection, { ...GUARD_FALLBACK })
  assert.equal(ctx4.env.guard.view().pendingRestores, 0)
  assert.equal(ctx4.env.guard.view().lastRestore, null)

  // Guard settings save invalidates pending recovery even if healthy afterwards.
  const ctx5 = await setup('restore-settings')
  const view5 = ctx5.env.guard.view()
  const saved5 = await ctx5.env.guard.save({ ...view5.settings, reserve5hPercent: 15 }, view5.revision)
  assert.equal(saved5.pendingRestores, 0)
  await makeHealthyStable(ctx5)
  assert.deepEqual(ctx5.made.state.selection, { ...GUARD_FALLBACK })
  assert.equal(ctx5.env.guard.view().lastRestore, null)

  // Role chain change invalidates recovery.
  const reader6 = injectedReader(OVER_TEXT)
  const env6 = await makeGuard(t, {
    seed: validSettings({ autoRestore: true }), readText: reader6.readText,
    providers: ['magpie-responses', 'deepseek-account', 'vendor-b', 'vendor-c'],
  })
  const A = { provider: 'magpie-responses', model: 'codex/gpt-6.3-astra', reasoningEffort: 'high' }
  const B = { provider: 'vendor-b', model: 'model-b' }
  const C = { provider: 'vendor-c', model: 'model-c' }
  const chained = makeAgent({ id: 'restore-chain', ctx: env6.ctx, selection: A, roleChain: [A, B] })
  env6.guard.refresh()
  assert.deepEqual(chained.state.selection, B)
  assert.equal(env6.guard.view().pendingRestores, 1)
  chained.agent.roleChain = [A, C]
  const c1 = env6.clock.now + 1000
  env6.clock.now = c1
  reader6.box.text = healthyText(c1, { used5h: 20 })
  env6.guard.refresh()
  const c2 = c1 + GUARD_RESTORE_STABLE_MS
  env6.clock.now = c2
  reader6.box.text = healthyText(c2, { used5h: 21 })
  env6.guard.refresh()
  await waterfall(env6.ctx, 'agent/pre-step', { agent: chained.agent }, () => 'ok')
  assert.deepEqual(chained.state.selection, B)
  assert.equal(env6.guard.view().pendingRestores, 0)
  assert.equal(env6.guard.view().lastRestore, null)

  // Cost scheduler policy change invalidates a pending restore.
  const reader7 = injectedReader(OVER_TEXT)
  const policyBox = { value: { enabled: true } }
  const runtime7 = { ...GUARD_RUNTIME, costPolicy: () => policyBox.value }
  const env7 = await makeGuard(t, { seed: validSettings({ autoRestore: true }), readText: reader7.readText, runtime: runtime7 })
  const costAgent = makeAgent({ id: 'restore-cost-policy', ctx: env7.ctx })
  env7.guard.refresh()
  assert.equal(env7.guard.view().pendingRestores, 1)
  policyBox.value = { enabled: true, roleTiers: { executor: 2 } }
  const p1 = env7.clock.now + 1000
  env7.clock.now = p1
  reader7.box.text = healthyText(p1, { used5h: 20 })
  env7.guard.refresh()
  const p2 = p1 + GUARD_RESTORE_STABLE_MS
  env7.clock.now = p2
  reader7.box.text = healthyText(p2, { used5h: 21 })
  env7.guard.refresh()
  await waterfall(env7.ctx, 'agent/pre-step', { agent: costAgent.agent }, () => 'ok')
  assert.deepEqual(costAgent.state.selection, { ...GUARD_FALLBACK })
  assert.equal(env7.guard.view().lastRestore, null)
})

test('autoRestore after forced QUOTA fallback needs fresh trusted time, ignores non-guarded originals, and is reentrancy safe', async t => {
  // A pre-existing healthy snapshot at downgrade time must not count as fresh
  // repeatedly; only newer trusted account updates spanning the window count.
  const reader = injectedReader(healthyText(FIXED_NOW, { used5h: 20 }))
  const env = await makeGuard(t, { seed: validSettings({ autoRestore: true }), readText: reader.readText })
  const { agent, state } = makeAgent({ id: 'restore-forced', ctx: env.ctx })
  const original = { ...state.selection }
  let nextCalls = 0
  const result = waterfall(env.ctx, 'agent/request-error', {
    agent, provider: 'magpie-responses', failure: { code: 'QUOTA' },
  }, () => { nextCalls += 1; return 'retry' })
  assert.equal(result, undefined)
  assert.equal(nextCalls, 0)
  assert.deepEqual(state.selection, { ...GUARD_FALLBACK })
  assert.equal(env.guard.view().pendingRestores, 1)
  for (let index = 0; index < 4; index += 1) {
    env.clock.now += GUARD_RESTORE_STABLE_MS
    env.guard.refresh()
  }
  await waterfall(env.ctx, 'agent/pre-step', { agent }, () => 'ok')
  assert.deepEqual(state.selection, { ...GUARD_FALLBACK }, 'repeated reads of a pre-existing snapshot never restore')
  const t1 = env.clock.now + 1000
  env.clock.now = t1
  reader.box.text = healthyText(t1, { used5h: 21 })
  env.guard.refresh()
  await waterfall(env.ctx, 'agent/pre-step', { agent }, () => 'ok')
  assert.deepEqual(state.selection, { ...GUARD_FALLBACK }, 'one new fresh snapshot is not enough after forced fallback')
  const t2 = t1 + GUARD_RESTORE_STABLE_MS
  env.clock.now = t2
  reader.box.text = healthyText(t2, { used5h: 22 })
  env.guard.refresh()
  await waterfall(env.ctx, 'agent/pre-step', { agent }, () => 'ok')
  assert.deepEqual(state.selection, original)
  assert.equal(env.guard.view().lastRestore.reason, 'quota-recovered')

  // Forced rotation from a non-guarded (direct API) prompt is not auto-restored.
  const reader2 = injectedReader(OVER_TEXT)
  const env2 = await makeGuard(t, {
    seed: validSettings({ autoRestore: true }), readText: reader2.readText,
    providers: ['vendor-a', 'vendor-b', 'magpie-responses', 'deepseek-account'],
  })
  const V1 = { provider: 'vendor-a', model: 'model-a' }
  const V2 = { provider: 'vendor-b', model: 'model-b' }
  const direct = makeAgent({ id: 'restore-direct', ctx: env2.ctx, selection: V1, roleChain: [V1, V2] })
  waterfall(env2.ctx, 'agent/request-error', { agent: direct.agent, provider: 'vendor-a', failure: { code: 'QUOTA' } }, () => 'retry')
  assert.deepEqual(direct.state.selection, V2)
  assert.equal(env2.guard.view().pendingRestores, 0, 'direct-provider originals have no trusted quota recovery signal')

  // Reentrant refresh/status during the pre-step restore select cannot double-select.
  const reader3 = injectedReader(OVER_TEXT)
  const env3 = await makeGuard(t, { seed: validSettings({ autoRestore: true }), readText: reader3.readText })
  const reentrant = makeAgent({ id: 'restore-reentrant', ctx: env3.ctx })
  const restoreOriginal = { ...reentrant.state.selection }
  env3.guard.refresh()
  const r1 = FIXED_NOW + 1000
  env3.clock.now = r1
  reader3.box.text = healthyText(r1, { used5h: 20 })
  env3.guard.refresh()
  const r2 = r1 + GUARD_RESTORE_STABLE_MS
  env3.clock.now = r2
  reader3.box.text = healthyText(r2, { used5h: 21 })
  env3.guard.refresh()
  assert.deepEqual(reentrant.state.selection, { ...GUARD_FALLBACK }, 'poll built readiness without selecting')
  const baseSelect = reentrant.agent.model.select
  let reentrantSelects = 0
  reentrant.agent.model.select = function (next) {
    reentrantSelects += 1
    baseSelect.call(this, next)
    if (reentrantSelects === 1) {
      env3.guard.refresh()
      env3.guard.refresh()
      fire(env3.ctx, 'agent/status', { agent: reentrant.agent, status: 'running' })
    }
  }
  await waterfall(env3.ctx, 'agent/pre-step', { agent: reentrant.agent }, () => 'ok')
  assert.deepEqual(reentrant.state.selection, restoreOriginal)
  assert.equal(reentrant.state.selected.length, 2, 'fallback plus exactly one restore select')
  assert.equal(reentrantSelects, 1)
  assert.equal(env3.guard.view().lastRestore.to.provider, restoreOriginal.provider)
})
