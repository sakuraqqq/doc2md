// 小条目保留单次解压。超过此值时先用实际输出验证声明，合法大条目仍可读取。
export const PREALLOC_LIMIT = 32 * 1024 * 1024;

export function crcTable() {
  const table = new Uint32Array(256);
  for (let i = 0; i < table.length; i++) {
    let v = i;
    for (let bit = 0; bit < 8; bit++) v = (v >>> 1) ^ ((v & 1) ? 0xedb88320 : 0);
    table[i] = v;
  }
  // 图片和正文共用四个字节位置的余数表，缩短逐字节校验的串行依赖。
  const next = prev => prev.map(v => (v >>> 8) ^ table[v & 255]);
  const second = next(table), third = next(second);
  return [table, second, third, next(third)];
}

export function checksum(data, [a, b, c, d], previous = 0) {
  let v = previous ^ 0xffffffff;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let i = 0;
  for (; i + 4 <= data.length; i += 4) {
    v ^= view.getUint32(i, true);
    v = d[v & 255] ^ c[(v >>> 8) & 255] ^ b[(v >>> 16) & 255] ^ a[v >>> 24];
  }
  for (; i < data.length; i++) v = (v >>> 8) ^ a[(v ^ data[i]) & 255];
  return (v ^ 0xffffffff) >>> 0;
}

export function sizeCheck(length, crc) {
  const table = crcTable();
  let bytes = 0, sum = 0;
  return {
    push(chunk) {
      bytes += chunk.length;
      if (bytes > length) throw new Error('ZIP 条目长度不符');
      sum = checksum(chunk, table, sum);
    },
    finish() {
      if (bytes !== length) throw new Error('ZIP 条目长度不符');
      if (sum !== crc) throw new Error('ZIP 条目校验失败');
    },
  };
}

const EOCD_SIG = 0x06054b50;
const ZIP64_LOCATOR_SIG = 0x07064b50;
const ZIP64_EOCD_SIG = 0x06064b50;
const CENTRAL_SIG = 0x02014b50;

function zip64Eocd(view, pos, base) {
  if (pos < 20 || view.getUint32(pos - 20, true) !== ZIP64_LOCATOR_SIG) return false;
  const record = view.getUint32(pos - 12, true) - base;
  return record >= 0 && record + 4 <= view.byteLength && view.getUint32(record, true) === ZIP64_EOCD_SIG;
}

// 注释里也可能出现 EOCD 签名字节。候选须能把单卷目录完整收在本条记录之前。
function strictEocd(view, pos, base) {
  if (view.getUint32(pos, true) !== EOCD_SIG) return false;
  if (pos + 22 + view.getUint16(pos + 20, true) > view.byteLength) return false;
  const count = view.getUint16(pos + 10, true);
  const size = view.getUint32(pos + 12, true);
  const offset = view.getUint32(pos + 16, true);
  if (offset === 0xffffffff || size === 0xffffffff || count === 0xffff) return zip64Eocd(view, pos, base);
  const start = offset - base;
  if (start < 0 || start + size !== pos) return false;
  return start + 4 <= pos ? view.getUint32(start, true) === CENTRAL_SIG : count === 0 && size === 0;
}

// 标准注释和合法尾随数据均可存在；优先选目录自洽的候选，兼容旧解析器接受的宽松结构。
export function findEocd(buf, base = 0) {
  if (buf.byteLength < 22) return -1;
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let relaxed = -1, best = -1;
  const stop = Math.max(0, buf.length - 65557);
  for (let pos = buf.length - 22; pos >= stop; pos--) {
    if (view.getUint32(pos, true) !== EOCD_SIG) continue;
    const end = pos + 22 + view.getUint16(pos + 20, true);
    if (end > buf.length) continue;
    if (relaxed < 0 && end === buf.length) relaxed = pos;
    if (strictEocd(view, pos, base)) best = pos;
  }
  return best >= 0 ? best : relaxed;
}

// 文件头可能损坏，但正常单卷 ZIP 仍须有指向中央目录的结束记录。
export function hasZipDirectory(buf) {
  const eocd = findEocd(buf);
  if (eocd < 0) return false;
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const count = view.getUint16(eocd + 10, true);
  const start = view.getUint32(eocd + 16, true);
  return count > 0 && start + 4 <= view.byteLength && view.getUint32(start, true) === CENTRAL_SIG;
}

function hasEocdSignature(buf, from) {
  for (let i = from; i + 3 < buf.length; i++) {
    if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x05 && buf[i + 3] === 0x06) return true;
  }
  return false;
}

// 只在结束记录后出现伪 EOCD 时截取视图；普通注释无需复制，也不改变随附库的输入。
export function withoutZipComment(buf) {
  const eocd = findEocd(buf);
  if (eocd < 0) return buf;
  const end = eocd + 22;
  return hasEocdSignature(buf, end) ? buf.subarray(0, end) : buf;
}

// 与随附的两个 unzipSync 一样按目录顺序定位，不能按名称查找（同名条目可能指向不同数据）。
// filter 不提供本地头位置，只在首次遇到大条目时回读目录。ZIP64 使用扩展字段中的偏移。
function directoryStart(buf) {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const end = findEocd(buf);
  if (end < 0) throw new Error('ZIP 条目无效');
  const offset = view.getUint32(end + 16, true);
  if (offset !== 0xffffffff && view.getUint16(end + 8, true) !== 0xffff) return offset;
  const record = view.getUint32(end - 12, true);
  return view.getUint32(record, true) === ZIP64_EOCD_SIG ? view.getUint32(record + 48, true) : offset;
}

function localOffset(view, pos) {
  if (view.getUint32(pos + 20, true) !== 0xffffffff) return view.getUint32(pos + 42, true);
  let field = pos + 46 + view.getUint16(pos + 28, true);
  const end = field + view.getUint16(pos + 30, true);
  while (field + 4 <= end) {
    if (view.getUint16(field, true) === 1) {
      return view.getUint32(field + 20, true) + 0x100000000 * view.getUint32(field + 24, true);
    }
    field += 4 + view.getUint16(field + 2, true);
  }
  throw new Error('ZIP 条目无效');
}

function directoryCursor(buf) {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let pos = directoryStart(buf), index = 0;
  return (target, size, originalSize) => {
    while (index < target) {
      pos += 46 + view.getUint16(pos + 28, true) + view.getUint16(pos + 30, true) + view.getUint16(pos + 32, true);
      index++;
    }
    const local = localOffset(view, pos);
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const end = start + size;
    if (end > buf.length) throw new Error('ZIP 条目无效');
    const check = sizeCheck(originalSize, view.getUint32(pos + 16, true));
    const inflater = new globalThis.fflate.Inflate(chunk => check.push(chunk));
    for (let p = start; p < end; p += 4096) {
      inflater.push(buf.subarray(p, Math.min(end, p + 4096)), p + 4096 >= end);
    }
    check.finish();
  };
}

// XLSX 库内部还有一份同格式读取器。先只遍历目录，不在这里重复解出工作簿。
export function checkedZip(buf, extract) {
  let check, index = 0;
  const archive = withoutZipComment(buf);
  return globalThis.fflate.unzipSync(archive, {
    filter({ compression, size, originalSize }) {
      if (compression === 8 && originalSize > PREALLOC_LIMIT) {
        check ??= directoryCursor(archive);
        check(index, size, originalSize);
      }
      index++;
      return extract;
    },
  });
}
