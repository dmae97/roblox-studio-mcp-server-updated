'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const readline = require('readline');
const { installStudioPlugin, mergeJsonMcpConfig, runDoctor } = require('../setup');

const REPO_ROOT = path.join(__dirname, '..');
const ENTRY = path.join(REPO_ROOT, 'index.js');

function startStdioServer(args) {
  const child = spawn(process.execPath, [ENTRY, ...args], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const rl = readline.createInterface({ input: child.stdout });
  const pending = new Map();
  let stderrBuf = '';

  child.stderr.on('data', (chunk) => {
    stderrBuf += chunk.toString('utf8');
  });

  rl.on('line', (line) => {
    const msg = JSON.parse(line);
    if (msg.id !== undefined && pending.has(msg.id)) {
      const resolve = pending.get(msg.id);
      pending.delete(msg.id);
      resolve(msg);
    }
  });

  let nextId = 1;
  const call = (method, params = {}) => {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Timeout waiting for ${method} (stderr: ${stderrBuf})`));
      }, 5000);
      pending.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  };

  const notify = (method, params = {}) => {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  };

  const stop = async () => {
    rl.close();
    child.stdin.end();
    await new Promise((resolve) => {
      child.once('exit', resolve);
      setTimeout(() => {
        child.kill('SIGTERM');
        resolve();
      }, 1000);
    });
  };

  return { child, call, notify, stop, getStderr: () => stderrBuf };
}

function postJson(port, endpoint, body) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method: 'POST',
        path: endpoint,
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) },
      },
      (res) => {
        res.resume();
        res.on('end', () => resolve(res.statusCode));
      }
    );
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

function getJson(port, endpoint) {
  return new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${port}${endpoint}`, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))));
    }).on('error', reject);
  });
}

test('real spawned MCP server over stdio handles initialize, tools, resources, prompts, and live bridge', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'roblox-mcp-e2e-'));
  const srv = startStdioServer(['--workspace', tmp, '--port', '0']);

  try {
    const init = await srv.call('initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'test-client', version: '1.0.0' },
    });
    assert.equal(init.result.protocolVersion, '2025-03-26');
    assert.equal(init.result.serverInfo.name, 'roblox-studio-mcp');

    srv.notify('notifications/initialized');

    const ping = await srv.call('ping');
    assert.deepEqual(ping.result, {});

    const toolList = await srv.call('tools/list');
    assert.equal(toolList.result.tools.length, 59);
    const names = new Set(toolList.result.tools.map((t) => t.name));
    assert.ok(names.has('release_audit_project'));
    assert.ok(names.has('release_prepare_package'));
    assert.ok(names.has('opencloud_publish_place'));
    assert.ok(names.has('opencloud_luau_execute'));
    assert.ok(names.has('opencloud_liveops'));
    assert.ok(names.has('asset_build_blueprint'));
    assert.ok(names.has('studio_asset_apply'));
    assert.ok(names.has('luau_generate_script'));
    assert.ok(names.has('luau_validate_script'));
    assert.ok(names.has('adaptorch_plan_roblox_dag'));
    assert.ok(names.has('rig_build_blueprint'));
    assert.ok(names.has('rig_verify'));
    assert.ok(names.has('rig_solve_ik'));
    assert.ok(names.has('anim_generate'));
    assert.ok(names.has('anim_verify'));
    assert.ok(names.has('anim_retarget'));
    assert.ok(names.has('certify_artifact'));
    assert.ok(names.has('studio_rig_inspect'));
    assert.ok(names.has('studio_rig_apply'));
    assert.ok(names.has('studio_animation_apply'));
    assert.ok(names.has('studio_animation_preview'));
    assert.ok(names.has('studio_environment'));
    assert.ok(names.has('studio_physics_constraints'));
    assert.ok(names.has('studio_vfx_audio'));
    assert.ok(names.has('studio_ui_build'));
    assert.ok(names.has('studio_list_agents'));
    assert.ok(names.has('studio_prompt_run'));
    assert.ok(names.has('studio_prompt_inbox'));
    assert.ok(names.has('studio_prompt_reply'));
    assert.ok(names.has('studio_write_script'));
    assert.ok(names.has('studio_console_output'));
    assert.ok(names.has('studio_playtest'));
    assert.ok(names.has('studio_insert_model'));
    assert.ok(names.has('studio_bulk_create'));
    assert.ok(names.has('studio_sync_scripts'));

    // Argument schema validation rejects missing required fields cleanly
    const badRigCall = await srv.call('tools/call', { name: 'rig_verify', arguments: {} });
    assert.equal(badRigCall.result.isError, true);
    assert.match(badRigCall.result.content[0].text, /Missing required argument/);
    // Generate & save a Luau script offline
    const genRes = await srv.call('tools/call', {
      name: 'luau_generate_script',
      arguments: { template: 'leaderstats', stats: ['Gold', 'Wins'], savePath: 'src/server/Stats.server.luau' },
    });
    assert.equal(genRes.result.isError, undefined);
    const genPayload = JSON.parse(genRes.result.content[0].text);
    assert.equal(genPayload.ok, true);
    assert.equal(genPayload.validation.valid, true);
    assert.equal(fs.existsSync(path.join(tmp, 'src/server/Stats.server.luau')), true);

    // Check resources/list + resources/read (including universal harnesses matrix, v3 guides & blender guide)
    const resList = await srv.call('resources/list');
    assert.equal(resList.result.resources.length, 11);
    const releaseGuide = await srv.call('resources/read', { uri: 'roblox://guides/game-release-publishing' });
    assert.match(releaseGuide.result.contents[0].text, /release_audit_project/);
    const blenderGuide = await srv.call('resources/read', { uri: 'roblox://guides/blender-3d-assets' });
    assert.match(blenderGuide.result.contents[0].text, /rust-blender-mcp/);
    const pluginRes = await srv.call('resources/read', { uri: 'roblox://plugin/source' });
    assert.match(pluginRes.result.contents[0].text, /Roblox Studio MCP Local Bridge Plugin/);
    const harnessRes = await srv.call('resources/read', { uri: 'roblox://setup/harnesses' });
    const harnessData = JSON.parse(harnessRes.result.contents[0].text);
    assert.equal(harnessData.count, 19);

    // Check optional methods used by VS Code, Codex, Zed, and Goose harnesses
    const templates = await srv.call('resources/templates/list');
    assert.deepEqual(templates.result, { resourceTemplates: [] });
    const logRes = await srv.call('logging/setLevel', { level: 'info' });
    assert.deepEqual(logRes.result, {});
    const compRes = await srv.call('completion/complete', { ref: { type: 'ref/prompt', name: 'create-roblox-script' } });
    assert.deepEqual(compRes.result.completion.values, []);
    // Check prompts/list + prompts/get
    const promptList = await srv.call('prompts/list');
    assert.equal(promptList.result.prompts.length, 8);
    const promptGet = await srv.call('prompts/get', {
      name: 'create-roblox-script',
      arguments: { feature: 'daily reward system', scriptType: 'Script' },
    });
    assert.match(promptGet.result.messages[0].content.text, /daily reward system/);

    // Live Studio bridge round-trip through real stdio tool call
    const statusCall = await srv.call('tools/call', { name: 'studio_status', arguments: {} });
    const statusData = JSON.parse(statusCall.result.content[0].text);
    const bridgePort = statusData.bridge.port;
    assert.ok(bridgePort > 0);

    await postJson(bridgePort, '/connect', { placeId: 777, placeName: 'TestArena' });

    const pollReq = getJson(bridgePort, '/poll?timeout=5000');
    const writeCallPromise = srv.call('tools/call', {
      name: 'studio_write_script',
      arguments: {
        path: 'ServerScriptService/Hello',
        scriptType: 'Script',
        source: '--!strict\nprint("Hello Roblox!")\n',
      },
    });

    const polled = await pollReq;
    assert.equal(polled.command.action, 'write_script');
    await postJson(bridgePort, '/result', {
      id: polled.command.id,
      ok: true,
      data: { path: 'ServerScriptService/Hello', className: 'Script', length: 30 },
    });

    const writeRes = await writeCallPromise;
    const writePayload = JSON.parse(writeRes.result.content[0].text);
    assert.equal(writePayload.ok, true);
    assert.equal(writePayload.validation.valid, true);
    assert.equal(writePayload.data.path, 'ServerScriptService/Hello');

    // Unknown tool returns JSON-RPC -32602
    const unknown = await srv.call('tools/call', { name: 'nonexistent_tool', arguments: {} });
    assert.equal(unknown.error.code, -32602);
  } finally {
    await srv.stop();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('setup helpers install plugin, merge client config, and pass doctor', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'roblox-mcp-setup-'));
  try {
    const pluginDir = path.join(tmp, 'Plugins');
    const res = installStudioPlugin({ customDir: pluginDir });
    assert.equal(res.installed, true);
    assert.equal(fs.existsSync(path.join(pluginDir, 'RobloxStudioMCP.lua')), true);

    const cfgPath = path.join(tmp, 'mcp.json');
    fs.writeFileSync(cfgPath, JSON.stringify({ mcpServers: { existing: { command: 'echo' } } }), 'utf8');
    mergeJsonMcpConfig(cfgPath, 'mcpServers', 'roblox-studio', { command: 'node', args: [ENTRY] });
    const merged = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    assert.ok(merged.mcpServers.existing);
    assert.ok(merged.mcpServers['roblox-studio']);

    const doctor = await runDoctor();
    assert.equal(doctor.ok, true, JSON.stringify(doctor.checks));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('MCP stdio server supports LSP-style Content-Length framing and 2025-11-25 negotiation', async () => {
  const child = spawn(process.execPath, [ENTRY, '--no-bridge'], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  const frame = (obj) => {
    const body = JSON.stringify(obj);
    return `Content-Length: ${Buffer.byteLength(body, 'utf8')}\r\n\r\n${body}`;
  };

  try {
    const responseText = await new Promise((resolve, reject) => {
      let buf = Buffer.alloc(0);
      const timer = setTimeout(() => reject(new Error('Content-Length timeout')), 4000);
      child.stdout.on('data', (chunk) => {
        buf = Buffer.concat([buf, chunk]);
        const sep = buf.indexOf('\r\n\r\n');
        if (sep !== -1) {
          const header = buf.subarray(0, sep).toString('ascii');
          const m = /Content-Length:\s*(\d+)/i.exec(header);
          if (m && buf.length >= sep + 4 + Number(m[1])) {
            clearTimeout(timer);
            resolve(buf.subarray(sep + 4, sep + 4 + Number(m[1])).toString('utf8'));
          }
        }
      });
      child.stdin.write(
        frame({
          jsonrpc: '2.0',
          id: 99,
          method: 'initialize',
          params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'framed-harness', version: '1.0' } },
        })
      );
    });

    const parsed = JSON.parse(responseText);
    assert.equal(parsed.id, 99);
    assert.equal(parsed.result.protocolVersion, '2025-11-25');
  } finally {
    child.stdin.end();
    await new Promise((resolve) => {
      child.once('exit', resolve);
      setTimeout(() => {
        child.kill('SIGTERM');
        resolve();
      }, 1000);
    });
  }
});
