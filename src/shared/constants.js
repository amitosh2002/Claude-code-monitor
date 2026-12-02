'use strict';

const WIDGET_MODES = {
  BUBBLE: 'bubble',
  PILL: 'pill',
  COMPACT: 'compact',
  EXPANDED: 'expanded'
};

const WIDGET_BOUNDS_DEFAULTS = {
  bubble: { width: 64, height: 64 },
  pill: { width: 300, height: 48 },
  compact: { width: 420, height: 176 },
  expanded: { width: 1120, height: 740 }
};

const SESSION_STATES = {
  STARTING: 'Starting',
  WORKING: 'Working',
  RUNNING_COMMAND: 'Running command',
  WAITING_FOR_PERMISSION: 'Waiting for permission',
  WAITING_FOR_INPUT: 'Waiting for input',
  COMPLETED: 'Completed',
  ENDED: 'Ended',
  UNKNOWN: 'Unknown'
};

const TEST_STATUSES = {
  RUNNING: 'running',
  PASSED: 'passed',
  FAILED: 'failed',
  SKIPPED: 'skipped',
  CANCELLED: 'cancelled',
  INTERRUPTED: 'interrupted',
  // Process exited but no report/live data told us the outcome.
  FINISHED: 'finished',
  UNKNOWN: 'unknown'
};

const DEFAULT_SETTINGS = {
  widgetMode: WIDGET_MODES.COMPACT,
  alwaysOnTop: true,
  launchOnStartup: false,
  minimizeToTray: true,
  hookIntegrationEnabled: false,
  httpHealthChecksEnabled: true,
  monitoredFolders: [],
  excludedFolders: [],
  monitoredPorts: [],
  retentionDays: 14,
  trayNoticeShown: false,
  bounds: {
    bubble: null,
    pill: null,
    compact: null,
    expanded: null
  }
};

const IPC_CHANNELS = {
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

module.exports = {
  WIDGET_MODES,
  WIDGET_BOUNDS_DEFAULTS,
  SESSION_STATES,
  TEST_STATUSES,
  DEFAULT_SETTINGS,
  IPC_CHANNELS
};
