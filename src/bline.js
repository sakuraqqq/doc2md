// 按需加载同源 worker。Tesseract 还在 worker 内限制 importScripts，防止引擎回退到外域加载。
const BLINE = (() => {
  const fetchTxt = (p) => fetch(p).then((r) => {
    if (!r.ok) throw new Error('资源加载失败 ' + p + ' (HTTP ' + r.status + ')');
    return r.text();
  });
  let pdfWorkerUrl = null;
  let tessWorkerUrl = null;
  return {
    // pdf.js 使用同源脚本，file:// 下可回退到主线程执行。
    pdfWorkerUrl() {
      if (!pdfWorkerUrl) pdfWorkerUrl = './vendor/pdfjs.pdf.worker.min.js';
      return pdfWorkerUrl;
    },
    // 从同源 vendor 目录 fetch 脚本，连同加载检查一起包装成 Blob。
    // 只拒绝外域 URL，同源和相对路径仍交给原始 importScripts。
    async tessWorkerUrl() {
      if (tessWorkerUrl) return tessWorkerUrl;
      const patch = [
        'var __B_I = self.importScripts.bind(self);',
        'self.importScripts = function (u) {',
        '  var url = String(u || "");',
        '  if (/^(https?:)?\\/\\//.test(url)) {',
        '    var o = new URL(url, self.location.href);',
        '    if (o.origin !== self.location.origin) throw new Error("零外发红线：拒绝加载外域资源 " + url);',
        '  }',
        '  return __B_I(url);',
        '};',
      ].join('\n');
      tessWorkerUrl = URL.createObjectURL(new Blob([patch + '\n' + await fetchTxt('./vendor/tesseract.worker.min.js')], { type: 'text/javascript' }));
      return tessWorkerUrl;
    },
  };
})();

export default BLINE;
