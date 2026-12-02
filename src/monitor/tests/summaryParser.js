'use strict';

/**
 * Parse the final summary printed by common test runners (Playwright, Jest,
 * Vitest, Mocha, pytest, node:test). Used to attach exact counts to runs that
 * Claude Code launched through its Bash/PowerShell tool (via PostToolUse hooks).
 * Only numeric counts are extracted; no other output is retained.
 */

// eslint-disable-next-line no-control-regex
const ANSI_RE = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;

const TEST_COMMAND_RE =
  /(\bplaywright\s+test\b|\bvitest\b|\bjest\b|\bmocha\b|\bcypress\s+run\b|\bpytest\b|\bnode\s+(?:[^|&;]*\s)?--test\b|\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:test|e2e)[\w:-]*)/i;

function looksLikeTestCommand(command) {
  return typeof command === 'string' && TEST_COMMAND_RE.test(command);
}

function guessFrameworkFromCommand(command) {
  const c = String(command || '').toLowerCase();
  if (/playwright\s+test/.test(c)) return 'playwright';
  if (/\bvitest\b/.test(c)) return 'vitest';
  if (/\bjest\b/.test(c)) return 'jest';
  if (/\bcypress\b/.test(c)) return 'cypress';
  if (/\bmocha\b/.test(c)) return 'mocha';
  if (/\bpytest\b/.test(c)) return 'pytest';
  if (/--test\b/.test(c)) return 'node:test';
  return null;
}

function toMs(value, unit) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  switch ((unit || 's').toLowerCase()) {
    case 'ms':
      return Math.round(n);
    case 'm':
    case 'min':
      return Math.round(n * 60000);
    case 'h':
      return Math.round(n * 3600000);
    default:
      return Math.round(n * 1000);
  }
}

function result(framework, counts, durationMs) {
  const passed = counts.passed || 0;
  const failed = counts.failed || 0;
  const skipped = counts.skipped || 0;
  const flaky = counts.flaky || 0;
  const total = counts.total || passed + failed + skipped;
  if (passed + failed + skipped === 0 && !counts.total) return null;
  return { framework, passed, failed, skipped, flaky, total, durationMs: durationMs ?? null };
}

function parseRunnerSummary(rawText) {
  if (!rawText || typeof rawText !== 'string') return null;
  const text = rawText.replace(ANSI_RE, '').replace(/\r/g, '');
  // Only the tail holds the summary; keep parsing cheap on huge outputs.
  const tail = text.length > 20000 ? text.slice(-20000) : text;

  // Jest: "Tests:       1 failed, 2 skipped, 12 passed, 15 total"
  let m = /^\s*Tests:\s+(.+?)\s*$/m.exec(tail);
  if (m && /\btotal\b/.test(m[1])) {
    const counts = {};
    for (const [, n, kind] of m[1].matchAll(/(\d+)\s+(failed|skipped|todo|passed|total|pending)/g)) {
      const key = kind === 'todo' || kind === 'pending' ? 'skipped' : kind;
      counts[key] = (counts[key] || 0) + Number(n);
    }
    const t = /^\s*Time:\s+([\d.]+)\s*(ms|s|m)\b/m.exec(tail);
    return result('jest', counts, t ? toMs(t[1], t[2]) : null);
  }

  // Vitest: " Tests  1 failed | 12 passed | 2 skipped (15)"
  m = /^\s*Tests\s+((?:\d+\s+\w+\s*\|?\s*)+)\((\d+)\)\s*$/m.exec(tail);
  if (m) {
    const counts = { total: Number(m[2]) };
    for (const [, n, kind] of m[1].matchAll(/(\d+)\s+(failed|passed|skipped|todo|expected fail)/g)) {
      const key = kind === 'todo' ? 'skipped' : kind === 'expected fail' ? 'passed' : kind;
      counts[key] = (counts[key] || 0) + Number(n);
    }
    const d = /^\s*Duration\s+([\d.]+)\s*(ms|s|m)\b/m.exec(tail);
    return result('vitest', counts, d ? toMs(d[1], d[2]) : null);
  }

  // pytest: "===== 1 failed, 12 passed, 2 skipped in 3.21s ====="
  m = /^=+\s+(.*?\b(?:passed|failed|skipped|error|errors)\b.*?)\s+in\s+([\d.]+)s\b.*=+\s*$/m.exec(tail);
  if (m) {
    const counts = {};
    for (const [, n, kind] of m[1].matchAll(/(\d+)\s+(failed|passed|skipped|errors?|xfailed|xpassed|deselected)/g)) {
      const key = kind.startsWith('error') ? 'failed' : kind === 'xfailed' ? 'skipped' : kind === 'xpassed' ? 'passed' : kind;
      if (key === 'deselected') continue;
      counts[key] = (counts[key] || 0) + Number(n);
    }
    return result('pytest', counts, toMs(m[2], 's'));
  }

  // node:test: "ℹ tests 11 / ℹ pass 11 / ℹ fail 0 / ℹ skipped 0 / ℹ duration_ms 123"
  m = /^\s*(?:ℹ|#)\s*tests\s+(\d+)\s*$/m.exec(tail);
  if (m) {
    const grab = (k) => {
      const r = new RegExp(`^\\s*(?:ℹ|#)\\s*${k}\\s+(\\d+(?:\\.\\d+)?)\\s*$`, 'm').exec(tail);
      return r ? Number(r[1]) : 0;
    };
    return result(
      'node:test',
      { total: Number(m[1]), passed: grab('pass'), failed: grab('fail'), skipped: grab('skipped') + grab('todo') },
      Math.round(grab('duration_ms')) || null
    );
  }

  // Mocha / Cypress spec reporter: "12 passing (2s)", "1 failing", "2 pending"
  m = /^\s*(\d+)\s+passing\s*(?:\((\d+(?:\.\d+)?)\s*(ms|s|m|h)\))?\s*$/m.exec(tail);
  if (m) {
    const failing = /^\s*(\d+)\s+failing\s*$/m.exec(tail);
    const pending = /^\s*(\d+)\s+pending\s*$/m.exec(tail);
    return result(
      'mocha',
      { passed: Number(m[1]), failed: failing ? Number(failing[1]) : 0, skipped: pending ? Number(pending[1]) : 0 },
      m[2] ? toMs(m[2], m[3]) : null
    );
  }

  // Playwright: "  12 passed (2.1m)", "  1 failed", "  1 flaky", "  2 skipped", "  3 did not run"
  const pwLines = [...tail.matchAll(/^\s*(\d+)\s+(passed|failed|flaky|skipped|did not run|interrupted)(?:\s+\(([\d.]+)(ms|s|m|h)\))?\s*$/gm)];
  if (pwLines.length > 0) {
    const counts = {};
    let durationMs = null;
    for (const [, n, kind, dur, unit] of pwLines) {
      const key = kind === 'did not run' || kind === 'interrupted' ? 'skipped' : kind;
      counts[key] = Number(n); // last summary block wins
      if (dur) durationMs = toMs(dur, unit);
    }
    // Playwright reports flaky tests separately from passed ones.
    if (counts.flaky) counts.passed = (counts.passed || 0) + counts.flaky;
    return result('playwright', counts, durationMs);
  }

  return null;
}

module.exports = {
  parseRunnerSummary,
  looksLikeTestCommand,
  guessFrameworkFromCommand
};
