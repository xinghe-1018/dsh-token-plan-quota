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

三条取数管线抽成同文件内 hook，签名与返回形状在实现时钉住；DOM、文案、类名、路由、配置键均不变。

## 计数

- 依赖、路由、配置键、出站主机均不变。
- COPY 键数：②不新增客户端 COPY 键（英文文案由宿主随卡片发来）；③新增四个（`usageDaysField` / `usagePresetLabel` / `usageColModel` / `usageColTotal`），中英各一。
