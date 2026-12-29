import { checkedZip } from './zip-size.js';

const IMAGE_EXT_MAP = {
  jpeg: 'jpg',
  tiff: 'tif',
  'svg+xml': 'svg',
  'x-emf': 'emf',
  'x-wmf': 'wmf',
};
export function extForContentType(ct) {
  const m = /^image\/([\w.+-]+)$/i.exec(String(ct || ''));
  const t = m ? m[1].toLowerCase() : 'png';
  // 常见图片子类型映射到扩展名，其余沿用子类型。MIME 缺失或不匹配 image/子类型时用 png。
  return IMAGE_EXT_MAP[t] || t;
}
function docxSafeBase(name) {
  const b = String(name || 'doc').replace(/\.docx$/i, '');
  return b.replace(/[\\/:*?"<>|\s]+/g, '-').slice(0, 64) || 'doc';
}

// Mammoth 的浏览器版可能返回 Uint8Array。只有视图独占整段时才能直接交出底层缓冲。
function ownedBuffer(bytes) {
  if (bytes instanceof ArrayBuffer) return bytes;
  if (bytes.byteLength === bytes.buffer.byteLength) return bytes.buffer;
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

async function docxImageElement(image, state) {
  const ct = image.contentType || 'image/png';
  let bytes;
  try { bytes = await image.readAsArrayBuffer(); } catch { bytes = null; }
  if (!bytes?.byteLength) {
    state.missing++;
    return { src: '', alt: '' };
  }
  const name = 'assets/' + state.base + '-' + (state.assets.length + 1) + '.' + extForContentType(ct);
  const media = bytes.byteLength === 16 && state.media?.get(new Uint8Array(bytes).join());
  if (media) state.assets.push({ name, blob: media.slice(0, media.size, ct), type: ct });
  else state.assets.push({ name, buffer: ownedBuffer(bytes), type: ct });
  return { src: name, alt: image.altText || '' };
}

export function unpackDocx(buf) {
  const F = globalThis.fflate;
  if (!F) throw new Error('fflate 未加载');
  let entries;
  try { entries = checkedZip(buf, true); }
  catch { throw new Error('文件已损坏或不是有效的 Office 文档（zip 解压失败）'); }
  const docEntry = entries['word/document.xml'];
  if (!docEntry) throw new Error('文件已损坏或不是有效的 Office 文档（缺 word/document.xml）');
  return { entries, xml: ownedBuffer(docEntry), size: buf.byteLength };
}

function repack({ entries, size }, xml) {
  entries['word/document.xml'] = new Uint8Array(xml);
  // 临时包只供本次读取。展开后超过原包两份时仍压缩，避免高压缩比文档常驻过大的中间包。
  const bytes = Object.values(entries).reduce((sum, entry) => sum + entry.byteLength, 0);
  const zip = globalThis.fflate.zipSync(entries, { level: bytes <= 2 * size ? 0 : 6 });
  // 压缩库已把各条目写进独立的临时包。Mammoth 读包前释放各自独占的解压结果。
  for (const entry of Object.values(entries)) {
    if (entry.byteLength && entry.byteLength === entry.buffer.byteLength) entry.buffer.transfer?.(0);
  }
  return ownedBuffer(zip);
}

export async function docxToHtml(archive, xml, name) {
  const arrayBuffer = repack(archive, xml);
  const state = { media: archive.media, base: docxSafeBase(name), missing: 0, assets: [] };
  const mammoth = globalThis.mammoth;
  const convertImage = mammoth.images.imgElement(image => docxImageElement(image, state));
  const result = await mammoth.convertToHtml({ arrayBuffer }, { convertImage });
  // 库的消息可能带有原始异常对象。诊断只用消息文本，不跨线程传递库内部对象。
  const messages = (result.messages || []).map(entry => String(entry.message || ''));
  return { html: result.value || '', messages, missing: state.missing, assets: state.assets };
}
