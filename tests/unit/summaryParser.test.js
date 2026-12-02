'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseRunnerSummary, looksLikeTestCommand } = require('../../src/monitor/tests/summaryParser');

test('parses Playwright line/list summary (flaky counted as passed)', () => {
  const out = `Running 15 tests using 4 workers\n\n  1) [chromium] › a.spec.ts:3 › fails\n\n  1 failed\n    [chromium] › a.spec.ts:3 › fails\n  1 flaky\n  2 skipped\n  11 passed (2.1m)\n`;
  const r = parseRunnerSummary(out);
  assert.equal(r.framework, 'playwright');
  assert.equal(r.passed, 12);
  assert.equal(r.failed, 1);
  assert.equal(r.skipped, 2);
  assert.equal(r.flaky, 1);
  assert.equal(r.durationMs, 126000);
});

test('parses Vitest summary with ANSI colors', () => {
  const out = '\u001b[2m Test Files \u001b[22m 1 failed | 4 passed (5)\n\u001b[2m      Tests \u001b[22m 1 failed | 40 passed | 2 skipped (43)\n   Duration  3.52s (transform 1.2s)\n';
  const r = parseRunnerSummary(out);
  assert.equal(r.framework, 'vitest');
  assert.deepEqual([r.passed, r.failed, r.skipped, r.total], [40, 1, 2, 43]);
  assert.equal(r.durationMs, 3520);
});

test('parses Jest, Mocha, pytest and node:test summaries', () => {
  const jest = parseRunnerSummary('Test Suites: 1 failed, 3 passed, 4 total\nTests:       2 failed, 1 skipped, 30 passed, 33 total\nTime:        4.1 s\n');
  assert.deepEqual([jest.framework, jest.passed, jest.failed, jest.skipped, jest.total], ['jest', 30, 2, 1, 33]);

  const mocha = parseRunnerSummary('\n  12 passing (2s)\n  2 pending\n  1 failing\n');
  assert.deepEqual([mocha.framework, mocha.passed, mocha.failed, mocha.skipped], ['mocha', 12, 1, 2]);

  const py = parseRunnerSummary('======= 1 failed, 12 passed, 2 skipped in 3.21s =======');
  assert.deepEqual([py.framework, py.passed, py.failed, py.skipped], ['pytest', 12, 1, 2]);

  const node = parseRunnerSummary('ℹ tests 11\nℹ suites 0\nℹ pass 10\nℹ fail 1\nℹ cancelled 0\nℹ skipped 0\nℹ todo 0\nℹ duration_ms 6038.0174\n');
  assert.deepEqual([node.framework, node.passed, node.failed, node.total], ['node:test', 10, 1, 11]);
});

test('ignores output without a recognizable summary', () => {
  assert.equal(parseRunnerSummary('compiled successfully'), null);
  assert.equal(parseRunnerSummary(''), null);
});

test('recognizes test commands', () => {
  assert.equal(looksLikeTestCommand('cd e2e && npx playwright test --reporter=line'), true);
  assert.equal(looksLikeTestCommand('npm run test:e2e'), true);
  assert.equal(looksLikeTestCommand('npx vitest run src'), true);
  assert.equal(looksLikeTestCommand('git status'), false);
});
