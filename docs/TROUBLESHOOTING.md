# Troubleshooting

- **Widget not visible**: Click the **Claude Code Monitor** icon in the Windows system tray, or right-click it to switch between Bubble, Pill, Compact and Dashboard modes.
- **Adding a project folder fails**: Paste the folder path or use **Projects → Browse…**. `C:\work\app`, `C:/work/app`, `/c/work/app` (Git Bash), `"C:\work\app"` (Explorer "Copy as path"), `~\work` and `%USERPROFILE%\work` are all accepted. If the folder doesn't exist, the error says so.
- **Test run shows "Running" without counts**: Process detection only knows *that* a run is active. Open **E2E Tests → Live progress**:
  - Playwright: click **Enable for Playwright** (sets `PW_TEST_REPORTER` for your user and in `~/.claude/settings.json`). Restart open terminals/IDEs so they inherit it. It is added alongside your reporters, even with `--reporter=line`.
  - Vitest / Jest / Mocha / Cypress: add the bundled reporter to your config (copy the snippet from the same panel).
  - While no reporter is configured, runs are shown with an estimate based on the previous run of the same suite.
- **A run shows "Finished" with no result**: The runner exited without a live reporter, without a JSON report and (for Claude-launched runs) without Claude hooks installed. Enable any of those to capture pass/fail counts.
- **A run stays "Running" for hours**: The runner process really is still alive (often a hung `playwright test` waiting on a server). Check the PID in Task Manager.
- **Claude sessions show "Waiting for input" vs "Working"**: This comes from Claude Code's own `~/.claude/sessions/<pid>.json` status. Install hooks (**Settings → Claude Code hooks**) for finer states such as *Running command* and *Waiting for permission*.
- **A port you expect is missing**: Only dev servers, databases, Docker and project-related ports are listed. Add any port in **Ports & Servers → Watch a specific port**.
- **Diagnostics**: Run `node scripts/diagnose.js` in the project directory for a non-secret environment summary.
