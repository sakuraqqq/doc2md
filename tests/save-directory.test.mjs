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

async function checkDirectoryLayout(p) {
  const row = p.locator('.row').filter({ has: p.locator('#saveLocationVal') });
  const title = await row.locator('.row-name').boundingBox();
  const path = await row.locator('#saveLocationVal').boundingBox();
  assert.equal(path.x, title.x, '目录名应与标题左对齐');
  assert.ok(path.y >= title.y + title.height, '目录名应在标题下方');
  const actions = await row.locator('.folder-actions').boundingBox();
  assert.ok(actions.x >= path.x + path.width, '操作按钮应在目录名右侧');
  assert.ok(actions.y < path.y + path.height && actions.y + actions.height > title.y, '操作区不另起一行');
}

test('Android 目录切换、取消、重载、恢复和历史路径相互独立', async ctx => {
  const p = await page(ctx);
  assert.equal(await p.textContent('#saveLocationVal'), 'Download/WenZhuanMD');
  assert.ok(await p.isVisible('#pickSaveDirectory'));
  await checkDirectoryLayout(p);
  await p.click('#pickSaveDirectory');
  await checkDirectoryLayout(p);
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
test('授权失效后整批失败不显示成功，不新增历史，恢复默认后可再次写入', async ctx => {
  const p = await page(ctx);
  await p.click('#pickSaveDirectory');
  const result = await p.evaluate(async () => {
    window.code = 'directory_unavailable';
    return window.__doc2md.__saveAllArtifacts([{fileName:'a.txt',text:'one'},{fileName:'b.txt',text:'two'}]);
  });
  assert.equal(result.failed, 2);
  assert.doesNotMatch(await status(p), /已保存|WenZhuanMD/);
  assert.match(await status(p), /授权.*重新选择/);
  assert.equal(await p.evaluate(() => sessionStorage.historyJson), undefined);
  await p.click('#resetSaveDirectory');
  await p.evaluate(() => { window.code = ''; });
  await save(p);
  assert.match(await status(p), /WenZhuanMD.*real-note/);
});

test('外部原文流式下载和另存返回真实目录，诊断不包含自选目录', async ctx => {
  const p = await page(ctx);
  await p.click('#pickSaveDirectory');
  await p.evaluate(() => {
    bridgeStub.savePendingOriginal = async () => ({
      custom:true,location:'Notes <A> {name}',bytes:6,filename:'原件 (1).txt',
    });
    window.__doc2md.openExternal({name:'a.txt',text:'测试',size:6,sizeKnown:true});
  });
  await p.click('#mdViewerDownload');
  assert.match(await p.textContent('#mdViewerStatus'), /原件 \(1\).txt.*校验通过.*Notes <A>/);
  await p.evaluate(() => { delete bridgeStub.savePendingOriginal; });
  await p.click('#mdViewerDownload');
  assert.match(await p.textContent('#mdViewerStatus'), /Notes <A>.*real-a.txt/);
  await p.click('#mdViewerClose');
  await p.click('#tab-settings');
  await p.click('#exportLog');
  const writes = await p.evaluate(() => window.writes);
  assert.equal(writes[0].text,'测试');
  assert.doesNotMatch(writes.at(-1).text, /Notes <A>|real-a.txt|原件 \(1\)|content:\/\//);
});

test('默认和自定义目录收到相同的内嵌正文与多块 ZIP 内容', async ctx => {
  const p = await page(ctx);
  await p.evaluate(() => {
    const data = new Uint8Array(1200000);
    for (let i=0;i<data.length;i+=65536) crypto.getRandomValues(data.subarray(i,i+65536));
    let buffers, index = 0;
    const hash = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)));
    Object.assign(bridgeStub, {
      beginBinary: async ({expected}) => {
        buffers = {expected, bytes: new Uint8Array(expected), chunks: []};
        index = 0;
        return {session:'run'};
      },
      appendBinary: async ({data,session}) => {
        if (session !== 'run') throw Error('wrong session');
        const chunk = Uint8Array.from(atob(data), c=>c.charCodeAt(0));
        buffers.chunks.push(chunk.length);
        buffers.bytes.set(chunk,index);
        index += chunk.length;
      },
      endBinary: async ({commit,session}) => {
        if (!commit || session !== 'run' || index !== buffers.expected) throw Error('wrong commit');
        return {...await bridgeStub.getSaveDirectory(),filename:'real.zip',bytes:index,uri:'content://example/tree/abc/document/9'};
      },
    });
    window.compareBatch = async () => {
      const result = await window.__doc2md.__saveAllArtifacts([
        {fileName:'one.docx',text:'![test](assets/x.png)',assets:[{name:'assets/x.png',type:'image/png',blob:new Blob(['abc'])}]},
        {fileName:'two.docx',text:'![test](assets/z.wmf)',assets:[{name:'assets/z.wmf',type:'image/wmf',blob:new Blob([data])}]},
      ]);
      const entries = window.fflate.unzipSync(buffers.bytes);
      return {result, chunks:buffers.chunks, text:writes.at(-1).text, md:new TextDecoder().decode(entries['two.md']),
        source:await hash(data), actual:await hash(entries['assets/z.wmf'])};
    };
  });
  const original = await p.evaluate(() => window.compareBatch());
  await p.click('#pickSaveDirectory');
  const other = await p.evaluate(() => window.compareBatch());
  assert.equal(other.result.embedded,1);
  assert.equal(other.result.zip,1);
  assert.deepEqual(other,original);
  assert.deepEqual(other.source,other.actual);
  assert.equal(other.md,'![test](assets/z.wmf)');
  assert.match(other.text,/data:image\/png;base64,YWJj/);
  assert.equal(other.chunks.length,3);
  assert.ok(other.chunks.every(n => n>0 && n<=524288));
  assert.match(await status(p), /Notes <A>/);
});
