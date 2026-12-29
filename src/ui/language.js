import { label, locale, negotiate, setLocale } from '../i18n.js';
import { isAndroidRuntime, nativePluginObject } from './native.js';

const key = 'doc2md-language';
const choices = ['system', 'zh-CN', 'en'];
const bindings = new WeakMap();

// 只登记界面拥有的节点。文档正文、搜索词、文件名和密钥永远不作为翻译输入。
export function bind(node, source) {
  node.nodeValue = label(source);
  bindings.set(node, source);
}

export function setText(el, source) {
  el.textContent = '';
  if (source) bind(el.appendChild(document.createTextNode('')), source);
}

export function setLabel(el, name, source) {
  el.setAttribute(name, label(source));
  bindings.set(el.getAttributeNode(name), source);
}

function templateBindings() {
  const walker = document.createTreeWalker(document, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement.matches('script,style,h1')) continue;
    const text = node.data.trim();
    if (/\p{Script=Han}/u.test(text)) bind(node, text);
  }
  for (const el of document.querySelectorAll('[title],[aria-label],[placeholder],meta[name="description"]')) {
    for (const attr of el.attributes) {
      if (/\p{Script=Han}/u.test(attr.value)) bind(attr, attr.value);
    }
  }
}

function repaint() {
  document.documentElement.lang = locale;
  const walker = document.createTreeWalker(document, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (bindings.has(node)) node.nodeValue = label(bindings.get(node));
    if (node.attributes) {
      for (const attr of node.attributes) if (bindings.has(attr)) attr.value = label(bindings.get(attr));
    }
  }
  document.dispatchEvent(new Event('localechange'));
}

function webChoice() {
  try { return localStorage.getItem(key); } catch { return null; }
}

function webLanguage(apply, report) {
  let choice = webChoice();
  const refresh = () => apply({ choice, languages: navigator.languages || [navigator.language] });
  window.addEventListener('languagechange', refresh);
  window.addEventListener('storage', event => {
    if (event.key && event.key !== key) return;
    choice = webChoice();
    refresh();
  });
  refresh();
  return value => {
    choice = value;
    try { localStorage.setItem(key, choice); }
    catch { report('语言未保存，请重试', true); }
    refresh();
  };
}

function androidLanguage(apply, report) {
  const plugin = nativePluginObject();
  let generation = 0;
  async function refresh() {
    const id = ++generation;
    if (!plugin?.getLanguage) return;
    try {
      const result = await plugin.getLanguage();
      if (id === generation) apply(result);
    } catch {
      if (id === generation) report('无法读取应用语言，请重试', true);
    }
  }
  if (plugin?.getLanguage) {
    plugin.addListener?.('languageChanged', refresh);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
    refresh();
  }
  // 同一队列提交快速连点。配置事件只触发回读，不把旧值再写回系统。
  let pending = Promise.resolve();
  return choice => {
    generation++;
    pending = pending.then(() => plugin.setLanguage({ choice }))
      .catch(() => report('语言未保存，请重试', true))
      .then(refresh);
  };
}

export function initLanguage(report) {
  templateBindings();
  const buttons = document.querySelectorAll('[data-language]');
  function apply({ choice, languages }) {
    const current = choices.includes(choice) ? choice : 'system';
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.language === current));
    const next = current === 'system' ? negotiate(languages) : current;
    if (next === locale) return;
    setLocale(next);
    repaint();
  }
  const select = isAndroidRuntime() ? androidLanguage(apply, report) : webLanguage(apply, report);
  for (const b of buttons) b.addEventListener('click', () => select(b.dataset.language));
}
