'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { reconcileClaudeSessions, procStartToMs } = require('../../src/monitor/claude/sessionDiscovery');
const { isClaudeCodeProcess } = require('../../src/monitor/windows/processScanner');
const { SESSION_STATES } = require('../../src/shared/constants');

function msToFiletime(ms) {
  return String((BigInt(ms) + 11644473600000n) * 10000n);
}

test('procStartToMs converts Windows FILETIME ticks', () => {
  const ms = 1796212774999;
  assert.equal(procStartToMs(msToFiletime(ms)), ms);
});

test('only real Claude Code CLI processes count as sessions', () => {
  assert.equal(isClaudeCodeProcess({ name: 'claude.exe', commandLine: 'C:\\npm\\@anthropic-ai\\claude-code\\bin\\claude.exe' }), true);
  assert.equal(isClaudeCodeProcess({ name: 'claude.exe', commandLine: '"C:\\npm\\claude.exe"  "--chrome-native-host"' }), false);
  assert.equal(isClaudeCodeProcess({ name: 'claude.exe', commandLine: 'C:\\Users\\me\\AppData\\Local\\AnthropicClaude\\app-1.0\\claude.exe --type=renderer' }), false);
  assert.equal(isClaudeCodeProcess({ name: 'node.exe', commandLine: 'node C:\\Users\\me\\.claude\\hooks\\x.js' }), false);
  assert.equal(isClaudeCodeProcess({ name: 'node.exe', commandLine: 'node C:\\npm\\node_modules\\@anthropic-ai\\claude-code\\cli.js' }), true);
});

test('session files drive live status, name and end-of-session', () => {
  const claudeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-claude-'));
  try {
    fs.mkdirSync(path.join(claudeDir, 'sessions'));
    const start = Date.now() - 600000;
    const write = (pid, data) =>
      fs.writeFileSync(
        path.join(claudeDir, 'sessions', `${pid}.json`),
        JSON.stringify({ pid, cwd: 'C:\\work\\app', startedAt: start, procStart: msToFiletime(start), entrypoint: 'cli', ...data })
      );
    write(500, { sessionId: 'sess-busy', name: 'app-01', status: 'busy', updatedAt: Date.now() });
    write(600, { sessionId: 'sess-idle', name: 'app-02', status: 'idle', updatedAt: Date.now() });
    write(700, { sessionId: 'sess-dead', name: 'gone', status: 'idle' });
    // Key files and unrelated entries are ignored
    fs.writeFileSync(path.join(claudeDir, 'sessions', '500.abcdef.key'), 'secret');

    const processes = [
      { pid: 1, parentPid: 0, name: 'explorer.exe', commandLine: 'explorer.exe' },
      { pid: 10, parentPid: 1, name: 'WindowsTerminal.exe', commandLine: 'wt.exe' },
      { pid: 500, parentPid: 10, name: 'claude.exe', commandLine: 'claude.exe', creationDate: start },
      { pid: 600, parentPid: 10, name: 'claude.exe', commandLine: 'claude.exe', creationDate: start },
      // PID 700 was reused by an unrelated process started later
      { pid: 700, parentPid: 1, name: 'notepad.exe', commandLine: 'notepad.exe', creationDate: Date.now() }
    ];

    const { upserts } = reconcileClaudeSessions({
      processes,
      claudeDir,
      existingSessions: [{ id: 'sess-dead', pid: 700, status: SESSION_STATES.WORKING, startedAt: start }]
    });
    const byId = Object.fromEntries(upserts.map((s) => [s.id, s]));

    assert.equal(byId['sess-busy'].status, SESSION_STATES.WORKING);
    assert.equal(byId['sess-busy'].name, 'app-01');
    assert.equal(byId['sess-busy'].environment, 'Windows Terminal');
    assert.equal(byId['sess-idle'].status, SESSION_STATES.WAITING_FOR_INPUT);
    assert.equal(byId['sess-dead'].status, SESSION_STATES.ENDED);
    assert.equal(upserts.filter((s) => s.status !== SESSION_STATES.ENDED).length, 2);
  } finally {
    fs.rmSync(claudeDir, { recursive: true, force: true });
  }
});
