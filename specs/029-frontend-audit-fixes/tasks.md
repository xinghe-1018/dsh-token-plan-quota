# 029 待办

- [x] 1. ① `lib/client.js` 19 处 `lining-nums,tabular-nums` → 空格分隔
- [x] 2. ① guards 第 29 节：逗号写法零残留 + 应报用例
- [x] 3. ② 宿主 `emptyReasonEn` / `sourceNoteEn` / `hintEn` + `publicCard()` 白名单
- [x] 4. ② 客户端三处按 `uiEnglish` 取字段；英文不再丢弃 hint
- [x] 5. ② `scripts/shots/fixture.mjs` 同步字段（英文三连图补回第三张）
- [x] 5b. ② 宿主/客户端/guards 三侧新增用例；README 双语字段契约 + CHANGELOG
- [x] 6. ③ 天数输入框可见标签 + 预设/输入/视图三组分离
- [x] 7. ③ 按模型用量列对齐
- [x] 8. ③ 图表 y 轴刻度与网格线
- [x] 9. ③ 补 521–900px 断点
- [x] 10. ④ 三条取数管线抽成共用骨架 `useSequencedFetch(aliveRef, timeoutMs)`（行为逐字不变，三个入口名与签名保留）
- [x] 11. ④ 嵌套三元改顺序语句：规格记 5 处，acorn 复核（跳过嵌套函数体）实为 **18 处**，已全部清零
- [x] 11b. ④ 顺带补 029② 漏掉的第四个渲染点：徽标 tooltip 的来源说明按界面语言取（+5 条客户端用例）。
- [x] 11c. ④ 修两条跨月假红（HEAD 上同样红）：客户端「重试的仍是失败的那个月」改比对失败请求里的月份；
      宿主「夹紧后按 30 天分片」改成日期相对区间（恒 124 天）。**不钉系统时钟**——往回拨 `Date.now` 会让宿主
      节流算出十几天的等待，测试直接挂起。
- [x] 11d. ④ guards 第 30 节（26 条）+ 三处变异实测能报。
- [x] 12. README.md / README.en.md / CHANGELOG 记 029（④ 另记 INTERFACE 与 spec 的处数更正）
- [x] 13. 七步门禁全绿（最后一次编辑之后实跑）：host 1089 / client 1437 / guards 719，均 0 failed；
      check-manifest OK（0.6.1，出站主机 8）；check-docs OK（配置键 26、数据源 8、出站主机 8，中英 README 与代码一致）；
      check-refs OK（138 个活文档，无行号引用）；check-submission OK（category=usage）。
- [x] 14. 真浏览器复测徽标数字宽度极差归零（① 已做：五样本一律 28.48px，极差 0）
- [x] 14b. ③ 真浏览器复测四个宽度（1280 / 900 / 640 / 390）：表头与行 x 对齐、刻度 y 与网格线对齐、无横向溢出。
      做法：仓库离线假 React harness 产真实组件树 → 序列化 HTML + bundle 真 CSS → headless Edge CDP
      `Emulation.setDeviceMetricsOverride` 量测/截图（`--window-size` 不等于视口宽，Windows 有最小窗宽，别用它拍窄屏）。
- [x] 15. 重拍截图：中英各 15 张 PNG + ① GIF 全部重拍（独立 profile `tpq-shots` + 带 token URL，不驱动用户活 GUI）。
      英文套补回 `state-no-history.png`（② 起夹具中英双发，`zhOnly` 闸删除）。
      顺带修好造图脚本自 024/022/023 起就必然失败的历史断言：官方块细分行、Credits 禁令未剔除脚注与换算卡、
      ⑮ 脚注 needles、⑰⑱ 已删节点、⑱ 块根改 `[data-usage-single-model]`；以及两处环境断点：
      宿主 0.2.2-rc.5 已无 fixture 模式（模型目录改由 profile 的 `llm-pi-ai.providers` 声明，`apiKeyEnv` 解析不到就不进选择器）、
      Edge `--lang` 只管首屏、重载后回落系统语言（`cdp.mjs` 补 `--accept-lang`）。`scripts/shots/README.md` 同步改写。
      验收：`npm run check` 全绿（host 1089 / client 1440 / guards 727 + manifest / docs / refs / submission）。

- [x] 16. ⑤（实机追加 m02172）徽标浮层底栏色差：取证 → 玻璃皮肤插件把 `--dsw-alias-bg-overlay` 改写成
      `color-mix(…, transparent)`，底栏再刷一遍同一令牌 = 二次合成。改成结构分离：内容进 `.tpq-scroll`，
      底栏在滚动区之外且不画背景；悬浮态 body 补 `border-box`（底栏不再被面板裁掉 12px）。
- [x] 16b. ⑤ 回归测试：客户端 +3 条（滚动容器结构 / 底栏在其外 / body 只限高不滚），
      两条旧断言（sticky 粘底、底栏背景走主题变量）钉的正是被推翻的前提，改钉新不变量；
      guards 第 31 节 +8 条，三处变异实测都能报。
- [x] 16c. ⑤ 真浏览器复现与复验：离线 harness 产真实浮层树 + 宿主真令牌 + 玻璃令牌覆写，
      headless Edge CDP 量测。平坦亮底 rgb(90,100,150) 上修前面板 rgb(49,53,73) / 底栏 rgb(35,36,46)（R 差 14），
      修后两者逐像素相同（差 0）；真宿主不透明令牌下面板外框与标题、卡片位置不变。
