/** 非空行集合 → GFM 表格。首行作表头，单元格转义由各转换器负责。 */
export function gfmTable(rows, formatCell) {
  const width = Math.max(1, ...rows.map((row) => row.length));
  const lines = rows.map((row) => {
    const cells = formatCell ? row.map(formatCell) : row;
    // 只补行尾分隔符，避免为整张表分配矩形副本。空行的 join 已表示一个空列。
    const missing = width - Math.max(1, cells.length);
    return '| ' + cells.join(' | ') + ' | '.repeat(missing) + ' |';
  });
  const separator = rows[0].map(() => '---');
  while (separator.length < width) separator.push('---');
  lines.splice(1, 0, '| ' + separator.join(' | ') + ' |');
  return lines.join('\n');
}
