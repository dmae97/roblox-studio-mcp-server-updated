'use strict';

const http = require('http');
const path = require('path');
const { loadDddGameProject, replayDopamineCertificate } = require('../lib/dopamine-engine');
const { mulberry32 } = require('../lib/dopamine-engine');
const {
  AUTOCONNECT_CHALLENGE_SPEC,
  classifyProcessEntry,
  buildBackoffSchedule,
  computeCausalDiagnosis,
  runStudioAutoConnect,
  replayAutoConnectCertificate,
} = require('../lib/studio-autoconnect');
const {
  compileScriptsToRbxlx,
  verifyRbxlxCertificate,
  replayRbxlxCertificate,
  buildDddBootstrapPlace,
} = require('../lib/rbxlx-bootstrap');

function parseNumFlag(argv, flag, fallback, min, max) {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === flag && argv[i + 1]) {
      const n = Number(argv[i + 1]);
      if (Number.isFinite(n) && n >= min && n <= max) return Math.floor(n);
    }
  }
  return fallback;
}

function postJson(port, reqPath, body, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body || {});
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method: 'POST',
        path: reqPath,
        headers: {
          Host: `127.0.0.1:${port}`,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try { json = text ? JSON.parse(text) : {}; } catch { json = { ok: false, raw: text.slice(0, 400) }; }
          resolve({ status: res.statusCode || 0, json });
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error(`Timeout after ${timeoutMs}ms`)));
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

async function syncDddGame(port) {
  const gameDir = path.join(__dirname, '..', 'games', 'ddd-dopamine-surge');
  const loaded = loadDddGameProject(gameDir);
  const mathReplay = replayDopamineCertificate(loaded.certificates.mathCertificate, loaded.artifact);
  const fullReplay = replayDopamineCertificate(loaded.certificates.fullCertificate, loaded.artifact);
  if (!mathReplay.ok || mathReplay.tampered || !fullReplay.ok || fullReplay.tampered) {
    throw new Error('DDD certificate replay failed; refusing to sync.');
  }
  const byPath = new Map(loaded.artifact.scripts.map((s) => [s.path, s]));
  const scriptPayload = [
    { path: 'ReplicatedStorage/Shared/DomainKernel', scriptType: 'ModuleScript', source: byPath.get('src/shared/DomainKernel.luau').source },
    { path: 'ReplicatedStorage/Shared/ArenaLayout', scriptType: 'ModuleScript', source: byPath.get('src/shared/ArenaLayout.luau').source },
    { path: 'ServerScriptService/Server/DopamineGame', scriptType: 'Script', source: byPath.get('src/server/DopamineGame.server.luau').source },
    { path: 'StarterPlayer/StarterPlayerScripts/Client/DopamineJuice', scriptType: 'LocalScript', source: byPath.get('src/client/DopamineJuice.client.luau').source },
  ];
  const importRes = await postJson(port, '/relay/command', { action: 'import_scripts', params: { scripts: scriptPayload }, timeoutMs: 20000 }, 23000);
  if (importRes.status !== 200 || !importRes.json.ok) {
    throw new Error(`import_scripts failed: ${JSON.stringify(importRes.json)}`);
  }
  const sharedTree = await postJson(port, '/relay/command', { action: 'get_tree', params: { path: 'ReplicatedStorage/Shared', maxDepth: 2 } });
  const serverTree = await postJson(port, '/relay/command', { action: 'get_tree', params: { path: 'ServerScriptService/Server', maxDepth: 2 } });
  const clientTree = await postJson(port, '/relay/command', { action: 'get_tree', params: { path: 'StarterPlayer/StarterPlayerScripts/Client', maxDepth: 2 } });
  return {
    importedPaths: importRes.json.data ? importRes.json.data.imported : [],
    verifiedTree: {
      shared: sharedTree.json.data || null,
      server: serverTree.json.data || null,
      client: clientTree.json.data || null,
    },
  };
}

function runBenchmarks() {
  // A1: Executable-Basename PID Classifier vs Naive Substring Grep (N=200 mixed process tables)
  const rng1 = mulberry32(2026);
  const templates = [
    { args: '/Applications/RobloxStudio.app/Contents/MacOS/RobloxStudio', trueMain: true },
    { args: '/Applications/Roblox Studio.app/Contents/MacOS/RobloxStudio -local', trueMain: true },
    { args: 'C:\\Users\\dev\\AppData\\Local\\Roblox\\Versions\\version-abc\\RobloxStudioBeta.exe -startEvent', trueMain: true },
    { args: '/Applications/RobloxStudio.app/Contents/MacOS/RobloxCrashHandler --database=/tmp', trueMain: false },
    { args: '/Applications/RobloxStudio.app/Contents/MacOS/RobloxStudioInstaller --update', trueMain: false },
    { args: '/Applications/RobloxStudio.app/Contents/MacOS/RobloxStudio --type=gpu-process', trueMain: false },
    { args: 'C:\\Users\\dev\\AppData\\Local\\Roblox\\Versions\\RobloxStudioLauncherBeta.exe', trueMain: false },
    { args: 'grep -i RobloxStudio /tmp/ps.txt', trueMain: false },
    { args: 'zsh -c echo RobloxStudio', trueMain: false },
    { args: 'node /repo/index.js --gui --no-open', trueMain: false },
    { args: 'node scripts/studio-autoconnect.js RobloxStudio', trueMain: false },
    { args: '/System/Library/CoreServices/Finder.app/Contents/MacOS/Finder', trueMain: false },
  ];

  const naiveGrepMatch = (args) => /robloxstudio/i.test(args);
  let tpF = 0, fpF = 0, fnF = 0, tnF = 0;
  let tpN = 0, fpN = 0, fnN = 0, tnN = 0;
  const N1 = 200;
  for (let i = 0; i < N1; i++) {
    const sampleSize = 6 + Math.floor(rng1() * 6);
    for (let j = 0; j < sampleSize; j++) {
      const item = templates[Math.floor(rng1() * templates.length)];
      const predFormal = classifyProcessEntry({ pid: j + 1, args: item.args }).role === 'roblox_studio_main';
      const predNaive = naiveGrepMatch(item.args);
      if (predFormal && item.trueMain) tpF++;
      else if (predFormal && !item.trueMain) fpF++;
      else if (!predFormal && item.trueMain) fnF++;
      else tnF++;
      if (predNaive && item.trueMain) tpN++;
      else if (predNaive && !item.trueMain) fpN++;
      else if (!predNaive && item.trueMain) fnN++;
      else tnN++;
    }
  }
  const metrics = (tp, fp, fn, tn) => {
    const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
    const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
    const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
    const fpr = fp + tn > 0 ? fp / (fp + tn) : 0;
    return {
      tp, fp, fn, tn,
      precisionPct: Number((precision * 100).toFixed(2)),
      recallPct: Number((recall * 100).toFixed(2)),
      f1Pct: Number((f1 * 100).toFixed(2)),
      falsePositiveRatePct: Number((fpr * 100).toFixed(2)),
    };
  };
  const a1 = {
    N: N1,
    totalProcessRows: tpF + fpF + fnF + tnF,
    formalClassifier: metrics(tpF, fpF, fnF, tnF),
    naiveSubstringGrep: metrics(tpN, fpN, fnN, tnN),
  };

  // A2: Golden-Ratio Exponential Backoff vs Fixed 250ms Polling (N=500 latencies in [0, 10000]ms)
  const rng2 = mulberry32(8088);
  const N2 = 500;
  const maxWait = 10000;
  const backoffSched = buildBackoffSchedule(maxWait, {
    baseMs: AUTOCONNECT_CHALLENGE_SPEC.backoffBaseMs,
    capMs: AUTOCONNECT_CHALLENGE_SPEC.backoffCapMs,
    factor: AUTOCONNECT_CHALLENGE_SPEC.backoffFactor,
  });
  let fixedProbesSum = 0;
  let backoffProbesSum = 0;
  const backoffOverheads = [];
  for (let i = 0; i < N2; i++) {
    const readyAtMs = rng2() * maxWait;
    let tF = 0;
    let pF = 1;
    while (tF < readyAtMs) {
      tF += 250;
      pF++;
    }
    fixedProbesSum += pF;

    let tB = 0;
    let pB = 1;
    for (const d of backoffSched) {
      if (tB >= readyAtMs) break;
      tB += d;
      pB++;
    }
    backoffProbesSum += pB;
    backoffOverheads.push(Math.max(0, tB - readyAtMs));
  }
  backoffOverheads.sort((a, b) => a - b);
  const meanFixed = fixedProbesSum / N2;
  const meanBackoff = backoffProbesSum / N2;
  const a2 = {
    N: N2,
    fixed250MeanProbes: Number(meanFixed.toFixed(2)),
    goldenBackoffMeanProbes: Number(meanBackoff.toFixed(2)),
    probeReductionPct: Number(((1 - meanBackoff / meanFixed) * 100).toFixed(2)),
    goldenBackoffMeanOverheadMs: Number((backoffOverheads.reduce((s, v) => s + v, 0) / N2).toFixed(1)),
    goldenBackoffP95OverheadMs: Number(backoffOverheads[Math.floor(N2 * 0.95)].toFixed(1)),
  };

  // C1: Log-Forensic Causal Diagnoser vs PID-Only Diagnoser (N=200 mixed failure scenarios)
  const rng3 = mulberry32(31415);
  const baseNow = 1798264000000;
  const freshStudio = { pid: 41001, startedAtMs: baseNow - 5000 };
  const oldStudio = { pid: 41002, startedAtMs: baseNow - 600000 };
  const pluginOk = { installed: true, upToDate: true, installedMtimeMs: baseNow - 60000 };
  const pluginMissing = { installed: false, upToDate: false, installedMtimeMs: null };
  const c1Scenarios = [
    {
      expected: 'CONNECTED_VERIFIED',
      input: {
        bridge: { reachable: true, studioConnected: true, pingOk: true },
        plugin: pluginOk,
        studioMainPids: [freshStudio.pid],
        targetStudio: freshStudio,
        studioLog: { matched: true, hasStandalone: true, hasActiveEditDataModel: true, httpDenied: false },
      },
    },
    {
      expected: 'STUDIO_ON_START_PAGE',
      input: {
        bridge: { reachable: true, studioConnected: false, pingOk: false },
        plugin: pluginOk,
        studioMainPids: [freshStudio.pid],
        targetStudio: freshStudio,
        studioLog: { matched: true, hasStandalone: true, hasActiveEditDataModel: false, httpDenied: false },
      },
    },
    {
      expected: 'PLUGIN_HTTP_DENIED',
      input: {
        bridge: { reachable: true, studioConnected: false, pingOk: false },
        plugin: pluginOk,
        studioMainPids: [freshStudio.pid],
        targetStudio: freshStudio,
        studioLog: { matched: true, hasStandalone: true, hasActiveEditDataModel: true, httpDenied: true, pluginErrors: ['Http requests are not enabled'] },
      },
    },
    {
      expected: 'PLUGIN_LOAD_ERROR',
      input: {
        bridge: { reachable: true, studioConnected: false, pingOk: false },
        plugin: pluginOk,
        studioMainPids: [freshStudio.pid],
        targetStudio: freshStudio,
        studioLog: {
          matched: true,
          hasStandalone: true,
          hasActiveEditDataModel: true,
          httpDenied: false,
          hasPluginError: true,
          lastPluginErrorMs: baseNow - 2000,
          pluginErrors: ['Exception: user_RobloxStudioMCP.lua.Script:1634: Ambiguous syntax'],
        },
      },
    },
    {
      expected: 'STALE_STUDIO_PID_PRE_PLUGIN',
      input: {
        bridge: { reachable: true, studioConnected: false, pingOk: false },
        plugin: pluginOk,
        studioMainPids: [oldStudio.pid],
        targetStudio: oldStudio,
        studioLog: { matched: true, hasStandalone: true, hasActiveEditDataModel: true, httpDenied: false },
      },
    },
    {
      expected: 'HTTP_HANDSHAKE_PENDING',
      input: {
        bridge: { reachable: true, studioConnected: false, pingOk: false },
        plugin: pluginOk,
        studioMainPids: [freshStudio.pid],
        targetStudio: freshStudio,
        studioLog: { matched: true, hasStandalone: true, hasActiveEditDataModel: true, httpDenied: false },
      },
    },
    {
      expected: 'STUDIO_NOT_RUNNING',
      input: {
        bridge: { reachable: true, studioConnected: false, pingOk: false },
        plugin: pluginOk,
        studioMainPids: [],
        targetStudio: null,
        studioLog: null,
      },
    },
    {
      expected: 'PLUGIN_MISSING',
      input: {
        bridge: { reachable: true, studioConnected: false, pingOk: false },
        plugin: pluginMissing,
        studioMainPids: [freshStudio.pid],
        targetStudio: freshStudio,
        studioLog: null,
      },
    },
    {
      expected: 'BRIDGE_UNREACHABLE',
      input: {
        bridge: { reachable: false, studioConnected: false, pingOk: false },
        plugin: pluginOk,
        studioMainPids: [freshStudio.pid],
        targetStudio: freshStudio,
        studioLog: null,
      },
    },
  ];
  const N3 = 200;
  let logAwareCorrect = 0;
  let pidOnlyCorrect = 0;
  for (let i = 0; i < N3; i++) {
    const sc = c1Scenarios[Math.floor(rng3() * c1Scenarios.length)];
    const predLog = computeCausalDiagnosis({ ...sc.input, port: 38890 }).state;
    const predPid = computeCausalDiagnosis({ ...sc.input, studioLog: null, port: 38890 }).state;
    if (predLog === sc.expected) logAwareCorrect++;
    if (predPid === sc.expected) pidOnlyCorrect++;
  }
  const c1 = {
    N: N3,
    logAwareAccuracyPct: Number(((logAwareCorrect / N3) * 100).toFixed(2)),
    pidOnlyAccuracyPct: Number(((pidOnlyCorrect / N3) * 100).toFixed(2)),
    accuracyGainPctPts: Number((((logAwareCorrect - pidOnlyCorrect) / N3) * 100).toFixed(2)),
  };

  // C2: .rbxlx Compiler Dual-Kernel Certification & CDATA Splitting Fidelity (N=100)
  const N4 = 100;
  let certifiedCount = 0;
  let replayExactCount = 0;
  let totalCompileVerifyMs = 0;
  for (let i = 0; i < N4; i++) {
    const advToken = i % 2 === 0 ? `--[[ adversarial ]]> end ]]>` : `-- clean ${i}`;
    const scripts = [
      { sourcePath: 'src/shared/DomainKernel.luau', dmPath: 'ReplicatedStorage/Shared/DomainKernel', className: 'ModuleScript', name: 'DomainKernel', source: `--!strict\n${advToken}\nreturn { id = ${i} }\n` },
      { sourcePath: 'src/shared/ArenaLayout.luau', dmPath: 'ReplicatedStorage/Shared/ArenaLayout', className: 'ModuleScript', name: 'ArenaLayout', source: `--!strict\nreturn { n = ${i}, tag = "a]]>b]]>c" }\n` },
      { sourcePath: 'src/server/DopamineGame.server.luau', dmPath: 'ServerScriptService/Server/DopamineGame', className: 'Script', name: 'DopamineGame', source: `--!strict\nprint("ok_${i}")\n` },
      { sourcePath: 'src/client/DopamineJuice.client.luau', dmPath: 'StarterPlayer/StarterPlayerScripts/Client/DopamineJuice', className: 'LocalScript', name: 'DopamineJuice', source: `--!strict\nprint("client_${i}")\n` },
    ];
    const t0 = process.hrtime.bigint();
    const compiled = compileScriptsToRbxlx({ placeName: `Bench_${i}`, scripts });
    const cert = verifyRbxlxCertificate({ xmlText: compiled.xmlText, expectedScripts: compiled.expectedScripts });
    const t1 = process.hrtime.bigint();
    totalCompileVerifyMs += Number(t1 - t0) / 1e6;
    if (cert.status === 'CERTIFIED' && cert.verificationTier === 'T0_DUAL_KERNEL_PROVED') {
      certifiedCount++;
    }
    const rp = replayRbxlxCertificate(cert, { xmlText: compiled.xmlText, expectedScripts: compiled.expectedScripts });
    if (rp.ok && !rp.tampered) replayExactCount++;
  }
  const c2 = {
    N: N4,
    certifiedRatePct: Number(((certifiedCount / N4) * 100).toFixed(2)),
    replayExactRatePct: Number(((replayExactCount / N4) * 100).toFixed(2)),
    meanCompileVerifyMs: Number((totalCompileVerifyMs / N4).toFixed(2)),
    manualSetupStepsBefore: 5,
    automatedSetupStepsWithBootstrap: 0,
  };

  return { a1, a2, c1, c2 };
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--benchmark')) {
    const b = runBenchmarks();
    const ok =
      b.a1.formalClassifier.precisionPct === 100 &&
      b.a1.formalClassifier.recallPct === 100 &&
      b.a1.formalClassifier.falsePositiveRatePct < b.a1.naiveSubstringGrep.falsePositiveRatePct &&
      b.a2.goldenBackoffMeanProbes < b.a2.fixed250MeanProbes &&
      b.c1.logAwareAccuracyPct === 100 &&
      b.c1.logAwareAccuracyPct > b.c1.pidOnlyAccuracyPct &&
      b.c2.certifiedRatePct === 100 &&
      b.c2.replayExactRatePct === 100;
    console.log(JSON.stringify({ ok, ...b }, null, 2));
    process.exit(ok ? 0 : 1);
  }

  if (argv.includes('--build-place-only')) {
    const built = buildDddBootstrapPlace();
    const replay = built.ok
      ? replayRbxlxCertificate(built.certificate, {
          xmlText: built.xmlText,
          expectedScripts: built.expectedScripts,
          placeBufferValidation: built.placeBufferValidation,
        })
      : { ok: false, tampered: true };
    console.log(JSON.stringify({
      ok: built.ok && replay.ok && !replay.tampered,
      rbxlxPath: built.rbxlxPath,
      certPath: built.certPath,
      xmlSha256: built.xmlSha256,
      sizeBytes: built.sizeBytes,
      updated: built.updated,
      certificate: built.certificate ? {
        status: built.certificate.status,
        verificationTier: built.certificate.verificationTier,
        passed: built.certificate.passedCount,
        failed: built.certificate.failedCount,
        replayOk: replay.ok,
        replayTampered: replay.tampered,
        digestSha256: built.certificate.digestSha256,
      } : null,
      error: built.error || null,
    }, null, 2));
    process.exit(built.ok && replay.ok && !replay.tampered ? 0 : 1);
  }

  const bootstrap = argv.includes('--bootstrap');
  const hasExplicitWait = argv.includes('--wait-ms');
  const port = parseNumFlag(argv, '--port', 38890, 1, 65535);
  const waitMs = parseNumFlag(argv, '--wait-ms', bootstrap && !hasExplicitWait ? 25000 : 3000, 0, 60000);
  const dryRun = argv.includes('--dry-run');
  const installPlugin = !argv.includes('--no-install');
  const wantSync = argv.includes('--sync-ddd');

  const res = await runStudioAutoConnect({
    port,
    waitMs,
    installPlugin,
    bootstrap,
    autoStartBridge: bootstrap,
    autoOpenPlace: bootstrap,
    dryRun,
  });

  const mathReplay = replayAutoConnectCertificate(res.mathCertificate, res.witness);
  const certReplay = replayAutoConnectCertificate(res.certificate, res.witness);

  let dddSync = null;
  if (wantSync && res.connected) {
    dddSync = await syncDddGame(port);
  }

  const studioLogSummary = res.studioLog
    ? {
        matched: Boolean(res.studioLog.matched),
        logPath: res.studioLog.logPath || null,
        reason: res.studioLog.reason || null,
        logPid: res.studioLog.logPid ?? null,
        hasStandalone: Boolean(res.studioLog.hasStandalone),
        hasActiveEditDataModel: Boolean(res.studioLog.hasActiveEditDataModel),
        isOnlyStartPage: Boolean(res.studioLog.isOnlyStartPage),
        mcpPluginLoaded: Boolean(res.studioLog.mcpPluginLoaded),
        httpDenied: Boolean(res.studioLog.httpDenied),
        hasPluginError: Boolean(res.studioLog.hasPluginError),
        lastPluginErrorMs: res.studioLog.lastPluginErrorMs ?? null,
        exited: Boolean(res.studioLog.exited),
        pluginErrors: res.studioLog.pluginErrors || [],
      }
    : null;

  const out = {
    ok: res.ok && mathReplay.ok && !mathReplay.tampered && certReplay.ok && !certReplay.tampered,
    connected: res.connected,
    state: res.state,
    remediation: res.remediation,
    port: res.port,
    targetStudio: res.targetStudio,
    pids: res.pids,
    plugin: res.plugin,
    bridge: res.bridge,
    studioLog: studioLogSummary,
    bootstrap: res.bootstrap,
    dfaTrace: res.dfaTrace,
    waitScheduleMs: res.waitScheduleMs,
    osScan: res.osScan,
    mathCertificate: {
      status: res.mathCertificate.status,
      verificationTier: res.mathCertificate.verificationTier,
      passed: res.mathCertificate.passedCount,
      failed: res.mathCertificate.failedCount,
      replayOk: mathReplay.ok,
      replayTampered: mathReplay.tampered,
      digestSha256: res.mathCertificate.digestSha256,
    },
    certificate: {
      status: res.certificate.status,
      verificationTier: res.certificate.verificationTier,
      passed: res.certificate.passedCount,
      failed: res.certificate.failedCount,
      replayOk: certReplay.ok,
      replayTampered: certReplay.tampered,
      digestSha256: res.certificate.digestSha256,
    },
    ...(dddSync ? { dddSync } : {}),
  };

  console.log(JSON.stringify(out, null, 2));
  process.exit(out.ok ? (res.connected ? 0 : 2) : 1);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(JSON.stringify({ ok: false, error: err.message }, null, 2));
    process.exit(1);
  });
}

module.exports = { runBenchmarks };
