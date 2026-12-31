import { MAX_BYTES } from './convert.js';
import { findEocd, sizeCheck } from './zip-size.js';

const TOTAL_BYTES = 200 * 1024 * 1024;
const INVALID = 'ZIP 中央目录损坏或不支持';
const DAMAGED = 'ZIP 条目损坏';
const LIMIT = 'ZIP 解压总量超过 200 MB';
const NESTED = '跳过：不支持嵌套 ZIP';

function checkFlags(flags, method) {
  if ((flags & 0x2041) || method === 99) throw new Error('不支持加密 ZIP');
}

// ZIP 通用标志位 11 要求严格 UTF-8。未标记的有效 UTF-8 保持原样，其余按 CP437 解码。
// 浏览器 TextDecoder 没有 CP437，表中依次为 0x80–0xff，低半区保留 ASCII 控制字节供路径检查。
const CP437 = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒ' +
  'áíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐' +
  '└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀' +
  'αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0';
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function decodeName(bytes, flags) {
  try { return utf8.decode(bytes); }
  catch (error) {
    if (flags & 0x800) throw error;
    return Array.from(bytes, b => b < 128 ? String.fromCharCode(b) : CP437[b - 128]).join('');
  }
}

function pathOf(bytes, flags) {
  const name = decodeName(bytes, flags);
  if (!name || /[\\\p{Cc}\p{Bidi_Control}]|^\/|(?:^|\/)(?:\.\.(?:\/|$)|[a-z]:)/iu.test(name)) {
    throw new Error('ZIP 包含不安全路径');
  }
  return name;
}

function skipReason({ name, attrs, size }) {
  if (name.endsWith('/') || (attrs & 16) || (attrs >>> 28) === 4) return '跳过：目录';
  if (/(^|\/)(__MACOSX|\.DS_Store|Thumbs\.db|desktop\.ini)(\/|$)|(^|\/)\._/i.test(name)) return '跳过：系统文件';
  if (size > MAX_BYTES) return '跳过：条目超过 50 MB';
  if (/\.zip$/i.test(name)) return NESTED;
  if (!/\.(?:pdf|docx|xlsx|png|jpe?g|bmp|gif|webp|tiff?|txt|html?)$/i.test(name)) return '跳过：不支持的文件类型';
}

// 只读尾窗、头部及名称。注释与扩展字段即使很长也只移动游标。
function ranges(file, tail) {
  const base = file.size - tail.length;
  return async (at, length) => {
    if (at < 0 || at + length > file.size) throw new Error(INVALID);
    if (at >= base) return tail.subarray(at - base, at - base + length);
    return new Uint8Array(await file.slice(at, at + length).arrayBuffer());
  };
}

function view(bytes) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function directory(tail, base) {
  const pos = findEocd(tail, base);
  if (pos < 0) throw new Error(INVALID);
  const d = view(tail.subarray(pos));
  const count = d.getUint16(10, true);
  const start = d.getUint32(16, true);
  const end = base + pos;
  if (count > 200) throw new Error('ZIP 超过 200 个条目');
  if (d.getUint32(4, true) || d.getUint16(8, true) !== count || start + d.getUint32(12, true) !== end ||
      pos + 22 + d.getUint16(20, true) !== tail.length) throw new Error(INVALID);
  if (!count) throw new Error('ZIP 为空');
  return { start, end, count };
}

async function central(read, at, end) {
  const d = view(await read(at, 46));
  const length = d.getUint16(28, true);
  const next = at + 46 + length + d.getUint16(30, true) + d.getUint16(32, true);
  if (d.getUint32(0, true) !== 0x02014b50 || d.getUint16(34, true) || next > end) throw new Error(INVALID);
  const flags = d.getUint16(8, true), method = d.getUint16(10, true);
  checkFlags(flags, method);
  const attrs = d.getUint32(38, true);
  if ((attrs >>> 28) === 10) throw new Error('ZIP 包含符号链接');
  const name = pathOf(await read(at + 46, length), flags);
  return { name, nameBytes: length, next, flags, method, attrs, crc: d.getUint32(16, true), compressed: d.getUint32(20, true),
    size: d.getUint32(24, true), local: d.getUint32(42, true) };
}

function localError(d, e) {
  if (d.getUint16(8, true) !== e.method || d.getUint16(6, true) !== e.flags) return DAMAGED;
  // 使用数据描述符时，头中的长度和 CRC 可留空。最终仍须核对实际输出。
  if (e.flags & 8) return;
  if (d.getUint32(14, true) !== e.crc) return 'ZIP 条目校验失败';
  if (d.getUint32(18, true) !== e.compressed || d.getUint32(22, true) !== e.size) return 'ZIP 条目长度不符';
}

async function locate(read, e, end) {
  if (e.local + 30 > end) return;
  const d = view(await read(e.local, 30));
  if (d.getUint32(0, true) !== 0x04034b50) return;
  checkFlags(d.getUint16(6, true), d.getUint16(8, true));
  const length = d.getUint16(26, true);
  const start = e.local + 30 + length + d.getUint16(28, true);
  if (e.local + 30 + length > end) return;
  const name = pathOf(await read(e.local + 30, length), d.getUint16(6, true));
  if (length !== e.nameBytes || name !== e.name || start + e.compressed > end) return;
  e.error = localError(d, e);
  if (!e.error) e.start = start;
}

export async function inspectZip(file) {
  if (file.size > MAX_BYTES) throw new Error('ZIP 超过 50 MB');
  const tail = new Uint8Array(await file.slice(-65557).arrayBuffer());
  const { start, end, count } = directory(tail, file.size - tail.length);
  const read = ranges(file, tail);
  const entries = [];
  let pos = start, declared = 0, documents = 0;
  for (let i = 0; i < count; i++) {
    const e = await central(read, pos, end);
    pos = e.next;
    declared += e.size;
    if (declared > TOTAL_BYTES) throw new Error(LIMIT);
    e.skip = skipReason(e);
    if (!e.skip && ++documents > 20) throw new Error('ZIP 超过 20 个待转换文档');
    await locate(read, e, start);
    entries.push(e);
  }
  if (pos !== end) throw new Error(INVALID);
  return entries;
}

// 按小块喂入，避免一块高度压缩的数据在首次检查长度前就展开成巨大的队列。
function compressedStream(blob) {
  return blob.stream().pipeThrough(new TransformStream({
    transform(bytes, controller) {
      for (let i = 0; i < bytes.length; i += 4096) controller.enqueue(bytes.subarray(i, i + 4096));
    },
  }));
}

function openEntry(blob, method, consume) {
  if (method === 0) return { stream: blob.stream() };
  if (method !== 8) throw new Error('不支持该 ZIP 压缩方法');
  const stream = compressedStream(blob);
  try { return { stream: stream.pipeThrough(new DecompressionStream('deflate-raw')) }; }
  catch { return { stream, inflater: new globalThis.fflate.Inflate(consume) }; }
}

async function expand(blob, method, consume) {
  const { stream, inflater } = openEntry(blob, method, consume);
  const reader = stream.getReader();
  let lastPaint = performance.now();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (inflater) inflater.push(value, false);
      else consume(value);
      // 连续就绪的流只切换微任务，高压缩比条目仍可能长时间占住主线程。
      if (performance.now() - lastPaint >= 16) {
        await new Promise(resolve => setTimeout(resolve, 0));
        lastPaint = performance.now();
      }
    }
    if (inflater) inflater.push(new Uint8Array(), true);
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  }
}

// 失败条目已产生的字节也扣除。每次只把一份校验通过的文件交给转换器。
export function zipReader(file) {
  let remaining = TOTAL_BYTES;
  return async e => {
    if (e.start === undefined) throw new Error(e.error || DAMAGED);
    if (remaining < e.size) throw new Error(LIMIT);
    if (!e.method && e.size !== e.compressed) throw new Error('ZIP 条目长度不符');
    const blob = file.slice(e.start, e.start + e.compressed);
    const check = sizeCheck(e.size, e.crc);
    const parts = [];
    await expand(blob, e.method, chunk => {
      remaining -= chunk.length;
      if (remaining < 0) throw new Error(LIMIT);
      check.push(chunk);
      if (e.method) parts.push(new Blob([chunk]));
    });
    check.finish();
    return new File(e.method ? parts : [blob], e.name.split('/').at(-1));
  };
}

export function zipError(error, directoryError = false) {
  if (error instanceof Error && /^(?:ZIP |不支持.*ZIP)/.test(error.message)) return error.message;
  return directoryError ? INVALID : DAMAGED;
}

export function zipNotice(error, skipped = false) {
  return { markdown: '', error, meta: { type: 'zip', warnings: [], skipped } };
}

export function entryResult(result) {
  return result.meta.type === 'zip' ? zipNotice(NESTED, true) : result;
}
