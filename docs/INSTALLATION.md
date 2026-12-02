# Installation

## Install the app

1. Download `ClaudeCodeMonitor-Setup.exe` from the [latest release](https://github.com/amitosh2002/claude-code-monitor/releases/latest).
2. Run it on Windows 10 or 11 (x64). It installs for the current user — no administrator rights, Node.js, Python or database server needed. You can choose the install folder; Start menu and desktop shortcuts are created.
3. The installer is not code-signed yet:
   - **SmartScreen** shows *“Windows protected your PC”* → click **More info → Run anyway**.
   - **Smart App Control** (Windows 11) blocks unsigned apps with no override. It must be off to run the app.
4. Launch **Claude Code Monitor**. The widget appears in the bottom-right corner; the tray icon restores it and switches modes.

## First-time setup

- **Projects → Add / Browse…** — add the folders you work in (a parent folder such as `C:\work` adds every repo inside).
- **E2E Tests → Live progress → Enable for Playwright** — exact per-test progress for Playwright. Restart open terminals, IDEs and Claude sessions afterwards. For Vitest / Jest / Mocha / Cypress add the reporter shown in the same panel to your config.
- **Settings → Claude Code hooks → Install** (optional) — finer session states and test results from Claude's test commands.
- **Settings → Launch on Windows startup** — keep it running.

## Upgrade

Run the newer installer; settings and history are kept. Quit the running app from the tray first.

## Uninstall

*Settings → Apps → Installed apps → Claude Code Monitor → Uninstall.* Before uninstalling you may want to:
- **Settings → Remove hooks** to take the monitor hooks out of `~/.claude/settings.json`.
- **E2E Tests → Live progress → Disable** to remove `PW_TEST_REPORTER`.

Local data lives in `%APPDATA%\Claude Code Monitor` and `%LOCALAPPDATA%\ClaudeCodeMonitor` and can be deleted afterwards.
