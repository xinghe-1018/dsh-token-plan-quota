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
- [ ] 10. ④ 三条取数管线抽 hook（行为逐字不变）
- [ ] 11. ④ 5 处嵌套三元改顺序语句
- [ ] 12. README.md / README.en.md / CHANGELOG 记 029
- [ ] 13. 七步门禁全绿并贴输出
- [x] 14. 真浏览器复测徽标数字宽度极差归零（① 已做：五样本一律 28.48px，极差 0）
- [x] 14b. ③ 真浏览器复测四个宽度（1280 / 900 / 640 / 390）：表头与行 x 对齐、刻度 y 与网格线对齐、无横向溢出。
      做法：仓库离线假 React harness 产真实组件树 → 序列化 HTML + bundle 真 CSS → headless Edge CDP
      `Emulation.setDeviceMetricsOverride` 量测/截图（`--window-size` 不等于视口宽，Windows 有最小窗宽，别用它拍窄屏）。
- [ ] 15. 重拍截图：② 改了英文三连图的卡数（补回第三张），③ 还要改用量屏视觉 —— **两批做完一起重拍一次**，
      避免连着两次驱动用户的活 GUI。在重拍之前 `docs/images/` 的英文三连图相对夹具是旧的（已知、已记）。
      **当前受阻**：`scripts/shots/make-shots.mjs` 要从活宿主 fetch 客户端 bundle，而当前 GUI
      `http://127.0.0.1:57871` 的 `GET /` 回 401（`dsh web authentication required`）。没有一次性 token 就驱动不了；
      不去翻用户凭据、不另起服务器。等用户给出可用的带 token URL（或本人重开 GUI）再拍。
