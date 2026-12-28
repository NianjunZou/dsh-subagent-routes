---
id: subagent-routes-design-02-dispatch
title: '专题二：词边界模糊解析、参数门禁、TOCTOU 复核与双轨派发'
status: active
version: 1.0.1
updated: 2026-12-29
---

# 专题二：词边界模糊解析、参数门禁、TOCTOU 复核与双轨派发

> 上一篇：[专题一：原生白名单与实时目录](01-allowlist-and-live-catalog.md) ｜ 返回 [主设计文档](../DESIGN.md) ｜ [文档总目录](../README.md)

**涉及源码**：[src/host/resolve.js](../../src/host/resolve.js)、[src/host/delegate.js](../../src/host/delegate.js)

---

## 1. 确定性模糊解析模型（`resolve.js`）

### 1.1 词边界别名扩展与归一化
- `expand(raw)` 在原始文本上使用 `/(^|[^a-z0-9])<alias>(?=[^a-z0-9]|$)/g` 做词级别名替换（如 `dsf` / `dpsk` / `ds` → `deepseek`，`gem` → `gemini`，`claude` 消去），避免短别名误改长词（例如 `gemini` 不会自展为 `geminiini`）。
- `normalize(text)` 转小写并移除非字母数字分隔符；`atoms(text)` 通过 `/[a-z]+|[0-9]+/g` 将字母族与版本号原子拆开（例如 `deepseek32` → `['deepseek', '32']`）。

### 1.2 多键生成与分段评分函数
`keysOf(candidate)` 收集去重后的 `[normalize(name), normalize(model), normalize(provider), normalize(providerName)]` 并按长度降序排列；`scoreKey(key, query, queryAtoms)` 取候选全部键中的最高分：

| 匹配层级 | 条件 | 分数区间 | 说明 |
|---|---|---|---|
| **完全相等** | `key === query` | `1.0` | 精确命中显示名、模型 ID 或供应商名 |
| **全原子覆盖** | `coverage === 1` | `0.70 + 0.25 * (query.length / maxLen)` | 越紧凑的匹配键得分越高（`glm flash` 胜过基础模型） |
| **高原子覆盖** | `coverage >= 0.75` | `0.55 + 0.20 * coverage` | 容忍少量次要修饰词差异 |
| **整串包含** | `key.includes(query) \|\| query.includes(key)` | `0.50 + 0.30 * (minLen / maxLen)` | 兜底前缀/子串命中 |
| **编辑距离** | `1 - levenshtein / maxLen >= 0.8` | `0.40 + 0.20 * ratio` | 容忍轻度拼写误差 |

仅保留 `score >= MATCH_THRESHOLD (0.5)` 的候选并按分数降序返回；**绝不截断同家族合法候选**。

---

## 2. 参数门禁与派发状态机

```mermaid
flowchart TD
  IN["delegate_with_choice(args)"] --> REQ{"description & prompt 非空?"}
  REQ -- 否 --> ERR1["返回缺少必填提示"]
  REQ -- 是 --> MUTEX{"参数互斥检查"}
  MUTEX -- "query+model / 仅effort / 仅model / 仅provider" --> ERR2["明确拒绝并说明原因"]
  MUTEX -- "无模型字段" --> INHERIT["父路由继承路径 (无需 llm/白名单)"]
  MUTEX -- "query 或 provider+model" --> ALLOW["采样 allowedRoutes ∩ live llm"]
  ALLOW --> PICK{"匹配候选"}
  PICK -- "0 命中" --> MISS["返回未找到（不猜测）"]
  PICK -- "query 命中 >1 物理路由" --> AMBIG["返回前 3 条候选请区分"]
  PICK -- "唯一路由" --> EFF{"传了 reasoning_effort?"}
  EFF -- 是 --> CHECK_EFF["resolveModelInfo 校验档位"]
  CHECK_EFF -- 不支持 --> BAD_EFF["返回可用档位列表"]
  CHECK_EFF -- 支持 --> DISPATCH
  EFF -- 否 --> DISPATCH["dispatchChosen()"]
  DISPATCH --> HAS_DYN{"subagents.startActivation 可用?"}
  HAS_DYN -- 是 --> TOCTOU["二次核验 allowedRoutes() + llm.resolveCallConfig()"]
  TOCTOU --> SPAWN["startActivation(provider:'spawn', delivery:'parent')"]
  HAS_DYN -- 否 --> NATIVE["回退内置 subagent.execute()"]
```

---

## 3. 关键边界保障

1. **父路由选项对齐（`parentAgentOptions`）**：构造子代理 `agentOptions` 时优先采用 `parent.session.requestHeader()?.config` 的实时 `provider`/`model`/`reasoningEffort`，防止已切换过模型的父会话按创建时的旧配置派生子体。
2. **TOCTOU 撤权防护（`validateDynamicRoute`）**：在 `effortsOf()` 异步查询结束后、`startActivation()` 执行前，通过 `allowlistGetter()` 重新采样一次原生白名单并调用 `llm.resolveCallConfig()`，阻断并发撤权窗口。
3. **优雅降级**：缺少 `subagents.startActivation` 时显式路由回退至内置 `subagent`；两者均不可用时区分继承场景与显式场景给出明确错误文案。
