import test from 'node:test'
import assert from 'node:assert/strict'

import { directory, probe, validate } from '../lib/providers.js'
import { Notice } from '../lib/store.js'

function makeCtx({ providers = ['p-a', 'p-b'], catalogs = { 'p-a': [{ id: 'm1' }], 'p-b': [{ id: 'm3' }] } } = {}) {
  const calls = { listModels: [], resolve: [], streamed: null }
  const ctx = {
    get() { return undefined },
    llm: {
      listProviders: () => providers.map(id => ({ id })),
      listConfigurableProviders: () => [],
      listModels: async provider => { calls.listModels.push(provider); return catalogs[provider] },
      resolveCallConfig: async (route) => {
        calls.resolve.push({ ...route })
        if (route.provider === 'p-b' && route.model === 'm3' && route.reasoningEffort === 'high') return { ...route, reasoningEffort: 'low' }
        return { ...route }
      },
      async *stream(request) {
        calls.streamed = request
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
  }
  return { ctx, calls }
}

test('providers.validate checks every candidate in every alias, caches catalogs, and labels problems without leaking values', async () => {
  const { ctx, calls } = makeCtx()
  const config = {
    models: {
      good: {
        candidates: [
          { provider: 'p-a', model: 'm1', reasoningEffort: 'low', tier: 1, price: 0.1 },
          { provider: 'p-b', model: 'm3', reasoningEffort: 'low', tier: 2, price: 0.2 },
        ],
      },
      mixed: {
        candidates: [
          { provider: 'p-missing', model: 'SECRET_MODEL_ONE', reasoningEffort: 'high', tier: 3, price: 0.3 },
          { provider: 'p-a', model: 'not-in-catalog', reasoningEffort: 'high', tier: 3, price: 0.4 },
          { provider: 'p-b', model: 'm3', reasoningEffort: 'high', tier: 3, price: 0.5 },
        ],
      },
      legacy: { provider: 'p-a', model: 'm1', reasoningEffort: 'low' },
    },
  }
  const problems = await validate(ctx, config)
  assert.deepEqual(problems, [
    '模型 #2 候选 #1 的提供商未注册',
    '模型 #2 候选 #2 不在可用模型目录，请核对登录、密钥和模型 ID',
    '模型 #2 候选 #3 的模型或推理强度无法按原配置生效',
  ])
  const text = problems.join(' ')
  for (const secret of ['p-missing', 'SECRET_MODEL_ONE', 'not-in-catalog', 'p-b', 'm3']) {
    assert.equal(text.includes(secret), false, 'problem labels must not expose configured values: ' + secret)
  }
  assert.equal(calls.listModels.filter(provider => provider === 'p-a').length, 1, 'provider catalog is cached across aliases/candidates')
  assert.equal(calls.listModels.filter(provider => provider === 'p-b').length, 1)
  assert.equal(calls.resolve.length, 4, 'resolveCallConfig is called for every valid candidate/legacy route whose provider/model is in the catalog')
  assert.deepEqual(calls.resolve.map(route => [route.provider, route.model, route.reasoningEffort]), [
    ['p-a', 'm1', 'low'],
    ['p-b', 'm3', 'low'],
    ['p-b', 'm3', 'high'],
    ['p-a', 'm1', 'low'],
  ], 'only selection fields are passed to resolveCallConfig, not tier/price/peakAware')

  // All candidates valid: every candidate is checked, not only the first.
  const ok = { models: { aliases: { candidates: [
    { provider: 'p-a', model: 'm1', reasoningEffort: 'low' },
    { provider: 'p-b', model: 'm3', reasoningEffort: 'low' },
  ] } } }
  assert.deepEqual(await validate(ctx, ok), [])
  assert.equal(calls.resolve.length, 6, 'good alias checks both candidates')

  // A legacy shorthand alias still validates as one route.
  assert.deepEqual(await validate(ctx, { models: { legacy: { provider: 'p-a', model: 'm1' } } }), [])
  const missing = await validate(ctx, { models: { badLegacy: { provider: 'p-missing', model: 'x' } } })
  assert.deepEqual(missing, ['模型 #1 的提供商未注册'])
})

test('providers.directory includes providers used by any candidate and probe sanitizes a selected candidate route', async () => {
  const { ctx, calls } = makeCtx({ providers: ['p-a'] })
  const list = await directory(ctx, { models: {
    one: { candidates: [{ provider: 'p-a', model: 'm1' }, { provider: 'p-b', model: 'm3', tier: 2, price: 0.4 }] },
    two: { provider: 'p-c', model: 'm9' },
  } })
  assert.deepEqual(list.map(item => item.id).sort(), ['p-a', 'p-b', 'p-c'])
  assert.equal(list.find(item => item.id === 'p-a').registered, true)
  assert.equal(list.find(item => item.id === 'p-b').registered, false)

  const result = await probe(ctx, { provider: 'p-a', model: 'm1', reasoningEffort: 'high', tier: 2, price: 0.5, peakAware: true }, new AbortController().signal)
  assert.ok(Number.isFinite(result.ms) && result.ms >= 0)
  assert.deepEqual(Object.keys(calls.streamed).filter(key => ['provider', 'model', 'reasoningEffort'].includes(key)).sort(), ['model', 'provider', 'reasoningEffort'])
  assert.equal(calls.streamed.tier, undefined)
  assert.equal(calls.streamed.price, undefined)
  assert.equal(calls.streamed.peakAware, undefined)
  assert.equal(calls.resolve.at(-1).provider, 'p-a', 'probe validates the sanitized route')

  await assert.rejects(() => probe(ctx, { provider: 'p-missing', model: 'SECRET_PROBE_MODEL' }, new AbortController().signal), error => {
    assert.ok(error instanceof Notice)
    assert.ok(error.message.includes('模型 #1 的提供商未注册'))
    assert.equal(error.message.includes('p-missing'), false)
    assert.equal(error.message.includes('SECRET_PROBE_MODEL'), false)
    return true
  })
})
