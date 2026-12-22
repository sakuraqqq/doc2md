# tests/CONTRACT.md — doc2md v1 契约测试清单（C线产物）

> **契约即规格**：本文件 + `tests/contract_v1.test.mjs` 的断言是 doc2md v1 的行为规格。
> 改断言 = 改口径 = 拍板（原则见规划文档「一、2 测试纪律」「阶段2」；红线 #3）。
> 状态性内容以本文件为唯一权威源，其他文档不缓存。

## 1. 依据

| 来源 | 内容 |
|---|---|
| `doc2md-项目规划与指令.md`「一、2」 | 契约测试：固定样例（tests/data/，脱敏）、断言「关键内容存在」+「无 console error」+「渲染 <500ms」+ 手机视口 390×844 双端 |
| 同文档「阶段2 #12」 | 每版本一份测试；样例含中文/表格/图片页 |
| `docs/architecture.md` §7 | 页面挂钩 `window.__doc2md = { convert, sniff, registry }`；断言口径「转换结果关键内容存在 / 无 console error / 转换 <500ms / 手机视口 390×844」；convert 返回 `{ markdown, meta, error? }` |
| `docs/architecture.md` §3 | 嗅探规则（magic bytes）——契约测试按此校验样例格式特征 |

## 2. 断言清单（当前状态如实登记）

契约组 T 在系统临时目录重建产物并进行字节核对，工作树保持只读。

### 契约组 A — 页面就绪（先红）

| 编号 | 断言 | 方式 | 当前 |
|---|---|---|---|
| A0 | `index.html` 存在（网页版实现就绪） | 静态 | 🟢 绿（T1 已交付 index.html，含 `window.__doc2md` 挂钩） |

### 契约组 B — 固定样例有效（无浏览器依赖）

| 编号 | 断言 | 方式 | 当前 |
|---|---|---|---|
| B0 | `tests/data/manifest.json` 存在且可解析 | 静态 | 🟢 绿（生成后） |
| B1.*（6） | 每个样例与 manifest 字节级一致（大小 + SHA256；改动 = 改口径） | 静态 | 🟢 绿（生成后） |
| B2 | 格式特征：txt 头 / html 含 `<table`+`<img` / docx 含 `word/document.xml` / xlsx 含 `xl/worksheets` / pdf 头 `%PDF-` / png 签名 + 尺寸 | 静态 | 🟢 绿（生成后） |
| B3.*（3） | `real-*` 真实样例可读性：zip 解压成功 + 必需部件（docx 含 `word/document.xml` 且含 `<w:tbl>`；xlsx 含 `xl/workbook.xml` + `xl/worksheets/sheet*.xml`）；**非字节锁、非行为契约**（内容随上游演进） | 静态 | 🟢 绿（2026-09-04 已登记，离线验证通过） |
| B5 | real-cid-paper.pdf 字节锁与格式特征（t26 新增——**LOCK**；**2026-09-10 口径变更：第三方论文样例移出公开仓库（本地 `.私档/`），字节锁改为测试内常量，样例缺失时本组 skip**） | 测试内常量一致 + `%PDF-` 头 | 🟢 绿（本地含样例时）/ ⏭️ skip（干净检出无样例——不再是红） |

### 契约组 C — 浏览器端转换（双端 × 6 样例 = 12 用例；每用例 5+1 断言）

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| C1 | 转换结果包含关键内容（keyTokens，逐令牌） | `markdown.includes(tok)` | 🔴 红（见第 7 节：环境 + B 线未实现） |
| C2 | 无 console error（`console.error` + `pageerror`） | 集合为空 | 🔴 红 |
| C3 | 转换耗时（外部计时，convert 调用起止） | `< 500ms` | 🔴 红（口径见拍板点 T-1；**t23 补充**：image 用例按 T-1 冷启动豁免设 per-case `thresholdMs: 5000` 豁免窗口（lazy-init 本地模型加载无法用外部计时分离；主口径 <500ms 保留——预热后/二次 OCR 计时））· **2026-09-19 改按 T-1「B′」执行（原 5000ms 豁免窗口作废，保留作历史）**：image 用例**同页跑两次** —— 第 1 次冷启动**只判「没卡死」**（防呆 `coldCeilingMs: 20000`，**非性能判据**），第 2 次（**预热后**）按**主口径 `<500ms`** 断言。依据 = 2026-09-18 实测该窗口偶发超时（10,194 ms；Linux 侧控制变量：基线全绿 / 补丁 B1 红 B2 绿 ⇒ flaky，与补丁无关） |
| C4 | 默认转换零外发，C、N 的非本地请求断言保持不变 | 集合为空 | 默认路径 |
| C4-BYO | 仅用户配置并开启后，逐张确认的单独图片可发给指定的单一端点，不跟随重定向 | 契约组 BYO，取消、关闭及未配置均零调用，失败可见并回退 Tesseract | 专项路径 |
| C5 | `convert` 不返回 `error`（转换器可 throw 但 UI 入口不得崩） | `error === undefined` | 🔴 红 |
| C6 | docx 保留 GFM 表格（仅 docx 用例附加）：表格行 ≥2 行 + 表头分隔行（`| --- |`）+ 表头单元格文本「项目」「状态」 | `gfmTableIssues()` 为空（纯函数，见 contract_v1.test.mjs） | 🟢 绿（宿主浏览器实测 docx 输出 `| 项目 | 状态 |` + `| --- | --- |`，DD-11 附录） |
| C7 | **成功转换用例附加**（ZCode A 批 ①，先红）：`meta.elapsedMs > 0`——成功路径必须回填耗时（失败/护栏路径不计） | `> 0` | 🔴 红（t20 实测：成功路径 meta.elapsedMs=0——convert.js 成功 return 的 meta 未写 elapsedMs（仅 done() 失败路径更新，恒 0）；修复方向=t21 成功路径 `meta.elapsedMs = Math.round(performance.now() - t0)`） |

### 契约组 C2 — CID 中文 PDF 可读性（2026-09-05 新增：契约先红 t26；样例 real-cid-paper.pdf——**2026-09-10 起不入库**）

样例：`real-cid-paper.pdf`（4 页中文综述；CID 内嵌字体无 ToUnicode → pdf.js 文本层输出符号流 garbage）。**2026-09-10 口径变更（用户拍板）**：该样例为**第三方期刊论文**，移出公开仓库 → 本地 `.私档/real-cid-paper.pdf`；测试解析顺序 `tests/data/` → `.私档/`，两者皆无时 **C2/B5 整组 skip + 提示**（干净检出/CI 即此情形）；字节锁值改为测试内常量（原 manifest 登记值 511,508 B / SHA `703636DD…`）。

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| C2-1 | 输出含中文关键 token（质量链\|摘要\|综述 至少一） | includes | 🔴 红（t26 实测：CJK=0、输出 `= > > > P >\n! ! !…` 符号流——CID 无 ToUnicode 映射，乱码符号流；修复方向=t27 文本层 cmaps 或 OCR 降级任一均可，**backend 不锁**（登记信息：当前 pdfjs、298ms）） |
| C2-2 | 可读性（防「提取了但仍是映射垃圾」弱断言）：CJK ≥100 且 CJK/非空白 ≥30% | 计数+占比 | 🔴 红（t26 实测 CJK=0（占比 0%）——注意 naive「可打印字符占比 >50%」会被 garbage 中 ASCII 字母判假绿（实测 56.7% 假绿陷阱），故以 **CJK 为锚**） |
| C2-3 | **无空格中文连续串（高置信子串）**：输出须含「世界标准化」/「质量管理」/「质量链管理」（从标题/摘要区取的 2-3 条词序正确短语，无空格形式） | includes 全命中 | 🔴 红（**t29 新增·先红**；t28 中质量发现项：t27 cmaps 修复后中文被**逐字空格打散**——实测 `世 界 标 准 化 与 质 量 管 理`、`质 量 链 管 理 是` 等（CJK=4109 但每字间有空格）→ 3 条短语全部缺失；**假绿陷阱记录**：宽松正则 `[\u4e00-\u9fff]{3,}` 当前已命中 45 个**乱序错位串**（如「以上多海个质」——cmaps 统计混序）——不作判定，主判定 = 具名高置信子串；修复方向=t30 相邻 CJK 子串合并（字体内部间距判定去除单字符间隙）） |

### 契约组 M — 手机视口 UI 端到端（390×844）

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| M1 | `input[type=file]` 存在（attached；DD-12 修正——实现为标准 `<input hidden>` 由可见按钮触发，waitFor visible 假设过窄，Playwright setInputFiles 对 hidden input 有效）；选择 `sample.txt` 后输出区出现关键令牌（匹配面：body.innerText ∪ textarea/input/pre/code 值——DD-11 修正） | 令牌命中 | 🟢 绿（宿主浏览器实测 0ms 命中；用户机 29/31 中 M 唯一红项已按 DD-12 修复，复跑预期全绿） |
| M2 | 同 C2（无 console error）+ 同 C3（<500ms） | — | 🟢 绿（用户机 29/31 中 C 组双端全绿；M 组待复跑确认） |

> 补注：C3/M 的 500ms 以「convert() 调用外部计时」为准（architecture §7 口径 =「转换 <500ms」；
> 规划文档口径 =「渲染 <500ms」。两条口径在 <500ms 阈值上一致，测点取架构文档定版，
> 采 `meta.elapsedMs` 为参考诊断值，断言用外部计时独立测量）。

### 契约组 D — htmlToMarkdown 精确输出快照（2026-09-05 新增：契约先红 t1）

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| D1.*（4） | 行内加粗/斜体/代码相邻中英文、ASCII 标点：输出与快照**逐字符相等**（纯函数字符串相等断言；见 §8 快照清单） | `htmlToMarkdown(html) === expected` | 🟢 绿（契约先红 c8d42ad 实测 4/4 不符；c24f8ab 修复后 2026-09-05 独立验收 4/4 命中，见 §7） |
| D2.*（6） | 嵌套 ol 缩进递归 / li 内行内加粗·链接 / 表格单元格 `<b>`+`<br>` / 多段 blockquote 逐行 `> ` / 锚包图片 / 标题内 `<br>` 软换行（见 §8 快照清单） | 同上 | 🟢 绿（契约先红 c8d42ad 实测 6/6 不符；c24f8ab 修复后 2026-09-05 独立验收 6/6 命中，见 §7） |

### 契约组 E — sniff 精确快照（2026-09-05 新增：契约先红 t1）

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| E1 | `junk:%PDF-1.4\n1 0 obj\n…\n%%EOF`（垃圾前缀 + 真实 PDF 结构）→ `pdf`（找首个 `%PDF` 位置 ≤1024，architecture §3） | `deepEqual({type:'pdf'})` | 🟢 绿（契约先红 c8d42ad 判 `text`；c24f8ab 修复后 2026-09-05 独立验收 `{type:'pdf'}` 命中，见 §7。**2026-09-14 输入升级（用户拍板）**：原输入仅 `junk:%PDF-1.4\n`（无 obj/%%EOF）= 批 3 B2 要修掉的「裸 %PDF 字样」形态；升级为真实形态后仍判 `pdf`，保留「前置垃圾字节的 PDF 仍判 pdf」意图——口径分工：「裸 %PDF-1.4 字样 → text」由组 V V2-1、「含 obj 无 %%EOF → pdf」由 V2-2 覆盖） |
| E2 | `MZ…`（exe 魔数 + 控制字节）→ `unknown`(binary)（不得落 `text`） | `deepEqual({type:'unknown',detail:'binary'})` | 🟢 绿（契约先红 c8d42ad 判 `text`；c24f8ab 修复后 2026-09-05 独立验收 `{type:'unknown',detail:'binary'}` 命中，见 §7） |
| E3 | 普通 zip（PK 魔数，无 word//xl//ppt/ 部件）→ `zip` 或 `unknown`，不得判回 `text` | `type ∈ {zip, unknown}` | 🟢 绿（c8d42ad 已判 `zip`；c24f8ab 后仍 `zip`——zip/unknown 定版待实现拍板，见 §8 口径说明） |
| E4 | 空文件（0 字节）→ `unknown`(empty) | `deepEqual({type:'unknown',detail:'empty'})` | 🟢 绿（c8d42ad 已如此；c24f8ab 后仍如此） |

### 契约组 F — GBK/GB18030 中文解码（2026-09-05 新增：契约先红 t4；审查报告 §1.4）

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| F1 | `decodeText`(GBK '中文测试') → 输出含「中文测试」（字节 D6D0CEC4B2E2CAD4 = CP936/GB2312 兼容码） | 纯函数 includes | 🟢 绿（契约先红 t4 实测乱码；t5 5707557 GBK 回退后 2026-09-05 独立验收命中，见 §7） |
| F2 | `convert`(GBK .txt) → markdown 含「中文测试」 | includes | 🟢 绿（同上，convert 全链路命中） |
| F3 | `convert`(GBK HTML，含 `<meta charset="gbk">`) → markdown 含「中文测试GBK段落」 | includes | 🟢 绿（同上；meta charset 分支重解命中） |
| F4 | `convert`(Big5 HTML `<meta charset="big5">` + Big5 字节「你好」) → 输出含「你好」 | includes | 🔴 红（**t23 新增·先红**：实测 Big5 字节 A741A66E 被 gb18030 解码误读为乱码——meta 命中后统一 gb18030 解码，**未按 meta charset 选 decoder**（big5 ≠ gb2312 族）；修复方向=t24 按 charset 值分派 TextDecoder('big5')） |
| F5 | `convert`(viewport 前置 + `<meta charset="gb2312">` GB2312 HTML) → 输出含「hello 你好」 | includes | 🔴 红（**t23 新增·先红**：实测输出 `hello 乱码`——decodeText 只查**第一个** `<meta>`（viewport 无 charset）→ 后续 charset=gb2312 漏检 → 不重解；修复方向=t24 从所有 meta 标签中查找 charset（线性扫描全部）） |
| F6 | `convert`(无 meta 短 GBK 'hello world 你好') → 输出无 U+FFFD 且含原串 | !includes \uFFFD | 🔴 红（**t23 新增·先红**：实测 `hello world ���`（含 U+FFFD）——替换字符占比 2/16=12.5% <30% 阈值未触发兜底；修复方向=t24 短文本判定（绝对替换数≥1 或调整阈值/按 CJK 字节特征兜底）） |
| F7 | UTF-8 文本截掉**最后一个字节**（'你好世界，这是一个测试文档。' 42 B → 41 B；例 sample-truncated.txt）→ 输出含「你好世界，这是一个测试文档」且无 GB18030 mojibake 签名「浣犲ソ」 | includes ×2 | 🔴 红（**t10 新增·先红**：实测整篇 mojibake `浣犲ソ涓栫晫锛岃繖鏄竴涓祴璇曟枃妗ｃ€`——「任意 FFFD → 整篇 GB18030 重解」（1 个坏字节毁掉整篇）；修复方向=FFFD 占比阈值 ≥2% / 双解码评分（报告 §1.4）） |

### 契约组 G — xlsx 多 sheet 截断（2026-09-05 新增：契约先红 t4；审查报告 §1.5）

样例 `real-multisheet.xlsx`（6 sheets 合成，gen-samples 确定性；T-3 新名不动既有锁）。

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| G1 | `meta.truncated === true`（6 sheets > 上限 5） | strict | 🟢 绿（t5 5707557：xlsxSheetNames 自读 workbook.xml + convert 顶层 `meta.truncated = !!res.truncated` 同步；独立验收实测 true，见 §7） |
| G2 | warnings 任一含「前 5 个 sheet」（语义核心词；宽松：不绑定句式） | 子串 | 🟢 绿（独立验收实测「已读取前 5 个 sheet 共 10 行…另有 1 个 sheet 未读取」） |
| G3 | 输出恰 5 个 `### Sheet:` 分区（只读前 5 个） | 计数 === 5 | 🟢 绿（独立验收实测 5） |

### 契约组 G2 — xlsx 大行数（L4 性能 / L5 文案微瑕；2026-09-05 新增：契约先红 t32）

样例 `real-big.xlsx`（单 sheet 50,000 行 × 3 列；确定性/幂等/manifest 字节锁；773,494 B <1MB）。

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| L4a | 性能：convert(real-big.xlsx) 完成 <3000ms（已拍板阈值；防回归——t33 流式优化后不得变慢） | <3000ms | 🟢 绿（**如实现场**：t32 实测 **877ms**——任务书「当前全量解析 50K 行预计超 → 红」**未成立**（read-excel-file 解析 50K×3 ≈0.9s）；断言保留为防回归基线（注释：877ms 为 t32 实测基线值） |
| L4b | 护栏：输出表行 ≤1001（head+sep+1000 body）+ `meta.truncated===true` + warnings 含「每 sheet 保留前 1000 行」 | 计数+字段 | 🟢 绿（现有实现已满足——登记；与 C3 类似属「现行即绿」项） |
| L5 | 文案微瑕：单 sheet 无未读时输出/warnings **不含「另有 0 个」** | !includes | 🔴 红（t32 实测：warnings =「已截断：已读取前 1 个 sheet 共 50000 行（每 sheet 保留前 1000 行；**另有 0 个 sheet 未读取**）」——单 sheet 无未读却出「另有 0 个」；修复方向=t33 该子句仅在 `skipped>0` 时拼接） |
| L6 | inlineStr 单元格文本保留（t35 新增·先红）：`t="inlineStr"`（文本在 `<is><t>`、不在 `<v>`）输出须含「INLINE-STR-OK-2026」「内联中文」（t=`s` 共享串/数值作对照） | includes | 🔴 红（**t35 实测**：输出 `\| 共享文本 \|  \|` / `\|  \| 42 \|`——inlineStr 单元格全空（流式 xlsxParseSheet inlineStr 分支读 `c.v` 而文本在 `<is><t>`），共享串/数值保留；t34 发现项转契约；样例 sample-inlinestr.xlsx（1,973 B / SHA `90DE7256…`）；修复方向=t36 inlineStr 分支改读 `<is><t>`） |

### 契约组 G3 — xlsx sheet 映射错位（第五轮审查报告 §1.1，P1 静默错数据；2026-09-08 契约先红 t7）

样例 `sample-shuffle-sheets.xlsx`（workbook 顺序 First→rId1、Second→rId2；rels **反指** rId1→sheet2.xml(内容 BBB)、rId2→sheet1.xml(内容 AAA)；两文件均存在——Excel 拖动标签重排/删表后的真实形态；确定性生成 + manifest 字节锁 2,234 B / SHA `6A8C74C3…`）。
断言语义：sheet 名来自 `xl/workbook.xml` tab 顺序，内容必须按 `xl/_rels/workbook.xml.rels` 的 r:id→Target 映射取——「名 ↔ sheetN.xml」按索引一一对应不成立（当前 `xlsxSelfParse` 按 `sheet{i+1}` 读 → 错位且无 warning = 最危险形态：成功但不正确）。

| 编号 | 断言 | 标准 | 当前（基线 f6dd73d 宿主浏览器实测，t7） |
|---|---|---|---|
| G3-0 | `sample-shuffle-sheets.xlsx` 存在且与 manifest 字节级一致（2,234 B / SHA `6A8C74C3…`） | 静态（字节锁） | 🟢 绿（t7 生成登记；gen:samples 幂等） |
| G3-1 | 输出恰 2 个 `### Sheet:` 分区（First/Second） | deepEqual keys | 🟢 绿（实测分区名 ['First','Second']（+后续 1 分割段）） |
| G3-2 | `### Sheet: First` 段落含 **BBB**、`### Sheet: Second` 段落含 **AAA**（名↔内容按 rels 映射） | includes | 🔴 红（**t7 新增·先红**：实测 First→`\| AAA \|`、Second→`\| BBB \|`——按 sheetN 索引读，名与内容错位；修复方向=读 rels r:id→Target） |
| G3-3 | 无 error/warnings（当前为**静默**错位——错数据无任何提示） | error=undefined + warnings=[] | 🔴 红（**t7 登记**：实测 error=undefined、warnings=[]——正是「静默给错数据」的定性证据；修复属静默纠错，不警告） |

### 契约组 G4 — 损坏 xlsx 越界防护 + xlsx-self backend（第五轮审查报告 §1.5/§1.7；2026-09-08 契约先红 t10）

样例 `sample-corrupt-xlsx.xlsx`（113 B / SHA `54F22ECC…`——PK\x03 本地头名 'xl/workbook.xml'（sniff 判 xlsx）+ 中央目录条目 localOff=0x7FFFFF00 **越界** + EOCD count=1；zipEntry 无边界校验 → DataView/typed array 越界）。
断言语义：G4-1 不得透出**裸实现异常**（`Offset is outside the bounds of the DataView` / `Invalid typed array length` / `RangeError` 类——引擎差异同类，断言按类别匹配不绑定单个文案；修复方向=localOff+30 > n 返回 null）；G4-2 自解析路径 backend=`'xlsx-self'`（用户 2026-09-08 拍板 §1.7 枚举扩展：`'builtin'|'mammoth'|'pdfjs'|'tesseract'|'read-excel-file'|'xlsx-self'`——当前恒 'read-excel-file' 信息失真）。

| 编号 | 断言 | 标准 | 当前（基线 e420805 宿主浏览器实测，t10） |
|---|---|---|---|
| G4-0 | `sample-corrupt-xlsx.xlsx` 存在且与 manifest 字节级一致（113 B / SHA `54F22ECC…`） | 静态（字节锁） | 🟢 绿（t10 生成登记；gen:samples 幂等） |
| G4-1 | convert(损坏 xlsx) 不得透出裸实现异常（应回退库解析或友好错误） | !match 裸异常类别 | 🔴 红（**t10 新增·先红**：实测 error='转换失败：Invalid typed array length: -2147483309'——本环境 V8 文案与报告实录的 'Offset is outside the bounds of the DataView' 不同（引擎差异），同类裸异常透传；xlsxSheetNames 先于自解析调用未捕获） |
| G4-2 | convert(sample.xlsx) `meta.backend === 'xlsx-self'`（自解析路径如实报引擎） | equal | 🔴 红（**t10 新增·先红**：实测 backend='read-excel-file'——自解析恒报引擎值失真；既有 C 组断言无 backend 引用（登记：无需改既有断言；docs/architecture.md §2 枚举行同步属实现侧/文档侧批次） |

### 契约组 G5 — xlsx 日期格式化（第六轮审查报告 §2.3，P1；2026-09-08 契约先红 t13）

样例 `sample-numfmt-date.xlsx`（2,260 B / SHA `05565B56…`——styles.xml cellXfs → `<xf numFmtId="14" applyNumberFormat="1"/>`（内置日期 id 14）+ 序列号 45123 / 45292.75；gen-samples 确定性 + manifest 字节锁）。
断言语义（口径 = README「日期/数字格式化」宣称 + 报告「至少 YYYY-MM-DD」）：G5-1 序列号日期输出 `2023-07-16`（45123，报告/Excel 口径确认）与 `2024-01-01`（45292.75 → 2024-01-01T18:00 的日期部分——**任务书「2023-12-02」估值为误**，以 1899-12-30 基准 + 序列号精确计算为准）；G5-2 real-date.xlsx（t="d" ISO）输出含 `2021-06-10` 且不得带时间（当前 `2021-06-10T00:47:45.700Z` 原样 → 红）。实现路径不绑定（numFmt 解析 / 检测日期样式回退库路径 / warning 冒泡——只锁输出形态）。

| 编号 | 断言 | 标准 | 当前（基线 3f93c7d 宿主浏览器实测，t13） |
|---|---|---|---|
| G5-0 | `sample-numfmt-date.xlsx` 存在且与 manifest 字节级一致（2,260 B / SHA `05565B56…`） | 静态（字节锁） | 🟢 绿（t13 生成登记；gen:samples 幂等） |
| G5-1 | numFmt=14 序列号 → YYYY-MM-DD（45123 → `2023-07-16`；45292.75 → `2024-01-01`） | includes ×2 | 🔴 红（**t13 新增·先红**：实测输出 `45123` / `45292.75` 原样、warnings=[]——自解析不读 styles.xml numFmt（静默不满足宣称）；修复方向=numFmt 内置日期 id 14-22 等解析或日期样式回退库路径） |
| G5-2 | t="d" ISO 日期：含 `2021-06-10` 且不得带时间（不得原样 `T00:47:45.700Z`） | includes + !includes | 🔴 红（**t13 新增·先红**：实测输出 `2021-06-10T00:47:45.700Z` 原样带时间——「日期」口径 = 只到天（与 README 表述不符） |

### 契约组 H — corePath 同源 / 零外域字面量 / SW v4 分段缓存（2026-09-05 新增：契约先红 t4；审查报告 §2.1/§2.2，红线相关）

> ⭐ **2026-10-18 口径收窄一次**：H2 的判定对象从「全部 URL 字面量」改为「**可被自动请求的** URL 字面量」——
> `<a href="https://…">` 为用户主动点击的导航（浏览器不预取、页面不自动请求），从扫描中剥离后再生效；
> 同一 URL 出现在 href 之外（fetch / import / src / 普通字符串）**照样判违约**；白名单域名集**一个没加**。
> 授权 = 用户 2026-10-18 拍板「选 1」（卡 056 门面三 Tab 带来设置页外链）；登记见 §6 **T-8**。

离线契约包括源码检查与 H7 B091 的 SW 事件模拟，均无需浏览器。H3-H6 锁定分段缓存的清单及预缓存方式。卡 058 起 PRECACHE 版本为 v5，卡 096 随 `vendor/dompurify.min.js` 升级 bump 至 v6。

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| H1 | 源码不含 `doc2md.local`（伪域名 corePath = 外域请求违约） | !includes | 🟢 绿（t5 5707557：corePath 同源化 `new URL('./vendor/', location.href)`；patch 降级为外域抛错双保险） |
| H2 | **可被自动请求的**外域 URL ⊆ 白名单（域名级：`schemas.openxmlformats.org`/`www.w3.org` = 解析性命名空间标识符——xmlns/DTD 声明符，非网络请求；从不出现在 fetch/URL 构造；运行时零外发由 C4 兜底）。⭐ **2026-10-18 收窄**：`<a href>` 剥离后判（用户主动导航 vs 自动请求），见 §6 **T-8** | hostname ∈ 白名单（锚点 href 已剥离） | 🟢 绿（**t11 口径修正，见 §6 T-6**；**卡 056 再收窄一次，见 §6 T-8**：设置页 GitHub 外链以 `<a href>` 形式存在 ⇒ 剥离后扫描零命中，白名单域名集未增） |
| H3 | sw.js `CACHE_NAME = 'doc2md-sw-v6'`（卡 096：dompurify vendor 变更 ⇒ bump；仍校验与 PRECACHE 清单一致） | match | 🟢 绿（卡 096 更新：2026-12-12 P1-1 拍板准改字面量 `v5 → v6`，校验强度不变） |
| H4 | PRECACHE 不含 OCR 大资源（core wasm ×2 + langs 语言包 ×2） | deepEqual [] | 🟢 绿（t7 新增断言，离线实测通过——v4 起运行时缓存） |
| H5 | PRECACHE 包含应用外壳（index/manifest/图标/4 主库 + pdf/tess worker 入口） | deepEqual [] | 🟢 绿（t7 新增断言，离线实测通过） |
| H6 | SW install 使用 `Promise.allSettled` | match | 🟢 绿（t7 原静态断言，安装失败安全由 H7 B091 覆盖） |
| H7 | sw.js activate 只清理 `doc2md-` 前缀缓存（不误删同源其他缓存） | 前缀过滤 | 🔴 红（**t23 新增·先红**：实测 `keys.filter((k) => k !== CACHE_NAME)` 无前缀过滤——会把同源其他 SW 缓存一并删掉；修复方向=t24 改 `k.startsWith('doc2md-')`） |
| H7 B091 | 必需 PRECACHE 单项 404 或 abort 时，报告失败资源、删除本次新缓存、拒绝安装并保留旧缓存。全部成功时先完整写入独立缓存，激活后才清理旧缓存并接管客户端。 | VM 模拟 install/activate，断言拒绝、缓存内容和调用顺序 | 🟢 绿（原 H7 前缀过滤断言保留） |
| H8 | ocr.js 含 `file:` 检测分支 + 可行动错误文案 | location.protocol + 文案 | 🔴 红（**t23 新增·先红**：实测 ocr.js 无 `location.protocol` 检测、无可行动文案（仅注释提及 file://）；修复方向=t24 `location.protocol === 'file:'` → setStatus/throw 可行动提示（如「OCR 需在 http 服务下使用」）） |
| H9 | sw.js 浮动 `caches.open(...).then(...)` 均链式带 `.catch` | 链式 .catch | 🔴 红（**t23 新增·先红**：实测 2 处（navigate/资源路径）`caches.open(CACHE_NAME).then((c) => c.put(...))` 未接 `.catch`——v3 有 catch、v4 重写丢失（备注：断言用精确链式匹配，不误吞外层 fetch 的 .catch）；修复方向=t24 补链式 `.catch`） |
| H10 | sw.js **导航分支**：`cache.put` 前须有 `res.ok` 判断（非 2xx 不得缓存——404/500 离线回放） | 导航块内 ok 先于 put | 🔴 红（**t10 新增·先红**：实测导航分支（`req.mode === 'navigate'`）写缓存无 `res.ok`（资源分支已有 `if (res.ok)`，导航分支缺失——修复=同款一行包裹；报告 §2.5）） |
| H11 | `docs/licenses.md` 登记 vendor/cmaps 许可（cmaps + Adobe——168 个 .bcmap + LICENSE 随库分发义务） | includes ×2（cmaps/Adobe） | 🔴 红（**t10 新增·先红**：实测 licenses.md 无「cmaps」/「Adobe」——pdf.js 官方 cmaps 资产未登记（「逐库一手证据」纪律缺口；修复=补 1 行条目，注明 Adobe 1990-2009 可再分发条款；报告 §2.1 合规）） |
| H12 | `.github/workflows/deploy-pages.yml` 不得以 `path: .` 整仓部署（显式站点白名单） | !includes 'path: .' | 🔴 红（**t10 新增·先红**：实测 `path: .`（第 32 行）——tests/data（511KB 真实论文/大样例）与 docs/ 随 Pages 公开；用户 2026-09-08 拍板 §2.2「部署白名单」方案；修复=显式白名单：index.html/vendor/langs/icons/manifest/sw/.nojekyll 等必要项） |

### 契约组 I — docx 图片全抽取 + 导出二选一（2026-09-05 新增：契约先红 t4；审查报告 §2.4；**2026-09-07 口径更新：方案 A 用户拍板**，调研背书（本地私有调研文档，不入库））

样例 `sample-images.docx`（image1.png **7,982 B <100KB** + image2.png **786,738 B >100KB**；两图大小分居旧阈值两侧 = 「全抽取无残余内嵌」的锚；均无 descr（空 alt → 文件名口径）；文档序 = small 图先、large 图后；确定性生成 + manifest 字节锁 795,623 B / SHA `290192AF…`）。
**口径更新（改断言 = 改口径例外——用户 2026-09-07 拍板方案 A，本组随方案落地，t1 登记）**：
- **阈值 0 = 全抽取**：所有图片（不分大小）一律抽取为 assets/ 附件 + md 相对路径引用；废止旧 ≤100KB 内嵌分支——旧 I2「小图内嵌 ≥1」、I4「data:image 恰 1」与方案 A 冲突 → **废止**（替换为 I1 计数 0）。
- **导出二选一**：默认 .md+图片 zip（md 与全部 assets 成对）/ 可选单文件 md（图片内嵌 base64 自包含）；预览与导出分离。
- 命名规则沿用现有 docxSafeBase：`assets/<docBase>-<N>.<ext>`，N = 文档序（1 起），ext 按内容类型映射。

| 编号 | 断言 | 标准 | 当前（基线 8c17b1d 宿主浏览器实测，t1） |
|---|---|---|---|
| I1 | 全抽取：markdown 不含 `data:image` 字面量（阈值 0——<100KB 小图也不得内嵌） | 计数 === 0 | 🔴 红（**t1 更新·先红**：实测 1 处 data URI（small 图 7,982 B，`![small](data:image/png;base64,…)`）——旧 ≤100KB 内嵌分支；方案 A 全抽取后应 0） |
| I2 | 引用格式与顺序：恰 2 个 `![alt](assets/sample-images-<N>.png)`，N = 文档序（small→1、large→2；docBase = docxSafeBase、ext = 内容类型映射） | deepEqual | 🔴 红（**t1 更新·先红**：实测 refs = [`![small](data:… 10,666 字符)`, `![large](assets/sample-images-1.png)`]——小图内嵌 + 大图序号 1；期望 small→1/large→2 全量 assets 引用。旧 I2「小图内嵌 ≥1」已废止） |
| I3 | `meta.assets` 全量清单：恰 2 项（name/size 按文档序——2 图全部抽取） | deepEqual | 🔴 红（**t1 更新·先红**：实测 1 项 `assets/sample-images-1.png` / 786,738 B——只抽取 >100KB 的；期望 2 项 [7,982, 786,738]） |
| I4 | 导出契约·两入口：下载区（.card-actions）恰 2 个下载事件，产物 .zip（默认=primary 主入口）与单文件 .md 各一 | 功能识别（download 事件） | 🟢 绿（**t1 登记·结构门**：现 UI 已有 zip（primary）+ 下载 .md 两个下载入口（DOM 实证：`[📦 下载 .md + 图片（zip）/ primary`、`📋 复制 Markdown`、`⬇ 下载 .md`]）——「单文件内嵌」语义由 I6 判定（旧“下载 .md”未内嵌 → I6 红）；实现方更换主入口呈现样式须先拍板（默认=primary 标称）） |
| I5 | zip 默认内容：含 `sample-images.md` + `assets/sample-images-1.png` + `assets/sample-images-2.png` 成对；zip 内 md 无 data:image | readZip entries | 🔴 红（**t1 新增·先红**：zip = ta.value（含 1 处 data URI）+ meta.assets（1 项）→ 必缺 assets/sample-images-2.png 且 zip 内 md 含 data:image——旧实现小图未入 zip（被内嵌）；E2E 下载件断言在 Playwright 环境（CI/用户机）真实运行） |
| I6 | 单文件内嵌行为：md 内 `](assets/` 全部替换为 `](data:`（data:image ≥2、无 assets 相对引用、令牌保留——自包含） | !includes + 计数 ≥2 | 🔴 红（**t1 新增·先红**：实测「⬇ 下载 .md」产物 = 原始 md（ta.value 直传）：含 `](assets/sample-images-1.png)` 且 data URI 仅 1 处——无内嵌替换；单文件导出（自包含）待方案 A 实现） |
| I7 | 全部 alt 不含「图片包含」「AI 生成」（×Word AI 描述；口径 = 文件名/题注/空 alt） | !includes | 🟢 绿（**t1 保留登记**：实测 alt=['small','large']（docPr 名去扩展名）——原 I5 序号顺延） |

### 契约组 I2 — 图片 alt 的连续空白折叠（卡 006；2026-09-20 契约先红）

来源：**用户 2026-09-20 实测**（观察期「去用」）—— 原话「我自己试了一下，我看这**括号**有问题啊」。现象 = alt 里的空行让 `![alt](src)` **跨行** ⇒ 渲染器断在空行处 ⇒ 页面上只剩**裸的 `![` / `](`**。

根因（**两条入口，不许只测一条**）：① `src/docx.js` `docxAltFromName` 只有 `.trim()`（只削首尾），内部 `\n\n` 原样进 `![alt](src)`；② `src/html2md.js` `imgFrag` 只把 `]` 转义成 `%5D`，**同样没处理空白** —— 而 docx 路径的 alt **最终也经它**产出（mammoth → HTML `<img alt>` → `htmlToMarkdown`）⇒ 两条入口是同一条链。

口径（用户 2026-09-20 拍板，写死）：连续空白（含 `\n` / `\r\n` / `\t` / 多空格）**压成单个空格** —— ① **不删除**（保住无障碍信息）② **不留多个** ③ 产物里 `![alt](src)` **必须单行**。⚠️ `html2md` 侧**只折叠、不裁剪首尾**（裁剪会动到"无换行输入"的字节；docx 侧的首尾 trim 是它本来就有的口径）。

样例：**无新增入库样例** —— 用例**页内现造**（`window.fflate.zipSync`，与 G7/G8/S3 同构；`pic:cNvPr` 的 `descr`/`name` 用字符引用 `&#10;` / `&#9;` 写真空白 —— ⚠️ **字面换行会被 XML 属性值归一化成空格**，写错就造不出红回路）。**既有夹具字节锁零改动**（`manifest.json` 未动）。

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| I2-1 | docx `descr` 含空行 ⇒ 产物单行且**空行压成恰好一个空格** | 逐字符相等 | ✅ 绿（**先红实测**：`![文本, 信件\n\nAI 生成的内容可能不正确。](…)`） |
| I2-2 | docx `name` 回落路径同样折叠（去扩展名口径不变） | 逐字符相等 | ✅ 绿（先红实测：`![图片\n\n2057007599](…)`） |
| I2-3 | docx 制表符 / 连续空格 / 换行 ⇒ 各自压成一个空格 | 逐字符相等 | ✅ 绿（先红实测：`![A\tB   C\nD](…)`） |
| I2-4 | html2md：`\n\n` / CRLF / `\t` / 双空格全部折叠；**`]`→`%5D` 既有口径保留** | 逐字符相等 ×5 | ✅ 绿（先红实测：`![a\n\nb](x.png)`） |
| I2-5 | **A3 无障碍信息保住**：清洗前后「去空白」逐字符相等 + alt 内无 `[\r\n\t]` 与连续空格 | 相等 + 正则 | ✅ 绿 |
| I2-6 | **A4 回归护栏（控制组）**：无连续空白者**一字不变**（docx + html2md 各一例） | 逐字符相等 | 🟢 绿（先红阶段即绿 —— 防误伤 C1 口径） |

**两相实测（本机 · 卡 006）**：**先红** = `node --test --test-name-pattern="契约组 I2"` → `tests 7 / pass 1 / fail 6`（exit 1）；**后绿** = 同命令 `7/7`、全量 **290 / 288 / 0 / 2**。

⚠️ **端到端复验（A10）**：等价构造的「15 张图 + 每张 alt 含空行」样例 ⇒ 产物 **15/15 单行**，`markdown md2html` 渲染 **15/15 `<img>`、页面零裸 `![`**（改前 **0/6**）。用户原件（论文 `实验.docx`）**不入库**。

### 契约组 J — docx OMML 公式 → LaTeX 标记（2026-09-05 新增：契约先红 t4；backlog #LaTeX）

样例 `sample-math.docx`（`<m:oMath><m:r><m:t>x²</m:t></m:r></m:oMath>`，gen-samples 确定性）。
断言语义：输出含 `$…$` 或 `$$…$$` 围栏且内容含 `x²` 或 `x^2`（宽松：不绑定 OMML→LaTeX 转换细节）。

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| J1 | LaTeX 围栏公式存在 | match `/\$[^$\n]*x\^?2[^$\n]*\$/` | 🟢 绿（t6 413dcbc：占位令牌法 + texText 上标归一化；独立验收实测 `公式样例：$x^2$`） |

### 契约组 K — 富文本边界快照 + PDF 粘连/行序（2026-09-05 新增：契约先红 t14 + t17 k7；第三方复审报告 §1.1-1.5/1.7 + t16 发现②）

依据：`docs/doc2md-第三方复审报告-2026-09-05.md`（Chatbox 静态复审 src/——与 Codex 报告互补）。
断言语义/宽松处见 `tests/contract_v1.test.mjs` K 组注释；k1-k4 为 htmlToMarkdown 纯函数快照（浏览器 DOM 环境）、k5 纯逻辑、k6/k7 为 convert 全链路（样例 sample-spacing.pdf / sample.pdf）。

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| K1 | 嵌套表格：外层恰 2 行数据体（内层 `<tr>` 不得混入）+ 内容 外A/外B/外C/内1/内2 保留 | body 行数 === 2 + includes | 🟢 绿（t14 红；t15 7da7d44 `:scope` 化修复 + t16 独立验收；t17 产物级复核 body=2 ✓，复审 §1.1） |
| K2 | `<ol start="0">` → `0. 零` / `1. 一` | includes | 🟢 绿（t15 NaN 判定修复；t17 产物级复核 `0. 零\n1. 一` ✓，复审 §1.4） |
| K3 | `<pre>` 含三反引号 → 围栏 ≥4（动态） | fence ≥4 | 🟢 绿（t15 动态围栏修复 + t16 验收，复审 §1.5） |
| K4a | 链接 URL 含 `()` → 转义（无裸括号） | match `\]\(…p[^()]*\)` | 🟢 绿（t15 escUrl 修复（%28/%29/%20）+ t16 验收，复审 §1.3） |
| K4b | 图片 src 含 `()` + alt 含 `]` → 完整语法 | match `!\[…\]\(…a[^()]*\.png\)` | 🟢 绿（t15 修复（alt ] → %5D）+ t16 验收，复审 §1.3） |
| K5 | 下载 base 名 = **去最后扩展名 + 空兜底**（规格：`.env`/`.gitignore` → 全名即扩展名 → 空 → 兜底 `doc2md`；`.env.local` → 只去最后扩展名 → `.env`（非空不兜底）；`name.tar.gz` → `name.tar`；`report.docx` → `report`） | equal 规格值 | 🟢 绿（**t19 断言体规格修正**——t17 版把 `.env.local` 也期望 `doc2md`，与产品行为（→ `.env`）矛盾 → k5 从未真正绿（测试缺陷）；修正后=语义断言（规格=去最后扩展名+空兜底=产品行为，不复制实现）；产品 ui.js 42/58 行 t15 已正确；后续若 ui.js 提取可测纯函数导出则改 import 真函数，复审 §1.7） |
| K6 | PDF 字间距位移 → 输出含 `Hello world`（不粘连） | includes | 🟢 绿（t15 行组装修复；t17 产物级复核 `Hello world` ✓，复审 §1.2；样例 sample-spacing.pdf） |
| K7 | PDF 行序：标题行出现在输出前 3 行内（按页面/文本流自然顺序） | index ≤2 | 🔴 红（**t17 新增·先红**：t16 发现②的回归——`pdfPageRuns` 无 BT 分支（`PN.BT` 常量存在但主循环未处理），跨 BT 块 `cy` 累加未重置 → 行按 y 排序倒置；t17 产物级实测 sample.pdf 标题行 idx=3 排最后（跨 BT 块三行）；修复方向 = BT 重置 cx/cy） |

### 契约组 L — OMML 缺 m:e 的 sSup → 公式内容不重复（2026-09-05 新增：契约先红 t14；第三方复审报告 §1.6）

样例 `sample-omml-noe.docx`（`<m:sSup>` 只含 `<m:sup>n</m:sup>` 缺 `<m:e>`——结构异常/第三方工具生成防御场景）。
断言语义（宽松）：`$…$` 围栏存在 + 围栏内 'n' 出现 ≤1 次（base 缺省不得退化为整个元素）。

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| L1 | 公式不重复（缺 m:e 时 base 不退化到整个元素） | n 计数 ≤1 | 🟢 绿（t14 红；t15 修复（base 缺省 → `''` 不退化）+ t16 独立验收（`$^{n}$` n 恰 1），复审 §1.6） |
| L2a | 括号内分数（m:d(m:begChr="(") > m:e > m:f(a,b)）→ 结构化 `(\frac{a}{b})` | includes | 🔴 红（**t20 新增·先红**：t20 实测输出 `$(ab)$` 拍平——ommlParts 无 m:e case → d 内整块退化 raw 文本；样例 sample-omml-parenfrac.docx；ZCode A 批 ②；修复方向=t21 补 m:e case（递归子节点 → m:f → \frac）） |
| L2b | 「降级必冒泡」——输出未含 `\frac`（退化路径）时 warnings 须含「复杂公式」 | 条件 includes | 🔴 红（**t20 新增·先红**：t20 实测退化输出 `(ab)` 且 warnings=[]——ommlConcat 调 ommlParts 时 df 传 null，degrade 标记丢失 → 不冒泡；修复方向=t21 透传 degrade 标记链；ZCode A 批 ②） |
| L3 | oMathPara 多公式：`$…$` 围栏内 a 与 b 都保留 | includes a && b | 🔴 红（**t23 新增·先红**：实测只输出 `$a$`（b 丢失）——`docxParseForMd` 把首个 oMath A 的 target 上溯到 oMathPara 整块替换为单个占位 → oMathPara 内第二个 oMath B 随之消失；修复方向=t24 oMathPara 内逐 oMath 独立处理（不是整块替换）） |



### 契约组 N — 外部语料 BLNS（2026-09-05 新增：github.com/minimaxir/big-list-of-naughty-strings @ db33ec7，MIT）

语料 `tests/data/corpus/blns.txt`（30,079 B，SHA `E87D3889…`）——「QA 工程师走进酒吧」的正式版语料。
外部语料不进 gen-samples/manifest 字节锁：SHA 锁在 N1；升级语料 = 改口径（同步 corpus/README.md 与 docs/licenses.md）。

| 编号 | 断言 | 方式 | 当前 |
|---|---|---|---|
| N0 | blns.txt 与 blns.LICENSE 存在 | 静态 | 🟢 绿（2026-09-05 引入） |
| N1 | 大小 30,079 B + SHA256 `E87D3889…`（固定提交 db33ec7） | 静态 | 🟢 绿（2026-09-05 引入） |
| N2 | 关键脏字符串存在（`1;DROP TABLE users` / `<script>alert(0)</script>` / U+200B / Zalgo / undefined / NULL）且无 U+FFFD | 静态 | 🟢 绿（2026-09-05 引入） |
| N3a | 浏览器全量转换：type=text / backend=builtin / elapsedMs>0 / 外部计时 <5000ms | 浏览器 | 待终验（实测约 24ms） |
| N3b | 转换输出原样保留关键脏字符串（长度 >25000） | 浏览器 | 待终验（实测通过） |

### 契约组 O — .doc 老格式友好提示（2026-09-08 新增：契约先红 t4；真实用户反馈——用户拖入 .doc 老格式文档转换失败、无「怎么办」提示）

样例 `sample-legacy-doc.doc`（合成：OLE2 复合文档魔数 `D0CF11E0A1B11AE1`（Word 97-2003 二进制 .doc 签名）+ 确定性 0x00 填充，共 **512 B**；gen-samples 确定性生成 + manifest 字节锁；不收录用户真实文件——脱敏合成替代）。
v1 范围不含 .doc（拍板红线 6 = PDF/DOCX/XLSX/图片/TXT·HTML 5 类）——**本组锁的是「用户得到友好指引而非困惑」**：失败时必须说清「怎么办」（另存为 .docx）。
断言语义（宽松处注明）：O2 只锁用户可见文案（error 同时含「另存为」与「docx」），不绑定实现位置（sniff 新类型 or convert 级检查）；e5 锁「.doc 不得判回 text」（判 text = 乱码「成功」）。

| 编号 | 断言 | 标准 | 当前（基线 b43a6ba 宿主浏览器实测，t4） |
|---|---|---|---|
| O1 | `sample-legacy-doc.doc` 存在且与 manifest 字节级一致（512 B / SHA `A899FB44…`）+ 前 8 字节 = OLE2 魔数 | 静态（字节锁 + magic） | 🟢 绿（t4 生成登记；gen:samples 幂等） |
| O2 | convert(.doc) 失败响应同时包含「另存为」与「docx」（≈“老版 .doc（Word 97-2003）暂不支持，请用 Word/WPS 打开后另存为 .docx 再转换”） | includes ×2 | 🔴 红（**t4 新增·先红**：实测 error='无法识别的文件类型'——无「另存为」/「docx」；sniff 对 OLE2 判 unknown(binary)） |
| O3 | OLE2 通用口径（第五轮审查报告 §1.6，用户 2026-09-08 拍板 B+C 批·**口径更新**）：OLE2 + 命名 `book.xls` → 错误含「另存为」与「.xls」（OLE2 是 .doc/.xls/.ppt/加密 Office 公共容器——不得误导为「老版 .doc…另存 .docx」） | includes ×2 | 🔴 红（**t10 新增·先红**：实测 error='老版 .doc（Word 97-2003）暂不支持，请用 Word/WPS 打开后另存为 .docx 再转换'——含「另存为」但无「.xls」（book.xls 被提示另存为 .docx = 误导）；修复方向=通用文案（报告 §1.6）） |
| E5（E 组追加） | OLE2 魔数 `D0CF11E0A1B11AE1` 不得判回 text（允许 unknown/doc——机制不绑定） | allowedTypes + notType | 🟢 绿（t4 新增·登记：实测 type='unknown'/detail='binary'——二进制启发式已兜住；守护「乱码成功」回归；**t10 口径补充**：允许集合加入 'ole2'（报告 §1.6 通用类型名路径——实现机制不绑定，用户已拍板 B+C 批）） |

### 契约组 P — PDF 质量门与 OCR 失败兜底（第五轮审查报告 §1.2；P1 误杀 / P2 兜底；2026-09-08 契约先红 t7）

样例：`sample-symbols.pdf`（613 B / SHA `3432DDE2…`——文本层完全有效、纯 ASCII 符号 `~^&*+={}<>|/@#$`×2（26 字符 >10）；当前 textQualityRatio 的 GOOD 集不含符号 → 有效占比 0 → **误触发 OCR** → file:// 下整篇失败）；`sample-lowtext.pdf`（652 B / SHA `0F714EB0…`——Type1 `/Encoding /Differences[ 80 /uniE050 ]` → pdf.js 抽取 **U+E050×8**（私用区 E000-F8FF = 任何质量门（含报告修复方向「只把私用区/替换符/控制符记 garbage」）都判 garbage → 必走 OCR 分支）——「OCR 引擎不可用时保留文本层」的确定性复现场景）。

| 编号 | 断言 | 标准 | 当前（基线 f6dd73d 宿主浏览器实测，t7） |
|---|---|---|---|
| P-0 | 两样例存在且与 manifest 字节级一致 | 静态（字节锁） | 🟢 绿（t7 生成登记；`sample-symbols.pdf` 613 B / `3432DDE2…`；`sample-lowtext.pdf` 652 B / `0F714EB0…`） |
| P1 | 纯符号文本层不得走 OCR：convert 成功 + backend=`pdfjs` + warnings 无「OCR」+ 符号原文保留 | 状态 + includes | 🔴 红（**t7 新增·先红**：实测 backend=**tesseract**、warning「书中有 1 页无有效文本层，已用 OCR 识别」、输出为 OCR 乱码（`AE +={(}<>|@…`）——纯符号文本层被质量门误判 garbage → OCR 误杀；修复方向=判类改 Unicode 属性/私用区+替换符+控制符记 garbage（报告 §1.2）） |
| P2 | OCR 引擎不可用兜底：file:// 页面（getOcrWorker 同步 throw）下 convert(sample-lowtext.pdf) 成功 + 文本层原文保留（U+E050）+ warnings 含「保留原文本层」 | error=undefined + 计数 + includes | 🔴 红（**t7 新增·先红**：实测（file:// 宿主页面）error='转换失败：file:// 直接打开时 OCR 不可用……'、markdown 空、warnings=[]——ocrPageToText 未捕获 getOcrWorker throw → 整篇失败；修复方向=每页 OCR try/catch 失败保留文本层 + warning（报告 §1.2）） |
### 契约组 Q — 预览截断 1MB + 单文件内嵌上限 20MB 自动切 zip（第六轮审查报告 §2.4 + B 组预览项；2026-09-08 用户拍板 T-7；契约先红）

口径（拍板点 T-7）：① **预览截断 1MB**——textarea 只渲染前 1,048,576 字符 + 尾部提示行「（预览已截断，完整内容请复制/下载）」，**不加「查看完整」按钮**；复制/下载仍为完整内容（预览与导出分离，沿用 I 组③）。② **单文件内嵌上限 20MB**——assets 总字节 > 20MB → 「下载 .md（图片内嵌）」**自动改用 zip 下载**（.md + assets 成对）+ 状态提示含「超过内嵌上限」。

样例：无新增样例——Q1/Q2 用测试内合成 1.25MB 文本（`setInputFiles({ buffer })`，不入库、不进 manifest）；Q4 复用 `sample-images.docx`（786,738 B 图 > 压低的 1000 B 上限，验证超限分支）。

| 编号 | 断言 | 标准 | 当前（基线 da755f9，契约先红） |
|---|---|---|---|
| Q1 | 预览截断：>1MB 文本 → textarea 长度 ≤ 1MB + 提示行、含固定提示文案、头令牌保留、尾令牌不出现 | 长度 + includes | 🔴 红（**先红**：当前 textarea 全量灌入——长度 = 全文 ≈1.25MB、无提示行） |
| Q2 | 导出仍完整：点「下载 .md」→ 产物含尾令牌 + 正文填充字符 ≥ 1,248,576 | includes + 计数 | 🔴 红（**先红**：当前 `ta.value` 直传；截断落地后仍须完整——Q1 未绿则本项无意义） |
| Q3 | 内嵌上限默认口径：`window.__doc2md.embedMaxBytes === 20 * 1024 * 1024` | 严格相等 | 🔴 红（**先红**：页面无 `embedMaxBytes` 挂钩） |
| Q4 | 超限自动切 zip：上限调至 1000 B → 单文件导出产物 `.zip`（md + 2 assets 成对）+ 状态提示含「超过内嵌上限」 | 后缀 + readZip + includes | 🔴 红（**先红**：当前无上限判定，产物恒为 .md 内嵌） |

### 契约组 G6 — xlsx rels Target `../` 相对路径（第七轮审查报告 §2.2；2026-09-09 契约先红）

口径：OOXML 的 rels Target 以 `xl/` 为基准，允许 `../worksheets/sheet1.xml` 这类相对形态（第三方工具会多带一层 `../`）。实现须先归一化 `./`、`../` 段再按 `xl/` 补全，使自解析路径（流式/日期/截断精度）对该形态同样可用；仍命不中 zip 条目时才回退库路径。

样例：`sample-rels-dotdot.xlsx`（1,922 B / SHA `478AD123…`——单 sheet `DotDot`，worksheet Target=`../worksheets/sheet1.xml`；gen-samples 确定性生成 + manifest 字节锁）。

| 编号 | 断言 | 标准 | 当前（基线 f5aed38，契约先红） |
|---|---|---|---|
| G6-0 | 样例存在且与 manifest 字节级一致 | 静态（字节锁） | 🟢 绿（本批新增登记） |
| G6-1 | 内容正确：转换成功 + 含 `### Sheet: DotDot` 与令牌 `DOC2MD-RELSDOT-2026` | error=undefined + includes | 🔴 红（**先红实测**：`转换失败：文件已损坏或不是有效的 Excel 文档（zip/解析失败）`——**库回退路径同样读不了 `../` 形态**，故本条不是「降级」而是**用户可见失败**；第七轮报告 §2.2「影响」低估，本表按实测口径登记） |
| G6-2 | `backend='xlsx-self'`（../ 归一化后走自解析） | 严格相等 | 🔴 红（**先红实测**：`backend=null`——`xlsxWorkbookMap` 拼成 `xl/../worksheets/sheet1.xml` → zip 精确匹配失败 → 抛错 → 回退库路径同样失败 → 整篇失败） |
| G6-3 | 无 error/warnings | deepEqual [] | 🟢 绿（失败路径下 `meta.warnings` 仍为 `[]`——本条不区分红绿，仅守「正常文件无提示」） |

### 契约组 G8 — 库回退路径「降级可见性」+ sheet 名退化（卡 005；2026-09-19 用户拍板三条口径；2026-09-20 契约先红）

口径（写死）：① **静默降级 → 明确警告**，且必须进 **`meta.warnings`**（机器可判通道，不是只在 UI/console）；② `<cellXfs>` 缺失相关的**日期**问题**只加 warning、不改回退逻辑**（用户原话：别用隐蔽的病换明显的病）；③ sheet 名（007）与丢列可见（004-b）**同批**。

依据（卡 004 只读调查，见 `docs/任务台账.md` §004）：回退到 `read-excel-file` 后，输出表宽由 **`<dimension ref>`** 决定 —— 库内按其后角开网格、越界单元格静默丢弃（`b<u&&m<a&&(l[m][b]=y.value)`）⇒ 真 6 列只出 3 列；且 `map` 失败分支传 `[null]` ⇒ **sheet 名一并丢失**（输出 `### Sheet: Sheet1`）。

样例：**无新增入库样例** —— 用例**页内现造**（`window.fflate.zipSync`，与 G7/S3 同构）；数据面 = 真 **6 列 × 3 行**（值 = 行*10+列 ⇒ 11..16 / 21..26 / 31..36 —— 哪一列被丢一眼可见）。

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| G8-1 | 窄 `<dimension>`（A1:C3，真数据 6 列）+ 回退触发（styles 缺 `<cellXfs>`）⇒ 必须说清「表宽被裁剪」 | 含「表宽」+「3 列」+「6 列」+「丢弃」 | ✅ 绿（**先红实测**：`warnings=[]` —— 静默丢列） |
| G8-2 | **负对照 + 口径②**：`<dimension>` 正确（A1:F3）⇒ **不得**报表宽损失；但缺 `<cellXfs>` 须照报日期风险 | 不含「表宽」+ 含「cellXfs/日期」 | ✅ 绿（先红：日期提示亦缺） |
| G8-3 | 单引号 `<sheet>`（map 失败分支）+ 窄 `<dimension>` ⇒ ① sheet 名不丢 ② 表宽提示在 ③ 不误报日期 | md 含 `### Sheet: S1` | ✅ 绿（**先红实测**：`### Sheet: Sheet1` = 名字丢了） |
| G8-4 | 环境线：删 `window.DecompressionStream` ⇒ 必须提示「不支持流式解析 / 已回退通用解析」 | 含「流式解析」+「回退」 | ✅ 绿（先红：`warnings=[]`） |
| G8-5 | **负对照**：无 `<dimension>` 元素 + 同触发 ⇒ 不得报表宽损失（无从判定即不报） | 不含「表宽」 | 🟢 绿（先红阶段即绿 —— 防「见回退就报警」的误报） |
| G8-6 | 用例自净：`DecompressionStream` 已还原（不得污染后续组） | `typeof === 'function'` | 🟢 绿（先红阶段即绿） |

**两相实测（本机 · 卡 005）**：**先红** = `node --test --test-name-pattern="契约组 G8"` → `tests 7 / pass 2 / fail 5`（exit 1）；**后绿** = 全量 **283 tests / 281 pass / 0 fail / 2 skip**、组 G8 **6/6**。

⚠️ 本组**不依赖大文件夹具** ⇒ 两个口径（本机带夹具 / CI 干净检出）**都会跑** —— 这正是卡 005 的 +7 在两口径上一致的原因。

### 契约组 G9 — xlsx 数值长尾的**显示归一**（渲染层；卡 007；2026-09-20 契约先红）

来源：卡 002 回执自登记的第 ② 条待拍板（手机 4.2 实测「**50 行**由 `34.2` 变 `34.200000000000003`」）⇒ **用户 2026-09-20 拍板「没做先做」**，并给定权威口径：**在渲染层格式化（非解析层）**。

根因（**实测**）：夹具 XML 里存的就是长形态，我方快路径**忠实读出**（`serialDateOrRaw` 直接返回字面量）⇒ 可读性回退；**旧库路径做过数值归一**（`read-excel-file` 转 JS number，`String(number)` 即短形态）。

⭐ **两道开工前必答题的实测答案**（卡面要求"先测再判"）：
1. **四档夹具里有没有浮点长尾？** ⇒ **有**（窗口 = 输出的前 1000 行）：`1-small` **266** 个 · `2-mid` **0** 个 · `4-mid-large` **3,039** 个 · `3-big` **3,039** 个 ⇒ **A5 走「新值 + 逐档说明」分支**（见 §2 契约组 Y 的「口径变更登记」）。
2. **「50 行」是什么？** ⇒ **`4-mid-large`/`3-big` 的 R 列恰好 50 个长尾单元格**（行 38, 98–101, 187, … 975；首例 **`R38 = 34.200000000000003`**）—— 与手机侧「50 行」**逐字对上**。⚠️ 同两档 D/J/K 列另有 ≈2,989 个长尾，但它们是 **17 位日期序列号 + 日期样式** ⇒ 走日期路径、**不受本规则影响**。

**口径（写死，断言即规格）**：

| 输入 | 判定 | 输出 |
|---|---|---|
| 十进制**有效数字 > 15 位** 且**含小数点** | 表示噪声 | **15 位有效数字**形态：`String(Number(Number(v).toPrecision(15)))` |
| 有效数字 ≤ 15 位 | 真精度/常态 | **原样**（含 `1.0` / `0.0000001` / `1e-7` / 14 位真精度） |
| **整数**（无小数点） | —— | **一律原样**（20 位整数也不动 —— >2^53 改写即撒谎） |
| 日期样式命中 | —— | 走 `excelSerialToDate`（**本规则不介入**） |

⚠️ **为什么用「15 位显示」而不是更窄的「无损 round-trip」规则**：卡面 A4 明确要求 `0.30000000000000004 → 0.3`，而该字面量与 `0.3` **不是同一个 double** ⇒ 任何只做无损 round-trip 的规则都产不出 `0.3` ⇒ **规则被 A4 钉死**。代价（**已登记**）：16–17 位字面量的第 16 位起按显示舍入（如 `3.141592653589793 → 3.14159265358979`）—— 这正是 Excel 的 15 位精度显示模型。

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| G9-1 | 长尾归一：`34.200000000000003→34.2` · `0.30000000000000004→0.3`（16 位 → 15 位、20 位整数不动、幂等） | 全表**逐字符**相等 | ✅ 绿（**先红实测**：原样吐出长尾） |
| G9-2 | **护栏**：有效数字 ≤15 位的 9 例**逐字符原样**（`1` / `1.5` / `0.001` / `482547666944` / `1000000` / `1.0` / `0.0000001` / `1e-7` / `1.2345678901234`） | 逐字符相等 | 🟢 绿（先红阶段即绿） |
| G9-3 | **类型无关性**：布尔与**长得像长尾的文本**不动，同表内数值照常归一 | 逐字符相等 | ✅ 绿（先红：数值那格未归一） |
| G9-4 | **日期样式走日期路径**：序列号单元格出 ISO 日期、**不含原序列号** | 正则 + 不含 `46282` | 🟢 绿（先红阶段即绿 —— 日期路径本来就对） |
| G9-5 | 同值但**无样式** ⇒ 属数值：`46282.61273148148 → 46282.6127314815` | 严格相等 | ✅ 绿（先红：原样） |
| G9-6 | `backend` / `meta.scan.rows` / `warnings` 与既有语义一致（渲染层生效但不改解析口径） | 严格相等 | 🟢 绿 |

**两相实测（本机 · 卡 007）**：**先红** = `node --test --test-name-pattern="契约组 G9"` → `tests 7 / pass 3 / fail 4`（exit 1；G9-1/G9-3/G9-5 红）；**后绿** = 同命令 **7/7**、全量 **297 / 295 / 0 / 2**（带夹具）/ **294 / 291 / 0 / 3**（干净检出）。

⭐ **A3（解析层不变）** 的硬证据 = **函数级逐字比对**（`git worktree` 取开工基线 `416e7d2`）：解析阶段 **10 个函数**（`findTagStartInfo` / `parseCellAt` / `parseRowCells` / `textPuller` / `takeRowUnit` / `scanSheetRowsStream` / `colIndexOfRef` / `rowToTexts` / `decodeXml` / `xlsxParseSheetStream`）+ 渲染阶段**另外 3 个**（`cellToString` / `xlsxRowsToMd` / `excelSerialToDate`）**全部 byte-identical**；变的只有 `serialDateOrRaw`（值→文本那一步）与新增的 `sigDigitsOf` / `formatNumericLiteral`。

### 契约组 R — OCR 中文空格合并（2026-09-09；真实样例驱动：PPT 导出图片型 PDF 无文字层 → OCR）

口径：**仅对 OCR 文本**做行内空白合并（文字层路径的排版空格不动）——CJK↔CJK / CJK↔中文标点（含 ASCII 括号、`%+`）/ CJK↔数字；CJK↔拉丁字母保留（中英混排不被打散）、数字↔数字保留、不跨行。实现 = `src/cjk.js`（零依赖纯函数）；**两条 OCR 入口都要接**——`src/pdf.js` `ocrPageToText`（扫描页降级）与 `src/convert.js` `imageConvert`（图片直传，**2026-09-15 补接**，见 R3）。

样例：**无新增入库样例**——真实驱动样例含个人信息（姓名/学号），**不入库**；断言用纯函数用例表 + 源码级接入检查，真实指标在本地核验（见下）。

| 编号 | 断言 | 标准 | 当前（基线 03e3a03，契约先红） |
|---|---|---|---|
| R1 | 纯函数用例表 12 例：CJK 合并 / 标点与数字边界 / 中英混排保留 / 数字-数字保留 / 跨行不合并 / 全角空格 | 逐例字符串相等 | 🟢 绿（**先红实测**：`window.__doc2md.collapseCjkSpaces` 未挂载） |
| R2 | 接入（源码级）：index.html 含 `collapseCjkSpaces` 且 OCR 页文本经其处理（`collapseCjkSpaces(text)`） | includes + 正则 | 🟢 绿（**先红实测**：产物无该符号） |
| R3 | **图片路径端到端**（2026-09-15 新增；真机验收驱动）：页内把 `window.Tesseract` 换成假 worker（返回 OCR 形态原文 `'湖南 新 晃 侗 族 自治 县'`）→ canvas 造最小合法 PNG → 走**真实** `convert()`（类型嗅探 → `imageConvert`） | 输出 === `'湖南新晃侗族自治县'`（图片 OCR 文本同样合并） | 🟢 绿（**先红实测 2026-09-15**：`actual '湖南 新 晃 侗 族 自治 县'`——`imageConvert` 漏接；两相记录见 §7 2026-09-15 条） |

**R3 的由来（本组此前的盲区）**：R2 是**产物级正则**，只锁 `src/pdf.js` 的 `ocrPageToText` 路径；而 OCR 有**两条入口**——PDF 扫描页降级 + **图片直传**（`src/convert.js` `imageConvert`）——后者漏接 `collapseCjkSpaces` 时 R2 仍然全绿（真机验收即为该形态：中文照片 OCR 输出保留词分空格）。R2 属**冻结断言**（改它 = 改口径），故本批**只新增 R3、R1/R2 逐字未动**。R3 用假 worker 换**零真 OCR 成本 + 确定性**（不触网、不加载语言包）。

**真实样例指标（本地核验，不入库）**：OCR 页 CJK 前置空格率 **72–82% → 1.4–4.9%**；文字层页 **0–1.5% 前后不变**（证「只动 OCR」）。

### 契约组 S — 格式规范符合性 S2：删除线语义（2026-09-10；机制见 `docs/spec-conformance-tests.md`）

口径：HTML `<s>` / `<del>` / `<strike>` 与 OOXML `w:strike` 均表示**删除语义**，GFM 删除线扩展写作 `~~内层~~`；**方向与优先级无关**（嵌套在 `**…**` 内外由既有 `FRAG_TAGS` 片段机制决定，`STRONG+STRIKE` 输出 `**~~both~~**`）。实现 = `src/html2md.js` `FRAG_TAGS` 增 `S`/`DEL`/`STRIKE` → `strikeFrag`（复用 `emphasisFrag` 包 `~~`，空内容不产出片段）。

样例：**无新增入库样例**——S2-1..S2-4 为纯函数快照；S2-5 页内 fflate 现造最小 docx（`[Content_Types].xml` + `_rels/.rels` + `word/document.xml`），不入库。

| 编号 | 断言 | 标准 | 当前（基线 `d36fede`，契约先红） |
|---|---|---|---|
| S2-1 | `<p>a <s>struck</s> b</p>` | `a ~~struck~~ b` | 🟢 绿（先红实测 `a struck b`） |
| S2-2 | `<p><del>已删除</del> 保留</p>` | `~~已删除~~ 保留` | 🟢 绿（先红实测 `已删除 保留`） |
| S2-3 | `<p><strike>old</strike></p>` | `~~old~~` | 🟢 绿（先红实测 `old`） |
| S2-4 | `<p><strong><s>both</s></strong></p>`（嵌套优先级） | `**~~both~~**` | 🟢 绿（先红实测 `**both**`） |
| S2-5 | DOCX `w:strike` 端到端：页内造 docx → `convert()` | 含 `~~strike~~`；普通段落 `plain` 保留且**不**被误标 `~~` | 🟢 绿（先红实测 `strike` 无 `~~`） |

**范围说明（未断言、已知限制）**：① CSS `text-decoration: line-through` 目前不产出 `~~`（待拍板，见规范清单 §3-1）；② OOXML **双删除线 `w:dstrike`** 不产出 `~~`——上游库只读 `w:strike`，属库侧限制（规范清单 **S5**）——**2026-09-11 起 S5 已定稿为独立断言组**，见下方「格式规范符合性 S5」小节。

### 契约组 S — 格式规范符合性 S3：表格列位置（2026-09-10；机制见 `docs/spec-conformance-tests.md`）

口径（用户 2026-09-10 拍板）：① OOXML `<c r="C2">` 的 `r` = 单元格引用，**列位置由 `r` 决定**——稀疏行按列号补空、行内乱序也按列号归位；`r` 缺失或超 XLSX 列上限（16384）回落文档序。② HTML `colspan`（GFM 无合并结构）= **内容放首列、其余补空**；列数上限 `MAX_COLSPAN = 100`；既有「合并单元格」告警保留。实现 = `src/xlsx.js` `parseCellAttrs`/`parseCellAt` 增 `r` + `rowToTexts` 按列号放置（`colIndexOfRef`/`refLetterValue`）；`src/html2md.js` `spanOf` + `rowCells` 补空列。

样例：**无新增入库样例**——XLSX 用例页内 fflate 现造最小包（`[Content_Types].xml` + `_rels/.rels` + `xl/workbook.xml` + `xl/_rels/workbook.xml.rels` + `xl/worksheets/sheet1.xml`，单元格用 `t="inlineStr"`）；HTML 用例为纯函数快照。

| 编号 | 断言 | 标准 | 当前（基线 `3c78ba2` 前，契约先红） |
|---|---|---|---|
| S3-1 | XLSX 稀疏行（A2/C2，B2 省略；表头 A1/B1/C1） | markdown 含 `\| A2 \|  \| C2 \|` | 🟢 绿（先红实测 `\| A2 \| C2 \|  \|`——C2 挤到第 2 列） |
| S3-2 | XLSX 行内乱序（文档序 C2 先、A2 后） | 仍按 `r` 归位 → `\| A2 \|  \| C2 \|` | 🟢 绿（先红实测 `\| C2 \| A2 \|  \|`） |
| S3-3 | HTML `<td colspan="2">wide</td><td>c</td>` + 同表普通行 | 首行 `\| wide \|  \| c \|`；普通行 `\| x \| y \| z \|` 不受影响 | 🟢 绿（先红实测 `\| wide \| c \|  \|`） |
| S3-4 | colspan 在表头行：`<th colspan="2">H</th><th>c</th>` | 首行 `\| H \|  \| c \|` + 分隔行 `\| --- \| --- \| --- \|` + warnings 含「合并单元格」 | 🟢 绿（先红实测 `\| H \| c \|  \|`） |
| S3-5 | colspan 巨值护栏：`colspan="99999"` | 列数封顶 `MAX_COLSPAN = 100`（不产生 N 个空列） | 🟢 绿（先红实测 1 列——完全未展开） |

**范围说明**：① `rowspan` 仍按普通单元格展平（只告警不改结构，v1 口径不变）；② `MAX_COLSPAN`/XLSX 列上限（16384）为护栏值，调整即改口径；③ 仓库 gen 产物样例的 `<c>` 不带 `r` → 回落文档序 = 既有行为，故 S3-1/S3-2 之外无既有快照变动（零回归由全量跑守）。

### 契约组 S — 格式规范符合性 S4：编码判定窗口（2026-09-11；机制见 `docs/spec-conformance-tests.md`）

口径（用户 2026-09-11 拍板口径 A **全篇判定**；**2026-09-15 收尾批把阈值 2/10 → 3/4**，见 §7 2026-09-15 条）：`decodeText` 的编码判定改为全篇——UTF-8 fatal 快检先行（合法即返回，零额外成本），非法才做全篇 U+FFFD 计数；**结构判据门 = `fffd ≥ 3 && nonAscii > 0 && fffd × 4 ≥ nonAscii`**（阈值来由 = 三套阈值 × 17 例实测矩阵）；「gb18030 侧 FFFD 严格更少才采用」的次级比较不变（F 组 F1–F7 语义不动）。实现 = `src/sniff.js` `decodeText`。

样例：**无新增入库样例**——字节串页内现造（≥4096 B 纯 ASCII 头部 + GBK 正文），不入库。

| 编号 | 断言 | 标准 | 当前（基线 `f387e2f`，契约先红） |
|---|---|---|---|
| S4-1 | `decodeText`（5000 B 纯 ASCII 头部 + GBK「中文测试」正文） | 含「中文测试」且**无 U+FFFD** | 🔴 红（先红实测：6 个 U+FFFD、尾部 `AAAAA���Ĳ���`、含「中文测试」判定 false——旧实现只采样前 4096 B） |
| S4-2 | 同一字节串经 `convert(.txt)` 全链路 | markdown 含「中文测试」且无 U+FFFD | 🔴 红（先红实测与 S4-1 同：含「中文测试」判定 false、尾部乱码） |
| S4-3 | 守护：无 BOM 合法 UTF-8 长文本（>4096 B） | 输出与原文**逐字符相等** | 🟢 绿（先红实测 11728/11728 字符逐字符相等） |
| S4-4 | 守护：合法 UTF-8 走快检（TextDecoder.decode 探针） | 不得出现 `gb18030` 解码调用 | 🟢 绿（先红实测 decodeCalls=`["utf-8","utf-8"]`，无 gb18030） |
| S4-5 | 收口批（2026-09-11）· 大体合法 UTF-8 + 2 处多字节截断（13,010 B，页内现造） | 保持 UTF-8：含「你好世界」、无「浣犲ソ」、U+FFFD ≤4 | 🟢 绿（先红 → A′ 门后转绿；`6a891a2` 先红 / `217459f` 实现。**本行 2026-09-15 补登记**——原表漏记，属文档漂移） |
| S4-6 | 收口批 · 守护：8192 B ASCII 头 + 80,000 B 真 GBK 正文 | 仍回退 gb18030：含「中文测试」、无 U+FFFD | 🟢 绿（守护。**本行 2026-09-15 补登记**） |
| S4-7 | 收口批 · 守护 floor：纯 ASCII + 单字节损坏 0xB0 | 不触发回退：输出逐字符 = 6000×`A` + U+FFFD + `BCDEF` + 1000×`G` | 🟢 绿（守护。**本行 2026-09-15 补登记**） |
| S4-8 | 收尾批（2026-09-15）· **守卫**（重建 t12-C1）：纯 GBK 长文 80,000 B | 仍采纳 gb18030：含「中文测试」、无 U+FFFD | 🟢 绿（守卫 floor 不得误伤长 GBK） |
| S4-9 | 收尾批 · **守卫**（重建 t12-C2）：100,000 B ASCII + 200 B GBK 尾 | 仍采纳 gb18030：尾部中文正确、无 U+FFFD | 🟢 绿（守卫小 GBK 尾不被 floor 挡掉） |
| S4-10 | 收尾批 · **守卫**（重建 t12-C8）：S4-5 型 10,796 B + 2 处截断 | 保持 UTF-8：含「你好世界」、无「浣犲ソ」、U+FFFD ≤4 | 🟢 绿（守卫） |
| S4-11 | 收尾批 · **缺陷**（重建 t12-C4）：ASCII + 2×0xB0 | 保持 UTF-8：U+FFFD = 2、输出无汉字 | 🟢 绿（先红实测 U+FFFD=**0** —— ASCII 被 gb18030 整篇重解） |
| S4-12 | 收尾批 · **缺陷**（重建 t12-C10）：短 UTF-8 中文 + 2×0xB0（40 B） | 保持 UTF-8：含「你好世界」、无「浣犲ソ」 | 🟢 绿（先红实测整篇变 `浣犲ソ涓栫晫浣犲ソ涓栫晫浣犲ソ涓栫晫  鞍`） |
| S4-13 | 收尾批 · **缺陷**（重建 t12-C13）：ASCII + 2×0x80 | 保持 UTF-8：U+FFFD = 2、输出无 `€`（U+20AC） | 🟢 绿（先红实测 0x80 被解成 `€`） |
| S4-14 | 收尾批 · **边界登记**：2 字节单汉字 GBK（`中` = D6 D0） | floor=3 下**不再回退**：输出 = 2 个 U+FFFD、不含「中」 | 🟢 绿（**行为变更已登记**——与「2 处损坏」计数签名不可分，理由见 §7 2026-09-15 条） |

> **S4-8..S4-14 的样例形态（2026-09-15 收尾批）**：全部**页内现造、不入库样例**（与 S4-5/6/7 同规格，零仓库体积增长）。配方来自 AgentTeams `doc2md-s4s5` t12 交叉审查公布值，⚠️ **原始字节不可得**（生成脚本在 `.tmp/qa-t12/`，已被清理）→ **重建件**：判据值同量级、非同值（C1 原 fffd=52800/nonAscii=59200 → 重建 60000/70000；C8 的 nonAscii 原 3472 → 重建 1826），已在 `tests/contract_v1.test.mjs` 注释写明。

### 契约组 S — 格式规范符合性 S5：OOXML 双删除线 `w:dstrike`（2026-09-11；机制见 `docs/spec-conformance-tests.md`）

口径（用户 2026-09-11 拍板）：docx 预处理把自闭合 `w:dstrike`（无 `w:val` 或 `w:val` 非 false/0/off）归一为 `w:strike`；`w:val="false"/"0"/"off"` 的 dstrike 语义 = 关闭，必须原样保留（不得产出 `~~`）；原始字节不含 `w:dstrike` 时零额外解包/改写。实现 = `src/docx.js`（复用既有 fflate 解包→改写→重打包流水线）。

样例：**无新增入库样例**——页内 fflate 现造最小 docx（与 S2-5/S3 同款手法）。

| 编号 | 断言 | 标准 | 当前（基线 `f387e2f`，契约先红） |
|---|---|---|---|
| S5-1 | 自闭合 `<w:dstrike/>` 段落 + 普通段 | 含 `~~dstrike~~`；普通段保留且不误标 | 🔴 红（先红实测输出 `dstrike` + `plain`——上游 mammoth 只读 `w:strike`） |
| S5-2 | 负对照 `<w:dstrike w:val="false"/>` / `"0"` / `"off"` 三段 | 文本保留且**全程无 `~~`** | 🟢 绿（先红实测 `nostrike-false/zero/off` 三段保留、无 `~~`） |
| S5-3 | 混合 `w:strike` + `w:dstrike` + 普通段 | 各自产出 `~~single~~`/`~~double~~`；普通段不误标 | 🔴 红（先红实测 `~~single~~` + 裸 `double` + `plain`） |

**范围说明**：① `w:dstrike` 归一在 docx 预处理层实现（不改上游 mammoth）；② 快路径（原始字节不含 `w:dstrike` 时零额外解包/改写）属性能约束，由实现侧等价性台 + 独立验收核验，不写成断言（避免冻结实现细节）；③ 正对照（`w:strike` → `~~strike~~`）沿用 S2-5，不重复断言。

### 契约组 U — v0.1.4 PDF 缺陷批：翻转 Tm 行序 / `TL` 算子 / 等宽围栏 / 叠印去重（2026-09-14；契约先红）

来源：**真机 7 篇 Chromium 打印 PDF** 暴露的四类**静默错**（`warnings=[]`、console error 0）——整篇行序反向（A1）/
代码清单无围栏且 `#` 注释裸露成 H1（A3）/ 页脚同位置 3–4 倍叠印（A4）/ 缺 `TL`(36) 算子致行距丢失（A2）；
提交 C 追加 **F1** = A3 的等宽判据由「按页」提升为「**全篇**」（两遍：第一遍只统计、不产文本且不 `cleanup`，
第二遍产文本并逐页 `cleanup` 命中算子列表缓存）。实现 = `src/pdf.js`；样例 = 6 个新增入库样例（§3，manifest 字节锁）。

| 编号 | 断言 | 标准 | 当前（基线 = 提交 A 前；契约先红） |
|---|---|---|---|
| U-0 | 7 个新增样例存在 + manifest 字节级一致（×7） | 大小/SHA 与 manifest 一致 | 🟢 绿（实测 7/7 一致；U9 样例 2026-09-16 补入） |
| U1 | 翻转 Tm 行序（`sample-flipped-tm.pdf`，Tm d = −1）：`TOP-LINE-FIRST` 在 `BOTTOM-LINE-THIRD` 之前 | 行序按 Tm 的 d 符号统一方向（`screenY`） | 🟢 绿（**先红实测**：整篇行序反向） |
| U2 | `TL`(36) 行距（`sample-tl-leading.pdf`）：`TL-LINE-ONE/TWO/THREE` 各占一行且顺序正确 | leading 存规范值 + `nextLine` 随 d 定向 | 🟢 绿（**先红实测**：缺算子 → 三行压成一行且粘连） |
| U3 | 等宽代码围栏（`sample-monospace-code.pdf`）：Courier 四行进 ``` 围栏、`#` 注释不裸露为正文 | 代码行判据 = 可见 ASCII 全部来自等宽 fontId 且 `ascii ≥ CODE_MIN_ASCII` | 🟢 绿（**先红实测**：`#` 成 H1、代码无围栏） |
| U4 | 同位置叠印去重（`sample-overprint.pdf`）：`OVERPRINT-TOKEN` 计数 === 1 | 同行 + 同文本 + `|Δx| < 0.5 × 平均字宽` → 只留一份 | 🟢 绿（**先红实测**：计数 3） |
| U5 | 翻转 Tm 行序（等宽样例）：`import cv2` 出现在 `gray = cvtColor` 之前 | 同 U1 | 🟢 绿（A1 同源） |
| U6 | 撇号 `'` / 双引号 `"` 算子文字**不丢失**（守护） | 三个 token 均在输出中 | 🟢 绿（守护：pdf.js 已在求值阶段分解为 `nextLine` + `showText`，锁「防误修」） |
| U7 | 负对照：`sample.pdf`（比例字体正文）输出**不得**出现代码围栏 | A3 判据不得误伤正比例字体 | 🟢 绿（守护） |
| U8 | **文档级等宽判据（F1 回归守护）**：单页 `letters = 0` 的注释专用字体子集仍须进围栏 | 等宽字体统计 = **全篇**口径（非按页） | 🟢 绿（**先红后绿已验证**：暂存修复后 ✖ 且能复现裸露原文 → 恢复后 ✔） |
| U9 | **P1 缩放感知**（`sample-scale-td.pdf`，2026-09-16 补）：`Tm` 缩放 0.05 + **逐字 `TD` 推进**（真机 WPS 形态，同一视觉行两个文本对象）→ 行内顺序**不得交错** | **去空白后**：含 `ONETWO`（书写顺序拼接）、**不得**出现旧交错序 `OTNWEO`；且 `SECONDLINE` 在 `THIRDLINE` 之前 | 🟢 绿（**先红实测** `tests 11 / pass 9 / fail 2`：实际输出 `OSTNEHWECIOORNDDLLIINNEE`；实现 `9b6e9c7` 后 11/11） |

**先红 / 实测证据（指向权威源，不逐条重述）**：A1–A4 的成因与真实语料实测见 `docs/DEV-NOTES.md` 2026-09-14「v0.1.4 缺陷批 · 提交 A」节；
F1（U8）及提交 C 的实测见同文件提交 C 节与 `docs/HANDOFF-主开发线.md` §1（真实 7 篇栏外 `#` **松 40 → 0 / 严 13 → 0**、围栏块 **163 → 124**）。
**独立验收**：qa-dev t10（2026-09-14，**结论通过**）——独立复现同一组数字 + 扩大语料 20 文档无一篇劣于提交 B + `manifest` 36/36 字节锁一致。

### 契约组 V — v0.1.4 批 3：嗅探前缀/`%PDF` 误判 + 大写 `META` + docx alt（2026-09-14；契约先红）

范围（批 3 四项 + T3 两项）：B1 `BM*`/`GIF8*` 前缀误判 / B2 `%PDF` 文本误判 / B3 大写 `META` 漏检 /
C1 docx 图片 alt 取 `descr`；T3-1 = 脏数字实体登记闭环（V6 + 三处文档登记）· T3-2 = WHATWG C1 映射表参数化（V5）。
样例：7 个新增入库样例（gen-samples 生成 + manifest 字节锁，见 §3）；V2-2 的截断 PDF 与 V5/V6 的实体串页内现造（不入库）。

| 编号 | 断言 | 标准 | 当前（基线 = 批 3 未实现；契约先红 → **批 3 已实现：全绿**） |
|---|---|---|---|
| V0 | 7 个新增样例存在 + manifest 字节锁（×7） | 大小/SHA 与 manifest 一致 | 🟢 绿（本机实测 7/7 一致） |
| V1-1 | `BM` / `GIF89a` 前缀的纯文本（含分号结尾）、无帧或截断的 GIF、色表或数据块越界、块内假结束符 | 纯文本返回 `{ type: 'text' }`，其余反例不得判为图片 | 🟢 绿（旧实现将 `GIF89a plain text;` 误判为 GIF） |
| V1-2 | 真 1×1 BMP / GIF（`sample.bmp` / `sample.gif`）及 GIF87a、局部色表、跨 64 KiB 注释、多帧、尾部混合填充和附加元数据（含分号） | `{ type: 'image', detail: 'bmp'\|'gif' }` | 🟢 绿（旧实现将带填充的 GIF 误判为二进制） |
| V2-1 | 负例：正文提到 `%PDF-1.4` 的纯文本（`sample-pdf-mention.txt`） | `{ type: 'text' }` | 🟢 绿（**先红实测**：`sniff` 直跑 → `pdf`；批 3 补「版本形态 + `obj`/`%%EOF` 证据」后判 `text`） |
| V2-2 | 正例守护：真 PDF（`sample.pdf`）+ 截断到 `obj`（无 xref/`%%EOF`）的 PDF | `{ type: 'pdf' }` | 🟢 绿（本机 `sniff` 直跑） |
| V3 | 大写 `<META CHARSET="big5">` 的 Big5 HTML：`decodeText` + `convert` | 含「中文測試：DOC2MD-BIG5-UPPER-2026」且无 U+FFFD | 🟢 绿（**先红实测**：`decodeText` 直跑 mojibake `いゅ代刚…`——`indexOf('<meta')` 大小写敏感漏检；批 3 改 `headTxt.toLowerCase()` 后命中） |
| V4 | docx 图片 alt：`descr` 优先 / 空 `descr` 回落 `name`（去扩展名）（`sample-image-alt.docx`） | `![ALT-FROM-DESCR-2026](assets/…)` + `![fallback-name](assets/…)` | 🟢 绿（**先红实测**：旧实现 alt 取 `name` → 首个 alt = `ignored-name`；批 3 改为 `descr` 优先后实测通过） |
| V5-1 | WHATWG C1 映射表 27 项（表驱动逐条） | `&#<0x80–0x9F 已映射码点>;` → 规范映射字符 | 🟢 绿（2026-09-14 captain 实跑 + 2026-09-15 全量复跑；`htmlToMarkdown` 的 `DOMParser` 实现 WHATWG 数字字符引用结束状态） |
| V5-2 | 未映射 5 项（0x81/8D/8F/90/9D） | 保留对应 C1 码位 | 🟢 绿（同上：未映射码位保留，不吞字） |
| V6-1 | 数字为 0 / 孤立代理 / 越界（`&#0;` / `&#xD800;` / `&#x110000;`） | `U+FFFD`（WHATWG 数字字符引用结束状态） | 🟢 绿（2026-09-14 captain 实跑 + 2026-09-15 全量复跑；T3-1 锚点） |
| V6-2 | 输入流 `U+0000`（**现状锁**） | 当前**被丢弃**（`A` + U+0000 + `B` → `AB`）；规范要求 `U+FFFD` | 🟢 现状锁（2026-09-14 captain 实跑真值 = `AB`）；规范偏差 **low** 已登记（§7 ④a），待拍板，**本批不修** |
| V6-3 | `&#x;`（缺失位数）（**现状锁**） | 当前输出 `U+FFFD`（`A` + `&#x;` + `B` → `A` + U+FFFD + `B`）；规范要求原文回填字面 `&#x;` | 🟢 现状锁（2026-09-14 captain 实跑真值 = `A` + U+FFFD + `B`）；规范偏差 **low** 已登记（§7 ④b），待拍板，**本批不修** |

**范围说明**：① V1/V2 不绑定实现路径（结构校验写法自由），只锁「负例判 text、正例仍判 image/pdf」；
② V3 只要求大写标签/属性命中（不要求扩展 charset 表）；③ V5/V6 走 `htmlToMarkdown`（HTML 引用路径 =
`DOMParser`）——docx/xlsx 自解析路径的实体语义另由 V6-3 注释与 T3 登记说明，不在本批断言内；
④ V1–V4 的**先红**由本机离线（`node` 直跑 `src/sniff.js` / `decodeText`）与样例静态推导登记；V5/V6 由 captain **2026-09-14 统一实跑**。
**批 3 已实现（提交 B `fc6cfa8`）→ 本组现为全绿**：V0 / V1-1 / V1-2 / V2-1 / V2-2 / V3 / V4 / V5-1 / V5-2 / V6-1 全 ✔
（2026-09-15 全量复跑实测：**233 tests / 231 pass / 0 fail / 2 skip**——2 处 skip 为不入库的第三方样例 real-cid-paper 相关组）；
V6-2 / V6-3 按实测真值收敛为**现状锁 + 规范偏差登记**（见 §7 ④），**非缺陷**。

### 契约组 W — OCR 输入质量：预缩放 / 版面模式 / 质量信号（v0.1.6，2026-09-15 真机 4 张样张实测驱动；契约先红）

口径（用户 2026-09-15 拍板，逐条有实测支撑；证据链 `.私档/项目/真机OCR复现/grid-20260915/`）：

1. **大图预缩放**：长边 > 1500px 的图先等比缩到长边 1500px（**只缩不放**）。依据：12.6MP 真机照片实测 —— 原图 + 默认 PSM 6 探针 **2/5** → 50%/35% 缩放 + PSM 3 **5/5**，且耗时降 30–60%（6.7s → 4.1s）；更小的 ≈1024px 反而变差（12/16）→ 取 1434–2048 区间。
2. **显式设置 PSM 3（AUTO）**：tesseract.js 的**隐式默认是 6（SINGLE_BLOCK，不做版面分析）**，与 tesseract 命令行默认（3）不同。实测：默认 6 在「图旁正文」与「90° 旋转页」两例上分别**整段 / 整页崩**；PSM 4 在旋转页只剩 4–7 字符；PSM 3 在 4 张上**从不最差**，且是旋转页**唯一可读**配置（**旋转无需 OSD 词典资产**）。
3. **质量信号**：低置信度（既有，`conf < 60`）+ **高拉丁占比**（新增）——仅在含足量中文（CJK ≥ 20）且 `拉丁/(CJK+拉丁) > 0.4` 时提示「版面或方向问题」，以免把纯英文图误报。

实现 = `src/ocr.js`（`OCR_PSM` / `MAX_OCR_EDGE` / `prepareOcrImage`）+ `src/convert.js`（`imageConvert` 接入 + `ocrWarnings` 增判据）。

| 编号 | 断言 | 标准 | 当前（基线 `10930d9`，契约先红） |
|---|---|---|---|
| W1 | 行为级：worker 创建后须被**显式**设置 `tessedit_pageseg_mode=3`（假 worker 记录 `setParameters` 入参） | 至少一次 `setParameters` 且值为 3 | 🔴 红（先红实测 `params=[]`——产品从未设置过 PSM）→ 🟢 绿 |
| W2 | 行为级：3000×2000 输入 → 交给 `recognize` 的位图长边 ≤1500px 且宽高比保持 | 长边 ≤1500 且 宽/高 ≈1.5（±0.05） | 🔴 红（先红实测 `{w:3000,h:2000}`）→ 🟢 绿 |
| W3 | **守护**：800×600 输入不得放大（只缩不放） | 尺寸原样 800×600 | 🟢 绿（防过度修正） |
| W4 | 行为级：中文 43 字 + 拉丁乱码 59 字符 → warnings 须提示版面/方向 | 命中 `/(版面\|方向)/` | 🔴 红（先红实测 `warnings=[]`）→ 🟢 绿 |
| W5 | **守护**：正常中文 + 置信度 90 → 不得出现该提示 | 不命中 | 🟢 绿 |
| W6 | **守护**：纯英文图（`sample.png` 形态）+ 置信度 93 → 不得出现该提示 | 不命中 | 🟢 绿（拉丁占比必然高，但 CJK=0 → 不得判版面问题） |

**先红 → 后绿**：**先红** = 只跑组 W → `tests 7 / pass 3 / fail 4`（W1/W2/W4 + 组壳红；W3/W5/W6 按设计保持绿）；**后绿** = 全量 **240 tests / 238 pass / 0 fail / 2 skip**，产物 `119,699 B` / SHA `3D044AA0…4DB0`（blob `4adb0c82…`）。
**连带修正**：组 R 的 R3 假 worker 需补 `setParameters` 空实现（**测试桩随接口升级，R3 断言期望值一字未动**）。
**未进快契约（登记）**：真 OCR 的端到端**效果**不入快契约（保确定性与时长 ~51s）——本批口径由 4 张真机样张的**离线网格证据**支撑（证据链目录），契约组只锁「配置 + 行为契约」；端到端由 Linux 侧独立验收覆盖。

### 契约组 X — OCR 方向重试（v0.1.7，2026-09-15 产品路径实测驱动；契约先红）

**根因（实测）**：tesseract 的 AUTO 版面分析**只认一个旋转方向** —— 同一张接近真实比例的页面夹具（10 行中文，旋转后 1900×1400，与真机旋转照片同形）：顺时针转 90° → CJK **118/123**（可读）；**逆时针转 90° → CJK 7**（整篇乱码，conf 24）。产品路径（真 chromium + 真 OCR）复现一致，且对失败方向**再顺时针转 90°** 即读回（CJK 118）。

**口径（用户 2026-09-15 拍板）**：

1. **触发 = 与 `ocrWarnings` 完全同一口径**（会提示 → 就重试；"提示即行动"）⇒ **成本只落在坏例上**（好结果不重试）。
2. **动作 = 顺时针旋转 90° 重试一次**（`rotateImage90`）；**不引入 OSD 词典资产**（用户明确否决 +10MB 方案）。
3. **只重试一次**（无循环）/ **取更优的**（按写死打分 `conf − 100 × 拉丁占比`，不许"后到的赢"）/ **阈值写死**（`OCR_CONF_MIN=60` · `OCR_CJK_MIN=20` · `OCR_LATIN_MAX=0.4`，不做可调参数）。

实现 = `src/ocr.js`（`rotateImage90`）+ `src/convert.js`（`imageConvert` 重试；`ocrOnce` / `cjkLatin` / `ocrScore` / `poorOcr` + 阈值常量）。

| 编号 | 断言 | 标准 | 当前（基线 `347eaa5`，契约先红） |
|---|---|---|---|
| X1 | 行为级：首次差（conf 22）→ 须重试一次，且最终取更优 | `recognize` 次数 === 2 且 markdown === 第二次 | 🔴 红（先红实测次数 **1**）→ 🟢 绿 |
| X2 | **守护**：首次好（conf 88）→ **恰好 1 次** `recognize` | 次数 === 1 | 🟢 绿（"成本只在坏例上"） |
| X3 | 行为级：重试输入须是**旋转过**的图（位图宽高互换） | `b.w===a.h && b.h===a.w` | 🔴 红（先红实测只有 1 次尺寸记录）→ 🟢 绿 |
| X4 | **守护**：两次都差 → 取分高者、不崩、仍给 warnings | markdown === `garbage B`（25 > 20） | 🔴 红 → 🟢 绿 |
| X5 | **守护**：首次"中文 + 高拉丁占比"（= 会提示版面/方向）同样触发重试 | 次数 === 2 且取更优 | 🔴 红 → 🟢 绿 |

**先红 → 后绿**：**先红** = 只跑组 X → `tests 6 / pass 1 / fail 5`（X1/X3/X4/X5 红，X2 守护绿）；**后绿** = 全量 **246 tests / 244 pass / 0 fail / 2 skip**，产物 **120,988 B** / SHA `E5037CE1…`。
**产品路径三态实测（真 chromium + 真 OCR，本侧实跑）**：正立 CJK **118**（1288ms，不重试）/ **逆时针 90° CJK 7 → 重试后 118**（2263ms ≈ 1.75×，只在此坏例付费）/ 顺时针 90° CJK **118**（873ms，不重试）。
**副作用（已实测，用户拍板接受）**：坏例耗时约 **1.75×**。
**过程教训（登记）**：首次产品路径验证**被 Service Worker 的离线回退骗过**（本地服务未起来时 SW 用预缓存旧 `index.html` 顶上，页面正常但跑的是旧代码）→ 换端口（新 origin）后无干扰；另：最初的自造夹具（单行、22:1 长宽比）两个方向都失败，**差点得出"方向无关"的错误结论** —— 夹具保真度决定结论正确性。

### 契约组 Y — 大文件路径：产物守卫（先绿）+ 解析量/耗时（先红）（2026-09-18；设计见 `docs/大文件路径专项-验收判据-20260917.md`）

**背景**：为 **1000 行**的输出付了**全量解析**的代价 —— 桌面实测（真 Chromium，见 `docs/大文件路径专项-桌面实测-20260918.md`）：
`4-mid-large`（35.9 MB / 25 万行）**55–67 s** · `3-big`（47.4 MB / 43.6 万行）**69–99 s**，浏览器私有提交**增量 +6.4–7.4 GB**；
而 `1-small`（154 KB）与 `2-mid`（773 KB）**22–25 ms** 秒过（D4 指名口径下页面内存 **6–7 MB**）。

| 断言 | 内容 | 性质 | 当前状态 |
|---|---|---|---|
| **Y1** | 四档 md **字节 + SHA256** = 冻结基线（D1：产物逐字节不变） | **先绿守卫** | ✅ **绿**（小档基线 2026-09-18 沿用；**大档 2026-09-19 重冻**，见下「口径变更登记」） |
| **Y2** | `meta.scan.bytes ≤ 8 MB` 且两档差 ≤ 10%（D2，证明"与规模无关"） | **先红** | ✅ **绿**（2026-09-19 流式化落地；实测两档 `802,816 B`（Node）· 浏览器 3-big `851,968 B`，**差 0%**） |
| **Y3** | 25 万 / 43.6 万两档 `convert < 5000 ms`（D3） | **先红** | ✅ **绿**（2026-09-19 实测：浏览器 3-big **441–535 ms**、Node 44–85 ms；旧值 55–99 s） |
| **Y4** | 负对照：切回旧实现后 Y2/Y3 必红，随后完整还原 | 手工 | 已并入 **Linux 独立验收单**（做法见 §7） |

**冻结基线（2026-09-20 卡 007 再冻：三档变、一档不变）**：
`1-small` **61,990 B** / `0B48F22474116D5CEFC2D8A615D49C013DB0722F19794AB1409BC0555D8950EE` ·
`2-mid` **23,611 B** / `BD38B16DFE570EFA811819F4DB7E878EB1CB0E0A7B2BA3C35A5249FEB6661F04`（**一字不变**）·
`4-mid-large` **352,023 B** / `37FE03E76A13999D93B16B8E90B6013D82360F3CB8621D3337E2CE10A1B2F381` ·
`3-big` **352,027 B** / `2D064C9304FFBA22D33E373CE3C09F6CE6C153D6388FB683E778251290A0AF59`。

⚠️ **口径变更登记（2026-09-20，卡 007；用户 2026-09-20 拍板「没做先做」+ 给定"渲染层"口径）**：渲染层开始把
「有效数字 > 15 位」的数值字面量按 **15 位有效数字**显示（治浮点长尾，见 §2 **契约组 G9**）⇒ 三档产物字节变、**一档不变**：
`1-small` 66,140 → **61,990**（−4,150 B；窗口内 **266** 个长尾，**259 个在 C 列**）·
`2-mid` **0 B**（窗口内长尾 **0 个** ⇒ 天然干净对照）·
两档大档各 **−732 B**（窗口内长尾 3,039 个，但 **D/J/K ≈2,989 个是 17 位日期序列号 + 日期样式 ⇒ 走日期路径、不受影响**；
真正变的是 **R 列 50 个** —— ⭐ **正是卡 002 记的「50 行」**）。**旧值（66,140 / 352,755 / 352,759 与三个对应 SHA）保留作历史，勿再当基线引用。**
> **判据依据**：卡 007 的 baseSource 明写「**必答题 1 实测有长尾 ⇒ A5 改写为「新值 + 逐档说明」**」—— 本登记即该分支的落地；
> 且本卡**未改任何夹具**（`fileBytes` 四档全部不变），只改**显示**。

⚠️ **口径变更登记（2026-09-19，用户拍板「选项 1」；卡 002）**：两档**大夹具的原冻结值（`4-mid-large` 339,912 B /
`F90DCE36…` · `3-big` 352,029 B / `C2C41F5A…`）是「库回退路径」（`read-excel-file`）的产物** —— 撤 4 MB 护栏前
`sharedStrings` compSize 16.4 / 10.4 MB > 4 MB ⇒ 自解析路径 throw ⇒ 走库路径。**撤护栏（本卡明文要求）后大档改走
流式快路径**，而两条路径对这些文件**本来就不等价**：`4-mid-large` 表宽 **18 → 22 列**（1001 行里 **951 行前 18 列
逐字符相同**，另有 3 行在 20+ 列有真实数据）。
⚠️ **2026-09-19 更正（手机侧真机实测推翻我方初判 —— 留痕，旧说法作废）**：初判写成「快路径按 **`c@r` 列号归位**（2026-09-10 拍板、组 S3 守着）造成的**语义差异**」；**实测根因是旧路径丢数据** —— 夹具**声明** `<dimension ref="A1:R250001"/>`（18 列）而**实际存在 A–V（22 列）单元格，且 S–V 四列有真值**（实测首行 `DRIVECAPACITY=482547666944` / `FREESPACE=244628843904` / `USEDSPACE=458084823040` / `RESERVEDSPACE=5499568128`），**旧路径按声明宽度取宽 ⇒ 静默丢弃 4 列真数据**，快路径按实际单元格算宽 ⇒ **找回**。
⇒ 该变更是**修数据丢失**（方向正确），**不是"改口径"**（证据：`.私档/验证/手机实测-20260919-大文件流式化/`，交换仓 `phone/20260919-大文件流式化取证` = `3584783`）。
**流式化本身零字节变化**：等价性台（旧快路径（仅关护栏）vs 新流式）⇒ **四档 markdown 逐字节相同**（已证，见
`docs/任务台账.md` 卡 002 回执）⇒ 变的是**走哪条路径**，不是"读出来什么"。**旧值保留作历史，勿再当基线引用。**

⚠️ **夹具不入库**（35.9 MB / 47.4 MB；同 `real-cid-paper.pdf` 先例，2026-09-10 拍板）：默认目录 `.私档/传输-手机-20260918/`，
可用环境变量 `DOC2MD_BIG_FIXTURES` 指向仓内或仓外目录。仅 `npm run test:fixtures` 运行本组，
缺少任何一档均失败。命令将组壳与 Y1–Y3 的 TAP 对照 `docs/BASELINE.json` 中的 `local_with_fixtures`。
日常 `npm test` 与 CI 始终整组跳过 Y，按 `ci_clean_checkout` 对账。历史记录中带夹具全量的数字不再适用。

⚠️ **D4（内存）不在本组**：其指名口径 `performance.measureUserAgentSpecificMemory()` 需 `crossOriginIsolated`（COOP/COEP 响应头），
而 `tests/lib/server.mjs` 未开 ⇒ D4 按「**修后再测**」处理（小档地板已实测 6–7 MB，200 MB 目标站得住）。
⚠️ **Y1 基线是「本构建」产物**（含首行截断注释，L4c 形态①）：实测**跨环境确定** —— 手机侧旧构建产物 = 本基线**剥离首行注释后**逐字节相同（差 115 B，已完证）。

### 契约组 Z2 — 「保存」环节的原生/浏览器分流（卡 010；2026-09-20 契约先红）

来源：卡 008 的实测输入 —— **`A4 ❌ 红`**（Capacitor WebView 里 `<a download>` **静默无反应**；源码级根因 = `com/getcapacitor/**` 无 `DownloadListener`，`Download/` 里没有任何产品写出的 `.md`）+ **`A7 ✅`**（原生插件骨架 `Doc2mdNative.saveText` 已能写进 MediaStore.Downloads）。卡 010 用户拍板 **A**：**Web 侧 feature-detect**（行为差异写在 `src/` 里可读），**Web 行为不变**。

**口径（写死）**：
- 探测放**点击时**（不是加载时）：`window.Capacitor.Plugins.Doc2mdNative` 存在**且 `saveText` 是函数** ⇒ 走原生；否则 `<a download>`。**「插件对象存在」≠「能保存」**（负例 Z2-3 守着）。
- 接入两条**文本**路径：`downloadMd`（纯文本 .md）与 `downloadMdEmbedded`（图片内嵌 .md）；⚠️ **`downloadZip`（二进制 zip）未接** —— 插件目前只有文本写入（二进制需另立卡）。
- 原生保存失败**不静默**：状态栏报「保存失败：…」（「静默无反应」正是本卡要治的病）。

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| Z2-1 | **Web 侧不变**：无 Capacitor ⇒ 点「⬇ 下载 .md」仍走 `<a download>`，产物含令牌 | download 事件 + 产物内容 | 🟢 绿（先红阶段即绿 = 回归闸基线） |
| Z2-2 | **APK 分支接线**：注入合法桩 ⇒ 调 `saveText({filename,text,mime})` 且**不再**产生 download 事件 | 桩收到 1 次调用 + 无 download | ✅ 绿（先红：`调用次数=0`） |
| Z2-3 | **负对照**：Capacitor 在但 `saveText` 不是函数 ⇒ 回落 `<a download>`，且**不调用任何插件方法** | download 事件 + 调用数 0 | 🟢 绿（先红阶段即绿） |
| Z2-4 | **一处真相（源码级）**：`src/ui.js`（卡 092 拆分后载体迁移至 `src/ui/**/*.js` 全目录拼接 + 语料非空守卫）与产物 `index.html` 里都可读到 `Doc2mdNative` / `saveText` / `Capacitor`；且探测**必须查 `typeof … === 'function'`** | 正则 + 字面量 | ✅ 绿（先红：`src/ui.js：读不到原生插件名 Doc2mdNative`） |

⚠️ **证据分层（卡面 A4 明文要求 —— 别把「CI 绿」当成「APK 通了」）**：
- **进 CI 的**：Z2-1 / Z2-3（Web 不变）+ **Z2-2（用桩模拟原生桥 = APK 逻辑进 CI 的唯一手段）** + Z2-4（源码级）。
- **只能真机的**：**卡 010 的 A1**（APK 里点「⬇ 下载 .md」⇒ 文件真落到用户可见位置，真机 `ls` 铁证）—— 本组**不替代**它。

**两相实测（本机 · 卡 010）**：**先红** = `node --test --test-reporter=tap --test-name-pattern="契约组 Z2" tests/contract_v1.test.mjs` → `tests 5 / pass 2 / fail 3`（exit 1；红的是 **Z2-4** 与 **Z2-2**）；**后绿** = 同断言全绿、全量 **302 / 300 / 0 / 2**（带夹具）/ **299 / 296 / 0 / 3**（干净检出，CI 侧待本轮推送对账）。

### 契约组 Z3 — 「保存」环节不再静默（卡 011；2026-09-20 契约先红）

来源：卡 010 §十一 的卡片材料（一手实测驱动：异机抽查中 NEO7「转换成功、点保存后状态栏一字未变、`Download/` 无文件」）。
⚠️ **只做「不再静默」，不修根因**（根因 = 那台机器上「插件为何未注册」**另立卡**，需那台设备 `logcat`）。

**口径（写死）**：两条分支都以 `isNativeRuntime()`（`Capacitor.getPlatform() !== 'web'`）为前提 —— 原生壳里 `<a download>` **静默无效**（卡 008 A4 反证 + 源码级 `com/getcapacitor/**` 无 `DownloadListener`）⇒ 「做不到」必须**明说**：
- **洞 A**：原生壳 + **探测不到插件** ⇒ 状态栏「保存失败：本机未加载保存插件，文件未保存」，**不回落**（回落 = 静默）；
- **洞 B**：原生壳点 **zip 主按钮** ⇒ 状态栏「本机（APK）暂不支持 zip 保存，请改用「🖼 下载 .md（图片内嵌）」」（替代路径本来就有，用户只是不知道）。
  ⚠️ **2026-10-17 卡 055 口径更正（P1=A · zip 原生接线）**：zip 在 APK 上**已经能存**（原生插件新增二进制分块写入
  `beginBinary`/`appendBinary`/`endBinary`）⇒ 洞 B 的触发条件由「原生平台」收窄为「原生平台 + **插件没有二进制写入能力**」
  （老 APK / 未注册），文案随之改成如实的**能力边界**：「保存失败：本机（APK）未提供 zip 写入能力，请改用「🖼 下载 .md（图片内嵌）」」。
  ⛔ 「暂不支持 zip 保存」在接线后已是**假话**，断言层面**反向钉死**（Z3-2 里加 `!status.includes('暂不支持')`）。
  洞 B 的**契约意图**（不静默 + 给替代路径）不变。
- 文案**表驱动**（`NATIVE_LIMIT`）；**Web 侧行为完全不变**（回归闸 = 组 Z2-1 / 组 I4，**旧断言一字未动**）。

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| Z3-1 | 桩 `Capacitor={getPlatform:'android'}`（**无 Plugins**）⇒ 点「⬇ 下载 .md」出现可见提示且**无下载事件** | 状态栏含「未加载保存插件」+ `dl === null` | ✅ 绿（**先红**：`仍走了 <a download>`） |
| Z3-2 | 同桩 + 带图文档 ⇒ 点 zip 主按钮出现「**未提供 zip 写入能力**」+「图片内嵌」且**无下载事件**；⭐ **且不得再说「暂不支持」**（卡 055 口径更正） | 文案 + 反向断言 + `dl === null` | ✅ 绿（**先红**：`zip 仍走 <a download>` / 卡 055 先红：文案仍是旧的"暂不支持"） |
| Z3-3 | ⭐ **A8（第二轮）**：桩 **含 Plugins** 且 `saveText` **resolve** ⇒ 状态栏出现**成功回话**（**含文件名**）且无下载事件 | 含「已保存」+ 文件名 + `dl === null` | ✅ 绿（**先红**：`写入成功后状态栏无成功回话…实际="完成：共 1 个文件。"`） |
| Z3-4 | ⭐ **A9（第二轮）**：桩含 Plugins 但 `saveText` **reject** ⇒ 可见失败提示，且**不回落** `<a download>` | 含「保存失败」+ `dl === null` | 🟢 绿（**先红阶段即绿 = 免费绿**：实现早已覆盖，本条把它**钉成断言**） |
| Z3-5 | ⭐ **卡 055**：桩含二进制三方法 ⇒ 点 zip 主按钮**走分块直写**（`beginBinary`→ N×`appendBinary`→`endBinary({commit:true})`）；拼接后字节以 `PK\x03\x04` 开头且总长 > 700,000 B；成功回话用**插件回报的真实文件名**（桩返回 `sample-images.zip (1)`）；**无下载事件** | 块数 ≥2 + 头部字节 + 总长 + `mime=application/zip` + 状态栏含真实文件名 + `dl === null` | ✅ 绿（**先红**：`beginBinary 未收到请求文件名，实际=null`） |
| Z3-6 | ⭐ **卡 055**：桩的 `appendBinary` **reject** ⇒ 界面**明说失败**、**不得显示成功**、并**回滚**（`endBinary` 收到 `commit:false`） | 含「保存失败」+ 不含「已保存」+ `commit === false` + `dl === null` | ✅ 绿（**先红**：状态栏仍是旧的"暂不支持"，且 `commit` 从未被调用 ⇒ `null`） |

**两相实测（本机 · 卡 011）**：**第一轮** 先红 `tests 3 / pass 0 / fail 3` → 后绿全量 **305 / 303 / 0 / 2**（带夹具）/ **302 / 299 / 0 / 3**（干净检出，已由真 CI run 对账）；**第二轮（A8/A9）** 先红 `tests 5 / pass 3 / fail 2`（红在 **Z3-3**，Z3-4 免费绿）→ 后绿全量 **307 / 305 / 0 / 2**（带夹具）/ **304 / 301 / 0 / 3**（干净检出，已由真 CI run `35520749619` 对账）。

**两相实测（本机 · 卡 055）**：**先红**（只改断言、未改实现）`node --test --test-reporter=tap --test-name-pattern="契约组 Z3" tests/contract_v1.test.mjs` → `tests 7 / pass 3 / fail 4`（红在 **Z3-2 / Z3-5 / Z3-6**，各自的红原因与预期一致：旧文案仍在 / `beginBinary` 从未被调用 / 无回滚）→ 同命令**后绿** `tests 7 / pass 7 / fail 0 / skipped 0`。
> ⚠️ **本组的口径变更登记（卡 055 · 用户已拍 `P1=A`）**：Z3-2 的**断言条件变了**（把「暂不支持 zip」换成「未提供 zip 写入能力」+ 反向断言）——这是**改口径**，授权来源 = 卡 055 的 §0「用户已拍 `P1=A`」+ §1 目标（"把 native 分支从明说 + return 改成真的存"），⛔ 不是执行线自行放宽。新增的 Z3-5/Z3-6 把**新行为**（分块直写 / 失败回滚）钉成断言。

### 契约组 Z4 — 保存反馈必须落在**当前视口内**（卡 011 **第三轮** · `A10`；2026-09-21 契约先红）

来源：**用户真机实测打回**（卡面「修订记录 #2」原文）——「这个下载反馈不明显，**以保存那行字太小**，而且**我试了多个文件**，以保存那个**在最上面的文件的上方，根本看不见**，要**滑屏幕到最上面**才看得到那个小字」。

⚠️ **本组存在的原因 = 上一轮的判据不够**：`A8` 只写了「**可见**成功提示」—— **"可见"没定义相对谁**；而第二轮的验收样本恰好是**单文件**（页面短到不用滚）⇒ **条件绕过了缺陷**，于是"三面全绿"与用户的感受**同时为真**。⇒ 本组把「**可见**」口径钉死为「**落在 `window.innerHeight` 内**」，并且**必须先造出用户的现场**（多文件 + 滚到底）再断言。

**口径（写死）**：
- **载体**：`fixed` 定位的浮层（**Material Snackbar 形态**：底部 · 浮于内容之上 · 单行 · 自动消失 6000ms），**自己写不引库**（需求只有 1 成功 + 1 失败文案，候选库的可配置性一条都用不上；引库还要过 `licenses.md` + 交付面审计 + APK 体积三道门）；**样式写在 `src/ui.js` 里懒创建**，**不动 `src/template.html`**（那是两端共享模板，加原生专用 CSS = 动了 Web 的样式表）。
- **适用范围**：**只加在原生分支**。Web 侧浏览器**自带**下载完成反馈 ⇒ 再加一层 = 一个动作两条成功提示（用户原话「这样 web 不就有两个下载成功反馈了？」）。
- **字号下限**：≥ **14px**（用户抱怨的另一半是"字太小"）。
- ⚠️ **"可见"判据必须三层，缺一层就可能恒真**：元素**存在** → `display !== 'none'` → **`rect` 非零**（`display:none` 的元素 `getBoundingClientRect()` 全 0，只判"落在视口内"必过）。

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| Z4-0 | ⭐ **现场前提**（不是结论）：3 文件 ⇒ 3 张卡 + 滚到底 ⇒ 旧载体 `#status` **已在视口外** | `actionRows === 3` + `scrollY > 0` + `statusInViewport === false` | ✅ 绿（**先红阶段即绿** —— 它是"现场成立"的证明；不成立则 Z4-1 退化成恒真） |
| Z4-1 | 原生桩 + 3 卡 + 滚到底 ⇒ 点**最后一张卡**的「⬇ 下载 .md」⇒ 提示必须**落在视口内** | `#toast` 存在 + `display≠none` + rect 非零 + `rect.top≥0 && rect.bottom≤innerHeight` + 文案含「已保存」 | ✅ 绿（**先红**：`视口内提示元素不存在 —— 反馈仍只在文档流顶部的 #status 里`） |
| Z4-2 | 提示**字号 ≥ 14px** | `parseFloat(getComputedStyle().fontSize) >= 14` | ✅ 绿（**先红**：同因） |
| Z4-3 | ⭐ **回归闸**：**Web 分支零变化** ⇒ 无 Capacitor 时点保存**仍走 `<a download>`** 且**不出现浮层** | download 事件存在 + `#toast` 不存在 | ✅ 绿（**先红阶段即绿** = 改动前的正确基线；比原 `A3` 闸更强） |
| Z4-4 | 原生桩 **reject** + 多文件 + 滚到底 ⇒ **失败回话同样落在视口内** | `#toast` 存在且 `fullyInViewport` + 文案含「保存失败」 | ✅ 绿（**先红**：`{"exists":false}`） |

**两相实测（本机 · 卡 011 第三轮）**：**先红** `node --test --test-reporter=tap --test-name-pattern="契约组 Z4" tests/contract_v1.test.mjs` → **`# tests 6 / # pass 2 / # fail 4`**（红在 **Z4-1 / Z4-2 / Z4-4**；**Z4-0 与 Z4-3 先红阶段即绿**，各自是"现场成立"与"Web 基线正确"的证明）→ **后绿**全量 **313 / 311 / 0 / 2**（带夹具）/ **310 / 307 / 0 / 3**（干净检出，按同一映射推得，待真 CI run 对账）。

**真机（第三级证据，2026-09-21 · vivo V2573A / Android 16）**：APK **18,965,761 B**，**从 APK 内读出的 `assets/public/index.html` = 137,866 B / `C06F654A…` = 仓库产物逐字节相同**；多文件现场 `cards=3` · `scrollY=1182` · `docHeight=1926` ⇒ **`statusInViewport=false`**（用户抱怨被复现）；**真实触摸**（`adb shell input tap 1080 2394`，打在**第 3 张卡**的按钮上）⇒ 浮层 `exists=true · position=fixed · fontSize=15 · rect={top:674,bottom:720} · fullyInViewport=true`，文案「✅ 已保存到「下载」：card011-a10-3.md」；**截图为证**（状态栏与页面内容同框，`.私档/验证/卡011-真机实测/a10-toast.png`）。


### 契约组 Z5 — `android/` 的 FileProvider **已退役**（卡 013 · `A1`；2026-09-21 契约先红）

来源：卡 012 §八 的 **`R-1`**（实测：`res/xml/file_paths.xml` = `<external-path name="." />` ⇒ 把**整个外部存储**暴露给 FileProvider，而**全仓无调用者**）。

**口径（写死）**：**唯一实现 = 删除** —— 删 `res/xml/file_paths.xml` + 删 `AndroidManifest.xml` 里的 `<provider>`。
⚠️ **为什么不是"收窄"**：既然**没有调用者**，则「真正需要的子路径」= **空集** ⇒ 收窄**没有判定目标**（独立审查者实测：全仓 `FileProvider|getUriForFile` 唯一命中就是那条声明本身）。
⚠️ **为什么要新开一组**：本项目**现有守卫都不覆盖它** —— `G1` 只管 `assets/public/index.html`；`G2` 只解析 `<uses-permission>` ⇒ **不补断言的话，删前删后都"绿"**，那不叫守。
⭐ **本组在 CI 也能跑**（这是它放在契约组而不是 `tools/` 的原因）：`android/` 的这两个文件是**入库**的，不依赖 APK / SDK / 构建产物。

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| Z5-1 | `res/xml/file_paths.xml` **已删除** | `fs.existsSync === false` | ✅ 绿（**先红**：`file_paths.xml 仍存在`） |
| Z5-2 | `AndroidManifest.xml` 里**不再声明** `<provider>`（且不出现 `FileProvider` / `@xml/file_paths`） | 三处均为假 | ✅ 绿（**先红**：`manifest 里仍有 <provider> 声明`） |
| Z5-3 | ⭐ **现场前提**（先红阶段即绿）：**代码面零调用**（`android/app/src/main/java` + `src/` 范围内 `FileProvider`/`getUriForFile` 零命中） | 命中数 = 0 | ✅ 绿（**它是"可删"的依据**，不是结论） |

⚠️ **一条实现细节（本轮现场踩到，写进断言里防再犯）**：`Z5-2` **先剥掉 XML 注释再判** —— 删除处置**本来就该在原位留一句"为什么删"**，而那句话里必然出现 `<provider>` / `FileProvider` / `file_paths` 三个字面量；不剥注释的话，这条断言会被**自己的说明文字**绊红。（旁证：合并后的 manifest 里确实还有 `<provider>` —— 那是 **androidx 自动合并的 `InitializationProvider`**，与我们删掉的那条无关。）

**两相实测（本机 · 卡 013）**：**先红** `node --test --test-reporter=tap --test-name-pattern="契约组 Z5" tests/contract_v1.test.mjs` → **`# tests 4 / # pass 1 / # fail 3`**（红在 **Z5-1 / Z5-2** 与组壳；**Z5-3 先红阶段即绿** = 现场前提成立）→ **后绿**全量 **317 / 315 / 0 / 2**（带夹具）/ **314 / 311 / 0 / 3**（干净检出，按同一映射推得，待真 CI run 对账）。

### 契约组 Z6 — 门面骨架：三 Tab / 功能优先首屏 / 页脚进「关于」/ 文件页空态 / safe-area（卡 056；2026-10-18 契约先红）

来源：批次 2 的门面改造（设计输入 = 原型 v8；用户 2026-10-18 拍板：三 Tab、Tab 名「文件」、外观三档、落点文案）。本组把「首屏长什么样」从设计输入变成**可判条件**。

**口径（写死，三条防「测到 DOM 没测到人眼」）**：

- **「首页不含版本号」只能按面板判**：SPA 只有一份 DOM，`#panel-settings › 关于` 本来就含版本 ⇒ 断言 = `#panel-convert` 文本不含版本 **且** 全页没有 `<footer>`；⛔ 不能按整页文本判。
- **「无虚线拖放框」= 元素仍在、样式不是虚线**：`#dropzone` 不能删（`app.js` 的点击/拖放接线挂在它上面，本卡 inScope 不含 `app.js`），断言取 computed `border-style` 不含 `dashed`。
- **「跟随系统是真监听」必须动态验**：停在「跟随系统」时用 `emulateMedia` 翻系统色，`data-theme` 必须跟着变；选「浅色」后系统转深色**不得**覆盖用户选择。

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| Z6-0 | 底部导航 `role="tablist"` + 恰 3 个 `role="tab"` + 每个 tab 有 `aria-controls` | 源码静态 | ✅ 绿（**先红**：`源码没有 role="tablist" —— 三 Tab 骨架未落地（改前实测 0 命中）`） |
| Z6-1 | 三 Tab 可切换：`aria-selected` 与面板 visible 同步；左右方向键可切；面板有 `role=tabpanel` + `aria-labelledby`；**卡 068 起**：切页按 Material **fade-through**（旧 90ms 出 → 新 210ms 进，两页不重叠；退场层 `pointer-events:none`、`inert`），断言在过渡落定（含动画全结束）后仍须**唯一面板可见且 active 面板 opacity=1**；`#navMarker` 单枚胶囊宽度 = 当前 Tab 宽 − 4、左缘 = Tab 左缘 + 2（280ms 横移后量）；**退场层必须保持原 rect + display**（去掉 `.active` 先重排会闪旧布局；且必须**先快照后退场**，新页在旧页上方时会把旧 rect 推下；**首个子元素也不得位移**——`fixed` 建 BFC 会让原本塌陷的子 margin 突然生效）；断言覆盖**全部 6 个方向** | 运行时 DOM | ✅ 绿（068 扩判据） |
| Z6-2 | 首屏无 hero：无面板内 `header h1` / 无 `.badges`·`.badge` / `#dropzone` 非虚线；app bar 标题 = 「文转MD助手」；选择卡片含「选择文档」+ 格式 + 50 MB + 本地处理；高度 <200px（紧凑卡，不占首屏）；**卡 069（2026-11-19）起首页整体去掉「上次转换」**（用户 2026-11-19 拍板，推翻 2026-10-18（二）§1/§2）⇒ 原「缺「上次转换」区块」与「选择卡沉底在其下」两条判据**作废**（对象已不存在），其余判据原样保留；另补反向判据：`.sect-last` / `#lastTitle` / `#lastEmpty` **不得回来** | 运行时 DOM | ✅ 绿（断言过户逐条见卡 069 回执 §R5） |
| Z6-3 | 页脚信息只在「设置 › 关于」：全页无 `<footer>`；`#panel-convert` 不含版本/许可；`#panel-settings` 含版本与许可 | 运行时 DOM | ✅ 绿 |
| Z6-4 | 文件页空态：`#filesEmpty` 可见 + 含「还没有转换记录」+ `#panel-files` **无** `.card`（⛔ 假数据）；`#goConvert` 跳回转换 Tab（卡 060 更新：空态三分——`filesEmptyCleared` / `filesEmptySearch` / `filesError` 默认全隐藏；搜索框默认收起） | 运行时 DOM | ✅ 绿 |
| Z6-5 | 设置四组齐（外观/历史/反馈/关于）+ 外观三档；跟随系统时 `emulateMedia` 翻色 ⇒ `data-theme` 跟随；选浅色后不被系统覆盖（卡 060 更新：历史组启用——`keepHistorySwitch`（role=switch）+ `clearHistoryBtn` 必须在位） | 运行时 DOM | ✅ 绿 |
| Z6-6 | safe-area 基础：`viewport-fit=cover` + `env(safe-area-inset-top/bottom)` 出现 + 无硬编码 30px 状态栏高度。⭐ **返工 R2（2026-10-18 对抗测试 F4）**：**先剥 HTML/CSS 注释再判**，并带**两个负例**（删真声明 / 只留注释的样本）— 否则注释里的形态能顶替实现 | 源码静态（剥注释） | ✅ 绿 |
| Z6-7 | 主题切换走 **View Transitions 圆形揭幕**（`startViewTransition` 被调用 + `::view-transition-new(root)` 动画在场；老内核降级但主题必须落定） | 运行时 DOM | ✅ 绿 |
| Z6-8 | 反馈组「错误报告」= **导出诊断日志**（`doc2md-<yyyyMMdd>-<HHmmss>.log`）：含标题/版本/环境/事件；⛔ 不含文件名、路径、内容 | 下载事件 + 内容 | ✅ 绿 |
| Z6-9 | ⭐ **多选转换不再逐条滚动**：一批（3 个文件）只定位一次（`scrollIntoView` 调用数 = 1） | 运行时 DOM | ✅ 绿 |
| Z6-10 | **卡片外观统一**：设置页行分组由 `.list` 容器裁圆角；行自身边框/四角必须为 0 | 运行时 DOM | ✅ 绿（**先红**：`设置页行分组容器不足（应为 历史/反馈/关于 各一个）：0`） |
| Z6-11 | ⭐ **monochrome / Splash 不得来自默认模板**（对抗测试 F1/P0 守卫）：① `drawable-v24/ic_launcher_foreground.xml`（Android Studio 机器人模板）**不存在**；② monochrome 不含机器人路径特征（`M66.94,46.02`/`62.94,56.92`/`45.06,56.92`）且 两条 pathData 长度为 495、131；③ 深浅两套 `styles.xml` 的 `windowSplashScreenAnimatedIcon` 必须指向 `@drawable/ic_splash_mark`，**不得**是 `@drawable/ic_launcher_foreground` | 源码静态 | ✅ 绿（**返工 R1**；旧状态会红：模板存在 + monochrome 逐字节等于机器人路径） |

Z6-11 冻结深夜天青 V 的 monochrome XML、五档前景 PNG 与两份启动图的 SHA256，逐条核对两条规范化路径和长度，保留防机器人模板及旧引用负例。

**用户 2026-10-18 真机反馈的三处校正**（同批落地，均由断言锁住）：
1. **「错误报告」的定义校正** —— 用户原话：「我想的是点错误报告后会下载一个 app 的日志文件。跳转的话 github issue 一个就够了」⇒ 反馈组改为「导出诊断日志 + 单一 GitHub Issues 入口」（原先两个都是跳转链接，其中"错误报告"跳的是 `issues/new`，属实现方对 A6 的误读）。日志只收版本/平台/错误文案/耗时，**不收文件名与内容**（隐私裁量写进代码注释与 Z6-8）。
2. **浮层（Toast）遮挡底栏** —— 6s 且压在 `position:fixed` 的底部导航上 ⇒ 改为 **3.2s** + 底边 = 导航高度 + 12px（`pointer-events:none` 原本就有，可点穿但"看不着"）。
3. **多选转换逐条滚动** —— 每个结果 `scrollIntoView` 一次，正在看上面那张的人被拽走 ⇒ 改为**一批结束定位一次**（Z6-9）。

**两相实测（本机 · 卡 056）**：**先红**（把 `index.html` 换回改前产物 = 146,624 B）⇒ `node --test --test-reporter=tap --test-name-pattern="契约组 Z6" tests/contract_v1.test.mjs` → **`# tests 8 / # pass 0 / # fail 8`**（红在 **Z6-0**：`源码没有 role="tablist" —— 三 Tab 骨架未落地（改前实测 0 命中）`，其后子测试随之全红）→ 恢复新产物（162,472 B / `0CD1DAE6…`）**后绿 `8 / 8`**。

### 契约组 Z7 — Markdown 渲染预览（卡 058；2026-10-18 契约先红）

来源：卡 058（A7.7 / `B017`）。口径 =「结果文件卡 → 点开全屏查看器（预览 / 原文只读）」；渲染器 `marked@18.1.1` + 消毒器 `DOMPurify@3.4.17` 同源 vendor；图片零外发；**冷启单次**（新页面首次 mount，不预热、不取最小）首屏 <500ms；结构预算 = 块 / 表格行 / 内联标记数 + 字符 256 KB 上限（v0.2.1 退回重修）。续渲染后全文完整（R2 · 2026-10-20 拍板 B 方案；2026-10-21 对齐裁决；2026-10-21 二轮复验退回后升级结构预算）；分段 = 首段字符预算内按结构预算提前切 +「继续渲染（剩余约 X KB）」按需追加，完成显示「已全部渲染」；**4 MB 原始总上限保留**（超出即明示截断，沿用旧提示语义）；单图 ≤2 MB 不变。R1（2026-10-20 对抗测试 P0）新增 **A14：7 类媒体载体零外发**（Z7-10…Z7-16）；v0.2.1 新增 **A17/A18/A19**（冷启单次 / 引用定义等价 / 单行大文档）。结构阈值（块 900 / 表行 240 / 内联标记 12000）为**本项目自定**、按冷启实测校准，非行业标准（先搜后做：CommonMark 引用定义可出现在任意位置；Streamdown 的流式分块思路只借鉴、不引入依赖）。

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| Z7-0 | 前置：`window.marked.parse` / `window.DOMPurify.sanitize` 可用；`__doc2md.renderMarkdown/mountPreview` 已暴露 | 运行时 | ✅ 绿（**先红**：两库与 hooks 均未落地） |
| Z7-1 | GFM 能力：表格 / 任务列表 / 删除线 / 自动链接 / 代码块 / 标题 / 列表 / 引用 | 运行时 DOM | ✅ 绿 |
| Z7-2 | XSS 语料 8 条全部消毒；输出无 `script/iframe/style/on*=/javascript:/svg`；DOMPurify.sanitize 确在链路上（spy 计数 > 0）+ 未消毒负例必红 | 运行时 DOM | ✅ 绿 |
| Z7-3 | 外链 / 相对 / `file:` 图片不发请求（route 计数 0），显示占位；负例证明检测器能抓到外链图 | 运行时 DOM + route | ✅ 绿 |
| Z7-4 | base64 图正常显示；单图 > 2MB 拒绝并提示，且不冻结页面 | 运行时 DOM | ✅ 绿 |
| Z7-5 | 结果行为紧凑文件行（无内嵌预览）；点「查看预览」开全屏查看器；**底栏直接显示等宽的「预览 / 原文」双按钮（深浅底栏控件 48px）**；原文 textarea 只读且与源文本逐字一致、撑满全屏；切回预览 HTML 与首次一致；关闭释放滚动锁；空文本空态 | 运行时 DOM | ✅ 绿（R2 列表化 + R3 过户） |
| Z7-6 | 两容器同输入 HTML 完全相同；`src/ui.js`（卡 092 拆分后载体迁移至 `src/ui/**/*.js` 全目录拼接 + 语料非空守卫）0 处直接调用 marked/DOMPurify | 运行时 + 源码静态 | ✅ 绿 |
| Z7-7 | A8/B（2026-10-20 拍板 + 2026-10-21 裁决对齐 + 2026-10-21 退回重修）：真实结构（≥5,000 块）1MB/4MB **冷启单次首屏 <500ms** + 续渲染后 **token 数 = 全文块数**、完成显示「已全部渲染」、按钮含「剩余约」；**>4 MB 截断明示**；块按空行切，⛔ 不切代码围栏；超大表格允许在行边界切开并明示 | 运行时 | ✅ 绿（v0.2.1 结构预算） |
| Z7-8 | 离线首开：SW v5 PRECACHE 含两库，断网重载后渲染预览可用 | 运行时 + SW | ✅ 绿 |
| Z7-9 | 选择后批量「全部保存」固定条在视口内（不再被顶出屏幕）；`body.has-batch`；按钮文案含「全部保存」；选中计数 = 3 | 运行时 DOM | ✅ 绿（R2 选择驱动） |
| Z7-10 | A14-1 `img[srcset]`：src 为合法 data URI、`srcset` 指 https ⇒ 外域请求 0；输出无 `srcset/sizes` | 运行时 DOM + route | ✅ 绿（R1 新增） |
| Z7-11 | A14-2 `picture>source[srcset]`：source 的 srcset 指 https ⇒ 外域请求 0；输出无 `<picture>/<source>` | 运行时 DOM + route | ✅ 绿（R1 新增） |
| Z7-12 | A14-3 `video[poster]`：poster 指 https ⇒ 外域请求 0；输出无 `<video>/poster` | 运行时 DOM + route | ✅ 绿（R1 新增） |
| Z7-13 | A14-4 `audio[src]`：src 指 https ⇒ 外域请求 0；输出无 `<audio>` | 运行时 DOM + route | ✅ 绿（R1 新增） |
| Z7-14 | A14-5 `input[type=image][src]`：src 指 https ⇒ 外域请求 0；input 只留 1 个 checkbox（text/image 均移除） | 运行时 DOM + route | ✅ 绿（R1 新增） |
| Z7-15 | A14-6 `video[src]`：src 指 https ⇒ 外域请求 0；输出无 `<video>` | 运行时 DOM + route | ✅ 绿（R1 新增） |
| Z7-16 | A14-7 `video>source[src]`：source src 指 https ⇒ 外域请求 0；输出无 `<video>/<source>` | 运行时 DOM + route | ✅ 绿（R1 新增） |
| Z7-17 | A17 冷启单次：四类真实结构（结构化 1MB / 表格密集 1MB / 34 万小段落 1MB / 960KB 单行 + 16 万 `**b**`）首屏均 **<500ms**，输出单次原始值（⛔ 禁止预热+取最小） | 运行时 | ✅ 绿（v0.2.1 新增） |
| Z7-18 | A18 引用式链接等价：定义在 256KB 之后，首段 `[链接][a]` 仍解析为同一 href（全量预扫注入各段） | 运行时 DOM | ✅ 绿（v0.2.1 新增） |
| Z7-19 | A19 单行大文档（960KB，无换行）：出现「继续渲染」且首屏 **<500ms**、首屏文本未吞全文 | 运行时 | ✅ 绿（v0.2.1 新增） |
| Z8-0 | 100 个文件：紧凑行（最大行高 **88px**（卡 068 实测；判据 ≤100））、无每行 `.card-actions`、三点菜单 100 个、面板计数 100、页面高度 ≤20,000px | 运行时 DOM | ✅ 绿（R2 新增） |
| Z8-1 | 单选 → indeterminate；全选 100 / 取消全选；批量条显示/隐藏 | 运行时 DOM | ✅ 绿（R2 新增） |
| Z8-2 | 点选择框/三点菜单不打开预览；菜单「查看 Markdown」打开全屏查看器；`aria-expanded` 同步 | 运行时 DOM | ✅ 绿（R2 新增） |
| Z8-3 | 批量复制多文件按 `===== 文件名 =====` 分段，内容不混段；剪贴板失败不报成功 | 运行时 DOM | ✅ 绿（R2 新增） |
| Z8-4 | 失败行可选中，三点菜单仅有「查看错误 / 复制错误 / 移除」，无预览入口；混合选择时批量保存只处理成功行；**全失败时结果列表必须可见**（卡 066 · F1）：损坏 PDF `%PDF-1.7\nbroken\n%%EOF` ⇒ `#results` 不隐藏、≥1 行可见、行内有文件名 `broken.pdf` 与原因 `Invalid PDF structure`；独立核对转换页全选勾选全部成功行，失败行保持未选 | 运行时 + 保存桩 | ✅ 绿（卡 077） |
| Z8-5 | 从转换页打开统一全屏搜索，按文件名过滤本次结果。核对空词、空态、计数、清除和返回。 | 运行时 DOM | ✅ 绿 |

**卡 077 聚焦测试**（320px）：键盘和点击操作失败卡，查看文件名和原始错误，复制失败时提示手动复制。混合选择时批量复制只取成功行。成功和失败卡均支持单卡移除，计数和剩余选中状态即时同步，已下载文件保留。移除范围为当前结果列表，持久历史沿用原有操作入口。

> **卡 066 · F1 回归断言（2026-11-11 · 卡 065 对抗验收 blocker）**：病根 = `paintSearchChrome()` 只数 `r.success`，全部转换失败时 `visibleCount=0` ⇒ `#results` 整块 `display:none`，用户只看到「完成：0 成功 / N 失败」，看不到文件名与原因。修法 = **列表显隐按全部可见结果行统计**（成功数只服务选择/批量语义）。
> **断言并入 Z8-4**（不新增测试节点 ⇒ 契约数保持 **413 / 411 / 0 / 2**，`docs/BASELINE.json` 无需改口径）。红绿：改前 HEAD `4c62764` ⇒ `#results.listHidden=true`、可见行 **0**；`89fbd54` 基线 ⇒ 可见行 **1**（卡片 R1 的「改前 1 行可见」）；修复后 ⇒ 可见行 **1** 且 `listHidden=false`。断言可独立变红（把 `paintSearchChrome` 回退成只数 `r.success` ⇒ Z8-4 红在「全部失败时结果列表被隐藏」）。
>
> **卡 066 · 三条守卫负例（不是 `node --test` 用例；私有脚本在 `.私档/卡/066/`）**：① `measure-065.mjs` —— 星图必须**可见且有尺寸**（`.art .orion` 220×282；**2026-11-12 起「可见」= 祖先链有效可见性：display / visibility / opacity 逐层相乘**，`.art{opacity:0}` 与 `.art{display:none}` 两个负例都必红）+ 100 文件**真滚动**（`scrollY` 必须变化，不可滚动不再记 good）；② `tools/css-guard.mjs` —— `@keyframes` 内 `transform/translate` 必须红（原事故形态），同规则直接 `transform` 仍红；③ `tests/pwa-audit.mjs` —— 深/浅 token **分块取值**，深色 `--ink=--bg` 必须红，浅色 hex 不得覆盖深色。三条负例均「改前绿 → 改后红」，正例仍绿（日志见 `.私档/卡/066/logs/`）。
>
> **卡 068 · 星空留白版（2026-11-19）**：视觉/动效层重做，**DOM 契约类名与 id 全部保留**（`.result-row` / `.name` / `.meta` / `.row-select` / `.row-menu-btn` / `.row-preview` / `.file-row` / `.file-main` / `.file-share` / `.navitem`），Z8/Z10 未改断言。唯一迁移 = **Z6-1**：切页为 **90ms 退场 / 210ms 入场（Material fade-through；DD-21 经用户 2026-11-19 批准，原 160/120 交叉淡化作废）** ⇒ 断言「过渡落定后**唯一面板可见**」+ `#navMarker` 胶囊几何；⛔ 没放宽（aria、visible、inert 三项仍查）。**2026-11-19 返修**把 80–150ms 快切/打断、同 Tab 重不重播、预览遮罩满视口、320 失效行 44×44、浅色留白版几何分别并入 **Z6-1 / Z7-5 / Z10-7**（无新增测试节点）。**R8（同日真机）**：V2573A / WebView 157 的 `prefers-color-scheme` 恒暗（系统浅色仍 dark，冷启动/清数据/reload 均复现）⇒ 「跟随系统」改以 **`Doc2mdNative.getSystemTheme()` 的 Activity `uiMode` 为准**，`onConfigurationChanged` 通过 `systemThemeChanged` 推送；桥不可用才回落 mq。Z6-1 新增**三态断言**（原生 light + mq dark / 原生 dark + mq light / 无桥回落），仍不新增节点。**契约数仍 413 / 411 / 0 / 2**；视觉效果/录像/真机证据见 `.私档/卡/068/evidence/`（口径 DD-22）。**2026-11-19 第三轮复验（Codex）**：R1 中断空档 ⇒ 入场只等**剩余退场**（`remainingLeaveDelay`），Z6-1 加 `blankMs ≤ 34`；R8 延迟返回竞态 ⇒ `themeSeq/nativeThemeSeq` 作废旧请求、最后一次点击胜出，Z6-1 加延迟桥断言；R9 有结果时处理态 ⇒ `body.has-results:not(.is-busy) #status`，Z7-5 加可见性断言。**R8 推送乱序补修**：`onNativeThemeChanged` 在「手选主题」分支也先 `nativeThemeSeq++`，先到的 `systemThemeChanged(light)` 不得被旧 `getSystemTheme` 回包 `dark` 覆盖；Z6-1 加「手选深色 → 点跟随系统挂起 → 推送 light → 旧查询回 dark」断言（`after = light/system`）。仍不新增测试节点。

### 组 Z9 · 用本 App 打开 .md（卡 059 · B018 / A7.6-A7）

> ⚠️ **真机组**：Z9-16/17 是**真机脚本**（`tools/race-059.mjs`），不随 `npm test`；TAP 由脚本产出并进回执。
>
> ⚠️ **组号说明（2026-10-21）**：卡 059 原写「新增组 **Z8**」，但 Z8 已被卡 058 R2 占用（Z8-0…Z8-5）⇒ 按「编号不重复」改用 **Z9**；断言内容按卡面 A1/A2/A5–A8/A9/A11。2026-10-22 第三轮扩到 **17 条自动化**（+Z9-12/13，+Z9-14/15）；**Z9-16/17 为真机脚本**（`tools/race-059.mjs`，不随 `npm test`）。

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| Z9-0 | A1 manifest：VIEW + DEFAULT + exported；MIME 三档（text/markdown / text/x-markdown / text/plain）；`*/*` + pathPattern（.md / .markdown 两种形态）；content scheme | 静态文件 + 纯函数 | ✅ 绿（2026-10-21 卡 059） |
| Z9-1 | A1 负例：octet-stream 无 pathPattern / `*/*` 无 pathPattern / READ_·WRITE_·MANAGE_ 权限 / FileProvider ⇒ 纯函数必报 | 纯函数（改坏字符串） | ✅ 绿 |
| Z9-2 | A5 权限面：`<uses-permission>` 仅 INTERNET、无 `<provider>` | 静态文件 | ✅ 绿 |
| Z9-3 | A9 测试缝 `window.__doc2md.openExternal` 暴露 | 运行时 | ✅ 绿 |
| Z9-4 | A3/A8 `.md` 默认渲染态 + 标题 = 文件名 + 内容进预览 | 运行时 DOM | ✅ 绿 |
| Z9-5 | A8 `text/plain` 默认原文态；扩展名优先于 MIME | 运行时 DOM | ✅ 绿 |
| Z9-6 | A8 **归一纯函数**输出（CRLF/CR/LF 等价、BOM 不动）；旧实现 `replace(/\r\n/g)` 下必红（F17）；textarea/复制保留源文本 | 运行时纯函数 + DOM | ✅ 绿 |
| Z9-7 | A6 失败语义五类（含 `read_failed`）：界面有该类文字 + 主区域非空白 | 运行时 DOM | ✅ 绿 |
| Z9-8 | A9 外部 md 零外发 + DOMPurify 在链路上（7 类载体 + 8 条 XSS） | 运行时 + route 计数 | ✅ 绿 |
| Z9-9 | A7/A8b >4 Mi 字符：JS 只拿预览 + 状态「仅预览」+ raw 态「全文未加载（文件过大）」（不静默、不冒充全文） | 运行时 DOM | ✅ 绿 |
| Z9-10 | A7 ≤4 MB：分段渲染走到底后全文可见（末尾 marker `DOC2MD-059-END`），无 CUT_HINT | 运行时 DOM | ✅ 绿 |
| Z9-11 | A9 负例：未消毒输出必被检测器抓到（证明检测器敏感） | 纯函数 + 运行时 | ✅ 绿 |
| Z9-12 | A7 单位 = UTF-16 字符：4.5 MB UTF-8 中文（1.5M 字符）不触发 CUT_HINT（2026-10-22 拍板 P2） | 运行时 DOM | ✅ 绿 |
| Z9-13 | A1 aapt 归一：APK 内 `.*.md` 形态仍判合法（SIMPLE_GLOB 里 `.` 是字面量） | 纯函数 | ✅ 绿 |
| Z9-14 | A7 边界：恰好 4 Mi 字符不截；4 Mi+1 必截（F18） | 运行时 | ✅ 绿 |
| Z9-15 | F19 generation：旧 `seq` 回包不得覆盖新请求（最后请求者赢） | 运行时 DOM | ✅ 绿 |
| Z9-16 | **竞态（真机）**：A(1500ms) 慢 / B(0ms) 快；B 显示后下载 #1；A 完成后再下载 #2 + 复制 ⇒ UI/下载 #2/复制三者 = B；`OPEN_COMMIT` 恰好 1 条；A 必 `OPEN_DROP`。**R1 = 原生 `VIEWER_STATE` 日志断言**（debug-only `raceViewerState`，不依赖 uiautomator 截图时序）。驱动 `tools/race-059.mjs --suite race`（TAP 真机产出，不进 `npm test`） | 真机 adb + debug provider（pipe） | ✅ 绿（8/8；见 `race-059.tap`） |
| Z9-17 | **C3 四漏洞（真机）**：同名两次下载用实际 `DISPLAY_NAME`（`race-b (1).md`）/ `shortWrite` ⇒ 失败可见且无残留 / 回滚删除 pending 行 / `IS_PENDING` update 成功（`pendingCleared=1`）。驱动 `--suite c3` | 真机 adb + debug provider | ✅ 绿（4/4） |

**两相实测（本机 · 卡 058 R1/R2 → 2026-10-20 退回重修）**：旧 R1 返工前（提交 `e876db8` 的 `index.html` = 177,817 B，内嵌小窗版）⇒ Z7 **`# tests 11 / # pass 8 / # fail 3`**（红在 **Z7-5** 文件卡/全屏、**Z7-9** 固定批量条；TAP 留档 `.私档/卡/c058/证据/Z7-返工-先红.tap`）→ 旧 R1 后 **11 / 11**。R2 列表化后 `index.html` = **196,090 B / `68B539A9…`**；Z8 **6 / 6**。**2026-10-20 退回重修（R1 零外发）**：发布物 `3c6e105` 的 `index.html`（196,090 B）上新增 Z7-10…Z7-16 ⇒ **先红 7/7**（每条带原始外域数组；TAP `.私档/卡/c058/证据/R1-先红-Z7-20261020.tap`）→ 修复后 Z7 **18 / 18**（逐条 `external=[]`）；**A16 回退必红**：`git stash` 收起修复、重建回 **196,090 B / `68B539A9…`** ⇒ **7 红**（`.私档/卡/c058/证据/A16-回退必红-20261020.log`）→ 恢复重建 **198,106 B / `B38F313F…`**。全量 **368 / 366 / 0 / 2**（CI 口径 **365 / 362 / 0 / 3**，两口径 `--from-tap` 对账 exit 0）。**R2（B 分段续渲染，2026-10-20 拍板）**：真实夹具（1MB = 12,504 块 / 4MB = 49,535 块）首屏 **desktop 1280×800：348ms / 420ms**、**移动 412×892：329ms / 418ms**，续渲染后 token 数 = 块数（全文完整）；边界断言覆盖代码围栏/表格不被切断。`index.html` **198,106 B / `B38F313F…` → 203,268 B / `75C03A9D…`**；全量仍 **368 / 366 / 0 / 2**（CI **365 / 362 / 0 / 3**）。**2026-10-21 对齐调度线裁决（R2.1）**：恢复 **4 MB 原始总上限**（超出明示截断，沿用旧提示）；段文本 256 KB 独立计（base64 不计）；按钮「继续渲染（剩余约 X KB）」+ 完成「已全部渲染」；Z7-7 补 **>4 MB 截断**与按钮/完成态断言；`index.html` **203,268 B → 204,599 B / `6652DF6D…`**；全量仍 **368 / 366 / 0 / 2**（CI **365 / 362 / 0 / 3**）。**2026-10-21 二轮复验退回重修（v0.2.1）**：F1 结构预算（块 900 / 表行 240 / 内联标记 12000，自定实测校准）+ 无换行强制切；F2 引用定义全量预扫注入各段，列表/表格切分给 UI 限制说明；Z7-7 改 **冷启单次**；新增 A17/A18/A19 ⇒ 全量 **371 / 369 / 0 / 2**（CI **368 / 365 / 0 / 3**）。冷启单次：结构化 1MB **~120–150ms**、表格密集 1MB **~30ms**、34 万小段落 1MB **~50ms**、960KB 单行 **~103ms**；`index.html` **204,599 B → 207,889 B / `1A1B9B4B…`**（先搜后做：CommonMark 引用定义规则 + Streamdown 流式分块思路，未引入依赖）。⚠️ **2026-10-21 审查更正（只更正、不抹掉）**：上述 `1A1B9B4B…` 是**发版前构建**（提交 `6a9d693`，页脚仍为 `v0.2.0`）的哈希；发版提交把页脚 `0.2.0 → 0.2.1`（**等长替换**）后重建 ⇒ 字节数同为 **207,889 B**、SHA256 变为 **`1B5FE07C…`**（= tag `v0.2.1` / HEAD 现值，与 `docs/BASELINE.json` 一致）。核对一律以 SHA256 为准，⛔ 不要只比字节数。

### 组 Z10 · App 转换历史库（卡 060 · 批次 2 · 2-5「文件」Tab）

> ⚠️ **真机组**：200/201 淘汰后文件仍可打开、分享接收方实读、重启一致性、API 28 模拟、诊断日志不含记录名 —— 由 `tools/race-060.mjs` 真机驱动，**不随 `npm test`**；TAP 进回执。
> 口径（2026-10-22 拍板）：数据面 = app 私有 JSON（⛔ SQLite / localStorage）；上限 200 / FIFO 只删记录；只记成功保存（uri + bytes + 真实 `DISPLAY_NAME`）；打开 = `.md` 内置查看器 / `.zip` `ACTION_VIEW`；分享 = `ACTION_SEND` + 临时读授权；支持矩阵 29+ / 24–28 / 浏览器（Tab 不隐藏）。

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| Z10-0 | A1 数据层：`src/history-store.js` 存在；`LIMIT = 200` **唯一一处**；无 localStorage / sessionStorage / indexedDB / fetch / XHR / WebSocket（先剥注释再扫） | 静态 | ✅ 绿（2026-10-22 卡 060） |
| Z10-1 | A1/A3/A6/A7 原生：`doc2md-history.json` + `.tmp` + `getFD().sync()` **先于** `renameTo`；`writeTextToDownloads` 回查真实 `DISPLAY_NAME`；打开 = `ACTION_VIEW` + 读授权 + `ClipData`；分享 = `ACTION_SEND` + `EXTRA_STREAM` + `createChooser`；`historyCheck` 区分 `FileNotFoundException`；release manifest 仅 INTERNET 且无 `<provider>`（剥注释） | 静态 | ✅ 绿 |
| Z10-2 | A2 200/201：恰好 200 不淘汰；第 201 条后仍 200、新记录在列、`createdAt` 最小者被淘汰、恰好 1 条 | 运行时（memory 后端） | ✅ 绿 |
| Z10-2b | **F1 批量并发**：3 件同时 `append` + **慢写**（延迟写桩）⇒ 内存与磁盘都 **3 条**；迟到旧写不得覆盖新写 | 运行时（memory 后端 + 慢写桩） | ✅ 绿（2026-10-23 退回重修） |
| Z10-3 | A2/A8 顺序与搜索：`createdAt` 倒序；同毫秒按插入序（后插入在前）；搜索大小写不敏感子串且**不改**数组 / 顺序 / `createdAt` | 运行时 | ✅ 绿 |
| Z10-4 | A4 稳定 ID：同名两条 id 不同且为 UUID v4；按 id 只删一条 | 运行时 | ✅ 绿 |
| Z10-5 | A9 保留开关：off 不写、旧记录保留、跨 `load` 持久 | 运行时 | ✅ 绿 |
| Z10-6 | A1 损坏可见：坏 JSON ⇒ `corrupt` + 文件页「历史记录读取失败」+ 重置入口 | 运行时 DOM | ✅ 绿 |
| Z10-6b | A1 `keepHistory` **严格布尔**：缺省 / 字符串 / 数字 ⇒ `corrupt`（⛔ 静默改成 true） | 运行时 | ✅ 绿 |
| Z10-6c | A1/A9 写失败回滚：`append` 失败 ⇒ 内存与磁盘**均不变**（⛔ 只验数据层；UI 提示不在本断言内） | 运行时（memory 后端） | ✅ 绿 |
| Z10-6d | A11 不支持历史（SDK 28 / 浏览器）：数据层拒绝 `append` / `remove`；行点击与分享**禁用**；行仍可读；**搜索图标仍显示**（R2-02：只依赖当前 Tab） | 运行时 | ✅ 绿 |
| Z10-6e | A5 整次核验失败（`check` 返回 `ok:false` / 抛错）⇒ 页头明示「核验失败，文件状态未知」+「重试核验」入口；**行保留、不判失效、分享不禁用**；重试成功后入口消失 | 运行时 DOM | ✅ 绿 |
| Z10-6f | A11/R2-03 批量保存汇总：`未记入历史（需 Android 10+）` 是**后缀**，⛔ 被「✅ 已保存 N 个」覆盖；失败统计同样保留 | 纯函数（`window.__doc2md.saveSummary`） | ✅ 绿 |
| Z10-7 | A5/A8 列表与搜索：行 / 计数 / 大小 / 分享 `aria-label`；文件页按钮打开全屏搜索并聚焦；实时过滤及「N 条」；回车跳首条并高亮；无匹配空态；清除恢复全量；返回关闭并清空词，切走后入口隐藏 | 运行时 DOM | ✅ 绿 |
| Z10-7b | A7 分享 MIME（拍板 A · 兼容例外）：`.md` ⇒ `application/octet-stream`；`.zip` ⇒ `application/zip`；缺 mime 回落文件型 | 纯函数 | ✅ 绿 |
| Z10-7c | A7 分享**状态终态**：成功 ⇒ 「已打开分享：名」；失败 ⇒ 可见「分享失败」；⛔ 成功后停在「正在打开分享……」 | 运行时 DOM（原生桩） | ✅ 绿 |
| Z10-8 | A9 清除：二次确认；Esc 取消不改记录；确认后记录 0、keep 不变、计数归零、「历史记录已清除」空态 | 运行时 DOM | ✅ 绿 |
| Z10-9 | A13 产物：`index.html` 含 `filesList` / `clearDialog` / `keepHistorySwitch` / `searchPage` / `filesSearchBtn` / `searchPageBack` / `sessionResult` / `__setBackend` 测试缝 | 静态产物 | ✅ 绿 |
| Z10-11 | A16/§17：三 Tab 顶栏栏高一致（文件页搜索按钮不再撑高 45 物理像素），搜索展开/收起不改变框架高度；**卡 065 收尾起栏高绝对值 = 60 ± 0.5**（用户 2026-11-11 要求再压一档；68 为 065 中间值，已作废） | 运行时 DOM | ✅ 绿 |

> **A16 值变更留痕（卡 065 · 星空 05.1 · 2026-11-10）**：栏高原断言只锁「三 Tab 一致 + 搜索开合不变」，未锁绝对值。星空换骨架后 appbar 定 **68px**（design.html `.appbar{height:68px}`，规格 §1.2），本次**新增绝对值断言 68 ± 0.5** —— 原「一致性」判据**保留**，未放宽、未删除；61px 的旧值从未作为断言存在（仅文档描述），故无「作废」句。
>
> **二次变更（2026-11-11 用户真机反馈「导航栏和头部再压缩一些」）**：appbar **68 → 60**、tabbar **78 → 66**，A16 绝对值断言随之为 **60 ± 0.5**（一致性四条不变）。此为**用户明确要求的口径变更**，非为迁就实现。
| Z10-10 | A10/R2-01（**2026-11-05 用户拍板：结果区承载**）：结果面板出现后「本次结果」入口**可见可点**（宽高 > 0）；keep-off ⇒ 点击说明真实原因并**留在当前结果**；已记入 ⇒ 点击切「文件」页并高亮该记录 | 运行时 DOM | ✅ 绿 |
| Z10-12 | A11/R2-03 **端到端**：SDK28 保存路径 ⇒ 最终 `#status` 含「需 Android 10+」，⛔ 只显示「✅ 已保存 N 个」 | 运行时 DOM（原生桩） | ✅ 绿 |
| Z10-13 | A10/F-06：错误路径（无真实名 / 写失败 `{ok:false}`）也重绘「本次结果」，载体显示**当前**结果（`（未命名）` / 文件名），⛔ 残留上一次 | 运行时 DOM | ✅ 绿 |
| Z10-14 | F4-03：`support=false` 下跑真实 `saveAllArtifacts`（2 件）⇒ 最终 `#status` = 汇总句 +「需 Android 10+」，⛔ 汇总吞掉未记入原因 | 运行时 DOM（原生桩） | ✅ 绿 |
| Z10-15 | F4-02 catch：`historyAppend` 返回 **rejected Promise** ⇒ 走 `.catch` 并重绘本次结果（显示本次文件名、说明写失败） | 运行时 DOM | ✅ 绿 |

**两相实测（本机 · 卡 060）**：改前（HEAD `46414b5` 的 `index.html` 217,751 B / `5470A6D8…` + 无 `src/history-store.js`）⇒ Z10 **`# tests 11 / # pass 1 / # fail 10`**（红因：`window.__doc2md.history` 不存在；TAP `.私档/卡/c060/证据/z10-red.tap`）→ 实现后 **11 / 11**（`.私档/卡/c060/证据/z10-green.tap`）。全量 **399 / 397 / 0 / 2**（= 059 末值 388/386 **+** Z10 十一项；CI 口径按同一映射 **396 / 393 / 0 / 3**，已由 CI run `39817173204` 对账）。`index.html` **217,751 B / `5470A6D8…` → 258,153 B / `F4CD544E…`**（构建幂等；`www/` 同源）。真机验收后按维护者口径修整（同卡范围）：① 文件行图标换线性 SVG（文档/压缩包/丢失/分享/删除），删除改图标按钮 + `aria-label`；② 文件页搜索一度改成常显框（**2026-10-23 对抗验收后按拍板恢复 app bar 图标**，见下段）；③ 修 `<button class="file-main">` 默认底色（行中间灰块）；④ `.md` 分享 MIME 改 `application/octet-stream`（QQ 把 `text/markdown` 当文本预览、不发文件；zip 不变）；⑤ 补 `#filesEmptySub` 让「不支持历史」文案能落进空态；⑥ 诊断日志 `status` 行不再落文案（原样落文案会把真实文件名写进 `.log`）；⑦ 转换页空态/选择卡片去掉「拖放」措辞（手机无拖放）。

**2026-10-23 退回重修（对抗验收 FAIL · 卡面 §14/§15）**：F1 单写队列（`writeChain`）+ `recordHistory` 返回 Promise、`saveAllArtifacts` 等每件历史提交 ⇒ **Z10-2b**（红绿证据 `.私档/卡/c060/证据/f1-race-redgreen.tap`：旧实现磁盘 1 条 → 新实现 3 条）；F2 搜索恢复 app bar 图标（Z10-7 加「图标 → 展开 → `✕` 收起」断言，常显框断言已删）；F3 MIME 兼容例外（Z10-7b）；F6 支持门（Z10-6d）；F8 严格布尔（Z10-6b）；F10 写失败回滚（Z10-6c）；**R2-02** 搜索图标与「是否支持写入」解耦（Z10-6d 加断言：SDK 28 有记录时图标仍显示）；**R2-03** 未记入历史改「需 Android 10+」且不被批量汇总覆盖（Z10-6f）；**R2-01** 结果面板内「本次结果」可见可点（Z10-10）；**A16/§17** 顶栏栏高三 Tab 一致（Z10-11）。全量 **413 / 411 / 0 / 2**（= 399/397 + 14 条新断言 Z10-2b/6b/6c/6d/6e/6f/7b/7c/10/11/12/13/14/15；CI 口径 **410 / 407 / 0 / 3** 已由 CI 实测：PR run 42094444985（检出 `4c5029e`）与 main run 42094921778（`e5c43c5`）TAP 对账均「逐项一致」；上一轮 408/405 见 run 42085483550 / 42087353195）。`index.html` **258,153 B / `F4CD544E…` → 269,020 B / `43FDBC93…`**（构建幂等，连跑两次哈希一致；`www/` 同源）。⭐ 中间值：`263,987 / A0211B53…` = `aa7cc1b`（F4–F10）、`264,772 / BC0271B6…` = `b9d4c03`（分享终态），**均非当前值**。

**R2-08 红侧证据（2026-11-05，均由「撤掉对应修复」产生）**：6b 撤严格布尔 ⇒ `缺省 keepHistory 未判 corrupt`（`z10-6b-red.tap`）；6c 撤回滚 ⇒ `写失败后内存被污染`（`z10-6c-red.tap`）；7b 用记录 mime ⇒ `md 分享 Intent MIME 不是兼容例外 octet-stream`（`z10-7b-red.tap`）；6d 见 `z10-r2-red.tap`（`不支持历史时搜索图标被隐藏`）。恢复后 Z10 19 子测试 / 20 TAP（`z10-r208-green.tap`；当时口径，非终态）。

**R2-04 原生原子写阶段注入（2026-11-05 首测；2026-11-06 于送验包复验）**：`historyFailAtStage({stage})` 在 `writeHistoryAtomic` 的 **tmp / fsync / rename** 三处各注入一次失败（release 恒空操作）；任一失败或 `renameTo` 失败都会清掉 `.tmp` 并保留旧 JSON。设备实测（送验包 `app-debug.apk` 22,947,559 B / `95BBA17B…`，装机后 `base.apk` 同哈希）：三阶段均返回 `ok:false / injected-<stage>-failure`，旧 JSON 保持 **51 B / `271a93dc…`**（前后逐字节一致、内容回读等于基线），`.tmp` **无残留**；UI 侧经真实 `__recordHistory` 路径 ⇒ 状态栏「已保存，但历史记录未写入」。证据：`.私档/卡/c060/证据/r204-staged-failures-20261105.tap`（含 before/after 字节 + SHA）、`29-R204-UI写失败提示.png`。⚠️ Z10-6c 只覆盖 memory 数据层，原生磁盘证据以本节为准（两者分列，不互相替代）。

### 卡 079 返回层级与结果去向

| 用例 | 判据 |
|---|---|
| 079-1 | 从转换页打开全屏搜索，返回先收行菜单，再关闭搜索并清空筛选。转换结果预览返回保留查询。两个入口按来源分别查询，已保存记录与当次结果不混排。 |
| 079-2 | 切换原文后的两次返回依次关闭查看器和搜索，文件 Tab 保持激活。再返回转换 Tab，根层返回 `'exit'`。 |
| 079-3 | 预览上叠加错误对话框，两次返回分别关闭对话框和预览。 |
| 079-4 | 返回关闭清除历史确认框，记录与设置 Tab 保留。 |
| 079-5 | Android 桥各注册一次 `backButton` 和 `appStateChange` 监听。非根层不退后台。根层连按只调用一次 `minimizeApp()`，回到前台后可再次调用，全程不调用 `exitApp()`。 |
| 079-6 | 分享与打开各自使用目标结果的保存 URI，覆盖同名结果、批量保存和关闭历史。 |
| 079-7 | 保存后缺 URI 时，两个动作都给出可见操作提示，桥调用次数为零。 |
| 079-8 | Web 结果菜单保持原动作，浏览器后退事件保持菜单状态。 |

## 3. 样例清单（脱敏合成数据；字节级锁在 manifest.json）

| 文件 | 类别 | 关键令牌（断言） | 内容要点 |
|---|---|---|---|
| `sample.txt` | TXT | `DOC2MD-TXT-OK-2026`、`契约测试样例` | 中文段落 |
| `sample.html` | HTML | `DOC2MD-HTML-OK-2026`、`进行中` | 中文 + 表格 + `<img>` 引用 |
| `sample.docx` | DOCX | `DOC2MD-DOCX-OK-2026`、`项目季度报告（样例）` | 中文 + 2×2 表格 |
| `sample.xlsx` | XLSX | `DOC2MD-XLSX-OK-2026`、`华东区` | 中文表头/数据（sharedStrings） |
| `sample.pdf` | PDF | `DOC2MD-PDF-2026-OK`、`Doc2md Sample PDF` | 文本层（拉丁；拍板点 T-2） |
| `sample.png` | 图片(OCR) | `HELLO`、`DOC2MD`、`2026` | 真实字体（Arial 72px，880×180，黑字白底）渲染；离线 OCR 实证 PASS（置信度 93%，DD-10）；图像资产 `tests/lib/assets/sample-image.png`（tools/gen-sample-image.ps1 一键生成） |

生成器：`tests/gen-samples.mjs`（确定性输出，重复运行字节不变）；重生成：`npm run gen:samples`。
图像样例：由 `tools/gen-sample-image.ps1`（Windows GDI+）生成一次并提交为固定资产，生成器只做字节复制（无公式漂移空间）。

### P1 契约组样例（2026-09-05 t4 新增，合成·确定性·进 manifest 字节锁）

| 文件 | 类别 | 用途（契约组） | 验证规模（生成器实测） | 登记规则 |
|---|---|---|---|---|
| `real-multisheet.xlsx` | XLSX（合成） | 契约组 G——6 sheets（> 上限 5）触发截断语义 | 3,608 B / SHA `0333C473…`；zip 合法，`xl/workbook.xml` 含 6×`<sheet>`，sheet1-6.xml 齐 | 字节锁（manifest）；名字沿用任务指定 real- 前缀，内容为合成确定性 |
| `sample-images.docx` | DOCX（合成） | 契约组 I——**全抽取锚**：小图（image1.png 7,982 B <100KB）+ 大图（image2.png 786,738 B >100KB），两图大小分居旧阈值两侧（<100KB 必然内嵌的锚——方案 A 阈值 0 全抽取后两图均须入 assets/）;两图均无 descr（空 alt → 文件名口径） | 795,623 B / SHA `290192AF…`；zip 合法，`word/media/image1.png`+`image2.png`，document.xml 含 2×`w:drawing`（rId7/rId8） | 字节锁（manifest）；内容未随口径变更改动（2026-09-07 方案 A 仅更新断言口径，样例保持）；新名不动既有 sample.* |
| `sample-math.docx` | DOCX（合成） | 契约组 J——OMML 公式 `x²`（`<m:oMath>` 包裹 `<m:r><m:t>`） | 1,026 B / SHA `942A748E…`；zip 合法，document.xml 含 1×`m:oMath` | 字节锁（manifest）；新名不动既有 sample.* |

### 复审契约组样例（2026-09-05 t14 新增，合成·确定性·进 manifest 字节锁）

| 文件 | 类别 | 用途（契约组） | 验证规模（生成器实测） | 登记规则 |
|---|---|---|---|---|
| `sample-omml-noe.docx` | DOCX（合成） | 契约组 L——OMML `<m:sSup>` 缺 `<m:e>`（只含 `<m:sup>n</m:sup>`）防御场景 | 1,033 B / SHA `2CF855A5…`；zip 合法，document.xml 含 1×`m:sSup`（无 m:e 子节点） | 字节锁（manifest）；新名不动既有 sample.* |
| `sample-spacing.pdf` | PDF（合成） | 契约组 K k6——字间距位移（同一行两个 Tj，`1 0 0 1 96 780 Tm` 前移 46pt）模拟 Word/PPT 导出 | 677 B / SHA `7DA06D11…`；%PDF-1.4 合法，文本层含 `Hello`/`world` 两个 text item（无空格字符） | 字节锁（manifest）；纯拉丁文本层（T-2 口径）；新名不动既有 sample.* |
| `sample-omml-parenfrac.docx` | DOCX（合成） | 契约组 L L2——括号内分数（`<m:d m:begChr="(" m:endChr=")">` > `<m:e>` > `<m:f>`(num a/den b)） | 1,079 B / SHA `C9E9FD0F…`；zip 合法，document.xml 含 1×`m:d`（begChr="("）+ 1×`m:f`（num/den 齐） | 字节锁（manifest）；新名不动既有 sample.* |
| `sample-omml-multi.docx` | DOCX（合成） | 契约组 L L3——oMathPara 双公式（`<m:oMathPara>` > `<m:oMath>a</m:oMath>` + `<m:oMath>b</m:oMath>`） | 1,022 B / SHA `DCD30FE1…`；zip 合法，document.xml 含 1×`m:oMathPara` + 2×`m:oMath` | 字节锁（manifest）；新名不动既有 sample.* |

> 生成器幂等已验：`npm run gen:samples` 连续两次运行，三个新样例 SHA 完全一致；
> manifest 仅追加新条目，既有 6 条 `sample.*` 锁条目未变（diff 验证）。

### 第五轮契约组样例（2026-09-08 t7 新增，合成·确定性·进 manifest 字节锁）

| 文件 | 类别 | 用途（契约组） | 验证规模（生成器实测） | 登记规则 |
|---|---|---|---|---|
| `sample-shuffle-sheets.xlsx` | XLSX（合成） | 契约组 G3——sheet 名与内容错位（workbook 顺序 First→rId1/Second→rId2；rels **反指** rId1→sheet2.xml(BBB)、rId2→sheet1.xml(AAA)——Excel 拖动重排/删表形态；第五轮审查报告 §1.1） | 2,234 B / SHA `6A8C74C3…`；zip 合法，workbook.xml 2×`<sheet>`，rels 映射反指，sheet1/2.xml + sharedStrings 齐 | 字节锁（manifest）；确定性生成（生成而非人工）；新名不动既有 sample.* |
| `sample-symbols.pdf` | PDF（合成） | 契约组 P1——纯 ASCII 符号文本层（`~^&*+={}<>|/@#$`×2，26 字符 >10；质量门误杀场景——第五轮审查报告 §1.2） | 613 B / SHA `3432DDE2…`；%PDF-1.4 合法，Type1 Helvetica 单 run 文本层 | 字节锁（manifest）；纯拉丁单字节（T-2 口径）；确定性生成 |
| `sample-lowtext.pdf` | PDF（合成） | 契约组 P2——私用区 U+E050×8 文本层（Type1 `/Encoding /Differences[ 80 /uniE050 ]` → pdf.js 抽取 U+E050——任何质量门都判 garbage → 必走 OCR 分支；OCR 不可用兜底确定性复现——第五轮审查报告 §1.2） | 652 B / SHA `0F714EB0…`；%PDF-1.4 合法；文本层抽取已验证（pdf.js getTextContent → U+E050×8，宿主浏览器实证） | 字节锁（manifest）；确定性生成 |
| `sample-truncated.txt` | TXT（合成） | 契约组 F7——UTF-8 末尾截断一字节（'你好世界，这是一个测试文档。' 42 B → 41 B；FFFD 过度触发——第五轮审查报告 §1.4） | 41 B / SHA `DBEFD79D…`；UTF-8 合法至结尾残序列（E3 80），正文 13 字完好 | 字节锁（manifest）；确定性生成 |
| `sample-corrupt-xlsx.xlsx` | XLSX（损坏构造） | 契约组 G4-1——EOCD 中央目录 localOff=0x7FFFFF00 越界（zipEntry 无边界校验 → DataView/typed array 裸异常——第五轮审查报告 §1.5） | 113 B / SHA `54F22ECC…`；PK\x03 本地头（名 'xl/workbook.xml' 供 sniff 判 xlsx）+ CD 条目 + EOCD（count=1） | 字节锁（manifest）；确定性构造（非 zip 打包——纯结构字节） |
| `sample-numfmt-date.xlsx` | XLSX（合成） | 契约组 G5——numFmt=14 序列号日期（45123=2023-07-16 / 45292.75=2024-01-01T18:00；styles.xml cellXfs 映射——第六轮审查报告 §2.3） | 2,260 B / SHA `05565B56…`；zip 合法，styles.xml 含 cellXfs `numFmtId="14"`，sheet1.xml 含 45123/45292.75 数值单元格（s="0"） | 字节锁（manifest）；确定性生成（生成而非人工） |

### v0.1.4 缺陷批样例（契约组 U；2026-09-14 真机实测驱动，合成·确定性·进 manifest 字节锁）

| 文件 | 类别 | 用途（契约组） | 验证规模（生成器实测） | 登记规则 |
|---|---|---|---|---|
| `sample-flipped-tm.pdf` | PDF（合成） | 契约组 U1——**A1 翻转 Tm 行序**：内容流 `1 0 0 -1 72 720 Tm` + `0 20 Td` 三行；真实 Chromium 打印 PDF 的算子级形态（d = −1、阅读顺序对应 cy 递增） | 760 B / SHA `AF927A9E…`；%PDF-1.4 合法，Helvetica 单字体，3×showText + 2×moveText[0,20] | 字节锁（manifest）；纯拉丁（T-2 口径）；确定性生成 |
| `sample-monospace-code.pdf` | PDF（合成） | 契约组 U3/U5——**A3 等宽代码围栏**（Courier 四行等宽 + `#` 注释不得成 H1）+ A1 行序（`import cv2` 应最先） | 836 B / SHA `E373A204…`；Courier 字体（glyph 宽度恒 600/1000），4×showText + 3×moveText[0,20] | 同上 |
| `sample-tl-leading.pdf` | PDF（合成） | 契约组 U2——**A2 缺 `TL`(36) 算子**：`20 TL` + `T*` 定位三行（无 Td/TD）；缺算子时 leading 恒 0 → 三行压成一行且粘连 | 741 B / SHA `5812CFCC…`；算子序列实测 = setLeading[20] + 2×nextLine（pdf.js 映射证明 TL/T* 确以 36/43 到达） | 同上 |
| `sample-quote-ops.pdf` | PDF（合成） | 契约组 U6——撇号 `'` / 双引号 `"` 算子**文字不丢失**守护（pdf.js 已在求值阶段分解为 nextLine+showText；此样例锁「三 token 均在」防误修） | 747 B / SHA `CC4FB92D…`；算子序列 = setLeading + nextLine + setWordSpacing + setCharSpacing + 2×showText | 同上 |
| `sample-overprint.pdf` | PDF（合成） | 契约组 U4——**A4 同位置叠印去重**：同一行内三次同文本绘制（真实页脚叠印形态，实测真实 PDF 每页 168–252 对重复） | 758 B / SHA `06812BA6…`；3×showText（同文本）+ 2×moveText[0.3,0] | 同上 |
| `sample-scale-td.pdf` | PDF（合成） | 契约组 **U9**（2026-09-16，P1 缺陷批）——**文本空间位移未乘 `Tm` 缩放**：页面级 `cm` 翻转 + `Tm = [0.05 0 0 -0.05 …]`（`Tf` 280 → 真实 14pt）+ **逐字 `TD` 推进**（dx=280=1em）+ **同一视觉行由两个文本对象拼成**（真机 WPS 导出形态：行1 = `ONE`(x 72/86/100) 接 `TWO`(x 114/128/142) ⇒ 期望 `ONETWO`；旧实现逐字推进 280 ⇒ 按 x 排序交错成 `OTNWEO`） | 1,193 B / SHA `78D67DA8…`；%PDF-1.4 合法，Helvetica，5×beginText（行1 两对象同 `Tm.f`）+ 20×setLeadingMoveText[280,0] | 字节锁（manifest）；纯拉丁（T-2 口径）；确定性生成 |
| `sample-comment-subset.pdf` | PDF（合成，两页） | 契约组 U8——**F1 文档级等宽判据**：注释专用字体子集在某一页 `letters = 0`（按页判据被 `MONO_MIN_LETTERS` 挡掉 → 该页 `#` 注释裸露成 H1）；锁「等宽统计口径 = **全篇**」 | 870 B / SHA `EFE20796…`；%PDF-1.4 合法，两页内容流各含等宽注释 run | 字节锁（manifest）；纯拉丁（T-2 口径）；确定性生成 |

> **机制取证（2026-09-14，node 侧 pdfjs-dist 直读算子序列，非推断）**：真实 Chromium 打印 PDF（Jupyter 导出，7 篇）
> 的 `setTextMatrix` **一律 d = −1**（1324 个/首样本页），阅读顺序（内容流顺序）对应 **cy 递增**，行切换一律
> `moveText`（Td，0 次 `nextLine`）；而既有 `sample-spacing.pdf` 是 d = +1（cy 递减）——两者行序方向相反，
> 即 A1 根因（判决口径 = 按 Tm 的 d 符号统一方向）。`TL`/`T*` 在真实样例中未出现，故 A2 的符号口径由
> 合成样例 + PDF 规范共同约束（见 `src/pdf.js` 注释与 docs/DEV-NOTES.md 2026-09-14 节）。

### v0.1.4 批 3 契约组 V 样例（2026-09-14，合成·确定性·进 manifest 字节锁）

| 文件 | 类别 | 用途（契约组） | 验证规模（生成器实测） | 登记规则 |
|---|---|---|---|---|
| `sample-bmw-text.txt` | TXT（合成） | 契约组 V1-1——**B1 负例**：以 `BMW 汽车说明文字` 开头的纯文本（`BM` 前缀 ≠ BMP 位图） | 145 B / SHA `4E13A90D…` | 字节锁（manifest）；确定性生成（生成而非拷贝） |
| `sample-gif8-text.txt` | TXT（合成） | 契约组 V1-1——**B1 负例**：以 `GIF89a 是图片格式说明` 开头的纯文本（`GIF8*` 前缀 ≠ GIF 图片） | 155 B / SHA `1FBF8F71…` | 同上 |
| `sample-pdf-mention.txt` | TXT（合成） | 契约组 V2-1——**B2 负例**：正文提到 `%PDF-1.4` 但无任何 PDF 对象结构 | 164 B / SHA `E448CD5A…` | 同上 |
| `sample.bmp` | BMP（合成） | 契约组 V1-2——**B1 正例守护**：1×1 24bpp 真 BMP（`bfSize`=58=文件长度、`bfOffBits`=54、DIB 头 40——结构自洽） | 58 B / SHA `C92ACA13…`；`BM` + 14 B 文件头 + 40 B DIB + 像素行 | 同上 |
| `sample.gif` | GIF（合成） | 契约组 V1-2——**B1 正例守护**：1×1 GIF89a（逻辑屏幕 1×1 非零、全局色表、图像块、trailer `0x3B`） | 35 B / SHA `6C63CC50…` | 同上 |
| `sample-big5-upper-meta.html` | HTML（合成，Big5 编码） | 契约组 V3——**B3**：大写 `<META CHARSET="big5">` 的 Big5 字节 HTML（旧实现 `indexOf('<meta')` 大小写敏感 → 漏检 charset → 整段乱码） | 170 B / SHA `E9F3DD91…`；Big5 字节由生成器反查表编码 + **往返自检**（正文 `中文測試：DOC2MD-BIG5-UPPER-2026`） | 同上 |
| `sample-image-alt.docx` | DOCX（合成） | 契约组 V4——**C1**：图 1 `descr="ALT-FROM-DESCR-2026"`（`name="ignored-name.png"`）+ 图 2 `descr=""`（`name="fallback-name.png"`） | 15,397 B / SHA `7C852B81…`；zip 合法，`document.xml` 含 2×`pic:cNvPr`（1 带 descr）+ rId7/rId8 关系 | 同上 |

> 既有样例**字节零变化**：`node tests/gen-samples.mjs` 重跑后逐文件 SHA 比对（含 U 批 6 个新样例）——除 `manifest.json`（追加新登记）外 0 变化；7 个 V 批新样例连续两次生成 SHA 相同（幂等）。

### 真实样例清单（T-3 通路落地：用户终端自 GitHub 上游下载，2026-09-04 登记）

| 文件 | 类别 | 来源/用途 | 验证规模（登记时离线核验） | 登记规则 |
|---|---|---|---|---|
| `real-tables.docx` | DOCX | mammoth.js 官方测试集——真实表格样本（C6 GFM 表格场景的真实补强） | 13,087 B / SHA 9F75A82D…；zip 合法，`word/document.xml` 含 1×`w:tbl`（2×2，表头 Top left/Top right） | **non-lock**：不做字节锁，允许随上游演进 |
| `real-schema.xlsx` | XLSX | read-excel-file 官方测试集——结构/表头真实样本 | 3,117 B / SHA 4E70C608…；zip 合法，含 `xl/workbook.xml`+`sheet1.xml`+`sharedStrings.xml`+`styles.xml` | 同上 |
| `real-date.xlsx` | XLSX | read-excel-file 官方测试集——日期类型真实样本 | 4,659 B / SHA 72A2B9A9…；zip 合法，含 workbook/sheet/styles/sharedStrings（`xl/` 目录条目正常） | 同上 |
| `real-cid-paper.pdf` | PDF（真实中文，4 页） | 第三方期刊论文——**2026-09-10 起不入库**（移入本地 `.私档/`）：C2 契约先红样例（CID 无 ToUnicode → 乱码现象复现） | 511,508 B / SHA `703636DD…`（字节锁值改为**测试内常量**）；%PDF- 头；4 页中文正文 | **不入库（第三方版权）**：manifest 不再登记；测试解析 `tests/data/` → `.私档/`，皆无则 **B5/C2 skip + 提示** |
| `real-big.xlsx` | XLSX（合成，50,000 行 × 3 列） | 契约组 G2——大行数流式（L4a 性能基线/L4b 护栏/L5 文案微瑕） | 773,494 B / SHA `1C191958…`；zip 合法，`xl/worksheets/sheet1.xml` 含 50,001×`<row>`（表头+50K 数据；共享串/数值混合结构确定性生成） | 字节锁（manifest）；gen-samples 确定性生成（生成而非人工） |
| `sample-inlinestr.xlsx` | XLSX（合成，inlineStr 单元格） | 契约组 G2 L6——inlineStr 文本保留（t34 发现项；t=`s` 共享串 + 数值对照列） | 1,973 B / SHA `90DE7256…`；zip 合法，sheet1.xml 含 2×`t="inlineStr"`（`<is><t>`）单元格 + 1×共享串 + 1×数值 | 字节锁（manifest）；确定性生成（幂等已验证） |
| `sample-legacy-doc.doc` | DOC（合成 OLE2） | 契约组 O——.doc 老格式友好提示（真实用户反馈 2026-09-08：拖入 .doc 转换失败无「怎么办」提示；脱敏合成替代，不收录用户真实文件） | 512 B / SHA `A899FB44…`；前 8 字节 = OLE2 魔数 `D0CF11E0A1B11AE1`（Word 97-2003 签名），余为确定性 0x00 填充 | 字节锁（manifest）；gen-samples 确定性生成（不注册真实文件） |

> **为何不绑定转换输出断言**：C6 已用 `sample.docx` 锁定 GFM 表格契约（简单、确定性）；`real-*` 的用途是
> 「真实样本补强」（供 B 线/T4 交叉验证），其内容**允许随上游演进**——一旦绑定转换输出断言，
> 复杂样式差异（mammoth TableGrid 等）会产生与口径无关的噪红。故 real-* 只做 B3 结构可读性校验
> + 人工验证登记（大小/SHA），不进 C/M 组断言。若后续需要转换级抽查，走独立的手工核验脚本而非契约断言。
> **红线重申**：`sample.*` 字节锁不动；`real-*` 内容变更后需同步更新本节登记（大小/SHA/结构特征）。


### 外部语料清单（2026-09-05 引入，固定提交，不进 manifest 字节锁）

| 文件 | 类别 | 来源 / 用途 | 验证规模（引入时实测） | 登记规则 |
|---|---|---|---|---|
| `corpus/blns.txt` | TXT 语料 | BLNS（github.com/minimaxir/big-list-of-naughty-strings @ `db33ec7`，MIT）——「QA 工程师走进酒吧」的正式版：SQL 注入 / XSS / 零宽 Unicode / Zalgo / 模板注入 | 30,079 B / SHA `E87D3889…`；742 行；契约组 N 静态完整性 + 浏览器全量转换冒烟（实测约 24ms） | 固定提交 + SHA 锁（N1）；许可证副本同目录 `blns.LICENSE`；升级=改口径 |
## 4. 页面接口契约（测试依赖的最小面，A/B 线须满足）

1. `index.html` 经本地静态服务加载：`http://127.0.0.1:<port>/index.html`（测试自带 `tests/lib/server.mjs`，仅 127.0.0.1 随机端口；file:// 下 wasm/blob worker 受限）。
2. 暴露 `window.__doc2md = { convert, sniff, registry }`（architecture.md §7）。
3. `convert(file: File) → Promise<{ markdown: string, meta: { elapsedMs: number, ... }, error?: string }>`；转换器可 throw，`convert` 顶层捕获转 `error`，UI 不崩。
4. 页面含 `input[type=file]`（可为 hidden 标准设计，由可见按钮触发；M 组以 attached 状态驱动全 UI 链路——DD-12）。
5. 转换结果对用户可见（body.innerText 或 textarea/input/pre/code 值——DD-11）；C 组直接走挂钩，不依赖 UI 结构。

M 组手机视口 UI 端到端（390×844）：M1/M2 状态见 §2（用户机 29/31 中 C 组双端全绿；M 组 DD-12 修复待复跑确认）。

## 5. 运行方法

```bash
npm test                      # = node --test（自动发现；语义定版 2026-09-04，见 DD-13——Node 24 下
                              #   `node --test tests/` 目录参数解析失败（用户机复现）；自动发现匹配
                              #   *.test.mjs，tests/ 为唯一测试源，语义与目录参数等价）
npm run test:direct           # 同进程直跑契约文件（沙箱等无法 spawn 子进程的环境用，断言相同）
npm run test:contract         # 仅契约文件（node --test）
npm run gen:samples           # 重新生成样例（确定性）
```

前置：Node ≥ 18；首次 `npm install`（devDependency：`@playwright/test`）；浏览器二进制：
`node node_modules/@playwright/test/cli.js install chromium`（国内镜像：
`$env:PLAYWRIGHT_DOWNLOAD_HOST='https://npmmirror.com/mirrors/playwright'`）。
**浏览器回退链**：playwright chromium → channel msedge/chrome → 系统常见路径 executablePath（Windows/macOS/Linux），
无可用浏览器时 C/M 组以明确原因红（基建缺失，非契约断言失败）。

**已知环境限制（本工作区沙箱实测）**：
- `node --test`（npm test）依赖子进程隔离（IPC 管道）；受约束的沙箱会报 `spawn EPERM` —— 此种环境用 `npm run test:direct`（同进程，断言相同）。
- 沙箱禁止启动浏览器进程（Explorer/Edge/Chrome 均 `spawn EPERM`）—— C/M 组在沙箱内只能以「无可用浏览器」如实红；在正常开发机/CI（能装 chromium 或调系统浏览器）自动转真实断言。
- npm 安装：cache 指工作区内 `--cache .npm-cache`（全局规则），禁止写 AppData。

## 6. 拍板点（✅ 已拍板：2026-09-04，用户确认「按推荐采纳」——定案即口径，任何人不得单边调整）

| 编号 | 议题 | 拍板定案（2026-09-04，用户确认按推荐采纳） | 落地说明 |
|---|---|---|---|
| T-1 | 耗时口径：规划文档「渲染 <500ms」 vs architecture「转换 <500ms」 | ✅ **已拍板**：convert() 外部计时 <500ms 为主口径；图片 OCR 冷启动（WASM/模型载入）按档位处理——**预热不计入** | C3/M2 断言保持 convert() 外部计时 <500ms；image 预热机制（预热钩子或分阶段计时，需 B 线 tesseract 封装配合）由 T4 落地，在此之前 image 冷启动红为契约预期。**2026-09-04 追加（T8′ 首载优化拍板，DD-14）**：预热钩子取消，语言包改为**同源懒加载**（`langs/`，lazy-init）——首次 OCR 冷启动含本地模型加载，按 T-1 档位豁免；「预热不计入」口径相应调整为「lazy-init 冷启动不计入」；断言数字与结构不变。**2026-09-19 追加（卡 002 · D 项，用户拍板 B′）**：把「预热后计时」**真正落地** —— image 用例同页两次转换：冷启动**只判防呆上限 ≤20,000 ms（非性能判据）**，**预热后**计时按 **`<500 ms` 主口径**断言（原 5000 ms 豁免窗口作废，保留作历史）。依据 = 2026-09-18 实测偶发超时 10,194 ms（Linux 侧控制变量证明与补丁无关；原做法只是把 flaky 留在门禁里）。**改口径 ≠ 悄悄改断言**：本条即登记 |
| T-2 | PDF 样例为纯拉丁文本层 | ✅ **已拍板**：保持现状（合成中文 PDF 需 CJK 字体嵌入，复杂度高；中文已由 txt/html/docx/xlsx 覆盖，注明即可） | 交付注释已含「PDF 样例=拉丁文本层」；如需中文 PDF 样例 → `real-*.pdf` 新增，不改契约样例 |
| T-3 | 样例归属 | ✅ **已拍板**：真实样例强制 `real-*` 前缀，严禁覆盖 `sample.*`（manifest 字节锁兜底） | ✅ **已落地**（2026-09-04）：`real-tables.docx`/`real-schema.xlsx`/`real-date.xlsx` 已入库并登记于 §3（B3 结构校验绿）；⚠️ 已发生一次真实冲突（20:37 A 线覆盖 sample.docx，被 B1/B2 字节锁发现并恢复） |
| T-4 | package.json 归属 | ✅ **已拍板**：四脚本语义保留（`test` / `test:direct` / `test:contract` / `gen:samples`）；devDependencies 合并追加不改语义 | 其他线扩展 package.json 时按此合并 |
| T-5 | docx 保留 GFM 表格 | ✅ **已拍板**（2026-09-04 用户）：docx 转换保留 GFM 表格，路径 = **mammoth→HTML→复用 HTML→MD 转换器** | 已落地为 C6 断言（docx 用例附加）：表格行 ≥2 + `| --- |` 分隔行 + 表头单元格文本「项目」「状态」；样例 sample.docx 已含 2×2 中文表格（无需改样例）；先红后绿：B 线 t10 按此路径实现后转绿 |
| T-6 | H2 白名单口径（2026-09-05 用户拍板，t10 发现 esbuild 常量折叠） | ✅ **已拍板**：断言语义改为「index.html 中 **fetchable 外域 URL ⊆ 白名单**」——白名单登记**解析性命名空间标识符**（域名级：`schemas.openxmlformats.org`、`www.w3.org`；理由注释：xmlns/DTD/schemaLocation 声明符，非网络请求、从不出现在 fetch/URL 构造）；运行时零外发由 C4（请求监听）兜底 | **已落地**（t11）：H2 改为域名级白名单判定（`H_URL_WHITELIST_HOSTS`）+ fetchable 语义注释；eee7ca1 构建产物实测复绿。**口径变更记录**：t10 发现 t6 的拆串（`'http'+'://schemas…'`）被 esbuild 常量折叠回完整 URL 字面量——语义未变（仍非网络请求），仅源码形态变化 → 白名单定版（域名级）；新增白名单域名须先在此拍板 |
| T-8 | **H2 口径收窄：只豁免 `<a href>`**（2026-10-18 用户拍板「选 1」；起因 = 卡 056 门面三 Tab 的设置页外链） | ✅ **已拍板**：H2 的判定对象从「index.html 中**全部** URL 字面量」收窄为「**可被自动请求的** URL 字面量」—— `<a href="https://…">` 是**用户主动点击的导航**（浏览器不预取、页面不自动请求），实现上先剥离锚点 href 再扫；同一 URL 若出现在 href 之外（fetch / import / src / 普通字符串）**照样判违约**。⛔ **不是放宽**：白名单域名集**一个没加**；零外发仍由 C4（运行时请求监听）与 sw.js 同源门兜底 | H2 换成新实现（剥离 → 扫描）；本表加本行；H 组标题与 H2 行同步改写 |
| T-7 | 导出/预览护栏阈值（2026-09-08 用户拍板，第六轮审查 §2.4 + B 组预览项） | ✅ **已拍板**：① 单文件内嵌上限 **20MB**——超限**自动切 zip 下载**（不报错、不静默）；② 预览截断 **1MB** + 固定提示文案「（预览已截断，完整内容请复制/下载）」，**不加「查看完整」按钮**（复制/下载仍为完整内容） | 落地为契约组 Q；上限经 `window.__doc2md.embedMaxBytes` 读写（测试调低上限验证超限分支，默认值 20MB 由 Q3 锁）；预览提示文案与阈值同属断言，调整即改口径 |

## 7. 红绿状态与转绿路径（如实）

- **2026-09-20 xlsx 数值长尾的显示归一（卡 007：用户拍板「没做先做」+ 给定"渲染层"口径）**：目标 = `34.200000000000003` 这类**仅由 IEEE754 表示噪声造成**的长尾在**渲染层**恢复可读形态，**解析层保持忠实读出**、**真精度一律不截**。
  - **落点判定（卡面只钉"层"不钉文件）**：落在 **`src/xlsx.js` 的「值 → 文本」那一步**（`serialDateOrRaw`）—— 理由：markdown 产物就是"显示"，而"一个数值单元格该显示成什么"只有这一层知道（`convert.js` 只做汇总、`ui.js` 只渲染整篇 markdown，都看不到单元格）。**同一文件里解析与渲染是两段**：解析阶段 10 个函数逐字未动（A3 证据见 §2 契约组 G9）。
  - **实现**：`src/xlsx.js` 新增 `sigDigitsOf` + `formatNumericLiteral`（有效数字 > 15 且含小数点 ⇒ 15 位显示；**整数/≤15 位一律原样**），`serialDateOrRaw` 重接（日期样式仍走 `excelSerialToDate`）。
  - **先红 → 后绿**：新增**契约组 G9**（见 §2）。**先红** = `tests 7 / pass 3 / fail 4`；**后绿** = G9 7/7、全量 **297 / 295 / 0 / 2**。
  - **A5（口径变更登记）**：四档实测**有长尾** ⇒ 走「新值 + 逐档说明」分支，三档变一档不变 ⇒ 见 §2 契约组 Y 的「2026-09-20 卡 007 再冻」；**夹具零改动**（`fileBytes` 四档不变）。
  - **两条 lint 硬门禁（`.replace`/正则坑）**：首版 `sigDigitsOf` 用了 `/^(\d*)(?:\.(\d*))?.../`（嵌套量词）⇒ `sonarjs/super-linear-regex` **error**；改成线性扫描后，`.replace(/0+$/, '')`（开头不锚定）**又被判 error** ⇒ 最终**首尾零裁剪也手写扫描**（见 `DEV-NOTES` 卡 007）。
  - **A3 硬证据**：`git worktree` 取开工基线 `416e7d2` 做函数级切片比对 —— **10 个解析阶段函数 + 3 个渲染阶段函数 byte-identical**，只 `serialDateOrRaw` + 两个新增函数变。

- **2026-09-20 图片 alt 连续空白折叠（卡 006：用户实测「括号有问题」）**：目标 = `![alt](src)` **不跨行**（alt 里的空行会让渲染器断在空行处 ⇒ 页面剩裸 `![` / `](`）。
  - **实现**（两条入口 = 同一条链）：`src/docx.js` 新增 `docxCollapseWs`（`\s+` → 单空格 + 保留既有 trim）供 `docxAltFromName` 用；`src/html2md.js` `imgFrag` 对 alt 折叠空白（**只折叠不裁剪** —— 裁剪会动到无换行输入的字节）。
  - **先红 → 后绿**：新增**契约组 I2**（见 §2）。**先红** = `tests 7 / pass 1 / fail 6`；**后绿** = I2 **7/7**、全量 **290 / 288 / 0 / 2**。
  - **A5 产物判据（卡面要求先测再判）**：实测四档 `Y_TIERS` 夹具**全是 `.xlsx`**（backend `xlsx-self`）、**产物里 `![` 出现 0 次** ⇒ 本卡改动**不可能**触及它们；**离线核对台 4/4 逐字节 + 浏览器 Y1 绿**（`66140 / 23611 / 352755 / 352759` 与冻结基线全等）。
  - **两条入口都实测**（A6）：改前 `html2md` 侧 `<img alt="a\n\nb">` → `![a\n\nb](x.png)`（**中招**，字面换行 / `&#10;` / CRLF 三种写法都中）；改后 I2-4 五形态全绿。
  - **A10 端到端**：等价构造「15 图 + 每张 alt 含空行」⇒ **15/15 单行**、渲染 **15/15 `<img>`、零裸 `![`**（改前 0/6）。用户原件（论文）不入库。
  - **A11 新发现实测（与卡面 non-goal 的前提**不一致**，已更正登记）**：① 卡面称「docx alt 的 `]` 未转义」——**实测不成立**：`descr="A]B](https://…)&#10;C"` ⇒ 产物 `![A%5DB%5D(https://example.invalid) C](…)`，**`]` 已被 `%5D` 转义**（因为 docx 的 alt 最终经 `imgFrag`，转义就在那里）⇒ 该「另立卡」候选**应撤回或改写**；② `descr` 为 Word 样板句时它**就是 alt 文本**（`![AI 生成的内容可能不正确。 …](…)`）—— 属 C1 口径（文档自带属性优先），**本卡不动**，待拍板是否收窄。
  - **坑（一手，进 `DEV-NOTES`）**：① 我第一次量四档时**漏了 `withTruncationNotice` 组装**（直接调 `xlsxConvert`），四档**恰好各少 113 B** ⇒ 差点误判「基线漂移」（**卡面警告的正是这类误判**）；② 造夹具时**字面换行会被 XML 属性值归一化成空格** ⇒ 必须写 `&#10;`，否则红回路造不出来。

- **2026-09-20 库回退路径「降级可见性」（卡 005：004-b + 007 同批）**：目标 = 卡 004 判定的两类**静默**降级**不再静默**，且**不动回退逻辑**。
  - **实现**（只动 `src/xlsx.js`，+199/−12）：`readDeclaredArea`（阶段①读 `<dimension>`）+ `probeSheetArea`（阶段②扫前 1000 行取实际列/行）+ `areaLossWarning`（**只有真的少才报**）+ `stylesDateRisk`（口径②）+ `parseSheetTagsLoose` / `xlsxFallbackSheets`（**007：回退也不再丢 sheet 名**）+ `normalizeSheetTarget` 抽出（童子军重构，行为逐字不变）。**`src/convert.js` / `src/ui.js` 未动**（`meta.warnings` 汇总与 `.warnings` 渲染早已具备 ⇒ 提示自动到 UI）。
  - **先红 → 后绿**：新增**契约组 G8**（见 §2）。**先红** = `tests 7 / pass 2 / fail 5`；**后绿** = 全量 **283 / 281 / 0 / 2**、G8 6/6。
  - **产物不变**：四档 Y1 基线（`66140` / `23611` / `352755` / `352759`）**逐字节 + SHA256 不变**（离线核对台 4/4 + 浏览器组 Y1 绿）—— 本批只改「提示」与「sheet 名」，**不碰 markdown**。
  - **A8 闸（不碰 T6）**：`parseStylesDateFormats` / `parseXfIds` / `xlsxSelfParse` 的 styles 调用点 / `xlsxParseSheetStream` 与基线 `9965d08` **函数级 byte-identical**。
  - **契约数（人工同步，nonGoal 5）**：`local_with_fixtures` → **`283 / 281 / 0 / 2`**；`ci_clean_checkout` → **`280 / 277 / 0 / 3`**（后者本机复现 CI 口径实测；CI runner 真实值待推送后自动对账）。
  - **坑（一手，进 `DEV-NOTES`）**：为过 `metrics` 拆函数时吃掉了「循环 `continue` 的二次检查机会」⇒ `<dimension>` 永远扫不到；**lint / 单测 / 离线核对台全绿，只有 G8 先红断言抓到** ⇒ 已改为**显式两阶段探针**（先读声明、再扫行，互不消费）。

- **2026-09-19 契约数自动对账（卡 003：把最弱的字段变成最强的）**：`docs/BASELINE.json` 的 `contract.*` 由「文字溯源」升级为「**机器现算比对**」。
  - **机制**：`node tools/baseline-check.mjs --from-tap <tap 文件> --scope <口径>` 解析 **TAP 摘要**（`# tests / # pass / # fail / # skipped`）并与 JSON 的 `contract[scope].counts` **逐项比对**；**不一致即 exit 1**，文案写明「哪一侧该改 + 改应然值需拍板」；**守卫绝不自动改写 JSON**（自动改写 = 把"数字漂移"变成"数字静默跟随"）。
  - **不依赖默认 reporter（实测）**：**Node 20（CI）默认 `tap`**、**Node 24（本机）默认 `spec`** ⇒ CI 与本地一律显式 `npm test -- --test-reporter=tap`；`--from-tap` 对**非 TAP 输入明确报错**（不静默当 0）。
  - **按口径分列**：CI 只校 `ci_clean_checkout`（干净检出无 `.私档/` ⇒ 组 Y 整组 skip）；`local_with_fixtures` **只能在有夹具的机器上校**。2026-09-19（卡 003）本机实测两口径双双 PASS：`276 / 274 / 0 / 2` 与 `273 / 270 / 0 / 3`（**未改任何应然值**）；**2026-09-20（卡 005）新增组 G8 后两口径各 +7 ⇒ `283 / 281 / 0 / 2` 与 `280 / 277 / 0 / 3`，双双对账 exit 0**（**这两个值后来被真实 CI run `35458379084` 的对账步确认**）；**2026-09-20（卡 006）新增组 I2 后两口径再各 +7 ⇒ `290 / 288 / 0 / 2` 与 `287 / 284 / 0 / 3`，双双对账 exit 0**；**2026-09-20（卡 007）新增组 G9 后两口径再各 +7 ⇒ `297 / 295 / 0 / 2` 与 `294 / 291 / 0 / 3`，双双对账 exit 0**（`BASELINE.json` 由人工同步 —— 守卫查不出自洽但陈旧的契约数）；**2026-09-20（卡 010）新增组 Z2 后两口径再各 +5 ⇒ `302 / 300 / 0 / 2` 与 `299 / 296 / 0 / 3`**（带夹具侧本机升权实跑 exit 0；干净检出侧经真 CI run `35515740260` 对账确认）；**2026-09-20（卡 011）新增组 Z3 后两口径再各 +3 ⇒ `305 / 303 / 0 / 2` 与 `302 / 299 / 0 / 3`**（带夹具侧本机实跑 exit 0）；**同日卡 011 第二轮（`A8`/`A9`）组 Z3 再 +2 ⇒ `307 / 305 / 0 / 2` 与 `304 / 301 / 0 / 3`**（带夹具侧本机实跑 exit 0；干净检出侧经真 CI run `35520749619` 对账确认）；**2026-09-21（卡 011 第三轮 · `A10`）新增组 Z4 后两口径再各 +6 ⇒ `313 / 311 / 0 / 2` 与 `310 / 307 / 0 / 3`**（带夹具侧本机实跑 exit 0 **且 `--from-tap` 对账 exit 0**；干净检出侧经真 CI run `35588293123` 对账确认）；**2026-09-21（卡 012）不变量**（纯新增 `tools/` 守卫 ⇒ 契约数不动）；**2026-09-21（卡 013 · `android/` 收尾）新增组 Z5 后两口径再各 +4 ⇒ `317 / 315 / 0 / 2` 与 `314 / 311 / 0 / 3`**（带夹具侧本机实跑 exit 0 + `--from-tap` 对账 exit 0；干净检出侧按同一映射推得，待真 CI run 对账）；**2026-10-18（卡 058）新增组 Z7 后两口径再各 +10 ⇒ `353 / 351 / 0 / 2` 与 `350 / 347 / 0 / 3`**（带夹具侧本机实跑 exit 0 + `--from-tap` 对账 exit 0；CI 口径本机实测 350/347/0/3 且与 TAP 对账 exit 0）；**同日卡 058 返工（文件卡 + 全屏查看器 + 固定批量条）组 Z7 再 +1（Z7-9）⇒ `354 / 352 / 0 / 2` 与 `351 / 348 / 0 / 3`**（两口径 TAP 对账 exit 0）。
  - **负例必红**：`tools/guard-selftest.mjs` **19/19**（新增：① TAP 摘要被篡改 ⇒ 红；② JSON 契约数被改**但仍自洽** ⇒ 红 —— 这一条只有 TAP 对账抓得住）。
- **2026-09-19 大文件流式化批（卡 002：P1 流式 + A9/A10 预检提示）**：目标 = 大 xlsx 峰值内存由 **O(文件)** 变 **O(窗口)**（设计见 `docs/大文件路径专项-验收判据-20260917.md`）。
  - **实现**（两提交、顺序写死：**先流式化 → 再撤护栏**；中间态未上线）：`src/xlsx.js` 三处流式化（工作表 XML / `sharedStrings` 逐块解压 + 增量 `decode({stream:true})` + 跨块续接缓冲）+ 内部 `meta.scan = { bytes, rows }`；随后**撤除** t33 的 `sharedStrings` **4 MB 护栏**（判据错位：`compSize` 是压缩率、与内存无关；回退的库路径本身才是内存大户）+ `src/convert.js` **A9 预检**（**只读 ZIP 中央目录 offset+24**，不解压）+ `src/ui.js` **A10 解析前提示 + 双让帧**。
  - **口径变更（唯一对外可见处，用户 2026-09-19 拍板「选项 1」）**：两档大夹具改走快路径后表宽 **18 → 22 列** ⇒ **大档 Y1 基线重冻**（登记见 §2 契约组 Y）；**小档逐字节不变**；等价性台证明**流式化本身零字节变化**（旧快路径 vs 新流式 ⇒ 四档 markdown 逐字节相同）。
  - **实测**：浏览器 `3-big` **441–535 ms**（旧 55–99 s）· 解析量 **802,816 B**（≤ 8 MB、两档差 **0%**）· 小档 66,140 B / 23,611 B 与原基线一致 · A9/A10 浏览器实证：提示在 **t=149 ms** 画出、转换 441 ms 完成（提示不进产物）。
  - **口径（T-1 B′）**：image 冷启动改为「只判防呆 + **预热后**按 `<500 ms` 计时」（见 §6 拍板点 T-1 追加条）。
  - **回箱结果（2026-09-19 晚；两份回执均逐文件核验）**：
    - **Linux 独立验收（弱独立：换机 + 换环境 + 换数据通道）**：组 Y **三绿** · 契约 **276 / 274 / 0 / 2**（与期望逐项一致，`✖` 0 条）· 组 C 预热后 **41 / 43 ms** · lint 0-0 · metrics **21 / 502 / 超限 0 / 0.4%** · pwa **48/48** · OCR **PASS(93)** · `meta.scan.bytes` 两档均 **851,968 B（差 0%）** · **`HEAD^{tree}` == `59fc644^{tree}`**（五笔逐笔 tree 相同）。
      ⚠️ **负对照未取得断言级红**：本机 5.78 GiB 内存跑不下旧实现的大档（3-big 渲染进程被内核 OOM），改用**谓词级现场量**逐条证伪：md **339,912 ≠ 352,755** · **无 `meta.scan`** · **70,026 ms ≥ 5,000 ms** · 3-big 树峰值 **5,346 MB → OOM**（形态与单据预期不同，已如实登记）。
    - **手机侧真机（`V2573A` / Android 16）**：两档**都能产出**且**指纹与我方重冻基线逐字节相同**（`96127CB7…` / `519D58AA…`）· 夸克 **609 / 742 ms**（修前 286.8 s）· 整包 PSS 峰 **1.13 / 0.86 GiB**（修前 12.63 GiB）· **转换边际 +131 MB**（÷解压后 361.0 MiB ≈ 0.36×，修前 ≈35.5×）· **A10 提示条截图实证**（361.0 MB / 最坏约 90 秒）。
  - ⚠️ **两条新登记（**未拍板、未实施**，均超出卡 002 范围）**：① **浮点显示**：夹具 XML 里存的就是 `34.200000000000003`，新路径**忠实读出** ⇒ 50 行可读性下降（旧路径做过数值归一）；若要恢复须在**渲染层**格式化，**不是解析层**。② **A10 提示条在秒级时代读不到**：渲染正常（有截图）但批次内页面 ≈7 Hz 重排；三选一 = 固定视口 sticky / 只在预计 >N 秒时显示 / 移除。
  - ⚠️ **一条判据口径（Linux 侧发现，需拍板）**：同一次运行「**保留量**」修前 +6.4–7.4 GB → 修后 **+0.2 MB**（强证脱钩）、「**窄窗口**（convert 内）」**+468 MB 达标**、「**宽窗口**（含 47.4 MB 装载）」**+646 MB 超 500 MB** ⇒ **内存判据必须写死窗口定义**（建议采用"转换边际：基线→峰"；落地位置 = `docs/大文件路径专项-验收判据-20260917.md` D4）。

- **2026-09-16 P1 批（PDF 文本空间位移未乘 `Tm` 缩放 → 顺序错乱；组 U 续号 **U9**）**：来源 = **手机侧真机实测**（钉钉收到的 WPS 导出 PDF，9 页通知：字符全对、顺序错乱、**零警告**）+ 电脑侧算子级独立取证（`.私档/项目/复盘/20260916-P1根因-电脑侧.md`）。
  现象与物证：手机侧产物与电脑侧本环境重跑**逐字节相同**（10,561 B / `C344E9C530F9…`）⇒ 缺陷确定性复现。
  根因（**实测**，非推断）：旧实现把**文本空间**位移量当**用户空间**累加 —— 真机 PDF 用 `TD`（dy≡0）**3229 次**、`Td` **0 次**、`Tm.a ∈ {0.03, 0.045, 0.05}`、`Tf` 虚高 20×；对照 Chromium 打印 PDF 的 `Tm.a` 恒 **1**、用 `Td`。**两版中间假设都被自己的实测否决**：「翻转是根因」（手机侧对照实验已推翻）·「`cm` 逐对象变化」（实测 showText 处 CTM 去重 = **1**）·「同一行混用缩放」（实测 **0/82** 行混用）。
  口径（用户 2026-09-16 拍板「**浅修** + 合成样例入库 + 插队最前」）：**有效字号 = `Tf × hypot(a,b)`**；`TD`/`Td`/`TL`/`T*` 的位移与 leading 分别乘 `hypot(a,b)` / `hypot(c,d)`；`BT` 复位缩放（规范：文本矩阵复位为单位阵）；`Tm` 的 e/f 是用户空间平移，**不缩放**。实现 = `src/pdf.js`（5 处，全部带注释）。
  提交链：`62f3f84`（先红：`sample-scale-td.pdf` 1,193 B / `78D67DA8…` + U9）→ `9b6e9c7`（实现 + 产物重建）。
  **两相实测（captain 升权实跑）**：**先红** = 组 U `tests 11 / pass 9 / fail 2`，U9 实际输出 `OSTNEHWECIOORNDDLLIINNEE` —— 暴露**两层**后果：① 行内 x 交错（推进 280 而非 14）② **字号未随缩放致行分组容差 140 > 行距 30 ⇒ 三个视觉行并成一组**；**后绿** = 组 U **11/11**、全量 **256 tests / 254 pass / 0 fail / 2 skip**、lint **0**、metrics 17 文件 / **361 函数** / 超限 0 / 0.5%、pwa-audit **48/48**、verify:ocr **PASS(93%)**；产物 **121,229 B / `9EA390B955BBA9C4E62BD5A58DD78073635575F4779572494C89897D36710A11`**（旧 120,987 B / `14773E5F…`）。
  **等价性台（两层，用户硬要求「既有正常 PDF 逐字节不变」）**：**函数级**（`.tmp/equiv-pdf.mjs`，before/after 两版 `src/pdf.js`）= 纯函数 25 场景 + **12,992** 参数扫掠 + 600 随机（LCG 固定种子）+ 全 BMP `isCjkChar` → **0 差异**；`tests/data` 11 份 PDF 的 `pdfPageRuns` 逐字段对比 → **既有样例 0 差异**（唯二差异 = 新样例本身：`fontSize 280→14`、`x 72/352/632→72/86/100`）。**产物级**（`.tmp/equiv-pdf-product.mjs`，真产物 + 真 `convert()` × 19 份语料）→ **A 组 16/17 逐字节相同**（10 契约样例 + 2 Chromium 对照 + 3 软著 PDF + OCR 文本）；B 组 WPS 乱码 → 与渲染页**逐行对齐**。
  **唯一例外（用户 2026-09-16 拍板接受）**：`real-cid-paper.pdf` —— 与 WPS **同族**（`Tm` 缩放 8–31、`Td` 0 / `TD` 6,586 次、`Tf=1`），老输出本就含交错串，新输出分行正确（论文标题/作者/单位略）；**C2 判据两版均通过**（CJK 4,105 → 4,109、占比 61.9%、三子串命中）⇒ 判定为**同一缺陷的第二个受害者**，非回归。
  **两条教训（已提炼）**：① **只查 `includes` 的断言抓不到顺序错乱** —— C2 对上述交错输出照样判绿（手机侧 §9-2 的经验在本侧独立复现）；② **「参考实现与待测实现输出相同」不等于都对** —— 第一版参考实现矩阵复合顺序写反（`mul(translate, Tlm)`），与 doc2md **逐字相同**，靠**渲染页目视**这一外部基准才识别出来。
  **登记（未做，非本批引入）**：逐字 PDF 的**拉丁/数字**被 ruleB 逐字空格打散（如 `2 0 2 6`）—— CJK 有规则C 抑制、拉丁/数字没有，留待后续拍板。
  **独立验收（Linux 侧，2026-09-16 12:36–12:52）—— 五项全绿，已通过**：真 chromium（未回退 msedge）· **V-1** 契约 `256 / 254 pass / 0 fail / 2 skip`（28.31s）+ 组 U **11/11**（与本侧逐项一致）· **V-2 负对照（决定性）**：`git checkout 62f3f84 -- src/pdf.js` + 重建 → 组 U `11 / 9 / 2`，`not ok` = U9 + 组壳，U9 消息 `行内顺序错乱（期望 ONETWO…）："<!--page1/1-->OSTNEHWECIOORNDDLLIINNEE"` —— **与本侧实测逐字相同**，还原后 **11/11** · **V-3 等价性 A 组** `相同 10 · 变化 1 · 缺件 0 · 违规 0`，退出码 0（10 份 normalized 参考值**逐条一致**；B 组 `sample-scale-td.pdf` `FE8955077108` → `1AEE3AD15645` = 51 → 68 字符）· **V-4 渲染基准**：用 pdf.js 渲染路径（`pdftoppm` 缺失，按纪律不装包）自造 PNG → 目视三行 `ONETWO / SECONDLINE / THIRDLINE` 顺序正确 ⇒ **期望值确非自证** · **V-5 换数据**：自造 `Tm 0.03/0.045 + 整词 Tj` 的 PDF（与样例参数不同）→ 旧产物 `ALPHAGAMMAEPSILONBETADELTAZETA`（三行拍平成一行）→ 新产物**三行正确**，无回归。
  **Windows 侧核验（回箱后实测）**：交付 **34/34 项字节 + SHA256 全相符**（合计 423,267 B）；TAP/日志原文直取核心判据复算；**两张渲染 PNG 由本侧亲自目视确认**（`ONETWO/SECONDLINE/THIRDLINE` 与 `ALPHA BETA/GAMMA DELTA/EPSILON ZETA`）。
  ⚠️ **计划外发现（Linux 侧 §7.1）**：**负对照态产物 ≡ 线上 v0.1.8 发布产物**（`120,987 B / 14773E5F…F3F178`）⇒ U9 的红**等价于「P1 缺陷在线上 v0.1.8 中真实存在」**，且反证构建链跨平台可复现（同源码 → 同产物）。
  **Linux 侧夹具保真度教训（§7.2，已采纳）**：自造件初版渲染**上下颠倒 + 镜像** —— 抄了 `Tm` 负缩放却没抄配套的 `1 0 0 -1 0 842 cm`（样例靠「cm 翻转 + Tm 负缩放」两次抵消才正常）⇒ **夹具必须先渲染目视确认「它本身视觉正常」再拿去比结论**。
  **未验证项（保留登记）**：U1 未重跑 `npm ci` · **U2 未独立复算「函数级台」**（该台脚本未随单提供）· U3 未复核 7 份私有语料（含 `real-cid-paper.pdf` 的 A 组例外拍板）· U4 V-4 用 pdf.js 渲染路径替代 `pdftoppm` · U5 未重复取样 · U6 自造件仅 1 份、未覆盖真机中文 WPS 形态。

- **2026-09-15 S4 判据门批（组 S 续号 S4-8..S4-14；阈值 2/10 → **3/4**；用户 2026-09-15 拍板）**：来源 = 收口批留下的 C4/C10/C13 未修 finding（小 nonAscii 基数下门放行 → 小文件被 gb18030 整篇改写）+ **决议6 附加条件①/② 的夹具缺口前置**（先补夹具/守卫网，再动门）。
  口径（用户 2026-09-15 拍板，**取代决议6 的候选⑤ `fffd>=5`**）：`fffd >= 3 && nonAscii > 0 && fffd*4 >= nonAscii`。**为什么不是 5**：三套阈值 × **17 例实测矩阵**（脚本 `.tmp/s4-gate-probe.mjs`，t12 对抗台重建件 + 仓库 F/S4 既有例 + 极短 GBK 边界）——现门 2/10 = **14/17**（破 C4/C10/C13）；候选⑤ 5/4 = **13/17**（**打破仓库既有 F6 短 GBK「hello world 你好」fffd=3 → 回归乱码**）；本次 3/4 = **16/17**。⚠️ **决议6 附加条件① 点名要纳入的是 F1/F2，实测其 fffd=6 反而安全；真正的破例落在没被点名的 F6 与 E2/E3** —— 教训：守卫清单要按**语义类别**取全（短 GBK / 极短 GBK / 微损坏 UTF-8），不能只列点名的几条。
  边界（如实登记，S4-14 锁行为）：单个坏字节最多产 1 个 U+FFFD ⇒ **fffd=2 与「2 字节真 GBK 单汉字」签名相同、无法区分** → floor=3 选择保住「UTF-8/ASCII + 2 处损坏不被整篇改写」，代价 = **2 字节单汉字 GBK 不再自动回退**（E1）。如需兜底须另加手动编码选择（**v1 范围外**）。
  **夹具形态**：S4-8..S4-14 全部**页内现造、不入库样例**（与 S4-5/6/7 同规格）。⚠️ **t12 原始字节不可得**（生成脚本在 `.tmp/qa-t12/`，已清理）→ **重建件**（判据值同量级非同值，明细见 §2 组 S 表下注）。
  **勘误**：决议 R1 与 HANDOFF §3 A5.3 曾记「**C8（8 B 真 GBK）**」—— t12 原始输出为 **C8 = S4-5 型 10,796 B + 2 截断**（fffd=2 → 期望保持 UTF-8）；「8 B」是 F1/F2 的量级（同步修正 DEV-NOTES 与 HANDOFF）。
  提交链：`33ed402`（先红断言：组 S 续号 S4-8..S4-14，+90/−0）→ `14d8544`（`src/sniff.js` 两常量 + 注释；产物重建）。
  **官方两相（captain 升权实跑，Windows / Node 24 + 系统 Edge 回退）**：**先红** = 只跑组 S → `tests 33 / pass 28 / fail 5`（S4-11/12/13/14 ✖ + S4 组壳；守卫 S4-8/9/10 ✔），其中 S4-12 实际输出 **`"浣犲ソ涓栫晫浣犲ソ涓栫晫浣犲ソ涓栫晫  鞍"`** —— 与 t12 原始记录**逐字一致**；**后绿** = 全量 **253 tests / 251 pass / 0 fail / 2 skip（50.5s）**、组 S **33/33**、`npm run lint` **0**、metrics 17 文件 / **361 函数** / 超限 0 / 0.5%、pwa-audit **48/48**、verify:ocr **PASS(93%)**；产物 index.html **120,987 B / SHA `4A15BA5135D1F7849553BE468BD8E1EF3A43D89D99F6FD8C69E20F1F7979EEA6`**（旧 120,988 B / `2EE82D47…1CBB`；bundle 82,513 → 82,512，−1 字节自洽）。
  **独立验收（Linux 侧，2026-09-15 19:38–19:41）—— 六项全绿，已通过**：真 chromium（未回退 msedge）· 契约 **253 / 251 pass / 0 fail / 2 skip（25.8s）** + 组 S **33/33**（与本侧逐项一致）；**V-2a 负对照**（切回 `2/10`）→ 组 S `33 / 28 pass / 5 fail`，红 = `not ok 11/12/13/14`（S4-11/12/13/14）+ 组壳、守卫 S4-8/9/10 绿；**V-2b 负对照（决定性）**（切到候选⑤ `5/4`）→ 全量 `253 / 249 pass / 2 fail`，红 = **F6**（`not ok 7`，消息 `输出含替换字符 U+FFFD："hello world ���"（短 GBK 中文替换占比 <30% 未触发兜底）`）+ 组 F 壳 → **「候选⑤ 会打破 F6」在本侧独立成立，无需重评阈值**；`iconv` 真 GBK **3/3 字符串全等**（+`python3` 复证）→ 手抄码点表未被证伪；产物 build 前后均 `120,987 B / 4A15BA51…9EEA6`（构建幂等 + 跨平台逐字节一致）；终态 `git status --porcelain` 0 行、`main` 指针未动。
  **Windows 侧核验（回箱后实测）**：交付 **25/25 项字节 + SHA256 全相符**（23 件产出 = **186,251 B** 合计，+ 被验对象 `src/sniff.js` / `tests/contract_v1.test.mjs`），`index.html` 单独实测同值；核心判据**直取 TAP 原文**复算，非采信转述。
  ⚠️ **计划外发现（Linux 侧 F-1，产品级事实）**：**负对照态 A 精确等价于线上发布的 v0.1.7**（`FFFD_MIN=2` / `FFFD_RATIO=10` + 产物 `120,988 B / 2EE82D47…1CBB` 逐字节一致）⇒ 这三类静默错（C4/C10/C13）**在线上 v0.1.7 中真实存在，本批修复尚未上线** —— 发布节奏由用户拍板（本记录只陈述事实与推断链）。
  **未验证项（保留登记，不编根因）**：U1 未重跑 `npm ci`（沿用既有 `node_modules`）· **U2 未独立复算「三套阈值 × 17 例」矩阵**（`.tmp/s4-gate-probe.mjs` 未入库 → 本侧只独立验证 `2/10` 与 `5/4` 两端点）· U3 未审阅 `b8311ff` 文档回填内容 · U4 未重复取样（本批均确定性断言）· U5 未评估 S4-14 边界（2 字节单汉字 GBK）的真实场景频率。
  **附带登记**：**F-2**「尺寸相同不能当不变量」再实例（`3/4` 与 `5/4` 同为 `120,987 B`、哈希不同：`4A15BA51…` vs `633B5F2F…`）；**F-3** Linux 侧采集脚本自身缺陷（`grep` BRE 下 `\+` 是量词 → 改 `-cF` 后命中），**属脚本缺陷、断言条件未改**。

- **2026-09-15 独立验收（v0.1.6 + v0.1.7 合并，Linux 侧）—— 六项全绿，已通过**：真 chromium 契约 **246 / 244 pass / 0 fail / 2 skip**（与本侧逐字一致；原始日志第 304–311 行）；真机样张 **4/4 达标**（CJK 438 / 268 / 65 / **276**）；**方向重试三态均可读（正立 / 逆时针 90° / 顺时针 90° 各 101.0%）**；成本 **1.30×**（无 2× 翻倍 ⇒「成本只在坏例」）；**负对照：切回 v0.1.6 实现后同一逆时针夹具 CJK 0/84 = 0.0%（全篇乱码）→ v0.1.7 为 101.0%** —— **因果锁定**（负对照态产物 = `119,699 B / 3D044AA0…` = v0.1.6 产物哈希）；预缩放矩阵 3000×2000→**1500×1000**、800×600→**原样**（只缩不放）+ `tessedit_pageseg_mode: '3'` 显式确认;metrics 17 / **361** / 超限 0 / 0.5%。
  Windows 侧实测核验 **29/29 文件字节 + SHA256 吻合**；**U1 已关闭**（补件后探针 5/5 · 5/5 · 6/6 · 5/6，且替代路径「产品路径产出 vs 用户手上 `.md`」**去空白后 100.00% 一致**）；**U2 由本侧结案**（真机旋转页的旋转方向属 AUTO **支持侧** → 首次即可读、**不触发重试**，故 v0.1.6/v0.1.7 结果相同是**正确行为**）；U3–U6 保留。

- **2026-09-15 v0.1.7 批（新增组 X：OCR 方向重试；用户拍板"不加 10MB / 只重试一次 / 取更优 / 阈值写死"）**：来源 = **产品路径实测**发现 tesseract 的 AUTO **只认一个旋转方向**（同一 10 行中文夹具：顺时针 90° → CJK 118/123；逆时针 90° → CJK 7 全篇乱码），而用户的真机旋转照片恰好落在"支持"的那一侧（故 v0.1.6 复测通过）。
  口径：触发 = **与 `ocrWarnings` 同一口径**（提示即行动 ⇒ 成本只在坏例）；动作 = **顺时针旋转 90° 重试一次**（`rotateImage90`，**不加 OSD 资产**）；**只重试一次 / 取更优（写死打分 `conf − 100 × 拉丁占比`）/ 阈值写死**。
  实现：`src/ocr.js`（`rotateImage90`）+ `src/convert.js`（重试 + `ocrOnce` / `cjkLatin` / `ocrScore` / `poorOcr` + 常量）。
  **两相实测（Windows / Node 24 + 系统 Edge 回退；captain 升权实跑）**：**先红** = 只跑组 X → `tests 6 / pass 1 / fail 5`（X1/X3/X4/X5 按设计红，X2 守护绿）；**后绿** = 全量 **246 tests / 244 pass / 0 fail / 2 skip（46.7s）**，lint 0 warning、metrics 17 文件 / **361 函数** / 超限 0 / 0.5%、pwa-audit **48/0**、verify:ocr **PASS(93%)**；产物 **120,988 B / SHA `E5037CE1718D2B7FECE5C570722861C18314F285B90866D05590FA34867F7970`**。
  **产品路径三态（真 chromium + 真 OCR，本侧实跑）**：正立 118（1288ms，不重试）/ **逆时针 90°：7 → 118**（2263ms，重试生效）/ 顺时针 90° 118（873ms，不重试）。
  **独立验收：待 Linux 侧。**

- **2026-09-15 v0.1.6 批（新增组 W：OCR 输入质量；用户拍板三项口径）**：来源 = **真机 4 张样张实测网格**（用户提供 4 组「.jpg + 其手机端 .md」）→ 定位 **tesseract.js 隐式默认 PSM 6（SINGLE_BLOCK）** 是「图旁正文整段丢失」「90° 旋转页整页乱码」的根因；**PSM 3（AUTO）在 4 张上从不最差，且是旋转页唯一可读配置**（**旋转无需 OSD 资产**）；长边缩放至 ≈1500px 使探针 2/5 → **5/5** 且提速 30–60%。
  口径（用户 2026-09-15 拍板）：① 长边 >1500px 预缩放（只缩不放）② 显式 PSM 3 ③ 质量信号 = 低置信度 + 高拉丁占比（**仅中文场景**判「版面或方向问题」）。
  实现：`src/ocr.js`（`OCR_PSM` / `MAX_OCR_EDGE` / `prepareOcrImage`）+ `src/convert.js`（接入 + `ocrWarnings` 增判据）。
  **两相实测（Windows / Node 24 + 系统 Edge 回退；captain 升权实跑）**：**先红** = 只跑组 W → `tests 7 / pass 3 / fail 4`（W1 `params=[]` / W2 `{w:3000,h:2000}` / W4 `warnings=[]` 三条按设计红，W3/W5/W6 守护绿）；**后绿** = 全量 **240 tests / 238 pass / 0 fail / 2 skip（51.3s）**，`npm run lint` **0 warning**、metrics 17 文件 / **353 函数** / 超限 0 / 0.5%、pwa-audit **48/0**、verify:ocr **PASS(93%)**；产物 index.html **119,699 B / SHA `3D044AA0E741EED97C111EDC39658320049D64FDE622E03AB79C8AFBB4993D4C`**（blob `4adb0c820a76fa40f44c03ab4a1befe16afdf2e5`）。
  **连带修正**：组 R 的 R3 假 worker 补 `setParameters` 空实现（测试桩随接口升级，**R3 断言未动**）。
  **独立验收：待 Linux 侧（真 chromium + 真 OCR 端到端）—— 未完成前本批不算验收通过。**

- **2026-09-15 v0.1.5 批（组 R 新增 R3：图片 OCR 路径先红后绿；用户「开修」）**：来源 = **真机验收报告**（用户当日交付的移动端验收材料）——**图片直传是第二条 OCR 入口**：`src/pdf.js` `ocrPageToText` 早已调用 `collapseCjkSpaces`，而 `src/convert.js` `imageConvert` **漏接** → 中文照片 OCR 结果保留 tesseract 的词分空格（用户可见症状「湖南 新 晃 侗 族 自治 县」）。**R2 是产物级正则、只锁 pdf 路径 → 图片路径属该组盲区**（R2 为冻结断言，本批**只新增 R3，R1/R2 逐字未动**）。
  断言（R3）：页内把 `window.Tesseract` 换成假 worker（返回带词分空格的 OCR 原文，**零真 OCR 成本、确定性**）→ canvas 造最小合法 PNG → 走真实 `convert()`（嗅探 → `imageConvert`）→ 断言输出已合并。
  **实测两相（Windows / Node 24 + 系统 Edge 回退；captain 升权实跑）**：**先红** = 只跑组 R → `tests 4 / pass 2 / fail 2`（R3 ✖ `actual '湖南 新 晃 侗 族 自治 县'` vs `expected '湖南新晃侗族自治县'`；R1/R2 ✔ 保持绿），exit 1；**后绿** = `src/convert.js` 接入后重建 → **233 tests / 231 pass / 0 fail / 2 skip（48.9s）**，exit 0，组 T（产物一致性）绿；产物 index.html **118,263 B / SHA `200D004B11871F7BFDA4F7DA5112BD2F2963FB78630B8367794BC0F40E2E4DB0`**（blob `0258682558efce124784bbadd0ad1447dea72d8b`）。
  **未做（登记）**：真 OCR 的图片端到端（真 tesseract + chi_sim 跑中文图）**未进快契约组**——契约组需保持确定性与时长（当前全量 48.9s）；该形态由真机验收与 `npm run verify:ocr`（英文令牌）间接覆盖。若要入库，需先补「中文合成样例 + 时间预算」拍板。

- **2026-09-12 第八轮审查修复批（组 K2 22 例 + 组 G7 8 例先红后绿；AgentTeams `doc2md-v014`）**：来源 = `docs/doc2md-第八轮审查报告-2026-09-12.md`（ZCode，v0.1.3 发布后全量复查）—— §1.1 行内代码含反引号破坏输出结构（P2）、§1.4 SVG/表单/canvas 文本泄漏、§1.5 li 内表格合并告警丢失、§1.2 xlsx 1904 日期系统静默错 1462 天、§1.3 `decodeXml` 链式替换双重解码、§1.6 数字实体截断（另 §3.1 科学计数法 / §2.1 本地 lint 基线 / §3.3 注释清理）。captain 逐条复现后开修（用户 2026-09-12「现在开修」）。
  拍板：报告口径全采纳 + 两处加严（`date1904` 按 xsd:boolean 全形态：`1/true → 1904`、`0/false/缺省 → 1900`，**属性存在不算命中**；嵌套 li 告警同样透传）；§1.4 remove 集合 = `svg/canvas/object/iframe/embed/audio/video/select/option/textarea/button`，**`label` 保留**；§3.2（cjk `%` 半合并）**不动**、登记待拍板。
  提交链：`4329c21`（先红断言：组 K2 22 + 组 G7 8，+250/−0）→ `82cc702`（html2md 三修 +33/−16）· `54cfdf8`（xlsx 三修 +55/−24）→ `7854023`（eslint ignore 对齐 .gitignore）+ `ce4c743`（sniff 注释清理）→ `fc9efef`（产物 index.html **113,561 B / SHA `22CB96C20714A12326C1F4A4C2FD028E4197111CF22B587447EFBB547FD30D0F`**）+ `b29770b`（metrics）。
  **官方两相（captain 升权实跑）**：**先红** = 只跑新组 `K2|G7` → `tests 32 / pass 8 / fail 24`（K2 红 17 / G7 红 5 + 2 组壳；控制组 5 绿按设计保持绿），exit 1；**后绿** = 全量 **212 tests / pass 212 / fail 0（47.5s）**，exit 0；`npm run lint`（全量 src+tools）**0 error / 0 warning**；metrics 17 文件 / 332 函数 / 超限 0 / 重复率 0.5%。断言文件 blob 全程 `5bfa64bb…` 未变。
  **独立验收（t5 / qa-dev，PASS）**：三方同哈希 pin（HEAD = 工作树 = 被测副本）；换数据 = 自写 ZIP 头 + zlib 造 8 个工作簿（1904 两形态 / 1900 三形态 / 属性乱序+单引号 / 空格形态 / deflate）与 19 条 HTML → 产物 8/8 + 41/41、`src` 直调同判（产物 ≡ src）；**负对照 pin 住**：修复前产物 `c9e8ca9a` → 32 红（契约 17 条与先红登记逐条一致）、修复前 `src/xlsx.js` `5625444e` → 8/8 kit 红；零回归差分 36 语料 **UNEXPECTED=0**、4 docx 样例 md+warnings 逐字节相同。
  **交叉审查（t6；因基础设施故障 transfer 给 qa-dev，verdict = pass）**：html2md 对抗 16 例（产物 16/16、src 16/16、自写解析器回读 9/9，围栏 1/2/3/4/6 正确；修复前产物 10 红）；xlsx 2 工作簿 × 35 单元（serial 0/60/负值/超大/科学计数 ± 指数 + 多层转义 + `&#x10FFFF;`/`&#x110000;`/非法实体）与独立期望 **0 不符**。
  **未修观察（非阻塞，登记）**：① ~~`&#xD800;` / `&#0;` 按码点直出（脏数据边界，建议后续映射 U+FFFD）~~ ✅ **已闭环（2026-09-14 实测：已输出 `U+FFFD`，符合 WHATWG）**——数字字符引用数字为 0 / 孤立代理 / 越界（>U+10FFFF）时规范要求 `U+FFFD`；契约组 V V6-1 锁死，本条过时登记同步更新于 `docs/spec-conformance-tests.md` §3.9 与 `docs/HANDOFF-主开发线.md` §8.8；`&#x;`（缺失位数）**单列一条 low**（规范要求字面回填 `&#x;`；docx 路径 = mammoth 解出 `U+0000` → html2md 的 `DOMParser` 层归一 `U+FFFD`，与字面要求不符；**是否修待用户拍板，本批不修**，V6-3 锁现状）；② 1904 下 serial 2958465 → 10004 年（输入越界）；③ 行内 code 含换行保留原换行（CommonMark 合法）；④ **html2md 字符引用/输入流边界 2 条规范偏差（2026-09-14 captain 实跑登记，均 low，待用户拍板，本批不修）**：④a 输入流 `U+0000` 当前**被丢弃**（`A` + NUL + `B` → `AB`）——WHATWG「输入流预处理」要求替换为 `U+FFFD`（契约组 V **V6-2** 按现状锁定；同条更正 ① 中「docx 路径经 DOMParser 归一 U+FFFD」的机制描述：`U+0000` 实测被丢弃，docx 源 `&#x;` 的实际产出待拍板修复时统一重测）；④b `&#x;`（缺失位数）当前输出 `U+FFFD`——WHATWG §13.2.5.81 要求原文回填字面 `&#x;`（契约组 V **V6-3** 按现状锁定）。两条均为「**按现状锁 + 显式登记偏差**」，不按规范值断言（规范值会永久红、卡死门禁），也不假装符合规范。
  **流程发现（重要）**：① reviewer 会话连续两次 `DeepSeek API error (HTTP 400 INVALID_REQUEST)` 秒败 —— 后经用户确认根因是**宿主内存泄漏崩溃**（非会话问题）；② 崩溃触发框架**自动重试**（t6 累计到 attempt=5），内存不稳时形成「重试 → 重装大上下文 → 尖峰 → 再崩」回路 → **止血 = 归档团队**（已执行；归档后 `.agent-teams` 零写入、子代理 0 running）；③ **防再犯**：失败即停不交给框架重试 / 任务书瘦身（重活收到 captain 侧）/ 任务全 terminal 立即归档 / 崩前征兆 = attempt 递增 + 大内存 node(>400MB) + msedge 堆积；④ 成员往来邮件一处日期笔误（`1904-01-14` 应为 `2004-01-14`）经全库 grep 确认**未落进任何文件**。

- **2026-09-11/12 规范符合性 S4+S5 收口批（S4-5..S4-7 / S5-4 / S5-5 先红后绿；AgentTeams `doc2md-s4s5` 续跑）**：来源 = 首轮交叉审查的 3 条 finding（S4-R1 全文 ≥2 处零散 U+FFFD 触发**整篇 gb18030 mojibake**；S5-R1 同前缀混排漏改；S5-R2 属性值含 `>` 漏改）→ 用户 2026-09-11 拍板「**修完再发**」（口径 A′）。
  口径：**A′** = `fffd >= 2 && nonAscii > 0 && fffd*10 >= nonAscii` 才进 gb18030 回退（次级比较放宽为 `countFffd(g) < fffd`）；**S5** 改**单正则交替分支**（自闭合分支优先 + 属性段引号感知），替代「两遍换序」（后者对 `w:val=false` 自闭合仍有同类漏改）。
  提交链：`6a891a2`（t8 先红断言 +76/−0）→ `217459f`（t9 S4 结构判据门，`src/sniff.js` +34/−18）→ `bad086a`（t10 S5 单正则交替，`src/docx.js` +32/−16）→ `f54d7a6`（产物 index.html **112,194 B / SHA `234605758623B1F30B1E2250D64CCC5B9B96FF79AC25E77C09170DA9AE8348C8`**）。
  **官方两相（captain 升权实跑，Windows / Node 24.18.1 + 系统 Edge 回退）**：**先红** = `git checkout 6a891a2 -- src/` + 重建（产物 111,449 B = 收口前实现）→ 组 S 过滤跑 = **26 tests / 21 pass / fail 5**（红点 = S4-5、S5-4、S5-5 + S4/S5 两个组壳；守护 S4-3/S4-4/S4-6/S4-7/S5-2 全绿），exit 1；**后绿** = 实现态重建 → **179 tests / pass 179 / fail 0（46.0s）**，exit 0；CI 等价复核：重建后 `git diff --exit-code index.html` = **0**。断言文件 blob 全程 `1e024aa3…`（t8 冻结值）。
  **独立验收（t11 / qa-dev，PASS）**：修复态与收口前**双产物 pin**（`.tmp/qa-t11/` + `QA_INDEX_OVERRIDE` 回放，同 ROOT 保证 vendor/langs 一致）→ 换数据（自造 16,384 B 截断 UTF-8 / 88,192 B 真 GBK / 7,006 B 单字节损坏 ASCII / 自写 store-only zip 的混排·单引号·配对属性 docx）**12/12 绿**；**负对照五处变红**（S4-5 / S5-4 / S5-5 / 单引号属性 / off-then-pair）、守护全绿 → 断言确在守护；`pwa-audit` 自跑 **48/0**。
  **交叉审查**：t12（审 S4，qa-dev）**pass** —— 14 例对抗构造与**独立重写的 A′ 参考实现 14/14 逐例一致**，C11（12,004 B 合法 UTF-8 中文 + 2 坏字节）与 C14（GBK + 2×0xFF）给出判别性证据，性能 ≤4 遍线性；t13（审 S5，reviewer）**pass** —— 59 例纯函数对抗台 58/59 + 真产物页内 19/19，快路径 identity（5 MB 2.3 ms），每 convert 恰好 1 unzip + 1 zip（无新增解包/重打包）。
  **未修 finding（全 low，登记为已知边界，留后续加固批）**：① ~~C4/C10/C13 —— nonAscii 基数小时门可通过、小文件被 gb18030 改写（**t9 前后行为一致，非本批引入**；收紧时须不破坏 C1/C2/C8 判别）~~ ✅ **已闭环（2026-09-15 收尾批：阈值 2/10 → 3/4；组 S S4-8..S4-14；先红 `33ed402` → 后绿 `14d8544`）**——且**实施值与决议6 的候选⑤（`fffd≥5`）不同**：候选⑤ 经 17 例实测会打破 F6 短 GBK，故取 floor=3（见 §7 2026-09-15 条）；② T13-L1 注释/CDATA 内未闭合 `<w:dstrike>` 与后续真实配对元素跨边界配对（**新旧输出逐字节相同 = 自 S5 既有**）；③ T13-L2 dstrike 非法嵌套内层漏改；④ T13-L3 畸形输入下配对分支 O(n²)（2k 未闭合 73 ms）。
  **流程发现**：① 成员会话被挂死子进程吊住时 `interrupt_agent` 无效（两次受理均不生效），须定位并终止该子进程（按启动时间/CPU=0/线程数识别，**不可凭 CPU 判 DSH 本体**）；② 并发取证须 **pin revision**（captain 两相 `git checkout -- src/` 会短暂改写共享工作树，曾致审查方测到旧行为）；③ 审查方与实现方同一人 = 自审冲突，须改派（本批 core-dev 接管 t10 后即拒绝自审 t13，处置正确）。

- **2026-09-11 规范符合性 S4+S5 批（契约组 S 续号 S4-1..S4-4 / S5-1..S5-3 先红；AgentTeams `doc2md-s4s5` core-dev 断言定稿）**：来源 = 规范符合性清单 **S4**（编码探测窗口：`decodeText` 只采样前 4096 B →「头部纯 ASCII + 正文 GBK」的长文件整篇误判）+ **S5**（OOXML `w:dstrike`：上游 mammoth 只读 `w:strike` → 双删除线静默丢语义）。拍板（用户 2026-09-11）：S4 = **口径 A 全篇判定**（UTF-8 fatal 快检 + 全篇 U+FFFD 计数；「≥2 个 U+FFFD 才考虑回退」阈值与「谁更少」比较不变，F 组 F1–F7 语义不动）；S5 = docx 预处理把自闭合 `w:dstrike`（无 `w:val` 或非 false/0/off）归一为 `w:strike`，`w:val=false/0/off` 原样保留，原始字节不含 `w:dstrike` 时零额外解包/改写。基线 HEAD `f387e2f`（工作树干净）。
  **断言定稿（本提交）**：`tests/contract_v1.test.mjs` 组 S 续号 S4-1..S4-4（S4-1 纯函数 / S4-2 convert 全链路窗口用例；S4-3 合法 UTF-8 保真 / S4-4 零额外成本守护）+ S5-1..S5-3（归一 / 负对照 / 混合）；S2 组范围说明同步更新（S5 不再是「未断言」）。**先红提交 hash 由 captain 集成批次回填**（本记录与断言同提交，无法自引）。
  **先红证据（如实登记；本会话为受约束沙箱，跑不了真 `npm test`）**：① `npm test`（= `node --test`）→ **1 test / 0 pass / 1 fail**，失败原因 `spawn EPERM`（沙箱禁子进程；本会话审批被策略禁用，无法升权）——**非断言级证据**；② `npm run test:direct`（= `node tests/contract_v1.test.mjs`，同进程）→ **79 tests / 39 pass / 40 fail**：全部浏览器组（含新增 S4/S5 两组）以「无可用浏览器：… spawn EPERM」基建红——**非断言级证据**；③ **断言级先红改走会话浏览器取证**（Chrome 隔离窗口加载本地静态服务的当前产物 `index.html`，跑与断言**同输入/同判定表达式**的 8 条）：S4-1 ❌（6 个 U+FFFD、尾部 `AAAAA���Ĳ���`、含「中文测试」判定 false）、S4-2 ❌（同 S4-1）、S4-3 ✅（11728/11728 字符逐字符相等）、S4-4 ✅（decodeCalls=`["utf-8","utf-8"]`，无 gb18030）、S5 正对照 ✅（`w:strike` → `~~strike~~` + 普通段 plain）、S5-1 ❌（`dstrike` + `plain`，双删除线静默丢语义）、S5-2 ✅（`nostrike-false/zero/off` 保留、无 `~~`）、S5-3 ❌（`~~single~~` + 裸 `double` + `plain`）。
  **产物级两相（captain 升权实跑，2026-09-11；Windows / Node 24.18.1 + 系统 Edge 回退）**：**先红** = `git checkout a53eaba -- src/`（实现前 src）+ `npm run build` → 产物 index.html **110,021 B / SHA `302AA424A34F641E1E74C646FB0C4B488BEA91C3C217FF3FFD95182573B50B4B`**（与 S3 批产物逐字节一致 → 构建确定性成立）→ `npm test` = **174 tests / 168 pass / 6 fail**（红点 = S4-1、S4-2、S5-1、S5-3 + S4/S5 两个组壳；守护断言 S4-3/S4-4/S5-2 按设计保持绿），exit 1；**后绿** = 实现态（`38e623f` S4 + `162bcc1`/`29f02b5` S5）重建 → 产物 **111,449 B / SHA `A0D40639D00255B57510E46F5A5AEBFEAC78C67321649E093297D37BEDB28977`**（提交 `885b548`）→ `npm test` = **174/174 pass / 0 fail（46.6s）**，exit 0；CI 等价复核：重建后 `git diff --exit-code index.html` = **0**（逐字节稳定）。断言文件 blob 全程 `56ea4596ec398e4017614b543b161a2797b0a6ca` 未变。
  **流程记录（本批新发现，详见 `docs/DEV-NOTES.md`）**：成员会话（委派子代理）**一切派生被拒**（`node --test` / esbuild / Playwright 全 `spawn EPERM`）且**审批弹窗被禁用**（升权自动拒 = 终局）→ **官方 `npm test` 与产物构建只能由 captain 会话（升权可用）执行**；本批因此采用「两相 = 用 `git checkout <提交> -- src/` 切 src 状态后各自重建产物再跑官方套件」的确定性方法，产物 hash 与计数一一对应。
- **2026-09-10 规范符合性 S3 批（契约组 S 增 S3-1..S3-5 先红后绿；captain 单会话自干，用户「跑 S3」+ 两条拍板）**：来源 = 规范符合性清单 **S3**（表格列位置错位，静默缺陷 ×2）。拍板（用户 2026-09-10 当场定案）：XLSX **一律按 `r` 列号归位**（乱序也放对列）；HTML `colspan` = **内容放首列 + 其余补空**。基线 HEAD `5a055da`。契约先红 `3c78ba2`（S3-1 XLSX 稀疏 / S3-2 XLSX 乱序 / S3-3 colspan / S3-4 colspan 表头 + 告警 / S3-5 colspan 巨值封顶；XLSX 用例页内 fflate 现造最小包，不入库样例）→ 实现 `5dd4478`（`src/xlsx.js`：`parseCellAttrs`/`parseCellAt` 增 `r`、`rowToTexts` 按列号放置、新增 `colIndexOfRef`/`refLetterValue`）+ `b9002da`（`src/html2md.js`：`spanOf` + `rowCells` 补空列、`MAX_COLSPAN = 100`）→ 产物 `a58b067`（index.html **110,021 B** / SHA `302AA424A34F641E1E74C646FB0C4B488BEA91C3C217FF3FFD95182573B50B4B`）。**实测（本会话实跑；Windows / Node 24.18.1 + 系统 Edge 回退）**：**先红** = 165 tests / **159 pass / 6 fail**（S3-1 `\| A2 \| C2 \|  \|`、S3-2 `\| C2 \| A2 \|  \|`、S3-3 `\| wide \| c \|  \|`、S3-4 `\| H \| c \|  \|`、S3-5 实际 1 列 vs 期望 100）；**后绿** = **165/165 pass / 0 fail（38.1s）**（组 S S3 **5/5** + S2 5/5 + 既有 155 断言零回归）；`eslint "src/**/*.js"` **0w/0e**；`node tools/metrics.mjs` 文件 16 / 函数 323 / 超限 **0** / exit 0。**顺带修掉假绿（`c28fa5c`）**：`tools/metrics.mjs` 在 jscpd `spawnSync` 失败时会读 `.tmp/` 里的**上一次旧报告** → 沙箱内重复率长期显示 4%（**真值：`d36fede` 基线 8.86% / 当前 9.37%**，实测复现见下）；现改为「运行前删旧报告 + 仅 jscpd 成功（无 error 且 status=0）才读，否则标 N/A」。**待拍板（超范围，未做）**：重复率是否设 CI 硬门禁（真值超 5% 阈值；来源主要是 `tests/` 各组的浏览器样板重复 + `tests/gen-samples.mjs`）；CSS `line-through`（S2 残余）；S5 `w:dstrike`；S4 编码探测窗口；S1 补断言锁死。
  **重复率取证（本会话实测）**：把 `tests/contract_v1.test.mjs` 换成 `d36fede` 版后跑同一 jscpd 参数 → **604 重复行 / 6821 行 = 8.86%（38 clones）**；当前树 → **646 / 7027 = 9.19~9.37%（40 clones）**——即 S2+S3 两组测试新增只贡献 **+0.3~0.5 个点**，而 `AGENTS.md` 记的「重复率 4%」是 metrics 读旧报告的假值。
- **2026-09-10 规范符合性 S2 批（契约组 S 先红后绿；captain 单会话自干，用户「跑 S2」）**：来源 = 规范符合性清单 `docs/spec-conformance-tests.md` 首轮 **S2**（HTML 删除线语义丢失，静默缺陷）。基线 HEAD `d36fede`。契约先红 `435af14`（组 S：S2-1..S2-4 html2md 快照 + S2-5 DOCX 端到端）→ 实现 `1a6c581`（`src/html2md.js` `FRAG_TAGS` 增 `S`/`DEL`/`STRIKE` → `strikeFrag`）→ 产物 `2b2a0eb`（index.html **109,076 B** / SHA `5CC3755E9B611039DA53782532320BBAC7D8A22DC9BE7A8044E162F3039B1C82`）。**实测（本会话实跑；Windows / Node 24.18.1 + 系统 Edge 回退）**：**先红** = **6 tests / 0 pass / 6 fail**（如 S2-1 实际 `'a struck b'` vs 期望 `'a ~~struck~~ b'`）；**后绿** = **159/159 pass / 0 fail（36.2s）**（组 S 6/6 + 既有 153 断言零回归）；`eslint "src/**/*.js"` **0w/0e**；`node tools/metrics.mjs` 超限 **0** / 重复率 4%（**该 4% 为假绿——见上条 S3 批**）/ exit 0。**范围外（登记待拍板）**：CSS `line-through` 是否支持（约 +5 行）；**S5** = OOXML `w:dstrike` 上游库不读（源码实证 `element.first("w:strike")`，不产出 `<s>`）→ 可 docx 预处理归一（约 3 行）或登记已知限制；S3（XLSX 稀疏列 / HTML `colspan`）、S4（4096 字节编码探测窗口）、S1 补断言锁死仍未做。
- **2026-09-10 公开仓库合规清扫（用户拍板；口径变更）**：① **`real-cid-paper.pdf`（第三方期刊论文）移出公开仓库** → 本地 `.私档/`；测试解析顺序 `tests/data/` → `.私档/`，皆无则 **B5/C2 整组 skip + 提示**（CI/干净检出即此情形，不再是红）；字节锁由 manifest 改为**测试内常量**（511,508 B / SHA `703636DD…`）；`tests/data/manifest.json` 重生成后不再登记该样例。② `docs/图片导出方案-调研-20260907.md`（含第三方逐字引用）移入 `.私档/`，CONTRACT 两处引用改为「本地私有调研文档」。③ 新增 `docs/spec-conformance-tests.md`（规范符合性机制，S1-S4），公开侧零第三方编号/链接。④ 未推历史已改写（8 个提交 → 3 个干净提交），含第三方文本的中间版本从未推送。
- **2026-09-10 减脂批（AgentTeams `doc2md-slim`；22 提交 / 19 个函数出 OVER 清单）**：目标 metrics 超限 23 → ≤15，**实达 0**。纪律：每函数一提交（每提交只动 1 个文件）、等价性台先行（快照 blob 经 `git hash-object` 校验 = 基线 blob）、**`git log b9a8388..HEAD -- tests/` 为空**（断言/样例零改动）。**等价性**：实现方 5 台 + qa-dev 独立台（逐提交 2912 点 / Node 1291 / 真实 Chromium 338）全 **0 差异**（含负对照可检出）。**权威跑（用户终端执行）**：`npm run build` → index.html **108,849 B / SHA `C955D7E67249AB28CFD64B1D7F48EF8A308CE2C111D08C2F60A3940D963CCB8E`**（提交 `1a14b08`，产物已核验含 `FRAG_TAGS`/`pushMarkerLine`/`OMML_HANDLERS`/`findEocd` 等新结构）→ `npm test` **153/153 pass / 0 fail（33.7s）** + `pwa-audit` **48/48** + `verify:ocr` **93% PASS**；`node tools/metrics.mjs` 超限 **0** / 重复率 4% / exit 0；`eslint "src/**/*.js"` **0 error / 0 warning**（批前 26w）。**待拍板**：专项减脂批的「单次 ≤50 行」按函数体量放宽（6 处超，见 DEV-NOTES）；metrics 接 CI 硬门禁（现可设「超限 = 0」）；`AGENTS.md` 基线数字修正（原写 lint 37w / metrics 26，实测 src 0w / metrics 0）。

- **2026-09-09 真实样例批（契约组 R：OCR 中文空格合并；captain 单会话自干，用户「按建议走」）**：来源 = 用户实际转换 3 份真实 PDF（其中 2 份为 PPT 导出的**图片型 PDF、文字层为空**，独立工具实测提取 0 行）→ 全走 OCR，CJK 前置空格率 **72–82%**。契约先红 `1701efd`（组 R：R1 纯函数用例表 12 例 / R2 源码级接入）→ 实现 `68ef2a6`（新增 `src/cjk.js` + `pdf.js` OCR 路径接入 + `__doc2md.collapseCjkSpaces` 挂钩）→ 产物 `1abbe18`（index.html **104,793 B** / SHA `9E859C46FD8D284E1EECBADF8524F3B68E22FD337E34BEA82B5FA8EE59CF5907`）。**实测（本会话实跑）**：先红 = 153 tests / **150 pass / 3 fail**（R1 `collapseCjkSpaces 未挂载`、R2 `index.html 不含 collapseCjkSpaces`）；后绿 = **153/153 pass / 0 fail（39.8s）**；pwa 48/48；`eslint src/**` 26w/0e（零新增）。**真实样例指标（本地核验；样例含个人信息，不入库）**：OCR 页空格率 **72–82% → 1.4–4.9%**；文字层页 **0–1.5% 前后不变**（证「只动 OCR」）。**踩坑**：标点字符类里 `[` `]` 未转义 → 字符类提前闭合、合并静默失效（只剩「数字+空格+CJK」生效）——已转义并写入代码注释。
- **2026-09-09 第七轮审查批（契约组 G6 先红后绿；captain 单会话自干，用户拍板「只做低风险 2.2+2.4」）**：基线 HEAD `f5aed38`（v0.1.2）。契约先红 `5b9bb72`（组 G6 + 新样例 `sample-rels-dotdot.xlsx` 1,922 B / SHA `478AD123…`）→ 实现 `b95a4ce`（`src/xlsx.js` `xlsxWorkbookMap` 归一化 `./`、`../` 段）+ `8633ffb`（`src/html2md.js` BR 死字段清理，行为不变）→ 产物 `fa65152`（index.html **104,092 B** / SHA `0347560E79131AB7FEED10C0A840036483CA9D3EF9B0F5ACFACC7A0CCEC91437`）。**实测（本会话实跑；Windows / Node 24.18.1 + 系统 Edge 回退）**：**先红** = `npm test` 150 tests / **147 pass / 3 fail**（G6-1 失败文案 `转换失败：文件已损坏或不是有效的 Excel 文档（zip/解析失败）`、G6-2 `backend=null`——**库回退路径同样读不了 `../` 形态，故为「用户可见失败」而非报告所称降级**）；**后绿** = `npm test` **150/150 pass / 0 fail（39.3s）**（G6-0..G6-3 全绿 + 既有 145 断言零回归）；`lint` 31w/0e、`metrics` 超限 23（均零新增）；`gen:samples` 既有 23 样例字节零漂移。**范围外（登记第八轮候选）**：§2.1 PDF 多栏切分、§2.3 formatCode 引号剥离、§2.7/§2.8（不做）；§2.5/§2.6 已留档（README 已知限制）。

- **2026-09-08 主开发线 §8.1 批（契约组 Q 先红后绿 + §3 文档漂移；captain 单会话自干，用户拍板 T-7）**：基线 HEAD `da755f9`。契约先红 `7534990`（组 Q：Q1 预览截断 1MB / Q2 导出仍完整 / Q3 上限默认 20MB / Q4 超限自动切 zip）→ 实现 `70fb56a`（ui.js 单遍替换 + 20MB 上限自动切 zip；app.js 暴露 `embedMaxBytes`）+ `24e22bd`（预览 1MB 截断 + 固定提示行）→ 产物 `6a15492`（index.html **104,064 B** / SHA `BB8BA7AD726CE40AD31E2D74E9591DE6FEDE377279F026E242FC251A509C0C56`）。**实测（本会话实跑；Windows / Node 24.18.1 + 系统 Edge 回退）**：`npm test` = **145/145 pass / 0 fail（41.2s）**——Q1-Q4 全绿 + 既有 **140 断言零回归**；`pwa-audit` **48/48**；`lint` **31w/0e**（基线 31，零新增）；`metrics` 超限 **23**（持平）/ 重复率 4%。**红绿**：Q1-Q4 = 🔴 先红 → 🟢 后绿（同会话闭环）。**范围外（仍开放）**：第六轮 §2.2 real-cid-paper 再分发、§2.3 sheet XML 护栏、§2.6 CJK 代理对、§2.7 `<rPh>` 注音、§2.9 metrics 未接 CI、PDF 图纸页保图（见交接文档 backlog）。
- **2026-09-08 第六轮审查 P1 批独立验收 t16（qa-dev；修验分离——只验收不修改，产品/断言/样例零改动）**：基线 HEAD `d19d565` = t13 契约（56328df：D 快照 d1-5/d1-6/d2-7/d2-8/d2-9 + G5 日期 + 样例 sample-numfmt-date.xlsx）+ t14 实现（8a4722e：html2md joinFrags 原文空白为准/liToLines 块边界/PRE 围栏保护）+ t15 实现（d19d565：xlsx 日期格式化——styles.xml cellXfs numFmt 表 + 序列号→YYYY-MM-DD（1900 系统）+ t=d 截断）；**index.html 产物同步未就绪**（最后产物提交 = `14cfe7f`（t12 时点，98,490 B / SHA `63F4BB51…`）——t14/t15 特征 grep 零命中（excelSerialToDate/parseStylesDateFormats/numFmtId/isoDateOnly 均无）= 同步未发生，见发现①）。**结论：通过（无阻塞发现）**——①t13 断言全绿（src 级：D 组 **15/15** 快照（含新 5 例）、G5-1/G5-2）；②零回归（D 既有 10 例、G3/G/G2/L4/L6/G4、I、J/L1/L2a/L3、O、P1/P2、F7、k1/k3 全绿）；③真实文档复验（构造 OOXML docx 多段列表项（mammoth 实测输出分隔列表项——见发现③）、真实样式 xlsx=构造+real-date+real-schema）；④边界（styles.xml 缺失→数值原样不静默错位、损坏→库回退友好错误零裸异常；日期序列号边界 0/60/-1/45292.75 全口径正确）；⑤重构核验（lint 31w/0e——基线 32 → **31 零新增（-1）**；metrics 超限 **23**——23 → 持平（parseStylesDateFormats 新超限与 joinFrags 消失对冲——单项详见发现④））；⑥产物级=待构建同步（pwa 48/48；静态 B/H 同语义复刻 **52/52**（B1 现 22 项含 sample-numfmt-date.xlsx））。**5 个登记项（1 流程待闭环 + 2 信息 + 1 口径 + 1 环境），均只报告未修改**。
  **实测**（宿主浏览器（chrome 会话）+ 临时 ESM 直载页（仓库根 h.html——验收后已删）直载 src/；产品级 = 真实 index.html（`14cfe7f`））：
  - ✅ **①D 组 15/15**（htmlToMarkdown 逐字符快照——含）：d1-1 `Hello **world**.` / d1-2 `这是**重点**内容。` / d1-3 `The *quick* brown fox \`jumps\`.` / d1-4 `第**一**章 概述` / **d1-5 `foobarbaz`**（foo\<span\>bar\</span\>baz——原文无空格不强插——t14 joinFrags 原文空白为准生效）/ **d1-6 `IPv6地址`**（IP\<sub\>v6\</sub\>地址）/ d2-1 嵌套 ol（逐行）/ d2-2 / d2-3 表格（`| **重点** A B | C |`）/ d2-4 多段引用 / d2-5 锚包图片 / d2-6 标题 br / **d2-7 `- para one\n\n  para two`**（li 内两 p——块级 flush + 段间空行 + 续行缩进=marker 宽 2）/ **d2-8 `- d1\n\n  d2`**（div 同理）/ **d2-9 围栏内 `line1\n\n\n\nline2` 保留 3 空行**（\`\`\` 外观不变——t14 PRE 保护生效）；原有空白用例（d1-1/2/3/4）零回归。
  - ✅ **①G5-1**（src）：sample-numfmt-date.xlsx → 表格含 `2023-07-16`（45123）+ `2024-01-01`（45292.75 截断到天——t15 序列号转换生效）；backend=xlsx-self；**G5-2**：real-date → 含 `2021-06-10` 且 **无 T00:47:45.700Z**（t=d 截断生效）。
  - ✅ **②零回归（src 级全路径）**：G3（First→BBB/Second→AAA）、G（5 分区/truncated/「另有 1 个 sheet」）、L4（1001 行/truncated/「每 sheet 保留前 1000 行」/无「另有 0 个」）、L6 三令牌、G4-1（损坏 xlsx → 友好文案零裸异常）、I 组（refs 序/assets=2/data:image=0）、J（$x^2$）、L1（$^{n}$ n=1）、L2a（$(\frac{a}{b})$）、L3（$a$$b$）、O（另存为+docx）、P1（pdfjs/无 OCR warning/符号保留）、P2（U+E050×8+「保留原文本层」）、F7（无 mojibake）、**k1 嵌套表格**（`| 外A内1内2 | 外B |` 2 数据体行保留——liToLines 改动未波及）、**k3 动态围栏**（内容含 \`\`\` → 围栏 4 反引号 `[4,3,4]`——PRE 保护未破坏动态围栏）。
  - ✅ **③真实文档复验**：**构造 OOXML docx（多段列表项：numbering.xml bullet + 连续 2 个 numPr 段 + tail 段）**——mammoth 转换成功（无 error），输出 = `- para one\n- para two\n\ntail`（**mammoth 将同 numId 连续段渲染为分隔列表项**——「li 内多段」形态由 D2-7/D2-8 于 html2md 层锁定（HTML/嵌入 HTML 源场景）；真实 Word「一项多段」（缩进续行/自制段落）形态未在该构造中触发——见发现③）；**真实样式 xlsx**：构造 numFmt=14 样式表 + real-date（ISO t=d）+ **real-schema（t15 行为变更：36530 → `2000-01-05`（Date of Birth 列日期化——该列带日期样式，转换正确；B3 只锁结构无冲突，契约安全；原「序列号原样」登记为旧行为））**。
  - ✅ **④边界（构造 xlsx ×3 + 序列号边界 ×4）**：**无 styles.xml** → 数值原样（0/60/-1/45292.75 全部原文——无样式信息时不做日期猜测，非静默错位）+ backend=xlsx-self；**损坏 styles.xml**（'<styleSheet><broken'）→ 库回退 → 友好错误「文件已损坏或不是有效的 Excel 文档（zip/解析失败）…」零裸异常；**序列号边界**：0 → `1899-12-30`（基准日）、60 → `1900-03-01`（虚构 1900-02-29 顺延为真实日历——t15 注释口径「序列 60 顺延 1900-03-01」；Excel 界面显示 1900-02-29 为虚构值——口径差异登记见发现⑤）、-1 → `1899-12-29`（负值原样回退）、45292.75 → `2024-01-01`（截断）——全边界无异常无越界。
  - ✅ **⑤重构核验**：`node node_modules/eslint/bin/eslint.js src tools` = **31 warning / 0 error**（t12 基线 32 → **31：零新增（-1）**——joinFrags 简化后警告消失；单项 fragFor cyc 21→25 / liToLines cyc 13→23（复杂度上升，被总量下降抵消——如实登记）；AGENTS 37 → -6）；`node tools/metrics.mjs` = **超限 23**（t12 23 → 持平——新超限 parseStylesDateFormats (cyc19/cog20) 与 joinFrags 超限消失互抵；AGENTS 26 → -3）；t14（html2md +76/-30）/t15（xlsx +94-7）为单主题批（≤50 行/功能拆分的童子军式改动——配额合规，陈述：t15 为 94 行新增但按功能拆分，其中重构部分与新功能各单提交语义）。
  - 🟡 **[登记·流程] ①产物同步未就绪**：index.html（14cfe7f）无 t14/t15 特征（grep `excelSerialToDate|parseStylesDateFormats|numFmtId|isoDateOnly` 零命中）——D5 快照/G5 产品级红 = 预期；**captain 协调用户终端 build 后补验闭环**（同 t5→t6 模式：预期一条构建提交 + 本记录补一行）。
  - 🟡 **[登记·信息] ②沙箱环境**：本会话仍无法运行 node --test / test:direct（t3/t6 先例，未升权）——以 src 直载 + 逐条复现 + 静态复刻（52/52）替代；用户机闭环后回填。
  - 🟡 **[登记·信息] ③真实「一项多段」形态待验**：构造 docx（连续 numPr 同 numId）经 mammoth 输出为**分隔列表项**——Word 原生「一项多段」的 OOXML 形态（缩进续行/P 嵌套）未在本次构造中触发；若用户真实文档存在该形态，请提供样例（当前 D2-7/D2-8 已锁 html2md 层行为；docx 层以用户文档说明+复验闭环）。
  - 🟡 **[登记·信息] ④单项复杂度上升**：fragFor（21→25）/liToLines（13→23 cyc、cog 23→52）上升，joinFrags 超限消除——总量 32→31（lint）/23→23（metrics）持平或下降；「减脂」指标按总量口径达成，单项回升登记（后续批次可作 refactor 候选）。
  - 🟡 **[登记·口径] ⑤序列号 60 → 1900-03-01**：t15 对 Excel 序列 60（虚构 1900-02-29）输出真实日历 1900-03-01（注释已声明「顺延」）——与 Excel 界面显示（1900-02-29）不同；无断言覆盖该值；口径差异登记供用户知悉（生成真实日期值，非虚构闰日）。
  - **用户机终验说明**：`npm install && node node_modules/@playwright/test/cli.js install chromium && npm test` → 现产品（未同步）预期 = D 组新 5 例（d1-5/6、d2-7/8/9）+ G5 相关红（预期）；**同步后预期全绿**（通过数 = 131 + 新增（D 5 + G5 3-4 + 其他计数）≈139-141——以用户机实测回填为准）。
- **2026-09-08 第六轮审查 P1 批契约先红 t13（qa-dev；只改 tests/指定文件）**：基线 HEAD `3f93c7d`（第五轮闭环 131/131；第六轮报告入库）。来源：`docs/doc2md-第六轮审查报告-2026-09-08.md` §1.2/§1.3/§1.4/§2.3（用户 2026-09-08 拍板 P1 四项本批做；§1.1 合规已由 captain 处理）。**样例 ×1（gen-samples 确定性生成 + manifest 字节锁，重跑既有 23 样例 SHA 零漂移 = 幂等）**：`sample-numfmt-date.xlsx`（2,260 B / SHA `05565B56DB7DDED7…`——styles.xml cellXfs numFmtId=14 + 序列号 45123/45292.75）。**断言新增/登记**：D1 组 d1-5（`foo<span>bar</span>baz` → `foobarbaz`）/d1-6（`IP<sub>v6</sub>地址` → `IPv6地址`）——§1.2 拉丁强插空格（d1-1/d1-2/d1-3 既有快照已锁「原空白照旧」三例，零重复——四用例「同时快照」= 既有三例 + 新两例互不回归）；D2 组 d2-7（ul/li 多 `<p>` → `- para one\n\n  para two`）/d2-8（多 `<div>` 同理）——§1.3；d2-9（PRE 内保留 3 空行）——§1.4；G5 ×3（G5-0 字节锁 / G5-1 numFmt=14 → `2023-07-16`+`2024-01-01` / G5-2 t="d" ISO → 含 `2021-06-10` 且不得带时间）——§2.3。**实测（宿主浏览器真实页面；沙箱 Playwright spawn EPERM 按 §5 基建红登记制）**：d1-5（`foo bar baz`）/d1-6（`IP v6地址`）= 🔴 红；d2-7（`- para one para two`）/d2-8（`- d1 d2`）= 🔴 红；d2-9（围栏内 3 空行被压 1）= 🔴 红；G5-1（`45123`/`45292.75` 原样、warnings=[]）/G5-2（`2021-06-10T00:47:45.700Z` 带时间）= 🔴 红；G5-0 = 🟢。**口径备注**：45292.75 的日期 = **2024-01-01**（任务书估值「2023-12-02」经 1899-12-30 + 序列号精确计算更正——Excel 序列号 45292 = 2024-01-01，.75 = 18:00）。**转绿条件**：实现侧按报告修复方向（joinFrags 以原文空白为准 / liToLines 块级 flush 按 CommonMark 续行 / 围栏内换行不归一化 / styles.xml numFmt 日期解析或回退 + t="d" 截到天）后逐条自动转绿。用户机终验：`npm install && node node_modules/@playwright/test/cli.js install chromium && npm test` → 当前预期 d1-5/d1-6/d2-7/d2-8/d2-9/G5-1/G5-2 真跑红、其余绿。不做：src 修复（实现侧批次——本批禁改 src/）。
- **2026-09-08 第五轮审查 B+C 批独立验收 t12（qa-dev；修验分离——只验收不修改，产品/断言/样例零改动）**：基线 HEAD `14cfe7f` = t11 实现（b91a6f8）+ **两个用户机驱动补丁** d5cc799（t8 补遗 Cs：PDF_GARBAGE_RE 表驱动 [\p{Cs}/\p{Co}/\p{Cc}/\uFFFD] + `/\p{Assigned}/u` 兜底——q('\uD800')=0.0；关闭 t9 终点「Cs 低登记」）+ c3a8a10（G4-1 修复：readSheetSafely——库回退路径 readXlsx 异常转友好错误；用户机 129/131 暴露）+ **A+B+C 批产物补同步 commit 14cfe7f**（index.html +10/-6，含两修复）。**结论：通过（无阻塞发现）**——①t10 断言全绿（F7/G4-1/G4-2/O3/H10/H11/H12 ——G4-1 **src+产品级双绿**：用户机红已由 c3a8a10 关闭）；②零回归（F1-F6/G/G2/L6/O/H/D/I/J/PDF 族——P1/P2/C2 全绿）；③部署白名单实证（七件套磁盘齐/tests·docs 不在部署集）；④合规（licenses.md cmaps 条目 ↔ vendor/cmaps/LICENSE 实物一致 + 168 bcmap）；⑤重构（lint 32w/0e —— t9 35 → **32 零新增（-3）**；metrics 超限 **23** —— t9 25 → -2；t8/t11「15→13/13→10」为子集口径登记）；⑥产物级（14cfe7f：readSheetSafely/PDF_GARBAGE_RE/Assigned 兜底/xlsxWorkbookMap/xlsx-self 全命中——两修复均在产物；P1/P2(file:// 真场景)/C2/F7/G4-1/G4-2/O3 产品级全绿；pwa 48/48；静态 B/H 复刻 51/51）。**5 个登记项（3 低/信息 + 2 工具），均只报告未修改**。
  **实测**（宿主浏览器（chrome 会话）+ 临时 ESM 直载页（仓库根 h.html——验收后已删）；产品级 = 真实 index.html（`14cfe7f`）与 file:// 真实页面（P2））：
  - ✅ **F7**（src+产品）：sample-truncated.txt → 含「你好世界，这是一个测试文档」+ 无「浣犲ソ」（尾部单 U+FFFD=截断 1 字符语义，非整篇 mojibake——t11 ≥2 FFFD 阈值生效）。
  - ✅ **G4-1**（src+产品）：sample-corrupt-xlsx.xlsx → error='转换失败：文件已损坏或不是有效的 Excel 文档（zip/解析失败），请用 Excel/WPS 另存后重试'——**零裸异常**（无 DataView/Invalid typed array length/RangeError；用户机 129/131 暴露的裸异常已关闭——c3a8a10 readSheetSafely 生效）。
  - ✅ **G4-2**（src+产品）：sample.xlsx → **backend='xlsx-self'**（§1.7 枚举扩展落地；real-big 亦 'xlsx-self'）。
  - ✅ **O3/O2**（src+产品）：OLE2 通用文案「老版 Office 二进制格式（.doc/.xls/.ppt）或加密文档暂不支持，请用 Word/Excel/WPS 打开后另存为新格式（.docx/.xlsx）再转换」——book.xls 命名含「另存为」+「.xls」✓（O3）；sample-legacy-doc.doc 命名含「另存为」+「docx」✓（O2——通用口径未回退 .doc 场景）。
  - ✅ **H10/H11/H12**（静态同语义复刻）：sw.js 导航块 res.ok@258 < c.put@416（非 2xx 不缓存）；licenses.md 含 cmaps+Adobe；deploy-pages.yml 无 `path: .`（`_site` 白名单：cp index.html manifest.json sw.js .nojekyll + cp -r vendor langs icons——tests/ docs/ 不在部署集，论文/大样例不再公开）。
  - ✅ **判类全组**（src；关键点=②）：`textQualityRatio` 单元 = Cs(U+D800)=0.0（**d5cc799 生效**——t9「低·新」登记关闭）、Cn(U+0378)=0.0、PUA(U+E050)=0.0、FFFD=0.0、C0=0.0；西里尔/希腊/全角/emoji/纯符号/CJK=1.0；混合(A+U+E050)=0.5——表驱动重构后 12 例口径不变。
  - ✅ **P1/P2/C2**（src+产品）：P1 纯符号 backend=pdfjs/无 OCR warning/符号保留；P2 兜底（src 模拟 + **产品级 file:// 真场景**：转换成功/U+E050×8/警告「第 1 页 OCR 不可用，已保留原文本层（结果可能不可读）」）；C2 real-cid-paper backend=pdfjs/CJK=4109/「世界标准化」等三子串命中/无 OCR warning——**质量门两轮调整（Cn+Cs）零误伤零回退**。
  - ✅ **其余零回归**（src 级）：G 组（real-multisheet 5 分区/truncated/「另有 1 个 sheet」）、L6 三令牌、I 组（refs=[small→1,large→2]/assets=2/data:image=0）、docx GFM、J（$x^2$）、D1 快照、E5 sniff=doc——全绿。
  - ✅ **⑤重构核验**：`node node_modules/eslint/bin/eslint.js src tools` = **32 warning / 0 error**（与两补丁前同值——**零新增**；t9 基线 35 → -3；AGENTS 37 → -5）；`node tools/metrics.mjs` = **超限 23**（t9 25 → -2；AGENTS 26 → -3）；d5cc799（pdf.js 表驱动 +10/-11）/c3a8a10（xlsx.js +11/-1 readSheetSafely）均为 ≤50 行小重构（配额合规）；修复与重构同提交（两补丁各自单主题，无并发混入）。
  - ✅ **⑥产物级**：index.html `14cfe7f` greps 全命中——L977 `readSheetSafely` + L981 友好文案（\u6587\u4EF6\u5DF2\u635F\u574F…Excel）、L1398 `PDF_GARBAGE_RE = [/\p{Cs}/u, /\p{Co}/u, /\p{Cc}/u, /\uFFFD/u]` + L1401 `/\p{Assigned}/u` 兜底、L770 xlsxWorkbookMap、L975 `backend: "xlsx-self"`——**A+B+C 全量特征在产物，无残留旧分支**；pwa-audit **48/48**；静态 B/H 复刻 **51/51**（B1 21 项样例字节锁）。
  - ✅ **③部署白名单实证**：site 七件套磁盘齐（index.html/manifest.json/sw.js/.nojekyll/vendor/langs/icons 全存在——node 实测）；yml 组装清单与磁盘一致；tests/、docs/、参考/ 不在部署集。
  - ✅ **④合规核验**：licenses.md 第 18 行 cmaps 条目（来源 pdfjs-dist 官方资产/上游 Adobe 1990-2009；168 .bcmap + LICENSE；BSD-3-Clause 类；义务=保留版权声明与免责条款；可商用）与 `vendor/cmaps/LICENSE` 实物逐条一致（Copyright 1990-2009 Adobe Systems Inc. + BSD-3 四条件 + 免责）；磁盘 .bcmap = **168**。
  - 🟡 **[登记·信息] ①用户机 129/131（2 红）**：captain 转交——G4-1（裸异常→c3a8a10 已修）+ 另一红项未明说（推测 P2 file:// 或计数差异）；**重跑预期 131/131**（本验收已 src+产品全实证覆盖——用户机重跑结果由 captain 转交后回填）。
  - 🟡 **[登记·信息] ②lint/metrics 子集口径**：t8「15→13」/t11「13→10」/d5cc799「6 警告零新增」/c3a8a10「4 基线无新增」均为子集或基线口径——**全量以本验收为准（32w/0e、23 超限）**。
  - 🟡 **[登记·信息] ③K 组（k1-k5）与 M 组 UI 端到端未逐条重跑**：html2md/ui 不在 t11 及两补丁改动面；以 t9/t3 证据 + 用户机全量闭环。
  - 🟡 **[登记·工具] ④docs/CODE-METRICS.md 工作树 M**：metrics 运行重生成（确定性输出；未手改未提交——conv/验收双方皆未提交提示）。
  - 🟡 **[登记·工具] ⑤.script-archive/ 等未跟踪文件**：与本批无关；临时直载页 h.html 已删。
  - **用户机终验说明**：`npm install && node node_modules/@playwright/test/cli.js install chromium && npm test` → 预期 **131/131**（基线 112 + A 批 G3×4/P×3 + B+C 批 F-0/F7/G4×3/O3/H10-12 等——以用户机实测回填为准）；本验收全链（src 单测面 + 产品级 + 静态 + file:// P2 真场景）已覆盖断言语义，无遗留红点。
  - **t12 终验闭环（用户机实测，captain 转交 2026-09-08）**：用户终端 npm test（**含最终 build 产物**）= **131 tests / 131 pass / 0 fail（38.0s）**——G4-1（损坏 xlsx 友好错误）+ 其父组转绿，Cs/Cn 判类、A 批 G3/P1/P2、B+C 批 F7/G4-2/O2/O3/H10/H11/H12 全绿，**全量零回归**；计数 131 = 112 基线 + A 批新增 + B+C 批新增（与 t12 记录预期一致）。**验收结论最终锁定：通过（无阻塞发现）**——证据链全线闭合（src 单测面 + 产品级实测 + file:// P2 真场景 + 静态复刻 51/51 + pwa 48/48 + 部署白名单/合规实证 + 用户机 131/131）；原登记①「用户机 129/131 另一红项」以 131/131 全绿关闭（该红项经 G4-1 修复 + 最终 build 产物闭环——本验收曾于旧产品复现 G4-1 裸异常、修复后 src/产品双绿，与用户机结果一致）。
- **2026-09-08 第五轮审查 A 批独立验收 t9（qa-dev；修验分离——只验收不修改，产品/断言/样例零改动）**：基线 HEAD `946fabf`（t7 契约 e420805 + t8 实现 9148f4c（xlsxWorkbookMap 修 sheet 映射错位 / PDF 质量门改 Unicode 判类 / 单页 OCR try/catch 兜底）+ t10 契约 946fabf（B+C 批先红——不在本批责任，红 = 预期登记））；**index.html 产物同步未就绪**（最后产物提交 = `5dfbc52`（t5 时点）——t8 特征未进产物，见发现①）。**结论：通过（无阻塞发现）**——①t7 断言全绿（src 级 ESM 直载逐条：G3-0/1/2/3、P-0/P1/P2）；②零回归（src 级全路径 25+ 项 + 静态 B/H 同语义复刻 **51/51**（B1 现 21 项样例字节锁全含）+ pwa-audit 48/48）；③真实文档复验（乱序 sheet 构造样例 + real-multisheet；PDF 中文/纯符号/拉丁三型文本层）；④边界（无 rels/目标缺失/无 xl → 回退库或友好错误，零裸异常零静默错位；质量门单元 8 例 不误杀 4 类）；⑤重构核验（lint 35 warning/0 error——AGENTS 基线 37 → **35 无新增（实际 -2）**；metrics 超限 25——基线 26 → -1）；⑥产物级=待构建同步（grep index.html 无 xlsxWorkbookMap/isPdfGarbageCode 特征（仅命中旧 t27 文案）——同步未发生；pwa 48/48）。**5 个登记项（1 流程待闭环 + 1 并发 + 3 信息），均只报告未修改**。
  **实测**（宿主浏览器；src 级 = 临时 ESM 直载页（仓库根 h.html + #status/#results 挂点，t6 防再犯同款；验收后已删）直载 src/convert.js/sniff.js/html2md.js/pdf.js；产物级 = 真实 index.html（`5dfbc52`，96,940 B / SHA `0BCEC88A…`））：
  - ✅ **G3-1/2/3（src）**：sample-shuffle-sheets.xlsx → 恰 2 分区 `First`/`Second`；**First 段落含 BBB、Second 段落含 AAA**（rels r:id→Target 映射——t8 修复生效，旧「sheetN 索引」静默错位已除）；无 error。
  - ✅ **P1（src）**：sample-symbols.pdf → error 无、backend=**pdfjs**、warnings 无「OCR」、符号原文 `~^&*+={}<>|/@#$` 保留——纯符号文本层不再误杀（判类修复生效）。
  - ✅ **P2（src·OCR 不可用模拟）**：不加载 tesseract 全局（getOcrWorker 抛「tesseract.js 未加载」= file:// 语义等价场景）+ sample-lowtext.pdf → 转换成功（error 无）、**U+E050×8 全保留**、warnings 含「**保留原文本层**」——单页兜底生效（旧实现整篇失败）。
  - ✅ **零回归（src 级全路径）**：real-multisheet（truncated ✓ / 5 分区 ✓ / 「另有 1 个 sheet 未读取」✓）；sample-inlinestr L6 三令牌 ✓；real-date（2021-06-10）✓；real-schema（John Smith/36530）✓；real-big **L4a 27ms**（<3000ms ✓）/L4b（1001 行/truncated/「每 sheet 保留前 1000 行」✓）/L5（无「另有 0 个」✓）；sample-images.docx I 组（refs 序 ✓ / assets=2 ✓ / data:image=0 ✓）；sample.docx GFM ✓；sample-math `$x^2$` ✓；real-tables ✓；omml ×3（L1 `$^{n}$` n=1 ✓ / **L2a `$(\frac{a}{b})$`** ✓ / L3 `$a$$b$` ✓）；sample.pdf（pdfjs/令牌/**k7 标题 idx=2 ≤2** ✓）/sample-spacing k6 `Hello world` ✓；txt/html ✓；F1/F2（GBK `D6D0CEC4B2E2CAD4` → decodeText/convert 双命中「中文测试」✓ ——注：验收方首测用错字节（C0E4≠CEC4）得「中冷测试」，修正构造后命中，非产品问题）；O（.doc →「另存为」+「docx」✓）；D 快照 4/4 ✓；E 嗅探 5/5（e1 pdf/e2 unknown/e3 zip/e4 unknown/e5 doc）✓。
  - ✅ **C2 回归（real-cid-paper，质量门调整后关键）**：backend=**pdfjs**（cmaps 路径，未误触发 OCR）、CJK=4109 / 占比 0.619、质量链 ✓、高置信子串「世界标准化」「质量管理」「质量链管理」**全命中**、无 OCR warning——C2-1/C2-2/C2-3 与 B5 全绿（判类收紧未破坏 CID 可读性；若 cmaps 缺失的纯 PUA 符号流仍会触发 OCR——判类语义闭环）。
  - ✅ **④边界（构造 xlsx ×3，页内 fflate）**：①workbook.xml 有 sheet 定义但**无 rels** → 转换 error='转换失败："xl/_rels/workbook.xml.rels" file not found…'（库路径回退错误透出、零裸异常、零静默错位）；②rels 目标 sheet 缺失 → error='转换失败：Sheet "A" not found in the *.xlsx file…'（同类）；③无 xl/ 的普通 zip → '暂不支持普通 ZIP 文件，请解压后再转换'（护栏）；**④质量门单元（textQualityRatio）**：西里尔/prивет=1.0、希腊=1.0、全角=1.0、emoji=1.0、纯符号=1.0、CJK=1.0、PUA(U+E050)=0.0、FFFD=0.0、混合(A+U+E050)=0.5——**不误杀 4 类 + 垃圾判类正确**。
  - ✅ **⑤重构核验**：lint（`node node_modules/eslint/bin/eslint.js src tools`）= **35 warning / 0 error**（AGENTS 基线 37 → 35：**无新增（实际 -2）**）；metrics（`node tools/metrics.mjs`）= **超限 25**（基线 26 → -1）——t8 声明「lint 15→13」与全量口径（35）不同（15/13 疑为子集统计，如实登记）；t8 重构量 = src/xlsx.js `parseSheetTags`/`parseRelsMap` 小块化 + src/pdf.js `isPdfGarbageCode` 函数化（≤50 行划分合规——重构与修复同提交均在 t8 内，断言（本验收）全绿、lint 无新增。
  - 🟡 **[登记·流程] ①产物同步未就绪**：index.html（`5dfbc52`）无 t8 特征（grep `xlsxWorkbookMap`/`isPdfGarbageCode` 零命中；pdf 侧仅旧 t27 文案「第 N 页疑似无有效文本层…保留原文本层」——**旧文案含「保留原文本层」但 P2 断言在旧构建仍红**（旧实现无 try/catch → 整篇失败），同步后转绿）；**captain 协调用户终端 build 后补验闭环**（同 t5→t6 模式：预期一条构建提交 + 本记录补一行）。
  - 🟡 **[登记·并发] ②验收期间工作树出现 src/sniff.js M（+14/-4——countFffd ≥2 启发式，t11 §1.4 修订 F7 修复方向，B+C 批实现进行中）**：**非本任务改动、验收方零触碰**；本验收 src 级结果均基于当时磁盘版本（含该改动与否不影响 A 批路径——sniff 仅 F 组/F7 域）；写档期间工作树进一步出现 src/convert.js、src/xlsx.js、sw.js、docs/architecture.md、docs/licenses.md、.github/workflows/deploy-pages.yml M（B+C 批实现/文档同步并行推进——G4/H10/H11/H12 对应）——验收方零触碰；如实登记，待 conv 提交后随 B+C 批验收。
  - 🟡 **[登记·工具] ③`docs/CODE-METRICS.md` 工作树 M（会话开始前已存在——conv 未提交）**：本验收 metrics 运行重生成该文件（确定性工具输出；若 conv 曾留有不同版本会被覆盖——**验收方未手改/未提交**）；另 `AGENTS.md` 工作树 M（重构配额修订版）为并行工作，零触碰。
  - 🟡 **[登记·信息] ④本会话仍无法运行 node --test / test:direct**（沙箱——t3/t6 先例，未升权）；以「src 直载 + 逐条复现 + 静态复刻（51/51）」覆盖；用户机闭环后回填。
  - 🟡 **[登记·信息] ⑤用户机终验说明**：未同步产物下预期 = G3/P 相关红（t8 未进产物——预期）+ B+C 批先红项（F7/G4/O3/H10-12，t10 登记红——下一批）+ 其余既有断言全绿（112 基线）；**同步后** = A 批全绿（G3 4/4 + P 3/3）+ 既有 112 全绿 + B+C 批仍先红（下一批实现）；预期通过数 ≈ 118（112 + A 批新增 6 + B+C 批新增 N——**以用户机实测回填为准**）。
  - 实测核验：验收后工作树复检——src/、tests/、index.html、sw.js、样例零改动（仅上述并发 M 与既存 M/未跟踪文件；临时直载页 h.html 已删；.tmp/tools ignored）。
  - **t9 基线更新补验（01f516d · captain 口径指令——质量门黑名单补「未分配码点 Cn」）**：t8 补充提交 `01f516d`（仅 src/pdf.js +9/-7：`isPdfGarbageCode` 改收字符 + `return !/\p{Assigned}/u.test(ch)`；HEAD 后移至 t11 b91a6f8——**未触及 pdf.js**，工作树 src/pdf.js = 01f516d 版本）。**复验（src 级 ESM 直载，同 t9 主体方法）**：①**原有 8 例全保持**（cyr/greek/fullwidth/emoji/symbols/cjk=1.0；pua/fffd=0.0；mixed=0.5——Cn 补充未破坏原口径）；②**Cn 组**：U+0378（未分配）=0.0 ✓、U+FDD0（非字符）=0.0 ✓、U+FFFE（非字符）=0.0 ✓、'中\u0378文' 混合=0.667 ✓——Cn 正确入 garbage；**③P1/P2/C2 全绿不变**：symbols backend=pdfjs/无 OCR warning/符号保留；lowtext U+E050×8+「保留原文本层」；real-cid-paper backend=pdfjs/CJK=4109/三高置信子串全命中/无 OCR warning——与 conv-dev 自验 44/44 一致。**🟡 [登记·低·新] 孤立代理项（Cs）未覆盖**：`q('\uD800')=1.0`——`\p{Assigned}` 按 ECMA 语义 =「非 Cn」，而 Cs（代理区）≠ Cn → 孤立代理项仍记 good；01f516d 注释「含孤立代理项——\p{Assigned} 为否」**与实际不符**（实测相反）。影响面极低（P1/P2/C2 关键断言均不涉；pdf.js 文本层产孤立代理极罕见）；方向：若要求覆盖，黑名单补 `0xD800-0xDFFF`（或 `\p{Cs}`）。t9 主体结论「通过」维持不变（该登记不改变 A 批断言绿态——无断言覆盖孤立代理场景）。
- **2026-09-08 第五轮审查 B+C 批契约先红 t10（qa-dev；只改 tests/指定文件）**：基线 HEAD `e420805`（t7 A 批后同链）。来源：`docs/doc2md-第五轮审查报告-2026-09-08.md` §1.4/§1.5/§1.6/§1.7/§2.5/§2.1/§2.2+§2.10（用户 2026-09-08 拍板 B+C 一起做；§2.2 采「部署白名单」方案；§1.7 backend 枚举扩展已授权——同步 architecture §2 属实现侧/文档侧批次，本批只登记）。**样例 ×2（gen-samples 确定性生成 + manifest 字节锁；既有 21 样例重跑 SHA 零漂移 = 幂等）**：`sample-truncated.txt`（41 B / SHA `DBEFD79D…`——'你好世界，这是一个测试文档。' 42 B 截末字节）；`sample-corrupt-xlsx.xlsx`（113 B / SHA `54F22ECC…`——CD localOff=0x7FFFFF00 越界）。**断言新增/更新**：F-0 字节锁 + **F7**（截断 UTF-8 不整篇 mojibake：含「你好世界，这是一个测试文档」+ 无「浣犲ソ」）；**G4** ×3（G4-0 字节锁/G4-1 损坏 xlsx 不得透出裸实现异常（DataView 越界/Invalid typed array length/RangeError 类）/G4-2 backend='xlsx-self'）；**O3**（口径更新：OLE2+book.xls 命名 → 含「另存为」+「.xls」通用口径）；**H10**（sw.js 导航分支 res.ok 先于 cache.put）/H11（licenses.md 含 cmaps+Adobe）/H12（deploy-pages.yml 不得 `path: .`）；**E5 口径补充**（允许集合 + 'ole2'——机制路径不绑定）。**实测（宿主浏览器真实页面；沙箱 Playwright spawn EPERM 按 §5 基建红登记制）**：F7 = 🔴 红（实测整篇 mojibake `浣犲ソ涓栫晫锛岃繖鏄竴涓祴璇曟枃妗ｃ€`）；G4-1 = 🔴 红（实测 error='转换失败：Invalid typed array length: -2147483309'——**本环境 V8 文案与报告实录的 'Offset is outside the bounds of the DataView' 不同，同类裸异常透传**（登记：断言按类别匹配不绑定单文案））；G4-2 = 🔴 红（backend='read-excel-file'）；O3 = 🔴 红（实测 '老版 .doc…另存为 .docx'——含「另存为」无「.xls」）；H10（sw.js 导航分支无 res.ok）/H11（licenses.md 无 cmaps/Adobe）/H12（`path: .`）= 🔴 红（源码/文件静态实证）；F-0/G4-0 = 🟢。**既有断言口径更新（改断言=改口径例外=用户拍板）**：① O3 追加（O2 不改——通用文案须仍含「另存为」+「docx」）；② E5 允许集合 +'ole2'（无既有断言被改弱——E5 语义「不得判 text」不变）；③ **既有 C 组断言零改动**（无 backend 引用；仅登记 architecture.md §2 枚举行待同步）。**转绿条件**：实现侧按报告修复方向（FFFD 阈值/双解码评分；zipEntry 边界校验；OLE2 通用文案；backend 枚举；sw.js 导航 if(res.ok)；licenses.md cmaps 条目；deploy 白名单）后逐条自动转绿。用户机终验：`npm install && node node_modules/@playwright/test/cli.js install chromium && npm test` → 当前预期 F7/G4-1/G4-2/O3/H10/H11/H12 真跑红、其余绿。不做：src/sw.js/docs/.github 修复（实现侧批次——本批禁改）。
- **2026-09-08 第五轮审查 A 批契约先红 t7（qa-dev；只改 tests/指定文件）**：基线 HEAD `f6dd73d`（v0.1.2 前两项已收官，112/112 全绿——O2 已由 t5/t6 转绿）。来源：`docs/doc2md-第五轮审查报告-2026-09-08.md` §1.1/§1.2（用户 2026-09-08 拍板 A+B+C 一起做）。**样例 ×3（gen-samples 确定性生成 + manifest 字节锁；既有 18 样例重跑 SHA 零漂移 = 幂等）**：`sample-shuffle-sheets.xlsx`（2,234 B / SHA `6A8C74C3F40441A8…`——workbook 顺序≠文件顺序、rels 反指）；`sample-symbols.pdf`（613 B / SHA `3432DDE28E448999…`——纯 ASCII 符号文本层 26 字符）；`sample-lowtext.pdf`（652 B / SHA `0F714EB0813AC49B…`——Differences[/uniE050] → pdf.js 抽 U+E050×8，**宿主浏览器实证抽取成功**）。**断言新增**（契约组 G3 ×4 + 契约组 P ×3，分组放置见 §2）：G3-0 字节锁（静态）/G3-1 恰 2 分区/G3-2 **First↔BBB、Second↔AAA**/G3-3 无 error/warnings；P-0 字节锁×2/P1 **纯符号不得走 OCR**（backend=pdfjs、无 OCR warning、符号原文保留）/P2 **OCR 不可用兜底**（file:// 下成功 + 文本层原文 U+E050 保留 + warning 含「保留原文本层」）。**实测（宿主浏览器真实页面；沙箱 Playwright spawn EPERM 按 §5 基建红登记制）**：G3-2 = 🔴 红（实测 First→`| AAA |`、Second→`| BBB |`——按 sheetN 索引读的静默错位，error/warnings 均空 = 「成功但不正确」最危险形态）；G3-0/G3-1 = 🟢（分区名正确——错位只发生在内容侧）；P1 = 🔴 红（实测 backend=**tesseract**、warning「…已用 OCR 识别」、输出 OCR 乱码——纯符号文本层被误判 garbage）；P2 = 🔴 红（file:// 宿主页面实测 error='转换失败：file:// 直接打开时 OCR 不可用…'、markdown 空——ocrPageToText 未捕获 getOcrWorker throw → 整篇失败）；P-0 = 🟢。**转绿条件**：实现侧按报告修复方向——G3-2 = xlsx 读 rels r:id→Target（A1 抽映射函数，重构配额 ≤50 行另提交）；P1 = 质量判类改 Unicode 属性/私用区+替换符+控制符记 garbage；P2 = 每页 OCR try/catch 失败保留文本层 + warning——本组断言无需改动自动转绿。**重构配额约定**：实现侧 ≤50 行小重构（A1 抽 sheet 映射函数、A2 判类表驱动）与本批断言无耦合；「重构后断言全绿」的验证归实现侧提交时点。用户机终验：`npm install && node node_modules/@playwright/test/cli.js install chromium && npm test` → 当前预期 G3-2/P1/P2 真跑红、其余绿；修复转绿后 G3 4/4 + P 3/3。不做：src 修复（实现侧批次——本批禁改 src/）。
- **2026-09-08 .doc 友好提示独立验收 t6（qa-dev；修验分离——只验收不修改，产品/断言/样例零改动）**：基线 HEAD `d584ff4`（t4 契约 ad1387f + t5 src：src/sniff.js OLE2→type=doc + src/convert.js doc→「另存为 .docx」指引 + README 已知限制行）；**index.html 产物同步未就绪**（最后产物提交 = `a335204`（v0.1.2-t2），即 t3 已验证字节 EFFF0E02…——t5 特征未进产物，见发现①）。**结论：通过（无阻塞发现；O2 为源码级绿 + 产物级预期暂红，同步闭环后即转）**——①O1 绿（静态字节锁+魔数）、O2 源码级绿（ESM 直载 src/：文案命中「另存为」+「docx」、sniff→type=doc）、E5 双绿（src→doc ∈ {unknown,doc}；产物→unknown/binary ∈ 允许集，均 ≠ text——乱码成功守护）；②零回归（src 级全路径：E1-E4 5 项快照/txt/docx GFM/xlsx/pdf[pdfjs]/sample-images.docx[2 assets+2 refs+0 data:image]；产物级 txt/docx/pdf/imgDocx 抽查；静态 B/H 同语义复刻 **46/46**（B1 现 17 项含 sample-legacy-doc.doc）；pwa-audit 48/48）；③边界：非 OLE 未知二进制（MZ exe 构造）→ '无法识别的文件类型' 原语义零「另存为」泄漏（src+产物双验）；.docx/.pdf/.txt 正常路径零影响；④产物级=待构建同步（grep 当前 index.html 无 t5 特征——另存为文案/OLE2 分支均未出现=同步未发生；t5 为新增分支非替换，无「旧路径分支残留」问题）；⑤用户机终验说明见发现⑤。**5 个登记项（1 流程待闭环 + 2 环境/工具 + 2 信息），均只报告未修改**。
  **实测**（宿主浏览器；src 级 = 临时 ESM 直载页（.tmp/src-harness.html 与 /h.html——须在仓库根，见发现④；验收后已删）直载 src/convert.js+sniff.js，产物级 = 真实 index.html（96,642 B / SHA `EFFF0E02…` = HEAD a335204））：
  - ✅ **O1**：sample-legacy-doc.doc 512 B / SHA `A899FB4496AFA7230C378D5BE03CF3461990994993110FD2DAD3257111081275`（与 manifest 一致）+ 前 8 字节 `d0 cf 11 e0 a1 b1 1a e1`（OLE2）；gen-samples 确定性（磁盘 = manifest）。
  - ✅ **O2（src 级）**：convert(sample-legacy-doc.doc) → error = `老版 .doc（Word 97-2003）暂不支持，请用 Word/WPS 打开后另存为 .docx 再转换`——「另存为」✓ + 「docx」✓（与断言语义示例逐字一致）；**sniff → {type:'doc'}**（新类型分支生效）；meta.type='doc'。
  - ✅ **O2（产物级·预期暂红登记）**：当前 index.html（未同步）convert → error='无法识别的文件类型'（旧行为，无「另存为」）——**构建同步后自动转绿**（同 t2→t3 模式；captain 协调用户终端 build 后补验）。
  - ✅ **E 组 5/5（src）**：e1 junk%PDF→pdf / e2 MZ→unknown(binary) / e3 普通 zip→zip / e4 空→unknown(empty) / e5 OLE2→**doc**（允许集内、≠text）；**E5 产物级**：unknown(binary)（允许集内——二进制启发式守护「乱码成功」维持）；E1-E4 产物级 t3 已验（产品字节未变）。
  - ✅ **零回归（src 级全路径）**：sample.txt（令牌+builtin）/sample.docx（GFM `| --- | --- |`+mammoth）/sample.xlsx（华东区+read-excel-file）/sample.pdf（Doc2md Sample PDF+**pdfjs**——pdf 路径零影响）/sample-images.docx（assets=2、refs=2、data:image=0——方案 A 行为未回退）；**零回归（产物级抽查）**：txt/docx/pdf/imgDocx 同绿。
  - ✅ **静态复刻 46/46**（B0+B1×17[含 sample-legacy-doc.doc 字节锁]+B2×10+B3×3+B5+H1–H9；.tmp/static-check.mjs，断言语义与测试体一致——为何不直跑测试见发现②）；**pwa-audit 48/48**。
  - ✅ **③边界**：非 OLE 未知二进制（MZ + 控制字节，命名为 x.exe）→ 转换 error='无法识别的文件类型'（**原友好语义保持，零「另存为」泄漏**——src 与产物双验）；OLE2 与非 OLE 二进制分支互不沾染。
  - 🟡 **[登记·流程] ①产物同步未就绪**：index.html 无 t5 特征（grep：`另存为` 转义形式 \u53E6\u5B58\u4E3A 与 OLE2 相关代码均未出现——同步未发生）；O2 产物级当前红 = 预期红；**captain 协调用户终端 build 后补验闭环**（预期一次同步提交 + 本记录补一行）。
  - 🟡 **[登记·环境] ②本会话仍无法运行 node --test / test:direct**（沙箱拒绝——t3 已登记先例（升权被用户拒绝）；本批未再升权）；O 组断言以「src 直载 + 产物逐条」复现，静态组以同语义复刻；用户机闭环后回填。
  - 🟡 **[登记·工具] ③工具/页面基线注意**：历史清洗后 `tools/_srv.mjs`/`tools/_pdfcheck.mjs` 已删（仓库清理）——本批重建等价服务 `.tmp/srv.mjs`（ignored，会话自用）；后续验收用 .tmp 版即可。
  - 🟡 **[登记·信息] ④src 直载验收要点**（防再犯）：src/pdf.js 经 `src/bline.js`（模块内 IIFE，workerSrc 相对路径）取 worker 地址——**ESM 直载页必须放仓库根**（相对基准 = 页面 URL）否则 worker URL 解析到 /.tmp/vendor/ 而 404；且直载页需提供 `#status`/`#results` 挂点（pdf.js 转换中 setStatus 会写 #status——缺元素 = textContent of null 假故障）；OCR 全局名/worker 配置随 vendor 脚本即可。本批实测：根页 + #status + #results → pdf 正常（backend=pdfjs、令牌命中）。
  - 🟡 **[登记·信息] ⑤用户机终验说明**：`npm install && node node_modules/@playwright/test/cli.js install chromium && npm test` → 预期通过数 = **108 + 新增**（O 组 O1/O2 + E 组 e5 = 3 子断言；node --test 计数口径 ≈110-111，**captain 口径 +1≈109 为保守估计**——以用户机实测回填为准，回填后本记录补一行）；当前（未同步产物）用户机跑 = O2 红（预期，转绿条件 = 构建同步）；用户机结果由 captain 转交后回填。
  - 实测核验：验收后工作树复检——src/、tests/、index.html、sw.js、样例零改动（git status 干净，仅既存 HANDOFF M + 未跟踪非本任务文件）；临时直载页 h.html 已删、.tmp/srv.mjs 与 .tmp/src-harness.html 为 ignored 会话工具。
  - **t6 终验闭环（用户机实测，captain 转交 2026-09-08）**：用户终端 `npm test` = **112 tests / 112 pass / 0 fail（30.9s）**——**O1/O2/E5 全绿**（含 .doc 友好提示文案断言——O2「另存为」+「docx」双命中、E5 不得判 text 守护）+ 既有断言全量零回归；计数 112 = 108 + O 组父测试 1 + O1 1 + O2 1 + e5 1（node --test 全口径——t6 记录⑤「≈109-111 保守估计」以实测更新为 112）。**验收结论最终锁定：通过（无阻塞发现）**——源码级文案/嗅探验证 + 产物级（同步后）预期转绿由下述同步补验与用户机数字共同闭环。
  - **t6 产物级补验闭环（captain 转交 2026-09-08）**：产物同步 commit `5dfbc52`（chore(build): v0.1.2-t5 .doc友好提示产物；index.html **96,940 B / SHA `0BCEC88A8EBA70DCF4CDFB74D3C0EFA9464A4017D714B1FC615910F9EDD8CC0E`** = HEAD，工作树干净）。**①产物级 O2 实测绿**（宿主浏览器真实 index.html：convert(sample-legacy-doc.doc) → error =「老版 .doc（Word 97-2003）暂不支持，请用 Word/WPS 打开后另存为 .docx 再转换」——「另存为」+「docx」双命中；sniff → **{type:'doc'}**——E5 以精确值转绿）；**grep 命中确认**：index.html L219 `startsWith(head, [208,207,17,224,161,177,26,225])) return { type: "doc" }`（OLE2 魔数 D0CF11E0A1B11AE1 十进制形态）+ L1505 `if (s.type === "doc") return done({ error: "\u8001\u7248…\u53E6\u5B58\u4E3A .docx…" })`（另存为转义形式）——t5 实现已在产物、无旧路径分支残留。**产品级回归抽查（新产物）零回归**：txt / docx GFM / pdf（backend=pdfjs）/ sample-images.docx（assets=2、data:image=0——I 组未回退）/ MZ 边界（'无法识别的文件类型' 原语义）。**发现①（产物同步待闭环）关闭**；用户机 112/112（30.9s）= 同步后产物口径，全链一致。
- **2026-09-08 .doc 老格式友好提示契约先红 t4（qa-dev；只改 tests/指定文件）**：基线 `578d0c6`（2026-09-08 历史清洗后；HEAD `b43a6ba` = 其后两笔文档提交——src 自基线零变更，行为等价，实测在 b43a6ba 产物进行）。真实用户反馈 2026-09-08：用户拖入《2026春*毛中特*实践教学计划.doc》（36,864 B，OLE2 魔数 `D0CF11E0A1B11AE1` = Word 97-2003 二进制 .doc）→ 转换失败、无「怎么办」提示。v1 范围不含 .doc（拍板红线 6）——目标 = 友好指引而非困惑。**样例**：`sample-legacy-doc.doc`（合成：OLE2 魔数 + 0x00 填充 512 B / SHA `A899FB4496AFA7230C378D5BE03CF3461990994993110FD2DAD3257111081275`；gen-samples 确定性生成 + manifest 字节锁 + 磁盘实测一致；不收录用户真实文件——脱敏合成替代，隐私红线 11）。**断言新增**（放置：独立契约组 O + E 组 e5 追加）：O1 样例字节锁 + OLE2 魔数（静态）；O2 convert(.doc) 失败响应须同时含「另存为」与「docx」（≈“老版 .doc（Word 97-2003）暂不支持，请用 Word/WPS 打开后另存为 .docx 再转换”——只锁用户可见文案，不绑定实现位置）；E5 OLE2 不得判回 text（允许 unknown/doc，守护「乱码成功」）。**实测（宿主浏览器真实页面 b43a6ba 产物；沙箱 Playwright spawn EPERM 按 §5 基建红登记制）**：O1 = 🟢（512 B / SHA `A899FB44…` 磁盘一致 + 魔数命中）；O2 = 🔴 红（实证 error='无法识别的文件类型'——无「另存为」/「docx」；sniff 对 OLE2 判 unknown(binary)）；E5 = 🟢 绿（如实登记：二进制启发式已兜住 .doc 不判 text）。`node tests/contract_v1.test.mjs` 实录：**59 tests = 30 pass / 29 fail**（29 = 浏览器基建红，零断言红——O1 静态绿真跑、O2 随 O 组浏览器基建红如实登记、E5 在 E 组浏览器块内（未单独真跑，红绿以宿主浏览器 sniff 实证登记）；真实断言红在用户机跑）。**转绿条件**：实现侧给 .doc 加友好提示（sniff 新类型 'doc' 或 convert 级 OLE2/.doc 检查，任一路径——断言机制不绑定）后 O2 无需改测试自动转绿。用户机终验：`npm install && node node_modules/@playwright/test/cli.js install chromium && npm test` → 当前预期 O2 红、O1/E5 绿；实现后 O 组 2/2 + E 组 5/5。不做：src 修复（实现侧批次）。
- **2026-09-07 docx 图片方案 A 独立验收 t3（qa-dev；修验分离——只验收不修改，产品代码/断言/样例零改动）**：基线 `984e0c2` = t2 src（ce57be3：docx.js 阈值 0 全抽取 + ui.js 导出二选一）+ captain 协调构建产物同步（仅 index.html +76/-34）。**结论：通过（无阻塞发现）**——I1–I7 全绿（宿主浏览器真实 index.html 产品级逐条复现；index.html 96,642 B / SHA `EFFF0E023B1A72132204929D91370E67ECC9BB5F38727AFBF4F31106F3F310AE` = HEAD，工作树零意外改动）；括号名转义回归零回归；既有断言组零回归（浏览器转换级全样例 + 静态 B/H 同语义复刻 45/45 + D 4/4 + E 4/4 抽查）；pwa-audit 48/48；产物级阈值分支无残留。**4 个登记项（1 环境受限 + 3 低/信息级），均只报告未修改**。
  **实测**（宿主浏览器 http://127.0.0.1:8123（tools/_srv.mjs 映射仓库根）真实 index.html；convert 经 `window.__doc2md.convert`，UI 流经真实 file input（DataTransfer 注入）+ .card-actions 按钮 + createObjectURL/anchor 捕获产物字节——非静态推断）：
  - ✅ **I1/I2/I3/I7（convert 级）**：`data:image` 计数 **0**；图片引用恰 2 个且文档序 = `[{alt:small→assets/sample-images-1.png},{alt:large→assets/sample-images-2.png}]`；`meta.assets` 恰 2 项 = `[{name:assets/sample-images-1.png,size:7982},{name:assets/sample-images-2.png,size:786738}]`（<100KB 小图 7,982 B 与 >100KB 大图全部抽取——方案 A 阈值 0 成立）；alt=['small','large']（docPr 名去扩展名，无「图片包含/AI 生成」）；无 error、elapsedMs=373。
  - ✅ **I4（UI 级）**：.card-actions 按钮 = [📦 zip（**primary**）/ 📋 复制（无下载）/ 🖼 下载 .md（图片内嵌）]；下载触发恰 2 个——锚点捕获实证 `sample-images.zip` + `sample-images.md`（复制按钮不产生下载）；zip 为默认主入口（标称口径成立）。
  - ✅ **I5（zip 产物字节级）**：entries = `[sample-images.md, assets/sample-images-1.png, assets/sample-images-2.png]`（md + 全部 assets 成对）；zip 内 md 含 token `DOC2MD-IMG-2026` 且 **无 data:image**。
  - ✅ **I6（单文件产物字节级）**：`data:image` 计数 **2**、无 `](assets/` 残留、token 保留——自包含；**与 zip 版 md 归一化逐字符相等**（`](src)` 归一为 `](X)` 后字符串相等——「除图片 src 外文本一致」达成）。
  - ✅ **图内容完整性**（防止「抽了但坏了」）：asset1 SHA256 = `FAA64C2940697B462A89C328131EF74549DBE69A2A1CCB4D147DB7440A899CE6` = tests/data/sample.png 的 manifest 锁值（image1.png 与 sample.png 字节一致）——抽取/打包/内嵌往返零损坏；asset2 = 786,738 B / `A59703BD…`。
  - ✅ **括号名转义回归**（t2 声明；构造 `report (final).docx` 复验）：md 引用 = `assets/report-%28final%29-1.png`（escUrl 转义形态）；zip 资产名 = `assets/report-(final)-1.png`（原样）；单文件内嵌**同时命中原始与转义两种形态**——`](assets/` 零残留、data:image=2、归一化一致——escAssetName 双替换覆盖达成。
  - ✅ **既有断言组零回归（浏览器转换级·产品）**：sample.txt（DOC2MD-TXT-OK-2026/契约测试样例）；sample.html（+表格+img 令牌）；sample.docx（令牌×2 + GFM `| 项目 | 状态 |`/`| --- | --- |`——C6）；sample-math.docx（`$x^2$`——J1）；real-tables.docx（Top left/Top right，75ms）；real-multisheet.xlsx（**G1** truncated=true + **G2**「前 5 个 sheet」+ **G3** 恰 5 分区）；sample-inlinestr.xlsx（**L6** 三令牌 INLINE-STR-OK-2026/内联中文/共享文本 + 管道结构）；real-big.xlsx（**L4b** 1001 行/truncated/「每 sheet 保留前 1000 行」+ **L5** 无「另有 0 个」，23ms）；sample.pdf（令牌 + `<!-- page 1/1 -->` + **k7** 标题行 idx=2 ≤2）；sample.png OCR（HELLO/DOC2MD，408ms）。全程 convert 零 error、console.error/pageerror **0**（监听捕获）、资源来源仅 `http://127.0.0.1:8123`（**零外发 C4 语义**）。
  - ✅ **静态组（同语义复刻脚本 .tmp/static-check.mjs——断言语义与测试体逐条一致，见发现①为何不直跑）**：B0+B1×16+B2×10+B3×3+B5+H1–H9 = **45/45**；D 快照抽查 d1-1/d2-1/d2-3/d2-6 = 4/4；E 嗅探 e1/e2/e3/e4（junk%PDF→pdf/MZ→unknown-binary/空→unknown-empty/普通 zip→zip）= 4/4。
  - ✅ **pwa-audit 48/48**（sw.js 4,068 B / SHA `66F1B1AE70D3CB9340ED83236B4A9F4F2C5DC07AE3F2ED5109B8E3C47BBC3DDF`——与 t27 后一致；t2 未触碰 SW）。
  - ✅ **产物级：方案 A 废止分支确认删除**：index.html grep 无 `DOCX_IMG_EMBED_MAX`/`102400`/`100KB`/「大于 100KB」；全文件 `;base64,` 仅 1 处 = **单文件导出路径**（embedImagesIntoMd：`"data:" + (a.type || "image/png") + ";base64," + bytesToB64(bytes)`）——转换器路径零 data URI 生成；src/docx.js 全文无 ≤100KB 分支（仅阈值 0 全抽取注释）；新抽取 warning 文案「N 张图片已抽取为附件，下载时随 zip 一并取出」（无「大于 100KB」字样）在产物（\u5F20\u56FE\u7247\u5DF2\u62BD\u53D6\u4E3A\u9644\u4EF6…）。
  - 🟡 **[登记·环境] ①`node --test` / `node tests/contract_v1.test.mjs`（test:direct）本会话无法运行**：沙箱拒绝 node 测试类进程（两者均 `Access is denied` under workspace-write；一次性 `danger-full-access` 升权重试被用户拒绝——升权被拒即止，未再重试/绕行）。因此**未产出「N tests = X pass/Y fail」聚合数字**（既往记录如 t37 的 57 tests 数字来自当时可运行的环境/策略）；本验收以「宿主浏览器逐条复现 + 同语义静态复刻」覆盖全部断言面。**用户机终验照旧**：`npm install && node node_modules/@playwright/test/cli.js install chromium && npm test` → 预期 **108/108**（106 − 旧 I 组 5 + 新 I 组 7；以用户机实测回填为准）。
  - 🟡 **[登记·低] ②sample.pdf k7 行序**：标题行 idx=2（0 基；`<!-- page 1/1 -->` + 空行之后）——仍在「前 3 行内」（≤2）语义内，非缺陷；记录供复核。
  - 🟡 **[登记·面] ③含图样例面**：tests/data 全部 7 个 docx 经 zip 检查 `word/media/`——**仅 sample-images.docx 含图**（其余 6 个无 media）——「现存含图样例复验」= sample-images.docx + `report (final).docx` 构造变体；真实第三方含图 docx（6月2日实验.docx）不在仓库（t7/t13/t16/t19/t22 已登记其行为——图抽 151,218 B / alt=图片 1 / GFM 表格，与本批 jpg/文档序语义一致；用户机可复验）。
  - 🟡 **[登记·交付] ④build 一致性**：本会话无法运行 `npm run build`（esbuild service spawn 受限——t10/t19 同款已知限制）→ 未本地重构建核验 round-trip；产物由 captain 构建提交（984e0c2，仅 index.html），**特征 grep 全命中**（downloadZip/bytesToB64/escAssetName/embedImagesIntoMd + 新 warning 文案）=产物=最新 src；CI 步骤 `npm run build && git diff --exit-code index.html` 兜底在用户机。
  - 实测核验：验收后工作树复检——index.html/sw.js/src/tests/ 零改动（git status 与起始一致；仅上文两处登记文档为追加）；products 改动仅 t1/t2/984e0c2 三提交（src/docx.js|ui.js + tests + index.html）。
  - **t3 补充（captain 构建信息确认 + 复验）**：captain 转交用户终端构建信息——`npm run build` → index.html **95,880 chars**（bundle 58,484 chars）；commit 984e0c2（1 file +76/-34，产物=最新 src）。本验收方核对：工作树 index.html **96,642 B = 95,880 chars**（与 captain 口径一致）/ SHA `EFFF0E02…` = HEAD blob（984e0c2）——**字节一致、无未提交构建**；产品级复验（宿主浏览器重跑 I1–I7 全流程）结果与上文 t3 记录**逐项相同**（I1/I2/I3/I7 ✓、elapsedMs=394、I4 按钮=[zip primary/复制/内嵌 md]、I5 zip 成对+md 无内嵌 ✓、I6 data:image=2+无 assets 残留+令牌 ✓）。**用户机终验待闭环**：I4–I6 真实下载事件 Playwright E2E（`npm test` 预期 I 组 7/7）——用户机结果由 captain 转交后回填本记录；不阻塞其余验收结论。
  - **t3 终验闭环（用户机实测，captain 转交）**：用户终端 `npm test` = **108 tests / 108 pass / 0 fail（duration 31.4s）**——I 组 7/7 转绿（含 **I4–I6 真实下载事件 Playwright E2E 闭环**：zip 默认主入口 + 单文件内嵌两下载事件的真实浏览器事件核验）+ 既有断言全量零回归（106 基线 − 旧 I 5 + 新 I 7 = 108，与 t3 预期一致）。**验收结论最终锁定：通过（无阻塞发现）**——契约全绿、回归零、产物级阈值分支已删、pwa 48/48、用户机 108/108；全部证据链闭合。
- **2026-09-07 docx 图片导出契约先红 t1（方案 A · 契约组 I 更新；qa-dev；只改 tests/）**：基线 `8c17b1d`（v0.1.1 发布后，工作树含商业化线/新方案文档等未匹配文件——**只 add tests/ 指定路径**）。用户 2026-09-07 已拍板方案 A（调研背书（本地私有调研文档，不入库））：① 阈值 0 = 全抽取 assets/ + md 相对路径（废止 ≤100KB 内嵌分支）；② 导出二选一 = 默认 .md+图片 zip / 可选单文件 md（图片内嵌 base64）；③ 预览与导出分离。**样例**：sample-images.docx 保持不变（image1.png 7,982 B <100KB + image2.png 786,738 B >100KB；确定性生成；manifest 字节锁实测 795,623 B / SHA `290192AFC6DDC10E303251F2BB43C90FCC0A1F8414B5E9626352B8BBEE94EEA9` 磁盘一致——内容未随口径变更改动，零生成器改动）。**断言更新（改断言=改口径例外）**：I1 全抽取（data:image=0）/I2 引用格式+文档序（`![alt](assets/sample-images-<N>.png)` N=1/2）/I3 meta.assets 恰 2 项全量/I4 导出两入口（zip 默认 primary + 单文件 .md；download 事件恰 2）/I5 zip 内容（md+2 assets 成对、md 无 data:image）/I6 单文件内嵌（`](assets/`→`](data:`、data:image ≥2）/I7 alt 口径（原 I5 保留顺延）。**实测（宿主浏览器真实页面 8c17b1d 产物；沙箱无浏览器进程可 spawn 故 Playwright 断言以基建红登记，实证值取自宿主浏览器 convert 挂钩 + 真实 UI 流）**：I1（data:image=1）/I2（refs=[small→data URI 10,666 字符, large→assets/sample-images-1.png]）/I3（assets=1 项）/I5（zip=ta.value+1 asset 推导）/I6（`⬇ 下载 .md` 产物=原始 md：含 `](assets/sample-images-1.png)`、data URI 1 处）= 🔴 红；I4（DOM 实证两入口 zip(primary)+md）/I7（alt=['small','large']）= 🟢 绿（如实登记）。**转绿条件**：v0.1.2 实现按方案 A（阈值 0 全抽取 + 导出二选一：zip 默认（md+全部 assets）/单文件 md 内嵌 base64 + 预览导出分离）后本组无需修改自动转绿；I4「zip 默认=primary 主入口」为标称口径（实现方换呈现样式须先拍板）。用户机终验：`npm install && node node_modules/@playwright/test/cli.js install chromium && npm test` → I 组 7/7（I4-I6 为真实下载件 E2E——本环境无法 spawn 浏览器，用户机闭环）。不做：src 修复（v0.1.2 实现侧）。
- **2026-09-05 inlineStr 简验 t37（最新，core-dev 简验；修验分离——只验收不修改）**：基线 `7f2b5b7`（t35 L6 先红 + t36 inlineStr 修复 + conv rebuild 产物在**工作树**（94,254 B / SHA `77EA993C83C82692FBDAE477A612D91E2FE592F5C15E0DC81E7B0E0D1D3F600F`——含 extractInlineText/isText/scanSheetRows 特征=最新 src，M 未提交——conv 待提交，登记）。**结论：L6 绿（inlineStr 修复确认）、xlsx 全回归（G1-G3/sample/real-date/real-schema）零回归、97 断言零断言红（57 tests=29/28——28=浏览器基建红）、build 一致性（工作树产物=最新 src）、WizTree 限制记录在案（README「已知限制（用户拍板接受）：>4MB 走库回退（18s 级案例）」——t34 发现②拍板接收 ✓ 关闭）——无阻塞发现**（1 个交付登记）。
  **实测**（工作树产物——宿主浏览器 + test:direct；**首次页面输出 inlineStr 空 = 页面缓存旧版（navigate 未 cache-bust），`?v=1` 刷新后正确**——教训：浏览器验证导航后缓存新旧版本辨识）：
  - ✅ **L6**：sample-inlinestr.xlsx → `| 共享文本 | INLINE-STR-OK-2026 | / | --- | --- | / | 内联中文 | 42 |`——三 token（INLINE-STR-OK-2026/内联中文/共享文本）全命中——t36 extractInlineText（`<is><t>` 多 run 拼接）修复生效。
  - ✅ **xlsx 全回归**：G1-G3（5 分区/truncated/「前 5 个 sheet」）、sample.xlsx（华东区/令牌）、real-date.xlsx（`2021-06-10…` 日期）、real-schema.xlsx（John Smith/36530）、real-big（L4 保底 23ms/≤1001 行）——全绿（t36 diff 仅 inlineStr 分支+新函数，共享串/数字/日期/sheet 路径不变）。
  - ✅ **90+ 零回归**：test:direct 57 tests = 29 pass / 28 fail（28 = 浏览器 spawn 基建红，零断言红）。
  - ✅ **WizTree 限制记录核对**：README「XLSX…已知限制（用户拍板接受）：超大共享字符串表（>4MB）文档走库回退（大表全量解析较慢，如 18s 级案例）…」在案 ✓（t34 发现②语义如实——护栏回退）；DEV-NOTES t34/t36 记录在案。
  - 🟡 **[登记·交付] conv 的 rebuild 产物在工作树 M 未提交**（94,254 B——验收基于其验证；conv 补提交后即 HEAD=最新（CI build 一致性守护）。
  - 用户机终验：**conv 提交产物后** `npm install && npm run build && npm test` → **预期 98/98**（C/M 双端真机；L6 产物级闭环）。
- **2026-09-05 inlineStr 契约先红 t35**：t34 发现项转契约——**L6 = 🔴 先红**（样例 sample-inlinestr.xlsx 1,973 B / SHA `90DE7256…`，确定性/幂等/manifest 字节锁；t35 实测输出 `| 共享文本 |  |` / `|  | 42 |`——`t="inlineStr"` 单元格（文本在 `<is><t>`）全空，共享串/数值对照保留；流式 xlsxParseSheet inlineStr 分支读 `c.v` 而文本不在 `<v>` → 丢失；修复方向=t36 改读 `<is><t>`）。L4a（25ms 绿基准）/L4b（护栏绿）/L5（t33 已修——流式验收 t34 确认转绿）。不做：src 修复（t36）。
- **2026-09-05 xlsx 流式独立验收 t34（core-dev 独立复验；修验分离——只验收不修改）**：基线 `b984e6e`（t32 L4/L5 先红 + t33 流式自解析 + e2b5315 产物——**产物含 t33 流式**（grep scanSheetRows/xlsxSelfParse true；conv 提前构建，产物=src 达成）。**结论：L4a 绿（real-big 50K 行 25ms——流式 877ms→25ms ≈35× 提升）、L4b/L5 绿、G1-G3/xlsx 样例零回归（sample/real-date/real-schema 全部正确）、类型抽查数字/布尔/共享/str 全对、90+ 断言零回归、pwa-audit 48/48——发现 2 个中等级项（inlineStr 丢失 BUG + WizTree 1M 行 18s 未达 <3s）+ 2 个低登记**（均只报告未修改）。
  **实测结果**（宿主浏览器真实 index.html + test:direct；产物 88,220 B / SHA `3026F935BEB0F3DC32CC4F5B2CEA159277615D30ED49AE57A8504EBDD357452C` = HEAD b984e6e 产物；**验收期间工作树出现 conv 进行中的产物构建（94,254 B / +169-10，未提交——不碰，登记并发）**）：
  - ✅ **L4a**：convert(real-big.xlsx 50,000 行) **25ms**（t32 基线 877ms——**流式 ≈35× 提升**；<3000ms 阈值远余量）；**L4b**：表行 1001（≤1001）✓、truncated=true ✓、「每 sheet 保留前 1000 行」✓；**L5**：单 sheet 无「另有 0 个」✓（t33 truncationMessage skipped>0 条件成立）。
  - ✅ **WizTree 真实文件**（用户桌面 WizTree_20260906011846.xlsx 29,874,139 B——**临时复制 .tmp 测试后删除，未入库**）：**1,048,576 行、18,049ms**——**<3s 未达标（如实记录）**——证据链：warnings「已读取前 1 个 sheet 共 1048576 行」= 库路径特征——**sharedStrings compSize > 4MB 护栏触发 → 回退 read-excel-file 全量 1M 行**（**OOM 保护生效**：浏览器未崩、输出 1001 行截断正常、无内存迹象——**护栏 vs 性能取舍**，见发现②）。
  - ✅ **G1-G3**（multisheet 自解析：5 分区/truncated/「前 5 个 sheet」）；**sample.xlsx**（地区/华东区/令牌 ✓）；**real-date.xlsx**（`2021-06-10T00:47:45.700Z` 日期正确——零回归；呈现库路径特征——行为正确，路径二分登记）；**real-schema.xlsx**（John Smith/36530 序列号原样（无样式数值——与旧行为一致）✓）。
  - ✅ **类型抽查**（构造 .tmp/type-test.xlsx）：数字 ✓（123.45/42）、布尔 ✓（true/false）、共享串 ✓（共享文本）、t="str" ✓（公式结果串）；**inlineStr ✗**（「内联文本」单元格文本丢失——见发现①）。
  - ✅ **90+ 断言零回归**：test:direct 57 tests = 29 pass / 28 fail（28 = 浏览器 spawn 基建红，**零断言红**）；pwa-audit 48/48。
  - 🟠 **[中·BUG] ①inlineStr 文本丢失**：自解析 `xlsxParseSheet` 的 inlineStr 分支读 `<v>`，但内联字符串文本在 `<c t="inlineStr"><is><t>…</t></is></c>`（无 `<v>`）→ 输出空单元格（构造样例实测双行 inlineStr 全空）。**修复方向**：inlineStr 分支解析 `<is><t>`（或该类型回退库路径）；Excel 主产 sharedStrings 故影响面有限，但类型覆盖契约「内联」不满足——**待队长拍板**。
  - 🟠 **[中·性能] ②WizTree 1M 行 18s（<3s 未达标）**：4MB sharedStrings 护栏触发 → 回退库全量——**护栏（OOM 保护）与性能的取舍**——任务书「若性能达标记录」——**未达标如实记录**；候选：流式 strings（<si> 惰性读取配 maxS）、护栏按行数而非 compSize、或「大文件 warning + 建议」——**拍板**。
  - 🟡 **[低] backend 值语义**：自解析路径仍返回 backend='read-excel-file'（契约枚举保持——信息性登记）。
  - 🟡 **[低·并发] 验收期间工作树 index.html 出现 conv 进行中构建**（94,254 B / +169-10——t33 产物补提流程中；验收基线=HEAD 版——未触碰）。
  - 用户机终验：`npm install && npm run build && npm test` → **预期 96/96**（C/M 双端真机；L4/G2 已产物级闭环；WizTree 性能见发现②）。
- **2026-09-05 CJK 空格独立验收 t31（core-dev 独立复验；修验分离——只验收不修改）**：基线 `ab703f7`（t29 C2-3 先红 + t30 CJK 边界抑制 + 1cd8bc2 产物——**产物=最新 src 达成**（isCjkChar/cjkBoundary/cMapUrl/textQualityRatio 特征全在））。**结论：C2-3 绿（高置信中文子串无空格命中）+ C2-1/C2-2 不回归、质量链全文人工抽查无逐字空格（cjkSpaceCjk=0）、不误伤全过（k6/k7、6月2日实验.pdf 中文正常、sample.pdf、真 docx）、90 断言零回归、pwa-audit 48/48——无阻塞发现**（3 个登记项：P2 遗留、1 处边缘间隙、并发工作树变更）。
  **实测结果**（宿主浏览器真实 index.html + test:direct；产物 87,954 B / SHA `9E023F31BA96807470C85848C17962D90549E992C8363D07F93F37AC04D77A51` = HEAD ab703f7）：
  - ✅ **C2-3**：高置信子串「世界标准化/质量管理/质量链管理」**全部无空格命中**（`世界标准化与质量管理 · 质量管理 ·\n质量链管理是…`——t30 规则C CJK 边界抑制生效——**中文连续串**）；**C2-1/C2-2 不回归**（质量链 ✓、CJK=4109/61.9%）；backend=pdfjs、330ms、无 error。
  - ✅ **质量链全文人工抽查**（v1 要求）：**无逐字空格**（cjkSpaceCjk = 0——t28 的「世 界 标 准 化」形态已消失）；**局部错列/garbage 行仍存**（`多海个质组量织管`乱序、`! ! !` 串、`> > >` 符号——**如实登记**：属该文档 layout 遗留，t29 声明 P2（栏检测/垃圾 token 过滤），非本批）。
  - ✅ **不误伤回归**：k7 ✓（sample.pdf 标题 idx≤2）、k6 ✓（Hello world）；**6月2日实验.pdf**（backend=pdfjs、无 OCR warning、中文正文**无逐字空格**——cjkSpaceCjk=1 单处边缘（文档布局个别异常间隙，正常中文 run 整词不触发——如实登记）；sample.pdf ✓；**真 docx**（6月2日实验.docx：图片抽 151,218B/表格 ✓——docx 域未涉 t30 ✓）。
  - ✅ **90 断言零回归**：test:direct 56 tests = 29 pass / 27 fail（27 = 浏览器 spawn 基建红，**零断言红**）；N3 新产物冒烟（builtin/26,368 字符/脏字符串全保留）；C7 ✓；B5 ✓；N0-N2 ✓；H 组 9/9 ✓；k5 ✓。
  - ✅ **pwa-audit 48/48**。
  - ✅ **build 一致性**：产物含 CJK 抑制特征（`isCjkChar`/`cjkBoundary` grep true）+ CMaps/门槛（cMapUrl/textQualityRatio true）——产物与 src 一致。
  - 🟡 **[登记·P2] 质量链局部错列/garbage 行**（见上——t29 已声明 P2 细化，本批完全符合预期：仅修逐字空格）。
  - 🟡 **[登记·低] 6月2日实验.pdf 单处 cjkSpaceCjk=1**（个别字符异常间隙——正常文档不触发批量空格；不改断言——登记留档）。
  - 🟡 **[登记·并发] 验收期间工作树出现 index.html +6-1 变更**（88,220 B / SHA `3026F935BEB0F3DC32CC4F5B2CEA159277615D30ED49AE57A8504EBDD357452C`——非本任务（另一会话/conv 推进）；验收基线=HEAD 版（9E023F31）——并发变更未触碰、未纳入本验收；如属后续修复请随任务另行验收。
  - 用户机终验：`npm install && npm run build && npm test` → **预期 93/93**（C/M 双端真机；C2-3 已产物级闭环）。
- **2026-09-05 xlsx 流式契约先红 t32（最新）**：样例 real-big.xlsx（50,000 行×3 列；确定性/幂等；773,494 B <1MB；manifest 字节锁）。**L5 = 🔴 先红**（t32 实测 truncated warnings 含「另有 0 个 sheet 未读取」——单 sheet 无未读语义错误；修复方向=t33 skipped>0 才拼接）；**L4a = 🟢（如实现场）**——任务书「当前全量解析 50K 行预计超 3000ms → 红」**未成立**（t32 实测 **877ms**——read-excel-file 解析 50K×3 约 0.9 秒）；L4a 保留为**性能防回归**断言（阈值 3000ms 已拍板口径未擅改；t33 流式优化后不得变慢——基线 877ms 登记）；**L4b = 🟢**（现有护栏 1000 行 + truncated + 提示已满足，登记）。**性能基线说明**：当前实现「先全量解析后截断」（read-xlsx 一次性读 50K 行再 slice）——50K 行下 0.9s 尚可；t33 流式化的真实价值 = 更大规模（百万行/内存）与首行产出延迟，建议以更大规模扩展样例 + 实现文档说明落地（另拍板）。不做：src 修复（t33）。
- **2026-09-05 中文逐字空格契约先红 t29**：t28 发现项转契约——C2-3 先红（t29 实测：t27 cmaps 修复后 CJK=4109（C2-1/C2-2 已绿——容量达标）但**逐字空格打散**：标题/摘要区 `世 界 标 准 化 与 质 量 管 理`、`质 量 链 管 理 是` 等 → 高置信子串「世界标准化」「质量管理」「质量链管理」全部缺失 → 🔴）。**假绿陷阱记录**：宽松 `[\u4e00-\u9fff]{3,}` 命中 45 个乱序错位串（「以上多海个质」等——cmaps 统计混序）——主判定 = 具名高置信子串。修复方向=t30 相邻 CJK 子串合并（字体内部间距判定去除单字符间隙）。B5/C2-1/C2-2 = 🟢（t28 验收）。不做：src 修复（t30）。
- **2026-09-05 CID 修复独立验收 t28（core-dev 独立复验；修验分离——只验收不修改）**：基线 `4f54295`（t26 C2/B5 先红 + t27 CMaps+质量门槛实现）。**结论：real-cid-paper 断言绿（C2 c1/c2、B5 字节锁）、质量链综述复转可读中文（4 页序正常、backend=**pdfjs/CMaps 文本层路径**——该文档走 **CMaps 修复**而非 OCR 兜底）、正常 PDF 门槛不误触发（6月2日实验.pdf/ sample.pdf/ sample-spacing 全 backend=pdfjs、k6/k7 绿）、pwa-audit 48/48、N 组 BLNS 全绿（产物冒烟 builtin 2ms 脏字符串全保留）**——发现 3 个登记项 + 2 个交付缺口（均只报告未修改）。
  **实测结果**（宿主浏览器真实 index.html + test:direct；src 直载等价复验——**因产品缺 t27（见发现①），C2 以 src 直载页验证**）：
  - ✅ **B5**（test:direct 真跑）：real-cid-paper.pdf manifest 字节锁（511,508 B / SHA `703636DDD1756F8848761E3339C31686D175C769F559504EDB27491E86290FF8`）+ `%PDF-` 头。
  - ✅ **C2**（src 直载 pdfConvert——CMaps 配置 `cMapUrl:'./vendor/cmaps/' + cMapPacked:true`）：**backend=pdfjs**（CMaps 文本层路径——**非 OCR 兜底**；316ms、warnings=[]）、c1 ✓（质量链/综述）、c2 ✓（CJK=4109、占比 61.9%≥30%）。
  - ✅ **质量链综述（用户文件）复转**：4 页序 `1/4→4/4` 正常、11,588 字符、开头段落抽查：「世界标准化与质量管理·质量管理·质量链管理是…」**语义完整可读**——**但有 3 个质量问题**（见发现②：逐字空格/局部字符错列/garbage 行）。
  - ✅ **正常 PDF 门槛不误触发**：6月2日实验.pdf（backend=pdfjs、307ms、无 OCR warning、4 页序、中文正常无逐字空格——spacedCJK=10 均为「图1 」类正常空格）；sample.pdf（k7 绿 idx≤2）；sample-spacing.pdf（k6 绿 `Hello world`）——`textQualityRatio ≥0.40` 门槛对正常英文/中文文本层零误伤。
  - ✅ **既有 90 断言零回归**：test:direct 56 tests = 29 pass / 27 fail（27 = 浏览器 spawn 基建红——含 C2/N3 真机项，**零断言红**）；N0/N1/N2（BLNS 静态）绿；**N3**（产物冒烟：builtin、2ms、26,368 字符、`1;DROP TABLE users`/`alert(0)`/零宽/Zalgo/NULL 全保留）绿。
  - ✅ **pwa-audit 48/48**（sw.js t27 注释变更后）。
  - ✅ **cmaps 清单与许可**：vendor/cmaps/ 168 个 .bcmap + LICENSE（Adobe 1990-2009 可再分发条款——保留版权声明即合规 ✓ 随库分发 ✓；总 ≈1.1MB）；src/pdf.js 引用注释「pdf.js 官方资产」；**licenses.md 注记缺口**（见发现③——当前工作树 +9 行只登记 BLNS 语料，无 cmaps 段落）。
  - ✅ **build 一致性（sw.js 变更在案）**：sw.js +2 行（cmaps 运行时缓存注释——**PRECACHE 不添 cmaps、CACHE_NAME 仍 v4（H3 ✓）**——cmaps 走 cache-first 运行时缓存（首次 CID 转换时写入）；sw.js 4,068 B / SHA `66F1B1AE70D3CB9340ED83236B4A9F4F2C5DC07AE3F2ED5109B8E3C47BBC3DDF`。
  - 🟠 **[交付缺口·高] ①t27 未提交 index.html 产物**：index.html（86,742 B / SHA `924ED747…`）无 cMapUrl/textQualityRatio 特征（grep 双 false）——**CMaps 修复/质量门槛不在产品**；C2 的「转绿」仅在 conv 构建环境成立；**产物级 C2 验证待 conv 补产物**（src 级已验证；CI build 一致性步骤兜底）。**②tests/data/corpus/（blns.txt/LICENSE/README）与 docs/licenses.md cmaps 注记未提交**（工作树 ??/M——N0-N2 断言依赖 corpus 文件（磁盘在，仓库缺——clone 后 N0 会红）；licenses.md 亦缺 cmaps 段落——conv 侧补交）。
  - 🟡 **[登记·中] 质量链综述输出质量**（C2 断言面绿、人工抽查发现）：①**中文逐字空格**（`世 界 标 准 化`——CID 字体逐字 Tj 位移被 run 空格规则（规则A gap>字高/3）逐一补空格；与 arch 登记的「数字间隙误判」同类但影响面大——中文可读但空格密集）②**局部字符错列**（`多海个质 组量 织管` =「多个质量管理组织」字符顺序错乱——run 分组/行内排序对双栏/CID 布局的近似性）③**个别 garbage 行**（`! ! ! ! !` 串联——该页文本层残留符号）——**建议**：后续 P2 细化（CJK 字符间空格抑制/栏检测/垃圾 token 过滤）——非本轮阻塞（C2 断言语义满足）。
  - 🟡 **[登记·低] OCR 兜底分支实测缺失**：质量门槛的 <40%→OCR 分支**无合适样例触发**（该文档走 CMaps 路径；6月2日文档正常不触发）——条件分支由逻辑审查 + 无触发不误伤覆盖；建议后续加「低质量文本层构造样例」（P2）。
  - ℹ️ 用户机终验：conv 补产物+corpus+licenses 注记后：`npm install && npm run build && npm test` → **预期 93/93**（C2 产物级 + C/M 双端真机）。
- **2026-09-05 CID 契约先红 t26**：用户提供真实中文 PDF《第三方论文（标题略）》（4 页、511,508 B / SHA `703636DD…`——从 Downloads 复制进 `tests/data/real-cid-paper.pdf`，与源文件一致核验；公开学术综述、无个人敏感信息）作为 CID 契约先红样例：**C2 组 ×2 = 🔴**（C2-1 中文 token、C2-2 CJK 可读性——t26 实测 backend=pdfjs 298ms、**CJK=0**、输出 `= > > > P >` 符号流；**假绿陷阱记录**：naive「可打印占比 >50%」被 garbage 中 ASCII 字母抬到 56.7% ——断言以 **CJK 为锚**）；**B5 = 🟢**（manifest 字节锁 511,508 B / `703636DD…` + `%PDF-` 头，离线实测；与 real-* non-lock 不同——本样例 **LOCK**：锁定复现 CID 现象的固定资产）。**backend 不锁**：文本层 cmaps 修复（pdfjs）或 OCR 降级（tesseract）任一路径均可（登记信息：当前 pdfjs）。转绿条件：t27 修复后 C2 自动绿。不做：src 修复（t27）。
- **2026-09-05 第四轮独立验收 t25（core-dev 独立复验；修验分离——只验收不修改）**：基线 `c80ced9`（t23 F×3/L3/H×3 先红 + t24 六项实现 + c80ced9 产物同步——**产物=最新 src 达成**）。**结论：新断言全绿（F4/F5/F6、L3、H7/H8/H9）、既有 83 断言零回归、pwa-audit 48/48、http+file:// 双路径实测全过（Big5/GBK/OCR 可行动文案）——无阻塞发现**（3 个低级别登记/提示项）。
  **实测结果**（宿主浏览器真实 index.html + test:direct；产物 86,722 B / SHA `3918F86EFEB50771462B93200045D5AD34B67E8A37856E6FD28EA023694DBD28`）：
  - ✅ **F4/F5/F6**（产物级 + src 直载 + **file:// 双路径**）：Big5 HTML → `你好`（label 分离——Big5 字节不再被 gb18030 误读）；viewport 前置 GB2312 → `hello 你好`（meta 全扫描——取第一个带 charset 的）；无 meta 短 GBK 16 字节 → `hello world 你好` 无 U+FFFD（FFFD 启发式替代 30% 阈值）。
  - ✅ **L3**：`sample-omml-multi.docx` → `$a$$b$`（oMathPara 收集整块全部 oMath 逐个占位——第二个公式不再丢失；多公式内联、单公式保持块级 $$..$$）。
  - ✅ **H7/H8/H9**（test:direct 源码断言真跑——H 组 9/9 全绿）：activate 只清 `doc2md-` 前缀、ocr.js file: 分支 + 可行动错误文案（**实测命中**：`转换失败：file:// 直接打开时 OCR 不可用…请改用本地 http 服务（如 http://localhost 或 127.0.0.1）…其余格式不受影响`）、sw.js `caches.open().then().catch()` 链式。
  - ✅ **C 组 image 阈值口径**：测试侧 `thresholdMs=5000`（image 冷启动豁免窗口 5000ms；主口径 <500ms 保留——纯测试端口径，产品无变化）。
  - ✅ **既有 83 断言零回归**：test:direct 50 tests = 25 pass / 25 fail（25 = 浏览器 spawn 基建红，**零断言红**）；产物级 k7 ✓、C7 ✓、F1-F3 ✓（t24 decodeText 改动零破坏老 GBK 断言）。
  - ✅ **pwa-audit 48/48**（sw.js t24 改动后仍全绿）。
  - ✅ **build 一致性**：c80ced9 产物=最新 src（conv 延迟补产物——**验收报告时点先出现产物缺口（t24 提交无产物）→ 验收期间 conv 补交 c80ced9 关闭**——流程提示：src 修复后应先 build 后提交，CI `npm run build && git diff --exit-code` 步骤兜底）。
  - ✅ **真文档/实测**：Big5/GBK 中文样例 http **与 file:// 双路径**全过；oMathPara 多公式样例复转两公式都在；file:// 下 OCR 可行动错误文案实弹命中（file:// 下无法 src 直载（CORS）——新产物产品级验证完整覆盖）。
  - 🟡 **[登记·低] CODE-METRICS.md 未随 t24 提交**（工作树 M——t24 变更（decodeText/ocr 复杂度）影响数字/行号；与 t12/491c04d 同型小尾巴——建议补跑 `npm run metrics` 提交）。
  - 🟡 **[登记·低] `$a$$b$` 相邻内联公式**（多公式 oMathPara 输出两内联公式紧邻——内容/顺序正确，渲染器歧义边缘；断言口径满足）。
  - 🟡 **[登记·低] FFFD 启发式边缘行为**：UTF-8 文档含少量坏字节且 gb18030 解码无 U+FFFD → 整体回退 gb18030（旧 30% 阈值不回退）——极边缘（正常 UTF-8 文档无 FFFD 不触发；方向性差异登记）。
  - 用户机终验：`npm install && npm run build && npm test` → **预期 83/83**（C/M 双端真机；file:// 路径已在宿主浏览器产物级闭环）。
- **2026-09-05 第四轮 t23（契约先红/测试/口径）**：① **F 组扩展 ×3 先红**（f4 Big5 meta——实测字节 A741A66E 被 gb18030 误读为乱码；f5 viewport 前置——decodeText 只查首个 `<meta>` 漏检 charset=gb2312；f6 短 GBK 'hello world 你好'——替换字符 12.5%<30% 未兜底，实测含 U+FFFD）+ **L3 先红**（oMathPara 双公式——实测只出 `$a$`，b 随 oMathPara 整块替换消失）+ **H 组 ×3 先红**（h7 activate 无 `doc2md-` 前缀过滤、h8 ocr.js 无 location.protocol 检测/可行动文案、h9 浮动 `caches.open(...).then(...)` ×2 无链式 .catch——断言用精确链式匹配、不误吞外层 fetch 的 .catch）。修复方向见 §2 各表（t24）。② **C 组阈值口径**：image 用例 per-case `thresholdMs: 5000`（T-1 冷启动豁免窗口，注释引用 CONTRACT §6 T-1；主口径 <500ms 保留——预热后计时）。③ **README 口径**：file:// 直开 OCR 限制一句（功能表 PDF 行注）+「test:direct 静态组」→「仅 A/B/H 静态组可不依赖浏览器」。样例 sample-omml-multi.docx 1,022 B / `DCD30FE1…`（manifest 字节锁）。不做：src 修复（t24）。
- **2026-09-05 ZCode A 批独立验收 t22（core-dev 独立复验；修验分离——只验收不修改）**：基线 `10b3506`（t20 契约/测试/CI/README 五件 + t21 四项实现 + b06c55b 产物同步——**产物=最新 src 一致性达成**）。**结论：新断言全绿（C7 六用例 elapsedMs>0、L2a 结构化 $(\frac{a}{b})$）、既有 81 断言零回归、pwa-audit 48/48、build 一致性（round-trip + 产物特征）、真文档与 2.2 引号 sheet 自测通过**——**无阻塞发现**（仅 2 个低级别登记项）。
  **实测结果**（宿主浏览器真实 index.html + test:direct；产物 85,877 B / SHA `68D89296A70C64F07418658ACD61B31FAB167061BE119155D0E69A7A007E31DD`）：
  - ✅ **C7**：全部 6 样例 success `meta.elapsedMs > 0`（1/2/33/4/152/391——t21①成功路径回填生效；失败路径 done() 时序不变）。
  - ✅ **L2a**：`括号内分数：$(\frac{a}{b})$`（m:d>m:e>m:f 结构化；L2b 为条件断言——结构化路径未退化 → 分支 n/a，断言语义满足）。
  - ✅ **既有 81 断言零回归**：D 10/10、E 4/4、F 2/2、G 3/3、I 5/5、J 1/1、K1-K4b/K5/k6/k7、L1 —— 产物级全绿；test:direct 真跑 A0 + B 11/11 + H 6/6 + k5（语义定版）；47 tests = 22 pass / 25 fail（25 = 浏览器 spawn 基建红，零断言红）。
  - ✅ **pwa-audit 48/48**（t20 兼容修复生效——v3 addAll/v4 allSettled 双策略 + SW 注册引号兼容；t10/t13 登记的 2 个过时检查项关闭）。
  - ✅ **build 一致性**（CI 步骤等价验证）：round-trip = true（产物壳与 src/template.html 逐字节一致）；产物含 t21 特征（footer「同源分文件 vendor/」+ 孤悬 `</script>` 已删）；产物=最新 src（b06c55b——t19 的「产物未同步」缺口已关闭）。
  - ✅ **真文档复转**：6月2日实验.docx 221ms（elapsedMs=221 回填）、图片抽 `assets/6月2日实验-1.jpg`（151,218 B）、alt=`图片 1`、GFM 表格、4×H2（本文档无公式——公式由 L2/J 样例覆盖，与 t19 记录一致）；**2.2 引号 sheet 自测**（.tmp/quote-sheet-test.xlsx 构造：`<sheet name="报表&quot;1">`）→ `### Sheet: 报表"1`（&quot; 正确解码、名不截断——t21④实体顺序修复生效）+ 表格完整。
  - ✅ **四项 diff 抽查**：①elapsedMs 仅成功路径回填（失败路径 done() 不变）✓；②m:d 括号结构（内层只渲染 m:e + df 退化冒泡 ommlConcat 透传）✓；③template 无脏 markup（孤悬 `</script>` 删除 + footer「内联 mammoth」→「同源分文件 vendor/」失实文案同步）✓；④xlsx 实体顺序（原始 XML 捕获值后逐值解码 + 数字实体 &#x/&# 补充）✓。
  - 🟡 **[登记·低] m:d 自定义括号**：begChr/endChr 元素内 m:val 未读（默认 '(' ')'）——自定义括号 [ ] { } v1 不生效；默认括号场景无影响（登记为已知限制）。
  - 🟡 **[登记·低] L2b 条件断言**：仅「退化路径」时检查 warning 冒泡（结构化路径 n/a）——断言语义如实，非缺陷。
  - 用户机终验：`npm install && npm run build && npm test` → **预期 81/81**（C/M 双端真机 + CI build 一致性步骤同款）。
- **2026-09-05 ZCode A 批 t20（契约/测试侧五件）**：① **C7 先红**（成功路径 `meta.elapsedMs > 0`——t20 实测恒 0）；② **L2 先红×2**（括号内分数结构化 `(\frac{a}{b})` + 降级必冒泡——t20 实测 `$(ab)$` 拍平且 warnings=[]）；③ **pwa-audit 兼容修复**（77 行 v4 `Promise.allSettled(PRECACHE.map(…` 双策略兼容、91 行 SW 注册双引号正则兼容——修复后 **48/48 通过**，README 48/48 口径一致）；④ **CI build 一致性步骤**（`npm run build && git diff --exit-code index.html`——守护 src→产物漂移/漏提交）；⑤ **README 失实同步**（32KB→约 85KB（bundle 约 47KB）三处 + 英文摘要「single offline HTML file」→「single-directory offline package（index + vendor/ + langs/）」+ 目录树 sw v3→v4 注）。**红绿：①②=红（先红，t21 修复转绿）；③④⑤=绿（改动后实测/审定）**。样例 sample-omml-parenfrac.docx 1,079 B / `C9E9FD0F…`（manifest 字节锁）。不做：src 生产代码修复（t21）。
（补注：t19 记录的「k5 断言规格待定版」已由测试侧修正定版——规格=产品行为「去最后扩展名 + 空兜底」（52e9b8e，断言体同步；产品行为正确，无生产修改）。）
- **2026-09-05 回归修复独立验收 t19（最新，core-dev 独立复验；修验分离——只验收不修改）**：基线 `6ff5fe3`（t17 k5 同步/k7 先红 + t18 BT 修复）。**结论：t18 src 级 BT 修复有效（k7 src 实测绿：sample.pdf 标题 idx=1 在前）；K1-K4b/K6/L1 产物级全绿；既有 77 断言零产品回归（D10/10 C6/6 G3/3 I5/5 J1/1 E1/F1 抽查 + test:direct A0/B11/11/H6/6 真跑）；真 PDF 复验通过（sample.pdf 标题在前 + 6月2日实验.pdf 4 页顺序/中文完整/零双空格 261ms）**；发现 2 项（产物未同步 t18 + k5 断言规格待定版——均只报告未修改）。
  **实测结果**：
  - ✅ **k7（src 级，t18 BT 修复）**：sample.pdf 直载 pdfConvert → idx=1（`<!-- page 1/1 -->` 后即标题）——**t18 修复行为正确**（BT 重置 cx/cy）。
  - ✅ **k1-k4b/k6/L（产物级，含 t15 修复的 85,488 B 产物）**：全部断言绿；**round-trip = true**（产物壳与 src/template.html 逐字节一致）。
  - ✅ **真 PDF 行序复验**：sample.pdf 标题在前（k7）；**6月2日实验.pdf（4 页）** → `<!-- page 1/4 → 4/4 →` 顺序、中文完整（1,231 字符无乱码）、**零双空格**（doubledLines=0）、261ms、标题/章节序正确——人工检查通过。
  - ✅ **既有 77 断言零回归**（产物版全量：D 10/10、C 6/6（1/1/20/4/148/438ms）、G 3/3、I 5/5、J 1/1、E1/F1 抽查；test:direct 真跑 A0 + B 11/11 + H 6/6；47 tests = 21 pass / 26 fail——25 = 浏览器 spawn 基建红 + **k5 = t17 断言自身矛盾红**（见发现②）；**k7 产物级 ✗（idx=3）= 发现①**。
  - 🟠 **[交付缺口·高] ①产物未同步 t18**：工作树 index.html（85,488 B / SHA `27FAF0F5D65B6D50F75CA8A649318F43BBFFD66290D6D89DD95225FBF7E9F865`）为 conv 用户终端 build 的**t15 时点产物**——**不含 t18 BT 修复**（grep 产物无 `PN.BT`/`cx = 0; cy = 0;` 特征；行为证据：k7 产物级 idx=3 红 vs src 级 idx=1 绿）→ **产物与 src 不一致**——用户机 `npm run build && git diff --exit-code` 必非零；**处置：conv 在 t18 后重跑用户终端 build 并提交产物**（t19 验收方**未提交**该不一致产物——只提交文档）。
  - 🟡 **[测试断言缺陷·中] ②k5 断言（t17 同步版）自身矛盾**：`specBase('.env.local')` 经 `replace(/\.[^.]+$/,'')` 得 **`.env`**（非 `doc2md`）——t17 断言期望 `.env.local → 'doc2md'` 与规格函数实际计算结果不符（.env 段只去掉最后一段 `.local`，剩 `.env` 非空不触发兜底）→ **k5 恒红**。**.env.local 行为规格待定版**（选项 A：产品支持 ≥2 段点文件名全兜底（`.env.local → 'doc2md'`）；选项 B：规格改「去最后扩展名即可（.env.local → .env.md）」（改断言=改口径=拍板））——**拍板后 t17/t18 补修，断言口径以拍板为准**。
  - ℹ️ 用户机终验：**conv 重 build 提交产物 + k5 规格拍板后**：`npm install && npm run build && npm test` → 预期 77/77；真 PDF 人工核对（k7 + 6月2日实验.pdf 4 页）已在 src 级闭环。
- **2026-09-05 验收缺陷修复 t17（测试侧两件）**：① **k5 测试体同步**（t16 发现④）——产品 ui.js 42/58 行 t15 已实现 `|| 'doc2md'` 兜底，t14 断言体复刻旧实现 → 永红（测试脚本缺陷）；t17 断言改为**语义断言**（规格=兜底行为：base 非空且默认 'doc2md'、常规文件名不受影响——断言口径不变），k5 转 🟢 绿。② **k7 行序先红**（t16 发现③：`pdfPageRuns` 无 BT 分支——跨 BT 块 cy 累加未重置）——新增断言「标题行在前 3 行内」；t17 产物级实测 **🔴 红**（sample.pdf 标题 idx=3 排最后——t15 补产物（index.html 已为 t15 版）后断言捕获回归，修复方向=BT 重置 cx/cy）。**K 组状态登记**：K1-K4b/K5/K6 与 L1 = 🟢 绿（t15 修复 + t16 验收 + t17 产物级复核）；K7 = 🔴 红（先红，守护行序回归）。
  注：t17 提交（12e4ea2 后）的 index.html 变更（= t15 补产物）由并行会话提交，不属于本任务（t17 只改测试体/登记）。
- **2026-09-05 复审修复独立验收 t16（core-dev 独立复验；修验分离——只验收不修改）**：基线 `7da7d44`（t14 K/L 先红 + t15 修复 1.1-1.7）。**结论：t15 源码级修复 1.1-1.7 全部行为正确（K1-K4/L 验证通过、D 组 10/10 无回归——1.3 转义零影响既有快照）；但发现 2 个交付缺口 + 1 个质量回归缺陷 + 1 个测试体缺陷（均只报告未修改，处置待队长拍板）**。
  **实测**（src 原生 ESM 直载等价复验——**因 t15 未提交构建产物，页面产物为 t12 版**，见发现①）：
  - ✅ K 组（html2md 域）：k1 嵌套表格（外层 2 行 + 5 内容保留：`| 外层A | 外层B | / | --- | --- | / | 内1内2 | 外C |`）、k2 `0. 零\n1. 一`、k3 围栏 4（````）、k4a `[链接](https://a.com/p%28x%29)`、k4b `![图%5D片](https://a.com/a%28b%29.png)` — **全过**。
  - ✅ L 组：`缺 m:e 的 sSup：$^{n}$`——n 恰 1 次（base 不重复）✓。
  - ✅ **D 组 10/10 PASS**（1.3 转义对既有快照零影响——任务书重点核对达成）。
  - ✅ 真实文档复转（src/docx.js）：6月2日实验.docx 226ms 无 error（图抽 151,218B/alt=图片1/GFM 表格/4×H2）；**嵌套表格构造样例**（.tmp/nested-table-test.docx，docx 端到端）外层 2 行 + 7 令牌全保留（内层内容并入单元格文本，结构平铺——与 k1 口径一致）。
  - ✅ **PDF 粘连人工检查**：k6 断言成立（`Hello world` 恢复，135ms）→ **但人工检查发现行序回归**（见发现③：sample.pdf 输出 `Text layer only… / This is a desensitized… / Doc2md Sample PDF` — **标题倒序**；C 组 token 断言顺序无关 → 断言漏网，人工捕获）。
  - ✅ test:direct 真跑：A0 + B 11/11 + H 6/6 全绿；47 tests = 21 pass / 26 fail（25 = 浏览器 spawn 基建红 + **k5 = 测试体缺陷红**（见发现④）；零产品断言红）。
  - 🟠 **[交付缺口·高] ①t15 未提交 index.html 构建产物**——任务书「含用户终端 build 产物更新」未落地：仓库 = src(t15) + 产物(6c20862/t12)；K/L 的「转绿声明」在当前仓库产物上不成立（产品级 K/L 需补产物后生效；src 级已验证）。**②（附）本环境 build 仍不可验**（esbuild spawn EPERM——用户机 `npm run build && git diff --exit-code index.html` 兜底，前置 = 先补产物）。
  - 🔴 **[质量缺陷·高] ③PDF 行序回归**：`pdfPageRuns` 无 BT（textBegin, op 31）分支——跨 BT 块 cx/cy 不重置（TD 位移累加）→ 多文本块 PDF 行分组/排序错乱（sample.pdf 标题排最后）；k6 断言只查 `Hello world` 连续串、C 组只查 token → 均漏网。**修复方向**：BT(31) 分支重置 cx=0/cy=0（近似文本空间原点；ET 可忽略）——待队长拍板后 t15 补修。
  - 🟡 **[测试体缺陷·中] ④k5 断言**：t14 的 k5 在测试体内**复制实现语义**断言（`const impl = (name||'doc2md').replace(/\.[^.]+$/,'')` 无兜底版）——t15 只修了 ui.js 真代码（`|| 'doc2md'` 兜底已存在，grep 确认 42/58 行），测试体未同步 → **k5 永红**（断言语义条件「base 非空」未变——属「测试脚本自身缺陷可修」范畴：同步测试体复制代码或改 import 真函数；**不改断言口径**）。
  - 🟡 **[登记·低] 内层表格结构平铺**：嵌套表格单元格内容保留、结构丢失（v1 范围口径，复审 §1.1 只锁「不混入外层」——诚实登记）。
  - 🔴 **发现③ 对既有断言影响**：无（断言面全绿）；**对用户质量影响**：PDF 多块文档行序倒置（真实可见）。
  - 用户机终验（补产物后）：`npm install && npm run build && npm test` → **预期 70/70 需先解决 ④（k5 测试体）**；③（行序）若拍板修复则同版本一并验证（断言仍绿——行序不在断言面，靠人工/样例输出核对）。
- **2026-09-05 复审契约先红 t14（新增契约组 K/L）**：按第三方复审报告
  `docs/doc2md-第三方复审报告-2026-09-05.md` §1 加断言（拍板授权范围）。基线 `e1f7e70`/`6c20862`，
  宿主浏览器实测：**K 组 7 例 + L 组 1 例全部 🔴 红**（实证值见 §2 各表：K1 表格 4 行数据体错位、K2
  `1. 零` 改写、K3 围栏 3、K4a 裸括号、K4b 语法破损、K5 base 空、K6 `Helloworld` 粘连；L1 `$n^{n}$` 重复）。
  **PDF 粘连样例触发成功**（sample-spacing.pdf 大字间距位移——`Hello world` → `Helloworld`，无需真实 Word 导出 PDF）。
  转绿条件：实现按复审报告 §1.1-1.7 修复（嵌套表格 `:scope` 化、start NaN 判定、动态围栏、URL/alt 转义、
  base 兜底、PDF 字间距判断、OMML base 缺省处理）后本组无需修改自动转绿。
- **2026-09-05 防屎山收官回归验收 t13（core-dev 独立复验；修验分离——只验收不修改）**：基线 `70b8818`（t11 H2 白名单/配置假阳修复 + t12 src lint 真实错误清零）。**结论：H2 白名单版修复生效、lint 0 error 达成、t12 diff 语义等价（行为无变化）——全量回归 64/65 绿（另 1 项 = 浏览器组本环境不可跑，等价复验通过，用户机终验）**；发现 1 个交付缺口 + 2 个小项（均只报告未修改）。
  **实测结果**（宿主浏览器实测真实 index.html + test:direct）：
  - ✅ test:direct 真跑：A0 ✓ + B 11/11 ✓ + **H 组 6/6 全绿（t11 H2 白名单版生效**——`fetchable 外域 URL ⊆ 白名单`，`schemas.openxmlformats.org` 域名级放行；**t10 的 H2 阻塞已关闭**）。
  - ✅ 宿主浏览器等价复验：D 10/10 + E 4/4 + F 3/3 + C 6/6（1/1/38/6/182/450ms）+ G 3/3 + I 5/5 + J 1/1 + M1 近似（真实 UI 链路 303ms 命中）。
  - ✅ 真实文档复转：`6月2日实验.docx` → 221ms 无 error，图抽取 `assets/6月2日实验-1.jpg`（151,218 B）、alt=`图片 1`、GFM 表格、4×H2 标题完整（本文档无公式——公式由 J 样例覆盖）。
  - ✅ **bundle round-trip 再次 = true**（产物壳与 src/template.html 逐字节一致，40 次以上往返不漂移）。
  - ✅ **lint 0 error**（28 warn 全为复杂度类——t12 声称「23 warn」与实际 28 有小出入，登记；warn 不阻塞退出码，设计如此）。
  - ✅ **t12 diff 语义抽查**：死码删除（`INLINE_TRANSPARENT`——fragFor 统一「未知标签行内平铺」，路径不可达）+ 正则等价（sniff charset 线性化——**1 边缘差异**：第一个 `<meta>` 无 charset 时不再继续找后续 meta 标签；由 ② 兜底（替换字符 >30% → gb18030）保护，无断言风险）+ 空 catch 注释（`catch {}` 标准形）+ 三/嵌套条件扁平化 + `Promise.catch(()=>null)` 化（ocr 方向「更宽容」：失败继续尝试下一 cache key——旧行为整体 false，差异方向安全）+ `renderResult` 未用参数删除（app.js 调用同步）。**行为等价成立**。
  - 🟠 **[交付缺口·高] t12 未提交 index.html 构建产物**：当前仓库 = src(新 t12) + index.html（旧 eee7ca1 产物）——语义等价（diff 审查 + 断言保护）但**「产物=最新 src 构建」未达成**；**用户机 `npm run build && git diff --exit-code index.html` 必非零**（build 会更新 index.html）——t13 任务书第 2 项「构建一致性（用户机执行）」的前置条件被 t12 缺口破坏。**处置建议：t12 补产物提交（或队长拍板由实现方补交）后再做幂等终验**。另：**新产物行为未实证**（当前浏览器验证基于旧产物；新产物=旧产物行为等价（静态证明），用户机 build 后即闭环）。
  - 🟡 **[低] CODE-METRICS.md 未随 t12 更新**：decodeText 线性化后复杂度**上升**（cyc 14→32、cog 22→56——全库最高，metrics 复现 21 超限但名单数字/行号过时）；t12 非「减复杂度」而是「以复杂度换正则性能」——报告 §2 对比未补。
  - 🟡 **[登记·边缘差异×2]**：① sniff decodeText ①多 meta 标签（见上，②兜底）；② ocrAssetsWarm 更宽容（失败继续 next key）。
  - ℹ️ 待用户机终验项：C/M 完整断言（双端视口 390×844/isMobile）+ 构建幂等（需 t12 补产物后）。
  - 实测核验：index.html 80,840 B / SHA256 `5D6C148A21064B4E7C0B231EA333310386F3E0408E8EF82A34B4E4E6200BCC63`（= eee7ca1 产物，工作树干净）；test:direct 44 tests = 21 pass / 23 fail（23 全为浏览器 spawn 基建红，无断言红）。
  - **用户机终验预期**：补产物后 `npm install && npm run build && npm test` → **65/65**（当前缺产物状态跑 = 64/65 + build 后 index.html 工作树变更——不构成契约红但破坏幂等验收，先补产物）。
- **2026-09-05 防屎山独立验收 t10（core-dev 独立复验；修验分离——只验收不修改）**：基线 `eee7ca1`（t8 构建产物：src/ 10 模块拆分 + esbuild IIFE bundle 注入 index.html；src/ 自 a7b61b2 未变）。**结论：整体行为等价成立（重构无回归），但发现 1 个契约回归 + 3 个守门缺陷 + 2 个脚本过时——清单如下（均只报告未修改，处置待队长拍板）**。
  **实测结果**（宿主浏览器实测真实 index.html + test:direct）：
  - ✅ 全量回归**非 H2 部分全绿**：A0 + B 组 11/11（test:direct 真跑）+ D 10/10 + E 4/4 + F 3/3 + C 6/6（token/GFM/耗时 1/1/32/3/148/442ms/零外域/console0）+ G 3/3 + I 5/5 + J 1/1 + M1 近似（真实 UI 链路 309ms 命中；390×844/isMobile 无法宿主模拟，留用户机）+ H1/H3/H4/H5/H6 绿。
  - ✅ 真实文档复转：`6月2日实验.docx` → 219ms 无 error、图抽取 `assets/6月2日实验-1.jpg`（151,218 B）、alt=`图片 1`、GFM 表格/H2 标题完整。
  - ✅ PWA audit 46/48、OCR 复验 PASS（HELLO/DOC2MD/2026，93%，440ms）、构建护层 = round-trip 断言（产物 bundle 块替换回 MARKER 后与 src/template.html **逐字节相等**——壳零漂移成立）、bundle 10/10 模块标记齐、`__doc2md` 挂钩面与架构一致（6 符号）。
  - 🔴 **[契约回归·阻塞] H2 红**：eee7ca1 产物含 `http://schemas.openxmlformats.org/` 字面量——esbuild **常量折叠** `'http'+'://…'` 拆串（t6/t8 为满足 H2 在源码级拆串，折叠使产物级失守）；**t7 登记的「H 组 6/6 绿」基于重构前单体版，eee7ca1 后 H2 复红**。候选处置：① H2 白名单登记命名空间标识符（改断言=拍板）；② src 侧改运行时拼装（非折叠可逃，代码丑）；③ 其他——队长拍板。
  - 🟠 **[守门缺陷·高] lint 72 errors 未通过且无例外登记**：根因 = `eslint.config.js` globals 仅 `globals.node` **漏 `globals.browser`**（≈60 个 `window/document/… no-undef` 全为配置假阳性；src/ 是浏览器代码）；配置修复后仍有真实 error ≈12 个：`INLINE_TRANSPARENT` 未用（死代码，见下）、`catch(e)` 空块×6、`no-ignored-exceptions`×4（有意吞错、无登记）、`no-nested-conditional`×3、`no-unenclosed-multiline-block`×5（疑似 prettier 重排假阳性，待查）、`super-linear-regex`（sniff.js:37 回溯风险）、`renderResult(idx,total)` 未用参数。t9「守门生效」实际未达成（CI 必然红）。
  - 🟠 **[评审项·中] 模块行数超标**：html2md.js 245 行、docx.js 203 行（>200 行「无巨型模块」标准；t8 无例外声明——拆分粒度待拍板）。
  - 🟡 **[低] pwa-audit.mjs 过时**：2 失败（SW `addAll` 检查 vs 契约 H6 `Promise.allSettled`；SW 注册文本模式 vs bundle 排版）——脚本未随 t7/t8 更新，产品侧 H3-H6 全绿=策略正确。
  - 🟡 **[低] CODE-METRICS §5 认知偏差声明不符**：`ommlParts` 认知 metrics=44 vs sonarjs 官方=33（偏差 11 分，非 §5 声称 1-2 分；**圈复杂度列双侧（metrics↔eslint）逐一相等=真实可信**，认知列为近似偏大参考）。
  - 🟡 **[低] 死代码**：src/html2md.js `INLINE_TRANSPARENT` 未使用（bundle 中被 tree-shake，产物零残留）。
  - ℹ️ **[已知限制] 构建幂等本环境不可复验**：esbuild service spawn EPERM（尝试 node 直跑 + 一次性升权重试被用户拒绝——不再重试）。幂等/新鲜度最终验收命令（用户机）：`npm run build && git diff --exit-code index.html`。
  - 实测核验：index.html 80,840 B / SHA256 `5D6C148A21064B4E7C0B231EA333310386F3E0408E8EF82A34B4E4E6200BCC63`（= 提交 eee7ca1 工作树干净）；test:direct 44 tests（19 pass / 25 fail，fail 24 项=浏览器 spawn 基建红 + H2 1 项=上述契约回归）。
  - **用户机终验预期修正**：`npm install && npm run build && npm test` 预期非 65/65——**H2 必红**（产物字面量收缩静态命中）；修复/拍板 H2 后可报 65/65。其余 64 项断言均绿（C/M 双端在用户机可跑）。
  - 处置建议（待队长拍板，本验收方不改）：H2 走白名单登记（命名空间标识符非网络 URL，语义与 H2 红线「零外发」一致）；lint 修 globals.browser + 真实小项修/登记；模块行数/认知声明/pwa-audit 更新放文档任务或 P2。
- **2026-09-05 P1 修复后独立验收 t7（修验分离）**：conv-dev(t5) `5707557`（corePath 同源/SW v4 分段缓存/PDF 逐页 OCR+进度/GBK 回退/xlsx truncated，仅 index.html+sw.js）+ core-dev(t6) `413dcbc`（docx 图片抽取/alt 口径/OMML→LaTeX + fflate 0.7.5 内联，仅 index.html）。
  diff 审查：tests/vendor 零误动；t4 断言未被实现方修改（t5/t6 文件清单仅 index.html/sw.js）；实现方在 t6 以 `'http'+'://schemas…'` 拆串保留命名空间字符串，H2（零 http(s) 字面量）不受 fflate 内联影响——grep 实测 index.html 零 `https?://`。
  qa-dev 独立复验（宿主浏览器实测真实页面，非静态推断）：**D 10/10、E 4/4、F 3/3、G 3/3、H 组 6/6（H1-H2 红→绿 + t7 新增 H3-H6 SW PRECACHE 断言全绿）、I 5/5、J 1/1 全绿**；A0/B 组 12 项子断言绿；**C/M 组沙箱受限（无法 spawn 浏览器）以用户机为准**——上轮用户机已 47/47 全绿（e5380ca），本轮 65 项断言（含 C/M 双端）用户机终验命令：`npm install && node node_modules/@playwright/test/cli.js install chromium && npm test`。
  真实文档复验：① `6月2日实验.docx`（与桌面原件 SHA `FED30AF8…` 一致）→ 转换成功无 error（200.6ms，backend=mammoth），**图片抽取** `assets/6月2日实验-1.jpg`（151,218 B，meta.assets），**alt = `图片 1`**（docPr 名去扩展名——不再有「图片包含 室内…AI 生成」），GFM 表格 11 行/标题/加粗完整；② real-multisheet.xlsx → `meta.truncated=true` + 「已读取前 5 个 sheet 共 10 行…另有 1 个 sheet 未读取」+ 恰 5 个 Sheet 分区；③ GBK 文本 '中文测试' → decodeText/convert 均命中；④ sample-math.docx（OMML x²）→ `公式样例：$x^2$`。
  OCR/PDF 路径：sample.pdf 走文本层（146.7ms、pdfjs、token 命中，无 OCR warning）；sample.png OCR 回归 PASS（corePath 同源化后 389.7ms、HELLO/DOC2MD/2026 全中）；**逐页判定插桩实证**（运行时 setStatus 观察，不落盘）：空白单页 PDF → `OCR 第 1/1 页…`+`完成`；混合双页（第 1 页文本层 + 第 2 页空白）→ 第 1 页直接文本层 + 第 2 页 `OCR 第 2/2 页…`（评审报告 §2.3 修复达成）。
  实测核验：index.html 87,020 B / SHA256 `64164118…`、sw.js 3,492 B / SHA256 `409A486D…`（= 提交 413dcbc，工作树 t7 前干净）；SW v4 注册成功（controller=sw.js）。
  登记：§2 各表状态红→绿 + §7 本条；DEV-NOTES 2026-09-05 P1 修复与独立验收。
- **2026-09-05 契约先红 t4（新增契约组 F/G/H/I/J）**：P1 二批五组断言全部登记（断言语义见 §2 各表；
  样例见 §3「P1 契约组样例」）。基线 a61f9c3 宿主浏览器实测：**12 红 + 2 绿**——F1-F3 / G1-G3 / H1-H2 / I1 / I3 / I4 / J1 = 🔴 红
  （与 RELEASE.md P1 二批、审查报告 §1.4/§1.5/§2.1/§2.4/backlog LaTeX 一致）；
  **I2 / I5 = 🟢 绿**（当前实现把全部图片内嵌为 data URI ≥1 → I2 恰好满足；样例无 alt → alt 断言恰好满足——
  如实登记，不强行造红）。转绿条件：实现按 P1 二批修复 GBK 兜底解码（§1.4）、xlsx 截断同步 meta+文案+
  **另行解决 bundle 无 readSheetNames 导出的问题**、corePath 同源化（§2.1）、图片阈值抽取+meta.assets+
  alt 口径（§2.4）、OMML→LaTeX 后，本组无需修改自动转绿。实现注意（t4 验收时实测发现）：当前
  xlsx 路径因 bundle 缺 readSheetNames 实际只读 1 个 sheet——与 sample.xlsx 以往断言不冲突，但
  多 sheet 功能整体未生效，修复 G 组时一并处理。
- **2026-09-05 修复后独立验收（修验分离）**：conv-dev `c24f8ab`（P0 三件：行内空格注入/结构丢失/sniff 兜底+二进制启发式，仅动 index.html 的 htmlToMarkdown/sniff 及其两个调用点；diff 核验：tests/vendor/ 零改动，磁盘 index.html 39,401 B / SHA256 `A4976017F6E3C8B85FC6C90D7120C076A9B7FA10295D4ABB1EBEB7BE3267618A` = 提交 blob `301886f`）。
  qa-dev 独立复验（宿主浏览器实测，非静态推断）：**契约组 D 10/10 绿**、**契约组 E 4/4 绿**（E1/E2 红→绿，E3/E4 保持绿）；A0/B 组 12 项子断言全绿；C 组近似的宿主浏览器复验 6/6（令牌全命中、零外发、耗时 0.6/0.6/16.6/2.9/137.7/389.6ms，OCR 冷启动按 T-1 口径豁免；**console.capture 与 390×844/isMobile/hasTouch 无法在宿主浏览器精确模拟——C/M 组完整断言以用户机为准**）；真实文档复验：codex §1.1 四用例输出干净 ✓（=D1），real-tables.docx → 干净 2×2 GFM 表格（无 warnings），sample.html → 标题/中文段落/GFM 表格/图片引用完整，`6月2日实验.docx`（182,306 B，与桌面原件 SHA `FED30AF8…` 一致）→ 转换成功无 error、171ms、中文无乱码、6 标题 + 2 列 11 行表格（图片 data URI 内嵌与审查报告 §2.4 登记的既有行为一致，非本次回归）。登记于 DEV-NOTES 2026-09-05。
- **t12 验收时点（2026-09-04，修复前记录）**：A0 绿；B 组全绿（B0 + B1×6 + B2 + B3×3 = 11 项子断言）；C/M 组**仍红，唯一原因=本工作区沙箱禁止浏览器进程 spawn**（playwright chromium
  安装器 `child_process.fork` EPERM、系统 Edge/Chrome executablePath EPERM、node --test 子进程隔离 EPERM——同一根因，已穷尽无解路径；见第 5 节）。
  **实现侧已就绪**（B 线 6198e24/757a961）：五类转换器齐备（text/html、docx=T-5 表格路径、pdf=pdfjs+OCR 降级、xlsx、image=tesseract LSTM 量化 + T-1 预热 load+300ms）；
  `__doc2md` 挂钩与契约一致。**image 样例**：用户拍板（DD-10）真实字体 Arial 重渲染（7982 B），**离线 OCR 实证 PASS（HELLO/DOC2MD/2026 全命中，置信度 93%，npm run verify:ocr）**——
  image 的 C1 令牌断言风险已闭环（浏览器端最终复验仍待有浏览器环境）。
- **转绿路径（唯一剩余步骤）**：在**可启动浏览器的环境**（用户终端/正常 CI）执行
  `npm install && node node_modules/@playwright/test/cli.js install chromium && npm test`（或 `npm run test:direct`）——
  预期：text-txt/text-html/docx/xlsx/pdf/image 全部转绿（image 令牌已离线 OCR 实证命中，DD-10；docx C6 已按 T-5 路径实现）。
- **宿主浏览器独立验收（2026-09-04，DSH 宿主浏览器实测，详见 design-decisions.md 附录）**：C1-C5 全部通过（6 类样例令牌全命中、转换期 console 零错误、resource 零外发、无 error、耗时 1/2/27/3/164/104ms 全 <500ms）、C6 ✓（docx 输出标准 GFM 表格 `| --- |` 分隔行）、M 组 UI 链路 0ms 渲染命中（DD-11 修复后）；**手机视口（390×844/isMobile/hasTouch）与 Playwright 完整版断言仍待适格环境终验**（宿主浏览器为桌面视口，无法模拟）。
- **未跑到的断言**（本时点无法执行，非跳过）：C1-C5+C6、M1-M2 的真实断言体（浏览器可用后即真实运行）。
- **不予放宽**：若 OCR 冷启动或真实 PDF 中文样例导致个别断言长期红 → 走拍板点 T-1/T-2，先拍板后改契约（改断言 = 改口径）。
- **2026-09-05 契约先红 t1（新增契约组 D/E）**：新增 D（htmlToMarkdown 精确快照 10 例）、E（sniff 快照 4 例），
  基线 c8d42ad 实测：D1×4 / D2×6 / E1 / E2 = 🔴 红（与 Codex 审查报告 §1.1–1.3 实测一致）；E3 / E4 = 🟢 绿
  （现有实现已识别普通 zip 魔数与空文件——如实登记，不强行造红）。转绿条件：实现按审查报告修复 §1.1（行内空格注入）、
  §1.2（列表/表格/引用/锚点结构丢失）、§1.3（PDF 兜底搜索 + 未知二进制启发式）后，本组无需修改自动转绿。

### 契约组 Y（2026-09-18 新增）—— **2026-09-19 转绿**，红绿如实

- **2026-09-19（卡 002）**：**Y1 🟢**（小档沿用原基线、实测不变；**大档重冻**，理由见 §2 的「口径变更登记」）· **Y2 🟢**（`802,816 B` ≤ 8 MB、两档差 **0%**）· **Y3 🟢**（浏览器 **441–535 ms** ≪ 5 s；旧值 55–99 s）· **Y4** = 已并入 **Linux 独立验收单**（做法见下）。
- **实现口径**：**够 `XLSX_ROW_LIMIT`(1000) 行即停**（工作表 XML 逐块解压、边解边停）+ `sharedStrings` **只解到被引用的 `maxS`**；`meta.scan = { bytes, rows }` **只进 meta**，**绝不写进用户下载的 `.md`**（2026-09-18 用户拍板 ④）。
- **Y4 负对照做法（写死，供 Linux 侧复跑）**：`git checkout ed183ab -- src index.html`（= 本批前的实现与产物）⇒ 复跑组 Y：**Y2 必红**（无 `meta.scan`）· **Y3 必红**（55–99 s）· **大档 Y1 也会红**（回库路径 ⇒ 变回旧库路径字节，正好反证「重冻后的基线 = 快路径产物」）；随后 `git checkout HEAD -- src index.html` **完整还原**并复跑确认回到本节基线与 `0 fail`。
- ⚠️ **本组在 CI 上整体跳过**（夹具不入库）⇒ **不要用 CI 绿灯推断 Y2/Y3 已达标**；判定必须在**有夹具的机器**上跑。两个口径（2026-09-20 卡 007 后）：**本机带夹具 = `297 / 295 pass / 0 fail / 2 skip`** vs **CI 干净检出 = `294 / 291 / 0 / 3`**（见 `docs/BASELINE.json`）。

### 契约组 UI-B — 卡 070 行为门禁（2026-11-22 用户指令补；行为级，不只看 DOM 几何）

> 背景：卡 070 对抗复验发现「五项数值门禁全过，但手势/动效/触控有可复现违约」；移除实现后全量 413 仍绿（复验 guard-mutation 实测）。本组把用户可见行为锁成断言，并配红例。
> 实现：`tests/ui-behavior.test.mjs`；红例：`tests/ui-behavior.redcheck.mjs`（当前产物 14/14 绿；`7079933:index.html` 复跑 UI-B1…UI-B10 必红；第二轮候选 `2348c8c:index.html` 精确复现 UI-B1/B3/B4/B8 四条新覆盖。UI-B11…UI-B13 为预防性守卫）。
> **契约数唯一登记 = `docs/BASELINE.json`**（本组补入后本机 427/425/0/2；CI 口径按固定映射 424/421/0/3，待 CI 对账）。

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| UI-B1 | R2 方向锁：原负例（横移 16→纵移 290）+ 近对角（150×166）+ 独立 UP 坐标（最后 MOVE 横位、UP 已回起点附近） | 原负例/近对角 active=settings、scrollY>100、0 个 prevented；独立 UP 后 active=convert | 🟢 绿（7079933 红；2348c8c 红：近对角 scroll=0 / UP 误切） |
| UI-B2 | R2 停住 950ms 后松手：不得按停住前的旧速度切页 | active 仍为 convert | 🟢 绿（旧产物红：files） |
| UI-B3 | R2 跨输入：横滑后分别用触摸 / 鼠标 / Enter 激活设置，点击不得被吞 | 三种输入均 click trusted、prevented=false、active=settings | 🟢 绿（2348c8c 红：鼠标/Enter click 被 preventDefault） |
| UI-B4 | R3 胶囊 5–15% 过冲 + 280ms 过渡：点击 / 短滑 / 长滑 210px | 曲线 y 峰值 5–15%、duration=0.28s、三种实测过冲 >0 且 ≤15%；长滑按住时必须越过目标 | 🟢 绿（7079933 红；2348c8c 红：长滑 peak=end） |
| UI-B5 | DD-21 90/210 fade-through 可见 | 切换当帧旧层 opacity>0.9、新层<0.5；旧层最低<0.2 后隐藏；新层落定≈1 | 🟢 绿（旧产物红：当帧旧层=0） |
| UI-B6 | R4 CTA 和查看模式按钮有涟漪，Tab 无涟漪。结束后还原内联样式。 | CTA 时长∈[200,400]，模式按钮按下有 1 条，结束后 0 条且 overflow/position 为空 | 🟢 绿 |
| UI-B7 | R4 连按两条涟漪后宿主样式还原；运行中开 reduced-motion 立即收掉 | 结束后 0 条、overflow/position 为空；emulateMedia 后 80ms 内 0 条 | 🟢 绿（旧产物红：连按后 overflow=hidden 残留；运行中降级不生效） |
| UI-B8 | R5 结果列表 100 条转换记录整批 ≤400ms + 两批独立（间隔 450ms） | 100 条 animationstart/end；首帧→末帧 ≤400ms；相邻 ≤50ms；第二批 4/4 有自己的入场类/开始/结束 | 🟢 绿（2348c8c 红：第二批 0 行入场） |
| UI-B9 | R5 文件行首次进入有错峰，按记录 id 只播一次 | 首次 4 行全部入场且整批 ≤400ms；再次进页不重播 | 🟢 绿（旧产物红：首进 0 行入场） |
| UI-B10 | R6 三视口 × 双主题：触控 ≥44、无横向溢出、字号 ≥11 | 每个状态的 `small=[]`、scrollWidth≤clientWidth、minText≥11 | 🟢 绿（旧产物红：深色开关 46×28 等） |
| UI-B11 | R1 状态栏桥桩双向：浅色发 LIGHT、深色发 DARK | 同一主题下所有 setStyle 读数一致 | 🟢 绿（预防性守卫；旧产物也满足） |
| UI-B12 | R6 reduced-motion 下 R3/R4/R5 全瞬时 | 胶囊 transition=1e-05s、无涟漪、结果/文件行无 row-enter | 🟢 绿（预防性守卫） |
| UI-B13 | R2 手势范围：搜索框文本选择不被劫持；预览层内纵滚可用、横滑不切页 | 选择 [6,19] 保持；viewerY>100；active 仍 convert | 🟢 绿（预防性守卫） |

**红例实测（2026-11-22）**：`node tests/ui-behavior.redcheck.mjs` → 当前产物 **14/14 绿**；`7079933:index.html` → **UI-B1…UI-B10 全红**（11 fail 含组壳）；`2348c8c:index.html` → **精确 UI-B1/B3/B4/B8 红、其余 10 绿**（第二轮报告的 D1/D2/D3/D4/D5 全被抓住）。证据 `.私档/卡/070/返修/ui-behavior-redcheck-r3.log`。这一组证明「把实现删回旧版/退回上一轮候选，门禁会红」，不是只测 DOM 的假绿。
## 8. 精确输出快照清单（契约组 D/E；2026-09-05 契约先红 t1 登记）

> **快照 = 规格**：下列期望输出与 `tests/contract_v1.test.mjs` 的断言一一对应（D/E 组逐字符/逐字段相等）；
> 修改任何期望值 = 改口径 = 拍板（红线 #3），实现方不得单边改测试。
> 来源：`docs/doc2md-代码审查报告-2026-09-05.md` §1.1 / §1.2 / §1.3（P0 回归用例）+ §3.5（精确快照建议——
> 报告建议「快照文件进 tests/data/ 字节锁」；本线改为**期望字符串内联在断言中**，理由：快照即断言本身，
> 与 B 组字节锁流程解耦，改动面最小（只加断言与文档）。
> 基线（登记时实测）：`c8d42ad`（工作树干净）。红绿：D1×4/D2×6/E1/E2 = 🔴；E3/E4 = 🟢。

### D1 — 行内拼接（审查报告 §1.1；4 例）

| 编号 | 输入 HTML | 期望输出 | 要点 |
|---|---|---|---|
| d1-1 | `<p>Hello <b>world</b>.</p>` | `Hello **world**.` | ASCII 句点前不加空格 |
| d1-2 | `<p>这是<b>重点</b>内容。</p>` | `这是**重点**内容。` | CJK 相邻标记不补空格（不得出「重 点」） |
| d1-3 | `<p>The <em>quick</em> brown fox <code>jumps</code>.</p>` | ``The *quick* brown fox `jumps`.`` | 反引号原样；句点前不加空格 |
| d1-4 | `<p>第<b>一</b>章 概述</p>` | `第**一**章 概述` | 原文空格（章 概述）保留 |
| d1-5 | `<p>foo<span>bar</span>baz</p>` | `foobarbaz` | **第六轮 §1.2（t13 新增·先红）**：行内 span 拆分拉丁词——「前后可见字符均 [A-Za-z0-9] 就补空格」凭空造空格；原文无空格保持贴靠 |
| d1-6 | `<p>IP<sub>v6</sub>地址</p>` | `IPv6地址` | **第六轮 §1.2（t13 新增·先红）**：行内 sub 拆词同根因（`IP v6地址` → 应为 `IPv6地址`） |

### D2 — 结构（审查报告 §1.2；6 例）

| 编号 | 输入 HTML | 期望输出 | 要点 |
|---|---|---|---|
| d2-1 | `<ol><li>one<ol><li>1.1</li><li>1.2</li></ol></li><li>two</li></ol>` | 见下方代码块 | 子项递归缩进；OL 序号递增 |
| d2-2 | `<ul><li><b>加粗项</b> 与链接 <a href="https://x">链接</a></li></ul>` | `- **加粗项** 与链接 [链接](https://x)` | li 内行内格式保留 |
| d2-3 | `<table><tr><th>列A</th><th>列B</th></tr><tr><td><b>重点</b> A<br>B</td><td>C</td></tr></table>` | 见下方代码块 | 单元格 `<b>` 保留；`<br>`→空格（报告 §1.2 建议 #2） |
| d2-4 | `<blockquote><p>第一段</p><p>第二段</p></blockquote>` | 见下方代码块 | 多段逐行 `> `；段间空行以 `>` 标记 |
| d2-5 | `<a href="https://x/y.png"><img src="z.png" alt="图"></a>` | `[![图](z.png)](https://x/y.png)` | 锚包图片（报告 §1.2 建议 #4） |
| d2-6 | `<h1>A<br>B</h1>` | `# A<br>B` | 标题内 `<br>` 保留为字面 `<br>`（GFM 渲染为标题内换行；报告 §1.2 建议 #5） |
| d2-7 | `<ul><li><p>para one</p><p>para two</p></li></ul>` | 见下方代码块 | **第六轮 §1.3（t13 新增·先红）**：列表项内多块级段落（P）——首行 marker + 段间空行 + 续行缩进（CommonMark 列表续行；当前合并为 `- para one para two`） |
| d2-8 | `<ul><li><div>d1</div><div>d2</div></li></ul>` | 见下方代码块 | **第六轮 §1.3（t13 新增·先红）**：块级 DIV 同理 |
| d2-9 | `<pre>line1\n\n\n\nline2</pre>` | 见下方代码块 | **第六轮 §1.4（t13 新增·先红）**：PRE 内连续空行保留（3 空行）——末尾全局 `\n{3,}` 归一化未保护围栏内（当前压缩为 1 空行） |

d2-1 期望输出（逐字符）：

```
1. one
   1. 1.1
   2. 1.2
2. two
```

d2-3 期望输出（逐字符）：

```
| 列A | 列B |
| --- | --- |
| **重点** A B | C |
```

d2-4 期望输出（逐字符）：

```
> 第一段
>
> 第二段
```

d2-7 期望输出（逐字符）：

```
- para one

  para two
```

d2-8 期望输出（逐字符）：

```
- d1

  d2
```

d2-9 期望输出（逐字符）：

```
```
line1



line2
```
```

### E — sniff（审查报告 §1.3；4 例）

| 编号 | 输入字节 | 期望 | 要点 |
|---|---|---|---|
| e1 | `junk:%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\ntrailer\n<< /Root 1 0 R >>\nstartxref\n0\n%%EOF\n`（UTF-8） | `{ type: 'pdf' }` | **2026-09-14 输入升级（用户拍板）**：原 `junk:%PDF-1.4\n`（无 obj/%%EOF）= 批 3 B2 要修的「裸 %PDF 字样」形态；现为「垃圾前缀 + 真实 PDF 结构」——要点 = 前 1024 内搜首个 `%PDF`（architecture §3 兜底）**且**头部 64KB 内有 `obj`/`%%EOF`；口径分工见组 V V2-1 / V2-2 |
| e2 | `4D 5A 90 00 03 00 00 00 04 00 00 00 FF FF`（MZ 魔数 + NUL/控制字节） | `{ type: 'unknown', detail: 'binary' }` | exe 改装回 text = 乱码「成功」——二进制启发式后判 unknown（detail 建议 `binary`） |
| e3 | `50 4B 03 04 14 00 …`（PK 魔数，无 word//xl//ppt/） | type ∈ { `zip`, `unknown` } | 不得判回 `text`；具体定版（zip vs unknown）待实现拍板后回填本表 |
| e4 | （0 字节） | `{ type: 'unknown', detail: 'empty' }` | 空文件（architecture §3：提示「文件为空」） |

> **口径说明（登记时定稿，归属 §6 拍板点之外的细则）**：
> 1. **嵌套缩进宽度**（d2-1）：每层缩进 = 父级标记宽度（`1. `=3 空格、`- `=2 空格）——CommonMark 嵌套列表最小缩进规则，GFM 渲染一致；深层混合列表若实现需要不同规则 → 走拍板。
> 2. **单元格 `<br>`**（d2-3）：按空格处理（审查报告 §1.2 建议 #2），快照即「`**重点** A B`」。
> 3. **引用段间空行**（d2-4）：以裸 `>` 行标记（单一引用块内多段落，「逐行 `> `」口径）。
> 4. **标题 `<br>`**（d2-6）：字面 `<br>` 保留（GFM 在标题内渲染为换行，语义等价「软换行保留」）。
> 5. **E3 的 zip/unknown 定版**：本表允许两者（核心断言 = 不得判回 text）；实现定版后回填精确期望。
> 以上任何调整均须先拍板（改断言 = 改口径），不得单边修改。

### 契约组 T45 — 文本通道三处更正（`A.3` PDF 非 BMP · `A.4` xlsx `<rPh>` 注音 · `A7.4` OLE2 分型）（卡 045 · 2026-10-06 契约先红 → 同批后绿）

> **登记口径（卡 046 补登记）**：本节**只登记【已完成】的口径与断言**（先红证据 = 真浏览器探针产物原文，落在非公开面 `.私档/卡/c045/证据/probe-before.json`；后绿 = 同目录 `probe-after.json`）。⚠️ **红绿如实**：三条缺陷在卡 045 之前**是红**（实测产物原文见下表「先红实测」列），卡 045 修复后**全绿**。

**样例（8 件，均入 `tests/data/` 且被 `manifest.json` 字节锁）**：

- **合成**（`tests/gen-samples.mjs` 的 `buildOle2()`；最小 CFB v3 = 512 B 头 + FAT + 目录扇区，共 **1536 B**；文件名**中性 `.dat`** ⇒ 专证「**分型由内容定、不看扩展名**」）：`ole2-word.dat` · `ole2-excel.dat` · `ole2-ppt.dat` · `ole2-encrypted.dat`（目录项放真实流名，UTF-16LE 交错形态）。
- **外部先红件**（手机侧确定性生成；**只锁不生成**，人工复制入库，同 `real-cid-paper.pdf` 先例）：`sample-nonbmp-u20000.pdf`（1491 B）· `sample-nonbmp-tounicode.pdf`（1079 B）· `sample-nonbmp-type0.pdf`（1517 B）· `sample-rph-ruby.xlsx`（2031 B）。

**断言语义（宽松处注明 —— 照组 O 的写法）**：`T45-*` 只锁**用户可见产物**（markdown 正文里的码点、文案关键词）与**公开返回字段**（`meta.ole2Subtype` 的取值），**不绑定实现位置**（`goodCharCount` / `skipRPhBlock` / `ole2SubtypeOf` 均可改名换形）；`T45-5` 的 `type` 只要求**落在 `E5` 允许集合内**（`allowedTypes`，⛔ 不做 deepEqual）—— 加子字段**不得越出集合**。

| 编号 | 守什么（一句话） | 标准 | 状态（含先红实测） |
|---|---|---|---|
| **T45（组壳）** | 本组全部子测试在**同一浏览器会话**内跑完（真 chromium/edge + `window.__doc2md.convert`） | 组壳 | 🟢 绿（10 条含组壳） |
| T45-1 | `A.3`：V1（`sample-nonbmp-u20000.pdf`）产物含 **U+20000（`𠀀`）** 且 BMP 对照「中」完好，⛔ 不得降级成 `?` | includes ×2 + notIncludes | 🟢 绿（**先红**：产物 = 单个 ASCII `n` —— 真因 = 质量门 → OCR **无条件顶掉文本层**） |
| T45-2 | `A.3`：V2（ToUnicode 路径）产物含 **U+20000 与 emoji U+1F600** | includes ×2 | 🟢 绿（**先红**：产物缺 `𠀀`） |
| T45-3 | `A.3`：V3（pdfjs 自身给孤立代理项）**不要求还原**，但必须**不静默**（`warnings` 非空） | 计数 | 🟢 绿（**先红**：覆盖式替换且**零提示**） |
| T45-4 | `A.4`：`<rPh>`（注音）**不进正文**（无 `かんじ`/`とう`/`きょう`、无「漢字かんじ」式拼接），**对照行与锚行必须在** | notIncludes ×N + includes ×2 | 🟢 绿（**先红**：产物 = `漢字かんじ`、`東とう京きょう`） |
| T45-5（×4 子测试） | `A7.4`：四件 OLE2 合成件分别判 `meta.ole2Subtype` = `word` / `excel` / `ppt` / `encrypted`；文案含对应扩展名（`.docx` / `.xlsx` / `.pptx`）；且 **`type` 不越出 `E5` 允许集合** | equal ×4 + includes + allowedTypes | 🟢 绿（**先红**：一律 `{type:'doc'}`、**无分型字段**） |
| T45-6 | `A6` 回归：合成件（**无流名**）⇒ `ole2Subtype='unknown'` ⇒ **通用文案一字不退**（`O2`/`O3` 冻结口径在上） | includes ×2 | 🟢 绿 |

#### 字段登记：`meta.ole2Subtype`（`A7.4` 新增 · 2026-10-06 卡 045 落地 · 卡 046 入册）

| 项 | 口径 |
|---|---|
| 字段名 | **`meta.ole2Subtype`** —— 只在 **OLE2 命中**时出现（`sniff` 返回 `{ type: 'doc', ole2Subtype }`；`convert` 把它放进 `meta`） |
| **取值（5 个，列全）** | **`word`** · **`excel`** · **`ppt`** · **`encrypted`** · **`unknown`** |
| 判据 | CFB **目录项流名**（UTF-16LE 交错形态 `W\0o\0r\0d…` 或 ASCII 形态），在**前 64 KB** 内匹配 |
| ⭐ **`type` 不变** | **`type` 仍为 `doc`** —— ⛔ **不动 `E5` 允许集合**（`unknown` / `doc` / `ole2`）。本字段是**子类型补充**，⛔ **不是新类型名** |
| 文案口径 | **基础句一字不改**（`O2`/`O3` 的**冻结文案**在它之上）+ 按子类型**追加**一句扩展名指引；`unknown` ⇒ **不追加**（合成件走这条） |
| 判据边界 | `T45-5` 锁「取值 + 扩展名关键词 + 不越集合」；⛔ **不锁文案全文**、⛔ 不锁实现位置（实现表可增删条目；⚠️ **取值集合变更 = 改口径 ⇒ 须拍板**） |
| 已知限制（如实登记） | `headAscii` 只取**前 64 KB** ⇒ 目录项落在 64 KB 之后的**超大 OLE2 件**会判 `unknown`（真实 Office 件目录项通常在头部；**未做大件实测**） |

### 卡 080 搜索页

转换页和文件页共用一个全屏搜索及返回层。转换页查当前结果，文件页查历史记录。转换页只有成功行参与全选。

| 编号 | 断言 |
|---|---|
| 080-1 | 文件页入口打开覆盖视口与 Tab 的搜索页，输入框聚焦。快速连点只打开一次。触屏和 Android 返回结束焦点，键盘关闭回焦入口。 |
| 080-2 | 按文件名即时过滤，覆盖大小写、中文、清除、无匹配空态与计数。 |
| 080-3 | Markdown 进入查看器，返回搜索页保留查询词，历史刷新后也回焦结果。ZIP 走系统打开。搜索关闭后依次退到文件页及转换根层。 无焦点激活结果后，退出搜索使未完成的原生读取失效。 |
| 080-4 | 合成 201 条历史，仅渲染保留的 200 条，空词和纯空格的计数与列表一致。 |

### 卡 080 查看器与结果菜单

| 编号 | 断言 |
|---|---|
| 080-5 | 深浅两主题中，「预览 / 原文」等宽并排，点击直接切换模式。选中样式与 `aria-pressed` 同步。 |
| 080-6 | 浅色短文及长文的预览、原文纸页外框高度差均不超过 2 CSS px。 |
| 080-7 | 暗色结果菜单计算背景为不透明实色，浅色保持原计算背景。 |

### 卡 087 UI 审评修复

参照系 360×800 CSS px，覆盖 P0 保存提示与避让、P1 九项与 P2 八项可测修复；不改既有条目断言语义（`081-8` 图标 + 浮层与 `Z10-6d` `support:false` 禁用态保持不变）。

| 编号 | 断言 |
|---|---|
| 087-A1 | 保存回执可见（`opacity > 0`、非空矩形）且完全落在 360×800 视口内。 |
| 087-A2 | toast 矩形与可见 `.navbar` / `#dropzone` / `#batchBar` 两两不相交，且距视口上下边 ≥8 px。 |
| 087-A3 | Android 原生 `saveText` 通过 `resolveUniqueDownloadName` 在扩展名前预查命名，并保留 `queryDisplayName(target)` 回查与 F7 失败清理路径。 |
| 087-A4 | 结果页隐私脚注（`#resultsFoot`）与所有结果卡在顶滚/底滚下均不相交。 |
| 087-A5 | 结果卡行内复制有可见回执；打开阅读器不残留上一页状态；阅读器复制不再写 `#mdViewerStatus`，保留 `081-8` 图标态与浮层。 |
| 087-A6 | 受控 5 文件转换过程中，任意采样点「已完成数」== 可见结果卡数，且状态行剩余数递减。 |
| 087-A7 | 选择态下 `#batchBar` 顶替底栏（`.navbar` 隐藏），底栏合计占高 ≤ 20% × `innerHeight`（浅/深两色），退选后 `.navbar` 恢复可见。 |
| 087-A8 | 结果卡菜单有分组分隔、「移除」独立危险色、菜单项触控 ≥44×44、展开不遮挡所属卡片警告条。（⚠️ 卡 090 断言过户：菜单由行内 `.row-menu` 迁至全局单例 `#actionSheet .sheet-panel`，44×44 / 分组分隔 / 危险色 / 不遮警告四条断言原封保留） |
| 087-A9 | 深/浅两主题阅读器正文左距、H1 左距与高度差 ≤1 px，H1 底线宽度一致。 |
| 087-A10 | 深色批量条实底（`alpha === 1`）、深色结果卡保留 `.64` 半透明以透出猎户座星图（且无 `backdrop-filter`）；深色选中态与未选中态有可测差异且边框对比度 ≥3:1。（⚠️ 2026-12-07 拍板：升级版方案 A 取代 087-A10b，深色结果卡透明度断言由 `≤0.64` 变更为近不透明 `≥0.94`，其余批量条实底 / 无 `backdrop-filter` / 选中边框对比度 ≥3:1 不变） |
| 087-A11 | P2 八项可测：toast 非 `break-all` · 深色 toast 与底栏对比 ≥3:1 · 搜索页/阅读器顶栏零色缝 · 全选框与卡片复选框横向差 ≤1 px · 搜索命中 `<mark>` 可见高亮 · 浅色格式行与失效行对比度 ≥4.5:1 · 失效行无可见分享按钮 · 空态说明不截断。 |

### 卡 088 质感地基与 Token 统一

参照系 360×800 CSS px，覆盖 `B111`（emoji→内联 SVG · 圆角/按钮高度收敛 · 分段控件统一）、`B110`（深色主 CTA 渐变收敛且不动 `--primary` 纯色语义）与 `B082`（复选框 / UA 控件 `color-scheme` 跟随）；同步过户 `Z7`（L7296 `18px→16px`）、`Z10`（L8786 `14px→16px`）与 `Z10-12`（L8971 去 `✅` 后防静默正则），保留全部 44px 触控与 `080`/`081`/`087` 几何断言。

| 编号 | 断言 |
|---|---|
| 088-A0 | 保护区：猎户座星图三 token（`--line-opacity: .127` / `--star-opacity: .53` / `--node-size: 1.9px`）与 `#dropzone` 拇指区锚点保持基线不变（含负例）。 |
| 088-A1 | `src/template.html` 与 `src/ui.js`（卡 092 拆分后载体迁移至 `src/ui/**/*.js` 全目录拼接 + 语料非空守卫）运行期代码四枚 emoji（`✅`/`📋`/`💾`/`⚠`）零命中（含负例）；批量按钮与状态/浮层/警告条使用 `var(--icon-size)`（20px）/`var(--icon-stroke)`（1.75px）内联 SVG；反色 `#toast` 图标走 `currentColor`（对比 ≥4.5:1）；文件名含 `<img src=x onerror=alert(1)>` 时 XSS 零 DOM 注入；`saveSummary()` 返回纯文本。 |
| 088-A2 | 11 项视觉 token 完整声明；360×800 深/浅抽查主 CTA、批量条及按钮、结果卡、文件卡、浮层/菜单的 `border-radius` ⊆ `{16px, 999px}`；主 CTA `48px`、批量按钮 `40px` 且 `::after` 扩展热区 ≥44×44（含负例）。 |
| 088-A3 | 设置页 `.seg` 与阅读器 `.md-viewer-actions` 共用胶囊容器与 `48px` 按钮样式（容器/按钮圆角一致、高度差 ≤1px、激活色一致），并保持 `080-5`（≥48px）、`081-2/5`（底栏 ≤83px、两段等宽差 ≤2px）。 |
| 088-A4 | 深色主 CTA 应用单一渐变 token（方案 A：`rgb(80 100 166 / .98) → rgb(56 72 126 / .98)` + 1px 冷高光描边 + `#edf1ff`），`--primary`（`#b5caff`）保持纯色不被污染；浅色主 CTA 保持可读实色（对比 ≥4.5:1）；`tests/pwa-audit.mjs` §6 同步守卫对比度（文字 ≥4.5:1、背景 vs bg/surface ≥3:1，负例回退 v13 原值必红）。 |
| 088-A5 | `B082` 闭环：深/浅切主题时 `documentElement` `color-scheme` 与 `<meta name="color-scheme">` 同步切换，自定义 SVG 复选框深/浅切换（浅色底 `#ffffff`），`.md-preview input[type="checkbox"]` 跟随主题并应用 `accent-color: var(--primary)`。 |

### 卡 089 列表与页面视觉升级

参照系 360×800 CSS px，覆盖 `B112`（升级版方案 A：空态保留完整星图、结果态杂星归零且猎户座单节点迁入页眉舞台配暖琥珀微光、结果卡近不透明 ≥0.94）、`B113`（结果卡瘦身为两行并加 `::before` 1px 渐变高光、失败卡展开暗红第三行）、`B114`（底部 `.scrim` 固定渐变遮罩与底滚留白）与 `B115`（设置页四组紧凑列表，保存位置与 `DOWNLOAD_SUBDIR` 同源）；同步按 2026-12-07 拍板更新 `087-A10` 透明度一项（原句保留），其余既有契约零改动。

| 编号 | 断言 |
|---|---|
| 089-A0 | 保护区与 088 地基不回退：`--line-opacity: .127` / `--star-opacity: .53` / `--node-size: 1.9px`、`#dropzone` 拇指区锚点、`--primary: #b5caff`、`--card-radius: 16px`、`--btn-h: 48px` / `--btn-h-sm: 40px`（含 `--star-opacity: 0` 负例）。 |
| 089-A1 | 空态保留完整猎户座（`body` 直接子级、`position: fixed`）与环境星点（`--ambient-opacity ≥ 1`、`--orion-opacity ≥ 1`；含空态压零负例）。 |
| 089-A2 | 结果态 `--ambient-opacity === 0`；`.art` 单节点迁入 `.results-head > .results-art-stage`（`position: absolute`、`scale ≤ 0.6`、`overflow: hidden` + `mask-image`），整体落在页眉矩形内且与首卡不相交；迁入前后页眉/首卡无布局位移（≤1px）；滚动 200px 前后猎户座相对页眉位移 ≤1px。 |
| 089-A3 | 进结果态点亮动效拆层为纯 `opacity` 关键帧（一次性 `iterationCount=1`、总时长 ≤600ms，符合 `css-guard` C1）；`prefers-reduced-motion: reduce` 下动效与过渡归 `0s`（含删 media query 负例）；浅色主题下 `.results-art-stage` 与 `.art` 均 `display: none`。 |
| 089-A4 | 深色结果卡近不透明（`alpha ≥ 0.94`）且无 `backdrop-filter`；暖琥珀径向微光（`.results-nebula`）由 `.results-art-stage` 的 `overflow: hidden` 严格裁在页眉区内（不越过页眉底边）。 |
| 089-A5 | 成功结果卡收敛为视觉两行（文件名 + `tabular-nums` 等宽元信息 + 右侧 `预览 ›` ≥44px 热区，无「Markdown 已就绪」冗余文案）；顶部 1px 渐变高光由 `::before` 实现且不改变 `16px` 圆角；360×800 下完整可见 ≥4 张成功卡。 |
| 089-A6 | 失败卡展开第三行错误说明（暗红描边/红系字色，与成功卡可区分），无预览入口且不含成功文案（本卡只做呈现，重试另议）。 |
| 089-A7 | `.scrim` 为 `position: fixed` + `pointer-events: none` + `0 < z-index < 9`（低于 CTA/导航与菜单）；长列表滚到底时末卡底边高于 CTA 顶边；点击穿透成立且去掉 `pointer-events` 负例必红。（注：卡 094 将 `.scrim` 高度调为 `+132px` 并将 `--scrim-bg` 停点提前为 `0px/24px/42px` 以消除 CTA 顶边 −12px 处卡片透出，本条语义不变） |
| 089-A8 | 设置页按「外观 / 处理 / 历史 / 反馈与关于」四组紧凑分组列表呈现；保留 `.seg` 主题三档与全部既有设置项/入口；处理组「保存位置」与 `DOWNLOAD_SUBDIR` 常量同源；每行热区 ≥44px；深/浅几何差 ≤1px。 |

### 卡 090 原生交互壳：Bottom Sheet 与 Tab 胶囊边界

参照系 360×800 CSS px，覆盖 `B116` ①（结果卡「更多操作」由行内绝对定位浮层迁至全局单例 `<body> > #actionSheet.sheet` 底部操作表，文件卡 `.file-row` 不新增菜单；`BACK_LAYERS` 插在 index 2，位于 `#clearDialog` 之后、`#mdViewer` 之前）与 `B118`（Tab 胶囊首末外拉 0.15× 橡皮筋 + 撞边侧 `transform-origin` 果冻挤压 + 运行时内框硬钳制 + 松手临时 `.settling` 无过冲归位，保留点击切 Tab 原有弹簧曲线）。同步按 2026-12-08 拍板过户 15 处既有面板/角色定位断言（`clickRowMenuAction` / `I4` / `Z8-2` / `Z8-4` / `卡 077` ×2 / `079-1` ×2 / `079-3` / `079-8` / `080-7` / `087-A8` / `088-A2` ×2，原句均保留作注释；27 处 `.row-menu-btn` 触发器零改动）。

| 编号 | 断言 |
|---|---|
| 090-A0 | 保护区与 087/088/089 地基不回退：星图三 token、`#dropzone` 拇指区锚点、`--primary: #b5caff`、`--card-radius: 16px`、`--btn-h: 48px` / `40px`、`.sextant` 与结果态 `--orion-opacity: 0`，全局单例 `#actionSheet` 初始隐藏。 |
| 090-A1 | `#actionSheet` 挂于 `body` 直接子级、`position: fixed`、贴底、`z-index: 70`（与 `.dialog` 同层、≤70，含 `z=60`/`z=80` 负例必红）、`role="dialog"` + `aria-modal="true"`、顶圆角 `16px 16px 0 0`、可见拖拽条、遮罩全屏可点关闭；滑入落定后清除 `transform: none` 且面板内无 `position: fixed` 后代。 |
| 090-A2 | 四路关闭（点遮罩 / 下滑超阈值关闭且小幅弹回 / Android `back()` 一次只关 sheet 不退结果态 / 选中任一项执行后自动关闭）与 `BACK_LAYERS` 叠放顺序。 |
| 090-A3 | 深/浅双主题面板实色（`rgb(22, 29, 42)` / `rgb(255, 255, 255)`）、「移除」独立 `[role="separator"]` 分组与 `var(--danger-ink)` 危险色、全部可点项热区 ≥44×44。 |
| 090-A4 | 菜单项与原有 `add(...)` 清单一字不差（Web 成功 / 带图 docx / 失败 / Android 追加分享与用其他 App 打开），且文件页 `.file-row` 不新增 `.row-menu-btn`。 |
| 090-A5 | `B118` 胶囊边界：首末两端外拉与跨 Tab 大位移拖动全程 `marker` ⊆ `.navbar` 内框（左右各留 ≥1px）、撞边侧 `transform-origin`（`left center`/`right center`）+ `scaleX ≤ 0.9` & `scaleY ≥ 1.03`、松手 ≤320ms 归位且无二次越界并摘除 `.settling`、`prefers-reduced-motion` 下无缩放形变，含首末越界负例必红。 |
| 090-A6 | 焦点与键盘：开表焦点进入首个可点项；`Esc` 与 `back()` 关闭后焦点均归还触发按钮（`preventScroll: true`）。 |

### 卡 091 WebView 去浏览器味与图标终校

参照系 360×800 CSS px，覆盖 `B117`（非正文 UI 壳 `user-select: none` + 正文/源码/输入框 `user-select: text` 白名单、`html, body` `overscroll-behavior: contain`、按压态微反馈 ≤120ms 与弹层过渡统一 `var(--ease-standard)` 且 `prefers-reduced-motion: reduce` 无缩放形变）与 `B120`（设置 Tab 齿轮替换为 Lucide `settings` 标准件并新增 `THIRD-PARTY-NOTICES.md` 登记 ISC 许可）；既有断言零改动。

| 编号 | 断言 |
|---|---|
| 091-A0 | 保护区与 087/088/089/090 地基不回退：星图三 token、`#dropzone` 拇指区锚点、`--primary: #b5caff`、`--card-radius: 16px`、`--btn-h: 48px` / `40px`、`.sextant` 与结果态 `--orion-opacity: 0`、`#actionSheet`（`z=70`）与 `BACK_LAYERS` 一次只关一层。 |
| 091-A1 | `.appbar` / `.navbar` / `.btn` / `.row` / `.sheet` / `.dialog-box` 的 `userSelect === 'none'`；阅读器正文 `.md-preview`、原文源码区 `.md-viewer-raw`、搜索框 `#searchPageInput`、错误弹窗 `#resultErrorText` 显式 `=== 'text'`；负例验证 `* { user-select: none }` 一把梭必红且源码零命中。 |
| 091-A2 | `html, body` 的 `overscroll-behavior === 'contain'`。 |
| 091-A3 | `#pickBtn` / `.btn` / `.row-link` 按压过渡时长 ≤120ms；`.sheet-panel` / `.sheet-backdrop` / `.dialog` / `.md-viewer` 过渡曲线统一 `var(--ease-standard)`；正常模式真按下 `#pickBtn` 有缩放微反馈，`prefers-reduced-motion: reduce` 下 `transform === 'none'`；负例验证 `@keyframes` 含 `transform` 必红且源码零命中。 |
| 091-A4 | 设置 Tab 齿轮 `viewBox="0 0 24 24"`、`21×21` 渲染、`stroke-width: 1.7`、`.navitem` 44px 热区不变；`path.getBBox()` 四边 + `stroke/2` 落在 `[0, 24]` 内（旧路径 `4c62764` 负例必红）；`THIRD-PARTY-NOTICES.md` 存在且登记 Lucide / ISC / `settings`。 |

### 卡 093 触觉反馈（`B121` · `performHapticFeedback(KEYBOARD_TAP)`）

参照系 360×800 CSS px，覆盖 A3-应用（设置页「处理」组 `#hapticSwitch` 默认开、`role="switch"`、44px 热区、深浅可见、关闭后 JS 侧不调用 `Doc2mdNative.haptic` 且持久化）、A4（插件缺失或 `haptic` 抛错/缺 `performed` 时静默不阻断主流程）与 A6b（批量保存 / 全选防连震，单次操作 ≤1 次）；既有断言零改动。

| 编号 | 断言 |
|---|---|
| 093-A3 | 设置页「处理」组存在 `button.switch#hapticSwitch`，`role="switch"`，默认 `aria-checked="true"`，深/浅主题均可见且热区 ≥44px；点击切换状态并在刷新后持久化。 |
| 093-A3/A6b | 开关关闭时，转换、全选、批量保存等操作均不调用 `Doc2mdNative.haptic`（调用次数 = 0）；重开后，一次批量转换结束 = 1 次、全选 5 行 = 1 次、3 文件批量保存 = 1 次、危险移除结果卡 = 1 次（防连震）。 |
| 093-A4 | `Doc2mdNative.haptic` 缺失、抛错或返回缺少 `performed` 时，转换/保存/选择照常成功，无错误 toast、无 `pageerror`、无 `console.error`。 |

### 卡 094 触屏质感三修与字号/字体适配（`B122` + `B123`）

参照系 360×800 与 320×640 CSS px，覆盖 A1（11 条 `:hover` 全进 `@media (hover: hover) and (pointer: fine)`，合写 3 条 `#dropzone.over` 与深/浅 `.sheet-list button:focus-visible` 全部拆出块外）、A2（交互面与阅读区统一 `touch-action: manipulation`，不改 viewport 禁缩放，双击 `.md-preview` 不缩放且 CDP 模拟双指可用）、A3（`--scrim-bg` 像素停点提前至 `0px/24px/42px` + `.scrim` 高度 `+132px` + `--cta-bg-dark` 实底，按钮顶边 −12px 像素差 ≤ 2/255 且兼容 `089-A7`）、A4（`α ORI` 保留文案且字号升至 `9px`，`.results-count` 去 `--mono` 保留 `tabular-nums`）、A5/A6（系统字号 1.0×/1.5×/2.0× 与宽字体 ≥+10% 下 7 探针 `clipX/clipY=false` 且 1.0× 几何不变）与 A7（320 CSS px Reflow 全页无横滚）；既有断言零改动。

| 编号 | 断言 |
|---|---|
| 094-A1 | `src/template.html` 全部 11 条 `:hover` 均位于 `@media (hover: hover) and (pointer: fine)` 块内（块外 0 条）；`#dropzone.over`、深/浅 `.sheet-list button:focus-visible` 独立在块外；负例移出任一条 `:hover` 必红。 |
| 094-A2 | `<meta name="viewport">` 不含 `user-scalable=no/0` 或 `maximum-scale<=1`（含负例）；`.content`/`.tabpanel`/`.md-preview`/`.md-viewer-raw`/`#pickBtn`/`.navitem` 的 `touch-action === 'manipulation'`，`.sheet-handle-bar` 保持 `'none'`；双击 `.md-preview` 与 `.md-viewer-raw` 后 `visualViewport.scale === 1`；只读原文区聚焦后 `outlineStyle === 'none'`、`outlineWidth === '0px'`、`caretColor === 'rgba(0, 0, 0, 0)'` 且保留 `user-select: text`；CDP `Emulation.setPageScaleFactor(1.5)` 可正常放大。 |
| 094-A3 | 深/浅主题下 `.scrim` 保持 `fixed` / `pointer-events: none` / `0 < z < 9`，`--cta-bg-dark` 实底（alpha=1）；滚过结果卡时 CTA 按钮顶边 −12px 处像素差 ≤ 2/255，隐藏 `.scrim` 负例必红（> 2/255）。 |
| 094-A4 | `.sextant .sx-lock text` 保留 `'α ORI'` 且渲染字号 ≥ 9px；`.results-count` `fontFamily` 不含等宽字体且保留 `tabular-nums`。 |
| 094-A5/A6 | 1.0×/1.5×/2.0× 三档与宽字体（渲染宽度 ≥+10%）下，`navLabel`/`appbarTitle`/`rowName`/`meta`/`preview`/`seg`/`row` 7 探针 `clipX`/`clipY` 全为 `false`，`.row-name` 列宽 ≥ 40px，1.0× `.seg-btn` 高度保持 48px；负例将 `.meta` 退回 `nowrap + min-width: auto` 在 1.5× 下必触发 `clipX=true`。 |
| 094-A7 | 320×640 视口下转换（空态/结果态）、文件、设置、阅读器五场景 `documentElement.scrollWidth <= 320`（无整页横向滚动）。 |

### 卡 095 UI 收尾：验证面四项、Splash 专用资源与图标回滚 v8（`B063` + `B064` + `A11` + `A0`）

覆盖 A0（`docs/DEV-NOTES.md` 时效横幅 + 4 个结论块时点标注 + 收录规则纯增）、A11（桌面图标五档与 monochrome 采用深夜天青 V，恢复 5 档 `ic_launcher_background.png`、`@mipmap/ic_launcher_background` 与 `#FFFFFF` 原值；v9 候选留档不采用）、A2/A3（B063+B064 浅色 288dp 专用矢量 `drawable/ic_splash_mark.xml` `#2F5EA8` on `#FFFFFF` 6.39:1 与深色原生 288dp@xxxhdpi `drawable-night-nodpi/ic_splash_mark.png` 1152×1152 `#FFFFFF` on `#0F1115` 18.90:1，规避 vivo StartingWindow 矢量反色并消除 108dp 栅格 2.67× 放大）、A4（全量 icon-only 控件 `aria-label`、复选/开关态与 `role="status"` + 删属性负例）、A5（360×800 / 800×360 / 673×841 零横滚、零重叠、底栏不遮末项）、A6（200 条历史记录完整渲染与往返滚动无报错无塌陷）、A7（键盘避让与 `scroll-padding-bottom` 焦点防遮挡）及 A10（Z6-11 过户负例与回滚成对验证）。

| 编号 | 断言 |
|---|---|
| 095-A11/A2/A3/A10 | `values/ic_launcher_background.xml === '#FFFFFF'`，两份 `mipmap-anydpi-v26/*.xml` 引用 `@mipmap/ic_launcher_background` / `@mipmap/ic_launcher_foreground` / `@drawable/ic_launcher_monochrome`，5 档 `ic_launcher_background.png` 完整恢复，xxxhdpi 前景与 monochrome SHA256 精确匹配深夜天青 V 冻结值且不残留 v9 指纹；浅色 `drawable/ic_splash_mark.xml` 为 288dp 矢量（首色 12.02:1 ≥3:1）、深色 `drawable-night-nodpi/ic_splash_mark.png` 为 1152×1152 原生 288dp PNG（18.90:1 ≥4.5:1）；A10 负例禁止退回 `@mipmap/ic_launcher_foreground`；A0 校验 `docs/DEV-NOTES.md` 时效横幅、4 个结论块时点标注与历史门禁数未删。 |
| 095-A4 | 全量巡检 15 类 icon-only 控件（含 `#filesSearchBtn`/`#selectAll`/`.row-select`/`.row-menu-btn`/`#batchClose`/`.file-share`/`.row-action.icon-only`/`#hapticSwitch`/`#keepHistorySwitch`/搜索页与查看器按钮）均有非空 `aria-label`；复选框原生 `checked` 与开关 `role="switch"`/`aria-checked` 可读；`#status` 与 `#toast` 均带 `role="status"`；删掉 `#filesSearchBtn` 的 `aria-label` 负例必红。 |
| 095-A5 | `360×800`、`800×360`（横屏）与 `673×841`（折叠展开）三视口下，转换/文件/设置/查看器四场景 `documentElement.scrollWidth <= innerWidth`、可见卡片/行/控件两两零重叠、滚到底时末个可点元素不被 `.navbar`/`#dropzone` 遮挡。 |
| 095-A6 | 注入 200 条历史记录后完整渲染 200 行 `.file-row`，滚至底部再滚回顶部无 `pageerror`、首尾行高度 ≥60px 无塌陷（5s 甩动 rAF p95 与长任务实测见回执）。 |
| 095-A7 | `html` 配置 `scroll-padding-bottom >= 64px`；打开搜索页并将可视视口缩至 400px（模拟软键盘）时聚焦的 `#searchPageInput` 底边 `<= visualViewport.height`；恢复视口并关闭后 `scrollHeight` 精确复原无底部空白。 |

### 卡 096 dompurify 升级收口（`B109` · 消除 `GHSA-hrxw-jjj6-2g2j` 并删豁免）

交付面 `dompurify` 由 `3.4.17` 升至 `3.5.1`（≥ `GHSA-hrxw-jjj6-2g2j` 现查修复版 `3.5.0`），`vendor/dompurify.min.js` 逐字节重打包自 npm tarball `dist/purify.min.js`，`tools/audit-delivery.mjs` 删除 `GHSA-hrxw-jjj6-2g2j` 豁免条目，`sw.js` `CACHE_NAME` bump 至 `doc2md-sw-v6`（`H3` 按 P1-1 拍板同步）；既有断言除 `H3` 字面量外零改动。

| 编号 | 断言 |
|---|---|
| 096-A1/A2/A3 | `package.json` `dompurify === '3.5.1'`；`vendor/dompurify.min.js` 字节 `31296`、SHA-256 与 tarball `dist/purify.min.js` 一致且头部自述 `DOMPurify 3.5.1`；`vendor/dompurify.LICENSE` 为 Apache-2.0 全文；`tools/vendor-manifest.json` 与 `docs/licenses.md` 第 12 行同步。 |
| 096-A6 | `tools/audit-delivery.mjs` 不再含 `GHSA-hrxw-jjj6-2g2j` 豁免条目（不豁免下 `audit-delivery.mjs` 通过，降回 `3.4.17` 必红）。 |
| 096-A5 | 24 例等价性台（`Z7-2` 8 条 XSS + 16 条现网 Markdown/HTML/媒体/禁标签/禁属性/模板字面量语料）在 3.5.1 下 `DOMPurify.sanitize` 与 `mountPreview` 输出与 3.4.17 逐字节零漂移，且默认配置未启用 `SAFE_FOR_TEMPLATES`。 |
| 096-GHSA-PoC | `GHSA-hrxw-jjj6-2g2j` 嵌套 `<form>` PoC 在 `{ SAFE_FOR_TEMPLATES: true }` 下经 `innerHTML` 二次解析后不再重组 `{{...}}`（证实新 vendor 含修复）。 |

### 卡 098 正式包云端 CI 构建与包内二进制白名单

新增 `.github/workflows/release-build.yml`（`workflow_dispatch` + `push` tag `v*`，固定 Node 24 / JDK 21 / Android SDK 36 / build-tools `36.0.0`，密钥仅解码至 `$RUNNER_TEMP` 并在 `if: always()` 清理，只 `upload-artifact` 不自动建 Release），`android/app/build.gradle` 补环境变量签名分支与 `DOC2MD_REQUIRE_SIGNING=1` fail-closed 护栏（不动 `versionCode` 派生），`tools/apk-artifact-check.mjs` 新增 `lib/**` 与 `assets/ocr/**` 逐项冻结白名单（0 条）与 25 MB 上限；`docs/RELEASE-CHECKLIST.md` 同时保留云端与本地双路径。

| 编号 | 断言 |
|---|---|
| 098-A1/A2/A3 | `.github/workflows/release-build.yml` 仅由 `workflow_dispatch` 与 `push.tags: ['v*']` 触发（不含 `pull_request`）；固定 JDK 21 与 Android SDK 36 / build-tools `36.0.0`；干净树自证 `jniLibs/` 与 `assets/ocr/` 不存在；keystore 仅落 `$RUNNER_TEMP` 且 `if: always()` 删除；不向工作树写 `keystore.properties`、不 `echo` 凭据；运行 `apksigner verify`（只打印 SHA-256 指纹）、`apk-version-check`、`apk-artifact-check`、`upload-artifact` 且不自动 `gh release create`；`android/app/build.gradle` 保留 `doc2mdVersionCode` 派生并支持 `DOC2MD_KEYSTORE_*` + `DOC2MD_REQUIRE_SIGNING=1`。 |
| 098-A4 | `checkApkArtifact` 对干净 APK（`lib/**` 与 `assets/ocr/**` 为空且 ≤ 25 MB）返回 `pass`；注入 `.so`（`lib/arm64-v8a/libonnxruntime.so`）或 `.ort`（`assets/ocr/det-int8.ort`）返回 `mismatch` 并点名文件；超出体积上限返回 `mismatch`。 |
| 098-A6 | `docs/RELEASE-CHECKLIST.md` 同时包含「云端 CI 构建路径」与「本地构建路径（回退保留）」，`docs/RELEASE.md` 登记云端出包通道。 |

### 卡 102 分页 `.scrim` 收紧与加挂 XS（`B136` + `B021` + `B024`）

参照系 `360×800` CSS px：「文件」「设置」两页无悬浮 CTA，`.scrim` 高度收紧至 `calc(var(--nav-h) + var(--safe-bottom) + 32px)`、底部留白 `calc(var(--nav-h) + var(--safe-bottom) + 48px)`，确保滚底末项（文件页末卡 / 设置页版本行）完整露出且不被遮罩压暗；「转换」页（有悬浮 CTA）保持 `+132px` 与 `0px/24px/42px` 渐变停点不变。同卡加挂 `src/docx.js` 的 `docxAltFromName`（`descr` 不去扩展名、`name` 仅去已知图片扩展名，B021）与 `extForContentType` 三映射（`svg+xml→svg`、`x-emf→emf`、`x-wmf→wmf`，B024）；既有断言零改动。

| 编号 | 断言 |
|---|---|
| 102-A1/A2 | 360×800 下切到「文件」「设置」两页，`.scrim` 计算高度 = `96px`（safe=0）/ `120px`（`--safe-area-inset-bottom: 24px`），保持 `position: fixed` / `pointer-events: none` / `0 < z < 9`；负例改回 `+132px` 时高度为 `196px` 必红。 |
| 102-A3 | 「转换」页有结果态时 `.scrim` 高度保持 `196px`（safe=0）/ `220px`（safe=24）；深/浅两套 `--scrim-bg` 停点保持 `0px / 24px / 42px`。 |
| 102-A4 | 深/浅主题下，「文件」页（18 条可滚列表）与「设置」页滚至最底，末项（`#filesList .file-row` / `#panel-settings .row`）`bottom <= scrim.top + 1` 且完整落在视口内；负例将 `.content` `padding-bottom` 置为 `0px` 时末项越过 `scrim.top` 必红。 |
| 102-X1 | `docxAltFromName` 对非空 `descr` 不剥离扩展名（如 `Figure 3.1`、`diagram.v2`、`photo.png` 原样保留）；仅 `descr` 空回落 `name` 时剥离已知图片扩展名（png/jpg/jpeg/gif/webp/svg/tif/tiff/emf/wmf 等），非图片后缀（如 `Figure 3.1`、`report.v2`）原样保留。 |
| 102-X2 | `extForContentType` 补齐 `image/svg+xml → svg`、`image/x-emf → emf`、`image/x-wmf → wmf` 三映射，既有 `jpeg → jpg`、`tiff → tif` 及其他子类型原样不变。 |
| 102-B137 | BYO 设置区同块交互（移除独立 `<details id="byoDetails">`，改由 `#byoConfigBtn` + `#byoSwitch` + `#byoPanel` 协同）：未配置点开关展开面板并提示先保存、再点同一开关可收起且焦点回 `#byoSwitch`；已配置/已启用切换、刷新持久化与清除回退一致。 |
| 102-B138 | 表单顶部 `#byoPreset` 自定义下拉浮层（`#byoPresetMenu`，支持点外部/Esc 关闭与选中高亮）提供 7 项静态服务商预设（自定义 / DeepSeek / 通义千问 / 智谱 / OpenAI / OpenRouter / 本地 Ollama），全部 Base URL 通过 `byoEndpoint()`（Ollama 为 `http://127.0.0.1:11434/v1`，DeepSeek 为 `deepseek-flash`）；选预设只填 Base URL 与 Model、Key 不动；手改后选自定义保留内容；全程不写 `localStorage`、不自动开开关、零外域请求。 |

### 卡 103 OCR 疑似哈希与校验值提示

只检查图片最终采用的 OCR 文本和 PDF 实际采用 OCR 的页。按出现次数合计，同一位置最多计一次，不跨页拼接或借用标签。该规则只提示核对原文，不验证摘要，也不纠正识别结果。

- A1-a 严格匹配连续 ASCII 十六进制串，至少 32 字符，同时含数字和字母，以 JavaScript `\b` 为边界。
- A1-b 仅当串前后 200 字符内或相邻非空行有 `SHA-256`、`SHA256` 或 `SHA 256`（忽略大小写）时，允许 64 位串中有 1–2 个形近字符。检测时按 `l/I→1、O/o→0、S/s→5、G→6、Z/z→2、¢→c、€→e` 判断，归一后必须是数字与字母混合的十六进制串。原串纯字母或纯数字仍排除。

| 编号 | 断言 |
|---|---|
| 103-A1/A4 | 32、40、56、64、96、128 位及非标准长度 33 位可命中，覆盖行首尾、空格、中文标点、重复串。纯数字、纯字母、31 位、无上下文的非 hex、嵌入标识符和普通中英文均不命中。 |
| 103-A1-b | 真机样例第 35 位误识为小写 l 时命中一次并保留原文。覆盖全部形近字符、上下文距离和相邻非空行。排除 63/65 位、3 个形近字符、未知字符和归一后不混合的串。结果卡中 11 个严格命中加 5 个近似命中仅提示一次，合计 16 个。 |
| 103-A2 | 命中时在既有 `meta.warnings` 末尾追加一条中文提示（≤200 字符），给出数量、OCR 改字风险和核对建议，不回显原串。结果卡 `.warnings` 可见。正文、错误、截断状态和公开 meta 结构不变，不增加识别次数，不统计重试中被淘汰的结果。 |
| 103-A3 | 本地图片和 BYO 成功结果均有正反例。TXT、HTML、DOCX、XLSX、纯文本层 PDF 的正文含 64 位串时不报。混合 PDF 仅文本层命中不报，两页各命中一次只计 OCR 页的 1 次。 |
| 103-A4 | 混合 PDF 两个 OCR 页分别命中 1 次和 2 次，合计 3 次，保留原有 OCR 页数提示及分页正文。 |

### 卡 104 发版前发布卫生（`B071` 关 Android Auto Backup + `B070` 删首启写盘自测）

关闭 `android/app/src/main/AndroidManifest.xml` 的 Android Auto Backup（`android:allowBackup="false"`，不新增 `dataExtractionRules` / `fullBackupContent`），并删除 `Doc2mdNativePlugin.java` 中阶段 0 遗留的首次启动写盘自测钩子（`runSelftestOnce`、`PREF_SELFTEST_DONE`、`PREFS`、`doc2md-native-selftest.md` 及仅其使用的 `SharedPreferences` import），保留存活探针 `echo()`；既有断言零改动。

| 编号 | 断言 |
|---|---|
| 104-B071-A1 | `android/app/src/main/AndroidManifest.xml`（剥离注释后）的 `<application>` 显式声明 `android:allowBackup="false"`，不含 `allowBackup="true"`、不新增 `android:dataExtractionRules` 与 `android:fullBackupContent`；负例改回 `true` 或删除属性必红。 |
| 104-B070-A1 | `Doc2mdNativePlugin.java` 中 `SELFTEST`、`PREF_SELFTEST_DONE`、`doc2md-native-selftest`、`runSelftestOnce`、`SharedPreferences` 全部 0 命中，`load()` 不含写盘/自测调用，且保留 `@PluginMethod public void echo(PluginCall call)`；负例回填自测标识或删除 `echo()` 必红。 |

### 卡 105 复制和保存提示、XLSX 格内换行、Android 退后台

| 编号 | 断言 |
|---|---|
| 105-1 | 外部原文复制超限时优先显示原生 `bytes`，缺失时只使用 `sizeKnown === true` 的文件大小。未知大小时省略数值，保留 1 MB 上限与「下载原文」指引。 |
| 105-2 | 页面复制遇到截断内容时，浮层采用相同的大小和出口规则。 |
| 105-3 | 文件页按已保存记录的字节数提示超限。复制浮层与原文视图都引导用户从已保存原文件打开，下载按钮保持隐藏。 |
| 105-4 | Android `savePendingOriginal` 在 URI 为空的分支以 `no_pending_file` 拒绝请求并返回。 |
| 105-5 | 再次保存时原文失效，提示重新打开。未知保存错误只显示中文操作建议，状态栏与浮层均不透传异常消息。 |
| 105-6 | 使用 fflate 生成 XLSX，分别经 `xlsx-self` 和 `read-excel-file` 转换。LF、CRLF、CR 各生成一个 `<br>`，保留竖线转义和水平空白折叠。经 marked 与 DOMPurify 后表格仍为两行三列，每个数据格内分两行。 |
| 105-7 | 系统返回依次消费当前菜单、对话框、查看器、搜索或非转换 Tab。根层退后台失败时显示中文提示并允许重试，回前台后列表仍在且可再次退后台。进程终止后不恢复会话列表。 |

### 卡 107 批量保存附件与历史预览收口（`B143` / `B134` / `B135`）

B143 批量保存改按「内嵌 `.md` 优先、`.zip` 兜底」处理带附件项（总资产 ≤ 20 MB 且均为 web 可显示图片时优先生成自包含 `.md`，超限、含 WMF/EMF 等不可内嵌资产或内嵌失败时自动回落含 `assets/` 原字节的 `.zip`；无附件项保持纯 `.md` 路径与原汇总文案），`#batchSave` 文案改为「全部保存」；经无 `btn`、无逐件震动的共享 helper 落盘，批量收尾震动 ≤ 1 次，失败项标 `error` 且不写裸 `.md`、不写 `row.savedMarkdown`。B134 在 `108dfc6` 基线上确认短历史文件复制闭环并补齐 4 行短文件完整剪贴板与 `copyPendingOriginal` 零调用回归断言。B135 新增按 `.error` 类精准清理的 `clearErrorStatus()`，挂接关闭查看器、真实切换 Tab、打开下一份无错文件三处，保留当前文件错误（含 `showExternalError` 时序）、进行中进度与无关成功提示，并实测验证外部入口 `savePendingOriginal` 原文下载成功与校验/失效分支。

| 编号 | 断言 |
|---|---|
| 107-1 | `#batchSave` 文案为「全部保存」；合成小 PNG DOCX + 纯文本全选批量保存优先产出内嵌 data URI 的自包含 `.md`（零 `assets/` 断链、零 zip、震动仅 1 次、汇总区分内嵌 `.md`）；纯文本批量回归保持原汇总文案「已保存 2 个 .md 到「…」」。 |
| 107-2 | WMF 不可内嵌附件、超 `embedMaxBytes` 限制、空图内嵌失败均自动回落含 `assets/` 的 `.zip`（解包 0 断链、原字节一致、不写 `row.savedMarkdown`、批量震动 1 次）；不可读资产两路皆败时记失败并置 `#status.error`、不写 `row.savedMarkdown`；Web 浏览器 `<a download>` 通道同口径产出内嵌 `.md` 与兜底 `.zip` 且零 TypeError。 |
| 107-3 | 老 APK 无 `nativeBinaryPlugin` 时，批量保存中的纯文本与小图内嵌 `.md` 照常保存并记历史；触发 zip 兜底的 WMF 项可见失败（不静默写裸 `.md`、不记历史、`#status` 与 `#toast` 均报失败）。 |
| 107-4 | 文件 Tab 打开 4 行短历史 `.md`（`079-share-check.md`）点「复制原文」：下载按钮保持隐藏，剪贴板拿到完整原文，不出现「文件过大/复制已取消」，且 `copyPendingOriginal` / `savePendingOriginal` 调用均为 0；9 MB `truncated` 对照仍报 1 MB 上限与已保存原文件提示。 |
| 107-5 | 错误横幅在关闭查看器、真实切换 Tab（重复点当前 Tab 不清）、直接打开下一份无错文件三个时点全部清除（`#status`、`#mdViewerStatus`、`#searchPageStatus` 无旧错误、无 `no pending file`）；`showExternalError` 当前文件错误、非错误进度（「正在处理…」）与无关成功提示（「完成：共 2 个文件。」）均不被误清。 |
| 107-6 | 外部入口打开小文本并点「下载原文」：`savePendingOriginal` 真实写出一致内容与字节数并显示校验通过提示；字节数不匹配报「保存校验失败」，`no_pending_file` 报中文失效提示且不被误清；Java `savePendingOriginal` 仍走 `copyUriToDownloads` 流式写盘与结构化错误码。 |

### 卡 108 高频交互收口（`B145` / `B146` / `B105`）

B145 在 `src/ui/notice.js` 的 `copyText()` 中抽出 `flashCopiedButton()`，快照按钮子节点时过滤 `.ripple`、用 `WeakMap` 缓存首次原始节点并清理前一次恢复计时器（防止 1.5s 内连点把「已复制」误存回原始态），同时 `src/ui/ripple.js` 的 `done()` 在 `span.remove()` 前清 `.ripple` 类并隐藏作兜底，保留 `#batchBar .batch-actions .btn::after` 44px 热区不变。B146 在 `toastBottomOffset()` 中检测全屏 `.md-viewer` 打开态，忽略被遮挡的底层 `.navbar`/`#dropzone`/`#batchBar`，按可见的 `.md-viewer-foot` 顶边留出 12px 间距（8–24px），关闭查看器后普通页面与批量条避让保持不变。B105 在 `main@4238476` 基线上确认搜索态全选/取消全选口径（只作用于当前命中可见成功行、失败行永不勾选、隐藏行保持原态、批量动作按全部已选成功行统计）已一致，不改动 `src/ui/results.js` 行为并补齐回归断言。

| 编号 | 断言 |
|---|---|
| 108-1 | 在批量操作栏点 `#batchCopy`（真实 pointerdown → click 落在 320ms 涟漪窗内），1.65s 后按钮与 `#batchBar` 内 `.ripple` 数为 0、无溢出、恢复原始图标与「复制内容」文案；1.5s 内连点 2 次不叠加静态圆、不把「已复制」存回原始态；`#batchCopy::after` 44px 热区几何不变。 |
| 108-2 | 360×800（DPR 4 / 1440×3200）打开全屏 `.md-viewer` 且底层 `#dropzone` 仍在 DOM 中，触发复制成功、保存成功、复制失败三种 Toast，均贴近 `.md-viewer-foot` 顶边（间隙 8–24px、不压 footer、不被底层 `#dropzone` 顶高）；关闭查看器后普通页面避让 `#dropzone`/`.navbar` 与 `#batchBar` 打开避让均不回归。 |
| 108-3 | 混合成功与失败行进入全屏搜索：① 输入查询命中部分成功行与失败行，点 `#selectAllBtn` 只勾选可见成功行，失败行永不选，隐藏已选行不变；② 取消全选只取消可见成功行，隐藏已选行保留；③ 批量复制按全部已选成功行（含隐藏已选行）统计；④ 清空查询后 `#selectAll`（indeterminate）与全量已选一致；⑤ 仅命中失败行或 0 命中时点 `#selectAllBtn`/`#selectAll` 均不误选任何行。 |

## 卡 114 转换完整性与 DOCX 图文保真

- B142-A1/A3 按 architecture §2 的类别表检查成功返回的 `meta.integrity`。完整为 `{status:'complete', issues:[]}`，部分成功为 `{status:'partial', issues:[{code,message,...}]}`，已知数量和位置随项提供。失败有 error、空 warnings、无 integrity。PDF 全跳失败，部分跳页与 OCR 不可用时保留文本层为降级。正常转换、样式近似、附件信息、性能回退不得误报。卡 103 仅增加 integrity 键。
- B142-A2 用 360×800 单件结果验证默认可见提示、展开详情与可用操作，混合批次分别统计部分成功和失败。XLSX 的 count 是精确差额，流式截断仅报 atLeast 下界和 kept，保留截断首行注释。
- B142-A4 单件内嵌遇不支持的格式明确说明并自动保存 ZIP，逐个比较源、附件、ZIP 字节和 Markdown 路径。预览按钮、整行、菜单三个转换预览入口分别验证 WMF 回落、PNG 内嵌、超限 ZIP 和无图原文。回归 I、Q、卡 081、卡 107。
- B022 合成 DrawingML / VML 混排和重复关系，逐引用检查 descr 优先、name 回退、VML 不借用后图描述。
- B144 右移且紧邻前导文字的 w:object 和 w:pict 各自归位。在正文、表格单元格和文本框的普通段落中逐段对照源序。绝对定位图的负偏移、零偏移、偏移不明、居中、靠左、百分比和隔行都须保持图在文字前。核对相邻单元格、段落边界、附件数量和原始字节。无绝对定位的图片、DrawingML 与公式沿用原处理。
- B142-A1/A2/A8 缺少 DecompressionStream 时，库回退仍按源表名探测实际行列。声明 A1:C3、真值 A1:F3 时，无论 cellXfs 是否完好，都提示 S1 丢 3 列并显示部分成功。兼容单引号属性、稀疏列坐标和表名中的撇号。宽度正确或无声明且内容齐全时保持完整。6 张表按原序导出前 5 张，报告未读表名并保留截断注释。
- B142 混合压缩 XLSX 分别只压缩共享字符串、只压缩样式，或同时压缩两者。无 DecompressionStream 时仍走 xlsx-self，文本、数值、日期和扫描行数与同一文件的原生解压结果一致。
- B142-A1 复杂结构嵌入分子、分母、根指数、被开方数和上下标时，保留现有 LaTeX 输出。每个受影响的 oMath 只计一次 docx.math，支持的嵌套不计入。
- B142-A3/A7 图片 OCR 按原规则重试后选定空文本，含 BYO 回退本地，须给出中文错误、空 warnings、无 integrity。有可用文字时保留低置信度、方向、疑似哈希或 BYO 回退警告，均不单独构成部分成功。
- B142-A4/A6 单件或预览下载需要回落 ZIP 而原生缺写入能力时，状态栏与 Toast 提示失败并说明替代路径，不引导重试内嵌，不写纯文本或触发浏览器下载。
