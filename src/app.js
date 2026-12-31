import { msg, t } from './i18n.js';
// 重置文件输入框会清空实时的 FileList。handleFiles 必须在第一次 await 前复制它，否则多选时可能只转换第一份。
import { listenForShares, readIncoming } from './incoming.js';
import { initByo } from './ocr-byo.js';
import { entryResult, inspectZip, zipError, zipNotice, zipReader } from './zip-input.js';
import { convert, convertEntry, registry, MAX_BYTES } from './convert.js';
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

/* 等最后一批结束再清除 is-busy。否则快的一批先完成，慢的 OCR 还在跑，界面就显示完成了。 */
let busyDepth = 0;
let busyTotal = 0;
let busyDone = 0;
let busyOk = 0;
let busyFailed = 0;
let busyPartial = 0;
let busyZip = false;
let busySkipped = 0;
let zipNumber = 0;

function beginBusy(list) {
  busyDepth += 1;
  busyTotal += list.length;
  document.body.classList.add('is-busy');
  setStatus(msg('正在处理 {count} 个文件…', { count: Math.max(1, busyTotal - busyDone) }));
}

function noteBusyResult(result) {
  busyDone += 1;
  if (result.meta.skipped) busySkipped += 1;
  else if (result.error) busyFailed += 1;
  else {
    busyOk += 1;
    if (result.meta.integrity?.status === 'partial') busyPartial += 1;
  }
  if (busyDone < busyTotal) {
    setStatus(msg('正在处理 {count} 个文件…', { count: Math.max(1, busyTotal - busyDone) }));
  }
}

function endBusy() {
  busyDepth = Math.max(0, busyDepth - 1);
  if (busyDepth > 0) {
    setStatus(msg('正在处理 {count} 个文件…', { count: Math.max(1, busyTotal - busyDone) }));
    return;
  }
  document.body.classList.remove('is-busy');
  if (busyTotal === 0) return;
  const failed = busyFailed;
  const total = busyTotal;
  const ok = busyOk;
  const partialCount = busyPartial;
  const zip = busyZip, skipped = busySkipped;
  setStatus(() => {
    const partial = partialCount ? t('（{count} 个部分成功）', { count: partialCount }) : '';
    if (zip) return t('完成：{ok} 成功 / {failed} 失败 / {skipped} 跳过{partial}。', { ok, failed, skipped, partial });
    return failed === 0
      ? t('完成：共 {count} 个文件{partial}。', { count: total, partial })
      : t('完成：{ok} 成功 / {failed} 失败（共 {count} 个文件）{partial}。', { count: total, ok, failed, partial });
  }, failed > 0, busyPartial ? 'warn' : undefined);
  busyTotal = 0;
  busyDone = 0;
  busyOk = 0;
  busyFailed = 0;
  busyPartial = 0;
  busyZip = false;
  busySkipped = 0;
}

export async function handleFiles(files, shareSignal) {
  const list = Array.from(files || []);
  if (list.length === 0) return;
  hintEl.style.display = 'none';
  beginBusy(list);
  try {
    if (shareSignal) {
      const staged = await stageShare(list, shareSignal);
      if (shareSignal.aborted) return;
      for (const { file, result } of staged) commitResult(file, result);
    } else {
      for (const file of list) {
        if (/\.zip$/i.test(file.name)) await processZip(file);
        else commitResult(file, await processOne(file));
      }
    }
    renderBatchSave();
  } finally {
    if (!shareSignal?.aborted) endBusy();
  }
}

async function processZip(file) {
  busyZip = true;
  const id = ++zipNumber;
  let entries;
  try {
    entries = await inspectZip(file);
  } catch (error) {
    commitResult({ name: file.name, size: file.size, archive: true }, zipNotice(zipError(error, true)));
    return;
  }
  busyTotal += entries.length - 1;
  const extract = zipReader(file);
  for (const [index, entry] of entries.entries()) {
    const number = index + 1;
    const name = file.name + ' › ' + entry.name;
    const progress = msg('正在处理 {number}/{count}：{name}', { number, count: entries.length, name });
    setStatus(progress);
    const result = await processEntry(extract, entry, progress);
    // 只保留显示信息。导出名使用独立序号和安全的末级文件名，不传递归档路径。
    const stem = entry.name.split('/').at(-1).replace(/\.[^.]*$/, '').replace(/[:*?"<>|]/g, '-').slice(0, 64);
    const prefix = 'ZIP' + id + '-' + number;
    commitResult({ name: prefix + ' · ' + name, size: entry.size, archive: true, saveName: prefix + '-' + stem + '.md' }, result);
    if (number % 10 === 0) await new Promise(resolve => setTimeout(resolve, 0));
  }
}

async function processEntry(extract, entry, progress) {
  if (entry.skip) return zipNotice(entry.skip, true);
  try {
    const file = await extract(entry);
    return entryResult(await processOne(file, progress));
  } catch (error) {
    return zipNotice(zipError(error));
  }
}

// 旧 Worker 仍可能返回，先撤掉整批计数。全部文件就绪后才允许提交行。
async function stageShare(list, signal) {
  const staged = [];
  const cancel = () => {
    busyTotal -= list.length;
    endBusy();
  };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    for (const item of list) {
      const file = await readIncoming(item, signal);
      signal.throwIfAborted();
      const result = await convert(file, signal);
      signal.throwIfAborted();
      // 只有重试图片 OCR 需要保留原文件，结果列表不持有缓存路径。
      const display = result.meta.byoFailed ? file : { name: file.name, size: file.size };
      staged.push({ file: display, result });
      if (staged.length < list.length) setStatus(msg('正在处理 {count} 个文件…', { count: (list.length - staged.length) }));
    }
    return staged;
  } finally {
    signal.removeEventListener('abort', cancel);
    if (!signal.aborted && staged.length < list.length) busyTotal -= list.length;
  }
}

function commitResult(file, result) {
  renderResult(file, result, () => handleFiles([file]));
  noteBusyResult(result);
}

// 在单个文件内捕获转换异常，后续文件仍能继续处理。
async function processOne(file, progress) {
  try {
    return progress ? await convertEntry(file, progress) : await convert(file);
  } catch (e) {
    return {
      markdown: '',
      meta: { name: file.name || '未命名文件', warnings: [] },
      error: '转换失败：' + (e && e.message ? e.message : '未知错误'),
    };
  }
}

initByo();
listenForShares(handleFiles);

dropzone.addEventListener('click', () => fileInput.click());
// 在 window 上拦截拖放，避免文件落在投放区外时被浏览器直接打开。
window.addEventListener('dragover', (e) => {
  e.preventDefault();
  if (dropzone.contains(e.target)) dropzone.classList.add('over');
});
window.addEventListener('dragleave', () => dropzone.classList.remove('over'));
// 两个入口还要接住批次自身的异常，避免状态栏卡在处理中。
function safeHandleFiles(files) {
  const p = handleFiles(files);
  if (p && typeof p.catch === 'function') {
    p.catch((e) => setStatus(() => t('处理失败：{reason}', { reason: t(e?.message || '未知错误') }), true));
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


// 原生返回和浏览器测试共用此接口。预览与导出测试可调低内嵌上限，
// 用小样本验证超限转 ZIP。OCR 测试直接检查中文空格合并结果。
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
  saveSummary,
  __recordHistory: recordHistory,
  __saveTextArtifact: saveTextArtifact,
  __saveAllArtifacts: saveAllArtifacts,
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

/* 系统「打开方式」传来的 content:// 文本由原生暂存，取走即清。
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
    // 冷启动时文件可能还没读完。仅在原生端仍在读取时轮询，最多等约 10 秒。
    if (res && res.reading && (attempt || 0) < 40) {
      setTimeout(() => { consumePendingOpen((attempt || 0) + 1); }, 250);
    }
  } catch {
    // 冷启动时桥可能尚未就绪，后续打开事件仍可通知页面。
  }
}
const openPlugin = nativeOpenPlugin();
if (openPlugin) {
  consumePendingOpen();
  if (typeof openPlugin.addListener === 'function') {
    openPlugin.addListener('doc2mdOpen', () => { consumePendingOpen(0); });
  }
}

// 首次升级时旧 worker 仍可能接管导航。只复用它缓存的当前应用响应，不能序列化含用户输入的页面。
async function syncLegacyEntry(script) {
  const legacy = 'doc2md-sw-v6-atomic';
  const scope = new URL('./', navigator.serviceWorker.controller.scriptURL);
  const index = new URL('index.html', scope);
  const entry = location.pathname === scope.pathname || location.pathname === index.pathname;
  if (!entry || !await caches.has(legacy)) return;
  const cache = await caches.open(legacy);
  const response = await cache.match(location.href);
  if (!response?.ok || response.redirected) return;
  const html = await response.clone().text();
  if (!html.replace(/\r\n?/g, '\n').includes(script.textContent)) return;
  await Promise.all([cache.put(index.href, response.clone()), cache.put(scope.href, response)]);
}

// file:// 下跳过注册。注册失败不影响当前页面使用。
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  const script = document.currentScript;
  window.addEventListener('load', () => {
    if (script && navigator.serviceWorker.controller) syncLegacyEntry(script).catch(() => {});
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
