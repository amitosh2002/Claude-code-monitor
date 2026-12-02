'use strict';

const fs = require('fs');
const path = require('path');

const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

function wrapParamsForSqlJs(args) {
  if (args.length === 0) return undefined;
  if (args.length === 1 && args[0] && typeof args[0] === 'object' && !Array.isArray(args[0])) {
    const prefixed = {};
    for (const [k, v] of Object.entries(args[0])) {
      const key = k.startsWith('@') || k.startsWith(':') || k.startsWith('$') ? k : `@${k}`;
      prefixed[key] = v === undefined ? null : v;
    }
    return prefixed;
  }
  return args.map((v) => (v === undefined ? null : v));
}

function createSqlJsWrapper(rawDb, dbPath) {
  let inTx = false;
  let saveTimer = null;

  function persistToDisk() {
    if (dbPath === ':memory:') return;
    try {
      const data = rawDb.export();
      // Atomic replace so a crash mid-write never leaves a truncated database.
      const tmp = `${dbPath}.tmp`;
      fs.writeFileSync(tmp, Buffer.from(data));
      fs.renameSync(tmp, dbPath);
    } catch {
      // Ignore transient write errors
    }
  }

  function scheduleSave() {
    if (dbPath === ':memory:' || inTx) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(persistToDisk, 150);
  }

  const wrapper = {
    exec(sql) {
      rawDb.exec(sql);
      scheduleSave();
    },
    isSqlJs: true,
    pragma(statement) {
      try {
        rawDb.exec(`PRAGMA ${statement}`);
      } catch {
        // Ignore unsupported pragmas in WASM SQLite
      }
    },
    prepare(sql) {
      return {
        run(...args) {
          const stmt = rawDb.prepare(sql);
          try {
            const bound = wrapParamsForSqlJs(args);
            if (bound !== undefined) stmt.bind(bound);
            stmt.step();
          } finally {
            stmt.free();
          }
          scheduleSave();
        },
        get(...args) {
          const stmt = rawDb.prepare(sql);
          try {
            const bound = wrapParamsForSqlJs(args);
            if (bound !== undefined) stmt.bind(bound);
            return stmt.step() ? stmt.getAsObject() : undefined;
          } finally {
            stmt.free();
          }
        },
        all(...args) {
          const stmt = rawDb.prepare(sql);
          const rows = [];
          try {
            const bound = wrapParamsForSqlJs(args);
            if (bound !== undefined) stmt.bind(bound);
            while (stmt.step()) {
              rows.push(stmt.getAsObject());
            }
          } finally {
            stmt.free();
          }
          return rows;
        }
      };
    },
    transaction(fn) {
      return (...args) => {
        inTx = true;
        rawDb.exec('BEGIN');
        try {
          const result = fn(...args);
          rawDb.exec('COMMIT');
          inTx = false;
          persistToDisk();
          return result;
        } catch (err) {
          inTx = false;
          try {
            rawDb.exec('ROLLBACK');
          } catch {
            // Ignore rollback error
          }
          throw err;
        }
      };
    },
    close() {
      clearTimeout(saveTimer);
      persistToDisk();
      rawDb.close();
    }
  };

  return wrapper;
}

/**
 * Initialize SQLite database using Node's built-in node:sqlite when available,
 * or pure-WASM sql.js as a zero-native-addon fallback (e.g. Electron 34).
 * @param {string} dbPath - Absolute path to the SQLite file (or ':memory:')
 */
async function initializeDatabase(dbPath) {
  if (dbPath !== ':memory:') {
    const dir = path.dirname(dbPath);
    fs.mkdirSync(dir, { recursive: true });
  }

  let db;
  try {
    const { DatabaseSync } = require('node:sqlite');
    db = new DatabaseSync(dbPath);
    db.pragma = (statement) => db.exec(`PRAGMA ${statement}`);
    db.transaction = (fn) => (...args) => {
      db.exec('BEGIN');
      try {
        const result = fn(...args);
        db.exec('COMMIT');
        return result;
      } catch (err) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // Ignore rollback error
        }
        throw err;
      }
    };
  } catch {
    const initSqlJs = require('sql.js');
    const SQL = await initSqlJs();
    const fileBuf = dbPath !== ':memory:' && fs.existsSync(dbPath)
      ? fs.readFileSync(dbPath)
      : null;
    let rawDb;
    try {
      rawDb = fileBuf ? new SQL.Database(fileBuf) : new SQL.Database();
      rawDb.exec('SELECT count(*) FROM sqlite_master');
    } catch {
      // Unreadable file: keep a copy for diagnostics and start fresh (it only holds monitor cache data).
      try {
        if (fileBuf) fs.copyFileSync(dbPath, `${dbPath}.corrupt-${Date.now()}`);
      } catch {
        // ignore
      }
      rawDb = new SQL.Database();
    }
    // sql.js keeps the database in memory and never uses -wal/-shm files. Stale ones left by a
    // native SQLite build make the file look "malformed" to other SQLite readers.
    if (dbPath !== ':memory:') {
      for (const suffix of ['-wal', '-shm']) {
        try {
          fs.unlinkSync(`${dbPath}${suffix}`);
        } catch {
          // not present
        }
      }
    }
    db = createSqlJsWrapper(rawDb, dbPath);
  }

  if (!db.isSqlJs) db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');

  runMigrations(db);
  return db;
}

function runMigrations(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    );
  `);

  const applied = new Set(
    db.prepare('SELECT version FROM schema_migrations').all().map((row) => row.version)
  );

  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  for (const file of files) {
    const match = /^(\d+)_(.+)\.sql$/.exec(file);
    if (!match) continue;
    const version = Number(match[1]);
    if (applied.has(version)) continue;

    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    const apply = db.transaction(() => {
      db.exec(sql);
      db.prepare(
        'INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
      ).run(version, file, Date.now());
    });
    apply();
  }
}

function cleanupOldRecords(db, retentionDays = 14) {
  const days = Math.max(1, Number(retentionDays) || 14);
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;

  const cleanup = db.transaction(() => {
    db.prepare('DELETE FROM session_events WHERE timestamp < ?').run(cutoff);
    db.prepare(
      "DELETE FROM claude_sessions WHERE status IN ('Completed', 'Ended') AND last_activity_at < ?"
    ).run(cutoff);
    db.prepare(
      "DELETE FROM test_runs WHERE command LIKE '%chrome-headless-shell%' OR command LIKE '%ms-playwright%'"
    ).run();
    db.prepare(
      "DELETE FROM test_runs WHERE status != 'running' AND started_at < ?"
    ).run(cutoff);
    db.prepare(
      'DELETE FROM port_observations WHERE is_listening = 0 AND last_seen_at < ?'
    ).run(cutoff);
  });

  cleanup();
}

module.exports = {
  initializeDatabase,
  runMigrations,
  cleanupOldRecords
};
