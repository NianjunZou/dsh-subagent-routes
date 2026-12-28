---
id: dsh-subagent-routes-agents-guide
title: 'AGENTS.md — @pianner/dsh-subagent-routes 工程协作指南'
status: active
version: 1.0.1
audience: [agent, human]
source_of_truth: true
updated: 2026-12-29
---

# AGENTS.md — `@pianner/dsh-subagent-routes`

> 本文档为面向 AI 编程代理与开发者的**机器优先工程边界与文档路由指南**。完整系统设计见 [docs/DESIGN.md](docs/DESIGN.md)，文档地图见 [docs/README.md](docs/README.md)。

---

## 1. 运行环境与常用命令

- **技术栈**：Pure ESM（`"type": "module"`），Node.js `>=22.19`，零运行时 npm 依赖（`@deepseek-ai/dsh-tools` 为可选 `peerDependency`，测试期在 `devDependencies` 安装）。
- **目标宿主**：DeepSeek Harness `^0.4.0-rc.1`（在 `0.4.0-rc.1` 核验）。
- **常用命令**：
  - 安装测试依赖：`npm ci`
  - 完整检查（manifest、patch、locale/detail、icon、文档完整性与链接、防泄漏及全部单测）：`npm run check`
  - 仅运行单元测试：`npm test`

---

## 2. 按需文档路由（单一真相源原则）

每类事实仅维护于所属层级，避免跨文档重复叙述：

1. **全局架构、目标/非目标、核心不变量、安全模型与 ADR**：[docs/DESIGN.md](docs/DESIGN.md)
2. **专题一：原生白名单采样、实时目录交集与单供应商故障隔离**：[docs/design/01-allowlist-and-live-catalog.md](docs/design/01-allowlist-and-live-catalog.md)
3. **专题二：词边界模糊解析、参数门禁、TOCTOU 复核与双轨派发**：[docs/design/02-fuzzy-resolution-and-dispatch.md](docs/design/02-fuzzy-resolution-and-dispatch.md)
4. **DSH 宿主外部契约真源**：[docs/CONTRACTS.md](docs/CONTRACTS.md)
5. **研发合规基线、文档写作约束与 DoR/DoD 门禁**：[docs/STANDARDS.md](docs/STANDARDS.md)
6. **插件详情页与安全策略**：[docs/DETAIL.md](docs/DETAIL.md) / [docs/DETAIL.zh.md](docs/DETAIL.zh.md) / [SECURITY.md](SECURITY.md)

---

## 3. 工程红线（Boundaries）

### Always（必须遵守）
- 任何代码、manifest 或文档改动收尾前 **MUST** 运行 `npm run check` 且全部通过。
- `cordis.patch.yml` 中带 scope 的包名 **MUST** 加引号：`name: '@pianner/dsh-subagent-routes'`。
- Host 入口 [src/host/index.js](src/host/index.js) **MUST** 使用具名导出（`export const name`、`export const inject`、`export async function apply`），绝不使用 `export default`。
- 显式选模（`query` 或 `provider`+`model`）**MUST** 始终取 `subagentModelSelection.allowedRoutes()` 与 `llm` 实时目录的交集，并在校验 `reasoning_effort` 之后、`startActivation` 之前再次核对允许名单。
- 同一 `query` 命中多条不同 `provider/model` 路由时 **MUST** 列出候选让调用方区分，绝不猜测。
- 未传模型参数时 **MUST** 走父路由继承，不强求 `llm` 或白名单。

### Ask First（先确认再动）
- 新增运行时 npm 依赖，或修改 `package.json` 中的 `dsh` / `engines` 字段。
- 变更 `delegate_with_choice` 参数形状或引入客户端设置页。

### Never（绝对禁止）
- **禁止**在插件侧持久化第二份模型白名单，或在白名单缺失/禁用/报错时兜底放开全量 `llm` 目录。
- **禁止**恢复第二个模型工具（`list_subagent_routes` 仅保留为代码级诊断函数 `catalog()`）。
- **禁止**替换或劫持内置 `subagent` 工具。
- **禁止**在文档中堆砌推理过程、重复兄弟文档规则或标注入库态过时状态标签；统一使用相对路径 Markdown 链接。
- **禁止**在仓库提交 `docs/archive/` 临时草稿、本机绝对家目录路径、私网 IP 或凭据令牌。

---

## 4. Git 提交与文档同步规范

- 采用 Conventional Commits：`type(scope): short summary`（例如 `docs(subagent-routes): align design specs with Google and Hadoop standards`），拆分为可独立通过 `npm run check` 的原子提交。
- 架构、契约或公共行为变更 **MUST** 同步更新 [docs/DESIGN.md](docs/DESIGN.md)、对应 `docs/design/*.md`、[docs/CONTRACTS.md](docs/CONTRACTS.md)、[docs/DETAIL.md](docs/DETAIL.md)、[docs/DETAIL.zh.md](docs/DETAIL.zh.md) 与 [CHANGELOG.md](CHANGELOG.md)。
