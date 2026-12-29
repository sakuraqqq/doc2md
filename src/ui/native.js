import { t } from '../i18n.js';
// Capacitor WebView 不接管下载，点下载链接可能没有反应。原生保存须走 Doc2mdNative。
// 插件可能晚于页面就绪，所以由网页在点击时检查能力，不能依赖启动时注入的一次性判断。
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
  if (error?.code === 'write_failed') return '保存失败，请检查目录写入权限和剩余空间后重试';
  if (error?.code === 'directory_unavailable') return '保存目录不可用或授权已失效，请重新选择或恢复默认目录';
  if (error?.code === 'cleanup_failed') return '保存失败，无法清理未完成的文件，请到保存目录检查';
  if (error?.code === 'save_busy') return '正在保存或选择目录，请稍后重试';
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
/** 触觉反馈失败不应打断触发它的操作。 */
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
// 保存失败必须告知用户文件没有写入，不能让失效的下载链接看起来像保存成功。
export const NATIVE_LIMIT = {
  noPlugin: '保存失败：本机未加载保存插件，文件未保存',
  // 当前 APK 已支持 ZIP。旧版或插件未注册时才提示缺少分块写入能力，并给出替代方式。
  zip: '保存失败：本机（APK）未提供 zip 写入能力，请改用「🖼 下载 .md（图片内嵌）」',
};
/* 目录名须与 Doc2mdNativePlugin.java 的 DOWNLOAD_SUBDIR 一致。 */
const DOWNLOAD_SUBDIR = 'WenZhuanMD';
export const DOWNLOAD_DIR_PATH = 'Download/' + DOWNLOAD_SUBDIR;
export const DOWNLOAD_DIR_DISPLAY = '下载/' + DOWNLOAD_SUBDIR;
// 保存成功后要告诉用户到哪个目录找文件。
export const ACCESS_LOST = '文件不可用或目录授权已失效，请检查文件或重新选择原目录';
export function savedFolder(res) {
  return res?.custom ? res.location : t(DOWNLOAD_DIR_DISPLAY);
}
export function savedNotice(name, res) {
  return () => t('已保存到「{folder}」：{name}', { folder: savedFolder(res), name });
}
/** .env、.gitignore 去掉扩展名后只剩空串，用 doc2md 兜底。 */
export function baseName(fileName) {
  return (fileName || 'doc2md').replace(/\.[^.]+$/, '') || 'doc2md';
}
export const MARKDOWN_MIME = 'text/markdown;charset=utf-8';
