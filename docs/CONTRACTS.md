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

本文档记录 `@pianner/dsh-subagent-routes` 依赖的 DeepSeek Harness `^0.4.0-rc.1` 宿主服务契约。所有签名已对照运行版 `0.4.0-rc.1` 的 `cordis_inspect` 核验。

---

## 1. 硬依赖

### `tools`（`inject = ['tools']`）
- `register(tool: ToolDefinition): () => void`：注册 `delegate_with_choice`，随插件 fiber 自动清理。
- `get(name: 'subagent', scope?: ScopeKey): ToolDefinition | undefined`：用于继承模式或缺少托管 `subagents` 服务时的原生工具回退。

---

## 2. 可选宿主服务（经 `ctx.get(...)` 按需读取）

### 2.1 `subagentModelSelection`
- `allowedRoutes(): AllowedModelRoute[] | undefined`：读取原生「子智能体 → Agent 可选择的模型」当前保存的授权列表；关闭时返回 `undefined`，配置异常时抛错。插件每次调用实时采样，不缓存。

### 2.2 `llm`
- `listProviders(): LlmProviderInfo[]`：获取已注册供应商清单。
- `listModels(provider: string): Promise<LlmModelInfo[]>`：获取供应商实时公布的模型列表；仅对授权名单中出现的供应商调用。
- `resolveModelInfo(provider: string, model: string, signal?: AbortSignal)`：查询 `reasoning.efforts` 以校验显式传入的 `reasoning_effort`。
- `resolveCallConfig(config, signal?: AbortSignal)`：在启动子代理前执行最终路由与档位预检。

### 2.3 `subagents`
- `resolveMaxDepth(configured?: number | 'provider-managed'): number | undefined`：读取宿主当前允许的子代理最大委派深度。
- `startActivation(spec: SubagentActivationSpec): Promise<SubagentActivation>`：以 `provider: 'spawn'`、`delivery: 'parent'`、合并父会话当前请求头的 `agentOptions` 拉起托管子会话。

---

## 3. 可选工具定义辅助（`@deepseek-ai/dsh-tools`）
- 动态导入 `defineTool` 校验 `required` 字段；若运行环境中未暴露该包则降级为恒等函数，保证注册不中断。
