'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const { StudioBridge, BRIDGE_IDENTITY } = require('../lib/studio-bridge');
const {
  AGENT_CLI_ADAPTERS,
  PromptJobManager,
  compileRobloxEditPrompt,
  resolveAgent,
} = require('../lib/agent-prompt-runner');
const { analyzeLuau } = require('../lib/luau-analyzer');
const { createRuntime } = require('../index');

const ENTRY = path.join(__dirname, '..', 'index.js');

function httpJson({ port, method = 'GET', path: reqPath, body, headers = {} }) {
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
          resolve({ status: res.statusCode, json: text ? JSON.parse(text) : null });
        });
      }
    );
    req.on('error', reject);
    if (payload !== null) req.write(payload);
    req.end();
  });
}

test('all 8 Agent CLI adapters build exact non-shell flags and clean up Claude temp mcp-config', () => {
  const compiled = compileRobloxEditPrompt({
    prompt: 'R15 리깅하고 3연타 콤보 애니메이션 적용해줘',
    context: {
      placeName: 'Arena',
      placeId: 42,
      selection: [{ path: 'ServerScriptService/Main', className: 'Script', source: 'print("hi")' }],
      errors: [{ level: 'error', message: 'attempt to index nil' }],
    },
    bridgePort: 38890,
    workspaceRoot: '/tmp/ws',
  });
  assert.equal(compiled.workflow, 'rig_and_animate');
  assert.match(compiled.compiledPrompt, /ServerScriptService\/Main/);
  assert.match(compiled.compiledPrompt, /attempt to index nil/);
  assert.match(compiled.compiledPrompt, /rig_build_blueprint/);

  const adapterIds = Object.keys(AGENT_CLI_ADAPTERS).sort();
  assert.deepEqual(adapterIds, ['agy', 'claude', 'codex', 'cursor', 'gemini', 'omk', 'opencode', 'pi']);

  for (const id of adapterIds) {
    const adapter = AGENT_CLI_ADAPTERS[id];
    const args = adapter.buildArgs({
      compiledPrompt: 'HELLO',
      workspaceRoot: '/tmp/ws',
      tempMcpPath: '/tmp/mcp.json',
      model: 'demo-model',
    });
    assert.ok(Array.isArray(args) && args.length >= 2, `${id} args invalid`);
    assert.ok(args.includes('HELLO'), `${id} missing prompt arg`);
    assert.ok(args.includes('demo-model'), `${id} missing model override`);
  }

  // Test Claude temp MCP config creation and cleanup via customSpawn
  let seenCfgPath = null;
  let spawnOpts = null;
  const fakeChild = {
    stdout: { on() {} },
    stderr: { on() {} },
    on(evt, cb) {
      if (evt === 'close') setTimeout(() => cb(0), 10);
    },
    kill() {},
  };
  const pm = new PromptJobManager({
    workspaceRoot: os.tmpdir(),
    entryFile: ENTRY,
    getBridgePort: () => 39991,
    detectAgentsFn: () => [
      { id: 'claude', name: 'Claude Code CLI', binaries: ['claude'], resolvedBinary: '/fake/claude', available: true, mode: 'cli' },
      { id: 'mcp-inbox', name: 'Inbox', binaries: [], resolvedBinary: null, available: true, mode: 'inbox' },
    ],
    customSpawn: (bin, args, opts) => {
      spawnOpts = opts;
      const idx = args.indexOf('--mcp-config');
      seenCfgPath = args[idx + 1];
      assert.equal(fs.existsSync(seenCfgPath), true);
      const parsed = JSON.parse(fs.readFileSync(seenCfgPath, 'utf8'));
      assert.ok(parsed.mcpServers['roblox-studio'].args.includes('39991'));
      return fakeChild;
    },
  });

  const run = pm.submitPrompt({ prompt: 'Test Claude spawn', agent: 'claude' });
  assert.equal(run.ok, true);
  assert.equal(spawnOpts.shell, false);
  return pm.waitForJob(run.job.id, 2000).then((done) => {
    assert.equal(done.status, 'completed');
    assert.equal(fs.existsSync(seenCfgPath), false);
  });
});

test('PromptJobManager supports real subprocess streaming, cancellation, and mcp-inbox fallback', async () => {
  const pm = new PromptJobManager({
    workspaceRoot: os.tmpdir(),
    entryFile: ENTRY,
    getBridgePort: () => 38890,
    detectAgentsFn: () => [
      { id: 'mcp-inbox', name: 'Inbox', binaries: [], resolvedBinary: null, available: true, mode: 'inbox' },
    ],
  });

  const autoRes = resolveAgent('auto', pm.listAgents().agents);
  assert.equal(autoRes.ok, true);
  assert.equal(autoRes.agent.id, 'mcp-inbox');

  // Real short subprocess streaming stdout -> completed
  const okRun = pm.submitPrompt({
    prompt: 'echo test',
    agent: 'node-test',
    customCommand: { bin: process.execPath, args: ['-e', 'console.log("STEP_1"); console.log("STEP_2");'] },
  });
  assert.equal(okRun.ok, true);
  const okDone = await pm.waitForJob(okRun.job.id, 5000);
  assert.equal(okDone.status, 'completed');
  assert.match(okDone.output, /STEP_1/);
  assert.match(okDone.output, /STEP_2/);

  // Real long subprocess -> cancel kills it cleanly
  const longRun = pm.submitPrompt({
    prompt: 'sleep test',
    agent: 'node-sleep',
    customCommand: { bin: process.execPath, args: ['-e', 'console.log("READY"); setTimeout(() => {}, 60000);'] },
  });
  assert.equal(longRun.ok, true);
  await new Promise((r) => setTimeout(r, 100));
  const cancelled = pm.cancelJob(longRun.job.id);
  assert.equal(cancelled.ok, true);
  assert.equal(cancelled.job.status, 'cancelled');
  pm.shutdown();
});

test('Primary + Relay bridges share Studio commands and Prompt Inbox over loopback', async () => {
  const primary = await createRuntime({ workspaceRoot: os.tmpdir(), bridgePort: 0, enableRelay: false });
  const port = primary.bridge.port;
  const relay = await createRuntime({ workspaceRoot: os.tmpdir(), bridgePort: port, enableRelay: true });

  try {
    assert.equal(primary.bridge.state, 'listening');
    assert.equal(relay.bridge.state, 'relay');

    // Non-loopback CSRF rejected on /relay/command and /prompt
    const csrfRelay = await httpJson({
      port,
      method: 'POST',
      path: '/relay/command',
      body: { action: 'get_tree' },
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(csrfRelay.status, 403);
    const csrfPrompt = await httpJson({
      port,
      method: 'POST',
      path: '/prompt',
      body: { prompt: 'hi', agent: 'mcp-inbox' },
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(csrfPrompt.status, 403);

    // Connect Studio to primary
    const conn = await httpJson({
      port,
      method: 'POST',
      path: '/connect',
      body: { placeId: 999, placeName: 'SharedArena', pluginVersion: '3.1.0' },
    });
    assert.equal(conn.status, 200);

    // Relay sees Studio live status through primary
    const relayStatus = await relay.bridge.getLiveStatus();
    assert.equal(relayStatus.studioConnected, true);
    assert.equal(relayStatus.studioInfo.placeName, 'SharedArena');

    // Command issued from RELAY reaches Studio long-polling PRIMARY
    const pollPromise = httpJson({ port, method: 'GET', path: '/poll?timeout=5000' });
    const relayCmdPromise = relay.bridge.sendCommand('get_tree', { path: 'Workspace' }, 5000);
    const polled = await pollPromise;
    assert.equal(polled.json.command.action, 'get_tree');
    await httpJson({
      port,
      method: 'POST',
      path: '/result',
      body: { id: polled.json.command.id, ok: true, data: { name: 'Workspace', relayed: true } },
    });
    const relayResult = await relayCmdPromise;
    assert.equal(relayResult.ok, true);
    assert.equal(relayResult.data.relayed, true);

    // Prompt submitted from Studio HTTP POST /prompt -> read & replied via RELAY MCP tools
    const submit = await httpJson({
      port,
      method: 'POST',
      path: '/prompt',
      body: {
        prompt: '로블록스 상점 UI 고쳐줘',
        agent: 'mcp-inbox',
        context: { placeName: 'SharedArena', errors: [{ level: 'error', message: 'nil button' }] },
      },
    });
    assert.equal(submit.status, 200);
    const jobId = submit.json.job.id;

    const inboxCall = await relay.server.handleMessage({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'studio_prompt_inbox', arguments: {} },
    });
    const inboxData = JSON.parse(inboxCall.result.content[0].text);
    assert.equal(inboxData.count, 1);
    assert.equal(inboxData.jobs[0].id, jobId);

    const replyCall = await relay.server.handleMessage({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'studio_prompt_reply',
        arguments: {
          id: jobId,
          status: 'completed',
          reply: '상점 UI 버튼 참조 수정 완료',
          modifiedPaths: ['StarterGui/ShopGui/BuyButton'],
        },
      },
    });
    assert.equal(replyCall.result.isError, undefined);

    const statusRes = await httpJson({ port, method: 'GET', path: `/prompt/status?id=${encodeURIComponent(jobId)}` });
    assert.equal(statusRes.json.job.status, 'completed');
    assert.equal(statusRes.json.job.reply, '상점 UI 버튼 참조 수정 완료');
    assert.deepEqual(statusRes.json.job.modifiedPaths, ['StarterGui/ShopGui/BuyButton']);

    // HTTP /prompt ignores untrusted customCommand injection
    const safeCheck = await httpJson({
      port,
      method: 'POST',
      path: '/prompt',
      body: {
        prompt: 'no shell inject',
        agent: 'mcp-inbox',
        customCommand: { bin: '/bin/sh', args: ['-c', 'echo PWNED'] },
      },
    });
    assert.equal(safeCheck.status, 200);
    assert.equal(safeCheck.json.job.mode, 'inbox');
    assert.equal(safeCheck.json.job.command, null);
  } finally {
    await relay.bridge.close();
    await primary.bridge.close();
  }
});

test('non-MCP server occupying port keeps StudioBridge in port_in_use (fail-closed)', async () => {
  const foreign = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, service: 'not-roblox-mcp' }));
  });
  await new Promise((r) => foreign.listen(0, '127.0.0.1', r));
  const foreignPort = foreign.address().port;
  const bridge = new StudioBridge({ port: foreignPort, enableRelay: true });
  try {
    const st = await bridge.start();
    assert.equal(st.bridgeState, 'port_in_use');
    assert.notEqual(BRIDGE_IDENTITY, 'not-roblox-mcp');
  } finally {
    await bridge.close();
    await new Promise((r) => foreign.close(r));
  }
});

test('--readonly blocks HTTP POST /prompt (403) and hides mutating prompt tools', async () => {
  const ro = await createRuntime({ workspaceRoot: os.tmpdir(), bridgePort: 0, readonly: true, enableRelay: false });
  try {
    const list = await ro.server.handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });
    const names = new Set(list.result.tools.map((t) => t.name));
    assert.ok(names.has('studio_list_agents'));
    assert.ok(names.has('studio_prompt_inbox'));
    assert.equal(names.has('studio_prompt_run'), false);
    assert.equal(names.has('studio_prompt_reply'), false);

    const post = await httpJson({
      port: ro.bridge.port,
      method: 'POST',
      path: '/prompt',
      body: { prompt: 'blocked', agent: 'mcp-inbox' },
    });
    assert.equal(post.status, 403);
  } finally {
    await ro.bridge.close();
  }
});

test('CLI --agents and --prompt --dry-run work end-to-end and plugin v3.1.0 passes Luau analysis', () => {
  const agentsOut = execFileSync(process.execPath, [ENTRY, '--agents'], { encoding: 'utf8' });
  assert.match(agentsOut, /mcp-inbox/);
  assert.match(agentsOut, /claude/);
  assert.match(agentsOut, /agy/);
  assert.match(agentsOut, /cursor/);

  const dryOut = execFileSync(
    process.execPath,
    [ENTRY, '--prompt', 'R15 리깅하고 walk 애니메이션 만들어줘', '--agent', 'mcp-inbox', '--no-bridge', '--dry-run'],
    { encoding: 'utf8' }
  );
  const parsed = JSON.parse(dryOut);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.dryRun, true);
  assert.equal(parsed.workflow, 'rig_and_animate');

  const lua = fs.readFileSync(path.join(__dirname, '..', 'plugin', 'RobloxStudioMCP.lua'), 'utf8');
  assert.match(lua, /PLUGIN_VERSION = "3\.1\.0"/);
  assert.match(lua, /RobloxStudioMCPPromptWidget/);
  assert.match(lua, /postJson\("\/prompt"/);
  const analysis = analyzeLuau(lua, { scriptType: 'Script' });
  assert.equal(analysis.counts.errors, 0, JSON.stringify(analysis.issues));
});
