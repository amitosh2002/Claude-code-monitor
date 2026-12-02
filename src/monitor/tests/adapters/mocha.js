'use strict';

const fs = require('fs');
const { TEST_STATUSES } = require('../../../shared/constants');

function parseMochaReport(reportJsonPath) {
  try {
    const raw = JSON.parse(fs.readFileSync(reportJsonPath, 'utf8'));
    const stats = raw.stats;
    if (!stats || typeof stats.passes !== 'number') return null;

    const passed = Number(stats.passes ?? 0);
    const failed = Number(stats.failures ?? 0);
    const skipped = Number(stats.pending ?? 0);
    const total = Number(stats.tests ?? passed + failed + skipped);

    return {
      framework: 'mocha',
      status: failed > 0 ? TEST_STATUSES.FAILED : total > 0 ? TEST_STATUSES.PASSED : TEST_STATUSES.UNKNOWN,
      passedCount: passed,
      failedCount: failed,
      skippedCount: skipped,
      totalCount: total,
      countsReliable: true,
      durationMs: typeof stats.duration === 'number' ? Math.round(stats.duration) : null,
      reportPath: reportJsonPath,
      source: 'mocha-reporter',
      finishedAt: Date.now()
    };
  } catch {
    return null;
  }
}

module.exports = { parseMochaReport };
