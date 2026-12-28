---
id: subagent-routes-design-01-catalog
title: '专题一：原生白名单采样、实时目录交集与单供应商故障隔离'
status: active
version: 1.0.1
updated: 2026-12-29
---

# 专题一：原生白名单采样、实时目录交集与单供应商故障隔离

> 返回 [主设计文档](../DESIGN.md) ｜ [文档总目录](../README.md) ｜ 下一篇：[专题二：模糊解析与双轨派发](02-fuzzy-resolution-and-dispatch.md)

**涉及源码**：[src/host/catalog.js](../../src/host/catalog.js)、[src/host/index.js](../../src/host/index.js)

---

## 1. 设计目标与问题域

DSH 旧版设计中，会话创建时采样的静态策略快照与插件自建设置容易引发两类隐患：其一，当授权设置缺失、禁用或抛错时若错误降级为“列出全部模型”，会把未授权路由推荐给模型；其二，单个远端模型供应商的 `listModels()` 暂时不可用时，不应导致其他健康供应商的已授权模型一并消失，也不能顺带扫描未在白名单中的供应商。

---

## 2. Fail-Closed 授权采样状态表

`listLiveRoutes(ctx, initialAllowed)` 按以下严格顺序校验原生授权，任何异常均收口为 `{ routes: [], reason }`：

| 输入状态 | 处理策略 | 返回 `reason` 语义 |
|---|---|---|
| `subagentModelSelection.allowedRoutes` 不存在 | 拒绝显式选模 | 提示未找到宿主子代理模型设置 |
| `allowedRoutes()` 抛出异常 | 捕获并返回错误，**不请求 `llm`** | 反馈设置读取异常详情 |
| `allowedRoutes()` 返回 `undefined` | 判定功能未开启 | 提示宿主未开启子代理模型选择 |
| 返回非数组或空数组 | 判定无授权模型 | 提示宿主未保存可选模型 |
| 任一条目缺少非空 `provider` 或 `model` | 整表拒收，防畸形配置越权 | 提示宿主模型设置格式无效 |

---

## 3. 最小化实时交集与单供应商隔离

1. **去重与按供应商分桶**：遍历合法白名单条目，以 `${provider}/${model}` 去重（保留首条）；对照 `llm.listProviders()` 建立在线供应商索引，**仅对出现在白名单且已注册的供应商**分桶收集目标模型 ID，绝不轮询无关供应商。
2. **单供应商容错**：对分桶后的每个 `providerId` 独立调用 `await llm.listModels(providerId)`；若该次调用抛错或返回非数组，仅跳过当前供应商，继续处理其余供应商。
3. **交集输出形状**：为每条命中的路由构造标准化描述符 `{ provider, providerName, model, name, label }`，同时供 `resolve()` 与代码级只读诊断函数 `catalog()` 消费。
4. **ACP 供应商一视同仁**：ACP 适配器注册的 `acp-<agentId>` 供应商只有被显式保存到原生白名单且当前在线公布时，才会进入交集候选池，未勾选时保持完全不可见。
