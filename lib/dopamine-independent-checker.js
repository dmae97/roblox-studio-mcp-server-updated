'use strict';

function isFiniteReal(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function stripLuauIndep(src, { keepStrings = false } = {}) {
  const s = String(src || '');
  let out = '';
  let i = 0;
  const n = s.length;
  const interpDepths = [];

  const matchEq = (pos) => {
    if (s[pos] !== '[') return -1;
    let eq = 0;
    let j = pos + 1;
    while (j < n && s[j] === '=') {
      eq++;
      j++;
    }
    return s[j] === '[' ? eq : -1;
  };

  const scanInterpChunk = (opened) => {
    if (!keepStrings && opened) out += '""';
    else if (keepStrings && opened) out += '`';
    while (i < n) {
      const c = s[i];
      if (c === '\\') {
        if (keepStrings) out += s.slice(i, Math.min(i + 2, n));
        i += Math.min(2, n - i);
        continue;
      }
      if (c === '`') {
        if (keepStrings) out += c;
        i++;
        return;
      }
      if (c === '{') {
        out += c;
        interpDepths.push(0);
        i++;
        return;
      }
      if (keepStrings || c === '\n') out += c;
      i++;
    }
  };

  while (i < n) {
    const ch = s[i];
    if (ch === '-' && s[i + 1] === '-') {
      i += 2;
      const eq = matchEq(i);
      if (eq >= 0) {
        const close = ']' + '='.repeat(eq) + ']';
        const end = s.indexOf(close, i + eq + 2);
        if (end === -1) break;
        for (let k = i; k < end + close.length; k++) {
          if (s[k] === '\n') out += '\n';
        }
        i = end + close.length;
        continue;
      }
      while (i < n && s[i] !== '\n') i++;
      continue;
    }
    if (ch === '`') {
      i++;
      scanInterpChunk(true);
      continue;
    }
    if (ch === '{' && interpDepths.length > 0) {
      interpDepths[interpDepths.length - 1]++;
      out += ch;
      i++;
      continue;
    }
    if (ch === '}' && interpDepths.length > 0) {
      if (interpDepths[interpDepths.length - 1] === 0) {
        interpDepths.pop();
        out += ch;
        i++;
        scanInterpChunk(false);
        continue;
      }
      interpDepths[interpDepths.length - 1]--;
      out += ch;
      i++;
      continue;
    }
    const eq = matchEq(i);
    if (eq >= 0) {
      const close = ']' + '='.repeat(eq) + ']';
      const end = s.indexOf(close, i + eq + 2);
      if (end === -1) {
        if (keepStrings) out += s.slice(i);
        else out += '""';
        break;
      }
      const chunk = s.slice(i, end + close.length);
      if (keepStrings) {
        out += chunk;
      } else {
        out += '""';
        for (let k = 0; k < chunk.length; k++) {
          if (chunk[k] === '\n') out += '\n';
        }
      }
      i = end + close.length;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const q = ch;
      let lit = ch;
      i++;
      while (i < n) {
        const c = s[i];
        lit += c;
        i++;
        if (c === '\\' && i < n) {
          lit += s[i];
          i++;
          continue;
        }
        if (c === q || c === '\n') break;
      }
      out += keepStrings ? lit : '""';
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function collectCommentsIndep(src) {
  const s = String(src || '');
  const comments = [];
  let i = 0;
  const n = s.length;

  const matchEq = (pos) => {
    if (s[pos] !== '[') return -1;
    let eq = 0;
    let j = pos + 1;
    while (j < n && s[j] === '=') {
      eq++;
      j++;
    }
    return s[j] === '[' ? eq : -1;
  };

  while (i < n) {
    const ch = s[i];
    if (ch === '-' && s[i + 1] === '-') {
      i += 2;
      const eq = matchEq(i);
      if (eq >= 0) {
        const close = ']' + '='.repeat(eq) + ']';
        const end = s.indexOf(close, i + eq + 2);
        if (end === -1) {
          comments.push(s.slice(i + eq + 2));
          break;
        }
        comments.push(s.slice(i + eq + 2, end));
        i = end + close.length;
        continue;
      }
      const start = i;
      while (i < n && s[i] !== '\n') i++;
      comments.push(s.slice(start, i));
      continue;
    }
    const eq = matchEq(i);
    if (eq >= 0) {
      const close = ']' + '='.repeat(eq) + ']';
      const end = s.indexOf(close, i + eq + 2);
      if (end === -1) break;
      i = end + close.length;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const q = ch;
      i++;
      while (i < n) {
        const c = s[i];
        i++;
        if (c === '\\' && i < n) {
          i++;
          continue;
        }
        if (c === q || c === '\n') break;
      }
      continue;
    }
    i++;
  }
  return comments;
}

function independentVerifySO3(Q, M) {
  if (!Array.isArray(Q) || Q.length !== 9 || !Q.every(isFiniteReal)) {
    return { ok: false, orthoError: Infinity, detError: Infinity, frobDist: Infinity };
  }
  const cols = [
    [Q[0], Q[3], Q[6]],
    [Q[1], Q[4], Q[7]],
    [Q[2], Q[5], Q[8]],
  ];
  let sq = 0;
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      const dot = cols[i][0] * cols[j][0] + cols[i][1] * cols[j][1] + cols[i][2] * cols[j][2];
      const d = dot - (i === j ? 1 : 0);
      sq += d * d;
    }
  }
  const orthoError = Math.sqrt(sq);
  const det =
    Q[0] * (Q[4] * Q[8] - Q[5] * Q[7]) -
    Q[1] * (Q[3] * Q[8] - Q[5] * Q[6]) +
    Q[2] * (Q[3] * Q[7] - Q[4] * Q[6]);
  const detError = Math.abs(det - 1);
  let frobDist = null;
  if (Array.isArray(M) && M.length === 9 && M.every(isFiniteReal)) {
    let diffSq = 0;
    for (let i = 0; i < 9; i++) {
      const d = Q[i] - M[i];
      diffSq += d * d;
    }
    frobDist = Math.sqrt(diffSq);
  }
  return {
    ok: orthoError <= 1e-9 && detError <= 1e-9,
    orthoError,
    detError,
    frobDist,
  };
}

function independentCheckDopamineGame({
  challenge,
  economyAnalysis = null,
  arena = null,
  scripts = null,
  releaseManifest = null,
} = {}) {
  const failures = [];
  if (!challenge || typeof challenge !== 'object' || !challenge.economy || !challenge.arena) {
    return {
      ok: false,
      checker: 'independent_dopamine_v1',
      bellmanExpectedPulls: null,
      minPairwiseDist: null,
      connectedOrbs: 0,
      maxCoinsPerSec: null,
      expectedLoopSec: null,
      failures: ['missing_challenge_spec'],
    };
  }

  const econ = challenge.economy;
  const arenaSpec = challenge.arena;
  const totalBps = Number(econ.totalBps);
  const tiers = Array.isArray(econ.tiers) ? econ.tiers : [];
  let sumBps = 0;
  let maxTierMult = 0;
  let jackpotTier = null;
  const seenTiers = new Set();

  if (!Number.isInteger(totalBps) || totalBps !== 10000) {
    failures.push(`invalid_total_bps:${String(econ.totalBps)}`);
  }
  if (tiers.length === 0) {
    failures.push('empty_tiers');
  }
  for (const t of tiers) {
    const id = t && typeof t.id === 'string' ? t.id.trim() : '';
    if (!id || seenTiers.has(id)) {
      failures.push(`bad_tier_id:${String(id)}`);
      continue;
    }
    seenTiers.add(id);
    if (!Number.isInteger(t.weightBps) || t.weightBps <= 0) {
      failures.push(`invalid_tier_weight:${id}:${String(t.weightBps)}`);
      continue;
    }
    if (!isFiniteReal(t.coinMult) || t.coinMult <= 0) {
      failures.push(`invalid_tier_mult:${id}:${String(t.coinMult)}`);
      continue;
    }
    sumBps += t.weightBps;
    if (t.coinMult > maxTierMult) maxTierMult = t.coinMult;
    if (id === 'Jackpot') jackpotTier = t;
  }
  if (sumBps !== totalBps) {
    failures.push(`bps_sum_mismatch:${sumBps}!=${totalBps}`);
  }
  if (!jackpotTier) {
    failures.push('missing_jackpot_tier');
  }

  if (releaseManifest !== null) {
    const lt = releaseManifest && Array.isArray(releaseManifest.lootTables) ? releaseManifest.lootTables[0] : null;
    const entries = lt && Array.isArray(lt.entries) ? lt.entries : [];
    if (!lt || entries.length !== tiers.length) {
      failures.push('manifest_loot_table_mismatch');
    } else {
      let pctSum = 0;
      const entryByItem = new Map(entries.map((e) => [e.item, e.percent]));
      for (const t of tiers) {
        const pct = entryByItem.get(t.id);
        if (!isFiniteReal(pct) || Math.abs(pct - t.weightBps / 100) > 1e-6) {
          failures.push(`manifest_tier_pct_mismatch:${t.id}`);
        } else {
          pctSum += pct;
        }
      }
      if (Math.abs(pctSum - 100) > 1e-6) {
        failures.push(`manifest_pct_sum_not_100:${pctSum}`);
      }
    }
  }

  // Backward Bellman recurrence for absorbing Markov pity hitting time
  let bellmanExpectedPulls = null;
  const P = econ.pityHardCap;
  const slopeBps = econ.pitySlopeBps;
  if (!Number.isInteger(P) || P < 1 || !Number.isInteger(slopeBps) || slopeBps < 0 || !jackpotTier) {
    failures.push('invalid_pity_params');
  } else {
    const baseBps = jackpotTier.weightBps;
    const h = new Array(P).fill(0);
    h[P - 1] = 1;
    for (let k = P - 2; k >= 0; k--) {
      const pk = Math.min(1, (baseBps + slopeBps * k) / totalBps);
      h[k] = 1 + (1 - pk) * h[k + 1];
    }
    bellmanExpectedPulls = h[0];
    if (!isFiniteReal(bellmanExpectedPulls) || bellmanExpectedPulls < 1 || bellmanExpectedPulls > P + 1e-12) {
      failures.push(`bellman_out_of_bounds:${String(bellmanExpectedPulls)}`);
    }
    if (economyAnalysis && isFiniteReal(economyAnalysis.expectedJackpotPulls)) {
      if (Math.abs(bellmanExpectedPulls - economyAnalysis.expectedJackpotPulls) > 1e-9) {
        failures.push(`markov_parity_mismatch:${bellmanExpectedPulls}!=${economyAnalysis.expectedJackpotPulls}`);
      }
    }
  }

  // Economy boundedness and pacing via independent stationary distribution
  let maxCoinsPerSec = null;
  let expectedLoopSec = null;
  if (
    isFiniteReal(econ.baseOrbCoins) && econ.baseOrbCoins > 0 &&
    isFiniteReal(econ.maxMultiplier) && econ.maxMultiplier > 0 &&
    isFiniteReal(econ.collectCooldownSec) && econ.collectCooldownSec > 0 &&
    isFiniteReal(econ.maxCoinsPerSecCeiling) && econ.maxCoinsPerSecCeiling > 0 &&
    isFiniteReal(econ.rebirthBaseCost) && econ.rebirthBaseCost > 0 &&
    isFiniteReal(econ.avgCollectRatePerSec) && econ.avgCollectRatePerSec > 0 &&
    maxTierMult > 0 &&
    bellmanExpectedPulls !== null &&
    jackpotTier
  ) {
    const maxSinglePullCoins = econ.baseOrbCoins * maxTierMult * econ.maxMultiplier;
    maxCoinsPerSec = maxSinglePullCoins / econ.collectCooldownSec;
    if (maxCoinsPerSec > econ.maxCoinsPerSecCeiling + 1e-9) {
      failures.push(`economy_ceiling_exceeded:${maxCoinsPerSec}`);
    }

    const baseBps = jackpotTier.weightBps;
    const nonJackpotBaseBps = totalBps - baseBps;
    let nonJackpotWeightedMult = 0;
    for (const t of tiers) {
      if (t.id !== 'Jackpot') nonJackpotWeightedMult += t.weightBps * t.coinMult;
    }
    const avgNonJackpotMult = nonJackpotBaseBps > 0 ? nonJackpotWeightedMult / nonJackpotBaseBps : 1;
    let surv = 1;
    let expTierMultSum = 0;
    for (let k = 0; k < P; k++) {
      const piK = surv / bellmanExpectedPulls;
      const pk = k === P - 1 ? 1 : Math.min(1, (baseBps + slopeBps * k) / totalBps);
      const rollMult = pk * jackpotTier.coinMult + (1 - pk) * avgNonJackpotMult;
      expTierMultSum += piK * rollMult;
      surv *= (1 - pk);
    }
    const typicalComboMult = Math.min(econ.maxMultiplier, 2.5);
    const expectedCoinsPerSec = econ.baseOrbCoins * expTierMultSum * typicalComboMult * econ.avgCollectRatePerSec;
    expectedLoopSec = econ.rebirthBaseCost / expectedCoinsPerSec;
    if (
      isFiniteReal(econ.targetLoopMinSec) &&
      isFiniteReal(econ.targetLoopMaxSec) &&
      (expectedLoopSec < econ.targetLoopMinSec || expectedLoopSec > econ.targetLoopMaxSec)
    ) {
      failures.push(`economy_loop_out_of_band:${expectedLoopSec}`);
    }
  } else {
    failures.push('invalid_economy_bounds');
  }

  // Sphere-packing clearance and BFS combo-chain connectivity
  let minPairwiseDist = null;
  let connectedOrbs = 0;
  if (!arena || !Array.isArray(arena.orbs) || !Array.isArray(arena.jumpPads)) {
    failures.push('missing_arena_geometry');
  } else {
    const orbs = arena.orbs;
    const pads = arena.jumpPads;
    const r = Number(arenaSpec.orbRadius);
    const minSep = Number(arenaSpec.minSeparation);
    const minCenterDist = 2 * r + minSep;
    const arenaR = Number(arenaSpec.arenaRadius);
    const spireClear = Number(arenaSpec.spireClearRadius);
    const padClear = Number(arenaSpec.jumpPadClearRadius);
    const groundY = Number(arenaSpec.groundY);
    const maxStep = Number(arenaSpec.maxChainStep);

    if (orbs.length !== arenaSpec.orbCount) {
      failures.push(`orb_count_mismatch:${orbs.length}!=${arenaSpec.orbCount}`);
    }
    if (pads.length !== arenaSpec.jumpPadCount) {
      failures.push(`pad_count_mismatch:${pads.length}!=${arenaSpec.jumpPadCount}`);
    }

    for (let i = 0; i < orbs.length; i++) {
      const o = orbs[i];
      if (!o || !isFiniteReal(o.x) || !isFiniteReal(o.y) || !isFiniteReal(o.z)) {
        failures.push(`invalid_orb_coord:${i}`);
        continue;
      }
      const rad = Math.hypot(o.x, o.z);
      if (rad < spireClear - 1e-6) failures.push(`orb_inside_spire:${i}`);
      if (rad > arenaR - r + 1e-6) failures.push(`orb_outside_arena:${i}`);
      if (o.y < groundY + r - 1e-6) failures.push(`orb_below_ground:${i}`);
      for (let pIdx = 0; pIdx < pads.length; pIdx++) {
        const pd = pads[pIdx];
        if (!pd || !isFiniteReal(pd.x) || !isFiniteReal(pd.z)) continue;
        if (Math.hypot(o.x - pd.x, o.z - pd.z) < padClear + r - 1e-6) {
          failures.push(`orb_overlaps_pad:${i}:${pIdx}`);
        }
      }
    }

    minPairwiseDist = Infinity;
    const adj = Array.from({ length: orbs.length }, () => []);
    for (let i = 0; i < orbs.length; i++) {
      for (let j = i + 1; j < orbs.length; j++) {
        const a = orbs[i];
        const b = orbs[j];
        if (!a || !b || !isFiniteReal(a.x) || !isFiniteReal(b.x)) continue;
        const d = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
        if (d < minPairwiseDist) minPairwiseDist = d;
        if (d < minCenterDist - 1e-6) {
          failures.push(`orb_overlap:${i}:${j}:${d.toFixed(4)}`);
        }
        if (d <= maxStep + 1e-6) {
          adj[i].push(j);
          adj[j].push(i);
        }
      }
    }
    if (!Number.isFinite(minPairwiseDist)) minPairwiseDist = null;

    if (orbs.length > 0) {
      const seen = new Set([0]);
      const queue = [0];
      while (queue.length > 0) {
        const u = queue.shift();
        for (const v of adj[u]) {
          if (!seen.has(v)) {
            seen.add(v);
            queue.push(v);
          }
        }
      }
      connectedOrbs = seen.size;
      if (connectedOrbs !== orbs.length) {
        failures.push(`arena_disconnected:${connectedOrbs}/${orbs.length}`);
      }
    }
  }

  // Independent Challenge vs Solution Luau fidelity & client boundary check
  if (scripts !== null) {
    const list = Array.isArray(scripts) ? scripts : [];
    const byBase = new Map();
    for (const s of list) {
      if (!s || typeof s.source !== 'string') continue;
      const p = String(s.path || s.name || '');
      const base = p.split('/').pop();
      byBase.set(base, s);
    }
    const requiredFiles = [
      'DomainKernel.luau',
      'ArenaLayout.luau',
      'DopamineGame.server.luau',
      'DopamineJuice.client.luau',
    ];
    for (const name of requiredFiles) {
      if (!byBase.has(name)) {
        failures.push(`missing_script:${name}`);
        continue;
      }
      const src = byBase.get(name).source;
      const codeOnly = stripLuauIndep(src, { keepStrings: false });
      const comments = collectCommentsIndep(src);
      if (/\bsorry\b/.test(codeOnly)) {
        failures.push(`sorry_stub:${name}`);
      }
      if (comments.some((c) => /\b(TODO|FIXME|PLACEHOLDER|STUB|HACK)\b/i.test(c))) {
        failures.push(`placeholder_comment:${name}`);
      }
    }
    const client = byBase.get('DopamineJuice.client.luau');
    if (client) {
      const clientCode = stripLuauIndep(client.source, { keepStrings: false });
      const clientWithStr = stripLuauIndep(client.source, { keepStrings: true });
      if (/\b(DataStoreService|AnalyticsService|MemoryStoreService|ServerStorage|ServerScriptService)\b/.test(clientCode)) {
        failures.push('client_server_service_violation');
      }
      if (/GetService\(\s*["'](DataStoreService|AnalyticsService|MemoryStoreService|ServerStorage|ServerScriptService)["']\s*\)/.test(clientWithStr)) {
        failures.push('client_getservice_violation');
      }
    }
    const domain = byBase.get('DomainKernel.luau');
    if (domain) {
      const dc = stripLuauIndep(domain.source, { keepStrings: false });
      if (!new RegExp(`TOTAL_BPS\\s*=\\s*${totalBps}\\b`).test(dc)) {
        failures.push('domain_total_bps_mismatch');
      }
      if (!new RegExp(`PITY_HARD_CAP\\s*=\\s*${econ.pityHardCap}\\b`).test(dc)) {
        failures.push('domain_pity_cap_mismatch');
      }
      if (!new RegExp(`MAX_MULTIPLIER\\s*=\\s*${econ.maxMultiplier}\\b`).test(dc)) {
        failures.push('domain_max_mult_mismatch');
      }
    }
    const layout = byBase.get('ArenaLayout.luau');
    if (layout) {
      const lc = stripLuauIndep(layout.source, { keepStrings: true });
      const orbsMatch = /ArenaLayout\.Orbs\s*=\s*\{([\s\S]*?)\n\}/.exec(lc);
      const orbEntries = orbsMatch ? (orbsMatch[1].match(/\bid\s*=\s*\d+\s*,/g) || []) : [];
      if (orbEntries.length !== arenaSpec.orbCount) {
        failures.push(`layout_orb_count_mismatch:${orbEntries.length}!=${arenaSpec.orbCount}`);
      }
    }
  }

  return {
    ok: failures.length === 0,
    checker: 'independent_dopamine_v1',
    bellmanExpectedPulls,
    minPairwiseDist,
    connectedOrbs,
    maxCoinsPerSec,
    expectedLoopSec,
    failures,
  };
}

module.exports = {
  independentCheckDopamineGame,
  independentVerifySO3,
  stripLuauIndep,
};
