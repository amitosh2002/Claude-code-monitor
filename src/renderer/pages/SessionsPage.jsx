import React from 'react';
import { formatAge, formatDuration, formatRelativeTime, sessionTitle, sessionTone, useNow } from '../hooks/useMonitorSnapshot.js';
import { Badge, Card, EmptyState, StatusDot, useToast, runAction } from '../components/ui.jsx';
import { BotIcon, EnvironmentIcon, FolderIcon, CodeIcon, TerminalIcon } from '../components/Icons.jsx';

function SessionRow({ s, now, toast }) {
  const open = s.status !== 'Ended' && s.status !== 'Completed';
  const tone = sessionTone(s.status);
  return (
    <div className={`session-row ${open ? '' : 'ended'}`}>
      <StatusDot tone={tone} pulse={open && (s.status === 'Working' || s.status === 'Running command')} />
      <span className="env-icon lg" title={s.environment}>
        <EnvironmentIcon environment={s.environment} size={17} />
      </span>
      <div className="row-main">
        <div className="row-title">
          <span className="row-name">{sessionTitle(s)}</span>
          <Badge tone={tone}>{s.status}</Badge>
          <Badge>{s.environment}</Badge>
          {s.currentTool && open && <Badge tone="blue">{s.currentTool}</Badge>}
          {s.activeSubagents > 0 && open && <Badge tone="purple">{s.activeSubagents} subagent(s)</Badge>}
        </div>
        <div className="row-meta" title={s.cwd || ''}>
          {s.cwd || 'Working directory unknown'}
        </div>
        <div className="row-meta muted">
          {s.name && <>Session {s.name} · </>}
          {open ? `Running ${formatAge(now - s.startedAt)}` : `Ran ${formatDuration((s.endedAt || now) - s.startedAt)}`} · Last activity{' '}
          {formatRelativeTime(s.lastActivityAt, now)}
          {s.pid ? ` · PID ${s.pid}` : ''}
          {s.statusSource === 'hook' ? ' · live via hooks' : ''}
        </div>
      </div>
      {s.cwd && (
        <div className="row-actions">
          <button className="btn btn-sm btn-ghost" title="Open folder" onClick={() => runAction(toast, window.monitorApi?.openPath(s.cwd))}>
            <FolderIcon size={14} />
          </button>
          <button className="btn btn-sm btn-ghost" title="Open terminal here" onClick={() => runAction(toast, window.monitorApi?.openTerminal(s.cwd))}>
            <TerminalIcon size={14} />
          </button>
          <button className="btn btn-sm" title="Open in VS Code" onClick={() => runAction(toast, window.monitorApi?.openInVsCode(s.cwd))}>
            <CodeIcon size={14} /> VS Code
          </button>
        </div>
      )}
    </div>
  );
}

export default function SessionsPage({ snapshot }) {
  const now = useNow(5000);
  const toast = useToast();
  const sessions = snapshot?.sessions || [];
  const active = sessions.filter((s) => s.status !== 'Ended' && s.status !== 'Completed');
  const ended = sessions.filter((s) => s.status === 'Ended' || s.status === 'Completed');

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Claude Sessions</h1>
          <p className="subtitle">
            {active.length} active · {active.filter((s) => s.status === 'Working' || s.status === 'Running command').length} working ·{' '}
            {active.filter((s) => String(s.status).startsWith('Waiting')).length} waiting for you
          </p>
        </div>
      </div>

      <Card title="Active">
        {active.length === 0 ? (
          <EmptyState icon={<BotIcon size={22} />} title="No active Claude Code sessions">
            Sessions started from PowerShell, Windows Terminal, VS Code and other IDEs are detected automatically.
          </EmptyState>
        ) : (
          <div className="list">
            {active.map((s) => (
              <SessionRow key={s.id} s={s} now={now} toast={toast} />
            ))}
          </div>
        )}
      </Card>

      {ended.length > 0 && (
        <Card title="Recently ended">
          <div className="list">
            {ended.slice(0, 15).map((s) => (
              <SessionRow key={s.id} s={s} now={now} toast={toast} />
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
