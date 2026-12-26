'use strict';

const fs = require('fs');
const path = require('path');
const {
  isFiniteNum,
  roundFixed,
  v3Normalize,
  mat3Mul,
  mat3Transpose,
  mat3Det,
  mat3OrthoError,
  mat3Identity,
  projectToSO3,
} = require('./math-kernel');
const {
  makeObligation,
  finalizeCertificate,
  verifyLuauCertificate,
  sha256Hex,
} = require('./formal-verifier');
const { verifyReleaseCertificate } = require('./release-engine');
const { independentCheckDopamineGame } = require('./dopamine-independent-checker');
const { writeWorkspaceFile } = require('./workspace-files');

const DEFAULT_DDD_CHALLENGE = Object.freeze({
  schema: 'roblox-ddd-challenge/v1',
  gameName: 'DDD Dopamine Surge',
  seed: 20261226,
  economy: Object.freeze({
    totalBps: 10000,
    baseOrbCoins: 10,
    tiers: Object.freeze([
      Object.freeze({ id: 'Standard', weightBps: 7200, coinMult: 1, color: Object.freeze([0, 229, 255]) }),
      Object.freeze({ id: 'Spark', weightBps: 2000, coinMult: 2, color: Object.freeze([168, 85, 247]) }),
      Object.freeze({ id: 'Mega', weightBps: 650, coinMult: 5, color: Object.freeze([255, 110, 199]) }),
      Object.freeze({ id: 'Jackpot', weightBps: 150, coinMult: 15, color: Object.freeze([255, 208, 64]) }),
    ]),
    pityHardCap: 12,
    pitySlopeBps: 250,
    maxCombo: 20,
    comboStepBonus: 0.25,
    feverMultiplier: 2,
    feverThresholdCombo: 10,
    feverDurationSec: 8,
    maxMultiplier: 16,
    comboWindowSec: 3.5,
    collectCooldownSec: 0.25,
    maxCoinsPerSecCeiling: 10000,
    rebirthBaseCost: 3000,
    rebirthGrowth: 1.85,
    rebirthBonusStep: 0.5,
    maxRebirthBonus: 5.0,
    avgCollectRatePerSec: 1.35,
    targetLoopMinSec: 15,
    targetLoopMaxSec: 180,
  }),
  arena: Object.freeze({
    arenaRadius: 72,
    spireClearRadius: 13,
    orbCount: 24,
    orbRadius: 2.0,
    orbHoverHeight: 3.5,
    minSeparation: 4.0,
    maxChainStep: 26.0,
    jumpPadCount: 4,
    jumpPadRingRadius: 42,
    jumpPadClearRadius: 7.0,
    groundY: 0,
  }),
  security: Object.freeze({
    serverAuthoritative: true,
    maxCollectDistanceStuds: 16,
    strictNoPlaceholders: true,
    requirePolicyGate: true,
    requireBindToClose: true,
    requiredFunnelSteps: 4,
  }),
});

// --- 1. Frobenius-Optimal Polar Decomposition onto SO(3) ---

function mat3Inv(m) {
  const d = mat3Det(m);
  if (!Number.isFinite(d) || Math.abs(d) < 1e-12) return null;
  const invD = 1 / d;
  return [
    (m[4] * m[8] - m[5] * m[7]) * invD,
    (m[2] * m[7] - m[1] * m[8]) * invD,
    (m[1] * m[5] - m[2] * m[4]) * invD,
    (m[5] * m[6] - m[3] * m[8]) * invD,
    (m[0] * m[8] - m[2] * m[6]) * invD,
    (m[2] * m[3] - m[0] * m[5]) * invD,
    (m[3] * m[7] - m[4] * m[6]) * invD,
    (m[1] * m[6] - m[0] * m[7]) * invD,
    (m[0] * m[4] - m[1] * m[3]) * invD,
  ];
}

function smallestEigenVecSym3(S) {
  const A = [
    [S[0], 0.5 * (S[1] + S[3]), 0.5 * (S[2] + S[6])],
    [0.5 * (S[1] + S[3]), S[4], 0.5 * (S[5] + S[7])],
    [0.5 * (S[2] + S[6]), 0.5 * (S[5] + S[7]), S[8]],
  ];
  const V = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  for (let sweep = 0; sweep < 25; sweep++) {
    let maxOff = 0;
    for (let p = 0; p < 3; p++) {
      for (let q = p + 1; q < 3; q++) {
        const apq = A[p][q];
        if (Math.abs(apq) > maxOff) maxOff = Math.abs(apq);
        if (Math.abs(apq) < 1e-15) continue;
        const tau = (A[q][q] - A[p][p]) / (2 * apq);
        const t = tau >= 0
          ? 1 / (tau + Math.sqrt(1 + tau * tau))
          : -1 / (-tau + Math.sqrt(1 + tau * tau));
        const c = 1 / Math.sqrt(1 + t * t);
        const s = t * c;
        for (let r = 0; r < 3; r++) {
          const arp = A[r][p];
          const arq = A[r][q];
          A[r][p] = c * arp - s * arq;
          A[r][q] = s * arp + c * arq;
        }
        for (let r = 0; r < 3; r++) {
          const apr = A[p][r];
          const aqr = A[q][r];
          A[p][r] = c * apr - s * aqr;
          A[q][r] = s * apr + c * aqr;
        }
        for (let r = 0; r < 3; r++) {
          const vrp = V[r][p];
          const vrq = V[r][q];
          V[r][p] = c * vrp - s * vrq;
          V[r][q] = s * vrp + c * vrq;
        }
      }
    }
    if (maxOff < 1e-15) break;
  }
  let kMin = 0;
  if (A[1][1] < A[kMin][kMin]) kMin = 1;
  if (A[2][2] < A[kMin][kMin]) kMin = 2;
  return v3Normalize([V[0][kMin], V[1][kMin], V[2][kMin]], [1, 0, 0]);
}

function projectToSO3Polar(R) {
  if (!Array.isArray(R) || R.length !== 9 || !R.every(isFiniteNum)) {
    return mat3Identity();
  }
  const det0 = mat3Det(R);
  if (!Number.isFinite(det0) || Math.abs(det0) < 1e-9) {
    return projectToSO3(R);
  }
  let X = R.slice();
  for (let it = 0; it < 20; it++) {
    const Xinv = mat3Inv(X);
    if (!Xinv) return projectToSO3(R);
    const Xit = mat3Transpose(Xinv);
    let nX = 0;
    let nInv = 0;
    for (let i = 0; i < 9; i++) {
      nX += X[i] * X[i];
      nInv += Xit[i] * Xit[i];
    }
    const gamma = Math.pow(nInv / Math.max(nX, 1e-30), 0.25);
    if (!Number.isFinite(gamma) || gamma <= 0) return projectToSO3(R);
    const next = new Array(9);
    let diffSq = 0;
    for (let i = 0; i < 9; i++) {
      next[i] = 0.5 * (gamma * X[i] + Xit[i] / gamma);
      const d = next[i] - X[i];
      diffSq += d * d;
    }
    X = next;
    if (diffSq < 1e-28) break;
  }
  if (mat3Det(X) < 0) {
    const S = mat3Mul(mat3Transpose(X), R);
    const v = smallestEigenVecSym3(S);
    const H = [
      1 - 2 * v[0] * v[0], -2 * v[0] * v[1], -2 * v[0] * v[2],
      -2 * v[1] * v[0], 1 - 2 * v[1] * v[1], -2 * v[1] * v[2],
      -2 * v[2] * v[0], -2 * v[2] * v[1], 1 - 2 * v[2] * v[2],
    ];
    X = mat3Mul(X, H);
  }
  if (!X.every(isFiniteNum) || mat3OrthoError(X) > 1e-9 || Math.abs(mat3Det(X) - 1) > 1e-9) {
    return projectToSO3(R);
  }
  return X;
}

// --- 2. Exact BigInt Rational Arithmetic & Absorbing Markov Pity Solver ---

function absBigInt(a) {
  return a < 0n ? -a : a;
}

function gcdBigInt(a, b) {
  let x = absBigInt(a);
  let y = absBigInt(b);
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0n ? 1n : x;
}

function ratMake(num, den = 1n) {
  if (den === 0n) throw new Error('Division by zero in exact rational.');
  if (num === 0n) return { num: 0n, den: 1n };
  const sign = den < 0n ? -1n : 1n;
  const g = gcdBigInt(num, den);
  return { num: (sign * num) / g, den: (sign * den) / g };
}

function ratAdd(a, b) {
  return ratMake(a.num * b.den + b.num * a.den, a.den * b.den);
}

function ratMul(a, b) {
  return ratMake(a.num * b.num, a.den * b.den);
}

function ratSub(a, b) {
  return ratMake(a.num * b.den - b.num * a.den, a.den * b.den);
}

function ratToNumber(r) {
  // Exact decimal scaling to avoid BigInt overflow when converting huge rationals to double
  const neg = r.num < 0n;
  const n = absBigInt(r.num);
  const scale = 10n ** 15n;
  const scaled = (n * scale + r.den / 2n) / r.den;
  const val = Number(scaled) / 1e15;
  return neg ? -val : val;
}

function solveExactMarkovPity(economy) {
  const totalBpsInt = BigInt(economy.totalBps);
  const tiers = Array.isArray(economy.tiers) ? economy.tiers : [];
  let sumBps = 0n;
  let jackpotTier = null;
  const seen = new Set();
  let invalidWeight = false;

  for (const t of tiers) {
    if (!t || typeof t.id !== 'string' || !t.id.trim() || seen.has(t.id)) {
      invalidWeight = true;
      continue;
    }
    seen.add(t.id);
    if (!Number.isInteger(t.weightBps) || t.weightBps <= 0) {
      invalidWeight = true;
      continue;
    }
    sumBps += BigInt(t.weightBps);
    if (t.id === 'Jackpot') jackpotTier = t;
  }

  const simplexOk = !invalidWeight && tiers.length > 0 && sumBps === totalBpsInt && totalBpsInt === 10000n && Boolean(jackpotTier);
  if (!simplexOk) {
    return {
      ok: false,
      simplexOk,
      sumBps: sumBps.toString(),
      totalBps: totalBpsInt.toString(),
      expectedJackpotPulls: null,
      expectedPullsExact: null,
      variancePulls: null,
      stdDevPulls: null,
      droughtProbAtCap: null,
      flatExpectedPulls: null,
      flatDroughtAfterCap: null,
      flatDroughtAfter30: null,
      stationaryPityDist: [],
      survivalProbs: [],
    };
  }

  const P = economy.pityHardCap;
  const slope = BigInt(economy.pitySlopeBps);
  const baseBps = BigInt(jackpotTier.weightBps);

  // S(m) = P(T > m) = prod_{j=0}^{m-1} (1 - p_j)
  const survRats = [ratMake(1n, 1n)];
  let expectedRat = ratMake(1n, 1n);
  let secondMomentTailRat = ratMake(1n, 1n); // sum_{m=0}^{P-1} (2m + 1) S(m) = E[T^2]

  for (let m = 1; m < P; m++) {
    const rawNum = baseBps + slope * BigInt(m - 1);
    const hitBps = rawNum >= totalBpsInt ? totalBpsInt : rawNum;
    const missRat = ratMake(totalBpsInt - hitBps, totalBpsInt);
    const sM = ratMul(survRats[m - 1], missRat);
    survRats.push(sM);
    expectedRat = ratAdd(expectedRat, sM);
    secondMomentTailRat = ratAdd(secondMomentTailRat, ratMul(ratMake(BigInt(2 * m + 1), 1n), sM));
  }

  const varRat = ratSub(secondMomentTailRat, ratMul(expectedRat, expectedRat));
  const expectedJackpotPulls = ratToNumber(expectedRat);
  const variancePulls = Math.max(0, ratToNumber(varRat));
  const stdDevPulls = Math.sqrt(variancePulls);

  const survivalProbs = survRats.map((r) => roundFixed(ratToNumber(r), 12));
  const stationaryPityDist = survRats.map((r) => roundFixed(ratToNumber(r) / expectedJackpotPulls, 12));

  const p0 = jackpotTier.weightBps / economy.totalBps;
  const flatExpectedPulls = 1 / p0;
  const flatDroughtAfterCap = Math.pow(1 - p0, P);
  const flatDroughtAfter30 = Math.pow(1 - p0, 30);

  return {
    ok: expectedJackpotPulls >= 1 && expectedJackpotPulls <= P,
    simplexOk: true,
    sumBps: sumBps.toString(),
    totalBps: totalBpsInt.toString(),
    pityHardCap: P,
    baseJackpotBps: jackpotTier.weightBps,
    pitySlopeBps: economy.pitySlopeBps,
    expectedPullsExact: `${expectedRat.num.toString()}/${expectedRat.den.toString()}`,
    expectedJackpotPulls,
    variancePulls,
    stdDevPulls,
    droughtProbAtCap: 0,
    flatExpectedPulls,
    flatDroughtAfterCap,
    flatDroughtAfter30,
    stationaryPityDist,
    survivalProbs,
  };
}

function computeEconomyStability(economy, markov) {
  if (!markov || !markov.simplexOk || markov.expectedJackpotPulls === null) {
    return {
      ok: false,
      maxSinglePullCoins: null,
      maxCoinsPerSec: null,
      expectedTierMult: null,
      expectedCoinsPerSec: null,
      expectedFirstRebirthSec: null,
      withinCeiling: false,
      withinLoopBand: false,
    };
  }
  const tiers = economy.tiers;
  const jackpotTier = tiers.find((t) => t.id === 'Jackpot');
  const maxTierMult = Math.max(...tiers.map((t) => t.coinMult));
  const maxSinglePullCoins = economy.baseOrbCoins * maxTierMult * economy.maxMultiplier;
  const maxCoinsPerSec = maxSinglePullCoins / economy.collectCooldownSec;
  const withinCeiling = maxCoinsPerSec <= economy.maxCoinsPerSecCeiling + 1e-9;

  const nonJackpotBaseBps = economy.totalBps - jackpotTier.weightBps;
  let nonJackpotWeighted = 0;
  for (const t of tiers) {
    if (t.id !== 'Jackpot') nonJackpotWeighted += t.weightBps * t.coinMult;
  }
  const avgNonJackpotMult = nonJackpotBaseBps > 0 ? nonJackpotWeighted / nonJackpotBaseBps : 1;

  let expectedTierMult = 0;
  for (let k = 0; k < economy.pityHardCap; k++) {
    const piK = markov.stationaryPityDist[k];
    const pk = k === economy.pityHardCap - 1
      ? 1
      : Math.min(1, (jackpotTier.weightBps + economy.pitySlopeBps * k) / economy.totalBps);
    expectedTierMult += piK * (pk * jackpotTier.coinMult + (1 - pk) * avgNonJackpotMult);
  }
  const typicalComboMult = Math.min(economy.maxMultiplier, 2.5);
  const expectedCoinsPerSec = economy.baseOrbCoins * expectedTierMult * typicalComboMult * economy.avgCollectRatePerSec;
  const expectedFirstRebirthSec = economy.rebirthBaseCost / expectedCoinsPerSec;
  const withinLoopBand =
    expectedFirstRebirthSec >= economy.targetLoopMinSec &&
    expectedFirstRebirthSec <= economy.targetLoopMaxSec;

  return {
    ok: withinCeiling && withinLoopBand,
    maxSinglePullCoins: roundFixed(maxSinglePullCoins, 6),
    maxCoinsPerSec: roundFixed(maxCoinsPerSec, 6),
    expectedTierMult: roundFixed(expectedTierMult, 6),
    expectedCoinsPerSec: roundFixed(expectedCoinsPerSec, 6),
    expectedFirstRebirthSec: roundFixed(expectedFirstRebirthSec, 6),
    withinCeiling,
    withinLoopBand,
  };
}

// --- 3. Deterministic Sphere-Packed Arena & Prim MST Reachability ---

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildJumpPads(arenaSpec) {
  const count = arenaSpec.jumpPadCount;
  const R = arenaSpec.jumpPadRingRadius;
  const y = arenaSpec.groundY + 0.5;
  const pads = [];
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + Math.PI / 4;
    pads.push({
      id: i + 1,
      name: `JumpPad_${i + 1}`,
      x: roundFixed(Math.cos(angle) * R, 4),
      y: roundFixed(y, 4),
      z: roundFixed(Math.sin(angle) * R, 4),
      radius: 4.5,
      clearRadius: arenaSpec.jumpPadClearRadius,
    });
  }
  return pads;
}

function computePrimMST(orbs) {
  const n = orbs.length;
  if (n <= 1) return { edges: [], maxEdge: 0, connectedCount: n };
  const inTree = new Uint8Array(n);
  const minDist = new Array(n).fill(Infinity);
  const parent = new Array(n).fill(-1);
  minDist[0] = 0;
  const edges = [];
  let maxEdge = 0;

  for (let step = 0; step < n; step++) {
    let u = -1;
    let best = Infinity;
    for (let i = 0; i < n; i++) {
      if (!inTree[i] && minDist[i] < best) {
        best = minDist[i];
        u = i;
      }
    }
    if (u === -1) break;
    inTree[u] = 1;
    if (parent[u] !== -1) {
      const len = roundFixed(best, 4);
      edges.push({ from: parent[u] + 1, to: u + 1, dist: len });
      if (best > maxEdge) maxEdge = best;
    }
    for (let v = 0; v < n; v++) {
      if (inTree[v]) continue;
      const d = Math.hypot(orbs[u].x - orbs[v].x, orbs[u].y - orbs[v].y, orbs[u].z - orbs[v].z);
      if (d < minDist[v]) {
        minDist[v] = d;
        parent[v] = u;
      }
    }
  }
  return {
    edges,
    maxEdge: roundFixed(maxEdge, 6),
    connectedCount: inTree.reduce((s, v) => s + v, 0),
  };
}

function computeArenaStats(arena, arenaSpec) {
  const orbs = arena.orbs;
  const minCenterDist = 2 * arenaSpec.orbRadius + arenaSpec.minSeparation;
  let minPairwiseDist = Infinity;
  let overlapCount = 0;
  for (let i = 0; i < orbs.length; i++) {
    for (let j = i + 1; j < orbs.length; j++) {
      const d = Math.hypot(orbs[i].x - orbs[j].x, orbs[i].y - orbs[j].y, orbs[i].z - orbs[j].z);
      if (d < minPairwiseDist) minPairwiseDist = d;
      if (d < minCenterDist - 1e-6) overlapCount++;
    }
  }
  const mst = computePrimMST(orbs);
  return {
    minCenterDist,
    minPairwiseDist: Number.isFinite(minPairwiseDist) ? roundFixed(minPairwiseDist, 6) : null,
    overlapCount,
    mstMaxEdge: mst.maxEdge,
    mstEdges: mst.edges,
    connectedCount: mst.connectedCount,
    reachableWithinStep: mst.connectedCount === orbs.length && mst.maxEdge <= arenaSpec.maxChainStep + 1e-6,
  };
}

function solveSpherePackedArena(arenaSpec, seed = 20261226) {
  const rng = mulberry32(seed);
  const jumpPads = buildJumpPads(arenaSpec);
  const minCenterDist = 2 * arenaSpec.orbRadius + arenaSpec.minSeparation;
  const rInner = arenaSpec.spireClearRadius + arenaSpec.orbRadius;
  const rOuter = arenaSpec.arenaRadius - arenaSpec.orbRadius - 2;
  const orbs = [];

  const isClear = (x, y, z) => {
    const rad = Math.hypot(x, z);
    if (rad < arenaSpec.spireClearRadius || rad > arenaSpec.arenaRadius - arenaSpec.orbRadius) return false;
    if (y < arenaSpec.groundY + arenaSpec.orbRadius) return false;
    for (const pd of jumpPads) {
      if (Math.hypot(x - pd.x, z - pd.z) < pd.clearRadius + arenaSpec.orbRadius) return false;
    }
    for (const o of orbs) {
      if (Math.hypot(x - o.x, y - o.y, z - o.z) < minCenterDist) return false;
    }
    return true;
  };

  // Connected Bridson best-candidate sphere packing guarantees non-overlap and MST reachability
  const targetCount = arenaSpec.orbCount;
  const maxStep = arenaSpec.maxChainStep * 0.94;
  const rMin = arenaSpec.spireClearRadius + 1;
  const rMax = arenaSpec.arenaRadius - arenaSpec.orbRadius - 2;
  const visualTiers = ['Standard', 'Standard', 'Spark', 'Standard', 'Mega', 'Spark'];

  for (let a = 0; a < 120 && orbs.length === 0; a++) {
    const ang = rng() * Math.PI * 2;
    const rad = rMin + 4 + rng() * 8;
    const x = roundFixed(Math.cos(ang) * rad, 4);
    const z = roundFixed(Math.sin(ang) * rad, 4);
    const y = roundFixed(arenaSpec.orbHoverHeight, 4);
    if (isClear(x, y, z)) {
      orbs.push({
        id: 1,
        x,
        y,
        z,
        radius: arenaSpec.orbRadius,
        visualTier: visualTiers[0],
      });
    }
  }

  const pickCandidate = (trialCount, stepCap, minExtra) => {
    let bestCand = null;
    let bestScore = -Infinity;
    const desiredR = rMin + ((orbs.length % 3) + 0.5) * ((rMax - rMin) / 3);
    for (let t = 0; t < trialCount; t++) {
      const parent = orbs[Math.floor(rng() * orbs.length)];
      const span = Math.max(0.5, stepCap - minCenterDist - minExtra - 0.5);
      const dist = minCenterDist + minExtra + rng() * span;
      const ang = rng() * Math.PI * 2;
      const x = roundFixed(parent.x + Math.cos(ang) * dist, 4);
      const z = roundFixed(parent.z + Math.sin(ang) * dist, 4);
      const y = roundFixed(arenaSpec.orbHoverHeight + Math.sin(ang * 2) * 0.4, 4);
      if (!isClear(x, y, z)) continue;
      if (Math.hypot(x - parent.x, y - parent.y, z - parent.z) > stepCap) continue;
      let nearest = Infinity;
      for (const o of orbs) {
        const d = Math.hypot(x - o.x, y - o.y, z - o.z);
        if (d < nearest) nearest = d;
      }
      const score = nearest - 0.12 * Math.abs(Math.hypot(x, z) - desiredR);
      if (score > bestScore) {
        bestScore = score;
        bestCand = { x, y, z };
      }
    }
    return bestCand;
  };

  while (orbs.length > 0 && orbs.length < targetCount) {
    const chosen = pickCandidate(64, maxStep, 1.5) || pickCandidate(200, arenaSpec.maxChainStep * 0.98, 0);
    if (!chosen) break;
    orbs.push({
      id: orbs.length + 1,
      x: chosen.x,
      y: chosen.y,
      z: chosen.z,
      radius: arenaSpec.orbRadius,
      visualTier: visualTiers[orbs.length % visualTiers.length],
    });
  }

  const arena = {
    arenaRadius: arenaSpec.arenaRadius,
    spire: { x: 0, y: arenaSpec.groundY, z: 0, radius: 7.5, clearRadius: arenaSpec.spireClearRadius },
    jumpPads,
    orbs,
  };
  const stats = computeArenaStats(arena, arenaSpec);
  return {
    ...arena,
    ...stats,
  };
}

function sampleUniformRandomArena(arenaSpec, seed = 1) {
  const rng = mulberry32(seed);
  const jumpPads = buildJumpPads(arenaSpec);
  const orbs = [];
  const rInner = arenaSpec.spireClearRadius;
  const rOuter = arenaSpec.arenaRadius - arenaSpec.orbRadius;
  for (let i = 0; i < arenaSpec.orbCount; i++) {
    const ang = rng() * Math.PI * 2;
    const rad = Math.sqrt(rInner * rInner + rng() * (rOuter * rOuter - rInner * rInner));
    orbs.push({
      id: i + 1,
      x: roundFixed(Math.cos(ang) * rad, 4),
      y: roundFixed(arenaSpec.orbHoverHeight, 4),
      z: roundFixed(Math.sin(ang) * rad, 4),
      radius: arenaSpec.orbRadius,
      visualTier: 'Standard',
    });
  }
  const arena = { arenaRadius: arenaSpec.arenaRadius, jumpPads, orbs };
  return { ...arena, ...computeArenaStats(arena, arenaSpec) };
}

// --- 4. Pure Luau Code Generators (DomainKernel, ArenaLayout, Server, Client) ---

function generateDomainKernelLuau(challenge) {
  const e = challenge.economy;
  const s = challenge.security;
  const tierLines = e.tiers.map((t) =>
    `\t{ id = ${JSON.stringify(t.id)}, weightBps = ${t.weightBps}, coinMult = ${t.coinMult}, color = Color3.fromRGB(${t.color.join(', ')}) },`
  );
  return `--!strict
export type TierDef = {
	id: string,
	weightBps: number,
	coinMult: number,
	color: Color3,
}

export type PlayerState = {
	coins: number,
	totalEarned: number,
	combo: number,
	pityCount: number,
	rebirths: number,
	feverUntil: number,
	lastCollectAt: number,
	lastDashAt: number,
	orbsCollected: number,
	bestCombo: number,
	jackpots: number,
	funnelStage: number,
}

export type CollectionResult = {
	tier: TierDef,
	coinsGained: number,
	combo: number,
	multiplier: number,
	pityTriggered: boolean,
	feverTriggered: boolean,
	newPityCount: number,
}

local Config = {
	TOTAL_BPS = ${e.totalBps},
	BASE_ORB_COINS = ${e.baseOrbCoins},
	PITY_HARD_CAP = ${e.pityHardCap},
	PITY_SLOPE_BPS = ${e.pitySlopeBps},
	MAX_COMBO = ${e.maxCombo},
	COMBO_STEP_BONUS = ${e.comboStepBonus},
	FEVER_MULTIPLIER = ${e.feverMultiplier},
	FEVER_THRESHOLD_COMBO = ${e.feverThresholdCombo},
	FEVER_DURATION_SEC = ${e.feverDurationSec},
	MAX_MULTIPLIER = ${e.maxMultiplier},
	COMBO_WINDOW_SEC = ${e.comboWindowSec},
	COLLECT_COOLDOWN_SEC = ${e.collectCooldownSec},
	REBIRTH_BASE_COST = ${e.rebirthBaseCost},
	REBIRTH_GROWTH = ${e.rebirthGrowth},
	REBIRTH_BONUS_STEP = ${e.rebirthBonusStep},
	MAX_REBIRTH_BONUS = ${e.maxRebirthBonus},
	MAX_COLLECT_DISTANCE = ${s.maxCollectDistanceStuds},
	DATA_VERSION = 1,
}

local Tiers: { TierDef } = {
${tierLines.join('\n')}
}

local DomainKernel = {}
DomainKernel.Config = Config
DomainKernel.Tiers = Tiers

function DomainKernel.newPlayerState(): PlayerState
	return {
		coins = 0,
		totalEarned = 0,
		combo = 0,
		pityCount = 0,
		rebirths = 0,
		feverUntil = 0,
		lastCollectAt = -100,
		lastDashAt = -100,
		orbsCollected = 0,
		bestCombo = 0,
		jackpots = 0,
		funnelStage = 0,
	}
end

function DomainKernel.computeRebirthCost(rebirths: number): number
	local clamped = math.max(0, math.floor(rebirths))
	return math.floor(Config.REBIRTH_BASE_COST * (Config.REBIRTH_GROWTH ^ clamped))
end

function DomainKernel.computeRebirthBonus(rebirths: number): number
	local bonus = 1 + math.max(0, rebirths) * Config.REBIRTH_BONUS_STEP
	return math.min(Config.MAX_REBIRTH_BONUS, bonus)
end

function DomainKernel.computeEffectiveMultiplier(combo: number, isFever: boolean): number
	local c = math.max(1, math.min(Config.MAX_COMBO, combo))
	local comboMult = math.min(8, 1 + (c - 1) * Config.COMBO_STEP_BONUS)
	local feverMult = if isFever then Config.FEVER_MULTIPLIER else 1
	return math.min(Config.MAX_MULTIPLIER, comboMult * feverMult)
end

function DomainKernel.rollTierBps(rollBps: number, pityCount: number): (TierDef, boolean)
	local jackpot = Tiers[#Tiers]
	if pityCount >= Config.PITY_HARD_CAP - 1 then
		return jackpot, true
	end
	local safeRoll = math.max(0, math.min(Config.TOTAL_BPS - 1, math.floor(rollBps)))
	local boostedJackpot = math.min(Config.TOTAL_BPS, jackpot.weightBps + math.max(0, pityCount) * Config.PITY_SLOPE_BPS)
	if safeRoll < boostedJackpot then
		return jackpot, false
	end
	local remainingBps = Config.TOTAL_BPS - boostedJackpot
	local nonJackpotSum = Config.TOTAL_BPS - jackpot.weightBps
	if remainingBps <= 0 or nonJackpotSum <= 0 then
		return Tiers[1], false
	end
	local scaled = ((safeRoll - boostedJackpot) * nonJackpotSum) // remainingBps
	local acc = 0
	for i = 1, #Tiers - 1 do
		acc += Tiers[i].weightBps
		if scaled < acc then
			return Tiers[i], false
		end
	end
	return Tiers[1], false
end

function DomainKernel.applyOrbCollection(state: PlayerState, nowSec: number, rollBps: number): CollectionResult
	local withinCombo = (nowSec - state.lastCollectAt) <= Config.COMBO_WINDOW_SEC
	local nextCombo = if withinCombo then math.min(Config.MAX_COMBO, state.combo + 1) else 1
	local feverTriggered = false
	if nextCombo >= Config.FEVER_THRESHOLD_COMBO and nowSec >= state.feverUntil then
		state.feverUntil = nowSec + Config.FEVER_DURATION_SEC
		feverTriggered = true
	end
	local isFever = nowSec < state.feverUntil
	local tier, pityTriggered = DomainKernel.rollTierBps(rollBps, state.pityCount)
	local mult = DomainKernel.computeEffectiveMultiplier(nextCombo, isFever)
	local rebirthBonus = DomainKernel.computeRebirthBonus(state.rebirths)
	local coinsGained = math.floor(Config.BASE_ORB_COINS * tier.coinMult * mult * rebirthBonus + 0.5)

	state.coins += coinsGained
	state.totalEarned += coinsGained
	state.combo = nextCombo
	state.lastCollectAt = nowSec
	state.orbsCollected += 1
	if nextCombo > state.bestCombo then
		state.bestCombo = nextCombo
	end
	if tier.id == "Jackpot" then
		state.pityCount = 0
		state.jackpots += 1
	else
		state.pityCount = math.min(Config.PITY_HARD_CAP - 1, state.pityCount + 1)
	end

	return {
		tier = tier,
		coinsGained = coinsGained,
		combo = nextCombo,
		multiplier = mult,
		pityTriggered = pityTriggered,
		feverTriggered = feverTriggered,
		newPityCount = state.pityCount,
	}
end

function DomainKernel.tryRebirth(state: PlayerState): (boolean, number)
	local cost = DomainKernel.computeRebirthCost(state.rebirths)
	if state.coins < cost then
		return false, cost
	end
	state.coins = 0
	state.combo = 0
	state.pityCount = 0
	state.feverUntil = 0
	state.rebirths += 1
	return true, DomainKernel.computeRebirthCost(state.rebirths)
end

function DomainKernel.validateOrbIndex(raw: any, maxOrbs: number): number?
	if typeof(raw) ~= "number" then
		return nil
	end
	if raw ~= raw or raw == math.huge or raw == -math.huge then
		return nil
	end
	local idx = math.floor(raw)
	if idx < 1 or idx > maxOrbs then
		return nil
	end
	return idx
end

function DomainKernel.validateDashDir(raw: any): Vector3?
	if typeof(raw) ~= "Vector3" then
		return nil
	end
	local flat = Vector3.new(raw.X, 0, raw.Z)
	local mag = flat.Magnitude
	if mag ~= mag or mag < 0.05 or mag > 100 then
		return nil
	end
	return flat.Unit
end

return DomainKernel
`;
}

function generateArenaLayoutLuau(challenge, arena) {
  const a = challenge.arena;
  const padLines = arena.jumpPads.map((p) =>
    `\t{ id = ${p.id}, name = ${JSON.stringify(p.name)}, x = ${p.x}, y = ${p.y}, z = ${p.z}, radius = ${p.radius} },`
  );
  const orbLines = arena.orbs.map((o) =>
    `\t{ id = ${o.id}, x = ${o.x}, y = ${o.y}, z = ${o.z}, radius = ${o.radius}, visualTier = ${JSON.stringify(o.visualTier)} },`
  );
  const mstLines = arena.mstEdges.map((e) =>
    `\t{ from = ${e.from}, to = ${e.to}, dist = ${e.dist} },`
  );
  return `--!strict
export type JumpPadDef = {
	id: number,
	name: string,
	x: number,
	y: number,
	z: number,
	radius: number,
}

export type OrbDef = {
	id: number,
	x: number,
	y: number,
	z: number,
	radius: number,
	visualTier: string,
}

export type MstEdge = {
	from: number,
	to: number,
	dist: number,
}

local ArenaLayout = {}

ArenaLayout.ArenaConfig = {
	ARENA_RADIUS = ${a.arenaRadius},
	SPIRE_CLEAR_RADIUS = ${a.spireClearRadius},
	ORB_COUNT = ${a.orbCount},
	ORB_RADIUS = ${a.orbRadius},
	MIN_SEPARATION = ${a.minSeparation},
	MAX_CHAIN_STEP = ${a.maxChainStep},
	GROUND_Y = ${a.groundY},
}

ArenaLayout.Spire = {
	x = 0,
	y = ${a.groundY},
	z = 0,
	radius = 7.5,
}

ArenaLayout.JumpPads = {
${padLines.join('\n')}
} :: { JumpPadDef }

ArenaLayout.Orbs = {
${orbLines.join('\n')}
} :: { OrbDef }

ArenaLayout.ReachabilityMST = {
${mstLines.join('\n')}
} :: { MstEdge }

return ArenaLayout
`;
}

function generateServerScriptLuau(challenge) {
  return `--!strict
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local CollectionService = game:GetService("CollectionService")
local DataStoreService = game:GetService("DataStoreService")
local PolicyService = game:GetService("PolicyService")
local AnalyticsService = game:GetService("AnalyticsService")
local Lighting = game:GetService("Lighting")

local Shared = ReplicatedStorage:WaitForChild("Shared")
local DomainKernel = require(Shared:WaitForChild("DomainKernel"))
local ArenaLayout = require(Shared:WaitForChild("ArenaLayout"))

local DATA_STORE = DataStoreService:GetDataStore("DopamineSurge_V1")
local RNG = Random.new(${challenge.seed})
local ORB_RESPAWN_SEC = 5.5
local DASH_COOLDOWN_SEC = 2.0

local playerStates: { [number]: DomainKernel.PlayerState } = {}
local sessionLoaded: { [number]: boolean } = {}
local paidRandomRestricted: { [number]: boolean } = {}
local orbParts: { [number]: BasePart } = {}
local orbReadyAt: { [number]: number } = {}
local padCooldowns: { [number]: number } = {}

local function ensureFolder(parent: Instance, name: string): Folder
	local existing = parent:FindFirstChild(name)
	if existing and existing:IsA("Folder") then
		return existing
	end
	local folder = Instance.new("Folder")
	folder.Name = name
	folder.Parent = parent
	return folder
end

local function ensureRemoteEvent(parent: Instance, name: string): RemoteEvent
	local existing = parent:FindFirstChild(name)
	if existing and existing:IsA("RemoteEvent") then
		return existing
	end
	local ev = Instance.new("RemoteEvent")
	ev.Name = name
	ev.Parent = parent
	return ev
end

local remotes = ensureFolder(ReplicatedStorage, "DDDRemotes")
local requestCollect = remotes:FindFirstChild("RequestCollect") :: RemoteEvent?
if not requestCollect then
	local ev = Instance.new("RemoteEvent")
	ev.Name = "RequestCollect"
	ev.Parent = remotes
	requestCollect = ev
end
local requestDash = remotes:FindFirstChild("RequestDash") :: RemoteEvent?
if not requestDash then
	local ev = Instance.new("RemoteEvent")
	ev.Name = "RequestDash"
	ev.Parent = remotes
	requestDash = ev
end
local requestRebirth = remotes:FindFirstChild("RequestRebirth") :: RemoteEvent?
if not requestRebirth then
	local ev = Instance.new("RemoteEvent")
	ev.Name = "RequestRebirth"
	ev.Parent = remotes
	requestRebirth = ev
end
local stateSync = ensureRemoteEvent(remotes, "StateSync")
local juiceEvent = ensureRemoteEvent(remotes, "JuiceEvent")

local function logFunnelStep(player: Player, state: DomainKernel.PlayerState, step: number, stepName: string)
	if state.funnelStage >= step then
		return
	end
	state.funnelStage = step
	pcall(function()
		AnalyticsService:LogOnboardingFunnelStepEvent(player, step, stepName)
	end)
end

local function updateLeaderstats(player: Player, state: DomainKernel.PlayerState)
	local ls = player:FindFirstChild("leaderstats")
	if not ls then
		return
	end
	local coinsVal = ls:FindFirstChild("Coins")
	if coinsVal and coinsVal:IsA("IntValue") then
		coinsVal.Value = state.coins
	end
	local rebirthsVal = ls:FindFirstChild("Rebirths")
	if rebirthsVal and rebirthsVal:IsA("IntValue") then
		rebirthsVal.Value = state.rebirths
	end
	local bestComboVal = ls:FindFirstChild("BestCombo")
	if bestComboVal and bestComboVal:IsA("IntValue") then
		bestComboVal.Value = state.bestCombo
	end
end

local function pushState(player: Player)
	local state = playerStates[player.UserId]
	if not state then
		return
	end
	updateLeaderstats(player, state)
	local now = os.clock()
	local isFever = now < state.feverUntil
	local payload = {
		coins = state.coins,
		combo = state.combo,
		bestCombo = state.bestCombo,
		pityCount = state.pityCount,
		pityHardCap = DomainKernel.Config.PITY_HARD_CAP,
		rebirths = state.rebirths,
		rebirthCost = DomainKernel.computeRebirthCost(state.rebirths),
		rebirthBonus = DomainKernel.computeRebirthBonus(state.rebirths),
		feverRemaining = math.max(0, state.feverUntil - now),
		feverDuration = DomainKernel.Config.FEVER_DURATION_SEC,
		multiplier = DomainKernel.computeEffectiveMultiplier(math.max(1, state.combo), isFever),
		comboWindowRemaining = math.max(0, DomainKernel.Config.COMBO_WINDOW_SEC - (now - state.lastCollectAt)),
		comboWindowSec = DomainKernel.Config.COMBO_WINDOW_SEC,
		jackpots = state.jackpots,
		policyRestricted = paidRandomRestricted[player.UserId] == true,
	}
	stateSync:FireClient(player, payload)
end

local function buildArena()
	local old = workspace:FindFirstChild("SurgeArena")
	if old then
		old:Destroy()
	end
	local arenaFolder = Instance.new("Folder")
	arenaFolder.Name = "SurgeArena"
	arenaFolder.Parent = workspace

	Lighting.ClockTime = 0.5
	Lighting.Brightness = 2.0
	Lighting.Ambient = Color3.fromRGB(28, 32, 58)
	Lighting.OutdoorAmbient = Color3.fromRGB(36, 44, 78)

	local floor = Instance.new("Part")
	floor.Name = "ArenaFloor"
	floor.Shape = Enum.PartType.Cylinder
	floor.Size = Vector3.new(2, ArenaLayout.ArenaConfig.ARENA_RADIUS * 2, ArenaLayout.ArenaConfig.ARENA_RADIUS * 2)
	floor.CFrame = CFrame.new(0, ArenaLayout.ArenaConfig.GROUND_Y - 1, 0) * CFrame.Angles(0, 0, math.pi / 2)
	floor.Material = Enum.Material.Basalt
	floor.Color = Color3.fromRGB(20, 24, 38)
	floor.Anchored = true
	floor.Parent = arenaFolder

	local ringRadii = { 26, 48, 70 }
	local ringColors = {
		Color3.fromRGB(0, 229, 255),
		Color3.fromRGB(168, 85, 247),
		Color3.fromRGB(255, 110, 199),
	}
	for i, r in ringRadii do
		local ring = Instance.new("Part")
		ring.Name = "NeonRing_" .. tostring(i)
		ring.Shape = Enum.PartType.Cylinder
		ring.Size = Vector3.new(0.25, r * 2, r * 2)
		ring.CFrame = CFrame.new(0, ArenaLayout.ArenaConfig.GROUND_Y + 0.02 + i * 0.01, 0) * CFrame.Angles(0, 0, math.pi / 2)
		ring.Material = Enum.Material.Neon
		ring.Color = ringColors[i]
		ring.Transparency = 0.85
		ring.CanCollide = false
		ring.Anchored = true
		ring.Parent = arenaFolder
	end

	local spireBase = Instance.new("Part")
	spireBase.Name = "JackpotSpireBase"
	spireBase.Shape = Enum.PartType.Cylinder
	spireBase.Size = Vector3.new(2.5, 15, 15)
	spireBase.CFrame = CFrame.new(0, 1.25, 0) * CFrame.Angles(0, 0, math.pi / 2)
	spireBase.Material = Enum.Material.Slate
	spireBase.Color = Color3.fromRGB(36, 40, 64)
	spireBase.Anchored = true
	spireBase.Parent = arenaFolder

	local spireCore = Instance.new("Part")
	spireCore.Name = "JackpotSpireCore"
	spireCore.Shape = Enum.PartType.Ball
	spireCore.Size = Vector3.new(7, 7, 7)
	spireCore.Position = Vector3.new(0, 10, 0)
	spireCore.Material = Enum.Material.Neon
	spireCore.Color = Color3.fromRGB(255, 208, 64)
	spireCore.Anchored = true
	spireCore.Parent = arenaFolder

	local spireLight = Instance.new("PointLight")
	spireLight.Color = Color3.fromRGB(255, 208, 64)
	spireLight.Brightness = 3.0
	spireLight.Range = 42
	spireLight.Parent = spireCore

	for _, existing in workspace:GetChildren() do
		if existing:IsA("SpawnLocation") then
			if Vector3.new(existing.Position.X, 0, existing.Position.Z).Magnitude < 9 then
				existing.Neutral = false
				existing.Enabled = false
			end
		end
	end

	local spawnPad = Instance.new("SpawnLocation")
	spawnPad.Name = "ArenaSpawn"
	spawnPad.Size = Vector3.new(6, 1, 6)
	spawnPad.Position = Vector3.new(0, ArenaLayout.ArenaConfig.GROUND_Y + 0.5, 10.5)
	spawnPad.Anchored = true
	spawnPad.Material = Enum.Material.Neon
	spawnPad.Color = Color3.fromRGB(0, 229, 255)
	spawnPad.Neutral = true
	spawnPad.Duration = 0
	spawnPad.Parent = arenaFolder

	for _, padDef in ArenaLayout.JumpPads do
		local pad = Instance.new("Part")
		pad.Name = padDef.name
		pad.Shape = Enum.PartType.Cylinder
		pad.Size = Vector3.new(1.0, padDef.radius * 2, padDef.radius * 2)
		pad.CFrame = CFrame.new(padDef.x, padDef.y, padDef.z) * CFrame.Angles(0, 0, math.pi / 2)
		pad.Material = Enum.Material.Neon
		pad.Color = Color3.fromRGB(0, 255, 170)
		pad.Anchored = true
		pad.Parent = arenaFolder

		local light = Instance.new("PointLight")
		light.Color = Color3.fromRGB(0, 255, 170)
		light.Brightness = 2.0
		light.Range = 18
		light.Parent = pad

		pad.Touched:Connect(function(hit: BasePart)
			local char = hit.Parent
			if not char then
				return
			end
			local plr = Players:GetPlayerFromCharacter(char)
			if not plr then
				return
			end
			local now = os.clock()
			if now - (padCooldowns[plr.UserId] or 0) < 0.75 then
				return
			end
			padCooldowns[plr.UserId] = now
			local hrp = char:FindFirstChild("HumanoidRootPart")
			if hrp and hrp:IsA("BasePart") then
				local att = hrp:FindFirstChild("JumpBoostAtt")
				if not att then
					att = Instance.new("Attachment")
					att.Name = "JumpBoostAtt"
					att.Parent = hrp
				end
				local lv = Instance.new("LinearVelocity")
				lv.Attachment0 = att :: Attachment
				lv.MaxForce = 120000
				local inward = Vector3.new(-padDef.x, 0, -padDef.z)
				local horiz = if inward.Magnitude > 0.1 then inward.Unit * 32 else Vector3.zero
				lv.VectorVelocity = horiz + Vector3.new(0, 68, 0)
				lv.Parent = hrp
				task.delay(0.18, function()
					if lv.Parent then
						lv:Destroy()
					end
				end)
			end
		end)
	end

	local tierColorById: { [string]: Color3 } = {}
	for _, t in DomainKernel.Tiers do
		tierColorById[t.id] = t.color
	end

	for _, orbDef in ArenaLayout.Orbs do
		local orb = Instance.new("Part")
		orb.Name = "SurgeOrb_" .. tostring(orbDef.id)
		orb.Shape = Enum.PartType.Ball
		local d = orbDef.radius * 2
		orb.Size = Vector3.new(d, d, d)
		orb.Position = Vector3.new(orbDef.x, orbDef.y, orbDef.z)
		orb.Material = Enum.Material.Neon
		orb.Color = tierColorById[orbDef.visualTier] or Color3.fromRGB(0, 229, 255)
		orb.Anchored = true
		orb.CanCollide = false
		orb:SetAttribute("OrbId", orbDef.id)
		orb:SetAttribute("BaseY", orbDef.y)
		orb.Parent = arenaFolder
		CollectionService:AddTag(orb, "SurgeOrb")

		local light = Instance.new("PointLight")
		light.Color = orb.Color
		light.Brightness = 1.8
		light.Range = 14
		light.Parent = orb

		local sparks = Instance.new("ParticleEmitter")
		sparks.Rate = 8
		sparks.Lifetime = NumberRange.new(0.4, 0.8)
		sparks.Speed = NumberRange.new(1, 3)
		sparks.LightEmission = 1
		sparks.Color = ColorSequence.new(orb.Color)
		sparks.Parent = orb

		orbParts[orbDef.id] = orb
		orbReadyAt[orbDef.id] = 0
	end
end

local function handleCollectOrb(player: Player, orbId: number)
	local state = playerStates[player.UserId]
	local orb = orbParts[orbId]
	if not state or not orb then
		return
	end
	local now = os.clock()
	if now < (orbReadyAt[orbId] or 0) then
		return
	end
	if now - state.lastCollectAt < DomainKernel.Config.COLLECT_COOLDOWN_SEC then
		return
	end
	local char = player.Character
	local hrp = if char then char:FindFirstChild("HumanoidRootPart") else nil
	if not hrp or not hrp:IsA("BasePart") then
		return
	end
	if (hrp.Position - orb.Position).Magnitude > DomainKernel.Config.MAX_COLLECT_DISTANCE then
		return
	end

	orbReadyAt[orbId] = now + ORB_RESPAWN_SEC
	orb.Transparency = 0.88
	local light = orb:FindFirstChildOfClass("PointLight")
	if light then
		light.Enabled = false
	end
	local pos = orb.Position

	local rollBps = RNG:NextInteger(0, DomainKernel.Config.TOTAL_BPS - 1)
	local res = DomainKernel.applyOrbCollection(state, now, rollBps)

	logFunnelStep(player, state, 2, "FirstOrbCollected")
	if res.feverTriggered then
		logFunnelStep(player, state, 3, "FirstFeverTriggered")
	end

	juiceEvent:FireClient(player, {
		kind = "collect",
		position = pos,
		tierId = res.tier.id,
		coinsGained = res.coinsGained,
		combo = res.combo,
		multiplier = res.multiplier,
		pityTriggered = res.pityTriggered,
		feverTriggered = res.feverTriggered,
		color = res.tier.color,
	})
	pushState(player)

	task.delay(ORB_RESPAWN_SEC, function()
		if orb.Parent then
			orb.Transparency = 0
			if light then
				light.Enabled = true
			end
		end
	end)
end

(requestCollect :: RemoteEvent).OnServerEvent:Connect(function(player: Player, rawOrbId: any)
	if typeof(rawOrbId) ~= "number" then
		return
	end
	local orbId = DomainKernel.validateOrbIndex(rawOrbId, #ArenaLayout.Orbs)
	if not orbId then
		return
	end
	handleCollectOrb(player, orbId)
end)

(requestDash :: RemoteEvent).OnServerEvent:Connect(function(player: Player, rawDir: any)
	if typeof(rawDir) ~= "Vector3" then
		return
	end
	local state = playerStates[player.UserId]
	if not state then
		return
	end
	local now = os.clock()
	if now - state.lastDashAt < DASH_COOLDOWN_SEC then
		return
	end
	local dir = DomainKernel.validateDashDir(rawDir)
	if not dir then
		return
	end
	local char = player.Character
	local hrp = if char then char:FindFirstChild("HumanoidRootPart") else nil
	if not hrp or not hrp:IsA("BasePart") then
		return
	end
	state.lastDashAt = now
	juiceEvent:FireClient(player, {
		kind = "dash",
		direction = dir,
		cooldownSec = DASH_COOLDOWN_SEC,
	})
end)

(requestRebirth :: RemoteEvent).OnServerEvent:Connect(function(player: Player, confirmFlag: any)
	if typeof(confirmFlag) ~= "boolean" or confirmFlag ~= true then
		return
	end
	local state = playerStates[player.UserId]
	if not state then
		return
	end
	local ok, _nextCost = DomainKernel.tryRebirth(state)
	if not ok then
		return
	end
	logFunnelStep(player, state, 4, "FirstRebirthCompleted")
	juiceEvent:FireClient(player, {
		kind = "rebirth",
		rebirths = state.rebirths,
		bonus = DomainKernel.computeRebirthBonus(state.rebirths),
	})
	pushState(player)
end)

local function savePlayerData(player: Player)
	local userId = player.UserId
	local state = playerStates[userId]
	if not state or sessionLoaded[userId] ~= true then
		return
	end
	local key = "player_" .. tostring(userId)
	local ok, err = pcall(function()
		DATA_STORE:UpdateAsync(key, function(existing: any)
			local data = if typeof(existing) == "table" then existing else {}
			data.DataVersion = DomainKernel.Config.DATA_VERSION
			data.coins = state.coins
			data.totalEarned = state.totalEarned
			data.rebirths = state.rebirths
			data.bestCombo = state.bestCombo
			data.jackpots = state.jackpots
			data.orbsCollected = state.orbsCollected
			data.funnelStage = state.funnelStage
			return data
		end)
	end)
	if not ok then
		warn("[DopamineSurge] Save failed for " .. tostring(userId) .. ": " .. tostring(err))
	end
end

local function onPlayerAdded(player: Player)
	local state = DomainKernel.newPlayerState()
	playerStates[player.UserId] = state
	sessionLoaded[player.UserId] = false

	local ls = Instance.new("Folder")
	ls.Name = "leaderstats"
	local coinsVal = Instance.new("IntValue")
	coinsVal.Name = "Coins"
	coinsVal.Value = 0
	coinsVal.Parent = ls
	local rebirthsVal = Instance.new("IntValue")
	rebirthsVal.Name = "Rebirths"
	rebirthsVal.Value = 0
	rebirthsVal.Parent = ls
	local bestComboVal = Instance.new("IntValue")
	bestComboVal.Name = "BestCombo"
	bestComboVal.Value = 0
	bestComboVal.Parent = ls
	ls.Parent = player

	local policyOk, policyInfo = pcall(function()
		return PolicyService:GetPolicyInfoForPlayerAsync(player)
	end)
	if policyOk and typeof(policyInfo) == "table" then
		paidRandomRestricted[player.UserId] = policyInfo.ArePaidRandomItemsRestricted == true
	else
		paidRandomRestricted[player.UserId] = true
	end

	local key = "player_" .. tostring(player.UserId)
	local loadOk, saved = pcall(function()
		return DATA_STORE:GetAsync(key)
	end)
	if loadOk then
		sessionLoaded[player.UserId] = true
		if typeof(saved) == "table" then
			state.coins = if typeof(saved.coins) == "number" then saved.coins else 0
			state.totalEarned = if typeof(saved.totalEarned) == "number" then saved.totalEarned else 0
			state.rebirths = if typeof(saved.rebirths) == "number" then saved.rebirths else 0
			state.bestCombo = if typeof(saved.bestCombo) == "number" then saved.bestCombo else 0
			state.jackpots = if typeof(saved.jackpots) == "number" then saved.jackpots else 0
			state.orbsCollected = if typeof(saved.orbsCollected) == "number" then saved.orbsCollected else 0
			state.funnelStage = if typeof(saved.funnelStage) == "number" then saved.funnelStage else 0
		end
	end

	logFunnelStep(player, state, 1, "JoinedArena")
	pushState(player)
end

Players.PlayerAdded:Connect(onPlayerAdded)
Players.PlayerRemoving:Connect(function(player: Player)
	savePlayerData(player)
	playerStates[player.UserId] = nil
	sessionLoaded[player.UserId] = nil
	paidRandomRestricted[player.UserId] = nil
	padCooldowns[player.UserId] = nil
end)

for _, plr in Players:GetPlayers() do
	task.spawn(onPlayerAdded, plr)
end

game:BindToClose(function()
	for _, plr in Players:GetPlayers() do
		savePlayerData(plr)
	end
end)

buildArena()

for orbId, orb in orbParts do
	orb.Touched:Connect(function(hit: BasePart)
		local char = hit.Parent
		if not char then
			return
		end
		local plr = Players:GetPlayerFromCharacter(char)
		if plr then
			handleCollectOrb(plr, orbId)
		end
	end)
end

task.spawn(function()
	while true do
		task.wait(0.05)
		local t = os.clock()
		for orbId, orb in orbParts do
			if orb.Parent then
				local baseY = (orb:GetAttribute("BaseY") :: number?) or 3.5
				local bob = math.sin(t * 2.8 + orbId * 0.7) * 0.45
				orb.Position = Vector3.new(orb.Position.X, baseY + bob, orb.Position.Z)
			end
		end
	end
end)
`;
}

function generateClientScriptLuau(challenge) {
  return `--!strict
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local TweenService = game:GetService("TweenService")
local UserInputService = game:GetService("UserInputService")
local SoundService = game:GetService("SoundService")
local CollectionService = game:GetService("CollectionService")

local player = Players.LocalPlayer
local camera = workspace.CurrentCamera

local remotes = ReplicatedStorage:WaitForChild("DDDRemotes")
local requestCollect = remotes:WaitForChild("RequestCollect") :: RemoteEvent
local requestDash = remotes:WaitForChild("RequestDash") :: RemoteEvent
local requestRebirth = remotes:WaitForChild("RequestRebirth") :: RemoteEvent
local stateSync = remotes:WaitForChild("StateSync") :: RemoteEvent
local juiceEvent = remotes:WaitForChild("JuiceEvent") :: RemoteEvent

local PENTATONIC = { 1.0, 1.122, 1.26, 1.498, 1.682, 2.0, 2.245, 2.52 }

local ui = Instance.new("ScreenGui")
ui.Name = "DopamineSurgeHUD"
ui.ResetOnSpawn = false
ui.IgnoreGuiInset = true

local topCard = Instance.new("Frame")
topCard.Name = "TopCard"
topCard.Size = UDim2.new(0, 320, 0, 118)
topCard.Position = UDim2.new(0, 20, 0, 20)
topCard.BackgroundColor3 = Color3.fromRGB(16, 20, 34)
topCard.BackgroundTransparency = 0.16
topCard.BorderSizePixel = 0
topCard.Parent = ui

local cardCorner = Instance.new("UICorner")
cardCorner.CornerRadius = UDim.new(0, 14)
cardCorner.Parent = topCard

local cardStroke = Instance.new("UIStroke")
cardStroke.Color = Color3.fromRGB(0, 229, 255)
cardStroke.Thickness = 2
cardStroke.Parent = topCard

local coinsLabel = Instance.new("TextLabel")
coinsLabel.Name = "CoinsLabel"
coinsLabel.Size = UDim2.new(1, -24, 0, 34)
coinsLabel.Position = UDim2.new(0, 12, 0, 8)
coinsLabel.BackgroundTransparency = 1
coinsLabel.Font = Enum.Font.GothamBlack
coinsLabel.TextSize = 24
coinsLabel.TextXAlignment = Enum.TextXAlignment.Left
coinsLabel.TextColor3 = Color3.fromRGB(255, 220, 96)
coinsLabel.Text = "COINS: 0"
coinsLabel.Parent = topCard

local comboLabel = Instance.new("TextLabel")
comboLabel.Name = "ComboLabel"
comboLabel.Size = UDim2.new(1, -24, 0, 24)
comboLabel.Position = UDim2.new(0, 12, 0, 44)
comboLabel.BackgroundTransparency = 1
comboLabel.Font = Enum.Font.GothamBold
comboLabel.TextSize = 16
comboLabel.TextXAlignment = Enum.TextXAlignment.Left
comboLabel.TextColor3 = Color3.fromRGB(0, 229, 255)
comboLabel.Text = "COMBO x1.0  |  PITY 0/${challenge.economy.pityHardCap}"
comboLabel.Parent = topCard

local comboScale = Instance.new("UIScale")
comboScale.Scale = 1
comboScale.Parent = comboLabel

local feverBg = Instance.new("Frame")
feverBg.Name = "FeverBarBg"
feverBg.Size = UDim2.new(1, -24, 0, 12)
feverBg.Position = UDim2.new(0, 12, 0, 74)
feverBg.BackgroundColor3 = Color3.fromRGB(36, 42, 68)
feverBg.BorderSizePixel = 0
feverBg.Parent = topCard

local feverFill = Instance.new("Frame")
feverFill.Name = "FeverFill"
feverFill.Size = UDim2.new(0, 0, 1, 0)
feverFill.BackgroundColor3 = Color3.fromRGB(255, 110, 199)
feverFill.BorderSizePixel = 0
feverFill.Parent = feverBg

local pityBg = Instance.new("Frame")
pityBg.Name = "PityBarBg"
pityBg.Size = UDim2.new(1, -24, 0, 8)
pityBg.Position = UDim2.new(0, 12, 0, 94)
pityBg.BackgroundColor3 = Color3.fromRGB(36, 42, 68)
pityBg.BorderSizePixel = 0
pityBg.Parent = topCard

local pityFill = Instance.new("Frame")
pityFill.Name = "PityFill"
pityFill.Size = UDim2.new(0, 0, 1, 0)
pityFill.BackgroundColor3 = Color3.fromRGB(255, 208, 64)
pityFill.BorderSizePixel = 0
pityFill.Parent = pityBg

local rebirthBtn = Instance.new("TextButton")
rebirthBtn.Name = "RebirthButton"
rebirthBtn.Size = UDim2.new(0, 196, 0, 44)
rebirthBtn.Position = UDim2.new(1, -216, 1, -66)
rebirthBtn.BackgroundColor3 = Color3.fromRGB(168, 85, 247)
rebirthBtn.TextColor3 = Color3.fromRGB(255, 255, 255)
rebirthBtn.Font = Enum.Font.GothamBlack
rebirthBtn.TextSize = 15
rebirthBtn.Text = "REBIRTH (${challenge.economy.rebirthBaseCost})"
rebirthBtn.BorderSizePixel = 0
rebirthBtn.Parent = ui

local rbCorner = Instance.new("UICorner")
rbCorner.CornerRadius = UDim.new(0, 12)
rbCorner.Parent = rebirthBtn

local dashPill = Instance.new("TextLabel")
dashPill.Name = "DashPill"
dashPill.Size = UDim2.new(0, 150, 0, 36)
dashPill.Position = UDim2.new(0, 20, 1, -58)
dashPill.BackgroundColor3 = Color3.fromRGB(0, 196, 224)
dashPill.TextColor3 = Color3.fromRGB(12, 16, 28)
dashPill.Font = Enum.Font.GothamBlack
dashPill.TextSize = 14
dashPill.Text = "[Q] DASH READY"
dashPill.BorderSizePixel = 0
dashPill.Parent = ui

local dpCorner = Instance.new("UICorner")
dpCorner.CornerRadius = UDim.new(0, 10)
dpCorner.Parent = dashPill

local playerGui = player:WaitForChild("PlayerGui")
ui.Parent = playerGui

local chime = Instance.new("Sound")
chime.Name = "OrbChime"
chime.SoundId = "rbxassetid://9114488953"
chime.Volume = 0.45
chime.Parent = SoundService

local trauma = 0
local targetFov = 70
local lastDashTrigger = -10
local lastStateCoins = 0
local lastRebirthCost = ${challenge.economy.rebirthBaseCost}
local localCollectDebounce: { [number]: number } = {}

local function popComboBadge()
	comboScale.Scale = 1.24
	local tw = TweenService:Create(comboScale, TweenInfo.new(0.22, Enum.EasingStyle.Back, Enum.EasingDirection.Out), {
		Scale = 1.0,
	})
	tw:Play()
end

local function spawnFloatingPopup(worldPos: Vector3, text: string, color: Color3)
	local anchor = Instance.new("Part")
	anchor.Name = "PopupAnchor"
	anchor.Size = Vector3.new(0.2, 0.2, 0.2)
	anchor.Anchored = true
	anchor.CanCollide = false
	anchor.Transparency = 1
	anchor.Position = worldPos + Vector3.new(0, 2.2, 0)
	anchor.Parent = workspace

	local bb = Instance.new("BillboardGui")
	bb.Size = UDim2.new(0, 180, 0, 48)
	bb.AlwaysOnTop = true
	bb.Adornee = anchor

	local lbl = Instance.new("TextLabel")
	lbl.Size = UDim2.new(1, 0, 1, 0)
	lbl.BackgroundTransparency = 1
	lbl.Font = Enum.Font.GothamBlack
	lbl.TextSize = 24
	lbl.TextColor3 = color
	lbl.TextStrokeTransparency = 0.2
	lbl.Text = text
	lbl.Parent = bb
	bb.Parent = anchor

	local rise = TweenService:Create(anchor, TweenInfo.new(0.75, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), {
		Position = anchor.Position + Vector3.new(0, 4.5, 0),
	})
	local fade = TweenService:Create(lbl, TweenInfo.new(0.75, Enum.EasingStyle.Quad, Enum.EasingDirection.In), {
		TextTransparency = 1,
		TextStrokeTransparency = 1,
	})
	rise:Play()
	fade:Play()
	task.delay(0.8, function()
		if anchor.Parent then
			anchor:Destroy()
		end
	end)
end

local function performDashImpulse(dir: Vector3)
	local char = player.Character
	local hrp = if char then char:FindFirstChild("HumanoidRootPart") else nil
	if not hrp or not hrp:IsA("BasePart") then
		return
	end
	local att = hrp:FindFirstChild("DashAtt")
	if not att then
		att = Instance.new("Attachment")
		att.Name = "DashAtt"
		att.Parent = hrp
	end
	local lv = Instance.new("LinearVelocity")
	lv.Attachment0 = att :: Attachment
	lv.MaxForce = 90000
	lv.VectorVelocity = dir * 68
	lv.Parent = hrp
	targetFov = 86
	trauma = math.min(1, trauma + 0.25)
	task.delay(0.16, function()
		if lv.Parent then
			lv:Destroy()
		end
	end)
end

stateSync.OnClientEvent:Connect(function(payload: any)
	if typeof(payload) ~= "table" then
		return
	end
	local coins = if typeof(payload.coins) == "number" then payload.coins else 0
	local combo = if typeof(payload.combo) == "number" then payload.combo else 0
	local mult = if typeof(payload.multiplier) == "number" then payload.multiplier else 1
	local pity = if typeof(payload.pityCount) == "number" then payload.pityCount else 0
	local pityCap = if typeof(payload.pityHardCap) == "number" then payload.pityHardCap else ${challenge.economy.pityHardCap}
	local feverRem = if typeof(payload.feverRemaining) == "number" then payload.feverRemaining else 0
	local feverDur = if typeof(payload.feverDuration) == "number" then payload.feverDuration else ${challenge.economy.feverDurationSec}
	local rbCost = if typeof(payload.rebirthCost) == "number" then payload.rebirthCost else ${challenge.economy.rebirthBaseCost}

	lastStateCoins = coins
	lastRebirthCost = rbCost
	coinsLabel.Text = "COINS: " .. tostring(coins)
	comboLabel.Text = string.format("COMBO %d (x%.1f)  |  PITY %d/%d", combo, mult, pity, pityCap)

	local pityRatio = math.clamp(pity / math.max(1, pityCap), 0, 1)
	TweenService:Create(pityFill, TweenInfo.new(0.15), { Size = UDim2.new(pityRatio, 0, 1, 0) }):Play()

	local feverRatio = math.clamp(feverRem / math.max(0.1, feverDur), 0, 1)
	TweenService:Create(feverFill, TweenInfo.new(0.15), { Size = UDim2.new(feverRatio, 0, 1, 0) }):Play()
	if feverRem > 0 then
		targetFov = 84
		cardStroke.Color = Color3.fromRGB(255, 110, 199)
	else
		targetFov = 70
		cardStroke.Color = Color3.fromRGB(0, 229, 255)
	end

	local ready = coins >= rbCost
	rebirthBtn.Text = if ready then "REBIRTH NOW!" else ("REBIRTH (" .. tostring(rbCost) .. ")")
	rebirthBtn.BackgroundColor3 = if ready then Color3.fromRGB(255, 196, 48) else Color3.fromRGB(110, 72, 160)
end)

juiceEvent.OnClientEvent:Connect(function(payload: any)
	if typeof(payload) ~= "table" then
		return
	end
	if payload.kind == "collect" then
		local combo = if typeof(payload.combo) == "number" then payload.combo else 1
		local pitchIdx = ((combo - 1) % #PENTATONIC) + 1
		chime.PlaybackSpeed = PENTATONIC[pitchIdx]
		chime:Play()
		popComboBadge()
		local pos = if typeof(payload.position) == "Vector3" then payload.position else Vector3.zero
		local gain = if typeof(payload.coinsGained) == "number" then payload.coinsGained else 0
		local tierId = if typeof(payload.tierId) == "string" then payload.tierId else "Standard"
		local col = if typeof(payload.color) == "Color3" then payload.color else Color3.fromRGB(0, 229, 255)
		local tag = if tierId == "Jackpot" then ("JACKPOT! +" .. tostring(gain)) else ("+" .. tostring(gain))
		spawnFloatingPopup(pos, tag, col)
		if tierId == "Jackpot" then
			trauma = 1.0
			targetFov = 88
		elseif tierId == "Mega" then
			trauma = math.min(1, trauma + 0.55)
		elseif payload.feverTriggered then
			trauma = math.min(1, trauma + 0.65)
		end
	elseif payload.kind == "dash" then
		if typeof(payload.direction) == "Vector3" then
			performDashImpulse(payload.direction)
		end
	elseif payload.kind == "rebirth" then
		trauma = 0.85
		local char = player.Character
		local hrp = if char then char:FindFirstChild("HumanoidRootPart") else nil
		if hrp and hrp:IsA("BasePart") then
			spawnFloatingPopup(hrp.Position, "REBIRTH x" .. tostring(payload.bonus or 1), Color3.fromRGB(255, 220, 96))
		end
	end
end)

rebirthBtn.Activated:Connect(function()
	if lastStateCoins >= lastRebirthCost then
		requestRebirth:FireServer(true)
	end
end)

UserInputService.InputBegan:Connect(function(input: InputObject, gameProcessed: boolean)
	if gameProcessed then
		return
	end
	if input.KeyCode == Enum.KeyCode.Q then
		local now = os.clock()
		if now - lastDashTrigger < 2.0 then
			return
		end
		lastDashTrigger = now
		local look = if camera then camera.CFrame.LookVector else Vector3.new(0, 0, -1)
		local flat = Vector3.new(look.X, 0, look.Z)
		if flat.Magnitude > 0.05 then
			requestDash:FireServer(flat.Unit)
		end
	end
end)

RunService.RenderStepped:Connect(function(dt: number)
	if not camera then
		return
	end
	camera.FieldOfView = camera.FieldOfView + (targetFov - camera.FieldOfView) * math.min(1, dt * 7)
	if targetFov > 70 then
		targetFov = math.max(70, targetFov - dt * 10)
	end
	if trauma > 0 then
		local shake = trauma * trauma * 0.45
		local sx = (math.sin(os.clock() * 47) * shake)
		local sy = (math.cos(os.clock() * 53) * shake)
		camera.CFrame = camera.CFrame * CFrame.Angles(sx * 0.04, sy * 0.04, 0)
		trauma = math.max(0, trauma - dt * 2.2)
	end

	local dashLeft = math.max(0, 2.0 - (os.clock() - lastDashTrigger))
	if dashLeft > 0 then
		dashPill.Text = string.format("[Q] %.1fs", dashLeft)
		dashPill.BackgroundColor3 = Color3.fromRGB(62, 72, 98)
		dashPill.TextColor3 = Color3.fromRGB(220, 228, 244)
	else
		dashPill.Text = "[Q] DASH READY"
		dashPill.BackgroundColor3 = Color3.fromRGB(0, 196, 224)
		dashPill.TextColor3 = Color3.fromRGB(12, 16, 28)
	end

	local char = player.Character
	local hrp = if char then char:FindFirstChild("HumanoidRootPart") else nil
	if hrp and hrp:IsA("BasePart") then
		local now = os.clock()
		for _, inst in CollectionService:GetTagged("SurgeOrb") do
			if inst:IsA("BasePart") and inst.Transparency < 0.5 then
				local orbId = inst:GetAttribute("OrbId")
				if typeof(orbId) == "number" then
					if (hrp.Position - inst.Position).Magnitude <= 8.5 then
						if now - (localCollectDebounce[orbId] or 0) > 0.35 then
							localCollectDebounce[orbId] = now
							requestCollect:FireServer(orbId)
						end
					end
				end
			end
		end
	end
end)
`;
}

// --- 5. Full Game Compiler & Certificate Verifiers ---

function cloneSpec(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function compileDddRobloxGame(challengeInput = DEFAULT_DDD_CHALLENGE) {
  const challenge = cloneSpec(challengeInput || DEFAULT_DDD_CHALLENGE);
  const economyAnalysis = solveExactMarkovPity(challenge.economy);
  const stability = computeEconomyStability(challenge.economy, economyAnalysis);
  const arena = solveSpherePackedArena(challenge.arena, challenge.seed);

  const releaseManifest = {
    schema: 'roblox-release-manifest/v1',
    metadata: {
      name: challenge.gameName,
      description: 'Certificate-first dopamine-driven Roblox arcade arena with bounded Markov pity and verified spatial layout.',
      genre: 'Arcade',
      maturityQuestionnaireCompleted: false,
    },
    streamingEnabled: true,
    lootTables: [
      {
        name: 'SurgeOrbRewardTable',
        entries: challenge.economy.tiers.map((t) => ({
          item: t.id,
          percent: t.weightBps / 100,
        })),
      },
    ],
    worldStats: {
      partCount: 40 + challenge.arena.orbCount + challenge.arena.jumpPadCount,
      triangleCount: 800,
      textureCount: 4,
      extentStuds: challenge.arena.arenaRadius * 2,
    },
  };

  const defaultProjectJson = {
    name: challenge.gameName,
    tree: {
      $className: 'DataModel',
      ReplicatedStorage: {
        Shared: { $path: 'src/shared' },
      },
      ServerScriptService: {
        Server: { $path: 'src/server' },
      },
      StarterPlayer: {
        StarterPlayerScripts: {
          Client: { $path: 'src/client' },
        },
      },
      Workspace: {
        $properties: {
          StreamingEnabled: true,
        },
      },
    },
  };

  const scripts = [
    {
      name: 'src/shared/DomainKernel.luau',
      path: 'src/shared/DomainKernel.luau',
      scriptType: 'ModuleScript',
      source: generateDomainKernelLuau(challenge),
    },
    {
      name: 'src/shared/ArenaLayout.luau',
      path: 'src/shared/ArenaLayout.luau',
      scriptType: 'ModuleScript',
      source: generateArenaLayoutLuau(challenge, arena),
    },
    {
      name: 'src/server/DopamineGame.server.luau',
      path: 'src/server/DopamineGame.server.luau',
      scriptType: 'Script',
      source: generateServerScriptLuau(challenge),
    },
    {
      name: 'src/client/DopamineJuice.client.luau',
      path: 'src/client/DopamineJuice.client.luau',
      scriptType: 'LocalScript',
      source: generateClientScriptLuau(challenge),
    },
  ];

  return {
    challenge,
    economyAnalysis: { ...economyAnalysis, stability },
    arena,
    releaseManifest,
    defaultProjectJson,
    scripts,
  };
}

function checkArenaCore(challenge, arena) {
  const spec = challenge.arena;
  if (!arena || !Array.isArray(arena.orbs) || !Array.isArray(arena.jumpPads)) {
    return { packingOk: false, reachabilityOk: false, detail: 'Missing arena orbs or jumpPads.' };
  }
  const orbs = arena.orbs;
  const pads = arena.jumpPads;
  const minCenterDist = 2 * spec.orbRadius + spec.minSeparation;
  let packingFail = null;

  if (orbs.length !== spec.orbCount) {
    packingFail = { reason: 'orb_count_mismatch', expected: spec.orbCount, actual: orbs.length };
  }
  if (!packingFail && pads.length !== spec.jumpPadCount) {
    packingFail = { reason: 'pad_count_mismatch', expected: spec.jumpPadCount, actual: pads.length };
  }
  for (let i = 0; i < orbs.length && !packingFail; i++) {
    const o = orbs[i];
    if (!o || !isFiniteNum(o.x) || !isFiniteNum(o.y) || !isFiniteNum(o.z)) {
      packingFail = { reason: 'non_finite_orb', index: i };
      break;
    }
    const rad = Math.hypot(o.x, o.z);
    if (rad < spec.spireClearRadius - 1e-6 || rad > spec.arenaRadius - spec.orbRadius + 1e-6) {
      packingFail = { reason: 'orb_out_of_ring', index: i, rad };
      break;
    }
    if (o.y < spec.groundY + spec.orbRadius - 1e-6) {
      packingFail = { reason: 'orb_below_ground', index: i, y: o.y };
      break;
    }
    for (let j = 0; j < pads.length; j++) {
      const pd = pads[j];
      if (Math.hypot(o.x - pd.x, o.z - pd.z) < spec.jumpPadClearRadius + spec.orbRadius - 1e-6) {
        packingFail = { reason: 'orb_overlaps_pad', orb: i, pad: j };
        break;
      }
    }
  }
  let minPairDist = Infinity;
  for (let i = 0; i < orbs.length && !packingFail; i++) {
    for (let j = i + 1; j < orbs.length; j++) {
      const d = Math.hypot(orbs[i].x - orbs[j].x, orbs[i].y - orbs[j].y, orbs[i].z - orbs[j].z);
      if (d < minPairDist) minPairDist = d;
      if (d < minCenterDist - 1e-6) {
        packingFail = { reason: 'orb_overlap', a: i + 1, b: j + 1, dist: roundFixed(d, 4), minCenterDist };
        break;
      }
    }
  }
  const mst = computePrimMST(orbs);
  const reachabilityOk = orbs.length > 0 && mst.connectedCount === orbs.length && mst.maxEdge <= spec.maxChainStep + 1e-6;
  return {
    packingOk: !packingFail,
    packingFail,
    minPairDist: Number.isFinite(minPairDist) ? roundFixed(minPairDist, 6) : null,
    minCenterDist,
    reachabilityOk,
    mstMaxEdge: mst.maxEdge,
    connectedCount: mst.connectedCount,
  };
}

function verifyDopamineMathCertificate(gameArtifact, { dualKernel = true } = {}) {
  const challenge = gameArtifact && gameArtifact.challenge;
  const arena = gameArtifact && gameArtifact.arena;
  const releaseManifest = gameArtifact ? gameArtifact.releaseManifest : null;

  if (!challenge || !challenge.economy || !challenge.arena) {
    return finalizeCertificate(
      'dopamine_math',
      [makeObligation('DDD_INPUT_VALID', false, { detail: 'challenge with economy and arena is required.' })],
      ['kernel:exact_bigint_simplex']
    );
  }

  const markov = solveExactMarkovPity(challenge.economy);
  const stability = computeEconomyStability(challenge.economy, markov);
  const arenaCheck = checkArenaCore(challenge, arena);

  const obligations = [
    makeObligation('DDD_SIMPLEX_EXACT_BPS', markov.simplexOk, {
      metric: { sumBps: markov.sumBps, totalBps: markov.totalBps },
      threshold: 'sum(weightBps) == 10000 exact BigInt',
      detail: 'All reward tier weights are positive integers summing exactly to 10000 basis points.',
    }),
    makeObligation('DDD_MARKOV_PITY_CONVERGENCE', markov.ok && markov.droughtProbAtCap === 0, {
      metric: { expectedJackpotPulls: markov.expectedJackpotPulls, expectedPullsExact: markov.expectedPullsExact, droughtProbAtCap: markov.droughtProbAtCap },
      threshold: `1 <= E[T] <= ${challenge.economy.pityHardCap}, droughtProbAtCap == 0`,
      detail: 'Exact BigInt rational absorbing Markov hitting time converges strictly within pityHardCap.',
    }),
    makeObligation('DDD_ECONOMY_LYAPUNOV_BOUND', stability.ok, {
      metric: {
        maxCoinsPerSec: stability.maxCoinsPerSec,
        expectedFirstRebirthSec: stability.expectedFirstRebirthSec,
      },
      threshold: {
        ceiling: challenge.economy.maxCoinsPerSecCeiling,
        loopBandSec: [challenge.economy.targetLoopMinSec, challenge.economy.targetLoopMaxSec],
      },
      detail: 'Maximum coin rate stays under ceiling and expected first-rebirth loop stays inside target pacing band.',
    }),
    makeObligation('DDD_ARENA_SPHERE_PACKING', arenaCheck.packingOk, {
      metric: { minPairDist: arenaCheck.minPairDist, minCenterDist: arenaCheck.minCenterDist },
      threshold: `>= ${arenaCheck.minCenterDist} studs`,
      detail: 'All energy orbs satisfy exact non-overlap, ring bounds, ground clearance, and jump-pad exclusion.',
      counterexample: arenaCheck.packingFail,
    }),
    makeObligation('DDD_ARENA_COMBO_REACHABILITY', arenaCheck.reachabilityOk, {
      metric: { mstMaxEdge: arenaCheck.mstMaxEdge, connectedCount: arenaCheck.connectedCount },
      threshold: `maxEdge <= ${challenge.arena.maxChainStep} studs, full component`,
      detail: 'Prim MST proves every orb is reachable within maxChainStep to keep combos alive.',
    }),
  ];

  const axioms = [
    'kernel:exact_bigint_simplex',
    'kernel:markov_pity_hitting_time',
    'kernel:lyapunov_economy_bounds',
    'kernel:sphere_packing_mst',
  ];

  if (dualKernel) {
    const indep = independentCheckDopamineGame({
      challenge,
      economyAnalysis: markov,
      arena,
      scripts: null,
      releaseManifest,
    });
    const primaryCoreOk = obligations.every((o) => o.status === 'PASS');
    const parityOk = indep.ok && indep.ok === primaryCoreOk;
    obligations.push(makeObligation('DDD_DUAL_KERNEL_PARITY', parityOk, {
      metric: {
        primaryCoreOk,
        secondaryOk: indep.ok,
        bellmanExpectedPulls: indep.bellmanExpectedPulls,
      },
      threshold: 'primary == secondary (zero-import Bellman/BFS)',
      detail: 'Zero-shared-import backward Bellman Markov & BFS arena checker agrees with primary exact BigInt & MST kernel.',
      counterexample: parityOk ? null : { failures: indep.failures },
    }));
    axioms.push('secondary_kernel:independent_dopamine_v1');
  }

  return finalizeCertificate('dopamine_math', obligations, axioms, {
    gameName: challenge.gameName,
    seed: challenge.seed,
    verificationConfig: { dualKernel: Boolean(dualKernel) },
    markovSummary: {
      expectedPullsExact: markov.expectedPullsExact,
      expectedJackpotPulls: markov.expectedJackpotPulls,
      stdDevPulls: markov.stdDevPulls,
      droughtProbAtCap: markov.droughtProbAtCap,
      flatExpectedPulls: markov.flatExpectedPulls,
      flatDroughtAfterCap: markov.flatDroughtAfterCap,
      flatDroughtAfter30: markov.flatDroughtAfter30,
    },
    economySummary: stability,
    arenaSummary: {
      orbCount: arena && Array.isArray(arena.orbs) ? arena.orbs.length : 0,
      minPairDist: arenaCheck.minPairDist,
      mstMaxEdge: arenaCheck.mstMaxEdge,
      connectedCount: arenaCheck.connectedCount,
    },
  });
}

function verifyDopamineGameCertificate(gameArtifact, {
  strictNoPlaceholders = true,
  dualKernel = true,
  includeReleaseAudit = true,
} = {}) {
  const challenge = gameArtifact && gameArtifact.challenge;
  const arena = gameArtifact && gameArtifact.arena;
  const scripts = gameArtifact && Array.isArray(gameArtifact.scripts) ? gameArtifact.scripts : [];
  const releaseManifest = gameArtifact && gameArtifact.releaseManifest ? gameArtifact.releaseManifest : null;

  if (!challenge || !challenge.economy || !challenge.arena) {
    return finalizeCertificate(
      'dopamine_game',
      [makeObligation('DDD_INPUT_VALID', false, { detail: 'challenge with economy and arena is required.' })],
      ['kernel:exact_bigint_simplex']
    );
  }

  const mathCert = verifyDopamineMathCertificate(gameArtifact, { dualKernel: false });
  const obligations = mathCert.obligations.slice();
  const axioms = mathCert.axioms.slice();

  // Challenge vs Solution Luau fidelity
  const byBase = new Map(scripts.map((s) => [String(s.path || s.name || '').split('/').pop(), s]));
  const domainScript = byBase.get('DomainKernel.luau');
  const layoutScript = byBase.get('ArenaLayout.luau');
  const fidelityErrors = [];
  if (!domainScript) fidelityErrors.push('missing DomainKernel.luau');
  else {
    if (!new RegExp(`TOTAL_BPS\\s*=\\s*${challenge.economy.totalBps}\\b`).test(domainScript.source)) fidelityErrors.push('TOTAL_BPS mismatch');
    if (!new RegExp(`PITY_HARD_CAP\\s*=\\s*${challenge.economy.pityHardCap}\\b`).test(domainScript.source)) fidelityErrors.push('PITY_HARD_CAP mismatch');
    if (!new RegExp(`MAX_MULTIPLIER\\s*=\\s*${challenge.economy.maxMultiplier}\\b`).test(domainScript.source)) fidelityErrors.push('MAX_MULTIPLIER mismatch');
  }
  if (!layoutScript) fidelityErrors.push('missing ArenaLayout.luau');
  else {
    const orbsMatch = /ArenaLayout\.Orbs\s*=\s*\{([\s\S]*?)\n\}/.exec(layoutScript.source);
    const entries = orbsMatch ? (orbsMatch[1].match(/\bid\s*=\s*\d+\s*,/g) || []) : [];
    if (entries.length !== challenge.arena.orbCount) {
      fidelityErrors.push(`ArenaLayout orb count ${entries.length} != ${challenge.arena.orbCount}`);
    }
  }
  obligations.push(makeObligation('DDD_CHALLENGE_SOLUTION_FIDELITY', fidelityErrors.length === 0, {
    metric: fidelityErrors.length,
    threshold: 0,
    detail: 'Generated Luau Solution scripts embed exact Challenge specification constants and orb count.',
    counterexample: fidelityErrors.length ? fidelityErrors : null,
  }));

  // Certify all 4 Luau scripts
  const dirtyScripts = [];
  const scriptDigests = {};
  for (const s of scripts) {
    const cert = verifyLuauCertificate(s.source, {
      scriptType: s.scriptType,
      strictNoPlaceholders,
      dualKernel,
    });
    scriptDigests[s.path || s.name] = cert.digestSha256;
    axioms.push(...cert.axioms);
    if (!cert.ok) {
      dirtyScripts.push({
        script: s.path || s.name,
        failed: cert.obligations.filter((o) => o.status === 'FAIL').map((o) => o.id),
      });
    }
  }
  const hasAllFour = ['DomainKernel.luau', 'ArenaLayout.luau', 'DopamineGame.server.luau', 'DopamineJuice.client.luau']
    .every((n) => byBase.has(n));
  obligations.push(makeObligation('DDD_LUAU_SCRIPTS_CERTIFIED', hasAllFour && dirtyScripts.length === 0, {
    metric: { scriptCount: scripts.length, dirtyCount: dirtyScripts.length },
    threshold: '4 scripts, 0 failures',
    detail: 'All 4 DDD Luau scripts pass strict static, security, deprecation, and placeholder certification.',
    counterexample: !hasAllFour ? 'missing_required_script' : (dirtyScripts[0] || null),
  }));

  // Full 10-obligation release audit
  let releaseAudit = null;
  if (includeReleaseAudit) {
    releaseAudit = verifyReleaseCertificate({
      scripts,
      lootTables: releaseManifest ? releaseManifest.lootTables : [],
      metadata: releaseManifest ? releaseManifest.metadata : {},
      worldStats: releaseManifest ? releaseManifest.worldStats : {},
      streamingEnabled: releaseManifest ? releaseManifest.streamingEnabled : null,
      strictNoPlaceholders,
      requirePublishReady: false,
      dualKernel,
    });
    axioms.push(...releaseAudit.axioms);
    const failedRel = releaseAudit.obligations.filter((o) => o.status === 'FAIL').map((o) => o.id);
    obligations.push(makeObligation('DDD_RELEASE_GATE_CERTIFIED', releaseAudit.ok, {
      metric: { failedCount: releaseAudit.failedCount, status: releaseAudit.status },
      threshold: 'CERTIFIED (0 failed)',
      detail: 'Full 10-obligation dual-kernel production release audit passes.',
      counterexample: failedRel.length ? failedRel : null,
    }));
  }

  // Dual-kernel zero-import cross-check across math + arena + scripts + manifest
  if (dualKernel) {
    const markov = solveExactMarkovPity(challenge.economy);
    const indep = independentCheckDopamineGame({
      challenge,
      economyAnalysis: markov,
      arena,
      scripts,
      releaseManifest,
    });
    const coreMathAndFidelityOk =
      mathCert.obligations.every((o) => o.status === 'PASS') &&
      fidelityErrors.length === 0 &&
      hasAllFour;
    const indepOk = indep.ok;
    const parityOk = indepOk === coreMathAndFidelityOk && (dirtyScripts.length > 0 ? true : indepOk);
    obligations.push(makeObligation('DDD_DUAL_KERNEL_PARITY', parityOk && (dirtyScripts.length === 0 ? indepOk : true), {
      metric: { primaryCoreOk: coreMathAndFidelityOk, secondaryOk: indepOk },
      threshold: 'primary == secondary',
      detail: 'Independent zero-shared-import dopamine verifier agrees with primary math, arena, and Luau fidelity checks.',
      counterexample: (parityOk && (dirtyScripts.length > 0 || indepOk)) ? null : { failures: indep.failures },
    }));
    axioms.push('secondary_kernel:independent_dopamine_v1');
  }

  return finalizeCertificate('dopamine_game', obligations, axioms, {
    gameName: challenge.gameName,
    seed: challenge.seed,
    verificationConfig: {
      strictNoPlaceholders: Boolean(strictNoPlaceholders),
      dualKernel: Boolean(dualKernel),
      includeReleaseAudit: Boolean(includeReleaseAudit),
    },
    challengeSha256: sha256Hex(challenge),
    scriptDigests,
    markovSummary: mathCert.markovSummary,
    economySummary: mathCert.economySummary,
    arenaSummary: mathCert.arenaSummary,
    releaseAuditDigest: releaseAudit ? releaseAudit.digestSha256 : null,
  });
}

function replayDopamineCertificate(certificate, gameArtifact) {
  if (!certificate || typeof certificate !== 'object' || !certificate.digestSha256 || !certificate.kind) {
    return { ok: false, kind: null, tampered: true, expectedDigest: null, actualDigest: null, replayed: null };
  }
  const cfg = certificate.verificationConfig || {};
  let replayed = null;
  if (certificate.kind === 'dopamine_math') {
    replayed = verifyDopamineMathCertificate(gameArtifact, {
      dualKernel: cfg.dualKernel !== false,
    });
  } else if (certificate.kind === 'dopamine_game') {
    replayed = verifyDopamineGameCertificate(gameArtifact, {
      strictNoPlaceholders: cfg.strictNoPlaceholders !== false,
      dualKernel: cfg.dualKernel !== false,
      includeReleaseAudit: cfg.includeReleaseAudit !== false,
    });
  } else {
    return { ok: false, kind: certificate.kind, tampered: true, expectedDigest: certificate.digestSha256, actualDigest: null, replayed: null };
  }
  const match = replayed.digestSha256 === certificate.digestSha256 && replayed.status === certificate.status;
  return {
    ok: match,
    kind: certificate.kind,
    tampered: !match,
    expectedDigest: certificate.digestSha256,
    actualDigest: replayed.digestSha256,
    replayed,
  };
}

function writeDddGameProject(outDir, challengeInput = DEFAULT_DDD_CHALLENGE) {
  const artifact = compileDddRobloxGame(challengeInput);
  const mathCertificate = verifyDopamineMathCertificate(artifact, { dualKernel: true });
  const fullCertificate = verifyDopamineGameCertificate(artifact, {
    strictNoPlaceholders: true,
    dualKernel: true,
    includeReleaseAudit: true,
  });

  const certificateBundle = {
    schema: 'roblox-ddd-certificate-bundle/v1',
    gameName: artifact.challenge.gameName,
    mathCertificate,
    fullCertificate,
    arenaSnapshot: artifact.arena,
  };

  fs.mkdirSync(outDir, { recursive: true });
  const written = [];
  const write = (rel, content) => {
    const res = writeWorkspaceFile(outDir, rel, content);
    if (res && res.ok) written.push(res.path);
  };

  write('default.project.json', JSON.stringify(artifact.defaultProjectJson, null, 2) + '\n');
  write('challenge.spec.json', JSON.stringify(artifact.challenge, null, 2) + '\n');
  write('release-manifest.json', JSON.stringify(artifact.releaseManifest, null, 2) + '\n');
  write('certificate.json', JSON.stringify(certificateBundle, null, 2) + '\n');
  for (const s of artifact.scripts) {
    write(s.path, s.source);
  }

  return {
    ok: mathCertificate.ok && fullCertificate.ok,
    outDir,
    written,
    artifact,
    mathCertificate,
    fullCertificate,
  };
}

function loadDddGameProject(gameDir) {
  const challenge = JSON.parse(fs.readFileSync(path.join(gameDir, 'challenge.spec.json'), 'utf8'));
  const releaseManifest = JSON.parse(fs.readFileSync(path.join(gameDir, 'release-manifest.json'), 'utf8'));
  const defaultProjectJson = JSON.parse(fs.readFileSync(path.join(gameDir, 'default.project.json'), 'utf8'));
  const certBundle = JSON.parse(fs.readFileSync(path.join(gameDir, 'certificate.json'), 'utf8'));
  const scriptDefs = [
    { path: 'src/shared/DomainKernel.luau', scriptType: 'ModuleScript' },
    { path: 'src/shared/ArenaLayout.luau', scriptType: 'ModuleScript' },
    { path: 'src/server/DopamineGame.server.luau', scriptType: 'Script' },
    { path: 'src/client/DopamineJuice.client.luau', scriptType: 'LocalScript' },
  ];
  const scripts = scriptDefs.map((d) => ({
    name: d.path,
    path: d.path,
    scriptType: d.scriptType,
    source: fs.readFileSync(path.join(gameDir, d.path), 'utf8'),
  }));
  return {
    artifact: {
      challenge,
      arena: certBundle.arenaSnapshot,
      releaseManifest,
      defaultProjectJson,
      scripts,
    },
    certificates: certBundle,
  };
}

module.exports = {
  DEFAULT_DDD_CHALLENGE,
  projectToSO3Polar,
  solveExactMarkovPity,
  computeEconomyStability,
  solveSpherePackedArena,
  sampleUniformRandomArena,
  compileDddRobloxGame,
  verifyDopamineMathCertificate,
  verifyDopamineGameCertificate,
  replayDopamineCertificate,
  writeDddGameProject,
  loadDddGameProject,
  mulberry32,
};
