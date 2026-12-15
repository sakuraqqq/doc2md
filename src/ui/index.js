/* 先加载 shell.js 初始化界面，再导出各模块接口。 */
import './shell.js';
export { $, dropzone, fileInput, hintEl } from './dom.js';
export { nativeSavePlugin, nativeBinaryPlugin, isAndroidRuntime } from './native.js';
export { buildDiagLog } from './diag.js';
export { fmtSize, truncatePreview } from './fmt.js';
export { setStatus, nextPaint, preflightNotice, copyText } from './notice.js';
export { applyTheme, switchTheme } from './theme.js';
export { normalizeExternalText, openExternalDocument } from './viewer.js';
export { exportDiagLog, saveTextArtifact, downloadMd, saveAllArtifacts, downloadZip, getEmbedMaxBytes, setEmbedMaxBytes, downloadMdEmbedded } from './save.js';
export { activateTab } from './tabs.js';
export { renderBatchSave, renderResult } from './results.js';
export { refreshFilesPanel, shareMimeOf, saveSummary, recordHistory } from './files.js';
export { back } from './shell.js';
