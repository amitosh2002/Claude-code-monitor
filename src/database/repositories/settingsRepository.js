'use strict';

const { DEFAULT_SETTINGS } = require('../../shared/constants');

function createSettingsRepository(db) {
  const getStmt = db.prepare('SELECT value_json FROM settings WHERE key = ?');
  const getAllStmt = db.prepare('SELECT key, value_json FROM settings');
  const upsertStmt = db.prepare(`
    INSERT INTO settings (key, value_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value_json = excluded.value_json,
      updated_at = excluded.updated_at
  `);

  function getAll() {
    const rows = getAllStmt.all();
    const result = { ...DEFAULT_SETTINGS, bounds: { ...DEFAULT_SETTINGS.bounds } };
    for (const row of rows) {
      try {
        result[row.key] = JSON.parse(row.value_json);
      } catch {
        // Ignore malformed setting entry and keep default
      }
    }
    return result;
  }

  function get(key) {
    const row = getStmt.get(key);
    if (!row) return DEFAULT_SETTINGS[key];
    try {
      return JSON.parse(row.value_json);
    } catch {
      return DEFAULT_SETTINGS[key];
    }
  }

  function set(key, value) {
    upsertStmt.run(key, JSON.stringify(value), Date.now());
    return get(key);
  }

  function updateMany(partial) {
    const now = Date.now();
    const apply = db.transaction((entries) => {
      for (const [key, value] of entries) {
        if (value !== undefined) {
          upsertStmt.run(key, JSON.stringify(value), now);
        }
      }
    });
    apply(Object.entries(partial || {}));
    return getAll();
  }

  return { getAll, get, set, updateMany };
}

module.exports = { createSettingsRepository };
