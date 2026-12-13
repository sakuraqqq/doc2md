// 独立于 UI 和转换器，保证提示槽在 UI 注册前完成初始化，避免循环导入覆盖注册结果。
export let preflightHook = null;

/** 注册解析前提示钩子，传入非函数即取消。 */
export function setPreflightHook(fn) {
  preflightHook = typeof fn === 'function' ? fn : null;
}
