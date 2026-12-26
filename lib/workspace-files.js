'use strict';

const fs = require('fs');
const path = require('path');

const ALLOWED_EXTENSIONS = new Set(['.luau', '.lua', '.json', '.toml', '.md', '.txt']);
const IGNORED_DIRS = new Set(['.git', 'node_modules', '.omk', 'dist', 'build']);

function assertInsideRealRoot(rootReal, candidateReal, relPath, rootAbs) {
  const rel = path.relative(rootReal, candidateReal);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Access denied: "${relPath}" escapes workspace root "${rootAbs}" via symlink.`);
  }
}

function resolveSafePath(workspaceRoot, relPath) {
  if (typeof relPath !== 'string' || !relPath.trim()) {
    throw new Error('path must be a non-empty relative path inside the workspace.');
  }
  const rootAbs = path.resolve(workspaceRoot);
  const targetAbs = path.resolve(rootAbs, relPath);
  const relative = path.relative(rootAbs, targetAbs);

  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`Access denied: "${relPath}" escapes workspace root "${rootAbs}".`);
  }

  // Symlink containment: resolve realpath on root and existing target/ancestor or link target
  if (fs.existsSync(rootAbs)) {
    const rootReal = fs.realpathSync(rootAbs);
    let probe = targetAbs;
    let lstat = null;
    try {
      lstat = fs.lstatSync(probe);
    } catch {
      lstat = null;
    }

    if (lstat && lstat.isSymbolicLink()) {
      if (fs.existsSync(probe)) {
        assertInsideRealRoot(rootReal, fs.realpathSync(probe), relPath, rootAbs);
      } else {
        const linkTarget = path.resolve(path.dirname(probe), fs.readlinkSync(probe));
        assertInsideRealRoot(rootReal, linkTarget, relPath, rootAbs);
      }
    } else if (lstat) {
      assertInsideRealRoot(rootReal, fs.realpathSync(probe), relPath, rootAbs);
    } else {
      // Walk up to nearest existing ancestor and verify realpath stays inside rootReal
      while (probe !== rootAbs) {
        const parent = path.dirname(probe);
        if (parent === probe) break;
        probe = parent;
        if (fs.existsSync(probe)) {
          assertInsideRealRoot(rootReal, fs.realpathSync(probe), relPath, rootAbs);
          break;
        }
      }
    }
  }

  return { rootAbs, targetAbs, relative };
}

function listWorkspaceFiles(workspaceRoot, { dir = '.', maxFiles = 200 } = {}) {
  const { rootAbs, targetAbs } = resolveSafePath(workspaceRoot, dir);
  if (!fs.existsSync(targetAbs)) {
    return { ok: true, workspaceRoot: rootAbs, files: [] };
  }

  const files = [];
  const walk = (currentDir) => {
    if (files.length >= maxFiles) return;
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      if (files.length >= maxFiles) break;
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        walk(path.join(currentDir, entry.name));
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (!ALLOWED_EXTENSIONS.has(ext)) continue;
        const full = path.join(currentDir, entry.name);
        const stat = fs.statSync(full);
        files.push({
          path: path.relative(rootAbs, full).split(path.sep).join('/'),
          size: stat.size,
          scriptType: inferScriptType(entry.name),
        });
      }
    }
  };

  walk(targetAbs);
  files.sort((a, b) => a.path.localeCompare(b.path));
  return { ok: true, workspaceRoot: rootAbs, count: files.length, files };
}

function inferScriptType(fileName) {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.server.luau') || lower.endsWith('.server.lua')) return 'Script';
  if (lower.endsWith('.client.luau') || lower.endsWith('.client.lua')) return 'LocalScript';
  if (lower.endsWith('.luau') || lower.endsWith('.lua')) return 'ModuleScript';
  return 'File';
}

function readWorkspaceFile(workspaceRoot, relPath) {
  const { targetAbs, relative } = resolveSafePath(workspaceRoot, relPath);
  if (!fs.existsSync(targetAbs)) {
    return { ok: false, error: `File not found: ${relative}` };
  }
  const content = fs.readFileSync(targetAbs, 'utf8');
  return {
    ok: true,
    path: relative.split(path.sep).join('/'),
    scriptType: inferScriptType(path.basename(targetAbs)),
    lines: content.split('\n').length,
    content,
  };
}

function writeWorkspaceFile(workspaceRoot, relPath, content) {
  if (typeof content !== 'string') {
    return { ok: false, error: 'content must be a string.' };
  }
  const { targetAbs, relative } = resolveSafePath(workspaceRoot, relPath);
  fs.mkdirSync(path.dirname(targetAbs), { recursive: true });
  fs.writeFileSync(targetAbs, content, 'utf8');
  return {
    ok: true,
    path: relative.split(path.sep).join('/'),
    bytes: Buffer.byteLength(content, 'utf8'),
    lines: content.split('\n').length,
  };
}

function patchWorkspaceFile(workspaceRoot, relPath, { find, replace, replaceAll = false } = {}) {
  if (typeof find !== 'string' || find.length === 0) {
    return { ok: false, error: 'find must be a non-empty string.' };
  }
  if (typeof replace !== 'string') {
    return { ok: false, error: 'replace must be a string.' };
  }
  const { targetAbs, relative } = resolveSafePath(workspaceRoot, relPath);
  if (!fs.existsSync(targetAbs)) {
    return { ok: false, error: `File not found: ${relative}` };
  }
  const original = fs.readFileSync(targetAbs, 'utf8');
  if (!original.includes(find)) {
    return { ok: false, error: `Pattern not found in ${relative}.` };
  }

  let updated;
  let replacements = 0;
  if (replaceAll) {
    const parts = original.split(find);
    replacements = parts.length - 1;
    updated = parts.join(replace);
  } else {
    replacements = 1;
    updated = original.replace(find, () => replace);
  }

  fs.writeFileSync(targetAbs, updated, 'utf8');
  return {
    ok: true,
    path: relative.split(path.sep).join('/'),
    replacements,
    lines: updated.split('\n').length,
  };
}

function searchWorkspaceFiles(workspaceRoot, { query, dir = '.', maxMatches = 50 } = {}) {
  if (typeof query !== 'string' || !query.trim()) {
    return { ok: false, error: 'query must be a non-empty string.' };
  }
  const listed = listWorkspaceFiles(workspaceRoot, { dir, maxFiles: 500 });
  const needle = query.toLowerCase();
  const matches = [];

  for (const file of listed.files) {
    if (matches.length >= maxMatches) break;
    const { targetAbs } = resolveSafePath(workspaceRoot, file.path);
    const lines = fs.readFileSync(targetAbs, 'utf8').split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].toLowerCase().includes(needle)) {
        matches.push({
          path: file.path,
          line: i + 1,
          text: lines[i].trim().slice(0, 200),
        });
        if (matches.length >= maxMatches) break;
      }
    }
  }

  return { ok: true, query, count: matches.length, matches };
}

function scaffoldRobloxProject(workspaceRoot, { projectName = 'MyRobloxGame', dir = '.' } = {}) {
  const safeName = String(projectName || 'MyRobloxGame').replace(/[^A-Za-z0-9 _-]/g, '').trim() || 'MyRobloxGame';
  const basePrefix = dir === '.' ? '' : `${dir.replace(/^\/+|\/+$/g, '')}/`;

  const rojoProject = {
    name: safeName,
    tree: {
      $className: 'DataModel',
      ReplicatedStorage: {
        Shared: {
          $path: 'src/shared',
        },
      },
      ServerScriptService: {
        Server: {
          $path: 'src/server',
        },
      },
      StarterPlayer: {
        StarterPlayerScripts: {
          Client: {
            $path: 'src/client',
          },
        },
      },
    },
  };

  const filesToWrite = [
    {
      path: `${basePrefix}default.project.json`,
      content: JSON.stringify(rojoProject, null, 2) + '\n',
    },
    {
      path: `${basePrefix}src/shared/Config.luau`,
      content: `--!strict\nlocal Config = {\n\tGameName = "${safeName}",\n\tVersion = "0.1.0",\n}\n\nreturn Config\n`,
    },
    {
      path: `${basePrefix}src/server/Main.server.luau`,
      content: `--!strict\nlocal Players = game:GetService("Players")\nlocal ReplicatedStorage = game:GetService("ReplicatedStorage")\n\nlocal Config = require(ReplicatedStorage:WaitForChild("Shared"):WaitForChild("Config"))\n\nPlayers.PlayerAdded:Connect(function(player: Player)\n\tprint(string.format("[%s] Welcome %s!", Config.GameName, player.Name))\nend)\n`,
    },
    {
      path: `${basePrefix}src/client/Main.client.luau`,
      content: `--!strict\nlocal Players = game:GetService("Players")\nlocal ReplicatedStorage = game:GetService("ReplicatedStorage")\n\nlocal Config = require(ReplicatedStorage:WaitForChild("Shared"):WaitForChild("Config"))\nprint(string.format("[%s] Client ready for %s", Config.GameName, Players.LocalPlayer.Name))\n`,
    },
  ];

  const created = [];
  for (const file of filesToWrite) {
    const res = writeWorkspaceFile(workspaceRoot, file.path, file.content);
    created.push(res.path);
  }

  return {
    ok: true,
    projectName: safeName,
    createdFiles: created,
    hint: 'Compatible with Rojo, Argon, and this MCP server\'s free studio_sync_scripts / luau_file_* tools.',
  };
}

module.exports = {
  resolveSafePath,
  listWorkspaceFiles,
  readWorkspaceFile,
  writeWorkspaceFile,
  patchWorkspaceFile,
  searchWorkspaceFiles,
  scaffoldRobloxProject,
  inferScriptType,
};
