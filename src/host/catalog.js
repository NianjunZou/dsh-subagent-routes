/**
 * Host-owned model-selection allowlist intersected with the live Host catalog.
 * The plugin never saves a second list. If the native setting cannot be read,
 * explicit selection is denied (default inheritance stays independent).
 *
 * @module @pianner/dsh-subagent-routes/catalog
 */

function allowedSettings(ctx) {
  try {
    return ctx.get?.('subagentModelSelection')
  } catch {
    return undefined
  }
}

function denied(reason) {
  return { routes: [], reason }
}

/**
 * Read current agent-selectable routes. A provider/model is accepted only when
 * it is in the current native allowlist AND currently advertised by that
 * provider. Disabled, missing or unreadable settings are not an unrestricted
 * catalog. A temporarily missing/erroring provider contributes no routes.
 *
 * @param ctx - Host context exposing `llm` and `subagentModelSelection`.
 * @param initialAllowed - Optional immutable allowlist sampled by the caller.
 * @returns `{routes, reason?}`; routes have exact provider/model/label/name fields.
 */
export async function listLiveRoutes(ctx, initialAllowed) {
  let allowed = initialAllowed
  if (allowed === undefined) {
    const settings = allowedSettings(ctx)
    if (typeof settings?.allowedRoutes !== 'function') return denied('未找到宿主子代理模型的允许设置；请先在 DSH「插件 → 子智能体」启用并保存允许的模型。')
    try { allowed = settings.allowedRoutes() } catch (error) { return denied(`无法读取宿主子智能体模型设置：${error instanceof Error ? error.message : String(error)}`) }
  }
  if (allowed === undefined) {
    return denied('宿主未开启子代理模型选择；请在 DSH「插件 → 子智能体」启用并保存后重试。')
  }
  if (!Array.isArray(allowed) || allowed.length === 0) return denied('宿主未保存可选的子代理模型。')

  const llm = ctx.get?.('llm')
  if (llm === undefined || typeof llm.listProviders !== 'function'
    || typeof llm.listModels !== 'function') return denied('llm 服务不可用：无法确认子代理模型当前是否可用。')

  const providers = new Map()
  for (const provider of llm.listProviders() ?? []) {
    if (typeof provider?.id === 'string' && provider.id.length > 0) providers.set(provider.id, provider)
  }
  const wanted = new Map()
  for (const route of allowed) {
    if (typeof route?.provider !== 'string' || route.provider.length === 0
      || typeof route?.model !== 'string' || route.model.length === 0) return denied('宿主子智能体模型设置格式无效。')
    const label = `${route.provider}/${route.model}`
    wanted.set(label, route)
  }

  const byProvider = new Map()
  const configured = [...wanted.values()]
  for (const route of configured) {
    if (!providers.has(route.provider)) continue
    if (!byProvider.has(route.provider)) byProvider.set(route.provider, [])
    byProvider.get(route.provider).push(route)
  }
  const routes = []
  for (const [providerId, providerRoutes] of byProvider) {
    let models
    try {
      models = await llm.listModels(providerId)
    } catch {
      continue
    }
    if (!Array.isArray(models)) continue
    const byModel = new Map()
    for (const model of models) {
      if (typeof model?.id !== 'string' || model.id.length === 0) continue
      byModel.set(model.id, model)
    }
    for (const route of providerRoutes) {
      const model = byModel.get(route.model)
      if (model === undefined) continue
      const provider = providers.get(providerId)
      routes.push({
        provider: providerId,
        providerName: typeof provider.name === 'string' && provider.name.length > 0 ? provider.name : providerId,
        model: route.model,
        name: typeof model.name === 'string' && model.name.length > 0 ? model.name : route.model,
        label: `${providerId}/${route.model}`,
      })
    }
  }
  return { routes }
}
