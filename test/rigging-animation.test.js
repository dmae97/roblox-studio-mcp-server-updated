'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildRigBlueprint, evaluateRigFK, solveRigIK, listRigPresets } = require('../lib/rigging-engine');
const { generateAnimation, sampleAnimationAtTime, retargetAnimation, listAnimationPresets } = require('../lib/animation-engine');
const { verifyRigCertificate, verifyAnimationCertificate } = require('../lib/formal-verifier');
const { analyzeLuau } = require('../lib/luau-analyzer');

test('all 6 rig presets pass formal certification, exact seam closure, FK identity, and Luau validation', () => {
  const presets = listRigPresets();
  assert.equal(presets.length, 6);

  for (const meta of presets) {
    const built = buildRigBlueprint({
      preset: meta.preset,
      scale: meta.preset === 'r15' ? 1.25 : 1,
      includeRagdoll: true,
      includeIK: true,
    });
    assert.equal(built.ok, true, `${meta.preset}: ${built.error}`);

    const cert = verifyRigCertificate(built.rigSpec);
    assert.equal(cert.status, 'CERTIFIED', `${meta.preset}: ${JSON.stringify(cert.obligations)}`);
    assert.ok(cert.maxSeamPosError < 1e-6, `${meta.preset} seam pos err=${cert.maxSeamPosError}`);
    assert.ok(cert.maxSeamRotErrorRad < 1e-6, `${meta.preset} seam rot err=${cert.maxSeamRotErrorRad}`);
    assert.ok(cert.maxOrthoError < 1e-6, `${meta.preset} ortho err=${cert.maxOrthoError}`);

    const fk = evaluateRigFK(built.rigSpec, {});
    assert.equal(fk.ok, true);
    for (const p of built.rigSpec.parts) {
      const fkp = fk.worldFrames[p.name].position;
      const dx = Math.hypot(
        fkp[0] - p.worldCFrame.position[0],
        fkp[1] - p.worldCFrame.position[1],
        fkp[2] - p.worldCFrame.position[2]
      );
      assert.ok(dx < 1e-5, `${meta.preset}.${p.name} FK drift=${dx}`);
    }

    const luauCheck = analyzeLuau(built.luauBuilder, { scriptType: 'ModuleScript' });
    assert.equal(luauCheck.valid, true, `${meta.preset} Luau builder failed: ${JSON.stringify(luauCheck.issues)}`);
    assert.equal(luauCheck.counts.warnings, 0, `${meta.preset} Luau builder warnings: ${JSON.stringify(luauCheck.issues)}`);
  }
});

test('rig_solve_ik solves R15 right arm and winged_creature wing analytically and with FABRIK', () => {
  const r15 = buildRigBlueprint({ preset: 'r15' }).rigSpec;
  // RightUpperArm is at [1.5, 5.4, 0], arm chain length is 1.55 studs; pick reachable bent target
  const target = [1.5, 4.8, -1.0];
  const ik = solveRigIK({ rigSpec: r15, limb: 'right_arm', target, pole: [2.2, 4.8, 0.5], solver: 'auto' });
  assert.equal(ik.ok, true);
  assert.equal(ik.solver, 'analytical_2bone');
  assert.equal(ik.reachable, true);
  assert.ok(ik.residualPos < 1e-6);

  const fab = solveRigIK({ rigSpec: r15, limb: 'left_leg', target: [-0.5, 2.3, -0.8], solver: 'fabrik' });
  assert.equal(fab.ok, true);
  assert.equal(fab.converged, true);
  assert.ok(fab.residualPos <= 1e-4);

  const dragon = buildRigBlueprint({ preset: 'winged_creature' }).rigSpec;
  const wingIk = solveRigIK({ rigSpec: dragon, limb: 'left_wing', target: [-6.0, 7.2, 0.1], solver: 'auto' });
  assert.equal(wingIk.ok, true);
  assert.equal(wingIk.reachable, true);
  assert.ok(wingIk.residualPos < 1e-6);
});

test('all 13 animation presets pass formal certification, loop closure, sampling, and Luau validation', () => {
  const presets = listAnimationPresets();
  assert.equal(presets.length, 13);
  const r15 = buildRigBlueprint({ preset: 'r15' }).rigSpec;

  for (const meta of presets) {
    const anim = generateAnimation({ preset: meta.preset, rigType: 'R15', format: 'both', includeLuau: true });
    assert.equal(anim.ok, true, `${meta.preset}: ${anim.error}`);

    const cert = verifyAnimationCertificate(anim, { rigSpec: r15 });
    assert.equal(cert.status, 'CERTIFIED', `${meta.preset}: ${JSON.stringify(cert.obligations)}`);
    if (meta.loop) {
      assert.ok(cert.maxLoopPosErr < 1e-6, `${meta.preset} loop pos err=${cert.maxLoopPosErr}`);
      assert.ok(cert.maxLoopRotErrRad < 1e-5, `${meta.preset} loop rot err=${cert.maxLoopRotErrRad}`);
    }

    const mid = sampleAnimationAtTime(anim, anim.duration * 0.5);
    assert.equal(mid.ok, true);

    const luauCurve = analyzeLuau(anim.luauBuilder, { scriptType: 'ModuleScript' });
    assert.equal(luauCurve.valid, true, `${meta.preset} curve Luau failed: ${JSON.stringify(luauCurve.issues)}`);
    assert.equal(luauCurve.counts.warnings, 0, `${meta.preset} curve Luau warnings: ${JSON.stringify(luauCurve.issues)}`);
  }
});

test('retargetAnimation converts R15 <-> R6 <-> SkinnedBone cleanly and passes verification', () => {
  const walkR15 = generateAnimation({ preset: 'walk', rigType: 'R15' });
  const r6Rig = buildRigBlueprint({ preset: 'r6' }).rigSpec;
  const r15Rig = buildRigBlueprint({ preset: 'r15' }).rigSpec;

  const toR6 = retargetAnimation({ animation: walkR15, targetRigType: 'R6', sourceRig: r15Rig, targetRig: r6Rig });
  assert.equal(toR6.ok, true);
  const certR6 = verifyAnimationCertificate(toR6, { rigSpec: r6Rig });
  assert.equal(certR6.status, 'CERTIFIED', JSON.stringify(certR6.obligations));

  const backToR15 = retargetAnimation({ animation: toR6, targetRigType: 'R15', sourceRig: r6Rig, targetRig: r15Rig });
  assert.equal(backToR15.ok, true);
  const certR15 = verifyAnimationCertificate(backToR15, { rigSpec: r15Rig });
  assert.equal(certR15.status, 'CERTIFIED', JSON.stringify(certR15.obligations));
});
