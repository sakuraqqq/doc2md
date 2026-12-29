import { reports } from '../en.js';
import { locale, t } from '../i18n.js';

// Worker 的元数据和 Markdown 截断声明共用中文原句。只在显示时匹配完整消息，
// 捕获的工作表名作为参数传入，不查字典，也不改写导出内容。
function compile(source) {
  const pattern = source.split(/(\{\w+\})/).map((part, index) => {
    if (index % 2 === 0) return part.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
    const key = part.slice(1, -1);
    return '(?<' + key + '>' + (['sheet', 'names', 'format'].includes(key) ? '.*' : '\\d+') + ')';
  }).join('');
  return { source, regex: new RegExp('^' + pattern + '$', 's') };
}

const templates = Object.keys(reports).map(compile);

function formatted(text) {
  for (const { source, regex } of templates) {
    const match = regex.exec(text);
    if (!match) continue;
    const args = match.groups;
    for (const key of Object.keys(args)) {
      if (!['sheet', 'names', 'format'].includes(key)) args[key] = Number(args[key]);
    }
    return t(source, args);
  }
  return t(text);
}

function detail(text) {
  const byo = /^BYO 失败（(.+?)）(?: → 已回退至本地 Tesseract|，本地 Tesseract 回退也失败：(.+))$/s.exec(text);
  if (byo) {
    const reason = t(byo[1]);
    if (byo[2]) return t('BYO 失败（{reason}），本地 Tesseract 回退也失败：{local}', { reason, local: formatted(byo[2]) });
    return t('BYO 失败（{reason}） → 已回退至本地 Tesseract', { reason });
  }
  if (text.startsWith('老版 Office')) return text.split(/(?=（已)/).map(value => t(value)).join(' ');
  return formatted(text);
}

export function reportText(text) {
  if (locale !== 'en') return text;
  const match = /^(转换失败|读取文件失败)：(.*)$/s.exec(text);
  return match ? t(match[1] + '：{reason}', { reason: detail(match[2]) }) : detail(text);
}
