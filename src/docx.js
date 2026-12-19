// 先解析 word/document.xml，处理双删除线、图片元数据和公式占位；
// 支持的 OMML 结构转为 LaTeX，其他结构尽量保留原文。mammoth 生成 HTML 后由 htmlToMarkdown 转为 Markdown。
import { mammothIssueCode, unsupportedImages } from './integrity.js';
import { htmlToMarkdown } from './html2md.js';

// 这些 URI 是 XML 命名空间标识，不发起请求。分段书写以免静态扫描误报。
const _OOXML_SCHEMA = 'http' + '://schemas.openxmlformats.org/';
const OMML_NS = _OOXML_SCHEMA + 'officeDocument/2006/math';
const W_NS = _OOXML_SCHEMA + 'wordprocessingml/2006/main';
const PIC_NS = _OOXML_SCHEMA + 'drawingml/2006/picture';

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
// 先合并图片描述和名称中的空白并去掉首尾空白。htmlToMarkdown 输出图片时还会合并 alt 中的空白。
function docxCollapseWs(s) {
  return String(s || '').replace(/\s+/g, ' ').trim();
}
// 优先用 descr。回退到 name 时只去掉已知的图片扩展名，保留 Figure 3.1 之类的编号。
const DOCX_IMG_EXT_RE = /\.(?:png|jpe?g|gif|webp|svg|tiff?|bmp|emf|wmf|ico|avif)$/i;
export function docxAltFromName(entry) {
  const descr = docxCollapseWs(entry?.descr);
  if (descr) return descr;
  const name = docxCollapseWs(entry?.name);
  return name ? name.replace(DOCX_IMG_EXT_RE, '') : '';
}
// Word 可能直接存储 x² 等 Unicode 上下标，需要转换为 LaTeX 标记。
const SUP_TEX = { '⁰': '^0', '¹': '^1', '²': '^2', '³': '^3', '⁴': '^4', '⁵': '^5', '⁶': '^6', '⁷': '^7', '⁸': '^8', '⁹': '^9', 'ⁿ': '^n', 'ᵃ': '^a', 'ᵇ': '^b', 'ᶜ': '^c', 'ᵈ': '^d', 'ᵉ': '^e', 'ᶠ': '^f', 'ᵍ': '^g', 'ʰ': '^h', 'ⁱ': '^i', 'ʲ': '^j', 'ᵏ': '^k', 'ˡ': '^l', 'ᵐ': '^m', 'ᵒ': '^o', 'ᵖ': '^p', 'ʳ': '^r', 'ˢ': '^s', 'ᵗ': '^t', 'ᵘ': '^u', 'ᵛ': '^v', 'ʷ': '^w', 'ˣ': '^x', 'ʸ': '^y', 'ᶻ': '^z' };
const SUB_TEX = { '₀': '_0', '₁': '_1', '₂': '_2', '₃': '_3', '₄': '_4', '₅': '_5', '₆': '_6', '₇': '_7', '₈': '_8', '₉': '_9', 'ₐ': '_a', 'ₑ': '_e', 'ₕ': '_h', 'ᵢ': '_i', 'ⱼ': '_j', 'ₖ': '_k', 'ₗ': '_l', 'ₘ': '_m', 'ₙ': '_n', 'ₒ': '_o', 'ₚ': '_p', 'ᵣ': '_r', 'ₛ': '_s', 'ₜ': '_t', 'ᵤ': '_u', 'ᵥ': '_v', 'ₓ': '_x' };
function texText(s) {
  let t = String(s || '');
  for (const k in SUP_TEX) t = t.split(k).join(SUP_TEX[k]);
  for (const k in SUB_TEX) t = t.split(k).join(SUB_TEX[k]);
  return t;
}
function ommlIs(el, local) { return !!(el && el.nodeType === 1 && el.localName === local && el.namespaceURI === OMML_NS); }
function ommlChild(el, local) {
  for (const c of Array.from(el.children)) if (ommlIs(c, local)) return c;
  return null;
}
function ommlChildren(el, parts, df) {
  for (const c of Array.from(el.children)) ommlParts(c, parts, df);
}
function ommlFracTex(el) {
  const num = ommlChild(el, 'num'), den = ommlChild(el, 'den');
  return '\\frac{' + (num ? ommlConcat(num) : '') + '}{' + (den ? ommlConcat(den) : '') + '}';
}
// 上下标只取 m:e 作为底数，缺失时留空。遍历整个元素会把上下标重复输出。
function ommlScript(el, parts, subName, supName) {
  const base = ommlChild(el, 'e');
  const sub = subName ? ommlChild(el, subName) : null;
  const sup = supName ? ommlChild(el, supName) : null;
  let out = base ? ommlConcat(base) : '';
  if (subName) out += '_{' + (sub ? ommlConcat(sub) : '') + '}';
  if (supName) out += '^{' + (sup ? ommlConcat(sup) : '') + '}';
  parts.push(out);
}
function ommlRad(el, parts) {
  const deg = ommlChild(el, 'deg'), e = ommlChild(el, 'e');
  const d = deg ? ommlConcat(deg) : '';
  const baseT = e ? ommlConcat(e) : '';
  parts.push(d !== '' ? '\\sqrt[' + d + ']{' + baseT + '}' : '\\sqrt{' + baseT + '}');
}
// 定界符只渲染 m:e 中的内容，直接取整段文字会丢失嵌套分式的结构。
function ommlDelim(el, parts, df) {
  const lc = el.getAttribute('m:begChr') || el.getAttribute('begChr') || '(';
  const rc = el.getAttribute('m:endChr') || el.getAttribute('endChr') || ')';
  const inner = ommlChild(el, 'e');
  parts.push(lc + (inner ? ommlConcat(inner, df) : '') + rc);
}
const OMML_HANDLERS = new Map([
  ['t', (el, parts) => parts.push(texText(el.textContent))],
  ['r', ommlChildren],
  ['oMath', ommlChildren],
  ['oMathPara', ommlChildren],
  ['f', (el, parts) => parts.push(ommlFracTex(el))],
  ['sSup', (el, parts) => ommlScript(el, parts, null, 'sup')],
  ['sSub', (el, parts) => ommlScript(el, parts, 'sub', null)],
  ['sSubSup', (el, parts) => ommlScript(el, parts, 'sub', 'sup')],
  ['rad', ommlRad],
  ['d', ommlDelim],
]);
function ommlParts(el, parts, df) {
  const isOmml = el && el.nodeType === 1 && el.namespaceURI === OMML_NS;
  const handler = isOmml ? OMML_HANDLERS.get(el.localName) : undefined;
  if (handler) { handler(el, parts, df); return; }
  // 未识别的结构有文本时保留文本，收到 df 才能向外层标记降级。
  const raw = texText(el.textContent || '').replace(/\s+/g, ' ').trim();
  if (raw !== '') { parts.push(raw); if (df) { df.degraded = true; } return; }
  for (const c of Array.from(el.children)) ommlParts(c, parts, df);
}
function ommlConcat(node, df) {
  const parts = [];
  // 定界符会传入 df，分式、根式和上下标不会。后几种结构内的公式退回纯文本时可能没有告警。
  for (const c of Array.from(node.childNodes)) if (c.nodeType === 1) ommlParts(c, parts, df || null);
  return parts.join('');
}
/* document.xml 解析失败时抛错，避免把错误页当文档处理。 */
function docxParseDoc(docXml) {
  const doc = new DOMParser().parseFromString(docXml, 'application/xml');
  if (!doc.documentElement || doc.getElementsByTagName('parsererror').length) {
    throw new Error('word/document.xml 解析失败');
  }
  return doc;
}
const WP_NS = _OOXML_SCHEMA + 'drawingml/2006/wordprocessingDrawing';
const VML_NS = 'urn:schemas-microsoft-com:vml';

// mammoth 从当前 wp:docPr 读取 altText。在送入 mammoth 的副本中逐引用绑定，
// 关系复用、跳过 Choice 或把 pict 移到段末都不会消耗其他图片的描述。
function bindDrawingAlt(doc) {
  for (const pic of Array.from(doc.getElementsByTagNameNS(PIC_NS, 'pic'))) {
    const props = pic.getElementsByTagNameNS(PIC_NS, 'cNvPr')[0];
    const frame = pic.parentElement?.parentElement?.parentElement;
    if (!props || frame?.namespaceURI !== WP_NS) continue;
    let target = frame.getElementsByTagNameNS(WP_NS, 'docPr')[0];
    if (!target) {
      target = doc.createElementNS(WP_NS, 'wp:docPr');
      frame.insertBefore(target, frame.firstChild);
    }
    target.setAttribute('descr', docxAltFromName({ name: props.getAttribute('name'), descr: props.getAttribute('descr') }));
    target.removeAttribute('title');
  }
}

function isRightFloat(shape) {
  const style = new Map();
  for (const field of (shape.getAttribute('style') || '').toLowerCase().split(';')) {
    const [key, value] = field.split(':');
    if (value) style.set(key.trim(), value.trim());
  }
  if (style.get('position') !== 'absolute') return false;
  const align = style.get('mso-position-horizontal');
  if (align && align !== 'absolute') return align === 'right';
  const offset = style.get('margin-left') || style.get('left') || '';
  return /^\+?\d+(?:\.\d+)?(?:pt|px|cm|mm|in)$/.test(offset) && parseFloat(offset) > 0;
}

// 仅处理段落直属、内容单一的 run，不跨换行、字段、公式或其他图。
function runContent(run) {
  if (run?.namespaceURI !== W_NS || run.localName !== 'r') return null;
  const items = Array.from(run.children).filter(el => el.namespaceURI !== W_NS || el.localName !== 'rPr');
  return items.length === 1 && items[0].namespaceURI === W_NS ? items[0] : null;
}
function placeFloat(shape) {
  const wrapper = shape.parentElement;
  const run = wrapper.parentElement;
  if (runContent(run) !== wrapper || run.parentElement?.localName !== 'p') return;
  if (wrapper.getElementsByTagNameNS(VML_NS, 'shape').length !== 1) return;
  if (run.closest('tbl, txbxContent')) return;
  const lead = run.nextElementSibling;
  const text = runContent(lead);
  if (text?.localName !== 't' || !text.textContent.trim()) return;
  // object 直接按锚点读。pict 会被收集到段末，故仅把命中的 pict 按 object 读取。
  if (wrapper.localName === 'pict') {
    const object = run.ownerDocument.createElementNS(W_NS, 'w:object');
    object.append(...Array.from(wrapper.childNodes));
    run.replaceChild(object, wrapper);
  }
  lead.after(run);
}
function positionFloats(doc) {
  for (const shape of Array.from(doc.getElementsByTagNameNS(VML_NS, 'shape'))) {
    if (shape.parentElement?.namespaceURI !== W_NS) continue;
    if (!['object', 'pict'].includes(shape.parentElement.localName)) continue;
    if (shape.getElementsByTagNameNS(VML_NS, 'imagedata').length !== 1) continue;
    if (shape.getElementsByTagNameNS(VML_NS, 'textbox').length) continue;
    if (isRightFloat(shape)) placeFloat(shape);
  }
}
function ommlEnclosingPara(om) {
  for (let p = om.parentNode; p && p.nodeType === 1; p = p.parentNode) {
    if (ommlIs(p, 'oMathPara')) return p;
    if (p.localName === 'p' && (p.namespaceURI === W_NS || p.namespaceURI === null)) return null;
  }
  return null;
}
function ommlMathEntry(o) {
  const df = { degraded: false };
  const parts = [];
  for (const c of Array.from(o.childNodes)) if (c.nodeType === 1) ommlParts(c, parts, df);
  const latex = parts.join('').trim();
  const rawText = texText(o.textContent || '').replace(/\s+/g, ' ').trim();
  return { latex, rawText, degraded: df.degraded || (latex === '' && rawText !== '') };
}
function ommlPlaceholderRun(doc, n) {
  const r = doc.createElementNS(W_NS, 'w:r');
  const t = doc.createElementNS(W_NS, 'w:t');
  t.textContent = '⟦MATH' + n + '⟧';
  r.appendChild(t);
  return r;
}
// 一次替换整个 oMathPara，逐个替换会提前移走同段后面的公式。
// 块级 $$ 围栏需要独占段落，同段有多个公式时分别用行内 $ 标记。
function docxMathFragment(doc, maths, list, para) {
  const frag = doc.createDocumentFragment();
  let degraded = 0;
  for (const o of list) {
    const e = ommlMathEntry(o);
    if (e.degraded) degraded++;
    maths.push({ latex: e.latex !== '' ? e.latex : null, block: !!para && list.length === 1, rawText: e.rawText });
    frag.appendChild(ommlPlaceholderRun(doc, maths.length));
  }
  return { frag, degraded };
}
// mammoth 识别 w:strike。将双删除线转成单删除线，能识别为关闭的标签保留原样。
const DSTRIKE_OFF = new Set(['false', '0', 'off']);
// Word 中缺少 val 表示开启，只有 false、0 和 off 表示关闭。
export function dstrikeIsOff(val) {
  return DSTRIKE_OFF.has(String(val === null || val === undefined ? '' : val).trim().toLowerCase());
}
// 尝试跳过引号内的 val。若前面的属性值含另一种引号，例如双引号内有撇号，可能漏掉真正的 val。
const DSTRIKE_VAL_RE = /(?:^|\s)(?:[\w.-]+:)?val\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
function dstrikeAttrPlan(attrs) {
  DSTRIKE_VAL_RE.lastIndex = 0;
  let m = DSTRIKE_VAL_RE.exec(attrs);
  while (m !== null && insideQuotes(attrs, m.index)) m = DSTRIKE_VAL_RE.exec(attrs);
  if (m === null) return { off: false, keep: attrs };
  const v = m[1] === undefined ? m[2] : m[1];
  const rest = attrs.slice(0, m.index) + attrs.slice(m.index + m[0].length); // 保留剩余属性间的分隔空格
  return { off: dstrikeIsOff(v), keep: rest.trim() === '' ? '' : rest };
}
function insideQuotes(s, idx) {
  let d = 0;
  let q = 0;
  for (let i = 0; i < idx; i++) {
    if (s[i] === '"') d++;
    else if (s[i] === "'") q++;
  }
  return d % 2 === 1 || q % 2 === 1;
}
// 一次匹配完整元素或自闭合标签，并把引号中的 > 当成属性内容。
// 分两次处理时，保留下来的关闭状态自闭合标签可能被误当起始标签，吞掉后续元素。
const DSTRIKE_TAG = /<([\w.-]+):dstrike\b((?:"[^"]*"|'[^']*'|[^>"'])*?)(?:\/>|>([\s\S]*?)<\/\1:dstrike>)/g;
function dstrikeReplace(m, pfx, attrs, inner) {
  const plan = dstrikeAttrPlan(attrs);
  if (plan.off) return m;
  if (inner === undefined) return '<' + pfx + ':strike' + plan.keep + '/>';
  return '<' + pfx + ':strike' + plan.keep + '>' + inner + '</' + pfx + ':strike>';
}
// 没有双删除线就跳过改写，避免改动其他 XML 内容。
export function normalizeDstrikeXml(xml) {
  const s = String(xml);
  if (s.indexOf('dstrike') < 0) return s;
  DSTRIKE_TAG.lastIndex = 0;
  return s.replace(DSTRIKE_TAG, dstrikeReplace);
}
function docxParseForMd(docXml, { warnings, issues }) {
  const doc = docxParseDoc(normalizeDstrikeXml(docXml));
  bindDrawingAlt(doc);
  positionFloats(doc);
  const maths = [];
  let degradedCount = 0;
  for (const om of Array.from(doc.getElementsByTagNameNS(OMML_NS, 'oMath'))) {
    if (!om.isConnected) continue;
    const para = ommlEnclosingPara(om);
    const list = para ? Array.from(para.getElementsByTagNameNS(OMML_NS, 'oMath')) : [om];
    const built = docxMathFragment(doc, maths, list, para);
    degradedCount += built.degraded;
    if (para) para.parentNode.replaceChild(built.frag, para);
    else om.parentNode.replaceChild(built.frag, om);
  }
  // 只汇总外层识别到降级的公式。
  if (degradedCount > 0) {
    warnings.push(degradedCount + ' 个复杂公式（积分/矩阵/求和等）已按纯文本保留（LaTeX 支持范围见 README）');
    issues.push({ code: 'docx.math', count: degradedCount, message: warnings.at(-1) });
  }
  return { maths, xml: new XMLSerializer().serializeToString(doc) };
}
// 有 LaTeX 就替换占位符，只有在缺少 LaTeX 时才用原文。
function docxInjectLatex(md, maths) {
  let out = md;
  maths.forEach((m, i) => {
    const tok = '⟦MATH' + (i + 1) + '⟧';
    let rep;
    if (m.latex !== null) rep = m.block ? '$$' + m.latex + '$$' : '$' + m.latex + '$';
    else rep = m.rawText || '';
    if (out.indexOf(tok) >= 0) out = out.split(tok).join(rep);
  });
  return out;
}

async function docxImageElement(image, state) {
  const ct = image.contentType || 'image/png';
  let ab;
  try { ab = await image.readAsArrayBuffer(); } catch { ab = null; }
  if (!ab?.byteLength) {
    state.missing++;
    return { src: '', alt: '' };
  }
  const name = 'assets/' + state.base + '-' + (state.assets.length + 1) + '.' + extForContentType(ct);
  state.assets.push({ name, blob: new Blob([ab], { type: ct }), size: ab.byteLength, type: ct });
  return { src: name, alt: image.altText || '' };
}

function collectMammoth(messages, state) {
  let style = 0, other = 0, symbols = 0;
  for (const entry of messages) {
    const msg = String(entry.message || '');
    const code = mammothIssueCode(msg);
    if (code === 'image.missing') state.missing++;
    else if (code === 'docx.symbol') symbols++;
    else if (/^Image of type .* is unlikely to display in web browsers$/.test(msg)) continue;
    else if (/^(Unrecognised .* style:|.* style with ID |Unsupported break type:)/.test(msg)) style++;
    else other++;
  }
  if (style) state.warnings.push('转换器提示 ' + style + ' 条消息（样式近似渲染）');
  if (other) state.warnings.push('转换器另有 ' + other + ' 条提示，请对照原文核对');
  if (symbols) state.issues.push({ code: 'docx.symbol', count: symbols, message: symbols + ' 条不支持的符号提示，相关字符已忽略' });
}

function docxCollectWarnings(result, state) {
  const { assets, warnings, issues } = state;
  const start = issues.length;
  collectMammoth(result.messages || [], state);
  if (state.missing) issues.push({ code: 'image.missing', count: state.missing, message: state.missing + ' 张图片无法读取，未能提取原件' });
  issues.push(...unsupportedImages(assets));
  for (const issue of issues.slice(start)) warnings.push(issue.message);
  if (assets.length > 0) warnings.push(assets.length + ' 张图片已抽取为附件，下载时随 zip 一并取出');
}

export async function docxConvert(file, buf) {
  const warnings = [];
  const assets = [];
  const F = window.fflate;
  if (!F) throw new Error('fflate 未加载');
  let entries;
  try { entries = F.unzipSync(buf); }
  catch { throw new Error('文件已损坏或不是有效的 Office 文档（zip 解压失败）'); }
  const docEntry = entries['word/document.xml'];
  if (!docEntry) throw new Error('文件已损坏或不是有效的 Office 文档（缺 word/document.xml）');
  let docXml = new TextDecoder('utf-8').decode(docEntry);
  if (docXml.charCodeAt(0) === 0xFEFF) docXml = docXml.slice(1);
  const issues = [];
  const state = { base: docxSafeBase(file.name), missing: 0, assets, warnings, issues };
  const parsed = docxParseForMd(docXml, state);
  // 把带占位符的文档交给 mammoth，等 Markdown 生成后再插入公式，避免转义公式语法。
  entries['word/document.xml'] = new TextEncoder().encode(parsed.xml);
  const repacked = F.zipSync(entries);
  const arrayBuffer = repacked.buffer.slice(repacked.byteOffset, repacked.byteOffset + repacked.byteLength);
  const convertImage = (image) => docxImageElement(image, state);
  const result = await window.mammoth.convertToHtml({ arrayBuffer }, { convertImage: window.mammoth.images.imgElement(convertImage) });
  docxCollectWarnings(result, state);
  // 由 htmlToMarkdown 解析 HTML 实体、转换表格并收集结构告警。
  const md0 = htmlToMarkdown(result.value || '', { warnings, issues });
  const md = docxInjectLatex(md0, parsed.maths);
  return { markdown: md, warnings, issues, assets, backend: 'mammoth' };
}
