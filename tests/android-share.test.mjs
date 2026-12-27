import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { statSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { launchBrowser } from './lib/browser.mjs';
import { startServer } from './lib/server.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const names = ['sample-images.docx', 'sample.xlsx', 'sample.pdf', 'sample.png', 'sample.html'];
const entry = name => ({ name, size: statSync(root + 'tests/data/' + name).size, path: '/cache/incoming/' + name });
const batch = (seq, files) => ({ seq, files });

async function setup(t, cold) {
  const server = await startServer(root);
  t.after(() => server.close());
  const browser = await launchBrowser(chromium);
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(6000);
  const external = [];
  page.on('request', req => {
    if (/^https?:/.test(req.url()) && new URL(req.url()).origin !== server.base) external.push(req.url());
  });
  t.after(() => assert.deepEqual(external, []));
  // 在生成页的结果提交处取快照，不给生产页面增加导出文件内容的接口。
  await page.route('**/index.html', async route => {
    const response = await route.fetch();
    const html = await response.text();
    const marker = 'resultRows.push(row);';
    assert.ok(html.includes(marker));
    await route.fulfill({ response, body: html.replace(marker, marker + ' window.rows.push(row.result);') });
  });
  await page.addInitScript(initial => {
    const listeners = {};
    let pending = initial;
    window.rows = [];
    window.released = [];
    window.reads = [];
    window.workers = [];
    window.Worker = class extends Worker {
      constructor(url, opts) { super(url, opts); workers.push(new URL(url).protocol); }
    };
    const plugin = {
      addListener(name, callback) { listeners[name] = callback; },
      async consumePendingShare() {
        const result = pending;
        pending = null;
        return result;
      },
      async releaseShare({ seq }) { released.push(seq); },
    };
    window.send = value => {
      pending = value;
      listeners.doc2mdShare({ seq: value.seq });
    };
    window.Capacitor = {
      getPlatform: () => 'android', Plugins: { Doc2mdNative: plugin },
      convertFileSrc: path => path === 'outside' ? 'https://outside.invalid/bad' : location.origin + '/_capacitor_file_' + path,
    };
    const realFetch = window.fetch.bind(window);
    window.fetch = async (input, options) => {
      const url = new URL(input.url || input, location.href);
      if (!url.pathname.startsWith('/_capacitor_file_')) return realFetch(input, options);
      reads.push([options.method, options.cache, options.redirect, options.mode]);
      const name = url.pathname.split('/').pop();
      if (name === 'missing') return new Response(null, { status: 404 });
      if (name === 'wait') await new Promise(resolve => { window.resumeFetch = resolve; });
      return realFetch('/tests/data/' + (name === 'wait' ? 'sample.html' : name), options);
    };
  }, cold);
  await page.goto(server.base + '/index.html');
  return page;
}

async function released(page, seq) {
  await page.waitForFunction(n => window.released.includes(n), seq, { timeout: 30000 });
}

async function snapshot(page) {
  return page.evaluate(() => Promise.all(rows.map(async ({ markdown, error, meta }) => {
    const { elapsedMs, assets = [], ...stable } = meta;
    return { markdown, error, meta: stable, assets: await Promise.all(assets.map(async a =>
      [a.name, a.blob.type, a.size, Array.from(new Uint8Array(await a.blob.arrayBuffer()))])) };
  })));
}

test('Android 分享冷启动与热启动逐字节等价于本地选择，按序交付且不重放', async t => {
  const first = batch(1, [entry(names[0])]);
  const page = await setup(t, first);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.waitForFunction(() => reads.length > 0);
  await released(page, 1);
  await page.evaluate(value => {
    send(value);
    document.querySelector('[data-tab="files"]').click();
  }, first);
  await page.evaluate(value => send(value), batch(2, names.slice(1).map(entry)));
  await released(page, 2);
  assert.equal(await page.evaluate(async () => !!await caches.match('/tests/data/sample.html')), false);
  const shared = await snapshot(page);
  assert.deepEqual(shared.map(r => r.meta.name), names);
  assert.ok(shared[0].assets.length);
  assert.ok(shared.every(r => !r.error));
  assert.equal(await page.evaluate(() => document.body.dataset.tab), 'convert');
  assert.deepEqual(await page.evaluate(() => released), [1, 2]);
  assert.deepEqual(await page.evaluate(() => workers.slice(0, 2)), ['blob:', 'blob:']);
  assert.deepEqual(await page.evaluate(() => reads), names.map(() => ['POST', 'no-store', 'error', 'same-origin']));
  await page.evaluate(() => { rows.length = 0; });
  await page.setInputFiles('#fileInput', names.map(name => root + 'tests/data/' + name));
  await page.waitForFunction(n => rows.length === n, names.length, { timeout: 30000 });
  assert.deepEqual(await snapshot(page), shared);
});

test('Android 分享拒绝空批、越界、缓存失效、伪装文本与跨域，整批释放且不泄露', async t => {
  const page = await setup(t, null);
  const valid = entry('sample.html');
  const cases = [
    [[], /20/], [Array(21).fill(valid), /20/], [[{ ...valid, size: 52428801 }], /50MB/],
    [[valid, { ...valid, path: '/cache/incoming/missing' }], /读取/],
    [[{ ...valid, path: 'outside' }], /读取/],
    [[{ ...valid, size: valid.size + 1 }], /读取/],
    [[{ ...entry('sample.txt'), name: 'private.html' }], /格式/],
    [[entry('sample-legacy-doc.doc')], /格式/],
    [[], /50MB/, 'large'], [[], /读取/, 'read'], [[], /格式/, 'invalid'],
  ];
  for (const [i, [files, message, error]] of cases.entries()) {
    await page.evaluate(value => send(value), { seq: i + 1, files, error });
    await released(page, i + 1);
    const status = await page.textContent('#status');
    assert.match(status, message);
    assert.doesNotMatch(status, /private|sample|incoming|outside/);
    assert.equal(await page.locator('.result-row').count(), 0);
    assert.equal(await page.locator('body.is-busy').count(), 0);
  }
  await page.evaluate(v => send(v), batch(12, Array(20).fill(valid)));
  await released(page, 12);
  assert.equal(await page.locator('.result-row').count(), 20);
  assert.equal(await page.evaluate(() => released.length), 12);
  await page.evaluate(v => send(v), batch(13, [{ ...valid, path: '/cache/incoming/wait' }]));
  await page.waitForFunction(() => !!window.resumeFetch);
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  assert.equal(await page.evaluate(() => released.filter(seq => seq === 13).length), 1);
  await page.evaluate(() => resumeFetch());
  assert.equal(await page.locator('body.is-busy').count(), 0);
});

test('Android 分享在复制、fetch 和转换中被替代，迟到结果不得覆盖或混入统计', async t => {
  const page = await setup(t, { seq: 1, reading: true });
  const valid = entry('sample.html');
  await page.waitForFunction(() => document.querySelector('#status').textContent.includes('接收'));
  await page.evaluate(v => send(v), batch(1, [valid, { ...valid, path: '/cache/incoming/wait' }]));
  await page.waitForFunction(() => !!window.resumeFetch);
  await page.evaluate(v => {
    const original = __doc2md.registry.text;
    __doc2md.registry.text = async (...args) => {
      __doc2md.registry.text = original;
      await new Promise(resolve => { window.resumeConvert = resolve; });
      return original(...args);
    };
    send(v);
  }, batch(2, [valid]));
  await page.waitForFunction(() => !!window.resumeConvert);
  await page.evaluate(() => send({ seq: 3, reading: true }));
  await page.evaluate(v => send(v), batch(3, [{ ...valid, name: 'new.pdf' }]));
  await released(page, 3);
  assert.deepEqual(await page.evaluate(() => released), [1, 2, 3]);
  const status = await page.textContent('#status');
  assert.match(status, /共 1 个文件/);
  await page.evaluate(() => { resumeFetch(); resumeConvert(); });
  await released(page, 1);
  await released(page, 2);
  assert.equal(await page.textContent('#status'), status);
  assert.deepEqual((await snapshot(page)).map(r => [r.meta.name, r.meta.backend]), [['new.pdf', 'builtin-html']]);
  assert.equal(await page.locator('body.is-busy').count(), 0);
});
