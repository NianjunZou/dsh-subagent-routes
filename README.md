# @pianner/dsh-subagent-routes

Fuzzy subagent model routing from the live DeepSeek Harness allowlist and catalog, through one `delegate_with_choice` tool for DeepSeek Harness `^0.4.0-rc.1`.

面向 **DeepSeek Harness (DSH)** 的**子智能体动态选模路由插件（`v1.0.1`）**：在 DSH 原生「子智能体 → Agent 可选择的模型」已保存白名单内，将自然语言模型名（如 `Opus 4.5`、`dsf 3.2`、`glm flash` 或 ACP Agent 名）确定性解析为当前可用的精确 `provider` / `model` 并一次派发；留空时直接沿用父模型。插件不维护第二份白名单，也不增加客户端设置页或持久存储。

## 版本与 DSH 兼容

| 基准 DSH 版本 | 兼容范围（`engines.dsh`） | 本插件版本 |
|---|---|---|
| `0.4.0-rc.1` | `^0.4.0-rc.1`（覆盖 `0.4.x`） | `1.0.1` |

## 安装与更新（npm）

- **首次安装**：在 DSH 中打开 **插件 → 添加插件**，输入 `@pianner/dsh-subagent-routes`，点击 **安装** 并启用。
- **本地开发链接**：通过 DSH 的「插件 → 添加插件」选择本仓库目录。

## 用法概览

```text
delegate_with_choice { description: "检查解析器", prompt: "…" }
  → 未指定模型，直接继承父模型（无需查目录，也不受显式允许名单限制）

delegate_with_choice { description: "实现小改动", prompt: "…", query: "dsf 3.2" }
  → 在已保存允许名单与实时目录交集中模糊匹配；唯一命中即派发

delegate_with_choice { description: "复核", prompt: "…", query: "glm flash", reasoning_effort: "high" }
  → 同上，并校验目标模型公布该思考档位

delegate_with_choice { description: "专项", prompt: "…", provider: "anthropic", query: "opus" }
  → 在指定已授权供应商内收窄范围

delegate_with_choice { description: "精确派发", prompt: "…", provider: "anthropic", model: "claude-opus-4-5" }
  → 精确 provider/model 派发（同样受原生允许名单与实时目录约束）
```

## Documentation

- Developer & AI Agent Guide: [AGENTS.md](AGENTS.md)
- Plugin Contract & Reversibility: [PLUGIN-CONTRACT.md](PLUGIN-CONTRACT.md)
- Contributing Guide: [CONTRIBUTING.md](CONTRIBUTING.md)
- Documentation Map: [docs/README.md](docs/README.md)
- Master System Design Document: [docs/DESIGN.md](docs/DESIGN.md)
  - [01 — Native Allowlist Sampling & Live Catalog Intersection](docs/design/01-allowlist-and-live-catalog.md)
  - [02 — Deterministic Fuzzy Resolution, TOCTOU Guard & Dual-Track Dispatch](docs/design/02-fuzzy-resolution-and-dispatch.md)
- Host External Contracts: [docs/CONTRACTS.md](docs/CONTRACTS.md)
- Engineering Compliance & Upgrade Standards: [docs/STANDARDS.md](docs/STANDARDS.md)
- Plugin Manager Details: [docs/DETAIL.md](docs/DETAIL.md) / [docs/DETAIL.zh.md](docs/DETAIL.zh.md)
- Changelog: [CHANGELOG.md](CHANGELOG.md)
- Security Policy: [SECURITY.md](SECURITY.md)

## Verification

```sh
npm ci
npm run lint
npm run check
```
