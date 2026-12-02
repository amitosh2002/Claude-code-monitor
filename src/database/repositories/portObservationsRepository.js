'use strict';

function createPortObservationsRepository(db) {
  const upsertStmt = db.prepare(`
    INSERT INTO port_observations (
      id, port, protocol, local_address, pid, process_name, server_label, command_line,
      project_id, url, is_listening, health_status, http_status_code,
      conflict_detected, conflict_pids, first_seen_at, last_seen_at, process_started_at
    ) VALUES (
      @id, @port, @protocol, @localAddress, @pid, @processName, @serverLabel, @commandLine,
      @projectId, @url, @isListening, @healthStatus, @httpStatusCode,
      @conflictDetected, @conflictPids, @firstSeenAt, @lastSeenAt, @processStartedAt
    )
    ON CONFLICT(id) DO UPDATE SET
      pid = excluded.pid,
      local_address = excluded.local_address,
      process_name = excluded.process_name,
      server_label = excluded.server_label,
      command_line = excluded.command_line,
      project_id = COALESCE(excluded.project_id, port_observations.project_id),
      url = excluded.url,
      is_listening = excluded.is_listening,
      health_status = excluded.health_status,
      http_status_code = excluded.http_status_code,
      conflict_detected = excluded.conflict_detected,
      conflict_pids = excluded.conflict_pids,
      last_seen_at = excluded.last_seen_at,
      process_started_at = COALESCE(excluded.process_started_at, port_observations.process_started_at)
  `);

  const markAllStoppedStmt = db.prepare('UPDATE port_observations SET is_listening = 0 WHERE is_listening = 1');

  const listListeningStmt = db.prepare(`
    SELECT
      o.id, o.port, o.protocol, o.local_address AS localAddress, o.pid,
      o.process_name AS processName, o.server_label AS serverLabel, o.command_line AS commandLine,
      o.project_id AS projectId, p.name AS projectName, p.path AS projectPath,
      o.url, o.is_listening AS isListening, o.health_status AS healthStatus,
      o.http_status_code AS httpStatusCode, o.conflict_detected AS conflictDetected,
      o.conflict_pids AS conflictPids,
      o.first_seen_at AS firstSeenAt, o.last_seen_at AS lastSeenAt,
      o.process_started_at AS processStartedAt
    FROM port_observations o
    LEFT JOIN projects p ON p.id = o.project_id
    WHERE o.is_listening = 1
    ORDER BY o.port ASC
  `);

  function syncActivePorts(observations) {
    const now = Date.now();
    const apply = db.transaction((items) => {
      markAllStoppedStmt.run();
      for (const item of items) {
        upsertStmt.run({
          id: item.id,
          port: item.port,
          protocol: item.protocol || 'TCP',
          localAddress: item.localAddress || '127.0.0.1',
          pid: item.pid ?? null,
          processName: item.processName ?? null,
          serverLabel: item.serverLabel ?? null,
          commandLine: item.commandLine ?? null,
          projectId: item.projectId ?? null,
          url: item.url ?? null,
          isListening: 1,
          healthStatus: item.healthStatus || 'unverified',
          httpStatusCode: item.httpStatusCode ?? null,
          conflictDetected: item.conflictDetected ? 1 : 0,
          conflictPids: Array.isArray(item.conflictPids) ? JSON.stringify(item.conflictPids) : null,
          firstSeenAt: item.firstSeenAt || now,
          lastSeenAt: now,
          processStartedAt: item.processStartedAt ?? null
        });
      }
    });
    apply(observations || []);
  }

  function parsePids(raw) {
    if (!raw) return null;
    try {
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : null;
    } catch {
      return null;
    }
  }

  function listListening() {
    return listListeningStmt.all().map((row) => ({
      ...row,
      isListening: Boolean(row.isListening),
      conflictDetected: Boolean(row.conflictDetected),
      conflictPids: parsePids(row.conflictPids)
    }));
  }

  return { syncActivePorts, listListening };
}

module.exports = { createPortObservationsRepository };
