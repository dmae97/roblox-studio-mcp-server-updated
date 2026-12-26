'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { McpServer } = require('../lib/mcp-protocol');
const {
  independentClassifyProcess,
  independentCheckAutoConnectWitness,
} = require('../lib/autoconnect-independent-checker');
const {
  parseElapsedTimeSec,
  parsePsOutput,
  parseWindowsProcessJson,
  classifyProcessEntry,
  runStudioAutoConnect,
  verifyAutoConnectWitnessCertificates,
  replayAutoConnectCertificate,
  registerAutoConnectTool,
} = require('../lib/studio-autoconnect');
const { runBenchmarks } = require('../scripts/studio-autoconnect');

const REPO_ROOT = path.join(__dirname, '..');

test('autoconnect-independent-checker stays strictly zero-import (zero require calls)', () => {
  const src = fs.readFileSync(path.join(REPO_ROOT, 'lib', 'autoconnect-independent-checker.js'), 'utf8');
  assert.equal(/\brequire\s*\(/.test(src), false);
});

test('real macOS ps output and Windows Win32_Process JSON classify PIDs with 100% precision and recall', () => {
  assert.equal(parseElapsedTimeSec('00:45'), 45);
  assert.equal(parseElapsedTimeSec('20:53'), 1253);
  assert.equal(parseElapsedTimeSec('01:34:32'), 5672);
  assert.equal(parseElapsedTimeSec('11-05:34:52'), 970492);
  assert.equal(parseElapsedTimeSec('bad'), null);

  const now = 1798263500000;
  const macPs = [
    '35333     1       20:53 920096 /Applications/RobloxStudio.app/Contents/MacOS/RobloxStudio',
    '35357     1       20:51   9344 /Applications/RobloxStudio.app/Contents/MacOS/RobloxCrashHandler --database=/tmp',
    '25045  6580    01:34:32  14912 node index.js --gui --no-open',
    '37010  6580       00:01   1200 grep -i RobloxStudio /tmp/out.txt',
    '37011  6580       00:01   1400 zsh -c echo RobloxStudio',
    '37012     1       05:00 410000 /Applications/Roblox Studio.app/Contents/MacOS/RobloxStudio -local',
    '37013     1       04:00  20000 /Applications/RobloxStudio.app/Contents/MacOS/RobloxStudio --type=renderer',
  ].join('\n');

  const parsed = parsePsOutput(macPs, now);
  const mains = parsed.filter((p) => p.role === 'roblox_studio_main').map((p) => p.pid);
  const helpers = parsed.filter((p) => p.role === 'roblox_studio_helper').map((p) => p.pid);
  const bridges = parsed.filter((p) => p.role === 'mcp_bridge').map((p) => p.pid);

  assert.deepEqual(mains, [35333, 37012]);
  assert.deepEqual(helpers, [35357, 37013]);
  assert.deepEqual(bridges, [25045]);

  for (const row of parsed) {
    assert.equal(independentClassifyProcess(row), row.role, `parity mismatch on PID ${row.pid}`);
  }

  const winJson = JSON.stringify([
    {
      ProcessId: 4444,
      ParentProcessId: 1000,
      Name: 'RobloxStudioBeta.exe',
      ExecutablePath: 'C:\\Users\\dev\\AppData\\Local\\Roblox\\Versions\\v1\\RobloxStudioBeta.exe',
      CommandLine: '"C:\\Users\\dev\\AppData\\Local\\Roblox\\Versions\\v1\\RobloxStudioBeta.exe" -startEvent',
      WorkingSetSize: 980 * 1024 * 1024,
      CreationDate: new Date(now - 60000).toISOString(),
    },
    {
      ProcessId: 4445,
      ParentProcessId: 4444,
      Name: 'RobloxCrashHandler.exe',
      ExecutablePath: 'C:\\Users\\dev\\AppData\\Local\\Roblox\\Versions\\v1\\RobloxCrashHandler.exe',
      CommandLine: 'RobloxCrashHandler.exe --monitor',
      WorkingSetSize: 10 * 1024 * 1024,
    },
  ]);
  const winParsed = parseWindowsProcessJson(winJson, now);
  assert.deepEqual(winParsed.filter((p) => p.role === 'roblox_studio_main').map((p) => p.pid), [4444]);
  assert.deepEqual(winParsed.filter((p) => p.role === 'roblox_studio_helper').map((p) => p.pid), [4445]);
  assert.equal(classifyProcessEntry({ pid: 9, args: 'node scripts/studio-autoconnect.js RobloxStudio' }).role, 'unrelated');
});

test('all 6 terminal DFA states emit T0_DUAL_KERNEL_PROVED mathCertificate and replay untampered', async () => {
  const baseNow = 1798264000000;
  const studioOld = [{
    pid: 35333,
    ppid: 1,
    elapsedSec: 1200,
    startedAtMs: baseNow - 1200000,
    rssKb: 920096,
    executable: '/Applications/RobloxStudio.app/Contents/MacOS/RobloxStudio',
    executableName: 'robloxstudio',
    args: '/Applications/RobloxStudio.app/Contents/MacOS/RobloxStudio',
    role: 'roblox_studio_main',
  }, {
    pid: 35357,
    ppid: 1,
    elapsedSec: 1198,
    startedAtMs: baseNow - 1198000,
    rssKb: 9344,
    executable: '/Applications/RobloxStudio.app/Contents/MacOS/RobloxCrashHandler',
    executableName: 'robloxcrashhandler',
    args: '/Applications/RobloxStudio.app/Contents/MacOS/RobloxCrashHandler',
    role: 'roblox_studio_helper',
  }];
  const studioFresh = [{
    ...studioOld[0],
    startedAtMs: baseNow - 5000,
    elapsedSec: 5,
  }];
  const pluginOk = { installed: true, upToDate: true, updatedNow: false, installedMtimeMs: baseNow - 60000, pluginPaths: ['/tmp/p.lua'] };
  const pluginMissing = { installed: false, upToDate: false, updatedNow: false, installedMtimeMs: null, pluginPaths: ['/tmp/p.lua'] };

  const cases = [
    {
      name: 'CONNECTED_VERIFIED',
      procs: studioFresh,
      plugin: pluginOk,
      probe: { reachable: true, studioConnected: true, pingOk: true, pingMs: 12, bridgeState: 'listening' },
      connected: true,
    },
    {
      name: 'STALE_STUDIO_PID_PRE_PLUGIN',
      procs: studioOld,
      plugin: pluginOk,
      probe: { reachable: true, studioConnected: false, pingOk: false, bridgeState: 'listening' },
      connected: false,
    },
    {
      name: 'PLUGIN_MISSING',
      procs: studioFresh,
      plugin: pluginMissing,
      probe: { reachable: true, studioConnected: false, pingOk: false, bridgeState: 'listening' },
      connected: false,
    },
    {
      name: 'BRIDGE_UNREACHABLE',
      procs: studioFresh,
      plugin: pluginOk,
      probe: { reachable: false, studioConnected: false, pingOk: false, bridgeState: 'unreachable' },
      connected: false,
    },
    {
      name: 'STUDIO_NOT_RUNNING',
      procs: [],
      plugin: pluginOk,
      probe: { reachable: true, studioConnected: false, pingOk: false, bridgeState: 'listening' },
      connected: false,
    },
    {
      name: 'HTTP_HANDSHAKE_PENDING',
      procs: studioFresh,
      plugin: pluginOk,
      probe: { reachable: true, studioConnected: false, pingOk: false, bridgeState: 'listening' },
      connected: false,
      waitMs: 1200,
    },
  ];

  for (const c of cases) {
    const res = await runStudioAutoConnect({
      port: 38890,
      waitMs: c.waitMs || 0,
      processCollector: () => ({ ok: true, platform: 'darwin', snapshotTimeMs: baseNow, processes: c.procs }),
      bridgePidDetector: () => 25045,
      pluginInspector: () => c.plugin,
      bridgeProber: async () => c.probe,
      sleepFn: async () => {},
      nowFn: () => baseNow,
    });
    assert.equal(res.state, c.name, `expected ${c.name}, got ${res.state}`);
    assert.equal(res.connected, c.connected);
    assert.equal(res.mathCertificate.status, 'CERTIFIED', JSON.stringify(res.mathCertificate.obligations));
    assert.equal(res.mathCertificate.verificationTier, 'T0_DUAL_KERNEL_PROVED');
    assert.equal(res.certificate.status, 'CERTIFIED');
    assert.equal(replayAutoConnectCertificate(res.mathCertificate, res.witness).tampered, false);
    assert.equal(replayAutoConnectCertificate(res.certificate, res.witness).tampered, false);
    if (c.name === 'HTTP_HANDSHAKE_PENDING') {
      assert.ok(res.waitScheduleMs.length >= 2);
      assert.ok(res.dfaTrace.includes('WAIT_HANDSHAKE'));
    }
  }
});

test('adversarial autoconnect witness tampers are all REFUTED', async () => {
  const baseNow = 1798264000000;
  const good = await runStudioAutoConnect({
    port: 38890,
    waitMs: 0,
    processCollector: () => ({
      ok: true,
      platform: 'darwin',
      snapshotTimeMs: baseNow,
      processes: [
        classifyProcessEntry({ pid: 35333, ppid: 1, rssKb: 920096, startedAtMs: baseNow - 1200000, args: '/Applications/RobloxStudio.app/Contents/MacOS/RobloxStudio' }),
        classifyProcessEntry({ pid: 35357, ppid: 1, rssKb: 9344, startedAtMs: baseNow - 1198000, args: '/Applications/RobloxStudio.app/Contents/MacOS/RobloxCrashHandler' }),
      ],
    }),
    bridgePidDetector: () => 25045,
    pluginInspector: () => ({ installed: true, upToDate: true, installedMtimeMs: baseNow - 60000 }),
    bridgeProber: async () => ({ reachable: true, studioConnected: false, pingOk: false }),
    nowFn: () => baseNow,
  });

  // 1. False CONNECTED_VERIFIED with pingOk=false
  const w1 = JSON.parse(JSON.stringify(good.witness));
  w1.diagnosis.state = 'CONNECTED_VERIFIED';
  w1.diagnosis.connected = true;
  w1.dfaTrace[w1.dfaTrace.length - 1] = 'CONNECTED_VERIFIED';
  assert.equal(verifyAutoConnectWitnessCertificates(w1).mathCertificate.status, 'REFUTED');

  // 2. Misclassify RobloxCrashHandler PID 35357 as main
  const w2 = JSON.parse(JSON.stringify(good.witness));
  w2.snapshot.studioMainPids.push(35357);
  assert.equal(verifyAutoConnectWitnessCertificates(w2).mathCertificate.status, 'REFUTED');

  // 3. Illegal DFA jump INIT -> CONNECTED_VERIFIED
  const w3 = JSON.parse(JSON.stringify(good.witness));
  w3.dfaTrace = ['INIT', 'CONNECTED_VERIFIED'];
  assert.equal(verifyAutoConnectWitnessCertificates(w3).mathCertificate.status, 'REFUTED');

  // 4. Wrong causal state when Studio started before plugin install
  const w4 = JSON.parse(JSON.stringify(good.witness));
  w4.diagnosis.state = 'HTTP_HANDSHAKE_PENDING';
  w4.dfaTrace[w4.dfaTrace.length - 1] = 'HTTP_HANDSHAKE_PENDING';
  assert.equal(independentCheckAutoConnectWitness(w4).ok, false);

  // 5. Tampered SHA-256 certificate digest
  const badDigest = { ...good.certificate, digestSha256: 'a'.repeat(64) };
  assert.equal(replayAutoConnectCertificate(badDigest, good.witness).tampered, true);
});

test('registerAutoConnectTool exposes studio_autoconnect over real McpServer JSON-RPC and honors --readonly', async () => {
  const srv = new McpServer({ name: 'test-ac', version: '3.1.0' });
  const baseNow = 1798264000000;
  registerAutoConnectTool(srv, {
    bridge: { port: 38890 },
    readonly: true,
    deps: {
      processCollector: () => ({
        ok: true,
        platform: 'darwin',
        snapshotTimeMs: baseNow,
        processes: [
          classifyProcessEntry({ pid: 35333, ppid: 1, rssKb: 920096, startedAtMs: baseNow - 1200000, args: '/Applications/RobloxStudio.app/Contents/MacOS/RobloxStudio' }),
        ],
      }),
      bridgePidDetector: () => 25045,
      pluginInspector: ({ installIfMissing }) => ({ installed: true, upToDate: true, updatedNow: Boolean(installIfMissing), installedMtimeMs: baseNow - 60000 }),
      bridgeProber: async () => ({ reachable: true, studioConnected: false, pingOk: false, bridgeState: 'listening' }),
      nowFn: () => baseNow,
    },
  });

  const listed = await srv.handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });
  const tool = listed.result.tools.find((t) => t.name === 'studio_autoconnect');
  assert.ok(tool);
  assert.equal(tool.annotations.readOnlyHint, true);

  const called = await srv.handleMessage({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/call',
    params: { name: 'studio_autoconnect', arguments: { port: 38890, dryRun: true, installPlugin: true } },
  });
  assert.equal(called.result.isError, undefined, called.result.content[0].text);
  const payload = JSON.parse(called.result.content[0].text);
  assert.equal(payload.mathCertificate.verificationTier, 'T0_DUAL_KERNEL_PROVED');
  assert.equal(payload.state, 'STALE_STUDIO_PID_PRE_PLUGIN');
  assert.equal(payload.plugin.updatedNow, false);
});

test('benchmarks A1 and A2 show 100% PID precision/recall and strictly fewer HTTP probes', () => {
  const b = runBenchmarks();
  assert.equal(b.a1.N, 200);
  assert.equal(b.a1.formalClassifier.precisionPct, 100);
  assert.equal(b.a1.formalClassifier.recallPct, 100);
  assert.equal(b.a1.formalClassifier.falsePositiveRatePct, 0);
  assert.ok(b.a1.naiveSubstringGrep.falsePositiveRatePct > 40);
  assert.equal(b.a2.N, 500);
  assert.ok(b.a2.probeReductionPct > 60);
});
