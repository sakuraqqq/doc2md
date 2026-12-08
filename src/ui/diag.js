/* src/ui/diag.js —— 由 src/ui.js 结构拆分（卡 092 · 零行为改动） */
import { isNativeRuntime } from './native.js';

/* ── 诊断日志（卡 056 · 用户 2026-10-18 校正设计）──────────────────────────────────
 * 「错误报告」= **导出一个日志文件**，不是跳转（跳转只留一个 GitHub Issues 入口就够了）。
 * ⛔ 收集口径（隐私红线）：只收「版本 / 平台 / 事件类型 / 错误文案 / 计数 / 耗时」——
 *    **绝不收文件名、文件内容、路径、设备标识**。文件名常含隐私，连失败的文件名也不进日志。
 * 只存内存环形缓冲（≤200 条，页面关闭即丢）；用户点「错误报告」时才落成一个 .log。 */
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
