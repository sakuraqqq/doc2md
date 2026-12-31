import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { launchBrowser } from './lib/browser.mjs';
import { startServer } from './lib/server.mjs';
import { buildZip, crc32 } from './lib/zipio.mjs';

const MB = 1024 * 1024;
const sample = (name) => readFileSync('tests/data/' + name);
const item = (name, value = 'ok') => ({ name, data: Buffer.from(value) });
const zip = (entries, name = '选入.zip') => ({ name, mimeType: 'application/zip', buffer: buildZip(entries) });

function edit(file, index, change) {
  const b = file.buffer;
  let p = b.readUInt32LE(b.length - 6);
  while (index--) p += 46 + b.readUInt16LE(p + 28) + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  const local = b.readUInt32LE(p + 42);
  change(b.subarray(p), b.subarray(local), b.subarray(local + 30 + b.readUInt16LE(local + 26)));
  return file;
}

function watch() {
  window.startHeartbeat = () => {
    window.beats = [];
    window.timer = setInterval(() => beats.push(performance.now()), 10);
    document
      .querySelector('#fileInput')
      .addEventListener('change', () => (window.start = performance.now()), { once: true });
  };
  window.endHeartbeat = () => {
    clearInterval(timer);
    const end = performance.now(),
      points = [start, ...beats.filter((b) => b > start), end];
    return {
      hz: ((points.length - 2) * 1000) / (end - start),
      gap: Math.max(...points.slice(1).map((p, i) => p - points[i])),
      duration: end - start,
    };
  };
  window.rows = [];
  window.progress = [];
  window.stats = { max: 0, inflates: 0, conversions: 0 };
  for (const key of ['Uint8Array', 'ArrayBuffer', 'DecompressionStream']) {
    if (!window[key]) continue;
    window[key] = new Proxy(window[key], {
      construct(target, args) {
        if (window.guard) {
          if (key === 'DecompressionStream') stats.inflates++;
          const n = typeof args[0] === 'number' ? args[0] : args[0]?.byteLength || 0;
          stats.max = Math.max(stats.max, n);
          if (n >= 1024 * 1024) throw Error('large allocation');
        }
        return Reflect.construct(target, args);
      },
    });
  }
  const read = Blob.prototype.arrayBuffer;
  Blob.prototype.arrayBuffer = function () {
    if (window.guard) {
      stats.max = Math.max(stats.max, this.size);
      if (this.size >= 1024 * 1024) throw Error('large read');
    }
    return read.call(this);
  };
}

async function select(page, files) {
  await page.setInputFiles('#fileInput', files);
  await page.waitForFunction(() => !document.body.classList.contains('is-busy'));
  return page.locator('#status').textContent();
}

test('ZIP 选择和拖放', async (t) => {
  const server = await startServer(process.cwd());
  t.after(() => server.close());
  const browser = await launchBrowser(chromium);
  t.after(() => browser.close());
  const html = readFileSync('index.html', 'utf8').replace(
    'function renderResult(file, result, retry) {',
    '$& window.rows.push({ display: file.name, retained: file instanceof Blob, result });'
  );
  assert.ok(html.includes('window.rows.push'));
  async function open(t, locale = 'zh-CN', init) {
    const page = await browser.newPage({ serviceWorkers: 'block', locale, viewport: { width: 390, height: 844 } });
    t.after(() => page.close());
    await page.addInitScript(watch);
    if (init) await page.addInitScript(init);
    await page.route(server.base + '/', (r) => r.fulfill({ contentType: 'text/html', body: html }));
    await page.goto(server.base);
    await page.evaluate(() => {
      new MutationObserver(() => progress.push(document.querySelector('#status').textContent)).observe(
        document.querySelector('#status'),
        { childList: true, subtree: true }
      );
      for (const key of ['Inflate', 'inflateSync', 'unzipSync']) {
        fflate[key] = new Proxy(fflate[key], {
          construct(target, args) {
            stats.inflates++;
            return Reflect.construct(target, args);
          },
          apply(target, self, args) {
            stats.inflates++;
            return Reflect.apply(target, self, args);
          },
        });
      }
    });
    return page;
  }

  await t.test('末项不安全或超额，整包在解压、转换和大读写前拒绝', async (t) => {
    const page = await open(t);
    await page.evaluate(() => {
      window.guard = true;
      __doc2md.registry.text = () => {
        stats.conversions++;
        return { markdown: 'unexpected' };
      };
    });
    const pair = () => zip([item('first.txt'), item('tail.bin')]);
    const cases = [
      '../x',
      'a/../x',
      '/x',
      'C:x',
      'dir/a:b.txt',
      'C:/x',
      '\\\\server\\f',
      'a\\b',
      'a\0b',
      'a\nb',
      'a\u007fb',
    ].map((name) => [zip([item('first.txt'), item(name)]), /路径/]);
    for (const n of [0x40000001, 0x80000000, 0xfffffffe]) {
      for (const both of [false, true])
        cases.push([
          edit(pair(), 1, (c, l) => {
            c.writeUInt32LE(n, 24);
            if (both) l.writeUInt32LE(n, 22);
          }),
          /200 MB/,
        ]);
    }
    cases.push(
      [edit(pair(), 1, (c) => c.writeUInt32LE(200 * MB, 24)), /200 MB/],
      [edit(pair(), 1, (c) => c.writeUInt32LE(0xa1ff0000, 38)), /符号链接/],
      [edit(pair(), 1, (c) => (c[8] |= 1)), /加密/],
      [edit(pair(), 1, (_, l) => (l[6] |= 1)), /加密/],
      [edit(pair(), 1, (_, l) => (l[30] = 47)), /路径/],
      [zip([item('first.txt'), ...Array.from({ length: 200 }, (_, i) => item(i % 2 ? 'd/' : 'x.bin'))]), /200 个/],
      [zip(Array.from({ length: 21 }, () => item('a.txt'))), /20 个/],
      [edit(pair(), 1, (c) => c.writeUInt16LE(1, c.length - 14)), /目录/],
      [zip([item('large.txt', randomBytes(2 * MB)), item('../end')]), /路径/]
    );
    for (const [input, reason] of cases) {
      await select(page, input);
      const { display, result } = await page.evaluate(() => rows.at(-1));
      assert.match(display, /选入.zip/);
      assert.match(result.error, reason);
      assert.equal(result.markdown, '');
      assert.ok(!result.meta.assets);
    }
    const stats = await page.evaluate(() => ({ ...window.stats, count: rows.length }));
    console.log('拒绝', stats);
    assert.equal(stats.count, cases.length);
    assert.equal(stats.conversions + stats.inflates, 0);
    assert.ok(stats.max > 0 && stats.max < MB);
    await select(page, pair());
    assert.equal(await page.evaluate(() => stats.conversions), 1);
    assert.ok(await page.evaluate(() => stats.inflates > 0));
  });

  await t.test('混合损坏、超限、跳过和正常条目，状态与产物一致', async (t) => {
    const page = await open(t);
    const file = zip(
      [
        'a.txt',
        'bad.txt',
        'crc.txt',
        'short.txt',
        'long.txt',
        'big.txt',
        'other.exe',
        '__MACOSX/x.txt',
        '.DS_Store',
        'd/',
        'inside.zip',
        'd/b.txt',
      ].map((name) => item(name, name))
    );
    edit(file, 1, (c, l, b) => (b[0] = 7));
    edit(file, 2, (c, l) => {
      c[16] ^= 1;
      l[14] ^= 1;
    });
    for (const [i, n] of [
      [3, 1],
      [4, 49 * MB],
      [5, 50 * MB + 1],
    ])
      edit(file, i, (c, l) => {
        c.writeUInt32LE(n, 24);
        l.writeUInt32LE(n, 22);
      });
    await page.evaluate(() => (window.guard = true));
    const status = await select(page, file);
    const { rows, progress, stats } = await page.evaluate(() => ({ rows, progress, stats }));
    console.log('混合', status, stats);
    assert.match(status, /2 成功.*4 失败.*6 跳过/);
    assert.match(await page.locator('#resultsCount').textContent(), /2 成功.*4 失败.*6 跳过/);
    assert.ok(progress.some((s) => s.includes('12/12') && s.includes('d/b.txt')));
    assert.equal(rows.length, 12);
    assert.deepEqual(rows.map((r) => r.result.markdown).filter(Boolean), ['a.txt', 'd/b.txt']);
    for (const [i, reason] of [
      /损坏/,
      /校验/,
      /长度/,
      /长度/,
      /50 MB/,
      /不支持/,
      /系统/,
      /系统/,
      /目录/,
      /嵌套/,
    ].entries()) {
      const { display, result } = rows[i + 1];
      assert.match(display, /选入.zip/);
      assert.match(result.error, reason);
      assert.equal(result.markdown, '');
      assert.ok(!result.meta.assets);
    }
    assert.ok(rows.every((r) => !r.retained && r.display.includes('选入.zip')));
    assert.equal(stats.inflates, 6);
    assert.ok(stats.max < MB);
  });

  await t.test('六类文件和错误、附件、截断与独立转换逐字节一致，主线程心跳', async (t) => {
    const page = await open(t);
    const names = [
      'sample.pdf',
      'sample-images.docx',
      'real-big.xlsx',
      'real-multisheet.xlsx',
      'sample.png',
      'sample.txt',
      'sample.html',
      'sample-corrupt-xlsx.xlsx',
    ];
    await page.evaluate(async (names) => {
      window.direct = [];
      for (const name of names) {
        const blob = await (await fetch('/tests/data/' + name)).blob();
        direct.push(await __doc2md.convert(new File([blob], name, { type: blob.type })));
      }
      startHeartbeat();
    }, names);
    await select(page, zip(names.map((n) => item('word/' + n, sample(n)))));
    const result = await page.evaluate(async () => {
      const heart = endHeartbeat();
      const digest = async (b) =>
        Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b)))
          .map((n) => n.toString(16).padStart(2, '0'))
          .join('');
      async function snapshot({ markdown, meta, error }) {
        const { elapsedMs, assets = [], ...rest } = meta;
        const images = [];
        for (const a of assets) {
          const data = await a.blob.arrayBuffer();
          images.push([a.name, a.type, a.blob.type, await digest(data), Array.from(new Uint8Array(data))]);
        }
        return { markdown, ...rest, error, images };
      }
      const expected = await Promise.all(direct.map(snapshot));
      const actual = await Promise.all(rows.map((r) => snapshot(r.result)));
      return {
        ...heart,
        summaries: actual.map((r) => [r.name, r.backend, r.images.map((i) => i.slice(0, 4)), r.truncated]),
        equal: expected.map((v, i) => JSON.stringify(v) === JSON.stringify(actual[i])),
        count: actual.length,
        errors: actual.map((r) => !!r.error),
      };
    });
    console.log(JSON.stringify(result));
    assert.equal(result.count, names.length);
    assert.ok(result.equal.every(Boolean));
    assert.deepEqual(
      result.errors,
      names.map((n) => n.includes('corrupt'))
    );
    assert.equal(result.summaries[1][2].length, 2);
    assert.equal(result.summaries[3][3], true);
    assert.ok(result.hz >= 10 && result.gap < 1000);
  });

  await t.test('同包、跨包完全同名，预览复制、下载、批量保存与历史互不覆盖', async (t) => {
    const page = await open(t);
    assert.match(await page.getAttribute('#fileInput', 'accept'), /\.zip/);
    const name = 'dir/a?b.txt';
    await select(page, [zip([item(name, 'first'), item(name, 'second')]), zip([item(name, 'third')])]);
    assert.deepEqual(await page.locator('.result-row textarea').evaluateAll((list) => list.map((el) => el.value)), [
      'first',
      'second',
      'third',
    ]);
    await page.evaluate(() =>
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (v) => (window.copied = v) } })
    );
    await page.locator('.row-preview').first().click();
    assert.match(await page.innerText('#mdViewerBody'), /first/);
    await page.click('#mdViewerCopy');
    assert.equal(await page.evaluate(() => window.copied), 'first');
    const download = page.waitForEvent('download');
    await page.click('#mdViewerDownload');
    const dl = await download;
    assert.equal(readFileSync(await dl.path(), 'utf8'), 'first');
    await page.keyboard.press('Escape');
    await page.evaluate(async () => {
      const h = __doc2md.history;
      h.__reset();
      h.__setBackend('memory', { json: '' });
      await h.load();
      window.saved = [];
      window.Capacitor = {
        getPlatform: () => 'android',
        Plugins: {
          Doc2mdNative: {
            saveText: async ({ filename, text }) => {
              saved.push([filename, text]);
              return { filename, bytes: text.length, uri: 'content://test/' + filename };
            },
          },
        },
      };
    });
    await page.click('#selectAllBtn');
    await page.click('#batchSave');
    await page.waitForFunction(() => !document.querySelector('#batchSave').disabled);
    const { saved, history } = await page.evaluate(() => ({ saved, history: __doc2md.history.getState().records }));
    assert.deepEqual(
      saved.map((r) => r[1]),
      ['first', 'second', 'third']
    );
    assert.equal(saved[0][0], dl.suggestedFilename());
    assert.equal(new Set(saved.map((r) => r[0])).size, 3);
    for (const [n] of saved) assert.match(n, /^[^\\/:*?"<>|]+\.md$/);
    assert.deepEqual(history.map((r) => r.name).sort(), saved.map((r) => r[0]).sort());
  });

  await t.test('BYO 已开启，包内图片含改后缀均仅本地，独立图片仍逐图确认', async (t) => {
    const page = await open(t, 'zh-CN', () => {
      localStorage.setItem(
        'doc2md-byo',
        JSON.stringify({ base: 'https://example.invalid/v1', key: crypto.randomUUID(), model: 'vision', enabled: true })
      );
      window.questions = [];
      window.confirm = (s) => {
        questions.push(s);
        return true;
      };
    });
    const sent = [];
    await page.route('**/*', (r) => {
      const url = new URL(r.request().url());
      if (url.origin === server.base) return r.continue();
      sent.push([url.origin, r.request().method()]);
      return r.fulfill({ json: { choices: [{ message: { content: 'ok' } }] } });
    });
    const png = sample('sample.png');
    await select(page, zip([item('img.png', png), item('other.txt', png)]));
    assert.deepEqual(await page.evaluate(() => rows.map((r) => r.result.meta.backend)), ['tesseract', 'tesseract']);
    assert.deepEqual(await page.evaluate(() => questions), []);
    assert.deepEqual(sent, []);
    await select(page, { name: 'alone.png', mimeType: 'image/png', buffer: png });
    assert.equal(await page.evaluate(() => questions.length), 1);
    assert.deepEqual(sent, [['https://example.invalid', 'POST']]);
    assert.equal(await page.evaluate(() => rows.at(-1).result.meta.backend), 'byo');
  });

  await t.test('英文拖放、STORE、嵌套、空包及 fflate 回退', async (t) => {
    const page = await open(t, 'en');
    await page.evaluate(() => {
      window.DecompressionStream = undefined;
      const transfer = new DataTransfer();
      transfer.items.add(
        new File(
          [
            fflate.zipSync({
              'a.txt': [fflate.strToU8('stored'), { level: 0 }],
              'b.txt': fflate.strToU8('deflated'),
              'nested.zip': fflate.zipSync({ 'secret.txt': fflate.strToU8('hidden') }),
            }),
          ],
          'drop.ZIP'
        )
      );
      window.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer }));
    });
    await page.waitForFunction(() => !document.body.classList.contains('is-busy'));
    assert.deepEqual(await page.evaluate(() => rows.map((r) => r.result.markdown)), ['stored', 'deflated', '']);
    assert.match(await page.innerText('#resultsCount'), /2 succeeded.*0 failed.*1 skipped/i);
    assert.match(await page.innerText('.row-error'), /nested/i);
    await select(page, zip([]));
    assert.match(await page.locator('.row-error').last().innerText(), /empty/i);
  });

  await t.test('200 条、20 个文档、200 MB 均含上限，单条 50 MB 允许校验', async (t) => {
    const page = await open(t);
    const entries = Array.from({ length: 200 }, (_, i) => item(i < 20 ? 'test.txt' : 'd/', ''));
    const file = zip(entries);
    for (let i = 0; i < 4; i++)
      edit(file, i, (c, l) => {
        c.writeUInt32LE(50 * MB, 24);
        l.writeUInt32LE(50 * MB, 22);
      });
    const status = await select(page, file);
    assert.match(status, /0 成功.*20 失败.*180 跳过/);
    assert.equal(await page.locator('.result-row').count(), 200);
    assert.match(await page.locator('.row-error').first().innerText(), /长度/);
  });

  await t.test('50 MB 包边界，单选与混合导入，普通 Office 不展开', async (t) => {
    const page = await open(t);
    await page.evaluate(async () => {
      const packed = fflate.zipSync({ 'a.txt': fflate.strToU8('limit') });
      const view = new DataView(packed.buffer, packed.byteOffset);
      const at = view.getUint32(packed.length - 6, true);
      const block = new Blob([new Uint8Array(1024 * 1024)]);
      const pad = new Blob(Array(50).fill(block)).slice(packed.length);
      view.setUint32(packed.length - 6, at + pad.size, true);
      const input = document.getElementById('fileInput');
      input.multiple = false;
      window.guard = true;
      for (const extra of ['', 'x']) {
        const dt = new DataTransfer();
        dt.items.add(new File([packed.subarray(0, at), pad, extra, packed.subarray(at)], 'limit.zip'));
        input.files = dt.files;
        input.dispatchEvent(new Event('change'));
        while (document.body.classList.contains('is-busy')) await new Promise((r) => setTimeout(r, 10));
      }
      input.multiple = true;
      window.guard = false;
    });
    assert.deepEqual(await page.evaluate(() => rows.map((r) => r.result.markdown)), ['limit', '']);
    assert.match(await page.locator('.row-error').innerText(), /50 MB/);
    assert.ok(await page.evaluate(() => stats.max < 1024 * 1024 && stats.inflates === 1));
    const office = ['sample.docx', 'sample.xlsx'].map((name) => ({
      name,
      mimeType: 'application/zip',
      buffer: sample(name),
    }));
    await select(page, [...office, zip([item('xl/one.txt'), item('word/two.txt')])]);
    assert.deepEqual(await page.evaluate(() => rows.slice(2).map((r) => r.result.meta.type)), [
      'docx',
      'xlsx',
      'text',
      'text',
    ]);
  });

  await t.test('低报长度即使前缀 CRC 正确也拒绝，失败输出计入累计实际预算', async (t) => {
    const page = await open(t);
    // 四个实体各展开 50 MiB。首件少报一字节，末尾再放一个容得下声明预算的文件。
    const data = Buffer.alloc(50 * MB, 65);
    const file = zip([...Array.from({ length: 4 }, () => ({ name: 'large.txt', data })), item('end.txt', 'z')]);
    const prefix = crc32(data.subarray(1));
    edit(file, 0, (c, l) => {
      c.writeUInt32LE(data.length - 1, 24);
      l.writeUInt32LE(data.length - 1, 22);
      c.writeUInt32LE(prefix, 16);
      l.writeUInt32LE(prefix, 14);
    });
    for (const i of [1, 2, 3])
      edit(file, i, (c, l) => {
        c[16] ^= 1;
        l[14] ^= 1;
      });
    await page.evaluate(() => {
      window.guard = true;
      startHeartbeat();
    });
    await select(page, file);
    const result = await page.evaluate(() => {
      return {
        stats,
        ...endHeartbeat(),
        errors: rows.map((r) => r.result.error),
        empty: rows.every((r) => !r.result.markdown && !r.result.meta.assets),
      };
    });
    console.log('实际累计', JSON.stringify(result));
    assert.equal(result.stats.inflates, 4);
    assert.ok(result.empty && result.stats.max < MB);
    assert.deepEqual(result.errors, [
      'ZIP 条目长度不符',
      ...Array(3).fill('ZIP 条目校验失败'),
      'ZIP 解压总量超过 200 MB',
    ]);
    assert.ok(result.hz >= 10 && result.gap < 1000);
    await select(page, zip([item('unrelated.txt')]));
    assert.equal(await page.evaluate(() => rows.at(-1).result.markdown), 'ok');
  });

  await t.test('存储条目和数据描述符均需实测长度、CRC，坏本地头不挡下一件', async (t) => {
    const page = await open(t);
    await page.evaluate(() => {
      const files = Object.fromEntries(
        ['body.txt', 'wrong.txt', 'small.txt', 'local.txt', 'normal.txt'].map((name) => [name, fflate.strToU8('ok')])
      );
      const z = fflate.zipSync(files, { level: 0 });
      const d = new DataView(z.buffer, z.byteOffset);
      let p = d.getUint32(z.length - 6, true);
      for (let i = 0; i < 5; i++) {
        const local = d.getUint32(p + 42, true);
        if (i === 0) z[local + 30 + d.getUint16(local + 26, true)] ^= 1;
        if (i === 1) {
          z[p + 8] |= 8;
          z[local + 6] |= 8;
          z[p + 16] ^= 1;
        }
        if (i === 2) {
          d.setUint32(p + 24, 1, true);
          d.setUint32(local + 22, 1, true);
        }
        if (i === 3) z[local] = 0;
        p += 46 + d.getUint16(p + 28, true);
      }
      const dt = new DataTransfer();
      dt.items.add(new File([z], 'stored.zip'));
      window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt }));
    });
    await page.waitForFunction(() => !document.body.classList.contains('is-busy'));
    assert.deepEqual(await page.evaluate(() => rows.map((r) => r.result.error || r.result.markdown)), [
      'ZIP 条目校验失败',
      'ZIP 条目校验失败',
      'ZIP 条目长度不符',
      'ZIP 条目损坏',
      'ok',
    ]);
  });

  await t.test('归档按后缀预筛，未知后缀和无后缀只计入总量，不提取或占用文档名额', async (t) => {
    const page = await open(t);
    const docs = Array.from({ length: 20 }, (_, i) => item(i + '.TXT'));
    await page.evaluate(() => (window.guard = true));
    const status = await select(page, zip([item('doc.bin', 'renamed-ok'), item('nodot', 'nodot-ok'), ...docs]));
    assert.match(status, /20 成功.*0 失败.*2 跳过/);
    assert.equal(await page.evaluate(() => stats.inflates), 20);
    for (const error of await page.locator('.row-error').allTextContents()) assert.match(error, /不支持/);
    const direct = await page.evaluate(async () => {
      const results = [];
      for (const name of ['doc.bin', 'nodot']) results.push((await __doc2md.convert(new File(['ok'], name))).markdown);
      return results;
    });
    assert.deepEqual(direct, ['ok', 'ok']);
  });

  await t.test('文件名编码标志与 CP437，损坏的 UTF-8 和危险路径仍在解压前拒绝', async (t) => {
    const page = await open(t);
    await page.evaluate(() => (window.guard = true));
    function encoded(name, flags, change) {
      return edit(zip([item('first.txt'), item(name, '正文')]), 1, (c, l) => {
        c.writeUInt16LE(flags, 8);
        l.writeUInt16LE(flags, 6);
        change(c.subarray(46), l.subarray(30));
      });
    }
    const accent = (c, l) => {
      c[0] = l[0] = 0x82;
    };
    for (const file of [
      encoded('a.txt', 0x800, accent),
      encoded('a/../b.txt', 0, accent),
      encoded('a/b.txt', 0, (c, l) => { accent(c, l); l[1] = 92; }),
      encoded('a\u202e.txt', 0, () => {}),
    ]) {
      await select(page, file);
      assert.equal(await page.evaluate(() => stats.inflates), 0);
      assert.equal(await page.evaluate(() => rows.at(-1).result.markdown), '');
      assert.match(await page.evaluate(() => rows.at(-1).result.error), /目录|路径/);
    }
    await select(page, encoded('a.txt', 0, accent));
    assert.match(await page.locator('.result-row .name').last().innerText(), /é\.txt$/);
    assert.equal(await page.evaluate(() => rows.at(-1).result.markdown), '正文');
    await select(page, encoded('中文.txt', 0, () => {}));
    assert.match(await page.locator('.result-row .name').last().innerText(), /中文\.txt$/);
    await select(page, encoded('a.txt', 0, (c, l) => { accent(c, l); l[0] = 0x81; }));
    assert.match(await page.evaluate(() => rows.at(-1).result.error), /条目损坏/);
    assert.equal(await page.evaluate(() => stats.inflates), 5);
  });
});
