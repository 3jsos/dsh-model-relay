/**
 * Runtime publication for dsh-model-relay on DSH 0.3.0-rc.3.
 *
 * Owns only the relay preset IDs compiled from the current relay config. Other
 * presets, including foreign relay-* registrations and a foreign relay_status
 * command, are detected and never replaced. Existing Agents retain their
 * captured route definition when routes are republished; permissions and
 * provider capabilities come from the host services and are not changed here.
 */
import { attach, normalizeRoutes } from './guard.js'

export function runtime(ctx) {
  const registry = ctx.agentPresets ?? (typeof ctx.get === 'function' ? ctx.get('agentPresets') : undefined)
  const registrations = new Map()
  const routes = new Map()
  const retained = new WeakMap()
  let guard = null
  let live = null
  let issue = ''
  let commandConflict = false

  const current = agent => registry.composedPreset(agent.ctx) || registry.presetForSession(agent.session)

  /**
   * True only for presets currently registered by this runtime instance. Used
   * by the optional quota guard so it can never touch foreign presets,
   * standard presets, or sessions while no managed relay preset is live.
   */
  function managedPresetFor(agent) {
    if (!agent) return null
    let id
    try { id = current(agent) } catch { return null }
    if (typeof id !== 'string' || !id) return null
    return registrations.has(id) && routes.has(id) ? id : null
  }

  function routeFor(agent, id) {
    const keep = retained.get(agent)
    if (keep && keep.id === id) return keep
    const route = routes.get(id)
    if (route) retained.set(agent, route)
    else retained.delete(agent)
    return route
  }

  function agentList() {
    try {
      const agents = typeof ctx.get === 'function' ? ctx.get('agents') : ctx.agents
      const list = agents && typeof agents.list === 'function' ? agents.list() : []
      return Array.isArray(list) ? list : []
    } catch {
      return []
    }
  }

  async function release() {
    for (const [id, off] of [...registrations].reverse()) {
      registrations.delete(id)
      try { await off() } catch {}
    }
    live = null
  }

  async function load(result) {
    // Pin existing sessions before changing any declaration. Registry revisions
    // and original model/selection events stay intact for those sessions.
    if (guard) for (const agent of agentList()) routeFor(agent, current(agent))
    await release()
    routes.clear()
    for (const [id, rule] of normalizeRoutes(result?.routes)) routes.set(id, rule)
    if (!guard) guard = attach(ctx, routes, routeFor)
    const defs = Array.isArray(result?.defs) ? result.defs : []
    // Child presets last in the compiler output are registered first so
    // delegation targets exist before the modes that reference them.
    for (const def of [...defs.slice(-2), ...defs.slice(0, -2)]) {
      if (!def || typeof def.id !== 'string') continue
      const off = await registry.register(def)
      registrations.set(def.id, typeof off === 'function' ? off : async () => {})
    }
    live = result
  }

  function external() {
    try {
      const editor = typeof ctx.get === 'function' ? ctx.get('configEditor') : undefined
      if (!editor || typeof editor.entries !== 'function') return false
      const entries = editor.entries()
      if (!entries || typeof entries[Symbol.iterator] !== 'function') return false
      for (const entry of entries) {
        if (entry && entry.options && entry.options.name === '@local/dsh-model-relay') return true
      }
      return false
    } catch {
      return false
    }
  }

  function commandOwnerConflict() {
    try {
      const commands = typeof ctx.get === 'function' ? ctx.get('commands') : ctx.commands
      if (!commands || typeof commands.find !== 'function') return false
      const ours = guard && guard.commandHandler
      for (const agent of agentList()) {
        let found
        try { found = commands.find(agent, 'relay_status') } catch { continue }
        if (found && found.handler !== ours) return true
      }
      return false
    } catch {
      return false
    }
  }

  function foreignIssue(commandOnly) {
    return commandOnly
      ? '检测到外部 relay_status 命令注册，未替换；仅保存草稿，需由原插件重新加载并核对 /relay_status。'
      : '检测到外部接力注册。仅保存配置，需通过原插件重新加载并核对 /relay_status。'
  }

  async function status(result, draftResult = result) {
    const list = await registry.list()
    const foreignPresets = list.some(p => p.id.startsWith('relay-') && !registrations.has(p.id))
    const foreignCommand = commandOwnerConflict() || commandConflict
    const foreign = external() || foreignPresets || foreignCommand
    const defs = Array.isArray(result?.defs) ? result.defs : []
    const presets = defs.map(({ id }) => {
      const found = list.find(p => p.id === id)
      return { id, state: !found ? '未加载' : found.broken ? '加载失败' : registrations.has(id) ? '中心托管' : '外部注册' }
    })
    const allManaged = presets.every(p => p.state === '中心托管')
    const appliedActive = Boolean(result && live && live.hash === result.hash && allManaged)
    const draftActive = Boolean(draftResult && live && live.hash === draftResult.hash && allManaged)
    return {
      presets,
      active: appliedActive,
      appliedActive,
      draftActive,
      foreign,
      issue: foreign ? foreignIssue(!foreignPresets && !external() && foreignCommand) : issue,
    }
  }

  async function publish(result, startup = false) {
    if (!result || !result.routes || !Array.isArray(result.defs)) return false
    const before = live
    issue = ''
    commandConflict = false
    // Do not call registry.list() during Host activation: it may await the loader.
    if (external() || (!startup && (await status(result)).foreign)) return false
    try {
      if (!live || live.hash !== result.hash) await load(result)
      if (!startup) {
        const after = await status(result)
        if (!after.active || after.foreign) throw new Error('unavailable')
      }
      commandConflict = false
      return true
    } catch (error) {
      if (error && error.code === 'relay-command-conflict') commandConflict = true
      try { await release() } catch {}
      routes.clear()
      let restored = false
      if (before) {
        try { await load(before); restored = true } catch { try { await release() } catch {} }
      }
      if (!restored) {
        if (guard) { guard.dispose(); guard = null }
        routes.clear()
        live = null
      }
      issue = commandConflict
        ? '检测到外部 relay_status 命令注册，未替换；新路由未加载，已恢复原运行配置。'
        : '新路由未加载。请检查预设或命令冲突，以及接力预设所需的工具插件。'
      return false
    }
  }

  /** Remove all relay-owned registrations and guards (used when a post-publish persistence step fails). */
  async function retract() {
    try { await release() } catch {}
    routes.clear()
    live = null
    commandConflict = false
    if (guard) { guard.dispose(); guard = null }
  }

  function diagnostic(id) {
    const agent = typeof id === 'string' && ctx.agents.get(id)
    if (!agent) return null
    let preset, actual, header
    try { preset = current(agent) } catch { return null }
    try { actual = agent.model?.current() } catch { /* An unconfigured session may lack a current selection. */ }
    try { header = agent.session.requestHeader()?.config } catch { /* A request may not exist yet. */ }
    const selection = r => r ? { provider: r.provider, model: r.model, reasoningEffort: r.reasoningEffort } : null
    const route = routeFor(agent, preset)
    return {
      preset,
      actual: selection(actual),
      header: selection(header),
      expected: selection(route?.primary),
      retained: Boolean(route && route !== routes.get(preset)),
      status: guard ? guard.statusText(agent) : null,
    }
  }

  return {
    publish,
    status,
    diagnostic,
    retract,
    managedPresetFor,
    async dispose() {
      try { await release() } finally {
        if (guard) { guard.dispose(); guard = null }
        routes.clear()
        live = null
        registrations.clear()
      }
    },
  }
}
