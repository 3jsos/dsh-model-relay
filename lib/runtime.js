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
  const routeAliases = new Map()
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

  const TARGET_SLOTS = Object.freeze([
    { key: 'relay_execute', slot: 'executor', child: 'relay-worker' },
    { key: 'relay_quick', slot: 'helper', child: 'relay-worker' },
    { key: 'relay_review', slot: 'reviewer', child: 'relay-critic' },
  ])

  /** Weak per-Agent memory of the slot chosen by scheduling; never persisted or exposed as slots. */
  const scheduledSlots = new WeakMap()

  function rememberScheduledSlot(agent, preset, slot) {
    try {
      if (!agent || typeof agent !== 'object') return false
      if (typeof preset !== 'string' || !preset || typeof slot !== 'string' || !slot) return false
      scheduledSlots.set(agent, { preset, slot })
      return true
    } catch {
      return false
    }
  }

  function scheduledSlotFor(agent) {
    try {
      if (!agent || typeof agent !== 'object') return null
      const record = scheduledSlots.get(agent)
      if (!record) return null
      if (managedPresetFor(agent) !== record.preset) return null
      return record.slot
    } catch {
      return null
    }
  }

  function forgetScheduledSlot(agent) {
    try {
      if (agent && typeof agent === 'object') scheduledSlots.delete(agent)
    } catch {}
  }

  function copySelection(route) {
    if (!route || typeof route.provider !== 'string' || typeof route.model !== 'string') return null
    const copy = { provider: route.provider, model: route.model }
    if (typeof route.reasoningEffort === 'string' && route.reasoningEffort) copy.reasoningEffort = route.reasoningEffort
    return copy
  }

  function sameRouteSelection(left, right) {
    return Boolean(left && right
      && left.provider === right.provider
      && left.model === right.model
      && (left.reasoningEffort ?? undefined) === (right.reasoningEffort ?? undefined))
  }

  /**
   * Ordered candidate metadata for a compiled slot. Shorthand aliases have no
   * metadata arrays; they synthesize a single non-schedulable candidate from
   * the primary route, while candidates-form aliases carry tier/price/peakAware.
   */
  function candidatesForSlot(route, slotKey) {
    if (!route) return []
    let rawList
    if (slotKey === 'primary') rawList = Array.isArray(route.primaryCandidates) ? route.primaryCandidates : []
    else rawList = route.targetCandidates && typeof route.targetCandidates.get === 'function'
      ? route.targetCandidates.get(slotKey)
      : undefined
    const candidates = []
    if (Array.isArray(rawList)) {
      for (const raw of rawList.slice(0, 3)) {
        const copy = copySelection(raw && raw.route !== undefined ? raw.route : raw)
        if (!copy) continue
        const candidate = { route: copy, tier: raw && Number.isInteger(raw.tier) && raw.tier >= 1 && raw.tier <= 3 ? raw.tier : 3, peakAware: !!raw && raw.peakAware === true }
        if (raw && typeof raw.price === 'number' && Number.isFinite(raw.price) && raw.price >= 0) candidate.price = raw.price
        candidates.push(candidate)
      }
    }
    if (candidates.length === 0) {
      const first = slotKey === 'primary'
        ? route.primary
        : route.targets && typeof route.targets.get === 'function' ? route.targets.get(slotKey) : undefined
      const copy = copySelection(first)
      if (copy) candidates.push({ route: copy, tier: 3, peakAware: false })
    }
    return candidates
  }

  function chainForCandidates(candidates) {
    const chain = []
    const seen = new Set()
    for (const candidate of candidates) {
      const copy = copySelection(candidate && candidate.route ? candidate.route : candidate)
      if (!copy) continue
      const key = JSON.stringify([copy.provider, copy.model, copy.reasoningEffort ?? null])
      if (seen.has(key)) continue
      seen.add(key)
      chain.push(copy)
    }
    return chain
  }

  function slotInfoFor(route, key, slot) {
    const candidates = candidatesForSlot(route, key)
    const chain = chainForCandidates(candidates)
    if (chain.length === 0) return null
    return { slot, candidates, chain }
  }

  function exposeCandidates(candidates) {
    return candidates.map(candidate => ({
      route: { ...candidate.route },
      tier: candidate.tier,
      ...(candidate.price !== undefined ? { price: candidate.price } : {}),
      peakAware: candidate.peakAware === true,
    }))
  }

  function parentAgentOf(agent) {
    try {
      const header = agent && agent.session && agent.session.header
      if (!header || typeof header !== 'object') return null
      const raw = header.parentSession
      const id = typeof raw === 'string' ? raw
        : raw && typeof raw.id === 'string' ? raw.id
          : raw && typeof raw.sessionId === 'string' ? raw.sessionId : null
      if (typeof id !== 'string' || !id) return null
      const agents = typeof ctx.get === 'function' ? ctx.get('agents') : ctx.agents
      if (agents && typeof agents.get === 'function') {
        const found = agents.get(id)
        if (found && found !== agent) return found
      }
      return agentList().find(candidate => candidate && candidate !== agent
        && (candidate.id === id || candidate.session?.id === id)) || null
    } catch {
      return null
    }
  }

  /**
   * Read-only role chain for the optional quota guard. Main relay sessions map
   * to their primary slot; relay-worker/relay-critic children map through their
   * parent session's header and the parent mode's target routes. The returned
   * chain is the ordered candidate list of the alias bound to that role, with
   * the first candidate (main) first. No alias names or mutable internals are exposed.
   */
  function fallbackChainFor(agent, selection) {
    try {
      if (!agent) return null
      const preset = managedPresetFor(agent)
      if (!preset) return null
      const current = copySelection(selection)
      if (preset !== 'relay-worker' && preset !== 'relay-critic') {
        const route = routeFor(agent, preset)
        if (!route || !route.primary) return null
        const info = slotInfoFor(route, 'primary', 'primary')
        if (!info) return null
        return { slot: 'primary', preset, chain: info.chain }
      }
      if (!current) return null
      const parent = parentAgentOf(agent)
      if (!parent) return null
      const parentPreset = managedPresetFor(parent)
      if (!parentPreset) return null
      const parentRoute = routeFor(parent, parentPreset)
      if (!parentRoute || !parentRoute.targets || typeof parentRoute.targets.get !== 'function') return null
      const child = preset === 'relay-worker' ? 'relay-worker' : 'relay-critic'
      if (child === 'relay-worker') {
        const remembered = scheduledSlotFor(agent)
        if (remembered === 'executor' || remembered === 'helper') {
          const def = TARGET_SLOTS.find(item => item.child === child && item.slot === remembered)
          if (def) {
            const info = slotInfoFor(parentRoute, def.key, def.slot)
            if (info) return { slot: def.slot, preset, chain: info.chain }
          }
        }
      }
      const candidates = []
      for (const def of TARGET_SLOTS) {
        if (def.child !== child) continue
        const info = slotInfoFor(parentRoute, def.key, def.slot)
        if (info) candidates.push({ slot: def.slot, preset, chain: info.chain })
      }
      if (candidates.length === 0) return null
      const unambiguous = matches => {
        if (matches.length === 0) return null
        const first = JSON.stringify(matches[0].chain)
        if (!matches.every(match => JSON.stringify(match.chain) === first)) return null
        const picked = matches[0]
        return { slot: picked.slot, preset, chain: picked.chain.map(item => ({ ...item })) }
      }
      const primaryMatches = candidates.filter(candidate => sameRouteSelection(candidate.chain[0], current))
      const pickedPrimary = unambiguous(primaryMatches)
      if (pickedPrimary) return pickedPrimary
      const chainMatches = candidates.filter(candidate => candidate.chain.some(item => sameRouteSelection(item, current)))
      return unambiguous(chainMatches)
    } catch {
      return null
    }
  }

  /** Read-only resolved cost scheduler policy from the currently applied configuration. */
  function costPolicy() {
    try {
      if (!live || live.costScheduler === undefined || live.costScheduler === null) return null
      return JSON.parse(JSON.stringify(live.costScheduler))
    } catch {
      return null
    }
  }

  /**
   * Scheduling role for a managed relay agent: only an execute-role main agent
   * ('executor') and a relay-worker mapped to executor/helper by its parent
   * mode's target routes (or remembered scheduling slot) are eligible.
   */
  function schedulingRoleFor(agent, selection) {
    try {
      if (!agent) return null
      const preset = managedPresetFor(agent)
      if (!preset || preset === 'relay-critic') return null
      if (preset === 'relay-worker') {
        const remembered = scheduledSlotFor(agent)
        if (remembered === 'executor' || remembered === 'helper') return remembered
        const current = copySelection(selection)
        if (!current) return null
        const parent = parentAgentOf(agent)
        if (!parent) return null
        const parentPreset = managedPresetFor(parent)
        if (!parentPreset) return null
        const parentRoute = routeFor(parent, parentPreset)
        if (!parentRoute || !parentRoute.targets || typeof parentRoute.targets.get !== 'function') return null
        const slots = []
        for (const def of TARGET_SLOTS) {
          if (def.child !== 'relay-worker') continue
          const info = slotInfoFor(parentRoute, def.key, def.slot)
          if (info) slots.push({ slot: def.slot, chain: info.chain })
        }
        const primaryMatches = slots.filter(slot => sameRouteSelection(slot.chain[0], current))
        if (primaryMatches.length === 1) return primaryMatches[0].slot
        if (primaryMatches.length > 1) return null
        const chainMatches = slots.filter(slot => slot.chain.some(item => sameRouteSelection(item, current)))
        return chainMatches.length === 1 ? chainMatches[0].slot : null
      }
      const route = routeFor(agent, preset)
      if (!route) return null
      return route.role === 'execute' ? 'executor' : null
    } catch {
      return null
    }
  }

  /**
   * Ordered candidate metadata for the role alias bound to this agent/selection.
   * Returns null for non-managed sessions, critic, lead/review main agents, and
   * workers without an executable executor/helper slot. Candidates always carry
   * normalized tier and peakAware; price exists only when configured.
   */
  function costCandidatesFor(agent, selection) {
    try {
      if (!agent) return null
      const preset = managedPresetFor(agent)
      if (!preset || preset === 'relay-critic') return null
      if (preset === 'relay-worker') {
        const role = schedulingRoleFor(agent, selection)
        if (role !== 'executor' && role !== 'helper') return null
        const def = TARGET_SLOTS.find(item => item.child === 'relay-worker' && item.slot === role)
        if (!def) return null
        const parent = parentAgentOf(agent)
        if (!parent) return null
        const parentPreset = managedPresetFor(parent)
        if (!parentPreset) return null
        const parentRoute = routeFor(parent, parentPreset)
        if (!parentRoute) return null
        const candidates = candidatesForSlot(parentRoute, def.key)
        return candidates.length > 0 ? exposeCandidates(candidates) : null
      }
      const route = routeFor(agent, preset)
      if (!route || route.role !== 'execute') return null
      const candidates = candidatesForSlot(route, 'primary')
      return candidates.length > 0 ? exposeCandidates(candidates) : null
    } catch {
      return null
    }
  }

  /**
   * Model alias name bound to the role currently governing this agent. Used
   * only for privacy-safe in-memory telemetry; never exposed in diagnostics or
   * persisted. Returns null for non-managed agents and unavailable alias maps.
   */
  function costAliasFor(agent, selection) {
    try {
      if (!agent) return null
      const preset = managedPresetFor(agent)
      if (!preset || preset === 'relay-critic') return null
      if (preset === 'relay-worker') {
        const role = schedulingRoleFor(agent, selection)
        if (role !== 'executor' && role !== 'helper') return null
        const def = TARGET_SLOTS.find(item => item.child === 'relay-worker' && item.slot === role)
        if (!def) return null
        const parent = parentAgentOf(agent)
        if (!parent) return null
        const parentPreset = managedPresetFor(parent)
        if (!parentPreset) return null
        const info = routeAliases.get(parentPreset)
        const alias = info && info.targets && info.targets[def.key]
        return typeof alias === 'string' && alias ? alias : null
      }
      const route = routeFor(agent, preset)
      if (!route || route.role !== 'execute') return null
      const info = routeAliases.get(preset)
      return info && typeof info.primary === 'string' && info.primary ? info.primary : null
    } catch {
      return null
    }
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
    routeAliases.clear()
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
    routeAliases.clear()
    const aliases = result && result.aliases && typeof result.aliases === 'object' ? result.aliases : {}
    for (const [presetId, info] of Object.entries(aliases)) {
      if (!info || typeof info !== 'object') continue
      const targets = {}
      if (info.targets && typeof info.targets === 'object') {
        for (const [key, alias] of Object.entries(info.targets)) {
          if (typeof alias === 'string' && alias) targets[key] = alias
        }
      }
      routeAliases.set(presetId, {
        primary: typeof info.primary === 'string' && info.primary ? info.primary : null,
        targets,
      })
    }
    live = result
  }

  /**
   * Old local relay entries are reported as legacy coexistence hints, not as
   * foreign claims over the new plugin's registrations. Actual relay-* preset
   * and relay_status collisions remain foreign through the existing checks.
   */
  function external() {
    return false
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

  function legacyInfo(list) {
    const presets = new Set()
    try {
      if (Array.isArray(list)) {
        for (const preset of list) {
          const id = preset && typeof preset.id === 'string' ? preset.id : undefined
          if (id && !registrations.has(id) && /^collab-/.test(id)) presets.add(id)
        }
      }
    } catch {}
    let editorLegacy = false
    try {
      const editor = typeof ctx.get === 'function' ? ctx.get('configEditor') : undefined
      if (editor && typeof editor.entries === 'function') {
        const entries = editor.entries()
        if (entries && typeof entries[Symbol.iterator] === 'function') {
          for (const entry of entries) {
            if (!entry || typeof entry !== 'object') continue
            const names = []
            if (entry.options && typeof entry.options.name === 'string') names.push(entry.options.name)
            if (typeof entry.name === 'string') names.push(entry.name)
            if (typeof entry.id === 'string') names.push(entry.id)
            if (names.some(name => name.includes('dsh-ai-collab') || name.includes('@local/dsh-model-relay'))) {
              editorLegacy = true
              break
            }
          }
        }
      }
    } catch {}
    return { detected: editorLegacy || presets.size > 0, presets: [...presets].sort() }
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
      legacy: legacyInfo(list),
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
    fallbackChainFor,
    costPolicy,
    schedulingRoleFor,
    costCandidatesFor,
    costAliasFor,
    rememberScheduledSlot,
    scheduledSlotFor,
    forgetScheduledSlot,
    async dispose() {
      try { await release() } finally {
        if (guard) { guard.dispose(); guard = null }
        routes.clear()
        routeAliases.clear()
        live = null
        registrations.clear()
      }
    },
  }
}
