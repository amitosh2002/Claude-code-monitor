# Changelog

## 1.1.0

### Fixed
- A single test run was reported several times (every process of `bash → npx → cmd → node` matched), and shells or editors that merely mentioned a runner showed up as running tests. Only the real runner process is counted now.
- Finished runs could stay "running" forever; hung runs left behind by a closed session are now shown as **Stalled** with a **Stop** button.
- Helper processes were counted as Claude sessions, and every session was labelled "Claude Desktop". Sessions now come from Claude Code's session files with live status and the real host app.
- Adding project folders failed for Git Bash style and quoted paths, and for folders without `.git`/`package.json`.
- Docker's IPv4/IPv6 helpers were flagged as port conflicts; IDE helper ports were listed; IPv6-only dev servers were never health-checked.
- "Open in VS Code" did nothing on newer Node.js versions.

### Added
- Live test progress reporters for Playwright (zero-config), Vitest 1–4, Jest, Mocha and Cypress.
- Segmented progress bars, ETA, current test name, estimates from previous runs.
- Final results parsed from the summary of test commands run by Claude (with hooks).
- Projects page with folder picker, activity feed, server labels, redesigned UI with an SVG icon set.

## 1.0.0
- Initial version: floating widget, Claude session discovery, test runner detection, port monitoring, projects, system tray, SQLite storage.
