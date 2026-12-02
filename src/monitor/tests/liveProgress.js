'use strict';

const fs = require('fs');
const path = require('path');
const { getLiveTestsDir } = require('../../shared/paths');

const MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * Read live progress files written by the bundled reporters.
 * Old files are deleted so the folder never grows unbounded.
 */
function readLiveRecords(dir = getLiveTestsDir(), now = Date.now()) {
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }

  const records = [];
  for (const name of names) {
    const full = path.join(dir, name);
    if (name.endsWith('.tmp')) {
      try {
        if (now - fs.statSync(full).mtimeMs > 60000) fs.unlinkSync(full);
      } catch {
        // ignore
      }
      continue;
    }
    if (!name.endsWith('.json')) continue;
    try {
      const stat = fs.statSync(full);
      if (now - stat.mtimeMs > MAX_AGE_MS) {
        fs.unlinkSync(full);
        continue;
      }
      const data = JSON.parse(fs.readFileSync(full, 'utf8'));
      if (!data || typeof data !== 'object' || !data.framework || !data.pid) continue;
      records.push({
        ...data,
        file: name,
        pid: Number(data.pid),
        startedAt: Number(data.startedAt) || stat.birthtimeMs,
        updatedAt: Number(data.updatedAt) || stat.mtimeMs
      });
    } catch {
      // Partially written or foreign file: skip this tick.
    }
  }
  return records;
}

/**
 * Watch the live folder and call onChange (debounced) whenever a reporter writes.
 */
function watchLiveDir(onChange, dir = getLiveTestsDir(), debounceMs = 250) {
  let watcher = null;
  let timer = null;
  try {
    fs.mkdirSync(dir, { recursive: true });
    watcher = fs.watch(dir, { persistent: false }, () => {
      clearTimeout(timer);
      timer = setTimeout(onChange, debounceMs);
    });
    watcher.on('error', () => {});
  } catch {
    watcher = null;
  }
  return () => {
    clearTimeout(timer);
    try {
      if (watcher) watcher.close();
    } catch {
      // ignore
    }
  };
}

module.exports = { readLiveRecords, watchLiveDir };
