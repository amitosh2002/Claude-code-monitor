'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const PROJECT_MARKERS = [
  '.git',
  'package.json',
  'pyproject.toml',
  'requirements.txt',
  'setup.py',
  'Pipfile',
  'Cargo.toml',
  'go.mod',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'composer.json',
  'Gemfile',
  'deno.json',
  'playwright.config.ts',
  'playwright.config.js',
  'CLAUDE.md'
];
const PROJECT_EXT_MARKERS = ['.sln', '.csproj', '.fsproj'];
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'out', 'bin', 'obj', 'target', 'venv', '.venv', '__pycache__']);

function normalizeProjectPath(p) {
  if (!p || typeof p !== 'string') return '';
  return path.resolve(p).replace(/[\\/]+$/, '');
}

/**
 * Turn whatever the user pasted into a Windows absolute path:
 *  - "C:\path" (Explorer "Copy as path" adds quotes)
 *  - /c/work/app, c/work/app (Git Bash / MSYS style)
 *  - C:/work/app, file:///C:/work/app
 *  - ~\projects, %USERPROFILE%\projects
 */
function normalizeUserPath(input) {
  if (typeof input !== 'string') return '';
  let p = input.trim().replace(/^["']+|["']+$/g, '').trim();
  if (!p) return '';

  if (/^file:\/\//i.test(p)) {
    try {
      p = decodeURIComponent(p.replace(/^file:\/\/\/?/i, ''));
    } catch {
      p = p.replace(/^file:\/\/\/?/i, '');
    }
  }

  p = p.replace(/%([^%]+)%/g, (m, name) => process.env[name] || process.env[name.toUpperCase()] || m);
  if (p === '~' || p.startsWith('~/') || p.startsWith('~\\')) p = path.join(os.homedir(), p.slice(1));

  // /c/work/app  ->  C:\work\app
  let m = /^\/([a-zA-Z])(\/.*)?$/.exec(p);
  if (m) p = `${m[1].toUpperCase()}:${m[2] || '\\'}`;

  // /mnt/c/work/app (WSL style)
  m = /^\/mnt\/([a-zA-Z])(\/.*)?$/.exec(p);
  if (m) p = `${m[1].toUpperCase()}:${m[2] || '\\'}`;

  // c/work/app  ->  C:\work\app (only when it isn't an existing relative folder)
  m = /^([a-zA-Z])[\\/](.+)$/.exec(p);
  if (m && !/^[a-zA-Z]:/.test(p)) p = `${m[1].toUpperCase()}:\\${m[2]}`;

  // c:work -> C:\work
  m = /^([a-zA-Z]):([^\\/].*)$/.exec(p);
  if (m) p = `${m[1].toUpperCase()}:\\${m[2]}`;

  if (!path.isAbsolute(p)) return '';
  const resolved = path.resolve(p.replace(/\//g, '\\')).replace(/[\\/]+$/, '');
  // Keep drive roots as "C:\"
  return /^[a-zA-Z]:$/.test(resolved) ? `${resolved}\\` : resolved.replace(/^([a-z]):/, (d) => d.toUpperCase());
}

function projectIdForPath(normalizedPath) {
  return 'prj-' + crypto.createHash('sha1').update(normalizedPath.toLowerCase()).digest('hex').slice(0, 12);
}

function readGitBranch(projectPath) {
  try {
    const gitPath = path.join(projectPath, '.git');
    if (!fs.existsSync(gitPath)) return { isGitRepo: false, gitBranch: null };
    let headPath = path.join(gitPath, 'HEAD');
    // Worktrees / submodules: .git is a file containing "gitdir: <path>"
    if (fs.statSync(gitPath).isFile()) {
      const m = /^gitdir:\s*(.+)$/m.exec(fs.readFileSync(gitPath, 'utf8'));
      if (!m) return { isGitRepo: true, gitBranch: null };
      headPath = path.join(path.resolve(projectPath, m[1].trim()), 'HEAD');
    }
    const content = fs.readFileSync(headPath, 'utf8').trim();
    const match = /^ref:\s+refs\/heads\/(.+)$/.exec(content);
    return { isGitRepo: true, gitBranch: match ? match[1] : 'detached' };
  } catch {
    return { isGitRepo: fs.existsSync(path.join(projectPath, '.git')), gitBranch: null };
  }
}

function hasProjectMarker(dir) {
  try {
    if (PROJECT_MARKERS.some((m) => fs.existsSync(path.join(dir, m)))) return true;
    const entries = fs.readdirSync(dir);
    return entries.some((e) => PROJECT_EXT_MARKERS.some((ext) => e.toLowerCase().endsWith(ext)));
  } catch {
    return false;
  }
}

function makeProject(dir, source, parentName = null) {
  const git = readGitBranch(dir);
  const base = path.basename(dir) || dir;
  return {
    id: projectIdForPath(dir),
    // Sub-packages of a project read better as "app/e2e" than a bare "e2e".
    name: parentName ? `${parentName}/${base}` : base,
    path: dir,
    isGitRepo: git.isGitRepo,
    gitBranch: git.gitBranch,
    source
  };
}

/**
 * Inspect a folder the user wants to add. Returns { ok, path, error, projects }.
 */
function inspectFolder(rawInput) {
  const normalized = normalizeUserPath(rawInput);
  if (!normalized) {
    return { ok: false, error: 'Enter an absolute folder path, e.g. C:\\work\\my-app' };
  }
  let stat;
  try {
    stat = fs.statSync(normalized);
  } catch {
    return { ok: false, path: normalized, error: `Folder not found: ${normalized}` };
  }
  if (!stat.isDirectory()) {
    return { ok: false, path: normalized, error: `Not a folder: ${normalized}` };
  }
  const projects = scanProjects({ monitoredFolders: [normalized] });
  return { ok: true, path: normalized, projects };
}

/**
 * Discover projects under the user's monitored folders.
 * - A monitored folder that is itself a project is added.
 * - Project folders one level below it are added (workspace / "repos" folder).
 * - A folder with neither is still added as a project: the user asked for it explicitly.
 */
function scanProjects({ monitoredFolders = [], excludedFolders = [] }) {
  const roots = Array.isArray(monitoredFolders) ? monitoredFolders : [];
  if (roots.length === 0) return [];
  const excludedSet = new Set((excludedFolders || []).map((f) => normalizeUserPath(f).toLowerCase()).filter(Boolean));
  const discovered = [];
  const seen = new Set();

  const add = (dir, source, parentName) => {
    const key = dir.toLowerCase();
    if (seen.has(key) || excludedSet.has(key)) return;
    seen.add(key);
    discovered.push(makeProject(dir, source, parentName));
  };

  for (const root of roots) {
    const normRoot = normalizeUserPath(root);
    if (!normRoot || excludedSet.has(normRoot.toLowerCase())) continue;
    try {
      if (!fs.statSync(normRoot).isDirectory()) continue;
    } catch {
      continue;
    }

    const rootIsProject = hasProjectMarker(normRoot);
    if (rootIsProject) add(normRoot, 'monitored');

    let entries = [];
    try {
      entries = fs.readdirSync(normRoot, { withFileTypes: true });
    } catch {
      entries = [];
    }

    let childCount = 0;
    for (const dirent of entries) {
      if (!dirent.isDirectory() || dirent.name.startsWith('.') || SKIP_DIRS.has(dirent.name.toLowerCase())) continue;
      const childPath = path.join(normRoot, dirent.name);
      // Inside a project, only treat sub-folders as projects when they are real repos/packages.
      const isChildProject = rootIsProject
        ? fs.existsSync(path.join(childPath, '.git')) || fs.existsSync(path.join(childPath, 'package.json'))
        : hasProjectMarker(childPath);
      if (isChildProject) {
        add(childPath, 'discovered', rootIsProject ? path.basename(normRoot) : null);
        childCount += 1;
      }
    }

    if (!rootIsProject && childCount === 0) add(normRoot, 'monitored');
  }

  return discovered;
}

module.exports = {
  normalizeProjectPath,
  normalizeUserPath,
  projectIdForPath,
  readGitBranch,
  inspectFolder,
  scanProjects
};
