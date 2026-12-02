'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const os = require('os');

const PORT_FILE = path.join(
  process.env.LOCALAPPDATA || process.env.APPDATA || os.homedir(),
  'ClaudeCodeMonitor',
  'hook-port.json'
);

function createHookReceiver({ onEvent }) {
  let server = null;
  let listeningPort = null;

  function start() {
    return new Promise((resolve, reject) => {
      server = http.createServer((req, res) => {
        if (req.method !== 'POST' || req.url !== '/hook') {
          res.writeHead(404);
          res.end();
          return;
        }

        const chunks = [];
        let size = 0;
        req.on('data', (chunk) => {
          size += chunk.length;
          if (size <= 256 * 1024) chunks.push(chunk);
        });
        req.on('end', () => {
          try {
            const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            if (payload && typeof payload === 'object') {
              onEvent({ ...payload, timestamp: Date.now() });
            }
          } catch {
            // Treat malformed payloads safely and never crash
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end('{"ok":true}');
        });
      });

      server.on('error', reject);
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        listeningPort = addr.port;
        try {
          fs.mkdirSync(path.dirname(PORT_FILE), { recursive: true });
          fs.writeFileSync(
            PORT_FILE,
            JSON.stringify({ port: listeningPort, pid: process.pid, updatedAt: Date.now() }),
            'utf8'
          );
        } catch {
          // Non-fatal if port file write fails
        }
        resolve(listeningPort);
      });
    });
  }

  function stop() {
    if (server) {
      server.close();
      server = null;
    }
    try {
      if (fs.existsSync(PORT_FILE)) fs.unlinkSync(PORT_FILE);
    } catch {
      // Ignore cleanup errors
    }
  }

  return {
    start,
    stop,
    getPort: () => listeningPort
  };
}

module.exports = { createHookReceiver };
