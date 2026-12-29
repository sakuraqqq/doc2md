import { initLanguage } from './language.js';
import { diagBoot } from './diag.js';
import { $, mdViewer, searchPage } from './dom.js';
import { closeClearDialog, closeSearchPage, filesEls, initHistoryUI, paintSearchButton, paintSearchSummary, paintSessionResult, recordHistory, refreshFilesPanel, saveSummary, searchRecordButton, shareMimeOf, showingResultSearch } from './files.js';
import { DOWNLOAD_DIR_PATH, isHapticEnabled, setHapticEnabled } from './native.js';
import { setStatus } from './notice.js';
import { closeRowMenu, initResultsControls } from './results.js';
import { initRipple } from './ripple.js';
import { exportDiagLog } from './save.js';
import { state as uiState } from './state.js';
import { activateTab, initSwipe, initTabs } from './tabs.js';
import { applyTheme, initTheme, storedTheme } from './theme.js';
import { closeMarkdownViewer, initMarkdownViewer } from './viewer.js';

// 按屏幕叠放顺序复用现有关闭入口：Top Layer(errorDialog) > z:70(clearDialog/actionSheet) > z:60(mdViewer) > z:50(searchPage) > Tab。
// 每次返回只执行命中的第一项。
const BACK_LAYERS = [
  [() => $('#resultErrorDialog')?.open, () => $('#resultErrorDialog').close()],
  [() => $('#clearDialog:not([hidden])'), closeClearDialog],
  [() => uiState.openRowMenu, () => closeRowMenu(true)],
  [() => mdViewer && !mdViewer.hidden, closeMarkdownViewer],
  [() => !searchPage.hidden, closeSearchPage],
  [() => uiState.activeTabName !== 'convert', () => activateTab('convert')],
];
export function back() {
  const layer = BACK_LAYERS.find(([isOpen]) => isOpen());
  if (!layer) return 'exit';
  const [, close] = layer;
  close();
  return 'handled';
}
export function returnToConversion() {
  for (const [isOpen, close] of BACK_LAYERS) if (isOpen()) close();
}
function paintSaveLocation() {
  const el = document.getElementById('saveLocationVal');
  if (el) el.textContent = DOWNLOAD_DIR_PATH;
}
function initHapticSwitch() {
  const sw = document.getElementById('hapticSwitch');
  if (!sw) return;
  sw.setAttribute('aria-checked', String(isHapticEnabled()));
  sw.addEventListener('click', () => {
    const next = !isHapticEnabled();
    setHapticEnabled(next);
    sw.setAttribute('aria-checked', String(next));
  });
}
function initShell() {
  initLanguage(setStatus);
  paintSaveLocation();
  initHapticSwitch();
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
// 在入口连接模块间的回调，避免循环导入。
uiState.activateTab = activateTab;
uiState.closeRowMenu = closeRowMenu;
uiState.closeSearchPage = closeSearchPage;
uiState.filesEls = filesEls;
uiState.paintSearchButton = paintSearchButton;
uiState.paintSearchSummary = paintSearchSummary;
uiState.paintSessionResult = paintSessionResult;
uiState.recordHistory = recordHistory;
uiState.refreshFilesPanel = refreshFilesPanel;
uiState.saveSummary = saveSummary;
uiState.searchRecordButton = searchRecordButton;
uiState.shareMimeOf = shareMimeOf;
uiState.showingResultSearch = showingResultSearch;

initShell();
