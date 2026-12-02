'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { createHooksManager } = require('../src/monitor/claude/hooksManager');
const { scanProjects } = require('../src/monitor/projects/projectScanner');

function diagnose() {
  const claudeDir = path.join(os.homedir(), '.claude');
  const hooks = createHooksManager().getStatus();
  const projects = scanProjects({});

  const report = {
    timestamp: new Date().toISOString(),
    platform: process.platform,
    arch: process.arch,
    nodeVersion: process.version,
    claudeDirExists: fs.existsSync(claudeDir),
    hooksInstalled: hooks.installed,
    hooksEventsCount: hooks.events?.length || 0,
    discoveredProjectsCount: projects.length
  };

  console.log(JSON.stringify(report, null, 2));
}

diagnose();
