/*
 * Claude Code Monitor — Vitest live progress reporter (Vitest 1.x – 4.x).
 *
 * vitest.config: test: { reporters: ['default', '<absolute path to this file>'] }
 * or CLI: vitest run --reporter=default --reporter=<absolute path>
 *
 * Self-contained ESM (only node: builtins) so Vitest's module runner can load it
 * from outside the project. Every operation is best-effort and never throws.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

function liveDir() {
  if (process.env.CCM_LIVE_DIR) return process.env.CCM_LIVE_DIR;
  const base = process.env.LOCALAPPDATA || process.env.APPDATA || os.homedir();
  return path.join(base, 'ClaudeCodeMonitor', 'live-tests');
}

function createWriter() {
  const startedAt = Date.now();
  const dir = liveDir();
  const file = path.join(dir, `vitest-${process.pid}-${startedAt}.json`);
  let timer = null;
  let disabled = false;
  const state = {
    version: 1,
    framework: 'vitest',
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
    durationMs: null
  };
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    disabled = true;
  }
  const flush = () => {
    timer = null;
    if (disabled) return;
    state.updatedAt = Date.now();
    try {
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(state), 'utf8');
      fs.renameSync(`${file}.tmp`, file);
    } catch {
      // ignore
    }
  };
  return {
    state,
    update(partial) {
      Object.assign(state, partial);
      if (!disabled && !timer) {
        timer = setTimeout(flush, 300);
        if (timer.unref) timer.unref();
      }
    },
    flushNow() {
      if (timer) clearTimeout(timer);
      flush();
    }
  };
}

function* walkLegacyTasks(tasks) {
  for (const task of tasks || []) {
    if (!task) continue;
    if (task.type === 'test' || task.type === 'custom') yield task;
    if (Array.isArray(task.tasks)) yield* walkLegacyTasks(task.tasks);
  }
}

export default class ClaudeCodeMonitorVitestReporter {
  constructor() {
    this.ctx = null;
    this.writer = null;
    this.modules = new Set();
    this.runStartedAt = Date.now();
  }

  onInit(ctx) {
    this.ctx = ctx;
  }

  ensureWriter() {
    if (!this.writer) {
      try {
        this.writer = createWriter();
      } catch {
        this.writer = null;
      }
    }
    return this.writer;
  }

  startRun(specCount) {
    if (!this.ensureWriter()) return;
    this.modules.clear();
    this.runStartedAt = Date.now();
    this.writer.update({
      status: 'running',
      startedAt: this.runStartedAt,
      total: null,
      done: 0,
      passed: 0,
      failed: 0,
      skipped: 0,
      suitesTotal: typeof specCount === 'number' ? specCount : null,
      suitesDone: 0,
      finishedAt: null,
      durationMs: null
    });
    this.writer.flushNow();
  }

  // ---- Vitest >= 3 reporter API ----
  onTestRunStart(specifications) {
    this.startRun(Array.isArray(specifications) ? specifications.length : null);
  }

  onTestModuleCollected(testModule) {
    if (testModule) this.modules.add(testModule);
    this.recount();
  }

  onTestCaseResult(testCase) {
    try {
      if (this.writer && testCase) this.writer.update({ currentTest: String(testCase.fullName || testCase.name || '').slice(0, 200) });
    } catch {
      // ignore
    }
    this.recount();
  }

  onTestModuleEnd() {
    this.recount();
  }

  onTestRunEnd(testModules, unhandledErrors, reason) {
    if (Array.isArray(testModules)) testModules.forEach((m) => this.modules.add(m));
    this.recount();
    this.finish(reason === 'interrupted' || reason === 'failed' ? reason : null, unhandledErrors);
  }

  // ---- Vitest 1.x / 2.x reporter API ----
  onPathsCollected(paths) {
    if (!this.writer || this.writer.state.status !== 'running') this.startRun(Array.isArray(paths) ? paths.length : null);
  }

  onCollected() {
    this.recount();
  }

  onTaskUpdate() {
    if (this.modules.size === 0) this.recount();
  }

  onFinished(files, errors) {
    if (this.writer && this.writer.state.finishedAt) return;
    this.recount();
    this.finish(null, errors);
  }

  onWatcherRerun() {
    this.startRun(null);
  }

  recount() {
    if (!this.ensureWriter()) return;
    try {
      let total = 0;
      let passed = 0;
      let failed = 0;
      let skipped = 0;
      let suitesDone = 0;

      if (this.modules.size > 0) {
        for (const mod of this.modules) {
          const modState = typeof mod.state === 'function' ? mod.state() : null;
          if (modState && modState !== 'pending' && modState !== 'queued') suitesDone += 1;
          const tests = mod.children && typeof mod.children.allTests === 'function' ? Array.from(mod.children.allTests()) : [];
          for (const t of tests) {
            total += 1;
            const st = typeof t.result === 'function' ? t.result()?.state : null;
            if (st === 'passed') passed += 1;
            else if (st === 'failed') failed += 1;
            else if (st === 'skipped') skipped += 1;
          }
        }
      } else {
        const files = this.ctx?.state?.getFiles ? this.ctx.state.getFiles() : [];
        for (const f of files) {
          if (f.result && (f.result.state === 'pass' || f.result.state === 'fail' || f.result.state === 'skip')) suitesDone += 1;
          for (const t of walkLegacyTasks(f.tasks)) {
            total += 1;
            const st = t.result?.state;
            if (st === 'pass') passed += 1;
            else if (st === 'fail') failed += 1;
            else if (t.mode === 'skip' || t.mode === 'todo' || st === 'skip' || st === 'todo') skipped += 1;
          }
        }
      }

      this.writer.update({
        total: total || null,
        passed,
        failed,
        skipped,
        done: passed + failed + skipped,
        suitesDone
      });
    } catch {
      // ignore
    }
  }

  finish(forcedStatus, errors) {
    if (!this.writer) return;
    const s = this.writer.state;
    const hasErrors = Array.isArray(errors) && errors.length > 0;
    const status = forcedStatus || (s.failed > 0 || hasErrors ? 'failed' : 'passed');
    const finishedAt = Date.now();
    this.writer.update({ status, currentTest: null, finishedAt, durationMs: finishedAt - this.runStartedAt });
    this.writer.flushNow();
  }
}
