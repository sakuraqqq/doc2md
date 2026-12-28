import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { launchBrowser } from './lib/browser.mjs';
import { startServer } from './lib/server.mjs';
import { readZip } from './lib/zipio.mjs';

const marker = 'DISCARDED_RESPONSE';
const secret = randomUUID();
const padded = '\u00a0\u2007\ufeff' + secret + '\u202f\t\u3000';
const local = '本地识别结果';
const image = 'tests/data/sample.png';
const clean = value => assert.ok(!value.includes(secret) && !value.includes(marker), '回显内容越过了输出边界');

async function setup(t, key = padded, pwa = false) {
  const server = await startServer(process.cwd());
  t.after(() => server.close());
  const browser = await launchBrowser(chromium);
  t.after(() => browser.close());
  const page = await browser.newPage({ serviceWorkers: pwa ? 'allow' : 'block' });
  const logs = [];
  page.on('console', msg => logs.push(msg.text()));
  page.on('pageerror', err => logs.push(err.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === server.base
    ? route.continue() : route.abort());
  await page.addInitScript(({ key, marker, local }) => {
    const base = 'https://example.com/v1';
    localStorage.setItem('doc2md-byo', JSON.stringify({ base, key, model: 'vision', enabled: true }));
    window.prompts = [];
    window.confirm = msg => { prompts.push(msg); return true; };
    window.auth = [];
    const original = window.fetch;
    window.fetch = async (url, opts) => {
      if (url !== base + '/chat/completions') return original(url, opts);
      const effective = key.trim();
      auth.push(effective ? opts.headers.Authorization === 'Bearer ' + effective : !('Authorization' in opts.headers));
      const leak = marker + ' ' + effective + ' end';
      const mode = window.mode;
      if (typeof mode === 'number') return new Response(leak, { status: mode });
      if (mode === 'network') throw new Error(leak);
      if (mode === 'html') return new Response('<html>' + leak + '</html>');
      if (mode === 'hold') await new Promise(resolve => { window.release = resolve; });
      const content = mode === 'safe' ? 'OK ' + effective.slice(-4) : mode === 'hold' ? marker : leak;
      const choice = content => ({ message: { content } });
      const body = JSON.stringify({ usage: { leak }, choices: [choice(content), choice(leak)] });
      const escaped = effective.replace(/./g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
      return new Response(effective ? body.replaceAll(effective, escaped) : body, { headers: { 'X-Extra': leak } });
    };
    window.run = async mode => {
      window.mode = mode;
      const blob = await (await original('/tests/data/sample.png')).blob();
      return __doc2md.convert(new File([blob], 'sample.png', { type: blob.type }));
    };
    window.stubLocal = () => {
      window.Tesseract = { createWorker: async () => ({
        setParameters: async () => {},
        recognize: async () => ({ data: { text: window.empty ? '' : local, confidence: 97 } }),
      }) };
    };
  }, { key, marker, local });
  await page.goto(server.base);
  if (pwa) {
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 });
    await page.reload();
    assert.ok(await page.evaluate(() => !!navigator.serviceWorker.controller));
  }
  await page.evaluate(() => stubLocal());
  return { page, logs };
}

test('PWA 旧配置的掩码、鉴权、解码后回显一致，错误体和网络异常不进入诊断', async t => {
  const { page, logs } = await setup(t, padded, true);
  assert.ok(await page.evaluate(tail => byoKey.placeholder === '••••' + tail, secret.slice(-4)));
  for (const mode of [401, 403, 429, 500, 'html', 'network', 'echo']) {
    const result = await page.evaluate(mode => run(mode), mode);
    clean(JSON.stringify(result));
    assert.equal(result.markdown, local);
    assert.equal(result.meta.byoFailed, true);
    assert.match(result.meta.warnings[0], /BYO 失败.*回退/);
  }
  const safe = await page.evaluate(() => run('safe'));
  clean(JSON.stringify(safe));
  assert.equal(safe.markdown, 'OK ' + secret.slice(-4));
  await page.evaluate(() => { window.empty = true; window.mode = 'echo'; });
  await page.setInputFiles('#fileInput', image);
  await page.locator('#results .result-row').waitFor();
  assert.match(await page.locator('#results').textContent(), /BYO 失败.*Tesseract.*失败/);
  assert.ok(await page.evaluate(() => auth.length === 9 && auth.every(Boolean)));
  const download = page.waitForEvent('download');
  await page.evaluate(() => exportLog.click());
  const diag = readFileSync(await (await download).path(), 'utf8');
  assert.match(diag, /convert fail/);
  clean(JSON.stringify([diag, logs, await page.evaluate(() => [document.body.outerHTML, prompts])]));
});

test('空白不鉴权，短密钥仍拦完整回显，旧值换行先拒绝', async t => {
  for (const key of ['\u00a0\ufeff\t', '', 'xy', '\r' + secret, secret + '\n']) {
    const { page } = await setup(t, key);
    const result = await page.evaluate(() => run('echo'));
    const invalid = /[\r\n]/.test(key);
    assert.deepEqual(await page.evaluate(() => auth), invalid ? [] : [true]);
    assert.equal(result.meta.backend, invalid || key === 'xy' ? 'tesseract' : 'byo');
    if (invalid) assert.equal(await page.evaluate(() => prompts.length), 0);
  }
});

test('换密钥后即使请求忽略取消，迟到的正常响应也不得进入结果', async t => {
  const { page } = await setup(t, secret);
  const result = page.evaluate(() => run('hold'));
  await page.waitForFunction(() => !!window.release);
  await page.evaluate(() => { byoKey.value = crypto.randomUUID(); byoSave.click(); release(); });
  assert.equal((await result).markdown, local);
  assert.ok(await page.evaluate(old => JSON.parse(localStorage.getItem('doc2md-byo')).key !== old, secret));
});

test('回显回退与重试仅输出本地正文，混合批次的文档 ZIP 与图片 Markdown 隔离', async t => {
  const { page, logs } = await setup(t);
  page.setDefaultTimeout(8000);
  await page.evaluate(() => { __doc2md.embedMaxBytes = 1000; });
  await page.setInputFiles('#fileInput', [image, 'tests/data/sample-images.docx']);
  const rows = page.locator('#results .result-row');
  await rows.nth(1).waitFor();
  const first = rows.filter({ hasText: 'sample.png' }).first();
  assert.equal(await first.locator('.byo-retry').count(), 1);
  await first.locator('.row-preview').click();
  await page.locator('#mdViewerBody').getByText(local).waitFor();
  clean(await page.locator('#mdViewer').textContent());
  await page.click('#mdViewerClose');
  await first.locator('.row-menu-btn').click();
  const single = page.waitForEvent('download');
  await page.locator('#actionSheetList').getByText('下载 .md', { exact: true }).click();
  const md = await single;
  assert.equal(md.suggestedFilename(), 'sample.md');
  assert.ok(readFileSync(await md.path(), 'utf8') === local);
  await first.locator('.byo-retry').click();
  await rows.nth(2).waitFor();
  assert.equal(await rows.locator('.byo-retry').count(), 2);
  assert.deepEqual(await page.evaluate(() => auth), [true, true]);
  assert.equal(await page.evaluate(() => prompts.length), 2);
  await page.click('#selectAllBtn');
  const files = [];
  page.on('download', file => files.push(file));
  const complete = page.waitForEvent('download', () => files.length === 3);
  await page.click('#batchSave');
  await complete;
  assert.deepEqual(files.map(file => file.suggestedFilename()).sort(), ['sample-images.zip', 'sample.md', 'sample.md']);
  for (const file of files) {
    const bytes = readFileSync(await file.path());
    if (file.suggestedFilename().endsWith('.md')) {
      assert.ok(bytes.toString() === local);
      continue;
    }
    const entries = readZip(bytes);
    const doc = entries.find(e => e.name === 'sample-images.md');
    assert.ok(doc);
    assert.equal(entries.filter(e => e.name.startsWith('assets/')).length, 2);
    assert.match(doc.data.toString(), /assets\//);
    assert.ok(!doc.data.includes(local));
    for (const entry of entries) clean(entry.name + entry.data.toString());
  }
  clean(JSON.stringify([logs, await page.locator('#results').textContent()]));
});
