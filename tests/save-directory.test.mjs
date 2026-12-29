import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { launchBrowser } from './lib/browser.mjs';
import { startServer } from './lib/server.mjs';

async function page(ctx, android = true, locale = 'zh-CN') {
  const server = await startServer(process.cwd());
  const browser = await launchBrowser(chromium);
  ctx.after(async () => { await browser.close(); await server.close(); });
  const p = await browser.newPage({ viewport: { width: 320, height: 740 }, locale, reducedMotion: 'reduce' });
  p.setDefaultTimeout(2500);
  if (android) await p.addInitScript(() => {
    const tree = 'content://example/tree/abc/document/';
    const folder = 'Notes <A> {name}';
    let current = sessionStorage.folder || '';
    const snapshot = () => ({ custom: !!current, location: current });
    let id = 0;
    window.writes = [];
    window.bridgeStub = {
      getLanguage: async () => ({choice:'system',languages:[navigator.language]}),
      getSaveDirectory: async () => snapshot(),
      pickSaveDirectory: async () => {
        if (window.cancel) return { cancelled: true };
        sessionStorage.folder = current = folder;
        return snapshot();
      },
      resetSaveDirectory: async () => { sessionStorage.folder = current = ''; return snapshot(); },
      historySupport: async () => ({ supported: true, sdkInt: 36 }),
      historyLoad: async () => ({ ok: true, json: sessionStorage.historyJson || '' }),
      historySave: async ({ json }) => { sessionStorage.historyJson = json; return { ok: true }; },
      historyCheck: async ({ uris }) => ({ ok: true, results: uris.map(uri =>
        uri.startsWith(tree) && !current ? { uri, error: 'access_lost' } : { uri, exists: true }) }),
      shareContentUri: async () => ({ok: false, error: 'access_lost'}),
      readContentUri: async () => ({ok: false, error: 'access_lost'}),
      saveText: async item => {
        writes.push(item);
        if (window.code) throw Object.assign(Error('private'), { code: window.code });
        return { ...snapshot(), uri: current ? tree + ++id : 'content://media/' + ++id,
          filename: 'real-' + item.filename, bytes: new TextEncoder().encode(item.text).length };
      },
    };
    window.Capacitor = { getPlatform: () => 'android', Plugins: { Doc2mdNative: bridgeStub } };
  });
  await p.goto(server.base + '/index.html');
  await p.click('#tab-settings');
  return p;
}
const status = p => p.textContent('#status');
const save = p => p.evaluate(() => window.__doc2md.__saveTextArtifact('abc文', 'note.txt'));

test('Web 保存位置不提供系统目录选择，仍由浏览器下载', async ctx => {
  const p = await page(ctx, false);
  assert.equal(await p.isVisible('#pickSaveDirectory'), false);
  assert.equal(await p.isVisible('#resetSaveDirectory'), false);
  const dl = p.waitForEvent('download');
  assert.equal(await save(p), 'anchor');
  assert.equal((await dl).suggestedFilename(), 'note.md');
});

test('Android 目录切换、取消、重载、恢复和历史路径相互独立', async ctx => {
  const p = await page(ctx);
  assert.equal(await p.textContent('#saveLocationVal'), 'Download/WenZhuanMD');
  assert.ok(await p.isVisible('#pickSaveDirectory'));
  await p.click('#pickSaveDirectory');
  const location = () => p.textContent('#saveLocationVal');
  assert.equal(await location(), 'Notes <A> {name}');
  await p.evaluate(() => { window.cancel = true; });
  await p.click('#pickSaveDirectory');
  assert.equal(await location(), 'Notes <A> {name}');
  assert.match(await status(p), /取消/);
  await p.reload();
  await p.click('#tab-settings');
  assert.equal(await location(), 'Notes <A> {name}');
  assert.equal(await p.evaluate(() => document.body.scrollWidth <= innerWidth), true);
  await save(p);
  assert.match(await status(p), /Notes <A> \{name\}.*real-note\.md/);
  const records = () => p.evaluate(() => JSON.parse(sessionStorage.historyJson).records);
  const before = await records();
  assert.equal(before[0].location, 'Notes <A> {name}');
  assert.equal(before[0].name, 'real-note.md');
  assert.match(before[0].uri, /tree\/abc\/document/);
  await p.click('#resetSaveDirectory');
  assert.equal(await location(), 'Download/WenZhuanMD');
  await save(p);
  assert.deepEqual((await records()).find(r => r.uri === before[0].uri), before[0]);
  await p.click('#tab-files');
  const old = p.locator('.file-row').filter({hasText: 'Notes <A>'});
  await old.waitFor();
  assert.match(await old.innerText(), /授权/);
  await old.locator('.file-share').click();
  assert.match(await status(p), /授权/);
  await old.locator('.file-name').click();
  assert.match(await status(p), /授权/);
});

test('批量与日志使用回执位置，分块校验传入总长，回滚失败可见', async ctx => {
  const p = await page(ctx);
  const downloads = [];
  p.on('download', d => downloads.push(d));
  await p.evaluate(() => { sessionStorage.folder = 'Other'; });
  await p.reload();
  await p.click('#tab-settings');
  await p.click('#exportLog');
  assert.match(await status(p), /Other.*real-.*\.log/);
  await p.evaluate(() => {
    Object.assign(bridgeStub, {
      beginBinary: async item => { window.begin = item; window.bytes = 0; return {session: 'one'}; },
      appendBinary: async item => { window.bytes += atob(item.data).length; },
      endBinary: async item => {
        window.end = item;
        return {custom:true,location:'Other',filename:'renamed.zip',bytes,uri:'content://example/tree/new/document/9'};
      },
    });
    window.batch = () => window.__doc2md.__saveAllArtifacts([
      {fileName:'a.txt',text:'a'}, {fileName:'b.txt',text:'b'},
      {fileName:'z.docx',text:'z',assets:[{name:'assets/x.wmf',type:'image/wmf',blob:new Blob(['x'])}]},
    ]);
  });
  const result = await p.evaluate(() => window.batch());
  assert.equal(result.zip, 1);
  assert.equal(result.md, 2);
  assert.match(await status(p), /Other/);
  const data = await p.evaluate(() => ({begin, end, bytes, records:JSON.parse(sessionStorage.historyJson).records}));
  assert.equal(data.begin.expected, data.bytes);
  assert.equal(data.end.session, 'one');
  assert.ok(data.records.some(r => r.name === 'renamed.zip' && r.location === 'Other'));
  const failed = await p.evaluate(() => {
    bridgeStub.appendBinary = async () => { throw Error('private'); };
    bridgeStub.endBinary = async item => { window.end = item; throw Object.assign(Error(), {code:'cleanup_failed'}); };
    return window.batch();
  });
  assert.equal(failed.failed, 1);
  assert.equal(await p.evaluate(() => window.end.commit), false);
  assert.match(await status(p), /清理/);
  assert.equal(downloads.length, 0);
});

test('目录失效、写入失败和残留提示有英文，禁用浏览器回退', async ctx => {
  const p = await page(ctx, true, 'en-US');
  const downloads = [];
  p.on('download', d => downloads.push(d));
  for (const [code, reason] of [['directory_unavailable', /folder/i], ['cleanup_failed', /incomplete/i], ['write_failed', /space/i]]) {
    await p.evaluate(value => { window.code = value; }, code);
    await p.click('#exportLog');
    assert.match(await status(p), reason);
    assert.doesNotMatch(await status(p), /private|已保存|Saved/);
  }
  assert.equal(downloads.length, 0);
});
