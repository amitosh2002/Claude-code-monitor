# Contributing

Thanks for helping improve Claude Code Monitor!

## Setup

```powershell
npm install
npm run dev     # build the renderer and launch the app
npm test        # must pass before opening a pull request
```

The app targets Windows 10/11. Most monitoring code shells out to `powershell` (process list) and `netstat` (ports), so run and test on Windows.

## Guidelines

- **Keep detection evidence-based.** A process, session or port is only reported when there is concrete evidence (a runner binary, a session file, a listening socket). When adding a new test runner, add its exact process pattern to `src/monitor/tests/testDetector.js` and a test with a realistic command line — including the launcher chain — to `tests/unit/testDetector.test.js`.
- **Never store sensitive data.** Prompts, source code, command output and environment variables must not be written to the database. Parsers may extract counts and status only.
- **Reporters must never break a test run.** Code in `reporters/` must catch every error and only write to the live-progress folder.
- **No new runtime dependencies** without a good reason — the app ships as a single installer.
- Match the existing code style (CommonJS in main/monitor code, React function components in the renderer).

## Pull requests

1. Fork and create a branch from `main`.
2. Add or update tests for behavior changes.
3. Run `npm test` and `npm run build:renderer`.
4. Describe *what* changed and *why*; screenshots for UI changes.

## Reporting security issues

See [SECURITY.md](SECURITY.md).
