-- Claude session metadata from ~/.claude/sessions/<pid>.json
ALTER TABLE claude_sessions ADD COLUMN name TEXT;
ALTER TABLE claude_sessions ADD COLUMN entrypoint TEXT;
ALTER TABLE claude_sessions ADD COLUMN status_updated_at INTEGER;

-- Live test progress
ALTER TABLE test_runs ADD COLUMN flaky_count INTEGER;
ALTER TABLE test_runs ADD COLUMN current_test TEXT;
ALTER TABLE test_runs ADD COLUMN is_watch INTEGER NOT NULL DEFAULT 0;
ALTER TABLE test_runs ADD COLUMN live_file TEXT;
ALTER TABLE test_runs ADD COLUMN progress_source TEXT;
ALTER TABLE test_runs ADD COLUMN suites_total INTEGER;
ALTER TABLE test_runs ADD COLUMN suites_done INTEGER;

CREATE INDEX IF NOT EXISTS idx_test_runs_status ON test_runs(status);

-- Friendlier port data
ALTER TABLE port_observations ADD COLUMN server_label TEXT;
ALTER TABLE port_observations ADD COLUMN conflict_pids TEXT;

-- Purge records produced by the old, over-eager detectors:
-- every process whose command line merely mentioned a runner became a "running" test,
-- Claude helper processes became sessions, and system ports were stored.
DELETE FROM test_runs WHERE source = 'process';
DELETE FROM session_events WHERE session_id IN (SELECT id FROM claude_sessions WHERE id LIKE 'pid-%' OR status_source IN ('transcript', 'process'));
DELETE FROM claude_sessions WHERE id LIKE 'pid-%' OR status_source IN ('transcript', 'process');
DELETE FROM port_observations;
