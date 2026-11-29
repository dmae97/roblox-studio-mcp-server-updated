'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  resolveSafePath,
  listWorkspaceFiles,
  readWorkspaceFile,
  writeWorkspaceFile,
  patchWorkspaceFile,
  searchWorkspaceFiles,
  scaffoldRobloxProject,
} = require('../lib/workspace-files');

test('scaffolds Rojo project and supports list/read/write/patch/search', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'roblox-mcp-ws-'));
  try {
    const scaffold = scaffoldRobloxProject(tmp, { projectName: 'SkyObby' });
    assert.equal(scaffold.ok, true);
    assert.equal(scaffold.createdFiles.length, 4);

    const listed = listWorkspaceFiles(tmp);
    assert.equal(listed.ok, true);
    assert.equal(listed.count, 4);

    const configRead = readWorkspaceFile(tmp, 'src/shared/Config.luau');
    assert.equal(configRead.ok, true);
    assert.equal(configRead.scriptType, 'ModuleScript');
    assert.match(configRead.content, /SkyObby/);

    const patched = patchWorkspaceFile(tmp, 'src/shared/Config.luau', {
      find: '0.1.0',
      replace: '0.2.0',
    });
    assert.equal(patched.ok, true);
    assert.equal(patched.replacements, 1);

    const searched = searchWorkspaceFiles(tmp, { query: '0.2.0' });
    assert.equal(searched.ok, true);
    assert.equal(searched.count, 1);
    assert.equal(searched.matches[0].path, 'src/shared/Config.luau');

    const wrote = writeWorkspaceFile(tmp, 'src/server/Extra.server.luau', 'print("ok")\n');
    assert.equal(wrote.ok, true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('blocks directory traversal outside workspace root', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'roblox-mcp-sec-'));
  try {
    assert.throws(() => resolveSafePath(tmp, '../outside.luau'), /Access denied/);
    assert.throws(() => resolveSafePath(tmp, '/etc/passwd'), /Access denied/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
