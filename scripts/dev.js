'use strict';

const { spawn } = require('child_process');
const http = require('http');

const DEV_URL = 'http://localhost:5179';

function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      http
        .get(url, (res) => {
          res.resume();
          resolve();
        })
        .on('error', () => {
          if (Date.now() - start > timeoutMs) {
            reject(new Error('Timed out waiting for Vite dev server'));
          } else {
            setTimeout(check, 250);
          }
        });
    };
    check();
  });
}

async function run() {
  const viteProc = spawn('npx.cmd', ['vite'], { stdio: 'inherit', shell: false });

  viteProc.on('exit', (code) => {
    if (code && code !== 0) process.exit(code);
  });

  await waitForServer(DEV_URL);

  const electronProc = spawn('npx.cmd', ['electron', '.'], {
    stdio: 'inherit',
    env: { ...process.env, VITE_DEV_SERVER_URL: DEV_URL }
  });

  electronProc.on('exit', () => {
    viteProc.kill();
    process.exit(0);
  });
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
