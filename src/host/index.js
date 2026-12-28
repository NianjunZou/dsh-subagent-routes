/**
 * Host half: select a native child's model from the live Host catalog by a
 * human-readable name. The one model-facing entry is `delegate_with_choice`.
 *
 * The Host remains the source of truth for providers, models, sessions and the
 * child lifecycle. This plugin persists nothing and registers no client UI or
 * settings. `catalog()` stays available to code as a diagnostic helper.
 *
 * @module @pianner/dsh-subagent-routes
 */

import { listLiveRoutes } from './catalog.js'
import { DELEGATE_TOOL, delegateWithChoice } from './delegate.js'
import { resolve } from './resolve.js'

export const name = 'dsh-subagent-routes'

/** Cordis requirement: the tool registry is the only hard dependency. */
export const inject = ['tools']

/**
 * Load the host's tool definition helper, falling back to identity so the
 * plugin still registers a plain definition on hosts that ship it differently.
 * @returns a `defineTool`-compatible function.
 */
async function loadDefineTool() {
  try {
    const mod = await import('@deepseek-ai/dsh-tools')
    if (typeof mod.defineTool === 'function') return mod.defineTool
  } catch {
    // Falling through keeps delegation available when only the registry is mounted.
  }
  return (definition) => definition
}

/**
 * Normalize one model-facing value: an empty or whitespace-only string means
 * "not selected", exactly as if the field had been omitted.
 * @param value - Raw argument value.
 * @returns The trimmed value, or undefined when nothing was supplied.
 */
function supplied(value) {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed.length === 0 ? undefined : trimmed
}

/** Render a route without adding usage instructions. */
function row(candidate) {
  return `${candidate.provider}/${candidate.model} — ${candidate.name}`
}

/**
 * Inspect the live Host catalog without registering a second model-facing tool.
 * Useful for diagnostics and tests. Use `delegate_with_choice` for actual
 * fuzzy selection: its error responses already contain the necessary candidates.
 *
 * @param ctx - Plugin context.
 * @param args - Optional `{ provider?, model?, query? }` lookup.
 * @param exec - Optional tool execution context for cancellation.
 * @returns Human-readable catalog text.
 */
export async function catalog(ctx, args, exec) {
  const llm = ctx.get('llm')
  if (llm === undefined || typeof llm.listProviders !== 'function' || typeof llm.listModels !== 'function') {
    return '(llm 服务不可用：无法列出子体可用模型)'
  }
  const providerId = supplied(args?.provider)
  const modelId = supplied(args?.model)
  const query = supplied(args?.query)
  const allowed = await listLiveRoutes(ctx)

  const routes = allowed.routes
  if (routes.length === 0) return allowed.reason ?? '子智能体允许名单中的所有模型当前均不可用。'

  if (query !== undefined) {
    const pool = providerId === undefined ? routes : routes.filter((route) => route.provider === providerId)
    if (pool.length === 0) return `provider "${providerId}" 当前没有允许且可用的模型。`
    return resolve(pool, query).map(({ candidate }) => row(candidate)).join('\n') || '未找到匹配。'
  }

  if (modelId !== undefined && providerId === undefined) return '`model` 需同时给 `provider`。'

  if (providerId === undefined) {
    const ids = new Set(routes.map((route) => route.provider))
    const providers = llm.listProviders().filter((provider) => ids.has(provider.id))
    return providers.map((provider) => `${provider.id} — ${provider.name}`).join('\n')
  }

  const forProvider = routes.filter((route) => route.provider === providerId)
  if (forProvider.length === 0) return `provider "${providerId}" 当前没有允许且可用的模型。`
  if (modelId === undefined) return forProvider.map(row).join('\n')

  const chosen = forProvider.find((route) => route.model === modelId)
  if (chosen === undefined) return `未找到 ${providerId}/${modelId}。`

  const info = await llm.resolveModelInfo(providerId, modelId, exec?.signal).catch(() => undefined)
  const efforts = info?.reasoning?.efforts?.map((effort) => (
    `${effort.id}${info.reasoning.defaultEffort === effort.id ? ' (默认)' : ''}`
  )) ?? []
  return [
    `${providerId}/${modelId} — ${info?.name ?? chosen.name}`,
    `档位：${efforts.length === 0 ? '无' : efforts.join(', ')}`,
  ].join('\n')
}

/**
 * Register the sole model-facing delegation tool. No client or configuration
 * is mounted; omitted model fields always inherit the parent's route.
 * @param ctx - Host context owning the tool registry.
 */
export async function apply(ctx) {
  const defineTool = await loadDefineTool()
  return ctx.tools.register(defineTool({
    name: DELEGATE_TOOL,
    description: '派发原生子体。指定模型用 query（名称、Agent 或供应商）或 provider+model；留空继承父模型。只在 DSH「子智能体 → Agent 可选择的模型」已保存且当前公布的模型中选；省略档位用模型默认。同名多路由需 provider，未命中不猜测。',
    parameters: {
      description: { type: 'string', required: true, description: 'Short task label for the child.' },
      prompt: { type: 'string', required: true, description: 'The complete, self-contained task for the child.' },
      name: { type: 'string', description: 'Optional native child name, such as reviewer.' },
      query: { type: 'string', description: '在已授权模型里按名称或变体模糊选择；可省 provider，若多路歧义则加 provider 限定。不可与 model 同传。' },
      provider: { type: 'string', description: '已授权供应商 ID，需传 model，或配合 query 收窄同名。' },
      model: { type: 'string', description: '精确模型 ID，需与 provider 同传。' },
      reasoning_effort: { type: 'string', description: '指定路由的思考档位；省略用模型默认，必须指定模型或 query。' },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, result) => [{ type: 'text', text: result }],
    },
    execute(args, exec) {
      return delegateWithChoice(ctx, args, exec)
    },
  }))
}
