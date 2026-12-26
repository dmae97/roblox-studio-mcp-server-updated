'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { projectToSO3, mat3OrthoError, mat3Det } = require('../lib/math-kernel');
const { analyzeLuau } = require('../lib/luau-analyzer');
const { verifyReleaseCertificate } = require('../lib/release-engine');
const { verifyCertificateReplay } = require('../lib/formal-verifier');
const {
  independentCheckDopamineGame,
  independentVerifySO3,
} = require('../lib/dopamine-independent-checker');
const {
  DEFAULT_DDD_CHALLENGE,
  projectToSO3Polar,
  solveExactMarkovPity,
  solveSpherePackedArena,
  compileDddRobloxGame,
  verifyDopamineMathCertificate,
  verifyDopamineGameCertificate,
  replayDopamineCertificate,
  loadDddGameProject,
  mulberry32,
} = require('../lib/dopamine-engine');

const REPO_ROOT = path.join(__dirname, '..');
const GAME_DIR = path.join(REPO_ROOT, 'games', 'ddd-dopamine-surge');

test('dopamine-independent-checker stays strictly zero-import (zero require calls)', () => {
  const src = fs.readFileSync(path.join(REPO_ROOT, 'lib', 'dopamine-independent-checker.js'), 'utf8');
  assert.equal(/\brequire\s*\(/.test(src), false);
});

test('projectToSO3Polar outperforms Gram-Schmidt, corrects det<0 reflections, and falls back on singular input', () => {
  const rng = mulberry32(4242);
  const frob = (a, b) => {
    let s = 0;
    for (let i = 0; i < 9; i++) s += (a[i] - b[i]) ** 2;
    return Math.sqrt(s);
  };
  let gsTotal = 0;
  let polarTotal = 0;
  let wins = 0;
  const N = 200;
  for (let i = 0; i < N; i++) {
    const ax = rng() * Math.PI * 2;
    const ay = rng() * Math.PI * 2;
    const az = rng() * Math.PI * 2;
    const cx = Math.cos(ax), sx = Math.sin(ax);
    const cy = Math.cos(ay), sy = Math.sin(ay);
    const cz = Math.cos(az), sz = Math.sin(az);
    const R = [
      cy * cz, -cy * sz, sy,
      cx * sz + sx * sy * cz, cx * cz - sx * sy * sz, -sx * cy,
      sx * sz - cx * sy * cz, sx * cz + cx * sy * sz, cx * cy,
    ];
    const M = R.map((v) => v + (rng() - 0.5) * 0.4);
    const qGs = projectToSO3(M);
    const qPol = projectToSO3Polar(M);
    const v = independentVerifySO3(qPol, M);
    assert.equal(v.ok, true);
    const dGs = frob(qGs, M);
    const dPol = frob(qPol, M);
    gsTotal += dGs;
    polarTotal += dPol;
    if (dPol < dGs - 1e-12) wins++;
  }
  assert.equal(wins, N);
  assert.ok(polarTotal < gsTotal * 0.9);

  // Reflection matrix (det = -1) must project to proper SO(3) with det = +1 and exact minimal distance = 2
  const refl = [-1, 0, 0, 0, 1, 0, 0, 0, 1];
  const qRefl = projectToSO3Polar(refl);
  assert.ok(mat3OrthoError(qRefl) < 1e-12);
  assert.ok(Math.abs(mat3Det(qRefl) - 1) < 1e-12);
  assert.ok(Math.abs(frob(qRefl, refl) - 2) < 1e-9);

  // Singular zero-determinant matrix safely falls back to proper SO(3)
  const sing = [1, 0, 0, 0, 0, 0, 0, 0, 0];
  const qSing = projectToSO3Polar(sing);
  assert.ok(mat3OrthoError(qSing) < 1e-12);
  assert.ok(Math.abs(mat3Det(qSing) - 1) < 1e-12);
});

test('exact BigInt Markov pity matches independent Bellman recurrence and N=20000 Monte Carlo', () => {
  const econ = DEFAULT_DDD_CHALLENGE.economy;
  const markov = solveExactMarkovPity(econ);
  assert.equal(markov.ok, true);
  assert.equal(markov.simplexOk, true);
  assert.equal(markov.droughtProbAtCap, 0);

  const arena = solveSpherePackedArena(DEFAULT_DDD_CHALLENGE.arena, DEFAULT_DDD_CHALLENGE.seed);
  const indep = independentCheckDopamineGame({
    challenge: DEFAULT_DDD_CHALLENGE,
    economyAnalysis: markov,
    arena,
  });
  assert.equal(indep.ok, true, JSON.stringify(indep.failures));
  assert.ok(Math.abs(indep.bellmanExpectedPulls - markov.expectedJackpotPulls) < 1e-12);

  const P = econ.pityHardCap;
  const baseBps = econ.tiers.find((t) => t.id === 'Jackpot').weightBps;
  const slopeBps = econ.pitySlopeBps;
  const totalBps = econ.totalBps;
  const rng = mulberry32(987654);
  const N = 20000;
  let sum = 0;
  let drought = 0;
  for (let i = 0; i < N; i++) {
    let pulls = 0;
    for (let k = 0; k < P; k++) {
      pulls++;
      const hitBps = k === P - 1 ? totalBps : Math.min(totalBps, baseBps + slopeBps * k);
      if (Math.floor(rng() * totalBps) < hitBps) break;
    }
    sum += pulls;
    if (pulls > P) drought++;
  }
  const mcMean = sum / N;
  const zScore = Math.abs(mcMean - markov.expectedJackpotPulls) / (markov.stdDevPulls / Math.sqrt(N));
  assert.equal(drought, 0);
  assert.ok(zScore < 3.0, `Monte Carlo z-score too high: ${zScore}`);
});

test('connected Bridson sphere-packing passes separation, MST reachability, and independent BFS across 50 seeds', () => {
  for (let i = 0; i < 50; i++) {
    const seed = 7000 + i;
    const arena = solveSpherePackedArena(DEFAULT_DDD_CHALLENGE.arena, seed);
    assert.equal(arena.orbs.length, DEFAULT_DDD_CHALLENGE.arena.orbCount);
    assert.equal(arena.overlapCount, 0, `seed=${seed} overlap`);
    assert.equal(arena.reachableWithinStep, true, `seed=${seed} mstMaxEdge=${arena.mstMaxEdge}`);
    const indep = independentCheckDopamineGame({
      challenge: DEFAULT_DDD_CHALLENGE,
      arena,
    });
    assert.equal(indep.ok, true, `seed=${seed} indep=${JSON.stringify(indep.failures)}`);
    assert.equal(indep.connectedOrbs, DEFAULT_DDD_CHALLENGE.arena.orbCount);
  }
});

test('adversarial counterexamples and certificate tampers are all REFUTED', () => {
  const base = compileDddRobloxGame(DEFAULT_DDD_CHALLENGE);
  const mathCert = verifyDopamineMathCertificate(base);
  const fullCert = verifyDopamineGameCertificate(base);
  assert.equal(mathCert.status, 'CERTIFIED');
  assert.equal(mathCert.verificationTier, 'T0_DUAL_KERNEL_PROVED');
  assert.equal(fullCert.status, 'CERTIFIED');

  // 1. Basis-point sum = 9999
  const badBps = JSON.parse(JSON.stringify(base));
  badBps.challenge.economy.tiers[0].weightBps -= 1;
  assert.equal(verifyDopamineMathCertificate(badBps).status, 'REFUTED');

  // 2. Overlapping orb pair
  const badOverlap = JSON.parse(JSON.stringify(base));
  badOverlap.arena.orbs[1].x = badOverlap.arena.orbs[0].x + 1.0;
  badOverlap.arena.orbs[1].y = badOverlap.arena.orbs[0].y;
  badOverlap.arena.orbs[1].z = badOverlap.arena.orbs[0].z;
  const ovCert = verifyDopamineMathCertificate(badOverlap);
  assert.equal(ovCert.status, 'REFUTED');
  assert.equal(ovCert.obligations.find((o) => o.id === 'DDD_ARENA_SPHERE_PACKING').status, 'FAIL');

  // 3. Disconnected orb beyond maxChainStep (still inside arena bounds)
  const badDisc = JSON.parse(JSON.stringify(base));
  badDisc.arena.orbs = badDisc.arena.orbs.slice(0, 2);
  badDisc.challenge.arena.orbCount = 2;
  badDisc.arena.orbs[0] = { id: 1, x: -50, y: 3.5, z: 0, radius: 2, visualTier: 'Standard' };
  badDisc.arena.orbs[1] = { id: 2, x: 50, y: 3.5, z: 0, radius: 2, visualTier: 'Standard' };
  const discCert = verifyDopamineMathCertificate(badDisc);
  assert.equal(discCert.status, 'REFUTED');
  assert.equal(discCert.obligations.find((o) => o.id === 'DDD_ARENA_COMBO_REACHABILITY').status, 'FAIL');

  // 4. sorry stub injected into DomainKernel.luau
  const badStub = JSON.parse(JSON.stringify(base));
  badStub.scripts.find((s) => s.path.endsWith('DomainKernel.luau')).source += '\nlocal sorry = true\n';
  assert.equal(verifyDopamineGameCertificate(badStub).status, 'REFUTED');

  // 5. DataStoreService injected into client LocalScript
  const badClient = JSON.parse(JSON.stringify(base));
  badClient.scripts.find((s) => s.path.endsWith('DopamineJuice.client.luau')).source +=
    '\nlocal _ds = game:GetService("DataStoreService")\n';
  assert.equal(verifyDopamineGameCertificate(badClient).status, 'REFUTED');

  // 6. Challenge constant mismatch vs Luau Solution
  const badFidelity = JSON.parse(JSON.stringify(base));
  badFidelity.challenge.economy.pityHardCap = 14;
  const fidCert = verifyDopamineGameCertificate(badFidelity);
  assert.equal(fidCert.status, 'REFUTED');
  assert.equal(fidCert.obligations.find((o) => o.id === 'DDD_CHALLENGE_SOLUTION_FIDELITY').status, 'FAIL');

  // 7. Tampered SHA-256 digest
  const tamperedCert = { ...fullCert, digestSha256: 'f'.repeat(64) };
  const rep = replayDopamineCertificate(tamperedCert, base);
  assert.equal(rep.ok, false);
  assert.equal(rep.tampered, true);
});

test('generated games/ddd-dopamine-surge passes Luau static check, dual-kernel replay, and 10-obligation release audit', () => {
  const loaded = loadDddGameProject(GAME_DIR);
  assert.equal(loaded.artifact.scripts.length, 4);

  for (const s of loaded.artifact.scripts) {
    const res = analyzeLuau(s.source, { scriptType: s.scriptType, strictNoPlaceholders: true });
    assert.equal(res.counts.errors, 0, `${s.path} errors: ${JSON.stringify(res.issues)}`);
    assert.equal(res.counts.warnings, 0, `${s.path} warnings: ${JSON.stringify(res.issues)}`);
  }

  const mathReplay = replayDopamineCertificate(loaded.certificates.mathCertificate, loaded.artifact);
  assert.equal(mathReplay.ok, true);
  assert.equal(mathReplay.tampered, false);
  assert.equal(loaded.certificates.mathCertificate.verificationTier, 'T0_DUAL_KERNEL_PROVED');

  const fullReplay = replayDopamineCertificate(loaded.certificates.fullCertificate, loaded.artifact);
  assert.equal(fullReplay.ok, true);
  assert.equal(fullReplay.tampered, false);
  assert.equal(loaded.certificates.fullCertificate.status, 'CERTIFIED');

  const relAudit = verifyReleaseCertificate({
    workspaceRoot: GAME_DIR,
    strictNoPlaceholders: true,
    requirePublishReady: false,
    dualKernel: true,
  });
  assert.equal(relAudit.status, 'CERTIFIED', JSON.stringify(relAudit.obligations.filter((o) => o.status === 'FAIL')));
  assert.equal(relAudit.passedCount, 10);
  const relReplay = verifyCertificateReplay(relAudit, { workspaceRoot: GAME_DIR });
  assert.equal(relReplay.ok, true);
  assert.equal(relReplay.tampered, false);
});
