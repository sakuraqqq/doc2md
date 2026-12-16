import { isNativeRuntime } from './native.js';

// 仅在内存保留最近 200 条事件，用户主动导出时才生成日志。关闭页面后不保留。
const DIAG_MAX = 200;
const diagLog = [];
/** 记一条诊断事件（不落盘、不外发） */
export function diag(kind, msg) {
  const t = new Date().toLocaleTimeString('zh-CN', { hour12: false });
  diagLog.push(t + ' ' + kind + (msg ? ' ' + msg : ''));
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
  const head = ['doc2md 诊断日志', '生成时间: ' + new Date().toLocaleString('zh-CN', { hour12: false }), '--- 事件 ---'];
  return head.concat(diagLog.length ? diagLog.slice() : ['(无事件记录)']).join('\n') + '\n';
}
