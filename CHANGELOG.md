# Changelog

## 1.0.1 — 2026-12-29

- **工程结构与规范化**：按独立 DSH 插件仓库规范重组为 `@pianner/dsh-subagent-routes`，迁移源码至 `src/host/`，补齐 `icon.svg`、`PLUGIN-CONTRACT.md`、`CONTRIBUTING.md`、`SECURITY.md`、`AGENTS.md`、`eslint.config.js`、`.github/workflows/{ci,publish}.yml`、`docs/{README,DESIGN,CONTRACTS,STANDARDS,DETAIL,DETAIL.zh}.md`、`docs/design/*.md` 与 `scripts/check.mjs`，对齐 `engines.dsh: ^0.4.0-rc.1` 并清理全部私有测试样例命名；`apply()` 返回工具注销 disposer，支持无残留停用验证。
- **白名单与实时目录严格交集**：`delegate_with_choice` 的模糊及精确选模必须先通过 DSH 原生的子智能体模型允许名单，再与当前供应商公布目录取交集；校验档位后、启动子体前再次复核白名单防止撤权绕过。
- **继承语义不变**：未指定模型时走父路由继承，不强依赖 `llm` 或白名单；省略档位用模型默认；56 项离线单测与 `scripts/check.mjs` 全部通过。

## 1.0.0 — 2026-12-18

- **收敛单一工具入口**：主模型接口只留 `delegate_with_choice`；`list_subagent_routes` 不再注册为模型工具，目录查询保留为代码级诊断函数 `catalog()`。
- **移除插件自建设置与提问路径**：移除旧配置项、客户端设置页与 `userQuestions` 提问路径；模型授权统一归口 DSH 原生「子智能体 → Agent 可选择的模型」。

## 0.7.1 — 2026-12-15

- `resolve()` 模糊匹配加入 provider ID 与 provider 显示名，支持按 Agent 名称发现并筛选 ACP 路由（如 `acp-<agentId>`），并支持 `provider` + `query` 组合缩小范围。

## 0.7.0 — 2026-12-15

- 模型目录改为每次调用实时读取 `llm.listProviders()` / `llm.listModels()`；显式路由经 `subagents.startActivation` 托管派发并在启动前通过 `llm.resolveCallConfig` 校验。

## 0.5.0 — 2026-11-18

- 新增 `reasoning_effort` 参数，校验模型公布档位后透传。

## 0.2.0 — 2026-11-09

- 引入确定性模糊解析器 `resolve()`：词级别名扩展 + 字母/数字原子匹配 + 编辑距离兜底。

## 0.1.0 — 2026-11-09

- 初始版本：提供子智能体模型目录查询与路由辅助。
