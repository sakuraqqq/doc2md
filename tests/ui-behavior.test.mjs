// ui-behavior.test.mjs — 卡 070 行为门禁（2026-11-22 用户指令：补行为门禁 + 造红例）
//
// 背景：对抗复验发现「五项数值门禁全过，但手势/动效/触控有可复现违约」——
// 既有契约只测 DOM 状态与几何，新行为（方向锁、过冲、DD-21、涟漪、错峰、触控）
// 没有任何断言；移除实现后全量 413 仍绿（复验 guard-mutation 实测）。
// 本组把可复现的用户可见行为锁成断言；红例由 tests/ui-behavior.redcheck.mjs 用
// 返修前产物 7079933:index.html 复跑，确认这些断言确实会红。
//
// 口径：只借值/思路，不引入依赖；断言的坐标与阈值来自卡面 §4 与复验报告的可复现坐标。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import nodePath from 'node:path';
import { launchBrowser } from './lib/browser.mjs';
import { startServer } from './lib/server.mjs';

const ROOT = nodePath.resolve(nodePath.dirname(fileURLToPath(import.meta.url)), '..');
const OLD_HTML = process.env.UI_BEHAVIOR_HTML || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function loadChromium() {
  const mod = await import('@playwright/test');
  return mod.chromium;
}

async function openPage(browser, base, { reducedMotion = 'no-preference' } = {}) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block',
    reducedMotion, colorScheme: 'dark',
  });
  try {
    return await preparePage(ctx, base);
  } catch (error) {
    await ctx.close();
    throw error;
  }
}

async function preparePage(ctx, base) {
  const page = await ctx.newPage();
  if (OLD_HTML) {
    await page.route('**/index.html', (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', path: OLD_HTML }));
  }
  await page.addInitScript(() => {
    window.__uiBehavior = { clicks: [], bars: [], touchmoves: [] };
    // 本组以原生运行时为前提；PWA 不接管横滑（2026-11-24 拍板①）。
    window.Capacitor = { getPlatform: () => 'android', Plugins: {
      SystemBars: {
        setStyle: (s) => {
          window.__uiBehavior.bars.push({ theme: document.documentElement.dataset.theme, ...s });
          return Promise.resolve();
        },
      },
      Doc2mdNative: {
        readByo: () => Promise.resolve({ config: null }),
      },
    } };
    document.addEventListener('click', (e) => {
      const rec = { target: e.target.closest('button') ? e.target.closest('button').id : null, trusted: e.isTrusted };
      window.__uiBehavior.clicks.push(rec);
      setTimeout(() => { rec.prevented = e.defaultPrevented; }, 0);
    }, true);
  });
  await page.goto(base + '/index.html');
  await page.waitForFunction(() => !!window.__doc2md);
  // 注册在应用 listener 之后，才能读到应用对 touchmove 的 preventDefault
  await page.evaluate(() => {
    document.addEventListener('touchmove', (e) => {
      window.__uiBehavior.touchmoves.push({ prevented: e.defaultPrevented, cancelable: e.cancelable });
    }, { passive: true });
  });
  const cdp = await ctx.newCDPSession(page);
  return { ctx, page, cdp };
}

const touch = (cdp, type, points) => cdp.send('Input.dispatchTouchEvent', {
  type, touchPoints: points.map(([x, y], i) => ({ x, y, id: i + 1, radiusX: 6, radiusY: 6, force: 1 })),
});
async function swipe(cdp, points, { delay = 22, hold = 0, noEnd = false } = {}) {
  await touch(cdp, 'touchStart', [points[0]]);
  for (const p of points.slice(1)) {
    await sleep(delay);
    await touch(cdp, 'touchMove', [p]);
  }
  if (hold) await sleep(hold);
  if (!noEnd) await touch(cdp, 'touchEnd', []);
}
/** 结束坐标区别于最后一条 MOVE：用带 changedTouches 的 touchend 模拟原生 UP 坐标。 */
async function endSwipeAt(page, cdp, point) {
  await page.evaluate(({ x, y }) => {
    const t = new Touch({ identifier: 1, target: document.body, clientX: x, clientY: y, pageX: x, pageY: y, screenX: x, screenY: y });
    document.dispatchEvent(new TouchEvent('touchend', {
      bubbles: true, cancelable: true, touches: [], targetTouches: [], changedTouches: [t],
    }));
  }, { x: point[0], y: point[1] });
  await touch(cdp, 'touchEnd', []);
}
const state = (page) => page.evaluate(() => ({
  active: document.querySelector('[role=tab][aria-selected=true]') ? document.querySelector('[role=tab][aria-selected=true]').id : null,
  y: window.scrollY,
  viewerY: document.getElementById('mdViewerBody') ? document.getElementById('mdViewerBody').scrollTop : 0,
}));

async function chooseTab(page, tab) {
  await page.locator('#tab-' + tab).click();
  await page.waitForFunction((t) => document.body.dataset.tab === t, tab);
  await page.waitForTimeout(350);
  await page.evaluate(() => window.scrollTo(0, 0));
}
const markerX = (page) => page.evaluate(() => document.getElementById('navMarker').getBoundingClientRect().left);

function bezierPeak(y1, y2) {
  let max = 0;
  for (let i = 0; i <= 2000; i++) {
    const t = i / 2000;
    const y = 3 * (1 - t) * (1 - t) * t * y1 + 3 * (1 - t) * t * t * y2 + t * t * t;
    if (y > max) max = y;
  }
  return max;
}

async function press(page, selector, { chooser = false } = {}) {
  const el = page.locator(selector).first();
  const box = await el.boundingBox();
  assert.ok(box, '按下目标不存在：' + selector);
  const chooserP = chooser ? page.waitForEvent('filechooser', { timeout: 1200 }).catch(() => null) : null;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  const during = await el.evaluate((node) => ({
    count: node.querySelectorAll('.ripple').length,
    overflow: node.style.overflow,
    position: node.style.position,
    durations: [...node.querySelectorAll('.ripple')].flatMap((r) => r.getAnimations().map((a) => a.effect.getTiming().duration)),
  }));
  await page.mouse.up();
  if (chooserP) await chooserP;
  await page.waitForTimeout(500);
  const after = await el.evaluate((node) => ({
    count: node.querySelectorAll('.ripple').length,
    overflow: node.style.overflow,
    position: node.style.position,
  }));
  return { during, after };
}

async function openViewer(page) {
  await page.evaluate(() => window.__doc2md.openExternal({
    ok: true, name: 'ui-behavior-gate.md', mime: 'text/markdown',
    text: Array.from({ length: 150 }, (_, i) => 'Paragraph ' + i + ': ui behavior gate fixture.').join('\n\n'),
  }));
  await page.locator('#mdViewer').waitFor({ state: 'visible' });
  await page.waitForTimeout(300);
}

function dimensionsScript() {
  return () => {
    const visible = (e) => e.checkVisibility({ visibilityProperty: true }) && e.getBoundingClientRect().width > 0;
    const label = (e) => (e.id ? '#' + e.id : '.' + [...e.classList].join('.'));
    const renderedFont = [...document.querySelectorAll('body *')]
      .filter((e) => visible(e) && [...e.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim()))
      .map((e) => ({ label: label(e), size: parseFloat(getComputedStyle(e).fontSize) }));
    const small = [...document.querySelectorAll('button:not([disabled]), input:not([disabled]):not([type=hidden]), a[href], [role=switch]')]
      .filter(visible)
      .map((e) => {
        const b = e.getBoundingClientRect();
        return { label: label(e), w: +b.width.toFixed(1), h: +b.height.toFixed(1) };
      })
      .filter((r) => r.w < 44 || r.h < 44);
    return {
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
      bodyScroll: document.body.scrollWidth,
      minTextPx: Math.min(...renderedFont.map((r) => r.size)),
      small,
    };
  };
}
const dimensions = (page) => page.evaluate(dimensionsScript());

async function setTheme(page, theme) {
  await chooseTab(page, 'settings');
  await page.locator('[data-theme-set=' + theme + ']').click();
  await page.waitForFunction((goal) => document.documentElement.dataset.theme === goal, theme);
  await page.waitForTimeout(425);
}

async function uploadResults(page, n, prefix = 'ui-gate') {
  const before = await page.locator('#results .result-row').count();
  await page.locator('#fileInput').setInputFiles(Array.from({ length: n }, (_, i) => ({
    name: prefix + '-' + i + '.txt', mimeType: 'text/plain', buffer: Buffer.from('UI behavior gate ' + i + '\n'),
  })));
  await page.waitForFunction((goal) => document.querySelectorAll('#results .result-row').length >= goal, before + n);
}

async function monitorRows(page, parent, rowSelector) {
  await page.evaluate(({ parent, rowSelector }) => {
    const list = document.querySelector(parent);
    const audit = { inserted: 0, starts: [], ends: [], delays: [], seen: 0 };
    window.__rowAudit = audit;
    const seen = new Set();
    new MutationObserver((mutations) => {
      for (const m of mutations) for (const n of m.addedNodes) {
        if (!(n instanceof HTMLElement) || !n.matches(rowSelector) || seen.has(n)) continue;
        seen.add(n);
        audit.inserted += 1;
        if (n.classList.contains('row-enter')) audit.delays.push(+(parseFloat(getComputedStyle(n).animationDelay) || 0) * 1000);
      }
    }).observe(list, { childList: true });
    list.addEventListener('animationstart', (e) => { if (e.animationName === 'rowIn') audit.starts.push(performance.now()); });
    list.addEventListener('animationend', (e) => { if (e.animationName === 'rowIn') audit.ends.push(performance.now()); });
  }, { parent, rowSelector });
}
const readRows = (page) => page.evaluate(() => {
  const a = window.__rowAudit;
  const starts = [...a.starts].sort((x, y) => x - y);
  const ends = [...a.ends].sort((x, y) => x - y);
  const delays = [...new Set(a.delays.map((d) => Math.round(d)))].sort((x, y) => x - y);
  return {
    inserted: a.inserted, starts: starts.length, ends: ends.length, delays,
    firstStartToLastEndMs: starts.length && ends.length ? +(ends.at(-1) - starts[0]).toFixed(1) : null,
    maxAdjacentDelayMs: delays.length > 1 ? Math.max(...delays.slice(1).map((d, i) => Math.abs(d - delays[i]))) : null,
  };
});

// 结果批入场预算与产品实现保持一致，用来逐行核对播放与跳过集合。
const RESULT_ENTER_BUDGET_MS = 380;
const RESULT_ENTER_STAGGER_MS = 30;
const RESULT_ENTER_STAGGER_CAP_MS = 150;
const RESULT_ENTER_MIN_REMAINING_MS = 60;
const RESULT_ENTER_MAX_DURATION_MS = 240;

// 只在批次起点与 markRowEnter 读钟点挂接观测或受控耗时；转换计时和
// syncResultEnterClock 保持真实时钟，避免 Web Animation 时间轴失真。
async function monitorResultBatch(page, { elapsedPlan = null } = {}) {
  await page.evaluate(({ elapsedPlan, cfg }) => {
    const resultsEl = document.querySelector('#results');
    const fileInput = document.querySelector('#fileInput');
    let hook = window.__resultBatchHook;
    if (!hook) {
      const origNow = performance.now.bind(performance);
      const origAppend = resultsEl.appendChild.bind(resultsEl);
      hook = { active: null, origNow };
      window.__resultBatchHook = hook;

      document.addEventListener('change', (e) => {
        if (e.target === fileInput && hook.active) hook.active.expectBatchStart = true;
      }, true);

      performance.now = function () {
        const realNow = origNow();
        const active = hook.active;
        if (!active) return realNow;
        const stack = new Error().stack || '';
        if (/\b(?:convert|runConverter)\b/.test(stack)) {
          active.convertNowCalls += 1;
          return realNow;
        }
        if (active.expectBatchStart && /\bbeginResultBatch\b/.test(stack) && /\bmakeResultEnterBatch\b/.test(stack)) {
          active.expectBatchStart = false;
          const base = active.elapsedPlan ? Math.floor(realNow) : realNow;
          active.batchStart = base;
          active.batchStartCalls += 1;
          return base;
        }
        if (/\bmarkRowEnter\b/.test(stack) && /\bqueueResultEnter\b/.test(stack) && !/\bsyncResultEnterClock\b/.test(stack)) {
          const idx = active.rowMarkCalls;
          active.rowMarkCalls += 1;
          if (active.elapsedPlan && idx < active.elapsedPlan.length) {
            const controlledNow = (active.batchStart ?? Math.floor(realNow)) + active.elapsedPlan[idx];
            active.pendingMarkNow = controlledNow;
            return controlledNow;
          }
          active.pendingMarkNow = realNow;
          return realNow;
        }
        if (/\bsyncResultEnterClock\b/.test(stack)) {
          active.syncNowCalls += 1;
          return realNow;
        }
        return realNow;
      };

      resultsEl.appendChild = function (node) {
        const active = hook.active;
        if (active && node instanceof HTMLElement && node.matches('.result-row')) {
          const index = active.rows.length;
          const markNow = active.pendingMarkNow;
          active.pendingMarkNow = null;
          const elapsed = active.batchStart !== null && markNow !== null ? markNow - active.batchStart : null;
          const expectedDelay = elapsed !== null
            ? Math.max(0, Math.min(index * cfg.stagger, cfg.cap) - elapsed)
            : null;
          const expectedRemaining = elapsed !== null ? cfg.budget - elapsed - expectedDelay : null;
          const expectedAnimate = expectedRemaining !== null && expectedRemaining >= cfg.minRemaining;
          const expectedDuration = expectedAnimate ? Math.min(cfg.maxDuration, expectedRemaining) : null;
          const hasRowEnter = node.classList.contains('row-enter');
          const rec = {
            index,
            domIndex: resultsEl.querySelectorAll('.result-row').length,
            elapsed: elapsed === null ? null : +elapsed.toFixed(3),
            expectedDelay: expectedDelay === null ? null : +expectedDelay.toFixed(3),
            expectedRemaining: expectedRemaining === null ? null : +expectedRemaining.toFixed(3),
            expectedAnimate,
            expectedDuration: expectedDuration === null ? null : +expectedDuration.toFixed(3),
            hasRowEnter,
            inlineDelay: node.style.animationDelay,
            inlineDuration: node.style.animationDuration,
            delayMs: hasRowEnter ? (parseFloat(node.style.animationDelay) || 0) : null,
            durationMs: hasRowEnter ? (parseFloat(node.style.animationDuration) || 0) : null,
            starts: [],
            ends: [],
          };
          active.rowMap.set(node, rec);
          active.nodes.push(node);
          active.rows.push(rec);
        }
        return origAppend(node);
      };

      resultsEl.addEventListener('animationstart', (e) => {
        const active = hook.active;
        if (!active || e.animationName !== 'rowIn') return;
        const now = origNow();
        const rec = active.rowMap.get(e.target);
        if (rec) {
          rec.starts.push(now);
          active.starts.push(now);
        } else {
          active.strayStarts += 1;
        }
      });

      resultsEl.addEventListener('animationend', (e) => {
        const active = hook.active;
        if (!active || e.animationName !== 'rowIn') return;
        const now = origNow();
        const rec = active.rowMap.get(e.target);
        if (rec) {
          rec.ends.push(now);
          active.ends.push(now);
        } else {
          active.strayEnds += 1;
        }
      });
    }

    hook.active = {
      elapsedPlan,
      expectBatchStart: false,
      batchStart: null,
      pendingMarkNow: null,
      batchStartCalls: 0,
      rowMarkCalls: 0,
      syncNowCalls: 0,
      convertNowCalls: 0,
      strayStarts: 0,
      strayEnds: 0,
      starts: [],
      ends: [],
      rows: [],
      nodes: [],
      rowMap: new WeakMap(),
    };
  }, {
    elapsedPlan,
    cfg: {
      budget: RESULT_ENTER_BUDGET_MS,
      stagger: RESULT_ENTER_STAGGER_MS,
      cap: RESULT_ENTER_STAGGER_CAP_MS,
      minRemaining: RESULT_ENTER_MIN_REMAINING_MS,
      maxDuration: RESULT_ENTER_MAX_DURATION_MS,
    },
  });
}

async function readResultBatch(page) {
  return page.evaluate(() => {
    const hook = window.__resultBatchHook;
    const active = hook && hook.active;
    if (!active) return null;
    hook.active = null;
    const starts = [...active.starts].sort((x, y) => x - y);
    const ends = [...active.ends].sort((x, y) => x - y);
    const rows = active.rows.map((rec, i) => {
      const node = active.nodes[i];
      const box = node.getBoundingClientRect();
      const checkbox = node.querySelector('.row-select');
      const preview = node.querySelector('.row-preview');
      const menu = node.querySelector('.row-menu-btn');
      return {
        ...rec,
        starts: rec.starts.length,
        ends: rec.ends.length,
        connected: node.isConnected,
        visible: node.checkVisibility({ visibilityProperty: true }) && box.width > 0 && box.height > 0,
        opacity: parseFloat(getComputedStyle(node).opacity),
        hasRowEnterAfter: node.classList.contains('row-enter'),
        inlineDelayAfter: node.style.animationDelay,
        inlineDurationAfter: node.style.animationDuration,
        hasText: Boolean(node.querySelector('.name')?.textContent?.trim()),
        interactive: Boolean(checkbox && !checkbox.disabled && preview && !preview.disabled && menu && !menu.disabled),
      };
    });
    const delays = [...new Set(rows.filter((r) => r.hasRowEnter).map((r) => Math.round(r.delayMs)))].sort((x, y) => x - y);
    return {
      inserted: rows.length,
      batchStartCalls: active.batchStartCalls,
      rowMarkCalls: active.rowMarkCalls,
      syncNowCalls: active.syncNowCalls,
      convertNowCalls: active.convertNowCalls,
      starts: starts.length,
      ends: ends.length,
      strayStarts: active.strayStarts,
      strayEnds: active.strayEnds,
      animated: rows.filter((r) => r.hasRowEnter).length,
      skipped: rows.filter((r) => !r.hasRowEnter).length,
      expectedAnimated: rows.filter((r) => r.expectedAnimate).length,
      delays,
      firstStartToLastEndMs: starts.length && ends.length ? +(ends.at(-1) - starts[0]).toFixed(1) : null,
      maxAdjacentDelayMs: delays.length > 1 ? Math.max(...delays.slice(1).map((d, i) => Math.abs(d - delays[i]))) : null,
      rows,
    };
  });
}

function assertResultBatch(report, {
  label,
  expectedInserted,
  requireAllAnimated = false,
  expectedAnimated = null,
  requireStagger = false,
} = {}) {
  assert.ok(report, label + ' 缺少观测报告');
  assert.equal(report.inserted, expectedInserted, label + ' 插入行数不是 ' + expectedInserted + '：' + report.inserted);
  assert.equal(report.strayStarts, 0, label + ' 出现泄露到非本批行的 animationstart：' + report.strayStarts);
  assert.equal(report.strayEnds, 0, label + ' 出现泄露到非本批行的 animationend：' + report.strayEnds);
  assert.equal(report.skipped, expectedInserted - report.animated, label + ' 跳过行数与缺额不一致：' + report.skipped + '/' + (expectedInserted - report.animated));
  assert.equal(report.starts, report.animated, label + ' animationstart 总数不等于已动画行数：' + report.starts + '/' + report.animated);
  assert.equal(report.ends, report.animated, label + ' animationend 总数不等于已动画行数：' + report.ends + '/' + report.animated);
  if (requireAllAnimated) {
    assert.equal(report.animated, expectedInserted, label + ' 预算充足样本未全量入场：' + report.animated + '/' + expectedInserted);
    assert.equal(report.skipped, 0, label + ' 预算充足样本不应跳过：' + report.skipped);
  } else {
    assert.ok(report.animated > 0, label + ' 全部跳过（0 行入场），不得判绿');
  }
  if (expectedAnimated !== null) {
    assert.equal(report.animated, expectedAnimated, label + ' 已动画行数不是预期 ' + expectedAnimated + '：' + report.animated);
  }
  assert.equal(report.batchStartCalls, 1, label + ' 批次起点读钟次数异常：' + report.batchStartCalls);
  assert.equal(report.rowMarkCalls, expectedInserted, label + ' 入场判定读钟次数异常：' + report.rowMarkCalls + '/' + expectedInserted);
  assert.equal(report.animated, report.expectedAnimated, label + ' 已动画行数与预算集合不一致：' + report.animated + '/' + report.expectedAnimated);

  for (const row of report.rows) {
    assert.notEqual(row.elapsed, null, label + ' 第 ' + row.index + ' 行未记录入场耗时');
    assert.equal(
      row.hasRowEnter,
      row.expectedAnimate,
      label + ' 第 ' + row.index + ' 行入场归类偏离预算：elapsed=' + row.elapsed + ' remaining=' + row.expectedRemaining + ' hasRowEnter=' + row.hasRowEnter
    );
    if (row.expectedAnimate) {
      assert.equal(row.starts, 1, label + ' 第 ' + row.index + ' 行 animationstart 次数不是 1：' + row.starts);
      assert.equal(row.ends, 1, label + ' 第 ' + row.index + ' 行 animationend 次数不是 1：' + row.ends);
      assert.ok(Math.abs(row.delayMs - row.expectedDelay) <= 0.5, label + ' 第 ' + row.index + ' 行 delay 偏离预算：' + row.delayMs + '/' + row.expectedDelay);
      assert.ok(Math.abs(row.durationMs - row.expectedDuration) <= 0.5, label + ' 第 ' + row.index + ' 行 duration 偏离预算：' + row.durationMs + '/' + row.expectedDuration);
    } else {
      assert.equal(row.starts, 0, label + ' 跳过行 ' + row.index + ' 不得触发 animationstart：' + row.starts);
      assert.equal(row.ends, 0, label + ' 跳过行 ' + row.index + ' 不得触发 animationend：' + row.ends);
      assert.equal(row.inlineDelay, '', label + ' 跳过行 ' + row.index + ' 不得写入 animation-delay：' + row.inlineDelay);
      assert.equal(row.inlineDuration, '', label + ' 跳过行 ' + row.index + ' 不得写入 animation-duration：' + row.inlineDuration);
    }
    assert.ok(row.connected && row.visible && row.hasText, label + ' 第 ' + row.index + ' 行窗后不可见或内容缺失');
    assert.equal(row.opacity, 1, label + ' 第 ' + row.index + ' 行窗后 opacity 不是 1：' + row.opacity);
    assert.equal(row.hasRowEnterAfter, false, label + ' 第 ' + row.index + ' 行窗后残留 .row-enter');
    assert.equal(row.inlineDelayAfter, '', label + ' 第 ' + row.index + ' 行窗后残留 animation-delay：' + row.inlineDelayAfter);
    assert.equal(row.inlineDurationAfter, '', label + ' 第 ' + row.index + ' 行窗后残留 animation-duration：' + row.inlineDurationAfter);
    assert.ok(row.interactive, label + ' 第 ' + row.index + ' 行窗后控件不可操作');
  }

  assert.ok(report.firstStartToLastEndMs !== null && report.firstStartToLastEndMs <= 400, label + ' 整批首 start→末 end 超 400ms：' + report.firstStartToLastEndMs);
  if (requireStagger) {
    assert.ok(report.delays.length > 1 && report.maxAdjacentDelayMs !== null && report.maxAdjacentDelayMs <= 50,
      label + ' 相邻错峰不满足 ≤50ms：' + JSON.stringify(report.delays) + ' max=' + report.maxAdjacentDelayMs);
  } else if (report.delays.length > 1) {
    assert.ok(report.maxAdjacentDelayMs <= 50, label + ' 相邻错峰 >50ms：' + report.maxAdjacentDelayMs);
  }
}

async function assertRowClickable(page, domIndex, label) {
  const row = page.locator('#results .result-row').nth(domIndex);
  const name = (await row.locator('.name').textContent()).trim();
  const checkbox = row.locator('.row-select');
  await checkbox.scrollIntoViewIfNeeded();
  await checkbox.click();
  assert.equal(await checkbox.isChecked(), true, label + ' 跳过行复选框点击未生效');
  await checkbox.click();
  assert.equal(await checkbox.isChecked(), false, label + ' 跳过行复选框取消勾选未生效');
  await row.locator('.row-preview').click();
  await page.locator('#mdViewer').waitFor({ state: 'visible' });
  assert.equal((await page.locator('#mdViewerName').textContent()).trim(), name, label + ' 跳过行打开的预览标题不匹配');
  await page.locator('#mdViewerClose').click();
  await page.locator('#mdViewer').waitFor({ state: 'hidden' });
}

test('契约组 UI-B：卡 070 行为门禁（R1–R6；2026-11-22 补）', async (t) => {
  let browser;
  let server;
  try {
    browser = await launchBrowser(await loadChromium());
    t.after(() => browser.close());
    server = await startServer(ROOT);
  } catch (e) {
    assert.fail(e.message);
    return;
  }
  t.after(() => server.close());

  await t.test('UI-B1 R2 方向锁：斜向拖 / 独立 UP 坐标 / 原生纵滚', async () => {
    const { ctx, page, cdp } = await openPage(browser, server.base);
    try {
      await chooseTab(page, 'settings');
      await swipe(cdp, [[90, 620], [106, 618], [121, 577], [148, 523], [175, 456], [200, 392], [224, 330]]);
      await page.waitForTimeout(450);
      let st = await state(page);
      let moves = await page.evaluate(() => window.__uiBehavior.touchmoves);
      assert.equal(st.active, 'tab-settings', '斜向拖误切页：' + st.active);
      assert.ok(st.y > 100, '斜向拖把纵向滚动吃掉：scrollY=' + st.y);
      assert.equal(moves.filter((m) => m.prevented).length, 0, '斜向拖仍被 preventDefault（应回落到原生纵滚）');
      /* 近对角（report D2）：最终 |dx|=150 < |dy|=166；可滚页不得停 0，也不得误切 */
      await page.evaluate(() => window.scrollTo(0, 0));
      await swipe(cdp, [[70, 650], [120, 647], [150, 630], [182, 550], [192, 520], [205, 500], [220, 484]]);
      await page.waitForTimeout(450);
      st = await state(page);
      assert.equal(st.active, 'tab-settings', '近对角拖误切页：' + st.active);
      assert.ok(st.y > 100, '近对角拖把纵向滚动吃掉：scrollY=' + st.y);
      /* 独立 UP 坐标（report D1）：最后 MOVE 在横位，UP 已回起点附近 */
      await chooseTab(page, 'convert');
      await swipe(cdp, [[300, 398], [285, 398], [260, 398], [230, 398], [200, 398], [160, 398]], { noEnd: true });
      await endSwipeAt(page, cdp, [294, 650]);
      await page.waitForTimeout(450);
      assert.equal((await state(page)).active, 'tab-convert', '独立 UP 坐标仍按旧 MOVE 切页');
    } finally { await ctx.close(); }
  });

  await t.test('UI-B2 R2 停住 950ms 后松手不按旧速度切页', async () => {
    const { ctx, page, cdp } = await openPage(browser, server.base);
    try {
      await chooseTab(page, 'convert');
      await swipe(cdp, [[300, 399], [286, 399], [270, 399], [258, 399]], { delay: 10, hold: 950 });
      await page.waitForTimeout(450);
      assert.equal((await state(page)).active, 'tab-convert', '停住后仍按旧速度切页');
    } finally { await ctx.close(); }
  });

  await t.test('UI-B3 R2 跨输入：触摸后鼠标/Enter 点击不被吞', async () => {
    const { ctx, page, cdp } = await openPage(browser, server.base);
    try {
      const settingsPoint = async () => {
        const box = await page.locator('#tab-settings').boundingBox();
        assert.ok(box, '设置 Tab 不可见');
        return [box.x + box.width / 2, box.y + box.height / 2];
      };
      /* 触摸 → 触摸（原回归） */
      await chooseTab(page, 'convert');
      await swipe(cdp, [[315, 398], [285, 398], [252, 399], [212, 400], [180, 400]]);
      let pt = await settingsPoint();
      await touch(cdp, 'touchStart', [pt]);
      await touch(cdp, 'touchEnd', []);
      await page.waitForTimeout(250);
      let clicks = await page.evaluate(() => window.__uiBehavior.clicks);
      assert.equal((await state(page)).active, 'tab-settings', '横滑后触摸点击未生效');
      assert.ok(clicks.some((c) => c.target === 'tab-settings' && c.prevented === false), '横滑后的触摸点击被 preventDefault：' + JSON.stringify(clicks));
      /* 触摸 → 鼠标（report D3）：独立输入不继承触摸的 click 抑制 */
      await chooseTab(page, 'convert');
      await swipe(cdp, [[315, 398], [285, 398], [252, 399], [212, 400], [180, 400]]);
      pt = await settingsPoint();
      await page.mouse.click(pt[0], pt[1]);
      await page.waitForTimeout(250);
      clicks = await page.evaluate(() => window.__uiBehavior.clicks);
      assert.equal((await state(page)).active, 'tab-settings', '横滑后鼠标点击未生效');
      assert.ok(clicks.some((c) => c.target === 'tab-settings' && c.prevented === false), '横滑后的鼠标点击被 preventDefault：' + JSON.stringify(clicks));
      /* 触摸 → Enter（report D3） */
      await chooseTab(page, 'convert');
      await swipe(cdp, [[315, 398], [285, 398], [252, 399], [212, 400], [180, 400]]);
      await page.locator('#tab-settings').focus();
      await page.keyboard.press('Enter');
      await page.waitForTimeout(250);
      clicks = await page.evaluate(() => window.__uiBehavior.clicks);
      assert.equal((await state(page)).active, 'tab-settings', '横滑后 Enter 激活未生效');
      assert.ok(clicks.some((c) => c.target === 'tab-settings' && c.prevented === false), '横滑后的 Enter click 被 preventDefault：' + JSON.stringify(clicks));
    } finally { await ctx.close(); }
  });

  await t.test('UI-B4 R3 胶囊 5–15% 过冲：点击/短滑/长滑', async () => {
    const { ctx, page, cdp } = await openPage(browser, server.base);
    try {
      await chooseTab(page, 'convert');
      const before = await markerX(page);
      const timeline = await page.evaluate(() => new Promise((resolve) => {
        const marker = document.getElementById('navMarker');
        const frames = [];
        const t0 = performance.now();
        const tick = (t) => {
          frames.push({ t: t - t0, x: marker.getBoundingClientRect().left });
          if (t - t0 < 420) requestAnimationFrame(tick);
          else resolve({ frames, css: getComputedStyle(marker).transitionTimingFunction, duration: getComputedStyle(marker).transitionDuration });
        };
        requestAnimationFrame(tick);
        document.getElementById('tab-files').click();
      }));
      const dest = timeline.frames.at(-1).x;
      const peak = Math.max(...timeline.frames.map((f) => f.x));
      const distance = dest - before;
      const ratio = distance > 5 ? (peak - dest) / distance : 0;
      const m = /cubic-bezier\(([^)]+)\)/.exec(timeline.css);
      const parts = m ? m[1].split(',').map(Number) : [0, 0, 0, 0];
      const peakY = bezierPeak(parts[1], parts[3]);
      assert.ok(peakY - 1 >= 0.05 && peakY - 1 <= 0.15, '曲线峰值不在 5–15%：' + ((peakY - 1) * 100).toFixed(2) + '% ' + timeline.css);
      assert.ok(timeline.duration.includes('0.28s'), '胶囊过渡不是 280ms：' + timeline.duration);
      assert.ok(ratio > 0, '实测零过冲（peak=' + peak + ', dest=' + dest + '）');
      assert.ok(ratio <= 0.15, '实测过冲 >15%：' + (ratio * 100).toFixed(2) + '%');
      /* 长滑 210 CSS px（report D4）：40% 视口宽之后仍要允许越过目标，不能按住即落定 */
      await chooseTab(page, 'convert');
      const start = await markerX(page);
      await page.evaluate(() => {
        const marker = document.getElementById('navMarker');
        window.__markerFrames = [];
        window.__markerStop = false;
        const t0 = performance.now();
        const tick = (t) => {
          window.__markerFrames.push({ t: t - t0, x: marker.getBoundingClientRect().left });
          if (!window.__markerStop) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      await swipe(cdp, [[310, 398], [270, 398], [230, 398], [190, 398], [150, 398], [100, 398]]);
      await page.waitForTimeout(450);
      const long = await page.evaluate(() => {
        window.__markerStop = true;
        return { frames: window.__markerFrames, end: document.getElementById('navMarker').getBoundingClientRect().left };
      });
      const longPeak = Math.max(...long.frames.map((f) => f.x));
      const longDistance = long.end - start;
      const longRatio = longDistance > 5 ? (longPeak - long.end) / longDistance : 0;
      assert.equal((await state(page)).active, 'tab-files', '长滑未切页');
      assert.ok(longPeak > long.end, '长滑按住已落定，零过冲：peak=' + longPeak + ', end=' + long.end);
      assert.ok(longRatio <= 0.15, '长滑过冲 >15%：' + (longRatio * 100).toFixed(2) + '%');
    } finally { await ctx.close(); }
  });

  await t.test('UI-B5 DD-21 90/210 fade-through 可见', async () => {
    const { ctx, page } = await openPage(browser, server.base);
    try {
      await chooseTab(page, 'convert');
      const frames = await page.evaluate(() => new Promise((resolve) => {
        const old = document.getElementById('panel-convert');
        const incoming = document.getElementById('panel-files');
        const arr = [];
        const t0 = performance.now();
        const tick = (t) => {
          arr.push({ t: t - t0, old: +getComputedStyle(old).opacity, incoming: +getComputedStyle(incoming).opacity, oldHidden: old.hidden });
          if (t - t0 < 420) requestAnimationFrame(tick);
          else resolve(arr);
        };
        requestAnimationFrame(tick);
        document.getElementById('tab-files').click();
      }));
      const first = frames[0];
      const last = frames.at(-1);
      assert.ok(first.old > 0.9, 'DD-21 切换当帧旧层已不可见：opacity=' + first.old);
      assert.ok(first.incoming < 0.5, 'DD-21 切换当帧新层已亮起：opacity=' + first.incoming);
      assert.ok(Math.min(...frames.map((f) => f.old)) < 0.2, 'DD-21 旧层没有淡出');
      assert.ok(last.incoming > 0.99, 'DD-21 新层未落定：opacity=' + last.incoming);
      assert.ok(last.oldHidden, 'DD-21 旧层未隐藏');
    } finally { await ctx.close(); }
  });

  await t.test('UI-B6 R4 CTA/查看模式保留涟漪，点击 Tab 不产生涟漪', async () => {
    const { ctx, page } = await openPage(browser, server.base);
    try {
      const cta = await press(page, '#pickBtn', { chooser: true });
      assert.equal(cta.during.count, 1, 'CTA 按下没有涟漪');
      assert.ok(cta.during.durations.every((d) => d >= 200 && d <= 400), 'CTA 涟漪时长不在 200–400ms：' + cta.during.durations);
      assert.equal(cta.after.count, 0, 'CTA 涟漪未清理');
      // 卡 070 R4：dd9818b → 306ffd1 曾重新引入 Tab 涟漪，导致真机矩形残影回归。
      const tab = await press(page, '#tab-files');
      assert.equal(tab.during.count, 0, 'Tab 按下产生了涟漪');
      assert.equal(tab.after.count, 0, 'Tab 点击后存在涟漪');
      assert.equal((await state(page)).active, 'tab-files', '点击 Tab 未切换到文件页');
      await openViewer(page);
      const mode = await press(page, '#mdViewerRaw');
      assert.equal(mode.during.count, 1, '模式按钮按下没有涟漪');
      assert.equal(mode.after.count, 0, '模式按钮涟漪未清理');
      assert.equal(mode.after.overflow, '', '模式按钮涟漪结束后 overflow 未还原');
      assert.equal(mode.after.position, '', '模式按钮涟漪结束后 position 未还原');
    } finally { await ctx.close(); }
  });

  await t.test('UI-B7 R4 连按清理 + 运行中 reduced-motion', async () => {
    const { ctx, page } = await openPage(browser, server.base);
    try {
      const box = await page.locator('#pickBtn').boundingBox();
      assert.ok(box, 'CTA 不可见');
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      const chooser1 = page.waitForEvent('filechooser', { timeout: 1200 }).catch(() => null);
      await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.up();
      await chooser1;
      await page.waitForTimeout(130);
      const chooser2 = page.waitForEvent('filechooser', { timeout: 1200 }).catch(() => null);
      await page.mouse.down(); await page.mouse.up();
      await chooser2;
      await page.waitForTimeout(550);
      const restored = await page.locator('#pickBtn').evaluate((el) => ({ count: el.querySelectorAll('.ripple').length, overflow: el.style.overflow, position: el.style.position }));
      assert.equal(restored.count, 0, '连按后仍有涟漪残留');
      assert.equal(restored.overflow, '', '连按后 overflow 残留：' + restored.overflow);
      assert.equal(restored.position, '', '连按后 position 残留：' + restored.position);
      await page.mouse.move(x, y); await page.mouse.down();
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.waitForTimeout(80);
      const live = await page.locator('#pickBtn').evaluate((el) => ({ count: el.querySelectorAll('.ripple').length, overflow: el.style.overflow, position: el.style.position }));
      await page.mouse.up();
      assert.equal(live.count, 0, '运行中开 reduced-motion 后涟漪未立即收掉');
      assert.equal(live.overflow, '', '运行中降级后 overflow 残留：' + live.overflow);
      assert.equal(live.position, '', '运行中降级后 position 残留：' + live.position);
    } finally { await ctx.close(); }
  });

  await t.test('UI-B8 R5 100 条结果 + 两批独立', async () => {
    const { ctx, page } = await openPage(browser, server.base);
    try {
      // 真实时钟：间隔 450ms 的第二批须独立起钟并全量入场。
      await uploadResults(page, 1, 'ui-b8-b1');
      await page.waitForTimeout(450);
      await monitorResultBatch(page);
      await uploadResults(page, 4, 'ui-b8-b2');
      await page.waitForTimeout(600);
      const second = await readResultBatch(page);
      assertResultBatch(second, { label: '第二批(4行)', expectedInserted: 4, requireAllAnimated: true });

      // 真实时钟预算充足正例：20 行已触达 150ms 错峰封顶，须全量成对入场。
      await monitorResultBatch(page);
      await uploadResults(page, 20, 'ui-b8-full');
      await page.waitForTimeout(700);
      const sufficient = await readResultBatch(page);
      assertResultBatch(sufficient, { label: '预算充足正例(20行)', expectedInserted: 20, requireAllAnimated: true });

      // 真实时钟 100 行批：仅剩余预算不足 60ms 的尾部行可跳过，其余逐行成对且非全跳过。
      await monitorResultBatch(page);
      await uploadResults(page, 100, 'ui-b8-100');
      await page.waitForTimeout(900);
      const hundred = await readResultBatch(page);
      assertResultBatch(hundred, { label: '真实100行批', expectedInserted: 100, requireAllAnimated: false });
      const firstNaturalSkipped = hundred.rows.find((r) => !r.hasRowEnter);
      if (firstNaturalSkipped) await assertRowClickable(page, firstNaturalSkipped.domIndex, '真实100行批');

      // 刷新空列表后用局部受控读钟验证 60ms 播放下界与尾部预算不足跳过。
      await page.reload();
      await page.waitForFunction(() => !!window.__doc2md);

      await monitorResultBatch(page, { elapsedPlan: [320, 320.1] });
      await uploadResults(page, 2, 'ui-b8-edge');
      await page.waitForTimeout(380);
      const boundary = await readResultBatch(page);
      assertResultBatch(boundary, { label: '60ms边界批', expectedInserted: 2, expectedAnimated: 1 });
      assert.equal(boundary.rows[0].expectedRemaining, 60, '60ms 边界行剩余预算应恰为 60ms');
      assert.equal(boundary.rows[0].hasRowEnter, true, '剩余恰为 60ms 的行必须播放');
      assert.equal(boundary.rows[0].durationMs, 60, '剩余恰为 60ms 的行 duration 必须为 60ms');
      assert.equal(boundary.rows[1].expectedRemaining, 59.9, '59.9ms 边界行剩余预算应为 59.9ms');
      assert.equal(boundary.rows[1].hasRowEnter, false, '剩余低于 60ms 的行必须跳过');
      await assertRowClickable(page, boundary.rows[1].domIndex, '59.9ms边界跳过行');

      await monitorResultBatch(page, { elapsedPlan: [0, 20, 40, 60, 80, 100, 321, 330, 340, 350] });
      await uploadResults(page, 10, 'ui-b8-tail');
      await page.waitForTimeout(600);
      const tail = await readResultBatch(page);
      assertResultBatch(tail, { label: '尾部不足批(10行)', expectedInserted: 10, expectedAnimated: 6, requireStagger: true });
      assert.deepEqual(
        tail.rows.map((r) => r.hasRowEnter),
        [true, true, true, true, true, true, false, false, false, false],
        '尾部预算不足批的动画/跳过分布不符预期'
      );
      await assertRowClickable(page, tail.rows[6].domIndex, '尾部跳过首行');
      await assertRowClickable(page, tail.rows[9].domIndex, '尾部跳过末行');

      // reduced-motion 下结果行须在读钟前直接跳过，不得短暂添加 .row-enter 或触发事件。
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await monitorResultBatch(page);
      await uploadResults(page, 4, 'ui-b8-rm');
      await page.waitForTimeout(300);
      const reduced = await readResultBatch(page);
      assert.equal(reduced.inserted, 4, 'reduced-motion 结果行插入数不是 4：' + reduced.inserted);
      assert.equal(reduced.animated, 0, 'reduced-motion 结果行不得添加 .row-enter：' + reduced.animated);
      assert.equal(reduced.starts, 0, 'reduced-motion 结果行不得触发 animationstart：' + reduced.starts);
      assert.equal(reduced.ends, 0, 'reduced-motion 结果行不得触发 animationend：' + reduced.ends);
      assert.equal(reduced.rowMarkCalls, 0, 'reduced-motion 应在读钟前直接跳过：' + reduced.rowMarkCalls);
      for (const row of reduced.rows) {
        assert.ok(row.connected && row.visible && row.hasText && row.interactive, 'reduced-motion 结果行须可见可读可操作');
        assert.equal(row.opacity, 1, 'reduced-motion 结果行 opacity 须为 1：' + row.opacity);
      }
    } finally { await ctx.close(); }
  });

  await t.test('UI-B9 R5 文件行首次入场', async () => {
    const { ctx, page } = await openPage(browser, server.base);
    try {
      await page.evaluate(async () => {
        const h = window.__doc2md.history;
        h.__reset();
        h.__setBackend('memory', { json: '' });
        await h.load();
        for (let i = 0; i < 4; i++) await h.append({ name: 'ui-gate-' + i + '.md', uri: 'content://ui-gate/' + i, bytes: 10, createdAt: Date.now() - i * 1000 });
        await h.refresh();
      });
      await monitorRows(page, '#filesList', '.file-row');
      await chooseTab(page, 'files');
      await page.waitForFunction(() => document.querySelectorAll('#filesList .file-row').length === 4);
      await page.waitForTimeout(600);
      const rows = await readRows(page);
      assert.equal(rows.inserted, 4, '文件行插入数不是 4：' + rows.inserted);
      assert.equal(rows.starts, 4, '文件首次进入没有 4 行入场：' + rows.starts);
      assert.ok(rows.firstStartToLastEndMs !== null && rows.firstStartToLastEndMs <= 400, '文件行整批超 400ms：' + rows.firstStartToLastEndMs);
    } finally { await ctx.close(); }
  });

  await t.test('UI-B10 R6 触控 ≥44 / 无横向溢出 / 字号 ≥11', async () => {
    const { ctx, page } = await openPage(browser, server.base);
    try {
      for (const theme of ['dark', 'light']) {
        await setTheme(page, theme);
        for (const width of [360, 390, 430]) {
          await page.setViewportSize({ width, height: 844 });
          for (const tab of ['settings', 'files']) {
            await chooseTab(page, tab);
            const d = await dimensions(page);
            assert.deepEqual(d.small, [], theme + '/' + width + '/' + tab + ' 触控 <44：' + JSON.stringify(d.small));
            assert.ok(d.scroll <= d.client && d.bodyScroll <= d.client, theme + '/' + width + '/' + tab + ' 横向溢出');
            assert.ok(d.minTextPx >= 11, theme + '/' + width + '/' + tab + ' 字号 <11：' + d.minTextPx);
          }
          await chooseTab(page, 'files');
          await page.locator('#filesSearchBtn').click();
          await page.locator('#searchPage').waitFor({ state: 'visible' });
          const s = await dimensions(page);
          assert.deepEqual(s.small, [], theme + '/' + width + '/search 触控 <44：' + JSON.stringify(s.small));
          await page.locator('#searchPageBack').click();
        }
      }
    } finally { await ctx.close(); }
  });

  await t.test('UI-B11 R1 状态栏桥桩双向', async () => {
    const { ctx, page } = await openPage(browser, server.base);
    try {
      await setTheme(page, 'light');
      await setTheme(page, 'dark');
      await setTheme(page, 'light');
      const bars = await page.evaluate(() => window.__uiBehavior.bars);
      const light = bars.filter((b) => b.theme === 'light').map((b) => b.style);
      const dark = bars.filter((b) => b.theme === 'dark').map((b) => b.style);
      assert.ok(light.length > 0 && light.every((s) => s === 'LIGHT'), '浅色主题未发 LIGHT：' + JSON.stringify(light));
      assert.ok(dark.length > 0 && dark.every((s) => s === 'DARK'), '深色主题未发 DARK：' + JSON.stringify(dark));
    } finally { await ctx.close(); }
  });

  await t.test('UI-B12 R6 reduced-motion 下 R3/R4/R5 瞬时', async () => {
    const { ctx, page } = await openPage(browser, server.base, { reducedMotion: 'reduce' });
    try {
      const marker = await page.locator('#navMarker').evaluate((el) => getComputedStyle(el).transitionDuration);
      assert.equal(marker, '1e-05s', 'reduced-motion 胶囊仍有过渡：' + marker);
      const cta = await press(page, '#pickBtn', { chooser: true });
      assert.equal(cta.during.count, 0, 'reduced-motion 仍有涟漪');
      await page.evaluate(() => { window.__rowAudit = { inserted: 0, starts: 0, ends: 0, delays: [] }; });
      await monitorRows(page, '#results', '.result-row');
      await uploadResults(page, 10);
      await page.waitForTimeout(300);
      const resultEnter = await page.evaluate(() => document.querySelectorAll('#results .result-row.row-enter').length);
      assert.equal(resultEnter, 0, 'reduced-motion 结果行仍有入场类');
      await page.evaluate(async () => {
        const h = window.__doc2md.history;
        h.__reset(); h.__setBackend('memory', { json: '' }); await h.load();
        for (let i = 0; i < 10; i++) await h.append({ name: 'ui-gate-' + i + '.md', uri: 'content://ui-gate/' + i, bytes: 10, createdAt: Date.now() - i });
        await h.refresh();
      });
      await monitorRows(page, '#filesList', '.file-row');
      await chooseTab(page, 'files');
      await page.waitForFunction(() => document.querySelectorAll('#filesList .file-row').length === 10);
      const fileEnter = await page.evaluate(() => document.querySelectorAll('#filesList .file-row.row-enter').length);
      assert.equal(fileEnter, 0, 'reduced-motion 文件行仍有入场类');
    } finally { await ctx.close(); }
  });

  await t.test('UI-B13 R2 搜索框选择 + 预览层手势范围', async () => {
    const { ctx, page, cdp } = await openPage(browser, server.base);
    try {
      await chooseTab(page, 'files');
      await page.locator('#filesSearchBtn').click();
      await page.locator('#searchPage').waitFor({ state: 'visible' });
      await page.locator('#searchPageInput').fill('alpha bravo charlie delta echo foxtrot');
      await page.locator('#searchPageInput').evaluate((el) => el.setSelectionRange(6, 19));
      const box = await page.locator('#searchPageInput').boundingBox();
      assert.ok(box, '搜索框不可见');
      const y = box.y + box.height / 2;
      await swipe(cdp, [[box.x + 130, y], [box.x + 100, y], [box.x + 70, y], [box.x + 40, y], [box.x + 8, y]]);
      await page.waitForTimeout(200);
      const sel = await page.locator('#searchPageInput').evaluate((el) => ({ start: el.selectionStart, end: el.selectionEnd }));
      assert.deepEqual(sel, { start: 6, end: 19 }, '搜索框选择被劫持：' + JSON.stringify(sel));
      await page.locator('#searchPageBack').click();
      await chooseTab(page, 'convert');
      await openViewer(page);
      await swipe(cdp, [[190, 654], [190, 605], [190, 551], [190, 487], [190, 350]]);
      await page.waitForTimeout(300);
      const v = await state(page);
      assert.ok(v.viewerY > 100, '预览层内纵滑不可滚：' + v.viewerY);
      await swipe(cdp, [[315, 398], [285, 398], [252, 399], [212, 400], [180, 400]]);
      await page.waitForTimeout(400);
      assert.equal((await state(page)).active, 'tab-convert', '预览层内横滑切了页');
    } finally { await ctx.close(); }
  });
});
