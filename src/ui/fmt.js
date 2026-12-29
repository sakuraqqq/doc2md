import { t } from '../i18n.js';
import { setText } from './language.js';
export function fmtSize(n) {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1024 / 1024).toFixed(2) + ' MB';
}
/** 浏览器下载共用 Blob URL 和 <a download>。 */
export function anchorDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
export function renderHighlightedText(el, text, query) {
  const src = String(text || '');
  const q = String(query || '').trim();
  if (!q) {
    el.textContent = src;
    return;
  }
  const lower = src.toLowerCase();
  const needle = q.toLowerCase();
  const frag = document.createDocumentFragment();
  let start = 0;
  let idx = lower.indexOf(needle, start);
  while (idx >= 0) {
    if (idx > start) frag.appendChild(document.createTextNode(src.slice(start, idx)));
    const mark = document.createElement('mark');
    mark.className = 'search-hit';
    mark.textContent = src.slice(idx, idx + needle.length);
    frag.appendChild(mark);
    start = idx + needle.length;
    idx = lower.indexOf(needle, start);
  }
  if (start < src.length) frag.appendChild(document.createTextNode(src.slice(start)));
  el.replaceChildren(frag);
}
// 普通预览按 UTF-16 码元截断，提示行另计。复制和下载仍使用原文。
const PREVIEW_MAX_CHARS = 1024 * 1024;
const PREVIEW_CUT_HINT = '（预览已截断，完整内容请复制/下载）';
export function truncatePreview(text, max = PREVIEW_MAX_CHARS) {
  const s = String(text == null ? '' : text);
  if (s.length <= max) return s;
  let cut = max;
  const c = s.charCodeAt(cut - 1);
  if (c >= 0xd800 && c <= 0xdbff) cut -= 1; // 不拆开代理对
  return s.slice(0, cut) + '\n\n' + t(PREVIEW_CUT_HINT);
}
const COPY_FLASH_MS = 1500;
const copyFlashTimers = new WeakMap();
export function flashCopied(btn) {
  if (!btn) return;
  btn.classList.add('is-copied');
  clearTimeout(copyFlashTimers.get(btn));
  copyFlashTimers.set(btn, setTimeout(() => btn.classList.remove('is-copied'), COPY_FLASH_MS));
}
export function clearCopiedFlash(btn) {
  if (!btn) return;
  clearTimeout(copyFlashTimers.get(btn));
  btn.classList.remove('is-copied');
}
function durationText(ms) {
  const n = Number(ms) || 0;
  if (n <= 0) return '';
  if (n < 100) return n + ' ms';
  return (n / 1000).toFixed(1) + ' s';
}
export function metaText(file, result) {
  const meta = (result && result.meta) || {};
  const type = meta.type ? String(meta.type).toUpperCase() : t('未知');
  const parts = [type, fmtSize(file.size)];
  const dur = durationText(meta.elapsedMs);
  if (dur) parts.push(dur);
  return parts.join(' · ');
}
export function makeEl(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) setText(node, text);
  return node;
}
export function prefersReducedMotion() {
  return typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
