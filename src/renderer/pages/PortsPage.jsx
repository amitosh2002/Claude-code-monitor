import React, { useState } from 'react';
import { formatRelativeTime, useNow } from '../hooks/useMonitorSnapshot.js';
import { Badge, Card, EmptyState, useToast, runAction } from '../components/ui.jsx';
import { ServerIcon, GlobeIcon, FolderIcon, PlusIcon, CloseIcon, CopyIcon } from '../components/Icons.jsx';

export default function PortsPage({ snapshot }) {
  const now = useNow(10000);
  const toast = useToast();
  const ports = snapshot?.ports || [];
  const monitoredPorts = snapshot?.settings?.monitoredPorts || [];
  const [portInput, setPortInput] = useState('');

  const addCustomPort = async () => {
    const num = Number(portInput.trim());
    if (!Number.isInteger(num) || num < 1 || num > 65535) {
      toast.show('Enter a port between 1 and 65535', 'error');
      return;
    }
    if (!monitoredPorts.includes(num)) {
      await runAction(toast, window.monitorApi?.updateSettings({ monitoredPorts: [...monitoredPorts, num] }), `Watching port ${num}`);
    }
    setPortInput('');
  };

  const removeCustomPort = (num) =>
    runAction(toast, window.monitorApi?.updateSettings({ monitoredPorts: monitoredPorts.filter((p) => p !== num) }));

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Ports &amp; Servers</h1>
          <p className="subtitle">Dev servers, databases, Docker and project ports listening on this machine</p>
        </div>
      </div>

      <Card title="Watch a specific port">
        <form
          className="input-row"
          onSubmit={(e) => {
            e.preventDefault();
            addCustomPort();
          }}
        >
          <input type="number" min="1" max="65535" placeholder="e.g. 8080" value={portInput} onChange={(e) => setPortInput(e.target.value)} />
          <button type="submit" className="btn btn-primary">
            <PlusIcon size={14} /> Add port
          </button>
        </form>
        {monitoredPorts.length > 0 && (
          <div className="chips">
            {monitoredPorts.map((p) => (
              <span className="chip static" key={p}>
                :{p}
                <button className="chip-x" title={`Stop watching ${p}`} onClick={() => removeCustomPort(p)}>
                  <CloseIcon size={11} />
                </button>
              </span>
            ))}
          </div>
        )}
      </Card>

      <Card title={`Listening (${ports.length})`}>
        {ports.length === 0 ? (
          <EmptyState icon={<ServerIcon size={22} />} title="No dev servers listening">
            Start a dev server (Vite, Next.js, FastAPI…) or add a port above.
          </EmptyState>
        ) : (
          <div className="list">
            {ports.map((p) => (
              <div className="list-row port-row lg" key={p.id}>
                <span className="port-num">{p.port}</span>
                <div className="row-main">
                  <div className="row-title">
                    <span className="row-name">{p.serverLabel || p.processName}</span>
                    {p.healthStatus === 'healthy' ? <Badge tone="green">HTTP {p.httpStatusCode || 200}</Badge> : <Badge>Listening</Badge>}
                    {p.conflictDetected && (
                      <Badge tone="amber" title={`PIDs: ${(p.conflictPids || []).join(', ')}`}>
                        Conflict · {(p.conflictPids || []).length} processes
                      </Badge>
                    )}
                    {p.projectName && <Badge tone="purple">{p.projectName}</Badge>}
                  </div>
                  <div className="row-meta">
                    {p.processName} · PID {p.pid ?? '—'} · {p.localAddress} · since {formatRelativeTime(p.firstSeenAt, now)}
                  </div>
                </div>
                <div className="row-actions">
                  {p.url && (
                    <button className="btn btn-sm btn-primary" onClick={() => runAction(toast, window.monitorApi?.openUrl(p.url))}>
                      <GlobeIcon size={13} /> Open
                    </button>
                  )}
                  {p.url && (
                    <button className="btn btn-sm btn-ghost" title="Copy URL" onClick={() => runAction(toast, window.monitorApi?.copyText(p.url), 'URL copied')}>
                      <CopyIcon size={13} />
                    </button>
                  )}
                  {p.projectPath && (
                    <button className="btn btn-sm btn-ghost" title="Open project folder" onClick={() => runAction(toast, window.monitorApi?.openPath(p.projectPath))}>
                      <FolderIcon size={13} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
