import assert from 'node:assert/strict'
import test from 'node:test'

import * as plugin from '../src/host/index.js'
import { apply } from '../src/host/index.js'
import { DELEGATE_TOOL, delegateWithChoice } from '../src/host/delegate.js'

const OPENAI_COMPAT_MODELS = [
  { id: 'DeepSeek-V3.2-Chat', name: 'DeepSeek-V3.2' },
  { id: 'GLM-4.5-Flash', name: 'GLM-4.5-Flash' },
]
const ANTHROPIC_MODELS = [
  { id: 'claude-opus-4-5', name: 'Opus 4.5' },
]

/** Build a fake Host with a live model catalog and captured native activations. */
function setup({
  withSubagent = true, withSubagents = true, withEfforts = true, withLlm = true, stalePolicy,
  allowedModels = [{ provider: 'anthropic', ...ANTHROPIC_MODELS[0] }], selectionEnabled = true, allowlistRef,
} = {}) {
  const providedSettings = typeof allowedModels === 'function' ? allowedModels : undefined
  const nativeAllowed = Array.isArray(allowedModels)
    ? allowedModels.map((entry) => ({ provider: entry.provider, model: entry.id ?? entry.model }))
    : []
  const calls = { subagent: [], dynamic: [], preflight: [] }
  const models = new Map([
    ['openai-compat', [...OPENAI_COMPAT_MODELS]],
    ['anthropic', [...ANTHROPIC_MODELS]],
    ['acp-antigravity-acp', [
      { id: 'dsh-acp:current-config', name: 'Agent 当前配置' },
      { id: 'dsh-acp:model:gemini-3-pro', name: 'Gemini 3 Pro' },
    ]],
  ])
  const llm = {
    listProviders: () => [
      { id: 'openai-compat', name: 'OpenAI Compatible' },
      { id: 'anthropic', name: 'Anthropic' },
      { id: 'acp-antigravity-acp', name: 'Google Antigravity' },
    ],
    listModels: async (provider) => models.get(provider) ?? [],
    resolveModelInfo: async (_provider, model) => ({
      id: model,
      name: model,
      ...withEfforts ? { reasoning: { defaultEffort: 'high', efforts: [{ id: 'high' }, { id: 'low' }, { id: 'max' }] } } : {},
    }),
    resolveCallConfig: async (config) => {
      calls.preflight.push(config)
      return config
    },
  }
  const services = new Map()
  services.set('subagentModelSelection', {
    allowedRoutes: () => selectionEnabled
      ? (allowlistRef ? allowlistRef.get() : typeof providedSettings === 'function' ? providedSettings() : nativeAllowed)
      : undefined,
  })
  if (withLlm) services.set('llm', llm)
  if (stalePolicy !== undefined) services.set('sessionProjections', { stateOf: () => stalePolicy })
  if (withSubagents) {
    services.set('subagents', {
      resolveMaxDepth: () => 1,
      startActivation: async (spec) => {
        calls.dynamic.push(spec)
        return { name: spec.name ?? 'dynamic-agent-1' }
      },
    })
  }
  const registered = []
  const tools = {
    register: (definition) => registered.push(definition),
    get: (name) => (name === 'subagent' && withSubagent
      ? {
        execute: async (args) => {
          calls.subagent.push(args)
          return `started subagent for ${args.provider}/${args.model}`
        },
      }
      : undefined),
  }
  return { ctx: { tools, get: (name) => services.get(name) }, registered, calls, models }
}

async function load(options = {}) {
  const { ctx, registered, calls, models } = setup(options)
  await apply(ctx)
  assert.equal(registered.length, 1, 'v1 registers exactly one model-facing tool')
  const definition = registered[0]
  assert.equal(definition.name, DELEGATE_TOOL)
  const exec = { agent: { id: 'mock-parent', session: { id: 'old-session' } }, signal: new AbortController().signal }
  const call = (args) => definition.execute(args, exec)
  return { definition, call, calls, models, ctx, registered }
}

test('v1 removes plugin config, its client, the listing tool and legacy argument', async () => {
  assert.equal('Config' in plugin, false)
  assert.equal('TOOL_NAME' in plugin, false)
  assert.equal('setting' in plugin, false)
  const { definition } = await load()
  assert.deepEqual(Object.keys(definition.parameters.properties), [
    'description', 'prompt', 'name', 'query', 'provider', 'model', 'reasoning_effort',
  ])
})

test('no model inherits through native subagent without needing llm or a question', async () => {
  const { call, calls } = await load({ withLlm: false })
  const text = await call({ description: 'work', prompt: 'do it' })
  assert.match(text, /started subagent/)
  assert.equal(calls.subagent.length, 1)
  assert.equal(calls.subagent[0].provider, undefined)
  assert.equal(calls.dynamic.length, 0)
})

test('default inherit also works when the managed subagent service is absent', async () => {
  const { call, calls } = await load({ withLlm: false, withSubagents: false })
  await call({ description: 'work', prompt: 'do it' })
  assert.equal(calls.subagent.length, 1)
  assert.equal(calls.dynamic.length, 0)
})

test('a named model + effort dispatches through managed activation', async () => {
  const { call, calls } = await load({ allowedModels: [{ provider: 'anthropic', ...ANTHROPIC_MODELS[0] }] })
  const text = await call({
    description: 'review', prompt: 'read it',
    provider: 'anthropic', model: 'claude-opus-4-5', reasoning_effort: 'max',
  })
  assert.match(text, /started subagent.*anthropic\/claude-opus-4-5, effort=max/)
  assert.deepEqual(calls.preflight, [{
    provider: 'anthropic', model: 'claude-opus-4-5', reasoningEffort: 'max',
  }])
  const spec = calls.dynamic[0]
  assert.equal(spec.agentOptions.provider, 'anthropic')
  assert.equal(spec.agentOptions.model, 'claude-opus-4-5')
  assert.equal(spec.agentOptions.reasoningEffort, 'max')
  assert.equal(spec.delivery, 'parent')
  assert.equal(spec.label, 'review')
  assert.equal(calls.subagent.length, 0)
})

test('a fuzzy query resolves against the live catalog and dispatches in one call', async () => {
  const { call, calls } = await load({ allowedModels: [{ provider: 'anthropic', ...ANTHROPIC_MODELS[0] }] })
  const text = await call({ description: 'review', prompt: 'read it', query: 'Opus 4.5', reasoning_effort: 'max' })
  assert.match(text, /started subagent/)
  assert.equal(calls.dynamic[0].agentOptions.provider, 'anthropic')
  assert.equal(calls.dynamic[0].agentOptions.model, 'claude-opus-4-5')
  assert.equal(calls.dynamic[0].agentOptions.reasoningEffort, 'max')
})

test('a fuzzy route without an effort dispatches with the model default in one call', async () => {
  const { call, calls } = await load({
    withEfforts: false, allowedModels: [{ provider: 'openai-compat', ...OPENAI_COMPAT_MODELS[0] }],
  })
  const text = await call({ description: 'review', prompt: 'read it', query: 'dsf' })
  assert.match(text, /started subagent .*openai-compat\/DeepSeek-V3\.2-Chat/)
  assert.equal(calls.dynamic[0].agentOptions.reasoningEffort, undefined)
  assert.equal(calls.preflight[0].reasoningEffort, undefined)
})

test('an explicit route with no effort also uses the model default', async () => {
  const { call, calls } = await load({ allowedModels: [{ provider: 'openai-compat', ...OPENAI_COMPAT_MODELS[1] }] })
  await call({ description: 'work', prompt: 'do it', provider: 'openai-compat', model: 'GLM-4.5-Flash' })
  assert.equal(calls.dynamic[0].agentOptions.reasoningEffort, undefined)
})

test('query is dispatched through the live catalog, not a stale session policy', async () => {
  const stale = [{ provider: 'old-provider', model: 'old-model' }]
  const { call, calls } = await load({
    stalePolicy: stale, allowedModels: [{ provider: 'anthropic', ...ANTHROPIC_MODELS[0] }],
  })
  await call({ description: 'w', prompt: 'p', query: 'opus 4.5' })
  assert.equal(calls.dynamic[0].agentOptions.provider, 'anthropic')
})

test('live catalog additions cannot bypass the allowlist', async () => {
  const { call, calls, models } = await load()
  models.get('openai-compat').push({ id: 'GLM-4.6', name: 'GLM-4.6' })
  const denied = await call({ description: 'w', prompt: 'p', provider: 'openai-compat', model: 'GLM-4.6' })
  assert.match(denied, /未找到 openai-compat\/GLM-4\.6/)
  assert.equal(calls.dynamic.length + calls.preflight.length, 0)
})

test('saving a native allowlist change applies to the same Session without a new inherited parent route', async () => {
  const allowed = [{ provider: 'openai-compat', model: OPENAI_COMPAT_MODELS[1].id }]
  const { call, calls, models } = await load({ allowedModels: () => allowed })
  assert.match(await call({ description: 'w', prompt: 'p', query: 'glm 4.5 flash' }), /^started subagent/)
  assert.match(await call({ description: 'w', prompt: 'p', query: 'opus 4.5' }), /未找到/)
  allowed.push({ provider: 'anthropic', model: ANTHROPIC_MODELS[0].id })
  allowed.push({ provider: 'openai-compat', model: 'GLM-4.6-Flash' })
  models.get('openai-compat').push({ id: 'GLM-4.6-Flash', name: 'GLM-4.6-Flash' })
  assert.match(await call({ description: 'w', prompt: 'p', query: 'glm 4.6' }), /^started subagent/)
  assert.match(await call({ description: 'w', prompt: 'p', query: 'glm flash' }), /请区分名称/)
  assert.equal(calls.dynamic.at(-1).agentOptions.model, 'GLM-4.6-Flash')
})

test('a removed model is rejected on the next call instead of dispatching', async () => {
  const { call, calls, models } = await load()
  models.get('anthropic').splice(0, 1)
  const text = await call({ description: 'w', prompt: 'p', provider: 'anthropic', model: 'claude-opus-4-5' })
  assert.match(text, /不在当前已保存且可用的子智能体模型中/)
  assert.equal(calls.dynamic.length, 0)
})

test('an unsupported effort is refused with the model-supported choices', async () => {
  const { call, calls } = await load({ allowedModels: [{ provider: 'anthropic', ...ANTHROPIC_MODELS[0] }] })
  const text = await call({
    description: 'w', prompt: 'p', provider: 'anthropic', model: 'claude-opus-4-5', reasoning_effort: 'turbo',
  })
  assert.match(text, /不适用于 claude-opus-4-5/)
  assert.match(text, /可选：high、low、max/)
  assert.equal(calls.dynamic.length, 0)
  assert.equal(calls.preflight.length, 0)
})

test('an effort without a route is rejected before any LLM call', async () => {
  const { call, calls } = await load({ withLlm: false })
  assert.match(await call({ description: 'w', prompt: 'p', reasoning_effort: 'high' }), /指定档位需要 model 或 query/)
  assert.equal(calls.dynamic.length + calls.subagent.length, 0)
})

test('provider-only input is refused without a question', async () => {
  const { call, calls } = await load()
  const text = await call({ description: 'w', prompt: 'p', provider: 'anthropic' })
  assert.match(text, /需指定具体模型/)
  assert.equal(calls.dynamic.length + calls.subagent.length, 0)
})

test('a query that matches nothing returns only the miss', async () => {
  const { call, calls } = await load()
  const text = await call({ description: 'w', prompt: 'p', query: 'unknown model' })
  assert.match(text, /未找到「unknown model」/)
  assert.equal(calls.dynamic.length, 0)
})

test('a fuzzy query lists only authorized models and does not guess between providers', async () => {
  const { ctx, registered, calls, models } = setup({
    allowedModels: [{ provider: 'anthropic', model: 'claude-opus-4-5' }, { provider: 'openai-compat', model: 'opus-4.5-mirror' }],
  })
  models.get('openai-compat').push({ id: 'opus-4.5-mirror', name: 'Opus 4.5' })
  await apply(ctx)
  const call = (args) => registered[0].execute(args, { agent: { id: 'mock-parent' }, signal: new AbortController().signal })
  const text = await call({ description: 'w', prompt: 'p', query: 'Opus 4.5' })
  assert.match(text, /请区分名称/)
  assert.match(text, /openai-compat\/opus-4\.5-mirror/)
  assert.equal(calls.dynamic.length, 0)
  assert.match(await call({ description: 'w', prompt: 'p', provider: 'anthropic', query: 'Opus 4.5' }),
    /started subagent.*anthropic\/claude-opus-4-5/)
})

test('a provider name or unlisted model name cannot surface from the live catalog', async () => {
  const { call, calls } = await load({
    allowedModels: [{ provider: 'anthropic', model: 'claude-opus-4-5' }],
  })
  assert.match(await call({ description: 'w', prompt: 'p', query: 'acp antigravity' }), /未找到/)
  assert.match(await call({ description: 'w', prompt: 'p', query: 'GLM-4.5-Flash' }), /未找到/)
  assert.match(await call({ description: 'w', prompt: 'p', provider: 'acp-antigravity-acp', query: 'gemini' }),
    /没有允许且当前可选的模型/)
  assert.equal(calls.dynamic.length + calls.preflight.length, 0)
})

test('identical names for the same route are not reported as ambiguous', async () => {
  const { call, calls, models } = await load()
  const route = models.get('anthropic')[0]
  models.get('anthropic').push({ id: route.id, name: 'Opus 4.5 Alias' })
  const text = await call({ description: 'work', prompt: 'do it', query: 'Opus 4.5' })
  assert.match(text, /started subagent .*anthropic\/claude-opus-4-5/)
  assert.equal(calls.dynamic.length, 1)
})

test('query cannot be combined with an explicit model', async () => {
  const { call } = await load()
  const text = await call({ description: 'w', prompt: 'p', query: 'opus', model: 'claude-opus-4-5' })
  assert.match(text, /query 与 model 不能同传/)
})

test('without managed runtime an explicit route falls back to the native subagent tool', async () => {
  const { call, calls } = await load({ withSubagents: false, allowedModels: [{ provider: 'anthropic', ...ANTHROPIC_MODELS[0] }] })
  const text = await call({ description: 'w', prompt: 'p', provider: 'anthropic', model: 'claude-opus-4-5' })
  assert.match(text, /started subagent for anthropic/)
  assert.equal(calls.subagent[0].provider, 'anthropic')
  assert.equal(calls.dynamic.length, 0)
})

test('missing explicit-route support returns the two distinct host errors', async () => {
  const { call } = await load({
    withSubagent: false, withSubagents: false, allowedModels: [{ provider: 'anthropic', ...ANTHROPIC_MODELS[0] }],
  })
  assert.match(await call({ description: 'w', prompt: 'p' }), /没有委派能力/)
  assert.match(await call({ description: 'w', prompt: 'p', provider: 'anthropic', model: 'claude-opus-4-5' }), /找不到内置 subagent/)
})

test('a missing description or prompt is refused before any dispatch', async () => {
  const { call, calls } = await load()
  await assert.rejects(() => call({ prompt: 'p' }), /missing required property "description"/)
  await assert.rejects(() => call({ description: 'd' }), /missing required property "prompt"/)
  assert.equal(calls.dynamic.length + calls.subagent.length, 0)
})

test('an ACP agent is dispatched only when authorized, through native managed activation', async () => {
  const granted = [{ provider: 'acp-antigravity-acp', model: 'dsh-acp:current-config' }]
  const { call, calls } = await load({ allowedModels: granted })
  const text = await call({
    description: 'w', prompt: 'p', provider: 'acp-antigravity-acp', model: 'dsh-acp:current-config',
  })
  assert.match(text, /started subagent/)
  assert.equal(calls.dynamic[0].agentOptions.provider, 'acp-antigravity-acp')
  assert.equal(calls.dynamic[0].agentOptions.model, 'dsh-acp:current-config')
  assert.equal(calls.preflight[0].provider, 'acp-antigravity-acp')
})

test('provider plus fuzzy query selects the model inside that ACP agent', async () => {
  const { call, calls } = await load({ allowedModels: [{ provider: 'acp-antigravity-acp', model: 'dsh-acp:model:gemini-3-pro' }] })
  const text = await call({
    description: 'w', prompt: 'p', provider: 'acp-antigravity-acp', query: 'gemini 3 pro', reasoning_effort: 'high',
  })
  assert.match(text, /started subagent/)
  assert.equal(calls.dynamic[0].agentOptions.provider, 'acp-antigravity-acp')
  assert.equal(calls.dynamic[0].agentOptions.model, 'dsh-acp:model:gemini-3-pro')
  assert.equal(calls.dynamic[0].agentOptions.reasoningEffort, 'high')
})

test('an agent-name-only query with several authorized models returns only them', async () => {
  const { call, calls } = await load({ allowedModels: [
    { provider: 'acp-antigravity-acp', model: 'dsh-acp:current-config' },
    { provider: 'acp-antigravity-acp', model: 'dsh-acp:model:gemini-3-pro' },
  ] })
  const text = await call({ description: 'w', prompt: 'p', query: 'antigravity' })
  assert.match(text, /请区分名称/)
  assert.match(text, /acp-antigravity-acp\/dsh-acp:current-config/)
  assert.equal(calls.dynamic.length, 0)
})

test('a query scoped to an unauthorized provider does not dispatch', async () => {
  const { call, calls } = await load({ allowedModels: [{ provider: 'anthropic', ...ANTHROPIC_MODELS[0] }] })
  const text = await call({ description: 'w', prompt: 'p', provider: 'acp-nope', query: 'opus' })
  assert.match(text, /"acp-nope" 没有允许且当前可选的模型/)
  assert.equal(calls.dynamic.length, 0)
})

test('read-only catalog falls back without llm when native inheritance is selected', async () => {
  const { call, calls } = await load({ withLlm: false, allowedModels: [] })
  assert.equal(await call({ description: 'w', prompt: 'p' }), 'started subagent for undefined/undefined')
  assert.equal(calls.subagent.length, 1)
  assert.match(await call({ description: 'w', prompt: 'p', query: 'dsf' }), /llm 服务不可用/)
})

test('missing, disabled or throwing allowlist denies explicit routes; inherited delegation remains available', async () => {
  const missing = await load({ selectionEnabled: false })
  assert.match(await missing.call({ description: 'w', prompt: 'p', query: 'dsf' }), /宿主未开启子代理模型选择/)
  assert.equal(missing.calls.dynamic.length, 0)
  const empty = await load({ allowedModels: [] })
  assert.match(await empty.call({ description: 'w', prompt: 'p', provider: 'anthropic', model: 'claude-opus-4-5' }), /不在当前已保存且可用/)
  assert.equal(empty.calls.dynamic.length, 0)
  assert.match(await empty.call({ description: 'w', prompt: 'p' }), /^started subagent/)
  const ctx = { get: (name) => name === 'subagentModelSelection' ? { allowedRoutes() { throw new Error('settings unavailable') } } : name === 'llm' ? { listModels: async () => { throw new Error('must not read models') } } : undefined }
  const text = await delegateWithChoice(ctx, { description: 'w', prompt: 'p', query: 'dsf' }, {})
  assert.match(text, /无法读取宿主.*设置/)
})

test('the native allowlist is rechecked after effort validation before activation', async () => {
  let allowed = [{ provider: 'anthropic', model: ANTHROPIC_MODELS[0].id }]
  const { calls, ctx, registered } = await load({
    allowedModels: [{ provider: 'anthropic', model: ANTHROPIC_MODELS[0].id }],
    allowlistRef: { get: () => allowed },
  })
  const llm = ctx.get('llm')
  const resolveInfo = llm.resolveModelInfo
  llm.resolveModelInfo = async (...args) => {
    allowed = [{ provider: 'anthropic', model: 'other' }]
    return resolveInfo(...args)
  }
  const result = await registered[0].execute({
    description: 'w', prompt: 'p', query: 'Opus 4.5', reasoning_effort: 'high',
  }, { agent: { id: 'mock-parent' }, signal: new AbortController().signal })
  assert.match(result, /允许名单/)
  assert.equal(calls.dynamic.length, 0)
  assert.equal(calls.preflight.length, 0)
})

test('plugin lifecycle dispose reverses tool registration cleanly and leaves host allowlist unchanged', async () => {
  const registered = []
  const baseline = [{ provider: 'anthropic', model: ANTHROPIC_MODELS[0].id }]
  const ctx = {
    tools: {
      register: (definition) => {
        registered.push(definition)
        return () => {
          const idx = registered.indexOf(definition)
          if (idx >= 0) registered.splice(idx, 1)
        }
      },
    },
    get: (name) => (name === 'subagentModelSelection' ? { allowedRoutes: () => [...baseline] } : undefined),
  }
  const dispose = await apply(ctx)
  assert.equal(registered.length, 1)
  dispose()
  assert.equal(registered.length, 0)
  assert.deepEqual(baseline, [{ provider: 'anthropic', model: ANTHROPIC_MODELS[0].id }])
})
