import React, { useEffect, useMemo, useState } from 'react';
import { useNow, E2E_FRAMEWORKS, isStalled } from '../hooks/useMonitorSnapshot.js';
import { Badge, Card, EmptyState, TestRunCard, useToast, runAction } from '../components/ui.jsx';
import { FlaskIcon, ZapIcon, CopyIcon, TrashIcon, CheckCircleIcon, ChevronDownIcon, ChevronRightIcon, AlertIcon } from '../components/Icons.jsx';

function snippetFor(framework, reporterPath) {
  const p = String(reporterPath || '').replace(/\\/g, '/');
  switch (framework) {
    case 'jest':
      return `// jest.config.js\nreporters: ['default', '${p}']`;
    case 'vitest':
      return `// vitest.config.ts\ntest: { reporters: ['default', '${p}'] }`;
    case 'mocha':
      return `mocha --reporter "${p}"`;
    case 'cypress':
      return `cypress run --reporter "${p}"`;
    default:
      return '';
  }
}

function LiveProgressSetup({ status, onChanged }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);

  if (!status) return null;
  const reporters = status.reporters || {};

  const toggle = async () => {
    setBusy(true);
    const api = window.monitorApi;
    const res = await runAction(
      toast,
      status.playwrightEnabled ? api.disableLiveProgress() : api.enableLiveProgress(),
      status.playwrightEnabled ? 'Playwright live progress disabled' : 'Enabled — applies to Playwright runs started from new terminals and Claude sessions'
    );
    setBusy(false);
    onChanged(res?.status || (await api.getLiveProgressStatus()));
  };

  const copy = (text) => runAction(toast, window.monitorApi.copyText(text), 'Copied to clipboard');

  return (
    <Card
      className="live-setup"
      title={
        <button className="collapse-btn" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? <ChevronDownIcon size={15} /> : <ChevronRightIcon size={15} />}
          <ZapIcon size={15} /> Live progress
          {status.playwrightEnabled ? <Badge tone="green" dot>Playwright on</Badge> : <Badge tone="amber">Off</Badge>}
        </button>
      }
      action={
        <div className="card-tools">
          {!open && <span className="setting-desc hide-narrow">Exact “X / Y tests” progress as each test finishes</span>}
          {!status.playwrightEnabled && !status.conflict && (
            <button className="btn btn-sm btn-primary" disabled={busy} onClick={toggle}>
              Enable for Playwright
            </button>
          )}
          <button className="btn btn-sm" onClick={() => setOpen(!open)}>
            {open ? 'Hide' : 'Setup'}
          </button>
        </div>
      }
    >
      {open && (
        <div className="live-setup-body">
          <p className="setting-desc">
            Process detection shows <em>that</em> a run is active. For exact “X / Y tests done” counts, pass/fail as each test finishes and the
            current test name, the runner needs the small local reporter bundled with this app. It only writes progress numbers to
            <code>%LOCALAPPDATA%\ClaudeCodeMonitor</code> and never changes your test output.
          </p>

          <div className="setup-row">
            <div>
              <div className="setting-label">Playwright — zero config</div>
              <div className="setting-desc">
                Sets <code>PW_TEST_REPORTER</code> for your Windows user and Claude Code. Playwright loads it <b>in addition</b> to your
                reporters, even with <code>--reporter=line</code>. Restart open terminals / IDEs to pick it up.
              </div>
              {status.conflict && <div className="setting-warn">PW_TEST_REPORTER is already set to {status.conflict}</div>}
            </div>
            <button className={`btn ${status.playwrightEnabled ? 'btn-danger' : 'btn-primary'}`} disabled={busy || Boolean(status.conflict && !status.playwrightEnabled)} onClick={toggle}>
              {status.playwrightEnabled ? 'Disable' : 'Enable'}
            </button>
          </div>

          {['vitest', 'jest', 'mocha', 'cypress'].map((fw) => {
            const reporter = fw === 'cypress' ? reporters.mocha : reporters[fw];
            const text = snippetFor(fw, reporter);
            return (
              <div className="setup-row snippet" key={fw}>
                <div className="snippet-body">
                  <div className="setting-label">{fw === 'vitest' ? 'Vitest' : fw === 'jest' ? 'Jest' : fw === 'mocha' ? 'Mocha' : 'Cypress'}</div>
                  <pre>{text}</pre>
                </div>
                <button className="btn btn-sm" onClick={() => copy(text)}>
                  <CopyIcon size={13} /> Copy
                </button>
              </div>
            );
          })}
          <p className="setting-desc">
            Without a reporter, final counts are still captured from JSON reports (e.g. <code>playwright-report/results.json</code>) and,
            when Claude hooks are installed, from the summary Claude’s test commands print.
          </p>
        </div>
      )}
    </Card>
  );
}

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'e2e', label: 'E2E' },
  { id: 'unit', label: 'Unit' },
  { id: 'failed', label: 'Failed' }
];

export default function TestsPage({ snapshot, setSnapshot }) {
  const now = useNow(1000);
  const toast = useToast();
  const testRuns = snapshot?.testRuns || [];
  const [liveStatus, setLiveStatus] = useState(null);
  const [filter, setFilter] = useState('all');

  useEffect(() => {
    window.monitorApi?.getLiveProgressStatus?.().then(setLiveStatus).catch(() => {});
  }, []);

  const stalled = testRuns.filter((r) => isStalled(r));
  const running = testRuns.filter((r) => r.status === 'running' && !isStalled(r));
  const history = useMemo(() => {
    const done = testRuns.filter((r) => r.status !== 'running');
    if (filter === 'e2e') return done.filter((r) => E2E_FRAMEWORKS.has(r.framework));
    if (filter === 'unit') return done.filter((r) => !E2E_FRAMEWORKS.has(r.framework));
    if (filter === 'failed') return done.filter((r) => r.status === 'failed');
    return done;
  }, [testRuns, filter]);

  const openReport = (p) => runAction(toast, window.monitorApi?.openPath(p));
  const stopRun = async (runId) => {
    const res = await runAction(toast, window.monitorApi?.stopTestRun(runId), 'Stopped the hung test process');
    if (res?.snapshot) setSnapshot(res.snapshot);
  };
  const openFolder = (p) => runAction(toast, window.monitorApi?.openPath(p));

  const clearHistory = async () => {
    const snap = await window.monitorApi?.clearTestHistory();
    if (snap) setSnapshot(snap);
    toast.show('Finished runs cleared', 'success');
  };

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>E2E &amp; Unit Tests</h1>
          <p className="subtitle">
            {running.length
              ? `${running.filter((r) => !r.isWatch).length} run(s) in progress${running.some((r) => r.isWatch) ? ` · ${running.filter((r) => r.isWatch).length} watching` : ''}`
              : 'No test runs in progress'}
            {stalled.length ? ` · ${stalled.length} stalled` : ''}
          </p>
        </div>
      </div>

      <Card
        title={
          <>
            Running now
            {running.length > 0 && <Badge tone="blue" dot>{running.length}</Badge>}
          </>
        }
      >
        {running.length === 0 ? (
          <EmptyState icon={<CheckCircleIcon size={22} />} title="Nothing running">
            Start <code>npx playwright test</code>, <code>vitest</code>, <code>jest</code>… from any terminal or Claude session — each run
            appears here once.
          </EmptyState>
        ) : (
          <div className="run-list">
            {running.map((r) => (
              <TestRunCard key={r.id} run={r} now={now} onOpenReport={openReport} onOpenFolder={openFolder} />
            ))}
          </div>
        )}
      </Card>

      {stalled.length > 0 && (
        <Card
          className="stalled-card"
          title={
            <>
              <AlertIcon size={15} className="tone-amber" /> Stalled
              <Badge tone="amber">{stalled.length}</Badge>
            </>
          }
        >
          <p className="setting-desc">
            These test processes still exist but have stopped doing anything, so they are not counted as running. Stopping one ends the
            hung process and the leftover launcher processes that started it.
          </p>
          <div className="run-list">
            {stalled.map((r) => (
              <TestRunCard key={r.id} run={r} now={now} onOpenReport={openReport} onOpenFolder={openFolder} onStop={stopRun} />
            ))}
          </div>
        </Card>
      )}

      <LiveProgressSetup status={liveStatus} onChanged={setLiveStatus} />

      <Card
        title="History"
        action={
          <div className="card-tools">
            <div className="chips" role="tablist">
              {FILTERS.map((f) => (
                <button key={f.id} className={`chip ${filter === f.id ? 'active' : ''}`} onClick={() => setFilter(f.id)}>
                  {f.label}
                </button>
              ))}
            </div>
            {testRuns.some((r) => r.status !== 'running') && (
              <button className="icon-btn" title="Clear finished runs" onClick={clearHistory}>
                <TrashIcon size={14} />
              </button>
            )}
          </div>
        }
      >
        {history.length === 0 ? (
          <EmptyState icon={<FlaskIcon size={22} />} title="No finished runs">
            Supported: Playwright, Cypress, Jest, Vitest, Mocha, pytest and node:test.
          </EmptyState>
        ) : (
          <div className="run-list">
            {history.slice(0, 30).map((r) => (
              <TestRunCard key={r.id} run={r} now={now} onOpenReport={openReport} onOpenFolder={openFolder} />
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
