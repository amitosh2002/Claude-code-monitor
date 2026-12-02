'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { TEST_STATUSES } = require('../../shared/constants');
const { parsePlaywrightReport } = require('./adapters/playwright');
const { parseJestReport } = require('./adapters/jest');
const { parseVitestReport } = require('./adapters/vitest');
const { parseCypressReport } = require('./adapters/cypress');
const { parseMochaReport } = require('./adapters/mocha');

const REPORT_CANDIDATES = [
  { rel: path.join('playwright-report', 'results.json'), parser: parsePlaywrightReport },
  { rel: path.join('test-results', 'results.json'), parser: parsePlaywrightReport },
  { rel: 'results.json', parser: parsePlaywrightReport, framework: 'playwright' },
  { rel: 'jest-results.json', parser: parseJestReport },
  { rel: 'vitest-results.json', parser: parseVitestReport },
  { rel: '.vitest-results.json', parser: parseVitestReport },
  { rel: path.join('cypress', 'results', 'results.json'), parser: parseCypressReport },
  { rel: 'mochawesome.json', parser: parseCypressReport },
  { rel: 'mocha-report.json', parser: parseMochaReport }
];

const NODE_HOSTS = new Set(['node.exe', 'node', 'bun.exe', 'bun', 'deno.exe', 'deno']);
const PYTHON_HOSTS = new Set(['python.exe', 'python3.exe', 'pythonw.exe', 'py.exe', 'python', 'python3']);

// Node flags that consume the following token as their value.
const NODE_FLAGS_WITH_VALUE = new Set([
  '-r',
  '--require',
  '--import',
  '--loader',
  '--experimental-loader',
  '--env-file',
  '-C',
  '--conditions',
  '--title',
  '--inspect-port',
  '--test-reporter',
  '--test-reporter-destination',
  '--test-name-pattern',
  '--test-concurrency'
]);

/**
 * Split a Windows command line into argv-style tokens (handles double quotes).
 */
function tokenizeCommandLine(commandLine) {
  const tokens = [];
  if (!commandLine || typeof commandLine !== 'string') return tokens;
  let current = '';
  let inQuotes = false;
  let hasToken = false;
  for (let i = 0; i < commandLine.length; i++) {
    const ch = commandLine[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      hasToken = true;
      continue;
    }
    if (!inQuotes && (ch === ' ' || ch === '\t')) {
      if (hasToken) {
        tokens.push(current);
        current = '';
        hasToken = false;
      }
      continue;
    }
    current += ch;
    hasToken = true;
  }
  if (hasToken) tokens.push(current);
  return tokens;
}

function normalizeScriptPath(p) {
  return String(p || '')
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .toLowerCase();
}

function hasAnyFlag(args, flags) {
  return args.some((a) => flags.some((f) => a === f || a.startsWith(`${f}=`)));
}

/**
 * Decide whether a single process *is* a test runner (not a launcher, worker,
 * browser, IDE extension or shell that merely mentions a runner name).
 * Returns { framework, isWatch, scriptPath } or null.
 */
function classifyTestProcess(proc) {
  if (!proc || !proc.commandLine) return null;
  const name = String(proc.name || '').toLowerCase();
  const tokens = tokenizeCommandLine(proc.commandLine);
  if (tokens.length === 0) return null;

  if (PYTHON_HOSTS.has(name) || name === 'pytest.exe' || name === 'py.test.exe') {
    if (name === 'pytest.exe' || name === 'py.test.exe') return { framework: 'pytest', isWatch: false, scriptPath: null };
    const mIdx = tokens.indexOf('-m');
    if (mIdx > 0 && /^pytest$|^py\.test$/i.test(tokens[mIdx + 1] || '')) {
      return { framework: 'pytest', isWatch: false, scriptPath: null };
    }
    const script = normalizeScriptPath(tokens.find((t, i) => i > 0 && !t.startsWith('-')));
    if (/\/(pytest|py\.test)(-script\.py|\.exe)?$/.test(script)) return { framework: 'pytest', isWatch: false, scriptPath: null };
    return null;
  }

  if (!NODE_HOSTS.has(name)) return null;

  // Find the script argument after node's own flags.
  let i = 1;
  let nodeTestFlag = false;
  for (; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === '--test') {
      nodeTestFlag = true;
      continue;
    }
    if (t === '-e' || t === '--eval' || t === '-p' || t === '--print') return null;
    if (NODE_FLAGS_WITH_VALUE.has(t)) {
      i += 1;
      continue;
    }
    if (t.startsWith('-')) continue;
    break;
  }
  const scriptRaw = tokens[i];
  const args = tokens.slice(i + 1);
  const script = normalizeScriptPath(scriptRaw);
  const firstArg = args.find((a) => !a.startsWith('-')) || null;

  if (nodeTestFlag) {
    return { framework: 'node:test', isWatch: hasAnyFlag(tokens, ['--watch']), scriptPath: scriptRaw || null };
  }
  if (!script) return null;

  // Playwright test runner: <pkg>/cli.js test ...
  if (/(^|\/)(@playwright\/test|playwright)\/cli\.js$/.test(script) || /(^|\/)\.bin\/playwright(\.js)?$/.test(script)) {
    if (firstArg !== 'test') return null; // show-report, install, codegen, test-server, run-driver...
    if (hasAnyFlag(args, ['--list'])) return null; // test discovery only (e.g. VS Code extension)
    return { framework: 'playwright', isWatch: hasAnyFlag(args, ['--ui', '--ui-host', '--ui-port']), scriptPath: scriptRaw };
  }

  // Jest: jest/bin/jest.js, jest-cli/bin/jest.js, .bin/jest
  if (/(^|\/)(jest|jest-cli)\/bin\/jest(\.js)?$/.test(script) || /(^|\/)\.bin\/jest(\.js)?$/.test(script)) {
    if (hasAnyFlag(args, ['--listTests', '--showConfig', '--version', '--init'])) return null;
    return { framework: 'jest', isWatch: hasAnyFlag(args, ['--watch', '--watchAll']), scriptPath: scriptRaw };
  }

  // Vitest: vitest/vitest.mjs, .bin/vitest
  if (/(^|\/)vitest\/vitest\.mjs$/.test(script) || /(^|\/)\.bin\/vitest(\.mjs|\.js)?$/.test(script)) {
    if (['list', 'init', 'bench'].includes(firstArg)) return null;
    const isWatch = firstArg === 'watch' || firstArg === 'dev' || (hasAnyFlag(args, ['--watch']) && !hasAnyFlag(args, ['--run']));
    return { framework: 'vitest', isWatch, scriptPath: scriptRaw };
  }

  // Mocha: mocha/bin/mocha(.js), mocha/bin/_mocha, mocha/lib/cli/cli.js, .bin/mocha
  if (/(^|\/)mocha\/bin\/_?mocha(\.js)?$/.test(script) || /(^|\/)mocha\/lib\/cli\/cli\.js$/.test(script) || /(^|\/)\.bin\/_?mocha(\.js)?$/.test(script)) {
    return { framework: 'mocha', isWatch: hasAnyFlag(args, ['--watch', '-w']), scriptPath: scriptRaw };
  }

  // Cypress CLI: cypress/bin/cypress run|open
  if (/(^|\/)cypress\/bin\/cypress$/.test(script) || /(^|\/)\.bin\/cypress$/.test(script) || /(^|\/)cypress\/index\.js$/.test(script)) {
    if (firstArg !== 'run' && firstArg !== 'open') return null;
    return { framework: 'cypress', isWatch: firstArg === 'open', scriptPath: scriptRaw };
  }

  return null;
}

/** Backwards-compatible helper used by diagnostics/tests. */
function detectFrameworkFromCommand(commandLine, name = 'node.exe') {
  const result = classifyTestProcess({ name, commandLine });
  return result ? result.framework : null;
}

function inferCwdFromScript(scriptPath) {
  if (!scriptPath) return null;
  const normalized = scriptPath.replace(/\//g, '\\');
  const lower = normalized.toLowerCase();
  if (lower.includes('\\npm-cache\\') || lower.includes('\\_npx\\') || lower.includes('\\appdata\\roaming\\npm\\')) {
    return null;
  }
  const idx = lower.indexOf('\\node_modules\\');
  if (idx > 0 && /^[a-z]:\\/i.test(normalized)) {
    return normalized.slice(0, idx);
  }
  return null;
}

function getAncestors(pid, processMap, maxDepth = 14) {
  const result = [];
  const visited = new Set([pid]);
  let current = processMap.get(pid);
  for (let depth = 0; current && depth < maxDepth; depth++) {
    const parent = processMap.get(current.parentPid);
    if (!parent || visited.has(parent.pid)) break;
    // A parent that started after its child is a recycled PID, not the real parent.
    if (parent.creationDate && current.creationDate && parent.creationDate > current.creationDate + 1000) break;
    visited.add(parent.pid);
    result.push(parent);
    current = parent;
  }
  return result;
}

function shortCommand(commandLine) {
  if (!commandLine) return null;
  const tokens = tokenizeCommandLine(commandLine);
  const pretty = tokens
    .map((t, idx) => {
      if (idx === 0) return path.basename(t).replace(/\.exe$/i, '');
      if (/[\\/]/.test(t) && /node_modules/i.test(t)) {
        const m = /node_modules[\\/]+(?:\.bin[\\/]+\.\.[\\/]+)?((?:@[^\\/]+[\\/]+)?[^\\/]+)/i.exec(t);
        return m ? m[1].replace(/\\/g, '/') : path.basename(t);
      }
      return t.includes(' ') ? `"${t}"` : t;
    })
    .join(' ');
  return pretty.length > 140 ? `${pretty.slice(0, 137)}...` : pretty;
}

/**
 * Detect test-runner processes and collapse launcher/worker chains so that one
 * real test run equals exactly one entry.
 */
function detectTestRunners(processes, { cwdByPid = new Map() } = {}) {
  const processMap = new Map((processes || []).map((p) => [p.pid, p]));
  const candidates = new Map();

  for (const proc of processes || []) {
    const cls = classifyTestProcess(proc);
    if (cls) candidates.set(proc.pid, { proc, ...cls });
  }

  const runners = [];
  for (const cand of candidates.values()) {
    const ancestors = getAncestors(cand.proc.pid, processMap);
    // Keep only the top-most runner process of a chain (e.g. a runner that re-spawns itself).
    if (ancestors.some((a) => candidates.has(a.pid) && candidates.get(a.pid).framework === cand.framework)) {
      continue;
    }

    let cwd = inferCwdFromScript(cand.scriptPath);
    let claudeSessionPid = null;
    for (const a of ancestors) {
      if (cwdByPid.has(a.pid)) {
        claudeSessionPid = a.pid;
        if (!cwd) cwd = cwdByPid.get(a.pid);
        break;
      }
    }
    if (!cwd) {
      for (const a of ancestors) {
        const inferred = inferCwdFromScript(
          tokenizeCommandLine(a.commandLine).find((t) => /node_modules/i.test(t)) || null
        );
        if (inferred) {
          cwd = inferred;
          break;
        }
      }
    }

    runners.push({
      pid: cand.proc.pid,
      creationDate: cand.proc.creationDate || null,
      framework: cand.framework,
      isWatch: cand.isWatch,
      cwd,
      claudeSessionPid,
      command: shortCommand(cand.proc.commandLine)
    });
  }

  return runners;
}

const ROOT_HOSTS = new Set([
  'explorer.exe',
  'services.exe',
  'svchost.exe',
  'wininit.exe',
  'winlogon.exe',
  'userinit.exe',
  'windowsterminal.exe',
  'openconsole.exe',
  'conhost.exe'
]);
const LAUNCHER_NAMES = new Set(['bash.exe', 'sh.exe', 'cmd.exe', 'node.exe', 'pwsh.exe', 'powershell.exe', 'bun.exe', 'python.exe', 'py.exe']);

/**
 * Activity facts for a runner process tree:
 *  - subtreeCpuMs: CPU time of the runner and all its descendants
 *  - descendants: number of live child processes (workers, browsers, servers)
 *  - orphaned: the shell/Claude session that launched it has exited
 *  - killRootPid: top-most process of the orphaned launch chain (or the runner itself)
 */
function analyzeRunnerActivity(pid, processes) {
  const processMap = new Map((processes || []).map((p) => [p.pid, p]));
  const childrenOf = new Map();
  for (const p of processes || []) {
    if (!childrenOf.has(p.parentPid)) childrenOf.set(p.parentPid, []);
    childrenOf.get(p.parentPid).push(p);
  }

  let subtreeCpuMs = 0;
  let descendants = 0;
  const stack = [pid];
  const seen = new Set();
  while (stack.length) {
    const cur = stack.pop();
    if (seen.has(cur)) continue;
    seen.add(cur);
    const proc = processMap.get(cur);
    if (!proc) continue;
    subtreeCpuMs += Number(proc.cpuMs || 0);
    for (const child of childrenOf.get(cur) || []) {
      if (proc.creationDate && child.creationDate && child.creationDate < proc.creationDate - 1000) continue; // recycled PID
      descendants += 1;
      stack.push(child.pid);
    }
  }

  // Walk the launch chain upward through launcher processes only.
  let orphaned = false;
  let killRootPid = pid;
  let cur = processMap.get(pid);
  for (let depth = 0; cur && depth < 12; depth++) {
    const parent = processMap.get(cur.parentPid);
    const parentRecycled = parent && parent.creationDate && cur.creationDate && parent.creationDate > cur.creationDate + 1000;
    if (!parent || parentRecycled) {
      orphaned = !ROOT_HOSTS.has(String(cur.name || '').toLowerCase());
      if (orphaned) killRootPid = cur.pid;
      break;
    }
    const parentName = String(parent.name || '').toLowerCase();
    if (!LAUNCHER_NAMES.has(parentName)) break; // reached a terminal, IDE or Claude process: still attached
    cur = parent;
  }

  return { subtreeCpuMs, descendants, orphaned, killRootPid: orphaned ? killRootPid : pid };
}

function isPidOrAncestor(runnerPid, childPid, processMap) {
  if (runnerPid === childPid) return true;
  return getAncestors(childPid, processMap).some((a) => a.pid === runnerPid);
}

function liveCounts(live) {
  const passed = Number(live.passed || 0);
  const failed = Number(live.failed || 0);
  const skipped = Number(live.skipped || 0);
  return {
    passedCount: passed,
    failedCount: failed,
    skippedCount: skipped,
    flakyCount: Number(live.flaky || 0),
    totalCount: typeof live.total === 'number' && live.total > 0 ? live.total : null,
    suitesTotal: typeof live.suitesTotal === 'number' ? live.suitesTotal : null,
    suitesDone: typeof live.suitesDone === 'number' ? live.suitesDone : null,
    countsReliable: true,
    progressSource: 'live'
  };
}

function statusFromCounts(failed) {
  return failed > 0 ? TEST_STATUSES.FAILED : TEST_STATUSES.PASSED;
}

function findReportForRun(run) {
  if (!run.cwd) return null;
  let best = null;
  for (const candidate of REPORT_CANDIDATES) {
    const fullPath = path.join(run.cwd, candidate.rel);
    let stat;
    try {
      stat = fs.statSync(fullPath);
    } catch {
      continue;
    }
    if (!stat.isFile() || stat.mtimeMs < (run.startedAt || 0) - 2000) continue;
    const parsed = candidate.parser(fullPath, run.cwd);
    if (!parsed || (candidate.framework && parsed.framework !== candidate.framework)) continue;
    if (run.framework && parsed.framework !== run.framework && !(run.framework === 'cypress' && parsed.framework === 'mocha')) continue;
    if (!best || stat.mtimeMs > best.mtimeMs) best = { parsed, mtimeMs: stat.mtimeMs };
  }
  return best;
}

/**
 * Reconcile running test processes, live progress files and report files into
 * test-run records to upsert.
 *
 * @param {object} params
 * @param {Array} params.processes        current Windows processes
 * @param {Array} params.openRuns         DB runs still marked running
 * @param {Array} params.recentRuns       recent DB runs (dedupe of report history)
 * @param {Array} params.liveRecords      parsed live progress files
 * @param {Array} params.projects         monitored projects (report history scan)
 * @param {Map}   params.cwdByPid         Claude session pid -> cwd
 * @param {Function} params.resolveProjectId cwd -> project id
 */
function reconcileTestRuns({
  processes = [],
  openRuns = [],
  recentRuns = [],
  liveRecords = [],
  projects = [],
  cwdByPid = new Map(),
  resolveProjectId = () => null,
  now = Date.now()
} = {}) {
  const processMap = new Map(processes.map((p) => [p.pid, p]));
  const runners = detectTestRunners(processes, { cwdByPid });
  const results = new Map();
  const usedLiveFiles = new Set();

  const liveByFile = new Map(liveRecords.map((l) => [l.file, l]));

  // 1. Currently running runner processes (+ their live progress file, if any)
  for (const runner of runners) {
    const id = `proc-${runner.framework.replace(/[^a-z]/gi, '')}-${runner.pid}-${runner.creationDate || 0}`;
    const live = liveRecords
      .filter(
        (l) =>
          !usedLiveFiles.has(l.file) &&
          (l.framework === runner.framework || runner.framework === 'cypress') &&
          (!runner.creationDate || l.startedAt >= runner.creationDate - 5000) &&
          isPidOrAncestor(runner.pid, l.pid, processMap)
      )
      .sort((a, b) => b.startedAt - a.startedAt)[0];
    if (live) usedLiveFiles.add(live.file);

    const cwd = (live && live.cwd) || runner.cwd || null;
    const run = {
      id,
      framework: runner.framework,
      pid: runner.pid,
      cwd,
      projectId: resolveProjectId(cwd),
      command: runner.command,
      isWatch: runner.isWatch,
      source: 'process',
      startedAt: runner.creationDate || now,
      finishedAt: null,
      durationMs: null,
      status: TEST_STATUSES.RUNNING,
      currentTest: null,
      liveFile: null
    };
    if (live) {
      Object.assign(run, liveCounts(live), { currentTest: live.currentTest || null, liveFile: live.file });
      // Watch mode keeps the process alive between cycles: show the last cycle's result.
      if (runner.isWatch && live.status !== 'running') run.lastCycleStatus = live.status;
    }
    results.set(id, run);
  }

  // 2. Finalize runs whose process has exited
  for (const prev of openRuns) {
    if (results.has(prev.id)) continue;
    if (prev.id.startsWith('live-')) continue; // handled in step 3
    const alive = prev.pid && processMap.has(prev.pid);
    if (alive && prev.source !== 'process') continue;

    const finalized = { ...prev, finishedAt: now, currentTest: null };
    let live = prev.liveFile ? liveByFile.get(prev.liveFile) : null;
    if (!live && prev.pid) {
      live = liveRecords.find(
        (l) => !usedLiveFiles.has(l.file) && l.pid === prev.pid && l.startedAt >= (prev.startedAt || 0) - 5000
      );
    }

    if (live) {
      usedLiveFiles.add(live.file);
      Object.assign(finalized, liveCounts(live), { liveFile: live.file });
      finalized.status =
        live.status === 'running' ? TEST_STATUSES.INTERRUPTED : live.status || statusFromCounts(live.failed);
      finalized.durationMs = live.durationMs || Math.max(0, (live.finishedAt || now) - (prev.startedAt || now));
      finalized.finishedAt = live.finishedAt || now;
    } else {
      const report = findReportForRun(prev);
      if (report) {
        Object.assign(finalized, {
          status: report.parsed.status,
          passedCount: report.parsed.passedCount,
          failedCount: report.parsed.failedCount,
          skippedCount: report.parsed.skippedCount,
          totalCount: report.parsed.totalCount,
          countsReliable: report.parsed.countsReliable,
          reportPath: report.parsed.reportPath,
          progressSource: 'report',
          durationMs: report.parsed.durationMs || Math.max(0, now - (prev.startedAt || now))
        });
      } else if (prev.countsReliable && (prev.passedCount != null || prev.failedCount != null)) {
        finalized.status = statusFromCounts(prev.failedCount || 0);
        finalized.durationMs = prev.durationMs || Math.max(0, now - (prev.startedAt || now));
      } else {
        finalized.status = TEST_STATUSES.FINISHED;
        finalized.durationMs = Math.max(0, now - (prev.startedAt || now));
      }
    }
    results.set(prev.id, finalized);
  }

  // 3. Live files with no detected process (very short runs, unusual launchers)
  const knownLiveFiles = new Map(
    [...openRuns, ...recentRuns].filter((r) => r.liveFile).map((r) => [r.liveFile, r.id])
  );
  for (const live of liveRecords) {
    if (usedLiveFiles.has(live.file)) continue;
    const knownId = knownLiveFiles.get(live.file);
    if (knownId && !knownId.startsWith('live-')) continue;
    if (now - (live.updatedAt || 0) > 6 * 60 * 60 * 1000) continue;
    const alive = processMap.has(live.pid);
    // Reporter started after the last process scan: wait for the scan to link it to its runner.
    if (!alive && live.status === 'running' && !knownId && now - (live.updatedAt || 0) < 15000) continue;
    const id = knownId || `live-${String(live.framework).replace(/[^a-z]/gi, '')}-${live.pid}-${live.startedAt}`;
    const status =
      live.status === 'running' ? (alive ? TEST_STATUSES.RUNNING : TEST_STATUSES.INTERRUPTED) : live.status;
    results.set(id, {
      id,
      framework: live.framework,
      pid: live.pid,
      cwd: live.cwd || null,
      projectId: resolveProjectId(live.cwd),
      command: live.argv ? shortCommand(`node ${live.argv}`) : live.framework,
      isWatch: Boolean(live.watch),
      source: 'live',
      startedAt: live.startedAt,
      finishedAt: status === TEST_STATUSES.RUNNING ? null : live.finishedAt || now,
      durationMs: status === TEST_STATUSES.RUNNING ? null : live.durationMs || Math.max(0, now - live.startedAt),
      status,
      currentTest: status === TEST_STATUSES.RUNNING ? live.currentTest || null : null,
      liveFile: live.file,
      ...liveCounts(live)
    });
    usedLiveFiles.add(live.file);
  }

  // 4. History from machine-readable report files in monitored projects
  const recentById = new Set(recentRuns.map((r) => r.id));
  const allKnown = [...recentRuns, ...results.values()];
  for (const project of projects || []) {
    if (!project.path) continue;
    for (const candidate of REPORT_CANDIDATES) {
      if (candidate.framework) continue; // ambiguous generic names only matched against live runs
      const fullPath = path.join(project.path, candidate.rel);
      let stat;
      try {
        stat = fs.statSync(fullPath);
      } catch {
        continue;
      }
      if (!stat.isFile()) continue;
      const id = `report-${crypto.createHash('sha1').update(fullPath.toLowerCase()).digest('hex').slice(0, 10)}-${Math.round(stat.mtimeMs)}`;
      if (recentById.has(id) || results.has(id)) continue;
      const duplicate = allKnown.some(
        (r) =>
          (r.reportPath && r.reportPath.toLowerCase() === fullPath.toLowerCase() && Math.abs((r.finishedAt || 0) - stat.mtimeMs) < 120000) ||
          (r.cwd &&
            r.cwd.toLowerCase().startsWith(project.path.toLowerCase()) &&
            r.finishedAt &&
            Math.abs(r.finishedAt - stat.mtimeMs) < 120000)
      );
      if (duplicate) continue;
      if (now - stat.mtimeMs > 14 * 24 * 60 * 60 * 1000) continue;
      const parsed = candidate.parser(fullPath, project.path);
      if (!parsed) continue;
      results.set(id, {
        id,
        ...parsed,
        projectId: project.id,
        cwd: project.path,
        progressSource: 'report',
        finishedAt: Math.round(stat.mtimeMs),
        startedAt: Math.round(stat.mtimeMs - (parsed.durationMs || 0)),
        pid: null
      });
    }
  }

  return Array.from(results.values());
}

module.exports = {
  REPORT_CANDIDATES,
  tokenizeCommandLine,
  classifyTestProcess,
  detectFrameworkFromCommand,
  detectTestRunners,
  getAncestors,
  analyzeRunnerActivity,
  inferCwdFromScript,
  shortCommand,
  reconcileTestRuns
};
