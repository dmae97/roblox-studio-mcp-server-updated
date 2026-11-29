'use strict';

const http = require('http');
const crypto = require('crypto');

const DEFAULT_BRIDGE_PORT = 38890;
const HEARTBEAT_TTL_MS = 30000;
const MAX_BODY_BYTES = 8 * 1024 * 1024; // 8 MiB max payload from Studio plugin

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
  if (res.writableEnded) return;
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

class StudioBridge {
  constructor({ host = '127.0.0.1', port = DEFAULT_BRIDGE_PORT, disabled = false } = {}) {
    this.host = host;
    this.requestedPort = port;
    this.port = port;
    this.disabled = disabled;
    this.server = null;
    this.state = disabled ? 'disabled' : 'stopped'; // disabled | stopped | listening | port_in_use | error
    this.startError = null;
    this.studioInfo = null;
    this.lastSeenAt = 0;
    this.queue = [];
    this.pending = new Map();
    this.waiters = [];
  }

  isStudioConnected() {
    return this.lastSeenAt > 0 && Date.now() - this.lastSeenAt < HEARTBEAT_TTL_MS;
  }

  getStatus() {
    const connected = this.isStudioConnected();
    return {
      bridgeState: this.state,
      host: this.host,
      port: this.port,
      studioConnected: connected,
      lastSeenAgoMs: this.lastSeenAt ? Date.now() - this.lastSeenAt : null,
      studioInfo: connected ? this.studioInfo : null,
      pendingCommands: this.pending.size,
      queuedCommands: this.queue.length,
      startError: this.startError,
      freeMode: true,
      apiKeyRequired: false,
    };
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

  _flushQueueToWaiter() {
    while (this.queue.length > 0 && this.waiters.length > 0) {
      const cmd = this.queue.shift();
      const waiter = this.waiters.shift();
      clearTimeout(waiter.timer);
      sendJson(waiter.res, 200, { ok: true, command: cmd });
    }
  }

  async _handleHttp(req, res) {
    const url = new URL(req.url || '/', `http://${this.host}:${this.port || 1}`);

    if (req.method === 'GET' && url.pathname === '/health') {
      return sendJson(res, 200, { ok: true, ...this.getStatus() });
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

      const requestedTimeout = Number(url.searchParams.get('timeout') || 20000);
      const waitMs = Math.max(500, Math.min(25000, Number.isFinite(requestedTimeout) ? requestedTimeout : 20000));

      const waiter = { res, timer: null };
      waiter.timer = setTimeout(() => {
        const idx = this.waiters.indexOf(waiter);
        if (idx >= 0) this.waiters.splice(idx, 1);
        sendJson(res, 200, { ok: true, command: null });
      }, waitMs);

      req.on('close', () => {
        clearTimeout(waiter.timer);
        const idx = this.waiters.indexOf(waiter);
        if (idx >= 0) this.waiters.splice(idx, 1);
      });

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

      server.on('error', (err) => {
        this.startError = err.message;
        this.state = err.code === 'EADDRINUSE' ? 'port_in_use' : 'error';
        this.server = null;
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

    const id = crypto.randomUUID();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        const qIdx = this.queue.findIndex((item) => item.id === id);
        if (qIdx >= 0) this.queue.splice(qIdx, 1);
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

    if (!this.server) return;
    const srv = this.server;
    this.server = null;
    this.state = 'stopped';
    await new Promise((resolve) => srv.close(() => resolve()));
  }
}

module.exports = {
  StudioBridge,
  DEFAULT_BRIDGE_PORT,
};
