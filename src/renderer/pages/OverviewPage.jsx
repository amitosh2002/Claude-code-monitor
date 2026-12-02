import React from 'react';
import {
  formatAge,
  formatClock,
  formatDuration,
  formatTime,
  getRunProgress,
  sessionTitle,
  sessionTone,
  useNow,
  frameworkLabel
} from '../hooks/useMonitorSnapshot.js';
import { Badge, Card, EmptyState, StatusDot, TestRunCard, useToast, runAction } from '../components/ui.jsx';
import { computeAttention } from '../components/FloatingWidget.jsx';
import {
  BotIcon,
  FlaskIcon,
  ServerIcon,
  CheckCircleIcon,
  AlertIcon,
  RefreshIcon,
  ArrowRightIcon,
  ExternalLinkIcon,
  EnvironmentIcon,
  FolderFilledIcon,
  ClockIcon,
  XCircleIcon,
  SkipCircleIcon,
  ActivityIcon,
  FolderPlusIcon
} from '../components/Icons.jsx';

function ViewAll({ onClick, label = 'View All' }) {
  return (
    <button className="link-btn" onClick={onClick}>
      {label} <ArrowRightIcon size={12} />
    </button>
  );
}

function Kpi({ tone, icon, value, label, sub, subTone, onClick, children, labelFirst = false }) {
  return (
    <button className={`kpi-card kpi-${tone} ${labelFirst ? 'label-first' : ''}`} onClick={onClick} title={sub || undefined}>
      <span className={`kpi-icon tone-${tone}`}>{icon}</span>
      <span className="kpi-body">
        {labelFirst && <span className="kpi-label">{label}</span>}
        <span className="kpi-value">{value}</span>
        {!labelFirst && <span className="kpi-label">{label}</span>}
        {sub && (
          <span className={`kpi-sub tone-${subTone || 'green'}`}>
            <span className="badge-dot" /> {sub}
          </span>
        )}
      </span>
      {children}
    </button>
  );
}

function Donut({ passed, failed, skipped, total, size = 96 }) {
  const r = 38;
  const c = 2 * Math.PI * r;
  const t = Math.max(total || passed + failed + skipped, 1);
  const pct = Math.round((passed / t) * 100);
  const segs = [
    { v: passed, cls: 'pass' },
    { v: failed, cls: 'fail' },
    { v: skipped, cls: 'skip' }
  ];
  let offset = 0;
  return (
    <svg className="donut" width={size} height={size} viewBox="0 0 96 96" role="img" aria-label={`${pct}% pass rate`}>
      <circle cx="48" cy="48" r={r} className="donut-track" />
      {segs.map((s) => {
        const len = (s.v / t) * c;
        const el = (
          <circle
            key={s.cls}
            cx="48"
            cy="48"
            r={r}
            className={`donut-seg ${s.cls}`}
            strokeDasharray={`${Math.max(0, len - (len > 3 ? 2 : 0))} ${c}`}
            strokeDashoffset={-offset}
            transform="rotate(-90 48 48)"
          />
        );
        offset += len;
        return s.v > 0 ? el : null;
      })}
      <text x="48" y="47" textAnchor="middle" className="donut-value">
        {pct}%
      </text>
      <text x="48" y="61" textAnchor="middle" className="donut-label">
        Pass Rate
      </text>
    </svg>
  );
}

function RecentRunBars({ runs }) {
  const items = runs.slice(0, 10).reverse();
  if (items.length < 2) return null;
  return (
    <div className="mini-bars" title="Pass rate of recent runs (oldest → newest)">
      {items.map((r) => {
        const total = Math.max(r.totalCount || 0, (r.passedCount || 0) + (r.failedCount || 0) + (r.skippedCount || 0), 1);
        const pct = Math.max(8, ((r.passedCount || 0) / total) * 100);
        return <span key={r.id} className={`mini-bar ${r.failedCount ? 'bad' : ''}`} style={{ height: `${pct}%` }} />;
      })}
    </div>
  );
}

function TestMonitorCard({ testRuns, now, onNavigate }) {
  const running = testRuns.filter((r) => r.status === 'running' && !r.stalled);
  const stalledCount = testRuns.filter((r) => r.status === 'running' && r.stalled).length;
  const completed = testRuns.filter((r) => r.status !== 'running' && r.countsReliable && (r.totalCount || r.passedCount || r.failedCount));
  const last = completed[0];

  return (
    <Card className="tests-card" title="E2E Test Monitor" action={<ViewAll onClick={() => onNavigate('tests')} />}>
      {running.length > 0 && (
        <div className="running-list">
          {running.slice(0, 2).map((r) => (
            <TestRunCard key={r.id} run={r} now={now} compact />
          ))}
          {running.length > 2 && <div className="more-note">+{running.length - 2} more running</div>}
        </div>
      )}

      {stalledCount > 0 && (
        <button className="stalled-note" onClick={() => onNavigate('tests')}>
          <AlertIcon size={13} /> {stalledCount} stalled test process{stalledCount > 1 ? 'es' : ''} (not running) — review
        </button>
      )}

      {last ? (
        <div className={`last-result ${running.length ? 'condensed' : ''}`}>
          {!running.length && <Donut passed={last.passedCount || 0} failed={last.failedCount || 0} skipped={last.skippedCount || 0} total={last.totalCount} />}
          <div className="last-stats">
            {running.length > 0 && <div className="last-caption">Last completed · {frameworkLabel(last.framework)}</div>}
            <div className="stat-line c-pass">
              <CheckCircleIcon size={15} /> <b>{last.passedCount || 0}</b> Passed
            </div>
            <div className={`stat-line ${last.failedCount ? 'c-fail' : 'c-muted'}`}>
              <XCircleIcon size={15} /> <b>{last.failedCount || 0}</b> Failed
            </div>
            <div className="stat-line c-muted">
              <SkipCircleIcon size={15} /> <b>{last.skippedCount || 0}</b> Skipped
            </div>
          </div>
          {!running.length && (
            <div className="last-foot">
              <span className="muted">
                <ClockIcon size={13} /> Duration: {formatDuration(last.durationMs)}
              </span>
              <RecentRunBars runs={completed} />
            </div>
          )}
        </div>
      ) : (
        !running.length && (
          <EmptyState icon={<FlaskIcon size={22} />} title={stalledCount ? 'No tests running' : 'No test runs yet'}>
            Playwright, Cypress, Jest, Vitest, Mocha and pytest runs appear here automatically.
          </EmptyState>
        )
      )}
    </Card>
  );
}

export default function OverviewPage({ snapshot, onNavigate }) {
  const now = useNow(1000);
  const toast = useToast();
  const { summary = {}, sessions = [], testRuns = [], ports = [], projects = [], activity = [], health = {} } = snapshot || {};

  const activeSessions = sessions.filter((s) => s.status !== 'Completed' && s.status !== 'Ended');
  const runningRuns = testRuns.filter((r) => r.status === 'running' && !r.isWatch && !r.stalled);
  const lastDone = testRuns.find((r) => r.status !== 'running' && r.countsReliable);
  const attention = computeAttention(snapshot);

  let testsKpi;
  if (runningRuns.length) {
    const progresses = runningRuns.map((r) => getRunProgress(r, now));
    const exact = progresses.every((p) => p.kind === 'exact');
    const done = progresses.reduce((a, p) => a + p.done, 0);
    const total = progresses.reduce((a, p) => a + (p.total || 0), 0);
    const failed = progresses.reduce((a, p) => a + p.failed, 0);
    testsKpi = {
      value: exact ? `${done}/${total}` : runningRuns.length,
      label: exact ? `Tests done · ${runningRuns.length} run${runningRuns.length > 1 ? 's' : ''}` : `Test run${runningRuns.length > 1 ? 's' : ''} running`,
      sub: failed ? `${failed} failed so far` : exact ? `${Math.floor((done / Math.max(total, 1)) * 100)}% complete` : 'In progress',
      subTone: failed ? 'red' : 'blue'
    };
  } else {
    testsKpi = {
      value: lastDone?.passedCount ?? 0,
      label: 'Tests Passed',
      sub: lastDone ? `${lastDone.failedCount || 0} Failed` : 'No runs yet',
      subTone: lastDone?.failedCount ? 'red' : 'green'
    };
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Overview</h1>
          <p className="subtitle">Real-time status of your Claude Code environment</p>
        </div>
        <div className="updated-meta">
          <span>Last Updated: {formatClock(health.lastUpdatedAt)}</span>
          <button
            className="icon-btn"
            title="Rescan now"
            onClick={() => runAction(toast, window.monitorApi?.rescanProjects(), 'Rescanned')}
          >
            <RefreshIcon size={14} />
          </button>
        </div>
      </div>

      <div className="kpi-grid">
        <Kpi
          tone="blue"
          icon={<BotIcon size={24} />}
          value={activeSessions.length}
          label="Claude Sessions"
          sub={summary.waitingSessionsCount ? `${summary.busySessionsCount || 0} Active · ${summary.waitingSessionsCount} Waiting` : `${summary.busySessionsCount || 0} Active`}
          subTone={summary.waitingSessionsCount ? 'amber' : 'green'}
          onClick={() => onNavigate('sessions')}
        />
        <Kpi tone="purple" icon={<FlaskIcon size={24} />} {...testsKpi} onClick={() => onNavigate('tests')} />
        <Kpi
          tone="teal"
          icon={<ServerIcon size={24} />}
          value={summary.activePortsCount || 0}
          label="Ports Running"
          sub={`${summary.conflictsCount || 0} Conflict${summary.conflictsCount === 1 ? '' : 's'}`}
          subTone={summary.conflictsCount ? 'amber' : 'green'}
          onClick={() => onNavigate('ports')}
        />
        <Kpi
          tone={attention.length ? 'amber' : 'green'}
          icon={attention.length ? <AlertIcon size={24} /> : <CheckCircleIcon size={26} />}
          value={attention.length ? 'Attention' : 'Excellent'}
          label="System Health"
          labelFirst
          sub={attention.length ? attention[0] : 'All monitors healthy'}
          subTone={attention.length ? 'amber' : 'green'}
          onClick={() => onNavigate(attention.length && attention[0].includes('port') ? 'ports' : attention.length && attention[0].includes('session(s) need') ? 'sessions' : attention.length ? 'tests' : 'settings')}
        >
          {!attention.length && <ActivityIcon size={34} className="kpi-spark" />}
        </Kpi>
      </div>

      <div className="grid-3">
        <Card title="Claude Sessions" action={<ViewAll onClick={() => onNavigate('sessions')} />}>
          {activeSessions.length === 0 ? (
            <EmptyState icon={<BotIcon size={22} />} title="No active sessions">
              Start Claude Code in a terminal or your IDE.
            </EmptyState>
          ) : (
            <div className="list">
              {activeSessions.slice(0, 4).map((s) => (
                <div className="list-row session-mini" key={s.id}>
                  <span className={`env-icon tone-${sessionTone(s.status)}`} title={s.environment}>
                    <EnvironmentIcon environment={s.environment} />
                    <StatusDot tone={sessionTone(s.status)} pulse={s.status === 'Working' || s.status === 'Running command'} />
                  </span>
                  <div className="row-main">
                    <div className="row-title nowrap">
                      <span className={`state-text tone-${sessionTone(s.status)}`}>{s.status}</span>
                      <span className="muted">· {formatAge(now - s.startedAt)}</span>
                    </div>
                    <div className="row-name">{sessionTitle(s)}</div>
                    <div className="row-meta" title={s.cwd || ''}>
                      {s.cwd || s.environment}
                    </div>
                  </div>
                  {s.cwd && (
                    <button className="icon-btn" title="Open in VS Code" onClick={() => runAction(toast, window.monitorApi?.openInVsCode(s.cwd))}>
                      <ExternalLinkIcon size={14} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>

        <TestMonitorCard testRuns={testRuns} now={now} onNavigate={onNavigate} />

        <Card title="Ports & Servers" action={<ViewAll onClick={() => onNavigate('ports')} />}>
          {ports.length === 0 ? (
            <EmptyState icon={<ServerIcon size={22} />} title="No dev servers listening">
              Dev servers, databases and Docker ports show up here.
            </EmptyState>
          ) : (
            <div className="list">
              {ports.slice(0, 5).map((p) => (
                <div className="list-row port-row" key={p.id}>
                  <span className="port-num">{p.port}</span>
                  <div className="row-main">
                    <div className="row-name">{p.serverLabel || p.processName}</div>
                    {p.url ? (
                      <button className="link-text" onClick={() => runAction(toast, window.monitorApi?.openUrl(p.url))}>
                        {p.url}
                      </button>
                    ) : (
                      <div className="row-meta">{p.processName}</div>
                    )}
                  </div>
                  <Badge tone={p.conflictDetected ? 'amber' : 'green'} dot>
                    {p.conflictDetected ? 'Conflict' : 'Running'}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <div className="grid-2">
        <Card title="Projects" action={<ViewAll onClick={() => onNavigate('projects')} />}>
          {projects.length === 0 ? (
            <EmptyState
              icon={<FolderPlusIcon size={22} />}
              title="No projects yet"
              action={
                <button className="btn btn-primary btn-sm" onClick={() => onNavigate('projects')}>
                  Add a project folder
                </button>
              }
            >
              Add the folders you work in to link tests, ports and sessions to projects.
            </EmptyState>
          ) : (
            <div className="list">
              {[...projects]
                .sort((a, b) => Number(b.active) - Number(a.active))
                .slice(0, 4)
                .map((p) => (
                  <div className="list-row" key={p.id}>
                    <span className="folder-icon">
                      <FolderFilledIcon size={18} />
                    </span>
                    <div className="row-main">
                      <div className="row-name">
                        {p.name}
                        {p.active && <StatusDot tone="green" />}
                      </div>
                      <div className="row-meta" title={p.path}>
                        {p.path}
                      </div>
                    </div>
                    <button className="btn btn-sm btn-soft" onClick={() => runAction(toast, window.monitorApi?.openPath(p.path))}>
                      Open
                    </button>
                  </div>
                ))}
            </div>
          )}
        </Card>

        <Card title="Recent Activity">
          {activity.length === 0 ? (
            <EmptyState icon={<ActivityIcon size={22} />} title="Watching for activity">
              Session starts, test results and new servers are logged here.
            </EmptyState>
          ) : (
            <div className="activity-list">
              {activity.slice(0, 6).map((a) => (
                <div className="activity-row" key={a.id}>
                  <span className="activity-time">{formatTime(a.ts)}</span>
                  <StatusDot tone={a.color} />
                  <span className="activity-text" title={a.text}>
                    {a.text}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
