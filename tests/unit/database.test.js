'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { initializeDatabase, cleanupOldRecords } = require('../../src/database/database');
const { createSettingsRepository } = require('../../src/database/repositories/settingsRepository');
const { createProjectsRepository } = require('../../src/database/repositories/projectsRepository');
const { createSessionsRepository } = require('../../src/database/repositories/sessionsRepository');
const { createTestRunsRepository } = require('../../src/database/repositories/testRunsRepository');
const { createPortObservationsRepository } = require('../../src/database/repositories/portObservationsRepository');

test('SQLite migrations and repositories persist and query data', async () => {
  const db = await initializeDatabase(':memory:');
  try {
    const settingsRepo = createSettingsRepository(db);
    const projectsRepo = createProjectsRepository(db);
    const sessionsRepo = createSessionsRepository(db);
    const testRunsRepo = createTestRunsRepository(db);
    const portsRepo = createPortObservationsRepository(db);

    // Settings
    settingsRepo.set('alwaysOnTop', false);
    assert.equal(settingsRepo.get('alwaysOnTop'), false);
    const allSettings = settingsRepo.updateMany({ retentionDays: 7, launchOnStartup: true });
    assert.equal(allSettings.retentionDays, 7);
    assert.equal(allSettings.launchOnStartup, true);

    // Projects
    const project = projectsRepo.upsert({
      id: 'proj-1',
      name: 'claude-code-monitor',
      path: 'c:\\projects\\claude-code-monitor',
      isGitRepo: true,
      gitBranch: 'main'
    });
    assert.equal(project.name, 'claude-code-monitor');
    assert.equal(projectsRepo.listActive().length, 1);

    // Sessions & Events
    sessionsRepo.upsert({
      id: 'sess-1',
      pid: 1234,
      projectId: 'proj-1',
      cwd: 'c:\\projects\\claude-code-monitor',
      environment: 'PowerShell',
      status: 'Working',
      statusSource: 'hook',
      confidence: 'high',
      startedAt: Date.now() - 10000,
      lastActivityAt: Date.now()
    });
    sessionsRepo.addEvent({
      id: 'evt-1',
      sessionId: 'sess-1',
      eventType: 'SessionStart',
      source: 'hook',
      summary: 'Session started'
    });
    const sessions = sessionsRepo.listRecent(10);
    assert.equal(sessions.length, 1);
    assert.equal(sessions[0].projectName, 'claude-code-monitor');
    assert.equal(sessionsRepo.listEvents('sess-1', 10).length, 1);

    // Test Runs
    testRunsRepo.upsert({
      id: 'run-1',
      framework: 'playwright',
      projectId: 'proj-1',
      status: 'passed',
      passedCount: 12,
      failedCount: 0,
      skippedCount: 1,
      totalCount: 13,
      countsReliable: true,
      durationMs: 4200
    });
    const runs = testRunsRepo.listRecent(10);
    assert.equal(runs.length, 1);
    assert.equal(runs[0].passedCount, 12);
    assert.equal(runs[0].countsReliable, true);

    // Ports
    portsRepo.syncActivePorts([
      {
        id: 'tcp-5179-4444',
        port: 5179,
        protocol: 'TCP',
        localAddress: '127.0.0.1',
        pid: 4444,
        processName: 'node.exe',
        projectId: 'proj-1',
        url: 'http://localhost:5179',
        healthStatus: 'healthy',
        httpStatusCode: 200
      }
    ]);
    const listening = portsRepo.listListening();
    assert.equal(listening.length, 1);
    assert.equal(listening[0].port, 5179);

    // Cleanup old records preserves active/recent rows
    cleanupOldRecords(db, 14);
    assert.equal(sessionsRepo.listRecent(10).length, 1);
  } finally {
    db.close();
  }
});
