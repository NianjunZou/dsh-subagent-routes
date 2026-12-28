# Contributing to `@pianner/dsh-subagent-routes`

感谢参与 `@pianner/dsh-subagent-routes` 开发。请遵循以下工程规范与校验流程。

## 本地开发环境

- Node.js `>=22.19`（Pure ESM，零运行时依赖）
- 安装测试依赖：`npm ci`（安装 `@deepseek-ai/dsh-tools@^0.4.0-rc.1` 与 ESLint）
- 本地链接到 DSH：在 DSH「插件 → 添加插件」选择本仓库根目录即可（请勿手工修改 profile 的 `package.json`）。

## 提交前门禁（Definition of Done）

所有代码与文档改动在提交前必须全部通过以下检查：

```sh
npm run lint
npm run check
npm pack --dry-run --ignore-scripts
```

- 代码规范由 [eslint.config.js](eslint.config.js) 强制校验（`eqeqeq`、`no-var`、`prefer-const`、零未使用变量）。
- 契约、文档链接与防泄漏门禁由 [scripts/check.mjs](scripts/check.mjs) 自动守卫。
- 变更设计或行为时，请按 [docs/STANDARDS.md](docs/STANDARDS.md) 同步更新对应文档与 [CHANGELOG.md](CHANGELOG.md)。

## 提交信息规范

采用 Conventional Commits：`<type>(<scope>): <imperative summary>`（例如 `fix(delegate): recheck allowlist after effort validation`），配合正文说明 What / Why / Verification。
