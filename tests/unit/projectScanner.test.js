'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { scanProjects, normalizeUserPath, inspectFolder } = require('../../src/monitor/projects/projectScanner');

test('scanProjects discovers git repos and package.json projects while respecting excludedFolders', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-proj-'));
  try {
    const repoA = path.join(tmpRoot, 'alpha-app');
    const repoB = path.join(tmpRoot, 'beta-excluded');
    fs.mkdirSync(path.join(repoA, '.git'), { recursive: true });
    fs.writeFileSync(path.join(repoA, '.git', 'HEAD'), 'ref: refs/heads/main\n', 'utf8');

    fs.mkdirSync(repoB, { recursive: true });
    fs.writeFileSync(path.join(repoB, 'package.json'), '{"name":"beta"}', 'utf8');

    const projects = scanProjects({
      monitoredFolders: [tmpRoot],
      excludedFolders: [repoB]
    });

    assert.equal(projects.length, 1);
    assert.equal(projects[0].name, 'alpha-app');
    assert.equal(projects[0].isGitRepo, true);
    assert.equal(projects[0].gitBranch, 'main');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('an explicitly added folder without project markers is still added', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-plain-'));
  try {
    fs.writeFileSync(path.join(tmpRoot, 'notes.txt'), 'x');
    const projects = scanProjects({ monitoredFolders: [tmpRoot] });
    assert.equal(projects.length, 1);
    assert.equal(projects[0].path.toLowerCase(), path.resolve(tmpRoot).toLowerCase());
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('normalizeUserPath accepts the path formats people paste', () => {
  assert.equal(normalizeUserPath('c/work/shop-app'), 'C:\\work\\shop-app');
  assert.equal(normalizeUserPath('/c/work/shop-app/'), 'C:\\work\\shop-app');
  assert.equal(normalizeUserPath('"C:\\work\\my app"'), 'C:\\work\\my app');
  assert.equal(normalizeUserPath('C:/work/app'), 'C:\\work\\app');
  assert.equal(normalizeUserPath('c:\\work\\app\\'), 'C:\\work\\app');
  assert.equal(normalizeUserPath('file:///C:/work/my%20app'), 'C:\\work\\my app');
  assert.equal(normalizeUserPath('/mnt/d/src'), 'D:\\src');
  assert.equal(normalizeUserPath('~').toLowerCase(), os.homedir().toLowerCase());
  assert.equal(normalizeUserPath('relative-folder'), '');
  assert.equal(normalizeUserPath('   '), '');
});

test('inspectFolder reports a clear error for missing folders', () => {
  const res = inspectFolder('C:\\definitely\\not\\here-ccm');
  assert.equal(res.ok, false);
  assert.match(res.error, /Folder not found/);
});
