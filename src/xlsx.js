// 通过 ZIP 中央目录和 workbook/rels 定位工作表，流式解析工作表与共享字符串；
// 失败时尝试回退到随附库，并记录截断与降级风险。

import { checkedZip } from './zip-size.js';
import { gfmTable } from './gfm-table.js';

const XLSX_SHEET_LIMIT = 5;
const XLSX_ROW_LIMIT = 1000;
// 压缩大小不能反映共享字符串展开后的内存占用。即使文件很大也优先流式读取，整表交给库反而更耗内存。

/* 从 ZIP 尾部向前最多搜 65557 字节，找不到 EOCD 签名 0x06054b50 时返回 -1。 */
function findEocd(buf, n) {
  for (let i = n - 22; i >= Math.max(0, n - 65557); i--) {
    if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x05 && buf[i + 3] === 0x06) return i;
  }
  return -1;
}

function centralEntryAt(buf, dv, off) {
  const nameLen = dv.getUint16(off + 28, true);
  const extraLen = dv.getUint16(off + 30, true);
  const commentLen = dv.getUint16(off + 32, true);
  return {
    name: new TextDecoder().decode(buf.subarray(off + 46, off + 46 + nameLen)),
    span: 46 + nameLen + extraLen + commentLen,
    method: dv.getUint16(off + 10, true),
    compSize: dv.getUint32(off + 20, true),
    uncompSize: dv.getUint32(off + 24, true),
    localOff: dv.getUint32(off + 42, true),
  };
}

/* 按 EOCD 声明的条目数查找 wantedName。签名或边界异常时返回 null，由调用方回退。 */
function findCentralEntry(buf, dv, n, eocd, wantedName) {
  const count = dv.getUint16(eocd + 10, true);
  let off = dv.getUint32(eocd + 16, true);
  for (let k = 0; k < count; k++) {
    if (off + 46 > n || dv.getUint32(off, true) !== 0x02014b50) return null;
    const entry = centralEntryAt(buf, dv, off);
    if (entry.name === wantedName) return entry;
    off += entry.span;
  }
  return null;
}

function singleDisk(dv, end, start, count) {
  return dv.getUint32(end + 4, true) === 0 && dv.getUint16(end + 8, true) === count
    && start + dv.getUint32(end + 12, true) === end && end + 22 + dv.getUint16(end + 20, true) === dv.byteLength;
}

function rangeEntry(dv, off, e) {
  const flags = dv.getUint16(off + 8, true);
  // 仅允许压缩选项、数据描述符和 UTF-8 文件名标志。
  const unsupported = flags & ~0x80e;
  if (unsupported || dv.getUint16(off + 34, true) || ![0, 8].includes(e.method)) return null;
  if (Math.max(e.localOff, e.uncompSize, e.compSize) === 0xffffffff) return null;
  return { ...e, crc: dv.getUint32(off + 16, true) };
}

/** 预检只读取中央目录，不解压工作表。 */
export function zipDirectory(buf, base = 0) {
  const n = buf.byteLength;
  if (n < 22) return null;
  const eocd = findEocd(buf, n);
  if (eocd < 0) return null;
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const count = dv.getUint16(eocd + 10, true);
  const off = dv.getUint32(eocd + 16, true) - base;
  if (off < 0) return null;
  if (base && !singleDisk(dv, eocd, off, count)) return null;
  return directoryEntries(buf, dv, off, count, base ? eocd : null);
}

function directoryEntries(buf, dv, off, count, end) {
  const entries = [];
  let uncompBytes = 0;
  const n = buf.length;
  for (let k = 0; k < count; k++) {
    if (off + 46 > n || dv.getUint32(off, true) !== 0x02014b50) break;
    const e = centralEntryAt(buf, dv, off);
    entries.push(end !== null ? rangeEntry(dv, off, e) : { name: e.name, compSize: e.compSize, uncompSize: e.uncompSize });
    uncompBytes += e.uncompSize;
    off += e.span;
  }
  if (end !== null && (off !== end || entries.length !== count || entries.includes(null))) return null;
  return entries.length > 0 ? { entries, uncompBytes } : null;
}

// 只整段解压工作簿、关系和样式等小条目。工作表和共享字符串展开后可能很大，改用 entryStream 逐块读取。
async function inflateEntry(data, compSize, method) {
  if (method === 0) return { data, compSize };
  if (typeof DecompressionStream === 'undefined') return null;
  const stream = singleInput(data, method);
  const out = await new Response(stream).arrayBuffer().catch(() => null);
  return out ? { data: new Uint8Array(out), compSize } : null;
}

// 用中央目录中的条目大小和本地文件头定位数据。预检只看解压后大小，避免受压缩率干扰。
export function zipEntryMeta(buf, wantedName) {
  const n = buf.byteLength;
  if (n < 22) return null;
  const eocd = findEocd(buf, n);
  if (eocd < 0) return null;
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const entry = findCentralEntry(buf, dv, n, eocd, wantedName);
  if (!entry) return null;
  const { method, compSize, uncompSize, localOff } = entry;
  if (localOff + 30 > n) return null;
  const ln = dv.getUint16(localOff + 26, true);
  const le = dv.getUint16(localOff + 28, true);
  if (localOff + 30 + ln + le + compSize > n) return null;
  return { method, compSize, uncompSize, start: localOff + 30 + ln + le };
}

export async function zipEntry(buf, wantedName) {
  if (buf.part) {
    const entry = await buf.part(wantedName);
    if (!entry) return null;
    const data = new Uint8Array(await entry.blob.arrayBuffer());
    return inflateEntry(data, entry.meta.compSize, entry.meta.method);
  }
  const meta = zipEntryMeta(buf, wantedName);
  if (!meta) return null;
  return inflateEntry(buf.subarray(meta.start, meta.start + meta.compSize), meta.compSize, meta.method);
}

// 原生解压器可能先积累一次输入的全部输出。分批送入压缩数据，避免整张表同时驻留。
const INFLATE_INPUT = 64 * 1024;
const splitStreams = new WeakMap();

// 小条目保持一次输入和原有取消时机，避免分块开销。高压缩比的表也要按展开规模判断。
function needsChunks(meta) {
  return meta.method === 8 && meta.compSize > 2 * INFLATE_INPUT
    && (meta.compSize > 1024 * 1024 || meta.uncompSize > 8 * 1024 * 1024);
}

export function entryStream(buf, meta) {
  if (!meta) return null;
  const slice = buf.subarray(meta.start, meta.start + meta.compSize);
  if (!needsChunks(meta)) return singleInput(slice, meta.method);
  let offset = 0;
  const src = new ReadableStream({
    pull(c) {
      // 第一批多留一块，压缩率接近 1 时也能读到完整的原生输出块。
      const size = offset === 0 ? 2 * INFLATE_INPUT : INFLATE_INPUT;
      const end = Math.min(offset + size, slice.length);
      c.enqueue(slice.subarray(offset, end));
      offset = end;
      if (end === slice.length) c.close();
    },
  });
  if (typeof DecompressionStream === 'undefined') return null;
  const { readable, writable } = new DecompressionStream('deflate-raw');
  // 首块之后继续读取时，写入失败与关闭时才发现的截短有不同的报错时机。
  const state = { closing: false, prefix: () => slice.subarray(0, offset) };
  splitStreams.set(readable, state);
  src.pipeTo(writable, { preventClose: true }).then(() => {
    state.closing = true;
    return writable.close();
  }).catch(() => {}); // 解压错误由 readable 传给消费方。
  return readable;
}

function singleInput(slice, method) {
  const src = new ReadableStream({
    start(c) {
      c.enqueue(slice);
      c.close();
    },
  });
  if (method === 0) return src;
  if (typeof DecompressionStream === 'undefined') return null;
  return src.pipeThrough(new DecompressionStream('deflate-raw'));
}

function parseSheetTags(wbText) {
  const sheets = [];
  const sheetRe = /<sheet\s[^>]*>/g;
  let sm;
  while ((sm = sheetRe.exec(wbText))) {
    const tag = sm[0];
    const nm = /name\s*=\s*"([^"]*)"/.exec(tag);
    const rid = /r:id\s*=\s*"([^"]*)"/.exec(tag);
    if (!nm || !rid) throw new Error('workbook.xml sheet 定义缺 name/r:id，回退库解析');
    sheets.push({ name: decodeXml(nm[1]), rid: rid[1] });
  }
  if (sheets.length === 0) throw new Error('workbook.xml 无 sheet 定义，回退库解析');
  return sheets;
}
function parseRelsMap(relText, allowSingleQuotes = false) {
  const map = new Map();
  const relRe = /<Relationship\s[^>]*>/g;
  let rm;
  while ((rm = relRe.exec(relText))) {
    const tag = rm[0];
    const idM = /Id\s*=\s*"([^"]*)"/.exec(tag) || (allowSingleQuotes && /Id\s*=\s*'([^']*)'/.exec(tag));
    const tgM = /Target\s*=\s*"([^"]*)"/.exec(tag) || (allowSingleQuotes && /Target\s*=\s*'([^']*)'/.exec(tag));
    if (idM && tgM) map.set(idM[1], tgM[1]);
  }
  return map;
}
function parseDate1904(wbText) {
  const tag = /<workbookPr\s[^>]*>/.exec(wbText);
  const m = tag ? /date1904\s*=\s*["']([^"']*)["']/.exec(tag[0]) : null;
  const v = m ? m[1].trim().toLowerCase() : '';
  return v === '1' || v === 'true';
}
// Excel 重排或删除工作表后，文件名后缀与标签顺序可能不一致。按 r:id 从关系表查真实路径，
// 传入 meta 时顺便从 workbook.xml 读取日期系统。映射不全时由调用方尝试回退。
export async function xlsxWorkbookMap(buf, meta) {
  const wb = await zipEntry(buf, 'xl/workbook.xml');
  if (!wb) throw new Error('缺 xl/workbook.xml，回退库解析');
  const wbText = new TextDecoder().decode(wb.data);
  if (meta) meta.date1904 = parseDate1904(wbText);
  const sheets = parseSheetTags(wbText);
  const rels = await zipEntry(buf, 'xl/_rels/workbook.xml.rels');
  if (!rels) throw new Error('缺 xl/_rels/workbook.xml.rels，回退库解析');
  const ridToTarget = parseRelsMap(new TextDecoder().decode(rels.data));
  const map = [];
  for (const s of sheets) {
    const target = normalizeSheetTarget(ridToTarget.get(s.rid));
    if (!target) throw new Error('workbook.xml.rels 缺 r:id 映射（' + s.rid + '），回退库解析');
    map.push({ name: s.name, target });
  }
  return map;
}

// 关系目标可能带绝对路径或多余的相对前缀，统一从工作簿所在的 xl/ 目录查找。
function normalizeSheetTarget(raw) {
  if (!raw) return null;
  let target = raw.replace(/^\/+/, '');
  target = target.replace(/^(?:\.{1,2}\/)+/, '');
  return target.startsWith('xl/') ? target : 'xl/' + target;
}

// 返回工作簿标签顺序的表名，无法解析时返回 null。
export async function xlsxSheetNames(buf) {
  const map = await xlsxWorkbookMap(buf).catch(() => null);
  return map && map.length > 0 ? map.map((s) => s.name) : null;
}

// 实体只解码一遍，避免把转义后的实体再次展开。数字实体按完整码点转换，以支持补充平面字符。
const XML_NAMED_ENTITIES = { amp: '&', quot: '"', lt: '<', gt: '>', apos: "'" };
const XML_ENTITY_RE = /&(amp|quot|lt|gt|apos);|&#x([0-9a-fA-F]+);|&#(\d+);/g;
const MAX_CODE_POINT = 0x10ffff;
function decodeXmlEntity(all, named, hex, dec) {
  if (named !== undefined) return XML_NAMED_ENTITIES[named];
  const cp = parseInt(hex === undefined ? dec : hex, hex === undefined ? 10 : 16);
  return cp <= MAX_CODE_POINT ? String.fromCodePoint(cp) : all;
}
function decodeXml(s) {
  return String(s || '').replace(XML_ENTITY_RE, decodeXmlEntity);
}

/* t、s 分别是类型和样式，r 是单元格引用，如 C2。 */
function parseCellAttrs(attrs) {
  const tMatch = / t="([^"]*)"/.exec(attrs);
  const sMatch = / s="([^"]*)"/.exec(attrs);
  const rMatch = / r="([^"]*)"/.exec(attrs);
  return { t: tMatch ? tMatch[1] : '', s: sMatch ? sMatch[1] : '', r: rMatch ? rMatch[1] : '' };
}

// 核对标签名后的字符，避免把 rowBreak 当成 row。end 之前的内容可以丢弃，
// 窗口末尾不完整的标签要留给下一块。
function findTagStartInfo(s, tag, valid, from = 0) {
  let i = from;
  while (true) {
    const cs = s.indexOf(tag, i);
    if (cs < 0) return { start: -1, end: Math.max(from, s.length - tag.length + 1) };
    if (valid.includes(s[cs + tag.length])) return { start: cs, end: cs };
    i = cs + tag.length + 1;
  }
}

function findTagStart(s, tag, p, valid) {
  return findTagStartInfo(s, tag, valid, p).start;
}

// 自闭合单元格的 v 为空字符串，不含 isText 字段。其余单元格读取 <v>，类型为 inlineStr 时还会提取内联文本。
function parseCellAt(body, cs) {
  const ct = body.indexOf('>', cs);
  if (ct < 0) return null;
  const attrs = body.slice(cs + 2, ct);
  const { t, s, r } = parseCellAttrs(attrs);
  if (attrs.trimEnd().endsWith('/')) return { cell: { t, s, r, v: '' }, next: ct + 1 };
  const ce = body.indexOf('</c>', ct);
  if (ce < 0) return null;
  const inner = body.slice(ct + 1, ce);
  const vm = /<v[^>]*>([^<]*)<\/v>/.exec(inner);
  const isText = t === 'inlineStr' ? extractInlineText(inner) : '';
  return { cell: { t, s, r, v: vm ? vm[1] : '', isText }, next: ce + 4 };
}

function parseRowCells(body, maxS) {
  const cells = [];
  let max = maxS;
  let p = 0;
  while (true) {
    const cs = findTagStart(body, '<c', p, ' >/');
    if (cs < 0) break;
    const parsed = parseCellAt(body, cs);
    if (!parsed) break;
    if (parsed.cell.t === 's' && parsed.cell.v !== '') {
      const si = parseInt(parsed.cell.v, 10);
      if (!Number.isNaN(si) && si > max) max = si;
    }
    cells.push(parsed.cell);
    p = parsed.next;
  }
  return { cells, maxS: max };
}

// 输入分批后每批末尾可能多出一个短块。以原生首块为单位补齐，避免改变行边界和扫描字节数。
function blockReader(reader) {
  let width, rest;
  return async () => {
    const first = rest || (await reader.read()).value;
    if (!first) return { done: true };
    width ??= first.length;
    rest = null;
    if (first.length === width) return { value: first };
    const block = new Uint8Array(width);
    let used = 0, chunk = first;
    while (chunk) {
      const take = Math.min(width - used, chunk.length);
      block.set(chunk.subarray(0, take), used);
      used += take;
      if (take < chunk.length) rest = chunk.subarray(take);
      if (used === width) break;
      chunk = (await reader.read()).value;
    }
    return { value: block.subarray(0, used) };
  };
}

// 单次输入时解压器已检查整段。分批时不能因截断而漏掉压缩错误，余下的块不再解码或计入扫描量。
async function checkTail(reader) {
  while (true) {
    const { done, value } = await reader.read();
    if (done) return;
    value.buffer.transfer?.(0);
  }
}

// 仅在窗口已满足且关闭失败时，用扫描期间拉取的压缩数据重现单次输入的取消时机。
// 必须读到同样多的字节；窗口不足或提前报错时仍返回原错误，避免重放整张大表。
// 手动关闭 WritableStream 的拒绝会带 WebIDL 调用前缀；单次输入管道只抛解压原因。
// 保留原错误类型与文本，避免分批和单次输入两条路径给用户不同错误文案。
function plainDecompressError(error) {
  const message = String(error?.message || '');
  const wrapped = /^Failed to execute '[^']+' on '[^']+': ([\s\S]*)$/.exec(message);
  if (!wrapped) return error;
  const Ctor = typeof error.constructor === 'function' ? error.constructor : Error;
  return new Ctor(wrapped[1]);
}

async function finishSplit(reader, state, bytes) {
  const prefix = state.prefix();
  try {
    await checkTail(reader);
  } catch (error) {
    const plain = plainDecompressError(error);
    if (!state.closing) throw plain;
    const probe = textPuller(singleInput(prefix, 8));
    while (probe.bytes < bytes) {
      if (!(await probe.more())) throw plain;
      probe.pending = '';
    }
    await probe.finish();
  }
}

/** 分块解码要保留跨块的 UTF-8 字节。pending 只存还没消费的文本。 */
function textPuller(stream) {
  const reader = stream.getReader();
  const split = splitStreams.get(stream);
  const read = split ? blockReader(reader) : () => reader.read();
  const dec = new TextDecoder();
  let blocks = 0;
  const p = { pending: '', bytes: 0, ended: false };
  p.more = async () => {
    if (p.ended) return false;
    let chunk;
    try {
      chunk = await read();
    } catch (error) {
      throw split ? plainDecompressError(error) : error;
    }
    const { done, value } = chunk;
    if (done) {
      p.ended = true;
      return false;
    }
    blocks++;
    p.bytes += value.byteLength;
    p.pending += dec.decode(value, { stream: true });
    return true;
  };
  p.consume = (n) => {
    p.pending = p.pending.slice(n);
  };
  // 单次输入时，首个待决读取可以先得到数据，写入错误从下一次读取才可见。
  // 若首块就满足窗口，沿用原生取消，不能额外读取一次而改变结果。
  p.finish = () => split && blocks > 1 ? finishSplit(reader, split, p.bytes) : reader.cancel().catch(() => {});
  return p;
}

/** 行标签可能横跨两个块，等到整行完整再消费。 */
function takeRowUnit(text) {
  const { start, end } = findTagStartInfo(text, '<row', ' >/');
  if (start < 0) return { kind: 'none', keepFrom: end };
  const tagEnd = text.indexOf('>', start);
  if (tagEnd < 0) return { kind: 'partial', keepFrom: start };
  if (text.slice(start, tagEnd + 1).endsWith('/>')) return { kind: 'row', body: null, next: tagEnd + 1 };
  const re = text.indexOf('</row>', tagEnd);
  if (re < 0) return { kind: 'partial', keepFrom: start };
  return { kind: 'row', body: text.slice(tagEnd + 1, re), next: re + 6 };
}

/** 多读一行才能区分恰好达到上限和确实需要截断。 */
async function scanSheetRowsStream(stream, rowLimit) {
  const p = textPuller(stream);
  const rawRows = [];
  let maxS = -1;
  while (rawRows.length <= rowLimit) {
    const unit = takeRowUnit(p.pending);
    if (unit.kind !== 'row') {
      if (unit.keepFrom) p.consume(unit.keepFrom);
      if (!(await p.more())) break;
      continue;
    }
    if (unit.body === null) {
      rawRows.push([]);
    } else {
      const scanned = parseRowCells(unit.body, maxS);
      maxS = scanned.maxS;
      rawRows.push(scanned.cells);
    }
    p.consume(unit.next);
  }
  const bytes = p.bytes;
  const more = rawRows.length > rowLimit;
  await p.finish();
  return { rawRows: rawRows.slice(0, rowLimit), maxS, more, bytes };
}

function inRange(i, to) {
  return i >= 0 && i < to;
}
function elemAt(s, i, name) {
  if (s[i] !== '<' || !s.startsWith(name, i + 1)) return false;
  const c = s[i + 1 + name.length];
  return c === ' ' || c === '>' || c === '/';
}
/** 跳过注音，遇到半个标签返回 -1 等待下一块。正文在前时先交给调用方读取。 */
function skipRPhBlock(s, from, to) {
  const rp = s.indexOf('<rPh', from);
  if (!inRange(rp, to) || !elemAt(s, rp, 'rPh')) return from;
  const ts = s.indexOf('<t', from);
  if (inRange(ts, rp)) return from;
  const gt = s.indexOf('>', rp);
  if (!inRange(gt, to)) return -1;
  if (s[gt - 1] === '/') return gt + 1;
  const end = s.indexOf('</rPh>', gt);
  return inRange(end, to) ? end + 6 : -1;
}

/** 只在当前窗口内读取完整的文本元素。 */
function takeT(s, from, to) {
  const ts = s.indexOf('<t', from);
  if (ts < 0 || ts > to) return null;
  if (s[ts + 2] !== ' ' && s[ts + 2] !== '>') return { text: '', next: ts + 3 };
  const tp = s.indexOf('>', ts);
  if (tp < 0) return null;
  const te = s.indexOf('</t>', tp);
  if (te < 0 || te > to) return null;
  return { text: s.slice(tp + 1, te), next: te + 4 };
}

// 拼接正文时整段跳过 rPh。否则注音也会拼进单元格，原来的「漢字」会变成「漢字かんじ」。
function collectTTexts(s, from, to) {
  let out = '';
  let p = from;
  while (p < to) {
    const skip = skipRPhBlock(s, p, to);
    if (skip === -1) break;
    if (skip > p) {
      p = skip;
      continue;
    }
    const t = takeT(s, p, to);
    if (t === null) break;
    out += t.text;
    p = t.next;
  }
  return out;
}

function extractInlineText(inner) {
  const isOpen = inner.indexOf('<is');
  if (isOpen < 0) return '';
  if (inner[isOpen + 3] !== ' ' && inner[isOpen + 3] !== '>') return '';
  const gt = inner.indexOf('>', isOpen);
  const isEnd = inner.indexOf('</is>', gt);
  if (gt < 0 || isEnd < 0) return '';
  return collectTTexts(inner, gt + 1, isEnd);
}

function takeSiUnit(text) {
  let pos = 0;
  while (true) {
    const si = text.indexOf('<si', pos);
    if (si < 0) return { kind: 'none', keepFrom: Math.max(0, text.length - 3) }; // 尾部半个 <si 必须留
    if (text[si + 3] !== ' ' && text[si + 3] !== '>') {
      pos = si + 4;
      continue;
    }
    const se = text.indexOf('</si>', si);
    if (se < 0) return { kind: 'partial', keepFrom: si };
    return { kind: 'si', from: si + 3, to: se, next: se + 5 };
  }
}

/** 共享字符串只读到引用的最大索引 maxS，避免展开整张字符串表。 */
async function parseSharedStringsStream(stream, maxS) {
  const p = textPuller(stream);
  const out = [];
  while (out.length <= maxS) {
    const unit = takeSiUnit(p.pending);
    if (unit.kind !== 'si') {
      if (unit.keepFrom) p.consume(unit.keepFrom);
      if (!(await p.more())) break;
      continue;
    }
    // 将查找注音标签的范围限定在当前字符串，避免每次搜索余下的整个分块。
    const body = p.pending.slice(unit.from, unit.to);
    out.push(decodeXml(collectTTexts(body, 0, body.length)));
    p.consume(unit.next);
  }
  const bytes = p.bytes;
  await p.finish();
  return { list: out, bytes };
}

function xlsxCellText(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v);
}
function xlsxRowsToMd(rows) {
  if (!rows || rows.length === 0) return '（空 sheet）';
  const esc = (s) => xlsxCellText(s).replace(/\|/g, '\\|').replace(/\r\n?|\n/g, '<br>').replace(/\s+/g, ' ');
  return gfmTable(rows, esc);
}

const MS_PER_DAY = 86400000;
function serialToYmd(baseUtcMs, off) {
  const d = new Date(baseUtcMs + off * MS_PER_DAY);
  const y = d.getUTCFullYear();
  const mo = String(d.getUTCMonth() + 1).padStart(2, '0');
  const da = String(d.getUTCDate()).padStart(2, '0');
  return y + '-' + mo + '-' + da;
}
// 只保留日期部分。1900 日期系统包含虚构的闰日，序列 60 和 61 都映射到 3 月 1 日。
// 1904 日期系统从 1904 年元旦直接起算。
function excelSerialToDate(serial, date1904) {
  const s = Math.floor(serial);
  if (date1904) return serialToYmd(Date.UTC(1904, 0, 1), s);
  let off = s;
  if (s >= 1 && s < 61) off = s + 1;
  return serialToYmd(Date.UTC(1899, 11, 30), off);
}
function isoDateOnly(v) {
  return /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : decodeXml(v);
}
// 去掉格式中的颜色、区域和时长标记，避免把方括号里的字母当成日期字段。
function stripBracketed(code) {
  let out = '';
  let p = 0;
  while (true) {
    const b = code.indexOf('[', p);
    if (b < 0) { out += code.slice(p); break; }
    out += code.slice(p, b);
    const e = code.indexOf(']', b + 1);
    if (e < 0) break; // 未闭合括号段：舍弃余部
    p = e + 1;
  }
  return out;
}
// 缺少编号或格式代码时跳过该格式。
function parseNumFmtCodes(stylesXml) {
  const codes = new Map();
  const nfRe = /<numFmt\s[^>]*>/g;
  let nm;
  while ((nm = nfRe.exec(stylesXml))) {
    const tag = nm[0];
    const idM = /numFmtId\s*=\s*"([^"]*)"/.exec(tag);
    const fcM = /formatCode\s*=\s*"([^"]*)"/.exec(tag);
    if (idM && fcM) codes.set(parseInt(idM[1], 10), decodeXml(fcM[1]));
  }
  return codes;
}
/* 样式索引对应 cellXfs 中的 xf 顺序，缺 numFmtId 时按 0 处理。 */
function parseXfIds(cellXfsXml) {
  const ids = [];
  const xfRe = /<xf\s[^>]*>/g;
  let xm;
  while ((xm = xfRe.exec(cellXfsXml))) {
    const idM = /numFmtId\s*=\s*"([^"]*)"/.exec(xm[0]);
    ids.push(idM ? parseInt(idM[1], 10) : 0);
  }
  return ids;
}
function isBuiltinDateId(id) {
  return (id >= 14 && id <= 22) || (id >= 27 && id <= 36) || (id >= 45 && id <= 47) || (id >= 50 && id <= 58);
}
/* 内置日期格式按 id 识别。自定义格式先去掉方括号段再找 y/m/d/h/s，避免误判 [Red]。 */
function isDateFormat(id, numFmtCodes) {
  if (!id) return false;
  if (isBuiltinDateId(id)) return true;
  const code = numFmtCodes.get(id);
  return typeof code === 'string' && /[ymdhs]/i.test(stripBracketed(code));
}
function parseStylesDateFormats(stylesXml) {
  const start = stylesXml.indexOf('<cellXfs');
  const end = start >= 0 ? stylesXml.indexOf('</cellXfs>', start) : -1;
  if (start < 0 || end < 0) throw new Error('styles.xml 缺 cellXfs，回退库解析');
  const numFmtCodes = parseNumFmtCodes(stylesXml);
  const xfIds = parseXfIds(stylesXml.slice(start, end));
  const dateFlags = xfIds.map((id) => isDateFormat(id, numFmtCodes));
  return {
    isDateStyle(styleIdx) { return !!dateFlags[styleIdx]; },
  };
}
const NO_DATE_STYLES = { isDateStyle: () => false };

// 数值还可能以 1.5E2 这样的科学计数法存储。
const NUMERIC_VALUE_RE = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/;

// 统计尾数的有效数字，忽略符号、指数和首尾零。
function sigDigitsOf(literal) {
  const s = String(literal).trim().replace(/^[+-]/, '');
  const e = s.search(/[eE]/);
  const mant = e < 0 ? s : s.slice(0, e); // 尾数部分（科学计数法的指数不参与有效数字计数）
  const dot = mant.indexOf('.');
  const digits = dot < 0 ? mant : mant.slice(0, dot) + mant.slice(dot + 1);
  // 线性扫描首尾零，避免长串匹配失败时反复回溯。
  for (let i = 0; i < digits.length; i++) {
    const c = digits.charCodeAt(i);
    if (c < 48 || c > 57) return null;
  }
  let a = 0;
  let b = digits.length;
  while (a < b && digits[a] === '0') a++;
  while (b > a && digits[b - 1] === '0') b--;
  return b - a;
}
// Excel 可能把 34.2 存成 34.200000000000003。仅对带小数点且超过 15 位有效数字的有限数值，按 15 位有效数字修整尾差。
// 不含小数点的整数字面量保留原文，转成 Number 可能丢失精度。
function formatNumericLiteral(lit) {
  const sig = sigDigitsOf(lit);
  if (sig === null || sig <= 15) return lit;
  if (!lit.includes('.')) return lit;
  const n = Number(lit);
  if (!Number.isFinite(n)) return lit;
  const short = String(Number(n.toPrecision(15)));
  return short === 'NaN' || short === '' ? lit : short;
}
function serialDateOrRaw(c, styles, date1904) {
  const isNum = NUMERIC_VALUE_RE.test(c.v);
  if (isNum && c.s !== '' && styles.isDateStyle(parseInt(c.s, 10))) {
    return excelSerialToDate(parseFloat(c.v), date1904);
  }
  const raw = decodeXml(c.v);
  return isNum ? formatNumericLiteral(raw) : raw;
}

/* 布尔单元格只转换 1/0，其余原样保留。 */
function boolCellText(v) {
  if (v === '1') return 'true';
  if (v === '0') return 'false';
  return v;
}
/* s 查共享字符串，inlineStr 读 is/t，str 读 v，b 转布尔值。
 * d 和带日期样式的序列号只保留到天，其他数值按 formatNumericLiteral 显示。 */
function cellToString(c, ss, styles, date1904) {
  if (c.t === 's') {
    const si = parseInt(c.v, 10);
    if (Number.isNaN(si)) return '';
    return ss[si] !== undefined ? ss[si] : '';
  }
  if (c.t === 'inlineStr') return decodeXml(c.isText);
  if (c.t === 'str') return decodeXml(c.v);
  if (c.t === 'b') return boolCellText(c.v);
  if (c.t === 'd') return isoDateOnly(c.v);
  return serialDateOrRaw(c, styles, date1904);
}
// 把单元格引用转换为从零开始的列号，兼容小写列标。
// 列号超过 16384 时返回 -1，避免畸形引用让补空操作耗尽内存。
const XLSX_MAX_COLS = 16384;
function refLetterValue(ch) {
  if (ch >= 65 && ch <= 90) return ch - 64;
  if (ch >= 97 && ch <= 122) return ch - 96;
  return 0;
}
function colIndexOfRef(ref) {
  let n = 0;
  let i = 0;
  while (i < ref.length) {
    const v = refLetterValue(ref.charCodeAt(i));
    if (v === 0) break;
    n = n * 26 + v;
    if (n > XLSX_MAX_COLS) return -1;
    i++;
  }
  return i === 0 ? -1 : n - 1;
}

// 稀疏行可能只写 A2 和 C2。按引用放回原列并补空，避免 C2 挤进第二列。
// 缺少列标或列标越界时，按文档顺序追加到行尾。
function rowToTexts(cells, ss, styles, date1904) {
  const out = [];
  cells.forEach((c) => {
    const col = colIndexOfRef(c.r || '');
    const at = col >= 0 ? col : out.length;
    while (out.length < at) out.push('');
    out[at] = cellToString(c, ss, styles, date1904);
  });
  return out;
}

// 压缩输入必须保留到尾部校验和可能的错误重放结束，随后才可读取下一张表或字符串表。
async function scanPart(buf, name, scan, limit, shared = false) {
  if (!buf.part) {
    const stream = shared ? fallbackStream(buf, name) : entryStream(buf, zipEntryMeta(buf, name));
    return scan(stream, limit);
  }
  const entry = await buf.part(name);
  if (!entry) return scan(null, limit);
  const data = new Uint8Array(await entry.blob.arrayBuffer());
  try {
    return await scan(entryStream(data, { ...entry.meta, start: 0 }), limit);
  } finally {
    data.buffer.transfer?.(0);
  }
}

async function scanStrings(stream, maxS) {
  return stream ? parseSharedStringsStream(stream, maxS) : { list: [], bytes: 0 };
}

// scanned 只计保留的行，bytes 只计交给文本解码器的工作表和共享字符串字节。
async function xlsxParseSheetStream(buf, target, rowLimit, dateStyles, date1904) {
  const styles = dateStyles || NO_DATE_STYLES;
  const scan = (stream, limit) => {
    if (!stream) throw new Error('缺工作表 XML（' + target + '），回退库解析');
    return scanSheetRowsStream(stream, limit);
  };
  const { rawRows, maxS, more, bytes } = await scanPart(buf, target, scan, rowLimit);
  const { list: strings, bytes: strBytes } = maxS < 0 ? { list: [], bytes: 0 }
    : await scanPart(buf, 'xl/sharedStrings.xml', scanStrings, maxS, true);
  const rows = rawRows.map((cells) => rowToTexts(cells, strings, styles, date1904));
  return { rows: rows.slice(0, rowLimit), scanned: rows.length, truncated: more, bytes: bytes + strBytes };
}

function truncationMessage(readCount, totalRows, skipped) {
  let msg = `已截断：已读取前 ${readCount} 个 sheet 共 ${totalRows} 行（每 sheet 保留前 ${XLSX_ROW_LIMIT} 行`;
  if (skipped > 0) msg += `；另有 ${skipped} 个 sheet 未读取`;
  return msg + '）';
}

function rowLoss(sheet, count) {
  const kept = XLSX_ROW_LIMIT;
  const detail = count === undefined ? { atLeast: 1 } : { count };
  const amount = count === undefined ? '至少另有 1' : '另有 ' + count;
  const message = '工作表「' + sheet + '」已保留 ' + kept + ' 行，' + amount + ' 行未读取';
  return { code: 'xlsx.rows', sheet, kept, ...detail, message };
}

// 两条路径共用截断提示。流式只探测上限外第一行，不能推算余下总数。
function finishSheets(parts, warnings, issues, readCount, totalRows, names) {
  const skipped = names.length - readCount;
  if (skipped > 0) {
    const message = `另有 ${skipped} 个 sheet 未读取（v1 上限 ${XLSX_SHEET_LIMIT} 个）`;
    parts.push('> ' + message);
    const sheets = names.slice(readCount);
    issues.push({ code: 'xlsx.sheets', count: skipped, sheets, message: message + '：' + sheets.join('、') });
  }
  const truncated = skipped > 0 || issues.some(item => item.code === 'xlsx.rows');
  if (truncated) warnings.push(truncationMessage(readCount, totalRows, skipped));
  return { markdown: parts.join('\n\n').trim(), warnings, issues, truncated };
}

// 逐表流式解析，任一工作表解析失败时由外层尝试回退到随附库。
async function xlsxSelfParse(buf, readMap, names, date1904) {
  // 样式表缺失或解压返回 null 时，日期序列号按普通数值处理。
  // 解析样式表时，缺少 cellXfs 起始或结束标记才会抛错并触发回退。畸形的 xf 可能被跳过，导致日期未被识别。
  const stylesXml = await fallbackXml(buf, 'xl/styles.xml');
  const dateStyles = stylesXml === null ? null : parseStylesDateFormats(stylesXml);
  const parts = [];
  const warnings = [];
  const issues = [];
  let totalRows = 0;
  let scanBytes = 0;
  for (let i = 0; i < readMap.length; i++) {
    const s = readMap[i];
    const sheet = await xlsxParseSheetStream(buf, s.target, XLSX_ROW_LIMIT, dateStyles, date1904);
    totalRows += sheet.scanned;
    scanBytes += sheet.bytes;
    if (sheet.truncated) issues.push(rowLoss(s.name ?? 'Sheet1'));
    parts.push(`### Sheet: ${s.name === null ? 'Sheet1' : s.name}\n\n${xlsxRowsToMd(sheet.rows)}`);
  }
  return {
    ...finishSheets(parts, warnings, issues, readMap.length, totalRows, names),
    backend: 'xlsx-self',
    scan: { bytes: scanBytes, rows: totalRows },
  };
}

// 损坏的 ZIP 可能让库抛出底层异常，统一转换为文件读取错误。
async function readSheetSafely(readXlsx, ab, name) {
  try {
    checkedZip(new Uint8Array(ab), false);
    return await readXlsx(ab, name ? { sheet: name } : undefined);
  } catch {
    throw new Error('文件已损坏或不是有效的 Excel 文档（zip/解析失败），请用 Excel/WPS 另存后重试');
  }
}

// 库按 dimension 声明的范围建表，超出范围的单元格可能丢失。
// 仅在回退前探测表名、行列损失和日期风险。未探测到的项可能缺少提示，读流异常会向上抛出，阻断库调用。

const SHEET_NAME_RE = /\sname\s*=\s*(["'])(.*?)\1/;
const SHEET_RID_RE = /r:id\s*=\s*["']([^"']*)["']/;

/* 回退时尽量读出 name 和 r:id，缺 r:id 也保留表名。主路径仍只认双引号，
 * 放宽 parseSheetTags 会改变单引号属性触发回退的条件。 */
function parseSheetTagsLoose(wbText) {
  const out = [];
  const re = /<sheet\s[^>]*>/g;
  let m;
  while ((m = re.exec(wbText))) {
    const nm = SHEET_NAME_RE.exec(m[0]);
    if (!nm) continue;
    const rid = SHEET_RID_RE.exec(m[0]);
    out.push({ name: decodeXml(nm[2]), rid: rid ? rid[1] : '' });
  }
  return out;
}

// 混合压缩时，工作表本身可直读，引用的共享字符串和样式却可能需要解压。
// 与库回退的诊断共用按需解压，读满行数或取到最后一个所需字符串就停止解析文本。
function fallbackStream(buf, name) {
  const meta = zipEntryMeta(buf, name);
  if (meta?.method !== 8 || typeof DecompressionStream !== 'undefined') return entryStream(buf, meta);
  let pos = meta.start;
  const end = pos + meta.compSize;
  let inflater;
  return new ReadableStream({
    start(controller) {
      inflater = new globalThis.fflate.Inflate(chunk => controller.enqueue(chunk));
    },
    pull(controller) {
      const next = Math.min(pos + 4096, end);
      inflater.push(buf.subarray(pos, next), next === end);
      pos = next;
      if (pos === end) controller.close();
    },
  }, { highWaterMark: 0 });
}

// 仅工作簿、关系和样式按小条目读完。有原生解压能力时沿用原读取路径。
async function fallbackXml(buf, name) {
  if (typeof DecompressionStream !== 'undefined') {
    const entry = await zipEntry(buf, name);
    return entry ? new TextDecoder().decode(entry.data) : null;
  }
  const stream = fallbackStream(buf, name);
  return stream ? new Response(stream).text() : null;
}

async function xlsxFallbackSheets(buf) {
  const wb = await fallbackXml(buf, 'xl/workbook.xml');
  if (!wb) return [];
  const sheets = parseSheetTagsLoose(wb);
  if (sheets.length === 0) return [];
  const rels = await fallbackXml(buf, 'xl/_rels/workbook.xml.rels');
  const ridToTarget = rels ? parseRelsMap(rels, true) : new Map();
  return sheets.map((s) => ({ name: s.name, target: normalizeSheetTarget(ridToTarget.get(s.rid)) }));
}

function dimCorner(text) {
  const m = /^\$?([A-Za-z]+)\$?(\d+)?$/.exec(String(text || '').trim());
  if (!m) return null;
  const col = colIndexOfRef(m[1]);
  if (col < 0) return null;
  return { cols: col + 1, rows: m[2] ? parseInt(m[2], 10) : 1 };
}

function parseDimensionRef(ref) {
  const parts = String(ref || '').split(':');
  const a = dimCorner(parts[0]);
  const b = parts.length > 1 ? dimCorner(parts[1]) : a;
  if (!a || !b) return null;
  return { cols: Math.max(a.cols, b.cols), rows: Math.max(a.rows, b.rows) };
}

// 单元格可能跳列或缺少列标。行宽取单元格数量和最右有效列号（从 1 起）中的较大值。
function rowColCount(body) {
  if (!body) return 0;
  // 这里只需要坐标，无需解析单元格内容。回退库能读两种属性引号。
  let count = 0, right = 0;
  for (const [tag] of body.matchAll(/<c(?=[\s/>])[^>]*>/g)) {
    count++;
    const ref = /\sr\s*=\s*["']([^"']*)["']/.exec(tag);
    if (ref) right = Math.max(right, colIndexOfRef(ref[1]) + 1);
  }
  return Math.max(count, right);
}

function takeDimension(text, probe) {
  const m = /<dimension\s[^>]*\bref\s*=\s*["']([^"']*)["']/.exec(text);
  if (!m) return false;
  probe.declared = parseDimensionRef(m[1]);
  return true;
}

// 必须在消费首行前读取 dimension，否则和首行落在同一块的声明会被一起丢掉。
// 限制向前探测的字节数，避免缺失 sheetData 的文件被全部读入。
const DIM_SCAN_BYTES = 256 * 1024;
async function readDeclaredArea(p, probe) {
  while (true) {
    // 单个解压块可能超过探测上限，先检查已读到的表头，再决定是否拉下一块。
    const head = p.pending.slice(0, DIM_SCAN_BYTES);
    if (takeDimension(head, probe) || head.includes('<sheetData')) return;
    if (p.bytes >= DIM_SCAN_BYTES || !(await p.more())) return;
  }
}

async function pullRowUnit(p) {
  while (true) {
    const unit = takeRowUnit(p.pending);
    if (unit.kind === 'row') return unit;
    if (unit.keepFrom) p.consume(unit.keepFrom);
    if (!(await p.more())) return null;
  }
}

// 对比表头声明和已扫描行的实际范围，只检查本次导出可能涉及的行。
async function probeSheetArea(buf, target, rowLimit) {
  const stream = fallbackStream(buf, target);
  if (!stream) return null;
  const p = textPuller(stream);
  const probe = { declared: null, cols: 0, rows: 0 };
  await readDeclaredArea(p, probe);
  while (probe.rows < rowLimit) {
    const unit = await pullRowUnit(p);
    if (!unit) break;
    probe.rows += 1;
    probe.cols = Math.max(probe.cols, rowColCount(unit.body));
    p.consume(unit.next);
  }
  await p.finish();
  return probe;
}

/* 确认少了行或列才提示。 */
function areaLossWarning(name, probe, issues) {
  if (!probe || !probe.declared) return null;
  const d = probe.declared;
  const lostCols = Math.max(0, probe.cols - d.cols);
  const lostRows = Math.max(0, probe.rows - d.rows);
  if (lostCols === 0 && lostRows === 0) return null;
  const sheet = name ?? 'Sheet1';
  const head = '工作表「' + sheet + '」：文件声明的';
  if (lostCols) issues.push({ code: 'xlsx.columnsLost', sheet, count: lostCols, message: head + '表宽不足，右侧 ' + lostCols + ' 列已被丢弃' });
  if (lostRows) issues.push({ code: 'xlsx.rowsLost', sheet, count: lostRows, message: head + '表高不足，下方 ' + lostRows + ' 行已被丢弃' });
  return describeAreaLoss(head, probe, d, lostCols, lostRows);
}
function describeAreaLoss(head, probe, d, lostCols, lostRows) {
  if (lostCols > 0 && lostRows > 0) {
    return head + `区域（${d.cols} 列 × ${d.rows} 行）小于实际数据（${probe.cols} 列 × ${probe.rows} 行）`
      + `—— 通用解析按声明区域输出，右侧 ${lostCols} 列、下方 ${lostRows} 行已被丢弃`;
  }
  if (lostCols > 0) {
    return head + `表宽（${d.cols} 列）小于实际数据（${probe.cols} 列）`
      + `—— 通用解析按声明宽度输出，右侧 ${lostCols} 列已被丢弃`;
  }
  return head + `表高（${d.rows} 行）小于实际数据（${probe.rows} 行）`
    + `—— 通用解析按声明高度输出，下方 ${lostRows} 行已被丢弃`;
}

// styles.xml 存在但 cellXfs 的起始或结束标记缺少任意一个时，日期可能按序列号输出。
// 检查结果用于生成日期风险提示。
async function stylesDateRisk(buf) {
  const xml = await fallbackXml(buf, 'xl/styles.xml');
  if (xml === null) return false;
  return !(xml.includes('<cellXfs') && xml.includes('</cellXfs>'));
}

async function xlsxDegradeWarnings(buf, sheets) {
  const out = [];
  const issues = [];
  if (typeof DecompressionStream === 'undefined') {
    out.push('当前浏览器不支持流式解析（缺少 DecompressionStream）：已回退通用解析，大文件会明显更慢、占用内存更多');
  }
  if (await stylesDateRisk(buf)) {
    out.push('该文件的样式表（xl/styles.xml）缺 <cellXfs>：日期单元格可能按序列号显示（如 45678 而不是日期）');
  }
  for (const s of sheets.slice(0, XLSX_SHEET_LIMIT)) {
    if (!s.target) continue;
    const w = areaLossWarning(s.name, await probeSheetArea(buf, s.target, XLSX_ROW_LIMIT), issues);
    if (w) out.push(w);
  }
  return { warnings: out, issues };
}

// 回退时先列出解析风险，再追加截断提示。
async function xlsxByLib(buf, readNames, names, degrade) {
  const RX = window.readXlsxFile;
  if (!RX) throw new Error('read-excel-file 库未加载');
  const readXlsx = typeof RX === 'function' ? RX : (RX.default || RX);
  const ab = buf.byteLength === buf.buffer.byteLength ? buf.buffer : buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const parts = [];
  const { warnings, issues } = degrade;
  let totalRows = 0;
  for (const name of readNames) {
    const rows = await readSheetSafely(readXlsx, ab, name);
    totalRows += rows.length;
    const kept = rows.slice(0, XLSX_ROW_LIMIT);
    if (kept.length < rows.length) issues.push(rowLoss(name ?? 'Sheet1', rows.length - kept.length));
    parts.push(`### Sheet: ${name === null ? 'Sheet1' : name}\n\n${xlsxRowsToMd(kept)}`);
  }
  return { ...finishSheets(parts, warnings, issues, readNames.length, totalRows, names), backend: 'read-excel-file' };
}

// 库依赖页面的 DOMParser。自解析失败只交还原包和已知映射，不重跑自解析。
export async function xlsxTrySelf(buf) {
  const wbMeta = {};
  const map = await xlsxWorkbookMap(buf, wbMeta).catch(() => null);
  if (!map?.length) return { fallback: null };
  const readMap = map.slice(0, XLSX_SHEET_LIMIT);
  const names = map.map((s) => s.name); // 全量名（截断计数用）
  return xlsxSelfParse(buf, readMap, names, wbMeta.date1904 === true).catch(() => ({ fallback: map }));
}

export async function xlsxFallback(buf, map) {
  const sheets = map || await xlsxFallbackSheets(buf);
  // 尽量保留原表名，读不到名称时才让库选择默认工作表。
  const names = sheets.length ? sheets.map(s => s.name) : [null];
  return xlsxByLib(buf, names.slice(0, XLSX_SHEET_LIMIT), names, await xlsxDegradeWarnings(buf, sheets));
}

export async function xlsxConvert(file, buf) {
  const result = await xlsxTrySelf(buf);
  return result.backend ? result : xlsxFallback(buf, result.fallback);
}
