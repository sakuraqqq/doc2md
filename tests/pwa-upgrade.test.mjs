import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { launchBrowser } from './lib/browser.mjs';
import { startServer } from './lib/server.mjs';

// 升级首屏仍可能由旧 worker 控制。它按原地址缓存导航，却只回退到清单入口。
const legacyWorker = `
  const cache = caches.open('doc2md-sw-v6-atomic');
  self.oninstall = event => event.waitUntil(cache.then(c => c.addAll(['./', './index.html'])));
  self.onactivate = event => event.waitUntil(self.clients.claim());
  self.onfetch = event => {
    const req = event.request;
    if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
    event.respondWith(cache.then(async c => {
      if (req.mode !== 'navigate' && await c.match(req)) return c.match(req);
      try {
        const response = await fetch(req);
        if (response.ok) await c.put(req, response.clone());
        return response;
      } catch {
        return c.match('./index.html');
      }
    }));
  };
`;

async function listen(t, handler) {
  const server = createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return 'http://127.0.0.1:' + server.address().port;
}

async function site(t, legacy) {
  const files = await startServer(process.cwd());
  t.after(() => files.close());
  const state = { old: true, offline: false };
  const origin = await listen(t, async (req, res) => {
    if (state.offline) return req.socket.destroy();
    if (!req.url.startsWith('/app/')) { res.writeHead(404); return res.end(); }
    const path = new URL(req.url, files.base).pathname.slice('/app'.length);
    res.setHeader('Cache-Control', 'no-store');
    if (legacy && !state.upgrade && path === '/sw.js') {
      res.setHeader('Content-Type', 'text/javascript');
      return res.end(legacyWorker);
    }
    if (state.old && ['/', '/index.html'].includes(path)) {
      if (state.fresh) res.setHeader('Cache-Control', 'public, max-age=3600');
      res.setHeader('Content-Type', 'text/html');
      return res.end('<title>old</title><script>navigator.serviceWorker.register("./sw.js")</script>');
    }
    if (path === '/langs/eng.traineddata') return res.end('offline language');
    if (path === '/other.html' || req.url.endsWith('?error')) {
      res.setHeader('Content-Type', 'text/html');
      res.statusCode = path === '/other.html' ? 200 : 500;
      return res.end('<title>unrelated</title>');
    }
    const response = await fetch(files.base + path);
    res.writeHead(response.status, { 'Content-Type': response.headers.get('content-type') });
    res.end(Buffer.from(await response.arrayBuffer()));
  });
  return { state, root: origin + '/app/' };
}

async function checkOffline(page, url) {
  await page.goto(url);
  assert.ok(await page.evaluate(() => !!navigator.serviceWorker.controller && !!window.__doc2md), '离线启动回到了旧页面');
  await page.evaluate(() => {
    window.Tesseract = { createWorker: async () => ({
      setParameters: async () => {},
      recognize: async () => ({ data: { text: '本地识别结果', confidence: 99 } }),
    }) };
  });
  await page.setInputFiles('#fileInput', 'tests/data/sample.png');
  await page.click('.row-preview');
  await page.locator('#mdViewerBody').getByText('本地识别结果', { exact: true }).waitFor();
  await page.click('#mdViewerClose');
  await page.click('.row-menu-btn');
  const download = page.waitForEvent('download');
  await page.locator('#actionSheetList').getByText('下载 .md', { exact: true }).click();
  const file = await download;
  assert.equal(file.suggestedFilename(), 'sample.md');
  assert.ok(readFileSync(await file.path(), 'utf8') === '本地识别结果', '下载内容必须是本地识别结果');
}

test('新 worker 安装时刷新仍在 HTTP 缓存中的旧首页，保留同版离线语言包', async t => {
  const browser = await launchBrowser(chromium);
  t.after(() => browser.close());
  const { state, root } = await site(t, true);
  state.fresh = true;
  const page = await browser.newPage({ serviceWorkers: 'allow' });
  page.setDefaultTimeout(10000);
  await page.goto(root + 'index.html');
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const before = await page.evaluate(async () => {
    await fetch('./langs/eng.traineddata');
    return (await caches.match('./langs/eng.traineddata')).text();
  });
  assert.equal(before, 'offline language');
  state.old = false;
  state.upgrade = true;
  await page.evaluate(async () => {
    const sw = navigator.serviceWorker;
    const registration = await sw.ready;
    window.oldController = sw.controller;
    await registration.update();
  });
  await page.waitForFunction(() => navigator.serviceWorker.controller !== window.oldController);
  state.offline = true;
  await page.goto(root);
  assert.ok(await page.evaluate(() => !!window.__doc2md), '安装时复用了旧首页');
  assert.equal(await page.evaluate(async () => (await fetch('./langs/eng.traineddata')).text()), before);
});

for (const legacy of [true, false]) {
  test('PWA 在线更新后离线启动保留回显防护 · ' + (legacy ? '旧 worker 尚未替换' : '当前 worker'), async t => {
    const browser = await launchBrowser(chromium);
    t.after(() => browser.close());
    const key = randomUUID();
    const posts = [];
    const endpoint = await listen(t, (req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      if (req.method === 'OPTIONS') return res.end();
      posts.push(req.method === 'POST' && req.headers.authorization === 'Bearer ' + key);
      req.resume();
      const escaped = key.replace(/./g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
      res.end('{"choices":[{"message":{"content":"discard ' + escaped + '!"}}]}');
    });
    for (const entry of ['', 'index.html', '?from=home', 'index.html?from=app']) {
      const { state, root } = await site(t, legacy);
      const page = await browser.newPage({ serviceWorkers: 'allow' });
      page.setDefaultTimeout(10000);
      let confirmations = 0;
      page.on('dialog', dialog => { confirmations++; return dialog.accept(); });
      await page.goto(root + 'index.html');
      await page.waitForFunction(() => !!navigator.serviceWorker.controller);
      assert.equal(await page.title(), 'old');
      await page.evaluate(config => localStorage.setItem('doc2md-byo', JSON.stringify(config)),
        { base: endpoint, model: 'vision', key: key + '  ', enabled: true });
      state.old = false;
      await page.goto(root + entry);
      assert.ok(await page.evaluate(() => !!window.__doc2md));
      const cached = await page.evaluate(async () => {
        const until = performance.now() + 3000;
        do {
          const pages = await Promise.all(['./', './index.html'].map(async path => {
            const response = await caches.match(path);
            return response && response.text();
          }));
          if (pages[0]?.includes('__doc2md') && pages[0] === pages[1]) return true;
          await new Promise(resolve => setTimeout(resolve, 50));
        } while (performance.now() < until);
        return false;
      });
      if (!legacy) {
        await page.goto(root + 'other.html');
        assert.equal((await page.goto(root + 'index.html?error')).status(), 500);
      }
      state.offline = true;
      await checkOffline(page, root);
      await checkOffline(page, root + 'index.html');
      await checkOffline(page, root + '?offline');
      assert.ok(cached, '两个离线入口必须更新为相同的页面');
      assert.equal(confirmations, 3);
      assert.deepEqual(posts.splice(0), [true, true, true]);
      await page.close();
    }
  });
}
