'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const {
  sha256HexNpcIndep,
  parseRbxmxStrictIndep,
  independentCheckNpcBundle,
} = require('../lib/npc-independent-checker');
const {
  NPC_STYLE_NAMES,
  buildNpcBundle,
  verifyNpcCertificate,
  replayNpcCertificate,
} = require('../lib/npc-character-engine');
const { buildRigBlueprint } = require('../lib/rigging-engine');
const { analyzeLuau } = require('../lib/luau-analyzer');
const { detectLuauAmbiguousParenSyntax } = require('../lib/studio-autoconnect');
const { computeBaselineR15Defects, runBenchmarks } = require('../scripts/build-npc-character');

const REPO_ROOT = path.join(__dirname, '..');

test('npc independent checker stays strictly zero-import (zero require occurrences)', () => {
  const src = fs.readFileSync(path.join(REPO_ROOT, 'lib', 'npc-independent-checker.js'), 'utf8');
  assert.equal(/\brequire\s*\(/.test(src), false);
});

test('pure-JS SHA-256 matches node crypto across ASCII, Korean UTF-8, and CDATA strings', () => {
  const samples = [
    '',
    'NovaGuide',
    'NOVA // 아레나 가이드 🚀',
    '--!strict\nlocal s = "]]>"\nreturn s\n',
    'x'.repeat(1200),
  ];
  for (const s of samples) {
    const expected = crypto.createHash('sha256').update(s, 'utf8').digest('hex');
    assert.equal(sha256HexNpcIndep(s), expected);
  }
});

test('baseline R15_DEF reproduces hip-height and leg-overlap defects that NovaGuide eliminates', () => {
  const base = computeBaselineR15Defects(1, [0, 0, 0]);
  assert.ok(Math.abs(base.hipError - 0.3) < 1e-6, `expected baseline 0.30 hip error, got ${base.hipError}`);
  assert.ok(Math.abs(base.maxLegOverlap - 0.6) < 1e-6, `expected baseline 0.60 leg overlap, got ${base.maxLegOverlap}`);
  assert.equal(base.detailCount, 0);

  const rawR15 = buildRigBlueprint({ preset: 'r15', origin: [0, 3.3, 0] });
  assert.equal(rawR15.rigSpec.hipHeight, 2);

  const bundle = buildNpcBundle({ name: 'NovaGuide', style: 'cyber_guide', scale: 1, origin: [0, 0, 0] });
  assert.equal(bundle.ok, true);
  const cert = verifyNpcCertificate(bundle);
  assert.equal(cert.status, 'CERTIFIED');
  assert.equal(cert.verificationTier, 'T0_DUAL_KERNEL_PROVED');

  const m = cert.independentCheck.metrics;
  assert.ok(m.maxOrthoErr < 1e-9);
  assert.ok(m.maxSeamPosErr < 1e-9);
  assert.ok(m.maxSeamRotErr < 1e-9);
  assert.ok(m.maxFkErr < 1e-9);
  assert.ok(m.hipHeightErr < 1e-6);
  assert.ok(m.maxLegOverlap <= 1e-6);
  assert.equal(m.accessoryCount, 42);
  assert.equal(m.swordPartCount, 10);
  assert.ok(m.swordLength >= 4.0);
  assert.ok(m.minSwordClearanceY >= 0.15);
  assert.equal(m.swordSelfCollisionCount, 0);
  assert.equal(m.rbxmxTrailCount, 1);
  assert.equal(m.brainXmlHashMatch, true);
  const o8 = cert.obligations.find((o) => o.id === 'O8_SWORD_GRIP_AND_CLEARANCE');
  assert.equal(o8.status, 'PASS');
});

test('all 3 NPC styles and multiple scales certify T0_DUAL_KERNEL_PROVED with clean replay and Luau checks', () => {
  const scales = [0.75, 1.0, 1.5];
  for (const style of NPC_STYLE_NAMES) {
    for (const scale of scales) {
      const bundle = buildNpcBundle({ name: `Npc_${style}`, style, scale, origin: [2, 0.5, -3] });
      assert.equal(bundle.ok, true);

      const brainCheck = analyzeLuau(bundle.brainLuau, { scriptType: 'Script' });
      const builderCheck = analyzeLuau(bundle.builderLuau, { scriptType: 'ModuleScript' });
      assert.equal(brainCheck.valid, true, JSON.stringify(brainCheck.issues));
      assert.equal(brainCheck.counts.warnings, 0, JSON.stringify(brainCheck.issues));
      assert.equal(builderCheck.valid, true, JSON.stringify(builderCheck.issues));
      assert.equal(builderCheck.counts.warnings, 0, JSON.stringify(builderCheck.issues));
      assert.equal(detectLuauAmbiguousParenSyntax(bundle.brainLuau).length, 0);
      assert.equal(detectLuauAmbiguousParenSyntax(bundle.builderLuau).length, 0);

      const cert = verifyNpcCertificate(bundle);
      assert.equal(cert.status, 'CERTIFIED', `${style}@${scale}: ${JSON.stringify(cert.obligations.filter((o) => o.status !== 'PASS'))}`);
      assert.equal(cert.verificationTier, 'T0_DUAL_KERNEL_PROVED');

      const replay = replayNpcCertificate(cert, bundle);
      assert.equal(replay.ok, true);
      assert.equal(replay.tampered, false);
    }
  }
});

test('all adversarial NPC and .rbxmx tampers are REFUTED by dual-kernel verifier and replay', () => {
  const base = buildNpcBundle({ name: 'NovaGuide', style: 'cyber_guide', scale: 1, origin: [0, 0, 0] });
  const baseCert = verifyNpcCertificate(base);
  assert.equal(baseCert.status, 'CERTIFIED');

  const cloneBundle = () => ({
    ...base,
    npcSpec: JSON.parse(JSON.stringify(base.npcSpec)),
  });

  // 1. Mutated HipHeight
  const tHip = cloneBundle();
  tHip.npcSpec.hipHeight = 2.2;
  assert.equal(verifyNpcCertificate(tHip).status, 'REFUTED');
  assert.equal(replayNpcCertificate(baseCert, tHip).tampered, true);

  // 2. Mutated Motor6D C0 translation
  const tSeam = cloneBundle();
  tSeam.npcSpec.joints[0].c0.cframe12[0] += 0.05;
  assert.equal(verifyNpcCertificate(tSeam).status, 'REFUTED');
  assert.equal(independentCheckNpcBundle(tSeam).ok, false);

  // 3. Accessory physics unsafe (massless=false or canCollide=true)
  const tMass = cloneBundle();
  tMass.npcSpec.accessories[0].massless = false;
  assert.equal(verifyNpcCertificate(tMass).status, 'REFUTED');

  const tCol = cloneBundle();
  tCol.npcSpec.accessories[1].canCollide = true;
  assert.equal(verifyNpcCertificate(tCol).status, 'REFUTED');

  // 4. Boot sole protruding below groundY
  const tBoot = cloneBundle();
  const boot = tBoot.npcSpec.accessories.find((a) => a.name === 'BootSoleLeft');
  boot.worldCFrame.position[1] -= 0.25;
  boot.worldCFrame.cframe12[1] -= 0.25;
  assert.equal(verifyNpcCertificate(tBoot).status, 'REFUTED');

  // 5. Dangling Ref in .rbxmx
  const tRef = cloneBundle();
  tRef.rbxmxXml = tRef.rbxmxXml.replace(/<Ref name="Part0">RBX[0-9A-F]+<\/Ref>/, '<Ref name="Part0">RBXDEADBEEF00000000</Ref>');
  assert.equal(parseRbxmxStrictIndep(tRef.rbxmxXml).ok, false);
  assert.equal(verifyNpcCertificate(tRef).status, 'REFUTED');

  // 6. Tampered NPCBrain Source inside .rbxmx CDATA
  const tXmlSrc = cloneBundle();
  tXmlSrc.rbxmxXml = tXmlSrc.rbxmxXml.replace('local state: NpcState = "Idle"', 'local state: NpcState = "Patrol"');
  assert.equal(verifyNpcCertificate(tXmlSrc).status, 'REFUTED');

  // 7. Deprecated wait(1) injected into NPCBrain
  const tWait = cloneBundle();
  tWait.brainLuau = tWait.brainLuau + '\nwait(1)\n';
  assert.equal(verifyNpcCertificate(tWait).status, 'REFUTED');

  // 8. Ambiguous paren syntax injected into NPCBrain
  const tAmbig = cloneBundle();
  tAmbig.brainLuau = tAmbig.brainLuau + '\nlocal a = tostring(1)\n(a :: any)\n';
  assert.equal(verifyNpcCertificate(tAmbig).status, 'REFUTED');

  // 9. Non-Luau JS math API (math.hypot) injected into NPCBrain
  const tHypot = cloneBundle();
  tHypot.brainLuau = tHypot.brainLuau + '\nlocal _h = math.hypot(1, 2)\n';
  assert.equal(verifyNpcCertificate(tHypot).status, 'REFUTED');
  assert.equal(independentCheckNpcBundle(tHypot).ok, false);

  // 10. Sword blade moved inside UpperTorso (OBB SAT collision)
  const tSwordHit = cloneBundle();
  const torso = tSwordHit.npcSpec.parts.find((p) => p.name === 'UpperTorso');
  const blade = tSwordHit.npcSpec.accessories.find((a) => a.name === 'SwordBladeCore');
  blade.worldCFrame.position = torso.worldCFrame.position.slice();
  blade.worldCFrame.cframe12[0] = torso.worldCFrame.cframe12[0];
  blade.worldCFrame.cframe12[1] = torso.worldCFrame.cframe12[1];
  blade.worldCFrame.cframe12[2] = torso.worldCFrame.cframe12[2];
  assert.equal(verifyNpcCertificate(tSwordHit).status, 'REFUTED');
  assert.equal(independentCheckNpcBundle(tSwordHit).ok, false);

  // 11. Sword dropped below floor
  const tSwordFloor = cloneBundle();
  const tip = tSwordFloor.npcSpec.accessories.find((a) => a.name === 'SwordBladeTip');
  tip.worldCFrame.position[1] = -0.2;
  tip.worldCFrame.cframe12[1] = -0.2;
  assert.equal(verifyNpcCertificate(tSwordFloor).status, 'REFUTED');
  assert.equal(independentCheckNpcBundle(tSwordFloor).ok, false);

  // 12. BladeSlashTrail removed from .rbxmx
  const tNoTrail = cloneBundle();
  tNoTrail.rbxmxXml = tNoTrail.rbxmxXml.replace(/<Item class="Trail"[\s\S]*?<\/Item>/, '');
  assert.equal(verifyNpcCertificate(tNoTrail).status, 'REFUTED');
  assert.equal(independentCheckNpcBundle(tNoTrail).ok, false);
});

test('N=100 NPC benchmark achieves 100% dual-kernel certification and replay parity', () => {
  const report = runBenchmarks(100);
  assert.equal(report.ok, true);
  assert.equal(report.stylizedNpcEngine.provedCount, 100);
  assert.equal(report.stylizedNpcEngine.replayCount, 100);
  assert.equal(report.stylizedNpcEngine.meanHipHeightErrorStuds, 0);
  assert.ok(report.stylizedNpcEngine.maxLegOverlapStuds < 1e-8);
  assert.equal(report.stylizedNpcEngine.minVisualDetailParts, 42);
  assert.equal(report.stylizedNpcEngine.swordCollisionCount, 0);
});

test('disk bundle assets/npcs/nova-guide replays cleanly when built', () => {
  const dir = path.join(REPO_ROOT, 'assets', 'npcs', 'nova-guide');
  const certPath = path.join(dir, 'npc-certificate.json');
  if (!fs.existsSync(certPath)) return;
  const saved = JSON.parse(fs.readFileSync(certPath, 'utf8'));
  const rebuilt = buildNpcBundle({ name: 'NovaGuide', style: 'cyber_guide', scale: 1, origin: [0, 0, 0] });
  const rbxmxDisk = fs.readFileSync(path.join(dir, 'NovaGuide.rbxmx'), 'utf8');
  const builderDisk = fs.readFileSync(path.join(dir, 'BuildNovaGuide.luau'), 'utf8');
  const brainDisk = fs.readFileSync(path.join(dir, 'NPCBrain.server.luau'), 'utf8');

  const diskBundle = {
    npcSpec: rebuilt.npcSpec,
    rbxmxXml: rbxmxDisk,
    builderLuau: builderDisk,
    brainLuau: brainDisk,
  };
  const replay = replayNpcCertificate(saved.certificate, diskBundle);
  assert.equal(replay.ok, true);
  assert.equal(replay.tampered, false);
});
