/* src/ui/theme.js —— 由 src/ui.js 结构拆分（卡 092 · 零行为改动） */
import { prefersReducedMotion } from './fmt.js';
import { nativePluginObject } from './native.js';

/* ── 批次 2 · 门面骨架（卡 056）：三 Tab / 外观三档 / 文件页空态 ──────────────────
 * 范围（卡面 inScope）：把 Web 首屏从「落地页」改成三 Tab App 骨架。⛔ 不含历史数据面（另卡）、
 *   ⛔ 不含原生系统栏与 edge-to-edge（另卡）。
 * ⚠️ app.js 一字未动 —— 它依赖的 dropzone / fileInput / hintEl 三个导出与元素 id 全部保持不变
 *   （#dropzone 现在是「选择文档」卡片，不再是虚线拖放框；点击与拖放接线仍在 app.js）。
 * 主题：三档（跟随系统 / 浅 / 深）持久化在 localStorage；「跟随系统」用真实的 matchMedia 监听，
 *   系统切换时立即生效 —— 不是只在初始化时读一次。
 * ⚠️ 浅色令牌在 CSS 里用 rgb() 写（见 template.html 注释），深色仍是 #hex ⇒ pwa-audit 的对比度仍量深色；
 *   浅色对比度由契约组 Z6 单独量。 */
const THEME_KEY = 'doc2md-theme';
const THEME_CHOICES = ['system', 'light', 'dark'];
const themeMq = typeof window !== 'undefined' && window.matchMedia
  ? window.matchMedia('(prefers-color-scheme: light)')
  : null;
let themeChoice = 'system';
/* WebView 的 prefers-color-scheme 可能滞后于系统（真机实测：系统浅色时 mqDark=true），
 * 所以原生壳里以 Doc2mdNative.getSystemTheme() 读 Activity 配置为准；桥不可用时才回落 mq。 */
let nativeTheme = null;
let nativeThemeSeq = 0;
let themeSeq = 0;
function nativeThemePlugin() {
  const p = nativePluginObject();
  return p && typeof p.getSystemTheme === 'function' ? p : null;
}
/** 卡 070 · R1：Capacitor 8 的 SystemBars（核心插件）—— 状态栏图标明暗跟随主题。
 *  ⚠️ 命名反直觉：SystemBarsStyle.Light = 浅底深图标；Dark = 深底浅图标（原生映射见 SystemBars.java）。
 *  桥不可用（浏览器 / 老 APK）时静默跳过：Web 端没有状态栏。 */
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
/** 应用主题。choice ∈ system|light|dark；persist=true 时写入 localStorage。 */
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
  /* 推送是更新的事实：无论当前是手选还是跟随系统，都作废在途的原生查询 */
  nativeThemeSeq += 1;
  if (themeChoice !== 'system') return;
  themeSeq += 1; // 同时作废尚未返回的 system 切换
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
  /* 卡 070 · R1：桥就绪后再同步一次（首帧时插件可能还没注册） */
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
  /* 「跟随系统」先问原生：WebView 的 mq 在部分真机上恒暗，不能作为系统外观的唯一真相 */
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
