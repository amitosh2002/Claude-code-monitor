'use strict';

const PROJECT_COLUMNS =
  'id, name, path, is_git_repo AS isGitRepo, git_branch AS gitBranch, source, excluded, last_seen_at AS lastSeenAt, created_at AS createdAt';

function mapRow(row) {
  if (!row) return null;
  return {
    ...row,
    isGitRepo: Boolean(row.isGitRepo),
    excluded: Boolean(row.excluded)
  };
}

function createProjectsRepository(db) {
  const upsertStmt = db.prepare(`
    INSERT INTO projects (id, name, path, is_git_repo, git_branch, source, excluded, last_seen_at, created_at)
    VALUES (@id, @name, @path, @isGitRepo, @gitBranch, @source, @excluded, @lastSeenAt, @createdAt)
    ON CONFLICT(path) DO UPDATE SET
      name = excluded.name,
      is_git_repo = excluded.is_git_repo,
      git_branch = COALESCE(excluded.git_branch, projects.git_branch),
      source = CASE
        WHEN projects.source IN ('monitored', 'discovered') AND excluded.source = 'session' THEN projects.source
        ELSE excluded.source
      END,
      last_seen_at = excluded.last_seen_at
  `);

  const listStmt = db.prepare(`SELECT ${PROJECT_COLUMNS} FROM projects WHERE excluded = 0 ORDER BY name COLLATE NOCASE ASC`);
  const findByPathStmt = db.prepare(`SELECT ${PROJECT_COLUMNS} FROM projects WHERE path = ? COLLATE NOCASE`);
  const deleteStmt = db.prepare('DELETE FROM projects WHERE id = ?');

  function upsert(project) {
    const now = Date.now();
    upsertStmt.run({
      id: project.id,
      name: project.name,
      path: project.path,
      isGitRepo: project.isGitRepo ? 1 : 0,
      gitBranch: project.gitBranch || null,
      source: project.source || 'discovered',
      excluded: project.excluded ? 1 : 0,
      lastSeenAt: project.lastSeenAt || now,
      createdAt: project.createdAt || now
    });
    return mapRow(findByPathStmt.get(project.path));
  }

  function listActive() {
    return listStmt.all().map(mapRow);
  }

  function findByPath(normalizedPath) {
    return mapRow(findByPathStmt.get(normalizedPath));
  }

  function remove(id) {
    deleteStmt.run(id);
  }

  return { upsert, listActive, findByPath, remove };
}

module.exports = { createProjectsRepository };
