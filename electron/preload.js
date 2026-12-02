'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// Keep channel names inline because sandboxed preload scripts cannot require local files.
// Must match IPC_CHANNELS in src/shared/constants.js.
const CHANNELS = {
  GET_SNAPSHOT: 'monitor:get-snapshot',
  STATE_UPDATED: 'monitor:state-updated',
  GET_SETTINGS: 'monitor:get-settings',
  UPDATE_SETTINGS: 'monitor:update-settings',
  SET_WIDGET_MODE: 'monitor:set-widget-mode',
  TOGGLE_ALWAYS_ON_TOP: 'monitor:toggle-always-on-top',
  MINIMIZE_TO_TRAY: 'monitor:minimize-to-tray',
  WINDOW_TOGGLE_MAXIMIZE: 'monitor:window-toggle-maximize',
  RESIZE_COMPACT_HEIGHT: 'monitor:resize-compact-height',
  ACTION_OPEN_URL: 'monitor:action-open-url',
  ACTION_OPEN_PATH: 'monitor:action-open-path',
  ACTION_OPEN_VSCODE: 'monitor:action-open-vscode',
  ACTION_OPEN_TERMINAL: 'monitor:action-open-terminal',
  ACTION_COPY_TEXT: 'monitor:action-copy-text',
  HOOKS_INSTALL: 'monitor:hooks-install',
  HOOKS_UNINSTALL: 'monitor:hooks-uninstall',
  HOOKS_STATUS: 'monitor:hooks-status',
  PROJECTS_RESCAN: 'monitor:projects-rescan',
  PROJECTS_ADD_FOLDER: 'monitor:projects-add-folder',
  PROJECTS_REMOVE_FOLDER: 'monitor:projects-remove-folder',
  PICK_FOLDER: 'monitor:pick-folder',
  LIVE_PROGRESS_STATUS: 'monitor:live-progress-status',
  LIVE_PROGRESS_ENABLE: 'monitor:live-progress-enable',
  LIVE_PROGRESS_DISABLE: 'monitor:live-progress-disable',
  TESTS_CLEAR_HISTORY: 'monitor:tests-clear-history',
  TESTS_STOP_RUN: 'monitor:tests-stop-run',
  DIAGNOSTICS_EXPORT: 'monitor:diagnostics-export'
};

contextBridge.exposeInMainWorld('monitorApi', {
  getSnapshot: () => ipcRenderer.invoke(CHANNELS.GET_SNAPSHOT),
  onStateUpdated: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(CHANNELS.STATE_UPDATED, listener);
    return () => ipcRenderer.removeListener(CHANNELS.STATE_UPDATED, listener);
  },
  onModeChanged: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, mode) => callback(mode);
    ipcRenderer.on('monitor:mode-changed', listener);
    return () => ipcRenderer.removeListener('monitor:mode-changed', listener);
  },
  getSettings: () => ipcRenderer.invoke(CHANNELS.GET_SETTINGS),
  updateSettings: (partial) => ipcRenderer.invoke(CHANNELS.UPDATE_SETTINGS, partial),
  setWidgetMode: (mode) => ipcRenderer.invoke(CHANNELS.SET_WIDGET_MODE, mode),
  toggleAlwaysOnTop: (flag) => ipcRenderer.invoke(CHANNELS.TOGGLE_ALWAYS_ON_TOP, flag),
  minimizeToTray: () => ipcRenderer.invoke(CHANNELS.MINIMIZE_TO_TRAY),
  toggleMaximize: () => ipcRenderer.invoke(CHANNELS.WINDOW_TOGGLE_MAXIMIZE),
  resizeCompactHeight: (height) => ipcRenderer.invoke(CHANNELS.RESIZE_COMPACT_HEIGHT, height),
  openUrl: (url) => ipcRenderer.invoke(CHANNELS.ACTION_OPEN_URL, url),
  openPath: (targetPath) => ipcRenderer.invoke(CHANNELS.ACTION_OPEN_PATH, targetPath),
  openInVsCode: (projectPath) => ipcRenderer.invoke(CHANNELS.ACTION_OPEN_VSCODE, projectPath),
  openTerminal: (projectPath) => ipcRenderer.invoke(CHANNELS.ACTION_OPEN_TERMINAL, projectPath),
  copyText: (text) => ipcRenderer.invoke(CHANNELS.ACTION_COPY_TEXT, text),
  getHooksStatus: () => ipcRenderer.invoke(CHANNELS.HOOKS_STATUS),
  installHooks: () => ipcRenderer.invoke(CHANNELS.HOOKS_INSTALL),
  uninstallHooks: () => ipcRenderer.invoke(CHANNELS.HOOKS_UNINSTALL),
  rescanProjects: () => ipcRenderer.invoke(CHANNELS.PROJECTS_RESCAN),
  addProjectFolder: (folderPath) => ipcRenderer.invoke(CHANNELS.PROJECTS_ADD_FOLDER, folderPath),
  removeProjectFolder: (folderPath) => ipcRenderer.invoke(CHANNELS.PROJECTS_REMOVE_FOLDER, folderPath),
  pickFolder: () => ipcRenderer.invoke(CHANNELS.PICK_FOLDER),
  getLiveProgressStatus: () => ipcRenderer.invoke(CHANNELS.LIVE_PROGRESS_STATUS),
  enableLiveProgress: () => ipcRenderer.invoke(CHANNELS.LIVE_PROGRESS_ENABLE),
  disableLiveProgress: () => ipcRenderer.invoke(CHANNELS.LIVE_PROGRESS_DISABLE),
  clearTestHistory: () => ipcRenderer.invoke(CHANNELS.TESTS_CLEAR_HISTORY),
  stopTestRun: (runId) => ipcRenderer.invoke(CHANNELS.TESTS_STOP_RUN, runId),
  exportDiagnostics: () => ipcRenderer.invoke(CHANNELS.DIAGNOSTICS_EXPORT)
});
