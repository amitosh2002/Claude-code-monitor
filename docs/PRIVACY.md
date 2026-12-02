# Privacy & Local-Only Design

- **Local machine only.** Monitoring data, settings and history stay in a local SQLite database on your Windows machine.
- **No accounts, no cloud, no telemetry.** The only network traffic is the optional HTTP health check (`HEAD /`) sent to servers listening on your own `localhost`.
- **Minimal metadata.** Prompts, transcripts, source code, command output, environment variables and API keys are never stored or transmitted. From Claude Code's files the app reads session id, process id, working directory, name and busy/idle status; from test output it extracts numbers only (passed / failed / skipped / duration).
- **Consent-based changes.** Nothing outside the app's own folders is modified unless you click:
  - *Install hooks* — merges monitor hooks into `~/.claude/settings.json` after creating a `.ccm-backup`; existing hooks are preserved and *Remove hooks* deletes only monitor-owned entries.
  - *Enable for Playwright* — sets the `PW_TEST_REPORTER` user environment variable and the same key in `~/.claude/settings.json`; *Disable* removes them.
- **Stop process** only ends a test run you explicitly choose, after a second confirming click.
