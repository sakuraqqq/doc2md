/* tools/build.mjs —— doc2md 正式构建（防屎山；2026-09-06 重写：修复产物与源码脱节）
 *
 * 流程：esbuild bundle src/app.js（IIFE，无压缩、确定性输出）→ 读 src/template.html
 * （head/样式/body DOM/vendor <script src> 标记/fflate 内联/静态文案 + <!-- __APP_BUNDLE__ --> 标记）
 * → 注入打包产物 → 写 index.html。
 *
 * 契约：
 *  - 产物 = 行为等价（src/ 为唯一源码真相；index.html 为构建产物，禁止手改——改代码只改 src/）。
 *  - 幂等：同输入重跑产物字节一致（esbuild 输出确定性；模板/标记替换确定性）。
 *  - 零外发：esbuild 纯本地编译；index.html 不新增任何外域依赖（vendor/langs/SW/PWA 资源零变化）。
 *  - 失败即退出非 0（CI 可检测）；构建前后可 `git diff index.html` 检验幂等。
 */
import { build } from 'esbuild';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MARKER = '<!-- __APP_BUNDLE__ -->';

const comparablePath = (p) => process.platform === 'win32' ? p.toLowerCase() : p;

function resolveOutputDir(dir) {
  const requested = path.resolve(dir);
  let ancestor = requested;
  while (!fs.lstatSync(ancestor, { throwIfNoEntry: false })) ancestor = path.dirname(ancestor);

  // 先解析现有父目录，避免经由目录链接把尚不存在的目标建进仓库。
  const realAncestor = fs.realpathSync.native(ancestor);
  const output = path.resolve(realAncestor, path.relative(ancestor, requested));
  const realRoot = fs.realpathSync.native(ROOT);
  const relative = path.relative(comparablePath(realRoot), comparablePath(output));
  if (!relative || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`))) {
    throw new Error('[build] --out 必须位于仓库外：' + dir);
  }
  if (!fs.statSync(realAncestor).isDirectory()) throw new Error('[build] --out 目标不是目录：' + dir);
  return output;
}

function parseOutputDir([flag, dir, ...extra]) {
  if (flag === undefined) return null;
  if (flag !== '--out' || !dir?.trim() || dir.startsWith('--') || extra.length) {
    throw new Error('用法：node tools/build.mjs [--out <dir>]');
  }
  return resolveOutputDir(dir);
}

const outputDir = parseOutputDir(process.argv.slice(2));

const options = {
  absWorkingDir: ROOT,
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['es2020'],
  banner: { js: '"use strict";' },
  write: false,
  logLevel: 'silent',
};
// Blob 脚本与页面一起更新，旧的离线缓存不会拼出两版消息协议。
const worker = await build({
  ...options,
  entryPoints: ['src/office-worker.js'],
  minify: true,
});
const result = await build({
  ...options,
  entryPoints: ['src/app.js'],
  define: { __OFFICE_WORKER__: JSON.stringify(worker.outputFiles[0].text) },
});
const bundleJs = result.outputFiles[0].text;
if (!bundleJs.includes('"use strict";')) {
  throw new Error('bundle 缺少 "use strict" 头部——构建自检失败');
}

const template = fs.readFileSync(path.join(ROOT, 'src', 'template.html'), 'utf8');
if (!template.includes(MARKER)) throw new Error('src/template.html 缺少构建标记 ' + MARKER);
if (template.split(MARKER).length !== 2) throw new Error('构建标记必须唯一出现（防注入错位）');

// 注意：replace 必须用**函数形式**的替换器——字符串 replacement 会展开 $ 模板
// （bundle 中的 "$$" 会被折叠成 "$"，导致产物与源码脱节，2026-09-06 排查定位）
const html = template.replace(MARKER, () => '<script>\n' + bundleJs + '\n</script>');
if (outputDir) {
  fs.mkdirSync(outputDir, { recursive: true });
  const output = path.join(outputDir, 'index.html');
  const existing = fs.lstatSync(output, { throwIfNoEntry: false });
  if (existing && (!existing.isFile() || existing.nlink !== 1)) {
    throw new Error('[build] --out 的 index.html 不是独立的普通文件：' + output);
  }
  fs.writeFileSync(output, html, 'utf8');
  console.log('[build] ok — isolated index.html ' + html.length + ' chars');
  process.exit(0);
}

fs.writeFileSync(path.join(ROOT, 'index.html'), html, 'utf8');

/* 2026-10-10：Capacitor 打包的是 www/。以前只更新仓根，v0.1.11 的 APK 里装的还是 v0.1.10。
 * 实测仓根 144,738 B，www/ 141,958 B，差 2,780 B。www/ 不入库，Git 也看不出它落后了。
 * 除了 index.html，还要同步 vendor/（解析库约 16 MB）、langs/ 等交付文件。
 * 首次约 24 MB，之后只复制大小或内容不同的文件。多余的顶层项只提示，保留原文件。 */
const WWW = path.join(ROOT, 'www');
const DELIVERY = ['index.html', 'manifest.json', 'sw.js', 'vendor', 'langs', 'icons'];
const sameFile = (a, b) => {
  if (!fs.existsSync(b)) return false;
  const sa = fs.statSync(a);
  const sb = fs.statSync(b);
  return sa.size === sb.size && fs.readFileSync(a).equals(fs.readFileSync(b));
};

let copied = 0;
let kept = 0;
function syncEntry(src, dst) {
  const st = fs.statSync(src);
  if (st.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const name of fs.readdirSync(src)) syncEntry(path.join(src, name), path.join(dst, name));
    return;
  }
  if (sameFile(src, dst)) {
    kept += 1;
    return;
  }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  copied += 1;
}
fs.mkdirSync(WWW, { recursive: true });
for (const entry of DELIVERY) {
  const src = path.join(ROOT, entry);
  if (!fs.existsSync(src)) throw new Error('[build] 交付面缺项（应在仓根）：' + entry);
  syncEntry(src, path.join(WWW, entry));
}

/* 「未来一定会忘，所以要写对应的门禁守卫」。写完后从磁盘读回两份 index.html 比 SHA256。
 * 只看内存里的 html 发现不了漏同步。 */
const sha256 = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const shaRoot = sha256(path.join(ROOT, 'index.html'));
const shaWww = sha256(path.join(WWW, 'index.html'));
if (shaRoot !== shaWww) {
  console.error('[build] ✗ 产物不同源 —— 仓根 index.html 与 www/index.html 不相等：');
  console.error('        仓根：' + shaRoot);
  console.error('        www/：' + shaWww);
  console.error('        ⇒ 多半是 www/ 被手工改过，或本文件的 www 同步段被跳过（卡 052 · A8-①(ii) 的负例形态）');
  process.exit(1);
}

const stale = fs.readdirSync(WWW).filter((n) => !DELIVERY.includes(n));
if (stale.length) {
  console.warn('[build] 提示：www/ 里有交付面之外的残留顶层项（未自动删除）：' + stale.join(' / '));
}

console.log('[build] ok — index.html ' + html.length + ' chars（bundle ' + bundleJs.length + ' chars）');
console.log('[build] www/ 同源 ✓ ' + shaRoot.slice(0, 12) + '… · 拷贝 ' + copied + ' 件 / 复用 ' + kept + ' 件');
