import React, { useEffect, useState } from 'react';
import { Badge, Card, StatusDot, useToast, runAction } from '../components/ui.jsx';
import { ShieldIcon, ZapIcon, ArrowRightIcon } from '../components/Icons.jsx';

function Toggle({ checked, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`switch ${checked ? 'on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span className="switch-knob" />
    </button>
  );
}

const PREFS = [
  { key: 'alwaysOnTop', label: 'Always on top', desc: 'Keep the floating widget above other windows while you work' },
  { key: 'minimizeToTray', label: 'Close to system tray', desc: 'Closing the window keeps monitoring in the background' },
  { key: 'launchOnStartup', label: 'Launch on Windows startup', desc: 'Start Claude Code Monitor when you sign in' },
  { key: 'httpHealthChecksEnabled', label: 'Local HTTP health checks', desc: 'Send a lightweight HEAD request to local dev servers to show their HTTP status' }
];

export default function SettingsPage({ snapshot, onNavigate }) {
  const toast = useToast();
  const settings = snapshot?.settings || {};
  const adapters = snapshot?.health?.adapters || {};
  const [hooksStatus, setHooksStatus] = useState(null);

  useEffect(() => {
    window.monitorApi?.getHooksStatus().then(setHooksStatus).catch(() => {});
  }, []);

  const updateSetting = (partial) => runAction(toast, window.monitorApi?.updateSettings(partial), 'Settings saved');

  const handleHooks = async (install) => {
    await runAction(
      toast,
      install ? window.monitorApi?.installHooks() : window.monitorApi?.uninstallHooks(),
      install ? 'Claude hooks installed — new Claude sessions report live status' : 'Monitor hooks removed'
    );
    setHooksStatus(await window.monitorApi?.getHooksStatus());
  };

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Settings</h1>
          <p className="subtitle">Everything stays on this machine</p>
        </div>
      </div>

      <Card title="Widget & startup">
        {PREFS.map((p) => (
          <div className="setting-row" key={p.key}>
            <div>
              <div className="setting-label">{p.label}</div>
              <div className="setting-desc">{p.desc}</div>
            </div>
            <Toggle label={p.label} checked={Boolean(settings[p.key])} onChange={(v) => updateSetting({ [p.key]: v })} />
          </div>
        ))}
      </Card>

      <Card
        title="Claude Code hooks"
        action={
          <Badge tone={hooksStatus?.installed ? 'green' : hooksStatus?.partial ? 'amber' : 'gray'} dot>
            {hooksStatus?.installed ? 'Installed' : hooksStatus?.partial ? 'Partially installed' : 'Not installed'}
          </Badge>
        }
      >
        <p className="setting-desc">
          Optional. Sessions and their busy/idle state are detected without hooks. Hooks add finer detail — “Running command”, “Waiting
          for permission”, the active tool — and capture pass/fail counts from test commands Claude runs. They are merged into
          <code>~/.claude/settings.json</code> without touching your own hooks (a backup is kept).
        </p>
        <div className="btn-row">
          <button className="btn btn-primary" onClick={() => handleHooks(true)}>
            {hooksStatus?.installed ? 'Reinstall hooks' : 'Install hooks'}
          </button>
          {(hooksStatus?.installed || hooksStatus?.partial) && (
            <button className="btn btn-danger" onClick={() => handleHooks(false)}>
              Remove hooks
            </button>
          )}
        </div>
      </Card>

      <Card title="Live test progress" icon={<ZapIcon size={15} />}>
        <div className="setting-row">
          <div className="setting-desc">Exact per-test progress for Playwright, Vitest, Jest, Mocha and Cypress runs.</div>
          <button className="btn btn-sm" onClick={() => onNavigate('tests')}>
            Configure <ArrowRightIcon size={12} />
          </button>
        </div>
      </Card>

      <Card title="Monitor health">
        {Object.entries(adapters).map(([name, a]) => (
          <div className="setting-row compact" key={name}>
            <div className="setting-label cap">{name}</div>
            <div className="health-val">
              <StatusDot tone={a.status === 'degraded' ? 'amber' : a.status === 'healthy' ? 'green' : 'gray'} />
              {a.message}
            </div>
          </div>
        ))}
      </Card>

      <Card title="Privacy" icon={<ShieldIcon size={15} />}>
        <p className="setting-desc">
          All data stays in a local database on this machine. No accounts, no network calls besides optional HTTP checks to your own
          localhost servers. Prompts, source code and command output are never stored — only counts and status.
        </p>
      </Card>
    </div>
  );
}
