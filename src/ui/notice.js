/* src/ui/notice.js —— 由 src/ui.js 结构拆分（卡 092 · 零行为改动） */
import { setPreflightHook } from '../preflight.js';
import { diag } from './diag.js';
import { searchPage, searchStatus, statusEl } from './dom.js';
import { flashCopied } from './fmt.js';
import { triggerHaptic } from './native.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const ICON_SHAPES = {
  check: [['path', { d: 'm5 12.5 4.5 4.5L19 7' }]],
  warn: [['path', { d: 'M12 4 3.5 19h17z' }], ['path', { d: 'M12 9.5v4.5' }], ['path', { d: 'M12 16.8h.01' }]],
};
/** 卡 088 · 内联线性 SVG 图标工厂（纯 DOM API，零 innerHTML / 零外域依赖） */
function createSvgIcon(name) {
  const shapes = ICON_SHAPES[name];
  if (!shapes) return null;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('class', name === 'check' ? 'ui-icon ui-icon-success' : 'ui-icon');
  for (const [tag, attrs] of shapes) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    svg.appendChild(node);
  }
  return svg;
}
export function renderNotice(el, msg, iconName) {
  if (!el) return;
  const text = msg || '';
  el.textContent = '';
  if (!text) return;
  const icon = iconName ? createSvgIcon(iconName) : null;
  if (icon) el.appendChild(icon);
  el.appendChild(document.createTextNode(text));
}
function noticeIconOf(msg, isError, iconName) {
  if (iconName) return iconName;
  if (!isError && typeof msg === 'string' && /^(已复制|已保存)/.test(msg)) return 'check';
  return '';
}
export function setStatus(msg, isError, iconName) {
  const icon = noticeIconOf(msg, isError, iconName);
  renderNotice(statusEl, msg, icon);
  statusEl.className = isError ? 'error' : '';
  // 查看器是 fixed 覆盖层：状态栏在主页面里会被挡住 ⇒ 同步一份到查看器内（A7e：失败必须可见）。
  const viewerStatus = document.getElementById('mdViewerStatus');
  if (viewerStatus) {
    renderNotice(viewerStatus, msg, icon);
    viewerStatus.className = 'md-viewer-status' + (isError ? ' error' : '');
  }
  if (!searchPage.hidden) {
    renderNotice(searchStatus, msg, icon);
    searchStatus.classList.toggle('error', Boolean(isError));
  }
  // 卡 060（A12）：保存提示可能含真实文件名和路径，诊断日志只记类别和长度。
  if (msg) diag('status', (isError ? 'error' : 'ok') + ' len=' + String(msg).length);
}
function clearIfError(el) {
  if (!el || !el.classList.contains('error')) return;
  el.textContent = '';
  el.classList.remove('error');
}
/** 仅清除带 `.error` 类的状态节点，不误清进行中进度或无关成功提示（卡 107 · B135）。 */
export function clearErrorStatus() {
  clearIfError(statusEl);
  clearIfError(document.getElementById('mdViewerStatus'));
  clearIfError(searchStatus);
}
/* 卡 011（A10）真机反馈：「以保存那个在最上面的文件的上方，根本看不见，要滑屏幕到最上面才看得到那个小字」。
 * 长页面滚到底部时看不到 #status。A8 只检查文案是否在 DOM 里，漏掉了这个问题。
 * 原生保存要在视口内提示。浏览器已有下载反馈，不再弹第二次。复制操作也会用到这个浮层。
 *
 * 最初只需成功和失败两种提示，按 Material Snackbar 做了约 30 行。notyf 和 toastify-js 都是 MIT，
 * 但多引一个库还要增加包体、登记许可并做交付审计。元素和样式首次使用时一起创建，保留两端共享模板（卡 010）。 */
const TOAST_MS = 3200;
 // 2026-10-18（真机反馈）：6s → 3.2s —— 「存完想立刻点底栏，却被浮层挡着看不着」
let toastEl = null;
let toastTimer = null;
function visibleObstacleTop(sel) {
  const el = document.querySelector(sel);
  if (!el || el.hidden) return null;
  const cs = getComputedStyle(el);
  if (cs.display === 'none' || cs.visibility === 'hidden') return null;
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0 || r.bottom <= 0 || r.top >= window.innerHeight) return null;
  return r.top;
}
function isViewerOpen() {
  const viewer = document.getElementById('mdViewer');
  if (!viewer || viewer.hidden) return false;
  const cs = getComputedStyle(viewer);
  return cs.display !== 'none' && cs.visibility !== 'hidden';
}
function toastBottomOffset() {
  if (isViewerOpen()) {
    const footTop = visibleObstacleTop('.md-viewer-foot');
    return footTop === null ? 12 : Math.max(8, Math.round(window.innerHeight - footTop + 12));
  }
  const tops = ['.navbar', '#dropzone', '#batchBar']
    .map(visibleObstacleTop)
    .filter((v) => v !== null);
  if (tops.length) return Math.max(8, Math.round(window.innerHeight - Math.min(...tops) + 12));
  const nav = document.querySelector('.navbar');
  const navH = nav ? nav.getBoundingClientRect().height : 0;
  return Math.max(8, Math.round(navH + 12));
}
const TOAST_PALETTE = {
  lightError: { bg: '#7f1d1d', fg: '#fee2e2', border: '1px solid rgba(254,226,226,.2)' },
  darkError: { bg: '#fecaca', fg: '#7f1d1d', border: '1px solid rgba(127,29,29,.25)' },
  lightOk: { bg: '#1f2937', fg: '#f9fafb', border: '1px solid rgba(255,255,255,.12)' },
  darkOk: { bg: '#e5e9f2', fg: '#12254b', border: '1px solid rgba(181,202,255,.4)' },
};
function applyToastColors(el, isError) {
  const isLight = document.documentElement.dataset.theme === 'light';
  const key = (isLight ? 'light' : 'dark') + (isError ? 'Error' : 'Ok');
  const p = TOAST_PALETTE[key];
  el.style.background = p.bg;
  el.style.color = p.fg;
  el.style.border = p.border;
}
/** 在当前视口内弹一条提示（`position:fixed` ⇒ 与滚动位置无关） */
export function showToast(msg, isError, iconName) {
  if (typeof document === 'undefined' || !document.body) return;
  if (!toastEl) {
    toastEl = document.createElement('div');
    toastEl.id = 'toast';
    toastEl.setAttribute('role', 'status');
    toastEl.style.cssText = [
      'position:fixed',
      'left:12px',
      'right:12px',
      'z-index:9999',
      'padding:12px 14px',
      'border-radius:var(--float-radius,16px)',
      'font-size:15px',
      'line-height:1.45',
      'pointer-events:none',
      'word-break:normal',
      'overflow-wrap:break-word',
      'box-shadow:0 6px 20px rgba(0,0,0,.4)',
    ].join(';');
    document.body.appendChild(toastEl);
  }
  /* 卡 087 · A2：查看器只避让自己的底栏。其他页面避让导航、主按钮和批量条，都不可见时用 navH + 12。
   * 浮层离顶部不足 8px 时再下移，底部至少留 8px。 */
  const bottom = toastBottomOffset();
  toastEl.style.bottom = bottom + 'px';
  renderNotice(toastEl, msg, noticeIconOf(msg, isError, iconName));
  applyToastColors(toastEl, isError);
  toastEl.style.display = 'block';
  const rect = toastEl.getBoundingClientRect();
  if (rect.top < 8) {
    toastEl.style.bottom = Math.max(8, Math.round(bottom - (8 - rect.top))) + 'px';
  }
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    if (toastEl) toastEl.style.display = 'none';
  }, TOAST_MS);
}
/** A10：原生保存同时更新状态行和浮层，页面滚动后也能看到结果。 */
export function nativeNotice(msg, isError) {
  setStatus(msg, isError);
  showToast(msg, isError);
}
/* 卡 002（A10，2026-09-19）：大文件解析会占住主线程。先等动画帧，再让出一个宏任务，
 * 给浏览器机会画出状态提示，否则用户可能等到解析结束才看到它。 */
export function nextPaint() {
  return new Promise((resolve) => {
    requestAnimationFrame(() => setTimeout(resolve, 0));
  });
}
/** 解析前的提示只进状态栏，不写入转换结果。 */
export function preflightNotice(msg) {
  setStatus(msg);
}
setPreflightHook(async (msg) => {
  preflightNotice(msg);
  await nextPaint();
});
const copyRestoreState = new WeakMap();
function isRippleNode(node) {
  return node?.nodeType === 1 && node.classList?.contains('ripple');
}
/** 文本按钮复制反馈：过滤瞬态 `.ripple` 节点、缓存首次原始子节点并清理前一次恢复计时器（卡 108 · B145）。 */
function flashCopiedButton(btn) {
  let state = copyRestoreState.get(btn);
  if (state) {
    clearTimeout(state.timer);
  } else {
    state = { nodes: [...btn.childNodes].filter((node) => !isRippleNode(node)), timer: null };
    copyRestoreState.set(btn, state);
  }
  renderNotice(btn, '已复制', 'check');
  state.timer = setTimeout(() => {
    copyRestoreState.delete(btn);
    btn.replaceChildren(...state.nodes);
  }, 1500);
}
export async function copyText(text, btn) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // file:// 下 clipboard API 可能受限：fallback execCommand（异常无须引用，意图已注释——t12）
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
    if (!ok) throw new Error('复制失败：剪贴板不可用');
  }
  triggerHaptic();
  if (!btn) return;
  // 卡 081：顶栏图标按钮没有文字可换 —— 换成「✅ 已复制」会把 <svg> 一起抹掉，
  // 所以走图标态反馈：复制图标 → 对勾，约 1.5s 后自动还原（2026-12-03 真机要求）。
  if (!btn.textContent.trim()) {
    flashCopied(btn);
    return;
  }
  flashCopiedButton(btn);
}
