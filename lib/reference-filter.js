/**
 * Relay-only @-reference candidate filter for DSH 0.3.0-rc.3.
 *
 * The built-in sessionReferenceResolver remains untouched in the installation.
 * This process-local adapter wraps one resolver instance's listCandidates and
 * removes records whose header.origin is 'subagent' only when the requesting
 * agent's current preset is a relay main preset managed by this runtime.
 * Non-relay agents and the internal relay-worker / relay-critic presets
 * strictly delegate to the original method. Origin lookup failures fail open;
 * real listCandidates errors and cancellation are never swallowed.
 */

const STATE = Symbol.for('dsh-model-relay.reference-filter.state')
const WRAPPER_MARK = Symbol.for('dsh-model-relay.reference-filter.wrapper')
const INTERNAL_PRESETS = new Set(['relay-worker', 'relay-critic'])

function noop() {}

function isManagedRelayMain(runtime, agent) {
  if (!agent || !runtime || typeof runtime.managedPresetFor !== 'function') return false
  let preset
  try { preset = runtime.managedPresetFor(agent) } catch { return false }
  return typeof preset === 'string' && preset.length > 0 && !INTERNAL_PRESETS.has(preset)
}

function effectiveLimit(self, args) {
  let value
  if (args.length >= 3 && args[2] !== undefined) value = args[2]
  else {
    try { value = self && self.config && self.config.candidateLimit } catch { return undefined }
  }
  return Number.isSafeInteger(value) && value > 0 ? value : undefined
}

function abortError(signal) {
  if (signal && signal.reason !== undefined) return signal.reason
  const error = new Error('The operation was aborted')
  error.name = 'AbortError'
  return error
}

function waitWithSignal(value, signal) {
  if (!signal) return Promise.resolve(value)
  return new Promise((resolve, reject) => {
    let settled = false
    const cleanup = () => { try { signal.removeEventListener('abort', onAbort) } catch {} }
    const onAbort = () => {
      if (settled) return
      settled = true
      cleanup()
      reject(abortError(signal))
    }
    if (signal.aborted) { onAbort(); return }
    try { signal.addEventListener('abort', onAbort, { once: true }) } catch {}
    Promise.resolve(value).then(
      result => { if (settled) return; settled = true; cleanup(); resolve(result) },
      error => { if (settled) return; settled = true; cleanup(); reject(error) },
    )
  })
}

function sessionQueryOf(self) {
  let callCtx
  try { callCtx = self && self.ctx } catch { return null }
  if (!callCtx) return null
  try {
    const direct = callCtx.sessionQuery
    if (direct && typeof direct.listSessions === 'function') return direct
  } catch {}
  try {
    if (typeof callCtx.get === 'function') {
      const service = callCtx.get('sessionQuery')
      if (service && typeof service.listSessions === 'function') return service
    }
  } catch {}
  return null
}

/** Build an id -> origin view without touching the global session listing. */
async function loadOrigins(self, signal) {
  if (signal && signal.aborted) return { aborted: true }
  const query = sessionQueryOf(self)
  if (!query) return null
  let pending
  try { pending = query.listSessions(signal) } catch {
    return signal && signal.aborted ? { aborted: true } : null
  }
  let records
  try { records = await waitWithSignal(pending, signal) } catch {
    return signal && signal.aborted ? { aborted: true } : null
  }
  if (!Array.isArray(records)) return null
  try {
    const subagents = new Set()
    for (const record of records) {
      const header = record && record.header
      if (!header || header.origin !== 'subagent') continue
      if (typeof header.id === 'string' && header.id) subagents.add(header.id)
    }
    return { subagents, count: records.length }
  } catch {
    return null
  }
}

function isSubagentCandidate(candidate, subagents) {
  return Boolean(candidate && typeof candidate.sessionId === 'string' && subagents.has(candidate.sessionId))
}

/** Canonical `@[label](dsh-session:…)` mention spelling used by DSH 0.3.0-rc.4. */
function formatSessionReferenceMention(reference) {
  const label = String(reference.label ?? reference.sessionId).replace(/[\\\]]/g, match => '\\' + match)
  const payload = Buffer.from(JSON.stringify(reference.sessionId), 'utf8').toString('base64url')
  return '@[' + label + '](dsh-session:' + payload + ')'
}

/** Default upper bound for the relay sub-conversation list (empty query returns every known subagent). */
export const SUBAGENT_CANDIDATE_LIMIT = 500

/**
 * Read subagent-only reference candidates for the relay "@" sub-conversation submenu.
 *
 * The installed sessionReferenceResolver is wrapped by installReferenceFilter
 * for managed relay main agents: its public listCandidates hides subagent
 * records. This helper deliberately calls the same resolver's un-wrapped
 * original method (or the current method when no wrapper is installed), then
 * filters by durable `header.origin === 'subagent'` from sessionQuery. It never
 * modifies session data and never bypasses name resolution: every mention is
 * produced in the same canonical format the resolver's Remote face returns.
 *
 * @param ctx - host context carrying sessionReferenceResolver.
 * @param agent - requesting live agent whose id is excluded from candidates.
 * @param query - optional user search text.
 * @param limit - positive candidate cap; defaults to SUBAGENT_CANDIDATE_LIMIT.
 * @param signal - optional cancellation boundary.
 * @returns subagent candidates with canonical mentions, or [] when unavailable.
 */
export async function listSubagentReferenceCandidates(ctx, agent, query = '', limit = SUBAGENT_CANDIDATE_LIMIT, signal) {
  if (!agent || typeof agent !== 'object') return []
  if (signal && signal.aborted) throw abortError(signal)
  const needle = typeof query === 'string' ? query : ''
  const cap = Number.isSafeInteger(limit) && limit > 0 ? limit : SUBAGENT_CANDIDATE_LIMIT
  const resolver = serviceOf(ctx, 'sessionReferenceResolver')
  if (!resolver) return []
  const current = currentMethod(resolver)
  if (typeof current !== 'function') return []
  let state = null
  try { state = resolver[STATE] } catch {}
  const original = state && state.active && typeof state.original === 'function'
    ? state.original
    : rawMethod(resolver) ?? current
  let pending
  try {
    pending = Reflect.apply(original, resolver, [agent, needle, cap, signal])
  } catch {
    if (signal && signal.aborted) throw abortError(signal)
    return []
  }
  let rows
  try {
    rows = await waitWithSignal(pending, signal)
  } catch {
    if (signal && signal.aborted) throw abortError(signal)
    return []
  }
  if (!Array.isArray(rows)) return []
  const origins = await loadOrigins(resolver, signal)
  if (!origins) return []
  if (origins.aborted) throw abortError(signal)
  const out = []
  for (const candidate of rows) {
    if (!isSubagentCandidate(candidate, origins.subagents)) continue
    const label = candidate.displayTitle ?? candidate.label ?? candidate.sessionId
    const row = {
      sessionId: candidate.sessionId,
      label: candidate.label ?? candidate.sessionId,
      displayTitle: label,
      sameWorkspace: candidate.sameWorkspace === true,
      createdAt: typeof candidate.createdAt === 'number' && Number.isFinite(candidate.createdAt) ? candidate.createdAt : 0,
      mention: formatSessionReferenceMention({ sessionId: candidate.sessionId, label }),
    }
    if (typeof candidate.cwd === 'string') row.cwd = candidate.cwd
    out.push(row)
  }
  return out
}

function expandedArgs(args, bound) {
  const next = [args[0], args.length > 1 ? args[1] : undefined, bound]
  if (args.length > 3) next.push(...args.slice(3))
  return next
}

async function filteredCandidates(self, original, args, runtime) {
  if (!isManagedRelayMain(runtime, args[0])) return Reflect.apply(original, self, args)

  const signal = args.length > 3 ? args[3] : undefined
  // Start the read-only origin lookup while the original candidate query runs.
  const originQuery = loadOrigins(self, signal)
  let first
  try {
    first = await Reflect.apply(original, self, args)
  } catch (error) {
    // Any eventual origin lookup outcome is handled by loadOrigins itself.
    void originQuery.catch(() => {})
    throw error
  }
  const origins = await originQuery
  if (!origins) return first
  if (origins.aborted) throw abortError(signal)
  if (!Array.isArray(first)) return first

  const subagents = origins.subagents
  const filteredFirst = first.filter(candidate => !isSubagentCandidate(candidate, subagents))
  const limit = effectiveLimit(self, args)
  if (limit === undefined) return filteredFirst
  if (first.length < limit || filteredFirst.length >= limit) return filteredFirst.slice(0, limit)

  // Hidden rows consumed the first page. Ask for an upper bound covering every
  // known session, filter again, and only then cap to the caller's limit.
  const total = origins.count
  let bound = Number.isSafeInteger(total) && total > 0
    ? Math.max(limit, total)
    : Number.MAX_SAFE_INTEGER
  if (bound <= first.length) {
    if (bound >= Number.MAX_SAFE_INTEGER) return filteredFirst
    bound = Math.min(Number.MAX_SAFE_INTEGER, Math.max(bound + 1, first.length + 1))
  }
  bound = Math.min(Number.MAX_SAFE_INTEGER, bound)
  const full = await Reflect.apply(original, self, expandedArgs(args, bound))
  if (!Array.isArray(full)) return filteredFirst
  return full.filter(candidate => !isSubagentCandidate(candidate, subagents)).slice(0, limit)
}

function currentMethod(resolver) {
  try { return resolver.listCandidates } catch { return undefined }
}

// Read the underlying function without a Cordis traceable-method wrapper so
// restoring an own method returns the exact original reference.
function rawMethod(resolver) {
  let target = resolver
  for (let depth = 0; target && depth < 32; depth += 1) {
    let descriptor
    try { descriptor = Object.getOwnPropertyDescriptor(target, 'listCandidates') } catch {}
    if (descriptor && 'value' in descriptor && typeof descriptor.value === 'function') return descriptor.value
    try { target = Object.getPrototypeOf(target) } catch { break }
  }
  return undefined
}

// Cordis wraps service functions in a fresh traceable proxy on each read, so
// identity through ctx.get() cannot be used to recognize our own wrapper.
function isOurWrapper(method, state) {
  if (method === state.wrapper) return true
  try { return Boolean(method && method[WRAPPER_MARK] === state) } catch { return false }
}

function restoreMethod(resolver, state) {
  if (!isOurWrapper(currentMethod(resolver), state)) return
  try {
    if (state.hadOwn) resolver.listCandidates = state.original
    else delete resolver.listCandidates
  } catch {}
}

function releaseState(resolver, state) {
  if (!state || !state.active) return
  state.refs -= 1
  if (state.refs > 0) return
  state.active = false
  restoreMethod(resolver, state)
  try {
    if (resolver[STATE] === state) delete resolver[STATE]
  } catch {}
}

/**
 * Install the instance wrapper on one resolver. Safe to call repeatedly on the
 * same resolver: active installations share one wrapper and one underlying
 * original, and the returned disposer is idempotent. Restores the prototype
 * method by deleting an added own property, or restores an existing own method.
 * @param resolver - active sessionReferenceResolver service instance.
 * @param options - runtime with managedPresetFor(agent).
 * @returns idempotent disposer; a no-op if the resolver cannot be wrapped.
 */
export function installReferenceFilter(resolver, options = {}) {
  if (!resolver || (typeof resolver !== 'object' && typeof resolver !== 'function')) return noop
  const current = currentMethod(resolver)
  if (typeof current !== 'function') return noop
  let state = null
  try { state = resolver[STATE] } catch {}
  if (state && state.active && isOurWrapper(current, state)) {
    state.refs += 1
    let released = false
    return () => {
      if (released) return
      released = true
      releaseState(resolver, state)
    }
  }

  const runtime = options && options.runtime
  const original = rawMethod(resolver) ?? current
  const hadOwn = Object.prototype.hasOwnProperty.call(resolver, 'listCandidates')
  const wrapper = function (...args) { return filteredCandidates(this, original, args, runtime) }
  state = { active: true, refs: 1, resolver, original, wrapper, hadOwn }
  try { wrapper[WRAPPER_MARK] = state } catch { return noop }
  try { resolver.listCandidates = wrapper } catch { return noop }
  try { resolver[STATE] = state } catch {
    restoreMethod(resolver, state)
    return noop
  }
  let released = false
  return () => {
    if (released) return
    released = true
    releaseState(resolver, state)
  }
}

function serviceOf(ctx, name) {
  if (!ctx) return undefined
  try {
    if (typeof ctx.get === 'function') return ctx.get(name)
    return ctx[name]
  } catch {
    return undefined
  }
}

/**
 * Follow the resolver service lifecycle via a child Cordis inject, and restore
 * on service replacement or plugin dispose. Falls back to attaching the current
 * resolver once when ctx.inject is unavailable (for example in host test fakes).
 */
export function createReferenceFilter(ctx, options = {}) {
  const runtime = options.runtime
  let disposed = false
  let fiber = null
  const releases = new Set()
  let ready = Promise.resolve()

  function attach(service, effectHost) {
    if (disposed || !service) return
    let off
    try { off = installReferenceFilter(service, { runtime }) } catch { return }
    if (typeof off !== 'function' || off === noop) return
    let released = false
    const release = () => {
      if (released) return
      released = true
      releases.delete(release)
      try { return off() } catch {}
    }
    releases.add(release)
    if (effectHost && typeof effectHost.effect === 'function') {
      try { effectHost.effect(() => release, 'model relay reference candidates') } catch {}
    }
  }

  if (ctx && typeof ctx.inject === 'function') {
    try {
      fiber = ctx.inject(['sessionReferenceResolver'], (subCtx) => {
        if (disposed) return
        try {
          let resolver
          try { resolver = subCtx.sessionReferenceResolver } catch {}
          if (!resolver) resolver = serviceOf(subCtx, 'sessionReferenceResolver')
          attach(resolver, subCtx)
        } catch {}
      })
      try { ready = Promise.resolve(fiber).then(() => undefined, () => undefined) } catch { ready = Promise.resolve() }
    } catch {
      fiber = null
    }
  }
  if (!fiber) {
    try { attach(serviceOf(ctx, 'sessionReferenceResolver'), ctx) } catch {}
  }

  async function dispose() {
    if (disposed) return
    disposed = true
    if (fiber && typeof fiber.dispose === 'function') {
      try { await fiber.dispose() } catch {}
    }
    fiber = null
    for (const release of [...releases]) {
      try { release() } catch {}
    }
    releases.clear()
  }

  return {
    ready,
    dispose,
    get installed() { return releases.size > 0 },
  }
}
