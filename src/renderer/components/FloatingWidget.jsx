import React from 'react';
import { BotIcon, FlaskIcon, ServerIcon, CheckCircleIcon, AlertIcon, ChevronDownIcon, MinusIcon, CloseIcon, PinIcon, LogoMark, ExpandIcon } from './Icons.jsx';
import { StatusDot } from './ui.jsx';
import { getRunProgress, useNow } from '../hooks/useMonitorSnapshot.js';

function aggregateRunning(runs, now) {
  const running = runs.filter((r) => r.status === 'running' && !r.isWatch && !r.stalled);
  let done = 0;
  let total = 0;
  let failed = 0;
  let exact = running.length > 0;
  for (const r of running) {
    const p = getRunProgress(r, now);
    failed += p.failed;
    if (p.kind === 'exact') {
      done += p.done;
      total += p.total;
    } else {
      exact = false;
    }
  }
  return { running, done, total, failed, exact, pct: exact && total ? (done / total) * 100 : null };
}

export function computeAttention(snapshot) {
  const { sessions = [], testRuns = [], ports = [], health = {} } = snapshot || {};
  const reasons = [];
  const permission = sessions.filter((s) => s.status === 'Waiting for permission').length;
  if (permission) reasons.push(`${permission} session(s) need permission`);
  const latestDone = testRuns.find((r) => r.status !== 'running' && r.countsReliable);
  if (latestDone && latestDone.failedCount > 0) reasons.push(`${latestDone.failedCount} test(s) failed in last run`);
  const stalled = testRuns.filter((r) => r.status === 'running' && r.stalled).length;
  if (stalled) reasons.push(`${stalled} stalled test process${stalled > 1 ? 'es' : ''}`);
  const failingLive = testRuns.filter((r) => r.status === 'running' && !r.stalled && r.failedCount > 0).length;
  if (failingLive) reasons.push('Failures in a running test run');
  const conflicts = new Set(ports.filter((p) => p.conflictDetected).map((p) => p.port)).size;
  if (conflicts) reasons.push(`${conflicts} port conflict(s)`);
  if (health.status === 'degraded') reasons.push('A monitor adapter is degraded');
  return reasons;
}

export default function FloatingWidget({ mode, snapshot, alwaysOnTop, onSetMode, onOpenTab, onTogglePin, onMinimizeToTray }) {
  const now = useNow(1000);
  const { summary = {}, sessions = [], testRuns = [] } = snapshot || {};
  const activeSessions = sessions.filter((s) => s.status !== 'Completed' && s.status !== 'Ended');
  const waiting = activeSessions.filter((s) => String(s.status).startsWith('Waiting'));
  const agg = aggregateRunning(testRuns, now);
  const latestDone = testRuns.find((r) => r.status !== 'running' && r.countsReliable);
  const attention = computeAttention(snapshot);
  const allGood = attention.length === 0;

  if (mode === 'bubble') {
    const ring = agg.pct != null ? agg.pct : null;
    const C = 2 * Math.PI * 27;
    return (
      <div className={`bubble-shell drag-region ${allGood ? '' : 'attention'}`} title={allGood ? 'Claude Code Monitor — all good' : attention.join('\n')}>
        <svg className="bubble-ring" viewBox="0 0 60 60" aria-hidden="true">
          <circle cx="30" cy="30" r="27" className="ring-track" />
          {agg.running.length > 0 && (
            <circle
              cx="30"
              cy="30"
              r="27"
              className={`ring-fill ${ring == null ? 'spin' : ''} ${agg.failed ? 'bad' : ''}`}
              strokeDasharray={ring == null ? `${C * 0.25} ${C}` : `${(ring / 100) * C} ${C}`}
            />
          )}
        </svg>
        <div className="bubble-count">{agg.running.length ? `${agg.exact ? Math.floor(agg.pct) + '%' : agg.running.length}` : activeSessions.length}</div>
        <div className="bubble-sub">{agg.running.length ? (agg.exact ? 'tests' : 'running') : 'Claude'}</div>
        <button className="bubble-restore no-drag" title="Open widget" onClick={() => onSetMode('compact')} />
      </div>
    );
  }

  if (mode === 'pill') {
    return (
      <div className="pill-shell drag-region">
        <div className="pill-left">
          <LogoMark size={15} />
          <span className="pill-stat" title="Active Claude sessions">
            <StatusDot tone={waiting.length ? 'amber' : activeSessions.length ? 'green' : 'gray'} />
            {activeSessions.length} Claude
          </span>
          <span className="pill-sep" />
          <span className="pill-stat" title="Running test runs">
            <FlaskIcon size={13} />
            {agg.running.length ? (agg.exact ? `${agg.done}/${agg.total}` : `${agg.running.length} running`) : `${summary.activePortsCount || 0} ports`}
          </span>
        </div>
        <div className="pill-actions no-drag">
          <button className="win-btn" title="Bubble" onClick={() => onSetMode('bubble')}>
            <MinusIcon size={13} />
          </button>
          <button className="win-btn" title="Open dashboard" onClick={() => onSetMode('expanded')}>
            <ExpandIcon size={13} />
          </button>
        </div>
      </div>
    );
  }

  // ---- Compact (collapsed) widget ----
  let testValue;
  let testLabel;
  if (agg.running.length) {
    testValue = agg.exact ? `${agg.done}/${agg.total}` : `${agg.running.length}`;
    testLabel = agg.exact ? `${agg.running.length > 1 ? `${agg.running.length} runs · ` : ''}${Math.floor(agg.pct)}% done` : agg.running.length === 1 ? 'Test run active' : 'Test runs active';
  } else if (latestDone) {
    testValue = latestDone.passedCount ?? 0;
    testLabel = latestDone.failedCount ? `Passed · ${latestDone.failedCount} failed` : 'Tests Passed';
  } else {
    testValue = 0;
    testLabel = 'Tests';
  }

  return (
    <div className="widget-shell compact">
      <header className="titlebar drag-region">
        <div className="brand">
          <LogoMark size={18} />
          <span className="brand-name">Claude Code Monitor</span>
        </div>
        <div className="window-controls no-drag">
          <span className="live-pill small">
            <StatusDot tone="green" pulse /> Live
          </span>
          <button className={`win-btn ${alwaysOnTop ? 'active' : ''}`} title={alwaysOnTop ? 'Pinned on top' : 'Pin on top'} onClick={() => onTogglePin(!alwaysOnTop)}>
            <PinIcon size={13} />
          </button>
          <button className="win-btn" title="Minimize to bubble" onClick={() => onSetMode('bubble')}>
            <MinusIcon size={14} />
          </button>
          <button className="win-btn close" title="Hide to system tray" onClick={onMinimizeToTray}>
            <CloseIcon size={14} />
          </button>
        </div>
      </header>

      <div className="compact-tiles no-drag">
        <button className="tile" onClick={() => onOpenTab('sessions')} title="Claude Code sessions">
          <span className="tile-icon tone-blue">
            <BotIcon size={18} />
          </span>
          <span className="tile-value">{activeSessions.length}</span>
          <span className="tile-label">{waiting.length ? `${waiting.length} waiting` : 'Sessions'}</span>
        </button>

        <button className={`tile ${agg.running.length ? 'tile-running' : ''}`} onClick={() => onOpenTab('tests')} title="Test runs">
          <span className="tile-icon tone-purple">
            <FlaskIcon size={18} />
          </span>
          <span className={`tile-value ${String(testValue).length > 5 ? 'tight' : ''}`}>{testValue}</span>
          <span className="tile-label">{testLabel}</span>
          {agg.running.length > 0 && (
            <span className="tile-progress">
              <span
                className={`tile-progress-fill ${agg.pct == null ? 'indeterminate' : ''} ${agg.failed ? 'bad' : ''}`}
                style={agg.pct != null ? { width: `${agg.pct}%` } : undefined}
              />
            </span>
          )}
        </button>

        <button className="tile" onClick={() => onOpenTab('ports')} title="Ports & servers">
          <span className="tile-icon tone-teal">
            <ServerIcon size={18} />
          </span>
          <span className="tile-value">{summary.activePortsCount || 0}</span>
          <span className="tile-label">Ports</span>
        </button>

        <button
          className={`tile tile-health ${allGood ? 'good' : 'warn'}`}
          onClick={() => onSetMode('expanded')}
          title={allGood ? 'Open dashboard' : attention.join('\n')}
        >
          <span className="tile-icon">{allGood ? <CheckCircleIcon size={20} /> : <AlertIcon size={19} />}</span>
          <span className="tile-value small">{allGood ? 'All Good' : 'Attention'}</span>
          <span className="tile-label">
            <ChevronDownIcon size={14} />
          </span>
        </button>
      </div>
    </div>
  );
}
