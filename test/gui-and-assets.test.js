'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const {
  ASSET_STYLES,
  ASSET_PRESET_NAMES,
  buildAssetBlueprint,
  buildBlenderAssetPrompt,
} = require('../lib/asset-engine');
const { verifyAssetCertificate } = require('../lib/formal-verifier');
const { analyzeLuau } = require('../lib/luau-analyzer');
const { createRuntime, parseCliFlags } = require('../index');

function httpRequest({ port, method = 'GET', reqPath, body, headers = {} }) {
  return new Promise((resolve, reject) => {
    const payload = body !== undefined ? JSON.stringify(body) : null;
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method,
        path: reqPath,
        headers: {
          ...(payload !== null
            ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
            : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({ status: res.statusCode, headers: res.headers, text });
        });
      }
    );
    req.on('error', reject);
    if (payload !== null) req.write(payload);
    req.end();
  });
}

test('all 16 procedural asset presets x 5 styles pass certification, ground snapping, and strict Luau checks', () => {
  assert.equal(ASSET_PRESET_NAMES.length, 16);
  assert.equal(ASSET_STYLES.length, 5);

  for (const preset of ASSET_PRESET_NAMES) {
    for (const style of ASSET_STYLES) {
      const built = buildAssetBlueprint({ preset, style, scale: 1.2, origin: [2, 3, -1] });
      assert.equal(built.ok, true, `${preset}/${style}: ${built.error}`);
      const cert = verifyAssetCertificate(built.assetSpec, { luauSource: built.luauBuilder });
      assert.equal(cert.status, 'CERTIFIED', `${preset}/${style}: ${JSON.stringify(cert.obligations)}`);
      assert.ok(cert.groundError < 1e-4, `${preset}/${style} groundError=${cert.groundError}`);
      const check = analyzeLuau(built.luauBuilder, { scriptType: 'ModuleScript', strictNoPlaceholders: true });
      assert.equal(check.counts.errors, 0, `${preset}/${style} errors: ${JSON.stringify(check.issues)}`);
      assert.equal(check.counts.warnings, 0, `${preset}/${style} warnings: ${JSON.stringify(check.issues)}`);
    }
  }

  const swordTool = buildAssetBlueprint({ preset: 'sword', style: 'fantasy', asTool: true });
  assert.equal(swordTool.assetSpec.containerClass, 'Tool');
  assert.equal(swordTool.assetSpec.primaryPart, 'Handle');
  assert.equal(swordTool.assetSpec.parts.every((p) => p.anchored === false), true);
  assert.equal(verifyAssetCertificate(swordTool.assetSpec, { luauSource: swordTool.luauBuilder }).status, 'CERTIFIED');

  const blender = buildBlenderAssetPrompt({ name: 'DragonBlade', description: 'Fantasy dragon sword', style: 'fantasy', format: 'glb' });
  assert.equal(blender.ok, true);
  assert.match(blender.prompt, /rust-blender-mcp/);
  assert.match(blender.exportPath, /assets\/generated\/dragonblade\.glb$/);
});

test('studio_asset_apply rejects invalid assetSpec before reaching Studio bridge', async () => {
  const rt = await createRuntime({ workspaceRoot: os.tmpdir(), bridgeDisabled: true });
  try {
    const res = await rt.server.handleMessage({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'studio_asset_apply',
        arguments: {
          assetSpec: {
            preset: 'broken',
            primaryPart: 'Missing',
            parts: [{ name: 'Bad', size: [-1, 1, 1], cframe12: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1], material: 'FakeMat' }],
          },
        },
      },
    });
    assert.equal(res.result.isError, true);
    const body = JSON.parse(res.result.content[0].text);
    assert.equal(body.certificate.status, 'REFUTED');
    assert.match(body.error, /REFUTED/);
  } finally {
    await rt.bridge.close();
  }
});

test('GUI runtime routes serve Studio UI, presets, asset generation, traversal-safe files, verify/luau, and blender status', async () => {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'roblox-gui-test-'));
  const rt = await createRuntime({ workspaceRoot: ws, bridgePort: 0, enableRelay: false });
  const port = rt.bridge.port;
  try {
    const flags = parseCliFlags(['--gui', '--no-open']);
    assert.equal(flags.gui, true);
    assert.equal(flags.noOpen, true);

    const uiRes = await httpRequest({ port, reqPath: '/ui' });
    assert.equal(uiRes.status, 200);
    assert.match(uiRes.headers['content-type'], /text\/html/);
    assert.match(uiRes.text, /Roblox Studio MCP/);
    assert.match(uiRes.text, /AI Prompt Console/);
    assert.match(uiRes.text, /btnReconnectAll/);
    assert.match(uiRes.text, /function reconnectAll/);
    assert.match(uiRes.text, /\/bridge\/refresh/);
    const scriptMatch = /<script>([\s\S]*)<\/script>/.exec(uiRes.text);
    assert.ok(scriptMatch, 'GUI script block missing');
    assert.doesNotThrow(() => new Function(scriptMatch[1]), 'GUI inline script has syntax error');

    const rootRes = await httpRequest({ port, reqPath: '/' });
    assert.equal(rootRes.status, 200);

    const presetsRes = await httpRequest({ port, reqPath: '/assets/presets' });
    const presetsJson = JSON.parse(presetsRes.text);
    assert.equal(presetsJson.ok, true);
    assert.equal(presetsJson.assetPresets.length, 16);

    const genRes = await httpRequest({
      port,
      method: 'POST',
      reqPath: '/asset/generate',
      body: { engine: 'roblox', preset: 'house', style: 'stylized', saveToWorkspace: true, applyToStudio: false },
    });
    const genJson = JSON.parse(genRes.text);
    assert.equal(genRes.status, 200);
    assert.equal(genJson.certificate.status, 'CERTIFIED');
    assert.ok(genJson.savedFile.path.startsWith('assets/generated/'));

    const listRes = await httpRequest({ port, reqPath: '/assets' });
    const listJson = JSON.parse(listRes.text);
    assert.equal(listJson.files.length, 1);

    const fileRes = await httpRequest({ port, reqPath: `/assets/file?name=${encodeURIComponent(listJson.files[0].name)}` });
    assert.equal(fileRes.status, 200);
    assert.match(fileRes.text, /--!strict/);

    const traversal = await httpRequest({ port, reqPath: '/assets/file?name=..%2F..%2Fetc%2Fpasswd' });
    assert.equal(traversal.status, 403);

    const blDry = await httpRequest({
      port,
      method: 'POST',
      reqPath: '/asset/generate',
      body: { engine: 'blender', name: 'TestBlade', description: 'Stylized sword', dryRun: true },
    });
    const blJson = JSON.parse(blDry.text);
    assert.equal(blDry.status, 200);
    assert.equal(blJson.dryRun, true);
    assert.match(blJson.blenderBrief.prompt, /rust-blender-mcp/);

    const verifyRes = await httpRequest({
      port,
      method: 'POST',
      reqPath: '/verify/luau',
      body: { source: '--!strict\nlocal x = 1\nreturn x\n', scriptType: 'ModuleScript' },
    });
    const verifyJson = JSON.parse(verifyRes.text);
    assert.equal(verifyJson.status, 'CERTIFIED');

    const blStatus = await httpRequest({ port, reqPath: '/blender/status' });
    assert.equal(blStatus.status, 200);
    assert.equal(JSON.parse(blStatus.text).ok, true);

    const csrf = await httpRequest({
      port,
      method: 'POST',
      reqPath: '/asset/generate',
      body: { preset: 'sword' },
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(csrf.status, 403);
  } finally {
    await rt.bridge.close();
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test('--readonly blocks /asset/generate mutation and /blender/launch', async () => {
  const ro = await createRuntime({ workspaceRoot: os.tmpdir(), bridgePort: 0, readonly: true, enableRelay: false });
  try {
    const r1 = await httpRequest({
      port: ro.bridge.port,
      method: 'POST',
      reqPath: '/asset/generate',
      body: { engine: 'roblox', preset: 'sword', saveToWorkspace: true },
    });
    assert.equal(r1.status, 403);
    const r2 = await httpRequest({
      port: ro.bridge.port,
      method: 'POST',
      reqPath: '/blender/launch',
      body: {},
    });
    assert.equal(r2.status, 403);
  } finally {
    await ro.bridge.close();
  }
});

test('--no-gui disables / and /ui while keeping /health active', async () => {
  const flags = parseCliFlags(['--no-gui']);
  assert.equal(flags.noGui, true);
  const rt = await createRuntime({ workspaceRoot: os.tmpdir(), bridgePort: 0, enableRelay: false, guiEnabled: false });
  try {
    const port = rt.bridge.port;
    const rootRes = await httpRequest({ port, reqPath: '/' });
    assert.equal(rootRes.status, 404);
    const uiRes = await httpRequest({ port, reqPath: '/ui' });
    assert.equal(uiRes.status, 404);
    const healthRes = await httpRequest({ port, reqPath: '/health' });
    assert.equal(healthRes.status, 200);
    const healthJson = JSON.parse(healthRes.text);
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.guiEnabled, false);
  } finally {
    await rt.bridge.close();
  }
});

test('POST /disconnect drops studioConnected immediately and POST /bridge/refresh pings Studio including --readonly', async () => {
  for (const readonly of [false, true]) {
    const rt = await createRuntime({ workspaceRoot: os.tmpdir(), bridgePort: 0, enableRelay: false, readonly });
    const port = rt.bridge.port;
    try {
      const conn = await httpRequest({
        port,
        method: 'POST',
        reqPath: '/connect',
        body: { placeId: 42, placeName: 'TestPlace', pluginVersion: '3.1.0' },
      });
      assert.equal(conn.status, 200);
      assert.equal(JSON.parse((await httpRequest({ port, reqPath: '/health' })).text).studioConnected, true);

      const pollPromise = httpRequest({ port, reqPath: '/poll?timeout=5000&placeId=42&placeName=TestPlace' });
      await new Promise((r) => setTimeout(r, 40));
      const refreshPromise = httpRequest({ port, method: 'POST', reqPath: '/bridge/refresh', body: { ping: true } });

      const pollRes = await pollPromise;
      const pollJson = JSON.parse(pollRes.text);
      assert.equal(pollRes.status, 200);
      assert.equal(pollJson.command.action, 'ping');

      const resultRes = await httpRequest({
        port,
        method: 'POST',
        reqPath: '/result',
        body: {
          id: pollJson.command.id,
          ok: true,
          data: { ok: true, placeId: 42, placeName: 'TestPlace', pluginVersion: '3.1.0' },
        },
      });
      assert.equal(resultRes.status, 200);

      const refreshRes = await refreshPromise;
      const refreshJson = JSON.parse(refreshRes.text);
      assert.equal(refreshRes.status, 200);
      assert.equal(refreshJson.ok, true);
      assert.equal(refreshJson.pingOk, true);
      assert.equal(typeof refreshJson.pingMs, 'number');
      assert.ok(refreshJson.pingMs >= 0);

      const disc = await httpRequest({ port, method: 'POST', reqPath: '/disconnect', body: { placeId: 42 } });
      assert.equal(disc.status, 200);
      assert.equal(JSON.parse(disc.text).studioConnected, false);
      assert.equal(JSON.parse((await httpRequest({ port, reqPath: '/health' })).text).studioConnected, false);

      const staleRefresh = JSON.parse((await httpRequest({ port, method: 'POST', reqPath: '/bridge/refresh', body: { ping: true } })).text);
      assert.equal(staleRefresh.ok, true);
      assert.equal(staleRefresh.studioConnected, false);
      assert.equal(staleRefresh.pingOk, false);
    } finally {
      await rt.bridge.close();
    }
  }
});

test('plugin v3.1.0 makes Studio GUI opt-in, integrates Studio.Theme, 4 tabs, asset_apply, ping, reconnect, and /disconnect with 0 Luau errors', () => {
  const lua = fs.readFileSync(path.join(__dirname, '..', 'plugin', 'RobloxStudioMCP.lua'), 'utf8');
  assert.match(lua, /PLUGIN_VERSION = "3\.1\.0"/);
  assert.match(lua, /settings\(\)\.Studio\.Theme/);
  assert.match(lua, /ThemeChanged/);
  assert.match(lua, /Enum\.InitialDockState\.Right,\s*false/);
  assert.match(lua, /handlers\.asset_apply/);
  assert.match(lua, /handlers\.ping/);
  assert.match(lua, /local function reconnectBridge\(\)/);
  assert.match(lua, /postJson\("\/disconnect"/);
  assert.match(lua, /renderModifiedChips/);
  assert.match(lua, /McpAutoConnect/);
  const check = analyzeLuau(lua, { scriptType: 'Script' });
  assert.equal(check.counts.errors, 0, JSON.stringify(check.issues));
});
