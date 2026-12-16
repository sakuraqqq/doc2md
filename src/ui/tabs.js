import { actionSheet, mdViewer, navEl, searchPage } from './dom.js';
import { prefersReducedMotion } from './fmt.js';
import { isNativeRuntime } from './native.js';
import { clearErrorStatus } from './notice.js';
import { state as uiState } from './state.js';

function tabButtons() {
  return Array.from(document.querySelectorAll('.navbar .navitem'));
}
function panelOf(tab) {
  const id = tab.getAttribute('aria-controls');
  return id ? document.getElementById(id) : null;
}
let markerSettleTimer = null;
function clearMarkerSettling(marker) {
  if (markerSettleTimer) {
    clearTimeout(markerSettleTimer);
    markerSettleTimer = null;
  }
  marker.classList.remove('settling');
  marker.style.transformOrigin = '';
}
function startMarkerSettling(marker) {
  if (markerSettleTimer) {
    clearTimeout(markerSettleTimer);
    markerSettleTimer = null;
  }
  marker.classList.add('settling');
  const onEnd = (e) => {
    if (e.target === marker && e.propertyName === 'transform') {
      marker.removeEventListener('transitionend', onEnd);
      clearMarkerSettling(marker);
    }
  };
  marker.addEventListener('transitionend', onEnd);
  markerSettleTimer = setTimeout(() => {
    marker.removeEventListener('transitionend', onEnd);
    clearMarkerSettling(marker);
  }, 280);
}
function prepareMarkerTransition(marker, instant, settling) {
  if (instant) {
    clearMarkerSettling(marker);
    marker.classList.add('instant');
    marker.getBoundingClientRect();
    return;
  }
  if (settling) startMarkerSettling(marker);
  else clearMarkerSettling(marker);
}
/** 指示器宽度和位置取自当前标签，不能假定标签等宽。拖动时关闭过渡，松手时避免过冲。 */
function updateNavMarker(target, instant = false, settling = false) {
  const marker = document.getElementById('navMarker');
  if (!navEl || !marker || !target) return;
  const rect = markerRectOf(target);
  if (!rect.width) return;
  prepareMarkerTransition(marker, instant, settling);
  marker.style.width = rect.width + 'px';
  marker.style.transform = 'translateX(' + rect.left + 'px)';
  if (instant) requestAnimationFrame(() => marker.classList.remove('instant'));
}
/** 退场层的内联锁定字段（切回时要清干净，避免污染下一次布局） */
const PANEL_LEAVE_KEYS = ['position', 'top', 'right', 'bottom', 'left', 'width', 'height', 'display', 'overflow', 'margin', 'zIndex', 'transform', 'opacity'];
function clearPanelOverride(panel) {
  for (const k of PANEL_LEAVE_KEYS) panel.style[k] = '';
}
function snapshotPanel(panel) {
  const r = panel.getBoundingClientRect();
  return { top: r.top, left: r.left, width: r.width, height: r.height, display: getComputedStyle(panel).display };
}
/** 快速切换时从面板当前的不透明度开始退场，避免突然变亮。 */
function panelOpacity(panel) {
  const v = parseFloat(getComputedStyle(panel).opacity);
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1;
}
function finishLeave(panel) {
  leaveDeadline.delete(panel);
  panel.classList.remove('leaving');
  // 先隐藏面板再清理样式，避免动画结束时短暂恢复为不透明。
  panel.setAttribute('hidden', '');
  clearPanelOverride(panel);
  panel.style.opacity = '';
}
const ENTER_MS = 210;
const LEAVE_MS = 90;
/** 每次退场的结束时刻；快切时新面板只等剩余退场时间，避免多等一个完整 90ms 出现空档。 */
const leaveDeadline = new WeakMap();
// 面板进出动画只改变 opacity。加上 transform 会让固定定位的 #dropzone 改为相对面板定位。
function enterPanel(panel, reduce, delay = 0) {
  const wasVisible = !panel.hidden && !panel.classList.contains('leaving');
  const from = wasVisible ? panelOpacity(panel) : 0;
  leaveDeadline.delete(panel);
  panel.getAnimations().forEach((a) => a.cancel());
  clearPanelOverride(panel);
  panel.classList.remove('leaving');
  panel.classList.add('active');
  panel.removeAttribute('hidden');
  panel.inert = false;
  if (reduce || typeof panel.animate !== 'function') return;
  // 重复点击当前标签不重播入场动画。
  if (from >= 0.999) return;
  panel.style.opacity = String(from);
  const anim = panel.animate([{ opacity: from }, { opacity: 1 }], {
    duration: ENTER_MS, delay, easing: 'cubic-bezier(.2,0,0,1)', fill: 'both',
  });
  anim.onfinish = () => {
    anim.cancel(); // 清掉 fill:both，避免 finished 动画常驻 getAnimations
    clearPanelOverride(panel);
  };
}
/** 先固定退场面板原来的位置，使它脱离文档流，避免新面板插入时把它推走。 */
function leavePanel(panel, reduce, snap = snapshotPanel(panel)) {
  // 正在退场的面板沿用原动画，重新起播会突然变亮。
  if (panel.classList.contains('leaving')) return;
  const from = panelOpacity(panel);
  panel.classList.remove('active');
  panel.inert = true;
  panel.getAnimations().forEach((a) => a.cancel());
  if (reduce || typeof panel.animate !== 'function') {
    finishLeave(panel);
    return;
  }
  panel.classList.add('leaving');
  panel.style.position = 'fixed';
  panel.style.top = snap.top + 'px';
  panel.style.right = 'auto';
  panel.style.bottom = 'auto';
  panel.style.left = snap.left + 'px';
  panel.style.width = snap.width + 'px';
  panel.style.height = snap.height + 'px';
  panel.style.display = snap.display;
  panel.style.overflow = 'hidden';
  panel.style.margin = '0';
  panel.style.transform = 'none';
  panel.style.zIndex = '1';
  panel.style.opacity = String(from);
  // 等待入场的面板还不可见，直接收起即可。
  if (from <= 0.001) {
    finishLeave(panel);
    return;
  }
  leaveDeadline.set(panel, performance.now() + LEAVE_MS);
  const anim = panel.animate([{ opacity: from }, { opacity: 0 }], { duration: LEAVE_MS, easing: 'cubic-bezier(.4,0,1,1)', fill: 'both' });
  anim.onfinish = () => {
    if (panel.classList.contains('active')) return;
    panel.setAttribute('hidden', '');
    anim.cancel();
    finishLeave(panel);
  };
}
/** 快速切换时只等待尚未结束的退场时间。 */
function remainingLeaveDelay(reduce) {
  if (reduce) return 0;
  const now = performance.now();
  let delay = 0;
  for (const panel of document.querySelectorAll('.tabpanel')) {
    const end = leaveDeadline.get(panel);
    if (end) delay = Math.max(delay, end - now);
  }
  return Math.max(0, Math.min(LEAVE_MS, delay));
}
/** 同步选中状态和键盘焦点顺序，收集要显示的面板和离场前的布局快照。 */
function collectTabPanels(target) {
  const toEnter = [];
  const toLeave = [];
  for (const t of tabButtons()) {
    const on = t === target;
    t.setAttribute('aria-selected', on ? 'true' : 'false');
    t.tabIndex = on ? 0 : -1;
    const panel = panelOf(t);
    if (!panel) continue;
    if (on) toEnter.push(panel);
    else if (!panel.classList.contains('leaving') && (panel.classList.contains('active') || !panel.hidden)) {
      toLeave.push({ panel, snap: snapshotPanel(panel) });
    }
  }
  return { toEnter, toLeave };
}
/** 先保存旧面板的位置并安排退场，再显示新面板。减弱动态效果时直接切换。 */
function syncTabButtons(target, opts = {}) {
  const reduce = prefersReducedMotion();
  const targetPanel = panelOf(target);
  const { toEnter, toLeave } = collectTabPanels(target);
  // 已在当前页面时只更新状态，避免重复淡入。
  const home = targetPanel && targetPanel.classList.contains('active') && !targetPanel.hidden &&
    !targetPanel.classList.contains('leaving') && toLeave.length === 0;
  for (const { panel, snap } of toLeave) leavePanel(panel, reduce, snap);
  if (!home) for (const panel of toEnter) enterPanel(panel, reduce, remainingLeaveDelay(reduce));
  updateNavMarker(target, Boolean(opts.instantMarker), Boolean(opts.settlingMarker));
}
/** 切页后更新搜索入口。进入文件页时刷新历史，当前页不是转换页时关闭行菜单。 */
function afterTabChange(active) {
  if (active === 'files') uiState.refreshFilesPanel().catch(() => {});
  if (active !== 'convert') uiState.closeRowMenu();
  /* 搜索入口的显隐跟着 Tab 走（文件页常显 / 转换页有结果才给） */
  uiState.paintSearchButton(uiState.filesEls());
}
export function activateTab(name, opts = {}) {
  const tabs = tabButtons();
  if (!tabs.length) return null;
  const target = tabs.find((t) => t.dataset.tab === name) || tabs[0];
  const active = target.dataset.tab || null;
  if (active !== uiState.activeTabName) {
    // 切换页面时退出搜索并清空关键词。
    uiState.closeSearchPage();
    clearErrorStatus();
  }
  syncTabButtons(target, opts);
  uiState.activeTabName = active;
  // 各页通过 data-tab 调整光晕、星点、底部遮罩高度和内容区底部留白。
  document.body.dataset.tab = active || 'convert';
  afterTabChange(active);
  return active;
}
function focusTab(step) {
  const tabs = tabButtons();
  const i = tabs.indexOf(document.activeElement);
  const next = tabs[(i + step + tabs.length) % tabs.length];
  if (next) { next.focus(); activateTab(next.dataset.tab); }
}
function jumpTab(index) {
  const tabs = tabButtons();
  const t = index < 0 ? tabs[tabs.length - 1] : tabs[index];
  if (!t) return;
  t.focus();
  activateTab(t.dataset.tab);
}
/** 方向键切换到相邻标签，Home 和 End 跳到首尾，焦点移入时直接激活。 */
function onNavKey(e) {
  const k = e.key;
  const next = k === 'ArrowRight' || k === 'ArrowDown';
  const prev = k === 'ArrowLeft' || k === 'ArrowUp';
  const edge = k === 'Home' || k === 'End';
  if (!next && !prev && !edge) return;
  e.preventDefault();
  if (edge) jumpTab(k === 'Home' ? 0 : -1);
  else focusTab(next ? 1 : -1);
}
export function initTabs() {
  for (const t of tabButtons()) {
    t.addEventListener('click', () => activateTab(t.dataset.tab));
  }
  if (navEl) navEl.addEventListener('keydown', onNavKey);
  /* 首帧与视口变化时重算胶囊（字体/安全区/横竖屏都会改变 Tab 宽度） */
  const syncMarker = () => updateNavMarker(tabButtons().find((t) => t.getAttribute('aria-selected') === 'true'));
  if (typeof window !== 'undefined') {
    requestAnimationFrame(syncMarker);
    window.addEventListener('resize', syncMarker);
  }
}
const SWIPE_LOCK_PX = 10;
const SWIPE_RELOCK_PX = 24;
const SWIPE_AXIS_RATIO = 1.2;
const SWIPE_COMMIT_RATIO = 0.3;
const SWIPE_FLICK_V = 0.35;
const SWIPE_VELOCITY_MS = 100;
const SWIPE_SAMPLE_KEEP_MS = 120;
const SWIPE_CLICK_GUARD_MS = 400;
let swipeState = null;
let swipeSuppressUntil = 0;
function activeTabButton() {
  return tabButtons().find((t) => t.getAttribute('aria-selected') === 'true') || null;
}
function hasHorizontalScroller(target) {
  let el = target;
  while (el && el !== document.body && el !== document.documentElement) {
    if (el.scrollWidth > el.clientWidth + 2) {
      const ox = getComputedStyle(el).overflowX;
      if (ox === 'auto' || ox === 'scroll') return true;
    }
    el = el.parentElement;
  }
  return false;
}
function swipeBlocked(target) {
  if (!target || typeof target.closest !== 'function') return true;
  if (!mdViewer || !mdViewer.hidden) return true;
  if (!searchPage.hidden) return true;
  if (actionSheet && !actionSheet.hidden) return true;
  if (target.closest('input, textarea, select, [contenteditable="true"], .md-viewer, .dialog, .sheet, .navbar')) return true;
  if (document.querySelector('.dialog:not([hidden]), dialog[open]')) return true;
  return hasHorizontalScroller(target);
}
function markerRectOf(tab) {
  const bar = navEl.getBoundingClientRect();
  const borderL = parseFloat(getComputedStyle(navEl).borderLeftWidth) || 0;
  const r = tab.getBoundingClientRect();
  return { left: r.left - bar.left - borderL + 2, width: r.width - 4 };
}
function swipeTargetFor(dx) {
  const tabs = tabButtons();
  const current = activeTabButton();
  const idx = tabs.indexOf(current);
  if (idx < 0) return null;
  const dir = dx < 0 ? 1 : -1;
  const target = Math.max(0, Math.min(tabs.length - 1, idx + dir));
  return { tabs, current, idx, target, dir };
}
// 胶囊在相邻标签之间跟手移动，到导航两端后减小位移并限制拉伸，松手时再回弹。
const MARKER_EDGE_PAD = 2;
const MARKER_RUBBER_RATIO = 0.15;
const MARKER_JELLY_DIST = 60;
const MARKER_MAX_SQUISH = 0.14;
const MARKER_MAX_STRETCH = 0.07;
function navInnerBounds(width) {
  const minX = MARKER_EDGE_PAD;
  const maxX = Math.max(minX, navEl.clientWidth - width - MARKER_EDGE_PAD);
  return { minX, maxX };
}
function swipeRawGeometry(t, dx) {
  const from = markerRectOf(t.current);
  const to = markerRectOf(t.tabs[t.target]);
  const edge = t.target === t.idx;
  const raw = Math.abs(dx) / (window.innerWidth * 0.4);
  const p = raw <= 1 ? raw * 1.08 : Math.min(1.15, 1.08 + (raw - 1) * 0.35);
  const width = edge ? from.width : from.width + (to.width - from.width) * Math.min(1, p);
  const rawX = edge ? from.left : from.left + (to.left - from.left) * p;
  return { edge, width, rawX };
}
function markerHitSide(t, geom, firstLeft, lastLeft) {
  if (geom.edge) return t.dir < 0 ? -1 : 1;
  if (geom.rawX < firstLeft) return -1;
  if (geom.rawX > lastLeft) return 1;
  return 0;
}
function clampMarkerEdge(t, dx, geom) {
  const firstLeft = markerRectOf(t.tabs[0]).left;
  const lastLeft = markerRectOf(t.tabs[t.tabs.length - 1]).left;
  const { minX, maxX } = navInnerBounds(geom.width);
  const side = markerHitSide(t, geom, firstLeft, lastLeft);
  if (!side) return { x: Math.max(minX, Math.min(maxX, geom.rawX)), overPx: 0, origin: '' };
  const pastEdge = Math.max(0, Math.abs(dx) - window.innerWidth * 0.35);
  if (side < 0) {
    const overPx = geom.edge ? Math.abs(dx) : Math.max(firstLeft - geom.rawX, pastEdge);
    const shift = Math.min(firstLeft - minX, overPx * MARKER_RUBBER_RATIO);
    return { x: Math.max(minX, firstLeft - shift), overPx, origin: 'left center' };
  }
  const overPx = geom.edge ? Math.abs(dx) : Math.max(geom.rawX - lastLeft, pastEdge);
  const shift = Math.min(maxX - lastLeft, overPx * MARKER_RUBBER_RATIO);
  return { x: Math.min(maxX, lastLeft + shift), overPx, origin: 'right center' };
}
function markerJellyFor(overPx, reduce) {
  if (reduce || overPx <= 0) return { sx: 1, sy: 1 };
  const ratio = Math.min(1, overPx / MARKER_JELLY_DIST);
  return {
    sx: +(1 - MARKER_MAX_SQUISH * ratio).toFixed(4),
    sy: +(1 + MARKER_MAX_STRETCH * ratio).toFixed(4),
  };
}
function followSwipe(dx) {
  const marker = document.getElementById('navMarker');
  const t = swipeTargetFor(dx);
  if (!marker || !t || !navEl) return;
  const geom = swipeRawGeometry(t, dx);
  const clamped = clampMarkerEdge(t, dx, geom);
  const { sx, sy } = markerJellyFor(clamped.overPx, prefersReducedMotion());
  clearMarkerSettling(marker);
  marker.classList.add('dragging');
  marker.style.transformOrigin = clamped.origin;
  marker.style.width = geom.width + 'px';
  const scale = sx !== 1 || sy !== 1 ? ' scaleX(' + sx + ') scaleY(' + sy + ')' : '';
  marker.style.transform = 'translateX(' + clamped.x + 'px)' + scale;
}
function onSwipeStart(e) {
  // 新手势开始后不能再拦截上一次滑动产生的点击，否则滑完立即点标签会失效。
  swipeSuppressUntil = 0;
  if (e.touches.length !== 1) return;
  if (swipeBlocked(e.target)) return;
  const t = e.touches[0];
  swipeState = {
    id: t.identifier, x0: t.clientX, y0: t.clientY, x: t.clientX, y: t.clientY,
    axis: 'none', dx: 0, dy: 0, samples: [{ t: performance.now(), x: t.clientX }],
    scrollY0: window.scrollY, manualDy: 0, startedHorizontal: false,
  };
}
function isHorizontalSwipe(ax, ay) {
  return ax >= SWIPE_LOCK_PX && ax > ay * SWIPE_AXIS_RATIO;
}
function isVerticalSwipe(ax, ay) {
  return ay >= 12 && ay > ax * SWIPE_AXIS_RATIO;
}
/** 斜向拖动可能中途转向，每次移动都重新判断主轴。 */
function swipeAxisFor(s, dx, dy) {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (s.axis === 'h') return ay >= 18 && ay > ax ? 'v' : 'h';
  if (s.axis === 'v') return ax >= SWIPE_RELOCK_PX && ax > ay * SWIPE_AXIS_RATIO ? 'h' : 'v';
  if (isHorizontalSwipe(ax, ay)) return 'h';
  if (isVerticalSwipe(ax, ay)) return 'v';
  return s.axis;
}
/* 浏览器对「先横后纵」有方向锁：passive 监听无法让它把手势交回纵滚。
 * 仅在本手势曾横向锁定、随后明确转纵、且原生还没滚时，按未消费的 dy 补滚。 */
function swipeManualScroll(s, dy) {
  if (!s.startedHorizontal || Math.abs(dy) < 24) return;
  const expected = s.scrollY0 - s.manualDy;
  if (Math.abs(window.scrollY - expected) > 2) {
    s.startedHorizontal = false;
    return;
  }
  const delta = -dy - -s.manualDy;
  if (delta) window.scrollBy(0, delta);
  s.manualDy = dy;
}
function trackSwipe(s, x) {
  const now = performance.now();
  s.x = x;
  s.samples.push({ t: now, x });
  while (s.samples.length && now - s.samples[0].t > SWIPE_SAMPLE_KEEP_MS) s.samples.shift();
}
/** 只取松手前 100ms 的采样，停住后不能沿用此前快速滑动的速度。 */
function swipeVelocity(s, now) {
  const recent = s.samples.filter((p) => now - p.t <= SWIPE_VELOCITY_MS);
  if (recent.length < 2) return 0;
  const first = recent[0];
  const last = recent[recent.length - 1];
  const dt = last.t - first.t;
  return dt > 0 ? (last.x - first.x) / dt : 0;
}
/** 横向让位给纵向时立即收起胶囊跟手，原生滚动继续。 */
function stopFollowSwipe() {
  const marker = document.getElementById('navMarker');
  if (!marker || !marker.classList.contains('dragging')) return;
  marker.classList.remove('dragging');
  const current = activeTabButton();
  if (current) updateNavMarker(current, false, true);
}
function onSwipeMove(e) {
  const s = swipeState;
  if (!s) return;
  const t = [...e.touches].find((x) => x.identifier === s.id);
  if (!t) return;
  const dx = t.clientX - s.x0;
  const dy = t.clientY - s.y0;
  s.dx = dx;
  s.dy = dy;
  const axis = swipeAxisFor(s, dx, dy);
  if (axis === 'h') s.startedHorizontal = true;
  if (axis !== s.axis && axis !== 'h') stopFollowSwipe();
  s.axis = axis;
  if (axis !== 'h') {
    swipeManualScroll(s, dy);
    return;
  }
  trackSwipe(s, t.clientX);
  if (Math.abs(dx) > 12) swipeSuppressUntil = performance.now() + SWIPE_CLICK_GUARD_MS;
  followSwipe(dx);
}
function swipeShouldCommit(dx, v) {
  const dist = Math.abs(dx);
  return dist > window.innerWidth * SWIPE_COMMIT_RATIO || (Math.abs(v) > SWIPE_FLICK_V && dist > 20);
}
/** 松手位置以结束事件为准，最后一次移动事件可能已被浏览器合并。 */
function swipeFinalPoint(e, s) {
  const touches = e && e.changedTouches ? [...e.changedTouches] : [];
  const t = touches.find((point) => point.identifier === s.id);
  return t ? { x: t.clientX, y: t.clientY } : null;
}
function swipeCommitTarget(dx, dy, allowCommit) {
  if (!allowCommit) return null;
  if (Math.abs(dx) < SWIPE_LOCK_PX || Math.abs(dx) <= Math.abs(dy) * 1.1) return null;
  return swipeTargetFor(dx);
}
/** 最后一条 MOVE 可能被合并：回弹也从真实 UP 位置起算。 */
function finishSwipeMarker(dx) {
  followSwipe(dx);
  const marker = document.getElementById('navMarker');
  if (!marker) return;
  marker.getBoundingClientRect();
  marker.classList.remove('dragging');
}
function endSwipe(allowCommit, endEvent) {
  const s = swipeState;
  swipeState = null;
  const marker = document.getElementById('navMarker');
  if (marker) marker.classList.remove('dragging');
  const current = activeTabButton();
  if (!current) return;
  if (!s) { updateNavMarker(current); return; }
  const end = swipeFinalPoint(endEvent, s);
  if (!end) { updateNavMarker(current); return; }
  const now = performance.now();
  const dx = end.x - s.x0;
  const dy = end.y - s.y0;
  s.dx = dx;
  s.dy = dy;
  s.x = end.x;
  s.samples.push({ t: now, x: end.x });
  // 位移和速度都按松手时的状态判定，停住后不沿用旧速度。
  const horizontal = Math.abs(dx) >= SWIPE_LOCK_PX && Math.abs(dx) > Math.abs(dy) * 1.1;
  if (!horizontal) swipeSuppressUntil = 0;
  const t = swipeCommitTarget(dx, dy, allowCommit);
  if (t && t.target !== t.idx && swipeShouldCommit(dx, swipeVelocity(s, now))) {
    finishSwipeMarker(dx);
    activateTab(t.tabs[t.target].dataset.tab, { settlingMarker: true });
    return;
  }
  updateNavMarker(current, false, true);
}
function onSwipeEnd(e) {
  /* 另一指先抬起时继续跟踪原触点，不能把两指间距误当成横移。 */
  if (!swipeState || !swipeFinalPoint(e, swipeState)) return;
  endSwipe(true, e);
}
function onSwipeCancel(e) {
  if (!swipeState) return;
  if (e.touches.length && !swipeFinalPoint(e, swipeState)) return;
  endSwipe(false, e);
}
/** 只有触摸产生的 click 才继承上一条滑动的抑制；鼠标/键盘是独立激活。 */
function isTouchGeneratedClick(e) {
  if (e.pointerType) return e.pointerType === 'touch';
  return Boolean(e.sourceCapabilities && e.sourceCapabilities.firesTouchEvents);
}
function suppressClickAfterSwipe(e) {
  if (!swipeSuppressUntil || !e.isTrusted) return;
  if (performance.now() > swipeSuppressUntil) { swipeSuppressUntil = 0; return; }
  if (!isTouchGeneratedClick(e)) { swipeSuppressUntil = 0; return; }
  swipeSuppressUntil = 0;
  e.preventDefault();
  e.stopPropagation();
}
export function initSwipe() {
  // 只在原生壳里接管横滑，浏览器保留系统导航手势。
  if (typeof document === 'undefined' || !isNativeRuntime()) return;
  // 面板使用 touch-action: manipulation。触摸开始和移动采用被动监听，保留纵向滚动和长按选择。
  document.addEventListener('touchstart', onSwipeStart, { passive: true });
  document.addEventListener('touchmove', onSwipeMove, { passive: true });
  document.addEventListener('touchend', onSwipeEnd);
  document.addEventListener('touchcancel', onSwipeCancel);
  document.addEventListener('click', suppressClickAfterSwipe, true);
  // 鼠标和键盘输入不继承触摸滑动的点击抑制。
  document.addEventListener('pointerdown', (ev) => { if (ev.pointerType !== 'touch') swipeSuppressUntil = 0; }, { passive: true });
  document.addEventListener('keydown', () => { swipeSuppressUntil = 0; }, true);
}
