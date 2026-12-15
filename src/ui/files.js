/* src/ui/files.js —— 由 src/ui.js 结构拆分（卡 092 · 零行为改动） */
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
import { DOWNLOAD_DIR_PATH, nativePluginObject, triggerHaptic } from './native.js';
import { nativeNotice, setStatus } from './notice.js';
import { ROW_ENTER_BUDGET_MS, closeRowMenu, markRowEnter, resultRows, updateResultsChrome } from './results.js';
import { state as uiState } from './state.js';
import { openMarkdownViewer } from './viewer.js';

/* ── 卡 060 / 2-5：转换历史库（文件页 + 保留开关 + 清除 + 上次转换同源） ────────────────
 * 数据面全部在 src/history-store.js（schema / 200 FIFO / 原子写 / 搜索 / keep）；本段只做 DOM 与原生动作。
 * 口径（2026-10-22 拍板）：只列本 App 转过的文件（⛔ 读全局 Download）；⛔ 新增权限；
 *   只删记录、⛔ 删已下载文件；失效行保留到用户「移除记录」。
 */

let filesCleared = false;
let checkFailed = false;
let sessionLast = null;
let invalidByUri = new Set();
let checkErrorByUri = new Set();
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
export function paintSearchButton(el) {
  if (!el.searchBtn) return;
  el.searchBtn.hidden = !(uiState.activeTabName === 'files' || (uiState.activeTabName === 'convert' && resultRows.length > 0));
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
      triggerHaptic();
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
let searchOpenRequest = 0;
export function searchRecordButton(id) {
  return searchList.querySelector('[data-id="' + CSS.escape(id) + '"] .file-main');
}
export function showingResultSearch() {
  return resultsPanel.parentElement === searchResults;
}
export function paintSearchSummary(count, query, readError) {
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
        setStatus('清除失败：' + ((r && r.error) || '未知错误'), true);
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
        setStatus('保留开关保存失败：' + ((r && r.error) || '未知错误'), true);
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
  if (counts.md > 0) parts.push(counts.md + ' 个 .md');
  if (counts.embedded > 0) parts.push(counts.embedded + ' 个内嵌图片 .md');
  if (counts.zip > 0) parts.push(counts.zip + ' 个含图 .zip');
  return parts.join('、');
}
/** 批量保存汇总句（纯函数；无附件时保持原口径，R2-03 的原因后缀不得丢） */
export function saveSummary(ok, failed, where, note, counts) {
  const detail = batchDetailText(counts);
  let base;
  if (failed === 0) {
    base = detail
      ? '已保存 ' + ok + ' 个文件（' + detail + '）到「' + where + '」'
      : '已保存 ' + ok + ' 个 .md 到「' + where + '」';
  } else {
    const okPart = detail ? ok + ' 个（' + detail + '）' : ok + ' 个';
    base = '已保存 ' + okPart + ' / ' + failed + ' 个失败（共 ' + (ok + failed) + ' 个）';
  }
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
    uiState.recordSkipNote = '未记入历史（需 Android 10+）';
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
