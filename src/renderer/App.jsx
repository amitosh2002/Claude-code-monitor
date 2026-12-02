import React, { useEffect, useState } from 'react';
import { useMonitorSnapshot } from './hooks/useMonitorSnapshot.js';
import FloatingWidget from './components/FloatingWidget.jsx';
import OverviewPage from './pages/OverviewPage.jsx';
import SessionsPage from './pages/SessionsPage.jsx';
import TestsPage from './pages/TestsPage.jsx';
import PortsPage from './pages/PortsPage.jsx';
import ProjectsPage from './pages/ProjectsPage.jsx';
import SettingsPage from './pages/SettingsPage.jsx';
import { ToastProvider, StatusDot } from './components/ui.jsx';
import {
  HomeIcon,
  BotIcon,
  FlaskIcon,
  ServerIcon,
  FolderIcon,
  SettingsIcon,
  MinusIcon,
  MaximizeIcon,
  RestoreIcon,
  CloseIcon,
  PinIcon,
  LogoMark,
  CollapseIcon
} from './components/Icons.jsx';

// Injected at build time from package.json (scripts/build-renderer.js).
// eslint-disable-next-line no-undef
const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '';

const TABS = [
  { id: 'overview', label: 'Overview', Icon: HomeIcon },
  { id: 'sessions', label: 'Sessions', Icon: BotIcon, count: (s) => s.activeSessionsCount },
  { id: 'tests', label: 'E2E Tests', Icon: FlaskIcon, count: (s) => s.runningTestsCount, live: true },
  { id: 'ports', label: 'Ports & Servers', Icon: ServerIcon, count: (s) => s.activePortsCount },
  { id: 'projects', label: 'Projects', Icon: FolderIcon, count: (s) => s.projectsCount },
  { id: 'settings', label: 'Settings', Icon: SettingsIcon }
];

export default function App() {
  return (
    <ToastProvider>
      <Shell />
    </ToastProvider>
  );
}

function Shell() {
  const { snapshot, setSnapshot, error } = useMonitorSnapshot();
  const [activeTab, setActiveTab] = useState('overview');
  const [modeOverride, setModeOverride] = useState(null);
  const [maximized, setMaximized] = useState(false);

  const currentMode = modeOverride || snapshot?.settings?.widgetMode || 'compact';
  const alwaysOnTop = Boolean(snapshot?.settings?.alwaysOnTop ?? true);

  useEffect(() => {
    // Snapshot caught up with a mode change: drop the optimistic override.
    if (modeOverride && snapshot?.settings?.widgetMode === modeOverride) setModeOverride(null);
  }, [snapshot, modeOverride]);

  useEffect(() => window.monitorApi?.onModeChanged?.((mode) => setModeOverride(mode)), []);

  const handleSetMode = async (nextMode) => {
    setModeOverride(nextMode);
    setMaximized(false);
    const res = await window.monitorApi?.setWidgetMode(nextMode);
    if (res?.snapshot) setSnapshot(res.snapshot);
  };

  const handleTogglePin = async (next) => {
    const res = await window.monitorApi?.toggleAlwaysOnTop(next);
    if (res?.snapshot) setSnapshot(res.snapshot);
  };

  const handleMinimizeToTray = () => window.monitorApi?.minimizeToTray();

  const handleToggleMaximize = async () => {
    const res = await window.monitorApi?.toggleMaximize();
    setMaximized(Boolean(res?.maximized));
  };

  const handleOpenTab = async (tabId) => {
    setActiveTab(tabId);
    await handleSetMode('expanded');
  };

  if (error) {
    return (
      <div className="widget-shell">
        <div className="titlebar drag-region">
          <div className="brand">
            <LogoMark size={18} />
            <span>Claude Code Monitor</span>
          </div>
          <div className="window-controls no-drag">
            <button className="win-btn close" title="Hide to tray" onClick={handleMinimizeToTray}>
              <CloseIcon size={14} />
            </button>
          </div>
        </div>
        <div className="error-panel">{error}</div>
      </div>
    );
  }

  if (currentMode !== 'expanded') {
    return (
      <FloatingWidget
        mode={currentMode}
        snapshot={snapshot}
        alwaysOnTop={alwaysOnTop}
        onSetMode={handleSetMode}
        onOpenTab={handleOpenTab}
        onTogglePin={handleTogglePin}
        onMinimizeToTray={handleMinimizeToTray}
      />
    );
  }

  const health = snapshot?.health || {};
  const summary = snapshot?.summary || {};
  const degraded = health.status === 'degraded';

  return (
    <div className={`widget-shell expanded ${maximized ? 'is-maximized' : ''}`}>
      <header className="titlebar drag-region" onDoubleClick={handleToggleMaximize}>
        <div className="brand">
          <LogoMark size={20} />
          <span className="brand-name">Claude Code Monitor</span>
          <span className={`live-pill ${degraded ? 'warn' : ''}`}>
            <StatusDot tone={degraded ? 'amber' : 'green'} pulse={!degraded} />
            {degraded ? 'Degraded' : 'Monitoring'}
          </span>
        </div>
        <div className="window-controls no-drag" onDoubleClick={(e) => e.stopPropagation()}>
          <button
            className={`win-btn ${alwaysOnTop ? 'active' : ''}`}
            title={alwaysOnTop ? 'Always on top: on' : 'Always on top: off'}
            onClick={() => handleTogglePin(!alwaysOnTop)}
          >
            <PinIcon size={14} />
          </button>
          <button className="win-btn" title="Settings" onClick={() => setActiveTab('settings')}>
            <SettingsIcon size={15} />
          </button>
          <button className="win-btn" title="Collapse to floating widget" onClick={() => handleSetMode('compact')}>
            <CollapseIcon size={14} />
          </button>
          <span className="win-sep" />
          <button className="win-btn" title="Minimize to bubble" onClick={() => handleSetMode('bubble')}>
            <MinusIcon size={15} />
          </button>
          <button className="win-btn" title={maximized ? 'Restore' : 'Maximize'} onClick={handleToggleMaximize}>
            {maximized ? <RestoreIcon size={13} /> : <MaximizeIcon size={13} />}
          </button>
          <button className="win-btn close" title="Hide to system tray" onClick={handleMinimizeToTray}>
            <CloseIcon size={15} />
          </button>
        </div>
      </header>

      <div className="expanded-body">
        <nav className="sidebar no-drag" aria-label="Sections">
          <div className="sidebar-nav">
            {TABS.map(({ id, label, Icon, count, live }) => {
              const n = count ? count(summary) : 0;
              return (
                <button
                  key={id}
                  className={`nav-item ${activeTab === id ? 'active' : ''}`}
                  onClick={() => setActiveTab(id)}
                  aria-current={activeTab === id ? 'page' : undefined}
                >
                  <Icon size={17} />
                  <span className="nav-label">{label}</span>
                  {n > 0 && <span className={`nav-count ${live ? 'live' : ''}`}>{n}</span>}
                </button>
              );
            })}
          </div>

          <div className="sidebar-footer">
            <div className="version">v{APP_VERSION}</div>
            <div className="status-line">
              <StatusDot tone={degraded ? 'amber' : 'green'} />
              <span>{degraded ? 'Check Settings' : 'Running Locally'}</span>
            </div>
          </div>
        </nav>

        <main className="main-area">
          {!snapshot ? (
            <div className="loading">Scanning your machine…</div>
          ) : (
            <>
              {activeTab === 'overview' && <OverviewPage snapshot={snapshot} onNavigate={setActiveTab} />}
              {activeTab === 'sessions' && <SessionsPage snapshot={snapshot} />}
              {activeTab === 'tests' && <TestsPage snapshot={snapshot} setSnapshot={setSnapshot} />}
              {activeTab === 'ports' && <PortsPage snapshot={snapshot} />}
              {activeTab === 'projects' && <ProjectsPage snapshot={snapshot} setSnapshot={setSnapshot} />}
              {activeTab === 'settings' && <SettingsPage snapshot={snapshot} onNavigate={setActiveTab} />}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
