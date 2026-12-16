import { prefersReducedMotion } from './fmt.js';
import { nativePluginObject } from './native.js';

// 跟随系统时，页面回到前台也要同步主题，以免漏掉后台的配色变化。
const THEME_KEY = 'doc2md-theme';
const THEME_CHOICES = ['system', 'light', 'dark'];
const themeMq = typeof window !== 'undefined' && window.matchMedia
  ? window.matchMedia('(prefers-color-scheme: light)')
  : null;
let themeChoice = 'system';
// 部分 WebView 切回浅色后仍报告深色。原生壳优先读 Activity 配置，桥不可用时再查媒体查询。
let nativeTheme = null;
let nativeThemeSeq = 0;
let themeSeq = 0;
function nativeThemePlugin() {
  const p = nativePluginObject();
  return p && typeof p.getSystemTheme === 'function' ? p : null;
}
/** SystemBars 的 Light 指浅色背景配深色图标。浏览器和没有该接口的旧 APK 跳过同步。 */
function nativeSystemBarsPlugin() {
  const cap = typeof window === 'undefined' ? null : window.Capacitor;
  const p = cap && cap.Plugins && cap.Plugins.SystemBars;
  return p && typeof p.setStyle === 'function' ? p : null;
}
function syncSystemBars(resolvedTheme) {
  const plugin = nativeSystemBarsPlugin();
  if (!plugin) return;
  const style = resolvedTheme === 'light' ? 'LIGHT' : 'DARK';
  Promise.resolve(plugin.setStyle({ style: style, bar: 'StatusBar' })).catch(() => { });
}
async function refreshNativeTheme() {
  const my = ++nativeThemeSeq;
  const p = nativeThemePlugin();
  if (!p) {
    nativeTheme = null;
    return null;
  }
  try {
    const r = await p.getSystemTheme();
    /* 只接受最后一次请求：延迟返回的旧请求不得覆盖最新选择 */
    if (my === nativeThemeSeq && r && (r.theme === 'light' || r.theme === 'dark')) nativeTheme = r.theme;
  } catch {
    if (my === nativeThemeSeq) nativeTheme = null;
  }
  return nativeTheme;
}
function resolveTheme(choice) {
  if (choice === 'light' || choice === 'dark') return choice;
  if (nativeTheme === 'light' || nativeTheme === 'dark') return nativeTheme;
  return themeMq && themeMq.matches ? 'light' : 'dark';
}
function paintThemeButtons() {
  for (const b of document.querySelectorAll('[data-theme-set]')) {
    b.setAttribute('aria-pressed', b.dataset.themeSet === themeChoice ? 'true' : 'false');
  }
}
export function applyTheme(choice, persist) {
  themeChoice = THEME_CHOICES.includes(choice) ? choice : 'system';
  const resolved = resolveTheme(themeChoice);
  document.documentElement.dataset.theme = resolved;
  const metaScheme = document.querySelector('meta[name="color-scheme"]');
  if (metaScheme) metaScheme.setAttribute('content', resolved);
  syncSystemBars(resolved);
  paintThemeButtons();
  if (persist) {
    try { localStorage.setItem(THEME_KEY, themeChoice); } catch { /* 隐私模式下忽略 */ }
  }
  return themeChoice;
}
export function storedTheme() {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return THEME_CHOICES.includes(v) ? v : 'system';
  } catch { return 'system'; }
}
function reapplySystemTheme() {
  if (themeChoice !== 'system') return;
  const my = ++themeSeq;
  refreshNativeTheme().then(() => {
    if (my !== themeSeq || themeChoice !== 'system') return;
    applyTheme('system', false);
  });
}
function onNativeThemeChanged(data) {
  if (!data || (data.theme !== 'light' && data.theme !== 'dark')) return;
  nativeTheme = data.theme;
  // 收到原生推送后，先前发出的主题查询就过期了。
  nativeThemeSeq += 1;
  if (themeChoice !== 'system') return;
  themeSeq += 1;
  applyTheme('system', false);
}
export function initTheme() {
  for (const b of document.querySelectorAll('[data-theme-set]')) {
    b.addEventListener('click', () => switchTheme(b.dataset.themeSet, b).catch(() => applyTheme(b.dataset.themeSet, true)));
  }
  if (themeMq) {
    if (typeof themeMq.addEventListener === 'function') themeMq.addEventListener('change', reapplySystemTheme);
    else if (typeof themeMq.addListener === 'function') themeMq.addListener(reapplySystemTheme);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reapplySystemTheme(); });
  }
  const plugin = nativeThemePlugin();
  if (plugin && typeof plugin.addListener === 'function') plugin.addListener('systemThemeChanged', onNativeThemeChanged);
  document.addEventListener('deviceready', () => syncSystemBars(resolveTheme(themeChoice)));
  syncSystemBars(resolveTheme(themeChoice));
  reapplySystemTheme();
}
/** 圆幕的圆心（被点的按钮中心）与半径（覆盖到最远角） */
function themeOrigin(btn) {
  const r = btn && btn.getBoundingClientRect ? btn.getBoundingClientRect() : null;
  const x = r ? Math.round(r.left + r.width / 2) : Math.round(window.innerWidth / 2);
  const y = r ? Math.round(r.top + r.height / 2) : 0;
  const radius = Math.ceil(Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y)));
  return { x, y, radius };
}
// 新主题快照就绪后，从点击处展开圆形遮罩，半径须覆盖最远的角。过渡取消也不撤销换色。
function playReveal(vt, o) {
  const ready = vt && vt.ready;
  if (!ready || typeof ready.then !== 'function') return;
  ready.then(() => {
    document.documentElement.animate(
      { clipPath: ['circle(0px at ' + o.x + 'px ' + o.y + 'px)', 'circle(' + o.radius + 'px at ' + o.x + 'px ' + o.y + 'px)'] },
      { duration: 380, easing: 'cubic-bezier(.2,0,0,1)', pseudoElement: '::view-transition-new(root)' }
    );
  }).catch(() => { /* 过渡被取消不影响已生效的主题 */ });
}
export async function switchTheme(choice, btn) {
  const my = ++themeSeq; // 最后一次点击胜出：显式选择会立即作废尚未返回的 system 请求
  // 跟随系统时优先读取原生配置，防止 WebView 的旧配色覆盖新选择。
  if (choice === 'system') await refreshNativeTheme();
  if (my !== themeSeq) return null;
  if (typeof document.startViewTransition !== 'function' || prefersReducedMotion()) {
    applyTheme(choice, true);
    return null;
  }
  const o = themeOrigin(btn);
  const vt = document.startViewTransition(() => applyTheme(choice, true));
  playReveal(vt, o);
  return vt;
}
