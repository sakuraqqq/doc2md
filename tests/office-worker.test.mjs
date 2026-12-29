import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { launchBrowser } from './lib/browser.mjs';
import { startServer } from './lib/server.mjs';
import { buildZip, readZip } from './lib/zipio.mjs';
import { entryStream, zipEntryMeta } from '../src/xlsx.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const bytes = name => readFileSync(new URL('./data/' + name, import.meta.url));
const expected = {
  'sample.xlsx': 'bb1469ca9fce68a15551b0fe6299995513e37685d3f2efffaeb58695e68fc7ae',
  'sample.docx': '20952bd1775b5c8338a9b93c3e40ed66478c09497961323656530ec7040bac81',
  'sample-math.docx': 'dbad846c6cccc0bf26a5defb0bfb010af5031167442338796c0df9189e07e078',
  'sample-images.docx': '8b1dce14136e740ee74530cd9c52f51bfb4e78c7036b37b38747e25cb7881728',
};

function wideSheet(width = 10, count = 3800, encoding = 'hex') {
  const parts = readZip(bytes('sample.xlsx'));
  const sheet = parts.find(p => p.name === 'xl/worksheets/sheet1.xml');
  const rows = Array.from({ length: count }, (_, i) => {
    const text = Array.from({ length: width }, (_, j) => createHash('sha256').update(i + '/' + j).digest(encoding)).join('');
    return '<row r="' + (i + 1) + '"><c r="A' + (i + 1) + '" t="inlineStr"><is><t>字' + text + '</t></is></c></row>';
  });
  sheet.data = Buffer.from(sheet.data.toString().replace(/<sheetData>[\s\S]*?<\/sheetData>/, '<sheetData>' + rows.join('') + '</sheetData>'));
  return { data: buildZip(parts), sheet };
}

function damagedTail(shared, padding = 0) {
  const parts = readZip(bytes('sample.xlsx'));
  const name = shared ? 'xl/sharedStrings.xml' : 'xl/worksheets/sheet1.xml';
  const entry = parts.find(p => p.name === name);
  const tail = Array.from({ length: 36000 }, (_, i) => createHash('sha256').update(String(i)).digest('base64')).join('');
  const xml = entry.data.toString();
  if (shared) {
    entry.data = Buffer.from(xml.replace('uniqueCount="8"', 'uniqueCount="9"')
      .replace('</sst>', '<si><t>' + tail + '</t></si></sst>'));
  } else {
    const rows = Array.from({ length: 1001 }, (_, i) => '<row><c><v>' + i + '</v></c></row>' + ' '.repeat(padding));
    rows.push('<row><c t="inlineStr"><is><t>' + tail + '</t></is></c></row>');
    entry.data = Buffer.from(xml.replace(/<sheetData>[\s\S]*?<\/sheetData>/, '<sheetData>' + rows.join('') + '</sheetData>'));
  }
  const data = buildZip([...parts.filter(p => p !== entry), entry]);
  const last = data.length - 22 - 46 - Buffer.byteLength(name);
  const size = data.readUInt32LE(last + 20);
  assert.ok(size > 1024 * 1024);
  data.writeUInt32LE(size + 3, last + 20);
  data.writeUInt32LE(size + 3, data.readUInt32LE(last + 42) + 18);
  return data;
}

function shortenSheet(data, name, descriptor) {
  const last = data.length - 22 - 46 - Buffer.byteLength(name);
  const local = data.readUInt32LE(last + 42);
  const size = data.readUInt32LE(last + 20) - 10;
  data.writeUInt32LE(size, last + 20);
  const footer = Buffer.alloc(descriptor ? 16 : 0);
  if (descriptor) {
    data[local + 6] |= 8;
    data[last + 8] |= 8;
    data.fill(0, local + 14, local + 26);
    footer.writeUInt32LE(0x08074b50);
    data.copy(footer, 4, last + 16, last + 28);
  } else {
    data.writeUInt32LE(size, local + 18);
  }
  const cd = data.readUInt32LE(data.length - 6);
  data.writeUInt32LE(cd - 10 + footer.length, data.length - 6);
  return Buffer.concat([data.subarray(0, cd - 10), footer, data.subarray(cd)]);
}

function highRatioSheet() {
  const parts = readZip(bytes('sample.xlsx'));
  const sheet = parts.find(p => p.name === 'xl/worksheets/sheet1.xml');
  const template = sheet.data.toString();
  const rows = Array.from({ length: 1001 }, (_, i) => {
    let rand = '';
    for (let j = 0; j < 4; j++) rand += createHash('sha256').update('r2-sheet-' + (i + 1) + '-' + j + '-deterministic').digest('base64');
    return '<row r="' + (i + 1) + '"><c t="inlineStr"><is><t>' + rand.slice(0, 160) + 'A'.repeat(8200) + '</t></is></c></row>';
  });
  sheet.data = Buffer.from(template.replace(/<sheetData>[\s\S]*?<\/sheetData>/, '<sheetData>' + rows.join('') + '</sheetData>'));
  return { data: buildZip(parts), sheet };
}

test('压缩工作表分批送入原生解压器，拼接的每个字节不变', async t => {
  const { data, sheet } = wideSheet();
  const meta = zipEntryMeta(data, sheet.name);
  const sizes = [];
  const Native = DecompressionStream;
  t.mock.method(globalThis, 'DecompressionStream', function (format) {
    const input = new TransformStream({
      transform(chunk, controller) { sizes.push(chunk.byteLength); controller.enqueue(chunk); },
    });
    return { writable: input.writable, readable: input.readable.pipeThrough(new Native(format)) };
  });
  const result = await new Response(entryStream(data, meta)).arrayBuffer();
  assert.deepEqual(Buffer.from(result), sheet.data);
  assert.ok(sizes.length > 1, '单次输入会让解压器先积累整张表的输出');
  assert.equal(sizes.reduce((a, b) => a + b, 0), meta.compSize);
});

// 在真实 postMessage 返回后读长度。等探针消息也到达才分发结果，防止 terminate 丢掉最后一条证据。
function probeTransfers() {
  const send = self.postMessage.bind(self);
  self.postMessage = (data, transfer = []) => {
    const before = transfer.map(b => b.byteLength);
    send(data, transfer);
    send({ probe: { before, after: transfer.map(b => b.byteLength) } });
  };
}

function observe({ fault, probe }) {
  const log = window.log = {
    starts: 0, stops: 0, revoked: 0, clean: false, reads: 0, copies: 0,
    sent: [], received: [], unzip: 0, mammoth: 0, inflate: 0, xml: 0, library: 0,
  };
  let input;
  const read = File.prototype.arrayBuffer;
  File.prototype.arrayBuffer = async function () {
    if (++log.reads === 2 && fault === 'unreadable') throw Error('文件已移走');
    return input = await read.call(this);
  };
  const slice = ArrayBuffer.prototype.slice;
  ArrayBuffer.prototype.slice = function (...args) {
    if (this === input) log.copies++;
    return slice.apply(this, args);
  };
  function count(target, method, key) {
    const original = target[method];
    target[method] = function (...args) {
      log[key]++;
      return original.apply(this, args);
    };
  }
  count(fflate, 'unzipSync', 'unzip');
  count(mammoth, 'convertToHtml', 'mammoth');
  count(window, 'readXlsxFile', 'library');
  count(XMLSerializer.prototype, 'serializeToString', 'xml');
  count(URL, 'revokeObjectURL', 'revoked');
  window.DecompressionStream = class extends DecompressionStream {
    constructor(format) { super(format); log.inflate++; }
  };
  const stalled = ['timeout', 'error', 'messageerror', 'unreadable'].includes(fault);
  const create = URL.createObjectURL;
  URL.createObjectURL = blob => {
    if (stalled) return create(new Blob(['self.onmessage = () => {};'], { type: 'text/javascript' }));
    if (fault === 'import') return create(new Blob(['self.importScripts = () => { throw Error("blocked"); };\n', blob], { type: 'text/javascript' }));
    if (fault === 'legacy') return create(new Blob(['ArrayBuffer.prototype.transfer = undefined;\n', blob], { type: 'text/javascript' }));
    if (probe) return create(new Blob(['(', probe, ')();\n', blob], { type: 'text/javascript' }));
    return create(blob);
  };
  const delay = window.setTimeout;
  if (fault === 'timeout') {
    window.setTimeout = (callback, ms, ...args) => delay(callback, ms > 1000 ? 25 : ms, ...args);
  }
  window.Worker = class extends Worker {
    constructor(url) {
      log.starts++;
      log.scheme = new URL(url).protocol;
      if (fault === 'startup') throw new DOMException('blocked', 'SecurityError');
      super(url);
      if (fault === 'between') {
        const worker = this;
        const parse = DOMParser.prototype.parseFromString;
        DOMParser.prototype.parseFromString = function (...args) {
          const doc = parse.apply(this, args);
          if (args[1] === 'application/xml') {
            DOMParser.prototype.parseFromString = parse;
            queueMicrotask(() => worker.dispatchEvent(new MessageEvent('messageerror')));
          }
          return doc;
        };
      }
      if (probe) {
        let pending;
        super.addEventListener('message', e => {
          if (!e.isTrusted) return;
          e.stopImmediatePropagation();
          if (!e.data.probe) { pending = e.data; return; }
          log.received.push(e.data.probe);
          this.dispatchEvent(new MessageEvent('message', { data: pending }));
        });
      }
    }
    handlers = new Map();
    addEventListener(type, fn, options) {
      this.handlers.set(type, fn);
      super.addEventListener(type, fn, options);
    }
    removeEventListener(type, fn, options) {
      if (this.handlers.get(type) === fn) this.handlers.delete(type);
      super.removeEventListener(type, fn, options);
    }
    postMessage(data, transfer = []) {
      if (fault === 'post') throw new DOMException('blocked', 'DataCloneError');
      const first = !log.sent.length;
      if (first && data.mammothUrl) {
        log.url = data.mammothUrl;
        if (fault === 'external') data.mammothUrl = 'https://outside.invalid/vendor/mammoth.browser.min.js';
      }
      const original = transfer[0] === input;
      const before = transfer.map(b => b.byteLength);
      super.postMessage(data, transfer);
      log.sent.push({ original, before, after: transfer.map(b => b.byteLength), input: input?.byteLength });
      if (fault === 'error' || fault === 'unreadable' || (fault === 'second' && !first)) {
        this.dispatchEvent(new ErrorEvent('error', { cancelable: true }));
      }
      if (fault === 'messageerror') this.dispatchEvent(new MessageEvent('messageerror'));
    }
    terminate() {
      log.stops++;
      log.clean = !this.onmessage && !this.onerror && !this.onmessageerror && this.handlers.size === 0;
      super.terminate();
      this.dispatchEvent(new MessageEvent('message', { data: { kind: 'xml' } }));
    }
  };
}

async function convert(page, name, data = bytes(name)) {
  return page.evaluate(async ({ name, data }) => {
    const r = await window.__doc2md.convert(new File([data], name));
    const digest = async b => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b)),
      x => x.toString(16).padStart(2, '0')).join('');
    const images = [];
    for (const a of r.meta.assets || []) images.push([a.name, a.blob.type, a.size, await digest(await a.blob.arrayBuffer())]);
    return { ...r, log: window.log, sha: await digest(new TextEncoder().encode(r.markdown)), images };
  }, { name, data: new Uint8Array(data) });
}

function transferred(r, reads = 1) {
  assert.equal(r.log.scheme, 'blob:');
  assert.equal(r.log.starts, 1);
  assert.deepEqual(r.log.sent[0], { original: true, before: [r.meta.size], after: [0], input: 0 });
  assert.equal(r.log.copies, 0);
  assert.equal(r.log.reads, reads);
  assert.equal(r.log.stops, 1);
  assert.equal(r.log.revoked, 1);
  assert.ok(r.log.clean);
}
function downgraded(r) {
  assert.equal(r.error, undefined);
  assert.equal(r.sha, expected[r.meta.name]);
  assert.equal(r.meta.integrity.status, 'complete');
  assert.equal(r.meta.warnings.length, 1);
  assert.match(r.meta.warnings[0], /Worker.*主线程/);
}

test('Office Worker 在真实浏览器中转移所有权并隔离每次转换', async t => {
  const server = await startServer(root);
  t.after(() => server.close());
  const browser = await launchBrowser(chromium);
  t.after(() => browser.close());
  async function open(tt, fault, trace = false) {
    const page = await browser.newPage({ serviceWorkers: 'block' });
    tt.after(() => page.close());
    const external = [];
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.protocol === 'file:' || url.origin === server.base) return route.continue();
      external.push(url.origin);
      return route.abort();
    });
    tt.after(() => assert.deepEqual(external, []));
    await page.goto(fault === 'file' ? new URL('../index.html', import.meta.url).href : server.base + '/index.html');
    await page.evaluate(observe, { fault, probe: trace ? probeTransfers.toString() : null });
    return page;
  }

  async function largeDocument(tt, kind, fault) {
    const page = await open(tt, fault);
    const data = bytes(kind === 'media' ? 'sample-images.docx' : 'sample.docx');
    return page.evaluate(async ({ data, kind }) => {
      const entries = fflate.unzipSync(data);
      const key = 'word/document.xml';
      const xml = fflate.strFromU8(entries[key]);
      const line = '第一段  emoji😀 ' + 'ab+/'.repeat(256);
      const paragraph = '<w:p><w:r><w:t>' + line + '</w:t></w:r><w:r><w:t>末</w:t></w:r></w:p>';
      const tail = {
        nel: '<w:p><w:r><w:t xml:space="preserve">\u0085A\u0085B\r\u0085</w:t></w:r>'
          + '<w:r><w:t>\u0085C\u2028D\u2029E\u0086F\u0085</w:t></w:r></w:p>',
        mixed: '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>A&amp;B</w:t></w:r></w:p>',
        broken: '<w:p><w:r><w:t>]]></w:t></w:r></w:p>' }[kind] || '';
      if (kind === 'media') {
        const image = entries['word/media/image2.png'];
        entries['word/media/image2.png'] = new Uint8Array([...image, ...image]);
      } else {
        const body = '<w:body>' + paragraph.repeat(1100) + tail + '</w:body></w:document>';
        entries[key] = fflate.strToU8(xml.slice(0, xml.indexOf('<w:body>')) + body);
      }
      const bytes = fflate.zipSync(entries, { level: 0 });
      const file = new File([bytes], 'test.docx');
      const result = await window.__doc2md.convert(file);
      const image = result.meta.assets?.[1];
      const original = entries['word/media/image2.png'];
      const copy = image && new Uint8Array(await image.blob.arrayBuffer());
      const expected = Array(1100).fill(line.replace('  ', ' ') + '末').join('\n\n');
      return { log, error: result.error, warnings: result.meta.warnings, empty: result.markdown === '',
        suffix: kind === 'nel' && result.markdown.startsWith(expected) ? result.markdown.slice(expected.length) : null,
        correct: result.markdown === expected + (kind === 'mixed' ? '\n\n**A&B**' : ''),
        image: copy && copy.length === original.length && copy.every((b, i) => b === original[i]),
        count: result.meta.assets?.length, type: image?.blob.type };
    }, { data: new Uint8Array(data), kind });
  }

  await t.test('大包独立保存图片快照，不整包读入页面', async tt => {
    const r = await largeDocument(tt, 'media');
    assert.equal(r.error, undefined);
    assert.deepEqual([r.count, r.image, r.type], [2, true, 'image/png']);
    assert.equal(r.log.reads, 0);
    assert.deepEqual(r.log.sent[0].before, []);
    assert.equal(r.log.mammoth, 0);
    assert.ok(r.log.clean);
  });
  await t.test('普通段落只往返结构，遇到末段格式仍完整解析', async tt => {
    const plain = await largeDocument(tt, 'plain');
    assert.ok(plain.correct);
    assert.deepEqual(plain.warnings, []);
    assert.equal(plain.log.reads, 0);
    assert.ok(plain.log.sent[1].before[0] < 1024);
    const mixed = await largeDocument(tt, 'mixed');
    assert.ok(mixed.correct);
    assert.deepEqual(mixed.warnings, []);
  });
  await t.test('DOCX 普通段落折叠 NEL 和相邻空白，保留 U+0086', async tt => {
    const r = await largeDocument(tt, 'nel');
    assert.equal(r.error, undefined);
    assert.deepEqual(r.warnings, []);
    assert.equal(r.log.reads, 0);
    assert.ok(r.log.sent[1].before[0] < 1024);
    assert.equal(r.suffix, '\n\nA B C D E\u0086F');
  });
  await t.test('大正文末尾非法字符序列不交付前缀', async tt => {
    const r = await largeDocument(tt, 'broken');
    assert.equal(r.error, '转换失败：word/document.xml 解析失败');
    assert.ok(r.empty);
    assert.equal(r.count, undefined);
    assert.deepEqual(r.warnings, []);
  });
  await t.test('区间处理失败后只完整重读一次，不重复交付', async tt => {
    const r = await largeDocument(tt, 'plain', 'second');
    assert.ok(r.correct);
    assert.equal(r.log.reads, 1);
    assert.equal(r.warnings.length, 1);
    assert.match(r.warnings[0], /Worker.*主线程/);
    assert.ok(r.log.clean);
  });

  await t.test('XLSX 自解析不调用页面解压器，原缓冲失效', async tt => {
    const r = await convert(await open(tt), 'sample.xlsx');
    transferred(r);
    assert.equal(r.log.inflate, 0);
    assert.equal(r.log.library, 0);
    assert.equal(r.meta.backend, 'xlsx-self');
    assert.deepEqual(r.meta.warnings, []);
    assert.deepEqual(r.meta.scan, { bytes: 831, rows: 4 });
    assert.equal(r.sha, expected[r.meta.name]);
  });
  await t.test('预览中的同名元素不参与 Worker 脚本构造', async tt => {
    const page = await open(tt);
    const tag = await page.evaluate(() => {
      const preview = document.getElementById('mdViewerBody');
      window.__doc2md.mountPreview(preview, '<div id="office-zip"></div>');
      return preview.querySelector('#office-zip')?.tagName;
    });
    assert.equal(tag, 'DIV');
    const r = await convert(page, 'sample.docx');
    transferred(r);
    assert.equal(r.sha, expected[r.meta.name]);
    assert.deepEqual(r.meta.warnings, []);
    assert.equal(r.log.mammoth, 0);
  });
  await t.test('XML 预处理期间收到后台异常，不再向失效线程投递', async tt => {
    const r = await convert(await open(tt, 'between'), 'sample-math.docx');
    transferred(r, 2);
    assert.equal(r.log.sent.length, 1);
    downgraded(r);
  });
  await t.test('直接使用注册表时调用方仍持有自己的缓冲区', async tt => {
    const page = await open(tt);
    for (const type of ['docx', 'xlsx']) {
      const name = 'sample.' + type;
      const result = await page.evaluate(async ({ data, type, name }) => {
        const file = new File([data], name);
        const buf = new Uint8Array(await file.arrayBuffer());
        const r = await window.__doc2md.registry[type](file, buf);
        return { text: !!r.markdown, same: buf.length === data.length && buf.every((v, i) => v === data[i]) };
      }, { type, name, data: new Uint8Array(bytes(name)) });
      assert.deepEqual(result, { text: true, same: true });
    }
  });
  await t.test('宽行跨解压块时扫描量和正文稳定，截断窗口外的压缩错误仍然可见', async tt => {
    const { data, sheet } = wideSheet();
    const page = await open(tt);
    const r = await convert(page, 'wide.xlsx', data);
    assert.equal(r.sha, 'c2ca2dba8967deee3d5e38e937b38dd05119999a6c49754bc4fa9be9d63dd221');
    assert.deepEqual(r.meta.scan, { bytes: 720896, rows: 1000 });
    assert.equal(r.meta.truncated, true);
    // 让最后一个条目的压缩数据越过正常结束位置，包含中央目录开头的两个字节。
    const last = data.length - 22 - 46 - Buffer.byteLength(sheet.name);
    assert.equal(data.readUInt32LE(last), 0x02014b50);
    data.writeUInt32LE(data.readUInt32LE(last + 20) + 2, last + 20);
    const broken = await convert(page, 'broken.xlsx', data);
    assert.ok(broken.error);
    assert.equal(broken.markdown, '');
    assert.deepEqual(broken.meta.warnings, []);
    // 本地头也声称多出两个字节时，分批路径仍须检出错误。
    const local = data.readUInt32LE(last + 42);
    data.writeUInt32LE(data.readUInt32LE(last + 20), local + 18);
    const consistent = await convert(page, 'broken.xlsx', data);
    assert.equal(consistent.error, broken.error);
    assert.equal(consistent.markdown, '');
  });
  await t.test('工作表首块已满足窗口时可取消，读取第二块时仍传播尾部错误', async tt => {
    const page = await open(tt);
    const first = await convert(page, 'rows.xlsx', damagedTail(false));
    assert.equal(first.error, undefined);
    assert.equal(first.meta.backend, 'xlsx-self');
    assert.deepEqual(first.meta.scan, { bytes: 65536, rows: 1000 });
    assert.equal(first.meta.truncated, true);
    const second = await convert(page, 'rows.xlsx', damagedTail(false, 64));
    assert.ok(second.error);
    assert.equal(second.markdown, '');
  });
  await t.test('所需共享字符串都在首块时，未读尾部不改变后端和扫描量', async tt => {
    const r = await convert(await open(tt), 'sample.xlsx', damagedTail(true));
    assert.equal(r.meta.backend, 'xlsx-self');
    assert.equal(r.meta.scan.bytes, 465 + 65536);
    assert.equal(r.sha, expected['sample.xlsx']);
  });
  await t.test('高压缩比截断工作表保留单次输入路径的原生错误文案', async tt => {
    const { data, sheet } = highRatioSheet();
    const last = data.length - 22 - 46 - Buffer.byteLength(sheet.name);
    assert.equal(data.readUInt32LE(last), 0x02014b50);
    const size = data.readUInt32LE(last + 20);
    const local = data.readUInt32LE(last + 42);
    assert.ok(size > 131072 && size < 1048576);
    assert.ok(data.readUInt32LE(last + 24) > 8 * 1024 * 1024);
    data.writeUInt32LE(size - 1, last + 20);
    data.writeUInt32LE(size - 1, local + 18);
    const page = await open(tt);
    const r = await convert(page, 'truncated.xlsx', data);
    assert.equal(r.error, '转换失败：Compressed input was truncated.');
    assert.equal(r.markdown, '');
    assert.deepEqual(r.meta.warnings, []);
  });
  await t.test('目录与本地头不一致时保留原生流的分块与取消时机', async tt => {
    const page = await open(tt);
    for (const count of [13000, 27000]) {
      const { data, sheet } = wideSheet(1, count);
      const last = data.length - 22 - 46 - Buffer.byteLength(sheet.name);
      assert.equal(data.readUInt32LE(last), 0x02014b50);
      data.writeUInt32LE(data.readUInt32LE(last + 20) - 10, last + 20);
      const r = await convert(page, 'short.xlsx', data);
      assert.equal(r.error, undefined);
      assert.equal(r.meta.truncated, true);
      assert.deepEqual(r.meta.scan, { bytes: 196608, rows: 1000 });
      assert.equal(r.sha, '8a0d4bc25e51f3b66185e7fa31f146627c15d2719a1007c4691f3f494a8118d5');
    }
  });
  for (const descriptor of [false, true]) {
    await t.test('压缩流末尾缺失时保留读满窗口后的取消语义，数据描述符=' + descriptor, async tt => {
      const page = await open(tt);
      const { data, sheet } = wideSheet(1, 27000);
      const r = await convert(page, 'short.xlsx', shortenSheet(data, sheet.name, descriptor));
      assert.equal(r.error, undefined);
      assert.equal(r.meta.truncated, true);
      assert.deepEqual(r.meta.scan, { bytes: 196608, rows: 1000 });
      assert.equal(r.sha, '8a0d4bc25e51f3b66185e7fa31f146627c15d2719a1007c4691f3f494a8118d5');
      const wide = wideSheet();
      const broken = await convert(page, 'wide.xlsx', shortenSheet(wide.data, wide.sheet.name, descriptor));
      assert.ok(broken.error);
      assert.equal(broken.markdown, '');
    });
  }
  await t.test('读满行数需多批压缩输入时保持原生取消时机', async tt => {
    const { data, sheet } = wideSheet(4, 9000, 'base64');
    const r = await convert(await open(tt), 'dense.xlsx', shortenSheet(data, sheet.name, true));
    assert.equal(r.error, undefined);
    assert.deepEqual(r.meta.scan, { bytes: 262144, rows: 1000 });
    assert.equal(r.meta.truncated, true);
  });
  await t.test('DOCX 只把原生 XML 处理留给页面，每个附件传回后从发送端剥离', async tt => {
    const r = await convert(await open(tt, null, true), 'sample-images.docx');
    transferred(r);
    assert.equal(r.log.unzip, 0);
    assert.equal(r.log.mammoth, 0);
    assert.equal(r.log.xml, 1);
    assert.equal(r.log.url, server.base + '/vendor/mammoth.browser.min.js');
    assert.equal(r.log.sent.length, 2);
    assert.deepEqual(r.log.sent[1].after, [0]);
    assert.equal(r.log.received.length, 2);
    assert.deepEqual(r.log.received[0].after, [0]);
    assert.deepEqual(r.log.received[1], { before: [7982, 786738], after: [0, 0] });
    assert.equal(r.meta.backend, 'mammoth');
    assert.equal(r.sha, expected[r.meta.name]);
    assert.deepEqual(r.images, [
      ['assets/sample-images-1.png', 'image/png', 7982, 'faa64c2940697b462a89c328131ef74549dbe69a2a1ccb4d147db7440a899ce6'],
      ['assets/sample-images-2.png', 'image/png', 786738, 'a59703bdf8c51808a6e2b7061b224edce732ed40baa5e54e12228ba79b66c843'],
    ]);
  });
  await t.test('批量恢复公式时保留重复、越界和公式内嵌占位符的原有次序', async tt => {
    const page = await open(tt);
    const parts = readZip(bytes('sample-math.docx'));
    const entry = parts.find(e => e.name === 'word/document.xml');
    const template = entry.data.toString();
    async function formula(first) {
      const text = '⟦MATH1⟧ ⟦MATH02⟧ ⟦MATH3⟧';
      const body = '<w:p><w:r><w:t>' + text + '</w:t></w:r><m:oMath><m:r><m:t>' + first +
        '</m:t></m:r></m:oMath><m:oMath><m:r><m:t>y</m:t></m:r></m:oMath></w:p>';
      entry.data = Buffer.from(template.replace(/<w:body>[\s\S]*?<\/w:body>/, '<w:body>' + body + '</w:body>'));
      return (await convert(page, 'formula.docx', buildZip(parts))).markdown;
    }
    assert.equal(await formula('x'), '$x$ ⟦MATH02⟧ ⟦MATH3⟧$x$$y$');
    assert.equal(await formula('⟦MATH2⟧'), '$$y$$ ⟦MATH02⟧ ⟦MATH3⟧$$y$$$y$');
  });
  await t.test('XLSX 不支持的标签写法移回原包，库回退保留原有诊断', async tt => {
    const parts = readZip(bytes('sample.xlsx'));
    const wb = parts.find(p => p.name === 'xl/workbook.xml');
    wb.data = Buffer.from(wb.data.toString().replace(/name="([^"]+)"/g, "name='$1'"));
    const r = await convert(await open(tt, null, true), 'sample.xlsx', buildZip(parts));
    transferred(r);
    assert.equal(r.meta.backend, 'read-excel-file');
    assert.ok(r.log.library > 0);
    assert.deepEqual(r.log.received, [{ before: [r.meta.size], after: [0] }]);
    assert.deepEqual(r.meta.warnings, []);
    assert.equal(r.meta.integrity.status, 'complete');
  });
  await t.test('启动受限时沿用尚未转移的输入', async tt => {
    const r = await convert(await open(tt, 'startup'), 'sample.xlsx');
    downgraded(r);
    assert.equal(r.log.starts, 1);
    assert.equal(r.log.revoked, 1);
    assert.equal(r.log.reads, 1);
    assert.ok(r.log.inflate > 0);
  });
  await t.test('首次投递抛错后复用输入并释放线程', async tt => {
    const r = await convert(await open(tt, 'post'), 'sample.xlsx');
    downgraded(r);
    assert.equal(r.log.reads, 1);
    assert.equal(r.log.stops, 1);
    assert.equal(r.log.revoked, 1);
    assert.ok(r.log.clean);
  });
  await t.test('旧浏览器没有主动释放缓冲区的 API 仍然可以转移附件', async tt => {
    const page = await open(tt, 'legacy');
    await page.evaluate(() => { ArrayBuffer.prototype.transfer = undefined; });
    const r = await convert(page, 'sample-images.docx');
    transferred(r);
    assert.equal(r.images.length, 2);
    assert.equal(r.sha, expected[r.meta.name]);
    assert.equal(r.meta.backend, 'mammoth');
    assert.equal(r.log.mammoth, 0);
  });
  for (const fault of ['error', 'messageerror', 'timeout', 'second']) {
    await t.test(fault + ' 后只重读一次，忽略迟到消息', { timeout: 15000 }, async tt => {
      const r = await convert(await open(tt, fault), fault === 'second' ? 'sample-math.docx' : 'sample.xlsx');
      transferred(r, 2);
      downgraded(r);
      if (fault === 'second') {
        assert.equal(r.log.sent.length, 2);
        assert.equal(r.log.mammoth, 1);
      }
    });
  }
  await t.test('重读失败不交付部分正文或再试', async tt => {
    const r = await convert(await open(tt, 'unreadable'), 'sample.xlsx');
    transferred(r, 2);
    assert.match(r.error, /文件已移走/);
    assert.equal(r.markdown, '');
    assert.deepEqual(r.meta.warnings, []);
    assert.equal(r.meta.integrity, undefined);
  });
  for (const fault of ['external', 'redirect', 'blocked', 'import']) {
    await t.test('脚本受限时安全回退，拒绝外域及重定向请求 ' + fault, async tt => {
      const page = await open(tt, fault);
      if (fault === 'redirect') await page.route('**/vendor/mammoth.browser.min.js', route =>
        route.fulfill({ status: 302, headers: { location: 'https://outside.invalid/redirect.js' } }));
      if (fault === 'blocked') await page.route('**/vendor/mammoth.browser.min.js', route => route.abort());
      const r = await convert(page, 'sample.docx');
      transferred(r, 2);
      downgraded(r);
      assert.equal(r.log.mammoth, 1);
    });
  }
  await t.test('本地文件页面可运行 XLSX Worker，DOCX 受限时仍可转换', async tt => {
    const r = await convert(await open(tt, 'file'), 'sample.xlsx');
    transferred(r);
    assert.equal(r.log.inflate, 0);
    assert.deepEqual(r.meta.warnings, []);
    assert.equal(r.sha, expected[r.meta.name]);
    downgraded(await convert(await open(tt, 'file'), 'sample-math.docx'));
  });
  for (const [detail, data] of [
    ['zip 解压失败', bytes('sample.docx').subarray(0, -22)],
    ['缺 word/document.xml', buildZip([{ name: 'word/other.xml', data: Buffer.from('<other/>') }])],
    ['word/document.xml 解析失败', buildZip([{ name: 'word/document.xml', data: Buffer.from('<broken>') }])],
  ]) {
    await t.test(detail + ' 属于文档错误，不触发重试', async tt => {
      const r = await convert(await open(tt), 'broken.docx', data);
      transferred(r);
      assert.equal(r.error, '转换失败：' + (detail.endsWith('解析失败') ? detail : '文件已损坏或不是有效的 Office 文档（' + detail + '）'));
      assert.equal(r.log.unzip, 0);
      assert.equal(r.log.mammoth, 0);
      assert.equal(r.markdown, '');
      assert.deepEqual(r.meta.warnings, []);
      assert.equal(r.meta.assets, undefined);
      assert.equal(r.meta.integrity, undefined);
    });
  }
  await t.test('并行请求不共享 XML、公式或附件', async tt => {
    const page = await open(tt);
    const results = await Promise.all(['sample.xlsx', 'sample-math.docx', 'sample-images.docx'].map(n => convert(page, n)));
    assert.deepEqual(results.map(r => r.images.length), [0, 0, 2]);
    for (const r of results) assert.equal(r.sha, expected[r.meta.name]);
    const { starts, stops, revoked, reads } = await page.evaluate(() => log);
    assert.deepEqual([starts, stops, revoked, reads], [3, 3, 3, 3]);
  });
});
