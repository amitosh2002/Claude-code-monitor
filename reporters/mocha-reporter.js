'use strict';

/*
 * Claude Code Monitor — Mocha / Cypress live progress reporter.
 *
 * mocha --reporter <absolute path to this file>
 * cypress run --reporter <absolute path to this file>
 *
 * Prints a compact spec-style log so the console output is not lost.
 */

const { createLiveWriter } = require('./live-writer.js');

function ClaudeCodeMonitorMochaReporter(runner) {
  let writer = null;
  const counts = { passed: 0, failed: 0, skipped: 0 };
  const startedAt = Date.now();
  const out = (line) => {
    try {
      process.stdout.write(`${line}\n`);
    } catch {
      // ignore
    }
  };

  const push = () => {
    if (!writer) return;
    writer.update({ ...counts, done: counts.passed + counts.failed + counts.skipped });
  };

  runner.once('start', () => {
    try {
      writer = createLiveWriter('mocha', { total: typeof runner.total === 'number' ? runner.total : null });
      writer.flushNow();
    } catch {
      writer = null;
    }
  });

  runner.on('test', (test) => {
    if (writer) writer.update({ currentTest: safeTitle(test) });
  });

  runner.on('pass', (test) => {
    counts.passed += 1;
    out(`  ✓ ${safeTitle(test)}`);
    push();
  });

  runner.on('fail', (test, err) => {
    counts.failed += 1;
    out(`  ✗ ${safeTitle(test)}${err && err.message ? ` — ${String(err.message).split('\n')[0]}` : ''}`);
    push();
  });

  runner.on('pending', (test) => {
    counts.skipped += 1;
    out(`  - ${safeTitle(test)}`);
    push();
  });

  runner.once('end', () => {
    out(`\n  ${counts.passed} passing, ${counts.failed} failing, ${counts.skipped} pending`);
    if (writer) writer.finish(counts.failed > 0 ? 'failed' : 'passed', Date.now() - startedAt);
  });
}

function safeTitle(test) {
  try {
    return (typeof test.fullTitle === 'function' ? test.fullTitle() : test.title || '').slice(0, 200);
  } catch {
    return '';
  }
}

module.exports = ClaudeCodeMonitorMochaReporter;
