# Development History

## Milestone 1: Windows Desktop Foundation — Completed
- **Implemented**:
  - Electron shell (`electron/main.js`, `electron/preload.js`) with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and single-instance lock.
  - Floating widget window (`electron/windows/widgetWindow.js`) with 3 modes (`pill`, `compact`, `expanded`), frameless rounded HUD, `alwaysOnTop` default + toggle, draggable header, and persisted per-mode screen coordinates.
  - System tray (`electron/tray/trayManager.js`) with minimize-to-tray, restore, mode switching, and live status tooltip.
  - SQLite database (`src/database/database.js`, `001_initial.sql`) with WAL mode, migrations, repositories, and 14-day retention cleanup.
  - React + SCSS UI (`src/renderer/`) with `Overview`, `Sessions`, `Tests`, `Ports`, `Settings` tabs and `esbuild` + `sass` build pipeline (`scripts/build-renderer.js`).
  - `electron-builder.yml` configured for `ClaudeCodeMonitor-Setup.exe` (NSIS, x64, per-user).
- **Test Evidence**:
  - `npm test`: 2/2 passed (`database.test.js`, `ipcValidation.test.js`).
  - `npm run build:renderer`: succeeded (`dist-renderer/` generated).

## Milestone 2: Claude Session Monitoring — Completed
- **Implemented**:
  - Windows process scanner (`src/monitor/windows/processScanner.js`) using single batched `Get-CimInstance Win32_Process` query and ancestry-based environment inference (`PowerShell`, `Windows Terminal`, `VS Code`, `Claude Desktop`).
  - Evidence-based session state machine (`src/monitor/claude/sessionStateMachine.js`) covering `Starting`, `Working`, `Running command`, `Waiting for permission`, `Waiting for input`, `Completed`, `Ended`, `Unknown`.
  - Safe consent-based hook installer/uninstaller (`src/monitor/claude/hooksManager.js`, `scripts/install-hooks.js`, `scripts/uninstall-hooks.js`), non-blocking `scripts/hook-relay.js` (`ELECTRON_RUN_AS_NODE=1` compatible), and local HTTP `hookReceiver.js`.
  - Complementary `~/.claude/sessions/*.json` + defensive JSONL transcript metadata watcher (`src/monitor/claude/sessionDiscovery.js`).
- **Test Evidence**:
  - `npm test`: 6/6 passed (`hooksManager.test.js`, `sessionStateMachine.test.js`, `transcriptParser.test.js`, plus Milestone 1 tests).

## Milestone 3: E2E Test Monitoring — Completed
- **Implemented**:
  - Process & command-line test runner detector (`src/monitor/tests/testDetector.js`) for Playwright, Jest, Vitest, Cypress, and Mocha.
  - Machine-readable report adapters (`src/monitor/tests/adapters/*`) with explicit `countsReliable` flagging and process/report deduplication.
- **Test Evidence**:
  - `npm test`: 8/8 passed (`testAdapters.test.js` + Milestones 1–2).

## Milestone 4: Port and Server Monitoring — Completed
- **Implemented**:
  - Read-only Windows TCP listening port discovery (`src/monitor/ports/portScanner.js`) using `netstat -ano -p TCP`, joined with `processScanner` PIDs, URL derivation, and PID-change conflict detection.
  - Lightweight localhost HTTP `HEAD` probe (`src/monitor/ports/healthChecker.js`) that distinguishes verified HTTP endpoints from raw listening sockets.
- **Test Evidence**:
  - `npm test`: 10/10 passed (`portScanner.test.js` + Milestones 1–3).

## Milestone 5: Integration, Packaging, and Team Release — Completed (with local NSIS note)
- **Implemented**:
  - Project scanner (`src/monitor/projects/projectScanner.js`) and unified monitoring engine (`src/monitor/engine/monitorEngine.js`) wired into `electron/main.js`.
  - Non-secret diagnostics (`scripts/diagnose.js`) and documentation (`README.md`, `docs/ARCHITECTURE.md`, `docs/INSTALLATION.md`, `docs/PRIVACY.md`, `docs/TROUBLESHOOTING.md`).
  - Switched SQLite driver from `better-sqlite3` to built-in `node:sqlite` (`DatabaseSync` in Electron 40.10.6 / Node 24) after native-module validation showed no MSVC build tools / prebuilds for Electron 34+.
  - Built standalone unpacked Windows application: `dist/win-unpacked/Claude Code Monitor.exe` (Electron 40.10.6 x64).
- **Test Evidence**:
  - `npm test`: 11/11 passed (`projectScanner.test.js` + Milestones 1–4).
  - `node scripts/diagnose.js`: detected 6 local projects and `~/.claude`.
- **Known Environment Limitation**:
  - `makensis.exe` (NSIS) in `electron-builder` is blocked/hung by Windows Application Control on this machine (`spawn UNKNOWN`), so `ClaudeCodeMonitor-Setup.exe` could not be finalized locally. `dist/win-unpacked/Claude Code Monitor.exe` is built and ready; running `npm run dist` on a machine without Application Control blocking `makensis.exe` (or in CI) produces `dist/ClaudeCodeMonitor-Setup.exe`.

## Milestone 6: Accuracy, live test progress & UI refresh — Completed
- **Fixed**:
  - One real test run was counted up to 5 times (every `bash → npx → cmd → node` process in the chain matched), and shells/tools merely mentioning a runner were reported as running tests. Detection now classifies only the real runner process and collapses chains.
  - Runs whose process exited stayed "running" forever (only the 40 most recent rows were checked). All open runs are now finalized, and a failed process scan no longer ends runs or sessions.
  - Claude helpers (`claude.exe --chrome-native-host`, any node path containing "claude") were counted as sessions, and every session was labelled "Claude Desktop". Sessions now come from `~/.claude/sessions` with live busy/idle status and the real host (VS Code, Antigravity, Windows Terminal…).
  - Adding a project folder silently failed for Git Bash style (`c/work/app`, `/c/work/app`) and quoted paths, and for folders without `.git`/`package.json`. Paths are normalized, errors are shown, and a Browse… picker was added.
  - Ports: Docker IPv4/IPv6 helpers flagged as conflicts, IDE helper ports listed, Vite on `[::1]` never verified, "Open in VS Code" failing on newer Node (`code.cmd` spawn), stale `-wal` files making the database look corrupted.
- **Added**: live progress reporters (Playwright zero-config via `PW_TEST_REPORTER`; Vitest 1–4, Jest, Mocha/Cypress), per-run segmented progress bars with ETA, Claude-output summary parsing, activity feed, Projects page, SVG icon set and restyled UI matching the design mockup.
- **Test Evidence**: `npm test`: 30/30 passed. Verified against real Playwright 1.61 and Vitest 4.1 runs and the live machine state.
