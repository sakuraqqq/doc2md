import { locale, t } from './i18n.js';
// 历史记录保存在应用私有目录，浏览器不持久保存。文件名可能重复，按记录 ID 区分。
// 读取损坏数据时交给用户决定是否重置。写入失败要提示，不能回滚已经保存的文件。

export const LIMIT = 200;
export const SCHEMA_VERSION = 1;
export const HISTORY_FILE = 'doc2md-history.json';

const KINDS = new Set(['md', 'zip']);

let state = emptyState();
let backend = null;
let backendKind = 'web';
let loadError = null;
let support = { supported: false, sdkInt: 0, reason: 'web' };
let supportOverride = null;

/** 新建历史默认开启记录（schema v1）。 */
export function emptyState() {
  return { schemaVersion: SCHEMA_VERSION, keepHistory: true, records: [] };
}

function asString(v) {
  return typeof v === 'string' ? v : '';
}

function asCount(v) {
  return Number.isFinite(v) && v >= 0 ? Math.floor(v) : -1;
}

export function defaultMime(kind) {
  return kind === 'zip' ? 'application/zip' : 'text/markdown';
}

function mimeOf(v, kind) {
  const s = asString(v);
  return s || defaultMime(kind);
}

/** UUID v4；旧 WebView 没有 crypto.randomUUID 时回退到 getRandomValues（仍为 v4 形态）。 */
export function uuidV4() {
  const c = typeof crypto === 'undefined' ? null : crypto;
  if (c && typeof c.randomUUID === 'function') {
    try {
      return c.randomUUID();
    } catch {
      /* 老 WebView：继续走回退 */
    }
  }
  const b = new Uint8Array(16);
  if (c && typeof c.getRandomValues === 'function') {
    c.getRandomValues(b);
  } else {
    // 缺少随机数接口时用时间和伪随机数生成本地记录标识，不能用于安全用途。
    let seed = Date.now();
    for (let i = 0; i < 16; i += 1) {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      b[i] = seed & 0xff;
    }
  }
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function savedLocation(record) {
  return asString(record.location) ? { location: record.location } : {};
}

/** 单条记录的字段校验；不合法返回 null（调用方按「损坏」处理）。 */
export function normalizeRecord(r) {
  if (!r || typeof r !== 'object') return null;
  const id = asString(r.id);
  const name = asString(r.name);
  const uri = asString(r.uri);
  const kind = KINDS.has(r.kind) ? r.kind : '';
  const bytes = asCount(r.bytes);
  const createdAt = asCount(r.createdAt);
  if (!id || !name || !uri || !kind || bytes < 0 || createdAt < 0) return null;
  return { id, name, uri, bytes, ...savedLocation(r), mime: mimeOf(r.mime, kind), kind, createdAt };
}

function safeParse(text) {
  try {
    const obj = JSON.parse(String(text == null ? '' : text));
    return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : null;
  } catch {
    return null;
  }
}

function collectRecords(list) {
  const out = [];
  const seen = new Set();
  for (const raw of list) {
    const rec = normalizeRecord(raw);
    if (!rec || seen.has(rec.id)) return null;
    seen.add(rec.id);
    out.push(rec);
  }
  return out;
}

/** 解析并校验历史记录 JSON。版本不兼容、字段损坏或 ID 重复时返回错误，不回退到空列表。 */
export function parseState(text) {
  const obj = safeParse(text);
  if (!obj) return { ok: false, error: 'corrupt' };
  if (obj.schemaVersion !== SCHEMA_VERSION) return { ok: false, error: 'schema' };
  // 缺失、字符串 "false" 和数字 0 都算损坏，不能默认成 true。
  if (typeof obj.keepHistory !== 'boolean') return { ok: false, error: 'corrupt' };
  if (!Array.isArray(obj.records)) return { ok: false, error: 'corrupt' };
  const records = collectRecords(obj.records);
  if (!records) return { ok: false, error: 'corrupt' };
  return {
    ok: true,
    state: { schemaVersion: SCHEMA_VERSION, keepHistory: obj.keepHistory, records },
  };
}

/** 按时间倒序返回新数组。同毫秒内，后插入的排在前面。 */
export function listOrder(records) {
  return records
    .map((rec, index) => ({ rec, index }))
    .sort((a, b) => b.rec.createdAt - a.rec.createdAt || b.index - a.index)
    .map((x) => x.rec);
}

/** FIFO 淘汰键：createdAt 升序；同毫秒按插入序（数组靠前 = 更早插入 = 更旧）。 */
export function evictIndex(records) {
  let idx = 0;
  for (let i = 1; i < records.length; i += 1) {
    if (records[i].createdAt < records[idx].createdAt) idx = i;
  }
  return idx;
}

/** 按文件名过滤，不改变原有顺序或记录时间。 */
export function filterRecords(records, query) {
  const q = String(query == null ? '' : query).trim().toLowerCase();
  if (!q) return records.slice();
  return records.filter((r) => r.name.toLowerCase().includes(q));
}

export function relTime(ms, now) {
  const then = Number(ms);
  const base = Number.isFinite(now) ? now : Date.now();
  if (!Number.isFinite(then) || then <= 0) return '';
  const diff = Math.max(0, base - then);
  const min = Math.floor(diff / 60000);
  if (min < 1) return t('刚刚');
  if (min < 60) return t('{count} 分钟前', { count: min });
  const hour = Math.floor(min / 60);
  if (hour < 24) return t('{count} 小时前', { count: hour });
  const day = Math.floor(hour / 24);
  if (day < 7) return t('{count} 天前', { count: day });
  const d = new Date(then);
  if (locale === 'en') return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(d);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** 字节数显示（1024 进制，<10 保留 1 位小数）。 */
export function fmtSize(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return '';
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v >= 10 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

function nativePlugin() {
  const cap = typeof window === 'undefined' ? null : window.Capacitor;
  const plugins = cap && cap.Plugins;
  return (plugins && plugins.Doc2mdNative) || null;
}

function errMessage(e) {
  return e && e.message ? e.message : 'unknown';
}

const memoryBackend = {
  json: '',
  failNextWrite: false,
  // 分开模拟 Promise 拒绝和正常返回失败状态，两者走不同的错误处理。
  appendThrows: false,
  checkFails: false,
  delayMs: 0,
  support: async () => ({ supported: true, sdkInt: 30, reason: 'memory' }),
  check: async (uris) => {
    if (memoryBackend.checkFails) {
      return { ok: false, error: 'check-failed', results: [] };
    }
    return { ok: true, results: uris.map((uri) => ({ uri, exists: true })) };
  },
  load: async () => ({ ok: true, json: memoryBackend.json || '' }),
  save: async (json) => {
    // 模拟原生写入延迟，复现并发覆盖。
    if (memoryBackend.delayMs > 0) {
      await new Promise((resolve) => {
        setTimeout(resolve, memoryBackend.delayMs);
      });
    }
    if (memoryBackend.failNextWrite) {
      memoryBackend.failNextWrite = false;
      return { ok: false, error: 'write-failed' };
    }
    memoryBackend.json = json;
    return { ok: true };
  },
};

const webBackend = {
  support: async () => ({ supported: false, sdkInt: 0, reason: 'web' }),
  load: async () => ({ ok: true, json: '' }),
  save: async () => ({ ok: false, error: 'unsupported' }),
};

async function nativeSupport(plugin) {
  try {
    const r = await plugin.historySupport();
    return { supported: r && r.supported === true, sdkInt: (r && r.sdkInt) || 0, reason: (r && r.reason) || '' };
  } catch {
    return { supported: false, sdkInt: 0, reason: 'error' };
  }
}

async function nativeLoad(plugin) {
  try {
    const r = await plugin.historyLoad();
    return { ok: r && r.ok === true, json: (r && r.json) || '', error: (r && r.error) || '' };
  } catch (e) {
    return { ok: false, error: errMessage(e) };
  }
}

async function nativeSave(plugin, json) {
  try {
    const r = await plugin.historySave({ json });
    return { ok: r && r.ok === true, error: (r && r.error) || '' };
  } catch (e) {
    return { ok: false, error: errMessage(e) };
  }
}

function nativeBackendFor(plugin) {
  return {
    support: () => nativeSupport(plugin),
    load: () => nativeLoad(plugin),
    save: (json) => nativeSave(plugin, json),
  };
}

function applyMemoryOptions(o) {
  if (typeof o.json === 'string') memoryBackend.json = o.json;
  if (o.failNextWrite === true) memoryBackend.failNextWrite = true;
  if (o.appendThrows === true) memoryBackend.appendThrows = true;
  if (typeof o.checkFails === 'boolean') memoryBackend.checkFails = o.checkFails;
  memoryBackend.delayMs = typeof o.delayMs === 'number' && o.delayMs > 0 ? o.delayMs : 0;
}

function supportOverrideOf(o) {
  if (o.support !== false) return null;
  return {
    supported: false,
    sdkInt: typeof o.sdkInt === 'number' ? o.sdkInt : 28,
    reason: o.reason || 'forced-unsupported',
  };
}

/** 浏览器默认不保存历史，内存后端只供测试使用。 */
export function __setBackend(kind, opts) {
  const o = opts || {};
  if (kind === 'memory') {
    applyMemoryOptions(o);
    // 测试用：模拟 API 24–28 / 浏览器这类「不支持」的系统。
    supportOverride = supportOverrideOf(o);
    backend = memoryBackend;
    backendKind = 'memory';
    return 'memory';
  }
  supportOverride = null;
  if (kind === 'native') {
    const plugin = nativePlugin();
    backend = plugin ? nativeBackendFor(plugin) : webBackend;
    backendKind = plugin ? 'native' : 'web';
    return backendKind;
  }
  backend = webBackend;
  backendKind = 'web';
  return 'web';
}

function pickBackend() {
  if (backend) return backend;
  const plugin = nativePlugin();
  if (plugin && typeof plugin.historyLoad === 'function') {
    backend = nativeBackendFor(plugin);
    backendKind = 'native';
  } else {
    backend = webBackend;
    backendKind = 'web';
  }
  return backend;
}

function emptyLoadResult(error) {
  loadError = error;
  state = emptyState();
  return { ok: false, error, state: snapshot() };
}

// 整份 JSON 一起写回。并发追加曾出现保存三份却只剩一条记录，
// 因此读取当前状态、写入和提交都排在同一队列里。
let writeChain = Promise.resolve();

function enqueueWrite(task) {
  const run = writeChain.then(task, task);
  writeChain = run.then(
    () => {},
    () => {},
  );
  return run;
}

export function load() {
  return enqueueWrite(loadNow);
}

async function loadNow() {
  const b = pickBackend();
  try {
    support = await b.support();
  } catch {
    support = { supported: false, sdkInt: 0, reason: 'error' };
  }
  if (supportOverride) support = { ...supportOverride };
  const res = await b.load();
  if (!res.ok) return emptyLoadResult(res.error || 'read-failed');
  if (!res.json) {
    loadError = null;
    state = emptyState();
    return { ok: true, state: snapshot() };
  }
  const parsed = parseState(res.json);
  if (!parsed.ok) return emptyLoadResult(parsed.error);
  state = parsed.state;
  loadError = null;
  return { ok: true, state: snapshot() };
}

async function persist() {
  const b = pickBackend();
  if (backendKind === 'web') return { ok: false, error: 'unsupported' };
  return b.save(JSON.stringify(state));
}

function buildRecord(input) {
  if (!input || typeof input !== 'object') return null;
  const name = asString(input.name);
  const uri = asString(input.uri);
  const bytes = asCount(input.bytes);
  if (!name || !uri || bytes <= 0) return null;
  const kind = input.kind === 'zip' ? 'zip' : 'md';
  const createdAt = asCount(input.createdAt);
  return {
    id: uuidV4(),
    name,
    uri,
    bytes,
    ...savedLocation(input),
    mime: mimeOf(input.mime, kind),
    kind,
    createdAt: createdAt > 0 ? createdAt : Date.now(),
  };
}

function withEvictions(records, record) {
  const next = records.concat([record]);
  let evicted = null;
  while (next.length > LIMIT) {
    evicted = next.splice(evictIndex(next), 1)[0];
  }
  return { next, evicted };
}

/** 写入成功才提交新状态。历史写入失败不影响文件保存结果。 */
async function commit(nextRecords) {
  const prev = state.records.slice();
  state = { schemaVersion: SCHEMA_VERSION, keepHistory: state.keepHistory, records: nextRecords };
  const saved = await persist();
  if (saved.ok) return { ok: true };
  state = { schemaVersion: SCHEMA_VERSION, keepHistory: state.keepHistory, records: prev };
  return { ok: false, error: saved.error || 'write-failed' };
}

/** 只记录已成功保存且有真实文件名、URI 和字节数的文件。超限只淘汰记录，不删文件。 */
export function append(input) {
  return enqueueWrite(() => appendNow(input));
}

async function appendNow(input) {
  if (memoryBackend.appendThrows) {
    memoryBackend.appendThrows = false;
    throw new Error('injected-append-rejection');
  }
  if (!state.keepHistory) return { ok: false, skipped: 'keep-off' };
  if (backendKind === 'web' || !support.supported) return { ok: false, skipped: 'unsupported' };
  const record = buildRecord(input);
  if (!record) return { ok: false, error: 'invalid-record' };
  const { next, evicted } = withEvictions(state.records, record);
  const saved = await commit(next);
  if (!saved.ok) return { ok: false, error: saved.error, record };
  return { ok: true, record, evicted };
}

/** 移除记录不删除文件。 */
export function remove(id) {
  return enqueueWrite(() => removeNow(id));
}

async function removeNow(id) {
  if (!support.supported) return { ok: false, error: 'unsupported' };
  const target = String(id || '');
  const next = state.records.filter((r) => r.id !== target);
  if (next.length === state.records.length) return { ok: false, error: 'not-found' };
  return commit(next);
}

/** 清空列表不改变记录开关，也不删除文件。 */
export function clear() {
  return enqueueWrite(clearNow);
}

async function clearNow() {
  if (!support.supported) return { ok: false, error: 'unsupported' };
  const saved = await commit([]);
  if (saved.ok) loadError = null;
  return saved;
}

/** 保留开关（跨重启持久；写失败返回 error，调用方回退 UI）。 */
export function setKeep(on) {
  return enqueueWrite(() => setKeepNow(on));
}

async function setKeepNow(on) {
  if (!support.supported) return { ok: false, error: 'unsupported' };
  const prev = state.keepHistory;
  state = { schemaVersion: SCHEMA_VERSION, keepHistory: on === true, records: state.records.slice() };
  const saved = await persist();
  if (saved.ok) return { ok: true };
  state = { schemaVersion: SCHEMA_VERSION, keepHistory: prev, records: state.records.slice() };
  return { ok: false, error: saved.error || 'write-failed' };
}

export function search(query) {
  return filterRecords(state.records, query);
}

/** 当前快照（records 已按展示顺序排好；返回副本）。 */
export function snapshot() {
  return {
    schemaVersion: SCHEMA_VERSION,
    keepHistory: state.keepHistory,
    records: listOrder(state.records),
    support: { ...support },
    error: loadError,
    backend: backendKind,
  };
}

export function getState() {
  return snapshot();
}

async function checkNative(records) {
  const plugin = nativePlugin();
  if (backendKind !== 'native' || !plugin || typeof plugin.historyCheck !== 'function') {
    return { ok: false, error: 'unsupported', results: [] };
  }
  try {
    const res = await plugin.historyCheck({ uris: records.map((r) => r.uri) });
    return { ok: res && res.ok === true, results: (res && res.results) || [] };
  } catch (e) {
    return { ok: false, error: errMessage(e), results: [] };
  }
}

/** 原生端按 URI 核验，缺少接口时返回不支持。内存后端默认所有文件都存在，也可模拟整次核验失败。 */
export async function check(records) {
  const list = (records || []).filter((r) => r && r.uri);
  if (!list.length) return { ok: true, results: [] };
  if (backendKind === 'memory' && typeof memoryBackend.check === 'function') {
    return memoryBackend.check(list.map((r) => r.uri));
  }
  return checkNative(list);
}

/** 读取后端实际保存的 JSON，供诊断使用。 */
export function __diskJson() {
  return backendKind === 'memory' ? memoryBackend.json : '';
}

/** 调试 / 测试用：重置内存状态（不写后端）。 */
export function __reset() {
  state = emptyState();
  loadError = null;
  backend = null;
  backendKind = 'web';
  support = { supported: false, sdkInt: 0, reason: 'web' };
  supportOverride = null;
  writeChain = Promise.resolve();
}
