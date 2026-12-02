'use strict';

const { SESSION_STATES } = require('../../shared/constants');

/**
 * Derive next session state strictly from explicit hook or transcript signals.
 * Never infers 'Waiting for input' merely from idle elapsed time.
 */
function applyHookEvent(currentSession, hookPayload) {
  const now = hookPayload.timestamp || Date.now();
  const eventName = hookPayload.hook_event_name || hookPayload.eventType || '';
  const base = {
    ...(currentSession || {}),
    id: hookPayload.session_id || currentSession?.id || `hook-${now}`,
    cwd: hookPayload.cwd || currentSession?.cwd || null,
    statusSource: 'hook',
    confidence: 'high',
    lastActivityAt: now,
    startedAt: currentSession?.startedAt || now
  };

  switch (eventName) {
    case 'SessionStart':
      return {
        ...base,
        status: SESSION_STATES.STARTING,
        currentTool: null,
        endedAt: null
      };

    case 'UserPromptSubmit':
      return {
        ...base,
        status: SESSION_STATES.WORKING,
        currentTool: null,
        endedAt: null
      };

    case 'PreToolUse': {
      const toolName = hookPayload.tool_name || 'tool';
      const isCommand = toolName === 'Bash' || toolName === 'PowerShell' || toolName === 'Command';
      return {
        ...base,
        status: isCommand ? SESSION_STATES.RUNNING_COMMAND : SESSION_STATES.WORKING,
        currentTool: toolName
      };
    }

    case 'PostToolUse':
      return {
        ...base,
        status: SESSION_STATES.WORKING,
        currentTool: null
      };

    case 'PermissionRequest':
      return {
        ...base,
        status: SESSION_STATES.WAITING_FOR_PERMISSION,
        currentTool: hookPayload.tool_name || currentSession?.currentTool || null
      };

    case 'Notification': {
      const msg = String(hookPayload.message || hookPayload.notification_type || '').toLowerCase();
      if (msg.includes('permission')) {
        return { ...base, status: SESSION_STATES.WAITING_FOR_PERMISSION };
      }
      if (msg.includes('idle') || msg.includes('input') || msg.includes('waiting')) {
        return { ...base, status: SESSION_STATES.WAITING_FOR_INPUT };
      }
      return { ...base, status: currentSession?.status || SESSION_STATES.UNKNOWN };
    }

    case 'SubagentStart':
      return {
        ...base,
        activeSubagents: (currentSession?.activeSubagents || 0) + 1,
        status: SESSION_STATES.WORKING
      };

    case 'SubagentStop':
      return {
        ...base,
        activeSubagents: Math.max(0, (currentSession?.activeSubagents || 1) - 1)
      };

    case 'Stop':
      return {
        ...base,
        status: SESSION_STATES.WAITING_FOR_INPUT,
        currentTool: null
      };

    case 'SessionEnd':
      return {
        ...base,
        status: SESSION_STATES.ENDED,
        currentTool: null,
        endedAt: now
      };

    default:
      return {
        ...base,
        status: currentSession?.status || SESSION_STATES.UNKNOWN,
        confidence: currentSession?.confidence || 'low'
      };
  }
}

module.exports = { applyHookEvent };
