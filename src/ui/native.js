/* src/ui/native.js —— 由 src/ui.js 结构拆分（卡 092 · 零行为改动） */

/* 卡 008（A4）实测：Capacitor WebView 里点 <a download> 没有反应，Download/ 里也没有 .md。
 * 桥没有注册 DownloadListener。原生壳保存 Markdown 要用 Doc2mdNative.saveText，缺少方法时提示失败。
 * 卡 010（A/A3）：把分支放在 Web 侧，点击时再检查插件和方法。同一页面里插件状态可能变化，
 * 契约组 Z2 也能直接替换插件验证两条路径。 */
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
/** 卡 008（A4）：原生壳即使缺少保存插件也不能当浏览器处理，WebView 不接管下载。 */
export function isNativeRuntime() {
  const cap = typeof window === 'undefined' ? null : window.Capacitor;
  return Boolean(cap && typeof cap.getPlatform === 'function' && cap.getPlatform() !== 'web');
}
export function isAndroidRuntime() {
  const cap = window.Capacitor;
  return typeof cap?.getPlatform === 'function' && cap.getPlatform() === 'android';
}
/** 卡 011：点了保存却没存下时，用户要能看到原因。 */
export const NATIVE_LIMIT = {
  noPlugin: '保存失败：本机未加载保存插件，文件未保存',
  /* 卡 055（P1=A）**口径更正**：zip **已经能存**（原生二进制分块写入）⇒ 这句只在「原生壳里没有二进制
   * 写入能力」时出现（老 APK / 插件未注册）。接线后「暂不支持 zip」已是**假话** ⇒ 改成如实说**能力边界**
   * 并指路；卡 011 洞 B 的意图（不静默 + 给替代路径）不变。 */
  zip: '保存失败：本机（APK）未提供 zip 写入能力，请改用「🖼 下载 .md（图片内嵌）」',
};
/* 目录名须与 Doc2mdNativePlugin.java 的 DOWNLOAD_SUBDIR 一致（卡 089，#4）。 */
const DOWNLOAD_SUBDIR = 'WenZhuanMD';
export const DOWNLOAD_DIR_PATH = 'Download/' + DOWNLOAD_SUBDIR;
export const DOWNLOAD_DIR_DISPLAY = '下载/' + DOWNLOAD_SUBDIR;
/** 卡 011（A8）：保存成功也要说明文件去了哪里。卡 044（A6）起保存在 Download/WenZhuanMD/。 */
export const NATIVE_SAVED = '已保存到「' + DOWNLOAD_DIR_DISPLAY + '」：';
/** 保存/下载用的基名：去最后扩展名 + 空兜底（复审 §1.7：.env/.gitignore 等「扩展名即整个名」的文件名
 * replace 后会变空 ⇒ 兜底 'doc2md'）。原先在 saveTextArtifact / downloadZip 各写一遍 ⇒ 卡 011 的 B1 抽成单一实现。 */
export function baseName(fileName) {
  return (fileName || 'doc2md').replace(/\.[^.]+$/, '') || 'doc2md';
}
export const MARKDOWN_MIME = 'text/markdown;charset=utf-8';
