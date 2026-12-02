'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');

const PORT_FILE = path.join(
  process.env.LOCALAPPDATA || process.env.APPDATA || require('os').homedir(),
  'ClaudeCodeMonitor',
  'hook-port.json'
);

function readPort() {
  try {
    const raw = fs.readFileSync(PORT_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Number(parsed.port) || null;
  } catch {
    return null;
  }
}

function main() {
  const port = readPort();
  if (!port) {
    process.exit(0);
    return;
  }

  const chunks = [];
  process.stdin.on('data', (chunk) => chunks.push(chunk));
  process.stdin.on('end', () => {
    const bodyStr = Buffer.concat(chunks).toString('utf8').trim();
    if (!bodyStr) {
      process.exit(0);
      return;
    }

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: '/hook',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(bodyStr)
        },
        timeout: 250
      },
      (res) => {
        res.resume();
        process.exit(0);
      }
    );

    req.on('error', () => process.exit(0));
    req.on('timeout', () => {
      req.destroy();
      process.exit(0);
    });

    req.write(bodyStr);
    req.end();
  });

  // Safety guard so a stalled stdin never blocks Claude Code
  setTimeout(() => process.exit(0), 400).unref();
}

main();
