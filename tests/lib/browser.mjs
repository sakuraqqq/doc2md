import { after } from 'node:test';
import { existsSync } from 'node:fs';

// 测试文件默认分进程运行。缓存启动中的 Promise，避免并发会话重复启动或反复探测失败的环境。
let shared;
let sessions = 0;
let closed = 0;
let createdContexts = 0;
let closedContexts = 0;

async function startBrowser(chromium) {
  const candidates = [
    {},
    { channel: 'msedge' },
    { channel: 'chrome' },
    ...[
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/usr/bin/google-chrome',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
    ].filter(existsSync).map((executablePath) => ({ executablePath })),
  ];
  const args = ['--disable-gpu', '--disable-dev-shm-usage', '--disable-extensions', '--mute-audio'];
  const errors = [];
  for (const options of candidates) {
    try {
      const browser = await chromium.launch({ ...options, args });
      console.log('[browser] launch pid=%d target=%s', process.pid, options.channel || (options.executablePath ? 'system' : 'chromium'));
      return browser;
    } catch (error) {
      errors.push(error);
    }
  }
  throw new AggregateError(errors, '无可用浏览器，Playwright Chromium、系统通道和常见路径均启动失败');
}

// 同一组的子测试可能有意共用页面。只回收本会话创建的上下文，避免关闭其他组的页面。
export async function launchBrowser(chromium) {
  const browser = await (shared ??= startBrowser(chromium));
  sessions++;
  const contexts = new Set();
  function track(context) {
    contexts.add(context);
    createdContexts++;
    context.once('close', () => {
      contexts.delete(context);
      closedContexts++;
    });
    return context;
  }
  // 中文文案契约固定系统语言，语言协商用例可显式覆盖。
  return {
    async newContext(options) {
      return track(await browser.newContext({ locale: 'zh-CN', ...options }));
    },
    async newPage(options) {
      // 保留 Playwright 的隐式上下文，原先主动关闭页面的用例仍会同时释放上下文。
      const page = await browser.newPage({ locale: 'zh-CN', ...options });
      track(page.context());
      return page;
    },
    async close() {
      await Promise.all([...contexts].map((context) => context.close()));
      closed++;
    },
  };
}

// exit 事件不能等待异步清理。文件级 after 在用例失败时也运行，先释放遗留上下文再关进程。
// 中断信号沿用 Playwright 默认的进程清理，避免重复注册信号处理器。
async function shutdown() {
  if (!shared) return;
  const browser = await shared;
  const remaining = browser.contexts();
  try {
    await Promise.all(remaining.map((context) => context.close()));
  } finally {
    await browser.close();
    console.log('[browser] close pid=%d sessions=%d/%d contexts=%d/%d remaining=%d',
      process.pid, closed, sessions, closedContexts, createdContexts, remaining.length);
  }
}

after(shutdown);
