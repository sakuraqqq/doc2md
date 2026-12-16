import { prefersReducedMotion } from './fmt.js';

const RIPPLE_DURATION = 320;
const rippleHosts = new WeakMap();
const rippleFinishers = new Set();
/** 同一宿主并发多条涟漪：引用计数，最后一条结束才还原内联样式。 */
function beginRippleHost(target) {
  const held = rippleHosts.get(target);
  if (held) { held.count += 1; return; }
  rippleHosts.set(target, { count: 1, position: target.style.position, overflow: target.style.overflow });
  if (getComputedStyle(target).position === 'static') target.style.position = 'relative';
  target.style.overflow = 'hidden';
}
function endRippleHost(target) {
  const held = rippleHosts.get(target);
  if (!held) return;
  held.count -= 1;
  if (held.count > 0) return;
  target.style.position = held.position;
  target.style.overflow = held.overflow;
  rippleHosts.delete(target);
}
function spawnRipple(target, e) {
  const rect = target.getBoundingClientRect();
  if (!rect.width || !rect.height || typeof target.appendChild !== 'function') return;
  const size = Math.max(rect.width, rect.height) * 2;
  const span = document.createElement('span');
  span.className = 'ripple';
  span.style.width = size + 'px';
  span.style.height = size + 'px';
  span.style.left = (e.clientX - rect.left - size / 2) + 'px';
  span.style.top = (e.clientY - rect.top - size / 2) + 'px';
  beginRippleHost(target);
  target.appendChild(span);
  let cleaned = false;
  const done = () => {
    if (cleaned) return;
    cleaned = true;
    rippleFinishers.delete(done);
    span.classList.remove('ripple');
    span.hidden = true;
    span.remove();
    endRippleHost(target);
  };
  rippleFinishers.add(done);
  if (typeof span.animate !== 'function') { done(); return; }
  // 缩放逐渐减速，透明度稍后才开始衰减，短按时也能看清反馈。
  const scale = span.animate([{ transform: 'scale(0)' }, { transform: 'scale(1)' }], { duration: RIPPLE_DURATION, easing: 'cubic-bezier(.2, .7, .2, 1)' });
  const fade = span.animate([{ opacity: 0.3 }, { opacity: 0.3, offset: 0.35 }, { opacity: 0 }], { duration: RIPPLE_DURATION, easing: 'linear' });
  scale.onfinish = done;
  fade.onfinish = done;
  scale.oncancel = done;
  fade.oncancel = done;
  // 宿主移除或动画被替换时也要还原内联样式。
  setTimeout(done, RIPPLE_DURATION + 200);
}
function finishRipplesNow() {
  for (const done of [...rippleFinishers]) done();
}
function onRipplePointerDown(e) {
  if (prefersReducedMotion()) return;
  const target = e.target && e.target.closest
    ? e.target.closest('.btn, .pick-btn, .iconbtn, .file-row, [data-ripple]')
    : null;
  if (!target || target.disabled) return;
  spawnRipple(target, e);
}
/* 运行中打开「减弱动态效果」：已开始的涟漪也要立即收掉，不能等它自己结束 */
function watchRippleReducedMotion() {
  if (typeof window === 'undefined' || !window.matchMedia) return;
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  const onChange = () => { if (mq.matches) finishRipplesNow(); };
  if (typeof mq.addEventListener === 'function') { mq.addEventListener('change', onChange); return; }
  if (typeof mq.addListener === 'function') mq.addListener(onChange);
}
export function initRipple() {
  if (typeof document === 'undefined') return;
  document.addEventListener('pointerdown', onRipplePointerDown, { passive: true });
  watchRippleReducedMotion();
}
