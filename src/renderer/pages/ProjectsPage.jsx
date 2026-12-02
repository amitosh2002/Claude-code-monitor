import React, { useState } from 'react';
import { Badge, Card, EmptyState, StatusDot, useToast, runAction } from '../components/ui.jsx';
import { FolderFilledIcon, FolderPlusIcon, FolderIcon, TrashIcon, CodeIcon, TerminalIcon, RefreshIcon } from '../components/Icons.jsx';

const SOURCE_LABELS = {
  monitored: 'Added',
  discovered: 'Found in folder',
  session: 'Claude session'
};

export default function ProjectsPage({ snapshot, setSnapshot }) {
  const toast = useToast();
  const projects = snapshot?.projects || [];
  const folders = snapshot?.monitoredFolders || snapshot?.settings?.monitoredFolders || [];
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const addFolder = async (raw) => {
    const value = (raw ?? input).trim();
    if (!value) {
      setError('Enter or browse to a folder path.');
      return;
    }
    setBusy(true);
    setError('');
    const res = await window.monitorApi?.addProjectFolder(value);
    setBusy(false);
    if (!res?.ok) {
      setError(res?.error || 'Could not add folder');
      return;
    }
    if (res.snapshot) setSnapshot(res.snapshot);
    setInput('');
    const n = res.projects?.length || 0;
    toast.show(
      res.alreadyMonitored ? `${res.path} is already monitored` : `Added ${res.path}${n > 1 ? ` — ${n} projects found` : ''}`,
      'success'
    );
  };

  const browse = async () => {
    const res = await window.monitorApi?.pickFolder();
    if (res && !res.canceled && res.path) {
      setInput(res.path);
      addFolder(res.path);
    }
  };

  const remove = async (path) => {
    const res = await window.monitorApi?.removeProjectFolder(path);
    if (res?.ok === false) {
      toast.show(res.error || 'Could not remove', 'error');
      return;
    }
    if (res?.snapshot) setSnapshot(res.snapshot);
    toast.show(res?.removedRoot ? 'Folder removed' : 'Project hidden', 'success');
  };

  const isRoot = (p) => folders.some((f) => f.toLowerCase() === p.toLowerCase());

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Projects</h1>
          <p className="subtitle">Folders you work in. Tests, ports and Claude sessions are linked to these projects.</p>
        </div>
        <button className="icon-btn" title="Rescan folders" onClick={() => runAction(toast, window.monitorApi?.rescanProjects(), 'Rescanned')}>
          <RefreshIcon size={14} />
        </button>
      </div>

      <Card title="Add a project folder">
        <form
          className="input-row"
          onSubmit={(e) => {
            e.preventDefault();
            addFolder();
          }}
        >
          <input
            type="text"
            spellCheck={false}
            placeholder="C:\work\my-app   (also accepts /c/work/my-app or a quoted path)"
            value={input}
            aria-invalid={Boolean(error)}
            onChange={(e) => {
              setInput(e.target.value);
              if (error) setError('');
            }}
          />
          <button type="button" className="btn" onClick={browse} disabled={busy}>
            <FolderIcon size={14} /> Browse…
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            <FolderPlusIcon size={14} /> Add
          </button>
        </form>
        {error && <div className="form-error">{error}</div>}
        <p className="setting-desc">
          Add a single project, or a parent folder (like <code>C:\work</code>) — every repo or package inside it becomes a project.
        </p>
        {folders.length > 0 && (
          <div className="chips">
            {folders.map((f) => (
              <span className="chip static" key={f} title={f}>
                <FolderIcon size={12} /> {f}
                <button className="chip-x" title="Stop monitoring this folder" onClick={() => remove(f)}>
                  <TrashIcon size={11} />
                </button>
              </span>
            ))}
          </div>
        )}
      </Card>

      <Card title={`Projects (${projects.length})`}>
        {projects.length === 0 ? (
          <EmptyState icon={<FolderPlusIcon size={22} />} title="No projects yet">
            Add a folder above. Folders where Claude sessions run are detected automatically while they are active.
          </EmptyState>
        ) : (
          <div className="list">
            {[...projects]
              .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name))
              .map((p) => (
                <div className="list-row lg" key={p.id}>
                  <span className="folder-icon">
                    <FolderFilledIcon size={20} />
                  </span>
                  <div className="row-main">
                    <div className="row-title">
                      <span className="row-name">{p.name}</span>
                      {p.active && (
                        <Badge tone="green" dot>
                          Active
                        </Badge>
                      )}
                      {p.gitBranch && <Badge tone="purple">{p.gitBranch}</Badge>}
                      <Badge>{SOURCE_LABELS[p.source] || p.source}</Badge>
                    </div>
                    <div className="row-meta" title={p.path}>
                      {p.path}
                    </div>
                  </div>
                  <div className="row-actions">
                    <button className="btn btn-sm btn-soft" onClick={() => runAction(toast, window.monitorApi?.openPath(p.path))}>
                      Open
                    </button>
                    <button className="btn btn-sm btn-ghost" title="Open in VS Code" onClick={() => runAction(toast, window.monitorApi?.openInVsCode(p.path))}>
                      <CodeIcon size={14} />
                    </button>
                    <button className="btn btn-sm btn-ghost" title="Open terminal here" onClick={() => runAction(toast, window.monitorApi?.openTerminal(p.path))}>
                      <TerminalIcon size={14} />
                    </button>
                    {p.source !== 'session' && (
                      <button
                        className="btn btn-sm btn-ghost danger"
                        title={isRoot(p.path) ? 'Stop monitoring this folder' : 'Hide this project'}
                        onClick={() => remove(p.path)}
                      >
                        <TrashIcon size={14} />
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
