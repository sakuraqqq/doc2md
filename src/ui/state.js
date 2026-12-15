/* UI 模块共享状态。这里不导入各模块，避免循环依赖。 */
export const state = {
  openRowMenu: null,
  activeTabName: 'convert',
  recordSkipNote: '',
  searchRecordButton: null,
  recordHistory: null,
  saveSummary: null,
  refreshFilesPanel: null,
  closeRowMenu: null,
  paintSearchButton: null,
  closeSearchPage: null,
  filesEls: null,
  showingResultSearch: null,
  paintSearchSummary: null,
  paintSessionResult: null,
  shareMimeOf: null,
  activateTab: null,
};
