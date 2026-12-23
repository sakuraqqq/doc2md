#!/usr/bin/env node
/**
 * privacy-gate.mjs —— 隐私门禁引擎（零依赖，纯 Node）
 *
 * 钩子检查暂存区或待推送提交。CI 独立检查提交范围。
 * 缺少词表时只能运行明确标记的公开规则检查，详见 .githooks/README.md。
 *
 * 模式：
 *   --staged           扫暂存区新增行           （pre-commit 用）
 *   --stdin-refs       扫 stdin 给的推送范围     （pre-push 用）
 *   --range <a>..<b>   扫指定提交范围，外部贡献无私有词表时可显式指定 --public-only
 *   --all              体检：全量扫已跟踪文件（**只报告不拦**，除非加 --strict）
 *   --selftest         规则自检：正例必红 / 白名单必绿
 *
 * 退出码：0 = 通过 · 1 = 命中（拦） · 2 = 内部错误（**fail-closed 同样拦**）
 *
 * 三条纪律：
 *   1. 只报「类别 + 位置」，**绝不回显命中值** —— 审查产物自身不得成为新的泄漏源。
 *   2. 只扫「本次新增」——**历史欠债不拦**。永远红的门禁会被无视，等于没有门禁。
 *   3. 内部错误一律 exit 2（拦）——**fail-closed**，绝不"读不到规则就放行"。
 */

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { openSync, closeSync, readFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs'
import { join, dirname, resolve, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'

// 合成占位符不算身份信息。全部合进一条正则时，复杂度为 21，超过阈值 20。
// 固定词转小写后用 Set 精确匹配，带量词的几种写法仍用正则。
const PLACEHOLDER_WORDS = new Set(['someone', 'someuser', 'user', 'username', 'test', 'example', 'web_user', 'w'])
const PLACEHOLDER_SHAPES = /^(?:<[^>]{1,32}>|your[_-]?name|xxx+|\.{2,})$/i
const isPlaceholder = (s) => PLACEHOLDER_WORDS.has(s.toLowerCase()) || PLACEHOLDER_SHAPES.test(s)

// 私网 IPv4 的范围用代码判断，避免把所有分支塞进正则。
// 为什么：把 `10` / `192.168` / `172.16-31` 三种前缀都编码进**一条**正则时，`sonarjs/regex-complexity`
// 到 **22**（阈值 20）；实测各种等价写法的地板就是 22（25 / 26 / 23 / 22）⇒ 拆成
// 「**通用四段 IPv4** 正则 + 前缀判定」。检出集合与原先**逐条相同**（见自检 / 全量体检的对照）。
// ⚠️ 判定**按字符串比**而不是 `Number()`：`010.1.1.1` 用 Number 会等于 10 而**多报**，
//    而原来那条正则只认字面量 `10`（不认前导零）—— 换成 Number 就会悄悄改掉检出边界。
const isPrivateV4 = (s) => {
  const [a, b] = s.split('.')
  if (a === '10') return true
  if (a === '192') return b === '168'
  return a === '172' && /^(?:1[6-9]|2\d|3[01])$/.test(b)
}

// ── Android 签名/密钥库路径与口令赋值判定（B034）──────────────────────────────
// 路径层：按文件名后缀/全名精确判定（纯字符串操作，先于二进制 NUL 跳过检查）。
// 内容层：仅拦明文赋值；变量引用（keystoreProps[...] / System.getenv(...)）、占位符（<…>）与
//         环境变量插值（$VAR / ${VAR}）均放行，避免误伤正常 Gradle 配置与文档模板。
const ENV_INTERP_RE = /^\$(?:\{[\w.-]{1,64}\}|\w{1,64})$/
const SAFE_UNQUOTED_WORDS = new Set(['null', 'undefined', 'true', 'false'])

function stripOuterQuotes(s) {
  let out = String(s || '')
  while (out.startsWith('"')) out = out.slice(1)
  while (out.endsWith('"')) out = out.slice(0, -1)
  return out
}

function isSigningFilePath(filePath) {
  if (!filePath || filePath === '/dev/null') return false
  const cleaned = stripOuterQuotes(filePath).replaceAll('\\', '/')
  const base = cleaned.slice(cleaned.lastIndexOf('/') + 1).toLowerCase()
  return base === 'keystore.properties' || base.endsWith('.jks') || base.endsWith('.keystore')
}

function normalizeRepoPath(filePath) {
  let out = stripOuterQuotes(filePath).replaceAll('\\', '/').trim()
  while (out.startsWith('./')) out = out.slice(2)
  while (out.startsWith('/')) out = out.slice(1)
  return out
}

function isLocalOnlyPath(normPath) {
  const lower = normPath.toLowerCase()
  if (lower === 'agents.local.md' || lower === 'tests/data/real-cid-paper.pdf' || lower.startsWith('.dsh/')) {
    return true
  }
  return normPath.split('/').includes('.私档')
}

export function checkForbiddenPath(filePath, commit) {
  const normPath = normalizeRepoPath(filePath)
  if (isLocalOnlyPath(normPath)) {
    return { rule: 'local-only', desc: '本地配置或私档', fix: '从暂存区移除并留在本地', file: '<local>', line: 0, commit }
  }
  if (!isSigningFilePath(filePath)) return null
  return {
    rule: 'signing-keystore-file',
    desc: 'Android 签名密钥库 / 签名配置文件（*.jks / *.keystore / keystore.properties）',
    fix: '移出仓库并加入 .gitignore；私钥与口令绝不入库',
    file: stripOuterQuotes(filePath),
    line: 0,
    commit,
  }
}

function isQuotedLiteral(rawVal) {
  return (
    (rawVal.startsWith('"') && rawVal.endsWith('"')) ||
    (rawVal.startsWith("'") && rawVal.endsWith("'"))
  )
}

function ignoreSigningPassword(fullMatch, rawVal) {
  const quoted = isQuotedLiteral(rawVal)
  const sep = fullMatch.slice(0, fullMatch.length - rawVal.length)
  if (!quoted && !/[:=]/.test(sep)) return true
  const val = (quoted ? rawVal.slice(1, -1) : rawVal).trim()
  if (!val || isPlaceholder(val) || ENV_INTERP_RE.test(val)) return true
  if (quoted) return false
  return SAFE_UNQUOTED_WORDS.has(val.toLowerCase()) || /[([.]/.test(val)
}

// ── 规则表 ────────────────────────────────────────────────────────────────
// ⚠️ 全部使用**有界量词**，且**禁止相邻无界量词**（见 gate-design：一条坏正则能冻死整个事件循环）。
// ⚠️ 刻意**不**收录泛化的 `token` / `password` 模式 —— 本项目到处是 `token` 字样，
//    上一次用它扫描把测试令牌全打成命中，"命中数"本身就不再是结论。
const RULES = [
  {
    id: 'win-user-path',
    desc: 'Windows 用户名绝对路径（本机身份）',
    find: /[A-Za-z]:[\\/](?:Users|Documents and Settings)[\\/]([^\\/\s"'`|]{1,64})/g,
    ignore: (m, name) => isPlaceholder(name),
    fix: '换成 <工作区> 或相对路径',
  },
  {
    id: 'posix-home-path',
    desc: 'POSIX 家目录绝对路径（本机身份）',
    find: /\/(?:home|Users)\/([^/\s"'`|]{1,64})/g,
    ignore: (m, name) => isPlaceholder(name),
    fix: '换成 <工作区> 或相对路径',
  },
  {
    id: 'lan-ipv4',
    desc: '私网 / 手机热点 IPv4 地址',
    // 每条分支都必须凑满 4 段：10 与 172.16-31 只占 1/2 段。
    // （少写一段 ⇒ 10.x.x.x 整类漏掉；且 3 段写法会把版本号 10.0.0 误伤）
    // 三类前缀合在正则里，几种等价写法实测复杂度 25/26/23/22，最低 22 仍超过阈值 20。
    // 正则只找四段 IPv4，再由 isPrivateV4 判断是否属于私网。
    find: /(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])/g,
    ignore: (m) => !isPrivateV4(m),
    fix: '换成 <LAN地址>',
  },
  {
    id: 'ipv6-cn-prefix',
    desc: '国内运营商 IPv6 前缀（2409 / 240e / 2408）',
    find: /\b(?:2409|240e|2408):[0-9a-fA-F:]{0,40}/g,
    fix: '换成 <IPv6前缀>',
  },
  {
    id: 'email',
    desc: '电子邮箱地址（**后缀无关**：任何 本地部分@域名.后缀 都命中）',
    // ⚠️ 这里必须是 {0,3}：写成 {1,3} 就等于要求域名至少两个点，
    //    单点邮箱（域名里只有一个点）会**整类漏掉**（2026-09-30 自检抓到）。
    //    ⛔ 举例**不要写成可匹配的形状** —— 门禁会扫自己的源码（见 POSITIVE 的说明）。
    //       （我第一版修这里时把举例写成了可匹配的形状，当场被自清洁断言抓出来；
    //         连"解释这件事"的注释都不能再出现那种形状 —— 见下一行。）
    find: /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,64}(?:\.[A-Za-z0-9-]{1,64}){0,3}\.[A-Za-z]{2,10}/g,
    ignore: (m) =>
      /@(?:users\.noreply\.github\.com|example\.(?:com|org|net)|noreply\.[A-Z0-9.-]{1,64})$/i.test(m),
    fix: '提交身份用 GitHub noreply；文档里的真实邮箱换成占位符',
  },
  {
    id: 'cn-mobile',
    desc: '中国大陆手机号',
    // 前后不许是十六进制字符 —— 直接杀掉「SHA256 十六进制子串撞手机号」那一整类误报
    // （本项目实测被它误伤 13 处）。
    find: /(?<![0-9A-Fa-f])1[3-9]\d{9}(?![0-9A-Fa-f])/g,
    fix: '换成 <手机号>',
  },
  {
    id: 'cn-id',
    desc: '中国大陆身份证号',
    find: /(?<![0-9A-Fa-f])[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[0-9Xx](?![0-9A-Fa-f])/g,
    fix: '换成 <身份证号>',
  },
  {
    id: 'device-id',
    desc: '设备序列号 / IMEI / 机型（带上下文）',
    // ⚠️ 下限 {5,31}（总长 ≥6）不是随手写的：实测 `{3,31}` 会在 doc2md 命中 6 处
    //    **长度恰好为 5** 的误报（tests/ 里的普通标识符）。真序列号 ≥8 位、IMEI 15 位、
    //    机型如 M1234X 是 6 位 ⇒ 5 位不可能是设备标识。**别再把下限调回去。**
    // 分隔符和后面的空白一起可选。若只让分隔符可选，两侧无界空白会引起超线性回溯。
    // 这类写法实测卡住过事件循环，不能只关掉 sonarjs/super-linear-regex 告警。
    find: /(?:序列号|设备序列号|IMEI|设备号|机型)\s*(?:[:：=]\s*)?[`"']{0,2}([A-Za-z0-9][A-Za-z0-9_-]{5,31})/g,
    ignore: (m, v) => isPlaceholder(v),
    fix: '换成 <设备序列号> / <机型>',
  },
  { id: 'secret-npm', desc: 'npm token', find: /npm_[A-Za-z0-9]{20,64}/g, fix: '立即吊销并轮换' },
  {
    id: 'secret-github',
    desc: 'GitHub token',
    find: /(?:ghp|gho|ghu|ghs)_[A-Za-z0-9]{20,64}|github_pat_\w{20,80}/g,
    fix: '立即吊销并轮换',
  },
  { id: 'secret-openai', desc: 'API key（sk- 前缀）', find: /sk-[A-Za-z0-9]{20,80}/g, fix: '立即吊销并轮换' },
  { id: 'secret-aws', desc: 'AWS access key', find: /AKIA[0-9A-Z]{16}/g, fix: '立即吊销并轮换' },
  { id: 'secret-private-key', desc: '私钥头', find: /BEGIN [A-Z ]{0,32}PRIVATE KEY/g, fix: '绝不入库' },
  {
    id: 'signing-password',
    desc: 'Android 签名口令明文赋值（storePassword / keyPassword）',
    find: /\b(?:store|key)Password["']?(?:\s*[:=]\s*|\s+)(["'][^"']{1,128}["']|[^\s"'#,;)}]{1,128})/g,
    ignore: ignoreSigningPassword,
    fix: '改用环境变量或未入库的 keystore.properties 读取，绝不硬编码明文口令',
  },
]

/** --explain：只输出命中值的**掩码形状**与**哈希**，用于判断"真泄漏还是误报"。仍不回显原文。 */
const EXPLAIN = process.argv.includes('--explain')
function maskValue(v) {
  const s = String(v ?? '')
  if (s.length <= 2) return `«len=${s.length}»`
  return `${s.slice(0, 2)}***${s.slice(-1)} «len=${s.length}»`
}

const hash16 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex').slice(0, 16)

/**
 * 允许清单 —— **按哈希，不按原文**：`<repo>/.githooks/privacy-allow.txt`
 *   每行： `<rule-id> <sha256(命中值)[:16]>   # 理由`
 * ⭐ 为什么用哈希而不是原文：允许清单**本身也要能公开提交**。
 *    把误报的值写成原文，就等于在仓库里又抄了一遍 —— 那正是这条门禁要防的事。
 *    哈希还能防"顺手把真值也加进白名单"：加之前你得先算出它的哈希。
 */
let ALLOW = new Map()
function loadAllowlist(repoRoot) {
  const p = join(repoRoot, '.githooks', 'privacy-allow.txt')
  const map = new Map()
  if (!existsSync(p)) return map
  try {
    for (const raw of readFileSync(p, 'utf8').split(/\r?\n/)) {
      const line = raw.trim()
      if (!line || line.startsWith('#')) continue
      const m = /^([a-z0-9-]{1,32})\s+([0-9a-f]{16})\b/.exec(line)
      if (!m) continue
      if (!map.has(m[1])) map.set(m[1], new Set())
      map.get(m[1]).add(m[2])
    }
  } catch {
    /* 读不到就当没有：这是"少放行"，fail-closed 方向 */
  }
  return map
}

/**
 * 私有 denylist —— 补「正则抓不到」的那类内容（第三方姓名 / 论文标题 / 单位…）。
 * 来源（值都不进公开仓）：
 *   · 环境变量 `PRIVACY_DENYLIST`（CI 走 repository secret；本地也可 export）
 *   · `<repo>/.私档/隐私-denylist.txt`（本地私有、gitignored；一行一条，`#` 开头为注释）
 * ⭐ 命中只报**位置 + 条目序号**，绝不回显条目本身（回显 = 第二次泄漏）。
 */
let DENY = []
function loadDenylist(repoRoot) {
  const set = new Set()
  const push = (raw) => {
    const v = String(raw || '').trim()
    if (v && !v.startsWith('#')) set.add(v)
  }
  for (const e of String(process.env.PRIVACY_DENYLIST || '').split(/\r?\n/)) push(e)
  try {
    const data = readFileSync(join(repoRoot, '.私档', '隐私-denylist.txt'))
    for (const e of new TextDecoder('utf-8', { fatal: true }).decode(data).split(/\r?\n/)) push(e)
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.error('本地隐私词表读取失败，请检查文件类型、权限及 UTF-8 编码。')
      process.exit(2)
    }
  }
  DENY = [...set]
}

function verifyCoverage() {
  if (DENY.length) return
  if (has('--strict') || has('--stdin-refs') || (has('--range') && !has('--public-only'))) {
    console.error('缺少有效隐私词表。请提供 PRIVACY_DENYLIST 或本地词表，拒绝将不完整检查标记为通过。')
    process.exit(2)
  }
  console.error('仅公开规则：未加载私有词表，不代表完整隐私检查。')
}

/**
 * 存量豁免基线（只用于 --all 全量体检）—— `tools/privacy-legacy-baseline.json`
 *   { "schemaVersion": 1, "exempt": { "<rule>|<file>": <count>, ... } }
 * 语义：
 *   · 按「规则 + 文件路径」的命中计数上限放行 —— **不绑定行号**（上下插行、行号漂移不影响）；
 *   · 未列入基线的文件 / 规则 ⇒ 容忍度 0（新文件严格 0 命中）；
 *   · 实际 > 上限 ⇒ 超出部分照常报违规（存量只减不增）；
 *   · 实际 < 上限 ⇒ 仍放行（清理存量不必同步改基线），并在输出里提示可收紧的项；
 *   · 路径类命中（signing-keystore-file，line=0）永不可豁免；
 *   · 基线文件缺失 ⇒ 视作空基线（全部照常报 = fail-closed 方向）；格式错误 ⇒ exit 2。
 */
/** 基线顶层形状：schemaVersion=1 且 exempt 是普通对象 */
function isLegacyBaselineShape(raw) {
  if (!raw) return false
  if (raw.schemaVersion !== 1) return false
  if (!raw.exempt) return false
  return typeof raw.exempt === 'object' && !Array.isArray(raw.exempt)
}

/** 逐条校验 exempt 计数并转 Map；有非非负整数 ⇒ null */
function legacyExemptMap(exempt) {
  const map = new Map()
  for (const [k, v] of Object.entries(exempt)) {
    if (!Number.isInteger(v) || v < 0) return null
    map.set(k, v)
  }
  return map
}

function loadLegacyBaseline(repoRoot) {
  const p = join(repoRoot, 'tools', 'privacy-legacy-baseline.json')
  if (!existsSync(p)) return { ok: true, map: new Map() }
  try {
    const raw = JSON.parse(readFileSync(p, 'utf8'))
    if (!isLegacyBaselineShape(raw)) return { ok: false, err: 'schema 不符（需 schemaVersion=1 与 exempt 对象）' }
    const map = legacyExemptMap(raw.exempt)
    if (!map) return { ok: false, err: 'exempt 的值必须是非负整数' }
    return { ok: true, map }
  } catch (e) {
    return { ok: false, err: String(e && e.message ? e.message : e) }
  }
}

/** 按基线消耗额度：先到先得，超出即违规。返回违规列表 / 豁免数 / 未用完的额度。 */
function applyLegacyBaseline(hits, baseline) {
  const left = new Map(baseline)
  const violations = []
  let exempted = 0
  for (const f of hits) {
    const key = `${f.rule}|${f.file}`
    const quota = f.line > 0 ? left.get(key) || 0 : 0
    if (quota > 0) {
      left.set(key, quota - 1)
      exempted += 1
    } else {
      violations.push(f)
    }
  }
  const slack = [...left.entries()].filter(([, n]) => n > 0).map(([k, n]) => `${k} ×${n}`)
  return { violations, exempted, slack }
}

/**
 * 在一行里找该规则的**第一个有效命中**（被 `ignore` 或允许清单放行的都跳过）⇒ 命中值 / `null`。
 * 原来这段 `while` 嵌在 `scanText` 的两层循环里，
 *    认知复杂度 26（阈值 15）。**语义逐条不变** —— 同一行同一规则仍只取**第一个**有效命中。
 */
function firstHitInLine(r, line) {
  r.find.lastIndex = 0
  let m
  while ((m = r.find.exec(line)) !== null) {
    const arg = m[1]
    if (r.ignore && r.ignore(m[0], arg)) continue
    const literal = arg ?? m[0]
    if (ALLOW.get(r.id)?.has(hash16(literal))) continue // 命中允许清单（按哈希比对）
    return literal
  }
  return null
}

/** denylist 的单行判定（抽出来降认知复杂度；命中只给序号，不回显值） */
function denyHitInLine(line, fileLabel, lineNo) {
  if (DENY.length === 0) return null
  const idx = DENY.findIndex((d) => line.includes(d))
  if (idx < 0) return null
  return {
    rule: 'private-denylist',
    desc: `私有 denylist 命中（第 ${idx + 1} 条；值不回显）`,
    fix: '删掉具体值，只写类别与处置状态（AGENTS 隐私 §2.0「不复述」）',
    file: fileLabel,
    line: lineNo,
  }
}

/** 扫一段文本，返回 [{rule, line}]；**不返回命中值**（--explain 只给掩码形状 + 哈希）。 */
function scanText(text, fileLabel) {
  const out = []
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (line.length > 20000) continue
    for (const r of RULES) {
      const literal = firstHitInLine(r, line)
      if (literal === null) continue
      out.push({
        rule: r.id,
        desc: r.desc,
        fix: r.fix,
        file: fileLabel,
        line: i + 1,
        shape: EXPLAIN ? `${maskValue(literal)}  hash=${hash16(literal)}` : undefined,
      })
    }
    const deny = denyHitInLine(line, fileLabel, i + 1)
    if (deny) out.push(deny)
  }
  return out
}

// ── git 输出一律落文件，绝不用管道（沙箱/受限环境下管道会被拒）────────────
function gitToFile(args, outPath, cwd) {
  const fd = openSync(outPath, 'w')
  try {
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- 命令名是固定字面量 `git`（不接受外部输入）；本仓 tools/ 只在 CI 与开发者本机受控环境运行，PATH 不含不可信目录
    const res = spawnSync('git', ['-c', 'core.quotePath=false', ...args], { cwd, stdio: ['ignore', fd, 'inherit'] })
    if (res.error) return { ok: false, err: String(res.error) }
    return { ok: res.status === 0, err: `git exit ${res.status}` }
  } catch (e) {
    return { ok: false, err: String(e) }
  } finally {
    closeSync(fd)
  }
}

/** hunk 头：`@@ -a,b +c,d @@`（⚠️ **不带 `g`**：带 `g` 会让 `.test/.exec` 的 `lastIndex` 跨行残留） */
const HUNK_RE = /^@@ -\d{1,9}(?:,\d{1,9})? \+(\d{1,9})(?:,\d{1,9})? @@/

function extractDiffTarget(raw) {
  const quoted = /"b\/([^"]+)"$/.exec(raw)
  if (quoted) return quoted[1]
  const idx = raw.lastIndexOf(' b/')
  return idx >= 0 ? raw.slice(idx + 3).trim() : ''
}

function flushPendingPath(st, findings, trackCommit) {
  if (!st.pendingPath || st.pendingDeleted) return
  const hit = checkForbiddenPath(st.pendingPath, trackCommit ? st.commit : undefined)
  if (hit) findings.push(hit)
}

/** 前缀到 patch 行类型的顺序表（顺序敏感：`+++ /dev/null` 先于 `+++ `，`+++ ` 先于 `+`） */
const PATCH_PREFIX_KINDS = [
  ['diff --git ', 'diff'],
  ['deleted file mode ', 'deleted'],
  ['+++ /dev/null', 'deleted'],
  ['rename to ', 'rename'],
  ['+++ ', 'file'],
  ['+', 'added'],
  ['-', 'del'],
  ['\\', 'marker'],
]

/**
 * 区分 patch 中的新增行、删除行和文件头。
 * ⚠️ **判定顺序逐条照抄原实现**（`+++ ` 必须先于 `+`），否则会把文件头当成新增行。
 */
function patchLineKind(raw, trackCommit) {
  if (trackCommit && raw.startsWith('commit ')) return 'commit'
  if (HUNK_RE.test(raw)) return 'hunk'
  for (const [prefix, kind] of PATCH_PREFIX_KINDS) {
    if (raw.startsWith(prefix)) return kind
  }
  return 'context'
}

/** 根据 patch 行类型更新扫描状态。 */
const PATCH_STATE_UPDATES = {
  commit: (raw, st, findings, trackCommit) => {
    flushPendingPath(st, findings, trackCommit)
    st.pendingPath = ''
    st.pendingDeleted = false
    st.commit = raw.slice(7, 19)
  },
  diff: (raw, st, findings, trackCommit) => {
    flushPendingPath(st, findings, trackCommit)
    st.pendingPath = extractDiffTarget(raw)
    st.pendingDeleted = false
  },
  deleted: (_raw, st) => {
    st.pendingDeleted = true
  },
  rename: (raw, st) => {
    st.pendingPath = raw.slice(10).trim()
  },
  file: (raw, st) => {
    st.file = raw.slice(4).replace(/^b\//, '').trim()
    if (!st.pendingPath) st.pendingPath = st.file
  },
  hunk: (raw, st) => {
    st.newLine = Number(HUNK_RE.exec(raw)[1])
  },
}

/** 处理一条新增行：扫它，并按当前行号 / 提交号产出 findings */
function addedFindings(raw, st, trackCommit) {
  return scanText(raw.slice(1), st.file).map((f) => ({
    ...f,
    line: st.newLine,
    commit: trackCommit ? st.commit : undefined,
  }))
}

/** 解析 `git diff/log -p` 输出：只取新增行，并跟踪当前文件与行号；同时对新增/修改的文件头检查敏感路径。 */
function scanPatch(patchText, { trackCommit = false } = {}) {
  const findings = []
  const st = { file: '(unknown)', commit: '', newLine: 0, pendingPath: '', pendingDeleted: false }
  for (const raw of patchText.split(/\r?\n/)) {
    const kind = patchLineKind(raw, trackCommit)
    PATCH_STATE_UPDATES[kind]?.(raw, st, findings, trackCommit)
    if (kind === 'added') findings.push(...addedFindings(raw, st, trackCommit))
    if (kind === 'added' || kind === 'context') st.newLine += 1
  }
  flushPendingPath(st, findings, trackCommit)
  return findings
}

/**
 * ⚠️ **已知抓不到的形状** —— 故意列出来，不假装能抓。
 *    列出来比藏起来强：这就是「扫过了 = 安全」这句话的边界。
 */
const KNOWN_GAPS = [
  ['邮箱变形', '把 @ 写成 (at) / [at] / # / 全角＠，或把点写成 (dot) —— 正则不做语义还原'],
  ['非 ASCII 域名', '域名或本地部分含中文（中文域名.中国）；域名段只认 [A-Za-z0-9-]'],
  ['无点域名', '内部域名（如 user@localhost）—— 同时也是合成占位符的常见形状，**故意不拦**'],
  ['真实姓名 / 学号 / 单位', '无法可靠正则 ⇒ 只能靠评审 + `.私档/` 隔离'],
  ['图片 / PDF / 截图里的路径', '`--all` 跳过含 NUL 的文件 ⇒ 图里的字它看不见'],
  ['已提交的历史', '`--all` 只报告、不阻断、不清理；清史是另一件事'],
  ['手机机型（如 M1234X）', '**公众机型号不是设备标识**，不算个人数据；唯一标识是序列号，那个会拦'],
]

// ── 自检：正例必红、白名单必绿、源码自清洁 ────────────────────────────────
// ⭐ 样本一律**运行时拼接**，源码里不得出现完整字面量。
//    2026-09-30 首次提交门禁自己时命中 14 处，**全部来自这里的样本与 README 的举例**
//    —— 门禁在自己的安装提交上变红，那一步就永远过不去。
//    ⛔ 别把它们改回整串；改回后 --selftest 的「自清洁」断言会立刻红。
// ⭐⭐ 更硬的一条：**样本必须是合成值**。
//    我第一版直接抄了当时正在脱敏的真实值（热点地址 / 校园网 / 设备序列号 / 机型），
//    拼接只让门禁认不出自己，值仍然会被提交进公开仓 —— 那等于把脱敏白做了。
//    真实泄漏值只能进 `--explain` 的哈希，绝不能进源码。
const J = (...p) => p.join('')
const POSITIVE = [
  ['win-user-path', J('见 C:\\Users\\', 'zhangsan', '\\example-workspace\\doc2md 下的文件')],
  ['posix-home-path', J('路径 /home/', 'zhangsan', '/project/x 不存在')],
  ['lan-ipv4', J('服务跑在 ', '10.20.30', '.40:8099')],
  ['lan-ipv4', J('校园网 ', '172.16.9', '.9 与 ', '192.168.1', '.100')],
  ['ipv6-cn-prefix', J('IPv6 ', '2409', ': 电信移动段')],
  ['email', J('联系 ', 'someone', '@', 'qq.com')],
  // ⭐ 后缀无关：下面这些不同服务商 / 多级域名 / 带 +tag 的样本**全部必须命中**。
  //    列出来是为了锁死一件事：**规则里没有任何域名白名单或黑名单**
  //    （有人问过"是不是只认 qq.com" —— 不是，qq.com 只是上面那个合成样本）。
  ['email', J('网易 ', 'user163', '@', '163.com')],
  ['email', J('谷歌 ', 'jane.doe+list', '@', 'gmail.com')],
  ['email', J('微软 ', 'someone', '@', 'outlook.com')],
  ['email', J('校园 ', 'student', '@', 'mail.example.edu.cn')],
  ['email', J('企业多级 ', 'zhang.san', '@', 'corp.example.com.cn')],
  ['cn-mobile', J('手机号 ', '1380013', '8000')],
  ['cn-id', J('身份证 ', '1101011990', '03071234')],
  ['device-id', J('序列号 `', 'SYNTH0001SN', '` / 机型 `', 'V0000A', '`')],
  ['secret-npm', J('token=', 'npm_', 'abcdefghijklmnopqrstuvwxyz0123456789')],
  ['secret-github', J('ghp_', 'abcdefghijklmnopqrstuvwxyz0123456789')],
  ['secret-private-key', J('-----BEGIN RSA', ' PRIVATE KEY-----')],
  ['signing-password', J('store', 'Password = "', 'synthetic-store-pass', '"')],
  ['signing-password', J('key', "Password = '", 'synthetic-key-pass', "'")],
  ['signing-password', J('store', 'Password "', 'synthetic-dsl-pass', '"')],
  ['signing-password', J('store', 'Password=', 'synthetic-prop-pass')],
  ['signing-password', J('"', 'key', 'Password": "', 'synthetic-json-pass', '"')],
]
const PATH_POSITIVE = [
  ['signing-keystore-file', 'android/synth.jks'],
  ['signing-keystore-file', 'release.keystore'],
  ['signing-keystore-file', 'android/keystore.properties'],
  ['signing-keystore-file', 'keystore.properties'],
  ['local-only', '.私档/sample.md'],
  ['local-only', 'docs/.私档/nested.md'],
  ['local-only', 'a/b/.私档/中文 空格.bin'],
  ['local-only', 'docs\\.私档\\win-sep.md'],
  ['local-only', '"docs/.私档/含空格 中文.md"'],
  ['local-only', 'AGENTS.local.md'],
  ['local-only', '.dsh/skills/demo/SKILL.md'],
  ['local-only', 'tests/data/real-cid-paper.pdf'],
]
const PATH_NEGATIVE = [
  'android/app/build.gradle',
  'docs/RELEASE-CHECKLIST.md',
  'android/keystore.properties.example',
  'docs/.私档说明/note.md',
  'docs/私档/note.md',
  'docs/a.私档/note.md',
  '.私档-archive/note.md',
  'sub/AGENTS.local.md',
]
const NEGATIVE = [
  ['win-user-path', '报告里写 <工作区> 而不是本机路径'],
  ['win-user-path', 'C:\\Users\\<用户名>\\example-workspace'],
  ['win-user-path', 'C:/Users/someone/ws/pastes/x.txt'],
  ['win-user-path', '文档里说「无 C:\\Users」这句本身'],
  ['posix-home-path', 'Emscripten 虚拟路径 /home/web_user'],
  ['lan-ipv4', 'eslint 9.39.4→10.0.0 / @eslint/js 9.39.5→10.0.1'],
  ['lan-ipv4', 'WHATWG 章节号 13.2.5.81 不是 IP'],
  // 以前的 privacy-scan.mjs 扫 git log -p --all，连删除行里的邮箱也报。2026-09-30 实测两轮，
  // 删掉 noreply 白名单样例也无济于事。当时另查了 130 条 noreply 提交身份，两道检查都通过。
  // 2026-10-01 核实时旧脚本和 publish.yml 已移除。现在提交、推送和 CI 都用本脚本，
  // 分别传 --staged、--stdin-refs 和 --range。
  ['email', 'npm 包名 @tesseract.js 不是邮箱'],
  // The hex run must not itself contain a 1[3-9]\d{9} sequence with non-hex neighbours,
  // or the fixture becomes a real hit for any gate that lacks the adjacency guard —
  // which is exactly what happened with the previous value (2026-09-30).
  ['cn-mobile', 'SHA256 9f3a2b7c4e1d8056 里的十六进制子串（取值须避开 1[3-9]\\d{9}，否则夹具会被别的门禁当成真命中）'],
  ['device-id', '序列号 `<设备序列号>` / 机型 `<机型>`'],
  ['signing-password', 'storePassword keystoreProps["storePassword"]'],
  ['signing-password', 'keyPassword keystoreProps["keyPassword"]'],
  ['signing-password', "storePassword doc2mdKeystoreProps['storePassword']"],
  ['signing-password', "doc2mdKeystoreProps['storePassword'] = envStorePass"],
  ['signing-password', 'storePassword = System.getenv("DOC2MD_KEYSTORE_PASSWORD")'],
  ['signing-password', 'keyPassword = System.getenv("DOC2MD_KEY_PASSWORD")'],
  ['signing-password', 'storePassword=<…>'],
  ['signing-password', 'storePassword = "${DOC2MD_KEYSTORE_PASSWORD}"'],
]

/** 跑一组用例（正例 = 必须命中 / 白名单 = 必须不命中），返回**不合格条数** */
function runCases(cases, wantHit, header, missNote) {
  let bad = 0
  console.log(header)
  for (const [want, sample] of cases) {
    const hit = scanText(sample, '<selftest>').some((h) => h.rule === want)
    const ok = wantHit ? hit : !hit
    if (!ok) bad += 1
    console.log(`  ${ok ? '✓' : '✗'} ${want.padEnd(18)} ${ok ? '' : missNote} ${JSON.stringify(sample).slice(0, 60)}`)
  }
  return bad
}

const SELF_PATH = fileURLToPath(import.meta.url)
const REPO_ROOT = dirname(dirname(SELF_PATH))
export const SELF_CLEAN_TARGETS = [SELF_PATH, join(REPO_ROOT, '.githooks', 'README.md')]

function displaySelfTarget(p) {
  const rel = relative(REPO_ROOT, p).replaceAll('\\', '/')
  return rel && !rel.startsWith('..') ? rel : p
}

/** 一个文件被自己命中的处置：打印结论，返回**不合格条数**（0 或 1） */
function reportSelfHits(p, hits, quiet) {
  const label = displaySelfTarget(p)
  if (hits.length === 0) {
    if (!quiet) console.log(`  ✓ ${label} 未被自己命中`)
    return 0
  }
  if (!quiet) {
    console.log(`  ✗ ${label} 被自己命中 ${hits.length} 处：`)
    for (const h of hits.slice(0, 20)) console.log(`        L${h.line}  [${h.rule}]`)
  }
  return 1
}

/**
 * ⭐ 自清洁断言：门禁**不许在自己的源码 / 文档上命中**，且必要文件缺失不得静默跳过。
 *    2026-09-30 首次提交门禁自己时 14 处命中全来自本文件的测试样本与 README 的举例，
 *    差点让"安装门禁"这一步永远过不去。这条就是那次事故的回归测试。
 */
export function selfCleanCheck(targets = SELF_CLEAN_TARGETS, { quiet = false } = {}) {
  if (!quiet) console.log('— 自清洁（源码与文档不得被自己命中）—')
  let bad = 0
  for (const p of targets) {
    if (!existsSync(p)) {
      if (!quiet) console.log(`  ✗ 缺少必要自清洁文件：${displaySelfTarget(p)}`)
      bad += 1
      continue
    }
    bad += reportSelfHits(p, scanText(readFileSync(p, 'utf8'), p), quiet)
  }
  return bad
}

const PATCH_PATH_CASES = [
  [
    'patch-binary-add',
    true,
    'signing-keystore-file',
    'android/synth.jks',
    'diff --git a/android/synth.jks b/android/synth.jks\nnew file mode 100644\nBinary files /dev/null and b/android/synth.jks differ\n',
  ],
  [
    'patch-binary-delete',
    false,
    'signing-keystore-file',
    'android/synth.jks',
    'diff --git a/android/synth.jks b/android/synth.jks\ndeleted file mode 100644\nBinary files a/android/synth.jks and /dev/null differ\n',
  ],
  [
    'patch-nested-private-bin-add',
    true,
    'local-only',
    'docs/子目录/.私档/中文 资料.bin',
    'diff --git a/docs/子目录/.私档/中文 资料.bin b/docs/子目录/.私档/中文 资料.bin\nnew file mode 100644\nBinary files /dev/null and b/docs/子目录/.私档/中文 资料.bin differ\n',
  ],
  [
    'patch-nested-private-bin-del',
    false,
    'local-only',
    'docs/子目录/.私档/中文 资料.bin',
    'diff --git a/docs/子目录/.私档/中文 资料.bin b/docs/子目录/.私档/中文 资料.bin\ndeleted file mode 100644\nBinary files a/docs/子目录/.私档/中文 资料.bin and /dev/null differ\n',
  ],
]

function runPathPositiveCases(cases) {
  let bad = 0
  for (const [wantRule, p] of cases) {
    const hit = checkForbiddenPath(p)
    const ok = hit?.rule === wantRule
    if (!ok) bad += 1
    console.log(`  ${ok ? '✓' : '✗'} ${wantRule.padEnd(21)} ${ok ? '' : '← 未命中！'} ${p}`)
  }
  return bad
}

function runPathNegativeCases(paths) {
  let bad = 0
  for (const p of paths) {
    const hit = checkForbiddenPath(p)
    const ok = !hit
    if (!ok) bad += 1
    const note = ok ? '' : `← 误伤[${hit.rule}]！`
    console.log(`  ${ok ? '✓' : '✗'} path-allow            ${note} ${p}`)
  }
  return bad
}

function runPathSelftest() {
  console.log('— 敏感文件路径与二进制补丁头（正例必红 / 负例必绿）—')
  let bad = runPathPositiveCases(PATH_POSITIVE)
  bad += runPathNegativeCases(PATH_NEGATIVE)
  for (const [label, wantHit, wantRule, target, patch] of PATCH_PATH_CASES) {
    const hit = scanPatch(patch).some((h) => h.rule === wantRule)
    const ok = wantHit ? hit : !hit
    const missNote = wantHit ? '← 未命中！' : '← 误伤！'
    if (!ok) bad += 1
    console.log(`  ${ok ? '✓' : '✗'} ${label.padEnd(28)} ${ok ? '' : missNote} ${target}`)
  }
  return bad
}

/** 存量基线豁免的自测：计数上限语义、不绑行号、新文件零容忍、路径类不豁免 */
function selftestLegacyBaseline() {
  console.log('— 存量基线豁免（规则 + 文件计数上限；不绑行号）—')
  const F = (rule, file, line = 1) => ({ rule, file, line })
  const D = 'private-denylist'
  const cases = [
    ['基线内等量放行（命中在不同行号）', [F(D, 'a.md', 3), F(D, 'a.md', 99)], { [`${D}|a.md`]: 2 }, 0, 2],
    ['超出上限的部分仍报违规', [F(D, 'a.md', 1), F(D, 'a.md', 2), F(D, 'a.md', 3)], { [`${D}|a.md`]: 2 }, 1, 2],
    ['未列入基线的新文件 0 容忍', [F('email', 'new.md', 1)], {}, 1, 0],
    ['额度不跨规则借用', [F('email', 'a.md', 1)], { [`${D}|a.md`]: 5 }, 1, 0],
    ['额度不跨文件借用', [F(D, 'b.md', 1)], { [`${D}|a.md`]: 5 }, 1, 0],
    ['路径类命中永不可豁免', [F('signing-keystore-file', 'x.jks', 0)], { 'signing-keystore-file|x.jks': 5 }, 1, 0],
    ['存量下降仍放行并给出可收紧项', [F(D, 'a.md', 7)], { [`${D}|a.md`]: 2 }, 0, 1],
  ]
  let bad = 0
  for (const [label, hits, base, wantViol, wantEx] of cases) {
    const res = applyLegacyBaseline(hits, new Map(Object.entries(base)))
    const okc = res.violations.length === wantViol && res.exempted === wantEx
    const slackOk = label.startsWith('存量下降') ? res.slack.length === 1 : true
    const good = okc && slackOk
    if (!good) bad += 1
    console.log(`  ${good ? '✓' : '✗'} ${label}`)
  }
  return bad
}

function selftest() {
  let bad = runCases(POSITIVE, true, '— 正例（必须命中）—', '← 未命中！')
  bad += runCases(NEGATIVE, false, '— 白名单（必须不命中）—', '← 误伤！')
  bad += runPathSelftest()
  console.log('— 私有 denylist（合成样本，运行时拼接）—')
  const fake = J('合成', '反面样例', 'X')
  DENY = [fake]
  const dlHit = scanText('正文里出现 ' + fake + ' 这几个字', '<selftest>').some((h) => h.rule === 'private-denylist')
  DENY = []
  console.log(`  ${dlHit ? '✓' : '✗'} private-denylist    ${dlHit ? '' : '← 未命中！'}`)
  if (!dlHit) bad += 1
  bad += selftestLegacyBaseline()
  console.log('— 已知抓不到的形状（这是边界，不是承诺）—')
  for (const [what, why] of KNOWN_GAPS) console.log(`  ⚠️  ${what} —— ${why}`)
  bad += selfCleanCheck()
  const missingFailed = selfCleanCheck([join(REPO_ROOT, 'tools', 'README.md')], { quiet: true }) > 0
  console.log(`  ${missingFailed ? '✓' : '✗'} selfCleanCheck 缺失必要文件时按预期失败（不静默跳过）`)
  if (!missingFailed) bad += 1
  console.log(bad === 0 ? '\n✅ 自检全绿' : `\n✗ 自检 ${bad} 项不合格`)
  process.exit(bad === 0 ? 0 : 1)
}

// ── CLI ────────────────────────────────────────────────────────────────────
const argv = process.argv.slice(2)
const has = (f) => argv.includes(f)
const opt = (f) => {
  const i = argv.indexOf(f)
  return i >= 0 ? argv[i + 1] : undefined
}

const invokedDirectly = process.argv[1] && SELF_PATH === resolve(process.argv[1])
if (invokedDirectly) {
if (has('--selftest')) selftest()

const cwd = process.cwd()
ALLOW = loadAllowlist(cwd) // 允许清单只在真跑时读；--selftest 不读
loadDenylist(cwd)
verifyCoverage()
let findings = []
let mode = ''
let legacyExempted = 0
let legacySlack = []
const tmp = mkdtempSync(join(tmpdir(), 'privacy-gate-'))
const outFile = join(tmp, 'out.txt')

try {
  if (has('--staged')) {
    mode = 'staged（暂存区新增行）'
    const r = gitToFile(['diff', '--cached', '--unified=0', '--no-color', '--no-ext-diff', '--no-textconv'], outFile, cwd)
    if (!r.ok) {
      console.error(`✗ 隐私门禁：读不到暂存区（${r.err}）⇒ fail-closed，阻断提交。`)
      process.exit(2)
    }
    findings = scanPatch(readFileSync(outFile, 'utf8'))
  } else if (has('--stdin-refs')) {
    mode = 'stdin-refs（本次要推送的提交）'
    const stdin = readFileSync(0, 'utf8')
    const zero = /^0{40}$/
    /**
     * 某个 revision 在本地是否解析得到。
     * 为什么需要它：`remoteSha..localSha` 假设**远端那个 SHA 在本地一定存在**。
     * 历史重写（filter-repo / rebase / amend）恰恰让远端 SHA 在本地**不再可达**
     * ⇒ git 报 `Invalid revision range` ⇒ 本门禁 fail-closed **阻断推送**，
     * 把「重写后的历史推不上去」变成死锁（2026-09-30 实测踩到）。
     */
    const revExists = (rev) => {
      // eslint-disable-next-line sonarjs/no-os-command-from-path -- 命令名是固定字面量 `git`（不接受外部输入）；本仓 tools/ 只在 CI 与开发者本机受控环境运行，PATH 不含不可信目录
      const r = spawnSync('git', ['cat-file', '-e', `${rev}^{commit}`], { cwd, stdio: 'ignore' })
      return r.status === 0
    }
    for (const line of stdin.split('\n')) {
      const [, localSha, , remoteSha] = line.trim().split(/\s+/)
      if (!localSha) continue
      // 删除远端引用时 localSha 是全零：没有任何内容会被推上去，无从扫也无须扫。
      // 诚实说明：`000…0..000…0` 恰好是个**空范围**，所以旧实现并不会在这里崩
      // （反向打补丁实测 exit 0）；这一行是显式意图 + 防止将来改成别的范围算法后
      // 反而崩掉，不是已发生故障的修复。
      if (zero.test(localSha)) continue
      const firstPush = zero.test(remoteSha ?? '')
      // force-push（远端对象本地已不可达）时，范围无从谈起，只能扫本侧可达的全部提交。
      // 取舍：范围偏大 ⇒ 可能重复报出远端早已存在的历史欠债；但它**不会漏**，
      // 而漏报才是这道门唯一不可接受的失败。
      const forced = !firstPush && !revExists(remoteSha)
      const args = firstPush || forced
        ? ['log', '-p', '--no-color', '--no-ext-diff', '--no-textconv', '--format=commit %H', localSha, '--not', '--remotes']
        : ['log', '-p', '--no-color', '--no-ext-diff', '--no-textconv', '--format=commit %H', `${remoteSha}..${localSha}`]
      if (forced) {
        console.error(`  · 检测到 force-push（远端 ${remoteSha.slice(0, 12)} 在本地已不可达）`)
        console.error(`    本次按「本侧可达的全部提交」扫描 —— 范围偏大但不会漏；不是故障。`)
      }
      const r = gitToFile(args, outFile, cwd)
      if (!r.ok) {
        console.error(`✗ 隐私门禁：读不到推送范围（${r.err}）⇒ fail-closed，阻断推送。`)
        process.exit(2)
      }
      findings.push(...scanPatch(readFileSync(outFile, 'utf8'), { trackCommit: true }))
    }
  } else if (opt('--range')) {
    mode = `range ${opt('--range')}`
    const r = gitToFile(['log', '-p', '--no-color', '--no-ext-diff', '--no-textconv', '--format=commit %H', opt('--range')], outFile, cwd)
    if (!r.ok) {
      console.error(`✗ 隐私门禁：读不到范围（${r.err}）⇒ fail-closed。`)
      process.exit(2)
    }
    const patchText = readFileSync(outFile, 'utf8')
    /* ⭐ 空范围 ⇒ **不许报"通过"**（2026-10-09 实测：旧实现 `--range HEAD..HEAD` 会静默 exit 0 ✗）。
     * 为什么**只在 --range** 里拦这一条：
     *   · `--staged` 没有新增行、`--stdin-refs` 删远端引用 —— 这些"空"是**正常**的（见各自分支的注释）；
     *   · 而 `--range` 是**显式**「扫这段提交」的请求 ⇒ 一个提交都没有 = 取基线失败，
     *     而这正是 CI 里 BASE 回退链退化到最后一级（`git rev-parse HEAD` ⇒ `HEAD..HEAD`）的形态 ✗。
     * 出口码 **2** = 与"读不到范围"同档的 fail-closed ⛔（**不用 1**：1 的语义是"发现了敏感内容"，两者必须分得开 ✓）。
     * `--format=commit %H` 保证每个被扫到的提交都有一行 `commit <sha>` ⇒ 用它判"到底扫没扫到东西" ✓。 */
    if (!/^commit [0-9a-f]{40}/m.test(patchText)) {
      console.error(`✗ 隐私门禁：范围「${opt('--range')}」里**没有任何提交** ⇒ 未扫描到内容，拒绝报"通过"（fail-closed）。`)
      console.error('  常见成因：BASE 与 HEAD 相同（CI 事件未给可用基线，且回退链退化到 `git rev-parse HEAD`）。')
      console.error('  处置：给一个真实范围（如 `origin/main..HEAD`），或核对 CI 里 BASE 的取值。')
      process.exit(2)
    }
    findings = scanPatch(patchText, { trackCommit: true })
  } else if (has('--all')) {
    mode = has('--strict') ? '全仓严格检查' : '全仓报告'
    const listFile = join(tmp, 'files.txt')
    const r = gitToFile(['ls-files', '-z'], listFile, cwd)
    if (!r.ok) {
      console.error(`✗ 隐私门禁：读不到文件清单（${r.err}）⇒ fail-closed。`)
      process.exit(2)
    }
    for (const rel of readFileSync(listFile, 'utf8').split('\0').filter(Boolean)) {
      const pathHit = checkForbiddenPath(rel)
      if (pathHit) findings.push(pathHit)
      const abs = join(cwd, rel)
      let buf
      try {
        buf = readFileSync(abs)
      } catch {
        console.error('跟踪文件读取失败，无法完成全仓检查。')
        process.exit(2)
      }
      if (buf.includes(0)) continue
      findings.push(...scanText(buf.toString('utf8'), rel))
    }
    // 全量体检才套存量基线；新增行模式（staged / stdin-refs / range）永不走豁免。
    const lb = loadLegacyBaseline(cwd)
    if (!lb.ok) {
      console.error(`✗ 隐私门禁：存量基线不可用（${lb.err}）⇒ fail-closed。`)
      process.exit(2)
    }
    const exempt = applyLegacyBaseline(findings, lb.map)
    findings = exempt.violations
    legacyExempted = exempt.exempted
    legacySlack = exempt.slack
  } else {
    console.error('用法: privacy-gate.mjs --staged | --stdin-refs | --range <a>..<b> | --all | --selftest')
    process.exit(2)
  }
} finally {
  rmSync(tmp, { recursive: true, force: true })
}

// ── 报告（只出类别与位置，绝不回显命中值）────────────────────────────────
if (findings.length === 0) {
  if (!DENY.length) {
    console.log('仅公开规则未发现违规。')
    process.exit(0)
  }
  const notes = ['私有词表已加载']
  if (legacyExempted > 0) notes.push(`存量基线豁免 ${legacyExempted} 处`)
  if (legacySlack.length > 0) notes.push(`可收紧 ${legacySlack.length} 项：${legacySlack.join('、')}`)
  const suffix = notes.length > 0 ? `；${notes.join('；')}` : ''
  console.log(`✅ 隐私门禁通过（${mode}）—— 未发现新增敏感内容${suffix}。`)
  process.exit(0)
}
if (legacyExempted > 0) console.error(`（另：存量基线豁免 ${legacyExempted} 处，不计入下面的违规数）`)

const advisoryOnly = has('--all') && !has('--strict')
console.error(`\n${advisoryOnly ? '⚠️' : '✗'} 隐私门禁：发现 ${findings.length} 处${
  advisoryOnly ? '既有' : '新增'
}敏感内容（**值已隐去**，请自行打开对应行查看）\n`)
for (const f of findings.slice(0, 60)) {
  const at = f.commit ? `${f.commit} ` : ''
  const loc = f.line > 0 ? `${f.file}:${f.line}` : f.file
  console.error(`   ${at}${loc}   [${f.rule}] ${f.desc}`)
  if (f.shape) console.error(`        命中形状：${f.shape}`)
  console.error(`        处理：${f.fix}`)
}
if (findings.length > 60) console.error(`   … 另有 ${findings.length - 60} 处`)

console.error(`
提示：**审查/交接文档里也不要抄命中值** —— 只写「类别 + 位置 + 命中数」。
把敏感值原文写进公开仓的审查报告，正是这条门禁要防的第一类事故。`)

if (advisoryOnly) {
  console.error('\n（--all 为体检模式：只报告，不阻断。）')
  process.exit(0)
}
console.error('\n请核对命中位置并修复后重新检查。')
process.exit(1)
}
