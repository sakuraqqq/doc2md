import { locale, t } from '../i18n.js';
import { isNativeRuntime } from './native.js';

// 仅在内存保留最近 200 条事件，用户主动导出时才生成日志。关闭页面后不保留。
const DIAG_MAX = 200;
const diagLog = [];
/** 记一条诊断事件（不落盘、不外发） */
export function diag(kind, msg) {
  diagLog.push({ time: new Date(), event: kind + (msg ? ' ' + msg : '') });
  if (diagLog.length > DIAG_MAX) diagLog.shift();
}
export function diagBoot() {
  const ver = ((document.getElementById('versionText') || {}).textContent || '').replace(/\s+/g, ' ').trim();
  diag('boot', 'version=' + (ver || '?') + ' runtime=' + (isNativeRuntime() ? 'native' : 'web'));
  const ua = String(navigator.userAgent || '');
  diag('env', 'ua=' + (ua.length > 120 ? ua.slice(0, 120) + '…' : ua));
  diag('env', 'viewport=' + window.innerWidth + 'x' + window.innerHeight + ' dpr=' + (window.devicePixelRatio || 1));
}
/** 日志不包含文件名、路径和正文。 */
export function buildDiagLog() {
  const time = new Date().toLocaleString(locale, { hour12: false });
  const head = [t('doc2md 诊断日志'), t('生成时间: {time}', { time }), t('--- 事件 ---')];
  const lines = diagLog.map(e => e.time.toLocaleTimeString(locale, { hour12: false }) + ' ' + e.event);
  return head.concat(lines.length ? lines : [t('(无事件记录)')]).join('\n') + '\n';
}
