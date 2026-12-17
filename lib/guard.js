/**
 * dsh-model-relay host guard for DeepSeek Harness 0.3.0-rc.3.
 *
 * - Binds the configured primary before the first model request of an explicitly
 *   configured relay preset. A first request that cannot get its intended primary
 *   is stopped in agent/pre-step with a clear error instead of falling through
 *   to an unrelated default model.
 * - Enforces the fixed read-only role policy through ctx.tools.guard():
 *   lead/review may use only read, read_image, glob, grep and skill; lead may
 *   additionally use the three collaboration controls and the configured relay_*
 *   delegation tools. review delegates nothing.
 * - Registers the local /relay_status command (Chinese diagnostics, no model
 *   request, no route mutation, no secrets/session ids/user input).
 */

export const name = 'model-relay'
export const inject = ['tools', 'commands']

export const READ_ONLY_TOOLS = Object.freeze(['read', 'read_image', 'glob', 'grep', 'skill', 'dsh_relay_config'])
export const LEAD_CONTROL_TOOLS = Object.freeze(['wait_agent', 'send_message', 'list_agents'])
export const DELEGATION_TARGETS = Object.freeze(['relay_execute', 'relay_quick', 'relay_review'])

const ROLES = new Set(['lead', 'execute', 'review'])
const READ_ONLY = new Set(READ_ONLY_TOOLS)
const LEAD_CONTROLS = new Set(LEAD_CONTROL_TOOLS)
const TARGET_NAMES = new Set(DELEGATION_TARGETS)
const STARTED_EVENT_TYPES = new Set(['request/header', 'assistant/message', 'assistant/attempt'])

function normalizeSelection(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  if (typeof raw.provider !== 'string' || typeof raw.model !== 'string') return undefined
  const provider = raw.provider.trim()
  const model = raw.model.trim()
  if (!provider || !model) return undefined
  const selection = { provider, model }
  if (raw.reasoningEffort !== undefined) {
    if (typeof raw.reasoningEffort !== 'string' || !raw.reasoningEffort.trim()) return undefined
    selection.reasoningEffort = raw.reasoningEffort.trim()
  }
  return selection
}

function sanitizeSelection(selection) {
  if (!selection || typeof selection !== 'object') return undefined
  if (typeof selection.provider !== 'string' || typeof selection.model !== 'string') return undefined
  const result = { provider: selection.provider, model: selection.model }
  if (typeof selection.reasoningEffort === 'string' && selection.reasoningEffort) {
    result.reasoningEffort = selection.reasoningEffort
  }
  return result
}

/**
 * Normalize loader config into exact routes. Targets accept only the three
 * fixed delegation tool names; arbitrary keys are discarded and never allowed.
 */
function normalizeCandidateList(raw) {
  const list = []
  if (!Array.isArray(raw)) return list
  for (const item of raw.slice(0, 3)) {
    const selection = normalizeSelection(item)
    if (selection === undefined) continue
    const candidate = { route: selection, tier: 3, peakAware: false }
    if (typeof item.tier === 'number' && Number.isInteger(item.tier) && item.tier >= 1 && item.tier <= 3) candidate.tier = item.tier
    if (typeof item.price === 'number' && Number.isFinite(item.price) && item.price >= 0) candidate.price = item.price
    if (item.peakAware === true) candidate.peakAware = true
    list.push(candidate)
  }
  return list
}

export function normalizeRoutes(raw) {
  const routes = new Map()
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return routes
  for (const [presetId, rawRoute] of Object.entries(raw)) {
    if (!presetId || rawRoute === null || typeof rawRoute !== 'object' || Array.isArray(rawRoute)) continue
    if (!ROLES.has(rawRoute.role)) continue
    let primary = normalizeSelection(rawRoute.primary)
    const primaryCandidates = normalizeCandidateList(rawRoute.primaryCandidates)
    if (primaryCandidates.length > 0) primary = { ...primaryCandidates[0].route }
    const route = {
      id: presetId,
      role: rawRoute.role,
      primary,
      targets: new Map(),
      primaryCandidates: primary === undefined ? [] : primaryCandidates,
      targetCandidates: new Map(),
    }
    if (rawRoute.targets !== null && typeof rawRoute.targets === 'object' && !Array.isArray(rawRoute.targets)) {
      for (const toolName of DELEGATION_TARGETS) {
        if (!Object.prototype.hasOwnProperty.call(rawRoute.targets, toolName)) continue
        const target = normalizeSelection(rawRoute.targets[toolName])
        if (target !== undefined) route.targets.set(toolName, target)
      }
    }
    if (rawRoute.targetCandidates !== null && typeof rawRoute.targetCandidates === 'object' && !Array.isArray(rawRoute.targetCandidates)) {
      for (const toolName of DELEGATION_TARGETS) {
        if (!route.targets.has(toolName)) continue
        if (!Object.prototype.hasOwnProperty.call(rawRoute.targetCandidates, toolName)) continue
        const candidates = normalizeCandidateList(rawRoute.targetCandidates[toolName])
        if (candidates.length > 0) route.targetCandidates.set(toolName, candidates)
      }
    }
    routes.set(presetId, route)
  }
  return routes
}

function sameRoute(left, right) {
  return Boolean(left && right && left.provider === right.provider && left.model === right.model)
}

function sameSelection(left, right) {
  return sameRoute(left, right) && (left.reasoningEffort ?? undefined) === (right.reasoningEffort ?? undefined)
}

function matchesPrimary(selection, primary) {
  if (!sameRoute(selection, primary)) return false
  return primary.reasoningEffort === undefined || selection.reasoningEffort === primary.reasoningEffort
}

function formatSelection(selection) {
  if (!selection) return '未选择'
  return `${selection.provider} / ${selection.model}${selection.reasoningEffort === undefined ? '（effort 未指定，使用适配器默认）' : ` @ ${selection.reasoningEffort}`}`
}

export function attach(ctx, routes, routeFor) {

  /** Process-local diagnostics only; never persisted, logged, or printed with ids. */
  const bindingStates = new Map()
  const lastPresetByAgent = new Map()
  const disposers = []
  let active = true

  const getService = (serviceName) => {
    try {
      return typeof ctx.get === 'function' ? ctx.get(serviceName) : undefined
    } catch {
      return undefined
    }
  }

  function snapshotEvents(agent) {
    try {
      const events = agent && agent.session && typeof agent.session.snapshotEvents === 'function'
        ? agent.session.snapshotEvents()
        : undefined
      return Array.isArray(events) ? events : null
    } catch {
      return null
    }
  }

  function hasStartedModelRequest(agent) {
    const events = snapshotEvents(agent)
    if (events === null) return true // unreadable history: never risk overriding a used session
    return events.some(event => event && STARTED_EVENT_TYPES.has(event.type))
  }

  function selectionInfo(agent) {
    const events = snapshotEvents(agent)
    if (events === null) return { known: false, latest: null, count: 0 }
    let count = 0
    let latest = null
    for (const event of events) {
      if (!event || event.type !== 'model/selection') continue
      count += 1
      const selection = sanitizeSelection(event.data)
      if (selection) latest = selection
    }
    return { known: true, latest, count }
  }

  /**
   * True when the latest model/selection was recorded before a real switch to
   * the current preset. Such a selection belongs to the old preset (for
   * example a blank chat auto-bound by the old quota-collab plugin) and must
   * not suppress binding the newly selected relay preset.
   */
  function selectionIsStaleForPreset(agent, preset) {
    const events = snapshotEvents(agent)
    if (events === null || !preset) return false
    let selectionIndex = -1
    let presetIndex = -1
    let latestPreset = undefined
    for (let i = 0; i < events.length; i += 1) {
      const event = events[i]
      if (!event) continue
      if (event.type === 'model/selection') selectionIndex = i
      if (event.type === 'agent-preset/selected') {
        presetIndex = i
        latestPreset = event.data && event.data.agentPreset
      }
    }
    if (selectionIndex === -1 || presetIndex === -1 || selectionIndex > presetIndex) return false
    if (latestPreset !== preset) return true
    let previousPreset
    for (let i = 0; i < presetIndex; i += 1) {
      const event = events[i]
      if (event && event.type === 'agent-preset/selected' && event.data && typeof event.data.agentPreset === 'string') {
        previousPreset = event.data.agentPreset
      }
    }
    if (previousPreset === undefined) {
      const headerPreset = agent.session && agent.session.header && agent.session.header.agentPreset
      if (typeof headerPreset === 'string' && headerPreset) previousPreset = headerPreset
    }
    return previousPreset !== undefined && previousPreset !== latestPreset
  }

  function presetOf(agent) {
    if (!agent) return undefined
    try {
      const registry = getService('agentPresets')
      if (registry && typeof registry.presetForSession === 'function') {
        const id = registry.composedPreset?.(agent.ctx) || registry.presetForSession(agent.session)
        if (typeof id === 'string' && id) return id
      }
      if (registry && typeof registry.inspectCompositions === 'function') {
        const compositions = registry.inspectCompositions(agent.ctx)
        if (Array.isArray(compositions) && compositions.length > 0 && typeof compositions[0].id === 'string' && compositions[0].id) {
          return compositions[0].id
        }
      }
    } catch {
      // Fall through to the session header.
    }
    const headerPreset = agent.session && agent.session.header && agent.session.header.agentPreset
    return typeof headerPreset === 'string' && headerPreset ? headerPreset : undefined
  }

  function notePreset(agent, explicitPreset) {
    const id = agent && agent.id
    const headerPreset = agent && agent.session && agent.session.header && agent.session.header.agentPreset
    const previous = id !== undefined && id !== null && lastPresetByAgent.has(id)
      ? lastPresetByAgent.get(id)
      : (typeof headerPreset === 'string' && headerPreset ? headerPreset : undefined)
    const current = explicitPreset ?? presetOf(agent)
    const switched = typeof previous === 'string' && previous && typeof current === 'string' && current !== '' && previous !== current
    if (id !== undefined && id !== null && typeof current === 'string' && current) lastPresetByAgent.set(id, current)
    return { switched, previous, current }
  }

  function registeredProviders() {
    const llm = getService('llm')
    if (!llm || typeof llm.listProviders !== 'function') return { available: false, ids: [] }
    try {
      const providers = llm.listProviders()
      if (!Array.isArray(providers)) return { available: true, ids: [] }
      const ids = []
      for (const provider of providers) {
        const id = provider && typeof provider === 'object' ? provider.id : undefined
        if (typeof id === 'string' && id && !ids.includes(id)) ids.push(id)
      }
      return { available: true, ids }
    } catch {
      return { available: false, ids: [] }
    }
  }

  function isProviderRegistered(provider) {
    return registeredProviders().ids.includes(provider)
  }

  function recordBinding(agent, preset, result, extra = {}) {
    const id = agent && agent.id
    if (!active || id === undefined || id === null) return
    const previous = bindingStates.get(id)
    bindingStates.set(id, {
      preset,
      result,
      boundSelection: result === 'bound' ? extra.boundSelection : undefined,
      lastOwnSelection: extra.lastOwnSelection ?? previous?.lastOwnSelection,
      selectionCount: extra.selectionCount,
      strict: extra.strict === true,
    })
  }

  function maybeBind(agent, options = {}) {
    try {
      if (!agent || !agent.model || typeof agent.model.select !== 'function') return
      const preset = presetOf(agent)
      const route = preset === undefined ? undefined : routeFor(agent, preset)
      if (!route || !route.primary) return
      const overrideSelection = options.overrideSelection === true
      const strict = options.strict === true || overrideSelection
      const previous = bindingStates.get(agent.id)
      if (hasStartedModelRequest(agent)) {
        // Keep an earlier successful bound diagnostic so /relay_status can
        // explain a later manual or quota-driven difference; never bind here.
        if (!(previous && previous.preset === preset && previous.result === 'bound')) {
          recordBinding(agent, preset, 'started', { selectionCount: selectionInfo(agent).count })
        }
        return
      }
      const info = selectionInfo(agent)
      if (!info.known) {
        recordBinding(agent, preset, 'started', { selectionCount: info.count })
        return
      }
      const stale = info.latest !== null && selectionIsStaleForPreset(agent, preset)
      const recorded = stale ? null : info.latest
      if (!overrideSelection) {
        if (previous && previous.preset === preset && previous.result === 'bound' && previous.boundSelection
          && recorded !== null && sameSelection(previous.boundSelection, recorded)) return
        if (recorded !== null) {
          const stillOurLast = Boolean(previous && previous.lastOwnSelection && sameSelection(previous.lastOwnSelection, recorded))
          if (!stillOurLast) {
            // Manual choice or existing quota-guard selection: never overwrite it.
            recordBinding(agent, preset, 'kept-selection', { selectionCount: info.count })
            return
          }
          // Our own selection from an earlier preset may be replaced for a newly selected one.
        }
      }
      if (!isProviderRegistered(route.primary.provider)) {
        recordBinding(agent, preset, 'missing-provider', { selectionCount: info.count, strict })
        return
      }
      const selection = sanitizeSelection(route.primary)
      if (!selection) {
        recordBinding(agent, preset, 'error', { selectionCount: info.count, strict })
        return
      }
      agent.model.select(selection)
      recordBinding(agent, preset, 'bound', {
        boundSelection: selection,
        lastOwnSelection: selection,
        selectionCount: info.count + 1,
        strict: false,
      })
    } catch {
      recordBinding(agent, presetOf(agent), 'error', { selectionCount: selectionInfo(agent).count, strict: options.overrideSelection === true })
    }
  }

  function bindingBlockError(agent, preset, route, captured, info, state) {
    const primary = route.primary
    const rawRecorded = info.latest
    const stale = rawRecorded !== null && selectionIsStaleForPreset(agent, preset)
    const expected = formatSelection(primary)
    if (!isProviderRegistered(primary.provider)) {
      return `model-relay 首次请求已阻止：预设 ${preset} 的主提供商 "${primary.provider}" 未注册，无法使用主模型 ${expected}。本轮没有发送模型请求。请配置或启用该提供商，或在会话中手动选择模型后重试。`
    }
    if (state && state.result === 'error') {
      return `model-relay 首次请求已阻止：预设 ${preset} 绑定主模型 ${expected} 失败。本轮没有发送模型请求。请检查主模型配置后重试，或手动选择模型。`
    }
    if (stale) {
      return `model-relay 首次请求已阻止：预设 ${preset} 的旧模型选择不属于当前模式。本轮没有发送模型请求。主模型 ${expected} 已可绑定，请重试。`
    }
    return `model-relay 首次请求已阻止：预设 ${preset} 尚未绑定主模型 ${expected}，当前步骤选中了 ${formatSelection(captured)}。本轮没有向非预期模型发送请求。请重试，或手动选择模型。`
  }

  /**
   * Request gate. Called from the agent/pre-step waterfall before a step starts,
   * after the step's model was captured. It allows:
   *  - non-relay presets and configured routes without a primary;
   *  - sessions that already sent a request;
   *  - an explicit manual selection or a quota-guard selection;
   *  - our own successfully bound primary.
   * Otherwise it throws a clear error: DSH records a failed turn/end and sends
   * no request, instead of silently using the unrelated default model.
   */
  function preStepGate(payload) {
    const agent = payload && payload.agent
    if (!agent) return
    const preset = presetOf(agent)
    const route = preset === undefined ? undefined : routeFor(agent, preset)
    if (!route || !route.primary) return
    if (hasStartedModelRequest(agent)) return
    const info = selectionInfo(agent)
    if (!info.known) return
    const captured = sanitizeSelection(payload.modelSelection)
    const stale = info.latest !== null && selectionIsStaleForPreset(agent, preset)
    const recorded = stale ? null : info.latest
    const state = bindingStates.get(agent.id)
    const currentState = state && state.preset === preset ? state : undefined

    if (recorded !== null) {
      const ownBound = Boolean(currentState && currentState.result === 'bound' && currentState.boundSelection
        && sameSelection(currentState.boundSelection, recorded))
      if (ownBound) {
        if (isProviderRegistered(route.primary.provider) && matchesPrimary(captured, route.primary)) return
        throw new Error(bindingBlockError(agent, preset, route, captured, info, currentState))
      }
      const recordedIsOurLast = Boolean(state && state.lastOwnSelection && sameSelection(state.lastOwnSelection, recorded))
      if (recordedIsOurLast) {
        throw new Error(bindingBlockError(agent, preset, route, captured, info, currentState))
      }
      if (currentState && (currentState.result === 'missing-provider' || currentState.result === 'error')
        && currentState.strict && info.count <= (currentState.selectionCount ?? info.count)) {
        throw new Error(bindingBlockError(agent, preset, route, captured, info, currentState))
      }
      // An explicit user choice or a quota-guard selection is allowed.
      return
    }

    // No valid selection for this preset yet. Try to bind now so a retry can
    // succeed; if the captured selection is not already the intended primary,
    // stop this step.
    maybeBind(agent, { overrideSelection: stale, strict: stale })
    const nextStateRaw = bindingStates.get(agent.id)
    const nextState = nextStateRaw && nextStateRaw.preset === preset ? nextStateRaw : undefined
    if (isProviderRegistered(route.primary.provider) && nextState && nextState.result === 'bound'
      && matchesPrimary(captured, route.primary)) return
    throw new Error(bindingBlockError(agent, preset, route, captured, info, nextState))
  }

  function deny(role, toolName) {
    const target = toolName || '（未知工具）'
    if (role === 'review') {
      return `model-relay review 角色只读，禁止使用 "${target}"。仅允许 read、read_image、glob、grep、skill、dsh_relay_config；不得写文件、运行命令/代码或派工。`
    }
    return `model-relay lead 角色只读，禁止使用 "${target}"。仅允许 read、read_image、glob、grep、skill、dsh_relay_config、wait_agent、send_message、list_agents 及已配置的 relay_execute/relay_quick/relay_review。`
  }

  function guardTool(execution) {
    const agent = execution && execution.agent
    if (!agent) return undefined // unscoped calls have no relay role
    const preset = presetOf(agent)
    const route = preset === undefined ? undefined : routeFor(agent, preset)
    if (!route) return undefined // non-relay and unconfigured presets are untouched
    if (route.role !== 'lead' && route.role !== 'review') return undefined
    const toolName = typeof execution.name === 'string' ? execution.name : ''
    if (READ_ONLY.has(toolName)) return undefined
    if (route.role === 'lead') {
      if (LEAD_CONTROLS.has(toolName)) return undefined
      if (TARGET_NAMES.has(toolName) && route.targets.has(toolName)) return undefined
    }
    return { reason: deny(route.role, toolName) }
  }

  function statusText(agent) {
    const lines = ['model-relay /relay_status（本地诊断，不发送模型请求）']
    if (!agent || typeof agent !== 'object') {
      lines.push('当前预设: 不可用（没有活动会话）')
      lines.push('未修改任何路由。')
      return lines.join('\n')
    }
    const preset = presetOf(agent)
    const route = preset === undefined ? undefined : routeFor(agent, preset)
    const providerInfo = registeredProviders()
    let actual
    try {
      actual = sanitizeSelection(agent.model && typeof agent.model.current === 'function' ? agent.model.current() : undefined)
    } catch {
      actual = undefined
    }
    lines.push(`当前预设: ${preset || '未记录'}`)
    if (!route) {
      lines.push('配置路由: 无（非 model-relay 预设；不绑定、不守卫、不改路由）')
    } else {
      lines.push(`配置路由: ${route.id}`)
      const roleNote = route.role === 'lead' ? '只读；仅可用已配置派工' : route.role === 'review' ? '只读；禁止所有派工' : '执行；不受只读守卫限制'
      lines.push(`角色: ${route.role}（${roleNote}）`)
      lines.push(`配置主模型: ${route.primary ? formatSelection(route.primary) : '未配置（不自动绑定）'}`)
      if (route.primary) {
        lines.push(`主提供商状态: ${route.primary.provider} ${providerInfo.ids.includes(route.primary.provider) ? '[已注册]' : '[未注册]'}`)
      }
      if (Array.isArray(route.primaryCandidates) && route.primaryCandidates.length > 1) {
        lines.push('主模型候选顺序: ' + route.primaryCandidates.map(candidate => formatSelection(candidate.route)).join(' → '))
      }
      if (route.targets.size === 0) {
        lines.push('子路由: 无')
      } else {
        lines.push('子路由:')
        for (const [toolName, target] of route.targets) {
          const registered = providerInfo.ids.includes(target.provider) ? '[提供商已注册]' : '[提供商未注册]'
          lines.push(`  ${toolName} -> ${formatSelection(target)} ${registered}`)
          const candidates = route.targetCandidates && typeof route.targetCandidates.get === 'function' ? route.targetCandidates.get(toolName) : undefined
          if (Array.isArray(candidates) && candidates.length > 1) {
            lines.push('    候选顺序: ' + candidates.map(candidate => formatSelection(candidate.route)).join(' → '))
          }
        }
      }
      if (route.role === 'lead') lines.push('角色策略: 只读；仅允许已配置的 relay_execute/relay_quick/relay_review、wait_agent、send_message、list_agents 及只读 dsh_relay_config。')
      else if (route.role === 'review') lines.push('角色策略: 只读；禁止所有派工与协作控制。')
      else lines.push('角色策略: 执行；不受只读守卫限制。')
    }
    lines.push(`实际模型: ${formatSelection(actual)}`)
    if (providerInfo.available) {
      lines.push(`已注册提供商: ${providerInfo.ids.length ? providerInfo.ids.slice().sort().join(', ') + ' [已注册]' : '无'}`)
    } else {
      lines.push('已注册提供商: 不可用（llm 服务或注册表未挂载）')
    }

    if (!route) {
      lines.push('绑定状态: 非接力预设，不适用')
      return lines.join('\n')
    }
    if (!route.primary) {
      lines.push('绑定状态: 未配置 primary，不自动绑定')
      return lines.join('\n')
    }
    const state = bindingStates.get(agent.id)
    const currentState = state && state.preset === route.id ? state : undefined
    if (currentState) {
      if (currentState.result === 'bound') {
        const matches = actual && sameRoute(actual, route.primary)
          && (route.primary.reasoningEffort === undefined || actual.reasoningEffort === route.primary.reasoningEffort)
        lines.push(`绑定状态: ${matches ? '首次请求前已绑定 primary，与配置一致' : '首次请求前已绑定 primary；实际路由后来不同，保留现有选择'}`)
      } else if (currentState.result === 'kept-selection') {
        lines.push('绑定状态: 已有模型选择，未覆盖')
      } else if (currentState.result === 'started') {
        lines.push('绑定状态: 会话已发过请求，保留现有选择')
      } else if (currentState.result === 'missing-provider') {
        lines.push('绑定状态: 主提供商未注册，未选择主模型')
      } else {
        lines.push('绑定状态: 绑定未生效，现有选择未变')
      }
    } else if (hasStartedModelRequest(agent)) {
      lines.push('绑定状态: 会话已发过请求，保留现有选择')
    } else {
      const stale = selectionInfo(agent).latest !== null && selectionIsStaleForPreset(agent, route.id)
      const recorded = selectionInfo(agent).latest
      if (!providerInfo.ids.includes(route.primary.provider)) lines.push('绑定状态: 主提供商未注册，首次请求前不会选择主模型')
      else if (recorded && !stale) lines.push('绑定状态: 已有模型选择，不会覆盖')
      else lines.push('绑定状态: 首次请求前将绑定主模型')
    }

    if (!providerInfo.ids.includes(route.primary.provider)) {
      lines.push(`提示: 配置的主提供商 "${route.primary.provider}" 未注册；首次请求会被阻止，不会改用其他默认模型。`)
      return lines.join('\n')
    }
    if (!actual) {
      lines.push('提示: 当前尚未选出实际模型。')
    } else if (!sameRoute(actual, route.primary)) {
      lines.push('提示: 实际路由与配置主模型不同（仅诊断，不修改）。')
    } else if (route.primary.reasoningEffort !== undefined && actual.reasoningEffort !== route.primary.reasoningEffort) {
      lines.push('提示: provider/model 一致，但实际 effort 与配置不同。')
    } else if (route.primary.reasoningEffort === undefined && actual.reasoningEffort !== undefined) {
      lines.push('提示: provider/model 与配置一致；配置未指定 effort，实际 effort 见上。')
    } else {
      lines.push('提示: 实际与配置一致。')
    }
    return lines.join('\n')
  }

  function runStatusCommand(invocation) {
    try {
      return { kind: 'success', text: statusText(invocation && invocation.agent) }
    } catch {
      return { kind: 'error', text: 'model-relay /relay_status：诊断读取失败，未修改路由。' }
    }
  }

  function dispose() {
    if (!active) return
    active = false
    for (const off of disposers.splice(0).reverse()) {
      try {
        if (typeof off === 'function') off()
      } catch {
        // Continue releasing the remaining resources.
      }
    }
    bindingStates.clear()
    lastPresetByAgent.clear()
  }

  const commandHandler = runStatusCommand

  /** Any existing relay_status definition visible on a live agent belongs to another plugin. */
  function hasForeignRelayCommand() {
    const commands = getService('commands')
    const agents = getService('agents')
    if (!commands || typeof commands.find !== 'function' || !agents || typeof agents.list !== 'function') return false
    let live
    try { live = agents.list() } catch { return false }
    if (!Array.isArray(live)) return false
    for (const agent of live) {
      try {
        const found = commands.find(agent, 'relay_status')
        if (found && found.handler !== commandHandler) return true
      } catch {}
    }
    return false
  }

  function commandConflict(error) {
    const conflict = new Error('model-relay: relay_status command is already registered by another plugin; not replaced')
    conflict.code = 'relay-command-conflict'
    if (error !== undefined) conflict.cause = error
    return conflict
  }

  function registerOn(eventName, handler, options) {
    const off = ctx.on(eventName, handler, options)
    if (typeof off === 'function') disposers.push(off)
  }

  try {
    // Binding listeners use prepend so this one-shot binding runs before the
    // user's ordinary quota guard, which can then apply its fallback.
    registerOn('agent/created', (payload) => {
      if (!active || !payload || !payload.agent) return
      notePreset(payload.agent)
      maybeBind(payload.agent)
    }, { prepend: true })

    registerOn('agent/status', (payload) => {
      if (!active || !payload || payload.status !== 'running' || !payload.agent) return
      const change = notePreset(payload.agent)
      const stale = change.current !== undefined && selectionIsStaleForPreset(payload.agent, change.current)
      if (stale) maybeBind(payload.agent, { overrideSelection: true, strict: true })
      else maybeBind(payload.agent)
    }, { prepend: true })

    registerOn('agent-preset/selected', (sessionId, agentPreset) => {
      if (!active) return
      const agents = getService('agents')
      const agent = agents && typeof agents.get === 'function' ? agents.get(sessionId) : undefined
      if (!agent) return
      const before = lastPresetByAgent.has(agent.id)
        ? lastPresetByAgent.get(agent.id)
        : (agent.session && agent.session.header && agent.session.header.agentPreset)
      const now = typeof agentPreset === 'string' && agentPreset ? agentPreset : presetOf(agent)
      if (typeof now === 'string' && now) lastPresetByAgent.set(agent.id, now)
      const stale = typeof now === 'string' && now !== '' && selectionIsStaleForPreset(agent, now)
      if (stale) maybeBind(agent, { overrideSelection: true, strict: true })
      else maybeBind(agent)
    })

    // Prepend the request gate so no earlier or later waterfall listener can
    // swallow the denial and let an unintended first request through. It never
    // calls next() when it throws, so DSH records a failed turn/end and sends no
    // model request. Explicit/manual and quota-guard selections are allowed
    // through to the next listeners instead.
    registerOn('agent/pre-step', (payload, next) => {
      if (active) preStepGate(payload)
      return next()
    }, { prepend: true })

    registerOn('agent/disposed', (payload) => {
      const id = payload && payload.agent && payload.agent.id
      if (id !== undefined && id !== null) {
        bindingStates.delete(id)
        lastPresetByAgent.delete(id)
      }
    })

    // Required registrations: let their failures fail activation (with rollback)
    // instead of leaving a half-active binding/guard or silent no-command state.
    if (!ctx.tools || typeof ctx.tools.guard !== 'function') throw new Error('model-relay: ctx.tools.guard is unavailable')
    const offGuard = ctx.tools.guard(guardTool)
    if (typeof offGuard === 'function') disposers.push(offGuard)

    if (!ctx.commands || typeof ctx.commands.register !== 'function') throw new Error('model-relay: ctx.commands.register is unavailable')
    if (hasForeignRelayCommand()) throw commandConflict()
    let offCommand
    try {
      offCommand = ctx.commands.register({
        name: 'relay_status',
        description: '显示 model-relay 当前预设、配置与实际模型、子路由和提供商注册状态；不发送模型请求，不改路由',
        handler: commandHandler,
      })
    } catch (error) {
      if (String(error && error.message).includes('already registered')) throw commandConflict(error)
      throw error
    }
    if (typeof offCommand === 'function') disposers.push(offCommand)

    // Bind existing live agents on plugin (re)load if they are still before
    // their first request and no explicit or guard selection applies.
    const agents = getService('agents')
    const live = agents && typeof agents.list === 'function' ? agents.list() : []
    if (Array.isArray(live)) {
      for (const agent of live) {
        if (!active) break
        const change = notePreset(agent)
        const stale = selectionInfo(agent).latest !== null && routes.has(change.current) && selectionIsStaleForPreset(agent, change.current)
        if (stale) maybeBind(agent, { overrideSelection: true, strict: true })
        else maybeBind(agent)
      }
    }

    if (typeof ctx.effect !== 'function') throw new Error('model-relay: ctx.effect is unavailable')
    return {dispose, statusText, commandHandler}
  } catch (error) {
    dispose()
    throw error
  }
}
