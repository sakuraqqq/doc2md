// 区间读取仅供独占线程使用。头部不一致或条目越界时把整个包交回原读取器。
async function locate(file, entry) {
  const offset = entry.localOff;
  const local = new DataView(await file.slice(offset, offset + 30).arrayBuffer());
  const start = offset + 30 + local.getUint16(26, true) + local.getUint16(28, true);
  if (local.getUint32(0, true) !== 0x04034b50 || start + entry.compSize > file.size ||
      local.getUint16(8, true) !== entry.method) throw new Error('ZIP 条目无效');
  return file.slice(start, start + entry.compSize);
}

export function openOfficeFile({ file, entries }) {
  const parts = new Map(entries.map(e => [e.name, e]));
  if (parts.size !== entries.length) throw new Error('ZIP 条目重名');
  return {
    parts,
    size: file.size,
    async part(name) {
      const meta = parts.get(name);
      if (!meta) return null;
      const blob = await locate(file, meta);
      return { blob, meta };
    },
  };
}
