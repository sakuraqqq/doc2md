import { setText } from './language.js';
import { DOWNLOAD_DIR_PATH, isAndroidRuntime, nativePluginObject, saveErrorMessage } from './native.js';
import { nativeNotice } from './notice.js';

function renderDirectory(result, value, hint, reset) {
  value.textContent = result.custom ? result.location : DOWNLOAD_DIR_PATH;
  reset.hidden = !result.custom;
  hint.hidden = !result.unavailable && !result.releasePending;
  if (result.unavailable) setText(hint, '目录不可用，请重新选择或恢复默认目录');
  else if (result.releasePending) setText(hint, '旧目录授权尚未释放，将重试');
}

function directoryPlugin() {
  const plugin = nativePluginObject();
  return isAndroidRuntime() && typeof plugin?.getSaveDirectory === 'function' ? plugin : null;
}

export function initSaveDirectory() {
  const value = document.getElementById('saveLocationVal');
  const hint = document.getElementById('saveLocationHint');
  const pick = document.getElementById('pickSaveDirectory');
  const reset = document.getElementById('resetSaveDirectory');
  const plugin = directoryPlugin();
  if (!plugin) {
    value.textContent = DOWNLOAD_DIR_PATH;
    return;
  }

  let generation = 0;
  let changing = false;
  async function refresh() {
    if (changing) return;
    const id = ++generation;
    try {
      const result = await plugin.getSaveDirectory();
      if (id === generation) renderDirectory(result, value, hint, reset);
    } catch {
      if (id !== generation) return;
      value.textContent = '';
      hint.hidden = reset.hidden = false;
      setText(hint, '无法读取保存位置，请重试');
    }
  }
  async function change(method) {
    if (changing) return;
    generation++;
    changing = pick.disabled = reset.disabled = true;
    try {
      const result = await plugin[method]();
      if (result.cancelled) nativeNotice('已取消选择，保存位置未变');
      else renderDirectory(result, value, hint, reset);
    } catch (error) {
      nativeNotice(saveErrorMessage(error), true);
    } finally {
      changing = pick.disabled = reset.disabled = false;
      await refresh();
    }
  }
  pick.parentElement.hidden = pick.hidden = hint.hidden = false;
  setText(hint, '正在读取保存位置…');
  pick.addEventListener('click', () => change('pickSaveDirectory'));
  reset.addEventListener('click', () => change('resetSaveDirectory'));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  refresh();
}
