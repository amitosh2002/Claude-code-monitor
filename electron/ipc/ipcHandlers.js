'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { ipcMain, shell, clipboard, app, dialog } = require('electron');
const { IPC_CHANNELS, WIDGET_MODES } = require('../../src/shared/constants');

function isAllowedLocalUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    return (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '::1' ||
      parsed.hostname === '[::1]'
    );
  } catch {
    return false;
  }
}

function isExistingDirectoryOrFile(targetPath) {
  if (typeof targetPath !== 'string' || !targetPath.trim()) return false;
  const resolved = path.resolve(targetPath);
  return fs.existsSync(resolved);
}

function isStringArray(v) {
  return Array.isArray(v) && v.every((x) => typeof x === 'string' && x.length < 1024);
}

const SETTING_VALIDATORS = {
  alwaysOnTop: (v) => typeof v === 'boolean',
  launchOnStartup: (v) => typeof v === 'boolean',
  minimizeToTray: (v) => typeof v === 'boolean',
  httpHealthChecksEnabled: (v) => typeof v === 'boolean',
  monitoredFolders: isStringArray,
  excludedFolders: isStringArray,
  monitoredPorts: (v) => Array.isArray(v) && v.every((p) => Number.isInteger(p) && p > 0 && p < 65536),
  retentionDays: (v) => Number.isInteger(v) && v >= 1 && v <= 365
};

function findVsCodeExecutable() {
  const candidates = [
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs', 'Microsoft VS Code', 'Code.exe'),
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Microsoft VS Code', 'Code.exe'),
    process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'Microsoft VS Code', 'Code.exe')
  ].filter(Boolean);
  return candidates.find((c) => fs.existsSync(c)) || null;
}

function spawnDetached(command, args, options = {}) {
  return new Promise((resolve) => {
    try {
      const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: false, ...options });
      child.once('error', (err) => resolve({ ok: false, error: err.message }));
      child.once('spawn', () => {
        child.unref();
        resolve({ ok: true });
      });
    } catch (err) {
      resolve({ ok: false, error: err.message });
    }
  });
}

function registerIpcHandlers({
  widgetController,
  settingsRepo,
  engine,
  trayManager,
  hooksManager,
  liveReporterManager,
  diagnosticsProvider
}) {
  ipcMain.handle(IPC_CHANNELS.GET_SNAPSHOT, () => engine.getSnapshot());

  ipcMain.handle(IPC_CHANNELS.GET_SETTINGS, () => settingsRepo.getAll());

  ipcMain.handle(IPC_CHANNELS.UPDATE_SETTINGS, (_event, partial) => {
    if (!partial || typeof partial !== 'object') {
      throw new Error('Invalid settings payload');
    }
    const sanitized = {};
    for (const [k, v] of Object.entries(partial)) {
      const validate = SETTING_VALIDATORS[k];
      if (validate && validate(v)) sanitized[k] = v;
    }

    const updated = settingsRepo.updateMany(sanitized);

    if ('alwaysOnTop' in sanitized) {
      widgetController.setAlwaysOnTop(Boolean(sanitized.alwaysOnTop));
    }
    if ('launchOnStartup' in sanitized) {
      try {
        app.setLoginItemSettings({ openAtLogin: Boolean(sanitized.launchOnStartup) });
      } catch {
        // not available in some dev setups
      }
    }
    if (engine && typeof engine.onSettingsChanged === 'function') {
      engine.onSettingsChanged(updated);
    }
    return settingsRepo.getAll();
  });

  ipcMain.handle(IPC_CHANNELS.SET_WIDGET_MODE, (_event, mode) => {
    if (!Object.values(WIDGET_MODES).includes(mode)) {
      throw new Error('Invalid widget mode');
    }
    const next = widgetController.setMode(mode);
    trayManager.refreshMenu(engine.getSnapshot().summary);
    return { mode: next, snapshot: engine.getSnapshot() };
  });

  ipcMain.handle(IPC_CHANNELS.TOGGLE_ALWAYS_ON_TOP, (_event, flag) => {
    const enabled = widgetController.setAlwaysOnTop(Boolean(flag));
    return { alwaysOnTop: enabled, snapshot: engine.getSnapshot() };
  });

  ipcMain.handle(IPC_CHANNELS.MINIMIZE_TO_TRAY, () => {
    widgetController.hideToTray();
    return { hidden: true };
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_TOGGLE_MAXIMIZE, () => {
    return { maximized: widgetController.toggleMaximize() };
  });

  ipcMain.handle(IPC_CHANNELS.RESIZE_COMPACT_HEIGHT, (_event, height) => {
    widgetController.setCompactHeight(height);
    return { ok: true };
  });

  ipcMain.handle(IPC_CHANNELS.ACTION_OPEN_URL, async (_event, url) => {
    if (!isAllowedLocalUrl(url)) {
      return { ok: false, error: 'Only local localhost/127.0.0.1 URLs can be opened.' };
    }
    await shell.openExternal(url);
    return { ok: true };
  });

  ipcMain.handle(IPC_CHANNELS.ACTION_OPEN_PATH, async (_event, targetPath) => {
    if (!isExistingDirectoryOrFile(targetPath)) {
      return { ok: false, error: 'Path does not exist.' };
    }
    const err = await shell.openPath(path.resolve(targetPath));
    return err ? { ok: false, error: err } : { ok: true };
  });

  ipcMain.handle(IPC_CHANNELS.ACTION_OPEN_VSCODE, async (_event, projectPath) => {
    if (!isExistingDirectoryOrFile(projectPath)) {
      return { ok: false, error: 'Project directory does not exist.' };
    }
    const resolved = path.resolve(projectPath);
    const exe = findVsCodeExecutable();
    if (exe) return spawnDetached(exe, [resolved]);
    // `code` is a .cmd shim on Windows, which Node can only start through cmd.exe.
    if (/[&|<>^%"]/.test(resolved)) return { ok: false, error: 'Path contains characters cmd.exe cannot pass safely.' };
    return spawnDetached('cmd.exe', ['/d', '/c', 'code', resolved], { windowsHide: true });
  });

  ipcMain.handle(IPC_CHANNELS.ACTION_OPEN_TERMINAL, async (_event, projectPath) => {
    if (!isExistingDirectoryOrFile(projectPath)) {
      return { ok: false, error: 'Project directory does not exist.' };
    }
    const resolved = path.resolve(projectPath);
    const wt = await spawnDetached('wt.exe', ['-d', resolved]);
    if (wt.ok) return wt;
    return spawnDetached('powershell.exe', ['-NoExit', '-Command', `Set-Location -LiteralPath '${resolved.replace(/'/g, "''")}'`], {
      cwd: resolved
    });
  });

  ipcMain.handle(IPC_CHANNELS.ACTION_COPY_TEXT, (_event, text) => {
    if (typeof text !== 'string') return { ok: false };
    clipboard.writeText(text);
    return { ok: true };
  });

  ipcMain.handle(IPC_CHANNELS.HOOKS_STATUS, () => {
    return hooksManager ? hooksManager.getStatus() : { installed: false };
  });

  ipcMain.handle(IPC_CHANNELS.HOOKS_INSTALL, () => {
    if (!hooksManager) return { ok: false, error: 'Hooks manager not ready' };
    const result = hooksManager.install();
    if (result.ok) settingsRepo.set('hookIntegrationEnabled', true);
    return result;
  });

  ipcMain.handle(IPC_CHANNELS.HOOKS_UNINSTALL, () => {
    if (!hooksManager) return { ok: false, error: 'Hooks manager not ready' };
    const result = hooksManager.uninstall();
    if (result.ok) settingsRepo.set('hookIntegrationEnabled', false);
    return result;
  });

  ipcMain.handle(IPC_CHANNELS.PROJECTS_RESCAN, async () => {
    if (engine && typeof engine.rescanProjects === 'function') {
      await engine.rescanProjects();
    }
    return engine.getSnapshot();
  });

  ipcMain.handle(IPC_CHANNELS.PROJECTS_ADD_FOLDER, (_event, rawPath) => {
    if (typeof rawPath !== 'string' || rawPath.length > 1024) return { ok: false, error: 'Invalid path' };
    const result = engine.addProjectFolder(rawPath);
    return { ...result, snapshot: engine.getSnapshot() };
  });

  ipcMain.handle(IPC_CHANNELS.PROJECTS_REMOVE_FOLDER, (_event, rawPath) => {
    if (typeof rawPath !== 'string' || rawPath.length > 1024) return { ok: false, error: 'Invalid path' };
    const result = engine.removeProjectFolder(rawPath);
    return { ...result, snapshot: engine.getSnapshot() };
  });

  ipcMain.handle(IPC_CHANNELS.PICK_FOLDER, async () => {
    const win = widgetController.win;
    const res = await dialog.showOpenDialog(win && !win.isDestroyed() ? win : undefined, {
      title: 'Choose a project folder to monitor',
      properties: ['openDirectory']
    });
    if (res.canceled || !res.filePaths || !res.filePaths[0]) return { canceled: true };
    return { canceled: false, path: res.filePaths[0] };
  });

  ipcMain.handle(IPC_CHANNELS.LIVE_PROGRESS_STATUS, async () => {
    if (!liveReporterManager) return { installed: false };
    return liveReporterManager.getStatus();
  });

  ipcMain.handle(IPC_CHANNELS.LIVE_PROGRESS_ENABLE, async () => {
    if (!liveReporterManager) return { ok: false, error: 'Live reporters unavailable' };
    return liveReporterManager.enablePlaywright();
  });

  ipcMain.handle(IPC_CHANNELS.LIVE_PROGRESS_DISABLE, async () => {
    if (!liveReporterManager) return { ok: false, error: 'Live reporters unavailable' };
    return liveReporterManager.disablePlaywright();
  });

  ipcMain.handle(IPC_CHANNELS.TESTS_CLEAR_HISTORY, () => {
    engine.clearTestHistory();
    return engine.getSnapshot();
  });

  ipcMain.handle(IPC_CHANNELS.TESTS_STOP_RUN, async (_event, runId) => {
    if (typeof runId !== 'string' || runId.length > 200) return { ok: false, error: 'Invalid run' };
    const result = await engine.stopTestRun(runId);
    return { ...result, snapshot: engine.getSnapshot() };
  });

  ipcMain.handle(IPC_CHANNELS.DIAGNOSTICS_EXPORT, () => {
    return diagnosticsProvider ? diagnosticsProvider() : { ok: false };
  });
}

module.exports = { registerIpcHandlers, isAllowedLocalUrl };
