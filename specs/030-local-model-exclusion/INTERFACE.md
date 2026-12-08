# 030 — INTERFACE（对外契约 / 纯函数签名 / 诊断字段）

## 1. 配置键（插件 config，row 配置或 `$DSH_HOME/token-plan-quota.json` 均可）

| 键 | 类型 | 默认 | 语义 |
|---|---|---|---|
| `usageExcludeLocal` | boolean | `true` | 是否启用"本机 / 局域网模型"启发式判定（FR-002）。`false` = 只认 `usageExcludeProviders`。 |
| `usageExcludeProviders` | string[] | `[]` | 强制排除的路由 id（不需要 baseURL、不看凭据）。本机服务带了 dummy `apiKeyEnv` 时用这条。 |

## 2. `lib/detect.js`（纯函数层）

### `isLocalHost(host) → boolean`
`host` 形如 `hostOf()` 的产出（小写、不带端口；IPv6 字面量允许带方括号）。
本地：`localhost` / `*.localhost` / `127.0.0.0/8` / `::1` / `0.0.0.0` /
`10/8` / `172.16/12` / `192.168/16` / `169.254/16` / `100.64/10` /
`fc00::/7` / `fe80::/10` / `*.local` / `*.lan` / `*.internal` / `*.home.arpa`。

### `isLocalUrl(url) → boolean`
先按 `URL` 解析取 `hostname`（IPv6 正确去掉方括号），解析失败退回 `hostOf()`；空串 → false。

### `detectLocalProviders({ routes, profiles }) → Array<{ id, host, by, why }>`
- `routes`：`llm.listProviders()` 的形状 `[{ id, name? }]`。
- `profiles`：`{ [routeId]: { baseURL?, apiKeyEnv? } }`（与 `detectSources` 同一形状）。
- `by`：`"local-baseurl"`（FR-002 命中）。
- `why`：给人看的一句依据（如 `baseURL http://127.0.0.1:8080/v1 是本地地址，且没有 apiKeyEnv`）。
- 只返回**同时**通过三条判据的路由；没有 profile / baseURL 解析不到 / 有 `apiKeyEnv` → 不返回。

### `detectSources(input)` 新增可选输入与输出
- 输入 `excludeProviders?: string[]`：显式排除的路由 id（与从 profiles 推出来的本机路由取并集）。
- 输出新增 `local: Array<{ id, host, by, why }>`：本次判定的本地路由（供诊断与下游聚合共用）。
- 行为变化：`uncovered` 里的路由若被判本地，**不再生成** `window:<id>` 源，
  改为 `skipped.push({ preset: "window:<id>", route: id, reason: "local-route", by })`。

## 3. `lib/usage-stats.js`

### `aggregateUsageRange(index, opts)`
`opts` 新增 `excludeProviders?: string[] | Set<string>`。
- 过滤单位是 `day.models` 的键（`provider/model`）按 `"/"` 前缀取的 provider。
- 返回新增 `excluded: { input, output, cacheRead, cacheWrite, calls, steps, tokens }`（形状同 `totals`）。
- 不变量：`totals` = 桶 `totals` 之和 = `models[].totals` 之和 = 全部模型行 − `excluded`；
  不传 `excludeProviders` 时行为与 0.6.2 逐字节一致（`excluded` 全 0）。

## 4. `/usage` 快照（200 响应）

`coverage` 新增字段：

```json
{
  "excluded": { "calls": 23, "tokens": 2259909, "providers": ["strata-local"] }
}
```

- `providers`：**本次判定为排除**的路由 id（启发式 ∪ 显式），与"区间内是否真的出现过"无关。
- `calls` / `tokens`：区间内被摘掉的真实计数（无 → 0）。
- `tools.usage`（`token_plan_quota action=usage`）沿用同一份 `coverage`，不额外加字段。

`emptyReason` 新增取值 `"only-local-usage"`（区间内只有被摘掉的调用），
此时 `hint` / `hintEn` 说明"本机模型不计入套餐用量"。

## 5. `/summary` 的 `detection`

新增 `detection.local: Array<{ id, host, by, why }>`；
新增 `detection.skipped[]` 里的 `reason: "local-route"` 行。

## 6. 客户端

- 脚注行：`data-usage-local-excluded="{calls}"`，文本用 `copy.usageLocalExcluded`
  （zh：`本机 / 局域网模型 {n} 次调用（{tokens} tokens）未计入套餐用量`；
  en：`{n} local/LAN model calls ({tokens} tokens) excluded from plan usage`）。
- 仅在 `coverage.excluded.calls > 0` 时追加，其余情况 DOM 与 0.6.2 完全一致。
