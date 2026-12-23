/* guard-selftest.mjs —— 守卫自测（正例 + **负例必红**）：deploy-smoke / audit-delivery
 *
 * 为什么需要它：这两个守卫分别出现过「假绿」（deploy-smoke：单引号引用、`..` 逃逸）
 * 与「假红」（audit-delivery：把传递链告警记到交付包头上）。**守卫自己必须能被测红**，
 * 否则「修好了」只是又一次口头承诺。
 *
 * 用法：node tools/guard-selftest.mjs   → 全部断言通过 exit 0；任一失败 exit 1
 * 夹具写在 `.tmp/guard-selftest/`（gitignored，每次运行重建 → 幂等）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkSite } from './deploy-smoke.mjs';
import { checkVendorManifest, deliveryVersions, DELIVERY_FACE, itemsFromAuditJson, judged } from './audit-delivery.mjs';
import { checkBaseline, loadActual, BASELINE_NEGATIVES, reconcileTap } from './baseline-check.mjs';
import { SELF_CLEAN_TARGETS, checkForbiddenPath, selfCleanCheck } from './privacy-gate.mjs';
import { resolveFixturesDir } from './measure-xlsx-peak.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = path.join(ROOT, '.tmp', 'guard-selftest');
const results = [];
const ok = (name, cond, detail) => results.push({ name, pass: !!cond, detail: detail || '' });

/* ---------- 夹具：最小站点 ---------- */
function mkSite(name, { scriptTag = '', manifestExtra = {}, extraTop = [] } = {}) {
  const site = path.join(TMP, name);
  fs.rmSync(site, { recursive: true, force: true });
  for (const d of ['vendor', 'langs', 'icons']) fs.mkdirSync(path.join(site, d), { recursive: true });
  fs.writeFileSync(path.join(site, 'index.html'), `<!doctype html><html><body>${scriptTag}</body></html>`, 'utf8');
  fs.writeFileSync(path.join(site, 'sw.js'), "const PRECACHE = ['./index.html'];\n", 'utf8');
  fs.writeFileSync(path.join(site, 'vendor', 'real.js'), '//\n', 'utf8');
  fs.writeFileSync(path.join(site, 'icons', 'icon-192.png'), 'x', 'utf8');
  fs.writeFileSync(
    path.join(site, 'manifest.json'),
    JSON.stringify({ icons: [{ src: './icons/icon-192.png' }], start_url: './index.html', scope: './', ...manifestExtra }),
    'utf8'
  );
  fs.writeFileSync(path.join(site, '.nojekyll'), '', 'utf8');
  for (const f of extraTop) {
    fs.mkdirSync(path.dirname(path.join(site, f)), { recursive: true });
    fs.writeFileSync(path.join(site, f), 'x', 'utf8');
  }
  return site;
}
fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });
// 假绿 B 用的站点外文件（父目录里恰好有同名文件）
fs.writeFileSync(path.join(ROOT, '.tmp', 'guard-selftest-outside.js'), '// outside\n', 'utf8');

/* ---------- deploy-smoke ---------- */
const healthy = mkSite('healthy', { scriptTag: '<script src="./vendor/real.js"></script>' });
let r = checkSite(healthy);
ok('deploy-smoke 正例：健康站点 PASS', r.ok, JSON.stringify(r.errors));

r = checkSite(mkSite('neg-quote', { scriptTag: "<script src='./vendor/missing.js'></script>" }));
ok('deploy-smoke 负例：单引号引用缺失文件必红（原假绿 A）', !r.ok && r.errors.some((e) => e.includes('missing.js')), JSON.stringify(r.errors));

r = checkSite(mkSite('neg-dotdot', { scriptTag: '<script src="../guard-selftest-outside.js"></script>' }));
/* 判据：**必须红**（原实现会命中站点外的同名文件 → 假绿）。
 * 注：报「缺」而非「越界」是**正确**的 —— 浏览器按站点根解析 `../x` → 请求 `/x`（站点内不存在），
 * 所以「站点里没有这个资源」就是事实；错误文案里会额外提示「含 `..` 段，勿依赖站点外文件」。 */
ok(
  'deploy-smoke 负例：`../` 引用不再命中站点外文件（原假绿 B）',
  !r.ok && r.errors.some((e) => e.includes('guard-selftest-outside.js') && e.includes('..')),
  JSON.stringify(r.errors)
);

r = checkSite(mkSite('neg-icon', { manifestExtra: { icons: [{ src: './icons/not-there.png' }] } }));
ok('deploy-smoke 负例：manifest 图标缺失必红', !r.ok && r.errors.some((e) => e.includes('not-there.png')), JSON.stringify(r.errors));

r = checkSite(mkSite('neg-deny', { extraTop: ['docs/secret.md'] }));
ok('deploy-smoke 负例：站点目录混入 docs/ 必红', !r.ok && r.errors.some((e) => e.includes('docs')), JSON.stringify(r.errors));

r = checkSite(mkSite('neg-srcset', { scriptTag: '<img srcset="./icons/ok.png 1x, ./icons/missing-2x.png 2x">' }));
ok('deploy-smoke 负例：srcset 里的缺失候选必红', !r.ok && r.errors.some((e) => e.includes('missing-2x.png')), JSON.stringify(r.errors));

/* ---------- audit-delivery ---------- */
const transitiveOnly = { vulnerabilities: { 'pdfjs-dist': { name: 'pdfjs-dist', severity: 'critical', via: ['tar'], nodes: [] } } };
let j = judged(itemsFromAuditJson(transitiveOnly));
ok('audit-delivery 负例：字符串 via（传递链）**不阻断**（原假红）', j.blocked.length === 0 && j.ignored.some((x) => x.transitive), JSON.stringify(j.blocked));

const realAdvisory = {
  vulnerabilities: {
    'read-excel-file': {
      name: 'read-excel-file',
      severity: 'critical',
      via: [{ source: 9999999, name: 'read-excel-file', url: 'https://github.com/advisories/GHSA-selftest-0000-0000', title: '自测负例', severity: 'critical' }],
      nodes: [],
    },
  },
};
j = judged(itemsFromAuditJson(realAdvisory));
ok('audit-delivery 负例：交付面未豁免 critical 仍必红', j.blocked.length === 1 && j.blocked[0].pkg === 'read-excel-file', JSON.stringify(j.blocked));

const allowlisted = {
  vulnerabilities: {
    'pdfjs-dist': {
      name: 'pdfjs-dist',
      severity: 'high',
      via: [{ source: 1118732, name: 'pdfjs-dist', url: 'https://github.com/advisories/GHSA-wgrm-67xf-hhpq', title: 'CVE-2024-4367', severity: 'high' }],
      nodes: [],
    },
  },
};
j = judged(itemsFromAuditJson(allowlisted));
ok('audit-delivery 正例：豁免清单命中 → 不阻断', j.blocked.length === 0 && j.allowed.length === 1, JSON.stringify(j.blocked));

const empty = deliveryVersions({ packages: {} });
ok(
  'audit-delivery 负例：交付面缺包必红（原静默少审）',
  empty.missing.length === DELIVERY_FACE.length && empty.versions.size === 0,
  JSON.stringify(empty.missing)
);

const real = deliveryVersions();
ok('audit-delivery 正例：当前锁文件六位交付面成员齐全', real.missing.length === 0 && real.versions.size === DELIVERY_FACE.length, JSON.stringify(real.missing));

const manifestPath = path.join(ROOT, 'tools', 'vendor-manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const tampered = JSON.parse(JSON.stringify(manifest));
tampered.assets[0].size = tampered.assets[0].size + 1;
let v = checkVendorManifest(tampered, real.lock);
ok('audit-delivery 负例：vendor 清单大小漂移必红', v.errors.some((e) => e.includes('大小漂移')), JSON.stringify(v.errors));
v = checkVendorManifest(manifest, real.lock);
ok('audit-delivery 正例：vendor 清单与实际一致', v.errors.length === 0, JSON.stringify(v.errors));

/* ---------- baseline（docs/BASELINE.json · 2026-09-19） ----------
 * 四个负例包括三种篡改（产物哈希改一位 / 契约数改一个 / tag_sha 改一位）
 *   + ⭐ 2026-10-10 增补：source_commit 换成**取不到的提交**（可达性 —— 见 baseline-check.mjs 的 reachabilityOf）。
 * **守卫自己必须能被测红** —— 不加负例的守卫等于没有守卫。 */
const baseline = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'BASELINE.json'), 'utf8'));
const baselineActual = loadActual(baseline);
for (const neg of BASELINE_NEGATIVES) {
  const r = checkBaseline(neg.mutate(structuredClone(baseline)), baselineActual);
  ok(`baseline 负例：${neg.name} 必红`, r.errors.some((e) => neg.expect.test(e)), JSON.stringify(r.errors));
}

// 用不完整的目录验证分流。日常入口必须整组跳过，专用入口必须在启动浏览器前拒绝。
const partial = path.join(TMP, 'partial-y');
fs.mkdirSync(partial, { recursive: true });
fs.writeFileSync(path.join(partial, '1-small_154KB_3054rows.xlsx'), '');
const runY = (event, args) => spawnSync(process.execPath, args, {
  cwd: ROOT,
  encoding: 'utf8',
  env: { ...process.env, npm_lifecycle_event: event, DOC2MD_BIG_FIXTURES: partial },
});
const daily = runY('test', ['--test', '--test-reporter=tap', '--test-name-pattern=^契约组 Y：', 'tests/contract_v1.test.mjs']);
ok('日常入口整组跳过 Y', daily.status === 0 && /^ok 1 - 契约组 Y：.*# SKIP/m.test(daily.stdout), daily.stdout);
const incomplete = runY('test:fixtures', ['tools/run-fixtures.mjs']);
ok('专用入口缺件必红', incomplete.status === 1 && incomplete.stdout.includes('缺少大文件夹具'), incomplete.stdout);

/* ---------- baseline · TAP 对账（差异必须报错） ----------
 * 合成 TAP 摘要沿用 JSON 里的本机计数，避免基线更新后测试还用旧值。
 * reporter 不依赖默认值（Node 20 默认 tap / Node 24 默认 spec，2026-09-19 实测）。 */
const tapCounts = baseline.contract.local_with_fixtures.counts;
const tapOK = `# tests ${tapCounts.total}\n# pass ${tapCounts.pass}\n# fail ${tapCounts.fail}\n# skipped ${tapCounts.skip}\n`;
let rt = reconcileTap(tapOK, baseline, 'local_with_fixtures');
ok('baseline 正例：TAP 摘要与 contract 口径一致', rt.errors.length === 0, JSON.stringify(rt.errors));

rt = reconcileTap(tapOK.replace(`# pass ${tapCounts.pass}`, `# pass ${tapCounts.pass - 1}`), baseline, 'local_with_fixtures');
ok(
  'baseline 负例：TAP 摘要被篡改（pass −1）必红',
  rt.errors.some((e) => e.includes(`TAP pass = ${tapCounts.pass - 1}`)),
  JSON.stringify(rt.errors)
);

const tamperedCounts = structuredClone(baseline);
const tc = tamperedCounts.contract.local_with_fixtures.counts;
tc.total += 1;
tc.pass += 1; // 仍自洽（pass+fail+skip==total）但与 TAP 不符 ⇒ 只有 TAP 对账抓得住
rt = reconcileTap(tapOK, tamperedCounts, 'local_with_fixtures');
ok(
  'baseline 负例：JSON 契约数被改（自洽但与 TAP 不符）必红',
  rt.errors.some((e) => e.includes(`counts.pass = ${tc.pass}`)),
  JSON.stringify(rt.errors)
);

/* ---------- privacy-gate：range 模式端到端（2026-10-09 顺手档） ----------
 * 为什么加：门禁的**规则层**已有 `privacy-gate.mjs --selftest`（17 正例 / 10 白名单 / 7 盲区），
 * 但 **range 模式的端到端**从没被守过 —— 而 CI 用的正是 `--range`（tests.yml 的 Privacy gate 步）✓。
 * 「门禁从没红过」这件事本身说明：**它能红这件事没有任何常驻证据** ⇒ 本段就是那个证据 ✓。
 * 四类断言（全部用【合成】值，⛔ 不含任何真人数据）：
 *   ① 干净区间 ⇒ exit 0（正例：证明"红"不是环境噪声）
 *   ② 含合成敏感行 ⇒ exit 1（负例：真的会红）
 *   ③ 命中类别必须出现 email / cn-mobile（证明命中的是**预期规则**，不是碰巧别的原因红了）
 *   ④ ⭐ 空区间 ⇒ **必须不报"通过"**（2026-10-09 实测旧实现 `--range HEAD..HEAD` 静默 exit 0 ✗ —— 本断言即其回归锁）
 * 夹具：`.tmp/guard-selftest/privacy-range/`（**独立 git 仓**，identity 就地配 ⇒ CI 干净环境也能跑 ✓；
 * 提交一律 `--no-verify` ⇒ 不受本仓 `core.hooksPath=.githooks` 影响 ✓）。
 */
const NEG_DIR = path.join(TMP, 'privacy-range');
fs.rmSync(NEG_DIR, { recursive: true, force: true });
fs.mkdirSync(NEG_DIR, { recursive: true });
const gitSafeEnv = { ...process.env, PRIVACY_DENYLIST: 'synthetic-deny-term' };
/* eslint-disable-next-line sonarjs/no-os-command-from-path -- 命令名是固定字面量 `git`（不接受外部输入）；本仓 tools/ 只在 CI 与开发者本机受控环境运行 */
const gitIn = (...args) => spawnSync('git', args, { cwd: NEG_DIR, encoding: 'utf8', env: gitSafeEnv });
gitIn('init', '-q');
gitIn('config', 'user.name', 'guard-selftest');
/* 夹具身份也要分段拼接。首版直接写了完整邮箱，pre-commit 的 [email] 规则当场拦住了本文件。
 * 注释里复述也会命中。域名后缀换成 .invalid 无效，规则仍会识别带点的域名。 */
gitIn('config', 'user.email', ['guard-selftest', 'example.invalid'].join('@'));
const writeDoc = (t) => fs.writeFileSync(path.join(NEG_DIR, 'doc.md'), t, 'utf8');
/* CI 和本地钩子都扫描这份源码。合成邮箱和 11 位手机号在运行时拼接，
 * 落到夹具里仍是连续的值，可以验证扫描器能否识别。 */
const SYNTH_MAIL = ['12345', 'xx.com'].join('@'); // → 合成邮箱（⛔ 不是任何真人）
const SYNTH_MOBILE = ['138', '0013', '8000'].join(''); // → 合成手机号（⛔ 不是任何真人）
writeDoc('干净的基线内容\n');
gitIn('add', '-A');
gitIn('commit', '-q', '--no-verify', '-m', 'base-clean');
writeDoc('干净的基线内容\n再加一行完全干净的内容\n');
gitIn('add', '-A');
gitIn('commit', '-q', '--no-verify', '-m', 'clean-edit');
// ⭐ 合成敏感行：邮箱形态用合成邮箱 —— ⛔ 不用 `@example.com`：保留示例域**实测不被命中** ✗
writeDoc(`干净的基线内容\n再加一行完全干净的内容\nmail: ${SYNTH_MAIL}\nmobile: ${SYNTH_MOBILE}\n`);
gitIn('add', '-A');
gitIn('commit', '-q', '--no-verify', '-m', 'add-synthetic-email-and-mobile');

const gatePath = path.join(ROOT, 'tools', 'privacy-gate.mjs');
const runGateArgs = (...args) => spawnSync(process.execPath, [gatePath, ...args], { cwd: NEG_DIR, encoding: 'utf8', env: gitSafeEnv });
const runGate = (range) => runGateArgs('--range', range);

// 隔离宿主词表，测试缺失、加载失败及外部贡献场景。
const withoutList = (...args) => spawnSync(process.execPath, [gatePath, ...args], {
  cwd: NEG_DIR, encoding: 'utf8', env: { ...gitSafeEnv, PRIVACY_DENYLIST: ' # comment only' },
});
const cleanRange = ['--range', 'HEAD~2..HEAD~1'];
const missing = withoutList(...cleanRange);
ok('隐私检查：提交范围缺词表时阻断', missing.status === 2 && missing.stderr.includes('PRIVACY_DENYLIST'));
ok('隐私检查：严格全仓缺词表时阻断', withoutList('--all', '--strict').status === 2);
ok('隐私检查：推送缺词表时阻断', withoutList('--stdin-refs').status === 2);
const limited = withoutList(...cleanRange, '--public-only');
ok('外部贡献仅检查公开规则，不能声称完整通过', limited.status === 0 && limited.stderr.includes('仅公开规则') && !limited.stdout.includes('隐私门禁通过'));
ok('仅公开规则仍拦截违规', withoutList('--range', 'HEAD~1..HEAD', '--public-only').status === 1);
const localList = path.join(NEG_DIR, '.私档', '隐私-denylist.txt');
fs.mkdirSync(path.dirname(localList), { recursive: true });
fs.writeFileSync(localList, '# empty');
ok('本地空词表不能充当完整检查', withoutList(...cleanRange).status === 2);
fs.writeFileSync(localList, '再加一行完全干净的内容');
const denied = withoutList(...cleanRange);
ok('本地词表命中并且不回显', denied.status === 1 && denied.stderr.includes('[private-denylist]') && !(denied.stdout + denied.stderr).includes('再加一行完全干净的内容'));
fs.unlinkSync(localList);
fs.mkdirSync(localList);
ok('本地词表读取异常不能静默降级', runGateArgs(...cleanRange).status === 2);
fs.rmdirSync(localList);
for (const name of [
  'AGENTS.local.md',
  '.dsh/skills/sample/SKILL.md',
  '.私档/sample.md',
  'docs/.私档/nested.md',
  'docs/子目录/.私档/中文 资料.bin',
  'tests/data/real-cid-paper.pdf',
]) {
  const target = path.join(NEG_DIR, name);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, Buffer.from([0, 1, 2, 0xff]));
  gitIn('add', '-f', '--', name);
  const check = runGateArgs('--staged');
  ok('强制暂存也须阻止本地文件 ' + name, check.status === 1 && check.stderr.includes('[local-only]'), check.stderr.trim());
  gitIn('rm', '--cached', '--', name);
}
// 相似但合法的目录不得被误伤（staged）
for (const safeName of ['docs/.私档说明/ok.md', 'docs/私档/ok.md', 'docs/a.私档/ok.md']) {
  const target = path.join(NEG_DIR, safeName);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, '普通公开说明\n', 'utf8');
  gitIn('add', '--', safeName);
  const check = runGateArgs('--staged');
  ok('相似合法目录不误伤（staged）：' + safeName, check.status === 0, check.stderr.trim());
  gitIn('rm', '--cached', '--', safeName);
}

// 嵌套 .私档 强制提交二进制文件：range 与 --all --strict 均须阻断
const nestedBinRel = 'docs/子目录/.私档/中文 资料.bin';
const nestedBinAbs = path.join(NEG_DIR, nestedBinRel);
fs.mkdirSync(path.dirname(nestedBinAbs), { recursive: true });
fs.writeFileSync(nestedBinAbs, Buffer.from([0, 1, 2, 3]));
gitIn('add', '-f', '--', nestedBinRel);
gitIn('commit', '-q', '--no-verify', '-m', 'add-nested-private-bin');
const nestedRange = runGate('HEAD~1..HEAD');
ok('嵌套 .私档 强制提交二进制文件在 --range 必红', nestedRange.status === 1 && nestedRange.stderr.includes('[local-only]'), nestedRange.stderr.trim());
const nestedAll = runGateArgs('--all', '--strict');
ok('嵌套 .私档 强制提交二进制文件在 --all --strict 必红', nestedAll.status === 1 && nestedAll.stderr.includes('[local-only]'), nestedAll.stderr.trim());
gitIn('rm', '-q', '--', nestedBinRel);
gitIn('commit', '-q', '--no-verify', '-m', 'remove-nested-private-bin');

// 回到原基线前先确认 cleanRange 偏移：当前比原基线多 2 个提交，用相对引用保持下方原有断言语义
gitIn('reset', '--hard', 'HEAD~2');

// selfCleanCheck：检查 .githooks/README.md 与脚本本身，且必要文件缺失必失败
ok(
  'selfCleanCheck 目标包含脚本本身与 .githooks/README.md（不含不存在的 tools/README.md）',
  SELF_CLEAN_TARGETS.some((p) => p.replaceAll('\\', '/').endsWith('/tools/privacy-gate.mjs')) &&
    SELF_CLEAN_TARGETS.some((p) => p.replaceAll('\\', '/').endsWith('/.githooks/README.md')) &&
    !SELF_CLEAN_TARGETS.some((p) => p.replaceAll('\\', '/').endsWith('/tools/README.md'))
);
ok('selfCleanCheck 默认目标（脚本 + .githooks/README.md）通过', selfCleanCheck(SELF_CLEAN_TARGETS, { quiet: true }) === 0);
ok(
  'selfCleanCheck 缺失必要文件时失败（不再静默跳过）',
  selfCleanCheck([path.join(ROOT, 'tools', 'README.md')], { quiet: true }) === 1
);
const dirtySelfDoc = path.join(TMP, 'dirty-self-doc.md');
fs.writeFileSync(dirtySelfDoc, `合成泄漏 ${SYNTH_MAIL}\n`, 'utf8');
ok('selfCleanCheck 能抓出文档中的违规内容', selfCleanCheck([dirtySelfDoc], { quiet: true }) === 1);
ok('checkForbiddenPath 规范化反斜杠与外层引号', checkForbiddenPath('"docs\\.私档\\note.md"')?.rule === 'local-only');

let g = runGate('HEAD~2..HEAD~1');
ok('privacy-gate 正例：干净区间 exit 0（红不是环境噪声）', g.status === 0, `status=${g.status} ${g.stderr.trim()}`);

g = runGate('HEAD~1..HEAD');
const gText = `${g.stdout}${g.stderr}`;
ok('privacy-gate 负例：含合成敏感行必红（exit 1）', g.status === 1, `status=${g.status} ${gText.trim().slice(0, 160)}`);
ok('privacy-gate 负例：命中类别含 email（合成邮箱）', /\[email\]/.test(gText), gText.trim().slice(0, 160));
ok('privacy-gate 负例：命中类别含 cn-mobile（合成手机号）', /\[cn-mobile\]/.test(gText), gText.trim().slice(0, 160));

g = runGate('HEAD..HEAD');
const emptyText = `${g.stdout}${g.stderr}`;
ok(
  'privacy-gate 负例：空区间必须不报通过（旧实现静默 exit 0 ✗）',
  g.status !== 0 && !emptyText.includes('✅'),
  `status=${g.status} ${emptyText.trim().slice(0, 160)}`
);

/* ---------- privacy-gate：B034 签名文件与明文口令端到端 ---------- */
const SYNTH_PASS = ['synthetic', 'signing', 'pass99'].join('-');
const synthPassLine = ['store', 'Password = "', SYNTH_PASS, '"'].join('');
fs.mkdirSync(path.join(NEG_DIR, 'android'), { recursive: true });
fs.writeFileSync(path.join(NEG_DIR, 'android', 'synth.jks'), Buffer.from([0xfe, 0xed, 0x00, 0x01, 0x02]));
fs.writeFileSync(path.join(NEG_DIR, 'android', 'sample.gradle'), `${synthPassLine}\n`, 'utf8');
gitIn('add', '-A');
gitIn('commit', '-q', '--no-verify', '-m', 'add-synthetic-signing');

g = runGate('HEAD~1..HEAD');
const signRangeText = `${g.stdout}${g.stderr}`;
ok(
  'privacy-gate B034 负例：range 命中二进制 .jks 与明文口令且不回显口令值',
  g.status === 1 && /\[signing-keystore-file\]/.test(signRangeText) && /\[signing-password\]/.test(signRangeText) && !signRangeText.includes(SYNTH_PASS),
  `status=${g.status} ${signRangeText.trim().slice(0, 200)}`
);

g = runGateArgs('--all', '--strict');
const signAllText = `${g.stdout}${g.stderr}`;
ok(
  'privacy-gate B034 负例：--all --strict 命中含 NUL 二进制 .jks 与明文口令且不回显口令值',
  g.status === 1 && /\[signing-keystore-file\]/.test(signAllText) && /\[signing-password\]/.test(signAllText) && !signAllText.includes(SYNTH_PASS),
  `status=${g.status} ${signAllText.trim().slice(0, 200)}`
);

fs.writeFileSync(
  path.join(NEG_DIR, 'android', 'clean-signing.gradle'),
  'storePassword keystoreProps["storePassword"]\nkeyPassword = System.getenv("DOC2MD_KEY_PASSWORD")\n',
  'utf8'
);
gitIn('add', 'android/clean-signing.gradle');
gitIn('commit', '-q', '--no-verify', '-m', 'add-normal-signing-refs');
g = runGate('HEAD~1..HEAD');
ok(
  'privacy-gate B034 正例：正常变量/环境变量签名写法不误伤（exit 0）',
  g.status === 0,
  `status=${g.status} ${g.stderr.trim().slice(0, 160)}`
);
// 伪造本地 tag 引用模拟 tag 推送范围（本地隔离仓）与有词表时的严格检查
// 当前提交树：HEAD = add-normal-signing-refs（干净），HEAD~1 = add-synthetic-signing（含 .jks 与明文口令），HEAD~3 = clean-edit
gitIn('tag', 'v0.0.1-selftest-clean', 'HEAD');
gitIn('tag', 'v0.0.1-selftest-dirty', 'HEAD~1');
const tagClean = runGate('v0.0.1-selftest-clean~1..v0.0.1-selftest-clean');
ok('隔离仓模拟 tag 推送：干净提交（有词表）通过', tagClean.status === 0, tagClean.stderr.trim());
const tagNoList = withoutList('--range', 'v0.0.1-selftest-clean~1..v0.0.1-selftest-clean');
ok('隔离仓模拟 tag 推送：缺词表必阻断（exit 2）', tagNoList.status === 2, tagNoList.stderr.trim());
const tagDirty = runGate('v0.0.1-selftest-dirty~1..v0.0.1-selftest-dirty');
ok('隔离仓模拟 tag 推送：含敏感内容提交必红（exit 1）', tagDirty.status === 1, tagDirty.stderr.trim());

// 模拟外部 PR 在「有有效词表」时不降级，命中私有词表必红
const extWithSecret = spawnSync(process.execPath, [gatePath, '--range', 'HEAD~4..HEAD~3'], {
  cwd: NEG_DIR,
  encoding: 'utf8',
  env: { ...gitSafeEnv, PRIVACY_DENYLIST: '再加一行完全干净的内容' },
});
ok('隔离仓模拟外部 PR 有有效词表时严格拦截私有词表命中', extWithSecret.status === 1 && extWithSecret.stderr.includes('[private-denylist]'));

/* ---------- tests.yml Privacy gate 静态核对 + 本地 GitHub Actions 表达式模拟 ---------- */
function tokenizeGha(expr) {
  const re = /&&|\|\||==|!=|\(|\)|'[^']*'|[A-Za-z_][\w.]*/g;
  return expr.match(re) || [];
}
function ghaToNum(v) {
  if (v === null || v === '') return 0;
  if (typeof v === 'boolean') return v ? 1 : 0;
  return Number(v);
}
function ghaEq(a, b) {
  if (typeof a === 'string' && typeof b === 'string') return a.toLowerCase() === b.toLowerCase();
  if (a === b) return true;
  return ghaToNum(a) === ghaToNum(b);
}
function lookupGhaPath(ctx, ident) {
  let cur = ctx;
  for (const seg of ident.split('.')) {
    if (cur === null || cur === undefined) return null;
    cur = cur[seg];
  }
  return cur === undefined ? null : cur;
}
function parseGhaAtom(st, ctx) {
  const tok = st.tokens[st.i++];
  if (tok === '(') {
    const val = parseGhaOr(st, ctx);
    st.i++; // ')'
    return val;
  }
  if (tok === 'null') return null;
  if (tok === 'true') return true;
  if (tok === 'false') return false;
  if (tok.startsWith("'")) return tok.slice(1, -1);
  return lookupGhaPath(ctx, tok);
}
function parseGhaCmp(st, ctx) {
  const left = parseGhaAtom(st, ctx);
  const op = st.tokens[st.i];
  if (op !== '==' && op !== '!=') return left;
  st.i++;
  const right = parseGhaAtom(st, ctx);
  return op === '==' ? ghaEq(left, right) : !ghaEq(left, right);
}
function parseGhaAnd(st, ctx) {
  let left = Boolean(parseGhaCmp(st, ctx));
  while (st.tokens[st.i] === '&&') {
    st.i++;
    const right = Boolean(parseGhaCmp(st, ctx));
    left = left && right;
  }
  return left;
}
function parseGhaOr(st, ctx) {
  let left = parseGhaAnd(st, ctx);
  while (st.tokens[st.i] === '||') {
    st.i++;
    const right = parseGhaAnd(st, ctx);
    left = left || right;
  }
  return left;
}
function evalGha(expr, ctx) {
  return parseGhaOr({ tokens: tokenizeGha(expr), i: 0 }, ctx);
}

const testsYml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'tests.yml'), 'utf8');
const extPrMatch = /EXTERNAL_PR:[^\r\n]*\$\{\{([^}\r\n]+)\}\}/.exec(testsYml);
const extPrExpr = extPrMatch ? extPrMatch[1].trim() : '';
ok('tests.yml 静态核对：未改用 pull_request_target', !/\bpull_request_target\b/.test(testsYml));
ok('tests.yml 静态核对：Privacy gate 含 EXTERNAL_PR 表达式且不再依赖 head.repo.fork', Boolean(extPrExpr) && !extPrExpr.includes('head.repo.fork'), extPrExpr);
ok('tests.yml 静态核对：Privacy gate 保留 if: always()', /- name: "Privacy gate"\r?\n\s+if: always\(\)/.test(testsYml));

const mkCtx = ({ event_name = 'pull_request', repository = 'sakuraqqq/doc2md', actor = 'sakuraqqq', triggering_actor = actor, headRepo } = {}) => ({
  github: {
    event_name,
    repository,
    actor,
    triggering_actor,
    event: { pull_request: { head: { repo: headRepo } } },
  },
});

// 证明模拟器自身能抓住两类真实缺陷（head.repo.fork 与 null != repo 陷阱）
const buggyForkExpr = "github.event_name == 'pull_request' && (github.event.pull_request.head.repo.fork || github.actor == 'dependabot[bot]')";
const buggyNullExpr = "github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name != github.repository";
ok(
  '表达式模拟器自证：旧 head.repo.fork 在「同仓本身为 fork」场景误判降级',
  evalGha(buggyForkExpr, mkCtx({ repository: 'someone/doc2md', headRepo: { full_name: 'someone/doc2md', fork: true } })) === true
);
ok(
  '表达式模拟器自证：裸 head.repo.full_name != github.repository 在 head.repo=null 时踩 null 陷阱误判降级',
  evalGha(buggyNullExpr, mkCtx({ headRepo: null })) === true
);

const ghaCases = [
  ['普通同仓 PR 不降级', mkCtx({ headRepo: { full_name: 'sakuraqqq/doc2md', fork: false } }), false],
  ['同仓本身为 fork 的同仓 PR 不降级', mkCtx({ repository: 'someone/doc2md', actor: 'someone', headRepo: { full_name: 'someone/doc2md', fork: true } }), false],
  ['明确外部跨仓 PR 允许无词表降级', mkCtx({ actor: 'contrib', headRepo: { full_name: 'contrib/doc2md', fork: true } }), true],
  ['Dependabot PR（含维护者重跑）允许无词表降级', mkCtx({ actor: 'dependabot[bot]', triggering_actor: 'sakuraqqq', headRepo: { full_name: 'sakuraqqq/doc2md', fork: false } }), true],
  ['缺失来源（head.repo=null）不降级', mkCtx({ actor: 'contrib', headRepo: null }), false],
  ['缺失来源（head.repo.full_name 为空串）不降级', mkCtx({ actor: 'contrib', headRepo: { full_name: '', fork: true } }), false],
  ['main 推送（即使 actor 为 dependabot）不降级', mkCtx({ event_name: 'push', actor: 'dependabot[bot]', headRepo: null }), false],
  ['v* 标签推送不降级', mkCtx({ event_name: 'push', actor: 'sakuraqqq', headRepo: null }), false],
];
for (const [label, ctx, want] of ghaCases) {
  const got = evalGha(extPrExpr, ctx);
  ok(`tests.yml EXTERNAL_PR 本地模拟：${label}`, got === want, `got=${got} want=${want}`);
}

/* ---------- measure-xlsx-peak.mjs 夹具目录解析 ---------- */
const defaultFx = resolveFixturesDir(null, '');
ok('measure-xlsx-peak 默认目录为中性 .local/big-fixtures', defaultFx === path.resolve(ROOT, '.local', 'big-fixtures'), defaultFx);
ok('measure-xlsx-peak 环境变量 DOC2MD_BIG_FIXTURES 优先于默认目录', resolveFixturesDir(null, 'custom-env-dir') === path.resolve(ROOT, 'custom-env-dir'));
ok('measure-xlsx-peak 显式 --fixtures 优先于环境变量与默认目录', resolveFixturesDir('explicit-cli-dir', 'custom-env-dir') === path.resolve(ROOT, 'explicit-cli-dir'));

fs.rmSync(NEG_DIR, { recursive: true, force: true });

/* ---------- metrics：B131 fail-closed + B103 报告稳定化自测 ---------- */
const metricsPath = path.join(ROOT, 'tools', 'metrics.mjs');
const mRes = spawnSync(process.execPath, [metricsPath, '--selftest'], { cwd: ROOT, encoding: 'utf8' });
const mText = `${mRes.stdout}${mRes.stderr}`;
ok(
  'metrics B131+B103 自测：四类 jscpd 失败必红且无变化不重写报告',
  mRes.status === 0 && mText.includes('[metrics --selftest]'),
  `status=${mRes.status} ${mText.trim().slice(-160)}`
);

/* ---------- 汇总 ---------- */
let failed = 0;
for (const x of results) {
  if (!x.pass) failed++;
  console.log(`${x.pass ? 'PASS' : 'FAIL'}  ${x.name}${x.pass || !x.detail ? '' : '  ← ' + x.detail}`);
}
console.log(`\n[guard-selftest] ${results.length - failed}/${results.length} 通过${failed ? ' —— 守卫自测失败' : ''}`);
fs.rmSync(TMP, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
