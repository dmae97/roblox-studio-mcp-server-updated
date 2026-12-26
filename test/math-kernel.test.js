'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  v3Dist,
  quatFromEulerXYZ,
  quatToEulerXYZ,
  quatToMat3,
  quatFromMat3,
  quatSlerp,
  quatAngleBetween,
  isUnitQuat,
  mat3OrthoError,
  isProperRotationMat3,
  cframeFromEulerXYZ,
  cframeMul,
  cframeInv,
  cframeLookAt,
  cframeResidual,
  evalEasing,
  cubicHermite,
  catmullRom,
  solveTwoBoneIK,
  solveFabrik,
  solveCcdIK,
  analyzeDirectedGraph,
  analyzeKinematicTree,
} = require('../lib/math-kernel');

test('quaternion, Euler XYZ, SO(3), and SE(3) CFrame round-trips stay accurate', () => {
  const samples = [
    [0, 0, 0],
    [0.35, -0.45, 0.25],
    [-1.1, 0.7, -0.8],
    [0.2, Math.PI / 2, 0.0],
    [-0.3, -Math.PI / 2, 0.0],
  ];
  for (const [rx, ry, rz] of samples) {
    const q = quatFromEulerXYZ(rx, ry, rz);
    assert.equal(isUnitQuat(q, 1e-10), true);
    const R = quatToMat3(q);
    assert.equal(isProperRotationMat3(R, 1e-10), true);
    assert.ok(mat3OrthoError(R) < 1e-10);
    const qBack = quatFromMat3(R);
    assert.ok(quatAngleBetween(q, qBack) < 1e-9);
    const eBack = quatToEulerXYZ(q);
    const qRe = quatFromEulerXYZ(eBack[0], eBack[1], eBack[2]);
    assert.ok(quatAngleBetween(q, qRe) < 1e-6);
  }

  const cf = cframeFromEulerXYZ([3, -4, 7.5], 0.4, -0.5, 0.9);
  const inv = cframeInv(cf);
  const prod = cframeMul(cf, inv);
  const res = cframeResidual(prod, { pos: [0, 0, 0], rot: [1, 0, 0, 0, 1, 0, 0, 0, 1] });
  assert.ok(res.posError < 1e-12);
  assert.ok(res.rotErrorRad < 1e-12);

  const look = cframeLookAt([0, 2, 5], [0, 2, 0]);
  assert.equal(isProperRotationMat3(look.rot, 1e-10), true);
});

test('SLERP shortest-arc, easing curves, Hermite, and Catmull-Rom satisfy boundary laws', () => {
  const qa = quatFromEulerXYZ(0, 0, 0);
  const qb = quatFromEulerXYZ(0, 1.2, 0);
  const qbNeg = [-qb[0], -qb[1], -qb[2], -qb[3]];
  const mid1 = quatSlerp(qa, qb, 0.5);
  const mid2 = quatSlerp(qa, qbNeg, 0.5);
  assert.ok(quatAngleBetween(mid1, mid2) < 1e-9);

  for (const style of ['Linear', 'Sine', 'Quad', 'Cubic', 'Quart', 'Quint', 'Exponential', 'Back', 'Bounce', 'Elastic']) {
    for (const dir of ['In', 'Out', 'InOut']) {
      assert.ok(Math.abs(evalEasing(0, style, dir)) < 1e-5, `${style}.${dir}(0)`);
      assert.ok(Math.abs(evalEasing(1, style, dir) - 1) < 1e-5, `${style}.${dir}(1)`);
    }
  }
  assert.ok(Math.abs(cubicHermite(2, 0, 10, 0, 0) - 2) < 1e-12);
  assert.ok(Math.abs(cubicHermite(2, 0, 10, 0, 1) - 10) < 1e-12);
  assert.ok(Math.abs(catmullRom(0, 1, 2, 3, 0.5) - 1.5) < 1e-12);
});

test('2-bone analytical IK, FABRIK, and CCD converge and preserve bone lengths', () => {
  const twoBone = solveTwoBoneIK({
    root: [0, 0, 0],
    mid: [0, -1.5, 0],
    end: [0, -3.0, 0],
    target: [0.5, -1.8, -1.0],
    pole: [0, -1.5, -2.0],
  });
  assert.equal(twoBone.ok, true);
  assert.equal(twoBone.reachable, true);
  assert.ok(twoBone.residualPos < 1e-9);
  assert.ok(twoBone.maxLengthDrift < 1e-9);

  const unreachable = solveTwoBoneIK({
    root: [0, 0, 0],
    mid: [0, -1, 0],
    end: [0, -2, 0],
    target: [0, 0, -10],
  });
  assert.equal(unreachable.reachable, false);
  assert.ok(unreachable.maxLengthDrift < 1e-9);

  const chain = [[0, 0, 0], [0, 1, 0], [0, 2, 0], [0, 3, 0]];
  const fabrik = solveFabrik({ positions: chain, target: [1.5, 1.5, 0.5], pole: [0, 1.5, -2], tolerance: 1e-4 });
  assert.equal(fabrik.ok, true);
  assert.equal(fabrik.converged, true);
  assert.ok(fabrik.residualPos <= 1e-4);
  assert.ok(fabrik.maxLengthDrift < 1e-9);

  const ccd = solveCcdIK({ positions: chain, target: [1.2, 1.4, -0.6], tolerance: 1e-3, maxIterations: 80 });
  assert.equal(ccd.ok, true);
  assert.equal(ccd.converged, true);
  assert.ok(ccd.residualPos <= 1e-3);
  assert.ok(ccd.maxLengthDrift < 1e-9);
  assert.ok(v3Dist(ccd.positions[0], chain[0]) < 1e-12);
});

test('directed graph detects cycle witnesses, dangling edges, waves, and critical path', () => {
  const cyc = analyzeDirectedGraph(['a', 'b', 'c'], [
    { from: 'a', to: 'b' },
    { from: 'b', to: 'c' },
    { from: 'c', to: 'a' },
  ]);
  assert.equal(cyc.ok, false);
  assert.equal(cyc.acyclic, false);
  assert.ok(Array.isArray(cyc.cycle) && cyc.cycle.length >= 4);

  const dag = analyzeDirectedGraph(['t1', 't2', 't3', 't4'], [
    { from: 't1', to: 't2' },
    { from: 't1', to: 't3' },
    { from: 't2', to: 't4' },
    { from: 't3', to: 't4' },
  ]);
  assert.equal(dag.ok, true);
  assert.equal(dag.waves.length, 3);
  assert.equal(dag.criticalPathLength, 3);

  const badTree = analyzeKinematicTree(['r', 'a', 'b'], [
    { from: 'r', to: 'a' },
  ], 'r');
  assert.equal(badTree.ok, false);
  assert.deepEqual(badTree.orphans, ['b']);
});
