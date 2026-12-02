'use strict';

/*
 * Claude Code Monitor — Jest live progress reporter.
 *
 * jest.config: reporters: ['default', '<absolute path to this file>']
 * or CLI: jest --reporters=default --reporters=<absolute path>
 */

const path = require('path');
const { createLiveWriter } = require('./live-writer.js');

class ClaudeCodeMonitorJestReporter {
  constructor(globalConfig) {
    this.globalConfig = globalConfig || {};
    this.writer = null;
    this.counts = { passed: 0, failed: 0, skipped: 0 };
  }

  onRunStart(aggregatedResults) {
    try {
      if (!this.writer) this.writer = createLiveWriter('jest', { watch: Boolean(this.globalConfig.watch || this.globalConfig.watchAll) });
      this.counts = { passed: 0, failed: 0, skipped: 0 };
      this.writer.update({
        status: 'running',
        startedAt: Date.now(),
        total: null,
        done: 0,
        passed: 0,
        failed: 0,
        skipped: 0,
        suitesTotal: aggregatedResults ? aggregatedResults.numTotalTestSuites : null,
        suitesDone: 0,
        finishedAt: null,
        durationMs: null
      });
      this.writer.flushNow();
    } catch {
      this.writer = null;
    }
  }

  onTestFileStart(test) {
    if (!this.writer) return;
    try {
      this.writer.update({ currentTest: relative(this.globalConfig.rootDir, test && test.path) });
    } catch {
      // ignore
    }
  }

  // Jest >= 29: per test case, gives smooth progress inside large files.
  onTestCaseResult(_test, testCaseResult) {
    if (!this.writer || !testCaseResult) return;
    try {
      const s = testCaseResult.status;
      if (s === 'passed') this.counts.passed += 1;
      else if (s === 'failed') this.counts.failed += 1;
      else this.counts.skipped += 1;
      this.push();
    } catch {
      // ignore
    }
  }

  onTestFileResult(_test, _testResult, aggregated) {
    if (!this.writer || !aggregated) return;
    try {
      // Re-sync from Jest's own aggregate so counts are always exact.
      this.counts = {
        passed: aggregated.numPassedTests || 0,
        failed: aggregated.numFailedTests || 0,
        skipped: (aggregated.numPendingTests || 0) + (aggregated.numTodoTests || 0)
      };
      this.writer.update({
        suitesDone:
          (aggregated.numPassedTestSuites || 0) +
          (aggregated.numFailedTestSuites || 0) +
          (aggregated.numPendingTestSuites || 0) +
          (aggregated.numRuntimeErrorTestSuites || 0)
      });
      this.push();
    } catch {
      // ignore
    }
  }

  push() {
    const { passed, failed, skipped } = this.counts;
    this.writer.update({ passed, failed, skipped, done: passed + failed + skipped });
  }

  onRunComplete(_contexts, results) {
    if (!this.writer) return;
    try {
      if (results) {
        this.counts = {
          passed: results.numPassedTests || 0,
          failed: results.numFailedTests || 0,
          skipped: (results.numPendingTests || 0) + (results.numTodoTests || 0)
        };
        this.push();
        this.writer.update({ total: results.numTotalTests ?? null, suitesDone: results.numTotalTestSuites ?? null });
      }
      const failed = results && (results.numFailedTests > 0 || results.numFailedTestSuites > 0 || results.numRuntimeErrorTestSuites > 0);
      const status = results && results.wasInterrupted ? 'interrupted' : failed ? 'failed' : 'passed';
      const duration = results && results.startTime ? Date.now() - results.startTime : undefined;
      this.writer.finish(status, duration);
    } catch {
      // ignore
    }
  }

  getLastError() {
    return undefined;
  }
}

function relative(root, file) {
  if (!file) return null;
  try {
    return root ? path.relative(root, file) : path.basename(file);
  } catch {
    return path.basename(file);
  }
}

module.exports = ClaudeCodeMonitorJestReporter;
