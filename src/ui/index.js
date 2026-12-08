/* src/ui/index.js —— UI 域纯重导出桶（卡 092 · 零可执行语句，导出面与原 src/ui.js 34 符号逐一等价） */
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
