'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { SESSION_STATES, TEST_STATUSES } = require('../../shared/constants');
const { scanWindowsProcessesDetailed } = require('../windows/processScanner');
const { createHookReceiver } = require('../claude/hookReceiver');
const { applyHookEvent } = require('../claude/sessionStateMachine');
const { reconcileClaudeSessions } = require('../claude/sessionDiscovery');
const { execFile } = require('child_process');
const { reconcileTestRuns, shortCommand, analyzeRunnerActivity } = require('../tests/testDetector');
const { readLiveRecords, watchLiveDir } = require('../tests/liveProgress');
const { parseRunnerSummary, looksLikeTestCommand, guessFrameworkFromCommand } = require('../tests/summaryParser');
const { scanListeningTcpPorts, reconcilePortObservations } = require('../ports/portScanner');
const { probeLocalHttp, probeHostFor } = require('../ports/healthChecker');
const { scanProjects, inspectFolder, normalizeUserPath, projectIdForPath, readGitBranch } = require('../projects/projectScanner');
const { getLiveTestsDir } = require('../../shared/paths');

const OPEN_SESSION = (s) => s.status !== SESSION_STATES.ENDED && s.status !== SESSION_STATES.COMPLETED;
const BUSY_STATES = new Set([SESSION_STATES.WORKING, SESSION_STATES.RUNNING_COMMAND, SESSION_STATES.STARTING]);
const FRAMEWORK_LABELS = {
  playwright: 'Playwright',
  cypress: 'Cypress',
  jest: 'Jest',
  vitest: 'Vitest',
  mocha: 'Mocha',
  pytest: 'pytest',
  'node:test': 'node:test'
};
const E2E_FRAMEWORKS = new Set(['playwright', 'cypress']);
const MAX_ACTIVITY = 60;

function formatDurationShort(ms) {
  if (!ms || ms < 0) return null;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

function sameOrInside(child, parent) {
  if (!child || !parent) return false;
  const c = String(child).toLowerCase().replace(/[\\/]+$/, '');
  const p = String(parent).toLowerCase().replace(/[\\/]+$/, '');
  return c === p || c.startsWith(`${p}\\`);
}

function createMonitorEngine({
  settingsRepo,
  projectsRepo,
  sessionsRepo,
  testRunsRepo,
  portsRepo,
  claudeDir,
  liveDir = getLiveTestsDir(),
  scanProcesses = scanWindowsProcessesDetailed,
  scanPorts = scanListeningTcpPorts,
  intervalMs = 3000,
  enableHookReceiver = true
}) {
  const listeners = new Set();
  let intervalHandle = null;
  let stopLiveWatch = null;
  let scanning = false;
  let rescanRequested = false;
  let lastUpdatedAt = Date.now();
  let lastProcesses = [];
  let baselineDone = false;
  let emitTimer = null;
  const activity = [];

  const adapterHealth = {
    claude: { status: 'ready', message: 'Starting' },
    tests: { status: 'ready', message: 'Starting' },
    ports: { status: 'ready', message: 'Starting' },
    projects: { status: 'ready', message: 'Starting' }
  };

  function pushActivity(kind, color, text, ts = Date.now()) {
    if (!baselineDone) return;
    activity.unshift({ id: crypto.randomUUID(), ts, kind, color, text });
    if (activity.length > MAX_ACTIVITY) activity.length = MAX_ACTIVITY;
  }

  function resolveProjectId(cwd) {
    if (!cwd) return null;
    const projects = projectsRepo.listActive();
    // Longest matching path wins (e.g. repo\e2e prefers a project registered at repo\e2e over repo).
    let best = null;
    for (const p of projects) {
      if (sameOrInside(cwd, p.path) && (!best || p.path.length > best.path.length)) best = p;
    }
    return best ? best.id : null;
  }

  function sessionLabel(s) {
    return s.name || s.projectName || (s.cwd ? path.basename(s.cwd) : null) || 'Claude session';
  }

  function runLabel(r) {
    const project = r.projectName || (r.cwd ? path.basename(r.cwd) : null);
    return `${FRAMEWORK_LABELS[r.framework] || r.framework}${project ? ` · ${project}` : ''}`;
  }

  // ---------- Claude hooks ----------
  function applyOutputSummary({ summary, command, cwd, ts }) {
    const framework = summary.framework || guessFrameworkFromCommand(command);
    const recent = testRunsRepo.listRecent(40);
    const windowStart = ts - (summary.durationMs || 0) - 15 * 60 * 1000;
    const candidates = recent
      .filter(
        (r) =>
          !(r.countsReliable && r.progressSource === 'live') &&
          (!framework || r.framework === framework) &&
          r.startedAt <= ts + 2000 &&
          r.startedAt >= windowStart &&
          (r.status === TEST_STATUSES.RUNNING || (r.finishedAt && Math.abs(r.finishedAt - ts) < 120000))
      )
      .sort((a, b) => {
        const aCwd = sameOrInside(a.cwd, cwd) || sameOrInside(cwd, a.cwd) ? 1 : 0;
        const bCwd = sameOrInside(b.cwd, cwd) || sameOrInside(cwd, b.cwd) ? 1 : 0;
        return bCwd - aCwd || b.startedAt - a.startedAt;
      });

    const counts = {
      passedCount: summary.passed,
      failedCount: summary.failed,
      skippedCount: summary.skipped,
      flakyCount: summary.flaky,
      totalCount: summary.total,
      countsReliable: true,
      progressSource: 'output'
    };
    const target = candidates[0];
    if (target) {
      const status = target.status === TEST_STATUSES.RUNNING ? TEST_STATUSES.RUNNING : summary.failed > 0 ? TEST_STATUSES.FAILED : TEST_STATUSES.PASSED;
      testRunsRepo.upsert({ ...target, ...counts, status, durationMs: target.durationMs || summary.durationMs });
      if (status !== TEST_STATUSES.RUNNING && target.status !== status) {
        pushActivity('tests', summary.failed > 0 ? 'red' : 'green', `${runLabel(target)} — ${summary.passed} passed, ${summary.failed} failed`, ts);
      }
      return;
    }
    const id = `out-${crypto.createHash('sha1').update(`${command}|${ts}`).digest('hex').slice(0, 16)}`;
    const run = {
      id,
      framework: framework || 'tests',
      cwd: cwd || null,
      projectId: resolveProjectId(cwd),
      command: shortCommand(command) || command,
      status: summary.failed > 0 ? TEST_STATUSES.FAILED : TEST_STATUSES.PASSED,
      ...counts,
      durationMs: summary.durationMs,
      source: 'claude-output',
      startedAt: ts - (summary.durationMs || 0),
      finishedAt: ts
    };
    testRunsRepo.upsert(run);
    pushActivity('tests', summary.failed > 0 ? 'red' : 'green', `${runLabel(run)} — ${summary.passed} passed, ${summary.failed} failed`, ts);
  }

  function handleHookPayload(payload) {
    try {
      const sessionId = payload.session_id || `hook-${Date.now()}`;
      const existing = sessionsRepo.getById(sessionId);
      const next = applyHookEvent(existing, payload);
      next.statusUpdatedAt = payload.timestamp || Date.now();
      if (!next.projectId && next.cwd) next.projectId = resolveProjectId(next.cwd);
      sessionsRepo.upsert(next);
      sessionsRepo.addEvent({
        id: crypto.randomUUID(),
        sessionId: next.id,
        eventType: payload.hook_event_name || 'HookEvent',
        source: 'hook',
        summary: payload.tool_name || payload.notification_type || null,
        timestamp: payload.timestamp || Date.now()
      });

      if (payload.hook_event_name === 'PermissionRequest' || (payload.hook_event_name === 'Notification' && next.status === SESSION_STATES.WAITING_FOR_PERMISSION)) {
        pushActivity('session', 'amber', `Claude needs permission — ${sessionLabel({ ...existing, ...next })}`);
      }

      if (payload.hook_event_name === 'PostToolUse' && /^(Bash|PowerShell)$/i.test(payload.tool_name || '')) {
        const command = payload.tool_input && payload.tool_input.command;
        if (looksLikeTestCommand(command)) {
          const resp = payload.tool_response;
          const text =
            typeof resp === 'string'
              ? resp
              : resp && typeof resp === 'object'
                ? [resp.stdout, resp.stderr, resp.output].filter((x) => typeof x === 'string').join('\n')
                : '';
          const summary = parseRunnerSummary(text);
          if (summary) {
            applyOutputSummary({ summary, command, cwd: payload.cwd || next.cwd, ts: payload.timestamp || Date.now() });
          }
        }
      }
      scheduleEmit();
    } catch (err) {
      adapterHealth.claude = { status: 'degraded', message: err.message };
    }
  }

  const hookReceiver = enableHookReceiver ? createHookReceiver({ onEvent: handleHookPayload }) : null;

  // ---------- Projects ----------
  function normalizeFolderList(list) {
    const out = [];
    const seen = new Set();
    for (const raw of Array.isArray(list) ? list : []) {
      const norm = normalizeUserPath(raw);
      if (!norm || seen.has(norm.toLowerCase())) continue;
      seen.add(norm.toLowerCase());
      out.push(norm);
    }
    return out;
  }

  function normalizeStoredFolders() {
    const settings = settingsRepo.getAll();
    for (const key of ['monitoredFolders', 'excludedFolders']) {
      const current = settings[key] || [];
      const normalized = normalizeFolderList(current);
      if (JSON.stringify(current) !== JSON.stringify(normalized)) settingsRepo.set(key, normalized);
    }
  }

  function rescanProjects() {
    try {
      const settings = settingsRepo.getAll();
      const before = new Set(projectsRepo.listActive().map((p) => p.path.toLowerCase()));
      const discovered = scanProjects({
        monitoredFolders: settings.monitoredFolders || [],
        excludedFolders: settings.excludedFolders || []
      });
      const keep = new Set(discovered.map((p) => p.path.toLowerCase()));
      for (const proj of discovered) {
        projectsRepo.upsert(proj);
        if (!before.has(proj.path.toLowerCase())) pushActivity('project', 'purple', `Project added — ${proj.name}`);
      }
      // Drop projects whose monitored folder was removed (session-detected projects are kept).
      for (const p of projectsRepo.listActive()) {
        if ((p.source === 'monitored' || p.source === 'discovered') && !keep.has(p.path.toLowerCase())) {
          projectsRepo.remove(p.id);
        }
      }
      adapterHealth.projects = { status: 'healthy', message: `${discovered.length} project(s)` };
    } catch (err) {
      adapterHealth.projects = { status: 'degraded', message: err.message };
    }
  }

  function ensureSessionProjects(openSessions) {
    const projects = projectsRepo.listActive();
    for (const s of openSessions) {
      if (!s.cwd) continue;
      if (projects.some((p) => sameOrInside(s.cwd, p.path))) continue;
      let isDir = false;
      try {
        isDir = fs.statSync(s.cwd).isDirectory();
      } catch {
        isDir = false;
      }
      if (!isDir) continue;
      const dir = path.resolve(s.cwd).replace(/^([a-z]):/, (d) => d.toUpperCase());
      const git = readGitBranch(dir);
      const created = projectsRepo.upsert({
        id: projectIdForPath(dir),
        name: path.basename(dir) || dir,
        path: dir,
        isGitRepo: git.isGitRepo,
        gitBranch: git.gitBranch,
        source: 'session'
      });
      if (created) {
        projects.push(created);
        pushActivity('project', 'purple', `Project detected — ${created.name}`);
      }
    }
  }

  function addProjectFolder(rawPath) {
    const inspected = inspectFolder(rawPath);
    if (!inspected.ok) return { ok: false, error: inspected.error, path: inspected.path || null };
    const settings = settingsRepo.getAll();
    const current = normalizeFolderList(settings.monitoredFolders || []);
    const excluded = normalizeFolderList(settings.excludedFolders || []).filter(
      (f) => f.toLowerCase() !== inspected.path.toLowerCase()
    );
    const already = current.some((f) => f.toLowerCase() === inspected.path.toLowerCase());
    if (!already) current.push(inspected.path);
    settingsRepo.updateMany({ monitoredFolders: current, excludedFolders: excluded });
    rescanProjects();
    scheduleEmit(true);
    requestReconcile();
    return {
      ok: true,
      path: inspected.path,
      alreadyMonitored: already,
      projects: inspected.projects.map((p) => ({ name: p.name, path: p.path }))
    };
  }

  function removeProjectFolder(rawPath) {
    const target = normalizeUserPath(rawPath);
    if (!target) return { ok: false, error: 'Invalid path' };
    const settings = settingsRepo.getAll();
    const monitored = normalizeFolderList(settings.monitoredFolders || []);
    const isRoot = monitored.some((f) => f.toLowerCase() === target.toLowerCase());
    if (isRoot) {
      settingsRepo.set(
        'monitoredFolders',
        monitored.filter((f) => f.toLowerCase() !== target.toLowerCase())
      );
    } else {
      const excluded = normalizeFolderList(settings.excludedFolders || []);
      if (!excluded.some((f) => f.toLowerCase() === target.toLowerCase())) excluded.push(target);
      settingsRepo.set('excludedFolders', excluded);
      const project = projectsRepo.findByPath(target);
      if (project) projectsRepo.remove(project.id);
    }
    rescanProjects();
    scheduleEmit(true);
    return { ok: true, removedRoot: isRoot };
  }

  // ---------- Tests ----------
  function cwdByPidFromSessions() {
    const map = new Map();
    for (const s of sessionsRepo.listOpen()) {
      if (s.pid && s.cwd) map.set(s.pid, s.cwd);
    }
    return map;
  }

  function runSignature(r) {
    return [
      r.status,
      r.passedCount,
      r.failedCount,
      r.skippedCount,
      r.totalCount,
      r.suitesDone,
      r.currentTest,
      r.finishedAt,
      r.liveFile,
      r.projectId,
      r.isWatch ? 1 : 0
    ].join('|');
  }

  function reconcileTests(processes, fresh = false) {
    const openRuns = testRunsRepo.listRunning();
    const recentRuns = testRunsRepo.listRecent(80);
    const knownById = new Map([...recentRuns, ...openRuns].map((r) => [r.id, r]));
    const monitoredProjects = projectsRepo.listActive().filter((p) => p.source !== 'session');

    const runs = reconcileTestRuns({
      processes,
      openRuns,
      recentRuns,
      liveRecords: readLiveRecords(liveDir),
      projects: monitoredProjects,
      cwdByPid: cwdByPidFromSessions(),
      resolveProjectId
    });

    const claimedLiveFiles = new Set(runs.filter((r) => !r.id.startsWith('live-') && r.liveFile).map((r) => r.liveFile));
    let changed = false;
    for (const run of runs) {
      const prev = knownById.get(run.id);
      if (prev && runSignature({ ...prev, ...run }) === runSignature(prev) && prev.status === run.status) continue;
      testRunsRepo.upsert(run);
      changed = true;
      if (!prev && run.status === TEST_STATUSES.RUNNING) {
        pushActivity('tests', 'blue', `${E2E_FRAMEWORKS.has(run.framework) ? 'E2E tests' : 'Tests'} started — ${runLabel(run)}`, run.startedAt);
      } else if (prev && prev.status === TEST_STATUSES.RUNNING && run.status !== TEST_STATUSES.RUNNING) {
        const dur = formatDurationShort(run.durationMs);
        const counts = run.countsReliable ? ` — ${run.passedCount || 0} passed, ${run.failedCount || 0} failed` : '';
        const color = run.status === TEST_STATUSES.FAILED ? 'red' : run.status === TEST_STATUSES.PASSED ? 'green' : 'gray';
        pushActivity('tests', color, `${runLabel(run)} ${run.status === TEST_STATUSES.FINISHED ? 'finished' : run.status}${counts}${dur ? ` (${dur})` : ''}`);
      } else if (!prev && run.source === 'report') {
        // history import, no activity entry
      }
    }
    // A live-only run created before its process was detected is superseded by the process run.
    for (const open of openRuns) {
      if (open.id.startsWith('live-') && open.liveFile && claimedLiveFiles.has(open.liveFile)) {
        testRunsRepo.remove(open.id);
        changed = true;
      }
    }
    if (fresh) trackRunActivity(runs, processes);
    adapterHealth.tests = { status: 'healthy', message: 'Active' };
    return changed;
  }

  // ---------- Stalled-run detection ----------
  // A runner whose whole process tree uses no CPU for STALL_IDLE_MS is hung, not "running"
  // (e.g. a Playwright run left behind when the Claude session that launched it exited).
  const STALL_IDLE_MS = 3 * 60 * 1000;
  const CPU_ACTIVE_DELTA_MS = 250;
  const runActivity = new Map();

  function trackRunActivity(runs, processes) {
    const now = Date.now();
    const runningIds = new Set();
    for (const run of runs) {
      if (run.status !== TEST_STATUSES.RUNNING || !run.pid || run.source !== 'process') continue;
      runningIds.add(run.id);
      const facts = analyzeRunnerActivity(run.pid, processes);
      const prev = runActivity.get(run.id);
      const entry = prev ? { ...prev } : { cpuMs: facts.subtreeCpuMs, activeAt: now, stalled: false };
      if (facts.subtreeCpuMs - entry.cpuMs >= CPU_ACTIVE_DELTA_MS) {
        entry.cpuMs = facts.subtreeCpuMs;
        entry.activeAt = now;
      }
      const ageMs = now - (run.startedAt || now);
      const idleMs = now - entry.activeAt;
      // Orphaned, childless and nearly zero average CPU since start: hung, no need to wait.
      const obviouslyHung =
        facts.orphaned && facts.descendants === 0 && ageMs > 10 * 60 * 1000 && facts.subtreeCpuMs < ageMs * 0.002;
      const stalled = !run.isWatch && (idleMs >= STALL_IDLE_MS || obviouslyHung);
      if (stalled && !entry.stalled) {
        pushActivity('tests', 'amber', `${runLabel(run)} looks stalled — no activity${facts.orphaned ? ', launcher exited' : ''}`);
      }
      Object.assign(entry, {
        stalled,
        idleMs: obviouslyHung ? Math.max(idleMs, ageMs) : idleMs,
        orphaned: facts.orphaned,
        killRootPid: facts.killRootPid,
        pid: run.pid
      });
      runActivity.set(run.id, entry);
    }
    for (const id of runActivity.keys()) {
      if (!runningIds.has(id)) runActivity.delete(id);
    }
  }

  function stopTestRun(runId) {
    const run = testRunsRepo.getById(runId);
    if (!run || run.status !== TEST_STATUSES.RUNNING || !run.pid) {
      return { ok: false, error: 'This run is no longer running.' };
    }
    // Make sure the PID still belongs to the runner we detected (PIDs get reused).
    const proc = lastProcesses.find((p) => p.pid === run.pid);
    const expectedStart = Number(String(run.id).split('-').pop());
    if (!proc || (expectedStart && proc.creationDate && Math.abs(proc.creationDate - expectedStart) > 2000)) {
      return { ok: false, error: 'The test process has already exited.' };
    }
    const facts = analyzeRunnerActivity(run.pid, lastProcesses);
    const targetPid = facts.killRootPid || run.pid;
    return new Promise((resolve) => {
      execFile('taskkill.exe', ['/PID', String(targetPid), '/T', '/F'], { windowsHide: true, timeout: 10000 }, (err, stdout, stderr) => {
        const stillThere = err && !/not found|no running instance/i.test(String(stderr || ''));
        if (stillThere) {
          resolve({ ok: false, error: String(stderr || err.message).trim() || 'Could not stop the process.' });
          return;
        }
        const now = Date.now();
        testRunsRepo.upsert({
          ...run,
          status: TEST_STATUSES.CANCELLED,
          currentTest: null,
          finishedAt: now,
          durationMs: Math.max(0, now - (run.startedAt || now))
        });
        runActivity.delete(run.id);
        pushActivity('tests', 'gray', `${runLabel(run)} stopped`);
        scheduleEmit(true);
        requestReconcile();
        resolve({ ok: true, killedPid: targetPid });
      });
    });
  }

  function reconcileLiveOnly() {
    if (scanning || lastProcesses.length === 0) return;
    try {
      if (reconcileTests(lastProcesses)) scheduleEmit();
    } catch (err) {
      adapterHealth.tests = { status: 'degraded', message: err.message };
    }
  }

  // ---------- Full scan ----------
  async function reconcileAll() {
    if (scanning) {
      rescanRequested = true;
      return;
    }
    scanning = true;

    try {
      const settings = settingsRepo.getAll();
      const { ok, processes } = await scanProcesses();

      if (!ok) {
        const msg = 'Windows process scan failed; keeping last known state';
        adapterHealth.claude = { status: 'degraded', message: msg };
        adapterHealth.tests = { status: 'degraded', message: msg };
      } else {
        lastProcesses = processes;

        // 1. Claude sessions
        try {
          const openBefore = new Map(sessionsRepo.listOpen().map((s) => [s.id, s]));
          const existing = new Map([...sessionsRepo.listRecent(60), ...openBefore.values()].map((s) => [s.id, s]));
          const { upserts, deleteIds } = reconcileClaudeSessions({
            processes,
            existingSessions: Array.from(existing.values()),
            claudeDir,
            resolveProjectId
          });
          for (const id of deleteIds) sessionsRepo.remove(id);
          for (const s of upserts) sessionsRepo.upsert(s);

          const openNow = sessionsRepo.listOpen();
          ensureSessionProjects(openNow);
          for (const s of openNow) {
            if (!s.projectId && s.cwd) {
              const pid = resolveProjectId(s.cwd);
              if (pid) sessionsRepo.upsert({ ...s, projectId: pid });
            }
            if (!openBefore.has(s.id)) pushActivity('session', 'blue', `Claude session started — ${sessionLabel(s)}`, s.startedAt);
          }
          const openNowIds = new Set(openNow.map((s) => s.id));
          for (const [id, s] of openBefore) {
            if (!openNowIds.has(id) && !deleteIds.includes(id)) pushActivity('session', 'gray', `Claude session ended — ${sessionLabel(s)}`);
          }
          adapterHealth.claude = { status: 'healthy', message: `${openNow.length} active` };
        } catch (err) {
          adapterHealth.claude = { status: 'degraded', message: err.message };
        }

        // 2. Test runs
        try {
          reconcileTests(processes, true);
        } catch (err) {
          adapterHealth.tests = { status: 'degraded', message: err.message };
        }

        // 3. Listening ports & optional HTTP health checks
        try {
          const sockets = await scanPorts();
          const previousPorts = portsRepo.listListening();
          const observations = reconcilePortObservations({
            sockets,
            processes,
            projects: projectsRepo.listActive(),
            previousPorts,
            monitoredPorts: settings.monitoredPorts || [],
            cwdByPid: cwdByPidFromSessions(),
            selfPid: process.pid
          });

          if (settings.httpHealthChecksEnabled) {
            await Promise.all(
              observations
                .filter((o) => o.url)
                .slice(0, 16)
                .map(async (obs) => {
                  const probe = await probeLocalHttp(obs.port, 600, probeHostFor(obs.localAddress));
                  obs.healthStatus = probe.healthStatus;
                  obs.httpStatusCode = probe.httpStatusCode;
                })
            );
          }

          portsRepo.syncActivePorts(observations);
          const prevPorts = new Set(previousPorts.map((p) => p.port));
          const nowPorts = new Set(observations.map((o) => o.port));
          for (const o of observations) {
            if (!prevPorts.has(o.port)) {
              prevPorts.add(o.port);
              pushActivity('port', o.conflictDetected ? 'amber' : 'teal', `Port ${o.port} detected (${o.serverLabel || o.processName})`);
            }
          }
          for (const p of previousPorts) {
            if (!nowPorts.has(p.port)) {
              nowPorts.add(p.port);
              pushActivity('port', 'gray', `Port ${p.port} closed (${p.serverLabel || p.processName || 'server'})`);
            }
          }
          adapterHealth.ports = { status: 'healthy', message: `${observations.length} listening` };
        } catch (err) {
          adapterHealth.ports = { status: 'degraded', message: err.message };
        }
      }

      baselineDone = true;
      scheduleEmit(true);
    } finally {
      scanning = false;
      if (rescanRequested) {
        rescanRequested = false;
        setTimeout(() => reconcileAll().catch(() => {}), 50);
      }
    }
  }

  function requestReconcile() {
    reconcileAll().catch(() => {});
  }

  // ---------- Snapshot ----------
  function withEstimates(testRuns) {
    const finished = testRuns.filter((r) => r.status !== TEST_STATUSES.RUNNING && r.totalCount > 0 && r.countsReliable);
    return testRuns.map((r) => {
      if (r.status !== TEST_STATUSES.RUNNING || (r.countsReliable && r.totalCount)) return r;
      const prior = finished.find(
        (f) => f.framework === r.framework && (sameOrInside(f.cwd, r.cwd) || sameOrInside(r.cwd, f.cwd) || (!r.cwd && !f.cwd))
      );
      if (!prior) return r;
      return { ...r, estimate: { total: prior.totalCount, durationMs: prior.durationMs || null, basedOnRunId: prior.id } };
    });
  }

  function getSnapshot() {
    const sessions = sessionsRepo.listRecent(60);
    const testRuns = withEstimates(testRunsRepo.listRecent(60)).map((r) => {
      const act = r.status === TEST_STATUSES.RUNNING ? runActivity.get(r.id) : null;
      return act ? { ...r, stalled: act.stalled, idleMs: act.idleMs, orphaned: act.orphaned } : r;
    });
    const ports = portsRepo.listListening();
    const allProjects = projectsRepo.listActive();
    const settings = settingsRepo.getAll();

    const openSessions = sessions.filter(OPEN_SESSION);
    const runningTests = testRuns.filter((t) => t.status === TEST_STATUSES.RUNNING && !t.isWatch && !t.stalled);
    const stalledTests = testRuns.filter((t) => t.status === TEST_STATUSES.RUNNING && t.stalled);
    const watchingTests = testRuns.filter((t) => t.status === TEST_STATUSES.RUNNING && t.isWatch);

    const activeProjectIds = new Set([
      ...openSessions.map((s) => s.projectId).filter(Boolean),
      ...testRuns.filter((t) => t.status === TEST_STATUSES.RUNNING).map((t) => t.projectId).filter(Boolean),
      ...ports.map((p) => p.projectId).filter(Boolean)
    ]);
    const projects = allProjects
      .map((p) => ({ ...p, active: activeProjectIds.has(p.id) }))
      .filter((p) => p.source !== 'session' || p.active);

    const uniquePorts = new Set(ports.map((p) => p.port));
    const conflictPorts = new Set(ports.filter((p) => p.conflictDetected).map((p) => p.port));
    const anyDegraded = Object.values(adapterHealth).some((a) => a.status === 'degraded');

    return {
      summary: {
        activeSessionsCount: openSessions.length,
        busySessionsCount: openSessions.filter((s) => BUSY_STATES.has(s.status)).length,
        waitingSessionsCount: openSessions.filter((s) => String(s.status).startsWith('Waiting')).length,
        totalSessionsCount: sessions.length,
        runningTestsCount: runningTests.length,
        stalledTestsCount: stalledTests.length,
        runningE2eCount: runningTests.filter((t) => E2E_FRAMEWORKS.has(t.framework)).length,
        watchingTestsCount: watchingTests.length,
        recentTestsCount: testRuns.length,
        activePortsCount: uniquePorts.size,
        conflictsCount: conflictPorts.size,
        projectsCount: projects.length
      },
      sessions,
      testRuns,
      ports,
      projects,
      monitoredFolders: settings.monitoredFolders || [],
      excludedFolders: settings.excludedFolders || [],
      activity: activity.slice(0, 30),
      settings,
      health: {
        status: anyDegraded ? 'degraded' : 'healthy',
        lastUpdatedAt,
        adapters: { ...adapterHealth }
      }
    };
  }

  function emitNow() {
    emitTimer = null;
    lastUpdatedAt = Date.now();
    const snap = getSnapshot();
    for (const fn of listeners) {
      try {
        fn(snap);
      } catch {
        // a broken listener must not stop monitoring
      }
    }
  }

  function scheduleEmit(immediate = false) {
    if (immediate) {
      clearTimeout(emitTimer);
      emitNow();
      return;
    }
    if (!emitTimer) emitTimer = setTimeout(emitNow, 120);
  }

  async function start() {
    if (hookReceiver) {
      try {
        await hookReceiver.start();
      } catch (err) {
        adapterHealth.claude = { status: 'degraded', message: `Hook receiver: ${err.message}` };
      }
    }
    normalizeStoredFolders();
    rescanProjects();
    stopLiveWatch = watchLiveDir(reconcileLiveOnly, liveDir);
    await reconcileAll();
    intervalHandle = setInterval(() => {
      reconcileAll().catch(() => {});
    }, intervalMs);
    if (intervalHandle.unref) intervalHandle.unref();
  }

  function stop() {
    if (intervalHandle) {
      clearInterval(intervalHandle);
      intervalHandle = null;
    }
    if (stopLiveWatch) stopLiveWatch();
    clearTimeout(emitTimer);
    if (hookReceiver) hookReceiver.stop();
  }

  return {
    getSnapshot,
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    rescanProjects: async () => {
      normalizeStoredFolders();
      rescanProjects();
      await reconcileAll();
    },
    addProjectFolder,
    removeProjectFolder,
    stopTestRun,
    clearTestHistory: () => {
      testRunsRepo.clearFinished();
      scheduleEmit(true);
    },
    onSettingsChanged: () => {
      normalizeStoredFolders();
      rescanProjects();
      scheduleEmit(true);
      requestReconcile();
    },
    handleHookPayload,
    reconcileAll,
    start,
    stop
  };
}

module.exports = { createMonitorEngine };
