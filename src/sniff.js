// 按文件内容识别类型。文本先看 BOM，再严格检查整篇 UTF-8，失败后才参考编码声明和 GB18030 特征。
import { hasZipDirectory } from './zip-size.js';

export function startsWith(u8, sig) {
  if (u8.length < sig.length) return false;
  for (let i = 0; i < sig.length; i++) if (u8[i] !== sig[i]) return false;
  return true;
}
export function headAscii(buf) {
  // 用单字节编码检查文件头，保留特征串的字节偏移。
  const n = Math.min(buf.byteLength, 65536);
  let s = '';
  for (let i = 0; i < n; i++) s += String.fromCharCode(buf[i]);
  return s;
}
export function decodeText(buf) {
  const bom = decodeBom(buf);
  if (bom !== null) return bom;
  const strictUtf8 = tryUtf8Strict(buf);
  if (strictUtf8 !== null) return strictUtf8;
  const looseTxt = new TextDecoder('utf-8').decode(buf);
  // 编码声明只查开头的 4096 字节，实际解码仍覆盖全文。
  const probeN = Math.min(buf.byteLength, 4096);
  const headTxt = probeN === buf.byteLength ? looseTxt : new TextDecoder('utf-8').decode(buf.subarray(0, probeN));
  for (const enc of charsetLabels(headTxt)) {
    const decoded = tryDecode(buf, enc);
    if (decoded !== null) return decoded;
  }
  return gb18030Fallback(buf, looseTxt);
}
function tryUtf8Strict(buf) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return null; }
}

function decodeBom(buf) {
  if (startsWith(buf, [0xEF, 0xBB, 0xBF])) return new TextDecoder('utf-8').decode(buf.subarray(3));
  if (startsWith(buf, [0xFF, 0xFE])) return new TextDecoder('utf-16le').decode(buf.subarray(2));
  if (!startsWith(buf, [0xFE, 0xFF])) return null;
  try { return new TextDecoder('utf-16be').decode(buf.subarray(2)); } catch { return swapUtf16be(buf); }
}
/* UTF-16BE 字节交换回退（环境不支持 'utf-16be' 时） */
function swapUtf16be(buf) {
  const swap = new Uint8Array(buf.length - 2);
  for (let i = 2; i + 1 < buf.length; i += 2) { swap[i - 2] = buf[i + 1]; swap[i - 1] = buf[i]; }
  return new TextDecoder('utf-16le').decode(swap);
}

// meta 标签和属性名不区分大小写。跳过 viewport 等无关声明，避免漏掉后面的 Big5 编码。
function charsetLabels(headTxt) {
  const t = headTxt.toLowerCase();
  const labels = [];
  let metaIdx = t.indexOf('<meta');
  while (metaIdx >= 0) {
    const metaEnd = t.indexOf('>', metaIdx);
    if (metaEnd < 0) break;
    const label = charsetLabelOf(t.slice(metaIdx, metaEnd + 1));
    if (label && !labels.includes(label)) labels.push(label);
    metaIdx = t.indexOf('<meta', metaIdx + 1);
  }
  return labels;
}
// 按声明区分 Big5 和 GB 系列，选错编码可能产生看似正常的错字。
function charsetLabelOf(metaAttr) {
  const lower = metaAttr.toLowerCase();
  const csIdx = lower.indexOf('charset');
  if (csIdx < 0) return null;
  const afterCs = lower.slice(csIdx + 'charset'.length);
  const eqIdx = afterCs.indexOf('=');
  if (eqIdx < 0) return null;
  const val = trimMetaValue(afterCs.slice(eqIdx + 1));
  if (val === 'gb2312' || val === 'gbk' || val === 'gb18030') return 'gb18030';
  if (val === 'big5') return 'big5';
  return null;
}
/* 线性扫描去掉 meta 值两端的空白、引号、分号和闭括号。 */
const META_TRIM_CHARS = new Set([' ', '"', "'", ';', '>', '\t', '\r', '\n']);
function trimMetaValue(v) {
  let s = v;
  while (s.length > 0 && META_TRIM_CHARS.has(s[0])) s = s.slice(1);
  while (s.length > 0 && META_TRIM_CHARS.has(s[s.length - 1])) s = s.slice(0, -1);
  return s;
}
// 环境不支持指定编码时返回 null，让调用方继续尝试其他解码方式。
function tryDecode(buf, enc) {
  try { return new TextDecoder(enc).decode(buf); } catch { return null; }
}

// 两个坏字节和单个 GBK 汉字都可能产生两个替换符。下限取 3，宁可漏掉单字也不误改整篇。
// 替换符至少占非 ASCII 码元的四分之一才试 GB18030，且只在全文替换符更少时采用。
const FFFD_MIN = 3;
const FFFD_RATIO = 4;
function gb18030Fallback(buf, looseTxt) {
  const fffd = countFffd(looseTxt);
  if (fffd >= FFFD_MIN) {
    const nonAscii = countNonAscii(looseTxt);
    if (nonAscii > 0 && fffd * FFFD_RATIO >= nonAscii) {
      try {
        const g = new TextDecoder('gb18030').decode(buf);
        if (countFffd(g) < fffd) return g;
      } catch { /* 当前环境不支持该编码，保留 UTF-8 结果。 */ }
    }
  }
  return looseTxt;
}
function countFffd(s) {
  let n = 0;
  for (let i = 0; i < s.length; i++) if (s[i] === '\uFFFD') n++;
  return n;
}
function countNonAscii(s) {
  let n = 0;
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) > 0x7f) n++;
  return n;
}
export function normWs(s) { return s.replace(/\s+/g, ' '); }

const OLE2_SIG = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
// 旧版 Office 和加密文档共用 OLE2 文件头。先查加密流，再按目录流名细分。
// 流名通常以 UTF-16LE 存储，不能只搜连续的 ASCII 字符。保留原 type，子类型另存。
const OLE2_SUBTYPE_STREAMS = [
  ['encrypted', ['EncryptedPackage', 'EncryptionInfo']],
  ['word', ['WordDocument']],
  ['excel', ['Workbook', 'Book']],
  ['ppt', ['PowerPoint Document']],
];
function utf16leInterleaved(name) {
  let s = '';
  for (const ch of name) s += ch + '\0';
  return s;
}
export function ole2SubtypeOf(head) {
  for (const [sub, names] of OLE2_SUBTYPE_STREAMS) {
    for (const n of names) {
      if (head.includes(n) || head.includes(utf16leInterleaved(n))) return sub;
    }
  }
  return 'unknown';
}
const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_SIG = [0xff, 0xd8, 0xff];
const BOM_SIGS = [
  [0xef, 0xbb, 0xbf],
  [0xff, 0xfe],
  [0xfe, 0xff],
];
// BMP 和 GIF 还需验证结构，单靠前缀容易把普通文本识别成图片。
const ASCII_IMAGE_SIGS = [
  ['II*\u0000', 'tiff'],
  ['MM\u0000*', 'tiff'],
];

export async function sniff(buf) {
  const head = buf.subarray(0, 65536);
  if (head.length === 0) return { type: 'unknown', detail: 'empty' };
  // ZIP 只查 ASCII 标记，单字节解码可以避免为每个字节拼接临时字符串。
  const ascii = isZipHead(head) ? new TextDecoder('latin1').decode(head) : headAscii(head);
  if (isPdfHead(ascii)) return { type: 'pdf' };
  if (startsWith(head, OLE2_SIG)) return { type: 'doc', ole2Subtype: ole2SubtypeOf(ascii) };
  const image = imageKind(head, ascii, buf);
  if (image) return { type: 'image', detail: image };
  if (isZipHead(head)) return zipKind(ascii);
  // UTF-16 文本常含大量零字节，须在二进制检查前识别 BOM。
  if (BOM_SIGS.some((sig) => startsWith(head, sig))) return { type: 'text' };
  // 损坏的 Office 可能只坏了最前魔数，尾部完整目录仍是 ZIP 的结构证据。
  if (hasZipDirectory(buf)) return { type: 'unknown', detail: 'binary' };
  if (ctrlRatio(head.subarray(0, 4096)) > 0.3) return { type: 'unknown', detail: 'binary' };
  return { type: 'text' };
}

function imageKind(head, ascii, buf) {
  if (startsWith(head, PNG_SIG)) return 'png';
  if (startsWith(head, JPEG_SIG)) return 'jpeg';
  if (isGif(ascii, buf)) return 'gif';
  if (isBmp(head, buf.byteLength)) return 'bmp';
  for (const [prefix, kind] of ASCII_IMAGE_SIGS) {
    if (ascii.startsWith(prefix)) return kind;
  }
  if (ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WEBP') return 'webp';
  return null;
}

function leU16(u8, at) {
  return u8[at] | (u8[at + 1] << 8);
}
function leU32(u8, at) {
  return (u8[at] | (u8[at + 1] << 8) | (u8[at + 2] << 16) | (u8[at + 3] << 24)) >>> 0;
}
// 校验声明大小和像素数据偏移，排除以 BM 开头的普通文本。
function isBmp(head, total) {
  if (head.length < 14) return false;
  const size = leU32(head, 2);
  const offBits = leU32(head, 10);
  if (size !== 0 && (size < 14 || size > total)) return false;
  return offBits >= 14 && offBits <= (size === 0 ? total : size);
}
// 0x3b 也可能是色表、注释或压缩数据。只在完整块之后认 trailer，不解码像素。
function isGif(ascii, buf) {
  if (!ascii.startsWith('GIF87a') && !ascii.startsWith('GIF89a')) return false;
  if (buf.length < 13 || !leU16(buf, 6) || !leU16(buf, 8)) return false;
  let pos = 13 + gifPaletteBytes(buf[10]);
  let hasFrame = false;
  while (pos < buf.length) {
    const marker = buf[pos++];
    if (marker === 0x3b) return hasFrame; // 此后可能有填充或附加元数据。
    if (marker === 0x2c) {
      pos = gifFrameEnd(buf, pos);
      hasFrame = true;
    } else if (marker === 0x21) {
      pos = gifExtensionEnd(buf, pos);
    } else return false;
  }
  return false;
}

function gifPaletteBytes(packed) {
  return packed & 0x80 ? 3 << ((packed & 7) + 1) : 0;
}

// 返回下一块的位置。越界或缺少终止符时返回文件末尾，外层因此找不到 trailer。
function gifSubBlocksEnd(buf, pos) {
  while (pos < buf.length) {
    const size = buf[pos++];
    if (!size) return pos;
    pos += size;
  }
  return buf.length;
}

function gifFrameEnd(buf, pos) {
  if (pos + 9 > buf.length) return buf.length;
  const w = leU16(buf, pos + 4), h = leU16(buf, pos + 6);
  if (!w || !h) return buf.length;
  if (leU16(buf, pos) + w > leU16(buf, 6) || leU16(buf, pos + 2) + h > leU16(buf, 8)) return buf.length;
  pos += 9 + gifPaletteBytes(buf[pos + 8]);
  if (pos >= buf.length) return buf.length;
  const codeSize = buf[pos++];
  if (codeSize < 2 || codeSize > 8 || !buf[pos]) return buf.length;
  return gifSubBlocksEnd(buf, pos);
}

function gifExtensionEnd(buf, pos) {
  const label = buf[pos++];
  // 图形控制扩展只有一个 4 字节块。应用和纯文本扩展的首块长度固定。
  if (label === 0xf9) return buf[pos] === 4 && buf[pos + 5] === 0 ? pos + 6 : buf.length;
  if (label === 0xff && buf[pos] !== 11) return buf.length;
  if (label === 0x01 && buf[pos] !== 12) return buf.length;
  return gifSubBlocksEnd(buf, pos);
}

const PDF_VERSION_RE = /^%PDF-\d\.\d/;
function isPdfHead(ascii) {
  const at = ascii.indexOf('%PDF-');
  if (at < 0 || at > 1024) return false; // 允许签名前有最多 1024 字节杂项
  if (!PDF_VERSION_RE.test(ascii.slice(at, at + 8))) return false;
  return ascii.includes('obj') || ascii.includes('%%EOF');
}

function isZipHead(head) {
  return head[0] === 0x50 && head[1] === 0x4b && (head[2] === 0x03 || head[2] === 0x05 || head[2] === 0x07);
}

// 从 ZIP 内部的目录名区分 Office 文档与普通压缩包。
function zipKind(ascii) {
  if (ascii.includes('word/')) return { type: 'docx' };
  if (ascii.includes('xl/')) return { type: 'xlsx' };
  if (ascii.includes('ppt/')) return { type: 'pptx' };
  return { type: 'zip' };
}

/* 统计 0x00–0x08 和 0x0E–0x1F 的占比，跳过制表符、换行和回车等文本控制符。 */
function ctrlRatio(sample) {
  if (sample.length === 0) return 0;
  let ctrl = 0;
  for (let i = 0; i < sample.length; i++) {
    const b = sample[i];
    if (b <= 0x08 || (b >= 0x0e && b <= 0x1f)) ctrl++;
  }
  return ctrl / sample.length;
}
