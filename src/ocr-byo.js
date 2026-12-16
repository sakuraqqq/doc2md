/* 单独导入的图片才可使用 BYO。配置只存当前来源，默认不写入任何键。 */
import { isAndroidRuntime } from './ui/native.js';
import { sniff } from './sniff.js';

const STORAGE = 'doc2md-byo';
const TIMEOUT_MS = 10 * 60 * 1000; // 自建视觉模型冷启动可能需要数分钟
const pending = new Set();
let config = null;
let lastTrigger = null;

// 预设只填充配置，不发起请求。拆开地址各部分，避免静态检查把预设误判为外发。
export const BYO_PRESETS = Object.freeze([
  { id: 'custom', label: '自定义', scheme: '', host: '', path: '', model: '' },
  { id: 'deepseek', label: 'DeepSeek', scheme: 'https', host: 'api.deepseek.com', path: '', model: 'deepseek-flash' },
  { id: 'qwen', label: '通义千问', scheme: 'https', host: 'dashscope.aliyuncs.com', path: '/compatible-mode/v1', model: 'qwen-vl-plus' },
  { id: 'zhipu', label: '智谱', scheme: 'https', host: 'open.bigmodel.cn', path: '/api/paas/v4', model: 'glm-4v-flash' },
  { id: 'openai', label: 'OpenAI', scheme: 'https', host: 'api.openai.com', path: '/v1', model: 'gpt-4o-mini' },
  { id: 'openrouter', label: 'OpenRouter', scheme: 'https', host: 'openrouter.ai', path: '/api/v1', model: 'openai/gpt-4o-mini' },
  { id: 'ollama', label: '本地 Ollama', scheme: 'http', host: '127.0.0.1:11434', path: '/v1', model: 'llava' },
]);

function presetBaseUrl(preset) {
  return preset && preset.scheme ? preset.scheme + '://' + preset.host + (preset.path || '') : '';
}

function matchPresetByBase(cfg) {
  if (!cfg) return null;
  const ep = byoEndpoint(cfg.base);
  return BYO_PRESETS.find(p => p.id !== 'custom' && byoEndpoint(presetBaseUrl(p)) === ep) || null;
}

function matchPresetId(cfg) {
  const hit = matchPresetByBase(cfg);
  return hit && hit.model === cfg.model ? hit.id : 'custom';
}

function activeModelLabel(cfg) {
  const hit = matchPresetByBase(cfg);
  if (hit) return hit.label + ' · ' + cfg.model;
  try {
    return new URL(byoEndpoint(cfg.base)).host + ' · ' + cfg.model;
  } catch {
    return cfg.model;
  }
}

function setPresetMenuOpen(open, restoreFocus = false) {
  const btn = el('byoPreset');
  const menu = el('byoPresetMenu');
  if (!btn || !menu) return;
  menu.hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
  if (!open && restoreFocus) btn.focus();
}

function syncPresetUi(id) {
  const btn = el('byoPreset');
  const label = el('byoPresetLabel');
  const menu = el('byoPresetMenu');
  const preset = BYO_PRESETS.find(p => p.id === id) || BYO_PRESETS[0];
  if (btn) btn.dataset.value = preset.id;
  if (label) label.textContent = preset.label;
  if (!menu) return;
  for (const opt of menu.querySelectorAll('[role="option"]')) {
    opt.setAttribute('aria-selected', String(opt.dataset.preset === preset.id));
  }
}

// 明文 HTTP 只允许回环、私网、运营商共享地址和链路本地地址，其他主机须用 HTTPS。
function localAddress(host) {
  if (host.startsWith('[')) return host === '[::1]' || /^\[(?:fe[89ab]|f[cd][\da-f])[\da-f]:/.test(host);
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(host)) return false;
  return localV4(host);
}

function localV4(host) {
  const [a, b] = host.split('.').map(Number);
  if (a === 10 || a === 127) return true;
  if (a === 172) return b >= 16 && b <= 31;
  if (a === 100) return b >= 64 && b <= 127;
  return (a === 192 && b === 168) || (a === 169 && b === 254);
}

// URL 会把整数、十六进制等写法改写成点分地址，须对照原始主机。
// 拒绝带用户信息、百分号编码或 IPv4 映射的 IPv6 地址，避免同一地址有多种解释。
function validAuthority(authority, host) {
  if (!authority || /[@%]/.test(authority)) return false;
  if (host.startsWith('[')) return !host.startsWith('[::ffff:') && !authority.includes('.');
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(host)) return true;
  return authority.split(':')[0] === host;
}

export function byoEndpoint(base) {
  if (typeof base !== 'string' || !/^https?:\/\//i.test(base) || /[\s\\?#]/.test(base)) return null;
  try {
    const url = new URL(base);
    if (!validAuthority(base.split('/')[2], url.hostname)) return null;
    if (url.protocol === 'http:' && !localAddress(url.hostname)) return null;
    if (!url.pathname.endsWith('/')) url.pathname += '/';
    return new URL('chat/completions', url).href;
  } catch {
    return null;
  }
}

function readConfig() {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE));
    if (!byoEndpoint(value?.base) || typeof value.model !== 'string' || !value.model.trim()) return null;
    if (typeof value.key !== 'string' || /[\r\n]/.test(value.key)) return null;
    return { base: value.base, key: value.key, model: value.model, enabled: value.enabled === true };
  } catch {
    return null;
  }
}

const el = id => document.getElementById(id);

function keyHint(key) {
  if (!key) return '可选，按端点要求填写';
  return '••••' + (key.length > 4 ? key.slice(-4) : '');
}

function byoSummaryText(cfg) {
  if (!cfg) return '接入 DeepSeek 等 AI 接口，识图更精准；默认本地离线识别';
  const label = activeModelLabel(cfg);
  return cfg.enabled ? '已开启 · ' + label + '（逐张确认）' : '已配置（' + label + '）· 当前使用本地离线识别';
}

function setPanelOpen(open, triggerEl, focusBase = false) {
  const panel = el('byoPanel');
  const btn = el('byoConfigBtn');
  const sw = el('byoSwitch');
  if (!open) setPresetMenuOpen(false);
  panel.hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
  btn.textContent = open ? '收起' : '配置';
  sw.setAttribute('aria-expanded', String(open));
  if (open) {
    lastTrigger = triggerEl || btn;
    if (focusBase) el('byoBase').focus();
    return;
  }
  const back = triggerEl || lastTrigger;
  if (back && typeof back.focus === 'function') back.focus();
}

function showConfig(message) {
  const on = Boolean(config?.enabled);
  el('byoBase').value = config?.base || '';
  el('byoModel').value = config?.model || '';
  el('byoKey').value = '';
  el('byoKey').placeholder = keyHint(config?.key);
  syncPresetUi(matchPresetId(config));
  el('byoSwitch').setAttribute('aria-checked', String(on));
  el('byoStatus').textContent = message;
  el('byoSummary').textContent = byoSummaryText(config);
  showPrivacy(on);
}

function showPrivacy(on) {
  el('privacyText').textContent = on ? '确认后将原图发往自选端点，其他转换在本机完成' : '全部在本机完成，不上传文件';
  el('privacyValue').textContent = on ? '逐图确认' : '零外发';
  for (const foot of document.querySelectorAll('.picker-foot, #resultsFoot')) {
    foot.lastChild.textContent = (on ? '图片 BYO 逐张确认' : '本地处理') + ' · 单文件最大 50 MB';
  }
  document.body.classList.toggle('byo-enabled', on);
}

function applyConfig(next, message) {
  for (const controller of pending) controller.abort();
  config = next;
  showConfig(message);
}

function persist(next, message) {
  try {
    if (next) localStorage.setItem(STORAGE, JSON.stringify(next));
    else localStorage.removeItem(STORAGE);
    applyConfig(readConfig(), message);
  } catch {
    // 即使存储不可写，关闭也必须在当前页面生效。
    if (!next?.enabled) applyConfig(null, '');
    el('byoStatus').textContent = '本地存储不可用，修改未保存。';
    setPanelOpen(true, el('byoConfigBtn'));
  }
}

function selectPreset(id) {
  syncPresetUi(id);
  setPresetMenuOpen(false, true);
  if (id === 'custom') return;
  const preset = BYO_PRESETS.find(p => p.id === id);
  if (!preset) return;
  el('byoBase').value = presetBaseUrl(preset);
  el('byoModel').value = preset.model;
  el('byoStatus').textContent = '已填入 ' + preset.label + ' 预设（仅本地填充，需点击保存配置）。';
}

function saveConfig() {
  const base = el('byoBase').value.trim();
  const model = el('byoModel').value.trim();
  const endpoint = byoEndpoint(base);
  if (!endpoint || !model) {
    el('byoStatus').textContent = '请填写模型和有效地址。域名或公网须用 HTTPS，HTTP 仅限内网 IP。';
    return;
  }
  const same = endpoint === byoEndpoint(config?.base);
  const key = el('byoKey').value.trim() || (same ? config.key : '');
  const enabled = same && config.enabled;
  persist({ base, model, key, enabled }, enabled ? '已更新配置' : '已保存，请打开 AI 增强识图开关。');
}

function toggleByo() {
  if (!config) {
    const willOpen = el('byoPanel').hidden;
    el('byoStatus').textContent = willOpen ? '请先保存端点和模型。' : '';
    setPanelOpen(willOpen, el('byoSwitch'), willOpen);
    return;
  }
  persist({ ...config, enabled: !config.enabled }, config.enabled ? '已切回本地离线识别' : '已开启，发图前会逐张确认。');
}

function togglePanel() {
  const willOpen = el('byoPanel').hidden;
  setPanelOpen(willOpen, el('byoConfigBtn'));
}

function onPresetMenuClick(event) {
  const opt = event.target.closest('[role="option"]');
  if (opt) selectPreset(opt.dataset.preset);
}

function onPanelKeydown(event) {
  if (event.key !== 'Escape') return;
  if (!el('byoPresetMenu').hidden) {
    setPresetMenuOpen(false, true);
    return;
  }
  if (!el('byoPanel').hidden) setPanelOpen(false);
}

function onDocClick(event) {
  const menu = el('byoPresetMenu');
  if (!menu || menu.hidden) return;
  if (!el('byoPresetWrap').contains(event.target)) setPresetMenuOpen(false);
}

export function initByo() {
  applyConfig(readConfig(), '');
  el('byoConfigBtn').addEventListener('click', togglePanel);
  el('byoPreset').addEventListener('click', () => setPresetMenuOpen(el('byoPresetMenu').hidden));
  el('byoPresetMenu').addEventListener('click', onPresetMenuClick);
  document.addEventListener('click', onDocClick);
  el('byoSave').addEventListener('click', saveConfig);
  el('byoSwitch').addEventListener('click', toggleByo);
  el('byoClear').addEventListener('click', () => persist(null, '已清除配置'));
  el('byoPanel').addEventListener('keydown', onPanelKeydown);
  window.addEventListener('storage', event => {
    if (!event.key || event.key === STORAGE) applyConfig(readConfig(), '本地配置已更新');
  });
}

function dataUrl(buf, type) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(new Blob([buf], { type: 'image/' + type }));
  });
}

async function visionBody(model, buf) {
  const { detail } = await sniff(buf);
  const url = await dataUrl(buf, detail);
  return {
    model, stream: false,
    messages: [{ role: 'user', content: [
      { type: 'image_url', image_url: { url } },
      { type: 'text', text: 'OCR:' },
    ] }],
  };
}

async function sendVision(url, key, data, signal) {
  const headers = { 'Content-Type': 'application/json' };
  if (key) headers.Authorization = 'Bearer ' + key;
  if (isAndroidRuntime()) {
    return window.Capacitor.Plugins.CapacitorHttp.request({
      url, method: 'POST', headers, data, disableRedirects: true,
      connectTimeout: 30000, readTimeout: TIMEOUT_MS, responseType: 'text',
    });
  }
  const response = await fetch(url, {
    method: 'POST', headers, body: JSON.stringify(data), signal, redirect: 'error',
    credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
  });
  return { status: response.status, data: response.ok ? await response.text() : null };
}

function parseVision({ status, data }) {
  if (status >= 300 && status < 400) return { failure: '已拒绝重定向' };
  if (!Number.isInteger(status) || status < 200 || status >= 300) {
    return { failure: Number.isInteger(status) ? 'HTTP ' + status : '请求失败' };
  }
  if (typeof data === 'string' && !data.trim()) return { failure: '空结果' };
  return readContent(data);
}

function readContent(data) {
  try {
    const json = typeof data === 'string' ? JSON.parse(data) : data;
    const content = json?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) return { failure: '空结果' };
    return { markdown: content, backend: 'byo' };
  } catch {
    return { failure: '非 JSON 响应' };
  }
}

// 原生 HTTP 没有逐次 abort 接口。切换配置立即释放等待，丢弃迟到的结果，不自动重发。
async function requestVision(snapshot, url, data) {
  const controller = new AbortController();
  const { signal } = controller;
  pending.add(controller);
  const timer = setTimeout(() => controller.abort(new DOMException('timeout', 'TimeoutError')), TIMEOUT_MS);
  try {
    const stopped = new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
    const response = await Promise.race([stopped, sendVision(url, snapshot.key, data, signal)]);
    return snapshot === config ? parseVision(response) : null;
  } catch (error) {
    if (snapshot !== config) return null;
    const timeout = error?.name === 'TimeoutError' || error?.code === 'SocketTimeoutException';
    return { failure: timeout ? '请求超时' : '连接失败或请求被拦截' };
  } finally {
    clearTimeout(timer);
    pending.delete(controller);
  }
}

export async function recognizeByo(file, buf) {
  const snapshot = config;
  if (!snapshot?.enabled) return null;
  const url = byoEndpoint(snapshot.base);
  if (!url) return null;
  const target = new URL(url);
  const warning = target.protocol === 'http:' ? '\nHTTP 明文传输，请确认网络可信。' : '';
  if (!window.confirm('图片将发送至 ' + target.host + warning + '\n发送原图「' + file.name + '」？取消将使用本地 OCR。')) return null;
  try {
    const data = await visionBody(snapshot.model, buf);
    if (config !== snapshot) return null;
    return await requestVision(snapshot, url, data);
  } catch {
    return { failure: '图片读取失败' };
  }
}
