---
id: dsh-subagent-routes-design
title: '@pianner/dsh-subagent-routes 系统设计文档'
status: active
version: 1.0.1
target_host: 'DeepSeek Harness ^0.4.0-rc.1 (verified on 0.4.0-rc.1)'
updated: 2026-12-29
---

# `@pianner/dsh-subagent-routes` 系统设计文档

> **文档规范声明**：本文档参照 Google Engineering Design Doc 与 Apache Hadoop Specification 结构编写。文中 **MUST / MUST NOT / SHOULD / MAY** 遵循 RFC 2119 规范语义。各关键子系统的状态机、算法模型与边界矩阵独立成章，见 [design/](README.md#文档地图)。

---

## 1. 背景与定位（Context & Scope）

DSH 原生 `subagent` 工具要求调用方提供精确的 `provider`、`model` 与 `reasoning_effort` 字符串，并对会话初始化时采样的静态策略校验。实际使用中操作者常以自然语言指代模型（例如 `"Opus 4.5"`、`"dsf 3.2"`、`"glm flash"` 或 ACP Agent 名称），且可用模型目录与原生允许名单会随环境动态变化。

`@pianner/dsh-subagent-routes` 在不替换原生 `subagent`、不自建第二份白名单存储的前提下，注册单一工具 `delegate_with_choice`：实时读取宿主原生允许名单并与当前公布目录取交集，以确定性算法解析自然语言路由并派发原生子智能体。

### 1.1 目标（Goals）
- **G1 — 尊重宿主单一授权真相源**：显式选模严格受制于 `subagentModelSelection.allowedRoutes()`，绝不越权放开未勾选模型。
- **G2 — 实时目录与同会话热生效**：每次显式调用实时采样原生设置与 `llm` 目录，授权增减或模型上下线在同一会话内下一次调用即刻生效。
- **G3 — 确定性可解释解析**：纯函数完成词边界别名扩展、字母/数字原子匹配与编辑距离兜底，零网络调用、零额外 LLM 开销。
- **G4 — 继承模式零干扰**：未提供模型参数时直接沿用父路由继承，不强依赖 `llm` 或允许名单。

### 1.2 非目标（Non-Goals）
- **NG1 — 不提供独立设置 UI 或私有白名单**：授权清单管理完全归口 DSH 原生「子智能体 → Agent 可选择的模型」。
- **NG2 — 不修改已启动子代理模型**：已创建子体固定在其初始路由上。
- **NG3 — 不替换或包裹原生 `subagent` 注册**：保持无副作用增量工具注册，停用即完整恢复原生行为。

---

## 2. 系统全景架构与模块拓扑

### 2.1 系统架构图

```mermaid
flowchart LR
  subgraph DSH["DeepSeek Harness Host (^0.4.0-rc.1)"]
    TOOLS["ctx.tools (register / get 'subagent')"]
    ALLOW["subagentModelSelection.allowedRoutes()"]
    LLM["llm (listProviders / listModels / resolveModelInfo / resolveCallConfig)"]
    SUB["subagents.startActivation (provider: 'spawn')"]
  end

  subgraph PLUGIN["@pianner/dsh-subagent-routes (Pure ESM)"]
    INDEX["src/host/index.js<br/>注册 delegate_with_choice · catalog() 诊断"]
    DELEGATE["src/host/delegate.js<br/>参数校验 · 继承分流 · TOCTOU 复核 · 双轨派发"]
    CATALOG["src/host/catalog.js<br/>allowedRoutes ∩ live llm 目录"]
    RESOLVE["src/host/resolve.js<br/>词边界别名 · 原子覆盖度评分 · 编辑距离"]
  end

  TOOLS <--> INDEX --> DELEGATE
  DELEGATE --> CATALOG --> ALLOW
  CATALOG --> LLM
  DELEGATE --> RESOLVE
  DELEGATE --> SUB
```

### 2.2 模块职责映射表

| 模块文件 | 职责边界 | 所属专题 |
|---|---|---|
| [src/host/index.js](../src/host/index.js) | Cordis 具名导出入口（`name` / `inject` / `apply`）；通过可选 `@deepseek-ai/dsh-tools` 的 `defineTool` 注册 `delegate_with_choice`；导出代码级只读诊断函数 `catalog()`。 | 总览 / [专题一](design/01-allowlist-and-live-catalog.md) |
| [src/host/catalog.js](../src/host/catalog.js) | 采样 `subagentModelSelection.allowedRoutes()`，按需查询 `llm.listProviders()` 与白名单涉及供应商的 `llm.listModels()`，输出精确交集与明确拒绝文案。 | [专题一](design/01-allowlist-and-live-catalog.md) |
| [src/host/resolve.js](../src/host/resolve.js) | 词边界别名扩展（`expand`）、字母/数字原子拆分（`atoms`）、候选多键生成（`keysOf`）与 `MATCH_THRESHOLD = 0.5` 打分排序（`resolve`）。 | [专题二](design/02-fuzzy-resolution-and-dispatch.md) |
| [src/host/delegate.js](../src/host/delegate.js) | `delegateWithChoice()` 入口；参数互斥校验、父路由继承直通、`reasoning_effort` 校验、启动前白名单二次复核（TOCTOU 防护）与 `startActivation` / 原生 `subagent` 双轨派发。 | [专题二](design/02-fuzzy-resolution-and-dispatch.md) |

---

## 3. 核心系统不变量（Core Invariants）

所有代码变更 **MUST** 保持以下系统不变量（由 [scripts/check.mjs](../scripts/check.mjs) 与 `tests/*.test.js` 持续守卫）：

1. **Fail-Closed 授权不变量**：`subagentModelSelection` 缺失、返回 `undefined`、空数组或抛异常时，**MUST** 拒绝所有显式选模请求（`query` / `provider+model`），同时保持无模型参数的父路由继承可用。
2. **白名单与实时目录双重交集不变量**：候选路由 **MUST** 同时存在于当前 `allowedRoutes()` 与 `llm.listModels(provider)`；实时目录新增未授权模型或原生设置移出模型后，下一调用 **MUST** 立即屏蔽。
3. **TOCTOU 启动前复核不变量**：异步读取 `resolveModelInfo()` 校验 `reasoning_effort` 之后、调用 `subagents.startActivation()` 之前，**MUST** 再次读取 `allowedRoutes()` 并经 `llm.resolveCallConfig()` 预检，防止校验窗口内撤权被绕过。
4. **歧义绝不猜测不变量**：`query` 命中多条不同 `provider/model` 路由时，**MUST** 拒绝派发并返回前 3 条候选路由供区分；同一物理路由的多别名键不算歧义。
5. **停用无残留不变量**：插件不写磁盘、不注册客户端界面、不启动定时器；Cordis effect 销毁即撤回 `delegate_with_choice`，宿主数据与原生 `subagent` 零影响。

---

## 4. 核心子系统专题索引

1. **[专题一：原生白名单采样、实时目录交集与单供应商故障隔离](design/01-allowlist-and-live-catalog.md)** — `allowedRoutes` Fail-Closed 状态表、最小范围 `listModels` 探测、ACP 路由纳管与故障隔离策略。
2. **[专题二：词边界模糊解析、参数门禁、TOCTOU 复核与双轨派发](design/02-fuzzy-resolution-and-dispatch.md)** — 别名表与原子评分公式、参数校验矩阵、TOCTOU 二次核验时序、`startActivation` vs 原生 `subagent` 回退契约。

---

## 5. 安全、隐私与风控模型（Security, Privacy & Compliance）

- **授权边界不可绕过**：显式路由完全锚定宿主 `subagentModelSelection.allowedRoutes()`，外部调用方无法通过 `query` 或精确 `provider/model` 枚举或触发未授权供应商（包括 ACP Agent 或本地高成本模型）。
- **零凭据与零持久状态**：插件不接触任何 API Key / Token，不落盘任何配置或会话记录，避免敏感状态侧漏。
- **防泄漏静态门禁**：[scripts/check.mjs](../scripts/check.mjs) 拦截源码与文档中的本机绝对家目录路径、私网 IP 与常见密钥前缀。

---

## 6. 架构决策记录（ADRs & Alternatives Considered）

| ADR | 决策 | 否决的备选方案与原因 |
|---|---|---|
| **ADR-001** | 单一工具 `delegate_with_choice`，移除 `list_subagent_routes` 模型工具与客户端设置页 | 否决 **维护插件私有 `allowedModels` 白名单 + 独立目录工具**（双份授权列表易漂移且引发跨版本设置页耦合；`delegate_with_choice` 的歧义/拒绝对话已内含必要候选，无需额外目录往返） |
| **ADR-002** | 显式路由优先走 `subagents.startActivation(provider: 'spawn')`，无该服务时回退原生 `subagent` | 否决 **劫持或替换原生 `subagent` 工具**（替换内置工具会破坏卸载零残留原则，且易与宿主并发/深度限制机制冲突）；托管派发完整保留父级请求头选项、取消信号与深度限制 |
| **ADR-003** | 纯函数确定性评分（`resolve.js`） | 否决 **由小模型二次翻译自然语言模型名**（引入额外延迟、网络依赖与不确定性幻觉；确定性分词与覆盖度评分 100% 可复现） |
| **ADR-004** | `engines.dsh` 声明为 `^0.4.0-rc.1`，`@deepseek-ai/dsh-tools` 列为可选 `peerDependency` | 否决 **强绑定内部 tool 实现包**（动态导入失败时安全降级为恒等函数，保证在精简宿主或不同 `0.4.x` 小版本下仍可正常装载） |

---

## 7. 兼容性、迁移与回滚设计（Compatibility, Migration & Rollback）

- **1.0.x 兼容迁移**：1.0.0 起移除旧版 `mode`、`use_default_effort` 及插件自建白名单配置卡；授权管理统一回迁至 DSH 原生「插件 → 子智能体」页面。
- **零损失回滚**：停用或卸载本插件后仅注销 `delegate_with_choice` 工具；已运行的原生 `subagent`、子会话树及原生模型选择设置均不受影响。

---

## 8. 测试与验收策略（Testing & Verification Strategy）

### 8.1 自动化门禁（`npm run check`）
1. **静态合规守卫（[scripts/check.mjs](../scripts/check.mjs)）**：校验 `package.json` 导出与 `engines.dsh`、引号化 `cordis.patch.yml`、双语 `locale/*.json` 与 `DETAIL*.md`、图标体积、必需设计文档完整性、相对链接有效性、防泄漏及全量 JS 语法检查。
2. **单元测试矩阵（`tests/*.test.js`，56 项 `node:test` 用例）**：
   - [resolve.test.js](../tests/resolve.test.js)：归一化、词边界防自展（`gemini` 不变 `geminiini`）、原子拆分、ACP Agent 发现与无匹配空结果（11 项）；
   - [catalog.test.js](../tests/catalog.test.js)：实时目录交集、空串等效省略、未授权新增隐藏、移除立即失效、单供应商异常隔离、ACP 缩范围查询（16 项）；
   - [delegate.test.js](../tests/delegate.test.js)：v1 精简接口守卫、无模型继承、模糊/精确+档位托管派发、设置热更新、TOCTOU 校验窗口撤权拦截、参数互斥拒绝、原生 `subagent` 回退及 `@deepseek-ai/dsh-tools@0.4.0-rc.1` 真实 `defineTool` 必填校验（29 项）。

### 8.2 实机与集成验收
- 在运行 DSH `0.4.0-rc.1` 的真实环境中验证：原生设置开关切换即时生效、默认继承父模型、模糊路由派发及 ACP 路由在授权/未授权下的隔离表现。
