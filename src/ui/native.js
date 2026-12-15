/* 实测：Capacitor WebView 里点 <a download> 没有反应，Download/ 里也没有 .md。
 * 桥没有注册 DownloadListener。原生壳保存 Markdown 要用 Doc2mdNative.saveText，缺少方法时提示失败。
 * 把分支放在 Web 侧，点击时再检查插件和方法。同一页面里插件状态可能变化，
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
/** 轻触觉（fire-and-forget）：应用内开关关闭时直接返回、不调用原生；失败静默不阻断主流程。 */
export function triggerHaptic() {
  if (!isHapticEnabled()) return;
  const plugin = nativeHapticPlugin();
  if (!plugin) return;
  try {
    Promise.resolve(plugin.haptic()).catch(() => {});
  } catch {
    // 失败静默，不阻断主流程
  }
}
/** 当前 APK 已支持分块写入 ZIP。老 APK 可能只有 saveText，插件也可能没注册。
 * 只有 beginBinary、appendBinary、endBinary 都可用，才能保存 ZIP。 */
export function nativeBinaryPlugin() {
  const p = nativePluginObject();
  const usable =
    p &&
    typeof p.beginBinary === 'function' &&
    typeof p.appendBinary === 'function' &&
    typeof p.endBinary === 'function';
  return usable ? p : null;
}
/** 原生壳即使缺少保存插件也不能当浏览器处理，WebView 不接管下载。 */
export function isNativeRuntime() {
  const cap = typeof window === 'undefined' ? null : window.Capacitor;
  return Boolean(cap && typeof cap.getPlatform === 'function' && cap.getPlatform() !== 'web');
}
export function isAndroidRuntime() {
  const cap = window.Capacitor;
  return typeof cap?.getPlatform === 'function' && cap.getPlatform() === 'android';
}
export const NATIVE_LIMIT = {
  noPlugin: '保存失败：本机未加载保存插件，文件未保存',
  /* 卡 055（P1=A）**口径更正**：zip **已经能存**（原生二进制分块写入）⇒ 这句只在「原生壳里没有二进制
   * 写入能力」时出现（老 APK / 插件未注册）。接线后「暂不支持 zip」已是**假话** ⇒ 改成如实说**能力边界**
   * 并指路；卡 011 洞 B 的意图（不静默 + 给替代路径）不变。 */
  zip: '保存失败：本机（APK）未提供 zip 写入能力，请改用「🖼 下载 .md（图片内嵌）」',
};
/* 目录名须与 Doc2mdNativePlugin.java 的 DOWNLOAD_SUBDIR 一致。 */
const DOWNLOAD_SUBDIR = 'WenZhuanMD';
export const DOWNLOAD_DIR_PATH = 'Download/' + DOWNLOAD_SUBDIR;
export const DOWNLOAD_DIR_DISPLAY = '下载/' + DOWNLOAD_SUBDIR;
export const NATIVE_SAVED = '已保存到「' + DOWNLOAD_DIR_DISPLAY + '」：';
/** .env、.gitignore 去掉扩展名后只剩空串，用 doc2md 兜底。 */
export function baseName(fileName) {
  return (fileName || 'doc2md').replace(/\.[^.]+$/, '') || 'doc2md';
}
export const MARKDOWN_MIME = 'text/markdown;charset=utf-8';
