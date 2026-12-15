/* app.js —— 入口/事件/测试挂钩/SW 注册（t8 重构：由 index.html 应用块迁移，行为不变）
 * 架构契约见 docs/architecture.md（B线实现 pdf/xlsx/image 时不得改接口）。
 * 决策史（保留）：
 *  - 拖放：document 级拦截——防止浏览器默认「下载/打开」被拖入的文件；dragover 默认行为必须连续拦住。
 *  - live FileList 快照化（2026-09-04，A线遗留 bug）：change handler 同步执行 fileInput.value='' 会清空
 *    live FileList，async 首个 await 挂起后引用已丢（多选只转首个、状态误报 0 个）。
 *  - SW 注册失败静默（不 console.error，见契约 C2「无 console error」）。
 */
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

/* 卡 068 · A2：并发批次 —— 忙碌态按**在跑批次**计数，最后一批结束才摘 is-busy / 写完成态。
 * 单一计数在「快批先完成、慢 OCR 仍在跑」时会提前退出处理态（外部验收 D11）。 */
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
  /* 卡 068 · A2：真实转换期间降低背景强度并暂停星点呼吸；成功/失败收尾都退出处理态。 */
  beginBusy(list);
  /* 卡 044（A5）：收集【成功项】供「全部保存」用 —— ⚠️ 逐文件隔离语义不变：
   * 仍在同一个 for 里逐个 await；单件异常仍由 processOne 兜住，绝不打断整批。 */
  const saved = [];
  try {
    for (const file of list) {
      const r = await processOne(file);
      noteBusyResult(r && r.error);
      if (r && !r.error) {
        saved.push({ fileName: file.name, text: r.markdown });
      }
    }
    renderBatchSave(saved); // 卡 044：≥2 个成功结果时出现「全部保存」入口（实现在 ui.js）
  } finally {
    endBusy();
  }
}

/* 单文件处理（R9-1，2026-09-18）：失败就地隔离 —— 不许打断整批、不许让状态栏停在「正在处理」。
 * 返回**结果对象**（卡 044 起；此前是 boolean）—— 成功项被 handleFiles 收集，供「全部保存」；
 * ⚠️ 失败路径仍返回一个带 error 的结果对象，调用方的成败判定语义与旧版一致。 */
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

/* 应用门面（原生返回与 C 线契约测试共用）
 * embedMaxBytes：单文件内嵌上限（默认 20MB，2026-09-08 拍板）——可读写，契约组 Q 用调低上限
 * 验证「超限自动切 zip」分支（无需入库 >20MB 样例）。
 * collapseCjkSpaces：OCR 中文空格合并纯函数（2026-09-09）——契约组 R 直接喂用例表验证。 */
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

/* 卡 059（B018 / A7.6-A7）：系统「打开方式」——原生壳把 content:// 里的文本交过来。
 * 冷启动：原生侧先暂存（WebView 里的 JS 可能还没订阅，见卡面 §0 已知坑）⇒ 这里启动时主动取一次；
 * 热启动：原生再发 doc2mdOpen 事件，收到后同样取一次（取走即清，避免下次启动重复打开旧文件）。 */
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
    // 卡 059 退回（F6）：原生已把读取移到后台线程 ⇒ 冷启动可能短暂拿到「还在读」。
    // 大文件（10–49 MB）经 bridge 传输更慢，重试窗口放到 ~10 s（40 × 250 ms）。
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

/* PWA：service worker 注册（离线缓存；仅 http(s)/localhost 生效，
 * file:// 双击打开时静默跳过——单文件本身离线可用，SW 是增强）。
 * 注册失败静默（不 console.error，见契约 C2「无 console error」）。 */
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
