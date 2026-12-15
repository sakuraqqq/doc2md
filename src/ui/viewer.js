/* src/ui/viewer.js —— 由 src/ui.js 结构拆分（卡 092 · 零行为改动） */
import { mountPreview } from '../markdown-preview.js';
import { mdViewer, mdViewerBody, mdViewerClose, mdViewerCopy, mdViewerDownload, mdViewerExt, mdViewerName, mdViewerPreview, mdViewerRaw, searchInput, searchPage } from './dom.js';
import { anchorDownload, clearCopiedFlash, flashCopied, fmtSize, truncatePreview } from './fmt.js';
import { NATIVE_SAVED, nativePluginObject, nativeSavePlugin, triggerHaptic } from './native.js';
import { clearErrorStatus, copyText, nativeNotice, setStatus, showToast } from './notice.js';
import { reportSaveError } from './save.js';
import { state as uiState } from './state.js';

/** 全屏 Markdown 查看器（卡 058 返工）：卡片只留「查看」，点开才渲染；原始态是只读 textarea。
 *  ⚠️ 不做可写编辑：用户要的「编辑版本」= 最原始的、没渲染的 markdown；复制/下载仍走完整原文。 */
let viewerState = null;
let viewerTrigger = null;
// 关闭与切换模式时都释放正文及续渲染按钮持有的原文，避免隐藏的查看器常驻整篇 DOM。
function clearViewerBody() {
  mdViewerBody?.replaceChildren();
}
/** 卡 059 / A6：失败态也必须有可见内容（主区域非空白）——错误文案进查看器，不只留在状态栏。 */
function renderViewerError(msg) {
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
    box.textContent = '全文未加载（文件过大）—— ' + originalFileHint(viewerState.entry) + '（复制上限 1 MB）。';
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
  clearViewerBody();
  if (viewerState.error) {
    renderViewerError(viewerState.error);
    return;
  }
  if (mode === 'preview') renderViewerPreview();
  else renderViewerRaw();
  mdViewerBody.dataset.mode = mode;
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
export function openMarkdownViewer(state, trigger) {
  if (!mdViewer) return;
  viewerState = state;
  viewerState.entry = state.entry || (state.external ? 'external' : 'convert');
  viewerTrigger = trigger || document.activeElement;
  if (mdViewerName) mdViewerName.textContent = state.fileName;
  if (!state.error) clearErrorStatus();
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
  const target = recordId && uiState.searchRecordButton(recordId);
  (target || searchInput).focus({ preventScroll: true });
}
export function closeMarkdownViewer() {
  if (!mdViewer) return;
  mdViewer.hidden = true;
  clearViewerBody();
  clearErrorStatus();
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
      .then((res) => {
        nativeNotice(NATIVE_SAVED + ((res && res.filename) || name));
        triggerHaptic();
      })
      .catch(reportSaveError);
    return;
  }
  anchorDownload(new Blob([text], { type: 'text/plain;charset=utf-8' }), name);
  triggerHaptic();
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
function originalFileHint(entry) {
  return entry === 'files' ? '请从已保存原文件打开' : '请用「下载原文」导出完整文件';
}
function copyLimitMessage(state, bytes) {
  // 原生无法查询总长时，size 可能只是读取的前缀长度。
  const size = bytes ?? (state.sizeKnown ? state.size : null);
  const prefix = Number.isFinite(size) && size > 0 ? '文件 ' + fmtSize(size) + '，' : '';
  return prefix + '超过复制上限 1 MB，' + originalFileHint(state.entry);
}
/** C4：外部入口的原生剪贴板（≤1 MiB，写后回读自检）。返回 true = 已接手，调用方别再走通用复制。 */
function copyExternalOriginalNative() {
  const plugin = nativePluginObject();
  if (!plugin || typeof plugin.copyPendingOriginal !== 'function') return false;
  const state = viewerState;
  plugin
    .copyPendingOriginal()
    .then((res) => {
      if (viewerState !== state) return;
      if (!res || !res.copied) {
        setStatus(res?.reason === 'too_large' ? copyLimitMessage(state, res.bytes) : '复制失败 —— 请用「下载原文」', true);
        return;
      }
      flashCopied(mdViewerCopy);
      triggerHaptic();
      setStatus(res.verified
        ? '已复制原文（' + res.chars + ' 字符，回读校验通过）'
        : '复制后回读不一致 —— 请用「下载原文」复核', !res.verified, res.verified ? 'check' : '');
    })
    .catch(() => {
      if (viewerState === state) setStatus('复制失败 —— 请用「下载原文」', true);
    });
  return true;
}
/** 页面内文本（转换 / 文件 Tab）：走通用复制，成功反馈 = 对勾 + 浮层（不写状态行，避免三套同现）。 */
function copyViewerText() {
  if (viewerState.truncated) {
    showToast(copyLimitMessage(viewerState), true);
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
  triggerHaptic();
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
    .catch(reportSaveError);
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
export function initMarkdownViewer() {
  if (!mdViewer) return;
  if (mdViewerClose) mdViewerClose.addEventListener('click', closeMarkdownViewer);
  if (mdViewerCopy) mdViewerCopy.addEventListener('click', copyViewerRaw);
  if (mdViewerDownload) mdViewerDownload.addEventListener('click', downloadViewerRaw);
  mdViewerPreview?.addEventListener('click', () => renderViewerMode('preview'));
  mdViewerRaw?.addEventListener('click', () => renderViewerMode('raw'));
  mdViewer.addEventListener('keydown', onViewerKeydown);
}
