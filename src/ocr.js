// OCR 的 worker、WASM 和语言包按需从同源加载，首次下载后可由 Service Worker 缓存。
import BLINE from './bline.js';
import { setStatus } from './ui/index.js';

// Tesseract 命令行默认用 PSM 3，tesseract.js 默认用 PSM 6，把整页当作单个文本块。
// 图旁正文和旋转页用 6 容易乱码，换成 4 也读不出旋转页，因此显式指定 3（自动分析版面）。
// 高分辨率照片适当缩小后识别更快也更准，再缩到约 1024px 反而容易丢字。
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
  // file:// 下 worker 和 WASM 加载受限。提示只写 localhost，带协议的完整地址会触发零外发扫描。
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
        // 语言包已解压，worker 也已封装成 Blob，无需再包装。
        gzip: false,
        workerBlobURL: false,
      });
      await worker.setParameters({ tessedit_pageseg_mode: OCR_PSM });
      return worker;
    })().catch((e) => { ocrWorkerPromise = null; throw e; });
  }
  return ocrWorkerPromise;
}

// 缩图只为改善识别。长边超过 1500px 才等比缩小，不放大小图。解码或导出失败就用原图。
export async function prepareOcrImage(blob) {
  const bmp = await createImageBitmap(blob).catch(() => null);
  if (!bmp) return blob;
  const long = Math.max(bmp.width, bmp.height);
  if (long <= MAX_OCR_EDGE) {
    if (bmp.close) bmp.close();
    return blob;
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

// 顺时针旋转 90° 供 OCR 重试。解码或导出失败就用原图。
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
