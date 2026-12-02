'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { SESSION_STATES } = require('../../shared/constants');
const {
  inferEnvironmentFromAncestry,
  environmentFromEntrypoint,
  isClaudeCodeProcess
} = require('../windows/processScanner');

const FILETIME_EPOCH_OFFSET_MS = 11644473600000;
const IDE_LABELS = new Set(['VS Code', 'VS Code Insiders', 'Cursor', 'Windsurf', 'Antigravity', 'VSCodium', 'IntelliJ IDEA', 'WebStorm', 'PyCharm', 'Rider', 'Zed', 'Visual Studio', 'Claude Desktop']);
const OPEN_STATES_EXCLUDED = new Set([SESSION_STATES.ENDED, SESSION_STATES.COMPLETED]);

function getDefaultClaudeDir() {
  return path.join(os.homedir(), '.claude');
}

/**
 * Defensively parse the tail of a Claude JSONL transcript for metadata only.
 * Never returns prompt text or message bodies.
 */
function parseTranscriptMetadata(filePath, maxBytes = 32768) {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size === 0) return null;

    const readSize = Math.min(stat.size, maxBytes);
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(readSize);
    try {
      fs.readSync(fd, buf, 0, readSize, stat.size - readSize);
    } finally {
      fs.closeSync(fd);
    }

    const lines = buf.toString('utf8').split(/\r?\n/).filter(Boolean);
    let sessionId = null;
    let cwd = null;
    let lastTimestamp = stat.mtimeMs;
    let lastType = null;

    for (const line of lines) {
      if (!line.startsWith('{')) continue;
      try {
        const obj = JSON.parse(line);
        if (typeof obj.sessionId === 'string') sessionId = obj.sessionId;
        if (typeof obj.cwd === 'string') cwd = obj.cwd;
        if (typeof obj.type === 'string') lastType = obj.type;
        if (obj.timestamp) {
          const ts = Date.parse(obj.timestamp);
          if (!Number.isNaN(ts)) lastTimestamp = ts;
        }
      } catch {
        // Ignore partial/malformed JSONL line
      }
    }

    if (!sessionId) sessionId = path.basename(filePath, '.jsonl');
    return { sessionId, cwd, lastTimestamp, lastType, mtimeMs: stat.mtimeMs };
  } catch {
    return null;
  }
}

function procStartToMs(procStart) {
  if (procStart == null) return null;
  try {
    const ticks = BigInt(String(procStart));
    return Number(ticks / 10000n) - FILETIME_EPOCH_OFFSET_MS;
  } catch {
    return null;
  }
}

/**
 * Read ~/.claude/sessions/<pid>.json files written by Claude Code for every
 * running session (pid, sessionId, cwd, name, entrypoint, busy/idle status).
 */
function readClaudeSessionFiles(claudeDir = getDefaultClaudeDir()) {
  const sessionsDir = path.join(claudeDir, 'sessions');
  let entries = [];
  try {
    entries = fs.readdirSync(sessionsDir);
  } catch {
    return [];
  }

  const results = [];
  for (const name of entries) {
    if (!name.endsWith('.json')) continue;
    const fullPath = path.join(sessionsDir, name);
    try {
      const stat = fs.statSync(fullPath);
      const data = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
      if (!data || typeof data !== 'object') continue;
      results.push({
        pid: Number(data.pid) || Number(path.basename(name, '.json')) || null,
        sessionId: data.sessionId || data.id || null,
        cwd: data.cwd || data.workspace || null,
        name: typeof data.name === 'string' ? data.name : null,
        entrypoint: typeof data.entrypoint === 'string' ? data.entrypoint : null,
        kind: typeof data.kind === 'string' ? data.kind : null,
        version: typeof data.version === 'string' ? data.version : null,
        fileStatus: typeof data.status === 'string' ? data.status : null,
        procStartMs: procStartToMs(data.procStart),
        startedAt: data.startedAt ? Number(data.startedAt) : stat.birthtimeMs || stat.mtimeMs,
        updatedAt: Number(data.updatedAt) || stat.mtimeMs,
        statusUpdatedAt: Number(data.statusUpdatedAt) || Number(data.updatedAt) || stat.mtimeMs,
        mtimeMs: stat.mtimeMs
      });
    } catch {
      // Ignore unreadable or partially written session files
    }
  }
  return results;
}

function mapFileStatus(fileStatus) {
  const s = String(fileStatus || '').toLowerCase();
  if (!s) return SESSION_STATES.UNKNOWN;
  if (s.includes('permission')) return SESSION_STATES.WAITING_FOR_PERMISSION;
  if (s === 'busy' || s === 'working' || s === 'running' || s === 'thinking') return SESSION_STATES.WORKING;
  if (s === 'idle' || s.includes('waiting') || s === 'ready') return SESSION_STATES.WAITING_FOR_INPUT;
  if (s === 'starting') return SESSION_STATES.STARTING;
  return SESSION_STATES.UNKNOWN;
}

/** Claude stores transcripts under ~/.claude/projects/<cwd with non-alphanumerics replaced by '-'>. */
function transcriptPathFor(claudeDir, cwd, sessionId) {
  if (!cwd || !sessionId) return null;
  const folder = String(cwd).replace(/[^a-zA-Z0-9]/g, '-');
  return path.join(claudeDir, 'projects', folder, `${sessionId}.jsonl`);
}

function transcriptMtime(claudeDir, cwd, sessionId) {
  const p = transcriptPathFor(claudeDir, cwd, sessionId);
  if (!p) return null;
  try {
    return fs.statSync(p).mtimeMs;
  } catch {
    return null;
  }
}

function isSameProcess(proc, procStartMs) {
  if (!proc) return false;
  if (!procStartMs || !proc.creationDate) return true;
  return Math.abs(proc.creationDate - procStartMs) < 5000;
}

function pickEnvironment(pid, processMap, entrypoint) {
  const fromAncestry = pid ? inferEnvironmentFromAncestry(pid, processMap) : 'Unknown';
  if (IDE_LABELS.has(fromAncestry)) return fromAncestry;
  return environmentFromEntrypoint(entrypoint) || fromAncestry;
}

/**
 * Reconcile Claude session files, Claude processes and DB sessions.
 * Returns { upserts, deleteIds }.
 */
function reconcileClaudeSessions({
  processes,
  existingSessions = [],
  claudeDir = getDefaultClaudeDir(),
  resolveProjectId,
  now = Date.now()
}) {
  const processMap = new Map(processes.map((p) => [p.pid, p]));
  const sessionFiles = readClaudeSessionFiles(claudeDir);
  const byId = new Map(existingSessions.map((s) => [s.id, { ...s }]));
  const touched = new Set();
  const deleteIds = new Set();
  const coveredPids = new Set();
  const aliveIds = new Set();
  const resolve = (cwd) => (resolveProjectId ? resolveProjectId(cwd) : null);

  // 1. Session files: authoritative for live sessions
  for (const sf of sessionFiles) {
    if (!sf.sessionId || !sf.pid) continue;
    const proc = processMap.get(sf.pid);
    const alive = isSameProcess(proc, sf.procStartMs);
    const existing = byId.get(sf.sessionId);

    if (!alive) {
      if (existing && !OPEN_STATES_EXCLUDED.has(existing.status)) {
        byId.set(sf.sessionId, {
          ...existing,
          status: SESSION_STATES.ENDED,
          currentTool: null,
          endedAt: existing.endedAt || now
        });
        touched.add(sf.sessionId);
      }
      continue;
    }

    coveredPids.add(sf.pid);
    aliveIds.add(sf.sessionId);
    if (byId.has(`pid-${sf.pid}`)) deleteIds.add(`pid-${sf.pid}`);

    const fileStatus = mapFileStatus(sf.fileStatus);
    const hookIsNewer =
      existing &&
      existing.statusSource === 'hook' &&
      (existing.statusUpdatedAt || 0) >= (sf.statusUpdatedAt || 0) &&
      !OPEN_STATES_EXCLUDED.has(existing.status);
    // Hook sub-states (Running command / permission) refine the file's "busy".
    const status = hookIsNewer ? existing.status : fileStatus;
    const cwd = sf.cwd || existing?.cwd || null;
    const lastTranscript = transcriptMtime(claudeDir, cwd, sf.sessionId);

    byId.set(sf.sessionId, {
      ...(existing || {}),
      id: sf.sessionId,
      pid: sf.pid,
      name: sf.name || existing?.name || null,
      entrypoint: sf.entrypoint || existing?.entrypoint || null,
      cwd,
      projectId: resolve(cwd) || existing?.projectId || null,
      environment: pickEnvironment(sf.pid, processMap, sf.entrypoint),
      status,
      statusSource: hookIsNewer ? 'hook' : 'session-file',
      statusUpdatedAt: hookIsNewer ? existing.statusUpdatedAt : sf.statusUpdatedAt,
      confidence: 'high',
      currentTool: hookIsNewer ? existing.currentTool || null : null,
      startedAt: sf.startedAt || existing?.startedAt || now,
      lastActivityAt: Math.max(existing?.lastActivityAt || 0, sf.updatedAt || 0, lastTranscript || 0),
      endedAt: null
    });
    touched.add(sf.sessionId);
  }

  // 2. Claude processes without a session file (older Claude Code versions)
  const claudeProcs = processes.filter(isClaudeCodeProcess);
  const claudePidSet = new Set(claudeProcs.map((p) => p.pid));
  for (const proc of claudeProcs) {
    if (coveredPids.has(proc.pid)) continue;
    // Skip helper processes spawned by another Claude process.
    const parent = processMap.get(proc.parentPid);
    if (parent && claudePidSet.has(parent.pid)) continue;
    const matched = Array.from(byId.values()).find(
      (s) => s.pid === proc.pid && !OPEN_STATES_EXCLUDED.has(s.status) && s.id !== `pid-${proc.pid}`
    );
    if (matched) continue;
    const id = `pid-${proc.pid}`;
    const existing = byId.get(id);
    byId.set(id, {
      ...(existing || {}),
      id,
      pid: proc.pid,
      cwd: existing?.cwd || null,
      projectId: existing?.projectId || null,
      environment: pickEnvironment(proc.pid, processMap, null),
      status: existing && existing.statusSource === 'hook' ? existing.status : SESSION_STATES.UNKNOWN,
      statusSource: existing?.statusSource === 'hook' ? 'hook' : 'process',
      confidence: 'low',
      startedAt: existing?.startedAt || proc.creationDate || now,
      lastActivityAt: existing?.lastActivityAt || proc.creationDate || now,
      endedAt: null
    });
    touched.add(id);
    aliveIds.add(id);
  }

  // 3. Sweep: open sessions whose process is gone (or hook-only sessions gone quiet)
  for (const [id, session] of byId.entries()) {
    if (OPEN_STATES_EXCLUDED.has(session.status) || deleteIds.has(id) || aliveIds.has(id)) continue;
    let ended = false;
    if (session.pid) {
      const proc = processMap.get(session.pid);
      ended = !proc || (session.startedAt && proc.creationDate && proc.creationDate > session.startedAt + 60000);
      // A process-only session that is no longer a Claude process (PID reuse)
      if (!ended && id.startsWith('pid-') && !claudePidSet.has(session.pid)) ended = true;
    } else {
      ended = now - (session.lastActivityAt || 0) > 30 * 60 * 1000;
    }
    if (ended) {
      byId.set(id, { ...session, status: SESSION_STATES.ENDED, currentTool: null, endedAt: session.endedAt || now });
      touched.add(id);
    }
  }

  return {
    upserts: Array.from(touched)
      .filter((id) => !deleteIds.has(id))
      .map((id) => byId.get(id)),
    deleteIds: Array.from(deleteIds)
  };
}

module.exports = {
  parseTranscriptMetadata,
  readClaudeSessionFiles,
  mapFileStatus,
  procStartToMs,
  transcriptPathFor,
  reconcileClaudeSessions
};
