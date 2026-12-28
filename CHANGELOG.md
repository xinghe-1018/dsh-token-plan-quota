# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[semantic versioning](https://semver.org/).

本文件按 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 格式维护。

## [Unreleased]

## [0.6.7] - 2026-12-29

### Fixed

- **单模型换算被漏表模型严重稀释（2026-12-29 实机）**：换算卡「如果只用单个模型 deepseek-v4.1-flash-1017」显示 18.10 亿 tokens，而官方 80000 Credits 的混合均值是 33.52 亿——账号实际用了 1214（5.76 亿）与 qwen4-max（2.54 亿），这两行不在 `MODEL_PRICE_PER_MTOKENS` 里：它们的 tokens 计入已用 Credits，却不计入估算的成本分子，导致每 Credit 价目成本被压低近半。补入 `deepseek-v4.1-flash-1214`（忙时 2 / 0.04 / 8，2026-12-29 官网忙时页核实）与 `qwen4-max`（10 / 0.5 / 30，页面无忙闲价差），`MODEL_PRICE_VERIFIED_AT` 更新为 `2026-12-29`；未知模型（如 qwen4-max-preview）仍不估算。按本机 12-01–12-29 用量，1017 估算回到约 60.8 亿；回归测试钉住三行混合下的 `estimate.tokens` 与分项和。
- **本机模型排除在 DSH 0.2.x 上静默失效（2026-12-29 实机）**：030 的路由 profile 只从 `settings.get(ns)` 读，而当前 DSH 的 `settings` 服务只有 `describe()`，旧代码永远拿不到 `baseURL`，`strata-local` 仍出现在换算卡模型行/选型 chips 里。现在兼容 `describe()`（`[{ ns, value }]`，沿 `settingsPath` 下钻 `providers` 字典，独立 provider 行同样可读）并保留 `get()` 老宿主路径；只取 `baseURL` / `apiKeyEnv`，不读取或输出 headers。补齐无 `get()` 的真实形状回归测试（字典路由、独立行、回环反代不误摘）。

## [0.6.6] - 2026-12-25

### Fixed

- **`/probe` 的 console 源不再总是返回 `resolved is not defined`**：控制台源分支把探针凭据写成了只在 `applyAutoDetect` 作用域存在的变量，错误被外层 catch 成 200 JSON，排查时只看到一句莫名其妙的 ReferenceError。现在改用该分支自己的 `secProbe.secToken` 与显式覆盖值，并补 console probe 的回归用例。
- **空同步不再每 5 分钟重写一次用量索引**：此前每轮同步结束都会推进 `updatedAt` 并整份 `JSON.stringify` 写盘，即使一个会话都没变（本机索引约 152 KB，一天 288 次等于白写约 44 MB）。现在只有会话/日桶内容真的变化或有旧会话被修剪时才推进 `updatedAt` 并落盘；没有变化的轮次只读不写。
- **兜底目录扫描不再每轮都遍历全部会话目录**：宿主 `list()` 正常时已给全量清单，旧实现仍在每轮去 `$DSH_HOME/sessions` 枚举并 stat 三百多个目录（本机实测占 no-op 同步的绝大部分时间）。现在常规轮次只在启动首轮、每 6 小时或上一轮还有未扫积压时补扫目录，其余轮次跳过且不误报；`list()` 失败时仍强制扫，漏会话照常被救回。
- **回填不再被 5 分钟定时器切成多段**：单轮 64 MB 预算用完但本轮确实补到了会话时，后台立即接力下一轮，直到没有积压；某一轮没有进展（`rescued = 0`）立即停，避免卡死。预算仍逐文件让出事件循环。
- **`/usage` 默认响应去掉每个日桶里重复的 `models`**：客户端只用顶层 `models` 总表，日桶里的模型拆分没人读却占了约一半载荷（实测 30 天区间 14,374 → 6,718 字节）。默认不再返回，需要逐日模型拆分时传 `?include=bucketModels` 取回；顶层 `models` 与所有既有字段不变。
- **官方用量改为按天缓存 + 有界并发，不再每次重查整段**：同一天的数据在 TTL 内被任意重叠窗口复用，只回源缺的日期；整段命中时不读凭据、不发上游请求。缺片回源最多 2 路并发；节流改为串行排队，两个并发调用不会算出同一个等待时刻一起发请求（并补 3 片回源的间隔回归），仍受最小请求间隔约束；任一分片失败整轮不写逐日缓存，避免把半份数据当完整。`coverage` 新增 `cached` / `fetchedChunks` / `reusedDays`；`fresh=1` 仍忽略缓存整段回源。

## [0.6.5] - 2026-12-23

### Changed

- **许可证改为 MITNC-1.0（MIT + NO CLAUDE）**：仓库由 MIT 改为 `MITNC-1.0`——除 Anthropic, PBC 及其关联方、代表其行事的个人与承包商、由其控制的爬虫、训练/评测管线、产品及内部研究模型（「除外方」）之外仍按 MIT 风格条款授权，对除外方不授予任何权利，并保留文本与数据挖掘权。变更自本提交起生效；此前已发布的 npm 版本仍按其发布时的 MIT 授权。

## [0.6.4] - 2026-12-15

### Tests

- **折算卡模型选型补回归：只出云端模型（030，无行为变化）**：`/usage-credits` 的 `ratio.models`（「如果只用单个模型」的选型 chips 与「每个模型各自的比值」）此前没有直接测试钉住。本版补上：用排除本机模型后的快照调 `composeCreditsToken`，断言 `ratio.models` 与快照同序同 id、不含 `strata-local`，且本机 tokens 不进 local 总量；README 的断言数随之从 1124 更新为 1128。行为本身在 0.6.3 的 030 修复里已经生效，这里只是把链路固定下来。

## [0.6.3] - 2026-12-08

### Fixed

- **本机模型被算进套餐用量（030，2026-12-08 实机）**：本机 `strata-local`（llama.cpp，`http://127.0.0.1:8080/v1`）
  的 23 次调用被折进用量统计，区间总量与模型排行里混进 968,635 input / 104,915 output tokens，看起来像套餐被本机吃掉一块。
  现在自动判定**本机 / 局域网模型**并把它排除在套餐用量之外：判定要三条同时成立——读得到路由的 `baseURL`、
  host 落在回环或私有网段、且该路由**没有 `apiKeyEnv` 凭据引用**。故意不看「host 是不是回环」一条就下结论：
  回环上的云套餐反代（modlens，带 `apiKeyEnv`，实测 3,582 次真实套餐调用）必须照常计入，认不准就不排除——
  少算真实用量比多算本地更糟；`.lan` / `.internal` 这类常被公司网关用来反代云端 API 的后缀也不摘。
  排除发生在**聚合层**（`aggregateUsageRange` 的 `excludeProviders`）：索引仍全量折叠、历史可逆；
  被排除的量以脚注写在统计屏底部（「另有 N 次本机 / 局域网模型的调用…未计入套餐用量」，中英成对），
  区间内只有本机调用时空态明说「不计入套餐用量」而不是画 0。月账本、窗口实测与实例卡同样不再记本机调用
  （`recentCalls` 仍保留，那是吞吐观测不是计费）；自动检测也不再给本机路由挂 `window:<provider>` 卡。
  新增配置 `usageExcludeLocal`（默认 `true`）与 `usageExcludeProviders`（默认 `[]`，给带 dummy `apiKeyEnv` 的本地服务兜底）。
  回归测试：`isLocalHost` 判定表、三种路由形态（本机 / 带凭据的回环反代 / 无 profile）、聚合三恒等式在排除后仍成立、
  `coverage.excluded`、`only-local-usage` 空态、账本与实例卡过滤、客户端脚注中英与 0 值不渲染。
- **控制台会话失效被误报成 `MissingSecToken`，把人一直引向手抄 `secToken`（2026-12-04 实机）**：票据
  `login_qianwenai_ticket` 在场时，`tool/user/info.json` 会直接回 `code=ConsoleNeedLogin`（控制台前端见到这个码就
  throw `You need to log in.`），此时 `secToken` 压根不会签发、网关也回 `BailianGateway.Login.NotLogined`；
  旧版把这一支并进 `no-token` → `MissingSecToken`，而那条提示教用户手抄 `BAILIAN_CONSOLE_SECTOKEN`，
  对死会话永远无效（症状是「重抄十遍 Cookie 与 secToken 都不动」）。现在 `ConsoleNeedLogin` 先于 `no-token` 判定，
  单独报 **`ConsoleSessionExpired`**：正文点名上游的码，并明说「没拿到 sec_token 只是结果、手抄救不回来」，
  提示改成重新登录订阅页 → F5 → 重抄整行 Cookie（`sec_token` 仍自动取）；官方用量侧同步把新码归进
  `official-login-expired`。回归测试用本地 mock 覆盖四支（`ConsoleNeedLogin` / `no-token` / `http-503` / 缺票据），
  并断言 canary 值与 `requestId` 都不进文案。

## [0.6.2] - 2026-11-30

### Fixed

- **徽标浮层底栏与面板上半颜色不一致（029⑤，实机反馈）**：玻璃皮肤类插件（如 wallpaper-engine-glass）把宿主令牌
  `--dsw-alias-bg-overlay` 改写成 `color-mix(…, transparent)`，而 021 的底栏为了挡住身后滚过的内容，
  也刷了一遍同一个令牌——半透明色合成两次，底栏就比面板上半暗一截（平坦亮底实测面板 `rgb(49,53,73)`、
  底栏 `rgb(35,36,46)`）。改成**结构分离**：滚动内容独立进 `.tpq-scroll`，底栏作为 `.tpq-body` 的 flex 兄弟
  留在滚动区之外，**不再自带背景**，透出的就是面板那一层，上下永远同色，玻璃观感也保住。
  顺带修悬浮态底栏被裁：body 默认 content-box，`height:100%` 之外再加 24px 内边距，比面板高出 24px，
  底栏被面板的 `overflow:hidden` 切掉下半截；补一条 `box-sizing:border-box` 后底栏完整可见。
  底栏在锚定态因此下移 12px、贴齐面板内底边（正是 021 负外边距的本意，旧 sticky 约束把它顶高了）。
- **徽标悬停提示的来源说明在英文界面仍是中文（029② 的第四个渲染点，随 029④ 一并修）**：② 把卡头 `headerTitle`、
  `.tpq-hint`、`.tpq-note` 三处改成按界面语言取字段，漏了徽标自己的 `title`——它末尾也挂一句「来源: …」。
  现在同样走 `fieldOf(card, "sourceNote")`（缺英文回落中文，与浮层同口径）；判断"有没有这一行"仍看中文字段在不在。
  补 5 条客户端用例：英文取 `sourceNoteEn` / 中文仍中文 / 缺 En 回落 / 名字走 `labelEn` / 没有来源说明就不印那一行。
- **内部结构：三条取数管线共用一份骨架 + 嵌套三元清零（029④，对外行为零变更）**：
  ① 用量整页屏的本机 / 官方 / Credits 三条管线过去各抄一份「序号 + AbortController + 超时 + 落地闸」，
  改一处口径要同时改三处。现在抽成同文件内的 `useSequencedFetch(aliveRef, timeoutMs)`，三处各实例化一次；
  `fetchUsage` / `fetchOfficial` / `fetchCredits` 三个入口名与签名保留，请求时序（占序号 → 作废上一条 → 装 controller →
  写 loading → 起超时 → 发请求）逐字不变，卸载与迟到回包的落地闸仍是两条出口各一份。传输层取错误码的两份重复三元
  合并成纯函数 `failureCode(failure, fallback)`，两家各传自己的兜底码。
  ② 嵌套三元：规格按逐行启发式记的是 5 处，用 acorn 解析复核（跳过嵌套函数体，与 ESLint `no-nested-ternary` 同语义）
  实为 **18 处**，已全部改成顺序语句，复核归零。两处语义特意保住：Credits 模型 id 不多读一次 `item.id`；
  区间副标题在 `snapshot` 为 null 时**不调** `usageRangeText`（原表达式是短路的）。
  ③ 顺带修两条**跨月假红**（在改动前的 HEAD 上同样红，不是本轮改出来的）：客户端「重试的仍是失败的那个月」
  改成先记下失败请求里的月份再比对（原来与「当前月」比，跨月即红；预填当前月另有两条用例钉着，覆盖不减）；
  宿主「夹紧后按 30 天分片」改成按 `officialEarliestDayKey` 推出的相对区间（跨度恒 124 天），不再依赖今天几号，
  并补一条「区间恒为 124 天」断言让片数不是同义反复。**没有钉系统时钟**：把 `Date.now` 往回拨会让宿主节流的
  `lastCallAt + minIntervalMs - Date.now()` 算出十几天，测试直接挂起（实测三次超时）。
  守卫新增第 30 节（26 条）：骨架形状与实例化次数、十个顺序语句锚点、旧嵌套写法的反向断言、徽标来源说明的取值口径。
  三处变异实测能报：嵌套三元回潮 / 多出一条管线 / 徽标退回中文原字段。
- **用量屏三处「读屏能读、眼睛读不了」（029③）**：这一屏的结构与无障碍一直是对的（每根柱 `role="img"` +
  含全部数字的 `aria-label`、按钮 `aria-pressed`、容器可键盘滚），缺的是**视觉可读性**。三处逐一修：
  ① **控制条**：天数输入框过去与「7 / 30 / 90」预设 chip 同在 `.tpq-usage-days` 里、同一副外观，只有
  `aria-label` 能分辨——读屏过关，眼睛看到的是两个「7」。现在预设组带 `role="group"` + `aria-label`，输入框
  独立成 `.tpq-usage-days-field` 并自带可见标签「天数」/「Days」（是 `aria-label` 的子串，满足 WCAG 2.5.3
  Label in Name）。② **按模型用量**：过去每行把五个指标用 ` · ` 串成一句 11px 小字，无法逐列比较；现在一行
  七列（模型 / 总计 / 输入 / 输出 / 缓存命中 / 缓存写入 / 缓存命中率），表头与数据行**共用同一条 CSS 列模板**，
  数字右对齐 + 等宽数位（①修好的那条）。容器仍是 `role="group"` 不是 table（没有列语义），所以表头 `aria-hidden`，
  每格自带「列名 数值」整句 `aria-label`。命中率分母为 0 时印「—」，与总量卡同口径。③ **柱状图缺纵轴量纲**：
  数值标签只画最高那一根，其余柱高无从换算。现在补峰值 25 / 50 / 75 / 100% 四条虚线网格（画在柱子下层）
  与一列刻度（0 至峰值）。刻度放在图的**右侧留白**而不是 SVG 内：`PAD_X` 只有 6px，画在图内会压住头几根柱；
  加左侧 gutter 又会推翻既有把画布宽与柱 x 钉死的用例。放右侧还顺带做到横向滚动看更早的柱子时刻度不动。
  全零区间不画（没有峰值就没有量纲）。
  另补两个断点：`≤900px` 控制条整条下沉一行（原来 521–900px 会在三组中间折行）；`≤640px` 模型表收起表头、
  每行堆叠，列名由格子 `::before{content:attr(data-label)}` 印回来——七列最小总宽约 540px，600px 视口放不下，
  堆叠好过把数字截成省略号。两条新断点写在既有 520 断点**之后**（客户端有一条用例从 Credits 样式截到第一个 520
  断点做「不写死像素宽」检查，写在前面会被它当成元素宽度误报）。
  验证：真浏览器（headless Edge + CDP `Emulation.setDeviceMetricsOverride`）在 1280 / 900 / 640 / 390 四个宽度
  量 DOM 几何——表头与数据行 x 逐一相等、刻度中心 y 与四条网格线逐一相等、刻度不压柱子、四宽度均无横向溢出。
  客户端 3 条逐字断言改成**逐格**断言（每格 `data-label` + 整句 `aria-label` + 表头七列同序，比整条字符串更严）：
  1423 → 1427；guards 669 → 693（含「表头与行各写一份列模板」的应报用例）。截图生成器的 ⑮ 探针同步改读格子。
  零新路由 / 配置键 / 出站主机 / 依赖。方案见 `specs/029-frontend-audit-fixes/`。

- **英文界面看不到「去哪儿修」：宿主三个字段中文-only（029②）**：`sourceNote`（来源说明）、
  `hint`（修复提示）、`emptyReason`（空态说明）过去只发中文。客户端两条路都不对：卡片浮层照印中文，
  用量整页屏则用 `uiEnglish !== true` 把 hint 整条**丢掉**——英文用户连修复方向都看不到。
  本轮宿主中英双发：`SOURCE_META` 八条各补 `sourceNoteEn`；新增 `ERROR_HINTS_EN`（27 键）与
  `CREDITS_UNAVAILABLE_HINTS_EN`（7 键），与中文表逐键对齐；新增 `hintForEn()` 与
  `officialErrorHintEn()`（后者在 `lib/official-usage.js`，八个错误码分支一一对应）；
  `finalizeCard` / `querySource` / `buildUsageSnapshot` / `composeCreditsToken` 的全部提示出口补 En；
  `publicCard` 白名单放行 `sourceNoteEn` / `hintEn` / `emptyReasonEn`。客户端新增两个取值助手，
  口径**刻意不同**：卡片浮层 `fieldOf()` 沿用 `labelOf` 的回落（缺英文退回中文，老宿主兼容）；
  用量整页屏 `hintOf()` 只取当前语言那一份、**不跨语言回落**，保住「英文界面整屏无中文」这条更强的既有保证。
  状态归一器 `officialPayloadState` / `creditsPayloadState` 三个 hint 出口同步透传 `hintEn`（否则渲染层拿不到）。
  顺带把两处嵌套三元（`fr-instances` 的三分支空态、`buildSingleCard` 的字段有无）改成顺序语句，守住仓库自定的禁嵌套三元规范。
  截图夹具同步：零调用实测卡补 `emptyReasonEn` 后，英文三连图不再缺第三张（那条 i18n 缺口就此关闭）。
  测试：宿主 1073 → 1088、客户端 1393 → 1423、guards 657 → 669。零新路由 / 配置键 / 出站主机 / 依赖。
  方案见 `specs/029-frontend-audit-fixes/`。

- **等宽数字从未生效：`font-variant-numeric` 逗号写法（029①）**：`lib/client.js` 里 26 处
  `font-variant-numeric` 有 18 处写成 `lining-nums,tabular-nums`。该属性只接受**空格分隔**，逗号让整条声明
  作废——headless Edge 实测 `getComputedStyle` 得 `normal`。后果不是少个装饰：用文件自带字体栈、13px 量同长度
  数字串，`111.1` 宽 22.53px 而 `888.8` 宽 30.86px，**极差 8.33px**；徽标 `.tpq-num` 是 `flex:none` 且无
  `min-width` 兜底，每刷新一次横向抖一下，正是文件头写明要避免的事。空格写法下极差为 0。
  中招的包括徽标数字、卡片大值 `.tpq-big`、模型用量 `.tpq-usage-model-tokens`、官方读数
  `.tpq-usage-official-value` 等 18 条。`.tpq-usage-tip` 上方的注释早就写明了这件事，但当时只修了新写的那一条、
  没回头扫旧规则。本轮 19 处（含文件头注释的示范写法）统一改空格。纯 CSS 语法修正：DOM、文案、类名、路由、
  配置键、出站主机、依赖全不变。测试：宿主 1073 不变、客户端 1393 不变、guards 651 → 657（新增第 29 节，
  含检查器的应报 / 应放行双向用例）。方案见 `specs/029-frontend-audit-fixes/`。

- **README 截图夹具对齐宿主真值（028）**：重拍①徽标 GIF 与②③④⑤⑥⑦（zh）/①②③④⑤⑥（en）。
  修三处夹具漂移：控制台卡标签由「千问 Token Plan」/ "Qwen Token Plan" 改为宿主 preset 真值
  「Token Plan 余量」/ "Token Plan quota"（lib/index.js:1383-1384）；三连图⑥由合成卡
  `creditsPlanCard`（id `token-plan-credits`，宿主白名单永不发出）换成与②同源的控制台卡（带两条窗口计量条），
  并删除该合成卡；DeepSeek 钱卡 bindProviders 由 `['deepseek-official']` 补成 `['deepseek', 'deepseek-official']`
  （宿主 :1336），修好默认路由 `deepseek` 下⑤scoped 过滤为空退回全量、拍成「所有卡都在」的假图。
  另给三连图浮框 x 加夹取，防徽标右对齐时面板右缘裁掉重置日期。宿主 lib/ 与测试零改动、测试数不变；
  零新路由 / 配置键 / 出站主机 / 依赖。方案见 `specs/028-shot-fixture-faithfulness/`。

## [0.6.1] - 2026-11-15

### Added

- **夜间折扣说明与卡片标签同口径（027）**：「如果只用单个模型」模块里 025 那行说明由「按官方忙时价目估算，
  未计 22:00–08:00 夜间折扣；实际可用 tokens 会更多。」改为「按本账期实测用量折算；22:00–08:00 夜间折扣
  已体现在官方已用 Credits 中，不重复计入。」（en "Derived from this cycle's measured usage; the 22:00-08:00
  discount is already reflected in the used credits and is not added again."）。原句方向是反的：夜间折扣在计费时
  已扣减，`used` 更小 ⇒ 估算更大，「未计折扣」不成立；真正没建模的只有「全部挪到夜间用」这一反事实。
  渲染条件（仅 022 `estimate` 口径）、类名 `tpq-usage-single-model-note`、CSS 均未改；COPY 仍 153/153。
  零新路由、零新配置键、零新出站主机、零第三方依赖。测试：宿主 1073 不变、客户端 1393 不变、guards 644 → 651
  （新增第 27 节静态矩阵）。方案见 `specs/027-night-note-wording/`。

- **单模型卡片标签改为按实测用量折算（026）**：「如果只用单个模型」结果卡的标签由「按官方价目估算 tokens」/
  "Estimated from list prices" 改为「按实测用量折算 tokens」/ "Derived from measured usage"（i18n 键
  `usageCreditsModelPickEstimate` 不变，COPY 仍 153）。数字口径不变：主数字仍是 022 `estimate`，
  规模来自本机实测 tokens 与官方已用 Credits，官方价目只提供跨模型换乘倍率；无价目回落 019 `capacity`。
  零新路由、零新配置键、零新出站主机、零第三方依赖。测试：宿主 1073 不变、客户端 1393 不变、guards 637 → 644（新增第 26 节静态矩阵）。
   方案见 `specs/026-card-label/`。

## [0.6.0] - 2026-11-14

### Added

- **单模型容量测算（019）**：`ratio.models[]` 每项新增
  `capacity = { tokens, classes: { input, cacheRead, output, cacheWrite } }`；
  `classes[key] = Math.round(max(0, perCredit) × credits.total)`，`capacity.tokens` 是四类之和（四类相加恒等于总量，
  取整后不再二次调整）。`credits.total` 不是有限正数时**整项不带 `capacity`**，保持旧形状；客户端读取
  `capacity.classes` 时同时兼容数字与 `{tokens}` 对象。客户端在 Credits 换算块里新增
  「如果只用这一个模型」（en "If you used only this model"）选择器：chips 是原生 `button`
  （`data-usage-credits-modelpick-chip` / `data-model` / `data-selected` / `aria-pressed`，选中态只存模型 id、
  默认第一项，`Tab` 聚焦与回车切换都可用），结果卡 `data-usage-credits-modelpick-card` 先给总值
  （`formatTokens(capacity.tokens)` + 单位 `tokens`），再按 **input → cacheRead → output** 三格拆开；
  `cacheWrite` 仅有限且 > 0 时追加第四格，为 0 不出现；分项格 `data-usage-credits-modelpick-class` 带标签 / 数值 / 单位。
  卡内不出现百分比、`Credits` 与货币符号；脚注写明分子是本机用量、分母是账号级已用 Credits，
  四类分项各自取整后相加等于上方总量。旧宿主没有 `capacity`、或没有任何模型能算出容量时**整块不渲染**
  （不写 0、不写 —）。零新路由、零新配置键（`DEFAULTS` 仍 26 个）、零新出站主机、零第三方依赖。
  测试：宿主 1016 → 1037、客户端 1268 → 1346、guards 570 → 592（新增第 19 节静态矩阵）。
  截图新增 ⑱：`docs/images/usage-credits-model.png` 与 `docs/images/en/usage-credits-model.png`（选中
  qwen3.8-flash：zh「8.69亿 tokens」，四格 5.10亿 / 2.36亿 / 5818.0万 / 缓存写入 6444.6万；en「869.12M tokens」，
  四格 510.19M / 236.30M / 58.18M / 64.45M）；同一块变高后 ⑰ 的取景从「整块进视口」改为以「1 Credit 折合」
  卡片为锚点，两张旧图同步重拍。方案与验收口径见 `specs/019-model-capacity/`，接口契约见该目录 `INTERFACE.md`。
- **按官方价目估算单模型容量（022）**：019 的 `capacity` 是占比折算，任何单模型都到不了表头总量；022 在同一
  `ratio.models[]` 上追加 `estimate = { tokens, classes }`，回答「把本账期全部 Credits 只花在该模型上能换多少 tokens」：
  `cost = Σ(行 tokens × 官方忙时单价)`、`priceMix = 行 cost / 行 tokens`、`ypc = Σcost / used`、
  `estimate.tokens = Math.round(total × ypc / priceMix)`；单模型时价目约掉，即 `total × tokens / used`。
  仅对 qwen3.8-flash、deepseek-v4.1-flash-1017、deepseek-v4.1-flash 三个有公开忙时单价的模型给估算（取价日
  `2026-11-15`），无价目 / 0 tokens 的行跳过、老 `capacity` 保留；有估算时 `ratio.priceBasis` 记口径、取价日与单位。
  客户端主数字/分项改用 estimate 并标「按官方价目估算 tokens」；
  无估算时逐字段回落 019。零新路由、零新配置键、零新出站主机、零第三方依赖。
  测试：宿主 1037 → 1073、客户端 1346 → 1384、guards 592 → 615（新增第 22 节静态矩阵）。方案与验收见 `specs/022-price-estimate/`。
- **单模型估算独立成模块（023）**：022 的估算选择器从 Credits 换算卡里移出，改成独立
  `section.tpq-usage-single-model`（`data-usage-single-model="1"`，仅 `status=ready` 且至少一个模型可算时渲染）
  排在换算卡之后；标题 `h3.tpq-usage-single-model-title` 逐字「如果只用单个模型」/「If you used a single model」。
  删除 `usageCreditsModelPickHint` / `Share` / `Note` 三个 i18n 键及其 DOM 与 CSS（COPY 161 → 158）：
  模块内只剩 chips 与结果卡，022 的「按实测占比折算」小字与口径脚注不再出现；主数字仍按 022 estimate、
  无价目回落 019 capacity，数据口径不变。零新路由、零新配置键、零新出站主机、零第三方依赖。
  测试：宿主 1073 不变、客户端 1384 → 1394、guards 615 → 624（新增第 23 节静态矩阵）。方案见 `specs/023-single-model-module/`。
- **撤掉面板上的说明性脚注（024）**：不再在屏上解释口径，只留数据。删除六个 i18n 键（中英各一份）——
  `usageCreditsNote`（换算卡脚注）、`usageCreditsModelsNote`（模型行脚注）、`usageRatioNote`（占比与命中率公式）、
  `usageNoteDelay` / `usageNoteCacheWrite` / `usageNoteNoCredits`（滞后 5 分钟 / cacheWrite / 不折算 Credits 三句），
  COPY 158 → 152；同时删掉官方对照条下方的四项数字行（`p.tpq-usage-official-split`：输入 / 缓存命中 / 输出）
  与三条 CSS（`.tpq-usage-credits-note`、`.tpq-usage-credits-models-note`、选择器组里的 `.tpq-usage-official-split`）。
  整页脚注块改为「有内容才建」，现在只剩来源行 / 本机实测提示 / 补扫说明。该改动按用户要求取代 012 的
  「公式必须上屏」与 006 的官方四项细分行；数据口径、路由、配置键、出站主机与依赖全部不变。
  测试：宿主 1073 不变、客户端 1394 → 1391、guards 624 → 631（新增第 24 节静态矩阵）。方案见 `specs/024-drop-explanatory-notes/`。
- **单模型估算补一句夜间折扣说明（025）**：「如果只用单个模型」模块内加一行
   `p.tpq-usage-single-model-note`，逐字「按官方忙时价目估算，未计 22:00–08:00 夜间折扣；实际可用 tokens 会更多。」
   （en "Estimated from peak-hour list prices; the 22:00-08:00 discount is not included, so the real capacity would be higher."）。
   只在走 022 `estimate` 口径时渲染，回落 019 `capacity` 时不出现；COPY 152 → 153，新增 `usageSingleModelNightNote` 中英各一。
   这条是 024「屏上不留说明」的单句例外（用户点名要求）；数据口径、路由、配置键、出站主机与依赖全部不变。
   测试：宿主 1073 不变、客户端 1391 → 1393、guards 631 → 637（新增第 25 节静态矩阵）。方案见 `specs/025-single-model-night-note/`。
- **每 Credit 三格卡片与按日折算基准（017）**：016 的「每 Credit 分项」一行改成**三格卡片**
  （`section.tpq-usage-credits-classes`、`data-usage-credits-classes="1"`）：标题 zh「1 Credit 折合」/ en
  「One credit is worth」，三格固定顺序 **缓存命中 / 未命中输入 / 输出**，每格 = 标签 + **20px** 数值 + 单位
  `tokens`，数值取该类 `perCredit`（`formatTokens` 格式化，不取整落盘）。任一类 `perCredit` 缺失或非有限时
  **整张卡不渲染**（旧宿主兼容；不拿 0 顶替、不写 —）；卡内不出现百分比、`Credits` 或货币符号。
  折算行之后新增按日提示 `p[data-usage-credits-daily]`：zh「按 {day} 当日实测比值计算，每日刷新一次（{time}）」/
  en「Computed from the measured ratio on {day}; refreshed once per day ({time})」，`{time}` 按**读者本地时区的 HH:MM**
  显示（不是 UTC 时间戳）；宿主没给 `ratio.basis` 时整条不出现，页面与 016 一致。
  **宿主把折算基础按自然日缓存**：`ratio.basis = { day, computedAt, cycleKey, cached, policy: "daily" }`，
  `ratio.classes[key]` 增 `capacity = Math.round(perCredit × credits.total)`。快照落盘为 version 1
  （`day` / `cycleKey` / `computedAt` / `tokensOfficial` / `creditsTotal` / `creditsUsed` /
  `tokensPerCredit` / `capacityTokens` / `classes`），**同一天 + 同一账期直接复用**（`cached: true`，同一天只向官方
  取一次）；跨日、跨账期、`?fresh=1`、文件损坏或版本不符时重算并覆盖（`cached: false`）。官方明细被夹紧
  （区间盖不住账期起点）、官方读数不可用或**写盘失败**时一律退回旧响应形状——不出 `basis`、不编一个假基准。
  同一轮的并发请求共用一次计算。新增配置键 `creditsDailyPath`（`DEFAULTS` 25→26，默认
  `$DSH_HOME/token-plan-quota.credits-daily.json`）；客户端 COPY 新增 `usageCreditsClasses` /
  `usageCreditsClassesUnit` / `usageCreditsDaily`（zh / en 各 155 键）。零新路由、零新出站主机、零第三方依赖。
  测试：宿主 971→1016、客户端 1159→1267、guards 526→561（第 17 节静态矩阵 35 条）。
  截图 ⑰ 重拍 `docs/images/usage-credits-2d.png` 与 `docs/images/en/usage-credits-2d.png`（本账期 80000 Credits /
  已用 37196.8802 / 官方 tokens 2,122,918,870，三格 perCredit 54821.49798681235 / 1,976.9850548073137 /
  274.0433128132968，按日基准 2026-11-14 本地 20:05）。方案见 `specs/017-credit-class-card/`，
  接口契约见该目录 `INTERFACE.md`。
- **每个模型的分项比值（016）**：015 的模型行再拆一层——**该模型的输入 / 缓存命中 / 输出各自除以同一个账号级分母**
  （本账期已用 Credits），直接回答「1 Credit 对应该模型多少输入、多少缓存命中、多少输出 tokens」。四类 tokens 直接取本机
  该模型 `totals`，`perCredit = tokens ÷ credits.used` 不取整，行内恒等 `input + cacheRead + output + cacheWrite === tokens`；
  `cacheWrite` 为 0 时不显示第四段。缺 `classes`（旧宿主）或某类非有限时只少渲染第二行、第一行保留，不拿 0 顶替、不写 —。
  口径不变：分子是本机、分母是账号级已用 Credits（贡献值），官方不按模型拆分，也不请求不存在的模型维度。
  客户端 COPY 151→153（`usageCreditsModelClasses` / `usageCreditsModelClassWrite`，脚注补分母说明），模型块两行制后
  252px 定高真正触发内滚（细滚动条、`Tab` 可聚焦）。零新路由、零新配置键、零新出站主机、零第三方依赖。
  测试：宿主 954→971、客户端 1080→1159、guards 497→526（第 16 节静态矩阵 29 条）。
  方案见 `specs/016-per-model-classes/`，接口契约见该目录 `INTERFACE.md`。
- **Credits 换算细化：分项比值与每个模型各自的比值（015）**：014 的换算块再往下拆两层。
  **分项**只取官方口径，把官方 tokens 拆成「缓存命中 / 未命中输入 / 输出」三类，各自给 tokens/Credit：
  官方 input 含缓存命中，所以 `uncachedInput = max(0, input − cacheRead)` 单列，三者相加仍等于官方 tokens；
  不混本机口径（两边 input 边界不同，分项相加会对不上总量）。**每个模型各自的比值** = 本机该模型 tokens ÷
  本账期已用 Credits，属**贡献口径**（`modelsBasis: "local"`）：官方不按模型拆分 Credits、也没有公开单价，
  按 tokens 比例分摊只会让每行恒等于总比值（假精确），所以不做；脚注明写「官方不按模型拆分」
  「各行相加约等于本机总量，与账号级官方总量有少量差额」。模型块定高 252px 内滚（细滚动条、`Tab` 可聚焦、
  `role="group"`），行内复用总比值模板；分项三缺一或模型行缺失时只少渲染那一块，不写 0、不写 —。
  宿主新增两个纯函数 `creditsClassRatios` / `creditsModelRatios`（都进 `__internals`），响应 `ratio` 增加
  `classes` / `modelsBasis` / `models`；客户端新增 `usageCreditsClassesLine` / `usageCreditsModelsBlock` 与
  4 个双语键（COPY 147→151）。零新路由、零新配置键、零新出站主机、零第三方依赖。
  测试：宿主 928→954、客户端 1012→1080、guards 459→497（第 15 节静态矩阵 38 条）。
  方案见 `specs/015-credits-ratio-breakdown/`，接口契约见该目录 `INTERFACE.md`。

- **Credits 与 tokens 的换算（014）**：用量统计屏在官方对照条下面新增一块「Credits ↔ tokens 换算」。
  官方控制台只给「额度 × 已用比例」的 Credits，这一块把它和**同一账期的官方账号级 tokens**（`/usage-official`）
  相除，给出本账期实测比值（屏上写 `1 Credit ≈ N tokens`，同时并排列出官方 tokens、已用 Credits / 额度、
  官方已用比例，比例可自行复核）。口径三条：账期取控制台当前的月度计量（没有月度退到 7 天窗口）且**与上方查询区间无关**
  （Credits 每账期只有一个读数，按区间拆就是估算）；分子**只**用官方账号级 tokens（含其他设备），不用本机 tokens
  （分子分母不同口径会把比值算小）；比值是**本账期混合均值**，随模型与缓存命中率变化，脚注明写「不是固定兑换率」，
  「额度折合多少 tokens」一行标明是折算参考、非官方口径。不可用一律显式说原因（`console-unavailable` /
  `no-console-card` / `no-credits-reading` / `no-credits-total` / `no-reset-time` / `five-hour-only` /
  `official-unavailable` / `official-clamped` / `no-token-data`），**不拿部分区间凑比值、不用本机数字顶替、不画 0**。
  宿主新增只读路由 `GET /token-plan-quota/usage-credits`（`fresh=1` 回源）与四个纯函数
  （`creditsCycleOf` / `creditsTokenRatioOf` / `composeCreditsToken` / `buildCreditsTokenSnapshot`，都进 `__internals`）；
  客户端新增 `USAGE_CREDITS` 取数（独立状态槽、序号 + Abort + 15s 超时、**只在挂载时取一次**、重试才带 `fresh=1`）、
  `usageCreditsSection` 与 9 个双语键，百分比仍只由 `usagePercentText` 产出。零新配置键、零新出站主机、零第三方依赖。
  测试：宿主 887→928、客户端 918→1012、guards 413→459（第 14 节静态矩阵 46 条）。截图落 `docs/images/usage-credits-2d.png`
  与 `docs/images/en/usage-credits-2d.png`（场景 ⑯，本账期 80000 Credits / 已用 37196.8802 / 官方 tokens 2,122,918,870，
  比值 5.7万 ≈ 57K tokens/Credit）。方案见 `specs/014-credits-token-ratio/`，接口契约见该目录 `INTERFACE.md`。

- **用量构成：分项中文标签、占比与缓存命中率，模型列表卡内滚动（012）**：统计屏的总量卡不再只报四个绝对值——
  标签改成中文「输入 / 输出 / 缓存命中 / 缓存写入」（英文 input / output / cache hit / cache write），
  每一格多一行**占区间总量的比例**（分母是该区间的 `totals.tokens`），并新增**缓存命中率**格
  （缓存命中 ÷（输入 + 缓存命中 + 缓存写入），保留一位小数；分母为 0 时显示 `—`，绝不写成 0%）。
  模型排行每行同样带四类数值、各自占比与该模型的命中率。占比与命中率都走客户端同一组纯函数
  （`usagePercentText` / `usageShareText` / `usageHitRateText`），0 < x < 0.1% 写 `<0.1%`，整数不带小数点。
  这一屏仍然只解释**用量构成**：不出现剩余额度百分比，也不折算 Credits；脚注写明两个公式并直说「不是配额比例」。
  模型列表改为**卡内滚动**（`max-height: 252px`、细滚动条、`data-usage-models-scroll="1"`、容器可 `Tab` 聚焦、
  `role="group"` + `aria-label`），模型再多也不会把官方对照与脚注挤出屏幕。
  宿主侧零改动（响应字段一个未加，全部由既有 `totals` 派生）。测试：宿主 855 条不变，客户端 793→856（第 12 节新增 63 条：
  六格文本、模型行逐字、比例纯函数 20 组边界、0 分母 `—`、滚动容器、脚注公式、白名单段外 0 个 `%`），
  guards 静态矩阵 330→360（第 12 节 30 条：白名单段切片、渲染代码 0 个百分比字面量、中文标签逐键、
  COPY 键数 zh/en 各 138、滚动容器四件、公式脚注、006 收窄指向、文档/截图清单、配置键仍 25、出站主机仍 8）。
  截图 ⑮ 落 `docs/images/usage-composition-2d.png` 与 `docs/images/en/usage-composition-2d.png`
  （7 天预设、8 条模型、首条 61.5% / 30.8% / 7.7%、命中率 11.1%）。方案见 `specs/012-usage-composition/`，
  接口契约见该目录的 `INTERFACE.md`。

- **柱子悬停看用量明细（011）**：统计屏的每根柱子现在是一个可命中的 `<g>`（2D 的 rect、3D 的三面 polygon 都在里面），
  鼠标移上去（`pointerenter` / `pointermove`）就在旁边浮出一张提示：首行是该桶日期（日桶 `2026-10-22`，
  周桶 `2026-09-01 – 2026-09-07`）与 `formatTokens` 后的 tokens 总量，下面逐行是 input / output /
  cacheRead / cacheWrite 与调用次数。2D 与 3D 共用同一份桶数据与同一份文案，换投影不换数字。
  浮层同一时刻只有一个，位置跟指针偏移 12px、量完尺寸后夹在视口四边 8px 内（右下放不下就翻到左/上）；
  `pointer-events: none` 所以不挡柱子的后续命中。关闭通路：`pointerleave`、`pointerdown`（触屏点按会先显示，
  但不 `preventDefault`）、`Esc`、在别处按指针、滚动（捕获阶段）与窗口失焦；`focus` / `blur` 让键盘 `Tab`
  与读屏可用，柱子的 `aria-label` 与浮层文案同源（`usageBucketTitle`）。数据变化或 2D↔3D 切换会清空悬停态。
  浮层只报**绝对 token**：不出现百分比、不出现 Credits、不做估算。宿主侧零改动（`test/host.mjs` 仍 855 条全绿），
  客户端断言 695→793、guards 静态矩阵 299→330（第 11 节 31 条：钩子 12 个、与 `aria-label` 同源、
  源码里不再有 `createElement("title"`、剥注释后无 %/Credits/硬编码中文、COPY 键数 zh/en 各 134、
  配置键仍 25、出站主机仍 8）。测试钩子 `data-usage-bar*` / `data-usage-tip*` 共 13 个。
  截图 ⑭ 落 `docs/images/usage-tooltip-2d.png` 与 `docs/images/en/usage-tooltip-2d.png`（2026-10 月视图、
  固定悬停 22 号柱 1,403,000 tokens）。方案见 `specs/011-bar-tooltip/`，接口契约见该目录的 `INTERFACE.md`。

- **按自然月查用量（010）**：统计屏的预设行再多一个「按月」——展开一个月份框（`YYYY-MM`），选 2026-10 就只看这个月，
  一天一根柱。宿主新增 `GET /token-plan-quota/usage?month=YYYY-MM`（本地时区，1 号至月末，**恒为日桶**），
  当前月结束日夹到今天，响应里的 `range` 报夹紧后的真值；工具 `token_plan_quota` 的 `usage` / `usage-official`
  同步接受 `month`，官方账号侧对照跟着**同一个月份区间**走。
  纯函数 `resolveMonthRange({now, month})` 在 `lib/usage-stats.js`（校验顺序：trim → 格式 → 真实月 → 未来月 → 夹今天），
  聚合复用 007 的「桶恰好铺满区间」分支，所以月份区间不会为了凑整周把区间外的日子算进来。
  错误码两条：`month` 与 `from`/`to` 混用 → 400 `usage-bad-range`；月份格式非法或在未来 → 400 `usage-bad-month`
  （客户端先本地校验，非法输入**零请求**，错误文案不回显宿主原文）。没有任何新增配置键、出站主机仍 8 条。
  新增宿主断言 795→855、客户端断言 586→695、guards 静态矩阵 271→299（第 10 节 28 条）。
  方案见 `specs/010-month-range/`，接口契约见该目录的 `INTERFACE.md`。

### Fixed

- **按模型用量列表滚到底后外层不续滚（020）**：`.tpq-usage-credits-models` 与 012 遗留的 `.tpq-usage-models`
  原先都带 `overscroll-behavior:contain`，把内层列表的滚动链切断——列表滚到底（实测 `scrollTop=396` 即上限）后，
  同一次滚轮的余量不再交给外层 `.tpq-usage-viewport`，整页纹丝不动（CDP 取证：15 步滚轮里外层 `scrollTop`
  恒为 1302，上限 1526）。现在两处内层改为 `overscroll-behavior:auto`，滚动链交还外层，双向（到底继续向下、
  到顶继续向上）都通；外层视口仍保留 `contain`，链到边界也不穿透宿主页面，横向图表容器的
  `overscroll-behavior-x:contain` 不动。8px 细滚动条、hover、`tabIndex=0` 与键盘滚动、018 的焦点环口径全部不变。
  零新路由、零新配置键、零新出站主机、零第三方依赖。测试：客户端 1346 → 1358，guards 592 → 603（新增第 20 节矩阵），
  宿主不变（1037）。修复后 CDP 验收（`evidence/wheel-after.json`，verdict=`chain-ok`）：正向 4 步内层到 396 后外层
  1302 → 1526 同向续滚（+224），反向从双底位起内层 396 → 0、随后外层 1406 → 0，全程 `window.scrollY` 恒 0。
  取证与验收数据见 `~/.dsh/tmp/shots-020/evidence/`（不入库），方案见 `specs/020-scroll-chain/`。
- **徽标面板底部的「更新于 / 用量统计」被裁掉（021）**：两个按钮原先是 `.tpq-body` 的裸尾部子元素，随内容一起滚；
  面板被 `max-height:min(52vh,460px)`（或悬浮态被拖到最小高度）夹住时，入口会被整块裁掉——取证锚定态
  `visiblePx=0`、`overflowBottomPx=32`，悬浮最小高度态连「更新于」都被切 5px。验收时还揪出悬浮态本身的一处真缺陷：
  `.tpq-panel[data-float=1]` 的属性值没加引号，按 CSS 语法是**无效选择器**（值不能以数字开头），浏览器整条丢弃，
  悬浮态 `height:100%` 从未生效、`box-shadow` 也没生效——body 被基础 `max-height` 撑高后又被面板 `overflow:hidden` 裁掉，
  底栏在悬浮态无处可粘。现改为 `[data-float="1"]` 并补断言（带引号在、不带引号不在）。现在两者收进
  `div.tpq-panel-foot`，用 `position:sticky;bottom:0` 粘在滚动容器可视底边，负外边距抵消 `.tpq-body` 的
  12px/14px 内边距铺满整宽，背景取面板同一主题变量（不写裸色，滚动内容不会从底栏后面透出）；与内容的分界
  沿用「更新于」自带的 `border-top`，不画双线。缩放手柄仍是面板直接子元素、底栏不用绝对定位，右下 18×18
  可正常拖拽；两按钮仍是原生 `button`，Tab 顺序与 `:focus-visible` 品牌色 2px 焦点环不变，
  `usageStats !== false` 的显示条件不变（关掉时底栏只剩「更新于」）。零新路由、零新配置键、零新出站主机。
  测试：客户端 1358 项里的 021 结构与 CSS 断言、guards 第 21 节矩阵（603 项）。修复后 CDP 验收（`evidence/panel-after.json`，
  verdict=`pinned-ok`）：锚定态入口 370..396 全可见、悬浮 280×160 下 body 182 可滚且两按钮各 26px 全可见、160→420
  十一档高度 sweep 无一被裁。方案见 `specs/021-badge-footer/`。
- **用量页的焦点噪音：整页白边与点柱出框（018）**：两处噪音同源——焦点环只看了「键盘还是鼠标」，
  没看「这块元素是不是页面骨架」。① 整页滚动视口 `.tpq-usage-viewport` 是 `tabIndex=0` 的整屏容器，
  原先的焦点环是 2px 实线 + `outline-offset:-2px`，颜色取 `--dsw-alias-brand-primary`——该变量在 body
  主题层解析成 ink（浅色 `#0f1115` / 深色 `#f9fafb`，回退值 `#4176e6` 从不生效），所以深色主题下就是
  整整一圈**白边**，点空白再按方向键滚动每按一次闪一次。现在视口不画焦点环（`outline:none`），
  `tabIndex` / `role="region"` / `aria-label` / PageDown、↓、Home、End 全部保留。② 柱子是
  `<g tabindex="0" role="img">`，鼠标点击命中 Chromium 对可聚焦 SVG 的 **UA 默认** `outline:auto 5px`
  （浅色 `#101010`、深色白），框住整根列轨道；插件原先只压了 `:focus-visible`，所以键盘无框、鼠标有框。
  现在 2D / 3D 柱都对普通 `:focus` 抑制轮廓，键盘聚焦仍由内层 stroke 表达。零新增配置键/路由/主机/文案，
  不改任何数据与几何，也不重拍截图。客户端断言 1267→1268、guards 561→570（第 18 节 8 条 + 013 段 1 条改口径）。
  方案见 `specs/018-focus-noise/`，接口契约见该目录 `INTERFACE.md`。
- **用量统计屏整页滚动 + 未知模型归位（013）**：统计屏的内容高于宿主主区（860px）时原先被外层 `overflow:hidden`
  裁掉、连滚动条都没有。现在整屏包在一层 `.tpq-usage-viewport` 里（`height:100%`、`overflow-y:auto`、
  `overscroll-behavior:contain`、8px 细滚动条、`tabIndex=0` + `role="region"` + `aria-label`，
  `data-usage-scroll="1"` 供门禁/截图定位）；错误态与正常态两个 return 点共用同一个 `usageViewport` helper。
  不写 `scrollbar-gutter`：经典滚动条出现时 920px 居中列会有 5px 左移，这是本轮接受的唯一视觉副作用。
  模型排行仍是卡内 252px 内滚，两层独立。
  另一半是 `unknown/unknown`（本机实测 285.7M tokens / 2347 次调用）：根因是会话索引的增量折叠只读
  `lastSeq+1` 之后的切片，切片里没有新的 `request/header` 时模型上下文丢失，整片被记成未知。
  索引升到 schema v2，会话条目多存 `lastProvider` / `lastModel`（要么都有、要么都没有，不写空串），
  列表增量与兜底扫描两条路径都从上一片继承模型；仍无法确定（日志从未声明 header）才记未知，绝不按「看起来像」猜。
  旧 v1 索引按既有坏文件策略备份成 `.bad-<毫秒>` 后全量重建。
  测试：宿主 855→887、客户端 885→918、guards 384→413（第 013 块净增 32 / 33 / 29 条执行断言）。
  方案见 `specs/013-scroll-and-model-attribution/`。

### Fixed

- **用量构成复核第三轮（012 复核 3，对第二轮修复提交再跑一遍 OpenCodeReview）**：6 条结论，2 条真问题已修，
  3 条是「只审一个提交」造成的过期结论，1 条接受为偏差。
  **（2，medium）内联位移的注释承诺「拿不到矩形按 0」，但只检查了函数存在**：若宿主或测试替身让
  `getBoundingClientRect()` 返回 `null` / `undefined` / 非对象，渲染期读 `.left` 会抛 TypeError
  （整块统计屏白掉）。现在先取两个 rect 再判对象，缺失一律回 0，与该文件既有的 `usageBarRectOf` 同一套防法；
  客户端补 1 条边界断言、guards 补 1 条源码形状断言。
  **（5，medium）截图流水线跟着旧契约走**：`scripts/shots/make-shots.mjs` 的 ⑭ 场景有硬门
  `if (tip.role !== 'tooltip') throw`，第二轮把浮层改成 `aria-hidden` 之后，这张图再也拍不出来（真跑会直接抛错）。
  改为断言 `aria-hidden="true"` 且**不得再出现 role**，并把 `scripts/shots/README.md` 与
  `specs/011-bar-tooltip/INTERFACE.md` 里的 role/id/describedby 契约同步为当前形状；⑭ 中英各实跑一次通过
  （浮层 148×151、锚柱 2026-10-22 / 1,403,000 tokens）。
  过期结论（#1 / #3 / #4）都是「测试与 guards 在修复提交之后的那个提交里才落地」：ocr 只拿到单个 commit 的
  `lib/client.js`，看不到下一提交的断言，于是把已修好的地方报成红。实际门禁全绿。
  接受为偏差（#6）：`usageTipInlineOffsetX` 在渲染期做两次同步布局读取——它只在内联回退路径（宿主没有
  react-dom portal）生效，开销与已有的浮层尺寸测量同量级；加缓存要引入 ref + effect，风险大于收益。
  测试：客户端 884→885、guards 384→385，宿主仍 855。第三轮记录见 `specs/012-usage-composition/INTERFACE.md` §13。
  第四轮只审这次 fix（2 条 low）：1 条仍是过期（测试在下一提交才落地），1 条采纳——判空收成文件既有的
  `x === null || typeof x !== "object"` 写法（`=== undefined` 在 typeof 判断下走不到），并先判 SVG 矩形
  再读容器矩形，坏矩形时省掉一次强制布局读取；计数不变。

- **用量构成复核第二轮（012 复核 2，对修复提交再跑一遍 OpenCodeReview）**：上一轮改完又审了一次，
  7 条结论全部处理，其中 1 条是真 bug、2 条是上一轮引入的新问题：
  **（1，high）内联浮层的定位补偿原来读 `svgElement.offsetLeft`** —— `.tpq-usage-scroll` 的子节点是
  `<svg>`，`SVGSVGElement` 不实现 `offsetLeft`，真机上恒为 `undefined` → 居中留白补偿永远算成 0，
  只有横向滚动量生效（少柱子、宽卡片的场景里浮层会偏出小半屏）。改成两份 `getBoundingClientRect()` 相减：
  两个 rect 都是实时视口坐标，居中留白与滚动位移都已含在差值里。
  **（2，medium）上一轮的 `aria-describedby` 是重复描述**：柱子的 `aria-label`（`usageBucketTitle`）本来
  就含区间、总量、四类分项与调用次数，再挂浮层会把同一个桶念两遍。浮层改为 `aria-hidden="true"` 纯视觉呈现，
  去掉 `id` 与 `aria-describedby`（柱子 `aria-label` 是唯一数字来源）。
  **（3，medium）导出却没测试**：`usageTipAnchorOf` / `usageTipInlineOffsetX` / `usageHitRateBase` 三个纯函数
  补了边界断言（null / 空串 / 数组 / 布尔 / 非数矩形 → 兜底，不返回 NaN；命中率分母三项归一）。
  （4）归一化收成唯一的 `usageFiniteToken(value)`，占比、后缀、命中率分子与分母都调它，不再三处手抄同一段判断；
  （5）`usageTipAnchorOf` 只认 `typeof === "number"`（`Number(null)` / `Number("")` 都是 0，会把浮层钉到视口左上角）；
  （6）`role="group"` 会把轴标与峰值标签也暴露给读屏，两处 `<text>` 标 `aria-hidden`（数字与柱子的 `aria-label` 重复）；
  （7）模型行 key 有 `id` 就用 `id`（按 tokens 降序重排时不再整列重挂载），缺 `id` 才退到带 `#` 前缀的序号，
  空 id 的行同时省略空 `title`。顺带把 `tipIndex` 从柱子树 memo 依赖里去掉——浮层不进无障碍树之后
  指针移动连柱子都不用重画了。
  对外行为与画面均无变化（只是无障碍树与内联定位更正确，截图不受影响）。测试：客户端 875→884（T013 再 +9 条），
  guards 静态矩阵 377→384（第 13 节再 +7 条），宿主仍 855 条。第二轮记录见 `specs/012-usage-composition/INTERFACE.md` §11。

- **用量构成的健壮性与可读性复核（012 复核，OpenCodeReview 结论）**：客户端 012 那批代码过了一遍
  OpenCodeReview（10 条结论，9 条落在 `lib/client.js`），按严重度修了 8 条。**对外行为只变一处**：
  占比子行统一由 `usageShareText` / `usagePercentSuffix` 在值 ≤ 0 时返回空串——之前总量卡只有「缓存写入」单点判 0，
  另外三类会印出「占 0%」，与 012 规格「>0 才显」矛盾（模型行当时是对的）。其余都是内部质量：
  命中率分母抽成 `usageHitRateBase(totals)`，总量卡与模型行共用一份（原来总量卡手抄了一遍三次 `Number.isFinite` 归一）；
  命中率纯函数的 0 分母分支随之只剩一处；`weekly` 判定改成 `data !== null && data !== undefined && ...`（空快照不再解引用）；
  模型行对 `id` / `totals` 先判类型、`key` 改用下标（外部数据缺字段不再抛错，也不产生重复 key）；
  柱子树整体 `React.useMemo`（90 桶时指针每动一次不再重建约 540 个闭包，依赖只放几何与文案、不放指针坐标）；
  3D 透明命中区改成向左半柱宽、向上一个 `ISO_DEPTH` 扩张（原写法往右扩，左侧可见面反而点不中）；
  柱组两个子节点补上 `key`（缺 key 时每柱每帧一条 React warning）；
  图表 `<svg>` 的 `role` 从 `img` 改成 `group`（`img` 是 Children-Presentational，会把新加的每柱 `tabIndex` / `aria-label` 从无障碍树里剪掉），
  浮层规则自带 `--tpq-font`（portal 到 `body` 后拿不到 `.tpq` 上的字体变量，原来会回落宿主正文字体）；
  浮层锚定坐标收进 `usageTipAnchorOf`、内联模式补 `usageTipInlineOffsetX`（滚动与 svg 居中两个位移）。
  另外记两处**不改**的已知项：`canPortal` 在图表内重算与浮层宽高保守估计（011 已记录的偏差），
  以及既有约 20 处 `font-variant-numeric` 用了逗号分隔（无效声明，但改动会重拍全部历史截图，本次不批量动）。
  测试：客户端 856→875（T013 段 15 条：0 值占比、分母归一、`role=group`、浮层 `id`/`aria-describedby`、3D 命中区几何、
  脏模型不炸、`--tpq-font`），guards 静态矩阵 360→377（第 13 节 17 条，逐条钉住上面这些「改回旧写法测试照样绿」的形状），
  宿主仍 855 条。复核记录见 `specs/012-usage-composition/INTERFACE.md` §10。

- **CI：Node 20 上 009 的 zstd 用例不再假红**：0.5.0 的 tag 落地后 ci 矩阵的 node 20 三平台全红——
  Node < 22.15 没有 `zlib.zstdCompressSync` / `zstdDecompressSync`，而 §1.4 的日志 fixture 无条件压缩、
  三条解码断言与 §2.2 的两段路由用例又要求真解出调用。改法全在 `test/host.mjs`：无 zstd 时
  `frameOf` 退化成写同名字节的明文（§1.4 只数目录、文件名与字节数，不解析内容），解码与路由用例
  挂到 `HAS_ZSTD` 能力分支、另一支留一条显式跳过断言，跳过时点也从"再看一次"变成"零断言"。
  产品代码零改动（Node 20 上兜底扫描本来就按 `scanSkipped: no-zstd` 整块降级），所以不占新版本号；
  npm 上的 0.5.0 不受影响（`files` 不含 `test/`）。

## [0.5.0] - 2026-11-13

### Added

- **重启即可见 + 兜底补扫（009）**：统计屏有两个「看不见就以为没发生」的坑，这一版一起修。
  一是**重启后没对话时打开屏是空的**：索引只在启动 20 秒后的首轮同步里 `loadUsageIndex`，在那之前查询读到的是
  内存里的空索引，客户端又不轮询，屏上就一直是 0；现在 `buildUsageSnapshot` 首次调用先同步读盘（`ensureUsageIndexLoaded`），
  重启后直接开屏就是上次的数字。
  二是**宿主会话列表会漏**：本机 217 个会话目录里有 2 个不在 `persistence.list()` 的返回里（合计约 6,500 万 tokens，多数落在 9 月，
  其中 10 月约 640 万），一直没进过索引；同步末尾改为按 `usageScanPath` 的目录结构直接读日志补扫
  （`lib/usage-stats.js` 新增 `decodeSessionLog` 切多帧 zstd / `parseSessionEvents` / `fallbackCutOf` 认继承前缀 /
  `fallbackLogsOf` 只取最高版本日志 / `fallbackSignature` 用大小+修改时间做增量），每轮 64 MB 预算、逐文件让出、
  变短的日志不折，稳态每轮只碰缺的那几个文件。
  响应 `coverage` 新增 `scanned` / `rescued` / `scanFailed` / `scanDeferred`；屏上只有 `rescued > 0` 时在脚注
  多写一行「另有 N 个会话不在宿主的会话列表里，已按日志目录补扫」——`rescued = 0` 时布局与既有截图一字不变。
  配置新增 2 键：`usageScanFallback`（默认 `true`，关掉就只信宿主列表）、`usageScanPath`（默认 `$DSH_HOME/sessions`）。
  出站主机仍 8 条（整个补扫是纯本地读盘）。新增宿主断言 719→795、客户端断言 555→586、guards 静态矩阵 256→271（第 9 节 15 条）
  方案见 `specs/009-usage-fallback-scan/`，日志文件契约见 `docs/upstream-contracts.md` 的「会话日志文件（多帧 zstd，兜底扫描）」节。

- **官方账号侧用量对照（008）**：统计屏的柱子下面新增一条对照条，把同一段时间的
  **官方「Token Plan 用量明细」**（账号级 tokens）与本机实测并排，第三格是「官方 − 本机」的差额——
  官方的洞是"别的设备/客户端用同一把 Key"，本机的洞是"只看得到这台机器"，两个数字放一起才解释得清。
  新增纯函数模块 `lib/official-usage.js`（零 import：`sliceOfficialRange` 按 **30 天**切片并夹到官方最早日 /
  `officialChunkRequest` / `parseOfficialEnvelope` 向下找 `originData` 或 `dataDownloadUrl` /
  `foldOfficialSeries` 认四种 `usage_type` 且只按桶右端点减一个 step 归日 / `buildOfficialUsage` 缺日补 0 桶）。
  新增 `GET /token-plan-quota/usage-official?days=N`（也认 `range=`、`from&to=`、`fresh=1`，参数与错误码同 `/usage`），
  取不到时回 200 + `{error:"official-unavailable", code, hint}`：七个固定码（禁用 / 没凭据 / 登录过期 / 超时 /
  上游 / 响应不认识 / 只给下载链接），**不跟随未声明主机、不把上游原文或凭据值带进响应**；
  工具 `token_plan_quota` 增加 `action=usage-official`。
  配置新增 2 键：`officialUsage`（默认 `true`，关掉即不出网）、`officialUsageMinutes`（默认 5 分钟缓存，`0` = 每次回源）。
  官方只有日/时粒度且最早只到「当前月往前 5 个月」，所以屏上按**被夹掉的原起点**明说截断，长区间分片拼接。
  出站主机没有扩表（仍 8 条）——telemetry 走已有的 `cs-data.qianwenai.com` 数据网关。
  新增宿主断言 665→719、客户端断言 481→555、guards 静态矩阵 243→256（其中 13 项是 008 自己的矩阵，另 2 项是 007 客户端断言随 `usageQueryPath` 重构同步改写）；zh/en 对照条截图见 `docs/images/usage-official-2d.png` 与 `docs/images/en/usage-official-2d.png`。
  方案见 `specs/008-official-token-usage/`，接口契约见 `docs/upstream-contracts.md` 的「Token Plan 用量明细」节。

- **按起止日期查用量（007）**：新增 `GET /token-plan-quota/usage?from=YYYY-MM-DD&to=YYYY-MM-DD`（两端都含，优先于 `days`/`range`），
  用量统计屏的预设行后面多一个「自定义」：展开两个日期框 + 查询按钮，非法输入在本地挡下、不发请求。
  跨度上限复用 `usageBackfillDays`（默认 365 天）；结束日晚于今天夹到今天，响应里的 `range` 报夹紧后的真值。
  超过 62 天仍按周聚合，但桶恰好铺满所选区间——首桶从 `from` 起（不往前补到周一）、末桶到 `to` 止，无记录日也出 0 桶。
  错误码两条：`usage-bad-range`（只给一端 / 格式非法 / 非真实日历日 / 开始晚于结束 / 开始在未来）、
  `usage-range-too-long`（带 `maxDays`）；路由仍 GET-only + 同源，客户端把两条错误映射成本地文案，不回显宿主原文。
  纯函数 `resolveCustomRange` 与 `aggregateUsageRange` 的自定义分支在 `lib/usage-stats.js`，方案见 `specs/007-custom-range/`。
- **用量统计屏（006）**：徽标小窗底部新增「用量统计」，打开一张**独立整页**（替换会话主区、侧栏保留，`Esc` / `✕` 回会话），
  回答「最近用了多少 token」——区间总分、四类拆分（input / output / cacheRead / cacheWrite）、调用次数、按模型排行，
  **只有绝对 tokens，没有百分比、没有 Credits**。数据来自宿主自己的会话事件（`sessionPersistence`）离线折叠成按本地日的索引：
  首轮扫历史（本机实测 215 会话 / 211 MB、解码加折叠 20 秒量级），之后每 5 分钟增量同步（`revision` 未变不读片）。
  新增 `lib/usage-stats.js`（纯函数：`dayKey` 本地日 / `foldUsageEvents` / `aggregateUsageRange` / 白名单 schema /
  `syncUsageIndex`，含 fork 前缀 `cut` 三级兜底与 `revisionKey` 归一——这两条对着 `@gehennawu/dsh-service` 的 usage seam 逐行核过）。
  天数预设「今日 / 7 / 30 / 90」+ 自定义 1..365（越界夹回并回填），**超过 62 天改按本地周一为界的周桶**（365 根日柱读不出来）。
  2D / 3D 共用**同一个线性比例函数**，3D 只是把同一根柱画成 SVG 等轴投影三面——固定角度、无透视、柱高严格线性，换画法不会夸大。
  新增 `GET /token-plan-quota/usage?range=today|7d|30d|90d`（或 `?days=N`，1..365 优先）与工具 `token_plan_quota` 的 `action=usage`。
  配置新增 3 键：`usageStats`（默认 `true`）、`usageIndexPath`（默认 `$DSH_HOME/token-plan-quota.usage-index.json`）、
  `usageBackfillDays`（默认 `365`，同时是天数选择上界）。落盘索引是**白名单 JSON**：只有计数与 `provider/model` 标识，
  **没有消息文本、请求头、Cookie、文件路径**；坏文件备份成 `.bad-<毫秒>` 再重建。
  统计不到的时候会明说，不把「统计不到」伪装成 0：没有 `sessionPersistence` → 退回「本进程启动以来（实测）」；
  回填未完成 → 顶部细进度条 + 「正在回填历史（N/M 会话）」（只在确实有未索引会话时出现，`refreshing` 只出「正在同步」轻提示）；
  关掉统计 → 屏内直接写已关闭并指出配置键。`reset` 只清月账本与窗口锚点，**不清这份日索引**（历史在会话日志里，删了下一轮也会折回来）。
  新增 600 项宿主断言（+140）、407 项客户端断言（+167）、guards 198 项（+50），两版 README / `docs/upstream-contracts.md` 同步。

- **`MissingSecToken` 带出 info.json 的键名骨架**：分流只解决"赖谁"，不解决"下一步查什么"——
  原因写成 `no-token` 时，光说"没拿到 token"分不清是字段改名、挪了一层，还是这个会话压根没发 token。
  新增 `jsonKeyShape`（与 `cookieNames` 同一条纪律：**名字不是秘密，值才是**；只下探一层、每层限量 12、
  非标量只报类型、数组只报长度），`fetchConsoleSecToken` 在 `no-token` 分支带回骨架，错误文案追加
  `；那份响应的字段名：code:string, data{errorCode}`。新增 9 项断言（骨架 8 项 + 端到端 1 项），
  并把 canary 值纳入"凭据值不进文案"那条循环。

### Fixed

- **`NotLogined` 不再一律断言"多半抄的是另一台主机"**（2026-11-03 实机）：表现是用户照着提示把 Cookie 重抄几遍也修不好——
  那份 Cookie 里 `login_qianwenai_ticket` 明明在场，真正缺的是 `sec_token`。真因有三层：
  `fetchConsoleSecToken` 把非 2xx / 无字段 / 超时统统吞成 `undefined`；`callConsoleGateway` 在 token 为空时
  **干脆不发这个字段**、请求照旧发出；而上游对"抄错主机""会话过期""没带 token"回的是同一个 `NotLogined`。
  对策：`fetchConsoleSecToken` 改为返回 `{token, why}`（`no-token` / `http-<状态>` / `network:<错误名>` / `no-info-url`），
  新增 `resolveConsoleSecToken` 归一三条来路（显式引用 > info.json > Cookie）并保留失败原因；网关侧按
  `hasTicket × attached` 分流——票据在场而 token 没附上时改报 **`MissingSecToken`**（带原因，明确写"问题不在 Cookie 抄错"），
  票据与 token 都在仍被拒时才说"会话多半已过期"，缺票据那支照旧（不把 Cookie 的问题伪装成 token 的问题）。
  `BailianGateway.Login.NotLogined` 的固定提示同步改写成三种成因并列。只在上游这个码本身含 `NotLogined` 时改判，
  `NotAuthorised` 等别的码继续按原码报，不吞线索。新增 14 项断言（含四条"凭据值不进文案"），
  两处修复各自反向改回都变红（分流 3 条红、文案 1 条红）。

## [0.4.13] - 2026-11-02

### Fixed

- **ROADMAP §6 那 13 条 low 与 1 条增强全部清掉**（第五轮审查的尾巴，逐条附反证或行为验证）：
  · `link-targets`：HTML 属性抽取现在限行、限长、且要求属性名前是空白或 `<`（未配对的引号不再吞掉整段
    文档，`data-src`/`xsrc=` 不再被当成目标）；两个入口共用一次剥壳，HTML 注释替换成空格而不是
    空串（`![x]<!-- c -->(a.png)` 曾被拼成一条不存在的引用）；远端链接改为解码后比较、owner/repo 忽略大小写、
    并要求剩余段整段对上 `[blob|raw|tree]/<ref>/<wanted>`（未解码时中文图名永远比不中＝假红，`endsWith` 连
    更深一层的同尾路径都算＝假绿）；`stripTarget` 的结果改名 `undecorated`。新增 7 条行为用例，四条关键改动
    逐个改回去验过会红。
  · `check-docs`：`package.json` 不再读两次；第 4 / 4b / 10 项共用**一次**抽取与分类（过去三处各跑一遍、
    `classifyTarget` 分支各写一份）；编码护栏读不出的文件改为记违规而不是静默跳过；第 10 项块内缩进归位、
    路径口径统一；正文里按名字写的 guards 数字纳入核对。
  · `diagrams/make-diagram-png.mjs`：`--viewport 0x0` 在解析阶段就拒（原先设备度量整个被跳过，
    报错却打印'视口=0x0'）；覆盖守卫先判 `isFile` 再只读前 8 字节（目录/FIFO 不再抛 EISDIR 顶掉
    安全提示）；页面求值改成空安全（`SVG 没了` 不再表现为'页面求值异常'）；`cdp.close()` 显式释放
    WebSocket 句柄（原先靠杀进程间接断开，而那次 kill 是静默 try/catch）；失败出口改为同步写 fd 2 并带上调用栈，
    非 `Error` 值不再打印'失败：undefined'。成功路径实跑验证（61 s，裁剪区 1410x704 → 产物 2820x1408，
    尺寸断言按取整后的裁剪区精确对上）。
  · `NotLogined` 诊断（§6 第 14 条增强）：期望票据不在、但名字里确实有一张 `*ticket*` 时，改为点名'看到的
    是哪张、本控制台要的是哪张'——那只另一台主机的指纹正是用户最需要的线索。断言随之收紧并验证可证伪。
- **Windows 绝对路径从越界检查里隐形**（第五轮审查，`link-targets`）：`/^[a-z][a-z0-9+.-]*:/i` 会把 `C:` 当成协议，
  于是 `[x](C:\Windows\win.ini)` 被判成 `skip`、调用方直接 `continue`。这道门禁的立身之说就是"把越界面彻底关掉"，
  而它在**本机平台**上恰好漏掉。现在盘符先于协议判定，归入 `escape`。
- **markdown title 只剥双引号那一种**（同轮）：`[x](docs/a.md 't')` 留下尾巴被当成相对路径去 `existsSync`，
  制造指向错契约的假红；HTML 那边（`extractHtmlTargets`）是刻意支持三种引号的，两边口径现在一致（双/单/括号）。
- **引用式定义正则两处过宽**（同轮）：`\s*` 跨行，`[1]:` 这种空定义会把**下一行**第一个词吞成目标；
  没有行尾锚，正文里 `[TODO]: finish this section` 会造出假目标 `finish` 并报"链接目标不存在"。
  改为要求目的地与可选 title 同行、行尾收住。
- **文档门禁在测试套件失败时拿不到结论**（同轮，high）：`execFileSync` 在套件非零退出时直接抛，
  本脚本带着未捕获堆栈终止，于是"有 N 项失败"那条分支从来执行不到（死代码），后面的 6b/6/10 项与汇总
  全不跑，报错文案还把「文档门禁」与「测试失败」混成一坨。现在捕获输出、给出结构化结论（反向验证：
  故意让一条用例红 → `test/guards.mjs 实跑失败… 有 1 项失败`，不再是堆栈），并补 `maxBuffer`。
- **"当前版本必须有 CHANGELOG 章节"被自己的前置条件短路**（同轮，high）：正常发布流程就是先有 tag，
  而这条要求 `tags.includes(v) === false` 才检查——缺章节照样绿灯，宣称的覆盖面≠实际覆盖面。
  现在无条件要求，并补**反方向**：CHANGELOG 最新的已发布章节必须等于 `package.json#version`，
  且该版本必须有 `[X]:` 链接定义行（半次发布也抓住）。
- **兼容区间有两份手写副本却没有等值门禁**（同轮）：`dsh.engines.dsh` 与 `dshhub.compatibility.dsh`
  （以及两处 `node` 区间）本轮就被同时改了两遍——只改一处时宿主装得上而目录站拒收，而 `npm run check`
  全绿。`check-manifest` 现在断言两组等式。
- **编码护栏读不出文件时静默跳过**（同轮）：扫描面自检按**枚举数**统计，所以读失败不会被它抓住；
  Windows 上占用/权限/路径异常很常见，那是"零违规通过"的假绿。现在记一条违规。
- **发布手册教的路径与脚本相反**（同轮，两次审查各报一次）：`RELEASE.md` 的流水线图与「一句话版」
  仍写着 `git push origin main` 后再推 tag（正是被本轮消灭的竞态），还留着本机 `npm login && npm publish`
  ——而 §3.1 的标题就是"npm 的身份不在你电脑上"。两处已同步成 `git push --atomic origin HEAD:main`，
  并在 `test/guards.mjs` 给文档加了与脚本同口径的反向断言（漂回旧写法立刻红）。
- `NotLogined` 诊断的票据名有两处字面量（预设 + `??` 兜底）：预设改名而兜底忘改，诊断就会点一张不存在
  的票据；`??` 也挡不住被覆盖成空串（文案退化成悬空半句）。现在 `DEFAULT_LOGIN_TICKET_COOKIE` 是唯一来源
  （预设显式引用），兜底用 `||`，并补两条用例证明**字段真的驱动文案**、空串退回具名默认。
- `walk-skip.mjs` 导出的是活的 `Set`：任何消费者 require 时 `add/delete` 一笔，改的就是另一道门禁的
  扫描面——而该模块的前提正是「谁也不持有私有副本」。改为导出 `shouldSkipDir` 与冻结快照，
  `.gitignore` 的目录条目与跳过集合之间加了双向核对（只改 .gitignore 的人现在会立刻撞红）。
- `diagrams/make-diagram-png.mjs`：尺寸断言原本拿**未取整**的 `rect` 反推，而裁剪用的是 `rounded`
  （`--scale 3/4` 时差到 2px 就会误拒一张正常的图）；`reloadAndSettle` 内部只等 load 事件、**没有任何超时**，
  离线/CDN 被劫持时脚本既不落盘也不非零退出（与文件头"一律非零退出并说清原因"的自证相违）。
  现在断言以真正传给 shot 的那组数为准，等待加了有界超时。
- 正文里 `guards N 项` 这类按名字写的数字此前没人核（6b 只按位置核 host/client 两个数）——现在按
  套件名单独锚定，中英两份都核。

- **报错的余额卡正面显示"没有数据"而不是"查询失败"**（第四轮审查，lib/client.js 的 `cardValueText`）：
  0.4.12 那条「报错且无数字 → 正面说失败」排在 `metric:"money"` 与实测卡的早退**之后**，
  所以对余额卡永远走不到——而凭据未配置时宿主给的正是这样一张卡（`lib/index.js` 的 Bearer 门不分
  metric）。实机症状就是接口坏了却看着像"只是没数据"，而这恰是那条分支要消灭的观感。现在把判断
  提到函数最前面（`hasNumbers` 已经保证没有真读数，不会因此少显示任何数字）。
- **徽标降级时，没有数字的窗口卡抢在报错卡之前**（同轮第 2 条，`pickOne` 的⑦⑧两档）：走到这两档的
  必然没有数字（有数的被上面几档收走），于是画面落在"无官方额度数据"上，而那张报错卡带着
  「去配 Cookie」的指引。两档对调，可行动的那张优先。
  两组正反回归都验证过可证伪：把任一改动回退，对应那条立刻变红（239/238 passed, 1-2 failed）。

- **`NotLogined` 诊断里的提示会被另一台主机的票据顶掉**（第二轮审查第 1 条，已用回归测试证伪旧写法）：
  判断用的是泛匹配 `/ticket/i`，而抄错来源时 Cookie 里本来就有 `login_aliyunid_ticket`（阿里云控制台的票据），
  于是"没有看到登录票据"这半句被吞掉——那正是本条诊断要认的错事。现在按预设给出的票据名精确匹配
  （`loginTicketCookie`，默认 `login_qianwenai_ticket`），文案里的名字也用变量，不把这个通用助手与
  某一家控制台焊死。正反两组回归：另一家的票据不能顶掉提示；票据在场时不许再报缺。
- **`data-src` 这类同名后缀属性会被当成 `src` 收进引用检查**（第二轮审查第 6 条，已复现）：HTML 属性抽取
  用了 `/b` 一类的词边界写法，而它`b` 在连字符后面也成立。于是 `<img data-src="docs/images/a.png">`
  （懒加载标记，合法 HTML）凭空造出一个待检查目标，`data-src="../../outside/x.png"` 制造假红，而一张
  根本不渲染的占位图就能把"两侧引同一张图"这条断言喂绿。现在要求属性名前是空白或 `<`（`xsrc=` 一并
  排除），正反两组用例进行为矩阵。
- **结构图的引用口径自相矛盾**（第一轮审查第 2 条，已复现）：合并时把 `architecture.png` 塞进了截图套的
  存在性清单，而那份清单同时喂给逐语言的引用集合——集合只认 markdown 行内图片（对 `<img src=x.png>`，
  `extractImageTargets` 返回空数组）。于是谁把结构图改写成已被声明为无害的 `<img src>` 形态，报错会来自
  截图契约、指向错的契约。现在拆成两份清单：`SCREENSHOTS` 进引用集合，`DIAGRAM` 只做存在性检查与
  `mentionsTarget` 点名断言；该常量挪到模块作用域，不再两处各写一遍。
- **`src=` 形态只有半个检查面看得见**（第一轮第 1/3/5 条）：`mentionsTarget` 自己补了一条只认双引号小写的
  正则，而存在性、越界、随包发布三条检查走 `extractLinkTargets`（HTML 分支只有 `href`）。后果是
  `<img src="../../outside/x.png">` 对越界检查完全隐形、却能让点名断言变绿；而 `<img src='x.png'>`、
  `<img src  = "x.png">`、`<IMG SRC=…>` 一律被判成没引用（004 的 Lens 1 收了前三类，这是第四类）。
  现在 HTML 属性形态抽成 `extractHtmlTargets`，href 与 src 共用一条实现，双/单引号与裸值三种形态、
  等号空白与大小写都认。
- **远端同尾路径能让"双语同源"断言假绿**（第一轮第 4 条）：`pathname.endsWith('/' + wanted)` 对任意 host、
  任意仓库都放行——别家仓库的 blob 链接、CDN 上的过期副本都算已引用，本地那张可以一次都没被引到。
  现在绝对链接必须落在本仓库 `owner/repo` 前缀下才算（由调用方从 `package.json#repository.url` 取），
  不给就不认远端形态。
- **发布脚本的失败提示把刚修掉的竞态又教了一遍**（第一轮第 7 条）：回退提示仍写着两步 push，照它做等于
  手动重建 `ci` 看不到 tag 的窗口；而且它写的是 `main`，在 detached HEAD 的 runner 上会把旧 tip 再推一遍。
  改成一次推两个 ref，并补 `--atomic`：多 refspec 的 push 默认不保证原子，main 被拒时 tag 仍可能落地，
  正是这道发布门要拦的"有 tag、main 却没有对应提交"。
- **"门禁的扫描面不含 IDE 缓存"当时只做了一半**（第一轮第 1 条的前置，已核）：对齐发布线时只给 `check-refs`
  加了 `.qoder`/`.dsh`，而 `check-docs` 的编码护栏跑的是它自己那份 `SKIP_DIRS`，仍会把 57 份生成文档读进来
  判编码。今天没红只是因为那些文件恰好干净——红了却修不了（文件不在仓库里）。现在抽出
  `scripts/walk-skip.mjs` 作为唯一来源，两份门禁共用，`test/guards.mjs` 钉住"谁再各写一份字面量就红"。
- **发布流水线分两次 push，把每次发版自己的 main 门禁推红**（0.4.12 实发）：`git push origin HEAD:main` 与
  `git push origin v0.4.12` 之间那几秒，main 的 push 事件已经拉起 `ci`，它的 checkout 还看不到尚未落地
  的 tag —— `check-docs` 的"CHANGELOG 引用的 tag 必须存在"判红（ci#51），而同一时刻从 tag ref 起跑的
  `publish#16` 是绿的、npm 也确实上架了。红的是 main 不是包；最坏后果是下次发版前没人再信绿灯。

### Changed

- **`scripts/walk-skip.mjs` 的跳过集合补上 `.scratch`**（与 `.qoder`/`.dsh` 同类：都在 `.gitignore` 里、都是本地
  草稿或可重生成物。实机数过：旧集合会把 27 份草稿读进扫描面，其中 1 份是 markdown——活文档门禁会为了
  一个不在仓库里的文件判红），并去掉装饰性的 shebang（同目录的纯库模块都不带；带 shebang 的应当是可跑的
  门禁）。

## [0.4.12] - 2026-11-02

### Fixed

- **额度徽标在 DSH 0.2 上不跟随模型、降级时只剩「无官方额度数据」**（实机反馈"插件又没有正常显示了"）。
  两层叠加：① 0.2 起客户端的 `sessions.list` 快照是 `{ ids, byId, phase }`，**没有 `current`**，
  而插件只读 `.current` → 当前会话恒为 `null` → 模型供应商恒为 `null` → 徽标永远走"路由解析不到"
  的降级分支（宿主取"主区域那一个会话"的口子是 `retainedBy.mainView > 0`，现已两代形状都认）；
  ② 降级分支把"有数字"和"报错"混在同一档、且候选只取官方卡 —— 控制台 Cookie 失效后，
  报错卡按数组顺序先命中，正面落在 `noData` 上，而同一时刻实测窗口卡有数千万 tokens 可以显示。
  现在降级挑选与跟随路径同一优先级（真在服务请求的那条路由上、有数字的卡优先，报错卡垫底、
  候选池含实测卡），报错且无数字的卡正面改说「查询失败」（错误码与修复提示仍在 tooltip 与面板）。
  client 侧从 207 项涨到 217 项，新增三组回归：新外壳形状能认出现行会话、实机症状原样复现、
  只剩报错卡时的正面文案。
- **"余量百分比只留一份算法"守卫不再数调用点个数**：它原先断言 `remainingPercentOf(` 出现 3 次，
  每加一处用途就得改这个魔数（这次就是它先红，还把 `check-docs` 一起带红）。改成认结构：
  换算只有一处、徽标与次级计量都走它、实测卡一律不出条。

- **「控制台 Cookie 失效」的提示把人指去了插件从不调用的域名**（2026-10-06 实机）：提示写着
  "在 Network 筛选器输入 `bailian-cs`，复制 `bailian-cs.console.aliyun.com/data/api.json` 那条的 Cookie"，
  而预设打的是 `POST https://cs-data.qianwenai.com/data/api.json?action=BroadScopeAspnGateway`
  （`DECLARED_HOSTS` 里也只有后者）。结果是用户在筛选框里打 `bailian-cs` **一条请求都筛不出来**，
  永远抄不对 Cookie。现在提示与中英 README 都点名 `cs-data.qianwenai.com` 那条请求，并说清
  "Cookie 按域隔离、要抄插件实际调用的那台主机"；host 侧新增守卫：该提示必须含预设 URL 的主机名、
  且不得出现 `console.aliyun.com`。
- **网关回 `NotLogined` 时不再只说"没登录"**（同一天的第二次实机）：光说结论没法行动 —— 用户抄来的
  是另一台主机的反爬 Cookie 集（`cna`/`cnaui`/`aui`/`sca`/`atpsida`/`tfstk`/`isg`/`partitioned_cookie_flag`
  + `login_aliyunid_csrf`），里面没有千问控制台的登录票据。现在错误里会写清**插件打的是哪台主机**、
  **收到的 Cookie 有哪些名字**（只列名字，值绝不进提示），并在缺 `login_qianwenai_ticket` 时点名。
  中英 README 的抄 Cookie 步骤也补上两条硬要求：同一台主机 + 必须含登录票据。host 侧从 381 项涨到 388 项。

### Changed

- **`dsh.engines.dsh` 与 `dshhub.compatibility.dsh` 补上 `^0.2.0-0`**：插件一直跑得动 0.2
  （工具与 `/summary` 正常、host 379 项全绿），只是声明还停在 0.1.x；客户端侧本轮已显式支持
  0.2 的会话列表形状，声明与事实对齐。
- **补文档同步**：`allowUndeclaredHosts` 进中英 README 配置表，键数 18、配置表 19 行、
  client 测试 217 项一并改齐；`check-docs` 的英文正文断言冠词放宽为 `an?`（19 行时说 "a 19-row"）。

## [0.4.11] - 2026-09-29

### Security

- **上游错误体里的凭据不再随错误信息出网（CWE-209）**：`SourceError` 的 `raw` 早已按值脱敏，但
  **message** 没有——而 message 同样会随卡片（`card.error`）与 `/probe`（`error: error.message`）
  出网。真实的注入拦截 / WAF 常把收到的 `Authorization` 原样写进错误体（`Invalid Authentication:
  Bearer sk-…`），于是报错信息里就躺着真 Key。现在 `SourceError` 新增可选的 `secrets` 参数，把
  message 与 raw 一起按值脱敏，四条出站路径都把手头的凭据（Cookie / Bearer / 请求体 / AK-SK）传进去；
  "不传就不脱敏"这条契约也用一组对照断言钉住（边界不是魔法，调用点必须传）。回归用例是端到端的：
  起一个把 `Authorization` 原样回显进 401 体的回环服务，断言卡片 `error` 与 `raw` 都不含该密钥。
  （CodeRabbit 在 PR #3 上报出；采纳前我核了代码与四条出站路径。）

### Added

- **出站主机白名单**：`dshhub.permissions.network` 从"文档承诺"变成**运行时断言**——请求发出**之前**
  核主机在声明集合里，未声明一律 `HostNotDeclared` 拒发（含非绝对 URL 的 `BadUrl`）。自定义源指向
  别处要显式打开新配置 `allowUndeclaredHosts`，打开后快照里多一条 notice，不静默降级。
  起因：`endpoint`（用户可配）与自定义源的 `url` 原本能把含 AK/SK 签名的请求打到任意主机而没有任何
  检查，"声明集合 == 实际出站集合"（宪法 V）于是无法成立。代码侧真值 `DECLARED_HOSTS` 与
  `package.json` 的声明由门禁**双向**核对；`docs/adding-a-provider.md` 同步要求两处一起改。

### Fixed

- **门禁宣称的覆盖面大于实际覆盖面**（比漏检更坏的假绿）：
  - 出站主机检查里扫 README 的那行是**死代码**（两份 README 里根本没有那个 URL，实测出现 0 次），
    而只做**单向**比对；`DEFAULTS.endpoint`（阿里云 BSS 的裸主机名）与 `lib/client.js` 的字体 CDN
    这两个**真实**出站主机压根不在被检集合里。现在推导逻辑抽成 `scripts/outbound-hosts.mjs`
    单一实现（预设 + endpoint + FONT_CSS），双向比对，并带扫描面下限自检。
  - 编码护栏只扫 "11 个顶层文件 + 6 个目录一层"，漏掉 `.githooks/pre-commit`（不变量 VI 点名它依赖
    shebang，BOM 会让 shebang 失效）与 `scripts/shots/*.mjs`；改为递归全仓文本文件并带下限自检。
  - 截图契约只数引用条数（同一张图引 7 次即过），而"13 张图存在"由另一份硬编码清单保证，两者从不
    交汇；改为按**集合**核对：名单里每张图都要被对应 README 引到。
  - `check-refs` 只扫 ROADMAP + `workflow/` + `specs/`（19 个活文档），漏掉 `scripts/shots/README.md`
    里那 5 处行号引用；改为全仓 `.md`（豁免 CHANGELOG 与 `reviews/`），现在明确报 34 个活文档。
  - `test/guards.mjs` 的 `rejects()` 捕任何异常都算通过——夹具自己崩了（TypeError）也是绿；现在要求
    消息匹配预期，或至少驳回"不像守卫在拒绝"的运行时错误。新增出站主机正反例 10 条。

- **发布流水线三处静默失手**：
  - **用 `GITHUB_TOKEN` 推的 tag 不会触发 publish.yml**（GitHub 防递归的设计，例外只有
    `workflow_dispatch` / `repository_dispatch`），而一键发版推 tag 用的正是它——tag 看着推成功、
    两处注释都宣称 publish 接手，npm 上什么都没有。现在 `release.yml` 推完显式 dispatch
    （因此补上 `actions: write`）；`publish.yml` 两条入口改为等价（原先 dispatch 路径不建 GitHub Release）。
  - **CI 下"只在 main 发版"闸门被整条跳过**，而 `workflow_dispatch` 的分支是人在 UI 上选的、推的却是
    `HEAD:main`；改为 CI 下校验 `GITHUB_REF === refs/heads/main`。
  - **发布提交撞自家门禁**：先 commit 后 tag，而 CONTRIBUTING 推荐的 pre-commit 钩子会跑 check-docs
    （它要求 CHANGELOG 引用的 tag 已存在）→ 提交被拒、留下"已改已 add、无 commit"的半途状态；
    改为 `git commit --no-verify`（脚本本就在打完 tag 之后跑完整七步自检）。
  - `make_latest: 'true'` 与旁边注释相反（不传该字段才是 API 默认＝新建即标 latest），补发旧版照样
    抢 Latest；改为显式比较版本：严格更高才标，API 查不通时保守不标并告警。

### 修复（评审轮：CodeRabbit 在 PR #3 上的 7 条发现）

- **手动发布要落在 tag 的那个 commit 上**：dispatch 入口原先只从 `package.json` 取版本号，却不核对
  "这次 checkout 是不是该 tag 指向的 commit"——tag 推完之后 main 再前进一格，一次手动重跑就会把
  **后来的代码**以同一个版本号发上 npm，而 GitHub Release 还指着 tag 的 commit（包内容与 tag 不一致）。
  现在真要发布（`dry_run=false`）时 tag 必须存在且指向本次 checkout；dry run 只告警——它的用途正是
  在分支上验机制，那里本来就没有对应 tag。
- **候选版本等于现有 latest 时不再摘掉 latest**：比较从 `>` 改成 `>=`。同一个 release 重跑时，
  旧写法会发 `false`，等于让 action 取消那条已经标好的 latest。
- **出站主机比对走归一化 `origin`**：`https://API.DeepSeek.com:443/` 与声明里的
  `https://api.deepseek.com` 是同一台主机；拿原文比会误报"未声明"（假红）。
- **结构化 `raw` 与 RPC 的单条凭据也进脱敏**：`parseEnvelope` 把上游失败信封塞进 `raw` 时没把
  secrets 传给 `configlessTrim`（按键名过滤挡得住"键名叫 sec_token"，挡不住"值里回显了凭据、
  键名由上游自取"）；`postForm` 原先只把整个请求体当候选值，而上游可能只回显一个 AccessKeyId。
- **`owner/repo` 抽取保留点号**（`owner/plugin.v2.git` 曾被 `[^/.]+` 抓成 `owner/plugin`，
  算出的投稿条目文件名跟着错），并抽成 `scripts/repo-path.mjs` **单一实现**——原先
  `release.mjs` 与 `check-submission.mjs` 各写一份，加 `package.json` 里的 `repository.url` 一共三份。
- `workflow/ENVIRONMENT.md` 去掉会漂的门禁项数（它写着 379/207/32，实跑是 420/224/91），
  并把耗时改成实测的 7 秒——该文件开头自己写着"能查到的东西不写在这里，写下来就是一份会过期的缓存"。

### Fixed

- **徽标只剩余额钱数、条状额度不见了**（0.4.10 引入的偏差）。当前路由解析不出供应商时
  （中转/自定义路由，模型目录不认它），0.4.10 用**模型名**当挑卡线索 —— 而 `deepseek-v4.1-flash`
  是**模型家族**，实际计费路由是千问 Token Plan，于是绑 `deepseek` 的余额卡把额度卡顶掉了，
  实机反馈正是"只剩余额的钱数"。现在线索换成**吞吐行里最近真在服务请求的那条路由**（那才是
  计费路由），再退一步优先"额度/窗口"语义的卡，最后才按官方卡顺序；候选集也补上了"有数字"
  之外的那些官方卡（否则它们会被余额卡直接顶掉）。回归测试补了一个带官方额度卡的 fixture
  模式 —— 默认快照里没有那张卡，所以 0.4.10 那版断言测不出这个 bug。
- 复核口径一并更正：此前几轮的"真宿主真 DOM"证据打的是 3080 的 checkout 实例，而实际使用的是
  打包版 GUI（19387）。本轮起对实际实例量：胶囊数 1、`Token Plan 余量 51%`、条在。

## [0.4.10] - 2026-09-25

### Changed

- **判定口径：宪法原则 I 升到 v2.0.0**（MAJOR —— 按 Governance 自己的档位，改的是 NON-NEGOTIABLE
  原则的边界）。原来那句「没有官方分母就永不出现百分比」写成绝对式，是因为写下它的时候百分比
  **只可能**从 `remaining/total` 派生；现在千问控制台**直接返回** `usage.per1MonthPercentage`，
  绝对式就自相矛盾：一个可追溯到官方字段名的真值，因为同一次查询里另一路没取到而被丢掉，反而违背
  原则 I 第一句（每个数字必须可追溯到官方真值）。新口径：**永不自行派生百分比**（`used/total`
  与任何换算式），**上游直给的比例属官方真值**，可显示、也可照它画余量条（`100 − 已用%` 是同一个
  官方数的反向写法）；缺分母时**不报绝对剩余量**、必须留诊断。同步改：`.specify/memory/constitution.md`
  （含 Sync Impact Report）、`AGENTS.md` 同一句、两份 README「不做什么」、`docs/upstream-contracts.md`、
  `finalizeMeter` 与 `buildConsoleCard` 的注释。修订过程中初稿还写了"缺分母时不画余量条"，实机
  半小时就被否掉（用户："换回条状显示"）——条画的是同一个官方比例，禁它只是视觉上惩罚用户，
  不增加任何真值保护；v2.0.0 尚未随任何已发布版本出厂（0.4.9 打的是 1.0.1 口径），所以在它自身的
  措辞里改掉，不另计版本号。

### Fixed

- **上游慢的时候，千问额度卡整张退回"无数据"** —— 丢掉的正是已经拿到的官方真值。
  实测：连打 5 次 `?fresh=1`，1 次没有分母，那一次全程 19.8 s（单次 `timeoutMs=15000`，四次调用之间
  还有 `minIntervalMs=1200` 串行节流），`quota-config` 撞超时抛错，被
  `catch { /* 拿不到档位额度时仍报已用比例 */ }` 静默吞掉 —— **注释承诺的行为代码没做**：没分母 →
  顶层算不出 `usedPercent` → 前端 `hasNumbers()` 判定"这张卡没数字" → 卡片收起，而且这张退化卡还会被
  TTL 缓存 10 分钟。现在：
  - 宿主半边把上游直给的比例作为顶层 `usedPercent` 发出（不折算绝对剩余量），并给
    `extra.denominatorFailed`；`emptyReason` 只留给真的一无所有的情况；
  - 前端 `hasNumbers()` 认这个数（不再当空卡）；`remainingPercentOf()` 认两个合法来源
    （官方分母派生的 `remainingPercent`，或上游直给的 `usedPercent`），所以徽标照旧是
    **「余量% + 条」**；绝对值仍然不编；
  - `summarizeText`（模型工具摘要）同口径报比例而不是"无数据"；"官方有数就收起实测兜底行"的
    判据**不动**（仍要求官方卡有绝对数字）——把 `usedPercent` 也算进去会让摘要收起而面板仍显示，
    两半边不一致比多印一行更糟（本轮实测发现并回退）。
- **当前路由是包装层时，徽标并排冒出两个胶囊**（实机：`Token Plan 94%` + `DeepSeek ¥33.80`）。
  模型切到 `modlens-qwen-token-plan-cn/deepseek-v4.1-flash` 之后，这个 provider id 既不在余量卡的
  `bindProviders`（`qwen-token-plan-cn`）里也不在余额卡里，于是四处**精确相等**的比较全部落空，
  走"匹配不到就全量显示"的兜底 → 两家并排。现在统一用一层按 `-` 边界的容忍匹配
  （`sameProvider`：任一方是另一方的完整尾段），四处比较共用：徽标选卡、`panelScope: current`
  的面板过滤、吞吐行归属、以及兜底卡的收起判据。边界是必须的 —— 否则 `qwen` 这类短名会把
  `qwen-token-plan-cn` 一起吞掉；真正无关的路由仍照旧退回全量（不是藏成 0×0）。
- 按本轮决定仍**不做**重试、不动缓存时长：退化态下一次缓存周期自然恢复，最坏 10 分钟。

## [0.4.9] - 2026-09-23

### Changed

- **发布流水线的 `verify it landed` 窗口从 60 秒拉到 6 分钟，失败时还会把 registry 当下的
  `dist-tags` / `versions` 打出来**：v0.4.8 那次 `npm publish` 其实**已经成功**（OIDC trusted
  publishing + provenance，退出码 0，回执 24 files / 2.3 MB / shasum 齐全），但 runner 在
  60 秒里连续 6 次 `Cache-Control: no-cache` 查询都拿到旧文档 —— npm 自己还在传播 —— 于是
  verify 判红，连带把后面的 GitHub Release 跳过了。同一步骤在 0.4.6 那次也被骗过一回，
  那次根因是 runner 的本地 npm cache 旧快照：**症状一样、根因不一样**，而
  "绕开客户端缓存"并不等于"服务端已经是新的"。所以这次既拉长窗口（24×15s）又在失败分支里
  直接打印真相，不再靠事后翻 workflow 注解考古。

### Fixed

- **千问 Token Plan 余量整张卡没有数字（上游把账期改成按月了）**。症状：徽标只剩"实测"卡，面板里
  那张官方卡既不出百分比也不报余量，`emptyReason` 写"网关 usage 里没有 per1Week/per5Hour 比例"。
  用 `probe` + debug 核对真实回包后确认：同一个源的 `usage` 只剩 `per1MonthPercentage` /
  `per1MonthResetTime`，`quota-config` 的档位额度字段也跟着从 `weekly` 改名成 `monthly`（档位表
  lite / standard / pro / essential 各回 `monthly` + `five_hour`，另有 `addon_quota.extrabundle`），
  而 `buildConsoleCard` 只认周度与 5 小时两个名字 —— 一条计量都拼不出来。**它不报错**，因为网关
  那次调用是成功的：这正是"认不出的键不报错、只是没作用"的形态。现在月度与周度**两条都读**，谁回
  了读数谁当主计量，老套餐继续走 `weekly`；主计量固定排在 `meters[0]`（前端只渲染
  `meters.slice(1)`，顺序错了就是徽标报一个窗口、明细报另一个）。`addon_quota.extrabundle` 不并进
  分母：官方没说明它与档位额度的关系，折进去就是估算（原则 I）。
- **`probe` 对自动检测出来的源永远回 `unknown-source`**。零配置安装里源不在配置文件里，而是
  `computeStatus` 跑 `applyAutoDetect` 时现挂到那份 config 上的；路由每次从 `getConfig()` 拿一份
  新配置，于是唯一一个"能看上游实际字段集"的入口，对最需要它的源（`token-plan-console`）恰好不可用
  —— 这次诊断就是被它逼着去临时改配置开 debug 的。现在查不到会补跑一次检测再查（检测只做本地解析
  与凭据探测，不打额度端点，同名去重、可重入），404 里的 `known` 列表也跟着变准。

## [0.4.8] - 2026-09-15

### Fixed

- **审查采纳：`lib/client.js` 上 9 处真实缺陷**（Open Code Review 只扫这一个文件，
  逐条对着源码核实后修的；每条都补了断言，client 侧从 168 项涨到 192 项）：
  - **点「更新于」可能等于没点**：`load(fresh)` 原先「只要有请求在飞就搭车」，于是强制刷新
    会静默复用那条没带 `?fresh=1` 的普通轮询（宿主侧 `?fresh=1` 与 `POST /refresh` 都会绕开
    `cacheMs` 回源）。现在搭车规则改成**只允许新的搭旧的**，并且并发时后开的那条不会被
    先结束的那条从 `inflight` 上摘掉。
  - **面板底部那个按钮绕过缓存与 busy**：它直接 `POST /refresh`，不置 `busy`（按钮不会显示
    「刷新中…」），回包也不写 `cache`，还会被并发轮询的旧结果盖回去。现在统一走
    `reload(true)`；`busy` 改为按在飞条数收口；快照按 `generatedAt` 取胜，迟到的旧包不再
    把新数字刷回旧数字。`/token-plan-quota/refresh` 路由宿主仍保留（外部脚本可用），
    浏览器侧不再需要它。
  - **5 小时窗口两头都不出**：`CardDetail` 的 `else` 分支里又抄了一遍同名 `const
    extraMeters` / `hasFiveHourMeter`（只 `slice(1)`、没过滤读数），遮蔽了函数级那两份。
    于是「补一行 5h」的判定看的是**原始** meters，而真正渲染的 `MeterRows` 用的是**过滤后**
    meters —— 一个被当噪声滤掉的 5 小时窗口既不出条也不补行，信号凭空少一路。现在只留一份。
  - **宿主字段形状一变就整枚徽标消失**：`recentThrottle` 用 `for (const row of card.retry ?? [])`，
    `retry` 给成对象/字符串时 `??` 挡不住不可迭代值，抛在渲染里就是 React 把整枚徽标卸掉。
    现在按 `Array.isArray` 取数，并加了脏字段行为用例（`retry` 是对象时徽标与面板照常）。
  - **拖拽/缩放中途面板被卸载会漏绑监听**：手势解绑只挂在 `pointerup`/`pointercancel` 上，
    而宿主换会话重挂座位、按 Esc 关面板时这两个事件都不会再来。现在 `bindGesture` 注册一个
    幂等收口，卸载清理时调用它；**故意不跑 `onUp`**——那会把拖到一半的矩形写进 localStorage。
    Esc 那条路径还顺手补上「关掉面板同时丢掉 `dragBox`」：那是 `pointerdown` 才有的临时冻结态，
    留着的话下次打开会停在半路位置，且再也回不到锚定态。
  - `row.lastRetry != null && row.lastRetry !== undefined` 后半是死条件（`!= null` 已含
    `undefined`），删掉。
  - 余量渐变条的百分比在徽标和明细卡里各抄一遍嵌套三元（改一漏一），收成
    `remainingPercentOf(card)` 一份。
  - `itemText` 是一路猜到底的三层嵌套三元，末分支遇到既无 `remaining` 也无 `tokens` 的条目会
    印出「— / 2000」这种像数据被吃掉的行；改为按「这条有什么数字」早退分支，第三家硬编码的
    「次」统一走 `copy.calls`（英文界面不再中英混排），`expiresAt` 按格式化结果判断而不是
    按字段存在判断（老写法会输出 `· null`）。
  - 手写 CJS 壳里的 `var module` / `var exports` 改 `const`（no-var）。
- **审查采纳 · 第 6 条单独一轮：英文界面不再中英混排**。有 6 组会进画面的文案是硬编码
  中文，绕过了 `COPY` 字典，宿主切英文时它们照样是中文：卡片可信度（`官方接口` /
  `本实例实测` / `数据源`）、自动检测的可解释性文案（`按 {host} 自动识别`、
  `按供应商名自动识别`、`按 Key 前缀自动识别`、`没匹配到官方额度接口，按本实例实测显示`、
  `自动识别`）、重试 tooltip 的 `失败码` 与 `第 {n} 次重试`、摘要行的 `5h窗口`、
  标题 tooltip 的 `区 {r}`，以及 `官方接口：来源` 那个全角冒号。现在中英各补 13 个键、
  全部走字典，中文措辞逐字保持不变（`5h窗口 已用 1.23%` 这类既有断言一字未改地通过）。
  两处**刻意保留**：`formatTokens` 的 `万` / `亿` 由 `cjkTokenUnits` 门控（英文出 K/M/B，
  中文才有这两个字，本来就是按语言分的）；`ctx.logger` 的诊断文案跟全项目中文日志的约定，
  不进画面。并把这次清扫固化成三把锁：`COPY` 的 zh / en 键集必须一一对应（62 = 62）、
  剥掉字典与注释后源码里不得再有会进画面的中文（白名单只有上面那两处，注入一句硬编码
  中文即报错）、以及一组真的用 `lang="en"` 渲染的回归用例（断言 `official API: …`、
  `auto-detected via …`、`failure code`、`retry #3` 出英文，且那五句中文文案一律不在）。
- **按 Open Code Review 的规范自查后修掉一处违规**：面板锚点的 `anchorTop` 原先写成
  嵌套三元（规范里 "Ternary Expressions: nested ternary expressions are not allowed"）。
  改为顺序语句，并加一条源码断言把"锚点计算不许出现嵌套三元"钉住。
  同一次审查还标出 `pickLocale()` 在渲染期改模块级 `uiEnglish` / `cjkTokenUnits`
  —— 那是"渲染期副作用"，但它是"宿主异步写 `<html lang>`"那条时序 bug 的修法，
  值只由 `<html lang>` 决定、同一帧内幂等，故保留并在此留痕。

- **Windows 上发布脚本的自检根本没跑**：`scripts/release.mjs` 用
  `spawnSync('npm.cmd', …, { shell: false })` 跑 `npm run check`，而 Node 24 起
  （CVE-2024-27980 的修复）拒绝在不带 shell 的情况下启动 `.cmd` —— 于是那步直接失败，
  报「自检没过」却给不出任何原因，`main` 与 tag 都推不出去（0.4.7 发布时实机撞上，
  当时手动 `npm run check` 全绿）。现在改成用自己的 `process.execPath` 依次跑
  `npm run check` 那五步：跨平台都是真可执行体，不碰 shell，也不触发 DEP0190；
  失败时会报出**具体是哪一步**，并区分「连启动都失败」和「退出码非零」。

## [0.4.7] - 2026-09-15

### Fixed

- **模型工具整条被宿主拒收**：`token_plan_quota` 的返回对象里 `estimated` / `remaining`
  这类「有才填」的字段会被显式写成 `undefined`。宿主在把工具结果交给模型之前会按
  「无损 JSON」深走一遍（判定在 `@deepseek-ai/dsh-util-values` 的 `walkJsonValue`），
  显式 `undefined`、稀疏数组、循环引用、NaN / ±Infinity / `-0` 任一命中都会让
  **整条结果**变成 `value is not lossless JSON`。在 dsh 0.1.2-rc.1 上实测：仅
  `.cards.0.remaining` 一个 undefined 就让工具通道全灭（徽标本身不受影响，它走 HTTP 路由）。
  新增 `toToolJson()` 在跨界前整形——丢字段而不是丢整条结果，非有限数收成 `null`、
  `-0` 收成 `0`、数组的洞补成 `null`、循环引用截断；`execute` 出口统一套用。
- **兼容声明在预发布线上自相矛盾**：`dsh.engines.dsh` 与 `dshhub.compatibility.dsh`
  原写 `>=0.1.0-rc.5`，但按 semver 的预发布元组规则它**并不接纳** `0.1.2-rc.1`
  （范围里必须有一个比较子带着同样的 `[major,minor,patch]` 元组）。改为逐线并列的
  `^0.1.0-rc.5 || ^0.1.1-0 || ^0.1.2-0 || ^0.1.3-0`，与 `dsh-cost-meter` 同法。
- **浏览器半边失败不留痕迹**：座位注册包在裸 `catch {}` 里，`ctx.get("slots")` 返回
  `undefined` 时也是静默 `return`。徽标一旦因为宿主座位契约变动而不出现，控制台与
  宿主日志两头都没有线索（本轮排查就因此多绕了一圈）。两处现在都走 `ctx.logger?.warn?.()`。
  注意：client 侧的 `ctx.logger` 落到宿主的日志缓冲，**不出现在 DevTools 控制台**——
  想在前台看到挂载结论，仍然只能靠徽标自己在不在。
- **0.1.2 起徽标整个不挂载（本轮根因）**：动态浏览器插件的 fiber 只看得见**自己声明过**的
  服务；没声明时 `ctx.get("slots")` 直接返回 `undefined`（直读 `ctx.slots` 则抛
  `cannot get property "slots" without inject`，判定在 `cordis-client-runner` 的
  `dynamicCordisContext`）。本插件的 `apply()` 于是走「无 slots 服务」分支静默退出——
  不注册、不轮询、不留日志。现在在返回对象上声明 `inject: ["slots"]`（与
  `dsh-client-ui-skill-explorer` / `dsh-git-graph` 同法）。`sessions` / `modelDirectories`
  刻意**不**进这个列表：它们是可选依赖，列进去会让 fiber 无限等待 provider，缺一份就是
  整个徽标停摆，比退回全量显示更糟。
- **座位占位只进不出 + 更好的座位后到拿不到**：`slots.inject` 工厂在该座位每次渲染时
  都会回调一次。原先是个 `let mounted = false` 的一次性闩锁——置位后既不随 disposer
  复位，也不区分是哪个座位占着。两个实机症状都出自它：切换会话把输入区卸载重挂之后
  徽标永久消失（"重启后所有历史会话都看不到"）；宿主先渲染通栏行、工具行后到时，
  徽标被钉在视口最左边的通栏上（"位置不对"）。现在占位记名 + 卸载释放 + 按偏好迁移，
  同一时刻仍只有一个座位挂着徽标。
- **中文界面里徽标变成英文**：语言原先在 `apply()` 里 `pickLocale()` 定一次。宿主的 locale
  插件是**异步**把 `zh-CN` 写进 `<html lang>` 的（`packages/client/locale/src/client/index.ts:149`），
  而动态插件的 `apply` 可能跑在它之前——那一刻 `<html lang>` 还是空的，只能退回
  `navigator.language`（操作系统语言），于是中文界面里徽标整屏英文，且不重载永不纠正。
  现在徽标每次渲染都重取语言。
- **面板不按当前模型收敛**：宿主默认 `panelScope:"current"`，但客户端的判定是
  `watchActive && … && panelScope === "current"`，而 `watchActive` 依赖 `sessions` /
  `modelDirectories` 两份服务。它们没进 `exports.inject` 声明，`ctx.get` 就返回
  `undefined`，`watchActive` 恒为 `false`，面板于是**永远退回全量显示**（实机反馈：
  「跟随当前模型，不要显示全部」）。现在三份服务一起声明。取舍写进代码注释与 README：
  任一服务缺席（例如 profile 停用了模型选择插件）时 fiber 会一直等 provider，整个徽标
  不出现，而不是退回全量。

### Fixed（面板遮挡，本轮修好）

- **面板被输入框遮挡**：实机探针证据 —— 面板 `position:'absolute'`、
  父节点是工具行里一个无类名 DIV（**不是** `body`）、面板下缘的命中测试落在
  `g9YjGG_card`。也就是 `canPortal` 为假，退回 CSS 锚定，被卡片的 `overflow` 沿上缘裁掉，
  不是 z-index 问题。根因与 `slots` 同一类病：`react-dom` 确实在平台模块表里
  （`packages/client/web/src/platform.ts:9`、种子表 `seed.ts:30` 也带着 `createPortal`），
  但动态插件要用的平台模块必须在 **`dsh.client.external`** 里点名
  （`packages/client/modules/src/index.ts:210`），而本插件的 `dsh.client` 只有 `platform`。
  于是 `require("react-dom")` 抛错，被 `client.js` 那个 `try/catch` 静默吞掉，
  `createPortal` 留成 `null`。修法是补 `dsh.client.external: ["react-dom"]`，
  实机确认面板重新 portal 到 `body`，不再被卡片上缘裁掉。
- **面板反过来盖住输入框**：portal 修好之后症状翻过来了 —— 探针量到 `position:fixed` +
  `parent=BODY` + 面板下缘命中的是它**自己**，说明不是被遮，是它在遮别人：锚定底边只贴到
  **徽标所在那一行**上方，而徽标在卡片底部的工具行里，486px 高的面板正好压在卡片和输入框上，
  点开就打不了字。底边改为贴**输入卡片上缘**（`closest("[class*='_card']")`，取不到才退回
  徽标上缘），面板体高度的可用空间也按卡片上缘算。
- **面板跑到视口左上角**：断线重连后徽标可能被卸载或尚未布局，`getBoundingClientRect()`
  全是 0，于是 `bottom = vh - 0 + 6 = vh + 6` 把整块面板顶出视口上沿，看着就是缩在左上角
  （实机反馈："过一段时间，面板会出现在左上角"）。现在先判锚点可信度（`isConnected` +
  退化 rect），不可信就退到「水平居中、上三分之一处」的悬浮位，保证面板始终完整可见、✕ 点得到。
- **"模型未知"不再等于"徽标消失"**：`Badge` 里原先有一条早退 —— `watchActive` 为真但
  `provider == null`（空白会话、切会话/重连的瞬间目录还没发布 `current`）就返回一个空的
  `.tpq`。它才是"长时间挂机后消失""打开会话又消失"的正面原因：徽标不是没挂载，是自己
  把内容清空了，而 0×0 看起来和"插件坏了"完全一样。按已定口径统一降级为全量显示，
  等目录发布后订阅再把胶囊切回跟随当前模型。
- **匹配不到当前路由就整个不显示**：`panelScope:"current"` 下按当前供应商收敛后一张卡
  都不剩时，徽标与面板一起空掉（实机反馈："匹配不到就改成全量显示"）。现在两处都退回
  全量：自定义路由、`providers` 写成通用名这类情况，至少还能看见别的源的余量。
- **胶囊位置**：按用户选定，首选座位从 `conversation.input.left` 改为
  `conversation.input.right` —— 徽标跟随当前模型供应商，就该贴在模型选择器左边
  （`.trailing` 里排在 model 座位之前，且是 list 座位，不挤掉官方控件）。工具行左侧与
  通栏行仍按优先级作为回退。

### Fixed（长时间挂机后徽标消失，本轮修好）

- **断线重连后徽标永久藏空**：模型观察原先只在 `sessions.list.current` **变化**时重挂目录
  （`if (current === watchedSession) return`）。宿主重连后会重建目录 store，而会话 id 往往
  没变 —— 于是等不到第二次 `follow()`，旧订阅又挂在已被替换的 store 上收不到发布，
  `modelWatch` 停在 `(null, null)`，Badge 里 `watchActive && provider == null` 那条分支
  就把徽标整个藏空（实机反馈："长时间不看这个页面之后插件会消失"）。现在两条口子自愈：
  id 没变但已经看不到模型时照样重挂，外加一个与轮询同量级的兜底重挂（`MODEL_RETRY_MS`，
  靠 `directory.load()` 把 current 拉回来）。

### Added

- 宿主测试补 6 项无损 JSON 回归闸：`toToolJson` 的四类畸变、JSON 往返一致性，
  以及 `execute` 出口确已套用的源码断言。

## [0.4.6] - 2026-09-08

### Added

- **发布自动化**：`.github/workflows/publish.yml` 接 `v*` tag，在 CI 里核"tag ↔ `package.json` ↔
  CHANGELOG 三处一致" → 跑全量 `npm run check` → 扫 tarball（有没有夹带截图中间产物、有没有漏掉
  README 引用的图）→ `npm publish --access public` → 回读 registry 确认版本真的上了。任一步失败
  都发不出包。鉴权两种都支持：配了 npmjs 的 Trusted Publishing 就走 OIDC（带 provenance、零 secret），
  配了 `NPM_TOKEN` 就自动改走 token。
- `scripts/release.mjs`（`npm run release -- --patch`）：切版本、把 `[Unreleased]` 搬进
  `## [X] - 日期` 并补 compare 链接、提交、打 tag、跑全量自检，全绿才推 `main` + tag。
  前置会拦四件事：工作区不干净、不在 `main`、`[Unreleased]` 是空的、版本号或 tag 已被占用。
  先加 `--dry-run` 可以看计划而不写入任何东西。
- **浏览器一键发版**：`.github/workflows/release.yml` 接 `workflow_dispatch`，Actions 页面点
  Run workflow → 选 `patch`/`minor`/`major` → 跑。跑的还是上面那段 `release.mjs`，逻辑不复制；
  差别只在 runner 上 checkout 是 detached HEAD 且没配过 git 身份 —— 脚本看到 `GITHUB_ACTIONS=true`
  会补 `user.name/email` 并把推的分支写成 `HEAD:main`。commit 里带 `[bot]` 署名，不冒名。
- **tag 一落地自动开 GitHub Release**：`publish.yml` 在 `npm publish` + 回读 registry 之后
  追加两步 —— 用 `scripts/extract-changelog-section.mjs` 从 CHANGELOG 抠出这一版的正文（逐行
  扫，不用 `\s*\n` 那种会连吞下一节的正则；同一套代码在 `release.mjs` 里也踩过的坑），落成
  `release-notes.md` 交给 `softprops/action-gh-release@v2` 的 `body_path`。抽错节等于把公告
  挂到别的版本下面，8 条回归锁进 `test/host.mjs`。publish 失败（`verify it landed` 红灯）时
  公告也不会建，registry 与 GitHub 上不会一个说发了一个说没发。

### Fixed

- **每点一次标题栏，明细窗口就永久大一点**（实机反馈）。根因不在点击，在**量到的和套回去的
  不是同一个盒**：拖拽/缩放存进 `localStorage` 的是 `getBoundingClientRect()` 的 border box，
  而 `.tpq-panel` 没写 `box-sizing`，`style.width/height` 默认按 content box 解释 —— 于是每轮
  加回 1px×2 边框。而标题栏的 `onPointerDown` 会先 detach 并存一次尺寸，所以"只是点了一下
  额度明细标题"也会触发。实测连点六次 `382→384→386→388→390→392→394`；`.tpq-panel` 加
  `box-sizing:border-box` 后六次稳定在 `380×434`。
  **双击标题栏复位保留不动**（先试过删它，但那治不了这个 bug —— 单击同样会存尺寸；
  真正的问题在盒模型，修好后功能完好，实测双击仍能清掉悬浮矩形回到锚定态）。
  三条回归锁进 `test/client.mjs`：`.tpq-panel` 必须是 border-box、`onDoubleClick: resetFloat`
  与 `resetFloat` 本体都必须在（均已反向验证会红）。
- **OIDC 发布被 setup-node 的 `registry-url` 挡在门外**（首次真跑 publish.yml 时踩到）。
  `actions/setup-node@v4` 只要给了 `registry-url: https://registry.npmjs.org`，就会往
  `~/.npmrc` 写一行 `_authToken=${NODE_AUTH_TOKEN}`；npm 客户端**不展开 `${...}`**，于是 OIDC
  那条本应"没 token、走 runner 注入"的路被这把字面量假钥匙挡住，返回 "Access token expired
  or revoked"（真实原因完全无关）。修法是 setup-node 只留 `node-version`，token 路径下由
  发布步骤自己 `printf ... >> ~/.npmrc`，OIDC 路径保持 `.npmrc` 里没有 `_authToken` 键。
  `test/host.mjs` 三条新断言：`publish.yml`/`release.yml` 不许再出现 `registry-url:`、
  token 分支必须显式写 `_authToken`。
- **publish 流水线不幂等，重跑永远发不出去**（v0.4.6 首跑撞上：`npm publish` 真把包传上去了，
  `verify it landed` 却因为 `npm view` 读 runner 本地 `~/.npm/_cacache` 拿到旧快照，误报
  60 秒查不到 → 整条 run 判失败 → 后面的 GitHub Release 步骤被跳过；下一次 tag 强推重跑，
  `npm publish` 又被 registry "You cannot publish over the previously published versions"
  挡下来，公告就永远建不出来）。两处一起改：publish 把这条 E403 当"其实已经发过了"继续往下走；
  verify 换成 `curl -fsSL -H 'Cache-Control: no-cache' registry.npmjs.org/<pkg>` 打 HTTP，
  绕开 npm 本地缓存。两条各一条断言锁进 `test/host.mjs`（371 → 373 项）。

## [0.4.5] - 2026-09-08

### Fixed

- **徽标收成工具行里的一枚小胶囊**（实机反馈"效果太差"后的定案）。之前 0.4.4 的 312px 上限没治本：
  换行取决于模型名的**内容宽度**，CSS 容器查询只量得到容器（卡片 ~773px）宽度、量不到内容宽度，
  所以任何固定上限都可能被长模型名挤到第二行。最终做法不是搬位置，而是**把徽标做小**：只留
  「渐变条 + 余量数字 +（实测时）那颗 `实测` pill」（约 126px）。**pill 特意留在脸上**：它是
  "这张卡不是官方余量"的唯一即时信号，收进 tooltip 等于把本插件最要紧的立场藏到悬停后面。
  速度、剩余天数、当前模型、来源一律进 tooltip，详细内容交给点开后的明细面板。
  胶囊宽度足够小，和「+」、工作区、模型选择器、上下文条、发送键
  挤在同一条 `flex-wrap` 工具行里也放得下（最坏情况仍 < 764px），不再换行。做成胶囊观感：全圆角 +
  一层淡底 + 细边框。
- **老外壳没有工具行座位时退到 dock，且 dock 态对齐卡片列**。dock 是通栏行，裸徽标会孤零零贴在视口
  最左边、和居中的卡片对不上。dock 态包一层 `.tpq-dock`，复刻卡片居中几何
  （`max-width = --dsh-composer-card-max-width` + `--dsh-composer-side-clearance` 内边距），徽标左缘落在卡片左缘上方。
- **明细面板向上展开时，标题栏的 ✕ 会被屏幕顶端裁掉**（短窗口 / hero 居中态）。面板朝上弹、底边贴徽标
  上方 6px，内容高时整块顶出视口、✕ 看不见也点不到。锚定态现在把面板体高度夹到「徽标上方可用空间」
  以内：底边不动、顶边往下挪，✕ 永远落在 8px 视口边距内（等价于「把详细界面向下移动、给 ✕ 留空间」）。
  悬浮态（拖出/缩放）不受影响。座位契约、dock 对齐契约、面板夹取契约进 `test/client.mjs`。
- **面板「吞吐」一行看不明白**（实机反馈）。三处叠在一起：
  ① 同一行混了两套量纲 —— 中文阶梯里插着一条 `≥1e6 → M`，于是 `近 60 秒 38.4万 · 近 5 分 2.47M`
  并排出现；现在中文只用 万/亿，英文只用 K/M/B。
  ② 数字不带单位 —— `近 60 秒 38.4万` 读者不知道是 token 还是请求，`247.0万/8` 更像一个除法；
  现在写成 `38.4万 tok` / `247.0万 tok / 8 次请求`，实测卡的 `窗口内已用 7天 84.7万` 也补上 `tok`。
  ③ 聚合速度之外又逐家列一遍 `qwen-token-plan-cn 50.2 tok/s · deepseek-official 161 tok/s · …`，
  与头部重复、常出现两家同速（看着像坏了）、还把这格撑到换行 —— **整行删掉，只留聚合值**；
  逐家数据仍在快照里，需要时走 `action=status`。
- **英文界面整屏中文标签**：服务端同时发 `label`（中文）与 `labelEn`，客户端却只读 `label`。
  现在界面语言是英文时优先读 `labelEn`（面板卡头与多窗口计量条），取不到才退回 `label`——
  客户端不翻译，想要英文标题就在条目里写 `labelEn`。README 的 `label`/`labelEn` 那一行原来写着
  "当前界面不消费它"，已同步改成实际行为。
- **`ok()` 断言失败时不给现场**：只打一行"X 没出现在输出里"，这轮排查三条此类断言时完全无从下手。
  现在 `ok(label, cond, context)` 可带现场片段，失败时打出来（截 900 字）。
- **座位偏好与测试互相矛盾**：代码与注释早已改成"首选工具行座位、dock 兜底"，但两条测试还断言
  dock 必须在前（上一轮翻转时漏改），一直红着。按代码与 README（"输入框**工具行**里的徽标"）
  统一成工具行优先，测试同步改正。

## [0.4.4] - 2026-09-08

### Added

- **明细面板标题栏加了关闭用的 ✕**（`aria-label` + tooltip，中英各一份）。此前只有"再点一次徽标"和
  `Esc` 两条关闭路径——都在，但都得先知道这个习惯。测试锁住四件事：按钮在、带可读标签、
  自己挡下 `pointerdown`（标题栏整条是拖拽把手，不挡就被 `beginDrag` 捕获），以及它没把拖拽把手替掉。
- 两条回归锁：`test/host.mjs` 断言 `window:<provider>` 的标签只写供应商名；`test/client.mjs` 断言
  `.tpq-chip` 的 `max-width` 上限存在且 **≤ 实测折行阈值 317px**（写死数字是为了有人放宽前先回去量一遍）。

### Fixed

- **徽标会把输入框那一行挤换行**（模型选择器被顶到第二行）。两层原因，缺一不可修：
  ① flex item 的 `min-width` 默认 `auto`，徽标顶在自己的内容宽度上不让收缩；
  ② 更关键——宿主那一行是 `flex-wrap: wrap`，**分行按各项的 base size 决定**，收缩只发生在分行之后，
  所以光"允许收缩"救不了它。实测（输入列是固定宽的居中列，980/1150/1400 窗口都一样）：
  徽标 ≤317px 一行，320px 起折行。现在上限取 312px，并给名字加了省略号（完整名一直在 `title` 里），
  数字与「实测」pill 用 `flex:none` 保住——**能裁的只有供应商名**。
- **同一枚徽标里出现两次「实测」**：`window:<provider>` 生成的标签是 `minimax-cn 实测`，
  右边那颗 pill 又写一遍 `实测`。现在标签只写供应商名，「实测」由 pill 负责（徽标与面板卡头都有）。
  顺带把重复掉的 ~40px 还回来：`minimax-cn` 全家桶的自然宽度从 345px 降到 296px，
  常见供应商名**一行放得下且不截断**。

- **✕ 与标题栏挤在一起**（实机反馈"这个 x 跟额度明细重合了"）。量出来两件事：
  ① 默认 380px 面板里 `当前模型: qwen-token-plan-cn/qwen3.8-flash` 那串**折成了两行**
  （标题行从 20px 被撑到 34px），✕ 跟着错位；② 按钮的负外边距把它往面板圆角上拽，
  悬停底色正好压在边框上。现在标题行**永远一行**：模型名走省略号（完整名进 tooltip），
  ✕ 外边距归零（距右缘从 10px 变成 14px）。四条 CSS 契约进 `test/client.mjs`。
- **英文界面里印着中文字符**：`formatTokens` 的单位写死「万/亿」，英文徽标会长成
  `84.7万 tok … measured in5d` 这种半中半英。现在紧凑单位跟着界面语言走（中文 `2.3万` /
  英文 `23K`，≥1e9 才用 `B`）。没有给 `formatTokens` 加 `copy` 参数——它有 14 个调用点，
  漏一个就是同一屏两种单位并存；改成在 `pickLocale()` 里记一次语言风格。
- **`pickLocale()` 让浏览器语言盖过了宿主语言**：原来是"两个来源里任一说 zh 就算 zh"，
  于是**中文操作系统 + 英文界面**的用户会看到一枚中文徽标嵌在全英文界面里。
  现在以宿主自己写的 `<html lang>` 为准，取不到才退回浏览器语言。

### Changed

- 截图全部重拍（标签变了）。README 顶部那段 ASCII 示意图原来把余量条和「实测」画在同一枚徽标上，
  正好违反本插件"没分母就不画条"的立场——改成并排两行，一行官方、一行实测，把这条差异直接摆出来。

## [0.4.3] - 2026-09-08

### Added

- README 的**三种状态**三连图（`state-deepseek-balance` / `state-token-plan-credits` / `state-no-history`）：
  同一取景（面板浮在聊天区左上角、底部徽标行进同一个裁切框），只差当前模型 —— 一张图同时给出
  「当前模型 → 面板里那一张卡 → 徽标怎么报」这条链。为此 `fixture.mjs` 加了两个卡型：
  官方 Credits 单窗口卡，和**字段缺席**的零记录实测卡（照 `lib/index.js:368-376` 的形状，
  不是 `tokens: 0` —— 后者会拍出一张宿主永远发不出的「0 tok」）。
  英文套只有前两张：那句解释文案宿主目前只发中文（`lib/index.js:376`），编一句英文等于拍假图。
- `make-shots.mjs` 会补全假宿主的模型目录：徽标与面板都跟着当前模型的供应商走，
  而 fixture 目录只有 DeepSeek 与 OpenAI 两家。做法是在浏览器侧改写那个客户端包里的一段常量
  （`dsh web` 发的是预构建包，改宿主源码不重新构建不生效），锚点找不到就直接失败。
- `screenshots.json`（仓库根）：向插件市场声明截图与展示顺序。上游规范允许 1–8 张、
  相对路径不得跳出插件目录；**不声明时市场会从 README 自动抽取**，声明只是取得顺序与选择权。
  顺序把 PNG 放在 GIF 之前——万一某个店面不处理动图，前面的静态图仍能正常呈现。
  该文件只给目录站读（它读 GitHub 仓库），因此**不加入 npm 的 `files`**。
- `check-docs.mjs` 规则 10 扩到十三张图，并新增两条口径检查：英文套的卡字段不得出现中文
  （宿主双语字段除外）、零记录实测卡不得带本该缺席的字段。

### Changed

- `RELEASE.md` §4 重写投稿路径：原写的"网页新建文件会自动 fork 并直接开 PR"实测**是错的**
  （带子目录的深链接在无写权限时直接报错），换成实际走通的 fork → git 推分支 → 写死 base 的
  compare 链接，并记录 PR #4581 与"fork 的 PR 需维护者批准工作流"。
- `ROADMAP.md`：T3.9 勾选；两处过期计数按实测更正（`data/plugins/*.yml` 3196 → **3304** 条、
  `category: usage` 178 → **182** 条）。

### Fixed

- 截图流水线里两个**静默失败**：「内测声明」模态在 fixture 模式下根本关不掉（假宿主没有 settings 写入
  通道，`WelcomeNoticeStore.acknowledge()` 永远判失败），那行「暂时无法保存确认状态」的错误正好压在徽标上，
  于是图里"面板有了、徽标没了"而脚本一路绿；现在改为按模态标题定位后再点/摘除，并以
  `elementFromPoint` 判定"没有浮层挡着徽标"作为唯一通过条件。
- `deepClick`/`clickText` 只归一化了页面文本、没归一化待匹配串，带空格的名字
  （`Qwen3.8 Flash`）永远点不到；`GPT-5` 没空格，所以这个坑藏了很久。

## [0.4.2] - 2026-09-07

### Added

- README 的四张截图（中英各一套）：改由 `scripts/shots/` 用**合成数据**生成——CDP 拦下同源
  `/token-plan-quota/summary` 与 `/token-plan-quota/refresh` 换成 `fixture.mjs` 造的对象，画面状态由宿主自带的
  `?fixture` 模式提供。真实余额、真实日期、真实用户目录不会进入仓库，跑图实例也不需要任何凭据。
- `scripts/check-docs.mjs` 规则 10：四张图必须存在且非零字节、README 不得再留「截图位」占位块、
  合成 payload 仍符合产品口径（键 ⊆ `publicCard()` 白名单、实测卡不带百分比、百分比与 `remaining/total` 自洽）。
  三条破坏性注入均已验证会转红。

### Changed

- README 顶部原先那段 ASCII 示意图旁边补上了真图；英文 README 改用英文界面截图（`--lang` 驱动界面语言）。

### Fixed

- **npm 包里的 README 图片不再 404**：`package.json` 的 `files` 之前只有 `lib`/`cordis.patch.yml`/三份 md/`LICENSE`，
  不含 `docs`，而 README 引用的正是 `docs/images/*`——GitHub 页面正常、npm 页面全断（本地看不出）。
  现在 `files` 补上 `docs`。中间产物（合成 payload 快照、GIF 帧）改落在仓库根的 `.shots-work/`——
  一开始放在 `docs/images/_debug`、`_frames` 并指望 `.gitignore` 排除，结果 `npm pack --dry-run` 显示
  **显式 allowlist 会压过 `.gitignore`**，34 帧 JPEG 被一起打进了包。这条就是"必须看 dry-run 文件表"的理由。

### 说明

- 本版本只动文档与出图物料，`lib/**` 的产品逻辑一行未改。
- 记录一处既有 i18n 缺口：`formatTokens` 把中文数量单位「万/亿」写死，英文界面会出现 `84.7万 tok`。

## [0.4.1] - 2026-09-07

开源发布前做了**四轮盲测**：中英文档各交两名读者，只准读 README，不许看代码、不许上网，回答同一组配置题。
独立答不出来、或读出相反结论的地方，就是文档的洞——四轮共补了六个洞，其中两个是功能/诊断缺口。

### Added

- **`enabled: false` 现在连自动检测一起压住**：`{"id":"moonshot-balance","enabled":false}` 写下去，检测就不会
  再把这张卡补回来，诊断块 `skipped` 留 `disabled-by-config`——「没认出来」和「你关掉了」从此分得开。
  此前"我只想干掉某一张卡"这个最高频诉求，文档里没有答案。
- **绑定漂移提醒**：手写源写了 `providers` 却没有一条对得上在用路由时，宿主日志会直说"这张卡查得到也不会
  露面，改 `providers` 或设 `panelScope: all`"。第三轮盲测照文档写法试出来这个坑——预设自带的 `providers`
  是 `moonshot` 这类通用名，不含用户的路由 id，表现正是本项目犯过的那类"查得到却看不见"。
- README 新增两节：**「只想关掉某一张卡」**（带可抄的 JSON）与**「卡片空着、又没报错，按这个顺序查」**
  （probe → 键名 → 字段路径 → 卡整个不出现的两种原因）。中英同步。
- README 补一张**手写条目可用键的权威表**（28 个键，逐个标注用在哪、默认值、哪个构建器消费），并明确
  「认不出的键不报错、只是没作用」——所以键名打错的表现是卡片空着，不是启动失败。
- `check-docs` 加三条硬检查：配置表逐行必须等于 `DEFAULTS` 键（`moonshotRegion` 是唯一例外）、条目键表逐行
  必须被代码 `source.<key>` 真读到、正文成对写的 "N/M tests" 必须等于实跑数（这条一上线就抓到英文 README
  里漂着的 324）；再加一条编码护栏（BOM / U+FFFD / GBK 私用区残骸）。六种损坏逐一验证可捕获，附对照组。
- **投稿条目纳入 CI**：新增 `scripts/check-submission.mjs`（并入 `npm run check` 与 manifest job），守
  `RELEASE.md` §4 那段权威 YAML——分类在上游取值表里、含 `: ` 的加了引号、行尾没有逗号、以句号结尾、
  条目文件名符合 `<owner>__<repo>.yml`。更要紧的是**描述与代码双向核对**：点名的厂家必须在预设里真有
  对应源，而 MiniMax / Anthropic / Gemini 这类"官方无额度端点"的 ❌ 档一旦写进描述就红。
  四个方向各注入验证过（包括把 OpenRouter 预设临时改名，确认它真能抓到脱钩）。

### Changed

- **讲清"写了 `sources` 会不会把检测关掉"**：那句"以你写的为准"（本版自己写进去的）与"关一张卡不影响别的卡"
  读起来互相打架，第三轮两名读者都因此不敢落笔。现在改成「**叠加层，不是替换**」，并把"已覆盖"限定为三种
  精确含义（`providers` 含该路由 / 同名 `id` / `enabled:false`），各对应一个 `skipped` 原因
  （`id-taken-by-configured`、`disabled-by-config`），凭据解析不到则单列为 `no-credential` 并列出试过的引用名。
- **说清关掉一张卡之后还剩什么**：认得出的厂家各只有一条官方源，关掉它就**没有卡**（实测兜底只挂在
  **认不出**的路由上）；千问是唯一同时有官方与实测两条预设的，关掉 `token-plan-console` 后 `token-plan-window`
  照旧；认不出的路由**每条各挂一张** `window:<provider>`，要连它一起关就点名
  `{"id":"window:<路由 id>","enabled":false}`。三条不对称各有一组带对照的测试钉住。
- **统一术语**：`provider` / 路由 id / `providers[]` 里的字符串是同一个东西（宿主 `llm.listProviders()` 的
  `id`；比较时忽略大小写，`.` `_` `/` 一律当 `-`）。
- **`panelScope: current` 的可见性第一次写进文档**：按路由过滤意味着**阿里云那三条在 `current` 下永远看不到**
  （账户余额与资源包没有供应商归属），要看只能设 `"all"`。
- 强制开某张官方卡的写法改为带 `providers` 的对象形式——只写源名会让卡片落在面板视野之外。
- `detection` 块的可见位置说明白：只在 `GET /token-plan-quota/summary` 的返回里，**明细面板不渲染它**。

- **文档不再写自己做不到的事**：`token-plan-window` 明确标注为"千问本地实测账本"而非自建窗口预设，并在
  「它不做什么」写死**没有"我手填额度上限"的窗口**（分母只能来自官方接口）；`card.meters` 从"配置键"改标为
  快照里的卡形状，多行窗口只有 `token-plan-console` 会产生；`docs/adding-a-provider.md` 同一处同步。
- 配置表改为**一键一行**（18 行 = 17 个 `DEFAULTS` 键 + `moonshotRegion`），阿里云专属五个键标注"仅阿里云使用"，
  `refreshMinutes` 说清「TTL = 分钟 × 60s，下限 15s，所以 3 就是每 3 分钟」。此前合并行让"17 个键"这句
  自查声明对不上任何人自己数出来的行数。
- 说明「只看 API host，不看控制台域名」：`platform.kimi.com` / `platform.moonshot.cn` /
  `bailian.console.aliyun.com` 不参与识别，并给出 Kimi 用户的路径；`labelEn` 如实标注**当前界面不消费**。

### Fixed

- **CI 六个 job 全红、本机全绿**：`process.env.X = undefined` 在 Node 里写入的是字符串 `"undefined"`，
  于是"未设 `DSH_HOME`"那条用例在 CI 上把默认路径算成 `undefined/...`。本机之所以看不出来，是因为
  宿主恰好导出了 `DSH_HOME`——本地跑得越顺，越是骗人。现在这条**显式删除**变量，恢复也统一走
  `setDshHome()`；另在三种环境形态下各跑一遍（无 `DSH_HOME`＋空 HOME、本机常态、`DSH_HOME` 指向无关目录）。
- **`check-docs` 的 tag 死链检查会假红**：`actions/checkout` 默认给的是"单层且不带 tag"的克隆，
  那里四个 tag 全部"不存在"。manifest job 改为 `fetch-depth: 0` 取真实 ref；检查本身遇到浅克隆/
  非仓库安装时**出声跳过**（`note:` 一行），而"非浅克隆但一个 tag 都看不见"仍然红，只是把两条对策
  一起写出来（删链接 vs `git fetch --tags`）——这条检查当初就是靠"仓库其实没 tag"抓到四个死链的，
  不能为了 CI 安静把它做成空转。
- 手写条目不写 `label` 时卡片标题为空 → 回落成条目 `id`（徽标 tooltip 直接用了 `label`，此前会渲染出 `undefined`）。
- `plan.skipped` 从未透出到诊断块：规则层判定的跳过原因（含新增的 `disabled-by-config`）现在会出现在
  `detection.skipped` 里，与本地更详细的凭据记录合并去重。

## [0.4.0] - 2026-09-06

### Added

- **零配置自动检测**（`lib/detect.js`）：按宿主在用的供应商路由决定该开哪些数据源，
  不再需要手写 `sources` 与 `providers`。识别优先级 `baseURL host` > 路由名 > Key 前缀，
  都没命中就挂 `window:<provider>` 实测源。规则表是纯函数层，不打网络、不读文件，
  所以全部可离线测试，不需要任何真 Key。
- 每张自动开出的卡带 `detected: {by, rule, host, fallback, credentialRef}`，
  标题 tooltip 会写「按 api.moonshot.ai 自动识别 · 区 international」；
  快照新增 `detection` 块（在用路由 / 开了什么 / 谁因何被跳过 / 谁没被认出）。
- `autoDetect` 配置项（默认开）。用户写过的源永远赢：某路由已被任意源覆盖，检测就不再碰它。
- 凭据引用优先沿用路由 profile 点名的那个（如 `MOONSHOT_CN_API_KEY`），不必重复配置。
- 测试改用每进程唯一的 `os.tmpdir()` 目录，Linux/macOS 与 CI 可直接跑。

### Changed

- 明细面板改为**常驻小窗**：取消「点外面就关」，关闭只由再点徽标或 Esc 决定。
  原先的实现依赖宿主输入区的 DOM 属性，而线上产物里那些属性并不存在，导致点哪儿都关。
- 一家只展示一张额度卡：官方卡**有数字**时收起自动挂的实测兜底卡；官方卡变成错误卡
  （Cookie 过期等）时兜底必须回来。收合放在看得见数据的显示层，不在规划期决定。

### Fixed

- Cookie 型源不再继承检测写入的 `bearerRef`——曾导致千问官方余量卡报
  「未配置凭据 BAILIAN_CONSOLE_COOKIE（…或设同名环境变量）」，而 Cookie 其实一直在。
- 检测不再按路由名冒充别家：`deepseek-modlens` 这类指向本地代理的路由曾被认成
  DeepSeek 官方，开出第二张同名源；同名源共用 TTL 缓存并互相覆盖，表现为
  「两张余量卡、数字还不一样」。
- 实测窗口不再被误判为「缺凭据」而跳过（它本来就不需要凭据）。
- 一个窗口只有在该套餐真回了读数时才成为一条计量；`quota-config` 里躺着的档位配置
  （如个人版 `five_hour=3000`）不再被渲染成「5 小时窗口 额度上限 3,000」这种噪声。
- `deepseek-balance` 补上出厂适配器真实注册的路由 id `deepseek-official`
  （此前只绑 `deepseek`，卡片查得到却永远不显示，还每 10 分钟白打一次上游）。

## [0.3.0] - 2026-09-06

### Added

- 一张卡可承载**多个窗口**（`card.meters`）：宿主统一派生百分比，前端逐条渲染细渐变条。
  千问余量卡的 5 小时窗口从此是自己的计量行，不再是摘要尾巴上的一句小字。
- 新数据源：`moonshot-balance`（Moonshot / Kimi 开放平台，`.cn` CNY 与 `.ai` USD 两区）、
  `openrouter-credits`（OpenRouter，余额＝累计充值 − 累计花费）。
- `regions`（一家多 host/币种）、`derive`（一次加减的派生表达式）、静态 `unit`
  （端点不回币种字段时由区给出）、源级 `errorHints`（同一个 401 在不同家给不同人话）。
- `"window:<provider>"` 简写：给任意供应商挂实测窗口，不必手抄整个源对象。
- 4xx 卡片会捞上游错误体里的 `error.message`，不再只报一个状态码。

### Fixed

- 实测卡一律不出余量条、不出百分比（宿主剥一遍、前端再兜一道）：
  没有官方分母的比例就是估算，而估算不是本插件的口径。
- `0` 余额与欠款按真值显示，不再被当成「没数据」。

## [0.2.0] - 2026-09-06

### Added

- 徽标跟随当前会话的模型供应商切换（订阅宿主 `sessions.list` → `modelDirectories`），
  不轮询、不打网络；拿不到这两个服务的老外壳退回全量显示。
- 明细面板可拖出悬浮（`createPortal` 挂到 `body`、fixed 视口坐标）、右下角拖拽缩放，
  位置与尺寸记进 `localStorage`，双击标题栏归位。
- 极简视觉：幽灵小徽标、无状态圆点与表情符号，余量渐变条本身即状态表达；
  自成一套字体栈（Geist Variable + Noto Sans SC，断网落系统栈）。

## [0.1.0] - 2026-09-05

### Added

- 初版：DeepSeek 官方余额、千问 Token Plan 实测 7 天窗口（本实例账本，明确标注非官方余量）、
  可选阿里云 BssOpenApi（AK/SK 签名）三个数据源；只读路由 `/token-plan-quota/*`；
  模型可调用工具 `token_plan_quota`。

> 注：本仓库的公开历史始于 0.2.0（根提交即 `feat: dsh-token-plan-quota v0.2`），
> 0.1.0 没有对应提交，因此**不打 `v0.1.0` tag**——留一个指向不存在的 tag 的链接就是假链接。

[0.6.7]: https://github.com/xinghe-1018/dsh-token-plan-quota/compare/v0.6.6...v0.6.7
[0.6.6]: https://github.com/xinghe-1018/dsh-token-plan-quota/compare/v0.6.5...v0.6.6
[0.6.5]: https://github.com/xinghe-1018/dsh-token-plan-quota/compare/v0.6.4...v0.6.5
[0.6.4]: https://github.com/xinghe-1018/dsh-token-plan-quota/compare/v0.6.3...v0.6.4
[0.6.3]: https://github.com/xinghe-1018/dsh-token-plan-quota/compare/v0.6.2...v0.6.3
[0.6.2]: https://github.com/xinghe-1018/dsh-token-plan-quota/compare/v0.6.1...v0.6.2
[0.6.1]: https://github.com/xinghe-1018/dsh-token-plan-quota/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/xinghe-1018/dsh-token-plan-quota/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/xinghe-1018/dsh-token-plan-quota/compare/v0.4.13...v0.5.0
[0.4.13]: https://github.com/xinghe-1018/dsh-token-plan-quota/compare/v0.4.12...v0.4.13
[0.4.12]: https://github.com/xinghe-1018/dsh-token-plan-quota/compare/v0.4.11...v0.4.12
[0.4.11]: https://github.com/xinghe-1018/dsh-token-plan-quota/compare/v0.4.10...v0.4.11
[0.4.10]: https://github.com/xinghe-1018/dsh-token-plan-quota/compare/v0.4.9...v0.4.10
[0.4.9]: https://github.com/xinghe-1018/dsh-token-plan-quota/compare/v0.4.8...v0.4.9
[0.4.8]: https://github.com/xinghe-1018/dsh-token-plan-quota/compare/v0.4.7...v0.4.8
[0.4.7]: https://github.com/xinghe-1018/dsh-token-plan-quota/compare/v0.4.6...v0.4.7
[0.4.6]: https://github.com/xinghe-1018/dsh-token-plan-quota/compare/v0.4.5...v0.4.6
[0.4.5]: https://github.com/xinghe-1018/dsh-token-plan-quota/compare/v0.4.4...v0.4.5
[0.4.4]: https://github.com/xinghe-1018/dsh-token-plan-quota/compare/v0.4.3...v0.4.4
[0.4.3]: https://github.com/xinghe-1018/dsh-token-plan-quota/compare/v0.4.2...v0.4.3
[0.4.2]: https://github.com/xinghe-1018/dsh-token-plan-quota/compare/v0.4.1...v0.4.2
[0.4.1]: https://github.com/xinghe-1018/dsh-token-plan-quota/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/xinghe-1018/dsh-token-plan-quota/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/xinghe-1018/dsh-token-plan-quota/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/xinghe-1018/dsh-token-plan-quota/releases/tag/v0.2.0
