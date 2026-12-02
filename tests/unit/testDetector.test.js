'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  classifyTestProcess,
  detectTestRunners,
  reconcileTestRuns,
  tokenizeCommandLine
} = require('../../src/monitor/tests/testDetector');
const { readLiveRecords } = require('../../src/monitor/tests/liveProgress');
const { TEST_STATUSES } = require('../../src/shared/constants');

const T0 = 1_700_000_000_000;

// The exact process chain Windows reports for `npx playwright test` launched by Claude Code (Git Bash).
const PLAYWRIGHT_CHAIN = [
  { pid: 100, parentPid: 1, name: 'claude.exe', commandLine: 'C:\\Users\\me\\.local\\bin\\claude.exe', creationDate: T0 - 60000 },
  { pid: 19052, parentPid: 100, name: 'bash.exe', commandLine: '"C:\\Program Files\\Git\\usr\\bin\\bash.exe" "/c/Program Files/nodejs/npx" playwright test --reporter=line', creationDate: T0 },
  { pid: 26180, parentPid: 19052, name: 'bash.exe', commandLine: '"C:\\Program Files\\Git\\usr\\bin\\bash.exe" "/c/Program Files/nodejs/npx" playwright test --reporter=line', creationDate: T0 + 10 },
  { pid: 4936, parentPid: 26180, name: 'node.exe', commandLine: '"C:\\Program Files\\nodejs\\node.exe" "C:\\Program Files\\nodejs/node_modules/npm/bin/npx-cli.js" playwright test --reporter=line', creationDate: T0 + 20 },
  { pid: 33168, parentPid: 4936, name: 'cmd.exe', commandLine: 'C:\\Windows\\system32\\cmd.exe /d /s /c playwright test --reporter=line', creationDate: T0 + 30 },
  { pid: 37520, parentPid: 33168, name: 'node.exe', commandLine: '"node"   "C:\\work\\shop-app\\e2e\\node_modules\\.bin\\\\..\\@playwright\\test\\cli.js" test --reporter=line', creationDate: T0 + 40 },
  // Playwright worker + browser children must not count either
  { pid: 37600, parentPid: 37520, name: 'node.exe', commandLine: '"node" "C:\\work\\shop-app\\e2e\\node_modules\\playwright\\lib\\common\\process.js"', creationDate: T0 + 50 },
  { pid: 37700, parentPid: 37600, name: 'chrome-headless-shell.exe', commandLine: '"C:\\Users\\me\\AppData\\Local\\ms-playwright\\chromium_headless_shell-1228\\chrome-headless-shell.exe" --type=renderer', creationDate: T0 + 60 }
];

test('tokenizeCommandLine handles quoted Windows paths', () => {
  assert.deepEqual(tokenizeCommandLine('"C:\\Program Files\\nodejs\\node.exe"  "a b.js" run --x'), [
    'C:\\Program Files\\nodejs\\node.exe',
    'a b.js',
    'run',
    '--x'
  ]);
});

test('one real `npx playwright test` run is detected exactly once', () => {
  const runners = detectTestRunners(PLAYWRIGHT_CHAIN);
  assert.equal(runners.length, 1);
  assert.equal(runners[0].pid, 37520);
  assert.equal(runners[0].framework, 'playwright');
  assert.equal(runners[0].cwd, 'C:\\work\\shop-app\\e2e');
  assert.equal(runners[0].isWatch, false);
});

test('shells, editors and tools that merely mention a runner are not test runs', () => {
  const noise = [
    // Claude Code's Bash tool wrapper mentions vitest in its script
    { name: 'bash.exe', commandLine: '"C:\\Program Files\\Git\\bin\\bash.exe" -c "source /c/Users/me/.claude/shell-snapshots/s.sh && npx vitest run src/x.test.jsx"' },
    { name: 'node.exe', commandLine: '"C:\\Program Files\\nodejs\\node.exe" "C:\\Program Files\\nodejs/node_modules/npm/bin/npx-cli.js" vitest run' },
    { name: 'cmd.exe', commandLine: 'C:\\Windows\\system32\\cmd.exe /d /s /c vitest run' },
    { name: 'node.exe', commandLine: 'node C:\\Users\\me\\AppData\\Local\\npm-cache\\_npx\\abc\\node_modules\\@playwright\\mcp\\cli.js' },
    { name: 'node.exe', commandLine: 'node C:\\repo\\node_modules\\@playwright\\test\\cli.js test --list --reporter=json' },
    { name: 'node.exe', commandLine: 'node C:\\repo\\node_modules\\@playwright\\test\\cli.js show-report' },
    { name: 'node.exe', commandLine: 'node C:\\repo\\node_modules\\jest-worker\\build\\workers\\processChild.js' },
    { name: 'node.exe', commandLine: 'node C:\\repo\\node_modules\\vitest\\dist\\workers\\forks.js' },
    { name: 'Code.exe', commandLine: '"C:\\Code.exe" --type=utility C:\\Users\\me\\.vscode\\extensions\\orta.vscode-jest' },
    { name: 'powershell.exe', commandLine: 'powershell -Command "grep playwright test"' },
    { name: 'node.exe', commandLine: 'node -e "require(\'jest\')"' }
  ];
  for (const p of noise) {
    assert.equal(classifyTestProcess(p), null, p.commandLine);
  }
});

test('runner classification covers jest, vitest (run vs watch), mocha, cypress, pytest, node --test', () => {
  const c = (name, commandLine) => classifyTestProcess({ name, commandLine });
  assert.equal(c('node.exe', 'node C:\\r\\node_modules\\jest\\bin\\jest.js --ci').framework, 'jest');
  assert.equal(c('node.exe', 'node C:\\r\\node_modules\\jest\\bin\\jest.js --watch').isWatch, true);
  assert.equal(c('node.exe', '"node" "C:\\r\\node_modules\\.bin\\\\..\\vitest\\vitest.mjs" run a.test.js').isWatch, false);
  assert.equal(c('node.exe', 'node C:\\r\\node_modules\\vitest\\vitest.mjs watch').isWatch, true);
  assert.equal(c('node.exe', 'node C:\\r\\node_modules\\mocha\\bin\\mocha.js').framework, 'mocha');
  assert.equal(c('node.exe', 'node C:\\r\\node_modules\\cypress\\bin\\cypress run --spec x').framework, 'cypress');
  assert.equal(c('python.exe', 'python -m pytest -q').framework, 'pytest');
  assert.equal(c('node.exe', 'node --test tests/unit/a.test.js').framework, 'node:test');
});

test('live progress files give exact counts while running and the final status after exit', () => {
  const liveDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-live-'));
  try {
    const file = `playwright-37520-${T0 + 900}.json`;
    const write = (data) => fs.writeFileSync(path.join(liveDir, file), JSON.stringify({ framework: 'playwright', pid: 37520, cwd: 'C:\\work\\shop-app\\e2e', startedAt: T0 + 900, ...data }));

    write({ status: 'running', updatedAt: T0 + 5000, total: 120, done: 44, passed: 41, failed: 2, skipped: 1, currentTest: 'voyage › saves' });
    const running = reconcileTestRuns({ processes: PLAYWRIGHT_CHAIN, liveRecords: readLiveRecords(liveDir, T0 + 5000), now: T0 + 5000 });
    assert.equal(running.length, 1);
    const run = running[0];
    assert.equal(run.status, TEST_STATUSES.RUNNING);
    assert.equal(run.totalCount, 120);
    assert.equal(run.passedCount + run.failedCount + run.skippedCount, 44);
    assert.equal(run.currentTest, 'voyage › saves');
    assert.equal(run.liveFile, file);

    write({ status: 'failed', updatedAt: T0 + 9000, finishedAt: T0 + 9000, durationMs: 8100, total: 120, done: 120, passed: 115, failed: 3, skipped: 2 });
    const finished = reconcileTestRuns({
      processes: PLAYWRIGHT_CHAIN.filter((p) => p.pid < 19052),
      openRuns: [run],
      recentRuns: [run],
      liveRecords: readLiveRecords(liveDir, T0 + 9500),
      now: T0 + 9500
    });
    assert.equal(finished.length, 1);
    assert.equal(finished[0].id, run.id);
    assert.equal(finished[0].status, TEST_STATUSES.FAILED);
    assert.equal(finished[0].passedCount, 115);
    assert.equal(finished[0].failedCount, 3);
    assert.equal(finished[0].durationMs, 8100);
  } finally {
    fs.rmSync(liveDir, { recursive: true, force: true });
  }
});

test('a run that exits without any report is marked finished, not left running', () => {
  const runs = reconcileTestRuns({
    processes: [{ pid: 1, name: 'explorer.exe', commandLine: 'explorer', creationDate: 1 }],
    openRuns: [{ id: 'proc-vitest-5-1', framework: 'vitest', status: 'running', source: 'process', pid: 5, startedAt: T0, cwd: null }],
    now: T0 + 30000
  });
  assert.equal(runs.length, 1);
  assert.equal(runs[0].status, TEST_STATUSES.FINISHED);
  assert.equal(runs[0].durationMs, 30000);
});

test('analyzeRunnerActivity flags an orphaned, childless runner and targets its leftover launcher chain', () => {
  const { analyzeRunnerActivity } = require('../../src/monitor/tests/testDetector');
  // Same chain as above but the Claude session (pid 100) has exited and the Playwright workers are gone.
  const orphanChain = PLAYWRIGHT_CHAIN.filter((p) => p.pid !== 100 && p.pid !== 37600 && p.pid !== 37700).map((p) => ({ ...p, cpuMs: p.pid === 37520 ? 7531 : 20 }));
  const hung = analyzeRunnerActivity(37520, orphanChain);
  assert.equal(hung.orphaned, true);
  assert.equal(hung.descendants, 0);
  assert.equal(hung.killRootPid, 19052, 'stop the whole leftover bash → npx → cmd → node chain');

  // A healthy run inside a live Claude session: attached, with workers, CPU summed over the tree.
  const healthy = analyzeRunnerActivity(37520, PLAYWRIGHT_CHAIN.map((p) => ({ ...p, cpuMs: 1000 })));
  assert.equal(healthy.orphaned, false);
  assert.equal(healthy.descendants, 2);
  assert.equal(healthy.subtreeCpuMs, 3000);
  assert.equal(healthy.killRootPid, 37520);
});
