# 030 — 本机 / 局域网模型不计入套餐用量

- **状态**：实现中（Context → Plan 已完成）
- **上游**：006（用量统计）、009（兜底扫描）、015/019（按模型拆分）已上线；本规格只改"哪些调用该计入"
- **一句话**：把**跑在本机或局域网里的模型服务**从用量统计、实时账本与自动检测里摘出去；
  判据保守到"认不准就照旧计入"，宁可少摘，也不能把真实套餐用量摘掉。

## 1. 用户故事

> 我用本机跑的 Strata（qwen4-35b-a3b）当低成本档，它**不走任何套餐**。
> 但插件的用量屏把它算成了套餐用量（本月 +23 次 / 2.26M tokens，还排进"按模型用量"），
> 面板里还给它挂了一张「实测窗口」卡。本机模型的数字不该出现在套餐口径里。

本机模型与"本地反代云套餐"（modlens 那种）在拓扑上长得很像：都是 `baseURL` 指向 127.0.0.1。
一刀切按回环地址判本地，会把 modlens 那 3582 次**真实消耗套餐额度**的调用也摘掉——
那比多算本地更糟（少报真实用量）。所以判据必须再要一条"这条路由到底有没有凭据引用"。

## 2. 功能需求

- **FR-001 本机 host 判定**（`lib/detect.js` 纯函数 `isLocalHost(host)`）：
  回环（`127.0.0.0/8`、`::1`、`localhost`、`*.localhost`）、私有/链路本地
  （`10/8`、`172.16/12`、`192.168/16`、`169.254/16`、`100.64/10`、`fc00::/7`、`fe80::/10`）、
  局域网名（`*.local`、`*.lan`、`*.internal`、`*.home.arpa`）→ true；公网域名/IP、空串、畸形 → false。
- **FR-002 本机路由判定**（`detectLocalProviders({ routes, profiles })`）：
  三条**同时**成立才算本机：① 能拿到该路由 profile 的 `baseURL`；② host 是 FR-001 的本地地址；
  ③ 该 profile **没有** `apiKeyEnv`。任一不成立 → 照旧计入（认不准不摘）。
- **FR-003 显式覆盖**：`usageExcludeProviders`（路由 id 数组）强制排除，不需要 baseURL；
  `usageExcludeLocal: false` 关掉 FR-002 的启发式（只留 FR-003 的显式清单）。
- **FR-004 聚合过滤**：`aggregateUsageRange(index, { excludeProviders })` 按 `modelId` 的 provider 前缀
  过滤日桶与模型行；返回 `excluded`（被摘掉的计数）。三条恒等式（区间 = 桶和 = 模型和）在过滤后仍成立。
- **FR-005 快照与工具**：`/usage` 与工具输出的 `coverage.excluded = { calls, tokens, providers }`。
- **FR-006 全本地区间**：区间内没有任何计入的调用、但有被摘掉的调用时，
  `emptyReason = "only-local-usage"`，并给出中英 hint，而不是笼统的 `no-usage-in-range`。
- **FR-007 自动检测不挂卡**：本机路由不再自动生成 `window:<id>` 实测卡；
  `detection.skipped` 记 `reason: "local-route"`，`detection.local` 列出被判本地的路由与依据。
- **FR-008 实时账本**：`recordUsage` 对本机路由不写月账本、不开套餐窗口、不写降级日桶；
  `recentCalls`（吞吐 / TPM 观测）**保留**——那是性能观测，不是计费口径。
- **FR-009 界面**：用量屏脚注多一行「本机 / 局域网模型 `{n}` 次调用（`{tokens}` tokens）未计入套餐用量」，
  仅在被摘掉的调用 > 0 时渲染（`data-usage-local-excluded`），中英成对。
- **FR-010 口径边界**：过滤依据是**当前路由拓扑**，不改索引 schema、不迁移历史数据。
  删掉本地路由之后，它的历史记录会重新计入；要长期钉住就把路由 id 写进 `usageExcludeProviders`。

## 3. 非目标

- 不改 `USAGE_INDEX_VERSION`（索引仍记全部调用，只在下游聚合时过滤）。
- 不做"按模型名/模型 id 前缀"的排除（模型 id 会变，路由才是稳定的那一层）。
- 不动官方账号侧对照（008）：那是账号级真值，本就含别的设备。
- 不摘 `recentCalls`（吞吐/速度徽标）里的本机调用。

## 4. 成功判据

- **SC-001** `isLocalHost` 表驱动：六类本地形态为 true；公网域名、公网 IP、空串、`999.1.1.1`、`not a host` 为 false。
- **SC-002** `strata-local` 形状（`http://127.0.0.1:8080/v1` + 无 `apiKeyEnv`）判本地；
  同一 baseURL **带** `apiKeyEnv`（本地反代云套餐）不判本地；**无 profile** 的 `modlens-*` 路由不判本地。
- **SC-003** 排除后 `totals` = 桶和 = 模型和 = 未排除模型行之和；`excluded` 恰等于被排除行之和。
- **SC-004** 快照 `coverage.excluded.calls > 0`，且 `models` 里没有该 provider。
- **SC-005** 全本地区间：`totals.calls === 0` 且 `emptyReason === "only-local-usage"`。
- **SC-006** `applyAutoDetect`：本地路由不再产出 `window:<id>` 源，`skipped` 里有 `local-route`。
- **SC-007** 客户端：`excluded.calls > 0` 才多一行脚注；`0`/缺失时零 DOM（既有 4 张用量截图逐像素不变）。
- **SC-008** `npm run check` 全绿，且是最后一次编辑之后跑出来的输出。
