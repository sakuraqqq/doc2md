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
/** 保存**文本**产物（.md）：原生可用走原生，否则 `<a download>`；返回 `'native' | 'anchor'`（供契约断言） */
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
    // 洞 A（卡 011）：原生壳里没有插件 ⇒ 回落 `<a download>` 等于**静默无反应** ⇒ 改为明说（不回落）
    nativeNotice(NATIVE_LIMIT.noPlugin, true);
    return 'blocked';
  }
  diag('save', 'anchor');
  anchorDownload(new Blob([text], { type: mime }), base + '.md');
  return 'anchor';
}
/** 原生保存失败**不静默**（「静默无反应」正是本卡要治的病）⇒ 状态栏报错。
 * A10（第三轮）：原生壳里**同时**弹视口内浮层 —— 失败回话同样不能只留在页面顶部。
 * ⚠️ Web 侧**不加浮层**（本卡要求 Web 零变化；且浏览器路径本来就有自己的反馈）。 */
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
/* ── 卡 044 + 卡 107（B143）：一次点击「全部保存」（多文件结果） ──────────────────────
 * 无附件项：照旧复用 `persistMarkdown` 存 `.md`。
 * 带附件项（卡 107 · B143 拍板）：内嵌 `.md` 优先（≤20 MB 且均为 web 可显示图片），
 *   超限 / 含 WMF·EMF 等不可内嵌类型 / 内嵌失败时自动回落含 `assets/` 的 `.zip`；
 *   全程经无 `btn`、无逐件震动的共享 helper，批量收尾震动 ≤1 次（卡 093）；
 *   缺图或老 APK 缺二进制插件等失败项显式记失败并标 error，不写裸 `.md`、不写 `row.savedMarkdown`。 */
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
/* ── 卡 042（`R9-5`）：导出的「缺图」从静默 → 有信号 ────────────────────────────────
 * 病（改前实测）：资产（图片）读取失败时，zip 与内嵌两条路径的 `catch` 都是空的 —— zip 少一张图、
 *   内嵌 md 里留一条**指不到的相对引用**，而界面**零提示**（状态栏还停在「完成：共 6 个文件。」）。
 * 药：收失败项 → **复用既有 warnings 渲染面**（`renderResult` 的 `.warnings` + `⚠ ` 前缀）**+ 状态栏明示**
 *   （卡面 I1 两条都要）⇒ ⛔ 不另造提示机制。
 * ⚠️ 只加「可见性」：失败资产**照旧跳过**、其余照常导出 ⇒ **产物字节不变**（卡面 A5 口径）。
 * ⚠️ 为什么落在卡片内、而不只写状态栏：`#status` 在**文档流顶部**，长页面滚到下面点导出时它远在视口之上
 *   （改前实测：点最后一张卡时 `#status.top = -1579px`）—— 这条病卡 011 的 A10 已踩过一次（只测「DOM 里有」= 没测到人眼）。
 * ⚠️ 为什么用 `[data-asset-fail]` 当锚：同一张卡的**转换期** warnings 由 `renderResult` 写，⛔ 不许被本卡顶掉；
 *   且重复点导出要**改写而非叠加**（幂等）⇒ 用自己的锚，不抢既有 `.warnings`。
 */
const ASSET_FAIL_TEXT = {
  zip: { verb: '打包', tail: '其余图片已照常打包' },
  embed: { verb: '内嵌', tail: '未内嵌的图在 .md 里仍是相对引用（单文件不自包含）' },
};
/** 「导出缺图」提示元素的定位/创建（同一张卡只有一个；重复点导出不叠加）
 *  ⚠️ 位置 = **按钮行【上方】**（与 `renderResult` 的转换期 warnings 同位置）—— 不只是为了整齐：
 *    用户点的是按钮 ⇒ 按钮可见 ⇒ **按钮上方的空间必然可见**（提示不会掉到折叠线以下）。
 *    改后首跑实测：append 到卡片末尾时提示落在**视口下方 8px**（`top=728 > 视口 720`）⇒ 看不见 = 白做。 */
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
/** 收失败项 → 卡片内 `.warnings` + 状态栏。⚠️ `failed` 为空时**什么都不做**（无失败不许凭空报警 —— 卡面 A2） */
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
/* ── 卡 055（P1=A · zip 原生接线）：二进制产物怎么写进原生 Downloads ──────────────────
 * 病：`downloadZip` 在原生壳里只弹「暂不支持」就 return ⇒ 带图文档在 APK 上**拿不到 zip 结果**
 *   （唯一出口是内嵌单文件 .md；图片合计 >20 MB 时那条也走 zip ⇒ **两个出口同时断**）。
 * 药：插件加二进制分块写入（`beginBinary` / `appendBinary` / `endBinary`），这里按 512 KB 切片逐块过桥。
 * ⚠️ 为什么是**分块**而不是整块 base64（由卡 055 的 B2 实测决定）：真机上量的"载荷项"被浮层重绘的
 *   ±10 MB 噪声吞掉（**测不出来**）⇒ 按卡面预登记规则 R3 取**保守侧**：过桥瞬时内存做成常数级
 *   （每块 base64 ≈ 0.68 MB），不随 zip 字节线性放大（整块方案在契约上限 20 MB 时约 5 份副本同时在内存）。
 * ⚠️ 成功回话必须用**插件回报的真实文件名**（MediaStore 重名会改成 `x.zip (1)`）—— 卡 055 的 B3。 */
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
/** 共享无 btn / 可控震动的 zip 落盘通道（供批量兜底与单件复用）。 */
async function persistZip(text, fileName, assets, opts = {}) {
  const nativePlugin = isNativeRuntime() ? nativeBinaryPlugin() : null;
  if (isNativeRuntime() && !nativePlugin) return { how: 'blocked-zip', failedAssets: [] };
  const failedAssets = [];
  const out = await buildZipBytes(text, fileName, assets, failedAssets);
  if (opts.strictAssets && failedAssets.length) return { how: 'failed', failedAssets };
  const how = await writeZipOutput(nativePlugin, out, opts.haptic !== false);
  return { how, failedAssets };
}
/** 构建 zip 字节（.md 在根、图片进 assets/）—— 从 downloadZip 抽出（卡 055 的 B1 重构：
 * 加原生分支后该函数复杂度 11 超 lint 上限；抽出后职责分开：本函数只管**字节**，调用方管**去向**）。
 * ⚠️ `failed` 是**出参**（卡 042）：读取失败的资产名往这里塞，本函数不发任何提示。 */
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
  // 卡 055：原生壳里**能存 zip 了** —— 前提是插件提供二进制分块三方法。
  // 插件在却缺方法（老 APK / 未注册）⇒ 仍按卡 011 的洞 B「明说 + 指路」，⛔ 不静默 return。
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
// 方案 A（2026-09-07 拍板）：单文件 .md 导出——assets 图片转 data URL 内嵌（自包含单文件）；
// 引用替换：](assets/<name>) → ](data:<mime>;base64,…)（本地生成，零外发；预览区不内嵌——预览与导出分离）
// 2026-09-08 拍板（第六轮审查 §2.4）：① 单遍替换（原实现每图两次 split/join 全串拷贝 = O(n²)）；
// ② 内嵌上限 20MB——assets 总字节超限时不再内嵌，自动改用 zip 下载（见 downloadMdEmbedded）。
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
