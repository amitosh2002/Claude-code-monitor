'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parseNetstatListening,
  deriveLocalUrl,
  reconcilePortObservations
} = require('../../src/monitor/ports/portScanner');

test('parseNetstatListening extracts IPv4 and IPv6 listening TCP sockets', () => {
  const sample = `
Active Connections

  Proto  Local Address          Foreign Address        State           PID
  TCP    0.0.0.0:5179           0.0.0.0:0              LISTENING       1234
  TCP    127.0.0.1:3000         0.0.0.0:0              LISTENING       5678
  TCP    127.0.0.1:3000         127.0.0.1:50123        ESTABLISHED     5678
  TCP    [::1]:8080             [::]:0                 LISTENING       9012
  TCP    0.0.0.0:445            0.0.0.0:0              LISTENING       4
`;

  const parsed = parseNetstatListening(sample);
  assert.equal(parsed.length, 4);
  assert.equal(parsed[0].port, 5179);
  assert.equal(parsed[1].port, 3000);
  assert.equal(parsed[2].localAddress, '[::1]');
  assert.equal(parsed[2].port, 8080);
});

test('reconcilePortObservations keeps dev servers, labels them, and ignores system/IDE ports', () => {
  assert.equal(deriveLocalUrl(5179, '127.0.0.1'), 'http://localhost:5179');
  assert.equal(deriveLocalUrl(80, '0.0.0.0'), null);

  const observations = reconcilePortObservations({
    sockets: [
      { port: 5173, protocol: 'TCP', localAddress: '[::1]', pid: 2222 },
      { port: 5173, protocol: 'TCP', localAddress: '127.0.0.1', pid: 2222 },
      { port: 5432, protocol: 'TCP', localAddress: '0.0.0.0', pid: 3333 },
      { port: 5432, protocol: 'TCP', localAddress: '[::]', pid: 3334 },
      { port: 27017, protocol: 'TCP', localAddress: '127.0.0.1', pid: 4444 },
      { port: 50000, protocol: 'TCP', localAddress: '127.0.0.1', pid: 9999 },
      { port: 57007, protocol: 'TCP', localAddress: '127.0.0.1', pid: 7777 },
      { port: 445, protocol: 'TCP', localAddress: '0.0.0.0', pid: 4 }
    ],
    processes: [
      { pid: 2222, name: 'node.exe', commandLine: 'node C:\\Projects\\demo\\node_modules\\vite\\bin\\vite.js', creationDate: 1000 },
      { pid: 3333, name: 'com.docker.backend.exe', commandLine: 'com.docker.backend.exe', creationDate: 1000 },
      { pid: 3334, name: 'wslrelay.exe', commandLine: 'wslrelay.exe --mode 2', creationDate: 1000 },
      { pid: 4444, name: 'mongod.exe', commandLine: 'mongod --dbpath C:\\data', creationDate: 1000 },
      { pid: 9999, name: 'svchost.exe', commandLine: 'svchost.exe -k netsvcs', creationDate: 1000 },
      { pid: 7777, name: 'Antigravity IDE.exe', commandLine: '"Antigravity IDE.exe" C:\\Projects\\demo', creationDate: 1000 }
    ],
    projects: [{ id: 'proj-demo', name: 'demo', path: 'C:\\Projects\\demo' }],
    previousPorts: [{ id: 'tcp-5173-2222', port: 5173, pid: 2222, firstSeenAt: 500 }]
  });

  assert.deepEqual(observations.map((o) => o.port), [5173, 5432, 27017]);
  const vite = observations[0];
  assert.equal(vite.projectId, 'proj-demo');
  assert.equal(vite.serverLabel, 'Vite Dev Server');
  assert.equal(vite.localAddress, '127.0.0.1');
  assert.equal(vite.url, 'http://localhost:5173');
  assert.equal(vite.firstSeenAt, 500);
  assert.equal(vite.conflictDetected, false);

  // Docker backend + wslrelay on the same port is one owner, not a conflict
  assert.ok(observations[1].processName.startsWith('Docker'));
  assert.equal(observations[1].conflictDetected, false);

  // Databases are labelled and get no HTTP URL
  assert.equal(observations[2].serverLabel, 'MongoDB');
  assert.equal(observations[2].url, null);
});

test('two different processes listening on the same port are flagged as a conflict', () => {
  const observations = reconcilePortObservations({
    sockets: [
      { port: 3000, protocol: 'TCP', localAddress: '0.0.0.0', pid: 10 },
      { port: 3000, protocol: 'TCP', localAddress: '[::]', pid: 11 }
    ],
    processes: [
      { pid: 10, name: 'node.exe', commandLine: 'node server.js' },
      { pid: 11, name: 'python.exe', commandLine: 'python -m http.server 3000' }
    ],
    projects: []
  });
  assert.equal(observations.length, 2);
  assert.ok(observations.every((o) => o.conflictDetected));
  assert.deepEqual(observations[0].conflictPids.sort(), [10, 11]);
});
