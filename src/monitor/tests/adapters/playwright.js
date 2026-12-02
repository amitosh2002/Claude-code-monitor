'use strict';

const fs = require('fs');
const path = require('path');
const { TEST_STATUSES } = require('../../../shared/constants');

function parsePlaywrightReport(reportJsonPath, projectDir) {
  try {
    const raw = JSON.parse(fs.readFileSync(reportJsonPath, 'utf8'));
    const stats = raw.stats || {};
    const passed = Number(stats.expected ?? 0);
    const failed = Number(stats.unexpected ?? 0);
    const skipped = Number(stats.skipped ?? 0);
    const flaky = Number(stats.flaky ?? 0);
    const total = passed + failed + skipped + flaky;
    const durationMs = typeof stats.duration === 'number' ? Math.round(stats.duration) : null;

    const htmlReport = projectDir
      ? path.join(projectDir, 'playwright-report', 'index.html')
      : null;

    return {
      framework: 'playwright',
      status: failed > 0 ? TEST_STATUSES.FAILED : total > 0 ? TEST_STATUSES.PASSED : TEST_STATUSES.UNKNOWN,
      passedCount: passed + flaky,
      failedCount: failed,
      skippedCount: skipped,
      totalCount: total,
      countsReliable: Boolean(raw.stats),
      durationMs,
      reportPath: htmlReport && fs.existsSync(htmlReport) ? htmlReport : reportJsonPath,
      source: 'playwright-reporter',
      finishedAt: stats.startTime ? Date.parse(stats.startTime) + (durationMs || 0) : Date.now()
    };
  } catch {
    return null;
  }
}

module.exports = { parsePlaywrightReport };
