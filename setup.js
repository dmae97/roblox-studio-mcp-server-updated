#!/usr/bin/env node
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { execFileSync } = require('child_process');
const { analyzeLuau } = require('./lib/luau-analyzer');
const { createRuntime } = require('./index');
const {
  SERVER_NAME,
  HARNESSES,
  getHarness,
  listHarnesses,
  renderHarnessSnippet,
  installHarnessConfig,
  renderAdaptOrchSnippet,
  installAdaptOrchConfig,
  renderBlenderSnippet,
  installBlenderConfig,
  mergeJsonConfig,
} = require('./lib/harnesses');

const REPO_DIR = __dirname;
const ENTRY_FILE = path.join(REPO_DIR, 'index.js');
const PLUGIN_SRC = path.join(REPO_DIR, 'plugin', 'RobloxStudioMCP.lua');

function detectRobloxPluginDirs() {
  const candidates = [];
  const home = os.homedir();

  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    candidates.push(path.join(localAppData, 'Roblox', 'Plugins'));
  } else if (process.platform === 'darwin') {
    candidates.push(path.join(home, 'Documents', 'Roblox', 'Plugins'));
  } else {
    const wslUsers = '/mnt/c/Users';
    if (fs.existsSync(wslUsers)) {
      try {
        for (const entry of fs.readdirSync(wslUsers, { withFileTypes: true })) {
          if (!entry.isDirectory()) continue;
          if (['Public', 'Default', 'Default User', 'All Users'].includes(entry.name)) continue;
          const p = path.join(wslUsers, entry.name, 'AppData', 'Local', 'Roblox', 'Plugins');
          if (fs.existsSync(path.dirname(p))) {
            candidates.push(p);
          }
        }
      } catch {
        // Ignore permission errors on Windows user profiles
      }
    }
  }

  return candidates;
}

function installStudioPlugin({ customDir = null } = {}) {
  if (!fs.existsSync(PLUGIN_SRC)) {
    return { installed: false, error: `Plugin source missing at ${PLUGIN_SRC}` };
  }

  const targetDirs = customDir ? [path.resolve(customDir)] : detectRobloxPluginDirs();
  if (targetDirs.length === 0) {
    return {
      installed: false,
      reason: 'Could not auto-detect Roblox Studio Plugins folder on this OS.',
      manualPath: PLUGIN_SRC,
    };
  }

  const installedPaths = [];
  for (const dir of targetDirs) {
    fs.mkdirSync(dir, { recursive: true });
    const dest = path.join(dir, 'RobloxStudioMCP.lua');
    fs.copyFileSync(PLUGIN_SRC, dest);
    installedPaths.push(dest);
  }

  return { installed: true, paths: installedPaths };
}

function buildMcpClientConfig({ workspace = process.cwd(), port = 38890 } = {}) {
  const opts = { entryFile: ENTRY_FILE, workspaceDir: workspace, port };
  const claudeCode = renderHarnessSnippet('claude-code', opts);
  const cursorEntry = getHarness('cursor').buildEntry(opts);
  const vscodeEntry = getHarness('vscode').buildEntry(opts);
  return {
    mcpServers: { [SERVER_NAME]: cursorEntry },
    claudeCodeCommand: claudeCode.cliCommand,
    vscodeServers: { servers: { [SERVER_NAME]: vscodeEntry } },
  };
}

function mergeJsonMcpConfig(configPath, rootKey, serverName, serverEntry) {
  return mergeJsonConfig(configPath, rootKey, serverName, serverEntry);
}

async function runDoctor() {
  const checks = [];

  const major = Number(process.versions.node.split('.')[0]);
  checks.push({
    name: 'Node.js >= 18',
    ok: major >= 18,
    detail: `v${process.versions.node}`,
  });

  const pluginSource = fs.existsSync(PLUGIN_SRC) ? fs.readFileSync(PLUGIN_SRC, 'utf8') : '';
  const pluginAnalysis = pluginSource ? analyzeLuau(pluginSource, { scriptType: 'Script' }) : { ok: false, counts: { errors: 1 } };
  checks.push({
    name: 'RobloxStudioMCP.lua plugin syntax',
    ok: Boolean(pluginSource && pluginAnalysis.ok),
    detail: pluginSource ? `errors=${pluginAnalysis.counts.errors}, warnings=${pluginAnalysis.counts.warnings}` : 'missing',
  });

  const runtime = await createRuntime({ workspaceRoot: REPO_DIR, bridgePort: 0 });
  try {
    const initRes = await runtime.server.handleMessage({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'doctor', version: '1.0.0' } },
    });
    const toolsRes = await runtime.server.handleMessage({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list',
      params: {},
    });
    const toolCount = toolsRes?.result?.tools?.length || 0;
    checks.push({
      name: 'MCP protocol & tool registry',
      ok: Boolean(initRes?.result?.serverInfo?.name && toolCount >= 20),
      detail: `${toolCount} free tools registered (protocol ${initRes?.result?.protocolVersion})`,
    });

    const bridgeStatus = runtime.bridge.getStatus();
    const healthOk = await new Promise((resolve) => {
      if (bridgeStatus.bridgeState !== 'listening') return resolve(false);
      http.get(`http://127.0.0.1:${bridgeStatus.port}/health`, (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      }).on('error', () => resolve(false));
    });
    checks.push({
      name: 'Localhost Studio HTTP bridge',
      ok: healthOk,
      detail: `${bridgeStatus.bridgeState} on 127.0.0.1:${bridgeStatus.port}`,
    });
  } finally {
    await runtime.bridge.close();
  }

  const detectedHarnesses = listHarnesses().filter((h) => h.detected).map((h) => h.id);
  checks.push({
    name: 'Agent harness support',
    ok: true,
    detail: `${HARNESSES.length} harnesses supported; detected locally: ${detectedHarnesses.length > 0 ? detectedHarnesses.join(', ') : 'none'}`,
    advisory: true,
  });

  const pluginDirs = detectRobloxPluginDirs();
  const installed = pluginDirs.filter((d) => fs.existsSync(path.join(d, 'RobloxStudioMCP.lua')));
  checks.push({
    name: 'Roblox Studio plugin installed',
    ok: installed.length > 0,
    detail: installed.length > 0
      ? installed.join(', ')
      : `Not installed yet (run "npm run setup" or copy ${PLUGIN_SRC} to Roblox Studio Plugins folder)`,
    advisory: true,
  });

  const { detectInstalledAgents, findBinaryInDirs, defaultExtraBinDirs } = require('./lib/agent-prompt-runner');
  const detectedAgents = detectInstalledAgents().filter((a) => a.mode === 'cli' && a.available).map((a) => a.id);
  checks.push({
    name: 'Agent CLIs for Studio AI Prompt',
    ok: detectedAgents.length > 0,
    detail: detectedAgents.length > 0
      ? `ready: ${detectedAgents.join(', ')} (+ mcp-inbox)`
      : 'none detected on PATH (mcp-inbox still works with active IDE MCP clients)',
    advisory: true,
  });

  const sep = process.platform === 'win32' ? ';' : ':';
  const binDirs = Array.from(new Set([
    ...String(process.env.PATH || '').split(sep).filter(Boolean),
    ...defaultExtraBinDirs(),
  ]));
  const blenderMcpBin = findBinaryInDirs('rust-blender-mcp', binDirs);
  let blenderMcpDetail = 'Not installed yet (recommended for 3D assets: npm install -g @el4cteo/rust-blender-mcp)';
  if (blenderMcpBin) {
    try {
      const ver = execFileSync(blenderMcpBin, ['--version'], { encoding: 'utf8', timeout: 5000 }).trim();
      blenderMcpDetail = `${ver} (${blenderMcpBin})`;
    } catch {
      blenderMcpDetail = `found at ${blenderMcpBin}`;
    }
  }
  checks.push({
    name: 'Rust Blender MCP (3D Asset Companion)',
    ok: Boolean(blenderMcpBin),
    detail: blenderMcpDetail,
    advisory: true,
  });

  const hardPass = checks.filter((c) => !c.advisory).every((c) => c.ok);
  return { ok: hardPass, checks };
}

function parseSetupArgs(argv) {
  const opts = {
    doctor: argv.includes('--doctor'),
    listHarnesses: argv.includes('--list-harnesses'),
    skipPlugin: argv.includes('--no-plugin'),
    bridgeDisabled: argv.includes('--no-bridge'),
    readonly: argv.includes('--readonly'),
    withAdaptOrch: argv.includes('--with-adaptorch'),
    withBlender: argv.includes('--with-blender'),
    adaptorchCommand: null,
    adaptorchArgs: null,
    blenderCommand: null,
    blenderArgs: null,
    workspace: process.cwd(),
    customPluginDir: null,
    port: 38890,
    scope: null,
    harnessPreview: null,
    writeTargets: [],
  };

  if (argv.includes('--write-cursor')) opts.writeTargets.push('cursor');
  if (argv.includes('--write-vscode')) opts.writeTargets.push('vscode');

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--workspace' && argv[i + 1]) opts.workspace = argv[++i];
    else if (arg === '--plugin-dir' && argv[i + 1]) opts.customPluginDir = argv[++i];
    else if (arg === '--port' && argv[i + 1]) {
      const p = Number(argv[++i]);
      if (Number.isFinite(p) && p >= 0) opts.port = Math.floor(p);
    }
    else if (arg === '--scope' && argv[i + 1]) opts.scope = argv[++i];
    else if (arg === '--harness' && argv[i + 1]) opts.harnessPreview = argv[++i];
    else if (arg === '--adaptorch-cmd' && argv[i + 1]) {
      const parts = argv[++i].trim().split(/\s+/).filter(Boolean);
      if (parts.length > 0) {
        opts.adaptorchCommand = parts[0];
        opts.adaptorchArgs = parts.slice(1);
      }
    } else if (arg === '--blender-cmd' && argv[i + 1]) {
      const parts = argv[++i].trim().split(/\s+/).filter(Boolean);
      if (parts.length > 0) {
        opts.blenderCommand = parts[0];
        opts.blenderArgs = parts.slice(1);
      }
    } else if (arg === '--write' && argv[i + 1]) {
      const raw = argv[++i];
      for (const item of raw.split(',').map((s) => s.trim()).filter(Boolean)) {
        opts.writeTargets.push(item);
      }
    }
  }
  return opts;
}

async function runCli(argv = process.argv.slice(2)) {
  const opts = parseSetupArgs(argv);
  const harnessOpts = {
    entryFile: ENTRY_FILE,
    workspaceDir: opts.workspace,
    port: opts.port,
    bridgeDisabled: opts.bridgeDisabled,
    readonly: opts.readonly,
    scope: opts.scope,
    adaptorchCommand: opts.adaptorchCommand,
    adaptorchArgs: opts.adaptorchArgs,
    blenderCommand: opts.blenderCommand,
    blenderArgs: opts.blenderArgs,
  };

  if (opts.doctor) {
    const report = await runDoctor();
    process.stdout.write('=== Roblox Studio MCP Doctor (100% Free) ===\n');
    for (const c of report.checks) {
      let icon = '[FAIL]';
      if (c.ok) icon = '[PASS]';
      else if (c.advisory) icon = '[INFO]';
      process.stdout.write(`${icon} ${c.name}: ${c.detail}\n`);
    }
    return report.ok ? 0 : 1;
  }

  if (opts.listHarnesses) {
    const items = listHarnesses({ workspaceDir: opts.workspace });
    process.stdout.write(`=== Supported Coding Agent Harnesses (${items.length}) ===\n`);
    for (const h of items) {
      const status = h.detected ? '[DETECTED]' : '[  --    ]';
      process.stdout.write(`${status} ${h.id.padEnd(15)} ${h.name.padEnd(24)} (${h.format}) -> ${h.defaultPath}\n`);
    }
    process.stdout.write('\nInstall into detected harnesses: node setup.js --write detected\n');
    process.stdout.write('Install into specific harness:   node setup.js --write codex,claude-code,cursor\n');
    return 0;
  }

  if (opts.harnessPreview) {
    const ids = opts.harnessPreview === 'all'
      ? HARNESSES.map((h) => h.id)
      : opts.harnessPreview === 'detected'
        ? listHarnesses({ workspaceDir: opts.workspace }).filter((h) => h.detected).map((h) => h.id)
        : opts.harnessPreview.split(',').map((s) => s.trim()).filter(Boolean);

    for (const id of ids) {
      const rendered = renderHarnessSnippet(id, harnessOpts);
      process.stdout.write(`--- ${rendered.name} (${rendered.id}, scope=${rendered.scope}) ---\n`);
      process.stdout.write(`Path: ${rendered.targetPath}\n`);
      if (rendered.cliCommand) process.stdout.write(`CLI:  ${rendered.cliCommand}\n`);
      process.stdout.write(`${rendered.snippet}\n`);
      if (opts.withAdaptOrch) {
        const ao = renderAdaptOrchSnippet(id, harnessOpts);
        process.stdout.write(`# Companion AdaptOrch MCP (${ao.targetPath})\n`);
        if (ao.cliCommand) process.stdout.write(`CLI:  ${ao.cliCommand}\n`);
        process.stdout.write(`${ao.snippet}\n`);
      }
      if (opts.withBlender) {
        const bl = renderBlenderSnippet(id, harnessOpts);
        process.stdout.write(`# Companion Rust Blender MCP (${bl.targetPath})\n`);
        if (bl.cliCommand) process.stdout.write(`CLI:  ${bl.cliCommand}\n`);
        process.stdout.write(`${bl.snippet}\n`);
      }
      process.stdout.write('\n');
    }
    return 0;
  }

  process.stdout.write(`=== Roblox Studio MCP Quick Setup (100% Free, ${HARNESSES.length} Agent Harnesses) ===\n\n`);

  if (!opts.skipPlugin) {
    const pluginRes = installStudioPlugin({ customDir: opts.customPluginDir });
    if (pluginRes.installed) {
      process.stdout.write(`[OK] Roblox Studio plugin installed:\n  ${pluginRes.paths.join('\n  ')}\n\n`);
    } else {
      process.stdout.write(`[INFO] Studio plugin auto-install skipped: ${pluginRes.reason || pluginRes.error}\n`);
      process.stdout.write(`       Copy this file into your Roblox Studio Plugins folder manually:\n       ${PLUGIN_SRC}\n\n`);
    }
  }

  if (opts.writeTargets.length > 0) {
    const expanded = new Set();
    const detectedList = listHarnesses({ workspaceDir: opts.workspace });
    for (const target of opts.writeTargets) {
      if (target === 'all') {
        for (const h of HARNESSES) expanded.add(h.id);
      } else if (target === 'detected') {
        for (const h of detectedList) {
          if (h.detected) expanded.add(h.id);
        }
      } else {
        expanded.add(target);
      }
    }

    if (expanded.size === 0) {
      process.stdout.write('[INFO] No matching local agent harnesses detected to write.\n\n');
    } else {
      for (const id of expanded) {
        const res = installHarnessConfig(id, harnessOpts);
        process.stdout.write(`[OK] Configured ${res.name} (${res.id}, ${res.format}): ${res.path}\n`);
        if (opts.withAdaptOrch) {
          const aoRes = installAdaptOrchConfig(id, harnessOpts);
          process.stdout.write(`[OK] Configured AdaptOrch MCP companion (${aoRes.id}, ${aoRes.format}): ${aoRes.path}\n`);
        }
        if (opts.withBlender) {
          const blRes = installBlenderConfig(id, harnessOpts);
          process.stdout.write(`[OK] Configured Rust Blender MCP companion (${blRes.id}, ${blRes.format}): ${blRes.path}\n`);
        }
      }
      process.stdout.write('\n');
    }
  }

  const detected = listHarnesses({ workspaceDir: opts.workspace }).filter((h) => h.detected);
  process.stdout.write(`Detected agent harnesses on this machine (${detected.length}/${HARNESSES.length}): `);
  process.stdout.write((detected.length > 0 ? detected.map((h) => h.id).join(', ') : 'none') + '\n');
  process.stdout.write('  Auto-write all detected:             node setup.js --write detected\n');
  process.stdout.write('  Auto-write + Rust Blender MCP:       npm run setup:blender\n');
  process.stdout.write('  Auto-write + AdaptOrch companion:    node setup.js --write detected --with-adaptorch\n');
  process.stdout.write('  Auto-write ALL companions:           npm run setup:full\n');
  process.stdout.write('  Write specific harness:              node setup.js --write claude-code,codex,gemini,opencode,cursor,vscode\n');
  process.stdout.write('  List all 19 harnesses:               node setup.js --list-harnesses\n');
  process.stdout.write('  Preview any config (+ AdaptOrch):    node setup.js --harness codex --with-adaptorch\n\n');

  const cfg = buildMcpClientConfig({ workspace: opts.workspace, port: opts.port });
  process.stdout.write('Universal MCP JSON (Claude Desktop / Cursor / Windsurf / Gemini / OMK / Pi / Kiro / Cline / Roo / Trae):\n');
  process.stdout.write(JSON.stringify({ mcpServers: cfg.mcpServers }, null, 2) + '\n\n');

  process.stdout.write('Quick CLI registrations:\n');
  for (const id of ['claude-code', 'codex', 'gemini']) {
    const r = renderHarnessSnippet(id, harnessOpts);
    process.stdout.write(`  ${r.name.padEnd(16)}: ${r.cliCommand}\n`);
  }

  return 0;
}

if (require.main === module) {
  runCli().then((code) => {
    process.exit(code);
  }).catch((err) => {
    process.stderr.write(`[roblox-studio-mcp-setup] Error: ${err.message}\n`);
    process.exit(1);
  });
}

module.exports = {
  detectRobloxPluginDirs,
  installStudioPlugin,
  buildMcpClientConfig,
  mergeJsonMcpConfig,
  runDoctor,
  runCli,
  listHarnesses,
  renderHarnessSnippet,
  installHarnessConfig,
  renderAdaptOrchSnippet,
  installAdaptOrchConfig,
  renderBlenderSnippet,
  installBlenderConfig,
};
