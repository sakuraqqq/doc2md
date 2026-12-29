import { t } from './i18n.js';
import { setText, setLabel } from './ui/language.js';
/* 单独导入的图片才可使用 BYO。配置只存当前来源，默认不写入任何键。 */
import { isAndroidRuntime, nativePluginObject } from './ui/native.js';
import { sniff } from './sniff.js';

const STORAGE = 'doc2md-byo';
const TIMEOUT_MS = 10 * 60 * 1000; // 自建视觉模型冷启动可能需要数分钟
const pending = new Set();
let config = null;
let keyEndpoint;
let lastTrigger = null;
let native = false;
let ready;
let queue;
let revision;
let desired;
let failed = false;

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
  if (hit) return t(hit.label) + ' · ' + cfg.model;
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
  if (label) setText(label, preset.label);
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

function validSettings(value) {
  return byoEndpoint(value?.base) && typeof value.model === 'string' && value.model.trim();
}

function misplaced(base, model, key) {
  // 模型名只比较整串，地址中的版本号等短片段不视为误贴。
  return key && (model === key || (key.length > 4 && base.includes(key)));
}

function parseLegacy(raw) {
  const value = JSON.parse(raw);
  if (!validSettings(value) || typeof value.key !== 'string' || /[\r\n]/.test(value.key)) throw Error();
  const key = value.key.trim();
  if (misplaced(value.base, value.model.trim(), key)) throw Error();
  return { base: value.base, key, model: value.model, enabled: value.enabled === true };
}

function readConfig() {
  try {
    return parseLegacy(localStorage.getItem(STORAGE));
  } catch {
    return null;
  }
}

// Android 桥缺失或迟到时也不能把新配置写进 Web Storage。
function androidStorage() {
  return Boolean(window.androidBridge || isAndroidRuntime() || nativePluginObject()?.readByo);
}

function nativeView(value) {
  if (!validSettings(value) || typeof value.enabled !== 'boolean') throw Error();
  const { base, model, enabled, hint, revision } = value;
  if (typeof revision !== 'string' || !revision || typeof hint !== 'string' || !/^(?:••••(?:.{4})?)?$/.test(hint)) throw Error();
  return { base, model, enabled, hint, revision };
}

async function writeNative(next) {
  const { base, model, enabled, key } = next;
  const data = { base, model, enabled, endpoint: byoEndpoint(base), revision };
  if (key !== undefined) data.key = key;
  const saved = nativeView((await nativePluginObject().writeByo(data)).config);
  if (saved.base !== base || saved.model !== model || saved.enabled !== enabled || saved.revision === revision) throw Error();
  if (key !== undefined && saved.hint !== (key ? keyHint(key) : '')) throw Error();
  return saved;
}

function removeLegacy() {
  if (localStorage.getItem(STORAGE) === null) return;
  localStorage.removeItem(STORAGE);
  if (localStorage.getItem(STORAGE) !== null) throw Error();
}

async function clearNative(recover) {
  // 先清旧来源。若中途退出，仍可重试清除，不能让旧数据再次迁入。
  const plugin = nativePluginObject();
  if (typeof plugin?.clearByo !== 'function') throw Error();
  removeLegacy();
  if ((await plugin.clearByo({ revision, recover }))?.cleared !== true) throw Error();
  return null;
}

async function migrate(raw) {
  const saved = await writeNative(parseLegacy(raw));
  const stored = nativeView((await nativePluginObject().readByo()).config);
  if (stored.revision !== saved.revision) throw Error();
  return stored;
}

async function restoreNative() {
  const raw = localStorage.getItem(STORAGE);
  const result = await nativePluginObject().readByo();
  if (raw !== localStorage.getItem(STORAGE)) throw Error();
  if (result.config === null && raw === null) return null;
  // 提交后丢回执或删除失败时，两份可能同时存在。已认证的原生版本优先。
  const saved = result.config === null ? await migrate(raw) : nativeView(result.config);
  if (raw !== localStorage.getItem(STORAGE)) throw Error();
  removeLegacy();
  return saved;
}

const el = id => document.getElementById(id);

function keyHint(key) {
  if (!key) return '可选，按端点要求填写';
  return '••••' + (key.length > 4 ? key.slice(-4) : '');
}

function byoSummaryText(cfg) {
  if (!cfg) return t('接入 DeepSeek 等 AI 接口，识图更精准；默认本地离线识别');
  const label = activeModelLabel(cfg);
  return cfg.enabled ? t('已开启 · {model}（逐张确认）', { model: label }) : t('已配置（{model}）· 当前使用本地离线识别', { model: label });
}

function setPanelOpen(open, triggerEl, focusBase = false) {
  const panel = el('byoPanel');
  const btn = el('byoConfigBtn');
  const sw = el('byoSwitch');
  if (!open) setPresetMenuOpen(false);
  panel.hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
  setText(btn, open ? '收起' : '配置');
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
  keyEndpoint = undefined;
  setLabel(el('byoKey'), 'placeholder', config?.hint || keyHint(config?.key));
  syncPresetUi(matchPresetId(config));
  el('byoSwitch').setAttribute('aria-checked', String(on));
  setText(el('byoStatus'), message);
  setText(el('byoSummary'), () => byoSummaryText(config));
  showPrivacy(on);
}

function showPrivacy(on) {
  setText(el('privacyText'), on ? '确认后将原图发往自选端点，其他转换在本机完成' : '全部在本机完成，不上传文件');
  setText(el('privacyValue'), on ? '逐图确认' : '零外发');
  for (const foot of document.querySelectorAll('.picker-foot, #resultsFoot')) {
    foot.lastChild.remove();
    const span = document.createElement('span');
    setText(span, on ? '图片 BYO 逐张确认 · 单文件最大 50 MB' : '本地处理 · 单文件最大 50 MB');
    foot.appendChild(span);
  }
  document.body.classList.toggle('byo-enabled', on);
}

function applyConfig(next, message) {
  for (const controller of pending) controller.abort();
  config = next;
  showConfig(message);
}

function lockEditor(locked, loading = false) {
  for (const id of ['byoSave', 'byoBase', 'byoModel', 'byoKey', 'byoPreset']) el(id).disabled = locked;
  el('byoSwitch').disabled = loading || failed || (locked && !desired);
  el('byoClear').disabled = loading;
}

function storageError(message) {
  failed = true;
  desired = null;
  applyConfig(null, message);
  setText(el('byoSummary'), message);
  setText(el('byoStorage'), 'Android 安全存储操作未完成，旧配置可能仍未加密。');
  lockEditor(true);
  setPanelOpen(true, el('byoConfigBtn'));
}

function committed(saved, message) {
  failed = false;
  revision = saved?.revision;
  desired = saved;
  setText(el('byoStorage'), '配置由 Android Keystore 加密保护。');
  applyConfig(saved, message);
  lockEditor(false);
}

async function initNative() {
  lockEditor(true, true);
  setText(el('byoStorage'), '正在检查 Android Keystore…');
  try {
    committed(await restoreNative(), '');
  } catch {
    storageError('配置读取或迁移失败，已停用。请重启重试，或清除配置后重新填写。');
  }
}

// 原生核对和写入都可能迟到，等待前就要使旧请求失效。
function suspendNative() {
  for (const controller of pending) controller.abort();
  config = null;
  lockEditor(true);
}

function persistNative(next, message) {
  // 队列只用上一笔实际提交的版本，只有末笔可发布到界面。
  desired = next && { base: next.base, model: next.model, enabled: next.enabled };
  el('byoKey').value = '';
  setText(el('byoStatus'), next ? '正在加密保存…' : '正在清除…');
  suspendNative();
  if (!next) el('byoClear').disabled = true;
  const recover = failed;
  const task = queue.then(async () => {
    if (failed && next) throw Error();
    const saved = next ? await writeNative(next) : await clearNative(recover);
    revision = saved?.revision;
    if (queue === done) committed(saved, message);
  });
  const done = task.catch(() => {
    failed = true;
    if (queue === done) storageError('保存或清除失败，当前已停用。请重启核对或清除配置后重新填写。');
  });
  queue = done;
}

function persist(next, message) {
  if (native) return persistNative(next, message);
  if (androidStorage()) return storageError('Android 安全存储尚未就绪，请重启重试。');
  try {
    if (next) localStorage.setItem(STORAGE, JSON.stringify(next));
    else localStorage.removeItem(STORAGE);
    applyConfig(readConfig(), message);
  } catch {
    // 即使存储不可写，关闭也必须在当前页面生效。
    if (!next?.enabled) applyConfig(null, '');
    setText(el('byoStatus'), '本地存储不可用，修改未保存。');
    setPanelOpen(true, el('byoConfigBtn'));
  }
}

// 只记输入时的目标，不额外保留密钥。编辑地址或继续输入时不能改写原归属。
function rememberKeyEndpoint() {
  if (!el('byoKey').value.trim()) keyEndpoint = undefined;
  else if (keyEndpoint === undefined) keyEndpoint = byoEndpoint(el('byoBase').value.trim());
}

function selectPreset(id) {
  rememberKeyEndpoint();
  syncPresetUi(id);
  setPresetMenuOpen(false, true);
  if (id === 'custom') return;
  const preset = BYO_PRESETS.find(p => p.id === id);
  if (!preset) return;
  el('byoBase').value = presetBaseUrl(preset);
  el('byoModel').value = preset.model;
  setText(el('byoStatus'), () => t('已填入 {preset} 预设（仅本地填充，需点击保存配置）。', { preset: t(preset.label) }));
}

function confirmTarget(endpoint, entered) {
  const question = entered ? '要将输入框中的密钥用于这个新端点并保存吗？' : '保存新端点吗？不会沿用原密钥。';
  return window.confirm(t('新目标：{endpoint}\n{question}\n保存后需手动开启。', { endpoint, question: t(question) }));
}

function targetChanged(same, endpoint, entered) {
  if (config && !same) return true;
  return entered && keyEndpoint !== undefined && keyEndpoint !== endpoint;
}

function saveTarget(base, model, endpoint, entered) {
  const same = endpoint === byoEndpoint(config?.base);
  const changed = targetChanged(same, endpoint, entered);
  if (changed && !confirmTarget(endpoint, entered)) return;
  // 同端点留空时 Android 省略 key，换端点则必须显式清空。
  const key = entered || (same ? config.key : '');
  const enabled = same && !changed && config.enabled;
  persist({ base, model, key, enabled }, enabled ? '已更新配置' : '已保存，请打开 AI 增强识图开关。');
}

function rejectMisplaced() {
  showConfig('密钥可能误填在模型或地址中，未保存。请只在密钥栏填写。');
}

async function checkNativeFields(base, model, endpoint, entered) {
  const previous = queue;
  const saved = config;
  suspendNative();
  try {
    const result = await nativePluginObject().readByo({ base, model, revision });
    // 关闭或清除已排队时，旧核对结果不能解锁编辑或恢复配置。
    if (previous !== queue) return;
    if (typeof result?.misplaced !== 'boolean') throw Error();
    config = { ...saved };
    lockEditor(false);
    if (result.misplaced) return rejectMisplaced();
  } catch {
    if (previous === queue) storageError('无法核对密钥，未保存。请重启后重试。');
    return;
  }
  saveTarget(base, model, endpoint, entered);
}

function needsNativeCheck(base, model) {
  return config?.hint && (model !== config.model || base !== config.base);
}

function saveConfig() {
  const base = el('byoBase').value.trim();
  const model = el('byoModel').value.trim();
  const raw = el('byoKey').value;
  if (/[\r\n]/.test(raw)) {
    setText(el('byoStatus'), '密钥不能包含换行，未保存。');
    return;
  }
  const entered = raw.trim();
  const endpoint = byoEndpoint(base);
  if (misplaced(base, model, entered) || misplaced(base, model, config?.key)) return rejectMisplaced();
  if (!endpoint || !model) {
    setText(el('byoStatus'), '请填写模型和有效地址。域名或公网须用 HTTPS，HTTP 仅限内网 IP。');
    return;
  }
  if (needsNativeCheck(base, model)) return checkNativeFields(base, model, endpoint, entered);
  saveTarget(base, model, endpoint, entered);
}

function toggleByo() {
  const current = native ? desired : config;
  if (!current) {
    const willOpen = el('byoPanel').hidden;
    setText(el('byoStatus'), willOpen ? '请先保存端点和模型。' : '');
    setPanelOpen(willOpen, el('byoSwitch'), willOpen);
    return;
  }
  persist({ ...current, enabled: !current.enabled }, current.enabled ? '已切回本地离线识别' : '已开启，发图前会逐张确认。');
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

function startNative() {
  native = true;
  ready = initNative();
  queue = ready;
}

export function initByo() {
  if (androidStorage()) startNative();
  else applyConfig(readConfig(), '');
  el('byoConfigBtn').addEventListener('click', togglePanel);
  el('byoPreset').addEventListener('click', () => setPresetMenuOpen(el('byoPresetMenu').hidden));
  el('byoPresetMenu').addEventListener('click', onPresetMenuClick);
  document.addEventListener('click', onDocClick);
  el('byoKey').addEventListener('input', rememberKeyEndpoint);
  el('byoSave').addEventListener('click', saveConfig);
  el('byoSwitch').addEventListener('click', toggleByo);
  el('byoClear').addEventListener('click', () => persist(null, '已清除配置'));
  el('byoPanel').addEventListener('keydown', onPanelKeydown);
  window.addEventListener('storage', event => {
    if (!native && !androidStorage() && (!event.key || event.key === STORAGE)) applyConfig(readConfig(), '本地配置已更新');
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

async function sendVision(url, snapshot, data, signal) {
  if (native) {
    const requestId = crypto.getRandomValues(new Uint32Array(4)).join('-');
    const plugin = nativePluginObject();
    signal.addEventListener('abort', () => {
      Promise.resolve().then(() => plugin.cancelByo({ requestId })).catch(() => {});
    });
    return plugin.requestByo({
      requestId, revision: snapshot.revision, url, method: 'POST', data, disableRedirects: true,
    });
  }
  const key = snapshot.key;
  const headers = { 'Content-Type': 'application/json' };
  if (key) headers.Authorization = 'Bearer ' + key;
  if (isAndroidRuntime()) {
    if (window.androidBridge || nativePluginObject()?.readByo) throw Error();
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

function parseVision({ status, data }, key) {
  if (status >= 300 && status < 400) return { failure: '已拒绝重定向' };
  if (!Number.isInteger(status) || status < 200 || status >= 300) {
    return { failure: Number.isInteger(status) ? 'HTTP ' + status : '请求失败' };
  }
  try {
    if (typeof data === 'string') {
      if (!data.trim()) return { failure: '空结果' };
      data = JSON.parse(data);
    }
    return readContent(data, key);
  } catch {
    return { failure: '非 JSON 响应' };
  }
}

function readContent(data, key) {
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) return { failure: '空结果' };
  if (key && content.includes(key)) return { failure: '请求失败' };
  return { markdown: content, backend: 'byo' };
}

// 切换配置时立即释放等待，不依赖底层连接何时真正关闭。
async function requestVision(snapshot, url, data) {
  const controller = new AbortController();
  const { signal } = controller;
  pending.add(controller);
  const timer = setTimeout(() => controller.abort(new DOMException('timeout', 'TimeoutError')), TIMEOUT_MS);
  try {
    const stopped = new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
    const response = await Promise.race([stopped, sendVision(url, snapshot, data, signal)]);
    return snapshot === config ? parseVision(response, snapshot.key) : null;
  } catch (error) {
    if (snapshot !== config) return null;
    const timeout = error?.name === 'TimeoutError' || error?.code === 'SocketTimeoutException';
    return { failure: timeout ? '请求超时' : '连接失败或请求被拦截' };
  } finally {
    clearTimeout(timer);
    pending.delete(controller);
  }
}

function checkLateBridge() {
  if (!native && (window.androidBridge || nativePluginObject()?.readByo)) {
    applyConfig(null, '');
    startNative();
  }
}

export async function recognizeByo(file, buf) {
  checkLateBridge();
  if (native) await ready;
  const snapshot = config;
  if (!snapshot?.enabled) return null;
  const url = byoEndpoint(snapshot.base);
  if (!url) return null;
  const target = new URL(url);
  const warning = target.protocol === 'http:' ? '\nHTTP 明文传输，请确认网络可信。' : '';
  if (!window.confirm(t('图片将发送至 {host}{warning}\n发送原图「{name}」？取消将使用本地 OCR。', { host: target.host, warning: t(warning), name: file.name }))) return null;
  try {
    const data = await visionBody(snapshot.model, buf);
    if (config !== snapshot) return null;
    return await requestVision(snapshot, url, data);
  } catch {
    return { failure: '图片读取失败' };
  }
}
