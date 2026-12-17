/**
 * Cost guard for dsh-model-relay on DSH 0.3.0-rc.3.
 *
 * Two process-local, zero-storage safeguards for managed relay sessions:
 *  - a per-child model-step budget for managed relay subagents;
 *  - delegation deduplication and a concurrency ceiling for this plugin's
 *    relay_execute / relay_quick / relay_review tools (including PTC calls).
 *
 * The guard never logs prompts, persists nothing, and never rewrites arguments.
 * All internal failures fail open (allow next) except the explicit step-budget
 * error that must stop the next model request in the child.
 */
import { createHash } from 'node:crypto'
import { runtime as defaultRuntime } from './runtime.js'

export const COST_GUARD_LIMITS = Object.freeze({
  subagentMaxSteps: 200,
  maxActiveChildrenPerParent: 3,
  duplicateWindowMs: 600000,
  pendingTtlMs: 15000,
})

export const RELAY_DELEGATION_TOOLS = Object.freeze(['relay_execute', 'relay_quick', 'relay_review'])
const RELAY_TOOL_SET = new Set(RELAY_DELEGATION_TOOLS)
const RELAY_CHILD_PRESETS = new Set(['relay-worker', 'relay-critic'])
const STEP_BUDGET_ERROR_CODE = 'MODEL_RELAY_SUBAGENT_STEP_BUDGET'

function normalizePrompt(prompt) {
  // Trim and collapse whitespace runs; case is preserved on purpose.
  return prompt.trim().replace(/\s+/g, ' ')
}

function promptHash(normalized) {
  return createHash('sha256').update(normalized, 'utf8').digest('hex')
}

function safeDescription(description) {
  if (typeof description !== 'string') return ''
  const cleaned = description.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (!cleaned) return ''
  return cleaned.length > 40 ? cleaned.slice(0, 37) + '...' : cleaned
}

/**
 * Create and attach the cost guard. Safe to call before any relay preset is
 * applied: every check resolves the live runtime and only acts on agents whose
 * current preset is managed by this plugin. Returns a disposer-bearing object.
 */
export function createCostGuard(ctx, options = {}) {
  let runtime
  try {
    runtime = options.runtime ?? defaultRuntime(ctx)
  } catch {
    runtime = null
  }
  const now = typeof options.now === 'function' ? options.now : Date.now
  const overrides = {}
  if (options.limits && typeof options.limits === 'object') {
    for (const [key, value] of Object.entries(options.limits)) overrides[key] = value
  }
  for (const key of Object.keys(COST_GUARD_LIMITS)) {
    if (options[key] !== undefined) overrides[key] = options[key]
  }
  const limits = {}
  for (const [key, fallback] of Object.entries(COST_GUARD_LIMITS)) {
    const value = Number(overrides[key])
    limits[key] = Number.isInteger(value) && value >= 0 ? value : fallback
  }

  let disposed = false
  const disposers = []
  const stepCounts = new Map()
  /** parent id -> Map(prompt hash -> expiry timestamp) */
  const recent = new Map()
  /** callId -> { parentId, hash, description, expiresAt } */
  const pending = new Map()
  const denied = { budgetDenied: 0, duplicateDenied: 0, concurrencyDenied: 0 }

  function service(name) {
    try {
      if (typeof ctx?.get === 'function') return ctx.get(name)
      return ctx ? ctx[name] : undefined
    } catch {
      return undefined
    }
  }

  function managedPresetFor(agent) {
    try {
      if (!runtime || typeof runtime.managedPresetFor !== 'function') return null
      const preset = runtime.managedPresetFor(agent)
      return typeof preset === 'string' && preset ? preset : null
    } catch {
      return null
    }
  }

  function headerOf(agent) {
    try {
      const header = agent && agent.session && agent.session.header
      return header && typeof header === 'object' ? header : null
    } catch {
      return null
    }
  }

  /**
   * Normalize parentSession the same way runtime.parentAgentOf does for
   * inspection: accept a string id or an object carrying id/sessionId. This
   * only affects advisory concurrency accounting, never admits extra agents.
   */
  function parentIdOfHeader(header) {
    try {
      if (!header || typeof header !== 'object') return null
      const raw = header.parentSession
      if (typeof raw === 'string') return raw || null
      if (!raw || typeof raw !== 'object') return null
      if (typeof raw.id === 'string') return raw.id || null
      if (typeof raw.sessionId === 'string') return raw.sessionId || null
      return null
    } catch {
      return null
    }
  }

  function isManagedChildAgent(agent) {
    const preset = managedPresetFor(agent)
    if (!preset) return false
    if (RELAY_CHILD_PRESETS.has(preset)) return true
    const header = headerOf(agent)
    return Boolean(header && header.origin === 'subagent')
  }

  function prunePending(at) {
    for (const [callId, reservation] of pending) {
      if (reservation.expiresAt <= at) pending.delete(callId)
    }
  }

  function pruneRecent(at) {
    for (const [parentId, entries] of recent) {
      for (const [hash, expiry] of entries) {
        if (expiry <= at) entries.delete(hash)
      }
      if (entries.size === 0) recent.delete(parentId)
    }
  }

  function activeChildrenFor(parentId) {
    try {
      const agents = service('agents')
      const list = agents && typeof agents.list === 'function' ? agents.list() : []
      if (!Array.isArray(list)) return 0
      let count = 0
      for (const agent of list) {
        if (!agent || agent.status !== 'running') continue
        const header = headerOf(agent)
        if (!header || header.origin !== 'subagent') continue
        if (parentIdOfHeader(header) !== parentId) continue
        count += 1
      }
      return count
    } catch {
      return 0
    }
  }

  function inspectDelegation(exec) {
    try {
      if (!exec || typeof exec !== 'object') return null
      if (!RELAY_TOOL_SET.has(exec.name)) return null
      const agent = exec.agent
      if (!agent || !managedPresetFor(agent)) return null
      const args = exec.arguments
      if (!args || typeof args !== 'object' || typeof args.prompt !== 'string') return null
      const normalized = normalizePrompt(args.prompt)
      if (!normalized) return null
      const parentId = agent.id === undefined || agent.id === null ? null : String(agent.id)
      if (!parentId) return null
      const callId = exec.callId === undefined || exec.callId === null ? null : String(exec.callId)
      return {
        parentId,
        hash: promptHash(normalized),
        description: safeDescription(args.description),
        callId,
      }
    } catch {
      return null
    }
  }

  function withDescription(info) {
    return info.description ? '（' + info.description + '）' : ''
  }

  function denyDuplicate(info, inFlight) {
    denied.duplicateDenied += 1
    const state = inFlight ? '正在提交或运行' : '在去重窗口内已提交过'
    return {
      kind: 'deny',
      reason: 'model-relay 委派去重：同一父会话' + state + '相同任务' + withDescription(info)
        + '。请复用已有子代理：使用 wait_agent 等待结果，或用 send_message 追加要求；不要重复启动相同任务。',
    }
  }

  function denyConcurrency(active) {
    denied.concurrencyDenied += 1
    return {
      kind: 'deny',
      reason: 'model-relay 委派并发上限：同一父会话最多同时运行 ' + limits.maxActiveChildrenPerParent
        + ' 个子代理（当前运行或提交中 ' + active + ' 个）。请合并任务，或先 wait_agent 等待已有子代理完成后再委派。',
    }
  }

  async function onPreExecute(exec, next) {
    if (disposed) return typeof next === 'function' ? next() : undefined
    let reservation = null
    try {
      const info = inspectDelegation(exec)
      if (info) {
        const at = now()
        prunePending(at)
        pruneRecent(at)
        const entries = recent.get(info.parentId)
        if (entries && entries.has(info.hash)) return denyDuplicate(info, false)
        let duplicatePending = false
        for (const existing of pending.values()) {
          if (existing.parentId === info.parentId && existing.hash === info.hash) {
            duplicatePending = true
            break
          }
        }
        if (duplicatePending) return denyDuplicate(info, true)
        let pendingCount = 0
        for (const existing of pending.values()) {
          if (existing.parentId === info.parentId) pendingCount += 1
        }
        const active = activeChildrenFor(info.parentId) + pendingCount
        if (active >= limits.maxActiveChildrenPerParent) return denyConcurrency(active)
        if (info.callId) {
          reservation = {
            parentId: info.parentId,
            hash: info.hash,
            description: info.description,
            expiresAt: at + limits.pendingTtlMs,
          }
          pending.set(info.callId, reservation)
        }
      }
    } catch {
      reservation = null
    }
    if (!reservation) return typeof next === 'function' ? next() : undefined
    try {
      const decision = await next()
      if (pending.get(String(exec.callId)) === reservation && decision && (decision.kind === 'deny' || decision.kind === 'cancel')) {
        pending.delete(String(exec.callId))
      }
      return decision
    } catch (error) {
      try {
        if (pending.get(String(exec.callId)) === reservation) pending.delete(String(exec.callId))
      } catch {}
      throw error
    }
  }

  function updateAfterExecution(exec, result) {
    try {
      if (disposed) return
      const callId = exec && exec.callId !== undefined && exec.callId !== null ? String(exec.callId) : null
      let reservation = null
      if (callId && pending.has(callId)) {
        reservation = pending.get(callId)
        pending.delete(callId)
      }
      const info = reservation
        ? { parentId: reservation.parentId, hash: reservation.hash }
        : inspectDelegation(exec)
      if (!info) return
      const activation = Boolean(result && result.isError === false
        && ((result.value && typeof result.value === 'object' && result.value.kind === 'activation')
          || (result.meta && typeof result.meta === 'object' && result.meta.kind === 'activation')))
      if (!activation) return // failure or ambiguous result: drop pending, never blacklist long-term
      const at = now()
      pruneRecent(at)
      let entries = recent.get(info.parentId)
      if (!entries) {
        entries = new Map()
        recent.set(info.parentId, entries)
      }
      if (limits.duplicateWindowMs > 0) entries.set(info.hash, at + limits.duplicateWindowMs)
    } catch {
      // Tracking is advisory only; never interrupt the tool pipeline.
    }
  }

  function onPostExecute(exec, result, next) {
    updateAfterExecution(exec, result)
    return typeof next === 'function' ? next() : undefined
  }

  async function onPreStep(payload, next) {
    let id = null
    let previous = 0
    let counted = false
    try {
      if (disposed) return typeof next === 'function' ? next() : undefined
      const agent = payload && payload.agent
      if (!agent || !isManagedChildAgent(agent)) return typeof next === 'function' ? next() : undefined
      if (agent.id === undefined || agent.id === null) return typeof next === 'function' ? next() : undefined
      id = String(agent.id)
      previous = stepCounts.get(id) ?? 0
      if (previous >= limits.subagentMaxSteps) {
        denied.budgetDenied += 1
        const error = new Error('model-relay 子代理步数预算已用尽（上限 ' + limits.subagentMaxSteps
          + ' 步）。本次模型请求不会发送；请结束该子代理，由父代理复用已有结果并合并或收束任务。')
        error.code = STEP_BUDGET_ERROR_CODE
        throw error
      }
      stepCounts.set(id, previous + 1)
      counted = true
    } catch (error) {
      if (error && error.code === STEP_BUDGET_ERROR_CODE) throw error
      return typeof next === 'function' ? next() : undefined
    }
    try {
      const decision = await next()
      if (counted && decision && typeof decision === 'object' && decision.kind === 'reject' && stepCounts.get(id) === previous + 1) {
        if (previous === 0) stepCounts.delete(id)
        else stepCounts.set(id, previous)
      }
      return decision
    } catch (error) {
      if (counted && stepCounts.get(id) === previous + 1) {
        if (previous === 0) stepCounts.delete(id)
        else stepCounts.set(id, previous)
      }
      throw error
    }
  }

  function onAgentDisposed(payload) {
    try {
      if (disposed) return
      const id = payload && payload.agent && payload.agent.id
      if (id === undefined || id === null) return
      const key = String(id)
      stepCounts.delete(key)
      recent.delete(key)
      for (const [callId, reservation] of pending) {
        if (reservation.parentId === key) pending.delete(callId)
      }
    } catch {}
  }

  function register(eventName, handler, eventOptions) {
    try {
      if (typeof ctx?.on !== 'function') return
      const off = eventOptions === undefined ? ctx.on(eventName, handler) : ctx.on(eventName, handler, eventOptions)
      if (typeof off === 'function') disposers.push(off)
      else if (off && typeof off.dispose === 'function') disposers.push(() => off.dispose())
    } catch {
      // A missing event service disables only that trigger.
    }
  }

  function stats() {
    return {
      limits: { ...limits },
      counts: {
        trackedChildren: stepCounts.size,
        pendingDelegations: pending.size,
        budgetDenied: denied.budgetDenied,
        duplicateDenied: denied.duplicateDenied,
        concurrencyDenied: denied.concurrencyDenied,
      },
    }
  }

  /** Reset advisory counters after a successful republish; live child budgets stay intact. */
  function resetStats() {
    denied.budgetDenied = 0
    denied.duplicateDenied = 0
    denied.concurrencyDenied = 0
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
    stepCounts.clear()
    pending.clear()
    recent.clear()
    denied.budgetDenied = 0
    denied.duplicateDenied = 0
    denied.concurrencyDenied = 0
  }

  register('agent/pre-step', onPreStep)
  register('agent/disposed', onAgentDisposed)
  register('tools/pre-execute', onPreExecute)
  register('tools/post-execute', onPostExecute)

  return { dispose, limits: Object.freeze({ ...limits }), stats, resetStats }
}

/** Alias matching the attach-style naming used by the other host guards. */
export const attach = createCostGuard
