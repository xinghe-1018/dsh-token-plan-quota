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

## ③ 渲染契约变更

- 天数输入框外包一层带可见标签的容器；预设按钮组、输入组、视图切换组互为兄弟。
- 按模型用量行改成列对齐容器，数字列右对齐。
- 图表新增 y 轴刻度文本与横向网格线，复用 `.tpq-usage-tick` / `.tpq-usage-axis` 的颜色口径。

## ④ 内部结构（对外零变更）

三条取数管线抽成同文件内 hook，签名与返回形状在实现时钉住；DOM、文案、类名、路由、配置键均不变。

## 计数

- 依赖、路由、配置键、出站主机均不变。
- COPY 键数：②不新增客户端 COPY 键（英文文案由宿主随卡片发来）。
