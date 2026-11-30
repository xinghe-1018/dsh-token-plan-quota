# 029 接口

## ① CSS（无接口变更）

`font-variant-numeric` 的合法写法只有空格分隔。全仓库统一为：

    font-variant-numeric:lining-nums tabular-nums

## ② 宿主 → 客户端 卡片字段（新增三个，均为可选）

    emptyReasonEn : string | undefined   // emptyReason 的英文对译
    sourceNoteEn  : string | undefined   // sourceNote 的英文对译
    hintEn        : string | undefined   // hint 的英文对译

- 三个字段进 `publicCard()` 白名单。宿主侧成对发出：`SOURCE_META` 的 `sourceNoteEn`、
  `ERROR_HINTS_EN` / `CREDITS_UNAVAILABLE_HINTS_EN` 两张表、`hintForEn()`、
  `officialErrorHintEn()`（在 `lib/official-usage.js`）。
- **客户端两个助手，口径刻意不同**（实现时定的，比原计划更严）：

      fieldOf(item, key)  // 卡片浮层：uiEnglish 且 item[key+"En"] 非空 → 取 En，否则回落中文
      hintOf(item)        // 用量整页屏：只取 uiEnglish ? "hintEn" : "hint"，不跨语言回落

  理由：整页屏有一条更强的既有保证——英文界面整屏不出现中文字符（客户端测试的 T006 / T014 钉着）。
  给它加中文回落会把那条保证推翻；卡片浮层没有这条保证，沿用 `labelOf` 的回落更友好。
  宿主现在中英双发，所以"少一行"只在老宿主上发生。
- hint 的渲染条件从「`uiEnglish !== true`」改为「取当前语言那一份，非空就显示」。
- 状态归一器 `officialPayloadState` / `creditsPayloadState` 的三个带 hint 的出口同步透传 `hintEn`，
  否则渲染层永远拿不到（这是实现时补的一环，原计划漏了）。

## ③ 渲染契约变更（已实现，DOM 类名与文案键为准）

**控制条**
- 预设组仍是 `.tpq-usage-days`（类名不变，既有用例按它取节点），补 `role="group"` + `aria-label=copy.usagePresetLabel`。
- 输入框移出该容器，独立成 `<span class="tpq-usage-days-field">`，内含 `<label class="tpq-usage-days-label">` +
  原输入框（类名 `tpq-usage-days-input` **必须保留**，客户端两条用例按这个类名取节点）。
  label 不写 `htmlFor`（全文件 `htmlFor` 计数为 0，沿用 `.tpq-usage-custom-field` 既有约定），input 靠 `aria-label`；
  可见标签是 `aria-label` 的子串，满足 WCAG 2.5.3 Label in Name。
- 新增 COPY 键四个（中英各一）：`usageDaysField`「天数」/「Days」、`usagePresetLabel`「查询区间」/「Query range」、
  `usageColModel`「模型」/「Model」、`usageColTotal`「总计」/「Total」。

**按模型用量**
- 行内 `.tpq-usage-model-splits` 保留（CSS `display:contents`），里面由一句 ` · ` 串改成五个
  `<span class="tpq-usage-model-cell" data-label=列名 aria-label="列名 数值">`，直接参与行的网格。
- 新增 `usageModelHead(copy)`：七列表头，插在 `.map` 之前（`[usageModelHead(copy)].concat(models.map(...))`），
  `aria-hidden="true"`——容器是 `role="group"` 不是 table，没有列语义；每格已自带整句 `aria-label`。
- 表头与行**共用一条**规则：`.tpq-usage-model-head,.tpq-usage-model{display:grid;
  grid-template-columns:minmax(96px,1.6fr) minmax(64px,.8fr) repeat(5,minmax(64px,1fr));gap:0 10px}`。
  各写一份就会错位，guards 有应报用例钉住。表头 `position:sticky;top:0`；相邻边框规则由 `:first-child` 改为
  `.tpq-usage-model-head + .tpq-usage-model{border-top:none}`。
- 命中率格：`usageHitRateText(copy, totals)` 仍用于整句（guards 有一条用例逐字钉着这行），可见值走
  `usagePercentText(usageFiniteToken(totals.cacheRead), usageHitRateBase(totals))`；分母 0 印「—」。

**图表**
- 新增 `const SCALE_FRACTIONS = [1, 0.75, 0.5, 0.25, 0];`（紧跟 `const PAD_X = 6;`）。`peak > 0` 时先画四条
  `<line class="tpq-usage-grid">`（画在柱子之前 = 下层），再画既有基线 `.tpq-usage-axis`。
- 刻度列 `yAxis` 挂在 `.tpq-usage-chart-wrap` 的**右侧留白**（三个 return 分支都带），
  `top: TOP_H + (1 - fraction) * PLOT_H`，与柱子共用 `TOP_H=26 / PLOT_H=120 / AXIS_H=18 / PAD_X=6 / ISO_DEPTH=7`。
  CSS：`.tpq-usage-chart-wrap{padding-right:46px}` + `.tpq-usage-yaxis{position:absolute;right:0;width:46px}`。
  **为什么不放 SVG 内**：`PAD_X` 只有 6px，图内标签会压住头几根柱；**为什么不加左 gutter**：
  既有客户端用例把画布宽与柱 x 钉死（817 = 12 + 7×115、x = 6 + i×115 + 28.5、375px → 313），
  改 `PAD_X` 会推翻这些 deliberate 断言。绝对定位子节点的包含块是 padding box，left 原点不变，
  所以内联浮层的横向偏移 `usageTipInlineOffsetX` 不受影响。
- 刻度类名刻意用 `.tpq-usage-yaxis-tick`，**不叫** `tpq-usage-value`：客户端三条用例钉着
  「只有最高柱带数值标签」= 1 或 0。

**断点**
- 新增 `@media (max-width:900px){.tpq-usage-actions{width:100%;margin-left:0}}` 与 `@media (max-width:640px)`
  （表头 `display:none`、行回 flex、`.tpq-usage-model-cell::before{content:attr(data-label) " "}`）。
- 两条**必须写在既有 520 断点之后**：T014「换算块不写死像素宽」用例的 cssRegion 从 `.tpq-usage-credits{` 截到第一个 520 断点，
  正则 `/width:\s*\d{3,}px/` 会把 `max-width:900px` 当成元素宽度误报。

**测试口径变化**：客户端三条「整条点号串」逐字断言改成逐格断言（每格 `data-label` + 整句 `aria-label` + 表头七列同序），
比原来更严；`scripts/shots/make-shots.mjs` 的 ⑮ 探针同步改读格子与表头。

## ④ 内部结构（对外零变更）

**取数骨架**：`useSequencedFetch(aliveRef, timeoutMs)` 是同文件内的 hook，返回 `{ run, cancel }`。
`run(path, handlers)` 的时序钉死为：占序号 → `cancel()` 作废上一条 → 新建 `AbortController` →
`handlers.start?.()`（写 loading）→ 起 `setTimeout(timeoutMs)` → 发请求。两条落地出口（then / catch）都先
`clearTimeout` 再过「组件仍活着 **且** 序号仍是本次」这道闸，然后分别调 `handlers.payload` / `handlers.failure`。
`start` 这一步存在的理由：官方与 Credits 原本就是在 controller 装好之后、定时器起之前写 loading 的，
没有这个回调就会把先后顺序改掉。三条管线各实例化一次（`usageReq` / `officialReq` / `creditsReq`），
共用整页屏那一个 `aliveRef`；`fetchUsage` / `fetchOfficial` / `fetchCredits` 的函数名、签名与调用点数量不变
（用例与守卫按名字找它们）。传输层取错误码合并成纯函数 `failureCode(failure, fallback)`。

**顺序语句**：嵌套三元清零。规格记的 5 处是逐行启发式的低估，acorn 复核（跳过嵌套函数体）实为 18 处。
改写时保住两处语义：Credits 模型 id 不多读一次 `item.id`；区间副标题在 `snapshot === null` 时不调用
`usageRangeText`（原表达式短路）。

**② 的第四个渲染点**：徽标 `title` 末尾的来源说明改走 `fieldOf(card, "sourceNote")`。判断「有没有这一行」
仍看 `typeof card.sourceNote === "string"`，取值才按界面语言挑——与浮层三处同口径（缺英文回落中文）。

DOM、文案、类名、路由、配置键均不变。

## ⑤ 徽标浮层底栏（DOM 与 CSS 契约变更，文案与 props 不变）

**被推翻的前提**：021 让底栏 `position:sticky` 粘在滚动容器底边，并刷一遍
`background:var(--dsw-alias-bg-overlay,…)` 挡住身后滚过的内容；注释明写「必须不透明」。
宿主自带令牌确实不透明（暗色 `#61666b`），但壁纸玻璃类插件会把同一个令牌改写成
`color-mix(…, transparent)`。半透明色在面板上合成一次、底栏再合成一次 = 二次合成，
底栏必然偏离面板色：亮底更暗、暗底更亮。实测平坦亮底 `rgb(90,100,150)` 上，
面板 `rgb(49,53,73)`、底栏 `rgb(35,36,46)`（R 差 14），与用户截图一致。

**新契约**（结构分离，底栏不再依赖令牌不透明）：

- DOM：`.tpq-body` 的第一个子元素是新增的 `.tpq-scroll`，标题栏 / 吞吐行 / 全部卡片都在它里面；
  `.tpq-panel-foot` 仍是 `.tpq-body` 的**最后一个**子元素，但在 `.tpq-scroll` 之外。
- `.tpq-body`：`overflow:hidden` + `display:flex` + `flex-direction:column`，只限高与布局，自己不滚。
- `.tpq-scroll`：`flex:1 1 auto` + `min-height:0` + `overflow:auto` + `overscroll-behavior:contain`；
  `margin:0 -14px` + `padding:0 14px` 让滚动视口铺满整宽（滚动条仍贴面板右缘）、内容仍内缩 14px。
- `.tpq-panel-foot`：`flex:none`，**不写 background、不写 position**。它透出的就是面板那一层，
  所以上下永远同色，玻璃观感也保住。负外边距与子选择器间距、焦点环全部沿用 021。
- 悬浮态补 `.tpq-panel[data-float="1"] .tpq-body{box-sizing:border-box}`：body 默认 content-box，
  `height:100%` 之外再加 24px 内边距会比面板高出 24px，底栏被 `.tpq-panel` 的 `overflow:hidden` 切掉下半截。

**可证伪判据**：底栏规则里出现任何 `background` 或 `position`；`.tpq-body` 回到 `overflow:auto`；
`.tpq-scroll` 不在 DOM 里或底栏被卷进去；悬浮态 border-box 规则消失。guards 第 31 节逐条钉住，
三处变异（底栏背景回潮 / 滚动容器改名 / border-box 撤销）实测都能报。

**几何影响（如实记）**：面板外框与标题、卡片位置不变；底栏在锚定态下移 12px（贴齐面板内底边，
正是 021 负外边距的本意，旧 sticky 约束把它顶高了 12px），悬浮态不再被裁掉 12px。

## 计数

- 依赖、路由、配置键、出站主机均不变。
- COPY 键数：②不新增客户端 COPY 键（英文文案由宿主随卡片发来）；③新增四个（`usageDaysField` / `usagePresetLabel` / `usageColModel` / `usageColTotal`），中英各一；④不新增（纯内部结构 + 一处取值口径）；⑤不新增（纯 DOM/CSS 结构）。
