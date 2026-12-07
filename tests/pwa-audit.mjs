// pwa-audit.mjs — E线 PWA 与手机适配静态验收（零依赖，node 直跑）
// 覆盖：manifest 字段/图标文件与 IHDR 尺寸/sw.js 语法与策略/index.html 引用与 CSS 规格/WCAG 对比度。
// 运行：node tests/pwa-audit.mjs
// 说明：本文件不属于 C线契约（contract_v1.test.mjs），不纳入 npm test；浏览器端验收见报告。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const readBuf = (p) => fs.readFileSync(path.join(ROOT, p));

let pass = 0, fail = 0;
function ok(cond, label, detail = '') {
  if (cond) { pass++; console.log(`  ✅ ${label}`); }
  else { fail++; console.log(`  ❌ ${label} ${detail}`); }
}

/* ---------- WCAG 对比度 ---------- */
function parseHex(h) {
  const m = /^#([0-9a-f]{6})$/i.exec(h.trim());
  if (!m) throw new Error('bad hex: ' + h);
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function relLum([r, g, b]) {
  const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function contrast(a, b) {
  const l1 = relLum(a), l2 = relLum(b);
  const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}
function blend(fg, bg, a) {
  return [Math.round(a * fg[0] + (1 - a) * bg[0]), Math.round(a * fg[1] + (1 - a) * bg[1]), Math.round(a * fg[2] + (1 - a) * bg[2])];
}

/* ---------- 1. manifest.json ---------- */
console.log('\n[1] manifest.json');
const manifest = JSON.parse(read('manifest.json'));
const mExists = fs.existsSync(path.join(ROOT, 'manifest.json'));
ok(mExists, 'manifest.json 存在且可解析');
ok(typeof manifest.name === 'string' && manifest.name.length > 0, 'name 非空');
ok(typeof manifest.short_name === 'string' && manifest.short_name.length > 0, 'short_name 非空');
ok(manifest.display === 'standalone', 'display = standalone');
ok(typeof manifest.start_url === 'string', 'start_url 存在');
ok(typeof manifest.scope === 'string', 'scope 存在');
ok(typeof manifest.theme_color === 'string', 'theme_color 存在');
ok(Array.isArray(manifest.icons) && manifest.icons.length >= 3, 'icons ≥3 个');
ok(manifest.icons.some((i) => i.purpose === 'maskable'), '含 maskable purpose');

/* ---------- 2. 图标文件 ---------- */
console.log('\n[2] 图标文件（PNG 签名 + IHDR 尺寸）');
for (const icon of manifest.icons) {
  const rel = icon.src;
  const p = path.join(ROOT, rel);
  const buf = fs.existsSync(p) ? readBuf(rel) : null;
  ok(buf && buf.length > 0, `${icon.src} 存在`, `(${icon.sizes})`);
  if (!buf) continue;
  const sig = buf.subarray(0, 8).toString('hex');
  ok(sig === '89504e470d0a1a0a', `${icon.src} PNG 签名正确`);
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  ok(`${w}x${h}` === icon.sizes && w === h, `${icon.src} IHDR 尺寸 ${w}x${h} = ${icon.sizes}`);
}
for (const extra of ['icons/icon-180.png']) {
  const buf = readBuf(extra);
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  ok(w === 180 && h === 180, `${extra} 180×180（iOS apple-touch-icon 规格）`);
}

/* ---------- 3. sw.js ---------- */
console.log('\n[3] sw.js');
const sw = read('sw.js');
ok(/const CACHE_NAME = 'doc2md-sw-v\d+'/.test(sw), 'CACHE_NAME 带版本号');
ok(/cache\.addAll\(PRECACHE\)|Promise\.allSettled\(PRECACHE\.map/.test(sw), 'install 预缓存（v3 addAll 或 v4 分段缓存 allSettled，双策略兼容）');
ok(sw.includes('caches.delete(k)'), 'activate 清理旧缓存');
ok(sw.includes('self.clients.claim()'), 'clients.claim 立即接管');
ok(sw.includes("url.origin !== self.location.origin"), '外域请求不拦截（零外发兜底）');
ok(sw.includes("caches.match('./index.html')"), '导航离线回退 index.html');
try { new vm.Script(sw); ok(true, 'sw.js 语法编译通过（vm.Script）'); }
catch (e) { ok(false, 'sw.js 语法编译通过', e.message); }

/* ---------- 4. index.html 引用与 CSS ---------- */
console.log('\n[4] index.html 引用与 CSS 规格');
const html = read('index.html');
ok(html.includes('rel="manifest" href="manifest.json"'), 'link manifest');
ok(html.includes('name="theme-color" content="#0f1115"'), 'meta theme-color');
ok(html.includes('rel="apple-touch-icon" href="icons/icon-180.png"'), 'apple-touch-icon');
ok(/navigator\.serviceWorker\.register\(["']\.\/sw\.js["']\)/.test(html), 'SW 注册代码（单双引号兼容——t8 后构建产物为双引号）');
const mediaM = /@media \(max-width: 600px\) \{([\s\S]*?)\n  \}/.exec(html);
ok(!!mediaM, '@media (max-width:600px) 块存在');
if (mediaM) {
  const block = mediaM[1];
  ok(/\.btn \{ min-height: 44px/.test(block), '触控目标 .btn min-height 44px');
  ok(/#dropzone \{ min-height: 0/.test(block), '选择文档紧凑卡片（不再 min-height:300px）');
  ok(/\.card-actions \.btn \{ flex: 1 1 auto/.test(block), '卡片按钮 flex 撑满（触控宽度）');
  ok(/textarea\.md \{ font-size: 14px/.test(block), '输出区字号 14px');
}
/* 主题 token 必须**分块**取值：`:root`（深色）与 `[data-theme="light"]`（浅色）各取各的。
 * ⚠️ 卡 066 · F4：原实现全文正则 + Object.fromEntries 后值覆盖前值 ⇒ 浅色 hex 静默顶掉深色，
 *    深色正文/背景对比度根本没被量过（把 --ink 改成 --bg 仍 47/0）。改前浅色是 rgb() 才侥幸只量深色。
 * 块尾用花括号配平，⛔ 不靠「下一个 \n  }」（块内嵌套/缩进变化会切错）。 */
function cssBlock(css, selector) {
  const at = css.indexOf(selector + ' {');
  if (at < 0) return null;
  const open = css.indexOf('{', at);
  let depth = 1;
  let i = open + 1;
  while (i < css.length && depth > 0) {
    if (css[i] === '{') depth += 1;
    else if (css[i] === '}') depth -= 1;
    i += 1;
  }
  return css.slice(open + 1, i - 1);
}
const tokenTable = (block) =>
  Object.fromEntries([...block.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]));
const DARK_TOKENS = tokenTable(cssBlock(html, ':root') || '');
const LIGHT_TOKENS = tokenTable(cssBlock(html, '[data-theme="light"]') || '');
ok(!!DARK_TOKENS['primary'], ':root 含 --primary（星空主色）');
ok(!!LIGHT_TOKENS['primary'], '[data-theme="light"] 含 --primary');

/* ---------- 5. 对比度（WCAG AA ≥4.5:1 普通文本；深/浅两主题分别量） ---------- */
console.log('\n[5] 对比度（文字 on 实际合成背景，≥4.5:1；深/浅两主题分块取值）');
const REQUIRED = ['bg', 'surface', 'ink', 'muted', 'primary', 'on-primary', 'warm-ink', 'icon-bg'];
const CONTRAST_SPECS = [
  ['正文 ink on bg', 'ink', 'bg'],
  ['正文 ink on surface', 'ink', 'surface'],
  ['正文 ink on icon-bg', 'ink', 'icon-bg'],
  ['次要 muted on bg', 'muted', 'bg'],
  ['次要 muted on surface', 'muted', 'surface'],
  ['主色 primary on bg', 'primary', 'bg'],
  ['主色 primary on surface', 'primary', 'surface'],
  ['主色 primary on icon-bg', 'primary', 'icon-bg'],
  ['主按钮字 on-primary on primary', 'on-primary', 'primary'],
  ['失效 warm-ink on surface', 'warm-ink', 'surface'],
  ['失效 warm-ink on bg', 'warm-ink', 'bg'],
];
ok(DARK_TOKENS['ink'] !== LIGHT_TOKENS['ink'] && DARK_TOKENS['bg'] !== LIGHT_TOKENS['bg'], '浅色 token 未覆盖深色（分块解析，ink/bg 取值不同）');
for (const [theme, V] of [['dark', DARK_TOKENS], ['light', LIGHT_TOKENS]]) {
  const missing = REQUIRED.filter((k) => !V[k]);
  ok(missing.length === 0, `[${theme}] token 齐全（${REQUIRED.length} 项）`, missing.join(','));
  for (const [label, fk, bk] of CONTRAST_SPECS) {
    if (!V[fk] || !V[bk]) {
      ok(false, `[${theme}] ${label} = 无法解析（缺 ${fk}/${bk}）`);
      continue;
    }
    const r = contrast(parseHex(V[fk]), parseHex(V[bk])).toFixed(2);
    ok(parseFloat(r) >= 4.5, `[${theme}] ${label} = ${r}:1`);
  }
}

/* ---------- 6. 深色主 CTA 渐变对比度守卫（卡 088 · B110） ---------- */
console.log('\n[6] 深色主 CTA 渐变对比度守卫（文字 ≥4.5:1 · 背景 vs bg/surface ≥3:1 · --primary 纯色）');
const rootBlock = cssBlock(html, ':root') || '';
const ctaBgM = /--cta-bg-dark:\s*([^;]+);/i.exec(rootBlock);
const ctaBorderM = /--cta-border-dark:\s*([^;]+);/i.exec(rootBlock);
const ctaInkHex = DARK_TOKENS['cta-ink-dark'];
const primaryRawM = /--primary:\s*([^;]+);/i.exec(rootBlock);
ok(Boolean(primaryRawM && /^#[0-9a-f]{6}$/i.test(primaryRawM[1].trim())), '--primary 保持纯色 #hex（未被渐变污染）', primaryRawM ? primaryRawM[1] : '缺失');
ok(Boolean(ctaBgM && /linear-gradient\(/i.test(ctaBgM[1])), ':root 含 --cta-bg-dark 渐变 token');
ok(Boolean(ctaBorderM), ':root 含 --cta-border-dark 描边 token');
ok(Boolean(ctaInkHex), ':root 含 --cta-ink-dark 文字 token');
ok(/#dropzone\s+\.pick-btn\s*\{[^}]*background:\s*var\(--cta-bg-dark\)/i.test(html), '深色主 CTA 使用 var(--cta-bg-dark)');
if (ctaBgM && ctaInkHex && DARK_TOKENS['bg'] && DARK_TOKENS['surface']) {
  const stops = [...ctaBgM[1].matchAll(/rgb\(\s*(\d+)\s+(\d+)\s+(\d+)(?:\s*\/\s*([.\d]+))?\s*\)/gi)].map((m) => ({
    rgb: [Number(m[1]), Number(m[2]), Number(m[3])],
    a: m[4] === undefined ? 1 : Number(m[4]),
  }));
  ok(stops.length >= 2, `--cta-bg-dark 含 ≥2 个渐变色标（实测 ${stops.length} 个）`);
  if (stops.length >= 2) {
    const bgRgb = parseHex(DARK_TOKENS['bg']);
    const surfRgb = parseHex(DARK_TOKENS['surface']);
    const inkRgb = parseHex(ctaInkHex);
    const lightestStop = stops.reduce((a, b) => (relLum(a.rgb) >= relLum(b.rgb) ? a : b));
    const lightestOverBg = blend(lightestStop.rgb, bgRgb, lightestStop.a);
    const rInk = contrast(inkRgb, lightestStop.rgb);
    const rBg = contrast(lightestOverBg, bgRgb);
    const rSurf = contrast(lightestStop.rgb, surfRgb);
    ok(rInk >= 4.5, `[dark CTA] 文字 ${ctaInkHex} vs 最浅端 rgb(${lightestStop.rgb.join(',')}) = ${rInk.toFixed(2)}:1 (≥4.5)`);
    ok(rBg >= 3.0, `[dark CTA] 最浅端合成 vs bg = ${rBg.toFixed(2)}:1 (≥3.0)`);
    ok(rSurf >= 3.0, `[dark CTA] 最浅端 vs surface = ${rSurf.toFixed(2)}:1 (≥3.0)`);
    ok(relLum(lightestOverBg) < relLum(parseHex(DARK_TOKENS['primary'])), '[dark CTA] 亮度低于旧 --primary 纯色块（收敛刺眼感）');
  }
}

/* ---------- 7. 卡 089 结果卡近不透明 / 失败态 / .scrim 遮罩守卫（B112 + B113 + B114） ---------- */
console.log('\n[7] 结果卡近不透明 + 失败态对比度 + .scrim 遮罩守卫（卡 089）');
const resSurfM = /--result-surface:\s*rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*\/\s*([.\d]+)\s*\)/i.exec(rootBlock);
ok(Boolean(resSurfM), ':root 含 --result-surface rgba 令牌');
if (resSurfM && DARK_TOKENS['bg'] && DARK_TOKENS['ink'] && DARK_TOKENS['muted']) {
  const resRgb = [Number(resSurfM[1]), Number(resSurfM[2]), Number(resSurfM[3])];
  const resAlpha = Number(resSurfM[4]);
  const resBlended = blend(resRgb, parseHex(DARK_TOKENS['bg']), resAlpha);
  const rInk = contrast(parseHex(DARK_TOKENS['ink']), resBlended);
  const rMuted = contrast(parseHex(DARK_TOKENS['muted']), resBlended);
  ok(resAlpha >= 0.94, `[dark result-surface] alpha ${resAlpha} ≥ 0.94（升级版方案 A）`);
  ok(rInk >= 4.5, `[dark result-surface] 正文 ink vs 合成卡片底 = ${rInk.toFixed(2)}:1 (≥4.5)`);
  ok(rMuted >= 4.5, `[dark result-surface] 次要 muted vs 合成卡片底 = ${rMuted.toFixed(2)}:1 (≥4.5)`);
}
for (const [theme, V] of [['dark', DARK_TOKENS], ['light', LIGHT_TOKENS]]) {
  ok(Boolean(V['danger-ink']), `[${theme}] 含 --danger-ink 令牌`);
  if (V['danger-ink'] && V['surface']) {
    const rDanger = contrast(parseHex(V['danger-ink']), parseHex(V['surface']));
    ok(rDanger >= 4.5, `[${theme}] 失败文案 danger-ink vs surface = ${rDanger.toFixed(2)}:1 (≥4.5)`);
  }
}
const scrimRuleM = /\.scrim\s*\{([^}]+)\}/.exec(html);
ok(Boolean(scrimRuleM), '存在 .scrim 底部遮罩规则');
if (scrimRuleM) {
  const sb = scrimRuleM[1];
  const zM = /z-index:\s*(\d+)/.exec(sb);
  const zVal = zM ? Number(zM[1]) : NaN;
  ok(/position:\s*fixed/.test(sb), '.scrim 为 position: fixed');
  ok(/pointer-events:\s*none/.test(sb), '.scrim 为 pointer-events: none（点击穿透）');
  ok(Number.isFinite(zVal) && zVal > 0 && zVal < 9, `.scrim z-index=${zVal} 满足 0 < z < 9（低于 CTA 9 与导航 10）`);
}
ok(!html.includes('results-nebula'), '旧 .results-nebula 已移除');
ok(html.includes('<svg class="sextant" viewBox="0 0 140 100"'), '页眉含 140×100 星位刻度盘 SVG（.sextant）');
ok(/\[data-theme="light"\][^{]*\.sextant\s*\{\s*display:\s*none/i.test(html), '浅色模式隐藏星位刻度盘（display: none）');

/* ---------- 汇总 ---------- */
console.log(`\n===== pwa-audit 结果：${pass} 通过 / ${fail} 失败 =====`);
process.exit(fail ? 1 : 0);
