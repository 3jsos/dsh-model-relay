import test from 'node:test'
import assert from 'node:assert/strict'

import {
  createReferenceFilter,
  installReferenceFilter,
  listSubagentReferenceCandidates,
  SUBAGENT_CANDIDATE_LIMIT,
} from '../lib/reference-filter.js'

const SUBAGENT_IDS = ['sub-direct', 'sub-nested', 'sub-other', 'sub-noparent']
const NORMAL_ALPHA_IDS = ['normal-a', 'normal-b', 'normal-c']

function makeRecords() {
  return [
    { header: { id: 'self', origin: 'user' }, title: 'alpha self' },
    // parentSession alone is not subagent evidence: origin 'user' stays visible.
    { header: { id: 'normal-a', origin: 'user', parentSession: 'self' }, title: 'alpha normal A' },
    { header: { id: 'sub-direct', origin: 'subagent', parentSession: 'self' }, title: 'alpha direct' },
    { header: { id: 'sub-nested', origin: 'subagent', parentSession: 'sub-direct' }, title: 'alpha nested' },
    { header: { id: 'normal-b', origin: 'user' }, title: 'alpha normal B' },
    { header: { id: 'sub-other', origin: 'subagent', parentSession: 'other-root' }, title: 'alpha other' },
    { header: { id: 'normal-c', origin: 'user' }, title: 'alpha normal C' },
    { header: { id: 'sub-noparent', origin: 'subagent' }, title: 'alpha no parent' },
    { header: { id: 'legacy-normal', origin: 'user', parentSession: 'old-root' }, title: 'beta legacy' },
  ]
}

function makeAgent(managedPreset) {
  return { id: 'self', managedPreset }
}

function makeRuntime() {
  const calls = []
  return {
    calls,
    managedPresetFor(agent) {
      calls.push(agent)
      return agent && typeof agent.managedPreset === 'string' && agent.managedPreset ? agent.managedPreset : null
    },
  }
}

function toCandidate(record) {
  return {
    sessionId: record.header.id,
    label: record.title,
    displayTitle: record.title,
    cwd: '/workspace',
    sameWorkspace: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  }
}

function makeResolver({ records = makeRecords(), candidateLimit = 2, sessionQuery } = {}) {
  const originalCalls = []
  const originCalls = []
  const queryImpl = sessionQuery === undefined
    ? { async listSessions() { return records } }
    : sessionQuery
  const resolver = {
    config: { candidateLimit },
    ctx: {},
    async listCandidates(agent, query = '', limit = this.config.candidateLimit, signal) {
      originalCalls.push({ self: this, args: Array.from(arguments) })
      if (!Number.isSafeInteger(limit) || limit <= 0) {
        const error = new Error('candidate limit must be a positive safe integer')
        error.code = 'SESSION_REFERENCE_INVALID_REFERENCE'
        throw error
      }
      if (signal && signal.aborted) {
        const error = new Error('session reference candidate discovery was cancelled')
        error.code = 'SESSION_REFERENCE_CANCELLED'
        throw error
      }
      const needle = query ?? ''
      const rows = records
        .filter(record => !needle || record.title.includes(needle) || record.header.id.includes(needle))
        .filter(record => record.header.id !== agent.id)
        .slice(0, limit)
      this._lastResult = rows.map(toCandidate)
      return this._lastResult
    },
    async remoteExportCandidates(agent, query, signal) {
      const candidates = await this.listCandidates(agent, query, this.config.candidateLimit, signal)
      return candidates.map(candidate => ({
        ...candidate,
        mention: '@[' + (candidate.displayTitle ?? candidate.label) + ']',
      }))
    },
  }
  if (queryImpl) {
    resolver.ctx = {
      sessionQuery: {
        listSessions(signal) {
          originCalls.push(signal)
          return queryImpl.listSessions(signal)
        },
      },
    }
  }
  const original = resolver.listCandidates
  return { resolver, original, originalCalls, originCalls }
}

function idsOf(candidates) {
  return candidates.map(candidate => candidate.sessionId)
}

test('managed relay main modes remove direct, nested and other subagents', async (t) => {
  for (const preset of ['relay-quality', 'relay-fast', 'relay-review', 'relay-custom']) {
    await t.test(preset, async () => {
      const { resolver, original, originalCalls, originCalls } = makeResolver({ candidateLimit: 2 })
      const release = installReferenceFilter(resolver, { runtime: makeRuntime() })
      const agent = makeAgent(preset)
      try {
        const all = await resolver.listCandidates(agent, '', 20)
        assert.deepEqual(idsOf(all), [...NORMAL_ALPHA_IDS, 'legacy-normal'])
        for (const hidden of SUBAGENT_IDS) assert.equal(idsOf(all).includes(hidden), false)
        assert.equal(idsOf(all).includes(agent.id), false, 'self remains excluded')
        assert.equal(originalCalls[0].args[3], undefined)
        assert.equal(originCalls.length, 1, 'origin lookup follows the same signal')

        const controller = new AbortController()
        const page = await resolver.listCandidates(agent, 'alpha', 2, controller.signal)
        assert.deepEqual(idsOf(page), ['normal-a', 'normal-b'])
        assert.equal(page.length, 2)
        assert.equal(originalCalls[1].args[0], agent)
        assert.equal(originalCalls[1].args[1], 'alpha')
        assert.equal(originalCalls[1].args[2], 2)
        assert.equal(originalCalls[1].args[3], controller.signal)
        assert.ok(originalCalls.some(call => call.args[2] === 9), 'second page asks for the full known session count')
        assert.equal(originCalls[1], controller.signal, 'origin query receives the same signal')
        for (const hidden of SUBAGENT_IDS) assert.equal(idsOf(page).includes(hidden), false)
      } finally {
        release()
      }
      assert.equal(resolver.listCandidates, original)
    })
  }
})

test('non-relay agents and internal worker/critic presets delegate unchanged', async (t) => {
  for (const managedPreset of [undefined, null, '', 'relay-worker', 'relay-critic']) {
    await t.test(String(managedPreset), async () => {
      const { resolver, original, originalCalls, originCalls } = makeResolver({ candidateLimit: 2 })
      const release = installReferenceFilter(resolver, { runtime: makeRuntime() })
      const agent = makeAgent(managedPreset)
      const signal = new AbortController().signal
      try {
        const result = await resolver.listCandidates(agent, 'alpha', 2, signal)
        assert.equal(result, resolver._lastResult, 'result identity is preserved')
        assert.deepEqual(idsOf(result), ['normal-a', 'sub-direct'], 'unfiltered original page')
        assert.equal(originalCalls.length, 1)
        assert.equal(originalCalls[0].self, resolver)
        assert.equal(originalCalls[0].args.length, 4)
        assert.equal(originalCalls[0].args[0], agent)
        assert.equal(originalCalls[0].args[1], 'alpha')
        assert.equal(originalCalls[0].args[2], 2)
        assert.equal(originalCalls[0].args[3], signal)
        assert.equal(originCalls.length, 0, 'no extra service query for non-filtered agents')
      } finally {
        release()
      }
      assert.equal(resolver.listCandidates, original)
    })
  }

  await t.test('runtime lookup failure delegates unchanged', async () => {
    const { resolver, original, originalCalls, originCalls } = makeResolver({ candidateLimit: 2 })
    const release = installReferenceFilter(resolver, {
      runtime: { managedPresetFor() { throw new Error('lookup unavailable') } },
    })
    try {
      const result = await resolver.listCandidates(makeAgent('relay-quality'), 'alpha', 2)
      assert.deepEqual(idsOf(result), ['normal-a', 'sub-direct'])
      assert.equal(originalCalls.length, 1)
      assert.equal(originCalls.length, 0)
    } finally {
      release()
    }
    assert.equal(resolver.listCandidates, original)
  })

  await t.test('missing runtime delegates unchanged', async () => {
    const { resolver, original } = makeResolver({ candidateLimit: 2 })
    const release = installReferenceFilter(resolver, {})
    try {
      const result = await resolver.listCandidates(makeAgent('relay-quality'), 'alpha', 2)
      assert.deepEqual(idsOf(result), ['normal-a', 'sub-direct'])
    } finally {
      release()
    }
    assert.equal(resolver.listCandidates, original)
  })
})

test('ordinary candidates keep query, order, self exclusion and limit', async () => {
  const { resolver, originalCalls, originCalls } = makeResolver({ candidateLimit: 2 })
  const release = installReferenceFilter(resolver, { runtime: makeRuntime() })
  try {
    const firstOnly = await resolver.listCandidates(makeAgent('relay-quality'), 'alpha', 1)
    assert.deepEqual(idsOf(firstOnly), ['normal-a'])
    assert.equal(originalCalls.length, 1, 'no refill when the first page already satisfies the limit')

    const full = await resolver.listCandidates(makeAgent('relay-quality'), 'alpha', 10)
    assert.deepEqual(idsOf(full), NORMAL_ALPHA_IDS)
    assert.equal(idsOf(full).includes('self'), false)
    assert.equal(originalCalls[1].args[2], 10)

    const legacy = await resolver.listCandidates(makeAgent('relay-quality'), 'beta', 10)
    assert.deepEqual(idsOf(legacy), ['legacy-normal'], 'parentSession without subagent origin is ordinary')
    assert.ok(originCalls.length >= 3)
  } finally {
    release()
  }
})

test('Remote candidates face calls this.listCandidates through the wrapper', async () => {
  const { resolver, original, originCalls } = makeResolver({ candidateLimit: 2 })
  const release = installReferenceFilter(resolver, { runtime: makeRuntime() })
  const agent = makeAgent('relay-quality')
  try {
    const remote = await resolver.remoteExportCandidates(agent, '', undefined)
    assert.deepEqual(idsOf(remote), ['normal-a', 'normal-b'])
    assert.deepEqual(remote.map(candidate => candidate.mention), ['@[alpha normal A]', '@[alpha normal B]'])
    assert.equal(originCalls.length, 1)
    for (const hidden of SUBAGENT_IDS) assert.equal(idsOf(remote).includes(hidden), false)
  } finally {
    release()
  }
  assert.equal(resolver.listCandidates, original)
  const restored = await resolver.remoteExportCandidates(agent, '', undefined)
  assert.deepEqual(idsOf(restored), ['normal-a', 'sub-direct'])
})

test('origin query failures fail open without throwing or leaking details', async (t) => {
  const cases = [
    ['sync throw', { listSessions() { throw new Error('secret /private/profile path') } }],
    ['async reject', { async listSessions() { throw new Error('secret /private/profile path') } }],
    ['non-array result', { async listSessions() { return { records: 'unexpected' } } }],
  ]
  for (const [label, sessionQuery] of cases) {
    await t.test(label, async () => {
      const { resolver, originalCalls, originCalls } = makeResolver({ candidateLimit: 4, sessionQuery })
      const release = installReferenceFilter(resolver, { runtime: makeRuntime() })
      try {
        const result = await resolver.listCandidates(makeAgent('relay-quality'), 'alpha', 4)
        assert.deepEqual(idsOf(result), ['normal-a', 'sub-direct', 'sub-nested', 'normal-b'])
        assert.ok(idsOf(result).includes('normal-a') && idsOf(result).includes('normal-b'))
        assert.equal(originalCalls.length, 1)
        assert.equal(originCalls.length, 1)
        assert.equal(JSON.stringify(result).includes('/private/profile'), false)
      } finally {
        release()
      }
    })
  }

  await t.test('missing sessionQuery service', async () => {
    const { resolver, originalCalls } = makeResolver({ candidateLimit: 4 })
    resolver.ctx = {}
    const release = installReferenceFilter(resolver, { runtime: makeRuntime() })
    try {
      const result = await resolver.listCandidates(makeAgent('relay-quality'), 'alpha', 4)
      assert.deepEqual(idsOf(result), ['normal-a', 'sub-direct', 'sub-nested', 'normal-b'])
      assert.equal(originalCalls.length, 1)
    } finally {
      release()
    }
  })
})

test('candidate errors propagate unchanged', async () => {
  const { resolver } = makeResolver({ candidateLimit: 2 })
  const release = installReferenceFilter(resolver, { runtime: makeRuntime() })
  try {
    await assert.rejects(
      () => resolver.listCandidates(makeAgent('relay-quality'), 'alpha', 0),
      error => error.code === 'SESSION_REFERENCE_INVALID_REFERENCE',
    )
  } finally {
    release()
  }
})

test('AbortSignal cancels before and during origin lookup', async (t) => {
  await t.test('pre-aborted signal keeps original cancellation error', async () => {
    const { resolver, originalCalls, originCalls } = makeResolver({ candidateLimit: 2 })
    const release = installReferenceFilter(resolver, { runtime: makeRuntime() })
    const controller = new AbortController()
    controller.abort(new Error('stop before start'))
    try {
      await assert.rejects(
        () => resolver.listCandidates(makeAgent('relay-quality'), 'alpha', 2, controller.signal),
        error => error && error.code === 'SESSION_REFERENCE_CANCELLED',
      )
      assert.equal(originalCalls.length, 1)
      assert.equal(originalCalls[0].args[3], controller.signal)
      assert.equal(originCalls.length, 0)
    } finally {
      release()
    }
  })

  await t.test('abort during a pending origin lookup rejects with the abort reason', async () => {
    let resolveRecords
    const pending = new Promise(resolve => { resolveRecords = resolve })
    const { resolver, originCalls } = makeResolver({
      candidateLimit: 2,
      sessionQuery: { listSessions() { return pending } },
    })
    const release = installReferenceFilter(resolver, { runtime: makeRuntime() })
    const controller = new AbortController()
    const reason = new Error('caller cancelled')
    try {
      const call = resolver.listCandidates(makeAgent('relay-quality'), 'alpha', 2, controller.signal)
      await Promise.resolve()
      assert.equal(originCalls.length, 1)
      assert.equal(originCalls[0], controller.signal)
      controller.abort(reason)
      await assert.rejects(() => call, error => error === reason)
      resolveRecords(makeRecords())
    } finally {
      release()
    }
  })
})

test('install/uninstall is idempotent and restores prototype methods', async () => {
  class PrototypeResolver {
    constructor() {
      this.config = { candidateLimit: 2 }
      this._records = makeRecords()
      this._lastResult = null
      const records = this._records
      this.ctx = { sessionQuery: { async listSessions() { return records } } }
    }
    async listCandidates(agent, query = '', limit = this.config.candidateLimit, signal) {
      void signal
      const needle = query ?? ''
      this._lastResult = this._records
        .filter(record => !needle || record.title.includes(needle) || record.header.id.includes(needle))
        .filter(record => record.header.id !== agent.id)
        .slice(0, limit)
        .map(toCandidate)
      return this._lastResult
    }
  }
  const resolver = new PrototypeResolver()
  const protoMethod = PrototypeResolver.prototype.listCandidates
  const runtime = makeRuntime()
  const agent = makeAgent('relay-quality')

  const release1 = installReferenceFilter(resolver, { runtime })
  assert.equal(Object.hasOwn(resolver, 'listCandidates'), true)
  assert.notEqual(resolver.listCandidates, protoMethod)
  const release2 = installReferenceFilter(resolver, { runtime })
  const viaTwoInstalls = await resolver.listCandidates(agent, 'alpha', 2)
  assert.deepEqual(idsOf(viaTwoInstalls), ['normal-a', 'normal-b'], 'only one wrapper is active')
  assert.equal(resolver.ctx.sessionQuery.listSessions !== undefined, true)

  release1()
  release1()
  assert.notEqual(resolver.listCandidates, protoMethod)
  assert.deepEqual(idsOf(await resolver.listCandidates(agent, 'alpha', 2)), ['normal-a', 'normal-b'])

  release2()
  release2()
  assert.equal(Object.hasOwn(resolver, 'listCandidates'), false)
  assert.equal(resolver.listCandidates, protoMethod)
  assert.deepEqual(Object.getOwnPropertySymbols(resolver), [])

  const release3 = installReferenceFilter(resolver, { runtime })
  assert.deepEqual(idsOf(await resolver.listCandidates(agent, '', 20)), [...NORMAL_ALPHA_IDS, 'legacy-normal'])
  release3()
  assert.equal(resolver.listCandidates, protoMethod)

  assert.equal(typeof installReferenceFilter(null), 'function')
  assert.equal(typeof installReferenceFilter({}), 'function')
})

test('wrapper recognition survives fresh method proxies like Cordis service reads', async () => {
  const { resolver: raw, original: rawOriginal, originalCalls, originCalls } = makeResolver({ candidateLimit: 2 })
  const proxied = new Proxy(raw, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver)
      if (prop === 'listCandidates' && typeof value === 'function') {
        return new Proxy(value, { apply: (fn, thisArg, args) => Reflect.apply(fn, thisArg, args) })
      }
      return value
    },
    set(target, prop, value) { return Reflect.set(target, prop, value) },
    deleteProperty(target, prop) { return Reflect.deleteProperty(target, prop) },
  })
  const runtime = makeRuntime()
  const agent = makeAgent('relay-quality')
  const release1 = installReferenceFilter(proxied, { runtime })
  const release2 = installReferenceFilter(proxied, { runtime })
  try {
    assert.deepEqual(idsOf(await proxied.listCandidates(agent, 'alpha', 2)), ['normal-a', 'normal-b'])
    assert.equal(originalCalls.length, 2, 'first page plus one expanded page, never a double wrapper')
    assert.equal(originCalls.length, 1, 'no duplicate origin lookup from nested wrappers')
  } finally {
    release1()
    release1()
  }
  assert.deepEqual(idsOf(await proxied.listCandidates(agent, 'alpha', 2)), ['normal-a', 'normal-b'])
  release2()
  release2()
  assert.equal(raw.listCandidates, rawOriginal)
  assert.deepEqual(idsOf(await proxied.listCandidates(agent, 'alpha', 2)), ['normal-a', 'sub-direct'])
})

test('dispose restores an original own method and createReferenceFilter follows lifecycle', async () => {
  const { resolver, original } = makeResolver({ candidateLimit: 2 })
  const runtime = makeRuntime()
  const agent = makeAgent('relay-quality')
  let cleanups = []
  let fiberDisposed = false
  const subCtx = {
    sessionReferenceResolver: resolver,
    effect(fn) {
      const off = fn()
      cleanups.push(off)
      return () => {
        const index = cleanups.indexOf(off)
        if (index >= 0) cleanups.splice(index, 1)
        return off()
      }
    },
  }
  const ctx = {
    inject(deps, callback) {
      assert.deepEqual(deps, ['sessionReferenceResolver'])
      callback(subCtx)
      return {
        async dispose() {
          if (fiberDisposed) return
          fiberDisposed = true
          for (const off of cleanups.reverse()) await off()
          cleanups = []
        },
      }
    },
  }
  const controller = createReferenceFilter(ctx, { runtime })
  await controller.ready
  assert.equal(controller.installed, true)
  assert.notEqual(resolver.listCandidates, original)
  assert.deepEqual(idsOf(await resolver.listCandidates(agent, 'alpha', 2)), ['normal-a', 'normal-b'])

  await controller.dispose()
  await controller.dispose()
  assert.equal(resolver.listCandidates, original)
  assert.equal(controller.installed, false)
  assert.equal(fiberDisposed, true)

  // Without ctx.inject (as in several host test fakes), missing resolver is harmless.
  const fallback = createReferenceFilter({ get() { return undefined }, effect() {} }, { runtime })
  await fallback.ready
  assert.equal(fallback.installed, false)
  await fallback.dispose()
})

function referenceCtx(resolver) {
  return { get(name) { return name === 'sessionReferenceResolver' ? resolver : undefined } }
}

function canonicalMention(sessionId, label) {
  const escaped = label.replace(/[\\\]]/g, match => '\\' + match)
  return '@[' + escaped + '](dsh-session:' + Buffer.from(JSON.stringify(sessionId), 'utf8').toString('base64url') + ')'
}

test('subagent candidate helper bypasses the wrapper, returns only durable subagents, and keeps canonical mentions', async () => {
  const { resolver, original, originalCalls, originCalls } = makeResolver({ candidateLimit: 2 })
  const release = installReferenceFilter(resolver, { runtime: makeRuntime() })
  const ctx = referenceCtx(resolver)
  const agent = makeAgent('relay-quality')
  try {
    const rows = await listSubagentReferenceCandidates(ctx, agent, '', 20)
    assert.deepEqual(idsOf(rows), SUBAGENT_IDS)
    assert.equal(idsOf(rows).includes(agent.id), false, 'the requesting agent remains excluded by the original list')
    assert.equal(originalCalls.length, 1, 'the helper calls the un-wrapped list once, without the filter refill path')
    assert.equal(originalCalls[0].self, resolver)
    assert.equal(originalCalls[0].args[0], agent)
    assert.equal(originalCalls[0].args[1], '')
    assert.equal(originalCalls[0].args[2], 20)
    assert.equal(originCalls.length, 1)
    assert.equal(rows[0].mention, canonicalMention('sub-direct', 'alpha direct'))
    assert.equal(rows[0].displayTitle, 'alpha direct')
    assert.equal(rows[0].label, 'alpha direct')
    assert.equal(rows[0].sameWorkspace, true)
    assert.equal(rows[0].cwd, '/workspace')

    const filtered = await listSubagentReferenceCandidates(ctx, agent, 'alpha', 2)
    assert.deepEqual(idsOf(filtered), ['sub-direct'], 'query and limit stay those of the original resolver')
    assert.equal(originalCalls.at(-1).args[1], 'alpha')
    assert.equal(originalCalls.at(-1).args[2], 2)

    const none = await listSubagentReferenceCandidates(ctx, agent, 'beta', 20)
    assert.deepEqual(none, [], 'ordinary sessions (even with parentSession) never enter the subagent menu')

    await listSubagentReferenceCandidates(ctx, agent)
    assert.equal(originalCalls.at(-1).args[2], SUBAGENT_CANDIDATE_LIMIT, 'empty query asks for every known subagent by default')
  } finally {
    release()
  }
  assert.equal(resolver.listCandidates, original)
})

test('subagent candidate helper works without a wrapper and escapes labels in canonical mentions', async () => {
  const records = [
    { header: { id: 'self', origin: 'user' }, title: 'root' },
    { header: { id: 'sub-x', origin: 'subagent', parentSession: 'self' }, title: 'alpha ]\\ title' },
    { header: { id: 'normal-x', origin: 'user' }, title: 'alpha normal' },
  ]
  const { resolver } = makeResolver({ records, candidateLimit: 4 })
  const rows = await listSubagentReferenceCandidates(referenceCtx(resolver), makeAgent('relay-quality'), 'alpha', 10)
  assert.deepEqual(idsOf(rows), ['sub-x'])
  assert.equal(rows[0].mention, canonicalMention('sub-x', 'alpha ]\\ title'))
})

test('subagent candidate helper reports nothing on unavailable, invalid, failed or aborted reads', async () => {
  const { resolver } = makeResolver({ candidateLimit: 4 })
  assert.deepEqual(await listSubagentReferenceCandidates({ get() { return undefined } }, makeAgent('relay-quality'), '', 5), [])
  assert.deepEqual(await listSubagentReferenceCandidates(referenceCtx(resolver), null, '', 5), [])
  assert.deepEqual(await listSubagentReferenceCandidates(referenceCtx(resolver), undefined, '', 5), [])
  const badQuery = await listSubagentReferenceCandidates(referenceCtx(resolver), makeAgent('relay-quality'), 42, 20)
  assert.deepEqual(idsOf(badQuery), SUBAGENT_IDS, 'a non-string query behaves like an empty query')

  const failOrigin = makeResolver({ candidateLimit: 4, sessionQuery: { async listSessions() { throw new Error('origin unavailable') } } })
  assert.deepEqual(await listSubagentReferenceCandidates(referenceCtx(failOrigin.resolver), makeAgent('relay-quality'), '', 5), [], 'without durable origin evidence no session is labeled as a subagent')

  const controller = new AbortController()
  controller.abort()
  await assert.rejects(
    () => listSubagentReferenceCandidates(referenceCtx(resolver), makeAgent('relay-quality'), '', 5, controller.signal),
    error => error && (error.name === 'AbortError' || error.code === 'SESSION_REFERENCE_CANCELLED'),
  )
})
