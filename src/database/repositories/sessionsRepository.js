'use strict';

const SESSION_COLUMNS = `
  s.id, s.pid, s.project_id AS projectId, p.name AS projectName, p.path AS projectPath,
  s.name, s.entrypoint, s.cwd, s.environment, s.status, s.status_source AS statusSource,
  s.status_updated_at AS statusUpdatedAt, s.confidence, s.current_tool AS currentTool,
  s.active_subagents AS activeSubagents, s.started_at AS startedAt,
  s.last_activity_at AS lastActivityAt, s.ended_at AS endedAt
`;

function createSessionsRepository(db) {
  const upsertStmt = db.prepare(`
    INSERT INTO claude_sessions (
      id, pid, project_id, name, entrypoint, cwd, environment, status, status_source, status_updated_at,
      confidence, current_tool, active_subagents, started_at, last_activity_at, ended_at
    ) VALUES (
      @id, @pid, @projectId, @name, @entrypoint, @cwd, @environment, @status, @statusSource, @statusUpdatedAt,
      @confidence, @currentTool, @activeSubagents, @startedAt, @lastActivityAt, @endedAt
    )
    ON CONFLICT(id) DO UPDATE SET
      pid = COALESCE(excluded.pid, claude_sessions.pid),
      project_id = COALESCE(excluded.project_id, claude_sessions.project_id),
      name = COALESCE(excluded.name, claude_sessions.name),
      entrypoint = COALESCE(excluded.entrypoint, claude_sessions.entrypoint),
      cwd = COALESCE(excluded.cwd, claude_sessions.cwd),
      environment = CASE WHEN excluded.environment != 'Unknown' THEN excluded.environment ELSE claude_sessions.environment END,
      status = excluded.status,
      status_source = excluded.status_source,
      status_updated_at = COALESCE(excluded.status_updated_at, claude_sessions.status_updated_at),
      confidence = excluded.confidence,
      current_tool = excluded.current_tool,
      active_subagents = excluded.active_subagents,
      started_at = excluded.started_at,
      last_activity_at = MAX(claude_sessions.last_activity_at, excluded.last_activity_at),
      ended_at = excluded.ended_at
  `);

  const insertEventStmt = db.prepare(`
    INSERT OR IGNORE INTO session_events (id, session_id, event_type, source, summary, timestamp)
    VALUES (@id, @sessionId, @eventType, @source, @summary, @timestamp)
  `);

  const listRecentStmt = db.prepare(`
    SELECT ${SESSION_COLUMNS}
    FROM claude_sessions s
    LEFT JOIN projects p ON p.id = s.project_id
    ORDER BY CASE WHEN s.status IN ('Ended', 'Completed') THEN 1 ELSE 0 END, s.last_activity_at DESC
    LIMIT ?
  `);

  const listOpenStmt = db.prepare(`
    SELECT ${SESSION_COLUMNS}
    FROM claude_sessions s
    LEFT JOIN projects p ON p.id = s.project_id
    WHERE s.status NOT IN ('Ended', 'Completed')
  `);

  const getByIdStmt = db.prepare(`
    SELECT ${SESSION_COLUMNS}
    FROM claude_sessions s
    LEFT JOIN projects p ON p.id = s.project_id
    WHERE s.id = ?
  `);

  const deleteEventsStmt = db.prepare('DELETE FROM session_events WHERE session_id = ?');
  const deleteStmt = db.prepare('DELETE FROM claude_sessions WHERE id = ?');

  const listEventsStmt = db.prepare(`
    SELECT id, session_id AS sessionId, event_type AS eventType, source, summary, timestamp
    FROM session_events
    WHERE session_id = ?
    ORDER BY timestamp DESC
    LIMIT ?
  `);

  function upsert(session) {
    const now = Date.now();
    upsertStmt.run({
      id: session.id,
      pid: session.pid ?? null,
      projectId: session.projectId ?? null,
      name: session.name ?? null,
      entrypoint: session.entrypoint ?? null,
      cwd: session.cwd ?? null,
      environment: session.environment || 'Unknown',
      status: session.status || 'Unknown',
      statusSource: session.statusSource || 'unknown',
      statusUpdatedAt: session.statusUpdatedAt ?? null,
      confidence: session.confidence || 'low',
      currentTool: session.currentTool ?? null,
      activeSubagents: Number(session.activeSubagents || 0),
      startedAt: session.startedAt || now,
      lastActivityAt: session.lastActivityAt || now,
      endedAt: session.endedAt ?? null
    });
    return getByIdStmt.get(session.id);
  }

  function addEvent(event) {
    insertEventStmt.run({
      id: event.id,
      sessionId: event.sessionId,
      eventType: event.eventType,
      source: event.source || 'unknown',
      summary: event.summary || null,
      timestamp: event.timestamp || Date.now()
    });
  }

  function getById(id) {
    return getByIdStmt.get(id) || null;
  }

  function listRecent(limit = 50) {
    return listRecentStmt.all(limit);
  }

  function listOpen() {
    return listOpenStmt.all();
  }

  function remove(id) {
    deleteEventsStmt.run(id);
    deleteStmt.run(id);
  }

  function listEvents(sessionId, limit = 25) {
    return listEventsStmt.all(sessionId, limit);
  }

  return { upsert, addEvent, getById, listRecent, listOpen, remove, listEvents };
}

module.exports = { createSessionsRepository };
