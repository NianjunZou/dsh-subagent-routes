# Plugin Contract — `@pianner/dsh-subagent-routes`

本契约定义 `@pianner/dsh-subagent-routes` 对 DeepSeek Harness（DSH `^0.4.0-rc.1`）的宿主接入边界、授权归属与停用可逆性保证。

## 1. 宿主依赖与数据归属

| 能力 / 数据 | 归属方 | 插件访问方式 |
|---|---|---|
| 工具注册与内置 `subagent` | DSH Host（`ctx.tools`） | 硬依赖 `inject = ['tools']`，注册 `delegate_with_choice`，不替换内置 `subagent` |
| 允许的模型路线 | DSH Host（`ctx.get('subagentModelSelection')`） | 可选只读采样 `allowedRoutes()`，插件不另存第二份白名单 |
| 实时供应商与模型目录 | DSH Host（`ctx.get('llm')`） | 仅对白名单内供应商按需调用 `listProviders`/`listModels`/`resolveModelInfo`/`resolveCallConfig` |
| 托管子智能体派发 | DSH Host（`ctx.get('subagents')`） | 优先走 `startActivation(provider: 'spawn')`，缺失时回退原生 `subagent` |

## 2. 生命周期与停用无残留保证

1. **零副作用装配**：`apply(ctx)` 仅注册单一工具，不读取 `llm` 或 `subagentModelSelection`，不写磁盘、不注册客户端界面。
2. **Fail-Closed 授权边界**：原生白名单缺失、未开启或读取异常时，拒绝显式选模并保持父路由继承独立可用。
3. **停用无残留**：卸载或停用本插件立即撤回 `delegate_with_choice` 工具，对 DSH 原生 `subagent`、既有子会话树与原生模型设置无任何残留影响。
