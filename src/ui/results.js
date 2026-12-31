import { reportText } from './report.js';
import { msg, t, locale } from '../i18n.js';
import { setLabel, setText } from './language.js';
import { diag } from './diag.js';
import { $, actionSheet, actionSheetBackdrop, actionSheetList, actionSheetPanel, actionSheetTitle, batchBar, batchClose, batchCopy, batchCount, batchSave, batchSpacer, fileInput, hintEl, pickBtn, pickerTitle, resultsCount, resultsEl, resultsPanel, searchInput, selectAllBtn, selectAllEl, selectedCountEl } from './dom.js';
import { makeEl, metaText, prefersReducedMotion, renderHighlightedText, truncatePreview } from './fmt.js';
import { ACCESS_LOST, savedFolder, isAndroidRuntime, nativePluginObject, triggerHaptic } from './native.js';
import { copyText, nativeNotice, renderNotice, setStatus, showToast } from './notice.js';
import { downloadEmbeddedMarkdown, downloadMarkdown, downloadZip, saveAllArtifacts } from './save.js';
import { state as uiState } from './state.js';
import { openMarkdownViewer } from './viewer.js';

/** 每行保留转换结果和勾选状态。搜索和批量操作共用这份列表，筛选只改变可见性。 */
export const resultRows = [];
let nextRowId = 1;
let batchCopyPending = false;
let batchSavePending = false;
const SHEET_DISMISS_PX = 72;
const SHEET_DISMISS_V = 0.55;
let sheetSettleTimer = null;
let sheetDrag = null;
function clearSheetSettleTimer() {
  if (!sheetSettleTimer) return;
  clearTimeout(sheetSettleTimer);
  sheetSettleTimer = null;
}
// 操作面板入场结束后去掉 transform，避免文字停在小数像素上。拖拽期间仍需保留位移。
function scheduleSheetSettled() {
  clearSheetSettleTimer();
  if (!actionSheet || !actionSheetPanel) return;
  const finish = () => {
    clearSheetSettleTimer();
    if (uiState.openRowMenu && actionSheet.classList.contains('open') && !actionSheet.classList.contains('dragging')) {
      actionSheet.classList.add('settled');
    }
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
function resetSheetVisualState() {
  if (actionSheetPanel) actionSheetPanel.style.transform = '';
  if (actionSheetBackdrop) actionSheetBackdrop.style.opacity = '';
}
/** Esc、遮罩、下滑、返回和再次点击触发器都从这里关闭并归还焦点。 */
export function closeRowMenu(restoreFocus = false) {
  if (!uiState.openRowMenu) return;
  const { btn } = uiState.openRowMenu;
  clearSheetSettleTimer();
  sheetDrag = null;
  if (actionSheet) {
    actionSheet.hidden = true;
    actionSheet.classList.remove('open', 'settled', 'dragging');
  }
  resetSheetVisualState();
  if (actionSheetList) actionSheetList.replaceChildren();
  btn.setAttribute('aria-expanded', 'false');
  uiState.openRowMenu = null;
  if (restoreFocus && btn.isConnected) btn.focus({ preventScroll: true });
}
function syncBatchActions() {
  const hasSelectedSuccess = selectedSuccessRows().length > 0;
  batchCopy.disabled = batchCopyPending || !hasSelectedSuccess;
  batchSave.disabled = batchSavePending || !hasSelectedSuccess;
}
function selectionText(el, source, count) {
  const number = t('{count}', { count });
  const [before, after] = t(source, { count }).split(number);
  el.textContent = number;
  el.parentNode.replaceChildren(before, el, after);
}
function syncBatchBar() {
  const selected = selectedRows();
  selectionText(selectedCountEl, '已选择 {count} 个', selected.length);
  selectionText(batchCount, '已选择 {count} 个文件', selected.length);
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
  selectAllBtn.textContent = t(all ? '取消全选' : '全选');
}
function paintSearchChrome() {
  const searching = uiState.showingResultSearch();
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
  if (searching) uiState.paintSearchSummary(visibleCount, query);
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
// 结果页在处理结束后隐藏普通状态栏，页头需持续显示当前列表的降级件数。
function resultSummary() {
  const count = resultRows.length;
  const partial = resultRows.filter(row => row.result.meta.integrity?.status === 'partial').length;
  const failed = resultRows.filter(row => !row.success && !row.result.meta.skipped).length;
  if (resultRows.some(row => row.file.archive)) {
    const skipped = resultRows.filter(row => row.result.meta.skipped).length;
    const summary = t('{ok} 成功 / {failed} 失败 / {skipped} 跳过', { ok: count - failed - skipped, failed, skipped });
    return partial ? summary + t('（{count} 个部分成功）', { count: partial }) : summary;
  }
  if (!partial) return t('已完成 {count} 个文件', { count });
  return failed
    ? t('已完成 {count} 个文件 · {partial} 个部分成功 · {failed} 个失败', { count, partial, failed })
    : t('已完成 {count} 个文件 · {partial} 个部分成功', { count, partial });
}
export function updateResultsChrome() {
  uiState.paintSearchButton(uiState.filesEls());
  const hasResults = resultRows.length > 0;
  resultsPanel.hidden = !hasResults;
  uiState.paintSessionResult();
  hintEl.style.display = 'none';
  document.body.classList.toggle('has-results', hasResults);
  syncOrionStage(hasResults);
  paintSearchChrome();
  if (pickerTitle) pickerTitle.textContent = t(hasResults ? '继续添加文档' : '选择文档');
  if (pickBtn) pickBtn.textContent = t(hasResults ? '继续添加文档' : '选择文件');
  resultsCount.textContent = resultSummary();
  syncSelectAll();
  syncBatchBar();
}
function setRowSelected(row, on, defer) {
  const changed = row.selected !== on;
  row.selected = on;
  row.checkbox.checked = on;
  row.el.classList.toggle('selected', on);
  if (!defer) {
    updateResultsChrome();
    if (changed) triggerHaptic();
  }
}
function toggleAllVisible(on) {
  let changed = false;
  for (const row of resultRows) {
    if (row.success && !row.el.hidden) {
      if (row.selected !== on) changed = true;
      setRowSelected(row, on, true);
    }
  }
  updateResultsChrome();
  if (changed) triggerHaptic();
}
function clearSelection() {
  for (const row of resultRows) setRowSelected(row, false, true);
  updateResultsChrome();
}
async function copySelected() {
  const rows = selectedSuccessRows();
  if (!rows.length) return;
  // 多选复制时按文件名分段，避免相邻文件的正文混在一起。
  const text = rows.length === 1
    ? rows[0].text
    : rows.map((r) => '===== ' + r.file.name + ' =====\n\n' + r.text).join('\n\n');
  batchCopyPending = true;
  syncBatchActions();
  try {
    await copyText(text, batchCopy);
    setStatus(rows.length > 1 ? msg('已复制 {count} 个文件的内容（按文件名分段）', { count: rows.length }) : '已复制 1 个文件的内容', false, 'check');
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
    await saveAllArtifacts(rows.map((row) => ({
      text: row.text,
      fileName: row.saveName,
      assets: row.result?.meta?.assets || [],
      row,
    })));
  } catch {
    setStatus('批量保存失败', true);
  } finally {
    batchSavePending = false;
    syncBatchActions();
  }
}
/** 批次结束后才定位末行，已完全可见就不滚动。 */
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
  triggerHaptic();
}
export function initResultsControls() {
  document.addEventListener('localechange', updateResultsChrome);
  // 在捕获阶段记录本批文件和顺序，等 change 回调重置输入框时 FileList 就清空了。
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
  syncBatchBar();
  document.addEventListener('click', (e) => {
    if (uiState.openRowMenu && !e.target.closest('.sheet') && !e.target.closest('.row-menu-btn')) closeRowMenu();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && uiState.openRowMenu) closeRowMenu(true);
  });
}
function showResultError(row, copyFailed = false) {
  const dialog = $('#resultErrorDialog');
  if (dialog.open) return;
  $('#resultErrorFile').textContent = row.file.name;
  setText($('#resultErrorText'), () => reportText(row.result.error));
  $('#resultErrorCopyHint').hidden = !copyFailed;
  row.menuBtn.focus({ preventScroll: true });
  dialog.showModal();
}
async function copyResultError(row) {
  row.menuBtn.focus({ preventScroll: true });
  try {
    await copyText(reportText(row.result.error));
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
  triggerHaptic();
  const next = resultRows.slice(index).find((item) => !item.el.hidden) ||
    resultRows.findLast((item) => !item.el.hidden);
  (next?.menuBtn || pickBtn).focus({ preventScroll: true });
}
function reportMarkdownAction(res, sharing, name) {
  if (res?.ok === true) {
    setStatus(msg(sharing ? '已打开分享：{name}' : '已打开外部应用选择器：{name}', { name }));
    return;
  }
  let message;
  if (res?.error === 'access_lost') message = ACCESS_LOST;
  else if (res?.error === 'no_app') message = sharing ? '没有可用的应用分享此文件' : '没有可用的应用打开此文件';
  else message = sharing ? '分享失败，请重新下载 .md 后再试' : '打开失败，请重新下载 .md 后再试';
  nativeNotice(message, true);
}
async function actOnSavedMarkdown(row, action) {
  const sharing = action === 'share';
  const saved = row.savedMarkdown;
  const folder = () => savedFolder(saved);
  if (!saved) {
    nativeNotice(sharing ? '请先下载 .md，再分享' : '请先下载 .md，再打开', true);
    return;
  }
  const { uri, name } = saved;
  if (typeof uri !== 'string' || !uri.startsWith('content://')) {
    nativeNotice(() => t(sharing ? '当前系统无法分享此文件，请在「{folder}」中找到文件后操作' : '当前系统无法打开此文件，请在「{folder}」中找到文件后操作', { folder: folder() }), true);
    return;
  }
  const plugin = nativePluginObject();
  if (typeof plugin?.[action] !== 'function') {
    nativeNotice(() => t(sharing ? '此版本暂不支持系统分享，请在「{folder}」中操作' : '此版本暂不支持系统打开，请在「{folder}」中操作', { folder: folder() }), true);
    return;
  }
  const mime = sharing ? uiState.shareMimeOf({ kind: 'md' }) : 'text/markdown';
  let res;
  try {
    res = await plugin[action]({ uri, mime, name });
  } catch {
    res = null;
  }
  reportMarkdownAction(res, sharing, name);
}
// 三个转换预览入口都保留当前结果的附件下载动作。查看器不接管资产或改变预览加载策略。
function openResultViewer(row, trigger) {
  const assets = row.result.meta.assets;
  const state = { fileName: row.file.name, text: row.text, entry: 'convert' };
  // 图片 OCR 输出是逐行纯文本，预览保留行界；复制和下载仍使用原文。
  if (row.result.meta.type === 'image') state.breaks = true;
  if (assets?.length) {
    state.downloadAssets = (btn) => downloadEmbeddedMarkdown(row.text, row.saveName, assets, btn, row);
  } else if (row.file.archive) {
    state.downloadAssets = () => downloadMarkdown(row.text, row.saveName, row);
  }
  openMarkdownViewer(state, trigger);
}
/** 各结果行共用行外的 #actionSheet，避免菜单被父容器裁剪或被行内层叠上下文遮挡。 */
function buildRowMenuItems(row) {
  const nodes = [];
  const add = (label, fn, cls) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'menuitem');
    if (cls) btn.className = cls;
    setText(btn, label);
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
    add('查看 Markdown', () => openResultViewer(row, row.menuBtn));
    add('复制 Markdown', (btn) => {
      copyText(row.text, btn)
        .then(() => {
          setStatus(msg('已复制：{name}', { name: row.file.name }), false, 'check');
          showToast(msg('已复制：{name}', { name: row.file.name }), false, 'check');
        })
        .catch(() => {
          setStatus('复制失败：剪贴板不可用', true);
          showToast('复制失败：剪贴板不可用', true);
        });
    });
    addSep();
    const assets = row.result.meta.assets || [];
    if (assets.length) add('下载 .md + 图片（zip）', (btn) => { downloadZip(row.text, row.saveName, assets, btn); });
    add(assets.length ? '下载 .md（图片内嵌）' : '下载 .md', (btn) => {
      if (assets.length) downloadEmbeddedMarkdown(row.text, row.saveName, assets, btn, row);
      else downloadMarkdown(row.text, row.saveName, row);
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
  if (!uiState.openRowMenu || e.touches.length !== 1 || !actionSheetPanel) return;
  if (actionSheetPanel.scrollTop > 0) return;
  const t = e.touches[0];
  sheetDrag = { id: t.identifier, y0: t.clientY, dy: 0, t0: performance.now(), active: false };
}
function applySheetDragOffset(dy) {
  clearSheetSettleTimer();
  sheetDrag.active = true;
  sheetDrag.dy = dy;
  actionSheet.classList.remove('settled');
  actionSheet.classList.add('dragging');
  actionSheetPanel.style.transform = 'translateY(' + dy + 'px)';
  if (actionSheetBackdrop) actionSheetBackdrop.style.opacity = String(Math.max(0.15, 1 - dy / 320));
}
function onSheetTouchMove(e) {
  if (!sheetDrag || !uiState.openRowMenu) return;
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
  if (!d || !d.active || !uiState.openRowMenu || !actionSheet || !actionSheetPanel) return;
  actionSheet.classList.remove('dragging');
  const vy = d.dy / Math.max(1, performance.now() - d.t0);
  if (d.dy >= SHEET_DISMISS_PX || (vy >= SHEET_DISMISS_V && d.dy > 24)) {
    closeRowMenu(true);
    return;
  }
  resetSheetVisualState();
  scheduleSheetSettled();
}
function initActionSheet() {
  if (!actionSheet || !actionSheetPanel || !actionSheetBackdrop) return;
  actionSheetBackdrop.addEventListener('click', () => closeRowMenu(true));
  actionSheetPanel.addEventListener('touchstart', onSheetTouchStart, { passive: true });
  actionSheetPanel.addEventListener('touchmove', onSheetTouchMove, { passive: true });
  actionSheetPanel.addEventListener('touchend', onSheetTouchEnd, { passive: true });
  actionSheetPanel.addEventListener('touchcancel', onSheetTouchEnd, { passive: true });
}
function toggleRowMenu(row) {
  if (!actionSheet || !actionSheetPanel || !actionSheetList) return;
  if (uiState.openRowMenu && uiState.openRowMenu.row === row) { closeRowMenu(true); return; }
  closeRowMenu();
  if (actionSheetTitle) actionSheetTitle.textContent = row.file.name;
  actionSheetList.replaceChildren(...buildRowMenuItems(row));
  resetSheetVisualState();
  actionSheet.classList.remove('open', 'settled', 'dragging');
  actionSheet.hidden = false;
  row.menuBtn.setAttribute('aria-expanded', 'true');
  uiState.openRowMenu = { row: row, menu: actionSheet, btn: row.menuBtn };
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
    openResultViewer(row, preview);
  });
  return preview;
}
function makeRowHead(row) {
  const head = makeEl('div', 'card-head');
  const checkbox = makeEl('input', 'row-select');
  checkbox.type = 'checkbox';
  setLabel(checkbox, 'aria-label', msg('选择 {name}', { name: row.file.name }));
  row.checkbox = checkbox;
  const name = makeEl('span', 'name');
  name.textContent = row.file.name;
  name.title = row.file.name;
  row.nameEl = name;
  const subline = makeEl('div', 'row-subline');
  subline.appendChild(makeEl('span', 'meta', () => metaText(row.file, row.result)));
  if (row.success) subline.appendChild(makeRowPreviewBtn(row));
  head.append(checkbox, name, subline);
  return head;
}
function appendResultNotices(body, { integrity, warnings }) {
  let parent = body;
  if (integrity?.status === 'partial') {
    body.appendChild(makeEl('div', 'partial-notice', '转换完成，但部分内容未能呈现/导出'));
    const details = makeEl('details', 'integrity-details');
    details.appendChild(makeEl('summary', '', '查看降级详情'));
    const shown = new Set(warnings);
    for (const { message } of integrity.issues) {
      if (!shown.has(message)) details.appendChild(makeEl('div', 'issue', () => reportText(message)));
    }
    body.appendChild(details);
    parent = details;
  }
  if (warnings?.length) appendRowNotice(parent, 'warnings', () => warnings.map(reportText).join(locale === 'en' ? '; ' : '；'));
}
function makeRowBody(row) {
  const body = makeEl('div', 'card-body result-row-body');
  if (row.success) {
    // 保留只读的截断预览供页面读取。复制和下载用 row.text 全文。
    const ta = makeEl('textarea', 'md');
    ta.readOnly = true;
    ta.value = truncatePreview(row.text);
    ta.hidden = true;
    ta.setAttribute('aria-hidden', 'true');
    body.appendChild(ta);
  } else {
    appendRowNotice(body, 'warnings row-error', () => reportText(row.result.error));
  }
  appendResultNotices(body, row.result.meta);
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
  setLabel(menuBtn, 'aria-label', msg('更多操作：{name}', { name: row.file.name }));
  menuBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleRowMenu(row); });
  head.appendChild(menuBtn);
  row.menuBtn = menuBtn;
  if (!row.success) return;
  card.addEventListener('click', (e) => {
    if (e.target.closest('button,input,textarea,details')) return;
    openResultViewer(row, card);
  });
}
// 每批共用一个入场起点，后插入的行要扣掉已经过去的时间。
const ROW_ENTER_MS = 240;
const ROW_STAGGER_MS = 30;
const ROW_STAGGER_CAP = 150;
// 在 400ms 总时限内给行插入和首帧调度预留 20ms。
export const ROW_ENTER_BUDGET_MS = 380;
const resultEnterByFile = new WeakMap();
function makeResultEnterBatch(count) {
  return { start: performance.now(), budget: ROW_ENTER_BUDGET_MS, count, rows: [] };
}
/** 用 File 对象关联批次，转换结果交错返回时也能找回原来的行序号。 */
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
function syncResultEnterClock(rows) {
  const start = performance.now();
  for (const row of rows) {
    for (const animation of row.el.getAnimations()) {
      if (animation.animationName === 'rowIn') animation.startTime = start;
    }
  }
}
/** 每完成一份就插入一张卡，让「已完成数」和可见卡片数保持一致。 */
function queueResultEnter(el, enter) {
  const { batch, index } = enter;
  markRowEnter(el, index, batch);
  resultsEl.appendChild(el);
  syncResultEnterClock([{ el, index }]);
}
export function markRowEnter(el, index, batch) {
  if (prefersReducedMotion()) return;
  const elapsed = performance.now() - batch.start;
  const delay = Math.max(0, Math.min(index * ROW_STAGGER_MS, ROW_STAGGER_CAP) - elapsed);
  const remaining = batch.budget - elapsed - delay;
  // 剩余不足 60ms 就直接显示，避免为很短的动画拖长整批时间。
  if (remaining < 60) return;
  const duration = Math.min(ROW_ENTER_MS, remaining);
  el.classList.add('row-enter');
  el.style.animationDelay = delay + 'ms';
  el.style.animationDuration = duration + 'ms';
  // 动画结束或超时都要清除入场样式，避免残留的层叠上下文影响行内控件。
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
  card.className = 'card result-row';
  if (!success) card.classList.add(result.meta.skipped ? 'skipped' : 'failed');
  const row = {
    id: nextRowId++,
    file: file,
    saveName: file.saveName || file.name,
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
/** 诊断记录只保留类型、结果和耗时，不写文件名。 */
function diagConvert(result) {
  const type = result.meta.type || '?';
  diag('convert', (result.error ? 'fail' : 'ok') + ' type=' + type + ' ms=' + (result.meta.elapsedMs || 0));
}
export function renderResult(file, result, retry) {
  const row = createResultRow(file, result);
  const body = row.el.querySelector('.result-row-body');
  if (result.meta.backend === 'byo') body.appendChild(makeEl('div', 'row-sub', 'BYO 识别成功'));
  if (result.meta.byoFailed && retry) {
    const button = makeEl('button', 'row-action byo-retry', '重试 BYO');
    button.type = 'button';
    button.addEventListener('click', async () => {
      button.disabled = true;
      try { await retry(); } finally { button.disabled = false; }
    });
    body.appendChild(button);
  }
  updateResultsChrome();
  diagConvert(result);
  // 逐件滚动会打断阅读，等整批结束再定位末行。
}
