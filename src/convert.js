/* convert(file) 统一返回 { markdown, meta, error? }。
 * 入口把转换异常转成单个文件的错误。转换成功后设置 meta.truncated，仅在有附件时写入 meta.assets。 */
import { integrityOf } from './integrity.js';
import { recognizeByo } from './ocr-byo.js';
import { sniff, decodeText } from './sniff.js';
import { htmlToMarkdown } from './html2md.js';
import { localOffice, officeConvert } from './office.js';
import { zipDirectory } from './xlsx.js';
import { pdfConvert } from './pdf.js';
import { getOcrWorker, prepareOcrImage, rotateImage90 } from './ocr.js';
import { collapseCjkSpaces } from './cjk.js';
import { preflightHook } from './preflight.js';

export { setPreflightHook } from './preflight.js';

export const MAX_BYTES = 50 * 1024 * 1024;

// 本地 OCR 使用固定阈值，不对外提供调节选项。
const OCR_CONF_MIN = 60;
const OCR_CJK_MIN = 20;
const OCR_LATIN_MAX = 0.4;

// 来源绑定到具体文件，避免并行导入时切换全局 OCR 设置。
const archived = new WeakMap();
export function convertEntry(file, progress) {
  archived.set(file, progress);
  return convert(file);
}

/** 外部服务识别失败时回退到本地 OCR，保留失败原因供界面提示。 */
async function imageConvert(file, buf) {
  if (archived.has(file)) return tesseractConvert(file, buf);
  const remote = await recognizeByo(file, buf);
  if (remote?.backend) return remote;
  if (!remote?.failure) return tesseractConvert(file, buf);
  const reason = 'BYO 失败（' + remote.failure + '）';
  try {
    const local = await tesseractConvert(file, buf);
    local.warnings.unshift(reason + ' → 已回退至本地 Tesseract');
    local.byoFailed = true;
    return local;
  } catch (error) {
    throw new Error(reason + '，本地 Tesseract 回退也失败：' + error.message, { cause: error });
  }
}

async function tesseractConvert(file, buf) {
  const worker = await getOcrWorker();
  const blob = new Blob([buf], { type: file.type || 'image/png' });
  const prepared = await prepareOcrImage(blob);
  let best = await ocrOnce(worker, prepared);
  // AUTO 对旋转方向敏感。同一张样图顺时针转 90° 可读，逆时针转 90° 却全是乱码。
  // 对乱码方向的输入再顺时针转 90° 就能读。为省去约 10MB 的 OSD 词典，只试这一次。
  // 重试得分更高才替换，同分保留原结果。
  if (poorOcr(best)) {
    const retry = await ocrOnce(worker, await rotateImage90(prepared));
    if (ocrScore(retry) > ocrScore(best)) best = retry;
  }
  // 直接传图和 PDF 扫描页都可能被识别成逐字空格，PDF 文本层的排版空格则要保留。
  const warnings = ocrWarnings(best.text, best.conf);
  if (!best.text) throw new Error(warnings[0]);
  return { markdown: best.text, warnings, backend: 'tesseract' };
}

async function ocrOnce(worker, blob) {
  const r = await worker.recognize(blob);
  const text = collapseCjkSpaces((((r && r.data) || {}).text || '').trim());
  const conf = typeof (r && r.data && r.data.confidence) === 'number' ? Math.round(r.data.confidence) : null;
  return { text, conf };
}

function cjkLatin(text) {
  const cjk = (text.match(/[\u3400-\u4dbf\u4e00-\u9fff]/g) || []).length;
  const latin = (text.match(/[A-Za-z]/g) || []).length;
  return { cjk, latin, ratio: latin / Math.max(1, cjk + latin) };
}

/** 置信度缺失时按 0 分算，再扣除 ASCII 字母占比乘以 100 的分值。分母只计指定区段的汉字和 ASCII 字母。 */
function ocrScore(res) {
  return (res.conf === null ? 0 : res.conf) - 100 * cjkLatin(res.text).ratio;
}

// 首次识别有任何 ocrWarnings 警告才旋转重试，正常结果省去第二次识别。
// 新增警告也会触发一次完整 OCR，改判据时要一起考虑。
function poorOcr(res) {
  return ocrWarnings(res.text, res.conf).length > 0;
}

function ocrWarnings(text, conf) {
  if (!text) return ['OCR 未识别到文字（图片可能过小或模糊）'];
  const list = [];
  if (conf !== null && conf < OCR_CONF_MIN) list.push(`OCR 置信度较低（${conf}%），结果可能不准确`);
  // 只在基本汉字、扩展 A 区汉字和 ASCII 字母中计算字母占比。先检查汉字数量，避免误报英文图片。
  const c = cjkLatin(text);
  if (c.cjk >= OCR_CJK_MIN && c.ratio > OCR_LATIN_MAX) {
    list.push('OCR 结果中非中文字符占比偏高，可能存在版面或方向问题——建议核对原图或调整拍摄角度');
  }
  return list;
}

function hasHtmlMarkup(text) {
  return /<(!doctype|html|body|div|p|h[1-6]|table|ul|ol|section|article)\b/i.test(text.slice(0, 2000));
}

async function textConvert(file, buf) {
  const text = decodeText(buf);
  const name = (file.name || '').toLowerCase();
  const looksHtml = name.endsWith('.html') || name.endsWith('.htm') || hasHtmlMarkup(text);
  if (looksHtml) {
    const warnings = [];
    const issues = [];
    const md = htmlToMarkdown(text, { warnings, issues });
    return { markdown: md, warnings, issues, backend: 'builtin-html' };
  }
  return { markdown: text.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim(), backend: 'builtin' };
}

export const registry = {
  pdf: pdfConvert,
  ...localOffice,
  image: imageConvert,
  text: textConvert,
};

// 分享文件沿用同一次嗅探。仅凭后缀不能把纯文本送入 HTML 转换器。
function validateShared(file, read) {
  if (read.error) throw new Error('read');
  if (read.type === 'image') return new File([file], file.name, { type: 'image/' + read.detail });
  if (['pdf', 'docx', 'xlsx'].includes(read.type)) return file;
  if (read.type === 'text' && hasHtmlMarkup(decodeText(read.buf))) return file;
  throw new Error('invalid');
}

export async function convert(file, shareSignal) {
  const t0 = performance.now();
  const meta = {
    name: file.name || '未命名文件', size: file.size,
    type: null, backend: null, elapsedMs: 0, truncated: false, warnings: [],
  };
  const done = (extra) => ({ markdown: extra && extra.markdown || '', meta: { ...meta, elapsedMs: Math.round(performance.now() - t0) }, error: extra && extra.error });
  const guard = guardError(file);
  if (guard) return done({ error: guard });
  const read = await readAndSniff(file);
  if (shareSignal) {
    shareSignal.throwIfAborted();
    file = validateShared(file, read);
  }
  if (read.error) return done({ error: read.error });
  meta.type = read.type;
  if (read.ole2Subtype) meta.ole2Subtype = read.ole2Subtype;
  return runOrExplain(file, read.buf, meta, t0, done);
}

// 用 ZIP 中央目录里的解压后大小判断是否大文件，不必先展开工作表。
const PREFLIGHT_MIN_BYTES = 32 * 1024 * 1024;

/** 在开始处理前先给出等待提示，让页面有机会完成绘制。 */
async function xlsxPreflight(buf, progress) {
  try {
    const hook = preflightHook;
    const dir = buf.file ? buf : zipDirectory(buf);
    if (!hook || !dir || dir.uncompBytes < PREFLIGHT_MIN_BYTES) return;
    await hook('正在处理大文件，请稍候——可能需要一点时间，请保持应用在前台。', progress);
  } catch {
    // 预检失败仍交给转换器解析并报告实际错误。
  }
}

async function runOrExplain(file, buf, meta, t0, done) {
  const unsupported = unsupportedError(meta.type, meta.ole2Subtype);
  if (unsupported) return done({ error: unsupported });
  try {
    if (meta.type === 'xlsx') await xlsxPreflight(buf, archived.get(file));
    return await runConverter(meta.type, file, buf, meta, t0);
  } catch (e) {
    return done({ error: '转换失败：' + (e && e.message ? e.message : '未知错误') });
  }
}

// 大包只借用 File。首窗和原嗅探范围相同，尾窗必须包含完整目录才可跳过整包读取。
async function readOffice(file) {
  if (!(file instanceof Blob) || file.size <= 1024 * 1024) return null;
  const head = new Uint8Array(await file.slice(0, 65536).arrayBuffer());
  if (head[0] !== 0x50 || head[1] !== 0x4b) return null;
  const { type } = await sniff(head);
  if (!localOffice[type] || registry[type] !== localOffice[type]) return null;
  const tail = new Uint8Array(await file.slice(-65557).arrayBuffer());
  const dir = zipDirectory(tail, file.size - tail.length);
  return dir && { type, buf: { ...dir, file } };
}

// 文件被移走或权限改变时，只让当前文件失败，避免整批停在处理中。
async function readAndSniff(file) {
  try {
    const office = await readOffice(file).catch(() => null);
    if (office) return office;
    const buf = new Uint8Array(await file.arrayBuffer());
    const s = await sniff(buf);
    return { buf, ...s };
  } catch (e) {
    return { error: '读取文件失败：' + (e && e.message ? e.message : '未知错误') };
  }
}

function guardError(file) {
  if (file.size === 0) return '文件为空，无法转换';
  if (file.size > MAX_BYTES) return '文件过大（超过 50MB），请先裁剪';
  return null;
}

// 保留 OLE2 通用提示，能识别子类型时再补充另存格式建议。
const OLE2_HINT = {
  word: '（已按内容识别为 Word 97-2003 文档，请另存为 .docx）',
  excel: '（已按内容识别为 Excel 97-2003 工作簿，请另存为 .xlsx）',
  ppt: '（已按内容识别为 PowerPoint 97-2003 演示文稿，请另存为 .pptx）',
  encrypted: '（已识别为加密的 Office 文档，请先解除密码保护再另存）',
};

function unsupportedError(type, ole2Subtype) {
  if (type === 'pptx') return 'PPTX 不在 v1 支持范围（见 README），v2 再议';
  if (type === 'zip') return '暂不支持普通 ZIP 文件，请解压后再转换';
  if (type === 'doc') {
    const base = '老版 Office 二进制格式（.doc/.xls/.ppt）或加密文档暂不支持，请用 Word/Excel/WPS 打开后另存为新格式（.docx/.xlsx）再转换';
    return base + (OLE2_HINT[ole2Subtype] || '');
  }
  if (type === 'unknown' || !registry[type]) return '无法识别的文件类型';
  return null;
}

// 文件转发后看不到界面上的截断提示。把提示写进 Markdown 首行注释，渲染时不占正文。
function withTruncationNotice(markdown, warnings) {
  const note = (warnings || []).find((w) => typeof w === 'string' && w.startsWith('已截断'));
  const detail = note ? ' —— ' + note.replace(/^已截断：/, '') : '';
  return '<!-- doc2md: 内容已截断' + detail + ' -->\n\n' + markdown;
}

const SHA256_LABEL = /\bSHA[- ]?256\b/i;
const OCR_HEX_LOOKALIKES = { l: '1', I: '1', O: '0', o: '0', S: '5', s: '5', G: '6', Z: '2', z: '2', '¢': 'c', '€': 'e' };

// 调用方只传至少 32 位的候选串。纯十六进制串要同时含数字和字母，避免误报长编号。
// 仅当附近有 SHA-256 标签，才对 64 位串容忍最多两处形近字误识。只改检测副本。
function isOcrHash(token, text, start, adjacentLabel) {
  if (!/\d/.test(token)) return false;
  if (/^[0-9a-fA-F]+$/.test(token)) return /[a-fA-F]/.test(token);
  if (token.length !== 64) return false;
  const end = start + token.length;
  if (!adjacentLabel && !SHA256_LABEL.test(text.slice(Math.max(0, start - 200), start))
      && !SHA256_LABEL.test(text.slice(end, end + 200))) return false;
  let changes = 0;
  const hex = token.replace(/[lIOoSsGZz¢€]/g, c => {
    changes++;
    return OCR_HEX_LOOKALIKES[c];
  });
  return changes <= 2 && /^[0-9a-fA-F]+$/.test(hex) && /[a-fA-F]/.test(hex);
}

/** 只检查最终采纳的 OCR 文本，逐页计数，避免混入 PDF 文本层或影响方向重试。 */
function countOcrHashes(texts) {
  let count = 0;
  for (const text of texts) {
    const lines = Array.from(text.matchAll(/[^\r\n]+/g), m => ({
      body: m[0], start: m.index, label: SHA256_LABEL.test(m[0]),
    })).filter(line => line.body.trim());
    for (const [i, line] of lines.entries()) {
      const adjacentLabel = lines[i - 1]?.label || lines[i + 1]?.label;
      // 整串只判一次，防止把形近字符两侧的 hex 片段分别计数。
      for (const match of line.body.matchAll(/[\w¢€]{32,}/g)) {
        if (isOcrHash(match[0], text, line.start + match.index, adjacentLabel)) count++;
      }
    }
  }
  return count;
}

function conversionWarnings(type, res) {
  const warnings = Array.isArray(res.warnings) ? res.warnings : [];
  const texts = type === 'image' ? [res.markdown] : res.ocrTexts;
  if (!texts?.length) return warnings;
  const count = countOcrHashes(texts);
  if (count) warnings.push(`检测到 ${count} 个疑似哈希/校验值字符串；OCR 可能改错字符，建议与原文核对`);
  return warnings;
}

async function dispatch(type, file, buf) {
  // 预检期间注册表可能被替换。外部转换器仍接收完整缓冲。
  const converter = registry[type];
  if (converter === localOffice[type]) return officeConvert(type, file, buf);
  if (buf.file) buf = new Uint8Array(await file.arrayBuffer());
  return converter.call(registry, file, buf);
}

async function runConverter(type, file, buf, meta, t0) {
  const res = await dispatch(type, file, buf);
  meta.backend = res.backend || null;
  if (res.byoFailed) meta.byoFailed = true;
  meta.warnings = conversionWarnings(type, res);
  meta.integrity = integrityOf(res.issues);
  meta.truncated = !!res.truncated;
  if (Array.isArray(res.assets) && res.assets.length > 0) meta.assets = res.assets;
  // 解析量供测试和性能诊断使用，不写进导出的 Markdown。
  if (res.scan) meta.scan = res.scan;
  meta.elapsedMs = Math.round(performance.now() - t0);
  const markdown = res.markdown || '';
  return { markdown: meta.truncated ? withTruncationNotice(markdown, meta.warnings) : markdown, meta, error: undefined };
}
