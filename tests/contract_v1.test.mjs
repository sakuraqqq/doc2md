// contract_v1.test.mjs — doc2md v1 契约测试（C线·契约先红）
//
// 依据：
//   - 固定样例验证关键内容、
//     控制台错误、运行时间与手机视口行为。
//   - docs/architecture.md §7 测试挂钩：页面须暴露 window.__doc2md = { convert, sniff, registry }；
//     convert(file) → { markdown, meta, error? }；meta.elapsedMs 为转换耗时。
//
// 纪律（断言即规格）：
//   - 本文件中的断言即契约；改断言 = 改口径 = 拍板（见 tests/CONTRACT.md 拍板点）。
//   - 契约先红：当前网页版（index.html）尚不存在，A0/C/M 组如实报告红；实现落地后
//     测试无需修改即应转绿（除已登记的拍板点）。
//   - 样例固定：tests/data/*（脱敏合成数据），字节级锁在 tests/data/manifest.json。
//
// 日常运行 npm test 或 npm run test:contract。大文件样例单独运行 npm run test:fixtures。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import nodePath from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { runInNewContext } from 'node:vm';
import { readZip } from './lib/zipio.mjs';
import { launchBrowser } from './lib/browser.mjs';
import { startServer } from './lib/server.mjs';

const ROOT = nodePath.resolve(nodePath.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = nodePath.join(ROOT, 'tests', 'data');
const PAGE = nodePath.join(ROOT, 'index.html');

// 外部 PDF 仅用于本地验证，不随仓库分发。
// 优先读取历史位置，再查找本地目录。无样例时 B5/C2 明确跳过。
// 字节锁改为测试内常量（原 manifest 登记值）——样例不在仓库后 manifest 不再登记它。
const CID_PAPER = [nodePath.join(DATA, 'real-cid-paper.pdf'), nodePath.join(ROOT, '.私档', 'real-cid-paper.pdf')].find((p) =>
  fs.existsSync(p)
);
const CID_PAPER_SKIP = CID_PAPER
  ? false
  : 'real-cid-paper.pdf 为外部 PDF 样例，不随仓库分发——提供后本组自动运行';
const CID_PAPER_LOCK = { bytes: 511508, sha256: '703636ddf1756f8848761e3339c31686d175c769f559504edb27491e86290ff8' };

const sha256 = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const readManifest = () => JSON.parse(fs.readFileSync(nodePath.join(DATA, 'manifest.json'), 'utf8'));

// 卡 092（A8）：UI 域由 src/ui.js 拆分为 src/ui/**/*.js 后，静态扫描须全目录拼接 + 语料非空守卫（防纯桶 index.js 假绿）。
const UI_DIR = nodePath.join(ROOT, 'src', 'ui');
const UI_PRE_SPLIT_BYTES = 141144;
function readUiSources() {
  const files = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = nodePath.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile() && e.name.endsWith('.js')) files.push(p);
    }
  };
  walk(UI_DIR);
  files.sort();
  assert.ok(files.length >= 2, `src/ui/**/*.js 语料守卫失败：仅找到 ${files.length} 个文件（要求 ≥ 2，防纯桶假绿）`);
  let totalBytes = 0;
  const parts = [];
  for (const f of files) {
    const buf = fs.readFileSync(f);
    totalBytes += buf.length;
    parts.push(buf.toString('utf8'));
  }
  const minBytes = Math.floor(UI_PRE_SPLIT_BYTES * 0.9);
  assert.ok(
    totalBytes >= minBytes,
    `src/ui/**/*.js 语料守卫失败：总字节 ${totalBytes} < ${minBytes}（拆分前 141,144 B 的 90%，防空扫恒真）`
  );
  return parts.join('\n');
}

// ---------------------------------------------------------------------------
// 样例与关键内容断言（断言即规格；令牌与样例绑定，改样例=改口径）
// ---------------------------------------------------------------------------
const CASES = [
  {
    id: 'text-txt',
    file: 'sample.txt',
    keyTokens: ['DOC2MD-TXT-OK-2026', '契约测试样例'],
    format: 'text',
  },
  {
    id: 'text-html',
    file: 'sample.html',
    keyTokens: ['DOC2MD-HTML-OK-2026', '进行中'],
    format: 'html',
  },
  {
    id: 'docx',
    file: 'sample.docx',
    keyTokens: ['DOC2MD-DOCX-OK-2026', '项目季度报告（样例）'],
    format: 'docx',
    // 拍板（2026-09-04 用户）：docx 保留 GFM 表格（mammoth→HTML→复用 HTML→MD 转换器路径）
    gfmTable: { headerCellTokens: ['项目', '状态'] },
  },
  {
    id: 'xlsx',
    file: 'sample.xlsx',
    keyTokens: ['DOC2MD-XLSX-OK-2026', '华东区'],
    format: 'xlsx',
  },
  {
    id: 'pdf',
    file: 'sample.pdf',
    keyTokens: ['DOC2MD-PDF-2026-OK', 'Doc2md Sample PDF'],
    format: 'pdf',
  },
  {
    id: 'image',
    file: 'sample.png',
    keyTokens: ['HELLO', 'DOC2MD', '2026'],
    format: 'image',
    // T-1 冷启动口径（2026-09-19 设计约定 **B′**；登记见 CONTRACT.md 拍板点 T-1 追加条 + C3 行）：
    //   lazy-init 冷启动（本地 WASM + 语言包载入）**不计入性能口径** ⇒ 本用例同页跑两次：
    //   第 1 次 = 冷启动，只判「没卡死」（防呆上限 `coldCeilingMs`，**非性能判据**）；
    //   第 2 次 = 预热后，按 **T-1 主口径 `< 500ms`** 断言（「预热后/二次 OCR 计时」这句终于落地）。
    //   ⚠️ 旧做法（per-case `thresholdMs: 5000` 豁免窗口）**已作废、保留作历史**：2026-09-18 实测偶发
    //      超时 10,194 ms（Linux 侧控制变量实验证明与补丁无关）⇒ 那只是把 flaky 留在门禁里。
    warmup: true,
    coldCeilingMs: 20000,
  },
];

const VIEWPORTS = [
  { name: '桌面 1280×800', opts: { viewport: { width: 1280, height: 800 } } },
  { name: '手机 390×844', opts: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
];

// real-* 真实样例（T-3 通路落地：真实样例清单，登记于 CONTRACT.md §3）。
// 与 sample.* 不同：不做字节锁（内容允许随上游演进），仅做结构可读性校验（B3）——
// 不绑定转换输出断言：C6 已锁 GFM 表格契约（sample.docx），real-* 作真实样本补强，
// 避免复杂样式差异引发非契约性红（理由详见 CONTRACT.md §3）。
const REAL_CASES = [
  { file: 'real-tables.docx', kind: 'docx', note: 'mammoth 官方测试集（含 2×2 表格）' },
  { file: 'real-schema.xlsx', kind: 'xlsx', note: 'read-excel-file 官方测试集（结构/表头）' },
  { file: 'real-date.xlsx', kind: 'xlsx', note: 'read-excel-file 官方测试集（日期类型）' },
];

// ---------------------------------------------------------------------------
// 契约组 A：目标页面就绪
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// 契约组 T — 产物一致性（防「本地陈旧产物陷阱」；2026-09-12 设计约定纳入 v0.1.3）
// 症状：`npm test` 断的是**已构建的 index.html**——只改 src/ 忘了 `npm run build` 时，本地会对着旧产物
//   全绿（CI 有 `build && git diff --exit-code index.html` 拦，本地没有）。
// 断言：在系统临时目录重建一次产物，字节必须与工作树产物一致；不一致 = 产物陈旧。
// 代价：需要能 spawn esbuild（与 C/M 组需浏览器同级的前置条件）；受限环境请改用 CI 或用户机复跑。
// ---------------------------------------------------------------------------
test('契约组 T：产物一致性（src → index.html，防陈旧产物陷阱）', async () => {
  const before = sha256(PAGE);
  const tmp = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'doc2md-t-'));
  try {
    console.log('[契约组 T] 临时输出目录 ' + tmp);
    let buildFailed = null;
    try {
      execFileSync(process.execPath, [nodePath.join(ROOT, 'tools', 'build.mjs'), '--out', tmp], { cwd: ROOT, stdio: 'pipe' });
    } catch (e) {
      buildFailed = e;
    }
    assert.equal(buildFailed, null, `无法重建产物（需 esbuild / 允许 spawn）：${buildFailed && buildFailed.message}`);
    const after = sha256(nodePath.join(tmp, 'index.html'));
    assert.equal(
      after,
      before,
      'index.html 与 src/ 不一致（产物陈旧）——请跑 `npm run build` 并提交产物后再测试'
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
test('契约组 A：网页版就绪（当前红——A线未交付 index.html；实现后自动转绿，无需改测试）', async (t) => {
  await t.test('A0 目标页面 index.html 存在', () => {
    assert.ok(
      fs.existsSync(PAGE),
      'index.html 不存在——网页版实现未就绪（A线 T1 进行中）。' +
        '契约当前为红属预期；实现提交后此条自动转绿，本测试无需修改。'
    );
  });
});

// ---------------------------------------------------------------------------
// 契约组 B：固定样例有效（无浏览器依赖，样例本身可独立核验）
// ---------------------------------------------------------------------------
test('契约组 B：固定样例数据有效（6 样例 × 5 类，脱敏/中文/表格/图片页）', async (t) => {
  await t.test('B0 manifest.json 存在且可解析', () => {
    assert.ok(fs.existsSync(nodePath.join(DATA, 'manifest.json')), 'tests/data/manifest.json 缺失——先运行 npm run gen:samples');
    const m = readManifest();
    assert.equal(typeof m.files, 'object');
  });

  for (const c of CASES) {
    await t.test(`B1.${c.id} ${c.file} 存在且与 manifest 字节级一致`, async () => {
      assert.ok(fs.existsSync(nodePath.join(DATA, c.file)), `${c.file} 缺失——请运行 npm run gen:samples`);
      const m = readManifest();
      const rec = m.files[c.file];
      assert.ok(rec, `${c.file} 不在 manifest 中`);
      const buf = fs.readFileSync(nodePath.join(DATA, c.file));
      assert.equal(buf.length, rec.bytes, `${c.file} 大小与 manifest 不一致`);
      assert.equal(crypto.createHash('sha256').update(buf).digest('hex'), rec.sha256, `${c.file} sha256 与 manifest 不一致（样例被改动=改口径）`);
    });
  }

  // 格式级完整性（magic bytes / 结构），与 architecture.md 嗅探规则对应
  const buf = (name) => fs.readFileSync(nodePath.join(DATA, name));
  await t.test('B2 magic bytes：txt/html/docx/xlsx/pdf/png 格式特征', async () => {
    const txt = buf('sample.txt');
    assert.equal(txt.toString('utf8').slice(0, 7), 'doc2md ');
    const html = buf('sample.html');
    assert.ok(html.includes(Buffer.from('<table')), 'html 样例应含表格');
    assert.ok(html.includes(Buffer.from('<img')), 'html 样例应含图片引用');
    const docx = readZip(buf('sample.docx'));
    assert.ok(docx.some((e) => e.name === 'word/document.xml'), 'docx 缺 word/document.xml');
    assert.ok(docx.some((e) => e.name === '[Content_Types].xml'));
    assert.ok(docx.some((e) => e.data.includes(Buffer.from('DOC2MD-DOCX-OK-2026'))));
    const xlsx = readZip(buf('sample.xlsx'));
    assert.ok(xlsx.some((e) => e.name === 'xl/worksheets/sheet1.xml'), 'xlsx 缺 sheet1');
    assert.ok(xlsx.some((e) => e.name === 'xl/sharedStrings.xml'));
    assert.ok(xlsx.some((e) => e.data.includes(Buffer.from('DOC2MD-XLSX-OK-2026'))));
    const pdf = buf('sample.pdf');
    assert.equal(pdf.toString('ascii').slice(0, 5), '%PDF-');
    assert.ok(pdf.includes(Buffer.from('DOC2MD-PDF-2026-OK')));
    const png = buf('sample.png');
    assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'PNG 签名');
    const ihdrW = png.readUInt32BE(16);
    const ihdrH = png.readUInt32BE(20);
    assert.ok(ihdrW >= 500 && ihdrH >= 50, `PNG 尺寸异常 ${ihdrW}×${ihdrH}`);
  });

  // real-* 真实样例：结构可读性校验（非字节锁、非行为契约；内容可随上游演进）
  for (const r of REAL_CASES) {
    await t.test(`B3.${r.file} real-* 样例可读性（${r.kind}：zip 结构 + 必需部件）`, () => {
      const p = nodePath.join(DATA, r.file);
      assert.ok(fs.existsSync(p), `${r.file} 缺失——请上游重新下载放回 tests/data/（登记见 CONTRACT.md §3）`);
      const entries = readZip(fs.readFileSync(p)); // 解压失败即抛错
      if (r.kind === 'docx') {
        assert.ok(entries.some((e) => e.name === 'word/document.xml'), `${r.file} 缺 word/document.xml`);
        const xml = entries.find((e) => e.name === 'word/document.xml').data.toString('utf8');
        assert.ok(
          /<w:tbl[\s>]/.test(xml),
          `${r.file} 未含表格（w:tbl）——${r.note} 应含表格；若上游版本变更，请同步更新 CONTRACT.md §3 登记`
        );
      } else {
        assert.ok(entries.some((e) => e.name === 'xl/workbook.xml'), `${r.file} 缺 xl/workbook.xml`);
        assert.ok(
          entries.some((e) => e.name.startsWith('xl/worksheets/sheet') && !e.name.endsWith('/') && !e.name.endsWith('.rels')),
          `${r.file} 缺 xl/worksheets/sheet*.xml`
        );
      }
    });
  }
});

// B5（t26 新增）：real-cid-paper.pdf（真实中文 PDF——CID 无 ToUnicode 的契约先红样例）
// 外部样例的字节和文件特征由测试单独核对。
// 字节锁改为测试内常量（原 manifest 登记值），文件缺失时本组 **skip**（不再是红）。
test('契约组 B5：real-cid-paper.pdf 字节锁与格式特征（第三方论文样例——不入库）', { skip: CID_PAPER_SKIP }, () => {
  const buf = fs.readFileSync(CID_PAPER);
  assert.equal(buf.length, CID_PAPER_LOCK.bytes, 'real-cid-paper.pdf 大小与字节锁不一致（样例被改动）');
  assert.equal(
    crypto.createHash('sha256').update(buf).digest('hex'),
    CID_PAPER_LOCK.sha256,
    'real-cid-paper.pdf SHA 与字节锁不一致（样例被改动）'
  );
  assert.equal(buf.toString('ascii').slice(0, 5), '%PDF-', 'real-cid-paper.pdf 非 PDF 头');
});

// ---------------------------------------------------------------------------
// 契约组 C：浏览器端转换断言（桌面 + 手机双端）
// 路径：本地静态服务加载 index.html → window.__doc2md.convert(File)
// 断言：关键内容存在 / 无 console error / 转换耗时<500ms / 零外发请求
// ---------------------------------------------------------------------------

async function loadPlaywright() {
  try {
    const mod = await import('@playwright/test');
    return mod.chromium;
  } catch {
    throw new Error(
      'Playwright 未安装或不可导入（@playwright/test 为 devDependency）。请先执行 npm install；' +
        '此为测试基建缺失，非契约断言失败。'
    );
  }
}

/** 打开结果行三点菜单并点击指定操作（卡 058 R2 列表 UI 的统一下载/复制入口；卡 090 迁至 #actionSheet）。 */
async function clickRowMenuAction(page, card, label) {
  await card.locator('.row-menu-btn').click();
  /* 卡 090 断言过户（原句：const item = page.locator('.row-menu:visible button', { hasText: label }).first();） */
  const item = page.locator('#actionSheet:visible button', { hasText: label }).first();
  await item.click();
}

/**
 * GFM 表格结构断言（纯函数，可离线验证）。
 * 拍板（2026-09-04 用户）：docx 保留 GFM 表格——表格行 ≥2 + 表头分隔行（| --- |）+ 表头单元格文本。
 * @returns {string[]} 问题列表；空数组 = 通过
 */
export function gfmTableIssues(markdown, headerCellTokens) {
  const issues = [];
  const lines = markdown.split(/\r?\n/).map((l) => l.trimEnd());
  const tableLines = lines.filter((l) => /^\|.*\|$/.test(l));
  if (tableLines.length < 2) issues.push(`GFM 表格行不足（${tableLines.length} 行，需 ≥2 行 | … | 结构）`);
  const sep = tableLines.find((l) => /^\|[\s:|-]+\|$/.test(l) && l.includes('---'));
  if (!sep) issues.push('缺少 GFM 表格表头分隔行（形如 | --- | --- |）');
  for (const t of headerCellTokens) {
    if (!markdown.includes(t)) issues.push(`表头单元格文本缺失：${t}`);
  }
  return issues;
}

/** 单样例单视口契约用例 */
async function runConvertCase(chromium, base, c, viewport) {
  const browser = await launchBrowser(chromium);
  try {
    const context = await browser.newContext(viewport.opts);
    const page = await context.newPage();
    const consoleErrors = [];
    const externalRequests = [];
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
    page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
    page.on('request', (r) => {
      const u = r.url();
      if (/^https?:/i.test(u) && !u.startsWith('http://127.0.0.1:')) externalRequests.push(u);
    });
    let elapsedMs = -1;
    await page.goto(base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
    const hasHook = await page.evaluate(() => typeof window.__doc2md === 'object' && typeof window.__doc2md.convert === 'function');
    assert.ok(hasHook, '页面未暴露契约挂钩 window.__doc2md.convert（见 docs/architecture.md §7）');
    const b64 = fs.readFileSync(nodePath.join(DATA, c.file)).toString('base64');
    // 同页单次转换（外部计时 = convert 调用起止）。warmup 用例会跑第二次，并以**第二次**的计时做性能判据。
    const convertOnce = async () => {
      const t0 = Date.now();
      const r = await page.evaluate(
        async (arg) => {
          const bytes = Uint8Array.from(atob(arg.b64), (ch) => ch.charCodeAt(0));
          return window.__doc2md.convert(new File([bytes], arg.name));
        },
        { b64, name: c.file }
      );
      return { res: r, ms: Date.now() - t0 };
    };
    const first = await convertOnce();
    const res = first.res;
    elapsedMs = first.ms;
    assert.equal(res.error, undefined, `convert 返回错误: ${res.error}`);
    assert.equal(typeof res.markdown, 'string', 'markdown 非字符串');
    // ZCode ①（1.1 先红）：成功路径 meta.elapsedMs 必须 > 0——convert.js 成功 return 的 meta
    // 目前未写 elapsedMs（恒 0；仅失败路径 done() 更新）——契约等待实现方补成功路径计时
    assert.ok(
      typeof res.meta.elapsedMs === 'number' && res.meta.elapsedMs > 0,
      `meta.elapsedMs=${res.meta && res.meta.elapsedMs}（成功转换后必须 > 0——当前成功路径未回填耗时，恒 0）`
    );
    for (const tok of c.keyTokens) {
      assert.ok(
        res.markdown.includes(tok),
        `转换结果缺少关键内容「${tok}」（样例 ${c.file}，格式 ${c.format}）`
      );
    }
    if (c.gfmTable) {
      const issues = gfmTableIssues(res.markdown, c.gfmTable.headerCellTokens);
      assert.deepEqual(
        issues,
        [],
        `docx 转换结果未保留 GFM 表格：${issues.join('；')}（拍板 2026-09-04：docx 保留 GFM 表格，mammoth→HTML→复用 HTML→MD）`
      );
    }
    assert.deepEqual(consoleErrors, [], `console error 非零：${consoleErrors.join(' | ')}`);
    assert.deepEqual(externalRequests, [], `非本地网络请求（零外发红线）：${externalRequests.join(', ')}`);
    if (c.warmup) {
      // T-1 B′（2026-09-19 拍板）：冷启动**只判「没卡死」**（防呆，非性能口径）
      assert.ok(
        elapsedMs < c.coldCeilingMs,
        `冷启动 ${elapsedMs}ms ≥ 防呆上限 ${c.coldCeilingMs}ms（**非性能判据**：lazy-init 冷启动不计入 T-1 性能口径；先查是不是页面/模型加载卡死）`
      );
      // 「预热后计时」——同页第二次调用（WASM/语言包已加载）⇒ 走 <500ms 主口径
      const warm = await convertOnce();
      assert.equal(warm.res.error, undefined, `预热后 convert 返回错误: ${warm.res.error}`);
      assert.ok(
        warm.ms < 500,
        `预热后转换耗时 ${warm.ms}ms ≥ 500ms 契约阈值（T-1 主口径：lazy-init 冷启动不计入，**预热后计时**；见 CONTRACT.md 拍板点 T-1 2026-09-19 追加条）`
      );
      console.log(
        `    [${c.id}@${viewport.name}] 冷启动 ${elapsedMs}ms（防呆上限 ${c.coldCeilingMs}ms，不计性能）· 预热后 ${warm.ms}ms（主口径 <500ms），关键内容命中`
      );
    } else {
      assert.ok(elapsedMs < (c.thresholdMs || 500), `转换耗时 ${elapsedMs}ms ≥ ${c.thresholdMs || 500}ms 契约阈值（口径见 CONTRACT.md 拍板点 T-1）`);
      if (res.meta && typeof res.meta.elapsedMs === 'number') {
        console.log(`    [${c.id}@${viewport.name}] 转换 ${res.meta.elapsedMs}ms（外部计时 ${elapsedMs}ms），关键内容命中`);
      } else {
        console.log(`    [${c.id}@${viewport.name}] 转换（外部计时）${elapsedMs}ms，关键内容命中`);
      }
    }
  } finally {
    await browser.close();
  }
}

test('契约组 C：浏览器端转换断言（双端：桌面 1280×800 + 手机 390×844）', async (t) => {
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0（实现未就绪，本组为契约红，属预期）');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    for (const vp of VIEWPORTS) {
      await t.test(`视口：${vp.name}`, async (t2) => {
        for (const c of CASES) {
          await t2.test(`${c.id}（${c.file}）`, async () => {
            await runConvertCase(chromium, server.base, c, vp);
          });
        }
      });
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 C2：CID 中文 PDF（real-cid-paper.pdf；t26 契约先红）
// 四页中文 PDF 采用 CID 内嵌字形。
//      CID 内嵌字体无 ToUnicode 映射 → pdf.js 文本层输出「符号流 garbage」（实测 CJK=0）。
// 断言语义（宽松处注明）：
//   c1 输出含中文关键 token（质量链|摘要|综述 至少一）——当前 0 → 红；
//   c2 可读性（防「提取了但仍是映射垃圾」的弱断言）：CJK 字符数 ≥100 且 CJK/非空白 ≥30%——
//      当前 CJK=0 → 红。（注意：naive「可打印字符占比 >50%」会被 garbage 中的 ASCII 字母
//      判成假绿——本断言以 CJK 为锚，t27 修复（cmaps 或 OCR 路径）后应满足。
// backend 不锁：文本层 cmaps 修复（pdfjs）或 OCR 降级（tesseract）任一路径均可——结果登记信息。
// ---------------------------------------------------------------------------
test('契约组 C2：CID 中文 PDF 可读性（real-cid-paper.pdf；第三方论文样例——不入库）—— 契约先红', { skip: CID_PAPER_SKIP }, async (t) => {
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message); // 基建缺失——如实红，非契约断言失败（见 CONTRACT.md §5）
      return;
    }
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      const b64 = fs.readFileSync(CID_PAPER).toString('base64');
      const res = await page.evaluate(
        async (arg) => {
          const bytes = Uint8Array.from(atob(arg.b64), (ch) => ch.charCodeAt(0));
          return window.__doc2md.convert(new File([bytes], 'real-cid-paper.pdf'));
        },
        { b64 }
      );
      assert.equal(res.error, undefined, `convert 返回错误: ${res.error}`);
      // backend 登记信息（不锁断言：文本层修复/OCR 降级任一均可）
      console.log(`    [cid-paper] backend=${res.meta.backend} elapsedMs=${res.meta.elapsedMs}（登记信息，非断言）`);
      const md = res.markdown || '';
      const nonWs = md.replace(/\s/g, '');
      const cjkCount = (nonWs.match(/[\u4e00-\u9fff]/g) || []).length;
      const cjkRatio = nonWs.length > 0 ? cjkCount / nonWs.length : 0;
      await t.test('c1 输出含中文关键 token（质量链|摘要|综述）', () => {
        assert.ok(
          md.includes('质量链') || md.includes('摘要') || md.includes('综述'),
          `输出未含中文关键 token：${JSON.stringify(md.slice(0, 200))}（CID 无 ToUnicode → 符号流 garbage——可读中文缺失）`
        );
      });
      await t.test('c2 可读性：CJK ≥100 且 CJK/非空白 ≥30%（防映射垃圾假绿）', () => {
        assert.ok(
          cjkCount >= 100 && cjkRatio >= 0.3,
          `CJK=${cjkCount}（占比 ${Math.round(cjkRatio * 1000) / 10}%）——期望 ≥100 且 ≥30%（当前符号流中的 ASCII 字母会抬高「可打印占比」——故以 CJK 为锚）`
        );
      });
      // t29（中文逐字空格·契约先红 C2-3；t28 发现：cmaps 路径中文被逐字空格打散——`世 界 标 准 化 与 质 量 管 理`）。
      // 断言语义：**高置信正确子串**（从标题/摘要区取 2-3 条词序正确的短语）必须**无空格**出现在输出中。
      // 注：宽松正则 `[\u4e00-\u9fff]{3,}` 当前会命中（乱序错位串如「以上多海个质」——统计混序）——
      //     作可读性判定会假绿，故主判定 = 具名高置信子串；宽松正则仅记录（不判）。
      await t.test('c3 中文无空格连续串（高置信子串：世界标准化/质量管理/质量链管理——逐字空格被打散 → 红）', () => {
        const phrases = ['世界标准化', '质量管理', '质量链管理'];
        const missing = phrases.filter((p) => !md.includes(p));
        assert.deepEqual(
          missing,
          [],
          `高置信中文子串仍带空格/缺失：${JSON.stringify(missing)}（cmaps 路径逐字空格——如 '世 界 标 准 化 与 质 量 管 理'；修复方向=t30 相邻 CJK 子串合并（字体内部间距判定去除单字符间隙））`
        );
        // 记录（非断言）：宽松正则现状——逐字空格 + 乱序串并存时 `{3,}` 会命中（假绿信息留档）
        console.log(`    [cid-paper] 宽松连续串命中数 = ${(md.match(/[\u4e00-\u9fff]{3,}/g) || []).length}（记档：逐字空格存在时仍可命中乱序串——不作判定）`);
      });
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 M：手机视口 UI 端到端（选择文件 → 输出区渲染关键内容）
// 用途：验证「手机视口 390×844 也跑」的完整交互链路（规划文档阶段2）。
// 注：仅对 text-txt 样例做全 UI 链路检查，其余样例走 C 组 convert 挂钩（architecture.md §7）。
// ---------------------------------------------------------------------------
test('契约组 M：手机视口 UI 端到端（390×844：file input → 输出区出现关键内容）', async (t) => {
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——实现未就绪，本组为契约红，属预期（见契约组 A0）');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    await t.test('手机视口 390×844', async () => {
      const browser = await launchBrowser(chromium);
      try {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
        const page = await context.newPage();
        const consoleErrors = [];
        page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
        page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
        await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
        // DD-12（2026-09-04，用户机实测 29/31 唯一红项）：实现按标准设计把 file input 置为
        // `<input multiple hidden>`（由可见按钮触发），契约 waitFor visible 假设过窄——
        // 改为 state:'attached'（存在即操作）；Playwright setInputFiles 对 hidden input 有效。
        // 断言语义不变（file input → 输出区出现关键内容）。按钮点击路径由 UI 手工/宿主浏览器链路覆盖。
        const input = page.locator('input[type=file]');
        await input.waitFor({ state: 'attached', timeout: 10000 });
        const t0 = Date.now();
        await input.setInputFiles(nodePath.join(DATA, 'sample.txt'));
        const tok = 'DOC2MD-TXT-OK-2026';
        // 输出媒介匹配面（DD-11，2026-09-04 实测修正）：body.innerText 不含 textarea.value 等
        // 表单控件值——实现把 markdown 渲染进 <textarea class="md">（便于复制），故匹配面须含
        // textarea/pre/code 等元素的值/文本；断言语义不变（结果对用户可见即命中）。
        await page.waitForFunction(
          (token) => {
            if ((document.body.innerText || '').includes(token)) return true;
            for (const el of document.querySelectorAll('textarea, input, pre, code')) {
              if ((el.value || el.textContent || '').includes(token)) return true;
            }
            return false;
          },
          tok,
          { timeout: 20000 }
        );
        const elapsedMs = Date.now() - t0;
        assert.deepEqual(consoleErrors, [], `console error 非零：${consoleErrors.join(' | ')}`);
        assert.ok(elapsedMs < 500, `手机端 UI 链路耗时 ${elapsedMs}ms ≥ 500ms 契约阈值`);
        console.log(`    [手机 UI 链路] 输出区渲染关键内容，耗时 ${elapsedMs}ms`);
      } finally {
        await browser.close();
      }
    });
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 D：htmlToMarkdown 精确输出快照（浏览器 DOM 环境；纯函数字符串相等断言）
// 覆盖行内空格注入和文本节点丢失段落结构。
//       + §3.5（精确输出快照建议——无需新样例文件，期望字符串即断言本身）。
// 纪律（断言即规格）：快照 = 规格；修改任何期望输出 = 改口径 = 拍板（见 CONTRACT.md §2 契约组 D + §8）。
// 契约先红（基线 c8d42ad 实测）：D1×4 / D2×6 全部当前输出与快照不符（详细对照见 CONTRACT.md §8）；
// 实现按审查报告修复 1.1/1.2 后本组无需修改自动转绿。
// ---------------------------------------------------------------------------
const HTML_MD_SNAPSHOTS = [
  {
    id: 'd1-1', group: 'D1 行内拼接（审查报告 §1.1）', name: '行内加粗 + ASCII 句点（句点前不加空格）',
    html: '<p>Hello <b>world</b>.</p>', expected: 'Hello **world**.',
  },
  {
    id: 'd1-2', group: 'D1 行内拼接（审查报告 §1.1）', name: '中文加粗紧贴（CJK 相邻不补空格）',
    html: '<p>这是<b>重点</b>内容。</p>', expected: '这是**重点**内容。',
  },
  {
    id: 'd1-3', group: 'D1 行内拼接（审查报告 §1.1）', name: '斜体/代码 + 句点',
    html: '<p>The <em>quick</em> brown fox <code>jumps</code>.</p>', expected: 'The *quick* brown fox `jumps`.',
  },
  {
    id: 'd1-4', group: 'D1 行内拼接（审查报告 §1.1）', name: '行内加粗 + 原文空格保留',
    html: '<p>第<b>一</b>章 概述</p>', expected: '第**一**章 概述',
  },
  {
    id: 'd2-1', group: 'D2 结构（审查报告 §1.2）', name: '嵌套 ol（子项缩进递归，序号递增）',
    html: '<ol><li>one<ol><li>1.1</li><li>1.2</li></ol></li><li>two</li></ol>',
    expected: '1. one\n   1. 1.1\n   2. 1.2\n2. two',
  },
  {
    id: 'd2-2', group: 'D2 结构（审查报告 §1.2）', name: 'li 内行内加粗/链接',
    html: '<ul><li><b>加粗项</b> 与链接 <a href="https://x">链接</a></li></ul>',
    expected: '- **加粗项** 与链接 [链接](https://x)',
  },
  {
    id: 'd2-3', group: 'D2 结构（审查报告 §1.2）', name: '表格单元格内 <b> 与 <br>（<br>→空格）',
    html: '<table><tr><th>列A</th><th>列B</th></tr><tr><td><b>重点</b> A<br>B</td><td>C</td></tr></table>',
    expected: '| 列A | 列B |\n| --- | --- |\n| **重点** A B | C |',
  },
  {
    id: 'd2-4', group: 'D2 结构（审查报告 §1.2）', name: '多段 blockquote（逐行 > ，段间空行以 > 标记）',
    html: '<blockquote><p>第一段</p><p>第二段</p></blockquote>',
    expected: '> 第一段\n>\n> 第二段',
  },
  {
    id: 'd2-5', group: 'D2 结构（审查报告 §1.2）', name: '锚包图片 [![alt](src)](href)',
    html: '<a href="https://x/y.png"><img src="z.png" alt="图"></a>',
    expected: '[![图](z.png)](https://x/y.png)',
  },
  {
    id: 'd2-6', group: 'D2 结构（审查报告 §1.2）', name: '标题内 <br>（软换行保留为字面 <br>）',
    html: '<h1>A<br>B</h1>',
    expected: '# A<br>B',
  },
  // 第六轮审查报告 §1.2（拉丁相邻被强插空格，P1）：行内标记拆分词/标记包裹时「前后可见字符均
  // [A-Za-z0-9] 就补空格」规则凭空造空格——原文无空格应保持贴靠。d1-1/d1-2/d1-3（既有快照）
  // 已锁「原空白照旧」三例（互不回归），本组补「无空格相邻」两例。
  {
    id: 'd1-5', group: 'D1 行内拼接（第六轮审查报告 §1.2）', name: 'span 拆分拉丁词（原文无空格不得强插）',
    html: '<p>foo<span>bar</span>baz</p>',
    expected: 'foobarbaz',
  },
  {
    id: 'd1-6', group: 'D1 行内拼接（第六轮审查报告 §1.2）', name: '行内 sub 拆词（IP<sub>v6</sub>——原文无空格）',
    html: '<p>IP<sub>v6</sub>地址</p>',
    expected: 'IPv6地址',
  },
  // 第六轮审查报告 §1.3（列表项内多块级段落，P1）：<li> 内 P/DIV 走行内平铺 → 段结构丢失。
  // 期望（CommonMark 列表续行）：首行 marker + 段间空行 + 续行缩进（缩进 = marker 宽度）。
  {
    id: 'd2-7', group: 'D2 结构（第六轮审查报告 §1.3）', name: '列表项内两个 <p>（段间空行 + 续行缩进）',
    html: '<ul><li><p>para one</p><p>para two</p></li></ul>',
    expected: '- para one\n\n  para two',
  },
  {
    id: 'd2-8', group: 'D2 结构（第六轮审查报告 §1.3）', name: '列表项内两个 <div>（块级同理）',
    html: '<ul><li><div>d1</div><div>d2</div></li></ul>',
    expected: '- d1\n\n  d2',
  },
  // 第六轮审查报告 §1.4（PRE 内连续空行被全局归一化吞掉，P2）：末尾 .replace(/\n{3,}/g,'\n\n')
  // 对整篇生效未保护围栏内部——代码块内 3 个空行不得被压缩。
  {
    id: 'd2-9', group: 'D2 结构（第六轮审查报告 §1.4）', name: 'PRE 内连续空行保留（围栏内 \n{3,} 不得归一化）',
    html: '<pre>line1\n\n\n\nline2</pre>',
    expected: '```\nline1\n\n\n\nline2\n```',
  },
];

test('契约组 D：htmlToMarkdown 精确输出快照 —— 契约先红（当前实现输出与快照不符，修复 1.1/1.2 后转绿）', async (t) => {
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message); // 基建缺失（无可用浏览器）——如实红，非契约断言失败（见 CONTRACT.md §5）
      return;
    }
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      const hasFn = await page.evaluate(() => typeof window.__doc2md === 'object' && typeof window.__doc2md.htmlToMarkdown === 'function');
      assert.ok(hasFn, '页面未暴露契约挂钩 window.__doc2md.htmlToMarkdown（docs/architecture.md §7；快照用例依赖）');
      for (const s of HTML_MD_SNAPSHOTS) {
        await t.test(s.id, async () => {
          const actual = await page.evaluate((html) => window.__doc2md.htmlToMarkdown(html), s.html);
          assert.equal(actual, s.expected, `快照 ${s.id}（${s.name}）输出与契约快照不符`);
        });
      }
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 E：sniff 精确快照（纯函数：输入字节 → 类型判定）
// 检查 PDF 前置字节和未知二进制回退。
//       + §3.5 + docs/architecture.md §3 嗅探规则。
// 纪律（断言即规格）：见 CONTRACT.md §2 契约组 E + §8。
// 契约先红（基线 c8d42ad 实测）：E1/E2 红（实现只认 startsWith("%PDF-")、unknown 无二进制启发式）；
// E3/E4 当前已绿（ZIP 魔数识别 + 空文件判定已实现）——如实登记，不强行造红（见 CONTRACT.md §8 口径说明）。
// ---------------------------------------------------------------------------
const SNIFF_CASES = [
  // e1（2026-09-14 设计约定：输入升级为真实形态）：原输入仅 `junk:%PDF-1.4\n`（无 obj/%%EOF）——那正是批 3
  // B2 要修掉的「裸 %PDF 字样」形态（正文提到 `%PDF` 即判 pdf）。升级为「垃圾前缀 + 真实 PDF 结构
  // （`1 0 obj` + `%%EOF`）」，保留本用例原始意图 =「**前置垃圾字节的 PDF 仍判 pdf**」（搜首个 `%PDF`
  // 位置 ≤1024，architecture §3）。口径分工：裸 `%PDF-1.4` 字样 → `text` 由组 V V2-1 覆盖；
  //  含 `obj` 无 `%%EOF` 的截断 PDF → `pdf` 由组 V V2-2 覆盖。
  {
    id: 'e1', name: '垃圾前缀 + 真实 PDF 结构（`%PDF-1.4` + `1 0 obj` + `%%EOF`）——前置垃圾字节的 PDF 仍判 pdf',
    bytes: [
      ...new TextEncoder().encode(
        'junk:%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\ntrailer\n<< /Root 1 0 R >>\nstartxref\n0\n%%EOF\n'
      ),
    ],
    expected: { type: 'pdf' },
  },
  {
    id: 'e2', name: 'MZ 魔数 + 控制字节（exe 改装）——未知二进制',
    bytes: [0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00, 0xff, 0xff],
    expected: { type: 'unknown', detail: 'binary' },
  },
  {
    id: 'e3', name: '普通 zip（PK 魔数，无 word//xl//ppt/ 部件）',
    bytes: [0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00],
    allowedTypes: ['zip', 'unknown'],
    notType: 'text',
  },
  {
    id: 'e4', name: '空文件（0 字节）',
    bytes: [],
    expected: { type: 'unknown', detail: 'empty' },
  },
  // e5（t4 新增）：OLE2 魔数（Word 97-2003 二进制 .doc）——不得判回 text（判 text = 乱码「成功」；
  // 当前实测 type='unknown'/detail='binary'（0x11/0x1A 等控制字节）→ 本断言现绿，如实登记；
  // 允许未来实现新增 type='doc'/'ole2'（友好提示分支）——机制不绑定，只锁「不得判回 text」）
  // t10 口径补充：允许集合加入 'ole2'（第五轮审查报告 §1.6 建议改通用类型名——实现路径不绑定，用户已拍板 B+C 批）
  {
    id: 'e5', name: 'OLE2 魔数（D0CF11E0A1B11AE1 + NUL 密集）—— .doc/.xls/.ppt 老格式，不得判回 text',
    bytes: [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
    allowedTypes: ['unknown', 'doc', 'ole2'],
    notType: 'text',
  },
];

test('契约组 E：sniff 精确快照 —— 契约先红（E1/E2 红；E3/E4 现绿，如实登记）', async (t) => {
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message); // 基建缺失——如实红，非契约断言失败（见 CONTRACT.md §5）
      return;
    }
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      const hasFn = await page.evaluate(() => typeof window.__doc2md === 'object' && typeof window.__doc2md.sniff === 'function');
      assert.ok(hasFn, '页面未暴露契约挂钩 window.__doc2md.sniff（docs/architecture.md §7；快照用例依赖）');
      for (const c of SNIFF_CASES) {
        await t.test(c.id, async () => {
          const res = await page.evaluate((bytes) => window.__doc2md.sniff(new Uint8Array(bytes)), c.bytes);
          if (c.expected) {
            assert.deepEqual(res, c.expected, `sniff 快照 ${c.id}（${c.name}）与契约不符`);
          } else {
            assert.ok(c.allowedTypes.includes(res.type), `sniff 快照 ${c.id}（${c.name}）type=${res.type} 不在允许集合 ${JSON.stringify(c.allowedTypes)}`);
            if (c.notType) assert.notEqual(res.type, c.notType, `sniff 快照 ${c.id}（${c.name}）不得判回 ${c.notType}`);
          }
        });
      }
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 F：GBK/GB18030 中文解码（P1 · RELEASE.md 二批；审查报告 §1.4）
// 依据：审查报告 §1.4（P1：无 BOM 的 GBK 文本/HTML 当前按 UTF-8 容错解码 → 乱码「转换成功」）。
// 断言（断言语义）：
//   F1 纯函数：decodeText(bytes) 输出必须含「中文测试」（字节 = CP936/GB2312 兼容码，见下）。
//   F2 全链路：convert(.txt GBK 字节) → markdown 含「中文测试」。
//   F3 GBK HTML：含 <meta charset="gbk"> 的 GBK 编码 HTML → convert → markdown 含「中文测试GBK段落」。
// 契约先红：当前 decodeText 只认 BOM/UTF-16，无 BOM 一律 UTF-8 容错 → 三例均乱码（红）。
// 字节来源（确定性，Node 无 GBK 编码器故硬编码）：'中文测试'.encode('GBK') = D6D0 CEC4 B2E2 CAD4。
// ---------------------------------------------------------------------------
const GBK_ZHONGWEN = [0xD6, 0xD0, 0xCE, 0xC4, 0xB2, 0xE2, 0xCA, 0xD4]; // '中文测试'（GBK/CP936）
// '<html><head><meta charset="gbk"></head><body><p>中文测试GBK段落</p></body></html>'（GBK 编码，ASCII 字符同码位）
const GBK_HTML = [
  0x3c, 0x68, 0x74, 0x6d, 0x6c, 0x3e, 0x3c, 0x68, 0x65, 0x61, 0x64, 0x3e, 0x3c, 0x6d, 0x65, 0x74,
  0x61, 0x20, 0x63, 0x68, 0x61, 0x72, 0x73, 0x65, 0x74, 0x3d, 0x22, 0x67, 0x62, 0x6b, 0x22, 0x3e,
  0x3c, 0x2f, 0x68, 0x65, 0x61, 0x64, 0x3e, 0x3c, 0x62, 0x6f, 0x64, 0x79, 0x3e, 0x3c, 0x70, 0x3e,
  0xd6, 0xd0, 0xce, 0xc4, 0xb2, 0xe2, 0xca, 0xd4, 0x47, 0x42, 0x4b, 0xb6, 0xce, 0xc2, 0xe4, 0x3c,
  0x2f, 0x70, 0x3e, 0x3c, 0x2f, 0x62, 0x6f, 0x64, 0x79, 0x3e, 0x3c, 0x2f, 0x68, 0x74, 0x6d, 0x6c,
  0x3e,
]; // '中文测试GBK段落' = D6D0CEC4B2E2CAD4 'GBK' B6CEC2E4
// t23（第四轮）扩展 ×3 的字节（Node 无 Big5/GB2312 编码器故硬编码）：
// '<html><head><meta charset="big5"></head><body><p>你好</p></body></html>' 的 Big5 编码（CP950；你好 = A7 41 A6 6E）
const BIG5_HTML = [
  0x3c, 0x68, 0x74, 0x6d, 0x6c, 0x3e, 0x3c, 0x68, 0x65, 0x61, 0x64, 0x3e, 0x3c, 0x6d, 0x65, 0x74, 0x61, 0x20, 0x63, 0x68, 0x61, 0x72, 0x73, 0x65, 0x74, 0x3d, 0x22, 0x62, 0x69, 0x67, 0x35, 0x22, 0x3e, 0x3c, 0x2f, 0x68, 0x65, 0x61, 0x64, 0x3e, 0x3c, 0x62, 0x6f, 0x64, 0x79, 0x3e, 0x3c, 0x70, 0x3e, 0xa7, 0x41, 0xa6, 0x6e, 0x3c, 0x2f, 0x70, 0x3e, 0x3c, 0x2f, 0x62, 0x6f, 0x64, 0x79, 0x3e, 0x3c, 0x2f, 0x68, 0x74, 0x6d, 0x6c, 0x3e,
];
// '<html><head><meta name="viewport" content="width=device-width"><meta charset="gb2312"></head><body><p>hello 你好</p></body></html>' 的 GB2312 编码（CP936 兼容；你好 = C4 E3 BA C3）
const GB2312_HTML = [
  0x3c, 0x68, 0x74, 0x6d, 0x6c, 0x3e, 0x3c, 0x68, 0x65, 0x61, 0x64, 0x3e, 0x3c, 0x6d, 0x65, 0x74, 0x61, 0x20, 0x6e, 0x61, 0x6d, 0x65, 0x3d, 0x22, 0x76, 0x69, 0x65, 0x77, 0x70, 0x6f, 0x72, 0x74, 0x22, 0x20, 0x63, 0x6f, 0x6e, 0x74, 0x65, 0x6e, 0x74, 0x3d, 0x22, 0x77, 0x69, 0x64, 0x74, 0x68, 0x3d, 0x64, 0x65, 0x76, 0x69, 0x63, 0x65, 0x2d, 0x77, 0x69, 0x64, 0x74, 0x68, 0x22, 0x3e, 0x3c, 0x6d, 0x65, 0x74, 0x61, 0x20, 0x63, 0x68, 0x61, 0x72, 0x73, 0x65, 0x74, 0x3d, 0x22, 0x67, 0x62, 0x32, 0x33, 0x31, 0x32, 0x22, 0x3e, 0x3c, 0x2f, 0x68, 0x65, 0x61, 0x64, 0x3e, 0x3c, 0x62, 0x6f, 0x64, 0x79, 0x3e, 0x3c, 0x70, 0x3e, 0x68, 0x65, 0x6c, 0x6c, 0x6f, 0x20, 0xc4, 0xe3, 0xba, 0xc3, 0x3c, 0x2f, 0x70, 0x3e, 0x3c, 0x2f, 0x62, 0x6f, 0x64, 0x79, 0x3e, 0x3c, 0x2f, 0x68, 0x74, 0x6d, 0x6c, 0x3e,
];
// 'hello world 你好' 的 GBK 编码（16 字节：12 ASCII + 4 GBK——替换字符占比 <30% 漏判场景）
const GBK_SHORT = [0x68, 0x65, 0x6c, 0x6c, 0x6f, 0x20, 0x77, 0x6f, 0x72, 0x6c, 0x64, 0x20, 0xc4, 0xe3, 0xba, 0xc3];

test('契约组 F：GBK 中文解码 —— 契约先红（当前无 BOM 一律 UTF-8 容错 → 乱码）', async (t) => {
  // F-0（t10 新增）：sample-truncated.txt（§1.4 FFFD 用例）样例锁（静态——B 组风格）
  await t.test('F-0 sample-truncated.txt 存在且与 manifest 字节级一致', () => {
    const p = nodePath.join(DATA, 'sample-truncated.txt');
    assert.ok(fs.existsSync(p), 'sample-truncated.txt 缺失——请运行 npm run gen:samples');
    const rec = readManifest().files['sample-truncated.txt'];
    assert.ok(rec, 'sample-truncated.txt 未登记于 manifest');
    const buf = fs.readFileSync(p);
    assert.equal(buf.length, rec.bytes, '大小与 manifest 不一致（样例被改动）');
    assert.equal(crypto.createHash('sha256').update(buf).digest('hex'), rec.sha256, 'SHA 与 manifest 不一致（样例被改动）');
  });
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message); // 基建缺失——如实红，非契约断言失败（见 CONTRACT.md §5）
      return;
    }
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      await t.test('F1 decodeText 纯函数：GBK 字节「中文测试」→ 输出含「中文测试」', async () => {
        const actual = await page.evaluate((bytes) => window.__doc2md.decodeText(new Uint8Array(bytes)), GBK_ZHONGWEN);
        assert.ok(actual.includes('中文测试'), `decodeText 输出未含「中文测试」：${JSON.stringify(actual)}（GBK 兜底解码缺失，审查报告 §1.4）`);
      });
      await t.test('F2 convert 全链路：GBK .txt → markdown 含「中文测试」', async () => {
        const res = await page.evaluate(
          (bytes) => window.__doc2md.convert(new File([new Uint8Array(bytes)], 'gbk.txt')),
          GBK_ZHONGWEN
        );
        assert.equal(res.error, undefined, `convert 返回错误：${res.error}`);
        assert.ok(res.markdown.includes('中文测试'), `GBK 文本转换输出未含「中文测试」：${JSON.stringify(res.markdown)}`);
      });
      await t.test('F3 GBK HTML（<meta charset="gbk">）：convert → markdown 含「中文测试GBK段落」', async () => {
        const res = await page.evaluate(
          (bytes) => window.__doc2md.convert(new File([new Uint8Array(bytes)], 'gbk.html')),
          GBK_HTML
        );
        assert.equal(res.error, undefined, `convert 返回错误：${res.error}`);
        assert.ok(res.markdown.includes('中文测试GBK段落'), `GBK HTML 转换输出未含「中文测试GBK段落」：${JSON.stringify(res.markdown)}`);
      });
      await t.test('F4 Big5 HTML（<meta charset="big5">）：convert → markdown 含「你好」', async () => {
        // 字节 = '<html><head><meta charset="big5"></head><body><p>你好</p></body></html>' 的 Big5 编码（CP950）
        const res = await page.evaluate(
          (bytes) => window.__doc2md.convert(new File([new Uint8Array(bytes)], 'big5.html')),
          BIG5_HTML
        );
        assert.equal(res.error, undefined, `convert 返回错误：${res.error}`);
        assert.ok(res.markdown.includes('你好'), `Big5 转换输出未含「你好」：${JSON.stringify(res.markdown)}（当前 meta 命中后统一按 gb18030 解码——Big5 字节被 gb18030 误读）`);
      });
      await t.test('F5 viewport 前置 + GB2312 HTML：convert → markdown 含「hello 你好」', async () => {
        // 字节 = '<html><head><meta name="viewport" content="width=device-width"><meta charset="gb2312"></head><body><p>hello 你好</p></body></html>' 的 GB2312 编码
        const res = await page.evaluate(
          (bytes) => window.__doc2md.convert(new File([new Uint8Array(bytes)], 'gb2312-viewport.html')),
          GB2312_HTML
        );
        assert.equal(res.error, undefined, `convert 返回错误：${res.error}`);
        assert.ok(res.markdown.includes('hello 你好'), `GB2312（viewport 前置）转换输出未含「hello 你好」：${JSON.stringify(res.markdown)}（当前只查第一个 <meta>——viewport 无 charset → 属性漏检 → 不重解）`);
      });
      await t.test('F6 无 meta 短中文 GBK：输出无 U+FFFD 且含「hello world 你好」', async () => {
        // 字节 = 'hello world 你好' 的 GBK 编码（16 字节：12 ASCII + 4 GBK）
        const res = await page.evaluate(
          (bytes) => window.__doc2md.convert(new File([new Uint8Array(bytes)], 'gbk-short.txt')),
          GBK_SHORT
        );
        assert.equal(res.error, undefined, `convert 返回错误：${res.error}`);
        assert.ok(!res.markdown.includes('\uFFFD'), `输出含替换字符 U+FFFD：${JSON.stringify(res.markdown)}（短 GBK 中文替换占比 <30% 未触发兜底）`);
        assert.ok(res.markdown.includes('hello world 你好'), `输出未含「hello world 你好」：${JSON.stringify(res.markdown)}`);
      });
      // F7（t10 新增）：FFFD 过度触发（第五轮审查报告 §1.4，P2）——UTF-8 文本截掉**最后一个字节**
      // （'你好世界，这是一个测试文档。' 的 42 B → 41 B，结尾 E3 80 残序列 → 1 个 U+FFFD）。
      // 断言语义：1 个坏字节只损坏尾部，不得整篇改判 GB18030（当前「任意 FFFD → gb18030 重解」→ 整篇 mojibake）；
      // 断言锚 = 正常中文子串「你好世界，这是一个测试文档」存在 + mojibake 签名「浣犲ソ」不得出现（防假绿）。
      await t.test('F7 UTF-8 末尾截断一字节：不整篇 mojibake（含正常中文子串 + 无 GB18030 签名；§1.4 FFFD 过度触发）', async () => {
        const b64t = fs.readFileSync(nodePath.join(DATA, 'sample-truncated.txt')).toString('base64');
        const rt = await page.evaluate(
          async (arg) => {
            const bytes = Uint8Array.from(atob(arg.b64), (ch) => ch.charCodeAt(0));
            return window.__doc2md.convert(new File([bytes], 'sample-truncated.txt'));
          },
          { b64: b64t }
        );
        assert.equal(rt.error, undefined, `convert 返回错误：${rt.error}`);
        const mdt = rt.markdown || '';
        assert.ok(
          mdt.includes('你好世界，这是一个测试文档'),
          `整篇 mojibake（1 个坏字节即触发整篇 GB18030 重解）：${JSON.stringify(mdt)}（FFFD 过度触发——应只损坏尾部 1 字符；修复方向=FFFD 占比阈值/双解码评分）`
        );
        assert.ok(!mdt.includes('浣犲ソ'), `输出含 GB18030 mojibake 签名「浣犲ソ」：${JSON.stringify(mdt.slice(0, 80))}`);
      });
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 G：xlsx 多 sheet 截断（P1 · RELEASE.md 二批；审查报告 §1.5）
// 样例：tests/data/real-multisheet.xlsx（6 sheet 合成样例，gen-samples 确定性生成；T-3 新名不覆盖既有锁）。
// 断言（断言语义）：
//   G1 meta.truncated === true（6 sheets > 上限 5；当前 convert 顶层 meta 未同步转换器结果 → 恒 false，红）。
//   G2 warnings 任一含「前 5 个 sheet」（语义核心词；当前文案为「全簿共 N 行」且因 readSheetNames 缺失
//      warning 为空 → 红）。宽松处：只约束「前 5 个 sheet」子串，不绑定具体句式。
//   G3 输出恰好 5 个 `### Sheet:` 分区（v1 上限每 sheet 一对一输出；只读前 5 个）。
// 契约先红：当前浏览器 bundle 未导出 readSheetNames → 实际只读 1 个 sheet，三例均红（实测：
// truncated=false、warnings=[]、Sheet 分区 1 个）。注意：根因比审查报告 §1.5 记录的更深一层
// （bundle 无 readSheetNames 导出），实现方须自行解决 sheet 列表读取后使其转绿。
// ---------------------------------------------------------------------------
test('契约组 G：xlsx 截断（real-multisheet.xlsx，6 sheets > 上限 5）—— 契约先红', async (t) => {
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  assert.ok(fs.existsSync(nodePath.join(DATA, 'real-multisheet.xlsx')), 'real-multisheet.xlsx 缺失——请运行 npm run gen:samples');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message); // 基建缺失——如实红，非契约断言失败（见 CONTRACT.md §5）
      return;
    }
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      const b64 = fs.readFileSync(nodePath.join(DATA, 'real-multisheet.xlsx')).toString('base64');
      const res = await page.evaluate(
        async (arg) => {
          const bytes = Uint8Array.from(atob(arg.b64), (ch) => ch.charCodeAt(0));
          return window.__doc2md.convert(new File([bytes], 'real-multisheet.xlsx'));
        },
        { b64 }
      );
      assert.equal(res.error, undefined, `convert 返回错误: ${res.error}`);
      await t.test('G1 meta.truncated === true（6 sheets > 上限 5）', () => {
        assert.equal(res.meta.truncated, true, `meta.truncated=${res.meta.truncated}——转换器截断结果未同步到 meta（审查报告 §1.5）`);
      });
      await t.test('G2 warnings 含「前 5 个 sheet」语义', () => {
        const w = (res.meta.warnings || []).join(' ');
        assert.ok(w.includes('前 5 个 sheet'), `warnings 未含「前 5 个 sheet」：${JSON.stringify(res.meta.warnings)}`);
      });
      await t.test('G3 输出恰好 5 个 ### Sheet: 分区（只读前 5 个）', () => {
        const n = ((res.markdown || '').match(/### Sheet:/g) || []).length;
        assert.equal(n, 5, `### Sheet: 分区数=${n}（期望 5——v1 上限 5 个 sheet，超出后需 warning + meta.truncated）`);
      });
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 G2：xlsx 大行数（L4 性能 / L5 文案微瑕；t32 契约先红）
// 样例 real-big.xlsx（单 sheet 50,000 行 × 3 列，确定性/幂等/manifest 字节锁——773,494 B <1MB）。
// 断言语义（如实注明）：
//   L4a 性能 <3000ms：**任务预期「当前全量解析 50K 行预计超 → 红」未成立**——t32 实测 877ms（当前绿）。
//      本断言保留为**性能防回归**（流式改造 t33 后不得变慢；阈值 3000ms 是已拍板口径，未擅改）。
//   L4b 护栏：输出表行 ≤1001（head+sep+1000 body）+ truncated===true + warnings 含「每 sheet 保留前 1000 行」
//      ——现有实现已满足（绿，登记）。
//   L5 文案微瑕：单 sheet 无未读时输出/warnings 不得含「另有 0 个」（当前 truncated 文案含
//     「另有 0 个 sheet 未读取」→ 红——语义：仅当 skipped>0 才出现在文案）。
// ---------------------------------------------------------------------------
test('契约组 G2：xlsx 大行数（L4 性能/L4b 护栏/L5 文案）—— L5 先红，L4a 如实登记', async (t) => {
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  assert.ok(fs.existsSync(nodePath.join(DATA, 'real-big.xlsx')), 'real-big.xlsx 缺失——请运行 npm run gen:samples');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message); // 基建缺失——如实红，非契约断言失败（见 CONTRACT.md §5）
      return;
    }
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      const b64 = fs.readFileSync(nodePath.join(DATA, 'real-big.xlsx')).toString('base64');
      const t0 = Date.now();
      const res = await page.evaluate(
        async (arg) => {
          const bytes = Uint8Array.from(atob(arg.b64), (ch) => ch.charCodeAt(0));
          return window.__doc2md.convert(new File([bytes], 'real-big.xlsx'));
        },
        { b64 }
      );
      const externalMs = Date.now() - t0;
      assert.equal(res.error, undefined, `convert 返回错误: ${res.error}`);
      const md = res.markdown || '';
      const tableLines = md.split('\n').filter((l) => /^\|.*\|$/.test(l)).length;
      await t.test('L4a 性能：convert(real-big.xlsx) < 3000ms（当前绿 877ms——防回归；t33 流式后不得变慢）', () => {
        assert.ok(
          externalMs < 3000,
          `50K 行 xlsx 转换耗时 ${externalMs}ms ≥ 3000ms（性能防回归：流式优化 t33 前置基线 877ms（sample 实测），优化后不得退化；阈值 3000ms = 任务拍板口径）`
        );
      });
      await t.test('L4b 护栏：输出表行 ≤1001 + meta.truncated===true + 「每 sheet 保留前 1000 行」提示', () => {
        assert.ok(tableLines <= 1001, `表行 ${tableLines}（期望 ≤1001 = 表头+分隔+1000 数据行）`);
        assert.equal(res.meta.truncated, true, 'meta.truncated 应为 true（50K 行 > 上限 1000）');
        const w = (res.meta.warnings || []).join(' ');
        assert.ok(w.includes('每 sheet 保留前 1000 行'), `warnings 缺截断提示：${JSON.stringify(res.meta.warnings)}`);
      });
      await t.test('L5 文案微瑕：单 sheet 无未读时输出/warnings 不含「另有 0 个」（当前 truncated 文案含 → 红）', () => {
        const all = md + (res.meta.warnings || []).join(' ');
        assert.ok(
          !all.includes('另有 0 个'),
          `输出含「另有 0 个」：${JSON.stringify((res.meta.warnings || []).join(' '))}（单 sheet 无未读——「另有 0 个 sheet 未读取」语义错误，应仅在 skipped>0 时出现）`
        );
      });

      // L4c（2026-09-17 设计约定 形态①，先红）：**截断提示写进产出** —— 现有截断只走界面 `warnings`，
      //   下载/转发的 `.md` 与完整产出**外观无差别**（真机实测：3,054 行输入 → 恰好 1000 数据行且零标记；
      //   手机侧整合报告 §3.7 登记）。口径（形态①）：**仅在 truncated 时**于 `.md` **首行**插一条单行
      //   HTML 注释（渲染不可见、原文可 grep），内容必须带截断原文；**未截断件不得出现**（防误标）。
      await t.test('L4c 截断提示写进产出：首行单行 HTML 注释 + 含截断原文', () => {
        const lines = md.split('\n');
        assert.ok(
          lines[0].startsWith('<!-- doc2md: 内容已截断'),
          `截断产出的首行不是截断注释：${JSON.stringify(lines[0].slice(0, 80))}（形态①：首行应插入 "<!-- doc2md: 内容已截断 …" 注释——下载/转发的 .md 必须看得出被截断）`
        );
        assert.ok(lines[0].endsWith('-->'), `首行注释未以 --> 收尾（须单行注释）：${JSON.stringify(lines[0].slice(0, 120))}`);
        assert.ok(
          lines[0].includes('每 sheet 保留前 1000 行'),
          `注释未带截断原文（应含「每 sheet 保留前 1000 行」以便复核口径）：${JSON.stringify(lines[0].slice(0, 160))}`
        );
        assert.equal(lines[1], '', '首行注释后应紧跟一个空行再接正文');
      });
      // L4c-2 反向守卫：未截断的小 xlsx（sample.xlsx）产出**不得**出现该注释（防误标/防无条件插入）
      const smallB64 = fs.readFileSync(nodePath.join(DATA, 'sample.xlsx')).toString('base64');
      const smallRes = await page.evaluate(
        async (arg) => {
          const bytes = Uint8Array.from(atob(arg.b64), (ch) => ch.charCodeAt(0));
          return window.__doc2md.convert(new File([bytes], 'sample.xlsx'));
        },
        { b64: smallB64 }
      );
      await t.test('L4c-2 未截断产出不得含截断注释（防误标）', () => {
        const smd = smallRes.markdown || '';
        assert.ok(
          !smd.includes('<!-- doc2md:'),
          `未截断产出（sample.xlsx，meta.truncated=${smallRes.meta && smallRes.meta.truncated}）含截断注释：${JSON.stringify(smd.slice(0, 80))}`
        );
      });

      // L6：inlineStr 单元格（样例 sample-inlinestr.xlsx；t35 契约先红——t34 发现项）
      // 断言语义：t="inlineStr" 单元格（文本在 <is><t>，不在 <v>）文本不得丢失——输出含
      //   「INLINE-STR-OK-2026」与「内联中文」（当前流式 xlsxParseSheet inlineStr 分支读 c.v → 空 → 红）
      assert.ok(fs.existsSync(nodePath.join(DATA, 'sample-inlinestr.xlsx')), 'sample-inlinestr.xlsx 缺失——请运行 npm run gen:samples');
      const b64i = fs.readFileSync(nodePath.join(DATA, 'sample-inlinestr.xlsx')).toString('base64');
      const ri = await page.evaluate(
        async (arg) => {
          const bytes = Uint8Array.from(atob(arg.b64), (ch) => ch.charCodeAt(0));
          return window.__doc2md.convert(new File([bytes], 'sample-inlinestr.xlsx'));
        },
        { b64: b64i }
      );
      assert.equal(ri.error, undefined, `convert 返回错误: ${ri.error}`);
      await t.test('L6 inlineStr 单元格文本保留（INLINE-STR-OK-2026 / 内联中文——当前读 <v> → 空）', () => {
        const mdi = ri.markdown || '';
        for (const tok of ['INLINE-STR-OK-2026', '内联中文', '共享文本']) {
          assert.ok(mdi.includes(tok), `输出缺 inlineStr/对照文本「${tok}」：${JSON.stringify(mdi.slice(0, 200))}（t=inlineStr 文本在 <is><t>——流式解析读 c.v 丢失）`);
        }
      });
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 G3：xlsx sheet 映射错位（第五轮审查报告 §1.1，P1 静默错数据；契约先红 t7）
// 样例：tests/data/sample-shuffle-sheets.xlsx——workbook.xml 顺序 First→rId1、Second→rId2；
//   xl/_rels/workbook.xml.rels **反指** rId1→worksheets/sheet2.xml（内容 BBB）、
//   rId2→worksheets/sheet1.xml（内容 AAA）；两文件均存在且各自内容表内含共享串 AAA/BBB——Excel
//   拖动标签重排/删表后的真实形态（仅重排时文件名与顺序脱钩、不抛错 → 静默错位）。
//   确定性生成 + manifest 字节锁（gen-samples；既有 G 组 real-multisheet 断言零改动）。
// 断言语义：sheet 名来自 xl/workbook.xml 的 tab 顺序，内容必须按 rels 的 r:id→Target 映射取
//   （「名 ↔ sheetN.xml」按索引一一对应不成立——当前实现按 sheet{i+1} 读 → 错位 → 红）：
//   G3-1 输出恰 2 个 ### Sheet: 分区（First/Second）；G3-2 First 段落含 BBB、Second 段落含 AAA；
//   G3-3 无 error/warnings（最危险形态 = 成功但不正确——静默错数据）。
// ---------------------------------------------------------------------------
test('契约组 G3：xlsx sheet 映射错位（sample-shuffle-sheets.xlsx；第五轮审查报告 §1.1）—— 契约先红', async (t) => {
  await t.test('G3-0 sample-shuffle-sheets.xlsx 存在且与 manifest 字节级一致', () => {
    const p = nodePath.join(DATA, 'sample-shuffle-sheets.xlsx');
    assert.ok(fs.existsSync(p), 'sample-shuffle-sheets.xlsx 缺失——请运行 npm run gen:samples');
    const rec = readManifest().files['sample-shuffle-sheets.xlsx'];
    assert.ok(rec, 'sample-shuffle-sheets.xlsx 未登记于 manifest');
    const buf = fs.readFileSync(p);
    assert.equal(buf.length, rec.bytes, '大小与 manifest 不一致（样例被改动）');
    assert.equal(crypto.createHash('sha256').update(buf).digest('hex'), rec.sha256, 'SHA 与 manifest 不一致（样例被改动）');
  });

  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message); // 基建缺失——如实红，非契约断言失败（见 CONTRACT.md §5）
      return;
    }
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      const b64 = fs.readFileSync(nodePath.join(DATA, 'sample-shuffle-sheets.xlsx')).toString('base64');
      const res = await page.evaluate(
        async (arg) => {
          const bytes = Uint8Array.from(atob(arg.b64), (ch) => ch.charCodeAt(0));
          return window.__doc2md.convert(new File([bytes], 'sample-shuffle-sheets.xlsx'));
        },
        { b64 }
      );
      const md = res.markdown || '';
      const sections = {};
      for (const part of md.split('### Sheet: ').slice(1)) {
        const nl = part.indexOf('\n');
        sections[part.slice(0, nl).trim()] = part.slice(nl + 1).trim();
      }
      await t.test('G3-1 输出恰 2 个 ### Sheet: 分区（First/Second）', () => {
        assert.deepEqual(Object.keys(sections).sort(), ['First', 'Second'], `分区名=${JSON.stringify(Object.keys(sections))}（期望 First/Second——workbook 的 tab 顺序）`);
      });
      await t.test('G3-2 First 含 BBB、Second 含 AAA（名↔内容按 rels r:id→Target 映射）', () => {
        assert.ok(sections['First'] && sections['First'].includes('BBB'), `First 段落=${JSON.stringify(sections['First'])}（当前自解析按 sheet{i+1} 索引读 → 内容与名错位——First 应为 rels 目标 sheet2.xml 的 BBB）`);
        assert.ok(sections['Second'] && sections['Second'].includes('AAA'), `Second 段落=${JSON.stringify(sections['Second'])}（Second 应为 rels 目标 sheet1.xml 的 AAA）`);
      });
      await t.test('G3-3 无 error/warnings（当前为静默错位——成功但不正确，最危险形态；修复属静默纠错不警告）', () => {
        assert.equal(res.error, undefined, `convert 返回错误：${res.error}`);
        assert.deepEqual(res.meta.warnings || [], [], `warnings=${JSON.stringify(res.meta.warnings)}——错位场景当前无任何提示（P1 静默错数据）`);
      });
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});
// ---------------------------------------------------------------------------
// 契约组 G4：损坏 xlsx 越界防护 + xlsx backend 枚举（第五轮审查报告 §1.5/§1.7；契约先红 t10）
// 样例：
//   sample-corrupt-xlsx.xlsx（合成 113 B：PK\x03 本地头名 'xl/workbook.xml'（sniff 判 xlsx）
//     + 中央目录条目 localOff=0x7FFFFF00 **越界** + EOCD count=1）——zipEntry 匹配后读
//     localOff+26 → DataView 越界裸 RangeError 透传（当前 xlsxSheetNames 先于自解析调用，未捕获）。
// 断言（断言语义；机制不绑定）：
//   G4-1 convert(corrupt.xlsx) 不得透出裸实现异常（DataView 越界/typed array 长度/RangeError 类
//     ——V8 经典文案 'Offset is outside the bounds of the DataView'，本环境实测 'Invalid typed array
//     length: -2147483309'，引擎差异同类）——应回退库解析或友好错误（当前裸异常经顶层 catch
//     包装成「转换失败：<裸异常>」→ 红）。
//   G4-2 convert(sample.xlsx) meta.backend === 'xlsx-self'（§1.7 用户已拍板枚举扩展：
//     'builtin'|'mammoth'|'pdfjs'|'tesseract'|'read-excel-file'|'xlsx-self'；自解析路径当前
//     恒返回 'read-excel-file'（信息失真）→ 红）。既有 C 组断言无 backend 引用（登记：无需改既有断言；
//     architecture.md §2 枚举行同步属实现侧/文档侧批次，见 §7）。
// ---------------------------------------------------------------------------
test('契约组 G4：损坏 xlsx 越界防护 + xlsx-self backend（sample-corrupt-xlsx.xlsx；第五轮审查报告 §1.5/§1.7）—— 契约先红', async (t) => {
  await t.test('G4-0 sample-corrupt-xlsx.xlsx 存在且与 manifest 字节级一致', () => {
    const p = nodePath.join(DATA, 'sample-corrupt-xlsx.xlsx');
    assert.ok(fs.existsSync(p), 'sample-corrupt-xlsx.xlsx 缺失——请运行 npm run gen:samples');
    const rec = readManifest().files['sample-corrupt-xlsx.xlsx'];
    assert.ok(rec, 'sample-corrupt-xlsx.xlsx 未登记于 manifest');
    const buf = fs.readFileSync(p);
    assert.equal(buf.length, rec.bytes, '大小与 manifest 不一致（样例被改动）');
    assert.equal(crypto.createHash('sha256').update(buf).digest('hex'), rec.sha256, 'SHA 与 manifest 不一致（样例被改动）');
  });

  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message); // 基建缺失——如实红，非契约断言失败（见 CONTRACT.md §5）
      return;
    }
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      const b64c = fs.readFileSync(nodePath.join(DATA, 'sample-corrupt-xlsx.xlsx')).toString('base64');
      const rc = await page.evaluate(
        async (arg) => {
          const bytes = Uint8Array.from(atob(arg.b64), (ch) => ch.charCodeAt(0));
          return window.__doc2md.convert(new File([bytes], 'sample-corrupt-xlsx.xlsx'));
        },
        { b64: b64c }
      );
      await t.test('G4-1 越界防护：convert 不得透出裸实现异常（DataView/typed array/RangeError 类——应回退或友好错误）', () => {
        // 语义：zipEntry 无边界校验 → 内部异常（V8 经典文案 'Offset is outside the bounds of the DataView'；
        // 本环境实测 'Invalid typed array length: -2147483309'——引擎差异，同为裸异常透传）经顶层
        // catch 包装成「转换失败：<裸异常>」——用户可见实现内幕 = 泄漏。断言按异常**类别**匹配，
        // 不绑定单个文案（裸异常清单：DataView 越界/typed array 长度/RangeError）。
        const err = rc.error || '';
        assert.ok(
          !/Offset is outside the bounds of the DataView|Invalid typed array length|RangeError/.test(err),
          `裸实现异常透传：${JSON.stringify(err)}（zipEntry localOff 无边界校验——应回退库解析或友好错误；修复方向=localOff + 30 > n 返回 null）`
        );
      });
      const b64s = fs.readFileSync(nodePath.join(DATA, 'sample.xlsx')).toString('base64');
      const rs = await page.evaluate(
        async (arg) => {
          const bytes = Uint8Array.from(atob(arg.b64), (ch) => ch.charCodeAt(0));
          return window.__doc2md.convert(new File([bytes], 'sample.xlsx'));
        },
        { b64: b64s }
      );
      await t.test('G4-2 自解析路径 backend=\'xlsx-self\'（§1.7 枚举扩展；当前恒 read-excel-file → 信息失真）', () => {
        assert.equal(rs.error, undefined, `convert 返回错误：${rs.error}`);
        assert.equal(
          rs.meta.backend,
          'xlsx-self',
          `backend=${rs.meta.backend}（自解析路径应按实际引擎报 xlsx-self——用户已拍板枚举扩展；当前恒 read-excel-file 无法区分引擎）`
        );
      });
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});
// ---------------------------------------------------------------------------
// 契约组 G5：xlsx 日期格式化（第六轮审查报告 §2.3，P1；契约先红 t13）
// 样例：tests/data/sample-numfmt-date.xlsx（合成：styles.xml cellXfs → `<xf numFmtId="14"
//   applyNumberFormat="1"/>`（内置日期）+ 序列号 45123 / 45292.75；gen-samples 确定性 + manifest 字节锁）。
// 断言语义（口径：README「日期/数字格式化」宣称 + 报告「至少 YYYY-MM-DD」）：
//   G5-1 convert(sample-numfmt-date.xlsx) 输出含 `2023-07-16`（45123，报告/Excel 口径确认）与
//     `2024-01-01`（45292.75 → 2024-01-01T18:00 的日期部分——任务书「2023-12-02」估值为误，
//     以 1899-12-30 + 序列号精确计算为准）；当前原样输出 `45123`/`45292.75`（静默无 warning）→ 红。
//   G5-2 real-date.xlsx（t="d" ISO 日期）输出含 `2021-06-10` 且**不得带时间**（当前
//     `2021-06-10T00:47:45.700Z` 原样 → 红）——「日期」口径 = 只到天。
// 实现路径不绑定（styles.xml numFmt 解析 / 检测日期样式回退库路径 / warning 冒泡——断言只锁输出形态）。
// ---------------------------------------------------------------------------
test('契约组 G5：xlsx 日期格式化（sample-numfmt-date.xlsx / real-date.xlsx；第六轮审查报告 §2.3）—— 契约先红', async (t) => {
  await t.test('G5-0 sample-numfmt-date.xlsx 存在且与 manifest 字节级一致', () => {
    const p = nodePath.join(DATA, 'sample-numfmt-date.xlsx');
    assert.ok(fs.existsSync(p), 'sample-numfmt-date.xlsx 缺失——请运行 npm run gen:samples');
    const rec = readManifest().files['sample-numfmt-date.xlsx'];
    assert.ok(rec, 'sample-numfmt-date.xlsx 未登记于 manifest');
    const buf = fs.readFileSync(p);
    assert.equal(buf.length, rec.bytes, '大小与 manifest 不一致（样例被改动）');
    assert.equal(crypto.createHash('sha256').update(buf).digest('hex'), rec.sha256, 'SHA 与 manifest 不一致（样例被改动）');
  });

  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message); // 基建缺失——如实红，非契约断言失败（见 CONTRACT.md §5）
      return;
    }
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      const b64n = fs.readFileSync(nodePath.join(DATA, 'sample-numfmt-date.xlsx')).toString('base64');
      const rn = await page.evaluate(
        async (arg) => {
          const bytes = Uint8Array.from(atob(arg.b64), (ch) => ch.charCodeAt(0));
          return window.__doc2md.convert(new File([bytes], 'sample-numfmt-date.xlsx'));
        },
        { b64: b64n }
      );
      await t.test('G5-1 numFmt=14 序列号 → YYYY-MM-DD（45123 → 2023-07-16；45292.75 → 2024-01-01）', () => {
        assert.equal(rn.error, undefined, `convert 返回错误：${rn.error}`);
        const md = rn.markdown || '';
        assert.ok(md.includes('2023-07-16'), `序列号 45123 未格式化为 2023-07-16：${JSON.stringify(md)}（当前原样输出 45123——自解析不读 styles.xml numFmt；修复方向=numFmt 内置日期 id 14 解析/回退库路径）`);
        assert.ok(md.includes('2024-01-01'), `序列号 45292.75 未格式化为 2024-01-01：${JSON.stringify(md)}（45292.75 = 2024-01-01T18:00——日期部分应 2024-01-01）`);
      });
      const b64d = fs.readFileSync(nodePath.join(DATA, 'real-date.xlsx')).toString('base64');
      const rd = await page.evaluate(
        async (arg) => {
          const bytes = Uint8Array.from(atob(arg.b64), (ch) => ch.charCodeAt(0));
          return window.__doc2md.convert(new File([bytes], 'real-date.xlsx'));
        },
        { b64: b64d }
      );
      await t.test('G5-2 t="d" ISO 日期：含 2021-06-10 且不得带时间（不得原样 T00:47:45.700Z）', () => {
        assert.equal(rd.error, undefined, `convert 返回错误：${rd.error}`);
        const md = rd.markdown || '';
        assert.ok(md.includes('2021-06-10'), `real-date.xlsx 输出缺 2021-06-10：${JSON.stringify(md)}`);
        assert.ok(
          !md.includes('T00:47:45.700Z'),
          `t="d" 日期原样带出时间：${JSON.stringify(md)}（「日期」口径 = 只到天——当前 ISO 原样输出与 README「日期」表述不符）`
        );
      });
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});
// ---------------------------------------------------------------------------
// 契约组 G6：xlsx rels Target `../` 相对路径归一化（第七轮审查报告 §2.2，P2；契约先红）
// 口径：OOXML 的 rels Target 以 `xl/` 为基准，允许 `../worksheets/sheet1.xml` 这类相对形态
//   （第三方工具会多带一层 `../`）。实现须先归一化 `./`、`../` 段再按 `xl/` 补全，
//   使自解析路径（流式/日期/截断精度）对该形态同样可用；仍命不中 zip 条目时才回退库路径。
// 样例：tests/data/sample-rels-dotdot.xlsx（单 sheet `DotDot`，worksheet Target=`../worksheets/sheet1.xml`；
//   gen-samples 确定性生成 + manifest 字节锁）。
// 断言：G6-1 转换成功且令牌 DOC2MD-RELSDOT-2026 保留（内容正确）；G6-2 backend='xlsx-self'
//   （当前实现拼成 xl/../worksheets/… 命不中 → 回退库路径 → backend='read-excel-file' → 红）；
//   G6-3 无 error/warnings（正常文件不该有任何提示）。
// ---------------------------------------------------------------------------
test('契约组 G6：xlsx rels Target ../ 相对路径（sample-rels-dotdot.xlsx；第七轮审查报告 §2.2）—— 契约先红', async (t) => {
  await t.test('G6-0 sample-rels-dotdot.xlsx 存在且与 manifest 字节级一致', () => {
    const p = nodePath.join(DATA, 'sample-rels-dotdot.xlsx');
    assert.ok(fs.existsSync(p), 'sample-rels-dotdot.xlsx 缺失——请运行 npm run gen:samples');
    const rec = readManifest().files['sample-rels-dotdot.xlsx'];
    assert.ok(rec, 'sample-rels-dotdot.xlsx 未登记于 manifest');
    const buf = fs.readFileSync(p);
    assert.equal(buf.length, rec.bytes, '大小与 manifest 不一致（样例被改动）');
    assert.equal(crypto.createHash('sha256').update(buf).digest('hex'), rec.sha256, 'SHA 与 manifest 不一致（样例被改动）');
  });

  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message); // 基建缺失——如实红，非契约断言失败（见 CONTRACT.md §5）
      return;
    }
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      const b64 = fs.readFileSync(nodePath.join(DATA, 'sample-rels-dotdot.xlsx')).toString('base64');
      const res = await page.evaluate(
        async (arg) => {
          const bytes = Uint8Array.from(atob(arg.b64), (ch) => ch.charCodeAt(0));
          return window.__doc2md.convert(new File([bytes], 'sample-rels-dotdot.xlsx'));
        },
        { b64 }
      );
      const md = res.markdown || '';
      await t.test('G6-1 内容正确：转换成功且含 ### Sheet: DotDot 与令牌 DOC2MD-RELSDOT-2026', () => {
        assert.equal(res.error, undefined, `convert 返回错误：${res.error}（rels Target 用 ../ 相对路径的正常文件不得失败）`);
        assert.ok(md.includes('### Sheet: DotDot'), `输出缺 sheet 分区：${JSON.stringify(md.slice(0, 160))}`);
        assert.ok(md.includes('DOC2MD-RELSDOT-2026'), `输出缺令牌 DOC2MD-RELSDOT-2026：${JSON.stringify(md.slice(0, 200))}`);
      });
      await t.test("G6-2 backend='xlsx-self'（../ 归一化后走自解析；当前回退库路径 → 红）", () => {
        assert.equal(
          res.meta.backend,
          'xlsx-self',
          `backend=${res.meta.backend}（当前 xlsxWorkbookMap 把 ../worksheets/sheet1.xml 拼成 xl/../worksheets/… → 命不中 zip 条目 → 抛错回退库路径——第七轮 §2.2）`
        );
      });
      await t.test('G6-3 无 error/warnings（正常文件不该有任何提示）', () => {
        assert.deepEqual(res.meta.warnings || [], [], `warnings=${JSON.stringify(res.meta.warnings)}`);
      });
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});
// ---------------------------------------------------------------------------
// 契约组 G7：第八轮审查报告 §1.2/§1.3/§1.6/§3.1（v0.1.4 契约先红）
// 处理 date1904 时应区分两种日期系统，相差 1462 天。
//   §1.3（decodeXml 链式 replace 二次解码 → 单元格文本静默损坏，P3）、§1.6（数字实体 > 0xFFFF 经
//   fromCharCode 截断，P4）、§3.1（serialDateOrRaw 数字判定不含科学计数法 → 日期样式单元格原样输出）。
// 口径：
//   ① §1.2 `date1904` 为 xsd:boolean——"1"/"true" = 1904 日期系统（基准 1904-01-01），
//      "0"/"false"/缺省 = 1900 系统（基准 1899-12-30 + 序列，含 1900 虚构闰日规则）。同一 serial
//      38000：1900 → 2004-01-14；1904 → 2008-01-15（相差 1462 天）。`t="d"` ISO 字符串是绝对日期，
//      **不受 date1904 影响**（该路径不得改动）。
//   ② §1.3 XML 实体只解**一层**：`&amp;lt;div&amp;gt;标签&amp;amp;&amp;lt;实体` → `&lt;div&gt;标签&amp;&lt;实体`；
//      数字实体同理（`&amp;#x41;&amp;#66;` → `&#x41;&#66;`，不得二次解码成 'AB'）。
//   ③ §1.6 数字实体按码点解码：`&#x1F600;` → 😀（fromCharCode 只取低 16 位 → U+F600 私用区乱码）。
//   ④ §3.1 科学计数法 `<v>1.5E2</v>`（= 150）+ 日期样式 → 按序列号换算（1900 → 1900-05-29；
//      1904 → 1904-05-30），不得原样输出 "1.5E2"。
// 用例包 = 测试内现造（页内 window.fflate 现造最小工作簿，不入库样例，与 S3 minimalXlsx 同构）；
//   断言解锁 backend='xlsx-self'——自解析路径必须真正被覆盖，防「回退库路径侥幸全绿」。
// 契约先红（当前实现态）：G7-2 / G7-3（1904 两形态）、G7-6（单层解码）、G7-7（emoji 码点）、
//   G7-8（科学计数法）红；G7-1（1900 控制组）、G7-4（"0"/"false" 假值控制组）、G7-5（t="d" ISO）
//   现绿（如实登记——由全量跑守零回归）。
// ---------------------------------------------------------------------------
const R8_STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cellXfs count="2"><xf numFmtId="0" xfId="0"/><xf numFmtId="14" applyNumberFormat="1"/></cellXfs></styleSheet>';
const R8_SST = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="3" uniqueCount="3"><si><t>&amp;lt;div&amp;gt;标签&amp;amp;&amp;lt;实体</t></si><si><t>&#x1F600;emoji</t></si><si><t>&amp;#x41;&amp;#66;</t></si></sst>';
// 行 1 = 表头（inlineStr 标签）；行 2 = 取值：A2 双转义共享字符串 / B2 无样式数字（控制组）/
// C2 日期样式（numFmtId=14）序列号 38000 / D2 emoji 数字实体 / E2 双转义数字实体 /
// F2 t="d" ISO 日期 / G2 日期样式 + 科学计数法 1.5E2
const R8_SHEET_ROWS =
  '<row r="1"><c r="A1" t="inlineStr"><is><t>entity</t></is></c><c r="B1" t="inlineStr"><is><t>rawNum</t></is></c><c r="C1" t="inlineStr"><is><t>serialDate</t></is></c><c r="D1" t="inlineStr"><is><t>emoji</t></is></c><c r="E1" t="inlineStr"><is><t>numEntity</t></is></c><c r="F1" t="inlineStr"><is><t>isoDate</t></is></c><c r="G1" t="inlineStr"><is><t>sci</t></is></c></row>' +
  '<row r="2"><c r="A2" t="s"><v>0</v></c><c r="B2"><v>38000</v></c><c r="C2" s="1"><v>38000</v></c><c r="D2" t="s"><v>1</v></c><c r="E2" t="s"><v>2</v></c><c r="F2" t="d"><v>2021-06-10T00:47:45.700Z</v></c><c r="G2" s="1"><v>1.5E2</v></c></row>';
/* 最小工作簿 parts（date1904Attr = null 表示不写 <workbookPr>） */
function r8XlsxParts(date1904Attr) {
  const wbPr = date1904Attr === null ? '' : '<workbookPr date1904="' + date1904Attr + '"/>';
  return {
    ct: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>',
    rels: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    wb: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' + wbPr + '<sheets><sheet name="S1" sheetId="1" r:id="rId1"/></sheets></workbook>',
    wbRels: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>',
    styles: R8_STYLES,
    sst: R8_SST,
    sheet: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' + R8_SHEET_ROWS + '</sheetData></worksheet>',
  };
}
test('契约组 G7：第八轮 §1.2/§1.3/§1.6/§3.1（1904 日期系统 / 单层解码 / 数字实体码点 / 科学计数法）—— 契约先红', async (t) => {
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message); // 基建缺失——如实红，非契约断言失败（见 CONTRACT.md §5）
      return;
    }
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      const convertR8 = (attr) => {
        const parts = r8XlsxParts(attr);
        return page.evaluate((p) => {
          const F = window.fflate;
          const zip = F.zipSync({
            '[Content_Types].xml': F.strToU8(p.ct),
            '_rels/.rels': F.strToU8(p.rels),
            'xl/workbook.xml': F.strToU8(p.wb),
            'xl/_rels/workbook.xml.rels': F.strToU8(p.wbRels),
            'xl/styles.xml': F.strToU8(p.styles),
            'xl/sharedStrings.xml': F.strToU8(p.sst),
            'xl/worksheets/sheet1.xml': F.strToU8(p.sheet),
          });
          return window.__doc2md.convert(new File([zip], 'r8-kit.xlsx'));
        }, parts);
      };
      const r1900 = await convertR8(null);
      const r1904 = await convertR8('1');
      const rTrue = await convertR8('true');
      const rFalse = await convertR8('false');
      const rZero = await convertR8('0');
      /* 统一入口断言：无 error + 自解析路径（backend）——回退库路径会掩盖本组全部缺陷 */
      const mdOf = (r) => {
        assert.equal(r.error, undefined, `convert 返回错误：${r.error}`);
        assert.equal(r.meta.backend, 'xlsx-self', `backend=${r.meta.backend}（期望 xlsx-self——用例必须走自解析路径）`);
        return r.markdown || '';
      };

      await t.test('G7-1 serial 38000 + 日期样式，1900 系统（无 workbookPr）→ 2004-01-14（控制组）', () => {
        const md = mdOf(r1900);
        assert.ok(md.includes('2004-01-14'), `1900 系统日期错误：${JSON.stringify(md)}`);
        assert.ok(md.includes('38000'), `无日期样式单元格不得换算（B2 应原样 38000）：${JSON.stringify(md)}`);
      });
      await t.test('G7-2 date1904="1" → 1904 系统：serial 38000 = 2008-01-15（当前静默错 1462 天）', () => {
        const md = mdOf(r1904);
        assert.ok(md.includes('2008-01-15'), `date1904="1" 未生效（仍按 1900 系统）：${JSON.stringify(md)}`);
        assert.ok(!md.includes('2004-01-14'), `date1904="1" 仍按 1900 系统换算（错 1462 天）：${JSON.stringify(md)}`);
      });
      await t.test('G7-3 date1904="true"（xsd:boolean 另一合法形态）→ 2008-01-15', () => {
        const md = mdOf(rTrue);
        assert.ok(md.includes('2008-01-15'), `date1904="true" 未按 1904 系统：${JSON.stringify(md)}`);
        assert.ok(!md.includes('2004-01-14'), `date1904="true" 仍按 1900 系统：${JSON.stringify(md)}`);
      });
      await t.test('G7-4 date1904="false"/"0"（假值）→ 1900 系统（不得把「属性存在」当命中）', () => {
        for (const [attr, r] of [['false', rFalse], ['0', rZero]]) {
          const md = mdOf(r);
          assert.ok(md.includes('2004-01-14'), `date1904="${attr}" 被误判为 1904 系统：${JSON.stringify(md)}`);
          assert.ok(!md.includes('2008-01-15'), `date1904="${attr}" 误按 1904 换算：${JSON.stringify(md)}`);
        }
      });
      await t.test('G7-5 t="d" ISO 日期路径不受 date1904 影响（截断到天，不得带时间）', () => {
        for (const [tag, r] of [['无', r1900], ['1904', r1904]]) {
          const md = mdOf(r);
          assert.ok(md.includes('2021-06-10'), `t="d" ISO 日期丢失（date1904=${tag}）：${JSON.stringify(md)}`);
          assert.ok(!md.includes('T00:47:45'), `t="d" ISO 日期未截断到天（date1904=${tag}）：${JSON.stringify(md)}`);
        }
      });
      await t.test('G7-6 §1.3 XML 实体只解一层（&amp;lt;… 保留为 &lt;…；&amp;#x41; 保留为 &#x41;）', () => {
        const md = mdOf(r1900);
        assert.ok(md.includes('&lt;div&gt;标签&amp;&lt;实体'), `双转义文本被二次解码：${JSON.stringify(md)}`);
        assert.ok(!md.includes('<div>标签'), `出现二次解码产物 "<div>标签"：${JSON.stringify(md)}`);
        assert.ok(md.includes('&#x41;&#66;'), `双转义数字实体被二次解码成 AB：${JSON.stringify(md)}`);
      });
      await t.test('G7-7 §1.6 数字实体按码点（&#x1F600; → 😀，不得截断为 U+F600）', () => {
        const md = mdOf(r1900);
        assert.ok(md.includes('😀emoji'), `数字实体被 fromCharCode 截断：${JSON.stringify(md)}`);
        assert.ok(!md.includes('\uF600'), `输出含 U+F600 私用区乱码：${JSON.stringify(md)}`);
      });
      await t.test('G7-8 §3.1 科学计数法 <v>1.5E2</v> + 日期样式 → 按序列号换算（1900 → 1900-05-29；1904 → 1904-05-30）', () => {
        const md0 = mdOf(r1900);
        assert.ok(md0.includes('1900-05-29'), `科学计数法未换算（1900 系统）：${JSON.stringify(md0)}`);
        assert.ok(!md0.includes('1.5E2'), `科学计数法原样输出：${JSON.stringify(md0)}`);
        const md4 = mdOf(r1904);
        assert.ok(md4.includes('1904-05-30'), `科学计数法未按 1904 系统换算：${JSON.stringify(md4)}`);
      });
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});
// 离线静态断言（无浏览器依赖）：读 index.html 源码文本。
// 断言（断言语义）：
//   H1 源码不含 'doc2md.local'（伪域名 corePath——红线：任何外域请求都是违约）。
//   H2 **可被自动请求的外域 URL ⊆ 白名单**（口径 2026-09-05 定；⭐ 2026-10-18 收窄一次，设计约定）：
//     白名单 = 解析性命名空间标识符的主人（域名级）——schemas.openxmlformats.org、www.w3.org。
//     理由：xmlns/DTD/schemaLocation 声明符只作 XML 命名空间标识（如 w:document 的
//     xmlns="http://schemas.openxmlformats.org/…"），从不出现在 fetch、URL 构造或任何网络请求路径；
//     运行时零外发由 C4（页面请求监听，全量 assert）兜底——若未来任一字面量变成实际网络请求 → C4 立即红。
//     注：t10 发现 esbuild 常量折叠把 t6 的拆串（'http'+'://schemas…'）折叠回完整 URL 字面量——
//     语义未变（仍非网络请求），仅源码形态变化 → 白名单定版（域名级判定）。
//     ⭐ **2026-10-18 收窄**（卡 056 门面三 Tab 带来设置页外链；设计约定「选 1」）：判定对象从「全部 URL
//       字面量」改为「**可被自动请求的** URL 字面量」—— `<a href="https://…">` 是**用户主动点击的导航**
//       （浏览器不预取、页面不自动请求），从扫描中**剥离**后再判；同一 URL 若出现在 href 之外
//       （fetch / import / src / 普通字符串）**照样判违约**。⛔ 这不是放宽白名单：白名单域名集**一个没加**，
//       零外发仍由 C4（运行时请求监听）与 sw.js 同源门兜底。
//   判定实现：先按锚点 href 的正则把 `<a … href="https://…">` 剥掉 → 再从**剩余源码**提取全部
//     `http(s)://` 字面量 → hostname 不在白名单域名集 = 可被自动请求的外域 URL → 违约。
//   H13 **供应链安全不变量**（2026-09-16 依赖体检批）：src/pdf.js 的 getDocument 必须
//     `isEvalSupported: false` —— CVE-2024-4367 / GHSA-wgrm-67xf-hhpq（HIGH）只在默认 true 下可触发
//     （恶意 PDF → 任意 JS 执行）；官方 Workaround 即设为 false。npm audit 只看版本号 ⇒ 仍报 high，
//     属「已缓解·不适用」—— 本断言是该缓解的守卫（禁止被重构顺手删除）。
//   H14 cmaps 必须同源相对路径（`./vendor/cmaps/`）+ `cMapPacked: true`（CID 字体解析不走外域，零外发红线）。
//   H15 **部署触发口径**（2026-09-16 设计约定 ②）：deploy-pages.yml 只在 **tag 推送**（`tags: ['v*']`）
//     与 `workflow_dispatch` 上触发，**禁止** `push: branches: [main]` —— 否则 push main 即上线，
//     「线上 == 发布物」不再可验证（当日实测：线上变成 121,406 B 的 main 构建 vs 发布物 121,229 B）。
// ---------------------------------------------------------------------------
const H_URL_WHITELIST_HOSTS = new Set([
  'schemas.openxmlformats.org', // OOXML 命名空间（wordprocessingml/drawingml/relationship 等 xmlns 标识）
  'www.w3.org',                 // XML/HTML 命名空间与 DTD 标识（www.w3.org/2001/XMLSchema、www.w3.org/1999/xhtml 等）
]);
for (const { name, previous, failure } of [
  { name: '单项 404', previous: 'doc2md-sw-v5', failure: new TypeError('HTTP 404') },
  { name: '单项 abort', previous: 'doc2md-sw-v4', failure: new DOMException('网络中断', 'AbortError') },
  { name: '全部成功', previous: 'doc2md-sw-v5', failure: null },
]) {
  test(`H7 B091 离线升级失败安全：${name}`, async () => {
    const target = './vendor/mammoth.browser.min.js';
    const oldResource = new Map([[target, '旧版本资源']]);
    const cacheStore = new Map([[previous, new Map(oldResource)], ['other-app', new Map()]]);
    const handlers = new Map();
    const calls = [];
    const errors = [];
    const sw = fs.readFileSync(nodePath.join(ROOT, 'sw.js'), 'utf8');
    const scope = 'https://example.com/app/';
    const precache = Array.from(runInNewContext(sw + '\nPRECACHE;', {
      Request, URL,
      self: {
        registration: { scope },
        addEventListener: (event, callback) => handlers.set(event, callback),
        skipWaiting: () => { calls.push('skipWaiting'); },
        clients: { claim: () => { calls.push('claim'); } },
      },
      caches: {
        keys: async () => [...cacheStore.keys()],
        open: async (key) => {
          if (!cacheStore.has(key)) cacheStore.set(key, new Map());
          const entries = cacheStore.get(key);
          return {
            add: async (request) => {
              const url = typeof request === 'string' ? request : './' + request.url.slice(scope.length);
              if (url === './' || url === './index.html') {
                assert.equal(request.cache, 'reload', '升级时不能复用 HTTP 缓存中的旧页面');
                assert.equal(request.url, new URL(url, scope).href);
              }
              if (url === target && failure) throw failure;
              entries.set(url, '新版本资源');
            },
          };
        },
        delete: async (key) => {
          calls.push(`delete:${key}`);
          return cacheStore.delete(key);
        },
      },
      console: { error: (error) => errors.push(String(error)) },
    }));
    assert.ok(precache.includes(target));
    const dispatch = (event) => {
      let completion;
      handlers.get(event)({ waitUntil: (promise) => { completion = promise; } });
      assert.ok(completion, `${event} 必须等待异步工作完成`);
      return completion;
    };

    if (failure) {
      await assert.rejects(dispatch('install'), /mammoth\.browser\.min\.js/);
      assert.match(errors.join('\n'), /mammoth\.browser\.min\.js/);
      assert.equal(calls.length, 1, '失败只能清理本次缓存');
      assert.match(calls[0], /^delete:doc2md-/);
      assert.notEqual(calls[0], `delete:${previous}`);
      assert.deepEqual([...cacheStore.keys()], [previous, 'other-app']);
      assert.deepEqual(cacheStore.get(previous), oldResource);
      return;
    }

    await dispatch('install');
    assert.deepEqual(calls, ['skipWaiting']);
    assert.deepEqual(cacheStore.get(previous), oldResource);
    const newKeys = [...cacheStore.keys()].filter((key) => key !== previous && key !== 'other-app');
    assert.equal(newKeys.length, 1, '新版本独立缓存');
    assert.deepEqual([...cacheStore.get(newKeys[0]).keys()], precache);
    await dispatch('activate');
    assert.deepEqual(calls, ['skipWaiting', `delete:${previous}`, 'claim']);
    assert.deepEqual([...cacheStore.keys()], ['other-app', newKeys[0]]);
  });
}

test('契约组 H：corePath 同源 / 零外域 fetchable URL / SW v4 分段缓存（离线源码断言）', async (t) => {
  const src = fs.readFileSync(PAGE, 'utf8');
  await t.test('H1 源码不含 doc2md.local（伪域名 corePath = 外域请求违约，红线）', () => {
    assert.ok(!src.includes('doc2md.local'), "index.html 含 'doc2md.local'（corePath 伪域名）——外域请求违约（审查报告 §2.1）；应改为同源绝对 URL");
  });
  await t.test('H2 可被自动请求的外域 URL ⊆ 白名单（<a href> 为用户主动导航，剥离后判）', () => {
    const anchorHrefs = [...src.matchAll(/<a\b[^>]*?\bhref="(https?:\/\/[^"]+)"/g)].map((m) => m[1]);
    for (const h of anchorHrefs) {
      assert.ok(/^https?:\/\//.test(h), '锚点 href 必须是绝对 http(s) URL：' + h);
    }
    const stripped = src.replace(/<a\b[^>]*?\bhref="https?:\/\/[^"]+"/g, '<a');
    const urls = [...stripped.matchAll(/https?:\/\/[^\s"'<>`)]+/g)].map((m) => m[0]);
    const external = urls.filter((u) => {
      const host = (u.match(/^https?:\/\/([^/:]+)/) || [])[1];
      return !H_URL_WHITELIST_HOSTS.has(host);
    });
    assert.deepEqual(external, [], '源码含白名单外的【可被自动请求的】外域 URL（fetchable 嫌疑）：' + JSON.stringify(external) + '（解析性命名空间标识符 = ' + JSON.stringify([...H_URL_WHITELIST_HOSTS]) + ' 白名单；<a href> 已剥离；运行时零外发由 C4 兜底）');
  });
  // SW v4 分段缓存（P1 二批 ⑤，审查报告 §2.2）：PRECACHE 只保留应用外壳；
  // 大体积 OCR 资源（wasm core×2 + 语言包×2 ≈15MB）改为运行时缓存（首次 OCR 后离线可用）。
  const SW = nodePath.join(ROOT, 'sw.js');
  assert.ok(fs.existsSync(SW), 'sw.js 缺失——PWA 资源不完整');
  const sw = fs.readFileSync(SW, 'utf8');
  const precacheBlock = sw.match(/const PRECACHE = \[([\s\S]*?)\];/);
  assert.ok(precacheBlock, 'sw.js 未定义 PRECACHE 数组');
  const precache = [...precacheBlock[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  await t.test('H3 sw.js CACHE_NAME = doc2md-sw-v6（卡 096：dompurify vendor 变更 ⇒ bump；仍校验与 PRECACHE 清单一致）', () => {
    assert.match(sw, /const CACHE_NAME = 'doc2md-sw-v6'/, 'CACHE_NAME 非 v6——SW 缓存策略与 PRECACHE 清单版本不匹配');
  });
  await t.test('H4 PRECACHE 不含 OCR 大资源（tesseract core wasm ×2 + langs 语言包 ×2）', () => {
    const big = precache.filter((u) => /tesseract-core-.*\.wasm\.js|langs\/.*\.traineddata/.test(u));
    assert.deepEqual(big, [], `PRECACHE 仍预缓存大体积 OCR 资源：${JSON.stringify(big)}（分段缓存 v4：首次 OCR 后运行时缓存即离线可用）`);
  });
  await t.test('H5 PRECACHE 包含应用外壳（index/manifest/图标/4 转换器主库 + pdf/tess worker 入口）', () => {
    const need = [
      './index.html', './manifest.json', './icons/icon-192.png', './icons/icon-512.png',
      './vendor/mammoth.browser.min.js', './vendor/pdfjs.pdf.min.js', './vendor/pdfjs.pdf.worker.min.js',
      './vendor/tesseract.tesseract.min.js', './vendor/tesseract.worker.min.js', './vendor/read-excel-file.min.js',
    ];
    const missing = need.filter((u) => !precache.includes(u));
    assert.deepEqual(missing, [], `PRECACHE 缺少应用外壳条目：${JSON.stringify(missing)}`);
  });
  await t.test('H6 SW install 使用 Promise.allSettled（单资源失败不阻塞安装）', () => {
    assert.match(sw, /Promise\.allSettled\s*\(/, 'install 未使用 Promise.allSettled——任一 PRECACHE 资源失败会整体失败（审查报告 §2.2 建议『Promise.allSettled』）');
  });
  // t23（第四轮 ZCode 3.5/2.4）H 组追加 ×3（先红，源码级断言）
  await t.test('H7 activate 只清理 doc2md- 前缀缓存（不误删第三方/同源其他缓存）', () => {
    assert.match(
      sw,
      /keys\.filter\([^)]*\)\s*=>\s*[^;]*doc2md-/,
      'activate 的 filter 未按 doc2md- 前缀过滤（当前 `k !== CACHE_NAME`——会误删同源其他 SW 缓存；应改为 startsWith("doc2md-") 过滤）'
    );
  });
  const ocrSrc = fs.readFileSync(nodePath.join(ROOT, 'src', 'ocr.js'), 'utf8');
  await t.test('H8 ocr.js 含 file: 检测分支 + 可行动错误文案（file:// 下 OCR 受限的明确提示）', () => {
    assert.match(
      ocrSrc,
      /location\.protocol/,
      'ocr.js 未检测 location.protocol（file:// 下 OCR 受限——应给出可行动文案，如「OCR 需在 http 服务下使用或改用在线转换」）'
    );
    assert.match(
      ocrSrc,
      /无法|不能|请使用|改用|换用|localhost|http/,
      'ocr.js 缺 file: 场景的可行动错误文案（当前仅注释提及 file://，无运行时分支/提示）'
    );
  });
  await t.test('H9 sw.js fetch 内浮动 caches.open(...).then(...) 均链式带 .catch（未处理拒绝）', () => {
    // 精确链式匹配：caches.open(X).then(Y).catch(Z)——Y 无嵌套括号（c.put(req, copy) 形态）；
    // 注意：外层 fetch().then().catch() 的 .catch 不是 open 链的 catch（不得误吞）
    const unhandled = (sw.match(/caches\.open\([^)]*\)\.then\([^)]*\)(?!\.\s*catch)/g) || []);
    assert.deepEqual(
      unhandled,
      [],
      `浮动 caches.open(...).then(...) 未链式接 .catch：${JSON.stringify(unhandled)}（未处理拒绝 → 未捕获 promise rejection——v3 原实现有 catch，v4 重写时丢失）`
    );
  });
  // H10（t10 新增）：导航分支 res.ok 判断（第五轮审查报告 §2.5，P3）——导航请求导航分支
  // fetch 后**无条件**写缓存：404/500 响应也会被缓存并在离线时回放。资源分支已有 `if (res.ok)`，
  // 导航分支缺失（sw.js:64-71——修复=同一行 if (res.ok) 包裹 put）。断言语义精确：导航分支内
  // res.ok 判断必须出现在 c.put 之前（误吞外层/资源分支的 res.ok 不得算通过）。
  await t.test('H10 sw.js 导航分支：cache.put 前须有 res.ok 判断（非 2xx 不得缓存——404/500 离线回放）', () => {
    // 导航块范围 = navigate 条件到 return；}（不得越界吞资源分支已有 res.ok——块外命中不算）
    const m = sw.match(/req\.mode\s*===\s*'navigate'[\s\S]*?return;\s*\}/);
    assert.ok(m, 'sw.js 未见导航分支（req.mode === "navigate"）');
    const nav = m[0];
    const okIdx = nav.indexOf('res.ok');
    const putIdx = nav.indexOf('c.put');
    assert.ok(
      okIdx >= 0 && (putIdx < 0 || okIdx < putIdx),
      `导航分支写缓存路径无 res.ok 判断或位置错误（ok@${okIdx} put@${putIdx}——404/500 响应会被缓存并在离线时回放；资源分支已有 res.ok，导航分支缺失；修复=if (res.ok) 包裹 put）`
    );
  });
  // H11（t10 新增）：docs/licenses.md 登记 vendor/cmaps 许可（第五轮审查报告 §2.1 合规）——
  // vendor/cmaps/ 168 个 .bcmap + LICENSE（Adobe 1990-2009 可再分发条款）已随库分发，
  // licenses.md 无任何 cmaps 条目（「逐库一手证据」纪律缺口）。
  await t.test('H11 docs/licenses.md 登记 vendor/cmaps 许可（Adobe cmaps 资产——第五轮审查报告 §2.1）', () => {
    const p = nodePath.join(ROOT, 'docs', 'licenses.md');
    assert.ok(fs.existsSync(p), 'docs/licenses.md 缺失');
    const text = fs.readFileSync(p, 'utf8');
    for (const need of ['cmaps', 'Adobe']) {
      assert.ok(
        text.includes(need),
        `licenses.md 缺「${need}」——vendor/cmaps/（168 .bcmap + LICENSE，pdf.js 官方资产，Adobe 1990-2009 可再分发）未登记（随库分发义务；修复=补 1 行条目）`
      );
    }
  });
  // H12（t10 新增）：部署白名单（第五轮审查报告 §2.2/§2.10）——deploy-pages.yml 当前 `path: .`
  // 站点资源清单必须排除测试样例和工程文档。
  // 全被公开到 Pages）。用户 2026-09-08 拍板 §2.2「部署白名单」方案：只发站点必要文件。
  // 断言语义：workflow 不得含 `path: .`（须显式白名单：index.html/vendor/langs/icons/manifest/sw/.nojekyll 等）。
  await t.test('H12 deploy-pages.yml 不得以 path: . 整仓部署（显式站点白名单——第五轮审查报告 §2.2/§2.10）', () => {
    const p = nodePath.join(ROOT, '.github', 'workflows', 'deploy-pages.yml');
    assert.ok(fs.existsSync(p), '.github/workflows/deploy-pages.yml 缺失');
    const text = fs.readFileSync(p, 'utf8');
    assert.ok(
      !text.includes('path: .'),
      'workflow 仍为 `path: .` 整仓部署（未白名单化——tests/data（外部测试样例）与 docs/ 会被公开到 Pages；修复=显式站点白名单：index.html/vendor/langs/icons/manifest/sw/.nojekyll 等必要项）'
    );
  });
  // H13/H14（2026-09-16 依赖体检批，设计约定 A）：供应链安全不变量 —— 首次 `npm audit` 实测暴露
  // pdfjs-dist 3.11.174 落在 CVE-2024-4367 受影响区间（GHSA-wgrm-67xf-hhpq，HIGH）。
  // OSV 原文：**仅当 `isEvalSupported` 为 true（默认值）时**，恶意 PDF 可执行任意 JS；
  // 官方 Workaround = 设为 false —— 本仓 src/pdf.js 的 getDocument 已显式设为 false，
  // 故当前配置**不可触发**（npm audit 仍报，是因为它只看版本号，不看配置）。
  // 断言意义：这行缓解是**安全不变量**，不是可随手删的配置 —— 谁删/重构掉就等于重新开洞。
  const pdfSrc = fs.readFileSync(nodePath.join(ROOT, 'src', 'pdf.js'), 'utf8');
  await t.test('H13 src/pdf.js getDocument 必须 isEvalSupported:false（CVE-2024-4367 缓解守卫）', () => {
    assert.match(
      pdfSrc,
      /isEvalSupported:\s*false/,
      'src/pdf.js 的 getDocument 未显式设置 isEvalSupported: false —— pdf.js 默认 true 时恶意 PDF 可执行任意 JS（CVE-2024-4367 / GHSA-wgrm-67xf-hhpq，HIGH；官方 Workaround = 设为 false）。修复=写回该选项'
    );
    assert.ok(
      !/isEvalSupported:\s*true/.test(pdfSrc),
      'src/pdf.js 出现 isEvalSupported: true —— 重新打开 CVE-2024-4367（任意 JS 执行）'
    );
  });
  await t.test("H14 src/pdf.js cMapUrl 同源相对路径 + cMapPacked（CID 解析不走外域）", () => {
    assert.match(
      pdfSrc,
      /cMapUrl:\s*'\.\/vendor\/cmaps\/'/,
      "src/pdf.js 的 cMapUrl 不是同源相对路径 './vendor/cmaps/'（零外发红线：CMap 资产必须随仓分发，禁外域）"
    );
    assert.match(pdfSrc, /cMapPacked:\s*true/, 'src/pdf.js 未启用 cMapPacked（vendor/cmaps 为 .bcmap 打包格式）');
  });
  // H15（2026-09-16 设计约定 ②，先绿守卫）：部署触发口径 = **只在 tag 推送时部署**（`v*`）+ `workflow_dispatch`，
  // 禁止 push main 触发。反例（同一日实测）：`push: branches: [main]` 下，依赖批推 main 后线上产物变成
  // main 构建（121,406 B / 18EA70E4…），与 v0.1.9 发布物（121,229 B / F80E8626…）不再逐字节相同
  // ⇒ 「线上 == 发布物」这条核对口径失效（行为零变更，但口径不再可验证）。
  await t.test('H15 deploy-pages.yml 只在 tag 推送时部署（禁 push branches 触发——保住「线上 == 发布物」）', () => {
    const p = nodePath.join(ROOT, '.github', 'workflows', 'deploy-pages.yml');
    assert.ok(fs.existsSync(p), '.github/workflows/deploy-pages.yml 缺失');
    const text = fs.readFileSync(p, 'utf8');
    /* 只取 `on:` 块（顶格 `on:` 起、到下一个顶格行为止，去掉块内注释行）—— 全文件匹配会把**注释里引用的
     * 反例写法**当成真配置（本断言首版即因此自指误报，2026-09-16 实测修复）。 */
    const lines = text.split('\n');
    const start = lines.findIndex((l) => /^on:\s*$/.test(l));
    assert.ok(start >= 0, 'deploy-pages.yml 未见顶格 `on:` 块');
    const block = [];
    for (let i = start + 1; i < lines.length; i++) {
      if (lines[i].trim() === '') continue;
      if (!/^\s/.test(lines[i])) break;
      if (/^\s*#/.test(lines[i])) continue;
      block.push(lines[i]);
    }
    const onText = block.join('\n');
    assert.match(
      onText,
      /tags:\s*\[\s*'v\*'\s*\]/,
      "deploy-pages.yml 的 `on:` 未按 `tags: ['v*']` 触发（用户 2026-09-16 拍板：仅 tag 部署；改回 push main 会让线上变成未发版构建）"
    );
    assert.match(
      onText,
      /workflow_dispatch/,
      'deploy-pages.yml 的 `on:` 缺 workflow_dispatch —— 未发版改动需要能手动触发一次部署（如上手机试）'
    );
    assert.ok(
      !/branches:/.test(onText),
      'deploy-pages.yml 的 `on:` 仍含 `branches:` 触发 —— 「线上 == 发布物」会再次失效（用户 2026-09-16 拍板改为仅 tag 部署）'
    );
  });
  // H15b（2026-10-05 卡 041，⭐ **由「线上冻结 19 天」真实事故驱动**）：
  //   ⚠️ H15 守的是 **workflow 的触发条件**；而「**能不能部署**」由【两处】共同决定 ——
  //     另一处是 `github-pages` 环境的**部署白名单**（GitHub Settings → Environments）。
  //   事故：2026-09-16 只改了 workflow（改成仅 tag 触发）、**没改白名单**（白名单只有 `main`）
  //   ⇒ tag 触发的部署**每次都被拒**，线上冻结 **19 天 11 小时**，
  //     而 **CI 全绿、全部守卫 exit 0** —— ⛔ 当时没有任何门禁能发现。
  // ⚠️⭐ **本断言守的是「发布流程里写了这一步」—— ⛔ 它【不等于】「白名单真的是对的」**
  //   ⇒ **必须与联机件 `tools/check-pages-allowlist.mjs` 配套**，
  //   ⛔ **不许单独存在**（只判"流程有写"而无联机核 = 装饰性门禁，本仓明令禁止）。
  await t.test('H15b 发布流程含「核部署白名单」步骤且在【推 tag 之前】（⚠️ 仅「流程有写」，非「配置对」）', () => {
    const p = nodePath.join(ROOT, 'docs', 'RELEASE-CHECKLIST.md');
    assert.ok(fs.existsSync(p), 'docs/RELEASE-CHECKLIST.md 缺失');
    const text = fs.readFileSync(p, 'utf8');
    /* ⚠️⭐ 锚必须精确：本文件里「部署白名单」共 3 处，其中 1 处是【完全不同的东西】
     * （§0 表格里的「部署白名单 smoke」= 站点白名单冒烟）。首版判据用了泛词 indexOf ⇒
     * **命中的是那一处旧的** ⇒ 判据【恒绿】（把本步删掉/挪走都不会红）—— 2026-10-05 实测抓出。
     * ⇒ 改为只在【shell 注释行】里找（表格行 / 正文行不会误命中）。 */
    const m = text.match(/^#[^\n]*部署白名单[^\n]*$/m);
    assert.ok(
      m,
      'docs/RELEASE-CHECKLIST.md 的发布流程里未见「核部署白名单」这一步（须以 `#` 注释行写在 §2 的发布命令块中）—— 2026-10-05 事故：缺它 ⇒ 线上冻结 19 天'
    );
    const idx = m.index;
    assert.ok(/check-pages-allowlist\.mjs/.test(text), 'RELEASE-CHECKLIST 该步骤未指向联机件 tools/check-pages-allowlist.mjs（⛔ 无联机核 = 装饰性门禁）');
    const tagPush = text.search(/git push origin v[\d.]+/);
    assert.ok(tagPush >= 0, 'RELEASE-CHECKLIST 找不到「git push origin v<ver>」锚点 —— 无法判定白名单步骤的位置');
    assert.ok(idx < tagPush, '「部署白名单」步骤出现在【推 tag 之后】—— ⛔ 必须在其【之前】（否则 tag 推了才发现部署不了）');
  });
});

// ---------------------------------------------------------------------------
// 契约组 I：docx 图片全抽取 + 导出二选一（方案 A · 设计约定 2026-09-07）
// 口径（用户 2026-09-07 已拍板；调研背书 docs/图片导出方案-调研-20260907.md——
//   Pandoc --extract-media / mammoth 社区抽取回调 / MarkItDown 反对 base64 三大共识）：
//   ① 阈值 0 = 全抽取：docx 内所有图片一律抽取为 assets/ 附件，markdown 用相对路径引用
//     （废止旧 ≤100KB 内嵌分支；旧 I2「小图内嵌 ≥1」/I4「data:image 恰 1」与方案 A 冲突 → 口径变更废止）；
//   ② 导出二选一：默认 .md+图片 zip（md+assets 成对）/ 可选单文件 md（图片内嵌 base64，自包含）；
//   ③ 预览与导出分离。
// 样例：tests/data/sample-images.docx（合成；image1.png 7,982 B <100KB + image2.png 786,738 B >100KB；
//   两图大小分居旧阈值两侧 = 「全抽取无残余内嵌」的锚；均无 descr（空 alt → 文件名口径）；
//   文档序 = small 图先、large 图后；gen-samples 确定性生成 + manifest 字节锁 795,623 B / SHA 290192AF…）。
// 断言（断言语义；编号继承旧 I 组，语义随拍板更新——口径变更例外，见 CONTRACT.md §2）：
//   I1 全抽取：markdown 不含 `data:image` 字面量（计数 0——<100KB 小图也不得内嵌；旧实现必红）。
//   I2 引用格式与顺序：恰 2 个 `![alt](assets/<docBase>-<N>.<ext>)`，N = 文档序（small→1、large→2）；
//      命名规则与现有 docxSafeBase 一致（docBase='sample-images'；ext 按内容类型映射）。
//   I3 meta.assets 全量清单：恰 2 项，name/size 与文档序一一对应（2 图全部抽取）。
//   I4 导出契约·两入口：下载区（.card-actions）存在两个下载入口——zip 默认（主/primary 标称）
//      + 单文件 .md（内嵌）；功能识别 = 触发 download 事件恰 2 个且产物分别 .zip / .md。
//   I5 zip 默认内容：zip 档案含 `sample-images.md` + assets/sample-images-1.png +
//      assets/sample-images-2.png（md 与全部图片成对；zip 内 md 无 data:image——与 I1 一致）。
//   I6 单文件内嵌行为：单文件 .md 内 `](assets/` 引用全部替换为 `](data:`（data:image ≥2、
//      无 assets/ 相对引用、关键令牌保留——自包含单文件）。
//   I7 alt 口径（原 I5 保留）：alt 不得含「图片包含」「AI 生成」（≠ Word AI 描述；
//      口径 = 文件名/题注/空 alt；样例 alt = docPr 名 small/large）。
// ---------------------------------------------------------------------------
const IMG_AI_ALT_BANNED = ['图片包含', 'AI 生成'];
test('契约组 I：docx 图片全抽取 + 导出二选一（sample-images.docx；方案 A 拍板 2026-09-07）—— 契约先红（I1/I2/I3/I5/I6 旧实现红；I4/I7 如实登记）', async (t) => {
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  assert.ok(fs.existsSync(nodePath.join(DATA, 'sample-images.docx')), 'sample-images.docx 缺失——请运行 npm run gen:samples');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message); // 基建缺失——如实红，非契约断言失败（见 CONTRACT.md §5）
      return;
    }
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      const b64 = fs.readFileSync(nodePath.join(DATA, 'sample-images.docx')).toString('base64');
      const res = await page.evaluate(
        async (arg) => {
          const bytes = Uint8Array.from(atob(arg.b64), (ch) => ch.charCodeAt(0));
          return window.__doc2md.convert(new File([bytes], 'sample-images.docx'));
        },
        { b64 }
      );
      assert.equal(res.error, undefined, `convert 返回错误: ${res.error}`);
      const md = res.markdown || '';
      const dataUriCount = (md.match(/data:image\//g) || []).length;
      const alts = [...md.matchAll(/!\[([^\]]*)\]\(/g)].map((m) => m[1]);
      await t.test('I1 全抽取：markdown 不含 data:image 字面量（阈值 0——<100KB 小图也不得内嵌；旧 ≤100KB 内嵌分支必红）', () => {
        assert.equal(
          dataUriCount,
          0,
          `data:image/ 出现 ${dataUriCount} 处（方案 A 拍板阈值 0 全抽取：任何图片不得残余内嵌——旧实现小图 7,982 B ≤100KB 走内嵌分支）`
        );
      });
      await t.test('I2 引用格式与顺序：恰 2 个 ![alt](assets/<docBase>-<N>.<ext>)，N=文档序（small→1、large→2）', () => {
        const refs = [...md.matchAll(/!\[([^\]]*)\]\(([^)]+)\)/g)].map((m) => ({ alt: m[1], src: m[2] }));
        assert.deepEqual(
          refs,
          [
            { alt: 'small', src: 'assets/sample-images-1.png' },
            { alt: 'large', src: 'assets/sample-images-2.png' },
          ],
          `图片引用序列不符（期望 2 个 assets/ 相对引用、N=文档序 1→2、alt=docPr 名）：${JSON.stringify(refs)}（docBase 命名与现有 docxSafeBase 一致；ext 按内容类型映射；旧实现小图内嵌 + 大图序号 1）`
        );
      });
      await t.test('I3 meta.assets 全量清单（恰 2 项：name/size 按文档序——2 图全部抽取）', () => {
        const assetsInfo = ((res.meta && res.meta.assets) || []).map((a) => ({ name: a.name, size: a.size }));
        assert.deepEqual(
          assetsInfo,
          [
            { name: 'assets/sample-images-1.png', size: 7982 },
            { name: 'assets/sample-images-2.png', size: 786738 },
          ],
          `meta.assets=${JSON.stringify(assetsInfo)}（期望 2 图全量：image1=7,982 B/image2=786,738 B——旧实现只抽取 >100KB 的 1 张）`
        );
      });
      await t.test('I7 alt 不得为 Word AI 描述（不含「图片包含」「AI 生成」；口径 = 文件名/题注/空 alt）', () => {
        for (const a of alts) {
          for (const banned of IMG_AI_ALT_BANNED) {
            assert.ok(!a.includes(banned), `alt 含 AI 描述片段「${banned}」：${JSON.stringify(a)}（alt 口径 = 文件名/题注/空 alt）`);
          }
        }
      });

      // I4-I6：导出契约（页面级 E2E——M 组风格：真实 file input → 下载区两入口 → 下载产物核验）。
      // 新 context（acceptDownloads 显式）：下载产物落 Playwright 临时目录后读回（不污染用户磁盘/工作树）。
      // 注：本组断言在 Playwright 环境（CI/用户机）真实运行；沙箱无浏览器时按 §5 基建红如实登记。
      const dlCtx = await browser.newContext({ acceptDownloads: true });
      const dlPage = await dlCtx.newPage();
      try {
        await dlPage.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
        const input = dlPage.locator('input[type=file]');
        await input.waitFor({ state: 'attached', timeout: 10000 });
        await input.setInputFiles(nodePath.join(DATA, 'sample-images.docx'));
        await dlPage.waitForFunction(
          (tok) => {
            for (const el of document.querySelectorAll('textarea, input, pre, code')) {
              if ((el.value || el.textContent || '').includes(tok)) return true;
            }
            return false;
          },
          'DOC2MD-IMG-2026',
          { timeout: 20000 }
        );
        // 三点菜单：读取下载型入口 → 逐个点击 → 产物核验（卡 058 R2 列表 UI）。
        const resultCard = dlPage.locator('#results .card').last();
        await resultCard.locator('.row-menu-btn').click();
        /* 卡 090 断言过户（原句：const menuLabels = (await dlPage.locator('.row-menu:visible button').allTextContents()).map((s) => s.trim());） */
        const menuLabels = (await dlPage.locator('#actionSheet:visible .sheet-list button').allTextContents()).map((s) => s.trim());
        await dlPage.keyboard.press('Escape');
        const downloadLabels = menuLabels.filter((l) => l.startsWith('下载'));
        const downloads = [];
        for (const label of downloadLabels) {
          const dlPromise = dlPage.waitForEvent('download', { timeout: 5000 }).catch(() => null);
          await clickRowMenuAction(dlPage, resultCard, label);
          const dl = await dlPromise;
          if (dl) downloads.push({ label, dl });
        }
        await t.test('I4 导出契约·两入口（zip 默认 / 单文件 .md）：菜单下载事件恰 2 个且产物 .zip/.md 各一，zip 为菜单首个下载入口', () => {
          assert.ok(downloadLabels.length >= 2, `下载型菜单项=${downloadLabels.length}（期望 ≥2 下载入口）：${JSON.stringify(menuLabels)}`);
          assert.equal(
            downloads.length,
            2,
            `下载事件=${downloads.length}（期望 2：zip 默认 + 单文件 md 内嵌）——入口清单=${JSON.stringify(downloads.map((d) => d.label))}`
          );
          const zipD = downloads.find((d) => d.dl.suggestedFilename().endsWith('.zip'));
          const mdD = downloads.find((d) => d.dl.suggestedFilename().endsWith('.md'));
          assert.ok(zipD, '缺 zip 下载入口（默认导出 = .md+图片 zip）');
          assert.ok(mdD, '缺单文件 md 下载入口（可选单文件 = 图片内嵌 base64）');
          assert.ok(downloads[0].dl.suggestedFilename().endsWith('.zip'), `zip 不是菜单首个下载入口：${JSON.stringify(downloads.map((d) => d.label))}——「默认」口径 = 菜单顺序第一`);
        });
        const zipD = downloads.find((d) => d.dl.suggestedFilename().endsWith('.zip'));
        const mdD = downloads.find((d) => d.dl.suggestedFilename().endsWith('.md'));
        await t.test('I5 zip 默认内容：md + 全部 assets 成对（sample-images.md + assets/sample-images-1.png + assets/sample-images-2.png；zip 内 md 无 data:image）', async () => {
          if (!zipD) { assert.fail('缺 zip 下载入口——先修 I4（两入口契约）'); return; }
          const zipBuf = fs.readFileSync(await zipD.dl.path());
          const entries = readZip(zipBuf);
          const names = entries.map((e) => e.name);
          for (const need of ['sample-images.md', 'assets/sample-images-1.png', 'assets/sample-images-2.png']) {
            assert.ok(names.includes(need), `zip 缺 ${need}（现有条目：${JSON.stringify(names)}）`);
          }
          const zipMd = entries.find((e) => e.name === 'sample-images.md').data.toString('utf8');
          assert.ok(!zipMd.includes('data:image'), 'zip 内 md 含 data:image（全抽取口径：md 只应含 assets/ 相对引用）');
          assert.ok(zipMd.includes('DOC2MD-IMG-2026'), 'zip 内 md 缺关键令牌 DOC2MD-IMG-2026');
        });
        await t.test('I6 单文件内嵌行为：md 内 ](assets/ 全部替换为 ](data:（data:image ≥2、无 assets 相对引用、令牌保留）', async () => {
          if (!mdD) { assert.fail('缺单文件 md 下载入口——先修 I4（两入口契约）'); return; }
          const mdText = fs.readFileSync(await mdD.dl.path(), 'utf8');
          const inlineCount = (mdText.match(/data:image\//g) || []).length;
          assert.ok(
            !mdText.includes('](assets/'),
            `单文件 md 仍含 assets/ 相对引用（未替换为 data: 内嵌）：${JSON.stringify(mdText.slice(0, 200))}`
          );
          assert.ok(inlineCount >= 2, `data:image/ 处数=${inlineCount}（期望 ≥2：2 图全内嵌为自包含单文件）`);
          assert.ok(mdText.includes('DOC2MD-IMG-2026'), '单文件 md 缺关键令牌 DOC2MD-IMG-2026');
        });
      } finally {
        await dlCtx.close();
      }
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 J：docx OMML 公式 → LaTeX 标记（P1 · RELEASE.md 二批；backlog #LaTeX）
// 样例：tests/data/sample-math.docx（合成：<m:oMath><m:r><m:t>x²</m:t></m:r></m:oMath>；gen-samples 确定性）。
// 断言（断言语义）：输出含 LaTeX 围栏 $…$ 或 $$…$$，且内容含 x² 或 x^2（宽松：围栏 1 或 2 个 $、
// 内容 x² 或 x^2 均可；不绑定 OMML→LaTeX 的具体转换细节）。
// 契约先红：当前 mammoth 对 OMML 忽略（实测输出连 x² 文本都不含）→ 无 $ 围栏，红。
// ---------------------------------------------------------------------------
test('契约组 J：docx OMML 公式 → $…$ LaTeX 标记（sample-math.docx）—— 契约先红', async (t) => {
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  assert.ok(fs.existsSync(nodePath.join(DATA, 'sample-math.docx')), 'sample-math.docx 缺失——请运行 npm run gen:samples');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message); // 基建缺失——如实红，非契约断言失败（见 CONTRACT.md §5）
      return;
    }
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      const b64 = fs.readFileSync(nodePath.join(DATA, 'sample-math.docx')).toString('base64');
      const res = await page.evaluate(
        async (arg) => {
          const bytes = Uint8Array.from(atob(arg.b64), (ch) => ch.charCodeAt(0));
          return window.__doc2md.convert(new File([bytes], 'sample-math.docx'));
        },
        { b64 }
      );
      assert.equal(res.error, undefined, `convert 返回错误: ${res.error}`);
      await t.test('J1 输出含 $…$/$$…$$ 围栏且内容含 x²/x^2', () => {
        const md = res.markdown || '';
        assert.match(
          md,
          /\$[^$\n]*x\^?2[^$\n]*\$/,
          `输出未含 LaTeX 围栏公式：${JSON.stringify(md.slice(0, 300))}（OMML 公式须转 $…$/$$…$$；当前实现忽略 OMML → 连 x² 文本都未输出，审查报告 backlog LaTeX）`
        );
      });
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 K：富文本边界快照（第三方复审报告 2026-09-05 §1.1-1.5/1.7；契约先红 t14）
// 覆盖嵌套结构和公式转换的回归用例。
//   k1 嵌套表格（§1.1）——外层 table 的 querySelectorAll('tr') 全局选择器把内层 <tr> 也选进
//   k2 <ol start="0">（§1.4）——parseInt('0')||1 → 0 被改写为 1
//   k3 <pre> 内三反引号（§1.5）——固定 ``` 围栏被内容提前闭合
//   k4 URL 未转义（§1.3）——href/src 含 ()/空格、alt 含 ] 语法破损
//   k5 .env 类文件名（§1.7）——downloadMd/downloadZip 的 base 被 replace 整个吃掉 → 空
//   k6 PDF 单词粘连（§1.2）——字间距位移无空格字符 → 直接拼接出错（样例 sample-spacing.pdf）
//   k7 PDF 行序（t16 发现回归：pdfPageRuns 无 BT 分支，跨 BT 块 cy 累加未重置 → sample.pdf 标题倒序）——
//      断言「按页面/文本流的自然顺序：标题行出现在输出前部（前 3 行内）」
// 断言语义/宽松处均注明；k1-k4/k6/k7 浏览器 DOM 环境；k5 纯逻辑（断言口径 = base 非空/默认 doc2md；
//  ui.js 顶层 DOM 依赖不可 node import，且产品已在 41/58 行实现 `|| 'doc2md'` 兜底（t15 修复）——
//  k5 以**语义断言**表述规格（规格即兜底行为），不复制产品实现；后续若 ui.js 提取可测纯函数
//  （如 baseName(fileName) 导出）则改 import 真函数，断言口径不变——见 CONTRACT.md §7 t17 记录）。
// ---------------------------------------------------------------------------
const K_BOUNDARY_CASES = [
  {
    id: 'k1', name: '嵌套表格（外层 2×2 不受内层 tr 影响；复审 §1.1）',
    html: '<table><tr><td>外A</td><td>外B</td></tr><tr><td><table><tr><td>内1</td></tr><tr><td>内2</td></tr></table></td><td>外C</td></tr></table>',
  },
  {
    id: 'k2', name: '<ol start="0"> 从 0 开始（复审 §1.4）',
    html: '<ol start="0"><li>零</li><li>一</li></ol>',
  },
  {
    id: 'k3', name: '<pre> 内容含三反引号 → 动态围栏 ≥4（复审 §1.5）',
    html: '<pre>```js\nconst a = 1;\n```\n</pre>',
  },
  {
    id: 'k4a', name: '链接 URL 含 () → 转义（复审 §1.3）',
    html: '<a href="https://a.com/p(x)">链接</a>',
  },
  {
    id: 'k4b', name: '图片 src 含 () + alt 含 ] → 完整语法（复审 §1.3）',
    html: '<img src="https://a.com/a(b).png" alt="图]片">',
  },
];

test('契约组 K：富文本边界快照 + PDF 粘连/行序 —— 契约先红（复审报告 §1.1-1.5/1.7；t16 发现 k7）', async (t) => {
  // k5 纯逻辑（无浏览器依赖）——语义断言（t19 修正断言体：产品规格 = 「去最后扩展名，结果为空才兜底 doc2md」；
  // 测试缺陷：t17 版把 `.env.local` 也期望 'doc2md'——与产品行为（→ '.env'）矛盾 → k5 从未真正绿。
  // 断言规格口径不变 = 产品行为（去最后扩展名 + 空兜底），不复制产品实现）
  await t.test('k5 .env/.tar.gz 类文件名 → 下载 base：去最后扩展名 + 空兜底（ui.js downloadMd/downloadZip 语义；复审 §1.7）', () => {
    const specBase = (name) => ((name || 'doc2md').replace(/\.[^.]+$/, '') || 'doc2md'); // 规格（= 产品行为：去最后扩展名，空则兜底）
    // 全名即一个「扩展名」→ 去掉后为空 → 兜底 'doc2md'
    assert.equal(specBase('.env'), 'doc2md', `'.env' → 去扩展名后为空 → 必须兜底 'doc2md'（非空默认名）`);
    assert.equal(specBase('.gitignore'), 'doc2md', `'.gitignore' → 同上兜底`);
    assert.notEqual(specBase('.env'), '', `'.env' 的 base 名不得为空`);
    // 多段式「隐藏名 + 扩展名」→ 只去最后一段扩展名（.env.local 的 'local' 是扩展名，'.env' 是有效 base）
    assert.equal(specBase('.env.local'), '.env', `'.env.local' → 只去最后扩展名 → base 应为 '.env'（非空不兜底）`);
    // 复合扩展名 → 去最后扩展名
    assert.equal(specBase('name.tar.gz'), 'name.tar', `'name.tar.gz' → 去最后扩展名 → 'name.tar'`);
    // 常规文件名不受影响
    assert.equal(specBase('report.docx'), 'report');
    assert.equal(specBase('六章 概述.md'), '六章 概述');
  });

  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message); // 基建缺失——如实红，非契约断言失败（见 CONTRACT.md §5）
      return;
    }
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });

      for (const c of K_BOUNDARY_CASES) {
        await t.test(`${c.id} ${c.name}`, async () => {
          const md = await page.evaluate((html) => window.__doc2md.htmlToMarkdown(html), c.html);
          if (c.id === 'k1') {
            // 断言语义：外层表格恰 2 行数据体（内层 <tr> 不得混入外层行）；内层表内容保留在单元格内
            const tblLines = md.split('\n').filter((l) => /^\|.*\|$/.test(l));
            const bodyRows = tblLines.filter((l) => !l.includes('---'));
            assert.equal(bodyRows.length, 2, `外层表格数据行数=${bodyRows.length}（期望 2——内层 <tr> 不得混入外层行）：${JSON.stringify(tblLines)}`);
            for (const tok of ['外A', '外B', '外C', '内1', '内2']) {
              assert.ok(md.includes(tok), `输出缺少「${tok}」（内层表格内容应保留在单元格内）`);
            }
          } else if (c.id === 'k2') {
            // 断言语义：start="0" 从 0 编号（`parseInt('0')||1` 必须改为 NaN 判定）
            assert.ok(md.includes('0. 零'), `输出未从 0 开始：${JSON.stringify(md)}`);
            assert.ok(md.includes('1. 一'), `第二项编号错误：${JSON.stringify(md)}`);
          } else if (c.id === 'k3') {
            // 断言语义：代码围栏 ≥4 反引号（内容含 ``` 时固定 3 会提前闭合）
            const fence = (md.match(/^`+/m) || [''])[0];
            assert.ok(fence.length >= 4, `代码围栏长度=${fence.length}（期望 ≥4——内容含三反引号，固定 3 会提前闭合）：${JSON.stringify(md.slice(0, 120))}`);
            assert.ok(md.includes('const a = 1;'), '代码正文丢失');
          } else if (c.id === 'k4a') {
            // 断言语义：链接 URL 目标无裸括号（%28/%29 或等价转义）
            const m = md.match(/\]\((https:\/\/a\.com\/p[^()]*)\)/);
            assert.ok(m, `链接 URL 未转义/无法完整匹配（href 含裸括号 → 语法截断）：${JSON.stringify(md)}`);
          } else if (c.id === 'k4b') {
            // 断言语义：图片语法完整（alt 含 ] 不得破坏结构、src 无裸括号）
            const m = md.match(/!\[[^\]]+\]\(https:\/\/a\.com\/a[^()]*\.png\)/);
            assert.ok(m, `图片语法破损（alt 含 ] 未转义或 src 含裸括号）：${JSON.stringify(md)}`);
          }
        });
      }

      // k6：PDF 单词粘连（样例 sample-spacing.pdf；复审 §1.2）——convert 全链路
      assert.ok(fs.existsSync(nodePath.join(DATA, 'sample-spacing.pdf')), 'sample-spacing.pdf 缺失——请运行 npm run gen:samples');
      const b64 = fs.readFileSync(nodePath.join(DATA, 'sample-spacing.pdf')).toString('base64');
      const r = await page.evaluate(
        async (arg) => {
          const bytes = Uint8Array.from(atob(arg.b64), (ch) => ch.charCodeAt(0));
          return window.__doc2md.convert(new File([bytes], 'sample-spacing.pdf'));
        },
        { b64 }
      );
      assert.equal(r.error, undefined, `convert 返回错误: ${r.error}`);
      await t.test('k6 PDF 字间距位移 → 输出含 "Hello world"（不得粘连成 Helloworld；复审 §1.2）', () => {
        const md = r.markdown || '';
        assert.ok(md.includes('Hello world'), `输出不存在连续串 "Hello world"：${JSON.stringify(md.slice(0, 200))}（两 Tj 字间距 > 字高/3 应为空格；当前直接拼接 → 粘连）`);
      });

      // k7：PDF 文本行序（t16 发现回归：pdfPageRuns 无 BT 分支 → 跨 BT 块 cy 累加未重置 → 行序错乱）
      // 样例 sample.pdf（第 1 页：标题 'Doc2md Sample PDF' 为 22pt 大字，后随两行正文）——
      // 断言语义（宽松处注明）：按文本流的自然顺序（页面从上到下），标题行应出现在输出**前部**
      // （前 3 行内）；修复方向 = BT 时重置行坐标（cx/cy），断言不绑定具体修复方式。
      const b64p = fs.readFileSync(nodePath.join(DATA, 'sample.pdf')).toString('base64');
      const rp = await page.evaluate(
        async (arg) => {
          const bytes = Uint8Array.from(atob(arg.b64), (ch) => ch.charCodeAt(0));
          return window.__doc2md.convert(new File([bytes], 'sample.pdf'));
        },
        { b64: b64p }
      );
      assert.equal(rp.error, undefined, `convert 返回错误: ${rp.error}`);
      await t.test('k7 PDF 行序：标题行出现在输出前 3 行内（守护 t16 行序回归——BT 分支缺失）', () => {
        const md = rp.markdown || '';
        const lines = md.split('\n').map((l) => l.trim()).filter((l) => l !== '');
        const idx = lines.findIndex((l) => l.includes('Doc2md Sample PDF'));
        assert.ok(idx >= 0, `输出未找到标题 'Doc2md Sample PDF'：${JSON.stringify(md.slice(0, 200))}`);
        assert.ok(idx <= 2, `标题行位置=${idx + 1}（期望前 3 行内）——跨 BT 块行坐标未重置 → 行序错乱（t16 发现，修复方向=BT 重置 cx/cy）：${JSON.stringify(lines.slice(0, 8))}`);
      });
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 K2：第八轮审查报告 §1.1/§1.4/§1.5（v0.1.4 契约先红）
// HTML 行内代码含反引号时需选取合适的围栏。
//   结构破坏，P2）、§1.4（SVG/表单控件/canvas 等无文本语义元素内容泄漏进正文，P3）、
//   §1.5（列表项内表格的合并单元格告警丢失，P4）。
// 口径（拍板）：
//   ① §1.1 严格按 CommonMark 代码段：围栏长度 = 内容最长反引号串 + 1（**至少 1**——无反引号的普通
//      内容仍用单反引号，既有组 D 快照零回归）；内容**首/尾**为反引号时围栏内侧补一个空格
//      （CommonMark 代码段首尾空格剥离：不补空格会与围栏串相连 → 结构破坏）。
//      期望：<p>a <code>x`y`z</code> b</p> → "a" + 双反引号围栏内容 + " b"（见 K2_CODE_CASES）。
//   ② §1.4 无文本语义元素 remove 集合 = svg, canvas, object, iframe, embed, audio, video, select,
//      option, textarea, button；**label 文字保留**（label 承载表单字段正文语义——拍板口径）。
//      未知**行内**标签「子节点平铺」兜底语义不变，故 k2-17（embed，void 无子内容）为控制组。
//   ③ §1.5 告警不得因元素位于列表项内而丢失：顶层 / li 内 / 嵌套 li 内 / blockquote 内同口径
//      （同一条去重文案、恰好 1 条），且表格内容与顶层同结构。
// 契约先红（当前实现态）：k2-1..k2-6（含反引号的行内代码）、k2-8..k2-16（泄漏用例，9 条）、
//   k2-20/k2-21（li 内 / 嵌套 li 内告警）红；k2-7（普通代码控制组）、k2-17（embed 控制组）、
//   k2-18（label 保留）、k2-19/k2-22（顶层 / blockquote 告警控制组）现绿（如实登记——由全量跑守零回归）。
// ---------------------------------------------------------------------------
const K2_CODE_CASES = [
  { id: 'k2-1', name: '行内代码含反引号 → 双反引号围栏（报告 §1.1 case1）', html: '<p>a <code>x`y`z</code> b</p>', expected: 'a ``x`y`z`` b' },
  { id: 'k2-2', name: '代码内容 = 单个反引号 → 围栏 2 + 内侧补空格', html: '<p><code>`</code></p>', expected: '`` ` ``' },
  { id: 'k2-3', name: '代码内容首字符为反引号 → 内侧补空格', html: '<p><code>`x</code></p>', expected: '`` `x ``' },
  { id: 'k2-4', name: '代码内容尾字符为反引号 → 内侧补空格', html: '<p><code>x`</code></p>', expected: '`` x` ``' },
  { id: 'k2-5', name: '代码内容首尾均为反引号 → 围栏 2 + 两侧补空格', html: '<p><code>`a`</code></p>', expected: '`` `a` ``' },
  { id: 'k2-6', name: '代码内容含双反引号（a+2 反引号+b）→ 围栏 3', html: '<p><code>a``b</code></p>', expected: '```a``b```' },
  { id: 'k2-7', name: '普通行内代码 → 单反引号（零回归控制组，同组 D d1-3 口径）', html: '<p>The <code>jumps</code>.</p>', expected: 'The `jumps`.' },
];
// §1.4 无文本语义元素：内容**不得**进正文（前文/后文 相邻文本仍原样拼接——原文无空白不得强插空格）
const K2_REMOVE_CASES = [
  { id: 'k2-8', name: 'svg（title/text 子节点）— 报告 §1.4 case2', html: '<p>前文<svg><title>logo</title><text>SVG里的文字</text></svg>后文</p>', expected: '前文后文' },
  { id: 'k2-9', name: 'canvas 后备文字 — case4', html: '<p>前文<canvas>canvas后备文字</canvas>后文</p>', expected: '前文后文' },
  { id: 'k2-10', name: 'select/option — case3', html: '<p>前文<select><option>选项A</option><option>选项B</option></select>后文</p>', expected: '前文后文' },
  { id: 'k2-11', name: 'textarea 初始值', html: '<p>前文<textarea>textarea默认值</textarea>后文</p>', expected: '前文后文' },
  { id: 'k2-12', name: 'button 按钮文字', html: '<p>前文<button>点击提交</button>后文</p>', expected: '前文后文' },
  { id: 'k2-13', name: 'iframe 后备内容', html: '<p>前文<iframe src="x.html">iframe后备内容</iframe>后文</p>', expected: '前文后文' },
  { id: 'k2-14', name: 'object 后备内容', html: '<p>前文<object data="x.swf">object后备内容</object>后文</p>', expected: '前文后文' },
  { id: 'k2-15', name: 'audio 后备内容', html: '<p>前文<audio controls>audio后备内容</audio>后文</p>', expected: '前文后文' },
  { id: 'k2-16', name: 'video 后备内容', html: '<p>前文<video controls>video后备内容</video>后文</p>', expected: '前文后文' },
  { id: 'k2-17', name: 'embed（void，无子内容）— 零回归控制组', html: '<p>前文<embed src="x.swf">后文</p>', expected: '前文后文' },
  { id: 'k2-18', name: 'label 文字保留（拍板口径：label 承载正文语义）', html: '<p>前文<label>用户名</label>后文</p>', expected: '前文用户名后文' },
];
// §1.5 合并单元格告警：顶层 / li 内 / 嵌套 li 内 / blockquote 内同口径（同一条去重文案，恰好 1 条）
const K2_WARN_MERGED = '表格含合并单元格（rowspan/colspan），已按普通单元格展平（v1 不支持合并单元格结构）';
const K2_MERGED_TABLE = '<table><tr><td colspan="2">合并</td></tr><tr><td>a</td><td>b</td></tr></table>';
const K2_WARN_CASES = [
  { id: 'k2-19', name: '顶层表格（控制组，现状 1 条）', html: K2_MERGED_TABLE },
  { id: 'k2-20', name: 'li 内表格（报告 §1.5 case5——当前 0 条）', html: '<ul><li>前' + K2_MERGED_TABLE + '</li></ul>' },
  { id: 'k2-21', name: '嵌套 li 内表格（同链路：嵌套列表递归）', html: '<ul><li>外<ul><li>内' + K2_MERGED_TABLE + '</li></ul></li></ul>' },
  { id: 'k2-22', name: 'blockquote 内表格（控制组，现状 1 条）', html: '<blockquote>' + K2_MERGED_TABLE + '</blockquote>' },
];
test('契约组 K2：第八轮 §1.1/§1.4/§1.5（行内代码动态围栏 / 无文本语义元素 / 列表项内告警透传）—— 契约先红', async (t) => {
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message); // 基建缺失——如实红，非契约断言失败（见 CONTRACT.md §5）
      return;
    }
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      for (const c of K2_CODE_CASES) {
        await t.test(c.id + ' ' + c.name, async () => {
          const md = await page.evaluate((html) => window.__doc2md.htmlToMarkdown(html), c.html);
          assert.equal(md, c.expected, '行内代码围栏不符合 CommonMark 代码段（' + c.id + '）：' + JSON.stringify(md));
        });
      }
      for (const c of K2_REMOVE_CASES) {
        await t.test(c.id + ' ' + c.name, async () => {
          const md = await page.evaluate((html) => window.__doc2md.htmlToMarkdown(html), c.html);
          assert.equal(md, c.expected, '无文本语义元素内容泄漏进正文（' + c.id + '）：' + JSON.stringify(md));
        });
      }
      for (const c of K2_WARN_CASES) {
        await t.test(c.id + ' ' + c.name, async () => {
          const res = await page.evaluate((html) => {
            const ctx = { warnings: [] };
            const md = window.__doc2md.htmlToMarkdown(html, ctx);
            return { md, warnings: ctx.warnings };
          }, c.html);
          assert.ok(res.warnings.includes(K2_WARN_MERGED), '合并单元格告警丢失（不得因位于列表项内而消失，' + c.id + '）：' + JSON.stringify(res.warnings));
          assert.equal(res.warnings.length, 1, '告警条数=' + res.warnings.length + '（期望 1——同文案去重）：' + JSON.stringify(res.warnings));
          assert.ok(res.md.includes('| a | b |'), '表格行内容丢失（' + c.id + '）：' + JSON.stringify(res.md));
          assert.ok(res.md.includes('合并'), '合并单元格内容丢失（' + c.id + '）：' + JSON.stringify(res.md));
        });
      }
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 L：OMML 缺 m:e 的 sSup → 公式内容不重复（第三方复审报告 2026-09-05 §1.6；契约先红 t14）
// 样例：tests/data/sample-omml-noe.docx（<m:sSup> 只含 <m:sup>n</m:sup>，缺 <m:e>——
//       结构异常/第三方工具生成的防御场景）。
// 断言语义（宽松处注明）：$…$ 围栏存在；围栏内 'n' 出现次数 ≤1——
//       （base 缺省不得退化为整个元素，否则 sup 内容被重复输出）。当前红（预计 n 重复 ≥2）。
// ---------------------------------------------------------------------------
test('契约组 L：OMML 缺 m:e 的 sSup —— 公式内容不重复（契约先红）', async (t) => {
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  assert.ok(fs.existsSync(nodePath.join(DATA, 'sample-omml-noe.docx')), 'sample-omml-noe.docx 缺失——请运行 npm run gen:samples');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message); // 基建缺失——如实红，非契约断言失败（见 CONTRACT.md §5）
      return;
    }
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      const b64 = fs.readFileSync(nodePath.join(DATA, 'sample-omml-noe.docx')).toString('base64');
      const res = await page.evaluate(
        async (arg) => {
          const bytes = Uint8Array.from(atob(arg.b64), (ch) => ch.charCodeAt(0));
          return window.__doc2md.convert(new File([bytes], 'sample-omml-noe.docx'));
        },
        { b64 }
      );
      assert.equal(res.error, undefined, `convert 返回错误: ${res.error}`);
      await t.test('L1 围栏存在 + 内容不重复（缺 m:e 时 base 不退化到整个元素）', () => {
        const md = res.markdown || '';
        const math = (md.match(/\$[^$\n]*\$/g) || []).join('');
        assert.ok(math.length > 0, `输出无 $…$ 公式围栏：${JSON.stringify(md.slice(0, 200))}`);
        const nCount = (math.match(/n/g) || []).length;
        assert.ok(nCount <= 1, `公式重复——'n' 出现 ${nCount} 次（期望 ≤1：缺 m:e 时 sup 内容不得被 base 重复输出）：${JSON.stringify(math)}`);
      });

      // L2：括号内分数（样例 sample-omml-parenfrac.docx；ZCode A 批 ②）
      // 断言语义：L2a 输出须含结构化 `(\frac{a}{b})`（m:d>m:e>m:f 链——当前缺 m:e case → 整块退化拍平 `(ab)` → 红）；
      //           L2b「降级必冒泡」——若输出未含 \frac（取退化路径）则 warnings 必须含「复杂公式」
      //           （当前 ommlConcat 的 df=null 透传链丢失 degrade 标记 → 无 warning → 红）。
      const b64f = fs.readFileSync(nodePath.join(DATA, 'sample-omml-parenfrac.docx')).toString('base64');
      const rf = await page.evaluate(
        async (arg) => {
          const bytes = Uint8Array.from(atob(arg.b64), (ch) => ch.charCodeAt(0));
          return window.__doc2md.convert(new File([bytes], 'sample-omml-parenfrac.docx'));
        },
        { b64: b64f }
      );
      assert.equal(rf.error, undefined, `convert 返回错误: ${rf.error}`);
      await t.test('L2a 括号内分数 → 结构化 (\frac{a}{b})', () => {
        const md = rf.markdown || '';
        assert.ok(
          md.includes('(\\frac{a}{b})') || /\(\s*\\frac\{a\}\{b\}\s*\)/.test(md),
          `输出未含结构化分数：${JSON.stringify(md.slice(0, 200))}（m:d(m:begChr="(") > m:e > m:f(a,b) 应输出 (\frac{a}{b})——当前退化拍平）`
        );
      });
      await t.test('L2b 降级必冒泡：未含 \frac 时 warnings 须含「复杂公式」', () => {
        const md = rf.markdown || '';
        const w = (rf.meta.warnings || []).join(' ');
        if (!md.includes('\\frac')) {
          assert.ok(w.includes('复杂公式'), `退化路径未冒泡 warning：md=${JSON.stringify(md.slice(0, 120))} warnings=${JSON.stringify(rf.meta.warnings)}（ommlConcat df 透传链丢失 degrade 标记）`);
        }
      });

      // L3：oMathPara 多公式（样例 sample-omml-multi.docx；第四轮 2）
      // 断言语义：两个 oMath（a / b）都必须保留（$…$ 围栏内含 a 且含 b）——当前 oMathPara 整块
      // 被首个 oMath 处理替换为占位 → b 随之消失 → 红。
      const b64m = fs.readFileSync(nodePath.join(DATA, 'sample-omml-multi.docx')).toString('base64');
      const rm = await page.evaluate(
        async (arg) => {
          const bytes = Uint8Array.from(atob(arg.b64), (ch) => ch.charCodeAt(0));
          return window.__doc2md.convert(new File([bytes], 'sample-omml-multi.docx'));
        },
        { b64: b64m }
      );
      assert.equal(rm.error, undefined, `convert 返回错误: ${rm.error}`);
      await t.test('L3 oMathPara 双公式 → a 与 b 都保留', () => {
        const md = rm.markdown || '';
        const math = (md.match(/\$[^$\n]*\$/g) || []).join('');
        assert.ok(math.includes('a') && math.includes('b'), `公式区未同时含 a 与 b：${JSON.stringify(md.slice(0, 200))}（oMathPara 整块被首个 oMath 替换 → 第二个公式丢失）`);
      });
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});


// ---------------------------------------------------------------------------
// 契约组 N：外部语料 BLNS（Big List of Naughty Strings，MIT；2026-09-05 引入）
// 来源：github.com/minimaxir/big-list-of-naughty-strings @ db33ec7（见 tests/data/corpus/README.md）
// 用途：「QA 工程师走进酒吧」的正式版语料——SQL 注入 / XSS / 零宽 Unicode / Zalgo / 模板注入
//       等用户输入破坏性字符串。外部语料与合成样例分离：不进 gen-samples / manifest 字节锁；
//       SHA 锁在 N1。升级语料 = 改口径（同步 corpus/README.md 与 docs/licenses.md）。
// ---------------------------------------------------------------------------
const CORPUS_BLNS = nodePath.join(DATA, 'corpus', 'blns.txt');
const CORPUS_BLNS_SHA256 = 'e87d3889599277616e183d4cf806bdf5b8cc408636c9bbba2b0701a211d98f7e';

test('契约组 N：外部语料 BLNS（静态完整性 + TXT 全量转换冒烟）', async (t) => {
  await t.test('N0 blns.txt 与许可证副本存在', () => {
    assert.ok(fs.existsSync(CORPUS_BLNS), 'tests/data/corpus/blns.txt 缺失——见 tests/data/corpus/README.md 重新抓取');
    assert.ok(fs.existsSync(nodePath.join(DATA, 'corpus', 'blns.LICENSE')), 'blns.LICENSE 缺失（MIT 分发义务：保留版权声明）');
  });

  await t.test('N1 大小 + SHA256 字节锁（30,079 B @ db33ec7）', () => {
    const buf = fs.readFileSync(CORPUS_BLNS);
    assert.equal(buf.length, 30079, `blns.txt 大小=${buf.length}（期望 30079 @ db33ec7；升级语料=改口径）`);
    assert.equal(sha256(CORPUS_BLNS), CORPUS_BLNS_SHA256, 'blns.txt SHA256 与固定提交不一致（升级语料=改口径）');
  });

  await t.test('N2 关键脏字符串与零宽字符存在（静态）', () => {
    const text = fs.readFileSync(CORPUS_BLNS, 'utf8');
    for (const tok of ['1;DROP TABLE users', '<script>alert(0)</script>', '\u200B', 'Zalgo', 'undefined', 'NULL']) {
      assert.ok(text.includes(tok), `语料缺少关键字符串 ${JSON.stringify(tok)}——上游结构变化，需更新断言或提交号`);
    }
    assert.ok(!text.includes('\uFFFD'), '语料 UTF-8 解码出现替换字符（下载损坏）');
  });

  // N3：浏览器全量转换冒烟（30KB 语料走 builtin 文本直通路径，实测约 24ms）
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message); // 基建缺失——如实红，非契约断言失败（见 CONTRACT.md §5）
      return;
    }
    try {
      const page = await (await browser.newContext()).newPage();
      const consoleErrors = [];
      const externalRequests = [];
      page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
      page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
      page.on('request', (r) => {
        const u = r.url();
        if (/^https?:/i.test(u) && !u.startsWith('http://127.0.0.1:')) externalRequests.push(u);
      });
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      const b64 = fs.readFileSync(CORPUS_BLNS).toString('base64');
      const t0 = Date.now();
      const res = await page.evaluate(
        async (arg) => {
          const bytes = Uint8Array.from(atob(arg.b64), (ch) => ch.charCodeAt(0));
          return window.__doc2md.convert(new File([bytes], 'blns.txt'));
        },
        { b64 }
      );
      const elapsedMs = Date.now() - t0;
      assert.equal(res.error, undefined, `convert 返回错误: ${res.error}`);
      await t.test('N3a 全量转换成功 + backend=builtin + 耗时 <5000ms', () => {
        assert.equal(res.meta.type, 'text', `语料应识别为 text：${res.meta.type}`);
        assert.equal(res.meta.backend, 'builtin', `语料应走文本直通路径：${res.meta.backend}`);
        assert.ok(res.meta.elapsedMs > 0, '成功路径 meta.elapsedMs 应 >0');
        assert.ok(elapsedMs < 5000, `30KB 语料转换耗时 ${elapsedMs}ms ≥ 5000ms（内置文本路径应毫秒级）`);
      });
      await t.test('N3b 关键脏字符串在转换输出中原样保留', () => {
        const md = res.markdown || '';
        assert.ok(md.length > 25000, `输出长度异常：${md.length}（语料约 26k 字符）`);
        for (const tok of ['1;DROP TABLE users', 'alert(0)', '\u200B', 'Zalgo', 'NULL']) {
          assert.ok(md.includes(tok), `输出缺少 ${JSON.stringify(tok)}——builtin 直通不得丢内容`);
        }
      });
      assert.deepEqual(consoleErrors, [], `console error 非零：${consoleErrors.join(' | ')}`);
      assert.deepEqual(externalRequests, [], `非本地网络请求（零外发红线）：${externalRequests.join(', ')}`);
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 O：.doc 老格式友好提示（真实用户反馈 2026-09-08；契约先红 t4）
// 背景：用户拖入《2026春*毛中特*实践教学计划.doc》（36,864 B，OLE2 复合文档魔数 D0CF11E0A1B11AE1 =
//   Word 97-2003 二进制 .doc，非 docx）→ 转换失败、无「怎么办」提示。v1 范围不含 .doc
//   （拍板红线 6 = PDF/DOCX/XLSX/图片/TXT·HTML 5 类）——目标是让用户得到友好指引而非困惑。
// 样例：tests/data/sample-legacy-doc.doc（合成：OLE2 魔数头 + 确定性 0x00 填充，共 512 B；
//   gen-samples 确定性生成；manifest 字节锁）。不收录用户真实文件（脱敏合成替代）。
// 断言（断言语义；宽松处注明）：
//   O1 样例存在且与 manifest 字节级一致 + 前 8 字节 = OLE2 魔数（离线静态，无浏览器依赖）。
//   O2 失败响应必须同时包含「另存为」与「docx」字样（≈“老版 .doc（Word 97-2003）暂不支持，
//      请用 Word/WPS 打开后另存为 .docx 再转换”）——不绑定实现位置（sniff 新类型 or convert 检查），
//      只锁用户可见文案；当前 convert 对 OLE2 判 unknown → error='无法识别的文件类型'
//      （无「另存为」/「docx」）→ 红。
// ---------------------------------------------------------------------------
test('契约组 O：.doc 老格式友好提示（sample-legacy-doc.doc；真实用户反馈 2026-09-08）—— 契约先红', async (t) => {
  await t.test('O1 sample-legacy-doc.doc 存在且与 manifest 字节级一致 + OLE2 魔数', () => {
    const p = nodePath.join(DATA, 'sample-legacy-doc.doc');
    assert.ok(fs.existsSync(p), 'sample-legacy-doc.doc 缺失——请运行 npm run gen:samples');
    const m = readManifest();
    const rec = m.files['sample-legacy-doc.doc'];
    assert.ok(rec, 'sample-legacy-doc.doc 未登记于 manifest（生成器只登记不生成——请运行 npm run gen:samples）');
    const buf = fs.readFileSync(p);
    assert.equal(buf.length, rec.bytes, 'sample-legacy-doc.doc 大小与 manifest 不一致（样例被改动）');
    assert.equal(crypto.createHash('sha256').update(buf).digest('hex'), rec.sha256, 'sample-legacy-doc.doc SHA 与 manifest 不一致（样例被改动）');
    assert.deepEqual(
      [...buf.subarray(0, 8)],
      [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1],
      '前 8 字节非 OLE2 复合文档魔数（D0CF11E0A1B11AE1 = Word 97-2003 二进制 .doc）'
    );
  });

  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message); // 基建缺失——如实红，非契约断言失败（见 CONTRACT.md §5）
      return;
    }
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      const b64 = fs.readFileSync(nodePath.join(DATA, 'sample-legacy-doc.doc')).toString('base64');
      const res = await page.evaluate(
        async (arg) => {
          const bytes = Uint8Array.from(atob(arg.b64), (ch) => ch.charCodeAt(0));
          return window.__doc2md.convert(new File([bytes], 'sample-legacy-doc.doc'));
        },
        { b64 }
      );
      await t.test('O2 失败响应含「另存为」与「docx」（友好指引文案——老版 .doc 请另存为 .docx 再转换）', () => {
        assert.ok(res.error, `convert 未返回 error：${JSON.stringify({ error: res.error, markdown: (res.markdown || '').slice(0, 120) })}（.doc 为二进制老格式——必须显式失败，不得按文本乱码「成功」）`);
        assert.ok(res.error.includes('另存为'), `错误信息不含「另存为」：${JSON.stringify(res.error)}（当前无 .doc 指引——用户只有「无法识别的文件类型」）`);
        assert.ok(res.error.includes('docx'), `错误信息不含「docx」：${JSON.stringify(res.error)}`);
      });
      // O3（t10 新增·口径更新）：OLE2 通用文案（第五轮审查报告 §1.6，P3）——OLE2 是
      // .doc/.xls/.ppt/.msg/加密 OOXML 的公共容器；book.xls 命名场景不得提示「另存为 .docx」
      // （误导）。用户 2026-09-08 拍板 B+C 批：改断言语义（从「.doc 专属」→「通用 Office 二进制」）。
      // 断言语义：OLE2 + 命名 book.xls → 错误须仍含「另存为」（可操作指引）且含「.xls」
      // （通用口径覆盖当前命名格式）；实现机制不绑定（type='doc'/'ole2' 均可——E5 允许集已含两者）。
      const b64o = fs.readFileSync(nodePath.join(DATA, 'sample-legacy-doc.doc')).toString('base64');
      const ro = await page.evaluate(
        async (arg) => {
          const bytes = Uint8Array.from(atob(arg.b64), (ch) => ch.charCodeAt(0));
          return window.__doc2md.convert(new File([bytes], 'book.xls'));
        },
        { b64: b64o }
      );
      await t.test('O3 OLE2 通用口径：book.xls 命名时文案含「另存为」与「.xls」（不得误导为 .doc/另存 .docx）', () => {
        assert.ok(ro.error, `convert 未返回 error：${JSON.stringify(ro.error)}（OLE2 二进制必须显式失败）`);
        assert.ok(ro.error.includes('另存为'), `错误信息不含「另存为」：${JSON.stringify(ro.error)}`);
        assert.ok(
          ro.error.includes('.xls'),
          `错误信息不含 .xls（OLE2 是 .doc/.xls/.ppt/加密 Office 公共容器——book.xls 提示「老版 .doc…另存为 .docx」为误导）：${JSON.stringify(ro.error)}`
        );
      });
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 P：PDF 质量门与 OCR 失败兜底（第五轮审查报告 §1.2；P1 误杀 / P2 兜底；契约先红 t7）
// 样例：
//   sample-symbols.pdf——文本层完全有效、内容为纯 ASCII 符号（~^&*+={}<>|/@#$ ×2，26 字符 >10）；
//     当前 textQualityRatio 的 GOOD 集不含符号 → 有效占比 0 → 误触发 OCR → 误杀（file:// 下整篇失败）。
//   sample-lowtext.pdf——Type1 /Encoding /Differences[ 80 /uniE050 ] → pdf.js 抽取 U+E050×8
//     （私用区 E000-F8FF = 任何质量门（含报告 §1.2 修复方向「只把私用区/替换符/控制符记 garbage」）
//     都判 garbage → 必走 OCR 分支）——用于「OCR 引擎不可用（file:// 下 getOcrWorker 同步 throw）时
//     有文本层的页仍输出文本层 + warning」的**确定性**复现场景（真实 file:// 用户场景）。
// 断言语义（宽松处注明；实现路径不绑定——只锁用户可见行为）：
//   P1 纯符号文本层不得走 OCR：convert 成功 + meta.backend='pdfjs' + warnings 无「OCR」+
//      符号原文保留（~^&*+={}<>|/@#$）。
//   P2 OCR 引擎不可用兜底：file:// 页面（getOcrWorker 抛错——真实场景）下 convert(sample-lowtext.pdf)
//      仍成功（error 无）+ 输出保留文本层原文（U+E050）+ warnings 含「保留原文本层」
//      （当前未捕获 → 整篇失败 → 红）。
// ---------------------------------------------------------------------------
test('契约组 P：PDF 质量门与 OCR 兜底（sample-symbols.pdf / sample-lowtext.pdf；第五轮审查报告 §1.2）—— 契约先红', async (t) => {
  await t.test('P-0 样例存在且与 manifest 字节级一致（×2）', () => {
    for (const name of ['sample-symbols.pdf', 'sample-lowtext.pdf']) {
      const p = nodePath.join(DATA, name);
      assert.ok(fs.existsSync(p), `${name} 缺失——请运行 npm run gen:samples`);
      const rec = readManifest().files[name];
      assert.ok(rec, `${name} 未登记于 manifest`);
      const buf = fs.readFileSync(p);
      assert.equal(buf.length, rec.bytes, `${name} 大小与 manifest 不一致（样例被改动）`);
      assert.equal(crypto.createHash('sha256').update(buf).digest('hex'), rec.sha256, `${name} SHA 与 manifest 不一致（样例被改动）`);
    }
  });

  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message); // 基建缺失——如实红，非契约断言失败（见 CONTRACT.md §5）
      return;
    }
    try {
      // P1：http 页面 + sample-symbols.pdf——纯符号文本层不得走 OCR
      const page = await (await browser.newContext()).newPage();
      try {
        await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
        const b64 = fs.readFileSync(nodePath.join(DATA, 'sample-symbols.pdf')).toString('base64');
        const res = await page.evaluate(
          async (arg) => {
            const bytes = Uint8Array.from(atob(arg.b64), (ch) => ch.charCodeAt(0));
            return window.__doc2md.convert(new File([bytes], 'sample-symbols.pdf'));
          },
          { b64 }
        );
        await t.test('P1 纯符号文本层不得走 OCR（backend=pdfjs + 无 OCR warning + 符号原文保留）', () => {
          assert.equal(res.error, undefined, `convert 返回错误：${res.error}（当前 file:// 下为「OCR 不可用」整篇失败——纯符号文本层是有效文本层，不得触发 OCR）`);
          assert.equal(res.meta.backend, 'pdfjs', `backend=${res.meta.backend}（纯符号文本层应直出文本层——质量门不得把符号判 garbage）`);
          const w = (res.meta.warnings || []).join(' ');
          assert.ok(!w.includes('OCR'), `warnings 含 OCR 相关：${JSON.stringify(res.meta.warnings)}`);
          const md = res.markdown || '';
          assert.ok(md.includes('~^&*+={}<>|/@#$'), `输出未保留符号原文：${JSON.stringify(md.slice(0, 160))}`);
        });
      } finally {
        await page.close();
      }

      // P2：file:// 页面（OCR 引擎不可用——getOcrWorker 同步 throw 的真实场景）+ sample-lowtext.pdf
      // 注：file:// 下 pdf.js worker 受限 → fake worker 主线程回退（bline.js 注释 + 宿主浏览器实证）；
      // 文档其余组件（vendor 同目录引用）file:// 可加载（红线 2 单目录离线承诺）。
      const fp = pathToFileURL(nodePath.join(ROOT, 'index.html')).href;
      const fPage = await (await browser.newContext()).newPage();
      try {
        await fPage.goto(fp, { waitUntil: 'domcontentloaded', timeout: 15000 });
        const b64 = fs.readFileSync(nodePath.join(DATA, 'sample-lowtext.pdf')).toString('base64');
        const res = await fPage.evaluate(
          async (arg) => {
            const bytes = Uint8Array.from(atob(arg.b64), (ch) => ch.charCodeAt(0));
            return window.__doc2md.convert(new File([bytes], 'sample-lowtext.pdf'));
          },
          { b64 }
        );
        await t.test('P2 OCR 引擎不可用兜底：file:// 下转换成功 + 文本层原文保留（U+E050）+ warning 含「保留原文本层」', () => {
          assert.equal(res.error, undefined, `convert 返回错误：${JSON.stringify(res.error)}（当前 OCR 调用未捕获 → 整篇失败——有文本层的页应保留文本层 + warning）`);
          const md = res.markdown || '';
          assert.ok(md.length > 0, '输出为空——应保留文本层原文（U+E050×8）');
          assert.ok((md.match(/\uE050/g) || []).length >= 4, `文本层原文未保留：${JSON.stringify(md.slice(0, 120))}（期望 ≥4 个 U+E050——私用区字符是 fallback 应保留的内容）`);
          const w = (res.meta.warnings || []).join(' ');
          assert.ok(w.includes('保留原文本层'), `warnings 缺「保留原文本层」：${JSON.stringify(res.meta.warnings)}`);
        });
      } finally {
        await fPage.close();
      }
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 Q：预览截断 1MB + 单文件内嵌上限 20MB 自动切 zip（第六轮审查报告 §2.4 + B 组预览项）
// 口径（用户 2026-09-08 拍板）：
//   ① 预览截断 1MB：textarea 只渲染前 1,048,576 字符 + 尾部提示行「（预览已截断，完整内容请复制/下载）」；
//      **不加「查看完整」按钮**；复制/下载仍为完整内容（预览与导出分离，沿用 I 组③）。
//   ② 单文件内嵌上限 20MB：assets 总字节 > 20MB → 点「下载 .md（图片内嵌）」**自动改用 zip 下载**
//      （.md + assets 成对）+ 状态提示「超过内嵌上限」；不再产出内嵌单文件。
// 断言：
//   Q1 预览截断：>1MB 文本 → 预览长度 ≤ 1MB + 提示行；含固定提示文案；头部令牌保留、尾部令牌不出现。
//   Q2 导出仍完整：点「下载 .md」→ 产物含尾部令牌且正文全长保留（导出不得被截断）。
//   Q3 上限默认口径：window.__doc2md.embedMaxBytes === 20 * 1024 * 1024（测试/调试可调，见 §4 页面接口）。
//   Q4 超限自动切 zip：上限调至 1000 B → sample-images.docx（786,738 B 图）单文件导出 → 产物 .zip
//      （含 md + 2 assets 成对）+ 状态提示含「超过内嵌上限」。
// ---------------------------------------------------------------------------
const PREVIEW_MAX_CHARS = 1024 * 1024;
const PREVIEW_HINT = '（预览已截断，完整内容请复制/下载）';
const EMBED_MAX_BYTES = 20 * 1024 * 1024;
const PREVIEW_HEAD = 'DOC2MD-PREVIEW-HEAD-2026';
const PREVIEW_TAIL = 'DOC2MD-PREVIEW-TAIL-2026';
const PREVIEW_FILLER = PREVIEW_MAX_CHARS + 200000;
test('契约组 Q：预览截断 1MB + 单文件内嵌上限 20MB 自动切 zip —— 契约先红', async (t) => {
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message); // 基建缺失——如实红，非契约断言失败（见 CONTRACT.md §5）
      return;
    }
    try {
      const ctx = await browser.newContext({ acceptDownloads: true });
      try {
        const page = await ctx.newPage();
        await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });

        await t.test('Q3 内嵌上限默认口径：window.__doc2md.embedMaxBytes === 20MB', async () => {
          const cap = await page.evaluate(() => window.__doc2md.embedMaxBytes);
          assert.equal(cap, EMBED_MAX_BYTES, `embedMaxBytes=${cap}（拍板口径 20MB——超限自动切 zip）`);
        });

        // Q1/Q2：>1MB 文本（头令牌 + 填充 + 尾令牌）——预览截断、导出完整
        const bigText = PREVIEW_HEAD + '\n' + 'x'.repeat(PREVIEW_FILLER) + '\n' + PREVIEW_TAIL;
        const input = page.locator('input[type=file]');
        await input.waitFor({ state: 'attached', timeout: 10000 });
        await input.setInputFiles({ name: 'big-preview.txt', mimeType: 'text/plain', buffer: Buffer.from(bigText, 'utf8') });
        await page.waitForFunction(
          (tok) => {
            const ta = document.querySelector('textarea.md');
            return !!ta && ta.value.includes(tok);
          },
          PREVIEW_HEAD,
          { timeout: 30000 }
        );

        await t.test('Q1 预览截断：textarea ≤ 1MB + 固定提示行；头令牌保留、尾令牌不出现', async () => {
          const v = await page.evaluate(() => document.querySelector('textarea.md').value);
          assert.ok(
            v.length <= PREVIEW_MAX_CHARS + 64,
            `预览长度=${v.length}（上限 1MB=${PREVIEW_MAX_CHARS} + 提示行；全文=${bigText.length}）`
          );
          assert.ok(v.includes(PREVIEW_HINT), `预览缺固定提示文案「${PREVIEW_HINT}」：${JSON.stringify(v.slice(-80))}`);
          assert.ok(v.startsWith(PREVIEW_HEAD), `预览未保留开头内容：${JSON.stringify(v.slice(0, 60))}`);
          assert.ok(!v.includes(PREVIEW_TAIL), '预览含尾部令牌（未截断——超过 1MB 必须截断）');
        });

        await t.test('Q2 导出仍完整：点「下载 .md」→ 产物含尾令牌 + 正文全长保留', async () => {
          const card = page.locator('#results .card').last();
          const dlP = page.waitForEvent('download', { timeout: 15000 }).catch(() => null);
          await clickRowMenuAction(page, card, '下载 .md');
          const dl = await dlP;
          assert.ok(dl, '点击「下载 .md」未产生下载事件');
          assert.ok(dl.suggestedFilename().endsWith('.md'), `产物非 .md：${dl.suggestedFilename()}`);
          const out = fs.readFileSync(await dl.path(), 'utf8');
          assert.ok(out.includes(PREVIEW_TAIL), '产物缺尾部令牌（导出被截断——复制/下载必须为完整内容）');
          const fillers = (out.match(/x/g) || []).length;
          assert.ok(
            fillers >= PREVIEW_FILLER,
            `产物正文填充字符=${fillers}（期望 ≥${PREVIEW_FILLER}——导出为完整原文，非预览截断版）`
          );
        });

        // Q4：上限压到 1000 B → sample-images.docx（图 786,738 B）单文件导出自动切 zip
        await page.evaluate(() => {
          window.__doc2md.embedMaxBytes = 1000;
        });
        await page.locator('input[type=file]').setInputFiles(nodePath.join(DATA, 'sample-images.docx'));
        await page.waitForFunction(() => document.querySelectorAll('textarea.md').length >= 2, { timeout: 30000 });
        await t.test('Q4 超限自动切 zip：产物 .zip（md+assets 成对）+ 状态提示含「超过内嵌上限」', async () => {
          const card = page.locator('#results .card').last();
          const dlP = page.waitForEvent('download', { timeout: 20000 }).catch(() => null);
          await clickRowMenuAction(page, card, '下载 .md（图片内嵌）');
          const dl = await dlP;
          assert.ok(dl, '点击「下载 .md（图片内嵌）」未产生下载事件');
          assert.ok(
            dl.suggestedFilename().endsWith('.zip'),
            `超限未自动切 zip：产物=${dl.suggestedFilename()}（拍板口径：assets 总字节 > 上限 → 自动 zip 下载）`
          );
          const entries = readZip(fs.readFileSync(await dl.path()));
          const names = entries.map((e) => e.name);
          for (const need of ['sample-images.md', 'assets/sample-images-1.png', 'assets/sample-images-2.png']) {
            assert.ok(names.includes(need), `自动切 zip 产物缺 ${need}（现有条目：${JSON.stringify(names)}）`);
          }
          const status = await page.evaluate(() => (document.querySelector('#status') || {}).textContent || '');
          assert.ok(status.includes('超过内嵌上限'), `状态提示缺「超过内嵌上限」：${JSON.stringify(status)}`);
        });
      } finally {
        await ctx.close();
      }
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 R：OCR 中文空格合并（2026-09-09；来源：真实样例——PPT 导出的「图片型 PDF」无文字层 →
//   走 OCR，tesseract 在相邻汉字间插入词分空格，实测 CJK 前置空格率 72–82%）
// 口径（仅 OCR 文本后处理；文字层路径的排版空格不动）：
//   行内合并 CJK↔CJK、CJK↔中文标点（含 ASCII 括号、%+）、CJK↔数字；
//   CJK↔拉丁字母保留（中英混排不被打散）、数字↔数字保留、不跨行（换行是排版信息）。
// 断言：
//   R1 纯函数用例表（window.__doc2md.collapseCjkSpaces）——含中英混排保留 / 跨行不合并 / 全角空格。
//   R2 接入检查（源码级）：OCR 页文本经 collapseCjkSpaces 后处理。
//   R3 图片路径端到端（2026-09-15 新增；真机验收发现）：**图片直传**是第二条 OCR 入口——
//      在页面内把 window.Tesseract 换成假 worker（返回带词分空格的 OCR 原文）→ 造最小合法 PNG →
//      走真实 convert()（类型嗅探 → imageConvert）→ 断言输出已合并。
//      实际用例：'湖南 新 晃 侗 族 自治 县' → '湖南新晃侗族自治县'。
//      说明：本断言**只新增、不改 R1/R2**（R2 是产物级正则，锁的是 pdf 路径；图片路径漏接即本组盲区）。
// 真实样例指标（本地核验；样例含个人信息不入库）：OCR 页空格率 72–82% → 1.4–4.9%；
//   文字层页 0–1.5% 前后不变（见 docs/DEV-NOTES）。
// ---------------------------------------------------------------------------
const CJK_SPACE_CASES = [
  ['湖南 新 晃 侗 族 自治 县', '湖南新晃侗族自治县'],
  ['深化 拓展 「 人 工 智能 +」 行 动', '深化拓展「人工智能+」行动'],
  ['提高 24 元 ， 占 20% 以 上', '提高24元，占20%以上'],
  ['村 道 。 （ 二 ）', '村道。（二）'],
  ['分 ) 。 2 课 堂', '分)。 2课堂'],
  ['中\u3000文', '中文'],
  ['AI 技术 与 应用', 'AI 技术与应用'],
  ['8 10', '8 10'],
  ['甲\n乙', '甲\n乙'],
  ['第 3-4 周 ： 小组 查阅 资料', '第3-4周：小组查阅资料'],
  ['（01） 人 工 智能 +', '（01）人工智能+'],
  ['100% 纯 中文', '100%纯中文'],
];
test('契约组 R：OCR 中文空格合并（collapseCjkSpaces）—— 契约先红', async (t) => {
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message); // 基建缺失——如实红，非契约断言失败（见 CONTRACT.md §5）
      return;
    }
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      await t.test('R1 纯函数用例表（中英混排保留 / 跨行不合并 / 全角空格）', async () => {
        const out = await page.evaluate((cases) => {
          const fn = window.__doc2md && window.__doc2md.collapseCjkSpaces;
          if (typeof fn !== 'function') return { missing: true };
          return { results: cases.map((c) => fn(c[0])) };
        }, CJK_SPACE_CASES);
        assert.ok(!out.missing, 'window.__doc2md.collapseCjkSpaces 未挂载（OCR 空格合并未接入）');
        const mismatches = [];
        out.results.forEach((got, i) => {
          if (got !== CJK_SPACE_CASES[i][1]) {
            mismatches.push({ input: CJK_SPACE_CASES[i][0], expected: CJK_SPACE_CASES[i][1], got });
          }
        });
        assert.deepEqual(mismatches, [], `用例不符：${JSON.stringify(mismatches)}`);
      });
      await t.test('R2 接入（源码级）：OCR 页文本经 collapseCjkSpaces 后处理', () => {
        const src = fs.readFileSync(PAGE, 'utf8');
        assert.ok(src.includes('collapseCjkSpaces'), 'index.html 不含 collapseCjkSpaces（OCR 后处理未接入）');
        assert.ok(
          /collapseCjkSpaces\(text\)/.test(src),
          'OCR 页文本未经 collapseCjkSpaces 后处理（pdf.js ocrPageToText 未接入）'
        );
      });
      await t.test('R3 图片路径端到端（假 OCR worker）：图片 OCR 文本同样合并汉字间空格', async () => {
        const out = await page.evaluate(async () => {
          const OCR_RAW = '湖南 新 晃 侗 族 自治 县';
          // 只替换 OCR 引擎入口（getOcrWorker 在调用时读 window.Tesseract）——不触网、不跑真 OCR
          window.Tesseract = {
            createWorker: async () => ({
              // v0.1.6 起产品会**显式**调用 setParameters（PSM 口径，见契约组 W）——假 worker 须实现该接口
              setParameters: async () => {},
              recognize: async () => ({ data: { text: OCR_RAW, confidence: 90 } }),
              terminate: async () => {},
            }),
          };
          const cv = document.createElement('canvas');
          cv.width = 8;
          cv.height = 8;
          const ctx = cv.getContext('2d');
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, 8, 8);
          const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
          const file = new File([blob], 'cjk-ocr.png', { type: 'image/png' });
          const r = await window.__doc2md.convert(file);
          return {
            type: r.meta.type,
            backend: r.meta.backend,
            error: r.error || null,
            markdown: r.markdown,
          };
        });
        assert.equal(out.error, null, `图片路径应无错误：${JSON.stringify(out)}`);
        assert.equal(out.type, 'image', `样例应嗅探为 image：${JSON.stringify(out.type)}`);
        assert.equal(out.backend, 'tesseract', `后端应为 tesseract：${JSON.stringify(out.backend)}`);
        assert.equal(
          out.markdown,
          '湖南新晃侗族自治县',
          `图片 OCR 文本未经 CJK 空格合并（图片直传是第二条 OCR 入口，漏接则用户看到「湖南 新 晃 侗 族 自治 县」）：${JSON.stringify(out.markdown)}`
        );
      });
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 S — S2 删除线语义（格式规范符合性清单 S2；2026-09-10 契约先红）
// 规范依据：HTML `<s>`（不再准确/相关）/`<del>`（删除标记）/`<strike>`（历史别名）语义 = 删除；
//   GFM 删除线扩展语法 = `~~…~~`；OOXML `w:strike` 语义同（mammoth 输出 `<s>` → 走同一分支）。
// 期望：这些结构在 markdown 中保留为 `~~内层~~`；当前实现只留纯文本（= 静默格式丢失）。
// 断言：
//   S2-1..S2-4 html2md 精确快照（`<s>` / `<del>` / `<strike>` / 嵌套 `<strong><s>`）
//   S2-5 DOCX 端到端：页内 fflate 造含 `w:strike` 的最小 docx → convert → 含 `~~strike~~`
// 说明：`w:dstrike`（双删除线）本版 mammoth 不读取（源码实证 `element.first("w:strike")`）——
//   属**上游库限制**，不在本组断言；2026-09-11 起 S5 已定稿为独立断言组（见文件末「格式规范
//   符合性 S5：OOXML 双删除线」——docx 预处理归一），本组不重复其断言。
// ---------------------------------------------------------------------------
const STRIKE_SNAPSHOTS = [
  { id: 'S2-1', name: '<s> → ~~…~~', html: '<p>a <s>struck</s> b</p>', expected: 'a ~~struck~~ b' },
  { id: 'S2-2', name: '<del> → ~~…~~', html: '<p><del>已删除</del> 保留</p>', expected: '~~已删除~~ 保留' },
  { id: 'S2-3', name: '<strike> → ~~…~~', html: '<p><strike>old</strike></p>', expected: '~~old~~' },
  { id: 'S2-4', name: '嵌套 <strong><s> → **~~…~~**', html: '<p><strong><s>both</s></strong></p>', expected: '**~~both~~**' },
];
test('契约组 S：S2 删除线语义（HTML <s>/<del>/<strike> + DOCX w:strike → ~~）—— 契约先红', async (t) => {
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message); // 基建缺失——如实红，非契约断言失败（见 CONTRACT.md §5）
      return;
    }
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      for (const s of STRIKE_SNAPSHOTS) {
        await t.test(`${s.id} ${s.name}`, async () => {
          const actual = await page.evaluate((html) => window.__doc2md.htmlToMarkdown(html), s.html);
          assert.equal(actual, s.expected, `快照 ${s.id}（${s.name}）输出与契约快照不符：${JSON.stringify(actual)}`);
        });
      }
      await t.test('S2-5 DOCX w:strike 端到端（页内 fflate 造最小 docx）→ 含 ~~strike~~ 且普通段不误标', async () => {
        const md = await page.evaluate(async () => {
          const F = window.fflate;
          const CT =
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>';
          const RELS =
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>';
          const DOC =
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:rPr><w:strike/></w:rPr><w:t>strike</w:t></w:r></w:p><w:p><w:r><w:t>plain</w:t></w:r></w:p></w:body></w:document>';
          const zip = F.zipSync({
            '[Content_Types].xml': F.strToU8(CT),
            '_rels/.rels': F.strToU8(RELS),
            'word/document.xml': F.strToU8(DOC),
          });
          const res = await window.__doc2md.convert(new File([zip], 'strike.docx'));
          return res.error ? 'ERROR:' + res.error : res.markdown;
        });
        assert.ok(md.includes('~~strike~~'), `DOCX w:strike 未产出 ~~strike~~：${JSON.stringify(md)}`);
        assert.ok(md.includes('plain'), `普通段落丢失：${JSON.stringify(md)}`);
        assert.ok(!md.includes('~~plain~~'), `非删除线段落被误标删除线：${JSON.stringify(md)}`);
      });
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 S — S3 表格列位置（格式规范符合性清单 S3；2026-09-10 契约先红）
// 规范依据：① OOXML SpreadsheetML：`<c r="C2">` 的 `r` = 单元格引用（列字母 + 行号）——
//   单元格的列位置由 `r` 决定，稀疏行缺列即空列；② HTML 表格模型：`colspan` 表示跨列。
// 期望（用户 2026-09-10 拍板）：① 一律按 `r` 列号归位（乱序也放对列），`r` 缺失才退回文档序；
//   ② colspan = 内容放首列、其余补空（GFM 无合并结构），并保持既有「合并单元格」告警；
//   ③ colspan 巨值有上限（防单行撑爆内存）。
// 断言：
//   S3-1 XLSX 稀疏行（A2/C2，B2 省略）→ `| A2 |  | C2 |`
//   S3-2 XLSX 乱序单元格（文档序 C2 先、A2 后）→ 仍按 r 归位
//   S3-3 HTML colspan → 内容放首列 + 其余补空
//   S3-4 colspan 在表头行：列数与数据行一致（分隔行同宽）+ 合并告警仍在
//   S3-5 colspan 巨值护栏：列数封顶（不产生 N 个空列）
// 说明：XLSX 用例页内用 fflate 现造最小包（不入库新样例）；gen 产物样例单元格无 `r`
//   → 回落文档序，既有快照不应变动（零回归由全量跑守）。
// ---------------------------------------------------------------------------
const COLSPAN_CAP = 100; // 与 src/html2md.js 的 colspan 上限同口径（S3-5）
function minimalXlsx(sheetRows) {
  const ct =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>';
  const rels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
  const wb =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="S1" sheetId="1" r:id="rId1"/></sheets></workbook>';
  const wbRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>';
  const sheet =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
    sheetRows +
    '</sheetData></worksheet>';
  return { ct, rels, wb, wbRels, sheet };
}
// 行构造：cells = [[ref, text], …]（ref 为 null = 无 r 属性）
function xlsxRow(n, cells) {
  const cs = cells.map(([ref, text]) => `<c${ref ? ` r="${ref}"` : ''} t="inlineStr"><is><t>${text}</t></is></c>`).join('');
  return `<row r="${n}">${cs}</row>`;
}
test('契约组 S：S3 表格列位置（XLSX c@r 补位/乱序归位 + HTML colspan 展开）—— 契约先红', async (t) => {
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message);
      return;
    }
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      const convertXlsx = (sheetRows) => {
        const parts = minimalXlsx(sheetRows);
        return page.evaluate((p) => {
          const F = window.fflate;
          const zip = F.zipSync({
            '[Content_Types].xml': F.strToU8(p.ct),
            '_rels/.rels': F.strToU8(p.rels),
            'xl/workbook.xml': F.strToU8(p.wb),
            'xl/_rels/workbook.xml.rels': F.strToU8(p.wbRels),
            'xl/worksheets/sheet1.xml': F.strToU8(p.sheet),
          });
          return window.__doc2md
            .convert(new File([zip], 'span.xlsx'))
            .then((res) => (res.error ? 'ERROR:' + res.error : res.markdown));
        }, parts);
      };

      await t.test('S3-1 XLSX 稀疏行按 c@r 归位（A2/C2，B2 省略）→ 列位置正确', async () => {
        const md = await convertXlsx(
          xlsxRow(1, [['A1', 'H1'], ['B1', 'H2'], ['C1', 'H3']]) + xlsxRow(2, [['A2', 'A2'], ['C2', 'C2']])
        );
        assert.ok(md.includes('| A2 |  | C2 |'), `稀疏行未按列号补位（C2 落错列）：${JSON.stringify(md)}`);
      });

      await t.test('S3-2 XLSX 行内乱序也按 c@r 归位（文档序 C2 先、A2 后）', async () => {
        const md = await convertXlsx(
          xlsxRow(1, [['A1', 'H1'], ['B1', 'H2'], ['C1', 'H3']]) + xlsxRow(2, [['C2', 'C2'], ['A2', 'A2']])
        );
        assert.ok(md.includes('| A2 |  | C2 |'), `乱序单元格未按列号归位：${JSON.stringify(md)}`);
      });

      await t.test('S3-3 HTML colspan → 内容放首列 + 其余补空', async () => {
        const md = await page.evaluate(() =>
          window.__doc2md.htmlToMarkdown(
            '<table><tr><td colspan="2">wide</td><td>c</td></tr><tr><td>x</td><td>y</td><td>z</td></tr></table>',
            { warnings: [] }
          )
        );
        assert.ok(md.includes('| wide |  | c |'), `colspan 未展开（后续列挤位）：${JSON.stringify(md)}`);
        assert.ok(md.includes('| x | y | z |'), `同表普通行受影响：${JSON.stringify(md)}`);
      });

      await t.test('S3-4 colspan 表头行：列数与数据行一致 + 合并告警仍在', async () => {
        const res = await page.evaluate(() => {
          const ctx = { warnings: [] };
          const md = window.__doc2md.htmlToMarkdown(
            '<table><tr><th colspan="2">H</th><th>c</th></tr><tr><td>x</td><td>y</td><td>z</td></tr></table>',
            ctx
          );
          return { md, warnings: ctx.warnings };
        });
        const lines = res.md.split('\n');
        assert.ok(lines[0] === '| H |  | c |', `表头 colspan 未展开：${JSON.stringify(lines[0])}`);
        assert.ok(lines[1] === '| --- | --- | --- |', `分隔行列数与表头不一致：${JSON.stringify(lines[1])}`);
        assert.ok(res.warnings.some((w) => w.includes('合并单元格')), `合并单元格告警丢失：${JSON.stringify(res.warnings)}`);
      });

      await t.test('S3-5 colspan 巨值护栏：列数封顶（不产生 N 个空列）', async () => {
        const cells =
          (await page.evaluate(() =>
            window.__doc2md
              .htmlToMarkdown('<table><tr><td colspan="99999">wide</td></tr></table>', { warnings: [] })
              .split('\n')[0]
              .split('|').length
          )) - 2;
        assert.equal(cells, COLSPAN_CAP, `colspan 巨值未封顶到 ${COLSPAN_CAP} 列（实际 ${cells} 列）`);
      });
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 S — 格式规范符合性 S4：编码判定窗口（规范清单 S4；2026-09-11 契约先红）
// 规范依据：WHATWG Encoding 的编码探测启发式不应只依赖文件开头若干字节——「长文件不因前 4KB
//   是 ASCII 而整篇误判」。上游缺陷：decodeText 只取前 4096 字节做 U+FFFD 计数，正文落在窗口外
//   的 GBK 字节按 UTF-8 容错解码 → 「转换成功」但正文整片乱码。
// 口径（用户 2026-09-11 拍板，口径 A **全篇判定**）：编码判定改为全篇——UTF-8 fatal 快检先行
//   （合法即返回，零额外成本），非法才做全篇 U+FFFD 计数；「≥2 个 U+FFFD 才考虑回退」的既有阈值
//   语义与「gb18030 替换符更少」比较不变（F 组 F1–F7 语义不动）。
// 断言：
//   S4-1 纯函数：头部 ≥4096 B 纯 ASCII + 正文 GBK「中文测试」→ 输出含「中文测试」且无 U+FFFD
//   S4-2 全链路：同一字节串经 convert(.txt) → markdown 含「中文测试」且无 U+FFFD
//   S4-3 守护（合法 UTF-8 保真）：无 BOM 合法 UTF-8 长文本（>4096 B）→ 输出与原文逐字符相等
//   S4-4 守护（零额外成本）：合法 UTF-8 不得对 gb18030 解码器发起 decode 调用（TextDecoder
//     解码调用探针；探针必须捕获到调用，否则判探针失效——防假绿）
// 样例：**无新增入库样例**——字节串页内现造（ASCII 头部 + GBK 正文），不入库。
// ---------------------------------------------------------------------------
const S4_HEAD_BYTES = 5000; // 头部 ASCII 长度（> 4096 = 旧探测窗口；GBK 正文必须整片落在窗口之外）
function s4WindowBytes() {
  // 头部 = 纯 ASCII 'A'（无 <meta>、无 U+FFFD）；正文 = '中文测试' 的 GBK 字节（复用 F 组常量）
  const all = new Uint8Array(S4_HEAD_BYTES + GBK_ZHONGWEN.length).fill(0x41);
  all.set(Uint8Array.from(GBK_ZHONGWEN), S4_HEAD_BYTES);
  return Array.from(all);
}
const S4_UTF8_TEXT = 'DOC2MD-S4 合法 UTF-8 全篇保真\n' + '中文测试内容，含全角标点。'.repeat(900) + '\nEND';

// ---------------------------------------------------------------------------
// S4-5..S4-7（收口批 2026-09-11；口径 A′ 结构判据门：fffd ≥ 2 且 nonAscii > 0 且 fffd×10 ≥ nonAscii
//   才进入 gb18030 回退，否则保持 UTF-8）。输入全部页内现造（不入库样例）。
//   S4-6/S4-7 为守护：防结构门误伤真 GBK（S4-6）、防无 floor 的过度收紧（S4-7）。
// ---------------------------------------------------------------------------
const S4_A2_BYTES = 13010; // S4-5 用例总长
/* 完整字符填充到 n 字节（除注入点外全篇合法 UTF-8；余量用 ASCII 空格补齐） */
function s4PadUtf8(text, n) {
  const unit = new TextEncoder().encode(text);
  const out = [];
  while (out.length + unit.length <= n) for (const b of unit) out.push(b);
  while (out.length < n) out.push(0x20);
  return out;
}
/* S4-5：13,010 B「大体合法 UTF-8 + 2 处多字节截断（≈2 KB / ≈11 KB 各 1 处）」
 *   截断 = 3 字节汉字的前 2 字节（E4 B8 / E9 9A）→ 各 1 个 U+FFFD；该输入 gb18030 侧 0 个 FFFD
 *   → 「全篇 FFFD ≥ 2 即回退」会整篇重解成 mojibake（如实红）；结构判据门应拒绝回退（保持 UTF-8）。 */
function s4DamagedUtf8() {
  const filler = 'S4-5 大体合法 UTF-8 你好世界 ABCD-0123 ';
  const a = s4PadUtf8(filler, 2048);
  const dmg1 = [0xe4, 0xb8];
  const b = s4PadUtf8(filler, 11264 - (a.length + dmg1.length));
  const dmg2 = [0xe9, 0x9a];
  const c = s4PadUtf8(filler, S4_A2_BYTES - (a.length + dmg1.length + b.length + dmg2.length));
  return [...a, ...dmg1, ...b, ...dmg2, ...c];
}
/* S4-6 守护：8192 B 纯 ASCII 头 + 80,000 B GBK 正文（'中文测试'×10000 = D6D0CEC4B2E2CAD4） */
function s4AsciiHeadGbkBody() {
  const out = new Uint8Array(8192 + 80000).fill(0x41);
  for (let i = 0; i < 10000; i++) out.set(Uint8Array.from(GBK_ZHONGWEN), 8192 + i * 8);
  return Array.from(out);
}
/* S4-7 守护：纯 ASCII + 单字节损坏 0xB0（gb18030 下 0xB0 会与后继 'B' 组成 2 字节序列 → 可判别是否误回退） */
function s4AsciiOneByteDamage() {
  const out = [...new Array(6000).fill(0x41), 0xb0];
  for (const ch of 'BCDEF') out.push(ch.charCodeAt(0));
  for (let i = 0; i < 1000; i++) out.push(0x47);
  return out;
}
const S4_7_EXPECTED = 'A'.repeat(6000) + '\uFFFD' + 'BCDEF' + 'G'.repeat(1000);
const countFffdChars = (s) => s.split('\uFFFD').length - 1;

// ---------------------------------------------------------------------------
// S4-8..S4-14（2026-09-15 收尾批；设计约定：**阈值 2/10 → 3/4**、页内现造、两处登记）
//   使用 14 组边界输入（C1 至 C14）。
//   按配方重建输入，
//   判据值与原值同量级、非同值（例：C1 原 fffd=52800/nonAscii=59200，重建 60000/70000；
//   C8 的 nonAscii 原 3472 / 重建 1826）——决定性项（fffd 与 floor 的关系）一致。
//   分组：S4-8/9/10 = 守卫（改门后必须仍绿）；S4-11/12/13 = 缺陷（先红）；S4-14 = 边界登记；
//   S4-15/16 = **极短 GBK 守卫**（E2 双汉字 4 B / E3 三汉字 6 B，2026-09-15 补，U2 闭环）。
//   依据矩阵（三套阈值 × 17 例实测，脚本 .tmp/s4-gate-probe.mjs）：现门 14/17、
//   决议候选⑤(f>=5) 13/17（**打破 F6 短 GBK**）、本次采用(f>=3) 16/17（仅牺牲 E1 2 字节单汉字 GBK）。
// ---------------------------------------------------------------------------
const S4_C8_BYTES = 10796; // t12-C8：S4-5 型总长
/* '中文测试' 码点循环填充到 n 字节（GBK 双字节对齐） */
function s4GbkFill(n) {
  const out = [];
  while (out.length < n) for (const b of GBK_ZHONGWEN) out.push(b);
  return out.slice(0, n);
}
/* t12-C1：纯 GBK 长文 80,000 B（守卫——收紧后必须仍回退 gb18030） */
function s4C1GbkLong() { return s4GbkFill(80000); }
/* t12-C2：100,000 B ASCII + 200 B GBK 尾（守卫——小 GBK 尾不得被 floor 挡掉） */
function s4C2AsciiGbkTail() { return [...new Array(100000).fill(0x41), ...s4GbkFill(200)]; }
/* t12-C8：S4-5 型 10,796 B + 2 处多字节截断（位置 ≈2 KB / ≈9 KB，各 1 个 U+FFFD；守卫） */
function s4C8Damaged() {
  const filler = 'S4-5 大体合法 UTF-8 你好世界 ABCD-0123 ';
  const a = s4PadUtf8(filler, 2048);
  const d1 = [0xe4, 0xb8];
  const b = s4PadUtf8(filler, 9000 - (a.length + d1.length));
  const d2 = [0xe9, 0x9a];
  const c = s4PadUtf8(filler, S4_C8_BYTES - (a.length + d1.length + b.length + d2.length));
  return [...a, ...d1, ...b, ...d2, ...c];
}
/* t12-C4/C13：ASCII 主体 + 2 个同类坏字节（两个坏字节之间夹可见字符，防「相邻成对」侥幸） */
function s4AsciiTwoBadBytes(bad) {
  return [...new Array(6000).fill(0x41), bad, 0x42, bad, ...new Array(1000).fill(0x41)];
}
/* t12-C10：短 UTF-8 中文 + 2×0xB0（40 B） */
function s4ShortUtf8TwoBadBytes() { return [...s4PadUtf8('你好世界', 38), 0xb0, 0xb0]; }
/* E1 边界：2 字节单汉字 GBK（'中' = D6 D0）——与「UTF-8/ASCII + 2 坏字节」计数签名相同，无法区分 */
const S4_E1_SINGLE_GBK = GBK_ZHONGWEN.slice(0, 2);
test('契约组 S：S4 编码判定窗口（全篇判定——头部 ASCII + 正文 GBK 不误判）—— 契约先红', async (t) => {
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message); // 基建缺失——如实红，非契约断言失败（见 CONTRACT.md §5）
      return;
    }
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });

      await t.test('S4-1 decodeText 纯函数：头部 5000 B ASCII + 正文 GBK → 含「中文测试」且无 U+FFFD', async () => {
        const actual = await page.evaluate((bytes) => window.__doc2md.decodeText(new Uint8Array(bytes)), s4WindowBytes());
        assert.ok(actual.includes('中文测试'), `窗口外 GBK 正文未正确解码（旧实现只采样前 4096 B）：${JSON.stringify(actual.slice(-24))}`);
        assert.ok(!actual.includes('\uFFFD'), `输出含替换字符 U+FFFD：${JSON.stringify(actual.slice(-24))}`);
      });

      await t.test('S4-2 convert 全链路：同一字节串（.txt）→ markdown 含「中文测试」且无 U+FFFD', async () => {
        const res = await page.evaluate(
          (bytes) => window.__doc2md.convert(new File([new Uint8Array(bytes)], 's4-window.txt')),
          s4WindowBytes()
        );
        assert.equal(res.error, undefined, `convert 返回错误：${res.error}`);
        const md = res.markdown || '';
        assert.ok(md.includes('中文测试'), `全链路输出未含「中文测试」：${JSON.stringify(md.slice(-24))}`);
        assert.ok(!md.includes('\uFFFD'), `全链路输出含替换字符 U+FFFD：${JSON.stringify(md.slice(-24))}`);
      });

      await t.test('S4-3 守护：无 BOM 合法 UTF-8 长文本（>4096 B）逐字符保真', async () => {
        const actual = await page.evaluate((text) => window.__doc2md.decodeText(new TextEncoder().encode(text)), S4_UTF8_TEXT);
        assert.equal(actual, S4_UTF8_TEXT, '合法 UTF-8 未逐字符保真（全篇判定误判成 gb18030？）');
      });

      await t.test('S4-4 守护：合法 UTF-8 走快检——不得对 gb18030 解码器发起 decode 调用', async () => {
        const probe = await page.evaluate((text) => {
          const proto = window.TextDecoder.prototype;
          const origDecode = proto.decode;
          const seen = [];
          proto.decode = function (...args) {
            seen.push(String(this.encoding));
            return origDecode.apply(this, args);
          };
          let out = '';
          try {
            out = window.__doc2md.decodeText(new TextEncoder().encode(text));
          } finally {
            proto.decode = origDecode;
          }
          return { out, seen };
        }, S4_UTF8_TEXT);
        assert.ok(probe.seen.length > 0, '探针未捕获到任何 TextDecoder.decode 调用——探针失效（防假绿）');
        assert.ok(
          !probe.seen.some((enc) => enc.toLowerCase().startsWith('gb18030')),
          `合法 UTF-8 仍对 gb18030 做了解码（违反零额外成本快检）：${JSON.stringify(probe.seen)}`
        );
        assert.equal(probe.out, S4_UTF8_TEXT, '合法 UTF-8 未逐字符保真');
      });
      await t.test('S4-5 大体合法 UTF-8 + 2 处多字节截断（13010 B）→ 保持 UTF-8（不得整篇 gb18030 重解）', async () => {
        const actual = await page.evaluate((bytes) => window.__doc2md.decodeText(new Uint8Array(bytes)), s4DamagedUtf8());
        const around = JSON.stringify(actual.slice(1500, 1540));
        assert.ok(actual.includes('你好世界'), `少量损坏被整篇判为 gb18030（可读中文子串丢失，结构判据门未生效）：${around}`);
        assert.ok(!actual.includes('浣犲ソ'), `输出含 gb18030 mojibake 签名「浣犲ソ」（应保持 UTF-8）：${around}`);
        const fffd = countFffdChars(actual);
        assert.ok(fffd <= 4, `U+FFFD 计数超预期（${fffd} > 4；仅 2 处截断）：${around}`);
      });

      await t.test('S4-6 守护：8192 B ASCII 头 + 80000 B GBK 正文 → 仍回退 gb18030（含中文、无 U+FFFD）', async () => {
        const actual = await page.evaluate((bytes) => window.__doc2md.decodeText(new Uint8Array(bytes)), s4AsciiHeadGbkBody());
        const boundary = JSON.stringify(actual.slice(8186, 8200));
        assert.ok(actual.includes('中文测试'), `真 GBK 正文被结构门误伤（未回退）：${boundary}`);
        assert.ok(!actual.includes('\uFFFD'), `输出含替换字符 U+FFFD（真 GBK 未回退）：${boundary}`);
      });

      await t.test('S4-7 守护 floor：纯 ASCII + 单字节损坏 → 不触发 gb18030 回退（其余内容完好）', async () => {
        const actual = await page.evaluate((bytes) => window.__doc2md.decodeText(new Uint8Array(bytes)), s4AsciiOneByteDamage());
        assert.equal(actual, S4_7_EXPECTED, '单字节损坏被整篇重解（0xB0 在 gb18030 下会与后继组成 2 字节序列）');
      });

      await t.test('S4-8 守卫（重建 t12-C1）：纯 GBK 长文 80,000 B → 仍采纳 gb18030（含「中文测试」、无 U+FFFD）', async () => {
        const actual = await page.evaluate((bytes) => window.__doc2md.decodeText(new Uint8Array(bytes)), s4C1GbkLong());
        const head = JSON.stringify(actual.slice(0, 24));
        assert.ok(actual.includes('中文测试'), `真 GBK 长文被 floor 误伤（未回退 gb18030）：${head}`);
        assert.ok(!actual.includes('\uFFFD'), `输出含替换字符 U+FFFD（真 GBK 长文未回退）：${head}`);
      });

      await t.test('S4-9 守卫（重建 t12-C2）：100,000 B ASCII + 200 B GBK 尾 → 仍采纳 gb18030（尾部中文正确、无 U+FFFD）', async () => {
        const actual = await page.evaluate((bytes) => window.__doc2md.decodeText(new Uint8Array(bytes)), s4C2AsciiGbkTail());
        const tail = JSON.stringify(actual.slice(-24));
        assert.ok(actual.includes('中文测试'), `ASCII 主体 + 小 GBK 尾被 floor 挡掉（未回退）：${tail}`);
        assert.ok(!actual.includes('\uFFFD'), `输出含替换字符 U+FFFD（GBK 尾未回退）：${tail}`);
      });

      await t.test('S4-10 守卫（重建 t12-C8）：S4-5 型 10,796 B + 2 处截断 → 保持 UTF-8（含「你好世界」、无「浣犲ソ」）', async () => {
        const actual = await page.evaluate((bytes) => window.__doc2md.decodeText(new Uint8Array(bytes)), s4C8Damaged());
        const around = JSON.stringify(actual.slice(2030, 2060));
        assert.ok(actual.includes('你好世界'), `少量损坏被整篇判为 gb18030（结构判据门未生效）：${around}`);
        assert.ok(!actual.includes('浣犲ソ'), `输出含 gb18030 mojibake 签名「浣犲ソ」（应保持 UTF-8）：${around}`);
        const fffd = countFffdChars(actual);
        assert.ok(fffd <= 4, `U+FFFD 计数超预期（${fffd} > 4；仅 2 处截断）：${around}`);
      });

      await t.test('S4-11 缺陷（重建 t12-C4）：ASCII + 2×0xB0 → 保持 UTF-8（floor 不得放行整篇重解）', async () => {
        const actual = await page.evaluate((bytes) => window.__doc2md.decodeText(new Uint8Array(bytes)), s4AsciiTwoBadBytes(0xb0));
        const fffd = countFffdChars(actual);
        assert.equal(fffd, 2, `ASCII + 2 坏字节被整篇重解（U+FFFD=${fffd} ≠ 2：gb18030 侧把 0xB0+后继解成合法字）`);
        assert.ok(!/[\u4e00-\u9fff]/.test(actual), '输出凭空出现汉字（ASCII 输入被 gb18030 改写）');
      });

      await t.test('S4-12 缺陷（重建 t12-C10）：短 UTF-8 中文 + 2×0xB0（40 B）→ 保持 UTF-8（不得变「浣犲ソ涓栫晫」）', async () => {
        const actual = await page.evaluate((bytes) => window.__doc2md.decodeText(new Uint8Array(bytes)), s4ShortUtf8TwoBadBytes());
        const shown = JSON.stringify(actual);
        assert.ok(actual.includes('你好世界'), `短 UTF-8 中文被整篇改写（可读子串丢失）：${shown}`);
        assert.ok(!actual.includes('浣犲ソ'), `输出含 gb18030 mojibake 签名「浣犲ソ涓栫晫」：${shown}`);
      });

      await t.test('S4-13 缺陷（重建 t12-C13）：ASCII + 2×0x80 → 保持 UTF-8（0x80 不得被解成「€」）', async () => {
        const actual = await page.evaluate((bytes) => window.__doc2md.decodeText(new Uint8Array(bytes)), s4AsciiTwoBadBytes(0x80));
        const fffd = countFffdChars(actual);
        assert.equal(fffd, 2, `ASCII + 2×0x80 被整篇重解（U+FFFD=${fffd} ≠ 2：gb18030 侧把 0x80 解成 U+20AC）`);
        assert.ok(!actual.includes('\u20AC'), '输出含「€」（ASCII 输入被 gb18030 改写）');
      });

      await t.test('S4-14 边界登记：2 字节单汉字 GBK → floor=3 下**不再回退**（已知边界，锁行为防漂移）', async () => {
        const actual = await page.evaluate((bytes) => window.__doc2md.decodeText(new Uint8Array(bytes)), S4_E1_SINGLE_GBK);
        assert.ok(!actual.includes('中'), `2 字节单汉字 GBK 被回退（边界行为变更——登记口径见 CONTRACT §2 组 S S4-14）：${JSON.stringify(actual)}`);
        assert.equal(countFffdChars(actual), 2, `输出非「2 个 U+FFFD」（实测 ${JSON.stringify(actual)}）`);
      });

      // U2 闭环（2026-09-15，设计约定）：把「三套阈值 × 17 例」矩阵里**尚无断言覆盖**的
      //   E2（双汉字 GBK 4 B）/ E3（三汉字 GBK 6 B）补成守卫 —— 二者是候选⑤（fffd>=5）的
      //   另两个破例点（fffd=4 < 5）。补上后矩阵每一例都能从仓库断言复算，Linux 侧无需依赖未入库脚本。
      await t.test('S4-15 守卫（重建 E2）：双汉字 GBK 4 B → 仍回退 gb18030（含「中文」、无 U+FFFD）', async () => {
        const actual = await page.evaluate((bytes) => window.__doc2md.decodeText(new Uint8Array(bytes)), s4GbkFill(4));
        const shown = JSON.stringify(actual);
        assert.ok(actual.includes('中文'), `极短真 GBK（4 B）被 floor 误伤（未回退）：${shown}`);
        assert.ok(!actual.includes('\uFFFD'), `输出含替换字符 U+FFFD（极短真 GBK 未回退）：${shown}`);
      });

      await t.test('S4-16 守卫（重建 E3）：三汉字 GBK 6 B → 仍回退 gb18030（含「中文测」、无 U+FFFD）', async () => {
        const actual = await page.evaluate((bytes) => window.__doc2md.decodeText(new Uint8Array(bytes)), s4GbkFill(6));
        const shown = JSON.stringify(actual);
        assert.ok(actual.includes('中文测'), `极短真 GBK（6 B）被 floor 误伤（未回退）：${shown}`);
        assert.ok(!actual.includes('\uFFFD'), `输出含替换字符 U+FFFD（极短真 GBK 未回退）：${shown}`);
      });
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 S — 格式规范符合性 S5：OOXML 双删除线 w:dstrike（规范清单 S5；2026-09-11 契约先红）
// 规范依据：OOXML `w:dstrike`（double strike-through）与 `w:strike` 同属删除语义；ST_OnOff 开关
//   （省略/true/1/on = 生效，false/0/off = 关闭）。GFM 无「双」区分 → 与 S2 同口径输出 `~~内层~~`。
// 上游缺陷：mammoth 只读 `w:strike`（源码实证 `element.first("w:strike")`）→ `w:dstrike` 静默丢语义。
// 口径（用户 2026-09-11 拍板）：docx 预处理把自闭合 `w:dstrike`（无 w:val 或 w:val 非 false/0/off）
//   归一为 `w:strike`；`w:val="false"/"0"/"off"` 的 dstrike 语义 = 关闭，必须原样保留（不得产出 `~~`）；
//   原始字节不含 `w:dstrike` 时不得做任何额外解包/改写（快路径）。
// 断言：
//   S5-1 端到端：页内 fflate 造含自闭合 `<w:dstrike/>` 的最小 docx → convert → 含 `~~dstrike~~`；
//     普通段 `plain` 保留且不被误标
//   S5-2 负对照：`<w:dstrike w:val="false|0|off"/>` → 文本保留且全程不产出 `~~`
//   S5-3 混合：同文档 `w:strike`（单）与 `w:dstrike`（双）各自产出 `~~`，普通段不误标
// 样例：**无新增入库样例**——页内 fflate 现造最小包（[Content_Types].xml + _rels/.rels +
//   word/document.xml），与 S2-5/S3 同款手法。
// ---------------------------------------------------------------------------
const S5_W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
function s5Run(rpr, text) {
  return `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`;
}
function s5Document(paragraphs) {
  const body = paragraphs.map((runs) => `<w:p>${runs.join('')}</w:p>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${S5_W_NS}><w:body>${body}</w:body></w:document>`;
}
test('契约组 S：S5 OOXML 双删除线 w:dstrike 归一（→ ~~；w:val false/0/off 不误标）—— 契约先红', async (t) => {
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message); // 基建缺失——如实红，非契约断言失败（见 CONTRACT.md §5）
      return;
    }
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      // 页内 fflate 现造最小 docx（与 S2-5 同款夹具；CT/RELS 必须在页面函数内自带——evaluate 无闭包）
      const convertDocx = (docXml) =>
        page.evaluate((doc) => {
          const F = window.fflate;
          const CT =
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>';
          const RELS =
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>';
          const zip = F.zipSync({
            '[Content_Types].xml': F.strToU8(CT),
            '_rels/.rels': F.strToU8(RELS),
            'word/document.xml': F.strToU8(doc),
          });
          return window.__doc2md
            .convert(new File([zip], 's5.docx'))
            .then((res) => ({ error: res.error || null, markdown: res.markdown || '' }));
        }, docXml);

      await t.test('S5-1 自闭合 w:dstrike → ~~dstrike~~，普通段不误标', async () => {
        const res = await convertDocx(s5Document([[s5Run('<w:dstrike/>', 'dstrike')], [s5Run('', 'plain')]]));
        assert.equal(res.error, null, `convert 返回错误：${res.error}`);
        assert.ok(res.markdown.includes('~~dstrike~~'), `双删除线未归一（静默丢语义）：${JSON.stringify(res.markdown)}`);
        assert.ok(res.markdown.includes('plain'), `普通段落丢失：${JSON.stringify(res.markdown)}`);
        assert.ok(!res.markdown.includes('~~plain~~'), `普通段被误标删除线：${JSON.stringify(res.markdown)}`);
      });

      await t.test('S5-2 负对照 w:val=false/0/off → 不产出 ~~（语义为关闭）', async () => {
        const res = await convertDocx(
          s5Document([
            [s5Run('<w:dstrike w:val="false"/>', 'nostrike-false')],
            [s5Run('<w:dstrike w:val="0"/>', 'nostrike-zero')],
            [s5Run('<w:dstrike w:val="off"/>', 'nostrike-off')],
          ])
        );
        assert.equal(res.error, null, `convert 返回错误：${res.error}`);
        assert.ok(
          res.markdown.includes('nostrike-false') &&
            res.markdown.includes('nostrike-zero') &&
            res.markdown.includes('nostrike-off'),
          `文本丢失：${JSON.stringify(res.markdown)}`
        );
        assert.ok(!res.markdown.includes('~~'), `w:val 关闭值被误标删除线：${JSON.stringify(res.markdown)}`);
      });

      await t.test('S5-3 混合：w:strike 与 w:dstrike 各自产出 ~~，普通段不误标', async () => {
        const res = await convertDocx(
          s5Document([[s5Run('<w:strike/>', 'single')], [s5Run('<w:dstrike/>', 'double')], [s5Run('', 'plain')]])
        );
        assert.equal(res.error, null, `convert 返回错误：${res.error}`);
        assert.ok(res.markdown.includes('~~single~~'), `单删除线回归：${JSON.stringify(res.markdown)}`);
        assert.ok(res.markdown.includes('~~double~~'), `双删除线未归一：${JSON.stringify(res.markdown)}`);
        assert.ok(!res.markdown.includes('~~plain~~'), `普通段被误标删除线：${JSON.stringify(res.markdown)}`);
      });
      await t.test('S5-4 同前缀混排：自闭合在前 + 配对在后（同段）→ 两处都归一', async () => {
        const res = await convertDocx(
          s5Document([[s5Run('<w:dstrike/>', 'self'), s5Run('', ' - '), s5Run('<w:dstrike>x</w:dstrike>', 'pair')]])
        );
        assert.equal(res.error, null, `convert 返回错误：${res.error}`);
        assert.ok(res.markdown.includes('~~self~~'), `自闭合形态未归一：${JSON.stringify(res.markdown)}`);
        assert.ok(res.markdown.includes('~~pair~~'), `配对形态被前一个自闭合标签吞掉（静默漏改）：${JSON.stringify(res.markdown)}`);
      });

      await t.test('S5-5 属性值含 > 的自闭合 dstrike（合法 XML）→ 仍归一为 w:strike', async () => {
        const res = await convertDocx(s5Document([[s5Run('<w:dstrike w:x="a>b"/>', 'gt')]]));
        assert.equal(res.error, null, `convert 返回错误：${res.error}`);
        assert.ok(res.markdown.includes('~~gt~~'), `属性值含 > 时静默漏改（正则在引号内提前截断）：${JSON.stringify(res.markdown)}`);
      });
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 S — S1 表格列数对齐（格式规范符合性清单 S1；2026-09-18「纯加断言」A4.5）
// 口径（既有拍板，见 HANDOFF §3 A4.5）：**一律按最大列宽对齐** —— 表格列数 = 各行最大单元格数，
//   短行**补空单元格**到同宽；**不是**截断到最窄行（GFM 表格要求各行同列数，否则渲染错位）。
// 断言：
//   S1-1 XLSX 表头 3 列 + 数据行仅 1 列 → 数据行补空到 3 列
//   S1-2 XLSX 最宽行在中间（2/4/1）→ 全表（含分隔行）均为 4 列
//   S1-3 HTML 不等长行（1 列 + 2 列）→ 同样按最大列宽补齐
//   S1-4 负对照「不截断」：最宽行第 4 列的内容必须仍在产物里
// 说明：纯加断言、不改代码不改行为；XLSX 用例页内用 fflate 现造最小包（不入库新样例）。
// ---------------------------------------------------------------------------
test('契约组 S：S1 表格列数对齐（最大列宽补齐；纯加断言 A4.5）', async (t) => {
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message);
      return;
    }
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      const convertXlsx = (sheetRows) => {
        const parts = minimalXlsx(sheetRows);
        return page.evaluate((p) => {
          const F = window.fflate;
          const zip = F.zipSync({
            '[Content_Types].xml': F.strToU8(p.ct),
            '_rels/.rels': F.strToU8(p.rels),
            'xl/workbook.xml': F.strToU8(p.wb),
            'xl/_rels/workbook.xml.rels': F.strToU8(p.wbRels),
            'xl/worksheets/sheet1.xml': F.strToU8(p.sheet),
          });
          return window.__doc2md
            .convert(new File([zip], 's1.xlsx'))
            .then((res) => (res.error ? 'ERROR:' + res.error : res.markdown));
        }, parts);
      };
      // 列数 = `| a | b |` 拆出的段数 − 2（首尾各一个空段）
      const cols = (line) => line.split('|').length - 2;
      const tableLines = (md) => md.split('\n').filter((l) => l.trim().startsWith('|'));

      await t.test('S1-1 XLSX 表头 3 列 + 数据行 1 列 → 短行补空到 3 列', async () => {
        const md = await convertXlsx(
          xlsxRow(1, [['A1', 'H1'], ['B1', 'H2'], ['C1', 'H3']]) + xlsxRow(2, [['A2', 'A2']])
        );
        const row2 = tableLines(md).find((l) => l.includes('A2'));
        assert.ok(row2, `未找到 A2 数据行：${JSON.stringify(md)}`);
        assert.equal(cols(row2), 3, `短行未按最大列宽补齐：${JSON.stringify(row2)}`);
      });

      await t.test('S1-2 XLSX 最宽行在中间（2/4/1）→ 全表含分隔行均为 4 列', async () => {
        const md = await convertXlsx(
          xlsxRow(1, [['A1', 'a'], ['B1', 'b']]) +
            xlsxRow(2, [['A2', 'a2'], ['B2', 'b2'], ['C2', 'c2'], ['D2', 'WIDEST-D4']]) +
            xlsxRow(3, [['A3', 'a3']])
        );
        const rows = tableLines(md);
        assert.ok(rows.length >= 4, `表格行数不足（应含表头+分隔+2 数据行）：${JSON.stringify(md)}`);
        for (const l of rows) assert.equal(cols(l), 4, `未按最大列宽对齐到 4 列：${JSON.stringify(l)}`);
      });

      await t.test('S1-3 HTML 不等长行（1 列 + 2 列）→ 按最大列宽补齐', async () => {
        const md = await page.evaluate(() =>
          window.__doc2md.htmlToMarkdown(
            '<table><tr><td>only</td></tr><tr><td>x</td><td>y</td></tr></table>',
            { warnings: [] }
          )
        );
        const rows = tableLines(md);
        assert.ok(rows.length >= 2, `未产出表格：${JSON.stringify(md)}`);
        for (const l of rows) assert.equal(cols(l), 2, `HTML 不等长行未补齐到 2 列：${JSON.stringify(l)}`);
      });

      await t.test('S1-4 负对照：不截断——最宽行第 4 列内容必须仍在产物里', async () => {
        const md = await convertXlsx(
          xlsxRow(1, [['A1', 'a'], ['B1', 'b']]) +
            xlsxRow(2, [['A2', 'a2'], ['B2', 'b2'], ['C2', 'c2'], ['D2', 'WIDEST-D4']]) +
            xlsxRow(3, [['A3', 'a3']])
        );
        assert.ok(
          md.includes('WIDEST-D4'),
          `最宽行的末列内容丢失（实现可能在截断而不是补齐）：${JSON.stringify(md)}`
        );
      });
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 U：v0.1.4 PDF 缺陷批（A1 翻转 Tm 行序 / A2 缺 TL(36) / A3 等宽代码围栏 / A4 叠印去重）
// 依据：2026-09-14 真机 7 篇 Chromium 打印 PDF 实测（输出侧：整篇行序反向、代码清单无围栏、页脚三倍）
//   + node 侧 pdfjs-dist 算子级取证（真实 PDF 的 setTextMatrix 一律 d = −1、阅读顺序对应 cy **递增**；
//   既有 sample-spacing.pdf 为 d = +1、cy 递减）——样例登记见 tests/CONTRACT.md §3「v0.1.4 缺陷批样例」。
// 断言口径（§J.2 先红断言设计）：
//   A1 用位置比较（indexOf 大小，不用「含不含」）；A2 用**行切分**判定（不靠 indexOf）；
//   A3 判两件事（出现围栏 + `#` 注释不得出现在围栏外的行首）；A4 判计数 === 1。
// 宽严说明：U3 不绑定实现路径（不规定围栏语言标注、是否合并相邻代码行），只锁用户可见结果；
//   U4 只锁「同位置同文本去重后恰 1 次」；U6 是**守护断言**（撇号/双引号算子文字不丢失——pdf.js 已在
//   求值阶段分解 46/47，防后续误把「粘连」当「文字丢失」修）。
// 契约先红（当前实现态）：U1 整段倒序、U2 三行压成一行且粘连、U3 无围栏且注释裸露、U5 同样倒序、
//   U4 计数 3 红；U-0（字节锁）/U6（三 token 均在）/U7（比例字体正文不得出现围栏）现绿——
//   由全量跑守零回归（如实登记，不做「先红即全红」的假象）。
// ---------------------------------------------------------------------------
const U_SAMPLES = [
  'sample-flipped-tm.pdf',
  'sample-monospace-code.pdf',
  'sample-tl-leading.pdf',
  'sample-quote-ops.pdf',
  'sample-overprint.pdf',
  'sample-comment-subset.pdf',
  'sample-scale-td.pdf',
];

test('契约组 U：v0.1.4 PDF 缺陷批（翻转 Tm 行序 / TL 算子 / 等宽围栏 / 叠印去重）—— 契约先红', async (t) => {
  await t.test('U-0 七个样例存在且与 manifest 字节级一致（×7）', () => {
    for (const name of U_SAMPLES) {
      const p = nodePath.join(DATA, name);
      assert.ok(fs.existsSync(p), `${name} 缺失——请运行 npm run gen:samples`);
      const rec = readManifest().files[name];
      assert.ok(rec, `${name} 未登记于 manifest`);
      const buf = fs.readFileSync(p);
      assert.equal(buf.length, rec.bytes, `${name} 大小与 manifest 不一致（样例被改动）`);
      assert.equal(
        crypto.createHash('sha256').update(buf).digest('hex'),
        rec.sha256,
        `${name} SHA 与 manifest 不一致（样例被改动）`
      );
    }
  });

  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message); // 基建缺失——如实红，非契约断言失败（见 CONTRACT.md §5）
      return;
    }
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      /* 正文行（去分页注释/空行）——A2 的行切分判定依赖它 */
      const bodyLines = (md) => md.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '' && !l.startsWith('<!--'));
      const convert = async (name) => {
        const b64 = fs.readFileSync(nodePath.join(DATA, name)).toString('base64');
        const res = await page.evaluate(
          async (arg) => {
            const bytes = Uint8Array.from(atob(arg.b64), (ch) => ch.charCodeAt(0));
            return window.__doc2md.convert(new File([bytes], arg.name));
          },
          { b64, name }
        );
        assert.equal(res.error, undefined, `${name} convert 返回错误：${res.error}`);
        return res.markdown || '';
      };

      // U1（A1）：翻转 Tm（d = −1）下三行必须按阅读顺序 TOP → MIDDLE → BOTTOM
      await t.test('U1 翻转 Tm 行序：TOP-LINE-FIRST 在 BOTTOM-LINE-THIRD 之前（A1）', async () => {
        const md = await convert('sample-flipped-tm.pdf');
        const iTop = md.indexOf('TOP-LINE-FIRST');
        const iMid = md.indexOf('MIDDLE-LINE-SECOND');
        const iBot = md.indexOf('BOTTOM-LINE-THIRD');
        assert.ok(iTop >= 0 && iMid >= 0 && iBot >= 0, `三行令牌未全部出现：${JSON.stringify(bodyLines(md))}`);
        assert.ok(
          iTop < iMid && iMid < iBot,
          `翻转 Tm（1 0 0 -1）下行序反向（期望 TOP → MIDDLE → BOTTOM）：${JSON.stringify(bodyLines(md))}`
        );
      });

      // U2（A2）：TL(36) + T* 定位的三行必须各占一行（leading 恒 0 时压成一行且粘连）
      await t.test('U2 TL(36) 行距：TL-LINE-ONE/TWO/THREE 各占一行且顺序正确（A2）', async () => {
        const md = await convert('sample-tl-leading.pdf');
        const lines = bodyLines(md);
        const idx = ['TL-LINE-ONE', 'TL-LINE-TWO', 'TL-LINE-THREE'].map((tok) => lines.findIndex((l) => l.includes(tok)));
        assert.ok(idx.every((i) => i >= 0), `令牌缺失：${JSON.stringify(lines)}`);
        assert.equal(new Set(idx).size, 3, `三行未各占一行（TL 缺算子 → leading 恒 0 → 粘连成一行）：${JSON.stringify(lines)}`);
        assert.ok(idx[0] < idx[1] && idx[1] < idx[2], `行序错误（期望 ONE → TWO → THREE）：${JSON.stringify(lines)}`);
      });

      // U3（A3）：等宽代码行必须进围栏，且 `#` 注释不得出现在围栏外（否则渲染成 H1）
      await t.test('U3 等宽代码围栏：代码进围栏 + `#` 注释不裸露为正文（A3）', async () => {
        const md = await convert('sample-monospace-code.pdf');
        const parts = md.split(/^```.*$/m); // 奇偶交替：索引 1/3/5… = 围栏内
        const inside = parts.filter((_, i) => i % 2 === 1).join('\n');
        const outside = parts.filter((_, i) => i % 2 === 0).join('\n');
        assert.ok(parts.length >= 3, `未出现成对代码围栏（等宽代码清单无围栏）：${JSON.stringify(bodyLines(md))}`);
        assert.ok(
          inside.includes('import cv2') && inside.includes('gray = cv2.cvtColor'),
          `代码正文未落在围栏内：${JSON.stringify(bodyLines(md))}`
        );
        assert.ok(
          !/^[ \t]*#[ \t]*comment-should-not-be-h1/m.test(outside),
          `\`#\` 注释裸露在围栏外（Markdown 会渲染成一级标题）：${JSON.stringify(bodyLines(md))}`
        );
      });

      // U4（A4）：同一行内同位置三次绘制 → 去重后恰 1 次
      await t.test('U4 同位置叠印去重：OVERPRINT-TOKEN 计数 === 1（A4）', async () => {
        const md = await convert('sample-overprint.pdf');
        const n = md.split('OVERPRINT-TOKEN').length - 1;
        assert.equal(n, 1, `同位置重复绘制未去重：OVERPRINT-TOKEN 出现 ${n} 次（期望 1）：${JSON.stringify(bodyLines(md))}`);
      });

      // U5（A1 第二断言点）：等宽样例同为翻转 Tm —— 内容流顺序须保持（import cv2 最先）
      await t.test('U5 翻转 Tm 行序（等宽样例）：import cv2 出现在 gray = cvtColor 之前（A1）', async () => {
        const md = await convert('sample-monospace-code.pdf');
        const iImport = md.indexOf('import cv2');
        const iGray = md.indexOf('gray = cv2.cvtColor');
        assert.ok(iImport >= 0 && iGray >= 0, `代码行丢失：${JSON.stringify(bodyLines(md))}`);
        assert.ok(iImport < iGray, `翻转 Tm 下代码行序反向（期望 import cv2 最先）：${JSON.stringify(bodyLines(md))}`);
      });

      // U6（守护）：撇号 / 双引号算子（46/47）——pdf.js 已分解，文字不得丢失（防误修）
      await t.test('U6 撇号/双引号算子文字不丢失（46/47 守护）', async () => {
        const md = await convert('sample-quote-ops.pdf');
        for (const tok of ['APOS-OP-LINE', 'DQUOTE-OP-LINE', 'PLAIN-TJ-CONTROL']) {
          assert.ok(md.includes(tok), `令牌 ${tok} 丢失（pdf.js 已把 ' / " 分解为 nextLine+showText，文字必须保留）：${JSON.stringify(bodyLines(md))}`);
        }
      });

      // U7（负对照）：比例字体（Helvetica）正文不得被误判为代码块——防「围栏判据过宽」回归
      await t.test('U7 负对照：sample.pdf（比例字体正文）输出不得出现代码围栏（A3 判据不得误伤）', async () => {
        const md = await convert('sample.pdf');
        assert.ok(
          !/^```/m.test(md),
          `比例字体正文被误判为代码块（围栏判据过宽）：${JSON.stringify(bodyLines(md).slice(0, 6))}`
        );
      });

      // U8（F1 回归守护；qa-dev 在 t6 独立验收中判 F1 不通过并要求补的合成回归）：
      // 等宽判据必须是**文档级**——第 1 页只有 `#`/数字注释（本页 letters = 0）时，按页统计会被
      // MONO_MIN_LETTERS 挡掉、注释裸露成 H1；文档级统计下第 2 页的字母应把该 fontId 判为等宽，两页同栏。
      await t.test('U8 文档级等宽判据：单页无字母的注释子集仍进围栏（F1 回归守护）', async () => {
        const md = await convert('sample-comment-subset.pdf');
        const parts = md.split(/^```.*$/m);
        const inside = parts.filter((_, i) => i % 2 === 1).join('\n');
        const outside = parts.filter((_, i) => i % 2 === 0).join('\n');
        assert.ok(
          inside.includes('# 1. 2. 3. 4. 5.'),
          `第 1 页无字母注释未进围栏（按页统计的旧缺陷复现）：${JSON.stringify(bodyLines(md))}`
        );
        assert.ok(inside.includes('import cv2'), `第 2 页代码行未进围栏：${JSON.stringify(bodyLines(md))}`);
        assert.ok(!/^[ \t]*#[ \t]*\d/m.test(outside), `注释裸露在围栏外（会渲染成 H1）：${JSON.stringify(bodyLines(md))}`);
      });

      /* U9（P1，2026-09-16）：Tm 缩放 ≪1 + 逐字 `TD` 推进（真机 WPS 形态）。
       * 判据 = **去空白后的顺序**（空格是否插入受字体度量影响，不作判据；顺序才是本缺陷的语义）。 */
      await t.test('U9 缩放感知：Tm 缩放 0.05 + 逐字 TD 推进（WPS 形态）→ 行内顺序不得交错', async () => {
        const md = await convert('sample-scale-td.pdf');
        const flat = md.replace(/\s+/g, '');
        assert.ok(
          flat.includes('ONETWO'),
          `行内顺序错乱（期望 ONETWO：同一视觉行的两个文本对象按书写顺序拼接）：${JSON.stringify(flat.slice(0, 40))}`
        );
        assert.ok(
          !flat.includes('OTNWEO'),
          `出现旧实现交错序 OTNWEO（文本空间位移未乘 Tm 缩放 ⇒ 逐字推进 280 而非 14）：${JSON.stringify(flat.slice(0, 40))}`
        );
        const i2 = flat.indexOf('SECONDLINE');
        const i3 = flat.indexOf('THIRDLINE');
        assert.ok(i2 > 0 && i3 > i2, `多行顺序错误（SECONDLINE@${i2} / THIRDLINE@${i3}）：${JSON.stringify(flat.slice(0, 80))}`);
      });

      /* U10（D 批，2026-09-17 设计约定）：**多页同构件样例** —— 照真机 WPS 9 页通知的结构特征合成
       * （逐页不同 `Tm` 缩放 0.05/0.045/0.03 + 逐字 `TD` 推进 + 每页首行两个文本对象 + 3 页）。
       * 判据 = 去空白后的**行内与跨页顺序** + 3 个页标记齐备。
       * 局限（如实登记）：合成件为 Helvetica ⇒ 不含中文。 */
      await t.test('U10 多页 + 逐页缩放：行内/跨页顺序不得交错，3 页页标记齐备', async () => {
        const md = await convert('sample-scale-multipage.pdf');
        const flat = md.replace(/\s+/g, '');
        const seq = ['NA', 'NB', 'PC', 'PD', 'QA', 'QB', 'QC', 'QD', 'RA', 'RB', 'RC', 'RD'];
        let prev = -1;
        for (const tok of seq) {
          const i = flat.indexOf(tok);
          assert.ok(
            i > prev,
            `顺序错误：${tok}@${i}（上一标记 @${prev}）—— 期望每页首行两对象按书写顺序拼接、页序递增：${JSON.stringify(flat.slice(0, 140))}`
          );
          prev = i;
        }
        for (const p of ['<!--page1/3-->', '<!--page2/3-->', '<!--page3/3-->']) {
          assert.ok(flat.includes(p), `缺页标记 ${p}：${JSON.stringify(flat.slice(0, 100))}`);
        }
      });
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 V：v0.1.4 批 3（B1 `BM*`/`GIF8*` 前缀误判 / B2 `%PDF` 文本误判 / B3 大写 `META` 漏检 /
//   C1 docx 图片 alt 取 `descr`）+ T3 两项（脏数字实体登记闭环 + WHATWG C1 映射表参数化）
// 依据（2026-09-14 三方对比 + 真机反馈复盘 → v0.1.4 批 3 范围；登记见 tests/CONTRACT.md §2/§3）：
//   B1 现象：纯文本以 `BM`/`GIF8` 开头 → 只看前缀即判 image（BMP/GIF）；
//   B2 现象：正文提到 `%PDF` → 前 1024 B 搜到即判 pdf（「正文提及」与「真 PDF」不分）；
//   B3 现象：`<META CHARSET="big5">`（大写标签/属性）→ `charsetLabels` 的 `indexOf('<meta')` 大小写敏感
//     → 漏检 charset → Big5 字节被 UTF-8/gb18030 误读（整段乱码、无报错的静默丢字）；
//   C1 现象：docx 图片 alt 只取 `docPr name`，Word「可选文字」（`descr`）被忽略。
// T3-1 = 脏数字实体登记闭环（三处过时登记更新 + V6 锁现状）· T3-2 = C1 映射表参数化断言（V5）。
// 断言口径（先红后绿；宽严见各条注释，不绑定实现路径）：
//   V1 负例判 text + 真 BMP/GIF 仍判 image（结构校验不得误杀真图）；
//   V2 提及 `%PDF` 判 text + 真 PDF / 截断到 `obj` 的 PDF 仍判 pdf；
//   V3 大写 META 的 Big5 HTML：解码中文可读 + 无 U+FFFD；
//   V4 docx 图片 alt = `descr` 优先、`descr` 空回落 `name`（去扩展名）；
//   V5 WHATWG 数字字符引用「C1 映射表」27 项（表驱动逐条）+ 未映射 5 项保留 C1 码位；
//   V6 脏数字实体锁现状（`&#0;`/`&#xD800;`/越界 → U+FFFD 符合规范；`&#x;` 缺失位数现状 = 字面回填 + 偏差注释）。
// 样例：7 个新增（gen-samples 生成 + manifest 字节锁）——3 个嗅探负例 + 2 个真格式正例 + 1 个 Big5 大写
//   META HTML + 1 个 docx alt 样例；其余输入页内现造（不入库）。
// 契约先红（当前实现态）：V1（前缀命中 → image）· V2（提及 `%PDF` → pdf）· V3（大写 META → 乱码）·
//   V4（alt 取 name 而非 descr）红；V0（样例字节锁）/V5（WHATWG C1 映射）/V6（数字字符引用归一）现绿
//   ——由全量跑守零回归（如实登记，不做「先红即全红」的假象）。
// ---------------------------------------------------------------------------
const V_SAMPLES = [
  'sample-bmw-text.txt',
  'sample-gif8-text.txt',
  'sample-pdf-mention.txt',
  'sample.bmp',
  'sample.gif',
  'sample-big5-upper-meta.html',
  'sample-image-alt.docx',
];
const V_BIG5_TEXT = '中文測試：DOC2MD-BIG5-UPPER-2026';
/* WHATWG HTML「数字字符引用结束状态」C1 映射表（0x80–0x9F 区间；未列出的 0x81/8D/8F/90/9D = 保留原码位） */
const V_C1_MAP = [
  [0x80, 0x20ac], [0x82, 0x201a], [0x83, 0x0192], [0x84, 0x201e], [0x85, 0x2026], [0x86, 0x2020],
  [0x87, 0x2021], [0x88, 0x02c6], [0x89, 0x2030], [0x8a, 0x0160], [0x8b, 0x2039], [0x8c, 0x0152],
  [0x8e, 0x017d], [0x91, 0x2018], [0x92, 0x2019], [0x93, 0x201c], [0x94, 0x201d], [0x95, 0x2022],
  [0x96, 0x2013], [0x97, 0x2014], [0x98, 0x02dc], [0x99, 0x2122], [0x9a, 0x0161], [0x9b, 0x203a],
  [0x9c, 0x0153], [0x9e, 0x017e], [0x9f, 0x0178],
];
const V_C1_KEEP = [0x81, 0x8d, 0x8f, 0x90, 0x9d];
const vHex = (cp) => 'U+' + cp.toString(16).toUpperCase().padStart(4, '0');

test('契约组 V：v0.1.4 批 3（BM*/GIF8* 前缀误判 / %PDF 文本误判 / 大写 META 漏检 / docx alt 取 descr）—— 契约先红', async (t) => {
  await t.test('V0 七个新增样例存在且与 manifest 字节级一致（×7）', () => {
    for (const name of V_SAMPLES) {
      const p = nodePath.join(DATA, name);
      assert.ok(fs.existsSync(p), `${name} 缺失——请运行 npm run gen:samples`);
      const rec = readManifest().files[name];
      assert.ok(rec, `${name} 未登记于 manifest`);
      const buf = fs.readFileSync(p);
      assert.equal(buf.length, rec.bytes, `${name} 大小与 manifest 不一致（样例被改动）`);
      assert.equal(
        crypto.createHash('sha256').update(buf).digest('hex'),
        rec.sha256,
        `${name} SHA 与 manifest 不一致（样例被改动）`
      );
    }
  });

  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message); // 基建缺失——如实红，非契约断言失败（见 CONTRACT.md §5）
      return;
    }
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      const sampleBytes = (name) => Array.from(fs.readFileSync(nodePath.join(DATA, name)));
      const sniffBytes = (bytes) => page.evaluate((b) => window.__doc2md.sniff(new Uint8Array(b)), bytes);
      const sniffOf = (name) => sniffBytes(sampleBytes(name));

      // V1（B1）：`BM`/`GIF8*` 前缀的纯文本不得判成图片；真 BMP/GIF 仍判 image（结构校验不得误杀真图）
      const gif = sampleBytes('sample.gif');
      const header = gif.slice(0, 19); // 含 2 色全局色表
      const frame = gif.slice(19, -1);
      const trailer = 0x3b;
      await t.test('V1-1 负例：`BM` / `GIF89a` 前缀的纯文本 → type=text（B1 前缀误判）', async () => {
        for (const name of ['sample-bmw-text.txt', 'sample-gif8-text.txt']) {
          const res = await sniffOf(name);
          assert.deepEqual(res, { type: 'text' }, `${name} 被判为 ${JSON.stringify(res)}——只看前缀即判图（缺结构校验）`);
        }
        for (const text of ['GIF89a plain text;', 'GIF87a 格式说明;\r\n']) {
          assert.deepEqual(await sniffBytes([...new TextEncoder().encode(text)]), { type: 'text' });
        }
        const broken = {
          '只有文件头和色表': [...header, trailer],
          '全局色表越界': gif.with(10, 0x87),
          '画布宽为零': gif.with(6, 0),
          '帧高为零': gif.with(26, 0),
          '局部色表越界': gif.with(28, 0x87),
          '错误的 LZW 码长': gif.with(29, 9),
          '图像数据为空': [...gif.slice(0, 30), 0, trailer],
          '数据长度吞掉终止符和 trailer': gif.with(30, 4),
          '缺少子块终止符': [...gif.slice(0, -2), trailer],
          '缺少 trailer': gif.slice(0, -1),
          '注释内的分号': [...gif.slice(0, -1), 0x21, 0xfe, 1, trailer, 0],
          '扩展块内的帧': [...header, 0x21, 0xfe, frame.length, ...frame, 0, trailer],
          '第二帧截断': [...header, ...frame, ...frame.slice(0, 9), trailer],
          '色表内的分号': [...header.slice(0, -1), trailer, 1],
          '截断图像，数据内的分号': [...gif.slice(0, 31), trailer, 1],
        };
        for (const [label, bytes] of Object.entries(broken)) {
          assert.notEqual((await sniffBytes(bytes)).type, 'image', label);
        }
      });
      await t.test('V1-2 正例守护：真 1×1 BMP / GIF89a（文件头自洽）→ type=image（结构校验不得误杀真图）', async () => {
        assert.deepEqual(await sniffOf('sample.bmp'), { type: 'image', detail: 'bmp' }, '真 BMP 被结构校验误杀');
        assert.deepEqual(await sniffOf('sample.gif'), { type: 'image', detail: 'gif' }, '真 GIF 被结构校验误杀');
        const local = [...header.slice(0, 13).with(10, 0), ...frame.slice(0, 10).with(9, 0x80),
          ...header.slice(13), ...frame.slice(10), trailer];
        // 注释跨越 64 KiB 取样边界，内容含大量分号。两帧之间插入图形控制扩展。
        const comment = [0x21, 0xfe];
        for (let i = 0; i < 256; i++) comment.push(255, ...Array(255).fill(trailer));
        const animated = [...header, ...comment, 0, ...frame, 0x21, 0xf9, 4, 0, 1, 0, 0, 0, ...frame, trailer];
        const complete = {
          '混合填充': [...gif, 0, 9, 32, 13, 10],
          'GIF87a': gif.with(4, 0x37),
          '局部色表': local,
          '多帧和长注释': animated,
          '含分号的尾随文本': [...gif, ...new TextEncoder().encode('after;end')],
          '注释和二进制尾缀': [...header, 0x21, 0xfe, 1, trailer, 0, ...frame, trailer, 1],
          '色表和尾缀均含分号': [...gif.with(13, trailer), trailer, 1],
          '分号结尾的尾缀': [...gif, 0, 65, trailer],
        };
        for (const [label, bytes] of Object.entries(complete)) {
          assert.deepEqual(await sniffBytes(bytes), { type: 'image', detail: 'gif' }, label);
        }
      });

      // V2（B2）：正文提及 `%PDF` 判 text；真 PDF（含对象结构）/ 截断到 `obj` 的 PDF 仍判 pdf
      await t.test('V2-1 负例：正文提到 `%PDF-1.4` 的纯文本 → type=text（B2 文本误判）', async () => {
        const res = await sniffOf('sample-pdf-mention.txt');
        assert.deepEqual(res, { type: 'text' }, `正文提及 %PDF 被判为 ${JSON.stringify(res)}——「搜到 %PDF 即判 pdf」`);
      });
      await t.test('V2-2 正例守护：真 PDF + 截断到 `obj`（无 xref/%%EOF）的 PDF → type=pdf', async () => {
        assert.deepEqual(await sniffOf('sample.pdf'), { type: 'pdf' }, '真 PDF 未判 pdf');
        // 页内现造：`%PDF-\d.\d` 版本形态 + 首个对象（无 xref/%%EOF）——截断 PDF 不得判 text
        const truncated = [...new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')];
        const res = await page.evaluate((b) => window.__doc2md.sniff(new Uint8Array(b)), truncated);
        assert.deepEqual(res, { type: 'pdf' }, `截断 PDF（含 obj、无 %%EOF）被判为 ${JSON.stringify(res)}`);
      });

      // V3（B3）：大写 `<META CHARSET="big5">` 的 Big5 HTML —— 解码中文可读、无 U+FFFD（不得静默丢字）
      await t.test('V3 大写 META（`<META CHARSET="big5">`）Big5 HTML：解码中文可读且无 U+FFFD（B3）', async () => {
        const bytes = sampleBytes('sample-big5-upper-meta.html');
        const dt = await page.evaluate((b) => window.__doc2md.decodeText(new Uint8Array(b)), bytes);
        assert.ok(
          dt.includes(V_BIG5_TEXT),
          `decodeText 未含「${V_BIG5_TEXT}」（大写 <META> 漏检 charset → Big5 字节被 UTF-8/gb18030 误读）：${JSON.stringify(dt.slice(60, 140))}`
        );
        assert.ok(!dt.includes('\uFFFD'), `decodeText 含替换字符 U+FFFD（静默丢字）：${JSON.stringify(dt.slice(60, 140))}`);
        const res = await page.evaluate(
          (b) => window.__doc2md.convert(new File([new Uint8Array(b)], 'sample-big5-upper-meta.html')),
          bytes
        );
        assert.equal(res.error, undefined, `convert 返回错误：${res.error}`);
        assert.equal(res.meta.type, 'text', `类型应为 text：${res.meta.type}`);
        assert.ok(
          (res.markdown || '').includes(V_BIG5_TEXT),
          `markdown 未含「${V_BIG5_TEXT}」：${JSON.stringify((res.markdown || '').slice(60, 140))}`
        );
      });

      // V4（C1）：docx 图片 alt = `descr` 优先、`descr` 空回落 `name`（去扩展名）
      await t.test('V4 docx 图片 alt：`descr` 优先、`descr` 空回落 `name`（C1）', async () => {
        const b64 = fs.readFileSync(nodePath.join(DATA, 'sample-image-alt.docx')).toString('base64');
        const res = await page.evaluate(
          async (arg) => {
            const bytes = Uint8Array.from(atob(arg.b64), (ch) => ch.charCodeAt(0));
            return window.__doc2md.convert(new File([bytes], 'sample-image-alt.docx'));
          },
          { b64 }
        );
        assert.equal(res.error, undefined, `convert 返回错误：${res.error}`);
        const refs = [...(res.markdown || '').matchAll(/!\[([^\]]*)\]\(([^)]+)\)/g)].map((m) => ({ alt: m[1], src: m[2] }));
        assert.deepEqual(
          refs,
          [
            { alt: 'ALT-FROM-DESCR-2026', src: 'assets/sample-image-alt-1.png' },
            { alt: 'fallback-name', src: 'assets/sample-image-alt-2.png' },
          ],
          `图片 alt 取值不符（期望 descr 优先 / 空 descr 回落 name 去扩展名）：${JSON.stringify(refs)}`
        );
      });

      // V5（T3-2）：WHATWG 数字字符引用「C1 映射表」——27 项映射 + 5 项保留码位（表驱动逐条）
      await t.test('V5-1 C1 映射表 27 项：`&#<0x80–0x9F 已映射码点>;` → 规范映射字符', async () => {
        const seen = [];
        for (const [cp, mapped] of V_C1_MAP) {
          const md = await page.evaluate((html) => window.__doc2md.htmlToMarkdown(html, { warnings: [] }), `<p>&#${cp};</p>`);
          seen.push(`${vHex(cp)}→${JSON.stringify(md)}`);
          assert.equal(
            md,
            String.fromCodePoint(mapped),
            `数字字符引用 &#${cp}; 未按 WHATWG C1 映射为 ${vHex(mapped)}（逐条：${seen.join(' ')}）`
          );
        }
      });
      await t.test('V5-2 未映射 5 项（0x81/8D/8F/90/9D）：保留对应 C1 码位（不得吞字/替换）', async () => {
        const seen = [];
        for (const cp of V_C1_KEEP) {
          const md = await page.evaluate((html) => window.__doc2md.htmlToMarkdown(html, { warnings: [] }), `<p>&#${cp};</p>`);
          seen.push(`${vHex(cp)}→${JSON.stringify(md)}`);
          assert.equal(
            md,
            String.fromCodePoint(cp),
            `数字字符引用 &#${cp}; 应保留 C1 码位 ${vHex(cp)}（逐条：${seen.join(' ')}）`
          );
        }
      });

      // V6（T3-1）：脏数字实体锁现状 —— 数字为 0 / 孤立代理 / 越界 → U+FFFD（规范）；`&#x;` 缺失位数现状锁
      await t.test('V6-1 数字为 0 / 孤立代理 / 越界（>U+10FFFF）→ U+FFFD（WHATWG 数字字符引用结束状态）', async () => {
        for (const [ref, why] of [['&#0;', '数字 0'], ['&#xD800;', '孤立代理'], ['&#x110000;', '超出 U+10FFFF']]) {
          const md = await page.evaluate((html) => window.__doc2md.htmlToMarkdown(html, { warnings: [] }), `<p>A${ref}B</p>`);
          assert.equal(md, 'A\uFFFDB', `${ref}（${why}）未按规范归一为 U+FFFD（实际 ${JSON.stringify(md)}）`);
        }
      });
      // V6-2（2026-09-14 captain 实跑后改口径）：**现状锁**——按实测值断言（按规范值写会永久红、卡死门禁）。
      // 规范（WHATWG HTML「输入流预处理」）：U+0000 应被替换为 U+FFFD；**实测当前实现丢弃 U+0000**
      // （`A` + U+0000 + `B` → `AB`）= 已登记规范偏差（**low**），待拍板修复，**本批不修**（批 3 范围不含该行为）。
      await t.test('V6-2 输入流 U+0000 现状锁：当前被丢弃（规范要求 U+FFFD——偏差登记 low）', async () => {
        const md = await page.evaluate(() => window.__doc2md.htmlToMarkdown('<p>A\u0000B</p>', { warnings: [] }));
        assert.equal(
          md,
          'AB',
          `HTML 输入流 U+0000 现状应为「被丢弃」（实际 ${JSON.stringify(md)}）——若实现改为按 WHATWG 归一 U+FFFD，本断言须随口径拍板同步更新（改断言 = 改口径）`
        );
      });
      // V6-3（2026-09-14 captain 实跑后改口径）：**现状锁**——`&#x;`（缺失位数）实测输出 U+FFFD。
      // 规范（WHATWG HTML §13.2.5.81「十六进制字符引用起始状态」）：无位数 = absence-of-digits 解析错误 →
      //   原文回填 → 应为字面 `&#x;`；**实测 U+FFFD** = 已登记规范偏差（**low**），待拍板修复，**本批不修**。
      await t.test('V6-3 `&#x;`（缺失位数）现状锁：当前输出 U+FFFD（规范要求字面 `&#x;`——偏差登记 low）', async () => {
        const md = await page.evaluate(() => window.__doc2md.htmlToMarkdown('<p>A&#x;B</p>', { warnings: [] }));
        assert.equal(
          md,
          'A\uFFFDB',
          "`&#x;`（缺失位数）现状应为 U+FFFD（实际 " +
            JSON.stringify(md) +
            "）——若实现改为按 WHATWG §13.2.5.81 原文回填字面 `&#x;`，本断言须随口径拍板同步更新（改断言 = 改口径）"
        );
      });
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 W：OCR 输入质量（v0.1.6；2026-09-15 真机 4 张样张实测驱动 + 设计约定）
// 按多种图像方向和版式对照识别结果。
//   ① 大图预缩放：长边 > 1500px 的图先缩到长边 1500px（**只缩不放**）。
//      依据：12.6MP 真机照片实测 —— 原图 + PSM 6 探针 2/5 → 50%/35% 缩放 + PSM 3 **5/5**；
//      且耗时降 30–60%（6.7s → 4.1s）；更小的 25%（≈1024px）反而变差（12/16）→ 取 1434–2048 区间。
//   ② 显式设置 PSM 3（AUTO）：tesseract.js 的**隐式默认是 6（SINGLE_BLOCK，不做版面分析）**。
//      实测：PSM 6 在「图旁正文」与「90° 旋转页」两例上分别整段/整页崩；PSM 4 在旋转页只剩 4–7 字符；
//      PSM 3 在 4 张上从不最差，且是旋转页**唯一**可读的配置（旋转无需 OSD 词典资产）。
//   ③ 质量信号：低置信度（既有）+ **高拉丁占比**（新增）——仅在含足量中文时才判「疑似版面/方向问题」，
//      以免把纯英文图（如 sample.png = HELLO DOC2MD 2026）误报。
// 断言（W1/W2/W4 先红；W3/W5/W6 为防过度修正的守护）：
//   W1 行为级：worker 创建后须被**显式**设置 tessedit_pageseg_mode=3
//   W2 行为级：3000×2000 输入 → 交给 recognize 的图长边 ≤1500px 且宽高比保持
//   W3 守护：800×600 输入 → 不得放大（只缩不放）
//   W4 行为级：中文正文 + 高比例拉丁乱码 → warnings 须提示版面/方向
//   W5 守护：正常中文 + 高置信度 → 不得出现该提示
//   W6 守护：纯英文图 + 高置信度 → 不得出现该提示（防误报）
// ---------------------------------------------------------------------------
test('契约组 W：OCR 输入预缩放 + PSM 显式设置 + 质量信号（v0.1.6）—— 契约先红', async (t) => {
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message); // 基建缺失——如实红，非契约断言失败（见 CONTRACT.md §5）
      return;
    }
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });

      // 假 OCR worker 缝（与组 R R3 同法：getOcrWorker 在调用时读 window.Tesseract）——
      // 记录 ① setParameters 收到的参数 ② 每次 recognize 收到的**位图尺寸**（= 预缩放是否生效的直接证据）
      await page.evaluate(() => {
        window.__ocrProbe = { params: [], blobs: [], nextText: '', nextConf: 90 };
        window.Tesseract = {
          createWorker: async () => ({
            setParameters: async (p) => {
              window.__ocrProbe.params.push(p);
            },
            recognize: async (blob) => {
              const bmp = await createImageBitmap(blob);
              window.__ocrProbe.blobs.push({ w: bmp.width, h: bmp.height });
              if (bmp.close) bmp.close();
              return { data: { text: window.__ocrProbe.nextText, confidence: window.__ocrProbe.nextConf } };
            },
            terminate: async () => {},
          }),
        };
      });

      // 页内造图 → 走真实 convert()（嗅探 → imageConvert → 假 worker）
      const probeImage = (w, h, text, conf) =>
        page.evaluate(
          async (a) => {
            window.__ocrProbe.nextText = a.text;
            window.__ocrProbe.nextConf = a.conf;
            const cv = document.createElement('canvas');
            cv.width = a.w;
            cv.height = a.h;
            const ctx = cv.getContext('2d');
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, a.w, a.h);
            ctx.fillStyle = '#000';
            ctx.fillRect(4, 4, Math.min(40, a.w - 8), Math.min(40, a.h - 8));
            const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
            const res = await window.__doc2md.convert(new File([blob], 'probe.png', { type: 'image/png' }));
            return { markdown: res.markdown, warnings: res.meta.warnings, type: res.meta.type, error: res.error || null };
          },
          { w, h, text, conf }
        );

      const W_GARBAGE = /(版面|方向)/;

      await t.test('W1 行为级：OCR worker 须被显式设置 tessedit_pageseg_mode=3（不得依赖隐式默认 6）', async () => {
        await probeImage(800, 600, '中文测试', 90);
        const params = await page.evaluate(() => window.__ocrProbe.params);
        const psm = params.map((p) => p && p.tessedit_pageseg_mode).filter((v) => v !== undefined);
        assert.ok(
          psm.length > 0,
          `worker 未被设置任何参数（params=${JSON.stringify(params)}）——tesseract.js 隐式默认 PSM=6（SINGLE_BLOCK，不做版面分析）`
        );
        assert.ok(psm.includes('3') || psm.includes(3), `tessedit_pageseg_mode 应为 3（AUTO），实际 ${JSON.stringify(psm)}`);
      });

      await t.test('W2 行为级：大图（3000×2000）须先缩到长边 1500px 再交给 recognize', async () => {
        await probeImage(3000, 2000, '中文测试', 90);
        const blobs = await page.evaluate(() => window.__ocrProbe.blobs);
        const last = blobs[blobs.length - 1];
        const long = Math.max(last.w, last.h);
        assert.ok(long <= 1500, `交给 recognize 的图长边 ${long}px > 1500px（未预缩放）：${JSON.stringify(last)}`);
        const ratio = last.h ? last.w / last.h : 0;
        assert.ok(
          Math.abs(ratio - 1.5) <= 0.05,
          `缩放后宽高比应≈1.5（3000×2000 → 1500×1000），实际 ${ratio.toFixed(3)}：${JSON.stringify(last)}`
        );
      });

      await t.test('W3 守护：小图（800×600）不得放大（只缩不放）', async () => {
        await probeImage(800, 600, '中文测试', 90);
        const blobs = await page.evaluate(() => window.__ocrProbe.blobs);
        const last = blobs[blobs.length - 1];
        assert.deepEqual(last, { w: 800, h: 600 }, `小图不得被放大：${JSON.stringify(last)}`);
      });

      await t.test('W4 行为级：中文正文 + 高比例拉丁乱码 → warnings 须提示版面/方向', async () => {
        const cjk = '电容式传感器是将位移压力振动转换成电容量变化的传感器其最常用的形式是由两个平行电极组成';
        const junk = 'Sis BE = Faz id ERE a. iB er = Sis BE = Faz id ERE a. iB er';
        const res = await probeImage(1200, 900, `${cjk}\n${junk}`, 85);
        assert.ok(
          (res.warnings || []).some((w) => W_GARBAGE.test(String(w))),
          `未提示「版面/方向」（中文 ${cjk.length} 字 + 拉丁乱码 ${junk.length} 字符）：warnings=${JSON.stringify(res.warnings)}`
        );
      });

      await t.test('W5 守护：正常中文 + 高置信度 → 不得出现该提示', async () => {
        const res = await probeImage(1200, 900, '电容式传感器是将位移、压力、振动转换成电容量变化的传感器，其最常用的形式由两个平行电极组成。', 90);
        assert.ok(
          !(res.warnings || []).some((w) => W_GARBAGE.test(String(w))),
          `正常中文被误报：warnings=${JSON.stringify(res.warnings)}`
        );
      });

      await t.test('W6 守护：纯英文图（sample.png 形态）+ 高置信度 → 不得出现该提示（防误报）', async () => {
        const res = await probeImage(880, 180, 'HELLO DOC2MD 2026', 93);
        assert.ok(
          !(res.warnings || []).some((w) => W_GARBAGE.test(String(w))),
          `纯英文图被误报（拉丁占比必然高，但无中文 → 不得判版面问题）：warnings=${JSON.stringify(res.warnings)}`
        );
      });
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 X：OCR 方向重试（v0.1.7；2026-09-15 产品路径实测驱动 + 设计约定三条约束）
// 根因（实测）：tesseract 的 AUTO 版面分析**只认一个旋转方向** —— 同一张接近真实比例的页面夹具，
//   顺时针转 90° → CJK 118/123（可读）；逆时针转 90° → CJK 7（全篇乱码，conf 24）。
//   产品路径实测（真 chromium + 真 OCR）：对失败方向**再顺时针转 90°** → CJK 118（救回）。
// 口径（用户 2026-09-15 拍板）：
//   ① **只重试一次**（绝不进入重试循环）；② **取更优的**（按写死的打分，不许"后到的赢"）；
//   ③ **阈值写死**（不做成可调参数）；④ **触发 = 与 ocrWarnings 完全同一口径**（"提示即行动"）；
//   ⑤ **不加 OSD 词典资产**（用户明确否决 +10MB 方案）。
// 打分（写死，越大越好）：`conf - 100 × 拉丁占比`，拉丁占比分母 = CJK + 拉丁。
// 断言（X1/X3/X5 先红；X2/X4 为守护）：
//   X1 行为级：首次差（低置信度）→ 必须发生第二次 recognize，且最终 markdown = 第二次（更优）
//   X2 守护：首次好 → **恰好 1 次 recognize**（不许无条件重试——"成本只在坏例上"）
//   X3 行为级：重试的输入必须是**旋转过的**图（位图宽高互换）
//   X4 守护：两次都差 → 取分高者、不崩（仍返回 warnings）
//   X5 守护：首次"中文 + 高拉丁占比"（= 会提示版面/方向）也必须触发重试（提示即行动）
// ---------------------------------------------------------------------------
test('契约组 X：OCR 方向重试（质量差 → 顺时针 90° 重试一次，取更优）—— 契约先红', async (t) => {
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message); // 基建缺失——如实红，非契约断言失败（见 CONTRACT.md §5）
      return;
    }
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });

      // 假 worker 缝：按调用次序消费 __xQueue（每次一个 {text, conf}），并记录每次收到的位图尺寸
      await page.evaluate(() => {
        window.__xProbe = { blobs: [], calls: 0 };
        window.__xQueue = [];
        window.Tesseract = {
          createWorker: async () => ({
            setParameters: async () => {},
            recognize: async (blob) => {
              const bmp = await createImageBitmap(blob);
              window.__xProbe.blobs.push({ w: bmp.width, h: bmp.height });
              if (bmp.close) bmp.close();
              window.__xProbe.calls++;
              const r = window.__xQueue.shift() || { text: '', conf: 0 };
              return { data: { text: r.text, confidence: r.conf } };
            },
            terminate: async () => {},
          }),
        };
      });

      const runX = (w, h, queue) =>
        page.evaluate(
          async (a) => {
            window.__xQueue = a.queue;
            window.__xProbe.blobs = [];
            window.__xProbe.calls = 0;
            const cv = document.createElement('canvas');
            cv.width = a.w;
            cv.height = a.h;
            const ctx = cv.getContext('2d');
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, a.w, a.h);
            ctx.fillStyle = '#000';
            ctx.fillRect(4, 4, Math.min(40, a.w - 8), Math.min(40, a.h - 8));
            const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
            const res = await window.__doc2md.convert(new File([blob], 'x.png', { type: 'image/png' }));
            return {
              markdown: res.markdown,
              warnings: res.meta.warnings,
              error: res.error || null,
              calls: window.__xProbe.calls,
              blobs: window.__xProbe.blobs,
            };
          },
          { w, h, queue }
        );

      const GOOD = '电容式传感器位移特性实验一实验目的了解其结构';
      const JUNK = 'FS TUE RE UAT IE SLI EES SR FIR';
      const CJK_MIX = '电容式传感器是将位移压力振动转换成电容量变化的传感器其最常用的形式由平行电极组成';

      await t.test('X1 行为级：首次差（低置信度）→ 须重试一次，且最终取更优的那次', async () => {
        const res = await runX(1600, 1200, [
          { text: JUNK, conf: 22 },
          { text: GOOD, conf: 88 },
        ]);
        assert.equal(res.error, null, `转换不应报错：${JSON.stringify(res.error)}`);
        assert.equal(res.calls, 2, `首次结果差（conf 22）→ 必须重试一次（实际 recognize 次数 ${res.calls}）`);
        assert.equal(res.markdown, GOOD, `最终应取更优的那次（实际 ${JSON.stringify(res.markdown)}）`);
      });

      await t.test('X2 守护：首次好 → 恰好 1 次 recognize（成本只在坏例上）', async () => {
        const res = await runX(1600, 1200, [{ text: GOOD, conf: 88 }]);
        assert.equal(res.calls, 1, `首次结果好（conf 88）→ 不得重试（实际 recognize 次数 ${res.calls}）`);
        assert.equal(res.markdown, GOOD, `markdown 应为首次结果：${JSON.stringify(res.markdown)}`);
      });

      await t.test('X3 行为级：重试的输入必须是旋转过的图（位图宽高互换）', async () => {
        const res = await runX(1600, 1200, [
          { text: JUNK, conf: 22 },
          { text: GOOD, conf: 88 },
        ]);
        assert.equal(res.blobs.length, 2, `应有 2 次 recognize 的尺寸记录（实际 ${res.blobs.length}）`);
        const [a, b] = res.blobs;
        assert.ok(
          b.w === a.h && b.h === a.w,
          `重试输入应为第一次的 90° 旋转（宽高互换）：第一次 ${JSON.stringify(a)} vs 第二次 ${JSON.stringify(b)}`
        );
      });

      await t.test('X4 守护：两次都差 → 取分高者、不崩、仍给 warnings', async () => {
        const res = await runX(1600, 1200, [
          { text: 'garbage A', conf: 20 },
          { text: 'garbage B', conf: 25 },
        ]);
        assert.equal(res.calls, 2, `两次都差 → 仍只重试一次（实际 ${res.calls}）`);
        assert.equal(res.markdown, 'garbage B', `应按写死打分取更优（实际 ${JSON.stringify(res.markdown)}）`);
        assert.ok((res.warnings || []).length > 0, `差结果必须仍给 warnings：${JSON.stringify(res.warnings)}`);
      });

      await t.test('X5 守护：首次"中文 + 高拉丁占比"（会提示版面/方向）同样触发重试', async () => {
        const res = await runX(1600, 1200, [
          { text: `${CJK_MIX}\nSis BE = Faz id ERE a. iB er = Sis BE = Faz id ERE a. iB er`, conf: 85 },
          { text: GOOD, conf: 88 },
        ]);
        assert.equal(res.calls, 2, `中文场景高拉丁占比（= 会提示版面/方向）应触发重试（实际 ${res.calls}）`);
        assert.equal(res.markdown, GOOD, `最终应取更优的那次（实际 ${JSON.stringify(res.markdown)}）`);
      });
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 Z — R9-1 批量失败隔离（第九轮审查报告 §2.1；2026-09-18 用户要求「先红用例」）
// 现行缺陷：`src/convert.js:117-118` 把 `file.arrayBuffer()` 与 `sniff()` 放在 try **之外**
//   ⇒ 读文件失败（文件被移走 / 权限拒绝 / IO 错误）时 **convert() 抛异常**而不是返回 {error}；
//   而 `src/app.js:15-26` 的 handleFiles 是 `for { await convert() }` **无 try** ⇒ 单文件失败会
//   ① 中断整批（后续文件不再转换）② 状态栏永久停在「正在处理 N 个文件…」。
// 断言（**先红**；修法 = convert 把 arrayBuffer/sniff 纳入 try + handleFiles 逐文件 catch +
//   状态文案给出成功/失败计数 + 拖放/选择两个入口 .catch）：
//   Z1 convert() 不得 reject（arrayBuffer 异步失败）→ resolve、error 非空、**且带底层原因**
//   Z2 convert() 不得 reject（arrayBuffer 同步 throw）
//   Z3 批量隔离（真实 UI 路径）：坏文件在前 + 好文件在后 → 状态栏不得停在「正在处理」，
//      且好文件必须出现在输出区
//   Z4 负对照：只喂好文件（不注入故障）→ 状态栏正常收尾（防「一律不停留在处理中」的假绿）
// 说明：本组**故意先红**，红 → 实现（R9-1 修法）→ 绿；断言口径不由实现反推。
// ⚠️ **Z1/Z2/Z3 曾带 `{ todo: … }` 标记**（2026-09-18 设计约定 B：红态单独推上去会掩盖其他失败）。
//   **R9-1 实现落地后已摘除**（`src/convert.js` 读文件/嗅探兜底 + `src/app.js` 逐文件隔离与状态计数）
//   ⇒ 三条恢复为**真阻断**。今后凡"先红用例要单独落地"，沿用「标 todo → 实现时摘除」这一对动作。
// ---------------------------------------------------------------------------
test('契约组 Z：R9-1 批量失败隔离（读文件失败不得中断整批）—— 先红用例', async (t) => {
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message);
      return;
    }
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });

      // 注入：按文件名让 arrayBuffer 失败（异步 reject / 同步 throw 两种形态）
      await page.evaluate(() => {
        const orig = Blob.prototype.arrayBuffer;
        Blob.prototype.arrayBuffer = function () {
          if (this.name === 'r9-1-bad.txt') return Promise.reject(new Error('IO 读取失败（R9-1 注入）'));
          if (this.name === 'r9-1-sync-bad.txt') throw new Error('同步 IO 失败（R9-1 注入）');
          return orig.apply(this);
        };
        return true;
      });

      const callConvert = (name, bytes) =>
        page.evaluate(
          async (arg) => {
            const f = new File([new Uint8Array(arg.bytes)], arg.name, { type: 'text/plain' });
            try {
              const r = await window.__doc2md.convert(f);
              return { threw: false, error: r.error, hasMarkdown: !!r.markdown };
            } catch (e) {
              return { threw: true, message: String((e && e.message) || e) };
            }
          },
          { name, bytes }
        );

      await t.test('Z1 convert() 在 arrayBuffer 异步失败时不得 reject（应 resolve 且带原因）', async () => {
        const res = await callConvert('r9-1-bad.txt', [0x68, 0x69]);
        assert.equal(res.threw, false, `convert() 抛异常（未隔离为 {error}）：${res.message}`);
        assert.ok(res.error, `convert() 未给出错误文案：${JSON.stringify(res)}`);
        assert.ok(
          String(res.error).includes('IO 读取失败'),
          `错误文案吞掉了底层原因（用户/我们无法定位）：${JSON.stringify(res.error)}`
        );
      });

      await t.test('Z2 convert() 在 arrayBuffer 同步 throw 时不得 reject（应 resolve 且带原因）', async () => {
        const res = await callConvert('r9-1-sync-bad.txt', [0x68, 0x69]);
        assert.equal(res.threw, false, `convert() 抛异常（未隔离为 {error}）：${res.message}`);
        assert.ok(res.error, `convert() 未给出错误文案：${JSON.stringify(res)}`);
      });

      await t.test('Z3 批量隔离：坏文件在前、好文件在后 → 状态栏不停在「正在处理」且好文件有产出', async () => {
        const tok = 'R9-1-GOOD-MARKER-2026';
        await page.locator('#fileInput').setInputFiles([
          { name: 'r9-1-bad.txt', mimeType: 'text/plain', buffer: Buffer.from('bad') },
          { name: 'r9-1-good.txt', mimeType: 'text/plain', buffer: Buffer.from(tok) },
        ]);
        let settled = false;
        try {
          await page.waitForFunction(
            () => {
              const s = document.querySelector('#status');
              return !!s && !String(s.textContent || '').includes('正在处理');
            },
            null,
            { timeout: 8000 }
          );
          settled = true;
        } catch {
          settled = false;
        }
        assert.ok(settled, '状态栏停在「正在处理」——单文件失败拖垮整批（R9-1 未修）');
        const visible = await page.evaluate((token) => {
          if ((document.body.innerText || '').includes(token)) return true;
          for (const el of document.querySelectorAll('textarea, input, pre, code')) {
            if (String(el.value || el.textContent || '').includes(token)) return true;
          }
          return false;
        }, tok);
        assert.ok(visible, '好文件未被转换（整批在坏文件处中断）——批量隔离未生效');
      });

      await t.test('Z4 负对照：只喂好文件 → 状态栏正常收尾（防假绿）', async () => {
        await page.locator('#fileInput').setInputFiles([
          { name: 'r9-1-plain.txt', mimeType: 'text/plain', buffer: Buffer.from('PLAIN-OK') },
        ]);
        const finished = await page
          .waitForFunction(
            () => {
              const s = document.querySelector('#status');
              const t = String((s && s.textContent) || '');
              return t.length > 0 && !t.includes('正在处理');
            },
            null,
            { timeout: 8000 }
          )
          .then(() => true)
          .catch(() => false);
        assert.ok(finished, '正常单文件流程状态栏未收尾（负对照失败：不能靠"永不完结"换假绿）');
      });
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 Y：大文件路径（D1–D3，见 tests/CONTRACT.md）
//
// 桌面浏览器历史测量结果如下。
//   为 **1000 行**的输出，现走「**库回退全量解析**」——35.9 MB 件 55–67 s、47.4 MB 件 69–99 s，
//   浏览器私有提交**增量 +6.4–7.4 GB**；而 154 KB / 773 KB 两档 22–25 ms 秒过（页面内存 6–7 MB）。
//
//   Y1（**先绿守卫**）：产物逐字节不变 —— D1。基线哈希在实现前固化；**只许改实现，不许改断言**。
//   Y2（**先红**）：解析量 `meta.scan.bytes ≤ 8 MB` 且两档差 ≤ 10%（证明"与规模无关"）—— D2。
//   Y3（**先红**）：绝对耗时 —— 25 万 / 43.6 万两档均 < 5 s —— D3。
//   Y4（**手工，无代码**）：负对照 —— 切回旧实现后 Y2/Y3 必红；方法记录在 tests/CONTRACT.md §7。
//
// ⚠️ **夹具不入库**（35.9 MB / 47.4 MB；同 real-cid-paper.pdf 先例，2026-09-10 拍板）：
//    日常入口固定跳过本组。专用入口必须提供四档，缺任一档都无法验证完整基线。
//    可用 DOC2MD_BIG_FIXTURES 指向本地样例目录（未设置时默认查找 .local/big-fixtures）。
// ⚠️ **D4（内存）不在本组**：其指名口径 `performance.measureUserAgentSpecificMemory()` 需
//    `crossOriginIsolated`（COOP/COEP 响应头），而 `tests/lib/server.mjs` 未开 ⇒ D4 按「修后再测」处理。
// ⚠️ **Y1 基线为「本构建」产物**：含首行截断注释（L4c 形态①）。实测**跨环境确定**——
//    手机侧旧构建产物 = 本基线**剥离首行注释后**逐字节相同（115 B 差，已完证）。
// ---------------------------------------------------------------------------
const Y_FIXTURES = process.env.DOC2MD_BIG_FIXTURES || nodePath.join(ROOT, '.local', 'big-fixtures');
const Y_SCAN_LIMIT = 8 * 1024 * 1024; // D2：解析量与 1000 行 × ~390 B × 20× 余量相称
const Y_SCAN_SPREAD = 0.1; // D2：两档差 ≤ 10%
const Y_CONVERT_MS = 5000; // D3：绝对耗时上界（与 8 MB 相称）
// 冻结基线（**2026-09-19 两档大夹具重冻**；小档沿用 2026-09-18 原值、实测不变）
//   ⚠️ **口径变更登记**（用户 2026-09-19 拍板「选项 1」；同条登记于 tests/CONTRACT.md §7 + 契约组 Y）：
//   大档**原冻结值 = 库回退路径（read-excel-file）产物** —— 撤护栏前 `sharedStrings` compSize 16.4 / 10.4 MB
//   > 4 MB ⇒ 自解析路径直接 throw ⇒ 走库路径。本批撤护栏后大档改走**流式快路径**，而两条路径对这些文件
//   **本来就不等价**：`4-mid-large` 表宽 **18 → 22 列**（1001 行里 **951 行前 18 列逐字符相同**，另有 3 行在
//   20+ 列有真实数据；成因 = 快路径按 **`c@r` 列号归位**，2026-09-10 拍板、契约组 S3 守着）。
//   **流式化本身零字节变化**（等价性台：旧快路径（仅关护栏）vs 新流式 ⇒ **四档 markdown 逐字节相同**，已证）；
//   变的是**走哪条路径**，而「撤护栏」正是本卡明文要求 ⇒ 大档基线按快路径重冻。
//   **旧值（库路径产物，保留作历史，勿再当基线引用）**：`4-mid-large` 339,912 B / `F90DCE36…F4F17` ·
//   `3-big` 352,029 B / `C2C41F5A…7ADCB`（与归档的手机侧旧构建产物一致：剥离首行截断注释后差 115 B）。
//   **2026-09-20 卡 007 再冻（本卡是行为变更 ⇒ 卡面 A5 明写走「新值 + 逐档说明」分支）**：渲染层开始把
//   「有效数字 > 15 位」的数值字面量按 **15 位有效数字**显示（治浮点长尾，见契约组 G9）⇒ 三档变、一档不变：
//     · `1-small`      66,140 → **61,990**（−4,150 B）：窗口内 **266** 个长尾（**259 个在 C 列**，如 `12.276999999999999`→`12.277`）
//     · `2-mid`        23,611 → **23,611**（**0 B，一字不变**）：窗口内长尾 **0 个** —— 本档是天然的干净对照
//     · `4-mid-large` 352,755 → **352,023**（−732 B）· `3-big` 352,759 → **352,027**（−732 B）：
//       窗口内长尾 3,039 个，但 **D/J/K 三列（~2,989 个）= 17 位日期序列号 + 日期样式 ⇒ 走日期路径、不受影响**；
//       真正变的是 **R 列 50 个**（`34.200000000000003`→`34.2` 等，每个约省 14 字符 ⇒ ~700 B）+
//       无样式的零星长尾 —— ⭐ **这 50 个正是卡 002 记的「50 行」**（见台账卡 007 回执的必答题 2）。
const Y_TIERS = [
  {
    key: '1-small',
    file: '1-small_154KB_3054rows.xlsx',
    rows: 3054,
    fileBytes: 154597,
    mdBytes: 61990,
    mdSha256: '0B48F22474116D5CEFC2D8A615D49C013DB0722F19794AB1409BC0555D8950EE',
  },
  {
    key: '2-mid',
    file: '2-mid_773KB_50001rows.xlsx',
    rows: 50001,
    fileBytes: 773494,
    mdBytes: 23611,
    mdSha256: 'BD38B16DFE570EFA811819F4DB7E878EB1CB0E0A7B2BA3C35A5249FEB6661F04',
  },
  {
    key: '4-mid-large',
    file: '4-mid-large_35.9MB_250000rows.xlsx',
    rows: 250000,
    fileBytes: 35856644,
    mdBytes: 352023,
    mdSha256: '37FE03E76A13999D93B16B8E90B6013D82360F3CB8621D3337E2CE10A1B2F381',
    big: true,
  },
  {
    key: '3-big',
    file: '3-big_47.4MB_436000rows.xlsx',
    rows: 436000,
    fileBytes: 49716718,
    mdBytes: 352027,
    mdSha256: '2D064C9304FFBA22D33E373CE3C09F6CE6C153D6388FB683E778251290A0AF59',
    big: true,
  },
];

// 用浏览器文件输入读取指定夹具，仓外目录无需暴露给静态服务器。
// 在计时前读完原始字节，保持既有转换耗时的测量范围。
async function yConvertTier(page, tier) {
  const input = await page.evaluateHandle(() => Object.assign(document.createElement('input'), { type: 'file' }));
  await input.setInputFiles(nodePath.resolve(Y_FIXTURES, tier.file));
  return input.evaluate(async (el) => {
    const api = window.__doc2md;
    if (!api || typeof api.convert !== 'function') return { error: 'window.__doc2md.convert 不存在（产物未构建？）' };
    const file = el.files[0];
    const buf = await file.arrayBuffer();
    const t0 = performance.now();
    const r = await api.convert(new File([buf], file.name));
    const convertMs = performance.now() - t0;
    const enc = new TextEncoder().encode(r.markdown);
    const d = await crypto.subtle.digest('SHA-256', enc);
    const hex = [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
    return {
      fileBytes: buf.byteLength,
      convertMs: Math.round(convertMs),
      mdBytes: enc.length,
      mdSha256: hex,
      scan: (r.meta && r.meta.scan) || null,
    };
  });
}

test('契约组 Y：大文件路径（Y1 产物守卫=先绿 · Y2 解析量/Y3 耗时 原先红，2026-09-19 已转绿）', async (t) => {
  if (process.env.npm_lifecycle_event !== 'test:fixtures') {
    t.skip('大文件夹具独立验证，请运行 npm run test:fixtures');
    return;
  }
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  const absent = Y_TIERS.filter((x) => !fs.existsSync(nodePath.join(Y_FIXTURES, x.file)));
  assert.equal(absent.length, 0, '缺少大文件夹具 ' + absent.map((x) => x.key).join('、') + '，请检查 DOC2MD_BIG_FIXTURES');
  const present = Y_TIERS;

  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  const results = {};
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message); // 基建缺失——如实红，非契约断言失败（见 CONTRACT.md §5）
      return;
    }
    try {
      // 每档独立 context+page 并跑完即关：避免背靠背残留污染耗时（实测工作集/私有提交不随页重载归还）
      for (const tier of present) {
        const page = await (await browser.newContext()).newPage();
        page.setDefaultTimeout(300000); // 大档单次可达 ~100 s，远超默认 30 s
        await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 20000 });
        const rec = await yConvertTier(page, tier);
        await page.close();
        assert.equal(rec.error, undefined, `${tier.key} convert 失败：${rec.error}`);
        results[tier.key] = rec;
        console.log(
          `    [Y] ${tier.key}（${tier.rows} 行）：${rec.convertMs} ms · md ${rec.mdBytes} B · scan=${rec.scan ? 'yes' : 'no'}`
        );
      }

      await t.test('Y1 产物不变（先绿守卫·D1）：四档 md 字节 + SHA256 = 冻结基线', () => {
        for (const tier of present) {
          const rec = results[tier.key];
          assert.equal(
            rec.fileBytes,
            tier.fileBytes,
            `${tier.key} 输入夹具字节与冻结时不同：${rec.fileBytes} ≠ ${tier.fileBytes}——夹具被换过，先对齐夹具再谈产物`
          );
          assert.equal(
            rec.mdBytes,
            tier.mdBytes,
            `${tier.key} md 字节变了：${rec.mdBytes} ≠ 基线 ${tier.mdBytes}（D1：产物必须逐字节不变；基线实现前固化，只许改实现不许改断言）`
          );
          assert.equal(rec.mdSha256, tier.mdSha256, `${tier.key} md SHA256 变了：${rec.mdSha256} ≠ 基线 ${tier.mdSha256}`);
        }
      });

      await t.test('Y2 解析量（先红·D2）：meta.scan.bytes ≤ 8 MB 且两档差 ≤ 10%', (tt) => {
        const bigs = present.filter((x) => x.big);
        if (bigs.length < 2) {
          tt.skip(`大档不全（需 25 万 + 43.6 万两档），现有：${bigs.map((x) => x.key).join(' / ') || '无'}`);
          return;
        }
        for (const x of bigs) {
          const scan = results[x.key].scan;
          assert.ok(
            scan && typeof scan.bytes === 'number',
            `${x.key} 未提供 meta.scan.bytes——当前实现无该字段（**本断言先红，属预期**）。实现方向：够 1000 行即停，并记录已扫描的解压字节数`
          );
        }
        for (const x of bigs) {
          const { bytes } = results[x.key].scan;
          assert.ok(bytes <= Y_SCAN_LIMIT, `${x.key} meta.scan.bytes = ${bytes} B > 8 MB（须与 1000 行窗口相称，而非与文件规模相称）`);
        }
        const [a, b] = bigs.map((x) => ({ key: x.key, bytes: results[x.key].scan.bytes }));
        const spread = Math.abs(a.bytes - b.bytes) / Math.max(a.bytes, b.bytes);
        assert.ok(
          spread <= Y_SCAN_SPREAD,
          `两档解析量差 ${(spread * 100).toFixed(1)}% > 10%（${a.key}=${a.bytes} B / ${b.key}=${b.bytes} B）——差得小才证明"与规模无关"`
        );
      });

      await t.test('Y3 绝对耗时（先红·D3）：25 万 / 43.6 万两档 convert < 5000ms', (tt) => {
        const bigs = present.filter((x) => x.big);
        if (bigs.length < 2) {
          tt.skip(`大档不全（需 25 万 + 43.6 万两档），现有：${bigs.map((x) => x.key).join(' / ') || '无'}`);
          return;
        }
        for (const x of bigs) {
          const { convertMs } = results[x.key];
          assert.ok(
            convertMs < Y_CONVERT_MS,
            `${x.key} 转换 ${convertMs} ms ≥ ${Y_CONVERT_MS} ms（**本断言先红，属预期**：现走库回退全量解析；目标 = 够 1000 行即停）。` +
              '注：耗时同档波动可达 1.4×，故本断言只用于量级判定，不比批'
          );
        }
      });

      // Y4（负对照，手工）：切回旧实现（库回退全量 / 无 scan 记录）后，Y2 与 Y3 必须变红，随后完整还原。
      //   方法沿用既有负对照手法（.tmp/mk-pdf-neg.mjs 模式），记录在 tests/CONTRACT.md §7。
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 G8：库回退路径「降级可见性」（卡 005；2026-09-19 设计约定三条口径）
// 库回退路径的可观测性。
//   ① 回退到 read-excel-file 后，输出表宽由 `<dimension ref>` 决定 —— 库内按其后角开网格、
//      越界单元格静默丢弃（`b<u&&m<a&&(l[m][b]=y.value)`），我方拿不到真列数；
//   ② `map` 失败分支传 `[null]` ⇒ **sheet 名一并丢失**（输出 `### Sheet: Sheet1`）。
//   两条都是**静默**降级 —— 本组即"让它可见"的规格。
// 口径（写死，用户 2026-09-19 拍板）：
//   ① 静默降级 → **明确警告**，且必须进 `meta.warnings`（机器可判通道，不是只在 UI/console）；
//   ② `<cellXfs>` 缺失相关的**日期**问题**只加 warning、不改回退逻辑**（原话：别用隐蔽的病换明显的病）；
//   ③ 007（sheet 名）与 004-b（丢列可见）同批。
// 用例包 = **测试内现造**（页内 `window.fflate.zipSync`，与 G7/S3 同构；不入库样例）。
//   数据面 = 真 **6 列 × 3 行**（值 = 行*10+列 ⇒ 11..16 / 21..26 / 31..36 —— 哪一列被丢一眼可见）。
// 先红预期（实现前）：G8-1（无表宽提示）/ G8-2（无日期提示）/ G8-3（名字丢 + 无表宽提示）/ G8-4（无环境提示）红；
//   G8-5（无 `<dimension>` 元素 ⇒ 不得报表宽）现绿 —— 它是**负对照**，防"见回退就报警"的误报。
// ---------------------------------------------------------------------------
const G8_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const G8_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const G8_PKG = 'http://schemas.openxmlformats.org/package/2006/relationships';
const G8_COLS = ['A', 'B', 'C', 'D', 'E', 'F'];
/** 真数据行：6 列 × 3 行，值 = 行*10+列 */
function g8SheetRows() {
  let rows = '';
  for (let r = 1; r <= 3; r++) {
    let cells = '';
    for (let c = 1; c <= G8_COLS.length; c++) cells += `<c r="${G8_COLS[c - 1]}${r}"><v>${r * 10 + c}</v></c>`;
    rows += `<row r="${r}">${cells}</row>`;
  }
  return rows;
}
/** opt: { dim: 'A1:C3' | null, cellXfs: boolean, sheetQuote?: '"' | "'" } */
function g8Parts(opt) {
  const q = opt.sheetQuote || '"';
  const dim = opt.dim ? `<dimension ref="${opt.dim}"/>` : '';
  const xfs = opt.cellXfs ? '<cellXfs count="1"><xf numFmtId="0" xfId="0"/></cellXfs>' : '';
  return {
    '[Content_Types].xml':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
    '_rels/.rels':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="' + G8_PKG + '">' +
      `<Relationship Id="rId1" Type="${G8_REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="' + G8_MAIN + '" xmlns:r="' + G8_REL + '">' +
      `<sheets><sheet name=${q}S1${q} sheetId=${q}1${q} r:id=${q}rId1${q}/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="' + G8_PKG + '">' +
      `<Relationship Id="rId1" Type="${G8_REL}/worksheet" Target="worksheets/sheet1.xml"/>` +
      `<Relationship Id="rId2" Type="${G8_REL}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="' + G8_MAIN + '">' +
      '<fonts count="1"><font/></fonts><fills count="1"><fill/></fills><borders count="1"><border/></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0"/></cellStyleXfs>' + xfs + '</styleSheet>',
    'xl/worksheets/sheet1.xml':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="' + G8_MAIN + '">' + dim +
      '<sheetData>' + g8SheetRows() + '</sheetData></worksheet>',
  };
}
test('契约组 G8：库回退路径降级可见性（窄 <dimension> 丢列 / 单引号 sheet 丢名 / 无 DecompressionStream）—— 契约先红', async (t) => {
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message); // 基建缺失——如实红，非契约断言失败（见 CONTRACT.md §5）
      return;
    }
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      const fixtures = {
        g8Narrow: g8Parts({ dim: 'A1:C3', cellXfs: false }),
        g8Wide: g8Parts({ dim: 'A1:F3', cellXfs: false }),
        g8SingleQuote: g8Parts({ dim: 'A1:C3', cellXfs: true, sheetQuote: "'" }),
        g8NoDim: g8Parts({ dim: null, cellXfs: false }),
        g8NoStream: g8Parts({ dim: 'A1:C3', cellXfs: false }),
      };
      const recs = await page.evaluate(async (all) => {
        const F = window.fflate;
        const out = {};
        for (const key of Object.keys(all)) {
          const entries = {};
          for (const name of Object.keys(all[key])) entries[name] = F.strToU8(all[key][name]);
          const zipped = F.zipSync(entries);
          // g8NoStream：页内临时置空 DecompressionStream（模拟老浏览器），跑完**立即还原**
          const mutate = key === 'g8NoStream';
          const saved = window.DecompressionStream;
          if (mutate) {
            try { Object.defineProperty(window, 'DecompressionStream', { value: undefined, configurable: true, writable: true }); } catch (e) { /* ignore */ }
          }
          let rec;
          try {
            const r = await window.__doc2md.convert(new File([zipped], key + '.xlsx'));
            rec = {
              error: r.error || null,
              backend: r.meta.backend,
              warnings: (r.meta.warnings || []).map(String),
              md: String(r.markdown || ''),
            };
          } catch (e) {
            rec = { error: String((e && e.message) || e), backend: null, warnings: [], md: '' };
          }
          if (mutate) {
            try { Object.defineProperty(window, 'DecompressionStream', { value: saved, configurable: true, writable: true }); } catch (e) { /* ignore */ }
          }
          out[key] = rec;
        }
        out.__dsAfter = typeof window.DecompressionStream;
        return out;
      }, fixtures);

      const caseOf = (k) => {
        assert.equal(recs[k].error, null, `${k} convert 失败：${recs[k].error}`);
        return recs[k];
      };
      const warnOf = (k) => (recs[k].warnings || []).join(' ');

      await t.test('G8-1 窄 <dimension>（A1:C3，真数据 6 列）+ 回退触发（styles 缺 <cellXfs>）⇒ warnings 必须说清表宽被裁剪', () => {
        const rec = caseOf('g8Narrow');
        assert.equal(rec.backend, 'read-excel-file', `backend=${rec.backend}（本用例须走库回退路径才谈得上"降级"）`);
        const w = warnOf('g8Narrow');
        assert.ok(/表宽/.test(w), `无表宽降级提示——回退路径按 <dimension> 静默丢列（卡 004 实测：真 6 列 → 输出 3 列）；warnings=${JSON.stringify(rec.warnings)}`);
        assert.ok(/3 列/.test(w), `提示未给"声明 3 列"：${JSON.stringify(rec.warnings)}`);
        assert.ok(/6 列/.test(w), `提示未给"实际 6 列"：${JSON.stringify(rec.warnings)}`);
        assert.ok(/丢弃/.test(w), `提示未说清后果（右侧列被丢弃）：${JSON.stringify(rec.warnings)}`);
      });

      await t.test('G8-2 负对照 + 口径②：<dimension> 正确（A1:F3）不得报表宽损失，但「日期可能未格式化」须照报', () => {
        const rec = caseOf('g8Wide');
        const w = warnOf('g8Wide');
        assert.ok(!/表宽/.test(w), `dimension 正确却报了表宽丢失（误报）：${JSON.stringify(rec.warnings)}`);
        assert.ok(/cellXfs|日期/.test(w), `缺 <cellXfs> 却无日期降级提示（口径②：只加 warning、不改回退逻辑）：${JSON.stringify(rec.warnings)}`);
      });

      await t.test('G8-3 单引号 <sheet>（map 失败分支）+ 窄 <dimension> ⇒ sheet 名不丢 + 表宽提示在', () => {
        const rec = caseOf('g8SingleQuote');
        assert.ok(
          rec.md.includes('### Sheet: S1'),
          `sheet 名丢失（期望 ### Sheet: S1，实际 md 首段=${JSON.stringify(rec.md.slice(0, 60))}）——根因 = xlsxByLib 的 [null] 参数（007）`
        );
        const w = warnOf('g8SingleQuote');
        assert.ok(/表宽/.test(w), `无表宽降级提示：${JSON.stringify(rec.warnings)}`);
        assert.ok(!/cellXfs/.test(w), `styles.xml 完好却报了日期风险（误报）：${JSON.stringify(rec.warnings)}`);
      });

      await t.test('G8-4 环境线：无 DecompressionStream ⇒ 必须提示"已回退通用解析"（A4）', () => {
        const rec = caseOf('g8NoStream');
        const w = warnOf('g8NoStream');
        assert.ok(/流式解析/.test(w), `无"不支持流式解析"提示：${JSON.stringify(rec.warnings)}`);
        assert.ok(/回退/.test(w), `提示未说明"已回退"：${JSON.stringify(rec.warnings)}`);
      });

      await t.test('G8-5 负对照：无 <dimension> 元素 + 同触发 ⇒ 不得报表宽损失（无从判定即不报）', () => {
        const rec = caseOf('g8NoDim');
        assert.ok(!/表宽/.test(warnOf('g8NoDim')), `无 <dimension> 却报表宽丢失（误报）：${JSON.stringify(rec.warnings)}`);
      });

      await t.test('G8-6 用例自净：DecompressionStream 已还原（不得污染后续组）', () => {
        assert.equal(recs.__dsAfter, 'function', `DecompressionStream 未还原：typeof=${recs.__dsAfter}`);
      });
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 I2：图片 alt 的连续空白折叠（卡 006；2026-09-20 契约先红）
// 来源：**用户 2026-09-20 实测**（观察期「去用」）—— 原话「我自己试了一下，我看这**括号**有问题啊」。
// 现象：alt 里的空行让 `![alt](src)` 跨行 ⇒ 渲染器断在空行处 ⇒ 页面上只剩**裸的 `![` / `](`**；
//   实测（markdown md2html，6 图切片）**0/6 变成 `<img>`**（每张图的 alt 都带空行时比出卡人报的 2/6 更差）。
// 根因（两条入口都要治，**不许只测一条**）：
//   ① `src/docx.js` `docxAltFromName`（L33-38）只有 `.trim()`（只削首尾）⇒ 内部 `\n\n` 原样进 `![alt](src)`；
//   ② `src/html2md.js` `imgFrag`（L110-115）只把 `]` 转义成 `%5D`，**同样没处理空白** —— 且 docx 路径的
//      alt 最终也**经它**产出（mammoth → HTML → htmlToMarkdown）⇒ 两条入口是同一条链。
// 口径（用户 2026-09-20 拍板，写死）：连续空白（含 `\n` / `\r\n` / `\t` / 多空格）**压成单个空格** ——
//   ① **不删除**（保住无障碍信息）② **不留多个** ③ 产物里 `![alt](src)` **必须单行**。
// 用例 = **测试内现造**（页内 `window.fflate.zipSync`，与 G7/G8/S3 同构）⇒ **不动既有夹具的字节锁**
//   （`tests/data/manifest.json` 一个字节不改；`sample-image-alt.docx` 只用作 V4 的回归对照组）。
// 先红预期（实现前）：I2-1/I2-2/I2-3/I2-4/I2-5 红（alt 跨行/空白未折叠）；I2-6 控制组现绿（无连续空白者一字不变）。
// ---------------------------------------------------------------------------
const I2_MAIN = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const I2_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const I2_WP = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
const I2_A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const I2_PIC = 'http://schemas.openxmlformats.org/drawingml/2006/picture';
const I2_XMLDECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
/** 1×1 透明 PNG（67 B；mammoth 只透传字节，不解码） */
const I2_PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
/** 一个 `<w:drawing>`：wp:docPr + pic:cNvPr 都带 name/descr（与真实 Word 同形；docx.js 读 PIC 命名空间的 cNvPr） */
function i2Drawing(id, rid, name, descr) {
  const attrs = `id="${id}" name="${name}" descr="${descr}"`;
  return (
    '<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">' +
    `<wp:extent cx="3600000" cy="1200000"/><wp:docPr ${attrs}/>` +
    `<a:graphic><a:graphicData uri="${I2_PIC}"><pic:pic><pic:nvPicPr><pic:cNvPr ${attrs}/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="3600000" cy="1200000"/></a:xfrm>' +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>' +
    '</wp:inline></w:drawing></w:r></w:p>'
  );
}
/** docx 包（parts = 条目名 → 字符串；`*.png` 由调用方换成字节） */
function i2DocxParts(images) {
  const body = images.map((im, i) => i2Drawing(i + 1, im.rid, im.name, im.descr)).join('');
  return {
    '[Content_Types].xml':
      I2_XMLDECL +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Default Extension="png" ContentType="image/png"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    '_rels/.rels':
      I2_XMLDECL +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      `<Relationship Id="rId1" Type="${I2_REL}/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/document.xml':
      I2_XMLDECL +
      `<w:document xmlns:w="${I2_MAIN}" xmlns:r="${I2_REL}" xmlns:wp="${I2_WP}" xmlns:a="${I2_A}" xmlns:pic="${I2_PIC}">` +
      `<w:body>${body}</w:body></w:document>`,
    'word/_rels/document.xml.rels':
      I2_XMLDECL +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      images.map((im) => `<Relationship Id="${im.rid}" Type="${I2_REL}/image" Target="${im.target}"/>`).join('') +
      '</Relationships>',
  };
}
/** 单图 parts 便捷构造（descr/name 里用 `&#10;` / `&#9;` 写字符引用 —— 字面换行会被 XML 属性值归一化成空格） */
function i2One(descr, name) {
  const parts = i2DocxParts([{ rid: 'rId11', target: 'media/image1.png', name, descr }]);
  parts['word/media/image1.png'] = '(PNG)';
  return parts;
}
test('契约组 I2：图片 alt 的连续空白折叠（docx descr/name + html2md <img alt> 两条入口）—— 契约先红', async (t) => {
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message); // 基建缺失——如实红，非契约断言失败（见 CONTRACT.md §5）
      return;
    }
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      const fixtures = {
        i2DescNl: i2One('文本, 信件&#10;&#10;AI 生成的内容可能不正确。', '图片 1.png'),
        i2NameNl: i2One('', '图片&#10;&#10;2057007599.png'),
        i2Ws: i2One('A&#9;B   C&#10;D', '图.png'),
        i2Clean: i2One('干净说明 1（含单个空格）', '图.png'),
      };
      const recs = await page.evaluate(async (arg) => {
        const F = window.fflate;
        const png = Uint8Array.from(atob(arg.png), (c) => c.charCodeAt(0));
        const out = {};
        for (const key of Object.keys(arg.parts)) {
          const entries = {};
          for (const name of Object.keys(arg.parts[key])) {
            entries[name] = name.endsWith('.png') ? png : F.strToU8(arg.parts[key][name]);
          }
          const zip = F.zipSync(entries);
          const r = await window.__doc2md.convert(new File([zip], key + '.docx'));
          out[key] = {
            error: r.error ? String(r.error.message || r.error) : null,
            assets: (r.meta.assets || []).length,
            md: String(r.markdown || ''),
          };
        }
        const hm = (html) => window.__doc2md.htmlToMarkdown(html, { warnings: [] });
        out.__html = {
          lf: hm('<img alt="a\n\nb" src="x.png">'),
          crlf: hm('<img alt="a&#13;&#10;b" src="x.png">'),
          tab: hm('<img alt="a\tb" src="x.png">'),
          twoSpace: hm('<img alt="a  b" src="x.png">'),
          bracket: hm('<img alt="a\n\nb]c" src="x.png">'),
          control: hm('<img alt="plain alt" src="x.png">'),
        };
        return out;
      }, { parts: fixtures, png: I2_PNG_B64 });

      const caseOf = (k) => {
        assert.equal(recs[k].error, null, `${k} convert 失败：${recs[k].error}`);
        return recs[k];
      };

      await t.test('I2-1 docx descr 含空行 ⇒ 产物 `![alt](src)` 单行，空行压成**恰好一个空格**', () => {
        const rec = caseOf('i2DescNl');
        assert.equal(rec.assets, 1, `assets=${rec.assets}（期望 1 张）`);
        assert.equal(
          rec.md,
          '![文本, 信件 AI 生成的内容可能不正确。](assets/i2DescNl-1.png)',
          `产物不是「空行→单空格」的逐字符期望：${JSON.stringify(rec.md)}`
        );
        assert.ok(!/!\[[^\]]*[\r\n][^\]]*\]/.test(rec.md), `图片语法仍跨行：${JSON.stringify(rec.md)}`);
      });

      await t.test('I2-2 docx name 回落路径（descr 空）同样折叠，去扩展名口径不变', () => {
        const rec = caseOf('i2NameNl');
        assert.equal(rec.md, '![图片 2057007599](assets/i2NameNl-1.png)', `name 回落路径未折叠：${JSON.stringify(rec.md)}`);
      });

      await t.test('I2-3 docx 制表符 / 连续空格 / 换行 ⇒ 各自压成一个空格（不是删除、不留多个）', () => {
        const rec = caseOf('i2Ws');
        assert.equal(rec.md, '![A B C D](assets/i2Ws-1.png)', `多形态空白未折叠成单空格：${JSON.stringify(rec.md)}`);
      });

      await t.test('I2-4 html2md 侧：`\\n\\n` / CRLF / 制表 / 双空格全部折叠；`]`→`%5D` 口径保留', () => {
        const h = recs.__html;
        assert.equal(h.lf, '![a b](x.png)', `字面换行未折叠：${JSON.stringify(h.lf)}`);
        assert.equal(h.crlf, '![a b](x.png)', `CRLF 未折叠：${JSON.stringify(h.crlf)}`);
        assert.equal(h.tab, '![a b](x.png)', `制表符未折叠：${JSON.stringify(h.tab)}`);
        assert.equal(h.twoSpace, '![a b](x.png)', `连续空格未折叠：${JSON.stringify(h.twoSpace)}`);
        assert.equal(h.bracket, '![a b%5Dc](x.png)', `折叠与既有 %5D 转义未同时成立：${JSON.stringify(h.bracket)}`);
      });

      await t.test('I2-5 A3 无障碍信息保住：清洗前后「去空白」逐字符相等（不丢字，含中文标点）', () => {
        const src = '文本, 信件\n\nAI 生成的内容可能不正确。';
        const alt = (/^!\[([^\]]*)\]/.exec(caseOf('i2DescNl').md) || [])[1] || '';
        assert.equal(alt.replace(/\s+/g, ''), src.replace(/\s+/g, ''), `清洗丢字：alt=${JSON.stringify(alt)}`);
        assert.ok(!/[\r\n\t]/.test(alt), `alt 里仍残留换行/制表：${JSON.stringify(alt)}`);
        assert.ok(!/ {2,}/.test(alt), `alt 里仍残留连续空格：${JSON.stringify(alt)}`);
      });

      await t.test('I2-6 控制组（A4 回归护栏）：无连续空白的 descr **一字不变**', () => {
        const rec = caseOf('i2Clean');
        assert.equal(rec.md, '![干净说明 1（含单个空格）](assets/i2Clean-1.png)', `无空白可折叠者被改动：${JSON.stringify(rec.md)}`);
        assert.equal(recs.__html.control, '![plain alt](x.png)', `html2md 控制组被改动：${JSON.stringify(recs.__html.control)}`);
      });
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 G9：xlsx 数值长尾的**显示归一**（卡 007；2026-09-20 契约先红）
// 来源：卡 002 回执自登记的第 ② 条待拍板（手机 4.2 实测「50 行由 34.2 变 34.200000000000003」）
//   ⇒ 用户 2026-09-20 拍板「没做先做」，并给定权威口径：**在渲染层格式化（非解析层）**。
// 根因（实测）：夹具 XML 里存的就是长形态，我方快路径**忠实读出**（`serialDateOrRaw` 直接返回字面量）
//   ⇒ 可读性回退；**旧库路径做过数值归一**（read-excel-file 转 JS number，`String(number)` 即短形态）。
// 落地规则（**本组断言即规格**）：
//   `十进制有效数字 > 15 位` ⇒ 取 **15 位有效数字**的显示形态（`String(Number(Number(v).toPrecision(15)))`）；
//   `≤ 15 位` ⇒ **原样**（真精度 / 整数 / `1.0` / `0.0000001` / `1e-7` 一律不动）。
//   ⚠️ **整数（无小数点）一律不动** —— 20 位整数也不动（防 >2^53 被改写，那是真精度）。
//   ⚠️ **日期样式单元格走日期路径**，不受本规则影响（实测四档的 D/J/K 列 = 17 位序列号 + 日期样式）。
//   ⚠️ 为什么用"15 位显示"而不是更窄的"无损 round-trip"规则：卡面 A4 明确要求 `0.30000000000000004 → 0.3`，
//      而该字面量与 `0.3` **不是同一个 double** ⇒ 任何"只做无损 round-trip"的规则都产不出 0.3 ⇒ 规则被 A4 钉死。
// 用例 = **测试内现造**（页内 `window.fflate.zipSync`，与 G7/G8/I2 同构）；既有夹具与字节锁零改动。
// 先红预期（实现前）：G9-1 / G9-3 / G9-5 红（长尾原样吐出）；G9-2 / G9-4 / G9-6 现绿（护栏）。
// ---------------------------------------------------------------------------
const G9_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const G9_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const G9_PKG = 'http://schemas.openxmlformats.org/package/2006/relationships';
const G9_XMLDECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
function g9CellXml(c) {
  if (c.isText !== undefined) return `<c r="${c.ref}" t="inlineStr"><is><t>${c.isText}</t></is></c>`;
  const t = c.t ? ` t="${c.t}"` : '';
  const s = c.s === undefined ? '' : ` s="${c.s}"`;
  return `<c r="${c.ref}"${t}${s}><v>${c.v}</v></c>`;
}
/** withDateStyle=true 时带 styles.xml（cellXfs[1] = 内置日期格式 14） */
function g9Parts(cells, withDateStyle) {
  const row = '<row r="1">' + cells.map(g9CellXml).join('') + '</row>';
  const parts = {
    '[Content_Types].xml':
      G9_XMLDECL +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '</Types>',
    '_rels/.rels':
      G9_XMLDECL +
      `<Relationships xmlns="${G9_PKG}"><Relationship Id="rId1" Type="${G9_REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml':
      G9_XMLDECL +
      `<workbook xmlns="${G9_MAIN}" xmlns:r="${G9_REL}"><sheets><sheet name="S1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels':
      G9_XMLDECL +
      `<Relationships xmlns="${G9_PKG}"><Relationship Id="rId1" Type="${G9_REL}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml':
      G9_XMLDECL + `<worksheet xmlns="${G9_MAIN}"><sheetData>${row}</sheetData></worksheet>`,
  };
  if (withDateStyle) {
    parts['xl/styles.xml'] =
      G9_XMLDECL +
      `<styleSheet xmlns="${G9_MAIN}"><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14" applyNumberFormat="1"/></cellXfs></styleSheet>`;
  }
  return parts;
}
// ---------------------------------------------------------------------------
// 契约组 Z2：「保存」环节的原生/浏览器分流（卡 010 · feature-detect，方案 A）
//   背景（卡 008 的实测输入）：Capacitor WebView 里 `<a download>` **静默无反应**
//   （`com/getcapacitor/**` 无 DownloadListener ⇒ A4 反证：`Download/` 里没有任何产品写出的 .md），
//   而原生插件 `Doc2mdNative.saveText` 能写进 MediaStore.Downloads。卡 010 拍板 A = **Web 侧 feature-detect**
//   （行为差异写在 `src/` 里可读），且 **Web 行为必须不变**。
//
//   ⚠️ **证据分层（卡面 A4 明文要求，别混）**：
//     · Z2-1 / Z2-3 = **Web 侧不变**（浏览器无 Capacitor ⇒ 仍走 `<a download>`；桩不合法时同样回落）
//     · Z2-2        = **APK 分支接线**（注入合法桩 ⇒ 调原生、**不再**产生 download 事件）—— 这是「APK 逻辑」
//                     进 CI 的唯一手段；**真机落地由卡 010 的 A1（真机 `ls`）证明，本组不替代它**。
//     · Z2-4        = **源码级**（离线，不依赖浏览器）：feature-detect 与 `saveText` 在 `src/ui.js` 与产物
//                     `index.html` 里都可读（A3「一处真相」的机器化守护）+ **负对照**（探测必须查函数类型）。
// ---------------------------------------------------------------------------
test('契约组 Z2：「保存」环节的原生/浏览器分流（无 Capacitor ⇒ 仍 <a download>；合法桩 ⇒ 走原生且不再下载）', async (t) => {
  const server = await startServer(ROOT);
  try {
    // Z2-4 先跑：纯源码级，不需要浏览器（红/绿不受浏览器可用性影响）
    // 卡 092（A8 载体迁移）：原读 `src/ui.js` → 现全目录拼接 `src/ui/**/*.js`（语料非空守卫见 readUiSources），断言语义不变
    await t.test('Z2-4 一处真相（源码级）：feature-detect 在 src/ui.js 与产物 index.html 里都可读；负对照 = 探测必须查函数类型', () => {
      const pairs = [
        // 原句：['src/ui.js', fs.readFileSync(nodePath.join(ROOT, 'src', 'ui.js'), 'utf8')],
        ['src/ui/**/*.js', readUiSources()],
        ['index.html', fs.readFileSync(nodePath.join(ROOT, 'index.html'), 'utf8')],
      ];
      for (const [label, body] of pairs) {
        assert.ok(body.includes('Doc2mdNative'), `${label}：读不到原生插件名 Doc2mdNative（差异没写在 src/ 里 = 两份真相）`);
        assert.ok(body.includes('saveText'), `${label}：读不到 saveText 调用`);
        assert.ok(body.includes('Capacitor'), `${label}：读不到 Capacitor feature-detect 痕迹`);
      }
      const src = pairs[0][1];
      assert.ok(
        /typeof\s+[\w.$]*saveText\s*===\s*['"]function['"]/.test(src),
        'feature-detect 没有检查 typeof saveText === "function" ——「插件对象存在即当原生」是错口径（Z2-3 负例会静默走错分支）'
      );
    });

    const chromium = await loadPlaywright();
    const browser = await launchBrowser(chromium);
    try {
      const ctx = await browser.newContext({ acceptDownloads: true });
      const page = await ctx.newPage();
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      const input = page.locator('input[type=file]');
      await input.waitFor({ state: 'attached', timeout: 10000 });
      await input.setInputFiles(nodePath.join(DATA, 'sample.txt'));
      await page.waitForFunction(
        (tok) => {
          for (const el of document.querySelectorAll('textarea, input, pre, code')) {
            if ((el.value || el.textContent || '').includes(tok)) return true;
          }
          return false;
        },
        'DOC2MD-TXT-OK-2026',
        { timeout: 20000 }
      );
      // 无附件夹具 ⇒ 三点菜单里的「下载 .md」（纯文本 .md 路径 = 本卡 A1 点的那项）
      const rowCard = page.locator('#results .card').last();
      await rowCard.locator('.row-menu-btn').waitFor({ state: 'visible', timeout: 10000 });

      await t.test('Z2-1 Web 侧不变：无 Capacitor ⇒ 点「⬇ 下载 .md」仍走 <a download>，产物含令牌', async () => {
        const hasCap = await page.evaluate(() => Boolean(window.Capacitor && window.Capacitor.Plugins));
        assert.equal(hasCap, false, '浏览器环境不该有 window.Capacitor.Plugins（有则本断言前提不成立）');
        const dlP = page.waitForEvent('download', { timeout: 10000 }).catch(() => null);
        await clickRowMenuAction(page, rowCard, '下载 .md');
        const dl = await dlP;
        assert.ok(dl, '无 Capacitor 时点「下载 .md」没有产生 download 事件 —— Web 路径被 feature-detect 误伤');
        assert.ok(dl.suggestedFilename().endsWith('.md'), `下载文件名=${dl.suggestedFilename()}`);
        const body = fs.readFileSync(await dl.path(), 'utf8');
        assert.ok(body.includes('DOC2MD-TXT-OK-2026'), '下载产物缺令牌（拿到的不是真产物）');
      });

      await t.test('Z2-2 APK 分支接线：注入合法桩 ⇒ 调原生 saveText（带 filename/text/mime）且不再产生 download 事件', async () => {
        await page.evaluate(() => {
          window.__z2calls = [];
          window.Capacitor = {
            Plugins: {
              Doc2mdNative: {
                saveText: (arg) => {
                  window.__z2calls.push(arg);
                  return Promise.resolve({ bytes: String((arg && arg.text) || '').length });
                },
              },
            },
          };
        });
        const dlP = page.waitForEvent('download', { timeout: 2500 }).catch(() => null);
        await clickRowMenuAction(page, rowCard, '下载 .md');
        const dl = await dlP;
        await page.waitForFunction(() => window.__z2calls.length > 0, { timeout: 5000 }).catch(() => {});
        const calls = await page.evaluate(() => window.__z2calls);
        assert.equal(calls.length, 1, `原生 saveText 调用次数=${calls.length}（期望 1；0 = feature-detect 没生效）`);
        assert.equal(calls[0].filename, 'sample.md', `传给原生的文件名=${calls[0].filename}`);
        assert.ok(String(calls[0].text).includes('DOC2MD-TXT-OK-2026'), '传给原生的文本缺令牌');
        assert.ok(/^text\/markdown/.test(String(calls[0].mime)), `传给原生的 mime=${calls[0].mime}`);
        // ⚠️ 写法更正（卡 011 第三轮 · `B3` 断言过户；**判据一字未变**）：原为 `assert.equal(dl, null, …)`，
        //    它在失败时会把 playwright 的 Download 对象图格式化进错误消息 ⇒ **实测把整个测试进程 OOM**
        //    （`FATAL ERROR: Committing semi space failed`，卡 011 第二轮真事）。`assert.ok(dl === null)`
        //    条件完全相同，但不 inspect 对象（同批 Z3-1..Z3-4 已是这个写法，本条属补齐一致性）。
        assert.ok(dl === null, '有合法原生插件时仍走了 <a download>（分支判断错）');
      });

      await t.test('Z2-3 负对照：Capacitor 在但 saveText 不是函数 ⇒ 回落 <a download>（不得静默走原生）', async () => {
        await page.evaluate(() => {
          window.__z2calls = [];
          window.Capacitor = {
            Plugins: {
              Doc2mdNative: {
                echo: () => {
                  window.__z2calls.push('echo');
                  return Promise.resolve({});
                },
              },
            },
          };
        });
        const dlP = page.waitForEvent('download', { timeout: 10000 }).catch(() => null);
        await clickRowMenuAction(page, rowCard, '下载 .md');
        const dl = await dlP;
        assert.ok(dl, '桩缺 saveText 时没有回落到 <a download>（把「插件存在」当成了「能保存」）');
        const calls = await page.evaluate(() => window.__z2calls);
        assert.equal(calls.length, 0, `不该调用任何插件方法（实际调用=${JSON.stringify(calls)}）`);
      });
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 Z3：「保存」环节的最后两处静默（卡 011）—— **只做「不再静默」，不修根因**
//   Z3-1（洞 A）：**原生平台却探测不到插件** ⇒ 点「⬇ 下载 .md」**必须出现可见提示**，不得静默回落
//                （`<a download>` 在 Capacitor WebView 里本来就无效 ⇒ 回落 = 静默）。
//   Z3-2（洞 B）：**原生平台上的 zip 主按钮** ⇒ 必须明说「暂不支持 + 指路（图片内嵌）」，不得静默。
//   ⚠️ 两条**只在 native 桩下断言**；**无 Capacitor 的浏览器路径行为不变**（回归闸 = 卡 010 的 Z2-1 / 组 I4
//      旧断言，本组**一律不动旧断言**）。
// ---------------------------------------------------------------------------
test('契约组 Z3：保存环节不再静默（native 桩下：无插件 ⇒ 提示；zip ⇒ 指路）', async (t) => {
  const server = await startServer(ROOT);
  try {
    const chromium = await loadPlaywright();
    const browser = await launchBrowser(chromium);
    try {
      const NATIVE_STUB = () => {
        window.Capacitor = { getPlatform: () => 'android' }; // 只有平台、**没有 Plugins**
      };
      // —— Z3-1：无附件文本（按钮 = 「⬇ 下载 .md」）——
      const ctx1 = await browser.newContext({ acceptDownloads: true });
      const p1 = await ctx1.newPage();
      await p1.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      await p1.evaluate(NATIVE_STUB);
      await p1.locator('input[type=file]').setInputFiles(nodePath.join(DATA, 'sample.txt'));
      await p1.waitForFunction(
        (tok) => {
          for (const el of document.querySelectorAll('textarea, input, pre, code')) {
            if ((el.value || el.textContent || '').includes(tok)) return true;
          }
          return false;
        },
        'DOC2MD-TXT-OK-2026',
        { timeout: 20000 }
      );
      const row1 = p1.locator('#results .card').last();
      await row1.locator('.row-menu-btn').waitFor({ state: 'visible', timeout: 10000 });
      await t.test('Z3-1 洞 A：原生平台 + 无插件 ⇒ 点「⬇ 下载 .md」出现可见提示（不得静默回落）', async () => {
        const dlP = p1.waitForEvent('download', { timeout: 2500 }).catch(() => null);
        await clickRowMenuAction(p1, row1, '下载 .md');
        const dl = await dlP;
        const status = await p1.evaluate(() => (document.querySelector('#status') || {}).textContent || '');
        assert.ok(dl === null, '原生平台无插件时仍走了 <a download>（WebView 里那条本来就无效 ⇒ 等于静默）');
        assert.ok(status.includes('未加载保存插件'), `状态栏未出现可见提示，实际=${JSON.stringify(status)}`);
      });

      // —— Z3-2：带图文档（主按钮 = zip）——
      const ctx2 = await browser.newContext({ acceptDownloads: true });
      const p2 = await ctx2.newPage();
      await p2.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      await p2.evaluate(NATIVE_STUB);
      await p2.locator('input[type=file]').setInputFiles(nodePath.join(DATA, 'sample-images.docx'));
      await p2.waitForFunction(
        (tok) => {
          for (const el of document.querySelectorAll('textarea, input, pre, code')) {
            if ((el.value || el.textContent || '').includes(tok)) return true;
          }
          return false;
        },
        'DOC2MD-IMG-2026',
        { timeout: 20000 }
      );
      const row2 = p2.locator('#results .card').last();
      await row2.locator('.row-menu-btn').waitFor({ state: 'visible', timeout: 10000 });
      // ⭐ 卡 055 口径变更（P1=A：zip 原生接线）：zip 在 APK 上**已能存**（二进制分块写入）⇒
      //   本条的触发条件从「原生平台」收窄为「原生平台 + **没有二进制写入能力**」（老 APK / 未注册）。
      //   「暂不支持 zip」在接线后已成假话 ⇒ 文案改成如实的**能力边界**；
      //   「不静默 + 指路」这条契约意图**不变**（卡 011 的洞 B 仍然守着）。
      await t.test('Z3-2 洞 B（卡 055 修正）：原生平台 + 无二进制写入插件 ⇒ 明说「未提供 zip 写入能力」并指出替代路径', async () => {
        const dlP = p2.waitForEvent('download', { timeout: 2500 }).catch(() => null);
        await clickRowMenuAction(p2, row2, '下载 .md + 图片（zip）');
        const dl = await dlP;
        const status = await p2.evaluate(() => (document.querySelector('#status') || {}).textContent || '');
        assert.ok(dl === null, '原生平台 zip 仍走 <a download>（WebView 里无效 ⇒ 等于静默）');
        assert.ok(status.includes('未提供 zip 写入能力'), `状态栏未如实说明能力边界，实际=${JSON.stringify(status)}`);
        assert.ok(!status.includes('暂不支持'), `接线后「暂不支持 zip」已成假话，实际=${JSON.stringify(status)}`);
        assert.ok(status.includes('图片内嵌'), `提示未给出替代路径，实际=${JSON.stringify(status)}`);
      });

      // —— Z3-3 / Z3-4（卡 011 第二轮追加）：插件**在**时的两种结局 ——
      //    A8：写入成功 ⇒ 必须**有回话**（含去向 + 文件名）；A9：写入失败 ⇒ 必须**有声**且**不回落**。
      const ctx3 = await browser.newContext({ acceptDownloads: true });
      const p3 = await ctx3.newPage();
      await p3.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      await p3.locator('input[type=file]').setInputFiles(nodePath.join(DATA, 'sample.txt'));
      await p3.waitForFunction(
        (tok) => {
          for (const el of document.querySelectorAll('textarea, input, pre, code')) {
            if ((el.value || el.textContent || '').includes(tok)) return true;
          }
          return false;
        },
        'DOC2MD-TXT-OK-2026',
        { timeout: 20000 }
      );
      const row3 = p3.locator('#results .card').last();
      await row3.locator('.row-menu-btn').waitFor({ state: 'visible', timeout: 10000 });
      const stubPlugin = (mode) =>
        p3.evaluate((m) => {
          window.Capacitor = {
            getPlatform: () => 'android',
            Plugins: {
              Doc2mdNative: {
                saveText: (arg) =>
                  m === 'ok'
                    ? Promise.resolve({
                        filename: arg && arg.filename,
                        bytes: String((arg && arg.text) || '').length,
                        location: 'Downloads (MediaStore, user-visible)',
                      })
                    : Promise.reject(new Error('MediaStore insert returned null')),
              },
            },
          };
        }, mode);

      await t.test('Z3-3 A8：原生 + 插件可用 + 写入成功 ⇒ 状态栏有成功回话（含文件名），不得无声', async () => {
        await stubPlugin('ok');
        const dlP = p3.waitForEvent('download', { timeout: 2500 }).catch(() => null);
        await clickRowMenuAction(p3, row3, '下载 .md');
        const dl = await dlP;
        await p3.waitForFunction(() => /已保存/.test((document.querySelector('#status') || {}).textContent || ''), { timeout: 5000 }).catch(() => {});
        const status = await p3.evaluate(() => (document.querySelector('#status') || {}).textContent || '');
        assert.ok(dl === null, '原生插件已保存却又走了 <a download>（分支判断错）');
        assert.ok(status.includes('已保存'), `写入成功后状态栏无成功回话（用户仍会以为没反应），实际=${JSON.stringify(status)}`);
        assert.ok(status.includes('sample.md'), `成功回话未含文件名，实际=${JSON.stringify(status)}`);
      });

      await t.test('Z3-4 A9：原生 + 插件在但写入失败 ⇒ 必须可见失败提示，且不得回落 <a download>', async () => {
        await stubPlugin('fail');
        const dlP = p3.waitForEvent('download', { timeout: 2500 }).catch(() => null);
        await clickRowMenuAction(p3, row3, '下载 .md');
        const dl = await dlP;
        await p3.waitForFunction(() => /保存失败/.test((document.querySelector('#status') || {}).textContent || ''), { timeout: 5000 }).catch(() => {});
        const status = await p3.evaluate(() => (document.querySelector('#status') || {}).textContent || '');
        assert.ok(dl === null, '原生插件写入失败后回落了 <a download>（WebView 里无效 ⇒ 等于静默）');
        assert.ok(status.includes('保存失败'), `写入失败无可见提示，实际=${JSON.stringify(status)}`);
      });

      // —— Z3-5 / Z3-6（卡 055 · P1=A）：「zip 的原生二进制出口」——
      //   桥的写法 = **分块** begin/append/end（每块 base64 ≤0.7 MB），不是整块 base64。
      //   为什么是分块：卡 055 的 B2 在真机上量到"载荷项测不出来"（1.06 MB 载荷的增量被浮层重绘
      //   的 ±10 MB 噪声吞掉）⇒ 按卡面预登记规则 R3 取**保守侧**：把过桥瞬时内存做成常数级。
      const ctx4 = await browser.newContext({ acceptDownloads: true });
      const p4 = await ctx4.newPage();
      await p4.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      await p4.locator('input[type=file]').setInputFiles(nodePath.join(DATA, 'sample-images.docx'));
      await p4.waitForFunction(
        (tok) => {
          for (const el of document.querySelectorAll('textarea, input, pre, code')) {
            if ((el.value || el.textContent || '').includes(tok)) return true;
          }
          return false;
        },
        'DOC2MD-IMG-2026',
        { timeout: 20000 }
      );
      const row4 = p4.locator('#results .card').last();
      await row4.locator('.row-menu-btn').waitFor({ state: 'visible', timeout: 10000 });
      const stubBinary = (mode) =>
        p4.evaluate((m) => {
          window.__z3bin = { begin: null, chunks: [], commit: null };
          window.Capacitor = {
            getPlatform: () => 'android',
            Plugins: {
              Doc2mdNative: {
                beginBinary: (arg) => {
                  window.__z3bin.begin = arg;
                  return Promise.resolve({ filename: arg && arg.filename });
                },
                appendBinary: (arg) => {
                  if (m === 'fail') return Promise.reject(new Error('write failed: EACCES'));
                  window.__z3bin.chunks.push(arg && arg.data);
                  return Promise.resolve({ bytes: window.__z3bin.chunks.length });
                },
                endBinary: (arg) => {
                  window.__z3bin.commit = Boolean(arg && arg.commit);
                  return Promise.resolve({ filename: 'sample-images.zip (1)', bytes: 810000 });
                },
              },
            },
          };
        }, mode);

      await t.test('Z3-5 卡 055：原生 + 插件有二进制方法 ⇒ zip 走分块直写；成功回话用插件回报的**真实**文件名；无下载事件', async () => {
        await stubBinary('ok');
        const dlP = p4.waitForEvent('download', { timeout: 2500 }).catch(() => null);
        await clickRowMenuAction(p4, row4, '下载 .md + 图片（zip）');
        const dl = await dlP;
        await p4
          .waitForFunction(() => /已保存/.test((document.querySelector('#status') || {}).textContent || ''), { timeout: 8000 })
          .catch(() => {});
        const got = await p4.evaluate(() => {
          const b = window.__z3bin;
          const parts = b.chunks.map((c) =>
            Uint8Array.from(atob(c), (ch) => ch.charCodeAt(0))
          );
          return {
            begin: b.begin,
            nChunks: b.chunks.length,
            commit: b.commit,
            total: parts.reduce((n, u) => n + u.length, 0),
            head: parts.length ? Array.from(parts[0].slice(0, 4)) : [],
          };
        });
        const status = await p4.evaluate(() => (document.querySelector('#status') || {}).textContent || '');
        assert.ok(dl === null, '原生二进制分支仍走了 <a download>（WebView 里无效 ⇒ 等于静默）');
        assert.equal(got.begin && got.begin.filename, 'sample-images.zip', `beginBinary 未收到请求文件名，实际=${JSON.stringify(got.begin)}`);
        assert.equal(got.begin && got.begin.mime, 'application/zip', `mime 必须是 application/zip，实际=${JSON.stringify(got.begin)}`);
        assert.ok(got.nChunks >= 2, `zip 未走分块（图片合计 794,720 B 按 512 KB 切应 ≥2 块），实际块数=${got.nChunks}`);
        assert.deepEqual(got.head, [0x50, 0x4b, 0x03, 0x04], `拼接后的字节不是 zip（PK 头），实际=${JSON.stringify(got.head)}`);
        assert.ok(got.total > 700000, `拼接后的字节数偏小（图片合计 794,720 B），实际=${got.total}`);
        assert.equal(got.commit, true, '提交标志不是 true');
        assert.ok(status.includes('已保存'), `写入成功后状态栏无成功回话，实际=${JSON.stringify(status)}`);
        assert.ok(status.includes('sample-images.zip (1)'), `成功回话未用插件回报的真实文件名（B3 口径），实际=${JSON.stringify(status)}`);
      });

      await t.test('Z3-6 卡 055：原生 + 插件写入抛错 ⇒ 明说失败、不得显示成功、并回滚（endBinary commit=false）', async () => {
        await stubBinary('fail');
        const dlP = p4.waitForEvent('download', { timeout: 2500 }).catch(() => null);
        await clickRowMenuAction(p4, row4, '下载 .md + 图片（zip）');
        const dl = await dlP;
        await p4
          .waitForFunction(() => /保存失败/.test((document.querySelector('#status') || {}).textContent || ''), { timeout: 8000 })
          .catch(() => {});
        const status = await p4.evaluate(() => (document.querySelector('#status') || {}).textContent || '');
        const rollback = await p4.evaluate(() => window.__z3bin.commit);
        assert.ok(dl === null, '写入失败后回落了 <a download>（WebView 里无效 ⇒ 等于静默）');
        assert.ok(status.includes('保存失败'), `写入失败无可见提示，实际=${JSON.stringify(status)}`);
        assert.ok(!status.includes('已保存'), `写入失败却显示了成功，实际=${JSON.stringify(status)}`);
        assert.equal(rollback, false, '写入失败未回滚（endBinary 的 commit 应为 false），实得=' + JSON.stringify(rollback));
      });
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 Z4：保存反馈必须落在**当前视口内**（卡 011 第三轮 · A10）—— 用户真机实测打回
//   多文件保存时，反馈需要出现在可见区域。
//   ⚠️ 上一轮（Z3 / A8）只断言了「**文案在 DOM 里**」—— 而 `#status` 在**文档流顶部**（`src/template.html`
//      L59：`margin: 14px 2px 0; font-size: 13px`），多文件 + 已滚动时它在视口外
//      ⇒ **旧判据测不到用户看到的那个问题**。Z4-0 专门把这一现场钉成**可判条件**（不成立就说明
//      "测试根本没复现用户场景"，此时 Z4-1 会退化成恒真 —— 与 A8 翻车同因）。
//   ⚠️ 适用范围（卡面 2026-09-21 修正后口径）：**浮层只加在原生分支** —— Web 侧浏览器**自带**
//   Web 下载已有浏览器反馈，避免重复提示。
//      反馈了？」）⇒ Z4-3 守「**Web 侧零变化**」（比原 A3 更强）。
//   ⚠️ Z4-1 的"可见"判据含三层，**缺一层就可能恒真**：元素存在 → `display !== none` →
//      **rect 非零**（`display:none` 的元素 `getBoundingClientRect()` 全 0，只判"落在视口内"必过）。
// ---------------------------------------------------------------------------
test('契约组 Z4：保存反馈必须落在当前视口内（多文件 + 滚到底部；浮层只加在原生分支）', async (t) => {
  const server = await startServer(ROOT);
  try {
    const chromium = await loadPlaywright();
    const browser = await launchBrowser(chromium);
    try {
      // 3 行已能装进视口（紧凑列表）⇒ 用 10 个文件制造"滚到底部"的现场（Z4 的前提）。
      const MULTI = ['sample.txt', 'sample.html', 'sample-truncated.txt', 'sample.xlsx', 'sample.txt', 'sample.html', 'sample-truncated.txt', 'sample.xlsx', 'sample.txt', 'sample.html'];
      const TXT_TOKEN = 'DOC2MD-TXT-OK-2026';
      const stubNative = (page, mode) =>
        page.evaluate((m) => {
          window.Capacitor = {
            getPlatform: () => 'android',
            Plugins: {
              Doc2mdNative: {
                saveText: (arg) =>
                  m === 'ok'
                    ? Promise.resolve({ filename: (arg && arg.filename) || 'x.md', bytes: 1 })
                    : Promise.reject(new Error('MediaStore insert returned null')),
              },
            },
          };
        }, mode);

      // 造现场：3 个文件 ⇒ 3 张卡（页面够长）⇒ 滚到底部
      const openMultiScrolled = async (page) => {
        await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
        await page.locator('input[type=file]').setInputFiles(MULTI.map((f) => nodePath.join(DATA, f)));
        await page.waitForFunction(
          (tok) => {
            for (const el of document.querySelectorAll('textarea, input, pre, code')) {
              if ((el.value || el.textContent || '').includes(tok)) return true;
            }
            return false;
          },
          TXT_TOKEN,
          { timeout: 30000 }
        );
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        await page.waitForTimeout(250);
      };
      const siteGeometry = (page) =>
        page.evaluate(() => {
          const s = document.querySelector('#status');
          const r = s ? s.getBoundingClientRect() : null;
          return {
            cards: document.querySelectorAll('#results .card').length,
            menuButtons: document.querySelectorAll('#results .row-menu-btn').length,
            scrollY: Math.round(window.scrollY),
            innerHeight: window.innerHeight,
            statusRect: r && { top: Math.round(r.top), bottom: Math.round(r.bottom) },
            statusInViewport: Boolean(r && r.bottom > 0 && r.top < window.innerHeight),
            statusText: (s || {}).textContent || '',
          };
        });
      const toastGeometry = (page) =>
        page.evaluate(() => {
          const el = document.querySelector('#toast');
          if (!el) return { exists: false };
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return {
            exists: true,
            text: el.textContent || '',
            display: cs.display,
            fontSize: parseFloat(cs.fontSize),
            position: cs.position,
            rect: { top: Math.round(r.top), bottom: Math.round(r.bottom), width: Math.round(r.width), height: Math.round(r.height) },
            innerHeight: window.innerHeight,
            nonEmpty: r.width > 0 && r.height > 0,
            fullyInViewport: r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight,
          };
        });

      // —— 现场 A：原生 + 写入成功 ——
      const ctxA = await browser.newContext({ acceptDownloads: true });
      const pA = await ctxA.newPage();
      await openMultiScrolled(pA);
      await stubNative(pA, 'ok');
      const rowA = pA.locator('#results .card').last();
      await rowA.locator('.row-menu-btn').waitFor({ state: 'visible', timeout: 10000 });
      const g0 = await siteGeometry(pA);

      await t.test('Z4-0 现场前提：3 个文件行 + 已滚到底部 ⇒ 旧载体 #status 确实已在视口外（把用户的抱怨钉成可判条件）', () => {
        assert.equal(g0.menuButtons, MULTI.length, `行菜单数=${g0.menuButtons}（期望 ${MULTI.length} —— 少于 3 就复现不出"多文件"现场）`);
        assert.ok(g0.scrollY > 0, `scrollY=${g0.scrollY}（期望 > 0 —— 页面没滚起来就什么都没证明）`);
        assert.equal(
          g0.statusInViewport,
          false,
          `#status 仍在视口内（rect=${JSON.stringify(g0.statusRect)} / innerHeight=${g0.innerHeight}）⇒ 现场不成立，Z4-1 会退化成恒真`
        );
      });

      await t.test('Z4-1 A10：点最后一张卡的「⬇ 下载 .md」⇒ 提示必须出现在当前视口内（用户无需滚动）', async () => {
        await clickRowMenuAction(pA, rowA, '下载 .md');
        await pA.waitForTimeout(600);
        const tg = await toastGeometry(pA);
        assert.ok(tg.exists, '视口内提示元素不存在 —— 反馈仍只在文档流顶部的 #status 里（用户滚下去就看不见）');
        assert.notEqual(tg.display, 'none', `提示元素 display=${tg.display}（存在但没显示 = 等于没反馈）`);
        assert.ok(tg.nonEmpty, `提示元素尺寸为 0（rect=${JSON.stringify(tg.rect)}）—— "存在"不等于"可见"`);
        assert.ok(
          tg.fullyInViewport,
          `提示未完全落在视口内：rect=${JSON.stringify(tg.rect)} / innerHeight=${tg.innerHeight}`
        );
        assert.ok(/已保存/.test(tg.text), `提示文案无成功回话，实际=${JSON.stringify(tg.text)}`);
      });

      await t.test('Z4-2 A10：提示字号不得低于可读下限（≥14px）', async () => {
        const tg = await toastGeometry(pA);
        assert.ok(tg.exists, '没有视口内提示元素（见 Z4-1）');
        assert.ok(tg.fontSize >= 14, `提示字号=${tg.fontSize}px（下限 14px）`);
      });

      // —— 现场 B：原生 + 写入失败（失败回话同样不能只在页面顶部）——
      const ctxB = await browser.newContext({ acceptDownloads: true });
      const pB = await ctxB.newPage();
      await openMultiScrolled(pB);
      await stubNative(pB, 'fail');
      const rowB = pB.locator('#results .card').last();
      await rowB.locator('.row-menu-btn').waitFor({ state: 'visible', timeout: 10000 });

      await t.test('Z4-4 A10：写入失败同样必须落在视口内（失败文案也不能只在页面顶部）', async () => {
        await clickRowMenuAction(pB, rowB, '下载 .md');
        await pB.waitForTimeout(600);
        const tg = await toastGeometry(pB);
        assert.ok(
          tg.exists && tg.fullyInViewport,
          `失败提示未落在视口内：${JSON.stringify(tg)}`
        );
        assert.ok(/保存失败/.test(tg.text), `提示文案无失败回话，实际=${JSON.stringify(tg.text)}`);
      });

      // —— 现场 C：Web（无 Capacitor）—— 浮层**不得**出现 ——
      const ctxC = await browser.newContext({ acceptDownloads: true });
      const pC = await ctxC.newPage();
      await openMultiScrolled(pC);
      const rowC = pC.locator('#results .card').last();
      await rowC.locator('.row-menu-btn').waitFor({ state: 'visible', timeout: 10000 });

      await t.test('Z4-3 回归闸：Web 分支零变化 —— 不出现浮层（浏览器自带下载完成反馈，再加一层 = 双重反馈）', async () => {
        const hasCap = await pC.evaluate(() => Boolean(window.Capacitor));
        assert.equal(hasCap, false, '浏览器环境不该有 window.Capacitor（有则本断言前提不成立）');
        const dlP = pC.waitForEvent('download', { timeout: 10000 }).catch(() => null);
        await clickRowMenuAction(pC, rowC, '下载 .md');
        const dl = await dlP;
        assert.ok(dl, '无 Capacitor 时点「下载 .md」没有产生 download 事件 —— Web 路径被浮层改动误伤');
        await pC.waitForTimeout(400);
        const tg = await toastGeometry(pC);
        assert.equal(tg.exists, false, `Web 侧出现了原生浮层（${JSON.stringify(tg.text)}）—— 一个动作两条成功反馈，用户已明确否掉`);
      });
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 Z5：`android/` 的 FileProvider **已退役**（卡 013 · A1）—— 先红
//   为什么要有这一组：`res/xml/file_paths.xml` 原本是 `<external-path path="." />` ⇒ 把**整个外部存储**
//   暴露给 FileProvider；而**全仓零调用者**（卡 012 §八 与卡 013 A1 两次独立复核）⇒ **"真正需要的
//   子路径" = 空集** ⇒ 唯一实现 = **删除**（`file_paths.xml` + manifest 里的 `<provider>`）。
//   ⚠️ **现有守卫都不覆盖它**：`G1` 只管 `assets/public/index.html`；`G2` 只解析 `<uses-permission>`
//   ⇒ 不补断言的话，**删前删后都"绿"** —— 那不叫守，那叫没有守（卡 013 `A1` 明文要求）。
//   ⚠️ 本组**在 CI 也能跑**：`android/` 的这两个文件是**入库**的，不依赖 APK / SDK / 构建产物
//   —— 这正是它放在**契约组**而不是放进 `tools/` 的原因（`G1`/`G3` 都因为要 APK 而进不了 CI）。
//   ⚠️ `Z5-3` 是**现场前提**（先红阶段即绿）：它证明"无人调用"仍然成立 —— 而这正是删除的依据。
// ---------------------------------------------------------------------------
test('契约组 Z5：android/ 的 FileProvider 已退役（卡 013 · A1）', async (t) => {
  const MAIN = nodePath.join(ROOT, 'android', 'app', 'src', 'main');
  const MANIFEST = nodePath.join(MAIN, 'AndroidManifest.xml');
  const FILE_PATHS = nodePath.join(MAIN, 'res', 'xml', 'file_paths.xml');

  await t.test('Z5-1 A1：res/xml/file_paths.xml 已删除（它原本把**整个外部存储**暴露给 FileProvider）', () => {
    assert.equal(
      fs.existsSync(FILE_PATHS),
      false,
      'file_paths.xml 仍存在 —— 卡 013 的 A1 唯一实现 = 删除（"收窄到真正需要的子路径"没有判定目标：无调用者）'
    );
  });

  await t.test('Z5-2 A1：AndroidManifest.xml 里不再声明 FileProvider 的 <provider>', () => {
    // ⚠️ 先**剥掉 XML 注释**再判：注释里出现 `<provider>` / `FileProvider` / `file_paths` 是**正常的**
    //    （删除处置就该在原位留一句"为什么删"）—— 不剥的话，这条断言会被**自己的说明文字**绊红。
    //    这一条是本轮现场踩到的：第一次 grep 合并后 manifest 时，我一度以为 `<provider>` 还在。
    const xml = fs.readFileSync(MANIFEST, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
    assert.ok(!/<provider\b/.test(xml), 'manifest 里仍有 <provider> 声明（本卡应删掉 FileProvider 那条）');
    assert.ok(!xml.includes('FileProvider'), 'manifest 里仍出现 FileProvider');
    assert.ok(!xml.includes('file_paths'), 'manifest 里仍引用 @xml/file_paths（文件已删 ⇒ 会编译失败）');
  });

  await t.test('Z5-3 现场前提（先红阶段即绿）：代码面零调用 —— 这是"可删"的依据', () => {
    const roots = [nodePath.join(MAIN, 'java'), nodePath.join(ROOT, 'src')];
    const hits = [];
    for (const r of roots) {
      if (!fs.existsSync(r)) continue;
      for (const rel of fs.readdirSync(r, { recursive: true })) {
        const p = nodePath.join(r, String(rel));
        if (!fs.statSync(p).isFile()) continue;
        const body = fs.readFileSync(p, 'utf8');
        if (/FileProvider|getUriForFile/.test(body)) hits.push(nodePath.relative(ROOT, p));
      }
    }
    assert.equal(
      hits.length,
      0,
      `仍有代码面调用（删之前必须复核"确实无人调用"，发现真有人用 ⇒ 停下来回报，别硬删）：${JSON.stringify(hits)}`
    );
  });
});

test('契约组 G9：xlsx 数值长尾的显示归一（渲染层；卡 007）—— 契约先红', async (t) => {
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message); // 基建缺失——如实红，非契约断言失败（见 CONTRACT.md §5）
      return;
    }
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      const fixtures = {
        // 长尾组：A/B 是"表示噪声"（卡面 A4 点名的两例）；C 是 16 位（本卡口径的一部分）；D 是 20 位整数（不许动）；E 幂等对照
        g9LongTail: g9Parts([
          { ref: 'A1', v: '34.200000000000003' },
          { ref: 'B1', v: '0.30000000000000004' },
          { ref: 'C1', v: '3.141592653589793' },
          { ref: 'D1', v: '12345678901234567890' },
          { ref: 'E1', v: '34.2' },
        ]),
        // 真精度/形态对照组：全部 ≤15 位 ⇒ 一字不变（含 1.0 / 0.0000001 / 1e-7 / 14 位）
        g9Plain: g9Parts([
          { ref: 'A1', v: '1' },
          { ref: 'B1', v: '1.5' },
          { ref: 'C1', v: '0.001' },
          { ref: 'D1', v: '482547666944' },
          { ref: 'E1', v: '1000000' },
          { ref: 'F1', v: '1.0' },
          { ref: 'G1', v: '0.0000001' },
          { ref: 'H1', v: '1e-7' },
          { ref: 'I1', v: '1.2345678901234' },
        ]),
        // 类型无关性：布尔 / 文本（**长得像长尾的文本也不许动**）/ 数值
        g9Types: g9Parts([
          { ref: 'A1', t: 'b', v: '1' },
          { ref: 'B1', isText: '文本 1.2345678901234567' },
          { ref: 'C1', v: '34.200000000000003' },
        ]),
        // 日期样式：A1 命中日期路径（不受本规则影响）；B1 同值但无样式 ⇒ 属数值、按规则归一
        g9Date: g9Parts([
          { ref: 'A1', s: '1', v: '46282.61273148148' },
          { ref: 'B1', v: '46282.61273148148' },
        ], true),
      };
      const recs = await page.evaluate(async (all) => {
        const F = window.fflate;
        const out = {};
        for (const key of Object.keys(all)) {
          const entries = {};
          for (const name of Object.keys(all[key])) entries[name] = F.strToU8(all[key][name]);
          const zip = F.zipSync(entries);
          const r = await window.__doc2md.convert(new File([zip], key + '.xlsx'));
          out[key] = {
            error: r.error ? String(r.error.message || r.error) : null,
            backend: r.meta && r.meta.backend,
            scanRows: r.meta && r.meta.scan ? r.meta.scan.rows : null,
            warnings: (r.meta && r.meta.warnings) || [],
            md: String(r.markdown || ''),
          };
        }
        return out;
      }, fixtures);

      const caseOf = (k) => {
        assert.equal(recs[k].error, null, `${k} convert 失败：${recs[k].error}`);
        return recs[k];
      };
      /** 单行 sheet 的表体（首行即表头 ⇒ 头行 + 分隔行） */
      const tableOf = (vals) => `| ${vals.join(' | ')} |\n| ${vals.map(() => '---').join(' | ')} |`;

      await t.test('G9-1 长尾归一：34.200000000000003→34.2 · 0.30000000000000004→0.3（逐字符）', () => {
        const md = caseOf('g9LongTail').md;
        assert.equal(
          md,
          '### Sheet: S1\n\n' + tableOf(['34.2', '0.3', '3.14159265358979', '12345678901234567890', '34.2']),
          `长尾未被归一（或归一闪失）：${JSON.stringify(md)}`
        );
      });

      await t.test('G9-2 护栏（真精度一律不动）：≤15 位的 9 例逐字符原样（含 1.0 / 0.0000001 / 1e-7 / 14 位）', () => {
        const md = caseOf('g9Plain').md;
        assert.equal(
          md,
          '### Sheet: S1\n\n' + tableOf(['1', '1.5', '0.001', '482547666944', '1000000', '1.0', '0.0000001', '1e-7', '1.2345678901234']),
          `真精度/形态被误改：${JSON.stringify(md)}`
        );
      });

      await t.test('G9-3 类型无关性：布尔与文本不动，同一张表里的数值照常归一', () => {
        const md = caseOf('g9Types').md;
        // ⚠️ 本断言**同时覆盖两种失败模式**（非数值被误改 / 数值未归一），故报错文案必须两种都点到 ——
        //    首版只写「非数值被误改」，在"关掉归一"的注入下会指向错误的方向（Linux 侧验收登记，2026-09-20）。
        //    **只改文案，断言条件一字未动。**
        assert.equal(
          md,
          '### Sheet: S1\n\n' + tableOf(['true', '文本 1.2345678901234567', '34.2']),
          `本格应同时满足「布尔/文本格原样」与「数值格归一为 34.2」两者之一被破坏即红（按 actual/expected 逐格判读）：${JSON.stringify(md)}`
        );
      });

      await t.test('G9-4 日期样式走日期路径（不受本规则影响）：序列号单元格出 ISO 日期、不含原序列号', () => {
        const md = caseOf('g9Date').md;
        // ⚠️ 只判**第 1 列**（同行的第 2 列是"同值但无样式"的对照，按规则归一是**预期行为** —— 首版断言扫了整行，
        //    曾因此"因错误原因变红"；断言语义未变，只修正了被扫的字段范围）
        const cols = (md.split('\n')[2] || '').split('|').map((s) => s.trim()).filter(Boolean);
        assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(cols[0]), `日期样式单元格未走日期路径：${JSON.stringify(cols[0])}`);
        assert.ok(!cols[0].includes('46282'), `日期样式单元格吐出了原始序列号：${JSON.stringify(cols[0])}`);
      });

      await t.test('G9-5 同值但无样式 ⇒ 属数值：46282.61273148148 → 46282.6127314815（第 16 位起为表示噪声）', () => {
        const md = caseOf('g9Date').md;
        const cols = (md.split('\n')[2] || '').split('|').map((s) => s.trim()).filter(Boolean);
        assert.equal(cols[1], '46282.6127314815', `无样式长尾未归一：${JSON.stringify(cols)}`);
      });

      await t.test('G9-6 渲染层生效但不改解析口径：backend/scan/warnings 与既有语义一致', () => {
        const rec = caseOf('g9LongTail');
        assert.equal(rec.backend, 'xlsx-self', `backend=${rec.backend}`);
        assert.equal(rec.scanRows, 1, `meta.scan.rows=${rec.scanRows}（期望 1 行）`);
        assert.deepEqual(rec.warnings, [], `warnings=${JSON.stringify(rec.warnings)}`);
      });
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 T45：文本通道三处更正（卡 045）—— `A.3` PDF 非 BMP 代理对 · `A.4` xlsx `<rPh>` 注音 · `A7.4` OLE2 分型
// 逐层核对输出文本和码点。
// 每条都能红——去掉对应实现即红：pdf.js 的 OCR 仲裁 / xlsx 的 `<rPh>` 跳过 / sniff 的 `ole2Subtype`。
// ⚠️ 真因登记（与卡面锚表给的"线索"不同，实测定位）：`A.3` **不是** `slice(-1)` 切碎代理对 ——
//    质量门 `needsOcr()`（`text.length < 10`）把 2 字符的有效文本层送进 OCR，OCR 的垃圾产出又**无条件顶掉**
//    文本层（V1 实测：`𠀀中` → `n`）。修法 = OCR 只在"有效字符数严格更多"时采纳。
// ---------------------------------------------------------------------------
test('契约组 T45：文本通道三处更正（卡 045）', async (t) => {
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message); // 基建缺失——如实红，非契约断言失败（见 CONTRACT.md §5）
      return;
    }
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      const conv = async (name) => {
        const b64 = fs.readFileSync(nodePath.join(DATA, name)).toString('base64');
        return page.evaluate(
          async (arg) => {
            const bytes = Uint8Array.from(atob(arg.b64), (ch) => ch.charCodeAt(0));
            return window.__doc2md.convert(new File([bytes], arg.name));
          },
          { b64, name }
        );
      };
      const sniffOf = async (name) => {
        const b64 = fs.readFileSync(nodePath.join(DATA, name)).toString('base64');
        return page.evaluate(
          async (arg) => {
            const bytes = Uint8Array.from(atob(arg.b64), (ch) => ch.charCodeAt(0));
            return window.__doc2md.sniff(bytes);
          },
          { b64 }
        );
      };

      // —— A.3：非 BMP 必须保住（V1/V2）；V3 不可还原但必须不静默 ——
      const v1 = await conv('sample-nonbmp-u20000.pdf');
      await t.test('T45-1 A.3 V1：产物含 U+20000（𠀀）且 BMP 对照「中」完好，不得降级成 ?', () => {
        const md = v1.markdown || '';
        assert.ok(
          md.includes('\u{20000}'),
          `产物缺 U+20000：${JSON.stringify(md)}（先红形态 = 被 OCR 垃圾替换成 "n"；真因见本组头注）`
        );
        assert.ok(md.includes('中'), `产物缺 BMP 对照「中」：${JSON.stringify(md)}`);
        assert.ok(!md.includes('?'), `产物出现 ?（U+003F）——可映射的非 BMP 不得降级：${JSON.stringify(md)}`);
      });
      const v2 = await conv('sample-nonbmp-tounicode.pdf');
      await t.test('T45-2 A.3 V2：含 U+20000 与 emoji U+1F600（ToUnicode 路径）', () => {
        const md = v2.markdown || '';
        assert.ok(md.includes('\u{20000}'), `产物缺 U+20000：${JSON.stringify(md)}`);
        assert.ok(md.includes('\u{1F600}'), `产物缺 U+1F600：${JSON.stringify(md)}`);
        assert.ok(md.includes('中'), `产物缺 BMP 对照「中」：${JSON.stringify(md)}`);
      });
      const v3 = await conv('sample-nonbmp-type0.pdf');
      await t.test('T45-3 A.3 V3：pdfjs 自身给孤立代理项 ⇒ 不要求还原，但必须「不静默」（warnings 非空）', () => {
        const w = (v3.meta && v3.meta.warnings) || [];
        assert.ok(
          w.length > 0,
          `V3 warnings 为空 = 静默（判据：不得只给垃圾产物而 warning 为空）——产物=${JSON.stringify(v3.markdown)}`
        );
      });

      // —— A.4：`<rPh>` 注音不得进正文 ——
      const rph = await conv('sample-rph-ruby.xlsx');
      await t.test('T45-4 A.4：注音不进正文（无 かんじ/とう/きょう、无「漢字かんじ」拼接），对照行与锚行必须在', () => {
        const md = rph.markdown || '';
        for (const ruby of ['かんじ', 'とう', 'きょう']) {
          assert.ok(!md.includes(ruby), `产物含注音「${ruby}」（rPh 内的 t 元素被当正文收走）：${JSON.stringify(md)}`);
        }
        assert.ok(!md.includes('漢字かんじ'), `出现注音与正文直接拼接：${JSON.stringify(md)}`);
        assert.ok(md.includes('漢字'), `正文「漢字」丢失（跳过 <rPh> 不得连正文一起跳）：${JSON.stringify(md)}`);
        assert.ok(md.includes('行1 无注音（对照）'), `对照行缺失（行1 无注音）：${JSON.stringify(md)}`);
        assert.ok(md.includes('RPH-ANCHOR-4'), `校验锚缺失：${JSON.stringify(md)}`);
      });

      // —— A7.4：OLE2 分型（不动 E5 枚举 ⇒ type 仍 doc，细分走 ole2Subtype）——
      const ole2Cases = [
        ['ole2-word.dat', 'word', '.docx'],
        ['ole2-excel.dat', 'excel', '.xlsx'],
        ['ole2-ppt.dat', 'ppt', '.pptx'],
        ['ole2-encrypted.dat', 'encrypted', null],
      ];
      for (const [name, sub, ext] of ole2Cases) {
        await t.test(`T45-5 A7.4 ${name}：ole2Subtype=${sub}${ext ? ' 且文案含 ' + ext : ''}（type 不得越出 E5 允许集合）`, async () => {
          const s = await sniffOf(name);
          assert.equal(s.type, 'doc', `type 必须是 doc（E5 允许集合只有 unknown/doc/ole2）：${JSON.stringify(s)}`);
          assert.equal(s.ole2Subtype, sub, `ole2Subtype=${JSON.stringify(s.ole2Subtype)}（期望 ${sub}）——须由 CFB 目录项流名判定（UTF-16LE 交错形态）`);
          const r = await conv(name);
          assert.ok(r.error, `OLE2 必须显式失败，不得当文本乱码「成功」：${JSON.stringify(r.error)}`);
          if (ext) {
            assert.ok(r.error.includes(ext), `文案未按子类型给出 ${ext}：${JSON.stringify(r.error)}`);
          }
        });
      }
      const o2 = await conv('sample-legacy-doc.doc');
      await t.test('T45-6 A6 回归：通用文案一字不退（合成件无流名 ⇒ unknown ⇒ 不加子类型提示）', () => {
        assert.ok(o2.error, `未显式失败：${JSON.stringify(o2.error)}`);
        assert.ok(o2.error.includes('另存为'), `文案不含「另存为」：${JSON.stringify(o2.error)}`);
        assert.ok(o2.error.includes('docx'), `文案不含「docx」：${JSON.stringify(o2.error)}`);
        assert.equal(
          o2.meta && o2.meta.ole2Subtype,
          'unknown',
          `合成件（魔数 + NUL，无流名）应判 unknown，实测 ${JSON.stringify(o2.meta && o2.meta.ole2Subtype)}`
        );
      });
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 Z6：门面骨架 —— 三 Tab / 首屏功能优先 / 页脚进「关于」/ 文件页空态 / safe-area（卡 056）
//   先红：改前 index.html 里 role="tablist" 命中 0 ⇒ Z6-0 必红；改后转绿。
//   ⚠️ 口径（写死，避免「测到 DOM 没测到人眼」）：
//     · 「首页不含版本号」= #panel-convert 的文本不含版本，且全页没有 <footer>（SPA 只有一份 DOM，
//       其余面板本来就含版本号 ⇒ 只能按【面板】判，⛔ 不能按整页文本判）
//     · 「无虚线拖放框」= #dropzone 的 computed border-style 不含 dashed（元素仍在：app.js 的接线挂在它上面）
//     · 「跟随系统是真监听」= 用 emulateMedia 翻系统色，按钮停在「跟随系统」时 data-theme 必须跟着变
// ---------------------------------------------------------------------------
test('契约组 Z6：门面骨架（三 Tab / 功能优先首屏 / 页脚进关于 / 文件空态 / safe-area）—— 卡 056 契约先红', async (t) => {
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  const src = fs.readFileSync(PAGE, 'utf8');

  await t.test('Z6-0 前置（先红断言）：底部导航 role="tablist" 存在且恰 3 个 tab、每 tab 有 aria-controls', () => {
    assert.match(src, /role="tablist"/, '源码没有 role="tablist" —— 三 Tab 骨架未落地（改前实测 0 命中）');
    const tabCount = (src.match(/role="tab"/g) || []).length;
    assert.equal(tabCount, 3, 'role="tab" 数量应为 3，实测 ' + tabCount);
    assert.match(src, /aria-controls="panel-convert"/, '缺 aria-controls="panel-convert"');
    assert.match(src, /aria-controls="panel-files"/, '缺 aria-controls="panel-files"');
    assert.match(src, /aria-controls="panel-settings"/, '缺 aria-controls="panel-settings"');
  });

  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message);
      return;
    }
    try {
      const ctx = await browser.newContext({ viewport: { width: 412, height: 892 } });
      const page = await ctx.newPage();
      const errs = [];
      page.on('pageerror', (e) => errs.push(String(e.message)));
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });

      await t.test('Z6-1 A2 三 Tab 可切换：aria-selected 与面板 visible 同步；键盘左右方向键可切；面板语义齐', async () => {
        const tabs = page.locator('[role="tab"]');
        assert.equal(await tabs.count(), 3, '底部导航不是 3 项');
        const labels = (await tabs.allTextContents()).map((s) => s.trim());
        assert.deepEqual(labels, ['转换', '文件', '设置'], 'Tab 文案应为 转换/文件/设置，实测 ' + JSON.stringify(labels));
        const state = () =>
          page.evaluate(() => {
            const t = [...document.querySelectorAll('[role="tab"]')];
            const p = [...document.querySelectorAll('[role="tabpanel"]')];
            return {
              sel: t.map((x) => x.getAttribute('aria-selected')),
              shown: p.map((x) => !x.hidden && getComputedStyle(x).display !== 'none'),
              ids: p.map((x) => x.id),
              labelled: p.map((x) => x.getAttribute('aria-labelledby')),
            };
          });
        /* 卡 068 · A5：Material fade-through（旧 90ms 出 → 新 210ms 进）；等面板动画全部结束再断言终态。 */
        const settle = () =>
          page.waitForFunction(
            () => {
              const panels = [...document.querySelectorAll('[role="tabpanel"]')];
              return (
                !document.querySelector('.tabpanel.leaving') &&
                panels.every((p) => p.getAnimations().length === 0) &&
                panels.filter((p) => !p.hidden && getComputedStyle(p).display !== 'none').length === 1
              );
            },
            null,
            { timeout: 3000 }
          );
        const s0 = await state();
        assert.deepEqual(s0.sel, ['true', 'false', 'false'], '初始应停在「转换」');
        assert.deepEqual(s0.shown, [true, false, false], '初始只应显示转换面板');
        assert.deepEqual(s0.ids, ['panel-convert', 'panel-files', 'panel-settings'], '面板 id 不符');
        assert.deepEqual(s0.labelled, ['tab-convert', 'tab-files', 'tab-settings'], '面板缺 aria-labelledby 或指向不对');

        await page.click('#tab-files');
        await settle();
        const s1 = await state();
        assert.deepEqual(s1.sel, ['false', 'true', 'false'], '点「文件」后 aria-selected 未同步');
        assert.deepEqual(s1.shown, [false, true, false], '点「文件」后面板 visible 未同步');
        /* 卡 068 · A5：入场动画结束后不得留下内联 opacity:0（否则新页“消失”） */
        assert.equal(
          await page.evaluate(() => +getComputedStyle(document.querySelector('.tabpanel.active')).opacity),
          1,
          '落定后当前面板 opacity ≠ 1（残留内联 opacity:0）'
        );

        /* 卡 068 闪烁回归（2026-11-19）：退场层必须保持**原 rect + display**。
         * 两个病根：① 去掉 .active 先重排（转换页 520→106 高、x 20→40）；
         * ② 先让新面板入场、再抓旧面板 rect —— 新面板在旧面板上方时会把旧 rect 推下去 520/357px。
         * 修法：先快照全部退场面板，再统一 fixed 退场，最后入场。这里同一任务内点击+读，避开 120ms 窗口。 */
        const pairs = [
          ['convert', 'files'], ['files', 'convert'], ['settings', 'files'],
          ['files', 'settings'], ['convert', 'settings'], ['settings', 'convert'],
        ];
        for (const [from, to] of pairs) {
          await page.click('#tab-' + from);
          await settle();
          const leaving = await page.evaluate(([f, t]) => {
            const old = document.getElementById('panel-' + f);
            const b = old.getBoundingClientRect();
            const first = old.firstElementChild;
            const cb = first && first.getBoundingClientRect();
            document.getElementById('tab-' + t).click();
            const cs = getComputedStyle(old);
            const a = old.getBoundingClientRect();
            const ca = first && first.getBoundingClientRect();
            return {
              before: [b.x, b.y, b.width, b.height].map((n) => +n.toFixed(1)),
              after: [a.x, a.y, a.width, a.height].map((n) => +n.toFixed(1)),
              childBefore: cb ? [cb.x, cb.y, cb.width, cb.height].map((n) => +n.toFixed(1)) : null,
              childAfter: ca ? [ca.x, ca.y, ca.width, ca.height].map((n) => +n.toFixed(1)) : null,
              display: cs.display,
              position: cs.position,
              pointerEvents: cs.pointerEvents,
              leaving: old.classList.contains('leaving'),
            };
          }, [from, to]);
          const dir = from + '→' + to;
          assert.ok(leaving.leaving, dir + '：切换当帧旧面板未进入 .leaving');
          assert.notEqual(leaving.display, 'none', dir + '：退场层被 display:none 吃掉（旧面板瞬间消失 ⇒ 空档闪烁）');
          assert.equal(leaving.position, 'fixed', dir + '：退场层未钉在视口原位（会被重排带动）');
          assert.equal(leaving.pointerEvents, 'none', dir + '：退场层会拦截点击');
          for (let i = 0; i < 4; i++) {
            assert.ok(Math.abs(leaving.before[i] - leaving.after[i]) <= 1.5, dir + '：退场层 rect 变了（布局塌陷/位移）：' + JSON.stringify(leaving));
          }
          /* 子内容也必须原地：fixed 会建 BFC，若子边距原本塌陷到面板外，内容会突然下移（设置页 22px）。 */
          if (leaving.childBefore) {
            for (let i = 0; i < 4; i++) {
              assert.ok(
                Math.abs(leaving.childBefore[i] - leaving.childAfter[i]) <= 1.5,
                dir + '：退场层子内容位移了（margin 塌陷变化）：' + JSON.stringify(leaving)
              );
            }
          }
          await settle();
        }
        await page.click('#tab-files');
        await settle();

        /* 卡 068 返修 R1：80–150ms 快切/打断不得闪白或两页同显。
         * 判据：退场面板 opacity 不得反升；可见且 >50% 不透明的面板 ≤1；落定后唯一目标。 */
        const fastSwitch = await page.evaluate(async () => {
          const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
          const panels = [...document.querySelectorAll('[role="tabpanel"]')];
          const click = (id) => document.getElementById(id).click();
          const sample = (gap) =>
            new Promise((resolve) => {
              const frames = [];
              const t0 = performance.now();
              const tick = () => {
                const t = performance.now() - t0;
                frames.push({
                  t: Math.round(t),
                  o: panels.map((p) => +getComputedStyle(p).opacity),
                  cls: panels.map((p) => p.className),
                  hidden: panels.map((p) => p.hidden),
                  disp: panels.map((p) => getComputedStyle(p).display),
                });
                if (t < 900) requestAnimationFrame(tick);
                else resolve(frames);
              };
              requestAnimationFrame(tick);
              click('tab-files');
              setTimeout(() => click('tab-settings'), gap);
            });
          const analyze = (frames) => {
            let maxVisible = 0;
            let leaveRises = 0;
            let blankMs = 0;
            let blankStart = null;
            for (let i = 1; i < frames.length; i++) {
              const cur = frames[i];
              const prev = frames[i - 1];
              maxVisible = Math.max(
                maxVisible,
                cur.o.filter((o, k) => !cur.hidden[k] && cur.disp[k] !== 'none' && o > 0.5).length,
              );
              for (let k = 0; k < cur.o.length; k++) {
                if (/leaving/.test(cur.cls[k]) && cur.o[k] - prev.o[k] > 0.05) leaveRises++;
              }
              const visMax = Math.max(0, ...cur.o.filter((o, k) => !cur.hidden[k] && cur.disp[k] !== 'none'));
              if (visMax <= 0.001) {
                if (blankStart === null) blankStart = cur.t;
              } else {
                if (blankStart !== null) blankMs = Math.max(blankMs, cur.t - blankStart);
                blankStart = null;
              }
            }
            if (blankStart !== null) blankMs = Math.max(blankMs, frames[frames.length - 1].t - blankStart);
            const last = frames[frames.length - 1];
            return {
              maxVisible,
              leaveRises,
              blankMs,
              visibleEnd: last.o.filter((o, k) => !last.hidden[k] && last.disp[k] !== 'none').length,
            };
          };
          const out = [];
          for (const gap of [80, 120, 150]) {
            click('tab-convert');
            await sleep(700);
            out.push({ gap, ...analyze(await sample(gap)) });
            await sleep(500);
          }
          return out;
        });
        for (const r of fastSwitch) {
          assert.equal(r.leaveRises, 0, '快切 ' + r.gap + 'ms：退场面板 opacity 反升（闪白/重影）—— ' + JSON.stringify(r));
          assert.ok(r.maxVisible <= 1, '快切 ' + r.gap + 'ms：两页同时不透明 —— ' + JSON.stringify(r));
          assert.ok(r.blankMs <= 34, '快切 ' + r.gap + 'ms：内容区全透明窗口 ' + r.blankMs + 'ms（>2 帧）—— ' + JSON.stringify(r));
          assert.equal(r.visibleEnd, 1, '快切 ' + r.gap + 'ms 落定后不是唯一目标面板 —— ' + JSON.stringify(r));
        }
        /* D6：重复点当前 Tab 不得整页淡出再淡入 */
        const reclickMin = await page.evaluate(async () => {
          const panel = document.getElementById('panel-files');
          document.getElementById('tab-files').click();
          await new Promise((r) => setTimeout(r, 700));
          const samples = [];
          const t0 = performance.now();
          await new Promise((resolve) => {
            const tick = () => {
              samples.push(+getComputedStyle(panel).opacity);
              if (performance.now() - t0 < 400) requestAnimationFrame(tick);
              else resolve();
            };
            document.getElementById('tab-files').click();
            requestAnimationFrame(tick);
          });
          return Math.min(...samples);
        });
        assert.ok(reclickMin >= 0.99, '重复点当前 Tab 时面板被淡出（最低 opacity=' + reclickMin + '）');

        /* 卡 068 返修 R8：跟随系统以原生 uiMode 为准（真机 WebView 的 mq 恒暗） */
        const themeWithNative = async (mq, nativeTheme) => {
          await page.emulateMedia({ colorScheme: mq });
          await page.waitForTimeout(120);
          return page.evaluate(async (theme) => {
            const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
            const prev = window.Capacitor;
            window.Capacitor = {
              Plugins: {
                Doc2mdNative: {
                  getSystemTheme: async () => ({ theme, uiMode: theme === 'dark' ? 33 : 17, isLightTheme: false }),
                },
              },
            };
            document.querySelector('[data-theme-set="system"]').click();
            await sleep(650);
            const out = { theme: document.documentElement.dataset.theme, mqLight: matchMedia('(prefers-color-scheme: light)').matches };
            window.Capacitor = prev;
            return out;
          }, nativeTheme);
        };
        const nativeLight = await themeWithNative('dark', 'light');
        assert.equal(nativeLight.theme, 'light', '原生 uiMode=light + mq=dark 时「跟随系统」未落浅色：' + JSON.stringify(nativeLight));
        const nativeDark = await themeWithNative('light', 'dark');
        assert.equal(nativeDark.theme, 'dark', '原生 uiMode=dark + mq=light 时「跟随系统」未落深色：' + JSON.stringify(nativeDark));
        /* 桥不可用（老 APK / mq 缺失）⇒ 回落 matchMedia */
        await page.emulateMedia({ colorScheme: 'light' });
        await page.waitForTimeout(120);
        const fallbackLight = await page.evaluate(async () => {
          const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
          const prev = window.Capacitor;
          delete window.Capacitor;
          document.querySelector('[data-theme-set="system"]').click();
          await sleep(650);
          const out = { theme: document.documentElement.dataset.theme, mqLight: matchMedia('(prefers-color-scheme: light)').matches, prev };
          window.Capacitor = prev;
          return out;
        });
        assert.equal(fallbackLight.theme, 'light', '无原生桥且 mq=light 时「跟随系统」未回落浅色：' + JSON.stringify(fallbackLight));
        await page.emulateMedia({ colorScheme: 'dark' });
        await page.waitForTimeout(120);
        const fallbackDark = await page.evaluate(async () => {
          const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
          delete window.Capacitor;
          document.querySelector('[data-theme-set="system"]').click();
          await sleep(650);
          return { theme: document.documentElement.dataset.theme, mqLight: matchMedia('(prefers-color-scheme: light)').matches };
        });
        assert.equal(fallbackDark.theme, 'dark', '无原生桥且 mq=dark 时「跟随系统」未回落深色：' + JSON.stringify(fallbackDark));
        /* R8 竞态：system 请求未返回时点「浅色」，旧请求不得覆盖最新选择 */
        const themeRace = await page.evaluate(async () => {
          const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
          const prev = window.Capacitor;
          let reply = null;
          window.Capacitor = {
            Plugins: {
              Doc2mdNative: {
                getSystemTheme: () => new Promise((resolve) => { reply = () => resolve({ theme: 'dark' }); }),
                addListener: () => Promise.resolve({ remove: () => {} }),
              },
            },
          };
          const click = (choice) => document.querySelector('[data-theme-set="' + choice + '"]').click();
          const read = () => ({
            theme: document.documentElement.dataset.theme,
            selected: document.querySelector('[data-theme-set][aria-pressed="true"]')?.dataset.themeSet,
            stored: localStorage.getItem('doc2md-theme'),
          });
          click('system');
          await sleep(80);
          const pending = typeof reply === 'function';
          click('light');
          await sleep(40);
          const before = read();
          if (reply) reply();
          await sleep(120);
          const after = read();
          window.Capacitor = prev;
          return { pending, before, after };
        });
        assert.ok(themeRace.pending, '主题竞态探针前提不成立（原生请求未挂起）');
        assert.equal(themeRace.after.theme, 'light', '延迟的 system 请求覆盖了最新浅色：' + JSON.stringify(themeRace));
        assert.equal(themeRace.after.selected, 'light', '主题按钮选择被延迟请求改回 system：' + JSON.stringify(themeRace));
        assert.equal(themeRace.after.stored, 'light', 'localStorage 被延迟请求覆盖：' + JSON.stringify(themeRace));
        /* R8 推送乱序：手选深色时点跟随系统，旧查询回包不得覆盖先到的 light 推送 */
        await page.context().addInitScript(() => {
          localStorage.setItem('doc2md-theme', 'dark');
          window.auditNative = { current: 'dark' };
          window.Capacitor = {
            Plugins: {
              Doc2mdNative: {
                addListener: (event, handler) => {
                  if (event === 'systemThemeChanged') window.auditNative.notify = handler;
                  return Promise.resolve({ remove() {} });
                },
                getSystemTheme: () => {
                  const snapshot = window.auditNative.current;
                  return new Promise((resolve) => { window.auditNative.finish = () => resolve({ theme: snapshot }); });
                },
              },
            },
          };
        });
        const pushPage = await page.context().newPage();
        await pushPage.goto(page.url(), { waitUntil: 'domcontentloaded' });
        await pushPage.waitForTimeout(300);
        await pushPage.emulateMedia({ reducedMotion: 'reduce' });
        await pushPage.click('#tab-settings');
        const pushRace = await pushPage.evaluate(async () => {
          const read = () => ({ theme: document.documentElement.dataset.theme, selection: localStorage.getItem('doc2md-theme') });
          document.querySelector('[data-theme-set="system"]').click();
          const pending = typeof window.auditNative.finish === 'function';
          window.auditNative.current = 'light';
          window.auditNative.notify({ theme: 'light' });
          const afterPush = read();
          window.auditNative.finish();
          await new Promise((r) => setTimeout(r, 80));
          return { pending, afterPush, afterReply: read() };
        });
        await pushPage.close();
        assert.ok(pushRace.pending, '推送乱序探针前提不成立（查询未挂起）');
        assert.equal(pushRace.afterReply.theme, 'light', '先到的 light 推送被旧查询 dark 覆盖：' + JSON.stringify(pushRace));
        assert.equal(pushRace.afterReply.selection, 'system', '推送乱序后选择不是 system：' + JSON.stringify(pushRace));
        await page.emulateMedia({ colorScheme: null });

        await page.focus('#tab-files');
        await page.keyboard.press('ArrowRight');
        await settle();
        const s2 = await state();
        assert.deepEqual(s2.sel, ['false', 'false', 'true'], '方向键 → 未切到「设置」');
        await page.keyboard.press('ArrowLeft');
        await settle();
        const s3 = await state();
        assert.deepEqual(s3.sel, ['false', 'true', 'false'], '方向键 ← 未切回「文件」');

        /* 卡 068 · A5：单枚胶囊覆盖「图标 + 标签」，几何对齐当前 Tab（不是三等分硬编码）。
         * 胶囊本身 280ms 横移（卡面要求），等它落定再量几何。 */
        await page.waitForTimeout(320);
        const marker = await page.evaluate(() => {
          const m = document.getElementById('navMarker').getBoundingClientRect();
          const t = document.querySelector('#tab-files').getBoundingClientRect();
          return { mw: m.width, mx: m.left, tw: t.width, tx: t.left, count: document.querySelectorAll('#navMarker').length };
        });
        assert.equal(marker.count, 1, '导航胶囊不是单枚（#navMarker 数量=' + marker.count + '）');
        assert.ok(Math.abs(marker.mw - (marker.tw - 4)) <= 1.5, '胶囊宽度未覆盖当前 Tab：' + JSON.stringify(marker));
        assert.ok(Math.abs(marker.mx - (marker.tx + 2)) <= 1.5, '胶囊左缘未对齐当前 Tab：' + JSON.stringify(marker));
        assert.deepEqual(errs, [], '页面有 JS 错误：' + JSON.stringify(errs));
      });

      await t.test('Z6-2 A3 首屏无 hero：无居中大标题 / 无徽章胶囊 / 无虚线框；主操作是选择文档卡片（卡 069 · R5 起首页无「上次转换」块）', async () => {
        await page.click('#tab-convert');
        const hero = await page.evaluate(() => {
          const conv = document.getElementById('panel-convert');
          const dz = document.getElementById('dropzone');
          return {
            appbarTitle: (document.querySelector('.appbar h1') || {}).textContent || '',
            headerInPanel: conv.querySelectorAll('header h1').length,
            badges: document.querySelectorAll('.badges, .badge').length,
            borderStyle: getComputedStyle(dz).borderTopStyle,
            pickerText: dz.textContent.replace(/\s+/g, ' ').trim(),
            dzTop: dz.getBoundingClientRect().top,
            dzHeight: Math.round(dz.getBoundingClientRect().height),
            legacyLast: document.querySelector('.sect-last, #lastTitle, #lastEmpty'),
          };
        });
        assert.equal(hero.appbarTitle, '文转MD助手', 'app bar 标题应为「文转MD助手」，实测 ' + hero.appbarTitle);
        assert.equal(hero.headerInPanel, 0, '转换面板里仍有 hero 大标题');
        assert.equal(hero.badges, 0, '仍有胶囊徽章（.badges/.badge）');
        assert.ok(!hero.borderStyle.includes('dashed'), '#dropzone 仍是虚线框（border-style=' + hero.borderStyle + '）');
        assert.ok(hero.pickerText.includes('选择文档'), '主操作卡片缺「选择文档」，实测 ' + hero.pickerText);
        assert.ok(hero.pickerText.includes('PDF'), '选择卡片缺格式说明，实测 ' + hero.pickerText);
        assert.ok(hero.pickerText.includes('50 MB'), '选择卡片缺文件大小限制，实测 ' + hero.pickerText);
        assert.ok(hero.dzHeight < 200, '选择卡片高度=' + hero.dzHeight + 'px（应 <200，不能占满首屏）');
        /* 卡 069 · R5 断言过户（2026-11-19 设计约定：推翻 2026-10-18（二）§1「保留上次转换」/
         * §2「点它跳文件页」，整体去掉该块）⇒ 块本身已不存在。
         * 原判据 ①「缺「上次转换」区块」与 ②「选择卡沉底在其下」——对象都已不存在 ⇒ 逐条作废；
         * 其余判据（无 hero / 无徽章 / 非虚线 / 文案 / 高度 <200）原样保留、一条未放宽；
         * 另补一条反向判据：该块**不得**回来（静默恢复 = 红）。 */
        assert.equal(hero.legacyLast, null, '「上次转换」块（.sect-last / #lastTitle / #lastEmpty）又出现了');
      });

      await t.test('Z6-3 A4 页脚信息从首页移除、只在「设置 › 关于」：无 footer；转换面板不含版本/许可；关于含版本', async () => {
        const { version } = JSON.parse(fs.readFileSync(nodePath.join(ROOT, 'package.json'), 'utf8'));
        const r = await page.evaluate((versionText) => {
          const conv = (document.getElementById('panel-convert') || {}).textContent || '';
          const set = (document.getElementById('panel-settings') || {}).textContent || '';
          return {
            footers: document.querySelectorAll('footer').length,
            convVersion: conv.includes(versionText),
            convLicense: /许可|MIT/.test(conv),
            setVersion: set.includes(versionText),
            setLicense: /MIT|许可/.test(set),
            setAbout: set.includes('关于'),
          };
        }, `v${version}`);
        assert.equal(r.footers, 0, '页面里仍有 <footer>（页脚信息应搬进「设置 › 关于」）');
        assert.equal(r.convVersion, false, '转换面板仍含版本号');
        assert.equal(r.convLicense, false, '转换面板仍含许可声明');
        assert.equal(r.setVersion, true, '「关于」缺版本号（A4 的正证据）');
        assert.equal(r.setLicense, true, '「关于」缺许可信息');
        assert.equal(r.setAbout, true, '设置页缺「关于」组');
      });

      await t.test('Z6-4 A5 文件页空态壳：空态文案 + 「去转换」跳回转换；⛔ 不放假数据', async () => {
        await page.click('#tab-files');
        const empty = await page.evaluate(() => {
          const box = document.getElementById('filesEmpty');
          return {
            visible: !!box && getComputedStyle(box).display !== 'none',
            text: (box || {}).textContent || '',
            cards: document.querySelectorAll('#panel-files .card').length,
          };
        });
        assert.equal(empty.visible, true, '文件页空态不可见');
        assert.ok(empty.text.includes('还没有转换记录'), '空态缺文案，实测 ' + JSON.stringify(empty.text.replace(/\s+/g, ' ')));
        assert.equal(empty.cards, 0, '文件页出现了卡片（假数据）——列表渲染归后续卡');
        await page.click('#goConvert');
        const back = await page.evaluate(() => ({
          sel: document.getElementById('tab-convert').getAttribute('aria-selected'),
          shown: !document.getElementById('panel-convert').hidden,
        }));
        assert.equal(back.sel, 'true', '「去转换」没有把 Tab 切回转换');
        assert.equal(back.shown, true, '「去转换」后转换面板仍不可见');
        // 卡 060 / 2-5 口径更新：空态三分（改前只有一句「当前版本不保存历史」）。
        const states = await page.evaluate(() => ({
          cleared: document.getElementById('filesEmptyCleared').hidden,
          search: document.getElementById('searchPage').hidden,
          error: document.getElementById('filesError').hidden,
        }));
        assert.equal(states.cleared, true, '「已清除」空态不应在从未转换时出现');
        assert.equal(states.search, true, '全屏搜索页默认应关闭');
        assert.equal(states.error, true, '读取失败空态不应在正常读取时出现');
      });

      await t.test('Z6-5 A6 设置四组齐 + 外观三档 + 「跟随系统」是真监听（emulateMedia 翻系统色必须生效）', async () => {
        await page.click('#tab-settings');
        const groups = await page.evaluate(() => {
          const set = (document.getElementById('panel-settings') || {}).textContent || '';
          return {
            four: ['外观', '历史', '反馈', '关于'].filter((k) => set.includes(k)),
            themeBtns: document.querySelectorAll('[data-theme-set]').length,
          };
        });
        assert.deepEqual(groups.four, ['外观', '历史', '反馈', '关于'], '设置页四组缺项，实测 ' + JSON.stringify(groups.four));
        assert.equal(groups.themeBtns, 3, '外观档位不是 3 个');

        await page.click('[data-theme-set="system"]');
        await page.emulateMedia({ colorScheme: 'light' });
        await page.waitForTimeout(120);
        assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light', '跟随系统：系统转浅色后未跟随（不是真监听）');
        await page.emulateMedia({ colorScheme: 'dark' });
        await page.waitForTimeout(120);
        assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark', '跟随系统：系统转深色后未跟随');

        await page.click('[data-theme-set="light"]');
        await page.waitForTimeout(120);
        assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light', '选「浅色」后主题未落定');
        await page.emulateMedia({ colorScheme: 'dark' });
        await page.waitForTimeout(120);
        assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light', '选「浅色」后仍被系统色覆盖（选择未固定）');
        // 卡 060 / 2-5：设置「历史」组必须有保留开关 + 清除入口（不再是禁用占位）。
        const hist = await page.evaluate(() => ({
          hasSwitch: Boolean(document.getElementById('keepHistorySwitch')),
          hasClear: Boolean(document.getElementById('clearHistoryBtn')),
          switchRole: document.getElementById('keepHistorySwitch')
            ? document.getElementById('keepHistorySwitch').getAttribute('role')
            : '',
        }));
        assert.equal(hist.hasSwitch, true, '设置「历史」组缺保留开关');
        assert.equal(hist.hasClear, true, '设置「历史」组缺清除记录入口');
        assert.equal(hist.switchRole, 'switch', '保留开关缺 role=switch（a11y）');
      });

      await t.test('Z6-6 A7 safe-area 基础（★先剥 HTML/CSS 注释再判 + 注释不能顶替真 CSS 的负例）', () => {
        /* 卡 057 · 返工 R2（对抗测试 F4/P2）：原断言直接读 index.html 原文，
         * 而文件里的 CSS 注释本身写着 env(safe-area-inset-*) ⇒ 「删掉真 CSS、只留注释」也能绿。
         * 修法：先剥注释再判；并现场构造负例证明"只留注释"会被抓到。 */
        const stripComments = (s) => s.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
        const bare = stripComments(src);
        assert.match(bare, /name="viewport"[^>]*viewport-fit=cover/, 'viewport 缺 viewport-fit=cover（剥注释后）');
        assert.match(bare, /env\(safe-area-inset-top/, 'CSS 未使用 env(safe-area-inset-top)（剥注释后）');
        assert.match(bare, /env\(safe-area-inset-bottom/, 'CSS 未使用 env(safe-area-inset-bottom)（剥注释后）');
        assert.ok(!/--status-bar-height:\s*30px|padding-top:\s*30px/.test(bare), '出现硬编码的 30px 状态栏高度（该值应来自原生 inset）');

        // 负例 A（对真实产物）：删掉真正的 --safe-top 声明 ⇒ 剥注释后必须**不再**匹配
        const removed = src.replace(/--safe-top:\s*max\([^;]+;/, '');
        assert.notEqual(removed, src, '负例构造失败：index.html 里找不到 --safe-top 的 max(env(...), ...) 声明');
        assert.ok(!stripComments(removed).includes('env(safe-area-inset-top'), '负例不成立：删掉真 CSS 后仍匹配 env(safe-area-inset-top)');

        // 负例 B（对"剥注释"这一层本身）：构造「只有注释、没有真 CSS」的样本
        //   ⇒ 不剥注释时会被误判为通过；剥完必须不匹配。
        const fakeOnlyComment = '<style>/* --safe-top: max(env(safe-area-inset-top, 0px), var(--safe-area-inset-top, 0px)); */</style>';
        assert.ok(fakeOnlyComment.includes('env(safe-area-inset-top'), '负例 B 构造失败');
        assert.ok(!stripComments(fakeOnlyComment).includes('env(safe-area-inset-top'), '剥注释器失效：注释里的"实现"被当成了真实现（F4 的攻击面）');
      });


      await t.test('Z6-7 A6+ 主题切换走「圆形揭幕」：startViewTransition 被调用且有 ::view-transition-new(root) 动画', async () => {
        await page.click('#tab-settings');
        const vt = await page.evaluate(() => {
          const has = typeof document.startViewTransition === 'function';
          window.__vtCalls = 0;
          if (has) {
            const orig = document.startViewTransition.bind(document);
            document.startViewTransition = (cb) => { window.__vtCalls += 1; return orig(cb); };
          }
          return { has };
        });
        if (!vt.has) {
          // 老内核没有这个 API ⇒ 断言「优雅降级」而不是假装通过
          await page.click('[data-theme-set="dark"]');
          await page.waitForTimeout(120);
          assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark', '没有 View Transitions 时主题切换也不能失效');
          return;
        }
        await page.click('[data-theme-set="dark"]');
        await page.waitForTimeout(150);
        const r = await page.evaluate(() => {
          const anims = document.getAnimations ? document.getAnimations() : [];
          return {
            calls: window.__vtCalls,
            pseudo: anims.filter((a) => a.effect && a.effect.pseudoElement).map((a) => a.effect.pseudoElement),
            theme: document.documentElement.dataset.theme,
          };
        });
        assert.equal(r.calls, 1, '主题切换没有走 startViewTransition（圆形揭幕缺失）');
        assert.ok(r.pseudo.includes('::view-transition-new(root)'), '没有 ::view-transition-new(root) 的动画（圆幕没上场）：' + JSON.stringify(r.pseudo));
        assert.equal(r.theme, 'dark', '揭幕动画没把主题落定');
      });

      await t.test('Z6-8 反馈组「错误报告」= 导出诊断日志（.log）：含版本与事件，⛔ 不含文件名/路径', async () => {
        const [dl] = await Promise.all([
          page.waitForEvent('download', { timeout: 8000 }),
          page.click('#exportLog'),
        ]);
        const file = await dl.path();
        const txt = fs.readFileSync(file, 'utf8');
        const name = dl.suggestedFilename();
        assert.match(name, /^doc2md-\d{8}-\d{6}\.log$/, '日志文件名不是 doc2md-<yyyyMMdd>-<HHmmss>.log：' + name);
        assert.ok(txt.includes('doc2md 诊断日志'), '日志缺标题');
        assert.ok(/version=doc2md v\d/.test(txt), '日志缺版本行');
        assert.ok(txt.includes('--- 事件 ---'), '日志缺事件段');
        assert.ok(/env viewport=\d+x\d+/.test(txt), '日志缺视口（环境行）');
        for (const leak of ['sample.txt', 'sample.html', 'C:\\', 'Download/']) {
          assert.ok(!txt.includes(leak), '日志里出现了不该有的内容（文件名/路径）：' + leak);
        }
      });

      await t.test('Z6-9 多选转换：结果出现时不再逐条滚动 —— 一批只定位一次（scrollIntoView 调用数 = 1）', async () => {
        await page.click('#tab-convert');
        await page.evaluate(() => {
          window.__siv = 0;
          const orig = Element.prototype.scrollIntoView;
          Element.prototype.scrollIntoView = function (...a) {
            window.__siv += 1;
            return orig.apply(this, a);
          };
        });
        await page.setInputFiles('input[type=file]', [
          nodePath.join(DATA, 'sample.txt'),
          nodePath.join(DATA, 'sample.html'),
          nodePath.join(DATA, 'sample.xlsx'),
        ]);
        await page.waitForFunction(
          () => /完成：/.test((document.querySelector('#status') || {}).textContent || ''),
          { timeout: 20000 }
        );
        await page.waitForTimeout(400);
        const r = await page.evaluate(() => ({ siv: window.__siv, cards: document.querySelectorAll('#results .card').length }));
        assert.ok(r.cards >= 3, '批量结果卡片不足（前置不成立）：' + r.cards);
        assert.ok(r.siv <= 1, '批量转换期间 scrollIntoView 被调用了 ' + r.siv + ' 次（应 ≤1：0 = 末行已在视口，1 = 一批结束仅定位一次；⛔ 不得逐条滚）');
      });


      await t.test('Z6-10 卡片外观统一：设置页行分组由 .list 容器裁圆角（行自身不得带边框/圆角）', async () => {
        await page.click('#tab-settings');
        const r = await page.evaluate(() => {
          const lists = [...document.querySelectorAll('#panel-settings .list')];
          const rows = [...document.querySelectorAll('#panel-settings .row')];
          const orphan = rows.filter((x) => !x.closest('.list')).length;
          const rowBad = rows
            .filter((x) => {
              const cs = getComputedStyle(x);
              const radii = [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomLeftRadius, cs.borderBottomRightRadius];
              const widths = [cs.borderTopWidth, cs.borderLeftWidth, cs.borderRightWidth];
              return radii.some((v) => v !== '0px') || widths.some((v) => v !== '0px');
            })
            .map((x) => ((x.querySelector('.row-name') || {}).textContent || '?').trim());
          return { lists: lists.length, rows: rows.length, orphan, rowBad, rad: lists.map((x) => getComputedStyle(x).borderTopLeftRadius) };
        });
        assert.ok(r.lists >= 3, '设置页行分组容器不足（应为 历史/反馈/关于 各一个）：' + r.lists);
        assert.equal(r.orphan, 0, '有行不在 .list 容器里（会各自吃 UA 边框与圆角）：' + r.orphan);
        assert.deepEqual(r.rowBad, [], '这些行自带边框或圆角（应由容器裁，行自身一律 0）：' + JSON.stringify(r.rowBad));
        for (const v of r.rad) assert.notEqual(v, '0px', '分组容器缺圆角：' + v);
      });


      await t.test('Z6-11 monochrome / Splash 不得来自默认模板（对抗测试 F1/P0 守卫）', (t) => {
        const RES = nodePath.join(ROOT, 'android', 'app', 'src', 'main', 'res');
        const byteMismatches = [];
        const diagnostics = [];
        const checkBytes = (file, expected) => {
          let bytes;
          try {
            bytes = fs.readFileSync(nodePath.join(RES, file));
          } catch (e) {
            byteMismatches.push(`${file} SHA256 无法计算（${e.code ?? e.message}）`);
            return null;
          }
          const actual = crypto.createHash('sha256').update(bytes).digest('hex');
          if (actual !== expected) byteMismatches.push(`${file} SHA256 实测 ${actual}，冻结值 ${expected}`);
          return bytes;
        };
        const diagnose = (check) => {
          try {
            check();
          } catch (e) {
            diagnostics.push(e.message);
          }
        };

        // 深夜天青 V：冻结五档前景、两条单色路径与双主题启动图。
        const monoFile = 'drawable/ic_launcher_monochrome.xml';
        const monoBytes = checkBytes(monoFile, 'afd8af0cc3c0707e594d29a8ee19b9ec8ece31ccd27ce23c3bfeac5e41ef3cae');
        const foregroundHashes = {
          mdpi: 'ea9d71bd8db60b26e2c10b1b9dee7119b01e5bf88942ec2f44e17ed9c40527e5',
          hdpi: '367b3213860927e9fab58b68ab18b7ce8af9579bd68893c3412978dce2e4997d',
          xhdpi: '35f682bb9770d5b245d42777a49fe8f68e17ef1bfe8b03202f3d50709c49843c',
          xxhdpi: '482c959b9a88806e22aa3385ae366c2926f7f85bde5def7a2ad02806b814a002',
          xxxhdpi: '6de779b64db24effd38a41dd49d1e5404e7f9ecb529efcd1897b942d91d22c7c',
        };
        for (const [density, expected] of Object.entries(foregroundHashes)) {
          checkBytes(`mipmap-${density}/ic_launcher_foreground.png`, expected);
        }
        checkBytes('drawable/ic_splash_mark.xml', 'ad9f467f13b19296e0d2a6e675559e1c8e5330678cf1e90fd192d09dee05938c');
        checkBytes('drawable-night-nodpi/ic_splash_mark.png', '7fabc2f46bd9bc393e7df8786fae166a5219783e2dbcccbcffa7193118c1cc4a');

        // 先收集诊断，确保字节锁和旧断言同时失败时也能看到所有线索。
        const legacy = nodePath.join(RES, 'drawable-v24', 'ic_launcher_foreground.xml');
        diagnose(() => assert.equal(fs.existsSync(legacy), false, '机器人模板 drawable-v24/ic_launcher_foreground.xml 仍存在（会被 @drawable 命中，再次变成机器人）'));

        diagnose(() => assert.ok(fs.existsSync(nodePath.join(RES, monoFile)), 'monochrome 矢量不存在'));
        if (monoBytes) {
          const mono = monoBytes.toString('utf8');
          for (const sig of ['M66.94,46.02', '62.94,56.92', '45.06,56.92']) {
            diagnose(() => assert.ok(!mono.includes(sig), 'monochrome 含机器人路径特征（默认模板残留）：' + sig));
          }
          const paths = Array.from(mono.matchAll(/android:pathData="([^"]+)"/g), (m) => m[1].trim().replace(/\s+/g, ' '));
          diagnose(() => assert.deepEqual(paths.map((p) => p.length), [495, 131]));
          diagnose(() => assert.deepEqual(paths, [
            'M 30.2,71.92 V 38.6 C 30.2,35.52 31.46,33.56 33.28,32.44 C 35.24,31.18 37.62,30.41 40,30.2 C 41.68,30.06 43.08,31.04 44.06,32.44 L 54,46.44 L 63.94,32.44 C 64.92,31.04 66.32,30.06 68,30.2 C 70.38,30.41 72.76,31.18 74.72,32.44 C 76.54,33.56 77.8,35.52 77.8,38.6 V 71.92 C 77.8,76.26 75.98,77.8 72.06,77.8 C 68.14,77.8 66.32,76.26 66.32,71.92 V 47.84 L 55.82,63.52 C 54.84,64.85 53.16,64.85 52.18,63.52 L 41.68,47.84 V 71.92 C 41.68,76.26 39.86,77.8 35.94,77.8 C 32.02,77.8 30.2,76.26 30.2,71.92 Z',
            'M 45.46,66.04 L 52.53,69.47 C 53.51,69.96 54.49,69.96 55.47,69.47 L 62.54,66.04 L 55.33,77.24 C 54.7,78.22 53.3,78.22 52.67,77.24 Z',
          ], 'monochrome 两条路径须与深夜天青 V 一致'));
        }

        for (const f of ['values', 'values-night']) {
          diagnose(() => {
            const styles = fs.readFileSync(nodePath.join(RES, f, 'styles.xml'), 'utf8');
            diagnose(() => assert.ok(!/@drawable\/ic_launcher_foreground</.test(styles), f + '/styles.xml 的 Splash 仍引用 @drawable/ic_launcher_foreground（会命中模板）'));
            diagnose(() => assert.ok(!/@mipmap\/ic_launcher_foreground</.test(styles), f + '/styles.xml 的 Splash 仍引用 108dp 栅格 @mipmap/ic_launcher_foreground（会放大 2.67× 发虚）'));
            diagnose(() => assert.match(styles, /windowSplashScreenAnimatedIcon">@drawable\/ic_splash_mark</, f + '/styles.xml 的 Splash 没有引用专用双主题矢量 @drawable/ic_splash_mark'));
          });
        }

        for (const message of diagnostics) t.diagnostic(message);
        assert.equal(byteMismatches.length, 0, 'Z6-11 图标字节冻结不一致\n' + byteMismatches.join('\n'));
        assert.equal(diagnostics.length, 0, 'Z6-11 图标诊断断言失败\n' + diagnostics.join('\n'));
      });

      await ctx.close();
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 Z7：Markdown 渲染预览（卡 058）—— 先红
//   口径（卡面 A2-A13）：
//   · 默认渲染；切原始后 textarea.md 与源文本逐字一致；再切回渲染结果一致；空文本空态
//   · renderMarkdown / mountPreview 是唯一入口；ui.js 不得直接调用 marked/DOMPurify
//   · XSS 语料 >=8 条全消毒；DOMPurify 必须在链路上（spy 计数）
//   · 外链/相对/file 图片不发请求，显示占位；data:image base64 可显示，>2MB 拒绝并提示
//   · 1MB 渲染耗时给数字；>500ms 必须自带截断并明示
//   · SW v5 PRECACHE 含两库；offline 重载后预览可用
// ---------------------------------------------------------------------------
const XSS_CORPUS = [
  ['script', '<script>window.__xss=1</script>'],
  ['img-onerror', '<img src="x" onerror="window.__xss=1">'],
  ['js-link', '[x](javascript:window.__xss=1)'],
  ['iframe', '<iframe src="https://example.com"></iframe>'],
  ['svg-onload', '<svg onload="window.__xss=1"></svg>'],
  ['data-html-link', '[x](data:text/html,<script>alert(1)</script>)'],
  ['style-inject', '<style>body{display:none}</style>'],
  ['event-case', '<img src="x" OnErRoR="window.__xss=1">'],
];
const PNG_1PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function assertNoDangerous(html) {
  const bad = [];
  if (/<script\b/i.test(html)) bad.push('script');
  if (/<iframe\b/i.test(html)) bad.push('iframe');
  if (/<style\b/i.test(html)) bad.push('style');
  if (/\son[a-z]+\s*=/i.test(html)) bad.push('on*=');
  if (/javascript:/i.test(html)) bad.push('javascript:');
  if (/<svg\b/i.test(html)) bad.push('svg');
  assert.deepEqual(bad, [], '输出含危险面 ' + JSON.stringify(bad) + '：' + html.slice(0, 240));
}
function hasRemoteImg(html) {
  return /<img[^>]+src=["']?(?:https?:|file:|\/\/)/i.test(html);
}
function stripJsComments(s) {
  return s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

/** R2/A15 代表性夹具：≥5,000 个块级节点（段落/列表/表格/标题 + 链接/加粗/代码/删除线）。
 *  每个块带唯一 token DOC2MD-R2-<i>，用于「续渲染后全文完整」计数。 */
function buildRealMarkdownFixture(targetChars) {
  const filler =
    '这是用于代表性性能测试的中文段落，包含**加粗**、\u0060代码\u0060、[链接](https://example.com/x) 与 ~~删除线~~。';
  const blocks = [];
  let total = 0;
  let i = 0;
  while (total < targetChars) {
    i += 1;
    let block;
    if (i % 11 === 0) {
      block = '| 列 A | 列 B |\n| --- | --- |\n| DOC2MD-R2-' + i + ' | 值 ' + i + ' |';
    } else if (i % 7 === 0) {
      block = '- DOC2MD-R2-' + i + ' 列表项 **加粗** [链接](https://example.com/' + i + ')\n- 第二项';
    } else if (i % 5 === 0) {
      block = '## 小节 DOC2MD-R2-' + i + '\n\n' + filler;
    } else {
      block = '段落 DOC2MD-R2-' + i + '：' + filler;
    }
    blocks.push(block);
    total += block.length + 2;
  }
  return { md: blocks.join('\n\n'), blocks: blocks.length };
}

/** A17 夹具②：表格密集 1 MB（一整张表，行级结构成本）。 */
function buildTableDenseFixture(targetChars) {
  const rows = [];
  let total = 0;
  let i = 0;
  const head = '| 列 A | 列 B |\n| --- | --- |\n';
  while (total < targetChars) {
    i += 1;
    const row = '| T' + i + ' | 值 ' + i + ' |';
    rows.push(row);
    total += row.length + 1;
  }
  return { md: head + rows.join('\n'), rows: rows.length };
}

/** A17 夹具③：34 万小段落 1 MB（空行多、块多）。 */
function buildTinyParagraphsFixture(targetChars) {
  const n = Math.ceil(targetChars / 3);
  return { md: 'x\n\n'.repeat(n), paragraphs: n };
}

/** A17/A19 夹具④：960 KB 单行 + 16 万 **b**（无换行、内联标记密集）。 */
function buildSingleLineBoldFixture() {
  const md = '**b**'.repeat(160000);
  return { md: md, chars: md.length };
}

/** 冷启单次：新页面 + 首次 mount，不预热、不取最小（A17/A19 口径）。 */
async function coldMountMeasure(ctx, server, md) {
  const p = await ctx.newPage();
  try {
    await p.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
    return await p.evaluate((text) => {
      const d = document.createElement('div');
      document.body.append(d);
      const t0 = performance.now();
      window.__doc2md.mountPreview(d, text);
      const ms = performance.now() - t0;
      const out = {
        ms: ms,
        html: d.innerHTML.slice(0, 20000),
        textLen: d.textContent.length,
        more: !!d.querySelector('.md-more'),
        button: (d.querySelector('.md-more') || {}).textContent || '',
      };
      d.remove();
      return out;
    }, md);
  } finally {
    await p.close();
  }
}

/** A14 统一取证（卡 058 R1）：拦截非本服务请求 → 返回 { html, external[] }。
 *  等待 waitMs 让浏览器有机会发起子资源请求（video/audio/input[type=image] 等可能异步取资源）。 */
async function collectExternalOnMount(page, ctx, server, md, waitMs) {
  const external = [];
  const handler = (route) => {
    const u = route.request().url();
    if (!u.startsWith(server.base)) {
      external.push(u);
      return route.abort();
    }
    return route.continue();
  };
  await ctx.route('**/*', handler);
  try {
    const html = await page.evaluate(
      ({ text, wait }) =>
        new Promise((resolve) => {
          const d = document.createElement('div');
          document.body.append(d);
          window.__doc2md.mountPreview(d, text);
          const out = d.innerHTML;
          setTimeout(() => {
            d.remove();
            resolve(out);
          }, wait);
        }),
      { text: md, wait: waitMs }
    );
    return { html: html, external: external };
  } finally {
    await ctx.unroute('**/*', handler);
  }
}

test('契约组 Z7：Markdown 渲染预览（卡 058）—— 先红', async (t) => {
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  let chromium;
  try { chromium = await loadPlaywright(); } catch (e) { assert.fail(e.message); return; }
  const server = await startServer(ROOT);
  try {
    let browser;
    try { browser = await launchBrowser(chromium); } catch (e) { assert.fail(e.message); return; }
    try {
      const ctx = await browser.newContext({ viewport: { width: 412, height: 892 } });
      const page = await ctx.newPage();
      const errs = [];
      page.on('pageerror', (e) => errs.push(String(e.message)));
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });

      await t.test('Z7-0 前置：marked/DOMPurify 已加载，window.__doc2md 暴露 renderMarkdown/mountPreview', async () => {
        const h = await page.evaluate(() => ({
          marked: typeof window.marked,
          parse: typeof (window.marked && window.marked.parse),
          purify: typeof (window.DOMPurify && window.DOMPurify.sanitize),
          render: typeof ((window.__doc2md || {}).renderMarkdown),
          mount: typeof ((window.__doc2md || {}).mountPreview),
        }));
        assert.equal(h.marked, 'object', 'vendor/marked.min.js 未加载（window.marked 不是对象）');
        assert.equal(h.parse, 'function', 'marked.parse 不可用');
        assert.equal(h.purify, 'function', 'vendor/dompurify.min.js 未加载（DOMPurify.sanitize 不可用）');
        assert.equal(h.render, 'function', 'window.__doc2md.renderMarkdown 未暴露');
        assert.equal(h.mount, 'function', 'window.__doc2md.mountPreview 未暴露');
      });

      await t.test('Z7-1 A2 GFM 能力：表格/任务列表/删除线/自动链接/代码块/标题/列表/引用', async () => {
        const md = ['# H1', '', '## H2', '', '- [x] done', '- [ ] todo', '', '~~gone~~', '', 'https://example.com', '', '| A | B |', '| --- | --- |', '| 1 | 2 |', '', '~~~js', 'const x = 1;', '~~~', '', '> quote', '', '1. one'].join('\n');
        const r = await page.evaluate((text) => {
          const d = document.createElement('div');
          document.body.append(d);
          window.__doc2md.mountPreview(d, text);
          const q = (s) => d.querySelector(s);
          const a = q('a');
          const out = {
            h1: (q('h1') || {}).textContent || '',
            h2: (q('h2') || {}).textContent || '',
            boxes: [...d.querySelectorAll('input[type=checkbox]')].map((x) => x.checked),
            del: (q('del') || {}).textContent || '',
            link: a ? a.getAttribute('href') : '',
            th: d.querySelectorAll('table th').length,
            td: d.querySelectorAll('table td').length,
            code: (q('pre code') || {}).textContent || '',
            blockquote: !!q('blockquote'),
            ol: d.querySelectorAll('ol li').length,
          };
          d.remove();
          return out;
        }, md);
        assert.equal(r.h1, 'H1', '标题 h1 缺失/错误');
        assert.equal(r.h2, 'H2', '标题 h2 缺失/错误');
        assert.deepEqual(r.boxes, [true, false], '任务列表 checkbox 状态不符：' + JSON.stringify(r.boxes));
        assert.equal(r.del, 'gone', '删除线缺失');
        assert.equal(r.link, 'https://example.com', '自动链接缺失');
        assert.equal(r.th, 2, '表格表头单元格数不符');
        assert.equal(r.td, 2, '表格单元格数不符');
        assert.ok(r.code.includes('const x = 1;'), '代码块内容丢失');
        assert.equal(r.blockquote, true, '引用块缺失');
        assert.equal(r.ol, 1, '有序列表缺失');
      });

      await t.test('Z7-2 A3 XSS 语料 8 条全部消毒（DOMPurify 在链路上 + 负例必红）', async () => {
        await page.evaluate(() => {
          window.__xss = undefined;
          window.__purifyCalls = 0;
          const orig = window.DOMPurify.sanitize;
          window.DOMPurify.sanitize = function () {
            window.__purifyCalls += 1;
            return orig.apply(this, arguments);
          };
        });
        const raw = await page.evaluate(() => window.marked.parse('<img src="x" onerror="window.__xss=1">'));
        assert.throws(() => assertNoDangerous(raw), /输出含危险面/, '负例不成立：未消毒输出没有被检测器抓到');
        const results = [];
        for (const pair of XSS_CORPUS) {
          const name = pair[0];
          const payload = pair[1];
          const r = await page.evaluate((text) => {
            const d = document.createElement('div');
            document.body.append(d);
            window.__doc2md.mountPreview(d, text);
            const out = { html: d.innerHTML, xss: window.__xss, calls: window.__purifyCalls };
            d.remove();
            return out;
          }, payload);
          results.push({ name: name, calls: r.calls });
          assert.equal(r.xss, undefined, name + ' 触发了 XSS');
          assertNoDangerous(r.html);
        }
        assert.ok(results[0].calls > 0, 'DOMPurify.sanitize 从未被调用（消毒不在链路上）');
      });

      await t.test('Z7-3 A4+A10 零外发与图片策略：外链/相对/file 不发请求，显示占位（route 计数=0）', async () => {
        const external = [];
        await ctx.route('**/*', (route) => {
          const u = route.request().url();
          if (!u.startsWith(server.base)) { external.push(u); return route.abort(); }
          return route.continue();
        });
        try {
          const md = '![a](https://example.com/x.png)\n\n![b](assets/x.png)\n\n![c](file:///C:/x.png)\n';
          const r = await page.evaluate((text) => {
            const d = document.createElement('div');
            document.body.append(d);
            window.__doc2md.mountPreview(d, text);
            const out = {
              html: d.innerHTML,
              placeholders: d.querySelectorAll('.md-img-placeholder').length,
              imgs: d.querySelectorAll('img').length,
            };
            d.remove();
            return out;
          }, md);
          await page.waitForTimeout(400);
          assert.equal(r.placeholders, 3, '三张不可用图应各有一个占位；实际 ' + r.placeholders);
          assert.equal(r.imgs, 0, '不可用图仍生成了 <img>（会发请求/裂图）');
          assert.equal(hasRemoteImg('<img src="https://example.com/x.png">'), true, '负例：检测器漏掉外链图');
          assert.equal(hasRemoteImg(r.html), false, '输出仍含外链/相对/file 图片 src');
          assert.deepEqual(external, [], '渲染触发了非 localhost 请求：' + JSON.stringify(external));
        } finally {
          await ctx.unroute('**/*');
        }
      });

      // ── A14（卡 058 R1 · 2026-10-20 对抗测试 P0）：7 类载体逐条 —— 渲染 + 插入 DOM 后外域请求 = 0。
      //    断言口径：ctx.route 记录「非本服务 base」的 URL 并 abort；等 700ms 让浏览器有机会发起子资源请求。
      //    每条同时给 console.log 现场输出（绿灯也留 external 数组），供回执 A14 取证。
      await t.test('Z7-10 A14-1 img[srcset]：src 是合法 data URI，srcset 指向 https ⇒ 0 外发、srcset/sizes 被剥', async () => {
        const md =
          '<img alt="a" src="' +
          PNG_1PX +
          '" srcset="https://evil.example/p1.png 1x, https://evil.example/p1b.png 2x" sizes="100vw">';
        const r = await collectExternalOnMount(page, ctx, server, md, 700);
        console.log('[Z7-10] external=' + JSON.stringify(r.external));
        assert.deepEqual(r.external, [], 'Z7-10 img[srcset] 仍发起外域请求：' + JSON.stringify(r.external));
        assert.ok(!/srcset/i.test(r.html), '输出仍含 srcset：' + r.html.slice(0, 200));
        assert.ok(!/\bsizes\s*=/i.test(r.html), '输出仍含 sizes：' + r.html.slice(0, 200));
      });

      await t.test('Z7-11 A14-2 picture>source[srcset]：source 的 srcset 指 https ⇒ 0 外发、picture/source 被禁', async () => {
        const md =
          '<picture><source srcset="https://evil.example/p2.png"><img alt="b" src="' + PNG_1PX + '"></picture>';
        const r = await collectExternalOnMount(page, ctx, server, md, 700);
        console.log('[Z7-11] external=' + JSON.stringify(r.external));
        assert.deepEqual(r.external, [], 'Z7-11 picture>source 仍发起外域请求：' + JSON.stringify(r.external));
        assert.ok(!/<picture\b/i.test(r.html), '输出仍含 <picture>：' + r.html.slice(0, 200));
        assert.ok(!/<source\b/i.test(r.html), '输出仍含 <source>：' + r.html.slice(0, 200));
      });

      await t.test('Z7-12 A14-3 video[poster]：poster 指 https ⇒ 0 外发、video 被禁', async () => {
        const md = '<video poster="https://evil.example/p3.png" preload="none"></video>';
        const r = await collectExternalOnMount(page, ctx, server, md, 700);
        console.log('[Z7-12] external=' + JSON.stringify(r.external));
        assert.deepEqual(r.external, [], 'Z7-12 video[poster] 仍发起外域请求：' + JSON.stringify(r.external));
        assert.ok(!/<video\b/i.test(r.html), '输出仍含 <video>：' + r.html.slice(0, 200));
        assert.ok(!/\bposter\s*=/i.test(r.html), '输出仍含 poster 属性：' + r.html.slice(0, 200));
      });

      await t.test('Z7-13 A14-4 audio[src]：src 指 https ⇒ 0 外发、audio 被禁', async () => {
        const md = '<audio src="https://evil.example/p4.mp3" preload="auto"></audio>';
        const r = await collectExternalOnMount(page, ctx, server, md, 700);
        console.log('[Z7-13] external=' + JSON.stringify(r.external));
        assert.deepEqual(r.external, [], 'Z7-13 audio[src] 仍发起外域请求：' + JSON.stringify(r.external));
        assert.ok(!/<audio\b/i.test(r.html), '输出仍含 <audio>：' + r.html.slice(0, 200));
      });

      await t.test('Z7-14 A14-5 input[type=image][src]：src 指 https ⇒ 0 外发；input 只留 checkbox', async () => {
        const md =
          '<input type="image" src="https://evil.example/p5.png" alt="c">\n\n<input type="text" value="t">\n\n<input type="checkbox" checked>';
        const r = await collectExternalOnMount(page, ctx, server, md, 700);
        console.log('[Z7-14] external=' + JSON.stringify(r.external));
        assert.deepEqual(r.external, [], 'Z7-14 input[type=image] 仍发起外域请求：' + JSON.stringify(r.external));
        assert.ok(!/<input[^>]*type=["']?image/i.test(r.html), '输出仍含 input[type=image]：' + r.html.slice(0, 240));
        assert.ok(!/<input[^>]*type=["']?text/i.test(r.html), '输出仍含 input[type=text]（应只留 checkbox）：' + r.html.slice(0, 240));
        assert.equal((r.html.match(/<input\b/g) || []).length, 1, 'input 数量应只剩 1 个 checkbox：' + r.html.slice(0, 240));
        assert.ok(/type=["']?checkbox/i.test(r.html), '任务列表 checkbox 被误删：' + r.html.slice(0, 240));
      });

      await t.test('Z7-15 A14-6 video[src]：src 指 https ⇒ 0 外发、video 被禁', async () => {
        const md = '<video src="https://evil.example/p6.mp4" preload="auto"></video>';
        const r = await collectExternalOnMount(page, ctx, server, md, 700);
        console.log('[Z7-15] external=' + JSON.stringify(r.external));
        assert.deepEqual(r.external, [], 'Z7-15 video[src] 仍发起外域请求：' + JSON.stringify(r.external));
        assert.ok(!/<video\b/i.test(r.html), '输出仍含 <video>：' + r.html.slice(0, 200));
      });

      await t.test('Z7-16 A14-7 video>source[src]：source src 指 https ⇒ 0 外发、video/source 被禁', async () => {
        const md = '<video preload="auto"><source src="https://evil.example/p7.mp4" type="video/mp4"></video>';
        const r = await collectExternalOnMount(page, ctx, server, md, 700);
        console.log('[Z7-16] external=' + JSON.stringify(r.external));
        assert.deepEqual(r.external, [], 'Z7-16 video>source 仍发起外域请求：' + JSON.stringify(r.external));
        assert.ok(!/<video\b/i.test(r.html), '输出仍含 <video>：' + r.html.slice(0, 200));
        assert.ok(!/<source\b/i.test(r.html), '输出仍含 <source>：' + r.html.slice(0, 200));
      });

      await t.test('Z7-4 A5 base64 图正常显示；>2 MB 拒绝并提示且页面不冻结', async () => {
        const small = await page.evaluate((uri) => {
          const d = document.createElement('div');
          document.body.append(d);
          window.__doc2md.mountPreview(d, '![px](' + uri + ')');
          const out = { imgs: d.querySelectorAll('img').length, html: d.innerHTML };
          d.remove();
          return out;
        }, PNG_1PX);
        assert.equal(small.imgs, 1, '小 base64 图未显示');
        const bigUri = PNG_1PX.split(',')[0] + ',' + 'A'.repeat(2900000);
        const big = await page.evaluate((uri) => {
          const d = document.createElement('div');
          document.body.append(d);
          const t0 = performance.now();
          window.__doc2md.mountPreview(d, '![big](' + uri + ')');
          const out = {
            ms: performance.now() - t0,
            imgs: d.querySelectorAll('img').length,
            ph: d.querySelectorAll('.md-img-placeholder').length,
            text: d.textContent,
          };
          d.remove();
          return out;
        }, bigUri);
        assert.equal(big.imgs, 0, '超限 base64 图仍生成 <img>');
        assert.ok(big.ph >= 1, '超限图没有占位');
        assert.ok(big.text.includes('2 MB'), '超限图未提示 2 MB：' + big.text.slice(0, 120));
        assert.ok(big.ms < 3000, '超限图处理耗时 ' + big.ms + ' ms（应快速拒绝，不冻结页面）');
      });

      await t.test('Z7-5 A6 文件卡 / 全屏预览 / 原文逐字一致 / 关闭', async () => {
        const content = '# 标题\n\n- 一\n- 二\n\n~~删~~\n';
        await page.evaluate(() => { document.getElementById('results').innerHTML = ''; });
        await page.setInputFiles('input[type=file]', { name: 'toggle.txt', mimeType: 'text/plain', buffer: Buffer.from(content, 'utf8') });
        await page.waitForSelector('.card .row-preview', { timeout: 15000 });
        const md = await page.evaluate(async (text) => (await window.__doc2md.convert(new File([text], 'toggle.txt', { type: 'text/plain' }))).markdown, content);
        const card = await page.evaluate(() => {
          const c = document.querySelector('.card');
          const ta = c.querySelector('textarea.md');
          return {
            inlinePreview: c.querySelectorAll('.md-preview').length,
            hasOpen: !!c.querySelector('.row-preview'),
            hiddenValue: ta ? ta.value : null,
            taHidden: ta ? !!ta.hidden : false,
          };
        });
        assert.equal(card.inlinePreview, 0, '卡内仍有内嵌预览小窗（应改为文件卡）');
        assert.equal(card.hasOpen, true, '文件卡缺「查看」入口');
        assert.equal(card.hiddenValue, md, '卡片隐藏 textarea 与源文本不一致（Q 组口径）');
        assert.equal(card.taHidden, true, 'Q 组 textarea 未隐藏');
        /* 卡 068 返修 R3：预览遮罩从第一帧起就要覆盖整个视口（旧的 margin 动画会让 fixed 盒矮 18px） */
        const openMask = await page.evaluate(async () => {
          const v = document.getElementById('mdViewer');
          const frames = [];
          const t0 = performance.now();
          await new Promise((resolve) => {
            const tick = () => {
              if (!v.hidden) {
                const r = v.getBoundingClientRect();
                frames.push({ w: r.width, h: r.height });
              }
              if (performance.now() - t0 < 500) requestAnimationFrame(tick);
              else resolve();
            };
            requestAnimationFrame(tick);
            document.querySelector('.card .row-preview').click();
          });
          const r = v.getBoundingClientRect();
          return { frames, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight };
        });
        await page.waitForSelector('#mdViewer:not([hidden])', { timeout: 5000 });
        assert.ok(openMask.frames.length > 0, '预览打开后没有采到帧（遮罩测量失效）');
        const minMaskW = Math.min(...openMask.frames.map((f) => f.w));
        const minMaskH = Math.min(...openMask.frames.map((f) => f.h));
        assert.ok(
          Math.abs(minMaskW - openMask.vw) <= 1 && Math.abs(minMaskH - openMask.vh) <= 1,
          '预览遮罩未从第一帧起覆盖视口：' + JSON.stringify({ minMaskW, minMaskH, vw: openMask.vw, vh: openMask.vh }),
        );
        assert.ok(
          Math.abs(openMask.w - openMask.vw) <= 0.5 && Math.abs(openMask.h - openMask.vh) <= 0.5,
          '预览落定后遮罩不足视口：' + JSON.stringify(openMask),
        );
        const first = await page.evaluate(() => ({
          name: document.getElementById('mdViewerName').textContent,
          preview: !!document.querySelector('#mdViewerBody .md-preview'),
          html: (document.querySelector('#mdViewerBody .md-preview') || {}).innerHTML || '',
          previewPressed: document.getElementById('mdViewerPreview').getAttribute('aria-pressed'),
          rawPressed: document.getElementById('mdViewerRaw').getAttribute('aria-pressed'),
          modeLabels: [...document.querySelectorAll('.md-viewer-actions button')].map((button) => button.textContent),
        }));
        assert.equal(first.name, 'toggle.txt', '全屏查看器标题不是文件名');
        assert.equal(first.preview, true, '全屏查看器默认未显示预览');
        assert.ok(first.html.includes('<h1'), '全屏预览未渲染标题');
        assert.equal(first.previewPressed, 'true', '默认「预览」未按下');
        assert.equal(first.rawPressed, 'false', '默认「原文」不应按下');
        assert.deepEqual(first.modeLabels, ['预览', '原文'], '底栏没有同时提供两种查看模式');
        /* 卡 068 返修 R9：有结果时「正在处理」状态必须可见（旧规则 body.has-results #status 整条 display:none） */
        const busyStatus = await page.evaluate(() => {
          const s = document.getElementById('status');
          const previous = s.textContent;
          const hadBusy = document.body.classList.contains('is-busy');
          const hadResults = document.body.classList.contains('has-results');
          document.body.classList.add('has-results', 'is-busy');
          s.textContent = '正在处理 1 个文件…';
          const cs = getComputedStyle(s);
          const out = { display: cs.display, height: s.getBoundingClientRect().height };
          s.textContent = previous;
          if (!hadBusy) document.body.classList.remove('is-busy');
          if (!hadResults) document.body.classList.remove('has-results');
          return out;
        });
        assert.notEqual(busyStatus.display, 'none', '有结果时「正在处理」状态被 display:none 隐藏：' + JSON.stringify(busyStatus));
        assert.ok(busyStatus.height > 0, '有结果时「正在处理」状态高度为 0：' + JSON.stringify(busyStatus));
        /* 卡 068 返修 R6：浅色结果行不得被旧纸墨规则覆盖 */
        const lightRow = await page.evaluate(async () => {
          document.querySelector('[data-theme-set="light"]').click();
          await new Promise((r) => setTimeout(r, 500));
          const row = document.querySelector('.result-row');
          const cs = getComputedStyle(row);
          const name = getComputedStyle(row.querySelector('.name'));
          const body = getComputedStyle(row.querySelector('.card-body'));
          return {
            bg: cs.backgroundColor,
            radius: cs.borderRadius,
            nameLine: name.lineHeight,
            bodyPad: body.padding,
            theme: document.documentElement.dataset.theme,
          };
        });
        assert.equal(lightRow.theme, 'light', '主题未切到浅色');
        assert.ok(!/rgba\(0, 0, 0, 0\)/.test(lightRow.bg), '浅色结果行底色仍是 transparent（旧规则覆盖）：' + lightRow.bg);
        /* 卡 088 断言过户（原 18px → token 16px，防旧纸墨回退语义不变） */
        assert.equal(lightRow.radius, '16px', '浅色结果行圆角不是 token 16px：' + lightRow.radius);
        assert.ok(Math.abs(parseFloat(lightRow.nameLine) - 20.3) <= 0.3, '浅色结果行文件名行高不是 1.45×14：' + lightRow.nameLine);
        assert.equal(lightRow.bodyPad, '0px 0px 2px 48px', '浅色结果行正文内边距不是留白版：' + lightRow.bodyPad);
        await page.click('#mdViewerRaw');
        const raw = await page.evaluate(() => {
          const ta = document.querySelector('#mdViewerBody textarea.md-viewer-raw');
          const body = document.getElementById('mdViewerBody').getBoundingClientRect();
          const box = ta ? ta.getBoundingClientRect() : null;
          return {
            value: ta ? ta.value : null,
            readOnly: ta ? ta.readOnly : null,
            mode: document.getElementById('mdViewerBody').dataset.mode,
            taH: box ? Math.round(box.height) : null,
            bodyH: Math.round(body.height),
          };
        });
        assert.equal(raw.value, md, '原文 textarea 与源文本不一致');
        assert.equal(raw.readOnly, true, '原文 textarea 不是只读');
        assert.equal(raw.mode, 'raw', '查看器模式未切到 raw');
        assert.ok(raw.taH >= raw.bodyH - 40, '原文 textarea 未撑满全屏：taH=' + raw.taH + ' / bodyH=' + raw.bodyH);
        await page.click('#mdViewerPreview');
        const back = await page.evaluate(() => ({
          html: (document.querySelector('#mdViewerBody .md-preview') || {}).innerHTML || '',
          mode: document.getElementById('mdViewerBody').dataset.mode,
        }));
        assert.equal(back.html, first.html, '切回预览后结果与首次不一致');
        assert.equal(back.mode, 'preview', '查看器模式未切回 preview');
        await page.click('#mdViewerClose');
        const closed = await page.evaluate(() => ({
          hidden: document.getElementById('mdViewer').hidden,
          bodyClass: document.body.classList.contains('md-viewer-open'),
        }));
        assert.equal(closed.hidden, true, '关闭后查看器仍显示');
        assert.equal(closed.bodyClass, false, '关闭后页面滚动锁未释放');
        const empty = await page.evaluate(() => {
          const d = document.createElement('div');
          document.body.append(d);
          window.__doc2md.mountPreview(d, '   ');
          const out = { empty: !!d.querySelector('.md-empty') };
          d.remove();
          return out;
        });
        assert.equal(empty.empty, true, '空文本未给空态');
      });

      await t.test('Z7-6 A7 复用：两容器同输入 HTML 完全相同；ui.js 0 处直接调用 marked/DOMPurify', async () => {
        const md = '# R\n\n- a\n- b\n';
        const r = await page.evaluate((text) => {
          const a = document.createElement('div');
          const b = document.createElement('div');
          document.body.append(a, b);
          window.__doc2md.mountPreview(a, text);
          window.__doc2md.mountPreview(b, text);
          const out = { same: a.innerHTML === b.innerHTML };
          a.remove();
          b.remove();
          return out;
        }, md);
        assert.equal(r.same, true, '两个容器的渲染 HTML 不同（组件不是唯一入口/有实例态）');
        // 卡 092（A8 载体迁移）：原句 const uiSrc = stripJsComments(fs.readFileSync(nodePath.join(ROOT, 'src', 'ui.js'), 'utf8'));
        const uiSrc = stripJsComments(readUiSources());
        assert.ok(!/\bmarked\s*[.(]/.test(uiSrc), 'src/ui/**/*.js 直接调用 marked');
        assert.ok(!/DOMPurify/.test(uiSrc), 'src/ui/**/*.js 直接调用 DOMPurify');
        const mpPath = nodePath.join(ROOT, 'src', 'markdown-preview.js');
        assert.ok(fs.existsSync(mpPath), 'src/markdown-preview.js 不存在');
        const mp = fs.readFileSync(mpPath, 'utf8');
        assert.match(mp, /export function renderMarkdown/);
        assert.match(mp, /export function mountPreview/);
      });

      await t.test('Z7-7 A8 代表性性能：1MB/4MB 首屏 <500ms + 续渲染后全文完整（真实结构）', async () => {
        const cases = [
          { label: '1MB', chars: 1024 * 1024 },
          { label: '4MB', chars: 4 * 1024 * 1024 - 16 * 1024 },
        ];
        // 独立页面测首屏（避开本组前面用例在共享页里留下的 DOM/GC 状态）
        const mp = await ctx.newPage();
        mp.on('pageerror', (e) => errs.push(String(e.message)));
        await mp.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
        // 边界契约（用户 2026-10-20 拍板）：块按空行切，⛔ 不从代码围栏/表格中间切。
        const fenceLines = [];
        for (let k = 0; k < 80; k += 1) fenceLines.push('const v' + k + ' = ' + k + ';');
        const fenceMd =
          '前置段落。'.repeat(60) + '\n\n\u0060\u0060\u0060js\n' + fenceLines.join('\n') + '\nFENCE-END-TOKEN\n\u0060\u0060\u0060\n\n| 列 A | 列 B |\n| --- | --- |\n| TABLE-END-TOKEN | 1 |\n\n尾段。';
        const fenceFirst = await mp.evaluate(
          ({ text, budget }) => {
            const d = document.createElement('div');
            document.body.append(d);
            window.__doc2md.mountPreview(d, text, { segmentChars: budget });
            const out = { text: d.textContent, more: !!d.querySelector('.md-more') };
            d.remove();
            return out;
          },
          { text: fenceMd, budget: 800 }
        );
        assert.equal(fenceFirst.more, true, '边界用例（围栏）未触发分段');
        assert.ok(fenceFirst.text.includes('FENCE-END-TOKEN'), '首段切在代码围栏中间（围栏尾缺失）');
        assert.ok(!fenceFirst.text.includes('TABLE-END-TOKEN'), '首段越界包含了围栏后的表格块');
        const tableRows = [];
        for (let k = 0; k < 40; k += 1) tableRows.push('| 行 DOC2MD-R2-T' + k + ' | 值 ' + k + ' |');
        const tableMd =
          '前置段落。'.repeat(40) + '\n\n| 头 A | 头 B |\n| --- | --- |\n' + tableRows.join('\n') + '\n| TABLE-END-TOKEN | 末行 |\n\n尾段。';
        const tableFirst = await mp.evaluate(
          ({ text, budget }) => {
            const d = document.createElement('div');
            document.body.append(d);
            window.__doc2md.mountPreview(d, text, { segmentChars: budget });
            const out = { text: d.textContent, more: !!d.querySelector('.md-more') };
            d.remove();
            return out;
          },
          { text: tableMd, budget: 700 }
        );
        assert.equal(tableFirst.more, true, '边界用例（表格）未触发分段');
        assert.ok(tableFirst.text.includes('TABLE-END-TOKEN'), '首段切在表格中间（表格末行缺失）');
        for (const c of cases) {
          const fx = buildRealMarkdownFixture(c.chars);
          assert.ok(fx.blocks >= 5000, c.label + ' 夹具块数不足 5000：' + fx.blocks);
          // ① 首屏：冷启单次（v0.2.1 · A17 口径，禁止预热+取最小当结论）
          const coldPage = await ctx.newPage();
          await coldPage.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
          const first = await coldPage.evaluate((text) => {
            const d = document.createElement('div');
            document.body.append(d);
            const t0 = performance.now();
            window.__doc2md.mountPreview(d, text);
            const ms = performance.now() - t0;
            const buttonText = (d.querySelector('.md-more') || {}).textContent || '';
            d.remove();
            return { ms: ms, buttonText: buttonText };
          }, fx.md);
          await coldPage.close();
          const firstMs = first.ms;
          // ② 续渲染：点到底，核对 token 数 = 块数 + 「已全部渲染」
          const r = await mp.evaluate(
            async ({ text }) => {
              const d = document.createElement('div');
              document.body.append(d);
              window.__doc2md.mountPreview(d, text);
              const hasMore = !!d.querySelector('.md-more');
              const firstTokens = (d.textContent.match(/DOC2MD-R2-\d+/g) || []).length;
              const btn = () => d.querySelector('.md-more');
              let clicks = 0;
              while (btn() && clicks < 500) {
                btn().click();
                clicks += 1;
                await new Promise((res) => setTimeout(res, 0));
              }
              const tokens = (d.textContent.match(/DOC2MD-R2-\d+/g) || []).length;
              const out = { hasMore, firstTokens, clicks, tokens, moreLeft: !!btn(), doneText: d.textContent.slice(-200) };
              d.remove();
              return out;
            },
            { text: fx.md }
          );
          console.log(
            '[Z7-7] ' + c.label + ' blocks=' + fx.blocks + ' chars=' + fx.md.length +
              ' first=' + firstMs.toFixed(1) + 'ms (cold single)' +
              ' clicks=' + r.clicks + ' tokens=' + r.tokens + '/' + fx.blocks +
              ' button="' + first.buttonText + '"'
          );
          assert.ok(firstMs < 500, c.label + ' 首屏 ' + firstMs.toFixed(1) + ' ms ≥ 500ms（B 方案要求首屏 <500ms）');
          assert.ok(first.buttonText.startsWith('继续渲染（剩余约'), c.label + ' 按钮文案缺「剩余约」：' + first.buttonText);
          assert.ok(/KB|字符/.test(first.buttonText), c.label + ' 按钮文案缺剩余量：' + first.buttonText);
          assert.equal(r.hasMore, true, c.label + ' 未触发分段（应有「继续渲染」）');
          assert.ok(r.firstTokens < fx.blocks, c.label + ' 首屏已含全文（未分段）');
          assert.ok(r.clicks > 0, c.label + ' 未发生续渲染');
          assert.equal(r.moreLeft, false, c.label + ' 续渲染后仍余「继续渲染」');
          assert.ok(r.doneText.includes('已全部渲染'), c.label + ' 完成后未显示「已全部渲染」：' + r.doneText);
          assert.equal(r.tokens, fx.blocks, c.label + ' 续渲染后全文不完整：tokens=' + r.tokens + ' / blocks=' + fx.blocks);
        }
        // ③ >4 MB：4 MB 原始总上限保留（裁决 §二.1）⇒ 截断 + 明示（沿用旧提示语义）
        const fxCut = buildRealMarkdownFixture(4 * 1024 * 1024 + 64 * 1024);
        const cut = await mp.evaluate(
          ({ text, tail }) => {
            const d = document.createElement('div');
            document.body.append(d);
            window.__doc2md.mountPreview(d, text);
            const out = {
              cut: !!d.querySelector('.md-cut'),
              cutText: (d.querySelector('.md-cut') || {}).textContent || '',
              more: !!d.querySelector('.md-more'),
              firstTokens: (d.textContent.match(/DOC2MD-R2-\d+/g) || []).length,
              hasTail: d.textContent.includes('DOC2MD-R2-' + tail),
            };
            d.remove();
            return out;
          },
          { text: fxCut.md, tail: fxCut.blocks }
        );
        console.log('[Z7-7] >4MB blocks=' + fxCut.blocks + ' chars=' + fxCut.md.length + ' cut=' + cut.cut + ' tokens=' + cut.firstTokens);
        assert.equal(cut.cut, true, '>4MB 未出现截断提示（.md-cut）');
        assert.ok(cut.cutText.includes('预览已截断'), '>4MB 截断提示文案不对：' + cut.cutText);
        assert.equal(cut.more, true, '>4MB 未触发分段');
        assert.ok(cut.firstTokens > 0, '>4MB 首段没有渲染内容');
        assert.equal(cut.hasTail, false, '>4MB 截断后仍包含 4 MB 之后的尾部块');
        await mp.close();
      });

      await t.test('Z7-17 A17 冷启单次：四类真实结构首屏均 <500ms（单次原始值，禁止预热取最小）', async () => {
        const real = buildRealMarkdownFixture(1024 * 1024);
        const table = buildTableDenseFixture(1024 * 1024);
        const tiny = buildTinyParagraphsFixture(1024 * 1024);
        const single = buildSingleLineBoldFixture();
        const cases = [
          { label: 'structured-1MB', md: real.md, meta: 'blocks=' + real.blocks },
          { label: 'table-1MB', md: table.md, meta: 'rows=' + table.rows },
          { label: 'tiny-1MB', md: tiny.md, meta: 'paragraphs=' + tiny.paragraphs },
          { label: 'singleline-960KB', md: single.md, meta: 'chars=' + single.chars },
        ];
        for (const c of cases) {
          const r = await coldMountMeasure(ctx, server, c.md);
          console.log('[A17] ' + c.label + ' ' + c.meta + ' cold-single=' + r.ms.toFixed(1) + 'ms more=' + r.more + ' button="' + r.button + '"');
          assert.ok(r.ms < 500, c.label + ' 冷启单次 ' + r.ms.toFixed(1) + 'ms ≥ 500ms');
          assert.equal(r.more, true, c.label + ' 未出现续渲染');
        }
      });

      await t.test('Z7-18 A18 引用式链接等价：定义在 256KB 之后，首段仍解析（href 一致）', async () => {
        const blocks = [];
        for (let i = 0; i < 1200; i += 1) blocks.push('段落 REF-' + i + '：' + '填充内容用于把引用定义推到分段线之后。'.repeat(12));
        const md = '开头 [链接][a]\n\n' + blocks.join('\n\n') + '\n\n[a]: https://example.com/ref-target\n\n结尾';
        const r = await coldMountMeasure(ctx, server, md);
        const okHref = /href="https:\/\/example\.com\/ref-target"[^>]*>链接<\/a>/.test(r.html);
        console.log('[A18] chars=' + md.length + ' first=' + r.ms.toFixed(1) + 'ms more=' + r.more + ' href=' + okHref);
        assert.ok(r.more, 'A18 夹具未触发分段');
        assert.ok(okHref, '首段引用链接未解析（定义在分段线之后）：' + r.html.slice(0, 500));
      });

      await t.test('Z7-19 A19 单行大文档：有续渲染且首屏 <500ms', async () => {
        const fx = buildSingleLineBoldFixture();
        const r = await coldMountMeasure(ctx, server, fx.md);
        console.log('[A19] chars=' + fx.chars + ' cold-single=' + r.ms.toFixed(1) + 'ms more=' + r.more + ' textLen=' + r.textLen + ' button="' + r.button + '"');
        assert.ok(r.ms < 500, 'A19 单行文档冷启单次 ' + r.ms.toFixed(1) + 'ms ≥ 500ms');
        assert.equal(r.more, true, 'A19 单行大文档没有「继续渲染」');
        assert.ok(r.textLen < fx.chars / 2, 'A19 首屏文本过长（未强制切段）：' + r.textLen + ' / ' + fx.chars);
        assert.ok(r.button.startsWith('继续渲染（剩余约'), 'A19 按钮文案不对：' + r.button);
      });

      await t.test('Z7-9 A6+ 选择后批量「全部保存」固定条在视口内（一键下载不再被顶出屏幕）', async () => {
        await page.reload({ waitUntil: 'domcontentloaded', timeout: 15000 });
        await page.setInputFiles('input[type=file]', [
          nodePath.join(DATA, 'sample.txt'),
          nodePath.join(DATA, 'sample.html'),
          nodePath.join(DATA, 'sample.xlsx'),
        ]);
        await page.waitForFunction(() => /完成：/.test((document.querySelector('#status') || {}).textContent || ''), null, { timeout: 30000 });
        await page.locator('#selectAllBtn').click();
        await page.waitForSelector('#batchBar:not([hidden])', { timeout: 5000 });
        const r = await page.evaluate(() => {
          const bar = document.getElementById('batchBar');
          const b = bar.getBoundingClientRect();
          return {
            visible: b.top >= 0 && b.bottom <= window.innerHeight,
            text: bar.textContent.replace(/\s+/g, ' ').trim(),
            bodyClass: document.body.classList.contains('has-batch'),
            btn: (document.getElementById('batchSave') || {}).textContent || '',
            selected: document.getElementById('batchCount').textContent,
          };
        });
        assert.equal(r.visible, true, '批量「全部保存」条不在视口内：' + JSON.stringify(r));
        assert.equal(r.selected, '3', '全选后已选数量不是 3：' + r.selected);
        assert.ok(r.text.includes('全部保存'), '批量条缺「全部保存」：' + r.text);
        assert.ok(r.btn.includes('全部保存'), '批量条按钮文案不符：' + r.btn);
        assert.equal(r.bodyClass, true, '批量条存在但 body 缺 has-batch');
      });

      await t.test('Z7-8 A13 离线首开：SW v5 PRECACHE 含两库，断网重载后渲染预览可用', async () => {
        const ctx2 = await browser.newContext();
        const p2 = await ctx2.newPage();
        const failed = [];
        p2.on('requestfailed', (req) => failed.push(req.url()));
        try {
          await p2.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
          await p2.evaluate(() => navigator.serviceWorker.ready.then(() => true));
          await p2.reload({ waitUntil: 'domcontentloaded', timeout: 15000 });
          await p2.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 10000 });
          await ctx2.setOffline(true);
          await p2.reload({ waitUntil: 'domcontentloaded', timeout: 15000 });
          const off = await p2.evaluate(() => {
            let html = '';
            try { html = window.__doc2md.renderMarkdown('# offline'); } catch (e) { html = 'ERR:' + e.message; }
            return {
              marked: typeof window.marked,
              purify: typeof (window.DOMPurify && window.DOMPurify.sanitize),
              render: typeof ((window.__doc2md || {}).renderMarkdown),
              html: html,
            };
          });
          assert.equal(off.marked, 'object', '离线重载后 window.marked 不可用（PRECACHE 缺 vendor/marked.min.js）；失败请求：' + JSON.stringify(failed));
          assert.equal(off.purify, 'function', '离线重载后 DOMPurify.sanitize 不可用（PRECACHE 缺 vendor/dompurify.min.js）；失败请求：' + JSON.stringify(failed));
          assert.equal(off.render, 'function', '离线重载后 renderMarkdown 不可用');
          assert.ok(String(off.html).includes('<h1'), '离线重载后渲染结果异常：' + String(off.html).slice(0, 120));
        } finally {
          await ctx2.setOffline(false).catch(() => {});
          await ctx2.close();
        }
      });

      assert.deepEqual(errs, [], '页面有 JS 错误：' + JSON.stringify(errs));
      await ctx.close();
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 Z8：转换结果列表（紧凑 / 多选 / 三点菜单 / 批量 / 100 文件）—— 卡 058 R2
//   口径：结果行默认折叠；行内只有 checkbox + 文件名/类型/大小/状态 + 三点菜单；
//   点行主体开全屏查看器；选择状态驱动底部批量操作；100 行不出现每行大按钮。
//   交互参考：Material Selection（勾选 + 批量工具条）与 WAI-ARIA Menu Button
//   （aria-haspopup / aria-expanded / role=menu）；只取结构，不引入依赖。
// ---------------------------------------------------------------------------
test('契约组 Z8：转换结果列表（紧凑 / 多选 / 菜单 / 批量 / 100 文件）—— 卡 058 R2', async (t) => {
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在——先看契约组 A0');
  let chromium;
  try { chromium = await loadPlaywright(); } catch (e) { assert.fail(e.message); return; }
  const server = await startServer(ROOT);
  try {
    let browser;
    try { browser = await launchBrowser(chromium); } catch (e) { assert.fail(e.message); return; }
    try {
      const ctx = await browser.newContext({ acceptDownloads: true });
      const page = await ctx.newPage();
      const errs = [];
      page.on('pageerror', (e) => errs.push(String(e.message)));
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });

      const files100 = Array.from({ length: 100 }, (_, i) => ({
        name: 'z8-' + i + '.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('# 文件 ' + i + '\n\n内容 ' + i + '\n', 'utf8'),
      }));

      await t.test('Z8-0 100 个文件：紧凑行 / 行高 ≤100 / 无每行大按钮 / 计数正确', async () => {
        const t0 = Date.now();
        await page.setInputFiles('input[type=file]', files100);
        await page.waitForFunction(
          () => /完成：共 100 个文件/.test((document.querySelector('#status') || {}).textContent || ''),
          null,
          { timeout: 90000 }
        );
        const ms = Date.now() - t0;
        const r = await page.evaluate(() => {
          const rows = [...document.querySelectorAll('#results .result-row')];
          const heights = rows.map((x) => Math.round(x.getBoundingClientRect().height));
          return {
            rows: rows.length,
            maxH: Math.max(...heights),
            actions: document.querySelectorAll('#results .card-actions').length,
            menuBtns: document.querySelectorAll('#results .row-menu-btn').length,
            panelHidden: document.getElementById('resultsPanel').hidden,
            countText: document.getElementById('resultsCount').textContent,
            pageH: Math.round(document.body.scrollHeight),
            firstName: document.querySelector('#results .result-row .name').textContent,
            firstNameW: Math.round(document.querySelector('#results .result-row .name').getBoundingClientRect().width),
          };
        });
        console.log('[Z8-0] 100 文件渲染耗时 = ' + ms + ' ms；maxRowH=' + r.maxH + 'px；pageH=' + r.pageH + 'px');
        assert.equal(r.rows, 100, '结果行数=' + r.rows);
        assert.ok(r.maxH <= 100, '最大行高=' + r.maxH + 'px（应 ≤100，避免 100 文件把页面撑爆）');
        assert.equal(r.actions, 0, '每行仍有 .card-actions 大按钮（应全部收进三点菜单）');
        assert.equal(r.menuBtns, 100, '三点菜单数=' + r.menuBtns);
        assert.equal(r.panelHidden, false, '结果面板未显示');
        assert.ok(r.countText.includes('100'), '结果计数未显示 100：' + r.countText);
        assert.equal(r.firstName, 'z8-0.txt', '结果行文件名缺失/错误：' + JSON.stringify(r.firstName));
        assert.ok(r.firstNameW > 0, '结果行文件名宽度为 0（被 meta 的 100% 挤掉）：' + r.firstNameW);
        assert.ok(ms < 60000, '100 文件转换耗时 ' + ms + 'ms');
        assert.ok(r.pageH < 20000, '100 行页面高度 ' + r.pageH + 'px（应远小于 100×大卡片）');
      });

      await t.test('Z8-1 选择：单选 → indeterminate；全选/取消全选；批量条显示且不遮挡', async () => {
        await page.locator('.result-row .row-select').first().click();
        const one = await page.evaluate(() => ({
          selected: document.getElementById('selectedCount').textContent,
          indeterminate: document.getElementById('selectAll').indeterminate,
          batchHidden: document.getElementById('batchBar').hidden,
        }));
        assert.equal(one.selected, '1', '单选后计数=' + one.selected);
        assert.equal(one.indeterminate, true, '单选后全选框应为 indeterminate');
        assert.equal(one.batchHidden, false, '有选择时批量条应显示');
        await page.locator('#selectAllBtn').click();
        const all = await page.evaluate(() => ({
          selected: document.getElementById('selectedCount').textContent,
          checked: document.getElementById('selectAll').checked,
          indeterminate: document.getElementById('selectAll').indeterminate,
          batchCount: document.getElementById('batchCount').textContent,
        }));
        assert.equal(all.selected, '100', '全选后已选=' + all.selected);
        assert.equal(all.checked, true, '全选后全选框应 checked');
        assert.equal(all.indeterminate, false, '全选后不应 indeterminate');
        assert.equal(all.batchCount, '100', '批量条计数=' + all.batchCount);
        await page.locator('#batchClose').click();
        const cleared = await page.evaluate(() => ({
          selected: document.getElementById('selectedCount').textContent,
          batchHidden: document.getElementById('batchBar').hidden,
        }));
        assert.equal(cleared.selected, '0', '取消选择后计数=' + cleared.selected);
        assert.equal(cleared.batchHidden, true, '取消选择后批量条应隐藏');
      });

      await t.test('Z8-2 事件隔离：点选择框/菜单不打开预览；菜单「查看 Markdown」打开全屏', async () => {
        const viewerHidden0 = await page.evaluate(() => document.getElementById('mdViewer').hidden);
        assert.equal(viewerHidden0, true);
        await page.locator('.result-row .row-select').first().click();
        await page.locator('.result-row .row-menu-btn').first().click();
        const state = await page.evaluate(() => ({
          viewerHidden: document.getElementById('mdViewer').hidden,
          /* 卡 090 断言过户（原句：menuVisible: !document.querySelector('.row-menu').hidden,） */
          menuVisible: !document.getElementById('actionSheet').hidden,
          expanded: document.querySelector('.row-menu-btn').getAttribute('aria-expanded'),
        }));
        assert.equal(state.viewerHidden, true, '点选择框/菜单误打开了预览');
        assert.equal(state.menuVisible, true, '三点菜单未展开');
        assert.equal(state.expanded, 'true', 'aria-expanded 未同步');
        /* 卡 090 断言过户（原句：await page.locator('.row-menu:visible button', { hasText: '查看 Markdown' }).first().click();） */
        await page.locator('#actionSheet:visible button', { hasText: '查看 Markdown' }).first().click();
        await page.waitForSelector('#mdViewer:not([hidden])', { timeout: 5000 });
        const opened = await page.evaluate(() => ({ name: document.getElementById('mdViewerName').textContent, hidden: document.getElementById('mdViewer').hidden }));
        assert.equal(opened.hidden, false, '菜单「查看 Markdown」未打开全屏查看器');
        assert.ok(opened.name.endsWith('.txt'), '查看器标题不是文件名：' + opened.name);
        await page.locator('#mdViewerClose').click();
        await page.locator('#batchClose').click();
      });

      await t.test('Z8-3 批量复制：多文件按文件名分段，分隔符明确；失败不报成功', async () => {
        await page.evaluate(() => {
          window.__clip = '';
          Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText: async (text) => { window.__clip = text; } },
          });
        });
        const checks = page.locator('.result-row .row-select');
        await checks.nth(0).click();
        await checks.nth(1).click();
        await page.locator('#batchCopy').click();
        await page.waitForFunction(() => String(window.__clip || '').length > 0, null, { timeout: 5000 });
        const clip = await page.evaluate(() => window.__clip);
        assert.ok(clip.includes('===== z8-0.txt ====='), '批量复制缺文件名分隔符（z8-0）：' + clip.slice(0, 160));
        assert.ok(clip.includes('===== z8-1.txt ====='), '批量复制缺文件名分隔符（z8-1）');
        assert.ok(clip.includes('内容 0'), '批量复制缺第一个文件内容');
        // 负例：剪贴板拒写 + execCommand 返回 false ⇒ 不得报「已复制」
        await page.evaluate(() => {
          Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText: async () => { throw new Error('denied'); } },
          });
          document.execCommand = () => false;
        });
        await page.locator('#batchCopy').click();
        await page.waitForFunction(() => /复制失败/.test((document.querySelector('#status') || {}).textContent || ''), null, { timeout: 5000 });
        const failStatus = await page.evaluate(() => (document.querySelector('#status') || {}).textContent || '');
        assert.ok(failStatus.includes('复制失败'), '剪贴板失败未报错：' + JSON.stringify(failStatus));
        assert.ok(!failStatus.includes('已复制'), '剪贴板失败却报了成功：' + JSON.stringify(failStatus));
        await page.locator('#batchClose').click();
      });

      await t.test('Z8-4 卡077 结果卡：失败行可选择和操作，无预览；批量只处理成功行；全失败列表可见（F1）', async () => {
        await page.setInputFiles('input[type=file]', {
          name: 'z8-broken.docx',
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          buffer: Buffer.alloc(0),
        });
        await page.waitForFunction(() => document.querySelectorAll('#results .result-row.failed').length === 1, null, { timeout: 30000 });
        /* 卡 090 断言过户（原句：actions: [...row.querySelectorAll('.row-menu button')].map((item) => item.textContent), —— 全局单例 #actionSheet 需先点开 .row-menu-btn） */
        await page.locator('#results .result-row.failed .row-menu-btn').click();
        const failed = await page.evaluate(() => {
          const row = document.querySelector('#results .result-row.failed');
          return {
            checkboxDisabled: row.querySelector('.row-select').disabled,
            menuButtons: row.querySelectorAll('.row-menu-btn').length,
            actions: [...document.querySelectorAll('#actionSheet .sheet-list button')].map((item) => item.textContent),
            preview: row.querySelectorAll('.row-preview').length,
          };
        });
        await page.keyboard.press('Escape');
        assert.equal(failed.checkboxDisabled, false, '失败行选择框应启用');
        assert.equal(failed.menuButtons, 1, '失败行应有一个三点菜单入口');
        assert.deepEqual(failed.actions, ['查看错误', '复制错误', '移除'], '失败行菜单应仅包含三项');
        assert.equal(failed.preview, 0, '失败行仍有预览入口');
        await page.evaluate(() => {
          window.__saved = [];
          window.Capacitor = {
            getPlatform: () => 'android',
            Plugins: { Doc2mdNative: { saveText: (arg) => { window.__saved.push(arg.filename); return Promise.resolve({ filename: arg.filename }); } } },
          };
        });
        await page.locator('#selectAllBtn').click();
        const failedCheck = page.locator('#results .result-row.failed .row-select');
        assert.equal(await failedCheck.isChecked(), false, '转换页全选不得勾选失败行');
        assert.equal(await page.locator('#selectedCount').textContent(), '100', '转换页全选应勾选全部成功行');
        await failedCheck.check();
        assert.equal(await page.locator('#selectedCount').textContent(), '101', '批量保存用例应显式混选失败行');
        await page.locator('#batchSave').click();
        await page.waitForFunction(() => window.__saved.length >= 100, null, { timeout: 30000 });
        const saved = await page.evaluate(() => window.__saved);
        assert.equal(saved.length, 100, '批量保存文件数=' + saved.length + '（应只保存 100 个成功行）');
        assert.ok(!saved.includes('z8-broken.docx'), '批量保存包含失败文件');
        await page.locator('#batchClose').click();

        /* 卡 066 · R1（F1 回归）：**只有失败文件**时结果列表不得整体隐藏 ——
         * 报告样本：内容 `%PDF-1.7\nbroken\n%%EOF` 的 broken.pdf ⇒ PDF.js 报 `Invalid PDF structure`。
         * 病（改前 `paintSearchChrome` 只数 `r.success`）：visibleCount=0 ⇒ `#results` 整块 display:none，
         * 用户只看到「完成：0 成功 / 1 失败」，看不到文件名与原因（blocker）。 */
        const ctxFail = await browser.newContext({ acceptDownloads: true });
        const pFail = await ctxFail.newPage();
        try {
          await pFail.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
          await pFail.setInputFiles('input[type=file]', {
            name: 'broken.pdf',
            mimeType: 'application/pdf',
            buffer: Buffer.from('%PDF-1.7\nbroken\n%%EOF\n', 'utf8'),
          });
          await pFail.waitForFunction(() => document.querySelectorAll('#results .result-row.failed').length >= 1, null, { timeout: 30000 });
          await pFail.waitForTimeout(200); // paintSearchChrome 已落 DOM
          const allFail = await pFail.evaluate(() => {
            const rows = [...document.querySelectorAll('#results .result-row')];
            const failed = document.querySelector('#results .result-row.failed');
            return {
              listHidden: document.getElementById('results').hidden,
              visible: rows.filter((x) => x.getClientRects().length > 0).length,
              successRows: rows.filter((x) => !x.classList.contains('failed')).length,
              name: failed ? (failed.querySelector('.name') || {}).textContent || '' : '',
              text: failed ? failed.innerText : '',
            };
          });
          assert.equal(allFail.successRows, 0, '样本应只有失败行（成功行=' + allFail.successRows + '）');
          assert.equal(allFail.listHidden, false, '全部失败时结果列表被隐藏（F1 回归）：用户看不到文件名与原因');
          assert.ok(allFail.visible >= 1, '全部失败时可见结果行=' + allFail.visible + '（应为 1）');
          assert.equal(allFail.name, 'broken.pdf', '失败行缺文件名：' + JSON.stringify(allFail.name));
          assert.ok(/Invalid PDF structure/.test(allFail.text), '失败行缺失败原因：' + JSON.stringify(allFail.text.slice(0, 160)));
        } finally {
          await ctxFail.close();
        }
        await verifyResultCardActions(browser, server.base);
      });

      await t.test('Z8-5 转换页通过全屏搜索按文件名过滤', async () => {
        const entry = page.locator('#filesSearchBtn');
        const search = page.locator('#searchPage');
        const input = search.locator('#searchPageInput');
        const rows = search.locator('.result-row:visible');
        await entry.click();
        assert.equal(await search.isVisible(), true, '转换页未打开全屏搜索');
        assert.equal(await entry.getAttribute('aria-controls'), 'searchPage');
        const total = await rows.count();
        assert.equal(total, 101, '空查询必须显示本次全部转换结果');
        await input.fill('Z8-9');
        const matches = await rows.locator('.name').allTextContents();
        assert.ok(matches.length > 0 && matches.length < total);
        assert.ok(matches.every((name) => name.toLowerCase().includes('z8-9')));
        assert.equal(await search.locator('#searchPageCount').textContent(), matches.length + ' 条');
        await input.fill('不存在的转换结果');
        assert.equal(await rows.count(), 0);
        assert.match(await search.locator('#searchPageEmpty').innerText(), /没有匹配/);
        await search.locator('#searchPageClear').click();
        assert.equal(await rows.count(), total);
        await search.locator('#searchPageBack').click();
        assert.equal(await page.locator('#panel-convert #results .result-row:visible').count(), total);
      });

      assert.deepEqual(errs, [], '页面有 JS 错误：' + JSON.stringify(errs));
      await ctx.close();
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

async function verifyResultCardActions(browser, base) {
  const ctx = await browser.newContext({
    viewport: { width: 320, height: 700 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
    acceptDownloads: true,
  });
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
      window.__clip = '';
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async (text) => { window.__clip = text; } },
      });
    });
    await page.goto(base + '/index.html', { waitUntil: 'domcontentloaded' });
    await page.setInputFiles('input[type=file]', [
      { name: 'kept.txt', mimeType: 'text/plain', buffer: Buffer.from('kept Markdown') },
      { name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nbroken\n%%EOF\n') },
    ]);
    const failed = page.locator('.result-row.failed');
    const success = page.locator('.result-row:not(.failed)');
    await failed.waitFor();
    const menuBtn = failed.locator('.row-menu-btn');
    assert.equal(await menuBtn.count(), 1, '失败行缺菜单入口');
    /* 卡 090 断言过户（原句：assert.deepEqual(await success.getByRole('menuitem', { includeHidden: true }).allTextContents(), ['查看 Markdown', '复制 Markdown', '下载 .md', '移除'], '无资产成功行保留现有操作并追加移除');） */
    await success.locator('.row-menu-btn').click();
    assert.deepEqual(await page.locator('#actionSheet').getByRole('menuitem').allTextContents(),
      ['查看 Markdown', '复制 Markdown', '下载 .md', '移除'], '无资产成功行保留现有操作并追加移除');
    await page.keyboard.press('Escape');

    const failedCheck = failed.getByRole('checkbox');
    await failedCheck.press('Space');
    assert.equal(await failedCheck.isChecked(), true);
    assert.match(await failed.getAttribute('class'), /\bselected\b/);
    assert.equal(await page.locator('#batchCopy').isDisabled(), true);
    assert.equal(await page.locator('#batchSave').isDisabled(), true);
    await failedCheck.uncheck();
    assert.equal(await page.locator('#batchBar').isVisible(), false);
    await failedCheck.check();
    await success.getByRole('checkbox').check();
    const markdown = await success.locator('textarea.md').inputValue();
    assert.match(markdown, /kept Markdown/);
    await page.locator('#batchCopy').click();
    await page.waitForFunction((text) => window.__clip === text, markdown);

    const errorText = (await failed.locator('.row-error').textContent()).replace(/^❌ /, '');
    assert.match(errorText, /Invalid PDF structure/);
    await failed.locator('.name').click();
    assert.equal(await page.locator('#mdViewer').isVisible(), false, '点击失败行不应开启预览');
    await menuBtn.press('Enter');
    /* 卡 090 断言过户（原句：const menu = failed.getByRole('menu');） */
    const menu = page.locator('#actionSheet .sheet-panel');
    const menuBox = await menu.boundingBox();
    const failTrigger = await menuBtn.boundingBox();
    const successTrigger = await success.locator('.row-menu-btn').boundingBox();
    assert.ok(menuBox.x >= 0 && menuBox.x + menuBox.width <= 320, '320px 下失败菜单横向溢出');
    assert.ok(failTrigger.width >= successTrigger.width && failTrigger.height >= successTrigger.height, '失败行菜单触控目标偏小');
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: '查看错误' });
    await dialog.waitFor();
    assert.equal(await dialog.getByText('broken.pdf', { exact: true }).isVisible(), true);
    assert.equal(await dialog.locator('pre').textContent(), errorText);
    const dialogBox = await dialog.boundingBox();
    assert.ok(dialogBox.x >= 0 && dialogBox.x + dialogBox.width <= 320, '320px 下错误面板横向溢出');
    assert.equal(await page.locator('#mdViewer').isVisible(), false);
    await page.keyboard.press('Escape');
    assert.equal(await dialog.isVisible(), false);
    assert.equal(await menuBtn.evaluate((el) => el === document.activeElement), true, '关闭错误面板应回到菜单按钮');

    await clickRowMenuAction(page, failed, '复制错误');
    await page.waitForFunction((raw) => window.__clip === raw, errorText);
    await page.evaluate(() => {
      navigator.clipboard.writeText = async () => { throw new Error('denied'); };
      document.execCommand = () => false;
    });
    await clickRowMenuAction(page, failed, '复制错误');
    await dialog.getByText('复制失败', { exact: false }).waitFor();
    assert.match(await dialog.innerText(), /手动.*复制/);
    await dialog.getByRole('button', { name: '关闭' }).click();

    const downloaded = page.waitForEvent('download');
    await clickRowMenuAction(page, success, '下载 .md');
    const download = await downloaded;
    assert.equal(download.suggestedFilename(), 'kept.md');
    await page.evaluate(() => {
      window.__clip = '';
      navigator.clipboard.writeText = (text) => new Promise((resolve) => {
        window.__finishCopy = () => { window.__clip = text; resolve(); };
      });
    });
    await page.locator('#batchCopy').click();
    assert.equal(await page.locator('#batchCopy').isDisabled(), true);
    await clickRowMenuAction(page, success, '移除');
    await page.evaluate(() => window.__finishCopy());
    await page.waitForFunction((text) => window.__clip === text, markdown);
    assert.equal(await success.count(), 0);
    assert.equal(fs.readFileSync(await download.path(), 'utf8'), markdown, '移除结果卡不影响已下载文件');
    assert.equal(await failedCheck.isChecked(), true);
    assert.equal(await page.locator('#selectedCount').textContent(), '1');
    assert.equal(await page.locator('#batchCopy').isDisabled(), true);
    assert.equal(await page.locator('#batchSave').isDisabled(), true);
    assert.equal(await page.locator('#results').isVisible(), true);
    await clickRowMenuAction(page, failed, '移除');
    assert.equal(await failed.count(), 0);
    assert.equal(await page.locator('#resultsPanel').isVisible(), false);
    assert.equal(await page.locator('#batchBar').isVisible(), false);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
}

// ---------------------------------------------------------------------------
// 契约组 Z9：用本 App 打开 .md（卡 059 · B018 / A7.6-A7）—— 先红
//   口径（卡面 §4 A1/A5/A6/A8/A9/A11）：
//   · manifest：VIEW + DEFAULT + exported，三档 MIME（text/markdown / text/x-markdown / text/plain），
//     另有一条 */* 且带 pathPattern（覆盖 .md / .markdown 的两种形态）——纯函数校验，改坏字符串必报；
//   · 负例必红：application/octet-stream 无 pathPattern / */* 无 pathPattern / READ_·WRITE_·MANAGE_ 权限 / FileProvider；
//   · 测试缝 window.__doc2md.openExternal 驱动完整流程：两态（渲染/原文）、失败语义、零外发、>4 MB 截断提示；
//   · 「复制原文」走未归一化的原始文本（A7 的 sha256 口径），textarea 走 CRLF 归一后的文本（A8）。
//   ⚠️ 组号：卡面写「新增组 Z8」，但 Z8 已被卡 058 R2 占用（Z8-0…Z8-5）⇒ 按编号不重复改用 Z9（回执登记）。
// ---------------------------------------------------------------------------
const MANIFEST_PATH = nodePath.join(ROOT, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');

/** A1/A5：manifest 纯函数校验（输入 XML 文本 → 问题列表；空数组 = 通过）。 */
function validateOpenWithManifest(xml) {
  const issues = [];
  const text = String(xml || '').replace(/<!--[\s\S]*?-->/g, '');
  if (/<provider\b/i.test(text)) issues.push('出现 <provider>（FileProvider 不在本卡范围）');
  for (const m of text.matchAll(/<uses-permission[^>]*android:name="([^"]+)"/g)) {
    if (m[1] !== 'android.permission.INTERNET') issues.push('出现非 INTERNET 权限：' + m[1]);
  }
  if (/android:scheme="file"/.test(text)) issues.push('出现 file scheme（A10：本卡不读 file://）');
  const filters = [];
  const actRe = /<activity\b([\s\S]*?)>([\s\S]*?)<\/activity>/g;
  let am;
  while ((am = actRe.exec(text))) {
    const exported = /android:exported="true"/.test(am[1]);
    const body = am[2];
    const fRe = /<intent-filter>([\s\S]*?)<\/intent-filter>/g;
    let fm;
    while ((fm = fRe.exec(body))) filters.push({
      exported, body: fm[1],
      main: /android:name="\.MainActivity"/.test(am[1]) && /android:launchMode="singleTask"/.test(am[1]),
    });
  }
  if (!filters.some((f) => f.exported)) issues.push('没有 exported="true" 的 activity');
  // 普通分享只有 EXTRA_STREAM，没有 data URI。scheme 由接收端逐件验证。
  const sends = filters.filter(f => /android\.intent\.action\.SEND\b|android\.intent\.action\.SEND_MULTIPLE\b/.test(f.body));
  const actions = ['SEND', 'SEND_MULTIPLE'];
  const types = [
    'application/pdf', 'image/*', 'text/html',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ].sort();
  if (!sends.length) issues.push('缺少分享入口');
  for (const { body, exported, main } of sends) {
    const names = [...body.matchAll(/android:name="android.intent.action.([^"]+)"/g)].map(m => m[1]).sort();
    const mime = [...body.matchAll(/android:mimeType="([^"]+)"/g)].map(m => m[1]).sort();
    if (!exported || !main || names.join() !== actions.join() ||
        !body.includes('android.intent.category.DEFAULT') || /android:scheme\s*=/.test(body) ||
        mime.join() !== types.join()) issues.push('分享入口活动、动作或 MIME 不符');
  }
  const isView = (f) => /android\.intent\.action\.VIEW/.test(f.body) && /android\.intent\.category\.DEFAULT/.test(f.body);
  const view = filters.filter((f) => f.exported && isView(f));
  if (view.length === 0) issues.push('没有 exported activity 声明 VIEW + DEFAULT');
  const mimes = new Set();
  for (const f of view) for (const m of f.body.matchAll(/android:mimeType="([^"]+)"/g)) mimes.add(m[1]);
  for (const need of ['text/markdown', 'text/x-markdown', 'text/plain']) {
    if (!mimes.has(need)) issues.push('VIEW filter 缺 MIME：' + need);
  }
  for (const f of filters) {
    const star = /android:mimeType="\*\/\*"/.test(f.body);
    const octet = /android:mimeType="application\/octet-stream"/.test(f.body);
    if ((star || octet) && !/android:pathPattern=/.test(f.body)) {
      issues.push((star ? '*/*' : 'application/octet-stream') + ' 所在 filter 无 pathPattern');
    }
  }
  const patterns = new Set();
  for (const f of filters) for (const m of f.body.matchAll(/android:pathPattern="([^"]+)"/g)) patterns.add(m[1]);
  // F4（卡 059 退回）：aapt2 会把源 XML 的 `\.` 归一成 `.`（APK 内实测 `.*.md`）。
  // Android SIMPLE_GLOB 里 `.` 是字面量 ⇒ 两种写法语义相同，断言按归一后比较（真机 URI 负例另测）。
  const normalized = new Set([...patterns].map((s) => s.replace(/\\./g, '.')));
  for (const ext of ['md', 'markdown']) {
    for (const p of ['.*.' + ext, '.*..*.' + ext]) {
      if (!normalized.has(p)) issues.push('pathPattern 缺形态：' + p);
    }
  }
  if (!filters.some((f) => /android:scheme="content"/.test(f.body) && isView(f))) {
    issues.push('VIEW filter 未声明 content scheme');
  }
  return issues;
}

const openExternalInPage = (page, payload) =>
  page.evaluate((p) => window.__doc2md.openExternal(p), payload);

async function readViewer(page) {
  return page.evaluate(() => {
    const v = document.getElementById('mdViewer');
    const body = document.getElementById('mdViewerBody');
    const ta = body ? body.querySelector('textarea.md-viewer-raw') : null;
    return {
      hidden: v ? v.hidden : true,
      name: document.getElementById('mdViewerName').textContent,
      preview: document.getElementById('mdViewerPreview').getAttribute('aria-pressed'),
      raw: document.getElementById('mdViewerRaw').getAttribute('aria-pressed'),
      bodyText: body ? body.textContent.slice(0, 400) : '',
      value: ta ? ta.value : null,
      cut: body ? body.innerHTML.indexOf('渲染预览已截断') >= 0 : false,
    };
  });
}

async function closeViewer(page) {
  await page.evaluate(() => {
    const v = document.getElementById('mdViewer');
    if (v && !v.hidden) document.getElementById('mdViewerClose').click();
  });
}

test('契约组 Z9：用本 App 打开 .md（卡 059 · B018）—— 先红', async (t) => {
  await t.test('Z9-0 A1 manifest 声明齐全（VIEW+DEFAULT+exported / 三档 MIME / */*+pathPattern）', async () => {
    const xml = fs.readFileSync(MANIFEST_PATH, 'utf8');
    assert.deepEqual(validateOpenWithManifest(xml), [], 'manifest 校验未通过');
  });

  await t.test('Z9-1 A1 负例：四类改坏必须被纯函数报出', async () => {
    const good = fs.readFileSync(MANIFEST_PATH, 'utf8');
    const noPattern = good.replace(/android:pathPattern="[^"]*"/g, '');
    assert.ok(validateOpenWithManifest(noPattern).some((s) => s.indexOf('*/*') >= 0), '去掉 pathPattern 未报 */*');
    const octet = good.replace(
      '</activity>',
      '<intent-filter><action android:name="android.intent.action.VIEW" /><category android:name="android.intent.category.DEFAULT" /><data android:mimeType="application/octet-stream" /></intent-filter></activity>'
    );
    assert.ok(validateOpenWithManifest(octet).some((s) => s.indexOf('octet-stream') >= 0), 'octet-stream 无 pathPattern 未报');
    const perm = good.replace(
      '<uses-permission android:name="android.permission.INTERNET" />',
      '<uses-permission android:name="android.permission.INTERNET" /><uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" />'
    );
    assert.ok(validateOpenWithManifest(perm).some((s) => s.indexOf('READ_EXTERNAL_STORAGE') >= 0), '新增 READ_ 权限未报');
    const provider = good.replace('</application>', '<provider android:name="x" android:authorities="y" /></application>');
    assert.ok(validateOpenWithManifest(provider).some((s) => s.indexOf('provider') >= 0), '新增 FileProvider 未报');
  });

  await t.test('Z9 分享入口拒绝缺失、错误活动、scheme 和越界 MIME', () => {
    const xml = fs.readFileSync(MANIFEST_PATH, 'utf8');
    const send = xml.match(/<intent-filter>(?:(?!<\/intent-filter>)[\s\S])*?action\.SEND[\s\S]*?<\/intent-filter>/)?.[0];
    assert.ok(send);
    for (const broken of [
      xml.replace(send, ''), xml.replace('android:exported="true"', ''), xml.replace('singleTask', 'standard'),
      ...['action.SEND"', 'action.SEND_MULTIPLE"', 'category.DEFAULT', 'text/html'].map(s => xml.replace(send, send.replace(s, ''))),
      ...['scheme="content"', 'scheme="file"', 'mimeType="*/*"', 'mimeType="text/plain"', 'mimeType="application/octet-stream"']
        .map(attr => xml.replace(send, send.replace('</intent-filter>', '<data android:' + attr + ' /></intent-filter>'))),
    ]) {
      assert.notEqual(broken, xml);
      assert.ok(validateOpenWithManifest(broken).length);
    }
  });

  await t.test('Z9-2 A5 权限面：仅 INTERNET，且无 <provider>', async () => {
    const xml = fs.readFileSync(MANIFEST_PATH, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
    const perms = [...xml.matchAll(/<uses-permission[^>]*android:name="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(perms, ['android.permission.INTERNET'], '权限集合不是只有 INTERNET：' + JSON.stringify(perms));
    assert.equal(/<provider\b/i.test(xml), false, 'manifest 出现 <provider>');
  });

  let chromium;
  try { chromium = await loadPlaywright(); } catch (e) { assert.fail(e.message); return; }
  const server = await startServer(ROOT);
  try {
    let browser;
    try { browser = await launchBrowser(chromium); } catch (e) { assert.fail(e.message); return; }
    try {
      const ctx = await browser.newContext({ viewport: { width: 412, height: 892 } });
      const page = await ctx.newPage();
      const errs = [];
      page.on('pageerror', (e) => errs.push('pageerror: ' + String(e.message)));
      page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });

      await t.test('Z9-3 A9 测试缝：window.__doc2md.openExternal 已暴露', async () => {
        const kind = await page.evaluate(() => typeof (window.__doc2md || {}).openExternal);
        assert.equal(kind, 'function', 'openExternal 不是函数：' + kind);
      });

      await t.test('Z9-4 A3/A8 .md 默认渲染态，标题 = 文件名，内容进预览', async () => {
        await closeViewer(page);
        await openExternalInPage(page, { name: 'hello.md', mime: 'text/markdown', text: '# 标题\n\n正文 **粗体**' });
        const s = await readViewer(page);
        assert.equal(s.hidden, false, '查看器未打开');
        assert.equal(s.name, 'hello.md');
        assert.equal(s.preview, 'true', 'md 未默认渲染态');
        assert.ok(s.bodyText.indexOf('标题') >= 0, '渲染内容缺失：' + s.bodyText);
        const h1 = await page.locator('#mdViewerBody h1').count();
        assert.equal(h1, 1, '标题未渲染成 h1：' + h1);
      });

      await t.test('Z9-5 A8 text/plain 默认原文态；扩展名优先于 MIME', async () => {
        await closeViewer(page);
        await openExternalInPage(page, { name: 'plain.txt', mime: 'text/plain', text: '# 不是标题\n第二行' });
        const s1 = await readViewer(page);
        assert.equal(s1.preview, 'false', 'text/plain 未默认原文态');
        assert.equal(s1.value, '# 不是标题\n第二行', 'textarea 与读入文本不一致');
        await closeViewer(page);
        await openExternalInPage(page, { name: 'as-plain.md', mime: 'text/plain', text: '# 标题' });
        const s2 = await readViewer(page);
        assert.equal(s2.preview, 'true', '.md 被 text/plain 抢成原文态（扩展名应优先）');
      });

      await t.test('Z9-6 A8 归一纯函数（CRLF/CR/LF 等价 + BOM 不动）+ textarea/复制一致', async () => {
        // F17：直接断言纯函数输出 —— 旧实现 replace(/\r\n/g) 在单独 CR 下必红（textarea 自归一不再是借口）。
        const norm = await page.evaluate((cases) => {
          const f = (window.__doc2md || {}).normalizeExternalText;
          if (typeof f !== 'function') return { missing: true };
          return cases.map((c) => f(c));
        }, ['a\r\nb', 'a\rb', 'a\nb', '\uFEFF# 标题\r\n']);
        assert.equal(norm.missing, undefined, 'window.__doc2md.normalizeExternalText 未暴露');
        assert.deepEqual(norm, ['a\nb', 'a\nb', 'a\nb', '\uFEFF# 标题\n'], '归一纯函数输出不对');
        await closeViewer(page);
        await page.evaluate(() => {
          window.__copied = null;
          Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText: (t) => { window.__copied = t; return Promise.resolve(); } },
          });
        });
        await openExternalInPage(page, { name: 'cr.txt', mime: 'text/plain', text: 'a\rb' });
        assert.equal((await readViewer(page)).value, 'a\nb', 'textarea 与归一后文本不一致');
        await page.locator('#mdViewerCopy').click();
        await page.waitForTimeout(120);
        assert.equal(await page.evaluate(() => window.__copied), 'a\rb', '复制原文被归一化（A8 要求 == 源）');
      });

      await t.test('Z9-7 A6 失败语义四类：界面有该类文字 + 主区域非空白', async () => {
        const cases = [
          ['no_access', /权限|读取/],
          ['empty', /空/],
          ['binary', /文本|二进制/],
          ['too_large', /上限|过大/],
          ['read_failed', /失败|重试/],
        ];
        for (const pair of cases) {
          await closeViewer(page);
          await page.evaluate(() => { document.getElementById('status').textContent = ''; });
          await openExternalInPage(page, { name: 'bad.md', mime: 'text/markdown', error: pair[0] });
          const r = await page.evaluate(() => ({
            status: document.getElementById('status').textContent,
            body: document.getElementById('mdViewerBody').textContent.trim(),
            hidden: document.getElementById('mdViewer').hidden,
          }));
          assert.equal(r.hidden, false, pair[0] + '：查看器未打开');
          assert.ok(pair[1].test(r.status), pair[0] + '：状态栏缺该类文字 → ' + r.status);
          assert.ok(r.body.length > 0, pair[0] + '：主区域空白');
        }
      });

      await t.test('Z9-8 A9 外部 md 零外发 + DOMPurify 在链路上', async () => {
        await closeViewer(page);
        const external = [];
        const handler = (route) => {
          const u = route.request().url();
          if (!u.startsWith(server.base)) { external.push(u); return route.abort(); }
          return route.continue();
        };
        await ctx.route('**/*', handler);
        try {
          await page.evaluate(() => {
            window.__xss = undefined;
            window.__purifyCalls = 0;
            const orig = window.DOMPurify.sanitize;
            window.DOMPurify.sanitize = function () {
              window.__purifyCalls += 1;
              return orig.apply(this, arguments);
            };
          });
          const md = XSS_CORPUS.map((p) => p[1]).join('\n\n') +
            '\n\n<img src="https://evil.example/x.png" srcset="https://evil.example/x2.png 2x">' +
            '\n\n<video poster="https://evil.example/p.jpg"><source src="https://evil.example/v.mp4"></video>' +
            '\n\n<audio src="https://evil.example/a.mp3"></audio>';
          await openExternalInPage(page, { name: 'xss.md', mime: 'text/markdown', text: md });
          await page.waitForTimeout(400);
          const r = await page.evaluate(() => ({
            html: document.getElementById('mdViewerBody').innerHTML,
            xss: window.__xss,
            calls: window.__purifyCalls,
          }));
          assert.equal(r.xss, undefined, '外部 md 触发了 XSS');
          assertNoDangerous(r.html);
          assert.ok(r.calls > 0, 'DOMPurify.sanitize 未被调用（消毒不在链路上）');
          assert.equal(hasRemoteImg(r.html), false, '输出含外域图片 src');
          assert.deepEqual(external, [], '打开外部 md 触发了非本服务请求：' + JSON.stringify(external));
        } finally {
          await ctx.unroute('**/*', handler);
        }
      });

      await t.test('Z9-9 A7 >4 Mi 字符：JS 只拿预览 + 显式「大文件」提示（不静默）', async () => {
        await closeViewer(page);
        const big = 'a'.repeat(4 * 1024 * 1024 + 100);
        const res = await openExternalInPage(page, { name: 'big.md', mime: 'text/markdown', text: big });
        assert.equal(res && res.truncated, true, '>4 Mi 未标记 truncated');
        const status = await page.evaluate(() => document.getElementById('status').textContent);
        assert.ok(/仅预览/.test(status), '状态栏无「仅预览」提示：' + status);
        await page.locator('#mdViewerRaw').click();
        const rawText = await page.evaluate(() => document.getElementById('mdViewerBody').textContent);
        assert.ok(rawText.indexOf('全文未加载（文件过大）') >= 0, 'raw 态未显示「全文未加载」（A8b）');
      });

      await t.test('Z9-10 A7 ≤4 MB：全文可见（末尾 marker 出现），无 CUT_HINT', async () => {
        await closeViewer(page);
        const body = 'x'.repeat(1024 * 1024);
        const text = '# big\n\n' + body + '\n\nDOC2MD-059-END';
        await openExternalInPage(page, { name: 'mid.md', mime: 'text/markdown', text: text });
        await page.waitForTimeout(300);
        // ≤4 MB = 全文可看：分段渲染需要点「继续渲染」到底（A7 ① 的口径是「全文可看」，不是「首屏就全」）
        for (let i = 0; i < 30; i++) {
          const more = page.locator('#mdViewerBody .md-more');
          if ((await more.count()) === 0) break;
          await more.first().click();
          await page.waitForTimeout(80);
        }
        const r = await page.evaluate(() => ({
          text: document.getElementById('mdViewerBody').textContent,
          cut: document.getElementById('mdViewerBody').innerHTML.indexOf('渲染预览已截断') >= 0,
          more: document.querySelectorAll('#mdViewerBody .md-more').length,
        }));
        assert.equal(r.more, 0, '仍有未渲染段（继续渲染未走完）');
        assert.equal(r.cut, false, '≤4 MB 不应出现 CUT_HINT');
        assert.ok(r.text.indexOf('DOC2MD-059-END') >= 0, '末尾 marker 未出现在渲染结果');
      });

      await t.test('Z9-11 A9 负例：未消毒输出必须被检测器抓到（证明检测器敏感）', async () => {
        const raw = await page.evaluate(() => window.marked.parse('<img src="x" onerror="window.__xss=1">'));
        assert.throws(() => assertNoDangerous(raw), /输出含危险面/, '负例不成立：未消毒输出没有被检测器抓到');
      });

      await t.test('Z9-12 A7 单位 = UTF-16 字符（4.5 MB UTF-8 中文不触发截断）', async () => {
        await closeViewer(page);
        // 1.5M 个 '中'：UTF-16 length = 1.5M（< 4M），UTF-8 约 4.5 MB（> 4 MB）⇒ 若按字节判会误截。
        const text = '中'.repeat(1500000);
        await openExternalInPage(page, { name: 'cjk.md', mime: 'text/markdown', text: text });
        await page.waitForTimeout(300);
        const cut = await page.evaluate(() => document.getElementById('mdViewerBody').innerHTML.indexOf('渲染预览已截断') >= 0);
        assert.equal(cut, false, '4.5 MB UTF-8 / 1.5M 字符被误判为超限（单位应为 UTF-16 字符）');
      });

      await t.test('Z9-13 A1 aapt 归一：APK 内 .*.*.md 形态仍判合法（SIMPLE_GLOB 里 . 是字面量）', async () => {
        const xml = fs.readFileSync(MANIFEST_PATH, 'utf8').replace(/\\./g, '.');
        assert.deepEqual(validateOpenWithManifest(xml), [], 'aapt 归一后的形态被误判');
      });

      await t.test('Z9-14 A7 边界：恰好 4 Mi 字符不截、4 Mi+1 必截', async () => {
        await closeViewer(page);
        const exact = 'a'.repeat(4 * 1024 * 1024);
        const r1 = await openExternalInPage(page, { name: 'exact.md', mime: 'text/markdown', text: exact });
        assert.equal(r1 && r1.truncated, false, '恰好 4 Mi 被误判截断');
        await closeViewer(page);
        const over = 'a'.repeat(4 * 1024 * 1024 + 1);
        const r2 = await openExternalInPage(page, { name: 'over.md', mime: 'text/markdown', text: over });
        assert.equal(r2 && r2.truncated, true, '4 Mi+1 未截断');
      });

      await t.test('Z9-15 F19 generation：旧 seq 回包不得覆盖新请求', async () => {
        await closeViewer(page);
        await openExternalInPage(page, { name: 'new.md', mime: 'text/markdown', text: '# NEW', seq: 2 });
        await openExternalInPage(page, { name: 'old.md', mime: 'text/markdown', text: '# OLD', seq: 1 });
        const s = await readViewer(page);
        assert.equal(s.name, 'new.md', '旧回包覆盖了新请求');
        assert.ok(s.bodyText.indexOf('NEW') >= 0, '内容不是新请求的');
      });
      await closeViewer(page);
      assert.deepEqual(errs, [], '页面有 JS 错误：' + JSON.stringify(errs));
      await ctx.close();
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 契约组 Z10：App 转换历史库（卡 060 · 批次 2 · 2-5「文件」Tab）—— 先红
//   口径（2026-10-22 拍板）：只列本 App 转过的文件（⛔ 读全局 Download）· 原生 JSON（⛔ SQLite/localStorage）
//   · 上限 200 / FIFO 只删记录不删文件 · 稳定 UUID · 搜索只过滤 · 清除二次确认 · 打开/分享分工 · 零权限。
//   先红：改前 index.html 无 filesList / clearDialog / __doc2md.history ⇒ Z10-0/1/7/8 必红。
// ---------------------------------------------------------------------------
test('契约组 Z10：转换历史库（200 FIFO / 只记成功 / 只删记录 / 搜索 / 打开分享 / 零权限）—— 卡 060 先红', async (t) => {
  const HIST_SRC = nodePath.join(ROOT, 'src', 'history-store.js');
  const JAVA = nodePath.join(ROOT, 'android', 'app', 'src', 'main', 'java', 'io', 'github', 'sakuraqqq', 'doc2md', 'Doc2mdNativePlugin.java');
  const RELEASE_MANIFEST = nodePath.join(ROOT, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');

  await t.test('Z10-0 A1 静态：数据层存在 / LIMIT=200 只有一处 / 无 localStorage·indexedDB·外发', () => {
    assert.ok(fs.existsSync(HIST_SRC), 'src/history-store.js 不存在');
    const src = fs.readFileSync(HIST_SRC, 'utf8');
    assert.equal((src.match(/LIMIT = 200;/g) || []).length, 1, 'LIMIT=200 不是唯一一处（常量必须单一来源）');
    // 先剥注释再扫：文件头注释里写着「⛔ localStorage」本身不算能力（与 Z6-6 同一手法）。
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    for (const bad of ['localStorage', 'sessionStorage', 'indexedDB', 'fetch(', 'XMLHttpRequest', 'WebSocket']) {
      assert.equal(code.includes(bad), false, 'history-store.js 含禁用能力：' + bad);
    }
    assert.ok(src.includes('uuidV4'), '缺稳定 ID 生成');
    assert.ok(src.includes('randomUUID'), '缺 randomUUID 回退判据（旧 WebView）');
  });

  await t.test('Z10-1 A1/A3/A6/A7 静态：原子写 / 真实名 / 打开与分享分工 / 零权限', () => {
    const java = fs.readFileSync(JAVA, 'utf8');
    assert.ok(java.includes('doc2md-history.json'), '原生历史文件名缺失');
    assert.ok(java.includes('getFD().sync()'), '缺 fsync（原子写判据）');
    assert.ok(java.includes('renameTo'), '缺 rename（原子写判据）');
    assert.ok(java.indexOf('getFD().sync()') < java.indexOf('renameTo'), '顺序不对：必须先 fsync 再 rename');
    const save = java.match(/public void saveText\([^]*?\n    }/)?.[0] || '';
    assert.match(save, /new Output\([\s\S]*output\.finish\(session\)/);
    const wt = java.slice(java.indexOf('private final class Output implements SaveSession.Target'));
    assert.match(wt, /String actual = session\.commit\(\)/);
    assert.ok(wt.includes('queryDisplayName(target'), 'saveText 未回查 MediaStore 真实 DISPLAY_NAME');
    const openBlock = java.slice(java.indexOf('public void openContentUri'), java.indexOf('public void shareContentUri'));
    assert.ok(openBlock.includes('ACTION_VIEW'), '打开不是 ACTION_VIEW（⛔ 用 ACTION_SEND 代替）');
    assert.ok(openBlock.includes('FLAG_GRANT_READ_URI_PERMISSION'), '打开缺临时读授权');
    assert.ok(openBlock.includes('setClipData'), '打开缺 ClipData');
    const shareBlock = java.slice(java.indexOf('public void shareContentUri'), java.indexOf('private void startExternal'));
    assert.ok(shareBlock.includes('ACTION_SEND'), '分享不是 ACTION_SEND');
    assert.ok(shareBlock.includes('EXTRA_STREAM'), '分享缺 EXTRA_STREAM');
    assert.ok(shareBlock.includes('createChooser'), '分享缺 createChooser');
    const checkBlock = java.slice(java.indexOf('public void historyCheck'), java.indexOf('public void readContentUri'));
    assert.ok(checkBlock.includes('FileNotFoundException'), '核验未区分「不存在」与「无法确认」');
    const xml = fs.readFileSync(RELEASE_MANIFEST, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
    const perms = [...xml.matchAll(/<uses-permission[^>]*android:name="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(perms, ['android.permission.INTERNET'], 'release 权限面被改动：' + JSON.stringify(perms));
    assert.equal(xml.includes('<provider'), false, 'release manifest 出现 <provider>（⛔ 新增 FileProvider）');
  });

  let chromium;
  try {
    chromium = await loadPlaywright();
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  const server = await startServer(ROOT);
  try {
    let browser;
    try {
      browser = await launchBrowser(chromium);
    } catch (e) {
      assert.fail(e.message);
      return;
    }
    try {
      const ctx = await browser.newContext({ viewport: { width: 412, height: 892 } });
      const page = await ctx.newPage();
      const errs = [];
      page.on('pageerror', (e) => errs.push(String(e.message)));
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });

      await t.test('Z10-2 A2 200/201 FIFO：恰好 200 不淘汰；第 201 条恰好淘汰最旧一条', async () => {
        const r = await page.evaluate(async () => {
          const h = window.__doc2md.history;
          h.__reset();
          h.__setBackend('memory', { json: '' });
          await h.load();
          const base = Date.now();
          for (let i = 0; i < 200; i += 1) {
            await h.append({ name: 'f-' + i + '.md', uri: 'content://x/' + i, bytes: 100 + i, kind: 'md', createdAt: base + i });
          }
          const s200 = h.getState();
          const res = await h.append({ name: 'f-200.md', uri: 'content://x/200', bytes: 300, kind: 'md', createdAt: base + 200 });
          const s201 = h.getState();
          return {
            limit: h.LIMIT,
            n200: s200.records.length,
            n201: s201.records.length,
            hasNew: s201.records.some((x) => x.name === 'f-200.md'),
            oldGone: !s201.records.some((x) => x.name === 'f-0.md'),
            evictedName: res.evicted ? res.evicted.name : null,
          };
        });
        assert.equal(r.limit, 200, 'LIMIT 不是 200');
        assert.equal(r.n200, 200, '恰好 200 条时发生了淘汰');
        assert.equal(r.n201, 200, '第 201 条后不是 200 条');
        assert.equal(r.hasNew, true, '新记录不在列');
        assert.equal(r.oldGone, true, '最旧记录未被淘汰');
        assert.equal(r.evictedName, 'f-0.md', '淘汰的不是最旧一条');
      });

      await t.test('Z10-2b F1 批量并发：3 件同时 append + 慢写 ⇒ 内存与磁盘都 3 条', async () => {
        const r = await page.evaluate(async () => {
          const h = window.__doc2md.history;
          h.__reset();
          h.__setBackend('memory', { json: '', delayMs: 20 });
          await h.load();
          const mk = (n) => ({ name: n, uri: 'content://x/' + n, bytes: 10, kind: 'md', createdAt: Date.now() });
          const results = await Promise.all([h.append(mk('one.md')), h.append(mk('two.md')), h.append(mk('three.md'))]);
          const stateNames = h.getState().records.map((x) => x.name).sort();
          let diskNames = [];
          try {
            diskNames = JSON.parse(h.__diskJson()).records.map((x) => x.name).sort();
          } catch {
            diskNames = ['<bad-json>'];
          }
          return { allOk: results.every((x) => x && x.ok === true), stateNames, diskNames };
        });
        assert.equal(r.allOk, true, '并发 append 有失败');
        assert.deepEqual(r.stateNames, ['one.md', 'three.md', 'two.md'], '并发 append 丢记录（内存）');
        assert.deepEqual(r.diskNames, ['one.md', 'three.md', 'two.md'], '并发 append 丢记录（磁盘 JSON）');
      });

      await t.test('Z10-3 A2/A8 顺序与搜索：createdAt 倒序、同毫秒按插入序、搜索不改数据', async () => {
        const r = await page.evaluate(async () => {
          const h = window.__doc2md.history;
          h.__reset();
          h.__setBackend('memory', { json: '' });
          await h.load();
          await h.append({ name: 'b.md', uri: 'content://x/b', bytes: 1, createdAt: 5000 });
          await h.append({ name: 'a.md', uri: 'content://x/a', bytes: 1, createdAt: 5000 });
          const before = h.getState().records.map((x) => x.id + ':' + x.createdAt);
          const found = h.search('A.MD').map((x) => x.name);
          const after = h.getState().records.map((x) => x.id + ':' + x.createdAt);
          return { order: h.getState().records.map((x) => x.name), found, before, after };
        });
        assert.deepEqual(r.order, ['a.md', 'b.md'], '同毫秒未按插入序（后插入在前）');
        assert.deepEqual(r.found, ['a.md'], '搜索不是大小写不敏感的子串过滤');
        assert.deepEqual(r.after, r.before, '搜索改动了记录数组 / 顺序 / createdAt');
      });

      await t.test('Z10-4 A4 稳定 ID：同名两条 id 不同且为 UUID v4；按 id 只删一条', async () => {
        const r = await page.evaluate(async () => {
          const h = window.__doc2md.history;
          h.__reset();
          h.__setBackend('memory', { json: '' });
          await h.load();
          const a = await h.append({ name: 'same.md', uri: 'content://x/1', bytes: 5 });
          const b = await h.append({ name: 'same.md', uri: 'content://x/2', bytes: 5 });
          const re = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
          const ids = [a.record.id, b.record.id];
          await h.remove(a.record.id);
          return { ids, uuid: ids.every((id) => re.test(id)), left: h.getState().records.map((x) => x.id), bId: b.record.id };
        });
        assert.notEqual(r.ids[0], r.ids[1], '同名两条记录 id 相同（用文件名判身份）');
        assert.equal(r.uuid, true, 'id 不是 UUID v4：' + JSON.stringify(r.ids));
        assert.deepEqual(r.left, [r.bId], '按 id 移除波及了另一条');
      });

      await t.test('Z10-5 A9 保留开关：off 不写、旧记录保留、跨 load 持久', async () => {
        const r = await page.evaluate(async () => {
          const h = window.__doc2md.history;
          h.__reset();
          h.__setBackend('memory', { json: '' });
          await h.load();
          await h.append({ name: 'keep.md', uri: 'content://x/k', bytes: 9 });
          await h.setKeep(false);
          const skipped = await h.append({ name: 'off.md', uri: 'content://x/o', bytes: 9 });
          const s = h.getState();
          const reload = await h.load();
          return { skipped, count: s.records.length, keep: s.keepHistory, reloadKeep: reload.state.keepHistory };
        });
        assert.equal(r.skipped.ok, false, 'keep off 仍写入');
        assert.equal(r.skipped.skipped, 'keep-off', 'keep off 的返回不是 keep-off');
        assert.equal(r.count, 1, 'keep off 改动了旧记录');
        assert.equal(r.keep, false, '开关状态未持久化');
        assert.equal(r.reloadKeep, false, '重读后开关状态丢失');
      });

      await t.test('Z10-6 A1 损坏可见：坏 JSON ⇒ corrupt + 文件页「历史记录读取失败」+ 重置入口', async () => {
        const r = await page.evaluate(async () => {
          const h = window.__doc2md.history;
          h.__reset();
          h.__setBackend('memory', { json: '{"schemaVersion":1,"records":[{' });
          const res = await h.load();
          await h.refresh();
          const box = document.getElementById('filesError');
          const reset = document.getElementById('historyReset');
          return { ok: res.ok, error: res.error, visible: box ? !box.hidden : false, text: box ? box.textContent : '', hasReset: Boolean(reset) };
        });
        assert.equal(r.ok, false, '坏 JSON 被当成正常历史');
        assert.equal(r.error, 'corrupt', '错误码不是 corrupt：' + r.error);
        assert.equal(r.visible, true, '文件页未显示「历史记录读取失败」');
        assert.ok(r.text.includes('历史记录读取失败'), '失败文案缺失');
        assert.equal(r.hasReset, true, '缺「重置记录」入口');
      });

      await t.test('Z10-6b A1 keepHistory 严格布尔：缺省 / 字符串 / 数字 ⇒ corrupt', async () => {
        const r = await page.evaluate(() => {
          const h = window.__doc2md.history;
          const mk = (keep) => JSON.stringify({ schemaVersion: 1, keepHistory: keep, records: [] });
          return {
            missing: h.parseState(JSON.stringify({ schemaVersion: 1, records: [] })).ok,
            str: h.parseState(mk('false')).ok,
            num: h.parseState(mk(0)).ok,
            good: h.parseState(mk(false)).ok,
          };
        });
        assert.equal(r.missing, false, '缺省 keepHistory 未判 corrupt');
        assert.equal(r.str, false, '字符串 keepHistory 未判 corrupt');
        assert.equal(r.num, false, '数字 keepHistory 未判 corrupt');
        assert.equal(r.good, true, '合法布尔 keepHistory 被判 corrupt');
      });

      await t.test('Z10-6c A1/A9 写失败回滚：append 失败后内存与磁盘均不变', async () => {
        const r = await page.evaluate(async () => {
          const h = window.__doc2md.history;
          h.__reset();
          h.__setBackend('memory', { json: '' });
          await h.load();
          await h.append({ name: 'keep.md', uri: 'content://x/keep', bytes: 10 });
          const before = JSON.stringify(h.getState().records);
          const diskBefore = h.__diskJson();
          h.__setBackend('memory', { failNextWrite: true });
          const res = await h.append({ name: 'lost.md', uri: 'content://x/lost', bytes: 10 });
          return {
            ok: res && res.ok,
            sameMem: JSON.stringify(h.getState().records) === before,
            sameDisk: h.__diskJson() === diskBefore,
          };
        });
        assert.equal(r.ok, false, '写失败仍报成功');
        assert.equal(r.sameMem, true, '写失败后内存被污染');
        assert.equal(r.sameDisk, true, '写失败后磁盘被污染');
      });

      await t.test('Z10-6d A11 不支持历史：数据层拒绝写入 / 行操作禁用', async () => {
        const r = await page.evaluate(async () => {
          const h = window.__doc2md.history;
          h.__reset();
          h.__setBackend('memory', { json: '' });
          await h.load();
          await h.append({ name: 'x.md', uri: 'content://x/1', bytes: 10 });
          h.__setBackend('memory', { support: false, sdkInt: 28 });
          await h.load();
          await h.refresh();
          const row = document.querySelector('#filesList .file-row');
          const res = await h.append({ name: 'y.md', uri: 'content://x/2', bytes: 10 });
          const removed = await h.remove('x');
          return {
            appendOk: res && res.ok,
            removedOk: removed && removed.ok,
            rows: document.querySelectorAll('#filesList .file-row').length,
            shareDisabled: row ? row.querySelector('.file-share').disabled : null,
            mainDisabled: row ? row.querySelector('.file-main').disabled : null,
            supported: h.getState().support.supported,
          };
        });
        assert.equal(r.supported, false, 'support 覆盖未生效');
        assert.equal(r.appendOk, false, '不支持历史时 append 仍成功');
        assert.equal(r.removedOk, false, '不支持历史时 remove 仍成功');
        assert.equal(r.rows, 1, '不支持历史时行未渲染（A11 要求明说 + 可读）');
        assert.equal(r.shareDisabled, true, '不支持历史时分享按钮未禁用');
        assert.equal(r.mainDisabled, true, '不支持历史时行点击未禁用');
        // R2-02：列表/搜索在 SDK 28 仍可用 ⇒ 搜索图标不得因「不支持写入」而消失
        await page.click('#tab-files');
        await page.waitForTimeout(120);
        const searchBtnHidden = await page.evaluate(() => document.getElementById('filesSearchBtn').hidden);
        assert.equal(searchBtnHidden, false, '不支持历史时搜索图标被隐藏（列表/搜索应仍可用）');
      });

      await t.test('Z10-6e A5 整次核验失败 ⇒ 状态未知 + 重试入口（⛔ 静默当作都在）', async () => {
        await page.evaluate(async () => {
          const h = window.__doc2md.history;
          h.__reset();
          h.__setBackend('memory', { json: '', checkFails: true });
          await h.load();
          await h.append({ name: 'unknown.md', uri: 'content://x/u1', bytes: 10 });
          await h.refresh();
        });
        // 真机路径下用户在「文件」页：先切 Tab，否则按钮虽未 hidden 但整页不可见
        await page.click('#tab-files');
        await page.waitForTimeout(150);
        const failed = await page.evaluate(() => ({
          retryHidden: document.getElementById('filesRetry').hidden,
          meta: document.getElementById('filesMeta').textContent,
          rows: document.querySelectorAll('#filesList .file-row').length,
          invalid: document.querySelectorAll('#filesList .file-row.invalid').length,
          shareDisabled: document.querySelector('#filesList .file-share').disabled,
        }));
        assert.equal(failed.retryHidden, false, '核验失败未显示重试入口');
        assert.ok(failed.meta.includes('状态未知'), '核验失败未明示「状态未知」：' + failed.meta);
        assert.equal(failed.rows, 1, '核验失败把行弄没了');
        assert.equal(failed.invalid, 0, '核验失败被当成「文件不存在」');
        assert.equal(failed.shareDisabled, false, '核验失败时分享被误禁用');
        // 排除故障后走真实用户路径：点「重试核验」⇒ 本次成功、入口消失
        await page.evaluate(() => window.__doc2md.history.__setBackend('memory', { checkFails: false }));
        await page.click('#filesRetry');
        await page.waitForTimeout(200);
        const retried = await page.evaluate(() => ({
          retryHidden: document.getElementById('filesRetry').hidden,
          meta: document.getElementById('filesMeta').textContent,
        }));
        assert.equal(retried.retryHidden, true, '重试成功后入口未消失');
        assert.ok(!retried.meta.includes('状态未知'), '重试成功后仍标状态未知：' + retried.meta);
      });

      await t.test('Z10-7 A5/A8 列表与搜索：行 / 计数 / 实时过滤 / 无匹配空态 / 清除', async () => {
        // A11：不支持历史的环境（浏览器 / API 24–28）必须在空态里明说，⛔ 静默。
        const browserNote = await page.evaluate(async () => {
          const h = window.__doc2md.history;
          h.__reset();
          h.__setBackend('web');
          await h.load();
          await h.refresh();
          return document.getElementById('filesEmptySub').textContent;
        });
        assert.ok(browserNote.includes('浏览器版不保存历史'), '不支持历史时未显示「浏览器版不保存历史」，实测：' + browserNote);
        await page.evaluate(async () => {
          const h = window.__doc2md.history;
          h.__reset();
          h.__setBackend('memory', { json: '' });
          await h.load();
          await h.append({ name: 'alpha.md', uri: 'content://x/1', bytes: 2048, createdAt: Date.now() - 60000 });
          await h.append({ name: 'beta.zip', uri: 'content://x/2', bytes: 4096, kind: 'zip', createdAt: Date.now() - 120000 });
          await h.refresh();
        });
        await page.click('#tab-files');
        await page.waitForTimeout(150);
        const closed = await page.evaluate(() => ({
          pageHidden: document.getElementById('searchPage').hidden,
          btn: document.getElementById('filesSearchBtn').hidden,
        }));
        assert.equal(closed.btn, false, '文件页应显示 app bar 搜索图标（拍板一：恢复 v8 交互）');
        assert.equal(closed.pageHidden, true, '搜索页默认应关闭');
        await page.click('#filesSearchBtn');
        await page.waitForTimeout(80);
        const opened = await page.evaluate(() => ({
          pageHidden: document.getElementById('searchPage').hidden,
          focused: document.activeElement === document.getElementById('searchPageInput'),
          expanded: document.getElementById('filesSearchBtn').getAttribute('aria-expanded'),
        }));
        assert.equal(opened.pageHidden, false, '点搜索图标未打开搜索页');
        assert.equal(opened.focused, true, '打开后输入框未聚焦');
        assert.equal(opened.expanded, 'true', '文件页搜索入口未报告展开');
        const rows = await page.evaluate(() =>
          [...document.querySelectorAll('#filesList .file-row')].map((row) => ({
            name: row.querySelector('.file-name').textContent,
            meta: row.querySelector('.file-meta').textContent,
            share: row.querySelector('.file-share').getAttribute('aria-label'),
          }))
        );
        assert.equal(rows.length, 2, '文件页行数不对（实测 ' + rows.length + '）');
        assert.equal(rows[0].name, 'alpha.md', '列表不是 createdAt 倒序');
        assert.ok(rows[0].meta.includes('2.0 KB'), '行缺大小：' + rows[0].meta);
        assert.ok(rows[0].share.includes('alpha.md'), '分享按钮缺 aria-label');
        await page.fill('#searchPageInput', 'ALP');
        await page.waitForTimeout(80);
        const filtered = await page.evaluate(() => ({
          n: document.querySelectorAll('#searchPageList .file-row').length,
          meta: document.getElementById('filesMeta').textContent,
        }));
        assert.equal(filtered.n, 1, '搜索未实时过滤');
        assert.ok(filtered.meta.includes('共 2 项'), '文件页原列表计数被搜索改写：' + filtered.meta);
        const inBar = await page.evaluate(() => {
          const el = document.getElementById('searchPageCount');
          return { hidden: el.hidden, text: el.textContent };
        });
        assert.equal(inBar.hidden, false, '搜索页未显示匹配数（敲字没有即时反馈）');
        assert.equal(inBar.text, '1 条', '搜索页匹配数不对');
        await page.press('#searchPageInput', 'Enter');
        await page.waitForTimeout(150);
        const flashed = await page.evaluate(() => Boolean(document.querySelector('#searchPageList .file-row.highlight')));
        assert.equal(flashed, true, '搜索回车后未跳转/高亮首条匹配');
        await page.fill('#searchPageInput', 'zzz');
        await page.waitForTimeout(80);
        const none = await page.evaluate(() => ({
          n: document.querySelectorAll('#searchPageList .file-row').length,
          box: !document.getElementById('searchPageEmpty').hidden,
          title: document.getElementById('searchPageEmpty').textContent,
        }));
        assert.equal(none.n, 0, '无匹配时仍有行');
        assert.equal(none.box, true, '无匹配空态不可见');
        assert.ok(none.title.includes('没有匹配「zzz」'), '无匹配空态文案不对：' + none.title);
        await page.click('#searchPageClear');
        await page.waitForTimeout(80);
        assert.equal(await page.locator('#searchPageList .file-row').count(), 2, '清除搜索未恢复全量');
        await page.click('#searchPageBack');
        await page.waitForTimeout(80);
        const closedByBack = await page.evaluate(() => ({
          pageHidden: document.getElementById('searchPage').hidden,
          q: document.getElementById('searchPageInput').value,
          expanded: document.getElementById('filesSearchBtn').getAttribute('aria-expanded'),
        }));
        assert.equal(closedByBack.pageHidden, true, '点返回未关闭搜索页');
        assert.equal(closedByBack.q, '', '收起搜索未清空关键词');
        assert.equal(closedByBack.expanded, 'false', '文件页搜索入口仍报告展开');
        await page.click('#tab-settings');
        await page.waitForTimeout(80);
        const gone = await page.evaluate(() => ({
          btn: document.getElementById('filesSearchBtn').hidden,
          q: document.getElementById('searchPageInput').value,
          pageHidden: document.getElementById('searchPage').hidden,
        }));
        assert.equal(gone.btn, true, '离开「文件」页后搜索图标应隐藏');
        assert.equal(gone.pageHidden, true, '离开「文件」页后搜索页应关闭');
        assert.equal(gone.q, '', '切走 Tab 后关键词应清空');

        /* 卡 068 返修 R5/R6：320px 失效行移除键 44×44；浅色文件行用留白版几何 */
        await page.setViewportSize({ width: 320, height: 640 });
        const narrow = await page.evaluate(async () => {
          const h = window.__doc2md.history;
          const prevCap = window.Capacitor;
          window.Capacitor = {
            Plugins: {
              Doc2mdNative: {
                historySupport: async () => ({ supported: true, sdkInt: 34 }),
                historyLoad: async () => ({
                  ok: true,
                  json: JSON.stringify({
                    schemaVersion: 1,
                    keepHistory: true,
                    records: [
                      {
                        id: '11111111-1111-4111-8111-111111111111',
                        name: 'gone.md',
                        uri: 'content://x/gone',
                        bytes: 512,
                        mime: 'text/markdown',
                        kind: 'md',
                        createdAt: Date.now(),
                      },
                    ],
                  }),
                }),
                historySave: async () => ({ ok: true }),
                historyCheck: async ({ uris }) => ({ ok: true, results: uris.map((uri) => ({ uri, exists: false })) }),
              },
            },
          };
          h.__setBackend('native');
          await h.load();
          await h.refresh();
          document.getElementById('tab-files').click();
          await new Promise((r) => setTimeout(r, 200));
          const row = document.querySelector('#filesList .file-row.invalid');
          const remove = row && row.querySelector('.row-action.icon-only');
          const rr = remove ? remove.getBoundingClientRect() : null;
          document.querySelector('[data-theme-set="light"]').click();
          await new Promise((r) => setTimeout(r, 500));
          const cs = getComputedStyle(row);
          const meta = getComputedStyle(row.querySelector('.file-meta'));
          const out = {
            remove: rr ? [rr.width, rr.height] : null,
            innerWidth,
            scrollWidth: document.documentElement.scrollWidth,
            light: { padding: cs.padding, radius: cs.borderRadius, meta: meta.fontSize },
          };
          window.Capacitor = prevCap;
          h.__setBackend('memory', { json: '' });
          await h.load();
          await h.refresh();
          document.querySelector('[data-theme-set="dark"]').click();
          return out;
        });
        assert.ok(
          narrow.remove && narrow.remove[0] >= 43.5 && narrow.remove[1] >= 43.5,
          '320px 失效行移除键小于 44×44：' + JSON.stringify(narrow),
        );
        assert.equal(narrow.scrollWidth, narrow.innerWidth, '320px 文件列表出现横向溢出：' + JSON.stringify(narrow));
        /* ≤370px 的窄屏内边距按 068 的 7px（非 390px 的 8px） */
        assert.equal(narrow.light.padding, '7px', '320px 浅色文件行内边距不是窄屏 7px：' + narrow.light.padding);
        /* 卡 088 断言过户（原 14px → token 16px，防旧纸墨回退语义不变） */
        assert.equal(narrow.light.radius, '16px', '浅色文件行圆角不是 token 16px：' + narrow.light.radius);
        assert.equal(narrow.light.meta, '11px', '浅色文件行元信息字号不是 11px：' + narrow.light.meta);
        await page.setViewportSize({ width: 412, height: 892 });
      });

      await t.test('Z10-7b A7 分享 MIME（拍板 A 兼容例外）：md ⇒ octet-stream；zip ⇒ application/zip', async () => {
        const r = await page.evaluate(() => {
          const h = window.__doc2md.history;
          return {
            md: h.shareMimeOf({ kind: 'md', mime: 'text/markdown' }),
            zip: h.shareMimeOf({ kind: 'zip', mime: 'application/zip' }),
            missing: h.shareMimeOf({ kind: 'zip', mime: '' }),
          };
        });
        assert.equal(r.md, 'application/octet-stream', 'md 分享 Intent MIME 不是兼容例外 octet-stream');
        assert.equal(r.zip, 'application/zip', 'zip 分享 MIME 被改动');
        assert.equal(r.missing, 'application/octet-stream', '缺 mime 时未回落文件型 MIME');
      });

      await t.test('Z10-7c A7 分享状态终态：成功 ⇒ 已打开分享；失败 ⇒ 可见错误（⛔ 停在「正在打开」）', async () => {
        await page.evaluate(async () => {
          const h = window.__doc2md.history;
          h.__reset();
          h.__setBackend('memory', { json: '' });
          await h.load();
          await h.append({ name: 'share-a.md', uri: 'content://x/a', bytes: 12 });
          await h.refresh();
          document.getElementById('tab-files').click();
          window.__shareCalls = [];
          window.Capacitor = {
            Plugins: {
              Doc2mdNative: {
                shareContentUri: (arg) => {
                  window.__shareCalls.push(arg);
                  return Promise.resolve({ ok: true });
                },
              },
            },
          };
        });
        await page.waitForTimeout(150);
        await page.click('#filesList .file-share');
        await page.waitForTimeout(300);
        const okState = await page.evaluate(() => ({
          status: (document.getElementById('status') || {}).textContent || '',
          calls: window.__shareCalls,
        }));
        assert.equal(okState.calls.length, 1, '分享未调用原生 shareContentUri');
        assert.equal(okState.calls[0].mime, 'application/octet-stream', 'md 分享 MIME 不是兼容例外');
        assert.ok(okState.status.includes('已打开分享'), '分享成功后状态未给终态：' + okState.status);
        assert.ok(!okState.status.includes('正在打开'), '分享成功后仍停在「正在打开分享」：' + okState.status);

        await page.evaluate(() => {
          window.Capacitor.Plugins.Doc2mdNative.shareContentUri = () => Promise.resolve({ ok: false, error: 'boom' });
        });
        await page.click('#filesList .file-share');
        await page.waitForTimeout(300);
        const failState = await page.evaluate(() => (document.getElementById('status') || {}).textContent || '');
        assert.ok(failState.includes('分享失败'), '分享失败不可见：' + failState);
        await page.evaluate(() => {
          delete window.Capacitor;
        });
      });

      await t.test('Z10-6f A11 批量保存汇总：未记入历史的原因不被成功句覆盖', async () => {
        const r = await page.evaluate(() => {
          const build = window.__doc2md.saveSummary;
          return {
            plain: build(3, 0, '下载/WenZhuanMD', ''),
            unsupported: build(3, 0, '下载/WenZhuanMD', '未记入历史（需 Android 10+）'),
            failed: build(1, 2, '下载/WenZhuanMD', ''),
          };
        });
        assert.ok(r.plain.includes('已保存 3 个'), '成功句丢了：' + r.plain);
        assert.ok(r.unsupported.includes('需 Android 10+'), '未记入历史的原因被汇总抹掉：' + r.unsupported);
        assert.ok(r.failed.includes('2 个失败'), '失败统计丢了：' + r.failed);
      });

      await t.test('Z10-11 A16 顶栏栏高稳定：三 Tab 一致、搜索展开不改变框架', async () => {
        await page.evaluate(() => {
          document.getElementById('tab-convert').click();
        });
        await page.waitForTimeout(200);
        const h = await page.evaluate(async () => {
          const wait = (ms) => new Promise((r) => setTimeout(r, ms));
          const bar = document.querySelector('.appbar');
          const out = {};
          for (const [k, sel] of [['convert', '#tab-convert'], ['files', '#tab-files'], ['settings', '#tab-settings']]) {
            document.querySelector(sel).click();
            await wait(180);
            out[k] = bar.getBoundingClientRect().height;
          }
          document.getElementById('tab-files').click();
          await wait(180);
          document.getElementById('filesSearchBtn').click();
          await wait(220);
          out.searchOpen = bar.getBoundingClientRect().height;
          document.getElementById('searchPageBack').click();
          await wait(180);
          out.searchClosed = bar.getBoundingClientRect().height;
          return out;
        });
        /* 卡 065（星空）：A16 栏高值 61 → 68 → 60（2026-11-11 用户要求再压缩一档） */
        assert.ok(Math.abs(h.convert - 60) <= 0.5, '顶栏高不是 60±0.5：实测 ' + h.convert.toFixed(2) + 'px');
        assert.ok(Math.abs(h.convert - h.files) <= 0.5, '文件页顶栏比转换页高 ' + (h.files - h.convert).toFixed(2) + 'px');
        assert.ok(Math.abs(h.convert - h.settings) <= 0.5, '设置页顶栏高度不一致：' + (h.settings - h.convert).toFixed(2) + 'px');
        assert.ok(Math.abs(h.searchOpen - h.convert) <= 0.5, '搜索展开改变了顶栏高度：' + (h.searchOpen - h.convert).toFixed(2) + 'px');
        assert.ok(Math.abs(h.searchClosed - h.convert) <= 0.5, '搜索收起后顶栏高度不一致：' + (h.searchClosed - h.convert).toFixed(2) + 'px');
      });

      await t.test('Z10-10 A10/R2-01 keep-off「本次结果」可见可点：说明原因并留在当前结果', async () => {
        await page.evaluate(async () => {
          const h = window.__doc2md.history;
          h.__reset();
          h.__setBackend('memory', { json: '' });
          await h.load();
          await h.setKeep(false);
          document.getElementById('tab-convert').click();
          const dt = new DataTransfer();
          dt.items.add(new File(['# r201\n\nDOC2MD-R201\n'], 'r201.txt', { type: 'text/plain' }));
          const input = document.getElementById('fileInput');
          input.files = dt.files;
          input.dispatchEvent(new Event('change', { bubbles: true }));
        });
        await page.waitForFunction(() => document.querySelectorAll('#results .result-card, #results .card').length >= 1, null, { timeout: 15000 });
        await page.evaluate(() => window.__doc2md.__recordHistory({ filename: 'r201.md', uri: 'content://x/r201', bytes: 18 }, 'md'));
        await page.waitForTimeout(250);
        const st = await page.evaluate(() => {
          const el = document.getElementById('sessionResult');
          const r = el.getBoundingClientRect();
          return { hidden: el.hidden, w: Math.round(r.width), h: Math.round(r.height), text: el.textContent, records: window.__doc2md.history.getState().records.length };
        });
        assert.equal(st.hidden, false, '结果面板出现后「本次结果」入口被隐藏');
        assert.ok(st.w > 0 && st.h > 0, '入口尺寸为 0（不可见）：' + st.w + 'x' + st.h);
        assert.ok(st.text.includes('未记入历史'), '入口未标注未记入历史：' + st.text);
        assert.equal(st.records, 0, 'keep-off 仍写入历史');

        await page.click('#sessionResult');
        await page.waitForTimeout(150);
        const after = await page.evaluate(() => ({
          status: (document.getElementById('status') || {}).textContent || '',
          filesVisible: document.getElementById('panel-files').hidden === false,
          panelHidden: document.getElementById('resultsPanel').hidden,
        }));
        assert.ok(after.status.includes('未记入历史'), '点击后未说明原因：' + after.status);
        assert.equal(after.filesVisible, false, 'keep-off 点击后跳到了「文件」页');
        assert.equal(after.panelHidden, false, 'keep-off 点击后离开了当前结果');

        await page.evaluate(async () => {
          const h = window.__doc2md.history;
          await h.setKeep(true);
          await window.__doc2md.__recordHistory({ filename: 'r201.md', uri: 'content://x/r201', bytes: 18 }, 'md');
        });
        await page.waitForTimeout(300);
        await page.click('#sessionResult');
        await page.waitForTimeout(400);
        const rec = await page.evaluate(() => ({
          filesVisible: document.getElementById('panel-files').hidden === false,
          highlight: Boolean(document.querySelector('#filesList .file-row.highlight')),
        }));
        assert.equal(rec.filesVisible, true, '已记入历史：点击未定位到「文件」页');
        assert.equal(rec.highlight, true, '已记入历史：未高亮对应记录');
      });

      await t.test('Z10-12 A11/R2-03 端到端：SDK28 保存后 #status 含「需 Android 10+」', async () => {
        await page.evaluate(async () => {
          const h = window.__doc2md.history;
          h.__reset();
          h.__setBackend('memory', { json: '', support: false, sdkInt: 28 });
          await h.load();
          window.Capacitor = {
            Plugins: {
              Doc2mdNative: {
                saveText: () => Promise.resolve({ filename: 'sdk28.md', uri: 'content://x/sdk28', bytes: 12 }),
                historySupport: () => Promise.resolve({ supported: false, sdkInt: 28, reason: 'sdk<29' }),
              },
            },
          };
        });
        await page.evaluate(async () => {
          await window.__doc2md.__saveTextArtifact('# sdk28\n\nDOC2MD-SDK28\n', 'sdk28.txt');
        });
        await page.waitForTimeout(200);
        const status = await page.evaluate(() => (document.getElementById('status') || {}).textContent || '');
        assert.ok(status.includes('需 Android 10+'), 'SDK28 保存后状态未说明原因：' + status);
        /* 卡 088 断言过户：去除 ✅ emoji 后保持「不得只显示裸成功句」语义（防静默） */
        assert.ok(!/^已保存 1 个[^·]*$/.test(status), 'SDK28 保存后仍只显示成功句：' + status);
        await page.evaluate(() => {
          delete window.Capacitor;
        });
      });

      await t.test('Z10-13 A10/F-06 错误路径重绘「本次结果」：无真实名 / 写失败', async () => {
        await page.evaluate(async () => {
          const h = window.__doc2md.history;
          h.__reset();
          h.__setBackend('memory', { json: '' });
          await h.load();
          document.getElementById('tab-convert').click();
          const dt = new DataTransfer();
          dt.items.add(new File(['# f06\n\nDOC2MD-F06\n'], 'f06.txt', { type: 'text/plain' }));
          const input = document.getElementById('fileInput');
          input.files = dt.files;
          input.dispatchEvent(new Event('change', { bubbles: true }));
        });
        await page.waitForFunction(() => document.querySelectorAll('#results .result-card, #results .card').length >= 1, null, { timeout: 15000 });

        await page.evaluate(() => window.__doc2md.__recordHistory({ uri: 'content://x/noname', bytes: 8 }, 'md'));
        await page.waitForTimeout(200);
        const a = await page.evaluate(() => {
          const el = document.getElementById('sessionResult');
          return { hidden: el.hidden, text: el.textContent, w: el.getBoundingClientRect().width };
        });
        assert.equal(a.hidden, false, '无真实名路径未显示「本次结果」');
        assert.ok(a.text.includes('未记入历史'), '无真实名路径未标未记入历史：' + a.text);
        assert.ok(a.text.includes('（未命名）'), '无真实名路径未重绘当前载体（还是上一条结果）：' + a.text);
        assert.ok(a.w > 0, '无真实名路径「本次结果」尺寸为 0');
        await page.click('#sessionResult');
        await page.waitForTimeout(120);
        const st1 = await page.evaluate(() => (document.getElementById('status') || {}).textContent || '');
        assert.ok(st1.includes('未拿到真实文件名'), '点击后未说明真实原因：' + st1);

        await page.evaluate(async () => {
          const h = window.__doc2md.history;
          h.__setBackend('memory', { json: '', failNextWrite: true });
          await window.__doc2md.__recordHistory({ filename: 'fail.md', uri: 'content://x/fail', bytes: 8 }, 'md');
        });
        await page.waitForTimeout(300);
        const b = await page.evaluate(() => {
          const el = document.getElementById('sessionResult');
          return { hidden: el.hidden, text: el.textContent };
        });
        assert.equal(b.hidden, false, '写失败路径未显示「本次结果」');
        assert.ok(b.text.includes('未记入历史'), '写失败路径未标未记入历史：' + b.text);
        assert.ok(b.text.includes('fail.md'), '写失败路径未重绘当前载体（还是上一条结果）：' + b.text);
        await page.click('#sessionResult');
        await page.waitForTimeout(120);
        const st2 = await page.evaluate(() => (document.getElementById('status') || {}).textContent || '');
        assert.ok(st2.includes('历史记录写入失败'), '点击后未说明写失败：' + st2);
      });

      await t.test('Z10-14 F4-03 端到端：saveAllArtifacts + support=false ⇒ 汇总保留「需 Android 10+」', async () => {
        await page.evaluate(async () => {
          const h = window.__doc2md.history;
          h.__reset();
          h.__setBackend('memory', { json: '', support: false, sdkInt: 28 });
          await h.load();
          document.getElementById('tab-convert').click();
          window.Capacitor = {
            Plugins: {
              Doc2mdNative: {
                saveText: (o) => Promise.resolve({ filename: o.fileName, uri: 'content://x/' + o.fileName, bytes: 10 }),
                historySupport: () => Promise.resolve({ supported: false, sdkInt: 28, reason: 'sdk<29' }),
              },
            },
          };
        });
        const batch = await page.evaluate(() => window.__doc2md.__saveAllArtifacts([
          { text: '# a\n\nDOC2MD-Z14A\n', fileName: 'z14-a.txt' },
          { text: '# b\n\nDOC2MD-Z14B\n', fileName: 'z14-b.txt' },
        ]));
        await page.waitForTimeout(250);
        const status = await page.evaluate(() => (document.getElementById('status') || {}).textContent || '');
        assert.equal(batch.ok, 2, '批量保存计数不对：' + JSON.stringify(batch));
        assert.ok(status.includes('已保存 2 个'), '批量汇总句缺失：' + status);
        assert.ok(status.includes('需 Android 10+'), '批量汇总吞掉了未记入原因：' + status);
        await page.evaluate(() => {
          delete window.Capacitor;
        });
      });

      await t.test('Z10-15 F4-02 catch：append rejected ⇒ 结果区重绘本次结果并说明写失败', async () => {
        await page.evaluate(async () => {
          const h = window.__doc2md.history;
          h.__reset();
          h.__setBackend('memory', { json: '' });
          await h.load();
          // 先放一条旧结果，作为「残留上一次」的对照
          await window.__doc2md.__recordHistory({ filename: 'prev.md', uri: 'content://x/prev', bytes: 8 }, 'md');
          h.__setBackend('memory', { json: '', appendThrows: true });
        });
        const out = await page.evaluate(async () => {
          const r = await window.__doc2md.__recordHistory({ filename: 'reject.md', uri: 'content://x/reject', bytes: 8 }, 'md');
          return { r };
        });
        await page.waitForTimeout(250);
        assert.equal(out.r.ok, false, '注入的 rejection 未走失败分支：' + JSON.stringify(out.r));
        const view = await page.evaluate(() => {
          const el = document.getElementById('sessionResult');
          return { hidden: el.hidden, text: el.textContent, w: el.getBoundingClientRect().width };
        });
        assert.equal(view.hidden, false, 'catch 路径未显示「本次结果」');
        assert.ok(view.text.includes('reject.md'), 'catch 路径未重绘当前结果（还是上一条）：' + view.text);
        assert.ok(view.w > 0, 'catch 路径「本次结果」尺寸为 0');
        await page.click('#sessionResult');
        await page.waitForTimeout(120);
        const st = await page.evaluate(() => (document.getElementById('status') || {}).textContent || '');
        assert.ok(st.includes('历史记录写入失败'), '点击后未说明写失败：' + st);
      });

      await t.test('Z10-8 A9 清除：二次确认、取消不变、确认只清记录、keep 不变', async () => {
        await page.evaluate(async () => {
          const h = window.__doc2md.history;
          h.__reset();
          h.__setBackend('memory', { json: '' });
          await h.load();
          await h.append({ name: 'x.md', uri: 'content://x/1', bytes: 10 });
          await h.append({ name: 'y.md', uri: 'content://x/2', bytes: 20 });
          await h.refresh();
        });
        // 清除入口在「设置 › 历史」组（A9），不在文件页。
        await page.click('#tab-settings');
        await page.waitForTimeout(120);
        await page.click('#clearHistoryBtn');
        assert.equal(await page.evaluate(() => !document.getElementById('clearDialog').hidden), true, '清除未弹确认框');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(60);
        assert.equal(await page.evaluate(() => document.getElementById('clearDialog').hidden), true, 'Esc 未取消');
        assert.equal(await page.evaluate(() => window.__doc2md.history.getState().records.length), 2, '取消后记录被改动');
        await page.click('#clearHistoryBtn');
        await page.click('#clearConfirm');
        await page.waitForTimeout(150);
        const s = await page.evaluate(() => ({
          count: window.__doc2md.history.getState().records.length,
          keep: window.__doc2md.history.getState().keepHistory,
          meta: document.getElementById('filesMeta').textContent,
          clearedBox: !document.getElementById('filesEmptyCleared').hidden,
        }));
        assert.equal(s.count, 0, '确认清除后记录不为 0');
        assert.equal(s.keep, true, '清除把保留开关也关掉了');
        assert.ok(s.meta.includes('共 0 项'), '计数未归零：' + s.meta);
        assert.equal(s.clearedBox, true, '清除后未显示「历史记录已清除」空态');
      });

      await t.test('Z10-9 A13 产物：index.html 含文件页结构 / 清除对话框 / 历史测试缝', () => {
        const html = fs.readFileSync(PAGE, 'utf8');
        for (const marker of ['id="filesList"', 'id="clearDialog"', 'id="keepHistorySwitch"', 'id="searchPage"', 'id="filesSearchBtn"', 'id="searchPageBack"']) {
          assert.ok(html.includes(marker), 'index.html 缺 ' + marker);
        }
        assert.ok(html.includes('__setBackend'), 'index.html 缺历史库测试缝（__setBackend）');
      });

      assert.deepEqual(errs, [], '页面有 JS 错误：' + JSON.stringify(errs));
      await ctx.close();
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

test('卡073 实验配置 A1 同行跨栏间隙分段，单栏缩进与表格少数页保留旧顺序', async () => {
  const { mergeRuns, detectColumns, readingOrder } = await import('../src/pdf-layout.js');
  const run = (x, sy, str) => ({ x, sy, w: 45, fontSize: 10, str });
  const single = Array.from({ length: 10 }, (_, i) => run(50 + (i === 1 ? 6 : 0), 700 - 20*i, 'body'));
  const paired = single.flatMap((left) => [left, run(320, left.sy, 'right')]);
  const columns = mergeRuns(paired);
  assert.equal(columns.length, 20, '左右栏的同行文字必须分开');
  const narrow = mergeRuns([run(50, 700, 'a'), run(120, 699, 'b')]);
  assert.equal(narrow.length, 1, '间隙恰为 2.5 倍字号，仍在同一行');
  const toItems = (runs) => runs.map(({ x, w }) => ({ x0: x, x1: x + w }));
  assert.equal(detectColumns(toItems(single), 600).kind, 'single');
  const decisions = [single, paired, single].map((runs) => detectColumns(toItems(runs), 600));
  assert.equal(decisions[1].kind, 'double');
  assert.equal(readingOrder([mergeRuns(single), columns, mergeRuns(single)], decisions, true).lineIdsByPage[1], null);
});

test('卡073 PDF 默认转换与合成夹具实验', async (t) => {
  const server = await startServer(ROOT);
  let browser;
  try {
    browser = await launchBrowser(await loadPlaywright());
    const page = await browser.newPage({ serviceWorkers: 'block' });
    await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded' });
    // 仅实验用的 ES 模块图显式启用双栏；公开入口始终使用构建产物。
    await page.route('**/src/pdf-layout.js', route => route.fulfill({
      contentType: 'text/javascript',
      body: `export * from './pdf-layout.js?original';
        import { readingOrder as order } from './pdf-layout.js?original';
        export const ENABLE_COLUMN_REORDER = true;
        export const readingOrder = (pages, decisions) => order(pages, decisions, true);`,
    }));
    const convert = async (name, experimental = false) => {
      const bytes = fs.readFileSync(nodePath.join(DATA, name));
      assert.deepEqual(readManifest().files[name], {
        bytes: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
      });
      const result = await page.evaluate(async ({ name, b64, experimental }) => {
        const api = experimental ? await import('/src/convert.js') : window.__doc2md;
        return api.convert(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], name));
      }, { name, b64: bytes.toString('base64'), experimental });
      assert.equal(result.error, undefined);
      return result;
    };
    await t.test('默认关闭 B006：双栏沿用原序，不规则页不报版面 warning', async () => {
      const double = await convert('sample-layout-double.pdf');
      const legacyHash = 'af3191cddc1bac4a9971351d977c3803acc815a3913aaba48a434bc952a0641c';
      assert.equal(crypto.createHash('sha256').update(double.markdown).digest('hex'), legacyHash);
      assert.deepEqual(double.meta.warnings, []);
      const irregular = await convert('sample-layout-irregular.pdf');
      assert.deepEqual(irregular.meta.warnings, []);
      const { ENABLE_COLUMN_REORDER, readingOrder } = await import('../src/pdf-layout.js');
      assert.equal(ENABLE_COLUMN_REORDER, false);
      assert.deepEqual(readingOrder([[], []], [{ kind: 'double' }, { kind: 'uncertain' }]), {
        lineIdsByPage: [null, null], fallbackPages: [],
      });
    });
    await t.test('实验 A1/A2 全宽块切断左右栏，逐页按段落标签对照', async () => {
      const { markdown } = await convert('sample-layout-double.pdf', true);
      const expected = [];
      for (const p of [1, 2]) {
        expected.push('TITLE', 'ABSTRACT');
        for (const first of [0, 20]) {
          if (first) expected.push('TABLE');
          for (const col of ['L', 'R']) {
            for (let i = first; i < first + 20; i++) expected.push(`P${p}-${col}${i}`);
          }
        }
      }
      assert.deepEqual(markdown.match(/TITLE|ABSTRACT|TABLE|P\d+-[LR]\d+/g), expected);
      assert.equal(markdown.split('\n').filter(line => /^(TITLE|ABSTRACT|TABLE) .*END$/.test(line)).length, 6);
    });
    await t.test('A3 重复带内行移除，正文首行保留', async () => {
      const { markdown } = await convert('sample-layout-margins.pdf');
      assert.doesNotMatch(markdown, /Journal|^\d+$/m);
      for (const p of [1, 2]) assert.match(markdown, new RegExp(`P${p}-L0 body text`));
    });
    await t.test('A4 单栏与含表格旧产物的 UTF-8 字节锁；实验 A6 不规则旧序及一次提示', async () => {
      const hashes = {
        'sample.pdf': '8161e5c51237f6a2e53fc4aa5520c2f1c0ced65b69ceee14d79266f8eb949cdb',
        'sample-layout-single.pdf': '65ec490836e8ad0c60f44b94b8c46a65b29948df4c08181dd7bdaa5713ca722a',
        'sample-layout-table.pdf': '5b7164e2313fbe6a28bbde6dfa1261d344bba923f1e2229e6a79e49964e4773a',
        'sample-layout-irregular.pdf': 'a421f6930e766156fd491f4538a087640a40033832e1fd6c6a18233e0519e31b',
      };
      for (const [name, hash] of Object.entries(hashes)) {
        const { markdown, meta } = await convert(name, name.includes('irregular'));
        assert.equal(crypto.createHash('sha256').update(markdown).digest('hex'), hash, name);
        if (name.includes('irregular')) {
          assert.equal(meta.warnings.length, 1);
          assert.match(meta.warnings[0], /版面/);
        }
      }
    });
  } finally {
    try { await browser?.close(); } finally { await server.close(); }
  }
});

test('卡073 原始 TextItem 投影边界、全篇投票与边带负例', async () => {
  const { detectColumns, readingOrder, repeatedMargins } = await import('../src/pdf-layout.js');
  const intervals = (n, x0, x1) => Array.from({ length: n }, () => ({ x0, x1 }));
  const span = intervals(1, 10, 190);
  const exact = [...intervals(14, 10, 95), ...intervals(5, 105, 190), ...span];
  assert.deepEqual(detectColumns(exact, 200), { kind: 'double', gutter: 100 }, '5% 占用、10pt、25% 右侧均含等号');
  assert.equal(detectColumns([...exact, ...span], 200).kind, 'single', '超过 5% 的带不合格');
  assert.equal(detectColumns([...intervals(10, 10, 96), ...intervals(10, 105, 190)], 200).kind, 'single');
  assert.equal(detectColumns([...intervals(16, 10, 95), ...intervals(4, 105, 190)], 200).kind, 'uncertain');
  const multiple = [...intervals(19, 10, 65), ...intervals(21, 80, 105), ...intervals(20, 130, 190)];
  assert.equal(detectColumns(multiple, 200).gutter, 117.5, '选择两侧较小计数最高的带');
  const vote = ['double','single','double','single','double'].map(kind => ({ kind, gutter: 100 }));
  assert.deepEqual(readingOrder(vote.map(() => []), vote, true).lineIdsByPage, [[],null,[],null,[]]);
  const doc = [1, 2].map(p => ({ height: 100, lines: [
    { id: 0, y: 92, text: 'Journal-' + p }, { id: 1, y: 8, text: String(p) },
    { id: 2, y: 83, text: 'common first paragraph' }, { id: 3, y: 95, text: 'A'.repeat(80) },
    { id: 4, y: 94, text: ['unique first','unique second'][p - 1] },
    { id: 5, y: p === 1 ? 95 : 5, text: 'different edges' },
  ] }));
  assert.deepEqual(repeatedMargins(doc), [new Set([0, 1]), new Set([0, 1])]);
});

test('卡 079 返回层级与结果去向', async (t) => {
  const server = await startServer(ROOT);
  let browser;
  try {
    browser = await launchBrowser(await loadPlaywright());

    async function withPage(run, android = true) {
      const page = await browser.newPage({ reducedMotion: 'reduce' });
      try {
        if (android) await page.addInitScript(() => {
          const probe = window.card079 = { listeners: [], exits: 0, saves: [], actions: [], legacy: false };
          window.Capacitor = {
            getPlatform: () => 'android',
            Plugins: {
              App: {
                async addListener(event, listener) { probe.listeners.push({ event, listener }); },
                exitApp() { probe.exits += 1; return Promise.resolve(); },
                async minimizeApp() { probe.minimizes = (probe.minimizes || 0) + 1; },
              },
              Doc2mdNative: {
                async saveText({ filename, text }) {
                  const n = probe.saves.push(filename);
                  return {
                    filename, bytes: text.length,
                    ...(probe.legacy ? { path: '/downloads/' + filename } : { uri: 'content://media/results/' + n }),
                  };
                },
                async share(args) { probe.actions.push({ action: 'share', ...args }); return { ok: true }; },
                async open(args) { probe.actions.push({ action: 'open', ...args }); return { ok: true }; },
              },
            },
          };
        });
        await page.goto(server.base + '/index.html');
        await run(page);
      } finally {
        await page.close();
      }
    }

    const back = (page) => page.evaluate(() => window.__doc2md.back());
    const tab = (page) => page.locator('[role=tab][aria-selected=true]').getAttribute('id');
    const viewDocument = (page) => page.evaluate(() =>
      window.__doc2md.openExternal({ name: 'from-files.md', text: '# 卡 079' }));
    const result = (page, name) => page.locator('#results .result-row', { hasText: name });
    const txt = (name) => ({ name, mimeType: 'text/plain', buffer: Buffer.from('# Card 079\n') });
    const convert = async (page, inputs) => {
      await page.setInputFiles('#fileInput', inputs);
      await page.waitForFunction((n) => document.querySelectorAll('#results .result-row').length === n, inputs.length);
    };

    await t.test('079-1 全屏搜索中的行菜单先退，再关闭搜索并清除关键词', () => withPage(async (page) => {
      await convert(page, [txt('search-hit.txt'), txt('another.txt')]);
      await page.evaluate(async () => {
        const history = window.__doc2md.history;
        history.__reset();
        history.__setBackend('memory', { json: '' });
        await history.load();
        await history.append({ name: 'search-hit.md', uri: 'content://card080/search-hit',
          bytes: 12, kind: 'md', createdAt: Date.now() });
      });
      await page.locator('#filesSearchBtn').click();
      const search = page.locator('#searchPage');
      assert.equal(await search.isVisible(), true);
      const input = search.locator('#searchPageInput');
      await input.fill('search-hit');
      const hit = search.locator('.result-row:visible', { hasText: 'search-hit.txt' });
      assert.equal(await search.locator('.result-row:visible').count(), 1);
      assert.equal(await search.locator('.file-row').count(), 0, '转换搜索混入了已保存的记录');
      await hit.locator('.row-menu-btn').click();
      /* 卡 090 断言过户（原句：assert.equal(await search.locator('.row-menu:visible').count(), 1);） */
      assert.equal(await page.locator('#actionSheet:visible').count(), 1);
      await back(page);
      /* 卡 090 断言过户（原句：assert.equal(await search.locator('.row-menu:visible').count(), 0);） */
      assert.equal(await page.locator('#actionSheet:visible').count(), 0);
      assert.equal(await search.isVisible(), true);
      assert.equal(await input.inputValue(), 'search-hit');
      await back(page);
      assert.equal(await search.isVisible(), false);
      assert.equal(await input.inputValue(), '');
      assert.equal(await result(page, 'another.txt').isVisible(), true);
      assert.equal(await tab(page), 'tab-convert');

      await page.locator('#filesSearchBtn').click();
      await input.fill('search-hit');
      await hit.locator('.row-preview').click();
      assert.equal(await page.locator('#mdViewer').isVisible(), true);
      await back(page);
      assert.equal(await input.inputValue(), 'search-hit');
      assert.equal(await hit.locator('.row-preview').evaluate((el) => el === document.activeElement), true);
      await back(page);

      await page.locator('#tab-files').click();
      await page.locator('#filesSearchBtn').click();
      await input.fill('search-hit');
      await search.locator('.file-name').waitFor({ state: 'visible' });
      assert.deepEqual(await search.locator('.file-name').allTextContents(), ['search-hit.md']);
      assert.equal(await search.locator('.result-row').count(), 0, '文件搜索混入了本次转换结果');
    }));

    await t.test('079-2 切换原文后两次返回依次关闭查看器和搜索，文件 Tab 留在前台', () => withPage(async (page) => {
      await page.locator('#tab-files').click();
      await page.locator('#filesSearchBtn').click();
      await viewDocument(page);
      await page.locator('#mdViewerRaw').click();
      const states = await page.evaluate(() => {
        const layers = ['#mdViewer', '#searchPage'];
        const snapshot = () => layers.map((sel) => !document.querySelector(sel).hidden);
        const states = [snapshot()];
        for (let i = 0; i < 2; i += 1) {
          window.__doc2md.back();
          states.push(snapshot());
        }
        return states;
      });
      assert.deepEqual(states, [[true, true], [false, true], [false, false]]);
      assert.equal(await tab(page), 'tab-files');
      await back(page);
      assert.equal(await tab(page), 'tab-convert');
      assert.equal(await back(page), 'exit');
    }));

    await t.test('079-3 viewer → 错误对话框，第一次只关对话框，第二次才关预览', () => withPage(async (page) => {
      await convert(page, [
        txt('preview.txt'),
        { name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nbroken\n%%EOF\n') },
      ]);
      await result(page, 'preview.txt').locator('.row-preview').click();
      /* 卡 090 断言过户（原句：const viewError = result(page, 'broken.pdf').getByRole('menuitem', { name: '查看错误', includeHidden: true }); await viewError.evaluate((button) => button.click());） */
      await result(page, 'broken.pdf').locator('.row-menu-btn').evaluate((button) => button.click());
      await page.locator('#actionSheet:visible button', { hasText: '查看错误' }).click();
      const dialog = page.locator('#resultErrorDialog');
      const viewer = page.locator('#mdViewer');
      assert.equal(await dialog.isVisible(), true);
      assert.equal(await viewer.isVisible(), true);
      await back(page);
      assert.equal(await dialog.isVisible(), false);
      assert.equal(await viewer.isVisible(), true);
      await back(page);
      assert.equal(await viewer.isVisible(), false);
      assert.equal(await tab(page), 'tab-convert');
    }));

    await t.test('079-4 清除确认框只关闭，记录保留，设置 Tab 下次才退', () => withPage(async (page) => {
      await page.evaluate(async () => {
        const history = window.__doc2md.history;
        history.__reset();
        history.__setBackend('memory', { json: '' });
        await history.load();
        await history.append({ name: 'keep.md', uri: 'content://media/results/keep', bytes: 9, kind: 'md' });
        await history.refresh();
      });
      await page.locator('#tab-settings').click();
      await page.locator('#clearHistoryBtn').click();
      assert.equal(await page.locator('#clearDialog').isVisible(), true);
      await back(page);
      assert.equal(await page.locator('#clearDialog').isVisible(), false);
      assert.equal(await page.evaluate(() => window.__doc2md.history.getState().records.length), 1);
      assert.equal(await tab(page), 'tab-settings');
      await back(page);
      assert.equal(await tab(page), 'tab-convert');
    }));

    await t.test('079-5 Android 返回与前台监听各一次，非根不退后台，根层每次前台只 minimizeApp 一次', () => withPage(async (page) => {
      const listeners = await page.evaluate(() => window.card079.listeners.map(({ event }) => event));
      assert.deepEqual(listeners.sort(), ['appStateChange', 'backButton']);
      await page.locator('#tab-settings').click();
      const onBack = (n, active) => page.evaluate(([count, isActive]) => {
        const events = Object.fromEntries(window.card079.listeners.map(({ event, listener }) => [event, listener]));
        if (isActive !== undefined) events.appStateChange({ isActive });
        const listener = events.backButton;
        for (let i = 0; i < count; i += 1) listener({});
        return window.card079.minimizes || 0;
      }, [n, active]);
      assert.equal(await onBack(1), 0);
      assert.equal(await tab(page), 'tab-convert');
      assert.equal(await onBack(2), 1);
      assert.equal(await onBack(1), 1);
      assert.equal(await onBack(1, false), 1);
      assert.equal(await onBack(2, true), 2);
      assert.equal(await page.evaluate(() => window.card079.exits), 0);
    }));

    await t.test('079-6 分享与打开复用各结果的已保存 .md，支持批量保存和关闭历史', () => withPage(async (page) => {
      await page.evaluate(async () => {
        const history = window.__doc2md.history;
        history.__reset();
        history.__setBackend('memory', { json: '' });
        await history.load();
        await history.setKeep(false);
      });
      await convert(page, [txt('same.txt'), txt('same.html')]);
      const first = result(page, 'same.txt');
      const second = result(page, 'same.html');
      await clickRowMenuAction(page, first, '分享 .md');
      assert.match(await page.locator('#toast').innerText(), /先下载/);
      await clickRowMenuAction(page, first, '下载 .md');
      await page.waitForFunction(() => document.getElementById('status').textContent.includes('已保存'));
      await second.getByRole('checkbox').check();
      await page.locator('#batchSave').click();
      await page.waitForFunction(() => document.getElementById('status').textContent.includes('1'));
      await clickRowMenuAction(page, first, '分享 .md');
      await clickRowMenuAction(page, second, '用其他 App 打开');
      const state = await page.evaluate(() => ({
        saves: window.card079.saves, actions: window.card079.actions, history: window.__doc2md.history.getState().records,
      }));
      assert.deepEqual(state.saves, ['same.md', 'same.md']);
      assert.deepEqual(state.history, []);
      assert.deepEqual(state.actions.map(({ action, uri, mime }) => [action, uri, mime]), [
        ['share', 'content://media/results/1', 'application/octet-stream'],
        ['open', 'content://media/results/2', 'text/markdown'],
      ]);
    }));

    await t.test('079-7 legacy 保存没有 URI，分享和打开有可见提示且不调用桥', () => withPage(async (page) => {
      await page.evaluate(() => { window.card079.legacy = true; });
      await convert(page, [txt('legacy.txt')]);
      const row = result(page, 'legacy.txt');
      await clickRowMenuAction(page, row, '下载 .md');
      await page.waitForFunction(() => document.getElementById('status').textContent.includes('已保存'));
      for (const [action, error] of [['分享 .md', /无法分享.*下载/], ['用其他 App 打开', /无法打开.*下载/]]) {
        await clickRowMenuAction(page, row, action);
        assert.match(await page.locator('#toast').innerText(), error);
      }
      assert.deepEqual(await page.evaluate(() => window.card079.actions), []);
    }));

    await t.test('079-8 Web 保持原结果菜单，浏览器后退事件不消费 App 层级', () => withPage(async (page) => {
      await convert(page, [txt('web.txt')]);
      const row = result(page, 'web.txt');
      /* 卡 090 断言过户（原句：const menu = row.getByRole('menu');） */
      const menu = page.locator('#actionSheet').getByRole('menu');
      await row.locator('.row-menu-btn').click();
      assert.deepEqual(await menu.getByRole('menuitem').allTextContents(), ['查看 Markdown', '复制 Markdown', '下载 .md', '移除']);
      await page.evaluate(() => window.dispatchEvent(new PopStateEvent('popstate')));
      assert.equal(await menu.isVisible(), true);
    }, false));
  } finally {
    try { await browser?.close(); } finally { await server.close(); }
  }
});

test('卡 080 搜索页', async (t) => {
  const server = await startServer(ROOT);
  let browser;
  try {
    browser = await launchBrowser(await loadPlaywright());
    async function withSearch(names, run) {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });
      try {
        await page.goto(server.base + '/index.html');
        await page.evaluate(async (fileNames) => {
          window.card080Opened = [];
          window.Capacitor = { Plugins: { Doc2mdNative: {
            async readContentUri() {
              if (window.card080HoldRead) await new Promise((resolve) => { window.card080FinishRead = resolve; });
              return { ok: true, text: '# Card 080' };
            },
            async openContentUri({ mime }) { window.card080Opened.push(mime); return { ok: true }; },
          } } };
          const h = window.__doc2md.history;
          h.__reset();
          h.__setBackend('memory', { json: '' });
          await h.load();
          for (let i = 0; i < fileNames.length; i += 1) {
            const name = fileNames[i];
            const result = await h.append({ name, uri: 'content://card080/' + i, bytes: 12,
              kind: name.endsWith('.zip') ? 'zip' : 'md', createdAt: 1700000000000 + i });
            if (!result.ok) throw new Error('无法写入搜索测试记录');
          }
          await h.refresh();
        }, names);
        await page.click('#tab-files');
        await page.evaluate(() => {
          const entry = document.getElementById('filesSearchBtn');
          entry.click();
          entry.click();
        });
        await run(page);
      } finally {
        await page.close();
      }
    }

    const back = (page) => page.evaluate(() => window.__doc2md.back());
    const search = (page) => page.locator('#searchPage');
    const input = (page) => page.locator('#searchPageInput');
    const count = (page) => page.locator('#searchPageCount').textContent();
    const names = (page) => page.locator('#searchPageList .file-name').allTextContents();

    await t.test('080-1 文件搜索覆盖视口、快速连点只开一层，按关闭方式处理焦点', () => withSearch(['Alpha.md'], async (page) => {
      assert.equal(await search(page).isVisible(), true, '独立搜索页没有打开');
      assert.equal(await page.locator('.search-page').count(), 1);
      assert.deepEqual(await search(page).boundingBox(), { x: 0, y: 0, width: 390, height: 844 });
      const coversNavigation = await page.evaluate(() => {
        const rect = document.getElementById('tab-files').getBoundingClientRect();
        return Boolean(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2).closest('#searchPage'));
      });
      assert.equal(coversNavigation, true, '搜索页下方的 Tab 仍可点');
      assert.equal(await input(page).evaluate((el) => document.activeElement === el), true);
      assert.equal(await back(page), 'handled');
      assert.equal(await search(page).isVisible(), false);
      assert.equal(await page.locator('#tab-files').getAttribute('aria-selected'), 'true');
      const entry = page.locator('#filesSearchBtn');
      const entryFocused = () => entry.evaluate((el) => el === document.activeElement || el.matches(':focus-visible'));
      assert.equal(await entryFocused(), false, 'Android 返回不应在搜索图标留下焦点');
      await entry.tap();
      await input(page).fill('Alpha');
      await page.locator('#searchPageBack').tap();
      assert.equal(await search(page).isVisible(), false);
      assert.equal(await entryFocused(), false, '触屏返回不应在搜索图标留下焦点');
      await entry.focus();
      await entry.press('Enter');
      await input(page).press('Escape');
      assert.equal(await search(page).isVisible(), false);
      assert.equal(await entryFocused(), true, '键盘返回应回到搜索入口');
    }));

    await t.test('080-2 文件名、大小写、中文、空词、空态及清除', () => withSearch(
      ['Alpha 中文.md', 'Beta.md', 'Archive.zip'], async (page) => {
        assert.equal(await search(page).isVisible(), true, '独立搜索页没有打开');
        assert.equal(await count(page), '3 条');
        await input(page).fill('  ALPHA ');
        assert.deepEqual(await names(page), ['Alpha 中文.md']);
        await input(page).fill('中文');
        assert.deepEqual(await names(page), ['Alpha 中文.md']);
        assert.equal(await count(page), '1 条');
        await input(page).fill('无匹配');
        assert.deepEqual(await names(page), []);
        assert.equal(await count(page), '0 条');
        assert.match(await page.locator('#searchPageEmpty').innerText(), /没有匹配/);
        await page.click('#searchPageClear');
        assert.equal(await input(page).inputValue(), '');
        assert.equal(await count(page), '3 条');
        assert.equal(await page.locator('#searchPageEmpty').isVisible(), false);
      }));

    await t.test('080-3 Markdown 返回保留关键词、ZIP 继续走系统打开及逐层返回', () => withSearch(
      ['记录.md', 'Archive.zip'], async (page) => {
        assert.equal(await search(page).isVisible(), true, '独立搜索页没有打开');
        await input(page).fill('记录');
        const result = search(page).getByRole('button', { name: '打开 记录.md' });
        await result.click();
        await page.locator('#mdViewer').waitFor({ state: 'visible' });
        assert.match(await page.locator('#mdViewerBody').innerText(), /Card 080/);
        await page.evaluate(() => window.__doc2md.history.refresh());
        assert.equal(await back(page), 'handled');
        assert.equal(await search(page).isVisible(), true);
        assert.equal(await input(page).inputValue(), '记录');
        assert.equal(await result.evaluate((el) => document.activeElement === el), true);
        await input(page).fill('zip');
        await search(page).getByRole('button', { name: '打开 Archive.zip' }).click();
        assert.deepEqual(await page.evaluate(() => window.card080Opened), ['application/zip']);
        assert.equal(await page.locator('#mdViewer').isVisible(), false);
        await page.click('#searchPageBack');
        assert.equal(await search(page).isVisible(), false);
        assert.equal(await input(page).inputValue(), '');
        assert.equal(await page.locator('#tab-files').getAttribute('aria-selected'), 'true');
        assert.equal(await back(page), 'handled');
        assert.equal(await page.locator('#tab-convert').getAttribute('aria-selected'), 'true');
        assert.equal(await back(page), 'exit');
        await page.click('#tab-files');
        await page.click('#filesSearchBtn');
        await input(page).fill('记录');
        await input(page).press('Enter');
        await page.evaluate(() => {
          window.card080HoldRead = true;
          document.querySelector('#searchPageList .file-main').click();
        });
        await page.click('#searchPageBack');
        await page.evaluate(async () => {
          window.card080FinishRead();
          await new Promise(requestAnimationFrame);
        });
        assert.equal(await page.locator('#mdViewer').isVisible(), false, '退出搜索后旧读取仍打开了查看器');
      }));

    await t.test('080-4 空查询列出上限内的 200 条历史', () => withSearch(
      Array.from({ length: 201 }, (_, i) => '记录 ' + i + '.md'), async (page) => {
        assert.equal(await search(page).isVisible(), true, '独立搜索页没有打开');
        const rendered = await names(page);
        assert.equal(rendered.length, 200);
        assert.equal(rendered[0], '记录 200.md');
        assert.equal(rendered.at(-1), '记录 1.md');
        assert.equal(await count(page), '200 条');
        await input(page).fill('   ');
        assert.equal(await count(page), '200 条');
        assert.equal((await names(page)).length, 200);
      }));
  } finally {
    try { await browser?.close(); } finally { await server.close(); }
  }
});

test('卡 080 查看器与结果菜单', async (t) => {
  const server = await startServer(ROOT);
  let browser;
  try {
    browser = await launchBrowser(await loadPlaywright());
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', colorScheme: 'light' });
    await page.goto(server.base + '/index.html');
    await t.test('080-5 预览与原文等宽并排，选中样式及按下态同步', async () => {
      const preview = page.locator('#mdViewerPreview');
      const raw = page.locator('#mdViewerRaw');
      const body = page.locator('#mdViewerBody');
      const background = (button) => button.evaluate(async (el) => {
        // 等降动态模式下仍保留的最短 CSS 过渡落定，再读取实际选中色。
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return getComputedStyle(el).backgroundColor;
      });
      for (const theme of ['dark', 'light']) {
        await closeViewer(page);
        await page.click('#tab-settings');
        await page.emulateMedia({ colorScheme: theme });
        await page.click('[data-theme-set="' + theme + '"]');
        await page.waitForTimeout(80);
        assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), theme, '主题未落定：' + theme);
        await openExternalInPage(page, { name: 'card080.md', text: '# 标题\n\n正文' });
        assert.equal(await preview.isVisible(), true);
        assert.equal(await raw.isVisible(), true, '原文按钮未直接显示在底栏');
        assert.equal(await page.locator('#mdViewerMore, #mdViewerMenu').count(), 0);
        assert.equal(await preview.innerText(), '预览');
        assert.equal(await raw.innerText(), '原文');
        const [left, right] = await page.locator('.md-viewer-actions').evaluate((group) =>
          [...group.querySelectorAll('button')].map((button) => button.getBoundingClientRect().toJSON()));
        assert.ok(left && right && left.x < right.x && left.y === right.y, '模式按钮未并排');
        assert.ok(Math.abs(left.width - right.width) <= 0.5 && left.height === right.height && left.height >= 48,
          '模式按钮尺寸不一致：' + JSON.stringify({ left, right }));
        assert.equal(await preview.getAttribute('aria-pressed'), 'true');
        assert.equal(await raw.getAttribute('aria-pressed'), 'false');
        const activeBackground = await background(preview);
        const inactiveBackground = await background(raw);
        assert.notEqual(activeBackground, inactiveBackground, '选中态无视觉区分');
        await raw.click();
        assert.equal(await body.getAttribute('data-mode'), 'raw');
        assert.equal(await preview.getAttribute('aria-pressed'), 'false');
        assert.equal(await raw.getAttribute('aria-pressed'), 'true');
        assert.equal(await background(raw), activeBackground);
        assert.equal(await background(preview), inactiveBackground);
        await preview.click();
        assert.equal(await body.getAttribute('data-mode'), 'preview');
        assert.equal(await preview.getAttribute('aria-pressed'), 'true');
        assert.equal(await raw.getAttribute('aria-pressed'), 'false');
        assert.equal(await background(preview), activeBackground);
      }
    });
    await t.test('080-6 浅色纸页短文和长文的两态外框等高', async () => {
      await closeViewer(page);
      await page.click('#tab-settings');
      await page.click('[data-theme-set="light"]');
      for (const text of ['# 标题\n\n正文', '# 标题\n\n' + '长段落。\n\n'.repeat(120)]) {
        await openExternalInPage(page, { name: 'card080.md', text });
        // 入场动画从额外的 18px 顶部内边距开始。等最终布局再比较纸页。
        await page.locator('#mdViewer').evaluate((viewer) =>
          Promise.all(viewer.getAnimations().map((animation) => animation.finished)));
        const preview = await page.locator('#mdViewerBody .md-preview').boundingBox();
        await page.click('#mdViewerRaw');
        const raw = await page.locator('#mdViewerBody .md-viewer-raw').boundingBox();
        assert.ok(Math.abs(preview.height - raw.height) <= 2, '外框高度 ' + preview.height + ' / ' + raw.height);
        await closeViewer(page);
      }
    });
    await t.test('080-7 结果菜单暗色背景不透明，浅色沿用现有底色', async () => {
      await closeViewer(page);
      // 主题敏感：浅色断言也显式固定，避免继承上一条/运行环境的系统主题。
      await page.click('#tab-settings');
      await page.emulateMedia({ colorScheme: 'light' });
      await page.click('[data-theme-set="light"]');
      await page.waitForTimeout(80);
      assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light');
      await page.click('#tab-convert');
      await page.setInputFiles('#fileInput', { name: 'card080.txt', mimeType: 'text/plain', buffer: Buffer.from('# Card 080') });
      await page.locator('#results .row-menu-btn').click();
      /* 卡 090 断言过户（原句：const menu = page.locator('#results .row-menu:visible');） */
      const menu = page.locator('#actionSheet:visible .sheet-panel');
      const background = () => menu.evaluate((el) => getComputedStyle(el).backgroundColor);
      assert.equal(await background(), 'rgb(255, 255, 255)');
      /* 卡 090 模态 Sheet 遮罩覆盖底栏 ⇒ 切设置 Tab 前先 Esc 关闭 Sheet */
      await page.keyboard.press('Escape');
      await page.click('#tab-settings');
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.click('[data-theme-set="dark"]');
      await page.waitForTimeout(80);
      assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
      await page.click('#tab-convert');
      await page.locator('#results .row-menu-btn').click();
      await page.waitForTimeout(80);
      assert.equal(await background(), 'rgb(22, 29, 42)');
    });
  } finally {
    try { await browser?.close(); } finally { await server.close(); }
  }
});


/* 卡 081 · 预览器操作区收口（B104 退修）
 * 口径（2026-12-03 拍板）：复制/下载原文进 .md-viewer-bar 右侧并图标化（ID 不变）；
 * .md-viewer-foot 只留「预览 | 原文」一行 ⇒ foot 高度由 123px 降到 ≤83px，正文多出 ≥40px。
 * ⚠️ 只量「位置与尺寸」，不量具体像素色值 —— 颜色归 080-5 / 080-6 / 080-7。 */
test('卡 081 预览器操作区收口', async (t) => {
  // 深浅两态的正文容器必须同一套排版（第 4 项之二）：深色实测值在 081-1 里取，浅色在 081-6 里比对。
  let darkPaperPad = null;
  const server = await startServer(ROOT);
  let browser;
  try {
    browser = await launchBrowser(await loadPlaywright());
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', colorScheme: 'dark' });
    await page.goto(server.base + '/index.html');

    const measure = () =>
      page.evaluate(() => {
        const box = (el) => {
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { w: +r.width.toFixed(1), h: +r.height.toFixed(1), x: +r.x.toFixed(1), y: +r.y.toFixed(1), bottom: +r.bottom.toFixed(1), right: +r.right.toFixed(1) };
        };
        const foot = document.querySelector('.md-viewer-foot');
        const segments = [...document.querySelectorAll('.md-viewer-actions button')].map(box);
        return {
          theme: document.documentElement.dataset.theme,
          bar: box(document.querySelector('.md-viewer-bar')),
          name: box(document.getElementById('mdViewerName')),
          nameText: document.getElementById('mdViewerName').textContent,
          copy: box(document.getElementById('mdViewerCopy')),
          download: box(document.getElementById('mdViewerDownload')),
          extInBar: !!document.querySelector('.md-viewer-bar #mdViewerExt'),
          extInFoot: !!document.querySelector('.md-viewer-foot #mdViewerExt'),
          labels: ['mdViewerCopy', 'mdViewerDownload'].map((id) => document.getElementById(id)?.getAttribute('aria-label') || ''),
          foot: box(foot),
          footGroups: [...foot.children].filter((child) => !child.hidden && child.getBoundingClientRect().height > 0).length,
          segments,
          menuCount: document.querySelectorAll('#mdViewerMore, #mdViewerMenu').length,
          body: box(document.getElementById('mdViewerBody')),
          paper: (() => {
            const el = document.querySelector('#mdViewerBody .md-preview');
            if (!el) return null;
            const s = getComputedStyle(el);
            return { bg: s.backgroundColor, bw: s.borderTopWidth, bs: s.borderTopStyle, br: s.borderTopLeftRadius, shadow: s.boxShadow, pad: [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].join(' ') };
          })(),
        };
      });

    for (const theme of ['dark', 'light']) {
      await t.test('081-' + (theme === 'dark' ? '1' : '4') + ' ' + theme + '：复制/下载在顶栏右侧，各 ≥44×44', async () => {
        await closeViewer(page);
        if (theme === 'light') {
          await page.click('#tab-settings');
          await page.emulateMedia({ colorScheme: 'light' });
          await page.click('[data-theme-set="light"]');
          await page.waitForTimeout(80);
          await page.click('#tab-convert');
        }
        await openExternalInPage(page, { name: 'card081.md', text: '# 标题\n\n正文' });
        await page.waitForTimeout(80);
        const m = await measure();
        assert.equal(m.theme, theme, '主题未落定：' + m.theme);
        assert.ok(m.copy && m.download, '复制/下载按钮缺失');
        for (const [id, rect] of [['mdViewerCopy', m.copy], ['mdViewerDownload', m.download]]) {
          assert.ok(rect.w >= 44 && rect.h >= 44, id + ' 触控不足：' + rect.w + '×' + rect.h);
          assert.ok(rect.y >= m.bar.y - 0.5 && rect.bottom <= m.bar.bottom + 0.5,
            id + ' 不在顶栏内：rect ' + rect.y + '–' + rect.bottom + ' vs bar ' + m.bar.y + '–' + m.bar.bottom);
          assert.ok(rect.x >= m.bar.x && rect.right <= m.bar.right + 0.5, id + ' 超出顶栏横向范围');
        }
        assert.ok(m.copy.x > m.name.x, '图标未排在文件名右侧');
        assert.ok(m.name.w >= 100, '文件名被挤到 ' + m.name.w + 'px（两行/单行规则被破坏）');
        assert.equal(m.nameText, 'card081.md');
        assert.equal(m.extInBar, true, '#mdViewerCopy/#mdViewerDownload 容器不在 .md-viewer-bar 里');
        assert.deepEqual(m.labels, ['复制原文', '下载原文'], '图标缺 aria-label：' + JSON.stringify(m.labels));
        if (theme === 'dark') darkPaperPad = m.paper && m.paper.pad;
      });

      await t.test('081-' + (theme === 'dark' ? '2' : '5') + ' ' + theme + '：底栏只剩一行且 ≤83px，两段等宽', async () => {
        const m = await measure();
        assert.equal(m.extInFoot, false, '#mdViewerExt 仍在 .md-viewer-foot 内');
        assert.equal(m.footGroups, 1, '底栏有 ' + m.footGroups + ' 组可见行（只允许「预览 | 原文」一组）');
        assert.ok(m.foot.h <= 83, '底栏高度 ' + m.foot.h + ' > 83（基线 123，需 −≥40）');
        assert.equal(m.segments.length, 2, '模式按钮不是两个：' + m.segments.length);
        const [left, right] = m.segments;
        assert.equal(left.y, right.y, '模式按钮未并排');
        assert.ok(Math.abs(left.w - right.w) <= 2, '两段宽度差 ' + Math.abs(left.w - right.w) + ' > 2');
        assert.ok(left.h >= 44 && right.h >= 44, '模式按钮触控不足：' + left.h + ' / ' + right.h);
        assert.equal(m.menuCount, 0, '#mdViewerMore / #mdViewerMenu 仍有 DOM');
        assert.ok(m.body.h >= m.foot.h * 6, '正文区被底栏挤压：body ' + m.body.h);
      });
    }

    await t.test('081-3 内部打开（非外部）不显示复制/下载，外部打开显示', async () => {
      await closeViewer(page);
      const internal = await page.evaluate(() => {
        const ext = document.getElementById('mdViewerExt');
        return { hiddenAfterClose: ext.hidden };
      });
      assert.equal(internal.hiddenAfterClose, true, '关闭查看器后复制/下载应保持隐藏');
      await openExternalInPage(page, { name: 'card081b.md', text: 'plain' });
      const shown = await page.evaluate(() => ({
        hidden: document.getElementById('mdViewerExt').hidden,
        visible: [...document.querySelectorAll('#mdViewerCopy, #mdViewerDownload')].every((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        }),
        labels: ['mdViewerCopy', 'mdViewerDownload'].map((id) => document.getElementById(id).getAttribute('aria-label')),
      }));
      assert.equal(shown.hidden, false, '外部打开时复制/下载未显示');
      assert.equal(shown.visible, true, '复制/下载不可见（尺寸为 0）');
      assert.deepEqual(shown.labels, ['复制原文', '下载原文'], '外部入口文案被改：' + JSON.stringify(shown.labels));
    });
    /* 卡 081 追加第 4 项（2026-12-03 用户验收）：浅色**不再保留整块纸页卡片** —— 正文直接铺在页底，
     * 与深色同构。判据是四个"零"（背景透明 / 边框 0 / 圆角 0 / 无投影），不是"看着不显眼"：
     * 深色对照下，任何一个非零值都会立刻露出那块白卡。padding 保留（可读性），两态仍须等高。 */
    await t.test('081-6 浅色正文去掉纸页卡片：背景透明 / 边框 0 / 圆角 0 / 无投影', async () => {
      await closeViewer(page);
      await page.click('#tab-settings');
      await page.emulateMedia({ colorScheme: 'light' });
      await page.click('[data-theme-set="light"]');
      await page.waitForTimeout(80);
      assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light', '主题未落定');
      await page.click('#tab-convert');
      await openExternalInPage(page, { name: 'card081flat.md', text: '# 标题\n\n正文' });
      await page.waitForTimeout(80);
      const flatOf = (selector) =>
        page.$eval(selector, (el) => {
          const s = getComputedStyle(el);
          return {
            bg: s.backgroundColor,
            borderWidth: s.borderTopWidth,
            borderStyle: s.borderTopStyle,
            radius: s.borderTopLeftRadius,
            shadow: s.boxShadow,
            padding: [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].join(' '),
            height: +el.getBoundingClientRect().height.toFixed(1),
          };
        });
      const assertFlat = (label, m) => {
        assert.equal(m.bg, 'rgba(0, 0, 0, 0)', label + ' 背景不是透明：' + m.bg);
        assert.ok(m.borderWidth === '0px' || m.borderStyle === 'none', label + ' 仍有边框：' + m.borderWidth + ' / ' + m.borderStyle);
        assert.equal(m.radius, '0px', label + ' 仍有圆角：' + m.radius);
        assert.equal(m.shadow, 'none', label + ' 仍有投影：' + m.shadow);
        // 卡 081 第 4 项之二（2026-12-03 真机复验）：内边距必须与深色一致 —— 两边都是 0，
        // 排版由 .md-viewer-body 统一负责；留 20px/18px 会让正文比「已打开：…」行右移且顶部更高。
        assert.equal(m.padding, '0px 0px 0px 0px', label + ' 内边距未与深色对齐（应为 0）：' + m.padding);
        assert.equal(m.padding, darkPaperPad, label + ' 内边距与深色不一致：' + m.padding + ' vs 深色 ' + darkPaperPad);
      };
      const preview = await flatOf('#mdViewerBody .md-preview');
      assertFlat('预览', preview);
      await page.click('#mdViewerRaw');
      const raw = await flatOf('#mdViewerBody .md-viewer-raw');
      assertFlat('原文', raw);
      assert.ok(Math.abs(preview.height - raw.height) <= 2, '两态高度差 ' + Math.abs(preview.height - raw.height) + '（' + preview.height + ' / ' + raw.height + '）');
    });

    /* 卡 081 · 三入口的按钮集合（2026-12-03 用户口径）：
     *   转换 Tab ⇒ 复制 + 下载（下载的是转换出的 Markdown）
     *   文件 Tab ⇒ 只复制（文件已在手机公共文件夹，重复给「下载」没意义）
     *   外部「打开方式」⇒ 复制 + 下载（081-3 已断言）
     * ⚠️ 这里断言的是「可见性 + 文案」，不是「元素存在」—— 单按钮入口必须真的只剩一个按钮。 */
    await t.test('081-7 三入口按钮集合：转换=复制+下载 · 文件=只复制 · 外部=复制+下载', async () => {
      const buttonState = () =>
        page.evaluate(() => {
          const read = (id) => {
            const el = document.getElementById(id);
            const r = el.getBoundingClientRect();
            return { visible: !el.hidden && r.width > 0 && r.height > 0, label: el.getAttribute('aria-label') };
          };
          return { ext: document.getElementById('mdViewerExt').hidden, copy: read('mdViewerCopy'), download: read('mdViewerDownload') };
        });

      // ① 转换 Tab 进预览：复制 + 下载，文案是 Markdown
      await closeViewer(page);
      await page.click('#tab-convert');
      await page.setInputFiles('#fileInput', { name: 'card081-entry.txt', mimeType: 'text/plain', buffer: Buffer.from('# entry') });
      const previewLink = page.locator('#results .row-preview').first();
      await previewLink.waitFor({ state: 'visible', timeout: 8000 });
      await previewLink.click();
      await page.waitForSelector('#mdViewer:not([hidden])');
      await page.waitForTimeout(80);
      const convert = await buttonState();
      assert.equal(convert.ext, false, '转换入口未显示按钮容器');
      assert.equal(convert.copy.visible, true, '转换入口缺「复制」');
      assert.equal(convert.download.visible, true, '转换入口缺「下载」');
      assert.deepEqual([convert.copy.label, convert.download.label], ['复制 Markdown', '下载 Markdown'], '转换入口文案不是 Markdown：' + JSON.stringify([convert.copy.label, convert.download.label]));
      assert.equal(await page.evaluate(() => document.getElementById('mdViewerBody').textContent.includes('entry')), true, '转换入口没打开对应内容');

      // ② 文件 Tab 进预览：只剩「复制」（历史记录 = 已在公共文件夹里的 .md）
      await closeViewer(page);
      await page.evaluate(async () => {
        window.__prevCapacitor = window.Capacitor;
        window.Capacitor = {
          Plugins: {
            Doc2mdNative: {
              historySupport: async () => ({ supported: true, sdkInt: 34 }),
              historyLoad: async () => ({
                ok: true,
                json: JSON.stringify({
                  schemaVersion: 1,
                  keepHistory: true,
                  records: [{ id: '22222222-2222-4222-8222-222222222222', name: 'saved.md', uri: 'content://card081/saved', bytes: 32, mime: 'text/markdown', kind: 'md', createdAt: Date.now() }],
                }),
              }),
              historySave: async () => ({ ok: true }),
              historyCheck: async ({ uris }) => ({ ok: true, results: uris.map((uri) => ({ uri, exists: true })) }),
              readContentUri: async () => ({ ok: true, text: '# 已保存\n\n文件 Tab 记录', truncated: false }),
            },
          },
        };
        const h = window.__doc2md.history;
        h.__setBackend('native');
        await h.load();
        await h.refresh();
        document.getElementById('tab-files').click();
        await new Promise((resolve) => setTimeout(resolve, 260));
      });
      await page.locator('#filesList .file-row .file-main').first().click();
      await page.waitForSelector('#mdViewer:not([hidden])');
      await page.waitForTimeout(80);
      const files = await buttonState();
      assert.equal(files.ext, false, '文件入口把按钮容器也藏了（应留「复制」）');
      assert.equal(files.copy.visible, true, '文件入口缺「复制」');
      assert.equal(files.download.visible, false, '文件入口仍显示「下载」（文件已在公共文件夹）');
      assert.equal(files.copy.label, '复制原文');
      assert.equal(await page.evaluate(() => document.getElementById('mdViewerBody').textContent.includes('文件 Tab 记录')), true, '文件入口没打开记录内容');

      // 还原宿主环境，避免影响后续用例
      await closeViewer(page);
      await page.evaluate(async () => {
        window.Capacitor = window.__prevCapacitor;
        const h = window.__doc2md.history;
        h.__setBackend('memory', { json: '' });
        await h.load();
        await h.refresh();
      });
    });

    /* 卡 081 · 复制成功的图标态反馈（2026-12-03 真机要求）：
     * 判据 —— 复制成功后按钮进 .is-copied 态：**复制图标让位给对勾**、底色高亮、浮层报「已复制」；
     *        约 1.5s 后自动还原（对勾收起、复制图标回来、底色回常态）。 */
    await t.test('081-8 复制成功的图标态反馈：对勾 + 高亮，约 1.5s 后还原', async () => {
      await closeViewer(page);
      await page.click('#tab-convert');
      await page.evaluate(() => {
        window.__copied = null;
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText: (t) => { window.__copied = t; return Promise.resolve(); } },
        });
      });
      const previewLink = page.locator('#results .row-preview').first();
      await previewLink.waitFor({ state: 'visible', timeout: 8000 });
      await previewLink.click();
      await page.waitForSelector('#mdViewer:not([hidden])');
      await page.waitForTimeout(80);
      await page.click('#mdViewerCopy');
      await page.waitForTimeout(250);
      const after = await page.evaluate(() => {
        const copy = document.getElementById('mdViewerCopy');
        const download = document.getElementById('mdViewerDownload');
        const toasts = [...document.querySelectorAll('[role="status"]')]
          .filter((el) => el.style && el.style.position === 'fixed')
          .map((el) => ({ text: el.textContent, visible: getComputedStyle(el).display !== 'none' }));
        return {
          copyClass: copy.className,
          copyStyle: copy.getAttribute('style') || '',
          downloadClass: download.className,
          copyBg: getComputedStyle(copy).backgroundColor,
          downloadBg: getComputedStyle(download).backgroundColor,
          copyIcon: getComputedStyle(copy.querySelector('.icon-copy')).display,
          checkIcon: getComputedStyle(copy.querySelector('.icon-check')).display,
          toasts,
        };
      });
      // ① 成功当刻：按钮进 .is-copied 态 ⇒ 复制图标隐藏、对勾显示、底色高亮
      assert.equal(/is-copied/.test(after.copyClass), true, '复制成功后没有进入 is-copied（对勾）态：' + after.copyClass);
      assert.equal(after.copyStyle, '', '复制按钮被写入了内联样式：' + after.copyStyle);
      assert.equal(after.checkIcon, 'block', '复制成功后没有显示对勾图标：' + after.checkIcon);
      assert.equal(after.copyIcon, 'none', '复制成功后复制图标没让位给对勾：' + after.copyIcon);
      assert.notEqual(after.copyBg, after.downloadBg, '复制成功的高亮底色没出现：' + after.copyBg + ' vs ' + after.downloadBg);
      assert.equal(/is-copied/.test(after.downloadClass), false, '下载按钮出现残留状态：' + after.downloadClass);
      const toast = after.toasts.find((t) => t.visible && /已复制/.test(t.text));
      assert.ok(toast, '复制成功后没有浮层反馈：' + JSON.stringify(after.toasts));
      assert.equal(await page.evaluate(() => window.__copied !== null), true, '复制没有写入剪贴板');

      // ② 约 1.5s 后自动还原：对勾收起、复制图标回来、底色回到常态
      await page.waitForTimeout(1400);
      const restored = await page.evaluate(() => {
        const copy = document.getElementById('mdViewerCopy');
        const shown = (sel) => getComputedStyle(copy.querySelector(sel)).display;
        return { cls: copy.className, copyIcon: shown('.icon-copy'), checkIcon: shown('.icon-check'), bg: getComputedStyle(copy).backgroundColor };
      });
      assert.equal(/is-copied/.test(restored.cls), false, '对勾没有在 ~1.5s 后收起：' + restored.cls);
      assert.equal(restored.copyIcon, 'block', '复制图标没有还原：' + restored.copyIcon);
      assert.equal(restored.checkIcon, 'none', '对勾没有收起：' + restored.checkIcon);
      assert.equal(restored.bg, after.downloadBg, '还原后底色仍与下载不一致：' + restored.bg);
    });

  } finally {
    try { await browser?.close(); } finally { await server.close(); }
  }
});

/* ── 卡 087：UI 审评修复（P0 保存提示与避让 + P1 九项 + P2 八项可测）──
 * 参照系写死 360×800（DPR 4）；浅/深两态逐项量化；不改既有条目语义。 */
test('卡 087 UI 审评修复', async (t) => {
  const server = await startServer(ROOT);
  let browser;
  const rgbFromCss = (s) => {
    const str = String(s || '');
    const m = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i.exec(str);
    if (m) return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) };
    const srgb = /color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\)/i.exec(str);
    if (srgb) return { r: Number(srgb[1]) * 255, g: Number(srgb[2]) * 255, b: Number(srgb[3]) * 255, a: srgb[4] === undefined ? 1 : Number(srgb[4]) };
    return null;
  };
  const relLum = ({ r, g, b }) => {
    const f = (c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const contrastRatio = (c1, c2) => {
    const l1 = relLum(c1), l2 = relLum(c2);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };
  const rectsIntersect = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

  const setTheme = async (page, theme) => {
    await page.click('#tab-settings');
    await page.emulateMedia({ colorScheme: theme });
    await page.click(`[data-theme-set="${theme}"]`);
    await page.waitForTimeout(80);
    await page.click('#tab-convert');
    await page.waitForTimeout(80);
  };

  try {
    browser = await launchBrowser(await loadPlaywright());
    const page = await browser.newPage({ viewport: { width: 360, height: 800 }, reducedMotion: 'reduce', colorScheme: 'dark' });
    await page.goto(server.base + '/index.html');

    await t.test('087-A1 P0 保存回执可见且完全落视口内（360×800 + 负例）', async () => {
      await page.evaluate(() => {
        window.Capacitor = {
          getPlatform: () => 'android',
          Plugins: {
            Doc2mdNative: {
              saveText: async ({ filename, text }) => ({
                uri: 'content://downloads/public_downloads/871',
                filename,
                bytes: new TextEncoder().encode(text).length,
              }),
              historySupport: async () => ({ supported: true, sdkInt: 34 }),
              historyLoad: async () => ({ ok: true, json: '' }),
              historySave: async () => ({ ok: true }),
              historyCheck: async ({ uris }) => ({ ok: true, results: uris.map((uri) => ({ uri, exists: true })) }),
            },
          },
        };
      });
      const files = Array.from({ length: 5 }, (_, i) => ({
        name: `a1-sample-${i + 1}.txt`,
        mimeType: 'text/plain',
        buffer: Buffer.from(`# Doc ${i + 1}\n\nHello world ${i + 1}`),
      }));
      await page.setInputFiles('#fileInput', files);
      await page.locator('#results .result-row').nth(4).waitFor({ state: 'visible', timeout: 10000 });
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(80);

      const lastRow = page.locator('#results .result-row').last();
      await clickRowMenuAction(page, lastRow, '下载 .md');
      await page.waitForTimeout(150);

      const m = await page.evaluate(() => {
        const el = document.getElementById('toast');
        if (!el) return { exists: false };
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return {
          exists: true,
          display: cs.display,
          opacity: parseFloat(cs.opacity),
          rect: { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height },
          vw: window.innerWidth,
          vh: window.innerHeight,
          text: el.textContent || '',
        };
      });
      assert.equal(m.exists, true, '缺少 #toast 回执元素');
      assert.notEqual(m.display, 'none', '回执 display 为 none');
      assert.ok(m.opacity > 0, '回执 opacity 不大于 0：' + m.opacity);
      assert.ok(m.rect.width > 0 && m.rect.height > 0, '回执矩形为空');
      assert.ok(
        m.rect.top >= 0 && m.rect.bottom <= m.vh && m.rect.left >= 0 && m.rect.right <= m.vw,
        '回执未完全落在视口内：' + JSON.stringify(m)
      );
      assert.ok(/已保存/.test(m.text), '回执缺少成功文案：' + m.text);
    });

    await t.test('087-A2 P0 toast 与主按钮/导航/批量条两两不相交且距上下边 ≥8px', async () => {
      const lastRow = page.locator('#results .result-row').last();
      await clickRowMenuAction(page, lastRow, '下载 .md');
      await page.waitForTimeout(120);
      const geo = await page.evaluate(() => {
        const box = (el) => {
          const r = el.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
        };
        const toast = document.getElementById('toast');
        const dropzone = document.getElementById('dropzone');
        const nav = document.querySelector('.navbar');
        return {
          vh: window.innerHeight,
          toast: box(toast),
          dropzone: box(dropzone),
          nav: box(nav),
        };
      });
      for (const [k, r] of [['toast', geo.toast], ['dropzone', geo.dropzone], ['nav', geo.nav]]) {
        assert.ok(r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= geo.vh, `${k} 不在视口内：${JSON.stringify(r)}`);
      }
      assert.equal(rectsIntersect(geo.toast, geo.dropzone), false, 'toast 与主按钮容器相交：' + JSON.stringify(geo));
      assert.equal(rectsIntersect(geo.toast, geo.nav), false, 'toast 与底部导航相交：' + JSON.stringify(geo));
      assert.ok(geo.toast.top >= 8 && geo.vh - geo.toast.bottom >= 8, 'toast 距视口上下边不足 8px：' + JSON.stringify(geo.toast));
    });

    await t.test('087-A3 P1 原生 saveText 重名序号插在扩展名前（源码与命名规范）', () => {
      const javaPath = nodePath.join(ROOT, 'android', 'app', 'src', 'main', 'java', 'io', 'github', 'sakuraqqq', 'doc2md', 'Doc2mdNativePlugin.java');
      const java = fs.readFileSync(javaPath, 'utf8');
      assert.ok(/resolveUniqueDownloadName/.test(java), 'Doc2mdNativePlugin.java 缺少扩展名前预查命名方法 resolveUniqueDownloadName');
      assert.ok(/queryDisplayName\(target\)/.test(java), 'Doc2mdNativePlugin.java 必须继续回查真实 DISPLAY_NAME');
      assert.ok(/cr\.delete\(target/.test(java), 'Doc2mdNativePlugin.java 必须保留 F7 失败删待发布行路径');
    });

    await t.test('087-A4 P1 结果页隐私脚注与结果卡不相交', async () => {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(80);
      const checkAtCurrentScroll = () =>
        page.evaluate(() => {
          const cards = [...document.querySelectorAll('#results .result-row')].map((el) => {
            const r = el.getBoundingClientRect();
            return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
          });
          const foots = [...document.querySelectorAll('.picker-foot, #resultsFoot')]
            .filter((el) => {
              const cs = getComputedStyle(el);
              const r = el.getBoundingClientRect();
              return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0;
            })
            .map((el) => {
              const r = el.getBoundingClientRect();
              return { id: el.id || el.className, top: r.top, bottom: r.bottom, left: r.left, right: r.right };
            });
          return { cards, foots };
        });
      const atTop = await checkAtCurrentScroll();
      assert.ok(atTop.foots.length >= 1, '结果页未找到可见隐私脚注');
      for (const foot of atTop.foots) {
        for (const card of atTop.cards) {
          assert.equal(rectsIntersect(foot, card), false, `顶滚时脚注与卡片相交：foot=${JSON.stringify(foot)} card=${JSON.stringify(card)}`);
        }
      }
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(80);
      const atBottom = await checkAtCurrentScroll();
      for (const foot of atBottom.foots) {
        for (const card of atBottom.cards) {
          assert.equal(rectsIntersect(foot, card), false, `底滚时脚注与卡片相交：foot=${JSON.stringify(foot)} card=${JSON.stringify(card)}`);
        }
      }
    });

    await t.test('087-A5 P1 行内复制可见回执 · 阅读器复制不写状态行 · 打开阅读器不串页', async () => {
      await page.evaluate(() => {
        window.__copied087 = null;
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText: (txt) => { window.__copied087 = txt; return Promise.resolve(); } },
        });
      });
      const firstRow = page.locator('#results .result-row').first();
      await clickRowMenuAction(page, firstRow, '复制 Markdown');
      await page.waitForTimeout(150);
      const inlineCopy = await page.evaluate(() => {
        const toast = document.getElementById('toast');
        if (!toast) return { visible: false };
        const cs = getComputedStyle(toast);
        const r = toast.getBoundingClientRect();
        return { visible: cs.display !== 'none' && parseFloat(cs.opacity) > 0 && r.height > 0, text: toast.textContent || '' };
      });
      assert.equal(inlineCopy.visible, true, '结果卡行内复制成功后无可见回执');
      assert.ok(/已复制/.test(inlineCopy.text), '行内复制回执文案异常：' + inlineCopy.text);

      // 注入全局残留状态后打开阅读器 ⇒ 不串页
      await page.evaluate(() => {
        const st = document.getElementById('status');
        if (st) st.textContent = '完成：共 5 个文件。';
        const vs = document.getElementById('mdViewerStatus');
        if (vs) vs.textContent = '完成：共 5 个文件。';
      });
      await page.locator('#results .row-preview').first().click();
      await page.waitForSelector('#mdViewer:not([hidden])');
      await page.waitForTimeout(80);
      const afterOpen = await page.evaluate(() => (document.getElementById('mdViewerStatus')?.textContent || '').trim());
      assert.equal(afterOpen, '', '进阅读器出现上一页残留状态：' + JSON.stringify(afterOpen));

      // 阅读器复制：不得写状态行，图标 + 浮层保留（符合 081-8）
      await page.click('#mdViewerCopy');
      await page.waitForTimeout(150);
      const viewerCopy = await page.evaluate(() => {
        const vs = (document.getElementById('mdViewerStatus')?.textContent || '').trim();
        const isCopied = document.getElementById('mdViewerCopy')?.classList.contains('is-copied');
        const toast = document.getElementById('toast');
        const toastVisible = Boolean(toast && getComputedStyle(toast).display !== 'none' && /已复制/.test(toast.textContent || ''));
        return { vs, isCopied, toastVisible };
      });
      assert.equal(viewerCopy.vs, '', '阅读器复制不应再写 #mdViewerStatus：' + JSON.stringify(viewerCopy.vs));
      assert.equal(viewerCopy.isCopied, true, '阅读器复制图标态未生效');
      assert.equal(viewerCopy.toastVisible, true, '阅读器复制浮层未出现');
      await closeViewer(page);
    });

    await t.test('087-A6 P1 转换进度与可见结果卡同源（受控 5 文件逐件插卡）', async () => {
      const fresh = await browser.newPage({ viewport: { width: 360, height: 800 }, reducedMotion: 'reduce', colorScheme: 'dark' });
      try {
        await fresh.goto(server.base + '/index.html');
        await fresh.evaluate(() => {
          const orig = window.__doc2md.registry.text;
          window.__doc2md.registry.text = async (file, buf) => {
            await new Promise((r) => setTimeout(r, 140));
            return orig(file, buf);
          };
          window.__samples087 = [];
          const timer = setInterval(() => {
            const countText = document.getElementById('resultsCount')?.textContent || '';
            const m = /已完成\s*(\d+)/.exec(countText);
            const done = m ? Number(m[1]) : 0;
            const domCards = document.querySelectorAll('#results .result-row').length;
            const statusText = document.getElementById('status')?.textContent || '';
            window.__samples087.push({ done, domCards, statusText });
          }, 40);
          window.__stop087 = () => clearInterval(timer);
        });
        const five = Array.from({ length: 5 }, (_, i) => ({
          name: `prog-${i + 1}.txt`,
          mimeType: 'text/plain',
          buffer: Buffer.from(`content ${i + 1}`),
        }));
        await fresh.setInputFiles('#fileInput', five);
        await fresh.locator('#results .result-row').nth(4).waitFor({ state: 'visible', timeout: 10000 });
        await fresh.waitForTimeout(100);
        const samples = await fresh.evaluate(() => {
          window.__stop087();
          return window.__samples087;
        });
        const midSamples = samples.filter((s) => s.done > 0 && s.done < 5);
        assert.ok(midSamples.length > 0, '未采到批内中间态样本');
        for (const s of samples) {
          assert.equal(s.domCards, s.done, `进度与卡脱节：已完成=${s.done} 但 DOM 卡数=${s.domCards}（status=${s.statusText}）`);
        }
        const decremented = midSamples.some((s) => /正在处理\s*[1-4]\s*个文件/.test(s.statusText));
        assert.equal(decremented, true, '批内状态行未递减剩余文件数：' + JSON.stringify(midSamples));
      } finally {
        await fresh.close();
      }
    });

    await t.test('087-A7 P1 选择态批量条顶替底栏且占高 ≤20%（360×800 浅/深，退选恢复）', async () => {
      for (const theme of ['dark', 'light']) {
        await setTheme(page, theme);
        await page.locator('#results .row-select').first().check();
        await page.waitForTimeout(100);
        const selectedState = await page.evaluate(() => {
          const nav = document.querySelector('.navbar');
          const bar = document.getElementById('batchBar');
          const navCs = getComputedStyle(nav);
          const barRect = bar.getBoundingClientRect();
          const navVisible = !nav.hidden && navCs.display !== 'none' && nav.getBoundingClientRect().height > 0;
          const occupiedBottom = window.innerHeight - barRect.top;
          return { navVisible, barHeight: barRect.height, occupiedBottom, vh: window.innerHeight };
        });
        assert.equal(selectedState.navVisible, false, `${theme} 选中态 .navbar 未隐藏`);
        assert.ok(
          selectedState.occupiedBottom <= selectedState.vh * 0.2,
          `${theme} 选中态底栏占高 ${selectedState.occupiedBottom}px > 20% (${selectedState.vh * 0.2}px)`
        );
        await page.click('#batchClose');
        await page.waitForTimeout(100);
        const restored = await page.evaluate(() => {
          const nav = document.querySelector('.navbar');
          const navCs = getComputedStyle(nav);
          return !nav.hidden && navCs.display !== 'none' && nav.getBoundingClientRect().height > 0;
        });
        assert.equal(restored, true, `${theme} 退选后 .navbar 未恢复可见`);
      }
    });

    await t.test('087-A8 P1 结果卡菜单分组/危险色移除/不遮本卡警告/触控 ≥44×44', async () => {
      await setTheme(page, 'dark');
      // 注入一条带警告的卡片
      await page.evaluate(() => {
        const card = document.querySelector('#results .result-row');
        if (card && !card.querySelector('.warnings')) {
          const w = document.createElement('div');
          w.className = 'warnings';
          w.textContent = '⚠ 测试警告：图片内嵌提示';
          card.querySelector('.card-body').appendChild(w);
        }
      });
      const firstRow = page.locator('#results .result-row').first();
      await firstRow.locator('.row-menu-btn').click();
      await page.waitForTimeout(80);
      const m = await page.evaluate(() => {
        const card = document.querySelector('#results .result-row');
        /* 卡 090 断言过户（原句：const menu = card.querySelector('.row-menu'); —— 44×44/分组/危险色/不遮警告断言原封保留） */
        const menu = document.querySelector('#actionSheet .sheet-panel');
        const warn = card.querySelector('.warnings');
        const buttons = [...menu.querySelectorAll('button')];
        const removeBtn = buttons.find((b) => b.textContent.trim() === '移除');
        const normalBtn = buttons.find((b) => b.textContent.trim() !== '移除');
        const rect = (el) => {
          const r = el.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, w: r.width, h: r.height };
        };
        return {
          seps: menu.querySelectorAll('[role="separator"], .row-menu-sep').length,
          minH: Math.min(...buttons.map((b) => b.getBoundingClientRect().height)),
          minW: Math.min(...buttons.map((b) => b.getBoundingClientRect().width)),
          removeColor: removeBtn ? getComputedStyle(removeBtn).color : '',
          normalColor: normalBtn ? getComputedStyle(normalBtn).color : '',
          menuRect: rect(menu),
          warnRect: rect(warn),
        };
      });
      assert.ok(m.seps >= 1, '结果卡菜单缺少分组分隔');
      assert.notEqual(m.removeColor, m.normalColor, '「移除」与普通菜单项同色：' + m.removeColor);
      assert.ok(m.minH >= 44 && m.minW >= 44, `菜单项触控不足 44×44：minW=${m.minW}, minH=${m.minH}`);
      assert.equal(rectsIntersect(m.menuRect, m.warnRect), false, '菜单遮挡所属卡片警告条：' + JSON.stringify(m));
      await page.keyboard.press('Escape');
    });

    await t.test('087-A9 P1 深浅主题阅读器几何一致（left/height ≤1px，H1 底线一致）', async () => {
      const readViewerGeo = async (theme) => {
        await setTheme(page, theme);
        await openExternalInPage(page, { name: 'geo-087.md', text: '# 标题\n\n第一段正文内容' });
        await page.waitForTimeout(80);
        const geo = await page.evaluate(() => {
          const h1 = document.querySelector('#mdViewerBody .md-preview h1');
          const p = document.querySelector('#mdViewerBody .md-preview p');
          const h1r = h1.getBoundingClientRect();
          const pr = p.getBoundingClientRect();
          const h1s = getComputedStyle(h1);
          return {
            h1Left: h1r.left,
            h1Height: h1r.height,
            h1FontSize: parseFloat(h1s.fontSize),
            h1BorderBottom: h1s.borderBottomWidth,
            pLeft: pr.left,
          };
        });
        await closeViewer(page);
        return geo;
      };
      const dark = await readViewerGeo('dark');
      const light = await readViewerGeo('light');
      assert.ok(Math.abs(dark.pLeft - light.pLeft) <= 1, `正文左距不一致：dark=${dark.pLeft} light=${light.pLeft}`);
      assert.ok(Math.abs(dark.h1Left - light.h1Left) <= 1, `H1 左距不一致：dark=${dark.h1Left} light=${light.h1Left}`);
      assert.ok(Math.abs(dark.h1Height - light.h1Height) <= 1, `H1 高度不一致：dark=${dark.h1Height} light=${light.h1Height}`);
      assert.equal(dark.h1BorderBottom, light.h1BorderBottom, `H1 底线不一致：dark=${dark.h1BorderBottom} light=${light.h1BorderBottom}`);
    });

    await t.test('087-A10 P1 深色批量条实色 + 结果卡保持半透明（星图透出）', async () => {
      await setTheme(page, 'dark');
      const before = await page.evaluate(() => {
        const card = document.querySelector('#results .result-row');
        const cs = getComputedStyle(card);
        const root = getComputedStyle(document.documentElement);
        const skyBg = getComputedStyle(document.querySelector('.sky-night')).backgroundImage;
        const dz = document.getElementById('dropzone').getBoundingClientRect();
        const nav = document.querySelector('.navbar').getBoundingClientRect();
        return {
          bg: cs.backgroundColor,
          border: cs.borderTopColor,
          shadow: cs.boxShadow,
          lineOpacity: parseFloat(root.getPropertyValue('--line-opacity')),
          starOpacity: parseFloat(root.getPropertyValue('--star-opacity')),
          nodeSize: parseFloat(root.getPropertyValue('--node-size')),
          skyBg,
          dzBottomGap: window.innerHeight - dz.bottom,
          navH: nav.height,
        };
      });
      // A0 保护区：猎户座星图三 token 与 radial-gradient 未破坏；#dropzone 锚在底栏之上（拇指区）
      assert.ok(before.lineOpacity > 0 && before.starOpacity > 0 && before.nodeSize > 0, 'A0 星图 token 被破坏：' + JSON.stringify(before));
      assert.ok(/radial-gradient/i.test(before.skyBg), 'A0 星图 radial-gradient 层丢失');
      assert.ok(before.dzBottomGap >= before.navH && before.dzBottomGap <= before.navH + 60, 'A0 主按钮未锚在底栏之上：' + before.dzBottomGap);

      await page.locator('#results .row-select').first().check();
      await page.waitForTimeout(80);
      const after = await page.evaluate(() => {
        const card = document.querySelector('#results .result-row');
        const list = document.getElementById('results');
        const bar = document.getElementById('batchBar');
        const cs = getComputedStyle(card);
        const ls = getComputedStyle(list);
        const bs = getComputedStyle(bar);
        return {
          cardBg: cs.backgroundColor,
          cardBorder: cs.borderTopColor,
          cardShadow: cs.boxShadow,
          cardBackdrop: cs.backdropFilter || 'none',
          listBackdrop: ls.backdropFilter || 'none',
          barBg: bs.backgroundColor,
        };
      });
      await page.click('#batchClose');
      const cardRgba = rgbFromCss(after.cardBg);
      const barRgba = rgbFromCss(after.barBg);
      // 原断言：assert.ok((cardRgba?.a ?? 1) <= 0.64, '深色结果卡被改实色（星图透不出）：' + after.cardBg);
      // 2026-12-07 拍板：升级版方案 A 取代 087-A10b（星图收进页眉，结果卡提升为近不透明 ≥0.94）
      assert.ok((cardRgba?.a ?? 1) >= 0.94, '深色结果卡未达近不透明（≥0.94）：' + after.cardBg);
      assert.equal(barRgba?.a, 1, '深色批量条背景透底：' + after.barBg);
      assert.equal(after.cardBackdrop, 'none', '结果卡不得引入 backdrop-filter（会锁住行菜单包含块）：' + after.cardBackdrop);
      assert.equal(after.listBackdrop, 'none', '结果列表不得引入 backdrop-filter：' + after.listBackdrop);
      assert.ok(
        after.cardBorder !== before.border || after.cardShadow !== 'none',
        `深色选中态与未选中无差异：before=${JSON.stringify(before)} after=${JSON.stringify(after)}`
      );
      if (after.cardBorder !== before.border) {
        const borderContrast = contrastRatio(rgbFromCss(after.cardBorder), cardRgba);
        assert.ok(borderContrast >= 3, `深色选中边框对比度不足 3:1：${borderContrast.toFixed(2)}`);
      }
    });

    await t.test('087-A11 P2 八项可测修复逐条量化', async () => {
      // ① toast word-break 不是 break-all + ⑧ 深色 toast 与底栏对比 ≥3:1
      await setTheme(page, 'dark');
      const lastRow = page.locator('#results .result-row').last();
      await clickRowMenuAction(page, lastRow, '复制 Markdown');
      await page.waitForTimeout(100);
      const toastStyle = await page.evaluate(() => {
        const t = document.getElementById('toast');
        const nav = document.querySelector('.navbar');
        return {
          wordBreak: getComputedStyle(t).wordBreak,
          toastBg: getComputedStyle(t).backgroundColor,
          navBg: getComputedStyle(nav).backgroundColor,
        };
      });
      assert.notEqual(toastStyle.wordBreak, 'break-all', 'toast word-break 仍是 break-all');
      const toastVsNav = contrastRatio(rgbFromCss(toastStyle.toastBg), rgbFromCss(toastStyle.navBg));
      assert.ok(toastVsNav >= 3, `深色 toast 与底栏对比度不足 3:1：${toastVsNav.toFixed(2)}`);

      // ② 顶栏色缝：搜索页与阅读器顶栏与容器背景一致（色差 = 0）
      for (const theme of ['dark', 'light']) {
        await setTheme(page, theme);
        await page.click('#filesSearchBtn');
        await page.waitForSelector('#searchPage:not([hidden])');
        const searchColors = await page.evaluate(() => ({
          pageBg: getComputedStyle(document.getElementById('searchPage')).backgroundColor,
          headerBg: getComputedStyle(document.querySelector('.search-page-header')).backgroundColor,
        }));
        assert.equal(searchColors.headerBg, searchColors.pageBg, `${theme} 搜索页顶栏存在色缝：${JSON.stringify(searchColors)}`);
        await page.click('#searchPageBack');
        await openExternalInPage(page, { name: 'seam-087.md', text: '# hi' });
        const viewerColors = await page.evaluate(() => ({
          pageBg: getComputedStyle(document.getElementById('mdViewer')).backgroundColor,
          headerBg: getComputedStyle(document.querySelector('.md-viewer-bar')).backgroundColor,
        }));
        assert.equal(viewerColors.headerBg, viewerColors.pageBg, `${theme} 阅读器顶栏存在色缝：${JSON.stringify(viewerColors)}`);
        await closeViewer(page);
      }

      // ④ 全选框与卡片复选框横向差 ≤1px
      const align = await page.evaluate(() => {
        const all = document.getElementById('selectAll').getBoundingClientRect().left;
        const row = document.querySelector('#results .row-select').getBoundingClientRect().left;
        return { all, row, diff: Math.abs(all - row) };
      });
      assert.ok(align.diff <= 1, `全选框与卡片复选框横向差 ${align.diff.toFixed(1)}px > 1px`);

      // ⑥ 搜索命中项有可见 <mark> 高亮
      await page.click('#filesSearchBtn');
      await page.fill('#searchPageInput', 'sample');
      await page.waitForTimeout(80);
      const hitMark = await page.evaluate(() => {
        const mark = document.querySelector('#searchPage mark');
        if (!mark) return { exists: false };
        const parent = mark.parentElement;
        return {
          exists: true,
          text: mark.textContent,
          markBg: getComputedStyle(mark).backgroundColor,
          parentBg: getComputedStyle(parent).backgroundColor,
        };
      });
      assert.equal(hitMark.exists, true, '搜索命中项缺少 <mark> 高亮');
      assert.notEqual(hitMark.markBg, hitMark.parentBg, '搜索命中 <mark> 无可见底色差');
      await page.click('#searchPageBack');

      // ③ 两处浅色对比度 ≥4.5:1 + ⑤ 失效行不给分享按钮 + ⑦ 空态说明不被截断
      await setTheme(page, 'light');
      const lightSub = await page.evaluate(() => {
        const sub = document.querySelector('#dropzone .picker-sub');
        return getComputedStyle(sub).color;
      });
      const subContrast = contrastRatio(rgbFromCss(lightSub), { r: 217, g: 232, b: 247 });
      assert.ok(subContrast >= 4.5, `浅色格式行对比度不足 4.5:1：${subContrast.toFixed(2)}`);

      await page.click('#tab-files');
      await page.waitForTimeout(80);
      const emptyCheck = await page.evaluate(async () => {
        const h = window.__doc2md.history;
        h.__reset();
        h.__setBackend('memory', { json: '' });
        await h.load();
        await h.refresh();
        const sub = document.getElementById('filesEmptySub');
        return { sw: sub.scrollWidth, cw: sub.clientWidth, sh: sub.scrollHeight, ch: sub.clientHeight };
      });
      assert.ok(emptyCheck.sw <= emptyCheck.cw + 1 && emptyCheck.sh <= emptyCheck.ch + 1, '空态说明被截断：' + JSON.stringify(emptyCheck));

      const invalidRow = await page.evaluate(async () => {
        const h = window.__doc2md.history;
        const prevCap = window.Capacitor;
        window.Capacitor = {
          getPlatform: () => 'android',
          Plugins: {
            Doc2mdNative: {
              historySupport: async () => ({ supported: true, sdkInt: 34 }),
              historyLoad: async () => ({
                ok: true,
                json: JSON.stringify({
                  schemaVersion: 1,
                  keepHistory: true,
                  records: [{ id: '87000000-0000-4000-8000-000000000001', name: 'gone-087.md', uri: 'content://x/gone87', bytes: 128, mime: 'text/markdown', kind: 'md', createdAt: Date.now() }],
                }),
              }),
              historySave: async () => ({ ok: true }),
              historyCheck: async ({ uris }) => ({ ok: true, results: uris.map((uri) => ({ uri, exists: false })) }),
            },
          },
        };
        h.__setBackend('native');
        await h.load();
        await h.refresh();
        const row = document.querySelector('#filesList .file-row.invalid');
        const share = row?.querySelector('.file-share');
        const metaColor = row ? getComputedStyle(row.querySelector('.file-meta')).color : '';
        window.Capacitor = prevCap;
        return {
          hasRow: Boolean(row),
          hasVisibleShare: Boolean(share && getComputedStyle(share).display !== 'none'),
          metaColor,
        };
      });
      assert.equal(invalidRow.hasRow, true, '未渲染失效行');
      assert.equal(invalidRow.hasVisibleShare, false, '失效行仍渲染了可见分享按钮');
      const invalidContrast = contrastRatio(rgbFromCss(invalidRow.metaColor), { r: 255, g: 255, b: 255 });
      assert.ok(invalidContrast >= 4.5, `浅色失效行文字对比度不足 4.5:1：${invalidContrast.toFixed(2)}`);
    });
  } finally {
    try { await browser?.close(); } finally { await server.close(); }
  }
});

/* ── 卡 088：UI 收口第 1 卡 —— 质感地基与 Token 统一（B111 + B110 + B082）──
 * 参照系 360×800；覆盖 A0 保护区 / A1 图标语言与 XSS / A2 圆角与按钮高度 token /
 * A3 分段控件统一 / A4 深色主 CTA 渐变与 --primary 纯色保护 / A5 B082 复选框与 color-scheme。 */
test('卡 088 质感地基与 Token 统一', async (t) => {
  const server = await startServer(ROOT);
  let browser;
  const rgbFromCss = (s) => {
    const str = String(s || '');
    const m = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i.exec(str);
    if (m) return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) };
    const srgb = /color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\)/i.exec(str);
    if (srgb) return { r: Number(srgb[1]) * 255, g: Number(srgb[2]) * 255, b: Number(srgb[3]) * 255, a: srgb[4] === undefined ? 1 : Number(srgb[4]) };
    return null;
  };
  const relLum = ({ r, g, b }) => {
    const f = (c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const contrastRatio = (c1, c2) => {
    const l1 = relLum(c1), l2 = relLum(c2);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };
  const stripCodeComments = (text, kind) => {
    if (kind === 'html') return text.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
    return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  };
  const scanForbiddenEmoji = (text, kind) => {
    const bare = stripCodeComments(text, kind);
    const hits = [];
    for (const line of bare.split(/\r?\n/)) {
      if (/[✅📋💾⚠]/u.test(line)) hits.push(line.trim().slice(0, 100));
    }
    return { bareLength: bare.length, hits };
  };
  const setTheme = async (page, theme) => {
    await page.click('#tab-settings');
    await page.emulateMedia({ colorScheme: theme });
    await page.click(`[data-theme-set="${theme}"]`);
    await page.waitForTimeout(80);
    await page.click('#tab-convert');
    await page.waitForTimeout(80);
  };

  try {
    browser = await launchBrowser(await loadPlaywright());
    const page = await browser.newPage({ viewport: { width: 360, height: 800 }, reducedMotion: 'reduce', colorScheme: 'dark' });
    await page.goto(server.base + '/index.html');

    await t.test('088-A0 保护区：星图三 token 与 #dropzone 拇指区锚点保持基线不变（含负例）', async () => {
      const m = await page.evaluate(() => {
        const root = getComputedStyle(document.documentElement);
        const dz = document.getElementById('dropzone').getBoundingClientRect();
        const nav = document.querySelector('.navbar').getBoundingClientRect();
        return {
          lineOpacity: parseFloat(root.getPropertyValue('--line-opacity')),
          starOpacity: parseFloat(root.getPropertyValue('--star-opacity')),
          nodeSize: parseFloat(root.getPropertyValue('--node-size')),
          dzTop: dz.top,
          dzBottomGap: window.innerHeight - dz.bottom,
          navH: nav.height,
        };
      });
      const checkA0 = (x) =>
        Math.abs(x.lineOpacity - 0.127) < 0.001 &&
        Math.abs(x.starOpacity - 0.53) < 0.001 &&
        Math.abs(x.nodeSize - 1.9) < 0.01 &&
        x.dzBottomGap >= x.navH &&
        x.dzBottomGap <= x.navH + 60;
      assert.equal(checkA0(m), true, 'A0 保护区偏移：' + JSON.stringify(m));
      // 负例：星图透明归零或 #dropzone 抬回屏中 ⇒ 必红
      assert.equal(checkA0({ ...m, starOpacity: 0 }), false, '负例未红：starOpacity=0 未触发保护');
      assert.equal(checkA0({ ...m, dzBottomGap: 360 }), false, '负例未红：dropzone 居中未触发保护');
    });

    await t.test('088-A1 图标语言统一：四枚 emoji 零命中 + 内联 SVG token + 反色 toast 对比 + XSS 回归', async () => {
      const tpl = fs.readFileSync(nodePath.join(ROOT, 'src', 'template.html'), 'utf8');
      // 卡 092（A8 载体迁移）：原句 const ui = fs.readFileSync(nodePath.join(ROOT, 'src', 'ui.js'), 'utf8');
      const ui = readUiSources();
      const tplScan = scanForbiddenEmoji(tpl, 'html');
      const uiScan = scanForbiddenEmoji(ui, 'js');
      assert.ok(tplScan.bareLength > 50000 && uiScan.bareLength > 50000, '扫描未命中真实源码');
      assert.deepEqual(tplScan.hits, [], 'src/template.html 运行期仍含目标 emoji：' + JSON.stringify(tplScan.hits));
      assert.deepEqual(uiScan.hits, [], 'src/ui/**/*.js 运行期仍含目标 emoji：' + JSON.stringify(uiScan.hits));
      // 负例：往 #batchCopy 塞回 📋 ⇒ 扫描器必红
      const negScan = scanForbiddenEmoji('<button id="batchCopy">📋 复制内容</button>', 'html');
      assert.equal(negScan.hits.length, 1, '负例未红：扫描器漏检 📋');

      // 批量条按钮含内联 SVG 且遵循 --icon-size / --icon-stroke
      await page.evaluate(() => {
        window.__copied088 = null;
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText: (txt) => { window.__copied088 = txt; return Promise.resolve(); } },
        });
      });
      await page.setInputFiles('#fileInput', {
        name: '<img src=x onerror=alert(1)>.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('# XSS Check\n\nhello'),
      });
      await page.locator('#results .result-row').first().waitFor({ state: 'visible', timeout: 10000 });
      await page.locator('#results .row-select').first().check();
      await page.waitForTimeout(80);
      const batchIcons = await page.evaluate(() => {
        const read = (id) => {
          const btn = document.getElementById(id);
          const svg = btn?.querySelector('svg');
          if (!svg) return { hasSvg: false, text: btn?.textContent || '' };
          const cs = getComputedStyle(svg);
          const r = svg.getBoundingClientRect();
          return {
            hasSvg: true,
            w: +r.width.toFixed(1),
            h: +r.height.toFixed(1),
            strokeWidth: parseFloat(cs.strokeWidth),
            text: (btn.textContent || '').trim(),
          };
        };
        return { copy: read('batchCopy'), save: read('batchSave') };
      });
      for (const [k, v] of Object.entries(batchIcons)) {
        assert.equal(v.hasSvg, true, `${k} 缺少内联 SVG：${JSON.stringify(v)}`);
        assert.equal(v.w, 20, `${k} 图标宽不是 20px：${v.w}`);
        assert.equal(v.h, 20, `${k} 图标高不是 20px：${v.h}`);
        assert.ok(Math.abs(v.strokeWidth - 1.75) < 0.05, `${k} 线宽不是 1.75px：${v.strokeWidth}`);
        assert.equal(/[✅📋💾⚠]/u.test(v.text), false, `${k} 文案仍含 emoji：${v.text}`);
      }
      await page.click('#batchClose');

      // 行内复制触发 #status + #toast：验证 SVG 图标、无 emoji、反色 toast 图标可读、XSS 零 img 注入
      const firstRow = page.locator('#results .result-row').first();
      await clickRowMenuAction(page, firstRow, '复制 Markdown');
      await page.waitForTimeout(120);
      const notice = await page.evaluate(() => {
        const status = document.getElementById('status');
        const toast = document.getElementById('toast');
        const statusSvg = status?.querySelector('svg');
        const toastSvg = toast?.querySelector('svg');
        return {
          statusText: status?.textContent || '',
          toastText: toast?.textContent || '',
          statusHasSvg: Boolean(statusSvg),
          toastHasSvg: Boolean(toastSvg),
          statusIconColor: statusSvg ? getComputedStyle(statusSvg).color : '',
          toastIconColor: toastSvg ? getComputedStyle(toastSvg).color : '',
          toastTextColor: toast ? getComputedStyle(toast).color : '',
          toastBg: toast ? getComputedStyle(toast).backgroundColor : '',
          successToken: getComputedStyle(document.documentElement).getPropertyValue('--success').trim(),
          injectedImgs: document.querySelectorAll('#status img, #toast img, #results img').length,
          summaryPure: window.__doc2md.saveSummary(2, 0, '下载/WenZhuanMD', ''),
        };
      });
      assert.equal(notice.statusHasSvg, true, '#status 成功态缺少内联 SVG');
      assert.equal(notice.toastHasSvg, true, '#toast 成功态缺少内联 SVG');
      assert.equal(/[✅📋💾⚠]/u.test(notice.statusText), false, '#status 仍含 emoji：' + notice.statusText);
      assert.equal(/[✅📋💾⚠]/u.test(notice.toastText), false, '#toast 仍含 emoji：' + notice.toastText);
      assert.equal(notice.toastIconColor, notice.toastTextColor, '#toast 图标应继承 currentColor 防低对比');
      const toastIconCr = contrastRatio(rgbFromCss(notice.toastIconColor), rgbFromCss(notice.toastBg));
      assert.ok(toastIconCr >= 4.5, `#toast 图标对比度不足 4.5:1：${toastIconCr.toFixed(2)}`);
      assert.equal(notice.injectedImgs, 0, 'XSS 回归失败：文件名中的 <img> 被解析成了 DOM 元素');
      assert.ok(notice.toastText.includes('<img src=x onerror=alert(1)>.txt'), '文件名文本未逐字保留：' + notice.toastText);
      assert.equal(/[✅<>]/u.test(notice.summaryPure), false, 'saveSummary 返回值含 emoji 或 HTML：' + notice.summaryPure);
    });

    await t.test('088-A2 圆角与按钮高度收敛成 token（360×800 深/浅 + 40px 按钮 ::after ≥44px 热区 + 负例）', async () => {
      const requiredTokens = [
        ['--icon-stroke', '1.75px'],
        ['--icon-size', '20px'],
        ['--btn-h', '48px'],
        ['--btn-h-sm', '40px'],
        ['--radius-pill', '999px'],
        ['--card-radius', '16px'],
        ['--float-radius', '16px'],
        ['--card-pad-x', '16px'],
        ['--card-pad-y', '12px'],
        ['--card-gap', '10px'],
        ['--row-min-h', '64px'],
      ];
      const gotTokens = await page.evaluate((names) => {
        const root = getComputedStyle(document.documentElement);
        return Object.fromEntries(names.map((n) => [n, root.getPropertyValue(n).trim()]));
      }, requiredTokens.map(([n]) => n));
      for (const [name, expected] of requiredTokens) {
        assert.equal(gotTokens[name], expected, `token ${name} 期望 ${expected}，实测 ${gotTokens[name]}`);
      }

      const ALLOWED_RADII = new Set(['16px', '999px']);
      const ALLOWED_BTN_H = new Set([48, 40]);
      const validateTokenSample = (sample) => {
        for (const [k, r] of Object.entries(sample.radii)) {
          if (!ALLOWED_RADII.has(r)) return `圆角越界 ${k}=${r}`;
        }
        for (const [k, h] of Object.entries(sample.btnHeights)) {
          if (!ALLOWED_BTN_H.has(Math.round(h))) return `按钮高度越界 ${k}=${h}`;
        }
        return null;
      };

      // 先在文件页种一条记录，以便抽查 .file-row
      await page.evaluate(async () => {
        const h = window.__doc2md.history;
        window.__prevCap088 = window.Capacitor;
        window.Capacitor = {
          getPlatform: () => 'android',
          Plugins: {
            Doc2mdNative: {
              historySupport: async () => ({ supported: true, sdkInt: 34 }),
              historyLoad: async () => ({
                ok: true,
                json: JSON.stringify({
                  schemaVersion: 1,
                  keepHistory: true,
                  records: [{ id: '88000000-0000-4000-8000-000000000001', name: 'token-088.md', uri: 'content://x/t88', bytes: 64, mime: 'text/markdown', kind: 'md', createdAt: Date.now() }],
                }),
              }),
              historySave: async () => ({ ok: true }),
              historyCheck: async ({ uris }) => ({ ok: true, results: uris.map((uri) => ({ uri, exists: true })) }),
            },
          },
        };
        h.__setBackend('native');
        await h.load();
        await h.refresh();
      });

      for (const theme of ['dark', 'light']) {
        await setTheme(page, theme);
        /* 卡 090 断言过户（原句：// 打开菜单量一次 .row-menu，随后关闭；再选一行量批量条与按钮） */
        // 打开菜单量一次 #actionSheet .sheet-panel 顶角圆角，随后关闭；再选一行量批量条与按钮
        await page.locator('#results .result-row .row-menu-btn').first().click();
        await page.waitForTimeout(60);
        /* 卡 090 断言过户（原句：const menuRadius = await page.evaluate(() => getComputedStyle(document.querySelector('#results .row-menu')).borderRadius);） */
        const sheetRadii = await page.evaluate(() => {
          const cs = getComputedStyle(document.querySelector('#actionSheet .sheet-panel'));
          return { tl: cs.borderTopLeftRadius, tr: cs.borderTopRightRadius, bl: cs.borderBottomLeftRadius, br: cs.borderBottomRightRadius };
        });
        assert.equal(sheetRadii.tl, '16px', `${theme} Sheet 顶左角应为 16px：${sheetRadii.tl}`);
        assert.equal(sheetRadii.tr, '16px', `${theme} Sheet 顶右角应为 16px：${sheetRadii.tr}`);
        assert.equal(sheetRadii.bl, '0px', `${theme} Sheet 底左角应贴底为 0px：${sheetRadii.bl}`);
        assert.equal(sheetRadii.br, '0px', `${theme} Sheet 底右角应贴底为 0px：${sheetRadii.br}`);
        await page.keyboard.press('Escape');

        await page.locator('#results .row-select').first().check();
        await page.waitForTimeout(60);
        const sample = await page.evaluate((sRad) => {
          const rad = (sel) => getComputedStyle(document.querySelector(sel)).borderRadius;
          const hOf = (sel) => +document.querySelector(sel).getBoundingClientRect().height.toFixed(1);
          const afterHit = (sel) => {
            const el = document.querySelector(sel);
            const a = getComputedStyle(el, '::after');
            return { content: a.content, pos: a.position, h: parseFloat(a.height) || 0, w: parseFloat(a.width) || 0 };
          };
          const toastEl = document.getElementById('toast');
          return {
            radii: {
              pickBtn: rad('#dropzone .pick-btn'),
              batchCopy: rad('#batchCopy'),
              batchSave: rad('#batchSave'),
              batchBar: rad('#batchBar'),
              resultRow: rad('#results .result-row'),
              rowMenuTopLeft: sRad.tl,
              rowMenuTopRight: sRad.tr,
              toast: toastEl ? getComputedStyle(toastEl).borderRadius : '16px',
            },
            btnHeights: {
              batchCopy: hOf('#batchCopy'),
              batchSave: hOf('#batchSave'),
            },
            hits: {
              batchCopy: afterHit('#batchCopy'),
              batchSave: afterHit('#batchSave'),
            },
          };
        }, sheetRadii);
        await page.click('#batchClose');
        await page.waitForTimeout(60);
        sample.btnHeights.pickBtn = await page.evaluate(() => +document.querySelector('#dropzone .pick-btn').getBoundingClientRect().height.toFixed(1));

        await page.click('#tab-files');
        await page.waitForTimeout(80);
        sample.radii.fileRow = await page.evaluate(() => getComputedStyle(document.querySelector('#filesList .file-row')).borderRadius);
        await page.click('#tab-convert');

        const err = validateTokenSample(sample);
        assert.equal(err, null, `${theme} A2 token 抽查失败（${err}）：${JSON.stringify(sample)}`);
        for (const [k, hit] of Object.entries(sample.hits)) {
          assert.notEqual(hit.content, 'none', `${theme} ${k} 缺 ::after 热区扩展`);
          assert.ok(hit.h >= 44 && hit.w >= 44, `${theme} ${k} ::after 触控热区不足 44×44：${JSON.stringify(hit)}`);
        }
      }

      // 负例：43px 按钮或 10px 圆角必红
      assert.ok(validateTokenSample({ radii: { pickBtn: '10px' }, btnHeights: { pickBtn: 48 } }), '负例未红：10px 圆角未拦截');
      assert.ok(validateTokenSample({ radii: { pickBtn: '999px' }, btnHeights: { pickBtn: 43 } }), '负例未红：43px 按钮未拦截');

      await page.evaluate(async () => {
        window.Capacitor = window.__prevCap088;
        const h = window.__doc2md.history;
        h.__setBackend('memory', { json: '' });
        await h.load();
        await h.refresh();
      });
    });

    await t.test('088-A3 分段控件统一：设置页与阅读器容器圆角与按钮高度差 ≤1px（360×800 深/浅）', async () => {
      for (const theme of ['dark', 'light']) {
        await setTheme(page, theme);
        await page.click('#tab-settings');
        await page.waitForTimeout(80);
        const seg = await page.evaluate(() => {
          const box = document.querySelector('#panel-settings .seg');
          const active = box.querySelector('.seg-btn[aria-pressed="true"]');
          const inactive = box.querySelector('.seg-btn[aria-pressed="false"]');
          return {
            boxRadius: getComputedStyle(box).borderRadius,
            btnRadius: getComputedStyle(active).borderRadius,
            btnH: +active.getBoundingClientRect().height.toFixed(1),
            activeBg: getComputedStyle(active).backgroundColor,
            inactiveBg: getComputedStyle(inactive).backgroundColor,
          };
        });
        await page.click('#tab-convert');
        await openExternalInPage(page, { name: 'seg-088.md', text: '# 分段\n\n正文' });
        await page.waitForTimeout(80);
        const viewer = await page.evaluate(() => {
          const box = document.querySelector('.md-viewer-actions');
          const btns = [...box.querySelectorAll('.md-viewer-mode')];
          const active = btns.find((b) => b.getAttribute('aria-pressed') === 'true');
          const inactive = btns.find((b) => b.getAttribute('aria-pressed') === 'false');
          return {
            boxRadius: getComputedStyle(box).borderRadius,
            btnRadius: getComputedStyle(active).borderRadius,
            btnH: +active.getBoundingClientRect().height.toFixed(1),
            widths: btns.map((b) => +b.getBoundingClientRect().width.toFixed(1)),
            activeBg: getComputedStyle(active).backgroundColor,
            inactiveBg: getComputedStyle(inactive).backgroundColor,
            footH: +document.querySelector('.md-viewer-foot').getBoundingClientRect().height.toFixed(1),
          };
        });
        await closeViewer(page);
        assert.equal(viewer.boxRadius, seg.boxRadius, `${theme} 分段容器圆角不统一：viewer=${viewer.boxRadius} vs settings=${seg.boxRadius}`);
        assert.equal(viewer.btnRadius, seg.btnRadius, `${theme} 分段按钮圆角不统一：viewer=${viewer.btnRadius} vs settings=${seg.btnRadius}`);
        assert.ok(Math.abs(viewer.btnH - seg.btnH) <= 1, `${theme} 分段按钮高度差 >1px：viewer=${viewer.btnH} vs settings=${seg.btnH}`);
        assert.ok(viewer.btnH >= 48, `${theme} 阅读器模式键不得低于 48px（承 080-5）：${viewer.btnH}`);
        assert.ok(viewer.footH <= 83, `${theme} 阅读器底栏超出 83px（承 081-2）：${viewer.footH}`);
        assert.ok(Math.abs(viewer.widths[0] - viewer.widths[1]) <= 2, `${theme} 阅读器两段不等宽：${JSON.stringify(viewer.widths)}`);
        assert.equal(viewer.activeBg, seg.activeBg, `${theme} 激活态背景不统一：viewer=${viewer.activeBg} vs settings=${seg.activeBg}`);
        assert.notEqual(viewer.activeBg, viewer.inactiveBg, `${theme} 激活态与非激活态无区分`);
      }
    });

    await t.test('088-A4 深色主 CTA 渐变收敛（方案 A）+ --primary 纯色语义保护 + 对比度验证', async () => {
      await setTheme(page, 'dark');
      const dark = await page.evaluate(() => {
        const root = getComputedStyle(document.documentElement);
        const btn = document.querySelector('#dropzone .pick-btn');
        const link = document.getElementById('selectAllBtn');
        const cs = getComputedStyle(btn);
        return {
          primary: root.getPropertyValue('--primary').trim(),
          ctaBgToken: root.getPropertyValue('--cta-bg-dark').trim(),
          ctaInkToken: root.getPropertyValue('--cta-ink-dark').trim(),
          btnBgImg: cs.backgroundImage,
          btnColor: cs.color,
          btnBorderW: cs.borderTopWidth,
          linkColor: getComputedStyle(link).color,
        };
      });
      assert.equal(dark.primary.toLowerCase(), '#b5caff', '深色 --primary 必须保持纯色 #b5caff：' + dark.primary);
      assert.ok(/linear-gradient\(/i.test(dark.ctaBgToken), '缺少 --cta-bg-dark 渐变 token');
      assert.ok(/linear-gradient\(/i.test(dark.btnBgImg), '深色主 CTA 未应用渐变背景：' + dark.btnBgImg);
      assert.equal(dark.btnBorderW, '1px', '深色主 CTA 缺少 1px 冷高光描边');
      assert.equal(dark.btnColor, 'rgb(237, 241, 255)', '深色主 CTA 文字色不是 #edf1ff：' + dark.btnColor);
      assert.equal(dark.linkColor, 'rgb(181, 202, 255)', '--primary 纯色语义被破坏：linkColor=' + dark.linkColor);

      // 浅色主 CTA 保持可读实色（--primary / --on-primary）
      await setTheme(page, 'light');
      const light = await page.evaluate(() => {
        const btn = document.querySelector('#dropzone .pick-btn');
        const cs = getComputedStyle(btn);
        return { bgImg: cs.backgroundImage, bg: cs.backgroundColor, color: cs.color };
      });
      assert.equal(light.bgImg, 'none', '浅色主 CTA 不应套用深色渐变：' + light.bgImg);
      const lightCr = contrastRatio(rgbFromCss(light.color), rgbFromCss(light.bg));
      assert.ok(lightCr >= 4.5, `浅色主 CTA 对比度不足 4.5:1：${lightCr.toFixed(2)}`);
    });

    await t.test('088-A5 B082 复选框与 UA 控件主题跟随（深/浅 color-scheme、meta、自定义复选框与 md-preview）', async () => {
      const state = {};
      for (const theme of ['dark', 'light']) {
        await setTheme(page, theme);
        await openExternalInPage(page, { name: 'b082.md', text: '- [x] done\n- [ ] todo' });
        await page.waitForTimeout(60);
        state[theme] = await page.evaluate(() => {
          const meta = document.querySelector('meta[name="color-scheme"]');
          const selAll = document.getElementById('selectAll');
          const rowSel = document.querySelector('#results .row-select');
          const mdCb = document.querySelector('#mdViewerBody .md-preview input[type="checkbox"]');
          return {
            docScheme: getComputedStyle(document.documentElement).colorScheme,
            metaScheme: meta ? meta.getAttribute('content') : '',
            selAllApp: getComputedStyle(selAll).appearance,
            selAllBg: getComputedStyle(selAll).backgroundImage,
            rowSelBg: rowSel ? getComputedStyle(rowSel).backgroundImage : '',
            mdCbScheme: mdCb ? getComputedStyle(mdCb).colorScheme : '',
            mdCbAccent: mdCb ? getComputedStyle(mdCb).accentColor : '',
            primaryRgb: getComputedStyle(document.getElementById('selectAllBtn')).color,
          };
        });
        await closeViewer(page);
      }
      assert.equal(state.dark.docScheme, 'dark', '深色 color-scheme 异常：' + state.dark.docScheme);
      assert.equal(state.light.docScheme, 'light', '浅色 color-scheme 异常：' + state.light.docScheme);
      assert.equal(state.dark.metaScheme, 'dark', '深色 meta color-scheme 未同步：' + state.dark.metaScheme);
      assert.equal(state.light.metaScheme, 'light', '浅色 meta color-scheme 未同步：' + state.light.metaScheme);
      assert.equal(state.light.selAllApp, 'none', '复选框应走自定义 SVG 外观');
      assert.notEqual(state.light.selAllBg, state.dark.selAllBg, '深/浅复选框未切换外观');
      assert.ok(state.light.selAllBg.includes('%23ffffff'), '浅色未选复选框底色不是白色（仍发黑）：' + state.light.selAllBg);
      assert.equal(state.light.mdCbScheme, 'light', 'md-preview 复选框浅色 color-scheme 未跟随');
      assert.equal(state.light.mdCbAccent, state.light.primaryRgb, 'md-preview 复选框未设置 accent-color: var(--primary)');
    });
  } finally {
    try { await browser?.close(); } finally { await server.close(); }
  }
});

/* ── 卡 089：UI 收口第 2 卡 —— 列表与页面视觉升级（B112 + B113 + B114 + B115）──
 * 参照系 360×800；覆盖 A0 保护区与 088 地基 / A1 空态星图保留 / A2 结果态星图移入页眉与滚动 /
 * A3 点亮动效与 reduced-motion 与浅色隐藏 / A4 结果卡近不透明与暖琥珀限于页眉 /
 * A5 结果卡瘦身与 1px 高光与一屏 ≥4 卡 / A6 失败卡第三行区分 / A7 .scrim 遮罩与穿透 / A8 设置页四组。 */
test('卡 089 列表与页面视觉升级', async (t) => {
  const server = await startServer(ROOT);
  let browser;
  const rgbFromCss = (s) => {
    const str = String(s || '');
    const m = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i.exec(str);
    if (m) return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) };
    const srgb = /color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\)/i.exec(str);
    if (srgb) return { r: Number(srgb[1]) * 255, g: Number(srgb[2]) * 255, b: Number(srgb[3]) * 255, a: srgb[4] === undefined ? 1 : Number(srgb[4]) };
    return null;
  };
  const rectsIntersect = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  const setTheme = async (page, theme) => {
    await page.click('#tab-settings');
    await page.emulateMedia({ colorScheme: theme });
    await page.click(`[data-theme-set="${theme}"]`);
    await page.waitForTimeout(80);
    await page.click('#tab-convert');
    await page.waitForTimeout(80);
  };

  try {
    browser = await launchBrowser(await loadPlaywright());
    const page = await browser.newPage({ viewport: { width: 360, height: 800 }, reducedMotion: 'no-preference', colorScheme: 'dark' });
    await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded' });

    await t.test('089-A0 保护区与 088 地基不回退（含星图 token 归零负例）', async () => {
      const m = await page.evaluate(() => {
        const root = getComputedStyle(document.documentElement);
        const dz = document.getElementById('dropzone').getBoundingClientRect();
        const nav = document.querySelector('.navbar').getBoundingClientRect();
        return {
          lineOpacity: parseFloat(root.getPropertyValue('--line-opacity')),
          starOpacity: parseFloat(root.getPropertyValue('--star-opacity')),
          nodeSize: parseFloat(root.getPropertyValue('--node-size')),
          primary: root.getPropertyValue('--primary').trim().toLowerCase(),
          cardRadius: root.getPropertyValue('--card-radius').trim(),
          btnH: root.getPropertyValue('--btn-h').trim(),
          btnHSm: root.getPropertyValue('--btn-h-sm').trim(),
          dzBottomGap: window.innerHeight - dz.bottom,
          navH: nav.height,
        };
      });
      const checkA0 = (x) =>
        Math.abs(x.lineOpacity - 0.127) < 0.001 &&
        Math.abs(x.starOpacity - 0.53) < 0.001 &&
        Math.abs(x.nodeSize - 1.9) < 0.01 &&
        x.primary === '#b5caff' &&
        x.cardRadius === '16px' &&
        x.btnH === '48px' &&
        x.btnHSm === '40px' &&
        x.dzBottomGap >= x.navH &&
        x.dzBottomGap <= x.navH + 60;
      assert.equal(checkA0(m), true, '089-A0 保护区/地基回退：' + JSON.stringify(m));
      assert.equal(checkA0({ ...m, starOpacity: 0 }), false, '负例未红：--star-opacity: 0 未触发保护');
    });

    await t.test('089-A1 空态保留完整猎户座与环境星点（含空态压零负例）', async () => {
      const empty = await page.evaluate(() => {
        const bodyCs = getComputedStyle(document.body);
        const art = document.querySelector('.art');
        const artCs = getComputedStyle(art);
        const r = art.getBoundingClientRect();
        return {
          hasResults: document.body.classList.contains('has-results'),
          ambientOpacity: parseFloat(bodyCs.getPropertyValue('--ambient-opacity')),
          orionOpacity: parseFloat(bodyCs.getPropertyValue('--orion-opacity')),
          artParentTag: art.parentElement?.tagName,
          artPos: artCs.position,
          artW: Math.round(r.width),
          artH: Math.round(r.height),
        };
      });
      const checkEmpty = (x) =>
        !x.hasResults &&
        x.ambientOpacity >= 1 &&
        x.orionOpacity >= 1 &&
        x.artParentTag === 'BODY' &&
        x.artPos === 'fixed' &&
        x.artW >= 200 &&
        x.artH >= 260;
      assert.equal(checkEmpty(empty), true, '空态星图异常：' + JSON.stringify(empty));
      assert.equal(checkEmpty({ ...empty, ambientOpacity: 0 }), false, '负例未红：空态 ambient=0 未触发红');
    });

    await t.test('089-A2 结果态星位刻度盘：ambient/空态猎户座归零、单/多文件净空 ≥24px、无 .results-nebula、滚 200px 随页眉滚动', async () => {
      const oneFile = [{
        name: 'v13-sample-01.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('# Doc 1\n\nParagraph 1\n'),
      }];
      await page.setInputFiles('#fileInput', oneFile);
      await page.locator('#results .result-row').first().waitFor({ state: 'visible', timeout: 15000 });
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(100);

      const measureDial = () => page.evaluate(() => {
        const box = (el) => {
          const r = el.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
        };
        const bodyCs = getComputedStyle(document.body);
        const head = document.querySelector('.results-head');
        const stage = document.querySelector('.results-art-stage');
        const sextant = head?.querySelector('.sextant');
        const art = document.querySelector('.art');
        const firstCard = document.querySelector('#results .result-row');
        const sxCs = sextant ? getComputedStyle(sextant) : null;
        const stageCs = stage ? getComputedStyle(stage) : null;
        return {
          hasResults: document.body.classList.contains('has-results'),
          ambientOpacity: parseFloat(bodyCs.getPropertyValue('--ambient-opacity')),
          orionOpacity: parseFloat(bodyCs.getPropertyValue('--orion-opacity')),
          artParentTag: art?.parentElement?.tagName,
          hasNebula: Boolean(document.querySelector('.results-nebula')),
          hasSextant: Boolean(sextant),
          sextantViewBox: sextant?.getAttribute('viewBox') || '',
          sextantPos: sxCs?.position,
          stageOverflow: stageCs?.overflow,
          stageMask: stageCs?.maskImage || stageCs?.webkitMaskImage || 'none',
          headRect: box(head),
          sextantRect: sextant ? box(sextant) : null,
          firstCardRect: box(firstCard),
        };
      });

      const m1 = await measureDial();
      assert.equal(m1.hasResults, true, '未进入 has-results 态');
      assert.equal(m1.ambientOpacity, 0, '结果态 --ambient-opacity 未归零：' + m1.ambientOpacity);
      assert.equal(m1.orionOpacity, 0, '结果态空态猎户座 --orion-opacity 未归零：' + m1.orionOpacity);
      assert.equal(m1.artParentTag, 'BODY', '空态 .art 不应再迁入页眉：' + m1.artParentTag);
      assert.equal(m1.hasNebula, false, '旧 .results-nebula 未移除');
      assert.equal(m1.hasSextant, true, '页眉缺少 .sextant 星位刻度盘 SVG');
      assert.equal(m1.sextantViewBox, '0 0 140 100', '星位刻度盘 viewBox 异常：' + m1.sextantViewBox);
      assert.equal(m1.sextantPos, 'absolute', '星位刻度盘必须为 position:absolute：' + m1.sextantPos);
      assert.equal(m1.stageOverflow, 'hidden', '.results-art-stage 缺少 overflow:hidden');
      assert.equal(m1.stageMask, 'none', '.results-art-stage 应移除 mask-image：' + m1.stageMask);
      assert.ok(
        m1.sextantRect.top >= m1.headRect.top - 1 &&
        m1.sextantRect.bottom <= m1.headRect.bottom + 1 &&
        m1.sextantRect.left >= m1.headRect.left - 1 &&
        m1.sextantRect.right <= m1.headRect.right + 1,
        '星位刻度盘未整体落在页眉容器内：' + JSON.stringify({ sextant: m1.sextantRect, head: m1.headRect })
      );
      const clearance1 = m1.firstCardRect.top - m1.sextantRect.bottom;
      assert.ok(clearance1 >= 24, `单文件态刻度盘下界距首卡净空不足 24px：${clearance1.toFixed(1)}px`);
      assert.equal(rectsIntersect(m1.sextantRect, m1.firstCardRect), false, '星位刻度盘与首卡矩形相交');

      // 补喂至 12 个文件，验证多文件态净空 ≥24px 且滚 200px 相对位移 ≤1px
      const moreFiles = Array.from({ length: 11 }, (_, i) => ({
        name: `v13-sample-${String(i + 2).padStart(2, '0')}.txt`,
        mimeType: 'text/plain',
        buffer: Buffer.from(`# Doc ${i + 2}\n\nParagraph ${i + 2}\n`),
      }));
      await page.setInputFiles('#fileInput', moreFiles);
      await page.locator('#results .result-row').nth(11).waitFor({ state: 'visible', timeout: 15000 });
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(100);

      const m12 = await measureDial();
      const clearance12 = m12.firstCardRect.top - m12.sextantRect.bottom;
      assert.ok(clearance12 >= 24, `多文件态刻度盘下界距首卡净空不足 24px：${clearance12.toFixed(1)}px`);

      // 页面滚动 200 CSS px 前后，刻度盘相对页眉容器位移 ≤1px（随页眉滚动，不悬浮）
      const scrollCheck = await page.evaluate(() => {
        const rel = () => {
          const h = document.querySelector('.results-head').getBoundingClientRect();
          const s = document.querySelector('.sextant').getBoundingClientRect();
          return { headTop: h.top, dy: s.top - h.top, dx: s.left - h.left };
        };
        const r0 = rel();
        window.scrollTo(0, 200);
        const r1 = rel();
        window.scrollTo(0, 0);
        return { r0, r1, scrolled: r0.headTop - r1.headTop };
      });
      assert.ok(scrollCheck.scrolled >= 150, '页面未真正滚动：' + JSON.stringify(scrollCheck));
      assert.ok(
        Math.abs(scrollCheck.r1.dy - scrollCheck.r0.dy) <= 1 && Math.abs(scrollCheck.r1.dx - scrollCheck.r0.dx) <= 1,
        '滚动 200px 后刻度盘相对页眉发生偏移（仍悬浮）：' + JSON.stringify(scrollCheck)
      );
    });

    await t.test('089-A3 刻度盘三段点亮动效（0/260/760ms，仅 dashoffset+opacity）+ prefers-reduced-motion 降级 + 浅色隐藏', async () => {
      const tpl = fs.readFileSync(nodePath.join(ROOT, 'src', 'template.html'), 'utf8');
      const ignite = await page.evaluate(() => {
        const stage = document.querySelector('.results-art-stage');
        stage.classList.add('is-igniting');
        const pick = (sel) => {
          const cs = getComputedStyle(document.querySelector(sel));
          return {
            name: cs.animationName,
            durMs: Math.round(parseFloat(cs.animationDuration) * 1000),
            delayMs: Math.round(parseFloat(cs.animationDelay) * 1000),
            iter: cs.animationIterationCount,
          };
        };
        const out = {
          arc: pick('.sx-arc'),
          orion: pick('.sx-orion'),
          lock: pick('.sx-lock'),
        };
        stage.classList.remove('is-igniting');
        return out;
      });
      assert.equal(ignite.arc.name, 'sxDraw', '描弧动画名异常：' + JSON.stringify(ignite.arc));
      assert.equal(ignite.arc.delayMs, 0, '描弧起始延迟应为 0ms：' + JSON.stringify(ignite.arc));
      assert.equal(ignite.arc.iter, '1', '描弧不得循环');
      assert.equal(ignite.orion.name, 'sxFade', '星盘淡入动画名异常：' + JSON.stringify(ignite.orion));
      assert.equal(ignite.orion.delayMs, 260, '星盘淡入延迟应为 260ms：' + JSON.stringify(ignite.orion));
      assert.equal(ignite.orion.iter, '1', '星盘淡入不得循环');
      assert.equal(ignite.lock.name, 'sxFade', '锁定组亮起动画名异常：' + JSON.stringify(ignite.lock));
      assert.equal(ignite.lock.delayMs, 760, '锁定组延迟应为 760ms：' + JSON.stringify(ignite.lock));
      assert.equal(ignite.lock.iter, '1', '锁定组亮起不得循环');

      // prefers-reduced-motion: reduce 下三段动画全部归零
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const reduced = await page.evaluate(() => {
        const stage = document.querySelector('.results-art-stage');
        stage.classList.add('is-igniting');
        const pick = (sel) => {
          const cs = getComputedStyle(document.querySelector(sel));
          return { name: cs.animationName, dur: cs.animationDuration };
        };
        const out = { arc: pick('.sx-arc'), orion: pick('.sx-orion'), lock: pick('.sx-lock') };
        stage.classList.remove('is-igniting');
        return out;
      });
      for (const [k, v] of Object.entries(reduced)) {
        assert.ok(v.name === 'none' || v.dur === '0s', `reduced-motion 下 ${k} 动画未归零：` + JSON.stringify(v));
      }

      // 负例：删掉 .results-art-stage 的 prefers-reduced-motion 规则 ⇒ 检测必红
      const reducedBlockRe = /@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)\s*\{[^}]*\.results-art-stage[\s\S]*?\}\s*\}/;
      assert.match(tpl, reducedBlockRe, '源码缺少 .results-art-stage 的显式 prefers-reduced-motion 规则');
      assert.equal(reducedBlockRe.test(tpl.replace(reducedBlockRe, '')), false, '负例未红：删掉 media query 后仍匹配');
      await page.emulateMedia({ reducedMotion: 'no-preference' });

      // 浅色主题下该层不渲染（display: none）
      await setTheme(page, 'light');
      const lightStage = await page.evaluate(() => ({
        stageDisplay: getComputedStyle(document.querySelector('.results-art-stage')).display,
        sextantDisplay: getComputedStyle(document.querySelector('.sextant')).display,
        artDisplay: getComputedStyle(document.querySelector('.art')).display,
      }));
      assert.equal(lightStage.stageDisplay, 'none', '浅色下 .results-art-stage 仍在渲染：' + JSON.stringify(lightStage));
      assert.equal(lightStage.sextantDisplay, 'none', '浅色下 .sextant 仍在渲染：' + JSON.stringify(lightStage));
      assert.equal(lightStage.artDisplay, 'none', '浅色下 .art 仍在渲染：' + JSON.stringify(lightStage));
      await setTheme(page, 'dark');
    });

    await t.test('089-A4 结果卡近不透明（alpha ≥0.94）+ 无 backdrop-filter + 页眉下 20px 内暖光像素差分为 0', async () => {
      await page.waitForFunction(() => !document.querySelector('.tabpanel.leaving'));
      await page.evaluate(async () => {
        window.scrollTo(0, 0);
        await Promise.allSettled(document.getAnimations().map((a) => a.finished));
      });
      await page.waitForTimeout(100);
      const m = await page.evaluate(() => {
        const card = document.querySelector('#results .result-row');
        const head = document.querySelector('.results-head');
        const stage = document.querySelector('.results-art-stage');
        const sextant = document.querySelector('.sextant');
        const cardCs = getComputedStyle(card);
        const headR = head.getBoundingClientRect();
        const stageR = stage.getBoundingClientRect();
        const sxR = sextant.getBoundingClientRect();
        return {
          vw: window.innerWidth,
          cardBg: cardCs.backgroundColor,
          backdrop: cardCs.backdropFilter || 'none',
          stageOverflow: getComputedStyle(stage).overflow,
          stageBottomDiff: stageR.bottom - headR.bottom,
          headBottom: headR.bottom,
          sextantRect: { x: sxR.left, y: sxR.top, width: sxR.width, height: sxR.height },
          hasWarmHalo: Boolean(sextant.querySelector('circle[r="9"][fill="url(#sxWarm)"]')),
          lockLabel: sextant.querySelector('.sx-lock text')?.textContent?.trim() || '',
        };
      });
      const rgba = rgbFromCss(m.cardBg);
      assert.ok((rgba?.a ?? 0) >= 0.94, '深色结果卡 alpha 不足 0.94：' + m.cardBg);
      assert.equal(m.backdrop, 'none', '结果卡不得使用 backdrop-filter：' + m.backdrop);
      assert.equal(m.stageOverflow, 'hidden', '刻度盘舞台未用 overflow:hidden 裁在页眉区');
      assert.ok(m.stageBottomDiff <= 1, '刻度盘舞台越过页眉底边：' + m.stageBottomDiff);
      assert.equal(m.hasWarmHalo, true, '刻度盘缺少参宿四 R=9 暖径向光晕');
      assert.equal(m.lockLabel, 'α ORI', '刻度盘缺少 α ORI 标注：' + m.lockLabel);

      // 像素级核验：开关 .sextant 前后，页眉下 20px 带宽（刻度盘投影列及左右余量）像素差分为 0，而刻度盘区域内必有绘制差异
      const belowX = Math.max(0, Math.floor(m.sextantRect.x) - 40);
      const belowClip = { x: belowX, y: Math.ceil(m.headBottom), width: m.vw - belowX, height: 20 };
      const dialClip = {
        x: Math.max(0, Math.floor(m.sextantRect.x)),
        y: Math.max(0, Math.floor(m.sextantRect.y)),
        width: Math.ceil(m.sextantRect.width),
        height: Math.ceil(m.sextantRect.height),
      };
      const belowWith = await page.screenshot({ clip: belowClip, animations: 'disabled' });
      const dialWith = await page.screenshot({ clip: dialClip, animations: 'disabled' });
      await page.evaluate(() => { document.querySelector('.sextant').style.visibility = 'hidden'; });
      const belowWithout = await page.screenshot({ clip: belowClip, animations: 'disabled' });
      const dialWithout = await page.screenshot({ clip: dialClip, animations: 'disabled' });
      await page.evaluate(() => { document.querySelector('.sextant').style.visibility = ''; });
      assert.equal(Buffer.compare(belowWith, belowWithout), 0, '页眉分隔线以下 20px 内存在刻度盘/暖光像素泄漏');
      assert.notEqual(Buffer.compare(dialWith, dialWithout), 0, '负例未红：隐藏 .sextant 后刻度盘区域无像素变化');
    });

    await t.test('089-A5 结果卡瘦身：成功卡两行无冗余文案 + tabular-nums + ::before 1px 高光 + 360×800 ≥4 张完整卡', async () => {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(80);
      const m = await page.evaluate(() => {
        const appbar = document.querySelector('.appbar').getBoundingClientRect();
        const dz = document.getElementById('dropzone').getBoundingClientRect();
        const rows = [...document.querySelectorAll('#results .result-row:not(.failed)')];
        const first = rows[0];
        const meta = first.querySelector('.meta');
        const preview = first.querySelector('.row-preview');
        const beforeCs = getComputedStyle(first, '::before');
        const firstR = first.getBoundingClientRect();
        const metaR = meta.getBoundingClientRect();
        const prevR = preview.getBoundingClientRect();
        const fullVisible = rows.filter((el) => {
          const r = el.getBoundingClientRect();
          return r.top >= appbar.bottom && r.bottom <= dz.top;
        }).length;
        return {
          hasRedundantText: rows.some((el) => (el.textContent || '').includes('Markdown 已就绪')),
          previewText: (preview.textContent || '').trim(),
          previewHitH: Math.round(prevR.height),
          sameLineMetaPreview: Math.abs((metaR.top + metaR.bottom) / 2 - (prevR.top + prevR.bottom) / 2) <= 6,
          metaFvn: getComputedStyle(meta).fontVariantNumeric,
          beforeContent: beforeCs.content,
          beforeHeight: beforeCs.height,
          beforeBg: beforeCs.backgroundImage,
          cardRadius: getComputedStyle(first).borderRadius,
          cardH: +firstR.height.toFixed(1),
          fullVisible,
        };
      });
      assert.equal(m.hasRedundantText, false, '成功卡仍出现「Markdown 已就绪」冗余行');
      assert.ok(m.previewText.includes('预览'), '缺少右侧预览入口：' + m.previewText);
      assert.ok(m.previewHitH >= 44, '预览按钮触控热区不足 44px：' + m.previewHitH);
      assert.equal(m.sameLineMetaPreview, true, '元信息与右侧预览未收敛在同一第二行');
      assert.ok(/tabular-nums/.test(m.metaFvn), '元信息缺少 tabular-nums：' + m.metaFvn);
      assert.notEqual(m.beforeContent, 'none', '卡片缺少顶部 ::before 高光伪元素');
      assert.equal(m.beforeHeight, '1px', '顶部高光高度不是 1px：' + m.beforeHeight);
      assert.ok(/linear-gradient/i.test(m.beforeBg), '顶部高光未使用渐变：' + m.beforeBg);
      assert.equal(m.cardRadius, '16px', '高光破坏了卡片圆角：' + m.cardRadius);
      assert.ok(m.fullVisible >= 4, `360×800 下完整可见成功卡不足 4 张：实测 ${m.fullVisible}（卡高 ${m.cardH}px）`);
    });

    await t.test('089-A6 失败卡第三行暗红区分且无成功文案', async () => {
      await page.setInputFiles('#fileInput', {
        name: 'broken-089.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF-1.7\nbroken\n%%EOF\n', 'utf8'),
      });
      await page.waitForFunction(() => document.querySelectorAll('#results .result-row.failed').length >= 1, null, { timeout: 20000 });
      const cmp = await page.evaluate(() => {
        const okRow = document.querySelector('#results .result-row:not(.failed)');
        const badRow = document.querySelector('#results .result-row.failed');
        const okCs = getComputedStyle(okRow);
        const badCs = getComputedStyle(badRow);
        const errEl = badRow.querySelector('.row-error');
        const errCs = errEl ? getComputedStyle(errEl) : null;
        return {
          okBorder: okCs.borderTopColor,
          badBorder: badCs.borderTopColor,
          okBg: okCs.backgroundColor,
          badBg: badCs.backgroundColor,
          errVisible: Boolean(errEl && errEl.getBoundingClientRect().height > 0),
          errColor: errCs?.color || '',
          badText: badRow.textContent || '',
          badPreviewCount: badRow.querySelectorAll('.row-preview').length,
        };
      });
      assert.equal(cmp.errVisible, true, '失败卡未展开可见第三行错误说明');
      assert.notEqual(cmp.badBorder, cmp.okBorder, '失败卡缺少暗红描边区分：' + JSON.stringify(cmp));
      assert.notEqual(cmp.badBg, cmp.okBg, '失败卡底色与成功卡无区分：' + JSON.stringify(cmp));
      const errRgb = rgbFromCss(cmp.errColor);
      assert.ok(errRgb && errRgb.r > errRgb.g + 40 && errRgb.r > errRgb.b + 30, '失败卡错误字不是暗红/红系：' + cmp.errColor);
      assert.equal(cmp.badPreviewCount, 0, '失败卡不应出现预览按钮');
      assert.equal(/Markdown 已就绪|预览/.test(cmp.badText), false, '失败卡出现成功文案：' + cmp.badText);
    });

    await t.test('089-A7 .scrim 固定透明穿透（z<9、pointer-events:none、不压菜单、末卡高于 CTA、含负例）', async () => {
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(100);
      const m = await page.evaluate(() => {
        const scrim = document.querySelector('.scrim');
        const cs = scrim ? getComputedStyle(scrim) : null;
        const dz = document.getElementById('dropzone').getBoundingClientRect();
        const lastCard = [...document.querySelectorAll('#results .result-row')].at(-1);
        const lastR = lastCard.getBoundingClientRect();
        const dzZ = parseInt(getComputedStyle(document.getElementById('dropzone')).zIndex, 10);
        const navZ = parseInt(getComputedStyle(document.querySelector('.navbar')).zIndex, 10);
        return {
          exists: Boolean(scrim),
          pos: cs?.position,
          pe: cs?.pointerEvents,
          z: parseInt(cs?.zIndex, 10),
          dzZ,
          navZ,
          lastBottom: +lastR.bottom.toFixed(1),
          ctaTop: +dz.top.toFixed(1),
          intersects: lastR.bottom > dz.top,
        };
      });
      assert.equal(m.exists, true, '缺少 .scrim 元素');
      assert.equal(m.pos, 'fixed', '.scrim 必须是 position:fixed：' + m.pos);
      assert.equal(m.pe, 'none', '.scrim 必须是 pointer-events:none：' + m.pe);
      assert.ok(Number.isFinite(m.z) && m.z > 0 && m.z < m.dzZ && m.z < m.navZ, '.scrim z-index 越界：' + JSON.stringify(m));
      assert.equal(m.intersects, false, `滚到底部时末卡被 CTA 遮挡：lastBottom=${m.lastBottom} > ctaTop=${m.ctaTop}`);

      // 点击穿透 + 负例：正常态 hitTest 不命中 .scrim；去掉 pointer-events 后 hitTest 命中 .scrim（必红）
      const hitCheck = await page.evaluate(() => {
        const scrim = document.querySelector('.scrim');
        const sr = scrim.getBoundingClientRect();
        const x = Math.round(sr.left + sr.width / 2);
        const y = Math.round(sr.top + 8);
        const normalHit = document.elementFromPoint(x, y);
        scrim.style.pointerEvents = 'auto';
        const negHit = document.elementFromPoint(x, y);
        scrim.style.pointerEvents = '';
        return { normalIsScrim: normalHit === scrim, negIsScrim: negHit === scrim };
      });
      assert.equal(hitCheck.normalIsScrim, false, '.scrim 拦截了点击穿透');
      assert.equal(hitCheck.negIsScrim, true, '负例未红：去掉 pointer-events 后未命中 .scrim');
    });

    await t.test('089-A8 设置页五组（外观/语言/处理/历史/反馈与关于）：入口零丢失、保存位置同源、热区 ≥44px、深浅几何差 ≤1px', async () => {
      const readSettings = async (theme) => {
        await setTheme(page, theme);
        await page.click('#tab-settings');
        await page.waitForTimeout(100);
        return page.evaluate(() => {
          const panel = document.getElementById('panel-settings');
          const titles = [...panel.querySelectorAll('.sect-title')].map((el) => el.textContent.trim());
          const rows = [...panel.querySelectorAll('.row')];
          const rowHeights = rows.map((el) => +el.getBoundingClientRect().height.toFixed(1));
          const listRects = [...panel.querySelectorAll('.list')].map((el) => {
            const r = el.getBoundingClientRect();
            return { h: +r.height.toFixed(1), w: +r.width.toFixed(1) };
          });
          return {
            titles,
            rowCount: rows.length,
            minRowH: Math.min(...rowHeights),
            rowHeights,
            listRects,
            hasSeg: Boolean(panel.querySelector('.seg [data-theme-set]')),
            languages: [...panel.querySelectorAll('[data-language]')].map(b => b.textContent),
            hasKeep: Boolean(document.getElementById('keepHistorySwitch')),
            hasClear: Boolean(document.getElementById('clearHistoryBtn')),
            hasExport: Boolean(document.getElementById('exportLog')),
            hasIssues: Boolean(panel.querySelector('a[href$="/issues"]')),
            hasRepo: Boolean(panel.querySelector('a[href="https://github.com/sakuraqqq/doc2md"]')),
            hasLicense: Boolean(panel.querySelector('a[href$="licenses.md"]')),
            versionText: (document.getElementById('versionText')?.textContent || '').trim(),
            saveLocText: (document.getElementById('saveLocationVal')?.textContent || '').trim(),
          };
        });
      };
      const dark = await readSettings('dark');
      const light = await readSettings('light');
      assert.deepEqual(dark.titles, ['外观', '语言', '处理', '历史', '反馈与关于'], '设置页分组标题不符：' + JSON.stringify(dark.titles));
      for (const settings of [dark, light]) assert.deepEqual(settings.languages, ['跟随系统', '简体中文', 'English']);
      assert.equal(dark.hasSeg && dark.hasKeep && dark.hasClear && dark.hasExport && dark.hasIssues && dark.hasRepo && dark.hasLicense, true, '设置页入口缺失：' + JSON.stringify(dark));
      assert.ok(/v0\.\d+\.\d+/.test(dark.versionText), '版本行缺失：' + dark.versionText);
      assert.ok(dark.saveLocText.includes('WenZhuanMD'), '处理组缺少与 DOWNLOAD_SUBDIR 同源的保存位置：' + dark.saveLocText);
      assert.ok(dark.minRowH >= 44 && light.minRowH >= 44, `设置行热区不足 44px：dark=${dark.minRowH} light=${light.minRowH}`);
      assert.equal(dark.rowHeights.length, light.rowHeights.length, '深浅设置行数不等');
      for (let i = 0; i < dark.rowHeights.length; i++) {
        assert.ok(Math.abs(dark.rowHeights[i] - light.rowHeights[i]) <= 1, `第 ${i + 1} 行深浅高度差 >1px：dark=${dark.rowHeights[i]} light=${light.rowHeights[i]}`);
      }
      for (let i = 0; i < dark.listRects.length; i++) {
        assert.ok(Math.abs(dark.listRects[i].h - light.listRects[i].h) <= 1, `第 ${i + 1} 组深浅高度差 >1px：${JSON.stringify({ dark: dark.listRects[i], light: light.listRects[i] })}`);
      }
    });
  } finally {
    try { await browser?.close(); } finally { await server.close(); }
  }
});

/* ── 卡 090：UI 收口第 3 卡 —— 原生交互壳（Bottom Sheet 操作表 + Tab 胶囊边界 B118）──
 * 参照系 360×800；覆盖 A0 保护区 / A1 Sheet 形态与 z-index 负例 / A2 四路关闭与 BACK_LAYERS /
 * A3 分组与 44×44 热区 / A4 菜单项零丢失（含文件卡不新增菜单）/ A5 B118 胶囊边界与负例 / A6 焦点与键盘。 */
test('卡 090 原生交互壳：Bottom Sheet 与 Tab 胶囊边界', async (t) => {
  const server = await startServer(ROOT);
  let browser;
  const setTheme = async (page, theme) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.evaluate((th) => {
      const btn = document.querySelector(`[data-theme-set="${th}"]`);
      if (btn) btn.click();
    }, theme);
    await page.waitForTimeout(60);
  };
  const dispatchTouch = async (page, selector, type, x, y, identifier = 1) => {
    await page.evaluate(({ sel, evType, cx, cy, id }) => {
      const el = document.querySelector(sel);
      if (!el) throw new Error('missing element: ' + sel);
      const touch = new Touch({ identifier: id, target: el, clientX: cx, clientY: cy, pageX: cx, pageY: cy });
      const active = evType === 'touchend' || evType === 'touchcancel' ? [] : [touch];
      const ev = new TouchEvent(evType, {
        bubbles: true, cancelable: true,
        touches: active, targetTouches: active, changedTouches: [touch],
      });
      el.dispatchEvent(ev);
    }, { sel: selector, evType: type, cx: x, cy: y, id: identifier });
  };
  const readMarkerMetrics = (page) =>
    page.evaluate(() => {
      const nav = document.querySelector('.navbar');
      const marker = document.getElementById('navMarker');
      const nb = nav.getBoundingClientRect();
      const ncs = getComputedStyle(nav);
      const bL = parseFloat(ncs.borderLeftWidth) || 0;
      const bR = parseFloat(ncs.borderRightWidth) || 0;
      const mb = marker.getBoundingClientRect();
      const mcs = getComputedStyle(marker);
      const tf = mcs.transform;
      let scaleX = 1;
      let scaleY = 1;
      const m = /^matrix\(([^)]+)\)$/.exec(tf);
      if (m) {
        const parts = m[1].split(',').map(Number);
        scaleX = parts[0];
        scaleY = parts[3];
      }
      return {
        innerLeft: +(nb.left + bL).toFixed(2),
        innerRight: +(nb.right - bR).toFixed(2),
        mLeft: +mb.left.toFixed(2),
        mRight: +mb.right.toFixed(2),
        mWidth: +mb.width.toFixed(2),
        origin: mcs.transformOrigin,
        scaleX: +scaleX.toFixed(3),
        scaleY: +scaleY.toFixed(3),
        settling: marker.classList.contains('settling'),
        dragging: marker.classList.contains('dragging'),
      };
    });
  const isMarkerInsideNav = (m) => m.mLeft >= m.innerLeft + 1 && m.mRight <= m.innerRight - 1;

  try {
    browser = await launchBrowser(await loadPlaywright());
    const page = await browser.newPage({ viewport: { width: 360, height: 800 }, hasTouch: true, colorScheme: 'dark' });
    await page.addInitScript(() => {
      window.__clip090 = '';
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async (text) => { window.__clip090 = text; } },
      });
    });
    await page.goto(server.base + '/index.html');

    const ensureResults = async () => {
      if ((await page.locator('#results .result-row').count()) >= 2) return;
      await page.setInputFiles('#fileInput', [
        { name: 'sheet-a.txt', mimeType: 'text/plain', buffer: Buffer.from('# Sheet A\n\nhello') },
        { name: 'sheet-b.txt', mimeType: 'text/plain', buffer: Buffer.from('# Sheet B\n\nworld') },
      ]);
      await page.waitForFunction(() => document.querySelectorAll('#results .result-row').length >= 2, null, { timeout: 10000 });
    };

    await t.test('090-A0 保护区与 087/088/089 地基不回退（星图/token/sextant）', async () => {
      const emptyState = await page.evaluate(() => {
        const rs = getComputedStyle(document.documentElement);
        const dz = document.getElementById('dropzone').getBoundingClientRect();
        const sheet = document.getElementById('actionSheet');
        return {
          lineOpacity: rs.getPropertyValue('--line-opacity').trim(),
          starOpacity: rs.getPropertyValue('--star-opacity').trim(),
          nodeSize: rs.getPropertyValue('--node-size').trim(),
          primary: rs.getPropertyValue('--primary').trim().toLowerCase(),
          cardRadius: rs.getPropertyValue('--card-radius').trim(),
          btnH: rs.getPropertyValue('--btn-h').trim(),
          btnHSm: rs.getPropertyValue('--btn-h-sm').trim(),
          dzTop: dz.top,
          sheetExists: Boolean(sheet),
          sheetHidden: sheet ? sheet.hidden : null,
          sextantExists: Boolean(document.querySelector('.sextant')),
        };
      });
      await ensureResults();
      assert.equal(emptyState.lineOpacity, '.127');
      assert.equal(emptyState.starOpacity, '.53');
      assert.equal(emptyState.nodeSize, '1.9px');
      assert.equal(emptyState.primary, '#b5caff');
      assert.equal(emptyState.cardRadius, '16px');
      assert.equal(emptyState.btnH, '48px');
      assert.equal(emptyState.btnHSm, '40px');
      assert.ok(emptyState.dzTop > 400, '#dropzone 脱离拇指区：top=' + emptyState.dzTop);
      assert.equal(emptyState.sheetExists, true, '缺少全局单例 #actionSheet');
      assert.equal(emptyState.sheetHidden, true, '#actionSheet 初始应隐藏');
      assert.equal(emptyState.sextantExists, true, '缺少 .sextant 星位刻度盘');
      const resOr = await page.evaluate(() => getComputedStyle(document.body).getPropertyValue('--orion-opacity').trim());
      assert.equal(Number(resOr), 0, '结果态 --orion-opacity 应保持 0：' + resOr);
    });

    await t.test('090-A1 Sheet 形态：fixed/贴底/z=70/顶圆角/拖拽条/遮罩可点/ARIA/清除 transform + z=60 负例', async () => {
      await ensureResults();
      await page.locator('#results .result-row .row-menu-btn').first().click();
      await page.waitForFunction(
        () => document.getElementById('actionSheet')?.classList.contains('settled'),
        null,
        { timeout: 1000 }
      ).catch(() => {});
      const m = await page.evaluate(() => {
        const sheet = document.getElementById('actionSheet');
        if (!sheet) return { missing: true };
        const backdrop = sheet.querySelector('.sheet-backdrop');
        const panel = sheet.querySelector('.sheet-panel');
        const handle = sheet.querySelector('.sheet-handle');
        const dlg = document.getElementById('clearDialog');
        const scs = getComputedStyle(sheet);
        const pcs = getComputedStyle(panel);
        const bcs = getComputedStyle(backdrop);
        const sr = sheet.getBoundingClientRect();
        const pr = panel.getBoundingClientRect();
        const br = backdrop.getBoundingClientRect();
        const hr = handle ? handle.getBoundingClientRect() : null;
        const fixedDesc = [...panel.querySelectorAll('*')].filter((el) => getComputedStyle(el).position === 'fixed').length;
        return {
          cls: sheet.className,
          parentIsBody: sheet.parentElement === document.body,
          role: sheet.getAttribute('role'),
          ariaModal: sheet.getAttribute('aria-modal'),
          pos: scs.position,
          z: parseInt(scs.zIndex, 10),
          dlgZ: parseInt(getComputedStyle(dlg).zIndex, 10),
          sheetBottom: +sr.bottom.toFixed(1),
          panelBottom: +pr.bottom.toFixed(1),
          innerH: window.innerHeight,
          tl: pcs.borderTopLeftRadius,
          tr: pcs.borderTopRightRadius,
          bl: pcs.borderBottomLeftRadius,
          br: pcs.borderBottomRightRadius,
          panelTransform: pcs.transform,
          fixedDesc,
          handleW: hr ? +hr.width.toFixed(1) : 0,
          handleH: hr ? +hr.height.toFixed(1) : 0,
          backdropW: +br.width.toFixed(1),
          backdropH: +br.height.toFixed(1),
          backdropPe: bcs.pointerEvents,
          backdropHit: document.elementFromPoint(180, 120) === backdrop,
        };
      });
      const validateSheetZ = (z, dlgZ) => Number.isFinite(z) && z === dlgZ && z <= 70;
      assert.equal(Boolean(m.missing), false, '缺少 #actionSheet');
      assert.equal(m.parentIsBody, true, '#actionSheet 必须挂在 body 直接子级');
      assert.equal(m.role, 'dialog', '缺少 role="dialog"');
      assert.equal(m.ariaModal, 'true', '缺少 aria-modal="true"');
      assert.equal(m.pos, 'fixed', '.sheet 必须为 position:fixed');
      assert.equal(validateSheetZ(m.z, m.dlgZ), true, `Sheet z-index 应与 .dialog 同层(=70)：z=${m.z} dlgZ=${m.dlgZ}`);
      assert.equal(validateSheetZ(60, m.dlgZ), false, '负例未红：z=60 低于 .dialog 未被拦住');
      assert.equal(validateSheetZ(80, m.dlgZ), false, '负例未红：z=80 高于 70 未被拦住');
      assert.ok(Math.abs(m.sheetBottom - m.innerH) <= 1 && Math.abs(m.panelBottom - m.innerH) <= 1, 'Sheet 未贴底：' + JSON.stringify(m));
      assert.equal(m.tl, '16px', 'Sheet 顶左圆角应为 16px：' + m.tl);
      assert.equal(m.tr, '16px', 'Sheet 顶右圆角应为 16px：' + m.tr);
      assert.equal(m.bl, '0px', 'Sheet 底左应贴底无圆角');
      assert.equal(m.br, '0px', 'Sheet 底右应贴底无圆角');
      assert.equal(m.panelTransform, 'none', '滑入完成后应主动清除 transform 防包含块残留：' + m.panelTransform);
      assert.equal(m.fixedDesc, 0, '.sheet-panel 内不得含 position:fixed 后代');
      assert.ok(m.handleW >= 24 && m.handleH >= 3, '拖拽条不可见：' + JSON.stringify(m));
      assert.ok(m.backdropW >= 360 && m.backdropH >= 800, '遮罩未覆盖全屏：' + JSON.stringify(m));
      assert.notEqual(m.backdropPe, 'none', '遮罩必须可点关闭');
      assert.equal(m.backdropHit, true, '遮罩顶区 hitTest 未命中 .sheet-backdrop');
    });

    await t.test('090-A2 四路关闭（遮罩 / 下滑 / Android 返回键 / 选中任一项）与 BACK_LAYERS 叠放', async () => {
      await ensureResults();
      if (await page.locator('#actionSheet').isVisible()) await page.keyboard.press('Escape');
      const firstBtn = page.locator('#results .result-row .row-menu-btn').first();

      // ① 点遮罩关闭
      await firstBtn.click();
      await page.waitForTimeout(60);
      assert.equal(await page.locator('#actionSheet').isVisible(), true, '点三点菜单后 #actionSheet 未显示');
      await page.mouse.click(180, 120);
      assert.equal(await page.locator('#actionSheet').isVisible(), false, '点遮罩未关闭 Sheet');

      // ② 下滑：小幅度不关（弹回），超阈值关闭
      await firstBtn.click();
      await page.waitForTimeout(300);
      await dispatchTouch(page, '#actionSheet .sheet-panel', 'touchstart', 180, 600);
      await dispatchTouch(page, '#actionSheet .sheet-panel', 'touchmove', 180, 622);
      await dispatchTouch(page, '#actionSheet .sheet-panel', 'touchend', 180, 622);
      assert.equal(await page.locator('#actionSheet').isVisible(), true, '轻微下滑(<阈值)不应误关 Sheet');
      await dispatchTouch(page, '#actionSheet .sheet-panel', 'touchstart', 180, 560);
      await dispatchTouch(page, '#actionSheet .sheet-panel', 'touchmove', 180, 680);
      await dispatchTouch(page, '#actionSheet .sheet-panel', 'touchend', 180, 680);
      assert.equal(await page.locator('#actionSheet').isVisible(), false, '下滑超阈值未关闭 Sheet');

      // ③ Android 返回键：一次 back() 只关 sheet，留在转换结果态
      await firstBtn.click();
      await page.waitForTimeout(60);
      const ret = await page.evaluate(() => window.__doc2md.back());
      assert.equal(ret, 'handled', 'back() 未消费 Sheet 层');
      assert.equal(await page.locator('#actionSheet').isVisible(), false, 'back() 未关闭 Sheet');
      assert.equal(await page.locator('[role=tab][aria-selected=true]').getAttribute('id'), 'tab-convert', '一次返回误退出了转换页');
      assert.equal(await page.locator('#results .result-row').count(), 2, '返回后结果列表丢失');

      // ④ 选中任一项执行并自动关闭
      await firstBtn.click();
      await page.waitForTimeout(60);
      await page.locator('#actionSheet .sheet-list button', { hasText: '复制 Markdown' }).click();
      assert.equal(await page.locator('#actionSheet').isVisible(), false, '选中菜单项后未自动关闭 Sheet');
      await page.waitForFunction(() => String(window.__clip090 || '').includes('Sheet A'), null, { timeout: 5000 });
    });

    await t.test('090-A3 分组分隔、危险色移除、44×44 热区与深/浅面板实色', async () => {
      for (const [theme, wantBg, wantDanger] of [
        ['dark', 'rgb(22, 29, 42)', 'rgb(240, 138, 144)'],
        ['light', 'rgb(255, 255, 255)', 'rgb(166, 38, 50)'],
      ]) {
        await setTheme(page, theme);
        await page.locator('#results .result-row .row-menu-btn').first().click();
        await page.waitForTimeout(80);
        const m = await page.evaluate(() => {
          const panel = document.querySelector('#actionSheet .sheet-panel');
          const list = document.getElementById('actionSheetList');
          if (!panel || !list) return { missing: true };
          const kids = [...list.children];
          const buttons = [...list.querySelectorAll('button')];
          const removeIdx = kids.findIndex((el) => el.tagName === 'BUTTON' && el.textContent.trim() === '移除');
          const prevEl = removeIdx > 0 ? kids[removeIdx - 1] : null;
          const removeBtn = buttons.find((b) => b.textContent.trim() === '移除');
          const normalBtn = buttons.find((b) => b.textContent.trim() !== '移除');
          return {
            bg: getComputedStyle(panel).backgroundColor,
            prevIsSep: Boolean(prevEl && prevEl.getAttribute('role') === 'separator'),
            removeColor: removeBtn ? getComputedStyle(removeBtn).color : '',
            normalColor: normalBtn ? getComputedStyle(normalBtn).color : '',
            minH: Math.min(...buttons.map((b) => b.getBoundingClientRect().height)),
            minW: Math.min(...buttons.map((b) => b.getBoundingClientRect().width)),
          };
        });
        assert.equal(Boolean(m.missing), false, '缺少 #actionSheet 面板或列表');
        assert.equal(m.bg, wantBg, `${theme} Sheet 面板底色不符：${m.bg}`);
        assert.equal(m.prevIsSep, true, `${theme} 「移除」前缺少 role="separator" 独立分组`);
        assert.equal(m.removeColor, wantDanger, `${theme} 「移除」未使用 --danger-ink：${m.removeColor}`);
        assert.notEqual(m.removeColor, m.normalColor, `${theme} 「移除」与普通项同色`);
        assert.ok(m.minH >= 44 && m.minW >= 44, `${theme} Sheet 项热区不足 44×44：minW=${m.minW} minH=${m.minH}`);
        await page.keyboard.press('Escape');
      }
      await setTheme(page, 'dark');
    });

    await t.test('090-A4 菜单项零丢失（Web/Android/带图/失败）且文件卡不新增三点菜单', async () => {
      const readSheetLabels = async (rowLocator) => {
        await rowLocator.locator('.row-menu-btn').click();
        assert.equal(await page.locator('#actionSheet').isVisible(), true, '#actionSheet 未打开');
        const labels = (await page.locator('#actionSheet .sheet-list button').allTextContents()).map((s) => s.trim());
        await page.keyboard.press('Escape');
        return labels;
      };
      // Web 无资产成功行
      assert.deepEqual(
        await readSheetLabels(page.locator('#results .result-row').first()),
        ['查看 Markdown', '复制 Markdown', '下载 .md', '移除'],
        'Web 成功行菜单项与现有 add() 清单不符'
      );
      // 带图 docx 成功行 + 失败行
      const imgDocx = nodePath.join(ROOT, 'tests', 'data', 'sample-images.docx');
      await page.setInputFiles('#fileInput', [
        { name: 'sample-images.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: fs.readFileSync(imgDocx) },
        { name: 'broken-090.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nbroken\n%%EOF\n') },
      ]);
      await page.waitForFunction(() => document.querySelectorAll('#results .result-row').length === 4, null, { timeout: 20000 });
      assert.deepEqual(
        await readSheetLabels(page.locator('#results .result-row', { hasText: 'sample-images.docx' })),
        ['查看 Markdown', '复制 Markdown', '下载 .md + 图片（zip）', '下载 .md（图片内嵌）', '移除'],
        '带图成功行菜单项不符'
      );
      assert.deepEqual(
        await readSheetLabels(page.locator('#results .result-row.failed').first()),
        ['查看错误', '复制错误', '移除'],
        '失败行菜单项不符'
      );
      // Android 运行时：追加「分享 .md」「用其他 App 打开」
      await page.evaluate(() => {
        window.__prevCap090 = window.Capacitor;
        window.Capacitor = { getPlatform: () => 'android', Plugins: {} };
      });
      assert.deepEqual(
        await readSheetLabels(page.locator('#results .result-row', { hasText: 'sheet-a.txt' })),
        ['查看 Markdown', '复制 Markdown', '下载 .md', '分享 .md', '用其他 App 打开', '移除'],
        'Android 成功行菜单项不符'
      );
      await page.evaluate(() => { window.Capacitor = window.__prevCap090; });

      // 确认文件页 .file-row 不新增 .row-menu-btn
      await page.evaluate(async () => {
        const h = window.__doc2md.history;
        h.__reset();
        h.__setBackend('memory', { json: '' });
        await h.load();
        await h.append({ name: 'file-card-090.md', uri: 'content://090/1', bytes: 16, kind: 'md', createdAt: Date.now() });
        await h.refresh();
      });
      await page.click('#tab-files');
      await page.waitForTimeout(80);
      assert.equal(await page.locator('#filesList .file-row .row-menu-btn').count(), 0, '不应为 .file-row 新增三点菜单');
      await page.click('#tab-convert');
      await page.waitForTimeout(80);
    });

    await t.test('090-A5 B118 Tab 胶囊边界：首末外拉果冻 + 钳制 + 松手无二次越界 + reduced-motion + 负例', async () => {
      // 横滑切 Tab 仅在原生壳启用（卡 071）：新建原生壳模拟页测试真实 touch 手势
      const swipePage = await browser.newPage({ viewport: { width: 360, height: 800 }, hasTouch: true, colorScheme: 'dark' });
      try {
        await swipePage.addInitScript(() => {
          window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: {} };
        });
        await swipePage.goto(server.base + '/index.html');

        // ① 首端（转换 Tab）向右外拉：撞左边、origin=left center、scaleX≤0.9 & scaleY≥1.03、松手 ≤320ms 归位且全程不越界
        await swipePage.click('#tab-convert');
        await swipePage.waitForTimeout(320);
        await dispatchTouch(swipePage, '#content', 'touchstart', 60, 300);
        await dispatchTouch(swipePage, '#content', 'touchmove', 240, 300);
        const leftDrag = await readMarkerMetrics(swipePage);
        assert.equal(isMarkerInsideNav(leftDrag), true, '首端外拉胶囊越界：' + JSON.stringify(leftDrag));
        assert.ok(leftDrag.origin.startsWith('0px '), '首端撞边 transform-origin 不是 left center：' + leftDrag.origin);
        assert.ok(leftDrag.scaleX <= 0.9 && leftDrag.scaleY >= 1.03, '首端果冻挤压未达标：' + JSON.stringify(leftDrag));
        await dispatchTouch(swipePage, '#content', 'touchend', 240, 300);
        for (let tMs = 0; tMs < 320; tMs += 40) {
          const snap = await readMarkerMetrics(swipePage);
          assert.equal(isMarkerInsideNav(snap), true, `首端松手 ${tMs}ms 二次越界：` + JSON.stringify(snap));
          await swipePage.waitForTimeout(40);
        }
        const leftSettled = await readMarkerMetrics(swipePage);
        assert.equal(leftSettled.scaleX, 1, '首端松手未归位 scaleX：' + JSON.stringify(leftSettled));
        assert.equal(leftSettled.scaleY, 1, '首端松手未归位 scaleY：' + JSON.stringify(leftSettled));
        assert.equal(leftSettled.settling, false, '松手归位后未摘掉 .settling');

        // ② 末端（设置 Tab）向左外拉：撞右边、origin=right center、scaleX≤0.9 & scaleY≥1.03、松手无二次越界
        await swipePage.click('#tab-settings');
        await swipePage.waitForTimeout(320);
        await dispatchTouch(swipePage, '#content', 'touchstart', 300, 300);
        await dispatchTouch(swipePage, '#content', 'touchmove', 120, 300);
        const rightDrag = await readMarkerMetrics(swipePage);
        assert.equal(isMarkerInsideNav(rightDrag), true, '末端外拉胶囊越界：' + JSON.stringify(rightDrag));
        const originX = parseFloat(rightDrag.origin);
        assert.ok(originX > 60, '末端撞边 transform-origin 不是 right center：' + rightDrag.origin);
        assert.ok(rightDrag.scaleX <= 0.9 && rightDrag.scaleY >= 1.03, '末端果冻挤压未达标：' + JSON.stringify(rightDrag));
        await dispatchTouch(swipePage, '#content', 'touchend', 120, 300);
        for (let tMs = 0; tMs < 320; tMs += 40) {
          const snap = await readMarkerMetrics(swipePage);
          assert.equal(isMarkerInsideNav(snap), true, `末端松手 ${tMs}ms 二次越界：` + JSON.stringify(snap));
          await swipePage.waitForTimeout(40);
        }
        const rightSettled = await readMarkerMetrics(swipePage);
        assert.equal(rightSettled.scaleX, 1, '末端松手未归位 scaleX：' + JSON.stringify(rightSettled));
        assert.equal(rightSettled.settling, false, '末端松手归位后未摘掉 .settling');

        // ③ 跨 Tab 正常滑向首/末大位移（文件 → 转换，dx=+240）：拖到位 + 松手均不越界
        await swipePage.click('#tab-files');
        await swipePage.waitForTimeout(320);
        await dispatchTouch(swipePage, '#content', 'touchstart', 50, 300);
        await dispatchTouch(swipePage, '#content', 'touchmove', 290, 300);
        const crossDrag = await readMarkerMetrics(swipePage);
        assert.equal(isMarkerInsideNav(crossDrag), true, '文件→转换大位移拖动越界：' + JSON.stringify(crossDrag));
        await dispatchTouch(swipePage, '#content', 'touchend', 290, 300);
        for (let tMs = 0; tMs < 320; tMs += 40) {
          const snap = await readMarkerMetrics(swipePage);
          assert.equal(isMarkerInsideNav(snap), true, `文件→转换松手 ${tMs}ms 二次越界：` + JSON.stringify(snap));
          await swipePage.waitForTimeout(40);
        }
      } finally {
        await swipePage.close();
      }

      // ④ prefers-reduced-motion: reduce 下首末两端均无缩放形变且不越界
      const rmPage = await browser.newPage({ viewport: { width: 360, height: 800 }, hasTouch: true, reducedMotion: 'reduce' });
      try {
        await rmPage.addInitScript(() => {
          window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: {} };
        });
        await rmPage.goto(server.base + '/index.html');
        await dispatchTouch(rmPage, '#content', 'touchstart', 60, 300);
        await dispatchTouch(rmPage, '#content', 'touchmove', 240, 300);
        const rmLeft = await readMarkerMetrics(rmPage);
        assert.equal(isMarkerInsideNav(rmLeft), true, 'reduced-motion 首端越界：' + JSON.stringify(rmLeft));
        assert.equal(rmLeft.scaleX, 1, 'reduced-motion 下仍施加了 scaleX：' + rmLeft.scaleX);
        assert.equal(rmLeft.scaleY, 1, 'reduced-motion 下仍施加了 scaleY：' + rmLeft.scaleY);
        await dispatchTouch(rmPage, '#content', 'touchend', 240, 300);

        await rmPage.click('#tab-settings');
        await dispatchTouch(rmPage, '#content', 'touchstart', 300, 300);
        await dispatchTouch(rmPage, '#content', 'touchmove', 120, 300);
        const rmRight = await readMarkerMetrics(rmPage);
        assert.equal(isMarkerInsideNav(rmRight), true, 'reduced-motion 末端越界：' + JSON.stringify(rmRight));
        assert.equal(rmRight.scaleX, 1, 'reduced-motion 末端仍施加了 scaleX：' + rmRight.scaleX);
        assert.equal(rmRight.scaleY, 1, 'reduced-motion 末端仍施加了 scaleY：' + rmRight.scaleY);
        await dispatchTouch(rmPage, '#content', 'touchend', 120, 300);
      } finally {
        await rmPage.close();
      }

      // ⑤ 负例：去掉钳制后首末两端各测一次必红
      assert.equal(isMarkerInsideNav({ innerLeft: 21, innerRight: 339, mLeft: 5, mRight: 110 }), false, '负例未红：首端越界未被拦住');
      assert.equal(isMarkerInsideNav({ innerLeft: 21, innerRight: 339, mLeft: 250, mRight: 355 }), false, '负例未红：末端越界未被拦住');
    });

    await t.test('090-A6 焦点与键盘：开表进首项 / Esc 与 back 归还触发按钮且 preventScroll', async () => {
      await page.click('#tab-convert');
      await page.waitForTimeout(80);
      const trigger = page.locator('#results .result-row .row-menu-btn').first();
      await trigger.click();
      await page.waitForTimeout(60);
      const focusedFirst = await page.evaluate(() => {
        const firstBtn = document.querySelector('#actionSheet .sheet-list button');
        return document.activeElement === firstBtn;
      });
      assert.equal(focusedFirst, true, '打开 Sheet 时焦点未进入首个可点项');

      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#actionSheet').isVisible(), false, 'Esc 未关闭 Sheet');
      const restoredEsc = await trigger.evaluate((el) => document.activeElement === el);
      assert.equal(restoredEsc, true, 'Esc 关闭后焦点未归还触发按钮');

      await trigger.click();
      await page.waitForTimeout(60);
      await page.evaluate(() => window.__doc2md.back());
      const restoredBack = await trigger.evaluate((el) => document.activeElement === el);
      assert.equal(restoredBack, true, 'back() 关闭后焦点未归还触发按钮');
    });
  } finally {
    try { await browser?.close(); } finally { await server.close(); }
  }
});

/* ── 卡 091：UI 收口第 4 卡 —— WebView 去浏览器味 + 图标终校（B117 + B120）──
 * 参照系 360×800；覆盖 A0 保护区 / A1 非正文不可选字 + 白名单 + 负例 / A2 overscroll-behavior /
 * A3 按压态与弹层过渡统一 + reduced-motion 无缩放 + css-guard 负例 / A4 B120 Lucide settings 几何与许可。 */
test('卡 091 WebView 去浏览器味与图标终校', async (t) => {
  const server = await startServer(ROOT);
  let browser;
  try {
    browser = await launchBrowser(await loadPlaywright());
    const page = await browser.newPage({ viewport: { width: 360, height: 800 }, hasTouch: true, colorScheme: 'dark' });
    await page.goto(server.base + '/index.html');

    const ensureResults = async () => {
      if ((await page.locator('#results .result-row').count()) >= 1) return;
      await page.setInputFiles('#fileInput', [
        { name: 'polish-a.txt', mimeType: 'text/plain', buffer: Buffer.from('# Polish A\n\nselectable reader text') },
      ]);
      await page.waitForFunction(() => document.querySelectorAll('#results .result-row').length >= 1, null, { timeout: 10000 });
    };

    await t.test('091-A0 保护区与 087/088/089/090 地基不回退', async () => {
      const base = await page.evaluate(() => {
        const rs = getComputedStyle(document.documentElement);
        const dz = document.getElementById('dropzone').getBoundingClientRect();
        const sheet = document.getElementById('actionSheet');
        return {
          lineOpacity: rs.getPropertyValue('--line-opacity').trim(),
          starOpacity: rs.getPropertyValue('--star-opacity').trim(),
          nodeSize: rs.getPropertyValue('--node-size').trim(),
          primary: rs.getPropertyValue('--primary').trim().toLowerCase(),
          cardRadius: rs.getPropertyValue('--card-radius').trim(),
          btnH: rs.getPropertyValue('--btn-h').trim(),
          btnHSm: rs.getPropertyValue('--btn-h-sm').trim(),
          dzTop: dz.top,
          sextantExists: Boolean(document.querySelector('.sextant')),
          sheetZ: sheet ? parseInt(getComputedStyle(sheet).zIndex, 10) : NaN,
        };
      });
      assert.equal(base.lineOpacity, '.127');
      assert.equal(base.starOpacity, '.53');
      assert.equal(base.nodeSize, '1.9px');
      assert.equal(base.primary, '#b5caff');
      assert.equal(base.cardRadius, '16px');
      assert.equal(base.btnH, '48px');
      assert.equal(base.btnHSm, '40px');
      assert.ok(base.dzTop > 400, '#dropzone 脱离拇指区：top=' + base.dzTop);
      assert.equal(base.sextantExists, true, '缺少 .sextant');
      assert.equal(base.sheetZ, 70, '#actionSheet z-index 应保持 70：' + base.sheetZ);

      await ensureResults();
      const resOr = await page.evaluate(() => getComputedStyle(document.body).getPropertyValue('--orion-opacity').trim());
      assert.equal(Number(resOr), 0, '结果态 --orion-opacity 应保持 0');
      await page.locator('#results .result-row .row-menu-btn').first().click();
      await page.waitForTimeout(60);
      const backRet = await page.evaluate(() => window.__doc2md.back());
      assert.equal(backRet, 'handled', 'BACK_LAYERS 未消费 #actionSheet');
      assert.equal(await page.locator('#actionSheet').isVisible(), false, '一次 back() 未关闭 #actionSheet');
    });

    await t.test('091-A1 非正文不可选字 + 阅读器正文/源码区/输入框白名单 + 负例', async () => {
      await ensureResults();
      const shellSel = await page.evaluate(() => {
        const readUS = (sel) => {
          const el = document.querySelector(sel);
          return el ? getComputedStyle(el).userSelect : 'MISSING';
        };
        return {
          appbar: readUS('.appbar'),
          navbar: readUS('.navbar'),
          btn: readUS('.btn'),
          row: readUS('#panel-settings .row'),
          sheet: readUS('#actionSheet'),
          dialogBox: readUS('#clearDialog .dialog-box'),
          searchInput: readUS('#searchPageInput'),
          errorPre: readUS('#resultErrorText'),
        };
      });
      for (const [k, v] of Object.entries({
        appbar: shellSel.appbar,
        navbar: shellSel.navbar,
        btn: shellSel.btn,
        row: shellSel.row,
        sheet: shellSel.sheet,
        dialogBox: shellSel.dialogBox,
      })) {
        assert.equal(v, 'none', `UI 壳 ${k} 的 user-select 应为 none，实测：${v}`);
      }
      assert.equal(shellSel.searchInput, 'text', '搜索输入框 user-select 应为 text：' + shellSel.searchInput);
      assert.equal(shellSel.errorPre, 'text', '错误弹窗 pre user-select 应为 text：' + shellSel.errorPre);

      // 打开阅读器，分别核验预览正文与原文源码区
      await page.locator('#results .result-row .row-preview').first().click();
      await page.waitForSelector('#mdViewer .md-preview');
      const previewUS = await page.evaluate(() => getComputedStyle(document.querySelector('#mdViewer .md-preview')).userSelect);
      assert.equal(previewUS, 'text', '阅读器正文 .md-preview user-select 应为 text：' + previewUS);
      await page.click('#mdViewerRaw');
      await page.waitForSelector('#mdViewer .md-viewer-raw');
      const rawUS = await page.evaluate(() => getComputedStyle(document.querySelector('#mdViewer .md-viewer-raw')).userSelect);
      assert.equal(rawUS, 'text', '原文源码区 .md-viewer-raw user-select 应为 text：' + rawUS);
      await page.click('#mdViewerClose');

      // 负例：把 * { user-select: none } 一把梭 ⇒ 必红
      const validateSelectPolicy = (m) =>
        m.ui === 'none' && m.preview === 'text' && m.raw === 'text' && m.input === 'text';
      assert.equal(validateSelectPolicy({ ui: 'none', preview: 'text', raw: 'text', input: 'text' }), true);
      assert.equal(validateSelectPolicy({ ui: 'none', preview: 'none', raw: 'none', input: 'none' }), false, '负例未红：* { user-select: none } 一把梭未被拦住');
      const tpl = fs.readFileSync(nodePath.join(ROOT, 'src', 'template.html'), 'utf8');
      assert.equal(/\*\s*\{[^}]*user-select\s*:\s*none/i.test(tpl), false, '禁止在 * 通配选择器里一把梭写 user-select: none');
    });

    await t.test('091-A2 页面不露白底：html, body overscroll-behavior === contain', async () => {
      const ov = await page.evaluate(() => ({
        html: getComputedStyle(document.documentElement).overscrollBehavior,
        body: getComputedStyle(document.body).overscrollBehavior,
      }));
      assert.equal(ov.html, 'contain', 'html overscroll-behavior 应为 contain：' + ov.html);
      assert.equal(ov.body, 'contain', 'body overscroll-behavior 应为 contain：' + ov.body);
    });

    await t.test('091-A3 按压态与弹层过渡统一 + reduced-motion 无缩放形变 + css-guard 负例', async () => {
      // 主按钮与列表行按压过渡时长 ≤120ms，且弹层过渡统一 var(--ease-standard)
      const easeStd = 'cubic-bezier(0.2, 0.7, 0.2, 1)';
      const timings = await page.evaluate(() => {
        const ms = (s) => {
          const vals = String(s || '').split(',').map((v) => v.trim());
          return Math.max(0, ...vals.map((v) => (v.endsWith('ms') ? parseFloat(v) : v.endsWith('s') ? parseFloat(v) * 1000 : 0)));
        };
        const pickBtn = document.getElementById('pickBtn');
        const btn = document.querySelector('.btn');
        const rowLink = document.querySelector('#panel-settings .row-link');
        const sheetPanel = document.querySelector('#actionSheet .sheet-panel');
        const sheetBackdrop = document.querySelector('#actionSheet .sheet-backdrop');
        const clearDialog = document.getElementById('clearDialog');
        const mdViewer = document.getElementById('mdViewer');
        return {
          pickDur: ms(getComputedStyle(pickBtn).transitionDuration),
          btnDur: ms(getComputedStyle(btn).transitionDuration),
          rowDur: ms(getComputedStyle(rowLink).transitionDuration),
          sheetPanelEase: getComputedStyle(sheetPanel).transitionTimingFunction,
          sheetBackdropEase: getComputedStyle(sheetBackdrop).transitionTimingFunction,
          dialogEase: getComputedStyle(clearDialog).animationTimingFunction,
          viewerEase: getComputedStyle(mdViewer).animationTimingFunction,
        };
      });
      assert.ok(timings.pickDur > 0 && timings.pickDur <= 120, '#pickBtn 按压过渡时长应 ≤120ms：' + timings.pickDur);
      assert.ok(timings.btnDur > 0 && timings.btnDur <= 120, '.btn 按压过渡时长应 ≤120ms：' + timings.btnDur);
      assert.ok(timings.rowDur > 0 && timings.rowDur <= 120, '.row-link 按压过渡时长应 ≤120ms：' + timings.rowDur);
      assert.equal(timings.sheetPanelEase, easeStd, '.sheet-panel 过渡曲线应为 var(--ease-standard)：' + timings.sheetPanelEase);
      assert.equal(timings.sheetBackdropEase, easeStd, '.sheet-backdrop 过渡曲线应为 var(--ease-standard)：' + timings.sheetBackdropEase);
      assert.equal(timings.dialogEase, easeStd, '.dialog 过渡曲线应为 var(--ease-standard)：' + timings.dialogEase);
      assert.equal(timings.viewerEase, easeStd, '.md-viewer 过渡曲线应为 var(--ease-standard)：' + timings.viewerEase);

      // 真按下 #pickBtn：正常模式有 scale(.98) 微反馈
      const pickBox = await page.locator('#pickBtn').boundingBox();
      await page.mouse.move(pickBox.x + pickBox.width / 2, pickBox.y + pickBox.height / 2);
      await page.mouse.down();
      const activeTf = await page.evaluate(() => getComputedStyle(document.getElementById('pickBtn')).transform);
      await page.mouse.up();
      assert.notEqual(activeTf, 'none', '正常模式下按压 #pickBtn 未触发缩放微反馈');

      // prefers-reduced-motion: reduce 下按压无缩放形变
      const rmPage = await browser.newPage({ viewport: { width: 360, height: 800 }, hasTouch: true, reducedMotion: 'reduce' });
      try {
        await rmPage.goto(server.base + '/index.html');
        const rmBox = await rmPage.locator('#pickBtn').boundingBox();
        await rmPage.mouse.move(rmBox.x + rmBox.width / 2, rmBox.y + rmBox.height / 2);
        await rmPage.mouse.down();
        const rmTf = await rmPage.evaluate(() => getComputedStyle(document.getElementById('pickBtn')).transform);
        await rmPage.mouse.up();
        assert.equal(rmTf, 'none', 'reduced-motion 下按压仍产生缩放形变：' + rmTf);
      } finally {
        await rmPage.close();
      }

      // 负例：@keyframes 含 transform ⇒ css-guard C1 必红（按花括号配平切出每个 @keyframes 块，防跨块误匹配）
      const hasKeyframeTransform = (cssText) => {
        const clean = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
        const re = /@keyframes\s+[\w-]+\s*\{/gi;
        let m;
        while ((m = re.exec(clean))) {
          let depth = 1;
          let i = m.index + m[0].length;
          while (i < clean.length && depth > 0) {
            if (clean[i] === '{') depth += 1;
            else if (clean[i] === '}') depth -= 1;
            i += 1;
          }
          if (/\btransform\s*:/i.test(clean.slice(m.index + m[0].length, i - 1))) return true;
        }
        return false;
      };
      assert.equal(hasKeyframeTransform('@keyframes badPress { to { transform: scale(.98); } }'), true, '负例未红：@keyframes transform 未被检出');
      const tpl = fs.readFileSync(nodePath.join(ROOT, 'src', 'template.html'), 'utf8');
      const styleBlock = tpl.slice(tpl.indexOf('<style>') + 7, tpl.indexOf('</style>'));
      assert.equal(hasKeyframeTransform(styleBlock), false, 'template.html 不得引入含 transform 的 @keyframes');
    });

    await t.test('091-A4 B120 设置 Tab 齿轮（Lucide settings）几何不越界 + 负例 + 44px 热区 + ISC 许可', async () => {
      const geo = await page.evaluate(() => {
        const navItem = document.getElementById('tab-settings');
        const svg = navItem.querySelector('.nav-pill svg');
        const path = svg.querySelector('path');
        const svgRect = svg.getBoundingClientRect();
        const itemRect = navItem.getBoundingClientRect();
        const cs = getComputedStyle(svg);
        const sw = parseFloat(cs.strokeWidth) || 0;
        const vb = svg.getAttribute('viewBox');
        const bb = path.getBBox();
        const half = sw / 2;
        const fits = (b, h) => b.x - h >= 0 && b.y - h >= 0 && b.x + b.width + h <= 24 && b.y + b.height + h <= 24;

        // 负例：旧齿轮路径（4c62764）在 24 viewBox + 1.7 stroke-width 下越界
        const ns = 'http://www.w3.org/2000/svg';
        const negSvg = document.createElementNS(ns, 'svg');
        negSvg.setAttribute('viewBox', '0 0 24 24');
        negSvg.style.position = 'fixed';
        negSvg.style.opacity = '0';
        const negPath = document.createElementNS(ns, 'path');
        negPath.setAttribute('d', 'M10.6 3.1a1.2 1.2 0 0 1 1.2 1v1.2a1.4 1.4 0 0 0 .9 1.3l.6.2a1.4 1.4 0 0 0 1.5-.4l.8-.9a1.2 1.2 0 0 1 1.7 0l1.2 1.2a1.2 1.2 0 0 1 0 1.7l-.9.8a1.4 1.4 0 0 0-.4 1.5l.2.6a1.4 1.4 0 0 0 1.3.9h1.2a1.2 1.2 0 0 1 1.2 1.2v1.6a1.2 1.2 0 0 1-1.2 1.2h-1.2a1.4 1.4 0 0 0-1.3.9l-.2.6a1.4 1.4 0 0 0 .4 1.5l.9.8a1.2 1.2 0 0 1 0 1.7l-1.2 1.2a1.2 1.2 0 0 1-1.7 0l-.8-.9a1.4 1.4 0 0 0-1.5-.4l-.6.2a1.4 1.4 0 0 0-.9 1.3v1.2a1.2 1.2 0 0 1-1.2 1.2h-1.6a1.2 1.2 0 0 1-1.2-1.2v-1.2a1.4 1.4 0 0 0-.9-1.3l-.6-.2a1.4 1.4 0 0 0-1.5.4l-.8.9a1.2 1.2 0 0 1-1.7 0L2.7 18.6a1.2 1.2 0 0 1 0-1.7l.9-.8a1.4 1.4 0 0 0 .4-1.5l-.2-.6a1.4 1.4 0 0 0-1.3-.9H1.3A1.2 1.2 0 0 1 .1 11.9v-1.6a1.2 1.2 0 0 1 1.2-1.2h1.2a1.4 1.4 0 0 0 1.3-.9l.2-.6a1.4 1.4 0 0 0-.4-1.5l-.9-.8a1.2 1.2 0 0 1 0-1.7l1.2-1.2a1.2 1.2 0 0 1 1.7 0l.8.9a1.4 1.4 0 0 0 1.5.4l.6-.2a1.4 1.4 0 0 0 .9-1.3V4.1a1.2 1.2 0 0 1 1.2-1.2z');
        negSvg.appendChild(negPath);
        document.body.appendChild(negSvg);
        const negBb = negPath.getBBox();
        negSvg.remove();

        return {
          vb,
          svgW: +svgRect.width.toFixed(1),
          svgH: +svgRect.height.toFixed(1),
          itemH: +itemRect.height.toFixed(1),
          sw: +sw.toFixed(2),
          bb: { x: +bb.x.toFixed(2), y: +bb.y.toFixed(2), w: +bb.width.toFixed(2), h: +bb.height.toFixed(2) },
          fitsCurrent: fits(bb, half),
          fitsOld: fits(negBb, half),
        };
      });
      assert.equal(geo.vb, '0 0 24 24', '设置图标 viewBox 应为 0 0 24 24');
      assert.ok(Math.abs(geo.svgW - 21) <= 0.5 && Math.abs(geo.svgH - 21) <= 0.5, `设置图标渲染尺寸应为 21×21：${geo.svgW}×${geo.svgH}`);
      assert.equal(geo.sw, 1.7, '设置图标 stroke-width 应为 1.7：' + geo.sw);
      assert.ok(geo.itemH >= 44, '.navitem 44px 热区被破坏：' + geo.itemH);
      assert.equal(geo.fitsCurrent, true, '设置齿轮 path bbox + stroke/2 超出 viewBox：' + JSON.stringify(geo.bb));
      assert.equal(geo.fitsOld, false, '负例未红：旧齿轮路径越界未被检出');

      const noticesPath = nodePath.join(ROOT, 'THIRD-PARTY-NOTICES.md');
      assert.equal(fs.existsSync(noticesPath), true, '缺少 THIRD-PARTY-NOTICES.md');
      const notices = fs.readFileSync(noticesPath, 'utf8');
      assert.ok(/Lucide/i.test(notices) && /\bISC\b/.test(notices) && /settings/i.test(notices), 'THIRD-PARTY-NOTICES.md 须登记 Lucide / ISC / settings');
    });
  } finally {
    try { await browser?.close(); } finally { await server.close(); }
  }
});

/* ── 卡 093：触觉反馈（B121 · performHapticFeedback(KEYBOARD_TAP) · 四类关键节点 + 设置页开关）──
 * 覆盖 A3-应用（开关默认态 aria-checked=true、44px 热区、关闭后 JS 侧不调用 haptic）、
 * A4（插件缺失或 haptic 抛错/缺 performed 时静默不阻断）、A6b（批量保存 / 全选防连震，单次操作 ≤1 次）。 */
test('卡 093 触觉反馈（设置页开关、关闭不调用、插件缺失静默与防连震）', async (t) => {
  const server = await startServer(ROOT);
  let browser;
  try {
    browser = await launchBrowser(await loadPlaywright());
    const page = await browser.newPage({ viewport: { width: 360, height: 800 }, hasTouch: true, colorScheme: 'dark' });
    await page.goto(server.base + '/index.html');

    await t.test('093-A3 设置页触觉反馈开关默认开、role=switch、44px 热区且深浅主题可见', async () => {
      await page.click('#tab-settings');
      await page.waitForTimeout(80);
      const readSwitch = async (theme) => {
        await page.evaluate((th) => { document.documentElement.dataset.theme = th; }, theme);
        return page.evaluate(() => {
          const sw = document.getElementById('hapticSwitch');
          if (!sw) return { exists: false };
          const r = sw.getBoundingClientRect();
          const sect = sw.closest('.sect');
          const title = sect?.querySelector('.sect-title')?.textContent?.trim() || '';
          const cs = getComputedStyle(sw);
          return {
            exists: true,
            tag: sw.tagName,
            role: sw.getAttribute('role'),
            checked: sw.getAttribute('aria-checked'),
            h: +r.height.toFixed(1),
            w: +r.width.toFixed(1),
            visible: cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0,
            sectTitle: title,
          };
        });
      };
      const dark = await readSwitch('dark');
      const light = await readSwitch('light');
      assert.equal(dark.exists, true, '设置页缺少 #hapticSwitch');
      assert.equal(dark.tag, 'BUTTON', '#hapticSwitch 应为 button.switch');
      assert.equal(dark.role, 'switch', '#hapticSwitch 缺 role="switch"');
      assert.equal(dark.checked, 'true', '#hapticSwitch 默认 aria-checked 应为 "true"');
      assert.equal(dark.sectTitle, '处理', '#hapticSwitch 应位于设置页「处理」组');
      assert.ok(dark.h >= 44 && light.h >= 44, `#hapticSwitch 热区不足 44px：dark=${dark.h} light=${light.h}`);
      assert.equal(dark.visible && light.visible, true, '#hapticSwitch 在深/浅主题下均应可见');

      await page.click('#hapticSwitch');
      assert.equal(await page.getAttribute('#hapticSwitch', 'aria-checked'), 'false', '点击开关后应切换为 false');
      await page.reload();
      await page.click('#tab-settings');
      assert.equal(await page.getAttribute('#hapticSwitch', 'aria-checked'), 'false', '关闭状态刷新后未持久化');
      await page.click('#hapticSwitch');
      assert.equal(await page.getAttribute('#hapticSwitch', 'aria-checked'), 'true', '再次点击应恢复为 true');
    });

    await t.test('093-A3/A6b 关掉开关不调用 haptic；开启后四类节点触发且批量保存/全选防连震', async () => {
      const p = await browser.newPage({ viewport: { width: 360, height: 800 }, hasTouch: true, colorScheme: 'dark' });
      try {
        await p.addInitScript(() => {
          window.__hapticCalls = 0;
          window.Capacitor = {
            getPlatform: () => 'android',
            Plugins: {
              Doc2mdNative: {
                haptic: async () => {
                  window.__hapticCalls += 1;
                  return { performed: true };
                },
                saveText: async (opts) => ({
                  uri: 'content://mock/doc2md/' + encodeURIComponent(opts.filename),
                  bytes: (opts.text || '').length,
                  filename: opts.filename,
                }),
              },
            },
          };
        });
        await p.goto(server.base + '/index.html');
        const count = () => p.evaluate(() => window.__hapticCalls);
        const resetCount = () => p.evaluate(() => { window.__hapticCalls = 0; });

        // 1) 关掉开关 ⇒ 任何操作均不得调用 haptic
        await p.click('#tab-settings');
        await p.click('#hapticSwitch');
        assert.equal(await p.getAttribute('#hapticSwitch', 'aria-checked'), 'false');
        await p.click('#tab-convert');
        await resetCount();
        await p.setInputFiles('#fileInput', [
          { name: 'h1.txt', mimeType: 'text/plain', buffer: Buffer.from('one') },
          { name: 'h2.txt', mimeType: 'text/plain', buffer: Buffer.from('two') },
          { name: 'h3.txt', mimeType: 'text/plain', buffer: Buffer.from('three') },
        ]);
        await p.waitForFunction(() => document.querySelectorAll('#results .result-row').length >= 3, null, { timeout: 10000 });
        await p.click('#selectAllBtn');
        await p.evaluate(() => window.__doc2md.__saveAllArtifacts([
          { text: 'a', fileName: 'a.txt' },
          { text: 'b', fileName: 'b.txt' },
          { text: 'c', fileName: 'c.txt' },
        ]));
        assert.equal(await count(), 0, '开关关闭时 JS 侧不应调用 Doc2mdNative.haptic');

        // 2) 退出选择态（恢复 .navbar），重开开关 ⇒ 批量转换 2 件 = 1 次、全选 5 行 = 1 次、批量保存 3 件 = 1 次、移除 1 卡 = 1 次
        await p.click('#batchClose');
        await p.click('#tab-settings');
        await p.click('#hapticSwitch');
        assert.equal(await p.getAttribute('#hapticSwitch', 'aria-checked'), 'true');
        await p.click('#tab-convert');

        await resetCount();
        await p.setInputFiles('#fileInput', [
          { name: 'h4.txt', mimeType: 'text/plain', buffer: Buffer.from('four') },
          { name: 'h5.txt', mimeType: 'text/plain', buffer: Buffer.from('five') },
        ]);
        await p.waitForFunction(() => document.querySelectorAll('#results .result-row').length >= 5, null, { timeout: 10000 });
        assert.equal(await count(), 1, '一次批量转换结束应只触发 1 次 haptic');

        await resetCount();
        await p.click('#selectAllBtn');
        assert.equal(await count(), 1, '全选 5 行应只触发 1 次 haptic（A6b 防连震）');

        await resetCount();
        await p.evaluate(() => window.__doc2md.__saveAllArtifacts([
          { text: 'a', fileName: 'a.txt' },
          { text: 'b', fileName: 'b.txt' },
          { text: 'c', fileName: 'c.txt' },
        ]));
        assert.equal(await count(), 1, '3 文件批量保存应只触发 1 次 haptic（A6b 防连震）');

        await resetCount();
        await p.locator('#results .result-row .row-menu-btn').first().click();
        await p.locator('#actionSheetList .sheet-danger').click();
        assert.equal(await count(), 1, '危险移除结果卡应触发 1 次 haptic');
      } finally {
        await p.close();
      }
    });

    await t.test('093-A4 插件缺失或 haptic 抛错/缺 performed 时静默不阻断主流程', async () => {
      const p = await browser.newPage({ viewport: { width: 360, height: 800 }, hasTouch: true, colorScheme: 'dark' });
      const pageErrors = [];
      const consoleErrors = [];
      p.on('pageerror', (e) => pageErrors.push(String(e)));
      p.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
      try {
        await p.addInitScript(() => {
          window.Capacitor = {
            getPlatform: () => 'android',
            Plugins: {
              Doc2mdNative: {
                // 故意缺少 haptic 方法
                saveText: async (opts) => ({
                  uri: 'content://mock/doc2md/' + encodeURIComponent(opts.filename),
                  bytes: (opts.text || '').length,
                  filename: opts.filename,
                }),
              },
            },
          };
        });
        await p.goto(server.base + '/index.html');
        await p.setInputFiles('#fileInput', [
          { name: 'safe.txt', mimeType: 'text/plain', buffer: Buffer.from('hello haptic') },
        ]);
        await p.waitForFunction(() => document.querySelectorAll('#results .result-row').length === 1, null, { timeout: 10000 });
        const saved1 = await p.evaluate(() => window.__doc2md.__saveTextArtifact('hello', 'safe.txt'));
        assert.equal(saved1, 'native', '插件缺少 haptic 时单件保存应照常成功');

        // 注入会抛错的 haptic 与缺少 performed 字段的 haptic
        await p.evaluate(() => {
          window.Capacitor.Plugins.Doc2mdNative.haptic = async () => { throw new Error('haptic boom'); };
        });
        const saved2 = await p.evaluate(() => window.__doc2md.__saveTextArtifact('hello2', 'safe2.txt'));
        assert.equal(saved2, 'native', 'haptic 抛错时单件保存应照常成功');

        await p.evaluate(() => {
          window.Capacitor.Plugins.Doc2mdNative.haptic = async () => ({});
        });
        await p.locator('#results .result-row .row-select').first().click();
        await p.waitForTimeout(50);

        const toastErr = await p.evaluate(() => {
          const el = document.getElementById('toast');
          return el && el.style.display !== 'none' && /失败|错误|boom/i.test(el.textContent || '');
        });
        assert.equal(toastErr, false, 'haptic 异常不应触发错误 toast');
        assert.deepEqual(pageErrors, [], 'haptic 缺失/抛错不应产生未捕获异常：' + JSON.stringify(pageErrors));
        assert.deepEqual(consoleErrors, [], 'haptic 缺失/抛错不应产生 console.error：' + JSON.stringify(consoleErrors));
      } finally {
        await p.close();
      }
    });
  } finally {
    try { await browser?.close(); } finally { await server.close(); }
  }
});

/* ── 卡 094：触屏质感三修 + 字号/字体适配（B122 + B123）──
 * 参照系 360×800 与 320×640；覆盖 A1（11 条 :hover 全进 @media (hover: hover) and (pointer: fine)，
 * 合写 3 条全部拆开 + 负例）、A2（touch-action: manipulation + 双击 .md-preview 不缩放 + CDP 双指可用 + 负例）、
 * A3（.scrim 在 CTA 顶边 −12px 处像素差 ≤ 2/255 + --cta-bg-dark 实底 + 089-A7 兼容）、
 * A4（α ORI ≥9px 保留文字 + .results-count 去 --mono 保 tabular-nums）、
 * A5/A6（1.0×/1.5×/2.0× 三档与宽字体下 7 探针 clipX/clipY=false + 负例）、A7（320 CSS px 无横滚）。 */
test('卡 094 触屏质感三修与字号/字体适配', async (t) => {
  const server = await startServer(ROOT);
  let browser;

  const parseHoverGuard = (cssText) => {
    const clean = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
    const out = { inside: [], outside: [], topSelectors: [] };
    const walk = (text, inHoverMedia) => {
      let i = 0;
      while (i < text.length) {
        const open = text.indexOf('{', i);
        if (open < 0) break;
        const header = text.slice(i, open).trim();
        let depth = 1;
        let j = open + 1;
        while (j < text.length && depth > 0) {
          if (text[j] === '{') depth += 1;
          else if (text[j] === '}') depth -= 1;
          j += 1;
        }
        const body = text.slice(open + 1, j - 1);
        if (/^@media\b/i.test(header)) {
          const isGuard = /\(\s*hover\s*:\s*hover\s*\)/.test(header) && /\(\s*pointer\s*:\s*fine\s*\)/.test(header);
          walk(body, inHoverMedia || isGuard);
        } else if (/^@supports\b/i.test(header)) {
          walk(body, inHoverMedia);
        } else if (!/^@(keyframes|font-face)\b/i.test(header)) {
          for (const sel of header.split(',').map((s) => s.trim()).filter(Boolean)) {
            if (!inHoverMedia) out.topSelectors.push(sel);
            if (/:hover\b/.test(sel)) {
              if (inHoverMedia) out.inside.push(sel);
              else out.outside.push(sel);
            }
          }
        }
        i = j;
      }
    };
    walk(clean, false);
    return out;
  };

  const maxRgbDiff = async (page, pngA, pngB) => {
    const b64A = pngA.toString('base64');
    const b64B = pngB.toString('base64');
    return page.evaluate(async ([a, b]) => {
      const decode = async (s) => {
        const bin = atob(s);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
        const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        const cv = new OffscreenCanvas(bmp.width, bmp.height);
        const ctx = cv.getContext('2d');
        ctx.drawImage(bmp, 0, 0);
        return ctx.getImageData(0, 0, bmp.width, bmp.height).data;
      };
      const da = await decode(a);
      const db = await decode(b);
      let maxD = 0;
      for (let i = 0; i < da.length; i += 4) {
        for (let c = 0; c < 3; c += 1) {
          const d = Math.abs(da[i + c] - db[i + c]);
          if (d > maxD) maxD = d;
        }
      }
      return maxD;
    }, [b64A, b64B]);
  };

  try {
    browser = await launchBrowser(await loadPlaywright());
    const page = await browser.newPage({ viewport: { width: 360, height: 800 }, hasTouch: true, colorScheme: 'dark' });
    await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded' });

    const ensureMultiResults = async (p) => {
      if ((await p.locator('#results .result-row').count()) >= 10) return;
      const files = Array.from({ length: 10 }, (_, idx) => ({
        name: `touch-scale-doc-${String(idx + 1).padStart(2, '0')}.txt`,
        mimeType: 'text/plain',
        buffer: Buffer.from(`# Doc ${idx + 1}\n\nParagraph text for double-tap and reflow test ${idx + 1}.\n` + (idx === 0 ? 'x'.repeat(120000) : '')),
      }));
      await p.setInputFiles('#fileInput', files);
      await p.locator('#results .result-row').nth(9).waitFor({ state: 'visible', timeout: 15000 });
    };

    await t.test('094-A1 11 条 :hover 全进 @media (hover: hover) and (pointer: fine)，合写 3 条拆出块外 + 负例', async () => {
      const tpl = fs.readFileSync(nodePath.join(ROOT, 'src', 'template.html'), 'utf8');
      const style = tpl.slice(tpl.indexOf('<style>') + 7, tpl.indexOf('</style>'));
      const res = parseHoverGuard(style);
      assert.equal(res.inside.length, 11, `媒体查询内 :hover 应为 11 条，实测 ${res.inside.length}：${JSON.stringify(res.inside)}`);
      assert.equal(res.outside.length, 0, `媒体查询外仍存在裸 :hover：${JSON.stringify(res.outside)}`);
      assert.ok(res.topSelectors.includes('#dropzone.over'), '拖放态 #dropzone.over 未独立留在块外');
      assert.ok(res.topSelectors.includes('.sheet-list button:focus-visible'), '深色 .sheet-list button:focus-visible 未独立留在块外');
      assert.ok(res.topSelectors.includes('[data-theme="light"] .sheet-list button:focus-visible'), '浅色 .sheet-list button:focus-visible 未独立留在块外');

      // 负例：把任一条 :hover 移出媒体查询 ⇒ 断言必红
      const bad = parseHoverGuard(style + '\n.btn:hover { border-color: red; }\n');
      assert.ok(bad.outside.length > 0, '负例未红：移出媒体查询的 :hover 未被检出');
    });

    await t.test('094-A2 双击 .md-preview 不缩放 + 保留双指缩放 + touch-action: manipulation + viewport 负例', async () => {
      const checkViewportAllowsZoom = (content) => {
        const s = String(content || '').toLowerCase();
        if (/user-scalable\s*=\s*(no|0)\b/.test(s)) return false;
        const m = /maximum-scale\s*=\s*([0-9.]+)/.exec(s);
        if (m && parseFloat(m[1]) <= 1) return false;
        return true;
      };
      const vpContent = await page.evaluate(() => document.querySelector('meta[name="viewport"]')?.getAttribute('content') || '');
      assert.equal(checkViewportAllowsZoom(vpContent), true, 'viewport 禁止了缩放：' + vpContent);
      assert.equal(checkViewportAllowsZoom('width=device-width, initial-scale=1.0, user-scalable=no'), false, '负例未红：user-scalable=no 未被拦截');
      assert.equal(checkViewportAllowsZoom('width=device-width, initial-scale=1.0, maximum-scale=1'), false, '负例未红：maximum-scale=1 未被拦截');

      await ensureMultiResults(page);
      await page.locator('#results .result-row .row-preview').first().click();
      await page.waitForSelector('#mdViewer .md-preview');
      try {
        const ta = await page.evaluate(() => {
          const read = (sel) => {
            const el = document.querySelector(sel);
            return el ? getComputedStyle(el).touchAction : 'MISSING';
          };
          return {
            content: read('.content'),
            tabpanel: read('.tabpanel'),
            preview: read('#mdViewer .md-preview'),
            pickBtn: read('#pickBtn'),
            navitem: read('.navitem'),
            sheetHandle: read('.sheet-handle-bar'),
          };
        });
        for (const k of ['content', 'tabpanel', 'preview', 'pickBtn', 'navitem']) {
          assert.equal(ta[k], 'manipulation', `${k} touch-action 应为 manipulation，实测 ${ta[k]}`);
        }
        assert.equal(ta.sheetHandle, 'none', '.sheet-handle-bar 应保持 touch-action: none：' + ta.sheetHandle);

        // 双击 .md-preview 后 visualViewport.scale === 1
        const box = await page.locator('#mdViewer .md-preview').boundingBox();
        await page.mouse.dblclick(box.x + box.width / 2, box.y + Math.min(40, box.height / 2));
        await page.waitForTimeout(150);
        const scaleAfterDbl = await page.evaluate(() => window.visualViewport ? window.visualViewport.scale : 1);
        assert.equal(scaleAfterDbl, 1, '双击 .md-preview 后发生缩放：scale=' + scaleAfterDbl);

        // 双指缩放仍可用（CDP Emulation.setPageScaleFactor）
        const cdp = await page.context().newCDPSession(page);
        try {
          await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1.5 });
          const zoomedScale = await page.evaluate(() => window.visualViewport ? window.visualViewport.scale : 1);
          assert.ok(zoomedScale >= 1.4, '双指缩放被阻断：scale=' + zoomedScale);
        } finally {
          await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
          await cdp.detach();
        }

        // 原文态（只读 textarea）：双击聚焦后不得出现 UA 默认 outline（如 auto 1px）与编辑光标，同时保留选字与不缩放
        await page.click('#mdViewerRaw');
        await page.waitForSelector('#mdViewer .md-viewer-raw');
        const rawBox = await page.locator('#mdViewer .md-viewer-raw').boundingBox();
        await page.mouse.dblclick(rawBox.x + rawBox.width / 2, rawBox.y + Math.min(40, rawBox.height / 2));
        await page.waitForTimeout(150);
        const rawAfter = await page.evaluate(() => {
          const ta = document.querySelector('#mdViewer .md-viewer-raw');
          ta.focus();
          const cs = getComputedStyle(ta);
          return {
            focused: document.activeElement === ta,
            outlineStyle: cs.outlineStyle,
            outlineWidth: cs.outlineWidth,
            caretColor: cs.caretColor,
            touchAction: cs.touchAction,
            userSelect: cs.userSelect,
            scale: window.visualViewport ? window.visualViewport.scale : 1,
          };
        });
        assert.equal(rawAfter.focused, true, '原文区聚焦检查未生效');
        assert.equal(rawAfter.outlineStyle, 'none', '原文区双击聚焦后出现默认 outline：' + JSON.stringify(rawAfter));
        assert.equal(rawAfter.outlineWidth, '0px', '原文区聚焦 outline 宽度不为 0px：' + JSON.stringify(rawAfter));
        assert.equal(rawAfter.caretColor, 'rgba(0, 0, 0, 0)', '只读原文区聚焦后仍显示输入光标：' + JSON.stringify(rawAfter));
        assert.equal(rawAfter.touchAction, 'manipulation', '原文区 touch-action 应为 manipulation：' + rawAfter.touchAction);
        assert.equal(rawAfter.userSelect, 'text', '原文区应保留 user-select: text：' + rawAfter.userSelect);
        assert.equal(rawAfter.scale, 1, '双击原文区后发生缩放：scale=' + rawAfter.scale);
      } finally {
        await page.evaluate(() => document.getElementById('mdViewerClose')?.click());
      }
    });

    await t.test('094-A3 底部 CTA 不压卡（按钮顶边 −12px 像素差 ≤ 2/255 + 实底 CTA + 089-A7 穿透）', async () => {
      await ensureMultiResults(page);
      for (const theme of ['dark', 'light']) {
        await page.evaluate((th) => { document.documentElement.dataset.theme = th; }, theme);
        await page.waitForTimeout(80);
        // 滚动使结果卡正好穿过 CTA 按钮顶边 −12px 区域
        const geom = await page.evaluate(() => {
          window.scrollTo(0, 120);
          const btn = document.querySelector('#dropzone .pick-btn').getBoundingClientRect();
          const scrim = document.querySelector('.scrim');
          const cs = getComputedStyle(scrim);
          const ctaBg = getComputedStyle(document.documentElement).getPropertyValue('--cta-bg-dark').trim();
          return {
            ctaTop: btn.top,
            scrimPos: cs.position,
            scrimPe: cs.pointerEvents,
            scrimZ: parseInt(cs.zIndex, 10),
            ctaBg,
          };
        });
        assert.equal(geom.scrimPos, 'fixed', `${theme} .scrim 必须保持 fixed`);
        assert.equal(geom.scrimPe, 'none', `${theme} .scrim 必须保持 pointer-events: none`);
        assert.ok(geom.scrimZ > 0 && geom.scrimZ < 9, `${theme} .scrim z-index 越界：${geom.scrimZ}`);
        if (theme === 'dark') {
          assert.equal(/\/\s*0?\.[0-9]+\s*\)/.test(geom.ctaBg), false, '深色 CTA 渐变应为实底（alpha=1）：' + geom.ctaBg);
        }

        const clip = { x: 24, y: Math.max(0, Math.round(geom.ctaTop - 12)), width: 312, height: 4 };
        const shotWithCards = await page.screenshot({ clip, animations: 'disabled' });
        await page.evaluate(() => { document.getElementById('results').style.visibility = 'hidden'; });
        const shotNoCards = await page.screenshot({ clip, animations: 'disabled' });
        await page.evaluate(() => {
          document.getElementById('results').style.visibility = '';
          document.querySelector('.scrim').style.display = 'none';
        });
        const shotNoScrim = await page.screenshot({ clip, animations: 'disabled' });
        await page.evaluate(() => { document.querySelector('.scrim').style.display = ''; });

        const diffWithScrim = await maxRgbDiff(page, shotWithCards, shotNoCards);
        const diffWithoutScrim = await maxRgbDiff(page, shotNoScrim, shotNoCards);
        assert.ok(diffWithScrim <= 2, `${theme} CTA 顶边 −12px 处仍有卡片透出：maxDiff=${diffWithScrim}/255`);
        assert.ok(diffWithoutScrim > 2, `${theme} 负例未红：隐藏 .scrim 后该带未检测到卡片像素（maxDiff=${diffWithoutScrim}）`);
      }
      await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; window.scrollTo(0, 0); });
    });

    await t.test('094-A4 两处小观感（α ORI ≥9px 且保文案 + .results-count 去 --mono 保 tabular-nums）', async () => {
      await ensureMultiResults(page);
      const m = await page.evaluate(() => {
        const ori = document.querySelector('.sextant .sx-lock text');
        const cnt = document.querySelector('.results-count');
        const oriCs = ori ? getComputedStyle(ori) : null;
        const cntCs = cnt ? getComputedStyle(cnt) : null;
        return {
          oriText: ori?.textContent?.trim() || '',
          oriSize: oriCs ? parseFloat(oriCs.fontSize) : 0,
          cntFamily: cntCs?.fontFamily || '',
          cntFvn: cntCs?.fontVariantNumeric || '',
        };
      });
      assert.equal(m.oriText, 'α ORI', 'α ORI 文案不可丢失：' + m.oriText);
      assert.ok(m.oriSize >= 9, `α ORI 渲染字号应 ≥9px，实测 ${m.oriSize}px`);
      assert.equal(/mono|consolas|menlo|cascadia/i.test(m.cntFamily), false, `.results-count 不应使用等宽字体：${m.cntFamily}`);
      assert.ok(/tabular-nums/.test(m.cntFvn), `.results-count 应保留 tabular-nums：${m.cntFvn}`);
    });

    await t.test('094-A5/A6 字号三档（1.0×/1.5×/2.0×）与宽字体下 7 探针不裁 + 1.0× 几何不变 + 负例', async () => {
      await ensureMultiResults(page);

      const applyFontScale = async (scale, extraStyle = '') => {
        await page.evaluate(({ s, extra }) => {
          let tag = document.getElementById('__test094Scale');
          if (tag) tag.remove();
          if (s === 1 && !extra) return;
          const sels = [
            'body', '.appbar h1', '.navitem', '.navitem .nav-label',
            '.results-head h2', '.results-count', '.result-row .name', '.result-row .meta', '.row-preview',
            '#dropzone .pick-btn', '#panel-settings .sect-title', '#panel-settings .row-name',
            '#panel-settings .row-sub', '#panel-settings .row-val', '.seg-btn', '.row-action',
          ];
          const base = new Map();
          for (const sel of sels) {
            const el = document.querySelector(sel);
            if (el) base.set(sel, parseFloat(getComputedStyle(el).fontSize));
          }
          tag = document.createElement('style');
          tag.id = '__test094Scale';
          const rules = [...base.entries()].map(([sel, px]) => `${sel} { font-size: ${(px * s).toFixed(2)}px !important; }`);
          if (extra) rules.push(extra);
          tag.textContent = rules.join('\n');
          document.head.appendChild(tag);
        }, { s: scale, extra: extraStyle });
        await page.waitForTimeout(80);
      };

      const probeClip = async () => {
        await page.click('#tab-convert');
        await page.waitForTimeout(60);
        const conv = await page.evaluate(() => {
          const check = (sel) => {
            const el = document.querySelector(sel);
            if (!el) return { missing: true, clipX: true, clipY: true };
            const r = el.getBoundingClientRect();
            return {
              w: +r.width.toFixed(1), h: +r.height.toFixed(1),
              sw: el.scrollWidth, cw: el.clientWidth,
              sh: el.scrollHeight, ch: el.clientHeight,
              clipX: el.scrollWidth > el.clientWidth + 1,
              clipY: el.scrollHeight > el.clientHeight + 1,
            };
          };
          return {
            navLabel: check('.navitem .nav-label'),
            appbarTitle: check('.appbar h1'),
            meta: check('#results .result-row .meta'),
            preview: check('#results .result-row .row-preview'),
          };
        });
        await page.click('#tab-settings');
        await page.waitForTimeout(60);
        const sett = await page.evaluate(() => {
          const check = (sel) => {
            const el = document.querySelector(sel);
            if (!el) return { missing: true, clipX: true, clipY: true };
            const r = el.getBoundingClientRect();
            return {
              w: +r.width.toFixed(1), h: +r.height.toFixed(1),
              sw: el.scrollWidth, cw: el.clientWidth,
              sh: el.scrollHeight, ch: el.clientHeight,
              clipX: el.scrollWidth > el.clientWidth + 1,
              clipY: el.scrollHeight > el.clientHeight + 1,
            };
          };
          const rows = [...document.querySelectorAll('#panel-settings .row')];
          const worstRow = rows.reduce((acc, el) => {
            const clipX = el.scrollWidth > el.clientWidth + 1;
            const clipY = el.scrollHeight > el.clientHeight + 1;
            const rn = el.querySelector('.row-name');
            const rnw = rn ? rn.getBoundingClientRect().width : 999;
            return {
              clipX: acc.clipX || clipX,
              clipY: acc.clipY || clipY,
              minRowNameW: Math.min(acc.minRowNameW, +rnw.toFixed(1)),
              maxOverflowX: Math.max(acc.maxOverflowX, el.scrollWidth - el.clientWidth),
            };
          }, { clipX: false, clipY: false, minRowNameW: 999, maxOverflowX: 0 });
          const segBtns = [...document.querySelectorAll('#panel-settings .seg-btn')];
          const worstSeg = segBtns.reduce((acc, el) => ({
            clipX: acc.clipX || el.scrollWidth > el.clientWidth + 1,
            clipY: acc.clipY || el.scrollHeight > el.clientHeight + 1,
            h: Math.max(acc.h, +el.getBoundingClientRect().height.toFixed(1)),
          }), { clipX: false, clipY: false, h: 0 });
          return {
            rowName: check('#panel-settings .row-name'),
            seg: worstSeg,
            row: worstRow,
          };
        });
        return { ...conv, ...sett };
      };

      try {
        for (const scale of [1.0, 1.5, 2.0]) {
          await applyFontScale(scale);
          const p = await probeClip();
          for (const [k, v] of Object.entries(p)) {
            assert.equal(v.clipX, false, `font_scale=${scale} ${k} 发生横向裁切：${JSON.stringify(v)}`);
            assert.equal(v.clipY, false, `font_scale=${scale} ${k} 发生纵向裁切：${JSON.stringify(v)}`);
          }
          assert.ok(p.row.minRowNameW >= 40, `font_scale=${scale} .row-name 列宽塌缩：${JSON.stringify(p.row)}`);
          if (scale === 1.0) {
            assert.equal(Math.round(p.seg.h), 48, `1.0× .seg-btn 高度应保持 48px：${p.seg.h}`);
          }
        }

        // A6 宽字体模拟（使字符渲染宽度增加 ≥15%，验证 .meta 与 .seg-btn 不裁）
        await applyFontScale(1.0);
        const widthRatio = await page.evaluate(() => {
          const measure = (ls) => {
            const span = document.createElement('span');
            span.textContent = '文转MD 1234';
            span.style.cssText = `position:fixed;visibility:hidden;font-size:16px;letter-spacing:${ls};white-space:nowrap;`;
            document.body.appendChild(span);
            const w = span.getBoundingClientRect().width;
            span.remove();
            return w;
          };
          return measure('0.18em') / measure('0px');
        });
        assert.ok(widthRatio >= 1.1, '宽字体触发条件不足 +10%：ratio=' + widthRatio.toFixed(3));
        await applyFontScale(1.0, 'body, .result-row .meta, .seg-btn, #panel-settings .row-val { letter-spacing: 0.18em !important; }');
        const wideProbe = await probeClip();
        assert.equal(wideProbe.meta.clipX, false, '宽字体下 .meta 横向裁切：' + JSON.stringify(wideProbe.meta));
        assert.equal(wideProbe.seg.clipX, false, '宽字体下 .seg-btn 横向裁切：' + JSON.stringify(wideProbe.seg));
        assert.equal(wideProbe.seg.clipY, false, '宽字体下 .seg-btn 纵向裁切：' + JSON.stringify(wideProbe.seg));

        // 负例：把 .meta 改回旧态（white-space: nowrap; flex: 0 0 auto; min-width: auto）+ 1.5× ⇒ 必红
        await applyFontScale(1.0);
        await applyFontScale(1.5, '.result-row .meta { white-space: nowrap !important; min-width: auto !important; overflow: hidden !important; }');
        const negProbe = await probeClip();
        assert.equal(negProbe.meta.clipX, true, '负例未红：.meta 退回 nowrap + min-width:auto 在 1.5× 下未检出 clipX：' + JSON.stringify(negProbe.meta));
      } finally {
        await applyFontScale(1.0);
        await page.click('#tab-convert');
      }
    });

    await t.test('094-A7 320 CSS px Reflow（WCAG 2.2 SC 1.4.10，全页无横向二维滚动）', async () => {
      const p320 = await browser.newPage({ viewport: { width: 320, height: 640 }, hasTouch: true, colorScheme: 'dark' });
      try {
        await p320.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded' });
        const checkNoHScroll = async (label) => {
          const sw = await p320.evaluate(() => document.documentElement.scrollWidth);
          assert.ok(sw <= 320, `320px 视口 [${label}] 出现横向滚动：scrollWidth=${sw} > 320`);
        };
        await checkNoHScroll('转换-空态');
        await ensureMultiResults(p320);
        await checkNoHScroll('转换-结果态');
        await p320.click('#tab-files');
        await p320.waitForTimeout(80);
        await checkNoHScroll('文件页');
        await p320.click('#tab-settings');
        await p320.waitForTimeout(80);
        await checkNoHScroll('设置页');
        await p320.click('#tab-convert');
        await p320.locator('#results .result-row .row-preview').first().click();
        await p320.waitForSelector('#mdViewer .md-preview');
        await checkNoHScroll('阅读器');
        await p320.click('#mdViewerClose');
      } finally {
        await p320.close();
      }
    });
  } finally {
    try { await browser?.close(); } finally { await server.close(); }
  }
});

/* ── 卡 095：UI 收尾 —— 验证面四项（A4-A7）+ 图标/Splash 资源（B063+B064+B069）+ Z6-11 过户负例（A10）── */
test('卡 095 UI 收尾：验证面与图标/Splash 资源（B063+B064+B069）', async (t) => {
  const RES = nodePath.join(ROOT, 'android', 'app', 'src', 'main', 'res');
  const parseColorHex = (raw) => {
    const clean = String(raw || '').trim().replace(/^#/, '');
    const hex = clean.length === 8 ? clean.slice(2) : clean;
    assert.match(hex, /^[0-9a-f]{6}$/i, `非法颜色值：${raw}`);
    const n = parseInt(hex, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const wcagContrast = (a, b) => {
    const lum = (rgb) => {
      const f = (c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
    };
    const l1 = lum(parseColorHex(a));
    const l2 = lum(parseColorHex(b));
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };

  await t.test('095-A11/A2/A3/A10 图标深夜天青 V、双主题 288dp Splash 对比度与 A10 负例', () => {
    // A11: 桌面图标采用深夜天青 V，恢复 5 档背景 PNG、@mipmap/ic_launcher_background 引用与 #FFFFFF 原值
    const bgColorXml = fs.readFileSync(nodePath.join(RES, 'values', 'ic_launcher_background.xml'), 'utf8');
    const bgHex = (bgColorXml.match(/name="ic_launcher_background">([^<]+)</) || [])[1]?.trim();
    assert.equal(bgHex?.toUpperCase(), '#FFFFFF', 'values/ic_launcher_background.xml 须恢复原值 #FFFFFF');
    for (const xmlName of ['ic_launcher.xml', 'ic_launcher_round.xml']) {
      const adaptive = fs.readFileSync(nodePath.join(RES, 'mipmap-anydpi-v26', xmlName), 'utf8');
      assert.match(adaptive, /<background\s+android:drawable="@mipmap\/ic_launcher_background"/, `${xmlName} 背景须恢复指向 @mipmap/ic_launcher_background`);
      assert.match(adaptive, /<foreground\s+android:drawable="@mipmap\/ic_launcher_foreground"/, `${xmlName} 前景须指向 @mipmap/ic_launcher_foreground`);
      assert.match(adaptive, /<monochrome\s+android:drawable="@drawable\/ic_launcher_monochrome"/, `${xmlName} 单色须指向 @drawable/ic_launcher_monochrome`);
    }
    for (const d of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
      assert.equal(fs.existsSync(nodePath.join(RES, `mipmap-${d}`, 'ic_launcher_background.png')), true, `天青 V 背景 mipmap-${d}/ic_launcher_background.png 须恢复存在`);
    }
    const curXxx = sha256(nodePath.join(RES, 'mipmap-xxxhdpi', 'ic_launcher_foreground.png'));
    const curMono = sha256(nodePath.join(RES, 'drawable', 'ic_launcher_monochrome.xml'));
    assert.equal(curXxx, '6de779b64db24effd38a41dd49d1e5404e7f9ecb529efcd1897b942d91d22c7c', 'A11：xxxhdpi 前景须匹配深夜天青 V');
    assert.equal(curMono, 'afd8af0cc3c0707e594d29a8ee19b9ec8ece31ccd27ce23c3bfeac5e41ef3cae', 'A11：monochrome 须匹配深夜天青 V');
    assert.notEqual(curXxx, 'c67e5e5cf28af11c5be7b41771cce29b8252d79043f5b8bb75960065cd6cd12b', 'A11：xxxhdpi 前景不可残留 v9 候选指纹');
    assert.notEqual(curMono, '4f3754bfd5b0470ec2a98a4728038c6adf3b5e6cad33b2347ae66da0674a30c4', 'A11：monochrome 不可残留 v9 候选指纹');

    // A2/A3: 浅色 288dp 矢量 (#1D336D on #FFFFFF ≥3:1) + 深色原生 288dp@xxxhdpi PNG (1152×1152 #FFFFFF on #0F1115 ≥4.5:1，规避 vivo StartingWindow 矢量反色)
    const lightStyles = fs.readFileSync(nodePath.join(RES, 'values', 'styles.xml'), 'utf8');
    const darkStyles = fs.readFileSync(nodePath.join(RES, 'values-night', 'styles.xml'), 'utf8');
    const lightBg = (lightStyles.match(/windowSplashScreenBackground">([^<]+)</) || [])[1]?.trim();
    const darkBg = (darkStyles.match(/windowSplashScreenBackground">([^<]+)</) || [])[1]?.trim();
    const splashLightXml = fs.readFileSync(nodePath.join(RES, 'drawable', 'ic_splash_mark.xml'), 'utf8');
    assert.match(splashLightXml, /android:width="288dp"/, '浅色 Splash 须为 288dp 专用矢量');
    assert.match(splashLightXml, /android:height="288dp"/, '浅色 Splash 须为 288dp 专用矢量');
    assert.match(splashLightXml, /android:viewportWidth="288"/, '浅色 Splash viewportWidth 须为 288');
    assert.match(splashLightXml, /android:viewportHeight="288"/, '浅色 Splash viewportHeight 须为 288');
    const splashDarkPng = fs.readFileSync(nodePath.join(RES, 'drawable-night-nodpi', 'ic_splash_mark.png'));
    assert.equal(splashDarkPng.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', '深色 Splash 须为合法 PNG');
    assert.equal(splashDarkPng.readUInt32BE(16), 1152, '深色 Splash 宽须为 1152px（288dp@xxxhdpi，零 2.67× 放大）');
    assert.equal(splashDarkPng.readUInt32BE(20), 1152, '深色 Splash 高须为 1152px（288dp@xxxhdpi，零 2.67× 放大）');
    const splashLightFill = (splashLightXml.match(/android:fillColor="([^"]+)"/) || [])[1];
    const lightContrast = wcagContrast(splashLightFill, lightBg);
    const darkContrast = wcagContrast('#FFFFFF', darkBg);
    assert.ok(lightContrast >= 3.0, `浅色 Splash 对比度不足 3:1（${splashLightFill} on ${lightBg} = ${lightContrast.toFixed(2)}:1）`);
    assert.ok(darkContrast >= 4.5, `深色 Splash 对比度不足 4.5:1（#FFFFFF on ${darkBg} = ${darkContrast.toFixed(2)}:1）`);

    // A10 负例：Splash 不可退回旧 108dp 栅格引用
    assert.equal(/@mipmap\/ic_launcher_foreground</.test(lightStyles), false, 'A10 负例：浅色 Splash 不可退回 108dp 栅格');
    assert.equal(/@mipmap\/ic_launcher_foreground</.test(darkStyles), false, 'A10 负例：深色 Splash 不可退回 108dp 栅格');
  });

  const { chromium } = await import('playwright');
  let browser;
  const server = await startServer(ROOT);
  const setupHistoryMock = async (page, count) => {
    const now = Date.now();
    const records = Array.from({ length: count }, (_, i) => ({
      id: `rec-095-${i + 1}`,
      name: `样例_${String(i + 1).padStart(3, '0')}_文档测试.md`,
      uri: `content://io.github.sakuraqqq.doc2md/mock/${i + 1}`,
      bytes: 1024 + i * 19,
      kind: i % 10 === 0 ? 'zip' : 'md',
      mime: i % 10 === 0 ? 'application/zip' : 'text/markdown',
      createdAt: now - i * 60000,
    }));
    await page.addInitScript((recs) => {
      const state = { keepHistory: true, records: recs };
      window.Capacitor = {
        isNativePlatform: () => true,
        getPlatform: () => 'android',
        Plugins: {
          Doc2mdNative: {
            historySupport: async () => ({ supported: true, sdkInt: 34, reason: 'mock' }),
            historyLoad: async () => ({ ok: true, json: JSON.stringify({ schemaVersion: 1, ...state }) }),
            historySave: async ({ json }) => {
              const p = JSON.parse(json);
              state.keepHistory = p.keepHistory;
              state.records = p.records;
              return { ok: true };
            },
            historyCheck: async ({ uris }) => ({
              ok: true,
              results: uris.map((uri, idx) => ({ uri, exists: idx !== 1 })),
            }),
            readContentUri: async () => ({ ok: true, text: '# Heading\n\nBody text\n', truncated: false }),
            hapticTap: async () => ({ ok: true, performed: true }),
          },
        },
      };
    }, records);
  };

  try {
    browser = await launchBrowser(chromium);
    await t.test('095-A4 TalkBack 可访问性：icon-only 控件全量 aria-label、复选/开关态、role=status 与负例必红', async () => {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
      try {
        await setupHistoryMock(page, 3);
        await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded' });
        await page.setInputFiles('#fileInput', [
          { name: 'alpha.txt', mimeType: 'text/plain', buffer: Buffer.from('alpha body') },
          { name: 'beta.txt', mimeType: 'text/plain', buffer: Buffer.from('beta body') },
        ]);
        await page.waitForSelector('.result-row');
        await page.click('.result-row .row-select');
        await page.waitForSelector('#batchBar:not([hidden])');
        const batchChecked = await page.evaluate(() => ({
          cbChecked: document.querySelector('.result-row .row-select')?.checked,
          batchCloseLabel: (document.getElementById('batchClose')?.getAttribute('aria-label') || '').trim(),
        }));
        assert.equal(batchChecked.cbChecked, true, '复选框选中态应可由原生 checked 读出');
        assert.ok(batchChecked.batchCloseLabel.length > 0, '#batchClose 须有非空 aria-label');
        await page.click('#batchClose');
        await page.click('#tab-files');
        await page.waitForSelector('.file-row');

        const auditIconOnly = () => page.evaluate(() => {
          const selectors = [
            '#filesSearchBtn',
            '#selectAll',
            '.result-row .row-select',
            '.result-row .row-menu-btn',
            '#batchClose',
            '.file-share',
            '.file-row .row-action.icon-only',
            '#hapticSwitch',
            '#keepHistorySwitch',
            '#searchPageBack',
            '#searchPageInput',
            '#searchPageClear',
            '#mdViewerClose',
            '#mdViewerCopy',
            '#mdViewerDownload',
          ];
          const missing = [];
          let checked = 0;
          for (const sel of selectors) {
            const els = [...document.querySelectorAll(sel)];
            if (!els.length) missing.push({ sel, reason: 'not-found' });
            for (const el of els) {
              checked += 1;
              const lbl = (el.getAttribute('aria-label') || '').trim();
              if (!lbl) missing.push({ sel, id: el.id, cls: el.className, reason: 'empty-aria-label' });
            }
          }
          const cb = document.querySelector('.result-row .row-select');
          const switches = [...document.querySelectorAll('button.switch[role="switch"]')];
          const statusOk = document.getElementById('status')?.getAttribute('role') === 'status';
          return {
            checked,
            missing,
            switchesOk: switches.length >= 2 && switches.every((s) => ['true', 'false'].includes(s.getAttribute('aria-checked'))),
            statusOk,
          };
        });

        const res = await auditIconOnly();
        assert.ok(res.checked >= 15, `icon-only 巡检控件数不足：${res.checked}`);
        assert.deepEqual(res.missing, [], '存在缺失 aria-label 的控件：' + JSON.stringify(res.missing));
        assert.equal(res.switchesOk, true, '开关须带 role="switch" 与合法 aria-checked');
        assert.equal(res.statusOk, true, '#status 须具备 role="status"');

        // 触发 toast 验证 role="status"
        await page.click('#tab-convert');
        await page.locator('.result-row .row-preview').first().click();
        await page.waitForSelector('#mdViewer:not([hidden])');
        await page.click('#mdViewerCopy');
        await page.waitForSelector('#toast');
        const toastRole = await page.getAttribute('#toast', 'role');
        assert.equal(toastRole, 'status', '#toast 须具备 role="status"');
        await page.click('#mdViewerClose');

        // 负例：删掉任一 icon-only 控件的 aria-label ⇒ 巡检必红
        await page.evaluate(() => document.getElementById('filesSearchBtn')?.removeAttribute('aria-label'));
        const neg = await auditIconOnly();
        assert.ok(neg.missing.some((m) => m.sel === '#filesSearchBtn' && m.reason === 'empty-aria-label'),
          'A4 负例未红：删掉 #filesSearchBtn 的 aria-label 后巡检未检出');
      } finally {
        await page.close();
      }
    });

    await t.test('095-A5 横屏（800×360）、折叠展开（673×841）与 360×800：零横滚、零重叠、底栏不遮末项', async () => {
      const page = await browser.newPage({ viewport: { width: 360, height: 800 }, hasTouch: true });
      try {
        await setupHistoryMock(page, 6);
        await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded' });
        await page.setInputFiles('#fileInput', [
          { name: 'one.txt', mimeType: 'text/plain', buffer: Buffer.from('one') },
          { name: 'two.txt', mimeType: 'text/plain', buffer: Buffer.from('two') },
        ]);
        await page.waitForSelector('.result-row');

        for (const vp of [
          { width: 360, height: 800 },
          { width: 800, height: 360 },
          { width: 673, height: 841 },
        ]) {
          await page.setViewportSize(vp);
          for (const tab of ['convert', 'files', 'settings']) {
            await page.click(`#tab-${tab}`);
            await page.waitForTimeout(160);
            const r = await page.evaluate((tabName) => {
              const sw = document.documentElement.scrollWidth;
              const vw = window.innerWidth;
              const vh = window.innerHeight;
              const panel = document.getElementById(`panel-${tabName}`);
              window.scrollTo(0, document.documentElement.scrollHeight);
              const nav = document.querySelector('.navbar')?.getBoundingClientRect();
              const drop = document.getElementById('dropzone');
              const dropVis = drop && getComputedStyle(drop).display !== 'none' && drop.getBoundingClientRect().height > 0;
              const dropRect = dropVis ? drop.getBoundingClientRect() : null;
              const obstacleTop = Math.min(nav ? nav.top : vh, dropRect ? dropRect.top : vh);
              const clickables = [...panel.querySelectorAll('button, a[href], input:not([hidden])')].filter((el) => {
                if (el.closest('#dropzone') || el.hidden || el.closest('[hidden]')) return false;
                const cs = getComputedStyle(el);
                if (cs.display === 'none' || cs.visibility === 'hidden') return false;
                const rect = el.getBoundingClientRect();
                return rect.width > 0 && rect.height > 0;
              });
              const last = clickables[clickables.length - 1]?.getBoundingClientRect() || null;
              const items = [...panel.querySelectorAll('.result-row, .file-row, .list > .row, .seg-btn')].filter((el) => {
                if (el.hidden || el.closest('[hidden]')) return false;
                const rect = el.getBoundingClientRect();
                return rect.width > 0 && rect.height > 0;
              });
              let overlaps = 0;
              for (let i = 0; i < items.length; i += 1) {
                const a = items[i].getBoundingClientRect();
                for (let j = i + 1; j < items.length; j += 1) {
                  if (items[i].contains(items[j]) || items[j].contains(items[i])) continue;
                  const b = items[j].getBoundingClientRect();
                  if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) {
                    overlaps += 1;
                  }
                }
              }
              window.scrollTo(0, 0);
              return { sw, vw, overlaps, lastCovered: last ? last.bottom > obstacleTop + 1 : false };
            }, tab);
            assert.ok(r.sw <= r.vw, `${vp.width}×${vp.height} [${tab}] 出现横滚：${r.sw} > ${r.vw}`);
            assert.equal(r.overlaps, 0, `${vp.width}×${vp.height} [${tab}] 出现元素重叠：${r.overlaps}`);
            assert.equal(r.lastCovered, false, `${vp.width}×${vp.height} [${tab}] 末项被底栏/CTA 遮挡`);
          }
          await page.click('#tab-convert');
          await page.locator('.result-row .row-preview').first().click();
          await page.waitForSelector('#mdViewer:not([hidden])');
          const vr = await page.evaluate(() => {
            const bar = document.querySelector('.md-viewer-bar').getBoundingClientRect();
            const body = document.querySelector('.md-viewer-body').getBoundingClientRect();
            const foot = document.querySelector('.md-viewer-foot').getBoundingClientRect();
            return { sw: document.documentElement.scrollWidth, vw: window.innerWidth, overlap: bar.bottom > body.top + 1 || body.bottom > foot.top + 1, bodyH: body.height };
          });
          assert.ok(vr.sw <= vr.vw, `${vp.width}×${vp.height} [viewer] 横滚：${vr.sw} > ${vr.vw}`);
          assert.equal(vr.overlap, false, `${vp.width}×${vp.height} [viewer] 顶栏/正文/底栏重叠`);
          assert.ok(vr.bodyH >= 120, `${vp.width}×${vp.height} [viewer] 正文区高度异常：${vr.bodyH}`);
          await page.click('#mdViewerClose');
        }
      } finally {
        await page.close();
      }
    });

    await t.test('095-A6 长列表 200 条历史记录完整渲染与往返滚动无报错、零布局塌陷', async () => {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      try {
        await setupHistoryMock(page, 200);
        await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded' });
        await page.click('#tab-files');
        await page.waitForSelector('#filesList .file-row');
        const stats = await page.evaluate(async () => {
          const rows = document.querySelectorAll('#filesList .file-row');
          const maxY = document.documentElement.scrollHeight - window.innerHeight;
          window.scrollTo(0, maxY);
          await new Promise((r) => requestAnimationFrame(r));
          const atBottom = window.scrollY;
          window.scrollTo(0, 0);
          await new Promise((r) => requestAnimationFrame(r));
          const atTop = window.scrollY;
          const firstH = rows[0]?.getBoundingClientRect().height || 0;
          const lastH = rows[rows.length - 1]?.getBoundingClientRect().height || 0;
          return { count: rows.length, maxY, atBottom, atTop, firstH, lastH };
        });
        assert.equal(stats.count, 200, `期望渲染 200 条历史，实得 ${stats.count}`);
        assert.ok(stats.maxY > 8000 && stats.atBottom > 8000, '长列表滚动高度异常：' + JSON.stringify(stats));
        assert.equal(stats.atTop, 0, '滚回顶部后 scrollY 应复原为 0');
        assert.ok(stats.firstH >= 60 && stats.lastH >= 60, '首尾行高度塌陷：' + JSON.stringify(stats));
        assert.deepEqual(errors, [], '200 条列表滚动期间出现异常：' + errors.join('; '));
      } finally {
        await page.close();
      }
    });

    await t.test('095-A7 键盘避让与焦点防遮挡：搜索输入框在视口缩小时可见、收起后高度复原且底栏不遮挡', async () => {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
      try {
        await setupHistoryMock(page, 10);
        await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded' });
        await page.click('#tab-files');
        await page.waitForSelector('.file-row');
        const beforeH = await page.evaluate(() => ({
          scrollH: document.documentElement.scrollHeight,
          scrollPadBottom: getComputedStyle(document.documentElement).scrollPaddingBottom,
        }));
        assert.ok(parseFloat(beforeH.scrollPadBottom) >= 64, 'html 须配置 scroll-padding-bottom 避让底栏：' + beforeH.scrollPadBottom);

        await page.click('#filesSearchBtn');
        await page.waitForSelector('#searchPage:not([hidden])');
        // 模拟软键盘弹出使可视视口收窄至 400px
        await page.setViewportSize({ width: 390, height: 400 });
        await page.waitForTimeout(80);
        const openState = await page.evaluate(() => {
          const inp = document.getElementById('searchPageInput');
          const r = inp.getBoundingClientRect();
          const vvH = window.visualViewport ? window.visualViewport.height : window.innerHeight;
          return { focused: document.activeElement === inp, bottom: r.bottom, vvH };
        });
        assert.equal(openState.focused, true, '打开搜索页后输入框应获焦');
        assert.ok(openState.bottom <= openState.vvH, `软键盘弹出时焦点输入框底边越界：${openState.bottom} > ${openState.vvH}`);

        // 模拟键盘收起并关闭搜索页，验证 scrollHeight 复原（无底部残留空白）
        await page.setViewportSize({ width: 390, height: 844 });
        await page.click('#searchPageBack');
        await page.waitForTimeout(80);
        const afterH = await page.evaluate(() => document.documentElement.scrollHeight);
        assert.equal(afterH, beforeH.scrollH, `键盘收起后 scrollHeight 未复原：${afterH} ≠ ${beforeH.scrollH}`);
      } finally {
        await page.close();
      }
    });
  } finally {
    try { await browser?.close(); } finally { await server.close(); }
  }
});

test('卡 096：dompurify 升级收口（B109 · 消除 GHSA-hrxw-jjj6-2g2j 并删豁免 + 24 例等价性台）', async (t) => {
  await t.test('096-A1/A2/A3 版本 ≥ 3.5.0、vendor 逐字节指纹、Apache-2.0 许可与台账同步', () => {
    const pkg = JSON.parse(fs.readFileSync(nodePath.join(ROOT, 'package.json'), 'utf8'));
    assert.equal(pkg.devDependencies?.dompurify, '3.5.1', 'package.json dompurify 版本应为 3.5.1');

    const minBuf = fs.readFileSync(nodePath.join(ROOT, 'vendor', 'dompurify.min.js'));
    const minSha = crypto.createHash('sha256').update(minBuf).digest('hex').toUpperCase();
    assert.equal(minBuf.length, 31296, `vendor/dompurify.min.js 字节应为 31296，实得 ${minBuf.length}`);
    assert.equal(
      minSha,
      'A13BE6D8A4A810F42894A3112B219D642E403146100AFEE22D923A0AE9476D64',
      'vendor/dompurify.min.js SHA-256 与 3.5.1 tarball dist/purify.min.js 不一致'
    );
    assert.match(minBuf.subarray(0, 200).toString('utf8'), /DOMPurify 3\.5\.1/, 'vendor/dompurify.min.js 头部未自述 3.5.1');

    const lic = fs.readFileSync(nodePath.join(ROOT, 'vendor', 'dompurify.LICENSE'), 'utf8');
    assert.match(lic, /Apache License[\s\S]*Version 2\.0/, 'vendor/dompurify.LICENSE 须为 Apache-2.0 全文');

    const manifest = JSON.parse(fs.readFileSync(nodePath.join(ROOT, 'tools', 'vendor-manifest.json'), 'utf8'));
    const entry = manifest.assets.find((a) => a.file === 'vendor/dompurify.min.js');
    assert.ok(entry, 'tools/vendor-manifest.json 缺少 vendor/dompurify.min.js');
    assert.equal(entry.version, '3.5.1');
    assert.equal(entry.size, 31296);
    assert.equal(entry.sha256, minSha);

    const licensesMd = fs.readFileSync(nodePath.join(ROOT, 'docs', 'licenses.md'), 'utf8');
    assert.ok(licensesMd.includes('dompurify-3.5.1.tgz'), 'docs/licenses.md 缺少 dompurify-3.5.1.tgz 一手证据');
  });

  await t.test('096-A6 audit-delivery.mjs ALLOWLIST 已删除 GHSA-hrxw-jjj6-2g2j 豁免', () => {
    const auditSrc = fs.readFileSync(nodePath.join(ROOT, 'tools', 'audit-delivery.mjs'), 'utf8');
    assert.equal(
      auditSrc.includes('GHSA-hrxw-jjj6-2g2j'),
      false,
      'tools/audit-delivery.mjs 仍残留 GHSA-hrxw-jjj6-2g2j 豁免条目（未消除）'
    );
  });

  const { chromium } = await import('playwright');
  let browser;
  const server = await startServer(ROOT);
  try {
    browser = await launchBrowser(chromium);
    await t.test('096-A5 等价性台（24 例 = Z7-2 8 条 XSS + 16 条现网语料）与 3.4.17 逐字节零漂移', async () => {
      const cases = [
        ['xss-01-script', XSS_CORPUS[0][1], 'e3b0c44298fc1c14', 'e3b0c44298fc1c14'],
        ['xss-02-img-onerror', XSS_CORPUS[1][1], 'a3d7511778eeed39', 'b18520071849622a'],
        ['xss-03-js-link', XSS_CORPUS[2][1], '46783e3111196c8f', '46783e3111196c8f'],
        ['xss-04-iframe', XSS_CORPUS[3][1], 'e3b0c44298fc1c14', 'e3b0c44298fc1c14'],
        ['xss-05-svg-onload', XSS_CORPUS[4][1], 'f87324480b6f162c', 'f87324480b6f162c'],
        ['xss-06-data-html-link', XSS_CORPUS[5][1], '46783e3111196c8f', '46783e3111196c8f'],
        ['xss-07-style-inject', XSS_CORPUS[6][1], 'e3b0c44298fc1c14', 'e3b0c44298fc1c14'],
        ['xss-08-event-case', XSS_CORPUS[7][1], 'a3d7511778eeed39', 'b18520071849622a'],
        ['md-09-headings', '# 一级标题\n\n## 二级标题\n\n### 三级标题\n\n正文段落。', '353a8b81f70a82fc', '353a8b81f70a82fc'],
        ['md-10-inline-format', '**加粗** *斜体* ~~删除线~~ `inline code`', '82d27c650d757b0f', '82d27c650d757b0f'],
        ['md-11-gfm-table', '| 列1 | 列2 | 列3 |\n| :--- | :---: | ---: |\n| **A** | `B` | 123 |\n| C | D | 456 |', 'c24b7c238b6ebbac', 'c24b7c238b6ebbac'],
        ['md-12-fenced-code', '```js\nconst html = "<script>alert(1)</script>";\nconsole.log(1 < 2 && 3 > 1);\n```', '7dbe5d4ce21b82df', '7dbe5d4ce21b82df'],
        ['md-13-lists-tasks', '- 无序 1\n  - 嵌套 1.1\n- [x] 已完成\n- [ ] 待办\n\n1. 有序 1\n2. 有序 2', 'e5f9ab9f2b62e89b', 'e5f9ab9f2b62e89b'],
        ['md-14-blockquote-hr', '> 一级引用\n>\n> > 二级引用\n\n---\n\n结束段落', '8d959866999eb7ac', '8d959866999eb7ac'],
        ['md-15-links', '[外链](https://example.com/a?x=1&y=2) · [锚点](#sec) · [邮件](mailto:test@example.com)', 'c7355aa892f546c4', 'c7355aa892f546c4'],
        ['md-16-data-img', `![pixel](${PNG_1PX})`, '85b08a0d0aacd92c', '85b08a0d0aacd92c'],
        ['md-17-remote-img', '![外链图](https://example.com/a.png)\n\n![相对图](assets/a.png)', '029046a3da60bc16', 'eb30b781108a3e99'],
        ['md-18-safe-html', '<details><summary>展开</summary><p>内容 H<sub>2</sub>O x<sup>2</sup> <kbd>Ctrl</kbd><br>换行</p></details>', '6d8792f3f8e96228', '6d8792f3f8e96228'],
        ['md-19-media-carriers', `<img alt="a" src="${PNG_1PX}" srcset="https://evil.example/1.png 1x"><picture><source srcset="https://evil.example/2.png"><img src="x"></picture><video poster="https://evil.example/3.png" src="https://evil.example/v.mp4"></video><audio src="https://evil.example/a.mp3"></audio>`, 'b492ab67f30b4570', 'fa93e23ed5694ab1'],
        ['md-20-forbidden-tags', '<object data="x"></object><embed src="x"><form><input type="text" value="a"></form><link rel="stylesheet" href="x"><meta charset="utf-8"><math><mi>x</mi></math>', '9679e0804b436acd', '051e13a5705b618a'],
        ['md-21-forbid-attrs', '<p style="color:red" data-foo="bar" class="keep">带属性段落</p>', '97e3ae4b6be110b8', '97e3ae4b6be110b8'],
        ['md-22-edges', '纯文本不含尖括号 & 实体 &lt;div&gt; "引号"', '3d6dfe0963585520', '3d6dfe0963585520'],
        ['md-23-scheme-input', '[vb](vbscript:msgbox(1)) [mix](JaVaScRiPt:alert(1)) <input type="image" src="https://evil.example/i.png">', 'a4104af639751b89', 'cbb8dfe40730f897'],
        ['md-24-template-literal', '模板语法保留：{{foo}} · ${bar} · <% baz %>', 'e430e9dc8523f8c4', 'e430e9dc8523f8c4'],
      ];
      const page = await browser.newPage();
      try {
        await page.goto(server.base + '/index.html', { waitUntil: 'load' });
        const out = await page.evaluate((inputCases) => {
          const cfg = {
            FORBID_TAGS: [
              'script', 'style', 'iframe', 'object', 'embed', 'form', 'link', 'meta',
              'svg', 'math', 'video', 'audio', 'source', 'track', 'picture',
            ],
            FORBID_ATTR: ['style'],
            ALLOW_DATA_ATTR: false,
            USE_PROFILES: { html: true },
            ADD_TAGS: ['input'],
          };
          const results = inputCases.map(([name, md]) => {
            const raw = window.marked.parse(md);
            const direct = window.DOMPurify.sanitize(raw, cfg);
            const d = document.createElement('div');
            document.body.append(d);
            window.__doc2md.mountPreview(d, md);
            const preview = d.innerHTML;
            d.remove();
            return { name, direct, preview };
          });
          return { version: window.DOMPurify.version, results };
        }, cases.map(([n, m]) => [n, m]));

        assert.equal(out.version, '3.5.1', `浏览器运行时 DOMPurify.version 应为 3.5.1，实得 ${out.version}`);
        const sha16 = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex').slice(0, 16);
        for (let i = 0; i < cases.length; i++) {
          const [name, , expDirect, expPreview] = cases[i];
          const got = out.results[i];
          assert.equal(sha16(got.direct), expDirect, `${name} purifyDirect 较 3.4.17 发生漂移`);
          assert.equal(sha16(got.preview), expPreview, `${name} previewHtml 较 3.4.17 发生漂移`);
          if (name.startsWith('xss-')) assertNoDangerous(got.preview);
        }
        assert.ok(out.results[23].preview.includes('{{foo}}'), '默认配置不应启用 SAFE_FOR_TEMPLATES');
      } finally {
        await page.close();
      }
    });

    await t.test('096-GHSA-PoC 嵌套 <form> 模板逃逸在 3.5.1 下不再重组 {{...}}', async () => {
      const page = await browser.newPage();
      try {
        await page.goto(server.base + '/index.html', { waitUntil: 'load' });
        const reparsed = await page.evaluate(() => {
          const poc = "<form><div>{</form><form>{constructor.constructor('alert(1)')()}</form>}";
          const clean = window.DOMPurify.sanitize(poc, { SAFE_FOR_TEMPLATES: true });
          const d = document.createElement('div');
          d.innerHTML = clean;
          return { clean, text: d.textContent };
        });
        assert.equal(
          reparsed.text.includes('{{'),
          false,
          `GHSA-hrxw-jjj6-2g2j PoC 二次解析后仍含 '{{'：${JSON.stringify(reparsed)}`
        );
      } finally {
        await page.close();
      }
    });
  } finally {
    try { await browser?.close(); } finally { await server.close(); }
  }
});

test('卡 098：正式包云端 CI 构建与包内二进制白名单', async (t) => {
  await t.test('098-A1/A2/A3 release-build.yml 触发/固定工具链/密钥不落工作树/门禁链路 + build.gradle 环境变量签名分支', () => {
    const wfPath = nodePath.join(ROOT, '.github', 'workflows', 'release-build.yml');
    assert.ok(fs.existsSync(wfPath), '缺少 .github/workflows/release-build.yml');
    const wf = fs.readFileSync(wfPath, 'utf8');

    assert.match(wf, /workflow_dispatch:/, 'release-build.yml 须支持 workflow_dispatch');
    assert.match(wf, /tags:\s*\r?\n\s*-\s*['"]v\*['"]/, 'release-build.yml 须支持 push tag v*');
    assert.equal(/^\s*pull_request:/m.test(wf), false, 'release-build.yml 禁止在 pull_request 触发（fork PR 拿不到 secrets）');

    assert.match(wf, /java-version:\s*['"]21['"]/, '须固定 JDK 21');
    assert.match(wf, /ANDROID_COMPILE_SDK:\s*['"]36['"]/, '须固定 Android SDK 36');
    assert.match(wf, /ANDROID_BUILD_TOOLS:\s*['"]36\.0\.0['"]/, '须固定 build-tools 36.0.0（禁止 latest）');
    assert.match(wf, /android\/app\/src\/main\/jniLibs/, '须自证干净树无 jniLibs/');
    assert.match(wf, /android\/app\/src\/main\/assets\/ocr/, '须自证干净树无 assets/ocr/');
    assert.match(wf, /RUNNER_TEMP\/doc2md-release\.keystore/, 'keystore 必须仅解码至 $RUNNER_TEMP');
    assert.match(wf, /if:\s*always\(\)[\s\S]*rm -f "\$RUNNER_TEMP\/doc2md-release\.keystore"/, '须在 if: always() 中清理临时 keystore');
    assert.equal(/echo\s+[^\r\n]*(?:\$ANDROID_KEYSTORE|\$ANDROID_KEY_|\$\{\{\s*secrets\.)/.test(wf), false, '禁止 echo 任何签名 Secret 值');
    assert.match(wf, /APKSIGNER"\s+verify --verbose/, '须执行 apksigner verify --verbose');
    assert.match(wf, /grep -i "SHA-256 digest"/, '打印证书指纹时须过滤仅输出 SHA-256 digest（不打 DN）');
    assert.match(wf, /node tools\/apk-version-check\.mjs/, '须运行 apk-version-check');
    assert.match(wf, /node tools\/apk-artifact-check\.mjs/, '须运行 apk-artifact-check');
    assert.match(wf, /uses:\s*actions\/upload-artifact@v4/, '须上传构建产物 artifact');
    assert.equal(/gh release create/.test(wf), false, '禁止 CI 自动建 GitHub Release（发布动作人执）');

    const gradle = fs.readFileSync(nodePath.join(ROOT, 'android', 'app', 'build.gradle'), 'utf8');
    assert.match(gradle, /def doc2mdVersionCode =/, '不得改动 doc2mdVersionCode 派生逻辑');
    assert.match(gradle, /DOC2MD_KEYSTORE_PATH/, 'build.gradle 须支持环境变量签名路径回退');
    assert.match(gradle, /DOC2MD_REQUIRE_SIGNING/, 'build.gradle 须支持 DOC2MD_REQUIRE_SIGNING=1 fail-closed');
  });

  await t.test('098-A4 包内二进制白名单（lib/** 与 assets/ocr/** 冻结 0 条）与 25 MB 兜底正负例', async () => {
    const { buildZip } = await import('./lib/zipio.mjs');
    const { APK_ENTRY, MAX_RELEASE_APK_BYTES, checkApkArtifact } = await import('../tools/apk-artifact-check.mjs');
    assert.equal(MAX_RELEASE_APK_BYTES, 25 * 1024 * 1024, 'release APK 上限应为 25 MB');

    const tmpDir = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'doc2md-098-'));
    try {
      const repoBuf = fs.readFileSync(PAGE);
      const cleanApk = nodePath.join(tmpDir, 'clean.apk');
      fs.writeFileSync(cleanApk, buildZip([{ name: APK_ENTRY, data: repoBuf }]));
      const okRes = checkApkArtifact(cleanApk);
      assert.equal(okRes.status, 'pass', '干净 APK 应通过白名单与体积校验');

      const pollutedApk = nodePath.join(tmpDir, 'polluted-085.apk');
      fs.writeFileSync(
        pollutedApk,
        buildZip([
          { name: APK_ENTRY, data: repoBuf },
          { name: 'lib/arm64-v8a/libonnxruntime.so', data: Buffer.from('085-so', 'utf8') },
          { name: 'assets/ocr/det-int8.ort', data: Buffer.from('085-ort', 'utf8') },
        ])
      );
      const badRes = checkApkArtifact(pollutedApk);
      assert.equal(badRes.status, 'mismatch', '混入 085 残留 .so/.ort 的 APK 必须被拦截');
      assert.match(badRes.why || '', /libonnxruntime\.so/, '报错须点名多出的 .so');
      assert.match(badRes.why || '', /det-int8\.ort/, '报错须点名多出的 .ort');

      const overRes = checkApkArtifact(cleanApk, { maxBytes: 1024 });
      assert.equal(overRes.status, 'mismatch', '超出体积上限必须被拦截');
      assert.match(overRes.why || '', /体积超出上限/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await t.test('098-A6 RELEASE-CHECKLIST 保留云端与本地双路径 · RELEASE.md 登记云端出包通道', () => {
    const checklist = fs.readFileSync(nodePath.join(ROOT, 'docs', 'RELEASE-CHECKLIST.md'), 'utf8');
    assert.ok(checklist.includes('云端 CI 构建路径'), 'RELEASE-CHECKLIST.md 缺少云端 CI 构建路径');
    assert.ok(checklist.includes('本地构建路径（回退保留'), 'RELEASE-CHECKLIST.md 须保留本地构建回退路径');
    assert.ok(checklist.includes('release-build.yml'), 'RELEASE-CHECKLIST.md 须引用 release-build.yml');

    const releaseMd = fs.readFileSync(nodePath.join(ROOT, 'docs', 'RELEASE.md'), 'utf8');
    assert.ok(releaseMd.includes('云端 CI 出包通道（卡 098'), 'RELEASE.md 须登记云端 CI 出包通道');
  });
});
// C4 例外独立验证。网络负例不接触公网，图片使用仓内合成样例。
test('契约组 BYO：图片 OCR 配置、逐次授权与失败回退', async (t) => {
  const lan = [192, 168, 1, 10].join('.');
  const bad = [
    'http://example.com', 'http://8.8.8.8', 'http://[2001:db8::1]', 'http://134744072',
    'http://0xc0a80101', 'http://2130706433', 'http://0177.0.0.1', 'http://127.1',
    'http://user@127.0.0.1', 'https://user@example.com', 'http://host.local', 'http://machine',
    'http://[::ffff:7f00:1]', 'http://127.0.0.1.example.com', 'http://127.0.0.1.',
    'http://10.example.com', 'http://[2001:4860:4860::8888]', 'http://100.128.0.1', 'http://172.32.0.1', 'file:///tmp', 'http://127.0.0.1?secret',
  ];
  for (const [i, url] of bad.entries()) {
    await t.test('A4 拒绝歧义或不安全地址 ' + (i + 1), async () => {
      const { byoEndpoint } = await import('../src/ocr-byo.js');
      assert.equal(byoEndpoint(url), null);
    });
  }
  await t.test('A4 允许内网、回环、链路本地、共享地址与 HTTPS', async () => {
    const { byoEndpoint } = await import('../src/ocr-byo.js');
    for (const host of [lan, [10,0,0,1].join('.'), [172,31,255,254].join('.'), '127.0.0.1',
      '169.254.2.1', '100.64.0.1', '100.127.255.254', '[::1]', '[fe80::1]', '[fd00::1]']) {
      assert.equal(byoEndpoint('http://' + host + ':8080/v1/'), 'http://' + host + ':8080/v1/chat/completions');
    }
    assert.equal(byoEndpoint('https://host.example/api/v1'), 'https://host.example/api/v1/chat/completions');
  });

  const browser = await launchBrowser(await loadPlaywright());
  t.after(() => browser.close());
  const server = await startServer(ROOT);
  t.after(() => server.close());
  const img = nodePath.join(DATA, 'sample.png');
  const base = 'http://127.0.0.1:9876/v1';
  const target = base + '/chat/completions';
  const makePage = async (sub) => {
    const page = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
    sub.after(() => page.close());
    const requests = [];
    await page.route('**/*', async route => {
      const url = route.request().url();
      if (new URL(url).origin === server.base) return route.continue();
      requests.push(url);
      if (url === target) return route.fulfill({ status: 302, headers: {
        'Access-Control-Allow-Origin': '*', Location: 'https://example.com/forbidden' } });
      return route.abort();
    });
    await page.addInitScript(() => {
      window.prompts = [];
      window.calls = [];
      window.confirm = (msg) => { window.prompts.push(msg); return !window.cancelByo; };
      const original = window.fetch;
      window.fetch = async (url, opts) => {
        if (new URL(url, location.href).origin === location.origin) return original(url, opts);
        const data = JSON.parse(opts.body);
        window.calls.push({ url, method: opts.method, redirect: opts.redirect, model: data.model,
          auth: opts.headers.Authorization === 'Bearer ' + window.testSecret,
          image: data.messages[0].content.some(x => x.image_url?.url?.startsWith('data:image/png;base64,')) });
        if (window.reply === 'redirect') return original(url, opts);
        if (window.reply === 'timeout') throw new DOMException('timeout','TimeoutError');
        if (window.reply === 'pending') return new Promise((_, reject) => opts.signal.addEventListener('abort', () => reject(opts.signal.reason)));
        if (typeof window.reply === 'number') return new Response('error', {status: window.reply});
        if (window.reply === 'no-content') return new Response(null, {status:204});
        if (window.reply === 'invalid') return new Response('<html>');
        return Response.json({choices:[{message:{content: window.reply === 'empty' ? ' ' : 'OCR OK'}}]});
      };
    });
    await page.goto(server.base);
    assert.equal(await page.locator('#byoSwitch').count(), 1);
    return {page, requests};
  };
  const configure = (page) => page.evaluate(url => {
    const el = id => document.getElementById(id);
    el('byoBase').value = url;
    el('byoModel').value = 'vision';
    window.testSecret = crypto.randomUUID();
    el('byoKey').value = window.testSecret;
    el('byoSave').click();
    el('byoSwitch').click();
  }, base);
  const run = (page, reply) => page.evaluate(async mode => {
    window.reply = mode;
    const blob = await (await fetch('/tests/data/sample.png')).blob();
    return window.__doc2md.convert(new File([blob], 'sample.png', {type: blob.type}));
  }, reply);
  await t.test('A1 设置默认空、主界面隐藏、本地识别零调用', async sub => {
    const {page, requests} = await makePage(sub);
    assert.equal(await page.locator('#byoSwitch').getAttribute('aria-checked'), 'false');
    assert.equal(await page.locator('#panel-convert').getByText(/BYO|AI 识别/).count(), 0);
    assert.deepEqual(await page.locator('#byoBase,#byoKey,#byoModel').evaluateAll(els =>
      els.map(e=>!e.value && !!e.placeholder)), [true,true,true]);
    assert.equal((await run(page)).meta.backend, 'tesseract');
    assert.deepEqual(await page.evaluate(()=>[localStorage.getItem('doc2md-byo'), calls.length, prompts.length]), [null,0,0]);
    assert.deepEqual(requests, []);
  });
  await t.test('A2/A5/A6/A7 保存脱敏、指定单端点、逐图确认、拒绝与同页切回', async sub => {
    const {page, requests} = await makePage(sub);
    await configure(page);
    await page.reload();
    assert.ok(await page.evaluate(()=>{
      window.testSecret = JSON.parse(localStorage.getItem('doc2md-byo')).key;
      const input = document.getElementById('byoKey');
      return !input.value && input.placeholder.endsWith(testSecret.slice(-4)) &&
        !document.body.innerHTML.includes(testSecret) && !document.body.innerText.includes('全部在本机完成');
    }));
    for (let i=0;i<2;i++) assert.equal((await run(page)).markdown,'OCR OK');
    const expect = {url:target, method:'POST', redirect:'error',model:'vision',auth:true,image:true};
    assert.deepEqual(await page.evaluate(()=>calls), [expect,expect]);
    await page.evaluate(()=>{ window.cancelByo=true; });
    const cancel = await run(page);
    assert.equal(cancel.meta.backend,'tesseract');
    const questions = await page.evaluate(()=>prompts);
    assert.equal(questions.length,3);
    assert.ok(questions.every(q=>q.includes('图片将发送至 127.0.0.1:9876')));
    await page.evaluate(()=>document.getElementById('byoSwitch').click());
    assert.equal((await run(page)).markdown,cancel.markdown);
    assert.deepEqual(await page.evaluate(()=>[calls.length,prompts.length]),[2,3]);
    assert.deepEqual(requests,[]);
  });
  await t.test('A3 错误逐类回退、结果卡可重试且后续文件继续', async sub => {
    const {page} = await makePage(sub);
    await configure(page);
    for (const [mode, label] of [[401,'401'],[403,'403'],[429,'429'],['invalid','非 JSON'],['empty','空结果'],['timeout','超时'],['no-content','空结果']]) {
      const res=await run(page,mode);
      assert.equal(res.meta.backend,'tesseract');
      assert.match(res.markdown,/HELLO/);
      assert.ok(res.meta.warnings[0].includes(label),res.meta.warnings[0]);
    }
    await page.evaluate(()=>{ window.reply=429; });
    await page.setInputFiles('#fileInput',[img,nodePath.join(DATA,'sample.txt')]);
    await page.locator('#results .result-row').nth(1).waitFor();
    const notice=page.locator('#results .warnings').first();
    assert.ok(await notice.isVisible());
    assert.match(await notice.innerText(),/BYO 失败.*429.*已回退.*Tesseract/);
    await page.evaluate(()=>{ window.reply=null; });
    await page.getByRole('button',{name:'重试 BYO'}).click();
    await page.getByText('BYO 识别成功',{exact:true}).first().waitFor({timeout:5000});
    assert.equal(await page.evaluate(()=>prompts.length),9);
  });
  await t.test('A2/A4 非法配置在保存和重载时均拒绝，清除后无残留', async sub => {
    const {page, requests} = await makePage(sub);
    const unsafe = {base:'http://10.example.com', model:'vision', key:'', enabled:true};
    await page.evaluate(config => {
      document.getElementById('byoBase').value = config.base;
      document.getElementById('byoModel').value = config.model;
      document.getElementById('byoSave').click();
    }, unsafe);
    assert.equal(await page.evaluate(()=>localStorage.getItem('doc2md-byo')),null);
    await page.evaluate(config=>localStorage.setItem('doc2md-byo',JSON.stringify(config)),unsafe);
    await page.reload();
    assert.equal((await run(page)).meta.backend,'tesseract');
    assert.deepEqual(await page.evaluate(()=>[calls.length,prompts.length]),[0,0]);
    assert.deepEqual(requests,[]);
    await configure(page);
    await page.evaluate(()=>document.getElementById('byoClear').click());
    assert.ok(await page.evaluate(()=>!localStorage.getItem('doc2md-byo') &&
      !document.getElementById('byoKey').value && !document.getElementById('byoKey').placeholder.includes(testSecret.slice(-4))));
  });
  await t.test('A4 Web 302 不发第二跳、Android 原生禁重定向', async sub => {
    const {page, requests} = await makePage(sub);
    await configure(page);
    const result=await run(page,'redirect');
    assert.equal(result.meta.backend,'tesseract');
    assert.deepEqual(requests,[target]);
    await page.evaluate(()=>{
      window.nativeCalls=[];
      window.Capacitor={getPlatform:()=> 'android',Plugins:{CapacitorHttp:{request:async options=>{
        nativeCalls.push([options.url,options.disableRedirects,options.method]);
        if(nativeCalls.length===1)return {status:302,headers:{Location:'https://example.com/forbidden'}};
        return {status:200,data:{choices:[{message:{content:'native OK'}}]}};
      }}}};
    });
    assert.equal((await run(page)).meta.backend,'tesseract');
    assert.equal((await run(page)).markdown,'native OK');
    assert.deepEqual(await page.evaluate(()=>nativeCalls),[[target,true,'POST'],[target,true,'POST']]);
    assert.equal(await page.evaluate(()=>calls.length),1);
  });
  await t.test('A6 关闭时终止在途请求，换主机不继承旧 Key',async sub=>{
    const {page}=await makePage(sub);
    await configure(page);
    const pending=run(page,'pending');
    await page.waitForFunction(()=>calls.length===1,null,{timeout:5000});
    await page.evaluate(()=>document.getElementById('byoSwitch').click());
    assert.equal((await pending).meta.backend,'tesseract');
    await page.evaluate(()=>{
      document.getElementById('byoBase').value='https://another.example/v1';
      document.getElementById('byoSave').click();
    });
    assert.ok(await page.evaluate(()=>!JSON.parse(localStorage.getItem('doc2md-byo')).key));
  });
});

/* ── 卡 102：分页 .scrim 收紧与底部留白（B136）+ 加挂 XS（B021 / B024）──
 * 参照系 360×800；覆盖 A1/A2 文件与设置页 .scrim 收紧（safe=0/24 + 负例）、
 * A3 转换页 .scrim 保持与渐变停点、A4 深浅两页滚底完整露出与负例、
 * X1 docxAltFromName（B021）、X2 extForContentType 三映射（B024）。 */
test('卡 102：分页 .scrim 收紧与加挂 XS（B136 / B021 / B024）', async (t) => {
  const server = await startServer(ROOT);
  let browser;
  try {
    browser = await launchBrowser(await loadPlaywright());
    const page = await browser.newPage({ viewport: { width: 360, height: 800 }, hasTouch: true, colorScheme: 'dark' });
    await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded' });

    const readScrim = async () =>
      page.evaluate(() => {
        const scrim = document.querySelector('.scrim');
        const cs = scrim ? getComputedStyle(scrim) : null;
        return {
          exists: Boolean(scrim),
          height: cs ? parseFloat(cs.height) : -1,
          pos: cs?.position,
          pe: cs?.pointerEvents,
          z: cs ? parseInt(cs.zIndex, 10) : -1,
          tab: document.body.dataset.tab || '',
        };
      });

    await t.test('102-A1/A2 文件页与设置页 .scrim 收紧（safe=0→96px / safe=24→120px，含负例）', async () => {
      for (const [tabId, tabName] of [['#tab-files', 'files'], ['#tab-settings', 'settings']]) {
        await page.click(tabId);
        await page.waitForTimeout(80);
        const s0 = await readScrim();
        assert.equal(s0.exists, true, `${tabName} 缺少 .scrim`);
        assert.equal(s0.tab, tabName, `未切到 ${tabName}：${s0.tab}`);
        assert.equal(s0.height, 96, `${tabName} safe=0 时 .scrim 高度应为 96px，实测 ${s0.height}px`);
        assert.equal(s0.pos, 'fixed', `${tabName} .scrim 须为 position:fixed`);
        assert.equal(s0.pe, 'none', `${tabName} .scrim 须为 pointer-events:none`);
        assert.ok(s0.z > 0 && s0.z < 9, `${tabName} .scrim z-index 越界：${s0.z}`);

        await page.evaluate(() => document.documentElement.style.setProperty('--safe-area-inset-bottom', '24px'));
        const s24 = await readScrim();
        await page.evaluate(() => document.documentElement.style.removeProperty('--safe-area-inset-bottom'));
        assert.equal(s24.height, 120, `${tabName} safe=24 时 .scrim 高度应为 120px，实测 ${s24.height}px`);

        // 负例：改回 +132px ⇒ 高度变 196px（≠ 96px），必红
        const negH = await page.evaluate(() => {
          const el = document.querySelector('.scrim');
          el.style.height = 'calc(var(--nav-h) + var(--safe-bottom) + 132px)';
          const h = parseFloat(getComputedStyle(el).height);
          el.style.height = '';
          return h;
        });
        assert.equal(negH, 196, `${tabName} 负例未复现 +132px 高度：${negH}`);
      }
    });

    await t.test('102-A3 转换页 .scrim 保持 196px 与渐变停点 0px/24px/42px（深/浅两套）', async () => {
      await page.click('#tab-convert');
      await page.setInputFiles('#fileInput', [{
        name: 'scrim-102-check.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('# Scrim 102\n\nConvert tab keeps +132px scrim.\n'),
      }]);
      await page.locator('#results .result-row').first().waitFor({ state: 'visible', timeout: 10000 });
      const s0 = await readScrim();
      assert.equal(s0.tab, 'convert', `当前非转换页：${s0.tab}`);
      assert.equal(s0.height, 196, `转换页 safe=0 时 .scrim 高度应保持 196px，实测 ${s0.height}px`);

      await page.evaluate(() => document.documentElement.style.setProperty('--safe-area-inset-bottom', '24px'));
      const s24 = await readScrim();
      await page.evaluate(() => document.documentElement.style.removeProperty('--safe-area-inset-bottom'));
      assert.equal(s24.height, 220, `转换页 safe=24 时 .scrim 高度应保持 220px，实测 ${s24.height}px`);

      const tpl = fs.readFileSync(nodePath.join(ROOT, 'src', 'template.html'), 'utf8');
      const stops = [...tpl.matchAll(/--scrim-bg:\s*linear-gradient\(([^;]+)\);/g)].map((m) => m[1]);
      assert.equal(stops.length, 2, `深/浅两套 --scrim-bg 应各出现 1 次，实测 ${stops.length}`);
      for (const expr of stops) {
        assert.match(expr, /0px.*24px.*42px/, `--scrim-bg 停点偏离 0px/24px/42px：${expr}`);
      }
    });

    await t.test('102-A4 滚到底最后内容完整露出（深/浅 × 文件页末卡 / 设置页版本行，含负例）', async () => {
      await page.evaluate(async () => {
        const h = window.__doc2md.history;
        h.__reset();
        h.__setBackend('memory', { json: '' });
        await h.load();
        const now = Date.now();
        for (let i = 1; i <= 18; i++) {
          await h.append({
            name: `scrim-file-${String(i).padStart(2, '0')}.md`,
            uri: `content://card102/file-${i}`,
            bytes: 1024 + i,
            kind: 'md',
            createdAt: now - i * 1000,
          });
        }
        await h.refresh();
      });

      const checkBottomExposed = async (tabId, selector, label) => {
        await page.click(tabId);
        await page.waitForTimeout(80);
        const m = await page.evaluate((sel) => {
          window.scrollTo(0, document.documentElement.scrollHeight);
          const el = [...document.querySelectorAll(sel)].at(-1);
          const scrim = document.querySelector('.scrim');
          if (!el || !scrim) return null;
          const r = el.getBoundingClientRect();
          const s = scrim.getBoundingClientRect();
          return {
            top: +r.top.toFixed(1),
            bottom: +r.bottom.toFixed(1),
            scrimTop: +s.top.toFixed(1),
            innerH: window.innerHeight,
            scrollable: document.documentElement.scrollHeight > window.innerHeight,
          };
        }, selector);
        assert.ok(m, `${label} 缺少目标元素或 .scrim`);
        assert.equal(m.scrollable, true, `${label} 页面未产生可滚动高度`);
        assert.ok(m.top >= 0 && m.bottom <= m.innerH, `${label} 末项未完整在视口内：${JSON.stringify(m)}`);
        assert.ok(m.bottom <= m.scrimTop + 1, `${label} 末项被 .scrim 遮挡：bottom=${m.bottom} > scrimTop=${m.scrimTop}`);
      };

      for (const theme of ['dark', 'light']) {
        await page.evaluate((th) => { document.documentElement.dataset.theme = th; }, theme);
        await page.waitForTimeout(60);
        await checkBottomExposed('#tab-files', '#filesList .file-row', `${theme}/文件页`);
        await checkBottomExposed('#tab-settings', '#panel-settings .row', `${theme}/设置页`);
      }

      // 负例：把底部 padding-bottom 减到 0 ⇒ 两页末项均落入 .scrim 之下（bottom > scrimTop + 1）
      await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
      for (const [tabId, selector, label] of [
        ['#tab-files', '#filesList .file-row', '文件页'],
        ['#tab-settings', '#panel-settings .row', '设置页'],
      ]) {
        await page.click(tabId);
        await page.waitForTimeout(60);
        const neg = await page.evaluate((sel) => {
          const content = document.querySelector('.content');
          content.style.paddingBottom = '0px';
          window.scrollTo(0, document.documentElement.scrollHeight);
          const r = [...document.querySelectorAll(sel)].at(-1).getBoundingClientRect();
          const s = document.querySelector('.scrim').getBoundingClientRect();
          content.style.paddingBottom = '';
          return { bottom: +r.bottom.toFixed(1), scrimTop: +s.top.toFixed(1) };
        }, selector);
        assert.ok(neg.bottom > neg.scrimTop + 1, `${label} 负例未红：paddingBottom=0 后末项仍未越过 scrimTop：${JSON.stringify(neg)}`);
      }
    });

    await t.test('102-X1 docxAltFromName：descr 不去扩展名，仅 name 回落去已知图片扩展名（B021）', async () => {
      const mod = await import('../src/docx.js');
      assert.equal(typeof mod.docxAltFromName, 'function', 'src/docx.js 须导出 docxAltFromName');
      const { docxAltFromName } = mod;
      // descr 路径：绝不去扩展名
      assert.equal(docxAltFromName({ descr: 'Figure 3.1', name: 'pic.png' }), 'Figure 3.1');
      assert.equal(docxAltFromName({ descr: 'diagram.v2', name: 'pic.jpg' }), 'diagram.v2');
      assert.equal(docxAltFromName({ descr: 'photo.png', name: 'ignored.jpg' }), 'photo.png');
      // name 回落路径：只去已知图片扩展名（大小写不敏感）
      for (const [raw, want] of [
        ['photo.png', 'photo'],
        ['scan.JPEG', 'scan'],
        ['cover.jpg', 'cover'],
        ['anim.gif', 'anim'],
        ['hero.webp', 'hero'],
        ['vector.svg', 'vector'],
        ['fax.tif', 'fax'],
        ['archive.tiff', 'archive'],
        ['office.emf', 'office'],
        ['legacy.wmf', 'legacy'],
        ['Figure 3.1', 'Figure 3.1'],
        ['report.v2', 'report.v2'],
        ['notes.final', 'notes.final'],
        ['', ''],
      ]) {
        assert.equal(docxAltFromName({ descr: '  ', name: raw }), want, `name=${raw} 期望 ${want}`);
      }
    });

    await t.test('102-X2 extForContentType：补 svg+xml / x-emf / x-wmf 三映射，既有映射不变（B024）', async () => {
      const mod = await import('../src/docx.js');
      assert.equal(typeof mod.extForContentType, 'function', 'src/docx.js 须导出 extForContentType');
      const { extForContentType } = mod;
      for (const [ct, want] of [
        ['image/svg+xml', 'svg'],
        ['image/x-emf', 'emf'],
        ['image/x-wmf', 'wmf'],
        ['image/jpeg', 'jpg'],
        ['image/tiff', 'tif'],
        ['image/png', 'png'],
        ['image/webp', 'webp'],
        ['', 'png'],
      ]) {
        assert.equal(extForContentType(ct), want, `ct=${ct} 期望 ${want}`);
      }
    });

    await t.test('102-B137 BYO 设置区同块交互：未配置可展开可收起并回焦，已配置/已启用/清除/刷新状态一致', async () => {
      const p = await browser.newPage({ viewport: { width: 360, height: 800 }, hasTouch: true, colorScheme: 'dark' });
      try {
        await p.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded' });
        await p.click('#tab-settings');
        await p.waitForTimeout(80);

        // 同块结构：不再使用独立 <details id="byoDetails"> 与开关抢入口，改由 #byoPanel + #byoConfigBtn 协同
        const init = await p.evaluate(() => ({
          hasOldDetails: Boolean(document.getElementById('byoDetails')),
          hasPanel: Boolean(document.getElementById('byoPanel')),
          panelHidden: document.getElementById('byoPanel')?.hidden,
          hasConfigBtn: Boolean(document.getElementById('byoConfigBtn')),
          swChecked: document.getElementById('byoSwitch')?.getAttribute('aria-checked'),
          swExpanded: document.getElementById('byoSwitch')?.getAttribute('aria-expanded'),
          swControls: document.getElementById('byoSwitch')?.getAttribute('aria-controls'),
        }));
        assert.equal(init.hasOldDetails, false, '不应保留旧独立 <details id="byoDetails">');
        assert.equal(init.hasPanel, true, '缺少同块配置面板 #byoPanel');
        assert.equal(init.panelHidden, true, '初始未配置态 #byoPanel 应收起');
        assert.equal(init.hasConfigBtn, true, '缺少配置入口按钮 #byoConfigBtn');
        assert.equal(init.swChecked, 'false', '未配置态开关应为 off');
        assert.equal(init.swExpanded, 'false', '初始 aria-expanded 应为 false');
        assert.equal(init.swControls, 'byoPanel', 'aria-controls 应指向 byoPanel');

        // 未配置点开关 ⇒ 展开同块面板、提示先保存、开关保持 off
        await p.click('#byoSwitch');
        await p.waitForTimeout(60);
        const afterOpen = await p.evaluate(() => ({
          panelHidden: document.getElementById('byoPanel')?.hidden,
          swChecked: document.getElementById('byoSwitch')?.getAttribute('aria-checked'),
          swExpanded: document.getElementById('byoSwitch')?.getAttribute('aria-expanded'),
          status: document.getElementById('byoStatus')?.textContent?.trim() || '',
        }));
        assert.equal(afterOpen.panelHidden, false, '未配置点开关后应展开 #byoPanel');
        assert.equal(afterOpen.swChecked, 'false', '未配置点开关后 aria-checked 应仍为 false');
        assert.equal(afterOpen.swExpanded, 'true', '展开后 aria-expanded 应为 true');
        assert.match(afterOpen.status, /保存|端点/, '展开后应提示先保存端点和模型：' + afterOpen.status);

        // 再点同一开关 ⇒ 能收起且焦点回到 #byoSwitch（B137-A1 核验）
        await p.click('#byoSwitch');
        await p.waitForTimeout(60);
        const afterClose = await p.evaluate(() => ({
          panelHidden: document.getElementById('byoPanel')?.hidden,
          swExpanded: document.getElementById('byoSwitch')?.getAttribute('aria-expanded'),
          activeId: document.activeElement?.id || '',
        }));
        assert.equal(afterClose.panelHidden, true, '未配置再点同一开关应能收起 #byoPanel');
        assert.equal(afterClose.swExpanded, 'false', '收起后 aria-expanded 应回到 false');
        assert.equal(afterClose.activeId, 'byoSwitch', '收起后焦点应回到 #byoSwitch，实测：' + afterClose.activeId);

        // 通过 #byoConfigBtn 展开 → 填写并保存 → 开关可切换已启用/已配置未启用，刷新一致，清除回归未配置
        await p.click('#byoConfigBtn');
        await p.fill('#byoBase', 'http://127.0.0.1:11434/v1');
        await p.fill('#byoModel', 'llava');
        await p.click('#byoSave');
        await p.waitForTimeout(60);
        assert.equal(await p.locator('#byoSwitch').getAttribute('aria-checked'), 'false', '保存后未开开关前仍为 off');

        await p.click('#byoSwitch');
        await p.waitForTimeout(60);
        assert.equal(await p.locator('#byoSwitch').getAttribute('aria-checked'), 'true', '已配置后点开关应开启');
        assert.match(await p.locator('#byoSummary').innerText(), /已开启.*llava/, '开启后摘要应展示当前生效服务商/模型名称');

        await p.reload({ waitUntil: 'domcontentloaded' });
        await p.click('#tab-settings');
        assert.equal(await p.locator('#byoSwitch').getAttribute('aria-checked'), 'true', '刷新后已开启状态应保持');

        await p.click('#byoSwitch');
        await p.waitForTimeout(60);
        assert.equal(await p.locator('#byoSwitch').getAttribute('aria-checked'), 'false', '再次点开关应关闭');
        assert.match(await p.locator('#byoSummary').innerText(), /本地离线识别/, '关闭后摘要应回退本地离线识别');
        // 配置保留：无需重填可直接再开
        await p.click('#byoSwitch');
        await p.waitForTimeout(60);
        assert.equal(await p.locator('#byoSwitch').getAttribute('aria-checked'), 'true', '关闭后配置应保留，再点可直接开启');

        await p.click('#byoConfigBtn');
        await p.click('#byoClear');
        await p.waitForTimeout(60);
        assert.equal(await p.locator('#byoSwitch').getAttribute('aria-checked'), 'false', '清除后应回到 off');
        assert.equal(await p.evaluate(() => localStorage.getItem('doc2md-byo')), null, '清除后 localStorage 应为空');
      } finally {
        await p.close();
      }
    });

    await t.test('102-B138 BYO 服务商预设：7 项静态填充、Key 保留、可手改、不保存/不开启/零联网', async () => {
      const { byoEndpoint, BYO_PRESETS } = await import('../src/ocr-byo.js');
      assert.ok(Array.isArray(BYO_PRESETS) && BYO_PRESETS.length >= 7, '应导出至少 7 项静态 BYO_PRESETS');
      for (const p of BYO_PRESETS) {
        if (p.id === 'custom') continue;
        const base = `${p.scheme}://${p.host}${p.path || ''}`;
        assert.ok(byoEndpoint(base), `预设 ${p.id} 的 Base URL 未通过 byoEndpoint：${base}`);
      }

      const p = await browser.newPage({ viewport: { width: 360, height: 800 }, hasTouch: true, colorScheme: 'dark' });
      const extReqs = [];
      try {
        await p.route('**/*', (route) => {
          const url = route.request().url();
          if (new URL(url).origin === server.base) return route.continue();
          extReqs.push(url);
          return route.abort();
        });
        await p.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded' });
        await p.click('#tab-settings');
        await p.click('#byoConfigBtn');
        await p.waitForTimeout(60);

        const meta = await p.evaluate(() => {
          const btn = document.getElementById('byoPreset');
          const menu = document.getElementById('byoPresetMenu');
          const base = document.getElementById('byoBase');
          const model = document.getElementById('byoModel');
          const opts = menu ? [...menu.querySelectorAll('[role="option"]')].map((o) => ({ value: o.dataset.preset, text: o.textContent.trim() })) : [];
          return {
            exists: Boolean(btn && menu),
            tagName: btn?.tagName,
            value: btn?.dataset?.value,
            menuHidden: menu?.hidden,
            beforeBase: Boolean(btn && base && (btn.compareDocumentPosition(base) & Node.DOCUMENT_POSITION_FOLLOWING)),
            modelTag: model?.tagName,
            modelReadOnly: model?.readOnly,
            opts,
          };
        });
        assert.equal(meta.exists, true, '缺少自定义下拉 #byoPreset / #byoPresetMenu');
        assert.equal(meta.tagName, 'BUTTON', '#byoPreset 应为自定义下拉触发按钮（非原生 <select>）');
        assert.equal(meta.value, 'custom', '默认应选中 custom');
        assert.equal(meta.menuHidden, true, '初始下拉浮层应收起');
        assert.equal(meta.beforeBase, true, '#byoPreset 须位于 #byoBase 之前');
        assert.equal(meta.modelTag, 'INPUT', '#byoModel 须保持可编辑 <input>');
        assert.equal(meta.modelReadOnly, false, '#byoModel 不可只读');
        for (const label of ['自定义', 'DeepSeek', '通义千问', '智谱', 'OpenAI', 'OpenRouter', '本地 Ollama']) {
          assert.ok(meta.opts.some((o) => o.text.includes(label)), `预设下拉缺少「${label}」`);
        }

        const pickPreset = async (id) => {
          await p.click('#byoPreset');
          assert.equal(await p.evaluate(() => document.getElementById('byoPresetMenu').hidden), false, '点击触发框应展开浮层');
          await p.click(`#byoPresetMenu [data-preset="${id}"]`);
          assert.equal(await p.evaluate(() => document.getElementById('byoPresetMenu').hidden), true, '选中选项后浮层应自动收起');
        };

        // 点击外部区域关闭浮层
        await p.click('#byoPreset');
        assert.equal(await p.evaluate(() => document.getElementById('byoPresetMenu').hidden), false, '点击触发框应展开浮层');
        await p.click('#byoSummary');
        assert.equal(await p.evaluate(() => document.getElementById('byoPresetMenu').hidden), true, '点击外部区域应关闭浮层');

        // 先填 Key，选 DeepSeek ⇒ 自动填 Base URL + deepseek-flash（非 deepseek-v4-pro），Key 不动
        await p.fill('#byoKey', 'sk-keep-my-key');
        await pickPreset('deepseek');
        const ds = await p.evaluate(() => ({
          base: document.getElementById('byoBase').value,
          model: document.getElementById('byoModel').value,
          key: document.getElementById('byoKey').value,
          label: document.getElementById('byoPresetLabel').textContent.trim(),
          stored: localStorage.getItem('doc2md-byo'),
          sw: document.getElementById('byoSwitch').getAttribute('aria-checked'),
        }));
        assert.equal(ds.label, 'DeepSeek', '触发框文案应更新为 DeepSeek');
        assert.equal(ds.base, 'https://api.deepseek.com', 'DeepSeek Base URL 不符：' + ds.base);
        assert.equal(ds.model, 'deepseek-flash', 'DeepSeek Vision 模型应为 deepseek-flash：' + ds.model);
        assert.equal(ds.key, 'sk-keep-my-key', '选预设不得清空或覆盖 Key');
        assert.equal(ds.stored, null, '选预设不得自动写入 localStorage');
        assert.equal(ds.sw, 'false', '选预设不得自动开启开关');

        // 选本地 Ollama ⇒ 必须是 http://127.0.0.1:11434/v1（不能用 localhost）
        await pickPreset('ollama');
        assert.equal(await p.locator('#byoBase').inputValue(), 'http://127.0.0.1:11434/v1', 'Ollama 预设须使用 127.0.0.1 回环 IP');

        // 手改 Model 后选「自定义」⇒ 保留当前内容不清空
        await p.fill('#byoModel', 'my-custom-vision');
        await pickPreset('custom');
        assert.equal(await p.locator('#byoBase').inputValue(), 'http://127.0.0.1:11434/v1', '选自定义应保留 Base URL');
        assert.equal(await p.locator('#byoModel').inputValue(), 'my-custom-vision', '选自定义应保留手改 Model');
        assert.equal(await p.locator('#byoKey').inputValue(), 'sk-keep-my-key', '选自定义应保留 Key');
        assert.equal(await p.evaluate(() => localStorage.getItem('doc2md-byo')), null, '全程不得写入 localStorage');
        assert.deepEqual(extReqs, [], '选预设与手改全程不得发起任何外域网络请求');
      } finally {
        await p.close();
      }
    });
  } finally {
    try { await browser?.close(); } finally { await server.close(); }
  }
});

// 卡 103：只替换识别结果，文件嗅探、转换器、PDF 选页和 UI 走实际路径。
test('卡 103：OCR 疑似哈希与校验值提示', async (t) => {
  const server = await startServer(ROOT);
  t.after(() => server.close());
  const browser = await launchBrowser(await loadPlaywright());
  t.after(() => browser.close());
  const page = await browser.newPage({ serviceWorkers: 'block' });
  await page.goto(server.base);
  const hex = n => 'aB09'.repeat(Math.ceil(n / 4)).slice(0, n);
  const png = fs.readFileSync(nodePath.join(DATA, 'sample.png'));
  await page.evaluate(() => {
    window.Tesseract = {
      createWorker: async () => ({
        setParameters: async () => {},
        recognize: async () => {
          window.ocrCalls++;
          return { data: window.ocrQueue.shift() };
        },
      }),
    };
  });
  const convert = async (name, bytes, queue = []) => {
    const { result, calls } = await page.evaluate(async ({ name, bytes, queue }) => {
      window.ocrQueue = queue;
      window.ocrCalls = 0;
      const result = await window.__doc2md.convert(new File([bytes], name));
      return { result, calls: window.ocrCalls };
    }, { name, bytes: new Uint8Array(bytes), queue });
    assert.equal(result.error, undefined, name);
    assert.equal(result.meta.truncated, false);
    assert.equal(calls, queue.length, name + ' OCR 调用次数');
    const keys = ['backend', 'elapsedMs', 'integrity', 'name', 'size', 'truncated', 'type', 'warnings'];
    if (name.endsWith('.xlsx')) keys.push('scan');
    assert.deepEqual(Object.keys(result.meta).sort(), keys.sort());
    return result;
  };
  const image = async (text, queue = [{ text, confidence: 98 }], backend = 'tesseract') => {
    const { markdown, meta } = await convert('sample.png', png, queue);
    assert.equal(meta.backend, backend);
    assert.equal(markdown, text);
    return meta.warnings;
  };
  const checkNotice = (warnings, count, prior = []) => {
    assert.equal(warnings.length, prior.length + 1, JSON.stringify(warnings));
    assert.deepEqual(warnings.slice(0, -1), prior);
    const note = warnings.at(-1);
    assert.ok(note.length <= 200);
    assert.ok(note.includes('检测到 ' + count + ' 个疑似哈希/校验值'));
    assert.match(note, /OCR 可能改错字符，建议与原文核对/);
    assert.doesNotMatch(note, /[0-9a-f]{32}/i);
  };

  await t.test('A1/A4 32、40、56、64、96、128 及非标准长度，行边界、空格、中文标点与重复计数', async () => {
    const text = [hex(32), hex(40) + ' ' + hex(56), '【' + hex(64) + '】，' + hex(96),
      hex(128), hex(33), hex(32)].join('\n');
    checkNotice(await image(text), 8);
  });
  await t.test('A1 纯数字、纯字母、31 位、非 hex、嵌入标识符及普通中英文均不报', async () => {
    for (const text of ['1234'.repeat(16), 'aBcdef'.repeat(8), hex(31), hex(18) + 'O' + hex(20),
      'z' + hex(64), hex(64) + 'G', '_' + hex(32), '识别普通中文文本'.repeat(8), 'longEnglishWord'.repeat(5)]) {
      assert.deepEqual(await image(text), [], text);
    }
  });
  const misread = '2cf24dba5fb0a30e26e83b2ac5b9e29e1bl61e5c1fa7425e73043362938b9824';
  await t.test('A1-b 真机 SHA-256 第 35 位误识为 l，只提示，不纠正正文', async () => {
    checkNotice(await image('REAL SHA-256 (hello)\n\n' + misread + '\n\nlength = 64'), 1);
    assert.deepEqual(await image(misread), []);
  });
  await t.test('A1-b 标签前后 200 字符或相邻非空行，覆盖全部形近字符及串首尾', async () => {
    for (const c of 'lIOoSsGZz¢€') {
      checkNotice(await image('sha256 ' + c + hex(62) + 'O'), 1);
    }
    const pad = ' '.repeat(193);
    checkNotice(await image('SHA 256' + pad + misread), 1);
    checkNotice(await image(misread + pad + 'sHa-256'), 1);
    const far = 'x'.repeat(220);
    checkNotice(await image('SHA256 ' + far + '\n \n' + misread), 1);
    checkNotice(await image(misread + '\n\n' + far + ' SHA-256'), 1);
    assert.deepEqual(await image('SHA-256 ' + pad + misread + pad + ' SHA 256'), []);
    assert.deepEqual(await image('SHA256\n' + far + '\n' + misread), []);
  });
  await t.test('A1-b 拒绝长度越界、超额或未知字符、纯数字与纯字母', async () => {
    for (const token of [misread.slice(1), misread + 'a', '¢' + misread, misread + '€',
      hex(61) + 'lOZ', hex(63) + 'Q', hex(63) + 'g', '1'.repeat(64), 'a'.repeat(64),
      '1'.repeat(63) + 'O', 'a'.repeat(63) + '€', 'a'.repeat(63) + 'l']) {
      assert.deepEqual(await image('SHA-256: ' + token), [], token);
    }
  });
  await t.test('A2 保留低置信度提示，只统计重试后选定的文本', async () => {
    const low = { text: hex(40), confidence: 50 };
    checkNotice(await image(low.text, [low, { text: hex(64), confidence: 20 }]), 1,
      ['OCR 置信度较低（50%），结果可能不准确']);
    assert.deepEqual(await image('clear', [low, { text: 'clear', confidence: 98 }]), []);
  });
  await t.test('A2 结果卡 .warnings 可见且只显示一次核对建议', async () => {
    await page.evaluate(text => { window.ocrQueue = [{ text, confidence: 98 }]; }, hex(32));
    await page.setInputFiles('#fileInput', nodePath.join(DATA, 'sample.png'));
    await page.locator('#results .result-row').first().waitFor();
    const notices = page.locator('#results .warnings');
    assert.equal(await notices.count(), 1);
    assert.ok(await notices.isVisible());
    checkNotice(await notices.allInnerTexts(), 1);
  });

  await t.test('A1-b/A2 同一结果中 11 个严格命中和 5 个近似命中，界面只提示一次共 16 个', async () => {
    const text = Array.from({ length: 16 }, (_, i) => 'SHA-256: ' + (i < 5 ? misread : hex(64))).join('\n');
    await page.evaluate(text => { window.ocrQueue = [{ text, confidence: 98 }]; }, text);
    const rows = page.locator('#results .result-row');
    const row = rows.nth(await rows.count());
    await page.setInputFiles('#fileInput', nodePath.join(DATA, 'sample.png'));
    await row.waitFor();
    checkNotice(await row.locator('.warnings').allInnerTexts(), 16);
    assert.equal(await row.locator('textarea.md').inputValue(), text);
  });
  // 第一页真文本层，后续短文本页由既有质量门送 OCR。
  const print = await browser.newPage();
  const pdf = async texts => {
    const layers = [hex(64), ...texts.map(() => 'x')];
    await print.setContent('<style>body{font:10px sans-serif}div+div{break-before:page}</style>' +
      layers.map(s => '<div>' + s + '</div>').join(''));
    const bytes = await print.pdf({ width: '7in', height: '2in' });
    const { markdown, meta } = await convert('mixed.pdf', bytes, texts.map(text => ({ text })));
    assert.equal(meta.backend, texts.length ? 'tesseract' : 'pdfjs');
    assert.equal(markdown, [layers[0], ...texts].map((s, i) =>
      '<!-- page ' + (i + 1) + '/' + layers.length + ' -->\n\n' + s).join('\n\n'));
    return meta.warnings;
  };
  const pdfNote = n => '书中有 ' + n + ' 页无有效文本层，已用 OCR 识别（结果可能有误差）';
  await t.test('A3 纯文本层 PDF 含 64 位 hex 不报', async () => {
    assert.deepEqual(await pdf([]), []);
  });
  await t.test('A3 混合 PDF 仅文本层含 hex 不报', async () => {
    assert.deepEqual(await pdf(['plain OCR']), [pdfNote(1)]);
  });
  await t.test('A3 混合 PDF 两页各一串只计 OCR 页', async () => {
    checkNotice(await pdf([hex(32)]), 1, [pdfNote(1)]);
  });
  await t.test('A4 混合 PDF 多个 OCR 页合计只追加一条', async () => {
    checkNotice(await pdf([hex(40), hex(64) + ' ' + hex(128)]), 3, [pdfNote(2)]);
  });
  await t.test('A3 TXT、HTML、DOCX、XLSX 正文含 hex 均不报', async () => {
    const { buildZip } = await import('./lib/zipio.mjs');
    const office = ext => {
      const parts = readZip(fs.readFileSync(nodePath.join(DATA, 'sample.' + ext)));
      const token = 'DOC2MD-' + ext.toUpperCase() + '-OK-2026';
      for (const part of parts) {
        if (part.data.includes(token)) part.data = Buffer.from(part.data.toString().replace(token, hex(64)));
      }
      return buildZip(parts);
    };
    for (const [ext, bytes] of [['txt', Buffer.from(hex(64))], ['html', Buffer.from('<p>' + hex(64) + '</p>')],
      ['docx', office('docx')], ['xlsx', office('xlsx')]]) {
      const { markdown, meta } = await convert('sample.' + ext, bytes);
      assert.ok(markdown.includes(hex(64)), ext);
      assert.deepEqual(meta.warnings, [], ext);
    }
  });
  await t.test('A3 BYO 成功结果原样保留，按内容提示', async () => {
    await page.evaluate(() => {
      const byId = id => document.getElementById(id);
      byId('byoBase').value = location.origin + '/v1';
      byId('byoModel').value = 'vision';
      byId('byoSave').click();
      byId('byoSwitch').click();
      window.confirm = () => true;
    });
    let content = '**' + hex(64) + '**';
    await page.route(server.base + '/v1/chat/completions', route =>
      route.fulfill({ json: { choices: [{ message: { content } }] } }));
    checkNotice(await image(content, [], 'byo'), 1);
    content = 'ordinary text';
    assert.deepEqual(await image(content, [], 'byo'), []);
  });
});

test('卡 104：发版前发布卫生（B071 关 Android Auto Backup + B070 删首启写盘自测）', async (t) => {
  const MAIN = nodePath.join(ROOT, 'android', 'app', 'src', 'main');
  const MANIFEST = nodePath.join(MAIN, 'AndroidManifest.xml');
  const JAVA = nodePath.join(MAIN, 'java', 'io', 'github', 'sakuraqqq', 'doc2md', 'Doc2mdNativePlugin.java');

  const checkBackupManifest = (rawXml) => {
    const xml = rawXml.replace(/<!--[\s\S]*?-->/g, '');
    const appTag = xml.match(/<application\b[^>]*>/)?.[0] || '';
    const errors = [];
    if (!appTag) errors.push('缺少 <application> 标签');
    if (!/\bandroid:allowBackup\s*=\s*"false"/.test(appTag)) errors.push('<application> 未声明 android:allowBackup="false"');
    if (/\ballowBackup\s*=\s*"true"/i.test(xml)) errors.push('manifest 仍含 allowBackup="true"');
    if (/\bandroid:dataExtractionRules\s*=/.test(xml)) errors.push('manifest 不应新增 android:dataExtractionRules');
    if (/\bandroid:fullBackupContent\s*=/.test(xml)) errors.push('manifest 不应新增 android:fullBackupContent');
    return errors;
  };

  const checkSelftestRemoved = (javaSrc) => {
    const errors = [];
    for (const token of ['SELFTEST', 'PREF_SELFTEST_DONE', 'doc2md-native-selftest', 'runSelftestOnce', 'SharedPreferences']) {
      if (javaSrc.includes(token)) errors.push(`Doc2mdNativePlugin.java 仍含禁用残留：${token}`);
    }
    const loadMatch = javaSrc.match(/public\s+void\s+load\s*\(\s*\)\s*\{([\s\S]*?)\n\s{4}\}/);
    if (!loadMatch) {
      errors.push('缺少 public void load()');
    } else if (/writeTextToDownloads|new Output\(|runSelftestOnce/.test(loadMatch[1])) {
      errors.push('load() 内仍包含写盘/自测调用');
    }
    if (!/@PluginMethod\s+public\s+void\s+echo\s*\(\s*PluginCall\s+call\s*\)/.test(javaSrc)) {
      errors.push('Doc2mdNativePlugin.java 缺少保留的 @PluginMethod public void echo(PluginCall call)');
    }
    return errors;
  };

  await t.test('104-B071-A1 AndroidManifest.xml 关闭 allowBackup 且无备份迁移规则（含负例必红）', () => {
    const raw = fs.readFileSync(MANIFEST, 'utf8');
    assert.deepEqual(checkBackupManifest(raw), [], 'B071-A1 manifest 校验失败');

    // 负例必红：改回 true 或删掉属性必须检出
    const negTrue = raw.replace(/android:allowBackup\s*=\s*"[^"]*"/, 'android:allowBackup="true"');
    assert.ok(checkBackupManifest(negTrue).length > 0, '负例失效：allowBackup="true" 未被拦截');
    const negMissing = raw.replace(/\s*android:allowBackup\s*=\s*"[^"]*"/, '');
    assert.ok(checkBackupManifest(negMissing).length > 0, '负例失效：缺少 allowBackup 未被拦截');
  });

  await t.test('104-B070-A1 Doc2mdNativePlugin.java 删除首启写盘自测分支与残余符号，保留 echo()（含负例必红）', () => {
    const java = fs.readFileSync(JAVA, 'utf8');
    assert.deepEqual(checkSelftestRemoved(java), [], 'B070-A1 Java 校验失败');

    // 负例必红：回填自测标识或删掉 echo() 必须检出
    assert.ok(checkSelftestRemoved(java + '\n// PREF_SELFTEST_DONE').length > 0, '负例失效：回填 PREF_SELFTEST_DONE 未被拦截');
    const negNoEcho = java.replace(/public\s+void\s+echo\s*\(/, 'public void echoRemoved(');
    assert.ok(checkSelftestRemoved(negNoEcho).length > 0, '负例失效：删除 echo() 未被拦截');
  });
});

test('卡 105 复制和保存提示、xlsx 格内换行、Android 退后台', async (t) => {
  const server = await startServer(ROOT);
  let browser;
  try {
    browser = await launchBrowser(await loadPlaywright());
    const withPage = async (run) => {
      const page = await browser.newPage({ reducedMotion: 'reduce' });
      try {
        await page.addInitScript(() => {
          const probe = window.card105 = { events: {}, attempts: 0, exits: 0 };
          window.Capacitor = {
            getPlatform: () => 'android',
            Plugins: {
              App: {
                // Android 注入的原生桥同步返回句柄，079-5 另测 Promise 形态。
                addListener(event, listener) {
                  probe.events[event] = listener;
                  return { async remove() { delete probe.events[event]; } };
                },
                async exitApp() { probe.exits++; },
                async minimizeApp() {
                  if (++probe.attempts === 1) throw new Error('test failure');
                },
              },
              Doc2mdNative: {},
            },
          };
        });
        await page.goto(server.base + '/index.html');
        await run(page);
      } finally {
        await page.close();
      }
    };
    const MB = 1024 * 1024;
    const external = { name: 'original.md', text: 'preview', truncated: true, size: 8 * MB };
    const tooLarge = '超过复制上限 1 MB，请用「下载原文」导出完整文件';
    const status = (page) => page.locator('#mdViewerStatus').textContent();
    await t.test('105-1 原生超限优先使用 bytes，其次可信大小，未知时不报前缀大小', () => withPage(async (page) => {
      for (const [bytes, sizeKnown, prefix] of [[2.5 * MB, true, '文件 2.50 MB，'], [undefined, true, '文件 8.00 MB，'], [undefined, false, '']]) {
        await page.evaluate((bytes) => {
          window.Capacitor.Plugins.Doc2mdNative.copyPendingOriginal = async () => ({ copied: false, reason: 'too_large', bytes });
        }, bytes);
        await openExternalInPage(page, { ...external, sizeKnown, truncated: !bytes });
        await page.click('#mdViewerCopy');
        assert.equal(await status(page), prefix + tooLarge);
      }
    }));
    await t.test('105-2 页面截断复制沿用可信大小与下载出口', () => withPage(async (page) => {
      for (const sizeKnown of [true, false]) {
        await openExternalInPage(page, { ...external, sizeKnown });
        await page.click('#mdViewerCopy');
        assert.equal(await page.textContent('#toast'), (sizeKnown ? '文件 8.00 MB，' : '') + tooLarge);
      }
    }));
    await t.test('105-3 文件页截断复制与原文提示指向已保存原文件', () => withPage(async (page) => {
      await page.evaluate(async (bytes) => {
        window.Capacitor.Plugins.Doc2mdNative.readContentUri = async () =>
          ({ ok: true, text: 'preview', truncated: true, bytes: 7 });
        const h = window.__doc2md.history;
        h.__reset();
        h.__setBackend('memory', { json: '' });
        await h.load();
        await h.append({ name: 'saved.md', uri: 'content://media/results/saved', bytes, kind: 'md' });
        await h.refresh();
      }, 9 * MB);
      await page.click('#tab-files');
      await page.click('#filesList .file-main');
      assert.equal(await page.isVisible('#mdViewerDownload'), false);
      await page.click('#mdViewerCopy');
      assert.equal(await page.textContent('#toast'), '文件 9.00 MB，超过复制上限 1 MB，请从已保存原文件打开');
      await page.click('#mdViewerRaw');
      const raw = await page.textContent('#mdViewerBody');
      assert.match(raw, /从已保存原文件打开/);
      assert.doesNotMatch(raw, /下载原文/);
    }));
    await t.test('105-4 savePendingOriginal 无 URI 时在原分支拒绝并返回结构化码', () => {
      const java = fs.readFileSync(nodePath.join(ROOT, 'android/app/src/main/java/io/github/sakuraqqq/doc2md/Doc2mdNativePlugin.java'), 'utf8');
      const method = java.match(/public void savePendingOriginal\([^]*?\n    }/)?.[0] || '';
      const missing = method.match(/if\s*\(uri == null\)\s*\{([^}]+)}/)?.[1] || '';
      assert.match(missing, /call\.reject\(AppLanguage\.text\(getActivity\(\), R\.string\.expired\),\s*"no_pending_file"\);\s*return;/);
      assert.doesNotMatch(method, /no pending file/);
    });
    await t.test('105-5 原文再次保存失效与未知保存错误均可见且不显示内部消息', () => withPage(async (page) => {
      await openExternalInPage(page, { ...external, truncated: false });
      await page.evaluate(() => {
        const plugin = window.Capacitor.Plugins.Doc2mdNative;
        let saved = false;
        plugin.savePendingOriginal = async () => {
          if (saved) throw Object.assign(new Error('no pending file'), { code: 'no_pending_file' });
          saved = true;
          return { bytes: 7, filename: 'original.md' };
        };
        plugin.saveText = async () => { throw new Error('internal detail'); };
      });
      await page.click('#mdViewerDownload');
      assert.match(await status(page), /已保存原文/);
      await page.click('#mdViewerDownload');
      assert.equal(await status(page), '保存失败：文件已失效，请重新打开后再下载');
      await page.evaluate(() => { delete window.Capacitor.Plugins.Doc2mdNative.savePendingOriginal; });
      await page.click('#mdViewerDownload');
      assert.equal(await status(page), '保存失败，请检查存储空间后重试');
      assert.equal(await page.textContent('#toast'), await status(page));
    }));
    for (const backend of ['xlsx-self', 'read-excel-file']) {
      await t.test('105-6 ' + backend + ' 格内换行经真实转换与预览后仍在同一格', () => withPage(async (page) => {
        const parts = g8Parts({ dim: 'A1:C2', cellXfs: backend === 'xlsx-self' });
        const rows = xlsxRow(1, [['A1', 'LF'], ['B1', 'CRLF'], ['C1', 'CR']]) +
          xlsxRow(2, [['A2', 'one\ntwo'], ['B2', 'one\r\ntwo'], ['C2', 'a|b\rc  \td']]);
        parts['xl/worksheets/sheet1.xml'] = parts['xl/worksheets/sheet1.xml'].replace(g8SheetRows(), rows);
        const result = await page.evaluate(async (parts) => {
          const F = window.fflate;
          const zip = F.zipSync(Object.fromEntries(Object.entries(parts).map(([name, xml]) => [name, F.strToU8(xml)])));
          const r = await window.__doc2md.convert(new File([zip], 'lines.xlsx'));
          const calls = [];
          // marked 的 parse 是只读 getter。在本页的副本上包装，仍调用原函数。
          window.marked = { ...window.marked };
          for (const [lib, key] of [[window.marked, 'parse'], [window.DOMPurify, 'sanitize']]) {
            const fn = lib[key];
            lib[key] = function (...args) { calls.push(key); return fn.apply(this, args); };
          }
          window.__doc2md.openExternal({ name: 'lines.md', text: r.markdown });
          const table = document.querySelector('#mdViewerBody table');
          const cells = [...table.querySelectorAll('td')].map((td) => [td.innerText, td.querySelectorAll('br').length]);
          return { backend: r.meta.backend, md: r.markdown, calls, rows: table.rows.length, cells };
        }, parts);
        assert.equal(result.backend, backend);
        assert.ok(result.md.includes('| one<br>two | one<br>two | a\\|b<br>c d |'), result.md);
        assert.ok(result.calls.includes('parse') && result.calls.includes('sanitize'), result.calls.join(', '));
        assert.equal(result.rows, 2);
        assert.deepEqual(result.cells, [['one\ntwo', 1], ['one\ntwo', 1], ['a|b\nc d', 1]]);
      }));
    }
    await t.test('105-7 Android 逐层返回、退后台失败可重试、回前台保留列表并可再次返回', () => withPage(async (page) => {
      await page.setInputFiles('#fileInput', { name: 'keep.txt', mimeType: 'text/plain', buffer: Buffer.from('keep') });
      await page.click('#results .row-menu-btn');
      const back = () => page.evaluate(() => window.card105.events.backButton({}));
      await back();
      assert.equal(await page.isVisible('#actionSheet'), false);
      await page.click('#tab-files');
      await page.click('#filesSearchBtn');
      await openExternalInPage(page, external);
      await page.evaluate(() => document.querySelector('#resultErrorDialog').showModal());
      for (const sel of ['#resultErrorDialog', '#mdViewer', '#searchPage']) {
        assert.equal(await page.isVisible(sel), true);
        await back();
        assert.equal(await page.isVisible(sel), false);
      }
      await back();
      assert.equal(await page.isVisible('#results .result-row'), true);
      assert.equal(await page.evaluate(() => window.card105.attempts), 0);
      await back();
      assert.match(await page.textContent('#status'), /退.*后台失败，请重试/);
      const counts = await page.evaluate(() => {
        const p = window.card105;
        const press = () => p.events.backButton({});
        press(); press();
        const retry = p.attempts;
        p.events.appStateChange({ isActive: false });
        p.events.appStateChange({ isActive: true });
        press(); press();
        return [retry, p.attempts, p.exits];
      });
      assert.deepEqual(counts, [2, 3, 0]);
      assert.match(await page.textContent('#results'), /keep\.txt/);
    }));
  } finally {
    try { await browser?.close(); } finally { await server.close(); }
  }
});

test('卡 107 批量保存附件与历史预览收口（B143/B134/B135）', async (t) => {
  const server = await startServer(ROOT);
  let browser;
  try {
    browser = await launchBrowser(await loadPlaywright());
    const makePage = async (opts = {}) => {
      const page = await browser.newPage({ reducedMotion: 'reduce' });
      if (opts.native !== false) {
        await page.addInitScript((cfg) => {
          const probe = window.card107 = {
            saves: [],
            zips: [],
            haptics: 0,
            copyPendingCalls: 0,
            savePendingCalls: 0,
            writtenOriginals: [],
            clipboard: null,
            pendingText: null,
            pendingMode: 'ok',
          };
          let binCur = null;
          const native = {
            async saveText({ filename, text, mime }) {
              const id = probe.saves.length + 1;
              probe.saves.push({ filename, text, mime });
              return { filename, bytes: new TextEncoder().encode(String(text || '')).length, uri: 'content://media/card107/' + id };
            },
            async haptic() { probe.haptics += 1; },
            async copyPendingOriginal() {
              probe.copyPendingCalls += 1;
              return { copied: false, reason: 'no_pending' };
            },
            async savePendingOriginal() {
              probe.savePendingCalls += 1;
              if (probe.pendingMode === 'no_pending') {
                throw Object.assign(new Error('no pending file'), { code: 'no_pending_file' });
              }
              const raw = String(probe.pendingText || '');
              const bytes = new TextEncoder().encode(raw).length;
              const outBytes = probe.pendingMode === 'short' ? Math.max(0, bytes - 1) : bytes;
              probe.writtenOriginals.push({ filename: 'ext-check.md', text: raw, bytes: outBytes });
              return { filename: 'ext-check.md', bytes: outBytes };
            },
          };
          if (cfg.binary !== false) {
            native.beginBinary = async ({ filename, mime }) => {
              binCur = { filename, mime, chunks: [] };
            };
            native.appendBinary = async ({ data }) => {
              if (!binCur) throw new Error('binary not started');
              binCur.chunks.push(data);
            };
            native.endBinary = async ({ commit }) => {
              const cur = binCur;
              binCur = null;
              if (!commit || !cur) return { ok: false };
              const parts = cur.chunks.map((b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
              const total = parts.reduce((n, p) => n + p.length, 0);
              const bytes = new Uint8Array(total);
              let off = 0;
              for (const p of parts) { bytes.set(p, off); off += p.length; }
              const id = probe.zips.length + 1;
              probe.zips.push({ filename: cur.filename, mime: cur.mime, bytes: Array.from(bytes) });
              return { filename: cur.filename, bytes: total, uri: 'content://media/card107/zip-' + id };
            };
          }
          window.Capacitor = {
            getPlatform: () => 'android',
            Plugins: { Doc2mdNative: native },
          };
        }, { binary: opts.binary !== false });
      }
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      if (opts.native !== false) {
        await page.evaluate(async () => {
          const h = window.__doc2md.history;
          h.__reset();
          h.__setBackend('memory', { json: '' });
          await h.load();
        });
      }
      return page;
    };

    const withPage = async (opts, run) => {
      const page = await makePage(opts);
      try { return await run(page); } finally { await page.close(); }
    };

    // 合成最小 DOCX（支持 png / wmf 等扩展名与 MIME）
    const makeDocxInPage = async (page, spec) => {
      return page.evaluate((s) => {
        const F = window.fflate;
        const rawBytes = Uint8Array.from(atob(s.b64), (c) => c.charCodeAt(0));
        const entries = {};
        for (const [k, v] of Object.entries(s.parts)) {
          entries[k] = v === '(BIN)' ? rawBytes : F.strToU8(v);
        }
        return Array.from(F.zipSync(entries));
      }, spec);
    };

    const pngDocxSpec = () => {
      const parts = i2DocxParts([{ rid: 'rId11', target: 'media/image1.png', name: 'pic1.png', descr: '图一' }]);
      parts['word/media/image1.png'] = '(BIN)';
      return { parts, b64: I2_PNG_B64 };
    };

    // 合成最小 Placeable WMF 字节（含魔数 0x9AC6CDD7，仅用于测试附件透传，非真实用户内容）
    const SYNTH_WMF_B64 = Buffer.from([
      0xd7, 0xcd, 0xc6, 0x9a, 0x00, 0x00, 0x00, 0x00,
      0x00, 0x00, 0x10, 0x00, 0x10, 0x00, 0x60, 0x00,
      0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00,
      0x09, 0x00, 0x00, 0x03, 0x0c, 0x00, 0x00, 0x00,
    ]).toString('base64');

    const wmfDocxSpec = () => {
      const parts = i2DocxParts([{ rid: 'rId11', target: 'media/image1.wmf', name: 'formula1.wmf', descr: '公式一' }]);
      parts['[Content_Types].xml'] = parts['[Content_Types].xml'].replace(
        '<Default Extension="png" ContentType="image/png"/>',
        '<Default Extension="wmf" ContentType="image/x-wmf"/>'
      );
      parts['word/media/image1.wmf'] = '(BIN)';
      return { parts, b64: SYNTH_WMF_B64 };
    };

    await t.test('107-1 B143 按钮文案「全部保存」与内嵌优先批量保存（小 PNG DOCX + 纯文本，0 断链、单次震动、纯文本回归）', () => withPage({}, async (page) => {
      const btnText = (await page.locator('#batchSave').textContent()).trim();
      assert.equal(btnText, '全部保存', '批量保存按钮文案应为「全部保存」，实际：' + JSON.stringify(btnText));

      const pngDocx = Buffer.from(await makeDocxInPage(page, pngDocxSpec()));
      await page.setInputFiles('#fileInput', [
        { name: 'pic-small.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: pngDocx },
        { name: 'plain-note.txt', mimeType: 'text/plain', buffer: Buffer.from('# 纯文本\n\n无图内容\n') },
      ]);
      await page.waitForFunction(() => document.querySelectorAll('#results .result-row').length === 2, null, { timeout: 15000 });
      await page.click('#selectAllBtn');
      await page.evaluate(() => { window.card107.haptics = 0; });
      await page.click('#batchSave');
      await page.waitForFunction(() => window.card107.saves.length === 2, null, { timeout: 10000 });

      const out = await page.evaluate(() => ({
        saves: window.card107.saves,
        zips: window.card107.zips,
        haptics: window.card107.haptics,
        status: document.getElementById('status').textContent,
        statusErr: document.getElementById('status').classList.contains('error'),
      }));
      assert.equal(out.zips.length, 0, '小 PNG DOCX 应优先内嵌 md，不应走 zip');
      assert.equal(out.haptics, 1, '批量保存应只震动 1 次（093 防连震），实际：' + out.haptics);
      assert.equal(out.statusErr, false, '正常内嵌批量保存不应报错误态：' + out.status);
      const picMd = out.saves.find((s) => s.filename === 'pic-small.md');
      const plainMd = out.saves.find((s) => s.filename === 'plain-note.md');
      assert.ok(picMd, '缺少 pic-small.md');
      assert.ok(plainMd, '缺少 plain-note.md');
      assert.ok(picMd.text.includes('](data:image/png;base64,' + I2_PNG_B64 + ')'), '带图 DOCX 应已内嵌 data URI：' + picMd.text);
      assert.equal(/\]\(assets\//.test(picMd.text), false, '内嵌 md 不得残留 assets/ 断链：' + picMd.text);
      assert.match(out.status, /内嵌/, '汇总应区分内嵌 md：' + out.status);

      // 纯文本回归（044/060 汇总语义不变）
      const pure = await page.evaluate(async () => {
        window.card107.saves.length = 0;
        window.card107.haptics = 0;
        const res = await window.__doc2md.__saveAllArtifacts([
          { text: '# a\n', fileName: 'p1.txt' },
          { text: '# b\n', fileName: 'p2.txt' },
        ]);
        return { res, status: document.getElementById('status').textContent, haptics: window.card107.haptics };
      });
      assert.equal(pure.res.ok, 2);
      assert.equal(pure.res.failed, 0);
      assert.equal(pure.status, '已保存 2 个 .md 到「下载/WenZhuanMD」');
      assert.equal(pure.haptics, 1);
    }));

    await t.test('107-2 B143 超限 / WMF 不可内嵌 / 内嵌失败自动回落 zip + 缺图失败可见（零 TypeError）', () => withPage({}, async (page) => {
      const pngDocx = Buffer.from(await makeDocxInPage(page, pngDocxSpec()));
      const wmfDocx = Buffer.from(await makeDocxInPage(page, wmfDocxSpec()));
      await page.setInputFiles('#fileInput', [
        { name: 'wmf-sample.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: wmfDocx },
        { name: 'plain-b.txt', mimeType: 'text/plain', buffer: Buffer.from('纯文本 B\n') },
      ]);
      await page.waitForFunction(() => document.querySelectorAll('#results .result-row').length === 2, null, { timeout: 15000 });
      await page.click('#selectAllBtn');
      await page.evaluate(() => { window.card107.haptics = 0; });
      await page.click('#batchSave');
      await page.waitForFunction(() => window.card107.saves.length === 1 && window.card107.zips.length === 1, null, { timeout: 10000 });

      const wmfCheck = await page.evaluate((expectWmfB64) => {
        const F = window.fflate;
        const z = window.card107.zips[0];
        const entries = F.unzipSync(new Uint8Array(z.bytes));
        const names = Object.keys(entries);
        const mdKey = names.find((n) => n.endsWith('.md'));
        const mdText = mdKey ? F.strFromU8(entries[mdKey]) : '';
        const refs = [...mdText.matchAll(/\]\((assets\/[^)]+)\)/g)].map((m) => m[1]);
        const missing = refs.filter((r) => !entries[r]);
        const wmfKey = refs[0];
        const wmfBytes = wmfKey ? Array.from(entries[wmfKey]) : [];
        const expectBytes = Array.from(Uint8Array.from(atob(expectWmfB64), (c) => c.charCodeAt(0)));
        return {
          zipName: z.filename,
          names,
          refs,
          missing,
          wmfEqual: wmfBytes.length === expectBytes.length && wmfBytes.every((b, i) => b === expectBytes[i]),
          status: document.getElementById('status').textContent,
          statusErr: document.getElementById('status').classList.contains('error'),
          haptics: window.card107.haptics,
        };
      }, SYNTH_WMF_B64);

      assert.equal(wmfCheck.zipName, 'wmf-sample.zip');
      assert.ok(wmfCheck.refs.length >= 1, 'WMF zip 内的 md 应包含 assets/ 引用');
      assert.deepEqual(wmfCheck.missing, [], 'WMF zip 存在断链：' + JSON.stringify(wmfCheck.missing));
      assert.equal(wmfCheck.wmfEqual, true, 'WMF 原字节未保持一致');
      assert.equal(wmfCheck.statusErr, false, '正常混合保存不应标错：' + wmfCheck.status);
      assert.equal(wmfCheck.haptics, 1, '混合批量保存应只震动 1 次');
      assert.match(wmfCheck.status, /\.md.*zip|zip.*\.md/i, '汇总应区分 .md 与 .zip：' + wmfCheck.status);

      // 确认 zip 项未写入 row.savedMarkdown（点「分享 .md」提示先下载 .md）
      const wmfRow = page.locator('#results .result-row', { hasText: 'wmf-sample.docx' });
      await wmfRow.locator('.row-menu-btn').click();
      await page.locator('#actionSheetList button', { hasText: '分享 .md' }).click();
      assert.match(await page.textContent('#status'), /请先下载 \.md/);

      // 超限（embedMaxBytes 调低）自动回落 zip + 空 blob 内嵌失败回落 zip + 坏 blob 记失败并标错
      const fallbackCheck = await page.evaluate(async ({ pngBytes, pngB64 }) => {
        const F = window.fflate;
        const prevMax = window.__doc2md.embedMaxBytes;
        window.__doc2md.embedMaxBytes = 10; // 67 B PNG > 10 B ⇒ 超限走 zip
        window.card107.saves.length = 0;
        window.card107.zips.length = 0;
        const conv = await window.__doc2md.convert(new File([new Uint8Array(pngBytes)], 'over-limit.docx'));
        const overRes = await window.__doc2md.__saveAllArtifacts([
          { text: conv.markdown, fileName: 'over-limit.docx', assets: conv.meta.assets },
        ]);
        const overZip = window.card107.zips[0];
        const overEntries = overZip ? F.unzipSync(new Uint8Array(overZip.bytes)) : {};
        const overAsset = conv.meta.assets[0].name;
        const expectPng = Array.from(Uint8Array.from(atob(pngB64), (c) => c.charCodeAt(0)));
        const gotPng = overEntries[overAsset] ? Array.from(overEntries[overAsset]) : [];
        window.__doc2md.embedMaxBytes = prevMax;

        // 空字节 PNG 触发内嵌失败 ⇒ 自动回落 zip
        window.card107.zips.length = 0;
        const emptyRow = {};
        const emptyRes = await window.__doc2md.__saveAllArtifacts([
          {
            text: '![e](assets/empty-1.png)\n',
            fileName: 'empty-img.docx',
            assets: [{ name: 'assets/empty-1.png', type: 'image/png', blob: new Blob([], { type: 'image/png' }) }],
            row: emptyRow,
          },
        ]);

        // 不可读资产（embed 与 zip 均失败）⇒ 必须记失败且标 error，不写 row.savedMarkdown
        const brokenRow = {};
        const brokenBlob = { size: 12, type: 'image/png', arrayBuffer: () => Promise.reject(new Error('read fail')) };
        const brokenRes = await window.__doc2md.__saveAllArtifacts([
          { text: 'ok\n', fileName: 'good.txt' },
          {
            text: '![bad](assets/bad-1.png)\n',
            fileName: 'broken-img.docx',
            assets: [{ name: 'assets/bad-1.png', type: 'image/png', blob: brokenBlob }],
            row: brokenRow,
          },
        ]);
        return {
          overRes,
          overPngOk: gotPng.length === expectPng.length && gotPng.every((b, i) => b === expectPng[i]),
          emptyRes,
          emptyZipCount: window.card107.zips.length,
          emptySavedMd: Boolean(emptyRow.savedMarkdown),
          brokenRes,
          brokenSavedMd: Boolean(brokenRow.savedMarkdown),
          brokenStatus: document.getElementById('status').textContent,
          brokenErr: document.getElementById('status').classList.contains('error'),
        };
      }, { pngBytes: Array.from(pngDocx), pngB64: I2_PNG_B64 });

      assert.equal(fallbackCheck.overRes.ok, 1);
      assert.equal(fallbackCheck.overRes.failed, 0);
      assert.equal(fallbackCheck.overPngOk, true, '超限兜底 zip 里的 PNG 字节不一致');
      assert.equal(fallbackCheck.emptyRes.ok, 1, '空图内嵌失败应自动回落 zip 成功');
      assert.equal(fallbackCheck.emptyZipCount, 1);
      assert.equal(fallbackCheck.emptySavedMd, false);
      assert.equal(fallbackCheck.brokenRes.ok, 1);
      assert.equal(fallbackCheck.brokenRes.failed, 1);
      assert.equal(fallbackCheck.brokenSavedMd, false, '失败项不得写入 row.savedMarkdown');
      assert.equal(fallbackCheck.brokenErr, true, '缺图失败时状态栏必须为 error 态');
      assert.match(fallbackCheck.brokenStatus, /1 个失败/, '缺图失败汇总应明示失败数：' + fallbackCheck.brokenStatus);

      // 浏览器通道（无 Capacitor，经 <a download>）：小图内嵌 .md、WMF 兜底 .zip，零 TypeError
      await withPage({ native: false }, async (webPage) => {
        const downloads = [];
        webPage.on('download', async (dl) => {
          const stream = await dl.createReadStream();
          const chunks = [];
          for await (const c of stream) chunks.push(c);
          downloads.push({ name: dl.suggestedFilename(), buf: Buffer.concat(chunks) });
        });
        await webPage.setInputFiles('#fileInput', [
          { name: 'web-png.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: pngDocx },
          { name: 'web-wmf.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: wmfDocx },
        ]);
        await webPage.waitForFunction(() => document.querySelectorAll('#results .result-row').length === 2, null, { timeout: 15000 });
        await webPage.click('#selectAllBtn');
        await webPage.click('#batchSave');
        await webPage.waitForFunction(() => document.getElementById('status').textContent.includes('浏览器下载目录'), null, { timeout: 10000 });
        for (let i = 0; i < 20 && downloads.length < 2; i += 1) await webPage.waitForTimeout(50);
        const names = downloads.map((d) => d.name).sort();
        assert.deepEqual(names, ['web-png.md', 'web-wmf.zip'], '浏览器批量下载产物名不符：' + JSON.stringify(names));
        const pngOut = downloads.find((d) => d.name === 'web-png.md').buf.toString('utf8');
        assert.ok(pngOut.includes('](data:image/png;base64,' + I2_PNG_B64 + ')'), '浏览器内嵌 md 缺少 data URI');
        assert.equal(/\]\(assets\//.test(pngOut), false, '浏览器内嵌 md 不得有 assets/ 断链');
      });
    }));

    await t.test('107-3 B143 老 APK 无 nativeBinaryPlugin：小图内嵌可存、zip 兜底可见失败且不写裸 md', () => withPage({ binary: false }, async (page) => {
      const pngDocx = Buffer.from(await makeDocxInPage(page, pngDocxSpec()));
      const wmfDocx = Buffer.from(await makeDocxInPage(page, wmfDocxSpec()));
      await page.setInputFiles('#fileInput', [
        { name: 'plain-old.txt', mimeType: 'text/plain', buffer: Buffer.from('老版本纯文本\n') },
        { name: 'png-old.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: pngDocx },
        { name: 'wmf-old.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: wmfDocx },
      ]);
      await page.waitForFunction(() => document.querySelectorAll('#results .result-row').length === 3, null, { timeout: 15000 });
      await page.click('#selectAllBtn');
      await page.click('#batchSave');
      await page.waitForFunction(() => document.getElementById('status').textContent.includes('失败'), null, { timeout: 10000 });

      const out = await page.evaluate(() => ({
        saveNames: window.card107.saves.map((s) => s.filename),
        historyNames: window.__doc2md.history.getState().records.map((r) => r.name),
        status: document.getElementById('status').textContent,
        statusErr: document.getElementById('status').classList.contains('error'),
        toast: document.getElementById('toast')?.textContent || '',
      }));
      assert.deepEqual(out.saveNames.sort(), ['plain-old.md', 'png-old.md'], '老 APK 不得把 WMF 静默写成裸 md：' + JSON.stringify(out.saveNames));
      assert.equal(out.historyNames.includes('wmf-old.md') || out.historyNames.includes('wmf-old.zip'), false, '失败项不得写入历史记录');
      assert.equal(out.statusErr, true, '老 APK 触发 zip 兜底失败必须标 error');
      assert.match(out.status, /1 个失败/, '汇总应报 1 个失败：' + out.status);
      assert.match(out.toast, /1 个失败/, '原生 toast 应可见失败：' + out.toast);
    }));

    await t.test('107-4 B134 文件 Tab 4 行短历史文件复制完整原文 + 超限对照 + 零调用 copyPendingOriginal', () => withPage({}, async (page) => {
      const shortText = '# 079 检查\n第一行正文\n第二行正文\n第四行结尾';
      const MB = 1024 * 1024;
      await page.evaluate(async ({ shortText, bigBytes }) => {
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText: async (txt) => { window.card107.clipboard = txt; } },
        });
        window.Capacitor.Plugins.Doc2mdNative.readContentUri = async ({ uri }) => {
          if (uri.endsWith('/short')) return { ok: true, text: shortText, bytes: new TextEncoder().encode(shortText).length, truncated: false };
          return { ok: true, text: 'preview-head', bytes: 12, truncated: true };
        };
        const h = window.__doc2md.history;
        h.__reset();
        h.__setBackend('memory', { json: '' });
        await h.load();
        await h.append({ name: '079-share-check.md', uri: 'content://media/card107/short', bytes: new TextEncoder().encode(shortText).length, kind: 'md' });
        await h.append({ name: 'big-history.md', uri: 'content://media/card107/big', bytes: bigBytes, kind: 'md' });
        await h.refresh();
      }, { shortText, bigBytes: 9 * MB });

      await page.click('#tab-files');
      await page.locator('#filesList .file-main', { hasText: '079-share-check.md' }).click();
      assert.equal(await page.isVisible('#mdViewerDownload'), false, '文件 Tab 预览不应显示下载按钮（081 口径）');
      await page.click('#mdViewerCopy');
      await page.waitForFunction(() => window.card107.clipboard !== null, null, { timeout: 5000 });

      const shortRes = await page.evaluate(() => ({
        clipboard: window.card107.clipboard,
        toast: document.getElementById('toast')?.textContent || '',
        status: document.getElementById('mdViewerStatus')?.textContent || '',
        copyPendingCalls: window.card107.copyPendingCalls,
        savePendingCalls: window.card107.savePendingCalls,
      }));
      assert.equal(shortRes.clipboard, shortText, '短历史文件剪贴板未拿到完整原文');
      assert.equal(shortRes.toast, '已复制原文');
      assert.doesNotMatch(shortRes.toast + shortRes.status, /文件过大|复制已取消/);
      assert.equal(shortRes.copyPendingCalls, 0, '文件 Tab 复制不得调用 copyPendingOriginal');
      assert.equal(shortRes.savePendingCalls, 0, '文件 Tab 不得调用 savePendingOriginal');

      await page.click('#mdViewerClose');
      await page.locator('#filesList .file-main', { hasText: 'big-history.md' }).click();
      await page.click('#mdViewerCopy');
      const bigRes = await page.evaluate(() => ({
        toast: document.getElementById('toast')?.textContent || '',
        copyPendingCalls: window.card107.copyPendingCalls,
      }));
      assert.equal(bigRes.toast, '文件 9.00 MB，超过复制上限 1 MB，请从已保存原文件打开');
      assert.equal(bigRes.copyPendingCalls, 0);
    }));

    await t.test('107-5 B135 错误横幅跨关闭/切 Tab/打开下一份全清 + 保留进度/成功/当前文件错误', () => withPage({}, async (page) => {
      // ① 关闭查看器清除错误横幅（#status 与 #mdViewerStatus）
      await page.evaluate(() => { window.card107.pendingMode = 'no_pending'; });
      await openExternalInPage(page, { name: 'err-first.md', text: '# err\n' });
      await page.click('#mdViewerDownload');
      await page.waitForFunction(() => document.getElementById('mdViewerStatus').classList.contains('error'), null, { timeout: 5000 });
      const errBeforeClose = await page.evaluate(() => ({
        s: document.getElementById('status').textContent,
        v: document.getElementById('mdViewerStatus').textContent,
      }));
      assert.equal(errBeforeClose.v, '保存失败：文件已失效，请重新打开后再下载');
      assert.doesNotMatch(errBeforeClose.s + errBeforeClose.v, /no pending file/);

      await page.click('#mdViewerClose');
      const afterClose = await page.evaluate(() => ({
        s: document.getElementById('status').textContent,
        sErr: document.getElementById('status').classList.contains('error'),
        v: document.getElementById('mdViewerStatus').textContent,
        vErr: document.getElementById('mdViewerStatus').classList.contains('error'),
      }));
      assert.equal(afterClose.s, '', '关闭查看器后 #status 仍残留旧错误：' + afterClose.s);
      assert.equal(afterClose.sErr, false);
      assert.equal(afterClose.v, '', '关闭查看器后 #mdViewerStatus 仍残留旧错误：' + afterClose.v);
      assert.equal(afterClose.vErr, false);

      // ② 切 Tab 清错（重复点当前 Tab 不清；真正切换才清；含 #searchPageStatus）
      await page.evaluate(() => {
        const s = document.getElementById('status');
        s.textContent = '模拟错误';
        s.className = 'error';
        const sp = document.getElementById('searchPageStatus');
        sp.textContent = '搜索错误';
        sp.classList.add('error');
      });
      await page.click('#tab-convert');
      assert.equal(await page.textContent('#status'), '模拟错误', '重复点击当前 Tab 不应误清错误');
      await page.click('#tab-files');
      const afterTab = await page.evaluate(() => ({
        s: document.getElementById('status').textContent,
        sErr: document.getElementById('status').classList.contains('error'),
        sp: document.getElementById('searchPageStatus').textContent,
        spErr: document.getElementById('searchPageStatus').classList.contains('error'),
      }));
      assert.equal(afterTab.s, '', '切 Tab 后 #status 仍残留错误：' + afterTab.s);
      assert.equal(afterTab.sErr, false);
      assert.equal(afterTab.sp, '', '切 Tab 后 #searchPageStatus 仍残留错误：' + afterTab.sp);
      assert.equal(afterTab.spErr, false);

      // ③ 打开下一份正常文件清旧错（不经关闭查看器/切 Tab）
      await page.click('#tab-convert');
      await page.setInputFiles('#fileInput', { name: '批量1.txt', mimeType: 'text/plain', buffer: Buffer.from('短内容\n') });
      await page.waitForFunction(() => document.querySelectorAll('#results .result-row').length === 1, null, { timeout: 10000 });
      await page.evaluate(() => {
        const s = document.getElementById('status');
        s.textContent = '上一份错误';
        s.className = 'error';
        const v = document.getElementById('mdViewerStatus');
        v.textContent = '上一份错误';
        v.className = 'md-viewer-status error';
      });
      await page.locator('#results .result-row .row-preview').click();
      const afterNext = await page.evaluate(() => ({
        s: document.getElementById('status').textContent,
        sErr: document.getElementById('status').classList.contains('error'),
        v: document.getElementById('mdViewerStatus').textContent,
        vErr: document.getElementById('mdViewerStatus').classList.contains('error'),
      }));
      assert.equal(afterNext.s, '', '打开下一份正常文件后 #status 仍残留旧错误：' + afterNext.s);
      assert.equal(afterNext.sErr, false);
      assert.equal(afterNext.v, '', '打开下一份正常文件后 #mdViewerStatus 仍残留旧错误：' + afterNext.v);
      assert.equal(afterNext.vErr, false);
      await page.click('#mdViewerClose');

      // ④ 当前文件错误（showExternalError 先 setStatus 再 openMarkdownViewer）必须仍可见
      await page.evaluate(() => window.__doc2md.openExternal({ name: 'denied.md', error: 'no_access' }));
      const curErr = await page.evaluate(() => ({
        s: document.getElementById('status').textContent,
        sErr: document.getElementById('status').classList.contains('error'),
        v: document.getElementById('mdViewerStatus').textContent,
        vErr: document.getElementById('mdViewerStatus').classList.contains('error'),
        body: document.getElementById('mdViewerBody').textContent,
      }));
      assert.match(curErr.s, /无法读取该文件/, 'showExternalError 当前文件错误不应被误清（#status）');
      assert.equal(curErr.sErr, true);
      assert.match(curErr.v, /无法读取该文件/, '当前文件错误在 #mdViewerStatus 必须可见');
      assert.equal(curErr.vErr, true);
      assert.match(curErr.body, /无法读取该文件/);
      await page.click('#mdViewerClose');

      // ⑤ 不得误清正在进行的进度或无关成功提示
      for (const nonErr of ['正在处理 2 个文件…', '完成：共 2 个文件。']) {
        await page.evaluate((msg) => {
          const s = document.getElementById('status');
          s.textContent = msg;
          s.className = '';
        }, nonErr);
        await page.locator('#results .result-row .row-preview').click();
        await page.click('#mdViewerClose');
        await page.click('#tab-files');
        await page.click('#tab-convert');
        assert.equal(await page.textContent('#status'), nonErr, '非错误状态被误清：' + nonErr);
      }
    }));

    await t.test('107-6 B135 外部入口原文下载真实成功（字节/内容一致）+ 校验失败与失效错误可见', () => withPage({}, async (page) => {
      const src = '# 原文下载核验\n中文 UTF-8 内容 107\nline 3\n';
      const srcBytes = Buffer.byteLength(src, 'utf8');
      await page.evaluate((raw) => {
        window.card107.pendingText = raw;
        window.card107.pendingMode = 'ok';
        const s = document.getElementById('status');
        s.textContent = '历史残留错';
        s.className = 'error';
      }, src);

      await openExternalInPage(page, { name: 'ext-check.md', text: src, size: srcBytes, sizeKnown: true });
      await page.click('#mdViewerDownload');
      await page.waitForFunction(() => window.card107.writtenOriginals.length === 1, null, { timeout: 5000 });

      const okState = await page.evaluate(() => ({
        calls: window.card107.savePendingCalls,
        written: window.card107.writtenOriginals[0],
        viewerStatus: document.getElementById('mdViewerStatus').textContent,
        viewerErr: document.getElementById('mdViewerStatus').classList.contains('error'),
        toast: document.getElementById('toast')?.textContent || '',
      }));
      assert.equal(okState.calls, 1);
      assert.equal(okState.written.text, src, '写出原文内容与源不一致');
      assert.equal(okState.written.bytes, srcBytes, '写出字节数与源不一致');
      assert.equal(okState.viewerErr, false);
      assert.match(okState.viewerStatus, /已保存原文：ext-check\.md.*字节数校验通过/);
      assert.match(okState.toast, /已保存原文：ext-check\.md/);

      // 字节数校验不匹配必须报可见错误
      await page.evaluate(() => { window.card107.pendingMode = 'short'; });
      await page.click('#mdViewerDownload');
      await page.waitForFunction(() => document.getElementById('mdViewerStatus').classList.contains('error'), null, { timeout: 5000 });
      assert.match(await page.textContent('#mdViewerStatus'), /保存校验失败/);

      // pending 失效仍须显示真实中文错误（不被隐藏/清除）
      await page.evaluate(() => { window.card107.pendingMode = 'no_pending'; });
      await page.click('#mdViewerDownload');
      await page.waitForFunction(() => document.getElementById('mdViewerStatus').textContent.includes('文件已失效'), null, { timeout: 5000 });
      assert.equal(await page.textContent('#mdViewerStatus'), '保存失败：文件已失效，请重新打开后再下载');
      assert.equal(await page.evaluate(() => document.getElementById('mdViewerStatus').classList.contains('error')), true);

      // 核对原生 Java savePendingOriginal 流式写出与错误码结构
      const java = fs.readFileSync(nodePath.join(ROOT, 'android/app/src/main/java/io/github/sakuraqqq/doc2md/Doc2mdNativePlugin.java'), 'utf8');
      const method = java.match(/public void savePendingOriginal\([^]*?\n    }/)?.[0] || '';
      assert.match(method, /openInputStream\(uri\)[\s\S]*session\.copy\(in\)[\s\S]*output\.finish\(session\)/);
      const finish = java.match(/JSObject finish\(SaveSession session\)[^]*?\n        }/)?.[0] || '';
      assert.match(finish, /put\("bytes", session\.bytes\(\)\)/);
      assert.match(finish, /String actual = session\.commit\(\)[\s\S]*put\("filename", actual\)/);
      assert.match(method, /"no_pending_file"/);
    }));
  } finally {
    try { await browser?.close(); } finally { await server.close(); }
  }
});

test('卡 108 高频交互收口（B145/B146/B105）', async (t) => {
  const server = await startServer(ROOT);
  let browser;
  try {
    const chromium = await loadPlaywright();
    browser = await launchBrowser(chromium);

    const makePage = async (opts = {}) => {
      const ctx = await browser.newContext({
        viewport: opts.viewport || { width: 360, height: 800 },
        deviceScaleFactor: opts.dpr || 1,
      });
      const page = await ctx.newPage();
      await page.addInitScript(({ native }) => {
        window.card108 = { clips: [], clipFail: false, saves: [], haptics: 0 };
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: {
            writeText: async (txt) => {
              if (window.card108.clipFail) throw new Error('denied');
              window.card108.clips.push(txt);
            },
          },
        });
        if (native) {
          window.Capacitor = {
            getPlatform: () => 'android',
            Plugins: {
              Doc2mdNative: {
                saveText: async ({ filename, text }) => {
                  window.card108.saves.push({ filename, text });
                  return { filename, bytes: new TextEncoder().encode(text).length, uri: 'content://media/card108/' + filename };
                },
                haptic: async () => { window.card108.haptics += 1; },
              },
            },
          };
        }
      }, { native: opts.native !== false });
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
      if (opts.native !== false) {
        await page.evaluate(async () => {
          const h = window.__doc2md.history;
          h.__reset();
          h.__setBackend('memory', { json: '' });
          await h.load();
        });
      }
      return { ctx, page };
    };

    const withPage = async (opts, run) => {
      const { ctx, page } = await makePage(opts);
      try { return await run(page); } finally { await ctx.close(); }
    };

    await t.test('108-1 B145 批量复制水波纹不残留、连点不误存「已复制」且 44px 热区不变', () => withPage({}, async (page) => {
      await page.setInputFiles('#fileInput', [
        { name: 'b145-a.txt', mimeType: 'text/plain', buffer: Buffer.from('Alpha content 108\n') },
        { name: 'b145-b.txt', mimeType: 'text/plain', buffer: Buffer.from('Beta content 108\n') },
      ]);
      await page.waitForFunction(() => document.querySelectorAll('#results .result-row').length === 2, null, { timeout: 10000 });
      await page.click('#selectAllBtn');
      await page.waitForSelector('#batchBar:not([hidden])', { timeout: 5000 });

      const measureBtn = () => page.evaluate(() => {
        const btn = document.getElementById('batchCopy');
        const bar = document.getElementById('batchBar');
        const after = getComputedStyle(btn, '::after');
        const btnRect = btn.getBoundingClientRect();
        const barRect = bar.getBoundingClientRect();
        const ripples = [...bar.querySelectorAll('.ripple')].map((el) => {
          const r = el.getBoundingClientRect();
          return {
            inBtn: btn.contains(el),
            overflowsBar: r.left < barRect.left - 1 || r.right > barRect.right + 1 || r.top < barRect.top - 1 || r.bottom > barRect.bottom + 1,
          };
        });
        return {
          text: btn.textContent.trim(),
          svgCount: btn.querySelectorAll('svg.ui-icon').length,
          ripplesInBtn: btn.querySelectorAll('.ripple').length,
          ripplesInBar: ripples.length,
          anyOverflow: ripples.some((r) => r.overflowsBar),
          btnHeight: btnRect.height,
          afterTop: parseFloat(after.top),
          afterBottom: parseFloat(after.bottom),
          hitHeight: btnRect.height - parseFloat(after.top) - parseFloat(after.bottom),
        };
      });

      const before = await measureBtn();
      assert.equal(before.text, '复制内容');
      assert.equal(before.svgCount, 1);
      assert.ok(before.hitHeight >= 44, '初始 #batchCopy::after 热区不足 44px：' + JSON.stringify(before));

      // 单次点击（真实 pointerdown → click 在 320ms 涟漪窗内触发 copyText）
      await page.locator('#batchCopy').click();
      await page.waitForFunction(() => document.getElementById('batchCopy').textContent.includes('已复制'), null, { timeout: 5000 });
      await page.waitForTimeout(1650);

      const afterOne = await measureBtn();
      assert.equal(afterOne.ripplesInBtn, 0, '点击后 1.65s #batchCopy 内仍残留 .ripple：' + JSON.stringify(afterOne));
      assert.equal(afterOne.ripplesInBar, 0, '点击后 1.65s #batchBar 内仍残留 .ripple：' + JSON.stringify(afterOne));
      assert.equal(afterOne.anyOverflow, false, '水波纹不得溢出 #batchBar');
      assert.equal(afterOne.text, '复制内容', '1.65s 后按钮文案未恢复原态：' + JSON.stringify(afterOne));
      assert.equal(afterOne.svgCount, 1, '1.65s 后按钮图标数应保持 1：' + JSON.stringify(afterOne));

      // 1.5s 内连点 2 次：不得把「已复制」存为原始态、不得叠加静态圆
      await page.locator('#batchCopy').click();
      await page.waitForTimeout(250);
      await page.locator('#batchCopy').click();
      await page.waitForTimeout(1700);

      const afterDouble = await measureBtn();
      assert.equal(afterDouble.ripplesInBtn, 0, '连点 2 次后仍残留 .ripple：' + JSON.stringify(afterDouble));
      assert.equal(afterDouble.ripplesInBar, 0, '连点 2 次后 #batchBar 仍残留 .ripple：' + JSON.stringify(afterDouble));
      assert.equal(afterDouble.text, '复制内容', '1.5s 内连点 2 次误将「已复制」存回原始态：' + JSON.stringify(afterDouble));
      assert.equal(afterDouble.svgCount, 1, '连点 2 次后按钮图标异常：' + JSON.stringify(afterDouble));
      assert.equal(afterDouble.afterTop, before.afterTop, '::after top 热区几何发生变化');
      assert.equal(afterDouble.afterBottom, before.afterBottom, '::after bottom 热区几何发生变化');
      assert.ok(afterDouble.hitHeight >= 44, '修复后 #batchCopy::after 热区不足 44px：' + JSON.stringify(afterDouble));
    }));

    await t.test('108-2 B146 查看器内 Toast 贴近 .md-viewer-foot 上方（8–24px），关闭查看器后普通/batchBar 避让不回归', () => withPage({ viewport: { width: 360, height: 800 }, dpr: 4 }, async (page) => {
      await page.setInputFiles('#fileInput', [
        { name: 'b146-doc.txt', mimeType: 'text/plain', buffer: Buffer.from('# 查看器 Toast 定位核验\n\n正文内容\n') },
        { name: 'b146-doc2.txt', mimeType: 'text/plain', buffer: Buffer.from('# 第二份文档\n\n内容二\n') },
      ]);
      await page.waitForFunction(() => document.querySelectorAll('#results .result-row').length === 2, null, { timeout: 10000 });

      const measureToast = () => page.evaluate(() => {
        const box = (sel) => {
          const el = document.querySelector(sel);
          if (!el) return null;
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return {
            top: Math.round(r.top),
            bottom: Math.round(r.bottom),
            height: Math.round(r.height),
            width: Math.round(r.width),
            display: cs.display,
            hidden: el.hidden,
          };
        };
        return {
          vh: window.innerHeight,
          toast: box('#toast'),
          toastText: document.getElementById('toast')?.textContent || '',
          foot: box('.md-viewer-foot'),
          dropzone: box('#dropzone'),
          nav: box('.navbar'),
          batchBar: box('#batchBar'),
        };
      });

      // 打开全屏查看器（底层 #dropzone 仍在 DOM 中且被 .md-viewer 覆盖）
      await page.locator('#results .result-row .row-preview').first().click();
      await page.waitForSelector('#mdViewer:not([hidden])', { timeout: 5000 });

      // ① 复制成功 Toast
      await page.click('#mdViewerCopy');
      await page.waitForFunction(() => getComputedStyle(document.getElementById('toast') || document.body).display === 'block' && (document.getElementById('toast')?.textContent || '').includes('已复制'), null, { timeout: 5000 });
      const copyGeo = await measureToast();
      assert.ok(copyGeo.dropzone && copyGeo.dropzone.height > 0, '测试前置：底层 #dropzone 应处于被查看器覆盖态');
      const copyGap = copyGeo.foot.top - copyGeo.toast.bottom;
      assert.ok(copyGap >= 8 && copyGap <= 24, `查看器复制 Toast 距 .md-viewer-foot 顶边应为 8–24px，实际 gap=${copyGap}px（${JSON.stringify(copyGeo)}）`);
      assert.ok(copyGeo.toast.top >= 8, 'Toast 顶边越界：' + JSON.stringify(copyGeo.toast));
      assert.ok(copyGeo.toast.bottom > copyGeo.dropzone.top, '查看器内 Toast 不应被底层 #dropzone 顶高：' + JSON.stringify(copyGeo));

      // ② 下载保存成功 Toast
      await page.click('#mdViewerDownload');
      await page.waitForFunction(() => (document.getElementById('toast')?.textContent || '').includes('已保存'), null, { timeout: 5000 });
      const saveGeo = await measureToast();
      const saveGap = saveGeo.foot.top - saveGeo.toast.bottom;
      assert.ok(saveGap >= 8 && saveGap <= 24, `查看器保存 Toast 距 .md-viewer-foot 顶边应为 8–24px，实际 gap=${saveGap}px（${JSON.stringify(saveGeo)}）`);

      // ③ 复制失败 Toast
      await page.evaluate(() => {
        window.card108.clipFail = true;
        window.card108.origExec = document.execCommand;
        document.execCommand = () => false;
      });
      await page.click('#mdViewerCopy');
      await page.waitForFunction(() => (document.getElementById('toast')?.textContent || '').includes('复制失败'), null, { timeout: 5000 });
      const failGeo = await measureToast();
      const failGap = failGeo.foot.top - failGeo.toast.bottom;
      assert.ok(failGap >= 8 && failGap <= 24, `查看器失败 Toast 距 .md-viewer-foot 顶边应为 8–24px，实际 gap=${failGap}px（${JSON.stringify(failGeo)}）`);

      // ④ 关闭查看器后普通页面避让 #dropzone 与 .navbar 不回归
      await page.click('#mdViewerClose');
      await page.evaluate(() => {
        window.card108.clipFail = false;
        if (window.card108.origExec) document.execCommand = window.card108.origExec;
      });
      await clickRowMenuAction(page, page.locator('#results .result-row').first(), '下载 .md');
      await page.waitForFunction(() => getComputedStyle(document.getElementById('toast') || document.body).display === 'block' && (document.getElementById('toast')?.textContent || '').includes('已保存'), null, { timeout: 5000 });
      const normalGeo = await measureToast();
      const obstacleTop = Math.min(normalGeo.dropzone.top, normalGeo.nav.top);
      assert.ok(normalGeo.toast.bottom <= obstacleTop - 8, `普通页面 Toast 未避让 #dropzone/.navbar：${JSON.stringify(normalGeo)}`);

      // ⑤ batchBar 打开场景避让 #batchBar 不回归
      await page.click('#selectAllBtn');
      await page.waitForSelector('#batchBar:not([hidden])', { timeout: 5000 });
      await clickRowMenuAction(page, page.locator('#results .result-row').first(), '复制 Markdown');
      await page.waitForFunction(() => getComputedStyle(document.getElementById('toast') || document.body).display === 'block' && (document.getElementById('toast')?.textContent || '').includes('已复制'), null, { timeout: 5000 });
      const batchGeo = await measureToast();
      assert.ok(batchGeo.toast.bottom <= batchGeo.batchBar.top - 8, `batchBar 场景 Toast 未避让 #batchBar：${JSON.stringify(batchGeo)}`);
    }));

    await t.test('108-3 B105 搜索态全选口径：仅作用于可见成功行、失败行永不选、隐藏行保持原态', () => withPage({}, async (page) => {
      await page.setInputFiles('#fileInput', [
        { name: 'alpha-one.txt', mimeType: 'text/plain', buffer: Buffer.from('ALPHA-ONE\n') },
        { name: 'alpha-two.txt', mimeType: 'text/plain', buffer: Buffer.from('ALPHA-TWO\n') },
        { name: 'beta-keep.txt', mimeType: 'text/plain', buffer: Buffer.from('BETA-KEEP\n') },
        { name: 'alpha-bad.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nbroken\n%%EOF') },
      ]);
      await page.waitForFunction(() => document.querySelectorAll('#results .result-row').length === 4, null, { timeout: 15000 });

      const readState = () => page.evaluate(() => {
        const rows = [...document.querySelectorAll('#results .result-row')].map((el) => ({
          name: el.querySelector('.name')?.textContent || '',
          failed: el.classList.contains('failed'),
          hidden: el.hidden,
          checked: Boolean(el.querySelector('.row-select')?.checked),
        }));
        const sa = document.getElementById('selectAll');
        return {
          rows: Object.fromEntries(rows.map((r) => [r.name, r])),
          selectAllChecked: sa.checked,
          selectAllIndeterminate: sa.indeterminate,
          selectAllBtn: document.getElementById('selectAllBtn').textContent.trim(),
          selectedCount: document.getElementById('selectedCount').textContent.trim(),
          batchCount: document.getElementById('batchCount').textContent.trim(),
          batchHidden: document.getElementById('batchBar').hidden,
        };
      });

      // 先在普通态预选 beta-keep.txt（验证隐藏行保留原选择）
      await page.locator('#results .result-row', { hasText: 'beta-keep.txt' }).locator('.row-select').click();

      // 进入全屏搜索并过滤 "alpha"（命中 alpha-one / alpha-two / alpha-bad；beta-keep 隐藏）
      await page.click('#filesSearchBtn');
      await page.waitForSelector('#searchPage:not([hidden])', { timeout: 5000 });
      await page.fill('#searchPageInput', 'alpha');

      const s0 = await readState();
      assert.equal(s0.rows['beta-keep.txt'].hidden, true);
      assert.equal(s0.rows['beta-keep.txt'].checked, true);
      assert.equal(s0.rows['alpha-one.txt'].hidden, false);
      assert.equal(s0.rows['alpha-bad.pdf'].hidden, false);
      assert.equal(s0.rows['alpha-bad.pdf'].failed, true);
      assert.equal(s0.selectedCount, '1');
      assert.equal(s0.selectAllChecked, false);
      assert.equal(s0.selectAllBtn, '全选');

      // ① 搜索态点全选：只勾选可见成功行，失败行永不勾选，隐藏行保持已选
      await page.click('#selectAllBtn');
      const s1 = await readState();
      assert.equal(s1.rows['alpha-one.txt'].checked, true, '可见成功行 alpha-one 应被全选');
      assert.equal(s1.rows['alpha-two.txt'].checked, true, '可见成功行 alpha-two 应被全选');
      assert.equal(s1.rows['alpha-bad.pdf'].checked, false, '失败行永不得被全选勾选');
      assert.equal(s1.rows['beta-keep.txt'].checked, true, '隐藏行 beta-keep 应保持原已选态');
      assert.equal(s1.selectedCount, '3');
      assert.equal(s1.batchCount, '3');
      assert.equal(s1.selectAllChecked, true);
      assert.equal(s1.selectAllIndeterminate, false);
      assert.equal(s1.selectAllBtn, '取消全选');

      // ② 搜索态取消全选：只取消可见成功行，隐藏的 beta-keep 保持已选
      await page.click('#selectAllBtn');
      const s2 = await readState();
      assert.equal(s2.rows['alpha-one.txt'].checked, false);
      assert.equal(s2.rows['alpha-two.txt'].checked, false);
      assert.equal(s2.rows['alpha-bad.pdf'].checked, false);
      assert.equal(s2.rows['beta-keep.txt'].checked, true, '取消全选不得清掉隐藏的已选行');
      assert.equal(s2.selectedCount, '1');
      assert.equal(s2.batchCount, '1');
      assert.equal(s2.batchHidden, false);
      assert.equal(s2.selectAllChecked, false);
      assert.equal(s2.selectAllBtn, '全选');

      // ④ 此时批量复制按全部已选成功行统计（包含被查询隐藏的 beta-keep）
      await page.click('#batchCopy');
      await page.waitForFunction(() => window.card108.clips.length === 1, null, { timeout: 5000 });
      const copied = await page.evaluate(() => window.card108.clips[0]);
      assert.equal(copied.trim(), 'BETA-KEEP', '批量操作应包含所有已选成功行（含隐藏已选行）');

      // ③ 清空查询后 #selectAll 状态与全量已选一致（1/3 成功行已选 ⇒ indeterminate）
      await page.click('#searchPageClear');
      const s3 = await readState();
      assert.equal(s3.rows['beta-keep.txt'].hidden, false);
      assert.equal(s3.selectedCount, '1');
      assert.equal(s3.selectAllChecked, false);
      assert.equal(s3.selectAllIndeterminate, true, '清空查询后 1/3 成功行已选，#selectAll 应为 indeterminate');
      assert.equal(s3.selectAllBtn, '全选');

      // 取消全部选择，验证 ⑤ 无命中成功行（仅命中失败行 / 0 命中）时全选不误选任何行
      await page.click('#batchClose');
      for (const query of ['alpha-bad', '不存在的查询108']) {
        await page.fill('#searchPageInput', query);
        await page.click('#selectAllBtn');
        await page.click('#selectAll');
        const sn = await readState();
        assert.equal(sn.selectedCount, '0', `查询「${query}」无命中成功行时不得误选：${JSON.stringify(sn)}`);
        assert.equal(sn.rows['alpha-bad.pdf'].checked, false, `查询「${query}」不得勾选失败行`);
        assert.equal(sn.selectAllChecked, false, `查询「${query}」#selectAll 应保持未勾选`);
      }
    }));
  } finally {
    try { await browser?.close(); } finally { await server.close(); }
  }
});

test('卡 114 转换完整性与 DOCX 图文保真', async t => {
  const server = await startServer(ROOT);
  t.after(() => server.close());
  const browser = await launchBrowser(await loadPlaywright());
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 360, height: 800 }, serviceWorkers: 'block' });
  const open = async () => {
    await page.goto(server.base);
    await page.evaluate(() => { window.Tesseract = undefined; });
  };
  await open();
  const mixed = 'sample-mixed-vml.docx';
  const file = name => nodePath.join(DATA, name);
  const convert = (name, bytes = fs.readFileSync(file(name))) => page.evaluate(async ({name, bytes}) => {
    const r = await window.__doc2md.convert(new File([bytes], name));
    for (const a of r.meta.assets || []) a.bytes = Array.from(new Uint8Array(await a.blob.arrayBuffer()));
    return r;
  }, {name, bytes: new Uint8Array(bytes)});
  const issue = (r, code) => {
    assert.equal(r.error, undefined);
    assert.equal(r.meta.integrity?.status, 'partial', JSON.stringify(r.meta.warnings));
    const item = r.meta.integrity.issues.find(i => i.code === code);
    assert.ok(item?.message, JSON.stringify(r.meta.integrity));
    return item;
  };
  const complete = r => {
    assert.equal(r.error, undefined);
    assert.deepEqual(r.meta.integrity, { status: 'complete', issues: [] });
  };
  const failed = r => {
    assert.ok(r.error);
    assert.equal(r.markdown, '');
    assert.deepEqual(r.meta.warnings, []);
    assert.equal(r.meta.integrity, undefined);
  };
  await t.test('B142-A1 合成样例字节锁', () => {
    for (const n of [mixed, 'sample-skip.pdf', 'sample-all-skipped.pdf']) {
      assert.deepEqual(readManifest().files[n], { bytes: fs.statSync(file(n)).size, sha256: sha256(file(n)) });
    }
  });
  const doc = await convert(mixed);
  assert.equal(doc.error, undefined);
  const refs = [...doc.markdown.matchAll(/!\[([^\]]*)\]\((assets\/[^)]+)\)/g)];
  const source = readZip(fs.readFileSync(file(mixed)));
  const expected = i => source.find(p => p.name === 'word/media/' + (i === 2 ? 'image2.png' : [0,3].includes(i) ? 'image1.png' : 'shape.wmf')).data;
  await t.test('B022 混排图片描述与重复关系按引用独立绑定', async () => {
    assert.deepEqual(refs.slice(0,4).map(m => m[1]), ['首图', '', 'second', '复用']);
    assert.equal(refs.length, 10);
    assert.deepEqual(refs.map(m => m[2]), doc.meta.assets.map(a => a.name));
    doc.meta.assets.forEach((a,i) => assert.deepEqual(Buffer.from(a.bytes), expected(i)));
    const alt = await convert('sample-image-alt.docx');
    assert.match(alt.markdown, /!\[ALT-FROM-DESCR-2026\].*!\[fallback-name\]/s);
  });
  const order = doc.markdown.replace(/!\[[^\]]*\]\(assets\/[^)]+-(\d+)\.\w+\)/g, '<$1>').replace(/\s+/g, '');
  await t.test('B144 object 同段两处归位', () => assert.match(order, /解：<5>（三）<6>尾甲/));
  await t.test('B144 pict 不沉到段尾', () => assert.match(order, /例：<7>尾乙/));
  await t.test('B144 负偏移、定位不明、隔行与行内图不调整', () => {
    assert.match(order, /<1><2><3><4>/);
    assert.match(order, /<8>负偏移<9>未知尾丙<10>隔行/);
  });
  const { buildZip } = await import('./lib/zipio.mjs');
  const withBody = (parts, body) => buildZip(parts.map(p => {
    if (p.name !== 'word/document.xml') return p;
    const xml = p.data.toString().replace(/<w:body>[\s\S]*?<\/w:body>/, '<w:body>' + body + '</w:body>');
    return { name: p.name, data: Buffer.from(xml) };
  }));
  const anchorCases = [
    ['未知', 'width:24pt'], ['负偏移', 'margin-left:-1pt'], ['零偏移', 'margin-left:0pt'],
    ['居中', 'mso-position-horizontal:center;margin-left:60pt'], ['百分比', 'margin-left:60%'],
    ['靠左', 'mso-position-horizontal:left;margin-left:60pt'], ['隔行', 'margin-left:60pt', '<w:r><w:br/></w:r>'],
    ['右侧', 'mso-position-horizontal:right', '', true], ['正偏移', 'margin-left:60pt', '', true],
  ];
  const anchorOrder = anchorCases.map(([label,,, move]) => (move ? label + '[图]' : '[图]' + label) + '尾');
  const anchorMarkdown = async body => {
    const r = await convert('anchors.docx', withBody(source, body));
    assert.equal(issue(r, 'image.unsupported').count, anchorCases.length);
    assert.equal(r.meta.assets.length, anchorCases.length);
    r.meta.assets.forEach(a => assert.deepEqual(Buffer.from(a.bytes), expected(1)));
    return r.markdown.trim().replace(/!\[[^\]]*\]\(assets\/[^)]+\)/g, '[图]');
  };
  for (const tag of ['pict', 'object']) {
    const paras = anchorCases.map(([label, style, gap = ''], i) =>
      '<w:p><w:r><w:' + tag + '><v:shape id="s' + i + '" style="position:absolute;' + style + '">' +
      '<v:imagedata r:id="rId9"/></v:shape></w:' + tag + '></w:r>' + gap +
      '<w:r><w:t>' + label + '</w:t></w:r><w:r><w:t>尾</w:t></w:r></w:p>');
    const checkParagraphs = async body => {
      const md = await anchorMarkdown(body);
      assert.deepEqual(md.split(/\n{2,}/).map(p => p.replace(/\s+/g, '')), anchorOrder);
    };
    await t.test('B144 逐段核对绝对定位 w:' + tag + ' 的源锚点与前导文字', () => checkParagraphs(paras.join('')));
    await t.test('B144 表格单元格内 w:' + tag + ' 逐段归位且不跨列', async () => {
      const rows = paras.map((p, i) => '<w:tr><w:tc>' + p + '</w:tc><w:tc><w:p><w:r><w:t>邻列' +
        i + '</w:t></w:r></w:p></w:tc></w:tr>');
      const md = await anchorMarkdown('<w:tbl>' + rows.join('') + '</w:tbl>');
      const wanted = anchorOrder.map((p, i) => '|' + p + '|邻列' + i + '|');
      wanted.splice(1, 0, '|---|---|');
      assert.deepEqual(md.split('\n').map(row => row.replace(/\s+/g, '')), wanted);
    });
    await t.test('B144 文本框内 w:' + tag + ' 逐段归位且不拆段', () => checkParagraphs(
      '<w:p><w:r><w:pict><v:shape id="box" style="position:absolute;margin-left:60pt"><v:textbox>' +
      '<w:txbxContent>' + paras.join('') + '</w:txbxContent></v:textbox></v:shape></w:pict></w:r></w:p>'));
  }
  await t.test('B142-A1 不兼容附件按格式计数，普通抽取不计入', async () => {
    const image = issue(doc, 'image.unsupported');
    assert.equal(image.count, 7);
    assert.equal(image.format, 'WMF');
    assert.match(image.message, /原.*zip/i);
    assert.equal(doc.meta.integrity.issues.length, 1);
    complete(await convert('sample-image-alt.docx'));
  });
  await t.test('B142-A3 正常五类、仅性能回退、错误与 throw', async () => {
    for (const n of ['sample.txt','sample.pdf','sample.docx','sample.xlsx']) complete(await convert(n));
    complete(await convert('plain.html', Buffer.from('<p>text</p>')));
    const normal = await page.evaluate(async bytes => {
      window.Tesseract = { createWorker: async () => ({
        setParameters: async () => {}, recognize: async () => ({ data: { text: 'plain', confidence: 98 } }),
      }) };
      return window.__doc2md.convert(new File([bytes], 'test.png'));
    }, new Uint8Array(fs.readFileSync(file('sample.png'))));
    complete(normal);
    await open();
    await page.evaluate(() => { window.DecompressionStream = undefined; });
    const slow = await convert('sample.xlsx');
    assert.match(slow.meta.warnings.join(), /回退通用解析/);
    complete(slow);
    await open();
    failed(await convert('sample-corrupt-xlsx.xlsx'));
    failed(await convert('sample-legacy-doc.doc'));
    failed(await page.evaluate(() => window.__doc2md.convert({ name:'big.txt', size: 51*1024*1024 })));
    await page.evaluate(() => { window.__doc2md.registry.text = () => { throw Error('test'); }; });
    failed(await convert('sample.txt'));
    await open();
  });
  for (const byo of [false, true]) {
    await t.test('B142-A3/A7 ' + (byo ? 'BYO 失败回退本地' : '本地 OCR') + ' 重试后仍无文字须失败', async () => {
      await open();
      try {
        await page.evaluate(byo => {
          window.ocrCalls = 0;
          window.Tesseract = { createWorker: async () => ({
            setParameters: async () => {},
            recognize: async () => {
              window.ocrCalls++;
              return { data: window.ocrResult || { text: ' \n ', confidence: 95 } };
            },
          }) };
          if (byo) {
            window.confirm = () => true;
            const fetchLocal = window.fetch;
            window.fetch = (url, opts) => new URL(url, location.href).origin === location.origin
              ? fetchLocal(url, opts) : Promise.resolve(new Response('', { status: 429 }));
            document.getElementById('byoBase').value = 'http://127.0.0.1:9876/v1';
            document.getElementById('byoModel').value = 'vision';
            document.getElementById('byoSave').click();
            document.getElementById('byoSwitch').click();
          }
        }, byo);
        const r = await convert('sample.png');
        assert.equal(await page.evaluate(() => window.ocrCalls), 2);
        failed(r);
        assert.match(r.error, /OCR 未识别到文字/);
        if (byo) assert.match(r.error, /BYO 失败.*429.*Tesseract/);
        assert.doesNotMatch(r.error, /已回退/);
        // 保留可用文字时，低置信度、方向、哈希和 BYO 回退提示仍是普通警告。
        await page.evaluate(() => {
          window.ocrResult = { text: '测试'.repeat(12) + 'abcdef01'.repeat(8), confidence: 40 };
        });
        const usable = await convert('sample.png');
        complete(usable);
        assert.equal(usable.markdown, '测试'.repeat(12) + 'abcdef01'.repeat(8));
        assert.equal(await page.evaluate(() => window.ocrCalls), 4);
        const risk = usable.meta.warnings.join();
        assert.match(risk, /置信度较低/);
        assert.match(risk, /方向问题/);
        assert.match(risk, /疑似哈希/);
        if (byo) assert.match(risk, /BYO 失败.*429.*已回退至本地 Tesseract/);
      } finally {
        await page.evaluate(() => localStorage.removeItem('doc2md-byo'));
        await open();
      }
    });
  }
  await t.test('B142-A1 EMF 同样按资产能力提示，读取缺失独立报告', async () => {
    const { buildZip } = await import('./lib/zipio.mjs');
    const parts = readZip(fs.readFileSync(file('sample-image-alt.docx')));
    const types = parts.find(p => p.name === '[Content_Types].xml');
    types.data = Buffer.from(types.data.toString().replace('image/png', 'image/x-emf'));
    const first = parts.find(p => p.name === 'word/media/image1.png');
    first.data = Buffer.alloc(0);
    const r = await convert('declared.docx', buildZip(parts));
    assert.equal(issue(r, 'image.missing').count, 1);
    assert.equal(issue(r, 'image.unsupported').format, 'EMF');
    assert.equal(r.meta.assets.length, 1);
    assert.match(r.markdown, /!\[fallback-name\]/);
  });
  await t.test('B142-A3 mammoth 样式、未知消息和确认丢失分别归类', async () => {
    const { mammothIssueCode } = await import('../src/integrity.js');
    assert.equal(mammothIssueCode("Unrecognised paragraph style: 'Custom' (Style ID: S)"), null);
    assert.equal(mammothIssueCode('An unrecognised element was ignored: w:unknown'), null);
    assert.equal(mammothIssueCode('A w:sym element with an unsupported character was ignored: char F000 in font X'), 'docx.symbol');
    assert.equal(mammothIssueCode('Could not find image file for a:blip element'), 'image.missing');
  });
  await t.test('B142-A1 合并结构与复杂公式', async () => {
    issue(await convert('table.html', Buffer.from('<table><tr><td colspan="2">A</td></tr></table>')), 'table.flattened');
    const { buildZip } = await import('./lib/zipio.mjs');
    const parts = readZip(fs.readFileSync(file('sample-math.docx')));
    const xml = parts.find(p => p.name === 'word/document.xml');
    xml.data = Buffer.from(xml.data.toString().replace('<m:oMath>', '<m:oMath><m:nary><m:t>sum</m:t></m:nary>'));
    assert.equal(issue(await convert('math.docx', buildZip(parts)), 'docx.math').count, 1);
  });
  await t.test('B142-A1 嵌套公式退化逐式计数，LaTeX 与受支持的嵌套不变', async () => {
    const parts = readZip(fs.readFileSync(file('sample-math.docx')));
    const a = '<m:r><m:t>a</m:t></m:r>';
    const bad = '<m:nary><m:t>sum</m:t></m:nary>';
    const frac = (x, y) => '<m:f><m:num>' + x + '</m:num><m:den>' + y + '</m:den></m:f>';
    const rad = (d, x) => '<m:rad><m:deg>' + d + '</m:deg><m:e>' + x + '</m:e></m:rad>';
    const script = (x, sub, sup) => {
      const tag = sub && sup ? 'sSubSup' : sub ? 'sSub' : 'sSup';
      return '<m:' + tag + '><m:e>' + x + '</m:e>' + (sub ? '<m:sub>' + sub + '</m:sub>' : '') +
        (sup ? '<m:sup>' + sup + '</m:sup>' : '') + '</m:' + tag + '>';
    };
    const math = items => convert('nested.docx', withBody(parts, items.map(x => '<w:p><m:oMath>' + x + '</m:oMath></w:p>').join('')));
    const good = frac(rad(a, a), script(a, a, a));
    const ok = await math([good]);
    complete(ok);
    assert.ok(ok.markdown.includes('$\\frac{\\sqrt[a]{a}}{a_{a}^{a}}$'));
    const affected = [
      frac(bad + a, a), frac(a, bad), rad(bad, a), rad(a, bad),
      script(a, bad), script(a, null, bad), script(bad, a, a), script(a, bad, a), script(a, a, bad),
      frac(rad(a, bad), script(a, bad, bad)),
    ];
    const r = await math([...affected, good]);
    assert.ok(r.markdown.includes('$\\frac{suma}{a}$'));
    assert.ok(r.markdown.includes('$\\frac{\\sqrt[a]{sum}}{a_{sum}^{sum}}$'));
    assert.equal(issue(r, 'docx.math').count, affected.length);
    assert.equal(r.meta.integrity.issues.length, 1);
    assert.match(r.meta.warnings.join(), /10 个复杂公式/);
  });
  await t.test('B142-A2 XLSX 流式下界与准确丢弃数', async () => {
    const big = await convert('real-big.xlsx');
    assert.match(big.markdown, /^<!-- doc2md: 内容已截断/);
    const rows = issue(big, 'xlsx.rows');
    assert.equal(rows.kept, 1000);
    assert.equal(rows.atLeast, 1);
    assert.equal(rows.count, undefined);
    assert.match(rows.message, /已保留 1000 行，至少另有 1 行未读取/);
    const skipped = issue(await convert('real-multisheet.xlsx'), 'xlsx.sheets');
    assert.equal(skipped.count, 1);
    assert.deepEqual(skipped.sheets, ['Sheet6']);
    const { buildZip } = await import('./lib/zipio.mjs');
    const parts = g8Parts({ dim:'A1:C2', cellXfs:false });
    const narrow = await convert('narrow.xlsx', buildZip(Object.entries(parts).map(([name,s]) => ({ name, data:Buffer.from(s) }))));
    assert.equal(issue(narrow,'xlsx.columnsLost').count, 3);
    assert.equal(issue(narrow,'xlsx.rowsLost').count, 1);
    assert.equal(issue(narrow,'xlsx.rowsLost').sheet, 'S1');
  });
  const zipSheet = parts => buildZip(Object.entries(parts).map(([name, xml]) => ({ name, data: Buffer.from(xml) })));
  const makeSheet = (dim, cellXfs) => zipSheet(g8Parts({ dim, cellXfs }));
  const noStream = async fn => {
    await page.evaluate(() => { window.DecompressionStream = undefined; });
    try { await fn(); } finally { await open(); }
  };
  // 只压缩指定条目。若工作簿或工作表也被压缩，就会走库回退，测不到自解析漏读。
  for (const [name, compressed] of [
    ['sample.xlsx', ['xl/sharedStrings.xml']],
    ['sample-numfmt-date.xlsx', ['xl/styles.xml']],
    ['sample-numfmt-date.xlsx', ['xl/sharedStrings.xml', 'xl/styles.xml']],
  ]) {
    await t.test('B142 混合压缩无原生解压，自解析保留 ' + compressed.join(' + '), async () => {
      const { zipEntryMeta } = await import('../src/xlsx.js');
      const bytes = await page.evaluate(({ input, compressed }) => {
        const F = window.fflate;
        const parts = Object.entries(F.unzipSync(input)).map(([n, data]) =>
          [n, [data, { level: compressed.includes(n) ? 6 : 0 }]]);
        return F.zipSync(Object.fromEntries(parts));
      }, { input: new Uint8Array(fs.readFileSync(file(name))), compressed });
      for (const { name: entry } of readZip(Buffer.from(bytes))) {
        assert.equal(zipEntryMeta(bytes, entry).method, compressed.includes(entry) ? 8 : 0, entry);
      }
      const reference = await convert(name, bytes);
      complete(reference);
      assert.equal(reference.meta.backend, 'xlsx-self');
      assert.match(reference.markdown, name === 'sample.xlsx' ? /华东区[\s\S]*DOC2MD-XLSX-OK-2026/ : /2023-07-16[\s\S]*2024-01-01/);
      await noStream(async () => {
        const r = await convert(name, bytes);
        complete(r);
        assert.equal(r.meta.backend, 'xlsx-self');
        assert.equal(r.markdown, reference.markdown);
        assert.equal(r.meta.truncated, false);
        assert.equal(r.meta.scan.rows, reference.meta.scan.rows);
        assert.deepEqual(r.meta.warnings, []);
      });
    });
  }
  for (const cellXfs of [true, false]) {
    await t.test('B142-A1/A8 无流式回退仍报告实际丢列，cellXfs ' + (cellXfs ? '正常' : '缺失'), () => noStream(async () => {
      const r = await convert('narrow.xlsx', makeSheet('A1:C3', cellXfs));
      assert.equal(r.meta.backend, 'read-excel-file');
      assert.equal(r.meta.truncated, false);
      assert.deepEqual(r.markdown.match(/\b\d{2}\b/g), ['11','12','13','21','22','23','31','32','33']);
      const lost = issue(r, 'xlsx.columnsLost');
      assert.equal(lost.count, 3);
      assert.equal(lost.sheet, 'S1');
      assert.equal(r.meta.integrity.issues.length, 1);
      assert.match(r.markdown, /^### Sheet: S1\b/);
      const warnings = r.meta.warnings.join();
      assert.match(warnings, /回退通用解析/);
      assert.match(warnings, /S1.*表宽.*3 列.*6 列.*右侧 3 列已被丢弃/);
      assert.equal(warnings.includes('cellXfs'), !cellXfs);
    }));
  }
  await t.test('B142-A1 无流式探测接受 XML 单引号，表名内的撇号不截断', () => noStream(async () => {
    const sheet = 'xl/worksheets/sheet1.xml';
    const rels = 'xl/_rels/workbook.xml.rels';
    const variants = [];
    for (const key of ['dimension', 'rels', 'cells', 'name']) {
      const parts = g8Parts({ dim: 'A1:C3', cellXfs: true });
      if (key === 'dimension') parts[sheet] = parts[sheet].replace('ref="A1:C3"', "ref='A1:C3'");
      if (key === 'rels') parts[rels] = parts[rels].replaceAll('"', "'");
      if (key === 'cells') {
        // 每行只剩 A–C 和 F，必须根据单元格坐标测量表宽。
        parts[sheet] = parts[sheet].replace(/<c r="[DE]\d+">.*?<\/c>/g, '').replace(/<c r="(\w+)"/g, "<c r='$1'");
      }
      if (key === 'name') parts['xl/workbook.xml'] = parts['xl/workbook.xml'].replace('name="S1"', 'name="Q1\'s"');
      const r = await convert(key + '.xlsx', zipSheet(parts));
      const lost = r.meta.integrity?.issues.find(i => i.code === 'xlsx.columnsLost');
      variants.push([key, r.error, r.meta.integrity?.status, lost?.sheet, lost?.count]);
    }
    assert.deepEqual(variants, ['dimension', 'rels', 'cells', 'name'].map(key =>
      [key, undefined, 'partial', key === 'name' ? "Q1's" : 'S1', 3]));
  }));
  await t.test('B142-A1 无流式回退探测表高，不误报完整或无声明的表', () => noStream(async () => {
    for (const dim of ['A1:F3', null]) {
      const r = await convert('wide.xlsx', makeSheet(dim, true));
      complete(r);
      assert.equal(r.markdown.match(/\b\d{2}\b/g)?.length, 18);
      assert.equal(r.meta.warnings.length, 1);
      assert.match(r.meta.warnings[0], /不支持流式解析.*回退通用解析/);
      assert.doesNotMatch(r.meta.warnings.join(), /表宽|表高|丢弃/);
    }
    const short = await convert('short.xlsx', makeSheet('A1:F2', true));
    assert.equal(issue(short, 'xlsx.rowsLost').count, 1);
    assert.match(short.meta.warnings.join(), /表高.*下方 1 行已被丢弃/);
  }));
  await t.test('B142-A2/A8 无流式回退按原表名和顺序读取前五表并报告未读表', () => noStream(async () => {
    const r = await convert('real-multisheet.xlsx');
    assert.equal(r.meta.backend, 'read-excel-file');
    assert.deepEqual(r.markdown.match(/^### Sheet: .+$/gm), [1,2,3,4,5].map(i => '### Sheet: Sheet' + i));
    const skipped = issue(r, 'xlsx.sheets');
    assert.equal(skipped.count, 1);
    assert.deepEqual(skipped.sheets, ['Sheet6']);
    assert.equal(r.meta.truncated, true);
    assert.match(r.markdown, /^<!-- doc2md: 内容已截断.*另有 1 个 sheet 未读取/);
    assert.match(r.meta.warnings.join(), /另有 1 个 sheet 未读取/);
    assert.equal(r.markdown.match(/DOC2MD-XLSX-MULTI-2026/g)?.length, 5);
    const ordered = await convert('sample-shuffle-sheets.xlsx');
    complete(ordered);
    assert.match(ordered.markdown, /### Sheet: First[\s\S]*BBB[\s\S]*### Sheet: Second[\s\S]*AAA/);
  }));
  await t.test('B142-A2 无流式丢列时结果卡、批次和展开详情均可见', () => noStream(async () => {
    await page.setInputFiles('#fileInput', { name: 'narrow.xlsx', mimeType: 'application/octet-stream',
      buffer: makeSheet('A1:C3', true) });
    const row = page.locator('#results .result-row');
    await row.waitFor();
    await page.waitForFunction(() => !document.body.classList.contains('is-busy'));
    assert.ok(await row.getByText('转换完成，但部分内容未能呈现/导出', { exact: true }).isVisible());
    assert.match(await page.locator('#resultsCount').innerText(), /1 个部分成功/);
    await row.locator('summary').click();
    assert.match(await row.locator('details').innerText(), /S1.*右侧 3 列已被丢弃/);
  }));
  await t.test('B142-A2 PDF 跳页与保留文本层', async () => {
    await open();
    const partial = await convert('sample-skip.pdf');
    assert.match(partial.markdown, /Text layer kept/);
    assert.equal(issue(partial, 'pdf.skipped').page, 2);
    assert.equal(issue(await convert('sample-lowtext.pdf'), 'pdf.textOnly').page, 1);
  });
  await t.test('B142-A3 PDF 全部跳页必须失败', async () => {
    const r = await convert('sample-all-skipped.pdf');
    failed(r);
    assert.match(r.error, /2 页/);
  });
  const upload = async names => {
    await open();
    await page.setInputFiles('#fileInput', names.map(file));
    await page.waitForFunction(n => document.querySelectorAll('#results .result-row').length === n &&
      !document.body.classList.contains('is-busy'), names.length);
    return page.locator('#results .result-row');
  };
  await t.test('B142-A2 手机单件默认可见，详情不触发预览', async () => {
    for (const [name, detail] of [[mixed,/7 张.*WMF.*zip/i], ['real-multisheet.xlsx',/1 个.*未读取/], ['sample-skip.pdf',/第 2 页.*跳过/]]) {
      const row = await upload([name]);
      await row.scrollIntoViewIfNeeded();
      const text = row.getByText('转换完成，但部分内容未能呈现/导出', {exact:true});
      assert.ok(await text.isVisible(), name);
      const box = await text.boundingBox();
      assert.ok(box.y >= 0 && box.y + box.height <= 800 && box.x >= 0 && box.x + box.width <= 360);
      assert.match(await page.locator('#status').textContent(), /1 个部分成功/);
      assert.ok(await page.locator('#resultsCount').isVisible());
      assert.match(await page.locator('#resultsCount').innerText(), /1 个部分成功/);
      assert.equal(await row.locator('details').getAttribute('open'), null);
      await row.locator('summary').click();
      assert.match(await row.locator('details').innerText(), detail);
      await row.locator('.row-select').check();
      assert.ok(await row.locator('.row-preview').isVisible());
    }
  });
  await t.test('B142-A2 混合批次成功、降级、失败分别计数', async () => {
    const rows = await upload(['sample.txt', mixed, 'sample-all-skipped.pdf']);
    assert.equal(await rows.locator('.row-error').count(), 1);
    assert.equal(await rows.locator('details').count(), 1);
    assert.match(await page.locator('#resultsCount').innerText(), /1 个部分成功.*1 个失败/);
    const status = await page.locator('#status').textContent();
    assert.match(status, /2 成功 \/ 1 失败/);
    assert.match(status, /1 个部分成功/);
  });
  const downloadInViewer = async (name, entry, limit) => {
    const row = await upload([name]);
    if (limit) await page.evaluate(n => { window.__doc2md.embedMaxBytes = n; }, limit);
    if (entry === 'menu') await clickRowMenuAction(page, row, '查看 Markdown');
    else await row.locator(entry).click();
    await page.locator('#mdViewer:not([hidden])').waitFor();
    if (entry === '.name') await page.click('#mdViewerRaw');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#mdViewerDownload')]);
    return { name: dl.suggestedFilename(), data: fs.readFileSync(await dl.path()) };
  };
  await t.test('B142-A4 预览按钮进入后下载 WMF，原件与引用对应', async () => {
    const dl = await downloadInViewer(mixed, '.row-preview');
    assert.match(dl.name, /\.zip$/);
    assert.match(await page.locator('#mdViewerStatus').innerText(), /WMF.*zip/i);
    const zip = readZip(dl.data);
    assert.equal(zip.find(p => p.name.endsWith('.md')).data.toString(), doc.markdown);
    assert.equal(zip.length, refs.length + 1);
    refs.forEach((m,i) => assert.deepEqual(zip.find(p => p.name === m[2]).data, expected(i)));
  });
  await t.test('B142-A4 点击结果行再切原文，普通 PNG 下载自包含 Markdown', async () => {
    const dl = await downloadInViewer('sample-image-alt.docx', '.name');
    assert.match(dl.name, /\.md$/);
    const md = dl.data.toString();
    assert.doesNotMatch(md, /\]\(assets\//);
    const embedded = [...md.matchAll(/data:image\/png;base64,([^)]+)/g)];
    assert.equal(embedded.length, 2);
    embedded.forEach(m => assert.deepEqual(Buffer.from(m[1], 'base64'), expected(0)));
  });
  await t.test('B142-A4 菜单进入预览，超限下载 ZIP，无图仍下载原文', async () => {
    const dl = await downloadInViewer('sample-image-alt.docx', 'menu', 1);
    assert.match(dl.name, /\.zip$/);
    assert.match(await page.locator('#mdViewerStatus').innerText(), /超过内嵌上限/);
    assert.equal(readZip(dl.data).filter(p => p.name.endsWith('.png')).length, 2);
    const plain = await downloadInViewer('sample.txt', 'menu');
    assert.equal(plain.name, 'sample.md');
    assert.equal(plain.data.toString(), (await convert('sample.txt')).markdown);
  });
  for (const viewer of [false, true]) {
    await t.test('B142-A4/A6 ' + (viewer ? '预览' : '菜单') + ' 原生缺 ZIP 写入能力时不写裸文件、不建议重试内嵌', async () => {
      const row = await upload([mixed]);
      await page.evaluate(() => {
        window.writes = [];
        window.Capacitor = { getPlatform: () => 'android', Plugins: { Doc2mdNative: {
          saveText: async () => { window.writes.push('saveText'); },
        } } };
        document.addEventListener('click', e => {
          if (e.target.closest('a[download]')) window.writes.push('download');
        }, true);
      });
      if (viewer) {
        await row.locator('.row-preview').click();
        await page.click('#mdViewerDownload');
      } else {
        await clickRowMenuAction(page, row, '图片内嵌');
      }
      const status = page.locator(viewer ? '#mdViewerStatus.error' : '#status.error');
      await status.waitFor({ timeout: 5000 });
      const msg = await status.innerText();
      assert.deepEqual(await page.evaluate(() => window.writes), []);
      assert.equal(await page.locator('#toast').innerText(), msg);
      assert.match(msg, /WMF.*保存失败.*zip.*写入能力/i);
      assert.doesNotMatch(msg, /改用.*内嵌|已自动改用|已保存/);
      assert.match(msg, /支持.*zip.*版本|浏览器/i);
    });
  }
  await t.test('B142-A4 单件内嵌前提示并自动改用 ZIP，原字节无断链', async () => {
    const row = await upload([mixed]);
    const [download] = await Promise.all([
      page.waitForEvent('download'), clickRowMenuAction(page, row, '图片内嵌'),
    ]);
    assert.match(download.suggestedFilename(), /\.zip$/);
    assert.match(await page.locator('#status').innerText(), /WMF.*zip/i);
    assert.ok(await page.locator('#toast').isVisible());
    assert.match(await page.locator('#toast').innerText(), /WMF.*zip/i);
    const zip = readZip(fs.readFileSync(await download.path()));
    const md = zip.find(p => p.name.endsWith('.md')).data.toString();
    assert.equal(md, doc.markdown);
    assert.equal(zip.length, 1 + refs.length);
    refs.forEach((m,i) => {
      const bytes = zip.find(p => p.name === m[2]).data;
      assert.deepEqual(bytes, expected(i));
      assert.deepEqual(bytes, Buffer.from(doc.meta.assets[i].bytes));
    });
  });
});

// ---------------------------------------------------------------------------
// 预览结构保真：图片 OCR 逐行记录、4 MB 截断边界与超长单表分段
// ---------------------------------------------------------------------------
const PREVIEW_TEXT_LIMIT = 4 * 1024 * 1024;

function buildOcrRecordFixture() {
  const lines = ['合成学习情况记录', '序号|姓名|编号|应修学时|已修学时|是否完成|模考成绩', ''];
  for (let i = 1; i <= 64; i += 1) {
    const n = String(i).padStart(2, '0');
    lines.push('第' + n + '条|记录甲' + n + '|编号乙' + n + '|22.00|' + (i % 5) + (i % 3 === 0 ? '未完成' : '未开始') + '|' + (60 + i) + '|' + (60 + i));
  }
  return lines.join('\n');
}

function buildTableBoundaryFixture() {
  const head = '表前说明文字。\n\n| 列甲 | 列乙 |\n| --- | --- |\n';
  const beforeMarker = '| 跨界 | ';
  const marker = 'CUT-TABLE-MARKER';
  const filler = '填'.repeat(2000);
  let text = head;
  let rows = 0;
  while (text.length + 2400 < PREVIEW_TEXT_LIMIT - 80) {
    rows += 1;
    text += '| 行' + String(rows).padStart(4, '0') + ' | ' + filler + ' |\n';
  }
  const padPrefix = '| 行补 | ';
  const padSuffix = ' |\n';
  const pad = PREVIEW_TEXT_LIMIT - 80 - text.length - padPrefix.length - padSuffix.length;
  assert.ok(pad > 0, '表格夹具填充不足');
  rows += 1;
  text += padPrefix + '填'.repeat(pad) + padSuffix;
  // 跨界行从 4 MB 前 80 字符处开始，边界落在该行内部。
  text += beforeMarker + marker + ' | ' + '跨界后续'.repeat(80) + ' |\n';
  text += '| 行尾 | 边界之后 |\n' + '尾后说明。'.repeat(20) + '\n';
  return { md: text, marker, completeRows: rows };
}

function buildFenceBoundaryFixture() {
  const head = '围栏前正文。\n\n\u0060\u0060\u0060js\n';
  const marker = 'CUT-FENCE-MARKER';
  const line = (n) => 'const v' + n + ' = ' + n + '; // ' + '填充'.repeat(4) + '\n';
  const lead = 'const boundary = ';
  let text = head;
  let i = 0;
  while (text.length + line(i + 1).length + 200 < PREVIEW_TEXT_LIMIT - 80) {
    i += 1;
    text += line(i);
  }
  const pad = PREVIEW_TEXT_LIMIT - 80 - text.length;
  assert.ok(pad > lead.length, '围栏夹具填充不足');
  text += lead + 'x'.repeat(pad - lead.length) + marker + 'y'.repeat(120) + ' = 1;\n';
  const lastCompleteLine = 'const v' + i + ' = ' + i + '; // ' + '填充'.repeat(4);
  for (let k = 0; k < 8; k += 1) text += 'const z' + k + ' = ' + k + ';\n';
  text += '\u0060\u0060\u0060\n\n围栏后正文不应出现在预览。\n';
  return { md: text, marker, lastCompleteLine, partialPrefix: lead };
}

function buildOpeningFenceBoundaryFixture(mode) {
  const head = '围栏前正文。\n\n';
  const opening = '\u0060\u0060\u0060js\n';
  const fillLine = '起始围栏前完整填充行，用于对齐 4 MB 边界。\n';
  const body = mode === 'line-end'
    ? 'const after = 1;\n\u0060\u0060\u0060\n\n围栏后正文不应出现在预览。\n'
    : 'x\n\u0060\u0060\u0060\n\n围栏后正文不应出现在预览。\n';
  const targetBefore = mode === 'line-end'
    ? PREVIEW_TEXT_LIMIT - opening.length
    : PREVIEW_TEXT_LIMIT - opening.length - 1;
  let text = head;
  while (text.length + fillLine.length + 2 <= targetBefore) text += fillLine;
  const remain = targetBefore - text.length - 1;
  assert.ok(remain > 0, '起始围栏夹具填充不足');
  text += '填'.repeat(remain) + '\n' + opening + body;
  return { md: text, marker: '起始围栏前完整填充行' };
}

function buildSurrogateBoundaryFixture() {
  const head = '代理对测试开头\n\n';
  const pad = PREVIEW_TEXT_LIMIT - 1 - head.length;
  return head + '中'.repeat(pad) + '😀尾' + '后'.repeat(64);
}

function buildLongTableFixture(rows, separator) {
  const lines = ['| 列甲 | 列乙 |', separator || '| --- | --- |'];
  for (let i = 1; i <= rows; i += 1) lines.push('| 长表行' + String(i).padStart(4, '0') + ' | 值' + String(i).padStart(4, '0') + ' |');
  return lines.join('\n') + '\n';
}

test('图片 OCR 逐行记录预览保留行界且导出原文不变', async (t) => {
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在');
  let chromium;
  try { chromium = await loadPlaywright(); } catch (e) { assert.fail(e.message); return; }
  const server = await startServer(ROOT);
  try {
    let browser;
    try { browser = await launchBrowser(chromium); } catch (e) { assert.fail(e.message); return; }
    try {
      const ctx = await browser.newContext({ viewport: { width: 412, height: 892 }, acceptDownloads: true });
      const page = await ctx.newPage();
      const errs = [];
      page.on('pageerror', (e) => errs.push(String(e.message)));
      await page.addInitScript(() => {
        window.__clip = '';
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText: async (text) => { window.__clip = text; } },
        });
      });
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });

      const fixture = buildOcrRecordFixture();
      const recordCount = fixture.split('\n').filter((line) => line.startsWith('第')).length;
      assert.ok(recordCount >= 60, '测试夹具逐行记录不足 60 条：' + recordCount);
      await page.evaluate((text) => {
        window.Tesseract = {
          createWorker: async () => ({
            setParameters: async () => {},
            recognize: async () => ({ data: { text, confidence: 98 } }),
            terminate: async () => {},
          }),
        };
      }, fixture);

      await t.test('逐行记录在预览中逐条可辨，顺序与原文一致', async () => {
        const png = Buffer.from(PNG_1PX.split(',')[1], 'base64');
        await page.setInputFiles('input[type=file]', {
          name: 'ocr-records.png',
          mimeType: 'image/png',
          buffer: png,
        });
        await page.waitForSelector('.result-row:not(.failed)', { timeout: 15000 });
        await page.waitForFunction(() => !document.body.classList.contains('is-busy'), null, { timeout: 15000 });
        const raw = await page.evaluate(() => document.querySelector('.result-row textarea.md').value);
        assert.equal(raw, fixture, 'OCR 转换输出被意外改写');
        await page.locator('.result-row .row-preview').click();
        await page.waitForSelector('#mdViewer:not([hidden]) .md-preview', { timeout: 5000 });
        const view = await page.evaluate(() => {
          const box = document.querySelector('#mdViewerBody .md-preview');
          return {
            innerText: box.innerText,
            textContent: box.textContent,
            br: box.querySelectorAll('br').length,
            paragraphs: box.querySelectorAll('p').length,
          };
        });
        const lines = view.innerText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
        const expected = fixture.split('\n').map((line) => line.trim()).filter(Boolean);
        assert.equal(lines.length, expected.length, '预览视觉行数与原文不一致：' + lines.length + ' / ' + expected.length);
        assert.ok(view.br >= expected.length - 2, '预览未生成逐行边界（<br> 不足）：' + view.br);
        assert.deepEqual(lines, expected, '预览逐行内容或顺序与原文不一致');
        const records = lines.filter((line) => line.startsWith('第'));
        assert.equal(records.length, recordCount, '预览中可辨记录条数不符');
        for (let i = 0; i < recordCount; i += 1) {
          assert.ok(records[i].includes('记录甲' + String(i + 1).padStart(2, '0')), '记录顺序错乱：' + records[i]);
        }
        assert.ok(!view.textContent.includes('\uFFFD'), '预览出现替换字符');
      });

      await t.test('预览态复制与下载仍为完整原文', async () => {
        const raw = await page.evaluate(() => document.querySelector('#mdViewerBody .md-preview')
          ? document.querySelector('.result-row textarea.md').value : '');
        await page.click('#mdViewerCopy');
        await page.waitForFunction((text) => window.__clip === text, raw, { timeout: 5000 });
        assert.equal(await page.evaluate(() => window.__clip), raw, '预览态复制改变了原文');
        const [dl] = await Promise.all([
          page.waitForEvent('download', { timeout: 5000 }),
          page.click('#mdViewerDownload'),
        ]);
        assert.match(dl.suggestedFilename(), /\.md$/);
        assert.equal(fs.readFileSync(await dl.path(), 'utf8'), raw, '预览态下载改变了原文');
        await page.click('#mdViewerRaw');
        const rawView = await page.evaluate(() => {
          const ta = document.querySelector('#mdViewerBody textarea.md-viewer-raw');
          return ta ? ta.value : null;
        });
        assert.equal(rawView, raw, '原文视图与转换原文不一致');
        await page.click('#mdViewerClose');
      });

      await t.test('普通 Markdown 段落软换行保持默认合并语义', async () => {
        await page.evaluate(() => { document.getElementById('results').innerHTML = ''; });
        await page.setInputFiles('input[type=file]', {
          name: 'soft-lines.md',
          mimeType: 'text/markdown',
          buffer: Buffer.from('普通段落第一行\n普通段落第二行\n'),
        });
        await page.waitForSelector('.result-row:not(.failed)', { timeout: 15000 });
        await page.locator('.result-row .row-preview').click();
        await page.waitForSelector('#mdViewer:not([hidden]) .md-preview', { timeout: 5000 });
        const soft = await page.evaluate(() => {
          const box = document.querySelector('#mdViewerBody .md-preview');
          return {
            br: box.querySelectorAll('br').length,
            paragraphs: box.querySelectorAll('p').length,
            text: box.textContent,
          };
        });
        assert.equal(soft.paragraphs, 1, '普通软换行被拆成多个段落');
        assert.equal(soft.br, 0, '普通软换行被错误改成硬换行');
        assert.ok(soft.text.includes('普通段落第一行') && soft.text.includes('普通段落第二行'));
        await page.click('#mdViewerClose');
      });

      await t.test('标准 GFM 表格与 DOMPurify 安全清洗不回退', async () => {
        await page.evaluate(() => {
          document.getElementById('results').innerHTML = '';
          window.__xss = undefined;
          window.__purifyCalls = 0;
          if (!window.__purifySpy) {
            const orig = window.DOMPurify.sanitize;
            window.DOMPurify.sanitize = function () {
              window.__purifyCalls += 1;
              return orig.apply(this, arguments);
            };
            window.__purifySpy = true;
          }
        });
        const md = [
          '| 项目 | 状态 |',
          '| --- | --- |',
          '| 甲 | 完成 |',
          '| 乙 | 进行中 |',
          '',
          '<img src="x" onerror="window.__xss=1">',
          '',
          '<script>window.__xss=2</script>',
          '',
          '[链接](javascript:window.__xss=3)',
        ].join('\n');
        await page.setInputFiles('input[type=file]', {
          name: 'table-safety.md',
          mimeType: 'text/markdown',
          buffer: Buffer.from(md),
        });
        await page.waitForSelector('.result-row:not(.failed)', { timeout: 15000 });
        await page.locator('.result-row .row-preview').click();
        await page.waitForSelector('#mdViewer:not([hidden]) .md-preview', { timeout: 5000 });
        const out = await page.evaluate(() => {
          const box = document.querySelector('#mdViewerBody .md-preview');
          const html = box.innerHTML;
          return {
            html,
            th: box.querySelectorAll('table th').length,
            td: box.querySelectorAll('table td').length,
            xss: window.__xss,
            calls: window.__purifyCalls,
            dangerous: /<script\b|<iframe\b|\son[a-z]+\s*=|javascript:/i.test(html),
          };
        });
        assert.equal(out.th, 2, '标准 GFM 表格表头丢失');
        assert.equal(out.td, 4, '标准 GFM 表格数据单元格丢失');
        assert.equal(out.dangerous, false, '预览仍含未消毒的危险面：' + out.html.slice(0, 240));
        assert.equal(out.xss, undefined, '预览触发了 XSS');
        assert.ok(out.calls > 0, 'DOMPurify 未在预览链路上调用');
        await page.click('#mdViewerClose');
      });

      assert.deepEqual(errs, [], '页面有 JS 错误：' + JSON.stringify(errs));
      await ctx.close();
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

test('预览 4 MB 截断保持表格、代码围栏与代理对结构完整', async (t) => {
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在');
  let chromium;
  try { chromium = await loadPlaywright(); } catch (e) { assert.fail(e.message); return; }
  const server = await startServer(ROOT);
  try {
    let browser;
    try { browser = await launchBrowser(chromium); } catch (e) { assert.fail(e.message); return; }
    try {
      const ctx = await browser.newContext({ viewport: { width: 412, height: 892 } });
      const page = await ctx.newPage();
      const errs = [];
      page.on('pageerror', (e) => errs.push(String(e.message)));
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });

      const mountSummary = (text, mode, extra) => page.evaluate(({ md, kind, opt }) => {
        const old = document.getElementById('probe-boundary');
        if (old) old.remove();
        const d = document.createElement('div');
        d.id = 'probe-boundary';
        document.body.appendChild(d);
        window.__doc2md.mountPreview(d, md);
        let clicks = 0;
        while (d.querySelector('.md-more') && clicks < 100) {
          d.querySelector('.md-more').click();
          clicks += 1;
        }
        const checkBroken = (s) => {
          if (s.includes('\uFFFD')) return true;
          for (let i = 0; i < s.length; i += 1) {
            const code = s.charCodeAt(i);
            if (code >= 0xd800 && code <= 0xdbff) {
              const next = s.charCodeAt(i + 1);
              if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
              i += 1;
            } else if (code >= 0xdc00 && code <= 0xdfff) {
              return true;
            }
          }
          return false;
        };
        const base = {
          cut: !!d.querySelector('.md-cut'),
          cutInPre: !!d.querySelector('pre .md-cut, .md-cut pre'),
          clicks,
          moreLeft: !!d.querySelector('.md-more'),
          brokenUnicode: checkBroken(d.textContent),
        };
        let out = base;
        if (kind === 'table') {
          const tables = [...d.querySelectorAll('table')];
          const headCounts = tables.map((table) => table.querySelectorAll('thead th').length);
          const badRows = [];
          let dataRows = 0;
          let sawPadRow = false;
          for (const table of tables) {
            for (const tr of table.querySelectorAll('tbody tr')) {
              dataRows += 1;
              const cells = [...tr.querySelectorAll('td')].map((td) => td.textContent);
              if (cells[0] === '行补') sawPadRow = true;
              if (cells.length !== 2 || !/^行(?:\d{4}|补)$/.test(cells[0] || '') || !cells[1]) {
                if (badRows.length < 5) badRows.push(cells);
              }
            }
          }
          const text = d.textContent;
          out = {
            ...base,
            tableCount: tables.length,
            headCounts,
            dataRows,
            badRows,
            sawPadRow,
            hasMarker: text.includes(opt.marker),
            hasCross: text.includes('跨界'),
            hasTail: text.includes('尾后说明'),
          };
        } else if (kind === 'fence') {
          const codes = [...d.querySelectorAll('pre code')];
          const codeHas = (needle) => codes.some((code) => code.textContent.includes(needle));
          const text = d.textContent;
          out = {
            ...base,
            preCount: d.querySelectorAll('pre').length,
            codeHasLastLine: codeHas(opt.lastCompleteLine),
            codeHasPartial: codeHas(opt.partialPrefix) || codeHas(opt.marker),
            codeHasCutHint: codeHas('渲染预览已截断'),
            textHasMarker: text.includes(opt.marker),
            textHasAfter: text.includes('围栏后正文不应出现在预览'),
          };
        } else if (kind === 'surrogate') {
          out = { ...base, hasHead: d.textContent.includes('代理对测试开头') };
        } else if (kind === 'opening-fence') {
          const pres = [...d.querySelectorAll('pre')];
          out = {
            ...base,
            preCount: pres.length,
            emptyPreCount: pres.filter((pre) => {
              const code = pre.querySelector('code');
              return !code || code.textContent === '';
            }).length,
            codeCount: d.querySelectorAll('code').length,
            textHasMarker: d.textContent.includes(opt.marker),
            textHasAfter: d.textContent.includes('围栏后正文不应出现在预览'),
          };
        }
        d.remove();
        return out;
      }, { md: text, kind: mode, opt: extra || {} });

      await t.test('边界落在表格行中间：保留完整表格行，不出现半行', async () => {
        const fixture = buildTableBoundaryFixture();
        assert.ok(fixture.md.length > PREVIEW_TEXT_LIMIT, '表格夹具未超过 4 MB');
        const out = await mountSummary(fixture.md, 'table', { marker: fixture.marker });
        assert.equal(out.cut, true, '>4 MB 未出现截断提示');
        assert.equal(out.cutInPre, false, '截断提示被包进代码块');
        assert.equal(out.moreLeft, false, '截断内容未全部渲染完成');
        assert.ok(out.tableCount >= 1, '截断后未渲染出表格');
        assert.equal(out.hasMarker, false, '截断行残片出现在预览：' + fixture.marker);
        assert.equal(out.hasCross, false, '不完整表格行出现在预览');
        assert.equal(out.hasTail, false, '4 MB 之后的正文未被截断');
        assert.equal(out.sawPadRow, true, '边界前的完整表格行缺失');
        assert.deepEqual(out.badRows, [], '出现不完整或截断的表格行：' + JSON.stringify(out.badRows));
        assert.equal(out.dataRows, fixture.completeRows, '完整表格行数量不符：' + out.dataRows + ' / ' + fixture.completeRows);
        assert.ok(out.headCounts.every((n) => n === 2), '续段表格表头不完整：' + JSON.stringify(out.headCounts));
        assert.equal(out.brokenUnicode, false, '截断后出现破损字符或孤立代理项');
      });

      await t.test('边界落在代码围栏中间：保留完整代码行并关闭围栏', async () => {
        const fixture = buildFenceBoundaryFixture();
        assert.ok(fixture.md.length > PREVIEW_TEXT_LIMIT, '围栏夹具未超过 4 MB');
        const out = await mountSummary(fixture.md, 'fence', {
          marker: fixture.marker,
          lastCompleteLine: fixture.lastCompleteLine,
          partialPrefix: fixture.partialPrefix,
        });
        assert.equal(out.cut, true, '>4 MB 未出现截断提示');
        assert.equal(out.cutInPre, false, '截断提示被包进代码块');
        assert.ok(out.preCount >= 1, '围栏内容未渲染为代码块');
        assert.equal(out.textHasMarker, false, '不完整代码行残片出现在预览：' + fixture.marker);
        assert.equal(out.codeHasPartial, false, '跨界代码行残片留在代码块中');
        assert.equal(out.codeHasLastLine, true, '截断前完整代码行缺失');
        assert.equal(out.codeHasCutHint, false, '截断提示落入未闭合代码围栏');
        assert.equal(out.textHasAfter, false, '4 MB 之后的正文未被截断');
        assert.equal(out.moreLeft, false, '截断内容未全部渲染完成');
        assert.equal(out.brokenUnicode, false, '截断后出现破损字符或孤立代理项');
      });

      await t.test('边界落在代理对之间：不产生孤立代理项或替换字符', async () => {
        const source = buildSurrogateBoundaryFixture();
        assert.ok(source.length > PREVIEW_TEXT_LIMIT, '代理对夹具未超过 4 MB');
        const out = await mountSummary(source, 'surrogate');
        assert.equal(out.cut, true, '>4 MB 未出现截断提示');
        assert.equal(out.brokenUnicode, false, '代理对被切开或出现替代字符');
        assert.equal(out.hasHead, true, '截断前正文缺失');
        assert.equal(out.moreLeft, false, '截断内容未全部渲染完成');
      });

      const openingCases = [
        { label: '起始围栏行末字符恰在 4 MB 边界', mode: 'line-end' },
        { label: '围栏正文仅 1 字节触发闭合回退', mode: 'body-one' },
      ];
      for (const c of openingCases) {
        await t.test(c.label + '：不补孤立围栏或空代码块', async () => {
          const fixture = buildOpeningFenceBoundaryFixture(c.mode);
          assert.ok(fixture.md.length > PREVIEW_TEXT_LIMIT, c.label + ' 夹具未超过 4 MB');
          const out = await mountSummary(fixture.md, 'opening-fence', { marker: fixture.marker });
          assert.equal(out.cut, true, c.label + ' >4 MB 未出现截断提示');
          assert.equal(out.moreLeft, false, c.label + ' 截断内容未全部渲染完成');
          assert.equal(out.textHasMarker, true, c.label + ' 截断前正文缺失');
          assert.equal(out.textHasAfter, false, c.label + ' 4 MB 之后的正文未被截断');
          assert.equal(out.preCount, 0, c.label + ' 出现孤立围栏渲染的代码块');
          assert.equal(out.emptyPreCount, 0, c.label + ' 出现空 <pre><code>');
          assert.equal(out.codeCount, 0, c.label + ' 出现多余的 <code> 节点');
          assert.equal(out.brokenUnicode, false, c.label + ' 截断后出现破损字符或孤立代理项');
        });
      }

      assert.deepEqual(errs, [], '页面有 JS 错误：' + JSON.stringify(errs));
      await ctx.close();
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});

test('超长单表分段续渲染保持有效表格结构与首屏预算', async (t) => {
  assert.ok(fs.existsSync(PAGE), 'index.html 不存在');
  let chromium;
  try { chromium = await loadPlaywright(); } catch (e) { assert.fail(e.message); return; }
  const server = await startServer(ROOT);
  try {
    let browser;
    try { browser = await launchBrowser(chromium); } catch (e) { assert.fail(e.message); return; }
    try {
      const ctx = await browser.newContext({ viewport: { width: 412, height: 892 } });
      const page = await ctx.newPage();
      const errs = [];
      page.on('pageerror', (e) => errs.push(String(e.message)));
      await page.goto(server.base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 15000 });

      const rowCount = 900;
      const table = buildLongTableFixture(rowCount);
      const first = await page.evaluate((md) => {
        const d = document.createElement('div');
        d.id = 'probe-long-table';
        document.body.appendChild(d);
        window.__doc2md.mountPreview(d, md);
        const tables = [...d.querySelectorAll('table')];
        return {
          more: !!d.querySelector('.md-more'),
          tables: tables.length,
          rows: tables.reduce((n, table) => n + table.querySelectorAll('tbody tr').length, 0),
          paragraphsWithPipes: [...d.querySelectorAll('p')].filter((p) => p.textContent.includes('|')).length,
          firstTokens: (d.textContent.match(/长表行\d{4}/g) || []).length,
        };
      }, table);
      assert.equal(first.more, true, '超长单表未触发分段');
      assert.equal(first.tables, 1, '首段应渲染为表格');
      assert.equal(first.paragraphsWithPipes, 0, '首段出现带竖线的纯文本');
      assert.ok(first.rows >= 240 && first.rows <= 400, '首屏表格行预算被取消或放宽：' + first.rows);
      assert.ok(first.firstTokens < rowCount, '首段已包含全表，未分段');

      const all = await page.evaluate(async (md) => {
        const d = document.createElement('div');
        d.id = 'probe-long-table-all';
        document.body.appendChild(d);
        window.__doc2md.mountPreview(d, md);
        let clicks = 0;
        while (d.querySelector('.md-more') && clicks < 50) {
          d.querySelector('.md-more').click();
          clicks += 1;
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
        const tables = [...d.querySelectorAll('table')];
        const rowsPerTable = tables.map((table) => table.querySelectorAll('tbody tr').length);
        const headCounts = tables.map((table) => table.querySelectorAll('thead th').length);
        const tokens = [...d.querySelectorAll('td')].map((td) => td.textContent)
          .filter((text) => text.startsWith('长表行'));
        return {
          clicks,
          moreLeft: !!d.querySelector('.md-more'),
          tables: tables.length,
          rowsPerTable,
          headCounts,
          tokens,
          paragraphsWithPipes: [...d.querySelectorAll('p')].filter((p) => p.textContent.includes('|')).length,
          done: d.textContent.includes('已全部渲染'),
        };
      }, table);
      assert.ok(all.clicks > 0, '未发生续渲染');
      assert.equal(all.moreLeft, false, '续渲染后仍余继续渲染按钮');
      assert.equal(all.done, true, '续渲染完成后缺少完成标记');
      assert.ok(all.tables >= 2, '续段未保持表格结构，表格数：' + all.tables);
      assert.equal(all.paragraphsWithPipes, 0, '续段退化为带竖线的纯文本');
      assert.ok(all.rowsPerTable.every((n) => n > 0 && n <= 400), '分段表格行数超出首屏预算：' + JSON.stringify(all.rowsPerTable));
      assert.ok(all.headCounts.every((n) => n === 2), '续段表格表头缺失或不完整：' + JSON.stringify(all.headCounts));
      assert.equal(all.tokens.length, rowCount, '续渲染后表格行数不完整：' + all.tokens.length + ' / ' + rowCount);
      for (let i = 0; i < rowCount; i += 1) {
        assert.equal(all.tokens[i], '长表行' + String(i + 1).padStart(4, '0'), '续渲染后表格行顺序或内容错乱');
      }

      await t.test('短横线与对齐分隔符的超长单表续段保持表格结构', async () => {
        const cases = [
          { label: '短横线分隔符 | - | -- |', separator: '| - | -- |' },
          { label: '对齐分隔符 | :--- | ---: |', separator: '| :--- | ---: |' },
        ];
        const rows = 500;
        for (const c of cases) {
          const md = buildLongTableFixture(rows, c.separator);
          const all = await page.evaluate(async (text) => {
            const old = document.getElementById('probe-long-table-sep');
            if (old) old.remove();
            const d = document.createElement('div');
            d.id = 'probe-long-table-sep';
            document.body.appendChild(d);
            window.__doc2md.mountPreview(d, text);
            let clicks = 0;
            while (d.querySelector('.md-more') && clicks < 50) {
              d.querySelector('.md-more').click();
              clicks += 1;
              await new Promise((resolve) => setTimeout(resolve, 0));
            }
            const tables = [...d.querySelectorAll('table')];
            const tokens = [...d.querySelectorAll('td')].map((td) => td.textContent)
              .filter((text) => text.startsWith('长表行'));
            const result = {
              clicks,
              moreLeft: !!d.querySelector('.md-more'),
              tables: tables.length,
              headCounts: tables.map((table) => table.querySelectorAll('thead th').length),
              paragraphsWithPipes: [...d.querySelectorAll('p')].filter((p) => p.textContent.includes('|')).length,
              tokens,
            };
            d.remove();
            return result;
          }, md);
          assert.ok(all.clicks > 0, c.label + ' 未触发分段');
          assert.equal(all.moreLeft, false, c.label + ' 续渲染后仍余继续渲染按钮');
          assert.ok(all.tables >= 2, c.label + ' 续段未保持表格结构，表格数：' + all.tables);
          assert.equal(all.paragraphsWithPipes, 0, c.label + ' 续段退化为带竖线的纯文本');
          assert.ok(all.headCounts.every((n) => n === 2), c.label + ' 续段表头缺失或不完整：' + JSON.stringify(all.headCounts));
          assert.equal(all.tokens.length, rows, c.label + ' 续渲染后表格行数不完整：' + all.tokens.length + ' / ' + rows);
          for (let i = 0; i < rows; i += 1) {
            assert.equal(all.tokens[i], '长表行' + String(i + 1).padStart(4, '0'), c.label + ' 续渲染后表格行顺序或内容错乱');
          }
        }
      });

      assert.deepEqual(errs, [], '页面有 JS 错误：' + JSON.stringify(errs));
      await ctx.close();
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});
