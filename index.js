#!/usr/bin/env node
'use strict';

const path = require('path');
const pkg = require('./package.json');
const { McpServer } = require('./lib/mcp-protocol');
const { StudioBridge, DEFAULT_BRIDGE_PORT } = require('./lib/studio-bridge');
const { registerAllTools } = require('./lib/tools');
const { registerResourcesAndPrompts } = require('./lib/resources-prompts');

function parseCliFlags(argv) {
  const flags = {
    help: false,
    version: false,
    setup: false,
    doctor: false,
    listHarnesses: false,
    readonly: process.env.ROBLOX_READONLY === '1' || process.env.ROBLOX_READONLY === 'true',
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
    else if (arg === '--readonly') flags.readonly = true;
    else if (arg === '--auto-install-plugin') flags.autoInstallPlugin = true;
    else if (arg === '--no-bridge') flags.bridgeDisabled = true;
    else if (arg === '--workspace' && argv[i + 1]) flags.workspace = path.resolve(argv[++i]);
    else if (arg === '--port' && argv[i + 1]) flags.bridgePort = Number(argv[++i]);
  }
  return flags;
}

async function createRuntime({
  workspaceRoot = process.cwd(),
  bridgePort = DEFAULT_BRIDGE_PORT,
  bridgeDisabled = false,
  readonly = false,
} = {}) {
  const bridge = new StudioBridge({
    host: '127.0.0.1',
    port: Number.isFinite(bridgePort) ? bridgePort : DEFAULT_BRIDGE_PORT,
    disabled: bridgeDisabled,
  });
  await bridge.start();

  const server = new McpServer({
    name: readonly ? `${pkg.name || 'roblox-studio-mcp'}-inspector` : (pkg.name || 'roblox-studio-mcp'),
    version: pkg.version || '2.0.0',
    instructions: [
      readonly
        ? '100% Free Roblox Studio MCP Inspector (Read-Only Mode: zero mutating tools exposed).'
        : '100% Free Roblox Studio MCP Server (no API keys, no paid tiers).',
      'Offline Luau tools (luau_generate_script, luau_validate_script, adaptorch_plan_roblox_dag, luau_file_*, roblox_api_reference) work immediately without Studio.',
      'Live Studio tools (studio_*) control Roblox Studio in real time with Ctrl+Z Undo when plugin/RobloxStudioMCP.lua is connected.',
    ].join(' '),
  });

  registerAllTools(server, { bridge, workspaceRoot, readonly });
  registerResourcesAndPrompts(server, { bridge, workspaceRoot });

  return { server, bridge, workspaceRoot, readonly };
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
        '  node index.js [options]                                   Start MCP stdio server + local Roblox Studio bridge',
        '  node index.js --readonly                                  Start Read-Only Inspector Edition (safe browse/audit)',
        '  node index.js --setup [--write detected] [--with-adaptorch]  Auto-install plugin & configure agent harnesses',
        '  node index.js --list-harnesses                            List all 19 supported coding agent harnesses',
        '  node index.js --doctor                                    Verify Node, MCP stdio, bridge, harnesses, and plugin',
        '',
        'Options:',
        '  --workspace <dir>                                         Local workspace folder for .luau files (env: ROBLOX_WORKSPACE)',
        `  --port <num>                                              Local Studio bridge port (default: ${DEFAULT_BRIDGE_PORT}, env: ROBLOX_BRIDGE_PORT)`,
        '  --readonly                                                Expose read-only inspection/validation/planning tools only (env: ROBLOX_READONLY=1)',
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

  const { server, bridge } = await createRuntime({
    workspaceRoot: flags.workspace,
    bridgePort: flags.bridgePort,
    bridgeDisabled: flags.bridgeDisabled,
    readonly: flags.readonly,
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
