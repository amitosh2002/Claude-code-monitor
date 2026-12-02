# Architecture

Claude Code Monitor runs as a local Electron desktop application with strict process isolation:
- **Main Process (`electron/`)**: Window management (Micro Pill, Compact Floating Card, Expanded Dashboard), system tray, single-instance lock, and validated IPC handlers.
- **Preload (`electron/preload.js`)**: Exposes a narrow `window.monitorApi` bridge with `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`.
- **Monitoring Engine (`src/monitor/`)**:
  - `claude/`: `~/.claude/sessions/<pid>.json` discovery (busy/idle status, session name, entrypoint; PID-reuse safe via process start time), optional local HTTP hook receiver (`127.0.0.1`) with a safe `~/.claude/settings.json` hook manager, and an evidence-based state machine.
  - `tests/`: Runner detection that classifies only the real runner process (e.g. `@playwright/test/cli.js test`, `vitest.mjs`, `jest.js`) and collapses launcher chains (`bash → npx → cmd → node`) into one run; live progress from the bundled reporters in `reporters/` (written to `%LOCALAPPDATA%/ClaudeCodeMonitor/live-tests`, watched with `fs.watch`); JSON report adapters; runner-summary parsing of Claude Bash output via hooks.
  - `ports/`: Read-only `netstat -ano` (TCP + TCPv6) scanner joined with processes; keeps dev servers, databases, Docker and project ports, labels them (Vite, Next.js, FastAPI, PostgreSQL…), flags real conflicts (two owners on one port) and probes HTTP on the bound address.
  - `projects/`: Monitored folders (paths normalized from Windows, Git Bash, WSL, quoted and `file://` forms) plus folders of active Claude sessions.
- **Local SQLite (`src/database/`)**: `node:sqlite` when available, otherwise WASM `sql.js` (Electron 34). Stored in `%APPDATA%/claude-code-monitor/claude-code-monitor.db` with numbered migrations, atomic writes and 14-day retention cleanup.
- **Live reporters (`reporters/`)**: Self-contained Playwright / Jest / Vitest / Mocha reporters, copied to `%LOCALAPPDATA%/ClaudeCodeMonitor/reporters` at startup (and `asarUnpack`ed when packaged) so configured paths stay valid across updates.
