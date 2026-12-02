'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { applyHookEvent } = require('../../src/monitor/claude/sessionStateMachine');
const { SESSION_STATES } = require('../../src/shared/constants');

test('sessionStateMachine transitions accurately across lifecycle hooks', () => {
  let session = applyHookEvent(null, {
    session_id: 's-100',
    hook_event_name: 'SessionStart',
    cwd: 'C:\\Projects\\app',
    timestamp: 1000
  });
  assert.equal(session.status, SESSION_STATES.STARTING);

  session = applyHookEvent(session, {
    session_id: 's-100',
    hook_event_name: 'UserPromptSubmit',
    timestamp: 2000
  });
  assert.equal(session.status, SESSION_STATES.WORKING);

  session = applyHookEvent(session, {
    session_id: 's-100',
    hook_event_name: 'PreToolUse',
    tool_name: 'Bash',
    timestamp: 3000
  });
  assert.equal(session.status, SESSION_STATES.RUNNING_COMMAND);
  assert.equal(session.currentTool, 'Bash');

  session = applyHookEvent(session, {
    session_id: 's-100',
    hook_event_name: 'PermissionRequest',
    tool_name: 'Bash',
    timestamp: 4000
  });
  assert.equal(session.status, SESSION_STATES.WAITING_FOR_PERMISSION);

  session = applyHookEvent(session, {
    session_id: 's-100',
    hook_event_name: 'SubagentStart',
    timestamp: 5000
  });
  assert.equal(session.activeSubagents, 1);

  session = applyHookEvent(session, {
    session_id: 's-100',
    hook_event_name: 'SubagentStop',
    timestamp: 6000
  });
  assert.equal(session.activeSubagents, 0);

  session = applyHookEvent(session, {
    session_id: 's-100',
    hook_event_name: 'Stop',
    timestamp: 7000
  });
  assert.equal(session.status, SESSION_STATES.WAITING_FOR_INPUT);

  session = applyHookEvent(session, {
    session_id: 's-100',
    hook_event_name: 'SessionEnd',
    timestamp: 8000
  });
  assert.equal(session.status, SESSION_STATES.ENDED);
  assert.equal(session.endedAt, 8000);
});

test('sessionStateMachine returns Unknown rather than guessing on unrecognized events', () => {
  const session = applyHookEvent(null, {
    session_id: 's-unknown',
    hook_event_name: 'UnrecognizedFutureEvent',
    timestamp: 1000
  });
  assert.equal(session.status, SESSION_STATES.UNKNOWN);
});
