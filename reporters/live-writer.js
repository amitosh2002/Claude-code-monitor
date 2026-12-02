'use strict';

/*
 * Claude Code Monitor — live test progress writer.
 *
 * Shared by the Playwright / Jest / Mocha live reporters. Writes a small JSON
 * progress file to %LOCALAPPDATA%\ClaudeCodeMonitor\live-tests that the
 * monitor reads to show exact "X / Y tests done" progress while a run is in
 * flight. Every operation is best-effort: a failure here must never break or
 * slow down the user's test run.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');

const WRITE_INTERVAL_MS = 300;

function liveDir() {
  if (process.env.CCM_LIVE_DIR) return process.env.CCM_LIVE_DIR;
  const base = process.env.LOCALAPPDATA || process.env.APPDATA || os.homedir();
  return path.join(base, 'ClaudeCodeMonitor', 'live-tests');
}

function createLiveWriter(framework, extra = {}) {
  const startedAt = Date.now();
  const dir = liveDir();
  const file = path.join(dir, `${framework}-${process.pid}-${startedAt}.json`);
  let timer = null;
  let disabled = false;
  let finished = false;

  const state = {
    version: 1,
    framework,
    pid: process.pid,
    ppid: process.ppid,
    cwd: process.cwd(),
    argv: process.argv.slice(1, 12).join(' ').slice(0, 600),
    startedAt,
    updatedAt: startedAt,
    status: 'running',
    total: null,
    done: 0,
    passed: 0,
    failed: 0,
    skipped: 0,
    flaky: 0,
    suitesTotal: null,
    suitesDone: null,
    currentTest: null,
    finishedAt: null,
    durationMs: null,
    ...extra
  };

  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    disabled = true;
  }

  function flush() {
    timer = null;
    if (disabled) return;
    state.updatedAt = Date.now();
    try {
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(state), 'utf8');
      fs.renameSync(tmp, file);
    } catch {
      // Ignore: progress reporting is optional.
    }
  }

  function schedule() {
    if (disabled || timer) return;
    timer = setTimeout(flush, WRITE_INTERVAL_MS);
    if (timer.unref) timer.unref();
  }

  return {
    state,
    update(partial) {
      if (finished && partial && partial.status === 'running') finished = false;
      Object.assign(state, partial);
      schedule();
    },
    finish(status, durationMs) {
      finished = true;
      state.status = status;
      state.currentTest = null;
      state.finishedAt = Date.now();
      state.durationMs = typeof durationMs === 'number' ? Math.round(durationMs) : state.finishedAt - state.startedAt;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      flush();
    },
    flushNow() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      flush();
    },
    disable() {
      disabled = true;
      if (timer) clearTimeout(timer);
      try {
        fs.unlinkSync(file);
      } catch {
        // ignore
      }
    }
  };
}

module.exports = { createLiveWriter, liveDir };
