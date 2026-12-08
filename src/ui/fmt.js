/* src/ui/fmt.js —— 由 src/ui.js 结构拆分（卡 092 · 零行为改动） */

export function fmtSize(n) {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1024 / 1024).toFixed(2) + ' MB';
}
/** 触发浏览器下载：`<a download>` + blob URL（原先 downloadMd / downloadZip / downloadMdEmbedded
 * 三处各写一遍；卡 010 的 B1 重构抽成单一实现 —— 抽函数、行为逐字不变，≤50 行配额内）。 */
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
// 预览截断（2026-09-08 拍板，第六轮 B 组预览项）：textarea 只渲染前 1MB + 固定提示行；
// 不加「查看完整」按钮——复制/下载走闭包持有的完整文本（预览与导出分离，沿用方案 A ③）。
const PREVIEW_MAX_CHARS = 1024 * 1024;
const PREVIEW_CUT_HINT = '（预览已截断，完整内容请复制/下载）';
export function truncatePreview(text, max = PREVIEW_MAX_CHARS) {
  const s = String(text == null ? '' : text);
  if (s.length <= max) return s;
  let cut = max;
  const c = s.charCodeAt(cut - 1);
  if (c >= 0xd800 && c <= 0xdbff) cut -= 1; // 不切代理对（UTF-16 边界，与审查 §2.6 同口径）
  return s.slice(0, cut) + '\n\n' + PREVIEW_CUT_HINT;
}
/* 复制成功的图标态反馈：复制图标 → 对勾（.is-copied 由 CSS 切换图标 + 高亮），1.5s 自动还原。
 * 只作用于图标按钮；文字按钮仍走「✅ 已复制」文案替换（既有行为不变）。 */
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
/* 卡 068 · A3：结果行第二行 = 类型 · 大小 · 真实耗时（≥100ms 用秒；<100ms 保留毫秒更可读） */
export function metaText(file, result) {
  const meta = (result && result.meta) || {};
  const type = meta.type ? String(meta.type).toUpperCase() : '未知';
  const parts = [type, fmtSize(file.size)];
  const dur = durationText(meta.elapsedMs);
  if (dur) parts.push(dur);
  return parts.join(' · ');
}
export function makeEl(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}
/** 主题切换的「圆形揭幕」（原型 v8 的艺术样式）：从被点的按钮位置绽开，380ms。
 * 不支持 View Transitions（或用户开了"减少动态效果"）时直接切 —— ⛔ 不因为动效把功能做挂。 */
export function prefersReducedMotion() {
  return typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
