import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from '@playwright/test';
import { launchBrowser } from './lib/browser.mjs';
import { startServer } from './lib/server.mjs';

const base = 'https://vision.example/v1';
const endpoint = base + '/chat/completions';
const legacy = enabled => ({ base, model: 'vision', key: randomUUID(), enabled });

// 仅在测试进程内保留模拟的原生状态，页面重载不能借用上次的 JS 变量。
async function open(t, browser, origin, options = {}) {
  const page = await browser.newPage({ serviceWorkers: 'block' });
  t.after(() => page.close());
  const state = { record: options.record, writes: 0, clears: 0, reads: 0, requests: 0, cancels: 0, external: 0 };
  await page.route('**/*', route => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    state.external++;
    return route.abort();
  });
  const view = () => {
    if (!state.record) return { config: null };
    const { base, model, enabled, key, revision } = state.record;
    return { config: { base, model, enabled, revision, hint: key ? '••••' + (key.length > 4 ? key.slice(-4) : '') : '' } };
  };
  await page.exposeFunction('bridge', (method, data) => {
    const old = state.record;
    if (method === 'read') {
      state.reads++;
      if (options.corrupt && old) throw Error('unreadable');
      return view();
    }
    if (method === 'write') {
      state.writes++;
      if (options.failWrite || (old && data.revision !== old.revision)) throw Error('write failed');
      const key = Object.hasOwn(data, 'key') ? data.key : old?.key;
      state.record = { ...data, key, revision: randomUUID() };
      if (options.lostReply) throw Error('interrupted');
      if (options.volatileWrite) {
        const reply = view();
        state.record = null;
        return reply;
      }
      return view();
    }
    if (method === 'clear') {
      state.clears++;
      state.clearRevision = data?.revision;
      if (!data?.recover && data?.revision !== old?.revision) throw Error('stale');
      if (options.failClear) throw Error('clear failed');
      state.record = null;
      return { cleared: true };
    }
    if (method === 'cancel') {
      if (data.requestId && data.requestId === state.requestId) state.cancels++;
      return {};
    }
    state.requests++;
    state.requestId = data.requestId;
    if (!old.enabled || data.revision !== old.revision || data.url !== old.endpoint ||
        data.method !== 'POST' || data.disableRedirects !== true || data.data?.model !== old.model ||
        !data.data?.messages[0]?.content[0]?.image_url?.url.startsWith('data:image/png;base64,') ||
        (old.key && JSON.stringify(data).includes(old.key))) throw Error('invalid request');
    return { status: 200, data: { choices: [{ message: { content: 'ok' } }] } };
  });
  await page.addInitScript(({ web, missing, seed, fault }) => {
    const first = !sessionStorage.seen;
    sessionStorage.seen = 'yes';
    const name = 'doc2md-byo';
    if (first && seed) localStorage.setItem(name, JSON.stringify(seed));
    window.probe = { prompts: [], writes: 0, reads: 0 };
    window.confirm = msg => { probe.prompts.push(msg); return true; };
    const { setItem, removeItem } = Storage.prototype;
    Storage.prototype.setItem = function (k, v) {
      if (k === name) probe.writes++;
      return setItem.call(this, k, v);
    };
    Storage.prototype.removeItem = function (k) {
      if (first && fault === 'remove' && k === name) throw Error('remove failed');
      return removeItem.call(this, k);
    };
    if (web) return;
    const plugin = {};
    for (const method of ['read', 'write', 'clear', 'request', 'cancel']) {
      plugin[method + 'Byo'] = async data => {
        if (method === 'read') probe.reads++;
        if (first && fault === method && !probe.resume) await new Promise(r => { probe.resume = r; });
        const response = await bridge(method, data);
        if (method === 'request' && probe.hold) await new Promise(r => { probe.reply = r; });
        return response;
      };
    }
    window.Capacitor = { getPlatform: () => 'android', Plugins: missing ? {} : { Doc2mdNative: plugin } };
  }, { seed: options.seed, web: options.web, missing: options.missing, fault: options.fault });
  await page.goto(origin);
  if (!options.web && !options.missing) assert.ok(await page.evaluate(() => probe.reads > 0), 'Android 未主动读取原生配置');
  return { page, state };
}

const click = (page, id) => page.evaluate(id => document.getElementById('byo' + id).click(), id);
const wait = (page, fn) => page.waitForFunction(fn, null, { timeout: 5000 });
const error = page => wait(page, () => /失败|无法|不可用|异常|重试|损坏|未完成|未保存/.test(byoStatus.textContent));
const save = page => page.evaluate(base => {
  byoBase.value = base;
  byoModel.value = 'new-model';
  byoKey.value = crypto.randomUUID();
  byoSave.click();
}, base);
const convert = page => page.evaluate(async () => {
  const blob = await (await fetch('/tests/data/sample.png')).blob();
  const result = await window.__doc2md.convert(new File([blob], 'sample.png', { type: blob.type }));
  return result.meta.backend;
});
const noPlaintext = async page => assert.ok(await page.evaluate(() =>
  localStorage.getItem('doc2md-byo') === null && !probe.writes && !byoKey.value));

test('BYO 配置存储与原生请求', async t => {
  const browser = await launchBrowser(chromium);
  const server = await startServer(import.meta.dirname + '/..');
  t.after(() => browser.close());
  t.after(() => server.close());
  const setup = (sub, options) => open(sub, browser, server.base, options);

  await t.test('默认不创建配置，网页与 Android 分别说明保护边界', async sub => {
    const { page, state } = await setup(sub);
    assert.match(await page.locator('#byoPanel').textContent(), /Keystore/i);
    await noPlaintext(page);
    assert.deepEqual([state.writes, state.clears, state.requests, state.external], [0, 0, 0, 0]);
    const web = await setup(sub, { web: true });
    assert.match(await web.page.locator('#byoPanel').textContent(), /未加密/);
    await save(web.page);
    assert.ok(await web.page.evaluate(() => !!JSON.parse(localStorage.getItem('doc2md-byo'))?.key));
  });

  for (const enabled of [true, false]) {
    await t.test('迁移、重载与掩码保留，初始开关为 ' + enabled, async sub => {
      const seed = legacy(enabled);
      const { page, state } = await setup(sub, { seed });
      await wait(page, () => !localStorage.getItem('doc2md-byo'));
      assert.ok(state.record?.key === seed.key && state.record.endpoint === endpoint);
      await page.reload();
      await wait(page, () => byoKey.placeholder.startsWith('••••'));
      assert.ok(await page.evaluate(tail => byoKey.placeholder === '••••' + tail, seed.key.slice(-4)));
      assert.equal(await page.locator('#byoSwitch').getAttribute('aria-checked'), String(enabled));
      assert.equal(await page.inputValue('#byoBase'), base);
      assert.equal(await page.inputValue('#byoModel'), seed.model);
      assert.equal(state.writes, 1);
      await noPlaintext(page);
      assert.equal(await convert(page), enabled ? 'byo' : 'tesseract');
      assert.equal(state.requests, Number(enabled));
      assert.equal(await page.evaluate(() => probe.prompts.length), Number(enabled));
      assert.equal(state.external, 0);
    });
  }

  for (const fault of ['failWrite', 'lostReply', 'remove']) {
    await t.test('中断保留旧值，重启只补齐未完成步骤 ' + fault, async sub => {
      const seed = legacy(true);
      const options = { seed, fault, [fault]: true };
      const { page, state } = await setup(sub, options);
      await error(page);
      assert.ok(await page.evaluate(seed => !probe.writes &&
        localStorage.getItem('doc2md-byo') === JSON.stringify(seed), seed));
      assert.equal(!!state.record, fault !== 'failWrite');
      options[fault] = false;
      await page.reload();
      await wait(page, () => !localStorage.getItem('doc2md-byo') && byoSwitch.getAttribute('aria-checked') === 'true');
      assert.equal(state.writes, fault === 'failWrite' ? 2 : 1);
      assert.ok(state.record.key === seed.key);
      await noPlaintext(page);
    });
  }

  await t.test('原生已更新时残留旧值不得覆盖新配置或重新开启', async sub => {
    const record = { ...legacy(false), endpoint, revision: randomUUID(), model: 'updated' };
    const { page, state } = await setup(sub, { seed: legacy(true), record });
    await wait(page, () => byoModel.value === 'updated' && !localStorage.getItem('doc2md-byo'));
    assert.equal(state.writes, 0);
    assert.equal(await page.locator('#byoSwitch').getAttribute('aria-checked'), 'false');
    await noPlaintext(page);
  });

  await t.test('迁移不能以写入回执代替已提交配置的读取', async sub => {
    const seed = legacy(true);
    const { page, state } = await setup(sub, { seed, volatileWrite: true });
    await wait(page, () => !byoClear.disabled);
    assert.ok(await page.evaluate(seed => localStorage.getItem('doc2md-byo') === JSON.stringify(seed), seed));
    assert.equal(state.writes, 1);
    assert.ok(!state.record);
    await error(page);
  });

  await t.test('原生存储缺失或拒写都不能新增明文', async sub => {
    for (const options of [{ missing: true }, { failWrite: true }]) {
      const { page, state } = await setup(sub, options);
      if (!options.missing) await wait(page, () => !byoSave.disabled);
      await save(page);
      assert.ok(await page.evaluate(() => !probe.writes && !localStorage.getItem('doc2md-byo')));
      await error(page);
      assert.equal(state.requests, 0);
      if (options.failWrite) assert.equal(state.writes, 1);
    }
  });

  await t.test('密文损坏时保持离线，清除两端后允许重新配置', async sub => {
    const { page, state } = await setup(sub, { record: legacy(true), corrupt: true, seed: legacy(true) });
    await error(page);
    assert.equal(await convert(page), 'tesseract');
    assert.equal(state.writes, 0);
    assert.equal(await page.evaluate(() => probe.prompts.length), 0);
    await click(page, 'Clear');
    await wait(page, () => !byoSave.disabled && !localStorage.getItem('doc2md-byo'));
    assert.equal(state.clears, 1);
    assert.ok(!state.record);
    await save(page);
    await wait(page, () => byoKey.placeholder.startsWith('••••'));
    assert.ok(state.record.key && !state.record.enabled);
    await noPlaintext(page);
  });

  await t.test('同端点留空保留密钥，换端不继承，再清除不复活', async sub => {
    const seed = legacy(true);
    const { page, state } = await setup(sub, { seed });
    await wait(page, () => !localStorage.getItem('doc2md-byo') && !byoSave.disabled);
    await page.evaluate(() => { byoModel.value = 'other'; byoSave.click(); });
    await wait(page, () => !byoSave.disabled && byoSummary.textContent.includes('other'));
    assert.ok(state.record.key === seed.key && state.record.enabled);
    await page.evaluate(() => { byoBase.value = 'https://other.example/v1'; byoSave.click(); });
    await wait(page, () => !byoSave.disabled && byoSwitch.getAttribute('aria-checked') === 'false');
    assert.ok(state.record.key === '' && !state.record.enabled);
    await save(page);
    await wait(page, () => byoKey.placeholder.startsWith('••••') && !byoClear.disabled);
    await click(page, 'Clear');
    await wait(page, () => !byoBase.value && !byoModel.value && !byoKey.placeholder.startsWith('••••'));
    assert.ok(!state.record);
    await page.reload();
    assert.equal(await page.inputValue('#byoBase'), '');
    await noPlaintext(page);
  });

  await t.test('延迟保存时禁止重复提交，连续切换按最后一次操作生效', async sub => {
    const { page, state } = await setup(sub, { fault: 'write' });
    await wait(page, () => !byoSave.disabled);
    await save(page);
    await wait(page, () => !!probe.resume);
    assert.ok(await page.evaluate(() => !byoKey.value && byoSave.disabled && !byoSwitch.disabled));
    await page.evaluate(() => {
      byoSave.click();
      byoSwitch.click();
      byoSwitch.click();
      byoSwitch.click();
      probe.resume();
    });
    await wait(page, () => !byoSave.disabled && byoSwitch.getAttribute('aria-checked') === 'true');
    assert.ok(state.record.key && state.record.enabled);
    await page.reload();
    await wait(page, () => byoSwitch.getAttribute('aria-checked') === 'true');
    await noPlaintext(page);
  });

  await t.test('旧页面的清除不能删除其他实例刚提交的新版本', async sub => {
    const { page, state } = await setup(sub, { record: { ...legacy(true), endpoint, revision: randomUUID() } });
    await wait(page, () => byoSwitch.getAttribute('aria-checked') === 'true');
    const previous = state.record.revision;
    const updated = { ...legacy(false), endpoint, revision: randomUUID() };
    state.record = updated;
    await page.evaluate(() => { byoClear.click(); byoClear.click(); });
    await wait(page, () => !byoClear.disabled && byoSwitch.getAttribute('aria-checked') === 'false');
    assert.ok(state.clearRevision === previous && state.record === updated);
    await error(page);
  });

  await t.test('清除原生配置失败后不报告成功，仍可重试', async sub => {
    const options = { record: { ...legacy(true), endpoint, revision: randomUUID() }, failClear: true };
    const { page, state } = await setup(sub, options);
    await wait(page, () => byoSwitch.getAttribute('aria-checked') === 'true');
    await click(page, 'Clear');
    await error(page);
    assert.ok(state.record && state.clears === 1);
    assert.equal(await page.locator('#byoSwitch').getAttribute('aria-checked'), 'false');
    options.failClear = false;
    await click(page, 'Clear');
    await wait(page, () => /已清除/.test(byoStatus.textContent));
    assert.ok(!state.record && state.clears === 2);
    await noPlaintext(page);
  });

  await t.test('冷启动等待配置，关闭立即终止在途请求，迟到回执不能覆盖清除', async sub => {
    const record = { ...legacy(true), endpoint, revision: randomUUID() };
    const { page, state } = await setup(sub, { record, fault: 'read' });
    assert.ok(await page.evaluate(() => byoSave.disabled && byoSwitch.disabled && byoBase.disabled));
    await page.evaluate(async () => {
      const blob = await (await fetch('/tests/data/sample.png')).blob();
      probe.first = window.__doc2md.convert(new File([blob], 'sample.png', { type: blob.type }));
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    });
    assert.equal(await page.evaluate(() => probe.prompts.length), 0);
    await wait(page, () => !!probe.resume);
    await page.evaluate(() => probe.resume());
    assert.equal(await page.evaluate(async () => (await probe.first).meta.backend), 'byo');
    await page.evaluate(() => { probe.hold = true; });
    const second = convert(page);
    await wait(page, () => !!probe.reply);
    await page.evaluate(() => {
      const plugin = Capacitor.Plugins.Doc2mdNative;
      const write = plugin.writeByo;
      plugin.writeByo = async data => {
        await new Promise(r => { probe.finish = r; });
        return write(data);
      };
      byoSwitch.click();
    });
    await wait(page, () => !!probe.finish);
    await click(page, 'Clear');
    await page.evaluate(() => { probe.reply(); probe.finish(); });
    assert.equal(await second, 'tesseract');
    assert.equal(state.cancels, 1);
    await wait(page, () => !byoBase.value && !byoKey.placeholder.startsWith('••••'));
    assert.ok(!state.record);
    assert.equal(state.clears, 1);
    await noPlaintext(page);
  });
});
