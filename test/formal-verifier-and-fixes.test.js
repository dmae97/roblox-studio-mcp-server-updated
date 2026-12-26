'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');

const { analyzeLuau } = require('../lib/luau-analyzer');
const { listTemplates, generateLuauScript, lookupApiReference } = require('../lib/luau-templates');
const { planRobloxAdaptOrchDag } = require('../lib/adaptorch-planner');
const { resolveSafePath } = require('../lib/workspace-files');
const { McpServer } = require('../lib/mcp-protocol');
const { StudioBridge } = require('../lib/studio-bridge');
const { createRuntime } = require('../index');
const { buildRigBlueprint } = require('../lib/rigging-engine');
const { generateAnimation } = require('../lib/animation-engine');
const {
  verifyLuauCertificate,
  verifyRigCertificate,
  verifyAnimationCertificate,
  verifyDagCertificate,
  verifyBundleCertificate,
} = require('../lib/formal-verifier');

test('all 23 built-in Luau templates pass analyzer with 0 errors and 0 warnings, and 23 API topics exist', () => {
  const templates = listTemplates();
  assert.equal(templates.length, 23);
  for (const meta of templates) {
    const gen = generateLuauScript({ template: meta.template });
    const res = analyzeLuau(gen.source, { scriptType: gen.scriptType, strictNoPlaceholders: true });
    assert.equal(res.counts.errors, 0, `${meta.template} errors: ${JSON.stringify(res.issues)}`);
    assert.equal(res.counts.warnings, 0, `${meta.template} warnings: ${JSON.stringify(res.issues)}`);
  }
  const refs = lookupApiReference('');
  assert.equal(refs.topics.length, 23);
  assert.ok(refs.topics.some((t) => t.topic === 'blender-3d-assets'));
  assert.ok(refs.topics.some((t) => t.topic === 'open-cloud'));
  assert.ok(refs.topics.some((t) => t.topic === 'monetization'));
});

test('upgraded Luau lexer fixes nested inline if, field keywords, comments, interpolation, scoped loops/remotes/pcall', () => {
  assert.equal(analyzeLuau('local x = if a then if b then 1 else 2 else 3\n', { scriptType: 'Script' }).valid, true);
  assert.equal(analyzeLuau('local x = 10 + if a then 1 else 2\n', { scriptType: 'Script' }).valid, true);
  assert.equal(analyzeLuau('local x = t[if a then 1 else 2]\n', { scriptType: 'Script' }).valid, true);
  assert.equal(analyzeLuau('local x = obj.end\nlocal y = cfg.function\n', { scriptType: 'Script' }).valid, true);

  const commentClean = analyzeLuau('-- Never use DataStoreService or BodyVelocity on client\nlocal x = 1\n', { scriptType: 'LocalScript' });
  assert.equal(commentClean.valid, true);
  assert.equal(commentClean.counts.warnings, 0);

  const loopCatch = analyzeLuau('while true do\n\tlocal a = 1\nend\nlocal function f() return 1 end\n', { scriptType: 'Script' });
  assert.ok(loopCatch.issues.some((i) => i.code === 'INFINITE_LOOP_NO_YIELD'));

  const remoteCatch = analyzeLuau(
    'r1.OnServerEvent:Connect(function(p, x) if typeof(x)~="string" then return end end)\n' +
    'r2.OnServerEvent:Connect(function(p, amt) giveCoins(p, amt) end)\n',
    { scriptType: 'Script' }
  );
  assert.equal(remoteCatch.issues.filter((i) => i.code === 'UNVALIDATED_REMOTE_EVENT').length, 1);

  const dsCatch = analyzeLuau(
    'local ds = game:GetService("DataStoreService"):GetDataStore("S")\nlocal function f() pcall(function() end) end\nds:SetAsync("k", 1)\n',
    { scriptType: 'Script' }
  );
  assert.ok(dsCatch.issues.some((i) => i.code === 'DATASTORE_WITHOUT_PCALL'));

  const nestedInterp = analyzeLuau('local s = `outer {`inner {wait(1)}`} tail`\n', { scriptType: 'Script' });
  assert.equal(nestedInterp.valid, true);
  assert.ok(nestedInterp.issues.some((i) => i.code === 'DEPRECATED_WAIT'));

  const depAnim = analyzeLuau('local t = humanoid:LoadAnimation(anim)\n', { scriptType: 'LocalScript' });
  assert.ok(depAnim.issues.some((i) => i.code === 'DEPRECATED_HUMANOID_LOAD_ANIMATION'));

  const depCg = analyzeLuau('PhysicsService:RegisterCollisionGroup("X")\n', { scriptType: 'Script' });
  assert.ok(depCg.issues.some((i) => i.code === 'DEPRECATED_COLLISION_GROUP_API'));
});

test('formal verifier emits deterministic SHA-256 certificates and catches tampered rigs/scripts/DAGs', () => {
  const rig = buildRigBlueprint({ preset: 'r15', includeRagdoll: true, includeIK: true }).rigSpec;
  const anim = generateAnimation({ preset: 'walk', rigType: 'R15' });
  const scriptSrc = generateLuauScript({ template: 'combat_system' }).source;

  const b1 = verifyBundleCertificate({
    scripts: [{ name: 'combat', source: scriptSrc, scriptType: 'Script' }],
    rigs: [{ name: 'hero', rigSpec: rig }],
    animations: [{ name: 'walk', animation: anim, rigSpec: rig }],
    dag: { subtasks: [{ id: 'a' }, { id: 'b' }], dependencies: [{ from: 'a', to: 'b' }] },
    strictNoPlaceholders: true,
  });
  const b2 = verifyBundleCertificate({
    scripts: [{ name: 'combat', source: scriptSrc, scriptType: 'Script' }],
    rigs: [{ name: 'hero', rigSpec: rig }],
    animations: [{ name: 'walk', animation: anim, rigSpec: rig }],
    dag: { subtasks: [{ id: 'a' }, { id: 'b' }], dependencies: [{ from: 'a', to: 'b' }] },
    strictNoPlaceholders: true,
  });
  assert.equal(b1.status, 'CERTIFIED');
  assert.equal(b1.digestSha256, b2.digestSha256);
  assert.ok(b1.axioms.length >= 4);

  const tamperedRig = JSON.parse(JSON.stringify(rig));
  tamperedRig.joints[0].c0.cframe12[0] += 0.5;
  const rigRefuted = verifyRigCertificate(tamperedRig);
  assert.equal(rigRefuted.status, 'REFUTED');
  assert.ok(rigRefuted.obligations.find((o) => o.id === 'RIG_SEAM_CLOSURE').status === 'FAIL');

  const stubCert = verifyLuauCertificate('-- TODO: finish later\nlocal x = 1\n', { scriptType: 'Script', strictNoPlaceholders: true });
  assert.equal(stubCert.status, 'REFUTED');
  assert.equal(stubCert.sorryFree, false);

  const animRefuted = verifyAnimationCertificate(anim, { rigSpec: buildRigBlueprint({ preset: 'r6' }).rigSpec });
  assert.equal(animRefuted.status, 'REFUTED');

  assert.equal(verifyDagCertificate([{ id: 'a' }, { id: 'b' }], [{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }]).status, 'REFUTED');
});

test('AdaptOrch planner rejects cyclic/dangling DAGs and supports rig_and_animate & combat_game workflows', () => {
  const cyc = planRobloxAdaptOrchDag({
    goal: 'cycle test',
    customSubtasks: [
      { id: 'a', description: 'A', dependsOn: ['b'] },
      { id: 'b', description: 'B', dependsOn: ['a', 'missing_node'] },
    ],
  });
  assert.equal(cyc.ok, false);
  assert.ok(Array.isArray(cyc.cycle));

  const rigPlan = planRobloxAdaptOrchDag({ goal: '캐릭터 리깅과 콤보 애니메이션 만들어줘' });
  assert.equal(rigPlan.ok, true);
  assert.equal(rigPlan.workflow, 'rig_and_animate');
  assert.ok(rigPlan.schedule.parallelWaves.length >= 3);
  assert.equal(rigPlan.certificate.status, 'CERTIFIED');
});

test('workspace-files blocks symlink traversal escapes', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'roblox-sym-test-'));
  const outside = path.join(os.tmpdir(), `roblox-outside-${Date.now()}.txt`);
  fs.writeFileSync(outside, 'SECRET');
  fs.symlinkSync(outside, path.join(tmp, 'escape.txt'));
  try {
    assert.throws(() => resolveSafePath(tmp, 'escape.txt'), /Access denied.*symlink/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.rmSync(outside, { force: true });
  }
});

test('MCP stdio framing handles Content-Type before Content-Length and StudioBridge keeps /poll waiter alive on req close', async () => {
  const srv = new McpServer({ name: 'test', version: '3.0.0' });
  const inp = new EventEmitter();
  const outChunks = [];
  srv.startStdio({ input: inp, output: { write: (s) => outChunks.push(s) } });
  const payload = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' });
  inp.emit('data', Buffer.from(`Content-Type: application/vscode-jsonrpc; charset=utf-8\r\nContent-Length: ${Buffer.byteLength(payload)}\r\n\r\n${payload}`));
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(outChunks.length, 1);
  assert.match(outChunks[0], /"result":\{\}/);

  const bridge = new StudioBridge({ port: 38890, disabled: true });
  bridge.state = 'listening';
  const req = new EventEmitter();
  req.method = 'GET';
  req.url = '/poll?timeout=5000';
  req.headers = { host: '127.0.0.1:38890' };
  const res = Object.assign(new EventEmitter(), {
    writableEnded: false,
    destroyed: false,
    writeHead() {},
    end() { this.writableEnded = true; },
  });
  await bridge._handleHttp(req, res);
  assert.equal(bridge.waiters.length, 1);
  req.emit('close');
  assert.equal(bridge.waiters.length, 1);
  res.emit('close');
  assert.equal(bridge.waiters.length, 0);

  // Reject cross-origin CSRF request
  const evilReq = new EventEmitter();
  evilReq.method = 'POST';
  evilReq.url = '/connect';
  evilReq.headers = { host: '127.0.0.1:38890', origin: 'https://evil.example' };
  let evilStatus = 0;
  const evilRes = {
    writableEnded: false,
    destroyed: false,
    writeHead(s) { evilStatus = s; },
    end() { this.writableEnded = true; },
  };
  await bridge._handleHttp(evilReq, evilRes);
  assert.equal(evilStatus, 403);
});

test('--readonly mode blocks studio_selection action="set"', async () => {
  const rt = await createRuntime({ workspaceRoot: path.join(__dirname, '..'), bridgeDisabled: true, readonly: true });
  try {
    const list = await rt.server.handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });
    const sel = list.result.tools.find((t) => t.name === 'studio_selection');
    assert.deepEqual(sel.inputSchema.properties.action.enum, ['get']);
    const call = await rt.server.handleMessage({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'studio_selection', arguments: { action: 'set', paths: ['Workspace'] } },
    });
    assert.equal(call.result.isError, true);
  } finally {
    await rt.bridge.close();
  }
});
