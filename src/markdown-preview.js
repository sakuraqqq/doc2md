import { t, locale } from './i18n.js';
// 转换结果、历史文件和外部文档共用预览。Markdown 和内嵌 HTML 都按不可信输入处理。
// 先在脱离页面的片段中清洗，再挂载到页面，避免预览时自动请求外部资源。
// 原文上限包含图片数据，分段时只计正文，另行限制单图大小。
const MAX_SOURCE_CHARS = 4 * 1024 * 1024;
const SEGMENT_TEXT_CHARS = 256 * 1024;
// 短段落、表格行和行内标记都可能产生大量节点，仅限制字符数仍会拖慢首屏。
const SEGMENT_BLOCKS = 900;
const SEGMENT_TABLE_ROWS = 240;
const SEGMENT_INLINE_MARKS = 12000;
const IMAGE_MAX_BYTES = 2 * 1024 * 1024;
const CUT_HINT = '（渲染预览已截断，完整内容请复制/下载）';
const emptyHtml = () => '<p class="md-empty">' + t('（空内容）') + '</p>';
const FORBIDDEN_TAGS = [
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'form',
  'link',
  'meta',
  'svg',
  'math',
  // 禁用能自行选取或加载资源的媒体标签。
  'video',
  'audio',
  'source',
  'track',
  'picture',
];
const PURIFY_CONFIG = {
  FORBID_TAGS: FORBIDDEN_TAGS,
  FORBID_ATTR: ['style'],
  ALLOW_DATA_ATTR: false,
  USE_PROFILES: { html: true },
  ADD_TAGS: ['input'],
};
const PURIFY_DOM_CONFIG = { ...PURIFY_CONFIG, RETURN_DOM_FRAGMENT: true };
const IMAGE_DATA_RE = /^data:image\/(?:png|jpe?g|gif|webp);base64,/i;
const DANGEROUS_SCHEME_RE = /^(?:javascript|vbscript|data)\s*:/i;
const EXTERNAL_LINK_RE = /^https?:/i;

let hookInstalled = false;

function globalApi(name) {
  return typeof window === 'undefined' ? undefined : window[name];
}

function markedApi() {
  return globalApi('marked');
}

function purifyApi() {
  return globalApi('DOMPurify');
}

function paddingOf(payload) {
  if (payload.endsWith('==')) return 2;
  return payload.endsWith('=') ? 1 : 0;
}

/** base64 data URI 的解码后字节数（不算 meta 前缀） */
function dataUriBytes(uri) {
  const comma = uri.indexOf(',');
  if (comma < 0) return 0;
  const payload = uri.slice(comma + 1);
  return Math.floor((payload.length * 3) / 4) - paddingOf(payload);
}

function imageAllowed(src) {
  return IMAGE_DATA_RE.test(src) && dataUriBytes(src) <= IMAGE_MAX_BYTES;
}

function altSuffix(alt) {
  if (!alt) return '';
  return locale === 'en' ? ' (' + alt + ')' : '（' + alt + '）';
}

function placeholderText(src, alt) {
  if (src.startsWith('data:')) return t('🖼 图片超过 2 MB 或格式不支持，未显示{alt}', { alt: altSuffix(alt) });
  return t('🖼 {alt}（外链/本地文件，预览未加载）', { alt: alt || t('图片') });
}

/** 在挂载前把不能显示的图片换成占位说明，避免留下失效的图片链接。 */
function replaceImages(fragment) {
  const images = Array.from(fragment.querySelectorAll('img'));
  for (const img of images) {
    const src = String(img.getAttribute('src') || '').trim();
    if (imageAllowed(src)) continue;
    const alt = String(img.getAttribute('alt') || '').trim();
    const span = document.createElement('span');
    span.className = 'md-img-placeholder';
    span.setAttribute('role', 'img');
    span.textContent = placeholderText(src, alt);
    img.replaceWith(span);
  }
}

function sanitizeAnchor(anchor) {
  const href = String(anchor.getAttribute('href') || '').trim();
  if (!href || DANGEROUS_SCHEME_RE.test(href)) {
    anchor.removeAttribute('href');
    return;
  }
  if (EXTERNAL_LINK_RE.test(href)) {
    anchor.setAttribute('target', '_blank');
    anchor.setAttribute('rel', 'noopener noreferrer');
  }
}

/** 清洗后再核对图片来源，并移除能覆盖 src 的响应式图片属性。 */
function sanitizeImage(img) {
  img.removeAttribute('srcset');
  img.removeAttribute('sizes');
  const src = String(img.getAttribute('src') || '').trim();
  if (imageAllowed(src)) return;
  img.removeAttribute('src');
  img.setAttribute('alt', img.getAttribute('alt') || t('图片未加载'));
  img.classList.add('md-img-blocked');
}

function isCheckbox(input) {
  return String(input.getAttribute('type') || '').trim().toLowerCase() === 'checkbox';
}

function dropMediaContainers(root) {
  for (const el of Array.from(root.querySelectorAll('video, audio, source, track'))) el.remove();
  for (const pic of Array.from(root.querySelectorAll('picture'))) {
    const img = pic.querySelector('img');
    if (img) pic.replaceWith(img);
    else pic.remove();
  }
}

function stripResourceAttrs(root) {
  // 按属性匹配所有标签，避免为无资源属性的正文节点建数组、逐个调用 removeAttribute。
  const targets = root.querySelectorAll('[poster], [srcset], [sizes], [src]');
  for (const el of targets) {
    el.removeAttribute('poster');
    el.removeAttribute('srcset');
    el.removeAttribute('sizes');
    if (el.tagName !== 'IMG') el.removeAttribute('src');
  }
}

function blockUnsafeImages(root) {
  for (const img of Array.from(root.querySelectorAll('img'))) {
    const src = String(img.getAttribute('src') || '').trim();
    if (imageAllowed(src)) continue;
    img.removeAttribute('src');
    img.setAttribute('alt', img.getAttribute('alt') || t('图片未加载'));
    img.classList.add('md-img-blocked');
  }
}

function keepCheckboxInputsOnly(root) {
  for (const input of Array.from(root.querySelectorAll('input'))) {
    if (!isCheckbox(input)) input.remove();
  }
}

/** 消毒器按标签过滤，新增标签也可能带资源属性。挂载前再按属性检查一次，
 * 只允许限额内的内嵌图片，表单控件只保留任务列表复选框。 */
function enforceResourcePolicy(root) {
  dropMediaContainers(root);
  stripResourceAttrs(root);
  blockUnsafeImages(root);
  keepCheckboxInputsOnly(root);
}

function installSanitizeHook(purifier) {
  if (hookInstalled || typeof purifier.addHook !== 'function') return;
  purifier.addHook('afterSanitizeAttributes', (node) => {
    if (node.tagName === 'A') sanitizeAnchor(node);
    else if (node.tagName === 'IMG') sanitizeImage(node);
  });
  hookInstalled = true;
}

const DATA_URI_RE = /data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=]+/gi;

/** 分段时单独计算文本长度，扣除 base64 图片。 */
function textCost(text) {
  let cost = text.length;
  DATA_URI_RE.lastIndex = 0;
  let m;
  while ((m = DATA_URI_RE.exec(text))) cost -= m[0].length;
  return cost;
}

function fenceMark(line) {
  const m = /^ {0,3}(`{3,}|~{3,})/.exec(line);
  return m ? { char: m[1][0], len: m[1].length } : null;
}

function fenceStateOf(line, fence) {
  const fm = fenceMark(line);
  if (!fm) return fence;
  if (!fence) return { char: fm.char, len: fm.len };
  if (fm.char === fence.char && fm.len >= fence.len) return null;
  return fence;
}

function lineFrom(source, start) {
  const end = source.indexOf('\n', start);
  return source.slice(start, end < 0 ? source.length : end);
}

function lineIsTable(line) {
  return /^\s*\|/.test(line);
}

function isTableDelimiter(line) {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  const cells = trimmed.replace(/^\|/, '').replace(/\|$/, '').split('|');
  return cells.length > 0 && cells.every((cell) => /^:?-+:?$/.test(cell.trim()));
}

function lineAt(source, start) {
  const end = source.indexOf('\n', start);
  return source.slice(start, end < 0 ? source.length : end);
}

function tableBlockStart(source, start) {
  let blockStart = start;
  let prevEnd = start - 1;
  while (prevEnd > 0) {
    const prevStart = source.lastIndexOf('\n', prevEnd - 1) + 1;
    if (!lineIsTable(source.slice(prevStart, prevEnd))) break;
    blockStart = prevStart;
    prevEnd = prevStart - 1;
  }
  return blockStart;
}

/** 分段从表格数据行开始时，向前找回同一张表的表头与分隔行。 */
function tableHeaderBefore(source, start) {
  if (start <= 0 || source.charCodeAt(start - 1) !== 10) return '';
  if (!lineIsTable(lineFrom(source, start))) return '';
  const blockStart = tableBlockStart(source, start);
  if (blockStart >= start) return '';
  const header = lineAt(source, blockStart);
  const sepStart = blockStart + header.length + 1;
  if (sepStart >= start) return '';
  const sep = lineAt(source, sepStart);
  return isTableDelimiter(sep) ? header + '\n' + sep + '\n' : '';
}

function lineIsListItem(line) {
  return /^\s*(?:[-*+]|\d+[.)])\s+/.test(line);
}

function inlineMarksOf(line) {
  return line.split('**').length - 1 + (line.split('](').length - 1);
}

/** 超长单行没有空行可分，按行内标记和字符上限切分，避开代理对中间的位置。 */
function forceInlineBoundary(source, start, budget) {
  const target = Math.min(source.length, start + budget);
  let marks = 0;
  for (let i = start; i < target - 1; i += 1) {
    if (source[i] === '*' && source[i + 1] === '*') {
      marks += 1;
      if (marks >= SEGMENT_INLINE_MARKS) return i + 2;
      i += 1;
    }
  }
  let end = target;
  const code = source.charCodeAt(end - 1);
  if (code >= 0xd800 && code <= 0xdbff) end -= 1;
  return Math.max(start + 1, end);
}

function segmentBudgetReached(st) {
  return (
    st.cost >= st.limit ||
    st.blocks >= SEGMENT_BLOCKS ||
    st.tableRows >= SEGMENT_TABLE_ROWS ||
    st.marks >= SEGMENT_INLINE_MARKS
  );
}

function segmentOverLimit(st) {
  return (
    st.cost > st.limit * 2 ||
    st.blocks > SEGMENT_BLOCKS * 1.5 ||
    st.tableRows > SEGMENT_TABLE_ROWS * 1.5 ||
    st.marks > SEGMENT_INLINE_MARKS * 1.5
  );
}

function blankCut(st, line, lineEnd, sourceLength) {
  if (st.fence || line.trim() !== '') return -1;
  st.blocks += 1;
  return segmentBudgetReached(st) ? Math.min(lineEnd + 1, sourceLength) : -1;
}

function trackLine(st, line, lineEnd, sourceLength, source) {
  const inTable = !st.fence && lineIsTable(line);
  if (inTable) st.tableRows += 1;
  st.marks += inlineMarksOf(line);
  st.cost += textCost(line) + 1;
  if (!st.fence && lineEnd < sourceLength && !lineIsTable(lineFrom(source, lineEnd + 1))) st.lastLineBreak = lineEnd + 1;
  return inTable;
}

function consumeSegmentLine(st, line, lineEnd, sourceLength, source) {
  st.fence = fenceStateOf(line, st.fence);
  const blank = blankCut(st, line, lineEnd, sourceLength);
  if (blank > 0) return blank;
  const inTable = trackLine(st, line, lineEnd, sourceLength, source);
  if (!st.fence && segmentOverLimit(st)) {
    if (st.lastLineBreak > st.start) return st.lastLineBreak;
    if (inTable && lineEnd < sourceLength) return lineEnd + 1;
  }
  return -1;
}

function scanSegment(source, start, limit) {
  const st = { start: start, limit: limit, cost: 0, blocks: 0, tableRows: 0, marks: 0, fence: null, lastLineBreak: -1, sawNewline: false, i: start };
  while (st.i < source.length) {
    let lineEnd = source.indexOf('\n', st.i);
    if (lineEnd < 0) lineEnd = source.length;
    else st.sawNewline = true;
    const cut = consumeSegmentLine(st, source.slice(st.i, lineEnd), lineEnd, source.length, source);
    if (cut > start) return cut;
    st.i = lineEnd + 1;
  }
  return -1;
}

/** 优先在代码围栏外的空行分段。没有空行时允许按行拆表，超长单行再单独处理。 */
function findSegmentEnd(source, start, budget) {
  const limit = Math.max(1024, budget | 0);
  const singleLine = source.indexOf('\n', start) < 0;
  if (singleLine) {
    const rest = source.slice(start).trim();
    // 图片和链接跨过分段边界时尽量整段保留，切开 data URI 会破坏图片。
    if (/^!?\[[^\]]*\]\([^)\n]*\)$/.test(rest)) return source.length;
  }
  const cut = scanSegment(source, start, limit);
  if (cut > start) return cut;
  if (singleLine) return forceInlineBoundary(source, start, limit);
  return source.length;
}

/** 引用定义可能在后面的段落。预先收集围栏外的定义，供各段单独解析。 */
function collectRefDefinitions(source) {
  const defs = [];
  let fence = null;
  let i = 0;
  while (i < source.length) {
    let end = source.indexOf('\n', i);
    if (end < 0) end = source.length;
    const line = source.slice(i, end);
    const nextFence = fenceStateOf(line, fence);
    if (!fence && /^ {0,3}\[[^\]]+\]:\s*\S+/.test(line)) defs.push(line);
    fence = nextFence;
    i = end + 1;
  }
  return defs.length ? defs.join('\n') + '\n' : '';
}

function splitNote(source, end) {
  // 只取切点两侧去空白后的相邻行，避免每次续渲染都把全文拆成行数组。
  const left = source.slice(0, end).trimEnd();
  const before = left.slice(left.lastIndexOf('\n') + 1);
  const after = lineFrom(source.slice(end).trimStart(), 0);
  if (lineIsTable(before) || lineIsTable(after)) return t('（分段处表格可能拆成两段，后续行仍会完整显示）');
  if (lineIsListItem(before) && lineIsListItem(after)) return t('（分段处列表编号可能重新开始）');
  return '';
}

function humanSize(chars) {
  if (chars >= 1024 * 1024) return (chars / (1024 * 1024)).toFixed(1) + ' MB';
  if (chars >= 1024) return Math.round(chars / 1024) + ' KB';
  return t('{count} 字符', { count: chars });
}

function fenceStateAt(source, end) {
  let fence = null;
  let i = 0;
  while (i < end) {
    let lineEnd = source.indexOf('\n', i);
    if (lineEnd < 0 || lineEnd > end) lineEnd = end;
    fence = fenceStateOf(source.slice(i, lineEnd), fence);
    i = lineEnd + 1;
  }
  return fence;
}

function safeTruncateEnd(source) {
  let end = MAX_SOURCE_CHARS;
  const code = source.charCodeAt(end - 1);
  if (code >= 0xd800 && code <= 0xdbff) end -= 1;
  return end;
}

function lineStartBefore(source, pos, need) {
  let prev = pos >= 2 ? source.lastIndexOf('\n', pos - 2) : -1;
  while (prev >= 0 && prev + 1 + need > MAX_SOURCE_CHARS) {
    prev = prev > 0 ? source.lastIndexOf('\n', prev - 1) : -1;
  }
  return prev >= 0 ? prev + 1 : 0;
}

function fitClosingFence(source, cut, closeText) {
  if (!closeText || cut + closeText.length <= MAX_SOURCE_CHARS) return { cut, closeText };
  let next = cut;
  let need = closeText.length;
  while (next > 0) {
    next = lineStartBefore(source, next, need);
    if (next <= 0) break;
    const fence = fenceStateAt(source, next);
    const activeClose = fence ? fence.char.repeat(fence.len) + '\n' : '';
    if (next + activeClose.length <= MAX_SOURCE_CHARS) return { cut: next, closeText: activeClose };
    need = activeClose.length;
  }
  return { cut: 0, closeText: '' };
}

function shouldDropPartialLine(lineStart, atLineEnd, fence, partial) {
  if (atLineEnd || lineStart <= 0) return false;
  return Boolean(fence) || Boolean(fenceMark(partial)) || lineIsTable(partial);
}

/** 截断点按 UTF-16 码元计算，不拆开代理对；落在表格行或代码围栏中间时退到行首并补闭合围栏。 */
function truncateSource(source) {
  if (source.length <= MAX_SOURCE_CHARS) return { text: source, cut: false };
  const end = safeTruncateEnd(source);
  const atLineEnd = source.charCodeAt(end - 1) === 10;
  const lineStart = atLineEnd ? end : source.lastIndexOf('\n', end - 1) + 1;
  const partial = atLineEnd ? '' : source.slice(lineStart, end);
  const fence = fenceStateAt(source, lineStart);
  let cut = shouldDropPartialLine(lineStart, atLineEnd, fence, partial) ? lineStart : end;
  let closeText = fence ? fence.char.repeat(fence.len) + '\n' : '';
  const fitted = fitClosingFence(source, cut, closeText);
  cut = fitted.cut;
  closeText = fitted.closeText;
  return { text: source.slice(0, cut) + closeText, cut: true };
}

/** 先处理图片，再清洗 HTML 并检查剩余资源属性。 */
function renderSegmentHtml(segmentText, defsText, breaks) {
  const marked = markedApi();
  const purifier = purifyApi();
  if (!marked || typeof marked.parse !== 'function') throw new Error(t('Markdown 渲染器未加载（vendor/marked.min.js）'));
  if (!purifier || typeof purifier.sanitize !== 'function') throw new Error(t('消毒器未加载（vendor/dompurify.min.js）'));
  installSanitizeHook(purifier);
  const body = defsText ? defsText + '\n' + segmentText : segmentText;
  const template = document.createElement('template');
  template.innerHTML = String(marked.parse(body, { gfm: true, breaks: breaks === true, async: false }));
  replaceImages(template.content);
  // 直接在 DOM 片段上检查，省去中间的序列化和重新解析。
  const clean = purifier.sanitize(template.content, PURIFY_DOM_CONFIG);
  enforceResourcePolicy(clean);
  const holder = document.createElement('div');
  holder.appendChild(clean);
  return holder.innerHTML;
}

/**
 * 渲染 Markdown 为已消毒 HTML（只渲染首段；余下内容由 mountPreview 的「继续渲染」追加）。
 * @param {string} text Markdown 原文
 * @param {{segmentChars?: number, breaks?: boolean}} [opts]
 * @returns {string}
 */
export function renderMarkdown(text, opts) {
  const raw = String(text == null ? '' : text);
  if (!raw.trim()) return emptyHtml();
  const limited = truncateSource(raw);
  const budget = (opts && opts.segmentChars) || SEGMENT_TEXT_CHARS;
  const breaks = Boolean(opts && opts.breaks);
  const defs = collectRefDefinitions(limited.text);
  const end = findSegmentEnd(limited.text, 0, budget);
  let html = renderSegmentHtml(limited.text.slice(0, end), defs, breaks);
  if (end < limited.text.length) {
    html +=
      '<p class="md-more-note">' +
      t('（已渲染前 {shown} / 共 {total}；点「继续渲染」查看余下内容，复制/下载仍为完整原文）',
        { shown: humanSize(end), total: humanSize(limited.text.length) }) +
      splitNote(limited.text, end) +
      '</p>';
  }
  if (limited.cut) html += '<p class="md-cut">' + t(CUT_HINT) + '</p>';
  return html;
}

function statusText(pos, total, note) {
  return t('已渲染前 {shown} / 共 {total}', { shown: humanSize(pos), total: humanSize(total) }) + (note || '');
}

function moreLabel(state) {
  const rest = state.source.length - state.pos;
  if (rest <= 0) return t('已全部渲染');
  if (rest < 1024) return t('继续渲染（剩余约 {count} 字符）', { count: rest });
  return t('继续渲染（剩余约 {count} KB）', { count: Math.ceil(rest / 1024) });
}

function renderNextSegment(state) {
  const end = findSegmentEnd(state.source, state.pos, state.budget);
  const header = tableHeaderBefore(state.source, state.pos);
  const html = renderSegmentHtml(header + state.source.slice(state.pos, end), state.defs, state.breaks);
  state.pos = end;
  state.note = splitNote(state.source, end);
  return html;
}

function markAllRendered(wrap) {
  const done = document.createElement('p');
  done.className = 'md-more-status';
  done.textContent = t('已全部渲染');
  wrap.replaceWith(done);
}

function advanceSegment(state, wrap, status, button) {
  try {
    const tpl = document.createElement('template');
    tpl.innerHTML = renderNextSegment(state);
    wrap.parentNode.insertBefore(tpl.content, wrap);
    if (state.pos >= state.source.length) {
      markAllRendered(wrap);
    } else {
      status.textContent = statusText(state.pos, state.source.length, state.note);
      button.textContent = moreLabel(state);
    }
  } catch (e) {
    status.textContent = t('预览加载失败：{reason}', { reason: t(e?.message || '未知错误') });
    button.disabled = true;
  }
}

function makeMoreControl(state) {
  const wrap = document.createElement('div');
  wrap.className = 'md-more-wrap';
  wrap.innerHTML = '<p class="md-more-status">' + statusText(state.pos, state.source.length, state.note) + '</p>';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'md-more';
  button.textContent = moreLabel(state);
  wrap.appendChild(button);
  const status = wrap.querySelector('.md-more-status');
  button.addEventListener('click', () => advanceSegment(state, wrap, status, button));
  return wrap;
}

/** 先挂载首段，剩余内容由继续渲染按钮逐段追加。原文超限时另行显示截断提示。
 * @param {Element} el
 * @param {string} text
 * @param {{segmentChars?: number, breaks?: boolean}} [opts]
 * @returns {string} 初次挂载后的 innerHTML
 */
export function mountPreview(el, text, opts) {
  if (!el) throw new Error(t('mountPreview 需要容器元素'));
  const raw = String(text == null ? '' : text);
  el.innerHTML = '';
  if (!raw.trim()) {
    el.innerHTML = emptyHtml();
    return el.innerHTML;
  }
  const limited = truncateSource(raw);
  const budget = (opts && opts.segmentChars) || SEGMENT_TEXT_CHARS;
  const state = {
    source: limited.text,
    budget: budget,
    pos: 0,
    defs: collectRefDefinitions(limited.text),
    note: '',
    breaks: Boolean(opts && opts.breaks),
  };
  el.innerHTML = renderNextSegment(state);
  if (state.pos < state.source.length) el.appendChild(makeMoreControl(state));
  if (limited.cut) {
    const cut = document.createElement('p');
    cut.className = 'md-cut';
    cut.textContent = t(CUT_HINT);
    el.appendChild(cut);
  }
  return el.innerHTML;
}
