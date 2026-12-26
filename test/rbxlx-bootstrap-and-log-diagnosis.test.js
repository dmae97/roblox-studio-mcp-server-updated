'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { validatePlaceFileBuffer } = require('../lib/open-cloud');
const {
  sha256HexIndep,
  parseRbxlxStrictIndep,
  independentCheckRbxlx,
} = require('../lib/rbxlx-independent-checker');
const {
  compileScriptsToRbxlx,
  verifyRbxlxCertificate,
  replayRbxlxCertificate,
  buildDddBootstrapPlace,
} = require('../lib/rbxlx-bootstrap');
const {
  classifyProcessEntry,
  detectLuauAmbiguousParenSyntax,
  parseStudioLogContent,
  inspectLatestStudioLog,
  runStudioAutoConnect,
  replayAutoConnectCertificate,
  verifyAutoConnectWitnessCertificates,
  registerAutoConnectTool,
} = require('../lib/studio-autoconnect');
const { independentDetectLuauAmbiguousParen } = require('../lib/autoconnect-independent-checker');
const { McpServer } = require('../lib/mcp-protocol');
const { runBenchmarks } = require('../scripts/studio-autoconnect');

const REPO_ROOT = path.join(__dirname, '..');

test('independent checkers stay strictly zero-import (zero require calls)', () => {
  const rbxlxIndep = fs.readFileSync(path.join(REPO_ROOT, 'lib', 'rbxlx-independent-checker.js'), 'utf8');
  const acIndep = fs.readFileSync(path.join(REPO_ROOT, 'lib', 'autoconnect-independent-checker.js'), 'utf8');
  assert.equal(/\brequire\s*\(/.test(rbxlxIndep), false);
  assert.equal(/\brequire\s*\(/.test(acIndep), false);
});

test('pure-JS sha256HexIndep matches node crypto across ASCII, UTF-8, and CDATA strings', () => {
  const samples = [
    '',
    'hello world',
    '--!strict\nlocal s = "]]>"\nreturn s',
    '도파민 서지 테스트 🚀🔥',
    'a'.repeat(1000),
  ];
  for (const s of samples) {
    const expected = crypto.createHash('sha256').update(s, 'utf8').digest('hex');
    assert.equal(sha256HexIndep(s), expected);
  }
});

test('DDD bootstrap .rbxlx builds idempotently, passes Open Cloud buffer validation, and handles CDATA ]]> splitting', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rbxlx-test-'));
  try {
    const srcGame = path.join(REPO_ROOT, 'games', 'ddd-dopamine-surge');
    fs.cpSync(srcGame, tmpDir, { recursive: true });
    // Remove generated files if already present in workspace copy
    for (const f of ['DDD_Dopamine_Surge.rbxlx', 'rbxlx-certificate.json']) {
      const fp = path.join(tmpDir, f);
      if (fs.existsSync(fp)) fs.unlinkSync(fp);
    }

    const first = buildDddBootstrapPlace({ gameDir: tmpDir });
    assert.equal(first.ok, true);
    assert.equal(first.updated, true);
    assert.equal(first.certificate.status, 'CERTIFIED');
    assert.equal(first.certificate.verificationTier, 'T0_DUAL_KERNEL_PROVED');

    const bufVal = validatePlaceFileBuffer(first.rbxlxPath);
    assert.equal(bufVal.ok, true);
    assert.equal(bufVal.ext, '.rbxlx');

    const replay = replayRbxlxCertificate(first.certificate, {
      xmlText: first.xmlText,
      expectedScripts: first.expectedScripts,
      placeBufferValidation: bufVal,
    });
    assert.equal(replay.ok, true);
    assert.equal(replay.tampered, false);

    // Idempotent second run does not rewrite identical file
    const second = buildDddBootstrapPlace({ gameDir: tmpDir });
    assert.equal(second.ok, true);
    assert.equal(second.updated, false);
    assert.equal(second.xmlSha256, first.xmlSha256);

    // Adversarial CDATA splitting payload containing ]]>
    const cdataScripts = [
      { dmPath: 'ReplicatedStorage/Shared/DomainKernel', className: 'ModuleScript', name: 'DomainKernel', source: '--!strict\nlocal x = "foo]]>bar]]>baz"\nreturn x\n' },
      { dmPath: 'ReplicatedStorage/Shared/ArenaLayout', className: 'ModuleScript', name: 'ArenaLayout', source: '--!strict\nreturn {}\n' },
      { dmPath: 'ServerScriptService/Server/DopamineGame', className: 'Script', name: 'DopamineGame', source: '--!strict\nprint("]]>")\n' },
      { dmPath: 'StarterPlayer/StarterPlayerScripts/Client/DopamineJuice', className: 'LocalScript', name: 'DopamineJuice', source: '--!strict\nreturn\n' },
    ];
    const cdataCompiled = compileScriptsToRbxlx({ placeName: 'CDATA Test', scripts: cdataScripts });
    const cdataCert = verifyRbxlxCertificate({
      xmlText: cdataCompiled.xmlText,
      expectedScripts: cdataCompiled.expectedScripts,
    });
    assert.equal(cdataCert.status, 'CERTIFIED');
    assert.equal(cdataCert.verificationTier, 'T0_DUAL_KERNEL_PROVED');
    const parsedIndep = parseRbxlxStrictIndep(cdataCompiled.xmlText);
    assert.equal(parsedIndep.ok, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('all adversarial .rbxlx tampers are REFUTED by dual-kernel verifier', () => {
  const scripts = [
    { dmPath: 'ReplicatedStorage/Shared/DomainKernel', className: 'ModuleScript', name: 'DomainKernel', source: 'return 1' },
    { dmPath: 'ReplicatedStorage/Shared/ArenaLayout', className: 'ModuleScript', name: 'ArenaLayout', source: 'return 2' },
    { dmPath: 'ServerScriptService/Server/DopamineGame', className: 'Script', name: 'DopamineGame', source: 'print(3)' },
    { dmPath: 'StarterPlayer/StarterPlayerScripts/Client/DopamineJuice', className: 'LocalScript', name: 'DopamineJuice', source: 'print(4)' },
  ];
  const good = compileScriptsToRbxlx({ placeName: 'TamperCheck', scripts });
  const goodCert = verifyRbxlxCertificate({ xmlText: good.xmlText, expectedScripts: good.expectedScripts });
  assert.equal(goodCert.status, 'CERTIFIED');

  // 1. HttpEnabled=false
  const t1 = good.xmlText.replace('<bool name="HttpEnabled">true</bool>', '<bool name="HttpEnabled">false</bool>');
  assert.equal(verifyRbxlxCertificate({ xmlText: t1, expectedScripts: good.expectedScripts }).status, 'REFUTED');

  // 2. StreamingEnabled=false
  const t2 = good.xmlText.replace('<bool name="StreamingEnabled">true</bool>', '<bool name="StreamingEnabled">false</bool>');
  assert.equal(verifyRbxlxCertificate({ xmlText: t2, expectedScripts: good.expectedScripts }).status, 'REFUTED');

  // 3. Duplicate referent
  const firstRefMatch = /referent="(RBX[0-9A-F]+)"/.exec(good.xmlText);
  const refs = [...good.xmlText.matchAll(/referent="(RBX[0-9A-F]+)"/g)];
  assert.ok(refs.length >= 2);
  const t3 = good.xmlText.replace(refs[1][1], firstRefMatch[1]);
  assert.equal(verifyRbxlxCertificate({ xmlText: t3, expectedScripts: good.expectedScripts }).status, 'REFUTED');

  // 4. Malformed closing tag
  const t4 = good.xmlText.replace('</roblox>', '</broken>');
  assert.equal(verifyRbxlxCertificate({ xmlText: t4, expectedScripts: good.expectedScripts }).status, 'REFUTED');

  // 5. Altered script source byte
  const t5 = good.xmlText.replace('print(3)', 'print(9)');
  assert.equal(verifyRbxlxCertificate({ xmlText: t5, expectedScripts: good.expectedScripts }).status, 'REFUTED');

  // 6. Spawn inside central Spire (dist < 9.0)
  const closeSpawn = compileScriptsToRbxlx({ placeName: 'CloseSpawn', scripts, spawnPos: { x: 0, y: 0.5, z: 2 } });
  assert.equal(verifyRbxlxCertificate({ xmlText: closeSpawn.xmlText, expectedScripts: closeSpawn.expectedScripts }).status, 'REFUTED');

  // 7. Tampered certificate digest
  const badDigest = { ...goodCert, digestSha256: '0'.repeat(64) };
  assert.equal(replayRbxlxCertificate(badDigest, { xmlText: good.xmlText, expectedScripts: good.expectedScripts }).tampered, true);

  // 8. Independent checker detects raw disabled script
  const t8 = good.xmlText.replace('<bool name="Disabled">false</bool>', '<bool name="Disabled">true</bool>');
  assert.equal(independentCheckRbxlx({ xmlText: t8, expectedScripts: good.expectedScripts }).ok, false);
});

test('parseStudioLogContent and inspectLatestStudioLog accurately classify real Studio 0.751 log patterns', () => {
  const startPageLog = [
    '2026-12-26T05:43:56.100Z,0.1,f27b59c0,6,Info [FLog::RenderSchedulerState] Setting fallback DataModel Standalone',
    '2026-12-26T05:43:58.364Z,2.3,f27b59c0,6 [FLog::StudioTimingLog] StartPageOpenTime  : 2.3542 sec',
    "2026-12-26T05:43:58.629Z,2.6,6df7f000,6,Info [FLog::PluginLoadingEnhanced] cloud_1223999426 plugins requested to load for gst 'Standalone'",
  ].join('\n');
  const p1 = parseStudioLogContent(startPageLog);
  assert.equal(p1.hasStandalone, true);
  assert.equal(p1.hasActiveEditDataModel, false);
  assert.equal(p1.exited, false);

  const editClosedLog = [
    startPageLog,
    '2026-12-26T05:44:05.000Z,9.0,f27b59c0,6,Info [FLog::PlaceManager] PlaceManager::createAndShowIDEDoc with task EditPlace',
    '2026-12-26T05:44:06.100Z,10.1,6f753000,6,Info [FLog::PluginLoadingEnhanced] loadPlugin builtin_StudioCameraUI.rbxm took 12 msec [dm=Edit otaVersion=-3]',
    '2026-12-26T05:44:20.000Z,24.0,6fd77000,6,Info [FLog::PluginLoadingEnhanced] Unloading 102 plugin(s) in datamodel StudioGameStateType_Edit',
  ].join('\n');
  const p2 = parseStudioLogContent(editClosedLog);
  assert.equal(p2.editOpenedCount, 1);
  assert.equal(p2.editClosedCount, 1);
  assert.equal(p2.hasActiveEditDataModel, false);

  const activeEditLog = [
    startPageLog,
    '2026-12-26T05:44:05.000Z,9.0,f27b59c0,6,Info [FLog::PlaceManager] PlaceManager::createAndShowIDEDoc with task EditPlace',
    '2026-12-26T05:44:06.200Z,10.2,6f753000,6,Info [FLog::PluginLoadingEnhanced] loadPlugin user_RobloxStudioMCP.lua took 5 msec [dm=Edit otaVersion=-1]',
  ].join('\n');
  const p3 = parseStudioLogContent(activeEditLog);
  assert.equal(p3.hasActiveEditDataModel, true);
  assert.equal(p3.mcpPluginLoaded, true);
  assert.equal(p3.httpDenied, false);

  const httpDeniedLog = [
    activeEditLog,
    '2026-12-26T05:44:07.000Z,11.0,6f753000,6,Warning [FLog::CreatorOutput] Http requests are not enabled. Enable via game settings.',
  ].join('\n');
  const p4 = parseStudioLogContent(httpDeniedLog);
  assert.equal(p4.httpDenied, true);

  // inspectLatestStudioLog matches active session and rejects exited log
  const tmpLogs = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-logs-'));
  try {
    const startMs = Date.parse('2026-12-26T05:43:56.100Z');
    fs.writeFileSync(path.join(tmpLogs, '0.751.0_20261226T054356Z_Studio_abc12_last.log'), startPageLog);
    const matched = inspectLatestStudioLog({
      logDir: tmpLogs,
      targetStudio: { pid: 55111, startedAtMs: startMs - 1000 },
    });
    assert.equal(matched.matched, true);
    assert.equal(matched.isOnlyStartPage, true);

    fs.writeFileSync(
      path.join(tmpLogs, '0.751.0_20261226T054356Z_Studio_abc12_last.log'),
      startPageLog + "\n2026-12-26T05:45:47.963Z,111.9,f27b59c0,6,Info [FLog::UIThreadNotifier] Destructing UIThreadNotifier for process '55111'"
    );
    const exited = inspectLatestStudioLog({
      logDir: tmpLogs,
      targetStudio: { pid: 55111, startedAtMs: startMs - 1000 },
    });
    assert.equal(exited.matched, false);
    assert.equal(exited.reason, 'latest_log_exited');
  } finally {
    fs.rmSync(tmpLogs, { recursive: true, force: true });
  }
});

test('zero-touch bootstrap handles cold start, StartPage escape, idempotency, and --readonly safety', async () => {
  const baseNow = 1798265000000;
  const freshStudioProc = classifyProcessEntry({
    pid: 60101,
    ppid: 1,
    rssKb: 900000,
    startedAtMs: baseNow - 2000,
    args: '/Applications/RobloxStudio.app/Contents/MacOS/RobloxStudio',
  });

  // 1. Cold start: bridge down -> plugin missing -> Studio closed -> auto-bootstraps to CONNECTED_VERIFIED
  let bridgeUp = false;
  let studioRunning = false;
  let connected = false;
  let placeOpenCalls = 0;
  let bridgeStartCalls = 0;
  let pluginInstalled = false;
  const cold = await runStudioAutoConnect({
    port: 38890,
    waitMs: 5000,
    bootstrap: true,
    processCollector: () => ({
      ok: true,
      platform: 'darwin',
      snapshotTimeMs: baseNow,
      processes: studioRunning ? [freshStudioProc] : [],
    }),
    bridgePidDetector: () => (bridgeUp ? 25045 : null),
    pluginInspector: ({ installIfMissing }) => {
      let updatedNow = false;
      if (installIfMissing && !pluginInstalled) {
        pluginInstalled = true;
        updatedNow = true;
      }
      return { installed: pluginInstalled, upToDate: pluginInstalled, updatedNow, installedMtimeMs: baseNow - 60000 };
    },
    logInspector: () => ({
      matched: studioRunning,
      hasStandalone: true,
      hasActiveEditDataModel: connected,
      isOnlyStartPage: studioRunning && !connected,
      httpDenied: false,
      exited: false,
      rawSample: connected
        ? 'StandaloneDataModel\nPlaceManager::createAndShowIDEDoc with task EditPlace'
        : 'StandaloneDataModel',
    }),
    bridgeStarter: async () => {
      bridgeStartCalls++;
      bridgeUp = true;
      return { ok: true, started: true, pid: 25045 };
    },
    placeBuilder: () => ({
      ok: true,
      rbxlxPath: '/tmp/fake.rbxlx',
      xmlSha256: 'b'.repeat(64),
      updated: true,
      certificate: { status: 'CERTIFIED' },
    }),
    placeOpener: () => {
      placeOpenCalls++;
      studioRunning = true;
      return { ok: true, opened: true };
    },
    bridgeProber: async () => {
      if (placeOpenCalls > 0 && !connected) {
        // Simulate Studio loading Edit place and connecting on next probe
        connected = true;
      }
      return {
        reachable: bridgeUp,
        studioConnected: connected,
        pingOk: connected,
        pingMs: connected ? 9 : null,
        bridgeState: bridgeUp ? 'listening' : 'unreachable',
      };
    },
    sleepFn: async () => {},
    nowFn: () => baseNow,
  });

  assert.equal(cold.state, 'CONNECTED_VERIFIED');
  assert.equal(cold.connected, true);
  assert.equal(bridgeStartCalls, 1);
  assert.equal(placeOpenCalls, 1);
  assert.equal(cold.bootstrap.pluginInstalled, true);
  assert.equal(cold.mathCertificate.status, 'CERTIFIED');
  assert.equal(cold.mathCertificate.verificationTier, 'T0_DUAL_KERNEL_PROVED');
  assert.equal(replayAutoConnectCertificate(cold.certificate, cold.witness).tampered, false);

  // 2. StartPage escape: Studio already running on StartPage -> opens .rbxlx -> CONNECTED_VERIFIED
  let spOpened = 0;
  const escaped = await runStudioAutoConnect({
    port: 38890,
    waitMs: 2000,
    bootstrap: true,
    processCollector: () => ({ ok: true, platform: 'darwin', snapshotTimeMs: baseNow, processes: [freshStudioProc] }),
    bridgePidDetector: () => 25045,
    pluginInspector: () => ({ installed: true, upToDate: true, updatedNow: false, installedMtimeMs: baseNow - 60000 }),
    logInspector: () => ({
      matched: true,
      hasStandalone: true,
      hasActiveEditDataModel: spOpened > 0,
      isOnlyStartPage: spOpened === 0,
      httpDenied: false,
      exited: false,
      rawSample: spOpened > 0
        ? 'StandaloneDataModel\nPlaceManager::createAndShowIDEDoc with task EditPlace'
        : 'StandaloneDataModel',
    }),
    placeBuilder: () => ({ ok: true, rbxlxPath: '/tmp/fake.rbxlx', xmlSha256: 'c'.repeat(64), updated: false, certificate: { status: 'CERTIFIED' } }),
    placeOpener: () => {
      spOpened++;
      return { ok: true, opened: true };
    },
    bridgeProber: async () => ({
      reachable: true,
      studioConnected: spOpened > 0,
      pingOk: spOpened > 0,
      pingMs: spOpened > 0 ? 7 : null,
      bridgeState: 'listening',
    }),
    sleepFn: async () => {},
    nowFn: () => baseNow,
  });
  assert.equal(spOpened, 1);
  assert.equal(escaped.state, 'CONNECTED_VERIFIED');
  assert.equal(escaped.mathCertificate.status, 'CERTIFIED');

  // 3. Idempotent when already CONNECTED_VERIFIED
  let idleStarts = 0;
  let idleOpens = 0;
  const idle = await runStudioAutoConnect({
    port: 38890,
    waitMs: 1000,
    bootstrap: true,
    processCollector: () => ({ ok: true, platform: 'darwin', snapshotTimeMs: baseNow, processes: [freshStudioProc] }),
    bridgePidDetector: () => 25045,
    pluginInspector: () => ({ installed: true, upToDate: true, updatedNow: false, installedMtimeMs: baseNow - 60000 }),
    logInspector: () => ({ matched: true, hasStandalone: true, hasActiveEditDataModel: true, isOnlyStartPage: false, httpDenied: false, exited: false }),
    bridgeStarter: async () => { idleStarts++; return { ok: true, started: true }; },
    placeOpener: () => { idleOpens++; return { ok: true, opened: true }; },
    bridgeProber: async () => ({ reachable: true, studioConnected: true, pingOk: true, pingMs: 4, bridgeState: 'listening' }),
    nowFn: () => baseNow,
  });
  assert.equal(idle.state, 'CONNECTED_VERIFIED');
  assert.equal(idleStarts, 0);
  assert.equal(idleOpens, 0);

  // 4. --readonly disables all bootstrap mutations over MCP tool registration
  const srv = new McpServer({ name: 'ro-test', version: '3.1.0' });
  let roMutated = 0;
  registerAutoConnectTool(srv, {
    bridge: { port: 38890 },
    readonly: true,
    deps: {
      processCollector: () => ({ ok: true, platform: 'darwin', snapshotTimeMs: baseNow, processes: [freshStudioProc] }),
      bridgePidDetector: () => 25045,
      pluginInspector: ({ installIfMissing }) => {
        if (installIfMissing) roMutated++;
        return { installed: true, upToDate: true, updatedNow: false, installedMtimeMs: baseNow - 60000 };
      },
      logInspector: () => ({
        matched: true,
        hasStandalone: true,
        hasActiveEditDataModel: false,
        isOnlyStartPage: true,
        httpDenied: false,
        exited: false,
        rawSample: 'StandaloneDataModel',
      }),
      bridgeStarter: async () => { roMutated++; return { ok: true, started: true }; },
      placeOpener: () => { roMutated++; return { ok: true, opened: true }; },
      bridgeProber: async () => ({ reachable: true, studioConnected: false, pingOk: false, bridgeState: 'listening' }),
      nowFn: () => baseNow,
    },
  });
  const called = await srv.handleMessage({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'studio_autoconnect', arguments: { bootstrap: true, waitMs: 0 } },
  });
  const payload = JSON.parse(called.result.content[0].text);
  assert.equal(payload.state, 'STUDIO_ON_START_PAGE');
  assert.equal(roMutated, 0);
  assert.equal(payload.certificate.status, 'CERTIFIED');

  // Verify readonly mutation witness tamper is REFUTED
  const tampered = JSON.parse(JSON.stringify(payload.witness));
  tampered.bootstrap.placeOpened = true;
  assert.equal(verifyAutoConnectWitnessCertificates(tampered).certificate.status, 'REFUTED');
});

test('benchmarks C1 and C2 prove 100% log-aware causal accuracy and 100% dual-kernel .rbxlx certification', () => {
  const b = runBenchmarks();
  assert.equal(b.c1.N, 200);
  assert.equal(b.c1.logAwareAccuracyPct, 100);
  assert.ok(b.c1.logAwareAccuracyPct > b.c1.pidOnlyAccuracyPct);
  assert.equal(b.c2.N, 100);
  assert.equal(b.c2.certifiedRatePct, 100);
  assert.equal(b.c2.replayExactRatePct, 100);
  assert.equal(b.c2.automatedSetupStepsWithBootstrap, 0);
});

test('PLUGIN_LOAD_ERROR fails fast without wasted polling, respects plugin mtime, and catches Luau ambiguous paren syntax', async () => {
  const buggyLua = [
    'local out = { "a", "b" }',
    'local updated = table.concat(out, "\\n")',
    '(inst :: any).Source = updated',
  ].join('\n');
  const fixedLua = [
    'local out = { "a", "b" }',
    'local updated = table.concat(out, "\\n")',
    'local targetInst: any = inst',
    'targetInst.Source = updated',
  ].join('\n');
  assert.equal(detectLuauAmbiguousParenSyntax(buggyLua).length, 1);
  assert.equal(detectLuauAmbiguousParenSyntax(buggyLua)[0].line, 3);
  assert.equal(independentDetectLuauAmbiguousParen(buggyLua).length, 1);
  assert.equal(detectLuauAmbiguousParenSyntax(fixedLua).length, 0);
  assert.equal(independentDetectLuauAmbiguousParen(fixedLua).length, 0);

  const realErrLog = [
    '2026-12-26T05:54:05.700Z,0.7,f27b59c0,6,Info [FLog::RenderSchedulerState] Setting fallback DataModel Standalone',
    '2026-12-26T05:54:07.437Z,2.4,f27b59c0,6,Info [FLog::PlaceManager] PlaceManager::createAndShowIDEDoc with task EditPlace',
    '2026-12-26T05:54:08.608Z,3.6,7082b000,6,Info [FLog::PluginLoadingEnhanced] loadPlugin user_RobloxStudioMCP.lua took 0.97 msec [dm=Edit otaVersion=-3]',
    "2026-12-26T05:54:08.963Z,3.9,70413000,6,Error [FLog::PluginLoadingEnhanced] Exception: user_RobloxStudioMCP.lua.Script:1634: Ambiguous syntax: this looks like an argument list for a function call, but could also be a start of new statement; use ';' to separate statements",
  ].join('\n');
  const parsed = parseStudioLogContent(realErrLog);
  assert.equal(parsed.hasPluginError, true);
  assert.equal(parsed.httpDenied, false);
  assert.equal(parsed.lastPluginErrorMs, Date.parse('2026-12-26T05:54:08.963Z'));

  const baseNow = Date.parse('2026-12-26T05:54:10.000Z');
  const studioProc = classifyProcessEntry({
    pid: 38540,
    ppid: 1,
    rssKb: 2200000,
    startedAtMs: baseNow - 5000,
    args: '/Applications/RobloxStudio.app/Contents/MacOS/RobloxStudio',
  });

  // Active plugin error -> PLUGIN_LOAD_ERROR, 0 wasted backoff waits
  let sleepCalls = 0;
  const resErr = await runStudioAutoConnect({
    port: 38890,
    waitMs: 10000,
    bootstrap: false,
    processCollector: () => ({ ok: true, platform: 'darwin', snapshotTimeMs: baseNow, processes: [studioProc] }),
    bridgePidDetector: () => 25045,
    pluginInspector: () => ({
      installed: true,
      upToDate: true,
      updatedNow: false,
      installedMtimeMs: Date.parse('2026-12-26T05:37:15.000Z'),
    }),
    logInspector: () => ({ matched: true, isOnlyStartPage: false, ...parsed }),
    bridgeProber: async () => ({ reachable: true, studioConnected: false, pingOk: false, bridgeState: 'listening' }),
    sleepFn: async () => { sleepCalls++; },
    nowFn: () => baseNow,
  });
  assert.equal(resErr.state, 'PLUGIN_LOAD_ERROR');
  assert.equal(sleepCalls, 0);
  assert.equal(resErr.waitScheduleMs.length, 0);
  assert.equal(resErr.mathCertificate.status, 'CERTIFIED');
  assert.equal(resErr.mathCertificate.verificationTier, 'T0_DUAL_KERNEL_PROVED');
  assert.equal(replayAutoConnectCertificate(resErr.certificate, resErr.witness).tampered, false);

  // Older pre-fix error (before updated plugin mtime) must NOT stick in PLUGIN_LOAD_ERROR
  const resAfterFix = await runStudioAutoConnect({
    port: 38890,
    waitMs: 0,
    bootstrap: false,
    processCollector: () => ({ ok: true, platform: 'darwin', snapshotTimeMs: baseNow, processes: [studioProc] }),
    bridgePidDetector: () => 25045,
    pluginInspector: () => ({
      installed: true,
      upToDate: true,
      updatedNow: false,
      installedMtimeMs: Date.parse('2026-12-26T05:55:00.000Z'),
    }),
    logInspector: () => ({ matched: true, isOnlyStartPage: false, ...parsed }),
    bridgeProber: async () => ({ reachable: true, studioConnected: false, pingOk: false, bridgeState: 'listening' }),
    nowFn: () => Date.parse('2026-12-26T05:55:05.000Z'),
  });
  assert.equal(resAfterFix.state, 'STALE_STUDIO_PID_PRE_PLUGIN');
  assert.equal(resAfterFix.mathCertificate.status, 'CERTIFIED');
});
