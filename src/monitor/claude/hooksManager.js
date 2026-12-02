'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const MONITOR_MARKER = 'claude-code-monitor-hook-relay';
const HOOK_EVENTS = [
  'SessionStart',
  'UserPromptSubmit',
  'PreToolUse',
  'PostToolUse',
  'PermissionRequest',
  'Notification',
  'SubagentStart',
  'SubagentStop',
  'Stop',
  'SessionEnd'
];

function getDefaultClaudeSettingsPath() {
  return path.join(os.homedir(), '.claude', 'settings.json');
}

function buildMonitorCommand(relayScriptPath, execPath) {
  const exe = execPath || process.execPath;
  const resolvedScript = path.resolve(relayScriptPath);
  // Use ELECTRON_RUN_AS_NODE=1 when running via Electron binary so no external Node.js is needed
  const isElectron = path.basename(exe).toLowerCase().includes('electron') ||
    path.basename(exe).toLowerCase().includes('claude code monitor');
  if (isElectron) {
    return `cmd /c "set ELECTRON_RUN_AS_NODE=1&& "${exe}" "${resolvedScript}" --${MONITOR_MARKER}"`;
  }
  return `"${exe}" "${resolvedScript}" --${MONITOR_MARKER}`;
}

function isMonitorHookEntry(entry) {
  if (!entry || typeof entry !== 'object') return false;
  if (Array.isArray(entry.hooks)) {
    return entry.hooks.some(
      (h) => typeof h?.command === 'string' && h.command.includes(MONITOR_MARKER)
    );
  }
  return typeof entry.command === 'string' && entry.command.includes(MONITOR_MARKER);
}

function readSettingsSafe(settingsPath) {
  if (!fs.existsSync(settingsPath)) {
    return { exists: false, data: {} };
  }
  const raw = fs.readFileSync(settingsPath, 'utf8');
  if (!raw.trim()) {
    return { exists: true, data: {} };
  }
  return { exists: true, data: JSON.parse(raw) };
}

function createHooksManager({
  settingsPath = getDefaultClaudeSettingsPath(),
  relayScriptPath = path.join(__dirname, '..', '..', '..', 'scripts', 'hook-relay.js'),
  execPath = process.execPath
} = {}) {
  function getStatus() {
    try {
      const { exists, data } = readSettingsSafe(settingsPath);
      if (!exists || !data.hooks || typeof data.hooks !== 'object') {
        return { installed: false, settingsPath, events: [] };
      }
      const installedEvents = HOOK_EVENTS.filter((evt) =>
        Array.isArray(data.hooks[evt]) && data.hooks[evt].some(isMonitorHookEntry)
      );
      return {
        installed: installedEvents.length === HOOK_EVENTS.length,
        partial: installedEvents.length > 0 && installedEvents.length < HOOK_EVENTS.length,
        settingsPath,
        events: installedEvents
      };
    } catch (err) {
      return { installed: false, settingsPath, error: err.message, events: [] };
    }
  }

  function install() {
    try {
      const { exists, data } = readSettingsSafe(settingsPath);
      fs.mkdirSync(path.dirname(settingsPath), { recursive: true });

      if (exists) {
        const backupPath = `${settingsPath}.ccm-backup`;
        if (!fs.existsSync(backupPath)) {
          fs.copyFileSync(settingsPath, backupPath);
        }
      }

      const next = { ...data };
      next.hooks = next.hooks && typeof next.hooks === 'object' ? { ...next.hooks } : {};

      const command = buildMonitorCommand(relayScriptPath, execPath);
      const monitorEntry = {
        hooks: [
          {
            type: 'command',
            command,
            timeout: 2
          }
        ]
      };

      for (const evt of HOOK_EVENTS) {
        const existing = Array.isArray(next.hooks[evt]) ? next.hooks[evt] : [];
        const userEntries = existing.filter((entry) => !isMonitorHookEntry(entry));
        next.hooks[evt] = [...userEntries, monitorEntry];
      }

      fs.writeFileSync(settingsPath, JSON.stringify(next, null, 2) + '\n', 'utf8');
      return { ok: true, settingsPath, events: HOOK_EVENTS };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  function uninstall() {
    try {
      const { exists, data } = readSettingsSafe(settingsPath);
      if (!exists || !data.hooks || typeof data.hooks !== 'object') {
        return { ok: true, removed: 0 };
      }

      const next = { ...data, hooks: { ...data.hooks } };
      let removed = 0;

      for (const evt of Object.keys(next.hooks)) {
        if (!Array.isArray(next.hooks[evt])) continue;
        const filtered = next.hooks[evt].filter((entry) => {
          const mine = isMonitorHookEntry(entry);
          if (mine) removed += 1;
          return !mine;
        });
        if (filtered.length === 0) {
          delete next.hooks[evt];
        } else {
          next.hooks[evt] = filtered;
        }
      }

      if (Object.keys(next.hooks).length === 0) {
        delete next.hooks;
      }

      fs.writeFileSync(settingsPath, JSON.stringify(next, null, 2) + '\n', 'utf8');
      return { ok: true, removed };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  return { getStatus, install, uninstall };
}

module.exports = {
  createHooksManager,
  isMonitorHookEntry,
  HOOK_EVENTS,
  MONITOR_MARKER
};
