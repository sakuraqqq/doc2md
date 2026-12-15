/* 混合 PDF 要逐页判断。以前按全书文本量判断，会漏掉夹在文字页里的扫描页。
 * 文本长度 <10 或有效占比 <40% 时尝试 OCR，是否采用看 pageTextWithOcr。
 * 进度写入 #status，输出按 <!-- page N/M --> 分页（架构 §4.3）。
 *
 * 真实 Chromium 打印的 PDF（v0.1.4，2026-09-14）：代码字体只有一种字宽，549.8/1000。
 * 页脚同一位置的文字重复画了 4 份，每页 168–252 对。同行同位置的重复文本只保留一份。
 * 等宽代码用围栏包起来，避免 # 注释变成标题。字体要按全篇统计，见 documentMonospaceFonts。 */
import BLINE from './bline.js';
import { collapseCjkSpaces } from './cjk.js';
import { getOcrWorker } from './ocr.js';
import { ENABLE_COLUMN_REORDER, detectColumns, mergeRuns, readingOrder, repeatedMargins } from './pdf-layout.js';
import { setStatus } from './ui/index.js';

async function ocrPageToText(page, idx, pageCount) {
  setStatus(`OCR 第 ${idx}/${pageCount} 页…`);
  const viewport = page.getViewport({ scale: 2 });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext('2d');
  await page.render({ canvasContext: ctx, viewport }).promise;
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
  const worker = await getOcrWorker();
  const r = await worker.recognize(blob);
  const text = (((r && r.data) || {}).text || '').trim();
  setStatus(`第 ${idx}/${pageCount} 页 OCR 完成`);
  // 2026-09-09：OCR（tesseract 中文）会在汉字间插入词分空格（「湖南 新 晃」）——仅 OCR 路径后处理
  //（文字层路径的空格是真实排版信息，不动；见 src/cjk.js）
  return collapseCjkSpaces(text);
}

/* ---------- PDF 文本层提取：operator list 重建 text runs（2026-09-05）
 * 问题：pdfjs getTextContent 会把「同字体同行的相邻 Tj」合并进一个 TextItem（setTextMatrix 不触发 flush），
 *       且它对「缺失空格字符的字间距位移」不补空格（shouldAddWhitespace 只在已有空格之后生效）→ 单词粘连。
 * 方案：用 getOperatorList 的 showText（逐 Tj/TJ run，含每 glyph unicode/width 与定位矩阵）重建 run 序列，
 *       保留 run 边界；同一行内相邻 run 按下述规则补空格后拼接：
 *   规则A：gap = run.x - (prev.x + prev.w) > max(fontSize)/3（显式字间隙——实时标定：真实 Word 导出
 *          per-word run，缺空格时的间隙 ≈ 空格宽 > 字高/3）。
 *   规则B：0 < gap 且 prev 末字符与 run 首字符均为 [A-Za-z0-9]（run 边界 = 词边；兜底捕获合成样例
 *          sample-spacing.pdf——其间隙仅 0.44pt 的几何异常形态；CJK/标点不触发）。
 *   规则C：相邻 run 边界均 CJK（prev 末字符与 run 首字符同为
 *      汉字/假名/谚文）→ 规则 A/B 一并跳过。cmaps 路径 CID 逐字 run（每字一个 showText）的字间隙
 *      会命中规则 A → 中文被打散成「世 界 标 准 化」；CJK-拉丁 边界不抑制（质量 chain/2023 年
 *      的合理空格照常按 A/B 判定；实际空格字形 run 到达时由既有 guard 防双空格）。
 * 兜底：getOperatorList 异常时回退 getTextContent（旧行为）。
 */
/* 算子常量（pdfjs-dist 3.11.174 实测核对，2026-09-14：10 项全部一致；升级 pdf.js 需重新核对） */
const PN = { BT: 31, ET: 32, TL: 36, TF: 37, TD_MOVE: 40, TD_LEAD: 41, TM: 42, NL: 43, SHOW: 44, SHOW_SPACED: 45 };

/** ascii 统计可见 ASCII 字形，letters 只统计其中的字母。 */
function countAsciiGlyph(acc, ch) {
  const c = ch.charCodeAt(0);
  if (c >= 128) return;
  acc.ascii++;
  if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122)) acc.letters++;
}

/** 单个 glyph 项累加进 { str, w, gw, ascii, letters }：字形对象取 unicode/width，对象型定位修正取 h（文本空间）。
 * 顺带记下原始 glyph 宽度（gw，千分之一 em）与 ASCII 字类计数（见 countAsciiGlyph）。 */
function addGlyph(acc, g, fontSize) {
  if (!g || typeof g !== 'object') return;
  if (typeof g.unicode === 'string') {
    const gw = g.width || 0;
    acc.str += g.unicode;
    acc.w += (gw * fontSize) / 1000;
    if (g.unicode.trim() !== '') {
      acc.gw.push(gw);
      countAsciiGlyph(acc, g.unicode);
    }
  } else if (typeof g.h === 'number') {
    acc.w += g.h; // 对象型定位修正（文本空间）
  }
}

/** showText/TJ 的 glyph 序列 → { str, w, gw, ascii, letters }：数值项 = 千分之一 em 的字距调整；对象项见 addGlyph */
function glyphRun(glyphs, fontSize) {
  const acc = { str: '', w: 0, gw: [], ascii: 0, letters: 0 };
  for (const g of glyphs) {
    if (typeof g === 'number') { acc.w += (g * fontSize) / 1000; continue; } // TJ 数值调整（千分之一 em）
    addGlyph(acc, g, fontSize);
  }
  return acc;
}

/** 屏幕方向 y（页顶 → 页底：值大在前）。2026-09-14 修复：Tm 的 d < 0（翻转文本矩阵）时，
 * 文本空间 y 与屏幕方向**相反**——真实 Chromium 打印 PDF 一律写 `1 0 0 -1 x y Tm`（node 侧
 * pdfjs-dist 算子级取证：首样本页 1324 处，阅读顺序对应 cy **递增**）；而 d = +1 的文档
 * （如既有 sample-spacing.pdf）阅读顺序对应 cy 递减。统一换算成 sy 后再按 sy 降序排，两种都正确。 */
function screenY(st) {
  return st.flip ? -st.cy : st.cy;
}

/** Tj/TJ：按当前文本状态产出一条 run（空串不产出），并把笔位移到 run 末尾。
 * run 带上 fontId / glyph 宽度 / 可见 ASCII glyph 数（等宽判据只消费这三项）。 */
function showTextRun(st, args, runs) {
  /* 2026-09-16：**有效字号 = Tf × 文本矩阵缩放**（真机 WPS 导出：280 × 0.05 = 14）。
   * 旧实现直接用原始 Tf ⇒ 字形宽度虚高 20× → 一切以字宽/字号为基准的判据（间距规则、行分组容差、
   * 叠印去重）同时失真。Tm.a = 1 的文档（Chromium 打印、Word/LaTeX 导出等）st.sx 恒为 1 ⇒ 本行行为逐字节不变。 */
  const fs = st.fontSize * st.sx;
  const { str, w, gw, ascii, letters } = glyphRun(args[0] || [], fs);
  if (str !== '') {
    runs.push({ str, x: st.cx, y: st.cy, sy: screenY(st), w, fontSize: fs, fontId: st.fontId, gw, ascii, letters });
  }
  st.cx += w;
}

/** 算子参数取值：PDF 允许省略尾参（缺参按 0 计）。 */
const argAt = (args, i) => args[i] || 0;

/** Td、TD、T*、TL 的参数都要乘 Tm 的缩放。位移和字号曾各算各的，导致位置错乱（2026-09-16）。 */
const tdx = (st, v) => v * st.sx;
const tdy = (st, v) => v * st.sy;

/** 行矩阵平移（`Td`/`TD`）：x 回到行原点 `lx`（平移的是**行矩阵**，不是当前笔位），
 * y 按缩放折算后累加。 */
function moveLine(st, dx, dy) {
  st.lx += tdx(st, dx);
  st.cx = st.lx;
  st.cy += tdy(st, dy);
}

/** 文本状态初值工厂。注：`BT` 只复位 cx/cy/lx/sx/sy——leading 与 flip 属文本状态，BT **不**重置。 */
function newTextState() {
  return { fontSize: 0, fontId: '', cx: 0, cy: 0, lx: 0, leading: 0, flip: false, sx: 1, sy: 1 };
}

/* 文本算子分派表：st = 文本状态（fontSize/fontId/cx/cy/lx/leading/flip），args = 算子参数，runs = 输出累积。
 * 按 PDF 规范， BT 将文本矩阵/行矩阵重置为单位阵——跨 BT...ET 块，
 * Td/TD/T* 从**各块自己的**文本空间原点起步（上一块的尾部平移不复用）。若不重置，下一块的 Td 会累加到
 * 上一块的 cx/cy 上 → 行坐标错乱、跨块行序倒挂。注：leading 属文本状态（BT 不重置），保留。
 * flip 说明（2026-09-14）：Tm 的 d 符号决定文本空间 y 的朝向——翻转矩阵（d < 0，Chromium 打印 PDF
 * 的通用形态）下，阅读顺序对应 cy 递增；非翻转（d > 0）下对应 cy 递减。见 screenY()。
 * lx 说明（2026-09-14）：PDF 的 Td/TD/T* 平移的是**行矩阵**，笔位随之回到行原点（Tm = Tlm），
 * 不是在当前笔位上再加 delta。样例 sample-overprint.pdf 的 `0.3 0 Td` 三连绘正是靠此语义叠在同一处
 *（pdf.js getTextContent 复核：x = 72 / 72.3 / 72.6）；用「笔位累加」模型会把三份叠印算成
 * 72 / 206.868 / 341.736 的横向排布，叠印判据（|Δx| < 0.5 字宽）永不命中。 */
const TEXT_OPS = {
  [PN.BT]: (st) => { st.cx = st.lx = 0; st.cy = 0; st.sx = 1; st.sy = 1; },
  [PN.TF]: (st, args) => { st.fontSize = argAt(args, 1); st.fontId = args[0] || ''; },
  [PN.TM]: (st, args) => {
    st.cx = st.lx = argAt(args, 4);
    st.cy = argAt(args, 5);
    st.flip = argAt(args, 3) < 0;
    /* 2026-09-16：文本矩阵的**缩放**必须参与——`hypot(a,b)` 为水平缩放、`hypot(c,d)` 为垂直缩放。
     * 真机 WPS 导出 PDF 为 `Tm = [0.05 0 0 -0.05 …]`（Tf 280 → 真实 14pt；逐字 `TD` 推进 280 → 真实 14）：
     * 旧实现按原始参数累加 ⇒ ① 同一视觉行的两个文本对象按 x 排序后**交错**（放大 20×）
     * ② 行分组容差 `fontSize/2` 虚高 ⇒ **多个视觉行被并成一组**。
     * 用 hypot 而非 `|a|`：旋转 90° 的 PDF（a=0, b=±1）也得到正确的缩放 1。
     * Tm 的 e/f 是**用户空间**平移，不参与缩放（保持原样）。 */
    st.sx = Math.hypot(argAt(args, 0), argAt(args, 1)) || 1;
    st.sy = Math.hypot(argAt(args, 2), argAt(args, 3)) || 1;
  },
  [PN.TD_MOVE]: (st, args) => moveLine(st, argAt(args, 0), argAt(args, 1)),
  [PN.TD_LEAD]: (st, args) => { st.leading = -tdy(st, argAt(args, 1)); moveLine(st, argAt(args, 0), argAt(args, 1)); },
  // A2（2026-09-14 修复）：TL(36) 此前缺表——leading 恒 0 → T* 不换行，用 TL+T* 定位的文档三行压成一行
  // 且粘连（样例 sample-tl-leading.pdf 实测）。口径：leading 存**规范值**（TL 参数即 leading，不取负，
  // 与 TD 的 `-ty` 同得正值）；nextLine 的推进方向随 flip 定向（翻转矩阵下 cy 递增才是向下）。
  [PN.TL]: (st, args) => { st.leading = tdy(st, argAt(args, 0)); },
  [PN.NL]: (st) => { st.cy += st.flip ? st.leading : -st.leading; st.cx = st.lx; },
  [PN.SHOW]: showTextRun,
  [PN.SHOW_SPACED]: showTextRun,
};

async function pdfPageRuns(page) {
  const opList = await page.getOperatorList();
  const runs = [];
  const st = newTextState();
  for (let i = 0; i < opList.fnArray.length; i++) {
    const op = TEXT_OPS[opList.fnArray[i]];
    if (op) op(st, opList.argsArray[i] || [], runs);
  }
  return runs;
}

/** 汉字、假名和谚文之间不补空格。 */
function isCjkChar(ch) {
  const c = ch.codePointAt(0);
  return (c >= 0x4e00 && c <= 0x9fff) || (c >= 0x3040 && c <= 0x30ff) || (c >= 0xac00 && c <= 0xd7af);
}

/** 规则B（见文件头注释）：run 边界 = 词边——gap>0 且前后文本均 ASCII 词字符、且两侧无既有空格 */
function asciiWordEdge(prev, r, text) {
  const gap = r.x - (prev.x + prev.w);
  return gap > 0 && /[A-Za-z0-9]$/.test(text) && /^[A-Za-z0-9]/.test(r.str) &&
    !/ $/.test(text) && !/^ /.test(r.str);
}

/** 行内空格判定（规则 A/B/C）：true = 在 prev 与 r 之间补一个空格。
 * 规则A：显式字间隙 gap > 字高/3；规则B：见 asciiWordEdge；规则C：相邻 run
 * 边界均 CJK（前一 run 末字符 + 后一 run 首字符）→ A/B 都跳过——cmaps 路径 CID 逐字 run 会把中文打散
 * （`世 界 标 准 化`）；CJK-拉丁边界不受抑制（`质量 chain`/`2023 年` 的合理空格照常按规则判定）。
 * 前后已有空格（str 自带或上一 run 尾随）时不再补——防「列布局」误判造成双空格。 */
function needsSpace(prev, r, text) {
  if (isCjkChar(prev.str.slice(-1)) && isCjkChar(r.str.slice(0, 1))) return false;
  const ruleA = r.x - (prev.x + prev.w) > Math.max(prev.fontSize, r.fontSize) / 3;
  if (!ruleA && !asciiWordEdge(prev, r, text)) return false;
  return !/ /.test(text.slice(-1)) && !/^ /.test(r.str);
}

/** 按 sy 分组（sy = 屏幕方向 y，页顶 → 页底递减；容差 = run 字号（近似行高）/2）
 * 2026-09-14：此前按原始 cy 降序排——翻转 Tm（d < 0）文档的阅读顺序对应 cy 递增，排序结果整段倒置。
 * 现改为按 screenY() 换算后的 sy 降序排，翻转/非翻转两种坐标系都得到「页顶在前」的行序。 */
function groupRunsIntoLines(runs) {
  const lines = [];
  const sorted = [...runs].sort((a, b) => b.sy - a.sy);
  let cur = [];
  for (const r of sorted) {
    const topY = cur.length > 0 ? cur[cur.length - 1].sy : r.sy;
    if (cur.length > 0 && Math.abs(r.sy - topY) > Math.max(r.fontSize, 1) / 2) {
      lines.push(cur);
      cur = [];
    }
    cur.push(r);
  }
  if (cur.length > 0) lines.push(cur);
  return lines;
}

/** 同位置叠印（页脚/水印在同一处重复绘制）——文本完全相同且起点几乎相同的相邻 run 只留一份。
 * 判据：|Δx| < 0.5 × 平均字宽（run.w / 字符数）；跨行不并（只在单个行对象的 run 序列内比较，
 * 且与「已保留的上一份」比——四连绘时第 2/3/4 份都命中同一基准）。 */
function isOverprintRun(prev, r) {
  if (prev.str !== r.str) return false;
  const charWidth = r.w / Math.max(1, [...r.str].length);
  return Math.abs(r.x - prev.x) < 0.5 * charWidth;
}

/** 单行 run 序列 → 文本：按 x 升序，逐 run 按 needsSpace 补空格；末了折叠连续空格
 *  （表格列布局的 run 边界 + 空格字形 run 叠加会产生双空格——保留恢复收益、消除噪音） */
function lineText(line) {
  line.sort((a, b) => a.x - b.x);
  let text = '';
  let prev = null;
  for (const r of line) {
    if (prev && isOverprintRun(prev, r)) continue; // 叠印只留第一份
    if (prev && needsSpace(prev, r, text)) text += ' ';
    text += r.str;
    prev = r;
  }
  return text.replace(/ {2,}/g, ' ').trimEnd();
}

/* 2026-09-14：课程作业封面有两个纯数字字体子集（字宽 500/1000，0 字母）。
 * MONO_MIN_LETTERS 从 0 改为 1，学号和年月就不再误入 2 个围栏块，输出也逐字节恢复了。
 * 中文注释可能只有 # 这 1 个可见 ASCII 字符。CODE_MIN_ASCII 设为 2 会把代码截断。
 * 实测 Jupyter PDF，设为 1 时围栏块 15/5、栏外 # 行 2/0，设为 2 时分别是 18/10、4/4。 */
const MONO_MAX_WIDTH = 700; // 千分之一 em（0.7em）：排除 CJK 全宽 1000 与零宽退化
const MONO_MIN_LETTERS = 1;
const CODE_MIN_ASCII = 1;

/** 按 fontId 汇总 showText 的字宽和 ASCII 字母数，不依赖字体对象 API。
 * 比例字体中的数字也常等宽，光看字宽会把纯数字子集算进去。
 * 实测正例：Courier 600/1000（104 glyph、38 种字符、79 字母）、真实 Jupyter 代码字体 549.8/1000
 * （1064 glyph、64 种字符、760 字母）。 */
function addFontStats(kinds, runs) {
  for (const r of runs) {
    if (r.gw.length === 0) continue;
    let rec = kinds.get(r.fontId);
    if (!rec) {
      rec = { widths: new Set(), letters: 0 };
      kinds.set(r.fontId, rec);
    }
    for (const w of r.gw) rec.widths.add(w);
    rec.letters += r.letters;
  }
  return kinds;
}

function monospaceFontsOf(kinds) {
  const mono = new Set();
  for (const [id, rec] of kinds) {
    const w = rec.widths.size === 1 ? [...rec.widths][0] : 0;
    if (w > 0 && w <= MONO_MAX_WIDTH && rec.letters >= MONO_MIN_LETTERS) mono.add(id);
  }
  return mono;
}

/** 调用方没传全篇统计时，退回按页统计。 */
function monospaceFontIds(runs) {
  return monospaceFontsOf(addFontStats(new Map(), runs));
}

/** 可见 ASCII 字形必须够数且全部来自等宽字体。这样能保留中文代码注释，又不会收进纯 CJK 行。 */
function isCodeLine(line, monoFonts) {
  let ascii = 0;
  for (const r of line) {
    if (r.ascii === 0) continue;
    if (!monoFonts.has(r.fontId)) return false;
    ascii += r.ascii;
  }
  return ascii >= CODE_MIN_ASCII;
}

/** 正文和代码用同一套分行规则。 */
function pageLineObjects(runs, monoFonts) {
  return groupRunsIntoLines(runs).map((line) => renderPdfLine(line, monoFonts));
}

function renderPdfLine(line, monoFonts) {
  return { text: lineText(line), code: isCodeLine(line, monoFonts) };
}

/** 行对象 → 页正文：连续代码行合并为一个 ``` 围栏块（语言标注留空），块前后各留一个空行；
 * 块内保留原行文本（`#` 注释因此不会裸露成 Markdown 标题）。 */
function linesToMarkdown(lines) {
  const out = [];
  let fenced = false;
  for (const l of lines) {
    if (l.code) {
      if (!fenced) out.push('', '```');
      out.push(l.text);
      fenced = true;
      continue;
    }
    if (fenced) out.push('```', '');
    out.push(l.text);
    fenced = false;
  }
  if (fenced) out.push('```');
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** 转换 PDF 时传入全篇的等宽字体集合。直接调用时可以省略，沿用本页统计。 */
function runsToPageText(runs, monoFonts) {
  if (runs.length === 0) return '';
  return linesToMarkdown(pageLineObjects(runs, monoFonts ?? monospaceFontIds(runs)));
}

/* 2026-09-08：跳过空白后，只排除私用区（Co，含 E000-F8FF 和补充平面）、控制符（Cc，C0/C1）、
 * 未分配码点（Cn）、孤立代理项（Cs）和替换符 FFFD（So）。这样纯符号文本也不会误触发 OCR。
 * \p{Assigned} 只排除 Cn，漏掉 Cs 时，孤立的 \uD800 实测有效占比是 1.0，应为 0.0。 */
const PDF_GARBAGE_RE = [/\p{Cs}/u, /\p{Co}/u, /\p{Cc}/u, /\uFFFD/u];
function isPdfGarbageCode(ch) {
  for (const re of PDF_GARBAGE_RE) if (re.test(ch)) return true;
  return !/\p{Assigned}/u.test(ch); // 未分配码点（Cn）——CID 无映射的常见落点
}
export function textQualityRatio(text) {
  let good = 0, garbage = 0;
  for (const ch of String(text || '')) {
    if (/\s/.test(ch)) continue;
    if (isPdfGarbageCode(ch)) garbage++;
    else good++;
  }
  return good + garbage > 0 ? good / (good + garbage) : 0;
}

/** 与 textQualityRatio 跳过相同的空白和无效字符。比较 OCR 和文本层时看有效字符数，
 * 单看比例分不出两个字全对和一个字全对。 */
function goodCharCount(text) {
  let good = 0;
  for (const ch of String(text || '')) {
    if (/\s/.test(ch)) continue;
    if (!isPdfGarbageCode(ch)) good++;
  }
  return good;
}

/** 兜底：getTextContent 旧行为（线性化、无修复） */
async function textContentFallback(page) {
  const content = await page.getTextContent();
  const lines = [];
  let line = '';
  for (const item of content.items) {
    if ('str' in item) {
      line += item.str;
      if (item.hasEOL) { lines.push(line); line = ''; }
    }
  }
  if (line !== '') lines.push(line);
  return lines.join('\n').trim();
}

/** 按页统计时，某些页的注释字体没有 ASCII 字母，过不了 MONO_MIN_LETTERS，代码围栏就断了。
 * 2026-09-14 实测 7 篇，围栏外有 40 条 # 注释，其中 13 条匹配 /^# /。
 * 逐条查下来，letters=0 占 40 例，宽度/variety 0 例。
 * 第一遍只累计全篇各字体的字宽和字母数，不保留 run，也不调用 page.cleanup()。
 * 第二遍复用 PDFPageProxy 缓存在 _intentStates 里的算子列表，每页处理完再调用 page.cleanup()。 */
async function documentMonospaceFonts(doc, pageCount) {
  const kinds = new Map();
  for (let i = 1; i <= pageCount; i++) {
    const page = await doc.getPage(i);
    try {
      addFontStats(kinds, await pdfPageRuns(page));
    } catch {
      /* 单页算子异常：不影响其余页统计（该页文本在第二遍由 pageText 回退 getTextContent） */
    }
  }
  return monospaceFontsOf(kinds);
}

/** 用算子列表重建文本，保留补空格所需的 run 边界。异常时回退到 getTextContent。 */
async function pageText(page, monoFonts) {
  try {
    return runsToPageText(await pdfPageRuns(page), monoFonts);
  } catch {
    return textContentFallback(page);
  }
}

/** 文本过短或有效字符占比过低（如大量 PUA、FFFD）时尝试 OCR。 */
function needsOcr(text) {
  return text.length < 10 || textQualityRatio(text) < 0.40;
}

/** ocr 表示最终是否采用 OCR 文本。跳过的页返回 null，原因写入 warnings。 */
async function pageTextWithOcr(page, idx, pageCount, text, warnings) {
  let ocrText; // eslint 10 `no-useless-assignment`：初值从未被读（try/catch 两条路都赋值）→ 不写初值
  try {
    ocrText = await ocrPageToText(page, idx, pageCount);
  } catch {
    ocrText = null; // file:// 下 worker/WASM 受限或初始化失败时，继续处理其余页。
  }
  /* OCR 有效字符严格更多才替换，否则保留非空文本层并在 warnings 里说明原因，不静默替换。
   * V1 未嵌入字体，文本层只有「𠀀中」（2 字符，有效占比 1.0），长度 < 10 触发 OCR，却只识别出一个 n。
   * 以前只要 OCR 有输出就替换，U+20000 因此丢失。实测 pdf.js 和算子重建都能读出「𠀀中」，排除了 slice(-1)。 */
  if (ocrText && goodCharCount(ocrText) > goodCharCount(text)) return { text: ocrText, ocr: true };
  if (text.trim() !== '') {
    warnings.push(
      ocrText
        ? `第 ${idx} 页 OCR 结果未优于文本层，已保留原文本层（未采用 OCR 输出）`
        : `第 ${idx} 页 OCR 不可用，已保留原文本层（结果可能不可读）`
    );
    return { text, ocr: false };
  }
  // 无文本层且 OCR 不可用 → 跳过该页并提示（扫描页在 file:// 下的真实场景）
  warnings.push(`第 ${idx} 页无文本层且 OCR 不可用，已跳过该页`);
  return null;
}

/** 返回该页最终是否采用 OCR 文本。 */
async function collectPage(page, idx, pageCount, pages, warnings, monoFonts) {
  const text = await pageText(page, monoFonts);
  if (!needsOcr(text)) {
    pages.push({ idx, text, hasTextLayer: true });
    setStatus(`转换中：第 ${idx}/${pageCount} 页`);
    return false;
  }
  const r = await pageTextWithOcr(page, idx, pageCount, text, warnings);
  if (!r) return false;
  pages.push({ idx, text: r.text });
  return r.ocr;
}

/* TextItem 的坐标已包含图形矩阵。将其投到同一个页框，供占用投影、行序和边带共用。 */
function layoutRun(item, viewport) {
  const [a, b, , , x, y] = item.transform;
  const scale = Math.hypot(a, b) || 1;
  const [start, top] = viewport.convertToViewportPoint(x, y);
  const [end] = viewport.convertToViewportPoint(x + item.width * a / scale, y + item.width * b / scale);
  return { str: item.str, x: Math.min(start, end), sy: viewport.height - top, w: Math.abs(end - start),
    fontSize: Math.abs(item.height), fontId: item.fontName, ascii: (item.str.match(/[!-~]/g) || []).length };
}

async function layoutPage(page, monoFonts) {
  const viewport = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const runs = content.items.filter(item => item.str?.trim()).map(item => layoutRun(item, viewport));
  const decision = ENABLE_COLUMN_REORDER
    ? detectColumns(runs.map(r => ({ x0: r.x, x1: r.x + r.w })), viewport.width)
    : { kind: 'single' };
  const usedRuns = decision.kind === 'double' ? runs : runs.filter(r =>
    r.sy <= viewport.height * 0.08 || r.sy >= viewport.height * 0.92);
  const lines = mergeRuns(usedRuns).map(({ runs: parts, ...bounds }) =>
    ({ ...bounds, ...renderPdfLine(parts, monoFonts) }));
  return { lines, decision, height: viewport.height };
}

/** 单栏保留旧版行文本与围栏，仅在两端原文吻合时移除已确认的重复行。 */
function stripMatchingMargins(text, lines, mask) {
  const body = text.split('\n');
  let start = 0, end = body.length;
  for (const line of lines.filter(line => mask.has(line.id))) {
    if (body[start] === line.text) start++;
    else break;
  }
  for (const line of lines.filter(line => mask.has(line.id)).reverse()) {
    if (end > start && body[end - 1] === line.text) end--;
    else break;
  }
  return body.slice(start, end).join('\n');
}

function applyPageLayout(layouts, pages, warnings) {
  const order = readingOrder(layouts.map(p => p.lines), layouts.map(p => p.decision));
  const margins = repeatedMargins(layouts);
  if (order.fallbackPages.length) warnings.push('部分页面的版面无法确定，已沿用原阅读顺序');
  for (const entry of pages) {
    const i = entry.idx - 1;
    const ids = order.lineIdsByPage[i], lines = layouts[i].lines;
    if (ids) entry.text = linesToMarkdown(ids.filter(id => !margins[i].has(id)).map(id => lines[id]));
    else if (margins[i].size) entry.text = stripMatchingMargins(entry.text, lines, margins[i]);
  }
}

/** 两遍解析中的输出遍同时收集版面；扫描页仅参与总页数分母。 */
async function collectDocumentPages(doc, pages, warnings) {
  const count = doc.numPages;
  const monoFonts = await documentMonospaceFonts(doc, count);
  const layouts = [];
  const ocrTexts = [];
  for (let i = 1; i <= count; i++) {
    const page = await doc.getPage(i);
    try {
      const usedOcr = await collectPage(page, i, count, pages, warnings, monoFonts);
      const entry = pages.at(-1);
      if (usedOcr) ocrTexts.push(entry.text);
      let layout = { lines: [], height: 0, decision: { kind: 'single' } };
      if (entry?.idx === i && entry.hasTextLayer) {
        try {
          layout = await layoutPage(page, monoFonts);
        } catch {
          layout.decision.kind = 'uncertain';
        }
      }
      layouts.push(layout);
    } finally {
      page.cleanup();
    }
  }
  applyPageLayout(layouts, pages, warnings);
  return ocrTexts;
}

/** PDF 转换器（注册表 contract：见 docs/architecture.md §4.3） */
export async function pdfConvert(file, buf) {
  if (!window.pdfjsLib) throw new Error('pdf.js 库未加载');
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = BLINE.pdfWorkerUrl();
  // CID 内嵌字体编码解析——同源 cmaps（vendor/cmaps/，pdf.js 官方资产，Apache-2.0）；
  // 运行时缓存（cache-first）随首次 CID 转换入 SW 缓存（H3 契约锁 CACHE_NAME v4——不做 PRECACHE 变更）
  const doc = await window.pdfjsLib.getDocument({
    data: buf,
    isEvalSupported: false,
    cMapUrl: './vendor/cmaps/',
    cMapPacked: true,
  }).promise;
  const pageCount = doc.numPages;
  const pages = [];
  const warnings = [];
  let ocrTexts;
  try {
    ocrTexts = await collectDocumentPages(doc, pages, warnings);
  } finally {
    await doc.destroy();
  }
  const ocrCount = ocrTexts.length;
  if (ocrCount > 0) warnings.push(`书中有 ${ocrCount} 页无有效文本层，已用 OCR 识别（结果可能有误差）`);
  let out = '';
  for (const p of pages) out += `<!-- page ${p.idx}/${pageCount} -->\n\n${p.text}\n\n`;
  return { markdown: out.replace(/\n{3,}/g, '\n\n').trim(), warnings, ocrTexts, backend: ocrCount > 0 ? 'tesseract' : 'pdfjs' };
}
