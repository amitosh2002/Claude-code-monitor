CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  path TEXT NOT NULL UNIQUE,
  is_git_repo INTEGER NOT NULL DEFAULT 0,
  git_branch TEXT,
  source TEXT NOT NULL DEFAULT 'discovered',
  excluded INTEGER NOT NULL DEFAULT 0,
  last_seen_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_projects_path ON projects(path);

CREATE TABLE IF NOT EXISTS claude_sessions (
  id TEXT PRIMARY KEY,
  pid INTEGER,
  project_id TEXT,
  cwd TEXT,
  environment TEXT NOT NULL DEFAULT 'Unknown',
  status TEXT NOT NULL DEFAULT 'Unknown',
  status_source TEXT NOT NULL DEFAULT 'unknown',
  confidence TEXT NOT NULL DEFAULT 'low',
  current_tool TEXT,
  active_subagents INTEGER NOT NULL DEFAULT 0,
  started_at INTEGER NOT NULL,
  last_activity_at INTEGER NOT NULL,
  ended_at INTEGER,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_status ON claude_sessions(status);
CREATE INDEX IF NOT EXISTS idx_sessions_last_activity ON claude_sessions(last_activity_at DESC);

CREATE TABLE IF NOT EXISTS session_events (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  source TEXT NOT NULL,
  summary TEXT,
  timestamp INTEGER NOT NULL,
  FOREIGN KEY (session_id) REFERENCES claude_sessions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_session_events_session_ts ON session_events(session_id, timestamp DESC);

CREATE TABLE IF NOT EXISTS test_runs (
  id TEXT PRIMARY KEY,
  framework TEXT NOT NULL,
  project_id TEXT,
  cwd TEXT,
  command TEXT,
  status TEXT NOT NULL DEFAULT 'unknown',
  passed_count INTEGER,
  failed_count INTEGER,
  skipped_count INTEGER,
  total_count INTEGER,
  counts_reliable INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER,
  report_path TEXT,
  source TEXT NOT NULL DEFAULT 'process',
  pid INTEGER,
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_test_runs_started ON test_runs(started_at DESC);
CREATE INDEX IF NOT EXISTS idx_test_runs_project ON test_runs(project_id);

CREATE TABLE IF NOT EXISTS port_observations (
  id TEXT PRIMARY KEY,
  port INTEGER NOT NULL,
  protocol TEXT NOT NULL DEFAULT 'TCP',
  local_address TEXT NOT NULL,
  pid INTEGER,
  process_name TEXT,
  command_line TEXT,
  project_id TEXT,
  url TEXT,
  is_listening INTEGER NOT NULL DEFAULT 1,
  health_status TEXT NOT NULL DEFAULT 'unverified',
  http_status_code INTEGER,
  conflict_detected INTEGER NOT NULL DEFAULT 0,
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  process_started_at INTEGER,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_ports_listening ON port_observations(is_listening, port);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
