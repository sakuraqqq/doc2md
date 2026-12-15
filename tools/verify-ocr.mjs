// 离线 OCR 自验（DD-10，npm run verify:ocr），直接在 Node 里运行。
// 解压 vendor/tessdata 的 eng 和 chi_sim（4.0.0_best_int），样例只用 eng 识别。
// tests/data/sample.png 由 Arial 渲染，HELLO、DOC2MD、2026 都要命中。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { createWorker } from 'tesseract.js';

// Windows 安全路径：new URL(import.meta.url).pathname 在 Windows 会得 /C:/…（编码路径），必须 fileURLToPath
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 准备 .traineddata（解压 .gz 到临时目录；engine=1 LSTM 用 best_int 量化模型）
const langDir = path.join(ROOT, '.tmp', 'ocr-lang');
fs.mkdirSync(langDir, { recursive: true });
fs.writeFileSync(
  path.join(langDir, 'eng.traineddata'),
  gunzipSync(fs.readFileSync(path.join(ROOT, 'vendor', 'tessdata', 'eng.traineddata.gz')))
);
fs.writeFileSync(
  path.join(langDir, 'chi_sim.traineddata'),
  gunzipSync(fs.readFileSync(path.join(ROOT, 'vendor', 'tessdata', 'chi_sim.traineddata.gz')))
);

const t0 = Date.now();
const worker = await createWorker('eng', 1, { langPath: langDir, gzip: false });
console.log('[verify-ocr] worker 就绪', Date.now() - t0, 'ms');
const { data } = await worker.recognize(fs.readFileSync(path.join(ROOT, 'tests', 'data', 'sample.png')));
await worker.terminate();

const text = (data.text || '').trim();
console.log('[verify-ocr] 输出:', JSON.stringify(text));
console.log('[verify-ocr] confidence:', data.confidence);
const hits = ['HELLO', 'DOC2MD', '2026'].map((t) => [t, text.includes(t)]);
console.log('[verify-ocr] 令牌命中:', hits);
const allHit = hits.every(([, ok]) => ok);
// 收尾卫生：tesseract.js node 版会把解压的 .traineddata 缓存写进 process.cwd()（即使 langPath 在 .tmp）——
// 清理根目录可能出现的缓存文件，避免污染仓库工作树（已实测复现 eng.traineddata）。
for (const f of ['eng.traineddata', 'chi_sim.traineddata']) {
  const p = path.join(ROOT, f);
  if (fs.existsSync(p)) fs.rmSync(p, { force: true });
}
if (!allHit) {
  console.error('[verify-ocr] FAIL: 存在未命中令牌');
  process.exit(1);
}
console.log('[verify-ocr] PASS: 全部令牌命中（HELLO/DOC2MD/2026）');
