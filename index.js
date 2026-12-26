#!/usr/bin/env node
'use strict';

const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const pkg = require('./package.json');
const { McpServer } = require('./lib/mcp-protocol');
const { StudioBridge, DEFAULT_BRIDGE_PORT } = require('./lib/studio-bridge');
const { PromptJobManager, detectInstalledAgents } = require('./lib/agent-prompt-runner');
const { registerAllTools } = require('./lib/tools');
const { registerResourcesAndPrompts } = require('./lib/resources-prompts');

function parseCliFlags(argv) {
  const flags = {
    help: false,
    version: false,
    setup: false,
    doctor: false,
    listHarnesses: false,
    servePrompt: false,
    gui: false,
    noOpen: false,
    listAgents: false,
    promptText: null,
    agent: 'auto',
    model: null,
    dryRun: false,
    readonly: process.env.ROBLOX_READONLY === '1' || process.env.ROBLOX_READONLY === 'true',
    noGui: process.env.ROBLOX_NO_GUI === '1' || process.env.ROBLOX_NO_GUI === 'true',
    autoInstallPlugin: false,
    workspace: process.env.ROBLOX_WORKSPACE || process.cwd(),
    bridgePort: process.env.ROBLOX_BRIDGE_PORT !== undefined
      ? Number(process.env.ROBLOX_BRIDGE_PORT)
      : DEFAULT_BRIDGE_PORT,
    bridgeDisabled: process.env.ROBLOX_BRIDGE_DISABLED === '1' || process.env.ROBLOX_BRIDGE_DISABLED === 'true',
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') flags.help = true;
    else if (arg === '--version' || arg === '-v') flags.version = true;
    else if (arg === '--setup' || arg === '--write' || arg === '--harness') flags.setup = true;
    else if (arg === '--list-harnesses') flags.listHarnesses = true;
    else if (arg === '--doctor') flags.doctor = true;
    else if (arg === '--serve-prompt' || arg === '--bridge') flags.servePrompt = true;
    else if (arg === '--gui' || arg === '--open-gui') flags.gui = true;
    else if (arg === '--no-open') flags.noOpen = true;
    else if (arg === '--agents') flags.listAgents = true;
    else if (arg === '--dry-run') flags.dryRun = true;
    else if (arg === '--prompt' && argv[i + 1]) flags.promptText = argv[++i];
    else if (arg === '--agent' && argv[i + 1]) flags.agent = argv[++i];
    else if (arg === '--model' && argv[i + 1]) flags.model = argv[++i];
    else if (arg === '--readonly') flags.readonly = true;
    else if (arg === '--no-gui') flags.noGui = true;
    else if (arg === '--auto-install-plugin') flags.autoInstallPlugin = true;
    else if (arg === '--no-bridge') flags.bridgeDisabled = true;
    else if (arg === '--workspace' && argv[i + 1]) flags.workspace = path.resolve(argv[++i]);
    else if (arg === '--port' && argv[i + 1]) {
      const p = Number(argv[++i]);
      if (Number.isFinite(p) && p >= 0) flags.bridgePort = Math.floor(p);
    }
  }
  return flags;
}

async function createRuntime({
  workspaceRoot = process.cwd(),
  bridgePort = DEFAULT_BRIDGE_PORT,
  bridgeDisabled = false,
  readonly = false,
  enableRelay = true,
  guiEnabled = true,
} = {}) {
  const bridge = new StudioBridge({
    host: '127.0.0.1',
    port: Number.isFinite(bridgePort) ? bridgePort : DEFAULT_BRIDGE_PORT,
    disabled: bridgeDisabled,
    enableRelay,
    workspaceRoot,
    guiEnabled,
  });

  const promptManager = new PromptJobManager({
    workspaceRoot,
    entryFile: __filename,
    getBridgePort: () => bridge.port,
    readonly,
  });
  bridge.setPromptManager(promptManager);
  await bridge.start();

  const server = new McpServer({
    name: readonly ? `${pkg.name || 'roblox-studio-mcp'}-inspector` : (pkg.name || 'roblox-studio-mcp'),
    version: pkg.version || '3.1.0',
    instructions: [
      readonly
        ? '100% Free Roblox Studio MCP Inspector (Read-Only Mode: zero mutating tools exposed).'
        : '100% Free Roblox Studio MCP Server (no API keys, no paid tiers).',
      'Offline Luau, rigging, IK, animation, and certification tools work immediately without Studio.',
      'Live Studio tools (studio_*) and the built-in AI Prompt DockWidget share one localhost bridge across multiple MCP clients via automatic Primary/Relay failover.',
    ].join(' '),
  });

  registerAllTools(server, { bridge, workspaceRoot, readonly, promptManager });
  registerResourcesAndPrompts(server, { bridge, workspaceRoot, promptManager });

  return { server, bridge, promptManager, workspaceRoot, readonly };
}

function openGuiWindow(url) {
  try {
    if (process.platform === 'darwin') {
      const chromePath = '/Applications/Google Chrome.app';
      if (fs.existsSync(chromePath)) {
        const child = spawn('open', ['-na', 'Google Chrome', '--args', `--app=${url}`, '--window-size=1360,860'], {
          shell: false,
          detached: true,
          stdio: 'ignore',
        });
        if (typeof child.unref === 'function') child.unref();
        return 'chrome-app';
      }
      const child = spawn('open', [url], { shell: false, detached: true, stdio: 'ignore' });
      if (typeof child.unref === 'function') child.unref();
      return 'open';
    }
    if (process.platform === 'win32') {
      const child = spawn('cmd', ['/c', 'start', '', url], { shell: false, detached: true, stdio: 'ignore' });
      if (typeof child.unref === 'function') child.unref();
      return 'cmd-start';
    }
    const child = spawn('xdg-open', [url], { shell: false, detached: true, stdio: 'ignore' });
    if (typeof child.unref === 'function') child.unref();
    return 'xdg-open';
  } catch {
    return null;
  }
}

async function main() {
  const flags = parseCliFlags(process.argv.slice(2));

  if (flags.version) {
    process.stdout.write(`${pkg.name} ${pkg.version}\n`);
    return;
  }

  if (flags.help) {
    process.stdout.write(
      [
        `${pkg.name} v${pkg.version} — 100% Free Roblox Studio MCP Server (All Agent Harnesses + AdaptOrch Ready)`,
        '',
        'Usage:',
        '  node index.js [options]                                   Start MCP stdio server + shared Primary/Relay Studio bridge',
        '  node index.js --serve-prompt                              Run persistent bridge daemon for Studio AI Prompt Window',
        '  node index.js --gui [--no-open]                           (Optional) Launch Desktop Prompt & Asset Studio GUI',
        '  node index.js --no-gui                                    Disable the /ui Desktop GUI endpoint completely (headless only)',
        '  node index.js --prompt "<text>" [--agent <id>] [--dry-run]  Dispatch a prompt via installed Agent CLI',
        '  node index.js --agents                                    List installed Agent CLIs (claude, agy, cursor, codex, gemini, opencode, omk, pi)',
        '  node index.js --readonly                                  Start Read-Only Inspector Edition (safe browse/audit)',
        '  node index.js --setup [--write detected] [--with-adaptorch]  Auto-install plugin & configure agent harnesses',
        '  node index.js --list-harnesses                            List all 19 supported coding agent harnesses',
        '  node index.js --doctor                                    Verify Node, MCP stdio, bridge, harnesses, CLIs, and plugin',
        '',
        'Options:',
        '  --workspace <dir>                                         Local workspace folder for .luau files (env: ROBLOX_WORKSPACE)',
        `  --port <num>                                              Local Studio bridge port (default: ${DEFAULT_BRIDGE_PORT}, env: ROBLOX_BRIDGE_PORT)`,
        '  --readonly                                                Expose read-only inspection/validation/planning tools only (env: ROBLOX_READONLY=1)',
        '  --no-gui                                                  Disable the optional /ui web GUI endpoint (env: ROBLOX_NO_GUI=1)',
        '  --auto-install-plugin                                     Auto-install/update plugin/RobloxStudioMCP.lua on server start',
        '  --no-bridge                                               Run offline Luau tools only without opening localhost HTTP port',
        '  --write <id|detected|all>                                 Write MCP config for chosen agent harness(es)',
        '  --with-adaptorch                                          Also configure AdaptOrch MCP companion in chosen harness(es)',
        '  --harness <id|detected|all>                               Preview MCP config snippet for chosen harness(es)',
        '  --scope <project|user>                                    Choose project-level or user-level harness config path',
        '  -v, --version                                             Print version',
        '  -h, --help                                                Show this help',
      ].join('\n') + '\n'
    );
    return;
  }

  if (flags.setup || flags.doctor || flags.listHarnesses) {
    const setup = require('./setup');
    const code = await setup.runCli(process.argv.slice(2));
    process.exitCode = code;
    return;
  }

  if (flags.autoInstallPlugin) {
    try {
      const setup = require('./setup');
      const res = setup.installStudioPlugin();
      if (res.installed) {
        process.stderr.write(`[roblox-studio-mcp] Studio plugin synced to: ${res.paths.join(', ')}\n`);
      }
    } catch (err) {
      process.stderr.write(`[roblox-studio-mcp] Plugin auto-install skipped: ${err.message}\n`);
    }
  }

  if (flags.listAgents) {
    const agents = detectInstalledAgents();
    process.stdout.write(`=== Detected Agent CLIs for Studio AI Prompt (${agents.length}) ===\n`);
    for (const a of agents) {
      const icon = a.available ? '[AVAILABLE]' : '[   --    ]';
      const detail = a.resolvedBinary || (a.mode === 'inbox' ? 'active MCP client queue' : a.binaries.join(' / '));
      process.stdout.write(`${icon} ${a.id.padEnd(11)} ${a.name.padEnd(36)} ${detail}\n`);
    }
    return;
  }

  if (flags.promptText !== null) {
    const bridge = new StudioBridge({
      host: '127.0.0.1',
      port: Number.isFinite(flags.bridgePort) ? flags.bridgePort : DEFAULT_BRIDGE_PORT,
      disabled: flags.bridgeDisabled,
      enableRelay: true,
      workspaceRoot: flags.workspace,
    });
    const promptManager = new PromptJobManager({
      workspaceRoot: flags.workspace,
      entryFile: __filename,
      getBridgePort: () => bridge.port,
      readonly: flags.readonly,
    });
    bridge.setPromptManager(promptManager);
    await bridge.start();
    try {
      const res = flags.dryRun
        ? promptManager.submitPrompt({
            prompt: flags.promptText,
            agent: flags.agent,
            model: flags.model,
            dryRun: true,
          })
        : (bridge.state === 'relay'
            ? await bridge.relayPromptApi('POST', '/prompt', {
                prompt: flags.promptText,
                agent: flags.agent,
                model: flags.model,
              })
            : promptManager.submitPrompt({
                prompt: flags.promptText,
                agent: flags.agent,
                model: flags.model,
              }));

      if (!res || !res.ok) {
        process.stderr.write(`[roblox-studio-mcp] Prompt error: ${(res && res.error) || 'unknown'}\n`);
        process.exitCode = 1;
        return;
      }
      if (flags.dryRun) {
        process.stdout.write(JSON.stringify(res, null, 2) + '\n');
        return;
      }
      if (res.job && res.job.mode === 'inbox') {
        process.stdout.write(JSON.stringify(res, null, 2) + '\n');
        return;
      }
      let finalJob = res.job;
      if (bridge.state === 'relay') {
        const deadline = Date.now() + 180000;
        while (Date.now() < deadline) {
          const polled = await bridge.relayPromptApi('GET', `/prompt/status?id=${encodeURIComponent(res.job.id)}`);
          if (!polled || !polled.ok || !polled.job) break;
          finalJob = polled.job;
          if (['completed', 'failed', 'cancelled'].includes(finalJob.status)) break;
          await new Promise((r) => setTimeout(r, 250));
        }
      } else {
        finalJob = await promptManager.waitForJob(res.job.id, 180000);
      }
      if (finalJob && finalJob.output) process.stdout.write(finalJob.output + '\n');
      process.exitCode = finalJob && finalJob.status === 'completed' ? 0 : 1;
      return;
    } finally {
      await bridge.close();
    }
  }

  if (flags.gui) {
    const { bridge } = await createRuntime({
      workspaceRoot: flags.workspace,
      bridgePort: flags.bridgePort,
      bridgeDisabled: false,
      readonly: flags.readonly,
      enableRelay: true,
      guiEnabled: true,
    });
    const status = bridge.getStatus();
    const url = `http://127.0.0.1:${status.port}/ui`;
    if (status.bridgeState === 'relay') {
      process.stdout.write(`[roblox-studio-mcp] Reusing active bridge on ${url}\n`);
      if (!flags.noOpen) openGuiWindow(url);
      await bridge.close();
      return;
    }
    if (status.bridgeState !== 'listening') {
      process.stderr.write(`[roblox-studio-mcp] GUI daemon failed to bind ${status.port} (state=${status.bridgeState}: ${status.startError || ''})\n`);
      process.exitCode = 1;
      return;
    }
    const launcher = flags.noOpen ? 'disabled' : (openGuiWindow(url) || 'manual');
    process.stdout.write(
      `[roblox-studio-mcp] GUI Runtime v${pkg.version} listening on ${url} | launcher=${launcher} | workspace=${flags.workspace}\n`
    );
    const stopGui = async () => {
      await bridge.close();
      process.exit(0);
    };
    process.once('SIGINT', stopGui);
    process.once('SIGTERM', stopGui);
    return;
  }

  if (flags.servePrompt) {
    const { bridge } = await createRuntime({
      workspaceRoot: flags.workspace,
      bridgePort: flags.bridgePort,
      bridgeDisabled: false,
      readonly: flags.readonly,
      enableRelay: false,
      guiEnabled: !flags.noGui,
    });
    const status = bridge.getStatus();
    if (status.bridgeState !== 'listening') {
      process.stderr.write(`[roblox-studio-mcp] Bridge daemon failed to bind ${status.port} (state=${status.bridgeState}: ${status.startError || ''})\n`);
      process.exitCode = 1;
      return;
    }
    process.stdout.write(
      `[roblox-studio-mcp] Bridge + AI Prompt daemon v${pkg.version} listening on http://127.0.0.1:${status.port} | workspace=${flags.workspace}\n`
    );
    const stopDaemon = async () => {
      await bridge.close();
      process.exit(0);
    };
    process.once('SIGINT', stopDaemon);
    process.once('SIGTERM', stopDaemon);
    return;
  }

  const { server, bridge } = await createRuntime({
    workspaceRoot: flags.workspace,
    bridgePort: flags.bridgePort,
    bridgeDisabled: flags.bridgeDisabled,
    readonly: flags.readonly,
    guiEnabled: !flags.noGui,
  });
  const status = bridge.getStatus();
  process.stderr.write(
    `[roblox-studio-mcp] v${pkg.version} ready (100% free) | workspace=${flags.workspace} | bridge=${status.bridgeState}:${status.port}\n`
  );

  const rl = server.startStdio();

  const shutdown = async () => {
    rl.close();
    await bridge.close();
    process.exit(0);
  };

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  rl.once('close', async () => {
    await bridge.close();
  });
}

if (require.main === module) {
  main().catch((err) => {
    process.stderr.write(`[roblox-studio-mcp] Fatal error: ${err.stack || err.message}\n`);
    process.exit(1);
  });
}

module.exports = {
  createRuntime,
  parseCliFlags,
};
