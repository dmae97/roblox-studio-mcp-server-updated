'use strict';

const fs = require('fs');
const path = require('path');
const {
  makeObligation,
  finalizeCertificate,
  verifyLuauCertificate,
} = require('./formal-verifier');
const { independentCheckRelease } = require('./independent-checker');
const { generateLuauScript } = require('./luau-templates');
const {
  listWorkspaceFiles,
  readWorkspaceFile,
  writeWorkspaceFile,
  resolveSafePath,
} = require('./workspace-files');

const RELEASE_FEATURE_TEMPLATES = Object.freeze([
  'datastore',
  'monetization_receipt',
  'policy_compliance',
  'analytics_funnel',
  'textchat_modern',
  'memorystore_leaderboard',
]);

function inferScriptType(filePath, explicitType) {
  if (explicitType && ['Script', 'LocalScript', 'ModuleScript'].includes(explicitType)) {
    return explicitType;
  }
  const p = String(filePath || '').toLowerCase();
  if (p.endsWith('.server.luau') || p.endsWith('.server.lua')) return 'Script';
  if (p.endsWith('.client.luau') || p.endsWith('.client.lua')) return 'LocalScript';
  if (p.endsWith('.luau') || p.endsWith('.lua')) return 'ModuleScript';
  return 'auto';
}

function stripCommentsAndStrings(src, { keepStrings = false } = {}) {
  const s = String(src || '');
  let out = '';
  let i = 0;
  const n = s.length;
  while (i < n) {
    const ch = s[i];
    if (ch === '-' && s[i + 1] === '-') {
      i += 2;
      if (s[i] === '[') {
        let eq = 0;
        let j = i + 1;
        while (j < n && s[j] === '=') { eq++; j++; }
        if (s[j] === '[') {
          const close = ']' + '='.repeat(eq) + ']';
          const end = s.indexOf(close, j + 1);
          if (end === -1) break;
          for (let k = i; k < end + close.length; k++) {
            if (s[k] === '\n') out += '\n';
          }
          i = end + close.length;
          continue;
        }
      }
      while (i < n && s[i] !== '\n') i++;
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
        if (c === '\\' && i < n) { lit += s[i]; i++; continue; }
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

function loadManifestIfPresent(workspaceRoot) {
  if (!workspaceRoot) return null;
  try {
    const { targetAbs } = resolveSafePath(workspaceRoot, 'release-manifest.json');
    if (fs.existsSync(targetAbs) && fs.statSync(targetAbs).isFile()) {
      return JSON.parse(fs.readFileSync(targetAbs, 'utf8'));
    }
  } catch {
    return null;
  }
  return null;
}

function loadProjectScriptsFromWorkspace(workspaceRoot) {
  const listed = listWorkspaceFiles(workspaceRoot, { maxFiles: 400 });
  if (!listed || !listed.ok) return [];
  const scripts = [];
  for (const file of listed.files || []) {
    const rel = typeof file === 'string' ? file : file.path;
    if (!/\.(luau|lua)$/i.test(rel)) continue;
    const loaded = readWorkspaceFile(workspaceRoot, rel);
    if (!loaded || !loaded.ok) continue;
    scripts.push({
      name: rel,
      path: rel,
      scriptType: inferScriptType(rel, loaded.scriptType),
      source: loaded.content,
    });
  }
  return scripts;
}

function analyzeLootTables(lootTables) {
  const tables = Array.isArray(lootTables) ? lootTables : [];
  const results = [];
  const failures = [];

  for (const tbl of tables) {
    const name = (tbl && tbl.name) || 'unnamed_table';
    const entries = tbl && Array.isArray(tbl.entries) ? tbl.entries : [];
    if (entries.length === 0) {
      failures.push({ table: name, reason: 'empty_entries' });
      continue;
    }
    const seen = new Set();
    let sum = 0;
    let valid = true;
    for (const e of entries) {
      const item = e && typeof e.item === 'string' ? e.item.trim() : '';
      const pct = e && typeof e.percent === 'number' && Number.isFinite(e.percent) ? e.percent : NaN;
      if (!item) {
        valid = false;
        failures.push({ table: name, reason: 'missing_item_name' });
        continue;
      }
      if (seen.has(item)) {
        valid = false;
        failures.push({ table: name, reason: `duplicate_item:${item}` });
        continue;
      }
      if (!Number.isFinite(pct) || pct <= 0) {
        valid = false;
        failures.push({ table: name, reason: `non_positive_percent:${item}` });
        continue;
      }
      seen.add(item);
      sum += pct;
    }
    if (Math.abs(sum - 100) > 1e-6) {
      valid = false;
      failures.push({ table: name, reason: 'sum_not_100', sum: Number(sum.toFixed(8)) });
    }
    let entropyBits = 0;
    let rarestPct = Infinity;
    if (sum > 0) {
      for (const e of entries) {
        if (typeof e.percent === 'number' && e.percent > 0) {
          const p = e.percent / sum;
          entropyBits -= p * Math.log2(p);
          if (e.percent < rarestPct) rarestPct = e.percent;
        }
      }
    }
    results.push({
      name,
      itemCount: entries.length,
      sumPercent: Number(sum.toFixed(8)),
      valid,
      entropyBits: Number(entropyBits.toFixed(4)),
      expectedPullsToRarest: Number.isFinite(rarestPct) && rarestPct > 0 ? Number((100 / rarestPct).toFixed(2)) : null,
    });
  }
  return { valid: failures.length === 0, tables: results, failures };
}

function extractRemoteGraph(scripts) {
  const definedRemotes = new Set();
  const serverListeners = new Set();
  const clientFires = [];

  for (const s of scripts) {
    const withStr = stripCommentsAndStrings(s.source, { keepStrings: true });
    const varToRemoteName = new Map();

    // Match local x = ...FindFirstChild("Name") / WaitForChild("Name") / Instance.new("RemoteEvent")
    const assignRe = /\b(?:local\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*[^\n]*(?:WaitForChild|FindFirstChild)\(\s*(["'])([^"']+)\2\s*\)/g;
    let m;
    while ((m = assignRe.exec(withStr)) !== null) {
      varToRemoteName.set(m[1], m[3]);
    }
    const nameAssignRe = /\b([A-Za-z_][A-Za-z0-9_]*)\.Name\s*=\s*(["'])([^"']+)\2/g;
    while ((m = nameAssignRe.exec(withStr)) !== null) {
      varToRemoteName.set(m[1], m[3]);
    }

    if (s.scriptType !== 'LocalScript') {
      const defRe = /Instance\.new\(\s*(["'])Remote(?:Event|Function)\1\s*\)[\s\S]{0,160}?\.Name\s*=\s*(["'])([^"']+)\2/g;
      while ((m = defRe.exec(withStr)) !== null) {
        definedRemotes.add(m[3]);
      }
      const onRe = /\b([A-Za-z_][A-Za-z0-9_]*)\.(?:OnServerEvent|OnServerInvoke)\b/g;
      while ((m = onRe.exec(withStr)) !== null) {
        serverListeners.add(varToRemoteName.get(m[1]) || m[1]);
      }
      const onInlineRe = /(?:WaitForChild|FindFirstChild)\(\s*(["'])([^"']+)\1\s*\)\.(?:OnServerEvent|OnServerInvoke)\b/g;
      while ((m = onInlineRe.exec(withStr)) !== null) {
        serverListeners.add(m[2]);
      }
    } else {
      const fireRe = /\b([A-Za-z_][A-Za-z0-9_]*):(?:FireServer|InvokeServer)\s*\(/g;
      while ((m = fireRe.exec(withStr)) !== null) {
        const target = varToRemoteName.get(m[1]) || m[1];
        clientFires.push({ script: s.name, target });
      }
      const fireInlineRe = /(?:WaitForChild|FindFirstChild)\(\s*(["'])([^"']+)\1\s*\):(?:FireServer|InvokeServer)\s*\(/g;
      while ((m = fireInlineRe.exec(withStr)) !== null) {
        clientFires.push({ script: s.name, target: m[2] });
      }
    }
  }

  const serverAll = new Set([...serverListeners, ...definedRemotes]);
  const firedNames = new Set(clientFires.map((f) => f.target));
  const orphanClientFires = clientFires.filter((f) => !serverAll.has(f.target));
  const unusedServerEvents = Array.from(serverListeners).filter((name) => !firedNames.has(name));

  return {
    serverEvents: Array.from(serverAll).sort(),
    serverListeners: Array.from(serverListeners).sort(),
    clientFires,
    orphanClientFires,
    unusedServerEvents,
  };
}

function estimatePerfBudget({ scripts = [], assets = [], rigs = [], animations = [], worldStats = {}, streamingEnabled = null, targetPlatform = 'mobile' } = {}) {
  const ws = worldStats && typeof worldStats === 'object' ? worldStats : {};
  const assetParts = (Array.isArray(assets) ? assets : []).reduce((acc, a) => {
    const spec = a && (a.assetSpec || a);
    return acc + (spec && Array.isArray(spec.parts) ? spec.parts.length : 0);
  }, 0);
  const rigParts = (Array.isArray(rigs) ? rigs : []).reduce((acc, r) => {
    const spec = r && (r.rigSpec || r);
    return acc + (spec && Array.isArray(spec.parts) ? spec.parts.length : 0);
  }, 0);
  const animKeys = (Array.isArray(animations) ? animations : []).reduce((acc, a) => {
    const kf = a && a.keyframeSequence && Array.isArray(a.keyframeSequence.keyframes) ? a.keyframeSequence.keyframes.length : 0;
    return acc + kf;
  }, 0);
  const scriptBytes = scripts.reduce((acc, s) => acc + Buffer.byteLength(String((s && s.source) || ''), 'utf8'), 0);

  const partCount = (Number.isFinite(Number(ws.partCount)) ? Number(ws.partCount) : 0) + assetParts + rigParts;
  const triangleCount = Number.isFinite(Number(ws.triangleCount)) ? Number(ws.triangleCount) : partCount * 12;
  const textureCount = Number.isFinite(Number(ws.textureCount)) ? Number(ws.textureCount) : 0;
  const extentStuds = Number.isFinite(Number(ws.extentStuds)) ? Number(ws.extentStuds) : 0;

  // Deterministic conservative client footprint model (MB)
  const baseEngineMb = 190;
  const partMemMb = partCount * 0.008;
  const triMemMb = triangleCount * 0.00018;
  const texMemMb = textureCount * 1.5;
  const animMemMb = animKeys * 0.002;
  const scriptMemMb = (scriptBytes / (1024 * 1024)) * 3.0;
  const estimatedClientMb = Number((baseEngineMb + partMemMb + triMemMb + texMemMb + animMemMb + scriptMemMb).toFixed(2));
  const budgetMb = targetPlatform === 'desktop' ? 1200 : 600;
  const needsStreaming = partCount > 1500 || extentStuds > 512;
  const streamingOk = !needsStreaming || streamingEnabled === true;

  return {
    targetPlatform,
    partCount,
    triangleCount,
    textureCount,
    extentStuds,
    scriptBytes,
    estimatedClientMb,
    budgetMb,
    withinMemoryBudget: estimatedClientMb <= budgetMb,
    needsStreaming,
    streamingEnabled: streamingEnabled === true,
    streamingOk,
  };
}

function buildLaunchChecklist({ requirePublishReady, metadata }) {
  return [
    { item: 'Complete Creator Hub Content Ratings / Maturity & Compliance questionnaire', done: Boolean(metadata && metadata.maturityQuestionnaireCompleted), manual: true },
    { item: 'Upload 512x512 icon, 1920x1080 thumbnails, genre, and concise description', done: Boolean(metadata && metadata.name && metadata.description), manual: true },
    { item: 'Verify Localization Table scaling on expanded languages (de/es/ko/en)', done: false, manual: true },
    { item: 'Test build on a real low-end mobile device (not only Studio emulator)', done: false, manual: true },
    { item: 'Disable Team Create conflict or publish via Studio before Open Cloud Place Upload', done: false, manual: true },
    { item: 'Run opencloud_luau_execute smoke check on Saved version before switching to Published', done: false, manual: true },
    { item: requirePublishReady ? 'All formal release-gate obligations CERTIFIED' : 'Re-run release_audit_project with requirePublishReady=true before launch', done: false, manual: false },
  ];
}

function verifyReleaseCertificate(input = {}) {
  const workspaceRoot = input.workspaceRoot || null;
  const manifest = loadManifestIfPresent(workspaceRoot);
  const scripts = (Array.isArray(input.scripts)
    ? input.scripts.map((s) => ({
      name: s.name || s.path || 'script',
      path: s.path || s.name || 'script',
      scriptType: inferScriptType(s.path || s.name, s.scriptType),
      source: String(s.source || ''),
    }))
    : (workspaceRoot ? loadProjectScriptsFromWorkspace(workspaceRoot) : []))
    .sort((a, b) => a.name.localeCompare(b.name) || a.scriptType.localeCompare(b.scriptType));

  const lootTables = Array.isArray(input.lootTables)
    ? input.lootTables
    : ((manifest && Array.isArray(manifest.lootTables)) ? manifest.lootTables : []);
  const metadata = {
    ...(manifest && manifest.metadata && typeof manifest.metadata === 'object' ? manifest.metadata : {}),
    ...(input.metadata && typeof input.metadata === 'object' ? input.metadata : {}),
  };
  const worldStats = {
    ...(manifest && manifest.worldStats && typeof manifest.worldStats === 'object' ? manifest.worldStats : {}),
    ...(input.worldStats && typeof input.worldStats === 'object' ? input.worldStats : {}),
  };
  const streamingEnabled = input.streamingEnabled !== undefined
    ? input.streamingEnabled
    : (manifest && manifest.streamingEnabled !== undefined ? manifest.streamingEnabled : null);
  const strictNoPlaceholders = Boolean(input.strictNoPlaceholders);
  const requirePublishReady = Boolean(input.requirePublishReady);
  const dualKernel = input.dualKernel !== false;
  const allowEmptyScripts = Boolean(input.allowEmptyScripts);
  const targetPlatform = input.targetPlatform === 'desktop' ? 'desktop' : 'mobile';

  const obligations = [];
  const axioms = [
    'kernel:release_gate_v1',
    'runtime_assumption:creator_hub_maturity_and_hardware_qa',
  ];

  // 1. RELEASE_SCRIPTS_PRESENT
  const hasScripts = scripts.length > 0 || allowEmptyScripts;
  obligations.push(makeObligation('RELEASE_SCRIPTS_PRESENT', hasScripts, {
    metric: scripts.length,
    threshold: allowEmptyScripts ? 0 : 1,
    detail: 'At least one Luau script is included in the release audit.',
  }));

  // 2. RELEASE_SCRIPTS_CLEAN
  const scriptCerts = [];
  const dirtyScripts = [];
  for (const s of scripts) {
    const cert = verifyLuauCertificate(s.source, {
      scriptType: s.scriptType,
      strictNoPlaceholders,
      dualKernel,
    });
    scriptCerts.push({ name: s.name, scriptType: s.scriptType, status: cert.status, failedCount: cert.failedCount, digestSha256: cert.digestSha256 });
    axioms.push(...cert.axioms);
    if (!cert.ok) {
      dirtyScripts.push({
        script: s.name,
        failedObligations: cert.obligations.filter((o) => o.status === 'FAIL').map((o) => o.id),
      });
    }
  }
  obligations.push(makeObligation('RELEASE_SCRIPTS_CLEAN', dirtyScripts.length === 0, {
    metric: dirtyScripts.length,
    threshold: 0,
    detail: 'Every audited Luau script passes static security, boundary, deprecation, and syntax obligations.',
    counterexample: dirtyScripts.length ? dirtyScripts[0] : null,
  }));

  // 3. RELEASE_SINGLE_PROCESS_RECEIPT
  const receiptLocations = [];
  for (const s of scripts) {
    if (s.scriptType === 'LocalScript') continue;
    const code = stripCommentsAndStrings(s.source, { keepStrings: false });
    const lines = code.split('\n');
    lines.forEach((ln, idx) => {
      if (/\.ProcessReceipt\s*=/.test(ln)) {
        receiptLocations.push({ script: s.name, line: idx + 1 });
      }
    });
  }
  obligations.push(makeObligation('RELEASE_SINGLE_PROCESS_RECEIPT', receiptLocations.length <= 1, {
    metric: receiptLocations.length,
    threshold: '<= 1',
    detail: 'MarketplaceService.ProcessReceipt must be assigned at most once across all server scripts.',
    counterexample: receiptLocations.length > 1 ? receiptLocations : null,
  }));

  // 4. RELEASE_REMOTE_CONTRACTS
  const hasServer = scripts.some((s) => s.scriptType !== 'LocalScript');
  const hasClient = scripts.some((s) => s.scriptType === 'LocalScript');
  const remoteGraph = extractRemoteGraph(scripts);
  const remoteOk = !(hasServer && hasClient) || remoteGraph.orphanClientFires.length === 0;
  obligations.push(makeObligation('RELEASE_REMOTE_CONTRACTS', remoteOk, {
    metric: remoteGraph.orphanClientFires.length,
    threshold: 0,
    detail: 'Every client FireServer/InvokeServer target maps to a server RemoteEvent/RemoteFunction listener or definition.',
    counterexample: remoteOk ? null : remoteGraph.orphanClientFires,
  }));

  // 5. RELEASE_DATASTORE_DURABILITY
  let usesDataStore = false;
  let hasBindToClose = false;
  let hasDurabilityPattern = false;
  for (const s of scripts) {
    if (s.scriptType === 'LocalScript') continue;
    const withStr = stripCommentsAndStrings(s.source, { keepStrings: true });
    if (/\bDataStoreService\b/.test(withStr)) usesDataStore = true;
    if (/:BindToClose\s*\(/.test(withStr)) hasBindToClose = true;
    if (/:UpdateAsync\s*\(|sessionLoaded/.test(withStr)) hasDurabilityPattern = true;
  }
  const dsOk = !usesDataStore || (hasBindToClose && hasDurabilityPattern);
  obligations.push(makeObligation('RELEASE_DATASTORE_DURABILITY', dsOk, {
    metric: { usesDataStore, hasBindToClose, hasDurabilityPattern },
    threshold: 'if usesDataStore then BindToClose && (UpdateAsync || sessionLoaded)',
    detail: 'DataStoreService usage must pair game:BindToClose() with UpdateAsync or load-failure guard.',
    counterexample: dsOk ? null : { usesDataStore, hasBindToClose, hasDurabilityPattern },
  }));

  // 6. RELEASE_PAID_RANDOM_POLICY
  const lootMath = analyzeLootTables(lootTables);
  let usesMarketplace = false;
  let mentionsPaidRandom = false;
  let hasPolicyInfo = false;
  let hasRestrictedCheck = false;
  for (const s of scripts) {
    if (s.scriptType === 'LocalScript') continue;
    const withStr = stripCommentsAndStrings(s.source, { keepStrings: true });
    if (/\bMarketplaceService\b/.test(withStr)) usesMarketplace = true;
    if (/\b(lootbox|loot_box|gacha|mystery_box|spin_wheel|paidRandom|randomItem)\b/i.test(withStr)) mentionsPaidRandom = true;
    if (/GetPolicyInfoForPlayerAsync\s*\(/.test(withStr)) hasPolicyInfo = true;
    if (/\bArePaidRandomItemsRestricted\b/.test(withStr)) hasRestrictedCheck = true;
  }
  const needsPolicyGate = lootTables.length > 0 || (usesMarketplace && mentionsPaidRandom);
  const policyGateOk = !needsPolicyGate || (hasPolicyInfo && hasRestrictedCheck);
  obligations.push(makeObligation('RELEASE_PAID_RANDOM_POLICY', lootMath.valid && policyGateOk, {
    metric: { lootValid: lootMath.valid, needsPolicyGate, hasPolicyInfo, hasRestrictedCheck },
    threshold: 'sum(percent)=100 and PolicyService gate present',
    detail: 'Paid Random Items odds must sum to exactly 100% and be gated by PolicyService.ArePaidRandomItemsRestricted on the server.',
    counterexample: (lootMath.valid && policyGateOk) ? null : { lootFailures: lootMath.failures, needsPolicyGate, hasPolicyInfo, hasRestrictedCheck },
  }));

  // 7. RELEASE_ANALYTICS_FUNNEL
  const funnelSteps = [];
  for (const s of scripts) {
    if (s.scriptType === 'LocalScript') continue;
    const withStr = stripCommentsAndStrings(s.source, { keepStrings: true });
    const re = /:LogOnboardingFunnelStepEvent\s*\([^,]+,\s*(-?\d+)\s*,\s*(["'])([^"']*)\2/g;
    let m;
    while ((m = re.exec(withStr)) !== null) {
      funnelSteps.push({ step: Number(m[1]), name: m[3], script: s.name });
    }
  }
  const funnelIssues = [];
  const stepMap = new Map();
  for (const f of funnelSteps) {
    if (!Number.isInteger(f.step) || f.step < 1 || f.step > 100) {
      funnelIssues.push({ reason: 'step_out_of_range', ...f });
    }
    if (!f.name || f.name.length > 50) {
      funnelIssues.push({ reason: 'invalid_step_name_length', length: f.name.length, ...f });
    }
    if (stepMap.has(f.step) && stepMap.get(f.step) !== f.name) {
      funnelIssues.push({ reason: 'duplicate_step_number', ...f, existingName: stepMap.get(f.step) });
    }
    stepMap.set(f.step, f.name);
  }
  const sortedSteps = Array.from(stepMap.keys()).sort((a, b) => a - b);
  let contiguous = true;
  for (let i = 0; i < sortedSteps.length; i++) {
    if (sortedSteps[i] !== i + 1) {
      contiguous = false;
      funnelIssues.push({ reason: 'non_contiguous_steps', sortedSteps });
      break;
    }
  }
  const funnelOk = funnelSteps.length === 0 || (funnelIssues.length === 0 && contiguous);
  obligations.push(makeObligation('RELEASE_ANALYTICS_FUNNEL', funnelOk, {
    metric: { stepCount: sortedSteps.length, issueCount: funnelIssues.length },
    threshold: 'contiguous 1..K, name length 1..50',
    detail: 'Onboarding funnel steps logged via AnalyticsService must be contiguous integers 1..100 with <=50-char names.',
    counterexample: funnelOk ? null : funnelIssues[0],
  }));

  // 8. RELEASE_PERF_STREAMING_BUDGET
  const perfBudget = estimatePerfBudget({
    scripts,
    assets: input.assets,
    rigs: input.rigs,
    animations: input.animations,
    worldStats,
    streamingEnabled,
    targetPlatform,
  });
  obligations.push(makeObligation('RELEASE_PERF_STREAMING_BUDGET', perfBudget.withinMemoryBudget && perfBudget.streamingOk, {
    metric: { estimatedClientMb: perfBudget.estimatedClientMb, partCount: perfBudget.partCount, streamingEnabled: perfBudget.streamingEnabled },
    threshold: { budgetMb: perfBudget.budgetMb, streamingRequiredIf: 'partCount > 1500 || extentStuds > 512' },
    detail: 'Estimated client memory stays within target platform budget and StreamingEnabled is on for large worlds.',
    counterexample: (perfBudget.withinMemoryBudget && perfBudget.streamingOk) ? null : perfBudget,
  }));

  // 9. RELEASE_METADATA_READY
  const metaIssues = [];
  if (requirePublishReady || Object.keys(metadata).length > 0) {
    const nm = typeof metadata.name === 'string' ? metadata.name.trim() : '';
    const desc = typeof metadata.description === 'string' ? metadata.description.trim() : '';
    if (requirePublishReady || metadata.name !== undefined) {
      if (nm.length < 3 || nm.length > 50) metaIssues.push('name must be 3..50 characters');
    }
    if (requirePublishReady || metadata.description !== undefined) {
      if (desc.length < 10) metaIssues.push('description must be at least 10 characters');
    }
    if (requirePublishReady) {
      if (!metadata.genre || typeof metadata.genre !== 'string') metaIssues.push('genre is required');
      if (metadata.maturityQuestionnaireCompleted !== true) metaIssues.push('maturityQuestionnaireCompleted must be true');
    }
  }
  obligations.push(makeObligation('RELEASE_METADATA_READY', metaIssues.length === 0, {
    metric: metaIssues.length,
    threshold: 0,
    detail: 'Creator Hub store metadata (name, description, genre, Maturity & Compliance) meets publishing requirements.',
    counterexample: metaIssues.length ? metaIssues : null,
  }));

  // 10. RELEASE_DUAL_KERNEL_PARITY
  if (dualKernel) {
    const indep = independentCheckRelease({ scripts, lootTables, metadata, streamingEnabled, worldStats });
    const primaryCoreOk =
      dirtyScripts.length === 0 &&
      receiptLocations.length <= 1 &&
      dsOk &&
      lootMath.valid &&
      policyGateOk &&
      funnelOk &&
      perfBudget.streamingOk;
    const indepMatches = indep.ok === primaryCoreOk || (indep.ok && primaryCoreOk);
    obligations.push(makeObligation('RELEASE_DUAL_KERNEL_PARITY', indepMatches, {
      metric: { primaryCoreOk, secondaryOk: indep.ok },
      threshold: 'primary == secondary',
      detail: 'Independent zero-shared-import release checker agrees with primary release auditor.',
      counterexample: indepMatches ? null : { secondaryFailures: indep.failures },
    }));
    axioms.push('secondary_kernel:independent_release_v1');
  }

  return finalizeCertificate('release_audit', obligations, axioms, {
    verificationConfig: {
      strictNoPlaceholders,
      dualKernel,
      requirePublishReady,
      allowEmptyScripts,
      targetPlatform,
    },
    summary: {
      scriptCount: scripts.length,
      receiptHandlerCount: receiptLocations.length,
      usesDataStore,
      needsPolicyGate,
      funnelStepCount: sortedSteps.length,
    },
    scriptCertificates: scriptCerts,
    remoteGraph,
    lootMath,
    funnelSummary: { steps: funnelSteps, uniqueSteps: sortedSteps, issues: funnelIssues },
    perfBudget,
    launchChecklist: buildLaunchChecklist({ requirePublishReady, metadata }),
  });
}

function prepareReleasePackage({
  workspaceRoot,
  projectName = 'MyRobloxGame',
  features = RELEASE_FEATURE_TEMPLATES,
  metadata = {},
  lootTables = [],
  streamingEnabled = true,
  writeFiles = false,
} = {}) {
  const chosenFeatures = Array.from(new Set(
    (Array.isArray(features) && features.length > 0 ? features : RELEASE_FEATURE_TEMPLATES)
      .filter((f) => RELEASE_FEATURE_TEMPLATES.includes(f))
  ));

  const generatedFiles = [];
  for (const tpl of chosenFeatures) {
    const gen = generateLuauScript({ template: tpl, name: `${projectName}_${tpl}` });
    if (gen && gen.ok) {
      generatedFiles.push({
        path: gen.recommendedFile,
        content: gen.source,
        scriptType: gen.scriptType,
        template: tpl,
      });
    }
  }

  const manifestObj = {
    schema: 'roblox-release-manifest/v1',
    metadata: {
      name: metadata.name || projectName,
      description: metadata.description || `${projectName} ready for Roblox Creator Hub publishing.`,
      genre: metadata.genre || 'Adventure',
      maturityQuestionnaireCompleted: Boolean(metadata.maturityQuestionnaireCompleted),
    },
    streamingEnabled: Boolean(streamingEnabled),
    lootTables: Array.isArray(lootTables) ? lootTables : [],
    worldStats: metadata.worldStats || { partCount: 0, triangleCount: 0, textureCount: 0, extentStuds: 0 },
  };
  generatedFiles.push({
    path: 'release-manifest.json',
    content: JSON.stringify(manifestObj, null, 2) + '\n',
    scriptType: 'config',
    template: 'release_manifest',
  });

  const projectJsonPath = workspaceRoot ? path.join(workspaceRoot, 'default.project.json') : null;
  if (!projectJsonPath || !fs.existsSync(projectJsonPath)) {
    generatedFiles.push({
      path: 'default.project.json',
      content: JSON.stringify({
        name: projectName,
        tree: {
          $className: 'DataModel',
          ReplicatedStorage: { $path: 'src/shared' },
          ServerScriptService: { $path: 'src/server' },
          StarterPlayer: { StarterPlayerScripts: { $path: 'src/client' } },
          Workspace: { $properties: { StreamingEnabled: Boolean(streamingEnabled) } },
        },
      }, null, 2) + '\n',
      scriptType: 'config',
      template: 'rojo_project',
    });
  }

  const written = [];
  if (writeFiles && workspaceRoot) {
    for (const file of generatedFiles) {
      const res = writeWorkspaceFile(workspaceRoot, file.path, file.content);
      if (res && res.ok) written.push(res.path);
    }
  }

  const scriptsForAudit = generatedFiles
    .filter((f) => /\.(luau|lua)$/i.test(f.path))
    .map((f) => ({ name: f.path, path: f.path, scriptType: f.scriptType, source: f.content }));

  const releaseAudit = verifyReleaseCertificate({
    scripts: scriptsForAudit,
    lootTables: manifestObj.lootTables,
    metadata: manifestObj.metadata,
    streamingEnabled: manifestObj.streamingEnabled,
    worldStats: manifestObj.worldStats,
    strictNoPlaceholders: true,
    dualKernel: true,
  });

  return {
    ok: releaseAudit.ok,
    projectName,
    features: chosenFeatures,
    writeFiles: Boolean(writeFiles),
    fileCount: generatedFiles.length,
    files: generatedFiles.map((f) => ({ path: f.path, template: f.template, bytes: Buffer.byteLength(f.content, 'utf8') })),
    written,
    releaseAudit,
    runbook: [
      '1. Review generated scripts under src/server/ and replace placeholder numeric ProductId/GamePassId constants with Creator Hub IDs.',
      '2. Complete Content Ratings / Maturity & Compliance questionnaire on Creator Hub and set maturityQuestionnaireCompleted=true in release-manifest.json.',
      '3. Run release_audit_project({ requirePublishReady: true, strictNoPlaceholders: true }) until CERTIFIED.',
      '4. Export .rbxl from Studio (or Rojo build) and test via opencloud_publish_place({ versionType: "Saved", execute: false }).',
      '5. Run opencloud_luau_execute smoke tests on Saved version before switching versionType to "Published".',
    ],
  };
}

module.exports = {
  RELEASE_FEATURE_TEMPLATES,
  verifyReleaseCertificate,
  prepareReleasePackage,
  analyzeLootTables,
  extractRemoteGraph,
  estimatePerfBudget,
};
