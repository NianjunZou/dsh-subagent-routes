---
id: dsh-subagent-routes-contracts
title: '外部契约真源（DSH ^0.4.0-rc.1）'
status: active
version: 1.0.1
target_host: 'DeepSeek Harness ^0.4.0-rc.1 (verified on 0.4.0-rc.1)'
updated: 2026-12-29
---

# 外部契约真源（DSH `^0.4.0-rc.1`）

> 返回 [文档总目录](README.md) ｜ 主设计文档：[DESIGN.md](DESIGN.md)

本文档汇总 `@pianner/dsh-subagent-routes` 直接依赖的 DeepSeek Harness `^0.4.0-rc.1` 宿主服务与工具契约。所有签名均经运行版 `0.4.0-rc.1` 的 `cordis_inspect` 实测核验。

---

## 1. 硬依赖

### `tools`（`inject = ['tools']`）
- `register(tool: ToolDefinition): () => void`：注册 `delegate_with_choice`，disposer 随插件 Cordis effect 自动清理。
- `get(name: 'subagent', scope?: ScopeKey): ToolDefinition | undefined`：用于父路由继承模式，以及宿主缺少托管 `subagents` 服务时的原生工具回退。

---

## 2. 可选宿主服务（经 `ctx.get(...)` 按需读取）

### 2.1 `subagentModelSelection`
- `allowedRoutes(): AllowedModelRoute[] | undefined`：读取原生「子智能体 → Agent 可选择的模型」当前保存的授权路由清单；未开启时返回 `undefined`，配置畸形时抛 `INVALID_MODEL_SELECTION_SETTINGS`。插件每次调用现采现读，不持久化副本。

### 2.2 `llm`
- `listProviders(): LlmProviderInfo[]`：获取已注册模型供应商元数据。
- `listModels(provider: string): Promise<LlmModelInfo[]>`：获取供应商实时公布的模型列表；插件仅查询白名单涉及的供应商。
- `resolveModelInfo(provider: string, model: string, signal?: AbortSignal)`：查询 `reasoning.efforts` 以校验显式传入的 `reasoning_effort`。
- `resolveCallConfig(config, signal?: AbortSignal)`：在启动子智能体前执行最终路由与思考档位预检。

### 2.3 `subagents`
- `resolveMaxDepth(configured?: number | 'provider-managed'): number | undefined`：获取宿主当前生效的子智能体委派深度上限。
- `startActivation(spec: SubagentActivationSpec): Promise<SubagentActivation>`：以 `provider: 'spawn'`、`delivery: 'parent'`、合并父会话实时请求头的 `agentOptions` 启动托管子会话。

---

## 3. 可选工具定义辅助（`@deepseek-ai/dsh-tools`）
- 动态导入 `defineTool` 校验 `required` 字段（`description`、`prompt`）；若运行环境中未暴露该包则降级为恒等函数，确保注册不中断。
- Cordis 4.3 规范：具名导出 `name`、`inject`、`apply`（禁止 `export default`）；`cordis.patch.yml` 中带 scope 的包名使用引号：`name: '@pianner/dsh-subagent-routes'`。
