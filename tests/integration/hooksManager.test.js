'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHooksManager, HOOK_EVENTS } = require('../../src/monitor/claude/hooksManager');

test('hooksManager safely installs and uninstalls only monitor-owned hooks while preserving user hooks', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-hooks-'));
  const settingsPath = path.join(tmpDir, 'settings.json');

  try {
    const initialSettings = {
      theme: 'dark',
      hooks: {
        PreToolUse: [
          {
            matcher: 'Bash',
            hooks: [{ type: 'command', command: 'echo user-hook' }]
          }
        ]
      }
    };
    fs.writeFileSync(settingsPath, JSON.stringify(initialSettings, null, 2), 'utf8');

    const manager = createHooksManager({
      settingsPath,
      relayScriptPath: 'C:\\app\\scripts\\hook-relay.js',
      execPath: 'C:\\Program Files\\nodejs\\node.exe'
    });

    assert.equal(manager.getStatus().installed, false);

    const installRes = manager.install();
    assert.equal(installRes.ok, true);
    assert.equal(fs.existsSync(`${settingsPath}.ccm-backup`), true);
    assert.equal(manager.getStatus().installed, true);

    const afterInstall = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    assert.equal(afterInstall.theme, 'dark');
    assert.equal(afterInstall.hooks.PreToolUse.length, 2);
    assert.equal(afterInstall.hooks.PreToolUse[0].hooks[0].command, 'echo user-hook');

    // Re-installing is idempotent (no duplicate monitor hooks)
    manager.install();
    const afterReinstall = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    assert.equal(afterReinstall.hooks.PreToolUse.length, 2);
    for (const evt of HOOK_EVENTS) {
      assert.ok(Array.isArray(afterReinstall.hooks[evt]));
    }

    // Uninstall removes only monitor hooks
    const uninstallRes = manager.uninstall();
    assert.equal(uninstallRes.ok, true);
    assert.equal(manager.getStatus().installed, false);

    const afterUninstall = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    assert.equal(afterUninstall.theme, 'dark');
    assert.equal(afterUninstall.hooks.PreToolUse.length, 1);
    assert.equal(afterUninstall.hooks.PreToolUse[0].hooks[0].command, 'echo user-hook');
    assert.equal(afterUninstall.hooks.SessionStart, undefined);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
