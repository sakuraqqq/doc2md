/* ui.js —— UI 域（t8 重构：由 index.html 迁移，行为不变）
 * 决策史（保留）：DD-11（输出匹配面 textarea 值）、DD-12（file input hidden 标准设计）、
 * 2026-09-04 A线遗留 bug 修复（live FileList 快照化）、t6 ⑨a（.md+图片 zip 下载，fflate 内联打包）。
 * 依赖：零 DOM 之外的依赖（DOM 元素在此模块顶层查询——bundle 注入 body 尾部，DOM 已就绪）；
 *   仅向 convert.js **注册**一个钩子（注入方向：ui → convert，convert 不反向依赖 DOM 域）。
 */
import { setPreflightHook } from './convert.js';
import { mountPreview } from './markdown-preview.js';
import {
  LIMIT as HISTORY_LIMIT,
  load as historyLoad,
  append as historyAppend,
  remove as historyRemove,
  clear as historyClear,
  setKeep as historySetKeep,
  filterRecords as filterHistoryRecords,
  getState as historyGetState,
  check as historyCheck,
  relTime as historyRelTime,
} from './history-store.js';

export const $ = (sel) => document.querySelector(sel);
const dropzone = $('#dropzone');
const fileInput = $('#fileInput');
const statusEl = $('#status');
const resultsEl = $('#results');
const hintEl = $('#hint');
const mdViewer = $('#mdViewer');
const mdViewerName = $('#mdViewerName');
const mdViewerBody = $('#mdViewerBody');
const mdViewerClose = $('#mdViewerClose');
const mdViewerPreview = $('#mdViewerPreview');
const mdViewerRaw = $('#mdViewerRaw');
const mdViewerExt = $('#mdViewerExt');
const mdViewerCopy = $('#mdViewerCopy');
const mdViewerDownload = $('#mdViewerDownload');
const searchPage = $('#searchPage');
const searchStatus = $('#searchPageStatus');
const pickerTitle = $('#pickerTitle');
const pickBtn = $('#pickBtn');
const resultsPanel = $('#resultsPanel');
const resultsCount = $('#resultsCount');
const selectAllEl = $('#selectAll');
const selectAllBtn = $('#selectAllBtn');
const selectedCountEl = $('#selectedCount');
const batchBar = $('#batchBar');
const batchCount = $('#batchCount');
const batchCopy = $('#batchCopy');
const batchSave = $('#batchSave');
const batchClose = $('#batchClose');
const batchSpacer = $('#batchSpacer');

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
function renderNotice(el, msg, iconName) {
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
const TOAST_MS = 3200; // 2026-10-18（真机反馈）：6s → 3.2s —— 「存完想立刻点底栏，却被浮层挡着看不着」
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

function toastBottomOffset() {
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
function showToast(msg, isError, iconName) {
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
function nativeNotice(msg, isError) {
  setStatus(msg, isError);
  showToast(msg, isError);
}

/* ── 诊断日志（卡 056 · 用户 2026-10-18 校正设计）──────────────────────────────────
 * 「错误报告」= **导出一个日志文件**，不是跳转（跳转只留一个 GitHub Issues 入口就够了）。
 * ⛔ 收集口径（隐私红线）：只收「版本 / 平台 / 事件类型 / 错误文案 / 计数 / 耗时」——
 *    **绝不收文件名、文件内容、路径、设备标识**。文件名常含隐私，连失败的文件名也不进日志。
 * 只存内存环形缓冲（≤200 条，页面关闭即丢）；用户点「错误报告」时才落成一个 .log。 */
const DIAG_MAX = 200;
const diagLog = [];
/** 记一条诊断事件（不落盘、不外发） */
function diag(kind, msg) {
  const t = new Date().toLocaleTimeString('zh-CN', { hour12: false });
  diagLog.push(t + ' ' + kind + (msg ? ' ' + msg : ''));
  if (diagLog.length > DIAG_MAX) diagLog.shift();
}
function diagBoot() {
  const ver = ((document.getElementById('versionText') || {}).textContent || '').replace(/\s+/g, ' ').trim();
  diag('boot', 'version=' + (ver || '?') + ' runtime=' + (isNativeRuntime() ? 'native' : 'web'));
  const ua = String(navigator.userAgent || '');
  diag('env', 'ua=' + (ua.length > 120 ? ua.slice(0, 120) + '…' : ua));
  diag('env', 'viewport=' + window.innerWidth + 'x' + window.innerHeight + ' dpr=' + (window.devicePixelRatio || 1));
}
/** 组装日志文本（导出与断言共用；⛔ 不含文件名/路径/内容） */
export function buildDiagLog() {
  const head = ['doc2md 诊断日志', '生成时间: ' + new Date().toLocaleString('zh-CN', { hour12: false }), '--- 事件 ---'];
  return head.concat(diagLog.length ? diagLog.slice() : ['(无事件记录)']).join('\n') + '\n';
}
/** 导出诊断日志：原生走插件直写 Download/（文件名后缀 .log），浏览器走 <a download> */
export async function exportDiagLog() {
  const text = buildDiagLog();
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  // 文件名用**本地时间**（与日志头一致；此前用 toISOString 落的是 UTC，用户会看到两个时间对不上）
  const stamp = '' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
  const name = 'doc2md-' + stamp + '.log';
  const plugin = nativeSavePlugin();
  if (plugin) {
    const res = await plugin.saveText({ filename: name, text, mime: 'text/plain;charset=utf-8' });
    diag('export', 'native');
    nativeNotice('已导出诊断日志：' + ((res && res.filename) || name));
    return 'native';
  }
  diag('export', 'anchor');
  anchorDownload(new Blob([text], { type: 'text/plain;charset=utf-8' }), name);
  return 'anchor';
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
export function fmtSize(n) {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1024 / 1024).toFixed(2) + ' MB';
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
  if (!btn) return;
  // 卡 081：顶栏图标按钮没有文字可换 —— 换成「✅ 已复制」会把 <svg> 一起抹掉，
  // 所以走图标态反馈：复制图标 → 对勾，约 1.5s 后自动还原（2026-12-03 真机要求）。
  if (!btn.textContent.trim()) {
    flashCopied(btn);
    return;
  }
  const oldNodes = [...btn.childNodes];
  renderNotice(btn, '已复制', 'check');
  setTimeout(() => { btn.replaceChildren(...oldNodes); }, 1500);
}
/** 触发浏览器下载：`<a download>` + blob URL（原先 downloadMd / downloadZip / downloadMdEmbedded
 * 三处各写一遍；卡 010 的 B1 重构抽成单一实现 —— 抽函数、行为逐字不变，≤50 行配额内）。 */
function anchorDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
/* ── 「保存」环节的原生/浏览器分流（卡 010 · 方案 A：Web 侧 feature-detect）────────────────
 * 病：Capacitor WebView 里 `<a download>` **静默无反应**（`com/getcapacitor/**` 无 DownloadListener；
 *     卡 008 的 A4 反证 = `Download/` 里没有任何产品写出的 .md）⇒ APK「装得上、存不了」。
 * 药：Capacitor 原生运行时把已加载插件导出到 `window.Capacitor.Plugins` ⇒ 探测到就用原生
 *     `Doc2mdNative.saveText`（写进 MediaStore.Downloads，用户可见）；探测不到走 `<a download>`。
 * 为什么判断写在 `src/` 里：**行为差异必须可读、可测、可断言**（卡 010 拍板 A + A3）——
 *     藏在原生 JS 注入里 = Web 与 APK 行为不同却不在 `src/` 里 = 两份真相。
 * 为什么探测放**点击时**：同页面对插件的出现/消失都成立，且契约组 Z2 能用桩直接测这条分支。
 * ─────────────────────────────────────────────────────────────────────────────────── */
/** 原生保存插件；不可用返回 null。判据 = 插件对象存在**且 `saveText` 是函数**
 * （"存在即原生"是错口径：插件在但方法缺失时应回落浏览器路径，而不是静默失败） */
function nativePluginObject() {
  const cap = typeof window === 'undefined' ? null : window.Capacitor;
  const plugins = cap && cap.Plugins;
  return (plugins && plugins.Doc2mdNative) || null;
}
export function nativeSavePlugin() {
  const p = nativePluginObject();
  return p && typeof p.saveText === 'function' ? p : null;
}
/** 原生**二进制**写入插件（卡 055）；不可用返回 null。判据 = 分块三方法**都是函数**
 * （「有 saveText 就算能写二进制」是错口径：老 APK 只有文本写入 ⇒ 必须回落「明说 + 指路」）。 */
export function nativeBinaryPlugin() {
  const p = nativePluginObject();
  const usable =
    p &&
    typeof p.beginBinary === 'function' &&
    typeof p.appendBinary === 'function' &&
    typeof p.endBinary === 'function';
  return usable ? p : null;
}
/** 是否跑在**原生壳**里（Capacitor 非 web）—— 「不再静默」的两条分支都以它为前提：
 * 原生壳里 `<a download>` **静默无效**（卡 008 的 A4 反证 + 源码级 `com/getcapacitor/**` 无 DownloadListener），
 * 所以「做不到」时必须**明说**，不许悄悄回落。 */
function isNativeRuntime() {
  const cap = typeof window === 'undefined' ? null : window.Capacitor;
  return Boolean(cap && typeof cap.getPlatform === 'function' && cap.getPlatform() !== 'web');
}
export function isAndroidRuntime() {
  const cap = window.Capacitor;
  return typeof cap?.getPlatform === 'function' && cap.getPlatform() === 'android';
}
/** 原生壳里「做不到」的两句话（卡 011 口径：**任何一次「点了没存下」都必须有一句用户看得见的说明**）。
 * 表驱动 —— 文案集中一处，防静默分支再散落。 */
const NATIVE_LIMIT = {
  noPlugin: '保存失败：本机未加载保存插件，文件未保存',
  /* 卡 055（P1=A）**口径更正**：zip **已经能存**（原生二进制分块写入）⇒ 这句只在「原生壳里没有二进制
   * 写入能力」时出现（老 APK / 插件未注册）。接线后「暂不支持 zip」已是**假话** ⇒ 改成如实说**能力边界**
   * 并指路；卡 011 洞 B 的意图（不静默 + 给替代路径）不变。 */
  zip: '保存失败：本机（APK）未提供 zip 写入能力，请改用「🖼 下载 .md（图片内嵌）」',
};
/* 与 android/.../Doc2mdNativePlugin.java 的 DOWNLOAD_SUBDIR 同源（卡 089 · 拍板 #4） */
const DOWNLOAD_SUBDIR = 'WenZhuanMD';
const DOWNLOAD_DIR_PATH = 'Download/' + DOWNLOAD_SUBDIR;
const DOWNLOAD_DIR_DISPLAY = '下载/' + DOWNLOAD_SUBDIR;
/** 原生壳里「成功」的回话（卡 011 第二轮 A8：**成功也要有回话**，否则用户仍会以为没反应）。
 * 卡 044（A6）：**文案必须写明真实落点** —— 落点已改为 `Download/WenZhuanMD/`（由原生插件建子目录）。 */
const NATIVE_SAVED = '已保存到「' + DOWNLOAD_DIR_DISPLAY + '」：';
/** 保存/下载用的基名：去最后扩展名 + 空兜底（复审 §1.7：.env/.gitignore 等「扩展名即整个名」的文件名
 * replace 后会变空 ⇒ 兜底 'doc2md'）。原先在 saveTextArtifact / downloadZip 各写一遍 ⇒ 卡 011 的 B1 抽成单一实现。 */
function baseName(fileName) {
  return (fileName || 'doc2md').replace(/\.[^.]+$/, '') || 'doc2md';
}
const MARKDOWN_MIME = 'text/markdown;charset=utf-8';

/** 保存**文本**产物（.md）：原生可用走原生，否则 `<a download>`；返回 `'native' | 'anchor'`（供契约断言） */
export async function saveTextArtifact(text, fileName, mime = MARKDOWN_MIME) {
  return persistMarkdown(text, fileName, mime);
}

async function persistMarkdown(text, fileName, mime, row) {
  const base = baseName(fileName);
  const plugin = nativeSavePlugin();
  if (plugin) {
    const res = await plugin.saveText({ filename: base + '.md', text: String(text == null ? '' : text), mime });
    // 使用插件回查的显示名。结果行只在内存保留本次保存的 URI 与显示名。
    const name = (res && res.filename) || base + '.md';
    if (row) row.savedMarkdown = { uri: res?.uri, name };
    diag('save', 'native');
    nativeNotice(NATIVE_SAVED + name);
    // 卡 060 / A3：只记**成功保存**（uri 非空 + bytes>0 + 真实名由 recordHistory 再判一次）。
    // F1：等历史提交完再返回，批量循环因此天然串行（队列兜底）。
    await recordHistory(res, 'md');
    return 'native';
  }
  if (isNativeRuntime()) {
    // 洞 A（卡 011）：原生壳里没有插件 ⇒ 回落 `<a download>` 等于**静默无反应** ⇒ 改为明说（不回落）
    nativeNotice(NATIVE_LIMIT.noPlugin, true);
    return 'blocked';
  }
  diag('save', 'anchor');
  anchorDownload(new Blob([text], { type: mime }), base + '.md');
  return 'anchor';
}
/** 原生保存失败**不静默**（「静默无反应」正是本卡要治的病）⇒ 状态栏报错。
 * A10（第三轮）：原生壳里**同时**弹视口内浮层 —— 失败回话同样不能只留在页面顶部。
 * ⚠️ Web 侧**不加浮层**（本卡要求 Web 零变化；且浏览器路径本来就有自己的反馈）。 */
function reportSaveError(e) {
  const msg = '保存失败：' + (e && e.message ? e.message : e);
  diag('save', 'fail');
  setStatus(msg, true);
  if (isNativeRuntime()) showToast(msg, true);
}
export function downloadMd(text, fileName) {
  return downloadMarkdown(text, fileName);
}
function downloadMarkdown(text, fileName, row) {
  return persistMarkdown(text, fileName, MARKDOWN_MIME, row).catch(reportSaveError);
}
/* ── 卡 044：一次点击「全部保存」（多文件结果） ──────────────────────────────────
 * 范围（卡面写死）：**只覆盖「逐个保存 .md 产物」这条路径** —— 循环复用 `persistMarkdown`；
 *   ⛔ 本入口不新增 zip 能力（zip 另有二进制通道：downloadZip + saveZipNative，卡 055 —— 一处只做一件事）
 *   ⛔ 不碰图片内嵌 / EMBED_MAX_BYTES 那条分支（超限照现状，那是另案）。
 * 为什么复用而不是自己拼：`persistMarkdown` 已把「原生 / 浏览器 / 原生无插件」三个出口都处理过，
 *   本函数只负责「点一次 + 汇总一句」，⛔ 不另造第二套写文件实现（卡面 A4）。
 * 落点文案：原生 =「下载/WenZhuanMD」（与 A6 口径一致）；浏览器 =「浏览器下载目录」
 *   （浏览器把文件交给下载栏管，⛔ 不冒充成有子目录）。 */
export async function saveAllArtifacts(items) {
  const list = items || [];
  let ok = 0;
  let failed = 0;
  for (const it of list) {
    try {
      const how = await persistMarkdown(it.text, it.fileName, MARKDOWN_MIME, it.row);
      if (how === 'blocked') failed += 1;
      else ok += 1;
    } catch {
      failed += 1; // 单件失败不拖累其余（与 R9-1「逐文件隔离」同口径）
    }
  }
  const where = isNativeRuntime() ? DOWNLOAD_DIR_DISPLAY : '浏览器下载目录';
  const note = recordSkipNote;
  recordSkipNote = '';
  const msg = saveSummary(ok, failed, where, note);
  setStatus(msg, failed > 0 || Boolean(note));
  if (isNativeRuntime()) showToast(msg, failed > 0);
  return { ok, failed };
}
/** 转换结果列表状态（卡 058 返工 R2）：行 = 数据模型；选择状态按行 id 清理。 */
const resultRows = [];
let nextRowId = 1;
let openRowMenu = null;
let batchCopyPending = false;
let batchSavePending = false;
const actionSheet = $('#actionSheet');
const actionSheetBackdrop = $('#actionSheetBackdrop');
const actionSheetPanel = $('#actionSheetPanel');
const actionSheetTitle = $('#actionSheetTitle');
const actionSheetList = $('#actionSheetList');
const SHEET_DISMISS_PX = 72;
const SHEET_DISMISS_V = 0.55;
let sheetSettleTimer = null;
let sheetDrag = null;

function clearSheetSettleTimer() {
  if (!sheetSettleTimer) return;
  clearTimeout(sheetSettleTimer);
  sheetSettleTimer = null;
}
function scheduleSheetSettled() {
  clearSheetSettleTimer();
  if (!actionSheet || !actionSheetPanel) return;
  const finish = () => {
    clearSheetSettleTimer();
    if (openRowMenu && actionSheet.classList.contains('open')) actionSheet.classList.add('settled');
  };
  actionSheetPanel.addEventListener('transitionend', (e) => {
    if (e.target === actionSheetPanel && e.propertyName === 'transform') finish();
  }, { once: true });
  sheetSettleTimer = setTimeout(finish, 280);
}
function selectedRows() {
  return resultRows.filter((r) => r.selected);
}
function selectedSuccessRows() {
  return resultRows.filter((r) => r.selected && r.success);
}
function closeRowMenu() {
  if (!openRowMenu) return;
  clearSheetSettleTimer();
  sheetDrag = null;
  if (actionSheet) {
    actionSheet.hidden = true;
    actionSheet.classList.remove('open', 'settled', 'dragging');
  }
  if (actionSheetPanel) actionSheetPanel.style.transform = '';
  if (actionSheetBackdrop) actionSheetBackdrop.style.opacity = '';
  if (actionSheetList) actionSheetList.replaceChildren();
  openRowMenu.btn.setAttribute('aria-expanded', 'false');
  openRowMenu = null;
}
function syncBatchActions() {
  const hasSelectedSuccess = selectedSuccessRows().length > 0;
  batchCopy.disabled = batchCopyPending || !hasSelectedSuccess;
  batchSave.disabled = batchSavePending || !hasSelectedSuccess;
}
function syncBatchBar() {
  const selected = selectedRows();
  selectedCountEl.textContent = String(selected.length);
  batchCount.textContent = String(selected.length);
  const show = selected.length > 0;
  batchBar.hidden = !show;
  syncBatchActions();
  batchSpacer.style.height = show ? batchBar.offsetHeight + 'px' : '0px';
  document.body.classList.toggle('has-batch', show);
}
function syncSelectAll() {
  const visible = resultRows.filter((r) => r.success && !r.el.hidden);
  const selected = visible.filter((r) => r.selected).length;
  const all = visible.length > 0 && selected === visible.length;
  selectAllEl.checked = all;
  selectAllEl.indeterminate = selected > 0 && selected < visible.length;
  selectAllBtn.textContent = all ? '取消全选' : '全选';
}
function renderHighlightedText(el, text, query) {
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

function paintSearchChrome() {
  const searching = showingResultSearch();
  const query = searching ? searchInput.value.trim() : '';
  const folded = query.toLowerCase();
  let visibleCount = 0;
  // 失败行也参与文件名搜索与计数，成功条件只用于全选和批量动作。
  for (const row of resultRows) {
    row.el.hidden = !row.file.name.toLowerCase().includes(folded);
    if (row.nameEl) renderHighlightedText(row.nameEl, row.file.name, query);
    if (!row.el.hidden) visibleCount += 1;
  }
  document.body.classList.toggle('few-results', visibleCount < 2 && !searching);
  resultsEl.hidden = visibleCount === 0;
  if (searching) paintSearchSummary(visibleCount, query);
}

let lastHasResults = false;
let sextantIgniteTimer = 0;
function playSextantIgnite(stage) {
  if (!stage || prefersReducedMotion()) return;
  clearTimeout(sextantIgniteTimer);
  stage.classList.remove('is-igniting');
  stage.getBoundingClientRect();
  stage.classList.add('is-igniting');
  sextantIgniteTimer = setTimeout(() => stage.classList.remove('is-igniting'), 1150);
}
/** 卡 089 · A2/A3：结果态触发页眉「星位刻度盘」一次性点亮动效（空态 .art 留在 body 不迁移） */
function syncOrionStage(hasResults) {
  const entering = hasResults && !lastHasResults;
  lastHasResults = hasResults;
  const stage = document.getElementById('resultsArtStage');
  if (!stage) return;
  if (hasResults) {
    if (entering) playSextantIgnite(stage);
    return;
  }
  clearTimeout(sextantIgniteTimer);
  stage.classList.remove('is-igniting');
}

function updateResultsChrome() {
  /* 结果数量决定「转换页搜索图标」是否出现 */
  paintSearchButton(filesEls());
  const hasResults = resultRows.length > 0;
  resultsPanel.hidden = !hasResults;
  paintSessionResult();
  /* #hint 恒隐藏（元素保留：app.js 仍 import hintEl 并在启动时置 none）。
   * 卡 069 · R5 起首页不再有「上次转换」块 ⇒ 这里也不再按 hasResults 收起任何 sect。 */
  hintEl.style.display = 'none';
  document.body.classList.toggle('has-results', hasResults);
  syncOrionStage(hasResults);
  paintSearchChrome();
  if (pickerTitle) pickerTitle.textContent = hasResults ? '继续添加文档' : '选择文档';
  /* 卡 068 · A3：有结果后主按钮文案与「继续添加」一致（同一颗 primary） */
  if (pickBtn) pickBtn.textContent = hasResults ? '继续添加文档' : '选择文件';
  resultsCount.textContent = '已完成 ' + resultRows.length + ' 个文件';
  syncSelectAll();
  syncBatchBar();
}
function setRowSelected(row, on, defer) {
  row.selected = on;
  row.checkbox.checked = on;
  row.el.classList.toggle('selected', on);
  if (!defer) updateResultsChrome();
}
function toggleAllVisible(on) {
  for (const row of resultRows) {
    if (row.success && !row.el.hidden) setRowSelected(row, on, true);
  }
  updateResultsChrome();
}
function clearSelection() {
  for (const row of resultRows) setRowSelected(row, false, true);
  updateResultsChrome();
}
async function copySelected() {
  const rows = selectedSuccessRows();
  if (!rows.length) return;
  // 多文件规则：按文件名分段合并（===== 文件名 =====），⛔ 不把不同文件混成一段。
  const text = rows.length === 1
    ? rows[0].text
    : rows.map((r) => '===== ' + r.file.name + ' =====\n\n' + r.text).join('\n\n');
  batchCopyPending = true;
  syncBatchActions();
  try {
    await copyText(text, batchCopy);
    setStatus('已复制 ' + rows.length + ' 个文件的内容' + (rows.length > 1 ? '（按文件名分段）' : ''), false, 'check');
  } catch {
    setStatus('复制失败：剪贴板不可用', true);
  } finally {
    batchCopyPending = false;
    syncBatchActions();
  }
}
async function saveSelected() {
  const rows = selectedSuccessRows();
  if (!rows.length) return;
  batchSavePending = true;
  syncBatchActions();
  try {
    await saveAllArtifacts(rows.map((row) => ({ text: row.text, fileName: row.file.name, row })));
  } catch {
    setStatus('批量保存失败', true);
  } finally {
    batchSavePending = false;
    syncBatchActions();
  }
}
/** 一批转换结束（app.js 固定调用一次）：只把最后一行带进视口；不再创建批量卡。 */
function revealResultsTail() {
  const cards = resultsEl.querySelectorAll('.card');
  const card = cards[cards.length - 1];
  if (!card) return;
  const r = card.getBoundingClientRect();
  const vh = window.innerHeight || 0;
  if (r.top >= 0 && r.bottom <= vh) return;
  card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
export function renderBatchSave() {
  revealResultsTail();
  updateResultsChrome();
}
function initResultsControls() {
  fileInput.addEventListener('change', beginResultBatch, true);
  if (typeof window !== 'undefined') window.addEventListener('drop', beginResultBatch, true);
  selectAllEl.addEventListener('change', () => toggleAllVisible(selectAllEl.checked));
  selectAllBtn.addEventListener('click', () => {
    const visible = resultRows.filter((r) => r.success && !r.el.hidden);
    const all = visible.length > 0 && visible.every((r) => r.selected);
    toggleAllVisible(!all);
  });

  batchCopy.addEventListener('click', () => { copySelected().catch(() => {}); });
  batchSave.addEventListener('click', () => { saveSelected().catch(() => {}); });
  batchClose.addEventListener('click', clearSelection);
  initActionSheet();
  document.addEventListener('click', (e) => {
    if (openRowMenu && !e.target.closest('.sheet') && !e.target.closest('.row-menu-btn')) closeRowMenu();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !openRowMenu) return;
    const { btn } = openRowMenu;
    closeRowMenu();
    btn.focus({ preventScroll: true });
  });
}
/* ── 卡 042（`R9-5`）：导出的「缺图」从静默 → 有信号 ────────────────────────────────
 * 病（改前实测）：资产（图片）读取失败时，zip 与内嵌两条路径的 `catch` 都是空的 —— zip 少一张图、
 *   内嵌 md 里留一条**指不到的相对引用**，而界面**零提示**（状态栏还停在「完成：共 6 个文件。」）。
 * 药：收失败项 → **复用既有 warnings 渲染面**（`renderResult` 的 `.warnings` + `⚠ ` 前缀）**+ 状态栏明示**
 *   （卡面 I1 两条都要）⇒ ⛔ 不另造提示机制。
 * ⚠️ 只加「可见性」：失败资产**照旧跳过**、其余照常导出 ⇒ **产物字节不变**（卡面 A5 口径）。
 * ⚠️ 为什么落在卡片内、而不只写状态栏：`#status` 在**文档流顶部**，长页面滚到下面点导出时它远在视口之上
 *   （改前实测：点最后一张卡时 `#status.top = -1579px`）—— 这条病卡 011 的 A10 已踩过一次（只测「DOM 里有」= 没测到人眼）。
 * ⚠️ 为什么用 `[data-asset-fail]` 当锚：同一张卡的**转换期** warnings 由 `renderResult` 写，⛔ 不许被本卡顶掉；
 *   且重复点导出要**改写而非叠加**（幂等）⇒ 用自己的锚，不抢既有 `.warnings`。
 */
const ASSET_FAIL_TEXT = {
  zip: { verb: '打包', tail: '其余图片已照常打包' },
  embed: { verb: '内嵌', tail: '未内嵌的图在 .md 里仍是相对引用（单文件不自包含）' },
};
/** 「导出缺图」提示元素的定位/创建（同一张卡只有一个；重复点导出不叠加）
 *  ⚠️ 位置 = **按钮行【上方】**（与 `renderResult` 的转换期 warnings 同位置）—— 不只是为了整齐：
 *    用户点的是按钮 ⇒ 按钮可见 ⇒ **按钮上方的空间必然可见**（提示不会掉到折叠线以下）。
 *    改后首跑实测：append 到卡片末尾时提示落在**视口下方 8px**（`top=728 > 视口 720`）⇒ 看不见 = 白做。 */
function assetFailSlot(card) {
  const found = card.querySelector('[data-asset-fail]');
  if (found) return found;
  const el = document.createElement('div');
  el.className = 'warnings';
  el.setAttribute('data-asset-fail', '');
  const body = card.querySelector('.card-body');
  const actions = card.querySelector('.card-actions');
  if (body && actions) body.insertBefore(el, actions);
  else (body || card).appendChild(el);
  return el;
}
/** 收失败项 → 卡片内 `.warnings` + 状态栏。⚠️ `failed` 为空时**什么都不做**（无失败不许凭空报警 —— 卡面 A2） */
function reportAssetFailures(btn, failed, mode) {
  const card = btn && btn.closest ? btn.closest('.card') : null;
  const slot = card && card.querySelector('[data-asset-fail]');
  if (!failed.length) {
    if (slot) slot.remove(); // 上次失败过、这次没有 ⇒ 撤掉旧提示（不留陈旧断言）
    return;
  }
  const t = ASSET_FAIL_TEXT[mode] || ASSET_FAIL_TEXT.zip;
  const msg = t.verb + '缺 ' + failed.length + ' 张图：' + failed.join('、') + '；' + t.tail;
  setStatus(msg, true);
  if (card) renderNotice(assetFailSlot(card), msg, 'warn');
}
/* ── 卡 055（P1=A · zip 原生接线）：二进制产物怎么写进原生 Downloads ──────────────────
 * 病：`downloadZip` 在原生壳里只弹「暂不支持」就 return ⇒ 带图文档在 APK 上**拿不到 zip 结果**
 *   （唯一出口是内嵌单文件 .md；图片合计 >20 MB 时那条也走 zip ⇒ **两个出口同时断**）。
 * 药：插件加二进制分块写入（`beginBinary` / `appendBinary` / `endBinary`），这里按 512 KB 切片逐块过桥。
 * ⚠️ 为什么是**分块**而不是整块 base64（由卡 055 的 B2 实测决定）：真机上量的"载荷项"被浮层重绘的
 *   ±10 MB 噪声吞掉（**测不出来**）⇒ 按卡面预登记规则 R3 取**保守侧**：过桥瞬时内存做成常数级
 *   （每块 base64 ≈ 0.68 MB），不随 zip 字节线性放大（整块方案在契约上限 20 MB 时约 5 份副本同时在内存）。
 * ⚠️ 成功回话必须用**插件回报的真实文件名**（MediaStore 重名会改成 `x.zip (1)`）—— 卡 055 的 B3。 */
const ZIP_CHUNK = 512 * 1024;
async function saveZipNative(plugin, bytes, filename) {
  let started = false;
  try {
    await plugin.beginBinary({ filename, mime: 'application/zip' });
    started = true;
    for (let off = 0; off < bytes.length; off += ZIP_CHUNK) {
      await plugin.appendBinary({ data: bytesToB64(bytes.subarray(off, off + ZIP_CHUNK)) });
    }
    const res = await plugin.endBinary({ commit: true });
    started = false; // 已正常收尾 ⇒ 不再回滚
    nativeNotice(NATIVE_SAVED + ((res && res.filename) || filename));
    // 卡 060 / A3：zip 记录在 endBinary commit 之后写（kind=zip；失败不影响文件已保存这一事实）。
    // F1：等历史提交完再返回（批量保存不并发覆盖）。
    await recordHistory(res, 'zip');
    return 'native';
  } catch (e) {
    if (started) {
      try {
        await plugin.endBinary({ commit: false }); // 回滚：不留半截文件（IS_PENDING 行必须删）
      } catch {
        // 回滚自身失败不掩盖主错误 —— 主错误由调用方 reportSaveError 报出
      }
    }
    throw e;
  }
}
/** 构建 zip 字节（.md 在根、图片进 assets/）—— 从 downloadZip 抽出（卡 055 的 B1 重构：
 * 加原生分支后该函数复杂度 11 超 lint 上限；抽出后职责分开：本函数只管**字节**，调用方管**去向**）。
 * ⚠️ `failed` 是**出参**（卡 042）：读取失败的资产名往这里塞，本函数不发任何提示。 */
async function buildZipBytes(text, fileName, assets, failed) {
  const F = window.fflate;
  if (!F) throw new Error('fflate 未加载');
  const base = baseName(fileName);
  const files = {};
  files[base + '.md'] = F.strToU8(text);
  for (const a of assets || []) {
    try {
      files[a.name] = new Uint8Array(await a.blob.arrayBuffer());
    } catch { failed.push(a.name + '（读取失败）'); } // 卡 042：照旧跳过，但**记下来**（不再静默）
  }
  return { z: F.zipSync(files), name: base + '.zip' };
}
// 下载 .md + 抽取图片（zip）：fflate 内联打包，本地生成，零外发（t6 ⑨a）
export async function downloadZip(text, fileName, assets, btn) {
  // 卡 055：原生壳里**能存 zip 了** —— 前提是插件提供二进制分块三方法。
  // 插件在却缺方法（老 APK / 未注册）⇒ 仍按卡 011 的洞 B「明说 + 指路」，⛔ 不静默 return。
  const nativePlugin = isNativeRuntime() ? nativeBinaryPlugin() : null;
  if (isNativeRuntime() && !nativePlugin) {
    nativeNotice(NATIVE_LIMIT.zip, true);
    return;
  }
  const failed = []; // 卡 042：收「读取失败」的资产名（空 = 不报警）
  let out;
  try {
    out = await buildZipBytes(text, fileName, assets, failed);
  } catch {
    const old = btn.textContent;
    btn.textContent = '❌ 打包失败';
    setTimeout(() => { btn.textContent = old; }, 1500);
    return; // 卡 042：「整个打包失败」与「部分资产失败」是两条互斥通道（⛔ 别把整包失败也报成缺图）
  }
  if (nativePlugin) {
    try {
      // B5②：写入失败必须**明说**（⛔ 不静默、⛔ 不显示"成功"）⇒ 与文本路径共用 reportSaveError
      await saveZipNative(nativePlugin, out.z, out.name);
    } catch (e) {
      reportSaveError(e);
      return;
    }
  } else {
    anchorDownload(new Blob([out.z], { type: 'application/zip' }), out.name);
  }
  reportAssetFailures(btn, failed, 'zip');
}
// 方案 A（2026-09-07 拍板）：单文件 .md 导出——assets 图片转 data URL 内嵌（自包含单文件）；
// 引用替换：](assets/<name>) → ](data:<mime>;base64,…)（本地生成，零外发；预览区不内嵌——预览与导出分离）
// 2026-09-08 拍板（第六轮审查 §2.4）：① 单遍替换（原实现每图两次 split/join 全串拷贝 = O(n²)）；
// ② 内嵌上限 20MB——assets 总字节超限时不再内嵌，自动改用 zip 下载（见 downloadMdEmbedded）。
const EMBED_MAX_BYTES = 20 * 1024 * 1024;
let embedMaxBytes = EMBED_MAX_BYTES; // 测试/调试可调（window.__doc2md.embedMaxBytes）
export function getEmbedMaxBytes() { return embedMaxBytes; }
export function setEmbedMaxBytes(n) { embedMaxBytes = Number(n) || 0; }
function bytesToB64(bytes) {
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + CH, bytes.length)));
  }
  return btoa(s);
}
// 与 html2md 的 escUrl 同口径（K4a/K4b 契约）：src 中的 () 与空白在 md 里被 %28/%29/%20 转义——
// docxSafeBase 已把空白换 '-',但 () 保留（如「report (final).docx」→ assets/report-(final)-1.png），
// 替换时同时覆盖原始与转义两种形态，保证 `](assets/` 引用全部被内嵌
function escAssetName(n) {
  return String(n).replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/\s/g, '%20');
}
/** assets 总字节（上限判定只看原图字节——不先构造 base64 再放弃，避免内存放大） */
function assetsTotalBytes(assets) {
  let total = 0;
  for (const a of assets || []) if (a && a.blob) total += a.blob.size || 0;
  return total;
}
/** 引用表：原始名 / escUrl 转义名 → data URL（单遍替换用 Map 查询）
 *  ⚠️ `failed` 是**出参**（卡 042）：读取失败 / 内容为空的资产名往这里塞，由调用方决定怎么说（⛔ 本函数不发提示） */
async function buildEmbedMap(assets, failed) {
  const map = new Map();
  for (const a of assets || []) {
    if (!a || !a.blob) continue;
    let bytes;
    try { bytes = new Uint8Array(await a.blob.arrayBuffer()); }
    catch { failed.push(a.name + '（读取失败）'); continue; } // 卡 042：照旧跳过，但**记下来**（不再静默）
    if (bytes.length === 0) { failed.push(a.name + '（内容为空）'); continue; }
    const dataUrl = 'data:' + (a.type || 'image/png') + ';base64,' + bytesToB64(bytes);
    map.set(a.name, dataUrl);
    map.set(escAssetName(a.name), dataUrl);
  }
  return map;
}
/** 单遍替换：](target) 命中引用表才替换，未命中原样保留（标题/外链等不受影响） */
function embedImagesIntoMd(md, map) {
  return String(md == null ? '' : md).replace(/\]\(([^)]+)\)/g, (m, target) => {
    const dataUrl = map.get(target);
    return dataUrl ? '](' + dataUrl + ')' : m;
  });
}
export async function downloadMdEmbedded(text, fileName, assets, btn) {
  return downloadEmbeddedMarkdown(text, fileName, assets, btn);
}
async function downloadEmbeddedMarkdown(text, fileName, assets, btn, row) {
  const total = assetsTotalBytes(assets);
  if (total > embedMaxBytes) {
    setStatus('图片共 ' + fmtSize(total) + '，超过内嵌上限 ' + fmtSize(embedMaxBytes) + '，已自动改用 zip 下载（.md + 图片）');
    await downloadZip(text, fileName, assets, btn);
    return;
  }
  const failed = []; // 卡 042：收「读取失败 / 内容为空」的资产名（空 = 不报警）
  let md;
  try {
    md = embedImagesIntoMd(text, await buildEmbedMap(assets, failed));
  } catch {
    const old = btn.textContent;
    btn.textContent = '❌ 内嵌失败';
    setTimeout(() => { btn.textContent = old; }, 1500);
    return;
  }
  // 卡 042：先报「缺图」**再**落盘 —— `#status` 是共享的单通道，⛔ 不许把既有的「保存失败」顶掉
  reportAssetFailures(btn, failed, 'embed');
  // 文本路径：原生可用走原生（APK），否则 <a download>（浏览器）——保存失败由 reportSaveError 显式暴露
  await downloadMarkdown(md, fileName, row);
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
/** 全屏 Markdown 查看器（卡 058 返工）：卡片只留「查看」，点开才渲染；原始态是只读 textarea。
 *  ⚠️ 不做可写编辑：用户要的「编辑版本」= 最原始的、没渲染的 markdown；复制/下载仍走完整原文。 */
let viewerState = null;
let viewerTrigger = null;

/** 卡 059 / A6：失败态也必须有可见内容（主区域非空白）——错误文案进查看器，不只留在状态栏。 */
function renderViewerError(msg) {
  mdViewerBody.innerHTML = '';
  const box = document.createElement('div');
  box.className = 'md-preview md-preview-error';
  box.textContent = msg;
  mdViewerBody.appendChild(box);
  mdViewerBody.dataset.mode = 'error';
}
function renderViewerPreview() {
  const box = document.createElement('div');
  box.className = 'md-preview';
  try {
    mountPreview(box, viewerState.text);
  } catch (e) {
    box.className = 'md-preview md-preview-error';
    box.textContent = '预览渲染失败：' + (e && e.message ? e.message : '未知错误');
  }
  mdViewerBody.appendChild(box);
}
function renderViewerRaw() {
  if (viewerState.truncated) {
    // A8b（卡 059 第三轮）：>4 Mi 字符时 raw 态不得拿截断文本冒充全文 —— 显式说明 + 指向下载。
    const box = document.createElement('div');
    box.className = 'md-preview md-preview-error';
    box.textContent = '全文未加载（文件过大）—— 请用「下载原文」导出完整文件（复制仅支持 ≤1 MiB）。';
    mdViewerBody.appendChild(box);
    return;
  }
  const ta = document.createElement('textarea');
  ta.className = 'md md-viewer-raw';
  ta.readOnly = true;
  // 卡 059 / A7：外部打开的原文必须可供「复制/下载」逐字取全 —— fullText 时不做 1 MB 预览截断。
  ta.value = viewerState.fullText ? viewerState.text : truncatePreview(viewerState.text);
  mdViewerBody.appendChild(ta);
}
function syncViewerModeButtons(mode) {
  for (const [value, button] of [['preview', mdViewerPreview], ['raw', mdViewerRaw]]) {
    if (!button) continue;
    button.disabled = mode === 'error';
    button.setAttribute('aria-pressed', String(mode === value));
  }
}
function renderViewerMode(mode) {
  if (!viewerState || !mdViewerBody) return;
  syncViewerModeButtons(viewerState.error ? 'error' : mode);
  if (viewerState.error) {
    renderViewerError(viewerState.error);
    return;
  }
  mdViewerBody.innerHTML = '';
  if (mode === 'preview') renderViewerPreview();
  else renderViewerRaw();
  mdViewerBody.dataset.mode = mode;
}

/* 复制成功的图标态反馈：复制图标 → 对勾（.is-copied 由 CSS 切换图标 + 高亮），1.5s 自动还原。
 * 只作用于图标按钮；文字按钮仍走「✅ 已复制」文案替换（既有行为不变）。 */
const COPY_FLASH_MS = 1500;
const copyFlashTimers = new WeakMap();
function flashCopied(btn) {
  if (!btn) return;
  btn.classList.add('is-copied');
  clearTimeout(copyFlashTimers.get(btn));
  copyFlashTimers.set(btn, setTimeout(() => btn.classList.remove('is-copied'), COPY_FLASH_MS));
}
function clearCopiedFlash(btn) {
  if (!btn) return;
  clearTimeout(copyFlashTimers.get(btn));
  btn.classList.remove('is-copied');
}

/* 卡 081 · 三入口的按钮集合（2026-12-03 用户口径）：
 *   · 转换 Tab 进预览 ⇒ 复制 + 下载（下载的是本次转换出的 Markdown，不是源文件）
 *   · 文件 Tab 进预览 ⇒ 只复制（文件本来就在手机公共文件夹里，再给「下载」是重复动作）
 *   · 外部「打开方式」进预览 ⇒ 复制 + 下载（复制/保存的是**源文件原文**，走原生 pending 通道） */
const VIEWER_ACTIONS = {
  convert: { copy: true, download: true, copyLabel: '复制 Markdown', downloadLabel: '下载 Markdown' },
  files: { copy: true, download: false, copyLabel: '复制原文', downloadLabel: '下载原文' },
  external: { copy: true, download: true, copyLabel: '复制原文', downloadLabel: '下载原文' },
};
function viewerActionsFor(entry) {
  return VIEWER_ACTIONS[entry] || VIEWER_ACTIONS.external;
}
function applyViewerActions(entry) {
  const actions = viewerActionsFor(entry);
  // 容器只在「一个都不显示」时隐藏；单按钮入口（文件 Tab）仍保留容器
  if (mdViewerExt) mdViewerExt.hidden = !(actions.copy || actions.download);
  if (mdViewerCopy) {
    mdViewerCopy.hidden = !actions.copy;
    mdViewerCopy.setAttribute('aria-label', actions.copyLabel);
    mdViewerCopy.title = actions.copyLabel;
  }
  if (mdViewerDownload) {
    mdViewerDownload.hidden = !actions.download;
    mdViewerDownload.setAttribute('aria-label', actions.downloadLabel);
    mdViewerDownload.title = actions.downloadLabel;
  }
}
/** 转换结果的下载名：源文件扩展名换成 .md（文档→Markdown 才是这次预览的内容）。 */
function markdownNameOf(name) {
  const base = String(name || 'document');
  const dot = base.lastIndexOf('.');
  return (dot > 0 ? base.slice(0, dot) : base) + '.md';
}
function resetViewerStatus(error) {
  const viewerStatus = document.getElementById('mdViewerStatus');
  if (!viewerStatus) return;
  viewerStatus.textContent = error || '';
  viewerStatus.className = 'md-viewer-status' + (error ? ' error' : '');
}
function openMarkdownViewer(state, trigger) {
  if (!mdViewer) return;
  viewerState = state;
  viewerState.entry = state.entry || (state.external ? 'external' : 'convert');
  viewerTrigger = trigger || document.activeElement;
  if (mdViewerName) mdViewerName.textContent = state.fileName;
  resetViewerStatus(state.error);
  applyViewerActions(viewerState.entry);
  mdViewer.hidden = false;
  searchPage.inert = true;
  document.body.classList.add('md-viewer-open');
  renderViewerMode(state.defaultMode || 'preview');
  if (mdViewerClose) mdViewerClose.focus();
}

function restoreViewerFocus() {
  if (viewerTrigger?.isConnected) {
    viewerTrigger.focus();
    return;
  }
  if (searchPage.hidden) return;
  const recordId = viewerTrigger?.closest('.file-row')?.dataset.id;
  const target = recordId && searchRecordButton(recordId);
  (target || searchInput).focus({ preventScroll: true });
}

function closeMarkdownViewer() {
  if (!mdViewer) return;
  mdViewer.hidden = true;
  searchPage.inert = false;
  document.body.classList.remove('md-viewer-open');
  if (mdViewerExt) mdViewerExt.hidden = true;
  if (mdViewerCopy) { mdViewerCopy.hidden = true; clearCopiedFlash(mdViewerCopy); }
  if (mdViewerDownload) mdViewerDownload.hidden = true;
  viewerState = null;
  restoreViewerFocus();
  viewerTrigger = null;
}

/* 卡 059（B018 / A7.6-A7）：系统「打开方式」把文件交给我们 → 直接进查看器。
 * 口径：.md / .markdown 默认渲染态；text/plain（且扩展名不是 .md）默认原文态（A8）；
 *       「复制/下载原文」用未归一化的 raw（A7 要求 sha256 == 源文件），textarea 用 CRLF 归一后的 text（A8）。 */
const EXTERNAL_ERROR_TEXT = {
  no_access: '无法读取该文件（文件管理器未授予读取权限）',
  empty: '文件内容为空（0 字节）',
  binary: '这不是文本文件，暂不支持打开',
  too_large: '文件超过 50 MB 上限，暂不支持打开',
  read_failed: '读取文件失败，请重试',
};
// 卡 059 退回（拍板 P1，2026-10-22）：接受平台归一 —— `\r\n`、单独 `\r`、`\n` 三者等价；
// 只动行尾，其余字符（含 BOM）一律不变。⛔ 不要在这里 trim / 去 BOM。
export function normalizeExternalText(text) {
  return String(text == null ? '' : text).replace(/\r\n?/g, '\n');
}
function looksLikeMarkdown(name) {
  return /\.(md|markdown)$/i.test(String(name || ''));
}
/** 复制/下载「原文」：浏览器走 <a download>，原生壳走 saveText（壳里 <a download> 静默无效，卡 008）。 */
function saveExternalText(name, text) {
  const plugin = nativeSavePlugin();
  if (plugin) {
    plugin
      .saveText({ filename: name, text: text, mime: 'text/plain;charset=utf-8' })
      .then((res) => nativeNotice(NATIVE_SAVED + ((res && res.filename) || name)))
      .catch((e) => setStatus('保存失败：' + (e && e.message ? e.message : e), true));
    return;
  }
  anchorDownload(new Blob([text], { type: 'text/plain;charset=utf-8' }), name);
}
/** 外部打开的入口（原生调用与 window.__doc2md.openExternal 测试缝共用）。 */
const MAX_PREVIEW_CHARS = 4 * 1024 * 1024;
let lastExternalSeq = 0;

/** F19：generation —— 旧请求的迟到回包不得覆盖新请求（原生侧也有 generation，JS 侧再兜一层）。 */
function acceptExternalSeq(p) {
  if (typeof p.seq !== 'number') return true;
  if (p.seq < lastExternalSeq) return false;
  lastExternalSeq = Math.max(lastExternalSeq, p.seq);
  return true;
}
/** A7a：预览硬限 4 Mi 字符（原生已裁；这里再兜一层，防测试缝/旧壳传全长）。 */
function capPreviewText(text) {
  if (text.length <= MAX_PREVIEW_CHARS) return text;
  const preview = text.slice(0, MAX_PREVIEW_CHARS);
  const c = preview.charCodeAt(preview.length - 1);
  if (c >= 0xd800 && c <= 0xdbff) return preview.slice(0, -1);
  return preview;
}
function showExternalError(name, code) {
  const msg = EXTERNAL_ERROR_TEXT[code] || '无法打开该文件';
  setStatus(msg, true);
  openMarkdownViewer({ fileName: name, text: '', external: true, error: msg }, null);
  return { ok: false, error: String(code) };
}
function presentExternal(name, raw, preview, truncated, mime, size, sizeKnown) {
  const plain = !looksLikeMarkdown(name) && (mime === 'text/plain' || mime === '');
  const mode = plain ? 'raw' : 'preview';
  openMarkdownViewer(
    { fileName: name, text: preview, raw: truncated ? null : raw, truncated: truncated,
      size: typeof size === 'number' ? size : null, sizeKnown: sizeKnown === true,
      external: true, fullText: !truncated, defaultMode: mode },
    null
  );
  // Z9-16 / R1：debug 壳把「查看器实际状态」落到 race 日志（浏览器无此插件 ⇒ 跳过）。
  const plugin = nativePluginObject();
  if (plugin && typeof plugin.raceViewerState === 'function') {
    plugin.raceViewerState({ name: name, mode: mode, truncated: truncated }).catch(() => {});
  }
  return mode;
}
export function openExternalDocument(payload) {
  const p = payload || {};
  if (!acceptExternalSeq(p)) return { ok: false, stale: true };
  const name = String(p.name || 'opened.md');
  if (p.error) return showExternalError(name, p.error);
  const raw = String(p.text == null ? '' : p.text);
  const text = normalizeExternalText(raw);
  const over = text.length > MAX_PREVIEW_CHARS;
  const truncated = p.truncated === true || over;
  const preview = over ? capPreviewText(text) : text;
  const mode = presentExternal(name, raw, preview, truncated, String(p.mime || ''), p.size, p.sizeKnown);
  setStatus(truncated ? '已打开（大文件：仅预览前 4 Mi 字符）：' + name : '已打开：' + name);
  return { ok: true, mode: mode, truncated: truncated };
}

function showResultError(row, copyFailed = false) {
  const dialog = $('#resultErrorDialog');
  if (dialog.open) return;
  $('#resultErrorFile').textContent = row.file.name;
  $('#resultErrorText').textContent = row.result.error;
  $('#resultErrorCopyHint').hidden = !copyFailed;
  row.menuBtn.focus({ preventScroll: true });
  dialog.showModal();
}

async function copyResultError(row) {
  row.menuBtn.focus({ preventScroll: true });
  try {
    await copyText(row.result.error);
    showToast('已复制错误', false);
  } catch {
    if (row.el.isConnected) showResultError(row, true);
  }
}

function removeResultRow(row) {
  const index = resultRows.indexOf(row);
  if (index === -1) return;
  resultRows.splice(index, 1);
  row.el.remove();
  updateResultsChrome();
  const next = resultRows.slice(index).find((item) => !item.el.hidden) ||
    resultRows.findLast((item) => !item.el.hidden);
  (next?.menuBtn || pickBtn).focus({ preventScroll: true });
}

function reportMarkdownAction(res, verb, name) {
  if (res?.ok === true) {
    const opened = verb === '分享' ? '已打开分享' : '已打开外部应用选择器';
    setStatus(opened + '：' + name);
    return;
  }
  const message = res?.error === 'no_app'
    ? '没有可用的应用' + verb + '此文件'
    : verb + '失败，请重新下载 .md 后再试';
  nativeNotice(message, true);
}

async function actOnSavedMarkdown(row, action) {
  const sharing = action === 'share';
  const verb = sharing ? '分享' : '打开';
  const saved = row.savedMarkdown;
  if (!saved) {
    nativeNotice('请先下载 .md，再' + verb, true);
    return;
  }
  const { uri, name } = saved;
  if (typeof uri !== 'string' || !uri.startsWith('content://')) {
    nativeNotice('当前系统无法' + verb + '此文件，请在「' + DOWNLOAD_DIR_DISPLAY + '」中找到文件后操作', true);
    return;
  }
  const plugin = nativePluginObject();
  if (typeof plugin?.[action] !== 'function') {
    nativeNotice('此版本暂不支持系统' + verb + '，请在「' + DOWNLOAD_DIR_DISPLAY + '」中操作', true);
    return;
  }
  const mime = sharing ? shareMimeOf({ kind: 'md' }) : 'text/markdown';
  let res;
  try {
    res = await plugin[action]({ uri, mime, name });
  } catch {
    res = null;
  }
  reportMarkdownAction(res, verb, name);
}

/** 结果行共用菜单项（卡 090 迁入全局单例 #actionSheet，数据与文案零改动）。 */
function buildRowMenuItems(row) {
  const nodes = [];
  const add = (label, fn, cls) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'menuitem');
    if (cls) btn.className = cls;
    btn.textContent = label;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      closeRowMenu();
      fn(btn);
    });
    nodes.push(btn);
  };
  const addSep = () => {
    const sep = document.createElement('div');
    sep.className = 'sheet-sep';
    sep.setAttribute('role', 'separator');
    nodes.push(sep);
  };
  if (row.success) {
    add('查看 Markdown', () => openMarkdownViewer({ fileName: row.file.name, text: row.text, entry: 'convert' }, row.menuBtn));
    add('复制 Markdown', (btn) => {
      copyText(row.text, btn)
        .then(() => {
          setStatus('已复制：' + row.file.name, false, 'check');
          showToast('已复制：' + row.file.name, false, 'check');
        })
        .catch(() => {
          setStatus('复制失败：剪贴板不可用', true);
          showToast('复制失败：剪贴板不可用', true);
        });
    });
    addSep();
    const assets = row.result.meta.assets || [];
    if (assets.length) add('下载 .md + 图片（zip）', (btn) => { downloadZip(row.text, row.file.name, assets, btn); });
    add(assets.length ? '下载 .md（图片内嵌）' : '下载 .md', (btn) => {
      if (assets.length) downloadEmbeddedMarkdown(row.text, row.file.name, assets, btn, row);
      else downloadMarkdown(row.text, row.file.name, row);
    });
    if (isAndroidRuntime()) {
      add('分享 .md', () => actOnSavedMarkdown(row, 'share'));
      add('用其他 App 打开', () => actOnSavedMarkdown(row, 'open'));
    }
  } else {
    add('查看错误', () => showResultError(row));
    add('复制错误', () => { copyResultError(row); });
  }
  addSep();
  add('移除', () => removeResultRow(row), 'sheet-danger');
  return nodes;
}
function onSheetTouchStart(e) {
  if (!openRowMenu || e.touches.length !== 1 || !actionSheetPanel) return;
  if (actionSheetPanel.scrollTop > 0) return;
  const t = e.touches[0];
  sheetDrag = { id: t.identifier, y0: t.clientY, dy: 0, t0: performance.now(), active: false };
}
function applySheetDragOffset(dy) {
  sheetDrag.active = true;
  sheetDrag.dy = dy;
  actionSheet.classList.remove('settled');
  actionSheet.classList.add('dragging');
  actionSheetPanel.style.transform = 'translateY(' + dy + 'px)';
  if (actionSheetBackdrop) actionSheetBackdrop.style.opacity = String(Math.max(0.15, 1 - dy / 320));
}
function onSheetTouchMove(e) {
  if (!sheetDrag || !openRowMenu) return;
  const t = [...e.touches].find((p) => p.identifier === sheetDrag.id);
  if (!t) return;
  const dy = t.clientY - sheetDrag.y0;
  if (dy <= 0) {
    if (sheetDrag.active) {
      sheetDrag.dy = 0;
      actionSheetPanel.style.transform = 'translateY(0)';
    }
    return;
  }
  if (dy > 6 || sheetDrag.active) applySheetDragOffset(dy);
}
function onSheetTouchEnd() {
  const d = sheetDrag;
  sheetDrag = null;
  if (!d || !d.active || !openRowMenu || !actionSheet || !actionSheetPanel) return;
  actionSheet.classList.remove('dragging');
  const vy = d.dy / Math.max(1, performance.now() - d.t0);
  if (d.dy >= SHEET_DISMISS_PX || (vy >= SHEET_DISMISS_V && d.dy > 24)) {
    const { btn } = openRowMenu;
    closeRowMenu();
    btn.focus({ preventScroll: true });
    return;
  }
  actionSheetPanel.style.transform = '';
  if (actionSheetBackdrop) actionSheetBackdrop.style.opacity = '';
  scheduleSheetSettled();
}
function initActionSheet() {
  if (!actionSheet || !actionSheetPanel || !actionSheetBackdrop) return;
  actionSheetBackdrop.addEventListener('click', () => {
    if (!openRowMenu) return;
    const { btn } = openRowMenu;
    closeRowMenu();
    btn.focus({ preventScroll: true });
  });
  actionSheetPanel.addEventListener('touchstart', onSheetTouchStart, { passive: true });
  actionSheetPanel.addEventListener('touchmove', onSheetTouchMove, { passive: true });
  actionSheetPanel.addEventListener('touchend', onSheetTouchEnd, { passive: true });
  actionSheetPanel.addEventListener('touchcancel', onSheetTouchEnd, { passive: true });
}
function toggleRowMenu(row) {
  if (!actionSheet || !actionSheetPanel || !actionSheetList) return;
  if (openRowMenu && openRowMenu.row === row) {
    const { btn } = openRowMenu;
    closeRowMenu();
    btn.focus({ preventScroll: true });
    return;
  }
  closeRowMenu();
  if (actionSheetTitle) actionSheetTitle.textContent = row.file.name;
  actionSheetList.replaceChildren(...buildRowMenuItems(row));
  actionSheetPanel.style.transform = '';
  if (actionSheetBackdrop) actionSheetBackdrop.style.opacity = '';
  actionSheet.classList.remove('open', 'settled', 'dragging');
  actionSheet.hidden = false;
  row.menuBtn.setAttribute('aria-expanded', 'true');
  openRowMenu = { row: row, menu: actionSheet, btn: row.menuBtn };
  if (prefersReducedMotion()) {
    actionSheet.classList.add('open', 'settled');
  } else {
    actionSheetPanel.getBoundingClientRect();
    actionSheet.classList.add('open');
    scheduleSheetSettled();
  }
  const first = actionSheetList.querySelector('button');
  if (first) first.focus({ preventScroll: true });
}
function durationText(ms) {
  const n = Number(ms) || 0;
  if (n <= 0) return '';
  if (n < 100) return n + ' ms';
  return (n / 1000).toFixed(1) + ' s';
}
/* 卡 068 · A3：结果行第二行 = 类型 · 大小 · 真实耗时（≥100ms 用秒；<100ms 保留毫秒更可读） */
function metaText(file, result) {
  const meta = (result && result.meta) || {};
  const type = meta.type ? String(meta.type).toUpperCase() : '未知';
  const parts = [type, fmtSize(file.size)];
  const dur = durationText(meta.elapsedMs);
  if (dur) parts.push(dur);
  return parts.join(' · ');
}
function makeEl(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}
function appendRowNotice(parent, cls, msg) {
  const node = makeEl('div', cls);
  renderNotice(node, msg, 'warn');
  parent.appendChild(node);
}
function makeRowPreviewBtn(row) {
  const preview = makeEl('button', 'row-preview', '预览 ›');
  preview.type = 'button';
  preview.addEventListener('click', (e) => {
    e.stopPropagation();
    openMarkdownViewer({ fileName: row.file.name, text: row.text, entry: 'convert' }, preview);
  });
  return preview;
}
function makeRowHead(row) {
  const head = makeEl('div', 'card-head');
  const checkbox = makeEl('input', 'row-select');
  checkbox.type = 'checkbox';
  checkbox.setAttribute('aria-label', '选择 ' + row.file.name);
  row.checkbox = checkbox;
  const name = makeEl('span', 'name', row.file.name);
  name.title = row.file.name;
  row.nameEl = name;
  const subline = makeEl('div', 'row-subline');
  subline.appendChild(makeEl('span', 'meta', metaText(row.file, row.result)));
  if (row.success) subline.appendChild(makeRowPreviewBtn(row));
  head.append(checkbox, name, subline);
  return head;
}
function makeRowBody(row) {
  const body = makeEl('div', 'card-body result-row-body');
  if (row.success) {
    const ta = makeEl('textarea', 'md');
    ta.readOnly = true;
    ta.value = truncatePreview(row.text);
    ta.hidden = true;
    ta.setAttribute('aria-hidden', 'true');
    body.appendChild(ta);
  } else {
    /* 卡 089 · A6：失败卡展开第三行（暗红描边/红字，复用线性 SVG 警告图标，不含成功文案） */
    appendRowNotice(body, 'warnings row-error', row.result.error);
  }
  if (row.result.meta.warnings && row.result.meta.warnings.length) {
    appendRowNotice(body, 'warnings', row.result.meta.warnings.join('；'));
  }
  return body;
}
function wireResultRow(row, card, head) {
  const menuBtn = document.createElement('button');
  menuBtn.type = 'button';
  menuBtn.className = 'row-menu-btn';
  menuBtn.textContent = '⋮';
  menuBtn.setAttribute('aria-haspopup', 'dialog');
  menuBtn.setAttribute('aria-expanded', 'false');
  menuBtn.setAttribute('aria-controls', 'actionSheet');
  menuBtn.setAttribute('aria-label', '更多操作：' + row.file.name);
  menuBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleRowMenu(row); });
  head.appendChild(menuBtn);
  row.menuBtn = menuBtn;
  if (!row.success) return;
  card.addEventListener('click', (e) => {
    if (e.target.closest('button,input,textarea')) return;
    openMarkdownViewer({ fileName: row.file.name, text: row.text, entry: 'convert' }, card);
  });
}
/* ── 卡 070 · R5：列表错峰入场 ─────────────────────────────────────────────
 * 相邻 30ms、封顶 150ms；每行延迟按「本批起点」折算，整批最晚 400ms 收尾。
 * 只给新行加类（按 id 去重）；文件行按记录 id 只播一次，再次进页不重播（防卡片闪）。 */
const ROW_ENTER_MS = 240;
const ROW_STAGGER_MS = 30;
const ROW_STAGGER_CAP = 150;
/* 卡面整批 ≤400ms；预算留 20ms 给插入/首帧调度，实测「首行插入→末行结束」也能压进 400 */
const ROW_ENTER_BUDGET_MS = 380;
const resultEnterByFile = new WeakMap();
function makeResultEnterBatch(count) {
  return { start: performance.now(), budget: ROW_ENTER_BUDGET_MS, count, rows: [] };
}
/** 在入口快照 File 身份：异步结果交错时仍使用各自批次的起点与行序号。 */
function beginResultBatch(e) {
  const list = e.type === 'drop' ? e.dataTransfer && e.dataTransfer.files : fileInput.files;
  const files = Array.from(list || []);
  const batch = makeResultEnterBatch(files.length);
  files.forEach((file, index) => resultEnterByFile.set(file, { index, batch }));
}
function nextResultEnter(file) {
  const enter = resultEnterByFile.get(file);
  resultEnterByFile.delete(file);
  return enter || { index: 0, batch: makeResultEnterBatch(1) };
}
/** 冲刷样式并共用同一时间原点，避免 CSS 等到后续绘制才开始计时。 */
function syncResultEnterClock(rows) {
  const start = performance.now();
  for (const row of rows) {
    for (const animation of row.el.getAnimations()) {
      if (animation.animationName === 'rowIn') animation.startTime = start;
    }
  }
}
/** 卡 087 · A6：每完成一份即插卡，确保「已完成数」与可见结果卡数同源（不再等整批备齐才插）。 */
function queueResultEnter(el, enter) {
  const { batch, index } = enter;
  markRowEnter(el, index, batch);
  resultsEl.appendChild(el);
  syncResultEnterClock([{ el, index }]);
}
function markRowEnter(el, index, batch) {
  if (prefersReducedMotion()) return;
  const elapsed = performance.now() - batch.start;
  const delay = Math.max(0, Math.min(index * ROW_STAGGER_MS, ROW_STAGGER_CAP) - elapsed);
  const remaining = batch.budget - elapsed - delay;
  /* 本批剩余窗口不够一帧可感知的动画：直接出现，不把尾巴拖过整批上限 */
  if (remaining < 60) return;
  const duration = Math.min(ROW_ENTER_MS, remaining);
  el.classList.add('row-enter');
  el.style.animationDelay = delay + 'ms';
  el.style.animationDuration = duration + 'ms';
  /* 动画结束即摘类：opacity 动画的残留会让行成为层叠上下文，把行菜单压在固定 CTA 之下 */
  const done = () => {
    el.classList.remove('row-enter');
    el.style.removeProperty('animation-delay');
    el.style.removeProperty('animation-duration');
  };
  el.addEventListener('animationend', done, { once: true });
  setTimeout(done, delay + duration + 200);
}
function createResultRow(file, result) {
  const success = !result.error;
  let text = '';
  if (success) text = String(result.markdown == null ? '' : result.markdown);
  const card = document.createElement('div');
  card.className = 'card result-row' + (success ? '' : ' failed');
  const row = {
    id: nextRowId++,
    file: file,
    result: result,
    text: text,
    success: success,
    selected: false,
    checkbox: null,
    el: card,
    menu: null,
    menuBtn: null,
  };
  const head = makeRowHead(row);
  const body = makeRowBody(row);
  card.appendChild(head);
  card.appendChild(body);
  wireResultRow(row, card, head);
  row.checkbox.addEventListener('click', (e) => e.stopPropagation());
  row.checkbox.addEventListener('change', () => setRowSelected(row, row.checkbox.checked));
  resultRows.push(row);
  const enter = nextResultEnter(file);
  queueResultEnter(card, enter);
  return row;
}
/** 记一条转换结果：只记类型/成败/耗时 —— ⛔ 不记文件名（隐私） */
function diagConvert(result) {
  const type = result.meta.type || '?';
  diag('convert', (result.error ? 'fail' : 'ok') + ' type=' + type + ' ms=' + (result.meta.elapsedMs || 0));
}
export function renderResult(file, result) {
  createResultRow(file, result);
  updateResultsChrome();
  diagConvert(result);
  // ⚠️ 这里不滚（2026-10-18 真机反馈：多选时每完成一个就滚一次）—— 批次结束由 renderBatchSave 定位一次。
}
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
const navEl = document.querySelector('.navbar');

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
  const done = () => clearMarkerSettling(marker);
  marker.addEventListener('transitionend', done, { once: true });
  markerSettleTimer = setTimeout(done, 280);
}
function prepareMarkerTransition(marker, instant, settling) {
  if (instant) {
    clearMarkerSettling(marker);
    marker.classList.add('instant');
    marker.getBoundingClientRect(); // 冲刷样式：本帧就落在新位置，不播过渡
    return;
  }
  if (settling) startMarkerSettling(marker);
  else clearMarkerSettling(marker);
}
/** 卡 068 · A5：单枚胶囊横移 —— 宽度与位移按当前 Tab 实测（不依赖固定等分）。
 *  卡 070 · R3：拖拽期由 swipe 代码直接写 transform（.dragging 关过渡）。
 *  卡 090 · A5（B118）：滑动松手临时挂 .settling（无过冲），保留点击切 Tab 原有弹簧曲线不动。 */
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
/** 在**任何布局改动之前**快照：rect + display。 */
function snapshotPanel(panel) {
  const r = panel.getBoundingClientRect();
  return { top: r.top, left: r.left, width: r.width, height: r.height, display: getComputedStyle(panel).display };
}
/** 当前实际不透明度（退场从这一帧起播，不能再恒从 1 起 —— 快切会跳亮）。 */
function panelOpacity(panel) {
  const v = parseFloat(getComputedStyle(panel).opacity);
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1;
}
function finishLeave(panel) {
  leaveDeadline.delete(panel);
  panel.classList.remove('leaving');
  /* 先隐藏再清内联：WAAPI 结束后底层 opacity 会回弹到 1，清样式前必须已经不可见 */
  panel.setAttribute('hidden', '');
  clearPanelOverride(panel);
  panel.style.opacity = '';
}
/** Material fade-through（DD-21）：旧页 90ms 淡出，新页等旧页退场后再 210ms 淡入。
 *  退场层只留 fixed 几何，动画只动透明度。
 *  ⚠️ 不缩放整块面板：面板里 `#dropzone` 是 fixed，transform 会把它变成相对面板定位而跳位。 */
const ENTER_MS = 210;
const LEAVE_MS = 90;
/** 每次退场的结束时刻；快切时新面板只等剩余退场时间，避免多等一个完整 90ms 出现空档。 */
const leaveDeadline = new WeakMap();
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
  /* 已完整在场（重复点当前 Tab）⇒ 不重播淡入，避免整页闪一下 */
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
/** 卡 068 · A5：旧面板退场（90ms 透明度）
 *  ⚠️ 不能只加 `.leaving`：去掉 `.active` 会先触发重排，旧面板以新布局闪一下。
 *  ⚠️ rect 必须由调用方在**新面板入场之前**快照 —— 否则新面板在上方时会把旧面板推下去。
 *  做法：退场期 `position:fixed` + 快照 rect 钉在视口原位，结束再清。 */
function leavePanel(panel, reduce, snap = snapshotPanel(panel)) {
  /* 已在退场的面板不重启：二次起播会从 1 跳亮（快切实测 0.19→1.00） */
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
  /* 还没显出来的面板（等待入场的 90ms 窗口）直接收起，避免 0→1 闪亮 */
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
/** 同步 aria/tabindex，并把「要入场的面板 / 要退场的面板（含退场前快照）」分桶。 */
/** 中断 = 新的退场调度：入场只等还在退场的面板剩余时间，不再固定等满 90ms。 */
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
/** aria-selected / tabindex / 面板 active+hidden 三处同步（A2 的可判面）
 * 卡 068 · A5：Material fade-through —— 旧面板 90ms 退场（fixed 锁原位），
 *   结束后新面板 210ms 入场；减少动态效果时即时切换。
 *   退场层只是视觉副本 —— 不拦截点击（pointer-events:none）。
 *   ⚠️ 必须**先快照/退场、后入场**，否则新面板插入上方会推动旧面板的 rect。 */
function syncTabButtons(target, opts = {}) {
  const reduce = prefersReducedMotion();
  const targetPanel = panelOf(target);
  const { toEnter, toLeave } = collectTabPanels(target);
  /* 目标已在场且没有要退场的面板 ⇒ 只同步 aria，不再重播过渡（重复点当前 Tab） */
  const home = targetPanel && targetPanel.classList.contains('active') && !targetPanel.hidden &&
    !targetPanel.classList.contains('leaving') && toLeave.length === 0;
  for (const { panel, snap } of toLeave) leavePanel(panel, reduce, snap);
  if (!home) for (const panel of toEnter) enterPanel(panel, reduce, remainingLeaveDelay(reduce));
  updateNavMarker(target, Boolean(opts.instantMarker), Boolean(opts.settlingMarker));
}

/** 卡 060：进「文件」页才刷新历史（读盘 + 核验 uri）；离开时退出搜索并清关键词（A8）。 */
function afterTabChange(active) {
  if (active === 'files') refreshFilesPanel().catch(() => {});
  if (active !== 'convert') closeRowMenu();
  /* 搜索入口的显隐跟着 Tab 走（文件页常显 / 转换页有结果才给） */
  paintSearchButton(filesEls());
}

/** 切到某个 Tab */
export function activateTab(name, opts = {}) {
  const tabs = tabButtons();
  if (!tabs.length) return null;
  const target = tabs.find((t) => t.dataset.tab === name) || tabs[0];
  const active = target.dataset.tab || null;
  if (active !== activeTabName) closeSearchPage();
  syncTabButtons(target, opts);
  activeTabName = active;
  /* 星图（fixed 背景层）只在「转换」显示：body[data-tab] 供 CSS 判断（卡 065 真机反馈） */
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
function storedTheme() {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return THEME_CHOICES.includes(v) ? v : 'system';
  } catch { return 'system'; }
}
function jumpTab(index) {
  const tabs = tabButtons();
  const t = index < 0 ? tabs[tabs.length - 1] : tabs[index];
  if (!t) return;
  t.focus();
  activateTab(t.dataset.tab);
}
/** 底部导航的键盘导航（←/→/↑/↓ 走相邻，Home/End 走首尾）—— WAI-ARIA tabs 的自动激活式 */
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
function initTabs() {
  for (const t of tabButtons()) {
    t.addEventListener('click', () => activateTab(t.dataset.tab));
  }
  if (navEl) navEl.addEventListener('keydown', onNavKey);
  /* 卡 068 · A5：首帧与视口变化时重算胶囊（字体/安全区/横竖屏都会改变 Tab 宽度） */
  const syncMarker = () => updateNavMarker(tabButtons().find((t) => t.getAttribute('aria-selected') === 'true'));
  if (typeof window !== 'undefined') {
    requestAnimationFrame(syncMarker);
    window.addEventListener('resize', syncMarker);
  }
}
/* ── 卡 070 · R2：左右滑动切 Tab ─────────────────────────────────────────────
 * 成熟做法（Swiper / ViewPager2 / WebKit bug 203335）：方向锁不因一次纵向抖动就放弃；
 * 横向锁定后胶囊**朝目标 Tab** 跟手（与 content offset 同向，⛔ 不是 1:1 跟手指 ——
 * 后者会先反向再回弹，真机实测被判成 bug）。松手判定 = 距离 >30% 宽 或快速轻扫。
 * 排除：输入框/文本域、预览层、搜索页、对话框、行菜单、导航栏本身、横向滚动容器。 */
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
  /* 新手势 ⇒ 上一条滑动的点击抑制立即失效：滑完立刻点 Tab 不能被吞 */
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
/** 每次 touchmove 重算轴向：横向锁定不是一次性置位；纵向占优立即让位给原生滚动。 */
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
/** 松手速度只用最近 100ms 的采样；手指停住后按 0 算（AndroidX VelocityTracker 同窗口）。 */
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
  /* 不 preventDefault：touch-action:auto 交给浏览器；斜向转纵时原生滚动不被本手势掐死。 */
  trackSwipe(s, t.clientX);
  if (Math.abs(dx) > 12) swipeSuppressUntil = performance.now() + SWIPE_CLICK_GUARD_MS;
  followSwipe(dx);
}
function swipeShouldCommit(dx, v) {
  const dist = Math.abs(dx);
  return dist > window.innerWidth * SWIPE_COMMIT_RATIO || (Math.abs(v) > SWIPE_FLICK_V && dist > 20);
}
/** 松手用**结束事件**的坐标，不用最后一条 MOVE；近对角转向按最终比例重判。 */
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
  /* 松手判定用**结束事件**的当前位移/速度；停住 950ms 后旧速度不再算数 */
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
function initSwipe() {
  /* 卡 071：浏览器保留系统横扫导航，应用切 Tab 仅点击；横滑只在原生壳接管。 */
  if (typeof document === 'undefined' || !isNativeRuntime()) return;
  /* Touch Events + 全程 passive：纵向滚动交给浏览器（.tabpanel 的 touch-action:auto）。
   * 不做 preventDefault ⇒ 斜向拖/长按选择都不会被本手势掐死。 */
  document.addEventListener('touchstart', onSwipeStart, { passive: true });
  document.addEventListener('touchmove', onSwipeMove, { passive: true });
  document.addEventListener('touchend', onSwipeEnd);
  document.addEventListener('touchcancel', onSwipeCancel);
  document.addEventListener('click', suppressClickAfterSwipe, true);
  /* 非触摸的新输入不继承上一条触摸滑动的点击抑制 */
  document.addEventListener('pointerdown', (ev) => { if (ev.pointerType !== 'touch') swipeSuppressUntil = 0; }, { passive: true });
  document.addEventListener('keydown', () => { swipeSuppressUntil = 0; }, true);
}

/* ── 卡 070 · R4：按下涟漪（WAAPI，不阻塞点击；reduced-motion 全关） ───────── */
const RIPPLE_DURATION = 320;
const rippleHosts = new WeakMap();
const rippleFinishers = new Set();
/** 同一宿主并发多条涟漪：引用计数，最后一条结束才还原内联样式。 */
function beginRippleHost(target) {
  const held = rippleHosts.get(target);
  if (held) { held.count += 1; return; }
  rippleHosts.set(target, { count: 1, position: target.style.position, overflow: target.style.overflow });
  if (getComputedStyle(target).position === 'static') target.style.position = 'relative';
  target.style.overflow = 'hidden';
}
function endRippleHost(target) {
  const held = rippleHosts.get(target);
  if (!held) return;
  held.count -= 1;
  if (held.count > 0) return;
  target.style.position = held.position;
  target.style.overflow = held.overflow;
  rippleHosts.delete(target);
}
function spawnRipple(target, e) {
  const rect = target.getBoundingClientRect();
  if (!rect.width || !rect.height || typeof target.appendChild !== 'function') return;
  const size = Math.max(rect.width, rect.height) * 2;
  const span = document.createElement('span');
  span.className = 'ripple';
  span.style.width = size + 'px';
  span.style.height = size + 'px';
  span.style.left = (e.clientX - rect.left - size / 2) + 'px';
  span.style.top = (e.clientY - rect.top - size / 2) + 'px';
  beginRippleHost(target);
  target.appendChild(span);
  let cleaned = false;
  const done = () => {
    if (cleaned) return;
    cleaned = true;
    rippleFinishers.delete(done);
    span.remove();
    endRippleHost(target);
  };
  rippleFinishers.add(done);
  if (typeof span.animate !== 'function') { done(); return; }
  /* 缩放走 ease-out；透明度线性 + 先托住 35% 再淡出（同一条曲线把 opacity 一起 ease-out
   * 会在 140ms 就掉到 3% ⇒ 截图上什么都看不见，真机取证实测）。 */
  const scale = span.animate([{ transform: 'scale(0)' }, { transform: 'scale(1)' }], { duration: RIPPLE_DURATION, easing: 'cubic-bezier(.2, .7, .2, 1)' });
  const fade = span.animate([{ opacity: 0.3 }, { opacity: 0.3, offset: 0.35 }, { opacity: 0 }], { duration: RIPPLE_DURATION, easing: 'linear' });
  scale.onfinish = done;
  fade.onfinish = done;
  scale.oncancel = done;
  fade.oncancel = done;
  /* 兜底：宿主被移除 / 动画被替换时也要把内联样式还回去 */
  setTimeout(done, RIPPLE_DURATION + 200);
}
function finishRipplesNow() {
  for (const done of [...rippleFinishers]) done();
}
function onRipplePointerDown(e) {
  if (prefersReducedMotion()) return;
  const target = e.target && e.target.closest
    ? e.target.closest('.btn, .pick-btn, .iconbtn, .file-row, [data-ripple]')
    : null;
  if (!target || target.disabled) return;
  spawnRipple(target, e);
}
/* 运行中打开「减弱动态效果」：已开始的涟漪也要立即收掉，不能等它自己结束 */
function watchRippleReducedMotion() {
  if (typeof window === 'undefined' || !window.matchMedia) return;
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  const onChange = () => { if (mq.matches) finishRipplesNow(); };
  if (typeof mq.addEventListener === 'function') { mq.addEventListener('change', onChange); return; }
  if (typeof mq.addListener === 'function') mq.addListener(onChange);
}
function initRipple() {
  if (typeof document === 'undefined') return;
  document.addEventListener('pointerdown', onRipplePointerDown, { passive: true });
  watchRippleReducedMotion();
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
function initTheme() {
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
/** 主题切换的「圆形揭幕」（原型 v8 的艺术样式）：从被点的按钮位置绽开，380ms。
 * 不支持 View Transitions（或用户开了"减少动态效果"）时直接切 —— ⛔ 不因为动效把功能做挂。 */
function prefersReducedMotion() {
  return typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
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
/** 三 Tab + 外观 + 文件页空态的接线（模块顶层执行：bundle 注入 body 尾部，DOM 已就绪）
 * ⚠️ 拆成 initTabs / initTheme 三个小函数：合并写时 initShell 的圈复杂度 17（阈值 10）会被 metrics 判红。 */
/** C4：外部入口的原生剪贴板（≤1 MiB，写后回读自检）。返回 true = 已接手，调用方别再走通用复制。 */
function copyExternalOriginalNative() {
  const plugin = nativePluginObject();
  if (!plugin || typeof plugin.copyPendingOriginal !== 'function') return false;
  plugin
    .copyPendingOriginal()
    .then((res) => {
      if (!res || !res.copied) {
        setStatus('文件过大，复制已取消 —— 请用「下载原文」', true);
        return;
      }
      flashCopied(mdViewerCopy);
      setStatus(res.verified
        ? '已复制原文（' + res.chars + ' 字符，回读校验通过）'
        : '复制后回读不一致 —— 请用「下载原文」复核', !res.verified, res.verified ? 'check' : '');
    })
    .catch(() => setStatus('复制失败 —— 请用「下载原文」', true));
  return true;
}

/** 页面内文本（转换 / 文件 Tab）：走通用复制，成功反馈 = 对勾 + 浮层（不写状态行，避免三套同现）。 */
function copyViewerText() {
  if (viewerState.truncated) {
    showToast('文件过大：复制仅支持 ≤1 MiB，请用「下载原文」导出完整文件', true);
    return;
  }
  const text = viewerState.raw != null ? viewerState.raw : viewerState.text;
  const done = viewerState.entry === 'files' ? '已复制原文' : '已复制 Markdown';
  copyText(text, mdViewerCopy)
    .then(() => showToast(done))
    .catch(() => showToast('复制失败：剪贴板不可用', true));
}

function copyViewerRaw() {
  if (!viewerState) return;
  // 只有外部入口有原生 pending 原文；转换/文件 Tab 是页面内文本（pending 恒空）
  if (viewerState.entry === 'external' && copyExternalOriginalNative()) return;
  copyViewerText();
}
function handleSavedOriginal(res) {
  const bytes = (res && res.bytes) || 0;
  const expected = viewerState && viewerState.sizeKnown ? viewerState.size : -1;
  if (expected >= 0 && bytes !== expected) {
    setStatus('保存校验失败：写入 ' + bytes + ' B ≠ 源 ' + expected + ' B', true);
    return;
  }
  nativeNotice('已保存原文：' + ((res && res.filename) || '') + '（' + fmtSize(bytes) + '，字节数校验通过）');
}
function saveNativeOriginal() {
  const plugin = nativePluginObject();
  if (!plugin || typeof plugin.savePendingOriginal !== 'function') {
    setStatus('大文件仅支持在原生壳中「下载原文」', true);
    return;
  }
  plugin
    .savePendingOriginal()
    .then(handleSavedOriginal)
    .catch((e) => setStatus('保存失败：' + (e && e.message ? e.message : e), true));
}
function downloadViewerRaw() {
  if (!viewerState) return;
  // A7b/G3：外部原文一律优先走原生 URI 流式（不经 bridge）；仅浏览器回退 saveText。
  const plugin = nativePluginObject();
  if (viewerState.entry === 'external') {
    if (plugin && typeof plugin.savePendingOriginal === 'function') {
      saveNativeOriginal();
      return;
    }
    if (viewerState.truncated) {
      setStatus('大文件仅支持在原生壳中「下载原文」', true);
      return;
    }
    saveExternalText(viewerState.fileName, viewerState.raw != null ? viewerState.raw : viewerState.text);
    return;
  }
  // 转换 Tab：下载的是本次转换出的 Markdown（源文件本来就在用户手上）
  saveExternalText(markdownNameOf(viewerState.fileName), viewerState.text);
}
function onViewerKeydown(e) {
  if (e.key !== 'Escape') return;
  e.preventDefault();
  closeMarkdownViewer();
}
function initMarkdownViewer() {
  if (!mdViewer) return;
  if (mdViewerClose) mdViewerClose.addEventListener('click', closeMarkdownViewer);
  if (mdViewerCopy) mdViewerCopy.addEventListener('click', copyViewerRaw);
  if (mdViewerDownload) mdViewerDownload.addEventListener('click', downloadViewerRaw);
  mdViewerPreview?.addEventListener('click', () => renderViewerMode('preview'));
  mdViewerRaw?.addEventListener('click', () => renderViewerMode('raw'));
  mdViewer.addEventListener('keydown', onViewerKeydown);
}
/* ── 卡 060 / 2-5：转换历史库（文件页 + 保留开关 + 清除 + 上次转换同源） ────────────────
 * 数据面全部在 src/history-store.js（schema / 200 FIFO / 原子写 / 搜索 / keep）；本段只做 DOM 与原生动作。
 * 口径（2026-10-22 拍板）：只列本 App 转过的文件（⛔ 读全局 Download）；⛔ 新增权限；
 *   只删记录、⛔ 删已下载文件；失效行保留到用户「移除记录」。
 */

let filesCleared = false;
let checkFailed = false;
let sessionLast = null;
let activeTabName = 'convert';
let invalidByUri = new Set();
let checkErrorByUri = new Set();

function filesEls() {
  const byId = (id) => document.getElementById(id);
  return {
    panel: byId('panel-files'),
    list: byId('filesList'),
    meta: byId('filesMeta'),
    empty: byId('filesEmpty'),
    emptySub: byId('filesEmptySub'),
    cleared: byId('filesEmptyCleared'),
    errorBox: byId('filesError'),
    errorSub: byId('filesErrorSub'),
    searchBtn: byId('filesSearchBtn'),
    retry: byId('filesRetry'),
    keepSwitch: byId('keepHistorySwitch'),
    keepSub: byId('keepHistorySub'),
    clearBtn: byId('clearHistoryBtn'),
    clearSub: byId('clearHistorySub'),
    dialog: byId('clearDialog'),
    goConvertCleared: byId('goConvertCleared'),
    reset: byId('historyReset'),
  };
}

function showOnly(el, show) {
  if (el) el.hidden = !show;
}

function unsupportedNote(support) {
  if (!support || support.supported) return '';
  return support.reason === 'web'
    ? '浏览器版不保存历史；APK 可用。'
    : '当前系统不支持历史记录（需 Android 10+）。';
}

/** 只出空态：读取失败、已清除或从未转换。搜索空态由独立页显示。 */
function paintEmptyStates(state, shownCount, total) {
  const el = filesEls();
  const kind = emptyKind(state, shownCount, total);
  showOnly(el.list, kind === 'list');
  showOnly(el.errorBox, kind === 'error');
  showOnly(el.cleared, kind === 'cleared');
  showOnly(el.empty, kind === 'never');
  if (kind === 'error' && el.errorSub) {
    el.errorSub.textContent = '历史文件可能已损坏（' + (state.error || 'unknown') + '）；已下载的文件不受影响。';
  }
  if (kind === 'never' && el.emptySub) {
    el.emptySub.textContent = unsupportedNote(state.support)
      || '转换并保存后，记录会出现在这里（最多 200 条）；只存记录，不存文件，清除记录不会删除已下载的文件。';
  }
}

function emptyKind(state, shownCount, total) {
  if (state.error) return 'error';
  if (shownCount > 0) return 'list';
  if (total > 0) return 'list';
  if (filesCleared) return 'cleared';
  return 'never';
}

function filesMetaText(shownCount, total) {
  // F9：整次核验失败 ⇒ 页头明示「状态未知」，⛔ 把「没核验」冒充「文件都在」
  const unknown = checkFailed ? ' · 核验失败，文件状态未知' : '';
  if (total > 0) return '共 ' + total + ' 项 · 保存在 ' + DOWNLOAD_DIR_PATH + unknown;
  return '共 0 项';
}

function paintMeta(el, shownCount, total) {
  if (el.meta) el.meta.textContent = filesMetaText(shownCount, total);
}

// 文件页入口也适用于无法写入新历史、但仍可读取已有记录的系统。
function paintSearchButton(el) {
  if (!el.searchBtn) return;
  el.searchBtn.hidden = !(activeTabName === 'files' || (activeTabName === 'convert' && resultRows.length > 0));
  el.searchBtn.setAttribute('aria-expanded', String(!searchPage.hidden));
}

// F9：整次核验失败 ≠ 文件不存在 —— 明示「状态未知」并给重试入口（⛔ 静默忽略）。
function paintRetry(el, supported) {
  if (!el.retry) return;
  el.retry.hidden = !(supported && checkFailed);
}

function paintKeep(el, state, supported) {  if (el.keepSwitch) {
    el.keepSwitch.setAttribute('aria-checked', String(state.keepHistory !== false));
    el.keepSwitch.setAttribute('aria-disabled', String(!supported));
    el.keepSwitch.disabled = !supported;
  }
  if (!el.keepSub) return;
  el.keepSub.textContent = supported
    ? '最多 ' + HISTORY_LIMIT + ' 条；只存记录，不存文件；超过上限自动淘汰最旧记录'
    : unsupportedNote(state.support) || '当前不可用';
}

function paintClear(el, state, supported, total) {
  if (el.clearBtn) {
    const usable = supported && total > 0;
    el.clearBtn.setAttribute('aria-disabled', String(!usable));
    el.clearBtn.disabled = !usable;
  }
  if (!el.clearSub) return;
  el.clearSub.textContent = supported
    ? '只删除 App 内的记录，不会删除已经下载的文件'
    : unsupportedNote(state.support) || '当前不可用';
}

function paintChrome(state, shownCount, total) {
  const el = filesEls();
  const supported = Boolean(state.support && state.support.supported);
  paintMeta(el, shownCount, total);
  paintSearchButton(el);
  paintRetry(el, supported);
  paintKeep(el, state, supported);
  paintClear(el, state, supported, total);
}

// 卡 060 / A16：图标取 v8 原型（线性 SVG），⛔ 不用 emoji / ↗ 之类会被误读的字形。
const FILE_SVG = {
  md: '<svg viewBox="0 0 24 24"><path d="M14 3v5h5"/><path d="M19 8v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h7z"/><path d="M9 13h6M9 16.5h4"/></svg>',
  zip: '<svg viewBox="0 0 24 24"><path d="M21 8v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8"/><path d="M3 8l2-5h14l2 5z"/><path d="M12 11v6M9.5 14.5h5"/></svg>',
  lost: '<svg viewBox="0 0 24 24"><path d="M14 3v5h5"/><path d="M19 8v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h7z"/><path d="M9.5 13.5l5 4M14.5 13.5l-5 4"/></svg>',
  share: '<svg viewBox="0 0 24 24"><circle cx="18" cy="5" r="2.4"/><circle cx="6" cy="12" r="2.4"/><circle cx="18" cy="19" r="2.4"/><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/></svg>',
};

function typeSvg(rec, invalid) {
  if (invalid) return FILE_SVG.lost;
  return rec.kind === 'zip' ? FILE_SVG.zip : FILE_SVG.md;
}

function makeTypeIcon(rec, invalid) {
  const span = document.createElement('span');
  span.className = 'file-icon' + (invalid ? ' gone' : '');
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = typeSvg(rec, invalid);
  return span;
}

function recordMetaText(rec) {
  const parts = [historyRelTime(rec.createdAt), fmtSize(rec.bytes)];
  if (invalidByUri.has(rec.uri)) parts.push('文件已不存在');
  else if (checkErrorByUri.has(rec.uri)) parts.push('无法确认文件状态');
  return parts.filter(Boolean).join(' · ');
}

function removeRecord(rec) {
  historyRemove(rec.id)
    .then((r) => {
      if (!r || !r.ok) {
        setStatus('移除记录失败：' + ((r && r.error) || '未知错误'), true);
        return;
      }
      setStatus('已移除记录（文件未删除）');
      refreshFilesPanel().catch(() => {});
    })
    .catch(() => setStatus('移除记录失败', true));
}

function makeShareButton(rec, invalid, supported) {
  const share = document.createElement('button');
  share.type = 'button';
  share.className = 'file-share';
  // 分享语义 = 三点连线（Material share）；⛔ 用 ↗（会被读成「跳到外部/文件管理器」）。
  share.innerHTML = FILE_SVG.share;
  share.setAttribute('aria-label', '分享 ' + rec.name);
  // A11：不支持历史的系统上，行操作一并禁用（⛔ 只锁文案不锁操作）。
  share.disabled = invalid || !supported;
  share.addEventListener('click', (e) => {
    e.stopPropagation();
    shareHistoryRecord(rec);
  });
  return share;
}

function makeRemoveButton(rec) {
  const rm = document.createElement('button');
  rm.type = 'button';
  rm.className = 'row-action icon-only';
  rm.innerHTML = FILE_SVG.trash;
  rm.setAttribute('aria-label', '移除记录 ' + rec.name);
  rm.addEventListener('click', (e) => {
    e.stopPropagation();
    removeRecord(rec);
  });
  return rm;
}

function makeMainButton(rec, invalid, supported, query) {
  const main = document.createElement('button');
  main.type = 'button';
  main.className = 'file-main';
  main.setAttribute('aria-label', '打开 ' + rec.name);
  main.disabled = !supported;
  const name = document.createElement('span');
  name.className = 'file-name';
  renderHighlightedText(name, rec.name, query);
  const meta = document.createElement('span');
  meta.className = 'file-meta' + (invalid ? ' file-invalid' : '');
  meta.textContent = recordMetaText(rec);
  main.append(name, meta);
  main.addEventListener('click', () => openHistoryRecord(rec));
  return main;
}

function renderRecordRow(rec, supported, query) {
  const invalid = invalidByUri.has(rec.uri);
  const row = document.createElement('div');
  row.className = 'file-row' + (invalid ? ' invalid' : '');
  row.setAttribute('role', 'listitem');
  row.dataset.id = rec.id;
  row.append(makeTypeIcon(rec, invalid), makeMainButton(rec, invalid, supported, query));
  if (invalid && supported) row.append(makeRemoveButton(rec));
  if (!invalid) row.append(makeShareButton(rec, invalid, supported));
  return row;
}

const filesAnimatedIds = new Set();
function staggerFilesIfNeeded(rows, batch) {
  const fresh = rows.filter((row) => !filesAnimatedIds.has(row.dataset.id));
  /* 只在文件页播；每条记录只播一次（再次进页不重播，防真机反馈的卡片闪） */
  if (activeTabName !== 'files' || !fresh.length) return;
  for (const row of fresh) filesAnimatedIds.add(row.dataset.id);
  fresh.forEach((row, i) => markRowEnter(row, i, batch));
}
function renderFilesPanel(state) {
  const el = filesEls();
  if (!el.panel) return;
  const all = state.records || [];
  const supported = Boolean(state.support && state.support.supported);
  if (el.list) el.list.innerHTML = '';
  const rows = [];
  /* 批次时钟从渲染开始计，行插入耗掉的时间从错峰预算里扣（整批仍 ≤400ms） */
  const enterBatch = { start: performance.now(), budget: ROW_ENTER_BUDGET_MS };
  if (el.list && all.length) {
    for (const rec of all) {
      const row = renderRecordRow(rec, supported);
      rows.push(row);
      el.list.append(row);
    }
  }
  staggerFilesIfNeeded(rows, enterBatch);
  paintChrome(state, all.length, all.length);
  paintEmptyStates(state, all.length, all.length);
  if (activeTabName === 'files') renderSearchPage();
}

async function loadPanelState() {
  const loaded = await historyLoad();
  return (loaded && loaded.state) || historyGetState();
}

function collectCheckResults(results) {
  for (const item of results) {
    if (!item || !item.uri) continue;
    if (item.exists === false) invalidByUri.add(item.uri);
    else if (item.error) checkErrorByUri.add(item.uri);
  }
}

async function verifyRecords(state) {
  invalidByUri = new Set();
  checkErrorByUri = new Set();
  checkFailed = false;
  if (!(state.support && state.support.supported) || !state.records.length) return;
  const chk = await historyCheck(state.records);
  if (chk && chk.ok) collectCheckResults(chk.results);
  else checkFailed = true; // F9：整次核验失败 ⇒ 「状态未知」，不冒充「文件都在」
}

/** 进入 / 刷新文件页：重读数据 + 逐条核验 uri（异常 ≠ 不存在）。 */
export async function refreshFilesPanel() {
  const state = await loadPanelState();
  await verifyRecords(state);
  renderFilesPanel(state);
  paintSessionResult();
  return state;
}

/** R2-01（2026-11-05 拍板 A）：结果面板出现后，「本次结果」仍须有**可见可点**载体。
 *  keep-off ⇒ 点击只说明真实原因、**留在当前结果**（⛔ 跳转）；已记入 ⇒ 走 A10 的定位 + 高亮。 */
function paintSessionResult() {
  const el = document.getElementById('sessionResult');
  if (!el) return;
  if (!sessionLast) {
    el.hidden = true;
    el.onclick = null;
    return;
  }
  el.hidden = false;
  el.classList.toggle('muted', !sessionLast.recorded);
  el.textContent = '本次：' + (sessionLast.name || '（未命名）') +
    (sessionLast.recorded ? ' · 已记入历史 · 点此定位' : ' · 未记入历史 · 点此查看原因');
  el.onclick = onSessionResultClick;
}

function onSessionResultClick() {
  if (!sessionLast) return;
  if (!sessionLast.recorded) {
    const why = sessionLast.reason || '保留开关已关或未拿到真实文件名';
    setStatus('本次转换未记入历史：' + why + '；文件已保存，可在文件管理器中找到', true);
    return;
  }
  activateTab('files');
  const rec = historyGetState().records.find((r) => r.uri === sessionLast.uri);
  if (rec) highlightRecord(rec.id);
  else setStatus('本次记录不在历史里（可能已被清除或淘汰）', true);
}

function flashRow(row) {
  if (!row) return;
  row.classList.add('highlight');
  if (typeof row.scrollIntoView === 'function') row.scrollIntoView({ block: 'center', behavior: 'smooth' });
  setTimeout(() => row.classList.remove('highlight'), 1600);
}

function highlightRecord(id) {
  setTimeout(() => {
    const row = document.querySelector('.file-row[data-id="' + id + '"]');
    if (!row) {
      setStatus('这条记录不在历史里（可能已被淘汰）', true);
      return;
    }
    flashRow(row);
  }, 80);
}

const searchInput = $('#searchPageInput');
const searchClear = $('#searchPageClear');
const searchList = $('#searchPageList');
const searchResults = $('#searchPageResults');
const searchCount = $('#searchPageCount');
const searchEmpty = $('#searchPageEmpty');
const searchBackground = document.querySelectorAll('.appbar, #content, .navbar');
let searchOpenRequest = 0;

function searchRecordButton(id) {
  return searchList.querySelector('[data-id="' + CSS.escape(id) + '"] .file-main');
}

function showingResultSearch() {
  return resultsPanel.parentElement === searchResults;
}

function paintSearchSummary(count, query, readError) {
  searchCount.textContent = count + ' 条';
  searchEmpty.hidden = count !== 0;
  if (readError) searchEmpty.textContent = '历史记录读取失败';
  else searchEmpty.textContent = query ? '没有匹配「' + query + '」的记录' : '还没有可搜索的文件';
  searchClear.hidden = !searchInput.value;
}

function renderSearchPage(resetScroll = false) {
  if (searchPage.hidden) return;
  if (resetScroll) {
    searchOpenRequest += 1;
    searchStatus.textContent = '';
    searchList.parentElement.scrollTop = 0;
  }
  if (showingResultSearch()) {
    updateResultsChrome();
    return;
  }
  const state = historyGetState();
  const query = searchInput.value.trim();
  const records = filterHistoryRecords(state.records, query);
  searchList.replaceChildren(...records.map((rec) => renderRecordRow(rec, state.support.supported, query)));
  paintSearchSummary(records.length, query, state.error);
}

function showSearchPage(show) {
  searchPage.hidden = !show;
  document.body.classList.toggle('search-open', show);
  for (const el of searchBackground) el.inert = show;
  paintSearchButton(filesEls());
}

function openSearchPage() {
  if (!searchPage.hidden || filesEls().searchBtn.hidden) return;
  if (activeTabName === 'convert') {
    // 使用同一组结果节点，预览、行菜单、选择状态和批量操作随结果移入搜索层。
    searchResults.append(resultsPanel, batchBar);
  }
  showSearchPage(true);
  renderSearchPage(true);
  searchInput.focus({ preventScroll: true });
}

function closeSearchPage(restoreFocus = false) {
  if (searchPage.hidden) return;
  const focused = document.activeElement;
  if (searchPage.contains(focused)) focused.blur();
  const resultsMoved = showingResultSearch();
  searchInput.value = '';
  searchOpenRequest += 1;
  if (resultsMoved) {
    closeRowMenu();
    hintEl.before(resultsPanel);
    hintEl.after(batchBar);
  }
  searchList.replaceChildren();
  showSearchPage(false);
  if (resultsMoved) updateResultsChrome();
  const entry = filesEls().searchBtn;
  if (restoreFocus && !entry.hidden) entry.focus({ preventScroll: true });
}

function wireSearchPage(entry) {
  entry.addEventListener('click', openSearchPage);
  $('#searchPageBack').addEventListener('click', (event) => {
    const keyboard = event.isTrusted && event.detail === 0 && !event.pointerType && !event.sourceCapabilities?.firesTouchEvents;
    closeSearchPage(keyboard);
  });
  searchInput.addEventListener('input', () => renderSearchPage(true));
  searchClear.addEventListener('click', () => {
    searchInput.value = '';
    searchInput.focus({ preventScroll: true });
    renderSearchPage(true);
  });
  searchPage.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'Escape' && !openRowMenu) {
      event.preventDefault();
      closeSearchPage(true);
    }
    if (event.key === 'Enter' && event.target === searchInput) {
      event.preventDefault();
      searchInput.blur();
      flashRow(searchList.querySelector('.file-row'));
    }
  });
}

function shareFailMessage(res) {
  if (!res) return '分享失败：未知错误';
  if (res.error === 'no_app') return '没有可用的分享应用';
  return '分享失败：' + (res.error || '未知错误');
}

// 分享用的 MIME：QQ 把 `text/markdown` 当**文本预览**（只存进「QQ > 文件」，没有发送动作）
// ⇒ `.md` 改用文件型 `application/octet-stream`，QQ 才会走「选择聊天 → 发送文件」流程。
// （内容仍是同一条 content://，接收方读到的字节不变；2026-10-23 真机实测。）
export function shareMimeOf(rec) {
  if (rec.kind === 'md') return 'application/octet-stream';
  return rec.mime || 'application/octet-stream';
}

async function shareHistoryRecord(rec) {
  if (invalidByUri.has(rec.uri)) {
    setStatus('文件已不存在，无法分享', true);
    return;
  }
  const plugin = nativePluginObject();
  if (!plugin || typeof plugin.shareContentUri !== 'function') {
    setStatus('分享失败：本机不支持系统分享', true);
    return;
  }
  setStatus('正在打开分享……');
  try {
    const res = await plugin.shareContentUri({ uri: rec.uri, mime: shareMimeOf(rec), name: rec.name });
    if (!res || res.ok !== true) setStatus(shareFailMessage(res), true);
    // 2026-10-23 真机反馈：成功后状态一直停在「正在打开分享……」⇒ 必须给出终态（⛔ 不宣称「已发送」）
    else setStatus('已打开分享：' + rec.name);

  } catch (e) {
    setStatus('分享失败：' + (e && e.message ? e.message : '未知错误'), true);
  }
}

async function openZipRecord(plugin, rec) {
  const res = await plugin.openContentUri({ uri: rec.uri, mime: rec.mime || 'application/zip' });
  if (res && res.ok === true) return;
  const msg = res && res.error === 'no_app' ? '没有可用的应用打开该 zip 文件' : '打开失败：' + ((res && res.error) || '未知错误');
  setStatus(msg, true);
}

function showHistoryMarkdown(rec, res, trigger) {
  if (res?.ok !== true) {
    setStatus('打开失败：' + (res?.error || '文件读取失败'), true);
    return;
  }
  const text = res.text || '';
  openMarkdownViewer({
    fileName: rec.name,
    text,
    raw: text,
    truncated: res.truncated === true,
    entry: 'files',
    fullText: true,
    defaultMode: 'preview',
  }, trigger);
}

async function openMdRecord(plugin, rec) {
  const request = searchPage.hidden ? 0 : searchOpenRequest;
  const outdated = () => request !== 0 && request !== searchOpenRequest;
  try {
    const res = await plugin.readContentUri({ uri: rec.uri });
    if (outdated()) return;
    showHistoryMarkdown(rec, res, request ? searchRecordButton(rec.id) : null);
  } catch (e) {
    if (!outdated()) setStatus('打开失败：' + (e?.message || '未知错误'), true);
  }
}

async function openHistoryRecord(rec) {
  if (!searchPage.hidden) searchOpenRequest += 1;
  if (invalidByUri.has(rec.uri)) {
    setStatus('文件已不存在，无法打开', true);
    return;
  }
  const plugin = nativePluginObject();
  if (!plugin || typeof plugin.readContentUri !== 'function') {
    setStatus('打开失败：本机不支持读取历史文件', true);
    return;
  }
  if (rec.kind === 'zip') {
    await openZipRecord(plugin, rec);
    return;
  }
  await openMdRecord(plugin, rec);
}

function closeClearDialog() {
  const el = filesEls();
  if (el.dialog) el.dialog.hidden = true;
  const trigger = document.getElementById('clearHistoryBtn');
  if (trigger && typeof trigger.focus === 'function') trigger.focus();
}

function confirmClear() {
  historyClear()
    .then((r) => {
      if (!r || !r.ok) {
        setStatus('清除失败：' + ((r && r.error) || '未知错误'), true);
        return;
      }
      filesCleared = true;
      closeClearDialog();
      setStatus('历史记录已清除（已下载的文件未删除）');
      refreshFilesPanel().catch(() => {});
    })
    .catch(() => setStatus('清除失败', true));
}

function openClearDialog() {
  const state = historyGetState();
  if (!state.support.supported || !state.records.length) return;
  const el = filesEls();
  if (!el.dialog) return;
  el.dialog.hidden = false;
  const confirmBtn = document.getElementById('clearConfirm');
  if (confirmBtn && typeof confirmBtn.focus === 'function') confirmBtn.focus();
}

function keepDialogKey(e) {
  const el = filesEls();
  if (!el.dialog || el.dialog.hidden) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    closeClearDialog();
    return;
  }
  if (e.key !== 'Tab') return;
  const focusables = el.dialog.querySelectorAll('button');
  if (!focusables.length) return;
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

function toggleKeep() {
  const state = historyGetState();
  const next = state.keepHistory === false;
  historySetKeep(next)
    .then((r) => {
      if (!r || !r.ok) {
        setStatus('保留开关保存失败：' + ((r && r.error) || '未知错误'), true);
        return;
      }
      setStatus(next ? '已开启：新转换会记入历史' : '已关闭：新转换不再记入历史（旧记录保留）');
      renderFilesPanel(historyGetState());
    })
    .catch(() => setStatus('保留开关保存失败', true));
}

/** R2-03：本批保存里是否有「未记入历史（需 Android 10+）」——批量汇总必须带出来，⛔ 被成功句覆盖 */
let recordSkipNote = '';

/** 批量保存汇总句（纯函数；R2-03 的原因后缀不得丢） */
export function saveSummary(ok, failed, where, note) {
  const base = failed === 0
    ? '已保存 ' + ok + ' 个 .md 到「' + where + '」'
    : '已保存 ' + ok + ' 个 / ' + failed + ' 个失败（共 ' + (ok + failed) + ' 个）';
  return note ? base + ' · ' + note : base;
}

async function resetHistory() {
  const r = await historyClear();
  if (!r || !r.ok) {
    setStatus('重置失败：' + ((r && r.error) || '未知错误'), true);
    return;
  }
  filesCleared = false;
  setStatus('历史记录已重置');
  refreshFilesPanel().catch(() => {});
}

/** R2-01：未记入历史的真实原因（keep-off / 不支持 / 写失败）——纯函数，供「本次结果」入口展示 */
function sessionReasonOf(r) {
  if (r && r.ok) return '';
  if (r && r.skipped === 'keep-off') return '保留开关已关闭';
  if (r && r.skipped === 'unsupported') return '当前系统不支持历史记录（需 Android 10+）';
  return '历史记录写入失败';
}

function recordAppendResult(r) {
  if (r && r.ok) {
    filesCleared = false;
    refreshFilesPanel().catch(() => {});
    return;
  }
  if (r && r.skipped === 'keep-off') return;
  // R2-03：不支持历史的系统必须给专有说明（需 Android 10+），⛔ 泛化成「未写入」
  if (r && r.skipped === 'unsupported') {
    recordSkipNote = '未记入历史（需 Android 10+）';
    nativeNotice('已保存，但历史未记录：需 Android 10+（当前系统不支持历史记录）', true);
    return;
  }
  nativeNotice('已保存，但历史记录未写入', true);
}

/** 保存成功后写历史（A3：uri 非空 + bytes>0 + 真实名；失败可见但不回滚文件）。
 *  F1：返回 Promise —— 批量保存要**等每件历史提交完**，否则并发 append 会互相覆盖（实测 3 件只剩 1 条）。 */
export function recordHistory(res, kind) {
  if (!res || !res.uri || res.bytes <= 0) return Promise.resolve({ ok: false, skipped: 'invalid' });
  const isZip = kind === 'zip';
  if (!res.filename) {
    // F7：拿不到真实文件名 ⇒ 不记录（避免把请求名当真实名写进历史），但文件已保存 ⇒ 明示。
    sessionLast = { name: '', uri: res.uri, recorded: false, reason: '未拿到真实文件名' };
    nativeNotice('已保存，但历史记录未写入（未拿到真实文件名）', true);
    paintSessionResult(); // F-06：错误路径也必须重绘「本次结果」，⛔ 残留上一次
    return Promise.resolve({ ok: false, skipped: 'no-name' });
  }
  sessionLast = { name: res.filename, uri: res.uri, recorded: false, reason: '' };
  return historyAppend({
    name: res.filename,
    uri: res.uri,
    bytes: res.bytes,
    kind: isZip ? 'zip' : 'md',
    mime: isZip ? 'application/zip' : 'text/markdown',
  })
    .then((r) => {
      recordAppendResult(r);
      // R2-01：记录结果 + 未记入历史的真实原因（抽成纯函数，避免 recordHistory 复杂度超限）
      sessionLast = {
        name: res.filename,
        uri: res.uri,
        recorded: Boolean(r && r.ok),
        reason: sessionReasonOf(r),
      };
      paintSessionResult();
      return r;
    })
    .catch(() => {
      if (sessionLast) sessionLast.reason = '历史记录写入失败';
      nativeNotice('已保存，但历史记录未写入', true);
      paintSessionResult(); // F-06：写失败路径同样重绘
      return { ok: false, error: 'append-failed' };
    });
}

function wireHistoryControls(el) {
  if (el.goConvertCleared) el.goConvertCleared.addEventListener('click', () => activateTab('convert'));
  if (el.reset) el.reset.addEventListener('click', () => resetHistory().catch(() => {}));
  if (el.keepSwitch) el.keepSwitch.addEventListener('click', () => toggleKeep());
  if (el.clearBtn) el.clearBtn.addEventListener('click', () => openClearDialog());
  if (el.retry) el.retry.addEventListener('click', () => refreshFilesPanel().catch(() => {}));
}

function wireClearDialog(el) {
  const cancel = document.getElementById('clearCancel');
  if (cancel) cancel.addEventListener('click', () => closeClearDialog());
  const confirm = document.getElementById('clearConfirm');
  if (confirm) confirm.addEventListener('click', () => confirmClear());
  if (!el.dialog) return;
  el.dialog.addEventListener('keydown', keepDialogKey);
  el.dialog.addEventListener('click', (e) => {
    if (e.target === el.dialog) closeClearDialog();
  });
}

function initHistoryUI() {
  const el = filesEls();
  if (!el.panel) return;
  wireSearchPage(el.searchBtn);
  wireHistoryControls(el);
  wireClearDialog(el);
  refreshFilesPanel().catch(() => {});
}

function closeRowMenuForBack() {
  const { btn } = openRowMenu;
  closeRowMenu();
  btn.focus({ preventScroll: true });
}

// 按屏幕叠放顺序复用现有关闭入口：Top Layer(errorDialog) > z:70(clearDialog/actionSheet) > z:60(mdViewer) > z:50(searchPage) > Tab。
// 每次返回只执行命中的第一项。
const BACK_LAYERS = [
  [() => $('#resultErrorDialog')?.open, () => $('#resultErrorDialog').close()],
  [() => $('#clearDialog:not([hidden])'), closeClearDialog],
  [() => openRowMenu, closeRowMenuForBack],
  [() => mdViewer && !mdViewer.hidden, closeMarkdownViewer],
  [() => !searchPage.hidden, closeSearchPage],
  [() => activeTabName !== 'convert', () => activateTab('convert')],
];

export function back() {
  const layer = BACK_LAYERS.find(([isOpen]) => isOpen());
  if (!layer) return 'exit';
  const [, close] = layer;
  close();
  return 'handled';
}

function paintSaveLocation() {
  const el = document.getElementById('saveLocationVal');
  if (el) el.textContent = DOWNLOAD_DIR_PATH;
}

function initShell() {
  paintSaveLocation();
  initTabs();
  initSwipe();
  initRipple();
  initTheme();
  initMarkdownViewer();
  initResultsControls();
  initHistoryUI();
  diagBoot();
  const goConvert = document.getElementById('goConvert');
  if (goConvert) goConvert.addEventListener('click', () => activateTab('convert'));
  const exportLog = document.getElementById('exportLog');
  if (exportLog) {
    exportLog.addEventListener('click', () => {
      exportDiagLog().catch(() => setStatus('诊断日志导出失败', true));
    });
  }
  applyTheme(storedTheme(), false);
  activateTab('convert', { instantMarker: true });
}
initShell();

// UI 域对外句柄（事件接线在 app.js 使用）
export { dropzone, fileInput, hintEl };
