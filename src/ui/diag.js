/* src/ui/diag.js —— 由 src/ui.js 结构拆分（卡 092 · 零行为改动） */
import { isNativeRuntime } from './native.js';

/* 卡 056（2026-10-18）：用户点「错误报告」时才导出 .log。平时只在内存保留最近 200 条，关闭页面即丢。
 * 启动时记录版本、运行环境、UA 摘要和视口。转换只记类型、成败和耗时，状态提示只记类别和长度。
 * 文件名也可能含隐私。即使转换失败，也不要记录文件名、路径、内容或设备标识。 */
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
/** 组装日志文本（导出与断言共用；⛔ 不含文件名/路径/内容） */
export function buildDiagLog() {
  const head = ['doc2md 诊断日志', '生成时间: ' + new Date().toLocaleString('zh-CN', { hour12: false }), '--- 事件 ---'];
  return head.concat(diagLog.length ? diagLog.slice() : ['(无事件记录)']).join('\n') + '\n';
}
