'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { analyzeLuau } = require('../lib/luau-analyzer');
const { generateLuauScript, lookupApiReference } = require('../lib/luau-templates');
const { verifyLuauCertificate, verifyCertificateReplay } = require('../lib/formal-verifier');
const { verifyReleaseCertificate, prepareReleasePackage } = require('../lib/release-engine');
const { openCloudPublishPlace, openCloudLuauExecute, openCloudLiveOps } = require('../lib/open-cloud');
const { planRobloxAdaptOrchDag, WORKFLOW_KINDS } = require('../lib/adaptorch-planner');
const { renderStudioGuiHtml } = require('../lib/gui-runtime');
const { createRuntime } = require('../index');

test('D1-D5 fixes enforce 2026 official Roblox client-server, deprecation, ProcessReceipt, async pcall, and DataStore guards', () => {
  const clientViolations = `
local AnalyticsService = game:GetService("AnalyticsService")
local MemoryStoreService = game:GetService("MemoryStoreService")
local HttpService = game:GetService("HttpService")
local BadgeService = game:GetService("BadgeService")
local MarketplaceService = game:GetService("MarketplaceService")
local Chat = game:GetService("Chat")
local KeyframeSequenceProvider = game:GetService("KeyframeSequenceProvider")
AnalyticsService:LogOnboardingFunnelStepEvent(game.Players.LocalPlayer, 1, "Join")
HttpService:RequestAsync({ Url = "https://example.com", Method = "GET" })
BadgeService:AwardBadge(1, 2)
MarketplaceService.ProcessReceipt = function(r) return Enum.ProductPurchaseDecision.PurchaseGranted end
KeyframeSequenceProvider:RegisterKeyframeSequence(Instance.new("KeyframeSequence"))
`;
  const r1 = analyzeLuau(clientViolations, { scriptType: 'LocalScript' });
  const c1 = new Set(r1.issues.map((i) => i.code));
  assert.ok(c1.has('CLIENT_SERVER_BOUNDARY'));
  assert.ok(c1.has('DEPRECATED_LEGACY_CHAT'));
  assert.ok(c1.has('DEPRECATED_KEYFRAME_PROVIDER'));
  assert.equal(r1.valid, false);
  assert.ok(r1.issues.filter((i) => i.code === 'CLIENT_SERVER_BOUNDARY').length >= 5);

  const badReceipt = `
local MarketplaceService = game:GetService("MarketplaceService")
MarketplaceService.ProcessReceipt = function(receiptInfo)
  return Enum.ProductPurchaseDecision.PurchaseGranted
end
MarketplaceService.PromptProductPurchaseFinished:Connect(function(userId, productId, isPurchased)
  if isPurchased then print("grant", userId, productId) end
end)
`;
  const r2 = analyzeLuau(badReceipt, { scriptType: 'Script' });
  const c2 = new Set(r2.issues.map((i) => i.code));
  assert.ok(c2.has('PROCESS_RECEIPT_MISSING_DECISION'));
  assert.ok(c2.has('PROCESS_RECEIPT_NO_IDEMPOTENCY'));
  assert.ok(c2.has('UNSAFE_PURCHASE_FINISHED_GRANT'));
  assert.equal(verifyLuauCertificate(badReceipt, { scriptType: 'Script' }).status, 'REFUTED');

  const badNet = `
local PolicyService = game:GetService("PolicyService")
local MarketplaceService = game:GetService("MarketplaceService")
local TeleportService = game:GetService("TeleportService")
local p = PolicyService:GetPolicyInfoForPlayerAsync(player)
local owns = MarketplaceService:UserOwnsGamePassAsync(1, 2)
TeleportService:TeleportAsync(123, { player })
`;
  const r3 = analyzeLuau(badNet, { scriptType: 'Script' });
  assert.equal(r3.issues.filter((i) => i.code === 'NETWORK_ASYNC_WITHOUT_PCALL').length, 3);
  assert.equal(verifyLuauCertificate(badNet, { scriptType: 'Script' }).status, 'REFUTED');

  const dsSrc = generateLuauScript({ template: 'datastore' }).source;
  assert.match(dsSrc, /sessionLoaded/);
  assert.match(dsSrc, /DataVersion/);
  assert.match(dsSrc, /if not profile or not sessionLoaded\[player\.UserId\] then/);

  const animRef = lookupApiReference('animation').matches[0];
  assert.match(animRef.summary, /AnimationClipProvider:RegisterAnimationClip/);
  for (const topic of ['monetization', 'analytics', 'policy-compliance', 'open-cloud', 'textchat-audio', 'release-publishing']) {
    assert.equal(lookupApiReference(topic).matchedExactly, true, `Missing topic: ${topic}`);
  }
});

test('independent-checker preserves zero require() calls and agrees with primary release auditor across broken and certified projects', () => {
  const indepSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'independent-checker.js'), 'utf8');
  assert.equal(/\brequire\s*\(/.test(indepSrc), false, 'independent-checker.js must stay zero-import');

  const badAudit = verifyReleaseCertificate({
    scripts: [
      {
        name: 'Shop1.server.luau',
        scriptType: 'Script',
        source: `--!strict
local MarketplaceService = game:GetService("MarketplaceService")
local DataStoreService = game:GetService("DataStoreService")
local AnalyticsService = game:GetService("AnalyticsService")
local store = DataStoreService:GetDataStore("S")
local p = game:GetService("Players"):GetPlayers()[1]
pcall(function() return store:GetAsync("k") end)
AnalyticsService:LogOnboardingFunnelStepEvent(p, 1, "Start")
AnalyticsService:LogOnboardingFunnelStepEvent(p, 3, "${'X'.repeat(55)}")
MarketplaceService.ProcessReceipt = function(receiptInfo)
  local _id = receiptInfo.PurchaseId
  if not p then return Enum.ProductPurchaseDecision.NotProcessedYet end
  return Enum.ProductPurchaseDecision.PurchaseGranted
end
`,
      },
      {
        name: 'Shop2.server.luau',
        scriptType: 'Script',
        source: `--!strict
local MarketplaceService = game:GetService("MarketplaceService")
MarketplaceService.ProcessReceipt = function(receiptInfo)
  local _id = receiptInfo.PurchaseId
  if not receiptInfo.PlayerId then return Enum.ProductPurchaseDecision.NotProcessedYet end
  return Enum.ProductPurchaseDecision.PurchaseGranted
end
`,
      },
      {
        name: 'Client.client.luau',
        scriptType: 'LocalScript',
        source: `--!strict
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local missingRemote = ReplicatedStorage:WaitForChild("GhostEvent")
missingRemote:FireServer("hi")
`,
      },
    ],
    lootTables: [
      { name: 'MysteryEgg', entries: [{ item: 'Common', percent: 70 }, { item: 'Rare', percent: 25 }] },
    ],
    worldStats: { partCount: 2400, extentStuds: 800 },
    streamingEnabled: false,
    metadata: { name: 'A', description: 'short' },
    requirePublishReady: true,
    dualKernel: true,
  });

  assert.equal(badAudit.status, 'REFUTED');
  const failed = new Set(badAudit.obligations.filter((o) => o.status === 'FAIL').map((o) => o.id));
  assert.ok(failed.has('RELEASE_SINGLE_PROCESS_RECEIPT'));
  assert.ok(failed.has('RELEASE_REMOTE_CONTRACTS'));
  assert.ok(failed.has('RELEASE_DATASTORE_DURABILITY'));
  assert.ok(failed.has('RELEASE_PAID_RANDOM_POLICY'));
  assert.ok(failed.has('RELEASE_ANALYTICS_FUNNEL'));
  assert.ok(failed.has('RELEASE_PERF_STREAMING_BUDGET'));
  assert.ok(failed.has('RELEASE_METADATA_READY'));
  assert.equal(badAudit.obligations.find((o) => o.id === 'RELEASE_DUAL_KERNEL_PARITY').status, 'PASS');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'roblox-release-pkg-'));
  try {
    const pkg = prepareReleasePackage({
      workspaceRoot: tmp,
      projectName: 'SkyQuest',
      metadata: {
        name: 'SkyQuest Adventure',
        description: 'Certified Roblox production experience ready to ship.',
        genre: 'Adventure',
        maturityQuestionnaireCompleted: true,
      },
      lootTables: [
        { name: 'SkyCrate', entries: [{ item: 'Bronze', percent: 70 }, { item: 'Silver', percent: 25 }, { item: 'Mythic', percent: 5 }] },
      ],
      streamingEnabled: true,
      writeFiles: true,
    });
    assert.equal(pkg.ok, true, JSON.stringify(pkg.releaseAudit.obligations.filter((o) => o.status === 'FAIL')));
    assert.equal(pkg.releaseAudit.status, 'CERTIFIED');
    assert.ok(pkg.written.includes('release-manifest.json'));
    assert.ok(pkg.written.includes('default.project.json'));
    assert.ok(pkg.releaseAudit.lootMath.tables[0].entropyBits > 0);
    assert.equal(pkg.releaseAudit.lootMath.tables[0].expectedPullsToRarest, 20);

    const replayOk = verifyCertificateReplay(pkg.releaseAudit, { workspaceRoot: tmp });
    assert.equal(replayOk.ok, true);
    assert.equal(replayOk.tampered, false);

    const tampered = { ...pkg.releaseAudit, digestSha256: '0'.repeat(64) };
    const replayBad = verifyCertificateReplay(tampered, { workspaceRoot: tmp });
    assert.equal(replayBad.ok, false);
    assert.equal(replayBad.tampered, true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Open Cloud v1/v2 tools validate inputs, gate Published uploads, fail closed without env key, and redact secrets', async () => {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'roblox-oc-test-'));
  const prevKey = process.env.ROBLOX_OPEN_CLOUD_API_KEY;
  try {
    const rbxlPath = path.join(ws, 'game.rbxl');
    fs.writeFileSync(rbxlPath, Buffer.from('<roblox!\x89\xff\x0d\x0a\x1a\x0aPAYLOAD', 'latin1'));
    const badPath = path.join(ws, 'broken.rbxl');
    fs.writeFileSync(badPath, Buffer.from('not-a-roblox-file'));

    const trav = await openCloudPublishPlace({ workspaceRoot: ws, universeId: '100', placeId: '200', filePath: '../etc/passwd' });
    assert.equal(trav.ok, false);

    const badMagic = await openCloudPublishPlace({ workspaceRoot: ws, universeId: '100', placeId: '200', filePath: 'broken.rbxl' });
    assert.equal(badMagic.ok, false);
    assert.match(badMagic.error, /header/i);

    const drySaved = await openCloudPublishPlace({ workspaceRoot: ws, universeId: '12345', placeId: '67890', filePath: 'game.rbxl', versionType: 'Saved', execute: false });
    assert.equal(drySaved.ok, true);
    assert.equal(drySaved.dryRun, true);
    assert.equal(drySaved.requiredScope, 'universe-places:write');
    assert.match(drySaved.curlPreview, /\$ROBLOX_OPEN_CLOUD_API_KEY/);

    const blockedPub = await openCloudPublishPlace({
      workspaceRoot: ws,
      universeId: '12345',
      placeId: '67890',
      filePath: 'game.rbxl',
      versionType: 'Published',
      releaseAudit: { ok: false, status: 'REFUTED', failedCount: 2, digestSha256: 'abc', obligations: [{ id: 'RELEASE_SINGLE_PROCESS_RECEIPT', status: 'FAIL' }] },
    });
    assert.equal(blockedPub.ok, false);
    assert.equal(blockedPub.blockedByReleaseGate, true);

    delete process.env.ROBLOX_OPEN_CLOUD_API_KEY;
    const missingKey = await openCloudPublishPlace({ workspaceRoot: ws, universeId: '12345', placeId: '67890', filePath: 'game.rbxl', versionType: 'Saved', execute: true });
    assert.equal(missingKey.ok, false);
    assert.match(missingKey.error, /ROBLOX_OPEN_CLOUD_API_KEY/);

    const fakeSecret = 'TEST_OC_SECRET_VALUE_98765';
    process.env.ROBLOX_OPEN_CLOUD_API_KEY = fakeSecret;
    const mockPub = await openCloudPublishPlace({
      workspaceRoot: ws,
      universeId: '12345',
      placeId: '67890',
      filePath: 'game.rbxl',
      versionType: 'Saved',
      execute: true,
      requestFn: async (req) => {
        assert.equal(req.headers['x-api-key'], fakeSecret);
        return { statusCode: 200, json: { versionNumber: 42 } };
      },
    });
    assert.equal(mockPub.ok, true);
    assert.equal(mockPub.response.versionNumber, 42);
    assert.equal(JSON.stringify(mockPub).includes(fakeSecret), false);

    const badErrRedact = await openCloudLiveOps({
      action: 'restart_servers',
      universeId: '12345',
      execute: true,
      requestFn: async () => { throw new Error(`boom ${fakeSecret}`); },
    });
    assert.equal(badErrRedact.ok, false);
    assert.equal(badErrRedact.error.includes(fakeSecret), false);
    assert.match(badErrRedact.error, /\[REDACTED\]/);

    const badLuau = await openCloudLuauExecute({ universeId: '12345', placeId: '67890', script: 'while true do end' });
    assert.equal(badLuau.ok, false);
    assert.match(badLuau.error, /pre-flight/i);

    const okLuau = await openCloudLuauExecute({
      universeId: '12345',
      placeId: '67890',
      script: 'return "smoke_ok"\n',
      pollIntervalMs: 20,
      execute: true,
      requestFn: async (req) => {
        if (req.method === 'POST') return { statusCode: 200, json: { path: 'universes/12345/places/67890/versions/1/luau-execution-sessions/s1/tasks/t1', state: 'PROCESSING' } };
        if (req.url.endsWith('/logs')) return { statusCode: 200, json: { logs: ['smoke_ok'] } };
        return { statusCode: 200, json: { path: 'universes/12345/places/67890/versions/1/luau-execution-sessions/s1/tasks/t1', state: 'COMPLETE' } };
      },
    });
    assert.equal(okLuau.ok, true);
    assert.equal(okLuau.task.state, 'COMPLETE');

    const badTopic = await openCloudLiveOps({ action: 'messaging_publish', universeId: '12345', topic: 'T'.repeat(81), message: 'hi' });
    assert.equal(badTopic.ok, false);
    const badMsg = await openCloudLiveOps({ action: 'messaging_publish', universeId: '12345', topic: 'News', message: '한'.repeat(400) });
    assert.equal(badMsg.ok, false);
    assert.match(badMsg.error, /1024 bytes/);
  } finally {
    if (prevKey === undefined) delete process.env.ROBLOX_OPEN_CLOUD_API_KEY;
    else process.env.ROBLOX_OPEN_CLOUD_API_KEY = prevKey;
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test('game_release DAG workflow, --readonly tool gating, and GUI 10-recipe JS syntax check pass', async () => {
  assert.ok(WORKFLOW_KINDS.includes('game_release'));
  const plan = planRobloxAdaptOrchDag({ goal: '게임 출시 수익화 및 Open Cloud 퍼블리시' });
  assert.equal(plan.workflow, 'game_release');
  assert.equal(plan.certificate.status, 'CERTIFIED');

  const html = renderStudioGuiHtml({ port: 38890, workspaceRoot: '/tmp/demo', version: '3.1.0' });
  assert.match(html, /Monetize\+Policy/);
  assert.match(html, /Ship Release/);
  const scriptMatch = /<script>([\s\S]*)<\/script>/.exec(html);
  assert.ok(scriptMatch);
  assert.doesNotThrow(() => new Function(scriptMatch[1]));

  const ro = await createRuntime({ workspaceRoot: os.tmpdir(), bridgeDisabled: true, readonly: true });
  try {
    const listed = await ro.server.handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });
    const names = new Set(listed.result.tools.map((t) => t.name));
    assert.ok(names.has('release_audit_project'));
    assert.equal(names.has('release_prepare_package'), false);
    assert.equal(names.has('opencloud_publish_place'), false);
    assert.equal(names.has('opencloud_luau_execute'), false);
    assert.equal(names.has('opencloud_liveops'), false);
  } finally {
    await ro.bridge.close();
  }
});
