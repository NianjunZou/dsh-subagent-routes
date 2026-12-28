import assert from 'node:assert/strict'
import test from 'node:test'

import { apply, catalog } from '../src/host/index.js'

const OPENAI_COMPAT_MODELS = [
  { id: 'DeepSeek-V3.2-Chat', name: 'DeepSeek-V3.2' },
  { id: 'GLM-4.5-Flash', name: 'GLM-4.5-Flash' },
  { id: 'Grok-4', name: 'Grok-4' },
]
const ANTHROPIC_MODELS = [
  { id: 'claude-opus-4-5', name: 'Opus 4.5' },
]

function setup() {
  const models = new Map([
    ['openai-compat', [...OPENAI_COMPAT_MODELS]],
    ['anthropic', [...ANTHROPIC_MODELS]],
    ['broken', null],
    ['acp-antigravity-acp', [
      { id: 'dsh-acp:current-config', name: 'Agent 当前配置' },
      { id: 'dsh-acp:model:gemini-3-pro', name: 'Gemini 3 Pro' },
    ]],
  ])
  const llm = {
    listProviders: () => [
      { id: 'openai-compat', name: 'OpenAI Compatible' },
      { id: 'anthropic', name: 'Anthropic' },
      { id: 'broken', name: 'Broken provider' },
      { id: 'acp-antigravity-acp', name: 'Google Antigravity' },
    ],
    listModels: async (provider) => {
      const value = models.get(provider)
      if (value === null) throw new Error('catalog unavailable')
      return value ?? []
    },
    resolveModelInfo: async (provider, model) => ({
      id: model,
      provider,
      name: `${model}-name`,
      reasoning: { defaultEffort: 'high', efforts: [{ id: 'off' }, { id: 'high' }, { id: 'max' }] },
    }),
  }
  const allowedModels = [
    { provider: 'openai-compat', model: 'DeepSeek-V3.2-Chat' },
    { provider: 'openai-compat', model: 'GLM-4.5-Flash' },
    { provider: 'openai-compat', model: 'Grok-4' },
    { provider: 'anthropic', model: 'claude-opus-4-5' },
    { provider: 'acp-antigravity-acp', model: 'dsh-acp:current-config' },
    { provider: 'acp-antigravity-acp', model: 'dsh-acp:model:gemini-3-pro' },
  ]
  const registered = []
  const ctx = {
    tools: { register: (definition) => registered.push(definition) },
    get: (name) => (name === 'llm' ? llm : name === 'subagentModelSelection' ? { allowedRoutes: () => allowedModels } : undefined),
  }
  return { ctx, registered, models }
}

async function load() {
  const { ctx, registered, models } = setup()
  await apply(ctx)
  assert.deepEqual(registered.map(({ name }) => name), ['delegate_with_choice'], 'catalog stays code-only')
  const call = (args) => catalog(ctx, args, { agent: { session: { id: 'old-session' } }, signal: undefined })
  return { call, models }
}

test('no arguments lists providers straight from the live catalog, without a Session policy', async () => {
  const { call } = await load()
  const text = await call({})
  assert.match(text, /openai-compat — OpenAI Compatible/)
  assert.match(text, /anthropic — Anthropic/)
  assert.doesNotMatch(text, /broken/)
  assert.doesNotMatch(text, /动态派发|delegate_with_choice|每次调用实时读取/)
})

test('empty strings behave exactly like omitted fields', async () => {
  const { call } = await load()
  const text = await call({ provider: '', model: '' })
  assert.match(text, /openai-compat/)
  assert.doesNotMatch(text, /must be non-empty/)
})

test('provider alone lists the models currently advertised by the Host', async () => {
  const { call } = await load()
  const text = await call({ provider: 'openai-compat', model: '' })
  assert.match(text, /openai-compat\/DeepSeek-V3\.2-Chat/)
  assert.match(text, /openai-compat\/GLM-4\.5-Flash/)
  assert.match(text, /openai-compat\/Grok-4/)
})

test('an unknown provider is not included in the allowed catalog', async () => {
  const { call } = await load()
  const text = await call({ provider: 'nope' })
  assert.match(text, /当前没有允许且可用的模型/)
  assert.doesNotMatch(text, /openai-compat|anthropic/)
})

test('a provider with no usable allowed models shows no matches', async () => {
  const { call } = await load()
  const text = await call({ provider: 'broken' })
  assert.match(text, /当前没有允许且可用的模型/)
})

test('an exact pair answers with the live model name and its reasoning efforts', async () => {
  const { call } = await load()
  const text = await call({ provider: 'anthropic', model: 'claude-opus-4-5' })
  assert.match(text, /anthropic\/claude-opus-4-5/)
  assert.match(text, /档位：off, high \(默认\), max/)
  assert.doesNotMatch(text, /reasoning_effort 可选/)
})

test('a missing exact model answers without dumping the provider catalog', async () => {
  const { call } = await load()
  const text = await call({ provider: 'anthropic', model: 'claude-opus-9' })
  assert.match(text, /未找到 anthropic\/claude-opus-9/)
  assert.doesNotMatch(text, /claude-opus-4-5/)
})

test('a model without a provider explains the shape instead of guessing', async () => {
  const { call } = await load()
  const text = await call({ model: 'claude-opus-4-5' })
  assert.match(text, /需同时给 `provider`/)
})

test('a fuzzy human name resolves to exact routes from the live catalog', async () => {
  const { call } = await load()
  const opus = await call({ query: 'Opus 4.5' })
  assert.match(opus, /anthropic\/claude-opus-4-5/)
  const dsf = await call({ query: 'dsf 3.2' })
  assert.match(dsf, /openai-compat\/DeepSeek-V3\.2-Chat/)
})

test('a name that matches nothing lists the current routes instead of a wrong match', async () => {
  const { call } = await load()
  const text = await call({ query: 'totally unrelated name' })
  assert.match(text, /未找到匹配/)
  assert.doesNotMatch(text, /claude-opus-4-5/)
})

test('a model newly listed by the Host stays hidden unless its native grant is saved', async () => {
  const { call, models } = await load()
  models.get('openai-compat').push({ id: 'GLM-4.6', name: 'GLM-4.6' })
  const after = await call({ provider: 'openai-compat' })
  assert.doesNotMatch(after, /GLM-4\.6/)
  const resolved = await call({ query: 'glm 4.6' })
  assert.equal(resolved, '未找到匹配。')
})

test('a model removed from the Host catalog disappears on the next call', async () => {
  const { call, models } = await load()
  assert.match(await call({ provider: 'openai-compat' }), /Grok-4/)
  models.get('openai-compat').splice(2, 1)
  const after = await call({ provider: 'openai-compat' })
  assert.doesNotMatch(after, /Grok-4/)
})

test('one failing provider catalog does not hide the other providers', async () => {
  const { call } = await load()
  const text = await call({ query: 'opus' })
  assert.match(text, /claude-opus-4-5/)
})

test('an ACP provider is part of the live catalog and its agent name finds its models', async () => {
  const { call } = await load()
  const byProvider = await call({ provider: 'acp-antigravity-acp' })
  assert.match(byProvider, /acp-antigravity-acp\/dsh-acp:current-config — Agent 当前配置/)
  assert.match(byProvider, /acp-antigravity-acp\/dsh-acp:model:gemini-3-pro — Gemini 3 Pro/)
  const byAgent = await call({ query: 'antigravity' })
  assert.match(byAgent, /acp-antigravity-acp\/dsh-acp:current-config/)
  assert.match(byAgent, /acp-antigravity-acp\/dsh-acp:model:gemini-3-pro/)
  assert.doesNotMatch(byAgent, /openai-compat\/DeepSeek/)
})

test('a provider-scoped fuzzy query narrows to that ACP agent', async () => {
  const { call } = await load()
  const text = await call({ provider: 'acp-antigravity-acp', query: 'gemini' })
  assert.doesNotMatch(text, /命中|匹配 \d\./)
  assert.match(text, /acp-antigravity-acp\/dsh-acp:model:gemini-3-pro/)
})

test('a provider-scoped query with no match returns only the miss', async () => {
  const { call } = await load()
  const text = await call({ provider: 'acp-antigravity-acp', query: 'totally unrelated' })
  assert.match(text, /未找到匹配/)
  assert.doesNotMatch(text, /dsh-acp:current-config/)
})
