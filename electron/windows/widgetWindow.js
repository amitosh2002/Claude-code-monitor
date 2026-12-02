'use strict';

const path = require('path');
const { BrowserWindow, screen } = require('electron');
const { WIDGET_MODES, WIDGET_BOUNDS_DEFAULTS } = require('../../src/shared/constants');

const MIN_SIZES = {
  [WIDGET_MODES.EXPANDED]: { width: 760, height: 520 },
  [WIDGET_MODES.COMPACT]: { width: 360, height: 150 },
  [WIDGET_MODES.PILL]: { width: 260, height: 44 },
  [WIDGET_MODES.BUBBLE]: { width: 56, height: 56 }
};

// Keep the small modes small: stretched tiles look broken.
const MAX_SIZES = {
  [WIDGET_MODES.EXPANDED]: { width: 10000, height: 10000 },
  [WIDGET_MODES.COMPACT]: { width: 760, height: 320 },
  [WIDGET_MODES.PILL]: { width: 300, height: 48 },
  [WIDGET_MODES.BUBBLE]: { width: 64, height: 64 }
};

function getDefaultPosition(width, height) {
  const display = screen.getPrimaryDisplay();
  const area = display.workArea;
  return {
    x: Math.round(area.x + area.width - width - 20),
    y: Math.round(area.y + area.height - height - 20)
  };
}

function clampToWorkArea(bounds) {
  const display = screen.getDisplayMatching(bounds);
  const area = display.workArea;
  const width = Math.min(bounds.width, area.width);
  const height = Math.min(bounds.height, area.height);
  const x = Math.max(area.x, Math.min(bounds.x, area.x + area.width - width));
  const y = Math.max(area.y, Math.min(bounds.y, area.y + area.height - height));
  return { x, y, width, height };
}

function boundsForMode(mode, savedBounds) {
  const defaults = WIDGET_BOUNDS_DEFAULTS[mode] || WIDGET_BOUNDS_DEFAULTS.compact;
  const min = MIN_SIZES[mode] || MIN_SIZES.compact;
  const max = MAX_SIZES[mode] || MAX_SIZES.compact;
  const fixedSize = mode === WIDGET_MODES.BUBBLE || mode === WIDGET_MODES.PILL;
  if (savedBounds && typeof savedBounds.x === 'number') {
    const merged = { ...defaults, ...savedBounds };
    if (fixedSize) {
      merged.width = defaults.width;
      merged.height = defaults.height;
    }
    merged.width = Math.min(max.width, Math.max(min.width, merged.width));
    merged.height = Math.min(max.height, Math.max(min.height, merged.height));
    return clampToWorkArea(merged);
  }
  return clampToWorkArea({ ...defaults, ...getDefaultPosition(defaults.width, defaults.height) });
}

function createWidgetWindow({ settingsRepo, iconPath, devUrl, onHiddenToTray }) {
  const settings = settingsRepo.getAll();
  const mode = Object.values(WIDGET_MODES).includes(settings.widgetMode) ? settings.widgetMode : WIDGET_MODES.COMPACT;
  const pos = boundsForMode(mode, settings.bounds && settings.bounds[mode]);
  const isResizable = mode === WIDGET_MODES.COMPACT || mode === WIDGET_MODES.EXPANDED;
  const min = MIN_SIZES[mode];

  const win = new BrowserWindow({
    width: pos.width,
    height: pos.height,
    x: pos.x,
    y: pos.y,
    minWidth: min.width,
    minHeight: min.height,
    maxWidth: MAX_SIZES[mode].width,
    maxHeight: MAX_SIZES[mode].height,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: isResizable,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: Boolean(settings.alwaysOnTop),
    skipTaskbar: false,
    show: false,
    title: 'Claude Code Monitor',
    icon: iconPath,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });

  if (settings.alwaysOnTop) {
    win.setAlwaysOnTop(true, 'floating');
  }

  let currentMode = mode;
  let saveTimer = null;
  let restoreBounds = null; // set while "maximized" (manual: transparent windows can't use native maximize)

  function persistCurrentBounds() {
    if (win.isDestroyed() || restoreBounds) return;
    const bounds = win.getBounds();
    const allBounds = settingsRepo.get('bounds') || {};
    allBounds[currentMode] = bounds;
    settingsRepo.set('bounds', allBounds);
  }

  function schedulePersistBounds() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(persistCurrentBounds, 300);
  }

  win.on('move', schedulePersistBounds);
  win.on('resize', schedulePersistBounds);

  win.once('ready-to-show', () => {
    win.show();
  });

  // Security: block unexpected navigation or popups
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    const allowed = devUrl ? url.startsWith(devUrl) : url.startsWith('file://');
    if (!allowed) {
      event.preventDefault();
    }
  });

  if (devUrl) {
    win.loadURL(devUrl);
  } else {
    win.loadFile(path.join(__dirname, '..', '..', 'dist-renderer', 'index.html'));
  }

  function setMode(nextMode) {
    if (!Object.values(WIDGET_MODES).includes(nextMode)) return currentMode;
    if (nextMode === currentMode && !restoreBounds) return currentMode;
    if (restoreBounds) {
      restoreBounds = null;
    } else {
      persistCurrentBounds();
    }
    currentMode = nextMode;
    settingsRepo.set('widgetMode', nextMode);

    const allBounds = settingsRepo.get('bounds') || {};
    const target = boundsForMode(nextMode, allBounds[nextMode]);
    const nextMin = MIN_SIZES[nextMode];

    const nextMax = MAX_SIZES[nextMode];

    // Tell the renderer first so it switches layout before the window changes size.
    if (!win.webContents.isDestroyed()) win.webContents.send('monitor:mode-changed', nextMode);
    win.setResizable(nextMode === WIDGET_MODES.COMPACT || nextMode === WIDGET_MODES.EXPANDED);
    win.setMaximumSize(nextMax.width, nextMax.height);
    win.setMinimumSize(nextMin.width, nextMin.height);
    win.setBounds(target, false);
    return currentMode;
  }

  function toggleMaximize() {
    if (win.isDestroyed() || currentMode !== WIDGET_MODES.EXPANDED) return false;
    if (restoreBounds) {
      const b = restoreBounds;
      restoreBounds = null;
      win.setBounds(b, false);
      return false;
    }
    persistCurrentBounds();
    restoreBounds = win.getBounds();
    const area = screen.getDisplayMatching(restoreBounds).workArea;
    win.setBounds({ x: area.x, y: area.y, width: area.width, height: area.height }, false);
    return true;
  }

  function setAlwaysOnTop(flag) {
    const enabled = Boolean(flag);
    settingsRepo.set('alwaysOnTop', enabled);
    win.setAlwaysOnTop(enabled, enabled ? 'floating' : 'normal');
    return enabled;
  }

  function setCompactHeight(height) {
    if (currentMode !== WIDGET_MODES.COMPACT || win.isDestroyed()) return;
    const clamped = Math.max(150, Math.min(360, Math.round(Number(height) || 176)));
    const b = win.getBounds();
    if (Math.abs(b.height - clamped) > 4) {
      win.setBounds({ ...b, height: clamped }, false);
    }
  }

  function hideToTray() {
    if (win.isDestroyed()) return;
    win.hide();
    if (typeof onHiddenToTray === 'function') onHiddenToTray();
  }

  return {
    win,
    getMode: () => currentMode,
    setMode,
    toggleMaximize,
    setAlwaysOnTop,
    setCompactHeight,
    hideToTray,
    persistCurrentBounds
  };
}

module.exports = { createWidgetWindow };
