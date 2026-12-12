/* apk-artifact-check.mjs —— G1「产物同源」守卫（卡 012 · 2026-09-21）
 *
 * 为什么需要它：卡 011 第三轮的真机验收里，我**手工**从 APK 里解出 `assets/public/index.html`、
 * 再与仓库 `index.html` 比字节 + SHA256（回执 §十四）—— 那次确实证明了「APK 里跑的确实是仓库的
 * 代码」，但**做完就丢**：下一轮谁改了 `src/` 却忘了 `npm run build` + `npx cap sync android` +
 * 重出 APK，**没有任何东西会红**。⭐ 本守卫就是把那次手工动作**变成机器检查**。
 *
 * 判据（卡面 A1 / A2）：
 *   · 给 APK 路径 ⇒ 从 **APK 内**解出 `assets/public/index.html` ⇒ 与仓库 `index.html` 比
 *     **字节 + SHA256** ⇒ 一致 exit 0 并打印两侧值；不一致 ⇒ exit 1 + 点明差异。
 *     ⚠️ **必须从 APK 里读**，不能从工作树读：`android/app/src/main/assets/public/` **不入库**
 *     （被 `android/.gitignore` 忽略）⇒ 那份产物**只存在于 APK 里**。
 *   · 不给 APK / 路径不存在 ⇒ **不得 exit 0**：打印「未验」并 exit **2**。
 *     ⭐ 这是防「它自己变成又一个静默」（`AGENTS.md` §3 门禁纪律 1：**可跳过 = 会静默**）——
 *     现成反例就在本仓：组 Y2/Y3 因缺大夹具走 `t.skip`，**CI 上从不执行**。
 *
 * 三态退出码（**故意是三个值**）：0 = 同源（通过）· 1 = 不同源（真红）· 2 = **未验**（不是通过）
 *
 * 用法：
 *   node tools/apk-artifact-check.mjs android/app/build/outputs/apk/debug/app-debug.apk
 *   node tools/apk-artifact-check.mjs                    # ⇒ exit 2 +「未验」
 *
 * 复用：ZIP 读走 `tests/lib/zipio.mjs` 的 `readZip`（零依赖）—— `tools/measure-xlsx-peak.mjs`
 *   已先例性地从 `tests/lib/` 引库，本文件不是新方向；也因此**不重复实现一份 zip 解析**。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { readZip } from '../tests/lib/zipio.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** APK 内 Web 产物的固定路径（`capacitor.config.json` 的 `webDir: "www"` ⇒ `assets/public/`） */
export const APK_ENTRY = 'assets/public/index.html';
/** 卡 098 A4：包内 `lib/**` 与 `assets/ocr/**` 逐项冻结基线（基于 `main@d4f4ad2` 干净 release APK：0 条目）。
 *  任何多出/缺少的条目或 size 漂移均判 mismatch（挡住本机残留 .so/.ort 与依赖悄悄带进新原生库）。 */
export const FROZEN_NATIVE_ENTRIES = Object.freeze({});
/** 卡 098 A4：release APK 体积硬上限 = 25 MB（26,214,400 B） */
export const MAX_RELEASE_APK_BYTES = 25 * 1024 * 1024;
/** 三态退出码 —— ⚠️ **「未验」必须区别于「通过」**（卡面 A2），别把两者并成 0 */
export const EXIT = { PASS: 0, MISMATCH: 1, UNVERIFIED: 2 };

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex').toUpperCase();
/** 三态 ⇒ 退出码。**单独导出**：让 `android-guard-selftest.mjs` 能直接断言「**未验 ≠ 通过**」，
 * 而不必去 spawn 一个进程（沿用 `guard-selftest.mjs` 的"引库调用"体例，不发明新自证方式）。
 * 表驱动（不写嵌套三元 —— ESLint `sonarjs/no-nested-conditional` 会报 error）。 */
const CODE_BY_STATUS = new Map([
  ['pass', EXIT.PASS],
  ['mismatch', EXIT.MISMATCH],
  ['unverified', EXIT.UNVERIFIED],
]);
export const exitCodeFor = (status) => (CODE_BY_STATUS.has(status) ? CODE_BY_STATUS.get(status) : EXIT.UNVERIFIED);
const side = (buf) => ({ bytes: buf.length, sha256: sha256(buf) });

/** 首个不同字节的下标；完全相同返回 -1，前缀相同则返回较短者的长度 */
function firstDiff(a, b) {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return i;
  return a.length === b.length ? -1 : n;
}

const isWatchedNative = (name) => name.startsWith('lib/') || name.startsWith('assets/ocr/');

function formatExtraItem(x) {
  return `${x.name} (${x.size} B)`;
}

function formatDriftItem(x) {
  return `${x.name} (${x.actual} B ≠ ${x.expected} B)`;
}

function formatWhitelistWhy(extra, missing, sizeChanged) {
  const parts = [];
  if (extra.length) parts.push('多出非白名单条目 ' + extra.map(formatExtraItem).join(', '));
  if (missing.length) parts.push('缺少冻结条目 ' + missing.join(', '));
  if (sizeChanged.length) parts.push('尺寸漂移 ' + sizeChanged.map(formatDriftItem).join(', '));
  return parts.join('；');
}

/** 卡 098 A4：校验包内 `lib/**` 与 `assets/ocr/**` 条目 + 每项 size 是否与冻结基线逐项一致 */
export function checkNativeWhitelist(entries, frozen = FROZEN_NATIVE_ENTRIES) {
  const actual = new Map(entries.filter((e) => isWatchedNative(e.name)).map((e) => [e.name, e.data.length]));
  const extra = [];
  const sizeChanged = [];
  for (const [name, size] of actual) {
    if (!Object.hasOwn(frozen, name)) extra.push({ name, size });
    else if (frozen[name] !== size) sizeChanged.push({ name, expected: frozen[name], actual: size });
  }
  const missing = Object.keys(frozen).filter((name) => !actual.has(name));
  const why = formatWhitelistWhy(extra, missing, sizeChanged);
  if (!why) return { ok: true, count: actual.size, extra, missing, sizeChanged };
  return { ok: false, count: actual.size, extra, missing, sizeChanged, why };
}

function checkBinaryGates(entries, apkBuf, opts) {
  const nativeCheck = checkNativeWhitelist(entries, opts.frozenNative || FROZEN_NATIVE_ENTRIES);
  if (!nativeCheck.ok) {
    return { ok: false, why: `包内二进制白名单失败：${nativeCheck.why}`, nativeCheck };
  }
  const maxBytes = opts.maxBytes ?? MAX_RELEASE_APK_BYTES;
  if (apkBuf.length > maxBytes) {
    return {
      ok: false,
      why: `APK 体积超出上限：${apkBuf.length} B > ${maxBytes} B（25 MB 兜底）`,
      nativeCheck,
    };
  }
  return { ok: true, nativeCheck };
}

/**
 * 三态检查 —— **不抛异常、不 `process.exit`**（便于被 `android-guard-selftest.mjs` 当库调用）。
 * @param {string} [apkPath] APK 文件路径（缺省/不存在 ⇒ `unverified`）
 * @param {{repoArtifact?:string, entry?:string, frozenNative?:Record<string,number>, maxBytes?:number}} [opts]
 * @returns {{status:'pass'|'mismatch'|'unverified', why?:string, repo?:object, apk?:object, entryName?:string, entrySide?:object, diffAt?:number, nativeCheck?:object}}
 */
export function checkApkArtifact(apkPath, opts = {}) {
  const repoPath = opts.repoArtifact || path.join(ROOT, 'index.html');
  const entryName = opts.entry || APK_ENTRY;
  if (!apkPath) return { status: 'unverified', why: '没有给出 APK 路径' };
  if (!fs.existsSync(apkPath)) return { status: 'unverified', why: `APK 不存在：${apkPath}` };
  const apkBuf = fs.readFileSync(apkPath);
  const apk = side(apkBuf);
  let entries;
  try {
    entries = readZip(apkBuf);
  } catch (e) {
    return { status: 'unverified', why: `APK 不是可解析的 ZIP（也许传错了文件）：${e.message}`, apk };
  }
  const repoBuf = fs.readFileSync(repoPath);
  const repo = side(repoBuf);
  const hit = entries.find((e) => e.name === entryName);
  // ⚠️ 「APK 里没有这个条目」= **验过了，且不同源**（不是"未验"）：这个 APK 根本没带 Web 产物
  if (!hit) return { status: 'mismatch', why: `APK 内没有 ${entryName}`, apk, repo, entryName, diffAt: -1 };
  const entrySide = side(hit.data);
  const diffAt = firstDiff(repoBuf, hit.data);
  if (diffAt !== -1) {
    return { status: 'mismatch', why: `${entryName} 与仓库 index.html 不同`, apk, repo, entryName, entrySide, diffAt };
  }
  const bin = checkBinaryGates(entries, apkBuf, opts);
  if (!bin.ok) {
    return { status: 'mismatch', why: bin.why, apk, repo, entryName, entrySide, nativeCheck: bin.nativeCheck };
  }
  return { status: 'pass', apk, repo, entryName, entrySide, nativeCheck: bin.nativeCheck };
}

const fmt = (n) => n.toLocaleString('en-US');
const show = (label, s) => `  ${label}：${fmt(s.bytes)} B / ${s.sha256}`;

function runCli() {
  const apkPath = process.argv[2];
  const r = checkApkArtifact(apkPath);
  if (r.status === 'unverified') {
    console.log(`[apk-artifact] 未验 —— ${r.why}`);
    console.log('  用法：node tools/apk-artifact-check.mjs <APK 路径>');
    console.log('  ⚠️ 退出码 2 ≠ 0：**没验过**不等于**验过了**（可跳过 = 会静默）');
    return exitCodeFor(r.status);
  }
  console.log(`[apk-artifact] APK 内条目：${r.entryName}`);
  console.log(show('APK 内产物  ', r.entrySide || { bytes: 0, sha256: '(缺)' }));
  console.log(show('仓库产物    ', r.repo));
  console.log(show('APK 文件本身', r.apk));
  if (r.status === 'pass') {
    console.log(
      `[apk-artifact] PASS —— 产物同源 · lib/** 与 assets/ocr/** 白名单冻结（${r.nativeCheck?.count ?? 0} 条）· 体积 ${fmt(r.apk.bytes)} B ≤ ${fmt(MAX_RELEASE_APK_BYTES)} B`
    );
    return exitCodeFor(r.status);
  }
  console.log(`[apk-artifact] FAIL —— ${r.why}`);
  if (r.diffAt >= 0) {
    console.log(`  首个不同字节：offset ${r.diffAt}`);
    console.log(`  尺寸：仓库 ${fmt(r.repo.bytes)} B / APK 内 ${fmt(r.entrySide.bytes)} B（差 ${r.entrySide.bytes - r.repo.bytes} B）`);
  }
  console.log('  ⇒ 多半是改了 src/ 之后忘了 `npm run build` → `npx cap sync android` → 重出 APK');
  return exitCodeFor(r.status);
}

const invokedDirectly = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (invokedDirectly) process.exit(runCli());
