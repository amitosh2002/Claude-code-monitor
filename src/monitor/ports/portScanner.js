'use strict';

const { execFile } = require('child_process');
const { ideLabelForProcessName } = require('../windows/processScanner');

/**
 * Parse `netstat -ano -p TCP` (and TCPv6) output into listening TCP socket entries.
 */
function parseNetstatListening(stdout) {
  if (!stdout || typeof stdout !== 'string') return [];
  const lines = stdout.split(/\r?\n/);
  const seen = new Set();
  const entries = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('TCP')) continue;
    const parts = trimmed.split(/\s+/);
    // Format: TCP <localAddr> <foreignAddr> <state> <pid>
    if (parts.length < 5) continue;
    const state = parts[3].toUpperCase();
    if (state !== 'LISTENING') continue;

    const localFull = parts[1];
    const pid = Number(parts[4]);
    const lastColon = localFull.lastIndexOf(':');
    if (lastColon === -1) continue;

    const localAddress = localFull.slice(0, lastColon);
    const port = Number(localFull.slice(lastColon + 1));
    if (!port || Number.isNaN(port) || Number.isNaN(pid)) continue;

    const key = `${port}:${pid}:${localAddress}`;
    if (seen.has(key)) continue;
    seen.add(key);

    entries.push({ port, protocol: 'TCP', localAddress, pid });
  }

  return entries;
}

function runNetstat(args) {
  return new Promise((resolve) => {
    execFile('netstat.exe', args, { windowsHide: true, timeout: 8000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => {
      resolve(err || !stdout ? '' : stdout);
    });
  });
}

async function scanListeningTcpPorts() {
  const [v4, v6] = await Promise.all([runNetstat(['-ano', '-p', 'TCP']), runNetstat(['-ano', '-p', 'TCPv6'])]);
  return parseNetstatListening(`${v4}\n${v6}`);
}

const SYSTEM_PROCESSES = new Set([
  'system',
  'svchost.exe',
  'lsass.exe',
  'wininit.exe',
  'services.exe',
  'spoolsv.exe',
  'smss.exe',
  'csrss.exe',
  'winlogon.exe',
  'searchindexer.exe',
  'msedge.exe',
  'chrome.exe',
  'firefox.exe',
  'steam.exe',
  'spotify.exe',
  'onedrive.exe',
  'teams.exe',
  'ms-teams.exe',
  'slack.exe',
  'discord.exe',
  'code.exe',
  'cursor.exe',
  'antigravity.exe',
  'windsurf.exe',
  'claude.exe',
  'agy.exe',
  'language_server_windows_x64.exe',
  'githubdesktop.exe',
  'postman.exe',
  'figma.exe',
  'notion.exe'
]);

const DEV_PROCESSES = new Set([
  'node.exe',
  'bun.exe',
  'deno.exe',
  'python.exe',
  'python3.exe',
  'pythonw.exe',
  'uvicorn.exe',
  'gunicorn.exe',
  'flask.exe',
  'java.exe',
  'javaw.exe',
  'dotnet.exe',
  'iisexpress.exe',
  'ruby.exe',
  'php.exe',
  'php-cgi.exe',
  'go.exe',
  'air.exe',
  'nginx.exe',
  'httpd.exe',
  'caddy.exe',
  'postgres.exe',
  'mongod.exe',
  'mongos.exe',
  'redis-server.exe',
  'memurai.exe',
  'mysqld.exe',
  'mariadbd.exe',
  'elasticsearch.exe',
  'ollama.exe',
  'ollama app.exe',
  'esbuild.exe',
  'hugo.exe',
  'rails.exe'
]);

const LABEL_RULES = [
  [/[\\/]vite[\\/]bin[\\/]vite|\bvite\b(\s|$)/i, 'Vite Dev Server', true],
  [/[\\/]next[\\/]dist[\\/]|\bnext\s+(dev|start)\b/i, 'Next.js', true],
  [/react-scripts/i, 'React App', true],
  [/@angular[\\/]cli|\bng\s+serve\b/i, 'Angular Dev Server', true],
  [/webpack(-dev-server|\s+serve)/i, 'Webpack Dev Server', true],
  [/[\\/]nuxt|\bnuxi?\b/i, 'Nuxt', true],
  [/[\\/]astro[\\/]/i, 'Astro', true],
  [/storybook/i, 'Storybook', true],
  [/[\\/]@nestjs[\\/]|nest\s+start/i, 'NestJS', true],
  [/playwright[\\/].*cli\.js"?\s+(show-report|test-server)|playwright\s+show-report/i, 'Playwright Report', true],
  [/\buvicorn\b/i, 'Uvicorn (FastAPI)', true],
  [/\bgunicorn\b/i, 'Gunicorn', true],
  [/manage\.py["']?\s+runserver/i, 'Django', true],
  [/\bflask\b/i, 'Flask', true],
  [/\bstreamlit\b/i, 'Streamlit', true],
  [/jupyter/i, 'Jupyter', true],
  [/http\.server/i, 'Python HTTP Server', true],
  [/spring|\.jar\b/i, 'Java App', true],
  [/\bnodemon\b|\bts-node\b|\btsx\b/i, 'Node Server', true],
  [/postgres/i, 'PostgreSQL', false],
  [/mongod/i, 'MongoDB', false],
  [/redis-server|memurai/i, 'Redis', false],
  [/mysqld/i, 'MySQL', false],
  [/mariadbd/i, 'MariaDB', false],
  [/elasticsearch/i, 'Elasticsearch', true],
  [/ollama/i, 'Ollama', true],
  [/nginx/i, 'Nginx', true],
  [/httpd/i, 'Apache', true],
  [/iisexpress/i, 'IIS Express', true],
  [/dotnet/i, '.NET App', true],
  [/\brails\b|\bpuma\b/i, 'Rails', true],
  [/php/i, 'PHP Server', true]
];

const NAME_LABELS = {
  'node.exe': 'Node Server',
  'bun.exe': 'Bun Server',
  'deno.exe': 'Deno Server',
  'python.exe': 'Python Server',
  'python3.exe': 'Python Server',
  'pythonw.exe': 'Python Server',
  'java.exe': 'Java App',
  'javaw.exe': 'Java App'
};

function describeServer(proc, docker) {
  const name = String(proc?.name || '').toLowerCase();
  const haystack = `${name} ${proc?.commandLine || ''}`;
  if (docker) return { label: 'Docker', http: true };
  for (const [re, label, http] of LABEL_RULES) {
    if (re.test(haystack)) return { label, http };
  }
  return { label: NAME_LABELS[name] || (proc?.name ? proc.name.replace(/\.exe$/i, '') : 'Unknown'), http: true };
}

function deriveLocalUrl(port, localAddress) {
  if (port < 1024) return null;
  const addr = String(localAddress || '').replace(/^\[|\]$/g, '');
  if (addr === '127.0.0.1' || addr === '0.0.0.0' || addr === '::' || addr === '::1' || addr === 'localhost') {
    return `http://localhost:${port}`;
  }
  return null;
}

function isDockerProcess(proc) {
  if (!proc) return false;
  const name = (proc.name || '').toLowerCase();
  const cmd = (proc.commandLine || '').toLowerCase();
  return (
    name.includes('docker') ||
    name === 'vpnkit.exe' ||
    name === 'wslrelay.exe' ||
    name === 'com.docker.backend.exe' ||
    cmd.includes('docker desktop') ||
    cmd.includes('com.docker')
  );
}

function ancestorsOf(pid, processMap, max = 8) {
  const out = [];
  const seen = new Set([pid]);
  let cur = processMap.get(pid);
  for (let i = 0; cur && i < max; i++) {
    const parent = processMap.get(cur.parentPid);
    if (!parent || seen.has(parent.pid)) break;
    seen.add(parent.pid);
    out.push(parent);
    cur = parent;
  }
  return out;
}

function addressRank(addr) {
  const a = String(addr || '');
  if (a === '127.0.0.1') return 0;
  if (a === '0.0.0.0') return 1;
  if (a === '[::1]') return 2;
  if (a === '[::]') return 3;
  return 4;
}

/**
 * Turn raw listening sockets into port observations worth showing:
 * Docker ports, dev servers / databases, project-associated and user-added ports.
 */
function reconcilePortObservations({
  sockets,
  processes,
  projects,
  previousPorts,
  monitoredPorts = [],
  cwdByPid = new Map(),
  selfPid = null,
  now = Date.now()
}) {
  const processMap = new Map((processes || []).map((p) => [p.pid, p]));
  const isSelf = (pid) => selfPid != null && (pid === selfPid || ancestorsOf(pid, processMap).some((a) => a.pid === selfPid));
  const prevById = new Map((previousPorts || []).map((p) => [p.id, p]));
  const prevByPort = new Map((previousPorts || []).map((p) => [p.port, p]));
  const customPorts = new Set((monitoredPorts || []).map(Number).filter(Boolean));
  const projectList = (projects || []).filter((p) => p.path);

  // Docker publishes one port from several helper processes (backend, wslrelay, vpnkit):
  // treat them as a single owner so they neither duplicate rows nor look like a conflict.
  const ownerOf = (pid) => (isDockerProcess(processMap.get(pid)) ? 'docker' : String(pid));

  // All distinct owners per port (for real conflict detection).
  const ownersByPort = new Map();
  const pidsByPort = new Map();
  for (const sock of sockets || []) {
    if (sock.pid === 0 || sock.pid === 4) continue;
    if (!ownersByPort.has(sock.port)) {
      ownersByPort.set(sock.port, new Set());
      pidsByPort.set(sock.port, new Set());
    }
    ownersByPort.get(sock.port).add(ownerOf(sock.pid));
    pidsByPort.get(sock.port).add(sock.pid);
  }

  // One entry per (port, owner), preferring the most "local" bind address.
  const bestByKey = new Map();
  for (const sock of sockets || []) {
    if (sock.pid === 0 || sock.pid === 4) continue;
    const key = `${sock.port}:${ownerOf(sock.pid)}`;
    const prev = bestByKey.get(key);
    if (!prev || addressRank(sock.localAddress) < addressRank(prev.localAddress)) bestByKey.set(key, sock);
  }

  const results = [];
  for (const sock of bestByKey.values()) {
    const proc = processMap.get(sock.pid);
    const name = String(proc?.name || '').toLowerCase();
    const docker = isDockerProcess(proc);
    const userAdded = customPorts.has(sock.port);
    if ((SYSTEM_PROCESSES.has(name) || ideLabelForProcessName(name)) && !userAdded) continue;
    if (isSelf(sock.pid)) continue; // the monitor's own hook receiver / debug ports

    const chain = proc ? [proc, ...ancestorsOf(proc.pid, processMap)] : [];
    let matchedProject = null;
    for (const p of chain) {
      const lowerCmd = String(p.commandLine || '').toLowerCase();
      matchedProject = projectList.find((proj) => lowerCmd.includes(proj.path.toLowerCase())) || null;
      if (matchedProject) break;
    }
    if (!matchedProject) {
      const sessionAncestor = chain.find((p) => cwdByPid.has(p.pid));
      if (sessionAncestor) {
        const cwd = String(cwdByPid.get(sessionAncestor.pid)).toLowerCase();
        matchedProject =
          projectList.find((proj) => cwd === proj.path.toLowerCase() || cwd.startsWith(`${proj.path.toLowerCase()}\\`)) || null;
      }
    }

    const devProcess = DEV_PROCESSES.has(name);
    const ephemeral = sock.port >= 49152;
    // Ephemeral ports (>= 49152) are almost always IDE/tool RPC ports, not servers you started.
    const include = docker || userAdded || (devProcess && (!ephemeral || Boolean(matchedProject))) || (Boolean(matchedProject) && !ephemeral);
    if (!include) continue;

    const server = describeServer(proc, docker);
    const owners = ownersByPort.get(sock.port) || new Set();
    const pids = Array.from(pidsByPort.get(sock.port) || []);
    const id = `tcp-${sock.port}-${sock.pid}`;
    const prev = prevById.get(id) || null;
    const prevSamePort = prevByPort.get(sock.port);

    results.push({
      id,
      port: sock.port,
      protocol: sock.protocol || 'TCP',
      localAddress: sock.localAddress,
      pid: sock.pid,
      processName: docker ? `Docker (${proc?.name || 'container'})` : proc?.name || 'Unknown',
      serverLabel: server.label,
      commandLine: proc?.commandLine || null,
      projectId: matchedProject?.id || null,
      url: server.http ? deriveLocalUrl(sock.port, sock.localAddress) : null,
      healthStatus: 'unverified',
      httpStatusCode: null,
      conflictDetected: owners.size > 1,
      conflictPids: owners.size > 1 ? pids : null,
      restarted: Boolean(prevSamePort && prevSamePort.pid !== sock.pid),
      firstSeenAt: prev?.firstSeenAt || now,
      processStartedAt: proc?.creationDate || null
    });
  }

  results.sort((a, b) => a.port - b.port || a.pid - b.pid);
  return results;
}

module.exports = {
  parseNetstatListening,
  scanListeningTcpPorts,
  deriveLocalUrl,
  describeServer,
  reconcilePortObservations
};
