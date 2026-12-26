'use strict';

const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { loadDddGameProject, replayDopamineCertificate } = require('../lib/dopamine-engine');
const { detectRobloxPluginDirs, installStudioPlugin } = require('../setup');

const PLUGIN_SRC = path.join(__dirname, '..', 'plugin', 'RobloxStudioMCP.lua');

function parseNumArg(argv, flag, fallback, min, max) {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === flag && argv[i + 1]) {
      const val = Number(argv[i + 1]);
      if (Number.isFinite(val) && val >= min && val <= max) return Math.floor(val);
    }
  }
  return fallback;
}

function fileSha256(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function ensurePluginInstalled() {
  const dirs = detectRobloxPluginDirs();
  if (!fs.existsSync(PLUGIN_SRC)) {
    return { pluginInstalled: false, pluginUpdated: false, pluginPaths: [], error: `Missing ${PLUGIN_SRC}` };
  }
  const srcHash = fileSha256(PLUGIN_SRC);
  let needsInstall = dirs.length === 0;
  for (const dir of dirs) {
    const dest = path.join(dir, 'RobloxStudioMCP.lua');
    if (!fs.existsSync(dest) || fileSha256(dest) !== srcHash) {
      needsInstall = true;
      break;
    }
  }
  if (!needsInstall) {
    return {
      pluginInstalled: true,
      pluginUpdated: false,
      pluginPaths: dirs.map((d) => path.join(d, 'RobloxStudioMCP.lua')),
    };
  }
  const res = installStudioPlugin();
  return {
    pluginInstalled: Boolean(res.installed),
    pluginUpdated: Boolean(res.installed),
    pluginPaths: res.paths || [],
    ...(res.error ? { error: res.error } : {}),
    ...(res.reason ? { reason: res.reason } : {}),
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function postJson(port, reqPath, body, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body || {});
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method: 'POST',
        path: reqPath,
        headers: {
          Host: `127.0.0.1:${port}`,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = text ? JSON.parse(text) : {};
          } catch {
            json = { ok: false, raw: text.slice(0, 400) };
          }
          resolve({ status: res.statusCode || 0, json });
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error(`Bridge timeout after ${timeoutMs}ms`)));
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

async function sendStudioCommand(port, action, params = {}, timeoutMs = 15000) {
  const res = await postJson(port, '/relay/command', { action, params, timeoutMs }, timeoutMs + 3000);
  if (res.status !== 200 || !res.json || !res.json.ok) {
    throw new Error(`${action} failed (HTTP ${res.status}): ${JSON.stringify(res.json)}`);
  }
  return res.json.data;
}

async function main() {
  const argv = process.argv.slice(2);
  const port = parseNumArg(argv, '--port', 38890, 1, 65535);
  const waitMs = parseNumArg(argv, '--wait-ms', 15000, 0, 120000);

  const gameDir = path.join(__dirname, '..', 'games', 'ddd-dopamine-surge');
  const loaded = loadDddGameProject(gameDir);

  const mathReplay = replayDopamineCertificate(loaded.certificates.mathCertificate, loaded.artifact);
  const fullReplay = replayDopamineCertificate(loaded.certificates.fullCertificate, loaded.artifact);
  if (!mathReplay.ok || mathReplay.tampered || !fullReplay.ok || fullReplay.tampered) {
    console.error(JSON.stringify({
      ok: false,
      error: 'Certificate replay failed; refusing to sync uncertified scripts.',
      mathReplayOk: mathReplay.ok,
      fullReplayOk: fullReplay.ok,
    }, null, 2));
    process.exit(1);
  }

  let pluginStatus;
  try {
    pluginStatus = ensurePluginInstalled();
  } catch (err) {
    console.error(JSON.stringify({
      ok: false,
      error: `Failed to auto-install Studio plugin: ${err.message}`,
    }, null, 2));
    process.exit(1);
  }

  const startedAt = Date.now();
  let refreshResp;
  let refresh = {};
  while (true) {
    try {
      refreshResp = await postJson(port, '/bridge/refresh', { ping: true }, 6000);
      refresh = refreshResp.json || {};
    } catch (err) {
      console.error(JSON.stringify({
        ok: false,
        port,
        ...pluginStatus,
        error: `Cannot reach local bridge on 127.0.0.1:${port}: ${err.message}`,
      }, null, 2));
      process.exit(1);
    }
    if (refresh.studioConnected) break;
    const elapsed = Date.now() - startedAt;
    if (elapsed >= waitMs) break;
    await sleep(Math.min(1000, waitMs - elapsed));
  }

  const waitedMs = Date.now() - startedAt;
  if (!refresh.studioConnected) {
    console.log(JSON.stringify({
      ok: false,
      status: 'studio_not_connected',
      bridgeState: refresh.bridgeState,
      port: refresh.port || port,
      studioConnected: false,
      ...pluginStatus,
      waitedMs,
      hint: 'Reload/reopen Roblox Studio place once so the newly installed auto-connect plugin loads, and allow HTTP requests to 127.0.0.1:38890 if prompted.',
    }, null, 2));
    process.exit(2);
  }

  const byPath = new Map(loaded.artifact.scripts.map((s) => [s.path, s]));
  const scriptPayload = [
    {
      path: 'ReplicatedStorage/Shared/DomainKernel',
      scriptType: 'ModuleScript',
      source: byPath.get('src/shared/DomainKernel.luau').source,
    },
    {
      path: 'ReplicatedStorage/Shared/ArenaLayout',
      scriptType: 'ModuleScript',
      source: byPath.get('src/shared/ArenaLayout.luau').source,
    },
    {
      path: 'ServerScriptService/Server/DopamineGame',
      scriptType: 'Script',
      source: byPath.get('src/server/DopamineGame.server.luau').source,
    },
    {
      path: 'StarterPlayer/StarterPlayerScripts/Client/DopamineJuice',
      scriptType: 'LocalScript',
      source: byPath.get('src/client/DopamineJuice.client.luau').source,
    },
  ];

  const importRes = await sendStudioCommand(port, 'import_scripts', { scripts: scriptPayload }, 20000);
  let streamingSet = null;
  let streamingError = null;
  try {
    streamingSet = await sendStudioCommand(port, 'set_properties', {
      path: 'Workspace',
      properties: { StreamingEnabled: true },
    }, 10000);
  } catch (err) {
    streamingError = err.message;
  }

  const [sharedTree, serverTree, clientTree, consoleRes, playtestRes] = await Promise.all([
    sendStudioCommand(port, 'get_tree', { path: 'ReplicatedStorage/Shared', maxDepth: 2 }, 10000),
    sendStudioCommand(port, 'get_tree', { path: 'ServerScriptService/Server', maxDepth: 2 }, 10000),
    sendStudioCommand(port, 'get_tree', { path: 'StarterPlayer/StarterPlayerScripts/Client', maxDepth: 2 }, 10000),
    sendStudioCommand(port, 'console_output', { level: 'error', limit: 20, clear: false }, 10000),
    sendStudioCommand(port, 'playtest', { action: 'get_mode' }, 10000),
  ]);

  console.log(JSON.stringify({
    ok: true,
    port,
    ...pluginStatus,
    waitedMs,
    pingOk: Boolean(refresh.pingOk),
    pingMs: refresh.pingMs ?? null,
    studioInfo: refresh.studioInfo || null,
    importedPaths: importRes.imported || [],
    importedCount: importRes.count || 0,
    streamingEnabledApplied: streamingSet !== null,
    streamingError,
    verifiedTree: {
      shared: sharedTree,
      server: serverTree,
      client: clientTree,
    },
    consoleErrorCount: consoleRes.count ?? 0,
    consoleErrors: consoleRes.logs || [],
    playtestMode: playtestRes,
  }, null, 2));
}

main().catch((err) => {
  console.error(JSON.stringify({ ok: false, error: err.message }, null, 2));
  process.exit(1);
});
