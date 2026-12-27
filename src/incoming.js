import { MAX_BYTES } from './convert.js';
import { setStatus } from './ui/notice.js';
import { returnToConversion } from './ui/shell.js';
import { nativePluginObject } from './ui/native.js';

const errors = {
  count: '每次请分享 1 至 20 个文件。',
  large: '文件过大（超过 50MB），请先裁剪',
  read: '无法读取分享文件，请从原应用重新分享。',
  invalid: '不支持此文件格式，请分享 PDF、DOCX、XLSX、图片或 HTML 文件。',
};

export async function readIncoming({ path, name, size }, signal) {
  if (size > MAX_BYTES) throw new Error('large');
  if (!Number.isInteger(size) || size <= 0) throw new Error('read');
  const url = new URL(window.Capacitor.convertFileSrc(path));
  if (url.origin !== location.origin || !url.pathname.startsWith('/_capacitor_file_/') || !url.pathname.includes('/cache/incoming/')) throw new Error('read');
  // 本地文件处理器按路径读取。空 POST 避开现有 Service Worker 的 GET 运行时缓存。
  const response = await fetch(url, { method: 'POST', mode: 'same-origin', redirect: 'error', cache: 'no-store', signal });
  if (!response.ok) throw new Error('read');
  const blob = await response.blob();
  if (blob.size !== size) throw new Error('read');
  return new File([blob], name);
}

function validCount(files) {
  return Array.isArray(files) && files.length > 0 && files.length <= 20;
}

function receiveError(code) {
  setStatus(Object.hasOwn(errors, code) ? errors[code] : errors.read, true);
}

class ShareReceiver {
  constructor(plugin, handleFiles) {
    this.plugin = plugin;
    this.handleFiles = handleFiles;
    this.latest = 0;
    this.claimed = 0;
  }

  advance(seq) {
    if (!Number.isSafeInteger(seq) || seq <= this.latest) return;
    this.cancel();
    this.current = new AbortController();
    this.latest = seq;
    returnToConversion();
    setStatus('正在接收分享文件…');
  }

  async receive({ seq, files, error, reading }) {
    this.advance(seq);
    if (seq !== this.latest || seq <= this.claimed || reading) return;
    this.claimed = seq;
    const { signal } = this.current;
    try {
      if (error) return receiveError(error);
      if (!validCount(files)) return receiveError('count');
      await this.handleFiles(files, signal);
    } catch (e) {
      if (!signal.aborted) receiveError(e?.message);
    } finally {
      if (!signal.aborted) {
        this.current = null;
        await this.release(seq);
      }
    }
  }

  async release(seq) {
    try {
      await this.plugin.releaseShare({ seq });
    } catch {
      if (seq === this.latest) receiveError('read');
    }
  }

  cancel() {
    if (!this.current) return;
    this.current.abort();
    this.claimed = this.latest;
    this.release(this.latest);
    this.current = null;
  }

  async pull(event) {
    this.advance(event?.seq);
    try {
      const batch = await this.plugin.consumePendingShare();
      if (batch?.seq) await this.receive(batch);
    } catch {
      if (event?.seq === this.latest) receiveError('read');
    }
  }
}

export function listenForShares(handleFiles) {
  const plugin = nativePluginObject();
  if (!plugin?.consumePendingShare || !plugin.releaseShare) return;
  const receiver = new ShareReceiver(plugin, handleFiles);
  // 先注册再拉取，复制完成后由桥再次唤醒，无需给大文件设轮询截止时间。
  plugin.addListener('doc2mdShare', event => receiver.pull(event));
  receiver.pull();
  window.addEventListener('pagehide', () => receiver.cancel());
}
