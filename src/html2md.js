// 行内片段保留原文首尾的空白标记，直接用空格拼接会拆开原本连续的文字。
import { normWs } from './sniff.js';
import { gfmTable } from './gfm-table.js';

const BLOCK_TAGS = new Set(['H1','H2','H3','H4','H5','H6','P','UL','OL','LI','DL','DT','DD','BLOCKQUOTE','TABLE','PRE','HR','DIV','SECTION','ARTICLE','HEADER','FOOTER','MAIN','ASIDE','FIGURE','FIGCAPTION','ADDRESS','NAV']);

// 链接和图片地址中的括号、空白要编码，避免 Markdown 提前结束链接。
function escUrl(u) {
  return String(u).replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/\s/g, '%20');
}

function joinFrags(frags) {
  let t = '';
  let trail = false;
  for (const f of frags) {
    if (f.t === '') continue;
    if (t !== '' && !/\s$/.test(t) && !/^\s/.test(f.t) && (trail || f.lead)) t += ' ';
    t += f.t;
    trail = f.trail;
  }
  return t;
}

function collectFrags(node, mode, out) {
  node.childNodes.forEach((child) => {
    if (child.nodeType === 3) {
      const raw = child.textContent;
      const t = normWs(raw);
      if (t !== '') out.push({ t, lead: /^\s/.test(raw), trail: /\s$/.test(raw) });
      return;
    }
    if (child.nodeType !== 1) return;
    fragFor(child, mode, out);
  });
  return out;
}

function brFrag(mode) {
  let t;
  if (mode === 'br') t = '<br>';
  else if (mode === 'space') t = ' ';
  else t = '\n';
  return { t };
}

// 把首尾空白留在强调标记外，否则部分渲染器无法识别强调。
function emphasisFrag(el, mode, wrap) {
  const inner = joinFrags(collectFrags(el, mode, [])).trim();
  if (inner === '') return null;
  const raw = el.textContent || '';
  return { t: wrap + inner + wrap, lead: /^\s/.test(raw), trail: /\s$/.test(raw) };
}

// 行内代码保留内部空白。分隔符要比内容中最长的连续反引号多一个。
function codeFrag(el) {
  const raw = el.textContent || '';
  const c = raw.trim();
  if (c === '') return null;
  const runs = c.match(/`+/g) || [''];
  const fence = '`'.repeat(Math.max(1, Math.max(...runs.map((s) => s.length)) + 1));
  const body = c.startsWith('`') || c.endsWith('`') ? ' ' + c + ' ' : c;
  return { t: fence + body + fence, lead: /^\s/.test(raw), trail: /\s$/.test(raw) };
}

// Word 转换生成的删除线和 HTML 的 s、del、strike 都按 GFM 删除线处理。
function strikeFrag(el, mode) {
  return emphasisFrag(el, mode, '~~');
}

function linkFrag(el, mode) {
  let href = el.getAttribute('href') || '';
  // 即便这里只生成 Markdown，也要避免下游渲染器把脚本协议当成可点击链接。
  if (/^\s*(javascript|vbscript|data):/i.test(href)) href = '';
  const raw = el.textContent || '';
  const inner = joinFrags(collectFrags(el, mode, [])).trim();
  if (inner === '') return null;
  if (el.querySelector('img') && /^\s*!\[[^\]]*\]\([^)]*\)\s*$/.test(inner)) {
    return { t: '[' + inner + '](' + escUrl(href) + ')', lead: /^\s/.test(raw), trail: /\s$/.test(raw) };
  }
  return { t: '[' + inner.replace(/\]/g, '\\]') + '](' + escUrl(href) + ')', lead: /^\s/.test(raw), trail: /\s$/.test(raw) };
}

// 图片描述中的空行会截断 Markdown 图片语法。合并连续空白，保留首尾间距，并转义右方括号。
function imgFrag(el) {
  const alt = (el.getAttribute('alt') || '').replace(/\s+/g, ' ');
  const src = el.getAttribute('src') || '';
  return { t: '![' + alt.replace(/\]/g, '%5D') + '](' + escUrl(src) + ')', lead: false, trail: false };
}

const FRAG_TAGS = new Map([
  ['BR', (el, mode) => brFrag(mode)],
  ['STRONG', (el, mode) => emphasisFrag(el, mode, '**')],
  ['B', (el, mode) => emphasisFrag(el, mode, '**')],
  ['EM', (el, mode) => emphasisFrag(el, mode, '*')],
  ['I', (el, mode) => emphasisFrag(el, mode, '*')],
  ['CODE', (el) => codeFrag(el)],
  ['S', (el, mode) => strikeFrag(el, mode)],
  ['DEL', (el, mode) => strikeFrag(el, mode)],
  ['STRIKE', (el, mode) => strikeFrag(el, mode)],
  ['A', (el, mode) => linkFrag(el, mode)],
  ['IMG', (el) => imgFrag(el)],
]);

function fragFor(el, mode, out) {
  const handler = FRAG_TAGS.get(el.tagName);
  if (handler) {
    const frag = handler(el, mode);
    if (frag) out.push(frag);
    return;
  }
  // 不认识的标签仍保留子节点里的文字。
  collectFrags(el, mode, out);
}
function inlineTrim(node, mode) { return joinFrags(collectFrags(node, mode, [])).trim(); }

function blockifyContainer(el, ctx) {
  const blocks = [];
  let frags = [];
  const flush = () => {
    const t = joinFrags(frags).trim();
    frags = [];
    if (t !== '') blocks.push(t);
  };
  for (const child of Array.from(el.childNodes)) {
    if (child.nodeType === 3) {
      const raw = child.textContent;
      const t = normWs(raw);
      if (t !== '') frags.push({ t, lead: /^\s/.test(raw), trail: /\s$/.test(raw) });
      continue;
    }
    if (child.nodeType !== 1) continue;
    if (BLOCK_TAGS.has(child.tagName)) {
      flush();
      blocks.push(...blockOfEl(child, ctx));
    } else {
      fragFor(child, 'newline', frags);
    }
  }
  flush();
  return blocks;
}
function headingBlock(el, level) {
  const inner = inlineTrim(el, 'br');
  return inner === '' ? [] : ['#'.repeat(level) + ' ' + inner];
}

function wrapBlock(s, prefix) {
  return s === '' ? [] : [(prefix || '') + s];
}

// 内容本身可能包含代码围栏，外层至少用三个反引号，并比内容里最长的反引号串多一个。
function preBlock(el) {
  const body = el.textContent.replace(/^\n|\n$/g, '');
  const runs = body.match(/`+/g) || [''];
  const fence = '`'.repeat(Math.max(3, Math.max(...runs.map((s) => s.length)) + 1));
  return [fence + '\n' + body + '\n' + fence];
}

const BLOCK_EL = new Map([
  ['H1', (el) => headingBlock(el, 1)],
  ['H2', (el) => headingBlock(el, 2)],
  ['H3', (el) => headingBlock(el, 3)],
  ['H4', (el) => headingBlock(el, 4)],
  ['H5', (el) => headingBlock(el, 5)],
  ['H6', (el) => headingBlock(el, 6)],
  ['P', (el) => wrapBlock(inlineTrim(el, 'newline'))],
  ['UL', (el, ctx) => wrapBlock(listElToMd(el, 0, ctx))],
  ['OL', (el, ctx) => wrapBlock(listElToMd(el, 0, ctx))],
  ['BLOCKQUOTE', (el, ctx) => wrapBlock(quoteElToMd(el, ctx))],
  ['TABLE', (el, ctx) => wrapBlock(tableToMd(el, ctx))],
  ['PRE', (el) => preBlock(el)],
  ['HR', () => ['---']],
  ['BR', () => ['']],
  ['LI', (el) => wrapBlock(inlineTrim(el, 'newline'), '- ')],
]);

function blockOfEl(el, ctx) {
  const handler = BLOCK_EL.get(el.tagName);
  if (handler) return handler(el, ctx);
  // 容器沿用子块的分段，避免相邻段落被拼成一行。
  return blockifyContainer(el, ctx).filter((b) => b !== '');
}

// 嵌套列表的缩进跟随父项标记宽度，多位序号也能对齐。
// 列表里的表格也可能触发合并单元格提示，需继续传递 ctx。
function listElToMd(listEl, indent, ctx) {
  const isOL = listEl.tagName === 'OL';
  // start="0" 合法（parseInt('0')||1 会把 0 改写成 1）
  const rawStart = parseInt(listEl.getAttribute('start'), 10);
  let n = 1;
  if (isOL) n = Number.isNaN(rawStart) ? 1 : rawStart;
  const lines = [];
  for (const li of listEl.children) {
    if (li.tagName !== 'LI') continue;
    lines.push(...liToLines(li, indent, isOL, n, ctx));
    if (isOL) n++;
  }
  // 空字符串是段间空行，不能和 null 一起过滤掉。
  return lines.filter((l) => l !== null).join('\n');
}
function pushMarkerLine(st, clear) {
  const head = joinFrags(st.frags).trim();
  if (head !== '') {
    st.lines.push(st.prefix + st.marker + head);
    st.usedMarker = true;
  }
  if (clear || head !== '') st.frags.length = 0;
}

// 先输出已经积累的行内文字，再按列表续行缩进处理块元素。
function blockChildToLines(st, child, ctx) {
  pushMarkerLine(st, false);
  for (const blk of blockOfEl(child, ctx)) {
    if (blk === '') continue;
    const blkLines = blk.split('\n');
    const first = st.usedMarker ? st.contIndent : st.prefix + st.marker;
    if (st.usedMarker) st.lines.push('');
    blkLines.forEach((l, k) => st.lines.push((k === 0 ? first : st.contIndent) + l));
    st.usedMarker = true;
    st.blocked = true;
  }
}

function nestedListToLines(st, child, indent, ctx) {
  pushMarkerLine(st, true);
  st.nested = true;
  const sub = listElToMd(child, indent + st.marker.length, ctx);
  if (sub) sub.split('\n').forEach((l) => st.lines.push(l));
}

function liTailToLines(st) {
  const tail = joinFrags(st.frags).trim();
  if (tail === '') return;
  const tl = tail.split('\n');
  if (st.blocked) st.lines.push('');
  const cont = st.nested || st.blocked ? st.contIndent : st.prefix + st.marker;
  st.lines.push(cont + tl[0]);
  for (let i = 1; i < tl.length; i++) st.lines.push(st.contIndent + tl[i]);
}

function liChildToLines(child, st, indent, ctx) {
  const tag = child.tagName;
  if (tag === 'UL' || tag === 'OL') { nestedListToLines(st, child, indent, ctx); return; }
  if (BLOCK_TAGS.has(tag) && tag !== 'LI') { blockChildToLines(st, child, ctx); return; }
  fragFor(child, 'newline', st.frags);
}

function liToLines(li, indent, isOL, num, ctx) {
  const prefix = ' '.repeat(indent);
  const marker = isOL ? (num + '. ') : '- ';
  const st = {
    prefix,
    marker,
    contIndent: prefix + ' '.repeat(marker.length),
    lines: [],
    frags: [],
    nested: false,
    blocked: false,
    usedMarker: false,
  };
  for (const child of Array.from(li.childNodes)) {
    if (child.nodeType === 3) {
      const raw = child.textContent;
      const t = normWs(raw);
      if (t !== '') st.frags.push({ t, lead: /^\s/.test(raw), trail: /\s$/.test(raw) });
      continue;
    }
    if (child.nodeType !== 1) continue;
    liChildToLines(child, st, indent, ctx);
  }
  liTailToLines(st);
  return st.lines;
}

function quoteElToMd(quoteEl, ctx) {
  const parts = blockifyContainer(quoteEl, ctx).filter((p) => p !== '');
  const out = [];
  parts.forEach((p, i) => {
    if (i > 0) out.push('>');
    p.split('\n').forEach((l) => out.push(l.trim() === '' ? '>' : '> ' + l));
  });
  return out.join('\n');
}

// 同一份文档只提示一次合并单元格的限制。
function warnMerged(ctx) {
  const w = '表格含合并单元格（rowspan/colspan），已按普通单元格展平（v1 不支持合并单元格结构）';
  if (ctx.warnings.includes(w)) return;
  ctx.warnings.push(w);
  ctx.issues?.push({ code: 'table.flattened', message: w });
}

// 限制跨度，避免异常属性触发大量补空。
const MAX_COLSPAN = 100;
function spanOf(el, name) {
  const n = parseInt(el.getAttribute(name) || '1', 10);
  return Number.isFinite(n) && n > 1 ? Math.min(n, MAX_COLSPAN) : 1;
}

function cellToMd(c, ctx) {
  if ((spanOf(c, 'rowspan') > 1 || spanOf(c, 'colspan') > 1) && ctx && ctx.warnings) warnMerged(ctx);
  const cell = joinFrags(collectFrags(c, 'space', [])).trim();
  return cell.replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

// GFM 不支持跨列。内容只写第一列，其余补空，避免后续单元格左移。
function rowCells(tr, ctx) {
  const out = [];
  Array.from(tr.querySelectorAll(':scope > th, :scope > td')).forEach((c) => {
    out.push(cellToMd(c, ctx));
    for (let i = spanOf(c, 'colspan'); i > 1; i--) out.push('');
  });
  return out;
}

function tableToMd(table, ctx) {
  // 只取本表直接子级行：querySelectorAll('tr') 全局选择器会把嵌套表格的内层 <tr> 也选进来
  // （DOMParser 会把无 tbody 的 <table><tr> 自动包进 tbody，故 thead/tbody/tfoot 三段都要覆盖）
  const trs = table.querySelectorAll(':scope > tr, :scope > thead > tr, :scope > tbody > tr, :scope > tfoot > tr');
  const rows = Array.from(trs).map((tr) => rowCells(tr, ctx)).filter((cells) => cells.length > 0);
  return rows.length === 0 ? '' : gfmTable(rows);
}

function isPreBlock(b) {
  if (!b.startsWith('```')) return false;
  return b.trimEnd().endsWith('```');
}

// 忽略脚本、样式和控件等内容，不把无法显示的子节点当作正文。
const NO_TEXT_TAGS =
  'script, style, noscript, head, template, svg, canvas, object, iframe, embed, audio, video, select, option, textarea, button';
export function htmlToMarkdown(html, ctx) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll(NO_TEXT_TAGS).forEach((n) => n.remove());
  const blocks = blockifyContainer(doc.body, ctx || null);
  // 块之间用两个换行符留一行空白。只合并普通块里的多余空行，代码围栏内保留原样。
  const joined = blocks.map((b) => (isPreBlock(b) ? b : b.replace(/\n{3,}/g, '\n\n')));
  return joined.join('\n\n').trim();
}
