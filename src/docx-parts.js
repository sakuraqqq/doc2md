import { PREALLOC_LIMIT, sizeCheck, crcTable, checksum } from './zip-size.js';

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

async function readInflated(blob, consume) {
  const reader = blob.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      consume(value);
      value.buffer.transfer?.(0);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  }
}

async function expand({ blob, meta }) {
  if (!meta.method) return new Uint8Array(await blob.arrayBuffer());
  // Blob 不可变。大条目先逐块校验再重读，不同时保留所有块和完整输出。
  if (meta.uncompSize > PREALLOC_LIMIT) {
    const check = sizeCheck(meta.uncompSize, meta.crc);
    await readInflated(blob, check.push);
    check.finish();
  }
  const data = new Uint8Array(meta.uncompSize);
  let pos = 0;
  await readInflated(blob, value => {
    data.set(value, pos);
    pos += value.length;
  });
  if (pos !== data.length) throw new Error('ZIP 条目长度不符');
  return data;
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
