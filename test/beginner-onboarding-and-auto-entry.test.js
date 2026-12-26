'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { analyzeLuau } = require('../lib/luau-analyzer');
const { mulberry32 } = require('../lib/dopamine-engine');
const {
  independentCheckPluginDeploy,
  independentCheckOnboardingWitness,
} = require('../lib/onboarding-independent-checker');
const {
  detectLuauAmbiguousParenSyntax,
  preparePluginSourceForStudio,
  deploySafeStudioPlugin,
  classifyProcessEntry,
  computeCausalDiagnosis,
} = require('../lib/studio-autoconnect');
const {
  verifyPluginDeployCertificate,
  runBeginnerOnboarding,
  replayOnboardingCertificate,
  formatFriendlyBeginnerSummary,
} = require('../lib/beginner-onboarding');
const { createAutoEntryRuntime } = require('../scripts/mcp-auto-entry');
const { parseEasyStartArgs } = require('../scripts/easy-start');
const { parseStudioLogContent } = require('../lib/studio-autoconnect');

const REPO_ROOT = path.join(__dirname, '..');
const PLUGIN_SRC = path.join(REPO_ROOT, 'plugin', 'RobloxStudioMCP.lua');

test('onboarding-independent-checker stays strictly zero-import (zero require calls)', () => {
  const src = fs.readFileSync(path.join(REPO_ROOT, 'lib', 'onboarding-independent-checker.js'), 'utf8');
  assert.equal(/\brequire\s*\(/.test(src), false);
});

test('preparePluginSourceForStudio disambiguates real RobloxStudioMCP.lua line 1633->1634 cleanly with 1:1 lines and T0 cert', () => {
  const raw = fs.readFileSync(PLUGIN_SRC, 'utf8');
  const upstreamIssues = detectLuauAmbiguousParenSyntax(raw);
  assert.ok(upstreamIssues.length >= 1);
  assert.equal(upstreamIssues[0].line, 1634);
  assert.equal(upstreamIssues[0].prevLine, 1633);

  const prep = preparePluginSourceForStudio(raw);
  assert.equal(prep.ok, true);
  assert.equal(prep.appliedFixes.length, 6);
  assert.equal(prep.appliedFixes[0].line, 1633);
  assert.equal(prep.appliedFixes[0].reason, 'luau_ambiguous_paren_disambiguation');
  assert.equal(prep.appliedFixes.filter((f) => f.reason === 'loopback_hostname_compat').length, 1);
  assert.equal(prep.appliedFixes.filter((f) => f.reason === 'autoconnect_diagnostic_telemetry').length, 4);
  assert.equal(prep.code.includes('return "http://localhost:" .. tostring(getPort())'), true);
  assert.equal(prep.remainingIssues.length, 0);
  assert.equal(prep.independentCheck.ok, true);

  // Line count stays strictly identical (1:1 stack traces)
  assert.equal(raw.split(/\r?\n/).length, prep.code.split(/\r?\n/).length);
  const luauCheck = analyzeLuau(prep.code, { scriptType: 'Script' });
  assert.equal(luauCheck.counts.errors, 0);

  const cert = verifyPluginDeployCertificate({
    rawSource: raw,
    deployedSource: prep.code,
    appliedFixes: prep.appliedFixes,
  });
  assert.equal(cert.status, 'CERTIFIED');
  assert.equal(cert.verificationTier, 'T0_DUAL_KERNEL_PROVED');

  // Idempotent second pass makes zero edits
  const second = preparePluginSourceForStudio(prep.code);
  assert.equal(second.ok, true);
  assert.equal(second.appliedFixes.length, 0);
  assert.equal(second.deployedSha256, prep.deployedSha256);

  // Adversarial semantic edit without matching semicolon disambiguation is REFUTED
  const tampered = prep.code.replace('local PLUGIN_VERSION = "3.1.0"', 'local PLUGIN_VERSION = "9.9.9"');
  assert.equal(independentCheckPluginDeploy({
    rawSource: raw,
    deployedSource: tampered,
    appliedFixes: prep.appliedFixes,
  }).ok, false);
});

test('deploySafeStudioPlugin installs idempotently in isolated temp dir', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-deploy-'));
  try {
    const first = deploySafeStudioPlugin({ pluginSrc: PLUGIN_SRC, pluginDirs: [tmpDir], installIfMissing: true, safeDeploy: true });
    assert.equal(first.installed, true);
    assert.equal(first.upToDate, true);
    assert.equal(first.updatedNow, true);
    assert.equal(first.syntaxIssues.length, 0);
    assert.equal(first.appliedSyntaxFixes.length, 6);

    const installedText = fs.readFileSync(path.join(tmpDir, 'RobloxStudioMCP.lua'), 'utf8');
    assert.equal(detectLuauAmbiguousParenSyntax(installedText).length, 0);

    const second = deploySafeStudioPlugin({ pluginSrc: PLUGIN_SRC, pluginDirs: [tmpDir], installIfMissing: true, safeDeploy: true });
    assert.equal(second.installed, true);
    assert.equal(second.upToDate, true);
    assert.equal(second.updatedNow, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('mcp-auto-entry exposes 60 tools including studio_autoconnect and honors --readonly', async () => {
  const rt = await createAutoEntryRuntime({
    workspaceRoot: REPO_ROOT,
    bridgeDisabled: true,
    noAutoPlugin: true,
    readonly: false,
    logger: () => {},
  });
  try {
    await rt.server.handleMessage({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1.0.0' } },
    });
    const listRes = await rt.server.handleMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
    const tools = listRes.result.tools;
    assert.equal(tools.length, 60);
    const acTool = tools.find((t) => t.name === 'studio_autoconnect');
    assert.ok(acTool);
    assert.equal(acTool.annotations.readOnlyHint, false);
  } finally {
    await rt.bridge.close();
  }

  const roRt = await createAutoEntryRuntime({
    workspaceRoot: REPO_ROOT,
    bridgeDisabled: true,
    noAutoPlugin: true,
    readonly: true,
    logger: () => {},
  });
  try {
    const listRo = await roRt.server.handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });
    const acRo = listRo.result.tools.find((t) => t.name === 'studio_autoconnect');
    assert.ok(acRo);
    assert.equal(acRo.annotations.readOnlyHint, true);
  } finally {
    await roRt.bridge.close();
  }
});

test('runBeginnerOnboarding executes 6 stages, writes auto-entry config in temp homeDir, emits T0 cert, and enforces --readonly', async () => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'onboard-home-'));
  const tmpPlugins = fs.mkdtempSync(path.join(os.tmpdir(), 'onboard-plugins-'));
  try {
    // Seed a mock .cursor dir so harness detection picks it up hermetically
    fs.mkdirSync(path.join(tmpHome, '.cursor'), { recursive: true });
    const baseNow = 1798266000000;
    const studioProc = classifyProcessEntry({
      pid: 71001,
      ppid: 1,
      rssKb: 950000,
      startedAtMs: baseNow - 3000,
      args: '/Applications/RobloxStudio.app/Contents/MacOS/RobloxStudio',
    });

    const autoEntryPath = path.join(REPO_ROOT, 'scripts', 'mcp-auto-entry.js');
    const res = await runBeginnerOnboarding({
      workspaceDir: tmpHome,
      port: 38890,
      pluginSrc: PLUGIN_SRC,
      pluginDirs: [tmpPlugins],
      entryFile: autoEntryPath,
      writeHarnesses: true,
      harnessTargets: ['cursor'],
      homeDir: tmpHome,
      platform: 'darwin',
      verifyTree: true,
      autoconnectRunner: async () => ({
        connected: true,
        state: 'CONNECTED_VERIFIED',
        remediation: 'ok',
        targetStudio: studioProc,
        pids: { studioMainPids: [71001], studioHelperPids: [], bridgePids: [25045], listeningBridgePid: 25045 },
        bridge: { reachable: true, studioConnected: true, pingOk: true, pingMs: 6, bridgeState: 'listening' },
        studioLog: { matched: true, hasStandalone: true, hasActiveEditDataModel: true, isOnlyStartPage: false, mcpPluginLoaded: true, httpDenied: false, hasPluginError: false, pluginErrors: [] },
        bootstrap: { requested: true, bridgeStarted: false, placeOpened: true, placePath: '/tmp/test.rbxlx' },
        dfaTrace: ['INIT', 'SCAN_PIDS', 'CHECK_PLUGIN', 'PROBE_BRIDGE', 'VERIFY_PING', 'CONNECTED_VERIFIED'],
        waitScheduleMs: [250],
        mathCertificate: { status: 'CERTIFIED', verificationTier: 'T0_DUAL_KERNEL_PROVED' },
      }),
      liveTreeVerifier: async () => ({ ok: true, path: 'ReplicatedStorage/Shared', data: { children: ['DomainKernel', 'ArenaLayout'] } }),
    });

    assert.equal(res.ok, true);
    assert.equal(res.overallReady, true);
    assert.equal(res.stages.length, 6);
    assert.equal(res.pluginDeployCertificate.verificationTier, 'T0_DUAL_KERNEL_PROVED');
    assert.equal(res.mathCertificate.verificationTier, 'T0_DUAL_KERNEL_PROVED');
    assert.equal(replayOnboardingCertificate(res.mathCertificate, res.witness).tampered, false);
    assert.equal(replayOnboardingCertificate(res.certificate, res.witness).tampered, false);

    // Cursor MCP config points directly to scripts/mcp-auto-entry.js
    const cursorCfg = JSON.parse(fs.readFileSync(path.join(tmpHome, '.cursor', 'mcp.json'), 'utf8'));
    assert.equal(cursorCfg.mcpServers['roblox-studio'].args[0], autoEntryPath);

    // Friendly Korean summary contains zero em-dashes and 6 step markers
    const koText = formatFriendlyBeginnerSummary(res, { lang: 'ko' });
    assert.equal(koText.includes('—'), false);
    assert.ok(koText.includes('1/6 [OK]'));
    assert.ok(koText.includes('6/6 [OK]'));

    // Tampered ready witness is refuted
    const badWitness = JSON.parse(JSON.stringify(res.witness));
    badWitness.autoconnect.connected = false;
    badWitness.autoconnect.state = 'STUDIO_ON_START_PAGE';
    assert.equal(independentCheckOnboardingWitness(badWitness).ok, false);

    // Readonly mode performs zero mutations
    const roDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onboard-ro-'));
    try {
      const roRes = await runBeginnerOnboarding({
        workspaceDir: tmpHome,
        pluginSrc: PLUGIN_SRC,
        pluginDirs: [roDir],
        writeHarnesses: true,
        harnessTargets: ['cursor'],
        homeDir: tmpHome,
        platform: 'darwin',
        readonly: true,
        autoconnectRunner: async () => ({
          connected: false,
          state: 'PLUGIN_MISSING',
          remediation: 'readonly',
          targetStudio: null,
          pids: { studioMainPids: [], studioHelperPids: [], bridgePids: [], listeningBridgePid: null },
          bridge: { reachable: true, studioConnected: false, pingOk: false },
          bootstrap: { requested: false, bridgeStarted: false, placeOpened: false },
          dfaTrace: [],
          waitScheduleMs: [],
          mathCertificate: { status: 'CERTIFIED' },
        }),
      });
      assert.equal(roRes.overallReady, false);
      assert.equal(roRes.pluginDeploy.updatedNow, false);
      assert.equal(roRes.harness.written.length, 0);
      assert.equal(fs.existsSync(path.join(roDir, 'RobloxStudioMCP.lua')), false);
      assert.equal(roRes.mathCertificate.status, 'CERTIFIED');
    } finally {
      fs.rmSync(roDir, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
    fs.rmSync(tmpPlugins, { recursive: true, force: true });
  }
});

test('benchmark D1: safe-deploy pass cures 100% of ambiguous-paren plugin hazards (N=100)', () => {
  const rng = mulberry32(9901);
  const N = 100;
  let rawClean = 0;
  let deployedClean = 0;
  for (let i = 0; i < N; i++) {
    const hazard = [
      'local McpAutoConnect = true',
      'local HttpService = game:GetService("HttpService")',
      'local function ping() return HttpService:RequestAsync({ Url = "http://127.0.0.1:38890/health" }) end',
      'local function run(out, inst)',
      `  local updated = table.concat(out, "\\n")`,
      `  (inst :: any).Source = updated`,
      rng() > 0.5 ? `  local x = ping()\n  (inst :: any).Name = "p_${i}"` : `  return updated`,
      'end',
    ].join('\n');
    if (detectLuauAmbiguousParenSyntax(hazard).length === 0) rawClean++;
    const prep = preparePluginSourceForStudio(hazard);
    if (prep.ok && prep.remainingIssues.length === 0 && prep.independentCheck.ok) deployedClean++;
  }
  assert.equal(rawClean, 0);
  assert.equal(deployedClean, N);
});

test('Start_Roblox_MCP.command exists and is executable', () => {
  const cmdPath = path.join(REPO_ROOT, 'Start_Roblox_MCP.command');
  const st = fs.statSync(cmdPath);
  assert.ok((st.mode & 0o111) !== 0, 'Start_Roblox_MCP.command must be executable');
});

test('ps 1s etime rounding jitter (117ms) does not trigger false STALE_STUDIO_PID_PRE_PLUGIN', () => {
  const mtimeMs = 1798265133117;
  const jitterDiag = computeCausalDiagnosis({
    bridge: { reachable: true, studioConnected: false, pingOk: false },
    plugin: { installed: true, upToDate: true, installedMtimeMs: mtimeMs },
    studioMainPids: [39883],
    targetStudio: { pid: 39883, startedAtMs: mtimeMs - 117 },
    port: 38890,
    studioLog: { matched: true, hasStandalone: true, hasActiveEditDataModel: true, httpDenied: false, hasPluginError: false, pluginErrors: [] },
  });
  assert.equal(jitterDiag.state, 'HTTP_HANDSHAKE_PENDING');

  const trulyOldDiag = computeCausalDiagnosis({
    bridge: { reachable: true, studioConnected: false, pingOk: false },
    plugin: { installed: true, upToDate: true, installedMtimeMs: mtimeMs },
    studioMainPids: [39883],
    targetStudio: { pid: 39883, startedAtMs: mtimeMs - 10000 },
    port: 38890,
    studioLog: { matched: true, hasStandalone: true, hasActiveEditDataModel: true, httpDenied: false, hasPluginError: false, pluginErrors: [] },
  });
  assert.equal(trulyOldDiag.state, 'STALE_STUDIO_PID_PRE_PLUGIN');
});

test('easy-start auto-registers MCP clients by default and Studio diagnostic log parser avoids false PLUGIN_LOAD_ERROR', () => {
  assert.equal(parseEasyStartArgs([]).installMcp, true);
  assert.equal(parseEasyStartArgs(['--no-install-mcp']).installMcp, false);

  const bootOnly = '2026-12-26T06:10:00.000Z,1.0,f27b59c0,6,Warning [FLog::CreatorWarning] [RobloxStudioMCP] boot McpAutoConnect=nil port=38890';
  const pBoot = parseStudioLogContent(bootOnly);
  assert.equal(pBoot.hasPluginError, false);
  assert.equal(pBoot.httpDenied, false);
  assert.equal(pBoot.mcpDiagnosticLines.length, 1);

  const denied = '2026-12-26T06:10:01.000Z,2.0,f27b59c0,6,Warning [FLog::CreatorWarning] [RobloxStudioMCP] connect failed (http://127.0.0.1:38890): Request to private/reserved IP addresses is not allowed';
  const pDenied = parseStudioLogContent(denied);
  const { independentParseStudioLog } = require('../lib/autoconnect-independent-checker');
  const pDeniedIndep = independentParseStudioLog(denied);
  assert.equal(pDenied.hasPluginError, false);
  assert.equal(pDeniedIndep.hasPluginError, false);
  assert.equal(pDenied.httpDenied, true);
  assert.equal(pDeniedIndep.httpDenied, true);
  assert.equal(pDenied.mcpDiagnosticLines.length, 1);
});
