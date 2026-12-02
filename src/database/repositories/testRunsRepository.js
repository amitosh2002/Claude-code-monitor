'use strict';

const RUN_COLUMNS = `
  t.id, t.framework, t.project_id AS projectId, p.name AS projectName, p.path AS projectPath,
  t.cwd, t.command, t.status, t.passed_count AS passedCount,
  t.failed_count AS failedCount, t.skipped_count AS skippedCount, t.flaky_count AS flakyCount,
  t.total_count AS totalCount, t.counts_reliable AS countsReliable,
  t.suites_total AS suitesTotal, t.suites_done AS suitesDone,
  t.current_test AS currentTest, t.is_watch AS isWatch, t.live_file AS liveFile,
  t.progress_source AS progressSource,
  t.duration_ms AS durationMs, t.report_path AS reportPath,
  t.source, t.pid, t.started_at AS startedAt, t.finished_at AS finishedAt
`;

function mapRow(row) {
  return {
    ...row,
    countsReliable: Boolean(row.countsReliable),
    isWatch: Boolean(row.isWatch)
  };
}

function createTestRunsRepository(db) {
  const upsertStmt = db.prepare(`
    INSERT INTO test_runs (
      id, framework, project_id, cwd, command, status,
      passed_count, failed_count, skipped_count, flaky_count, total_count,
      counts_reliable, suites_total, suites_done, current_test, is_watch, live_file, progress_source,
      duration_ms, report_path, source, pid, started_at, finished_at
    ) VALUES (
      @id, @framework, @projectId, @cwd, @command, @status,
      @passedCount, @failedCount, @skippedCount, @flakyCount, @totalCount,
      @countsReliable, @suitesTotal, @suitesDone, @currentTest, @isWatch, @liveFile, @progressSource,
      @durationMs, @reportPath, @source, @pid, @startedAt, @finishedAt
    )
    ON CONFLICT(id) DO UPDATE SET
      project_id = COALESCE(excluded.project_id, test_runs.project_id),
      cwd = COALESCE(excluded.cwd, test_runs.cwd),
      command = COALESCE(excluded.command, test_runs.command),
      status = excluded.status,
      passed_count = COALESCE(excluded.passed_count, test_runs.passed_count),
      failed_count = COALESCE(excluded.failed_count, test_runs.failed_count),
      skipped_count = COALESCE(excluded.skipped_count, test_runs.skipped_count),
      flaky_count = COALESCE(excluded.flaky_count, test_runs.flaky_count),
      total_count = COALESCE(excluded.total_count, test_runs.total_count),
      counts_reliable = MAX(test_runs.counts_reliable, excluded.counts_reliable),
      suites_total = COALESCE(excluded.suites_total, test_runs.suites_total),
      suites_done = COALESCE(excluded.suites_done, test_runs.suites_done),
      current_test = excluded.current_test,
      is_watch = excluded.is_watch,
      live_file = COALESCE(excluded.live_file, test_runs.live_file),
      progress_source = COALESCE(excluded.progress_source, test_runs.progress_source),
      duration_ms = COALESCE(excluded.duration_ms, test_runs.duration_ms),
      report_path = COALESCE(excluded.report_path, test_runs.report_path),
      source = excluded.source,
      finished_at = excluded.finished_at
  `);

  const listRecentStmt = db.prepare(`
    SELECT ${RUN_COLUMNS}
    FROM test_runs t
    LEFT JOIN projects p ON p.id = t.project_id
    ORDER BY CASE WHEN t.status = 'running' THEN 0 ELSE 1 END, COALESCE(t.finished_at, t.started_at) DESC
    LIMIT ?
  `);

  const listRunningStmt = db.prepare(`
    SELECT ${RUN_COLUMNS}
    FROM test_runs t
    LEFT JOIN projects p ON p.id = t.project_id
    WHERE t.status = 'running'
  `);

  const getByIdStmt = db.prepare(`
    SELECT ${RUN_COLUMNS}
    FROM test_runs t
    LEFT JOIN projects p ON p.id = t.project_id
    WHERE t.id = ?
  `);

  const deleteFinishedStmt = db.prepare("DELETE FROM test_runs WHERE status != 'running'");
  const deleteStmt = db.prepare('DELETE FROM test_runs WHERE id = ?');

  function upsert(run) {
    upsertStmt.run({
      id: run.id,
      framework: run.framework || 'unknown',
      projectId: run.projectId ?? null,
      cwd: run.cwd ?? null,
      command: run.command ?? null,
      status: run.status || 'unknown',
      passedCount: run.passedCount ?? null,
      failedCount: run.failedCount ?? null,
      skippedCount: run.skippedCount ?? null,
      flakyCount: run.flakyCount ?? null,
      totalCount: run.totalCount ?? null,
      countsReliable: run.countsReliable ? 1 : 0,
      suitesTotal: run.suitesTotal ?? null,
      suitesDone: run.suitesDone ?? null,
      currentTest: run.currentTest ?? null,
      isWatch: run.isWatch ? 1 : 0,
      liveFile: run.liveFile ?? null,
      progressSource: run.progressSource ?? null,
      durationMs: run.durationMs ?? null,
      reportPath: run.reportPath ?? null,
      source: run.source || 'process',
      pid: run.pid ?? null,
      startedAt: run.startedAt || Date.now(),
      finishedAt: run.finishedAt ?? null
    });
  }

  function listRecent(limit = 40) {
    return listRecentStmt.all(limit).map(mapRow);
  }

  function listRunning() {
    return listRunningStmt.all().map(mapRow);
  }

  function getById(id) {
    const row = getByIdStmt.get(id);
    return row ? mapRow(row) : null;
  }

  function clearFinished() {
    deleteFinishedStmt.run();
  }

  function remove(id) {
    deleteStmt.run(id);
  }

  return { upsert, listRecent, listRunning, getById, clearFinished, remove };
}

module.exports = { createTestRunsRepository };
