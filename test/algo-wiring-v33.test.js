'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const {
  projectToSO3,
  analyzeCubicHermiteExtrema,
  quatFromEulerXYZ,
  quatToEulerXYZ,
  unwrapEulerSequence,
  mat3OrthoError,
  mat3Det,
  cframeFromEulerXYZ,
  solveDlsIK,
  v3Normalize,
  v3Sub,
  v3AngleBetween,
} = require('../lib/math-kernel');
const { buildRigBlueprint, solveRigIK } = require('../lib/rigging-engine');
const { ANIMATION_PRESET_NAMES, generateAnimation, sampleAnimationAtTime } = require('../lib/animation-engine');
const {
  ASSET_PRESET_NAMES,
  ASSET_STYLES,
  buildAssetBlueprint,
  computeOrientedHalfHeight,
  verifyAssetBlueprint,
} = require('../lib/asset-engine');
const { analyzeLuau } = require('../lib/luau-analyzer');
const {
  verifyLuauCertificate,
  verifyRigCertificate,
  verifyAnimationCertificate,
  verifyAssetCertificate,
  verifyBundleCertificate,
  compareChallengeSolution,
  verifyCertificateReplay,
  repairArtifact,
} = require('../lib/formal-verifier');
const {
  independentCheckRig,
  independentCheckAnimation,
  independentCheckAsset,
} = require('../lib/independent-checker');
const { StudioBridge } = require('../lib/studio-bridge');
const { PromptJobManager } = require('../lib/agent-prompt-runner');
const { createRuntime } = require('../index');

function postJson(port, reqPath, body) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method: 'POST',
        path: reqPath,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({ status: res.statusCode, json: text ? JSON.parse(text) : {} });
        });
      }
    );
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

test('verificationTier soundness distinguishes single-kernel, dual-kernel, and external static checks', () => {
  const r15 = buildRigBlueprint({ preset: 'r15' }).rigSpec;
  assert.equal(verifyRigCertificate(r15, { dualKernel: true }).verificationTier, 'T0_DUAL_KERNEL_PROVED');
  assert.equal(verifyRigCertificate(r15, { dualKernel: false }).verificationTier, 'T1_SINGLE_KERNEL_PROVED');

  const sw = buildAssetBlueprint({ preset: 'sword' });
  assert.equal(verifyAssetCertificate(sw.assetSpec, { dualKernel: true }).verificationTier, 'T0_DUAL_KERNEL_PROVED');
  assert.equal(verifyAssetCertificate(sw.assetSpec, { dualKernel: false }).verificationTier, 'T1_SINGLE_KERNEL_PROVED');
  assert.equal(verifyAssetCertificate(sw.assetSpec, { luauSource: sw.luauBuilder }).verificationTier, 'T1_STATIC_CHECKED');
});

test('independentCheckRig reports root_has_parent on acyclic chain A -> Root and keeps zero require imports', () => {
  const indepSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'independent-checker.js'), 'utf8');
  assert.equal(/\brequire\s*\(/.test(indepSrc), false);

  const badRootRig = {
    preset: 'custom',
    rigType: 'Custom',
    kind: 'motor6d',
    rootPart: 'B',
    parts: [
      { name: 'A', size: [1, 1, 1], worldCFrame: { cframe12: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1] } },
      { name: 'B', size: [1, 1, 1], worldCFrame: { cframe12: [0, 2, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1] } },
    ],
    joints: [
      {
        name: 'J',
        part0: 'A',
        part1: 'B',
        c0: { cframe12: [0, 1, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1] },
        c1: { cframe12: [0, -1, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1] },
      },
    ],
  };
  const indep = independentCheckRig(badRootRig);
  assert.equal(indep.ok, false);
  assert.ok(indep.failures.includes('root_has_parent:B'), JSON.stringify(indep.failures));
});

test('verifyCertificateReplay preserves verificationConfig across luau, rig, asset, and spec_comparator', () => {
  const cleanLuau = '--!strict\nlocal x = 1\nreturn x\n';
  const strictCert = verifyLuauCertificate(cleanLuau, { scriptType: 'ModuleScript', strictNoPlaceholders: true });
  const rLuau = verifyCertificateReplay(strictCert, cleanLuau);
  assert.equal(rLuau.ok, true);
  assert.equal(rLuau.tampered, false);
  assert.equal(verifyCertificateReplay(strictCert, cleanLuau + '-- tamper\n').tampered, true);

  const r15 = buildRigBlueprint({ preset: 'r15' }).rigSpec;
  const noDualRig = verifyRigCertificate(r15, { dualKernel: false });
  const rRig = verifyCertificateReplay(noDualRig, r15);
  assert.equal(rRig.ok, true);
  assert.equal(rRig.tampered, false);

  const sw = buildAssetBlueprint({ preset: 'sword' });
  const assetCertNoLuau = verifyAssetCertificate(sw.assetSpec);
  assert.equal(verifyCertificateReplay(assetCertNoLuau, sw.assetSpec).ok, true);
  const assetCertWithLuau = verifyAssetCertificate(sw.assetSpec, { luauSource: sw.luauBuilder });
  assert.equal(verifyCertificateReplay(assetCertWithLuau, { assetSpec: sw.assetSpec, luauSource: sw.luauBuilder }).ok, true);
  assert.equal(verifyCertificateReplay(assetCertWithLuau, { assetSpec: sw.assetSpec, luauSource: sw.luauBuilder + '-- mod\n' }).tampered, true);

  const compPayload = { kind: 'rig', challenge: { preset: 'r15' }, solution: r15 };
  const compCert = compareChallengeSolution(compPayload);
  assert.equal(verifyCertificateReplay(compCert, compPayload).ok, true);
  assert.equal(verifyCertificateReplay(compCert, { ...compPayload, challenge: { preset: 'r6' } }).tampered, true);
});

test('Roblox Cylinder axis/support-height, asset referential integrity, comparator, and bundle provenance', () => {
  const blaster = buildAssetBlueprint({ preset: 'sci_fi_blaster' }).assetSpec;
  const barrel = blaster.parts.find((p) => p.name === 'Barrel');
  assert.deepEqual(barrel.size, [1.9, 0.38, 0.38]);

  const campfire = buildAssetBlueprint({ preset: 'campfire' }).assetSpec;
  const ember = campfire.parts.find((p) => p.name === 'EmberCore');
  assert.deepEqual(ember.size, [0.45, 2.2, 2.2]);

  // 45-degree tilted cylinder: exact support height vs loose oriented bounding box
  const tiltedCf = cframeFromEulerXYZ([0, 0, 0], 0, 0, Math.PI / 4);
  const cylH = computeOrientedHalfHeight([4, 2, 2], tiltedCf.rot, 'Cylinder');
  const boxH = computeOrientedHalfHeight([4, 2, 2], tiltedCf.rot, 'Block');
  assert.ok(Math.abs(cylH - (Math.SQRT1_2 * 2 + Math.SQRT1_2 * 1)) < 1e-6);
  assert.equal(cylH, boxH); // At 45 deg in XY plane both equal 3*sqrt(2)/2; check 30 deg diagonal in X/Y/Z
  const diagCf = cframeFromEulerXYZ([0, 0, 0], Math.PI / 4, 0, Math.PI / 4);
  assert.ok(computeOrientedHalfHeight([4, 2, 2], diagCf.rot, 'Cylinder') < computeOrientedHalfHeight([4, 2, 2], diagCf.rot, 'Block') - 0.1);

  const obby = buildAssetBlueprint({ preset: 'obby_stage' });
  assert.equal((obby.luauBuilder.match(/game:GetService\("CollectionService"\)/g) || []).length, 1);

  const broken = JSON.parse(JSON.stringify(buildAssetBlueprint({ preset: 'sword' }).assetSpec));
  broken.welds.push({ name: 'BadWeld', part0: 'Handle', part1: 'GhostPart' });
  broken.effects.push({ className: 'PointLight', name: 'GhostLight', parent: 'GhostPart', properties: {} });
  assert.equal(verifyAssetBlueprint(broken).ok, false);
  assert.equal(independentCheckAsset(broken).ok, false);

  for (const preset of ASSET_PRESET_NAMES) {
    for (const style of ASSET_STYLES) {
      const bp = buildAssetBlueprint({ preset, style });
      assert.equal(independentCheckAsset(bp.assetSpec).ok, true, `${preset}/${style}`);
    }
  }

  const sw = buildAssetBlueprint({ preset: 'sword', style: 'fantasy', scale: 1.5 });
  const assetComp = compareChallengeSolution({
    kind: 'asset',
    challenge: { preset: 'sword', style: 'fantasy', scale: 1.5, requiredParts: ['Handle', 'Blade'], requiredEffects: ['Trail'] },
    solution: sw.assetSpec,
    luauSource: sw.luauBuilder,
  });
  assert.equal(assetComp.status, 'CERTIFIED', JSON.stringify(assetComp.obligations));

  const bundle = verifyBundleCertificate({
    assets: [{ name: 'hero_sword', assetSpec: sw.assetSpec, luauSource: sw.luauBuilder }],
    rigs: [{ name: 'r15', rigSpec: buildRigBlueprint({ preset: 'r15' }).rigSpec }],
  });
  assert.equal(bundle.status, 'CERTIFIED');
  assert.ok(Array.isArray(bundle.assumptionProvenance['secondary_kernel:independent_asset_v1']));
  assert.deepEqual(bundle.assumptionProvenance['secondary_kernel:independent_asset_v1'], ['asset:hero_sword']);
});

test('dual-branch Euler unwrap, LM DLS cone IK, CCD cone limit, curve-only sampling, and analytical cubic extrema', () => {
  const eA = quatToEulerXYZ(quatFromEulerXYZ(0.1, 1.55, 0.2));
  const eB = quatToEulerXYZ(quatFromEulerXYZ(0.1, 1.59, 0.2));
  const unwrapped = unwrapEulerSequence([eA, eB]);
  const jump = Math.hypot(
    unwrapped[1][0] - unwrapped[0][0],
    unwrapped[1][1] - unwrapped[0][1],
    unwrapped[1][2] - unwrapped[0][2]
  );
  assert.ok(jump < 0.1, `expected smooth dual-branch unwrap, got jump=${jump}`);

  // Infeasible cone bound (maxJointAngleRad=0.45): theoretical minimum distance from root = 5.2665 > target distance 3.5355
  const pts4 = [[0, 0, 0], [0, 1.5, 0], [0, 3.0, 0], [0, 4.5, 0], [0, 6.0, 0]];
  const dlsTight = solveDlsIK({
    positions: pts4,
    target: [2.5, 2.0, 1.5],
    damping: 0.01,
    maxIterations: 60,
    maxJointAngleRad: 0.45,
  });
  assert.ok(dlsTight.residualPos < 2.0, `dlsTight regressed vs theoretical gap 1.731: ${dlsTight.residualPos}`);
  assert.ok(dlsTight.maxLengthDrift < 1e-6);

  // Reachable cone bound (maxJointAngleRad=0.9): converges cleanly to < 1e-4
  const dlsCone = solveDlsIK({
    positions: pts4,
    target: [2.5, 2.0, 1.5],
    damping: 0.01,
    maxIterations: 60,
    maxJointAngleRad: 0.9,
  });
  assert.equal(dlsCone.converged, true, `dlsCone did not converge: ${dlsCone.residualPos}`);
  assert.ok(dlsCone.residualPos < 1e-4, `dlsCone residual too high: ${dlsCone.residualPos}`);
  assert.ok(dlsCone.maxLengthDrift < 1e-6);

  const r15 = buildRigBlueprint({ preset: 'r15' }).rigSpec;
  const ccdRes = solveRigIK({
    rigSpec: r15,
    limb: 'right_arm',
    target: [0.5, 5.2, -1.2],
    pole: [1.5, 4.5, 2.0],
    solver: 'ccd',
    maxJointAngleRad: 0.35,
    maxIterations: 60,
  });
  const cp = ccdRes.positions;
  const bendAngle = v3AngleBetween(v3Normalize(v3Sub(cp[1], cp[0])), v3Normalize(v3Sub(cp[2], cp[1])));
  assert.ok(bendAngle <= 0.35 + 1e-3, `CCD violated maxJointAngleRad: ${bendAngle}`);

  const curveOnly = generateAnimation({ preset: 'walk', format: 'curve' });
  const sampled = sampleAnimationAtTime(curveOnly, 0.25);
  assert.equal(sampled.ok, true);
  assert.equal(sampled.source, 'curveAnimation');
  assert.ok(sampled.poses.LowerTorso);

  const ext = analyzeCubicHermiteExtrema(0, 40 * 0.0625, 0, -40 * 0.0625);
  assert.ok(ext.overshoot > 0.5, `expected overshoot > 0.5, got ${ext.overshoot}`);

  const badWalk = JSON.parse(JSON.stringify(generateAnimation({ preset: 'walk' })));
  badWalk.curveAnimation.tracks.LowerTorso.position.Y[0].rightTangent = 40;
  badWalk.curveAnimation.tracks.LowerTorso.position.Y[1].leftTangent = -40;
  const badIndep = independentCheckAnimation(badWalk);
  assert.equal(badIndep.ok, false);
  assert.ok(badIndep.failures.some((f) => f.startsWith('ca_cubic_overshoot:')));

  for (const preset of ANIMATION_PRESET_NAMES) {
    const a = generateAnimation({ preset });
    assert.equal(verifyAnimationCertificate(a).status, 'CERTIFIED', `${preset} failed certification`);
  }
});

test('Luau analyzer handles anonymous/table wrappers, multiline type aliases, and parenthesized infinite loops', () => {
  const pcallAnon = '--!strict\nlocal ds = game:GetService("DataStoreService"):GetDataStore("S")\nlocal safeRun = function(fn)\n\treturn pcall(fn)\nend\nsafeRun(function()\n\treturn ds:GetAsync("k")\nend)\n';
  assert.equal(analyzeLuau(pcallAnon, { scriptType: 'Script' }).counts.warnings, 0);

  const modPcall = '--!strict\nlocal M = {}\nlocal ds = game:GetService("DataStoreService"):GetDataStore("D")\nfunction M.safe(fn) return pcall(fn) end\nM.safe(function() return ds:GetAsync("a") end)\nreturn M\n';
  assert.equal(analyzeLuau(modPcall, { scriptType: 'ModuleScript' }).counts.warnings, 0);

  const valAnon = '--!strict\nlocal re = game:GetService("ReplicatedStorage"):WaitForChild("RE")\nlocal check = function(v) return typeof(v) == "string" end\nre.OnServerEvent:Connect(function(p, x)\n\tif not check(x) then return end\n\tprint(x)\nend)\n';
  assert.equal(analyzeLuau(valAnon, { scriptType: 'Script' }).counts.warnings, 0);

  const multiType = '--!strict\nlocal re = game:GetService("ReplicatedStorage"):WaitForChild("RE")\nre.OnServerEvent:Connect(function(p, x)\n\ttype T =\n\t\ttypeof(x)\n\tprint(x)\nend)\n';
  assert.ok(analyzeLuau(multiType, { scriptType: 'Script' }).issues.some((i) => i.code === 'UNVALIDATED_REMOTE_EVENT'));

  for (const loopSrc of [
    'while (true) do\n\tlocal x = 1\nend\n',
    'while not false do\n\tlocal x = 1\nend\n',
    'repeat\n\tlocal x = 1\nuntil (false)\n',
  ]) {
    assert.ok(
      analyzeLuau(loopSrc, { scriptType: 'Script' }).issues.some((i) => i.code === 'INFINITE_LOOP_NO_YIELD'),
      `loop not caught: ${loopSrc}`
    );
  }
});

test('repairArtifact and certify_artifact autoRepair heal rig, animation, asset, and Luau defects into CERTIFIED', async () => {
  // 1. Rig: broken SO(3) + broken seam + invalid ragdoll limit
  const badRig = buildRigBlueprint({ preset: 'r15', includeRagdoll: true }).rigSpec;
  badRig.parts[1].worldCFrame.cframe12[3] = 2.0; // shear/scale
  badRig.joints[0].c1.cframe12[0] += 0.75;
  badRig.ragdollConstraints[0].upperAngle = 250;
  assert.equal(verifyRigCertificate(badRig).status, 'REFUTED');
  const repRig = repairArtifact({ kind: 'rig', artifact: badRig });
  assert.equal(repRig.ok, true, JSON.stringify(repRig.afterCertificate.obligations));
  assert.equal(repRig.afterCertificate.verificationTier, 'T0_DUAL_KERNEL_PROVED');

  const proj = projectToSO3([2, 0.3, 0, 0, 1.5, 0, 0, 0, 0.7]);
  assert.ok(mat3OrthoError(proj) < 1e-12);
  assert.ok(Math.abs(mat3Det(proj) - 1) < 1e-12);

  // 2. Animation: non-unit quaternion + open loop + huge curve tangent overshoot
  const badAnim = generateAnimation({ preset: 'walk' });
  badAnim.keyframeSequence.keyframes[0].poses.LowerTorso.quaternion = [2, 0, 0, 0];
  badAnim.keyframeSequence.keyframes[badAnim.keyframeSequence.keyframes.length - 1].poses.LowerTorso.position = [0, 5, 0];
  badAnim.curveAnimation.tracks.LowerTorso.position.Y[0].rightTangent = 40;
  assert.equal(verifyAnimationCertificate(badAnim).status, 'REFUTED');
  const repAnim = repairArtifact({ kind: 'animation', artifact: badAnim });
  assert.equal(repAnim.ok, true, JSON.stringify(repAnim.afterCertificate.obligations));

  // 3. Asset: floating + non-circular cylinder + dangling weld + disconnected part
  const badAsset = buildAssetBlueprint({ preset: 'sci_fi_blaster' }).assetSpec;
  const brl = badAsset.parts.find((p) => p.name === 'Barrel');
  brl.size = [1.9, 0.4, 0.8];
  badAsset.parts.forEach((p) => { p.cframe12[1] += 3; });
  badAsset.welds.push({ name: 'BadWeld', part0: 'Handle', part1: 'Ghost' });
  badAsset.parts.push({
    name: 'LooseFin',
    className: 'Part',
    shape: 'Block',
    size: [0.2, 0.2, 0.2],
    position: [0, 4, 0],
    cframe12: [0, 4, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1],
    material: 'Metal',
    color: [100, 100, 100],
    transparency: 0,
    reflectance: 0,
    canCollide: true,
    anchored: false,
    tags: [],
    attributes: {},
  });
  assert.equal(verifyAssetCertificate(badAsset).status, 'REFUTED');
  const repAsset = repairArtifact({ kind: 'asset', artifact: badAsset });
  assert.equal(repAsset.ok, true, JSON.stringify(repAsset.afterCertificate.obligations));

  // 4. Luau: deprecated wait() + Instance.new(..., parent) + missing module return via certify_artifact MCP tool
  const rt = await createRuntime({ workspaceRoot: os.tmpdir(), bridgeDisabled: true });
  try {
    const res = await rt.server.handleMessage({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'certify_artifact',
        arguments: {
          kind: 'luau',
          scriptType: 'ModuleScript',
          source: '--!strict\nlocal p = Instance.new("Part", workspace)\nwait(0.1)\n',
          autoRepair: true,
        },
      },
    });
    const payload = JSON.parse(res.result.content[0].text);
    assert.equal(payload.ok, true, JSON.stringify(payload.repair && payload.repair.afterCertificate));
    assert.equal(payload.status, 'REFUTED');
    assert.equal(payload.afterCertificate.status, 'CERTIFIED');
    assert.match(payload.repair.artifact, /task\.wait\(0\.1\)/);
  } finally {
    await rt.bridge.close();
  }
});

test('--readonly blocks mutating /relay/command actions while allowing read-only queries, and plugin upgrades pass Luau check', async () => {
  const bridge = new StudioBridge({ port: 0, enableRelay: false });
  bridge.setPromptManager(new PromptJobManager({ readonly: true }));
  await bridge.start();
  try {
    for (const bad of [
      { action: 'run_luau', params: { code: 'print(1)' } },
      { action: 'write_script', params: { path: 'ServerScriptService/A', source: '' } },
      { action: 'selection', params: { action: 'set', paths: ['Workspace'] } },
      { action: 'playtest', params: { action: 'start_play' } },
      { action: 'attributes', params: { action: 'set', path: 'Workspace' } },
      { action: 'tags', params: { action: 'add_tag', path: 'Workspace', tag: 'X' } },
    ]) {
      const r = await postJson(bridge.port, '/relay/command', bad);
      assert.equal(r.status, 403, `${bad.action} should be 403`);
    }

    // Read-only commands pass the readonly gate (502 only because Studio plugin is not connected)
    const okRead = await postJson(bridge.port, '/relay/command', { action: 'get_tree', params: { path: 'game' } });
    assert.equal(okRead.status, 502);
    const okSelGet = await postJson(bridge.port, '/relay/command', { action: 'selection', params: { action: 'get' } });
    assert.equal(okSelGet.status, 502);
  } finally {
    await bridge.close();
  }

  // Relay auto-failover seamless fallthrough in studio_prompt_run / studio_prompt_inbox / studio_prompt_reply
  const primRt = await createRuntime({ workspaceRoot: os.tmpdir(), bridgePort: 0, enableRelay: false });
  const port = primRt.bridge.port;
  const relRt = await createRuntime({ workspaceRoot: os.tmpdir(), bridgePort: port, enableRelay: true });
  try {
    assert.equal(relRt.bridge.state, 'relay');
    await primRt.bridge.close();
    const runRes = await relRt.server.handleMessage({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'studio_prompt_run',
        arguments: { prompt: 'hello failover', agent: 'mcp-inbox', includeContext: false },
      },
    });
    const runPayload = JSON.parse(runRes.result.content[0].text);
    assert.equal(runPayload.ok, true);
    assert.equal(runPayload.promotedToPrimary, true);
    assert.equal(relRt.bridge.state, 'listening');
    assert.ok(runPayload.job && runPayload.job.id);
  } finally {
    await relRt.bridge.close();
    await primRt.bridge.close();
  }

  const lua = fs.readFileSync(path.join(__dirname, '..', 'plugin', 'RobloxStudioMCP.lua'), 'utf8');
  assert.match(lua, /AnimationClipProvider:RegisterAnimationClip/);
  assert.match(lua, /RightVector\.Y/);
  const check = analyzeLuau(lua, { scriptType: 'Script' });
  assert.equal(check.counts.errors, 0, JSON.stringify(check.issues));
});
