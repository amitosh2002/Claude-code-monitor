'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const { getInstalledReportersDir } = require('../../shared/paths');

const REPORTER_FILES = {
  playwright: 'playwright-reporter.js',
  jest: 'jest-reporter.js',
  vitest: 'vitest-reporter.mjs',
  mocha: 'mocha-reporter.js'
};
const SHARED_FILES = ['live-writer.js'];
const PW_ENV = 'PW_TEST_REPORTER';

function runPowerShell(script) {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: 15000 },
      (err, stdout, stderr) => resolve({ ok: !err, stdout: String(stdout || '').trim(), stderr: String(stderr || '').trim() })
    );
  });
}

function psQuote(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function samePath(a, b) {
  if (!a || !b) return false;
  return path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
}

/**
 * Copies the bundled live reporters to a stable per-user folder and manages the
 * optional zero-config Playwright hook (PW_TEST_REPORTER), which Playwright
 * loads in addition to the configured / --reporter reporters.
 */
function createLiveReporterManager({
  sourceDir,
  installDir = getInstalledReportersDir(),
  claudeSettingsPath = path.join(os.homedir(), '.claude', 'settings.json')
} = {}) {
  const reporterPaths = Object.fromEntries(
    Object.entries(REPORTER_FILES).map(([k, file]) => [k, path.join(installDir, file)])
  );

  function ensureInstalled() {
    try {
      fs.mkdirSync(installDir, { recursive: true });
      for (const file of [...Object.values(REPORTER_FILES), ...SHARED_FILES]) {
        const src = path.join(sourceDir, file);
        const dest = path.join(installDir, file);
        const content = fs.readFileSync(src);
        let current = null;
        try {
          current = fs.readFileSync(dest);
        } catch {
          current = null;
        }
        if (!current || !current.equals(content)) fs.writeFileSync(dest, content);
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  async function readUserEnv() {
    const res = await runPowerShell(`[Environment]::GetEnvironmentVariable(${psQuote(PW_ENV)}, 'User')`);
    return res.ok ? res.stdout || null : null;
  }

  function readClaudeSettings() {
    try {
      if (!fs.existsSync(claudeSettingsPath)) return { exists: false, data: {} };
      const raw = fs.readFileSync(claudeSettingsPath, 'utf8');
      return { exists: true, data: raw.trim() ? JSON.parse(raw) : {} };
    } catch (err) {
      return { exists: true, data: null, error: err.message };
    }
  }

  function writeClaudeEnv(value) {
    const { exists, data, error } = readClaudeSettings();
    if (!data) return { ok: false, error: `Could not parse ${claudeSettingsPath}: ${error}` };
    if (!value && (!data.env || !samePath(data.env[PW_ENV], reporterPaths.playwright))) return { ok: true };
    const next = { ...data, env: { ...(data.env && typeof data.env === 'object' ? data.env : {}) } };
    if (value) {
      next.env[PW_ENV] = value;
    } else if (samePath(next.env[PW_ENV], reporterPaths.playwright)) {
      delete next.env[PW_ENV];
    }
    if (Object.keys(next.env).length === 0) delete next.env;
    try {
      fs.mkdirSync(path.dirname(claudeSettingsPath), { recursive: true });
      if (exists) {
        const backup = `${claudeSettingsPath}.ccm-backup`;
        if (!fs.existsSync(backup)) fs.copyFileSync(claudeSettingsPath, backup);
      }
      fs.writeFileSync(claudeSettingsPath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  async function getStatus() {
    const installed = Object.values(reporterPaths).every((p) => fs.existsSync(p));
    const userEnv = await readUserEnv();
    const claude = readClaudeSettings();
    const claudeEnv = claude.data && claude.data.env ? claude.data.env[PW_ENV] || null : null;
    const userEnvOurs = samePath(userEnv, reporterPaths.playwright);
    const claudeEnvOurs = samePath(claudeEnv, reporterPaths.playwright);
    return {
      installed,
      reportersDir: installDir,
      reporters: reporterPaths,
      playwrightEnabled: userEnvOurs || claudeEnvOurs,
      playwrightUserEnv: userEnvOurs,
      playwrightClaudeEnv: claudeEnvOurs,
      conflict:
        (userEnv && !userEnvOurs ? userEnv : null) || (claudeEnv && !claudeEnvOurs ? claudeEnv : null)
    };
  }

  async function enablePlaywright() {
    const install = ensureInstalled();
    if (!install.ok) return install;
    const status = await getStatus();
    if (status.conflict) {
      return { ok: false, error: `${PW_ENV} is already set to "${status.conflict}". Remove it first.` };
    }
    const envRes = await runPowerShell(
      `[Environment]::SetEnvironmentVariable(${psQuote(PW_ENV)}, ${psQuote(reporterPaths.playwright)}, 'User')`
    );
    const claudeRes = writeClaudeEnv(reporterPaths.playwright);
    if (!envRes.ok && !claudeRes.ok) return { ok: false, error: envRes.stderr || claudeRes.error };
    return { ok: true, status: await getStatus() };
  }

  async function disablePlaywright() {
    const userEnv = await readUserEnv();
    if (samePath(userEnv, reporterPaths.playwright)) {
      await runPowerShell(`[Environment]::SetEnvironmentVariable(${psQuote(PW_ENV)}, $null, 'User')`);
    }
    const claudeRes = writeClaudeEnv(null);
    return { ok: claudeRes.ok, error: claudeRes.error, status: await getStatus() };
  }

  return { ensureInstalled, getStatus, enablePlaywright, disablePlaywright, reporterPaths };
}

module.exports = { createLiveReporterManager, REPORTER_FILES, PW_ENV };
