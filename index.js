/**
 * dsh-model-relay — independent model collaboration center for DSH 0.3.0-rc.3.
 *
 * Host entry: registers the authenticated /api/dsh-model-relay-v1 RPC route,
 * persists state through the profile-scoped DSH storage domain, publishes
 * relay-* presets only on explicit apply, and offers one read-only model tool.
 * It never reads user skills/scripts, writes profile files, installs anything,
 * logs in, tests models, or changes routing on its own.
 */
import { openProfileStore, Notice, CONFLICT_MESSAGE, READ_ONLY_MESSAGE } from './lib/store.js'
import { runtime } from './lib/runtime.js'
import { directory, capabilities, probe, validate, logins } from './lib/providers.js'
import { createQuotaGuard } from './lib/quota-guard.js'
import { createCostGuard } from './lib/cost-guard.js'
import { createCostRouter } from './lib/cost-router.js'
import { createUsageLedger } from './lib/usage-ledger.js'
import { createReferenceFilter, listSubagentReferenceCandidates, SUBAGENT_CANDIDATE_LIMIT } from './lib/reference-filter.js'

export const inject = ['connection', 'agentPresets', 'agents', 'commands', 'tools', 'llm']

export const METHOD = 'dsh-model-relay-v1'
export const RPC_PATH = '/api/' + METHOD
export const CONFIG_TOOL = 'dsh_relay_config'
export const READ_ONLY_ACTIONS = Object.freeze(['read', 'check'])
export const MAX_CONFIG_BYTES = 512 * 1024
export const MAX_REQUEST_BYTES = MAX_CONFIG_BYTES + 64 * 1024

const CONFIG_TOOL_PARAMETERS = Object.freeze({
  type: 'object',
  properties: {
    action: {
      type: 'string',
      enum: ['read', 'check'],
      description: 'read: return the stored draft config, apply status and runtime summary. check: statically validate a candidate config without saving or applying it.',
    },
    config: {
      type: 'object',
      additionalProperties: true,
      description: 'Candidate relay configuration for action "check" only. Omit for action "read".',
    },
  },
  required: ['action'],
  additionalProperties: false,
})

const CONFIG_TOOL_DESCRIPTION = [
  'Read-only model collaboration configuration helper.',
  'action="read" returns the stored draft relay config (with global and per-mode instruction text omitted), revision, approved/canSave/canUndo status and runtime summary.',
  'action="check" runs static configuration/schema/credential-text validation on a candidate config and returns warnings; it performs no provider, credential, network or runtime check.',
  'This tool cannot save, apply, undo, test models, log in, change permissions or read credentials.',
].join(' ')

const TOOL_USAGE_ERROR = '参数无效：此工具只接受 {"action":"read"} 或 {"action":"check","config":{...}}；不能保存、应用、撤销、登录、测试或修改权限。'
const INSTRUCTIONS_OMITTED_NOTE = 'Global and per-mode instruction text is intentionally omitted from this model-facing read so private project constraints are not placed in model context or logs. Use the center UI or CLI to inspect instructions.'

function safeBuild(store, config) {
  try { return store.build(config) } catch { return null }
}

/** Remove free-form project instructions from the model-facing read payload only. */
function withoutInstructions(config) {
  let copy
  try { copy = JSON.parse(JSON.stringify(config)) } catch { return {} }
  if (!copy || typeof copy !== 'object' || Array.isArray(copy)) return {}
  delete copy.instruction
  if (copy.modes && typeof copy.modes === 'object' && !Array.isArray(copy.modes)) {
    for (const mode of Object.values(copy.modes)) {
      if (mode && typeof mode === 'object' && !Array.isArray(mode)) delete mode.instruction
    }
  }
  return copy
}

export async function apply(ctx, options = {}) {
  const store = await openProfileStore(ctx)
  const engine = runtime(ctx)
  const auth = logins(ctx)
  const lifetime = new AbortController()
  let writing = Promise.resolve()
  let testing = false
  let offTool = null
  let offRoute = null
  let quotaGuard = null
  let costGuard = null
  let costRouter = null
  let usageLedger = null
  let referenceFilter = null

  ctx.effect(() => async () => {
    lifetime.abort()
    auth.cancel()
    // ctx.connection.fetch.register returns an async disposer; await it so a
    // hot reload never starts the replacement while the old route is releasing.
    try { if (typeof offRoute === 'function') await offRoute() } catch {}
    try { if (typeof offTool === 'function') await offTool() } catch {}
    try { await writing } catch {}
    try { if (costRouter) await costRouter.dispose() } catch {}
    try { if (costGuard) await costGuard.dispose() } catch {}
    try { if (quotaGuard) await quotaGuard.dispose() } catch {}
    try { if (usageLedger) await usageLedger.dispose() } catch {}
    try { if (referenceFilter) await referenceFilter.dispose() } catch {}
    try { await store.close() } catch {}
    await engine.dispose()
  }, 'model relay center')

  function appliedResultOf(view) {
    return view.applied === null ? null : safeBuild(store, view.applied)
  }

  async function statusFor(view) {
    const appliedResult = appliedResultOf(view)
    const draftResult = safeBuild(store, view.config)
    try {
      return await engine.status(appliedResult, draftResult)
    } catch {
      return { presets: [], active: false, appliedActive: false, draftActive: false, foreign: false, legacy: { detected: false, presets: [] }, issue: '运行诊断暂不可用；未修改任何路由。' }
    }
  }

  function legacySnapshot(status) {
    try {
      const legacy = status && status.legacy
      if (!legacy || typeof legacy !== 'object') return { detected: false, presets: [] }
      return {
        detected: legacy.detected === true,
        presets: Array.isArray(legacy.presets) ? legacy.presets.filter(id => typeof id === 'string').slice(0, 32) : [],
      }
    } catch {
      return { detected: false, presets: [] }
    }
  }

  function telemetrySnapshot() {
    let router = null
    let guard = null
    try {
      if (costRouter && typeof costRouter.stats === 'function') router = costRouter.stats()
    } catch {}
    try {
      if (costGuard && typeof costGuard.stats === 'function') guard = costGuard.stats()
    } catch {}
    return { router, guard }
  }

  function resetTelemetry() {
    try { if (costRouter && typeof costRouter.resetStats === 'function') costRouter.resetStats() } catch {}
    try { if (costGuard && typeof costGuard.resetStats === 'function') costGuard.resetStats() } catch {}
  }

  async function readSnapshot(session, withDirectory) {
    const view = store.view()
    const status = await statusFor(view)
    let providers = []
    if (withDirectory) {
      try { providers = await directory(ctx, view.config) } catch { providers = [] }
    }
    return {
      config: view.config,
      count: view.count,
      canUndo: view.count > 0,
      revision: view.revision,
      storage: view.storage,
      canSave: view.canSave,
      synced: view.approved,
      approved: view.approved,
      providers,
      runtime: {
        presets: status.presets,
        active: Boolean(status.appliedActive),
        appliedActive: Boolean(status.appliedActive),
        draftActive: Boolean(status.draftActive),
        foreign: Boolean(status.foreign),
        legacy: legacySnapshot(status),
        issue: status.issue || view.issue,
      },
      diagnostic: withDirectory ? engine.diagnostic(session) : null,
      quotaGuard: quotaGuard.view(),
      usageLedger: usageLedgerView(session),
      telemetry: telemetrySnapshot(),
    }
  }

  // A read-only model-facing helper. Its execute path can only read status or
  // statically validate; it never calls the login, probe, publish or store
  // write paths and never returns provider directory or credential state.
  function createConfigTool() {
    return {
      name: CONFIG_TOOL,
      description: CONFIG_TOOL_DESCRIPTION,
      parameters: JSON.parse(JSON.stringify(CONFIG_TOOL_PARAMETERS)),
      host: 'independent',
      output: {
        schema: {},
        render(_args, value) {
          return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
        },
      },
      async execute(args) {
        if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error(TOOL_USAGE_ERROR)
        const keys = Object.keys(args)
        if (keys.some(key => key !== 'action' && key !== 'config')) throw new Error(TOOL_USAGE_ERROR)
        if (args.action === 'read') {
          if (args.config !== undefined) throw new Error(TOOL_USAGE_ERROR)
          const view = await readSnapshot(undefined, false)
          return {
            action: 'read',
            config: withoutInstructions(view.config),
            instructionsOmitted: true,
            note: INSTRUCTIONS_OMITTED_NOTE,
            revision: view.revision,
            storage: view.storage,
            canSave: view.canSave,
            approved: view.approved,
            count: view.count,
            canUndo: view.canUndo,
            runtime: view.runtime,
            telemetry: view.telemetry,
          }
        }
        if (args.action === 'check') {
          if (!args.config || typeof args.config !== 'object' || Array.isArray(args.config)) throw new Error(TOOL_USAGE_ERROR)
          try {
            store.build(args.config)
            return { action: 'check', valid: true, warnings: [], staticOnly: true }
          } catch (error) {
            if (error instanceof Notice) return { action: 'check', valid: false, warnings: [error.message], staticOnly: true }
            return { action: 'check', valid: false, warnings: ['配置未通过静态校验。'], staticOnly: true }
          }
        }
        throw new Error(TOOL_USAGE_ERROR)
      },
    }
  }

  try {
    if (ctx.tools && typeof ctx.tools.register === 'function') offTool = ctx.tools.register(createConfigTool())
  } catch {
    // A name collision with another plugin must not break the host center.
    offTool = null
  }

  // Restore only the last explicitly applied configuration. A saved draft or
  // the built-in defaults are never applied on startup.
  const initial = store.view()
  if (initial.applied !== null) {
    const appliedResult = safeBuild(store, initial.applied)
    if (appliedResult) {
      try { await engine.publish(appliedResult, true) } catch { /* Keep the center available for diagnostics. */ }
    }
  }

  // Hide subagent sessions from @ references only in managed relay main modes.
  // The resolver service may arrive after this plugin; ctx.inject follows its
  // lifecycle, and dispose restores the original instance method.
  try {
    referenceFilter = createReferenceFilter(ctx, { runtime: engine })
    if (referenceFilter && referenceFilter.ready) await referenceFilter.ready
  } catch {
    referenceFilter = null
  }

  // Cost guard (managed-subagent step budget + delegation dedupe/concurrency).
  // It is mounted at plugin startup even when no relay preset is applied and
  // only acts on agents whose current preset this runtime manages.
  try {
    const costOptions = options && typeof options === 'object' && options.costGuard && typeof options.costGuard === 'object'
      ? options.costGuard
      : {}
    costGuard = await createCostGuard(ctx, { ...costOptions, runtime: engine })
  } catch {
    costGuard = null
  }

  // Cost scheduler/router: listens after costGuard and before quotaGuard so
  // guard.js binding runs first, scheduling picks the cheapest eligible model,
  // and the quota guard can still fall back when the selected pool is exhausted.
  try {
    const routerOptions = options && typeof options === 'object' && options.costRouter && typeof options.costRouter === 'object'
      ? options.costRouter
      : {}
    costRouter = await createCostRouter(ctx, { ...routerOptions, runtime: engine })
  } catch {
    costRouter = null
  }

  // The optional Magpie Codex quota guard owns a separate profile storage
  // domain and only acts on relay presets managed by this runtime instance.
  // It is attached after startup publication so binding listeners registered by
  // guard.js always run first, then evaluates live sessions once.
  {
    const guardOptions = options && typeof options === 'object' && options.quotaGuard && typeof options.quotaGuard === 'object'
      ? options.quotaGuard
      : {}
    quotaGuard = await createQuotaGuard(ctx, { ...guardOptions, runtime: engine })
    refreshGuard()
  }

  // Root-scoped token usage ledger and optional persisted per-root token budget.
  // It lives in its own profile storage domain and only watches managed relay
  // trees. Re-applying relay routes never touches it.
  try {
    const ledgerOptions = options && typeof options === 'object' && options.usageLedger && typeof options.usageLedger === 'object'
      ? options.usageLedger
      : {}
    usageLedger = await createUsageLedger(ctx, { ...ledgerOptions, runtime: engine })
  } catch {
    usageLedger = null
  }

  function usageLedgerView(session) {
    try {
      if (usageLedger && typeof usageLedger.view === 'function') return usageLedger.view(session)
    } catch {}
    return null
  }

  function refreshGuard() {
    try { if (quotaGuard) quotaGuard.refresh() } catch {}
  }

  function enqueueWrite(task) {
    const run = writing.then(task, task)
    writing = run.then(() => {}, () => {})
    return run
  }

  async function commit(input, signal) {
    const undo = input.action === 'undo'
    if (input.action === 'save' && typeof input.saveOnly !== 'boolean') {
      throw new Notice('保存操作必须显式提供布尔值 saveOnly（true 仅保存草稿，false 保存并应用）。')
    }
    if (undo && input.saveOnly !== undefined && typeof input.saveOnly !== 'boolean') {
      throw new Notice('撤销操作的 saveOnly 必须为布尔值。')
    }
    const source = store.view()
    if (source.revision !== input.revision) throw new Notice(CONFLICT_MESSAGE)
    let candidate
    if (undo) {
      if (source.count === 0 || source.previous === null) throw new Notice('没有可撤销的更改。')
      candidate = source.previous
    } else {
      candidate = input.config
    }
    let candidateBytes
    try { candidateBytes = Buffer.byteLength(JSON.stringify(candidate), 'utf8') } catch { throw new Notice('配置无法序列化。') }
    if (candidateBytes > MAX_CONFIG_BYTES) throw new Notice('配置超过 512 KB 上限，未保存或应用。')
    const result = store.build(candidate)
    if (!undo) store.protect(source.config, candidate, { pristine: source.pristine === true })
    const warnings = await validate(ctx, candidate, signal)
    if (input.action === 'check') return { warnings }
    if (!store.canSave) throw new Notice(READ_ONLY_MESSAGE)
    signal.throwIfAborted()
    const wantsApply = undo ? input.saveOnly !== true : input.saveOnly === false
    if (wantsApply && warnings.length > 0 && !undo) {
      throw new Notice(warnings.join('。') + '。可先保存草稿，修正后再应用。')
    }
    let saved
    if (undo) saved = await store.undoDraft({ expectedRevision: source.revision })
    else saved = await store.saveDraft({ expectedRevision: source.revision, config: candidate })

    if (input.saveOnly === true || warnings.length > 0 || lifetime.signal.aborted) {
      const prefix = undo ? '已撤销为草稿，尚未应用。' : '已保存为草稿，尚未应用。'
      return { message: prefix + warnings.join('。'), warn: warnings.length > 0 || lifetime.signal.aborted }
    }

    const previousResult = source.applied === null ? null : safeBuild(store, source.applied)
    let published = false
    try { published = await engine.publish(saved.result) } catch { published = false }
    refreshGuard()
    if (!published) {
      return {
        message: (undo ? '已恢复上一版草稿，但新路由未应用；旧应用保持运行。' : '配置草稿已保存。新路由未应用，旧应用保持运行。') + '请查看运行诊断。',
        warn: true,
      }
    }
    resetTelemetry()

    if (lifetime.signal.aborted) return { message: '配置草稿已保存，尚未记录为应用版本。', warn: true }

    try {
      await store.markApplied({ expectedRevision: saved.state.revision })
    } catch {
      // Hot registration succeeded but durable approval failed: put the
      // previously applied configuration (or nothing) back into runtime.
      let restored = false
      try {
        if (previousResult) restored = await engine.publish(previousResult)
        if (!restored) await engine.retract()
      } catch {
        try { await engine.retract() } catch {}
      }
      resetTelemetry()
      refreshGuard()
      return { message: '新配置尚未记录为已应用版本，已恢复原运行配置；请检查 DSH 持久化存储后重试。', warn: true }
    }
    refreshGuard()
    return { message: (undo ? '已撤销并应用' : '已保存并应用') + '。请在新会话中选择接力预设。' }
  }

  async function handleBudgetSave(input) {
    for (const key of Object.keys(input)) {
      if (key !== 'action' && key !== 'settings' && key !== 'revision' && key !== 'session') {
        throw new Notice('参数无效：Token 预算保存只接受 settings、revision 与可选 session。')
      }
    }
    if (typeof input.revision !== 'string' || input.revision.length === 0) {
      throw new Notice('缺少有效的 Token 预算设置版本，请重新载入后再保存。')
    }
    if (input.session !== undefined && typeof input.session !== 'string') {
      throw new Notice('session 参数必须为会话标识字符串。')
    }
    if (!usageLedger || typeof usageLedger.save !== 'function') {
      throw new Notice('Token 预算账本当前不可用，未保存设置。')
    }
    let snapshot
    try {
      snapshot = await usageLedger.save(input.settings, input.revision, input.session)
    } catch (error) {
      if (error instanceof Notice) throw error
      throw new Notice('无法保存 Token 预算设置，请检查 DSH 存储后重试。')
    }
    return { message: 'Token 预算设置已保存。', warn: false, usageLedger: snapshot }
  }

  async function handleGuardSave(input) {
    for (const key of Object.keys(input)) {
      if (key !== 'action' && key !== 'settings' && key !== 'revision') {
        throw new Notice('参数无效：配额守卫保存只接受 settings 与 revision。')
      }
    }
    if (typeof input.revision !== 'string' || input.revision.length === 0) {
      throw new Notice('缺少有效的配额守卫设置版本，请重新载入后再保存。')
    }
    const snapshot = await quotaGuard.save(input.settings, input.revision)
    return { message: '配额守卫设置已保存。', warn: false, quotaGuard: snapshot }
  }

  /**
   * List only subagent (child/nested/cross-session) reference candidates for the
   * relay main conversation's expandable "子对话" submenu. The built-in @ list
   * keeps hiding subagents through the installed resolver wrapper; this action
   * reads the un-wrapped original list and filters by durable subagent origin.
   * Relay workers/critics and non-relay sessions receive [] and keep DSH's
   * native menu; nothing is written, installed, or added to session history.
   */
  async function handleReferenceSubagents(input, signal) {
    for (const key of Object.keys(input)) {
      if (key !== 'action' && key !== 'session' && key !== 'query') {
        throw new Notice('参数无效：子对话引用只接受 session 与 query。')
      }
    }
    if (typeof input.session !== 'string' || input.session.length === 0 || input.session.length > 200) {
      throw new Notice('缺少有效的会话标识。')
    }
    if (input.query !== undefined && (typeof input.query !== 'string' || input.query.length > 200)) {
      throw new Notice('搜索文本无效。')
    }
    let agent
    try { agent = ctx.agents && typeof ctx.agents.get === 'function' ? ctx.agents.get(input.session) : undefined } catch { agent = undefined }
    if (!agent) return { candidates: [] }
    let preset = null
    try { preset = engine.managedPresetFor(agent) } catch { preset = null }
    if (typeof preset !== 'string' || !preset || preset === 'relay-worker' || preset === 'relay-critic') {
      return { candidates: [] }
    }
    let candidates
    try {
      candidates = await listSubagentReferenceCandidates(ctx, agent, input.query ?? '', SUBAGENT_CANDIDATE_LIMIT, signal)
    } catch {
      candidates = []
    }
    return { candidates: Array.isArray(candidates) ? candidates : [] }
  }

  async function handle(input, signal) {
    signal.throwIfAborted()
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Notice('不支持的操作。')
    if (input.action === 'guardSave') return handleGuardSave(input)
    if (input.action === 'budgetSave') return handleBudgetSave(input)
    if (input.action === 'referenceSubagents') return handleReferenceSubagents(input, signal)
    if (input.action === 'login') return auth.begin(input.provider)
    if (input.action === 'authorization') return auth.update(input)
    if (input.action === 'model' || input.action === 'test') {
      const model = input.model
      store.build({ version: 1, models: { target: model }, modes: { check: { name: '检查', primary: 'target', role: 'review' } } })
      if (input.action === 'model') return capabilities(ctx, model, signal)
      if (testing) throw new Notice('另一次测试正在进行。')
      testing = true
      try { return await probe(ctx, model, signal) } finally { testing = false }
    }
    if (input.action === 'read') return readSnapshot(input.session, true)
    if (!['save', 'undo', 'check'].includes(input.action)) throw new Notice('不支持的操作。')
    return enqueueWrite(() => commit(input, signal))
  }

  // DSH /api routes require an authenticated owner. Keep the desktop HTTP
  // carrier and browser RPC envelope so authorization data never enters
  // sessions or model prompts.
  offRoute = ctx.connection.fetch.register({
    path: RPC_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(request) {
      if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return new Response(null, { status: 415 })
      const raw = await request.text()
      if (Buffer.byteLength(raw, 'utf8') > MAX_REQUEST_BYTES) return new Response(null, { status: 413 })
      let message
      try { message = JSON.parse(raw) } catch { return new Response(null, { status: 400 }) }
      if (message?.method !== METHOD || message.type !== 'client-request' || typeof message.rpcId !== 'string') {
        return new Response(null, { status: 400 })
      }
      let result
      try {
        result = { ok: true, value: await handle(message.payload, AbortSignal.any([request.signal, lifetime.signal])) }
      } catch (error) {
        result = {
          ok: false,
          error: {
            code: 'relay',
            message: error instanceof Notice ? error.message : '无法完成操作，请检查接力配置或服务状态后重试。',
            details: {},
          },
        }
      }
      return Response.json({ type: 'server-response', rpcId: message.rpcId, result }, { headers: { 'cache-control': 'no-store' } })
    },
  })
}
