'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseTranscriptMetadata } = require('../../src/monitor/claude/sessionDiscovery');

test('parseTranscriptMetadata parses valid lines defensively and ignores malformed lines', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-tr-'));
  const filePath = path.join(tmpDir, 'abc-123.jsonl');

  try {
    fs.writeFileSync(
      filePath,
      [
        'not json at all',
        JSON.stringify({ sessionId: 'abc-123', cwd: 'C:\\Projects\\demo', type: 'user', timestamp: '2026-12-02T09:00:00Z' }),
        '{"truncated": ',
        JSON.stringify({ sessionId: 'abc-123', cwd: 'C:\\Projects\\demo', type: 'assistant', timestamp: '2026-12-02T09:05:00Z' })
      ].join('\n'),
      'utf8'
    );

    const meta = parseTranscriptMetadata(filePath);
    assert.ok(meta);
    assert.equal(meta.sessionId, 'abc-123');
    assert.equal(meta.cwd, 'C:\\Projects\\demo');
    assert.equal(meta.lastType, 'assistant');
    assert.equal(meta.lastTimestamp, Date.parse('2026-12-02T09:05:00Z'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
