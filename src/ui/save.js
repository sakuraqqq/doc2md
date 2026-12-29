import { t, locale } from '../i18n.js';
import { isEmbeddableAsset } from '../integrity.js';
import { buildDiagLog, diag } from './diag.js';
import { anchorDownload, fmtSize } from './fmt.js';
import { DOWNLOAD_DIR_DISPLAY, MARKDOWN_MIME, NATIVE_LIMIT, savedFolder, savedNotice, baseName, isNativeRuntime, nativeBinaryPlugin, nativeSavePlugin, saveErrorMessage, triggerHaptic } from './native.js';
import { nativeNotice, renderNotice, setStatus, showToast } from './notice.js';
import { state as uiState } from './state.js';

export async function exportDiagLog() {
  const text = buildDiagLog();
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  // 文件名和日志头都用本地时间，避免 UTC 日期与用户看到的日期相差一天。
  const stamp = '' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
  const name = 'doc2md-' + stamp + '.log';
  const plugin = nativeSavePlugin();
  if (plugin) {
    const res = await plugin.saveText({ filename: name, text, mime: 'text/plain;charset=utf-8' });
    diag('export', 'native');
    nativeNotice(() => t('已导出诊断日志到「{folder}」：{name}', { folder: savedFolder(res), name: res?.filename || name }));
    triggerHaptic();
    return 'native';
  }
  if (isNativeRuntime()) {
    nativeNotice(NATIVE_LIMIT.noPlugin, true);
    return 'blocked';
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
function recordLocation(res, locations) {
  locations?.add(res?.custom ? res.location : null);
}
function markdownReceipt(res, row, name, locations) {
  recordLocation(res, locations);
  if (row) row.savedMarkdown = { uri: res?.uri, name, custom: res?.custom, location: res?.location };
  diag('save', 'native');
  nativeNotice(savedNotice(name, res));
}
async function persistMarkdown(text, fileName, mime, row, locations) {
  const base = baseName(fileName);
  const plugin = nativeSavePlugin();
  if (plugin) {
    const res = await plugin.saveText({ filename: base + '.md', text: String(text == null ? '' : text), mime });
    // 重名时优先显示系统回报的文件名。界面可以用请求名兜底，历史记录仍交给原始保存结果核验。
    const name = (res && res.filename) || base + '.md';
    markdownReceipt(res, row, name, locations);
    await uiState.recordHistory(res, 'md');
    return 'native';
  }
  if (isNativeRuntime()) {
    // WebView 里点 <a download> 没反应，缺少插件时直接提示保存失败。
    nativeNotice(NATIVE_LIMIT.noPlugin, true);
    return 'blocked';
  }
  diag('save', 'anchor');
  anchorDownload(new Blob([text], { type: mime }), base + '.md');
  return 'anchor';
}
/** 保存失败写入状态栏。原生壳还要在视口内提示，长页面滚到下面时看不到顶部状态栏。 */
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
// 批量保存和单件保真下载共用这套内嵌可行性检查。图片不适合内嵌、超限或内嵌失败时改用 ZIP。
// 缺图或原生端不支持写 ZIP 时按该件失败处理，不留下缺图的文件，也不更新已保存内容。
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
async function persistBatchWithAssets(item, assets, locations) {
  const embedded = unsupportedFormat(item.row) ? null : await tryBuildEmbeddedMd(item.text, assets);
  if (embedded !== null) {
    const how = await persistMarkdown(embedded, item.fileName, MARKDOWN_MIME, item.row, locations);
    return how === 'blocked' ? 'failed' : 'embedded';
  }
  const zipRes = await persistZip(item.text, item.fileName, assets, { strictAssets: true, haptic: false, locations });
  if (zipRes.how === 'blocked-zip') return 'blocked-zip';
  return zipRes.how === 'failed' ? 'failed' : 'zip';
}
async function persistBatchItem(item, locations) {
  const assets = item.assets || item.row?.result?.meta?.assets || [];
  if (assets.length) return persistBatchWithAssets(item, assets, locations);
  const how = await persistMarkdown(item.text, item.fileName, MARKDOWN_MIME, item.row, locations);
  return how === 'blocked' ? 'failed' : 'md';
}
function consumeRecordSkipNote() {
  const note = uiState.recordSkipNote;
  uiState.recordSkipNote = '';
  return note;
}
function joinBatchNote(note, blockedZip) {
  return [note, blockedZip > 0 ? '当前版本不支持保存 zip' : ''].filter(Boolean).map(value => t(value)).join(' · ');
}
function batchLocation(locations) {
  if (!isNativeRuntime()) return () => t('浏览器下载目录');
  return () => [...locations].map(folder => folder || t(DOWNLOAD_DIR_DISPLAY)).join(' · ');
}
function batchNotice(ok, counts, locations, errors) {
  const where = batchLocation(locations);
  const skipped = consumeRecordSkipNote();
  const msg = () => {
    const notes = [joinBatchNote(skipped, counts.blockedZip), ...[...errors].map(error => t(error))];
    if (ok && counts.failed && locations.size) notes.unshift(where());
    return uiState.saveSummary(ok, counts.failed, where, notes.filter(Boolean).join(' · '), counts);
  };
  setStatus(msg, counts.failed > 0 || Boolean(skipped || counts.blockedZip));
  if (isNativeRuntime()) showToast(msg, counts.failed > 0);
}
export async function saveAllArtifacts(items) {
  const locations = new Set();
  const errors = new Set();
  const counts = { md: 0, embedded: 0, zip: 0, failed: 0, blockedZip: 0 };
  for (const it of items || []) {
    try {
      const kind = await persistBatchItem(it, locations);
      if (kind === 'blocked-zip') {
        counts.failed += 1;
        counts.blockedZip += 1;
      } else {
        counts[kind] += 1;
      }
    } catch (error) {
      errors.add(saveErrorMessage(error));
      counts.failed += 1;
    }
  }
  const ok = counts.md + counts.embedded + counts.zip;
  if (ok > 0) triggerHaptic();
  batchNotice(ok, counts, locations, errors);
  return { ok, failed: counts.failed, md: counts.md, embedded: counts.embedded, zip: counts.zip };
}

/** 仅供旧式卡片内的按钮使用。同一卡片复用已有的 [data-asset-fail]。
 * 有操作行时将提示插在 .card-actions 前，否则追加到正文或卡片末尾。 */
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
/** 显式下载 ZIP 允许跳过坏图并提示缺图。自动回落使用严格模式，读图失败则不写出。
 * 按钮仍在 .card 内时才更新或移除卡片提示。行外菜单在回调前已移除按钮，缺图时只更新状态栏。 */
function reportAssetFailures(btn, failed) {
  const card = btn && btn.closest ? btn.closest('.card') : null;
  const slot = card && card.querySelector('[data-asset-fail]');
  if (!failed.length) {
    if (slot) slot.remove();
    return;
  }
  const msg = () => t('打包缺 {count} 张图：{names}；其余图片已照常打包', { count: failed.length, names: failed.join(locale === 'en' ? ', ' : '、') });
  setStatus(msg, true);
  if (card) renderNotice(assetFailSlot(card), msg, 'warn');
}
// 整包转成 Base64 再过桥，会在网页和原生端同时保留多份大文件。
// 分块写入限制单次传输的内存开销。endBinary 未返回文件名时，保存提示用请求名，历史记录跳过该文件。
const ZIP_CHUNK = 512 * 1024;
async function writeChunks(plugin, bytes, filename) {
  const begin = await plugin.beginBinary({ filename, mime: 'application/zip', expected: bytes.length });
  const session = begin?.session;
  try {
    for (let off = 0; off < bytes.length; off += ZIP_CHUNK) {
      await plugin.appendBinary({ session, data: bytesToB64(bytes.subarray(off, off + ZIP_CHUNK)) });
    }
    return await plugin.endBinary({ session, commit: true });
  } catch (e) {
    try {
      await plugin.endBinary({ session, commit: false });
    } catch (rollback) {
      // 原生端可能已经回滚。只有明确的清理失败才替换原错误。
      if (rollback?.code === 'cleanup_failed') throw rollback;
    }
    throw e;
  }
}
async function saveZipNative(plugin, bytes, filename, opts) {
  const res = await writeChunks(plugin, bytes, filename);
  recordLocation(res, opts.locations);
  const notice = savedNotice(res?.filename || filename, res);
  nativeNotice(opts.fallbackReason ? () => t('{reason}，已改用 zip 保存', { reason: opts.fallbackReason() }) + ' · ' + notice() : notice);
  if (opts.haptic !== false) triggerHaptic();
  await uiState.recordHistory(res, 'zip');
}
function flashButtonFail(btn, label) {
  if (!btn) return;
  const old = btn.textContent;
  btn.textContent = t(label);
  setTimeout(() => { btn.textContent = old; }, 1500);
}
async function writeZipOutput(nativePlugin, out, opts) {
  if (nativePlugin) {
    await saveZipNative(nativePlugin, out.z, out.name, opts);
    return 'native';
  }
  anchorDownload(new Blob([out.z], { type: 'application/zip' }), out.name);
  return 'anchor';
}
/** 自动回落到 ZIP 时开启 strictAssets，读图失败就不写出这个包。 */
async function persistZip(text, fileName, assets, opts = {}) {
  const nativePlugin = isNativeRuntime() ? nativeBinaryPlugin() : null;
  if (isNativeRuntime() && !nativePlugin) return { how: 'blocked-zip', failedAssets: [] };
  if (opts.fallbackReason) {
    const msg = () => t('{reason}，已自动改用 zip 下载（.md + 图片）', { reason: opts.fallbackReason() });
    setStatus(msg, false, 'warn');
    showToast(msg, false, 'warn');
  }
  const failedAssets = [];
  const out = await buildZipBytes(text, fileName, assets, failedAssets);
  if (opts.strictAssets && failedAssets.length) return { how: 'failed', failedAssets };
  const how = await writeZipOutput(nativePlugin, out, opts);
  return { how, failedAssets };
}
/** Markdown 放在包根目录，图片放在 assets/。读图失败时交给调用方决定是否继续写出。 */
async function buildZipBytes(text, fileName, assets, failed) {
  const F = window.fflate;
  if (!F) throw new Error('fflate 未加载');
  const base = baseName(fileName);
  const files = {};
  files[base + '.md'] = F.strToU8(text);
  for (const a of assets || []) {
    try {
      files[a.name] = new Uint8Array(await a.blob.arrayBuffer());
    } catch { failed.push(t('{name}（读取失败）', { name: a.name })); }
  }
  return { z: F.zipSync(files), name: base + '.zip' };
}
// 用内置 fflate 在本地打包 Markdown 和图片。
export async function downloadZip(text, fileName, assets, btn) {
  const nativePlugin = isNativeRuntime() ? nativeBinaryPlugin() : null;
  if (isNativeRuntime() && !nativePlugin) {
    nativeNotice(NATIVE_LIMIT.zip, true);
    return;
  }
  const failed = [];
  let out;
  try {
    out = await buildZipBytes(text, fileName, assets, failed);
  } catch {
    flashButtonFail(btn, '❌ 打包失败');
    setStatus('打包失败，未保存 zip', true);
    return; // 整包失败时不再单独报缺图
  }
  try {
    await writeZipOutput(nativePlugin, out, {});
  } catch (e) {
    reportSaveError(e);
    return;
  }
  reportAssetFailures(btn, failed);
}
// 单文件导出时才把图片换成 data URL。先按原图总量判断是否改用 ZIP，避免超限后才丢弃整份 Base64。
const EMBED_MAX_BYTES = 20 * 1024 * 1024;
let embedMaxBytes = EMBED_MAX_BYTES;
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
// 与生成 Markdown 时的链接转义保持一致，否则带括号或空格的文件名无法匹配。
function escAssetName(n) {
  return String(n).replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/\s/g, '%20');
}
/** 内嵌上限按原图字节数计算。 */
function assetsTotalBytes(assets) {
  let total = 0;
  for (const a of assets || []) if (a && a.blob) total += a.blob.size || 0;
  return total;
}
/** 原始文件名和转义后的链接都能查到同一张图片。读取失败或内容为空的图记入 failed。 */
async function buildEmbedMap(assets, failed) {
  const map = new Map();
  for (const a of assets || []) {
    if (!a || !a.blob) continue;
    let bytes;
    try { bytes = new Uint8Array(await a.blob.arrayBuffer()); }
    catch { failed.push(t('{name}（读取失败）', { name: a.name })); continue; }
    if (bytes.length === 0) { failed.push(t('{name}（内容为空）', { name: a.name })); continue; }
    const dataUrl = 'data:' + (a.type || 'image/png') + ';base64,' + bytesToB64(bytes);
    map.set(a.name, dataUrl);
    map.set(escAssetName(a.name), dataUrl);
  }
  return map;
}
/** 只替换引用表里的目标。逐图替换会反复复制整份 Markdown。 */
function embedImagesIntoMd(md, map) {
  return String(md == null ? '' : md).replace(/\]\(([^)]+)\)/g, (m, target) => {
    const dataUrl = map.get(target);
    return dataUrl ? '](' + dataUrl + ')' : m;
  });
}
export async function downloadMdEmbedded(text, fileName, assets, btn) {
  return downloadEmbeddedMarkdown(text, fileName, assets, btn);
}
function unsupportedFormat(row) {
  return row?.result?.meta?.integrity?.issues.find(item => item.code === 'image.unsupported')?.format;
}
async function fallbackZip(text, fileName, assets, reason) {
  try {
    const { how } = await persistZip(text, fileName, assets, { strictAssets: true, fallbackReason: reason });
    if (how === 'blocked-zip') nativeNotice(() => t('{reason}，保存失败：本机未提供 zip 写入能力，请使用支持 ZIP 的版本重试', { reason: reason() }), true);
    else if (how === 'failed') nativeNotice('图片读取失败，未保存 zip', true);
  } catch (e) {
    reportSaveError(e);
  }
}
export async function downloadEmbeddedMarkdown(text, fileName, assets, _btn, row) {
  const format = unsupportedFormat(row);
  if (format || !assets.every(isEmbeddableAsset)) {
    return fallbackZip(text, fileName, assets, () => t('{format} 图片无法内嵌', { format: format || t('部分') }));
  }
  const total = assetsTotalBytes(assets);
  if (total > embedMaxBytes) {
    return fallbackZip(text, fileName, assets, () => t('图片共 {size}，超过内嵌上限 {limit}', { size: fmtSize(total), limit: fmtSize(embedMaxBytes) }));
  }
  const md = await tryBuildEmbeddedMd(text, assets);
  if (md === null) return fallbackZip(text, fileName, assets, () => t('图片内嵌失败'));
  await downloadMarkdown(md, fileName, row);
}
