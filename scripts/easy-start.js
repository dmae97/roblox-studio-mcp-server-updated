#!/usr/bin/env node
'use strict';

const {
  runBeginnerOnboarding,
  formatFriendlyBeginnerSummary,
  replayOnboardingCertificate,
} = require('../lib/beginner-onboarding');

function parseNumFlag(argv, flag, fallback, min, max) {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === flag && argv[i + 1]) {
      const n = Number(argv[i + 1]);
      if (Number.isFinite(n) && n >= min && n <= max) return Math.floor(n);
    }
  }
  return fallback;
}

function parseEasyStartArgs(argv) {
  let lang = 'ko';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--lang' && argv[i + 1]) lang = argv[i + 1] === 'en' ? 'en' : 'ko';
  }
  let harnessTargets = ['detected'];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--targets' && argv[i + 1]) {
      harnessTargets = argv[i + 1].split(',').map((s) => s.trim()).filter(Boolean);
    }
  }
  return {
    port: parseNumFlag(argv, '--port', 38890, 1, 65535),
    waitMs: parseNumFlag(argv, '--wait-ms', 25000, 0, 60000),
    lang,
    json: argv.includes('--json'),
    installMcp: !argv.includes('--no-install-mcp'),
    harnessTargets,
    dryRun: argv.includes('--dry-run'),
    readonly: argv.includes('--readonly'),
    autoOpenStudio: !argv.includes('--no-open-studio'),
    verifyTree: !argv.includes('--no-verify-tree'),
  };
}

async function main() {
  const opts = parseEasyStartArgs(process.argv.slice(2));
  const res = await runBeginnerOnboarding({
    port: opts.port,
    waitMs: opts.waitMs,
    bootstrap: !opts.dryRun && !opts.readonly,
    autoOpenStudio: opts.autoOpenStudio,
    writeHarnesses: opts.installMcp,
    harnessTargets: opts.harnessTargets,
    verifyTree: opts.verifyTree,
    dryRun: opts.dryRun,
    readonly: opts.readonly,
  });
  const mathReplay = replayOnboardingCertificate(res.mathCertificate, res.witness);
  const certReplay = replayOnboardingCertificate(res.certificate, res.witness);
  const integrityOk = res.ok && mathReplay.ok && !mathReplay.tampered && certReplay.ok && !certReplay.tampered;

  if (opts.json) {
    console.log(JSON.stringify({
      ok: integrityOk,
      overallReady: res.overallReady,
      state: res.state,
      remediation: res.remediation,
      stages: res.stages,
      pluginDeploy: res.pluginDeploy,
      pluginDeployCertificate: res.pluginDeployCertificate
        ? {
            status: res.pluginDeployCertificate.status,
            verificationTier: res.pluginDeployCertificate.verificationTier,
            passed: res.pluginDeployCertificate.passedCount,
            failed: res.pluginDeployCertificate.failedCount,
            fixCount: res.pluginDeployCertificate.fixCount,
            digestSha256: res.pluginDeployCertificate.digestSha256,
          }
        : null,
      harness: res.harness,
      autoconnect: res.autoconnect,
      liveTree: res.liveTree,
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
    }, null, 2));
  } else {
    console.log(formatFriendlyBeginnerSummary(res, { lang: opts.lang }));
  }

  if (!integrityOk) process.exit(1);
  if (opts.dryRun || res.overallReady) process.exit(0);
  process.exit(2);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(JSON.stringify({ ok: false, error: err.message }, null, 2));
    process.exit(1);
  });
}

module.exports = { parseEasyStartArgs };
