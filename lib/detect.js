/**
 * 零配置自动检测：把「宿主在用的供应商路由」映射成「该开哪些额度数据源」。
 *
 * 本模块是**纯函数层**——不打网络、不读文件、不碰 cordis：宿主信息一律由调用方注入，
 * 凭据也由调用方解析成布尔后再传进来。所以规则表能逐条离线测，不需要任何真 Key。
 * 接线在 lib/index.js 的异步层做。
 *
 * 匹配优先级（越靠前越可信，命中即停）：
 *   1. `baseURL` 的 host —— 路由实际打到哪，这是唯一不会说谎的信号；
 *   2. 路由 id / displayName 关键词 —— host 被自建网关反代时兜底；
 *   3. Key 前缀 —— 连 baseURL 都拿不到时的最后线索；
 *   4. 都没有 → 给这条路由挂 `window:<routeId>` 实测源。
 *
 * 两条硬约束：
 *   - **认不准就不开源**。宁可少一张卡，也不能把别家的余额数字顶在某个模型上——
 *     徽标是跟着模型走的，报错的数比没有数恶劣得多。
 *   - **不越权**：用户已经用某个源覆盖过的路由，检测一概不再追加（`coveredRoutes`）。
 */

/** 每家平台的识别规则。`presets` 里的名字必须是 lib/index.js `PRESETS` 的键。 */
export const PLATFORM_RULES = [
  {
    key: 'qwen-token-plan',
    hosts: ['token-plan.cn-beijing.maas.aliyuncs.com'],
    idKeywords: ['token-plan', 'tokenplan', 'qwen-token'],
    // 控制台网关给官方余量；实测窗口只作**兜底**（Cookie 掉了才出现）。
    // 两张一起挂就是"同一个供应商两张余量卡"——一家只该有一张额度卡。
    presets: ['token-plan-console', 'token-plan-window'],
    fallbackPresets: ['token-plan-window'],
    note: '千问 Token Plan（订阅套餐网关）',
  },
  {
    key: 'moonshot',
    hosts: ['api.moonshot.cn', 'api.moonshot.ai'],
    idKeywords: ['moonshot', 'kimi-open', 'kimi-platform'],
    presets: ['moonshot-balance'],
    // host 直接决定区（省一次配置）。区的 host 与币种成对，见 PRESETS['moonshot-balance'].regions。
    regionByHost: {
      'api.moonshot.cn': 'china-mainland',
      'api.moonshot.ai': 'international',
    },
    // 故意不收 `kimi`：kimi.com/code 是另一个产品、另一套端点，撞上去就是报错数字。
    note: 'Moonshot / Kimi 开放平台',
  },
  {
    key: 'openrouter',
    hosts: ['openrouter.ai'],
    idKeywords: ['openrouter'],
    keyPrefixes: ['sk-or-'],
    presets: ['openrouter-credits'],
    note: 'OpenRouter',
  },
  {
    key: 'deepseek',
    hosts: ['api.deepseek.com'],
    idKeywords: ['deepseek'],
    presets: ['deepseek-balance'],
    note: 'DeepSeek 官方',
  },
]

/** 从 URL 取 host；拿不到给空串，不抛。 */
export function hostOf(url) {
  const text = String(url ?? '').trim()
  if (text === '') return ''
  const match = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)/i.exec(text) ?? /^([^/?#]+)/i.exec(text)
  if (match === null) return ''
  return match[1].split('@').pop().split(':')[0].toLowerCase()
}

export function normalizeToken(value) {
  return String(value ?? '').toLowerCase().replace(/[._/]+/g, '-')
}

/* ---------------------------------------------------- 本机 / 局域网判定（030）
 *
 * 「跑在自己机器上的模型服务」不消耗任何套餐额度，本插件不该把它统计进套餐用量，
 * 也不该给它挂一张「实测窗口」卡。但**回环地址本身不是判据**：
 * `@liustack/modlens` 那种「本地反代云套餐」的路由，baseURL 一样是 127.0.0.1，
 * 它消耗的却是真金白银的套餐额度。所以再加一条：这条路由**没有凭据引用**
 * （`apiKeyEnv`）——云侧服务必然靠凭据引用，本机 llama.cpp / ollama 类服务不需要。
 * 两条都成立才算本机；认不准一律照旧计入（少报真实用量比多报本地更糟）。
 */

/** 局域网 / 链路本地的主机名前缀或后缀。 */
const LOCAL_HOST_NAMES = ['localhost', 'localhost.localdomain', 'ip6-localhost', 'ip6-loopback']
// 只认 mDNS / 保留域：`.lan`、`.internal` 这种内网域名常被公司网关用来反代**云端** API，
// 单看名字就摘会让真实套餐用量凭空消失（认不准不摘）。
const LOCAL_HOST_SUFFIXES = ['.localhost', '.local', '.home.arpa']

/** `hostOf()` 的产出（或任何 host 字面量）是不是本地地址。空串 / 畸形一律 false。 */
export function isLocalHost(host) {
  const text = String(host ?? '').trim().toLowerCase().replace(/^\[|\]$/g, '')
  if (text === '') return false
  if (LOCAL_HOST_NAMES.includes(text)) return true
  if (LOCAL_HOST_SUFFIXES.some(suffix => text.endsWith(suffix))) return true
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(text)
  if (v4 !== null) {
    const octets = v4.slice(1).map(part => Number(part))
    if (octets.some(part => part > 255)) return false
    const [a, b] = octets
    if (a === 0 || a === 127 || a === 10) return true            // 0.0.0.0 / 回环 / 10/8
    if (a === 172 && b >= 16 && b <= 31) return true             // 172.16/12
    if (a === 192 && b === 168) return true                      // 192.168/16
    if (a === 169 && b === 254) return true                      // 链路本地
    if (a === 100 && b >= 64 && b <= 127) return true            // CGNAT（Tailscale 之类）
    return false
  }
  // IPv6 字面量：URL.hostname 会带方括号，上面已剥；zone id（fe80::1%eth0）也去掉。
  const v6 = text.split('%')[0]
  if (!v6.includes(':')) return false
  if (v6 === '::1' || v6 === '::') return true
  if (/^f[cd][0-9a-f]{0,2}:/.test(v6)) return true               // fc00::/7 唯一本地
  if (/^fe[89ab][0-9a-f]{0,2}:/.test(v6)) return true            // fe80::/10 链路本地
  return false
}

/** baseURL 是不是指向本机 / 局域网。解析不出来 → false（认不准不摘）。 */
export function isLocalUrl(url) {
  const text = String(url ?? '').trim()
  if (text === '') return false
  try {
    const parsed = new URL(text)
    return isLocalHost(parsed.hostname)
  } catch {
    // 老配置里可能只有 `127.0.0.1:8080` 这种没写协议的写法，退回正则取 host。
    return isLocalHost(hostOf(text))
  }
}

/**
 * 哪些路由是"跑在本机 / 局域网里的模型服务"（030 FR-002）。
 *
 * 三条同时成立才算：① 读得到 profile.baseURL；② host 是本地地址；
 * ③ profile 没有 apiKeyEnv。任一不成立 → 不返回（照旧计入）。
 *
 * @param input
 *   - `routes`：`[{ id }]`（宿主 `llm.listProviders()` 的形状）；
 *   - `profiles`：`{ [routeId]: { baseURL?, apiKeyEnv? } }`。
 * @returns `[{ id, host, by, why }]`，`by` 目前恒为 `"local-baseurl"`。
 */
export function detectLocalProviders(input) {
  const routes = Array.isArray(input?.routes) ? input.routes : []
  const profiles = input?.profiles ?? {}
  const out = []
  for (const route of routes) {
    const id = String(route?.id ?? '').trim()
    if (id === '') continue
    const profile = profiles[id]
    if (profile === undefined || typeof profile.baseURL !== 'string' || profile.baseURL === '') continue
    if (!isLocalUrl(profile.baseURL)) continue
    if (typeof profile.apiKeyEnv === 'string' && profile.apiKeyEnv.trim() !== '') continue
    const host = hostOf(profile.baseURL) || String(profile.baseURL)
    out.push({
      id,
      host,
      by: 'local-baseurl',
      why: 'baseURL ' + profile.baseURL.trim() + ' 是本机 / 局域网地址，且没有 apiKeyEnv（不靠凭据引用）',
    })
  }
  return out
}

/** host 匹配：允许官方域名作为子域出现（自建网关反代常见），但要整段边界对齐。 */
function hostMatches(rule, host) {
  if (host === '' || !Array.isArray(rule.hosts)) return undefined
  return rule.hosts.find(known => host === known || host.endsWith(`.${known}`))
}

function keywordMatches(rule, route) {
  const haystack = [route.id, route.name, route.displayName].map(normalizeToken).filter(part => part !== '')
  return (rule.idKeywords ?? []).some(keyword => haystack.some(part => part.includes(normalizeToken(keyword))))
}

function prefixMatches(rule, keyValue) {
  const text = String(keyValue ?? '')
  return (rule.keyPrefixes ?? []).some(prefix => text.startsWith(prefix))
}

/** 一条路由 × 一条规则 → `{ by, host? }` 或 undefined。 */
function matchRule(route, profile, rule) {
  const host = hostOf(profile?.baseURL)
  const matchedHost = hostMatches(rule, host)
  if (matchedHost !== undefined) return { by: 'baseURL', host: matchedHost }
  // **知道 host 就只信 host**。名字像不是一回事：`deepseek-modlens` 这类路由的 baseURL 指向
  // 本地代理，只是路由名带了别家牌子；按名字认就会把别家的余额数字顶在它头上。
  // 只有 host 完全拿不到时，才降级用路由名 / Key 前缀这两条弱线索。
  if (host !== '') return undefined
  if (keywordMatches(rule, route)) return { by: 'routeId' }
  if (prefixMatches(rule, profile?.keyValue)) return { by: 'keyPrefix' }
  return undefined
}

/**
 * 主入口。
 * @param input
 *   - `routes`：在用路由 `[{ id, name? }]`（宿主 `llm.listProviders()` 的形状）；
 *   - `profiles`：`{ [routeId]: { baseURL?, keyValue? } }`（调用方从宿主设置分节解析；
 *     `keyValue` 只在"必须靠前缀才认得出"的家里传，别把密钥到处传）；
 *   - `hasCredential(preset, route)`：这个源在这条路由上解析得到凭据吗（缺省视为有）；
 *   - `coveredRoutes`：用户已配置的源已经覆盖的路由 id 列表；
 *   - `disabledPresets`：用户用 `enabled:false` 明确关掉的**源名**（不是路由）：这些源一概不再自动开，
 *     但同一路由的实测兜底窗口不受牵连——关一条源不等于关这个供应商；
 *   - `rules`：覆盖默认规则表（测试用）。
 * @returns `{ sources, skipped, uncovered }`：要追加的源、因何没开的源、没被任何规则认出的路由。
 */
export function detectSources(input) {
  const rules = Array.isArray(input?.rules) ? input.rules : PLATFORM_RULES
  const routes = Array.isArray(input?.routes) ? input.routes : []
  const profiles = input?.profiles ?? {}
  const hasCredential = typeof input?.hasCredential === 'function' ? input.hasCredential : () => true
  const covered = new Set((Array.isArray(input?.coveredRoutes) ? input.coveredRoutes : []).map(normalizeToken))
  const disabled = new Set((Array.isArray(input?.disabledPresets) ? input.disabledPresets : []).map(String))
  const grouped = new Map()
  const skipped = []
  const uncovered = []
  // 本机 / 局域网模型（llama.cpp、ollama、LM Studio…）：不计入套餐用量，也不该挂"实测窗口"卡——
  // 那张卡是给"认不出的云端路由"兜底用的。判定只在 profile 能证明是本地且不靠 apiKeyEnv 时成立。
  const localMap = new Map(detectLocalProviders({ routes, profiles }).map(row => [row.id, row]))

  for (const route of routes) {
    const id = String(route?.id ?? '').trim()
    if (id === '') continue
    if (covered.has(normalizeToken(id))) continue
    const profile = profiles[id] ?? {}
    let hit
    for (const rule of rules) {
      const matched = matchRule(route, profile, rule)
      if (matched !== undefined) {
        hit = { rule, matched }
        break
      }
    }
    const localRow = localMap.get(id)
    if (hit === undefined) {
      if (localRow !== undefined) {
        skipped.push({ preset: `window:${id}`, route: id, reason: 'local-route', by: localRow.by, host: localRow.host })
        continue
      }
      uncovered.push(id)
      continue
    }
    const region = hit.matched.host !== undefined && hit.rule.regionByHost !== undefined
      ? hit.rule.regionByHost[hit.matched.host]
      : undefined
    const fallbacks = new Set(hit.rule.fallbackPresets ?? [])
    for (const preset of hit.rule.presets ?? []) {
      if (disabled.has(preset)) {
        skipped.push({ preset, route: id, reason: 'disabled-by-config', by: hit.matched.by })
        continue
      }
      const bucket = grouped.get(preset) ?? { providers: [], region, by: hit.matched, ruleKey: hit.rule.key, fallback: fallbacks.has(preset) }
      if (!bucket.providers.includes(id)) bucket.providers.push(id)
      if (bucket.region === undefined && region !== undefined) bucket.region = region
      grouped.set(preset, bucket)
      if (!hasCredential(preset, id)) {
        skipped.push({ preset, route: id, reason: 'no-credential', by: hit.matched.by })
      }
    }
  }

  const sources = []
  for (const [preset, bucket] of grouped) {
    // 该源在这些路由上一个凭据都没有 → 不开（开了只会挂一张 NoCredentials 错误卡占地方）。
    const usable = bucket.providers.filter(route => hasCredential(preset, route))
    if (usable.length === 0) continue
    sources.push({
      id: preset,
      preset,
      providers: usable,
      region: bucket.region,
      // 兜底源（实测窗口这类）：只有同路由的官方源没开起来时才该出现。凭据在调用方才知道，
      // 所以这里只打标记，去留由 index 定——一家同时挂"官方余量 + 实测"两张卡就是重复显示。
      fallback: bucket.fallback === true,
      detected: { by: bucket.by.by, rule: bucket.ruleKey, host: bucket.by.host ?? null },
    })
  }
  for (const id of uncovered) {
    if (disabled.has(`window:${id}`)) {
      // 仍要在诊断里留痕：路由"没被认出"和"用户关了它的兜底源"是两回事，别让人去查规则表。
      skipped.push({ preset: `window:${id}`, route: id, reason: 'disabled-by-config', by: 'fallback-window' })
      continue
    }
    sources.push({
      id: `window:${id}`,
      window: id,
      providers: [id],
      detected: { by: 'fallback-window', rule: null, host: null },
    })
  }
  return { sources, skipped, uncovered, local: [...localMap.values()] }
}
