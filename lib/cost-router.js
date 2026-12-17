/**
 * Time-of-day effective-price scheduler for dsh-model-relay on DSH 0.3.0-rc.3.
 *
 * Only managed relay sessions are considered. An execute-role main agent is
 * scheduled as 'executor'; a relay-worker child is scheduled as 'executor' or
 * 'helper' through its parent mode's target routes (or the runtime's remembered
 * scheduled slot). Lead/review main agents and relay-critic children are never
 * scheduled. A per-agent lastManaged selection guards manual choices and quota
 * guard fallbacks from being taken back automatically.
 */
import { runtime as defaultRuntime } from './runtime.js'

const DEFAULT_TIMEZONE = 'Asia/Shanghai'
const DEFAULT_TIERS = Object.freeze({ executor: 3, helper: 1 })
const WEEKDAY_TO_ISO = Object.freeze({ Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 })

function cloneRoute(route) {
  if (!route || typeof route.provider !== 'string' || typeof route.model !== 'string') return null
  const copy = { provider: route.provider, model: route.model }
  if (typeof route.reasoningEffort === 'string' && route.reasoningEffort) copy.reasoningEffort = route.reasoningEffort
  return copy
}

function selectionKey(selection) {
  if (!selection) return ''
  return JSON.stringify([selection.provider, selection.model, selection.reasoningEffort ?? null])
}

function sameSelection(left, right) {
  return Boolean(left && right && selectionKey(left) === selectionKey(right))
}

/**
 * Anchor the session's durable model/selection log after this router's own
 * action. DSH model/selection events carry no actor or origin, so authorship
 * cannot be attributed; instead any extra event after the anchor proves an
 * external change (including one later reverted to the same route).
 */
function selectionAnchorOf(agent) {
  try {
    if (!agent || !agent.session || typeof agent.session.snapshotEvents !== 'function') return null
    const events = agent.session.snapshotEvents()
    if (!Array.isArray(events)) return null
    let count = 0
    let lastKey = ''
    for (const event of events) {
      if (!event || event.type !== 'model/selection') continue
      count += 1
      const selection = cloneRoute(event.data)
      lastKey = selection ? selectionKey(selection) : ''
    }
    return { count, lastKey }
  } catch {
    return null
  }
}

function anchorMatches(agent, anchor) {
  // Legacy/incomplete test handles without a session event log keep the
  // previous equality-only protection. A real Session always exposes events.
  if (!anchor) return true
  const current = selectionAnchorOf(agent)
  return Boolean(current && current.count === anchor.count && current.lastKey === anchor.lastKey)
}

function timezoneName(policy) {
  return policy && typeof policy.timezone === 'string' && policy.timezone ? policy.timezone : DEFAULT_TIMEZONE
}

function assertValidTimezone(timeZone) {
  new Intl.DateTimeFormat('en-US', { timeZone }).format(0)
}

function localClock(policy, timestamp) {
  const timeZone = timezoneName(policy)
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  const parts = formatter.formatToParts(new Date(timestamp))
  const find = type => {
    const part = parts.find(item => item.type === type)
    return part ? part.value : ''
  }
  let hour = find('hour')
  if (hour === '24') hour = '00'
  const minute = find('minute').padStart(2, '0')
  return {
    weekday: WEEKDAY_TO_ISO[find('weekday')] ?? null,
    date: find('year') + '-' + find('month') + '-' + find('day'),
    time: hour.padStart(2, '0') + ':' + minute,
  }
}

/**
 * True only inside a configured peak window: local ISO weekday in weekdays,
 * local YYYY-MM-DD not in skipDates, and an existing start <= HH:MM < end
 * (left-closed, right-open; cross-midnight windows are rejected by compile).
 */
export function isPeakAt(policy, timestamp) {
  if (!policy || !policy.peak || typeof policy.peak !== 'object') return false
  const peak = policy.peak
  const weekdays = Array.isArray(peak.weekdays) ? peak.weekdays : []
  const windows = Array.isArray(peak.windows) ? peak.windows : []
  const skipDates = Array.isArray(peak.skipDates) ? peak.skipDates : []
  const clock = localClock(policy, timestamp)
  if (clock.weekday === null || !weekdays.includes(clock.weekday)) return false
  if (skipDates.includes(clock.date)) return false
  return windows.some(window => window && typeof window.start === 'string' && typeof window.end === 'string'
    && clock.time >= window.start && clock.time < window.end)
}

/**
 * Choose the lowest effective-cost eligible candidate from the current role
 * alias's ordered candidate list. Only candidates with a finite non-negative
 * price participate; missing prices are fallback candidates, not zero-cost
 * choices. Ties keep candidate order. Invalid policies fail safe (null).
 */
export function chooseCandidate(policy, role, candidates, providerIds, timestamp) {
  try {
    if (!policy || policy.enabled === false) return null
    if (role !== 'executor' && role !== 'helper') return null
    if (!(providerIds instanceof Set)) return null
    const timeZone = timezoneName(policy)
    try { assertValidTimezone(timeZone) } catch { return null }
    const peak = isPeakAt(policy, timestamp)
    const rawRequired = policy.roleTiers && typeof policy.roleTiers === 'object' ? policy.roleTiers[role] : undefined
    const required = Number.isInteger(rawRequired) && rawRequired >= 1 && rawRequired <= 3 ? rawRequired : DEFAULT_TIERS[role]
    const multiplier = policy.peak && typeof policy.peak.multiplier === 'number' && Number.isFinite(policy.peak.multiplier) && policy.peak.multiplier > 0
      ? policy.peak.multiplier
      : 1
    const list = Array.isArray(candidates) ? candidates : []
    let best
    let bestPrice = Infinity
    for (const candidate of list) {
      try {
        if (!candidate || typeof candidate !== 'object') continue
        if (!Number.isInteger(candidate.tier) || candidate.tier < required) continue
        if (typeof candidate.price !== 'number' || !Number.isFinite(candidate.price) || candidate.price < 0) continue
        const route = cloneRoute(candidate.route)
        if (!route) continue
        if (!providerIds.has(route.provider)) continue
        const effective = candidate.price * (candidate.peakAware === true && peak ? multiplier : 1)
        if (!Number.isFinite(effective)) continue
        if (best === undefined || effective < bestPrice) {
          best = { ...(typeof candidate.alias === 'string' ? { alias: candidate.alias } : {}), tier: candidate.tier, price: candidate.price, peakAware: candidate.peakAware === true, route, effective }
          bestPrice = effective
        }
      } catch {}
    }
    return best ?? null
  } catch {
    return null
  }
}

/**
 * Create and attach the cost router. Options: runtime, now (or clock) for tests.
 * Returns a controller with an async idempotent dispose().
 */
export function createCostRouter(ctx, options = {}) {
  let runtime
  try {
    runtime = options.runtime ?? defaultRuntime(ctx)
  } catch {
    runtime = null
  }
  const now = typeof options.now === 'function' ? options.now
    : typeof options.clock === 'function' ? options.clock : Date.now

  let disposed = false
  const disposers = []
  /** agent id -> { agent, selection, preset, role, alias } */
  const lastManaged = new Map()
  const RECENT_LIMIT = 20
  const counts = { evaluated: 0, changed: 0, kept: 0, unresolvedWorkers: 0 }
  const recent = []
  /** Agents already reported as unresolved; cleared on dispose so pre-steps do not spam recent. */
  const unresolvedSeen = new Set()

  function eventTime() {
    try {
      const value = now()
      return typeof value === 'number' && Number.isFinite(value) ? value : Date.now()
    } catch {
      return Date.now()
    }
  }

  function telemetrySelection(route) {
    try {
      const copy = cloneRoute(route)
      return copy || null
    } catch {
      return null
    }
  }

  function recordEvent(kind, { preset, role = null, alias = null, from, to = null, reason }) {
    if (disposed) return
    const event = {
      at: eventTime(),
      kind,
      preset: typeof preset === 'string' ? preset : null,
      role: role === 'executor' || role === 'helper' ? role : null,
      alias: typeof alias === 'string' && alias ? alias : null,
      from: telemetrySelection(from),
      to: telemetrySelection(to),
    }
    if (typeof reason === 'string' && reason) event.reason = reason
    recent.push(event)
    if (recent.length > RECENT_LIMIT) recent.splice(0, recent.length - RECENT_LIMIT)
  }

  function stats() {
    return {
      counts: { evaluated: counts.evaluated, changed: counts.changed, kept: counts.kept, unresolvedWorkers: counts.unresolvedWorkers },
      recent: recent.map(event => ({
        at: event.at,
        kind: event.kind,
        preset: event.preset,
        role: event.role,
        alias: event.alias,
        from: event.from ? { ...event.from } : null,
        to: event.to ? { ...event.to } : null,
        ...(event.reason ? { reason: event.reason } : {}),
      })),
    }
  }

  function resetStats() {
    counts.evaluated = 0
    counts.changed = 0
    counts.kept = 0
    counts.unresolvedWorkers = 0
    recent.length = 0
    unresolvedSeen.clear()
  }

  function service(name) {
    try {
      if (typeof ctx?.get === 'function') return ctx.get(name)
      return ctx ? ctx[name] : undefined
    } catch {
      return undefined
    }
  }

  function providerIds() {
    try {
      const llm = service('llm')
      if (!llm || typeof llm.listProviders !== 'function') return null
      const list = llm.listProviders()
      if (!Array.isArray(list)) return null
      const ids = new Set()
      for (const item of list) {
        const id = typeof item === 'string' ? item : item && typeof item.id === 'string' ? item.id : undefined
        if (id) ids.add(id)
      }
      return ids
    } catch {
      return null
    }
  }

  function agentKeyOf(agent) {
    const id = agent && agent.id
    return id === undefined || id === null ? null : String(id)
  }

  function currentSelectionOf(agent) {
    try {
      if (!agent || !agent.model || typeof agent.model.current !== 'function') return null
      return cloneRoute(agent.model.current())
    } catch {
      return null
    }
  }

  function managedPresetFor(agent) {
    try {
      return runtime && typeof runtime.managedPresetFor === 'function' ? runtime.managedPresetFor(agent) : null
    } catch {
      return null
    }
  }

  function maybeSchedule(agent, allowFirst) {
    if (disposed || !agent) return false
    try {
      const preset = managedPresetFor(agent)
      if (!preset) return false
      const current = currentSelectionOf(agent)
      if (!current) return false
      const policy = runtime && typeof runtime.costPolicy === 'function' ? runtime.costPolicy() : null
      if (!policy || policy.enabled === false) return false
      const role = runtime && typeof runtime.schedulingRoleFor === 'function' ? runtime.schedulingRoleFor(agent, current) : null
      if (role !== 'executor' && role !== 'helper') {
        if (role == null && preset === 'relay-worker') {
          const key = agentKeyOf(agent)
          const marker = key || agent
          if (!unresolvedSeen.has(marker)) {
            unresolvedSeen.add(marker)
            counts.unresolvedWorkers += 1
            recordEvent('unresolved', {
              preset,
              role: null,
              alias: null,
              from: current,
              to: null,
              reason: '无法识别 executor/helper 角色（父会话、目标不匹配或候选共享导致不唯一）',
            })
          }
        }
        return false
      }
      const key = agentKeyOf(agent)
      const record = key ? lastManaged.get(key) : null
      if (!allowFirst) {
        if (!record) return false
        if (!sameSelection(current, record.selection)) {
          // External/manual/quota change: forget this agent permanently so a
          // later return to the old managed route is never taken back.
          lastManaged.delete(key)
          return false
        }
        if (!anchorMatches(agent, record.anchor)) {
          lastManaged.delete(key)
          return false
        }
      } else if (!key) {
        return false
      } else if (record && (!sameSelection(current, record.selection) || !anchorMatches(agent, record.anchor))) {
        // Only the first selection for a new agent may override an existing
        // configured primary; a later external/manual choice is never taken back.
        return false
      }
      const providers = providerIds()
      if (!providers) return false
      const candidates = runtime && typeof runtime.costCandidatesFor === 'function'
        ? runtime.costCandidatesFor(agent, current)
        : null
      if (!Array.isArray(candidates) || candidates.length === 0) return false
      const chosen = chooseCandidate(policy, role, candidates, providers, now())
      if (!chosen) return false
      let alias = typeof chosen.alias === 'string' && chosen.alias ? chosen.alias : null
      if (!alias && runtime && typeof runtime.costAliasFor === 'function') {
        try {
          const resolvedAlias = runtime.costAliasFor(agent, current)
          if (typeof resolvedAlias === 'string' && resolvedAlias) alias = resolvedAlias
        } catch {}
      }
      let changed = false
      if (!sameSelection(chosen.route, current)) {
        try {
          if (!agent.model || typeof agent.model.select !== 'function') return false
          agent.model.select({ ...chosen.route })
        } catch {
          return false
        }
        changed = true
      }
      counts.evaluated += 1
      if (changed) counts.changed += 1
      else counts.kept += 1
      recordEvent(changed ? 'selected' : 'kept', {
        preset,
        role,
        alias,
        from: current,
        to: chosen.route,
      })
      // Even when the chosen route already equals current, refresh lastManaged
      // and the worker slot memory so later triggers keep governing this agent.
      lastManaged.set(key, { agent, selection: { ...chosen.route }, preset, role, alias, anchor: selectionAnchorOf(agent) })
      if (preset === 'relay-worker' && typeof runtime.rememberScheduledSlot === 'function') {
        try { runtime.rememberScheduledSlot(agent, preset, role) } catch {}
      }
      return true
    } catch {
      return false
    }
  }

  function onCreated(payload) {
    try {
      if (disposed || !payload || !payload.agent) return
      // Only a fresh startup may replace the initial configured primary. A
      // resumed/cleared/compacted session keeps its durable selection, which
      // may be a user's manual choice made before restart; scheduling it here
      // would silently take that choice back. Missing source is tolerated for
      // legacy callers/tests only.
      const source = payload.source
      if (source !== undefined && source !== 'startup') return
      maybeSchedule(payload.agent, true)
    } catch {}
  }

  function onStatus(payload) {
    try {
      if (!disposed && payload && payload.status === 'running' && payload.agent) maybeSchedule(payload.agent, false)
    } catch {}
  }

  function onPreStep(payload, next) {
    try {
      if (!disposed && payload && payload.agent) maybeSchedule(payload.agent, false)
    } catch {}
    return typeof next === 'function' ? next() : undefined
  }

  function onAgentDisposed(payload) {
    try {
      const agent = payload && payload.agent
      const key = agentKeyOf(agent)
      if (key) lastManaged.delete(key)
      if (key) unresolvedSeen.delete(key)
      if (agent) unresolvedSeen.delete(agent)
      if (agent && runtime && typeof runtime.forgetScheduledSlot === 'function') runtime.forgetScheduledSlot(agent)
    } catch {}
  }

  function register(eventName, handler, eventOptions) {
    try {
      if (typeof ctx?.on !== 'function') return
      const off = eventOptions === undefined ? ctx.on(eventName, handler) : ctx.on(eventName, handler, eventOptions)
      if (typeof off === 'function') disposers.push(off)
      else if (off && typeof off.dispose === 'function') disposers.push(() => off.dispose())
    } catch {}
  }

  async function dispose() {
    if (disposed) return
    disposed = true
    for (const off of disposers.splice(0).reverse()) {
      try {
        const result = typeof off === 'function' ? off() : undefined
        if (result && typeof result.then === 'function') await result
      } catch {}
    }
    try {
      if (runtime && typeof runtime.forgetScheduledSlot === 'function') {
        for (const record of lastManaged.values()) {
          if (record && record.agent) runtime.forgetScheduledSlot(record.agent)
        }
      }
    } catch {}
    lastManaged.clear()
    counts.evaluated = 0
    counts.changed = 0
    counts.kept = 0
    counts.unresolvedWorkers = 0
    recent.length = 0
    unresolvedSeen.clear()
  }

  register('agent/created', onCreated)
  register('agent/status', onStatus)
  register('agent/pre-step', onPreStep)
  register('agent/disposed', onAgentDisposed)

  return { dispose, stats, resetStats }
}

export const attach = createCostRouter
