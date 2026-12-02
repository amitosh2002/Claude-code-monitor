'use strict';

const fs = require('fs');
const { TEST_STATUSES } = require('../../../shared/constants');

function parseCypressReport(reportJsonPath) {
  try {
    const raw = JSON.parse(fs.readFileSync(reportJsonPath, 'utf8'));
    // Supports Cypress JSON / Mochawesome stats shape
    const stats = raw.stats || raw;
    if (typeof stats.passes !== 'number' && typeof stats.totalPassed !== 'number') {
      return null;
    }

    const passed = Number(stats.passes ?? stats.totalPassed ?? 0);
    const failed = Number(stats.failures ?? stats.totalFailed ?? 0);
    const skipped = Number(stats.pending ?? stats.skipped ?? stats.totalSkipped ?? 0);
    const total = Number(stats.tests ?? stats.totalTests ?? passed + failed + skipped);

    return {
      framework: 'cypress',
      status: failed > 0 ? TEST_STATUSES.FAILED : passed > 0 ? TEST_STATUSES.PASSED : TEST_STATUSES.UNKNOWN,
      passedCount: passed,
      failedCount: failed,
      skippedCount: skipped,
      totalCount: total,
      countsReliable: true,
      durationMs: typeof stats.duration === 'number' ? Math.round(stats.duration) : null,
      reportPath: reportJsonPath,
      source: 'cypress-reporter',
      finishedAt: Date.now()
    };
  } catch {
    return null;
  }
}

module.exports = { parseCypressReport };
