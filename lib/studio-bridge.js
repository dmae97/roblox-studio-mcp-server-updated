'use strict';

const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync, spawn } = require('child_process');
const { renderStudioGuiHtml } = require('./gui-runtime');
const { ASSET_STYLES, listAssetPresets, buildAssetBlueprint, buildBlenderAssetPrompt } = require('./asset-engine');
const { listRigPresets } = require('./rigging-engine');
const { listAnimationPresets } = require('./animation-engine');
const { verifyLuauCertificate, verifyAssetCertificate } = require('./formal-verifier');
const { resolveSafePath, writeWorkspaceFile } = require('./workspace-files');
const { findBinaryInDirs, defaultExtraBinDirs } = require('./agent-prompt-runner');

const DEFAULT_BRIDGE_PORT = 38890;
const HEARTBEAT_TTL_MS = 30000;
const MAX_BODY_BYTES = 8 * 1024 * 1024; // 8 MiB max payload from Studio plugin
const BRIDGE_IDENTITY = 'roblox-studio-mcp';
const BRIDGE_VERSION = '3.1.0';

const READONLY_ACTIONS = new Set([
  'ping',
  'get_tree',
  'get_properties',
  'read_script',
  'search_instances',
  'console_output',
  'rig_inspect',
  'export_scripts',
]);

function isReadonlyAllowedCommand(action, params = {}) {
  if (READONLY_ACTIONS.has(action)) return true;
  if (action === 'selection') return !params.action || params.action === 'get';
  if (action === 'attributes') return !params.action || params.action === 'get';
  if (action === 'tags') return !params.action || params.action === 'get_tags' || params.action === 'get_tagged';
  if (action === 'playtest') return !params.action || params.action === 'get_mode';
  return false;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Request body exceeds 8 MiB limit'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (err) {
        reject(new Error(`Invalid JSON body: ${err.message}`));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload) {
  if (res.writableEnded || res.destroyed) return;
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function isLoopbackHostname(rawHost) {
  if (!rawHost || typeof rawHost !== 'string') return true;
  const trimmed = rawHost.trim().toLowerCase();
  if (trimmed.startsWith('[')) {
    const end = trimmed.indexOf(']');
    if (end === -1) return false;
    return trimmed.slice(1, end) === '::1';
  }
  const hostOnly = trimmed.split(':')[0];
  return hostOnly === '127.0.0.1' || hostOnly === 'localhost' || hostOnly === '::1';
}

function isLoopbackOrigin(origin) {
  if (!origin || typeof origin !== 'string') return true;
  try {
    const u = new URL(origin);
    return isLoopbackHostname(u.hostname);
  } catch {
    return false;
  }
}

class StudioBridge {
  constructor({ host = '127.0.0.1', port = DEFAULT_BRIDGE_PORT, disabled = false, promptManager = null, enableRelay = true, workspaceRoot = null, guiEnabled = true } = {}) {
    this.host = host;
    this.requestedPort = port;
    this.port = port;
    this.disabled = disabled;
    this.promptManager = promptManager;
    this.workspaceRoot = workspaceRoot ? path.resolve(workspaceRoot) : null;
    this.enableRelay = Boolean(enableRelay);
    this.guiEnabled = guiEnabled !== false;
    this.server = null;
    this.state = disabled ? 'disabled' : 'stopped'; // disabled | stopped | listening | relay | port_in_use | error
    this.startError = null;
    this.studioInfo = null;
    this.lastSeenAt = 0;
    this.queue = [];
    this.pending = new Map();
    this.waiters = [];
    this._failoverPromise = null;
    this.metrics = {
      commandsDispatched: 0,
      commandsSucceeded: 0,
      commandsFailed: 0,
      relayFailovers: 0,
    };
  }

  setPromptManager(pm) {
    this.promptManager = pm;
  }

  isStudioConnected() {
    return this.lastSeenAt > 0 && Date.now() - this.lastSeenAt < HEARTBEAT_TTL_MS;
  }

  getStatus() {
    const connected = this.isStudioConnected();
    return {
      bridgeIdentity: BRIDGE_IDENTITY,
      bridgeVersion: BRIDGE_VERSION,
      bridgeState: this.state,
      host: this.host,
      port: this.port,
      studioConnected: connected,
      lastSeenAgoMs: this.lastSeenAt ? Date.now() - this.lastSeenAt : null,
      studioInfo: connected ? this.studioInfo : null,
      pendingCommands: this.pending.size,
      queuedCommands: this.queue.length,
      metrics: { ...this.metrics },
      promptEnabled: Boolean(this.promptManager && !this.promptManager.readonly),
      guiEnabled: this.guiEnabled,
      studioStale: false,
      startError: this.startError,
      freeMode: true,
      apiKeyRequired: false,
    };
  }

  _isTransportError(err) {
    const code = err && err.code;
    const msg = String((err && err.message) || '');
    return code === 'ECONNREFUSED' || code === 'ECONNRESET' || code === 'EPIPE' || code === 'ETIMEDOUT' ||
      /ECONNREFUSED|ECONNRESET|EPIPE|ETIMEDOUT/.test(msg);
  }

  async _attemptFailoverToPrimary() {
    if (this.state !== 'relay' || !this.enableRelay) return this.getStatus();
    if (this._failoverPromise) return this._failoverPromise;
    this._failoverPromise = (async () => {
      try {
        const probe = await this._relayRequest('GET', '/health', null, 800);
        if (probe.statusCode === 200 && probe.json && probe.json.bridgeIdentity === BRIDGE_IDENTITY) {
          return this.getStatus();
        }
      } catch {
        // Primary appears gone; attempt promotion
      }
      const next = await this.start();
      if (next.bridgeState === 'listening') {
        this.metrics.relayFailovers++;
      }
      return next;
    })().finally(() => {
      this._failoverPromise = null;
    });
    return this._failoverPromise;
  }

  _relayRequest(method, endpoint, body = null, timeoutMs = 20000) {
    return new Promise((resolve, reject) => {
      const payload = body !== null && body !== undefined ? JSON.stringify(body) : null;
      const headers = { 'X-Roblox-MCP-Relay': '1' };
      if (payload !== null) {
        headers['Content-Type'] = 'application/json';
        headers['Content-Length'] = Buffer.byteLength(payload);
      }
      const req = http.request(
        {
          host: this.host,
          port: this.port,
          method,
          path: endpoint,
          headers,
          timeout: Math.max(500, timeoutMs),
        },
        (res) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => {
            const raw = Buffer.concat(chunks).toString('utf8');
            let parsed = null;
            try {
              parsed = raw ? JSON.parse(raw) : {};
            } catch {
              parsed = { ok: false, error: `Invalid JSON from primary bridge: ${raw.slice(0, 200)}` };
            }
            resolve({ statusCode: res.statusCode || 200, json: parsed });
          });
        }
      );
      req.on('timeout', () => {
        req.destroy(new Error(`Primary bridge request timed out after ${timeoutMs}ms`));
      });
      req.on('error', reject);
      if (payload !== null) req.write(payload);
      req.end();
    });
  }

  async getLiveStatus() {
    if (this.state !== 'relay') return this.getStatus();
    try {
      const res = await this._relayRequest('GET', '/health', null, 2000);
      if (res.statusCode === 200 && res.json && res.json.bridgeIdentity === BRIDGE_IDENTITY) {
        return {
          ...this.getStatus(),
          studioConnected: Boolean(res.json.studioConnected),
          lastSeenAgoMs: res.json.lastSeenAgoMs ?? null,
          studioInfo: res.json.studioInfo || null,
          promptEnabled: Boolean(res.json.promptEnabled),
          primaryStatus: {
            bridgeState: res.json.bridgeState,
            port: res.json.port,
            bridgeVersion: res.json.bridgeVersion,
            pendingCommands: res.json.pendingCommands,
            queuedCommands: res.json.queuedCommands,
          },
        };
      }
    } catch (err) {
      if (this._isTransportError(err)) {
        const promoted = await this._attemptFailoverToPrimary();
        if (promoted.bridgeState === 'listening') {
          return { ...this.getStatus(), promotedToPrimary: true };
        }
        return { ...this.getStatus(), relayError: err.message };
      }
      return { ...this.getStatus(), relayError: err.message };
    }
    return this.getStatus();
  }

  async relayPromptApi(method, endpoint, body = null, timeoutMs = 25000) {
    if (this.state !== 'relay') {
      return { ok: false, error: 'Not in relay mode.' };
    }
    try {
      const res = await this._relayRequest(method, endpoint, body, timeoutMs);
      return res.json;
    } catch (err) {
      if (this._isTransportError(err)) {
        const promoted = await this._attemptFailoverToPrimary();
        if (promoted.bridgeState === 'listening') {
          return { ok: false, promotedToPrimary: true, error: `Primary bridge closed; this bridge promoted to listening on port ${this.port}.` };
        }
      }
      return { ok: false, error: `Primary bridge relay error: ${err.message}` };
    }
  }

  _touchStudio(meta) {
    this.lastSeenAt = Date.now();
    if (meta && typeof meta === 'object') {
      this.studioInfo = {
        placeId: meta.placeId ?? this.studioInfo?.placeId ?? 0,
        placeName: meta.placeName ?? this.studioInfo?.placeName ?? 'Untitled Place',
        gameId: meta.gameId ?? this.studioInfo?.gameId ?? 0,
        studioVersion: meta.studioVersion ?? this.studioInfo?.studioVersion ?? 'unknown',
        pluginVersion: meta.pluginVersion ?? this.studioInfo?.pluginVersion ?? '1.0.0',
      };
    }
  }

  _getWorkspaceRoot() {
    if (this.workspaceRoot) return this.workspaceRoot;
    if (this.promptManager && this.promptManager.workspaceRoot) return this.promptManager.workspaceRoot;
    return process.cwd();
  }

  _detectBlenderEnvironment() {
    const sep = process.platform === 'win32' ? ';' : ':';
    const searchDirs = Array.from(new Set([
      ...String(process.env.PATH || '').split(sep).filter(Boolean),
      ...defaultExtraBinDirs(),
    ]));
    const rustBlenderMcpBin = findBinaryInDirs('rust-blender-mcp', searchDirs);
    let blenderBin = findBinaryInDirs('blender', searchDirs);
    if (!blenderBin && process.platform === 'darwin' && fs.existsSync('/Applications/Blender.app/Contents/MacOS/Blender')) {
      blenderBin = '/Applications/Blender.app/Contents/MacOS/Blender';
    }
    let runningInstances = '';
    let runningCount = 0;
    if (rustBlenderMcpBin) {
      try {
        runningInstances = execFileSync(rustBlenderMcpBin, ['instances'], { encoding: 'utf8', timeout: 2500 }).trim();
        if (runningInstances && !/no blender instance/i.test(runningInstances)) {
          runningCount = runningInstances.split('\n').filter((l) => l.trim()).length;
        }
      } catch {
        runningInstances = '';
      }
    }
    return {
      ok: true,
      rustBlenderMcpBin,
      blenderBin,
      installed: Boolean(rustBlenderMcpBin && blenderBin),
      runningInstances,
      runningCount,
    };
  }

  _flushQueueToWaiter() {
    while (this.queue.length > 0 && this.waiters.length > 0) {
      const cmd = this.queue.shift();
      const waiter = this.waiters.shift();
      clearTimeout(waiter.timer);
      sendJson(waiter.res, 200, { ok: true, command: cmd });
    }
  }

  async _handleHttp(req, res) {
    const headers = req.headers || {};
    if (headers.host && !isLoopbackHostname(headers.host)) {
      return sendJson(res, 403, { ok: false, error: 'Forbidden: non-loopback Host header.' });
    }
    if (headers.origin && !isLoopbackOrigin(headers.origin)) {
      return sendJson(res, 403, { ok: false, error: 'Forbidden: cross-origin requests are blocked.' });
    }

    const url = new URL(req.url || '/', `http://${this.host}:${this.port || 1}`);

    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/ui')) {
      if (!this.guiEnabled) {
        return sendJson(res, 404, { ok: false, error: 'Desktop GUI is disabled (--no-gui).' });
      }
      const html = renderStudioGuiHtml({
        port: this.port,
        workspaceRoot: this._getWorkspaceRoot(),
        version: BRIDGE_VERSION,
      });
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': Buffer.byteLength(html, 'utf8'),
      });
      res.end(html);
      return;
    }

    if (req.method === 'GET' && url.pathname === '/health') {
      return sendJson(res, 200, { ok: true, ...this.getStatus() });
    }

    if (req.method === 'POST' && url.pathname === '/disconnect') {
      this.lastSeenAt = 0;
      this.studioInfo = null;
      for (const old of this.waiters.splice(0)) {
        clearTimeout(old.timer);
        sendJson(old.res, 200, { ok: true, command: null, disconnected: true });
      }
      return sendJson(res, 200, { ok: true, studioConnected: false });
    }

    if (req.method === 'POST' && url.pathname === '/bridge/refresh') {
      let body = {};
      try {
        body = await readJsonBody(req);
      } catch {
        body = {};
      }
      const refreshedAt = Date.now();
      if (this.state === 'relay') {
        const live = await this.getLiveStatus();
        return sendJson(res, 200, { ok: true, ...live, pingOk: false, refreshedAt });
      }
      if (this.state === 'listening') {
        const now = Date.now();
        for (let i = this.waiters.length - 1; i >= 0; i--) {
          const w = this.waiters[i];
          if (now - (w.createdAt || now) > 25000) {
            this.waiters.splice(i, 1);
            clearTimeout(w.timer);
            sendJson(w.res, 200, { ok: true, command: null, stale: true });
          }
        }
        if (this.isStudioConnected() && body.ping !== false) {
          const t0 = Date.now();
          const pingRes = await this.sendCommand('ping', {}, 2500);
          const pingMs = Date.now() - t0;
          if (pingRes && pingRes.ok) {
            this._touchStudio(pingRes.data);
            return sendJson(res, 200, {
              ok: true,
              ...this.getStatus(),
              pingOk: true,
              pingMs,
              refreshedAt: Date.now(),
            });
          }
          return sendJson(res, 200, {
            ok: true,
            ...this.getStatus(),
            studioStale: true,
            pingOk: false,
            pingError: (pingRes && pingRes.error) || 'Ping failed',
            hint: 'Click Refresh/Reconnect in Roblox Studio MCP plugin.',
            refreshedAt: Date.now(),
          });
        }
        return sendJson(res, 200, { ok: true, ...this.getStatus(), pingOk: false, refreshedAt });
      }
      return sendJson(res, 200, { ok: true, ...this.getStatus(), pingOk: false, refreshedAt });
    }

    if (req.method === 'POST' && url.pathname === '/verify/luau') {
      try {
        const body = await readJsonBody(req);
        const cert = verifyLuauCertificate(typeof body.source === 'string' ? body.source : '', {
          scriptType: body.scriptType || 'auto',
          strictNoPlaceholders: Boolean(body.strictNoPlaceholders),
        });
        return sendJson(res, 200, cert);
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    if (req.method === 'GET' && url.pathname === '/assets/presets') {
      return sendJson(res, 200, {
        ok: true,
        assetPresets: listAssetPresets(),
        assetStyles: [...ASSET_STYLES],
        rigPresets: listRigPresets(),
        animPresets: listAnimationPresets(),
      });
    }

    if (req.method === 'GET' && url.pathname === '/assets') {
      const ws = this._getWorkspaceRoot();
      const genDir = path.join(ws, 'assets', 'generated');
      if (!fs.existsSync(genDir)) {
        return sendJson(res, 200, { ok: true, dir: 'assets/generated', files: [] });
      }
      const files = fs.readdirSync(genDir, { withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => {
          const full = path.join(genDir, e.name);
          const stat = fs.statSync(full);
          const ext = path.extname(e.name).toLowerCase();
          return {
            name: e.name,
            ext,
            size: stat.size,
            mtimeMs: stat.mtimeMs,
            isImage: ext === '.png' || ext === '.jpg' || ext === '.jpeg' || ext === '.webp',
          };
        })
        .sort((a, b) => b.mtimeMs - a.mtimeMs);
      return sendJson(res, 200, { ok: true, dir: 'assets/generated', files });
    }

    if (req.method === 'GET' && url.pathname === '/assets/file') {
      const name = url.searchParams.get('name') || '';
      if (!name || name.includes('/') || name.includes('\\') || name.includes('..') || name !== path.basename(name)) {
        return sendJson(res, 403, { ok: false, error: 'Forbidden: invalid asset filename.' });
      }
      const ws = this._getWorkspaceRoot();
      try {
        const { targetAbs } = resolveSafePath(ws, path.join('assets', 'generated', name));
        if (!fs.existsSync(targetAbs) || !fs.statSync(targetAbs).isFile()) {
          return sendJson(res, 404, { ok: false, error: 'Asset file not found.' });
        }
        const ext = path.extname(targetAbs).toLowerCase();
        const mimeMap = {
          '.png': 'image/png',
          '.jpg': 'image/jpeg',
          '.jpeg': 'image/jpeg',
          '.webp': 'image/webp',
          '.luau': 'text/plain; charset=utf-8',
          '.lua': 'text/plain; charset=utf-8',
          '.json': 'application/json; charset=utf-8',
        };
        if (!mimeMap[ext]) {
          return sendJson(res, 403, { ok: false, error: 'File type not served via preview endpoint.' });
        }
        const buf = fs.readFileSync(targetAbs);
        res.writeHead(200, {
          'Content-Type': mimeMap[ext],
          'Content-Length': buf.length,
        });
        res.end(buf);
        return;
      } catch (err) {
        return sendJson(res, 403, { ok: false, error: err.message });
      }
    }

    if (req.method === 'GET' && url.pathname === '/blender/status') {
      return sendJson(res, 200, this._detectBlenderEnvironment());
    }

    if (req.method === 'POST' && url.pathname === '/blender/launch') {
      if (this.promptManager && this.promptManager.readonly) {
        return sendJson(res, 403, { ok: false, error: 'Blender launch is disabled in --readonly mode.' });
      }
      const envInfo = this._detectBlenderEnvironment();
      if (!envInfo.installed) {
        return sendJson(res, 400, { ok: false, error: 'rust-blender-mcp or Blender is not installed.' });
      }
      try {
        const child = spawn(envInfo.rustBlenderMcpBin, ['launch', '--blender', envInfo.blenderBin], {
          shell: false,
          detached: true,
          stdio: 'ignore',
        });
        if (typeof child.unref === 'function') child.unref();
        return sendJson(res, 200, { ok: true, launched: true, pid: child.pid || null, blenderBin: envInfo.blenderBin });
      } catch (err) {
        return sendJson(res, 500, { ok: false, error: err.message });
      }
    }

    if (req.method === 'POST' && url.pathname === '/asset/generate') {
      try {
        const body = await readJsonBody(req);
        const engine = String(body.engine || 'roblox').toLowerCase();
        const isReadonly = Boolean(this.promptManager && this.promptManager.readonly);
        const ws = this._getWorkspaceRoot();

        if (engine === 'blender') {
          if (isReadonly) {
            return sendJson(res, 403, { ok: false, error: 'Blender asset generation is disabled in --readonly mode.' });
          }
          if (!this.promptManager) {
            return sendJson(res, 503, { ok: false, error: 'Prompt manager is not configured on this bridge.' });
          }
          const blenderBrief = buildBlenderAssetPrompt({
            name: body.name || 'hero_asset',
            description: body.description || body.prompt || body.name || 'hero_asset',
            style: body.style || 'stylized',
            format: body.format || 'glb',
            workspaceRoot: ws,
          });
          const resPrompt = this.promptManager.submitPrompt({
            prompt: blenderBrief.prompt,
            agent: body.agent || 'auto',
            model: body.model || null,
            dryRun: Boolean(body.dryRun),
          });
          return sendJson(res, resPrompt.ok ? 200 : (resPrompt.statusCode || 400), { ...resPrompt, blenderBrief });
        }

        const applyToStudio = Boolean(body.applyToStudio);
        const saveToWorkspace = Boolean(body.saveToWorkspace);
        if (isReadonly && (applyToStudio || saveToWorkspace)) {
          return sendJson(res, 403, { ok: false, error: 'Mutating asset operations are disabled in --readonly mode.' });
        }

        const built = buildAssetBlueprint({
          preset: body.preset || 'sword',
          name: body.name || null,
          style: body.style || null,
          scale: body.scale !== undefined ? Number(body.scale) : 1,
          origin: Array.isArray(body.origin) ? body.origin : [0, 0, 0],
          asTool: typeof body.asTool === 'boolean' ? body.asTool : null,
        });
        if (!built.ok) return sendJson(res, 400, built);
        const certificate = verifyAssetCertificate(built.assetSpec, { luauSource: built.luauBuilder });
        const out = { ...built, certificate };

        if (saveToWorkspace) {
          const safeFile = built.assetSpec.name.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || built.assetSpec.preset;
          out.savedFile = writeWorkspaceFile(ws, `assets/generated/${safeFile}.luau`, built.luauBuilder);
        }

        if (applyToStudio) {
          if (!certificate.ok) {
            return sendJson(res, 400, { ok: false, error: 'Asset verification REFUTED; refusing to apply.', ...out });
          }
          out.studioResult = await this.sendCommand('asset_apply', {
            assetSpec: built.assetSpec,
            parentPath: body.parentPath || 'Workspace',
            useCameraFocus: body.useCameraFocus !== false,
          }, 25000);
        }
        return sendJson(res, 200, out);
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    if (req.method === 'POST' && url.pathname === '/relay/command') {
      try {
        const body = await readJsonBody(req);
        const action = typeof body.action === 'string' ? body.action : '';
        if (!action) return sendJson(res, 400, { ok: false, error: 'action must be a non-empty string.' });
        const params = body.params && typeof body.params === 'object' ? body.params : {};
        if (this.promptManager && this.promptManager.readonly && !isReadonlyAllowedCommand(action, params)) {
          return sendJson(res, 403, { ok: false, error: `Action "${action}" is disabled in --readonly mode.` });
        }
        const timeoutMs = Number.isFinite(Number(body.timeoutMs)) ? Number(body.timeoutMs) : 15000;
        const result = await this.sendCommand(action, params, timeoutMs);
        return sendJson(res, result.ok ? 200 : 502, result);
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    if (req.method === 'GET' && url.pathname === '/agents') {
      if (!this.promptManager) {
        return sendJson(res, 503, { ok: false, error: 'Prompt manager is not configured on this bridge.' });
      }
      return sendJson(res, 200, this.promptManager.listAgents());
    }

    if (req.method === 'POST' && url.pathname === '/prompt') {
      if (!this.promptManager) {
        return sendJson(res, 503, { ok: false, error: 'Prompt manager is not configured on this bridge.' });
      }
      try {
        const body = await readJsonBody(req);
        const result = this.promptManager.submitPrompt({
          prompt: body.prompt,
          agent: body.agent || 'auto',
          model: body.model || null,
          context: body.context && typeof body.context === 'object' ? body.context : {},
          dryRun: Boolean(body.dryRun),
          timeoutMs: body.timeoutMs,
          autoVerify: body.autoVerify !== false,
        });
        return sendJson(res, result.ok ? 200 : (result.statusCode || 400), result);
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    if (req.method === 'GET' && url.pathname === '/prompt/status') {
      if (!this.promptManager) {
        return sendJson(res, 503, { ok: false, error: 'Prompt manager is not configured on this bridge.' });
      }
      const id = url.searchParams.get('id') || '';
      const job = this.promptManager.getJob(id);
      if (!job) return sendJson(res, 404, { ok: false, error: `Unknown prompt job id: ${id}` });
      return sendJson(res, 200, { ok: true, job });
    }

    if (req.method === 'GET' && url.pathname === '/prompt/history') {
      if (!this.promptManager) {
        return sendJson(res, 503, { ok: false, error: 'Prompt manager is not configured on this bridge.' });
      }
      const limit = Number(url.searchParams.get('limit') || 20);
      const status = url.searchParams.get('status') || null;
      const mode = url.searchParams.get('mode') || null;
      const jobs = this.promptManager.listJobs({ limit, status, mode });
      return sendJson(res, 200, { ok: true, count: jobs.length, jobs });
    }

    if (req.method === 'GET' && url.pathname === '/prompt/inbox') {
      if (!this.promptManager) {
        return sendJson(res, 503, { ok: false, error: 'Prompt manager is not configured on this bridge.' });
      }
      const includeAll = url.searchParams.get('all') === '1' || url.searchParams.get('all') === 'true';
      const limit = Number(url.searchParams.get('limit') || 20);
      const jobs = this.promptManager.listJobs({
        limit,
        mode: includeAll ? null : 'inbox',
        status: url.searchParams.get('status') || null,
      });
      return sendJson(res, 200, { ok: true, count: jobs.length, jobs });
    }

    if (req.method === 'POST' && url.pathname === '/prompt/reply') {
      if (!this.promptManager) {
        return sendJson(res, 503, { ok: false, error: 'Prompt manager is not configured on this bridge.' });
      }
      try {
        const body = await readJsonBody(req);
        const result = this.promptManager.replyJob(body.id, {
          status: body.status || 'completed',
          reply: body.reply || '',
          modifiedPaths: Array.isArray(body.modifiedPaths) ? body.modifiedPaths : [],
        });
        return sendJson(res, result.ok ? 200 : (result.statusCode || 400), result);
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    if (req.method === 'POST' && url.pathname === '/prompt/cancel') {
      if (!this.promptManager) {
        return sendJson(res, 503, { ok: false, error: 'Prompt manager is not configured on this bridge.' });
      }
      try {
        const body = await readJsonBody(req);
        const result = this.promptManager.cancelJob(body.id);
        return sendJson(res, result.ok ? 200 : (result.statusCode || 400), result);
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    if (req.method === 'POST' && url.pathname === '/connect') {
      try {
        const body = await readJsonBody(req);
        this._touchStudio(body);
        return sendJson(res, 200, { ok: true, message: 'Connected to Roblox Studio MCP Bridge', port: this.port });
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    if (req.method === 'GET' && url.pathname === '/poll') {
      this._touchStudio({
        placeId: url.searchParams.get('placeId') ? Number(url.searchParams.get('placeId')) : undefined,
        placeName: url.searchParams.get('placeName') || undefined,
        pluginVersion: url.searchParams.get('pluginVersion') || undefined,
      });

      if (this.queue.length > 0) {
        const cmd = this.queue.shift();
        return sendJson(res, 200, { ok: true, command: cmd });
      }

      // Close stale prior long-poll waiters so duplicate pollers cannot steal commands
      for (const old of this.waiters.splice(0)) {
        clearTimeout(old.timer);
        sendJson(old.res, 200, { ok: true, command: null, replaced: true });
      }

      const requestedTimeout = Number(url.searchParams.get('timeout') || 20000);
      const waitMs = Math.max(500, Math.min(25000, Number.isFinite(requestedTimeout) ? requestedTimeout : 20000));

      const waiter = { res, timer: null, createdAt: Date.now() };
      waiter.timer = setTimeout(() => {
        const idx = this.waiters.indexOf(waiter);
        if (idx >= 0) this.waiters.splice(idx, 1);
        sendJson(res, 200, { ok: true, command: null });
      }, waitMs);

      const onClose = () => {
        if (res.writableEnded) return;
        clearTimeout(waiter.timer);
        const idx = this.waiters.indexOf(waiter);
        if (idx >= 0) this.waiters.splice(idx, 1);
      };
      if (typeof res.on === 'function') {
        res.on('close', onClose);
      } else if (typeof req.on === 'function') {
        req.on('close', onClose);
      }

      this.waiters.push(waiter);
      return;
    }

    if (req.method === 'POST' && url.pathname === '/result') {
      try {
        const body = await readJsonBody(req);
        this._touchStudio();
        const { id, ok, data, error } = body || {};
        if (!id || !this.pending.has(id)) {
          return sendJson(res, 404, { ok: false, error: 'Unknown or expired command id' });
        }
        const entry = this.pending.get(id);
        this.pending.delete(id);
        clearTimeout(entry.timer);
        if (ok) this.metrics.commandsSucceeded++;
        else this.metrics.commandsFailed++;
        entry.resolve(ok ? { ok: true, data } : { ok: false, error: error || 'Roblox Studio plugin returned an error' });
        return sendJson(res, 200, { ok: true });
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    return sendJson(res, 404, { ok: false, error: 'Not found' });
  }

  async start() {
    if (this.disabled) {
      this.state = 'disabled';
      return this.getStatus();
    }

    return new Promise((resolve) => {
      const server = http.createServer((req, res) => {
        this._handleHttp(req, res).catch((err) => {
          sendJson(res, 500, { ok: false, error: err.message });
        });
      });

      server.on('error', async (err) => {
        this.server = null;
        if (err.code === 'EADDRINUSE' && this.enableRelay && this.requestedPort > 0) {
          this.port = this.requestedPort;
          try {
            const probe = await this._relayRequest('GET', '/health', null, 1500);
            if (probe.statusCode === 200 && probe.json && probe.json.bridgeIdentity === BRIDGE_IDENTITY) {
              this.state = 'relay';
              this.startError = null;
              return resolve(this.getStatus());
            }
          } catch {
            // Fall through to port_in_use (fail-closed)
          }
        }
        this.startError = err.message;
        this.state = err.code === 'EADDRINUSE' ? 'port_in_use' : 'error';
        resolve(this.getStatus());
      });

      server.listen(this.requestedPort, this.host, () => {
        const addr = server.address();
        this.port = addr && typeof addr === 'object' ? addr.port : this.requestedPort;
        this.server = server;
        this.state = 'listening';
        this.startError = null;
        resolve(this.getStatus());
      });
    });
  }

  async sendCommand(action, params = {}, timeoutMs = 15000) {
    if (this.state === 'relay') {
      try {
        const res = await this._relayRequest(
          'POST',
          '/relay/command',
          { action, params, timeoutMs },
          timeoutMs + 2000
        );
        return res.json;
      } catch (err) {
        if (this._isTransportError(err)) {
          const promoted = await this._attemptFailoverToPrimary();
          if (promoted.bridgeState === 'listening') {
            return {
              ok: false,
              promotedToPrimary: true,
              error: `Primary bridge closed; this bridge promoted to listening on port ${this.port}. Waiting for Studio plugin reconnect.`,
              hint: `Studio plugin will reconnect automatically on its next poll to port ${this.port}.`,
            };
          }
        }
        return {
          ok: false,
          error: `Relay command "${action}" failed: ${err.message}`,
          hint: `Check that the primary roblox-studio-mcp bridge on port ${this.port} is still running.`,
        };
      }
    }

    if (this.state !== 'listening') {
      return {
        ok: false,
        error: `Roblox Studio bridge is not active (state=${this.state}${this.startError ? `: ${this.startError}` : ''}).`,
        hint: 'Offline Luau tools (luau_generate_script, luau_validate_script, luau_file_*) still work 100% free without Studio. To use live Studio control, free port ' + this.requestedPort + ' or set ROBLOX_BRIDGE_PORT.',
      };
    }

    if (!this.isStudioConnected()) {
      return {
        ok: false,
        error: 'Roblox Studio plugin is not connected to the local MCP bridge yet.',
        hint: `1) Run "npm run setup" (or copy plugin/RobloxStudioMCP.lua into your Roblox Studio Plugins folder). 2) In Roblox Studio Game Settings -> Security, enable "Allow HTTP Requests" (or allow localhost when prompted). 3) Click the "MCP Connect" button in the Plugins toolbar (port ${this.port}). Meanwhile, all offline Luau scripting tools work immediately for free!`,
        bridgeUrl: `http://${this.host}:${this.port}`,
      };
    }

    this.metrics.commandsDispatched++;
    const id = crypto.randomUUID();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        const qIdx = this.queue.findIndex((item) => item.id === id);
        if (qIdx >= 0) this.queue.splice(qIdx, 1);
        this.metrics.commandsFailed++;
        resolve({
          ok: false,
          error: `Timed out waiting ${timeoutMs}ms for Roblox Studio plugin response to "${action}".`,
          hint: 'Check that Roblox Studio is open, not paused on a modal dialog, and "MCP Connect" is active in the Plugins toolbar.',
        });
      }, timeoutMs);

      this.pending.set(id, { resolve, timer });
      this.queue.push({ id, action, params });
      this._flushQueueToWaiter();
    });
  }

  async close() {
    if (this.server && this.promptManager && typeof this.promptManager.shutdown === 'function') {
      this.promptManager.shutdown();
    }
    for (const waiter of this.waiters.splice(0)) {
      clearTimeout(waiter.timer);
      sendJson(waiter.res, 503, { ok: false, error: 'Bridge shutting down' });
    }
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      entry.resolve({ ok: false, error: 'Bridge closed before command completed' });
      this.pending.delete(id);
    }
    this.queue.length = 0;

    if (!this.server) {
      if (this.state === 'relay') this.state = 'stopped';
      return;
    }
    const srv = this.server;
    this.server = null;
    this.state = 'stopped';
    await new Promise((resolve) => srv.close(() => resolve()));
  }
}

module.exports = {
  StudioBridge,
  DEFAULT_BRIDGE_PORT,
  BRIDGE_IDENTITY,
  BRIDGE_VERSION,
};
