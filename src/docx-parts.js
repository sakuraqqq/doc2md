const DOC = 'word/document.xml';
const WORD = 'http' + '://schemas.openxmlformats.org/wordprocessingml/2006/main';
const MARK = '<w:p><w:r><w:t>plain</w:t></w:r></w:p>';
const END = '</w:body></w:document>';
const encoder = new TextEncoder();

// XML 解析器仍验证文档根与命名空间。只能折叠不含实体、样式或其他标记的完整段落序列。
function bodyStart(xml) {
  const open = /^(?:<\?xml [^?]*\?>)?\s*<w:document(?:\s+xmlns:\w+="[^"<&]+")+\s*>\s*<w:body>/.exec(xml);
  if (!open || !open[0].includes(' xmlns:w="' + WORD + '"')) return null;
  if (xml.includes(']]>') || /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u.test(xml)) return null;
  return open[0];
}

function paragraphs(xml, offset, emit) {
  const run = /<w:r><w:t(?: xml:space="preserve")?>([^<&]*)<\/w:t><\/w:r>/y;
  let pos = offset;
  while (xml.startsWith('<w:p>', pos)) {
    pos += 5;
    let text = '';
    run.lastIndex = pos;
    let match;
    while ((match = run.exec(xml))) {
      if (emit) text += match[1];
      pos = run.lastIndex;
    }
    if (!xml.startsWith('</w:p>', pos)) return false;
    pos += 6;
    // Mammoth 的 XML 解析器把 NEL 当换行，JavaScript 的 \s 不包含它。
    if (emit) emit(text.replace(/[\s\u0085]+/g, ' ').trim());
  }
  return xml.slice(pos) === END;
}

// 先完整识别再覆写，末段才出现表格或公式也能无损回到原解析器。
// 每段去掉的标记长于分隔符，UTF-8 结果可复用解压缓冲。
function compactBody(data) {
  const xml = new TextDecoder('utf-8', { fatal: true }).decode(data);
  const start = bodyStart(xml);
  if (!start || !paragraphs(xml, start.length)) return null;
  let used = 0;
  paragraphs(xml, start.length, line => {
    if (!line) return;
    const text = used ? '\n\n' + line : line;
    const { read, written } = encoder.encodeInto(text, data.subarray(used));
    if (read !== text.length) throw new Error('正文编码不完整');
    used += written;
  });
  return used ? { xml: encoder.encode(start + MARK + END), text: data.subarray(0, used) } : null;
}

async function expand({ blob, meta }) {
  if (!meta.method) return new Uint8Array(await blob.arrayBuffer());
  const stream = blob.stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const data = new Uint8Array(meta.uncompSize);
  let pos = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    data.set(value, pos);
    pos += value.length;
    value.buffer.transfer?.(0);
  }
  if (pos !== data.length) throw new Error('ZIP 条目长度不符');
  return data;
}

function crcTable() {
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

function checksum(data, [a, b, c, d]) {
  let v = 0xffffffff;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let i = 0;
  for (; i + 4 <= data.length; i += 4) {
    v ^= view.getUint32(i, true);
    v = d[v & 255] ^ c[(v >>> 8) & 255] ^ b[(v >>> 16) & 255] ^ a[v >>> 24];
  }
  for (; i < data.length; i++) v = (v >>> 8) ^ a[(v ^ data[i]) & 255];
  return (v ^ 0xffffffff) >>> 0;
}

// 临时包只给图片回调传不透明引用。保留独立 Blob，源文件被移动后附件仍可读取。
// 不能按回调次序配图，同一关系可能复用、跳过或重排。
function snapshot(data, media) {
  const key = crypto.getRandomValues(new Uint8Array(16));
  media.set(key.join(), new Blob([data]));
  data.buffer.transfer?.(0);
  return key;
}

async function readParts(source) {
  const entries = Object.create(null), media = new Map(), table = crcTable();
  for (const [name, meta] of source.parts) {
    const data = await expand(await source.part(name));
    if (data.length !== meta.uncompSize || checksum(data, table) !== meta.crc) throw new Error('ZIP 条目校验失败');
    const image = /^word\/media\/[^/]+\.(?:png|jpe?g|gif|bmp|webp|tiff?|emf|wmf|svg|avif)$/i.test(name);
    entries[name] = image && data.length > 65536 ? snapshot(data, media) : data;
  }
  return { entries, media };
}

export async function readDocument(source) {
  const { entries, media } = await readParts(source);
  const body = entries[DOC];
  if (!body) throw new Error('缺 word/document.xml');
  const plain = body.length > 256 * 1024 && !entries['mammoth/style-map'] && compactBody(body);
  if (plain) entries[DOC] = plain.xml;
  return { entries, media, plain: plain?.text, xml: entries[DOC].buffer, size: source.size };
}
