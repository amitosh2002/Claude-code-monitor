'use strict';

const { createHooksManager } = require('../src/monitor/claude/hooksManager');

const manager = createHooksManager();
const result = manager.uninstall();
console.log(JSON.stringify(result, null, 2));
process.exit(result.ok ? 0 : 1);
