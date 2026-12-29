import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { launchBrowser } from './lib/browser.mjs';
import { startServer } from './lib/server.mjs';

const read = path => readFileSync(path, 'utf8');
test('消息缺译时保留中文整句和变量，英文字典无漏项或残余占位符', async () => {
  const { t, negotiate } = await import('../src/i18n.js');
  const { en } = await import('../src/en.js');
  assert.equal(t('未收录的提示 {name}', {name: 'A'}, 'en'), '未收录的提示 A');
  assert.equal(negotiate(['de', 'en-GB', 'zh']), 'en');
  assert.equal(negotiate(['zh-Hant', 'en']), 'zh-CN');
  assert.equal(negotiate(['fr', 'ja']), 'zh-CN');
  const slots = s => (s.match(/\{\w+\}/g) || []).sort();
  for (const [source, entry] of Object.entries(en)) {
    for (const value of typeof entry === 'string' ? [entry] : [entry.one, entry.other]) {
      assert.ok(value?.trim(), source);
      assert.doesNotMatch(value, /\p{Script=Han}/u);
      assert.deepEqual(slots(value), slots(source), source);
    }
  }
});

test('Android 应用语言声明和原生资源成对提供', () => {
  const root = 'android/app/src/main/';
  const manifest = read(root + 'AndroidManifest.xml');
  assert.match(manifest, /android:localeConfig="@xml\/locales_config"/);
  for (const tag of ['locale', 'layoutDirection']) assert.ok(manifest.match(/configChanges="([^"]+)"/)[1].split('|').includes(tag));
  assert.deepEqual([...read(root + 'res/xml/locales_config.xml').matchAll(/android:name="([^"]+)"/g)].map(m => m[1]), ['zh-CN', 'en']);
  const strings = dir => Object.fromEntries([...read(root + 'res/' + dir + '/strings.xml').matchAll(/<string name="([^"]+)">([^<]+)<\/string>/g)].map(m => [m[1], m[2]]));
  const zh = strings('values'), en = strings('values-en');
  assert.ok(zh.open_with && zh.expired);
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort());
  for (const [key, text] of Object.entries(en)) {
    assert.ok(text.trim());
    if (['app_name', 'title_activity_main'].includes(key)) assert.equal(text, '文转MD助手');
    else assert.doesNotMatch(text, /\p{Script=Han}/u);
  }
});

test('Android 无偏好时不预置应用语言，只迁移已有显式选择', () => {
  const source = read('android/app/src/main/java/io/github/sakuraqqq/doc2md/AppLanguage.java');
  assert.equal(source.match(/getString\("choice", SYSTEM\)/g)?.length, 2);
  assert.match(source, /!SYSTEM\.equals\(choice\) && manager\.getApplicationLocales\(\)\.isEmpty\(\)/);
});

async function open(ctx, setup, locale = 'zh-CN') {
  const server = await startServer(process.cwd());
  const browser = await launchBrowser(chromium);
  ctx.after(async () => { await browser.close(); await server.close(); });
  const p = await browser.newPage({ viewport: {width: 360, height: 800}, isMobile: true, hasTouch: true, locale, reducedMotion: 'reduce' });
  p.setDefaultTimeout(4000);
  if (setup) await p.addInitScript(setup);
  await p.goto(server.base + '/index.html');
  assert.equal(await p.locator('[data-language]').count(), 3);
  return p;
}
const lang = p => p.locator('html').getAttribute('lang');
const choose = (p, value) => p.locator('[data-language="' + value + '"]').click();
const file = (name, body) => ({name, mimeType:'text/plain', buffer:Buffer.from(body)});

async function scan(p) {
  const errors = await p.evaluate(() => {
    const bad = [];
    for (const el of document.querySelectorAll('body *,title,meta[name="description"]')) {
      if (el.matches('style,script')) continue;
      const strings = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.data);
      for (const key of ['aria-label','title','placeholder','alt','content']) {
        if (el.hasAttribute(key)) {
          const s = el.getAttribute(key);
          if (!s.trim()) bad.push(key);
          strings.push(s);
        }
      }
      for (const s of strings) if (/\p{Script=Han}|\{\w+\}/u.test(s.replaceAll('文转MD助手',''))) bad.push(s);
      if (!el.getClientRects().length || !el.matches('button,.row-name,.row-sub,.row-val,.picker-sub,.results-count,.batch-bar')) continue;
      if (el.scrollWidth > el.clientWidth + 1) bad.push('overflow ' + (el.id || el.className));
      if (el.matches('button') && !el.textContent.trim() && !el.getAttribute('aria-label') && !el.querySelector('svg')) bad.push(el.id);
    }
    return bad;
  });
  assert.deepEqual(errors, []);
}
const stored = p => p.evaluate(() => localStorage.getItem('doc2md-language'));
const pressed = p => p.locator('[data-language][aria-pressed=true]').getAttribute('data-language');

test('默认跟随系统、持久化和浏览器语言变更，历史时间及复数', async ctx => {
  const p = await open(ctx, undefined, 'en-US');
  assert.equal(await stored(p), null);
  assert.equal(await lang(p), 'en');
  assert.equal(await p.innerText('#pickBtn'), 'Choose files');
  assert.equal(await pressed(p), 'system');
  await p.click('#tab-settings');
  await choose(p, 'zh-CN');
  await p.reload();
  assert.equal(await pressed(p), 'zh-CN');
  assert.equal(await lang(p), 'zh-CN');
  assert.equal(await p.innerText('#pickBtn'), '选择文件');
  await p.click('#tab-settings');
  await choose(p, 'en');
  await p.reload();
  assert.equal(await pressed(p), 'en');
  assert.equal(await lang(p), 'en');
  const times = await p.evaluate(() => [1,2,1440,2880].map(n => window.__doc2md.history.relTime(1, 1 + n*60000)));
  assert.deepEqual(times, ['1 minute ago','2 minutes ago','1 day ago','2 days ago']);
  await p.click('#tab-settings');
  await choose(p, 'system');
  await p.reload();
  assert.equal(await stored(p), 'system');
  assert.equal(await pressed(p), 'system');
  assert.equal(await lang(p), 'en');
  await p.evaluate(() => {
    Object.defineProperty(navigator, 'languages', {value:['fr','ja']});
    dispatchEvent(new Event('languagechange'));
  });
  assert.equal(await lang(p), 'zh-CN');
});

test('清除偏好后按系统顺序协商，无匹配回退中文', async ctx => {
  const p = await open(ctx);
  assert.equal(await lang(p), 'zh-CN');
  assert.equal(await stored(p), null);
  await p.click('#tab-settings');
  await choose(p, 'en');
  await p.reload();
  assert.equal(await lang(p), 'en');
  await p.evaluate(() => localStorage.removeItem('doc2md-language'));
  await p.addInitScript(() => Object.defineProperty(navigator, 'languages', {value:['fr','ja'], configurable:true}));
  await p.reload();
  assert.equal(await lang(p), 'zh-CN');
  assert.equal(await pressed(p), 'system');
  await p.evaluate(() => {
    Object.defineProperty(navigator, 'languages', {value:['fr','en-GB','zh-CN']});
    dispatchEvent(new Event('languagechange'));
  });
  assert.equal(await lang(p), 'en');
  assert.equal(await stored(p), null);
});

test('中英语言分段按外观组对齐，跟随系统在最左侧', async ctx => {
  const p = await open(ctx);
  await p.click('#tab-settings');
  for (const [choice, labels] of [['system',['跟随系统','简体中文','English']], ['en',['System','Simplified Chinese','English']]]) {
    await choose(p, choice);
    for (const width of [360,320]) {
      await p.setViewportSize({width, height:800});
      const buttons = selector => p.locator(selector).evaluateAll(nodes => nodes.map(el => {
        const {x,width,height} = el.getBoundingClientRect();
        return {x,width,height,label:el.textContent};
      }));
      const theme = await buttons('[data-theme-set]');
      const language = await buttons('[data-language]');
      assert.deepEqual(language.map(b => b.label), labels);
      for (const [i,b] of language.entries()) {
        assert.equal(b.x, theme[i].x);
        assert.equal(b.width, theme[i].width);
        assert.ok(b.height >= 44 && (!i || b.x > language[i-1].x));
      }
    }
  }
});

test('英文覆盖设置、结果、预览、批量、搜索、错误与文件页，切换保留选择、文档和配置草稿', async ctx => {
  const p = await open(ctx);
  await p.setInputFiles('input[type=file]', [file('a.txt','Hello'), file('empty.txt','')]);
  await p.waitForSelector('.failed');
  await p.click('#tab-settings');
  await p.click('#byoConfigBtn');
  await p.fill('#byoModel','vision-a');
  await choose(p, 'en');
  assert.equal(await p.inputValue('#byoModel'), 'vision-a');
  await scan(p);
  await p.click('#tab-convert');
  await p.click('.row-select');
  await p.evaluate(() => {
    for (const value of ['zh-CN','en']) {
      localStorage.setItem('doc2md-language', value);
      dispatchEvent(new StorageEvent('storage', {key:'doc2md-language'}));
    }
  });
  assert.equal(await p.innerText('#batchCount'), '1');
  assert.match(await p.innerText('#resultsCount'), /2 files/);
  await scan(p);
  await p.click('#batchClose');
  await p.click('.row-preview');
  assert.equal(await p.getAttribute('#mdViewerCopy','title'), 'Copy Markdown');
  await p.click('#mdViewerRaw');
  assert.equal((await p.inputValue('#mdViewerBody textarea')).trim(), 'Hello');
  await scan(p);
  await p.click('#mdViewerClose');
  await p.click('.failed .row-menu-btn');
  await scan(p);
  await p.getByRole('menuitem',{name:'View error'}).click();
  await scan(p);
  await p.click('#resultErrorDialog button[type=submit]');
  await p.click('#filesSearchBtn');
  await p.fill('#searchPageInput','none');
  await scan(p);
  await p.click('#searchPageBack');
  await p.click('#tab-files');
  await scan(p);
  await p.click('#tab-settings');
  await choose(p, 'zh-CN');
  assert.match(await p.textContent('.row-error'), /文件为空/);
});

test('Android 由原生偏好驱动，系统变更不回写，保存与诊断使用当前语言', async ctx => {
  const p = await open(ctx, () => {
    localStorage.setItem('doc2md-language', 'en');
    let choice = 'system';
    window.writes = [];
    window.Capacitor = { getPlatform: () => 'android', Plugins: { Doc2mdNative: {
      addListener(name, callback) { if (name === 'languageChanged') window.change = value => { choice = value; callback(); }; },
      async getLanguage() { return {choice, languages:['fr','zh-TW','en']}; },
      async setLanguage({choice: value}) { window.writes.push(value); choice = value; },
      async saveText({filename,text}) { window.saved = text; return {filename}; },
    }}};
  });
  await p.click('#tab-settings');
  assert.equal(await lang(p), 'zh-CN');
  await choose(p,'en');
  await p.waitForSelector('html[lang=en]');
  await p.click('#exportLog');
  await p.waitForFunction(() => window.saved);
  assert.match(await p.evaluate(() => window.saved), /Diagnostics.*\n.*\d+\/\d+\/\d+/i);
  await p.evaluate(() => window.__doc2md.__saveTextArtifact('原文','a.txt'));
  assert.match(await p.textContent('#status'), /Downloads\/WenZhuanMD/);
  assert.equal(await p.evaluate(() => window.saved), '原文');
  await p.evaluate(() => window.change('system'));
  await p.waitForSelector('html[lang=zh-CN]');
  assert.deepEqual(await p.evaluate(() => window.writes), ['en']);
});

test('动态界面的中文原句均有翻译，含未触发的异常分支', async () => {
  const { en } = await import('../src/en.js');
  const modules = ['app.js','history-store.js','ocr-byo.js','markdown-preview.js','incoming.js',
    ...readdirSync('src/ui').filter(name => name.endsWith('.js')).map(name => 'ui/' + name)];
  // 转换元数据前缀与路径常量在展示层补成整句。
  const fragments = new Set(['app.js:转换失败：', 'ui/native.js:下载/', 'ui/report.js:老版 Office']);
  for (const file of modules) {
    for (const line of read('src/' + file).split('\n')) {
      if (/^\s*(?:\/\/|\/\*|\*)/.test(line)) continue;
      for (const [,value] of line.matchAll(/'([^']*)'/g)) {
        if (!/\p{Script=Han}/u.test(value) || fragments.has(file + ':' + value)) continue;
        assert.ok(Object.hasOwn(en, value.replaceAll('\\n','\n')), file + ': ' + value);
      }
    }
  }
});

test('转换警告逐条本地化，工作表名和原文不会被当成翻译模板', async () => {
  const { setLocale } = await import('../src/i18n.js');
  const { reports } = await import('../src/en.js');
  const { reportText } = await import('../src/ui/report.js');
  const sample = '工作表「设置{count}」已保留 1000 行，另有 1 行未读取';
  assert.equal(reportText(sample), sample);
  setLocale('en');
  try {
    for (const source of Object.keys(reports)) {
      const value = source.replace(/\{(?:sheet|format|names)\}/g, 'Test').replace(/\{\w+\}/g, '2');
      assert.doesNotMatch(reportText(value), /\p{Script=Han}|\{\w+\}/u);
    }
    assert.equal(reportText(sample), 'Sheet “设置{count}”: kept 1,000 rows and skipped 1 row.');
    assert.equal(reportText('转换失败：BYO 失败（请求超时），本地 Tesseract 回退也失败：图片读取失败'),
      'Conversion failed: AI OCR failed (Request timed out). Local Tesseract also failed: Could not read the image');
  } finally { setLocale('zh-CN'); }
});

test('英文历史、清除确认和原生失败提示，用户文档保持原样', async ctx => {
  const p = await open(ctx);
  await p.evaluate(async () => {
    const h = window.__doc2md.history;
    h.__setBackend('memory', {json:''});
    await h.load();
    await h.append({name:'report.md',uri:'content://example/report',bytes:12});
    await h.refresh();
  });
  await p.click('#tab-settings');
  await choose(p,'en');
  await p.click('#clearHistoryBtn');
  await scan(p);
  assert.equal(await p.innerText('#clearTitle'), 'Clear history?');
  await p.click('#clearCancel');
  await p.click('#tab-files');
  assert.equal(await p.innerText('.file-name'), 'report.md');
  assert.match(await p.innerText('#filesMeta'), /1 item in Download\/WenZhuanMD/);
  await scan(p);
  await p.click('#tab-settings');
  await p.click('#clearHistoryBtn');
  await p.click('#clearConfirm');
  await p.click('#tab-files');
  await p.waitForSelector('#filesEmptyCleared');
  await scan(p);
  await p.evaluate(() => {
    window.Capacitor = {getPlatform: () => 'android', Plugins:{Doc2mdNative:{
      saveText: async () => { throw Object.assign(Error('private'),{code:'no_pending_file'}); },
    }}};
    window.__doc2md.openExternal({name:'source.md',text:'设置 {count}'});
  });
  await p.click('#mdViewerDownload');
  await p.waitForFunction(() => document.querySelector('#mdViewerStatus').textContent.includes('unavailable'));
  assert.doesNotMatch(await p.innerText('#mdViewerStatus'), /private|\p{Script=Han}/u);
  assert.equal((await p.innerText('#mdViewerBody')).trim(), '设置 {count}');
});

test('窄屏英文和加宽字距下操作可见，离线刷新仍为英文', async ctx => {
  const p = await open(ctx);
  await p.click('#tab-settings');
  await choose(p,'en');
  await p.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise(resolve =>
      navigator.serviceWorker.addEventListener('controllerchange', resolve, {once:true}));
  });
  await p.context().setOffline(true);
  await p.reload();
  assert.equal(await lang(p), 'en');
  await p.setViewportSize({width:320, height:720});
  await p.addStyleTag({content:'body, button { letter-spacing: .04em !important; }'});
  await p.click('#tab-settings');
  await p.click('#byoConfigBtn');
  await scan(p);
  await p.click('#tab-convert');
  await p.setInputFiles('#fileInput',[file('report.txt','hello'),file('notes.txt','world')]);
  await p.click('#selectAllBtn');
  await scan(p);
  for (const id of ['batchSave','batchCopy','batchClose']) {
    const visible = await p.locator('#'+id).evaluate(el => {
      const r = el.getBoundingClientRect();
      return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight &&
        el.contains(document.elementFromPoint(r.x+r.width/2, r.y+r.height/2));
    });
    assert.ok(visible, id);
  }
});

test('桥接延迟回读不能覆盖新选择或改写 Web 偏好', async ctx => {
  const p = await open(ctx, () => {
    let choice = 'zh-CN';
    window.Capacitor = {getPlatform: () => 'android', Plugins: {Doc2mdNative: {
      getLanguage() {
        if (!window.late) return new Promise(resolve => { window.late = () => resolve({ choice:'zh-CN' }); });
        return Promise.resolve({choice});
      },
      async setLanguage(data) { choice = data.choice; },
    }}};
  });
  await p.click('#tab-settings');
  await choose(p,'en');
  await p.waitForSelector('html[lang=en]');
  assert.equal(await p.evaluate(() => { window.late(); return localStorage.getItem('doc2md-language'); }), null);
  assert.equal(await lang(p),'en');
});
