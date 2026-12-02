'use strict';

const path = require('path');
const { app, Notification } = require('electron');
const { initializeDatabase, cleanupOldRecords } = require('../src/database/database');
const { createSettingsRepository } = require('../src/database/repositories/settingsRepository');
const { createProjectsRepository } = require('../src/database/repositories/projectsRepository');
const { createSessionsRepository } = require('../src/database/repositories/sessionsRepository');
const { createTestRunsRepository } = require('../src/database/repositories/testRunsRepository');
const { createPortObservationsRepository } = require('../src/database/repositories/portObservationsRepository');
const { createWidgetWindow } = require('./windows/widgetWindow');
const { createTrayManager } = require('./tray/trayManager');
const { registerIpcHandlers } = require('./ipc/ipcHandlers');
const { createMonitorEngine } = require('../src/monitor/engine/monitorEngine');
const { createHooksManager } = require('../src/monitor/claude/hooksManager');
const { createLiveReporterManager } = require('../src/monitor/tests/liveReporterManager');
const { IPC_CHANNELS } = require('../src/shared/constants');

const APP_ID = 'com.claudecodemonitor.app';

let isQuitting = false;
let widgetController = null;
let engineInstance = null;
let db = null;
let trayNoticeShownThisRun = false;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

app.setAppUserModelId(APP_ID);

app.on('second-instance', () => {
  if (widgetController && !widgetController.win.isDestroyed()) {
    if (!widgetController.win.isVisible()) widgetController.win.show();
    widgetController.win.focus();
  }
});

function unpackedPath(...segments) {
  // asarUnpack'ed files must be referenced through app.asar.unpacked when packaged.
  return app.isPackaged
    ? path.join(process.resourcesPath, 'app.asar.unpacked', ...segments)
    : path.join(__dirname, '..', ...segments);
}

function showBackgroundNotice(iconPath) {
  if (trayNoticeShownThisRun || !Notification.isSupported()) return;
  trayNoticeShownThisRun = true;
  try {
    new Notification({
      title: 'Claude Code Monitor',
      body: 'Monitoring is active in the background. Click the tray icon to reopen.',
      icon: iconPath,
      silent: true
    }).show();
  } catch {
    // Notifications are optional
  }
}

app.whenReady().then(async () => {
  if (!gotLock) return;
  const dbPath = path.join(app.getPath('userData'), 'claude-code-monitor.db');
  db = await initializeDatabase(dbPath);

  const settingsRepo = createSettingsRepository(db);
  const projectsRepo = createProjectsRepository(db);
  const sessionsRepo = createSessionsRepository(db);
  const testRunsRepo = createTestRunsRepository(db);
  const portsRepo = createPortObservationsRepository(db);

  const settings = settingsRepo.getAll();
  cleanupOldRecords(db, settings.retentionDays);

  const iconPath = path.join(__dirname, '..', 'assets', 'icon.png');
  const devUrl = process.env.VITE_DEV_SERVER_URL || null;

  widgetController = createWidgetWindow({
    settingsRepo,
    iconPath,
    devUrl,
    onHiddenToTray: () => showBackgroundNotice(iconPath)
  });

  const engine = createMonitorEngine({
    settingsRepo,
    projectsRepo,
    sessionsRepo,
    testRunsRepo,
    portsRepo
  });
  engineInstance = engine;

  const hooksManager = createHooksManager({
    relayScriptPath: unpackedPath('scripts', 'hook-relay.js'),
    execPath: process.execPath
  });

  const liveReporterManager = createLiveReporterManager({ sourceDir: unpackedPath('reporters') });
  // Keep the per-user reporter copies current so configured paths always work.
  liveReporterManager.ensureInstalled();

  const trayManager = createTrayManager({
    iconPath,
    widgetController,
    onQuit: () => {
      isQuitting = true;
      app.quit();
    }
  });

  widgetController.win.on('close', (event) => {
    const currentSettings = settingsRepo.getAll();
    if (!isQuitting && currentSettings.minimizeToTray) {
      event.preventDefault();
      widgetController.hideToTray();
    }
  });

  engine.subscribe((snapshot) => {
    if (widgetController && !widgetController.win.isDestroyed()) {
      widgetController.win.webContents.send(IPC_CHANNELS.STATE_UPDATED, snapshot);
    }
    trayManager.refreshMenu(snapshot.summary);
  });

  registerIpcHandlers({
    widgetController,
    settingsRepo,
    engine,
    trayManager,
    hooksManager,
    liveReporterManager
  });

  engine.start().catch(() => {});
});

app.on('before-quit', () => {
  isQuitting = true;
  if (engineInstance) engineInstance.stop();
  if (widgetController) widgetController.persistCurrentBounds();
  if (db) {
    try {
      db.close();
    } catch {
      // Ignore close errors on shutdown
    }
  }
});

app.on('window-all-closed', () => {
  // Keep running in tray on Windows unless explicitly quit
  if (isQuitting) {
    app.quit();
  }
});
