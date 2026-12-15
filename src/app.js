/* 文件入口与事件绑定，接口见 docs/architecture.md。
 * 2026-09-04：多选只转了第一个文件，状态栏还报 0 个。change 回调重置 input 时会清空
 * 实时的 FileList，所以 handleFiles 必须在第一次 await 前复制文件列表。 */
import { initByo } from './ocr-byo.js';
import { convert, registry, MAX_BYTES } from './convert.js';
import { collapseCjkSpaces } from './cjk.js';
import { htmlToMarkdown } from './html2md.js';
import { decodeText, sniff } from './sniff.js';
import {
  back, isAndroidRuntime, setStatus, renderResult, renderBatchSave, dropzone, fileInput, hintEl,
  getEmbedMaxBytes, setEmbedMaxBytes, openExternalDocument, normalizeExternalText, refreshFilesPanel,
  shareMimeOf, saveSummary, recordHistory, saveTextArtifact, saveAllArtifacts,
} from './ui/index.js';
import { mountPreview, renderMarkdown } from './markdown-preview.js';
import * as historyStore from './history-store.js';

/* 卡 068 · A2：等最后一批结束再清除 is-busy。否则快的一批先完成，慢的 OCR 还在跑，界面就显示完成了（D11）。 */
let busyDepth = 0;
let busyTotal = 0;
let busyDone = 0;
let busyOk = 0;
let busyFailed = 0;

function beginBusy(list) {
  busyDepth += 1;
  busyTotal += list.length;
  document.body.classList.add('is-busy');
  setStatus('正在处理 ' + Math.max(1, busyTotal - busyDone) + ' 个文件…');
}

function noteBusyResult(error) {
  busyDone += 1;
  if (error) busyFailed += 1;
  else busyOk += 1;
  if (busyDone < busyTotal) {
    setStatus('正在处理 ' + Math.max(1, busyTotal - busyDone) + ' 个文件…');
  }
}

function endBusy() {
  busyDepth = Math.max(0, busyDepth - 1);
  if (busyDepth > 0) {
    setStatus('正在处理 ' + Math.max(1, busyTotal - busyDone) + ' 个文件…');
    return;
  }
  document.body.classList.remove('is-busy');
  const failed = busyFailed;
  const total = busyTotal;
  setStatus(
    failed === 0
      ? '完成：共 ' + total + ' 个文件。'
      : '完成：' + busyOk + ' 成功 / ' + failed + ' 失败（共 ' + total + ' 个文件）。',
    failed > 0
  );
  busyTotal = 0;
  busyDone = 0;
  busyOk = 0;
  busyFailed = 0;
}

export async function handleFiles(files) {
  const list = Array.from(files || []);
  if (list.length === 0) return;
  hintEl.style.display = 'none';
  /* 卡 068 · A2：处理期间减弱背景，暂停星点呼吸。 */
  beginBusy(list);
  /* 卡 044（A5）：逐件处理，只收集成功项。单件异常由 processOne 处理。 */
  const saved = [];
  try {
    for (const file of list) {
      const r = await processOne(file);
      noteBusyResult(r && r.error);
      if (r && !r.error) {
        saved.push({ fileName: file.name, text: r.markdown });
      }
    }
    renderBatchSave(saved); // 卡 044：批次结束时定位末行。批量保存取当前勾选的结果，见 ui/results.js。
  } finally {
    endBusy();
  }
}

/* R9-1（2026-09-18）：单件失败也返回结果对象（卡 044 之前返回 boolean）。
 * 这样整批能继续，状态栏也不会一直停在「正在处理」。 */
async function processOne(file) {
  try {
    const result = await convert(file);
    renderResult(file, result, () => handleFiles([file]));
    return result;
  } catch (e) {
    const result = {
      markdown: '',
      meta: { name: file.name || '未命名文件', warnings: [] },
      error: '转换失败：' + (e && e.message ? e.message : '未知错误'),
    };
    renderResult(file, result);
    return result;
  }
}

initByo();

/* 拖放 + 选择 */
dropzone.addEventListener('click', () => fileInput.click());
/* 拖放：document 级拦截——防止浏览器默认「下载/打开」被拖入的文件；
 * 页面任意位置均可拖放（不止 dropzone 内）；dragover 默认行为必须连续拦住，否则浏览器会接管 */
window.addEventListener('dragover', (e) => {
  e.preventDefault();
  if (dropzone.contains(e.target)) dropzone.classList.add('over');
});
window.addEventListener('dragleave', () => dropzone.classList.remove('over'));
/* R9-1（2026-09-18）：两条入口都兜住 —— handleFiles 内部已逐文件隔离，这里是最后一道防线
 * （防将来改动重新引入 rejection ⇒ 状态栏卡在「正在处理」）。 */
function safeHandleFiles(files) {
  const p = handleFiles(files);
  if (p && typeof p.catch === 'function') {
    p.catch((e) => setStatus('处理失败：' + (e && e.message ? e.message : '未知错误'), true));
  }
}
window.addEventListener('drop', (e) => {
  e.preventDefault();
  dropzone.classList.remove('over');
  const dropped = e.dataTransfer && e.dataTransfer.files;
  if (dropped && dropped.length) safeHandleFiles(dropped);
});
fileInput.addEventListener('change', () => {
  safeHandleFiles(fileInput.files);
  fileInput.value = '';
});

/* OCR 语言包懒初始化（DD-14）：不再页面加载时预热（避免首载全量拉取）；首次 OCR 时 getOcrWorker 才创建 */

/* 原生返回与契约测试共用。embedMaxBytes 默认 20MB（2026-09-08），
 * Q 会调低上限验证自动切换 zip，免去存放大于 20MB 的样例。
 * R 直接调用 collapseCjkSpaces 检查 OCR 汉字间空格（2026-09-09）。 */
window.__doc2md = {
  convert,
  sniff,
  registry,
  back,
  htmlToMarkdown,
  decodeText,
  MAX_BYTES,
  collapseCjkSpaces,
  renderMarkdown,
  mountPreview,
  get embedMaxBytes() { return getEmbedMaxBytes(); },
  set embedMaxBytes(n) { setEmbedMaxBytes(n); },
  openExternal: openExternalDocument,
  normalizeExternalText: normalizeExternalText,
  /* A11 / R2-03 测试缝：批量保存汇总句（纯函数） */
  saveSummary,
  /* A10 / R2-01 测试缝：真实 recordHistory 路径（用于可见/点击断言） */
  __recordHistory: recordHistory,
  /* A11 / F-02 测试缝：真实单件保存路径（native 桩 + support=false 验证终态文案） */
  __saveTextArtifact: saveTextArtifact,
  /* F4-03 测试缝：真实批量保存路径（saveSummary + 未记入原因后缀） */
  __saveAllArtifacts: saveAllArtifacts,
  /* 卡 060 / 2-5：转换历史库（数据层 + 刷新入口；测试缝与实现共用同一份函数） */
  history: {
    load: historyStore.load,
    append: historyStore.append,
    remove: historyStore.remove,
    clear: historyStore.clear,
    setKeep: historyStore.setKeep,
    search: historyStore.search,
    getState: historyStore.getState,
    check: historyStore.check,
    __setBackend: historyStore.__setBackend,
    __reset: historyStore.__reset,
    __diskJson: historyStore.__diskJson,
    shareMimeOf,
    refresh: refreshFilesPanel,
    LIMIT: historyStore.LIMIT,
    relTime: historyStore.relTime,
    fmtSize: historyStore.fmtSize,
    parseState: historyStore.parseState,
    listOrder: historyStore.listOrder,
    evictIndex: historyStore.evictIndex,
    filterRecords: historyStore.filterRecords,
    normalizeRecord: historyStore.normalizeRecord,
  },
};

async function listenForAndroidBack() {
  if (!isAndroidRuntime()) return;
  const app = window.Capacitor.Plugins?.App;
  if (typeof app?.addListener !== 'function' || typeof app.minimizeApp !== 'function') return;

  // minimizeApp 完成时可能仍有连续返回事件，等重新进入前台再解锁。
  let minimizing = false;
  const onBack = () => {
    if (minimizing || back() !== 'exit') return;
    minimizing = true;
    app.minimizeApp().catch(() => {
      minimizing = false;
      setStatus('退到后台失败，请重试', true);
    });
  };
  // Android 注入桥直接返回监听句柄，await 同时兼容异步插件。
  await app.addListener('appStateChange', ({ isActive }) => {
    if (isActive) minimizing = false;
  });
  await app.addListener('backButton', onBack);
}
listenForAndroidBack().catch(() => setStatus('系统返回键接入失败，请重启应用', true));

/* 卡 059（B018 / A7.6-A7）：系统「打开方式」传来的 content:// 文本由原生暂存，取走即清。
 * 冷启动时 WebView 可能错过事件，启动后主动取一次。热启动由 doc2mdOpen 通知。 */
function nativeOpenPlugin() {
  const cap = typeof window === 'undefined' ? null : window.Capacitor;
  const plugins = cap && cap.Plugins;
  const plugin = plugins && plugins.Doc2mdNative;
  return plugin && typeof plugin.consumePendingOpen === 'function' ? plugin : null;
}
async function consumePendingOpen(attempt) {
  const plugin = nativeOpenPlugin();
  if (!plugin) return;
  try {
    const res = await plugin.consumePendingOpen();
    if (res && res.pending) {
      openExternalDocument(res);
      return;
    }
    // 卡 059 验收问题（F6）：冷启动时后台可能还在读文件。只在 reading 为真时重试。
    // 10–49 MB 的大文件过桥较慢，最多重试约 10 s（40 × 250 ms）。
    if (res && res.reading && (attempt || 0) < 40) {
      setTimeout(() => { consumePendingOpen((attempt || 0) + 1); }, 250);
    }
  } catch {
    // 取不到不是错误（冷启动顺序问题）；不往 console 抛，契约 C2 要求无 console error
  }
}
const openPlugin = nativeOpenPlugin();
if (openPlugin) {
  consumePendingOpen();
  if (typeof openPlugin.addListener === 'function') {
    openPlugin.addListener('doc2mdOpen', () => { consumePendingOpen(0); });
  }
}

/* 仅在浏览器支持 SW 且使用 HTTPS、localhost 或 127.0.0.1 时注册。
 * file:// 直接跳过，注册失败也不写 console.error（C2）。 */
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
