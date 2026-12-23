# 格式符合性与回归测试

本表记录文件格式边界和相应的测试。具体断言见 [测试契约](../tests/CONTRACT.md)。

## 2. 对照表（2026-09-10 首轮）

| # | 规范条款（要求） | 期望行为 | 实测 | 判定 |
|---|---|---|---|---|
| S1 | HTML 表格模型 / GFM 表格：各行单元格数可不等，渲染按列对齐 | 列数对齐到最大宽度、短行补空，**不截断** | `xlsxRowsToMd` / `rowsToMd` 均按 `Math.max` 列宽对齐 | ✅ 符合 → **补断言锁死**（防回归） |
| S2 | HTML `<s>` / `<del>` / `<strike>` 语义 = 删除；GFM 删除线扩展 = `~~…~~`；OOXML `w:strike` 语义同 | 输出 `~~内层~~` | 修前：`<s>`→`a struck b`、`<del>`→`a deleted b`、`<strike>`→`a old b`、CSS `text-decoration: line-through`→`a css b`（**均无 `~~`**）；**修后（2026-09-10）**：4 条纯函数快照全中，DOCX `w:strike` 端到端产出 `~~strike~~` | ✅ **已修**（组 S 先红 6/6 失败 → 后绿 6/6 通过；`435af14` 先红 / `1a6c581` 实现 / `2b2a0eb` 产物） |
| S3 | OOXML：`<c r="C2">` 的 `r` 属性 = 单元格引用（列字母 + 行号）；HTML：`colspan` 表示跨列 | 稀疏行按列号补空位；`colspan` 展开 | 修前：① 稀疏行（A2/C2，B2 省略）→ `\| A2 \| C2 \|  \|`（**C2 落到第 2 列**）；② `<td colspan="2">` → `\| wide \| c \|  \|`（**c 挤到第 2 列**）。**修后（2026-09-10）**：① `\| A2 \|  \| C2 \|`（乱序也归位）；② `\| wide \|  \| c \|` | ✅ **已修**（组 S S3-1..S3-5 先红 5/5 失败 → 后绿 5/5；`3c78ba2` 先红 / `5dd4478`+`b9002da` 实现 / `a58b067` 产物） |
| S4 | WHATWG Encoding：字符编码探测不应只依赖文件开头若干字节 | 长文件不因前 4KB 是 ASCII 而整篇误判 | `decodeText` 只取前 **4096 字节**做 `<meta charset>` 扫描与 U+FFFD 计数 | ✅ **已修（2026-09-11）**：全篇判定（UTF-8 `fatal` 快检 + 全篇 U+FFFD 计数）；契约组 S4-1..S4-4；见 §2.3 |
| S5 | OOXML 双删除线 `w:dstrike`（`<w:dstrike/>`）语义同单删除线 = 删除 | 输出 `~~内层~~`（与 S2 同） | **上游库限制**：mammoth 只读 `w:strike`（源码实证 `element.first("w:strike")`），`w:dstrike` 不产出 `<s>` → 这层拿不到标记 | ✅ **已修（2026-09-11）**：docx 预处理把自闭合 `w:dstrike`（`w:val` 非 false/0/off）归一为 `w:strike`，`w:val` 关闭值原样保留，无 dstrike 走零改写快路径（S5 = S2 修复时顺带发现）；见 §2.4 |

**首轮小结**：S2/S3 为**静默**缺陷（不报错、无 warning）——优先级最高；**S2 已修（2026-09-10）、S3 已修（2026-09-10）**；S1 已符合，只需补断言；**S4 / S5 已修（2026-09-11）**（S5 为修 S2 时的顺带发现）。

### 2.1 修复记录（S2，2026-09-10）

- **规范依据**：HTML `<s>` / `<del>` / `<strike>` = 删除语义；GFM 删除线扩展 = `~~…~~`；OOXML `w:strike` 同义。
- **契约先红**（`435af14`）：新增**契约组 S**（S2-1..S2-4 html2md 快照 + S2-5 DOCX 端到端，页内 fflate 造最小 docx）→ 先红实测 **6/6 失败**（`a struck b` vs 期望 `a ~~struck~~ b` 等）。
- **实现**（`1a6c581`）：`src/html2md.js` `FRAG_TAGS` 增 `S`/`DEL`/`STRIKE` → `strikeFrag`（复用 `emphasisFrag` 包 `~~`，空内容不产出片段）。
- **后绿**：组 S **6/6 通过**；全量契约 **159/159 pass / 0 fail**（36.2s，零回归）；产物 `2b2a0eb`（index.html 109,076 B / SHA `5CC3755E…`）。
- **DOCX 路径同源**：mammoth 把 `w:strike` 映射为 `<s>`（源码实证），与 HTML 走同一分支 → 一处修复覆盖两类输入。

### 2.2 修复记录（S3，2026-09-10）

- **设计决定（2026-09-10）**：① XLSX 一律按 `r` 列号归位（乱序也放对列），`r` 缺失才回落文档序；② `colspan` = **内容放首列、其余补空**（GFM 无合并结构，补空保持列位置正确且不重复膨胀）。
- **契约先红**（`3c78ba2`）：组 S 增 S3-1..S3-5（XLSX 稀疏 / XLSX 乱序 / HTML colspan / colspan 表头一致性 + 告警 / colspan 巨值封顶）→ 先红实测 **5/5 失败**（如 `| A2 | C2 |  |` vs 期望 `| A2 |  | C2 |`）。
- **实现**：
  - S3-①（`5dd4478`）：`src/xlsx.js` `parseCellAttrs`/`parseCellAt` 增 `r` 字段 → `rowToTexts` 按列号放置（缺列补空、乱序归位、无 `r` 或超 XLSX 列上限 16384 回落文档序）；新增 `colIndexOfRef` / `refLetterValue`。
  - S3-②（`b9002da`）：`src/html2md.js` 新增 `spanOf`（rowspan/colspan 解析，上限 `MAX_COLSPAN = 100`）→ `rowCells` 按 colspan 追加空列；`cellToMd` 改用 `spanOf` 判定「合并单元格」告警（既有文案不变）。
- **后绿**：组 S S3 **5/5 通过**；全量 **165/165 pass / 0 fail**（38.1s，零回归）；产物 `a58b067`（index.html 110,021 B / SHA `302AA424…73B50B4B`）。
- **样例无 `r` 是零回归的关键**：仓库 gen 产物样例的 `<c>` 不带 `r` → 回落文档序 = 既有行为（既有快照不动，实测零回归）。
- **顺带修掉一个「假绿」**：`tools/metrics.mjs` 原来在 jscpd `spawnSync` 失败时读 `.tmp/` 里**上一次的旧报告** → 沙箱内重复率长期显示 4%（真值 8.86–9.37%）。现改为「先删旧报告 + 仅 jscpd 成功才读，否则标 N/A」（`c28fa5c`）。教训：**度量工具的"读旧值"路径 = 假绿来源**，与业务代码同等对待。

### 2.3 修复记录（S4，2026-09-11）

- **规范依据**：WHATWG Encoding —— 编码探测启发式不应只依赖文件开头若干字节。
- **设计决定（2026-09-11）**：**口径 A 全篇判定** —— UTF-8 `fatal` 快检先行（合法即返回，零额外成本），非法才做全篇 U+FFFD 计数；保留「≥2 个 U+FFFD 才考虑回退」阈值与「gb18030 替换符更少」比较；`<meta charset>` 扫描窗口语义**不动**（避免「正文里提到 gbk」误命中，规范本身也只认前 1024 B）。
- **契约先红**（`a53eaba`）：组 S 续号 S4-1..S4-4 → 官方先红实测 **S4-1/S4-2 红**（S4-3 保真、S4-4 零额外成本探针按设计绿）。
- **实现**（`38e623f`）：`src/sniff.js` `decodeText` 全篇化（+17/−10）—— `tryUtf8Strict` 快检 + 全篇 `countFffd` 比较。
- **后绿**：组 S S4 **4/4 通过**；全量 **174/174 pass / 0 fail（46.6s，零回归）**；产物 `885b548`（index.html 111,449 B / SHA `A0D40639…B28977`）。

### 2.4 修复记录（S5，2026-09-11）

- **规范依据**：OOXML 双删除线 `w:dstrike` 语义同单删除线 = 删除。
- **设计决定（2026-09-11）**：取候选 ① —— docx 预处理把自闭合 `w:dstrike`（无 `w:val` 或 `w:val` 非 false/0/off）归一为 `w:strike`；`w:val=false/0/off` 原样保留（不得误标）；原始字节不含 `w:dstrike` 时**零额外解包/改写**。
- **契约先红**（`a53eaba`）：组 S 续号 S5-1..S5-3（页内 fflate 现造最小 docx，不入库样例）→ 官方先红实测 **S5-1/S5-3 红**（S5-2 负对照按设计绿）。
- **实现**：`162bcc1` 初版（+23，DOM 版）→ `29f02b5` 重构（归一抽为可 import 纯函数 `normalizeDstrikeXml` / `dstrikeIsOff`，+37/−16；**自检抓到并修掉一个真缺陷**：丢 `w:val` 时吞掉与后续属性之间的分隔空格）。
- **后绿**：组 S S5 **3/3 通过**；全量 **174/174 pass / 0 fail**；产物同上。
- **上游限制仍在**：mammoth 只读 `w:strike` —— 归一在**我们这层的 docx 预处理**完成，与 S2 的 HTML 分支互不干扰。

### 2.5 收口记录（S4 口径 A′ + S5 加固，2026-09-11/12）

- **触发**：首轮交叉审查的 3 条 finding（S4-R1 全文 ≥2 处零散 U+FFFD 触发整篇 gb18030 mojibake —— 13,010 B 样本已复现且**旧实现只在头 4KB 触发**；S5-R1 同前缀混排漏改；S5-R2 属性值含 `>` 漏改）→ 项目约定「**修完再发**」。
- **口径 A′**：`fffd >= 2 && nonAscii > 0 && fffd*10 >= nonAscii` 才考虑 gb18030 回退（GBK 文件该比值 ≈1；「大体合法 UTF-8 + 少量损坏」≈0）；次级比较放宽为 `countFffd(g) < fffd`。`<meta charset>` 扫描窗口语义不变。
- **契约先红**（`6a891a2`）：组 S 续号 S4-5（13,010 B 两处截断 → 保持 UTF-8）、S4-6（8192 B ASCII + 80000 B GBK → 仍回退，守护主目标）、S4-7（纯 ASCII + 单字节损坏 → 不回退，守护 floor）、S5-4（同段自闭合 + 配对混排 → 两处都归一）、S5-5（属性值含 `>` → 仍归一）→ 官方先红 = **26/21/5**（3 条新断言 + 2 组壳），守护全绿。
- **实现**：`217459f`（`src/sniff.js` 结构判据门 +34/−18）· `bad086a`（`src/docx.js` 单正则交替 +32/−16，替代两遍换序）。
- **后绿**：全量 **179/179 pass / 0 fail（46.0s）**；产物 `f54d7a6`（index.html 112,194 B / SHA `23460575…8C8`）。
- **独立验收**（t11/qa-dev，PASS）：双产物 pin 回放 + 自造换数据 12/12 绿 + 负对照 5 处红 + pwa 48/0。**交叉审查**：t12/t13 均 pass（14/14 与独立参考实现一致；59 例对抗台 58/59 + 页内 19/19）。
- **已知边界（未修，全 low）**：小 nonAscii 基数下门可通过（C4/C10/C13，t9 前后一致）；注释/CDATA 内未闭合 dstrike 跨边界配对（自 S5 既有，新旧逐字节相同）；dstrike 非法嵌套内层漏改；畸形输入配对分支 O(n²)。
### 2.6 修复记录（第八轮审查 · 规范相关项，2026-09-12）

- **§1.1 行内代码围栏（CommonMark）**：`<code>` 内容含反引号时恒用单反引号包裹 → 围栏提前闭合、结构破坏。修：围栏长度 = 内容最长反引号串 + 1（至少 1），**内容首/尾为反引号时围栏内侧补一个空格**（`codeFrag`，与 `preBlock` 同口径）。组 K2 k2-1..k2-6。
- **§1.3/§1.6 XML 实体解码**：五步链式 `replace` 使前一步产物被后一步再次命中（`&amp;lt;` → `<`，多解一层）；数字实体用 `fromCharCode` 截断代理对。修：单遍 alternation + 查表 + `String.fromCodePoint`（越界码点保留原文、不抛 RangeError）。组 G7 g7-6/g7-7。
- **§1.2 OOXML 1904 日期系统**：只按 1900 系统换算 → `date1904` 工作簿静默错 1462 天。修：`workbookPr date1904` 按 xsd:boolean 判定（`1/true` → 1904 基准；`0/false/缺省` → 1900），`t="d"` ISO 路径不动。组 G7 g7-1..g7-5。
- **§3.1 科学计数法**：`<v>1.5E2</v>` 不匹配原数字判定 → 日期样式不换算。修：数字判定含科学计数法（无歧义 alternation，过 sonarjs 超线性检查）。组 G7 g7-8。
- **行为/告警类（非规范）**：§1.4 无文本语义元素（`svg/canvas/object/iframe/embed/audio/video/select/option/textarea/button`）不再行内平铺进正文（**`label` 保留**）；§1.5 `ctx` 透传修复 li（含嵌套 li）内表格合并告警丢失。组 K2 k2-8..k2-21。
## 4. 复现（无第三方引用）

```js
// S2 删除线（宿主浏览器 file:// 直开 index.html 后执行）——已修，以下 4 条均应产出 ~~内层~~
const h = (s) => window.__doc2md.htmlToMarkdown(s, { warnings: [] });
h('<p>a <s>struck</s> b</p>');   // 修前 "a struck b"（无删除线）；修后 "a ~~struck~~ b"
h('<p>a <del>deleted</del> b</p>');
h('<p>a <strike>old</strike> b</p>');
h('<p>a <span style="text-decoration: line-through">css</span> b</p>');  // ← 仍无 ~~（S2 残余，待拍板）
// S3-② colspan（已修）
h('<table><tr><td colspan="2">wide</td><td>c</td></tr></table>');  // 修前 | wide | c |  |；修后 | wide |  | c |
```

```js
// S3-① XLSX 稀疏单元格：页内 fflate 造 xlsx → convert()（已修）
// 行1 = A1/B1/C1（表头）；行2 = 仅 A2 与 C2（B2 省略）
// 修前 | A2 | C2 |  |；修后 | A2 |  | C2 |（乱序文档序 C2 先、A2 后亦同）
```

```js
// S4 编码全篇判定（已修，2026-09-11）：宿主浏览器直开 index.html 后执行
// 输入 = 5000 B 纯 ASCII 头 + 「中文测试」的 GBK 字节（无 BOM、无 meta）
// 修前：整篇 UTF-8 容错解码 → 6 个 U+FFFD、不含「中文测试」
// 修后：输出含「中文测试」且无 U+FFFD；合法 UTF-8 长文零额外 gb18030 解码调用
```

```js
// S5 双删除线（已修，2026-09-11）：页内 fflate 造最小 docx → window.__doc2md.convert(File)
// w:dstrike 自闭合 → 输出 ~~dstrike~~；w:val=false|0|off → 不产出 ~~
// 无 dstrike 文档 → 原样直通（零改写快路径）；w:strike 单删除线行为不变
```
