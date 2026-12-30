import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { launchBrowser } from './lib/browser.mjs';
import { startServer } from './lib/server.mjs';
import { buildZip, readZip } from './lib/zipio.mjs';
import { withoutZipComment } from '../src/zip-size.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const sample = name => readFileSync(new URL('./data/' + name, import.meta.url));
const FAKE_EOCD = Buffer.from([0x50, 0x4b, 0x05, 0x06]);

function noise(size) {
  const bytes = Buffer.allocUnsafe(size);
  let state = 0x12345678;
  for (let i = 0; i < size; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    bytes[i] = state >>> 24;
  }
  return bytes;
}

function fakeComment() {
  return Buffer.concat([Buffer.from('legal comment: '), FAKE_EOCD, Buffer.alloc(32)]);
}

function ordinaryComment() {
  return Buffer.from('ordinary zip comment without signatures');
}

function officeWithComment(name, large, comment = fakeComment()) {
  const parts = readZip(sample(name));
  if (large) parts.push({ name: 'office/filler.bin', data: noise(1100000) });
  return { bytes: buildZip(parts, { comment }), comment };
}

function singleQuotedWorkbook(large, comment) {
  const parts = readZip(sample('sample.xlsx'));
  const workbook = parts.find(part => part.name === 'xl/workbook.xml');
  const xml = workbook.data.toString();
  workbook.data = Buffer.from(xml.replace('name="Sheet1"', "name='AuditSheet'"));
  if (large) parts.push({ name: 'office/filler.bin', data: noise(1100000) });
  return buildZip(parts, { comment });
}

function utf16Bytes(text, endian, bom = false) {
  const le = Buffer.from(text, 'utf16le');
  const bytes = Buffer.alloc(le.length);
  for (let i = 0; i < le.length; i += 2) {
    bytes[i] = endian === 'le' ? le[i] : le[i + 1];
    bytes[i + 1] = endian === 'le' ? le[i + 1] : le[i];
  }
  const prefix = bom ? Buffer.from(endian === 'le' ? [0xff, 0xfe] : [0xfe, 0xff]) : Buffer.alloc(0);
  return Buffer.concat([prefix, bytes]);
}

function auditWorkbook() {
  const parts = readZip(sample('sample.xlsx'));
  const workbook = parts.find(part => part.name === 'xl/workbook.xml');
  const xml = workbook.data.toString();
  assert.ok(xml.includes('name="Sheet1"'));
  workbook.data = Buffer.from(xml.replace('name="Sheet1"', 'name="AuditSheet"'));
  return buildZip(parts);
}

function corruptFirstCentral(bytes) {
  const out = Buffer.from(bytes);
  const eocd = out.length - 22;
  assert.equal(out.readUInt32LE(eocd), 0x06054b50);
  const central = out.readUInt32LE(eocd + 16);
  assert.equal(out.readUInt32LE(central), 0x02014b50);
  out.writeUInt32LE(0, central);
  return out;
}

function summarize(page, name, bytes) {
  return page.evaluate(async ({ name, b64 }) => {
    const raw = atob(b64);
    const bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
    const result = await window.__doc2md.convert(new File([bytes], name));
    return {
      error: result.error,
      markdown: result.markdown || '',
      type: result.meta.type,
      backend: result.meta.backend,
      warnings: result.meta.warnings,
      integrity: result.meta.integrity,
    };
  }, { name, b64: bytes.toString('base64') });
}

test('Office ZIP 魔数、表名和 EOCD 注释的边界', async t => {
  const server = await startServer(root);
  t.after(() => server.close());
  const browser = await launchBrowser(chromium);
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.goto(server.base);

  for (const [kind, token] of [['docx', 'DOC2MD-DOCX-OK-2026'], ['xlsx', 'DOC2MD-XLSX-OK-2026']]) {
    await t.test(`B159 损坏 ${kind.toUpperCase()} 的最前 ZIP 魔数不得按文本成功输出`, async () => {
      const bytes = Buffer.from(sample('sample.' + kind));
      bytes[2] = 0x02;
      const result = await summarize(page, 'damaged.' + kind, bytes);
      assert.ok(result.error, `损坏文件仍返回成功：${JSON.stringify(result).slice(0, 300)}`);
      assert.equal(result.markdown, '');
      assert.notEqual(result.type, 'text');
      assert.equal(result.integrity, undefined);
      assert.ok(!result.markdown.includes(token));
    });
  }

  await t.test('B159 NUL 不单独触发拒绝，无 BOM UTF-16 沿用旧分类且不新增端序猜测', async () => {
    const embeddedNul = await summarize(page, 'embedded-nul.txt', Buffer.from('甲\0乙'));
    assert.equal(embeddedNul.error, undefined);
    assert.equal(embeddedNul.type, 'text');
    assert.ok(embeddedNul.markdown.includes('\0'));
    const longZh = '中文测试文档转换表格内容数据验证结果正常表格内容数据验证';
    const textCases = ['中文一' + longZh, longZh + 'a', '中文abc中文测试文档'];
    for (const endian of ['le', 'be']) {
      for (const text of textCases) {
        const result = await summarize(page, `utf16-${endian}.txt`, utf16Bytes(text, endian));
        assert.equal(result.error, undefined, `${endian} 文本被误判为二进制：${text}`);
        assert.equal(result.type, 'text');
        assert.ok(result.markdown.length > 0);
      }
      for (const text of ['Hello ASCII only 12345', '中文abcdefghij']) {
        const result = await summarize(page, `utf16-heavy-${endian}.txt`, utf16Bytes(text, endian));
        assert.ok(result.error);
        assert.equal(result.type, 'unknown');
      }
      const bomResult = await summarize(page, `utf16-bom-${endian}.txt`, utf16Bytes('中文abc测试', endian, true));
      assert.equal(bomResult.error, undefined);
      assert.equal(bomResult.markdown, '中文abc测试');
    }
  });

  await t.test('B160 正常 XLSX 保留改名后的工作表名', async () => {
    const result = await summarize(page, 'audit.xlsx', auditWorkbook());
    assert.equal(result.error, undefined);
    assert.match(result.markdown, /### Sheet: AuditSheet/);
    assert.match(result.markdown, /DOC2MD-XLSX-OK-2026/);
    assert.equal(result.integrity?.status, 'complete');
  });

  await t.test('B160 首个中央目录签名损坏时不得静默改名并报告完整转换', async () => {
    const result = await summarize(page, 'damaged-central.xlsx', corruptFirstCentral(auditWorkbook()));
    assert.ok(result.error, `损坏 XLSX 仍返回成功：${result.markdown.slice(0, 200)}`);
    assert.equal(result.markdown, '');
    assert.equal(result.integrity, undefined);
    assert.doesNotMatch(result.markdown, /### Sheet: Sheet1/);
  });

  for (const [kind, token] of [['docx', 'DOC2MD-DOCX-OK-2026'], ['xlsx', 'DOC2MD-XLSX-OK-2026']]) {
    for (const large of [false, true]) {
      const label = large ? '大包区间路径' : '小包整包路径';
      await t.test(`B161 ${kind.toUpperCase()} ${label} 接受注释中的伪 EOCD 字节`, async () => {
        const { bytes } = officeWithComment('sample.' + kind, large);
        if (large) assert.ok(bytes.length > 1024 * 1024);
        const result = await summarize(page, 'comment.' + kind, bytes);
        assert.equal(result.error, undefined, `合法 ZIP 注释被误拒：${result.error}`);
        assert.equal(result.type, kind);
        assert.ok(result.markdown.includes(token), `缺少正文令牌 ${token}`);
        assert.equal(result.integrity?.status, 'complete');
      });
    }

    await t.test(`B161 ${kind.toUpperCase()} 注释长度越过 EOF 时仍拒绝`, async () => {
      for (const large of [false, true]) {
        const { bytes, comment } = officeWithComment('sample.' + kind, large, fakeComment());
        const damaged = Buffer.from(bytes);
        const eocd = damaged.length - 22 - comment.length;
        assert.equal(damaged.readUInt32LE(eocd), 0x06054b50);
        damaged.writeUInt16LE(comment.length + 1, eocd + 20);
        const result = await summarize(page, 'bad-comment.' + kind, damaged);
        assert.ok(result.error);
        assert.match(result.error, /Office|Excel/);
        assert.equal(result.markdown, '');
        assert.equal(result.integrity, undefined);
      }
    });
  }

  await t.test('B161 普通合法注释保留原视图片段，仅伪 EOCD 注释截取共享视图', () => {
    const ordinary = officeWithComment('sample.xlsx', true, ordinaryComment()).bytes;
    assert.equal(withoutZipComment(ordinary), ordinary);
    const fake = officeWithComment('sample.xlsx', true, fakeComment()).bytes;
    const view = withoutZipComment(fake);
    assert.notEqual(view, fake);
    assert.equal(view.buffer, fake.buffer);
    assert.equal(view.byteOffset, fake.byteOffset);
    assert.ok(view.length < fake.length);
  });

  await t.test('B161 XLSX 库回退对普通注释不复制整包', async () => {
    const bytes = singleQuotedWorkbook(true, ordinaryComment());
    const result = await page.evaluate(async ({ b64, size }) => {
      const { xlsxFallback } = await import('/src/xlsx.js');
      const raw = atob(b64);
      const input = Uint8Array.from(raw, c => c.charCodeAt(0));
      const original = ArrayBuffer.prototype.slice;
      const largeCopies = [];
      ArrayBuffer.prototype.slice = function (...args) {
        const out = original.apply(this, args);
        if (this.byteLength >= size) largeCopies.push([this.byteLength, out.byteLength]);
        return out;
      };
      try {
        const response = await xlsxFallback(input);
        return {
          backend: response.backend,
          ok: response.markdown.includes('### Sheet: AuditSheet') && response.markdown.includes('DOC2MD-XLSX-OK-2026'),
          largeCopies,
        };
      } finally {
        ArrayBuffer.prototype.slice = original;
      }
    }, { b64: bytes.toString('base64'), size: bytes.length });
    assert.equal(result.backend, 'read-excel-file');
    assert.equal(result.ok, true);
    assert.deepEqual(result.largeCopies, []);
  });

  await t.test('B161 XLSX 强制库回退仍接受伪 EOCD 注释', async () => {
    for (const large of [false, true]) {
      const bytes = singleQuotedWorkbook(large, fakeComment());
      if (large) assert.ok(bytes.length > 1024 * 1024);
      const result = await summarize(page, 'fallback-comment.xlsx', bytes);
      assert.equal(result.error, undefined, `库回退误拒伪 EOCD 注释：${result.error}`);
      assert.equal(result.backend, 'read-excel-file');
      assert.match(result.markdown, /### Sheet: AuditSheet/);
      assert.ok(result.markdown.includes('DOC2MD-XLSX-OK-2026'));
      assert.equal(result.integrity?.status, 'complete');
    }
  });
});
