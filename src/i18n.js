import { en } from './en.js';

export let locale = 'zh-CN';

export function negotiate(languages) {
  for (const tag of languages) {
    const language = tag.toLowerCase().split('-')[0];
    if (language === 'en') return 'en';
    if (language === 'zh') break;
  }
  return 'zh-CN';
}

const numbers = { en: new Intl.NumberFormat('en'), 'zh-CN': new Intl.NumberFormat('zh-CN', { useGrouping: false }) };
const plurals = new Intl.PluralRules('en');

// 中文原句就是缺译时的兜底。只替换模板中的变量，文件名中的花括号按原样保留。
export function t(source, args = {}, lang = locale) {
  const entry = lang === 'en' && Object.hasOwn(en, source) ? en[source] : source;
  const pattern = typeof entry === 'string' ? entry : entry[plurals.select(args.count)];
  if (!Object.keys(args).length) return pattern || source;
  return (pattern || source).replace(/\{(\w+)\}/g, (_, key) => {
    const value = args[key];
    return typeof value === 'number' ? numbers[lang].format(value) : value;
  });
}

export function setLocale(value) {
  locale = value;
}

// 异步动作完成和切换语言时都用当时的语言渲染。
export function msg(source, args) {
  return () => t(source, args);
}

export function label(message) {
  return typeof message === 'function' ? message() : t(message);
}
