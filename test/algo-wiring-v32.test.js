'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { analyzeLuau } = require('../lib/luau-analyzer');
const { evaluateFloatCurve, solveFabrik, solveDlsIK, quatAngleBetween, v3Dist } = require('../lib/math-kernel');
const { RIG_PRESET_NAMES, normalizeRigSpec, buildRigBlueprint, solveRigIK } = require('../lib/rigging-engine');
const { generateAnimation, sampleAnimationAtTime, retargetAnimation } = require('../lib/animation-engine');
const { WORKFLOW_KINDS } = require('../lib/adaptorch-planner');
const {
  verifyLuauCertificate,
  verifyRigCertificate,
  verifyAnimationCertificate,
  verifyDagCertificate,
  compareChallengeSolution,
  verifyCertificateReplay,
} = require('../lib/formal-verifier');
const {
  independentCheckRig,
  independentCheckAnimation,
  independentCheckDag,
  independentCheckLuauBalance,
} = require('../lib/independent-checker');
const { StudioBridge } = require('../lib/studio-bridge');
const { PromptJobManager } = require('../lib/agent-prompt-runner');
const { createRuntime } = require('../index');

test('Luau analyzer fixes B1 interp_close, B2 loop yields, B3 top-level return, B4b type typeof, B5 aliases', () => {
  const b1 = analyzeLuau('local name = "Bob"\nprint(`hello {name}`)\n', { scriptType: 'Script' });
  assert.equal(b1.valid, true, JSON.stringify(b1.issues));

  const b2a = analyzeLuau('while true do\n\tlocal f = function() return 1 end\nend\n', { scriptType: 'Script' });
  assert.ok(b2a.issues.some((i) => i.code === 'INFINITE_LOOP_NO_YIELD'));

  const b2b = analyzeLuau('while true do\n\tlocal r = RunService\nend\n', { scriptType: 'Script' });
  assert.ok(b2b.issues.some((i) => i.code === 'INFINITE_LOOP_NO_YIELD'));

  const b3 = analyzeLuau('local function helper()\n\treturn 1\nend\n', { scriptType: 'ModuleScript' });
  assert.ok(b3.issues.some((i) => i.code === 'MODULE_MISSING_RETURN'));

  const b4b = analyzeLuau('remote.OnServerEvent:Connect(function(p: Player, x: any)\n\ttype T = typeof(x)\n\tgiveCoins(p, x)\nend)\n', { scriptType: 'Script' });
  assert.ok(b4b.issues.some((i) => i.code === 'UNVALIDATED_REMOTE_EVENT'));

  const b5 = analyzeLuau(
    'local ps = game:GetService("PhysicsService")\nps:RegisterCollisionGroup("G")\nlocal hum = char:FindFirstChildOfClass("Humanoid")\nhum:LoadAnimation(anim)\n',
    { scriptType: 'Script' }
  );
  assert.ok(b5.issues.some((i) => i.code === 'DEPRECATED_COLLISION_GROUP_API'));
  assert.ok(b5.issues.some((i) => i.code === 'DEPRECATED_HUMANOID_LOAD_ANIMATION'));
});

test('MCP schemas derive from WORKFLOW_KINDS/RIG_PRESET_NAMES (B6) and studio_animation_apply verifies curve-only payloads (B7)', async () => {
  const rt = await createRuntime({ workspaceRoot: os.tmpdir(), bridgeDisabled: true });
  try {
    const listed = await rt.server.handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });
    const toolsByName = new Map(listed.result.tools.map((t) => [t.name, t]));
    assert.deepEqual(toolsByName.get('adaptorch_plan_roblox_dag').inputSchema.properties.workflow.enum, [...WORKFLOW_KINDS]);
    assert.deepEqual(toolsByName.get('rig_build_blueprint').inputSchema.properties.preset.enum, [...RIG_PRESET_NAMES]);
    assert.ok(toolsByName.get('rig_solve_ik').inputSchema.properties.solver.enum.includes('dls'));

    for (const wf of ['rig_and_animate', 'combat_game', 'asset_3d_pipeline']) {
      const res = await rt.server.handleMessage({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'adaptorch_plan_roblox_dag', arguments: { goal: 'test', workflow: wf } },
      });
      assert.equal(res.result.isError, undefined, `workflow ${wf} rejected`);
      const parsed = JSON.parse(res.result.content[0].text);
      assert.equal(parsed.ok, true);
      assert.equal(parsed.workflow, wf);
    }

    const badCurve = {
      name: 'Bad',
      rigType: 'R15',
      duration: -1,
      loop: true,
      tracks: { FakeJoint: { position: { X: [{ time: 2, value: NaN }], Y: [], Z: [] }, rotation: { X: [], Y: [], Z: [] } } },
    };
    const applied = await rt.server.handleMessage({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'studio_animation_apply', arguments: { format: 'curve', curveAnimation: badCurve } },
    });
    assert.equal(applied.result.isError, true);
    const body = JSON.parse(applied.result.content[0].text);
    assert.equal(body.certificate.status, 'REFUTED');
    assert.match(body.error, /REFUTED/);
  } finally {
    await rt.bridge.close();
  }
});

test('rig & animation Luau builders satisfy Challenge/Solution Comparator (B8, B9)', () => {
  const rigBuilt = buildRigBlueprint({ preset: 'r15', includeRagdoll: true, includeIK: true, scale: 1.5, origin: [1, 6, -2] });
  assert.equal(rigBuilt.luauBuilder.includes('Instance.new("IKControl")'), true);
  assert.equal(rigBuilt.luauBuilder.includes('RigAttachment'), true);
  const rigLuauCheck = analyzeLuau(rigBuilt.luauBuilder, { scriptType: 'ModuleScript' });
  assert.equal(rigLuauCheck.counts.errors, 0, JSON.stringify(rigLuauCheck.issues));
  assert.equal(rigLuauCheck.counts.warnings, 0, JSON.stringify(rigLuauCheck.issues));

  const rigCompPass = compareChallengeSolution({
    kind: 'rig',
    challenge: { preset: 'r15', rigType: 'R15', scale: 1.5, origin: [1, 6, -2], includeRagdoll: true, includeIK: true },
    solution: rigBuilt.rigSpec,
    luauSource: rigBuilt.luauBuilder,
  });
  assert.equal(rigCompPass.status, 'CERTIFIED', JSON.stringify(rigCompPass.obligations));

  const rigCompFail = compareChallengeSolution({
    kind: 'rig',
    challenge: { preset: 'r15', includeIK: true },
    solution: rigBuilt.rigSpec,
    luauSource: rigBuilt.luauBuilder.replaceAll('IKControl', 'RemovedIK'),
  });
  assert.equal(rigCompFail.status, 'REFUTED');

  const combo = generateAnimation({ preset: 'combo_3hit', format: 'both', includeLuau: true });
  assert.equal(combo.luauBuilder.includes('Instance.new("MarkerCurve")'), true);
  assert.equal(combo.luauBuilder.includes('foldersByName'), true);
  assert.equal(combo.luauBuilder.includes('RightTangent'), true);
  const animComp = compareChallengeSolution({
    kind: 'animation',
    challenge: { rigType: 'R15', loop: false, requiredMarkers: ['SwingStart', 'HitboxOn', 'HitboxOff'] },
    solution: combo,
    luauSource: combo.luauBuilder,
  });
  assert.equal(animComp.status, 'CERTIFIED', JSON.stringify(animComp.obligations));

  const pluginLua = fs.readFileSync(path.join(__dirname, '..', 'plugin', 'RobloxStudioMCP.lua'), 'utf8');
  assert.match(pluginLua, /PLUGIN_VERSION = "3\.1\.0"/);
  assert.match(pluginLua, /MarkerCurve/);
  assert.match(pluginLua, /InsertMarkerAtTime/);
  assert.match(pluginLua, /LeftTangent/);
  assert.match(pluginLua, /RightTangent/);
  assert.match(pluginLua, /foldersByName/);
  assert.equal(analyzeLuau(pluginLua, { scriptType: 'Script' }).counts.errors, 0);
});

test('normalizeRigSpec repairs rig_inspect payloads for IK (B10) and R15 schema certification (B18)', () => {
  const r15 = buildRigBlueprint({ preset: 'r15' }).rigSpec;
  const inspected = {
    name: 'Rig_R15',
    kind: 'motor6d',
    rootPart: 'HumanoidRootPart',
    parts: r15.parts.map((p) => ({ name: p.name, size: p.size, worldCFrame: { cframe12: p.worldCFrame.cframe12 } })),
    joints: r15.joints.map((j) => ({ name: j.name, part0: j.part0, part1: j.part1, c0: { cframe12: j.c0.cframe12 }, c1: { cframe12: j.c1.cframe12 } })),
    humanoid: { rigType: 'R15', hipHeight: 2.0 },
  };
  const norm = normalizeRigSpec(inspected);
  assert.equal(norm.rigType, 'R15');
  assert.equal(norm.hipHeight, 2.0);
  const ik = solveRigIK({ rigSpec: inspected, chain: ['RightUpperArm', 'RightLowerArm', 'RightHand'], target: [1.5, 4.8, -1.0] });
  assert.equal(ik.ok, true);
  assert.equal(ik.fkVerification.exactMatch, true, JSON.stringify(ik.fkVerification));

  const inspectedMissingHead = {
    ...inspected,
    parts: inspected.parts.filter((p) => p.name !== 'Head'),
    joints: inspected.joints.filter((j) => j.part1 !== 'Head'),
  };
  const cert = verifyRigCertificate(inspectedMissingHead);
  assert.equal(cert.status, 'REFUTED');
  assert.equal(cert.obligations.find((o) => o.id === 'RIG_STANDARD_SCHEMA').status, 'FAIL');
});

test('closed-loop IK->FK matches across analytical, FABRIK, CCD, and DLS (B11, B15)', () => {
  const cases = [
    { preset: 'r15', limb: 'right_arm', target: [1.5, 4.8, -1.0], pole: [2.2, 4.8, 0.5] },
    { preset: 'quadruped', limb: 'front_left', target: [-0.75, 3.6, -1.8], pole: [-0.75, 3.6, -0.5] },
    { preset: 'winged_creature', limb: 'left_wing', target: [-6.0, 6.2, 0.5], pole: [-4.0, 7.5, -0.5] },
    { preset: 'skinned_bone', limb: 'right_arm', target: [1.5, 4.8, -1.0], pole: [2.0, 4.8, 0.5] },
  ];

  for (const c of cases) {
    const spec = buildRigBlueprint({ preset: c.preset }).rigSpec;
    for (const solver of ['auto', 'fabrik', 'ccd', 'dls']) {
      const sol = solveRigIK({ rigSpec: spec, limb: c.limb, target: c.target, pole: c.pole, solver, maxIterations: 80, tolerance: 1e-4 });
      assert.equal(sol.ok, true, `${c.preset}/${c.limb}/${solver}: ${sol.error}`);
      assert.ok(sol.fkVerification && sol.fkVerification.fkErrorPos < 2e-3, `${c.preset}/${c.limb}/${solver} fkErr=${sol.fkVerification && sol.fkVerification.fkErrorPos}`);
    }
  }

  const r15 = buildRigBlueprint({ preset: 'r15' }).rigSpec;
  const exact = solveRigIK({ rigSpec: r15, limb: 'right_arm', target: [1.5, 4.8, -1.0], pole: [2.2, 4.8, 0.5], solver: 'auto' });
  assert.ok(exact.fkVerification.fkErrorPos < 1e-4, `analytical fkErr=${exact.fkVerification.fkErrorPos}`);

  const fabSing = solveFabrik({ positions: [[0, 0, 0], [0, 1, 0], [0, 2, 0]], target: [0, -1, 0], tolerance: 1e-4 });
  assert.equal(fabSing.converged, true);
  assert.ok(fabSing.residualPos <= 1e-4);

  const dlsSing = solveDlsIK({ positions: [[0, 0, 0], [0, 1, 0], [0, 2, 0]], target: [0, -1, 0], tolerance: 1e-4, maxIterations: 120 });
  assert.equal(dlsSing.converged, true);
  assert.ok(dlsSing.residualPos <= 1e-4);
});

test('Euler unwrapping, RDP compression (B12), order-independent retargeting (B13), and sparse sampling (B14)', () => {
  const spinAnim = generateAnimation({
    customKeyframes: [
      { time: 0, poses: { Head: { eulerXYZ: [0, 0, 2.967] } } },
      { time: 0.5, poses: { Head: { eulerXYZ: [0, 0, -2.967] } } },
    ],
    duration: 0.5,
    loop: false,
  });
  const zKeys = spinAnim.curveAnimation.tracks.Head.rotation.Z;
  assert.ok(Math.abs(zKeys[1].value - zKeys[0].value) < 0.36);
  const spinCert = verifyAnimationCertificate(spinAnim);
  assert.equal(spinCert.status, 'CERTIFIED', JSON.stringify(spinCert.obligations));

  const flatFull = generateAnimation({
    customKeyframes: Array.from({ length: 11 }, (_, idx) => ({
      time: idx * 0.1,
      poses: { Head: { position: [0, idx * 0.1, 0], eulerXYZ: [0, 0, 0], easingStyle: 'Linear' } },
    })),
    duration: 1.0,
    loop: false,
  });
  const flatRdp = generateAnimation({
    customKeyframes: Array.from({ length: 11 }, (_, idx) => ({
      time: idx * 0.1,
      poses: { Head: { position: [0, idx * 0.1, 0], eulerXYZ: [0, 0, 0], easingStyle: 'Linear' } },
    })),
    duration: 1.0,
    loop: false,
    optimizeTolerance: 1e-3,
  });
  assert.equal(flatFull.curveAnimation.tracks.Head.position.Y.length, 11);
  assert.ok(flatRdp.curveAnimation.tracks.Head.position.Y.length < 5);
  assert.ok(Math.abs(evaluateFloatCurve(flatRdp.curveAnimation.tracks.Head.position.Y, 0.5) - 0.5) <= 1e-3);

  // Order-independent retargeting + non-zero rest-pose conjugation + R6 hip scaling
  const customA = generateAnimation({
    customKeyframes: [
      { time: 0, poses: { UpperTorso: { eulerXYZ: [0.5, 0, 0] }, LowerTorso: { eulerXYZ: [0.3, 0, 0] } } },
      { time: 0.5, poses: { UpperTorso: { eulerXYZ: [0.5, 0, 0] }, LowerTorso: { eulerXYZ: [0.3, 0, 0] } } },
    ],
    duration: 0.5,
    loop: true,
    rigType: 'R15',
  });
  const customB = generateAnimation({
    customKeyframes: [
      { time: 0, poses: { LowerTorso: { eulerXYZ: [0.3, 0, 0] }, UpperTorso: { eulerXYZ: [0.5, 0, 0] } } },
      { time: 0.5, poses: { LowerTorso: { eulerXYZ: [0.3, 0, 0] }, UpperTorso: { eulerXYZ: [0.5, 0, 0] } } },
    ],
    duration: 0.5,
    loop: true,
    rigType: 'R15',
  });
  const retA = retargetAnimation({ animation: customA, targetRigType: 'R6' });
  const retB = retargetAnimation({ animation: customB, targetRigType: 'R6' });
  const diff = quatAngleBetween(
    retA.keyframeSequence.keyframes[0].poses.RootJoint.quaternion,
    retB.keyframeSequence.keyframes[0].poses.RootJoint.quaternion
  );
  assert.ok(diff < 1e-9, `order diff=${diff}`);

  const r15Rig = buildRigBlueprint({ preset: 'r15', scale: 1 }).rigSpec;
  const r6Big = buildRigBlueprint({ preset: 'r6', scale: 2 }).rigSpec;
  const walkR15 = generateAnimation({ preset: 'walk', rigType: 'R15' });
  const scaledRet = retargetAnimation({ animation: walkR15, sourceRig: r15Rig, targetRig: r6Big, targetRigType: 'R6' });
  assert.ok(scaledRet.hipScale > 1.5, `expected R6 hipScale > 1.5, got ${scaledRet.hipScale}`);

  // Sparse sampling interpolates Head across frames 0 -> 1.0 even though frame 0.5 omits Head
  const sparse = generateAnimation({
    customKeyframes: [
      { time: 0, poses: { Head: { eulerXYZ: [0, 0, 0], easingStyle: 'Linear' }, LeftUpperArm: { eulerXYZ: [0, 0, 0] } } },
      { time: 0.5, poses: { LeftUpperArm: { eulerXYZ: [1.0, 0, 0] } } },
      { time: 1.0, poses: { Head: { eulerXYZ: [1.0, 0, 0], easingStyle: 'Linear' }, LeftUpperArm: { eulerXYZ: [0, 0, 0] } } },
    ],
    duration: 1.0,
    loop: false,
  });
  const midSample = sampleAnimationAtTime(sparse, 0.25);
  assert.ok(Math.abs(midSample.poses.Head.eulerXYZ[0] - 0.25) < 1e-3, `headAt025=${midSample.poses.Head.eulerXYZ[0]}`);
});

test('independent-checker has zero local imports, achieves T0_DUAL_KERNEL_PROVED, and detects certificate tampering', () => {
  const indepSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'independent-checker.js'), 'utf8');
  assert.equal(/\brequire\s*\(/.test(indepSrc), false, 'independent-checker must have zero require() imports');

  const r15 = buildRigBlueprint({ preset: 'r15', includeRagdoll: true, includeIK: true }).rigSpec;
  const rigCert = verifyRigCertificate(r15);
  assert.equal(rigCert.verificationTier, 'T0_DUAL_KERNEL_PROVED');
  assert.equal(independentCheckRig(r15).ok, true);

  const replayOk = verifyCertificateReplay(rigCert, r15);
  assert.equal(replayOk.ok, true);
  assert.equal(replayOk.tampered, false);

  const tamperedRig = JSON.parse(JSON.stringify(r15));
  tamperedRig.parts[0].worldCFrame.cframe12[0] += 0.25;
  const replayBad = verifyCertificateReplay(rigCert, tamperedRig);
  assert.equal(replayBad.ok, false);
  assert.equal(replayBad.tampered, true);

  const walk = generateAnimation({ preset: 'walk' });
  const animCert = verifyAnimationCertificate(walk, { rigSpec: r15 });
  assert.equal(animCert.verificationTier, 'T0_DUAL_KERNEL_PROVED');
  assert.equal(independentCheckAnimation(walk, { rigSpec: r15 }).ok, true);

  const dagCert = verifyDagCertificate([{ id: 'a' }, { id: 'b' }], [{ from: 'a', to: 'b' }]);
  assert.equal(dagCert.verificationTier, 'T0_DUAL_KERNEL_PROVED');
  assert.equal(independentCheckDag([{ id: 'a' }, { id: 'b' }], [{ from: 'a', to: 'b' }]).ok, true);

  const luauCert = verifyLuauCertificate('local x = `hi {1 + 2}`\n', { scriptType: 'Script' });
  assert.equal(luauCert.verificationTier, 'T1_STATIC_CHECKED');
  assert.equal(independentCheckLuauBalance('local x = `hi {1 + 2}`\n').ok, true);
});

test('Relay auto-promotes to Primary after Primary dies (B16), roblox://status stays live (B19), and PromptJobManager never orphans active jobs (B17)', async () => {
  const primRt = await createRuntime({ workspaceRoot: os.tmpdir(), bridgePort: 0, enableRelay: false });
  const port = primRt.bridge.port;
  primRt.bridge._touchStudio({ placeId: 555, placeName: 'LiveArena' });
  const relRt = await createRuntime({ workspaceRoot: os.tmpdir(), bridgePort: port, enableRelay: true });

  try {
    assert.equal(relRt.bridge.state, 'relay');
    const resRead = await relRt.server.handleMessage({ jsonrpc: '2.0', id: 1, method: 'resources/read', params: { uri: 'roblox://status' } });
    const statusJson = JSON.parse(resRead.result.contents[0].text);
    assert.equal(statusJson.bridge.studioConnected, true);

    await primRt.bridge.close();
    const afterDeath = await relRt.bridge.sendCommand('get_tree', {}, 1000);
    assert.equal(relRt.bridge.state, 'listening');
    assert.equal(afterDeath.promotedToPrimary, true);
    assert.ok(relRt.bridge.metrics.relayFailovers >= 1);
  } finally {
    await relRt.bridge.close();
    await primRt.bridge.close();
  }

  const pm = new PromptJobManager({ workspaceRoot: os.tmpdir(), maxJobs: 2 });
  try {
    const active = pm.submitPrompt({
      prompt: 'long',
      agent: 'node',
      customCommand: { bin: process.execPath, args: ['-e', 'setTimeout(()=>{}, 5000)'] },
    });
    pm.submitPrompt({ prompt: 'q1', agent: 'mcp-inbox' });
    pm.submitPrompt({ prompt: 'q2', agent: 'mcp-inbox' });
    assert.equal(pm.jobs.size, pm.order.length);
    assert.equal(pm.order.includes(active.job.id), true);
    assert.equal(pm.jobs.has(active.job.id), true);
  } finally {
    pm.shutdown();
  }

  // Silence unused lint check for v3Dist import
  assert.equal(v3Dist([0, 0, 0], [3, 4, 0]), 5);
});
