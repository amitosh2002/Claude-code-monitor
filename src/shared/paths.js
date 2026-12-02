'use strict';

const path = require('path');
const os = require('os');

/**
 * Per-user data folder shared by the app, the hook relay and the live test reporters.
 * Kept outside the install directory so reporter paths stay valid across app updates.
 */
function getMonitorDataDir() {
  return path.join(process.env.LOCALAPPDATA || process.env.APPDATA || os.homedir(), 'ClaudeCodeMonitor');
}

function getLiveTestsDir() {
  return path.join(getMonitorDataDir(), 'live-tests');
}

function getInstalledReportersDir() {
  return path.join(getMonitorDataDir(), 'reporters');
}

module.exports = {
  getMonitorDataDir,
  getLiveTestsDir,
  getInstalledReportersDir
};
