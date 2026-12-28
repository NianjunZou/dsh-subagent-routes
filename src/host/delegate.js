/**
 * Delegate with a dynamically discovered route and reasoning effort.
 *
 * Why: the built-in tool takes provider/model/reasoning_effort as free text and
 * checks the static Host allowlist, while operators say "Opus 4.5" or
 * "dsf 3.2" and add models over time. This flow reads the Host's live model
 * catalog on every call, answers a fuzzy name with exact strings, and starts a
 * managed child through `subagents.startActivation` with the current route.
 * That keeps existing Sessions usable after the model catalog changes.
 *
 * @module @pianner/dsh-subagent-routes/delegate
 */

import { listLiveRoutes } from './catalog.js'
import { resolve } from './resolve.js'

/** Tool name exposed to the model. */
export const DELEGATE_TOOL = 'delegate_with_choice'

/** The in-process backend used by the Host's model-selectable subagent tool. */
export const DYNAMIC_SUBAGENT_PROVIDER = 'spawn'

/**
 * Normalize one model-facing value; empty or blank text means "not supplied".
 * @param value - Raw value.
 * @returns Trimmed text or undefined.
 */
function supplied(value) {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed.length === 0 ? undefined : trimmed
}

/**
 * Read the effort ids a model advertises.
 * @param ctx - Plugin context.
 * @param chosen - Selected route.
 * @param exec - Tool execution context.
 * @returns Effort ids; empty when the model advertises none.
 */
async function effortsOf(ctx, chosen, exec) {
  const llm = ctx.get('llm')
  if (typeof llm?.resolveModelInfo !== 'function') return []
  try {
    const info = await llm.resolveModelInfo(chosen.provider, chosen.model, exec.signal)
    return (info?.reasoning?.efforts ?? []).map((effort) => effort.id)
  } catch {
    return []
  }
}

/** Attach the pinned route fields to a named or anonymous delegation. */
function delegationFields(fields, route, effort) {
  return {
    ...fields,
    ...route === undefined ? {} : { provider: route.provider, model: route.model },
    ...effort === undefined ? {} : { reasoning_effort: effort },
  }
}

/**
 * Dispatch through the built-in tool and normalize its result to text.
 * @param subagent - Built-in delegation tool.
 * @param exec - Tool execution context forwarded unchanged.
 * @param fields - Built-in tool arguments.
 * @returns The delegation result as text.
 */
async function dispatch(subagent, exec, fields) {
  const value = await subagent.execute(fields, exec)
  return typeof value === 'string' ? value : JSON.stringify(value)
}

/**
 * Resolve the parent route exactly as the Host does before a child starts.
 * Recent request headers win over creation options so a resumed parent never
 * delegates from a stale model.
 * @param parent - Calling Agent.
 * @returns Detached Agent options suitable for child-option merging.
 */
function parentAgentOptions(parent) {
  const created = { ...(parent?.options ?? {}) }
  const requestConfig = typeof parent?.session?.requestHeader === 'function'
    ? parent.session.requestHeader()?.config
    : undefined
  if (requestConfig === undefined) return created
  const {
    provider: _createdProvider,
    model: _createdModel,
    reasoningEffort: _createdReasoningEffort,
    ...createdWithoutRoute
  } = created
  return {
    ...createdWithoutRoute,
    provider: requestConfig.provider,
    model: requestConfig.model,
    ...requestConfig.reasoningEffort === undefined
      ? {}
      : { reasoningEffort: requestConfig.reasoningEffort },
  }
}

/** Validate the selected route and optional effort before allocating a child. */
async function validateDynamicRoute(ctx, chosen, effort, exec, allowlistGetter = () => ctx.get('subagentModelSelection')) {
  const settings = allowlistGetter()
  const allowed = typeof settings?.allowedRoutes === 'function' ? settings.allowedRoutes() : undefined
  if (!Array.isArray(allowed) || !allowed.some((entry) =>
    entry?.provider === chosen.provider && entry?.model === chosen.model)) throw new Error('模型不在当前宿主子智能体允许名单中')
  const llm = ctx.get('llm')
  if (typeof llm?.resolveCallConfig === 'function') {
    await llm.resolveCallConfig({
      provider: chosen.provider,
      model: chosen.model,
      ...(effort === undefined ? {} : { reasoningEffort: effort }),
    }, exec?.signal)
    return
  }
  if (typeof llm?.resolveModelInfo !== 'function') {
    throw new Error('llm 服务不支持动态路由校验')
  }
  const info = await llm.resolveModelInfo(chosen.provider, chosen.model, exec?.signal)
  const advertised = info?.reasoning?.efforts?.map((item) => item.id) ?? []
  if (effort !== undefined && !advertised.includes(effort)) {
    throw new Error(`思考强度 "${effort}" 不是 ${chosen.label} 支持的档位；可选：${advertised.join('、')}`)
  }
}

/**
 * Start a managed child with the route discovered from the live catalog.
 *
 * The Host's model-selection policy is a static allowlist and old Sessions keep
 * their snapshot. Going through `subagents.startActivation` preserves the
 * native lifecycle, depth limit and parent delivery while letting this plugin
 * authorize the route it just read from the live catalog. `resolveCallConfig`
 * validates the provider, model and effort before anything starts.
 */
async function dispatchDynamic(ctx, exec, fields, route, effort, allowlistGetter) {
  const subagents = ctx.get('subagents')
  if (typeof subagents?.startActivation !== 'function') {
    return '(动态子体路由不可用：缺少 subagents 服务；请检查当前 preset 的 delegation 配置)'
  }
  const parent = exec?.agent
  if (parent === undefined) return '(动态子体派发需要调用方 Agent)'
  if (route !== undefined) await validateDynamicRoute(ctx, route, effort, exec, allowlistGetter)

  const agentOptions = route === undefined
    ? undefined
    : {
      ...parentAgentOptions(parent),
      provider: route.provider,
      model: route.model,
      reasoningEffort: effort,
    }
  const signal = exec?.signal ?? new AbortController().signal
  const maxDepth = typeof subagents.resolveMaxDepth === 'function'
    ? subagents.resolveMaxDepth(undefined)
    : undefined
  const started = await subagents.startActivation({
    provider: DYNAMIC_SUBAGENT_PROVIDER,
    label: fields.description,
    ...(fields.name === undefined ? {} : { name: fields.name }),
    prompt: [{ type: 'text', text: fields.prompt }],
    parent,
    signal,
    delivery: 'parent',
    ...agentOptions === undefined ? {} : { agentOptions },
    ...maxDepth === undefined ? {} : { maxDepth },
  })
  const routeNote = route === undefined ? '（继承父路由）' : `（${route.provider}/${route.model}${effort === undefined ? '' : `, effort=${effort}`}）`
  return `started subagent ${started.name}${routeNote}`
}

/**
 * Route one chosen dispatch: explicit route → managed live dispatch; an
 * inherited route → the native tool when it is mounted, else managed dispatch.
 */
async function dispatchChosen(ctx, subagent, exec, fields, route, effort, dynamic, allowlistGetter) {
  if (!dynamic || (route === undefined && subagent !== undefined)) {
    if (subagent === undefined) return '(找不到内置 subagent 工具，且动态子体派发不可用：本会话没有委派能力)'
    return dispatch(subagent, exec, fields)
  }
  try {
    return await dispatchDynamic(ctx, exec, fields, route, effort, allowlistGetter)
  } catch (error) {
    return `动态子体派发失败：${error instanceof Error ? error.message : String(error)}`
  }
}

/**
 * Delegate through the built-in tool with a chosen route, or through the
 * managed runtime with a live-catalog route. Supports a fuzzy `query` name so
 * one call can resolve and dispatch after the model catalog changed.
 *
 * @param ctx - Plugin context.
 * @param args - Model-facing delegation arguments.
 * @param exec - Tool execution context.
 * @returns The catalog-style text result.
 */
export async function delegateWithChoice(ctx, args, exec) {
  const description = supplied(args?.description)
  const prompt = supplied(args?.prompt)
  if (description === undefined || prompt === undefined) {
    return '`description` 与 `prompt` 都必须提供。'
  }

  const name = supplied(args?.name)
  const fields = { description, prompt, ...(name === undefined ? {} : { name }) }
  const providerId = supplied(args?.provider)
  const modelId = supplied(args?.model)
  const query = supplied(args?.query)
  const effort = supplied(args?.reasoning_effort)
  if (query !== undefined && modelId !== undefined) return 'query 与 model 不能同传。'
  if (effort !== undefined && modelId === undefined && query === undefined) {
    return '指定档位需要 model 或 query；继承模式不传档位。'
  }
  if (modelId !== undefined && providerId === undefined) {
    return '`model` 需同时给 `provider`。'
  }
  if (providerId !== undefined && modelId === undefined && query === undefined) {
    return `provider "${providerId}" 需指定具体模型；留空则继承父模型。`
  }

  const dynamic = typeof ctx.get('subagents')?.startActivation === 'function'
  const tools = ctx.get('tools') ?? ctx.tools
  const subagent = typeof tools?.get === 'function' ? tools.get('subagent', exec.agent) : undefined
  // No model fields means inheritance: no catalog or LLM service is needed.
  if (query === undefined && providerId === undefined) {
    return dispatchChosen(ctx, subagent, exec, fields, undefined, undefined, dynamic)
  }

  const llm = ctx.get('llm')
  if (llm === undefined) return '(llm 服务不可用：无法读取宿主模型目录)'
  const settingsOwner = ctx.get('subagentModelSelection')
  let nativeAllowed
  try {
    nativeAllowed = typeof settingsOwner?.allowedRoutes === 'function' ? settingsOwner.allowedRoutes() : undefined
  } catch (error) {
    return `无法读取宿主子智能体模型设置：${error instanceof Error ? error.message : String(error)}`
  }
  const routes = await listLiveRoutes(ctx, nativeAllowed)

  const candidates = routes.routes
  let chosen
  if (query !== undefined) {
    if (candidates.length === 0) return routes.reason ?? '没有任何允许且当前可选的模型。'
    const pool = providerId === undefined ? candidates : candidates.filter((route) => route.provider === providerId)
    if (pool.length === 0) return `provider "${providerId}" 没有允许且当前可选的模型。`
    const ranked = resolve(pool, query)
    if (ranked.length === 0) return routes.reason ?? `未找到「${query}」。可加供应商名、版本号或限定词，或改用其他名称。`
    const byId = new Map(ranked.map(({ candidate }) => [candidate.label, candidate]))
    if (byId.size > 1) return `请区分名称：\n${[...byId.values()].slice(0, 3).map((candidate) => candidate.label).join('\n')}`
    chosen = ranked[0].candidate
  } else if (providerId !== undefined) {
    chosen = candidates.find((route) => route.provider === providerId && route.model === modelId)
    if (chosen === undefined) {
      return `未找到 ${providerId}/${modelId}；不在当前已保存且可用的子智能体模型中。`
    }
  }
  if (effort !== undefined) {
    const advertised = await effortsOf(ctx, chosen, exec)
    if (!advertised.includes(effort)) {
      return `档位「${effort}」不适用于 ${chosen.model}。${advertised.length === 0 ? '此模型无可指定档位。' : `可选：${advertised.join('、')}（省略则用模型默认）。`}`
    }
  }
  return dispatchChosen(ctx, subagent, exec, delegationFields(fields, chosen, effort), chosen, effort, dynamic,
    () => settingsOwner)
}
