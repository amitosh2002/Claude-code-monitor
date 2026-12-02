'use strict';

/*
 * Claude Code Monitor — Playwright live progress reporter.
 *
 * Zero-config: set the PW_TEST_REPORTER environment variable to this file's
 * absolute path. Playwright then loads it *in addition* to the reporters from
 * the config file or the --reporter CLI flag, so your normal output is kept.
 * It can also be listed in playwright.config `reporter: [['list'], [<path>]]`.
 */

const { createLiveWriter } = require('./live-writer.js');

class ClaudeCodeMonitorPlaywrightReporter {
  constructor(options = {}) {
    // list / merge modes are not real test runs (e.g. VS Code "list tests").
    this.inactive = options._mode === 'list' || options._mode === 'merge';
    this.writer = null;
    this.outcomes = new Map();
    this.running = new Map();
  }

  printsToStdio() {
    return false;
  }

  onBegin(config, suite) {
    if (this.inactive) return;
    try {
      this.writer = createLiveWriter('playwright', {
        workers: config && config.workers ? config.workers : null
      });
      this.writer.update({ total: suite.allTests().length });
      this.writer.flushNow();
    } catch {
      this.writer = null;
    }
  }

  onTestBegin(test) {
    if (!this.writer) return;
    try {
      this.running.set(test.id, titleOf(test));
      this.writer.update({ currentTest: titleOf(test) });
    } catch {
      // ignore
    }
  }

  onTestEnd(test, result) {
    if (!this.writer) return;
    try {
      this.running.delete(test.id);
      const willRetry =
        (result.status === 'failed' || result.status === 'timedOut') && result.retry < test.retries;
      if (!willRetry) {
        const outcome = typeof test.outcome === 'function' ? test.outcome() : statusToOutcome(result.status);
        this.outcomes.set(test.id, outcome);
        this.recount();
      }
      const next = this.running.size ? Array.from(this.running.values()).pop() : null;
      this.writer.update({ currentTest: next });
    } catch {
      // ignore
    }
  }

  recount() {
    let passed = 0;
    let failed = 0;
    let skipped = 0;
    let flaky = 0;
    for (const outcome of this.outcomes.values()) {
      if (outcome === 'expected') passed += 1;
      else if (outcome === 'flaky') {
        passed += 1;
        flaky += 1;
      } else if (outcome === 'skipped') skipped += 1;
      else failed += 1;
    }
    this.writer.update({ passed, failed, skipped, flaky, done: passed + failed + skipped });
  }

  onEnd(result) {
    if (!this.writer) return;
    try {
      const status =
        result.status === 'passed'
          ? 'passed'
          : result.status === 'interrupted'
            ? 'interrupted'
            : 'failed';
      this.writer.finish(status, result.duration);
    } catch {
      // ignore
    }
  }
}

function statusToOutcome(status) {
  if (status === 'passed') return 'expected';
  if (status === 'skipped') return 'skipped';
  return 'unexpected';
}

function titleOf(test) {
  try {
    const parts = test.titlePath().filter(Boolean);
    // titlePath = ['', project, file, ...describes, title]; drop the empty root.
    return parts.slice(-3).join(' › ').slice(0, 200);
  } catch {
    return String(test.title || '').slice(0, 200);
  }
}

module.exports = ClaudeCodeMonitorPlaywrightReporter;
