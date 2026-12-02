'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { parsePlaywrightReport } = require('../../src/monitor/tests/adapters/playwright');
const { parseJestReport } = require('../../src/monitor/tests/adapters/jest');
const { parseVitestReport } = require('../../src/monitor/tests/adapters/vitest');
const { parseCypressReport } = require('../../src/monitor/tests/adapters/cypress');
const { parseMochaReport } = require('../../src/monitor/tests/adapters/mocha');
const { detectFrameworkFromCommand, reconcileTestRuns } = require('../../src/monitor/tests/testDetector');
const { TEST_STATUSES } = require('../../src/shared/constants');

test('test adapters parse Playwright, Jest, Vitest, Cypress, and Mocha fixtures', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-tests-'));

  try {
    const pwFile = path.join(tmpDir, 'pw.json');
    fs.writeFileSync(pwFile, JSON.stringify({ stats: { expected: 8, unexpected: 1, skipped: 2, duration: 5400 } }));
    const pw = parsePlaywrightReport(pwFile, tmpDir);
    assert.equal(pw.framework, 'playwright');
    assert.equal(pw.status, TEST_STATUSES.FAILED);
    assert.equal(pw.passedCount, 8);
    assert.equal(pw.failedCount, 1);
    assert.equal(pw.skippedCount, 2);
    assert.equal(pw.countsReliable, true);

    const jestFile = path.join(tmpDir, 'jest.json');
    fs.writeFileSync(jestFile, JSON.stringify({ success: true, numPassedTests: 10, numFailedTests: 0, numPendingTests: 1, numTotalTests: 11 }));
    const jestRes = parseJestReport(jestFile);
    assert.equal(jestRes.status, TEST_STATUSES.PASSED);
    assert.equal(jestRes.passedCount, 10);

    const vitestFile = path.join(tmpDir, 'vitest.json');
    fs.writeFileSync(vitestFile, JSON.stringify({ success: true, numPassedTests: 5, numFailedTests: 0, numTotalTests: 5, duration: 1200 }));
    const vitestRes = parseVitestReport(vitestFile);
    assert.equal(vitestRes.framework, 'vitest');
    assert.equal(vitestRes.durationMs, 1200);

    const cypressFile = path.join(tmpDir, 'cypress.json');
    fs.writeFileSync(cypressFile, JSON.stringify({ stats: { passes: 4, failures: 0, pending: 0, tests: 4, duration: 3000 } }));
    const cypressRes = parseCypressReport(cypressFile);
    assert.equal(cypressRes.framework, 'cypress');
    assert.equal(cypressRes.status, TEST_STATUSES.PASSED);

    const mochaFile = path.join(tmpDir, 'mocha.json');
    fs.writeFileSync(mochaFile, JSON.stringify({ stats: { passes: 3, failures: 2, pending: 1, tests: 6, duration: 900 } }));
    const mochaRes = parseMochaReport(mochaFile);
    assert.equal(mochaRes.framework, 'mocha');
    assert.equal(mochaRes.status, TEST_STATUSES.FAILED);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('testDetector identifies frameworks and finalizes a run from its report file', () => {
  assert.equal(detectFrameworkFromCommand('node node_modules/.bin/playwright test'), 'playwright');
  assert.equal(
    detectFrameworkFromCommand('"C:\\Users\\me\\AppData\\Local\\ms-playwright\\chromium_headless_shell-1228\\chrome-headless-shell.exe" --type=renderer'),
    null
  );
  assert.equal(detectFrameworkFromCommand('node node_modules/vitest/vitest.mjs run'), 'vitest');
  assert.equal(detectFrameworkFromCommand('node server.js'), null);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-dedup-'));
  try {
    fs.writeFileSync(
      path.join(tmpDir, 'jest-results.json'),
      JSON.stringify({ success: true, numPassedTests: 4, numFailedTests: 0, numTotalTests: 4 })
    );

    const project = { id: 'p1', path: tmpDir, name: 'demo' };
    const runs = reconcileTestRuns({
      processes: [],
      projects: [project],
      openRuns: [
        {
          id: 'proc-jest-999-1',
          framework: 'jest',
          projectId: 'p1',
          cwd: tmpDir,
          status: TEST_STATUSES.RUNNING,
          source: 'process',
          pid: 999,
          startedAt: Date.now() - 2000
        }
      ]
    });

    assert.equal(runs.length, 1);
    assert.equal(runs[0].status, TEST_STATUSES.PASSED);
    assert.equal(runs[0].countsReliable, true);
    assert.equal(runs[0].passedCount, 4);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
