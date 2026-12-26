'use strict';

const crypto = require('crypto');
const fs = require('fs');
const https = require('https');
const path = require('path');
const { analyzeLuau } = require('./luau-analyzer');
const { resolveSafePath } = require('./workspace-files');
const { verifyReleaseCertificate } = require('./release-engine');

const POSITIVE_INT_RE = /^[1-9][0-9]*$/;
const OPEN_CLOUD_HOST = 'apis.roblox.com';

function redactSecret(text, secret) {
  const s = String(text || '');
  if (!secret || secret.length < 4) return s;
  return s.split(secret).join('[REDACTED]');
}

function validatePositiveId(raw, label) {
  const s = String(raw || '').trim();
  if (!POSITIVE_INT_RE.test(s)) {
    return { ok: false, error: `${label} must be a positive integer string.` };
  }
  return { ok: true, value: s };
}

function defaultHttpsRequest({ method, url, headers = {}, body = null, timeoutMs = 20000 }) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const req = https.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || 443,
        path: parsed.pathname + parsed.search,
        method,
        headers,
        timeout: Math.max(1000, timeoutMs),
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try { json = text ? JSON.parse(text) : null; } catch { json = null; }
          resolve({ statusCode: res.statusCode || 0, text, json, headers: res.headers });
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error(`Open Cloud request timed out after ${timeoutMs}ms`)));
    req.on('error', reject);
    if (body !== null && body !== undefined) req.write(body);
    req.end();
  });
}

function getApiKeyFromEnv() {
  const key = String(process.env.ROBLOX_OPEN_CLOUD_API_KEY || '').trim();
  return key || null;
}

function validatePlaceFileBuffer(absPath) {
  const ext = path.extname(absPath).toLowerCase();
  if (ext !== '.rbxl' && ext !== '.rbxlx') {
    return { ok: false, error: `Unsupported place file extension "${ext || '(none)'}". Expected .rbxl or .rbxlx.` };
  }
  const buf = fs.readFileSync(absPath);
  if (buf.length < 8) {
    return { ok: false, error: 'Place file is empty or truncated.' };
  }
  const head = buf.slice(0, 16).toString('latin1');
  if (ext === '.rbxl' && !head.startsWith('<roblox!')) {
    return { ok: false, error: 'Invalid binary .rbxl header (expected "<roblox!").' };
  }
  if (ext === '.rbxlx' && !head.trimStart().startsWith('<roblox')) {
    return { ok: false, error: 'Invalid XML .rbxlx header (expected "<roblox").' };
  }
  return {
    ok: true,
    ext,
    contentType: ext === '.rbxl' ? 'application/octet-stream' : 'application/xml',
    sizeBytes: buf.length,
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    buffer: buf,
  };
}

async function openCloudPublishPlace({
  workspaceRoot,
  universeId,
  placeId,
  filePath,
  versionType = 'Saved',
  execute = false,
  allowUncertified = false,
  releaseAudit = null,
  requestFn = defaultHttpsRequest,
} = {}) {
  const u = validatePositiveId(universeId, 'universeId');
  if (!u.ok) return u;
  const p = validatePositiveId(placeId, 'placeId');
  if (!p.ok) return p;

  const vt = versionType === 'Published' ? 'Published' : (versionType === 'Saved' ? 'Saved' : null);
  if (!vt) return { ok: false, error: 'versionType must be "Saved" or "Published".' };
  if (!filePath || typeof filePath !== 'string') {
    return { ok: false, error: 'filePath is required (.rbxl or .rbxlx).' };
  }

  let targetAbs;
  let relPath;
  try {
    const resolved = resolveSafePath(workspaceRoot || process.cwd(), filePath);
    targetAbs = resolved.targetAbs;
    relPath = resolved.relPath;
  } catch (err) {
    return { ok: false, error: err.message };
  }
  if (!fs.existsSync(targetAbs) || !fs.statSync(targetAbs).isFile()) {
    return { ok: false, error: `Place file not found: ${relPath}` };
  }

  const placeFile = validatePlaceFileBuffer(targetAbs);
  if (!placeFile.ok) return placeFile;

  // Release-gate enforcement when publishing live
  let auditSummary = null;
  if (vt === 'Published' && !allowUncertified) {
    const audit = releaseAudit || verifyReleaseCertificate({
      workspaceRoot: workspaceRoot || process.cwd(),
      allowEmptyScripts: true,
      dualKernel: true,
    });
    auditSummary = {
      status: audit.status,
      failedCount: audit.failedCount,
      digestSha256: audit.digestSha256,
    };
    if (!audit.ok) {
      return {
        ok: false,
        blockedByReleaseGate: true,
        error: 'Blocked Published upload because release audit is REFUTED. Fix failing obligations or pass allowUncertified=true explicitly.',
        releaseAudit: auditSummary,
        failedObligations: (audit.obligations || []).filter((o) => o.status === 'FAIL').map((o) => o.id),
      };
    }
  }

  const endpoint = `https://${OPEN_CLOUD_HOST}/universes/v1/${u.value}/places/${p.value}/versions?versionType=${vt}`;
  const requiredScope = vt === 'Published' ? 'universe:publish' : 'universe-places:write';
  const curlPreview = [
    `curl --location --request POST "${endpoint}"`,
    `  --header "x-api-key: $ROBLOX_OPEN_CLOUD_API_KEY"`,
    `  --header "Content-Type: ${placeFile.contentType}"`,
    `  --data-binary "@${relPath}"`,
  ].join(' \\\n');

  const meta = {
    ok: true,
    dryRun: !execute,
    method: 'POST',
    endpoint,
    versionType: vt,
    requiredScope,
    file: { path: relPath, sizeBytes: placeFile.sizeBytes, sha256: placeFile.sha256, contentType: placeFile.contentType },
    releaseAudit: auditSummary,
    warnings: ['Disable Team Create or expect 409 Conflict when uploading via Place Publishing API.'],
    curlPreview,
  };

  if (!execute) return meta;

  const apiKey = getApiKeyFromEnv();
  if (!apiKey) {
    return {
      ok: false,
      error: 'Missing ROBLOX_OPEN_CLOUD_API_KEY environment variable (fail-closed).',
      requiredScope,
      endpoint,
      curlPreview,
    };
  }

  try {
    const resp = await requestFn({
      method: 'POST',
      url: endpoint,
      headers: {
        'x-api-key': apiKey,
        'Content-Type': placeFile.contentType,
        'Content-Length': String(placeFile.sizeBytes),
      },
      body: placeFile.buffer,
      timeoutMs: 60000,
    });
    const ok = resp.statusCode >= 200 && resp.statusCode < 300;
    return {
      ...meta,
      ok,
      dryRun: false,
      statusCode: resp.statusCode,
      response: resp.json || redactSecret(String(resp.text || '').slice(0, 1000), apiKey),
    };
  } catch (err) {
    return { ok: false, dryRun: false, endpoint, error: redactSecret(err.message, apiKey) };
  }
}

async function openCloudLuauExecute({
  universeId,
  placeId,
  versionId = null,
  script,
  timeoutSeconds = 60,
  pollIntervalMs = 1500,
  execute = false,
  requestFn = defaultHttpsRequest,
} = {}) {
  const u = validatePositiveId(universeId, 'universeId');
  if (!u.ok) return u;
  const p = validatePositiveId(placeId, 'placeId');
  if (!p.ok) return p;
  if (typeof script !== 'string' || !script.trim()) {
    return { ok: false, error: 'script must be a non-empty Luau string.' };
  }
  const v = versionId ? validatePositiveId(versionId, 'versionId') : { ok: true, value: null };
  if (!v.ok) return v;

  const timeoutSec = Math.floor(Number(timeoutSeconds));
  if (!Number.isFinite(timeoutSec) || timeoutSec < 1 || timeoutSec > 300) {
    return { ok: false, error: 'timeoutSeconds must be between 1 and 300 (Open Cloud v2 Luau Execution limit is 5 minutes).' };
  }

  const analysis = analyzeLuau(script, { scriptType: 'Script' });
  if (!analysis.ok) {
    return {
      ok: false,
      error: 'Luau script failed static pre-flight check before Open Cloud execution.',
      validation: analysis,
    };
  }

  const basePath = v.value
    ? `/cloud/v2/universes/${u.value}/places/${p.value}/versions/${v.value}/luau-execution-session-tasks`
    : `/cloud/v2/universes/${u.value}/places/${p.value}/luau-execution-session-tasks`;
  const endpoint = `https://${OPEN_CLOUD_HOST}${basePath}`;
  const requiredScope = 'luau-execution-sessions:write';
  const payload = JSON.stringify({ script, timeout: `${timeoutSec}s` });

  const meta = {
    ok: true,
    dryRun: !execute,
    method: 'POST',
    endpoint,
    requiredScope,
    timeoutSeconds: timeoutSec,
    validation: { valid: analysis.valid, counts: analysis.counts },
    limits: { maxDurationSeconds: 300, maxConcurrentPerPlace: 10 },
  };

  if (!execute) return meta;

  const apiKey = getApiKeyFromEnv();
  if (!apiKey) {
    return {
      ok: false,
      error: 'Missing ROBLOX_OPEN_CLOUD_API_KEY environment variable (fail-closed).',
      requiredScope,
      endpoint,
    };
  }

  try {
    const createResp = await requestFn({
      method: 'POST',
      url: endpoint,
      headers: {
        'x-api-key': apiKey,
        'Content-Type': 'application/json',
        'Content-Length': String(Buffer.byteLength(payload)),
      },
      body: payload,
      timeoutMs: 25000,
    });
    if (createResp.statusCode < 200 || createResp.statusCode >= 300) {
      return {
        ...meta,
        ok: false,
        dryRun: false,
        statusCode: createResp.statusCode,
        response: createResp.json || redactSecret(String(createResp.text || '').slice(0, 1000), apiKey),
      };
    }

    let task = createResp.json || {};
    const taskPath = task.path || null;
    const deadline = Date.now() + timeoutSec * 1000;
    const interval = Math.max(20, Math.min(10000, Number(pollIntervalMs) || 1500));

    while (taskPath && !['COMPLETE', 'FAILED', 'CANCELLED'].includes(task.state) && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, interval));
      const pollResp = await requestFn({
        method: 'GET',
        url: `https://${OPEN_CLOUD_HOST}/cloud/v2/${taskPath.replace(/^\/+/, '')}`,
        headers: { 'x-api-key': apiKey },
        timeoutMs: 15000,
      });
      if (pollResp.json) task = pollResp.json;
      if (pollResp.statusCode >= 400) break;
    }

    let logs = null;
    if (taskPath) {
      const logResp = await requestFn({
        method: 'GET',
        url: `https://${OPEN_CLOUD_HOST}/cloud/v2/${taskPath.replace(/^\/+/, '')}/logs`,
        headers: { 'x-api-key': apiKey },
        timeoutMs: 15000,
      });
      logs = logResp.json || redactSecret(String(logResp.text || '').slice(0, 2000), apiKey);
    }

    return {
      ...meta,
      ok: task.state !== 'FAILED' && task.state !== 'CANCELLED',
      dryRun: false,
      task,
      logs,
    };
  } catch (err) {
    return { ok: false, dryRun: false, endpoint, error: redactSecret(err.message, apiKey) };
  }
}

async function openCloudLiveOps({
  action,
  universeId,
  topic = null,
  message = null,
  patch = null,
  dataStoreName = null,
  entryKey = null,
  execute = false,
  requestFn = defaultHttpsRequest,
} = {}) {
  const u = validatePositiveId(universeId, 'universeId');
  if (!u.ok) return u;

  let method = 'GET';
  let endpoint = '';
  let requiredScope = '';
  let bodyObj = null;

  switch (action) {
    case 'universe_get':
      method = 'GET';
      endpoint = `https://${OPEN_CLOUD_HOST}/cloud/v2/universes/${u.value}`;
      requiredScope = 'universe:read';
      break;
    case 'universe_update':
      if (!patch || typeof patch !== 'object') {
        return { ok: false, error: 'patch object is required for universe_update.' };
      }
      method = 'PATCH';
      endpoint = `https://${OPEN_CLOUD_HOST}/cloud/v2/universes/${u.value}`;
      requiredScope = 'universe:write';
      bodyObj = patch;
      break;
    case 'restart_servers':
      method = 'POST';
      endpoint = `https://${OPEN_CLOUD_HOST}/cloud/v2/universes/${u.value}:restartServers`;
      requiredScope = 'universe:write';
      bodyObj = {};
      break;
    case 'messaging_publish': {
      const t = String(topic || '').trim();
      if (!t || t.length > 80) {
        return { ok: false, error: 'MessagingService topic must be 1..80 characters.' };
      }
      const msgStr = typeof message === 'string' ? message : JSON.stringify(message ?? '');
      const byteLen = Buffer.byteLength(msgStr, 'utf8');
      if (byteLen > 1024) {
        return { ok: false, error: `MessagingService message exceeds 1024 bytes (got ${byteLen} bytes).` };
      }
      method = 'POST';
      endpoint = `https://${OPEN_CLOUD_HOST}/cloud/v2/universes/${u.value}:publishMessage`;
      requiredScope = 'universe-messaging-service:publish';
      bodyObj = { topic: t, message: msgStr };
      break;
    }
    case 'developer_products_list':
      method = 'GET';
      endpoint = `https://${OPEN_CLOUD_HOST}/developer-products/v2/universes/${u.value}/developer-products`;
      requiredScope = 'developer-product:read';
      break;
    case 'datastore_entry_get':
      if (!dataStoreName || !entryKey) {
        return { ok: false, error: 'dataStoreName and entryKey are required for datastore_entry_get.' };
      }
      method = 'GET';
      endpoint = `https://${OPEN_CLOUD_HOST}/cloud/v2/universes/${u.value}/data-stores/${encodeURIComponent(String(dataStoreName))}/entries/${encodeURIComponent(String(entryKey))}`;
      requiredScope = 'universe-datastores.objects:read';
      break;
    default:
      return { ok: false, error: `Unsupported Open Cloud LiveOps action: ${String(action)}` };
  }

  const meta = {
    ok: true,
    dryRun: !execute,
    action,
    method,
    endpoint,
    requiredScope,
    ...(bodyObj !== null ? { bodyPreview: bodyObj } : {}),
  };
  if (!execute) return meta;

  const apiKey = getApiKeyFromEnv();
  if (!apiKey) {
    return {
      ok: false,
      error: 'Missing ROBLOX_OPEN_CLOUD_API_KEY environment variable (fail-closed).',
      action,
      requiredScope,
      endpoint,
    };
  }

  const payload = bodyObj !== null ? JSON.stringify(bodyObj) : null;
  const headers = { 'x-api-key': apiKey };
  if (payload !== null) {
    headers['Content-Type'] = 'application/json';
    headers['Content-Length'] = String(Buffer.byteLength(payload));
  }

  try {
    const resp = await requestFn({ method, url: endpoint, headers, body: payload, timeoutMs: 25000 });
    const ok = resp.statusCode >= 200 && resp.statusCode < 300;
    return {
      ...meta,
      ok,
      dryRun: false,
      statusCode: resp.statusCode,
      response: resp.json || redactSecret(String(resp.text || '').slice(0, 1500), apiKey),
    };
  } catch (err) {
    return { ok: false, dryRun: false, action, endpoint, error: redactSecret(err.message, apiKey) };
  }
}

module.exports = {
  openCloudPublishPlace,
  openCloudLuauExecute,
  openCloudLiveOps,
  validatePlaceFileBuffer,
};
