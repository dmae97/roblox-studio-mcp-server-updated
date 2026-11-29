'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  HARNESSES,
  listHarnesses,
  renderHarnessSnippet,
  installHarnessConfig,
  upsertTomlMcpServer,
  upsertGooseYamlExtension,
} = require('../lib/harnesses');

const ENTRY_FILE = path.join(__dirname, '..', 'index.js');

test('all 19 harnesses render valid snippets and install cleanly into isolated temp dirs', () => {
  assert.equal(HARNESSES.length, 19);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'roblox-mcp-harnesses-'));
  const fakeHome = path.join(tmp, 'home');
  const fakeWs = path.join(tmp, 'workspace');
  fs.mkdirSync(fakeHome, { recursive: true });
  fs.mkdirSync(fakeWs, { recursive: true });

  try {
    for (const h of HARNESSES) {
      const rendered = renderHarnessSnippet(h.id, {
        entryFile: ENTRY_FILE,
        workspaceDir: fakeWs,
        homeDir: fakeHome,
        platform: 'linux',
        port: 38890,
      });
      assert.ok(rendered.snippet.includes('roblox-studio'), `${h.id} snippet missing server name`);
      assert.ok(rendered.targetPath.startsWith(tmp), `${h.id} path escaped temp sandbox`);

      const installed = installHarnessConfig(h.id, {
        entryFile: ENTRY_FILE,
        workspaceDir: fakeWs,
        homeDir: fakeHome,
        platform: 'linux',
        port: 38890,
      });
      assert.equal(fs.existsSync(installed.path), true, `${h.id} file not created`);

      const content = fs.readFileSync(installed.path, 'utf8');
      if (h.format === 'json') {
        const parsed = JSON.parse(content);
        assert.ok(parsed[h.rootKey]['roblox-studio'], `${h.id} missing ${h.rootKey}.roblox-studio`);
      } else {
        assert.ok(content.includes('roblox-studio'), `${h.id} non-JSON file missing roblox-studio`);
      }
    }

    // Verify OpenCode, Zed, VS Code, Amp exact schemas
    const opencode = JSON.parse(fs.readFileSync(path.join(fakeHome, '.config', 'opencode', 'opencode.json'), 'utf8'));
    assert.equal(opencode.mcp['roblox-studio'].type, 'local');
    assert.ok(Array.isArray(opencode.mcp['roblox-studio'].command));
    assert.equal(opencode.mcp['roblox-studio'].command[0], 'node');

    const zed = JSON.parse(fs.readFileSync(path.join(fakeHome, '.config', 'zed', 'settings.json'), 'utf8'));
    assert.equal(zed.context_servers['roblox-studio'].command.path, 'node');

    const vscode = JSON.parse(fs.readFileSync(path.join(fakeWs, '.vscode', 'mcp.json'), 'utf8'));
    assert.equal(vscode.servers['roblox-studio'].type, 'stdio');

    const amp = JSON.parse(fs.readFileSync(path.join(fakeHome, '.config', 'amp', 'settings.json'), 'utf8'));
    assert.equal(amp['amp.mcpServers']['roblox-studio'].command, 'node');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Codex TOML and Goose YAML upserts preserve unrelated config and stay idempotent', () => {
  const initialToml = 'model = "gpt-5"\n\n[mcp_servers.other]\ncommand = "echo"\nargs = ["hi"]\n';
  const once = upsertTomlMcpServer(initialToml, 'roblox-studio', { command: 'node', args: ['/a/index.js', '--port', '38890'] });
  const twice = upsertTomlMcpServer(once, 'roblox-studio', { command: 'node', args: ['/a/index.js', '--port', '39999'] });
  assert.match(twice, /model = "gpt-5"/);
  assert.match(twice, /\[mcp_servers\.other\]/);
  assert.equal((twice.match(/\[mcp_servers\.roblox-studio\]/g) || []).length, 1);
  assert.match(twice, /"39999"/);

  const initialYaml = 'GOOSE_PROVIDER: openai\nextensions:\n  memory:\n    enabled: true\n';
  const y1 = upsertGooseYamlExtension(initialYaml, 'roblox-studio', { command: 'node', args: ['/a/index.js'] });
  const y2 = upsertGooseYamlExtension(y1, 'roblox-studio', { command: 'node', args: ['/b/index.js'] });
  assert.match(y2, /GOOSE_PROVIDER: openai/);
  assert.match(y2, /  memory:/);
  assert.equal((y2.match(/^  roblox-studio:/gm) || []).length, 1);
  assert.match(y2, /\/b\/index\.js/);
});

test('auto-detection spots only locally present harness directories', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'roblox-mcp-detect-'));
  try {
    fs.mkdirSync(path.join(tmp, '.codex'), { recursive: true });
    fs.mkdirSync(path.join(tmp, '.omk', 'agent'), { recursive: true });
    fs.mkdirSync(path.join(tmp, '.config', 'opencode'), { recursive: true });

    const detected = listHarnesses({ homeDir: tmp, workspaceDir: tmp, platform: 'linux' })
      .filter((h) => h.detected)
      .map((h) => h.id)
      .sort();

    assert.deepEqual(detected, ['codex', 'omk', 'opencode']);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
