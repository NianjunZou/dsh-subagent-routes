---
id: dsh-subagent-routes-design
title: '@pianner/dsh-subagent-routes 系统设计文档'
status: active
version: 1.0.1
target_host: 'DeepSeek Harness ^0.4.0-rc.1 (verified on 0.4.0-rc.1)'
updated: 2026-12-29
---

# `@pianner/dsh-subagent-routes` 系统设计文档

> **文档规范声明**：文中 **MUST / MUST NOT / SHOULD / MAY** 遵循 RFC 2119 规范语义。外部宿主契约见 [CONTRACTS.md](CONTRACTS.md)。

---

## 1. 背景与定位（Context & Scope）

DSH 原生 `subagent` 工具要求模型传入精确的 `provider`、`model` 与 `reasoning_effort` 字符串，并按静态会话快照校验。实际使用中操作者常以自然语言指代模型（例如 `"Opus 4.5"`、`"dsf 3.2"`、`"glm flash"` 或 ACP Agent 名称），且可用模型目录与原生允许名单会动态调整。

`@pianner/dsh-subagent-routes` 提供单个轻量的 `delegate_with_choice` 工具：在不替换原生 `subagent`、不自建白名单存储的前提下，实时读取宿主原生允许名单并与当前公布目录取交集，确定性解析模糊名称并托管派发子智能体。

### 1.1 目标（Goals）
- **G1 — 尊重宿主单一真相源**：显式选模完全受制于 `subagentModelSelection.allowedRoutes()`，不越权放开未授权模型。
- **G2 — 实时目录与零迁移成本**：每次显式调用实时读取 `llm.listProviders()` / `llm.listModels()`，模型上下线或授权修改在同一会话内立即生效。
- **G3 — 确定性可解释解析**：纯函数完成词级别名扩展、字母/数字原子覆盖度评分与编辑距离兜底，无网络请求与额外 LLM 开销。
- **G4 — 无模型继承零干扰**：未传模型参数时直接走父路由继承路径，不要求 `llm` 或白名单存在。

### 1.2 非目标（Non-Goals）
- **NG1 — 不提供独立设置页或私有白名单**：授权管理完全归口 DSH 原生「子智能体 → Agent 可选择的模型」。
- **NG2 — 不修改已运行子代理的模型**：已启动子体固定在创建路由上。
- **NG3 — 不覆盖原生 `subagent` 工具**：保持零侵入旁路增量注册，停用即完整恢复原生状态。

---

## 2. 系统架构与模块拓扑

```mermaid
flowchart LR
  subgraph DSH["DeepSeek Harness Host (^0.4.0-rc.1)"]
    TOOLS["ctx.tools ('subagent' / register)"]
    ALLOW["subagentModelSelection.allowedRoutes()"]
    LLM["llm (listProviders / listModels / resolveModelInfo / resolveCallConfig)"]
    SUB["subagents.startActivation (provider: 'spawn')"]
  end

  subgraph PLUGIN["@pianner/dsh-subagent-routes (Pure ESM)"]
    INDEX["src/host/index.js<br/>注册 delegate_with_choice · catalog() 诊断"]
    DELEGATE["src/host/delegate.js<br/>参数校验 · 继承分流 · 二次核验 · 派发/回退"]
    CATALOG["src/host/catalog.js<br/>allowedRoutes ∩ live llm 目录"]
    RESOLVE["src/host/resolve.js<br/>词级别名 · 原子评分 · 编辑距离"]
  end

  TOOLS <--> INDEX --> DELEGATE
  DELEGATE --> CATALOG --> ALLOW
  CATALOG --> LLM
  DELEGATE --> RESOLVE
  DELEGATE --> SUB
```

### 模块职责表

| 模块 | 职责边界 |
|---|---|
| [src/host/index.js](../src/host/index.js) | 注册单一模型工具 `delegate_with_choice`（通过可选 `@deepseek-ai/dsh-tools` 的 `defineTool` 或降级恒等包装），并导出代码级诊断函数 `catalog()`。 |
| [src/host/catalog.js](../src/host/catalog.js) | 采样宿主 `subagentModelSelection.allowedRoutes()`，按需查询 `llm.listProviders()` 与已涉及供应商的 `llm.listModels()`，返回精确交集（单供应商异常跳过不影响其他供应商）。 |
| [src/host/resolve.js](../src/host/resolve.js) | 对候选路由的 `name`、`model`、`provider`、`providerName` 生成归一化键并按 `MATCH_THRESHOLD = 0.5` 打分排序，支持词边界别名（`dsf`/`dpsk`/`ds` → `deepseek`、`claude` 消去等）。 |
| [src/host/delegate.js](../src/host/delegate.js) | 校验参数互斥与完整性；无模型参数直走继承；显式路由按需校验 `reasoning_effort`，在 `startActivation` 前再次复核 `allowedRoutes()` 并调用 `llm.resolveCallConfig()`，缺失 `subagents` 时回退原生 `subagent`。 |

---

## 3. 核心不变量（Invariants）

1. **Fail-Closed 授权边界**：当 `subagentModelSelection` 缺失、返回 `undefined`、空数组或抛异常时，**MUST** 拒绝显式选模并保留父路由继承，绝不退化为全量目录。
2. **TOCTOU 防护**：通过 `effortsOf()` 异步查询模型信息后、调用 `subagents.startActivation()` 前，**MUST** 再次读取 `allowedRoutes()` 核对目标路由仍处于授权状态。
3. **歧义不猜测**：`query` 命中多条不同 `provider/model` 路由时，**MUST** 拒绝派发并返回候选列表；同一路由有多个别名键不算歧义。
4. **参数互斥约束**：`query` 与 `model` 互斥；仅有 `reasoning_effort` 而无 `model`/`query` 拒绝；仅有 `model` 而无 `provider` 拒绝；仅有 `provider` 而无 `model`/`query` 拒绝。
5. **停用无残留**：无磁盘读写、无定时器、无客户端 UI 注入；卸载插件即自动注销 `delegate_with_choice`。

---

## 4. 验证策略

- **离线行为套件**（`tests/{resolve,catalog,delegate}.test.js`，56 项 `node:test` 用例）：使用 `@deepseek-ai/dsh-tools@^0.4.0-rc.1` 真实 `defineTool` 与模拟 Host 服务，覆盖别名扩展、原子匹配、ACP Agent 路由发现、动态上下线隔离、授权变更即时生效、TOCTOU 撤权拦截、原生 `subagent` 回退与必填参数校验。
- **静态合规门禁**（[scripts/check.mjs](../scripts/check.mjs)）：校验 manifest、引号化 `cordis.patch.yml`、locale/detail、图标、文档链接、防泄漏及 JS 语法。
