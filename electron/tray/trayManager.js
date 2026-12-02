'use strict';

const { Tray, Menu, nativeImage } = require('electron');
const { WIDGET_MODES } = require('../../src/shared/constants');

function createTrayManager({ iconPath, widgetController, onQuit }) {
  let icon = nativeImage.createFromPath(iconPath);
  if (icon.isEmpty()) {
    icon = nativeImage.createEmpty();
  } else {
    icon = icon.resize({ width: 16, height: 16 });
  }

  const tray = new Tray(icon);
  tray.setToolTip('Claude Code Monitor');
  let lastMenuKey = null;
  let lastTooltip = null;

  function showWindow() {
    const { win } = widgetController;
    if (win.isDestroyed()) return;
    if (!win.isVisible()) win.show();
    win.focus();
  }

  function toggleVisibility() {
    const { win } = widgetController;
    if (win.isDestroyed()) return;
    if (win.isVisible()) {
      widgetController.hideToTray();
    } else {
      showWindow();
    }
    refreshMenu();
  }

  function showInMode(mode) {
    const { win } = widgetController;
    if (win.isDestroyed()) return;
    widgetController.setMode(mode); // also notifies the renderer
    showWindow();
    refreshMenu();
  }

  function refreshMenu(snapshotSummary) {
    if (snapshotSummary) {
      const s = snapshotSummary;
      const parts = [
        `${s.activeSessionsCount || 0} Claude session(s)`,
        s.runningTestsCount ? `${s.runningTestsCount} test run(s) active` : null,
        `${s.activePortsCount || 0} port(s)`
      ].filter(Boolean);
      const tooltip = `Claude Code Monitor\n${parts.join(' · ')}`.slice(0, 127);
      if (tooltip !== lastTooltip) {
        tray.setToolTip(tooltip);
        lastTooltip = tooltip;
      }
    }

    const visible = !widgetController.win.isDestroyed() && widgetController.win.isVisible();
    const mode = widgetController.getMode();
    const menuKey = `${visible}|${mode}`;
    if (menuKey === lastMenuKey) return;
    lastMenuKey = menuKey;

    const contextMenu = Menu.buildFromTemplate([
      { label: visible ? 'Hide Widget' : 'Show Widget', click: toggleVisibility },
      { type: 'separator' },
      { label: 'Floating Bubble', type: 'radio', checked: mode === WIDGET_MODES.BUBBLE, click: () => showInMode(WIDGET_MODES.BUBBLE) },
      { label: 'Micro Pill', type: 'radio', checked: mode === WIDGET_MODES.PILL, click: () => showInMode(WIDGET_MODES.PILL) },
      { label: 'Compact Widget', type: 'radio', checked: mode === WIDGET_MODES.COMPACT, click: () => showInMode(WIDGET_MODES.COMPACT) },
      { label: 'Dashboard', type: 'radio', checked: mode === WIDGET_MODES.EXPANDED, click: () => showInMode(WIDGET_MODES.EXPANDED) },
      { type: 'separator' },
      { label: 'Quit Claude Code Monitor', click: onQuit }
    ]);
    tray.setContextMenu(contextMenu);
  }

  tray.on('click', () => {
    showWindow();
    refreshMenu();
  });

  widgetController.win.on('show', () => refreshMenu());
  widgetController.win.on('hide', () => refreshMenu());

  refreshMenu();

  return {
    tray,
    refreshMenu
  };
}

module.exports = { createTrayManager };
