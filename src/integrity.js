// 网页内嵌能力和大小上限独立。超过大小上限只改变打包方式。
const WEB_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
  'image/bmp',
  'image/svg+xml',
  'image/avif',
]);
const NON_EMBED_EXT_RE = /\.(?:wmf|emf|tiff?|eps|pict|pct)$/i;
export function isEmbeddableAsset(asset) {
  if (!asset || !asset.blob) return false;
  const type = String(asset.type || asset.blob.type || '').toLowerCase().split(';')[0].trim();
  if (!WEB_IMAGE_MIMES.has(type)) return false;
  return !NON_EMBED_EXT_RE.test(String(asset.name || ''));
}

export function integrityOf(issues = []) {
  return { status: issues.length ? 'partial' : 'complete', issues };
}

export function unsupportedImages(assets) {
  const counts = new Map();
  for (const asset of assets) {
    if (isEmbeddableAsset(asset)) continue;
    const format = (asset.name.split('.').pop() || '未知').toUpperCase();
    counts.set(format, (counts.get(format) || 0) + 1);
  }
  return Array.from(counts, ([format, count]) => ({
    code: 'image.unsupported', count, format,
    message: count + ' 张 ' + format + ' 图片无法在常见预览器中呈现，原图已保留为附件，可在 zip 中取出',
  }));
}

// 只将 mammoth 明确报告的内容丢失计入降级。忽略未知标签不一定丢失正文。
export function mammothIssueCode(message) {
  if (message.startsWith('A w:sym element with an unsupported character was ignored')) return 'docx.symbol';
  if (message === 'Could not find image file for a:blip element' ||
      message === 'A v:imagedata element without a relationship ID was ignored') return 'image.missing';
  return null;
}
