'use strict';

const fs = require('fs');
const { TEST_STATUSES } = require('../../../shared/constants');

function parseJestReport(reportJsonPath) {
  try {
    const raw = JSON.parse(fs.readFileSync(reportJsonPath, 'utf8'));
    if (typeof raw.numTotalTests !== 'number') return null;

    const passed = Number(raw.numPassedTests ?? 0);
    const failed = Number(raw.numFailedTests ?? 0);
    const skipped = Number(raw.numPendingTests ?? 0) + Number(raw.numTodoTests ?? 0);
    const total = Number(raw.numTotalTests ?? passed + failed + skipped);

    let durationMs = null;
    if (Array.isArray(raw.testResults) && raw.testResults.length > 0) {
      const starts = raw.testResults.map((r) => r.startTime).filter(Boolean);
      const ends = raw.testResults.map((r) => r.endTime).filter(Boolean);
      if (starts.length && ends.length) {
        durationMs = Math.max(0, Math.max(...ends) - Math.min(...starts));
      }
    }

    return {
      framework: 'jest',
      status: raw.success === true && failed === 0
        ? TEST_STATUSES.PASSED
        : failed > 0
          ? TEST_STATUSES.FAILED
          : TEST_STATUSES.UNKNOWN,
      passedCount: passed,
      failedCount: failed,
      skippedCount: skipped,
      totalCount: total,
      countsReliable: true,
      durationMs,
      reportPath: reportJsonPath,
      source: 'jest-reporter',
      finishedAt: Date.now()
    };
  } catch {
    return null;
  }
}

module.exports = { parseJestReport };
