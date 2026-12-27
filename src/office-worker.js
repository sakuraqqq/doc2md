import { unpackDocx, docxToHtml } from './docx-archive.js';
import { xlsxTrySelf } from './xlsx.js';

// 随附 ZIP 读取器缺少 setImmediate 时会为每个小块排一个定时器，连续调用触发最小延时。
// 在专用线程中按任务排队，保持异步顺序，也给事件循环留出处理消息的机会。
function enableImmediate() {
  if (self.setImmediate || !self.MessageChannel) return;
  const channel = new MessageChannel();
  const jobs = [];
  channel.port1.onmessage = () => jobs.shift()();
  self.setImmediate = (fn, ...args) => {
    jobs.push(() => fn(...args));
    channel.port2.postMessage(null);
  };
}

function localLibrary(source) {
  const url = new URL(source);
  if (!['http:', 'https:'].includes(url.protocol) || url.origin !== self.location.origin ||
      url.username || url.password || url.search || url.hash || !url.pathname.endsWith('/vendor/mammoth.browser.min.js')) {
    throw new Error('拒绝加载非本地转换库');
  }
  return url;
}

async function loadMammoth(source) {
  // importScripts 会跟随重定向。先拒绝跳转，再只执行本次同源响应生成的 Blob。
  const response = await fetch(localLibrary(source), { mode: 'same-origin', redirect: 'error' });
  if (!response.ok) throw new Error('转换库不可用');
  const local = URL.createObjectURL(await response.blob());
  try {
    enableImmediate();
    self.importScripts(local);
    if (!self.mammoth?.convertToHtml) throw new Error('转换库未加载');
  } finally {
    URL.revokeObjectURL(local);
  }
}

function unavailable() {
  self.postMessage({ kind: 'unavailable' });
}

async function workbook({ buffer, native }) {
  // 两个全局环境的能力可能不同。缺少原生解压时仍按页面的兼容规则决定是否回退。
  if (!native) self.DecompressionStream = undefined;
  if (native && !self.DecompressionStream) return unavailable();
  const result = await xlsxTrySelf(new Uint8Array(buffer));
  if (result.backend) self.postMessage({ kind: 'xlsx', result });
  else self.postMessage({ kind: 'library', map: result.fallback, buffer }, [buffer]);
}

function documentError(error) {
  self.postMessage({ kind: 'error', message: error?.message || '未知错误' });
}

async function render(archive, name, xml) {
  const result = await docxToHtml(archive, xml, name).catch(documentError);
  if (result) self.postMessage({ kind: 'docx', result }, result.assets.map(a => a.buffer));
}

async function start({ name, buffer, mammothUrl }) {
  let archive;
  try {
    archive = unpackDocx(new Uint8Array(buffer));
  } catch (error) {
    documentError(error);
    return;
  }
  // 没有条目借用原包时，立即交还这份内存，避免与重打包和 HTML 同时驻留。
  if (!Object.values(archive.entries).some(entry => entry.buffer === buffer)) buffer.transfer?.(0);
  await loadMammoth(mammothUrl);
  self.onmessage = ({ data }) => {
    self.onmessage = null;
    render(archive, name, data.xml).catch(unavailable);
  };
  self.postMessage({ kind: 'xml', xml: archive.xml }, [archive.xml]);
}

self.addEventListener('messageerror', unavailable);
self.onmessage = ({ data }) => {
  self.onmessage = null;
  const job = data.type === 'xlsx' ? workbook(data) : start(data);
  job.catch(unavailable);
};
