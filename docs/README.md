---
id: dsh-subagent-routes-docs-index
title: '@pianner/dsh-subagent-routes 设计文档总目录'
status: active
version: 1.0.1
target_host: 'DeepSeek Harness ^0.4.0-rc.1 (verified on 0.4.0-rc.1)'
updated: 2026-12-29
---

# `@pianner/dsh-subagent-routes` 设计文档体系

本目录是 `@pianner/dsh-subagent-routes` 的**唯一权威技术文档真源**，参照 **Google Engineering Design Doc** 与 **Apache Hadoop Specification** 范式组织，各层次职责单一、互不重复。

---

## 文档地图

| 文档 | 角色定位 | 适用读者 |
|---|---|---|
| [AGENTS.md](../AGENTS.md) | 工程协作红线、常用命令与 AI 代理检索路由 | AI Agent / 协作者 |
| [DESIGN.md](DESIGN.md) | **主设计文档**：背景目标、非目标、系统全景架构、RFC 2119 核心不变量、安全模型、架构决策记录（ADR）、兼容性与验收策略 | 架构师 / 研发 / 审稿人 |
| [design/01-allowlist-and-live-catalog.md](design/01-allowlist-and-live-catalog.md) | **专题一**：Fail-Closed 白名单采样、`allowedRoutes ∩ live llm` 交集与单供应商故障隔离 | 研发 / 安全评审 |
| [design/02-fuzzy-resolution-and-dispatch.md](design/02-fuzzy-resolution-and-dispatch.md) | **专题二**：词边界模糊解析数学模型、参数门禁、TOCTOU 二次核验与托管/原生回退派发 | 研发 / 调度评审 |
| [CONTRACTS.md](CONTRACTS.md) | **外部契约真源**：经 `cordis_inspect` 核验的 DSH `^0.4.0-rc.1` 宿主服务契约 | 研发 / 升级维护者 |
| [STANDARDS.md](STANDARDS.md) | **研发与迭代规范**：DSH 插件合规基线、文档写入/Slop 检查规范、DoR/DoD 门禁及升级 SOP | 维护者 / AI Agent |
| [DETAIL.md](DETAIL.md) / [DETAIL.zh.md](DETAIL.zh.md) | DSH 插件管理器详情页元信息（由 `locale/en.json` 与 `locale/zh.json` 引用） | 终端用户 |

---

## 按场景阅读路径

| 场景 | 推荐路径 |
|---|---|
| **架构评审 / 快速理解全局设计与 ADR** | [DESIGN.md](DESIGN.md) → 按需深入 `design/01..02` |
| **排查模型列表为空、未授权隔离或单供应商异常** | [design/01-allowlist-and-live-catalog.md](design/01-allowlist-and-live-catalog.md) |
| **排查别名匹配、歧义拦截、档位校验或原生回退** | [design/02-fuzzy-resolution-and-dispatch.md](design/02-fuzzy-resolution-and-dispatch.md) |
| **核查 DSH 宿主版本升级兼容性** | [CONTRACTS.md](CONTRACTS.md) → [STANDARDS.md](STANDARDS.md) |
