# 029 接口

## ① CSS（无接口变更）

`font-variant-numeric` 的合法写法只有空格分隔。全仓库统一为：

    font-variant-numeric:lining-nums tabular-nums

## ② 宿主 → 客户端 卡片字段（新增三个，均为可选）

    emptyReasonEn : string | undefined   // emptyReason 的英文对译
    sourceNoteEn  : string | undefined   // sourceNote 的英文对译
    hintEn        : string | undefined   // hint 的英文对译

- 三个字段进 `publicCard()` 白名单；缺省时客户端回落中文字段（老宿主兼容）。
- 客户端取值口径与既有 `labelOf(item)` 一致：`uiEnglish === true` 且 `*En` 为非空字符串时取 En。
- hint 的渲染条件从「`uiEnglish !== true`」改为「有对应语言的文案就显示」。

## ③ 渲染契约变更

- 天数输入框外包一层带可见标签的容器；预设按钮组、输入组、视图切换组互为兄弟。
- 按模型用量行改成列对齐容器，数字列右对齐。
- 图表新增 y 轴刻度文本与横向网格线，复用 `.tpq-usage-tick` / `.tpq-usage-axis` 的颜色口径。

## ④ 内部结构（对外零变更）

三条取数管线抽成同文件内 hook，签名与返回形状在实现时钉住；DOM、文案、类名、路由、配置键均不变。

## 计数

- 依赖、路由、配置键、出站主机均不变。
- COPY 键数：②不新增客户端 COPY 键（英文文案由宿主随卡片发来）。
