/* convert(file) 统一返回 { markdown, meta, error? }（docs/architecture.md §2）。
 * 转换器可以抛异常，入口负责转成单个文件的错误。截断标记和附件清单分别写入 meta.truncated 和 meta.assets。 */
import { recognizeByo } from './ocr-byo.js';
import { sniff, decodeText } from './sniff.js';
import { htmlToMarkdown } from './html2md.js';
import { docxConvert } from './docx.js';
import { xlsxConvert, zipDirectory } from './xlsx.js';
import { pdfConvert } from './pdf.js';
import { getOcrWorker, prepareOcrImage, rotateImage90 } from './ocr.js';
import { collapseCjkSpaces } from './cjk.js';
import { preflightHook } from './preflight.js';

export { setPreflightHook } from './preflight.js';

export const MAX_BYTES = 50 * 1024 * 1024; // 50MB 护栏

/* OCR 提示和方向重试共用固定阈值（v0.1.6/v0.1.7，2026-09-15）。 */
const OCR_CONF_MIN = 60; // 置信度低于此 → 结果可能不准确（并触发方向重试）
const OCR_CJK_MIN = 20; // 判「中文场景」的最小汉字数（纯英文图无中文 → 不判版面问题）
const OCR_LATIN_MAX = 0.4; // 中文场景里拉丁占比高于此 → 疑似版面/方向问题

/** 图片 OCR（contract §4.5）。BYO 失败时回退本地识别，保留失败原因供界面提示。 */
async function imageConvert(file, buf) {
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
  // v0.1.6（2026-09-15）：长边最多 1500px，小图不放大。
  const prepared = await prepareOcrImage(blob);
  let best = await ocrOnce(worker, prepared);
  // v0.1.7（2026-09-15）：同一张图用 AUTO，顺时针转 90° 得 CJK 118/123，逆时针转 90° 只剩 CJK 7。
  // 后者顺时针转回 90° 就能读。OSD 词典会多占 10MB，没采用。
  // 首次识别有警告才旋转重试一次。重试分数更高才替换，同分留原结果。
  if (poorOcr(best)) {
    const retry = await ocrOnce(worker, await rotateImage90(prepared));
    if (ocrScore(retry) > ocrScore(best)) best = retry;
  }
  // 2026-09-15 真机发现：PDF 扫描页已合并汉字间的空格，直接传图却漏了，用户看到「湖南 新 晃 侗 族 自治 县」。
  // 两个 OCR 入口都用 collapseCjkSpaces，PDF 文本层保留排版空格。
  return { markdown: best.text, warnings: ocrWarnings(best.text, best.conf), backend: 'tesseract' };
}

/** OCR 一次（识别 + CJK 空格后处理；返回 {text, conf}） */
async function ocrOnce(worker, blob) {
  const r = await worker.recognize(blob);
  const text = collapseCjkSpaces((((r && r.data) || {}).text || '').trim());
  const conf = typeof (r && r.data && r.data.confidence) === 'number' ? Math.round(r.data.confidence) : null;
  return { text, conf };
}

/** CJK / 拉丁计数与占比（提示判据与重试打分共用） */
function cjkLatin(text) {
  const cjk = (text.match(/[\u3400-\u4dbf\u4e00-\u9fff]/g) || []).length;
  const latin = (text.match(/[A-Za-z]/g) || []).length;
  return { cjk, latin, ratio: latin / Math.max(1, cjk + latin) };
}

/** 置信度缺失时按 0 分算，再扣除 100 × 拉丁字母占比。 */
function ocrScore(res) {
  return (res.conf === null ? 0 : res.conf) - 100 * cjkLatin(res.text).ratio;
}

function poorOcr(res) {
  return ocrWarnings(res.text, res.conf).length > 0;
}

/** OCR 结果提示（空结果 / 低置信度 / 疑似版面或方向问题） */
function ocrWarnings(text, conf) {
  if (!text) return ['OCR 未识别到文字（图片可能过小或模糊）'];
  const list = [];
  if (conf !== null && conf < OCR_CONF_MIN) list.push(`OCR 置信度较低（${conf}%），结果可能不准确`);
  // v0.1.6（2026-09-15）真机实测：出现乱码的配置拉丁字母占比 0.45–0.63，置信度 18–41。正常配置占比 ≤0.2。
  // 汉字够多时才用这个比例判断版面或方向问题，避免误报纯英文图（如 sample.png 的 HELLO DOC2MD 2026）。
  const c = cjkLatin(text);
  if (c.cjk >= OCR_CJK_MIN && c.ratio > OCR_LATIN_MAX) {
    list.push('OCR 结果中非中文字符占比偏高，可能存在版面或方向问题——建议核对原图或调整拍摄角度');
  }
  return list;
}

/** text 转换器（TXT/HTML 路径；backend builtin / builtin-html；contract §4.1） */
async function textConvert(file, buf) {
  const text = decodeText(buf);
  const name = (file.name || '').toLowerCase();
  const probe = text.slice(0, 2000);
  const looksHtml = name.endsWith('.html') || name.endsWith('.htm') ||
    /<(!doctype|html|body|div|p|h[1-6]|table|ul|ol|section|article)\b/i.test(probe);
  if (looksHtml) {
    const warnings = [];
    const md = htmlToMarkdown(text, { warnings });
    return { markdown: md, warnings, backend: 'builtin-html' };
  }
  return { markdown: text.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim(), backend: 'builtin' };
}

/* ---------- 转换器注册表（契约见 docs/architecture.md） ---------- */
export const registry = {
  pdf: pdfConvert,
  docx: docxConvert,
  xlsx: xlsxConvert,
  image: imageConvert,
  text: textConvert,
};

/* ---------- 统一入口 ---------- */
export async function convert(file) {
  const t0 = performance.now();
  const meta = {
    name: file.name || '未命名文件', size: file.size,
    type: null, backend: null, elapsedMs: 0, truncated: false, warnings: [],
  };
  const done = (extra) => ({ markdown: extra && extra.markdown || '', meta: { ...meta, elapsedMs: Math.round(performance.now() - t0) }, error: extra && extra.error });
  const guard = guardError(file);
  if (guard) return done({ error: guard });
  const read = await readAndSniff(file);
  if (read.error) return done({ error: read.error });
  meta.type = read.type;
  // 卡 045（A7.4）：OLE2 分型子字段透出（只有 OLE2 才有；其余路径的 meta 形状一字不变）
  if (read.ole2Subtype) meta.ole2Subtype = read.ole2Subtype;
  return runOrExplain(file, read.buf, meta, t0, done);
}

/* XLSX 预检（2026-09-19 卡 002，A9/A10）
 * 从 ZIP 中央目录 offset+24 读各条目解压后的大小，无需解压。总量达到 PREFLIGHT_MIN_BYTES 才提示。
 * 379 / 383 MB 两档样本都会触发，2-mid 6.3 MB 不会。按耗时判断会漏掉慢手机，
 * 流式解析后本机跑大样本已不到 3 s，通常只需前 1000 行和引用到的字符串。
 * 「最坏约 M 秒」按慢机吞吐量保守估算。只更新状态栏，保持 markdown 和 meta 不变（Y1）。 */
const PREFLIGHT_MIN_BYTES = 32 * 1024 * 1024;
const PREFLIGHT_BYTES_PER_SEC = 4 * 1024 * 1024;

/** xlsx 预检（A9）：只读中央目录估规模 → 命中阈值则「提示 + 双让帧」后再解析；任何失败静默（预检不得影响转换） */
async function xlsxPreflight(buf) {
  try {
    const hook = preflightHook;
    const dir = zipDirectory(buf);
    if (!hook || !dir || dir.uncompBytes < PREFLIGHT_MIN_BYTES) return;
    const mb = (dir.uncompBytes / (1024 * 1024)).toFixed(1);
    const worstSec = Math.max(1, Math.round(dir.uncompBytes / PREFLIGHT_BYTES_PER_SEC));
    await hook(
      `大文件：解压后约 ${mb} MB；最坏约 ${worstSec} 秒（按慢机档估算），解析期间页面可能暂时无响应 —— 请勿关闭`
    );
  } catch {
    /* 预检失败不影响转换（结构问题由转换器自己报；此处不吞转换异常） */
  }
}

/* 先给出不支持该类型的原因。转换器报错时也走单文件的错误出口（R9-1）。 */
async function runOrExplain(file, buf, meta, t0, done) {
  const unsupported = unsupportedError(meta.type, meta.ole2Subtype);
  if (unsupported) return done({ error: unsupported });
  try {
    if (meta.type === 'xlsx') await xlsxPreflight(buf);
    return await runConverter(meta.type, file, buf, meta, t0);
  } catch (e) {
    return done({ error: '转换失败：' + (e && e.message ? e.message : '未知错误') });
  }
}

/* 文件被移走、权限被拒或嗅探失败时返回 { error }（R9-1，2026-09-18）。
 * 旧版抛出的异常会中断整批转换，状态栏一直停在「正在处理」（Z1/Z2/Z3）。 */
async function readAndSniff(file) {
  try {
    const buf = new Uint8Array(await file.arrayBuffer());
    const s = await sniff(buf);
    return { buf, type: s.type, ole2Subtype: s.ole2Subtype };
  } catch (e) {
    return { error: '读取文件失败：' + (e && e.message ? e.message : '未知错误') };
  }
}

/* 大小护栏（空文件 / >50MB）：返回错误文案或 null */
function guardError(file) {
  if (file.size === 0) return '文件为空，无法转换';
  if (file.size > MAX_BYTES) return '文件过大（超过 50MB），请先裁剪';
  return null;
}

/* 卡 045（A7.4）：按 OLE2 子类型追加另存格式建议，保留通用提示（O2/O3）和原有 type 集合（E5）。 */
const OLE2_HINT = {
  word: '（已按内容识别为 Word 97-2003 文档，请另存为 .docx）',
  excel: '（已按内容识别为 Excel 97-2003 工作簿，请另存为 .xlsx）',
  ppt: '（已按内容识别为 PowerPoint 97-2003 演示文稿，请另存为 .pptx）',
  encrypted: '（已识别为加密的 Office 文档，请先解除密码保护再另存）',
};

/* 类型层不支持（含 unknown/pptx/zip/doc 的友好指引；t11 §1.6 OLE2 通用口径 O2/O3 不得变） */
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

/* 以前只在界面显示 meta.warnings，文件转发后就看不出截断了。
 * 真机实测：3,054 行 xlsx 下载后恰好 1000 数据行，没有标记。
 * 2026-09-17 起只给截断的文件加首行 HTML 注释。沿用转换器的提示，源码可搜，渲染时不占正文（G2 L4c/L4c-2）。 */
function withTruncationNotice(markdown, warnings) {
  const note = (warnings || []).find((w) => typeof w === 'string' && w.startsWith('已截断'));
  const detail = note ? ' —— ' + note.replace(/^已截断：/, '') : '';
  return '<!-- doc2md: 内容已截断' + detail + ' -->\n\n' + markdown;
}

const SHA256_LABEL = /\bSHA[- ]?256\b/i;
const OCR_HEX_LOOKALIKES = { l: '1', I: '1', O: '0', o: '0', S: '5', s: '5', G: '6', Z: '2', z: '2', '¢': 'c', '€': 'e' };

// 只在检测副本上归一。原串须有数字，避免把纯字母串中的 l 等当成数字。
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

/* 成功时也要回填耗时（C7 检查 meta.elapsedMs > 0）。 */
async function runConverter(type, file, buf, meta, t0) {
  const res = await registry[type](file, buf);
  meta.backend = res.backend || null;
  if (res.byoFailed) meta.byoFailed = true;
  meta.warnings = conversionWarnings(type, res);
  meta.truncated = !!res.truncated; // 契约字段同步（审查报告 §1.5：转换器截断结果落地）
  if (Array.isArray(res.assets) && res.assets.length > 0) meta.assets = res.assets;
  // 卡 002（2026-09-19）：XLSX 解析量只供 UI 和测试诊断，写入 meta，保持 Markdown 字节不变（2026-09-18，Y1）。
  if (res.scan) meta.scan = res.scan;
  meta.elapsedMs = Math.round(performance.now() - t0);
  const markdown = res.markdown || '';
  return { markdown: meta.truncated ? withTruncationNotice(markdown, meta.warnings) : markdown, meta, error: undefined };
}
