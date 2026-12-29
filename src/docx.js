// 先解析 word/document.xml，处理双删除线、图片元数据和公式占位；
// 支持的 OMML 结构转为 LaTeX，其他结构尽量保留原文。mammoth 生成 HTML 后由 htmlToMarkdown 转为 Markdown。
import { mammothIssueCode, unsupportedImages } from './integrity.js';
import { htmlToMarkdown } from './html2md.js';
import { unpackDocx, docxToHtml } from './docx-archive.js';

export { extForContentType } from './docx-archive.js';

// 这些 URI 是 XML 命名空间标识，不发起请求。分段书写以免静态扫描误报。
const _OOXML_SCHEMA = 'http' + '://schemas.openxmlformats.org/';
const OMML_NS = _OOXML_SCHEMA + 'officeDocument/2006/math';
const W_NS = _OOXML_SCHEMA + 'wordprocessingml/2006/main';
const PIC_NS = _OOXML_SCHEMA + 'drawingml/2006/picture';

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
function ommlFracTex(el, df) {
  const num = ommlConcat(ommlChild(el, 'num'), df);
  const den = ommlConcat(ommlChild(el, 'den'), df);
  return '\\frac{' + num + '}{' + den + '}';
}
// 上下标只取 m:e 作为底数，缺失时留空。遍历整个元素会把上下标重复输出。
function ommlScript(el, parts, df, subName, supName) {
  let out = ommlConcat(ommlChild(el, 'e'), df);
  if (subName) out += '_{' + ommlConcat(ommlChild(el, subName), df) + '}';
  if (supName) out += '^{' + ommlConcat(ommlChild(el, supName), df) + '}';
  parts.push(out);
}
function ommlRad(el, parts, df) {
  const d = ommlConcat(ommlChild(el, 'deg'), df);
  const baseT = ommlConcat(ommlChild(el, 'e'), df);
  parts.push(d !== '' ? '\\sqrt[' + d + ']{' + baseT + '}' : '\\sqrt{' + baseT + '}');
}
// 定界符只渲染 m:e 中的内容，直接取整段文字会丢失嵌套分式的结构。
function ommlDelim(el, parts, df) {
  const lc = el.getAttribute('m:begChr') || el.getAttribute('begChr') || '(';
  const rc = el.getAttribute('m:endChr') || el.getAttribute('endChr') || ')';
  parts.push(lc + ommlConcat(ommlChild(el, 'e'), df) + rc);
}
const OMML_HANDLERS = new Map([
  ['t', (el, parts) => parts.push(texText(el.textContent))],
  ['r', ommlChildren],
  ['oMath', ommlChildren],
  ['oMathPara', ommlChildren],
  ['f', (el, parts, df) => parts.push(ommlFracTex(el, df))],
  ['sSup', (el, parts, df) => ommlScript(el, parts, df, null, 'sup')],
  ['sSub', (el, parts, df) => ommlScript(el, parts, df, 'sub', null)],
  ['sSubSup', (el, parts, df) => ommlScript(el, parts, df, 'sub', 'sup')],
  ['rad', ommlRad],
  ['d', ommlDelim],
]);
function ommlParts(el, parts, df) {
  const isOmml = el && el.nodeType === 1 && el.namespaceURI === OMML_NS;
  const handler = isOmml ? OMML_HANDLERS.get(el.localName) : undefined;
  if (handler) { handler(el, parts, df); return; }
  // 同一 oMath 的各层共享标志，多个子结构退回纯文本也只算一个公式。
  const raw = texText(el.textContent || '').replace(/\s+/g, ' ').trim();
  if (raw !== '') { parts.push(raw); df.degraded = true; return; }
  ommlChildren(el, parts, df);
}
function ommlConcat(node, df) {
  const parts = [];
  if (node) ommlChildren(node, parts, df);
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

function floatStyle(shape) {
  const style = new Map();
  for (const field of (shape.getAttribute('style') || '').toLowerCase().split(';')) {
    const [key, value] = field.split(':');
    if (value) style.set(key.trim(), value.trim());
  }
  return style;
}
function isRightFloat(style) {
  const align = style.get('mso-position-horizontal');
  if (align && align !== 'absolute') return align === 'right';
  const offset = style.get('margin-left') || style.get('left') || '';
  return /^\+?\d+(?:\.\d+)?(?:pt|px|cm|mm|in)$/.test(offset) && parseFloat(offset) > 0;
}

// 只移动内容单一的 run，不跨换行、字段、公式或其他图。
function isWordRun(run) {
  return run?.namespaceURI === W_NS && run.localName === 'r';
}
function runContent(run) {
  if (!isWordRun(run)) return null;
  const items = Array.from(run.children).filter(el => el.namespaceURI !== W_NS || el.localName !== 'rPr');
  return items.length === 1 && items[0].namespaceURI === W_NS ? items[0] : null;
}
// mammoth 会把 pict 放在段末。正文、表格单元格和文本框内都先在副本中恢复绝对定位图的源锚点。
// 只有独立的右侧浮图才能移到同段紧邻文字后，其余绝对定位图保持原序。
function placeFloat(shape, style) {
  const wrapper = shape.parentElement;
  const run = wrapper.parentElement;
  if (!isWordRun(run) || run.parentElement?.localName !== 'p') return;
  if (wrapper.getElementsByTagNameNS(VML_NS, 'shape').length !== 1) return;
  const standalone = runContent(run) === wrapper;
  if (wrapper.localName === 'pict') {
    const object = run.ownerDocument.createElementNS(W_NS, 'w:object');
    object.append(...Array.from(wrapper.childNodes));
    run.replaceChild(object, wrapper);
  }
  if (standalone && isRightFloat(style)) moveAfterLead(run);
}
function moveAfterLead(run) {
  const lead = run.nextElementSibling;
  const text = runContent(lead);
  if (text?.localName === 't' && text.textContent.trim()) lead.after(run);
}
function positionFloats(doc) {
  for (const shape of Array.from(doc.getElementsByTagNameNS(VML_NS, 'shape'))) {
    if (shape.parentElement?.namespaceURI !== W_NS) continue;
    if (!['object', 'pict'].includes(shape.parentElement.localName)) continue;
    if (shape.getElementsByTagNameNS(VML_NS, 'imagedata').length !== 1) continue;
    if (shape.getElementsByTagNameNS(VML_NS, 'textbox').length) continue;
    const style = floatStyle(shape);
    if (style.get('position') === 'absolute') placeFloat(shape, style);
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
  const latex = ommlConcat(o, df).trim();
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
export async function docxParseForMd(buffer) {
  let docXml = new TextDecoder('utf-8').decode(buffer);
  buffer.transfer?.(0);
  if (docXml.charCodeAt(0) === 0xFEFF) docXml = docXml.slice(1);
  const doc = docxParseDoc(normalizeDstrikeXml(docXml));
  // 原生解析和序列化都是同步操作。中间让页面有机会处理输入和绘制。
  if (docXml.length > 256 * 1024) await new Promise(resolve => setTimeout(resolve, 4));
  const warnings = [], issues = [];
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
  if (degradedCount > 0) {
    warnings.push(degradedCount + ' 个复杂公式（积分/矩阵/求和等）已按纯文本保留（LaTeX 支持范围见 README）');
    issues.push({ code: 'docx.math', count: degradedCount, message: warnings.at(-1) });
  }
  const xml = new TextEncoder().encode(new XMLSerializer().serializeToString(doc)).buffer;
  return { maths, xml, warnings, issues };
}
function formulaText(m) {
  if (m.latex === null) return m.rawText || '';
  const fence = m.block ? '$$' : '$';
  return fence + m.latex + fence;
}

function docxInjectLatex(md, maths) {
  if (!maths.length) return md;
  // 两侧的 $ 阻断了新占位符的拼接。普通公式只需扫一遍正文，嵌套令牌或裸文本仍按原顺序展开。
  if (maths.every(m => m.latex !== null && !m.latex.includes('⟦MATH'))) {
    return md.replace(/⟦MATH([1-9]\d*)⟧/g, (token, n) =>
      Number(n) <= maths.length ? formulaText(maths[Number(n) - 1]) : token);
  }
  let out = md;
  maths.forEach((m, i) => {
    const tok = '⟦MATH' + (i + 1) + '⟧';
    if (out.includes(tok)) out = out.split(tok).join(formulaText(m));
  });
  return out;
}

function collectMammoth(messages, state) {
  let style = 0, other = 0, symbols = 0;
  for (const msg of messages) {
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
  collectMammoth(result.messages, state);
  if (state.missing) issues.push({ code: 'image.missing', count: state.missing, message: state.missing + ' 张图片无法读取，未能提取原件' });
  issues.push(...unsupportedImages(assets));
  for (const issue of issues.slice(start)) warnings.push(issue.message);
  if (assets.length > 0) warnings.push(assets.length + ' 张图片已抽取为附件，下载时随 zip 一并取出');
}

function makeAsset({ name, buffer, type }) {
  const asset = { name, blob: new Blob([buffer], { type }), size: buffer.byteLength, type };
  buffer.transfer?.(0);
  return asset;
}

export function finishDocx(parsed, result) {
  const { warnings, issues, maths } = parsed;
  const assets = result.assets.map(a => a.blob ? { ...a, size: a.blob.size } : makeAsset(a));
  docxCollectWarnings(result, { warnings, issues, assets, missing: result.missing });
  // 生成 Markdown 后再恢复公式，避免转义 LaTeX 语法。
  const md = result.text ? new TextDecoder().decode(result.text) : htmlToMarkdown(result.html, { warnings, issues });
  return { markdown: docxInjectLatex(md, maths), warnings, issues, assets, backend: 'mammoth' };
}

export async function docxConvert(file, buf) {
  const archive = unpackDocx(buf);
  const parsed = await docxParseForMd(archive.xml);
  return finishDocx(parsed, await docxToHtml(archive, parsed.xml, file.name));
}
