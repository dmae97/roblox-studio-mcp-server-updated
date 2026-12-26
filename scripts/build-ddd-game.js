'use strict';

const path = require('path');
const { projectToSO3, mat3OrthoError, mat3Det } = require('../lib/math-kernel');
const { verifyReleaseCertificate } = require('../lib/release-engine');
const { verifyCertificateReplay } = require('../lib/formal-verifier');
const { independentVerifySO3 } = require('../lib/dopamine-independent-checker');
const {
  DEFAULT_DDD_CHALLENGE,
  projectToSO3Polar,
  solveExactMarkovPity,
  solveSpherePackedArena,
  sampleUniformRandomArena,
  writeDddGameProject,
  loadDddGameProject,
  replayDopamineCertificate,
  mulberry32,
} = require('../lib/dopamine-engine');

function runBenchmarks() {
  // B1: SO(3) projection Polar vs Gram-Schmidt (N=500)
  const rng1 = mulberry32(1337);
  const frob = (a, b) => {
    let s = 0;
    for (let i = 0; i < 9; i++) s += (a[i] - b[i]) ** 2;
    return Math.sqrt(s);
  };
  let gsSum = 0;
  let polarSum = 0;
  let polarWins = 0;
  let maxOrthoErr = 0;
  let maxDetErr = 0;
  const N1 = 500;
  for (let k = 0; k < N1; k++) {
    const ax = rng1() * Math.PI * 2;
    const ay = rng1() * Math.PI * 2;
    const az = rng1() * Math.PI * 2;
    const cx = Math.cos(ax), sx = Math.sin(ax);
    const cy = Math.cos(ay), sy = Math.sin(ay);
    const cz = Math.cos(az), sz = Math.sin(az);
    const R = [
      cy * cz, -cy * sz, sy,
      cx * sz + sx * sy * cz, cx * cz - sx * sy * sz, -sx * cy,
      sx * sz - cx * sy * cz, sx * cz + cx * sy * sz, cx * cy,
    ];
    const M = R.map((v) => v + (rng1() - 0.5) * 0.4);
    const qGs = projectToSO3(M);
    const qPol = projectToSO3Polar(M);
    const check = independentVerifySO3(qPol, M);
    const dGs = frob(qGs, M);
    const dPol = frob(qPol, M);
    gsSum += dGs;
    polarSum += dPol;
    if (dPol < dGs - 1e-12) polarWins++;
    if (check.orthoError > maxOrthoErr) maxOrthoErr = check.orthoError;
    if (check.detError > maxDetErr) maxDetErr = check.detError;
    if (mat3OrthoError(qPol) > 1e-9 || Math.abs(mat3Det(qPol) - 1) > 1e-9) {
      throw new Error(`SO(3) polar projection invariant failed at sample ${k}`);
    }
  }
  const b1 = {
    N: N1,
    meanFrobGS: Number((gsSum / N1).toFixed(6)),
    meanFrobPolar: Number((polarSum / N1).toFixed(6)),
    reductionPct: Number(((1 - polarSum / gsSum) * 100).toFixed(2)),
    polarWins,
    maxOrthoErr,
    maxDetErr,
  };

  // B2: Bounded Markov Pity (P=12) vs Flat Geometric RNG (p=1.5%) (N=20000)
  const markov = solveExactMarkovPity(DEFAULT_DDD_CHALLENGE.economy);
  const P = DEFAULT_DDD_CHALLENGE.economy.pityHardCap;
  const baseBps = DEFAULT_DDD_CHALLENGE.economy.tiers.find((t) => t.id === 'Jackpot').weightBps;
  const slopeBps = DEFAULT_DDD_CHALLENGE.economy.pitySlopeBps;
  const totalBps = DEFAULT_DDD_CHALLENGE.economy.totalBps;
  const rng2 = mulberry32(20261226);
  const N2 = 20000;
  let pitySum = 0;
  let pitySumSq = 0;
  let pityDrought12 = 0;
  let pityDrought30 = 0;
  let flatSum = 0;
  let flatDrought12 = 0;
  let flatDrought30 = 0;
  for (let trial = 0; trial < N2; trial++) {
    let tPity = 0;
    for (let k = 0; k < P; k++) {
      tPity++;
      const hitBps = k === P - 1 ? totalBps : Math.min(totalBps, baseBps + slopeBps * k);
      if (Math.floor(rng2() * totalBps) < hitBps) break;
    }
    pitySum += tPity;
    pitySumSq += tPity * tPity;
    if (tPity > P) pityDrought12++;
    if (tPity > 30) pityDrought30++;

    let tFlat = 0;
    while (true) {
      tFlat++;
      if (Math.floor(rng2() * totalBps) < baseBps) break;
    }
    flatSum += tFlat;
    if (tFlat > P) flatDrought12++;
    if (tFlat > 30) flatDrought30++;
  }
  const pityMcMean = pitySum / N2;
  const pityMcStd = Math.sqrt(Math.max(0, pitySumSq / N2 - pityMcMean * pityMcMean));
  const pityZScore = Math.abs(pityMcMean - markov.expectedJackpotPulls) / (markov.stdDevPulls / Math.sqrt(N2));
  const b2 = {
    N: N2,
    exactExpectedPulls: Number(markov.expectedJackpotPulls.toFixed(6)),
    exactPullsRational: markov.expectedPullsExact,
    pityMcMean: Number(pityMcMean.toFixed(4)),
    pityMcStd: Number(pityMcStd.toFixed(4)),
    pityZScore: Number(pityZScore.toFixed(3)),
    pityDroughtAfter12Pct: Number(((pityDrought12 / N2) * 100).toFixed(2)),
    pityDroughtAfter30Pct: Number(((pityDrought30 / N2) * 100).toFixed(2)),
    flatExpectedPulls: Number(markov.flatExpectedPulls.toFixed(2)),
    flatMcMean: Number((flatSum / N2).toFixed(2)),
    flatDroughtAfter12Pct: Number(((flatDrought12 / N2) * 100).toFixed(2)),
    flatDroughtAfter30Pct: Number(((flatDrought30 / N2) * 100).toFixed(2)),
    flatExactDroughtAfter12Pct: Number((markov.flatDroughtAfterCap * 100).toFixed(2)),
    flatExactDroughtAfter30Pct: Number((markov.flatDroughtAfter30 * 100).toFixed(2)),
  };

  // B3: Sphere-Packed Arena Solver vs Naive Uniform Random Placement (N=200)
  const N3 = 200;
  let randOverlaps = 0;
  let randDisconnected = 0;
  let randValid = 0;
  let packedOverlaps = 0;
  let packedDisconnected = 0;
  let packedValid = 0;
  for (let i = 0; i < N3; i++) {
    const u = sampleUniformRandomArena(DEFAULT_DDD_CHALLENGE.arena, 5000 + i);
    const uOk = u.overlapCount === 0 && u.reachableWithinStep;
    if (u.overlapCount > 0) randOverlaps++;
    if (!u.reachableWithinStep) randDisconnected++;
    if (uOk) randValid++;

    const p = solveSpherePackedArena(DEFAULT_DDD_CHALLENGE.arena, 5000 + i);
    const pOk = p.overlapCount === 0 && p.reachableWithinStep;
    if (p.overlapCount > 0) packedOverlaps++;
    if (!p.reachableWithinStep) packedDisconnected++;
    if (pOk) packedValid++;
  }
  const b3 = {
    N: N3,
    naiveOverlapRatePct: Number(((randOverlaps / N3) * 100).toFixed(2)),
    naiveDisconnectedRatePct: Number(((randDisconnected / N3) * 100).toFixed(2)),
    naiveValidRatePct: Number(((randValid / N3) * 100).toFixed(2)),
    packedOverlapRatePct: Number(((packedOverlaps / N3) * 100).toFixed(2)),
    packedDisconnectedRatePct: Number(((packedDisconnected / N3) * 100).toFixed(2)),
    packedValidRatePct: Number(((packedValid / N3) * 100).toFixed(2)),
  };

  return { b1, b2, b3 };
}

function main() {
  const gameDir = path.join(__dirname, '..', 'games', 'ddd-dopamine-surge');
  const build = writeDddGameProject(gameDir, DEFAULT_DDD_CHALLENGE);
  if (!build.ok) {
    console.error('BUILD_FAILED:', {
      mathFailed: build.mathCertificate.obligations.filter((o) => o.status === 'FAIL'),
      fullFailed: build.fullCertificate.obligations.filter((o) => o.status === 'FAIL'),
    });
    process.exit(1);
  }

  const loaded = loadDddGameProject(gameDir);
  const mathReplay = replayDopamineCertificate(loaded.certificates.mathCertificate, loaded.artifact);
  const fullReplay = replayDopamineCertificate(loaded.certificates.fullCertificate, loaded.artifact);
  const releaseAudit = verifyReleaseCertificate({
    workspaceRoot: gameDir,
    strictNoPlaceholders: true,
    requirePublishReady: false,
    dualKernel: true,
  });
  const releaseReplay = verifyCertificateReplay(releaseAudit, { workspaceRoot: gameDir });

  const benchmarks = runBenchmarks();
  const ok =
    mathReplay.ok &&
    !mathReplay.tampered &&
    loaded.certificates.mathCertificate.verificationTier === 'T0_DUAL_KERNEL_PROVED' &&
    fullReplay.ok &&
    !fullReplay.tampered &&
    releaseAudit.ok &&
    releaseReplay.ok &&
    !releaseReplay.tampered &&
    benchmarks.b1.polarWins > benchmarks.b1.N * 0.95 &&
    benchmarks.b2.pityDroughtAfter12Pct === 0 &&
    benchmarks.b2.pityZScore < 3.5 &&
    benchmarks.b3.packedValidRatePct === 100 &&
    benchmarks.b3.naiveValidRatePct < benchmarks.b3.packedValidRatePct;

  console.log(JSON.stringify({
    ok,
    gameDir: 'games/ddd-dopamine-surge',
    filesWritten: build.written,
    mathCertificate: {
      status: build.mathCertificate.status,
      verificationTier: build.mathCertificate.verificationTier,
      passed: build.mathCertificate.passedCount,
      failed: build.mathCertificate.failedCount,
      replayOk: mathReplay.ok,
      replayTampered: mathReplay.tampered,
      digestSha256: build.mathCertificate.digestSha256,
    },
    fullCertificate: {
      status: build.fullCertificate.status,
      verificationTier: build.fullCertificate.verificationTier,
      passed: build.fullCertificate.passedCount,
      failed: build.fullCertificate.failedCount,
      replayOk: fullReplay.ok,
      replayTampered: fullReplay.tampered,
      digestSha256: build.fullCertificate.digestSha256,
    },
    releaseAudit: {
      status: releaseAudit.status,
      passed: releaseAudit.passedCount,
      failed: releaseAudit.failedCount,
      replayOk: releaseReplay.ok,
      replayTampered: releaseReplay.tampered,
      digestSha256: releaseAudit.digestSha256,
    },
    arena: {
      orbCount: build.artifact.arena.orbCount || build.artifact.arena.orbs.length,
      minPairwiseDist: build.artifact.arena.minPairwiseDist,
      mstMaxEdge: build.artifact.arena.mstMaxEdge,
      connectedCount: build.artifact.arena.connectedCount,
    },
    economy: build.artifact.economyAnalysis.stability,
    benchmarks,
  }, null, 2));

  process.exit(ok ? 0 : 1);
}

main();
