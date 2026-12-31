# doc2md 测试契约

## 1. 依据

[转换契约](contract_v1.test.mjs) 与 [交互契约](ui-behavior.test.mjs) 共同描述受支持的行为。变更断言应说明对格式、接口与兼容性的影响，并核对调用方。历史测量只适用于当时版本。

- 页面测试接口、格式识别和错误处理见 [架构说明](../docs/architecture.md)。
- 固定样例在 `tests/data/`，文件校验值见 `manifest.json`。测试使用合成样例或具备分发许可的语料。
- 干净检出与大文件测试的预期计数见 [基线文件](../docs/BASELINE.json)。

## 2. 断言清单（含历史先红记录）

> **状态说明**：下表保留了契约初建时的「先红」记录（标注 `🔴 红` 的条目反映当年实现前的初测基线，**不代表当前失败**）。现行测试预期与通过情况以实时运行 `npm test` 及 [BASELINE.json](../docs/BASELINE.json) 为准（日常干净检出中仅组 Y 按约定跳过，缺少外部 PDF 样例时 B5/C2 跳过）。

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
| B5 | real-cid-paper.pdf 字节锁与格式特征（t26 新增——**LOCK**；**2026-09-10 口径变更：外部 PDF 样例移出公开仓库（本地 `.私档/`），字节锁改为测试内常量，样例缺失时本组 skip**） | 测试内常量一致 + `%PDF-` 头 | 🟢 绿（本地含样例时）/ ⏭️ skip（干净检出无样例——不再是红） |

### 契约组 C — 浏览器端转换（双端 × 6 样例 = 12 用例；每用例 5+1 断言）

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| C1 | 转换结果包含关键内容（keyTokens，逐令牌） | `markdown.includes(tok)` | 🔴 红（历史先红记录：初测时实现尚未就绪；现行预期以 `BASELINE.json` 为准） |
| C2 | 无 console error（`console.error` + `pageerror`） | 集合为空 | 🔴 红 |
| C3 | 转换耗时（外部计时，convert 调用起止） | `< 500ms` | 🔴 红（口径见约定 T-1；**t23 补充**：image 用例按 T-1 冷启动豁免设 per-case `thresholdMs: 5000` 豁免窗口（lazy-init 本地模型加载无法用外部计时分离；主口径 <500ms 保留——预热后/二次 OCR 计时））· **2026-09-19 改按 T-1「B′」执行（原 5000ms 豁免窗口作废，保留作历史）**：image 用例**同页跑两次** —— 第 1 次冷启动**只判「没卡死」**（防呆 `coldCeilingMs: 20000`，**非性能判据**），第 2 次（**预热后**）按**主口径 `<500ms`** 断言。依据 = 2026-09-18 实测该窗口偶发超时（10,194 ms；Linux 侧控制变量：基线全绿 / 补丁 B1 红 B2 绿 ⇒ flaky，与补丁无关） |
| C4 | 默认转换零外发，C、N 的非本地请求断言保持不变 | 集合为空 | 默认路径 |
| C4-BYO | 仅用户配置并开启后，逐张确认的单独图片可发给指定的单一端点，不跟随重定向 | 契约组 BYO，取消、关闭及未配置均零调用，失败可见并回退 Tesseract | 专项路径 |
| BYO 凭据 | Android 默认不创建凭据，完整配置经 Keystore 加密后存放于非备份目录。网页与 PWA 明示本机未加密。 | `byo-storage.test.mjs` 覆盖开关两态迁移、回读、重启、回执丢失、旧键删除失败、拒写、损坏、并发编辑、过期清除与在途取消。 | 模拟原生桥 |
| BYO 密钥与端点 | 原值先拒绝 CR/LF，再按 JS trim 去除首尾空白。掩码、鉴权和回显用同一有效值，空值不鉴权。模型与非空密钥相等或地址包含完整密钥时拒绝保存，地址子串检查排除不超过四位的短串。 | `byo-storage.test.mjs` 覆盖新输入、同端点复用、首次保存前换预设与手改、等价地址、换协议/端口/路径确认与取消、核对中关闭或清除及迟到响应。切换预设保留输入，确认换端点不继承旧密钥、不开启、不替代逐图确认。 | 浏览器与模拟原生桥 |
| BYO 响应与输出 | JSON 解码后的首选正文含完整非空密钥即回退，包括短密钥。仅其他字段或响应头命中、仅匹配长密钥尾四位时保留正常正文。 | `byo-output.test.mjs` 检查 PWA 重载、错误响应和双重失败、诊断、预览、重试、单项及混合批次的实际 Markdown 与文档 ZIP。Android `ByoJsonTest` 以真实 org.json 检查正常投影和回显拦截，不能使用 android.jar 的 JSON 桩。 | 浏览器与 Android |
| BYO 泄漏防护 | Android 拒写时也不新增明文。保存后页面只显示掩码，诊断、导出、后续请求参数不含完整 Key。 | `byo-privacy.test.mjs` 检查页面、存储写入、日志与导出边界。Android JVM 测试检查密文、篡改、提交中断、密钥删除和请求限制。系统 Keystore、升级及私有目录残留另须真机验证。 | 浏览器、源码与 JVM |
| C5 | `convert` 不返回 `error`（转换器可 throw 但 UI 入口不得崩） | `error === undefined` | 🔴 红 |
| C6 | docx 保留 GFM 表格（仅 docx 用例附加）：表格行 ≥2 行 + 表头分隔行（`| --- |`）+ 表头单元格文本「项目」「状态」 | `gfmTableIssues()` 为空（纯函数，见 contract_v1.test.mjs） | 🟢 绿（宿主浏览器实测 docx 输出 `| 项目 | 状态 |` + `| --- | --- |`，DD-11 附录） |
| C7 | **成功转换用例附加**（ZCode A 批 ①，先红）：`meta.elapsedMs > 0`——成功路径必须回填耗时（失败/护栏路径不计） | `> 0` | 🔴 红（t20 实测：成功路径 meta.elapsedMs=0——convert.js 成功 return 的 meta 未写 elapsedMs（仅 done() 失败路径更新，恒 0）；修复方向=t21 成功路径 `meta.elapsedMs = Math.round(performance.now() - t0)`） |

### 契约组 C2 — CID 中文 PDF 可读性（2026-09-05 新增：契约先红 t26；样例 real-cid-paper.pdf——**2026-09-10 起不入库**）

样例：`real-cid-paper.pdf`（4 页中文综述；CID 内嵌字体无 ToUnicode → pdf.js 文本层输出符号流 garbage）。**2026-09-10 口径变更（约定）**：该样例为**外部 PDF 样例**，移出公开仓库 → 本地 `.私档/real-cid-paper.pdf`；测试解析顺序 `tests/data/` → `.私档/`，两者皆无时 **C2/B5 整组 skip + 提示**（干净检出/CI 即此情形）；字节锁值改为测试内常量（原 manifest 登记值 511,508 B / SHA `703636DD…`）。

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
| D1.*（4） | 行内加粗/斜体/代码相邻中英文、ASCII 标点：输出与快照**逐字符相等**（纯函数字符串相等断言；见 §8 快照清单） | `htmlToMarkdown(html) === expected` | 🟢 绿（契约先红 c8d42ad 实测 4/4 不符；c24f8ab 修复后 2026-09-05 独立验收 4/4 命中） |
| D2.*（6） | 嵌套 ol 缩进递归 / li 内行内加粗·链接 / 表格单元格 `<b>`+`<br>` / 多段 blockquote 逐行 `> ` / 锚包图片 / 标题内 `<br>` 软换行（见 §8 快照清单） | 同上 | 🟢 绿（契约先红 c8d42ad 实测 6/6 不符；c24f8ab 修复后 2026-09-05 独立验收 6/6 命中） |

### 契约组 E — sniff 精确快照（2026-09-05 新增：契约先红 t1）

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| E1 | `junk:%PDF-1.4\n1 0 obj\n…\n%%EOF`（垃圾前缀 + 真实 PDF 结构）→ `pdf`（找首个 `%PDF` 位置 ≤1024，architecture §3） | `deepEqual({type:'pdf'})` | 🟢 绿（契约先红 c8d42ad 判 `text`；c24f8ab 修复后 2026-09-05 独立验收 `{type:'pdf'}` 命中。**2026-09-14 输入升级（约定）**：原输入仅 `junk:%PDF-1.4\n`（无 obj/%%EOF）= 批 3 B2 要修掉的「裸 %PDF 字样」形态；升级为真实形态后仍判 `pdf`，保留「前置垃圾字节的 PDF 仍判 pdf」意图——口径分工：「裸 %PDF-1.4 字样 → text」由组 V V2-1、「含 obj 无 %%EOF → pdf」由 V2-2 覆盖） |
| E2 | `MZ…`（exe 魔数 + 控制字节）→ `unknown`(binary)（不得落 `text`） | `deepEqual({type:'unknown',detail:'binary'})` | 🟢 绿（契约先红 c8d42ad 判 `text`；c24f8ab 修复后 2026-09-05 独立验收 `{type:'unknown',detail:'binary'}` 命中） |
| E3 | 普通 zip（PK 魔数，无 word//xl//ppt/ 部件）→ `zip` 或 `unknown`，不得判回 `text` | `type ∈ {zip, unknown}` | 🟢 绿（c8d42ad 已判 `zip`；c24f8ab 后仍 `zip`——zip/unknown 定版待实现确认，见 §8 口径说明） |
| E4 | 空文件（0 字节）→ `unknown`(empty) | `deepEqual({type:'unknown',detail:'empty'})` | 🟢 绿（c8d42ad 已如此；c24f8ab 后仍如此） |

### 契约组 F — GBK/GB18030 中文解码（2026-09-05 新增：契约先红）

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| F1 | `decodeText`(GBK '中文测试') → 输出含「中文测试」（字节 D6D0CEC4B2E2CAD4 = CP936/GB2312 兼容码） | 纯函数 includes | 🟢 绿（契约先红 t4 实测乱码；t5 5707557 GBK 回退后 2026-09-05 独立验收命中） |
| F2 | `convert`(GBK .txt) → markdown 含「中文测试」 | includes | 🟢 绿（同上，convert 全链路命中） |
| F3 | `convert`(GBK HTML，含 `<meta charset="gbk">`) → markdown 含「中文测试GBK段落」 | includes | 🟢 绿（同上；meta charset 分支重解命中） |
| F4 | `convert`(Big5 HTML `<meta charset="big5">` + Big5 字节「你好」) → 输出含「你好」 | includes | 🔴 红（**t23 新增·先红**：实测 Big5 字节 A741A66E 被 gb18030 解码误读为乱码——meta 命中后统一 gb18030 解码，**未按 meta charset 选 decoder**（big5 ≠ gb2312 族）；修复方向=t24 按 charset 值分派 TextDecoder('big5')） |
| F5 | `convert`(viewport 前置 + `<meta charset="gb2312">` GB2312 HTML) → 输出含「hello 你好」 | includes | 🔴 红（**t23 新增·先红**：实测输出 `hello 乱码`——decodeText 只查**第一个** `<meta>`（viewport 无 charset）→ 后续 charset=gb2312 漏检 → 不重解；修复方向=t24 从所有 meta 标签中查找 charset（线性扫描全部）） |
| F6 | `convert`(无 meta 短 GBK 'hello world 你好') → 输出无 U+FFFD 且含原串 | !includes \uFFFD | 🔴 红（**t23 新增·先红**：实测 `hello world ���`（含 U+FFFD）——替换字符占比 2/16=12.5% <30% 阈值未触发兜底；修复方向=t24 短文本判定（绝对替换数≥1 或调整阈值/按 CJK 字节特征兜底）） |
| F7 | UTF-8 文本截掉**最后一个字节**（'你好世界，这是一个测试文档。' 42 B → 41 B；例 sample-truncated.txt）→ 输出含「你好世界，这是一个测试文档」且无 GB18030 mojibake 签名「浣犲ソ」 | includes ×2 | 🔴 红（**t10 新增·先红**：实测整篇 mojibake `浣犲ソ涓栫晫锛岃繖鏄竴涓祴璇曟枃妗ｃ€`——「任意 FFFD → 整篇 GB18030 重解」（1 个坏字节毁掉整篇）；修复方向=FFFD 占比阈值 ≥2% / 双解码评分（报告 §1.4）） |

### 契约组 G — xlsx 多 sheet 截断（2026-09-05 新增：契约先红）

样例 `real-multisheet.xlsx`（6 sheets 合成，gen-samples 确定性；T-3 新名不动既有锁）。

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| G1 | `meta.truncated === true`（6 sheets > 上限 5） | strict | 🟢 绿（t5 5707557：xlsxSheetNames 自读 workbook.xml + convert 顶层 `meta.truncated = !!res.truncated` 同步；独立验收实测 true） |
| G2 | warnings 任一含「前 5 个 sheet」（语义核心词；宽松：不绑定句式） | 子串 | 🟢 绿（独立验收实测「已读取前 5 个 sheet 共 10 行…另有 1 个 sheet 未读取」） |
| G3 | 输出恰 5 个 `### Sheet:` 分区（只读前 5 个） | 计数 === 5 | 🟢 绿（独立验收实测 5） |

### 契约组 G2 — xlsx 大行数（L4 性能 / L5 文案微瑕；2026-09-05 新增：契约先红 t32）

样例 `real-big.xlsx`（单 sheet 50,000 行 × 3 列；确定性/幂等/manifest 字节锁；773,494 B <1MB）。

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| L4a | 性能：convert(real-big.xlsx) 完成 <3000ms（已确认阈值；防回归——t33 流式优化后不得变慢） | <3000ms | 🟢 绿（**如实现场**：t32 实测 **877ms**——任务书「当前全量解析 50K 行预计超 → 红」**未成立**（read-excel-file 解析 50K×3 ≈0.9s）；断言保留为防回归基线（注释：877ms 为 t32 实测基线值） |
| L4b | 护栏：输出表行 ≤1001（head+sep+1000 body）+ `meta.truncated===true` + warnings 含「每 sheet 保留前 1000 行」 | 计数+字段 | 🟢 绿（现有实现已满足——登记；与 C3 类似属「现行即绿」项） |
| L5 | 文案微瑕：单 sheet 无未读时输出/warnings **不含「另有 0 个」** | !includes | 🔴 红（t32 实测：warnings =「已截断：已读取前 1 个 sheet 共 50000 行（每 sheet 保留前 1000 行；**另有 0 个 sheet 未读取**）」——单 sheet 无未读却出「另有 0 个」；修复方向=t33 该子句仅在 `skipped>0` 时拼接） |
| L6 | inlineStr 单元格文本保留（t35 新增·先红）：`t="inlineStr"`（文本在 `<is><t>`、不在 `<v>`）输出须含「INLINE-STR-OK-2026」「内联中文」（t=`s` 共享串/数值作对照） | includes | 🔴 红（**t35 实测**：输出 `\| 共享文本 \|  \|` / `\|  \| 42 \|`——inlineStr 单元格全空（流式 xlsxParseSheet inlineStr 分支读 `c.v` 而文本在 `<is><t>`），共享串/数值保留；t34 发现项转契约；样例 sample-inlinestr.xlsx（1,973 B / SHA `90DE7256…`）；修复方向=t36 inlineStr 分支改读 `<is><t>`） |

### 契约组 G3 — xlsx sheet 映射错位（P1 静默错数据；2026-09-08 契约先红）

样例 `sample-shuffle-sheets.xlsx`（workbook 顺序 First→rId1、Second→rId2；rels **反指** rId1→sheet2.xml(内容 BBB)、rId2→sheet1.xml(内容 AAA)；两文件均存在——Excel 拖动标签重排/删表后的真实形态；确定性生成 + manifest 字节锁 2,234 B / SHA `6A8C74C3…`）。
断言语义：sheet 名来自 `xl/workbook.xml` tab 顺序，内容必须按 `xl/_rels/workbook.xml.rels` 的 r:id→Target 映射取——「名 ↔ sheetN.xml」按索引一一对应不成立（当前 `xlsxSelfParse` 按 `sheet{i+1}` 读 → 错位且无 warning = 最危险形态：成功但不正确）。

| 编号 | 断言 | 标准 | 当前（基线 f6dd73d 宿主浏览器实测，t7） |
|---|---|---|---|
| G3-0 | `sample-shuffle-sheets.xlsx` 存在且与 manifest 字节级一致（2,234 B / SHA `6A8C74C3…`） | 静态（字节锁） | 🟢 绿（t7 生成登记；gen:samples 幂等） |
| G3-1 | 输出恰 2 个 `### Sheet:` 分区（First/Second） | deepEqual keys | 🟢 绿（实测分区名 ['First','Second']（+后续 1 分割段）） |
| G3-2 | `### Sheet: First` 段落含 **BBB**、`### Sheet: Second` 段落含 **AAA**（名↔内容按 rels 映射） | includes | 🔴 红（**t7 新增·先红**：实测 First→`\| AAA \|`、Second→`\| BBB \|`——按 sheetN 索引读，名与内容错位；修复方向=读 rels r:id→Target） |
| G3-3 | 无 error/warnings（当前为**静默**错位——错数据无任何提示） | error=undefined + warnings=[] | 🔴 红（**t7 登记**：实测 error=undefined、warnings=[]——正是「静默给错数据」的定性证据；修复属静默纠错，不警告） |

### 契约组 G4 — 损坏 xlsx 越界防护 + xlsx-self backend（2026-09-08 契约先红）

样例 `sample-corrupt-xlsx.xlsx`（113 B / SHA `54F22ECC…`——PK\x03 本地头名 'xl/workbook.xml'（sniff 判 xlsx）+ 中央目录条目 localOff=0x7FFFFF00 **越界** + EOCD count=1；zipEntry 无边界校验 → DataView/typed array 越界）。
断言语义：G4-1 不得透出**裸实现异常**（`Offset is outside the bounds of the DataView` / `Invalid typed array length` / `RangeError` 类——引擎差异同类，断言按类别匹配不绑定单个文案；修复方向=localOff+30 > n 返回 null）；G4-2 自解析路径 backend=`'xlsx-self'`（用户 2026-09-08 确认 §1.7 枚举扩展：`'builtin'|'mammoth'|'pdfjs'|'tesseract'|'read-excel-file'|'xlsx-self'`——当前恒 'read-excel-file' 信息失真）。

| 编号 | 断言 | 标准 | 当前（基线 e420805 宿主浏览器实测，t10） |
|---|---|---|---|
| G4-0 | `sample-corrupt-xlsx.xlsx` 存在且与 manifest 字节级一致（113 B / SHA `54F22ECC…`） | 静态（字节锁） | 🟢 绿（t10 生成登记；gen:samples 幂等） |
| G4-1 | convert(损坏 xlsx) 不得透出裸实现异常（应回退库解析或友好错误） | !match 裸异常类别 | 🔴 红（**t10 新增·先红**：实测 error='转换失败：Invalid typed array length: -2147483309'——本环境 V8 文案与报告实录的 'Offset is outside the bounds of the DataView' 不同（引擎差异），同类裸异常透传；xlsxSheetNames 先于自解析调用未捕获） |
| G4-2 | convert(sample.xlsx) `meta.backend === 'xlsx-self'`（自解析路径如实报引擎） | equal | 🔴 红（**t10 新增·先红**：实测 backend='read-excel-file'——自解析恒报引擎值失真；既有 C 组断言无 backend 引用（登记：无需改既有断言；docs/architecture.md §2 枚举行同步属实现侧/文档侧批次） |

### 契约组 G5 — xlsx 日期格式化（P1；2026-09-08 契约先红）

样例 `sample-numfmt-date.xlsx`（2,260 B / SHA `05565B56…`——styles.xml cellXfs → `<xf numFmtId="14" applyNumberFormat="1"/>`（内置日期 id 14）+ 序列号 45123 / 45292.75；gen-samples 确定性 + manifest 字节锁）。
断言语义（口径 = README「日期/数字格式化」宣称 + 报告「至少 YYYY-MM-DD」）：G5-1 序列号日期输出 `2023-07-16`（45123，报告/Excel 口径确认）与 `2024-01-01`（45292.75 → 2024-01-01T18:00 的日期部分——**任务书「2023-12-02」估值为误**，以 1899-12-30 基准 + 序列号精确计算为准）；G5-2 real-date.xlsx（t="d" ISO）输出含 `2021-06-10` 且不得带时间（当前 `2021-06-10T00:47:45.700Z` 原样 → 红）。实现路径不绑定（numFmt 解析 / 检测日期样式回退库路径 / warning 冒泡——只锁输出形态）。

| 编号 | 断言 | 标准 | 当前（基线 3f93c7d 宿主浏览器实测，t13） |
|---|---|---|---|
| G5-0 | `sample-numfmt-date.xlsx` 存在且与 manifest 字节级一致（2,260 B / SHA `05565B56…`） | 静态（字节锁） | 🟢 绿（t13 生成登记；gen:samples 幂等） |
| G5-1 | numFmt=14 序列号 → YYYY-MM-DD（45123 → `2023-07-16`；45292.75 → `2024-01-01`） | includes ×2 | 🔴 红（**t13 新增·先红**：实测输出 `45123` / `45292.75` 原样、warnings=[]——自解析不读 styles.xml numFmt（静默不满足宣称）；修复方向=numFmt 内置日期 id 14-22 等解析或日期样式回退库路径） |
| G5-2 | t="d" ISO 日期：含 `2021-06-10` 且不得带时间（不得原样 `T00:47:45.700Z`） | includes + !includes | 🔴 红（**t13 新增·先红**：实测输出 `2021-06-10T00:47:45.700Z` 原样带时间——「日期」口径 = 只到天（与 README 表述不符） |

### 契约组 H — corePath 同源 / 零外域字面量 / SW 分段缓存（2026-09-05 新增：契约先红，红线相关）

> ⭐ **2026-10-18 口径收窄一次**：H2 的判定对象从「全部 URL 字面量」改为「**可被自动请求的** URL 字面量」——
> `<a href="https://…">` 为用户主动点击的导航（浏览器不预取、页面不自动请求），从扫描中剥离后再生效；
> 同一 URL 出现在 href 之外（fetch / import / src / 普通字符串）**照样判违约**；白名单域名集**一个没加**。
> 设置页中外部链接的判定见 §6 T-8。

离线契约包括源码检查与 H7 B091 的 SW 事件模拟，均无需浏览器。H3-H6 锁定分段缓存的清单及预缓存方式。卡 058 起 PRECACHE 版本为 v5，卡 096 随 `vendor/dompurify.min.js` 升级 bump 至 v6。

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| H1 | 源码不含 `doc2md.local`（伪域名 corePath = 外域请求违约） | !includes | 🟢 绿（t5 5707557：corePath 同源化 `new URL('./vendor/', location.href)`；patch 降级为外域抛错双保险） |
| H2 | **可被自动请求的**外域 URL ⊆ 白名单（域名级：`schemas.openxmlformats.org`/`www.w3.org` = 解析性命名空间标识符——xmlns/DTD 声明符，非网络请求；从不出现在 fetch/URL 构造；运行时零外发由 C4 兜底）。⭐ **2026-10-18 收窄**：`<a href>` 剥离后判（用户主动导航 vs 自动请求），见 §6 **T-8** | hostname ∈ 白名单（锚点 href 已剥离） | 🟢 绿（**t11 口径修正，见 §6 T-6**；**卡 056 再收窄一次，见 §6 T-8**：设置页 GitHub 外链以 `<a href>` 形式存在 ⇒ 剥离后扫描零命中，白名单域名集未增） |
| H3 | sw.js `CACHE_NAME = 'doc2md-sw-v6'`（卡 096：dompurify vendor 变更 ⇒ bump；仍校验与 PRECACHE 清单一致） | match | 🟢 绿（卡 096 更新：2026-12-12 P1-1 确认准改字面量 `v5 → v6`，校验强度不变） |
| H4 | PRECACHE 不含 OCR 大资源（core wasm ×2 + langs 语言包 ×2） | deepEqual [] | 🟢 绿（t7 新增断言，离线实测通过——v4 起运行时缓存） |
| H5 | PRECACHE 包含应用外壳（index/manifest/图标/4 主库 + pdf/tess worker 入口） | deepEqual [] | 🟢 绿（t7 新增断言，离线实测通过） |
| H6 | SW install 使用 `Promise.allSettled` | match | 🟢 绿（t7 原静态断言，安装失败安全由 H7 B091 覆盖） |
| H7 | sw.js activate 只清理 `doc2md-` 前缀缓存（不误删同源其他缓存） | 前缀过滤 | 🔴 红（**t23 新增·先红**：实测 `keys.filter((k) => k !== CACHE_NAME)` 无前缀过滤——会把同源其他 SW 缓存一并删掉；修复方向=t24 改 `k.startsWith('doc2md-')`） |
| H7 B091 | 必需 PRECACHE 单项 404 或 abort 时，报告失败资源、删除本次新缓存、拒绝安装并保留旧缓存。全部成功时先完整写入独立缓存，激活后才清理旧缓存并接管客户端。 | VM 模拟 install/activate，断言拒绝、缓存内容和调用顺序 | 🟢 绿（原 H7 前缀过滤断言保留） |
| H8 | ocr.js 含 `file:` 检测分支 + 可行动错误文案 | location.protocol + 文案 | 🔴 红（**t23 新增·先红**：实测 ocr.js 无 `location.protocol` 检测、无可行动文案（仅注释提及 file://）；修复方向=t24 `location.protocol === 'file:'` → setStatus/throw 可行动提示（如「OCR 需在 http 服务下使用」）） |
| H9 | sw.js 浮动 `caches.open(...).then(...)` 均链式带 `.catch` | 链式 .catch | 🔴 红（**t23 新增·先红**：实测 2 处（navigate/资源路径）`caches.open(CACHE_NAME).then((c) => c.put(...))` 未接 `.catch`——v3 有 catch、v4 重写丢失（备注：断言用精确链式匹配，不误吞外层 fetch 的 .catch）；修复方向=t24 补链式 `.catch`） |
| PWA 离线升级 | 旧 worker 接管首屏或新 worker 已激活时，从作用域根目录、清单地址及其带查询参数的地址在线更新后，两份离线入口内容一致。断开站点而 OCR 端点仍可用时，预览与实际下载的 Markdown 只能包含本地回退正文。安装不得沿用 HTTP 缓存中的旧首页，已下载的同版语言包仍可离线读取。 | `pwa-upgrade.test.mjs` 真实浏览器、子路径和独立回环服务，另测无关导航及 500 不覆盖首页 | 浏览器 |
| H10 | sw.js **导航分支**：`cache.put` 前须有 `res.ok` 判断（非 2xx 不得缓存——404/500 离线回放） | 导航块内 ok 先于 put | 🔴 红（**t10 新增·先红**：实测导航分支（`req.mode === 'navigate'`）写缓存无 `res.ok`（资源分支已有 `if (res.ok)`，导航分支缺失——修复=同款一行包裹；报告 §2.5）） |
| H11 | `docs/licenses.md` 登记 vendor/cmaps 许可（cmaps + Adobe——168 个 .bcmap + LICENSE 随库分发义务） | includes ×2（cmaps/Adobe） | 🔴 红（**t10 新增·先红**：实测 licenses.md 无「cmaps」/「Adobe」——pdf.js 官方 cmaps 资产未登记（「逐库一手证据」纪律缺口；修复=补 1 行条目，注明 Adobe 1990-2009 可再分发条款；报告 §2.1 合规）） |
| H12 | `.github/workflows/deploy-pages.yml` 不得以 `path: .` 整仓部署（显式站点白名单） | !includes 'path: .' | 🔴 红（**t10 新增·先红**：实测 `path: .`（第 32 行）——tests/data（外部样例）与 docs/ 随 Pages 公开；用户 2026-09-08 确认 §2.2「部署白名单」方案；修复=显式白名单：index.html/vendor/langs/icons/manifest/sw/.nojekyll 等必要项） |

### 契约组 I — docx 图片全抽取 + 导出二选一（2026-09-05 新增：契约先红；**2026-09-07 口径更新：方案 A 约定**）

样例 `sample-images.docx`（image1.png **7,982 B <100KB** + image2.png **786,738 B >100KB**；两图大小分居旧阈值两侧 = 「全抽取无残余内嵌」的锚；均无 descr（空 alt → 文件名口径）；文档序 = small 图先、large 图后；确定性生成 + manifest 字节锁 795,623 B / SHA `290192AF…`）。
**图片导出约定**
- **阈值 0 = 全抽取**：所有图片（不分大小）一律抽取为 assets/ 附件 + md 相对路径引用；废止旧 ≤100KB 内嵌分支——旧 I2「小图内嵌 ≥1」、I4「data:image 恰 1」与方案 A 冲突 → **废止**（替换为 I1 计数 0）。
- **导出二选一**：默认 .md+图片 zip（md 与全部 assets 成对）/ 可选单文件 md（图片内嵌 base64 自包含）；预览与导出分离。
- 命名规则沿用现有 docxSafeBase：`assets/<docBase>-<N>.<ext>`，N = 文档序（1 起），ext 按内容类型映射。

| 编号 | 断言 | 标准 | 当前（基线 8c17b1d 宿主浏览器实测，t1） |
|---|---|---|---|
| I1 | 全抽取：markdown 不含 `data:image` 字面量（阈值 0——<100KB 小图也不得内嵌） | 计数 === 0 | 🔴 红（**t1 更新·先红**：实测 1 处 data URI（small 图 7,982 B，`![small](data:image/png;base64,…)`）——旧 ≤100KB 内嵌分支；方案 A 全抽取后应 0） |
| I2 | 引用格式与顺序：恰 2 个 `![alt](assets/sample-images-<N>.png)`，N = 文档序（small→1、large→2；docBase = docxSafeBase、ext = 内容类型映射） | deepEqual | 🔴 红（**t1 更新·先红**：实测 refs = [`![small](data:… 10,666 字符)`, `![large](assets/sample-images-1.png)`]——小图内嵌 + 大图序号 1；期望 small→1/large→2 全量 assets 引用。旧 I2「小图内嵌 ≥1」已废止） |
| I3 | `meta.assets` 全量清单：恰 2 项（name/size 按文档序——2 图全部抽取） | deepEqual | 🔴 红（**t1 更新·先红**：实测 1 项 `assets/sample-images-1.png` / 786,738 B——只抽取 >100KB 的；期望 2 项 [7,982, 786,738]） |
| I4 | 导出契约·两入口：下载区（.card-actions）恰 2 个下载事件，产物 .zip（默认=primary 主入口）与单文件 .md 各一 | 功能识别（download 事件） | 🟢 绿（**t1 登记·结构门**：现 UI 已有 zip（primary）+ 下载 .md 两个下载入口（DOM 实证：`[📦 下载 .md + 图片（zip）/ primary`、`📋 复制 Markdown`、`⬇ 下载 .md`]）——「单文件内嵌」语义由 I6 判定（旧“下载 .md”未内嵌 → I6 红）；实现方更换主入口呈现样式须先确认（默认=primary 标称）） |
| I5 | zip 默认内容：含 `sample-images.md` + `assets/sample-images-1.png` + `assets/sample-images-2.png` 成对；zip 内 md 无 data:image | readZip entries | 🔴 红（**t1 新增·先红**：zip = ta.value（含 1 处 data URI）+ meta.assets（1 项）→ 必缺 assets/sample-images-2.png 且 zip 内 md 含 data:image——旧实现小图未入 zip（被内嵌）；E2E 下载件断言在 Playwright 环境（CI/用户机）真实运行） |
| I6 | 单文件内嵌行为：md 内 `](assets/` 全部替换为 `](data:`（data:image ≥2、无 assets 相对引用、令牌保留——自包含） | !includes + 计数 ≥2 | 🔴 红（**t1 新增·先红**：实测「⬇ 下载 .md」产物 = 原始 md（ta.value 直传）：含 `](assets/sample-images-1.png)` 且 data URI 仅 1 处——无内嵌替换；单文件导出（自包含）待方案 A 实现） |
| I7 | 全部 alt 不含「图片包含」「AI 生成」（×Word AI 描述；口径 = 文件名/题注/空 alt） | !includes | 🟢 绿（**t1 保留登记**：实测 alt=['small','large']（docPr 名去扩展名）——原 I5 序号顺延） |

### 契约组 I2 — 图片 alt 的连续空白折叠（卡 006；2026-09-20 契约先红）

图片描述中的括号和空白可能改变 Markdown 结构。测试应同时核对嵌套定界符和转义后的文本。

根因（**两条入口，不许只测一条**）：① `src/docx.js` `docxAltFromName` 只有 `.trim()`（只削首尾），内部 `\n\n` 原样进 `![alt](src)`；② `src/html2md.js` `imgFrag` 只把 `]` 转义成 `%5D`，**同样没处理空白** —— 而 docx 路径的 alt **最终也经它**产出（mammoth → HTML `<img alt>` → `htmlToMarkdown`）⇒ 两条入口是同一条链。

口径：连续空白（含 `\n` / `\r\n` / `\t` / 多空格）**压成单个空格** —— ① **不删除**（保住无障碍信息）② **不留多个** ③ 产物里 `![alt](src)` **必须单行**。⚠️ `html2md` 侧**只折叠、不裁剪首尾**（裁剪会动到"无换行输入"的字节；docx 侧的首尾 trim 是它本来就有的口径）。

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

回归样例包含 15 张图片，替代文本含空行。每个引用均应保持在一行内，并能在预览中还原。

### 契约组 J — docx OMML 公式 → LaTeX 标记（2026-09-05 新增：契约先红 t4；backlog #LaTeX）

样例 `sample-math.docx`（`<m:oMath><m:r><m:t>x²</m:t></m:r></m:oMath>`，gen-samples 确定性）。
断言语义：输出含 `$…$` 或 `$$…$$` 围栏且内容含 `x²` 或 `x^2`（宽松：不绑定 OMML→LaTeX 转换细节）。

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| J1 | LaTeX 围栏公式存在 | match `/\$[^$\n]*x\^?2[^$\n]*\$/` | 🟢 绿（t6 413dcbc：占位令牌法 + texText 上标归一化；独立验收实测 `公式样例：$x^2$`） |

### 契约组 K — 富文本边界快照 + PDF 粘连/行序（2026-09-05 新增：契约先红 t14 + t17 k7；第三方复审报告 §1.1-1.5/1.7 + t16 发现②）

覆盖表格嵌套、数学结构及转换器边界。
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
v1 范围不含 .doc（确认红线 6 = PDF/DOCX/XLSX/图片/TXT·HTML 5 类）——**本组锁的是「用户得到友好指引而非困惑」**：失败时必须说清「怎么办」（另存为 .docx）。
断言语义（宽松处注明）：O2 只锁用户可见文案（error 同时含「另存为」与「docx」），不绑定实现位置（sniff 新类型 or convert 级检查）；e5 锁「.doc 不得判回 text」（判 text = 乱码「成功」）。

| 编号 | 断言 | 标准 | 当前（基线 b43a6ba 宿主浏览器实测，t4） |
|---|---|---|---|
| O1 | `sample-legacy-doc.doc` 存在且与 manifest 字节级一致（512 B / SHA `A899FB44…`）+ 前 8 字节 = OLE2 魔数 | 静态（字节锁 + magic） | 🟢 绿（t4 生成登记；gen:samples 幂等） |
| O2 | convert(.doc) 失败响应同时包含「另存为」与「docx」（≈“老版 .doc（Word 97-2003）暂不支持，请用 Word/WPS 打开后另存为 .docx 再转换”） | includes ×2 | 🔴 红（**t4 新增·先红**：实测 error='无法识别的文件类型'——无「另存为」/「docx」；sniff 对 OLE2 判 unknown(binary)） |
| O3 | OLE2 通用口径（2026-09-08 口径更新）：OLE2 + 命名 `book.xls` → 错误含「另存为」与「.xls」（OLE2 是 .doc/.xls/.ppt/加密 Office 公共容器——不得误导为「老版 .doc…另存 .docx」） | includes ×2 | 🔴 红（**t10 新增·先红**：实测 error='老版 .doc（Word 97-2003）暂不支持，请用 Word/WPS 打开后另存为 .docx 再转换'——含「另存为」但无「.xls」（book.xls 被提示另存为 .docx = 误导）；修复方向=通用文案） |
| E5（E 组追加） | OLE2 魔数 `D0CF11E0A1B11AE1` 不得判回 text（允许 unknown/doc——机制不绑定） | allowedTypes + notType | 🟢 绿（t4 新增·登记：实测 type='unknown'/detail='binary'——二进制启发式已兜住；守护「乱码成功」回归；**t10 口径补充**：允许集合加入 'ole2'） |

### 契约组 P — PDF 质量门与 OCR 失败兜底（P1 误杀 / P2 兜底；2026-09-08 契约先红）

样例：`sample-symbols.pdf`（613 B / SHA `3432DDE2…`——文本层完全有效、纯 ASCII 符号 `~^&*+={}<>|/@#$`×2（26 字符 >10）；当前 textQualityRatio 的 GOOD 集不含符号 → 有效占比 0 → **误触发 OCR** → file:// 下整篇失败）；`sample-lowtext.pdf`（652 B / SHA `0F714EB0…`——Type1 `/Encoding /Differences[ 80 /uniE050 ]` → pdf.js 抽取 **U+E050×8**（私用区 E000-F8FF = 任何质量门（含报告修复方向「只把私用区/替换符/控制符记 garbage」）都判 garbage → 必走 OCR 分支）——「OCR 引擎不可用时保留文本层」的确定性复现场景）。

| 编号 | 断言 | 标准 | 当前（基线 f6dd73d 宿主浏览器实测，t7） |
|---|---|---|---|
| P-0 | 两样例存在且与 manifest 字节级一致 | 静态（字节锁） | 🟢 绿（t7 生成登记；`sample-symbols.pdf` 613 B / `3432DDE2…`；`sample-lowtext.pdf` 652 B / `0F714EB0…`） |
| P1 | 纯符号文本层不得走 OCR：convert 成功 + backend=`pdfjs` + warnings 无「OCR」+ 符号原文保留 | 状态 + includes | 🔴 红（**t7 新增·先红**：实测 backend=**tesseract**、warning「书中有 1 页无有效文本层，已用 OCR 识别」、输出为 OCR 乱码（`AE +={(}<>|@…`）——纯符号文本层被质量门误判 garbage → OCR 误杀；修复方向=判类改 Unicode 属性/私用区+替换符+控制符记 garbage（报告 §1.2）） |
| P2 | OCR 引擎不可用兜底：file:// 页面（getOcrWorker 同步 throw）下 convert(sample-lowtext.pdf) 成功 + 文本层原文保留（U+E050）+ warnings 含「保留原文本层」 | error=undefined + 计数 + includes | 🔴 红（**t7 新增·先红**：实测（file:// 宿主页面）error='转换失败：file:// 直接打开时 OCR 不可用……'、markdown 空、warnings=[]——ocrPageToText 未捕获 getOcrWorker throw → 整篇失败；修复方向=每页 OCR try/catch 失败保留文本层 + warning（报告 §1.2）） |
### 契约组 Q — 预览截断 1MB + 单文件内嵌上限 20MB 自动切 zip（2026-09-08 约定 T-7；契约先红）

口径（约定 T-7）：① **预览截断 1MB**——textarea 只渲染前 1,048,576 字符 + 尾部提示行「（预览已截断，完整内容请复制/下载）」，**不加「查看完整」按钮**；复制/下载仍为完整内容（预览与导出分离，沿用 I 组③）。② **单文件内嵌上限 20MB**——assets 总字节 > 20MB → 「下载 .md（图片内嵌）」**自动改用 zip 下载**（.md + assets 成对）+ 状态提示含「超过内嵌上限」。

样例：无新增样例——Q1/Q2 用测试内合成 1.25MB 文本（`setInputFiles({ buffer })`，不入库、不进 manifest）；Q4 复用 `sample-images.docx`（786,738 B 图 > 压低的 1000 B 上限，验证超限分支）。

| 编号 | 断言 | 标准 | 当前（基线 da755f9，契约先红） |
|---|---|---|---|
| Q1 | 预览截断：>1MB 文本 → textarea 长度 ≤ 1MB + 提示行、含固定提示文案、头令牌保留、尾令牌不出现 | 长度 + includes | 🔴 红（**先红**：当前 textarea 全量灌入——长度 = 全文 ≈1.25MB、无提示行） |
| Q2 | 导出仍完整：点「下载 .md」→ 产物含尾令牌 + 正文填充字符 ≥ 1,248,576 | includes + 计数 | 🔴 红（**先红**：当前 `ta.value` 直传；截断落地后仍须完整——Q1 未绿则本项无意义） |
| Q3 | 内嵌上限默认口径：`window.__doc2md.embedMaxBytes === 20 * 1024 * 1024` | 严格相等 | 🔴 红（**先红**：页面无 `embedMaxBytes` 挂钩） |
| Q4 | 超限自动切 zip：上限调至 1000 B → 单文件导出产物 `.zip`（md + 2 assets 成对）+ 状态提示含「超过内嵌上限」 | 后缀 + readZip + includes | 🔴 红（**先红**：当前无上限判定，产物恒为 .md 内嵌） |

### 契约组 G6 — xlsx rels Target `../` 相对路径（2026-09-09 契约先红）

口径：OOXML 的 rels Target 以 `xl/` 为基准，允许 `../worksheets/sheet1.xml` 这类相对形态（第三方工具会多带一层 `../`）。实现须先归一化 `./`、`../` 段再按 `xl/` 补全，使自解析路径（流式/日期/截断精度）对该形态同样可用；仍命不中 zip 条目时才回退库路径。

样例：`sample-rels-dotdot.xlsx`（1,922 B / SHA `478AD123…`——单 sheet `DotDot`，worksheet Target=`../worksheets/sheet1.xml`；gen-samples 确定性生成 + manifest 字节锁）。

| 编号 | 断言 | 标准 | 当前（基线 f5aed38，契约先红） |
|---|---|---|---|
| G6-0 | 样例存在且与 manifest 字节级一致 | 静态（字节锁） | 🟢 绿（本批新增登记） |
| G6-1 | 内容正确：转换成功 + 含 `### Sheet: DotDot` 与令牌 `DOC2MD-RELSDOT-2026` | error=undefined + includes | 🔴 红（**先红实测**：`转换失败：文件已损坏或不是有效的 Excel 文档（zip/解析失败）`——**库回退路径同样读不了 `../` 形态**，故本条不是「降级」而是**用户可见失败**；第七轮报告 §2.2「影响」低估，本表按实测口径登记） |
| G6-2 | `backend='xlsx-self'`（../ 归一化后走自解析） | 严格相等 | 🔴 红（**先红实测**：`backend=null`——`xlsxWorkbookMap` 拼成 `xl/../worksheets/sheet1.xml` → zip 精确匹配失败 → 抛错 → 回退库路径同样失败 → 整篇失败） |
| G6-3 | 无 error/warnings | deepEqual [] | 🟢 绿（失败路径下 `meta.warnings` 仍为 `[]`——本条不区分红绿，仅守「正常文件无提示」） |

### 契约组 G8 — 库回退路径「降级可见性」+ sheet 名退化（卡 005；2026-09-19 约定三条口径；2026-09-20 契约先红）

口径（写死）：① **静默降级 → 明确警告**，且必须进 **`meta.warnings`**（机器可判通道，不是只在 UI/console）；② `<cellXfs>` 缺失相关的**日期**问题**只加 warning、不改回退逻辑**；③ sheet 名（007）与丢列可见（004-b）**同批**。

回退行为：回退到 `read-excel-file` 后，输出表宽由 **`<dimension ref>`** 决定 —— 库内按其后角开网格、越界单元格静默丢弃（`b<u&&m<a&&(l[m][b]=y.value)`）⇒ 真 6 列只出 3 列；且 `map` 失败分支传 `[null]` ⇒ **sheet 名一并丢失**（输出 `### Sheet: Sheet1`）。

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

数值显示回归测试覆盖二进制浮点表示产生的十进制长尾。

根因（**实测**）：夹具 XML 里存的就是长形态，快速路径**忠实读出**（`serialDateOrRaw` 直接返回字面量）⇒ 可读性回退；**旧库路径做过数值归一**（`read-excel-file` 转 JS number，`String(number)` 即短形态）。

**显示精度与表格结构的验证**
1. **四档夹具里有没有浮点长尾？** ⇒ **有**（窗口 = 输出的前 1000 行）：`1-small` **266** 个 · `2-mid` **0** 个 · `4-mid-large` **3,039** 个 · `3-big` **3,039** 个 ⇒ **A5 走「新值 + 逐档说明」分支**（见 §2 契约组 Y 的「口径变更登记」）。
2. **「50 行」是什么？** ⇒ **`4-mid-large`/`3-big` 的 R 列恰好 50 个长尾单元格**（行 38, 98–101, 187, … 975；首例 **`R38 = 34.200000000000003`**）—— 与手机侧「50 行」**逐字对上**。⚠️ 同两档 D/J/K 列另有 ≈2,989 个长尾，但它们是 **17 位日期序列号 + 日期样式** ⇒ 走日期路径、**不受本规则影响**。

**口径（写死，断言即规格）**：

| 输入 | 判定 | 输出 |
|---|---|---|
| 十进制**有效数字 > 15 位** 且**含小数点** | 表示噪声 | **15 位有效数字**形态：`String(Number(Number(v).toPrecision(15)))` |
| 有效数字 ≤ 15 位 | 真精度/常态 | **原样**（含 `1.0` / `0.0000001` / `1e-7` / 14 位真精度） |
| **整数**（无小数点） | —— | **一律原样**（20 位整数也不动 —— >2^53 改写即撒谎） |
| 日期样式命中 | —— | 走 `excelSerialToDate`（**本规则不介入**） |

⚠️ **为什么用「15 位显示」而不是更窄的「无损 round-trip」规则**：规格 A4 明确要求 `0.30000000000000004 → 0.3`，而该字面量与 `0.3` **不是同一个 double** ⇒ 任何只做无损 round-trip 的规则都产不出 `0.3` ⇒ **规则被 A4 钉死**。代价（**已登记**）：16–17 位字面量的第 16 位起按显示舍入（如 `3.141592653589793 → 3.14159265358979`）—— 这正是 Excel 的 15 位精度显示模型。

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
| R3 | **图片路径端到端**（2026-09-15 新增；真机验收驱动）：页内把 `window.Tesseract` 换成假 worker（返回 OCR 形态原文 `'湖南 新 晃 侗 族 自治 县'`）→ canvas 造最小合法 PNG → 走**真实** `convert()`（类型嗅探 → `imageConvert`） | 输出 === `'湖南新晃侗族自治县'`（图片 OCR 文本同样合并） | 🟢 绿（**先红实测 2026-09-15**：`actual '湖南 新 晃 侗 族 自治 县'`——`imageConvert` 漏接；两相记录记录于 2026-09-15 条） |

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

**范围说明（未断言、已知限制）**：① CSS `text-decoration: line-through` 目前不产出 `~~`（待确认，见规范清单 §3-1）；② OOXML **双删除线 `w:dstrike`** 不产出 `~~`——上游库只读 `w:strike`，属库侧限制（规范清单 **S5**）——**2026-09-11 起 S5 已定稿为独立断言组**，见下方「格式规范符合性 S5」小节。

### 契约组 S — 格式规范符合性 S3：表格列位置（2026-09-10；机制见 `docs/spec-conformance-tests.md`）

口径：① OOXML `<c r="C2">` 的 `r` = 单元格引用，**列位置由 `r` 决定**——稀疏行按列号补空、行内乱序也按列号归位；`r` 缺失或超 XLSX 列上限（16384）回落文档序。② HTML `colspan`（GFM 无合并结构）= **内容放首列、其余补空**；列数上限 `MAX_COLSPAN = 100`；既有「合并单元格」告警保留。实现 = `src/xlsx.js` `parseCellAttrs`/`parseCellAt` 增 `r` + `rowToTexts` 按列号放置（`colIndexOfRef`/`refLetterValue`）；`src/html2md.js` `spanOf` + `rowCells` 补空列。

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

口径（编码规则 A **全篇判定**；**2026-09-15 收尾批把阈值 2/10 → 3/4**）：`decodeText` 的编码判定改为全篇——UTF-8 fatal 快检先行（合法即返回，零额外成本），非法才做全篇 U+FFFD 计数；**结构判据门 = `fffd ≥ 3 && nonAscii > 0 && fffd × 4 ≥ nonAscii`**（阈值来由 = 三套阈值 × 17 例实测矩阵）；「gb18030 侧 FFFD 严格更少才采用」的次级比较不变（F 组 F1–F7 语义不动）。实现 = `src/sniff.js` `decodeText`。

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
| S4-14 | 收尾批 · **边界登记**：2 字节单汉字 GBK（`中` = D6 D0） | floor=3 下**不再回退**：输出 = 2 个 U+FFFD、不含「中」 | 🟢 绿（**行为变更已登记**——与「2 处损坏」计数签名不可分，理由记录于 2026-09-15 条） |

> **S4-8..S4-14 的样例形态（2026-09-15 收尾批）**：全部**页内现造、不入库样例**（与 S4-5/6/7 同规格，零仓库体积增长）。

### 契约组 S — 格式规范符合性 S5：OOXML 双删除线 `w:dstrike`（2026-09-11；机制见 `docs/spec-conformance-tests.md`）

口径：docx 预处理把自闭合 `w:dstrike`（无 `w:val` 或 `w:val` 非 false/0/off）归一为 `w:strike`；`w:val="false"/"0"/"off"` 的 dstrike 语义 = 关闭，必须原样保留（不得产出 `~~`）；原始字节不含 `w:dstrike` 时零额外解包/改写。实现 = `src/docx.js`（复用既有 fflate 解包→改写→重打包流水线）。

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

**先红 / 实测说明**：A1–A4 的 PDF 算子机制见 `src/pdf.js` 注释与 `tests/gen-samples.mjs` 的 `V014_PDF_STREAMS`；
用例涵盖文本层中孤立符号的提取与保护。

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
| V6-2 | 输入流 `U+0000`（**现状锁**） | 当前**被丢弃**（`A` + U+0000 + `B` → `AB`）；规范要求 `U+FFFD` | 🟢 现状锁（2026-09-14 实跑真值 = `AB`）；低优先级规范偏差已登记，**本批不修** |
| V6-3 | `&#x;`（缺失位数）（**现状锁**） | 当前输出 `U+FFFD`（`A` + `&#x;` + `B` → `A` + U+FFFD + `B`）；规范要求原文回填字面 `&#x;` | 🟢 现状锁（2026-09-14 实跑真值 = `A` + U+FFFD + `B`）；低优先级规范偏差已登记，**本批不修** |

**范围说明**：① V1/V2 不绑定实现路径（结构校验写法自由），只锁「负例判 text、正例仍判 image/pdf」；
② V3 只要求大写标签/属性命中（不要求扩展 charset 表）；③ V5/V6 走 `htmlToMarkdown`（HTML 引用路径 =
`DOMParser`）——docx/xlsx 自解析路径的实体语义另由 V6-3 注释说明，不在本批断言内；
④ V1–V4 的**先红**由本机离线（`node` 直跑 `src/sniff.js` / `decodeText`）与样例静态推导登记；V5/V6 于 **2026-09-14 统一实跑**。
**批 3 已实现（提交 B `fc6cfa8`）→ 本组现为全绿**：V0 / V1-1 / V1-2 / V2-1 / V2-2 / V3 / V4 / V5-1 / V5-2 / V6-1 全 ✔
（2026-09-15 全量复跑实测：**233 tests / 231 pass / 0 fail / 2 skip**——2 处 skip 为不入库的第三方样例 real-cid-paper 相关组）；
V6-2 / V6-3 按实测真值收敛为**现状锁 + 规范偏差登记**，**非缺陷**。

### 契约组 W — OCR 输入质量：预缩放 / 版面模式 / 质量信号（v0.1.6，2026-09-15 真机 4 张样张实测驱动；契约先红）

图像 OCR 处理顺序和质量提示要求如下。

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
**未进快契约（登记）**：真 OCR 的端到端**效果**不入快契约（保确定性与时长 ~51s）——契约组只锁「配置 + 行为契约」，端到端由离线验证与独立验收覆盖。

### 契约组 X — OCR 方向重试（v0.1.7，2026-09-15 产品路径实测驱动；契约先红）

**根因（实测）**：tesseract 的 AUTO 版面分析**只认一个旋转方向** —— 同一张接近真实比例的页面夹具（10 行中文，旋转后 1900×1400，与真机旋转照片同形）：顺时针转 90° → CJK **118/123**（可读）；**逆时针转 90° → CJK 7**（整篇乱码，conf 24）。产品路径（真 chromium + 真 OCR）复现一致，且对失败方向**再顺时针转 90°** 即读回（CJK 118）。

**口径**：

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
**副作用（已实测，约定接受）**：坏例耗时约 **1.75×**。
**过程教训（登记）**：首次产品路径验证**被 Service Worker 的离线回退骗过**（本地服务未起来时 SW 用预缓存旧 `index.html` 顶上，页面正常但跑的是旧代码）→ 换端口（新 origin）后无干扰；另：最初的自造夹具（单行、22:1 长宽比）两个方向都失败，**差点得出"方向无关"的错误结论** —— 夹具保真度决定结论正确性。

### 契约组 Y — 大文件路径：产物守卫（先绿）+ 解析量/耗时（先红）

桌面浏览器历史测量如下。
`4-mid-large`（35.9 MB / 25 万行）**55–67 s** · `3-big`（47.4 MB / 43.6 万行）**69–99 s**，浏览器私有提交**增量 +6.4–7.4 GB**；
而 `1-small`（154 KB）与 `2-mid`（773 KB）**22–25 ms** 秒过（D4 指名口径下页面内存 **6–7 MB**）。

| 断言 | 内容 | 性质 | 当前状态 |
|---|---|---|---|
| **Y1** | 四档 md **字节 + SHA256** = 冻结基线（D1：产物逐字节不变） | **先绿守卫** | ✅ **绿**（小档基线 2026-09-18 沿用；**大档 2026-09-19 重冻**，见下「口径变更登记」） |
| **Y2** | `meta.scan.bytes ≤ 8 MB` 且两档差 ≤ 10%（D2，证明"与规模无关"） | **先红** | ✅ **绿**（2026-09-19 流式化落地；实测两档 `802,816 B`（Node）· 浏览器 3-big `851,968 B`，**差 0%**） |
| **Y3** | 25 万 / 43.6 万两档 `convert < 5000 ms`（D3） | **先红** | ✅ **绿**（2026-09-19 实测：浏览器 3-big **441–535 ms**、Node 44–85 ms；旧值 55–99 s） |
| **Y4** | 负对照：切回旧实现后 Y2/Y3 必红，随后完整还原 | 手工 | 手工负对照（在隔离环境回退流式实现并复跑 `npm run test:fixtures` 验证 Y2/Y3 必红） |

**冻结基线（2026-09-20 卡 007 再冻：三档变、一档不变）**：
`1-small` **61,990 B** / `0B48F22474116D5CEFC2D8A615D49C013DB0722F19794AB1409BC0555D8950EE` ·
`2-mid` **23,611 B** / `BD38B16DFE570EFA811819F4DB7E878EB1CB0E0A7B2BA3C35A5249FEB6661F04`（**一字不变**）·
`4-mid-large` **352,023 B** / `37FE03E76A13999D93B16B8E90B6013D82360F3CB8621D3337E2CE10A1B2F381` ·
`3-big` **352,027 B** / `2D064C9304FFBA22D33E373CE3C09F6CE6C153D6388FB683E778251290A0AF59`。

**2026-09-20 数值显示规则变更**：渲染层开始把
「有效数字 > 15 位」的数值字面量按 **15 位有效数字**显示（治浮点长尾，见 §2 **契约组 G9**）⇒ 三档产物字节变、**一档不变**：
`1-small` 66,140 → **61,990**（−4,150 B；窗口内 **266** 个长尾，**259 个在 C 列**）·
`2-mid` **0 B**（窗口内长尾 **0 个** ⇒ 天然干净对照）·
两档大档各 **−732 B**（窗口内长尾 3,039 个，但 **D/J/K ≈2,989 个是 17 位日期序列号 + 日期样式 ⇒ 走日期路径、不受影响**；
真正变的是 **R 列 50 个** —— ⭐ **正是卡 002 记的「50 行」**）。**旧值（66,140 / 352,755 / 352,759 与三个对应 SHA）保留作历史，勿再当基线引用。**
> 验证显示精度时，需对照原值、格式化结果和单元格位置。
> 比较过程中保持四档夹具字节不变。

⚠️ **口径变更登记（2026-09-19，约定「选项 1」；卡 002）**：两档**大夹具的原冻结值（`4-mid-large` 339,912 B /
`F90DCE36…` · `3-big` 352,029 B / `C2C41F5A…`）是「库回退路径」（`read-excel-file`）的产物** —— 撤 4 MB 护栏前
`sharedStrings` compSize 16.4 / 10.4 MB > 4 MB ⇒ 自解析路径 throw ⇒ 走库路径。**撤护栏（本卡明文要求）后大档改走
流式快路径**，而两条路径对这些文件**本来就不等价**：`4-mid-large` 表宽 **18 → 22 列**（1001 行里 **951 行前 18 列
逐字符相同**，另有 3 行在 20+ 列有真实数据）。
⚠️ **2026-09-19 实测更正**：初判写成「快路径按 **`c@r` 列号归位**（2026-09-10 确认、组 S3 守着）造成的**语义差异**」；**实测根因是旧路径丢数据** —— 夹具**声明** `<dimension ref="A1:R250001"/>`（18 列）而**实际存在 A–V（22 列）单元格，且 S–V 四列有真值**（实测首行 `DRIVECAPACITY=482547666944` / `FREESPACE=244628843904` / `USEDSPACE=458084823040` / `RESERVEDSPACE=5499568128`），**旧路径按声明宽度取宽 ⇒ 静默丢弃 4 列真数据**，快路径按实际单元格算宽 ⇒ **找回**。
四档样例的流式解析与原快速路径输出逐字节一致。旧回退路径存在丢列问题。样例单独保存在本地，
可用环境变量 `DOC2MD_BIG_FIXTURES` 指向仓内或仓外目录。仅 `npm run test:fixtures` 运行本组，
缺少任何一档均失败。命令将组壳与 Y1–Y3 的 TAP 对照 `docs/BASELINE.json` 中的 `local_with_fixtures`。
日常 `npm test` 与 CI 始终整组跳过 Y，按 `ci_clean_checkout` 对账。历史记录中带夹具全量的数字不再适用。

⚠️ **D4（内存）不在本组**：其指名口径 `performance.measureUserAgentSpecificMemory()` 需 `crossOriginIsolated`（COOP/COEP 响应头），
而 `tests/lib/server.mjs` 未开 ⇒ D4 按「**修后再测**」处理（小档地板已实测 6–7 MB，200 MB 目标站得住）。
⚠️ **Y1 基线是「本构建」产物**（含首行截断注释，L4c 形态①）：实测**跨环境确定** —— 手机侧旧构建产物 = 本基线**剥离首行注释后**逐字节相同（差 115 B，已完证）。

### 契约组 Z2 — 「保存」环节的原生/浏览器分流（卡 010；2026-09-20 契约先红）

来源：卡 008 的实测输入 —— **`A4 ❌ 红`**（Capacitor WebView 里 `<a download>` **静默无反应**；源码级根因 = `com/getcapacitor/**` 无 `DownloadListener`，`Download/` 里没有任何产品写出的 `.md`）+ **`A7 ✅`**（原生插件骨架 `Doc2mdNative.saveText` 已能写进 MediaStore.Downloads）。卡 010 约定 **A**：**Web 侧 feature-detect**（行为差异写在 `src/` 里可读），**Web 行为不变**。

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

⚠️ **证据分层（规格 A4 明文要求 —— 别把「CI 绿」当成「APK 通了」）**：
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
> Z3-2 覆盖原生保存 ZIP 的分支和失败处理。

### 契约组 Z4 — 保存反馈必须落在**当前视口内**（卡 011 **第三轮** · `A10`；2026-09-21 契约先红）

来源：**用户真机实测打回**（规格「修订记录 #2」原文）——「这个下载反馈不明显，**以保存那行字太小**，而且**我试了多个文件**，以保存那个**在最上面的文件的上方，根本看不见**，要**滑屏幕到最上面**才看得到那个小字」。

⚠️ **本组存在的原因 = 上一轮的判据不够**：`A8` 只写了「**可见**成功提示」—— **"可见"没定义相对谁**；而第二轮的验收样本恰好是**单文件**（页面短到不用滚）⇒ **条件绕过了缺陷**，于是"三面全绿"与用户的感受**同时为真**。⇒ 本组把「**可见**」口径钉死为「**落在 `window.innerHeight` 内**」，并且**必须先造出用户的现场**（多文件 + 滚到底）再断言。

**口径（写死）**：
- **载体**：`fixed` 定位的浮层（**Material Snackbar 形态**：底部 · 浮于内容之上 · 单行 · 自动消失 6000ms），**自己写不引库**（需求只有 1 成功 + 1 失败文案，候选库的可配置性一条都用不上；引库还要过 `licenses.md` + 交付面审计 + APK 体积三道门）；**样式写在 `src/ui.js` 里懒创建**，**不动 `src/template.html`**（那是两端共享模板，加原生专用 CSS = 动了 Web 的样式表）。
- 原生端提供保存结果提示。Web 端保留浏览器自身的下载反馈，避免重复提示。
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

在 Android 上核对文件选择器、页面可用高度和系统栏。APK 内的页面应与对应构建一致。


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

来源：批次 2 的门面改造（设计输入 = 原型 v8；用户 2026-10-18 确认：三 Tab、Tab 名「文件」、外观三档、落点文案）。本组把「首屏长什么样」从设计输入变成**可判条件**。

**口径（写死，三条防「测到 DOM 没测到人眼」）**：

- **「首页不含版本号」只能按面板判**：SPA 只有一份 DOM，`#panel-settings › 关于` 本来就含版本 ⇒ 断言 = `#panel-convert` 文本不含版本 **且** 全页没有 `<footer>`；⛔ 不能按整页文本判。
- **「无虚线拖放框」= 元素仍在、样式不是虚线**：`#dropzone` 不能删（`app.js` 的点击/拖放接线挂在它上面，本卡 inScope 不含 `app.js`），断言取 computed `border-style` 不含 `dashed`。
- **「跟随系统是真监听」必须动态验**：停在「跟随系统」时用 `emulateMedia` 翻系统色，`data-theme` 必须跟着变；选「浅色」后系统转深色**不得**覆盖用户选择。

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| Z6-0 | 底部导航 `role="tablist"` + 恰 3 个 `role="tab"` + 每个 tab 有 `aria-controls` | 源码静态 | ✅ 绿（**先红**：`源码没有 role="tablist" —— 三 Tab 骨架未落地（改前实测 0 命中）`） |
| Z6-1 | 三 Tab 可切换：`aria-selected` 与面板 visible 同步；左右方向键可切；面板有 `role=tabpanel` + `aria-labelledby`；**卡 068 起**：切页按 Material **fade-through**（旧 90ms 出 → 新 210ms 进，两页不重叠；退场层 `pointer-events:none`、`inert`），断言在过渡落定（含动画全结束）后仍须**唯一面板可见且 active 面板 opacity=1**；`#navMarker` 单枚胶囊宽度 = 当前 Tab 宽 − 4、左缘 = Tab 左缘 + 2（280ms 横移后量）；**退场层必须保持原 rect + display**（去掉 `.active` 先重排会闪旧布局；且必须**先快照后退场**，新页在旧页上方时会把旧 rect 推下；**首个子元素也不得位移**——`fixed` 建 BFC 会让原本塌陷的子 margin 突然生效）；断言覆盖**全部 6 个方向** | 运行时 DOM | ✅ 绿（068 扩判据） |
| Z6-2 | 首屏无 hero：无面板内 `header h1` / 无 `.badges`·`.badge` / `#dropzone` 非虚线；app bar 标题 = 「文转MD助手」；选择卡片含「选择文档」+ 格式 + 50 MB + 本地处理；高度 <200px（紧凑卡，不占首屏）；**卡 069（2026-11-19）起首页整体去掉「上次转换」**（用户 2026-11-19 确认，推翻 2026-10-18（二）§1/§2）⇒ 原「缺「上次转换」区块」与「选择卡沉底在其下」两条判据**作废**（对象已不存在），其余判据原样保留；另补反向判据：`.sect-last` / `#lastTitle` / `#lastEmpty` **不得回来** | 运行时 DOM | ✅ 绿 |
| Z6-3 | 页脚信息只在「设置 › 关于」：全页无 `<footer>`；`#panel-convert` 不含版本/许可；`#panel-settings` 含版本与许可 | 运行时 DOM | ✅ 绿 |
| Z6-4 | 文件页空态：`#filesEmpty` 可见 + 含「还没有转换记录」+ `#panel-files` **无** `.card`（⛔ 假数据）；`#goConvert` 跳回转换 Tab（卡 060 更新：空态三分——`filesEmptyCleared` / `filesEmptySearch` / `filesError` 默认全隐藏；搜索框默认收起） | 运行时 DOM | ✅ 绿 |
| Z6-5 | 设置入口齐（外观/历史/反馈/关于）+ 外观三档；跟随系统时 `emulateMedia` 翻色 ⇒ `data-theme` 跟随；选浅色后不被系统覆盖（卡 060 更新：历史组启用——`keepHistorySwitch`（role=switch）+ `clearHistoryBtn` 必须在位） | 运行时 DOM | ✅ 绿 |
| Z6-6 | safe-area 基础：`viewport-fit=cover` + `env(safe-area-inset-top/bottom)` 出现 + 无硬编码 30px 状态栏高度。⭐ **返工 R2（2026-10-18 对抗测试 F4）**：**先剥 HTML/CSS 注释再判**，并带**两个负例**（删真声明 / 只留注释的样本）— 否则注释里的形态能顶替实现 | 源码静态（剥注释） | ✅ 绿 |
| Z6-7 | 主题切换走 **View Transitions 圆形揭幕**（`startViewTransition` 被调用 + `::view-transition-new(root)` 动画在场；老内核降级但主题必须落定） | 运行时 DOM | ✅ 绿 |
| Z6-8 | 反馈组「错误报告」= **导出诊断日志**（`doc2md-<yyyyMMdd>-<HHmmss>.log`）：含标题/版本/环境/事件；⛔ 不含文件名、路径、内容 | 下载事件 + 内容 | ✅ 绿 |
| Z6-9 | ⭐ **多选转换不再逐条滚动**：一批（3 个文件）只定位一次（`scrollIntoView` 调用数 = 1） | 运行时 DOM | ✅ 绿 |
| Z6-10 | **卡片外观统一**：设置页行分组由 `.list` 容器裁圆角；行自身边框/四角必须为 0 | 运行时 DOM | ✅ 绿（**先红**：`设置页行分组容器不足（应为 历史/反馈/关于 各一个）：0`） |
| Z6-11 | ⭐ **monochrome / Splash 不得来自默认模板**（对抗测试 F1/P0 守卫）：① `drawable-v24/ic_launcher_foreground.xml`（Android Studio 机器人模板）**不存在**；② monochrome 不含机器人路径特征（`M66.94,46.02`/`62.94,56.92`/`45.06,56.92`）且 两条 pathData 长度为 495、131；③ 深浅两套 `styles.xml` 的 `windowSplashScreenAnimatedIcon` 必须指向 `@drawable/ic_splash_mark`，**不得**是 `@drawable/ic_launcher_foreground` | 源码静态 | ✅ 绿（**返工 R1**；旧状态会红：模板存在 + monochrome 逐字节等于机器人路径） |

Z6-11 冻结深夜天青 V 的 monochrome XML、五档前景 PNG 与两份启动图的 SHA256，逐条核对两条规范化路径和长度，保留防机器人模板及旧引用负例。

**用户 2026-10-18 真机反馈的三处校正**（同批落地，均由断言锁住）：
1. 错误报告应能导出本地诊断信息，不自动发送数据。
2. **浮层（Toast）遮挡底栏** —— 6s 且压在 `position:fixed` 的底部导航上 ⇒ 改为 **3.2s** + 底边 = 导航高度 + 12px（`pointer-events:none` 原本就有，可点穿但"看不着"）。
3. **多选转换逐条滚动** —— 每个结果 `scrollIntoView` 一次，正在看上面那张的人被拽走 ⇒ 改为**一批结束定位一次**（Z6-9）。

**两相实测（本机 · 卡 056）**：**先红**（把 `index.html` 换回改前产物 = 146,624 B）⇒ `node --test --test-reporter=tap --test-name-pattern="契约组 Z6" tests/contract_v1.test.mjs` → **`# tests 8 / # pass 0 / # fail 8`**（红在 **Z6-0**：`源码没有 role="tablist" —— 三 Tab 骨架未落地（改前实测 0 命中）`，其后子测试随之全红）→ 恢复新产物（162,472 B / `0CD1DAE6…`）**后绿 `8 / 8`**。

### 契约组 Z7 — Markdown 渲染预览（卡 058；2026-10-18 契约先红）

来源：卡 058（A7.7 / `B017`）。口径 =「结果文件卡 → 点开全屏查看器（预览 / 原文只读）」；渲染器 `marked@18.1.1` + 消毒器 `DOMPurify@3.4.17` 同源 vendor；图片零外发；**冷启单次**（新页面首次 mount，不预热、不取最小）首屏 <500ms；结构预算 = 块 / 表格行 / 内联标记数 + 字符 256 KB 上限（v0.2.1 退回重修）。续渲染后全文完整（R2 · 2026-10-20 确认 B 方案；2026-10-21 对齐裁决；2026-10-21 二轮复验退回后升级结构预算）；分段 = 首段字符预算内按结构预算提前切 +「继续渲染（剩余约 X KB）」按需追加，完成显示「已全部渲染」；**4 MB 原始总上限保留**（超出即明示截断，沿用旧提示语义）；单图 ≤2 MB 不变。R1（2026-10-20 对抗测试 P0）新增 **A14：7 类媒体载体零外发**（Z7-10…Z7-16）；v0.2.1 新增 **A17/A18/A19**（冷启单次 / 引用定义等价 / 单行大文档）。结构阈值（块 900 / 表行 240 / 内联标记 12000）为**本项目自定**、按冷启实测校准，非行业标准（先搜后做：CommonMark 引用定义可出现在任意位置；Streamdown 的流式分块思路只借鉴、不引入依赖）。

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| Z7-0 | 前置：`window.marked.parse` / `window.DOMPurify.sanitize` 可用；`__doc2md.renderMarkdown/mountPreview` 已暴露 | 运行时 | ✅ 绿（**先红**：两库与 hooks 均未落地） |
| Z7-1 | GFM 能力：表格 / 任务列表 / 删除线 / 自动链接 / 代码块 / 标题 / 列表 / 引用 | 运行时 DOM | ✅ 绿 |
| Z7-2 | XSS 语料 8 条全部消毒；输出无 `script/iframe/style/on*=/javascript:/svg`；DOMPurify.sanitize 确在链路上（spy 计数 > 0）+ 未消毒负例必红 | 运行时 DOM | ✅ 绿 |
| Z7-3 | 外链 / 相对 / `file:` 图片不发请求（route 计数 0），显示占位；负例证明检测器能抓到外链图 | 运行时 DOM + route | ✅ 绿 |
| Z7-4 | base64 图正常显示；单图 > 2MB 拒绝并提示，且不冻结页面 | 运行时 DOM | ✅ 绿 |
| Z7-5 | 结果行为紧凑文件行（无内嵌预览）；点「查看预览」开全屏查看器；**底栏直接显示等宽的「预览 / 原文」双按钮（深浅底栏控件 48px）**；原文 textarea 只读且与源文本逐字一致、撑满全屏；切回预览 HTML 与首次一致；关闭释放滚动锁；空文本空态 | 运行时 DOM | ✅ 绿（R2 列表化 + R3 过户） |
| Z7-6 | 两容器同输入 HTML 完全相同；`src/ui.js`（卡 092 拆分后载体迁移至 `src/ui/**/*.js` 全目录拼接 + 语料非空守卫）0 处直接调用 marked/DOMPurify | 运行时 + 源码静态 | ✅ 绿 |
| Z7-7 | A8/B（2026-10-20 确认 + 2026-10-21 裁决对齐 + 2026-10-21 退回重修）：真实结构（≥5,000 块）1MB/4MB **冷启单次首屏 <500ms** + 续渲染后 **token 数 = 全文块数**、完成显示「已全部渲染」、按钮含「剩余约」；**>4 MB 截断明示**；块按空行切，⛔ 不切代码围栏；超大表格允许在行边界切开并明示 | 运行时 | ✅ 绿（v0.2.1 结构预算） |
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
> 负例覆盖可见元素尺寸、交互状态与移动端布局。
>
> 视觉样式和动效变更须保留 DOM 契约类名与 id。

### 组 Z9 · 用本 App 打开 .md（卡 059 · B018 / A7.6-A7）

> ⚠️ **真机组**：Z9-16/17 是**真机脚本**（`tools/race-059.mjs`），不随 `npm test`；TAP 由脚本产出。
>
> ⚠️ **组号说明（2026-10-21）**：卡 059 原写「新增组 **Z8**」，但 Z8 已被卡 058 R2 占用（Z8-0…Z8-5）⇒ 按「编号不重复」改用 **Z9**；断言内容按规格 A1/A2/A5–A8/A9/A11。2026-10-22 第三轮扩到 **17 条自动化**（+Z9-12/13，+Z9-14/15）；**Z9-16/17 为真机脚本**（`tools/race-059.mjs`，不随 `npm test`）。

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| Z9 分享入口 | MainActivity 导出且为 singleTask。SEND、SEND_MULTIPLE 共用 DEFAULT 与 PDF、DOCX、XLSX、image/*、text/html 白名单。仅筛选 MIME，原生检查 content URI。删除动作或过滤器、错误 scheme、宽泛 MIME、取消导出均须失败。 | 静态文件与反例 | 见入口守卫 |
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
| Z9-12 | A7 单位 = UTF-16 字符：4.5 MB UTF-8 中文（1.5M 字符）不触发 CUT_HINT（2026-10-22 确认 P2） | 运行时 DOM | ✅ 绿 |
| Z9-13 | A1 aapt 归一：APK 内 `.*.md` 形态仍判合法（SIMPLE_GLOB 里 `.` 是字面量） | 纯函数 | ✅ 绿 |
| Z9-14 | A7 边界：恰好 4 Mi 字符不截；4 Mi+1 必截（F18） | 运行时 | ✅ 绿 |
| Z9-15 | F19 generation：旧 `seq` 回包不得覆盖新请求（最后请求者赢） | 运行时 DOM | ✅ 绿 |
| Z9-16 | **竞态（真机）**：A(1500ms) 慢 / B(0ms) 快；B 显示后下载 #1；A 完成后再下载 #2 + 复制 ⇒ UI/下载 #2/复制三者 = B；`OPEN_COMMIT` 恰好 1 条；A 必 `OPEN_DROP`。**R1 = 原生 `VIEWER_STATE` 日志断言**（debug-only `raceViewerState`，不依赖 uiautomator 截图时序）。驱动 `tools/race-059.mjs --suite race`（TAP 真机产出，不进 `npm test`） | 真机 adb + debug provider（pipe） | ✅ 绿（8/8；见 `race-059.tap`） |
| Z9-17 | **C3 四漏洞（真机）**：同名两次下载用实际 `DISPLAY_NAME`（`race-b (1).md`）/ `shortWrite` ⇒ 失败可见且无残留 / 回滚删除 pending 行 / `IS_PENDING` update 成功（`pendingCleared=1`）。驱动 `--suite c3` | 真机 adb + debug provider | ✅ 绿（4/4） |

历史回归用例覆盖批量操作栏和界面状态恢复。

### 组 Z10 · App 转换历史库（卡 060 · 批次 2 · 2-5「文件」Tab）

> ⚠️ **真机组**：200/201 淘汰后文件仍可打开、分享接收方实读、重启一致性、API 28 模拟、诊断日志不含记录名 —— 由 `tools/race-060.mjs` 真机驱动，**不随 `npm test`**。
> 口径（2026-10-22 确认）：数据面 = app 私有 JSON（⛔ SQLite / localStorage）；上限 200 / FIFO 只删记录；只记成功保存（uri + bytes + 真实 `DISPLAY_NAME`）；打开 = `.md` 内置查看器 / `.zip` `ACTION_VIEW`；分享 = `ACTION_SEND` + 临时读授权；支持矩阵 29+ / 24–28 / 浏览器（Tab 不隐藏）。

| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| Z10-0 | A1 数据层：`src/history-store.js` 存在；`LIMIT = 200` **唯一一处**；无 localStorage / sessionStorage / indexedDB / fetch / XHR / WebSocket（先剥注释再扫） | 静态 | ✅ 绿（2026-10-22 卡 060） |
| Z10-1 | A1/A3/A6/A7 原生：`doc2md-history.json` + `.tmp` + `getFD().sync()` **先于** `renameTo`；`Output.publish` 回查真实 `DISPLAY_NAME`；打开 = `ACTION_VIEW` + 读授权 + `ClipData`；分享 = `ACTION_SEND` + `EXTRA_STREAM` + `createChooser`；`historyCheck` 区分 `FileNotFoundException`；release manifest 仅 INTERNET 且无 `<provider>`（剥注释） | 静态 | ✅ 绿 |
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
| Z10-7b | A7 分享 MIME（确认 A · 兼容例外）：`.md` ⇒ `application/octet-stream`；`.zip` ⇒ `application/zip`；缺 mime 回落文件型 | 纯函数 | ✅ 绿 |
| Z10-7c | A7 分享**状态终态**：成功 ⇒ 「已打开分享：名」；失败 ⇒ 可见「分享失败」；⛔ 成功后停在「正在打开分享……」 | 运行时 DOM（原生桩） | ✅ 绿 |
| Z10-8 | A9 清除：二次确认；Esc 取消不改记录；确认后记录 0、keep 不变、计数归零、「历史记录已清除」空态 | 运行时 DOM | ✅ 绿 |
| Z10-9 | A13 产物：`index.html` 含 `filesList` / `clearDialog` / `keepHistorySwitch` / `searchPage` / `filesSearchBtn` / `searchPageBack` / `sessionResult` / `__setBackend` 测试缝 | 静态产物 | ✅ 绿 |
| Z10-11 | A16/§17：三 Tab 顶栏栏高一致（文件页搜索按钮不再撑高 45 物理像素），搜索展开/收起不改变框架高度；**卡 065 收尾起栏高绝对值 = 60 ± 0.5**（用户 2026-11-11 要求再压一档；68 为 065 中间值，已作废） | 运行时 DOM | ✅ 绿 |

> **A16 值变更留痕（卡 065 · 星空 05.1 · 2026-11-10）**：栏高原断言只锁「三 Tab 一致 + 搜索开合不变」，未锁绝对值。星空换骨架后 appbar 定 **68px**（design.html `.appbar{height:68px}`，规格 §1.2），本次**新增绝对值断言 68 ± 0.5** —— 原「一致性」判据**保留**，未放宽、未删除；61px 的旧值从未作为断言存在（仅文档描述），故无「作废」句。
>
> **二次变更（2026-11-11 用户真机反馈「导航栏和头部再压缩一些」）**：appbar **68 → 60**、tabbar **78 → 66**，A16 绝对值断言随之为 **60 ± 0.5**（一致性四条不变）。此为**用户明确要求的口径变更**，非为迁就实现。
| Z10-10 | A10/R2-01（**2026-11-05 约定：结果区承载**）：结果面板出现后「本次结果」入口**可见可点**（宽高 > 0）；keep-off ⇒ 点击说明真实原因并**留在当前结果**；已记入 ⇒ 点击切「文件」页并高亮该记录 | 运行时 DOM | ✅ 绿 |
| Z10-12 | A11/R2-03 **端到端**：SDK28 保存路径 ⇒ 最终 `#status` 含「需 Android 10+」，⛔ 只显示「✅ 已保存 N 个」 | 运行时 DOM（原生桩） | ✅ 绿 |
| Z10-13 | A10/F-06：错误路径（无真实名 / 写失败 `{ok:false}`）也重绘「本次结果」，载体显示**当前**结果（`（未命名）` / 文件名），⛔ 残留上一次 | 运行时 DOM | ✅ 绿 |
| Z10-14 | F4-03：`support=false` 下跑真实 `saveAllArtifacts`（2 件）⇒ 最终 `#status` = 汇总句 +「需 Android 10+」，⛔ 汇总吞掉未记入原因 | 运行时 DOM（原生桩） | ✅ 绿 |
| Z10-15 | F4-02 catch：`historyAppend` 返回 **rejected Promise** ⇒ 走 `.catch` 并重绘本次结果（显示本次文件名、说明写失败） | 运行时 DOM | ✅ 绿 |

历史持久化与重新打开文件的行为必须同时验证。

并发写入验证包括 `writeChain` 串行化和旧状态覆盖保护。

**R2-08 红侧证据（2026-11-05，均由「撤掉对应修复」产生）**：6b 撤严格布尔 ⇒ `缺省 keepHistory 未判 corrupt`（`z10-6b-red.tap`）；6c 撤回滚 ⇒ `写失败后内存被污染`（`z10-6c-red.tap`）；7b 用记录 mime ⇒ `md 分享 Intent MIME 不是兼容例外 octet-stream`（`z10-7b-red.tap`）；6d 见 `z10-r2-red.tap`（`不支持历史时搜索图标被隐藏`）。恢复后 Z10 19 子测试 / 20 TAP（`z10-r208-green.tap`；当时口径，非终态）。

原生写入异常时，区分文件保存与历史记录写入的结果，不能错误报告两者均成功。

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
| `sample.pdf` | PDF | `DOC2MD-PDF-2026-OK`、`Doc2md Sample PDF` | 文本层（拉丁；约定 T-2） |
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
| `sample-shuffle-sheets.xlsx` | XLSX（合成） | 契约组 G3——sheet 名与内容错位（workbook 顺序 First→rId1/Second→rId2；rels **反指** rId1→sheet2.xml(BBB)、rId2→sheet1.xml(AAA)——Excel 拖动重排/删表形态） | 2,234 B / SHA `6A8C74C3…`；zip 合法，workbook.xml 2×`<sheet>`，rels 映射反指，sheet1/2.xml + sharedStrings 齐 | 字节锁（manifest）；确定性生成（生成而非人工）；新名不动既有 sample.* |
| `sample-symbols.pdf` | PDF（合成） | 契约组 P1——纯 ASCII 符号文本层（`~^&*+={}<>|/@#$`×2，26 字符 >10；质量门误杀场景） | 613 B / SHA `3432DDE2…`；%PDF-1.4 合法，Type1 Helvetica 单 run 文本层 | 字节锁（manifest）；纯拉丁单字节（T-2 口径）；确定性生成 |
| `sample-lowtext.pdf` | PDF（合成） | 契约组 P2——私用区 U+E050×8 文本层（Type1 `/Encoding /Differences[ 80 /uniE050 ]` → pdf.js 抽取 U+E050——任何质量门都判 garbage → 必走 OCR 分支；OCR 不可用兜底确定性复现） | 652 B / SHA `0F714EB0…`；%PDF-1.4 合法；文本层抽取已验证（pdf.js getTextContent → U+E050×8，宿主浏览器实证） | 字节锁（manifest）；确定性生成 |
| `sample-truncated.txt` | TXT（合成） | 契约组 F7——UTF-8 末尾截断一字节（'你好世界，这是一个测试文档。' 42 B → 41 B；FFFD 过度触发） | 41 B / SHA `DBEFD79D…`；UTF-8 合法至结尾残序列（E3 80），正文 13 字完好 | 字节锁（manifest）；确定性生成 |
| `sample-corrupt-xlsx.xlsx` | XLSX（损坏构造） | 契约组 G4-1——EOCD 中央目录 localOff=0x7FFFFF00 越界（zipEntry 无边界校验 → DataView/typed array 裸异常） | 113 B / SHA `54F22ECC…`；PK\x03 本地头（名 'xl/workbook.xml' 供 sniff 判 xlsx）+ CD 条目 + EOCD（count=1） | 字节锁（manifest）；确定性构造（非 zip 打包——纯结构字节） |
| `sample-numfmt-date.xlsx` | XLSX（合成） | 契约组 G5——numFmt=14 序列号日期（45123=2023-07-16 / 45292.75=2024-01-01T18:00；styles.xml cellXfs 映射） | 2,260 B / SHA `05565B56…`；zip 合法，styles.xml 含 cellXfs `numFmtId="14"`，sheet1.xml 含 45123/45292.75 数值单元格（s="0"） | 字节锁（manifest）；确定性生成（生成而非人工） |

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
> 合成样例 + PDF 规范共同约束（见 `src/pdf.js` 注释与 `tests/gen-samples.mjs`）。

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
| `real-cid-paper.pdf` | PDF（真实中文，4 页） | 外部 PDF 样例——**2026-09-10 起不入库**（移入本地 `.私档/`）：C2 契约先红样例（CID 无 ToUnicode → 乱码现象复现） | 511,508 B / SHA `703636DD…`（字节锁值改为**测试内常量**）；%PDF- 头；4 页中文正文 | **不入库（第三方版权）**：manifest 不再登记；测试解析 `tests/data/` → `.私档/`，皆无则 **B5/C2 skip + 提示** |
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

使用 Node.js 24 或更高版本。浏览器测试使用 Playwright，环境准备见 [CI](../.github/workflows/tests.yml)。

```sh
npm test
npm run test:contract
npm run test:fixtures
```

日常入口跳过组 Y。大文件入口需要本地四档夹具（默认读取 `.local/big-fixtures`，可通过 `DOC2MD_BIG_FIXTURES` 环境变量覆盖，显式参数优先）。缺少外部 PDF 样例时，B5 和 C2 按约定跳过。定向运行可用 `--test-name-pattern`，请核对实际运行与跳过的用例。

## 6. 行为约定与历史变更

| 编号 | 议题 | 行为约定 | 验证依据 |
|---|---|---|---|
| T-1 | 耗时口径：规划文档「渲染 <500ms」 vs architecture「转换 <500ms」 | 已确认：convert() 外部计时 <500ms 为主口径；图片 OCR 冷启动（WASM/模型载入）按档位处理——**预热不计入** | C3/M2 断言保持 convert() 外部计时 <500ms；image 预热机制（预热钩子或分阶段计时，需 B 线 tesseract 封装配合）由 T4 落地，在此之前 image 冷启动红为契约预期。**2026-09-04 追加（T8′ 首载优化确认，DD-14）**：预热钩子取消，语言包改为**同源懒加载**（`langs/`，lazy-init）——首次 OCR 冷启动含本地模型加载，按 T-1 档位豁免；「预热不计入」口径相应调整为「lazy-init 冷启动不计入」；断言数字与结构不变。**2026-09-19 追加（卡 002 · D 项，约定 B′）**：把「预热后计时」**真正落地** —— image 用例同页两次转换：冷启动**只判防呆上限 ≤20,000 ms（非性能判据）**，**预热后**计时按 **`<500 ms` 主口径**断言（原 5000 ms 豁免窗口作废，保留作历史）。依据 = 2026-09-18 实测偶发超时 10,194 ms（Linux 侧控制变量证明与补丁无关；原做法只是把 flaky 留在门禁里）。**改口径 ≠ 悄悄改断言**：本条即登记 |
| T-2 | PDF 样例为纯拉丁文本层 | 已确认：保持现状（合成中文 PDF 需 CJK 字体嵌入，复杂度高；中文已由 txt/html/docx/xlsx 覆盖，注明即可） | 交付注释已含「PDF 样例=拉丁文本层」；如需中文 PDF 样例 → `real-*.pdf` 新增，不改契约样例 |
| T-3 | 样例归属 | 已确认：真实样例强制 `real-*` 前缀，严禁覆盖 `sample.*`（manifest 字节锁兜底） | ✅ **已落地**（2026-09-04）：`real-tables.docx`/`real-schema.xlsx`/`real-date.xlsx` 已入库并登记于 §3（B3 结构校验绿）；⚠️ 已发生一次真实冲突（20:37 A 线覆盖 sample.docx，被 B1/B2 字节锁发现并恢复） |
| T-4 | package.json 归属 | 已确认：四脚本语义保留（`test` / `test:direct` / `test:contract` / `gen:samples`）；devDependencies 合并追加不改语义 | 其他线扩展 package.json 时按此合并 |
| T-5 | docx 保留 GFM 表格 | 已确认（2026-09-04）：docx 转换保留 GFM 表格，路径 = **mammoth→HTML→复用 HTML→MD 转换器** | 已落地为 C6 断言（docx 用例附加）：表格行 ≥2 + `| --- |` 分隔行 + 表头单元格文本「项目」「状态」；样例 sample.docx 已含 2×2 中文表格（无需改样例）；先红后绿：B 线 t10 按此路径实现后转绿 |
| T-6 | H2 白名单口径（2026-09-05 约定，t10 发现 esbuild 常量折叠） | 已确认：断言语义改为「index.html 中 **fetchable 外域 URL ⊆ 白名单**」——白名单登记**解析性命名空间标识符**（域名级：`schemas.openxmlformats.org`、`www.w3.org`；理由注释：xmlns/DTD/schemaLocation 声明符，非网络请求、从不出现在 fetch/URL 构造）；运行时零外发由 C4（请求监听）兜底 | **已落地**（t11）：H2 改为域名级白名单判定（`H_URL_WHITELIST_HOSTS`）+ fetchable 语义注释；eee7ca1 构建产物实测复绿。**口径变更记录**：t10 发现 t6 的拆串（`'http'+'://schemas…'`）被 esbuild 常量折叠回完整 URL 字面量——语义未变（仍非网络请求），仅源码形态变化 → 白名单定版（域名级）；新增白名单域名须先在此确认 |
| T-8 | **H2 口径收窄：只豁免 `<a href>`**（2026-10-18 约定「选 1」；起因 = 卡 056 门面三 Tab 的设置页外链） | 已确认：H2 的判定对象从「index.html 中**全部** URL 字面量」收窄为「**可被自动请求的** URL 字面量」—— `<a href="https://…">` 是**用户主动点击的导航**（浏览器不预取、页面不自动请求），实现上先剥离锚点 href 再扫；同一 URL 若出现在 href 之外（fetch / import / src / 普通字符串）**照样判违约**。⛔ **不是放宽**：白名单域名集**一个没加**；零外发仍由 C4（运行时请求监听）与 sw.js 同源门兜底 | H2 换成新实现（剥离 → 扫描）；本表加本行；H 组标题与 H2 行同步改写 |
| T-7 | 导出/预览护栏阈值（2026-09-08 约定） | 已确认：① 单文件内嵌上限 **20MB**——超限**自动切 zip 下载**（不报错、不静默）；② 预览截断 **1MB** + 固定提示文案「（预览已截断，完整内容请复制/下载）」，**不加「查看完整」按钮**（复制/下载仍为完整内容） | 落地为契约组 Q；上限经 `window.__doc2md.embedMaxBytes` 读写（测试调低上限验证超限分支，默认值 20MB 由 Q3 锁）；预览提示文案与阈值同属断言，调整即改口径 |
| T-9 | 结果列表入场动画预算优先（UI-B8 口径修订） | 已确认：旧口径「100 条结果行全部产生 animationstart/end」与 R5 的 380ms 入场预算及 `remaining < 60ms` 直接显示策略冲突，正式作废。现行口径采用预算优先：全部结果行插入后均须可见、可读、可操作；正常动效（非 reduced-motion）下仅 `remaining ≥ 60ms`（按 380ms 预算与 30ms 错峰/150ms 封顶计算，含精确 60ms 边界）的行必须获得 `.row-enter` 且产生且仅产生 1 对 `rowIn` animationstart/end，`remaining < 60ms`（如 59.9ms）的尾部行直接跳过且无残留类或内联动画样式；跳过数必须精确等于 `插入数 − 已动画行数 = 插入数 − starts = 插入数 − ends`，全跳过不得判绿；R5 有动画行首 start→末 end ≤400ms、相邻错峰 ≤50ms、两批独立（450ms 间隔）及 reduced-motion 零入场均保持不变 | 同步修订 `tests/ui-behavior.test.mjs` UI-B8 与下方 UI-B8 契约行；覆盖真实时钟 4/4 与 20 行预算充足全动正例、真实 100 行批逐行预算归类、局部受控读钟 60ms/59.9ms 边界与 10 行尾部跳过、跳过行窗后态与点击操作验证，以及全跳过/越界/漏配对负例 |

## 7. 大文件与交互测试

### 契约组 Y

使用 `DOC2MD_BIG_FIXTURES` 指定样例目录（未设置时默认查找 `.local/big-fixtures`；`tools/measure-xlsx-peak.mjs` 支持 `--fixtures <dir>`，显式参数优先于环境变量和默认目录）。运行 `npm run test:fixtures`，核对组壳与 Y1–Y3 的实际结果及输出、扫描量和耗时。日常命令通过不能证明本组通过。

- 每张表保留前 1000 行，再探一行判断是否截断。共享字符串只解析到扫描窗口引用的最大索引。`meta.scan.rows` 计保留行数，`meta.scan.bytes` 计工作表与共享字符串交给文本解码器的字节。分批解压时，窗口外仅为检查压缩错误而排空的字节不计入扫描量。这两项只进 meta，不写入下载的 Markdown。

### Office Worker

`tests/office-worker.test.mjs` 在真实浏览器中使用转换入口和随附样例。大表及损坏的 ZIP 在测试内合成。

- 观察实际投递前后的缓冲区长度。以转移列表交出的原文件、返回的 XLSX 原包及 DOCX 图片缓冲在发送端长度归零。直接调用注册表时保留调用方缓冲区。并行转换的公式与附件互不串用。
- XLSX 自解析留在后台，库回退保留原有诊断。宽行与多批输入核对扫描量、截断和正文。分别覆盖本地头与目录矛盾、同时缩短、有数据描述符的残缺流及结束标记后的多余字节。工作表和共享字符串首块已满足窗口时，保留取消前已取得的结果。需要继续读时，尾部写入错误仍可见。高压缩比条目仅截短声明长度时也保留单次输入的原生错误文案。
- 大包验证页面不读取整包，图片快照的 MIME 与字节一致。普通段落含多字节字符、连续空格及跨游程拼接，XML 往返只含结构。U+0085（NEL）与相邻空白跨游程折叠，段首尾去空白，U+0086 原样保留。末段带格式时完整保留，非法正文不交付前缀。第二次投递失败后只完整读取一次。
- DOCX 在页面调用原生 XML 接口，解包、Mammoth 与图片抽取在后台完成。校验附件字节、公式插入顺序和同源脚本加载。拒绝外域地址和重定向。
- 模拟启动、投递、运行、消息反序列化、超时和脚本加载失败。缺少完整输入时才从原文件恢复。成功回退附一条警告，迟到消息无效，监听器、线程及对象 URL 均释放。文件协议下分别核对两种格式。坏包、缺正文及重读失败均不得输出残缺正文。

`tests/zip-allocation.test.mjs` 新增 6 个 TAP 计数（组壳及 5 个子测试）。在随附库初始化前守卫 Uint8Array 与 ArrayBuffer。DOCX 完整解包、区间读取、Worker 组合回退及 XLSX 库回退各测正常对照和 0x40000001、0x80000000、0xfffffffe 两种头部组合（只改目录或同时改本地头与目录）。异常样本不得请求大缓冲或交付结果。另验多条目中超过 32 MiB 的合法条目及其 CRC 损坏反例，损坏时必须在申请完整条目前拒绝。

### 契约组 UI-B

实现见 `tests/ui-behavior.test.mjs`，反例见 `tests/ui-behavior.redcheck.mjs`。验证触控、手势、焦点和动画行为，静态几何尺寸不足以覆盖这些行为。


| 编号 | 断言 | 标准 | 当前 |
|---|---|---|---|
| UI-B1 | R2 方向锁：原负例（横移 16→纵移 290）+ 近对角（150×166）+ 独立 UP 坐标（最后 MOVE 横位、UP 已回起点附近） | 原负例/近对角 active=settings、scrollY>100、0 个 prevented；独立 UP 后 active=convert | 🟢 绿（7079933 红；2348c8c 红：近对角 scroll=0 / UP 误切） |
| UI-B2 | R2 停住 950ms 后松手：不得按停住前的旧速度切页 | active 仍为 convert | 🟢 绿（旧产物红：files） |
| UI-B3 | R2 跨输入：横滑后分别用触摸 / 鼠标 / Enter 激活设置，点击不得被吞 | 三种输入均 click trusted、prevented=false、active=settings | 🟢 绿（2348c8c 红：鼠标/Enter click 被 preventDefault） |
| UI-B4 | R3 胶囊 5–15% 过冲 + 280ms 过渡：点击 / 短滑 / 长滑 210px | 曲线 y 峰值 5–15%、duration=0.28s、三种实测过冲 >0 且 ≤15%；长滑按住时必须越过目标 | 🟢 绿（7079933 红；2348c8c 红：长滑 peak=end） |
| UI-B5 | DD-21 90/210 fade-through 可见 | 切换当帧旧层 opacity>0.9、新层<0.5；旧层最低<0.2 后隐藏；新层落定≈1 | 🟢 绿（旧产物红：当帧旧层=0） |
| UI-B6 | R4 CTA 和查看模式按钮有涟漪，Tab 无涟漪。结束后还原内联样式。 | CTA 时长∈[200,400]，模式按钮按下有 1 条，结束后 0 条且 overflow/position 为空 | 🟢 绿 |
| UI-B7 | R4 连按两条涟漪后宿主样式还原；运行中开 reduced-motion 立即收掉 | 结束后 0 条、overflow/position 为空；emulateMedia 后 80ms 内 0 条 | 🟢 绿（旧产物红：连按后 overflow=hidden 残留；运行中降级不生效） |
| UI-B8 | R5 结果列表入场预算优先（380ms 预算 / 30ms 错峰封顶 150ms / 60ms 播放下界）+ 两批独立（间隔 450ms） | 全部结果行插入后可见可读可操作（100 行批 inserted=100、预算充足正例 20/20 与第二批 4/4 独立全动）；正常动效下仅 `remaining ≥ 60ms` 行获得 `.row-enter` 且有且仅有 1 对 `rowIn` animationstart/end，`remaining < 60ms` 尾部行不获得类也不触发事件，跳过集合精确等于预算不足集合（`跳过数 = 插入数 − 已动画行数 = 插入数 − starts = 插入数 − ends`）；精确边界 60ms 必播（duration=60ms）、59.9ms 必跳；全跳过不得判绿；有动画行首 start→末 end ≤400ms、相邻错峰 ≤50ms；全部行（含跳过行）窗后 opacity=1、无残留 `.row-enter` 与内联动画样式且可点击操作（旧口径「100 条全播」已作废，见 §6 T-9） | 🟢 绿（2348c8c 红：第二批 0 行入场） |
| UI-B9 | R5 文件行首次进入有错峰，按记录 id 只播一次 | 首次 4 行全部入场且整批 ≤400ms；再次进页不重播 | 🟢 绿（旧产物红：首进 0 行入场） |
| UI-B10 | R6 三视口 × 双主题：触控 ≥44、无横向溢出、字号 ≥11 | 每个状态的 `small=[]`、scrollWidth≤clientWidth、minText≥11 | 🟢 绿（旧产物红：深色开关 46×28 等） |
| UI-B11 | R1 状态栏桥桩双向：浅色发 LIGHT、深色发 DARK | 同一主题下所有 setStyle 读数一致 | 🟢 绿（预防性守卫；旧产物也满足） |
| UI-B12 | R6 reduced-motion 下 R3/R4/R5 全瞬时 | 胶囊 transition=1e-05s、无涟漪、结果/文件行无 row-enter | 🟢 绿（预防性守卫） |
| UI-B13 | R2 手势范围：搜索框文本选择不被劫持；预览层内纵滚可用、横滑不切页 | 选择 [6,19] 保持；viewerY>100；active 仍 convert | 🟢 绿（预防性守卫） |

交互反例由 `tests/ui-behavior.redcheck.mjs` 验证。
## 8. 精确输出快照清单（契约组 D/E；2026-09-05 契约先红 t1 登记）

> **快照 = 规格**：下列期望输出与 `tests/contract_v1.test.mjs` 的断言一一对应（D/E 组逐字符/逐字段相等）；
> 输出快照变更须说明兼容性影响，不能通过直接更新期望值掩盖回归。
> 报告建议「快照文件进 tests/data/ 字节锁」；本线改为**期望字符串内联在断言中**，理由：快照即断言本身，
> 与 B 组字节锁流程解耦，改动面最小（只加断言与文档）。
> 基线（登记时实测）：`c8d42ad`（工作树干净）。红绿：D1×4/D2×6/E1/E2 = 🔴；E3/E4 = 🟢。

### D1 — 行内拼接（4 例）

| 编号 | 输入 HTML | 期望输出 | 要点 |
|---|---|---|---|
| d1-1 | `<p>Hello <b>world</b>.</p>` | `Hello **world**.` | ASCII 句点前不加空格 |
| d1-2 | `<p>这是<b>重点</b>内容。</p>` | `这是**重点**内容。` | CJK 相邻标记不补空格（不得出「重 点」） |
| d1-3 | `<p>The <em>quick</em> brown fox <code>jumps</code>.</p>` | ``The *quick* brown fox `jumps`.`` | 反引号原样；句点前不加空格 |
| d1-4 | `<p>第<b>一</b>章 概述</p>` | `第**一**章 概述` | 原文空格（章 概述）保留 |
| d1-5 | `<p>foo<span>bar</span>baz</p>` | `foobarbaz` | **第六轮 §1.2（t13 新增·先红）**：行内 span 拆分拉丁词——「前后可见字符均 [A-Za-z0-9] 就补空格」凭空造空格；原文无空格保持贴靠 |
| d1-6 | `<p>IP<sub>v6</sub>地址</p>` | `IPv6地址` | **第六轮 §1.2（t13 新增·先红）**：行内 sub 拆词同根因（`IP v6地址` → 应为 `IPv6地址`） |

### D2 — 结构（6 例）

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

### E — sniff（4 例）

| 编号 | 输入字节 | 期望 | 要点 |
|---|---|---|---|
| e1 | `junk:%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\ntrailer\n<< /Root 1 0 R >>\nstartxref\n0\n%%EOF\n`（UTF-8） | `{ type: 'pdf' }` | **2026-09-14 输入升级（约定）**：原 `junk:%PDF-1.4\n`（无 obj/%%EOF）= 批 3 B2 要修的「裸 %PDF 字样」形态；现为「垃圾前缀 + 真实 PDF 结构」——要点 = 前 1024 内搜首个 `%PDF`（architecture §3 兜底）**且**头部 64KB 内有 `obj`/`%%EOF`；口径分工见组 V V2-1 / V2-2 |
| e2 | `4D 5A 90 00 03 00 00 00 04 00 00 00 FF FF`（MZ 魔数 + NUL/控制字节） | `{ type: 'unknown', detail: 'binary' }` | exe 改装回 text = 乱码「成功」——二进制启发式后判 unknown（detail 建议 `binary`） |
| e3 | `50 4B 03 04 14 00 …`（PK 魔数，无 word//xl//ppt/） | type ∈ { `zip`, `unknown` } | 不得判回 `text`；具体定版（zip vs unknown）待实现确认后回填本表 |
| e4 | （0 字节） | `{ type: 'unknown', detail: 'empty' }` | 空文件（architecture §3：提示「文件为空」） |

> **口径说明（登记时定稿，归属 §6 约定之外的细则）**：
> 1. **嵌套缩进宽度**（d2-1）：每层缩进 = 父级标记宽度（`1. `=3 空格、`- `=2 空格）——CommonMark 嵌套列表最小缩进规则，GFM 渲染一致；深层混合列表若实现需要不同规则 → 走确认。
> 2. **单元格 `<br>`**（d2-3）：按空格处理，快照即「`**重点** A B`」。
> 3. **引用段间空行**（d2-4）：以裸 `>` 行标记（单一引用块内多段落，「逐行 `> `」口径）。
> 4. **标题 `<br>`**（d2-6）：字面 `<br>` 保留（GFM 在标题内渲染为换行，语义等价「软换行保留」）。
> 5. **E3 的 zip/unknown 定版**：本表允许两者（核心断言 = 不得判回 text）；实现定版后回填精确期望。
> 快照调整前需先确认行为与兼容性要求。

### 契约组 T45 — 文本通道三处更正（`A.3` PDF 非 BMP · `A.4` xlsx `<rPh>` 注音 · `A7.4` OLE2 分型）（卡 045 · 2026-10-06 契约先红 → 同批后绿）

> 以下记录文本解码与内容识别断言。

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
| 判据边界 | `T45-5` 锁「取值 + 扩展名关键词 + 不越集合」；⛔ **不锁文案全文**、⛔ 不锁实现位置（实现表可增删条目；⚠️ **取值集合变更 = 改口径 ⇒ 须确认**） |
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
| 087-A10 | 深色批量条实底（`alpha === 1`）、深色结果卡保留 `.64` 半透明以透出猎户座星图（且无 `backdrop-filter`）；深色选中态与未选中态有可测差异且边框对比度 ≥3:1。（⚠️ 2026-12-07 确认：升级版方案 A 取代 087-A10b，深色结果卡透明度断言由 `≤0.64` 变更为近不透明 `≥0.94`，其余批量条实底 / 无 `backdrop-filter` / 选中边框对比度 ≥3:1 不变） |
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

参照系 360×800 CSS px，覆盖 `B112`（升级版方案 A：空态保留完整星图、结果态杂星归零且猎户座单节点迁入页眉舞台配暖琥珀微光、结果卡近不透明 ≥0.94）、`B113`（结果卡瘦身为两行并加 `::before` 1px 渐变高光、失败卡展开暗红第三行）、`B114`（底部 `.scrim` 固定渐变遮罩与底滚留白）与 `B115`（设置页五组紧凑列表，保存位置与 `DOWNLOAD_SUBDIR` 同源）；同步按 2026-12-07 确认更新 `087-A10` 透明度一项（原句保留），其余既有契约零改动。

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
| 089-A8 | 设置页按「外观 / 语言 / 处理 / 历史 / 反馈与关于」五组紧凑分组列表呈现；保留 `.seg` 主题三档与全部既有设置项/入口，语言顺序为「跟随系统 / 简体中文 / English」；处理组「保存位置」与 `DOWNLOAD_SUBDIR` 常量同源；每行热区 ≥44px；深/浅几何差 ≤1px。 |

### 卡 090 原生交互壳：Bottom Sheet 与 Tab 胶囊边界

参照系 360×800 CSS px，覆盖 `B116` ①（结果卡「更多操作」由行内绝对定位浮层迁至全局单例 `<body> > #actionSheet.sheet` 底部操作表，文件卡 `.file-row` 不新增菜单；`BACK_LAYERS` 插在 index 2，位于 `#clearDialog` 之后、`#mdViewer` 之前）与 `B118`（Tab 胶囊首末外拉 0.15× 橡皮筋 + 撞边侧 `transform-origin` 果冻挤压 + 运行时内框硬钳制 + 松手临时 `.settling` 无过冲归位，保留点击切 Tab 原有弹簧曲线）。同步按 2026-12-08 确认过户 15 处既有面板/角色定位断言（`clickRowMenuAction` / `I4` / `Z8-2` / `Z8-4` / `卡 077` ×2 / `079-1` ×2 / `079-3` / `079-8` / `080-7` / `087-A8` / `088-A2` ×2，原句均保留作注释；27 处 `.row-menu-btn` 触发器零改动）。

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

### 卡 095 UI 收尾：验证面四项、Splash 专用资源与图标回滚 v8（`B063` + `B064` + `A11`）

覆盖 A11（桌面图标五档与 monochrome 采用深夜天青 V，恢复 5 档 `ic_launcher_background.png`、`@mipmap/ic_launcher_background` 与 `#FFFFFF` 原值；v9 候选留档不采用）、A2/A3（B063+B064 浅色 288dp 专用矢量 `drawable/ic_splash_mark.xml` `#2F5EA8` on `#FFFFFF` 6.39:1 与深色原生 288dp@xxxhdpi `drawable-night-nodpi/ic_splash_mark.png` 1152×1152 `#FFFFFF` on `#0F1115` 18.90:1，规避 vivo StartingWindow 矢量反色并消除 108dp 栅格 2.67× 放大）、A4（全量 icon-only 控件 `aria-label`、复选/开关态与 `role="status"` + 删属性负例）、A5（360×800 / 800×360 / 673×841 零横滚、零重叠、底栏不遮末项）、A6（200 条历史记录完整渲染与往返滚动无报错无塌陷）、A7（键盘避让与 `scroll-padding-bottom` 焦点防遮挡）及 A10（Z6-11 过户负例与回滚成对验证）。原 A0 针对 `docs/DEV-NOTES.md` 固定日期/文案/30 行历史数字的文档形态锁已退役，现况数字防漂移改由 `docs/BASELINE.json`、生成器与 `tools/baseline-check.mjs` 承担。

| 编号 | 断言 |
|---|---|
| 095-A11/A2/A3/A10 | `values/ic_launcher_background.xml === '#FFFFFF'`，两份 `mipmap-anydpi-v26/*.xml` 引用 `@mipmap/ic_launcher_background` / `@mipmap/ic_launcher_foreground` / `@drawable/ic_launcher_monochrome`，5 档 `ic_launcher_background.png` 完整恢复，xxxhdpi 前景与 monochrome SHA256 精确匹配深夜天青 V 冻结值且不残留 v9 指纹；浅色 `drawable/ic_splash_mark.xml` 为 288dp 矢量（首色 12.02:1 ≥3:1）、深色 `drawable-night-nodpi/ic_splash_mark.png` 为 1152×1152 原生 288dp PNG（18.90:1 ≥4.5:1）；A10 负例禁止退回 `@mipmap/ic_launcher_foreground`。 |
| 095-A4 | 全量巡检 15 类 icon-only 控件（含 `#filesSearchBtn`/`#selectAll`/`.row-select`/`.row-menu-btn`/`#batchClose`/`.file-share`/`.row-action.icon-only`/`#hapticSwitch`/`#keepHistorySwitch`/搜索页与查看器按钮）均有非空 `aria-label`；复选框原生 `checked` 与开关 `role="switch"`/`aria-checked` 可读；`#status` 与 `#toast` 均带 `role="status"`；删掉 `#filesSearchBtn` 的 `aria-label` 负例必红。 |
| 095-A5 | `360×800`、`800×360`（横屏）与 `673×841`（折叠展开）三视口下，转换/文件/设置/查看器四场景 `documentElement.scrollWidth <= innerWidth`、可见卡片/行/控件两两零重叠、滚到底时末个可点元素不被 `.navbar`/`#dropzone` 遮挡。 |
| 095-A6 | 注入 200 条历史记录后完整渲染 200 行 `.file-row`，滚至底部再滚回顶部无 `pageerror`、首尾行高度 ≥60px 无塌陷。 |
| 095-A7 | `html` 配置 `scroll-padding-bottom >= 64px`；打开搜索页并将可视视口缩至 400px（模拟软键盘）时聚焦的 `#searchPageInput` 底边 `<= visualViewport.height`；恢复视口并关闭后 `scrollHeight` 精确复原无底部空白。 |

### 卡 096 dompurify 升级收口（`B109` · 消除 `GHSA-hrxw-jjj6-2g2j` 并删豁免）

交付面 `dompurify` 由 `3.4.17` 升至 `3.5.1`（≥ `GHSA-hrxw-jjj6-2g2j` 现查修复版 `3.5.0`），`vendor/dompurify.min.js` 逐字节重打包自 npm tarball `dist/purify.min.js`，`tools/audit-delivery.mjs` 删除 `GHSA-hrxw-jjj6-2g2j` 豁免条目，`sw.js` `CACHE_NAME` bump 至 `doc2md-sw-v6`（`H3` 按 P1-1 确认同步）；既有断言除 `H3` 字面量外零改动。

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
| 107-6 | 外部入口打开小文本并点「下载原文」：`savePendingOriginal` 真实写出一致内容与字节数并显示校验通过提示；字节数不匹配报「保存校验失败」，`no_pending_file` 报中文失效提示且不被误清；Java `savePendingOriginal` 仍走 `SaveSession.copy` 流式写盘与结构化错误码。 |

### 卡 108 高频交互收口（`B145` / `B146` / `B105`）

B145 在 `src/ui/notice.js` 的 `copyText()` 中抽出 `flashCopiedButton()`，快照按钮子节点时过滤 `.ripple`、用 `WeakMap` 缓存首次原始节点并清理前一次恢复计时器（防止 1.5s 内连点把「已复制」误存回原始态），同时 `src/ui/ripple.js` 的 `done()` 在 `span.remove()` 前清 `.ripple` 类并隐藏作兜底，保留 `#batchBar .batch-actions .btn::after` 44px 热区不变。B146 在 `toastBottomOffset()` 中检测全屏 `.md-viewer` 打开态，忽略被遮挡的底层 `.navbar`/`#dropzone`/`#batchBar`，按可见的 `.md-viewer-foot` 顶边留出 12px 间距（8–24px），关闭查看器后普通页面与批量条避让保持不变。B105 在 `main@4238476` 基线上确认搜索态全选/取消全选口径（只作用于当前命中可见成功行、失败行永不勾选、隐藏行保持原态、批量动作按全部已选成功行统计）已一致，不改动 `src/ui/results.js` 行为并补齐回归断言。

| 编号 | 断言 |
|---|---|
| 108-1 | 在批量操作栏点 `#batchCopy`（真实 pointerdown → click 落在 320ms 涟漪窗内），1.65s 后按钮与 `#batchBar` 内 `.ripple` 数为 0、无溢出、恢复原始图标与「复制内容」文案；1.5s 内连点 2 次不叠加静态圆、不把「已复制」存回原始态；`#batchCopy::after` 44px 热区几何不变。 |
| 108-2 | 360×800（DPR 4 / 1440×3200）打开全屏 `.md-viewer` 且底层 `#dropzone` 仍在 DOM 中，触发复制成功、保存成功、复制失败三种 Toast，均贴近 `.md-viewer-foot` 顶边（间隙 8–24px、不压 footer、不被底层 `#dropzone` 顶高）；关闭查看器后普通页面避让 `#dropzone`/`.navbar` 与 `#batchBar` 打开避让均不回归。 |
| 108-3 | 混合成功与失败行进入全屏搜索：① 输入查询命中部分成功行与失败行，点 `#selectAllBtn` 只勾选可见成功行，失败行永不选，隐藏已选行不变；② 取消全选只取消可见成功行，隐藏已选行保留；③ 批量复制按全部已选成功行（含隐藏已选行）统计；④ 清空查询后 `#selectAll`（indeterminate）与全量已选一致；⑤ 仅命中失败行或 0 命中时点 `#selectAllBtn`/`#selectAll` 均不误选任何行。 |

### 卡 114 转换完整性与 DOCX 图文保真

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

### 卡 117 预览结构保真（图片 OCR 行界、4 MB 截断与超长单表续渲染）

图片 OCR 转换结果的预览按硬换行保留逐行文本行界，复制、下载与原文视图仍使用未改写的 OCR 原文。4 MB 预览上限保留，截断点落在表格行或代码围栏内部时退到行首，退回后按截断处实际围栏状态决定是否补闭合标记，代理对不拆开。超长单表分段续渲染时为从数据行开始的续段补回原表头与分隔行，兼容 GFM 合法短横线及对齐分隔符，首屏结构预算不放宽。

| 编号 | 断言 |
|---|---|
| 117-P1 | 60 条以上脱敏合成逐行记录经真实图片转换与预览路径逐条可辨、顺序与原文一致，预览生成行界且无替换字符；预览态复制、下载与原文视图逐字等于转换原文；普通 Markdown 段落软换行保持合并，标准 GFM 表格与 DOMPurify XSS 清洗负例不回退。 |
| 117-P2-a | 第 4 MB 边界落在表格行中间：完整表格行与续段表头保留，半行、跨界标记与 4 MB 之后正文不进入预览，多字节字符与代理对无破损。 |
| 117-P2-b | 第 4 MB 边界落在代码围栏中间：截断前完整代码行保留，跨界代码行与 4 MB 之后正文不进入预览，截断提示不落入代码块且围栏闭合。 |
| 117-P2-c | 900 行超大单表分段续渲染：首段与各续段均呈现有效表格（表头完整、无带竖线纯文本、分段行数不超过首屏预算），续渲染后全部行顺序与内容完整。 |
| 117-P2-d | 第 4 MB 边界恰在起始围栏行末尾，或围栏正文仅 1 字节触发闭合回退：退回行首后重新判定围栏状态，不追加孤立闭合围栏，不产生空 `<pre><code>` 或多余 `<code>`，截断结果总长不超 4 MB。 |
| 117-P2-e | 500 行超长单表使用短横线分隔符 `| - | -- |` 或对齐分隔符 `| :--- | ---: |`：续段仍呈现有效表格（表头完整、无带竖线纯文本），续渲染后 500 行顺序与内容完整。 |

### Android 分享接收

- `ShareInboxTest` 覆盖 1 至 20 件的顺序、同批去重、重名与控制字符、SIZE 缺失或虚报、50 MiB 边界、读失败、替换慢任务、过期释放和启动清理。空批、超量和读取错误整批失败，清理只影响该批随机文件。
- `tests/android-share.test.mjs` 在浏览器模拟原生插件，比较冷热启动分享与本地选择的 Markdown、附件名、类型和字节，以及除耗时外的元数据。检查同源读取、Worker、失败文案、重复事件、取消和旧结果晚到。
- 系统面板、临时授权、实际 WebView 文件读取和第三方应用兼容性需另做设备验证。普通 text/plain 不声明目标。发送方使用 text/html 发送纯文字或使用通配 MIME 时，系统可能列出目标，接收层不能将其当作受支持的文件。

### 中英界面与应用语言

`tests/i18n.test.mjs` 与固定浏览器语言为中文的界面契约一起运行。新增消息使用完整中文原句和具名参数。英文表需覆盖所有分支，单复数的变量集合须与原句一致。仅品牌名保留中文，测试使用英文文件名和合成样例，以免把用户内容当作界面残留。

- 首次或清除偏好后默认跟随系统，按候选顺序匹配中英文，均不支持时显示简体中文。匹配结果不写回偏好，Android 13 及以上不预置应用语言。显式选择可跨刷新保留，包括离线重载。有效语言同步写入文档语言属性。
- 语言分段按「跟随系统 / 简体中文 / English」或「System / Simplified Chinese / English」排列。320 和 360 像素宽度下，各段左边界与宽度和外观组一致，触控高度至少 44 像素。
- 英文扫描包含文本、标题、输入提示和无障碍标签，覆盖转换、结果、批量、预览、搜索、历史、清除、错误、保存、诊断和自配图片 OCR。窄屏放宽字距，检查溢出与批量按钮的实际命中。
- 切换后文档、勾选状态、历史记录和未提交的配置草稿应保留。Android 模拟桥覆盖过期回读、偏好隔离和系统反向同步，资源检查覆盖语言声明及原生中英字符串。真机另核对系统应用语言列表、重启和配置变更前后的结果。
- 原生保存失效分支必须使用本地化资源、拒绝时返回 `no_pending_file` 并立即返回。中文路径仍校验原有提示与操作结果。

### Android 保存目录与保存回执

- `tests/save-directory.test.mjs` 使用浏览器和模拟原生桥。Web 隐藏目录操作并继续下载。Android 选择、取消、刷新与恢复默认时，目录显示值取自原生快照。历史保存真实文件名和文档 URI，自定义记录附带保存时的目录名。切换位置不修改已有记录，授权失效时预览和分享须明确报错。
- 单份、内嵌、批量、ZIP、原文与日志使用各自保存回执中的目录。验证内嵌文本与解压后的附件字节一致、512 KiB 分块上限、会话标识、总长、失败回滚和清理失败提示。整批失败不显示保存成功，失败不得改走浏览器或默认目录。日志不含自定义目录、文件名或 URI。
- JVM 的 `DirectoryChoiceTest` 验证重选、重建、释放重试、提交失败与授权数量边界。`SaveSessionTest` 验证唯一命名、排除已存在的文档 ID、分块和流式字节一致、打开失败、写入失败、关闭失败、长度不匹配、等长损坏、发布失败及取消时无法清理。
- 设备验收另核对系统选择范围、重启后持久授权、实际目录与最终文件名、重名哨兵、逐件字节和 ZIP 解包、旧授权释放、无法删除及接收端读取。浏览器模拟与 JVM 用例均不覆盖系统提供方的实际行为。

### Office ZIP 魔数、表名与注释（B159–B161）

`tests/zip-robustness.test.mjs` 经构建页面调用真实转换入口，新增 15 个 TAP 计数（组壳及 14 个子测试）。初始 11 项先红为 8 个子测试失败；独立复核补充无 BOM UTF-16、普通注释零复制及 XLSX 库回退覆盖后全部通过。测试内构造小型与超过 1 MiB 的输入，不加入大夹具，既有样例字节锁不变。

| 编号 | 断言 |
|---|---|
| B159 | 仅破坏 DOCX、XLSX 最前 ZIP 魔数的一个字节，必须通过尾部 EOCD 与中央目录结构识别并明确失败、空正文、无完整性结果，不得标为文本成功。普通文本中的 NUL 不单独触发拒绝；无 BOM UTF-16LE/BE 的纯中文、长中文加少量 ASCII、中英混合沿用旧控制字节占比的文本分类，不新增端序猜测或解码；重 ASCII 与纯 ASCII 仍按旧口径拒绝，带 BOM 的两种端序正确解码。普通 UTF-8、GBK、Big5 保持原行为。 |
| B160 | 正常改名工作簿仍输出原表名、正文和完整状态。首个中央目录文件头签名置零后，XLSX 必须明确失败、不输出正文或完整状态，也不得静默输出 `Sheet1`。自解析和库回退都先核对目录完整。 |
| B161 | 合法 DOCX、XLSX 的 EOCD 注释含 `PK\x05\x06` 字节时，小包整包与大包区间路径都应保留正文令牌、正确类型与完整性；强制单引号工作簿触发 `read-excel-file` 回退时仍保留表名与正文。普通合法注释复用原缓冲，仅伪 EOCD 注释返回共享截取视图；XLSX 库回退对普通注释不得整包复制。声明注释长度越过文件尾的小包与大包反例仍须明确失败、空正文且不附完整性结果。 |

### 单层 ZIP 输入与逐条转换（B016）

`tests/zip-input.test.mjs` 经构建页面的常规选择和拖放入口验证，共 13 个 TAP 计数（组壳及 12 个子测试）。最初 10 个子测试均先红。文件名兼容性复核增加 2 项，后缀预筛为保留行为的正对照，合法 CP437 文件名先红后绿。测试以仓内样例和临时构造的 ZIP 为输入，不新增入库大文件。

| 场景 | 断言 |
|---|---|
| 整包预检 | 50 MiB 输入、200 条、200 MiB 声明总量和 20 个待转换文档均含上限。计入目录和不支持的文件。超额、危险路径、符号链接、加密或目录不一致在解压和转换前拒绝。守卫覆盖构造器及 Blob 读取，异常尺寸 0x40000001、0x80000000、0xfffffffe 分别测试仅改中央目录与同时改本地头。 |
| 实际输出 | STORE、Deflate、数据描述符标志及 fflate 回退。低报长度时即使 CRC 匹配前缀也须失败。四个实际各 50 MiB 的损坏条目耗尽预算后，不得再解压一字节的末项。换包重新计量。 |
| 逐项隔离 | 合法两项、损坏或校验异常四项、超限及其他跳过六项。检查两处计数、来源、进度、空正文和无附件。超 50 MiB 的条目不提取。10 ms 心跳采样，平均至少 10 次/秒，最大间隔小于 1 秒。 |
| 产物与隐私 | PDF、含图 DOCX、XLSX、图片、TXT、HTML 与单文件转换逐项比较正文、附件名称、类型、字节和 SHA256，以及耗时以外的元数据、警告和错误。单选、混合导入、同名保存、预览、复制、下载、批量保存及历史。BYO 开启时包内图片含伪装后缀不确认、不发送，单独导入图片仍确认并调用拦截的服务。 |
| 后缀筛选 | 20 个 .TXT 和内容为文本的 doc.bin、nodot 同包，20 成功、2 跳过，仅 20 次解压。单独导入后两项仍按内容转换。 |
| 文件名解码 | 中央目录和本地头均清除位 11 的 0x82 文件名按 CP437 还原为 é。未标记但有效的 UTF-8 保持原名。指定 UTF-8 时的无效字节、目录穿越、本地头反斜杠和双向控制字符均在解压前拒绝，普通名称不匹配只失败该条。 |
