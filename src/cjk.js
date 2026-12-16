// 只清理 OCR 插入的行内空格，保留 PDF 文本层排版和换行。
// 汉字与数字之间的空格可以合并，中英混排和相邻数字之间的空格要保留。
export const CJK_CLASS = '\\u3040-\\u30ff\\u3400-\\u4dbf\\u4e00-\\u9fff\\uac00-\\ud7af';
// 字符类中的方括号必须转义。漏掉右括号的转义曾让汉字间空格的匹配失效。
export const CJK_PUNCT_CLASS = '，。、；：！？（）《》「」『』【】〈〉·—…～\\(\\)\\[\\]\\{\\}%+';
const SPACE = '[ \\t\\u3000]+';
// 用前瞻保留右侧字符，这样「人 工 智能」中的两处空格能一次删完。
const CJK_OCR_SPACE_RE = new RegExp(
  `([${CJK_CLASS}])${SPACE}(?=[${CJK_CLASS}${CJK_PUNCT_CLASS}0-9])|` +
    `([${CJK_PUNCT_CLASS}])${SPACE}(?=[${CJK_CLASS}${CJK_PUNCT_CLASS}])|` +
    `([0-9])${SPACE}(?=[${CJK_CLASS}])`,
  'g'
);

export function collapseCjkSpaces(text) {
  return String(text == null ? '' : text).replace(CJK_OCR_SPACE_RE, '$1$2$3');
}
