#!/usr/bin/env node
'use strict';

const path = require('path');
const { createRuntime, parseCliFlags } = require('../index');
const {
  inspectPluginStatus,
  runStudioAutoConnect,
  registerAutoConnectTool,
} = require('../lib/studio-autoconnect');

function parseAutoEntryFlags(argv) {
  const base = parseCliFlags(argv);
  return {
    ...base,
    noAutoPlugin: argv.includes('--no-auto-plugin') || process.env.ROBLOX_NO_AUTO_PLUGIN === '1',
    autoOpenStudio:
      argv.includes('--auto-open-studio') ||
      process.env.ROBLOX_AUTO_OPEN_STUDIO === '1' ||
      process.env.ROBLOX_AUTO_OPEN_STUDIO === 'true',
  };
}

function syncPluginOnBoot({ readonly = false, noAutoPlugin = false, logger = (m) => process.stderr.write(m + '\n') } = {}) {
  if (readonly || noAutoPlugin) {
    return { skipped: true, reason: readonly ? 'readonly' : 'no_auto_plugin' };
  }
  try {
    const res = inspectPluginStatus({ installIfMissing: true, safeDeploy: true });
    if (res.error) {
      logger(`[roblox-studio-mcp] Auto plugin sync skipped: ${res.error}`);
      return { skipped: true, error: res.error };
    }
    const fixNote = Array.isArray(res.appliedSyntaxFixes) && res.appliedSyntaxFixes.length > 0
      ? ` (syntax disambiguated: ${res.appliedSyntaxFixes.map((f) => `L${f.line}`).join(',')})`
      : '';
    const action = res.updatedNow ? 'synced' : 'up-to-date';
    logger(`[roblox-studio-mcp] Studio plugin ${action}: ${(res.pluginPaths || []).join(', ')}${fixNote}`);
    return { skipped: false, ...res };
  } catch (err) {
    logger(`[roblox-studio-mcp] Auto plugin sync error: ${err.message}`);
    return { skipped: true, error: err.message };
  }
}

async function createAutoEntryRuntime({
  workspaceRoot = process.cwd(),
  bridgePort = 38890,
  bridgeDisabled = false,
  readonly = false,
  enableRelay = true,
  guiEnabled = true,
  noAutoPlugin = false,
  autoOpenStudio = false,
  autoconnectDeps = {},
  logger = (m) => process.stderr.write(m + '\n'),
} = {}) {
  const pluginSync = syncPluginOnBoot({ readonly, noAutoPlugin, logger });
  const runtime = await createRuntime({
    workspaceRoot,
    bridgePort,
    bridgeDisabled,
    readonly,
    enableRelay,
    guiEnabled,
  });

  registerAutoConnectTool(runtime.server, {
    bridge: runtime.bridge,
    readonly,
    deps: autoconnectDeps,
  });

  let autoConnectPromise = null;
  if (autoOpenStudio && !readonly && !bridgeDisabled) {
    const status = runtime.bridge.getStatus();
    if (!status.studioConnected) {
      autoConnectPromise = runStudioAutoConnect({
        port: status.port,
        waitMs: 15000,
        installPlugin: false,
        bootstrap: true,
        autoStartBridge: false,
        autoOpenPlace: true,
        ...autoconnectDeps,
      })
        .then((ac) => {
          logger(`[roblox-studio-mcp] Auto-open Studio finished: state=${ac.state}, connected=${ac.connected}`);
          return ac;
        })
        .catch((err) => {
          logger(`[roblox-studio-mcp] Auto-open Studio skipped: ${err.message}`);
          return null;
        });
    }
  }

  return { ...runtime, pluginSync, autoConnectPromise };
}

async function main() {
  const flags = parseAutoEntryFlags(process.argv.slice(2));
  const { server, bridge } = await createAutoEntryRuntime({
    workspaceRoot: flags.workspace,
    bridgePort: flags.bridgePort,
    bridgeDisabled: flags.bridgeDisabled,
    readonly: flags.readonly,
    guiEnabled: !flags.noGui,
    noAutoPlugin: flags.noAutoPlugin,
    autoOpenStudio: flags.autoOpenStudio,
  });
  const status = bridge.getStatus();
  process.stderr.write(
    `[roblox-studio-mcp] auto-entry ready | workspace=${path.resolve(flags.workspace)} | bridge=${status.bridgeState}:${status.port}\n`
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
    process.stderr.write(`[roblox-studio-mcp] auto-entry fatal: ${err.stack || err.message}\n`);
    process.exit(1);
  });
}

module.exports = {
  parseAutoEntryFlags,
  syncPluginOnBoot,
  createAutoEntryRuntime,
};
