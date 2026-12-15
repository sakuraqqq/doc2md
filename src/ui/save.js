/* src/ui/save.js —— 由 src/ui.js 结构拆分（卡 092 · 零行为改动） */
import { buildDiagLog, diag } from './diag.js';
import { anchorDownload, fmtSize } from './fmt.js';
import { DOWNLOAD_DIR_DISPLAY, MARKDOWN_MIME, NATIVE_LIMIT, NATIVE_SAVED, baseName, isNativeRuntime, nativeBinaryPlugin, nativeSavePlugin, saveErrorMessage, triggerHaptic } from './native.js';
import { nativeNotice, renderNotice, setStatus, showToast } from './notice.js';
import { state as uiState } from './state.js';

/** 导出诊断日志：原生走插件直写 Download/（文件名后缀 .log），浏览器走 <a download> */
export async function exportDiagLog() {
  const text = buildDiagLog();
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  // 文件名用**本地时间**（与日志头一致；此前用 toISOString 落的是 UTC，用户会看到两个时间对不上）
  const stamp = '' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
  const name = 'doc2md-' + stamp + '.log';
  const plugin = nativeSavePlugin();
  if (plugin) {
    const res = await plugin.saveText({ filename: name, text, mime: 'text/plain;charset=utf-8' });
    diag('export', 'native');
    nativeNotice('已导出诊断日志：' + ((res && res.filename) || name));
    triggerHaptic();
    return 'native';
  }
  diag('export', 'anchor');
  anchorDownload(new Blob([text], { type: 'text/plain;charset=utf-8' }), name);
  return 'anchor';
}
/** 保存文本返回 native 或 anchor。原生壳缺少插件时提示失败并返回 blocked。 */
export async function saveTextArtifact(text, fileName, mime = MARKDOWN_MIME) {
  return saveSingleMarkdown(text, fileName, mime);
}
async function saveSingleMarkdown(text, fileName, mime, row) {
  const how = await persistMarkdown(text, fileName, mime, row);
  if (how !== 'blocked') triggerHaptic();
  return how;
}
async function persistMarkdown(text, fileName, mime, row) {
  const base = baseName(fileName);
  const plugin = nativeSavePlugin();
  if (plugin) {
    const res = await plugin.saveText({ filename: base + '.md', text: String(text == null ? '' : text), mime });
    // 使用插件回查的显示名。结果行只在内存保留本次保存的 URI 与显示名。
    const name = (res && res.filename) || base + '.md';
    if (row) row.savedMarkdown = { uri: res?.uri, name };
    diag('save', 'native');
    nativeNotice(NATIVE_SAVED + name);
    // 卡 060 / A3：只记**成功保存**（uri 非空 + bytes>0 + 真实名由 recordHistory 再判一次）。
    // F1：等历史提交完再返回，批量循环因此天然串行（队列兜底）。
    await uiState.recordHistory(res, 'md');
    return 'native';
  }
  if (isNativeRuntime()) {
    // 卡 011（A）：WebView 里点 <a download> 没反应，缺少插件时直接提示保存失败。
    nativeNotice(NATIVE_LIMIT.noPlugin, true);
    return 'blocked';
  }
  diag('save', 'anchor');
  anchorDownload(new Blob([text], { type: mime }), base + '.md');
  return 'anchor';
}
/** 保存失败写入状态栏。原生壳还要在视口内提示，长页面滚到下面时看不到顶部状态栏（A10）。 */
export function reportSaveError(e) {
  const msg = saveErrorMessage(e);
  diag('save', 'fail');
  setStatus(msg, true);
  if (isNativeRuntime()) showToast(msg, true);
}
export function downloadMd(text, fileName) {
  return downloadMarkdown(text, fileName);
}
export function downloadMarkdown(text, fileName, row) {
  return saveSingleMarkdown(text, fileName, MARKDOWN_MIME, row).catch(reportSaveError);
}
/* 批量保存（卡 044、卡 107 · B143）。无附件直接存 .md。图片都能内嵌且总量不超过上限
 * （默认 20 MB）时优先存单文件。超限、含 WMF/EMF 等格式或内嵌失败，改存带 assets/ 的 zip。
 * 缺图或老 APK 无法写 zip 时记为失败，不能留下缺图的 .md 或更新 row.savedMarkdown。
 * 整批结束最多振动一次（卡 093）。 */
const WEB_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
  'image/bmp',
  'image/svg+xml',
  'image/avif',
]);
const NON_EMBED_EXT_RE = /\.(?:wmf|emf|tiff?|eps|pict|pct)$/i;
function isEmbeddableAsset(asset) {
  if (!asset || !asset.blob) return false;
  const type = String(asset.type || asset.blob.type || '').toLowerCase().split(';')[0].trim();
  if (!WEB_IMAGE_MIMES.has(type)) return false;
  return !NON_EMBED_EXT_RE.test(String(asset.name || ''));
}
function canEmbedAssets(assets) {
  return assetsTotalBytes(assets) <= embedMaxBytes && assets.every(isEmbeddableAsset);
}
async function tryBuildEmbeddedMd(text, assets) {
  if (!canEmbedAssets(assets)) return null;
  const failed = [];
  try {
    const map = await buildEmbedMap(assets, failed);
    return failed.length ? null : embedImagesIntoMd(text, map);
  } catch {
    return null;
  }
}
async function persistBatchWithAssets(item, assets) {
  const embedded = await tryBuildEmbeddedMd(item.text, assets);
  if (embedded !== null) {
    const how = await persistMarkdown(embedded, item.fileName, MARKDOWN_MIME, item.row);
    return how === 'blocked' ? 'failed' : 'embedded';
  }
  const zipRes = await persistZip(item.text, item.fileName, assets, { strictAssets: true, haptic: false });
  if (zipRes.how === 'blocked-zip') return 'blocked-zip';
  return zipRes.how === 'failed' ? 'failed' : 'zip';
}
async function persistBatchItem(item) {
  const assets = item.assets || item.row?.result?.meta?.assets || [];
  if (assets.length) return persistBatchWithAssets(item, assets);
  const how = await persistMarkdown(item.text, item.fileName, MARKDOWN_MIME, item.row);
  return how === 'blocked' ? 'failed' : 'md';
}
function consumeRecordSkipNote() {
  const note = uiState.recordSkipNote;
  uiState.recordSkipNote = '';
  return note;
}
function joinBatchNote(note, blockedZip) {
  return [note, blockedZip > 0 ? '当前版本不支持保存 zip' : ''].filter(Boolean).join(' · ');
}
export async function saveAllArtifacts(items) {
  const counts = { md: 0, embedded: 0, zip: 0, failed: 0, blockedZip: 0 };
  for (const it of items || []) {
    try {
      const kind = await persistBatchItem(it);
      if (kind === 'blocked-zip') {
        counts.failed += 1;
        counts.blockedZip += 1;
      } else {
        counts[kind] += 1;
      }
    } catch {
      counts.failed += 1; // 单件失败不拖累其余（与 R9-1「逐文件隔离」同口径）
    }
  }
  const ok = counts.md + counts.embedded + counts.zip;
  if (ok > 0) triggerHaptic();
  const where = isNativeRuntime() ? DOWNLOAD_DIR_DISPLAY : '浏览器下载目录';
  const note = joinBatchNote(consumeRecordSkipNote(), counts.blockedZip);
  const msg = uiState.saveSummary(ok, counts.failed, where, note, counts);
  setStatus(msg, counts.failed > 0 || Boolean(note));
  if (isNativeRuntime()) showToast(msg, counts.failed > 0);
  return { ok, failed: counts.failed, md: counts.md, embedded: counts.embedded, zip: counts.zip };
}
/* 单件导出缺图（卡 042，R9-5）。实测读图失败时，zip 少一张图，内嵌版留下失效的相对引用，
 * 状态栏还显示「完成：共 6 个文件。」。其余图片仍照常导出（A5）。
 * 点最后一张卡时实测 #status.top = -1579px，单靠状态栏看不到提示（卡 011，A10）。
 * 因此卡片和状态栏都要提示（I1）。用 data-asset-fail 更新同一条提示，避免覆盖转换时的警告。 */
const ASSET_FAIL_TEXT = {
  zip: { verb: '打包', tail: '其余图片已照常打包' },
  embed: { verb: '内嵌', tail: '未内嵌的图在 .md 里仍是相对引用（单文件不自包含）' },
};
/** 有按钮行时把提示插在它前面，否则追加到卡片正文或卡片末尾。
 * 实测直接追加到末尾，提示在视口下方 8px（top=728，视口 720），点完按钮看不见。 */
function assetFailSlot(card) {
  const found = card.querySelector('[data-asset-fail]');
  if (found) return found;
  const el = document.createElement('div');
  el.className = 'warnings';
  el.setAttribute('data-asset-fail', '');
  const body = card.querySelector('.card-body');
  const actions = card.querySelector('.card-actions');
  if (body && actions) body.insertBefore(el, actions);
  else (body || card).appendChild(el);
  return el;
}
/** 缺图时更新卡片和状态栏。本次没有缺图就移除卡片上的旧提示（A2）。 */
function reportAssetFailures(btn, failed, mode) {
  const card = btn && btn.closest ? btn.closest('.card') : null;
  const slot = card && card.querySelector('[data-asset-fail]');
  if (!failed.length) {
    if (slot) slot.remove(); // 上次失败过、这次没有 ⇒ 撤掉旧提示（不留陈旧断言）
    return;
  }
  const t = ASSET_FAIL_TEXT[mode] || ASSET_FAIL_TEXT.zip;
  const msg = t.verb + '缺 ' + failed.length + ' 张图：' + failed.join('、') + '；' + t.tail;
  setStatus(msg, true);
  if (card) renderNotice(assetFailSlot(card), msg, 'warn');
}
/* 卡 055：以前 APK 不能保存 zip，图片超过 20 MB 时内嵌版也会改走 zip，两个出口都用不了。
 * 真机实测（B2）：浮层重绘带来 ±10 MB 波动，量不准传输本身的内存开销。整包转 base64，
 * 20 MB 时同一进程约有 5 份副本。按 R3 保守处理，每次只传 512 KB（base64 约 0.68 MB）。
 * beginBinary 开始，appendBinary 逐块写。MediaStore 重名时可能改成 x.zip (1)，
 * 成功提示要用 endBinary 回报的实际文件名（B3）。 */
const ZIP_CHUNK = 512 * 1024;
async function saveZipNative(plugin, bytes, filename, opts = {}) {
  let started = false;
  try {
    await plugin.beginBinary({ filename, mime: 'application/zip' });
    started = true;
    for (let off = 0; off < bytes.length; off += ZIP_CHUNK) {
      await plugin.appendBinary({ data: bytesToB64(bytes.subarray(off, off + ZIP_CHUNK)) });
    }
    const res = await plugin.endBinary({ commit: true });
    started = false; // 已正常收尾 ⇒ 不再回滚
    nativeNotice(NATIVE_SAVED + ((res && res.filename) || filename));
    if (opts.haptic !== false) triggerHaptic();
    // 卡 060 / A3：zip 记录在 endBinary commit 之后写（kind=zip；失败不影响文件已保存这一事实）。
    // F1：等历史提交完再返回（批量保存不并发覆盖）。
    await uiState.recordHistory(res, 'zip');
    return 'native';
  } catch (e) {
    if (started) {
      try {
        await plugin.endBinary({ commit: false }); // 回滚：不留半截文件（IS_PENDING 行必须删）
      } catch {
        // 回滚自身失败不掩盖主错误 —— 主错误由调用方 reportSaveError 报出
      }
    }
    throw e;
  }
}
/** 按钮短闪失败态（单件导出复用；无 btn 时静默跳过防 TypeError）。 */
function flashButtonFail(btn, label) {
  if (!btn) return;
  const old = btn.textContent;
  btn.textContent = label;
  setTimeout(() => { btn.textContent = old; }, 1500);
}
async function writeZipOutput(nativePlugin, out, haptic) {
  if (nativePlugin) {
    await saveZipNative(nativePlugin, out.z, out.name, { haptic });
    return 'native';
  }
  anchorDownload(new Blob([out.z], { type: 'application/zip' }), out.name);
  return 'anchor';
}
/** 批量保存回退到 zip 时开启 strictAssets，缺图就不写出这个包。 */
async function persistZip(text, fileName, assets, opts = {}) {
  const nativePlugin = isNativeRuntime() ? nativeBinaryPlugin() : null;
  if (isNativeRuntime() && !nativePlugin) return { how: 'blocked-zip', failedAssets: [] };
  const failedAssets = [];
  const out = await buildZipBytes(text, fileName, assets, failedAssets);
  if (opts.strictAssets && failedAssets.length) return { how: 'failed', failedAssets };
  const how = await writeZipOutput(nativePlugin, out, opts.haptic !== false);
  return { how, failedAssets };
}
/** 卡 055（B1）：接入原生保存后 downloadZip 的复杂度升到 11，把打包和写入分开。
 * .md 放在根目录，图片放在 assets/。读图失败的文件名写入 failed，由调用方决定如何提示（卡 042）。 */
async function buildZipBytes(text, fileName, assets, failed) {
  const F = window.fflate;
  if (!F) throw new Error('fflate 未加载');
  const base = baseName(fileName);
  const files = {};
  files[base + '.md'] = F.strToU8(text);
  for (const a of assets || []) {
    try {
      files[a.name] = new Uint8Array(await a.blob.arrayBuffer());
    } catch { failed.push(a.name + '（读取失败）'); } // 卡 042：照旧跳过，但**记下来**（不再静默）
  }
  return { z: F.zipSync(files), name: base + '.zip' };
}
// 下载 .md + 抽取图片（zip）：fflate 内联打包，本地生成，零外发（t6 ⑨a）
export async function downloadZip(text, fileName, assets, btn) {
  // 卡 055：原生 zip 需要三个分块写入方法。老 APK 缺少方法时提示可用的替代方式（卡 011，B）。
  const nativePlugin = isNativeRuntime() ? nativeBinaryPlugin() : null;
  if (isNativeRuntime() && !nativePlugin) {
    nativeNotice(NATIVE_LIMIT.zip, true);
    return;
  }
  const failed = []; // 卡 042：收「读取失败」的资产名（空 = 不报警）
  let out;
  try {
    out = await buildZipBytes(text, fileName, assets, failed);
  } catch {
    flashButtonFail(btn, '❌ 打包失败');
    return; // 卡 042：「整个打包失败」与「部分资产失败」是两条互斥通道（⛔ 别把整包失败也报成缺图）
  }
  try {
    // B5②：写入失败必须**明说**（⛔ 不静默、⛔ 不显示"成功"）⇒ 与文本路径共用 reportSaveError
    await writeZipOutput(nativePlugin, out, true);
  } catch (e) {
    reportSaveError(e);
    return;
  }
  reportAssetFailures(btn, failed, 'zip');
}
// 2026-09-07：单文件导出时才把 assets/ 引用换成本地生成的 data URL，预览不内嵌。
// 2026-09-08（审查 §2.4）：每张图做两次 split/join 会反复复制全文，复杂度 O(n²)，改为单遍替换。
// 原图总量超过上限（默认 20MB）就改用 zip，避免先生成整份 base64。
const EMBED_MAX_BYTES = 20 * 1024 * 1024;
let embedMaxBytes = EMBED_MAX_BYTES;
 // 测试/调试可调（window.__doc2md.embedMaxBytes）
export function getEmbedMaxBytes() { return embedMaxBytes; }
export function setEmbedMaxBytes(n) { embedMaxBytes = Number(n) || 0; }
function bytesToB64(bytes) {
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + CH, bytes.length)));
  }
  return btoa(s);
}
// 与 html2md 的 escUrl 同口径（K4a/K4b 契约）：src 中的 () 与空白在 md 里被 %28/%29/%20 转义——
// docxSafeBase 已把空白换 '-',但 () 保留（如「report (final).docx」→ assets/report-(final)-1.png），
// 替换时同时覆盖原始与转义两种形态，保证 `](assets/` 引用全部被内嵌
function escAssetName(n) {
  return String(n).replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/\s/g, '%20');
}
/** assets 总字节（上限判定只看原图字节——不先构造 base64 再放弃，避免内存放大） */
function assetsTotalBytes(assets) {
  let total = 0;
  for (const a of assets || []) if (a && a.blob) total += a.blob.size || 0;
  return total;
}
/** 引用表：原始名 / escUrl 转义名 → data URL（单遍替换用 Map 查询）
 *  ⚠️ `failed` 是**出参**（卡 042）：读取失败 / 内容为空的资产名往这里塞，由调用方决定怎么说（⛔ 本函数不发提示） */
async function buildEmbedMap(assets, failed) {
  const map = new Map();
  for (const a of assets || []) {
    if (!a || !a.blob) continue;
    let bytes;
    try { bytes = new Uint8Array(await a.blob.arrayBuffer()); }
    catch { failed.push(a.name + '（读取失败）'); continue; } // 卡 042：照旧跳过，但**记下来**（不再静默）
    if (bytes.length === 0) { failed.push(a.name + '（内容为空）'); continue; }
    const dataUrl = 'data:' + (a.type || 'image/png') + ';base64,' + bytesToB64(bytes);
    map.set(a.name, dataUrl);
    map.set(escAssetName(a.name), dataUrl);
  }
  return map;
}
/** 单遍替换：](target) 命中引用表才替换，未命中原样保留（标题/外链等不受影响） */
function embedImagesIntoMd(md, map) {
  return String(md == null ? '' : md).replace(/\]\(([^)]+)\)/g, (m, target) => {
    const dataUrl = map.get(target);
    return dataUrl ? '](' + dataUrl + ')' : m;
  });
}
export async function downloadMdEmbedded(text, fileName, assets, btn) {
  return downloadEmbeddedMarkdown(text, fileName, assets, btn);
}
export async function downloadEmbeddedMarkdown(text, fileName, assets, btn, row) {
  const total = assetsTotalBytes(assets);
  if (total > embedMaxBytes) {
    setStatus('图片共 ' + fmtSize(total) + '，超过内嵌上限 ' + fmtSize(embedMaxBytes) + '，已自动改用 zip 下载（.md + 图片）');
    await downloadZip(text, fileName, assets, btn);
    return;
  }
  const failed = []; // 卡 042：收「读取失败 / 内容为空」的资产名（空 = 不报警）
  let md;
  try {
    md = embedImagesIntoMd(text, await buildEmbedMap(assets, failed));
  } catch {
    flashButtonFail(btn, '❌ 内嵌失败');
    return;
  }
  // 卡 042：先报「缺图」**再**落盘 —— `#status` 是共享的单通道，⛔ 不许把既有的「保存失败」顶掉
  reportAssetFailures(btn, failed, 'embed');
  // 文本路径：原生可用走原生（APK），否则 <a download>（浏览器）——保存失败由 reportSaveError 显式暴露
  await downloadMarkdown(md, fileName, row);
}
