# docs/RELEASE.md — 发布记录（版本 + 测试结果 + SHA；发布后逐版填写）

> 模板纪律（规划文档「一、3」）：每版带 SHA 可追溯；**先 commit 版本 bump → 再 tag**；push 只推本版本、禁用 `--tags`。
> 状态性内容以本文件为唯一发布权威源；填写时机 = 发布动作（用户终端执行）完成后回填；未发布版本不得提前填写测试结果（未实测 = 未完成）。

## 记录模板（复制到下方新版本区）

```markdown
## v<版本号> · <日期>

- **来源**：commit `<SHA12>` / tag `v<版本号>`
- **测试结果**：
  - 契约：`npm test` → <N/N pass>（B 组/C 组/M 组状态；用户机或 CI 实测）
  - PWA：`node tests/pwa-audit.mjs` → <N/N>
  - OCR：`npm run verify:ocr` → <令牌命中结果 / 置信度>
- **产物 SHA256**（回读实测，与磁盘一致）：
  | 文件 | 大小 | SHA256（完整） |
  |---|---|---|
  | index.html | | |
  | manifest.json | | |
  | sw.js | | |
- **发布动作**：`git push origin main` / `git push origin vX.Y.Z` / GitHub Pages deploy 状态
- **观察期**：开始 <日期> → 复盘 <日期>（≥3 天）；反馈汇总：<链接/摘要>
- **备注**：<决策/坑/回退说明>
```

---

## v0.1.0 · 2026-09-04

- **来源**：commit `1636027`（发布基线：全功能线 A/B/C/D/E 完成；2026-09-08 历史清洗后 hash；原 69629e8）/ tag `v0.1.0`；发布后线上反馈修复链并入同一版本演进（见备注）
- **测试结果**：
  - 契约：`npm test` → **31/31 pass**（用户机 Windows/Node 24 + 系统 Edge 回退实测；C/M 组真实浏览器断言全绿）
  - PWA：`node tests/pwa-audit.mjs` → 48/48（2026-09-04 复跑绿）
  - OCR：`npm run verify:ocr` → HELLO/DOC2MD/2026 全命中，置信度 93%（离线实证 + 浏览器 425ms 双证）
  - 真实数据验收：用户真实文档《6月2日实验.docx》（论文/表格/公式/图片）→ 转换完整（标题/GFM 表格/加粗/公式/图 base64 自包含）
- **产物 SHA256**（回读实测，当前 HEAD `ed0f057` 形态，与磁盘一致）：
  | 文件 | 大小 | SHA256（完整） |
  |---|---|---|
  | index.html | 32,182 B | D4585508455339A652FFB6207841C2B15EBE381243ABF60B90C1FB0A6650E2FC |
  | manifest.json | 730 B | D5B46A975B60640318252A39D4C83D2766A62E9A3E907E182945C7C89B858E98 |
  | sw.js | 2,967 B | 94EDCA3CD0C602501F0D82C5F16EC414A2544D8A19E29F3DBBB4A270FFCAC14A |
- **发布动作**：`git push origin main` / `git push origin v0.1.0`（用户终端；先 commit 后 tag、禁 `--tags`）；GitHub Pages deploy run1-5 全部成功；`sakuraqqq.github.io/doc2md` 在线
- **观察期**：开始 2026-09-04 → 复盘 ≥2026-09-07；反馈汇总：①拖放被浏览器接管下载（77fdc25 document 级拦截）②SW cache-first 卡线上更新（3a8f193 v2 网络优先）③16.4MB 首载分钟级（fd0c721/b0ab602 语言包懒加载→10.2MB）④仍慢（ed0f057 全面拆分→首屏 32KB/270KB gzip）；全部修复并真机复测通过。**复盘（2026-09-07）**：观察期满 3 天，4 项反馈全修复、无新反馈 → 观察期关闭
- **备注**：
  - 红线 2 更新：单文件 → **单目录离线**（index + vendor/ + langs/；file:// 双击可用；SW v3 离线全功能）——DD-15
  - GIF demo.gif **已拍板不做**（2026-09-04：拖放/上传为浏览器直觉操作；README 已改说明）；Topics/awesome 投稿/博客按 `docs/OUTREACH.md` §4 执行
  - 图片以 base64 data-URI 内嵌（mammoth 默认，自包含策略；GitHub 渲染 data URI 不显示——README 已注明）
  - file:// 双击下 OCR/PDF worker 受限（HTTP/SW 环境正常）——README 已注明

## v0.1.1 · 2026-09-07

- **来源**：commit `3265b0c` / tag `v0.1.1`
- **测试结果**（用户机 Windows/Node 24.18.1 实测）：
  - 契约：`npm test` → **106/106 pass**（22.4s）
  - PWA：`node tests/pwa-audit.mjs` → 48/48
  - OCR：`npm run verify:ocr` → HELLO/DOC2MD/2026 全命中，置信度 93%（离线实证）
  - 构建：`npm run build` → index.html 94,386 chars（bundle 56,990 chars）；CI build-consistency 由 push 触发复核
- **产物 SHA256**（回读实测，与磁盘一致；发布基线 commit `3265b0c`）：
  | 文件 | 大小 | SHA256（完整） |
  |---|---|---|
  | index.html | 95,148 B | 9B4721FE0660CB609B7DC5CB398BC1F67E93A5218F325CE23144F6DCD46C0C73 |
  | manifest.json | 730 B | D5B46A975B60640318252A39D4C83D2766A62E9A3E907E182945C7C89B858E98 |
  | sw.js | 4,068 B | 66F1B1AE70D3CB9340ED83236B4A9F4F2C5DC07AE3F2ED5109B8E3C47BBC3DDF |
- **发布动作**：`git push origin main`（原范围 3a1e918..8c17b1d；2026-09-08 历史清洗后 hash 失效）/ `git push origin v0.1.1`（先 commit 后 tag、禁 --tags、dry-run 双验通过）；GitHub Release：<https://github.com/sakuraqqq/doc2md/releases/tag/v0.1.1>（notes = docs/release-notes-v0.1.1.md）；Pages deploy 由 push main 自动触发
- **历史清洗记录（2026-09-08）**：隐私脱敏——commit 作者邮箱（5 个提交的注册 QQ 邮箱）→ GitHub noreply；工作区本地路径（AGENTS/DEV-NOTES/HANDOFF）→ `<工作区>`；全库 commit hash 重写（原 69629e8/8c17b1d 等引用失效，产物 SHA256 记录不受影响）；tag v0.1.0/v0.1.1 已重打指向新链。
- **观察期**：开始 2026-09-07 → 复盘 ≥2026-09-10（≥3 天）；反馈汇总：<待填>
- **备注**：
  - v0.1.1 = v0.1.0 后全部质量线：P0 三件（Codex：行内空格注入/结构化丢失/sniff 兜底）+ P1 二批（corePath 同源化/SW 分段缓存/PDF 逐页 OCR/GBK/GB18030 回退/xlsx truncated/docx 图片抽取与 OMML→LaTeX）+ ZCode A/B 批（elapsedMs/m:d/审计/oMathPara 多公式/zip 越界/sw catch/cmaps 运行时缓存）+ 超项（CID 质量门槛 t27/CJK 空格抑制 t30/xlsx 流式 t33/inlineStr t36/DD-17 构建陷阱）——逐项证据见 commit 历史与 docs/design-decisions.md；
  - R3 拍板回退（2026-09-07）：`test` 脚本保持 `node --test`（`node --test tests/` 在 Node 24.18.1 实测 `Cannot find module ...\tests`；CONTRACT.md §5 差异保留为 T-4 已知不一致，勿再改 package.json 侧）；
  - v0.1.2 移入项：预览 1MB 截断（B批 1.5）/ PDF 图纸页保图（真实 27 页指导书 25-27 页实测触发）/ P2 三批（vendor 版本化文件名/测试快照补全/UI 键盘可达等）。
  - 历史备注（2026-09-05）：**v0.1.1-P0 已修复上线**——Codex 审查 P0 三件由 doc2md-v011 团队闭环：契约 D/E 14 断言先红（348c676）→ 修复（c24f8ab）→ 独立验收（a61f9c3）→ 用户机 47/47 全绿；P1 二批在本版收尾。
- **v0.1.1 历史 backlog 备注**（2026-09-05 发布前起草，保留备查；内容全部在本版闭环，P2/PDF 增强移入 v0.1.2）：v0.1.1 backlog（用户拍板 + 手机找茬清单 `docs/doc2md-手机端找茬验证清单.md` + **Codex 代码审查 `docs/doc2md-代码审查报告-2026-09-05.md`（队长已逐条核实属实）**）：
  - **P0 首批（内容正确性）**：①htmlToMarkdown 行内空格注入（`out.join(' ')` 全局加空格 → "重 点"/"world ."）；②列表/表格/引用/锚点 textContent 丢结构化（嵌套列表展平、单元格内格式丢失、锚包图片空链）；③sniff PDF 兜底缺失（架构 §3 声称搜 %PDF≤1024 未实现）+ 未知二进制回 text（exe 转成乱码"成功"）——修完同步补精确快照测试；
  - **P1 二批**：④corePath 伪域名同源化（红线相关）；⑤SW 预缓存 ≈18MB 分段缓存；⑥PDF 逐页 OCR+进度；⑦GBK/GB18030 文本回退；⑧xlsx meta.truncated 字段落地（含 totalRows 只计已读 sheet 的语义修正）；⑨docx 图片抽取（用户排期项：base64 占 98%/alt 修正/LaTeX 公式——并入此批）；
  - **P2 三批**：UI 键盘可达/忙碌锁定/清空按钮、徽标文案「单文件→单目录」、架构 §8.2 cache-first 文档同步、vendor 版本化文件名、测试快照补全。
  - **ZCode 第三轮审查（2026-09-05，`docs/doc2md-第三轮审查报告-2026-09-05.md`）**：A 批已修（1.1 elapsedMs/1.2 m:d/1.4 审计/2.1/2.2/3.1/3.6）；**B 批待下版**：1.3 oMathPara 多公式、1.5 预览 1MB 截断、2.3 zip 越界、2.4 sw catch、2.6 pdf cmaps（中文 PDF +1MB 取舍，单独拍板）；3.2-3.8 观察项（deploy 白名单/copyText/拖放闪烁/TXT 归一化/docx 主线程/表驱动重构）。
  - **PDF 增强组（v2 候选，2026-09-05 真实反馈追加）**：①图纸页保图——无文本层页 OCR 置信度低/碎片化时输出整页图片引用 `![第N页](assets/pdf-xxx-pN.png)` 走 assets 下载链路（替代当前 OCR 误识碎片——真实 27 页机械指导书 25-27 页实测触发）；②pdf cmaps（非嵌入 CJK 字体，同上）；③多栏/表格布局（README 已注限制）。

## v0.1.2 · 2026-09-09

- **来源**：commit `f5aed38`（版本 bump 提交，tag 指向它）/ tag `v0.1.2`
- **测试结果**（本会话实跑；Windows / Node 24.18.1 + 系统 Edge 回退）：
  - 契约：`npm test` → **145/145 pass / 0 fail（41.2s）**（新增契约组 Q 5 例：预览截断 1MB + 单文件内嵌上限 20MB 自动切 zip；既有 140 断言零回归）
  - PWA：`node tests/pwa-audit.mjs` → **48/48**
  - OCR：`npm run verify:ocr` → HELLO/DOC2MD/2026 全命中，置信度 **93%**（离线实证；worker 就绪 396ms）
  - 构建：`npm run build` → index.html 103,294 chars（bundle 65,903 chars）；CI `tests #25`（run 34256192704）**Success**（含 build-consistency 复核）
- **产物 SHA256**（tag 基线 `f5aed38` 回读实测，与当时磁盘一致）：
  | 文件 | 大小 | SHA256（完整） |
  |---|---|---|
  | index.html | 104,064 B | BB8BA7AD726CE40AD31E2D74E9591DE6FEDE377279F026E242FC251A509C0C56 |
  | manifest.json | 730 B | D5B46A975B60640318252A39D4C83D2766A62E9A3E907E182945C7C89B858E98 |
  | sw.js | 4,253 B | FAF9771E1009CD83721116E6AD0D61BB15D644FE061B271D3183B04C312C3F85 |
- **发布动作**（用户终端执行）：`git push origin main`（至 `f5aed38`）/ `git push origin v0.1.2`（先 commit 后 tag、禁 `--tags`）；GitHub Release：<https://github.com/sakuraqqq/doc2md/releases/tag/v0.1.2>（notes 内联，未落 docs/release-notes-v0.1.2.md）；Pages deploy `#35`（f5aed38）自动触发——线上 index.html 实测 SHA256 = `BB8BA7AD…`，与本地产物逐字节一致
- **观察期**：开始 2026-09-09 → 复盘 ≥2026-09-12（≥3 天）；反馈汇总：<待填>
- **备注**：
  - v0.1.2 = v0.1.1 之后四批：docx 图片方案 A（`ce57be3`）· .doc 友好提示（`d584ff4`）· 第六轮 P1 批（`8a4722e` / `d19d565`）· §8.1 批（`7534990`→`2f38ad3`：内嵌单遍 + 20MB 上限自动切 zip / 预览 1MB 截断 / 死文件清理 / 文档漂移与数字回填）
  - **tag 之后 main 继续前进（不重打 tag，用户 2026-09-09 拍板）**：第七轮批 `5b9bb72`→`8a21e4f`（xlsx rels Target `../` 归一化 + html2md 死字段清理 + 审查报告入库）与 v0.1.3 首提交准备 `03e3a03`（footer `v0.1.1`→`v0.1.2` + package-lock 版本同步）→ 当前 main 产物 **104,092 B / `A243230E251332395909CDE2AE8E4D708691E8ACCEC546D490108F7F740436D`**（footer 与线上已对齐；tag 内产物仍为 `BB8BA7AD…`、footer 仍 `v0.1.1`）
  - 契约数：106（v0.1.1）→ 140（第六轮 P1 批）→ **145**（本版，组 Q）；lint 31w / metrics 超限 23 持平（本版零新增）

## v0.1.3 · 2026-09-12

- **来源**：tag `v0.1.3` = **`d6929e6`**（2026-09-14 双端实测勘误：原记「commit `5683b05`（tag 指向）」有误——`5683b05` 实为 tag 前一个提交「部署 smoke」）/ 提交链 = 版本 bump `8d1ea57` → 产物 `8664a98` → metrics `ac27551` → 组 T `5317c60` → 部署 smoke `5683b05` → 发布准备 `d6929e6`（**tag 指向此处**，不重打 tag）
- **测试结果**（本会话升权实跑；Windows / Node 24.18.1 + 系统 Edge 回退）：
  - 契约：`npm test` → **180/180 pass / 0 fail（39.9s）**（新增契约组 **T** 产物一致性 1 例；收口批 S4-5..S4-7 / S5-4 / S5-5 五例先红转绿；既有 174 断言零回归）
  - PWA：`node tests/pwa-audit.mjs` → **48/48**
  - OCR：`npm run verify:ocr` → HELLO/DOC2MD/2026 全命中，置信度 **93%**（worker 就绪 370ms）
  - 构建：`npm run build` → index.html **112,194 B**（bundle 74,174 B）；CI `tests`（build-consistency → lint → metrics → 契约 → pwa → OCR）与 `deploy-pages`（**新增白名单 smoke 步骤**）由 push 触发
  - 度量：`npm run metrics` → 17 文件 / 330 函数 / **超限 0** / 重复率 **0.5%**
- **产物 SHA256**（本机回读实测，与磁盘一致；tag 基线 `d6929e6`）：
  | 文件 | 大小 | SHA256（完整） |
  |---|---|---|
  | index.html | 112,194 B | 96452DA055F3083820CFA98B1267EB5C7C5235C566D26914D125B5C1F4714C54 |
  | manifest.json | 730 B | D5B46A975B60640318252A39D4C83D2766A62E9A3E907E182945C7C89B858E98 |
  | sw.js | 4,253 B | FAF9771E1009CD83721116E6AD0D61BB15D644FE061B271D3183B04C312C3F85 |
- **发布动作**（用户终端执行）：`git push origin main`（至 `d6929e6`）/ `git push origin v0.1.3`（先 commit 后 tag、禁 `--tags`）；GitHub Release 与 Pages 部署由用户执行
- **观察期**：开始 2026-09-12 → 复盘 ≥2026-09-15（≥3 天）；反馈汇总：<待填>
- **备注**：
  - 本版 = v0.1.2 之后全部批次：减脂批（metrics 超限 23 → 0）· 公开仓库合规清扫 · 规范符合性 **S2**（删除线）/ **S3**（表格列位置）/ **S4**（编码全篇判定，口径 A′ 结构判据门）/ **S5**（`w:dstrike` 归一 + 收口批单正则交替加固）· metrics 假绿修复与口径定案（只度量 src+tools）· 文档漂移对齐 · `.gitignore` 收口
  - 两条新防线：**契约组 T**（现场重建比对字节，防本地「只改 src 忘 build」假绿）· **部署白名单 smoke**（`tools/deploy-smoke.mjs`：按「引用即必需」核对 `_site`）
  - 已知边界（登记未修，全 low，见 `docs/spec-conformance-tests.md` §3）：S4 小 nonAscii 基数门放行 · S5 注释/CDATA 内未闭合 dstrike 跨边界配对 · S5 非法嵌套内层漏改 · S5 畸形输入配对分支 O(n²)
  - `src/sniff.js:101` 注释与代码对齐（次级保险实为「放宽为严格更少」，非「保留 t11 语义」）

## v0.1.4 · 2026-09-14（发布准备批）

- **来源**：提交链 = 提交 A `dd960b1`（A1–A4）→ 提交 B `fc6cfa8`（B1–C1 + T3 两项）→ 提交 C `4344293`（F1 文档级等宽判据 + U8 回归守护）→ 提交 D `d82611a`（HANDOFF 回灌）→ 提交 E `1e2377d`（版本 bump + 产物重建）→ 提交 F `cfb20b7`（v0.1.4 发布记录）—— **tag `v0.1.4` = `cfb20b76374fba384aa37e7c3edc0f9f92a31187`**（2026-09-14 本机 `git show-ref --tags` 实测回读，指向提交 F；lightweight tag，与历史 4 个 tag 同型）
- **测试结果**（2026-09-14 本会话升权实跑；Windows / Node 24.18.1 + 系统 Edge 回退）：
  - 契约：`node --test tests/contract_v1.test.mjs` → **232 tests / 230 pass / 0 fail / 2 skip（53.3s）**；skip = `real-cid-paper`（第三方样例不入库）；本版新增契约组 **U**（U-0 字节锁 + U1–U8）与 **组 V**（V0–V6，13 项）
  - PWA：`node tests/pwa-audit.mjs` → **48/48**
  - OCR：`npm run verify:ocr` → HELLO/DOC2MD/2026 全命中，置信度 **93%**（worker 就绪 161ms）
  - 构建：`npm run build` → index.html **118,244 B**（bundle 79,769 B）；契约组 **T**（产物一致性）绿
  - 度量：`npm run metrics` → 17 文件 / 349 函数 / **超限 0** / 重复率 **0.5%**
- **产物 SHA256**（本机回读实测，与磁盘一致）：
  | 文件 | 大小 | SHA256（完整） |
  |---|---|---|
  | index.html | 118,244 B | 62B8ADA17028747829C92E5F5BA366331297CBF7CC6385D8C10F75CD79D2786D |
  | manifest.json | 730 B | D5B46A975B60640318252A39D4C83D2766A62E9A3E907E182945C7C89B858E98 |
  | sw.js | 4,253 B | FAF9771E1009CD83721116E6AD0D61BB15D644FE061B271D3183B04C312C3F85 |
- **发布动作**（**2026-09-14 已由用户在终端执行完成**）：`git push origin main`（至 `cfb20b7`）→ `git tag v0.1.4` → `git push origin v0.1.4` → GitHub Release 已发布；Pages 部署由 push 自动触发。**实测回读**：`origin/main` = `cfb20b7`、本地 HEAD = `cfb20b7`、待推送 0、工作树 clean
- **观察期**：开始 **2026-09-14**（发布日）→ 复盘 **≥2026-09-17**（满 3×24h）；反馈汇总：<待填>
- **备注**：
  - 本版 = 真机 7 篇 Chromium 打印 PDF 暴露的四类**静默错**修复 + 嗅探/编码/docx 四项加固 + 文档级等宽判据（F1）：
    - **提交 A**：A1 翻转 Tm 行序（按 Tm 的 d 符号统一屏幕方向）· A2 补 `TL`(36)（leading 存规范值 + `nextLine` 随 d 定向）· A3 等宽代码围栏 · A4 同位置叠印去重；**支撑性修复**：`Td/TD/T*` 平移的是**行矩阵**而非当前笔位（A4 判据成立的前提）
    - **提交 B**：B1 `BM*`/`GIF8*` 前缀误判（补结构校验）· B2 `%PDF` 文本误判（版本形态 + `obj`/`%%EOF` 证据）· B3 大写 `META` 漏检（大小写不敏感）· C1 docx alt 取 `descr`；另含 **T3 两项**（脏数字实体三处登记闭环 + C1 映射表 27 项参数化断言）
    - **提交 C**：F1 —— 等宽判据从**按页**提升到**全篇**（宽度判据与 `MONO_MIN_LETTERS` 零改动）+ **U8** 回归守护（先红后绿已验证：暂存修复后 ✖ 且复现裸露原文 → 恢复后 ✔）
  - **真机效果**（7 篇 Chromium 打印 PDF）：栏外 `#` **严 226 → 0 / 前 2 页宽松 192 → 0**；代码围栏块 **0 → 124**；叠印行 **66 → 0**；产品级与离线口径逐项一致
  - **三层验证**：离线（pdf-dev）· 独立复验（qa-dev：blob pin 双版本对照、20 文档扩测**无一篇劣化**、兼容路径逐字节 20/20、U8 先红后绿独立复现、manifest 36/36 字节锁）· 产品级（captain：file:// 16/16、真实 7 篇逐篇）
  - 已知边界（登记未修，v0.2 候选；详见 `docs/HANDOFF-主开发线.md` §1 与 `tests/CONTRACT.md` §7）：极端「逐字符一字体子集」PDF 标题行误判（说明书类样张 10 页 12 个单行块）· 3 条超冻结样例集的对抗假阳性（`%PDF`+`obj` 裸子串、`GIF89a` 末字节 `;`）· 第一遍不 `cleanup` 的内存峰值权衡 · V6-2/V6-3 两条 WHATWG 偏差（low，现状锁）

## v0.1.7 · 2026-09-15（发布准备批；**本版合并 v0.1.5 + v0.1.6 + v0.1.7 三批**）

- **版本号说明**：`package.json` 由 **0.1.4 → 0.1.7**（跳过 0.1.5/0.1.6 —— 那两批**从未单独发版**，其改动全部包含在本版内；`src/template.html` 页脚同步为 `v0.1.7`）。**注意：页脚串等长（`v0.1.4`→`v0.1.7` 同为 6 字符）→ 产物字节数不变（120,988 B）而哈希必变**，正是本文档 §v0.1.4 备注里那条「尺寸相同不能当不变量」的实例。
- **来源**：v0.1.4（`cfb20b7`）之后的提交链 = `936518b`（手机同步工具退场）→ `6a9f815`（跨平台一致性验证回填）→ **v0.1.5 批**（`3db5788` 图片直传 OCR 补 CJK 空格折叠 + 组 R **R3** · `384308f` metrics 报告 POSIX 化 · `b47e1f2` `.gitattributes` · `1847b40` CONTRACT 回填 · `10930d9` README）→ **v0.1.6 批**（`03bad6c` OCR 输入质量三修 + 组 **W** · `347eaa5` 文档）→ **v0.1.7 批**（`a010bc8` 方向重试 + 组 **X** · `d9f107c` 文档）→ 验收回填（`473914e` 用户级验收 · `b6d3b69` 独立验收通过）→ 本提交（版本 bump + 产物重建 + 本记录）
- **测试结果**（2026-09-15 本会话升权实跑；Windows / Node 24 + 系统 Edge 回退）：
  - 契约：`node --test tests/contract_v1.test.mjs` → **246 tests / 244 pass / 0 fail / 2 skip（47.8s）**；skip = `real-cid-paper`（第三方样例不入库）；本版新增契约组 **W**（OCR 输入质量，6 条）与 **X**（方向重试，5 条）
  - PWA：`node tests/pwa-audit.mjs` → **48/48**
  - OCR：`npm run verify:ocr` → HELLO/DOC2MD/2026 全命中，置信度 **93%**
  - 构建：`npm run build` → index.html **120,988 B**（bundle 82,513 B）；契约组 **T**（产物一致性）绿
  - 度量：`npm run metrics` → 17 文件 / **361 函数** / **超限 0** / 重复率 **0.5%**
  - **独立验收（Linux 侧，真 chromium + 真 tesseract）六项全绿**：契约 246/244/0/2（与本侧逐字一致）· 真机样张 4/4（CJK 438/268/65/276）· 方向重试三态各 **101.0%** · 成本 **1.30×**（无 2× 翻倍）· **负对照：切回 v0.1.6 后同一夹具 CJK 0/84 = 0.0%（全篇乱码）→ v0.1.7 = 101.0%（因果锁定）** · 预缩放矩阵 + PSM 3 显式；交付物 29/29 文件字节 + SHA256 由本侧实测核验吻合
  - **用户级验收**：用户在自己设备复测 **4 张真机照片 → 全部可读**（旋转页 CJK **9 → 252**、拉丁占比 0.932 → 0.056）
- **产物 SHA256**（本机回读实测，与磁盘一致）：
  | 文件 | 大小 | SHA256（完整） |
  |---|---|---|
  | index.html | 120,988 B | 2EE82D47BDAF7CE0CE7034CB49D1C69422EEC1F046EC109AD5AF5640A33E1CBB |
  | manifest.json | 730 B | D5B46A975B60640318252A39D4C83D2766A62E9A3E907E182945C7C89B858E98 |
  | sw.js | 4,253 B | FAF9771E1009CD83721116E6AD0D61BB15D644FE061B271D3183B04C312C3F85 |
  - 交付物清单（同源分文件）：`vendor/` 185 文件 / 16,051,845 B · `langs/` 2 文件 / 7,670,131 B · `icons/` 4 文件 / 10,014 B；`sw.js` 的 `CACHE_NAME` 保持 **`doc2md-sw-v4`**（本版未改 `vendor/`、`langs/` 任何文件 → 按发布清单**不需 bump**，组 H3 亦断言 v4）
- **发布动作**（**2026-09-15 已由用户执行完成**）：
  ```bash
  git push origin main            # ① 推本提交（发布准备）到 main
  git tag v0.1.7                  # ② 先 commit 后 tag（顺序反了 tag 指错提交）
  git push origin v0.1.7          # ③ 单独推 tag（**禁用 --tags**）
  gh release create v0.1.7 --title "v0.1.7" --notes-file docs/RELEASE.md   # ④ 或按 GitHub 网页填写
  # dry-run（正式执行前）
  git push --dry-run origin main
  git push --dry-run origin v0.1.7
  ```
  **实际执行与回读（2026-09-15 实测）**：
  - `git push origin main` → `d9f107c..9d2cd9d`（38 objects / 14.84 KiB）；随后 `ecd3f55`（Release 专用说明）亦已推 → `origin/main` = `ecd3f55`，**待推送 0**，工作区 clean
  - `git tag v0.1.7` → `git push origin v0.1.7` → `* [new tag] v0.1.7 -> v0.1.7`
  - **GitHub Release 由用户在网页发布**：<https://github.com/sakuraqqq/doc2md/releases/tag/v0.1.7> · 标题 `v0.1.7` · 说明 = `docs/release-notes-v0.1.7.md` 全文 · **附件 0 个** · **标记为 Latest**
  - **tag SHA 双端逐字核对**：本地 `git rev-parse v0.1.7` = **`9d2cd9d0cec9b1a0a6e57365116b4d367d66e142`**（`git cat-file -t` = `commit`，**lightweight**，与历史 6 个 tag 同型）↔ Release 页显示的 commit 链接 = **同一 SHA** ✅
  - **Pages 复验（带 cache-bust query 绕开 SW 缓存后实测）**：`index.html` = **120,988 B / `2EE82D47BDAF7CE0CE7034CB49D1C69422EEC1F046EC109AD5AF5640A33E1CBB`**，与发布产物**逐字节一致**；页脚显示 `doc2md v0.1.7`；`rotateImage90`（方向重试）在位
  - ⚠️ **两条踩坑记录（供后人）**：① `gh release create` 在未设默认仓库时直接失败（`X No default remote repository has been set`）→ 修法 = 加 `--repo sakuraqqq/doc2md`，或先 `gh repo set-default`；② **不要**用 `--notes-file docs/RELEASE.md`（会把**整部发布史**贴进 Release 页）→ 用专用说明文件（`docs/release-notes-v0.1.7.md`，本次即如此）
- **观察期**：开始 **2026-09-15**（发布日）→ 复盘 **≥2026-09-18**（满 3×24h）；反馈汇总：<待填>
  > 附注：v0.1.4 的观察期（09-14 起 → ≥09-17）**未走完就被本版取代** —— 两批之间线上实际运行的是未发版的中间构建（`3D044AA0…` / `E5037CE1…`）。如实登记，不视为违规（用户拍板按修复优先级连续发布）。
- **隐私 & 版权审查（发布前强制门禁，2026-09-15 本机实测）**：**通过**
  - 源码面（跟踪文件全量）：`git grep` 命中 **5 处，逐条判读全为误报** —— 3 处是 SHA256 十六进制串的子串（`docs/RELEASE.md` / `tests/CONTRACT.md` ×2 / `tests/data/manifest.json`），2 处是 `vendor/pdfjs.*.min.js` 的压缩数字常量；**无绝对路径、无个人邮箱、无手机号**
  - 私人材料：`git ls-files -- .私档 .tmp docs/copyright .script-archive` → **全空**（未跟踪）；本次真机验收材料（4 组照片/产出）**只落 `.私档/项目/真机OCR复现/`**
  - 提交身份：`git log --format="%an <%ae>"` → `sakuraqqq <sakuraqqq@users.noreply.github.com>`（noreply）✅
  - 许可：`LICENSE`（1,066 B，MIT）与 `docs/licenses.md`（7,060 B）在位；本版**未新增任何第三方依赖或资产**
  - 审查结论已按硬门禁要求**落盘于本记录**（本节即落盘证据）
- **备注**：
  - **本版 = 三批合并**：
    - **v0.1.5**：① **图片直传 OCR 漏接 CJK 空格折叠**（真机验收发现的**真实缺陷**；`src/convert.js` 补接 + 契约组 **R3** 先红后绿）② `metrics` 报告 POSIX 化（跨平台可重复）③ **`.gitattributes`（`* text=auto eol=lf`）** 治「检出即 CRLF 而 git 视为无差异」的字节陷阱 ④ CONTRACT 组 U 建节 / 组 V 转绿 ⑤ README 真机结论
    - **v0.1.6**：**OCR 输入质量三修** —— 显式 **PSM 3**（根因 = tesseract.js **隐式默认 PSM 6**，真机 4 张样张实测：图旁正文整段丢失 / 90° 旋转页整页乱码）· **大图预缩放**（长边 >1500px → 1500px，只缩不放；探针 2/5 → 5/5，提速 30–60%）· **版面质量信号**（低置信度 + 中文场景高拉丁占比 → 提示）；契约组 **W**
    - **v0.1.7**：**方向重试** —— AUTO 只认一个旋转方向（实测：顺时针 90° 可读 / 逆时针 90° 全篇乱码），质量差时**顺时针 90° 重试一次并取更优**（**只重试一次 / 取更优 / 阈值写死 / 不加 OSD 资产**）；契约组 **X**
  - **已知边界（如实标注，非本轮范围）**：手写内容 · 照片里的表格结构（值可读但不产出 GFM 表格）· 行内公式 · 示意图内部标注 · 形近字偶误（如「覆盖」→「才盖」）；另 `153717` 类真机旋转页若方向落在 AUTO 支持侧则**不触发重试**（正确行为）
  - **未决细节（登记）**：干净合成图上「是否触发重试」依赖版心/字号/行长与旋转的组合（Linux 侧与 Windows 侧夹具结论相反）—— 不影响本批判定，留待后续
  - **v0.2 候选（用户 2026-09-15 拍板排序）**：PDF 绘图算子矩形 → 表格（工作量大，排 v0.2）· 坏编码显式暴露给用户（对应 pdf-inspector 的 `hasEncodingIssues`，不急）· 「先分类再决定要不要 OCR」的版面分类（借鉴 pdf-inspector 思路，**只借鉴不抄代码**）
  - 发布前审查：隐私/版权门禁 **通过**（逐项证据见 `docs/DEV-NOTES.md` 2026-09-14「提交 A/B 推送前审查」节；提交 C/D/E 为**先审后推**）

## v0.1.8 · 2026-09-15（修复批：S4 编码判据门 + 守卫网闭合；**本版修复线上 v0.1.7 已知静默错**）

- **版本号说明**：`package.json` **0.1.7 → 0.1.8**（`package-lock.json` 同步；`src/template.html` 页脚 `v0.1.7` → `v0.1.8`）。⚠️ **又一次「尺寸相同不能当不变量」**：页脚串等长 → 产物**字节数 120,987 B 与上一构建完全相同**，而哈希必变（`4A15BA51…` → `14773E5F…`）—— 本版内同一文件就有 3 个不同哈希（见下表）。
- **发版动因（F-1，产品级事实，驱动本版发布）**：Linux 侧独立验收附带发现 —— **负对照态 A 与线上发布的 v0.1.7 逐字节等价**（`FFFD_MIN=2`/`FFFD_RATIO=10` + 产物 `120,988 B / 2EE82D47…1CBB`）⇒ 旧阈值下的三类静默错（t12-C4/C10/C13：小 nonAscii 基数时**小文件被 gb18030 整篇改写**）**在线上真实存在** → 用户 2026-09-15 拍板发 v0.1.8。
- **本版内容**：① S4 编码判据门阈值 **`2/10` → `3/4`**（`src/sniff.js` 两常量；先红 `33ed402` → 后绿 `14d8544`）；② 契约组 S 续号 **S4-8..S4-16**（9 条 = 3 守卫 + 3 缺陷先红 + 1 边界登记 + 2 极短 GBK 守卫）；③ 阈值经 **17 例实测矩阵**定案 —— **否决复盘决议6 的候选⑤ `fffd>=5`**（会打破仓库既有 F6 短 GBK）；④ 清基线账（`b5223b2`：HANDOFF「易变量规则」+ 全局 `~/.gitconfig` 畸形 `safe.directory` 修复 + 推送前审查落盘）；⑤ 文档：`CONTRACT §7` / `DEV-NOTES` / `HANDOFF` 同步 + **C8 记录勘误**（原记「8 B 真 GBK」→ 实为 S4-5 型 10,796 B + 2 截断）。
- **来源提交链**：`b5223b2`（清基线账）→ `33ed402`（先红 S4-8..S4-14）→ `14d8544`（实现 3/4 + 产物 + metrics 账目）→ `b8311ff`（文档 + C8 勘误）→ `dd29252`（落库：Linux 独立验收六项全绿 + F-1）→ `c575f78`（U2 闭环：S4-15/S4-16 极短 GBK 守卫）→ 本提交（版本 bump + 产物重建 + 本记录 + Release 专用说明）。
- **测试结果**（2026-09-15 本会话升权实跑；Windows / Node 24 + 系统 Edge 回退）：
  - 契约：`node --test tests/contract_v1.test.mjs` → **255 tests / 253 pass / 0 fail / 2 skip**（TAP 摘要；skip = `real-cid-paper` 第三方样例不入库）
  - 组 S（本版主战场）：**35 tests / 35 pass / 0 fail**；**负对照**（切 `5/4`）→ **35 / 32 pass / 3 fail**（`not ok 15` S4-15 双汉字 GBK + `not ok 16` S4-16 三汉字 GBK + 组壳）⇒ 守卫确实在守
  - PWA：`node tests/pwa-audit.mjs` → **48/48** · OCR：`npm run verify:ocr` → **PASS（93%）**
  - 构建：`npm run build` → **120,987 B**（bundle 82,512 chars）；契约组 T（产物一致性）绿
  - 度量：`npm run metrics` → 17 文件 / **361 函数** / **超限 0** / 重复率 **0.5%**
  - **独立验收（Linux 侧，真 chromium + 真 tesseract 环境）六项全绿**：契约 **253 / 251 pass / 0 fail / 2 skip（25.8s）**（与本侧逐项一致）· 组 S **33/33**（当时为 33 条，S4-15/16 于其后补齐）· **V-2a 负对照**（切回 `2/10`）→ 红 = S4-11/12/13/14 + 组壳、守卫全绿 · **V-2b 负对照（决定性）**（切到 `5/4`）→ 红 = **F6**（`"hello world ���"`）+ 组 F 壳 ⇒ 否决候选⑤ 的理由独立成立 · `iconv` 真 GBK **3/3 全等**（+python3 复证）· 产物构建幂等；Windows 侧回箱核验 **25/25 项字节 + SHA256 相符**（交付 23 件 = 186,251 B）
- **产物 SHA256**（本机回读实测，与磁盘一致）：
  | 文件 | 大小 | SHA256（完整） |
  |---|---|---|
  | index.html（**本版**） | **120,987 B** | `14773E5FFDE3072A33FCD127C1DDA6E8CF739CB8366F4D17BDDED0A5EBF3F178` |
  | index.html（上一构建 = S4 批） | 120,987 B | `4A15BA5135D1F7849553BE468BD8E1EF3A43D89D99F6FD8C69E20F1F7979EEA6` |
  | index.html（线上 v0.1.7，**同长度的第三个哈希**） | 120,988 B | `2EE82D47BDAF7CE0CE7034CB49D1C69422EEC1F046EC109AD5AF5640A33E1CBB` |
  | manifest.json | 730 B | `D5B46A975B60640318252A39D4C83D2766A62E9A3E907E182945C7C89B858E98` |
  | sw.js | 4,253 B | `FAF9771E1009CD83721116E6AD0D61BB15D644FE061B271D3183B04C312C3F85` |
  - 交付物清单（同源分文件）：`vendor/` 185 文件 / 16,051,845 B · `langs/` 2 文件 / 7,670,131 B · `icons/` 4 文件 / 10,014 B；**本版未改 `vendor/`、`langs/`、`icons/` 任何文件**（实测 `git diff --stat b8311ff -- vendor langs icons` 零输出）→ 按发布清单 **`CACHE_NAME` 不需 bump**，保持 **`doc2md-sw-v4`**（组 H3 亦断言 v4）。
- **发布动作**（**2026-09-15 已由用户执行完成**）：
  ```bash
  git push origin main                # ① 推本提交（发布准备）
  git tag v0.1.8                      # ② 先 commit 后 tag（顺序反了 tag 指错提交）
  git push origin v0.1.8              # ③ 单独推 tag（**禁用 --tags**）
  # ④ GitHub Release：**网页发布最省事**（从下拉**选中已存在的 tag** v0.1.8，
  #    说明粘贴 docs/release-notes-v0.1.8.md 全文 —— 别用累积的 docs/RELEASE.md）
  # dry-run（正式执行前）
  git push --dry-run origin main
  git push --dry-run origin v0.1.8
  ```
  ⚠️ 沿用 v0.1.7 的三条踩坑：`gh release create` 需 `--repo`（或直接用网页）· `--notes-file` 别指向 `docs/RELEASE.md` · 网页发布时 tag 从下拉**选中已有**而非新建。
  **实际执行与回读（2026-09-15 20:2x 本机实测，全程只读）**：
  - `git push origin main` → `dd29252..b3a5387`（快进）；`origin/main` = **`b3a5387e54179d2d06e96b900c06d5273b3deba0`**，**待推送 0**，工作区 clean
  - `git tag v0.1.8` + `git push origin v0.1.8` → **三端逐字一致** ✅：本地 `git show-ref --tags` = `b3a5387e…deba0` ↔ 远端 `git ls-remote origin refs/tags/v0.1.8` = `b3a5387e…deba0` ↔ Release 页 tag 对象（GitHub API `git/ref/tags/v0.1.8`）= `b3a5387e…deba0`（`object.type = commit` → **lightweight**，与历史 7 个 tag 同型）
  - **GitHub Release 由用户在网页发布**：<https://github.com/sakuraqqq/doc2md/releases/tag/v0.1.8> · 标题 `v0.1.8` · `published_at = 2026-09-15T12:30:53Z`（= **20:30:53 +08**）· **draft=false / prerelease=false** · **附件 0** · **`/releases/latest` → `v0.1.8`（已标记 Latest）** ✅
  - **Release 正文 = `docs/release-notes-v0.1.8.md` 全文** ✅ —— 2533 B vs 本地 2501 B，差值 = **32 个 `\r`**；**CRLF 归一后逐字相等** ⇒ 仅行尾格式差异（成因 = 从 Windows 复制粘贴），**内容一致、不需重发**
  - **Pages 复验（带 cache-bust query 绕开 SW/CDN 旧副本）**：`index.html` = **120,987 B / `14773E5FFDE3072A33FCD127C1DDA6E8CF739CB8366F4D17BDDED0A5EBF3F178`**，与发布产物**逐字节一致**；页脚显示 `doc2md v0.1.8` ✅
  - **回读方法论（可复用）**：Release 页与 tag 对象走 **GitHub REST**（`releases/tags/<tag>` / `git/ref/tags/<tag>` / `releases/latest`）；Pages 产物走**进程内 `fetch` + sha256 逐字节核**（不派生子进程，规避沙箱命名管道限制）；脚本 `.tmp/verify-release-v018.mjs`（已 `script_archive` 存档）。**正文比对必须先做行尾归一**，否则会把 CRLF 误判为「内容不一致」。
- **观察期**：开始 **2026-09-15**（发布日）→ 复盘 **≥2026-09-18**；重点观察：① 线上编码判定对**短文件/微损坏文件**的行为（本版修复面）② 2 字节单汉字 GBK 边界（S4-14，已知取舍）是否有真实用户影响 ③ Pages CDN 缓存窗口。
  > 附注：v0.1.7 的观察期（09-15 起 → ≥09-18）**未走完即被本版取代**（中间线上实际运行的是带三类静默错的 v0.1.7 构建；如实登记，用户按修复优先级连续发布）。
- **隐私 & 版权审查（发布前强制门禁，2026-09-15 本机实测）**：**通过**
  - 源码面（跟踪文件全量，`git grep -c` + `-o` 逐条判读）：非 vendor **11 条命中，全部为误报/合规** —— 6 条 `sakuraqqq@users.noreply.github.com`（noreply 提交身份，合规）+ 5 条 **SHA256 十六进制子串撞手机号正则**（`19909949931` / `17028747829`：`docs/DEV-NOTES.md`、`docs/RELEASE.md`、`tests/CONTRACT.md` ×2、`tests/data/manifest.json`）；vendor 面命中 = `vendor/pdfjs.*.min.js` 的**压缩数值常量**（11 位数字串）+ `vendor/tesseract-core-*.wasm.js` 的 **Emscripten 虚拟路径 `/home/web_user`**（WASM 运行时虚拟 FS，非真实路径）→ **零真实命中**（无 `C:\Users`、无真实邮箱、无真实手机号）
  - 私人材料：`git ls-files -- .私档 .tmp docs/copyright .script-archive` → **全空**（未跟踪）
  - 提交身份：`git log --format="%an <%ae>"` → `sakuraqqq <sakuraqqq@users.noreply.github.com>`（noreply）✅
  - 许可：`LICENSE`（1,066 B，MIT）与 `docs/licenses.md`（7,060 B）在位；**本版未新增任何第三方依赖或资产**（`vendor/` `langs/` `icons/` 零改动，实测）
  - 审查结论已按硬门禁要求**落盘于本记录**（本节即落盘证据）
- **备注**：
  - **本版 = 修复 + 工程口径**：核心是「编码判定门不再把微损坏的小文件整篇改写」；同时把**守卫网**补齐（S4-8..S4-16 九条，覆盖长 GBK / 小 GBK 尾 / 截断 UTF-8 / 微损坏 UTF-8 / 极短 GBK / 边界登记六个语义类别）。
  - **方法论沉淀（本版新增的两条）**：① **拍板值必须用更全的矩阵复核** —— 决议6 已拍板候选⑤（`5`），但实测 17 例发现它会打破既有 F6；若不复核就实施，会**修好三条、弄坏一条**。② **守卫清单要按语义类别取全**，不能只列点名的几条（本次破例恰好落在**没被点名**的 F6 与 E2/E3）。
  - **未验证项（保留登记）**：U1 未重跑 `npm ci`（Linux 侧）· **U2 已由本版闭环**（补 S4-15/16 后矩阵每例都能从仓库断言复算）· U3 未审阅纯文档提交（Linux 侧）· U4 未重复取样（本批均确定性断言）· U5 未评估 S4-14 边界的真实场景频率（列入观察期）。
  - 已知边界（如实标注）：2 字节单汉字 GBK 不回退（S4-14）· 手写 OCR / 照片表格结构 / 行内公式 / 形近字（沿用 v0.1.6–v0.1.7 登记）。

## v0.1.9 · 2026-09-16（修复批：PDF 文本空间位移/字号乘 `Tm` 缩放 —— 修「字符全对、顺序错乱」的 P1 静默错）

- **版本号说明**：`package.json` **0.1.8 → 0.1.9**（`package-lock.json` 同步；`src/template.html` 页脚 `v0.1.8` → `v0.1.9`）。⚠️ **又一次「尺寸相同不能当不变量」**：页脚串等长 ⇒ 产物**字节数 121,229 B 与 P1 构建完全相同**、哈希必变（`9EA390B9…` → `F80E8626…`）。
- **发版动因（P1，产品级事实）**：**手机侧真机实测**（钉钉收到的 WPS 导出 PDF，9 页通知）暴露「字符全对、顺序错乱、**零警告**」；电脑侧算子级独立取证定根因；**Linux 侧验收中进一步确认：负对照态产物 ≡ 线上 v0.1.8 发布产物** ⇒ **该 P1 缺陷在线上 v0.1.8 中真实存在**（`docs/DEV-NOTES.md` 2026-09-16 节 + `.私档/项目/复盘/20260916-P1根因-电脑侧.md`）。
- **本版内容**（提交链）：`62f3f84`（先红：新增 `sample-scale-td.pdf` + 组 U **U9**）→ `9b6e9c7`（实现：`src/pdf.js` 5 处 —— 有效字号 `Tf × hypot(a,b)`、`Td/TD/TL/T*` 位移与 leading 按缩放折算、`BT` 复位缩放、`Tm` 的 e/f 不缩放）→ `60f80ce`（文档）→ `38185fe`（独立验收落库）。
  > 根因一句话：**文本空间的位移量被当成用户空间直接累加** —— 真机 PDF 用 `TD`（dy≡0）3229 次、`Td` 0 次、`Tm.a ∈ {0.03,0.045,0.05}`、`Tf` 虚高 20×；对照 Chromium 打印 PDF `Tm.a` 恒 1（故长期未暴露）。
- **测试结果**（2026-09-16 本会话升权实跑；Windows / Node 24 + 系统 Edge 回退）：
  - 契约：**256 tests / 254 pass / 0 fail / 2 skip**（TAP 摘要；skip = `real-cid-paper` 第三方样例不入库）；组 U **11/11**（含新增 **U9**）
  - **先红→后绿**：`62f3f84` 时组 U `tests 11 / pass 9 / fail 2`（U9 实际输出 `OSTNEHWECIOORNDDLLIINNEE`）→ 实现后 11/11
  - lint **0** · metrics 17 文件 / **361 函数** / 超限 **0** / 0.5% · pwa-audit **48/48** · verify:ocr **PASS(93%)**
  - **等价性台（两层，兑现用户硬要求「既有正常 PDF 逐字节不变」）**：**函数级**（before/after 两版 `src/pdf.js`）纯函数 25 场景 + **12,992** 参数扫掠 + 600 随机 + 全 BMP = **0 差异**；`tests/data` 11 份 PDF 的 runs 逐字段 → **既有样例 0 差异**；**产物级**（真产物 + 真 `convert()`）A 组 **16/17 逐字节相同**，唯一例外 `real-cid-paper.pdf`（同族受害者：老输出本就含交错串，新输出分行正确，C2 判据两版均通过）**经用户 2026-09-16 拍板接受**
  - **独立验收（Linux 侧，2026-09-16 12:36–12:52；真 chromium）五项全绿**：V-1 契约 256/254/0/2 + 组 U 11/11 · **V-2 负对照**（切回 `62f3f84` → 组 U 11/9/2，U9 乱码串与本侧**逐字相同**；还原后 11/11）· **V-3 等价性 A 组 `相同 10 · 变化 1 · 违规 0`**（退出码 0）· **V-4 渲染基准**（pdf.js 渲染路径替代缺失的 `pdftoppm`，PNG 目视三行 `ONETWO / SECONDLINE / THIRDLINE`）· **V-5 换数据**（自造 `Tm 0.03/0.045` + 整词 `Tj` 的 PDF：旧产物 `ALPHAGAMMAEPSILONBETADELTAZETA` 三行拍平 → 新产物三行正确）
  - **Windows 侧回箱核验**：交付 **34/34 项字节 + SHA256 相符**（合计 423,267 B）；核心判据直取 TAP/原文复算；**两张渲染 PNG 由本侧亲自目视确认**
- **产物 SHA256**（本机回读实测，与磁盘一致）：
  | 文件 | 大小 | SHA256（完整） |
  |---|---|---|
  | index.html（**本版**） | **121,229 B** | `F80E862639708D7C27CCE6C1A3E388298E8ECF01536B6B0F912539BBBE74F04D` |
  | index.html（上一构建 = P1 实现态） | 121,229 B | `9EA390B955BBA9C4E62BD5A58DD78073635575F4779572494C89897D36710A11` |
  | index.html（线上 v0.1.8） | 120,987 B | `14773E5FFDE3072A33FCD127C1DDA6E8CF739CB8366F4D17BDDED0A5EBF3F178` |
  | manifest.json | 730 B | `D5B46A975B60640318252A39D4C83D2766A62E9A3E907E182945C7C89B858E98` |
  | sw.js | 4,253 B | `FAF9771E1009CD83721116E6AD0D61BB15D644FE061B271D3183B04C312C3F85` |
  - 交付物清单（同源分文件）：`vendor/` 185 文件 / 16,051,845 B · `langs/` 2 文件 / 7,670,131 B · `icons/` 4 文件 / 10,014 B；**本版未改 `vendor/`、`langs/`、`icons/` 任何文件**（实测 `git diff --stat HEAD -- vendor langs icons` 零输出）→ 按清单 **`CACHE_NAME` 不需 bump**，保持 **`doc2md-sw-v4`**（组 H3 亦断言 v4）。
- **发布动作**（**待用户执行**）：
  ```bash
  git push origin main                # ① 推本提交（发布准备）
  git tag v0.1.9                      # ② 先 commit 后 tag
  git push origin v0.1.9              # ③ 单独推 tag（**禁用 --tags**）
  # ④ GitHub Release：**网页发布**（从下拉**选中已存在的 tag** v0.1.9；
  #    说明粘贴 docs/release-notes-v0.1.9.md 全文 —— 别用累积的 docs/RELEASE.md）
  # dry-run（正式执行前）
  git push --dry-run origin main
  git push --dry-run origin v0.1.9
  ```
- **观察期**：开始 **2026-09-16**（发布日）→ 复盘 **≥2026-09-19**；重点观察 ① 线上**编码门 + PDF 坐标**两处修复在真实文档上的表现 ② **逐字 PDF 的拉丁/数字被逐字空格打散**（`2 0 2 6` 形态，已登记待拍板）是否有真实用户反馈 ③ Pages CDN 缓存窗口。
  > 附注：v0.1.8 的观察期（09-15 起 → ≥09-18）**未走完即被本版取代** —— 线上实际运行的是带 P1 缺陷的 v0.1.8 构建（已由 Linux 侧负对照态产物哈希佐证）；如实登记，用户按修复优先级连续发布。
- **隐私 & 版权审查（发布前强制门禁，2026-09-16 本机实测）**：**通过**
  - 源码面（跟踪文件全量；`git grep -o` **只打印命中子串**逐条判读；**发布准备提交入库后再复测一次**，下列为复测值）：**真实命中 0 条**，命中项全部为误报/自指 —— ① `@users.noreply.github.com` **14 处**（noreply 提交身份：`DEV-NOTES` 6 / `HANDOFF` 3 / `RELEASE` 5）② `@tesseract.js` **11 处**（npm 包名，非邮箱）③ **SHA256 十六进制子串撞手机号正则 13 处**（`19909949931` / `17028747829`：`DEV-NOTES` 5 / `RELEASE` 5 / `tests/CONTRACT.md` 2 / `tests/data/manifest.json` 1）④ `C:\Users` **2 处**、`/home/web_user` **4 处**、`/home/w` **1 处** —— **全部落在审查记录的行文自身**（例如「无 `C:\Users`」这句话本身、Emscripten 虚拟路径的引用），**非真实路径**；vendor 面 = `vendor/pdfjs.*.min.js` 的压缩数值常量 + `vendor/tesseract-core-*.wasm.js` 的 Emscripten 虚拟路径（`/home/web_user` ×4）⇒ **零真实命中**
  - 私人材料：`git ls-files -- .私档 .tmp docs/copyright .script-archive` → **全空**（未跟踪）
  - 提交身份：`sakuraqqq <sakuraqqq@users.noreply.github.com>`（noreply）✅
  - 许可：`LICENSE`（1,066 B，MIT）与 `docs/licenses.md`（7,060 B）在位；**本版未新增任何第三方依赖或资产**（`vendor/` `langs/` `icons/` 零改动，实测）
  - 审查结论已按硬门禁要求**落盘于本记录**（本节即落盘证据）
- **备注**：
  - **本版 = 单点修复 + 完整证据链**：实现（先红后绿）+ **两层等价性台** + **跨机独立验收五项全绿** + 「线上真实存在该缺陷」的产物级佐证。
  - **方法论沉淀**：① **只查 `includes` 的断言抓不到顺序错乱**（`real-cid-paper.pdf` 的交错输出曾长期被判绿）；② **「参考实现与待测实现输出相同」不等于都对**（需外部基准，如渲染图）；③ **夹具必须先渲染目视确认「它本身视觉正常」再比结论**（Linux 侧 §7.2：抄 `Tm` 负缩放须配 `1 0 0 -1 0 842 cm`）。
  - **已知边界（如实标注）**：逐字 PDF 的**拉丁/数字**会被逐字空格打散（`2 0 2 6` 形态；CJK 有规则C 抑制、拉丁/数字没有）—— **已登记待拍板**，非本版引入；`real-cid-paper.pdf` 一类「逐字 + 缩放」文档的输出与本版之前**不再逐字节相同**（属修复面）。
  - **未验证项（保留登记）**：Linux 侧 U1 未重跑 `npm ci` · **U2 未独立复算函数级台**（该台脚本未随单提供 —— 本侧认领，下次出单补）· U3 未复核 7 份私有语料 · U4 V-4 用 pdf.js 渲染替代 `pdftoppm` · U5 未重复取样 · U6 自造件未覆盖真机中文 WPS 形态。

### ✅ 发布闭环（2026-09-16 12:59:40 +08 发布；本机只读回读 **9/9 PASS**）
- 用户终端执行：`git push origin main` → `git tag v0.1.9` → `git push origin v0.1.9` → **网页发 Release**（从下拉选中已存在的 tag）。
- **tag 三端逐字一致**：本地 `git rev-parse v0.1.9` = 远端 `git ls-remote origin refs/tags/v0.1.9` = GitHub API `git/ref/tags/v0.1.9` 的 `object.sha` = **`cc504dadd22f632607b761e87825004784f6731e`**；`object.type = commit` ⇒ **lightweight**（与历史 8 个 tag 同型）。
- **远端 `main` = 本地 HEAD = tag 指向的提交**（同一 commit `cc504da`）⇒ **待推送 0**，工作区 clean。
- **Release 页**：<https://github.com/sakuraqqq/doc2md/releases/tag/v0.1.9> · `published_at = 2026-09-16T04:59:40Z`（= 12:59:40 +08）· draft/prerelease = **false** · **附件 0** · **`/releases/latest` → `v0.1.9`（已标记 Latest）**。
- **正文 = `docs/release-notes-v0.1.9.md` 全文**：3110 B vs 本地 3075 B，差值**恰为 35 个 `\r`**；**CRLF 归一后逐字相等** ⇒ 仅行尾格式差异（Windows 复制粘贴），**内容一致、不需重发**。
- **Pages 逐字节复验**：`index.html` = **121,229 B / `F80E862639708D7C27CCE6C1A3E388298E8ECF01536B6B0F912539BBBE74F04D`** = 发布产物（页脚 `doc2md v0.1.9`；带 cache-bust query 绕开 SW/CDN 旧副本）。
- **回读脚本**：`.tmp/verify-release-v019.mjs`（已 `script_archive` 存档，id `mu3muiwj79b2`）—— 进程内 `fetch` + sha256，**不派生子进程**（规避沙箱命名管道限制）。
- **观察期**：**2026-09-16 起 → ≥2026-09-19 复盘**（重点：手机侧真机 WPS 系 PDF 的**行内顺序**、`Tm.a ≠ 1` 文档的行距/分列、既有正常 PDF 产物应与 v0.1.8 逐字节一致）。
- ⚠️ **发布后漂移登记（2026-09-16 14:05 +08 实测；同日用户拍板处置 ②）**：push main 触发 **Pages 自动部署** ⇒ 线上 `index.html` 一度变为 **main 构建 121,406 B / `18EA70E4…79EB3`**（依赖 PR 落地批，页脚仍 `v0.1.9`），**不再是本版发布物 121,229 B / `F80E8626…F04D`**。该批**行为零变更**已由两层等价性台证明（函数级 0 差异 + 产物级 19/19 逐字节相同）⇒ 用户无感。**处置（用户拍板 ②）**：`deploy-pages.yml` 改为**仅 tag 推送时部署**（`on.push.tags: ['v*']` + `workflow_dispatch`），契约组 **H15** 守卫该口径（负对照必红）；「线上 == 发布物」恢复为可核对的不变量（**下次推 tag 时生效**）。**处置补充（用户 2026-09-17 拍板）**：**接受现状** —— 线上保持 `18EA70E4…`（main 构建）直到下次发版覆盖，**不手动 dispatch**；v0.1.9 观察期内的线上实测基准 = **121,406 B / `18EA70E4…`**。

## 云端 CI 出包通道（卡 098 · 2026-12-13 引入）

- **Workflow**：`.github/workflows/release-build.yml`（触发：`workflow_dispatch` + `push` tag `v*`；不触发 `pull_request`；只 `upload-artifact`，Release 仍由维护者终端执行）。
- **固定工具链**：Node 24 · JDK 21 (Temurin) · Android SDK `platforms;android-36` · `build-tools;36.0.0`（与 `android/variables.gradle` 同源，禁止 `latest`）。
- **门禁**：干净树自证（`jniLibs/` 与 `assets/ocr/` 不存在）· `apksigner verify`（仅打印证书 SHA-256 指纹）· `apk-version-check`（release 合并 manifest）· `apk-artifact-check`（`index.html` 同源 + `lib/**` & `assets/ocr/**` 白名单 0 条冻结 + ≤ 25 MB 上限）。
- **首次云端实跑记录**：待合并主干并由维护者配置 4 项签名 Secrets 后，触发首次 `workflow_dispatch` 并在此回填 `run id` / `app-release.apk` 字节与 SHA-256 / 证书 SHA-256 指纹前缀。

## v0.3.0 · 2026-12-16（**AI 增强识图（BYO，可选）首发** + 识图哈希提醒 + 保存/复制/Android 体验修复）

- **来源**：PR **#142**「Chore/109 release v0.3.0 prep」MERGED 2026-12-16T08:32:47Z → squash **`3764f9da6d80576b8fb2dee0bdb64a3ea40c753a`**（= `origin/main`，父 `5c162be`，树 `6881717f…`）；tag **`v0.3.0`** → 同一提交 `3764f9da…`（维护者终端 2026-12-16 打出；首次误打后已纠正，见「发布动作」）
- **上一版对照**：`v0.2.3` = tag `ae3473d745ef3ada103dea84b7b9fc56e6543967`（2026-12-14，F-Droid 首发口径的零 BYO 快照）。⚠️ **该版没有 `docs/release-notes-v0.2.3.md`，本文件也没有 v0.2.3 节** —— 历史缺失如实登记，不补写、不改写历史节。
- **本版内容**（v0.2.3 之后累计 9 个 PR：`#133`–`#141`）：
  - **#133 卡 100 · AI 增强识图（BYO）**：默认关闭；自选端点（兼容 `/chat/completions`）；逐张确认后才外发；域名强制 HTTPS、HTTP 仅标准内网/回环/链路本地/CGNAT IP 字面量；双端不跟重定向；401/403/429/204/超时/重定向被拦自动回退本机 OCR；PDF 不走 BYO
  - **#134 卡 102**：底部遮罩按页面收紧（文件/设置页）；AI 增强识图设置区交互重做 + 7 个服务商预设自定义下拉；DOCX 图片 alt / MIME 映射三处修复（B021/B024）与 architecture 文档对齐（B078/B092）
  - **#135 卡 103**：OCR 疑似哈希/校验值提示（≥32 位且字母数字混合的十六进制串；SHA-256 标注旁容忍 1–2 个形近字符；只提示、不改原文）
  - **#136 卡 104**：Android `allowBackup=false`（Auto Backup 关闭）；移除首次启动写盘自测
  - **#137 卡 105**：复制超 1 MB 提示实际大小 + 上限 + 「下载原文」出口；原生保存失败结构化错误码→中文提示；XLSX 单元格内换行 `<br>`；Android 根层返回改 `minimizeApp` 退后台（列表不持久化）
  - **#138 卡 106**：privacy-gate 拦密钥库/明文口令；metrics jscpd 失败 fail-closed；度量报告稳定化（对用户无可感变化）
  - **#139 卡 107**：批量保存「全部保存」附件内嵌 `.md` 优先（≤20 MB 且 web 可显示图片），否则回落含 `assets/` 的 `.zip`，失败明确标注；错误横幅在关查看器/切页/开新文件时清除
  - **#140 卡 108**：批量复制水波纹残留修复；查看器 Toast 按底部栏避让；搜索态全选口径补回归断言（行为原本已符合）
  - **#141 卡 110**：全仓源码注释重构、精简与软著红线清理（57 文件，+2060/−3241；**无行为变化**；同步重建 `index.html`、刷新 `docs/CODE-METRICS.md` 的函数行号）；注释改完再发布的闸门已满足
  - **详细用户向说明**：`docs/release-notes-v0.3.0.md`
- **测试结果**（本机实测，2026-12-16，基线 `5c162be`）：
  - 定向契约 `Z6-3`（版本字面量）：**1/1 pass**
  - 全量契约：本卡未在本机重跑（按验收口径交 CI）；本机口径 **608 / 606 / 0 / 2**（`docs/BASELINE.json`），**CI 口径实跑 605 / 602 / 0 / 3**（TAP ↔ `contract.ci_clean_checkout` 逐项一致）—— PR CI run **49753190184** success · main CI run **49754345419** success · tag CI run **49755548064** success。契约总数未因本卡变化，仅两处版本字面量同步
  - `npm run build` **×2 幂等**：`5137C09FB9F489D81EBAE9094BC3E688333527913243EA8A96C39F29C4ACA76F`（**413,527 B** / 409,068 chars；`www/` 同源）
  - `npm run lint` 0 error / 0 warning · `npm run metrics` 55 文件 / 1495 函数 / 超限 0 / 重复率 0.4% —— **无实质变化，未重写 `docs/CODE-METRICS.md`**（B103 规则；该文件现状为 #141 刷新后的版本）
  - `node tools/baseline-check.mjs` **6/6 PASS**（发布准备期间未改 `docs/BASELINE.json`；发布后回填 released/online → v0.3.0，另行回填后复跑仍 6/6）· `node tools/css-guard.mjs` 规则 628 条 / 错误 0 / 提示 37 · `node tests/pwa-audit.mjs` **87/0** · `node tools/guard-selftest.mjs` **29/29** · `node tools/privacy-gate.mjs --all --strict` **PASS** · `git diff --check` 干净
  - 本地 debug APK：`assembleDebug` BUILD SUCCESSFUL；**23,108,743 B / `91D1A44F8FEE01FD4A3AA2727CC09D137A4610854F3E3C678108221DFEFA624E`**
    - `apk-version-check` **PASS**：产物侧 `versionName="0.3.0"` · `versionCode=300` = f(0.3.0)，且 **300 > 203**（v0.2.3）
    - `apk-artifact-check` **PASS**：包内 `assets/public/index.html` **413,527 B / `5137C09F…`** 与仓库逐字节同源；`lib/**` 与 `assets/ocr/**` 白名单 0 条；23,108,743 B ≤ 26,214,400 B（25 MB）
  - 发布准备期间未创建任何 git tag（`git tag --points-at HEAD` 为空）；tag `v0.3.0` 由维护者在合并后打出（见「发布动作」）
- **产物 SHA256**（本机回读实测，2026-12-16）：
  | 文件 | 大小 | SHA256（完整） |
  |---|---|---|
  | index.html | **413,527 B** | **5137C09FB9F489D81EBAE9094BC3E688333527913243EA8A96C39F29C4ACA76F** |
  | manifest.json（未改） | 730 B | D5B46A975B60640318252A39D4C83D2766A62E9A3E907E182945C7C89B858E98 |
  | sw.js（未改） | 4,986 B | DD8CF512760EBE6202B85B09B7B6F3114974D735023B9C10ECBCA8A0EA3F9663 |
  | app-release.apk（发布件，云端 CI 构建） | **20,357,432 B** | **968EFC62505A4EB3F6ACBB414C3313ECE9AB7B2F13438C3FBC37B7E93EB75EE9** |
- **发布动作**（维护者终端执行，2026-12-16）：
  - PR **#142** MERGED 2026-12-16T08:32:47Z → squash **`3764f9da…`**；PR CI run **49753190184** success，main CI run **49754345419** success
  - **tag `v0.3.0`**：首次误打在 PR 分支头 `930fe3c`（未先切回 main）→ 同日删除并重打在 `3764f9da…`；`git ls-remote origin refs/tags/v0.3.0` = `3764f9da…`。错位 tag 触发的 run（tests 49754420044 / release-build 49754419530 / deploy-pages 49754419484，APK `8665ACE5…`）**作废**，不计入发布证据
  - tag 侧（`3764f9d`）：`tests` run **49755548064 success** · `release-build` run **49755548117 success** · `deploy-pages` run **49755548098 success**
  - 云端 CI 出包（run **49755548117**）：APK 本体 **20,357,432 B / `968EFC62505A4EB3F6ACBB414C3313ECE9AB7B2F13438C3FBC37B7E93EB75EE9`**；artifact `doc2md-v0.3.0-vc300-release-apk` **19,052,457 B** / zip sha256 `8b6aa0f9e5a36d28d93cffc6ae3f338c82f65213c2608f6d67ba1014e3b60536`；`apk-version-check` `versionName="0.3.0"` / `versionCode=300`，R2-a / R2-b PASS（300 > 203）；证书 SHA-256 指纹 `66c8bd4f62602f0114abfa839bb8b205044aeaf89f350c6b01aa0e75ba58703c`（与 v0.2.2 同一把）；`apk-artifact-check` PASS：包内 index 413,527 B / `5137C09F…` 同源、`lib/**`+`assets/ocr/**` 白名单 0 条、20,357,432 B ≤ 25 MB
  - GitHub Release：<https://github.com/sakuraqqq/doc2md/releases/tag/v0.3.0>（`v0.3.0 · AI 增强识图（可选）`，published 2026-12-16T08:44:45Z，正文 = `docs/release-notes-v0.3.0.md`）；最终附件 `app-release.apk` **20,357,432 B / `sha256:968efc62…75ee9`**（asset id 890389526，updated 2026-12-16T12:35:11Z）
  - ⚠️ **附件返工（2026-12-16）**：首次 `gh release create` 上传的是 `./release-dl/app-release.apk` 的**旧文件（v0.2.3 的包 `B03B36EE…`，20,359,392 B）** —— 新 artifact 下载报 `EOF` 失败后命令未停。`apk-artifact-check` 当场 FAIL（APK 内 401,940 B / `86990EBF…` ≠ 仓库 413,527 B / `5137C09F…`）但未拦住 `gh release create`。已 `gh release delete-asset` + 重新 `upload` 正确包（下载方式：经代理取 302 签名地址 → 直连 Node fetch 下载，因本机 `gh run download`/`gh api` 走代理到该 Azure blob 报 EOF）。事故与防再犯见 `.私档/发布/v0.3.0/回执-v0.3.0.md`
- **线上回填**（2026-12-16 实测）：
  - `node tools/verify-release-online.mjs --expect 5137C09F… --expect-bytes 413527` **绿**：线上原始字节 **413,527 B / `5137C09FB9F489D81EBAE9094BC3E688333527913243EA8A96C39F29C4ACA76F`**，页脚 `doc2md v0.3.0`，Last-Modified **Wed, 16 Dec 2026 08:40:08 GMT**（deploy-pages run 49755548098 success）
  - `docs/BASELINE.json` 的 `released` / `online` → `v0.3.0` / `v0.3.0` / `3764f9da6d80576b8fb2dee0bdb64a3ea40c753a` / `413,527 B` / `5137C09F…`；`docs/HANDOFF-主开发线.md` 生成块同步（回填 PR 另提，`baseline-check` 复跑 6/6 PASS）
- **真机**：待维护者验证（本卡只做构建与门禁，未动真机）。
- **观察期**：起点 = **线上真正上线时刻**。关注面：① 默认关闭时零外发回归 ② BYO 逐张确认弹窗 / 失败回退 ③ 批量保存 zip 兜底 ④ 返回键退后台后列表保留 ⑤ 哈希提示文案。结束条件取先到：覆盖 / ≥1 条外部反馈 / 最长 3 天。⛔ 不写「观察期通过，无问题」。
- **已知限制**：B142（WMF/EMF 等不可呈现内容的通用降级提示未上线）· B139（BYO Key 仍为本地存储，Auto Backup 已关闭）· B075（Android 7–9 保存路径待定）· 疑似哈希仅提示不校验。
- **备注**：
  - `docs/BASELINE.json` 的 `released` / `online` 已在本版发布后回填为 **v0.3.0 / tag `v0.3.0` → `3764f9da…` / index 413,527 B / `5137C09F…`**。此前它们停在 v0.2.2，是 v0.2.3 发布后未回填的历史欠账（v0.2.3 仍不补写）。
  - 两条发布期事故（均已在当日纠正，详见 `.私档/发布/v0.3.0/回执-v0.3.0.md`）：① tag `v0.3.0` 首次打在 PR 分支头 `930fe3c`（未切回 main 就 `git tag`），已删除重打到 `3764f9da…`；② Release 附件首次挂成 v0.2.3 旧包（下载失败未停 + 复用旧 `release-dl/`），已替换为 `968EFC62…`。
  - 同一 tree 两次云端构建的 APK 字节数相同（20,357,432 B）但 SHA256 不同（错位 tag 那次 `8665ACE5…` vs 正式 `968EFC62…`）—— zip 时间戳等构建环境差异所致；**以 tag 指向 `3764f9da…` 的 run 49755548117 为准**。
  - `docs/RELEASE-CHECKLIST.md` 里三处命令示例仍写 `v0.2.3`（历史示例，且其引用的 `docs/release-notes-v0.2.3.md` 并不存在）—— **未在本卡改动**（不在 inScope），登记待后续修正。
  - 交付面自 v0.2.3 起只有 `index.html` 改变（`vendor/` `langs/` `icons/` `manifest.json` `sw.js` 未动；`CACHE_NAME` 仍为 `doc2md-sw-v6`）；Android 原生仅 `AndroidManifest.xml` 与 `Doc2mdNativePlugin.java` 有改动（再叠加 #141 的注释清理，不改行为）。
  - 观察期口径：行为变更（新功能 BYO）需观察；纯文档/纯 CI/纯守卫变更免观察。
## v0.2.2 · 2026-12-12（**UI 收口发版**：087–095 批次 —— 结果卡/设置页/底部操作表 · 触觉 · 触屏与字号 · 启动页与无障碍）

- **来源**：PR **#122**（MERGED 2026-12-12T13:18:21Z）→ squash **154a7aa6846ebedd7560191b0104dd7b14d94155** / tag **v0.2.2**（同一提交，远端一致）
- **本版内容**（091–095 为主，087–090 亦首次进入 Release）：
  - **结果卡 / 设置页 / 底部按钮 / 操作菜单**重做：底部操作表取代右上角小菜单；深色结果卡近不透明（α≥0.94）+ 页眉星位刻度盘 + 底部渐变遮罩（最后一张卡不再被压住）。
  - **触觉反馈**：`KEYBOARD_TAP`，四类节点（转换完成 / 复制 / 保存 / 多选 / 移除）+ 设置页开关，**无新增权限**。
  - **触屏与字号**：点按不再残留 hover 高亮、双击不缩放（双指缩放保留）、系统字号 1.5×/2.0× 与换字体不裁切。
  - **启动页与无障碍**：双主题 288dp Splash + 图标换新；图标按钮补全无障碍名称，横屏与折叠屏不再错位。
  - **版本号**：`package.json` / `package-lock.json` → `0.2.2`；`src/template.html` 的 `#versionText` → `doc2md v0.2.2`（`index.html` 由 `tools/build.mjs` 重建，未手改产物）。
- **测试结果**：
  - 契约（本机全量）：**524 / 518 / 2 / 2** —— 2 条红为 `089-A4`（页眉像素差分）与 `UI-B8`（100 行入场动画计数）。**两条在空闲机器上单独跑均通过**（`--test-name-pattern` 实测 pass 2 / fail 0，基线工作树 `513106d` 与本分支各跑一次均绿）⇒ 判定为**本机全量并发下的抖动**，非本版引入；以 PR CI 为准。
  - 契约（CI 口径）：**521 / 518 / 0 / 3**（PR CI run **48947691876**，**4m6s success**；TAP ↔ `contract.ci_clean_checkout` 逐项一致）
  - PWA **87/87**；lint **0 error / 0 warning**；metrics **52 文件 / 1360 函数 / 超限 0 / 重复率 0.4%**
  - baseline **6/6 PASS**（两口径 TAP 自洽 + released/online 现算 + HANDOFF 生成块一致）；`gen-handoff-baseline --check` 通过
  - `npm run build` **两次幂等**：`7957BB14B7DE2C3B1195A9EE41C97ACECEA9060EA6E28C84C36AA2FEF9231680`（两次相同）
  - `audit-delivery` **PASS**（3 条命中：2 high 已豁免 + 1 moderate 非阻断）；`android-permission-audit` **PASS**（1 条 INTERNET）
  - **APK（debug）**：**68,753,244 B / `09D0C1E263375875EF16892BA501DD8405790C69C6EBCDF8FDD6D38993096495`**
    - `apk-version-check` **PASS**：产物侧 `versionName=0.2.2` · `versionCode=202` = f(0.2.2)，且 202 > 201（v0.2.1）
    - `apk-artifact-check` **PASS**：包内 `assets/public/index.html` **402,344 B / `7957BB14…`** 与仓库逐字节同源
- **产物 SHA256**：
  | 文件 | 大小 | SHA256（完整） |
  |---|---|---|
  | index.html | **402,344 B** | **7957BB14B7DE2C3B1195A9EE41C97ACECEA9060EA6E28C84C36AA2FEF9231680** |
  | manifest.json | 730 B | D5B46A975B60640318252A39D4C83D2766A62E9A3E907E182945C7C89B858E98 |
  | sw.js | 4,936 B | 8F05C97C0E84DBA8DFFF64E93023F7E01D59BE59BE4BA96FF6E0D9BAA1E89DDF |
  | app-release.apk（发布件） | **20,359,048 B** | **32EEFD071F3F2333A020217A09147453F72255190D5AAA6D2DBC28AEA559ADC9** |
- **发布动作**：用户终端 `check-pages-allowlist`（白名单 `branch:main` + `tag:v*` 通过）→ `git tag v0.2.2` + `git push origin v0.2.2` → `gradlew assembleRelease` → `gh release create`（notes = `docs/release-notes-v0.2.2.md`）。
  - tag 侧 CI：`tests` run **48979085765 success**；`deploy-pages` run **48979085799 success**（2026-12-12 13:20:30 GMT 部署完成）
  - main 侧 CI：`tests` run **48978910075 success**
  - 线上回读：`verify-release-online` **绿** —— 402,344 B / `7957BB14…`，页脚 `doc2md v0.2.2`
- **云端 CI 出包（卡 098 通道 · 2026-12-13 首次实跑）**：`workflow_dispatch` on main → run **49001012219**（attempt 1，**68s**，17/17 success）。
  - APK 本体：**20,359,372 B / `CDC35881201B28696B044C81CC88FDB2035B0D542A345D37E35DC06105A27D19`**
  - artifact zip：`doc2md-v0.2.2-vc202-release-apk` **19,054,405 B** / SHA-256 `ec6926d69d2c7e1edb509928857d3344243e01e72f00acf51dde8a76247747a5`（CI 内已算 `SHA256SUMS.txt`）
  - **证书 SHA-256 指纹（只指纹，不打 DN）**：`66c8bd4f62602f0114abfa839bb8b205044aeaf89f350c6b01aa0e75ba58703c` —— 与本机构建件（20,359,048 B / `32EEFD07…`）**同一把签名密钥**；两者字节差 324 B 来自构建环境（zip 时间戳/压缩），**内容同源**：包内 `index.html` 均为 402,344 B / `7957BB14…`
  - ⚠️ artifact 只是构建产物，**不自动建 Release**（A5 口径未变，Release 仍由维护者建）
- **真机**（V2573A / Android 16，执行线自验，2026-12-12 21:56）：
  - 安装 `app-release.apk` **Success**；`dumpsys package` 读到 **versionName=0.2.2 / versionCode=202**
  - 「设置 › 反馈与关于 › 版本」显示 **`doc2md v0.2.2`**（截图为证）
  - 转换冒烟：选 `crlf.txt`（32 B）→ 结果卡 **TEXT · 32 B · 62 ms**，新结果卡样式（星位刻度盘 / 底部渐变遮罩）正常
  - ⚠️ 未做的：① A14「预览零外发」TCP 复核 ② 观察期五项（触屏/字号/触觉/启动页/TalkBack）——留给观察期，不在安装当次下结论
- **观察期**：起点 = **线上真正上线时刻**（非 Release 创建时刻）。只观察 087–095 改动面：① 触屏点按无残留高亮 / 双击不缩放 ② 1.5×/2.0× 文字不裁 ③ 触觉开关有效 ④ 启动页对比与清晰度 ⑤ TalkBack 朗读。结束条件取先到：覆盖 / 反馈 / 到期（最长 3 天）。⛔ 不写「观察期通过，无问题」。
- **备注**：
  - `BASELINE.json` 的 `released` / `online` **仍指 v0.2.1** —— 本 PR 不动基线数字；tag 打上并按 §2 推送后再回写（`baseline-check` 从 tag blob 现算，提前改会红）。
  - **发布过程中修掉一个产物缺陷**：首次上传的 `app-release.apk` 为 **66,091,772 B** —— 卡 085 遗留的 `android/app/src/main/jniLibs/` 与 `assets/ocr/`（共 46,532,571 B）虽被 `.gitignore` 忽略，**仍被 Gradle 打进包**。处置：把两个目录移出源树（归档到私档）→ 重新构建得 **20,359,048 B**，两道 apk 守卫重跑 PASS，`gh release delete-asset` + `upload` 替换附件（当前 Release 附件 = 20,359,048 B / `32EEFD07…`）。⛔ 待办：把「构建前确认这两个目录不存在」写进 `RELEASE-CHECKLIST`（防再犯）。
  - 版本口径：`versionCode = major*10000 + minor*100 + patch` ⇒ 0.2.2 = **202**；tag 不移动、不重建。

## v0.2.1 · 2026-10-21（**卡 058 R2 二轮复验退回重修**：结构预算 / 单行切段 / 引用定义跨段）

- **来源**：PR **#75**（MERGED 2026-10-20T18:08:38Z）→ squash **24be27f0c7336536741c4ab918a8ff000e879a70** / tag **v0.2.1**（同一提交，远端一致）
- **本版内容**：
  - **F1**：字符 256 KB 之外增加**结构预算**（块 900 / 表格行 240 / 内联标记 12000，自定实测校准）；无换行按内联标记强制切；单张图片/链接（data URI）为原子块不切；Z7-7 改 **冷启单次**测量。
  - **F2**：全量预扫 `[label]: url` 引用定义（跳过围栏）并注入各段；列表/表格切分给 UI 限制说明。
  - 新增契约 **A17**（冷启单次四类夹具）/ **A18**（引用定义跨段等价）/ **A19**（单行大文档续渲染）。
  - 先搜后做：CommonMark 0.31.2 引用定义规则（adopt）；Streamdown 流式分块（borrow 思路、未引入依赖）；marked Lexer（borrow 概念）。
- **测试结果**：
  - 契约（本机）：**371 / 369 / 0 / 2**（TAP `v021-release-local.tap`）
  - 契约（CI 口径）：**368 / 365 / 0 / 3**（TAP `v021-release-ci.tap`）
  - PWA **48/48**；lint **0/0**；metrics 33 文件 / **838 函数** / 超限 **0** / 重复率 **0.2%**
  - baseline **5/5**；两口径 TAP 对账 PASS；`gen-handoff --check` 通过
  - APK：**20,287,612 B / `D0E705FD0528E9D85E6F2121A969A1B6F339A6E17127E7A2E5593F98C38DA44F`**（apk-version-check 0.2.1/201、apk-artifact-check 包内 index 同源，两道 PASS）
  - 真机（V2573A / Android 16，执行线自验）：安装 Success、关于页 `doc2md v0.2.1`、A14 预览 **0 条 TCP 连接**。
- **冷启单次实测**：结构化 1MB 120–152ms · 表格密集 1MB ~30ms · 34 万小段落 1MB ~50ms · 960KB 单行 ~103–112ms（Z7-7 1MB/4MB ~101–160ms）。
- **产物 SHA256**：
  | 文件 | 大小 | SHA256（完整） |
  |---|---|---|
  | index.html | **207,889 B** | **1B5FE07CB91746D0040C05C1AB593EF00E89A1A08A0DFD17E099729452823EFB** |
  | app-release.apk | **20,287,612 B** | **D0E705FD0528E9D85E6F2121A969A1B6F339A6E17127E7A2E5593F98C38DA44F** |
  | manifest.json | 730 B | D5B46A975B60640318252A39D4C83D2766A62E9A3E907E182945C7C89B858E98 |
  | sw.js | 4,360 B | EE228105585733A186A0B848264E57FDFA9782DEF51E597A34BBA340C0C00FEA |
- **发布动作**：私档工具 `发布流程.ps1` → PR #75 → CI（PR run 39471839775，**2m5s success**）→ squash 合并 → main 同步；用户终端 `git tag v0.2.1` + push。Pages **deploy-pages run 39472237117 success**；线上 `verify-release-online` **绿**：**207,889 B / `1B5FE07C…`**，页脚 `doc2md v0.2.1`，Last-Modified **Tue, 20 Oct 2026 18:09:26 GMT**。
- **tag 侧 CI**：`tests` run **39472237106 success**；main push run **39472179478 success**。
- **观察期**：v0.2.0 观察期继续；v0.2.1 起重点观察「冷启首屏（四类夹具）· 单行续渲染 · 引用定义跨段 · 列表/表格切分提示 · A14 零外发回归」。版本标注：测线上 = 可关闭；测 main 未发版只作参考。
- **已知限制**：超大单表在行边界切开、列表编号未续接（仅 UI 提示）；单围栏超预算仍不切；A12 仍为**自验，独立验收待做**。
- **备注**：`BASELINE.json` 的 released/online 已回写 v0.2.1（本 PR）；tag 不移动、不重建（baseline-check 从 tag blob 现算）。

## v0.2.0 · 2026-10-21（**卡 058 退回重修收口**：R1 预览零外发（安全修复） + R2 分段渲染 / 4 MB 口径（行为变更） + R2.1 对齐裁决）

- **来源**：PR **#72**（MERGED 2026-10-20T17:24:21Z）→ squash **0631c9a50515a4973928ad3bf1c70e693b390dd1** / tag **v0.2.0**（同一提交，远端 tag SHA 一致）
- **本版内容**：
  - **R1 安全修复（零外发）**：禁 `video/audio/source/track/picture`；`img` 删 `srcset/sizes`；`input` 只留 checkbox；sanitize 后增加属性语义总闸 —— 7 类媒体载体不再把外域 URL 带进预览 DOM。
  - **R2 行为变更（分段渲染）**：首段 **256 KB 文本**（base64 不计）+「继续渲染（剩余约 X KB）」，完成显示「已全部渲染」；块按空行切、不切代码围栏/表格；**4 MB 原始总上限保留**（超出明示截断）；单图 ≤2 MB 不变。
  - **R2.1 对齐裁决**：恢复 4 MB 总上限、剩余量按钮文案、完成态「已全部渲染」；补 >4 MB 截断断言。
- **测试结果**：
  - 契约（本机）：`npm test` → **368 / 366 / 0 / 2**（TAP `v020-local-20261021.tap`）
  - 契约（CI 口径）：**365 / 362 / 0 / 3**（TAP `v020-ci-20261021.tap`）
  - PWA：**48/48**；lint：**0 error / 0 warning**；metrics：33 文件 / **828 函数** / 超限 **0** / 重复率 **0.2%**
  - baseline：**5/5**；两口径 TAP 对账 PASS；`gen-handoff-baseline --check` 通过
  - APK：**20,286,652 B / `1751F195C89750C3A4347E6BE60851953D449A6BF2E2FCA456144810401FDFE4`**（apk-version-check 0.2.0/200、apk-artifact-check 包内 index 同源，两道 PASS）
  - 真机（V2573A / Android 16，**执行线自验**）：A14 七类零外发「旧版 14 条 TCP 连接 → 新版 0 条」；R2.1「继续渲染 / 已全部渲染」实测；0.2.0 安装后关于页显示 `doc2md v0.2.0`。
- **产物 SHA256**：
  | 文件 | 大小 | SHA256（完整） |
  |---|---|---|
  | index.html | **204,598 B** | **63C608B6FBEA9EDE961F92F1C8097C3AD3A40D2E783CA50CD86A210E4E2A9349** |
  | app-release.apk | **20,286,652 B** | **1751F195C89750C3A4347E6BE60851953D449A6BF2E2FCA456144810401FDFE4** |
  | manifest.json | 730 B | D5B46A975B60640318252A39D4C83D2766A62E9A3E907E182945C7C89B858E98 |
  | sw.js | 4,360 B | EE228105585733A186A0B848264E57FDFA9782DEF51E597A34BBA340C0C00FEA |
- **发布动作**：私档工具 `发布流程.ps1` 完成 push → PR #72 → CI（PR run 39465386131，**2m27s success**）→ squash 合并 → main 同步；随后用户终端 `git tag v0.2.0` + `git push origin v0.2.0`。Pages **deploy-pages run 39465844738 success**；线上 `verify-release-online` **绿**：**204,598 B / `63C608B6…`**，页脚 `doc2md v0.2.0`，Last-Modified **Tue, 20 Oct 2026 17:25:06 GMT**。
- **tag 侧 CI**：`tests` run **39465844674 success** —— PR #68 修的 tag 隐私门禁基线（before 全零 ⇒ HEAD~1）在本版 tag 上**首次真跑通过**（v0.1.12 的历史 tag run 39140875954 红为已知旧问题）。main push run 39465791986 success。
- **观察期**：**2026-10-21 起**（信息驱动，不是等时间）；重点观察面见 `docs/release-notes-v0.2.0.md`「观察期口径」——大文件首屏/续渲染、4 MB 截断、媒体零外发、短文档回归、移动视口、复制/下载完整性。版本标注：测线上 = 可关闭本版观察期；测 main 未发版只作参考。
- **已知问题**：A12 为**自验**（headless + 真机抽查 + A15 两档测量），**独立验收待做**；4 MB 以上预览为明示截断（设计）；逐字排版 PDF 的拉丁字母/数字空格问题为历史已知，非本版引入。
- **备注**：`BASELINE.json` 的 released/online 已回写 v0.2.0（本 PR）；tag 不移动、不重建（baseline-check 从 tag blob 现算）。

## v0.1.12 · 2026-10-18（**卡 058 R1–R3**：Markdown 预览 + 紧凑结果列表 + 紧凑选择卡）

- **来源**：PR **#67**（MERGED 2026-10-18T15:30:54Z）→ squash **3c6e1056de9daf3d71017190d6fa3c2306737d4f** / tag **v0.1.12**（同一提交，远端 tag SHA 一致）
- **本版内容**：
  - **R1 全屏查看器**：结果行点开全屏；预览 / 原文切换；原文为只读 textarea 并撑满全屏。
  - **R2 紧凑结果列表**：90px/行；文件名、类型、大小、耗时、状态；搜索；单选/全选/取消/半选；三点菜单（查看/复制/zip 下载/内嵌下载）；选择驱动底部批量条（复制按文件名分段，保存只处理成功行）；失败行无菜单、选择框禁用。
  - **R3 紧凑选择卡**：空态 107px、有结果自动收紧 92px；保留格式、50MB、本地处理提示；点击与桌面拖放接线不变。
- **测试结果**：
  - 契约（本机）：npm test → **361 / 359 / 0 / 2**（skip = 第三方 real-cid-paper / 组 Y 夹具口径见 BASELINE）
  - 契约（CI 口径）：**358 / 355 / 0 / 3**
  - PWA：48/48
  - lint：0 error / 0 warning；metrics：33 文件 / 806 函数 / 超限 0 / 重复率 0.2%
  - baseline：5/5；两口径 TAP 对账 PASS
  - APK：20,284,588 B / 48ACB6B0C1BFC2BDC93C891E554AE386ACF7021AC287AF46EDB8ED5194D7F57D（两道守卫 PASS；包内 index 同源）
- **产物 SHA256**：
  | 文件 | 大小 | SHA256（完整） |
  |---|---|---|
  | index.html | **196,090 B** | **68B539A9FA19EFF178200E827115A5450903B467E507832FF9ABF99247001278** |
  | manifest.json | 730 B | D5B46A975B60640318252A39D4C83D2766A62E9A3E907E182945C7C89B858E98 |
  | sw.js | 4,360 B | （见仓库文件） |
- **发布动作**：私档工具 发布流程.ps1 完成 push → PR #67 → CI → squash 合并 → main 同步；随后 git tag v0.1.12 + git push origin v0.1.12（用户终端）。Pages run **39140875937 success**（28s）；线上 verify-release-online 绿（196,090 B / 68B539A9…）。
- **观察期**：开始 2026-10-18 → 复盘 ≥2026-10-21（重点：100 文件列表、批量复制/保存、紧凑选择卡；手机原生选择器与桌面拖放）。
- **已知问题（非本版产品面）**：tag push 的 tests run **39140875954** 红在 Privacy gate —— tag 事件 github.event.before 全零，回退 merge-base origin/main HEAD = HEAD ⇒ 空范围 fail-closed；PR/main checks 绿、Pages/线上不受影响。修复方向 = tag 事件取 HEAD~1；另开 CI PR。
- **备注**：BASELINE.json 的 released/online 已回写 v0.1.12（本版 tag / 线上实测）；tag 不移动、不重建（baseline-check 从 tag blob 现算）。

## v0.1.11 · 2026-10-09（**发版锚点批**：把 tag 与产物对齐 —— 治 `v0.1.10`「tag 里没有 APK 线改动」）

- **版本号说明**：⭐ **四处同步**（照 v0.1.10 先例 · `RELEASE-CHECKLIST.md` §2 口径）：`package.json` **0.1.10 → 0.1.11** · `package-lock.json` **L3/L9 两处**（⭐ 用 `npm version 0.1.11 --no-git-tag-version` 一次改对 ✓）· `src/template.html` 页脚 `doc2md v0.1.10` → `doc2md v0.1.11` · **产物 `index.html` 重建**（`npm run build` ✓）。
  > ⚠️ **为什么必须多处一起改**：版本串**硬编码在 `src/template.html`**，而 **`tools/build.mjs` 完全不读 `package.json`**（实测：对 `package.json` / `version` **零命中**）⇒ 只改 `package.json` 会发出一个**页脚仍写 `v0.1.10`** 的产物；而 **`deploy-pages.yml` L12 只在 tag 推送时部署**（`tags: ['v*']`）⇒ **线上会挂一个自称旧版本的发版** ✗。
  > ⚠️⭐ **且它能骗过所有机械门禁**：契约**组 T** 判「哈希产物 → 现场重建 → 再哈希 → 相等」⇒ 只改 `package.json` 时重建产物与磁盘**一致** ⇒ **组 T 保持绿** ⇒ **CI 全绿而产物自报旧版本** ✗。另：`tools/verify-release-online.mjs` **L62** 会从线上产物里抽页脚版本串 ⇒ 版本串错 ⇒ **发版核对工具读到错版本** ✗。
  > ⭐ **卡面修订留痕（2026-10-09 · 由执行线停工报告驱动 —— 同型第二次）**：卡 050 初版 inScope 只写「改 `package.json`」且 outOfScope 禁改 `src/` ⇒ **照字面做会发出自报版本号错误的产物**（与卡 040 **同一个错** ✗ —— 当时的结论**已写死在本文件 L326 与 `RELEASE-CHECKLIST §2`**）。执行线**停手报告**（**10 条可复算证据**：`package-lock.json` L3/L9 · 模板 L134 · 产物 L134 · `build.mjs` 零命中 · checklist §2 原文 · 本文件 L319–L321 · 组 T 会放行 · `verify-release-online.mjs` L62 · `deploy-pages.yml` L12 · `check-pages-allowlist` 步缺失）⇒ **调度线修订**：inScope 由 4 项扩为 **8 项**、outOfScope 放开模板页脚、acceptance 增 **`A1b`/`A7b`/`A9`**、交接单补两步 ✓。
- **发版动因（`B039`）**：已发布的 **`v0.1.10`**（`c5e640d` · 2026-10-05）**不含 APK 线任何改动** —— 该 tag 里 `build.gradle` **无 `doc2mdHasKeystore` / 无 `signingConfigs`**、`strings.xml` 的**应用名仍是 `doc2md`**；而挂在该 release 下的 APK 是 **10-09 的代码**构建的 ⇒ ⚠️ **tag 与产物不是同一份代码**（F-Droid 按 tag 构建 ⇒ 会构建出**旧应用名** ✗，而应用名一致性是商店/软著红线）。本版 = 用户 2026-10-09 拍板「**甲：打新 tag**」的锚点 ✓。
  > ⛔ **不动 `v0.1.10`**：除「已发布 tag 不该动」通例外，本仓还有硬理由 —— **`tools/baseline-check.mjs` 从 tag blob 现算产物基线** ⇒ **移动 tag 会直接打坏产物守卫** ✗✗。
- **本版内容**（`v0.1.10..HEAD` = **15 提交**；两条线并行）：
  - **APK/Android 线（本版主题）**：
    - ⭐ **`4e5f723`（卡 048）`versionCode` 由 `package.json.version` 推导**（`major*10000 + minor*100 + patch`；同文件 L38/L43 **两道 `throw`**：非 `x.y.z` / 任一段 > 99 都**报错而非静默**）⇒ `package.json` 成为**数字唯一真相源**；并 **应用名改「文转MD助手」**（`strings.xml` 三处四行）。
    - ⭐ **`af873be`（卡 049）release 两模式签名** —— 有 `keystore.properties` 则**真签名**／**缺则仍能构建**（⇒ F-Droid 用自己的密钥也能复现 ✓）+ **启用 `android/.gitignore` 的密钥类规则**（原先三行是**注释状态** ✗）+ `RELEASE-CHECKLIST` 补 release 步骤。⚠️ 密钥**路径本身**也按秘密对待（模板里只出现**键名**，值由用户填 ✓）。
    - ⭐ **`ecc2b05` v6 应用图标**（折面 **M** · 蓝紫弥散渐变 + 右侧色散重影）—— **16 件 PNG 覆盖 + 5 件背景新增 + 2 份自适应 XML 背景改 `@mipmap`**。
  - **网页线**：
    - ⭐ **`0d6741a`（卡 045）文本通道三处更正** —— `A.3` **PDF 非 BMP 保住** · `A.4` **xlsx `<rPh>` 注音不进正文** · `A7.4` **OLE2 分型**（`meta.ole2Subtype` 五取值）。
    - **`5b5dff5`（卡 044）保存落点改 `Download/WenZhuanMD/` + 一键全部保存**（两分支共用一个目录名常量 ✓）。
    - **`bfd66fd`（卡 042）导出缺图不再静默**（收失败项 → 卡片内 `.warnings` + 状态栏；**产物字节零变化** ✓）。
    - **`a2d211a`（卡 043）AI 模块设计与生命周期**（只设计不实现）。
  - **文档/契约线**：**`54157f5`（卡 046）契约登记**（`meta.ole2Subtype` 五取值 + 契约组 **T45** 十条）+ `HANDOFF §8` 三处漂移更正；**`08bd193`（顺手档）`HANDOFF §5`** 补「**原生命令失败不会自动停**」命令坑（PS 7.6.6 实测 ⇒ 有副作用处必须显式判 `LASTEXITCODE`）。
- **测试结果（2026-10-09 现场跑，⚠️ 不抄上一版）**：
  - **构建**：`npm run build` ⇒ **exit 0**（`index.html` 143,605 chars）
  - **lint**：`npm run lint` ⇒ **exit 0**（eslint 0 错 0 警）
  - **metrics**：`npm run metrics` ⇒ **exit 0** · **文件 32 / 函数 690 / 超限 0** · **重复率 0.2%**（阈值 <5%）
    > ⚠️ 本步**会重写 `docs/CODE-METRICS.md`** ⇒ 改动面因此多一个**工具生成的副产物**（已在回执登记 ✓；计数与上版一致，仅生成信息变化）。
  - **契约（本机口径，TAP 摘要）**：`npm test` ⇒ **exit 0** · **328 tests / 326 pass / 0 fail / 2 skip**（skip = `real-cid-paper` 第三方样例不入库）
  - **守卫**：`node tools/baseline-check.mjs` ⇒ **exit 0**（**5 项全 ok**）· `node tools/gen-handoff-baseline.mjs` ⇒ **无变化**（生成块 SHA256 `006844F8…`）· `node tools/apk-version-check.mjs`（**release + debug 两路**）⇒ **PASS**（`versionCode=111 == f(0.1.11)` · **R2-b `111 > 110`**，上一个 tag = **`v0.1.10`**）· `node tools/check-pages-allowlist.mjs` ⇒ **✅ 通过**（`["branch:main","tag:v*"]`）
  - **APK**：`gradlew assembleRelease assembleDebug`（⭐ 前置：**`JAVA_HOME` ≥ 21** + **先 `gradlew --stop`** —— 2026-10-09 实测：本机默认 `JAVA_HOME=jdk-17` 而 Capacitor 要 21 ⇒ 报「无效的源发行版：21」✗）⇒ **BUILD SUCCESSFUL in 21s** · `apksigner verify --verbose` ⇒ **`Verifies`** / **v2 scheme true** / **Number of signers: 1** · `aapt2 dump badging` ⇒ `versionCode='111'` · `versionName='0.1.11'` · **`application-label:'文转MD助手'`**
- **产物 SHA256**（本机回读实测）：
  | 文件 | 大小 | SHA256（完整） |
  |---|---|---|
  | `index.html`（**本版**） | **144,738 B** | `2E3F9FE0C7C79C572B6E8EE247C4920BC325CDDD6584FD42FF42266DBE524621` |
  | `index.html`（**线上现值** = v0.1.10 产物） | 137,867 B | `4C083197209C508F353002818A7484CDB1157FBA59509AC05693331F600904D2` |
  | `app-release.apk`（⛔ 不入库） | **17,456,945 B** | `9C8439B036120B2A19438D8C0C5D702E0163893E6DFFDD7FE9D0099F59F5BAFC` |
  > ⚠️ 本版与上版 `index.html` **字节数完全相同**（144,738 = 144,738 —— 因为 `0.1.10` → `0.1.11` **等长**）⇒ 正是本仓那句「**页脚串等长 ⇒ 字节数不变而哈希必变**」⇒ **一律以 SHA256 为准** ✓。
  > ⭐ 线上现值核对（2026-10-09 实测）：`node tools/verify-release-online.mjs --expect 4C08…` ⇒ **✅ 绿** —— 线上 **137,867 B / `4C08…`**、页脚 `["doc2md v0.1.10"]`、`Last-Modified: 2026-10-04`。
- **基线（`docs/BASELINE.json`）本卡【不动】—— 附理由**：该文件 `released` 节点口径 = 「**tag 指向提交**的 `index.html` blob」，`tools/baseline-check.mjs` 用 **`git rev-parse refs/tags/<tag>` 现算**比对 ⇒ 在 `v0.1.11` tag **尚不存在**时改它 ⇒ **守卫必红** ✗。⇒ **待用户打完 tag 后**再更新 `released`（`version` / `tag` / `tag_sha` / 字节 / `SHA256`）✓ —— 先例：`v0.1.10` 当时也未更新该节点 ✓。
- **⚠️ 发布顺序（写死 · ⑤⑥⑧ 由用户终端执行）**：① bump + 模板页脚 + 重建产物 + 发版件（**执行线已完成**）→ ② 提交 → ③ **推 `main`** → ④ ⭐ **推 tag 之前**先跑 `node tools/check-pages-allowlist.mjs`（期望 ✅ 通过 —— **2026-10-05 事故：漏这步 ⇒ 线上冻结 19 天 11 小时**）→ ⑤ 在 **bump 那个提交**上打 `v0.1.11` → ⑥ 推 tag（⇒ **Pages 部署** + F-Droid 可复现构建）→ ⑦ `gh release create v0.1.11 <apk> --title "v0.1.11" --notes-file docs/release-notes-v0.1.11.md`（⭐ 把 **SHA256** 贴进说明）→ ⑧ 部署完成后 `node tools/verify-release-online.mjs --expect <本版 SHA256>` ⇒ 期望 ✅ 绿。

## v0.1.10 · 2026-10-05（大文件批：XLSX **流式化** + 解析前预检提示 + 批量失败隔离 —— 治「大文件把页面卡死」）

- **版本号说明**：⭐ **四处同步**（按 `RELEASE-CHECKLIST.md` L39–41 口径）：`package.json` **0.1.9 → 0.1.10** · `package-lock.json` **L3/L9 两处** · `src/template.html` 页脚 `doc2md v0.1.9` → `doc2md v0.1.10` · **产物 `index.html` 重建**。
  > ⚠️ **为什么必须四处一起改**：**版本串硬编码在 `src/template.html`**，而 **`tools/build.mjs` 完全不读 `package.json`**（流程 = `esbuild bundle src/app.js` → 读模板 → 替换标记 → 写产物）⇒ **只改 `package.json` 会发出一个页脚仍写 `v0.1.9` 的产物**。
  > ⚠️⭐ **且它能骗过所有机械门禁**：契约**组 T** 的判定是「哈希产物 → 现场重建 → 再哈希 → 须相等」—— 只改 `package.json` 时重建产物与磁盘**一致** ⇒ **组 T 保持绿** ⇒ **CI 全绿而产物仍自称 v0.1.9**。这正是「**看起来像成功**」的那种失败（本卡出卡时踩过一次，由执行线停工报告驱动修订，见下「发版动因」末）。
- **发版动因（产品级事实）**：
  - ① 线上停在 **v0.1.9（2026-09-16 构建）**，而 `main` **领先 181 个提交**，含**流式化**这种大改造 ⇒ ⭐ **用户实测到的「网页卡死」其实是旧构建**（手机侧 2026-10-03 取证：`deploy-pages` 改成「仅 tag 触发」后，**从未上线过**）。
  - ② 另一条路（手动 `workflow_dispatch` 部署）**被否** —— ⛔ 它会**破「线上 == 发布物」这条不变量**（而那正是用户 2026-09-16 拍板改配置要保的东西）。
  - ③ **版本号 = `0.1.10`**（用户拍板）：backlog 里「v0.2 已拍板」的条目（U1 zip 下载等）**还没做** ⇒ **把 `0.2.0` 留给它们**。
  - ⚠️ **卡面修订留痕（2026-10-05，由执行线停工报告驱动）**：卡 040 初版的 `I1` 只写「改 `package.json`」且 `N3` 禁改 `src/**`/`index.html` ⇒ **照字面做会发出自报版本号错误的产物**。执行线停手报告（**六条可复算证据**：`build.mjs` 44 行不读 package.json · 版本串硬编码在模板 · `RELEASE-CHECKLIST.md` L39–41 要求更多 · `v0.1.9` 提交 `e49e061` 实改 10 文件 · lock 两处 · 组 T 会放行）⇒ **调度线修订为「四处同步 + 重建产物」并新增 `A1b`（改动面与先例相称）**。
- **本版内容（提交链，`v0.1.9..HEAD` = 181 提交；下列为**用户可感**的实现链）**：
  - ⭐ **`8590fa5` feat(xlsx)：① 流式化** —— 工作表 XML 与 `sharedStrings` **逐块解压 + 增量 `decode({stream:true})` + 跨块续接缓冲**（`textPuller.pending`）；新增 metrics 相关埋点。峰值内存 **O(文件) → O(窗口)**。
  - ⭐ **`8adecf4` feat(xlsx,convert,ui)：② 撤 sharedStrings 4 MB 护栏 + A9 预检 + A10 提示/双让帧** —— 预检**只读 ZIP 中央目录**按**解压后规模**估（≥32 MB 触发）；提示条**先画出来**再解析。
  - ⭐ **`413ba3b` feat(R9-1)：批量失败隔离** —— `readAndSniff` 读文件/嗅探失败**不再抛** + `processOne` **逐文件隔离** + 状态栏**成败计数** + `safeHandleFiles` 两入口兜底。
  - **`be3e2be` feat(truncation)：截断提示写进产出** —— 仅截断时在产物首行插 HTML 注释（含截断原文位置）。
  - **`8a440c2` feat(005)：回退路径降级不再静默 + 回退不再丢 sheet 名。**
  - **`150f726` fix(006)：图片 `alt` 的连续空白压成单空格**（docx + html2md 两条入口）⇒ `![alt](src)` 不再跨行。
  - **`176ec84` fix(007)：xlsx 数值长尾在渲染层按 15 位有效数字显示**（`34.200000000000003` → `34.2`；**真精度一律不截**）。
  - **`96e9338` / `e1c145a` / `87e3950` / `3e9864a`（卡 010/011）：保存环节** —— 接原生（APK 内 `.md` 真正落地，**Web 侧 feature-detect**）/ 不再静默 / 成功有回话 / 反馈落**当前视口内**。
  - **`c5f11a1` refactor(pdf)**：文本空间→用户空间缩放折算抽为单一来源（**行为零变更**，函数级 0 差异 + 负对照 2 差异）。
  - **工具/守卫线（用户无感）**：`docs/BASELINE.json` 数字唯一真相源 + `tools/baseline-check.mjs` · 契约数 CI 自动对账 · 部署 smoke 加固 · 交付面依赖体检 · CI 步序守卫。
  - **APK/Android 线（与本网页版无关）**：Capacitor 工程入仓 · 权限面登记（G2）· FileProvider 删除 · APK 版本号与产品对齐（G3）。
- **测试结果（2026-10-05 现场跑，⚠️ **不抄上一版**）**：
  - **lint**：`npm run lint` ⇒ **exit 0**（eslint 0 错 0 警，6 s）
  - **metrics**：`npm run metrics` ⇒ **exit 0** · **文件 30 / 函数 656 / 超限 0** · **重复率 0.2%**（阈值 <5%）
    > ⚠️ 与 v0.1.9 节的「17 文件 / 361 函数 / 0.5%」差异大 —— 因为此后**新增了大量 `tools/*.mjs` 守卫**（口径未变：只度量 `src/` + `tools/`）。⚠️ 本步**会重写 `docs/CODE-METRICS.md`**，属**本卡明示允许的写盘动作**（卡面 N6）。
  - **契约（本机口径，TAP 摘要）**：`npm test` ⇒ **exit 0** · **317 tests / 315 pass / 0 fail / 2 skip** · 87.4 s（skip = `real-cid-paper` 第三方样例不入库）
  - **PWA**：`node tests/pwa-audit.mjs` ⇒ **exit 0** · **48 通过 / 0 失败**（含 11 项对比度实测）
  - **OCR**：`npm run verify:ocr` ⇒ **exit 0** · worker 就绪 196 ms · 输出 `HELLO DOC2MD 2026` · confidence **93** · 令牌 **3/3** 命中
  - **守卫**：`node tools/gen-handoff-baseline.mjs --check` **exit 0** · `node tools/ci-step-guard-check.mjs` **exit 0** · `node tools/baseline-check.mjs` **exit 0**（5 项全 ok）
- **产物 SHA256**（本机回读实测，与磁盘一致）：
  | 文件 | 大小 | SHA256（完整） |
  |---|---|---|
  | `index.html`（**本版**） | **137,867 B** | `4C083197209C508F353002818A7484CDB1157FBA59509AC05693331F600904D2` |
  | `index.html`（线上 v0.1.9） | 121,229 B | `F80E862639708D7C27CCE6C1A3E388298E8ECF01536B6B0F912539BBBE74F04D` |
  | `manifest.json` | 730 B | `D5B46A975B60640318252A39D4C83D2766A62E9A3E907E182945C7C89B858E98` |
  | `sw.js` | 4,253 B | `FAF9771E1009CD83721116E6AD0D61BB15D644FE061B271D3183B04C312C3F85` |
  - ⚠️ **本版产物体积明显变大**（121,229 → 137,867 B，**+13.7%**）—— 新增了流式解析 / 预检 / 失败隔离的实现代码。⚠️ 这与 v0.1.9 那种「页脚串等长 ⇒ 字节数不变、哈希必变」的情况**不同**；**两边一律以 SHA256 为准**。
  - **交付面（磁盘现算，**未改动**）**：`vendor/` **185 文件 / 16,051,845 B** · `langs/` **2 文件 / 7,670,131 B** · `icons/` **4 文件 / 10,014 B**。
    ⭐ 实测 `git diff --stat v0.1.9..HEAD -- vendor langs icons` **零输出** ⇒ 按清单 **`CACHE_NAME` 不需 bump**，保持 **`doc2md-sw-v4`**。
- **发布动作**（**待用户执行**；⛔ AI 只准备到可执行）：
  ```bash
  git push origin main                # ① 推本提交（发布准备）
  git tag v0.1.10                     # ② 先 commit 后 tag（顺序反了 tag 指错提交）
  git push origin v0.1.10             # ③ 单独推 tag（⛔ 禁用 --tags，会带历史脏 tag）
  # ④ GitHub Release：**网页发布**（从下拉**选中已存在的 tag** v0.1.10；
  #    说明粘贴 docs/release-notes-v0.1.10.md 全文 —— 别用累积的 docs/RELEASE.md）
  # dry-run（正式执行前）
  git push --dry-run origin main
  git push --dry-run origin v0.1.10
  ```
  > ⭐ **本次推 tag 会首次触发「仅 tag 部署」**（`deploy-pages.yml` 的 `on.push.tags: ['v*']`，契约组 **H15** 守卫）⇒ ⭐ **这将第一次让「线上 == 发布物」成为可核对的不变量**（v0.1.9 那次是 push main 触发部署造成的漂移，见上一节的「发布后漂移登记」）。
  > ⛔ **本句【实测被推翻】，已作废**（2026-10-05 卡 041 更正；按本仓纪律「**只更正、不抹掉**」，原句保留于上行）：
  > **实测**：推 tag **确实触发了** `deploy-pages`（run `37219173252`），但它 **3 秒失败** ——
  > `Tag "v0.1.10" is not allowed to deploy to github-pages due to environment protection rules.`
  > ⚠️ **根因**：「能不能部署」由【**两处**】共同决定 —— ① workflow 触发条件 ② `github-pages` 环境的**部署白名单**。
  > 本句只核了 ①（`on.push.tags`），**没核 ②**（白名单当时只有 `branch main`）⇒ **"会触发"成立，但"会部署成功"不成立**。
  > ⇒ ⭐ **线上并未如本句所预期地更新**，而是继续冻结（详见下「首轮部署失败与处置」）。**"线上 == 发布物"最终成立，是在白名单补了 `tag v*` 之后** —— ⛔ 不是本句所述的原因。
- **观察期**（⭐ 按 `RELEASE-CHECKLIST.md` **§5（2026-09-19 改造）条件触发口径**，**不是固定天数**）：
  - **分级**：本版含**行为变更**（流式解析 / 预检提示 / 批量失败隔离 / 渲染归一）⇒ ⭐ **走观察期**（非"纯文档/纯 CI"那类免观察）。
  - **结束方式（取先到，须在记录里写明是哪一种）**：`覆盖结束`（本版改动面被真实使用覆盖 ≥1 次，写清"改了什么 → 用什么验证的"）· `反馈结束`（≥1 条**外部**真实反馈）· `到期结束（零反馈）`（**最长 3 天**，即 **2026-10-08** 前）。
    > ⚠️ **`到期结束（零反馈）` = 以「无信息」通过，不是「无问题」通过** —— 两者必须分开写，⛔ **禁止**写成"观察期通过，无问题"。
  - ⭐ **只观察本版改过的东西**（⛔ 不观察 OCR、不观察未动的通道）：① **大 XLSX 的峰值内存与是否被 SIGKILL**（本版核心改动面）② **解析前提示条是否在解析**开始前**画出**、双让帧是否有效 ③ **多文件批量**时单文件失败是否**不再中断整批**、状态栏成败计数是否正确 ④ **回退路径**是否还会静默降级 / 是否丢 sheet 名 ⑤ **xlsx 数值长尾**显示是否为 15 位有效数字且**真精度未截** ⑥ **图片 alt** 是否还跨行 ⑦ 既有正常文档产出**是否回归**。
  - ⚠️ **版本标注硬要求**：观察期内每次实测/取证**必须标注被测版本** —— 测**线上**（= 已发布产物，`137,867 B / 4C083197…`）⇒ 结论**可用于关闭本版观察期**；测 **`main` HEAD** ⇒ 结论**不得**当本版结论。记录格式：`被测版本 = 线上 <字节> / <SHA256 前16>` 或 `main @ <SHA>`。
  - **并行**：观察期内**默认可继续开工**（提交攒在 `main`），只**不发 tag** —— 线上冻结、main 流动（契约 H15）。
- **隐私 & 版权审查（发布前强制门禁；2026-10-05 本机实测）**：**通过** —— ⭐ **结论落盘于本节**（用户级 `AGENTS.md`：「**没落盘 = 不算审查过**」）。
  - **① 隐私面 · 工具门禁**：`node tools/privacy-gate.mjs --all`（全量体检，只报告口径）⇒ **exit 0，未发现新增敏感内容**；`node tools/privacy-gate.mjs --staged`（暂存区新增行口径）⇒ **exit 0**。
    > ⚠️ 门禁**只判新增行**且**全量口径只报告不拦** ⇒ 它**不能**单独证明历史已干净；本次另按 **A2③** 要求区分【新增命中】与【存量 grandfather】。
  - **② 新增命中**：**0 条** —— 本版新增内容为：版本串（四处）· 产物重建 · Release notes · 本记录节。**本版未新增任何第三方信息**（`vendor/` / `langs/` / `icons/` 实测零改动）。
  - **③ 存量 grandfather（如实列出，⚠️ 不构成本版阻塞）**：本仓历史上已知的「形态命中而非真实命中」类别仍存于既有记录中（如 `noreply` 提交身份的 `@` 形态、SHA256 十六进制子串撞手机号正则、审查记录**行文自身**引用的路径形态、`vendor/` 内 Emscripten 虚拟路径）—— ⚠️ **按本仓纪律只更正不抹掉**，且**本版未新增**其中任何一类。
    > ⚠️ **本卡专属风险已规避**：卡面点名「删除实测值时别把含本机路径/账号的旧值误抄进新内容」—— 本版新增文字**不含任何真实路径值 / 账号 / 设备标识**。
  - **④ 版权 / 许可面**：`LICENSE`（MIT）与 `docs/licenses.md` 在位；**本版未新增任何第三方依赖或资产**（`git diff --stat v0.1.9..HEAD -- vendor langs icons` 零输出，实测）；`package.json` 的 `dependencies` / `devDependencies` **未改**（本卡 N2）。
  - **⑤ 结论**：**通过**（新增命中 0 · 存量 grandfather 已列 · 无新增依赖/素材）。
- **备注**：
  - **本版是「一批功能 + 一次完整证据链」**：流式化（先红后绿 + 组 Y 实测 + Linux 独立验收）· 预检/提示 · 批量失败隔离（组 Z 三红转绿 + 负对照）· 四段门禁现场跑 · 四处版本号同步。
  - ⭐ **方法论沉淀（本卡）**：**「卡面只改 X，但 X 不是唯一真相源」** —— 版本号有**四个家**（`package.json` / `package-lock.json` ×2 / `src/template.html` / 产物 `index.html`）。⚠️ 这正是本仓反复记的「**同一口径多处各存一份 ⇒ 必然漂移**」，这次漂的是**最该有单一源的那个东西**。
    > ⭐ **治本方向（另立卡，⛔ 不在本卡范围）**：**让 `tools/build.mjs` 从 `package.json` 生成页脚版本串** ⇒ 版本号收敛到**一个源**。⚠️ 那是**产品代码改动** ⇒ 本卡**只做同步**，不改机制。
  - ⭐ **另一条同源教训**：**「判据/范围是从"我以为要改什么"写出来的」** —— 与卡 039 的 `A2①`（40% 阈值不可达）**同源**。两次都是**跨节矛盾**（`check-card.py` 自曝查不了）。
  - **未验证项（保留登记）**：① 本版未做 Linux 侧跨平台复跑（按 §8 平台分工，纯发布准备批次**可豁免**，理由 = 本版不改逻辑、只同步版本号与文档；行为变更部分已由既有 Linux 验收覆盖）② `npm version <ver> --no-git-tag-version` **未采用** —— 实测本沙箱里裸 `npm` 不是可执行文件（需 `npm.cmd`），且**手工改三处等价且更可核**（⛔ 不引入未实测的副作用）；三处的改前/改后原文见回执 ③ 观察期结束方式待定（三种之一）。

### ✅ 发布闭环（2026-10-05 01:06–01:11 +08；⚠️ **首轮部署失败 → 已处置**，如实登记）

- **用户终端执行**：`git tag v0.1.10` → `git push origin v0.1.10`（`git push origin main` 报 `Everything up-to-date` —— main 由 PR #37 合并时已推送）。
- **tag 三端逐字一致**：本地 `git rev-parse v0.1.10` = GitHub API `git/ref/tags/v0.1.10` 的 `object.sha` = **`c5e640db7b1d6ba683b2cf2b9ae8de6b7964047f`**；`object.type = commit` ⇒ **lightweight**（与历史 9 个 tag 同型）。
- **Release 页**：<https://github.com/sakuraqqq/doc2md/releases/tag/v0.1.10> · `published_at = 2026-10-04T17:06:32Z`（= **01:06:32 +08**）· draft/prerelease = **false** · **附件 0** · `/releases/latest` → **`v0.1.10`** · **正文 = `docs/release-notes-v0.1.10.md`**（3011 字符）。

#### ⚠️⭐ 首轮部署失败与处置（**本次专属，v0.1.9 及以前从未遇到**）

**症状**：`deploy-pages` run **`37219173252`** 第 1 次尝试 **3 秒失败**，2 个错误：

```
✗ Tag "v0.1.10" is not allowed to deploy to github-pages due to environment protection rules.
✗ 部署被拒绝或不符合其他保护规则。
```

**根因（四条证据互相印证）**：

1. `github-pages` 环境的 **部署白名单只有一条 `branch: main`**（该 environment 创建于 **2026-09-04**，此后白名单未更新）；
2. `deploy-pages.yml` 的触发条件在 **2026-09-16** 由 `push: branches:[main]` 改为 **`push: tags:['v*']`**（用户拍板 ②，目的是恢复「线上 == 发布物」不变量，契约组 **H15** 守卫该口径）；
3. ⚠️ **改动只做了一半** —— **workflow 触发条件改了，environment 白名单没改** ⇒ 从此 **`main` 的 push 不再触发部署**（意图）+ **tag 的 push 触发但被白名单拒**（意外）；
4. ⇒ `deploy-pages` 运行史实证：**最后一次成功是 `2026-09-16T06:05:24Z`（main）**，此后**一次都没成功过**；线上实测 `Last-Modified = Wed, 16 Sep 2026 06:05:40 GMT` 与之逐秒吻合。

**影响（如实评估）**：**线上冻结 19 天 11 小时**（`2026-09-16 14:05:40 +08` → `2026-10-05 01:11:11 +08`），期间线上一直是 **09-16 的 main 构建 `121,406 B / 18EA70E4…`**（页脚仍 `doc2md v0.1.9`）—— ⚠️ **既不是 v0.1.9 发布物，更不是 v0.1.10**。⇒ ⭐ **用户实测的「网页卡死」正是这个旧构建造成的**（流式化是 2026-09-19 才进的 main，**从未上线**）。数据无损失（是"没上线"，不是"上错了"）。

**处置（用户终端执行，2026-10-05 01:09 +08）**：

```powershell
gh api --method POST repos/sakuraqqq/doc2md/environments/github-pages/deployment-branch-policies -f name='v*' -f type='tag'
# ⇒ { "id": 61948164, "name": "v*", "type": "tag" }
gh run rerun 37219173252 --repo sakuraqqq/doc2md
```

**结果**：白名单复核 = **`branch main`（id 59110950）+ `tag v*`（id 61948164）**；run `37219173252` **第 2 次尝试 `success`**（`17:10:47Z` 起 → **`17:11:11Z` 完成**）。

⭐ **补正：本次共发生【两次成功的部署】**（2026-10-05 卡 041 现查运行史补录；⛔ 卡面曾把第二次误记为"重跑成功"的那一次）：

| 次序 | run | 触发方式 | 结果 | 时间（UTC） | 说明 |
|---|---|---|---|---|---|
| 1 | `37219173252` | `push` tag `v0.1.10` | **attempt 1 失败** → **attempt 2 成功** | 失败 `17:05:10Z`（3 秒）· 成功 `17:10:47Z → 17:11:11Z` | ⭐ **解除 19 天冻结的就是这一次**（白名单补 `tag v*` 后重跑）|
| 2 | `37221396974` | **`workflow_dispatch`**（手动触发，ref = tag `v0.1.10`） | **成功** | `17:40:20Z → 17:40:50Z` | 30 分钟后的第二次；⚠️ 因 ref 是 tag 本身 ⇒ **部署的是同一棵发布树**，⛔ **不破「线上 == 发布物」**（若 ref 选 `main` 才会破）|

⇒ ⭐ **两次部署的产物相同**（同一 tag 的树）：线上 `index.html` 实测 **137,867 B / `4C083197209C508F353002818A7484CDB1157FBA59509AC05693331F600904D2`**；
⚠️ 线上当前的 `Last-Modified` = **`Sun, 04 Oct 2026 17:40:45 GMT`**（= 第 2 次的产物，现场实测）。

#### Pages 逐字节复验（**三端一致**）

| 端 | 字节 | SHA256 |
|---|---|---|
| **线上**（`https://sakuraqqq.github.io/doc2md/index.html`，cache-bust 取样） | **137,867** | `4C083197209C508F353002818A7484CDB1157FBA59509AC05693331F600904D2` |
| **本地产物** | **137,867** | 同上 |
| **本记录 §v0.1.10** | 137,867 | 同上 |

⭐ **⇒「线上 == 发布物」这条不变量【第一次真正成立】**（v0.1.9 那次因 push main 触发部署而漂移，见上一节的「发布后漂移登记」）。页脚显示 `doc2md v0.1.10`，可用它确认。

#### ⭐ 沉淀（三条，**建议另立卡** —— ⛔ 执行线不自建卡）

| # | 事项 | 要点 |
|---|---|---|
| **1** | **契约组 H15 补第二半** | 现在**只守 workflow 触发条件**；必须**同时守 `github-pages` 环境的部署白名单含 `tag v*`**。⚠️ **本次实证**：这个不一致**没有任何门禁能发现**（CI 全绿、全部守卫 exit 0，而线上 19 天没更新）|
| **2** | **`RELEASE-CHECKLIST.md` 加一步** | 发布流程里**显式加**「**核 environment 部署白名单**」，且放在 **tag 推送之前**（否则"tag 推了才发现部署不了"会重演）|
| **3** | **发布闭环回读加一项** | 闭环模板必须含「**`deploy-pages` 成功 + 线上哈希 == 发布物**」。⚠️ **本次若做了这步，故障会在 3 分钟内暴露** —— v0.1.9 的闭环（本文件 §306）做了 Pages 复验，v0.1.10 首版只写到"待用户执行"就停了，**这一节即补上的那一环** |

> **方法论**：**同一件事有两处配置（workflow 触发条件 + environment 白名单），只改了一处** ⇒ 两者不一致时**没有门禁能发现**。
> ⚠️ 这与本批其它三例**同源**：① 判据/范围**从"我以为要改什么"写出来**（卡 039 `A2①` · 卡 040 `I1`）② **同一口径多处各存一份 ⇒ 必漂**（版本号四处）③ **写对了但写在没有通道的地方**（重构说明落非公开面）。
> ⇒ 共同点：**"真相"不止一处，而只改了/只看了一处。**

#### 观察期（承接上文「观察期」条，**条件触发口径不变**）

- **起点顺延登记**：观察期**自【真正上线】起算** —— 即 **2026-10-05 01:11 +08**（⛔ 不是 01:06 发布 Release 的时刻，因为那时线上还没更新）。**到期** = **2026-10-08** 前（最长 3 天）。
- ⚠️ **本版观察期的第一优先项**：⭐ **用户亲手复验大 XLSX**（本版核心改动面 = 流式化）—— 这同时是「**覆盖结束**」的判据（"改了什么 → 用什么验证的"）。
- 其余观察面与版本标注要求，见上文「观察期」条，**不重复**。
