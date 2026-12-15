/* src/ui/native.js —— 由 src/ui.js 结构拆分（卡 092 · 零行为改动） */

/* ── 「保存」环节的原生/浏览器分流（卡 010 · 方案 A：Web 侧 feature-detect）────────────────
 * 病：Capacitor WebView 里 `<a download>` **静默无反应**（`com/getcapacitor/**` 无 DownloadListener；
 *     卡 008 的 A4 反证 = `Download/` 里没有任何产品写出的 .md）⇒ APK「装得上、存不了」。
 * 药：Capacitor 原生运行时把已加载插件导出到 `window.Capacitor.Plugins` ⇒ 探测到就用原生
 *     `Doc2mdNative.saveText`（写进 MediaStore.Downloads，用户可见）；探测不到走 `<a download>`。
 * 为什么判断写在 `src/` 里：**行为差异必须可读、可测、可断言**（卡 010 拍板 A + A3）——
 *     藏在原生 JS 注入里 = Web 与 APK 行为不同却不在 `src/` 里 = 两份真相。
 * 为什么探测放**点击时**：同页面对插件的出现/消失都成立，且契约组 Z2 能用桩直接测这条分支。
 * ─────────────────────────────────────────────────────────────────────────────────── */
/** 原生保存插件；不可用返回 null。判据 = 插件对象存在**且 `saveText` 是函数**
 * （"存在即原生"是错口径：插件在但方法缺失时应回落浏览器路径，而不是静默失败） */
export function nativePluginObject() {
  const cap = typeof window === 'undefined' ? null : window.Capacitor;
  const plugins = cap && cap.Plugins;
  return (plugins && plugins.Doc2mdNative) || null;
}
export function nativeSavePlugin() {
  const p = nativePluginObject();
  return p && typeof p.saveText === 'function' ? p : null;
}
// 原生异常消息可能含内部细节，只展示已知错误码对应的提示。
export function saveErrorMessage(error) {
  if (error?.code === 'no_pending_file') return '保存失败：文件已失效，请重新打开后再下载';
  return '保存失败，请检查存储空间后重试';
}
/** 卡 093（B121）：原生触觉反馈插件；不可用返回 null。判据 = 插件对象存在且 `haptic` 是函数。 */
const HAPTIC_KEY = 'doc2md-haptic';
export function nativeHapticPlugin() {
  const p = nativePluginObject();
  return p && typeof p.haptic === 'function' ? p : null;
}
export function isHapticEnabled() {
  try { return localStorage.getItem(HAPTIC_KEY) !== '0'; } catch { return true; }
}
export function setHapticEnabled(on) {
  const enabled = Boolean(on);
  try { localStorage.setItem(HAPTIC_KEY, enabled ? '1' : '0'); } catch { /* 隐私模式下忽略 */ }
  return enabled;
}
/** 轻触觉（fire-and-forget）：应用内开关关闭时直接返回、不调用原生；失败静默不阻断主流程（A3/A4/A6）。 */
export function triggerHaptic() {
  if (!isHapticEnabled()) return;
  const plugin = nativeHapticPlugin();
  if (!plugin) return;
  try {
    Promise.resolve(plugin.haptic()).catch(() => {});
  } catch {
    // 失败静默，不阻断主流程（A4）
  }
}
/** 原生**二进制**写入插件（卡 055）；不可用返回 null。判据 = 分块三方法**都是函数**
 * （「有 saveText 就算能写二进制」是错口径：老 APK 只有文本写入 ⇒ 必须回落「明说 + 指路」）。 */
export function nativeBinaryPlugin() {
  const p = nativePluginObject();
  const usable =
    p &&
    typeof p.beginBinary === 'function' &&
    typeof p.appendBinary === 'function' &&
    typeof p.endBinary === 'function';
  return usable ? p : null;
}
/** 是否跑在**原生壳**里（Capacitor 非 web）—— 「不再静默」的两条分支都以它为前提：
 * 原生壳里 `<a download>` **静默无效**（卡 008 的 A4 反证 + 源码级 `com/getcapacitor/**` 无 DownloadListener），
 * 所以「做不到」时必须**明说**，不许悄悄回落。 */
export function isNativeRuntime() {
  const cap = typeof window === 'undefined' ? null : window.Capacitor;
  return Boolean(cap && typeof cap.getPlatform === 'function' && cap.getPlatform() !== 'web');
}
export function isAndroidRuntime() {
  const cap = window.Capacitor;
  return typeof cap?.getPlatform === 'function' && cap.getPlatform() === 'android';
}
/** 原生壳里「做不到」的两句话（卡 011 口径：**任何一次「点了没存下」都必须有一句用户看得见的说明**）。
 * 表驱动 —— 文案集中一处，防静默分支再散落。 */
export const NATIVE_LIMIT = {
  noPlugin: '保存失败：本机未加载保存插件，文件未保存',
  /* 卡 055（P1=A）**口径更正**：zip **已经能存**（原生二进制分块写入）⇒ 这句只在「原生壳里没有二进制
   * 写入能力」时出现（老 APK / 插件未注册）。接线后「暂不支持 zip」已是**假话** ⇒ 改成如实说**能力边界**
   * 并指路；卡 011 洞 B 的意图（不静默 + 给替代路径）不变。 */
  zip: '保存失败：本机（APK）未提供 zip 写入能力，请改用「🖼 下载 .md（图片内嵌）」',
};
/* 与 android/.../Doc2mdNativePlugin.java 的 DOWNLOAD_SUBDIR 同源（卡 089 · 拍板 #4） */
const DOWNLOAD_SUBDIR = 'WenZhuanMD';
export const DOWNLOAD_DIR_PATH = 'Download/' + DOWNLOAD_SUBDIR;
export const DOWNLOAD_DIR_DISPLAY = '下载/' + DOWNLOAD_SUBDIR;
/** 原生壳里「成功」的回话（卡 011 第二轮 A8：**成功也要有回话**，否则用户仍会以为没反应）。
 * 卡 044（A6）：**文案必须写明真实落点** —— 落点已改为 `Download/WenZhuanMD/`（由原生插件建子目录）。 */
export const NATIVE_SAVED = '已保存到「' + DOWNLOAD_DIR_DISPLAY + '」：';
/** 保存/下载用的基名：去最后扩展名 + 空兜底（复审 §1.7：.env/.gitignore 等「扩展名即整个名」的文件名
 * replace 后会变空 ⇒ 兜底 'doc2md'）。原先在 saveTextArtifact / downloadZip 各写一遍 ⇒ 卡 011 的 B1 抽成单一实现。 */
export function baseName(fileName) {
  return (fileName || 'doc2md').replace(/\.[^.]+$/, '') || 'doc2md';
}
export const MARKDOWN_MIME = 'text/markdown;charset=utf-8';
