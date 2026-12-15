/* src/ui/results.js —— 由 src/ui.js 结构拆分（卡 092 · 零行为改动） */
import { diag } from './diag.js';
import { $, actionSheet, actionSheetBackdrop, actionSheetList, actionSheetPanel, actionSheetTitle, batchBar, batchClose, batchCopy, batchCount, batchSave, batchSpacer, fileInput, hintEl, pickBtn, pickerTitle, resultsCount, resultsEl, resultsPanel, searchInput, selectAllBtn, selectAllEl, selectedCountEl } from './dom.js';
import { makeEl, metaText, prefersReducedMotion, renderHighlightedText, truncatePreview } from './fmt.js';
import { DOWNLOAD_DIR_DISPLAY, isAndroidRuntime, nativePluginObject, triggerHaptic } from './native.js';
import { copyText, nativeNotice, renderNotice, setStatus, showToast } from './notice.js';
import { downloadEmbeddedMarkdown, downloadMarkdown, downloadZip, saveAllArtifacts } from './save.js';
import { state as uiState } from './state.js';
import { openMarkdownViewer } from './viewer.js';

/** 转换结果列表状态（卡 058 返工 R2）：行 = 数据模型；选择状态按行 id 清理。 */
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
/** 唯一关闭与焦点归还入口（卡 090 重构：统一 Esc / 遮罩 / 下滑 / back / 重复点击触发器五处路径）。 */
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
export function updateResultsChrome() {
  /* 结果数量决定「转换页搜索图标」是否出现 */
  uiState.paintSearchButton(uiState.filesEls());
  const hasResults = resultRows.length > 0;
  resultsPanel.hidden = !hasResults;
  uiState.paintSessionResult();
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
    await saveAllArtifacts(rows.map((row) => ({
      text: row.text,
      fileName: row.file.name,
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
  triggerHaptic();
}
export function initResultsControls() {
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
  triggerHaptic();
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
  const mime = sharing ? uiState.shareMimeOf({ kind: 'md' }) : 'text/markdown';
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
export const ROW_ENTER_BUDGET_MS = 380;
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
export function markRowEnter(el, index, batch) {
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
  // ⚠️ 这里不滚（2026-10-18 真机反馈：多选时每完成一个就滚一次）—— 批次结束由 renderBatchSave 定位一次。
}
