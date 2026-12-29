import { t, msg, locale } from '../i18n.js';
import { setLabel, setText } from './language.js';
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
} from '../history-store.js';
import { $, batchBar, hintEl, resultsPanel, searchBackground, searchClear, searchCount, searchEmpty, searchInput, searchList, searchPage, searchResults, searchStatus } from './dom.js';
import { fmtSize, renderHighlightedText } from './fmt.js';
import { ACCESS_LOST, DOWNLOAD_DIR_PATH, nativePluginObject, triggerHaptic } from './native.js';
import { nativeNotice, setStatus } from './notice.js';
import { ROW_ENTER_BUDGET_MS, closeRowMenu, markRowEnter, resultRows, updateResultsChrome } from './results.js';
import { state as uiState } from './state.js';
import { openMarkdownViewer } from './viewer.js';

// 文件页只读本应用的保存记录，不扫描下载目录。文件失效后保留记录，移除记录不会删除文件。

let filesCleared = false;
let checkFailed = false;
let sessionLast = null;
let invalidByUri = new Set();
let checkErrorByUri = new Map();
export function filesEls() {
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
    setText(el.errorSub, msg('历史文件可能已损坏（{reason}）；已下载的文件不受影响。', { reason: state.error || 'unknown' }));
  }
  if (kind === 'never' && el.emptySub) {
    setText(el.emptySub, unsupportedNote(state.support)
      || '转换并保存后，记录会出现在这里（最多 200 条）；只存记录，不存文件，清除记录不会删除已下载的文件。');
  }
}
function emptyKind(state, shownCount, total) {
  if (state.error) return 'error';
  if (shownCount > 0) return 'list';
  if (total > 0) return 'list';
  if (filesCleared) return 'cleared';
  return 'never';
}
function filesMetaText(records, total) {
  // 核验失败时列表没有失效标记，需说明状态未知，避免让人误以为所有文件都存在。
  if (!total) return '共 0 项';
  const folders = new Set(records.map(r => r.location || DOWNLOAD_DIR_PATH));
  const source = checkFailed ? '共 {count} 项 · 保存在 {folder} · 核验失败，文件状态未知' : '共 {count} 项 · 保存在 {folder}';
  return () => t(source, { count: total, folder: folders.size === 1 ? folders.values().next().value : t('多个目录') });
}
function paintMeta(el, records, total) {
  if (el.meta) setText(el.meta, filesMetaText(records, total));
}
// 文件页入口也适用于无法写入新历史、但仍可读取已有记录的系统。
export function paintSearchButton(el) {
  if (!el.searchBtn) return;
  el.searchBtn.hidden = !(uiState.activeTabName === 'files' || (uiState.activeTabName === 'convert' && resultRows.length > 0));
  el.searchBtn.setAttribute('aria-expanded', String(!searchPage.hidden));
}
// 核验失败时保留列表和重试入口。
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
  setText(el.keepSub, supported
    ? msg('最多 {count} 条；只存记录，不存文件；超过上限自动淘汰最旧记录', { count: HISTORY_LIMIT })
    : unsupportedNote(state.support) || '当前不可用');
}
function paintClear(el, state, supported, total) {
  if (el.clearBtn) {
    const usable = supported && total > 0;
    el.clearBtn.setAttribute('aria-disabled', String(!usable));
    el.clearBtn.disabled = !usable;
  }
  if (!el.clearSub) return;
  setText(el.clearSub, supported
    ? '只删除 App 内的记录，不会删除已经下载的文件'
    : unsupportedNote(state.support) || '当前不可用');
}
function paintChrome(state, total) {
  const el = filesEls();
  const supported = Boolean(state.support && state.support.supported);
  paintMeta(el, state.records, total);
  paintSearchButton(el);
  paintRetry(el, supported);
  paintKeep(el, state, supported);
  paintClear(el, state, supported, total);
}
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
  if (rec.location) parts.push(rec.location);
  if (checkErrorByUri.get(rec.uri) === 'access_lost') parts.push(t('目录授权已失效'));
  else if (invalidByUri.has(rec.uri)) parts.push(t('文件已不存在'));
  else if (checkErrorByUri.has(rec.uri)) parts.push(t('无法确认文件状态'));
  return parts.filter(Boolean).join(' · ');
}
function removeRecord(rec) {
  historyRemove(rec.id)
    .then((r) => {
      if (!r || !r.ok) {
        setStatus(() => t('移除记录失败：{reason}', { reason: t(r?.error || '未知错误') }), true);
        return;
      }
      setStatus('已移除记录（文件未删除）');
      triggerHaptic();
      refreshFilesPanel().catch(() => {});
    })
    .catch(() => setStatus('移除记录失败', true));
}
function makeShareButton(rec, invalid, supported) {
  const share = document.createElement('button');
  share.type = 'button';
  share.className = 'file-share';
  share.innerHTML = FILE_SVG.share;
  setLabel(share, 'aria-label', msg('分享 {name}', { name: rec.name }));
  // 不支持历史操作时同时禁用行按钮。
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
  setLabel(rm, 'aria-label', msg('移除记录 {name}', { name: rec.name }));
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
  setLabel(main, 'aria-label', msg('打开 {name}', { name: rec.name }));
  main.disabled = !supported;
  const name = document.createElement('span');
  name.className = 'file-name';
  renderHighlightedText(name, rec.name, query);
  const meta = document.createElement('span');
  meta.className = 'file-meta' + (invalid ? ' file-invalid' : '');
  setText(meta, () => recordMetaText(rec));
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
  // 文件页只为首次出现的记录播放入场动画，避免返回页面时整列闪动。
  if (uiState.activeTabName !== 'files' || !fresh.length) return;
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
  const enterBatch = { start: performance.now(), budget: ROW_ENTER_BUDGET_MS };
  if (el.list && all.length) {
    for (const rec of all) {
      const row = renderRecordRow(rec, supported);
      rows.push(row);
      el.list.append(row);
    }
  }
  staggerFilesIfNeeded(rows, enterBatch);
  paintChrome(state, all.length);
  paintEmptyStates(state, all.length, all.length);
  if (uiState.activeTabName === 'files') renderSearchPage();
}
async function loadPanelState() {
  const loaded = await historyLoad();
  return (loaded && loaded.state) || historyGetState();
}
function collectCheckResults(results) {
  for (const item of results) {
    if (!item || !item.uri) continue;
    if (item.exists === false) invalidByUri.add(item.uri);
    else if (item.error) checkErrorByUri.set(item.uri, item.error);
  }
}
async function verifyRecords(state) {
  invalidByUri = new Set();
  checkErrorByUri = new Map();
  checkFailed = false;
  if (!(state.support && state.support.supported) || !state.records.length) return;
  const chk = await historyCheck(state.records);
  if (chk && chk.ok) collectCheckResults(chk.results);
  else checkFailed = true;
}
export async function refreshFilesPanel() {
  const state = await loadPanelState();
  await verifyRecords(state);
  renderFilesPanel(state);
  paintSessionResult();
  return state;
}
/** 有记录时定位并高亮本次保存的文件。未记入历史时保留当前结果并说明原因。 */
export function paintSessionResult() {
  const el = document.getElementById('sessionResult');
  if (!el) return;
  if (!sessionLast) {
    el.hidden = true;
    el.onclick = null;
    return;
  }
  el.hidden = false;
  el.classList.toggle('muted', !sessionLast.recorded);
  setText(el, () => t(sessionLast.recorded ? '本次：{name} · 已记入历史 · 点此定位' : '本次：{name} · 未记入历史 · 点此查看原因',
    { name: sessionLast.name || t('（未命名）') }));
  el.onclick = onSessionResultClick;
}
function onSessionResultClick() {
  if (!sessionLast) return;
  if (!sessionLast.recorded) {
    const why = sessionLast.reason || '保留开关已关或未拿到真实文件名';
    setStatus(() => t('本次转换未记入历史：{why}；文件已保存，可在文件管理器中找到', { why: t(why) }), true);
    return;
  }
  uiState.activateTab('files');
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
// 搜索切换或连续点击后，用请求序号忽略迟到的打开结果。
let searchOpenRequest = 0;
export function searchRecordButton(id) {
  return searchList.querySelector('[data-id="' + CSS.escape(id) + '"] .file-main');
}
export function showingResultSearch() {
  return resultsPanel.parentElement === searchResults;
}
export function paintSearchSummary(count, query, readError) {
  setText(searchCount, msg('{count} 条', { count }));
  searchEmpty.hidden = count !== 0;
  if (readError) setText(searchEmpty, '历史记录读取失败');
  else setText(searchEmpty, query ? msg('没有匹配「{query}」的记录', { query }) : '还没有可搜索的文件');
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
  if (uiState.activeTabName === 'convert') {
    // 使用同一组结果节点，预览、行菜单、选择状态和批量操作随结果移入搜索层。
    searchResults.append(resultsPanel, batchBar);
  }
  showSearchPage(true);
  renderSearchPage(true);
  searchInput.focus({ preventScroll: true });
}
export function closeSearchPage(restoreFocus = false) {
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
    if (event.key === 'Escape' && !uiState.openRowMenu) {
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
  if (res?.error === 'access_lost') return ACCESS_LOST;
  if (!res) return '分享失败：未知错误';
  if (res.error === 'no_app') return '没有可用的分享应用';
  return () => t('分享失败：{reason}', { reason: t(res.error || '未知错误') });
}
// QQ 会把 text/markdown 当成文本预览。按通用二进制文件分享才会进入发送文件流程，文件内容不变。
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
    if (!res || res.ok !== true) nativeNotice(shareFailMessage(res), true);
    // 调起分享面板不代表已经发送。
    else setStatus(msg('已打开分享：{name}', { name: rec.name }));

  } catch (e) {
    setStatus(() => t('分享失败：{reason}', { reason: t(e?.message || '未知错误') }), true);
  }
}
async function openZipRecord(plugin, rec) {
  const res = await plugin.openContentUri({ uri: rec.uri, mime: rec.mime || 'application/zip' });
  if (res && res.ok === true) return;
  if (res?.error === 'access_lost') return nativeNotice(ACCESS_LOST, true);
  const msg = res && res.error === 'no_app' ? '没有可用的应用打开该 zip 文件' : () => t('打开失败：{reason}', { reason: t(res?.error || '未知错误') });
  setStatus(msg, true);
}
function showHistoryMarkdown(rec, res, trigger) {
  if (res?.error === 'access_lost') return nativeNotice(ACCESS_LOST, true);
  if (res?.ok !== true) {
    setStatus(() => t('打开失败：{reason}', { reason: t(res?.error || '文件读取失败') }), true);
    return;
  }
  const text = res.text || '';
  openMarkdownViewer({
    fileName: rec.name,
    text,
    raw: text,
    truncated: res.truncated === true,
    size: rec.bytes,
    sizeKnown: true,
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
    if (!outdated()) setStatus(() => t('打开失败：{reason}', { reason: t(e?.message || '未知错误') }), true);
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
export function closeClearDialog() {
  const el = filesEls();
  if (el.dialog) el.dialog.hidden = true;
  const trigger = document.getElementById('clearHistoryBtn');
  if (trigger && typeof trigger.focus === 'function') trigger.focus();
}
function confirmClear() {
  historyClear()
    .then((r) => {
      if (!r || !r.ok) {
        setStatus(() => t('清除失败：{reason}', { reason: t(r?.error || '未知错误') }), true);
        return;
      }
      filesCleared = true;
      closeClearDialog();
      setStatus('历史记录已清除（已下载的文件未删除）');
      triggerHaptic();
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
        setStatus(() => t('保留开关保存失败：{reason}', { reason: t(r?.error || '未知错误') }), true);
        return;
      }
      setStatus(next ? '已开启：新转换会记入历史' : '已关闭：新转换不再记入历史（旧记录保留）');
      renderFilesPanel(historyGetState());
    })
    .catch(() => setStatus('保留开关保存失败', true));
}
function batchDetailText(counts) {
  if (!counts || (!counts.embedded && !counts.zip)) return '';
  const parts = [];
  if (counts.md > 0) parts.push(t('{count} 个 .md', { count: counts.md }));
  if (counts.embedded > 0) parts.push(t('{count} 个内嵌图片 .md', { count: counts.embedded }));
  if (counts.zip > 0) parts.push(t('{count} 个含图 .zip', { count: counts.zip }));
  return parts.join(locale === 'en' ? ', ' : '、');
}
export function saveSummary(ok, failed, where, note, counts) {
  const detail = batchDetailText(counts);
  const args = { ok, failed, count: ok + failed, detail, where: typeof where === 'function' ? where() : t(where) };
  let source;
  if (!ok && failed) source = '{count} 个文件保存失败';
  else if (failed === 0) source = detail ? '已保存 {count} 个文件（{detail}）到「{where}」' : '已保存 {count} 个 .md 到「{where}」';
  else source = detail ? '已保存 {ok} 个（{detail}） / {failed} 个失败（共 {count} 个）' : '已保存 {ok} 个 / {failed} 个失败（共 {count} 个）';
  const base = t(source, args);
  return note ? base + ' · ' + note : base;
}
async function resetHistory() {
  const r = await historyClear();
  if (!r || !r.ok) {
    setStatus(() => t('重置失败：{reason}', { reason: t(r?.error || '未知错误') }), true);
    return;
  }
  filesCleared = false;
  setStatus('历史记录已重置');
  refreshFilesPanel().catch(() => {});
}
/** 区分关闭记录、不支持和写入失败，避免让用户以为文件没存好。 */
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
  // 历史功能需要 Android 10 或更高版本，关闭记录和系统不支持要分别提示。
  if (r && r.skipped === 'unsupported') {
    uiState.recordSkipNote = '未记入历史（需 Android 10+）';
    nativeNotice('已保存，但历史未记录：需 Android 10+（当前系统不支持历史记录）', true);
    return;
  }
  nativeNotice('已保存，但历史记录未写入', true);
}
/** 保存成功后再写历史。批量保存要等每件记录提交完，不能把历史写入失败当成文件保存失败。 */
export function recordHistory(res, kind) {
  if (!res || !res.uri || res.bytes <= 0) return Promise.resolve({ ok: false, skipped: 'invalid' });
  const isZip = kind === 'zip';
  if (!res.filename) {
    // 查不到真实文件名就跳过记录，不能把重名时可能已失效的请求名写进历史。
    sessionLast = { name: '', uri: res.uri, recorded: false, reason: '未拿到真实文件名' };
    nativeNotice('已保存，但历史记录未写入（未拿到真实文件名）', true);
    paintSessionResult(); // 失败也要更新面板，避免显示上次结果
    return Promise.resolve({ ok: false, skipped: 'no-name' });
  }
  sessionLast = { name: res.filename, uri: res.uri, recorded: false, reason: '' };
  return historyAppend({
    name: res.filename,
    uri: res.uri,
    bytes: res.bytes,
    location: res.custom ? res.location : undefined,
    kind: isZip ? 'zip' : 'md',
    mime: isZip ? 'application/zip' : 'text/markdown',
  })
    .then((r) => {
      recordAppendResult(r);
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
      paintSessionResult();
      return { ok: false, error: 'append-failed' };
    });
}
function wireHistoryControls(el) {
  if (el.goConvertCleared) el.goConvertCleared.addEventListener('click', () => uiState.activateTab('convert'));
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
export function initHistoryUI() {
  const el = filesEls();
  if (!el.panel) return;
  wireSearchPage(el.searchBtn);
  wireHistoryControls(el);
  wireClearDialog(el);
  refreshFilesPanel().catch(() => {});
}
