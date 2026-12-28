---
id: dsh-subagent-routes-standards
title: '研发合规基线、文档规范与迭代升级 SOP'
status: active
version: 1.0.1
target_host: 'DeepSeek Harness ^0.4.0-rc.1'
updated: 2026-12-29
---

# 研发合规基线、文档规范与迭代升级 SOP

> 返回 [文档总目录](README.md) ｜ 主设计文档：[DESIGN.md](DESIGN.md) ｜ 外部契约：[CONTRACTS.md](CONTRACTS.md)

本文档定义 `@pianner/dsh-subagent-routes` 的 **DSH 插件合规基线、文档编写规范（Agent / Google / Hadoop 对齐）与变更升级门禁（DoR / DoD）**。

---

## 1. DSH 插件合规基线

1. **声明面最小化**：Host 根 `inject` 仅声明 `['tools']`；`llm`、`subagents` 与 `subagentModelSelection` 全部按需通过 `ctx.get(...)` 读取。
2. **零运行时依赖与零持久化**：`package.json` 不含运行时 `dependencies`，`@deepseek-ai/dsh-tools` 仅列在可选 `peerDependencies` 与测试 `devDependencies`；插件不在磁盘保存任何状态。
3. **无客户端侵入**：不注册任何 Client slot 或设置表单，所有授权配置统一走宿主原生页面。
4. **插件详情页**：`locale/{en,zh}.json` 分别指向 [DETAIL.md](DETAIL.md) 与 [DETAIL.zh.md](DETAIL.zh.md)。

---

## 2. 文档分层与质量规范

1. **单一归属原则（One Home Per Fact）**：全局架构与 ADR 归 [DESIGN.md](DESIGN.md)，子系统状态机与算法/边界矩阵归 `docs/design/*.md`，宿主契约归 [CONTRACTS.md](CONTRACTS.md)，代理操作边界归 [AGENTS.md](../AGENTS.md)；各处通过相对链接互指，不重复抄写同一规范。
2. **Slop 防护清单**：文档描述现行行为（使用现在时态，不保留“已实现/待定”类过程状态标签、调试流水账或冗余铺垫）；变更历史统一记入 [CHANGELOG.md](../CHANGELOG.md)。
3. **链接与脱敏**：全部跨文档引用使用相对路径并由 [scripts/check.mjs](../scripts/check.mjs) 校验存在性；禁止出现本机绝对家目录路径、私网 IP 或凭据令牌。

---

## 3. 变更门禁（DoR / DoD）

### 开发前（DoR）
- 凡调整 `delegate_with_choice` 参数名、白名单语义或回退优先级，需先确认不影响既有模型调用方与宿主原生 `subagent` 约定。
- 新增 `resolve.js` 别名须补充「不误伤长模型名」的词边界单测。

### 交付前（DoD）
- **原子提交**：按功能/契约/文档拆分 commit，遵循 Conventional Commits。
- **全量校验**：执行 `npm run check`（运行 [scripts/check.mjs](../scripts/check.mjs) + 全部 56 项 `node:test`）与 `git diff --check` 零报错。
- **文档同步**：公共行为或契约变化同步更新 [DESIGN.md](DESIGN.md)、对应 `docs/design/*.md`、[CONTRACTS.md](CONTRACTS.md)、[DETAIL.md](DETAIL.md)、[DETAIL.zh.md](DETAIL.zh.md) 与 [CHANGELOG.md](../CHANGELOG.md)。

---

## 4. DSH 升级 SOP

1. 检查运行版 DSH `Runtime.getVersion` 与 `subagentModelSelection` / `llm` / `subagents` 服务签名是否变化。
2. 同 minor 线（`0.4.x`）只需重新跑 `npm run check` 与真实宿主冒烟；跨 minor 线（如 `0.5.0`）须先更新 [CONTRACTS.md](CONTRACTS.md) 与 `engines.dsh` / `@deepseek-ai/dsh-tools` 范围，再发布新版本。
