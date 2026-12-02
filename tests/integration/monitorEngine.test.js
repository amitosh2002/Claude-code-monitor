'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { initializeDatabase } = require('../../src/database/database');
const { createSettingsRepository } = require('../../src/database/repositories/settingsRepository');
const { createProjectsRepository } = require('../../src/database/repositories/projectsRepository');
const { createSessionsRepository } = require('../../src/database/repositories/sessionsRepository');
const { createTestRunsRepository } = require('../../src/database/repositories/testRunsRepository');
const { createPortObservationsRepository } = require('../../src/database/repositories/portObservationsRepository');
const { createMonitorEngine } = require('../../src/monitor/engine/monitorEngine');

const NOW = Date.now();
const BASE_PROCS = [{ pid: 1, parentPid: 0, name: 'explorer.exe', commandLine: 'explorer.exe', creationDate: NOW - 3600000 }];
const RUN_CHAIN = [
  { pid: 4936, parentPid: 1, name: 'node.exe', commandLine: '"node.exe" "C:\\Program Files\\nodejs/node_modules/npm/bin/npx-cli.js" vitest run', creationDate: NOW - 5000 },
  { pid: 33168, parentPid: 4936, name: 'cmd.exe', commandLine: 'C:\\Windows\\system32\\cmd.exe /d /s /c vitest run', creationDate: NOW - 4900 },
  { pid: 31916, parentPid: 33168, name: 'node.exe', commandLine: '"node" "C:\\work\\app\\node_modules\\.bin\\\\..\\vitest\\vitest.mjs" run', creationDate: NOW - 4800 }
];

function toGitBashPath(winPath) {
  return winPath.replace(/^([a-zA-Z]):/, (m, d) => `/${d.toLowerCase()}`).replace(/\\/g, '/');
}

test('engine: one run per real test run, finalized on exit, counts from Claude output, git-bash folder paths', async () => {
  const db = await initializeDatabase(':memory:');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-engine-'));
  const liveDir = path.join(tmp, 'live');
  const claudeDir = path.join(tmp, 'claude');
  fs.mkdirSync(path.join(claudeDir, 'sessions'), { recursive: true });
  const projectDir = path.join(tmp, 'my-app');
  fs.mkdirSync(projectDir);
  fs.writeFileSync(path.join(projectDir, 'package.json'), '{}');

  let processes = [...BASE_PROCS, ...RUN_CHAIN];
  const engine = createMonitorEngine({
    settingsRepo: createSettingsRepository(db),
    projectsRepo: createProjectsRepository(db),
    sessionsRepo: createSessionsRepository(db),
    testRunsRepo: createTestRunsRepository(db),
    portsRepo: createPortObservationsRepository(db),
    claudeDir,
    liveDir,
    enableHookReceiver: false,
    scanProcesses: async () => ({ ok: processes.length > 0, processes }),
    scanPorts: async () => []
  });

  try {
    await engine.reconcileAll();
    let snap = engine.getSnapshot();
    assert.equal(snap.summary.runningTestsCount, 1, 'npx → cmd → vitest chain is a single run');
    assert.equal(snap.testRuns[0].cwd, 'C:\\work\\app');

    // A failed process scan (empty result) must not end runs.
    processes = [];
    await engine.reconcileAll();
    assert.equal(engine.getSnapshot().summary.runningTestsCount, 1, 'empty scan keeps state');

    processes = [...BASE_PROCS];
    await engine.reconcileAll();
    snap = engine.getSnapshot();
    assert.equal(snap.summary.runningTestsCount, 0);
    assert.equal(snap.testRuns[0].status, 'finished');

    // Claude PostToolUse output supplies the exact result for that run.
    engine.handleHookPayload({
      hook_event_name: 'PostToolUse',
      session_id: 'sess-1',
      cwd: 'C:\\work\\app',
      tool_name: 'Bash',
      tool_input: { command: 'npx vitest run' },
      tool_response: { stdout: ' Test Files  2 passed (2)\n      Tests  1 failed | 40 passed (41)\n   Duration  3.10s\n' },
      timestamp: Date.now()
    });
    snap = engine.getSnapshot();
    assert.equal(snap.testRuns.length, 1);
    assert.equal(snap.testRuns[0].status, 'failed');
    assert.equal(snap.testRuns[0].passedCount, 40);
    assert.equal(snap.testRuns[0].failedCount, 1);
    assert.equal(snap.testRuns[0].totalCount, 41);

    // Adding a folder using a Git Bash style path works.
    const added = engine.addProjectFolder(toGitBashPath(projectDir));
    assert.equal(added.ok, true, added.error);
    assert.equal(added.path.toLowerCase(), path.resolve(projectDir).toLowerCase());
    snap = engine.getSnapshot();
    assert.ok(snap.projects.some((p) => p.path.toLowerCase() === path.resolve(projectDir).toLowerCase()));

    const missing = engine.addProjectFolder('C:\\does\\not\\exist-ccm');
    assert.equal(missing.ok, false);
    assert.match(missing.error, /not found/i);

    const removed = engine.removeProjectFolder(projectDir);
    assert.equal(removed.ok, true);
    assert.equal(engine.getSnapshot().projects.length, 0);
  } finally {
    engine.stop();
    db.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
