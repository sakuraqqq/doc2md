// tools/metrics.mjs — 度量报告（防屎山 ①）：重复率（jscpd）+ 函数复杂度（圈/认知）
//
// 运行：npm run metrics（或 node tools/metrics.mjs；自测：node tools/metrics.mjs --selftest）
// 产出：docs/CODE-METRICS.md（基线 + 超限清单；仅报告实质内容变化时刷新，并同步更新时间戳）
// 度量对象：src/**/*.js（主应用源码）+ tools/**/*.mjs（开发脚本）——与 eslint.config.js
//           白名单策略一致（index.html 内联 JS / tests/ / vendor/ 不度量）。
//
// 复杂度口径（与 eslint.config.js 守门规则一致）：
//   - 圈复杂度（cyclomatic）：1 + 分支点（if/for/while/do/switch-case/catch/三元 + 逻辑运算符 && || ??）；
//     阈值 ≤10（eslint `complexity` max 10）。
//   - 认知复杂度（cognitive）：近似 Sonar 口径——控制流结构 1+嵌套深度、break/continue +1、逻辑运算符 +1；
//     阈值 ≤15（eslint-plugin-sonarjs `cognitive-complexity` threshold 15）。
//     ⚠️ 近似实现，与 sonarjs 官方数值可能差 1-2 分；权威判定以 eslint 规则报错为准。
//
// 失败口径（B131 fail-closed）：
//   - jscpd 启动失败 / 非 0 退出 / 报告缺失 / JSON 解析或字段无效 ⇒ exit 1，打印失败类别与原因，
//     不沿用旧报告（运行前清理旧 jscpd-report.json；失败时不覆盖既有 docs/CODE-METRICS.md）。
//   - 超限函数数 >0 或 AST 解析失败 ⇒ exit 1。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import * as espree from 'espree';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CYC_MAX = 10;
const COG_MAX = 15;
const GENERATED_AT_RE = /^(> 生成命令：`npm run metrics`（node tools\/metrics\.mjs）；生成时间：)[^\r\n]+$/m;
const PRE_REFACTOR = {
  commit: 'd3b58bc（重构前 index.html 内联版）',
  funcs: 96,
  over: 17,
};

function compareText(a, b) {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

function toRelFrom(rootDir, p) {
  return path.relative(rootDir, p).split(path.sep).join('/');
}

/* ---------- AST 工具 ---------- */
function childNodes(n) {
  const out = [];
  for (const v of Object.values(n)) {
    if (Array.isArray(v)) out.push(...v.filter(isNode));
    else if (isNode(v)) out.push(v);
  }
  return out;
}

/* 是否为 AST 节点（有 type 字段的对象） */
function isNode(v) {
  return !!v && typeof v === 'object' && !!v.type;
}

function walkFiles(dir, exts, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkFiles(p, exts, out);
    else if (exts.some((x) => e.name.endsWith(x))) out.push(p);
  }
  return out;
}

/* ---------- 只看仓库文件（2026-09-09）----------
 * metrics 扫 src/ + tools/ 整目录，会把 .gitignore 里的私有脚本（如 tools/gen-copyright.mjs、
 * tools/_verify-clean.mjs）一并计入 → 本地数字与 CI（干净检出）不一致。
 * 这里按 .gitignore 的「精确路径」与「目录前缀」两类条目过滤（glob 型条目如 *.log 不涉及扫描目标）。
 */
function loadIgnoreFilter(rootDir = ROOT) {
  let txt; // eslint 10 `no-useless-assignment`：初值从未被读（成功即赋值，失败即 return）
  try {
    txt = fs.readFileSync(path.join(rootDir, '.gitignore'), 'utf8');
  } catch {
    return () => false; // 无 .gitignore（异常环境）→ 不过滤
  }
  const entries = [];
  for (const raw of txt.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('!') || line.includes('*')) continue;
    let e = line;
    while (e.startsWith('/')) e = e.slice(1); // 去前导/尾随斜杠（不用正则——避免 super-linear-regex 告警）
    while (e.endsWith('/')) e = e.slice(0, -1);
    entries.push(e);
  }
  return (abs) => {
    const rel = toRelFrom(rootDir, abs);
    return entries.some((e) => rel === e || rel.startsWith(e + '/'));
  };
}

function isFunctionNode(n) {
  return (
    n.type === 'FunctionDeclaration' ||
    n.type === 'FunctionExpression' ||
    n.type === 'ArrowFunctionExpression'
  );
}

/* 父节点类型 → 函数名取法（表驱动；取不到 → '(anonymous)'） */
const PARENT_NAME_OF = {
  VariableDeclarator: (p) => identName(p.id),
  Property: (p) => namedKey(p.key),
  MethodDefinition: (p) => namedKey(p.key),
  AssignmentExpression: (p) => namedKey(p.left),
};
function identName(n) {
  return n && n.type === 'Identifier' ? n.name : null;
}
function namedKey(k) {
  return k && k.name ? k.name : null;
}
function fnName(node, parent) {
  if (node.type === 'FunctionDeclaration' && node.id) return node.id.name;
  if (!parent) return '(anonymous)';
  const pick = PARENT_NAME_OF[parent.type];
  return (pick && pick(parent)) || '(anonymous)';
}

/* ---------- 圈复杂度：1 + 分支点 ---------- */
const CYC_POINT_TYPES = new Set([
  'IfStatement',
  'ForStatement',
  'ForInStatement',
  'ForOfStatement',
  'WhileStatement',
  'DoWhileStatement',
  'CatchClause',
  'ConditionalExpression',
]);
const LOGICAL_OPS = new Set(['&&', '||', '??']);

function countCycPoints(n) {
  let c = 0;
  if (CYC_POINT_TYPES.has(n.type)) c += 1;
  if (n.type === 'SwitchCase' && n.test) c += 1;
  if (n.type === 'LogicalExpression' && LOGICAL_OPS.has(n.operator)) c += 1;
  for (const x of childNodes(n)) c += countCycPoints(x);
  return c;
}
function cyclomatic(node) {
  return 1 + countCycPoints(node);
}

/* ---------- 认知复杂度（近似 Sonar） ---------- */
const COG_STRUCT = new Set([
  'IfStatement',
  'ForStatement',
  'ForInStatement',
  'ForOfStatement',
  'WhileStatement',
  'DoWhileStatement',
  'SwitchStatement',
  'CatchClause',
  'ConditionalExpression',
]);
const COG_JUMP = new Set(['BreakStatement', 'ContinueStatement']);

function cogVisit(n, nesting) {
  let total = nodeCogPoints(n, nesting);
  const nextNest = COG_STRUCT.has(n.type) ? nesting + 1 : nesting;
  for (const c of childNodes(n)) {
    total += cogVisit(c, childNesting(n, c, nextNest, nesting));
  }
  return total;
}

/* 单节点认知分：控制流结构 1+嵌套深度 / break·continue +1 / 逻辑运算符 +1 */
function nodeCogPoints(n, nesting) {
  let total = 0;
  if (COG_STRUCT.has(n.type)) total += 1 + nesting;
  if (COG_JUMP.has(n.type)) total += 1;
  if (n.type === 'LogicalExpression' && LOGICAL_OPS.has(n.operator)) total += 1;
  return total;
}

/* 子节点递归用的嵌套深度：else-if 链不递增（Sonar 口径） */
function childNesting(parent, child, nextNest, nesting) {
  const isElseIf = child === parent.alternate && parent.type === 'IfStatement' && child.type === 'IfStatement';
  return isElseIf ? nesting : nextNest;
}

function cognitive(node) {
  return cogVisit(node, 0);
}

/* ---------- 目标收集与复杂度分析 ---------- */
function collectTargets(rootDir, isIgnored) {
  const targets = [];
  const srcDir = path.join(rootDir, 'src');
  const toolsDir = path.join(rootDir, 'tools');
  if (fs.existsSync(srcDir)) targets.push(...walkFiles(srcDir, ['.js'], []).filter((f) => !isIgnored(f)));
  if (fs.existsSync(toolsDir)) targets.push(...walkFiles(toolsDir, ['.mjs'], []).filter((f) => !isIgnored(f)));
  // 按归一化 POSIX 相对路径排序，避免 Windows(\) 与 Linux(/) 路径分隔符码位差异造成跨平台重排。
  targets.sort((a, b) => compareText(toRelFrom(rootDir, a), toRelFrom(rootDir, b)));
  return { targets, srcDir, toolsDir };
}

function collectFunctions(node, parent, out) {
  if (isFunctionNode(node)) {
    out.push({
      file: null, // 由调用方补
      name: fnName(node, parent),
      line: node.loc.start.line,
      cyclomatic: cyclomatic(node),
      cognitive: cognitive(node),
    });
    collectFunctions(node.body || node, node, out); // 内层函数也计入（口径：回调也是函数）
    return;
  }
  for (const c of childNodes(node)) collectFunctions(c, node, out);
}

function analyzeTargets(rootDir, targets) {
  const funcs = [];
  const parseErrors = [];
  for (const file of targets) {
    const rel = toRelFrom(rootDir, file);
    const src = fs.readFileSync(file, 'utf8');
    let ast;
    try {
      ast = espree.parse(src, { ecmaVersion: 'latest', sourceType: 'module', loc: true });
    } catch (e) {
      parseErrors.push({ file: rel, error: e.message });
      continue;
    }
    const fileFuncs = [];
    collectFunctions(ast, null, fileFuncs);
    for (const f of fileFuncs) {
      f.file = rel;
      f.overCyc = f.cyclomatic > CYC_MAX;
      f.overCog = f.cognitive > COG_MAX;
      funcs.push(f);
    }
  }
  return { funcs, parseErrors };
}

/* ---------- jscpd 重复率（B131：四类失败全部 fail-closed，绝不沿用旧报告） ----------
 * 口径（2026-09-10 拍板）：只度量 src/ + tools/ —— **tests/ 排除**（契约测试各组的
 * 浏览器/服务器样板天然重复，不代表产品代码债）。 */
function collectJscpdIgnored(rootDir, dirs, isIgnored) {
  const ignored = dirs
    .filter((d) => fs.existsSync(d))
    .flatMap((d) => walkFiles(d, ['.js', '.mjs'], []).filter(isIgnored).map((p) => toRelFrom(rootDir, p)));
  ignored.sort(compareText);
  return ignored;
}

function buildJscpdArgs(jscpdBin, jscpdTargets, jscpdOut, jscpdIgnored) {
  const args = [
    jscpdBin,
    ...jscpdTargets,
    '--format',
    'javascript',
    '--min-lines',
    '5',
    '--min-tokens',
    '50',
    '--reporters',
    'json',
    '--output',
    jscpdOut,
  ];
  if (jscpdIgnored.length) args.push('--ignore', jscpdIgnored.join(','));
  return args;
}

function parseDuplicationReport(jscpdReport) {
  if (!fs.existsSync(jscpdReport)) {
    return { ok: false, category: 'report-missing', reason: `jscpd 未生成报告文件：${jscpdReport}` };
  }
  let rep;
  try {
    rep = JSON.parse(fs.readFileSync(jscpdReport, 'utf8'));
  } catch (e) {
    return { ok: false, category: 'json-parse-error', reason: `jscpd 报告 JSON 解析失败：${e.message}` };
  }
  const pct = rep?.statistics?.total?.percentage;
  if (typeof pct !== 'number' || !Number.isFinite(pct)) {
    return { ok: false, category: 'invalid-report', reason: 'jscpd 报告缺少有效的 statistics.total.percentage 数值' };
  }
  return { ok: true, percentage: Math.round(pct * 10) / 10 };
}

function firstLine(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .find(Boolean);
}

function checkSpawnResult(run) {
  if (run.error) {
    return { ok: false, category: 'spawn-error', reason: `jscpd 启动失败：${run.error.message || run.error}` };
  }
  if (run.status !== 0) {
    const detail = firstLine(run.stderr) || firstLine(run.stdout);
    const codeText = run.status === null ? `signal=${run.signal || 'unknown'}` : `exit ${run.status}`;
    return {
      ok: false,
      category: 'nonzero-exit',
      reason: `jscpd 运行失败（${codeText}）${detail ? '：' + detail : ''}`,
    };
  }
  return { ok: true };
}

function prepareJscpdReport(jscpdOut, jscpdReport) {
  try {
    fs.mkdirSync(jscpdOut, { recursive: true });
    // 先删旧报告：任何失败都不得把上一次的报告冒充本次成功结果
    fs.rmSync(jscpdReport, { force: true });
    return { ok: true };
  } catch (e) {
    return { ok: false, category: 'prepare-failed', reason: `无法清理/准备 jscpd 报告目录：${e.message}` };
  }
}

function defaultSpawnRunner(cmd, args, opts) {
  return spawnSync(cmd, args, opts);
}

function resolveDuplicationOpts(opts) {
  const rootDir = opts.rootDir || ROOT;
  return {
    rootDir,
    srcDir: opts.srcDir || path.join(rootDir, 'src'),
    toolsDir: opts.toolsDir || path.join(rootDir, 'tools'),
    isIgnored: opts.isIgnored || loadIgnoreFilter(rootDir),
    jscpdOut: opts.jscpdOut || path.join(rootDir, '.tmp', 'metric-jscpd'),
    jscpdBin: opts.jscpdBin || path.join(ROOT, 'node_modules', 'jscpd', 'run-jscpd.js'),
    spawnRunner: opts.spawnRunner || defaultSpawnRunner,
  };
}

export function measureDuplication(opts = {}) {
  const cfg = resolveDuplicationOpts(opts);
  const jscpdTargets = [cfg.srcDir, cfg.toolsDir].filter((p) => fs.existsSync(p));
  if (jscpdTargets.length === 0) {
    return { ok: false, category: 'no-targets', reason: '未找到可度量的 src/ 或 tools/ 目录' };
  }
  const jscpdReport = path.join(cfg.jscpdOut, 'jscpd-report.json');
  const prep = prepareJscpdReport(cfg.jscpdOut, jscpdReport);
  if (!prep.ok) return prep;
  const ignored = collectJscpdIgnored(cfg.rootDir, [cfg.srcDir, cfg.toolsDir], cfg.isIgnored);
  const args = buildJscpdArgs(cfg.jscpdBin, jscpdTargets, cfg.jscpdOut, ignored);
  const run = cfg.spawnRunner(process.execPath, args, { cwd: cfg.rootDir, encoding: 'utf8', shell: false });
  const statusCheck = checkSpawnResult(run || {});
  return statusCheck.ok ? parseDuplicationReport(jscpdReport) : statusCheck;
}

/* ---------- 报告渲染与稳定性比较（B103） ---------- */
export function stripGeneratedTime(md) {
  return String(md).replace(GENERATED_AT_RE, '$1<TIMESTAMP>');
}

function compareFuncs(a, b) {
  return (
    b.cyclomatic - a.cyclomatic ||
    b.cognitive - a.cognitive ||
    compareText(a.file, b.file) ||
    a.line - b.line ||
    compareText(a.name, b.name)
  );
}

function appendOverSection(lines, over) {
  lines.push('## 3. ⚠️ 超限名单（重构/拆分优先级）');
  lines.push('');
  if (over.length === 0) {
    lines.push('**无（当前基线健康）**');
    lines.push('');
    return;
  }
  lines.push('| 文件 | 函数 | 行 | 圈复杂度 | 认知复杂度 |');
  lines.push('|---|---|---|---|---|');
  for (const f of over) {
    lines.push(
      `| ${f.file} | ${f.name} | ${f.line} | ${f.cyclomatic}${f.overCyc ? ' ⚠️' : ''} | ${f.cognitive}${f.overCog ? ' ⚠️' : ''} |`
    );
  }
  lines.push('');
}

function appendNotesSection(lines) {
  lines.push('## 5. 口径与说明');
  lines.push('');
  lines.push(
    '- 圈复杂度：标准口径（1 + if/for/while/do/switch-case/catch/三元 + 逻辑运算符）；阈值 ≤10，与 eslint `complexity` 规则一致。'
  );
  lines.push(
    '- 认知复杂度：**近似** Sonar 口径（控制流 1+嵌套、break/continue +1、逻辑运算符 +1）；阈值 ≤15，与 eslint-plugin-sonarjs `cognitive-complexity` 规则一致——数值与官方可能差 1-2 分，权威判定以 eslint 规则为准。'
  );
  lines.push(
    '- jscpd：`--min-lines 5 --min-tokens 50 --format javascript`（短重复不告警）；**度量对象 = src/ + tools/（tests/ 不计入，2026-09-10 拍板）**；阈值 <5%（任务书）。'
  );
  lines.push(
    '- 局限性：本报告覆盖 src/ + tools/；index.html 内联 JS（无 src/ 拆分阶段的形态）与 tests/ 不在度量范围（与 eslint 白名单一致）。'
  );
  lines.push(
    `- 重构前基线来源：提交 ${PRE_REFACTOR.commit} 的 index.html 内联版（应用脚本 43,718 字符），同口径实测（.tmp/legacy-metrics.mjs，一次性脚本未入库）。`
  );
  lines.push(
    '- 已知形态（不豁免，如实列入超限名单）：`tools/metrics.mjs` 自身 3 处超限（childNodes/fnName/cogVisit）——递归 AST walker 与查表分派函数天然高分支；后续优化方向 = 小函数分派表化。'
  );
  lines.push(
    '- CodeClimate（.codeclimate.yml 已备）：需 GitHub OAuth 授权，**用户侧接入**——未接入前以本地 `npm run metrics` 为准。'
  );
}

export function renderReport({ targets, funcs, over, parseErrors, duplication, generatedAt }) {
  const lines = [
    '# docs/CODE-METRICS.md — doc2md 代码度量报告（防屎山 ①/③）',
    '',
    `> 生成命令：\`npm run metrics\`（node tools/metrics.mjs）；生成时间：${generatedAt}`,
    '> 度量对象：`src/**/*.js`（主应用源码）+ `tools/**/*.mjs`（开发脚本）——**只看仓库文件**（跳过 `.gitignore` 中的精确路径/目录前缀条目，如私有脚本）；与 eslint.config.js 白名单一致。',
    '> 阈值：重复率 <5%（jscpd）；圈复杂度 ≤10、认知 ≤15（超限 = 超阈值函数，红名单）。',
    '',
  ];
  if (parseErrors.length) {
    lines.push('## ⚠️ 解析失败文件（度量不可信——metrics 以 exit 1 失败）', '');
    for (const p of parseErrors) lines.push(`- ${p.file}：${p.error}`);
    lines.push('');
  }
  lines.push('## 1. 重复率（jscpd：src/ + tools/；tests/ 不计入；阈值 <5%）', '');
  lines.push(`- **重复率：${duplication}%**（目标 <5%）`);
  lines.push(`- 判定：${duplication < 5 ? '✅ 达标' : '❌ 超标——需去重'}`, '');
  lines.push('## 2. 函数复杂度总览与技术债基线', '');
  lines.push(
    `- 度量文件数：${targets.length}；函数总数：${funcs.length}；超限函数数：${over.length}（圈 >${CYC_MAX} 或认知 >${COG_MAX}）`
  );
  lines.push(
    `- 圈复杂度最高：${funcs.length ? Math.max(...funcs.map((f) => f.cyclomatic)) : 0}；认知复杂度最高：${funcs.length ? Math.max(...funcs.map((f) => f.cognitive)) : 0}`,
    ''
  );
  lines.push(
    `**重构前基线**（${PRE_REFACTOR.commit}）：函数 ${PRE_REFACTOR.funcs} 个，超限 ${PRE_REFACTOR.over} 个。`
  );
  lines.push(`重构后当前：函数 ${funcs.length} 个，超限 ${over.length} 个。`, '');
  appendOverSection(lines, over);
  lines.push('## 4. 全量函数清单', '', '| 文件 | 函数 | 行 | 圈复杂度 | 认知复杂度 |', '|---|---|---|---|---|');
  for (const f of [...funcs].sort(compareFuncs)) {
    lines.push(`| ${f.file} | ${f.name} | ${f.line} | ${f.cyclomatic} | ${f.cognitive} |`);
  }
  lines.push('');
  appendNotesSection(lines);
  return lines.join('\n') + '\n';
}

function writeReportIfChanged(outPath, nextMd) {
  const existing = fs.existsSync(outPath) ? fs.readFileSync(outPath, 'utf8') : null;
  if (existing !== null && stripGeneratedTime(existing) === stripGeneratedTime(nextMd)) {
    return false;
  }
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, nextMd, 'utf8');
  return true;
}

function noop() {}
function defaultNow() {
  return new Date().toISOString();
}

function resolveMetricsOpts(opts) {
  const rootDir = opts.rootDir || ROOT;
  return {
    rootDir,
    outPath: opts.outPath || path.join(rootDir, 'docs', 'CODE-METRICS.md'),
    jscpdOut: opts.jscpdOut || path.join(rootDir, '.tmp', 'metric-jscpd'),
    jscpdBin: opts.jscpdBin || path.join(ROOT, 'node_modules', 'jscpd', 'run-jscpd.js'),
    spawnRunner: opts.spawnRunner,
    now: opts.now || defaultNow,
    log: opts.silent ? noop : console.log,
    err: opts.silent ? noop : console.error,
  };
}

function finalizeExitCode(over, parseErrors, err) {
  let exitCode = over.length > 0 ? 1 : 0;
  if (parseErrors.length > 0) {
    err(`[metrics] 解析失败 ${parseErrors.length} 个文件——度量不可信 → exit 1`);
    exitCode = 1;
  }
  return exitCode;
}

export function runMetrics(opts = {}) {
  const cfg = resolveMetricsOpts(opts);
  const isIgnored = loadIgnoreFilter(cfg.rootDir);
  const { targets, srcDir, toolsDir } = collectTargets(cfg.rootDir, isIgnored);
  const { funcs, parseErrors } = analyzeTargets(cfg.rootDir, targets);
  const over = funcs.filter((f) => f.overCyc || f.overCog);
  const dup = measureDuplication({ ...cfg, srcDir, toolsDir, isIgnored });

  cfg.log(`[metrics] 文件 ${targets.length}，函数 ${funcs.length}，超限 ${over.length}`);
  if (!dup.ok) {
    cfg.err(`[metrics] FAIL (jscpd/${dup.category}): ${dup.reason}`);
    cfg.err('[metrics] 重复率度量失败，拒绝沿用旧报告或返回 0 → exit 1');
    return { exitCode: 1, written: false, dup, targets: targets.length, funcs: funcs.length, over: over.length, parseErrors };
  }

  cfg.log(`[metrics] 重复率 ${dup.percentage}%（阈值 <5%）`);
  for (const f of over) cfg.log(`[metrics] OVER  ${f.file}:${f.line} ${f.name} cyc=${f.cyclomatic} cog=${f.cognitive}`);
  const md = renderReport({ targets, funcs, over, parseErrors, duplication: dup.percentage, generatedAt: cfg.now() });
  const written = writeReportIfChanged(cfg.outPath, md);
  const relOut = toRelFrom(cfg.rootDir, cfg.outPath);
  cfg.log(written ? `[metrics] 报告已写 ${relOut}` : `[metrics] 报告无实质变化，保留现有 ${relOut}`);
  const exitCode = finalizeExitCode(over, parseErrors, cfg.err);
  return { exitCode, written, dup, targets: targets.length, funcs: funcs.length, over: over.length, parseErrors };
}

/* ---------- 自检（--selftest：B131 四类失败注入 + 旧报告防护 + B103 稳态/刷新正负例） ---------- */
function makeSelftestProject(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'sample.js'), 'export function alpha(x) { return x + 1; }\n', 'utf8');
  return {
    rootDir: dir,
    outPath: path.join(dir, 'docs', 'CODE-METRICS.md'),
    jscpdOut: path.join(dir, '.tmp', 'metric-jscpd'),
    jscpdReport: path.join(dir, '.tmp', 'metric-jscpd', 'jscpd-report.json'),
  };
}

function writeOkJscpd(reportPath, percentage = 0.5) {
  return () => {
    fs.mkdirSync(path.dirname(reportPath), { recursive: true });
    fs.writeFileSync(reportPath, JSON.stringify({ statistics: { total: { percentage } } }), 'utf8');
    return { status: 0, stdout: '', stderr: '' };
  };
}

function seedStaleReport(jscpdReport, outPath, existingMd) {
  fs.mkdirSync(path.dirname(jscpdReport), { recursive: true });
  fs.writeFileSync(jscpdReport, JSON.stringify({ statistics: { total: { percentage: 0.1 } } }), 'utf8');
  fs.writeFileSync(outPath, existingMd, 'utf8');
}

function buildB131Cases(jscpdReport) {
  return [
    ['spawn-error', () => ({ error: new Error('synthetic-enoent'), status: null })],
    ['nonzero-exit', () => ({ status: 2, stderr: 'synthetic jscpd crash' })],
    ['report-missing', () => ({ status: 0, stdout: '', stderr: '' })],
    [
      'json-parse-error',
      () => {
        fs.writeFileSync(jscpdReport, '{invalid-json', 'utf8');
        return { status: 0, stdout: '', stderr: '' };
      },
    ],
    [
      'invalid-report',
      () => {
        fs.writeFileSync(jscpdReport, JSON.stringify({ statistics: {} }), 'utf8');
        return { status: 0, stdout: '', stderr: '' };
      },
    ],
  ];
}

function testB131Failures(proj, baselineMd, ok) {
  const mustDeleteStale = new Set(['spawn-error', 'nonzero-exit', 'report-missing']);
  for (const [category, runner] of buildB131Cases(proj.jscpdReport)) {
    seedStaleReport(proj.jscpdReport, proj.outPath, baselineMd);
    const res = runMetrics({
      rootDir: proj.rootDir,
      outPath: proj.outPath,
      jscpdOut: proj.jscpdOut,
      spawnRunner: runner,
      now: () => '2026-01-09T00:00:00.000Z',
      silent: true,
    });
    const keptOldMd = fs.readFileSync(proj.outPath, 'utf8') === baselineMd;
    const staleSafe = !mustDeleteStale.has(category) || !fs.existsSync(proj.jscpdReport);
    ok(
      `B131 注入 ${category} 必红（exit≠0 且不沿用旧报告）`,
      res.exitCode !== 0 && res.dup.category === category && !res.written && keptOldMd && staleSafe,
      `exit=${res.exitCode} cat=${res.dup.category} written=${res.written} keptOld=${keptOldMd} staleSafe=${staleSafe}`
    );
  }
}

function runStubMetrics(proj, iso, runner) {
  const res = runMetrics({
    rootDir: proj.rootDir,
    outPath: proj.outPath,
    jscpdOut: proj.jscpdOut,
    spawnRunner: runner,
    now: () => iso,
    silent: true,
  });
  return { res, md: fs.readFileSync(proj.outPath, 'utf8') };
}

function testB103Stability(proj, ok) {
  const okRunner = writeOkJscpd(proj.jscpdReport, 0.5);
  const s1 = runStubMetrics(proj, '2026-01-01T00:00:00.000Z', okRunner);
  ok('B103 首次生成成功并写入时间戳', s1.res.exitCode === 0 && s1.res.written && s1.md.includes('2026-01-01T00:00:00.000Z'));

  const s2 = runStubMetrics(proj, '2026-01-02T00:00:00.000Z', okRunner);
  ok('B103 无实质变化不重写，字节与时间戳保持不变', s2.res.exitCode === 0 && !s2.res.written && s2.md === s1.md);
  return testB103Refresh(proj, okRunner, ok);
}

function testB103Refresh(proj, okRunner, ok) {
  fs.appendFileSync(path.join(proj.rootDir, 'src', 'sample.js'), 'export function beta(y) { return y > 0 ? y : -y; }\n', 'utf8');
  const s3 = runStubMetrics(proj, '2026-01-03T00:00:00.000Z', okRunner);
  ok('B103 真实代码变化必须刷新指标与时间戳', s3.res.exitCode === 0 && s3.res.written && s3.md.includes('函数总数：2') && s3.md.includes('2026-01-03T00:00:00.000Z'));

  // 负例：篡改报告正文但时间戳不变 ⇒ 必须识别正文漂移并重写恢复真实值
  fs.writeFileSync(proj.outPath, s3.md.replace('函数总数：2', '函数总数：999'), 'utf8');
  const s4 = runStubMetrics(proj, '2026-01-04T00:00:00.000Z', okRunner);
  ok('B103 报告正文被篡改时必识别漂移并恢复真值', s4.res.exitCode === 0 && s4.res.written && s4.md.includes('函数总数：2') && s4.md.includes('2026-01-04T00:00:00.000Z'));
  return s4.md;
}

export function runSelftest() {
  const dir = path.join(ROOT, '.tmp', 'metrics-selftest');
  const proj = makeSelftestProject(dir);
  const results = [];
  const ok = (name, cond, detail = '') => results.push({ name, pass: !!cond, detail });
  try {
    const baselineMd = testB103Stability(proj, ok);
    testB131Failures(proj, baselineMd, ok);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  const failed = results.filter((r) => !r.pass).length;
  for (const r of results) {
    console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}${r.pass || !r.detail ? '' : '  ← ' + r.detail}`);
  }
  console.log(`[metrics --selftest] ${results.length - failed}/${results.length} 通过`);
  return failed ? 1 : 0;
}

const invokedDirectly = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (invokedDirectly) {
  if (process.argv.includes('--selftest')) {
    process.exitCode = runSelftest();
  } else {
    process.exitCode = runMetrics().exitCode;
  }
}
