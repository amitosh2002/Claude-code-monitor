'use strict';

const fs = require('fs');
const { TEST_STATUSES } = require('../../../shared/constants');

function parseVitestReport(reportJsonPath) {
  try {
    const raw = JSON.parse(fs.readFileSync(reportJsonPath, 'utf8'));
    if (typeof raw.numTotalTests !== 'number') return null;

    const passed = Number(raw.numPassedTests ?? 0);
    const failed = Number(raw.numFailedTests ?? 0);
    const skipped = Number(raw.numPendingTests ?? 0) + Number(raw.numTodoTests ?? 0);
    const total = Number(raw.numTotalTests ?? passed + failed + skipped);

    return {
      framework: 'vitest',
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
      durationMs: typeof raw.duration === 'number' ? Math.round(raw.duration) : null,
      reportPath: reportJsonPath,
      source: 'vitest-reporter',
      finishedAt: Date.now()
    };
  } catch {
    return null;
  }
}

module.exports = { parseVitestReport };
