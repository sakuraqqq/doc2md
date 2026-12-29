import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { launchBrowser } from './lib/browser.mjs';
import { buildZip } from './lib/zipio.mjs';
import { startServer } from './lib/server.mjs';

// 两个随附库都会缓存构造器。必须在页面脚本之前安装，所有超限请求在委托前抛错。
function installGuard() {
  window.requests = [];
  for (const ctor of ['Uint8Array', 'ArrayBuffer']) {
    window[ctor] = new Proxy(window[ctor], {
      construct(target, args) {
        const arg = args[0];
        const bytes = typeof arg === 'number' ? arg : arg?.byteLength ?? arg?.length ?? 0;
        const delegated = bytes <= 64 * 1024 * 1024 && bytes !== window.blockSize;
        const site = new Error().stack.split('\n')[2].trim();
        window.requests.push({ ctor, bytes, site, delegated });
        if (!delegated) throw new Error('allocation blocked');
        return Reflect.construct(target, args);
      },
    });
  }
}

async function exercise(path) {
  const { unpackDocx } = await import('/src/docx-archive.js');
  const { readDocument } = await import('/src/docx-parts.js');
  const { openOfficeFile } = await import('/src/office-file.js');
  const { readArchive } = await import('/src/office-worker.js');
  const { xlsxFallback, zipDirectory } = await import('/src/xlsx.js');
  const excel = path === 'xlsxFallback';
  const sample = await fetch('/tests/data/sample.' + (excel ? 'xlsx' : 'docx'));
  const parts = fflate.unzipSync(new Uint8Array(await sample.arrayBuffer()));
  const name = excel ? 'xl/worksheets/sheet1.xml' : 'word/document.xml';
  // 将目标放在首项，补一个存储条目使整包足以命中区间读取。
  const original = fflate.zipSync({ [name]: parts[name], ...parts, pad: [new Uint8Array(1100000), { level: 0 }] });
  const rows = [];
  for (const size of [0, 0x40000001, 0x80000000, 0xfffffffe]) {
    for (const both of size ? [false, true] : [false]) {
      const bytes = original.slice();
      const view = new DataView(bytes.buffer);
      const central = view.getUint32(bytes.length - 6, true);
      if (size) view.setUint32(central + 24, size, true);
      if (both) view.setUint32(22, size, true);
      const tail = bytes.subarray(-65557);
      const { entries } = zipDirectory(tail, bytes.length - tail.length);
      const file = new File([bytes], 'test.docx');
      const source = { file, entries };
      const messages = window.messages = [];
      window.requests = [];
      let ok = false, error = '';
      try {
        if (excel) ok = (await xlsxFallback(bytes)).backend === 'read-excel-file';
        else if (path === 'unpackDocx') ok = !!unpackDocx(bytes).xml.byteLength;
        else if (path === 'readDocument') ok = !!(await readDocument(openOfficeFile(source))).xml.byteLength;
        else {
          ok = !!(await readArchive(undefined, source))?.xml.byteLength;
          error = messages[0]?.message || '';
        }
      } catch (e) { error = e.message; }
      const { name: first, method, uncompSize } = entries[0];
      rows.push({ path, size, both, target: first === name && method === 8 && uncompSize === (size || parts[name].length),
        ok, error, requests: window.requests });
    }
  }
  return rows;
}

test('Office ZIP 大尺寸声明在分配前检查', async t => {
  const server = await startServer(fileURLToPath(new URL('../', import.meta.url)));
  t.after(() => server.close());
  const browser = await launchBrowser(chromium);
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.addInitScript(installGuard);
  // 只暴露实际 Worker 的读包函数，消息留在受守卫保护的同一环境。
  const worker = readFileSync(new URL('../src/office-worker.js', import.meta.url), 'utf8');
  await page.route('**/src/office-worker.js', route => route.fulfill({
    contentType: 'text/javascript',
    body: 'const self = { addEventListener() {}, postMessage(m) { window.messages.push(m); } };\n' +
      worker + '\nexport { readArchive };',
  }));
  await page.goto(server.base);
  for (const path of ['unpackDocx', 'readDocument', 'readArchive', 'xlsxFallback']) {
    await t.test(path, async () => {
      const rows = await page.evaluate(exercise, path);
      if (process.env.ZIP_ALLOCATION_TRACE) console.log(JSON.stringify(rows));
      assert.equal(rows.length, 7);
      for (const row of rows) {
        assert.ok(row.target);
        if (!row.size) assert.ok(row.requests.some(r => r.delegated && r.bytes > 0));
        assert.deepEqual(row.requests.filter(r => !r.delegated), []);
        assert.equal(row.ok, !row.size);
        if (row.size) assert.match(row.error, {
          unpackDocx: /zip 解压失败/, readDocument: /ZIP 条目长度不符/,
          readArchive: /zip 解压失败/, xlsxFallback: /Excel 文档（zip\/解析失败）/,
        }[path]);
      }
    });
  }

  await t.test('合法大条目可读，CRC 损坏时不得先分配完整条目', async () => {
    const length = 32 * 1024 * 1024 + 1;
    const zip = buildZip([
      { name: 'word/document.xml', data: Buffer.from('<doc/>') },
      { name: 'extra', data: Buffer.alloc(length, 7) },
    ]);
    const rows = await page.evaluate(async ({ data, length }) => {
      const { unpackDocx } = await import('/src/docx-archive.js');
      const { readDocument } = await import('/src/docx-parts.js');
      const { openOfficeFile } = await import('/src/office-file.js');
      const { zipDirectory } = await import('/src/xlsx.js');
      const bytes = new Uint8Array(data);
      const rows = [];
      for (const corrupt of [false, true]) {
        if (corrupt) {
          bytes[bytes.length - 22 - 46 - 'extra'.length + 16] ^= 1;
          window.blockSize = length;
        }
        const tail = bytes.subarray(-1024);
        const { entries } = zipDirectory(tail, bytes.length - tail.length);
        const source = openOfficeFile({ entries, file: new File([bytes], 'large.docx') });
        for (const read of [() => unpackDocx(bytes), () => readDocument(source)]) {
          window.requests = [];
          let result;
          try {
            const { extra } = (await read()).entries;
            result = [extra.length, extra.at(-1)];
          } catch (e) { result = e.message; }
          rows.push({ result, blocked: window.requests.filter(r => !r.delegated) });
        }
      }
      return rows;
    }, { data: [...zip], length });
    assert.deepEqual(rows.map(r => r.blocked), [[], [], [], []]);
    assert.deepEqual(rows.slice(0, 2).map(r => r.result), [[length, 7], [length, 7]]);
    assert.match(rows[2].result, /zip 解压失败/);
    assert.match(rows[3].result, /ZIP 条目校验失败/);
  });
});
