'use strict';

const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const {
  makeObligation,
  finalizeCertificate,
  sha256Hex,
} = require('./formal-verifier');
const { analyzeLuau } = require('./luau-analyzer');
const { listHarnesses, installHarnessConfig } = require('./harnesses');
const {
  independentCheckPluginDeploy,
  independentCheckOnboardingWitness,
} = require('./onboarding-independent-checker');
const {
  preparePluginSourceForStudio,
  deploySafeStudioPlugin,
  runStudioAutoConnect,
} = require('./studio-autoconnect');

const REPO_ROOT = path.join(__dirname, '..');
const DEFAULT_PLUGIN_SRC = path.join(REPO_ROOT, 'plugin', 'RobloxStudioMCP.lua');
const DEFAULT_AUTO_ENTRY = path.join(REPO_ROOT, 'scripts', 'mcp-auto-entry.js');

function verifyPluginDeployCertificate({ rawSource, deployedSource, appliedFixes = [] } = {}) {
  const rawStr = String(rawSource ?? '');
  const depStr = String(deployedSource ?? '');
  const rawLineCount = rawStr.split(/\r?\n/).length;
  const depLineCount = depStr.split(/\r?\n/).length;
  const luauRes = analyzeLuau(depStr, { scriptType: 'Script' });
  const luauErrors = luauRes && luauRes.counts ? luauRes.counts.errors : 0;
  const indep = independentCheckPluginDeploy({
    rawSource: rawStr,
    deployedSource: depStr,
    appliedFixes,
  });
  const linePreserved = rawLineCount === depLineCount;
  const markersIntact = depStr.includes('McpAutoConnect') && depStr.includes('HttpService:RequestAsync');

  const obligations = [
    makeObligation('PD_LINE_COUNT_PRESERVED', linePreserved, {
      metric: { rawLineCount, depLineCount },
      threshold: 'rawLineCount == depLineCount',
      detail: 'Safe Luau disambiguation preserves 1:1 line numbers for exact Studio stack traces.',
    }),
    makeObligation('PD_LUAU_STATIC_CLEAN', luauErrors === 0, {
      metric: { errors: luauErrors, warnings: luauRes && luauRes.counts ? luauRes.counts.warnings : 0 },
      threshold: 'errors == 0',
      detail: 'Deployed plugin passes Luau static analyzer with zero errors.',
      counterexample: luauErrors > 0 ? (luauRes.diagnostics || []).slice(0, 3) : null,
    }),
    makeObligation('PD_AUTOCONNECT_MARKER_INTACT', markersIntact, {
      metric: { markersIntact },
      threshold: 'McpAutoConnect && HttpService:RequestAsync present',
      detail: 'Auto-connect and HTTP bridge markers remain intact after safe deploy.',
    }),
  ];
  const primaryCoreOk = obligations.every((o) => o.status === 'PASS');
  obligations.push(makeObligation('PD_DUAL_KERNEL_PARITY', indep.ok && indep.ok === primaryCoreOk, {
    metric: { primaryCoreOk, secondaryOk: indep.ok, fixCount: indep.fixCount, remainingAmbiguous: indep.remainingAmbiguousCount },
    threshold: 'primary == secondary (zero-import)',
    detail: 'Zero-import independent plugin deploy verifier confirms semicolon-only disambiguation.',
    counterexample: indep.ok ? null : indep.failures,
  }));

  return finalizeCertificate(
    'plugin_deploy',
    obligations,
    ['kernel:plugin_safe_deploy_v1', 'secondary_kernel:independent_plugin_deploy_v1'],
    {
      fixCount: appliedFixes.length,
      lineCount: depLineCount,
      sourceSha256: sha256Hex(rawStr),
      deployedSha256: sha256Hex(depStr),
    }
  );
}

function verifyLiveStudioTree(port, { treePath = 'ReplicatedStorage/Shared', timeoutMs = 6000 } = {}) {
  return new Promise((resolve) => {
    const payload = JSON.stringify({
      action: 'get_tree',
      params: { path: treePath, maxDepth: 2 },
      timeoutMs,
    });
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method: 'POST',
        path: '/relay/command',
        headers: {
          Host: `127.0.0.1:${port}`,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
        },
        timeout: timeoutMs + 2000,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try { json = text ? JSON.parse(text) : {}; } catch { json = { ok: false, raw: text.slice(0, 200) }; }
          resolve({
            ok: res.statusCode === 200 && Boolean(json && json.ok),
            statusCode: res.statusCode || 0,
            path: treePath,
            data: json && json.data ? json.data : null,
            error: json && json.error ? json.error : null,
          });
        });
      }
    );
    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false, statusCode: 0, path: treePath, data: null, error: `Timeout after ${timeoutMs}ms` });
    });
    req.on('error', (err) => {
      resolve({ ok: false, statusCode: 0, path: treePath, data: null, error: err.message });
    });
    req.write(payload);
    req.end();
  });
}

function configureDetectedHarnesses({
  workspaceDir = REPO_ROOT,
  port = 38890,
  entryFile = DEFAULT_AUTO_ENTRY,
  write = false,
  targets = ['detected'],
  scope = 'user',
  homeDir = os.homedir(),
  platform = process.platform,
  readonly = false,
} = {}) {
  const all = listHarnesses({ workspaceDir, homeDir, platform });
  const detectedIds = all.filter((h) => h.detected).map((h) => h.id);
  const selectedSet = new Set();
  for (const t of Array.isArray(targets) ? targets : [targets]) {
    if (t === 'all') {
      for (const h of all) selectedSet.add(h.id);
    } else if (t === 'detected') {
      for (const id of detectedIds) selectedSet.add(id);
    } else if (t) {
      selectedSet.add(String(t));
    }
  }
  const selectedIds = Array.from(selectedSet);
  const written = [];
  const errors = [];

  if (write && !readonly) {
    for (const id of selectedIds) {
      try {
        const res = installHarnessConfig(id, {
          entryFile,
          workspaceDir,
          port,
          scope,
          homeDir,
          platform,
          readonly,
        });
        written.push({ id: res.id, name: res.name, path: res.path, format: res.format });
      } catch (err) {
        errors.push({ id, error: err.message });
      }
    }
  }

  return {
    ok: errors.length === 0,
    entryFile,
    detectedIds,
    selectedIds,
    written,
    errors,
  };
}

function buildOnboardingCertificates(witness) {
  const { stages, pluginDeploy, autoconnect, overallReady, harnessWrittenCount, readonly } = witness;
  const indep = independentCheckOnboardingWitness({
    stages,
    pluginDeploy,
    autoconnect,
    overallReady,
    harnessWrittenCount,
    readonly,
  });
  const stageOk = Array.isArray(stages) && stages.length === 6 && stages.every((s) => s.id && s.status);
  const readyOk = Boolean(overallReady) === Boolean(pluginDeploy.ok && autoconnect.connected && autoconnect.state === 'CONNECTED_VERIFIED');
  const readonlySafe = !(
    readonly === true &&
    (pluginDeploy.updatedNow === true ||
      harnessWrittenCount > 0 ||
      (autoconnect.bootstrap && (autoconnect.bootstrap.bridgeStarted || autoconnect.bootstrap.placeOpened)))
  );

  const mathObligations = [
    makeObligation('OB_STAGE_SEQUENCE_COMPLETE', stageOk, {
      metric: { stageCount: Array.isArray(stages) ? stages.length : 0 },
      threshold: '6 ordered stages with valid status',
      detail: 'Onboarding emits all 6 beginner stages in deterministic order.',
    }),
    makeObligation('OB_FAIL_CLOSED_READY', readyOk, {
      metric: { overallReady: Boolean(overallReady), state: autoconnect.state || null },
      threshold: 'overallReady iff pluginDeploy.ok && connected && CONNECTED_VERIFIED',
      detail: 'Never reports beginner setup ready without verified plugin deploy and live Studio ping.',
    }),
    makeObligation('OB_READONLY_ZERO_MUTATION', readonlySafe, {
      metric: { readonly: Boolean(readonly), readonlySafe },
      threshold: 'zero mutations in readonly mode',
      detail: 'Read-only or dry-run mode never edits plugin files, client configs, bridge, or Studio.',
    }),
  ];
  const primaryCoreOk = mathObligations.every((o) => o.status === 'PASS');
  mathObligations.push(makeObligation('OB_DUAL_KERNEL_PARITY', indep.ok && indep.ok === primaryCoreOk, {
    metric: { primaryCoreOk, secondaryOk: indep.ok },
    threshold: 'primary == secondary (zero-import)',
    detail: 'Zero-import onboarding witness verifier agrees with primary orchestrator.',
    counterexample: indep.ok ? null : indep.failures,
  }));

  const mathAxioms = ['kernel:beginner_onboarding_v1', 'secondary_kernel:independent_onboarding_v1'];
  const mathCertificate = finalizeCertificate('onboarding_math', mathObligations, mathAxioms, {
    overallReady: Boolean(overallReady),
    finalState: autoconnect.state || null,
  });

  const sessionCertificate = finalizeCertificate(
    'onboarding_session',
    mathObligations,
    [...mathAxioms, 'runtime_assumption:os_studio_launcher', 'runtime_assumption:loopback_http_bridge'],
    {
      overallReady: Boolean(overallReady),
      finalState: autoconnect.state || null,
      witnessSha256: sha256Hex(witness),
    }
  );
  return { mathCertificate, certificate: sessionCertificate };
}

function replayOnboardingCertificate(certificate, witness) {
  if (!certificate || typeof certificate !== 'object' || !certificate.digestSha256 || !certificate.kind) {
    return { ok: false, kind: null, tampered: true, expectedDigest: null, actualDigest: null, replayed: null };
  }
  const built = buildOnboardingCertificates(witness);
  const replayed = certificate.kind === 'onboarding_math' ? built.mathCertificate : built.certificate;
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

async function runBeginnerOnboarding({
  workspaceDir = REPO_ROOT,
  port = 38890,
  waitMs = 25000,
  pluginSrc = DEFAULT_PLUGIN_SRC,
  pluginDirs = null,
  entryFile = DEFAULT_AUTO_ENTRY,
  bootstrap = true,
  autoOpenStudio = true,
  writeHarnesses = false,
  harnessTargets = ['detected'],
  verifyTree = true,
  dryRun = false,
  readonly = false,
  homeDir = os.homedir(),
  platform = process.platform,
  pluginDeployer = deploySafeStudioPlugin,
  harnessConfigurer = configureDetectedHarnesses,
  autoconnectRunner = runStudioAutoConnect,
  liveTreeVerifier = verifyLiveStudioTree,
} = {}) {
  const effectiveReadonly = Boolean(readonly || dryRun);
  const nodeMajor = Number(String(process.versions.node || '0').split('.')[0]);
  const envOk = nodeMajor >= 18;

  // Stage 2: Safe plugin auto-install + dual-kernel syntax disambiguation cert
  let pluginDeploy = {
    ok: false,
    installed: false,
    upToDate: false,
    updatedNow: false,
    pluginPaths: [],
    appliedSyntaxFixes: [],
    upstreamSyntaxIssues: [],
    syntaxIssues: [],
    sourceSha256: null,
    deployedSha256: null,
    installedMtimeMs: null,
    error: null,
  };
  let pluginDeployCertificate = null;

  const deployedRes = pluginDeployer({
    pluginSrc,
    pluginDirs,
    installIfMissing: !effectiveReadonly,
    safeDeploy: true,
  });
  if (fs.existsSync(pluginSrc) && pluginDeployer === deploySafeStudioPlugin) {
    const rawSource = fs.readFileSync(pluginSrc, 'utf8');
    const prep = preparePluginSourceForStudio(rawSource);
    pluginDeployCertificate = verifyPluginDeployCertificate({
      rawSource,
      deployedSource: prep.code,
      appliedFixes: prep.appliedFixes,
    });
  }
  pluginDeploy = {
    ...deployedRes,
    ok: Boolean(
      !deployedRes.error &&
      deployedRes.installed &&
      deployedRes.upToDate &&
      (!deployedRes.syntaxIssues || deployedRes.syntaxIssues.length === 0) &&
      (!pluginDeployCertificate || pluginDeployCertificate.ok)
    ),
  };

  // Stage 3: Detect (and optionally write) AI client MCP configs pointing to scripts/mcp-auto-entry.js
  const harness = harnessConfigurer({
    workspaceDir,
    port,
    entryFile,
    write: Boolean(writeHarnesses && !effectiveReadonly),
    targets: harnessTargets,
    homeDir,
    platform,
    readonly: effectiveReadonly,
  });

  // Stages 4-5: Bridge start + certified .rbxlx auto-open + golden-ratio handshake wait
  const acRes = await autoconnectRunner({
    port,
    waitMs: effectiveReadonly ? 0 : waitMs,
    installPlugin: false,
    bootstrap: Boolean(bootstrap && !effectiveReadonly),
    autoStartBridge: true,
    autoOpenPlace: Boolean(autoOpenStudio && !effectiveReadonly),
    dryRun: Boolean(dryRun),
    readonly: Boolean(readonly),
    ...(pluginDeployer === deploySafeStudioPlugin ? {} : { pluginInspector: () => pluginDeploy }),
  });

  // Stage 6: Live get_tree self-check when connected
  let liveTree = null;
  if (acRes.connected && verifyTree) {
    liveTree = await liveTreeVerifier(port, { treePath: 'ReplicatedStorage/Shared', timeoutMs: 6000 });
  }

  const bridgeReachable = Boolean(acRes.bridge && acRes.bridge.reachable);
  const studioOpened = Boolean(acRes.bootstrap && acRes.bootstrap.placeOpened);
  const studioHasEdit = Boolean(acRes.targetStudio && (!acRes.studioLog || !acRes.studioLog.isOnlyStartPage));

  let studioStageStatus = 'WARN';
  if (acRes.connected || studioOpened || studioHasEdit) studioStageStatus = 'PASS';
  else if (!autoOpenStudio) studioStageStatus = 'SKIPPED';

  let verifyStageStatus = 'WARN';
  if (acRes.connected && (!verifyTree || !liveTree || liveTree.ok)) verifyStageStatus = 'PASS';
  else if (acRes.connected && verifyTree && liveTree && !liveTree.ok) verifyStageStatus = 'FAIL';

  const stages = [
    {
      id: 'ENV_CHECK',
      status: envOk ? 'PASS' : 'FAIL',
      detail: `Node.js v${process.versions.node} (${platform})`,
    },
    {
      id: 'PLUGIN_DEPLOY',
      status: pluginDeploy.ok ? 'PASS' : (effectiveReadonly && !pluginDeploy.installed ? 'WARN' : 'FAIL'),
      detail: pluginDeploy.error
        ? pluginDeploy.error
        : (pluginDeploy.updatedNow
            ? `Installed/updated ${pluginDeploy.pluginPaths.join(', ')} (fixes=${(pluginDeploy.appliedSyntaxFixes || []).length})`
            : `Up-to-date ${pluginDeploy.pluginPaths.join(', ')} (fixes=${(pluginDeploy.appliedSyntaxFixes || []).length})`),
    },
    {
      id: 'HARNESS_CONFIG',
      status: harness.ok
        ? (harness.written.length > 0 ? 'PASS' : 'SKIPPED')
        : 'WARN',
      detail: harness.written.length > 0
        ? `Configured ${harness.written.map((w) => w.id).join(', ')}`
        : `Detected ${harness.detectedIds.length} client(s): ${harness.detectedIds.join(', ') || 'none'} (pass --install-mcp to write)`,
    },
    {
      id: 'BRIDGE_START',
      status: bridgeReachable ? 'PASS' : 'FAIL',
      detail: bridgeReachable
        ? (acRes.bootstrap && acRes.bootstrap.bridgeStarted ? `Started on 127.0.0.1:${port}` : `Active on 127.0.0.1:${port}`)
        : (acRes.bridge && acRes.bridge.error ? acRes.bridge.error : `Unreachable on 127.0.0.1:${port}`),
    },
    {
      id: 'STUDIO_OPEN',
      status: studioStageStatus,
      detail: studioOpened
        ? `Opened certified place: ${acRes.bootstrap.placePath}`
        : (acRes.targetStudio ? `Running PID ${acRes.targetStudio.pid}` : `No active Studio (${acRes.state})`),
    },
    {
      id: 'LIVE_VERIFY',
      status: verifyStageStatus,
      detail: acRes.connected
        ? (liveTree ? `Connected (ping ${acRes.bridge.pingMs ?? '?'}ms, get_tree=${liveTree.ok ? 'OK' : liveTree.error})` : `Connected (ping ${acRes.bridge.pingMs ?? '?'}ms)`)
        : `${acRes.state}: ${acRes.remediation}`,
    },
  ];

  const overallReady = Boolean(
    pluginDeploy.ok &&
    acRes.connected &&
    acRes.state === 'CONNECTED_VERIFIED'
  );

  const witness = {
    stages,
    pluginDeploy: {
      ok: pluginDeploy.ok,
      installed: Boolean(pluginDeploy.installed),
      upToDate: Boolean(pluginDeploy.upToDate),
      updatedNow: Boolean(pluginDeploy.updatedNow),
      fixCount: (pluginDeploy.appliedSyntaxFixes || []).length,
    },
    autoconnect: {
      connected: Boolean(acRes.connected),
      state: acRes.state,
      bootstrap: acRes.bootstrap || null,
    },
    overallReady,
    harnessWrittenCount: harness.written.length,
    readonly: effectiveReadonly,
  };
  const { mathCertificate, certificate } = buildOnboardingCertificates(witness);

  return {
    ok: mathCertificate.ok && certificate.ok && envOk,
    overallReady,
    state: acRes.state,
    remediation: acRes.remediation,
    port,
    stages,
    pluginDeploy,
    pluginDeployCertificate,
    harness,
    autoconnect: {
      connected: acRes.connected,
      state: acRes.state,
      targetStudio: acRes.targetStudio,
      pids: acRes.pids,
      bridge: acRes.bridge,
      studioLog: acRes.studioLog
        ? {
            matched: Boolean(acRes.studioLog.matched),
            logPath: acRes.studioLog.logPath || null,
            reason: acRes.studioLog.reason || null,
            hasStandalone: Boolean(acRes.studioLog.hasStandalone),
            hasActiveEditDataModel: Boolean(acRes.studioLog.hasActiveEditDataModel),
            mcpPluginLoaded: Boolean(acRes.studioLog.mcpPluginLoaded),
            httpDenied: Boolean(acRes.studioLog.httpDenied),
            hasPluginError: Boolean(acRes.studioLog.hasPluginError),
            pluginErrors: acRes.studioLog.pluginErrors || [],
            mcpDiagnosticLines: acRes.studioLog.mcpDiagnosticLines || [],
          }
        : null,
      bootstrap: acRes.bootstrap,
      dfaTrace: acRes.dfaTrace,
      waitScheduleMs: acRes.waitScheduleMs,
      mathCertificate: acRes.mathCertificate,
    },
    liveTree,
    mathCertificate,
    certificate,
    witness,
  };
}

function formatFriendlyBeginnerSummary(result, { lang = 'ko' } = {}) {
  const isKo = lang !== 'en';
  const labels = {
    ENV_CHECK: isKo ? '실행 환경 확인' : 'Environment check',
    PLUGIN_DEPLOY: isKo ? 'Studio 플러그인 자동 설치' : 'Studio plugin auto-install',
    HARNESS_CONFIG: isKo ? 'AI 클라이언트 자동 연결 설정' : 'AI client MCP config',
    BRIDGE_START: isKo ? '로컬 브릿지 실행' : 'Local bridge startup',
    STUDIO_OPEN: isKo ? 'Roblox Studio 자동 열기' : 'Roblox Studio auto-open',
    LIVE_VERIFY: isKo ? '실시간 연결 검증' : 'Live connection check',
  };
  const statusIcon = (st) => {
    if (st === 'PASS') return '[OK]';
    if (st === 'SKIPPED') return '[SKIP]';
    if (st === 'WARN') return '[WAIT]';
    return '[FAIL]';
  };
  const lines = [
    isKo ? '=== Roblox Studio MCP 간편 시작 ===' : '=== Roblox Studio MCP Easy Start ===',
    ...result.stages.map((s, idx) => `${idx + 1}/6 ${statusIcon(s.status)} ${labels[s.id] || s.id}: ${s.detail}`),
    '',
  ];
  if (result.overallReady) {
    lines.push(
      isKo
        ? '준비 완료: Roblox Studio 플러그인과 MCP 서버가 자동 연결되었습니다. Studio에서 Play(F5)를 눌러 바로 테스트할 수 있습니다.'
        : 'Ready: Roblox Studio plugin and MCP server are connected automatically. Press Play (F5) in Studio to test.'
    );
  } else {
    lines.push(
      isKo
        ? `다음 안내 (${result.state}): ${result.remediation}`
        : `Next step (${result.state}): ${result.remediation}`
    );
    const diagLines = result.autoconnect && result.autoconnect.studioLog && result.autoconnect.studioLog.mcpDiagnosticLines;
    if (Array.isArray(diagLines) && diagLines.length > 0) {
      lines.push(
        isKo
          ? `플러그인 진단 로그: ${diagLines[0]}`
          : `Plugin diagnostic: ${diagLines[0]}`
      );
    }
  }
  return lines.join('\n');
}

module.exports = {
  verifyPluginDeployCertificate,
  verifyLiveStudioTree,
  configureDetectedHarnesses,
  buildOnboardingCertificates,
  replayOnboardingCertificate,
  runBeginnerOnboarding,
  formatFriendlyBeginnerSummary,
};
