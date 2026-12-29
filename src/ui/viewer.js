import { t, msg } from '../i18n.js';
import { setLabel, setText } from './language.js';
import { mountPreview } from '../markdown-preview.js';
import { mdViewer, mdViewerBody, mdViewerClose, mdViewerCopy, mdViewerDownload, mdViewerExt, mdViewerName, mdViewerPreview, mdViewerRaw, searchInput, searchPage } from './dom.js';
import { anchorDownload, clearCopiedFlash, flashCopied, fmtSize, truncatePreview } from './fmt.js';
import { isNativeRuntime, NATIVE_LIMIT, savedFolder, savedNotice, nativePluginObject, nativeSavePlugin, triggerHaptic } from './native.js';
import { clearErrorStatus, copyText, nativeNotice, setStatus, showToast } from './notice.js';
import { reportSaveError } from './save.js';
import { state as uiState } from './state.js';

/** 原文视图只读，切换预览不修改文档。复制和下载始终从原文取值。 */
let viewerState = null;
let viewerTrigger = null;
// 关闭与切换模式时都释放正文及续渲染按钮持有的原文，避免隐藏的查看器常驻整篇 DOM。
function clearViewerBody() {
  mdViewerBody?.replaceChildren();
}
/** 读取失败时在查看器内显示错误，避免遮住状态栏后只剩空白。 */
function renderViewerError(msg) {
  const box = document.createElement('div');
  box.className = 'md-preview md-preview-error';
  setText(box, msg);
  mdViewerBody.appendChild(box);
  mdViewerBody.dataset.mode = 'error';
}
function renderViewerPreview() {
  const box = document.createElement('div');
  box.className = 'md-preview';
  try {
    mountPreview(box, viewerState.text, { breaks: viewerState.breaks === true });
  } catch (e) {
    box.className = 'md-preview md-preview-error';
    setText(box, () => t('预览渲染失败：{reason}', { reason: t(e?.message || '未知错误') }));
  }
  mdViewerBody.appendChild(box);
}
function renderViewerRaw() {
  if (viewerState.truncated) {
    // 预览已截断时显示获取全文的办法，不能把截断内容放进只读文本框冒充全文。
    const box = document.createElement('div');
    box.className = 'md-preview md-preview-error';
    setText(box, () => t('全文未加载（文件过大）—— {hint}（复制上限 1 MB）。', { hint: originalFileHint(viewerState.entry) }));
    mdViewerBody.appendChild(box);
    return;
  }
  const ta = document.createElement('textarea');
  ta.className = 'md md-viewer-raw';
  ta.readOnly = true;
  // 文件页历史记录和完整加载的外部文件都用 fullText，原文视图不再截断已读取的文本。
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
// 历史文件已经保存在本机，无需再次下载。转换结果下载 Markdown，外部文件下载原文。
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
  if (mdViewerExt) mdViewerExt.hidden = !(actions.copy || actions.download);
  if (mdViewerCopy) {
    mdViewerCopy.hidden = !actions.copy;
    setLabel(mdViewerCopy, 'aria-label', actions.copyLabel);
    setLabel(mdViewerCopy, 'title', actions.copyLabel);
  }
  if (mdViewerDownload) {
    mdViewerDownload.hidden = !actions.download;
    setLabel(mdViewerDownload, 'aria-label', actions.downloadLabel);
    setLabel(mdViewerDownload, 'title', actions.downloadLabel);
  }
}
function markdownNameOf(name) {
  const base = String(name || 'document');
  const dot = base.lastIndexOf('.');
  return (dot > 0 ? base.slice(0, dot) : base) + '.md';
}
function resetViewerStatus(error) {
  const viewerStatus = document.getElementById('mdViewerStatus');
  if (!viewerStatus) return;
  setText(viewerStatus, error);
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
const EXTERNAL_ERROR_TEXT = {
  no_access: '无法读取该文件（文件管理器未授予读取权限）',
  empty: '文件内容为空（0 字节）',
  binary: '这不是文本文件，暂不支持打开',
  too_large: '文件超过 50 MB 上限，暂不支持打开',
  read_failed: '读取文件失败，请重试',
};
// 仅显示时统一换行，不做 trim，也不去掉 BOM。复制和下载回退到网页处理时仍用未归一化的 raw。
export function normalizeExternalText(text) {
  return String(text == null ? '' : text).replace(/\r\n?/g, '\n');
}
function looksLikeMarkdown(name) {
  return /\.(md|markdown)$/i.test(String(name || ''));
}
/** 转换结果下载和外部文件无法流式保存时的全文下载共用此处。原生端用 saveText，浏览器用 <a download>。 */
function saveExternalText(name, text) {
  const plugin = nativeSavePlugin();
  if (plugin) {
    plugin
      .saveText({ filename: name, text: text, mime: 'text/plain;charset=utf-8' })
      .then((res) => {
        nativeNotice(savedNotice(res?.filename || name, res));
        triggerHaptic();
      })
      .catch(reportSaveError);
    return;
  }
  if (isNativeRuntime()) return nativeNotice(NATIVE_LIMIT.noPlugin, true);
  anchorDownload(new Blob([text], { type: 'text/plain;charset=utf-8' }), name);
  triggerHaptic();
}
const MAX_PREVIEW_CHARS = 4 * 1024 * 1024;
let lastExternalSeq = 0;
/** 连续打开多个文件时，忽略比当前文件更早的回包，兼容不带序号的旧插件。 */
function acceptExternalSeq(p) {
  if (typeof p.seq !== 'number') return true;
  if (p.seq < lastExternalSeq) return false;
  lastExternalSeq = Math.max(lastExternalSeq, p.seq);
  return true;
}
/** 旧壳可能传回全文，页面也要限制预览长度并保留完整代理对。 */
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
// Markdown 扩展名优先预览。其余文件在 MIME 为空或 text/plain 时默认打开原文。
function presentExternal(name, raw, preview, truncated, mime, size, sizeKnown) {
  const plain = !looksLikeMarkdown(name) && (mime === 'text/plain' || mime === '');
  const mode = plain ? 'raw' : 'preview';
  openMarkdownViewer(
    { fileName: name, text: preview, raw: truncated ? null : raw, truncated: truncated,
      size: typeof size === 'number' ? size : null, sizeKnown: sizeKnown === true,
      external: true, fullText: !truncated, defaultMode: mode },
    null
  );
  // 仅调试版记录查看器实际显示的状态。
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
  setStatus(msg(truncated ? '已打开（大文件：仅预览前 4 Mi 字符）：{name}' : '已打开：{name}', { name }));
  return { ok: true, mode: mode, truncated: truncated };
}
function originalFileHint(entry) {
  return t(entry === 'files' ? '请从已保存原文件打开' : '请用「下载原文」导出完整文件');
}
function copyLimitMessage(state, bytes) {
  // 原生无法查询总长时，size 可能只是读取的前缀长度。
  const size = bytes ?? (state.sizeKnown ? state.size : null);
  const source = Number.isFinite(size) && size > 0 ? '文件 {size}，超过复制上限 1 MB，{hint}' : '超过复制上限 1 MB，{hint}';
  return () => t(source, { size: fmtSize(size), hint: originalFileHint(state.entry) });
}
/** 原生端接手复制后不再尝试网页剪贴板，避免超限后误复制预览片段。 */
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
        ? msg('已复制原文（{count} 字符，回读校验通过）', { count: res.chars })
        : '复制后回读不一致 —— 请用「下载原文」复核', !res.verified, res.verified ? 'check' : '');
    })
    .catch(() => {
      if (viewerState === state) setStatus('复制失败 —— 请用「下载原文」', true);
    });
  return true;
}
/** 复制完整原文，不能从可能截断的预览框里取值。 */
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
  // 只有系统打开的文件才对应原生端暂存的原文。
  if (viewerState.entry === 'external' && copyExternalOriginalNative()) return;
  copyViewerText();
}
function handleSavedOriginal(res, expected) {
  const bytes = (res && res.bytes) || 0;
  if (expected >= 0 && bytes !== expected) {
    setStatus(msg('保存校验失败：写入 {bytes} B ≠ 源 {expected} B', { bytes, expected }), true);
    return;
  }
  nativeNotice(() => t('已保存原文：{name}（{size}，字节数校验通过） · {folder}', {
    name: res?.filename || '', size: fmtSize(bytes), folder: savedFolder(res),
  }));
  triggerHaptic();
}
function saveNativeOriginal() {
  const plugin = nativePluginObject();
  if (!plugin || typeof plugin.savePendingOriginal !== 'function') {
    setStatus('大文件仅支持在原生壳中「下载原文」', true);
    return;
  }
  const expected = viewerState && viewerState.sizeKnown ? viewerState.size : -1;
  plugin
    .savePendingOriginal()
    .then(res => handleSavedOriginal(res, expected))
    .catch(reportSaveError);
}
function downloadViewerRaw() {
  if (!viewerState) return;
  // 优先通过 URI 流式保存，避免全文过桥。只有预览片段时禁止回退到文本下载。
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
  if (viewerState.entry === 'convert' && viewerState.downloadAssets) {
    viewerState.downloadAssets(mdViewerDownload);
    return;
  }
  saveExternalText(markdownNameOf(viewerState.fileName), viewerState.text);
}
function onViewerKeydown(e) {
  if (e.key !== 'Escape') return;
  e.preventDefault();
  closeMarkdownViewer();
}
export function initMarkdownViewer() {
  document.addEventListener('localechange', () => {
    if (!viewerState || viewerState.error) return;
    const scroll = mdViewerBody.scrollTop;
    renderViewerMode(mdViewerBody.dataset.mode);
    mdViewerBody.scrollTop = scroll;
  });
  if (!mdViewer) return;
  if (mdViewerClose) mdViewerClose.addEventListener('click', closeMarkdownViewer);
  if (mdViewerCopy) mdViewerCopy.addEventListener('click', copyViewerRaw);
  if (mdViewerDownload) mdViewerDownload.addEventListener('click', downloadViewerRaw);
  mdViewerPreview?.addEventListener('click', () => renderViewerMode('preview'));
  mdViewerRaw?.addEventListener('click', () => renderViewerMode('raw'));
  mdViewer.addEventListener('keydown', onViewerKeydown);
}
