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
  // A12（卡 060）：诊断日志不得含文件名 / 路径 / 内容 —— 状态文案本身带真实文件名（保存回话），
  // 因此只记「类别 + 长度」，⛔ 不落 msg 文本。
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
/* ── 视口内提示浮层（A10 · 卡 011 第三轮，用户真机实测打回） ──────────────────────────
 * 为什么不能只靠 `#status`：它在**文档流顶部**（`template.html`：`margin:14px 2px 0; font-size:13px`）。
 *   多文件时页面很长，用户滚到下面点保存，反馈却出现在**页面顶端** ⇒ 视觉上等于没反馈。
 *   用户原话：「以保存那个在**最上面的文件的上方**，根本看不见，要**滑屏幕到最上面**才看得到那个小字」。
 *   ⚠️ 上一轮（A8）只断言了"文案在 DOM 里" —— 那是**测到了 DOM，没测到人眼**。
 * 为什么自己写、不引库：需求只有 1 个成功 + 1 个失败文案；候选库（notyf / toastify-js，均 MIT）
 *   的类型/位置/时长/图标/DOM API 我们**一条都用不上**，而为 ≈30 行引入 `vendor/` 库还要多过
 *   `licenses.md` 声明 + 交付面审计 CI 步 + APK 体积三道门 ⇒ 成本 > 收益。
 *   ⚠️「自己写」≠「自己发明」：形态**照抄 Material Snackbar 规范**（底部 · 浮于内容之上 · 单行 ·
 *   自动消失），不发明新形态。
 * 为什么样式写在 JS 里、不改 `src/template.html`：`template.html` 是**两端共享**的模板，往里加
 *   原生专用 CSS = 动了 Web 的样式表（本卡要求 **Web 侧一字不动**）；而浮层**本来就只在原生分支创建**
 *   ⇒ 元素与样式一起**懒创建**，差异全部留在 `src/` 里可读（与卡 010「一处真相」同口径）。
 * ⚠️ **保存**时只在原生壳调用 —— Web 侧浏览器**自带**下载完成反馈，再加一层就是
 *   一个动作两条成功提示（用户已明确否掉）。
 */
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
  /* 卡 087 · A2：动态避让可见的底栏 / 主按钮容器 / 批量条，三者皆不可见时退化为 navH + 12，且距视口上下边 ≥8px */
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
/** 原生壳里的「保存」回话：**既**写状态行（旧行为一字不变 ⇒ 旧断言不动）**也**弹视口内浮层（A10）。
 * 两者职责不同：状态行 = 转换进度/汇总（长驻，在页面顶部）；浮层 = 本次保存的结局（随视口走）。 */
export function nativeNotice(msg, isError) {
  setStatus(msg, isError);
  showToast(msg, isError);
}
/* A10（2026-09-19 卡 002）：**解析前先画提示 → 双让帧 → 再开始解析**。
 * 为什么需要：大文件解析期间主线程被占，界面不刷新 ⇒ 用户看不到任何反馈，容易以为卡死。
 * 双让帧 = 先让浏览器画完这一帧（提示真的上屏，而不是排在解析之后），再让出一个宏任务，
 * 然后才把主线程交给解析 —— 顺序反了（先解析后提示）等于没提示。 */
export function nextPaint() {
  return new Promise((resolve) => {
    requestAnimationFrame(() => setTimeout(resolve, 0));
  });
}
/** 解析前提示（只改状态栏；**不进产物** —— 卡面 #9） */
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
