/* OCR 引擎和语言包按需从同源加载，不计入冷启动。SW 从 v4 起缓存，首次下载后可离线用。 */
import BLINE from './bline.js';
import { setStatus } from './ui/index.js';

/* OCR 参数（v0.1.6，2026-09-15）
 * Tesseract 命令行默认用 PSM 3（AUTO），tesseract.js 默认用 PSM 6，把整页当作一个文本块。
 * 这里显式指定 PSM 3。
 * 真机 4 张样张对比：默认 6 在图旁正文和 90° 旋转页上分别整段、整页乱码，旋转页全是拉丁字符。
 * PSM 4 在旋转页上只剩 4–7 字符。PSM 3 在 4 张样张中均不是最差，也是旋转页唯一可读的配置。
 *
 * 长边超过 1500px 才等比缩到 1500px，只缩不放。12.6MP 真机照片缩小后，
 * 探针命中从 2/5 提到 5/5，耗时降了 30–60%。再缩到约 1024px，识别效果反而变差。 */
const OCR_PSM = '3';
const MAX_OCR_EDGE = 1500;

let ocrAssetsChecked = false;
export async function ocrAssetsWarm() {
  // 没有 SW 接管时跳过缓存检查，不提示下载量。
  if (!('serviceWorker' in navigator) || !navigator.serviceWorker.controller) return true;
  // 打不开的缓存跳过。同一缓存里有任一版 core 和两个语言包才算就绪。
  const keys = await caches.keys().catch(() => []);
  for (const key of keys) {
    const c = await caches.open(key).catch(() => null);
    if (!c) continue;
    const core = (await c.match('./vendor/tesseract-core-simd-lstm.wasm.js').catch(() => null)) ||
      (await c.match('./vendor/tesseract-core-lstm.wasm.js').catch(() => null));
    const eng = await c.match('./langs/eng.traineddata').catch(() => null);
    const chi = await c.match('./langs/chi_sim.traineddata').catch(() => null);
    if (core && eng && chi) return true;
  }
  return false;
}

// 并发请求共用一次初始化。失败后清空 Promise，下次可重试。
let ocrWorkerPromise = null;
export function getOcrWorker() {
  // file:// 下 worker/WASM 加载受限。提示用 localhost，避免写入可请求的外域 URL。
  if (location.protocol === 'file:') {
    throw new Error('file:// 直接打开时 OCR 不可用（本地 worker/WASM 加载受限）——请改用本地 HTTP 服务（localhost 端口，如 npx serve）打开本站后再用 OCR；TXT/HTML/DOCX/XLSX/PDF 文本层等其余格式不受影响');
  }
  if (!ocrWorkerPromise) {
    ocrWorkerPromise = (async () => {
      const T = window.Tesseract;
      if (!T) throw new Error('tesseract.js 未加载');
      if (!ocrAssetsChecked) {
        ocrAssetsChecked = true;
        if (!(await ocrAssetsWarm())) setStatus('首次 OCR 需下载约 12 MB（此后离线可用）——正在准备…');
      }
      // Blob worker 里用同源绝对地址加载 core。
      const corePath = new URL('./vendor/', location.href).href;
      const worker = await T.createWorker(['eng', 'chi_sim'], 1, {
        workerPath: await BLINE.tessWorkerUrl(),
        corePath: corePath,
        langPath: './langs/',
        gzip: false,
        workerBlobURL: false,
      });
      await worker.setParameters({ tessedit_pageseg_mode: OCR_PSM });
      return worker;
    })().catch((e) => { ocrWorkerPromise = null; throw e; });
  }
  return ocrWorkerPromise;
}

/* 解码或导出拿不到结果时，仍用原图。 */
export async function prepareOcrImage(blob) {
  const bmp = await createImageBitmap(blob).catch(() => null);
  if (!bmp) return blob;
  const long = Math.max(bmp.width, bmp.height);
  if (long <= MAX_OCR_EDGE) {
    if (bmp.close) bmp.close();
    return blob; // 只缩不放
  }
  const k = MAX_OCR_EDGE / long;
  const w = Math.max(1, Math.round(bmp.width * k));
  const h = Math.max(1, Math.round(bmp.height * k));
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, w, h);
  if (bmp.close) bmp.close();
  const out = await new Promise((res) => cv.toBlob(res, 'image/png')).catch(() => null);
  return out || blob;
}

/* v0.1.7：对逆时针转了 90° 的乱码样图再顺时针转 90°，实测 CJK 7 → 118。解码或导出无结果时沿用原图。 */
export async function rotateImage90(blob) {
  const bmp = await createImageBitmap(blob).catch(() => null);
  if (!bmp) return blob;
  const cv = document.createElement('canvas');
  cv.width = bmp.height;
  cv.height = bmp.width;
  const ctx = cv.getContext('2d');
  ctx.translate(cv.width / 2, cv.height / 2);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
  if (bmp.close) bmp.close();
  const out = await new Promise((res) => cv.toBlob(res, 'image/png')).catch(() => null);
  return out || blob;
}
