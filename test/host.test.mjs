import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { apply, inject, METHOD, RPC_PATH, CONFIG_TOOL, MAX_CONFIG_BYTES, MAX_REQUEST_BYTES } from '../index.js'
import { defaults } from '../lib/defaults.js'
import { MAX_HISTORY, Notice, profileDomainName, createDomainSpec, sameConfig } from '../lib/store.js'
import { READ_ONLY_TOOLS } from '../lib/guard.js'

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-model-relay-host-test-'))
const storageRoot = path.join(temp, 'storages')
fs.mkdirSync(storageRoot, { recursive: true })
let passed = 0
const pass = label => { passed += 1; process.stdout.write('PASS  host: ' + label + '\n') }
const clone = value => JSON.parse(JSON.stringify(value))

// ---------------------------------------------------------------------------
// Offline fakes: real DSH storage-domain semantics over an isolated temp root.
// ---------------------------------------------------------------------------
function makeStorage(root, hooks = {}) {
  hooks.writes ??= 0
  hooks.failSetAt ??= null
  hooks.failOpen ??= null
  const state = { opened: new Set(), closed: [], openNames: [], hooks, lastWritten: null }
  return {
    state,
    async open(spec) {
      if (hooks.failOpen) { const e = new Error('injected open failure'); e.code = hooks.failOpen; throw e }
      if (!/^[a-z][a-z0-9_]*$/.test(spec.name) || spec.version !== 1 || spec.layout !== 'single'
        || !spec.global || typeof spec.global.schema?.parse !== 'function' || Object.keys(spec.tables ?? {}).length !== 0) {
        const e = new Error('unexpected domain spec'); e.code = 'malformed-medium'; throw e
      }
      if (state.opened.has(spec.name)) { const e = new Error('already open'); e.code = 'already-open'; throw e }
      const file = path.join(root, spec.name + '.json')
      let current
      if (fs.existsSync(file)) {
        let raw
        try { raw = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { const e = new Error('bad medium'); e.code = 'malformed-medium'; throw e }
        try { current = spec.global.schema.parse(raw) } catch { const e = new Error('invalid record'); e.code = 'invalid-record'; throw e }
      } else {
        current = spec.global.schema.parse(spec.global.initial)
      }
      state.opened.add(spec.name)
      state.openNames.push(spec.name)
      let closed = false
      return {
        name: spec.name,
        async close() { if (closed) return; closed = true; state.opened.delete(spec.name); state.closed.push(spec.name) },
        global: {
          get() { if (closed) throw new Error('domain closed'); return current },
          async set(next) {
            if (closed) throw new Error('domain closed')
            hooks.writes += 1
            if (hooks.failSetAt !== null && hooks.writes === hooks.failSetAt) {
              const e = new Error('injected write failure'); e.code = 'unknown-state'; throw e
            }
            const parsed = spec.global.schema.parse(next)
            const tmp = file + '.tmp-' + process.pid + '-' + Math.random().toString(16).slice(2)
            fs.writeFileSync(tmp, JSON.stringify(parsed), 'utf8')
            fs.renameSync(tmp, file)
            current = parsed
            state.lastWritten = parsed
          },
        },
      }
    },
  }
}

function makeCtx({ profileDir, storage = null, storageDomain = true, editorEntries = [] }) {
  const state = {
    effects: [], hooks: new Map(), presets: new Map(), commands: new Map(), guards: new Set(), tools: new Map(),
    route: null, agents: [], providers: new Set(['magpie-responses', 'deepseek-account']),
    llmCalls: 0, authBegins: 0, editorEntries: [...editorEntries], failCallConfig: false,
  }
  const ctx = {
    _state: state,
    profileContext: profileDir === null ? undefined : { name: 'test-instance', dir: profileDir },
    storageDomain: storageDomain ? storage : undefined,
    get(key) { return this[key] },
    effect(fn) { const off = fn(); state.effects.push(off); return off },
    on(event, handler) {
      const list = state.hooks.get(event) ?? []
      list.push(handler)
      state.hooks.set(event, list)
      return () => {
        const now = state.hooks.get(event) ?? []
        const next = now.filter(item => item !== handler)
        if (next.length) state.hooks.set(event, next)
        else state.hooks.delete(event)
      }
    },
    tools: {
      register(tool) {
        if (state.tools.has(tool.name)) throw new Error('tool "' + tool.name + '" is already registered')
        state.tools.set(tool.name, tool)
        return () => { state.tools.delete(tool.name) }
      },
      guard(fn) { state.guards.add(fn); return () => { state.guards.delete(fn) } },
    },
    commands: {
      register(command) {
        if (state.commands.has(command.name)) throw new Error('command "' + command.name + '" is already registered')
        state.commands.set(command.name, command)
        return () => { state.commands.delete(command.name) }
      },
      find(_agent, name) { return state.commands.get(name) },
      list() { return [...state.commands.values()].map(command => ({ name: command.name, description: command.description })) },
    },
    agentPresets: {
      async register(definition) {
        if (state.presets.has(definition.id)) throw new Error('Duplicate agent preset: ' + definition.id)
        state.presets.set(definition.id, definition)
        return async () => { state.presets.delete(definition.id) }
      },
      async list() {
        return [...state.presets.values()].map(definition => ({
          id: definition.id, name: definition.name, description: definition.description, order: definition.order,
        }))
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
          if (state.route) throw new Error('route already registered')
          state.route = route
          state.routeReleases = 0
          // DSH 0.3.0-rc.3 returns an async disposer from connection.fetch.register.
          return async () => {
            await new Promise(resolve => setImmediate(resolve))
            state.routeReleases += 1
            if (state.route === route) state.route = null
          }
        },
      },
    },
    configEditor: { entries: () => state.editorEntries },
    deepseekAccount: { getState: async () => ({ status: 'credential-stored', privateValue: 'must-not-pass' }) },
    settings: {
      describe: () => [{ ns: 'llm-pi-ai', value: { 'magpie-responses': { api: 'openai-responses', apiKeyEnv: 'MAGPIE_KEY', headers: { secret: 'must-not-pass' } } } }],
    },
    credentials: {
      describe: async ref => ({ configured: ref === 'MAGPIE_KEY', masked: 'must-not-pass' }),
      describeRecord: async () => ({ configured: true, kind: 'grant', masked: 'must-not-pass' }),
    },
    authorization: {
      describe(id) { return id === 'llm-pi-ai/magpie-responses' ? { key: id, methods: [{ id: 'oauth' }] } : null },
      begin({ interaction, signal }) {
        state.authBegins += 1
        return new Promise(resolve => {
          if (signal?.aborted) { resolve({ status: 'cancelled' }); return }
          signal?.addEventListener('abort', () => resolve({ status: 'cancelled' }), { once: true })
          interaction.notify({ url: 'https://example.com/authorize', message: 'ok' })
          Promise.resolve(interaction.prompt({ kind: 'text', message: 'code' })).then(answer => {
            state.loginAnswer = answer
            resolve({ status: 'authorized' })
          }, () => resolve({ status: 'failed' }))
        })
      },
    },
    llm: {
      listProviders: () => [...state.providers].map(id => ({ id, name: id })),
      listConfigurableProviders: () => [{ provider: 'magpie-responses', displayName: 'Magpie', settingsPath: ['magpie-responses'], settingsNs: 'llm-pi-ai' }],
      listModels: async provider => ({ 'magpie-responses': ['codex/gpt-6.3-astra'], 'deepseek-account': ['deepseek-flash'] }[provider] ?? []).map(id => ({ id })),
      resolveModelInfo: async provider => state.providers.has(provider) ? { reasoning: { efforts: [{ id: 'low' }, { id: 'high' }] } } : undefined,
      resolveCallConfig: async model => {
        if (state.failCallConfig || model.reasoningEffort === 'max') throw new Error('unsupported')
        return { ...model }
      },
      async *stream() { state.llmCalls += 1; yield { type: 'finish', reason: { kind: 'stop' } } },
    },
  }
  return ctx
}

async function disposeCtx(ctx) {
  const state = ctx._state
  for (const off of state.effects.splice(0).reverse()) if (typeof off === 'function') await off()
}

function fire(ctx, event, ...args) {
  for (const handler of [...(ctx._state.hooks.get(event) ?? [])]) handler(...args)
}

// Existing host sections exercise relay configuration, not the optional Magpie
// quota guard. Inject a missing quota reader so they stay hermetic and never
// depend on the developer's real Magpie file. Dedicated guard integration
// assertions live in the final section and use explicit temporary quotas.
const noQuotaText = () => {
  const error = new Error('injected missing quota file')
  error.code = 'ENOENT'
  throw error
}
function applyForTest(ctx, quotaGuard = { readText: noQuotaText }) {
  return apply(ctx, { quotaGuard })
}

function makeAgent(ctx, id, preset, initialSelection, headerExtra = {}) {
  let selection = initialSelection ? { ...initialSelection } : undefined
  const events = []
  const agent = {
    id,
    ctx: { presetId: preset },
    session: {
      header: { agentPreset: preset, ...headerExtra },
      snapshotEvents: () => events,
      requestHeader: () => ({ config: selection }),
    },
    model: {
      current: () => selection,
      select(next) { selection = { ...next }; events.push({ type: 'model/selection', data: { ...next } }) },
    },
  }
  ctx._state.agents.push(agent)
  fire(ctx, 'agent/created', { agent })
  return agent
}

async function call(ctx, payload) {
  const route = ctx._state.route
  assert.ok(route, 'RPC route must be registered')
  const body = JSON.stringify({ type: 'client-request', method: METHOD, rpcId: 'rpc-test', payload })
  const response = await route.fetch(new Request('http://localhost' + route.path, { method: 'POST', headers: { 'content-type': 'application/json' }, body }))
  const envelope = await response.json()
  assert.equal(envelope.type, 'server-response')
  assert.equal(envelope.rpcId, 'rpc-test')
  return envelope.result
}
async function ok(ctx, payload) {
  const result = await call(ctx, payload)
  assert.equal(result.ok, true, 'expected ok but got ' + JSON.stringify(result.error))
  return result.value
}
async function fail(ctx, payload) {
  const result = await call(ctx, payload)
  assert.equal(result.ok, false, 'expected relay error but call succeeded')
  assert.equal(result.error.code, 'relay')
  assert.deepEqual(result.error.details, {})
  return result.error
}
const read = ctx => ok(ctx, { action: 'read' })
const draftOf = () => clone(defaults())
const profileA = path.join(temp, 'profiles', 'alpha')
const profileB = path.join(temp, 'profiles', 'beta')

try {
  // 1. Module surface and profile-isolated domain identity.
  assert.equal(typeof apply, 'function')
  assert.ok(inject.includes('storageDomain') === false)
  assert.deepEqual([...inject].sort(), ['agentPresets', 'agents', 'commands', 'connection', 'llm', 'tools'])
  assert.equal(METHOD, 'dsh-model-relay-v1')
  assert.equal(RPC_PATH, '/api/dsh-model-relay-v1')
  assert.equal(CONFIG_TOOL, 'dsh_relay_config')
  assert.ok(READ_ONLY_TOOLS.includes('dsh_relay_config'))
  const identityCtx = dir => ({ get: key => key === 'profileContext' ? { name: 'shared-name', dir } : undefined })
  const nameA = profileDomainName(identityCtx(profileA))
  const nameA2 = profileDomainName(identityCtx(profileA.replaceAll('\\', '/')))
  const nameASameDir = profileDomainName({ get: () => ({ name: 'another-name', dir: profileA }) })
  const nameB = profileDomainName(identityCtx(profileB))
  assert.equal(nameA, nameASameDir, 'dir takes precedence over name for stable profile identity')
  assert.match(nameA, /^[a-z][a-z0-9_]*$/)
  assert.equal(nameA, nameA2, 'same profile path form yields same domain')
  assert.notEqual(nameA, nameB, 'different profiles get different domains')
  assert.equal(nameA.includes('alpha'), false)
  assert.equal(nameA.includes('profiles'), false)
  assert.notEqual(profileDomainName({ get: () => undefined }), nameA, 'no-profile launch is separate')
  const spec = createDomainSpec(nameA)
  assert.equal(spec.name, nameA); assert.equal(spec.version, 1); assert.equal(spec.layout, 'single')
  assert.deepEqual(spec.tables, {})
  assert.equal(spec.global.initial.applied, null); assert.equal(spec.global.initial.history.length, 0)
  assert.ok(sameConfig(spec.global.initial.draft, defaults()))
  const spec2 = createDomainSpec(nameA)
  assert.notEqual(spec.global.initial.draft, spec2.global.initial.draft)
  assert.throws(() => spec.global.schema.parse({ format: 1, draft: {}, applied: null, history: 'bad' }))
  assert.equal(spec.global.schema.parse({ format: 1, draft: defaults(), applied: null, history: [] }).saved, true, 'legacy stored format-1 state without saved flag is treated as already saved')
  for (const source of ['../index.js', '../lib/store.js', '../lib/runtime.js', '../lib/providers.js', '../lib/guard.js']) {
    const text = fs.readFileSync(new URL(source, import.meta.url), 'utf8')
    assert.equal(text.includes('.dsh-created-plugins'), false)
    assert.equal(text.includes('child_process'), false)
    assert.equal(text.includes('node:net'), false)
    assert.equal(text.includes('@local/dsh-model-relay') && source.includes('runtime'), source.includes('runtime'))
  }
  pass('module surface, read-only tool allowlist, hashed profile domain identity, fresh domain spec')

  // 2. Fresh start never applies defaults; read is redacted; storage is profile-native.
  const hooksA = {}
  const storageA = makeStorage(storageRoot, hooksA)
  let ctxA = makeCtx({ profileDir: profileA, storage: storageA })
  await applyForTest(ctxA)
  let stA = ctxA._state
  assert.equal(stA.route.path, '/api/dsh-model-relay-v1')
  assert.equal(stA.route.requestBody, 'buffered')
  assert.equal(stA.presets.size, 0, 'defaults must never be auto-applied')
  assert.equal(stA.commands.size, 0)
  assert.equal(stA.guards.size, 0)
  assert.equal(stA.tools.has(CONFIG_TOOL), true)
  assert.equal(hooksA.writes, 0)
  assert.equal(storageA.state.openNames[0], nameA)
  assert.equal(fs.existsSync(path.join(storageRoot, nameA + '.json')), false)
  let snap = await read(ctxA)
  assert.ok(sameConfig(snap.config, defaults()))
  assert.equal(snap.storage, 'profile'); assert.equal(snap.canSave, true); assert.equal(snap.approved, false)
  assert.equal(snap.synced, false); assert.equal(snap.count, 0); assert.equal(snap.canUndo, false)
  assert.equal(snap.runtime.active, false); assert.equal(snap.runtime.appliedActive, false); assert.equal(snap.runtime.draftActive, false)
  assert.equal(snap.runtime.foreign, false)
  assert.deepEqual(snap.runtime.presets, [])
  assert.deepEqual(snap.runtime.legacy, { detected: false, presets: [] })
  assert.deepEqual(snap.telemetry.router.counts, { evaluated: 0, changed: 0, kept: 0, unresolvedWorkers: 0 })
  assert.deepEqual(snap.telemetry.router.recent, [])
  assert.deepEqual(snap.telemetry.guard.counts, { trackedChildren: 0, pendingDelegations: 0, budgetDenied: 0, duplicateDenied: 0, concurrencyDenied: 0 })
  assert.equal(snap.telemetry.guard.limits.subagentMaxSteps, 200)
  assert.equal(stA.llmCalls, 0); assert.equal(stA.authBegins, 0); assert.equal(stA.guards.size, 0)
  let readJsonText = JSON.stringify(snap)
  for (const secret of ['must-not-pass', 'MAGPIE_KEY', 'credential-stored', storageRoot, 'alpha']) {
    assert.equal(readJsonText.includes(secret), false, 'read must not leak ' + secret)
  }
  const dirMagpie = snap.providers.find(p => p.id === 'magpie-responses')
  assert.equal(dirMagpie.auth, '已配置 API 密钥'); assert.equal(dirMagpie.oauth, true)
  assert.equal(snap.providers.find(p => p.id === 'deepseek-account').auth, '已存账号凭据')
  assert.equal(stA.llmCalls, 0, 'read must not test models')
  pass('fresh start is inactive, defaults are not applied, read redacts settings/credentials/paths')

  // 3. Static check, import-style validation, sanitized errors, permission protection.
  let base = draftOf()
  let candidate = clone(base); candidate.modes.quality.executor = 'helper'
  let checked = await ok(ctxA, { action: 'check', config: candidate, revision: snap.revision })
  assert.deepEqual(checked, { warnings: [] })
  assert.equal(fs.existsSync(path.join(storageRoot, nameA + '.json')), false, 'check must not write')
  assert.equal(stA.presets.size, 0); assert.equal(stA.llmCalls, 0)
  const badSecret = clone(base); badSecret.models.analyst.apiKey = 'sk-supersecretvalue12345'
  let err = await fail(ctxA, { action: 'check', config: badSecret, revision: snap.revision })
  assert.equal(err.message.includes('supersecretvalue'), false)
  assert.equal(err.message.includes('sk-super'), false)
  assert.ok(err.message.includes('CREDENTIALS_NOT_ALLOWED'))
  const badEnum = clone(base); badEnum.models.analyst.reasoningEffort = 'TOPSECRETVALUE'
  err = await fail(ctxA, { action: 'check', config: badEnum, revision: snap.revision })
  assert.equal(err.message.includes('TOPSECRETVALUE'), false)
  assert.ok(err.message.includes('INVALID_ENUM'))
  assert.ok(err.message.includes('$.models.<alias>.reasoningEffort'))
  const badText = clone(base); badText.models.analyst.model = 'sk-supersecretvalue12345'
  err = await fail(ctxA, { action: 'check', config: badText, revision: snap.revision })
  assert.equal(err.message.includes('supersecretvalue'), false)
  const noMode = clone(base); delete noMode.modes.review
  const noModeChecked = await ok(ctxA, { action: 'check', config: noMode, revision: snap.revision })
  assert.deepEqual(noModeChecked, { warnings: [] }, 'pristine built-in example may be replaced on first import')
  const switchedRole = clone(base); switchedRole.modes.quality.role = 'execute'
  err = await fail(ctxA, { action: 'save', saveOnly: true, config: switchedRole, revision: snap.revision })
  assert.ok(err.message.includes('不能移除现有模式') || err.message.includes('内置模式角色'))
  err = await fail(ctxA, { action: 'save', saveOnly: true, config: candidate, revision: 'stale-revision' })
  assert.ok(err.message.includes('修改'))
  for (const badPayload of [
    { action: 'save', config: candidate, revision: snap.revision },
    { action: 'save', saveOnly: 'false', config: candidate, revision: snap.revision },
    { action: 'save', saveOnly: 1, config: candidate, revision: snap.revision },
    { action: 'save', saveOnly: null, config: candidate, revision: snap.revision },
  ]) {
    err = await fail(ctxA, badPayload)
    assert.ok(err.message.includes('saveOnly'), 'missing/non-boolean saveOnly must not publish or save')
  }
  assert.equal(hooksA.writes, 0); assert.equal(stA.presets.size, 0)
  pass('check validates without writes; invalid values/keys are not echoed; permission role protection holds')

  // 4. Save draft only: separated from applied; survives restart without auto-apply.
  let saved = await ok(ctxA, { action: 'save', saveOnly: true, config: candidate, revision: snap.revision })
  assert.equal(saved.warn, false, 'a clean saveOnly returns warn:false')
  snap = await read(ctxA)
  assert.ok(sameConfig(snap.config, candidate)); assert.equal(snap.approved, false)
  assert.equal(snap.runtime.active, false); assert.equal(stA.presets.size, 0)
  assert.equal(snap.count, 1); assert.equal(snap.canUndo, true); assert.equal(stA.commands.size, 0)
  err = await fail(ctxA, { action: 'save', saveOnly: true, config: noMode, revision: snap.revision })
  assert.ok(err.message.includes('不能移除现有模式'), 'after the first save, existing modes are protected')
  await disposeCtx(ctxA)
  assert.equal(storageA.state.opened.size, 0)
  const hooksA2 = {}
  const storageA2 = makeStorage(storageRoot, hooksA2)
  ctxA = makeCtx({ profileDir: profileA, storage: storageA2 })
  await applyForTest(ctxA)
  stA = ctxA._state
  snap = await read(ctxA)
  assert.ok(sameConfig(snap.config, candidate)); assert.equal(snap.approved, false)
  assert.equal(snap.runtime.active, false); assert.equal(stA.presets.size, 0, 'draft must not auto-apply on restart')
  assert.equal(stA.commands.size, 0); assert.equal(stA.guards.size, 0)
  pass('saveOnly persists draft/history only and restart restores draft without applying it')

  // 5. Explicit apply publishes relay presets, commands, guards and tool; existing sessions keep model choices.
  saved = await ok(ctxA, { action: 'save', saveOnly: false, config: candidate, revision: snap.revision })
  assert.ok(saved.message.includes('已保存并应用'))
  assert.equal(stA.presets.size, 5)
  assert.equal(stA.commands.has('relay_status'), true)
  assert.equal(stA.guards.size, 1)
  for (const id of ['relay-quality', 'relay-fast', 'relay-review', 'relay-worker', 'relay-critic']) assert.ok(stA.presets.has(id), 'missing preset ' + id)
  snap = await read(ctxA)
  assert.equal(snap.approved, true); assert.equal(snap.runtime.active, true); assert.equal(snap.runtime.appliedActive, true); assert.equal(snap.runtime.draftActive, true); assert.equal(snap.runtime.foreign, false)
  assert.equal(snap.runtime.presets.length, 5)
  assert.ok(snap.runtime.presets.every(item => item.state === '中心托管'))
  const lead = makeAgent(ctxA, 'lead-agent', 'relay-quality')
  assert.deepEqual(lead.model.current(), candidate.models.analyst, 'lead mode binds analyst primary')
  const fast = makeAgent(ctxA, 'fast-agent', 'relay-fast')
  assert.deepEqual(fast.model.current(), candidate.models.worker, 'fast mode binds worker primary')
  const critic = makeAgent(ctxA, 'critic-agent', 'relay-review')
  assert.deepEqual(critic.model.current(), candidate.models.analyst)
  const guard = [...stA.guards][0]
  assert.ok(guard({ name: 'write', agent: lead }), 'lead may not write')
  assert.equal(guard({ name: 'relay_execute', agent: lead }), undefined)
  assert.equal(guard({ name: 'dsh_relay_config', agent: lead }), undefined, 'read-only config tool allowed for lead')
  assert.equal(guard({ name: 'dsh_relay_config', agent: critic }), undefined)
  assert.ok(guard({ name: 'relay_execute', agent: critic }), 'review may not delegate')
  assert.equal(guard({ name: 'write', agent: fast }), undefined, 'execute modes keep their tools')
  assert.equal(guard({ name: 'write', agent: makeAgent(ctxA, 'plain-agent', 'standard') }), undefined, 'non-relay presets untouched')
  const statusText = stA.commands.get('relay_status').handler({ agent: lead }).text
  assert.ok(statusText.includes('实际模型')); assert.equal(statusText.includes('must-not-pass'), false)
  assert.equal(stA.llmCalls, 0)
  // Restart with applied config: only explicitly applied version loads.
  const leadChoice = lead.model.current()
  await disposeCtx(ctxA)
  assert.equal(stA.presets.size, 0); assert.equal(stA.commands.size, 0); assert.equal(stA.guards.size, 0)
  assert.equal(stA.hooks.size, 0); assert.equal(stA.tools.size, 0); assert.equal(stA.route, null)
  assert.equal(stA.routeReleases, 1, 'cleanup must await the async RPC route disposer')
  ctxA = makeCtx({ profileDir: profileA, storage: makeStorage(storageRoot, {}) })
  await applyForTest(ctxA)
  stA = ctxA._state
  snap = await read(ctxA)
  assert.equal(snap.approved, true); assert.equal(snap.runtime.active, true); assert.equal(stA.presets.size, 5)
  assert.equal(stA.commands.has('relay_status'), true)
  assert.deepEqual(makeAgent(ctxA, 'restarted-lead', 'relay-quality').model.current(), leadChoice)
  pass('explicit apply publishes five presets, guards/permissions, retained session choices, and survives restart')

  // 6. Provider directory, capabilities, explicit test and explicit login stay opt-in.
  let modelInfo = await ok(ctxA, { action: 'model', model: clone(defaults().models.worker) })
  assert.ok(modelInfo.models.includes('deepseek-flash')); assert.deepEqual(modelInfo.efforts, ['low', 'high'])
  assert.equal(stA.llmCalls, 0, 'capability lookup must not call the model')
  let testResult = await ok(ctxA, { action: 'test', model: clone(defaults().models.worker) })
  assert.equal(typeof testResult.ms, 'number'); assert.equal(stA.llmCalls, 1)
  const badModelTest = await fail(ctxA, { action: 'test', model: { ...defaults().models.worker, reasoningEffort: 'max' } })
  assert.ok(badModelTest.message.includes('生效')); assert.equal(stA.llmCalls, 1)
  const login = await ok(ctxA, { action: 'login', provider: 'magpie-responses' })
  assert.equal(typeof login.id, 'string')
  assert.equal(stA.authBegins, 1)
  let authPart = await ok(ctxA, { action: 'authorization', id: login.id })
  assert.equal(authPart.state, 'waiting'); assert.equal(authPart.url, 'https://example.com/authorize')
  assert.equal(authPart.prompt.message, 'code')
  authPart = await ok(ctxA, { action: 'authorization', id: login.id, prompt: authPart.prompt.id, answer: 'pass' })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(stA.loginAnswer, 'pass')
  authPart = await ok(ctxA, { action: 'authorization', id: login.id })
  assert.equal(authPart.state, 'authorized')
  err = await fail(ctxA, { action: 'login', provider: 'missing-provider' })
  assert.ok(err.message.includes('未注册账号登录'))
  assert.equal(stA.llmCalls, 1, 'login must not send a model request')
  pass('capability lookup, explicit model test, and explicit OAuth flow use in-memory adapters only')

  // 7. Stale revision and concurrent writes/apply use one serialized queue.
  snap = await read(ctxA)
  const configX = clone(snap.config); configX.modes.quality.name = '并发 A'
  const configY = clone(snap.config); configY.modes.quality.name = '并发 B'
  const [raceA, raceB] = await Promise.all([
    call(ctxA, { action: 'save', saveOnly: true, config: configX, revision: snap.revision }),
    call(ctxA, { action: 'save', saveOnly: true, config: configY, revision: snap.revision }),
  ])
  assert.equal(Number(raceA.ok) + Number(raceB.ok), 1, 'exactly one concurrent save wins')
  const loser = raceA.ok ? raceB : raceA
  assert.equal(loser.ok, false); assert.ok(loser.error.message.includes('修改'))
  snap = await read(ctxA)
  const winnerDraft = raceA.ok ? configX : configY
  assert.ok(sameConfig(snap.config, winnerDraft)); assert.equal(snap.approved, false)
  const applyX = clone(snap.config); applyX.modes.quality.name = '并发应用 A'
  const applyY = clone(snap.config); applyY.modes.quality.name = '并发应用 B'
  const [applyRaceA, applyRaceB] = await Promise.all([
    call(ctxA, { action: 'save', saveOnly: false, config: applyX, revision: snap.revision }),
    call(ctxA, { action: 'save', saveOnly: false, config: applyY, revision: snap.revision }),
  ])
  assert.equal(Number(applyRaceA.ok) + Number(applyRaceB.ok), 1, 'exactly one concurrent apply wins')
  assert.ok((applyRaceA.ok ? applyRaceB : applyRaceA).error.message.includes('修改'))
  snap = await read(ctxA)
  assert.ok(snap.approved); assert.equal(snap.runtime.active, true)
  assert.equal(stA.presets.size, 5); assert.equal(stA.commands.size, 1); assert.equal(stA.guards.size, 1)
  assert.ok(sameConfig(snap.config, applyRaceA.ok ? applyX : applyY))
  err = await fail(ctxA, { action: 'save', saveOnly: true, config: clone(base), revision: snap.revision + '-old' })
  assert.ok(err.message.includes('修改'))
  pass('concurrent saves/applies serialize; stale revisions are rejected; no duplicate registrations')

  // 8. Capability validation failure keeps old applied version; draft+undo remain separated.
  const appliedBefore = clone(snap.config); const revisionBefore = snap.revision; const countBefore = snap.count
  const badCapability = clone(snap.config); badCapability.models.helper.model = 'missing-model'
  err = await fail(ctxA, { action: 'save', saveOnly: false, config: badCapability, revision: snap.revision })
  assert.ok(err.message.includes('不在可用模型目录'))
  snap = await read(ctxA)
  assert.ok(sameConfig(snap.config, appliedBefore)); assert.equal(snap.revision, revisionBefore)
  assert.equal(snap.approved, true); assert.equal(snap.runtime.active, true); assert.equal(snap.count, countBefore)
  assert.equal(stA.presets.size, 5)
  saved = await ok(ctxA, { action: 'save', saveOnly: true, config: badCapability, revision: snap.revision })
  assert.equal(saved.warn, true)
  snap = await read(ctxA)
  assert.ok(sameConfig(snap.config, badCapability)); assert.equal(snap.approved, false)
  assert.equal(snap.runtime.active, true, 'old applied routes remain active when draft has validation warnings')
  assert.equal(snap.runtime.appliedActive, true); assert.equal(snap.runtime.draftActive, false, 'a changed draft must not be reported as active')
  assert.equal(stA.presets.size, 5)
  assert.deepEqual(makeAgent(ctxA, 'after-bad-draft', 'relay-quality').model.current(), appliedBefore.models.analyst)
  saved = await ok(ctxA, { action: 'undo', revision: snap.revision })
  assert.ok(saved.message.includes('已撤销并应用'))
  snap = await read(ctxA)
  assert.ok(sameConfig(snap.config, appliedBefore)); assert.equal(snap.approved, true); assert.equal(snap.count, countBefore)
  assert.equal(stA.presets.size, 5)
  pass('validation failure keeps previous applied routes; saveOnly draft stays unapplied; undo restores and applies')

  // 9. History stack is bounded and undo walks it to empty.
  for (let i = 0; i < MAX_HISTORY + 5; i += 1) {
    snap = await read(ctxA)
    const next = clone(snap.config); next.modes.quality.name = '历史 ' + String(i)
    const res = await ok(ctxA, { action: 'save', saveOnly: true, config: next, revision: snap.revision })
    assert.equal(res.warn, false)
  }
  snap = await read(ctxA)
  assert.equal(snap.count, MAX_HISTORY, 'history must be capped')
  for (let i = 0; i < MAX_HISTORY; i += 1) {
    snap = await read(ctxA)
    const undone = await ok(ctxA, { action: 'undo', revision: snap.revision })
    assert.ok(undone.message.includes('已撤销并应用'))
  }
  snap = await read(ctxA)
  assert.equal(snap.count, 0); assert.equal(snap.canUndo, false)
  err = await fail(ctxA, { action: 'undo', revision: snap.revision })
  assert.ok(err.message.includes('没有可撤销'))
  pass('history is capped at ' + MAX_HISTORY + ' and undo empties it, with conflict-checked revisions')
} finally {
  // Tests below use independent profile contexts; cleanup happens in outer catch/finally.
}

const cleanup = []
try {
  // 10. Foreign relay preset and external host are detected, never replaced.
  const profileC = path.join(temp, 'profiles', 'foreign-preset')
  const ctxC = makeCtx({ profileDir: profileC, storage: makeStorage(storageRoot, {}) })
  await applyForTest(ctxC)
  cleanup.push(() => disposeCtx(ctxC))
  ctxC._state.presets.set('relay-other', { id: 'relay-other', name: 'Other', plugins: [] })
  let snapC = await read(ctxC)
  assert.equal(snapC.runtime.foreign, true)
  let candC = draftOf(); candC.modes.quality.name = '外来预设存在'
  let resC = await ok(ctxC, { action: 'save', saveOnly: false, config: candC, revision: snapC.revision })
  assert.equal(resC.warn, true)
  assert.equal(ctxC._state.presets.has('relay-other'), true, 'foreign preset must remain')
  assert.equal(ctxC._state.presets.size, 1, 'no relay presets are registered while foreign exists')
  assert.equal(ctxC._state.commands.size, 0); assert.equal(ctxC._state.guards.size, 0)
  snapC = await read(ctxC)
  assert.equal(snapC.approved, false); assert.equal(snapC.runtime.foreign, true); assert.equal(snapC.runtime.active, false)
  ctxC._state.presets.delete('relay-other')
  resC = await ok(ctxC, { action: 'save', saveOnly: false, config: candC, revision: snapC.revision })
  assert.equal(resC.warn, undefined)
  snapC = await read(ctxC)
  assert.equal(snapC.approved, true); assert.equal(snapC.runtime.active, true); assert.equal(ctxC._state.presets.size, 5)
  await disposeCtx(ctxC)

  const profileI = path.join(temp, 'profiles', 'external-host')
  const ctxI = makeCtx({ profileDir: profileI, storage: makeStorage(storageRoot, {}), editorEntries: [{ options: { name: '@local/dsh-model-relay' } }] })
  await applyForTest(ctxI)
  cleanup.push(() => disposeCtx(ctxI))
  let snapI = await read(ctxI)
  assert.equal(snapI.runtime.foreign, false, 'old @local/dsh-model-relay entry is legacy, not a foreign conflict')
  assert.deepEqual(snapI.runtime.legacy, { detected: true, presets: [] })
  let resI = await ok(ctxI, { action: 'save', saveOnly: false, config: draftOf(), revision: snapI.revision })
  assert.equal(resI.warn, undefined); assert.equal(ctxI._state.presets.size, 5, 'legacy editor hint does not block publishing')
  assert.equal(ctxI._state.editorEntries.length, 1, 'legacy editor entry is left untouched')
  snapI = await read(ctxI)
  assert.equal(snapI.runtime.active, true); assert.equal(snapI.runtime.legacy.detected, true)
  const profileLegacy = path.join(temp, 'profiles', 'legacy-collab')
  const ctxLegacy = makeCtx({ profileDir: profileLegacy, storage: makeStorage(storageRoot, {}) })
  await applyForTest(ctxLegacy)
  cleanup.push(() => disposeCtx(ctxLegacy))
  ctxLegacy._state.presets.set('collab-quality', { id: 'collab-quality', name: 'Legacy Quality', plugins: [] })
  ctxLegacy._state.presets.set('collab-fast', { id: 'collab-fast', name: 'Legacy Fast', plugins: [] })
  let snapLegacy = await read(ctxLegacy)
  assert.deepEqual(snapLegacy.runtime.legacy, { detected: true, presets: ['collab-fast', 'collab-quality'] })
  assert.equal(snapLegacy.runtime.foreign, false, 'legacy collab presets are not treated as foreign relay-* collisions')
  const coexist = draftOf(); coexist.modes.quality.name = 'legacy coexist'
  const resLegacy = await ok(ctxLegacy, { action: 'save', saveOnly: false, config: coexist, revision: snapLegacy.revision })
  assert.equal(resLegacy.warn, undefined); assert.equal(ctxLegacy._state.presets.size, 7, 'new relay presets publish while old collab presets remain')
  assert.equal(ctxLegacy._state.presets.has('collab-quality'), true, 'legacy presets are never auto-disabled')
  assert.equal(ctxLegacy._state.presets.has('collab-fast'), true)
  snapLegacy = await read(ctxLegacy)
  assert.equal(snapLegacy.runtime.active, true); assert.equal(snapLegacy.approved, true)
  assert.deepEqual(snapLegacy.runtime.legacy, { detected: true, presets: ['collab-fast', 'collab-quality'] })
  pass('legacy collab presets and old local editor entries are detected non-blocking; foreign relay-* and command conflicts avoid replacement; explicit apply waits until clear')

  // 11. Foreign relay_status command survives plugin startup and blocks unsafe auto-restore.
  const profileD = path.join(temp, 'profiles', 'foreign-command')
  const storageD = makeStorage(storageRoot, {})
  let ctxD = makeCtx({ profileDir: profileD, storage: storageD })
  await applyForTest(ctxD)
  let snapD = await read(ctxD)
  await ok(ctxD, { action: 'save', saveOnly: false, config: draftOf(), revision: snapD.revision })
  assert.equal(ctxD._state.presets.size, 5)
  await disposeCtx(ctxD)
  ctxD = makeCtx({ profileDir: profileD, storage: makeStorage(storageRoot, {}) })
  const foreignHandler = () => ({ kind: 'success', text: 'foreign relay_status' })
  ctxD._state.commands.set('relay_status', { name: 'relay_status', description: 'foreign', handler: foreignHandler })
  await applyForTest(ctxD)
  cleanup.push(() => disposeCtx(ctxD))
  assert.equal(ctxD._state.commands.get('relay_status').handler, foreignHandler, 'foreign command must not be replaced')
  assert.equal(ctxD._state.presets.size, 0, 'preset load is rolled back when the command conflicts')
  assert.equal(ctxD._state.guards.size, 0)
  snapD = await read(ctxD)
  assert.equal(snapD.runtime.foreign, true); assert.equal(snapD.runtime.active, false)
  assert.ok(snapD.runtime.issue.includes('relay_status'))
  assert.equal(snapD.approved, true, 'persisted applied config is still the last explicit apply')
  let resD = await ok(ctxD, { action: 'save', saveOnly: false, config: draftOf(), revision: snapD.revision })
  assert.equal(resD.warn, true)
  assert.equal(ctxD._state.commands.get('relay_status').handler, foreignHandler)
  pass('foreign relay_status command is preserved; preset registration and restore roll back cleanly')

  // 12. Hot publish followed by a failed applied-state write rolls the runtime back.
  const profileE = path.join(temp, 'profiles', 'persist-failure')
  const hooksE = { failSetAt: 4 }
  const ctxE = makeCtx({ profileDir: profileE, storage: makeStorage(storageRoot, hooksE) })
  await applyForTest(ctxE)
  cleanup.push(() => disposeCtx(ctxE))
  let snapE = await read(ctxE)
  const configE1 = draftOf(); configE1.modes.quality.name = 'E1 已应用'
  await ok(ctxE, { action: 'save', saveOnly: false, config: configE1, revision: snapE.revision })
  assert.equal(hooksE.writes, 2)
  snapE = await read(ctxE)
  const configE2 = clone(configE1); configE2.modes.quality.name = 'E2 发布后写失败'
  configE2.modes.extra = { name: '额外只读', role: 'review', primary: 'analyst' }
  const resE = await ok(ctxE, { action: 'save', saveOnly: false, config: configE2, revision: snapE.revision })
  assert.equal(resE.warn, true); assert.ok(resE.message.includes('恢复原运行配置'))
  assert.equal(hooksE.writes, 4, 'saveDraft write succeeded, markApplied write failed')
  assert.equal(ctxE._state.presets.has('relay-extra'), false, 'new mode must be retracted')
  assert.equal(ctxE._state.presets.size, 5)
  snapE = await read(ctxE)
  assert.ok(sameConfig(snapE.config, configE2)); assert.equal(snapE.approved, false); assert.equal(snapE.canSave, false)
  assert.ok(snapE.runtime.issue.includes('写入失败'))
  assert.deepEqual(makeAgent(ctxE, 'post-failure-lead', 'relay-quality').model.current(), configE1.models.analyst)
  const errE = await fail(ctxE, { action: 'save', saveOnly: true, config: configE2, revision: snapE.revision })
  assert.ok(errE.message.includes('存储当前不可用'))
  await disposeCtx(ctxE)

  const profileF = path.join(temp, 'profiles', 'persist-failure-no-applied')
  const hooksF = { failSetAt: 2 }
  const ctxF = makeCtx({ profileDir: profileF, storage: makeStorage(storageRoot, hooksF) })
  await applyForTest(ctxF)
  cleanup.push(() => disposeCtx(ctxF))
  let snapF = await read(ctxF)
  const configF = draftOf(); configF.modes.quality.name = 'F 首次应用'
  const resF = await ok(ctxF, { action: 'save', saveOnly: false, config: configF, revision: snapF.revision })
  assert.equal(resF.warn, true)
  assert.equal(hooksF.writes, 2)
  assert.equal(ctxF._state.presets.size, 0, 'no previously applied config: runtime is retracted')
  assert.equal(ctxF._state.commands.size, 0); assert.equal(ctxF._state.guards.size, 0)
  // runtime/guard.js listeners are retracted. The independent optional quota
  // guard keeps its inert listeners (no managed preset => never switches) until
  // the plugin itself is disposed.
  assert.equal(ctxF._state.hooks.has('agent-preset/selected'), false)
  for (const event of ['agent/created', 'agent/status', 'agent/pre-step', 'agent/request-error', 'agent/disposed']) {
    assert.ok(ctxF._state.hooks.has(event), 'quota guard listener present: ' + event)
  }
  assert.equal(ctxF._state.tools.has(CONFIG_TOOL), true)
  snapF = await read(ctxF)
  assert.equal(snapF.approved, false); assert.equal(snapF.runtime.active, false); assert.equal(snapF.canSave, false)
  pass('post-publish persistence failure rolls back to previous applied runtime or retracts with no previous apply')

  // 13. Unload, restart recovery, draft/applied separation, and profile isolation.
  const profileG = path.join(temp, 'profiles', 'restart-g')
  const storageG = makeStorage(storageRoot, {})
  let ctxG = makeCtx({ profileDir: profileG, storage: storageG })
  await applyForTest(ctxG)
  let snapG = await read(ctxG)
  const configGA = draftOf(); configGA.modes.quality.name = 'G 已应用 A'
  await ok(ctxG, { action: 'save', saveOnly: false, config: configGA, revision: snapG.revision })
  snapG = await read(ctxG)
  const configGB = clone(configGA); configGB.modes.quality.name = 'G 仅草稿 B'; configGB.modes.quality.primary = 'worker'
  await ok(ctxG, { action: 'save', saveOnly: true, config: configGB, revision: snapG.revision })
  snapG = await read(ctxG)
  assert.ok(sameConfig(snapG.config, configGB)); assert.equal(snapG.approved, false); assert.equal(snapG.runtime.active, true)
  assert.equal(snapG.runtime.appliedActive, true); assert.equal(snapG.runtime.draftActive, false)
  assert.deepEqual(makeAgent(ctxG, 'g-lead-draft-only', 'relay-quality').model.current(), configGA.models.analyst, 'live routes must still be applied A')
  await disposeCtx(ctxG)
  assert.equal(storageG.state.opened.size, 0)
  assert.equal(ctxG._state.route, null); assert.equal(ctxG._state.tools.size, 0); assert.equal(ctxG._state.presets.size, 0)
  assert.equal(ctxG._state.commands.size, 0); assert.equal(ctxG._state.guards.size, 0); assert.equal(ctxG._state.hooks.size, 0)
  ctxG = makeCtx({ profileDir: profileG, storage: makeStorage(storageRoot, {}) })
  await applyForTest(ctxG)
  cleanup.push(() => disposeCtx(ctxG))
  snapG = await read(ctxG)
  assert.ok(sameConfig(snapG.config, configGB)); assert.equal(snapG.approved, false)
  assert.equal(snapG.runtime.active, true); assert.equal(snapG.runtime.appliedActive, true); assert.equal(snapG.runtime.draftActive, false)
  assert.equal(ctxG._state.presets.size, 5)
  assert.deepEqual(makeAgent(ctxG, 'g-lead-restart', 'relay-quality').model.current(), configGA.models.analyst, 'restart restores applied A, not draft B')
  await ok(ctxG, { action: 'save', saveOnly: false, config: configGB, revision: snapG.revision })
  snapG = await read(ctxG)
  assert.equal(snapG.approved, true); assert.equal(snapG.runtime.active, true)
  assert.deepEqual(makeAgent(ctxG, 'g-lead-applied-b', 'relay-quality').model.current(), configGB.models.worker)

  const profileH = path.join(temp, 'profiles', 'restart-h')
  const ctxH = makeCtx({ profileDir: profileH, storage: makeStorage(storageRoot, {}) })
  await applyForTest(ctxH)
  cleanup.push(() => disposeCtx(ctxH))
  const snapH = await read(ctxH)
  assert.ok(sameConfig(snapH.config, defaults())); assert.equal(snapH.approved, false)
  assert.equal(snapH.runtime.active, false); assert.equal(ctxH._state.presets.size, 0)
  const domainFiles = fs.readdirSync(storageRoot).filter(name => name.endsWith('.json'))
  assert.ok(domainFiles.length >= 2, 'different profiles use different storage files')
  assert.notEqual(profileDomainName(ctxG), profileDomainName(ctxH))
  pass('unload removes all registrations and closes the domain; restart restores applied only; another profile is isolated')

  // 14. Read-only dsh_relay_config tool: exact parameters, no mutation, no secrets.
  const profileJ = path.join(temp, 'profiles', 'tool')
  const ctxJ = makeCtx({ profileDir: profileJ, storage: makeStorage(storageRoot, {}) })
  await applyForTest(ctxJ)
  cleanup.push(() => disposeCtx(ctxJ))
  let snapJ = await read(ctxJ)
  const configJ = draftOf()
  configJ.instruction = 'PRIVATE-GLOBAL-INSTRUCTION-DO-NOT-LEAK'
  configJ.modes.quality.instruction = 'PRIVATE-MODE-INSTRUCTION-DO-NOT-LEAK'
  configJ.costScheduler = { timezone: 'UTC' }
  configJ.models.worker = { candidates: [
    { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high', tier: 3, price: 0.2 },
    { provider: 'magpie-responses', model: 'codex/gpt-6.3-astra', reasoningEffort: 'high', tier: 3, price: 0.1 },
  ] }
  await ok(ctxJ, { action: 'save', saveOnly: false, config: configJ, revision: snapJ.revision })
  makeAgent(ctxJ, 'telemetry-agent', 'relay-fast', { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' })
  snapJ = await read(ctxJ)
  assert.equal(snapJ.telemetry.router.counts.evaluated, 1)
  assert.equal(snapJ.telemetry.router.counts.changed, 1)
  assert.deepEqual(snapJ.telemetry.router.recent, [{
    at: snapJ.telemetry.router.recent[0].at, kind: 'selected', preset: 'relay-fast', role: 'executor', alias: 'worker',
    from: { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' },
    to: { provider: 'magpie-responses', model: 'codex/gpt-6.3-astra', reasoningEffort: 'high' },
  }])
  assert.equal(typeof snapJ.telemetry.router.recent[0].at, 'number')
  assert.deepEqual(snapJ.telemetry.guard.limits, { subagentMaxSteps: 200, maxActiveChildrenPerParent: 3, duplicateWindowMs: 600000, pendingTtlMs: 15000 })
  assert.deepEqual(snapJ.telemetry.guard.counts, { trackedChildren: 0, pendingDelegations: 0, budgetDenied: 0, duplicateDenied: 0, concurrencyDenied: 0 })
  assert.equal(snapJ.config.instruction, 'PRIVATE-GLOBAL-INSTRUCTION-DO-NOT-LEAK', 'human RPC read keeps full draft')
  assert.equal(snapJ.runtime.appliedActive, true); assert.equal(snapJ.runtime.draftActive, true)
  const tool = ctxJ._state.tools.get(CONFIG_TOOL)
  assert.ok(tool)
  assert.equal(tool.host, 'independent')
  assert.deepEqual(tool.parameters, {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['read', 'check'], description: 'read: return the stored draft config, apply status and runtime summary. check: statically validate a candidate config without saving or applying it.' },
      config: { type: 'object', additionalProperties: true, description: 'Candidate relay configuration for action "check" only. Omit for action "read".' },
    },
    required: ['action'],
    additionalProperties: false,
  })
  assert.deepEqual(tool.output.schema, {})
  assert.equal(typeof tool.output.render, 'function')
  const toolRead = await tool.execute({ action: 'read' }, { signal: new AbortController().signal })
  assert.equal(toolRead.storage, 'profile'); assert.equal(toolRead.approved, true); assert.equal(toolRead.revision, snapJ.revision)
  assert.equal('instruction' in toolRead.config, false, 'global instructions are omitted from model-facing read')
  for (const mode of Object.values(toolRead.config.modes)) assert.equal('instruction' in mode, false, 'mode instructions are omitted from model-facing read')
  assert.equal(toolRead.instructionsOmitted, true); assert.ok(toolRead.note.includes('instruction'))
  assert.equal(JSON.stringify(toolRead).includes('PRIVATE-'), false, 'instruction text must not enter model context or logs')
  assert.equal(toolRead.runtime.active, true); assert.equal(toolRead.runtime.draftActive, true)
  assert.deepEqual(toolRead.runtime.legacy, { detected: false, presets: [] })
  assert.deepEqual(toolRead.telemetry, snapJ.telemetry, 'tool read exposes the same safe telemetry snapshot')
  assert.equal(JSON.stringify(toolRead).includes('telemetry-agent'), false, 'telemetry contains no agent ids')
  assert.equal('providers' in toolRead, false); assert.equal('diagnostic' in toolRead, false)
  ctxJ._state.presets.set('collab-review', { id: 'collab-review', name: 'Legacy Review', plugins: [] })
  const legacySnapJ = await read(ctxJ)
  assert.deepEqual(legacySnapJ.runtime.legacy, { detected: true, presets: ['collab-review'] }); assert.equal(legacySnapJ.runtime.foreign, false)
  const legacyToolRead = await tool.execute({ action: 'read' }, { signal: new AbortController().signal })
  assert.deepEqual(legacyToolRead.runtime.legacy, legacySnapJ.runtime.legacy)
  ctxJ._state.presets.delete('collab-review')
  assert.equal(JSON.stringify(toolRead).includes('must-not-pass'), false)
  const toolCheck = await tool.execute({ action: 'check', config: clone(defaults()) }, {})
  assert.deepEqual(toolCheck, { action: 'check', valid: true, warnings: [], staticOnly: true })
  const toolCheckPrivate = await tool.execute({ action: 'check', config: clone(configJ) }, {})
  assert.equal(toolCheckPrivate.valid, true); assert.equal(JSON.stringify(toolCheckPrivate).includes('PRIVATE-'), false)
  const toolBad = await tool.execute({ action: 'check', config: { ...clone(defaults()), models: { bad: { provider: 'x', model: 'y', token: 'sk-supersecretvalue12345' } } } }, {})
  assert.equal(toolBad.valid, false); assert.equal(toolBad.staticOnly, true)
  assert.equal(JSON.stringify(toolBad).includes('supersecret'), false)
  for (const forbidden of [
    { action: 'save', config: clone(defaults()), revision: snapJ.revision },
    { action: 'undo', revision: snapJ.revision },
    { action: 'apply', config: clone(defaults()), revision: snapJ.revision },
    { action: 'login', provider: 'magpie-responses' },
    { action: 'authorization', id: 'x', answer: 'y' },
    { action: 'test', model: clone(defaults().models.worker) },
    { action: 'read', config: clone(defaults()) },
    { action: 'check' },
  ]) {
    await assert.rejects(() => tool.execute(forbidden, {}), /参数无效/)
  }
  const afterTool = await read(ctxJ)
  assert.equal(afterTool.revision, snapJ.revision); assert.equal(ctxJ._state.presets.size, 5)
  assert.equal(afterTool.runtime.draftActive, true)
  assert.equal(ctxJ._state.llmCalls, 0); assert.equal(ctxJ._state.authBegins, 0)
  assert.deepEqual(afterTool.telemetry, snapJ.telemetry, 'read tool never mutates or consumes telemetry')
  const republishConfigJ = clone(configJ); republishConfigJ.modes.quality.name = 'telemetry reset on republish'
  const republishedJ = await ok(ctxJ, { action: 'save', saveOnly: false, config: republishConfigJ, revision: snapJ.revision })
  assert.ok(republishedJ.message.includes('已保存并应用'))
  snapJ = await read(ctxJ)
  assert.deepEqual(snapJ.telemetry.router, { counts: { evaluated: 0, changed: 0, kept: 0, unresolvedWorkers: 0 }, recent: [] }, 'successful republish clears cumulative router stats')
  assert.deepEqual(snapJ.telemetry.guard.counts, { trackedChildren: 0, pendingDelegations: 0, budgetDenied: 0, duplicateDenied: 0, concurrencyDenied: 0 })
  pass('read-only dsh_relay_config exposes only read/check, omits instruction text, exact parameters, no secrets or mutation')

  // 15. Authenticated RPC envelope validation.
  const routeJ = ctxJ._state.route
  const rawFetch = (headers, body) => routeJ.fetch(new Request('http://localhost' + routeJ.path, { method: 'POST', headers, body }))
  assert.equal((await rawFetch({ 'content-type': 'text/plain' }, 'x')).status, 415)
  assert.equal((await rawFetch({ 'content-type': 'application/json' }, '{bad')).status, 400)
  assert.equal((await rawFetch({ 'content-type': 'application/json' }, 'x'.repeat(MAX_REQUEST_BYTES + 1))).status, 413)
  assert.equal((await rawFetch({ 'content-type': 'application/json' }, JSON.stringify({ type: 'client-request', method: 'wrong', rpcId: '1', payload: {} }))).status, 400)
  const okResponse = await rawFetch({ 'content-type': 'application/json' }, JSON.stringify({ type: 'client-request', method: METHOD, rpcId: 'id-1', payload: { action: 'read' } }))
  assert.equal(okResponse.status, 200); assert.equal(okResponse.headers.get('cache-control'), 'no-store')
  const env = await okResponse.json(); assert.equal(env.rpcId, 'id-1'); assert.equal(env.result.ok, true)
  // A 512 KiB-scale UTF-8 body plus envelope is accepted by the transport (and then sanitized on validation error).
  const bigBody = JSON.stringify({ type: 'client-request', method: METHOD, rpcId: 'big', payload: { action: 'check', revision: snapJ.revision, config: { version: 1, junk: 'x'.repeat(MAX_CONFIG_BYTES - 200) } } })
  assert.ok(Buffer.byteLength(bigBody, 'utf8') > 131072 && Buffer.byteLength(bigBody, 'utf8') < MAX_REQUEST_BYTES)
  const bigResponse = await rawFetch({ 'content-type': 'application/json' }, bigBody)
  assert.equal(bigResponse.status, 200, '512 KiB+envelope body must not be rejected as 413')
  const bigEnv = await bigResponse.json(); assert.equal(bigEnv.result.ok, false); assert.equal(bigEnv.result.error.code, 'relay')
  assert.equal(JSON.stringify(bigEnv).includes('xxxxxxxxxx'), false, 'invalid large config values must not be echoed')
  // Config above 512 KiB is rejected before parsing/writing (envelope remains under the transport cap).
  const giantBody = JSON.stringify({ type: 'client-request', method: METHOD, rpcId: 'giant', payload: { action: 'save', saveOnly: true, revision: snapJ.revision, config: { version: 1, junk: 'x'.repeat(MAX_CONFIG_BYTES + 100) } } })
  assert.ok(Buffer.byteLength(giantBody, 'utf8') < MAX_REQUEST_BYTES)
  const giantResponse = await rawFetch({ 'content-type': 'application/json' }, giantBody)
  assert.equal(giantResponse.status, 200)
  const giantEnv = await giantResponse.json(); assert.equal(giantEnv.result.ok, false); assert.ok(giantEnv.result.error.message.includes('512 KB'))
  const afterGiant = await read(ctxJ)
  assert.equal(afterGiant.revision, snapJ.revision)
  const unknownAction = await call(ctxJ, { action: 'apply', config: clone(defaults()), revision: snapJ.revision })
  assert.equal(unknownAction.ok, false); assert.ok(unknownAction.error.message.includes('不支持'))

  // 15b. The read-only referenceSubagents RPC backs the relay main @ submenu.
  const refAgent = makeAgent(ctxJ, 'ref-parent', 'relay-quality', { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' })
  const normalAgent = makeAgent(ctxJ, 'ref-normal', '', { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' })
  const workerAgent = makeAgent(ctxJ, 'ref-worker', 'relay-worker', { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' })
  const refRecords = [
    { header: { id: refAgent.id, origin: 'user' }, title: 'parent root' },
    { header: { id: 'ref-sub-one', origin: 'subagent', parentSession: refAgent.id }, title: 'ref child one' },
    { header: { id: 'ref-sub-two', origin: 'subagent', parentSession: 'other-root' }, title: 'ref child two' },
    { header: { id: 'ref-normal-one', origin: 'user' }, title: 'ref ordinary' },
    { header: { id: 'ref-legacy-one', origin: 'user', parentSession: refAgent.id }, title: 'ref legacy ordinary' },
  ]
  const refResolverCalls = []
  ctxJ.sessionReferenceResolver = {
    config: { candidateLimit: 50 },
    ctx: { sessionQuery: { async listSessions() { return refRecords } } },
    async listCandidates(agent, query = '', limit = 50, signal) {
      refResolverCalls.push({ agent, query, limit, signal })
      if (signal && signal.aborted) throw new Error('cancelled')
      return refRecords
        .filter(record => record.header.id !== agent.id)
        .filter(record => !query || record.title.includes(query))
        .slice(0, limit)
        .map(record => ({ sessionId: record.header.id, label: record.title, displayTitle: record.title, cwd: '/workspace', sameWorkspace: true, createdAt: 1 }))
    },
  }
  const refMenu = await ok(ctxJ, { action: 'referenceSubagents', session: refAgent.id, query: '' })
  assert.deepEqual(refMenu.candidates.map(candidate => candidate.sessionId), ['ref-sub-one', 'ref-sub-two'], 'only durable origin=subagent sessions reach the submenu')
  assert.equal(refMenu.candidates[0].mention, '@[ref child one](dsh-session:' + Buffer.from(JSON.stringify('ref-sub-one'), 'utf8').toString('base64url') + ')')
  assert.equal(refMenu.candidates[0].label, 'ref child one')
  assert.equal(refMenu.candidates[0].sameWorkspace, true)
  const refQuery = await ok(ctxJ, { action: 'referenceSubagents', session: refAgent.id, query: 'child two' })
  assert.deepEqual(refQuery.candidates.map(candidate => candidate.sessionId), ['ref-sub-two'], 'the query is forwarded to the original resolver')
  assert.equal(refResolverCalls.at(-1).limit, 500, 'the host cap is 500 candidates')
  assert.equal(refResolverCalls.at(-1).query, 'child two')
  assert.equal(refResolverCalls.at(-1).agent.id, refAgent.id)
  assert.deepEqual((await ok(ctxJ, { action: 'referenceSubagents', session: normalAgent.id, query: '' })).candidates, [], 'non-relay sessions keep DSH native menus')
  assert.deepEqual((await ok(ctxJ, { action: 'referenceSubagents', session: workerAgent.id, query: '' })).candidates, [], 'internal relay workers keep DSH native menus')
  assert.deepEqual((await ok(ctxJ, { action: 'referenceSubagents', session: 'missing-session', query: '' })).candidates, [], 'unknown sessions return an empty list')
  assert.equal((await fail(ctxJ, { action: 'referenceSubagents', session: refAgent.id, query: '', extra: true })).message.includes('参数无效'), true)
  assert.equal((await fail(ctxJ, { action: 'referenceSubagents', session: '', query: '' })).message.includes('会话'), true)
  assert.equal((await fail(ctxJ, { action: 'referenceSubagents', session: refAgent.id, query: 'x'.repeat(201) })).message.includes('搜索'), true)
  assert.equal(refResolverCalls.length, 2, 'invalid or non-managed requests never reach the resolver')
  assert.equal(ctxJ._state.route.path, '/api/dsh-model-relay-v1')
  delete ctxJ.sessionReferenceResolver
  pass('RPC enforces UTF-8 512KB+envelope limit, rejects wrong content type/malformed/oversized/wrong envelopes and unknown actions')

  // 16. Missing/broken storage degrades to read-only and never applies defaults.
  const profileK = path.join(temp, 'profiles', 'no-storage')
  const ctxK = makeCtx({ profileDir: profileK, storageDomain: false })
  await applyForTest(ctxK)
  cleanup.push(() => disposeCtx(ctxK))
  let snapK = await read(ctxK)
  assert.equal(snapK.storage, 'profile'); assert.equal(snapK.canSave, false)
  assert.equal(snapK.runtime.active, false); assert.equal(ctxK._state.presets.size, 0)
  assert.ok(snapK.runtime.issue.includes('storageDomain'))
  let resK = await fail(ctxK, { action: 'save', saveOnly: true, config: draftOf(), revision: snapK.revision })
  assert.ok(resK.message.includes('存储当前不可用'))
  const checkedK = await ok(ctxK, { action: 'check', config: draftOf(), revision: snapK.revision })
  assert.deepEqual(checkedK, { warnings: [] })
  await disposeCtx(ctxK)

  const profileL = path.join(temp, 'profiles', 'bad-storage')
  const ctxL = makeCtx({ profileDir: profileL, storage: makeStorage(storageRoot, { failOpen: 'version-mismatch' }) })
  await applyForTest(ctxL)
  cleanup.push(() => disposeCtx(ctxL))
  const snapL = await read(ctxL)
  assert.equal(snapL.canSave, false); assert.equal(snapL.runtime.active, false)
  assert.ok(snapL.runtime.issue.includes('version-mismatch')); assert.equal(ctxL._state.presets.size, 0)
  assert.equal(snapL.runtime.issue.includes(storageRoot), false)
  pass('missing or failed storage is read-only, diagnosed without paths, and never auto-applies')

  // 17. First import of a single-mode v1 config: pristine built-in example may be replaced,
  // but saved/applied real modes and built-in role definitions stay protected.
  const singleMode = {
    version: 1,
    models: { worker: { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' } },
    modes: { 'my-mode': { name: '单模式执行', role: 'execute', primary: 'worker' } },
  }
  const profileM = path.join(temp, 'profiles', 'pristine-first-import-save')
  let ctxM = makeCtx({ profileDir: profileM, storage: makeStorage(storageRoot, {}) })
  await applyForTest(ctxM)
  cleanup.push(() => disposeCtx(ctxM))
  let snapM = await read(ctxM)
  assert.deepEqual(await ok(ctxM, { action: 'check', config: singleMode, revision: snapM.revision }), { warnings: [] }, 'pristine check accepts single-mode import without default modes')
  let resM = await ok(ctxM, { action: 'save', saveOnly: true, config: singleMode, revision: snapM.revision })
  assert.equal(resM.warn, false, 'check must not mark the pristine example as saved')
  snapM = await read(ctxM)
  assert.ok(sameConfig(snapM.config, singleMode)); assert.equal(snapM.approved, false); assert.equal(snapM.runtime.active, false)
  await disposeCtx(ctxM)
  ctxM = makeCtx({ profileDir: profileM, storage: makeStorage(storageRoot, {}) })
  await applyForTest(ctxM)
  snapM = await read(ctxM)
  assert.ok(sameConfig(snapM.config, singleMode)); assert.equal(snapM.approved, false)
  assert.equal(ctxM._state.presets.size, 0, 'saved single-mode draft is not auto-applied on restart')
  const secondSingle = {
    version: 1,
    models: { worker: { provider: 'deepseek-account', model: 'deepseek-flash' } },
    modes: { 'other-mode': { name: '另一模式', role: 'execute', primary: 'worker' } },
  }
  let errM = await fail(ctxM, { action: 'save', saveOnly: true, config: secondSingle, revision: snapM.revision })
  assert.ok(errM.message.includes('不能移除现有模式'), 'a saved real mode cannot be removed on the next import')
  errM = await fail(ctxM, { action: 'save', saveOnly: true, config: draftOf(), revision: snapM.revision })
  assert.ok(errM.message.includes('不能移除现有模式'), 'saved single-mode draft cannot be replaced by the built-in example')
  await ok(ctxM, { action: 'save', saveOnly: false, config: singleMode, revision: snapM.revision })
  snapM = await read(ctxM)
  assert.equal(snapM.approved, true); assert.equal(snapM.runtime.active, true); assert.equal(ctxM._state.presets.size, 3)
  assert.ok(ctxM._state.presets.has('relay-my-mode'))
  const widenedRole = clone(singleMode); widenedRole.modes['my-mode'].role = 'review'
  errM = await fail(ctxM, { action: 'save', saveOnly: false, config: widenedRole, revision: snapM.revision })
  assert.ok(errM.message.includes('不能移除现有模式或改变其权限角色'), 'an applied mode role cannot be widened or changed')
  errM = await fail(ctxM, { action: 'save', saveOnly: false, config: secondSingle, revision: snapM.revision })
  assert.ok(errM.message.includes('不能移除现有模式'), 'an applied mode cannot be removed')
  assert.equal(ctxM._state.presets.size, 3); assert.equal((await read(ctxM)).approved, true)
  await disposeCtx(ctxM)

  const profileN = path.join(temp, 'profiles', 'pristine-builtin-role')
  const ctxN = makeCtx({ profileDir: profileN, storage: makeStorage(storageRoot, {}) })
  await applyForTest(ctxN)
  cleanup.push(() => disposeCtx(ctxN))
  const snapN = await read(ctxN)
  const badBuiltinRole = {
    version: 1,
    models: { worker: { provider: 'deepseek-account', model: 'deepseek-flash' } },
    modes: {
      quality: { name: '伪装质量', role: 'execute', primary: 'worker' },
      'my-mode': { name: '单模式执行', role: 'execute', primary: 'worker' },
    },
  }
  const errN = await fail(ctxN, { action: 'check', config: badBuiltinRole, revision: snapN.revision })
  assert.ok(errN.message.includes('内置模式角色'), 'even pristine imports keep built-in IDs on their declared roles')
  assert.equal(ctxN._state.presets.size, 0)
  await disposeCtx(ctxN)

  const profileO = path.join(temp, 'profiles', 'pristine-direct-apply')
  const ctxO = makeCtx({ profileDir: profileO, storage: makeStorage(storageRoot, {}) })
  await applyForTest(ctxO)
  cleanup.push(() => disposeCtx(ctxO))
  const snapO = await read(ctxO)
  resM = await ok(ctxO, { action: 'save', saveOnly: false, config: singleMode, revision: snapO.revision })
  assert.ok(resM.message.includes('已保存并应用'))
  const afterO = await read(ctxO)
  assert.equal(afterO.approved, true); assert.equal(afterO.runtime.active, true); assert.equal(afterO.runtime.draftActive, true)
  assert.ok(sameConfig(afterO.config, singleMode)); assert.equal(ctxO._state.presets.size, 3)
  await disposeCtx(ctxO)
  pass('pristine first import allows a single-mode v1 config; saved/applied modes and built-in roles stay protected')

  // 18. Optional Magpie Codex quota guard: independent snapshot/settings, strict
  // guardSave RPC, managed-only switching and restart persistence.
  const profileQ = path.join(temp, 'profiles', 'quota-guard')
  const hooksQ = {}
  const storageQ = makeStorage(storageRoot, hooksQ)
  const quotaHolder = {
    text: JSON.stringify({
      'codex/account@example.invalid': {
        quota: { provider: 'codex', windows: [{ name: '5 hours', used: 85 }, { name: '7 days', used: 20 }] },
      },
    }),
  }
  const quotaTimersQ = { scheduled: [], cleared: [] }
  const growQuotaGuardOptions = {
    readText: () => quotaHolder.text,
    now: () => 1790000000000,
    timers: {
      setInterval(fn, ms) {
        const handle = { fn, ms, unref() { handle.unrefed = true } }
        quotaTimersQ.scheduled.push(handle)
        return handle
      },
      clearInterval(handle) { quotaTimersQ.cleared.push(handle) },
    },
  }
  let ctxQ = makeCtx({ profileDir: profileQ, storage: storageQ })
  await apply(ctxQ, { quotaGuard: growQuotaGuardOptions })
  cleanup.push(() => disposeCtx(ctxQ))
  let stQ = ctxQ._state
  let snapQ = await read(ctxQ)
  const g0 = snapQ.quotaGuard
  assert.ok(g0, 'read must include quotaGuard')
  assert.equal(g0.status, 'ok'); assert.equal(g0.canSave, true)
  assert.deepEqual(g0.settings, { enabled: true, reserve5hPercent: 5, reserve7dPercent: 5, quotasPath: '~/.config/magpie/quotas.json', autoRestore: false })
  assert.deepEqual(g0.guardedProviders, ['magpie-responses', 'magpie'])
  assert.deepEqual(g0.fallback, { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' })
  assert.deepEqual(g0.pressure, { over: false, accounts: 1, best5hRemaining: 15, best7dRemaining: 80, reason: 'ok' })
  assert.equal(g0.lastSwitch, null)
  assert.equal(g0.lastRestore, null)
  assert.equal(g0.pendingRestores, 0)
  assert.equal(storageQ.state.openNames.includes(profileDomainName(ctxQ) + '_guard'), true, 'guard settings use a separate profile domain')
  assert.equal(JSON.stringify(snapQ).includes('example.invalid'), false, 'RPC read never exposes account identifiers')
  assert.equal(quotaTimersQ.scheduled.length, 1); assert.equal(quotaTimersQ.scheduled[0].unrefed, true)
  const toolQ = stQ.tools.get(CONFIG_TOOL)
  const toolReadQ = await toolQ.execute({ action: 'read' }, { signal: new AbortController().signal })
  assert.equal('quotaGuard' in toolReadQ, false, 'model-facing read-only tool does not expose guard settings or quotas')
  assert.equal(JSON.stringify(toolReadQ).includes('quotaGuard'), false)

  const configQ = draftOf(); configQ.modes.quality.name = 'Q 配额守卫'
  let resQ = await ok(ctxQ, { action: 'save', saveOnly: false, config: configQ, revision: snapQ.revision })
  assert.ok(resQ.message.includes('已保存并应用'))
  snapQ = await read(ctxQ)
  const appliedRevisionQ = snapQ.revision
  const qLead = makeAgent(ctxQ, 'q-lead', 'relay-quality')
  assert.deepEqual(qLead.model.current(), configQ.models.analyst, 'default 5% reserve does not trigger at 15% remaining')
  const qStandard = makeAgent(ctxQ, 'q-standard', 'standard', configQ.models.analyst)
  fire(ctxQ, 'agent/status', { agent: qStandard, status: 'running' })
  assert.deepEqual(qStandard.model.current(), configQ.models.analyst, 'standard presets are never touched even when over threshold')

  const guardBefore = snapQ.quotaGuard
  resQ = await ok(ctxQ, { action: 'guardSave', settings: { ...guardBefore.settings, reserve5hPercent: 15, reserve7dPercent: 15 }, revision: guardBefore.revision })
  assert.deepEqual(Object.keys(resQ).sort(), ['message', 'quotaGuard', 'warn'])
  assert.equal(resQ.message, '配额守卫设置已保存。'); assert.equal(resQ.warn, false)
  assert.equal(resQ.quotaGuard.settings.reserve5hPercent, 15)
  assert.equal(resQ.quotaGuard.pressure.over, true); assert.equal(resQ.quotaGuard.pressure.reason, '5h-reserve')
  assert.equal(resQ.quotaGuard.lastSwitch.forced, false); assert.equal(resQ.quotaGuard.lastSwitch.reason, '5h-reserve')
  assert.equal(resQ.quotaGuard.lastSwitch.from.provider, 'magpie-responses')
  assert.deepEqual(resQ.quotaGuard.lastSwitch.to, resQ.quotaGuard.fallback)
  assert.equal(resQ.quotaGuard.lastSwitch.at, new Date(1790000000000).toISOString())
  assert.deepEqual(qLead.model.current(), resQ.quotaGuard.fallback, 'saved threshold takes effect immediately on live managed session')
  let afterGuardSave = await read(ctxQ)
  assert.equal(afterGuardSave.revision, appliedRevisionQ, 'guardSave does not change the relay config revision')
  assert.equal(afterGuardSave.approved, true); assert.ok(sameConfig(afterGuardSave.config, configQ))
  assert.equal(afterGuardSave.quotaGuard.revision, resQ.quotaGuard.revision)

  const guardRevisionQ = resQ.quotaGuard.revision
  const writesBeforeInvalid = hooksQ.writes
  for (const badPayload of [
    { action: 'guardSave', settings: { ...resQ.quotaGuard.settings, reserve5hPercent: 101 }, revision: guardRevisionQ },
    { action: 'guardSave', settings: { ...resQ.quotaGuard.settings, reserve5hPercent: 5.5 }, revision: guardRevisionQ },
    { action: 'guardSave', settings: { ...resQ.quotaGuard.settings, enabled: 'yes' }, revision: guardRevisionQ },
    { action: 'guardSave', settings: { ...resQ.quotaGuard.settings, quotasPath: '//server/share/quotas.json' }, revision: guardRevisionQ },
    { action: 'guardSave', settings: { ...resQ.quotaGuard.settings, quotasPath: '' }, revision: guardRevisionQ },
    { action: 'guardSave', settings: { ...resQ.quotaGuard.settings, extra: true }, revision: guardRevisionQ },
    { action: 'guardSave', settings: { ...resQ.quotaGuard.settings }, revision: guardRevisionQ + '-stale' },
    { action: 'guardSave', settings: { ...resQ.quotaGuard.settings }, revision: guardRevisionQ, extra: 'x' },
    { action: 'guardSave', settings: null, revision: guardRevisionQ },
    { action: 'guardSave', revision: guardRevisionQ },
  ]) {
    const badGuard = await fail(ctxQ, badPayload)
    assert.equal(badGuard.code, 'relay'); assert.ok(badGuard.message.length > 0)
  }
  assert.equal(hooksQ.writes, writesBeforeInvalid, 'invalid or stale guardSave writes nothing')
  afterGuardSave = await read(ctxQ)
  assert.equal(afterGuardSave.quotaGuard.settings.reserve5hPercent, 15)
  assert.equal(afterGuardSave.quotaGuard.revision, guardRevisionQ)
  assert.equal(afterGuardSave.revision, appliedRevisionQ)

  resQ = await ok(ctxQ, { action: 'guardSave', settings: { ...resQ.quotaGuard.settings, enabled: false }, revision: guardRevisionQ })
  assert.equal(resQ.quotaGuard.status, 'disabled'); assert.equal(resQ.quotaGuard.pressure, null)
  assert.equal(resQ.quotaGuard.canSave, true)
  assert.deepEqual(qLead.model.current(), resQ.quotaGuard.fallback, 'disabling never restores an existing fallback')
  const qLeadDisabled = makeAgent(ctxQ, 'q-lead-disabled', 'relay-quality')
  fire(ctxQ, 'agent/status', { agent: qLeadDisabled, status: 'running' })
  assert.deepEqual(qLeadDisabled.model.current(), configQ.models.analyst, 'disabled guard does not switch new managed sessions')
  const disabledGuardRevision = resQ.quotaGuard.revision
  await disposeCtx(ctxQ)
  assert.equal(stQ.hooks.size, 0, 'plugin dispose removes quota guard listeners')
  assert.equal(stQ.route, null); assert.equal(quotaTimersQ.cleared.length, 1)
  assert.equal(storageQ.state.opened.size, 0)

  ctxQ = makeCtx({ profileDir: profileQ, storage: makeStorage(storageRoot, {}) })
  await apply(ctxQ, { quotaGuard: growQuotaGuardOptions })
  stQ = ctxQ._state
  snapQ = await read(ctxQ)
  assert.equal(snapQ.approved, true); assert.equal(snapQ.runtime.active, true); assert.equal(stQ.presets.size, 5)
  assert.equal(snapQ.quotaGuard.status, 'disabled'); assert.equal(snapQ.quotaGuard.settings.enabled, false)
  assert.equal(snapQ.quotaGuard.revision, disabledGuardRevision, 'guard settings survive restart')
  assert.equal(snapQ.quotaGuard.pressure, null)
  const qRestartLead = makeAgent(ctxQ, 'q-restart-lead', 'relay-quality')
  fire(ctxQ, 'agent/status', { agent: qRestartLead, status: 'running' })
  assert.deepEqual(qRestartLead.model.current(), configQ.models.analyst, 'persisted disabled guard does not switch after restart')
  resQ = await ok(ctxQ, { action: 'guardSave', settings: { ...snapQ.quotaGuard.settings, enabled: true }, revision: snapQ.quotaGuard.revision })
  assert.equal(resQ.quotaGuard.status, 'ok'); assert.equal(resQ.quotaGuard.pressure.over, true)
  assert.deepEqual(qRestartLead.model.current(), resQ.quotaGuard.fallback, 're-enabled persisted guard switches managed sessions immediately')
  assert.equal((await read(ctxQ)).revision, snapQ.revision, 'restart guardSave also leaves relay config revision untouched')
  const qLate = makeAgent(ctxQ, 'q-late-managed', 'relay-quality')
  assert.deepEqual(qLate.model.current(), resQ.quotaGuard.fallback, 'new managed session is guarded after restart and re-enable')
  await disposeCtx(ctxQ)

  // Restart again with the guard persisted as enabled and the quota snapshot
  // over threshold: re-applied managed routes must be guarded from startup.
  ctxQ = makeCtx({ profileDir: profileQ, storage: makeStorage(storageRoot, {}) })
  await apply(ctxQ, { quotaGuard: growQuotaGuardOptions })
  stQ = ctxQ._state
  snapQ = await read(ctxQ)
  assert.equal(snapQ.approved, true); assert.equal(snapQ.runtime.active, true)
  assert.equal(snapQ.quotaGuard.settings.enabled, true); assert.equal(snapQ.quotaGuard.pressure.over, true)
  const qRestartEnabled = makeAgent(ctxQ, 'q-restart-enabled', 'relay-quality')
  assert.deepEqual(qRestartEnabled.model.current(), snapQ.quotaGuard.fallback, 'enabled persisted guard works after a normal restart')
  await disposeCtx(ctxQ)
  pass('optional quota guard snapshot, strict guardSave RPC, managed-only switch, separate domain and restart behavior')

  // 19. Per-alias candidate chains: main primary and worker/critic role chains via parent session.
  const profileR = path.join(temp, 'profiles', 'role-candidates')
  const ctxR = makeCtx({ profileDir: profileR, storage: makeStorage(storageRoot, {}) })
  const quotaTextR = JSON.stringify({
    'codex/role@example.invalid': {
      quota: { provider: 'codex', windows: [{ name: '5 hours', used: 95 }, { name: '7 days', used: 20 }] },
    },
  })
  const timersR = []
  await apply(ctxR, { quotaGuard: {
    readText: () => quotaTextR,
    now: () => 1790000000000,
    timers: {
      setInterval(fn, ms) { const handle = { fn, ms, unref() {} }; timersR.push(handle); return handle },
      clearInterval() {},
    },
  } })
  cleanup.push(() => disposeCtx(ctxR))
  const leadFirstR = { provider: 'magpie-responses', model: 'codex/gpt-6.3-astra', reasoningEffort: 'high' }
  const directLowR = { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'low' }
  const directHighR = { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' }
  const candidateConfigR = {
    version: 1,
    models: {
      leadGpt: { candidates: [leadFirstR, directHighR] },
      workerGpt: { candidates: [leadFirstR, directLowR] },
      criticGpt: { candidates: [leadFirstR, directHighR] },
      helperMain: { candidates: [directLowR, directHighR] },
      singleGpt: { candidates: [{ ...leadFirstR, tier: 3, price: 0.1, peakAware: false }] },
    },
    modes: {
      'gpt-pilot': {
        name: '候选角色测试',
        role: 'lead',
        primary: 'leadGpt',
        executor: 'workerGpt',
        helper: 'helperMain',
        reviewer: 'criticGpt',
      },
      'gpt-single': {
        name: '单候选固定兜底测试',
        role: 'lead',
        primary: 'singleGpt',
        executor: 'workerGpt',
        helper: 'helperMain',
        reviewer: 'criticGpt',
      },
    },
  }
  let snapR = await read(ctxR)
  const saveR = await ok(ctxR, { action: 'save', saveOnly: false, config: candidateConfigR, revision: snapR.revision })
  assert.ok(saveR.message.includes('已保存并应用'))
  const rMain = makeAgent(ctxR, 'r-main', 'relay-gpt-pilot', leadFirstR)
  assert.deepEqual(rMain.model.current(), directHighR,
    'main lead switches from primary to its second candidate in the bound alias under pressure')
  const statusMainR = ctxR._state.commands.get('relay_status').handler({ agent: rMain }).text
  assert.ok(statusMainR.includes('主模型候选顺序'))
  assert.ok(statusMainR.includes('候选顺序'))
  assert.equal(statusMainR.includes('leadGpt'), false, 'status output must not expose alias names')
  assert.equal(statusMainR.includes('executorAlt'), false)
  const rWorker = makeAgent(ctxR, 'r-worker', 'relay-worker', leadFirstR, { parentSession: 'r-main' })
  assert.deepEqual(rWorker.model.current(), directLowR,
    'relay-worker child maps to parent relay_execute target alias candidates')
  const rCritic = makeAgent(ctxR, 'r-critic', 'relay-critic', leadFirstR, { parentSession: 'r-main' })
  assert.deepEqual(rCritic.model.current(), directHighR,
    'relay-critic child maps to parent relay_review target alias candidates')
  const rHelper = makeAgent(ctxR, 'r-helper', 'relay-worker', directLowR, { parentSession: 'r-main' })
  assert.deepEqual(rHelper.model.current(), directLowR, 'non-guarded direct helper primary is untouched by pressure')
  const requestErrorHandlersR = [...(ctxR._state.hooks.get('agent/request-error') ?? [])]
  const runRequestErrorR = (agent, provider, code) => {
    let index = 0
    const next = () => {
      const handler = requestErrorHandlersR[index]
      index += 1
      if (!handler) return 'retry'
      return handler({ agent, provider, failure: { code } }, next)
    }
    return next()
  }
  let helperErrorResult = runRequestErrorR(rHelper, 'deepseek-account', 'QUOTA')
  assert.equal(helperErrorResult, undefined)
  assert.deepEqual(rHelper.model.current(), directHighR,
    'helper child with a QUOTA error continues its relay_quick target alias candidate chain, even for a direct provider')
  const rSingle = makeAgent(ctxR, 'r-single', 'relay-gpt-single', leadFirstR)
  assert.deepEqual(rSingle.model.current(), directHighR,
    'a candidates-form alias with only one candidate keeps the old fixed guarded fallback for a guarded primary')
  const rOrphan = makeAgent(ctxR, 'r-orphan', 'relay-worker', leadFirstR, { parentSession: 'missing-parent' })
  assert.deepEqual(rOrphan.model.current(), directHighR,
    'a child without a resolvable parent falls back only to the legacy fixed fallback, not parent candidate chains')
  const rUnknownSlot = makeAgent(ctxR, 'r-unknown-slot', 'relay-worker', { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'medium' }, { parentSession: 'r-main' })
  const unknownErrorResult = runRequestErrorR(rUnknownSlot, 'deepseek-account', 'QUOTA')
  assert.equal(unknownErrorResult, 'retry')
  assert.deepEqual(rUnknownSlot.model.current(), { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'medium' },
    'an unmatched child selection never switches conservatively')
  await disposeCtx(ctxR)
  pass('per-alias candidate chains: main primary, relay_execute/relay_quick/relay_review via parent session, and conservative fallbacks')

  process.stdout.write('PASS  host backend suite: ' + passed + ' sections completed\n')
} finally {
  for (const fn of cleanup.reverse()) { try { await fn() } catch {} }
  // Remove any live domains from failed tests before deleting the temp tree.
  fs.rmSync(temp, { recursive: true, force: true })
}
