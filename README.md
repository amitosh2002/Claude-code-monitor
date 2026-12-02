<div align="center">

# Claude Code Monitor

**A floating Windows desktop widget that shows what your Claude Code sessions, test runs and dev servers are doing — live.**

[![CI](https://github.com/amitosh2002/claude-code-monitor/actions/workflows/ci.yml/badge.svg)](https://github.com/amitosh2002/claude-code-monitor/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![Platform: Windows 10/11](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-0078d4)
![Electron](https://img.shields.io/badge/Electron-34-47848f)

![Dashboard](docs/screenshots/overview.png)

</div>

> **Unofficial project.** Not affiliated with or endorsed by Anthropic. "Claude" and "Claude Code" are trademarks of Anthropic, PBC.

## Why

When several Claude Code sessions run in parallel — each kicking off Playwright suites, Vitest runs and dev servers — it is hard to tell at a glance which session is waiting for you, which test run is actually progressing, and which port belongs to what. Claude Code Monitor sits in a corner of your screen and answers those questions without switching windows.

Everything runs locally. No account, no cloud, no telemetry.

## Features

### Claude Code sessions
- Detects every running session (terminal, VS Code and its forks, Windows Terminal, Agent SDK) from Claude Code's own session files.
- Live status — **Working**, **Waiting for input**, and with optional hooks **Running command** / **Waiting for permission** plus the active tool.
- Session name, working directory, host app and uptime; open the folder, a terminal or VS Code in one click.

### E2E & unit tests
- One entry per real test run — launcher chains such as `bash → npx → cmd → node` are collapsed, and shells or editors that merely *mention* a runner are ignored.
- **Live progress:** exact `44 / 120 tests · 36%`, passed / failed / skipped as each test finishes, the current test name and an ETA.
- **Stalled-run detection:** a runner whose process tree has stopped using CPU (for example, left behind after the session that launched it exited) is flagged as *Stalled* instead of "running", with a one-click **Stop**.
- Final results from live reporters, JSON reports or — with hooks — from the summary Claude's test commands print.
- Supports **Playwright, Cypress, Jest, Vitest, Mocha, pytest and `node --test`**.

### Ports & servers
- Lists dev servers, databases and Docker ports with friendly labels (Vite, Next.js, FastAPI/Uvicorn, PostgreSQL, MongoDB…).
- HTTP health check on the address the server actually binds to (IPv4 or IPv6).
- Flags real conflicts — two different processes listening on the same port.

### Projects
- Add folders by path or with a folder picker. Windows, Git Bash (`/c/work/app`), WSL (`/mnt/c/...`), quoted and `file://` paths all work.
- Add a parent folder (e.g. `C:\work`) and every repo or package inside becomes a project; folders of active Claude sessions are picked up automatically.

### Widget modes
Bubble · micro pill · compact card · full dashboard. Always-on-top, minimize to tray, launch on startup.

<p align="center">
  <img src="docs/screenshots/compact-widget.png" alt="Compact widget" width="420" />
</p>

<details>
<summary>More screenshots</summary>

**Tests — live progress and history**

![Tests](docs/screenshots/tests.png)

**Sessions**

![Sessions](docs/screenshots/sessions.png)

</details>

## Install

1. Download `ClaudeCodeMonitor-Setup.exe` from the [latest release](https://github.com/amitosh2002/claude-code-monitor/releases/latest).
2. Run it — per-user install, no admin rights or Node.js needed. Windows 10/11 x64.
3. The installer is not code-signed yet, so Windows SmartScreen shows *“Windows protected your PC”* → **More info → Run anyway**.
   Machines with **Smart App Control** turned on cannot run unsigned apps at all.

See [docs/INSTALLATION.md](docs/INSTALLATION.md) for details.

## Live test progress

Process detection tells you *that* a run is active. For exact per-test progress the runner loads a tiny reporter bundled with the app; it only writes counts to `%LOCALAPPDATA%\ClaudeCodeMonitor` and never changes your test output.

| Runner | Setup |
|---|---|
| **Playwright** | Zero config: **E2E Tests → Live progress → Enable for Playwright**. Sets `PW_TEST_REPORTER`, which Playwright loads *in addition* to your reporters (even with `--reporter=line`). Restart open terminals/IDEs afterwards. |
| **Vitest** | Add the reporter to `test.reporters` (snippet below). |
| **Jest** | `reporters: ['default', '<path>/jest-reporter.js']` |
| **Mocha / Cypress** | `--reporter <path>/mocha-reporter.js` |

A config snippet that is safe to commit — it only activates on machines where the monitor is installed:

```js
// vite.config.js / vitest.config.js
import fs from 'node:fs'
import path from 'node:path'

const ccmReporter = path.join(process.env.LOCALAPPDATA ?? '', 'ClaudeCodeMonitor', 'reporters', 'vitest-reporter.mjs')

export default defineConfig({
  test: {
    reporters: ['default', ...(fs.existsSync(ccmReporter) ? [ccmReporter] : [])],
  },
})
```

Without a reporter, runs still appear with elapsed time and an estimate based on the previous run of the same suite.

## Claude Code hooks (optional)

**Settings → Claude Code hooks → Install** merges passive, non-blocking hooks into `~/.claude/settings.json` (a backup is kept, your own hooks are untouched). They add fine-grained session states and capture pass/fail counts from test commands Claude runs. **Remove hooks** takes them out again.

## Develop

Requirements: Windows 10/11, Node.js 20+.

```powershell
git clone https://github.com/amitosh2002/claude-code-monitor.git
cd claude-code-monitor
npm install
npm run dev        # build the renderer and start the app
npm test           # unit + integration tests (node:test)
npm run dist       # build dist/ClaudeCodeMonitor-Setup.exe
```

> If `npm run dist` fails with *“Cannot create symbolic link”* while extracting `winCodeSign`, enable Windows **Developer Mode** (or run the terminal as administrator) once — the archive contains macOS symlinks that Windows only creates with that privilege.

### Project layout

```
electron/          main process: window modes, tray, IPC, preload bridge
src/monitor/       monitoring engine
  claude/          session discovery, hook receiver, state machine
  tests/           runner detection, live progress, report & output parsers
  ports/           netstat scanner, server labels, HTTP health checks
  projects/        folder discovery and path normalization
  engine/          orchestration, activity feed, snapshots
src/database/      SQLite (node:sqlite or sql.js) with migrations
src/renderer/      React UI (pages, components, SCSS)
reporters/         live progress reporters for Playwright, Vitest, Jest, Mocha
tests/             unit and integration tests
```

More in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Privacy

All data stays in a local SQLite database. The app makes no network requests except optional HTTP health checks to servers on your own `localhost`. Prompts, source code and command output are never stored — only counts and status. See [docs/PRIVACY.md](docs/PRIVACY.md).

## Troubleshooting

See [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md).

## Contributing

Issues and pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE) © Amitosh Kumar
