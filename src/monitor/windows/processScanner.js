'use strict';

const { execFile } = require('child_process');

/**
 * Query running Windows processes in a single batched PowerShell CIM call.
 * Resolves { ok, processes }: ok=false means the scan itself failed (callers must
 * not treat that as "every process exited").
 */
function scanWindowsProcessesDetailed() {
  const psScript = [
    "$ErrorActionPreference = 'SilentlyContinue'",
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    'Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name, CommandLine, CreationDate, KernelModeTime, UserModeTime | ConvertTo-Json -Compress'
  ].join('; ');

  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', psScript],
      { windowsHide: true, timeout: 15000, maxBuffer: 32 * 1024 * 1024 },
      (err, stdout) => {
        if (err || !stdout || !stdout.trim()) {
          resolve({ ok: false, processes: [] });
          return;
        }
        try {
          const parsed = JSON.parse(stdout.trim());
          const list = Array.isArray(parsed) ? parsed : [parsed];
          const processes = list
            .filter((p) => p && typeof p.ProcessId === 'number')
            .map((p) => ({
              pid: p.ProcessId,
              parentPid: p.ParentProcessId || null,
              name: p.Name || '',
              commandLine: p.CommandLine || '',
              creationDate: parseCimDate(p.CreationDate),
              // Kernel + user CPU time (100ns units) -> ms; used to spot hung processes.
              cpuMs: Math.round((Number(p.KernelModeTime || 0) + Number(p.UserModeTime || 0)) / 10000)
            }));
          resolve({ ok: processes.length > 0, processes });
        } catch {
          resolve({ ok: false, processes: [] });
        }
      }
    );
  });
}

async function scanWindowsProcesses() {
  const { processes } = await scanWindowsProcessesDetailed();
  return processes;
}

function parseCimDate(raw) {
  if (!raw) return null;
  if (typeof raw === 'string') {
    const match = /\/Date\((\d+)\)\//.exec(raw);
    if (match) return Number(match[1]);
    const ms = Date.parse(raw);
    return Number.isNaN(ms) ? null : ms;
  }
  if (typeof raw === 'object' && raw.value) return parseCimDate(raw.value);
  return null;
}

const IDE_PATTERNS = [
  [/^code\.exe$/, 'VS Code'],
  [/^code - insiders\.exe$/, 'VS Code Insiders'],
  [/cursor/, 'Cursor'],
  [/windsurf/, 'Windsurf'],
  [/antigravity/, 'Antigravity'],
  [/vscodium/, 'VSCodium'],
  [/^idea(64)?\.exe$/, 'IntelliJ IDEA'],
  [/^webstorm(64)?\.exe$/, 'WebStorm'],
  [/^pycharm(64)?\.exe$/, 'PyCharm'],
  [/^rider(64)?\.exe$/, 'Rider'],
  [/^zed\.exe$/, 'Zed'],
  [/^devenv\.exe$/, 'Visual Studio']
];

/** Map an IDE executable name (any case) to a friendly label, or null. */
function ideLabelForProcessName(processName) {
  const name = String(processName || '').toLowerCase();
  for (const [re, label] of IDE_PATTERNS) {
    if (re.test(name)) return label;
  }
  return null;
}

const ENTRYPOINT_LABELS = {
  'claude-vscode': 'VS Code',
  'claude-desktop': 'Claude Desktop',
  'sdk-ts': 'Agent SDK',
  'sdk-py': 'Agent SDK',
  'sdk-cli': 'Agent SDK'
};

/**
 * Walk the parent chain (never the process itself) to infer the host app:
 * IDE (VS Code and forks), Windows Terminal, Claude Desktop, PowerShell, cmd.
 */
function inferEnvironmentFromAncestry(pid, processMap) {
  const start = processMap.get(pid);
  if (!start) return 'Unknown';
  let currentPid = start.parentPid;
  const visited = new Set([pid]);
  let shell = null;

  for (let depth = 0; depth < 10 && currentPid; depth++) {
    if (visited.has(currentPid)) break;
    visited.add(currentPid);
    const proc = processMap.get(currentPid);
    if (!proc) break;

    const name = (proc.name || '').toLowerCase();
    const cmd = (proc.commandLine || '').toLowerCase();

    const ide = ideLabelForProcessName(name);
    if (ide) return ide;
    if (name === 'windowsterminal.exe' || name === 'openconsole.exe') return 'Windows Terminal';
    if (name === 'claude.exe' && (cmd.includes('anthropicclaude') || cmd.includes('\\windowsapps\\'))) {
      return 'Claude Desktop';
    }
    if (!shell) {
      if (name === 'pwsh.exe' || name === 'powershell.exe') shell = 'PowerShell';
      else if (name === 'cmd.exe') shell = 'Command Prompt';
      else if (name === 'bash.exe' || name === 'mintty.exe') shell = 'Git Bash';
      else if (name === 'wsl.exe' || name === 'wslhost.exe') shell = 'WSL';
    }
    if (name === 'explorer.exe' || name === 'services.exe' || name === 'svchost.exe') break;

    currentPid = proc.parentPid;
  }

  return shell || 'Terminal';
}

function environmentFromEntrypoint(entrypoint) {
  return ENTRYPOINT_LABELS[String(entrypoint || '').toLowerCase()] || null;
}

/**
 * True only for the main Claude Code CLI process of a session (native claude.exe
 * or the npm cli.js), never for helpers, Chromium subprocesses or Claude Desktop.
 */
function isClaudeCodeProcess(proc) {
  const name = (proc.name || '').toLowerCase();
  const cmd = (proc.commandLine || '').toLowerCase();
  if (!cmd || cmd.includes('claude-code-monitor')) return false;

  if (name === 'claude.exe') {
    if (cmd.includes('--type=')) return false; // Chromium subprocess of Claude Desktop
    if (cmd.includes('--chrome-native-host') || cmd.includes('--native-messaging')) return false;
    if (cmd.includes('anthropicclaude') || cmd.includes('\\windowsapps\\')) return false; // Claude Desktop app itself
    if (/\s(mcp|doctor|update|install|config)\b/.test(cmd) && !cmd.includes('--output-format')) return false;
    return true;
  }

  if (name === 'node.exe' || name === 'bun.exe') {
    return (
      /@anthropic-ai[\\/]+claude-code[\\/]+cli\.(m?js)/.test(cmd) ||
      /anthropic\.claude-code-[^\\/]+[\\/]+(resources[\\/]+)?.*cli\.(m?js)/.test(cmd)
    ) && !cmd.includes('--chrome-native-host');
  }
  return false;
}

module.exports = {
  scanWindowsProcesses,
  scanWindowsProcessesDetailed,
  parseCimDate,
  inferEnvironmentFromAncestry,
  environmentFromEntrypoint,
  ideLabelForProcessName,
  isClaudeCodeProcess
};
