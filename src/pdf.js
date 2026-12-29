import { msg } from './i18n.js';
// 混合 PDF 的文字页之间可能夹着扫描页，按全篇文本量判断会漏掉它们。逐页检查文本质量，再决定是否尝试 OCR。
import BLINE from './bline.js';
import { collapseCjkSpaces } from './cjk.js';
import { getOcrWorker } from './ocr.js';
import { ENABLE_COLUMN_REORDER, detectColumns, mergeRuns, readingOrder, repeatedMargins } from './pdf-layout.js';
import { setStatus } from './ui/index.js';

async function ocrPageToText(page, idx, pageCount) {
  setStatus(msg('OCR 第 {page}/{total} 页…', { page: idx, total: pageCount }));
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
  setStatus(msg('第 {page}/{total} 页 OCR 完成', { page: idx, total: pageCount }));
  // 仅合并 OCR 引入的中文空格，保留文本层原有间距。
  return collapseCjkSpaces(text);
}

// pdf.js 的 getTextContent 会合并同一行的相邻文本，丢失单词之间的定位间隙。
// 从 showText 算子重建各段文字和位置，才能区分缺少的空格和逐字定位的中文。
// 算子编号对应 pdfjs-dist 3.11.174，升级时须核对。
const PN = { BT: 31, ET: 32, TL: 36, TF: 37, TD_MOVE: 40, TD_LEAD: 41, TM: 42, NL: 43, SHOW: 44, SHOW_SPACED: 45 };

/** ascii 统计可见 ASCII 字形，letters 只统计其中的字母。 */
function countAsciiGlyph(acc, ch) {
  const c = ch.charCodeAt(0);
  if (c >= 128) return;
  acc.ascii++;
  if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122)) acc.letters++;
}

/** 保留原始字宽供等宽字体判断，定位修正只影响排版位置。 */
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

/** TJ 中的数值项是以千分之一 em 为单位的字距调整。 */
function glyphRun(glyphs, fontSize) {
  const acc = { str: '', w: 0, gw: [], ascii: 0, letters: 0 };
  for (const g of glyphs) {
    if (typeof g === 'number') { acc.w += (g * fontSize) / 1000; continue; }
    addGlyph(acc, g, fontSize);
  }
  return acc;
}

/** Chromium 打印的 PDF 常用翻转的文本矩阵，向下阅读时 y 反而增大。统一换成从页顶递减的坐标。 */
function screenY(st) {
  return st.flip ? -st.cy : st.cy;
}

function showTextRun(st, args, runs) {
  // WPS 导出的 PDF 可能用 280 的字号配 0.05 倍缩放。直接用原字号会把 14pt 的字距和分行容差放大 20 倍。
  const fs = st.fontSize * st.sx;
  const { str, w, gw, ascii, letters } = glyphRun(args[0] || [], fs);
  if (str !== '') {
    runs.push({ str, x: st.cx, y: st.cy, sy: screenY(st), w, fontSize: fs, fontId: st.fontId, gw, ascii, letters });
  }
  st.cx += w;
}

/** 算子参数取值：PDF 允许省略尾参（缺参按 0 计）。 */
const argAt = (args, i) => args[i] || 0;

/** 字号和位移都按文本矩阵的缩放折算，漏掉一边会让同一行的文字交错。 */
const tdx = (st, v) => v * st.sx;
const tdy = (st, v) => v * st.sy;

/** Td 和 TD 平移的是行矩阵，横向起点是行原点 lx。若从当前笔位累加，原地叠印的字会被排成一行。 */
function moveLine(st, dx, dy) {
  st.lx += tdx(st, dx);
  st.cx = st.lx;
  st.cy += tdy(st, dy);
}

function newTextState() {
  return { fontSize: 0, fontId: '', cx: 0, cy: 0, lx: 0, leading: 0, flip: false, sx: 1, sy: 1 };
}

// BT 开始新的文本块，复位位置和缩放，避免带入上一块的位移。行距和方向标记 flip 保留到下次设置。
const TEXT_OPS = {
  [PN.BT]: (st) => { st.cx = st.lx = 0; st.cy = 0; st.sx = 1; st.sy = 1; },
  [PN.TF]: (st, args) => { st.fontSize = argAt(args, 1); st.fontId = args[0] || ''; },
  [PN.TM]: (st, args) => {
    st.cx = st.lx = argAt(args, 4);
    st.cy = argAt(args, 5);
    st.flip = argAt(args, 3) < 0;
    // 用两个基向量的长度计算缩放，旋转 90° 时也有效。平移量已是页面坐标，无需再缩放。
    st.sx = Math.hypot(argAt(args, 0), argAt(args, 1)) || 1;
    st.sy = Math.hypot(argAt(args, 2), argAt(args, 3)) || 1;
  },
  [PN.TD_MOVE]: (st, args) => moveLine(st, argAt(args, 0), argAt(args, 1)),
  [PN.TD_LEAD]: (st, args) => { st.leading = -tdy(st, argAt(args, 1)); moveLine(st, argAt(args, 0), argAt(args, 1)); },
  // TL 直接给出行距，TD 用负的纵向位移设置行距。换行时再按矩阵方向决定正负。
  // 漏掉 TL 会让只靠 T* 换行的文本挤到同一行。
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

/** 判断字间空格时只检查基本汉字、平假名和片假名、谚文音节这几个区段。 */
function isCjkChar(ch) {
  const c = ch.codePointAt(0);
  return (c >= 0x4e00 && c <= 0x9fff) || (c >= 0x3040 && c <= 0x30ff) || (c >= 0xac00 && c <= 0xd7af);
}

/** 英文文档中有些单词间距远小于一个空格。两侧都是 ASCII 字母或数字时，正间距也可作为分词依据。 */
function asciiWordEdge(prev, r, text) {
  const gap = r.x - (prev.x + prev.w);
  return gap > 0 && /[A-Za-z0-9]$/.test(text) && /^[A-Za-z0-9]/.test(r.str) &&
    !/ $/.test(text) && !/^ /.test(r.str);
}

/** 间距超过较大字号的 1/3，或英文词边界存在正间距时补空格；
 * 相邻 CJK 字符不补，前后已有空格不再重复添加。 */
function needsSpace(prev, r, text) {
  if (isCjkChar(prev.str.slice(-1)) && isCjkChar(r.str.slice(0, 1))) return false;
  const ruleA = r.x - (prev.x + prev.w) > Math.max(prev.fontSize, r.fontSize) / 3;
  if (!ruleA && !asciiWordEdge(prev, r, text)) return false;
  return !/ /.test(text.slice(-1)) && !/^ /.test(r.str);
}

/** 按纵坐标从上到下分行，容差为当前字号的一半（最小 0.5 pt）。行内横向排序由 lineText 完成。 */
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

/** 页脚和水印常在同一位置重复绘制。只与本行上一次保留的文本比较，避免连续叠印时基准逐次偏移。 */
function isOverprintRun(prev, r) {
  if (prev.str !== r.str) return false;
  const charWidth = r.w / Math.max(1, [...r.str].length);
  return Math.abs(r.x - prev.x) < 0.5 * charWidth;
}

function lineText(line) {
  line.sort((a, b) => a.x - b.x);
  let text = '';
  let prev = null;
  for (const r of line) {
    if (prev && isOverprintRun(prev, r)) continue;
    if (prev && needsSpace(prev, r, text)) text += ' ';
    text += r.str;
    prev = r;
  }
  return text.replace(/ {2,}/g, ' ').trimEnd();
}

const MONO_MAX_WIDTH = 700; // 单位为千分之一 em
const MONO_MIN_LETTERS = 1;
const CODE_MIN_ASCII = 1;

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

// 同一字体只出现一种字宽，且字宽在 (0, 700] 内，排除零宽字形和 CJK 全角字。
// 比例字体的数字也可能等宽，至少见过一个 ASCII 字母才采用，避免把学号和日期当成代码。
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

/** 只检查可见 ASCII 字形是否都来自等宽字体。中文注释可能只有一个 #，纯中文行则不进代码块。 */
function isCodeLine(line, monoFonts) {
  let ascii = 0;
  for (const r of line) {
    if (r.ascii === 0) continue;
    if (!monoFonts.has(r.fontId)) return false;
    ascii += r.ascii;
  }
  return ascii >= CODE_MIN_ASCII;
}

function pageLineObjects(runs, monoFonts) {
  return groupRunsIntoLines(runs).map((line) => renderPdfLine(line, monoFonts));
}

function renderPdfLine(line, monoFonts) {
  return { text: lineText(line), code: isCodeLine(line, monoFonts) };
}

/** 连续代码行共用一个围栏，避免其中的 # 注释被当成 Markdown 标题。 */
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

// 只排除明确无效的码点，避免把纯符号或少见文字误判成乱码。
// 孤立代理项属于 Cs，也能匹配 Assigned，必须单独排除。替换符 FFFD 同理。
const PDF_GARBAGE_RE = [/\p{Cs}/u, /\p{Co}/u, /\p{Cc}/u, /\uFFFD/u];
function isPdfGarbageCode(ch) {
  for (const re of PDF_GARBAGE_RE) if (re.test(ch)) return true;
  return !/\p{Assigned}/u.test(ch); // 未分配码点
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

/** 两个正确字符和一个正确字符的有效占比都可能是 100%，比较文本层与 OCR 时要看绝对数量。 */
function goodCharCount(text) {
  let good = 0;
  for (const ch of String(text || '')) {
    if (/\s/.test(ch)) continue;
    if (!isPdfGarbageCode(ch)) good++;
  }
  return good;
}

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

/** 有些页的注释字体只用到数字和 #，按页判断会漏掉该字体，导致代码围栏中断。
 * 第一遍按整篇汇总字宽和字母数，不调用 page.cleanup()，让第二遍复用算子缓存。
 * 第二遍每页处理完再调用 page.cleanup()。 */
async function documentMonospaceFonts(doc, pageCount) {
  const kinds = new Map();
  for (let i = 1; i <= pageCount; i++) {
    const page = await doc.getPage(i);
    try {
      addFontStats(kinds, await pdfPageRuns(page));
    } catch {
      // 本页不参与字体统计，第二遍仍会尝试提取文本。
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

/** ocr 表示是否采用识别结果。无可用文本时记录警告并返回 null。 */
async function pageTextWithOcr(page, idx, pageCount, text, { warnings, issues }) {
  let ocrText;
  try {
    ocrText = await ocrPageToText(page, idx, pageCount);
  } catch {
    ocrText = null; // 单页 OCR 出错仍可保留文本层
  }
  // 短文本也可能完全正确。曾有一页的「𠀀中」被 OCR 读成一个 n。
  // 仅当 OCR 有效字符严格更多时才替换，否则保留非空文本层并在 warnings 中说明原因。
  if (ocrText && goodCharCount(ocrText) > goodCharCount(text)) return { text: ocrText, ocr: true };
  if (text.trim() !== '') {
    warnings.push(
      ocrText
        ? `第 ${idx} 页 OCR 结果未优于文本层，已保留原文本层（未采用 OCR 输出）`
        : `第 ${idx} 页 OCR 不可用，已保留原文本层（结果可能不可读）`
    );
    if (!ocrText) issues.push({ code: 'pdf.textOnly', page: idx, message: warnings.at(-1) });
    return { text, ocr: false };
  }
  warnings.push(`第 ${idx} 页无文本层且 OCR 不可用，已跳过该页`);
  issues.push({ code: 'pdf.skipped', page: idx, message: warnings.at(-1) });
  return null;
}

/** 返回本页是否采用 OCR，以便只检查最终采用的识别文本。 */
async function collectPage(page, idx, pageCount, pages, diagnostics, monoFonts) {
  const text = await pageText(page, monoFonts);
  if (!needsOcr(text)) {
    pages.push({ idx, text, hasTextLayer: true });
    setStatus(msg('转换中：第 {page}/{total} 页', { page: idx, total: pageCount }));
    return false;
  }
  const r = await pageTextWithOcr(page, idx, pageCount, text, diagnostics);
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
  // 单栏沿用正文原顺序，只需提取上下边带来识别重复的页眉页脚。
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

/** 版面信息与页码一一对应，扫描页即使没有文本层也要占一个位置。 */
async function collectDocumentPages(doc, pages, diagnostics) {
  const count = doc.numPages;
  const monoFonts = await documentMonospaceFonts(doc, count);
  const layouts = [];
  const ocrTexts = [];
  for (let i = 1; i <= count; i++) {
    const page = await doc.getPage(i);
    try {
      const usedOcr = await collectPage(page, i, count, pages, diagnostics, monoFonts);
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
  applyPageLayout(layouts, pages, diagnostics.warnings);
  return ocrTexts;
}

export async function pdfConvert(file, buf) {
  if (!window.pdfjsLib) throw new Error('pdf.js 库未加载');
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = BLINE.pdfWorkerUrl();
  // CID 字体按需加载随 PDF.js 分发的 Adobe 映射表，许可见 vendor/cmaps/LICENSE。
  const doc = await window.pdfjsLib.getDocument({
    data: buf,
    isEvalSupported: false,
    cMapUrl: './vendor/cmaps/',
    cMapPacked: true,
  }).promise;
  const pageCount = doc.numPages;
  const pages = [];
  const warnings = [];
  const issues = [];
  let ocrTexts;
  try {
    ocrTexts = await collectDocumentPages(doc, pages, { warnings, issues });
  } finally {
    await doc.destroy();
  }
  if (pageCount > 0 && !pages.length) {
    throw new Error('PDF 共 ' + pageCount + ' 页均无文本层且 OCR 不可用，已全部跳过，未能提取正文');
  }
  const ocrCount = ocrTexts.length;
  if (ocrCount > 0) warnings.push(`书中有 ${ocrCount} 页无有效文本层，已用 OCR 识别（结果可能有误差）`);
  let out = '';
  for (const p of pages) out += `<!-- page ${p.idx}/${pageCount} -->\n\n${p.text}\n\n`;
  return { markdown: out.replace(/\n{3,}/g, '\n\n').trim(), warnings, issues, ocrTexts, backend: ocrCount > 0 ? 'tesseract' : 'pdfjs' };
}
