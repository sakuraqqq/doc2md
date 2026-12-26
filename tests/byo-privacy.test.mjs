import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { launchBrowser } from './lib/browser.mjs';
import { startServer } from './lib/server.mjs';

test('Android 凭据桥不写日志、偏好或公共目录，桥接调试日志关闭', () => {
  const dir = 'android/app/src/main/java/io/github/sakuraqqq/doc2md/';
  const files = readdirSync(dir).filter(name => /Byo.*\.java$/.test(name));
  assert.ok(files.length > 0);
  const source = files.map(name => readFileSync(dir + name, 'utf8')).join('\n');
  const plugin = readFileSync(dir + 'Doc2mdNativePlugin.java', 'utf8');
  const methods = plugin.match(/public void \w+Byo\(PluginCall call\)[\s\S]*?\n    }/g);
  assert.equal(methods?.length, 5);
  assert.match(source + plugin, /getNoBackupFilesDir\(/);
  assert.match(source, /AndroidKeyStore/);
  assert.match(source, /AES\/GCM\/NoPadding/);
  assert.equal(JSON.parse(readFileSync('capacitor.config.json')).android.loggingBehavior, 'none');
  const unsafe = /\b(Log|Logger|raceLog|SharedPreferences|Environment|MediaStore|printStackTrace|System\.(out|err))\b/;
  assert.equal(unsafe.test(source + methods.join('\n')), false);
  for (const sink of ['raceLog(secret)', 'Log.d(tag, secret)', 'SharedPreferences']) assert.ok(unsafe.test(sink));
});

test('加密失败与成功均不新增明文，诊断、导出和请求不携带保存的密钥', async t => {
  const server = await startServer(process.cwd());
  t.after(() => server.close());
  const browser = await launchBrowser(chromium);
  t.after(() => browser.close());
  const page = await browser.newPage({ serviceWorkers: 'block' });
  const logs = [];
  page.on('console', msg => logs.push(msg.text()));
  page.on('pageerror', error => logs.push(error.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === server.base
    ? route.continue() : route.abort());
  await page.addInitScript(() => {
    const secret = crypto.randomUUID();
    const writes = [], files = [], requests = [];
    const put = Storage.prototype.setItem;
    Storage.prototype.setItem = function(k, v) {
      writes.push(v);
      put.call(this, k, v);
    };
    let config = null;
    window.confirm = () => true;
    window.Capacitor = { getPlatform: () => 'android', Plugins: { Doc2mdNative: {
      readByo: async () => ({ config }),
      writeByo: async ({ base, model, key, enabled }) => {
        if (window.fail) throw Error(secret);
        if (config ? key !== undefined : key !== secret) throw Error('credential mismatch');
        config = { base, model, enabled, revision: crypto.randomUUID(), hint: '••••' + secret.slice(-4) };
        return { config };
      },
      clearByo: async () => ({ cleared: true }),
      saveText: async item => { files.push(item); return { filename: item.filename }; },
      requestByo: async options => {
        requests.push(options);
        return { status: 200, data: { choices: [{ message: { content: 'vision OK' } }] } };
      },
    } } };
    window.enter = () => {
      document.querySelector('#byoBase').value = 'https://example.com/v1';
      document.querySelector('#byoModel').value = 'vision';
      document.querySelector('#byoKey').value = secret;
      document.querySelector('#byoSave').click();
    };
    window.check = messages => {
      const exposed = items => JSON.stringify(items).includes(secret);
      return [writes, localStorage, document.documentElement.outerHTML, [...document.querySelectorAll('input')].map(i => i.value),
        messages, requests, files].map(exposed);
    };
    window.delivered = () => files.some(f => f.filename.endsWith('.log') && f.text.length > 0)
      && files.some(f => f.filename.endsWith('.md') && f.text.includes('vision OK')) && requests.length === 1;
  });
  for (const fail of [true, false]) {
    await page.goto(server.base);
    await page.waitForFunction(() => !document.querySelector('#byoSave').disabled);
    await page.evaluate(value => { window.fail = value; window.enter(); }, fail);
    await page.waitForFunction(() => document.querySelector('#byoStatus').textContent.length > 0);
    if (!fail) {
      await page.waitForFunction(() => document.querySelector('#byoKey').placeholder.includes('••••'));
      await page.evaluate(() => document.querySelector('#byoSwitch').click());
      await page.waitForFunction(() => document.querySelector('#byoSwitch').getAttribute('aria-checked') === 'true');
      await page.evaluate(async () => {
        const blob = await (await fetch('/tests/data/sample.png')).blob();
        const result = await window.__doc2md.convert(new File([blob], 'sample.png', { type: blob.type }));
        await window.__doc2md.__saveTextArtifact(result.markdown, 'sample.png');
        document.querySelector('#exportLog').click();
      });
      assert.ok(await page.evaluate(() => window.delivered()));
    }
    assert.deepEqual(await page.evaluate(messages => window.check(messages), logs), Array(7).fill(false));
  }

  const web = await browser.newPage({ serviceWorkers: 'block' });
  await web.route('**/*', route => new URL(route.request().url()).origin === server.base
    ? route.continue() : route.abort());
  await web.addInitScript(() => {
    window.confirm = () => true;
    localStorage.setItem('doc2md-byo', JSON.stringify({
      base: 'https://example.com/v1', model: 'vision', key: crypto.randomUUID(), enabled: true,
    }));
  });
  await web.goto(server.base);
  const checks = await web.evaluate(async () => {
    const { key } = JSON.parse(localStorage.getItem('doc2md-byo'));
    const blob = await (await fetch('/tests/data/sample.png')).blob();
    const file = new File([blob], 'sample.png', { type: blob.type });
    const original = window.fetch;
    const results = [];
    for (const escaped of [false, true]) {
      let sent = false, download;
      window.fetch = (url, options) => {
        if (url !== 'https://example.com/v1/chat/completions') return original(url, options);
        sent = options.headers.Authorization === 'Bearer ' + key;
        const body = JSON.stringify({ choices: [{ message: { content: 'OCR: Bearer ' + key + ' end' } }] });
        const encoded = key.replace(/./g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
        return Promise.resolve(new Response(escaped ? body.replace(key, encoded) : body, { status: 200 }));
      };
      const { markdown, meta } = await window.__doc2md.convert(file);
      const preview = document.body.appendChild(document.createElement('div'));
      window.__doc2md.mountPreview(preview, markdown);
      document.addEventListener('click', event => {
        event.preventDefault();
        download = original(event.target.href).then(response => response.text());
      }, { once: true });
      await window.__doc2md.__saveTextArtifact(markdown, file.name);
      const text = await download;
      results.push({
        sent, backend: meta.backend, failed: meta.byoFailed === true,
        warning: meta.warnings.includes('BYO 失败（请求失败） → 已回退至本地 Tesseract'),
        preview: preview.textContent.includes('HELLO'), exported: text === markdown && !!text,
        leaks: [markdown, document.documentElement.outerHTML, text].map(value => value.includes(key)),
      });
      preview.remove();
    }
    return results;
  });
  assert.deepEqual(checks, Array(2).fill({
    sent: true, backend: 'tesseract', failed: true, warning: true,
    preview: true, exported: true, leaks: [false, false, false],
  }));
});
