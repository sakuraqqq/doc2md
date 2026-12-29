/* global __OFFICE_WORKER__ */
import { docxConvert, docxParseForMd, finishDocx } from './docx.js';
import { xlsxConvert, xlsxFallback } from './xlsx.js';

// 只限制等待后台响应的时间。无法中断同步解析时，由页面结束这个文件独占的线程。
const WORKER_TIMEOUT = 120000;
const WARNING = 'Office Worker 不可用，已回退主线程转换，大文件处理期间页面可能暂时无响应';
export const localOffice = { docx: docxConvert, xlsx: xlsxConvert };

// 在挂载任何用户预览之前固定模板脚本。转换期间不能把页面里的同名元素当成可执行代码。
const ZIP_SOURCE = globalThis.document?.querySelector('script#office-zip')?.text;

function openWorker(needsZip) {
  let url;
  try {
    if (needsZip && !ZIP_SOURCE) return null;
    url = URL.createObjectURL(new Blob([needsZip ? ZIP_SOURCE : '', '\n', __OFFICE_WORKER__], { type: 'text/javascript' }));
    return { url, worker: new Worker(url) };
  } catch {
    if (url) URL.revokeObjectURL(url);
    return null;
  }
}

// XML 在页面处理的间隙也可能收到错误。每个线程只服务一个文件，任一时刻至多等待一次回复。
function connect({ worker, url }) {
  let finish, failed = false;
  const receive = event => finish?.(event.data);
  const fail = event => {
    event?.preventDefault();
    failed = true;
    finish?.(null);
  };
  worker.addEventListener('message', receive);
  worker.addEventListener('error', fail);
  worker.addEventListener('messageerror', fail);

  async function request(message, buffer) {
    if (failed) return null;
    const reply = new Promise(resolve => { finish = resolve; });
    const timer = setTimeout(fail, WORKER_TIMEOUT);
    try {
      worker.postMessage(message, buffer ? [buffer] : []);
      return await reply;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      finish = null;
    }
  }
  function close() {
    worker.removeEventListener('message', receive);
    worker.removeEventListener('error', fail);
    worker.removeEventListener('messageerror', fail);
    worker.terminate();
    URL.revokeObjectURL(url);
  }
  return { request, close };
}

async function runWorker(type, name, buf) {
  const buffer = buf.buffer;
  if (type === 'docx' && location.protocol === 'file:') return null;
  const native = typeof DecompressionStream !== 'undefined';
  const session = openWorker(type === 'docx' || !native);
  if (!session) return null;
  const { request, close } = connect(session);
  try {
    const mammothUrl = type === 'docx' ? new URL('./vendor/mammoth.browser.min.js', location.href).href : undefined;
    const response = await request({ type, name, buffer, source: buf.file ? buf : null, native, mammothUrl }, buffer);
    if (response?.kind !== 'xml') return response;
    const parsed = await docxParseForMd(response.xml);
    const next = await request({ xml: parsed.xml }, parsed.xml);
    return next && { ...next, parsed };
  } finally {
    close();
  }
}

export async function officeConvert(type, file, buf) {
  let reply = await runWorker(type, file.name, buf);
  if (reply?.kind === 'retry' && buf.file) {
    buf = new Uint8Array(await file.arrayBuffer());
    reply = await runWorker(type, file.name, buf);
  }
  switch (reply?.kind) {
    case 'docx': return finishDocx(reply.parsed, reply.result);
    case 'xlsx': return reply.result;
    case 'library': return xlsxFallback(new Uint8Array(reply.buffer), reply.map);
    case 'error': throw new Error(reply.message);
    default: {
      // 交出所有权后才需要重读。保留 File 即可，不为异常路径预先复制整包。
      const source = buf.byteLength ? buf : new Uint8Array(await file.arrayBuffer());
      const result = await localOffice[type](file, source);
      result.warnings.push(WARNING);
      return result;
    }
  }
}
