import { useEffect, useState } from 'react';

export function useMonitorSnapshot() {
  const [snapshot, setSnapshot] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let mounted = true;
    const api = window.monitorApi;
    if (!api) {
      setError('Monitor preload API unavailable.');
      return () => {};
    }

    api
      .getSnapshot()
      .then((initial) => {
        if (mounted) setSnapshot(initial);
      })
      .catch((err) => {
        if (mounted) setError(err?.message || 'Failed to load monitor snapshot');
      });

    const unsubscribe = api.onStateUpdated((next) => {
      if (mounted) setSnapshot(next);
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  return { snapshot, setSnapshot, error };
}

/** Re-render every `intervalMs` so elapsed times and ETAs tick between snapshots. */
export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function formatDuration(ms) {
  if (ms == null || Number.isNaN(ms) || ms < 0) return '—';
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export function formatAge(ms) {
  if (ms == null || ms < 0) return '—';
  const min = Math.floor(ms / 60000);
  if (min < 1) return '<1 min';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return `${h}h ${min % 60}m`;
}

export function formatRelativeTime(ts, now = Date.now()) {
  if (!ts) return '—';
  const diff = Math.max(0, now - ts);
  if (diff < 5000) return 'just now';
  if (diff < 60000) return `${Math.floor(diff / 1000)}s ago`;
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
  return `${Math.floor(diff / 86400000)}d ago`;
}

export function formatClock(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
}

export function formatTime(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export const FRAMEWORK_LABELS = {
  playwright: 'Playwright',
  cypress: 'Cypress',
  jest: 'Jest',
  vitest: 'Vitest',
  mocha: 'Mocha',
  pytest: 'pytest',
  'node:test': 'node:test',
  tests: 'Tests'
};

export const E2E_FRAMEWORKS = new Set(['playwright', 'cypress']);

export function frameworkLabel(fw) {
  return FRAMEWORK_LABELS[fw] || fw || 'Tests';
}

export function basename(p) {
  if (!p) return '';
  const parts = String(p).split(/[\\/]+/).filter(Boolean);
  return parts[parts.length - 1] || p;
}

export function runProjectLabel(run) {
  if (run.projectName && run.cwd && !run.projectName.toLowerCase().endsWith(basename(run.cwd).toLowerCase())) {
    return `${run.projectName}/${basename(run.cwd)}`;
  }
  return run.projectName || basename(run.cwd) || 'Unknown project';
}

export function sessionTitle(s) {
  return s.projectName || basename(s.cwd) || s.name || 'Claude session';
}

/**
 * Turn a test run into progress numbers for the UI.
 * kind: exact (X/Y tests), suites (files done), count (tests done, total unknown),
 *       estimate (based on the previous run), indeterminate, final.
 */
export function getRunProgress(run, now = Date.now()) {
  const passed = Number(run.passedCount || 0);
  const failed = Number(run.failedCount || 0);
  const skipped = Number(run.skippedCount || 0);
  const done = passed + failed + skipped;
  const elapsed = Math.max(0, (run.finishedAt || now) - (run.startedAt || now));
  const base = { passed, failed, skipped, done, elapsed, flaky: Number(run.flakyCount || 0) };

  if (run.status !== 'running') {
    const total = run.totalCount || done;
    return { ...base, kind: 'final', total, pct: total ? 100 : null, known: Boolean(run.countsReliable && total) };
  }

  if (run.countsReliable && run.totalCount > 0) {
    const pct = Math.min(100, (done / run.totalCount) * 100);
    const eta = done > 0 && done < run.totalCount ? (elapsed / done) * (run.totalCount - done) : null;
    return { ...base, kind: 'exact', total: run.totalCount, pct, eta, known: true };
  }

  if (run.countsReliable && run.suitesTotal > 0) {
    const pct = Math.min(100, ((run.suitesDone || 0) / run.suitesTotal) * 100);
    return { ...base, kind: 'suites', total: null, pct, suitesDone: run.suitesDone || 0, suitesTotal: run.suitesTotal, known: true };
  }

  if (run.countsReliable) {
    return { ...base, kind: 'count', total: null, pct: null, known: true };
  }

  if (run.estimate && run.estimate.durationMs > 0) {
    const pct = Math.min(95, (elapsed / run.estimate.durationMs) * 100);
    const remaining = Math.max(0, run.estimate.durationMs - elapsed);
    return { ...base, kind: 'estimate', total: run.estimate.total, pct, eta: remaining, known: false };
  }

  return { ...base, kind: 'indeterminate', total: run.estimate?.total || null, pct: null, known: false };
}

export function sessionTone(status) {
  switch (status) {
    case 'Working':
    case 'Starting':
      return 'green';
    case 'Running command':
      return 'blue';
    case 'Waiting for input':
      return 'amber';
    case 'Waiting for permission':
      return 'red';
    case 'Ended':
    case 'Completed':
      return 'gray';
    default:
      return 'gray';
  }
}

export function isStalled(run) {
  return run.status === 'running' && Boolean(run.stalled);
}

/** Running and actually making progress (not stalled, not a watcher). */
export function isActiveRun(run) {
  return run.status === 'running' && !run.stalled;
}

export function testTone(status, run) {
  if (run && isStalled(run)) return 'amber';
  switch (status) {
    case 'running':
      return 'blue';
    case 'passed':
      return 'green';
    case 'failed':
      return 'red';
    case 'interrupted':
    case 'cancelled':
      return 'amber';
    default:
      return 'gray';
  }
}

export function testStatusLabel(run) {
  if (isStalled(run)) return 'Stalled';
  if (run.status === 'running') return run.isWatch ? 'Watching' : 'Running';
  if (run.status === 'finished') return 'Finished';
  return run.status.charAt(0).toUpperCase() + run.status.slice(1);
}
