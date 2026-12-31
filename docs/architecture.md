# doc2md 架构与接口

本文描述转换器、页面接口和 Android 集成。受支持的行为见 [测试契约](../tests/CONTRACT.md)。隐私选项及使用限制见 [README](../README.md)。

## 1. 数据流

```
用户放入/选择文件
   │  file: File
   ▼
[护栏] file.size ≤ 50MB（＞则拒，中文友好提示）
   ▼
[嗅探] sniff(buf) ──────────────────────────────┐
   │   magic bytes（不信任扩展名）                │
   ▼                                             │
runConverter ── Office Worker 或注册表转换器 ───┤
   │  返回 { markdown, warnings? }               │
   ▼                                             ▼
[输出] 预览 + 复制 + 下载 .md   ← 统一由 convert(file) 包装
```

- 入口：`convert(file)` → `Promise<{ markdown, meta, error? }>`（UI 唯一入口；契约测试调用同一接口）。
- 默认在本地嗅探、转换和输出。运行时可读取同源静态资源，文件内容不随资源请求发送。

### 1.1 源码结构与构建流程（t8 防屎山② 定版；index.html 是构建产物，禁止手改）

- **源码真相在 `src/`（ES Module，按域拆分）**：

| 模块 | 域 | 要点 |
|---|---|---|
| `sniff.js` | 类型嗅探/文本解码 | sniff、headAscii、decodeText（含 GBK 兜底）、normWs、startsWith |
| `html2md.js` | HTML→Markdown 结构化 | BLOCK_TAGS/INLINE_TRANSPARENT、片段流行走器（joinFrags/fragFor/collectFrags）、列表/表格/引用/标题块级转换、htmlToMarkdown |
| `gfm-table.js` | HTML 与 XLSX 共用的表格输出 | 首行作表头，按最大列数补行尾分隔符。单元格转义与空表处理由各转换器负责 |
| `bline.js` | 本地资源层 | vendor 同源 URL（pdf worker、tesseract worker 入口 + 外域抛错 patch） |
| `ocr.js` | OCR 资源/WORKER | ocrAssetsWarm（SW 分段缓存就绪检测 + 首载下载量提示）、getOcrWorker（lazy-init 单例） |
| `pdf.js` | PDF 转换器 | pdfjs 加载、逐页文本层/OCR 判断（单页 <10 字符或质量占比 <40%）、page N/M 进度、单页 OCR 兜底 |
| `cjk.js` | 中文文本后处理 | collapseCjkSpaces（OCR 词间空格合并：CJK↔CJK/中文标点/数字；CJK↔拉丁保留、不跨行；零依赖纯函数，可 Node 单跑） |
| `office.js`、`office-worker.js`、`office-file.js` | Office 调度 | 页面管理缓冲区所有权、超时与回退，专用线程处理单个文件 |
| `xlsx.js` | XLSX 转换器 | ZIP 中央目录、工作表映射、流式自解析、表格格式化与库回退 |
| `docx-archive.js`、`docx-parts.js` | DOCX 包和图片 | 按条目读取与兼容解包、Mammoth 转换和图片全量抽取 |
| `docx.js` | DOCX 页面处理 | 原生 XML 预处理、图片描述、附件 Blob、HTML 转 Markdown 和公式还原 |
| `integrity.js` | 完整性诊断 | 共享图片内嵌能力、mammoth 消息分类和完整性摘要 |
| `convert.js` | 注册表/统一入口 | registry = { pdf, docx, xlsx, image, text }、convert()（护栏/嗅探调度/meta 同步） |
| `preflight.js` | 解析前提示 | UI 直接注册提示钩子，避免反向导入转换器。原入口 `convert.js` 继续导出 `setPreflightHook` |
| `ui/index.js` | UI | 重导出 setStatus/fmtSize/renderResult/downloadMd/downloadZip 等，导入 `ui/shell.js` 初始化界面 |
| `markdown-preview.js` | Markdown 渲染预览（卡 058） | renderMarkdown / mountPreview（marked + DOMPurify 消毒）；breaks 选项保留 OCR 逐行文本行界；结构预算 SEGMENT_BLOCKS / SEGMENT_TABLE_ROWS / SEGMENT_INLINE_MARKS；findSegmentEnd / scanSegment / consumeSegmentLine / forceInlineBoundary；表格续段补回表头；collectRefDefinitions 跨段引用定义；splitNote 切分限制说明；4 MB 截断退到安全行界并在围栏内补闭合 |
| `app.js` | 入口 | 事件接线（拖放/选择）、__doc2md 测试挂钩、SW 注册 |

- **构建流程**：`npm run build`（= `node tools/build.mjs`）→ esbuild 将 `src/office-worker.js` 打包为内联字符串，随 `src/app.js` 一起构建（IIFE）→ 注入 `src/template.html` 的 `<!-- __APP_BUNDLE__ -->` 标记 → 输出 `index.html`。
- **模板**：`src/template.html` = head/样式/body DOM/静态文案 + vendor `<script src>` 标记 + fflate 内联标记 + bundle 标记；与 index.html 的 shell 逐字节一致（无平凡漂移）。
- **契约**：构建幂等（重跑产物字节一致，`git diff index.html` 应为零）；产物行为等价（断言数**以 `docs/BASELINE.json` 为准**，⛔ 不在此缓存现值；本行原记「65 断言」为 t8 时点值，2026-10-21 审查后作废）；vendor/langs/SW/PWA 资源不参与构建、零变化；改代码只改 `src/`，改完必跑 `npm run build`。
- **测试挂钩**：`window.__doc2md = { convert, sniff, registry, htmlToMarkdown, decodeText, MAX_BYTES, collapseCjkSpaces, renderMarkdown, mountPreview, get embedMaxBytes }`（2026-10-21 实测补全：契约 C/D/E/F 组依赖前六项；**Z7 组依赖 `renderMarkdown` / `mountPreview`**；由 app.js 暴露）。

## 2. 接口定义

```js
// sniff —— 纯函数，输入完整文件字节，输出类型
async function sniff(buf /* Uint8Array */) -> Promise<{ type: 'pdf'|'docx'|'xlsx'|'image'|'text'|'zip'|'unknown', detail?: string }>

// registry —— 每个条目签名一致
const registry = {
  pdf:  async (file /* File */, buf /* Uint8Array */) => Promise<{ markdown: string, warnings?: string[] }>,
  docx: async (file, buf) => Promise<{ markdown: string, warnings?: string[] }>,
  xlsx: async (file, buf) => Promise<{ markdown: string, warnings?: string[] }>,
  image:async (file, buf) => Promise<{ markdown: string, warnings?: string[] }>,
  text: async (file, buf) => Promise<{ markdown: string, warnings?: string[] }>,
}

// convert —— 统一入口
async function convert(file /* File */) -> Promise<{
  markdown: string,
  meta: { name, size, type, backend, elapsedMs, truncated, warnings: string[], integrity?: { status: "complete" | "partial", issues: Issue[] } },
  error?: string          // 仅有错误时存在（错误信息已本地化、不抛异常）
}>
```

约定：
1. 转换器**允许 throw**；`convert()` 顶层 try/catch 捕获并转成 `{ markdown:'', error:'中文友好信息' }`——UI 绝不崩。
2. 转换器**必须异步**（大文件处理期间 UI 必须保持响应；可 `await new Promise(r=>setTimeout(r))` 让出主线程，复杂解析交给 Web Worker——注意 Worker 也须内联 blob，禁止外链）。
3. `warnings` 语义：非致命提示（如「已截断」「OCR 置信度低」），文案中文，长度 ≤200 字符/条。
4. `backend` 取值：`'builtin' | 'mammoth' | 'pdfjs' | 'tesseract' | 'read-excel-file' | 'xlsx-self'`（t11 §1.7 枚举扩展——xlsx 自解析/库路径按实际引擎区分）。
5. `truncated`：结果超出护栏被截断时 true（元数据保留原文件大小）。

### Office 文件的线程与所有权

`convert(file)` 完成嗅探与预检后，为每份 DOCX 或 XLSX 创建独立的 Blob Worker。小包通过转移列表交出原始 `ArrayBuffer`。超过 1 MiB 的输入先用前 64 KiB 嗅探，命中内置 Office 转换器才查末尾 65,557 字节。常规单卷目录完整落在尾窗时，页面直接传 File 与目录，预检复用展开大小。目录不足、特殊压缩或自定义转换器仍读取整包。直接调用 `registry` 的代码仍在页面执行，调用方保留缓冲区所有权。

每次等待后台回复的上限为 120 秒。创建、投递、脚本加载、通信失败或超时后，页面清理监听器与定时器、终止已创建的线程并撤销对象 URL。页面保留 File 供恢复，只有缺少完整输入时才读整包。区间读取不兼容时先由专用线程使用原路径验证，废弃试读结果，不拼接两次解析的输出。页面最多接手一次，成功时追加一条性能警告。损坏的文档和缺失的正文直接返回转换错误。成功和文档错误也都会释放线程。

Office ZIP 的解压尺寸来自不可信目录。单个 DEFLATE 条目超过 32 MiB 时，`zip-size.js` 先分块核对实际字节数和 CRC，再允许按声明分配。该值只决定是否预检，不限制合法文件大小。DOCX 区间读取重读同一个 Blob。完整解包利用 fflate 的目录过滤器，在分配前按目录顺序定位大条目。XLSX 通用库也会按目录预分配，调用前用同一过滤器只做预检。存储条目按实际输入区间读取。

ZIP 结束记录按注释长度、中央目录范围和签名定位，注释中的 `PK\x05\x06` 不当作结束记录。结束记录后出现伪签名时，交给随附 `unzipSync` 的输入用共享视图截去注释，不复制整包。XLSX 库回退需要独立 `ArrayBuffer`：普通注释直接复用原缓冲，只有去掉伪签名注释时才复制一次压缩输入。XLSX 自解析和库回退先核对完整中央目录；中央目录签名断裂或条目数、长度不闭合时明确失败，不把未知表名降成 `Sheet1` 后报告完整转换。

### 转换完整性

成功时 `meta.integrity = { status: 'complete' | 'partial', issues: Issue[] }`。转换器可额外返回 `issues`，由 convert 统一汇总。complete 表示没有检测到已知降级，issues 为空。partial 表示有可用输出且存在以下已知降级。失败沿用非空 error、空 Markdown 和空 warnings，不附 integrity。PDF 页数大于零且全部跳过，或图片本地 OCR 按既有重试和评分规则选定的文本为空时，均报告失败。这也适用于 BYO 失败后回退本地 OCR。原有 warnings（含非损失信息）、truncated、scan、assets 和截断首行注释保持原义。

每项含稳定的 `code` 和中文 `message`，按实际情况附 `count`（精确数）、`page`（从 1 起）、`sheet`（工作表名）、`sheets`（未读工作表名列表）、`format`、`kept`（保留行数）、`atLeast`（未读行数下界）。按来源直接记录，界面和导出不解析中文。部分成功计入可用件数，另报降级件数。诊断不推断未知损失。

| 来源 | 计入 partial 的类别与理由 | 只保留普通提示的情况与理由 |
|---|---|---|
| 图片 OCR / BYO | 最终未识别到文字走失败路径，不计入部分成功 | 低置信度、疑似方向问题、疑似哈希需核对都只是风险。BYO 失败已成功回退本地，不代表内容丢失 |
| DOCX | `docx.math` 公式或其中的子结构退为纯文本，按受影响的公式计数，`image.unsupported` 原附件不能通用内嵌，`image.missing` 图片引用缺失或读取失败，`docx.symbol` 不支持的字符被忽略 | 抽取附件是打包信息。mammoth 未识别样式、样式未定义、换行类型不支持属于格式近似。单凭未知元素、合并风险或其它未识别消息无法断定正文损失，保留中性提示。图片兼容性消息以实际资产判定为准 |
| HTML / DOCX 表格 | `table.flattened` 合并结构已展平，同一文件提示一次 | 普通表格不提示 |
| XLSX | `xlsx.rows` 行截断，`xlsx.sheets` 未读表，`xlsx.columnsLost` / `xlsx.rowsLost` 声明区域过小造成丢列或丢行。流式只探一行，用 atLeast，库路径已知差额用 count | 缺 cellXfs 仅有日期误显风险。缺 DecompressionStream 本身只提示性能风险，回退时另行检查区域和工作表损失 |
| PDF | `pdf.skipped` 跳页，`pdf.textOnly` 无法 OCR 只保留低质量文本层 | OCR 已采用有误差风险，未优于文本层则保留较优结果。版面不确定沿用原阅读顺序，未证实内容损失 |

DOCX 在内存副本中把每张 DrawingML 图片自身的 pic:cNvPr 描述或名称传给图片回调，同一关系的不同引用独立。正文、表格单元格和文本框内的普通段落遵循同一规则。绝对定位的独立 VML 图片保留 `w:object` 或 `w:pict` 的源锚点，只有明确靠右且紧邻同段前导文字时才移到该文字后。普通行内图仍沿用原处理。单件内嵌和批量保存共享图片能力判断，不能内嵌的原件走 ZIP，缺图时自动回落不得写出残包。回落所需的 ZIP 写入能力缺失时提示保存失败，避免引导用户重复内嵌。正常单件内嵌仍以 20 MB 为限。转换结果预览的顶栏下载和结果菜单共用附件导出逻辑，包括切换到原文之后。无附件、历史和外部文件入口保持原行为。

### 单层 ZIP 导入

常规文件选择和拖放在 `handleFiles` 中按 .zip 后缀进入 `src/zip-input.js`。DOCX 和 XLSX 不以 ZIP 魔数分流，Android 分享仍按原白名单调用单文件转换。每包独立检查 50 MiB 输入、200 个目录项、200 MiB 声明总量和 20 个待转换文档。通过 EOCD 定位单卷中央目录，按序读取目录与本地头。目录跨度、路径、加密和符号链接检查完成后才开始提取。目录、系统文件、超限和不支持的条目仍保留结果行。

中央目录按 README 列出的后缀筛选待转换项。无后缀和其他后缀计入总条目数及声明总量，不解压、不占文档名额。入选后走单文件内容嗅探。中央目录和本地头分别按自己的通用标志位 11 检查文件名。指定 UTF-8 时拒绝无效字节，未指定时保留已有 UTF-8 兼容性，解码失败再按 CP437 解码。两处均须经过路径检查，名称或名称字节长度不一致只失败该条。

按目录顺序逐条切片，存储条目直接流读，Deflate 按 4 KiB 压缩块送入原生流，缺少原生支持时使用内联 fflate。对解码器交出的每个块先扣实际总预算，再复用 `sizeCheck` 校验长度与 CRC。出错取消读取，已扣字节不退还。只将通过校验的条目按原文件末级名称交给 `convert`，图片来源按文件对象隔离，在调用 BYO 前直接走本地 OCR。结果行只持有展示信息、导出名和转换结果。导出名以归档和条目序号区分同名，原路径仅供显示。

## 3. 嗅探规则（magic bytes，不信任扩展名）

| 类型 | 判据（首部字节/内容） | 备注 |
|---|---|---|
| pdf | 在前 1024 字节内查找 `%PDF-`（**允许文件头前置附加字节**），且其紧接版本号 `\d.\d` | 嗅探取样为**前 64KB**；另要求样本内出现 `obj` 或 `%%EOF` 以防误判。⚠️ 2026-10-15 修订：原写「前 5 字节 = `%PDF-`」与实现不符（`index.html` 的 `isPdfHead` 为 `indexOf` 搜索 + `at ≤ 1024`），且真实 PDF 允许前置字节 ⇒ 是**事实陈述错误** |
| docx | ZIP 魔数 `PK\x03\x04` 且 zip 内目录名含 `word/` | 用前 64KB 解码 ASCII 搜索 `word/`、`xl/`（标准 Office 结构） |
| xlsx | ZIP 魔数且含 `xl/` | 同上 |
| pptx（v1 范围外） | ZIP 且含 `ppt/` | 嗅出后**报友好错误**（不转换，提示 v2 再说） |
| 其他 zip（.zip） | ZIP 魔数但无上述目录 | 常规选择和拖放由批处理入口预检。单文件转换接口维持原错误 |
| image | PNG `89 50 4E 47 0D 0A 1A 0A` / JPEG `FF D8 FF` / GIF `GIF87a` 或 `GIF89a` / BMP `42 4D` / WebP `RIFF....WEBP` / TIFF `II*\0` `MM\0*` | GIF 另查块结构，BMP 另查声明大小和像素偏移 |
| text | BOM 标记；或无 BOM、控制字节不过多且尾部没有完整 ZIP 目录结构 | BOM 处理：`EF BB BF`→UTF-8、`FF FE`→UTF-16LE、`FE FF`→UTF-16BE；否则 UTF-8（TextDecoder 容错）。NUL 不单独触发拒绝，无 BOM UTF-16 不新增端序猜测或解码 |
| unknown | 空文件 / 控制字节过多 / 最前 ZIP 魔数损坏但尾部仍有完整 EOCD 与中央目录的压缩包 / 纯乱码 | 空文件提示「文件为空」；未知类型提示「无法识别的文件类型」。损坏的 Office 按目录结构拦截，不按 NUL 或可读比例猜测 |

**嗅探不信任扩展名**：.pdf 但实为 zip → 判为 zip；exe 改名 .docx → 判 unknown。扩展名仅在无法嗅探时作弱提示。

GIF 需要非零画布和至少一帧图像。嗅探按长度跳过色表、扩展和图像数据子块，可跨过前 64 KiB 的取样边界。只在块边界识别结束符 `0x3B`，忽略其后的填充和附加元数据。嗅探检查容器结构，不解压或验证像素内容。

## 4. 各转换器规格

### 4.1 text（含 HTML）
- **纯文本**：BOM/UTF-16 检测后解码，原样输出（首尾 trim）；`backend='builtin'`。
- **HTML**：名字 `.htm/.html` 或内容含明显标签（`<html`/`<body`/`<p>`/`<div>`/`<h1`…）→ DOMParser 解析 → 结构化 Markdown：
  - `h1-h6` → `#`…`######`；`p` → 段落；`ul/ol/li` → `- 1.`；`table` → GFM 表格；`a` → `[文本](href)`；`strong/em/code` → `**/*/``；`blockquote` → `>`；`img` → `![alt](src)`；注释/script/style 丢弃。
- 输出限制：单文件 ≤50MB 护栏同上。

### 4.2 docx（mammoth 1.12.2 vendor 分文件；约定 2026-09-04：保留 GFM 表格）
- 区间路径逐项从 File 读取，原生解压按块写入条目缓冲，核对展开长度和 CRC32。无法核对时重走 fflate 整包解压，错误沿用该路径的判定。原解包器不保证拒绝所有 CRC 差异。
- 常用格式的大图在后台逐张固化为独立 Blob。临时包内只放每张图随机生成的 16 字节引用，Mammoth 实际回调决定附件顺序、MIME 和名称。复用同一图片时共享只读字节，回调未选中的图片在线程退出时释放。其余图片继续转移独占缓冲。
- 超过 256 KiB 的正文若整篇只有无格式段落、文本游程和可选保留空格属性，先完整识别，再按段合并空白，复用解压缓冲存放 UTF-8 正文。原生 XML 接口仍验证根与命名空间，Mammoth 处理缩小的结构并提供诊断。仅返回预期普通段落时才采用转移的正文，否则重新解析原包。含实体、字段、样式、图片、表格和公式等复杂正文保留完整 XML，仍可能有较高峰值。
- 页面用 DOMParser 与 XMLSerializer 处理公式、图片位置和描述，转回处理过的 XML。Worker 重打包并调用 mammoth.convertToHtml，交回 HTML、诊断及图片。页面用 htmlToMarkdown 处理常规输出后还原 LaTeX。
- 页面从自身地址解析 Mammoth 的绝对 URL。Worker 校验协议、来源和脚本路径，以 `mode: 'same-origin'`、`redirect: 'error'` 读取随附资源，仅对该响应生成的临时 Blob 调用 `importScripts`。离线时可由现有服务工作线程提供资源。`file://` 下 DOCX 直接走页面回退，XLSX 仍可使用内联线程。
- 图片处理（契约组 I · 2026-09-07 方案 A 定版；2026-12-15 对齐修订，~~原 v1 忽略图片旧描述已废止~~）：阈值 0 全量抽取至 `meta.assets`，Markdown 内写入相对路径引用 `![alt](assets/<docBase>-<N>.<ext>)`，导出侧提供二选一（单文件内嵌 / zip 随附件）；alt 取 `descr` 优先、空 `descr` 回落 `name`（仅去已知图片扩展名）。
- 契约：C6（GFM 表格结构断言，gfmTableIssues）+ keyTokens（`DOC2MD-DOCX-OK-2026` 等）——共享 htmlToMarkdown 的 TXT/HTML 回归由 text-html 契约用例保障。

### 4.3 pdf（pdf.js 3.11.174 vendor 分文件 + tesseract OCR 降级）
- 默认转换沿用原阅读顺序，按页面首尾边带识别跨页重复的页眉页脚。双栏检测与重排（B006）默认关闭；仅在实验配置下进行 TextItem 水平占用投影、全文 60% 分栏投票及版面回退提示。
- 文本层：`pdfjs-dist@3.11.174`（Apache-2.0，**legacy UMD** 同源分文件 `vendor/pdfjs.pdf.min.js`，全局 `pdfjsLib`）；
  worker 同源文件 `./vendor/pdfjs.pdf.worker.min.js` 赋 `GlobalWorkerOptions.workerSrc`（T9′，零外发；file:// 下 pdf.js 自动回退主线程 fake worker）。
- 逐页门（逐页质量判断 + 质量门槛）：页文本量 <10 字符 **或** 有效占比 <40% → 该页 OCR 降级；质量判类仅私用区（E000-F8FF/F0000-10FFFF）/替换符 FFFD/控制符记 garbage，字母/数字/符号/全角/emoji 等不误杀（纯符号文本层、西里尔/阿拉伯/泰文页不再误触发 OCR）；OCR = tesseract.js LSTM（见 §4.5 资源说明），逐页 render（scale 2）→ canvas → PNG → 识别。
- 单页 OCR 兜底（t8）：`ocrPageToText` 失败（file:// worker/WASM 受限、引擎初始化失败）→ 有文本层页保留原文本层 + warning「第 N 页 OCR 不可用，已保留原文本层」；无文本层页跳过并提示。若所有页均被跳过，则报告整件失败。
- 输出：`<!-- page N/M -->` 分页注释 + 正文；`backend='pdfjs'`（文本层）或 `'tesseract'`（OCR 降级）。
- 错误处理：损坏 PDF（getDocument reject）→ `convert()` 捕获 → `转换失败：<原因>`。

### 4.4 xlsx（自解析主路径 + read-excel-file 5.8.7 回退；t33 流式 / t8 映射）
- 主路径为内置流式自解析（零依赖 ZIP 中央目录 + DecompressionStream('deflate-raw')，t33）；`read-excel-file@5.8.7`（MIT）官方 browser bundle 同源分文件 `vendor/read-excel-file.min.js`（UMD，全局 `readXlsxFile`）仅作异常/护栏回退。
- Worker 完成工作簿映射、逐表自解析和 Markdown 格式化。区间路径一次只持有当前工作表或共享字符串的压缩输入，等尾部检查和错误重放结束后再释放。需要库回退时，转回原包与已知映射，由页面执行依赖 DOMParser 的库及其诊断。此路径沿用既有风险提示与后端标识。
- 大型压缩条目分批送入原生解压器，按原生输出块宽度拼齐后再解码。工作表读到上限外第一行，共享字符串读到所需的最大索引。若首块已满足扫描窗口，保留首次读取后的取消行为。若读了多个块，再排空压缩流以检查写入错误，余量不进入文本解析和 `meta.scan.bytes`。若只有关闭流时才发现截短，用扫描期间拉取的压缩前缀复核原生取消时机。手动关闭的 WebIDL 包装前缀会剥回基础解压错误，使错误文案与单次输入一致。
- sheet 映射（t8）：`xlsxWorkbookMap` 解析 `xl/workbook.xml`（`<sheet name + r:id>` 按 tab 顺序）+ `xl/_rels/workbook.xml.rels`（`Id→Target`）→ 自解析按 target 读表——不再按 `sheet{N}.xml` 索引（Excel 拖表重排/删表后文件名与顺序脱钩 → 旧实现静默张冠李戴；解析失败回退库路径）。
- 库回退时若缺少 `DecompressionStream`，用内置 fflate 补读压缩的工作簿、关系和样式，按原标签名选前 5 张表。逐块探测工作表声明区域与前 1000 行实际范围，按表报告确认的丢行、丢列。表格内容仍由 read-excel-file 读取。
- 混合压缩文件若工作簿、关系和工作表均未压缩，自解析仍能读表。此时缺少 `DecompressionStream` 时用内置 fflate 分块补读压缩的共享字符串和样式。共享字符串只读到已扫描单元格引用的最大索引，日期格式和解析上限保持原规则。
- 每 sheet 一张 GFM 表；`### Sheet: <名>` 分隔；第一行作表头；单元格 `|` 转义 `\|`。
- 单元格格式化：`null/undefined → ''`、`Date → toISOString().slice(0,10)`（UTC YYYY-MM-DD）；t15 §2.3 起自解析路径按 styles.xml numFmt 判定**日期样式**（内置 14-22/27-36/45-47/50-58 + 自定义含 y/m/d/h/s）→ Excel 序列号转 `YYYY-MM-DD`（1900 日期系统，含 1900-02-29 历史 bug 兼容；时间部分截断）；`t="d"` ISO 值截断到天；千分位/百分比等其他数字样式按原值输出。
- 护栏：每 sheet 前 1000 行、最多前 5 个 sheet；超出 → warnings + 说明行（`truncated` 语义由 convert 层 meta 携带）。
- `backend='xlsx-self'`（自解析路径，t11 §1.7 实际引擎口径）/ `'read-excel-file'`（库回退路径）；空 sheet → `（空 sheet）`。

### 4.5 image（tesseract.js 6.0.1 vendor 分文件 OCR）
- `tesseract.js@6.0.1`（Apache-2.0）同源分文件 `vendor/tesseract.tesseract.min.js`（UMD，全局 `Tesseract`）→ LSTM OCR（`oem=1`）。
- 引擎资源（T9′ 全部 vendor 分文件 → 运行时 blob）：worker 入口 = patch blob（**fetch `./vendor/tesseract.worker.min.js`** 后拼接；覆写 importScripts，把 core 请求重定向到本地 blob）+ worker 本体；
  `tesseract.js-core@6.1.2`（Apache-2.0，wasm 单文件自包含；版本与校验值以 `tools/vendor-manifest.json` 和 `docs/licenses.md` 为准）simd/non-simd 双版本 **`vendor/tesseract-core-{simd-,}lstm.wasm.js`** fetch → blob；
  语言数据 `@tesseract.js-data/{eng,chi_sim}@1.0.0`（MIT）`4.0.0_best_int`（LSTM 量化版）**同源懒加载 `langs/`（DD-14）**：裸 `.traineddata`（gunzip 后写入），`langPath: './langs/'`、`gzip: false`；由 SW cache-first 与 tesseract IDB 缓存双兜底（断网/二次 OCR 可复用）。
- 默认 `eng+chi_sim`。成功时输出纯文本，置信度 <60% 时保留提示，`backend='tesseract'`。最终文本为空时返回中文错误。
- ⚠️ **已知限制（2026-09-04 实测）**：契约样例 `sample.png` 曾为合成 5×7 点阵字体（0 为斜杠零、2 为折线形），与 tesseract 训练分布差异过大——
  LSTM/legacy 引擎、放大/逐字符识别均无法正确识别 `DOC2MD`/`2026`。QA 已于 DD-8 将 '0' 改标准字形重生成样例（保留断言），**2026-09-04 B 线重测：`HELLO DOC2MD 2026` 三令牌全中（懒加载首次 427ms）**。
- 交付规模与分段缓存：`vendor/` 与 `langs/` **全部同源分文件（不内联进 `index.html`）**。当前 `index.html`、`vendor/`、`langs/`、`icons/`、`manifest.json` 与 `sw.js` 的准确文件数和字节数以 [BASELINE.json](BASELINE.json) 和 `tools/vendor-manifest.json` 为准（可用 `node tools/baseline-check.mjs` 现场复算）；Service Worker 当前为 `sw.js` 的 `CACHE_NAME = 'doc2md-sw-v6'`（自 v4 起采用分段缓存：PRECACHE 覆盖外壳与必需解析/渲染库，wasm core、`langs/` 与 `vendor/cmaps/` 走运行时缓存）。*历史参考（2026-09-12 实测，v0.1.3 时期）*：当时 `index.html` 为 112,194 B（应用 bundle 74,174 B + 内联 fflate 30,163 B + CSS 4,862 B + HTML 骨架 2,995 B），SW 版本为 v4；后续新增预览、历史库、BYO 与移动 UI 后页面体积已演进，切勿将历史拆分数字当作现值。

## 5. 错误处理策略

下表列出转换接口的中文消息。显示和复制错误时按当前界面语言本地化，转换元数据和 Markdown 中的截断说明保持原样。

| 场景 | 表现 |
|---|---|
| 空文件 / 0 字节 | `error: '文件为空，无法转换'` |
| 超 50MB | 护栏：`error: '文件过大（>50MB），请先裁剪'` |
| 未知类型 / 垃圾字节 | `error: '无法识别的文件类型'` |
| 损坏的 docx/zip | `error: '文件已损坏或不是有效的 Office 文档'` |
| 转换器异常 | `error: '转换失败：<原因>'`（异常 message 只给开发者，UI 显示友好文案） |
| sniff → 范围外类型（pptx 等） | `error: '该格式不在 v1 支持范围（PPTX 等），见 README'` |

## 6. 零外发清单（T9′ 全面拆分后复查定版，2026-09-04 实测）

- [x] index.html/vendor/langs 中无 `https://` 外域加载资源（`<script src>`/`<link>`/`fetch`/`XHR`/`WebSocket`/`new Worker(url)` 仅同源相对路径）
  —— 库为 `vendor/` 同源分文件（`<script src="./vendor/…">`）；OCR core/worker 经同源 `fetch` → blob；语言包 `langs/` 同源懒加载；`tesseract.js` 的 `corePath` 传约定占位域名（`https://doc2md.local/…`），内部被 blob 拦截重定向，永不真正请求。
- [x] pdf.js：worker 同源文件（`./vendor/pdfjs.pdf.worker.min.js`），无 `workerSrc` 指向 CDN；file:// 下 pdf.js 自动回退主线程 fake worker（功能可用，性能降级——已在 README 注明）
- [x] tesseract.js：`workerPath`/`corePath`/`langPath` 全部本地（vendor 同源 fetch→blob / langs/ 同源），默认值不指向 CDN
- [x] 转换结束 Network 面板：**零外域请求**（2026-09-04 浏览器实测：txt/html/docx/xlsx/pdf/图片 OCR + 边界用例全流程仅同源请求、无 console error）
- [x] 每个分文件库头部注释保留「包名 版本 许可 来源」（vendor/*.js 源文件均含；内联头注释随拆分移除，声明随文件保留）
- [x] `sw.js` 只缓存/响应同源请求、无外域 `fetch`（当前 `CACHE_NAME = 'doc2md-sw-v6'`；自 v4 起采用分段缓存：外壳与必需库 PRECACHE，wasm core / `langs/` / `vendor/cmaps/` 运行时缓存，断网离线全功能）

以上清单约束默认转换路径。唯一例外是设置中显式保存并开启的 BYO 图片 OCR。网页和 PWA 沿用当前来源的 `localStorage` 明文配置，Key 不记入日志或诊断。网页、PWA 和 Android 均检查 JSON 解码后的识别正文。若正文包含本次请求的完整非空有效 Key，丢弃正文并回退本地 OCR。不匹配经过变形的 Key。仅单独导入的图片可在逐张确认目标主机后发送至该端点的 `/chat/completions`。PDF 的本地 OCR 不经过此分支。

`src/ocr-byo.js` 在发送前校验地址，域名与公网仅允许 HTTPS。HTTP 限标准 IP 字面量（IPv4 私网、回环、链路本地、CGNAT，IPv6 回环、链路本地及 ULA）。拒绝用户信息、歧义 IP 和重定向。Web 走 fetch。Android 由 `Doc2mdNative.requestByo` 复核开关、版本与完整目标，用系统 HttpURLConnection 添加鉴权并发送，禁用重定向和缓存。原生侧在解析 URL 前拒绝控制字符和空白，并检查端口及 URI 路径规范化结果。响应按 UTF-8 解码后最多读取 4 × 1024 × 1024 个 UTF-16 代码单元，堆空间不足时相应下调，解析前以常量空间检查整个响应，最多嵌套 64 层，字符串外的括号、逗号和冒号合计不超过 16,384 个，拒绝注释、单引号和非标准分隔符。超限或解析时栈、堆耗尽均按请求失败处理。切换时立即使页面快照失效，通过 `cancelByo` 断开连接并丢弃迟到结果。页面销毁时先摘除该实例的请求，再在后台断开连接。取消、关闭或请求失败均走原有 Tesseract，失败类别写入结果卡，不写入正文。

网页旧值、迁移输入和原生存量凭据都先拒绝含 CR 或 LF 的原值，再按 JavaScript `trim()` 去掉两端空白。掩码、鉴权与回显检查共用有效值，空值不发鉴权头。只读取第一项识别正文，忽略响应头、用量和其他候选。模型名整串等于密钥时拒绝保存。地址按完整子串检查，长度不超过四个 UTF-16 代码单元的密钥容易与版本路径重合，不做地址子串匹配。识别正文的回显检查没有这个长度例外。

预设只填地址和模型。页面另记密钥输入时的规范化端点，保存前核对原配置与输入时的目标。换目标须先确认完整新端点，取消不写入，确认后保持关闭。只有同一端点留空才复用原密钥，保存授权不能替代逐图确认。

Android 的 `readByo` 读取配置和 `writeByo` 成功回执只返回端点、模型、开关、掩码与随机版本。编辑已有密钥的地址或模型时，`readByo` 接收候选地址、模型和版本，在原生端核对，只返回是否误贴。等待核对前作废在途请求，若已有关闭或清除排队，则丢弃核对结果。写入前原生层再次核对有效密钥。修改时串行核对版本，省略 Key 仅可沿用同一规范化端点的凭据。页面等待初始化，写入期间停止发送，最后一次操作确认后才显示新状态。配置不可读时停用并提示用户重试或清除，禁止写回网页存储。

首次保存才创建 AndroidKeyStore AES-256 密钥。每次写入以独立随机 IV 和 GCM 标签保护整份配置，在 noBackupFilesDir 同目录同步密文、回读认证、原子替换并同步目录。未提交的暂存件不参与恢复。迁移时再次读取已提交版本才移除旧键。若两份共存，以认证通过的原生配置为准。清除先删除旧键，再由 `clearByo` 销毁密钥与密文。网页存储删除无法保证底层历史块物理擦除。静态保护也不能阻止已控制应用进程的代码使用已解锁的凭据。

## 7. 测试挂钩

- `window.__doc2md` 提供 `convert`、`sniff`、`registry` 和 `back()` 等入口。
- 合同测试断言「转换结果关键内容存在 / 无 console error / 转换 <500ms / 手机视口 390×844」，样例在 `tests/data/`（脱敏，含中文/表格/图片页）。

`back()` 按屏幕叠放顺序（Top Layer `#resultErrorDialog` > `z:70` `#clearDialog` / `#actionSheet` > `z:60` `#mdViewer` > `z:50` `#searchPage` > 非转换 Tab，见 `src/ui/shell.js` `BACK_LAYERS`）同步处理表中首个打开的层，返回 `'handled'`。转换 Tab 的根层返回 `'exit'`。Android 的 `@capacitor/app` `backButton` 监听在收到 `'exit'` 后调用 `minimizeApp()` 将应用退到后台（而非 `exitApp()`），并通过 `minimizing` 锁防止退后台过程中的连续返回事件重复触发；锁在收到 `appStateChange` 的 `isActive: true`（重新回到前台）时解除，若 `minimizeApp()` 失败则立即解锁并在状态栏提示「退到后台失败，请重试」（见 `src/app.js`）。

| 顺序 | 层 | 打开入口 | 返回动作 |
|---:|---|---|---|
| 1 | 错误对话框 `#resultErrorDialog`（Top Layer） | 失败行的「查看错误」或复制失败回退 | 关闭对话框 |
| 2 | 清除历史确认框 `#clearDialog`（`z:70`） | 设置中的「清除历史」 | 取消并回焦触发按钮 |
| 3 | 操作菜单 `#actionSheet`（`z:70`，高于 `#mdViewer`） | 结果行的「更多操作」 | 收起底部操作表并回焦触发按钮 |
| 4 | Markdown 查看器 `#mdViewer`（`z:60`） | 结果预览、文件记录、系统打开 | 关闭查看器并恢复原焦点 |
| 5 | 全屏搜索 `#searchPage`（`z:50`） | 转换或文件 Tab 的搜索按钮 | 关闭搜索并清空关键词，回到打开搜索的 Tab |
| 6 | 文件或设置 Tab | 底部导航 | 回到转换 Tab |
| 7 | 转换根层 | 启动或切回转换 Tab | 返回 `'exit'`（Android 侧触发 `minimizeApp()` 退后台） |

转换页和文件页共用全屏搜索。转换页查当前会话的转换结果，文件页查已保存历史。键盘关闭会恢复搜索入口焦点，触屏和 Android 返回事件会结束搜索焦点。

查看器底栏的等宽「预览」和「原文」按钮切换同一层内的内容，选中态由 `aria-pressed` 表示。

Android 成功结果的行菜单通过 `Doc2mdNative.share` 和 `Doc2mdNative.open` 交给系统选择器。动作复用该行最近一次保存的 Markdown URI，记录存在本次页面的内存中。分享使用 `application/octet-stream`，打开使用 `text/markdown`，只授予接收应用临时读取权限。

## 8. PWA 与手机适配

> 目标：手机浏览器「添加到主屏幕」= 类 App 体验；离线可用（断网可打开、可转换——转换本身全内存本地，断网也行）。
> **红线相容性**：PWA 资源（manifest/sw/图标）全部同源本地文件，零外发；不经网络加载任何外域内容。

### 8.1 交付物

| 文件 | 说明 |
|---|---|
| `manifest.json` | Web App Manifest：name/short_name/描述图标/`display: standalone`/theme_color |
| `sw.js` | service worker：原子预缓存、导航网络优先、其余同源资源缓存优先 |
| `icons/icon-192.png` / `icon-512.png` | 安装图标（RGBA，any purpose） |
| `icons/icon-512-maskable.png` | maskable 图标（内容缩至 88% 安全区，背景铺满） |
| `icons/icon-180.png` | iOS `apple-touch-icon`（180×180 规格） |
| `tools/gen-icons.mjs` | 图标生成器（零依赖：node 内置 zlib；确定性输出，重跑字节不变） |

`index.html` 心智：head 增加 manifest/theme-color/icon/apple-touch/mobile-web-app meta；body 末尾 SW 注册（仅 http(s)/localhost，file:// 静默跳过，不产生 console.error）。

### 8.2 service worker 离线策略

- **install**：使用独立的 `CACHE_KEY` 和 `Promise.allSettled` 预缓存应用外壳及转换器必需资源。根目录和清单入口请求使用 `cache: 'reload'`，避免把尚未过期的旧页面装入新缓存。全部成功后调用 `skipWaiting`。任一失败时在 SW 控制台记下资源和原因，删除本次缓存并拒绝安装。上一版继续控制页面并保有缓存，下次更新重新尝试。
- **activate**：新 SW 安装成功后，先从同一清单版本的旧缓存尽量复用已下载的语言包、OCR 核心与字体映射，再清理除当前 `CACHE_KEY` 外的 `doc2md-` 缓存，最后调用 `clients.claim()`。同源其他应用的缓存保留。
- **fetch**：
  - 仅处理**同源 GET**；外域/非 GET 一律不拦截（页面本无外域引用，双保险）。
  - 导航请求优先走网络。作用域根目录和 `index.html` 的成功导航（含查询参数）将同一份未重定向的 HTML 同步至两个离线入口，其他页面和错误响应不能替换它们。离线时优先回退到 `index.html`。升级首屏仍由旧 worker 控制时，页面仅在旧缓存中的当前导航响应包含正在执行的完整应用脚本时同步两个入口，不复制运行时 DOM。
  - 其余同源资源：cache-first，miss 则网络并写入缓存（运行时缓存兜底）。
- **版本管理**：`CACHE_NAME` 标识 PRECACHE 清单版本，`CACHE_KEY` 是实际存储键。发布新 SW 脚本时必须换用新的存储键，使安装可与活动版本隔离。
- **局限**：SW 仅 http(s)/localhost 生效；`file://` 双击打开时应用仍离线可用（单文件本质），PWA 安装提示不出现（无桌面安装入口）——这是浏览器的平台限制，如实记录。

### 8.3 手机适配规格

| 项 | 规格 | 落地 |
|---|---|---|
| 触控目标 | ≥44px（高度；宽度随内容但按钮补 `flex` 撑满） | `@media ≤600px`：`.btn { min-height: 44px }`、`.card-actions .btn { flex: 1 1 auto }` |
| 字号 | ≥12px（正文 ≥14px） | `.chip` 11px→12px；移动端正文/按钮 14px、拖放区主提示 22px |
| 对比度 | 普通文本 ≥4.5:1（WCAG AA） | `--accent-soft: #8ab6ff` 用于 chip（on 蓝底 ≈6.7:1）；全站色对经 audit 脚本核验 |
| 大拖放区 | 手机全宽、高度 ≥300px | `#dropzone { min-height: 300px }` |
| 中屏布局让位 | 卡片元信息换行、不横向溢出 | `main max-width 960px` + flex-wrap + `≤600px` 断点 |

### 8.4 Capacitor Android 集成

- 现状：本仓库已安装 Capacitor 依赖并将 Android 原生工程纳入版本控制，具体依赖与工程结构以 `package.json` 与 `android/` 为准（不在此处缓存版本号或计数）。
- 兼容性：Capacitor 作为本地 WebView 容器，与零外发型离线 Web 产物完全兼容（无服务端、无 CDN）；构建时由 `tools/build.mjs` 同步交付面至 `www/` 供原生打包。
- 原生能力边界：Android 侧系统打开方式（intent-filter）与转换历史库规格分别见 §9 与 §10。

### 8.5 界面语言与会话

| 环境 | 偏好的唯一持久来源 | 跟随系统 |
|---|---|---|
| 浏览器与 PWA | 本地存储 `doc2md-language` | 按 `navigator.languages` 的顺序匹配，监听 `languagechange` 与其他标签页的存储变化 |
| Android 13 及以上 | `LocaleManager.applicationLocales` | 空列表表示跟随系统，候选语言取自 `systemLocales` |
| Android 12 及以下 | 原生私有偏好 | 启动时在 Activity 初始化前将选择交给 AppCompat，候选语言取自系统资源配置 |

未保存偏好时默认跟随系统。按候选顺序识别中文和英文，跳过其他语言，全部不匹配时显示简体中文。匹配结果不写入偏好。设置中「跟随系统」排在最左侧，与外观组对齐。

Android 13 及以上只在存在旧版私有选择、系统应用语言列表为空且旧选择为具体语言时迁移。已有系统应用语言优先，处理后移除旧键。空列表无需初始化写入。旧版本已写入系统的简体中文与用户手选的简体中文无法区分，两者均保留。

`AppLanguage` 和 `src/ui/language.js` 之间的桥接及 `src/i18n.js` 的小型消息字典为项目自写。WebView 串行提交选择，启动、恢复和配置变化时从原生回读，丢弃迟到的旧回执。系统变化只触发回读。Activity 接管 `locale` 和 `layoutDirection`，以免切换时重建 WebView、丢失内存中的文档或重放分享。语言切换不会另行持久化文档、附件或密钥。进程终止后仍遵循原有的会话生命周期。

界面中文原句作为消息标识和缺译兜底。`src/en.js` 按整句提供翻译，使用命名变量和 `Intl` 格式化日期、数字与复数。启动时只登记静态模板，随后通过节点绑定重绘动态标签与无障碍属性。转换器消息由 `src/ui/report.js` 在显示时匹配整句。添加转换警告时同步更新消息模板和测试，避免改写用户正文、附件名或工作表名。

## 9. 打开方式（系统 intent-filter · 卡 059 / B018）

> 目标：文件管理器里点 `.md` / `.markdown` ⇒ 选择器出现「文转MD助手」⇒ 打开即渲染（可切原文）；冷启动与热启动都成立；**零新增权限、零外发**。

### 9.1 声明面（`android/app/src/main/AndroidManifest.xml`）

| 项 | 值 | 说明 |
|---|---|---|
| action / category | `android.intent.action.VIEW` + `android.intent.category.DEFAULT` | 此过滤器只接「打开」。接收文件分享见下节独立入口 |
| activity | `.MainActivity`（`exported="true"` / `launchMode="singleTask"`） | 热启动复用同一 Activity；A4 的取证点 = logcat 里 onCreate 只出现一次 |
| scheme | 仅 `content` | ⛔ 不声明 `file`：API<29 需存储权限、29+ 分区存储同样读不到 ⇒ 与零新增权限冲突（A10 登记为已知限制） |
| MIME | `text/markdown` · `text/x-markdown` · `text/plain` | 文件管理器报的三种常见类型 |
| 兜底 | `*/*` + `pathPattern`（`.*\.md` / `.*\..*\.md` / `.*\.markdown` / `.*\..*\.markdown`） | ⛔ 不声明裸 `*/*`、⛔ 不声明无 pathPattern 的 `application/octet-stream`（会接住所有未知二进制） |

### 9.2 能力拆分（C1–C5，2026-10-22（三）约定）

> **清单面**：release 合并清单只有 `INTERNET`；无 FileProvider/自定义 provider（`androidx.startup.InitializationProvider` 是 AndroidX 库注入，非本 app 声明、无读写权限）。debug 变体额外声明一个 **debug-only `PipeProvider`**（A15 用，appId 后缀 `.debug`；release 不受影响）。

| 能力 | 实现 | 全文是否过 bridge |
|---|---|---|
| **C1 预览**（默认） | 原生只回 ≤ **4 Mi 字符**（UTF-16）预览 + `truncated` / `size` 元数据；JS 再兜一层硬限 | ❌ 不过 |
| **C3 原文下载** | 原生按 URI **流式**写当前保存目录，不经 bridge | ❌ 不过 |
| **C4 原文复制** | 原生 `ClipboardManager`；**≤1 MiB（UTF-8 字节）**，超限/已截断 ⇒ 明确拒绝并提示下载 | ❌ 不过 |
| **C2 全文查看**（候选） | `convertFileSrc` + `fetch`；**先 spike（A14）后实现**，未通过不写 | —（未实现） |
| **C5 失败提示** | 预览/下载/复制/全文四条能力**各自**可见失败文案 | — |

> ⛔ 「默认预览可用」≠「raw 全文已解决」（A8d）。>4 Mi 且 C2 未实现时，raw 态显示「全文未加载（文件过大）」（A8b），⛔ 不用截断文本冒充全文。

### 9.3 读取、过桥与原生原文动作

- 一律走 `ContentResolver.openInputStream(content://)`；⛔ 不建 `FileProvider`、⛔ 不假设 URI 可 seek（pipe/socket 类 provider 天然回退到 `InputStream`）。
- **读取**：只读前缀 ≤ **16 MB 字节**（够解出 4 Mi 字符）；严格 UTF-8（前缀用 `endOfInput=false`，整读用 `true`）；含 NUL 或解码失败 ⇒ 非文本。
- **两个口径别混**：**读取上限 50 MB**（超限 `too_large`），**预览上限 4 Mi 字符**（UTF-16 `String.length`，与 058 `MAX_SOURCE_CHARS` 同口径）。
- **C3 SHA-256 口径**：对象 = 源文件完整字节流（`content://` 原始字节；不解码/不换行/不 trim/不补 BOM）；范围 = `[0, size)`；一致性 = 下载件 sha256 **必须等于**源件 sha256（测试独立计算，⛔ 不信 app 自报）。
- **C3 完整性**：`written == expected`（size 已知时）才成功；`update IS_PENDING=0` 返回值必须 > 0；异常删除已插入的 pending 行；回包用实际 `DISPLAY_NAME`（重名不误导）。
- **C4 复制**：≤1 MiB 时原生写剪贴板；>1 MiB 或预览已截断 ⇒ 返回 `copied:false, reason:too_large`，界面提示改用下载。写后 `getPrimaryClip()` **回读自检**，返回 `verified`（界面显示「回读校验通过」）。
- 原生日志：`OPEN_PREVIEW bytes_read=… chars=… bytes_sent=… chars_sent=… truncated=…`（证明 JS 收到的 ≤ 硬限）。⚠️ 该 ROM 的 logd 默认丢弃第三方 app 日志（`logcat` 无条目），本机以截图 + 代码 + sha 取证。

### 9.4 冷启动 / 热启动

- `BridgeActivity.load()` 在 bridge 建好后**立刻**把 launch intent 交给 `onNewIntent`（8.5.2 L51）⇒ 此时 JS 可能还没订阅：`load()` 与 `handleOnNewIntent()` **都只发起一次后台读**，按 **action+uri 去重**（同一 intent 只读一次）。
- **generation**：每次请求自增 `openSeq`；只有最新请求能写 pending（慢的旧请求完成即丢弃）；JS 侧再按 `seq` 丢弃迟到回包（F19）。
- JS 启动后 `consumePendingOpen()` 取走即清；原生仍在读（`reading=true`）⇒ 退避重试 **≤10 s（40 × 250 ms）**。
- 外部文件打开直接由既有原生插件 `Doc2mdNative` 通过 `Plugin.handleOnNewIntent` 接收（不经 `@capacitor/app` 的 URL 打开监听；`@capacitor/app` 用于 Android 系统返回键与前后台状态监听，见 §7）。

### 9.5 失败语义（五类 + C5）

| 类别 | 触发 | 用户可见 |
|---|---|---|
| `no_access` | URI 无读权限 / SecurityException | 查看器内 + 状态栏：「无法读取该文件（文件管理器未授予读取权限）」 |
| `empty` | 0 字节 | 「文件内容为空（0 字节）」 |
| `binary` | 非 UTF-8 / 含 NUL | 「这不是文本文件，暂不支持打开」 |
| `too_large` | > 50 MB（读取拒绝；≠ 4 Mi 字符的预览截断） | 「文件超过 50 MB 上限，暂不支持打开」 |
| `read_failed` | 其它 IO 异常 | 「读取文件失败，请重试」 |

失败时**主区域不空白**，且不产生 console / page error。下载/复制失败同样走状态栏可见文案（⛔ 静默）。

### 9.6 两态与安全（A8a / A8b）

- ≤4 Mi 字符：`.md`/`.markdown` 默认**渲染态**；`text/plain`（扩展名不是 `.md`）默认**原文态**；textarea 与读入文本逐字一致 —— `\r\n` / 单独 `\r` / `\n` **三者等价**（平台归一，2026-10-22 约定 P1），BOM 与其余字符不变；「复制原文」保留源文本。
- >4 Mi 字符（C2 未实现）：raw 态**不得**展示截断文本，必须显示「全文未加载（文件过大）」+ 下载/复制入口；预览态照常（C1）。
- 外部 md 与「粘贴/转换」走**同一条** `renderMarkdown`/`mountPreview` 链（marked + DOMPurify + 7 类载体剥离）；预览触发 **0** 个外域请求。

### 9.7 已知边界（如实）

- **A2 机制（2026-10-22 实测更正）**：Material Files（`me.zhanghai.android.files`）点 `.md` 发的是 **`ACTION_VIEW` + `content://me.zhanghai.android.files.file_provider/…` + `typ=text/markdown`** —— 与本 app 过滤器完全匹配；未出选择器是因为**系统已有默认处理者**（OEM 办公套件）。清除该默认（`pm clear-package-preferred-activities com.vivo.smartoffice`）后选择器出现「文转MD助手」，点选即打开（`launchedFromPackage=me.zhanghai.android.files`）。
- **系统「文件」的 `OPEN_DOCUMENT + file://` 链**不属于本 app（`file` scheme 需存储权限，卡外）；A10 维持已知限制。
- **`pathPattern` 在 APK 内会被 aapt2 归一**（`.*\.md` → `.*.md`）：`SIMPLE_GLOB` 里 `.` 是字面量 ⇒ 语义不变；契约按归一后形态断言。
- **pending 单槽**：连续两个 intent 只保留最后一个（最新请求赢；旧回包丢弃）。
- **C2 未实现前**：49 MB 文件可**预览**（前 4 Mi 字符）+ 可**下载原文**（sha 一致），但 raw 全文不可见 —— 这是能力边界，不是失败。
- **竞态守卫（Z9-16/Z9-17，真机）**：`tools/race-059.mjs` 用 debug-only `RaceFixtureProvider`（pipe，可 `delayMs`/`shortWrite`）+ `RaceClipReceiver` 驱动「A 慢 / B 快」，断言 UI / 下载 #2 / 复制三者 = B、`OPEN_COMMIT` 恰 1 条、A 必 `OPEN_DROP`；C3 四漏洞同脚本。证据写 `files/race/native.log`（ROM 丢 logcat 时仍可复核）。`--expect-red` 旧原生构建必须 exit 1。⚠️ 负例构建 = `25e392f` 原生 + 当前 web 资产：旧 JS 在小文件上不走原生动作，无法暴露该 P1。
- **A15 非 seekable 已实测**：debug-only `PipeProvider`（`ParcelFileDescriptor.createPipe`，非 seekable）打开 5 MB ⇒ 预览 495 ms、下载 5,000,011 B **sha 一致**、复制回读通过；读取路径从不用 `AssetFileDescriptor`/`getStatSize`，恒走 `openInputStream`。

### 9.8 Android 分享文件进入转换页

`MainActivity` 的独立过滤器声明 SEND、SEND_MULTIPLE、DEFAULT 和五类 MIME。常规[二进制分享](https://developer.android.com/training/sharing/send)把 URI 放进 EXTRA_STREAM，未设置 Intent.data。按 [Android 匹配规则](https://developer.android.com/guide/components/intents-filters#Resolution)，在过滤器限定 scheme 会漏掉这类分享。系统不依据 extras 筛选目标，因此发送方的通配 MIME、仅有文字的 text/html 或带 file URI 的请求可能显示目标。原生侧仍拒绝这些输入，普通 text/plain 和 application/octet-stream 不在分享白名单。

Capacitor 的 BridgeActivity.load 已转发启动 Intent。热启动先 setIntent 再交给同一插件。ShareIntent 先检查类型、数量及每个 URI，只接受有 authority 的 content URI。EXTRA_STREAM 优先，缺失时取 ClipData。复制只用当前可读权限，不申请持久授权。ShareInbox 按顺序后台读取，SIZE 仅供预检，实际每件最多 50 × 1024 × 1024 字节。私有 cacheDir/incoming 下使用随机文件，展示名去除路径和控制字符，按输出主名去重。

Doc2mdNative 在开始和结束时发送只含 seq 的 doc2mdShare。页面先监听，再主动 consumePendingShare。重复通知不会再次取走结果。新批次使旧复制和页面任务失效。通过 convertFileSrc 逐件读取同源缓存，空 POST 由 Capacitor 本地路径处理器响应，避开 Service Worker 对 GET 的运行时缓存，禁止重定向。按实际字节数复核后创建 File，复用 handleFiles、sniff 和 Office Worker。文本必须有 HTML 结构特征。整批读完并确认仍是当前批次才提交结果行，历史仍只记成功保存。结束时按 seq 调用 releaseShare。替换、退出和异常均回收临时文件，下次启动在首批写入前清扫残留。

### Android 保存目录与提交

设置通过 `getSaveDirectory`、`pickSaveDirectory` 和 `resetSaveDirectory` 读写原生偏好。只有 Android 显示目录操作。系统 `ACTION_OPEN_DOCUMENT_TREE` 决定可选范围。原生检查返回的读写标志、持久授权和目录创建能力。应用私有偏好保存树 URI、显示名及待释放的授权，不推导文件系统路径。取得新授权前先登记，提交新选择后才释放旧授权。重选同一目录不释放当前授权。未回收成功时阻止申请更多目录，仍允许恢复默认。启动与再次读取时重试回收。

`saveText`、`savePendingOriginal` 和 `beginBinary/appendBinary/endBinary` 共用后台队列和 `SaveSession`。原文从源 URI 流式读取。ZIP 每块至多 512 KiB，开始时传总长，后续调用带本次会话标识。分块期间拒绝目录变更和并发分块会话。无自定义选择时使用 MediaStore 的待发布记录，低于 API 29 时沿用公共下载目录，系统可能拒绝写入。自定义目录不可用时直接失败。

SAF 枚举子文档，拒绝不完整列表，在扩展名前避开重名。通过 `createDocument` 创建，只对返回的同树新文档写入。输出关闭后分块回读，核验长度与 SHA-256，再发布并查询真实显示名。结果含 `filename`、`bytes`、`location`、`custom` 和文档 `uri`（旧版公共目录返回 `path`）。SAF 失败或取消只允许删除本次创建且有 `FLAG_SUPPORTS_DELETE` 的文档。提供方不保证原子发布，删除失败时提示检查残留，进程被强制终止时无法保证运行清理。

## 10. 转换历史库（批次 2 · 2-5「文件」Tab · 卡 060）

### 10.1 数据面（app 私有 JSON）

- 位置：`filesDir/doc2md-history.json`（原生插件 `historyFile()`）；⛔ SQLite / Room；⛔ localStorage / sessionStorage / IndexedDB。
- schema **v1**：`{ "schemaVersion": 1, "keepHistory": boolean, "records": [ { "id", "name", "uri", "bytes", "mime", "kind", "createdAt" } ] }`；`kind ∈ {md, zip}`；`createdAt` = epoch ms；列表按 `createdAt` 倒序（同值按插入序）。
- **稳定 ID** = UUID v4（创建时一次并持久化）；⛔ 用文件名 / 索引 / 纯时间戳判身份。`crypto.randomUUID` 缺失时回退 `getRandomValues`（旧 WebView）。
- 只记**成功保存**：`uri` 非空 + `bytes > 0` + 回查到的 MediaStore 或 SAF `DISPLAY_NAME`。自定义目录另存可选的 `location` 显示名，缺省沿用默认目录。切换目录不迁移历史，旧树授权失效时阻止预览与转发并提示重新选择。失败 / 取消 / keep off / 浏览器 `<a download>` 一律不记。

### 10.2 上限 / 淘汰 / 删除语义

- `LIMIT = 200` **只有一处**（`src/history-store.js`）；恰好 200 条不淘汰；第 201 条写入后仍 200 条，淘汰键 = `createdAt` 升序（同毫秒按插入序）**恰好 1 条**。
- **只删记录、⛔ 删文件**：历史模块对已下载产物 **0** 个 `ContentResolver.delete` / `File.delete` / MediaStore delete（允许删自己的 `.tmp`）；「淘汰 / 清除 / 移除记录」都不碰文件。
- 静默淘汰（不弹 toast），但契约必须证明「淘汰发生 + 文件仍在」（Z10-2 + 真机矩阵 #14）。

### 10.3 原子写与损坏可见

- 原生 `historySave`：写 `history.json.tmp` → `flush` → `getFD().sync()` → `renameTo(target)`；**rename 失败保留旧文件**并返回 `{ok:false}`（⛔ 先删旧文件）。JS 侧「写失败 ⇒ 状态回滚 + 可见提示」，⛔ 把保存失败算成历史失败。
- `historyLoad` 读整份 JSON；`schemaVersion` 不符 / 非法 JSON / 重复 id ⇒ `corrupt`：App 正常启动、文件页显示「历史记录读取失败」+「重置记录」，原文件保留（⛔ 崩溃、⛔ 静默清空）。

### 10.4 打开 / 分享（API 29+）

- 行点击：`.md` → 内置查看器（`readContentUri` 经 `ContentResolver` 读，≤4 Mi 字符 + 截断标记；复用 058 `openMarkdownViewer`）；`.zip` → `ACTION_VIEW` + content URI + `FLAG_GRANT_READ_URI_PERMISSION` + `ClipData`；失败可见且分享仍可用。⛔ 用 `ACTION_SEND` 代替打开。
- 右侧图标：`ACTION_SEND` + `EXTRA_STREAM` = content URI + 正确 MIME + 临时读授权 + `ClipData` + `createChooser`；真机验收要求**接收方实际打开 / 保存**（只看面板弹出不算过）。
- **分享 MIME（兼容例外 · 2026-10-23 约定 A）**：文件分享 Intent 的 `.md` = `application/octet-stream` —— QQ 收到 `text/markdown` 会当**文本预览**（只存进「QQ > 文件」，没有发送动作）。⚠️ 这是**兼容性例外**，⛔ 不得描述为 Android 官方推荐标准。MediaStore 保存的 MIME 仍为 `text/markdown`、扩展名保持 `.md`；ZIP 分享仍 `application/zip`；⛔ `*/*`、⛔ 按目标应用分流。接收方读到的字节不变。
- ⛔ 不引入 FileProvider（卡 013 删掉的不是原样恢复）；分享 / 打开只用 MediaStore 或 SAF 文档 `content://` + 临时授权。⛔ 新增任何权限（release 仍只有 `INTERNET`）。

### 10.5 支持矩阵（写死；Z10 与真机共用）

| 能力 | API 29+ | API 24–28 | 浏览器（无原生） |
|---|---|---|---|
| 历史写入 | ✅ | ❌「当前系统不支持历史记录（需 Android 10+）」 | ❌「浏览器版不保存历史；APK 可用」 |
| 列表 / 搜索 | ✅ | ✅ Tab **不隐藏**；空态说明 | ✅ Tab **不隐藏**；空态说明 |
| 打开 / 分享 | ✅ | ❌ 明确提示、⛔ 误报成功 | ❌ 明确提示 |
| 保留开关 / 清除 | ✅ | ❌ 置灰 + 说明 | ❌ 置灰 + 说明 |

### 10.6 交互口径

- 搜索 = **app bar 图标 → 点击展开输入框 → `✕` 收起**（2026-10-23 约定恢复卡面 / v8 形态；⛔ 列表上方常显框）：图标只在「文件」页显示，展开后 app bar 进搜索态（标题/图标让位）且输入框聚焦，收起时清空关键词；`type="text"` + `inputmode="search"` + `enterkeyhint="search"`（⛔ `type="search"` 双 X）；输入时**框内实时「匹配 N」** + 页头 `匹配 N / 共 M 项`；按键盘「搜索」键 ⇒ 跳到首条匹配并高亮 1.6 s；无匹配独立空态；切走 Tab 退出搜索；搜索不改数据。
- 清除：设置「历史」组入口 → 二次确认（focus trap / Esc 取消）→ 只清记录、`keepHistory` 不变；空态「历史记录已清除」。
- 保留开关默认开；关闭后新转换不写、旧记录保留、当前结果仍可查看 / 分享；状态跨重启持久。
- 「上次转换」读**同一数据源**（本次会话结果优先，否则最近一条记录）；点击切「文件」Tab + 滚动定位 + 高亮；⛔ 另造第二份数据。

### 10.7 测试缝与真机守卫

- `window.__doc2md.history` = `load / append / remove / clear / setKeep / search / getState / check / __setBackend / __reset / refresh` + 纯函数（`relTime` / `fmtSize` / `parseState` / `listOrder` / `evictIndex` / `filterRecords`）；浏览器测试用 memory 后端。
- debug-only 原生注入：`historyFailNextWrite`（写失败负例）、`historySeed`（199 + 1 条真实文件 ⇒ 200/201 矩阵）；release 为空操作。
- 真机矩阵由 `tools/race-060.mjs` 驱动（不为 `npm test` 负担）：200/201 淘汰后文件仍可查 / 可打开、重启一致性、失效行、API 28 模拟、分享接收方实读、诊断日志不含记录名。
