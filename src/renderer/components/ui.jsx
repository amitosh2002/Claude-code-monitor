import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  CheckCircleIcon,
  XCircleIcon,
  SkipCircleIcon,
  ClockIcon,
  FileTextIcon,
  FolderIcon,
  CloseIcon,
  AlertIcon,
  ZapIcon
} from './Icons.jsx';
import {
  formatDuration,
  frameworkLabel,
  getRunProgress,
  runProjectLabel,
  testStatusLabel,
  testTone,
  formatRelativeTime,
  isStalled
} from '../hooks/useMonitorSnapshot.js';

export function Badge({ tone = 'gray', children, dot = false, title }) {
  return (
    <span className={`badge tone-${tone}`} title={title}>
      {dot && <span className="badge-dot" />}
      {children}
    </span>
  );
}

export function StatusDot({ tone = 'gray', pulse = false }) {
  return <span className={`status-dot tone-${tone} ${pulse ? 'pulse' : ''}`} />;
}

export function EmptyState({ icon, title, children, action }) {
  return (
    <div className="empty-state">
      {icon && <div className="empty-icon">{icon}</div>}
      {title && <div className="empty-title">{title}</div>}
      {children && <div className="empty-text">{children}</div>}
      {action}
    </div>
  );
}

export function Card({ title, action, children, className = '', icon }) {
  return (
    <section className={`card ${className}`}>
      {(title || action) && (
        <header className="card-head">
          <h2 className="card-title">
            {icon}
            {title}
          </h2>
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

/** Segmented progress: passed / failed / skipped share of total, or a single fill. */
export function ProgressBar({ progress, size = 'md' }) {
  const { kind, total, passed, failed, skipped, pct } = progress;
  if (kind === 'exact' || (kind === 'final' && total > 0 && progress.known)) {
    const t = Math.max(total, passed + failed + skipped, 1);
    return (
      <div className={`progress progress-${size}`} role="progressbar" aria-valuenow={Math.round(((passed + failed + skipped) / t) * 100)} aria-valuemin={0} aria-valuemax={100}>
        <div className="seg seg-pass" style={{ width: `${(passed / t) * 100}%` }} />
        <div className="seg seg-fail" style={{ width: `${(failed / t) * 100}%` }} />
        <div className="seg seg-skip" style={{ width: `${(skipped / t) * 100}%` }} />
      </div>
    );
  }
  if (pct == null) {
    return (
      <div className={`progress progress-${size}`} role="progressbar">
        <div className="seg seg-indeterminate" />
      </div>
    );
  }
  return (
    <div className={`progress progress-${size}`} role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className={`seg ${kind === 'estimate' ? 'seg-estimate' : 'seg-run'}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function progressHeadline(progress) {
  switch (progress.kind) {
    case 'exact':
      return { main: `${progress.done} / ${progress.total}`, sub: `${Math.floor(progress.pct)}%` };
    case 'suites':
      return { main: `${progress.done} tests`, sub: `${progress.suitesDone}/${progress.suitesTotal} files` };
    case 'count':
      return { main: `${progress.done} tests`, sub: 'done' };
    case 'estimate':
      return { main: `~${Math.floor(progress.pct)}%`, sub: progress.total ? `of ~${progress.total} tests` : 'estimated' };
    case 'final':
      return progress.known ? { main: `${progress.passed} / ${progress.total}`, sub: 'passed' } : { main: '—', sub: '' };
    default:
      return { main: 'Running', sub: '' };
  }
}

export function TestCounts({ progress, compact = false }) {
  if (!progress.known && progress.kind !== 'final') return null;
  if (progress.kind === 'final' && !progress.known) return null;
  return (
    <div className={`test-counts ${compact ? 'compact' : ''}`}>
      <span className="c-pass">
        <CheckCircleIcon size={13} /> {progress.passed} passed
      </span>
      <span className={progress.failed ? 'c-fail' : 'c-muted'}>
        <XCircleIcon size={13} /> {progress.failed} failed
      </span>
      <span className="c-muted">
        <SkipCircleIcon size={13} /> {progress.skipped} skipped
      </span>
      {progress.flaky > 0 && <span className="c-warn">{progress.flaky} flaky</span>}
    </div>
  );
}

function progressHint(run, progress) {
  if (run.status !== 'running') {
    if (run.status === 'finished') return 'Exited — no result data. Enable live progress to capture results.';
    return null;
  }
  switch (progress.kind) {
    case 'estimate':
      return 'Estimated from the previous run. Enable live progress for exact counts.';
    case 'indeterminate':
      return 'Running. Enable live progress (Tests → Live progress) to see each test as it finishes.';
    case 'suites':
      return 'Total test count is reported when the runner finishes collecting files.';
    default:
      return null;
  }
}

/** Full-width test run card (Tests page) or compact row (overview / widget). */
/** Two-step "Stop" button (no blocking dialogs): first click arms it, second click stops. */
function StopRunButton({ onStop }) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!armed) return undefined;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button
      className={`btn btn-sm ${armed ? 'btn-danger' : ''}`}
      disabled={busy}
      onClick={async () => {
        if (!armed) {
          setArmed(true);
          return;
        }
        setBusy(true);
        await onStop();
        setBusy(false);
        setArmed(false);
      }}
      title="Ends the test process and the leftover launcher processes"
    >
      <CloseIcon size={12} /> {busy ? 'Stopping…' : armed ? 'Click again to stop' : 'Stop process'}
    </button>
  );
}

export function TestRunCard({ run, now, compact = false, onOpenReport, onOpenFolder, onStop }) {
  const stalled = isStalled(run);
  const progress = getRunProgress(run, now);
  const head = stalled ? { main: 'Stalled', sub: `idle ${formatDuration(run.idleMs)}` } : progressHeadline(progress);
  const running = run.status === 'running' && !stalled;
  const tone = testTone(run.status, run);
  const hint = compact
    ? null
    : stalled
      ? `No CPU activity for ${formatDuration(run.idleMs)} — the process is hung${run.orphaned ? ' and the terminal or Claude session that started it has exited' : ''}. It is not running tests.`
      : progressHint(run, progress);

  return (
    <div className={`run-card ${compact ? 'compact' : ''} ${running ? 'is-running' : ''} ${stalled ? 'is-stalled' : ''}`}>
      <div className="run-top">
        <div className="run-title">
          <Badge tone={tone} dot={running}>{testStatusLabel(run)}</Badge>
          <span className="run-fw">{frameworkLabel(run.framework)}</span>
          <span className="run-project" title={run.cwd || ''}>{runProjectLabel(run)}</span>
        </div>
        {!compact && (
          <div className="run-head">
            <span className="run-main">{head.main}</span>
            {head.sub && <span className="run-sub">{head.sub}</span>}
          </div>
        )}
      </div>

      {(running || progress.known) && <ProgressBar progress={progress} size={compact ? 'sm' : 'md'} />}

      {compact && (
        <div className="run-meta">
          <div className="run-head">
            <span className="run-main">{head.main}</span>
            {head.sub && <span className="run-sub">{head.sub}</span>}
          </div>
          <TestCounts progress={progress} compact />
        </div>
      )}

      <div className="run-meta">
        {!compact && <TestCounts progress={progress} />}
        <span className="run-time">
          <ClockIcon size={12} />
          {stalled ? (
            <>
              started {formatDuration(progress.elapsed)} ago
            </>
          ) : running ? (
            <>
              {formatDuration(progress.elapsed)}
              {progress.eta != null && progress.eta > 0 && <span className="muted"> · ~{formatDuration(progress.eta)} left</span>}
            </>
          ) : (
            <>
              {formatDuration(run.durationMs ?? progress.elapsed)}
              <span className="muted"> · {formatRelativeTime(run.finishedAt || run.startedAt, now)}</span>
            </>
          )}
        </span>
      </div>

      {!compact && running && run.currentTest && (
        <div className="run-current" title={run.currentTest}>
          <ZapIcon size={12} />
          <span>{run.currentTest}</span>
        </div>
      )}

      {!compact && (
        <div className="run-foot">
          <code className="run-cmd" title={run.command || ''}>{run.command || frameworkLabel(run.framework)}</code>
          <div className="row-actions">
            {stalled && onStop && <StopRunButton onStop={() => onStop(run.id)} />}
            {run.reportPath && (
              <button className="btn btn-sm" onClick={() => onOpenReport?.(run.reportPath)}>
                <FileTextIcon size={13} /> Report
              </button>
            )}
            {run.cwd && (
              <button className="btn btn-sm btn-ghost" onClick={() => onOpenFolder?.(run.cwd)} title="Open folder">
                <FolderIcon size={13} />
              </button>
            )}
          </div>
        </div>
      )}

      {hint && (
        <div className="run-hint">
          <AlertIcon size={12} /> {hint}
        </div>
      )}
    </div>
  );
}

// ---------- Toasts ----------
const ToastContext = createContext({ show: () => {} });

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const show = useCallback((text, tone = 'info') => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t.slice(-2), { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);
  return (
    <ToastContext.Provider value={{ show }}>
      {children}
      <div className="toast-stack" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast tone-${t.tone}`}>
            {t.tone === 'error' ? <AlertIcon size={15} /> : <CheckCircleIcon size={15} />}
            <span>{t.text}</span>
            <button className="toast-close" onClick={() => setToasts((all) => all.filter((x) => x.id !== t.id))} aria-label="Dismiss">
              <CloseIcon size={12} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}

/** Await an IPC action and surface `{ ok:false, error }` results as a toast. */
export async function runAction(toast, promise, successText) {
  try {
    const res = await promise;
    if (res && res.ok === false) {
      toast.show(res.error || 'Action failed', 'error');
      return res;
    }
    if (successText) toast.show(successText, 'success');
    return res;
  } catch (err) {
    toast.show(err?.message || 'Action failed', 'error');
    return { ok: false, error: err?.message };
  }
}
