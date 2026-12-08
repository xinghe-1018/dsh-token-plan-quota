# 030 — 实施计划

## 分层（自下而上，每层可独立测试）

1. **纯函数 `lib/detect.js`**：`isLocalHost` / `isLocalUrl` / `detectLocalProviders`；
   `detectSources` 接 `excludeProviders` 与 `local`，uncovered 的本地路由不再开 window 源。
2. **聚合 `lib/usage-stats.js`**：`aggregateUsageRange` 收 `excludeProviders`，返回 `excluded`；
   用"日桶计数器 − 被排除模型行"的减法保持三恒等式（索引不变式是 日桶 = Σ模型行）。
3. **接线 `lib/index.js`**：
   - `DEFAULTS` 加 `usageExcludeLocal` / `usageExcludeProviders`；
   - `readRouteTopology(ctx)`（抽自 `applyAutoDetect` 的 routes+profiles 读取）；
   - `resolveUsageLocalProviders(config, ctx)` → `Map<id, {host, by, why}>`（模块级缓存，随快照刷新）；
   - `buildUsageSnapshot` 传 `excludeProviders`，写 `coverage.excluded`，加 `only-local-usage` 分支；
   - `recordUsage` 对本机 provider 只记 `recentCalls`，不写账本 / 窗口 / 降级日桶；
   - `buildInstanceCard` 过滤本机 provider 的历史月账本行（账本里可能还留着旧行）；
   - `applyAutoDetect` 把 `excludeProviders` 传给 `detectSources`，并把 `local` 放进诊断。
4. **渲染 `lib/client.js`**：脚注一行（仅 > 0），中英 copy 成对。
5. **测试 `test/host.mjs` / `test/client.mjs`**：表驱动 + 形状用例 + 恒等式 + 诊断 + 渲染。
6. **文档**：README / README.en 的用量统计口径、CHANGELOG Unreleased、本 spec 三件套。

## 关键取舍

- **为什么不纯按 loopback 判本地**：modlens 那种"本地反代云套餐"路由的 `baseURL` 也是 127.0.0.1，
  但它真的消耗套餐额度。所以再加"没有 `apiKeyEnv`"这条：云侧服务必然靠凭据引用，
  本机 llama.cpp / ollama 类服务不需要。**认不准就照旧计入**——少报真实用量比多报本地更糟。
- **为什么不落盘"曾经是本机"的集合**：那会让一次误判永久生效且没有撤销入口。
  代价是删掉本地路由后历史记录会回来，用 `usageExcludeProviders` 显式钉住即可（FR-010）。
- **为什么过滤放在聚合层而不是折叠层**：折叠层过滤会把历史写脏且不可逆；
  聚合层过滤天然支持"判定规则改了、历史数字跟着改"，也不动索引 schema 与版本。
- **为什么不摘 `recentCalls`**：吞吐 / TPM 是性能观测（本机模型的解码速度一样是真实指标），
  与套餐计数是两回事；摘掉会让速度徽标在本机档位下变空白。

## 风险

- `settings.get(settingsNs)` 在个别宿主上拿不到 profile → 本机路由认不出 → 数字回落为"计入"（不会崩，只是没摘干净）。
- 本机服务若配了 dummy `apiKeyEnv` → 不摘；文档指向 `usageExcludeProviders`。
- 改动落在 lib 下，运行中的实例要重载插件 / 重启应用才生效（link 插件）。
