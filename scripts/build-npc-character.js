#!/usr/bin/env node
'use strict';

const fs = require('fs');
const http = require('http');
const path = require('path');
const {
  NPC_STYLE_NAMES,
  buildNpcBundle,
  verifyNpcCertificate,
  replayNpcCertificate,
  spawnNpcInLiveStudio,
} = require('../lib/npc-character-engine');
const { buildRigBlueprint } = require('../lib/rigging-engine');
const { runStudioAutoConnect } = require('../lib/studio-autoconnect');

const REPO_ROOT = path.join(__dirname, '..');

function parseFlagValue(argv, flag, fallback) {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === flag && argv[i + 1]) return argv[i + 1];
  }
  return fallback;
}

function parseNumFlag(argv, flag, fallback, min, max) {
  const raw = parseFlagValue(argv, flag, null);
  if (raw === null) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) return fallback;
  return n;
}

function checkBridgeHealth(port, timeoutMs = 2500) {
  return new Promise((resolve) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method: 'GET',
        path: '/health',
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          try {
            const json = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            resolve({ reachable: true, ...json });
          } catch {
            resolve({ reachable: false });
          }
        });
      }
    );
    req.on('timeout', () => {
      req.destroy();
      resolve({ reachable: false });
    });
    req.on('error', () => resolve({ reachable: false }));
    req.end();
  });
}

function computeBaselineR15Defects(scale, origin) {
  const r15 = buildRigBlueprint({ preset: 'r15', scale, origin: [origin[0], origin[1] + 3.3 * scale, origin[2]] });
  const spec = r15.rigSpec;
  const byName = new Map(spec.parts.map((p) => [p.name, p]));
  const hrp = byName.get('HumanoidRootPart');
  const expectedHip = hrp.worldCFrame.position[1] - origin[1] - hrp.size[1] * 0.5;
  const hipError = Math.abs(spec.hipHeight - expectedHip);

  const u = byName.get('LeftUpperLeg');
  const l = byName.get('LeftLowerLeg');
  const f = byName.get('LeftFoot');
  const uMin = u.worldCFrame.position[1] - u.size[1] * 0.5;
  const lMax = l.worldCFrame.position[1] + l.size[1] * 0.5;
  const lMin = l.worldCFrame.position[1] - l.size[1] * 0.5;
  const fMax = f.worldCFrame.position[1] + f.size[1] * 0.5;
  const maxLegOverlap = Math.max(0, lMax - uMin, fMax - lMin);
  return { hipError, maxLegOverlap, detailCount: 0 };
}

function runBenchmarks(samples = 100) {
  let seed = 20261226;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };

  let baseHipSum = 0;
  let baseOverlapMax = 0;
  let newHipSum = 0;
  let newOverlapMax = 0;
  let newDetailMin = Infinity;
  let swordCollisionTotal = 0;
  let provedCount = 0;
  let replayCount = 0;
  const t0 = Date.now();

  for (let i = 0; i < samples; i++) {
    const scale = 0.6 + nextRand() * 1.6;
    const style = NPC_STYLE_NAMES[i % NPC_STYLE_NAMES.length];
    const origin = [
      Number(((nextRand() - 0.5) * 40).toFixed(3)),
      Number(((nextRand() - 0.5) * 10).toFixed(3)),
      Number(((nextRand() - 0.5) * 40).toFixed(3)),
    ];

    const base = computeBaselineR15Defects(scale, origin);
    baseHipSum += base.hipError;
    baseOverlapMax = Math.max(baseOverlapMax, base.maxLegOverlap);

    const bundle = buildNpcBundle({ name: `BenchNpc_${i}`, style, scale, origin });
    const cert = verifyNpcCertificate(bundle);
    const replay = replayNpcCertificate(cert, bundle);
    if (cert.status === 'CERTIFIED' && cert.verificationTier === 'T0_DUAL_KERNEL_PROVED') {
      provedCount++;
    }
    if (replay.ok && !replay.tampered) {
      replayCount++;
    }
    const o3 = cert.obligations.find((o) => o.id === 'O3_EXACT_GROUND_HIPHEIGHT_NONOVERLAP');
    const o8 = cert.obligations.find((o) => o.id === 'O8_SWORD_GRIP_AND_CLEARANCE');
    newHipSum += o3.metric.hipErr;
    newOverlapMax = Math.max(newOverlapMax, o3.metric.maxLegOverlap);
    newDetailMin = Math.min(newDetailMin, bundle.npcSpec.accessories.length);
    if (o8 && o8.metric) swordCollisionTotal += o8.metric.collisionCount;
  }

  const elapsedMs = Date.now() - t0;
  return {
    ok: provedCount === samples && replayCount === samples && swordCollisionTotal === 0,
    samples,
    elapsedMs,
    meanMsPerBundle: Number((elapsedMs / samples).toFixed(3)),
    baselineR15: {
      meanHipHeightErrorStuds: Number((baseHipSum / samples).toFixed(6)),
      maxLegOverlapStuds: Number(baseOverlapMax.toFixed(6)),
      visualDetailParts: 0,
      hasStandaloneRbxmx: false,
    },
    stylizedNpcEngine: {
      meanHipHeightErrorStuds: Number((newHipSum / samples).toFixed(9)),
      maxLegOverlapStuds: Number(newOverlapMax.toFixed(9)),
      minVisualDetailParts: newDetailMin,
      swordCollisionCount: swordCollisionTotal,
      provedCount,
      replayCount,
      passRatePct: Number(((provedCount / samples) * 100).toFixed(2)),
    },
  };
}

function writeNpcBundleToDir(outDirRel, bundle, cert) {
  const safeRel = String(outDirRel || 'assets/npcs/nova-guide').replace(/^\/+|\/+$/g, '');
  const absDir = path.resolve(REPO_ROOT, safeRel);
  if (!absDir.startsWith(REPO_ROOT + path.sep)) {
    throw new Error(`Refusing to write outside workspace root: ${outDirRel}`);
  }
  fs.mkdirSync(absDir, { recursive: true });

  const name = bundle.npcSpec.name;
  const files = {
    rbxmx: `${safeRel}/${name}.rbxmx`,
    builder: `${safeRel}/Build${name}.luau`,
    brain: `${safeRel}/NPCBrain.server.luau`,
    certificate: `${safeRel}/npc-certificate.json`,
  };

  fs.writeFileSync(path.join(REPO_ROOT, files.rbxmx), bundle.rbxmxXml, 'utf8');
  fs.writeFileSync(path.join(REPO_ROOT, files.builder), bundle.builderLuau, 'utf8');
  fs.writeFileSync(path.join(REPO_ROOT, files.brain), bundle.brainLuau, 'utf8');

  const portableCert = {
    schema: 'roblox-npc-certificate-bundle/v1',
    files,
    certificate: {
      kind: cert.kind,
      status: cert.status,
      verificationTier: cert.verificationTier,
      digestSha256: cert.digestSha256,
      verificationConfig: cert.verificationConfig,
      obligations: cert.obligations,
      independentCheck: cert.independentCheck,
      artifactDigest: cert.artifactDigest,
    },
  };
  fs.writeFileSync(path.join(REPO_ROOT, files.certificate), JSON.stringify(portableCert, null, 2) + '\n', 'utf8');
  return files;
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--benchmark')) {
    const samples = Math.floor(parseNumFlag(argv, '--samples', 100, 1, 1000));
    const report = runBenchmarks(samples);
    console.log(JSON.stringify(report, null, 2));
    process.exit(report.ok ? 0 : 1);
  }

  const exportRenderPath = parseFlagValue(argv, '--export-render-json', null);
  if (exportRenderPath) {
    const specs = [
      buildNpcBundle({ name: 'NovaGuide', style: 'cyber_guide', scale: 1, origin: [0, 0, 0] }),
      buildNpcBundle({ name: 'LyraGuardian', style: 'arcane_guardian', scale: 1, origin: [0, 0, 0] }),
      buildNpcBundle({ name: 'SolisKnight', style: 'solar_knight', scale: 1, origin: [0, 0, 0] }),
    ];
    for (const b of specs) {
      const c = verifyNpcCertificate(b);
      if (c.status !== 'CERTIFIED') {
        throw new Error(`Render export refused: ${b.npcSpec.name} is ${c.status}`);
      }
    }
    fs.writeFileSync(
      path.resolve(exportRenderPath),
      JSON.stringify({ npcs: specs.map((b) => b.npcSpec) }, null, 2),
      'utf8'
    );
    console.log(JSON.stringify({ ok: true, exported: specs.length, path: exportRenderPath }));
    process.exit(0);
  }

  const name = parseFlagValue(argv, '--name', 'NovaGuide');
  const style = parseFlagValue(argv, '--style', 'cyber_guide');
  const scale = parseNumFlag(argv, '--scale', 1, 0.25, 4);
  const outRel = parseFlagValue(argv, '--out', 'assets/npcs/nova-guide');
  const port = Math.floor(parseNumFlag(argv, '--port', 38890, 1, 65535));
  const syncStudio = argv.includes('--sync-studio');

  const bundle = buildNpcBundle({ name, style, scale, origin: [0, 0, 0] });
  if (!bundle.ok) {
    console.error(JSON.stringify(bundle, null, 2));
    process.exit(1);
  }

  const cert = verifyNpcCertificate(bundle);
  const replay = replayNpcCertificate(cert, bundle);
  if (cert.status !== 'CERTIFIED' || !replay.ok || replay.tampered) {
    console.error(JSON.stringify({
      ok: false,
      error: 'NPC certification or replay failed.',
      status: cert.status,
      verificationTier: cert.verificationTier,
      replay,
      failedObligations: cert.obligations.filter((o) => o.status !== 'PASS'),
    }, null, 2));
    process.exit(1);
  }

  const files = writeNpcBundleToDir(outRel, bundle, cert);
  const result = {
    ok: true,
    name: bundle.npcSpec.name,
    style: bundle.npcSpec.style,
    scale: bundle.npcSpec.scale,
    hipHeight: bundle.npcSpec.hipHeight,
    partCount: bundle.npcSpec.parts.length,
    jointCount: bundle.npcSpec.joints.length,
    accessoryCount: bundle.npcSpec.accessories.length,
    rbxmxBytes: Buffer.byteLength(bundle.rbxmxXml, 'utf8'),
    certificateStatus: cert.status,
    verificationTier: cert.verificationTier,
    digestSha256: cert.digestSha256,
    replayOk: replay.ok,
    files,
  };

  if (syncStudio) {
    let health = await checkBridgeHealth(port);
    let autoConnect = null;
    if (!health.studioConnected) {
      autoConnect = await runStudioAutoConnect({
        port,
        waitMs: 25000,
        installPlugin: true,
        bootstrap: true,
        autoStartBridge: true,
        autoOpenPlace: true,
      });
      result.autoConnect = {
        state: autoConnect.state,
        connected: autoConnect.connected,
        studioPid: autoConnect.studioPid || null,
        bridgePort: autoConnect.bridgePort || port,
      };
      if (!autoConnect.connected) {
        result.ok = false;
        result.error = `Studio auto-connect did not reach CONNECTED state (${autoConnect.state}).`;
        console.log(JSON.stringify(result, null, 2));
        process.exit(2);
      }
      health = await checkBridgeHealth(autoConnect.bridgePort || port);
    }
    const live = await spawnNpcInLiveStudio({
      port: health.port || port,
      npcBundle: bundle,
      parentPath: 'Workspace',
      position: [5.5, 0, 10.5],
      lookAt: [0, 0, 10.5],
      focusCamera: true,
    });
    result.liveStudio = live;
    if (!live.ok) {
      result.ok = false;
      console.log(JSON.stringify(result, null, 2));
      process.exit(3);
    }
  }

  console.log(JSON.stringify(result, null, 2));
}

if (require.main === module) {
  main().catch((err) => {
    console.error(JSON.stringify({ ok: false, error: err.message, code: err.code || null }, null, 2));
    process.exit(1);
  });
}

module.exports = {
  runBenchmarks,
  computeBaselineR15Defects,
  writeNpcBundleToDir,
};
