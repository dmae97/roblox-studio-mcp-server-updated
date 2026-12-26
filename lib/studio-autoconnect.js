'use strict';

const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { execFileSync, spawn } = require('child_process');
const {
  makeObligation,
  finalizeCertificate,
  sha256Hex,
} = require('./formal-verifier');
const { validatePlaceFileBuffer } = require('./open-cloud');
const { buildDddBootstrapPlace } = require('./rbxlx-bootstrap');
const {
  independentClassifyProcess,
  independentCheckAutoConnectWitness,
} = require('./autoconnect-independent-checker');
const { independentCheckPluginDeploy } = require('./onboarding-independent-checker');
const { detectRobloxPluginDirs, installStudioPlugin } = require('../setup');

const PLUGIN_SRC = path.join(__dirname, '..', 'plugin', 'RobloxStudioMCP.lua');
const REPO_ROOT = path.join(__dirname, '..');

const AUTOCONNECT_CHALLENGE_SPEC = Object.freeze({
  schema: 'roblox-autoconnect-challenge/v1',
  nonDestructiveDefault: true,
  requirePingWitnessForConnected: true,
  excludeHelperProcesses: true,
  backoffFactor: 1.61803398875,
  backoffBaseMs: 250,
  backoffCapMs: 2500,
  maxTransitions: 48,
});

const DFA_VALID_STATES = new Set([
  'INIT',
  'SCAN_PIDS',
  'CHECK_PLUGIN',
  'INSPECT_STUDIO_LOG',
  'BOOTSTRAP_BRIDGE',
  'BOOTSTRAP_PLACE',
  'OPEN_STUDIO_PLACE',
  'PROBE_BRIDGE',
  'WAIT_HANDSHAKE',
  'VERIFY_PING',
  'CONNECTED_VERIFIED',
  'STALE_STUDIO_PID_PRE_PLUGIN',
  'STUDIO_ON_START_PAGE',
  'PLUGIN_HTTP_DENIED',
  'PLUGIN_LOAD_ERROR',
  'PLUGIN_MISSING',
  'BRIDGE_UNREACHABLE',
  'STUDIO_NOT_RUNNING',
  'HTTP_HANDSHAKE_PENDING',
]);

const DFA_TERMINAL_STATES = new Set([
  'CONNECTED_VERIFIED',
  'STALE_STUDIO_PID_PRE_PLUGIN',
  'STUDIO_ON_START_PAGE',
  'PLUGIN_HTTP_DENIED',
  'PLUGIN_LOAD_ERROR',
  'PLUGIN_MISSING',
  'BRIDGE_UNREACHABLE',
  'STUDIO_NOT_RUNNING',
  'HTTP_HANDSHAKE_PENDING',
]);

const DFA_TRANSITIONS = {
  INIT: new Set(['SCAN_PIDS']),
  SCAN_PIDS: new Set(['CHECK_PLUGIN']),
  CHECK_PLUGIN: new Set(['INSPECT_STUDIO_LOG', 'PROBE_BRIDGE']),
  INSPECT_STUDIO_LOG: new Set([
    'PROBE_BRIDGE',
    'BOOTSTRAP_BRIDGE',
    'BOOTSTRAP_PLACE',
    'OPEN_STUDIO_PLACE',
  ]),
  BOOTSTRAP_BRIDGE: new Set(['PROBE_BRIDGE', 'BRIDGE_UNREACHABLE']),
  BOOTSTRAP_PLACE: new Set(['OPEN_STUDIO_PLACE', 'PROBE_BRIDGE']),
  OPEN_STUDIO_PLACE: new Set(['SCAN_PIDS', 'WAIT_HANDSHAKE', 'PROBE_BRIDGE']),
  PROBE_BRIDGE: new Set([
    'VERIFY_PING',
    'WAIT_HANDSHAKE',
    'BOOTSTRAP_BRIDGE',
    'BOOTSTRAP_PLACE',
    'OPEN_STUDIO_PLACE',
    'BRIDGE_UNREACHABLE',
    'STUDIO_NOT_RUNNING',
    'PLUGIN_MISSING',
    'STUDIO_ON_START_PAGE',
    'PLUGIN_HTTP_DENIED',
    'PLUGIN_LOAD_ERROR',
    'STALE_STUDIO_PID_PRE_PLUGIN',
    'HTTP_HANDSHAKE_PENDING',
  ]),
  WAIT_HANDSHAKE: new Set(['PROBE_BRIDGE']),
  VERIFY_PING: new Set([
    'CONNECTED_VERIFIED',
    'WAIT_HANDSHAKE',
    'HTTP_HANDSHAKE_PENDING',
    'STUDIO_ON_START_PAGE',
    'PLUGIN_HTTP_DENIED',
    'PLUGIN_LOAD_ERROR',
    'STALE_STUDIO_PID_PRE_PLUGIN',
    'PLUGIN_MISSING',
    'STUDIO_NOT_RUNNING',
  ]),
};

const STUDIO_MAIN_BASENAMES = new Set([
  'robloxstudio',
  'robloxstudiobeta',
  'robloxstudio.exe',
  'robloxstudiobeta.exe',
]);

const HELPER_PATTERNS = [
  'robloxcrashhandler',
  'robloxstudioinstaller',
  'robloxstudiolauncher',
  'robloxplayer',
  'crashpad',
  'webview',
  'cefhelper',
  'robloxstudioappex',
];

const SHELL_WRAPPERS = new Set([
  'sh', 'bash', 'zsh', 'grep', 'rg', 'pgrep', 'cmd.exe', 'powershell.exe', 'pwsh',
]);

const RUNTIME_NODE_BINS = new Set(['node', 'node.exe', 'bun', 'bun.exe']);

// --- 1. Pure Process Parsing & Classification ---

function parseElapsedTimeSec(etimeStr) {
  const s = String(etimeStr || '').trim();
  if (!s) return null;
  let days = 0;
  let rest = s;
  const dashIdx = s.indexOf('-');
  if (dashIdx !== -1) {
    const dStr = s.slice(0, dashIdx);
    if (!/^\d+$/.test(dStr)) return null;
    days = Number(dStr);
    rest = s.slice(dashIdx + 1);
  }
  const parts = rest.split(':');
  if (parts.length < 1 || parts.length > 3 || !parts.every((p) => /^\d+$/.test(p))) {
    return null;
  }
  const nums = parts.map(Number);
  let hours = 0;
  let mins = 0;
  let secs = 0;
  if (nums.length === 1) {
    secs = nums[0];
  } else if (nums.length === 2) {
    mins = nums[0];
    secs = nums[1];
  } else {
    hours = nums[0];
    mins = nums[1];
    secs = nums[2];
  }
  return ((days * 24 + hours) * 60 + mins) * 60 + secs;
}

function extractExecutablePath(argsStr) {
  const s = String(argsStr || '').trim();
  if (!s) return '';
  if (s.startsWith('"')) {
    const closeIdx = s.indexOf('"', 1);
    if (closeIdx > 1) return s.slice(1, closeIdx);
  }
  const macAppMatch = /^(.+?\.app\/Contents\/MacOS\/[^\s]+)/i.exec(s);
  if (macAppMatch) return macAppMatch[1];
  const winExeMatch = /^([A-Za-z]:\\.+?\.exe)(?=\s|$)/i.exec(s);
  if (winExeMatch) return winExeMatch[1];
  const wsIdx = s.search(/\s/);
  return wsIdx === -1 ? s : s.slice(0, wsIdx);
}

function getExecutableBasename(exePath) {
  const normalized = String(exePath || '').trim().replace(/\\/g, '/');
  if (!normalized) return '';
  const idx = normalized.lastIndexOf('/');
  return (idx === -1 ? normalized : normalized.slice(idx + 1)).toLowerCase();
}

function classifyProcessEntry(entry) {
  const args = String((entry && entry.args) || '').trim();
  const executable = String((entry && entry.executable) || extractExecutablePath(args)).trim();
  const executableName = getExecutableBasename(executable);
  const argsLower = args.toLowerCase();
  const exeLower = executable.toLowerCase();

  let role = 'unrelated';
  if (executableName && !SHELL_WRAPPERS.has(executableName)) {
    if (RUNTIME_NODE_BINS.has(executableName)) {
      const isSelfScript =
        argsLower.includes('studio-autoconnect') ||
        argsLower.includes('sync-ddd-to-studio') ||
        /\s--test\b/.test(argsLower) ||
        /\s-e\s/.test(argsLower);
      const isBridge =
        /\bindex\.js\b/.test(argsLower) ||
        /\broblox-studio-mcp\b/.test(argsLower);
      if (isBridge && !isSelfScript) {
        role = 'mcp_bridge';
      }
    } else {
      const hasHelperFlag = argsLower.includes('--type=') || argsLower.includes('crashhandler') || argsLower.includes('crashpad');
      const isHelperName = HELPER_PATTERNS.some((p) => executableName.includes(p));
      const isRobloxExe = exeLower.includes('roblox') || executableName.includes('roblox');
      if (STUDIO_MAIN_BASENAMES.has(executableName)) {
        role = hasHelperFlag ? 'roblox_studio_helper' : 'roblox_studio_main';
      } else if (isHelperName || (isRobloxExe && hasHelperFlag)) {
        role = 'roblox_studio_helper';
      }
    }
  }

  return {
    ...entry,
    executable,
    executableName,
    args,
    role,
  };
}

function parsePsOutput(stdout, snapshotTimeMs = Date.now()) {
  const lines = String(stdout || '').split(/\r?\n/);
  const processes = [];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const m = /^(\d+)\s+(\d+)\s+(\S+)\s+(\d+)\s+(.*)$/.exec(line);
    if (!m) continue;
    const pid = Number(m[1]);
    const ppid = Number(m[2]);
    const elapsedSec = parseElapsedTimeSec(m[3]);
    const rssKb = Number(m[4]);
    const args = m[5].trim();
    if (!Number.isInteger(pid) || pid <= 0) continue;
    const startedAtMs = elapsedSec !== null ? snapshotTimeMs - elapsedSec * 1000 : null;
    processes.push(classifyProcessEntry({
      pid,
      ppid,
      elapsedSec,
      startedAtMs,
      rssKb,
      args,
    }));
  }
  return processes;
}

function parseWindowsProcessJson(jsonText, snapshotTimeMs = Date.now()) {
  let rows = [];
  try {
    const parsed = JSON.parse(String(jsonText || '[]'));
    rows = Array.isArray(parsed) ? parsed : (parsed ? [parsed] : []);
  } catch {
    return [];
  }
  const processes = [];
  for (const row of rows) {
    const pid = Number(row && row.ProcessId);
    const ppid = Number(row && row.ParentProcessId) || 0;
    if (!Number.isInteger(pid) || pid <= 0) continue;
    const rssKb = Math.round((Number(row && row.WorkingSetSize) || 0) / 1024);
    const executable = String((row && (row.ExecutablePath || row.Name)) || '').trim();
    const args = String((row && row.CommandLine) || executable).trim();
    let startedAtMs = null;
    let elapsedSec = null;
    if (row && row.CreationDate) {
      const ms = Date.parse(String(row.CreationDate));
      if (Number.isFinite(ms)) {
        startedAtMs = ms;
        elapsedSec = Math.max(0, Math.floor((snapshotTimeMs - ms) / 1000));
      }
    }
    processes.push(classifyProcessEntry({
      pid,
      ppid,
      elapsedSec,
      startedAtMs,
      rssKb,
      executable,
      args,
    }));
  }
  return processes;
}

function selectPrimaryStudioProcess(studioMains, targetPidOverride = null) {
  if (!Array.isArray(studioMains) || studioMains.length === 0) return null;
  if (Number.isInteger(targetPidOverride) && targetPidOverride > 0) {
    const found = studioMains.find((p) => p.pid === targetPidOverride);
    if (found) return found;
  }
  return [...studioMains].sort((a, b) => (Number(b.rssKb) || 0) - (Number(a.rssKb) || 0) || a.pid - b.pid)[0];
}

function buildBackoffSchedule(waitMs, {
  baseMs = AUTOCONNECT_CHALLENGE_SPEC.backoffBaseMs,
  capMs = AUTOCONNECT_CHALLENGE_SPEC.backoffCapMs,
  factor = AUTOCONNECT_CHALLENGE_SPEC.backoffFactor,
} = {}) {
  const budget = Math.max(0, Math.floor(Number(waitMs) || 0));
  if (budget === 0) return [];
  const schedule = [];
  let remaining = budget;
  let current = baseMs;
  while (remaining > 0 && schedule.length < 12) {
    const step = Math.min(remaining, Math.min(capMs, Math.round(current)));
    if (step <= 0) break;
    schedule.push(step);
    remaining -= step;
    current = Math.min(capMs, current * factor);
  }
  return schedule;
}

// --- 2. OS & Bridge Boundary Adapters ---

function collectOsProcesses({
  platform = process.platform,
  execFileSyncFn = execFileSync,
  nowMs = Date.now(),
} = {}) {
  try {
    if (platform === 'win32') {
      const psCmd = 'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,ExecutablePath,CommandLine,WorkingSetSize,CreationDate | ConvertTo-Json -Compress';
      const out = execFileSyncFn('powershell.exe', ['-NoProfile', '-Command', psCmd], {
        encoding: 'utf8',
        timeout: 5000,
        maxBuffer: 8 * 1024 * 1024,
      });
      return {
        ok: true,
        platform,
        snapshotTimeMs: nowMs,
        processes: parseWindowsProcessJson(out, nowMs),
        sandboxBlocked: false,
        error: null,
      };
    }
    const out = execFileSyncFn('ps', ['-axo', 'pid=,ppid=,etime=,rss=,args='], {
      encoding: 'utf8',
      timeout: 5000,
      maxBuffer: 8 * 1024 * 1024,
    });
    return {
      ok: true,
      platform,
      snapshotTimeMs: nowMs,
      processes: parsePsOutput(out, nowMs),
      sandboxBlocked: false,
      error: null,
    };
  } catch (err) {
    const msg = String((err && err.stderr) || (err && err.message) || err);
    const sandboxBlocked = /EPERM|operation not permitted/i.test(msg);
    return {
      ok: false,
      platform,
      snapshotTimeMs: nowMs,
      processes: [],
      sandboxBlocked,
      error: msg.trim(),
    };
  }
}

function detectListeningBridgePid(port, { execFileSyncFn = execFileSync } = {}) {
  if (process.platform === 'win32') return null;
  try {
    const out = execFileSyncFn('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fp'], {
      encoding: 'utf8',
      timeout: 3000,
    });
    const m = /^p(\d+)$/m.exec(String(out || ''));
    return m ? Number(m[1]) : null;
  } catch {
    return null;
  }
}

function fileSha256(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function findLuauLineCommentStart(line) {
  let inQuote = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuote) {
      if (ch === '\\') i++;
      else if (ch === inQuote) inQuote = null;
      continue;
    }
    if (ch === '"' || ch === "'") inQuote = ch;
    else if (ch === '-' && line[i + 1] === '-') return i;
  }
  return -1;
}

function detectLuauAmbiguousParenSyntax(source) {
  const lines = String(source || '').split(/\r?\n/);
  const nonExprEnd = /(?:^$|;\s*$|\b(?:then|do|else|repeat|end|return|local|function)\s*$|\)\s*->\s*[^\s]+\s*$|\bfunction\s*\([^)]*\)\s*(?::\s*[^\s]+)?\s*$|[({\[,=+\-*\/%^#.:]\s*$)/;
  const issues = [];
  for (let i = 1; i < lines.length; i++) {
    if (/^\s*\(/.test(lines[i])) {
      let j = i - 1;
      while (j >= 0 && (/^\s*$/.test(lines[j]) || /^\s*--/.test(lines[j]))) j--;
      const rawPrev = j >= 0 ? lines[j] : '';
      const cIdx = findLuauLineCommentStart(rawPrev);
      const prev = (cIdx === -1 ? rawPrev : rawPrev.slice(0, cIdx)).trim();
      if (!nonExprEnd.test(prev)) {
        issues.push({
          line: i + 1,
          prevLine: j + 1,
          prevText: prev,
          text: lines[i].trim(),
        });
      }
    }
  }
  return issues;
}

const AUTOCONNECT_TELEMETRY_TRANSFORMS = [
  {
    from: 'return "http://127.0.0.1:" .. tostring(getPort())',
    to: 'return "http://localhost:" .. tostring(getPort())',
    reason: 'loopback_hostname_compat',
  },
  {
    from: 'local okConn = pcall(function()',
    to: 'local okConn, connErr = pcall(function()',
    reason: 'autoconnect_diagnostic_telemetry',
  },
  {
    from: 'setLog("Start the MCP server (node index.js) on port " .. tostring(getPort()) .. ".")',
    to: 'warn("[RobloxStudioMCP] connect failed (" .. baseUrl() .. "): " .. tostring(connErr)); setLog("Start the MCP server (node index.js) on port " .. tostring(getPort()) .. ".")',
    reason: 'autoconnect_diagnostic_telemetry',
  },
  {
    from: 'setLog("Waiting for local MCP server... (" .. tostring(if okReq then resp.StatusCode else resp) .. ")")',
    to: 'if retryDelay == 0.5 then warn("[RobloxStudioMCP] poll failed (" .. url .. "): " .. tostring(if okReq then (tostring(resp.StatusCode) .. " " .. tostring(resp.StatusMessage or "")) else resp)) end; setLog("Waiting for local MCP server... (" .. tostring(if okReq then resp.StatusCode else resp) .. ")")',
    reason: 'autoconnect_diagnostic_telemetry',
  },
  {
    from: 'if plugin:GetSetting("McpAutoConnect") ~= false then',
    to: 'warn("[RobloxStudioMCP] boot McpAutoConnect=" .. tostring(plugin:GetSetting("McpAutoConnect")) .. " port=" .. tostring(getPort())); if plugin:GetSetting("McpAutoConnect") ~= false then',
    reason: 'autoconnect_diagnostic_telemetry',
  },
];

function preparePluginSourceForStudio(rawSource) {
  const sourceStr = String(rawSource ?? '');
  const sourceSha256 = crypto.createHash('sha256').update(sourceStr, 'utf8').digest('hex');
  const issues = detectLuauAmbiguousParenSyntax(sourceStr);
  const lines = sourceStr.split(/\r?\n/);
  const appliedFixes = [];
  const fixedLineSet = new Set();

  for (const issue of issues) {
    const idx = issue.prevLine - 1;
    if (idx < 0 || idx >= lines.length || fixedLineSet.has(issue.prevLine)) continue;
    const orig = lines[idx];
    const cIdx = findLuauLineCommentStart(orig);
    const codePart = cIdx === -1 ? orig : orig.slice(0, cIdx);
    const tailPart = cIdx === -1 ? '' : orig.slice(cIdx);
    const trimmedRight = codePart.replace(/[ \t]+$/, '');
    const wsAfter = codePart.slice(trimmedRight.length);
    if (trimmedRight.endsWith(';')) continue;
    lines[idx] = `${trimmedRight};${wsAfter}${tailPart}`;
    fixedLineSet.add(issue.prevLine);
    appliedFixes.push({
      line: issue.prevLine,
      nextLine: issue.line,
      reason: 'luau_ambiguous_paren_disambiguation',
    });
  }

  for (let idx = 0; idx < lines.length; idx++) {
    const lineNum = idx + 1;
    if (fixedLineSet.has(lineNum)) continue;
    const orig = lines[idx];
    const lead = (/^[ \t]*/.exec(orig) || [''])[0];
    const body = orig.slice(lead.length);
    for (const tf of AUTOCONNECT_TELEMETRY_TRANSFORMS) {
      if (body === tf.from) {
        lines[idx] = lead + tf.to;
        fixedLineSet.add(lineNum);
        appliedFixes.push({
          line: lineNum,
          reason: tf.reason,
        });
        break;
      }
    }
  }

  const deployedCode = lines.join('\n');
  const deployedSha256 = crypto.createHash('sha256').update(deployedCode, 'utf8').digest('hex');
  const remainingIssues = detectLuauAmbiguousParenSyntax(deployedCode);
  const independentCheck = independentCheckPluginDeploy({
    rawSource: sourceStr,
    deployedSource: deployedCode,
    appliedFixes,
  });

  return {
    ok: remainingIssues.length === 0 && independentCheck.ok,
    code: deployedCode,
    sourceSha256,
    deployedSha256,
    appliedFixes,
    remainingIssues,
    independentCheck,
  };
}

function writeFileAtomic(filePath, content) {
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  try {
    fs.writeFileSync(tmpPath, content, 'utf8');
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    if (fs.existsSync(tmpPath)) {
      try { fs.unlinkSync(tmpPath); } catch {}
    }
    throw err;
  }
}

function deploySafeStudioPlugin({
  pluginSrc = PLUGIN_SRC,
  pluginDirs = null,
  installIfMissing = false,
  safeDeploy = true,
} = {}) {
  return inspectPluginStatus({ pluginSrc, pluginDirs, installIfMissing, safeDeploy });
}

function inspectPluginStatus({
  pluginSrc = PLUGIN_SRC,
  pluginDirs = null,
  installIfMissing = false,
  safeDeploy = true,
} = {}) {
  if (!fs.existsSync(pluginSrc)) {
    return {
      installed: false,
      upToDate: false,
      updatedNow: false,
      pluginPaths: [],
      installedMtimeMs: null,
      syntaxIssues: [],
      upstreamSyntaxIssues: [],
      appliedSyntaxFixes: [],
      error: `Missing plugin source: ${pluginSrc}`,
    };
  }
  const srcText = fs.readFileSync(pluginSrc, 'utf8');
  const upstreamSyntaxIssues = detectLuauAmbiguousParenSyntax(srcText);
  const prepared = safeDeploy
    ? preparePluginSourceForStudio(srcText)
    : {
        ok: upstreamSyntaxIssues.length === 0,
        code: srcText,
        sourceSha256: fileSha256(pluginSrc),
        deployedSha256: fileSha256(pluginSrc),
        appliedFixes: [],
        remainingIssues: upstreamSyntaxIssues,
        independentCheck: { ok: upstreamSyntaxIssues.length === 0, failures: [] },
      };

  const targetHash = prepared.deployedSha256;
  const dirs = Array.isArray(pluginDirs) ? pluginDirs : detectRobloxPluginDirs();
  if (dirs.length === 0) {
    return {
      installed: false,
      upToDate: false,
      updatedNow: false,
      pluginPaths: [],
      installedMtimeMs: null,
      sourceSha256: prepared.sourceSha256,
      deployedSha256: targetHash,
      syntaxIssues: prepared.remainingIssues,
      upstreamSyntaxIssues,
      appliedSyntaxFixes: prepared.appliedFixes,
      error: 'No Roblox Studio Plugins directory detected.',
    };
  }

  let installed = true;
  let upToDate = true;
  let updatedNow = false;
  let latestMtimeMs = null;
  const pluginPaths = [];

  for (const dir of dirs) {
    const dest = path.join(dir, 'RobloxStudioMCP.lua');
    pluginPaths.push(dest);
    if (!fs.existsSync(dest)) {
      installed = false;
      upToDate = false;
      continue;
    }
    const stat = fs.statSync(dest);
    if (latestMtimeMs === null || stat.mtimeMs > latestMtimeMs) {
      latestMtimeMs = stat.mtimeMs;
    }
    if (fileSha256(dest) !== targetHash) {
      upToDate = false;
    }
  }

  if ((!installed || !upToDate) && installIfMissing) {
    try {
      if (safeDeploy && !prepared.ok) {
        return {
          installed,
          upToDate,
          updatedNow: false,
          pluginPaths,
          installedMtimeMs: latestMtimeMs,
          sourceSha256: prepared.sourceSha256,
          deployedSha256: targetHash,
          syntaxIssues: prepared.remainingIssues,
          upstreamSyntaxIssues,
          appliedSyntaxFixes: prepared.appliedFixes,
          error: `Safe plugin deploy verification failed: ${JSON.stringify(prepared.independentCheck.failures)}`,
        };
      }
      if (safeDeploy) {
        for (const dir of dirs) {
          fs.mkdirSync(dir, { recursive: true });
          const dest = path.join(dir, 'RobloxStudioMCP.lua');
          writeFileAtomic(dest, prepared.code);
        }
        installed = true;
        upToDate = true;
        updatedNow = true;
      } else {
        const res = installStudioPlugin();
        if (res && res.installed) {
          installed = true;
          upToDate = true;
          updatedNow = true;
        }
      }
      latestMtimeMs = null;
      for (const p of pluginPaths) {
        if (fs.existsSync(p)) {
          const mt = fs.statSync(p).mtimeMs;
          if (latestMtimeMs === null || mt > latestMtimeMs) latestMtimeMs = mt;
        }
      }
    } catch (err) {
      return {
        installed,
        upToDate,
        updatedNow: false,
        pluginPaths,
        installedMtimeMs: latestMtimeMs,
        sourceSha256: prepared.sourceSha256,
        deployedSha256: targetHash,
        syntaxIssues: prepared.remainingIssues,
        upstreamSyntaxIssues,
        appliedSyntaxFixes: prepared.appliedFixes,
        error: err.message,
      };
    }
  }

  return {
    installed,
    upToDate,
    updatedNow,
    pluginPaths,
    installedMtimeMs: latestMtimeMs,
    sourceSha256: prepared.sourceSha256,
    deployedSha256: targetHash,
    syntaxIssues: prepared.remainingIssues,
    upstreamSyntaxIssues,
    appliedSyntaxFixes: prepared.appliedFixes,
  };
}

function probeBridgeHttp(port, { timeoutMs = 4000, ping = true } = {}) {
  return new Promise((resolve) => {
    const payload = JSON.stringify({ ping: Boolean(ping) });
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method: 'POST',
        path: '/bridge/refresh',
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
            json = {};
          }
          resolve({
            reachable: res.statusCode === 200,
            statusCode: res.statusCode || 0,
            bridgeState: json.bridgeState || 'unknown',
            studioConnected: Boolean(json.studioConnected),
            pingOk: Boolean(json.pingOk),
            pingMs: typeof json.pingMs === 'number' ? json.pingMs : null,
            studioInfo: json.studioInfo || null,
            error: null,
          });
        });
      }
    );
    req.on('timeout', () => {
      req.destroy();
      resolve({
        reachable: false,
        statusCode: 0,
        bridgeState: 'timeout',
        studioConnected: false,
        pingOk: false,
        pingMs: null,
        studioInfo: null,
        error: `Bridge probe timed out after ${timeoutMs}ms`,
      });
    });
    req.on('error', (err) => {
      resolve({
        reachable: false,
        statusCode: 0,
        bridgeState: 'unreachable',
        studioConnected: false,
        pingOk: false,
        pingMs: null,
        studioInfo: null,
        error: err.message,
      });
    });
    req.write(payload);
    req.end();
  });
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// --- 2b. Studio Log Forensics & Zero-Touch Bootstrap Adapters ---

function parseLogFilenameTimestampMs(filename) {
  const m = /_(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z_Studio_/i.exec(String(filename || ''));
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]));
}

function parseStudioLogContent(logText) {
  const text = String(logText || '');
  const lines = text.split(/\r?\n/);
  let firstTimestampMs = null;
  let lastTimestampMs = null;
  let logPid = null;
  let hasStandalone = false;
  let editPlaceCount = 0;
  let fallbackEditTag = false;
  let editClosedCount = 0;
  let exited = false;
  let mcpPluginLoaded = false;
  let httpDenied = false;
  let hasPluginError = false;
  let lastPluginErrorMs = null;
  const pluginErrors = [];
  const mcpDiagnosticLines = [];
  const sampleLines = [];
  let sawStandaloneSample = false;
  let sawPluginSample = false;
  let sawPluginErrSample = false;
  let sawHttpSample = false;
  let sawExitSample = false;
  let sawPidSample = false;
  let fallbackEditLine = null;

  const isoRe = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)/;
  const standaloneRe = /StandaloneDataModel|dm=Standalone|StartPageOpenTime|gst 'Standalone'/i;
  const editOpenRe = /PlaceManager::createAndShowIDEDoc with task EditPlace/;
  const editFallbackRe = /\[dm=Edit\b/;
  const editCloseRe = /Unloading all plugins and shutting down plugin manager for datamodel Edit|Unloading \d+ plugin\(s\) in datamodel StudioGameStateType_Edit/;
  const exitRe = /About to exit the application, doing cleanup\.|Destructing UIThreadNotifier for process|About to close app, cleaning up child processes/i;
  const pluginRe = /RobloxStudioMCP\.lua|user_RobloxStudioMCP|Running plugin [^\n]*RobloxStudioMCP|loadPlugin [^\n]*RobloxStudioMCP/i;
  const diagRe = /\[RobloxStudioMCP\]/;
  const httpDenyRe = /Http requests are not enabled|HttpService is not allowed|RequestAsync[^\n]*(?:denied|not allowed|blocked)|HttpEnabled\s*=\s*false|\[RobloxStudioMCP\][^\n]*(?:connect failed|poll failed)[^\n]*(?:not allowed|denied|permission|Trust check)/i;
  const pidRe = /process '(\d+)'/;
  const errRe = /error|exception|failed|ambiguous syntax/i;

  for (const line of lines) {
    if (!line) continue;
    let lineMs = null;
    const tm = isoRe.exec(line);
    if (tm) {
      const ms = Date.parse(tm[1]);
      if (Number.isFinite(ms)) {
        lineMs = ms;
        if (firstTimestampMs === null) firstTimestampMs = ms;
        lastTimestampMs = ms;
      }
    }
    let keep = false;
    if (logPid === null) {
      const pm = pidRe.exec(line);
      if (pm) {
        logPid = Number(pm[1]);
        if (!sawPidSample) { sawPidSample = true; keep = true; }
      }
    }
    if (standaloneRe.test(line)) {
      hasStandalone = true;
      if (!sawStandaloneSample) { sawStandaloneSample = true; keep = true; }
    }
    if (editOpenRe.test(line)) {
      editPlaceCount++;
      keep = true;
    } else if (!fallbackEditTag && editFallbackRe.test(line)) {
      fallbackEditTag = true;
      fallbackEditLine = line;
    }
    if (editCloseRe.test(line)) {
      editClosedCount++;
      keep = true;
    }
    if (exitRe.test(line)) {
      exited = true;
      if (!sawExitSample) { sawExitSample = true; keep = true; }
    }
    if (pluginRe.test(line)) {
      mcpPluginLoaded = true;
      if (!sawPluginSample) { sawPluginSample = true; keep = true; }
      if (errRe.test(line)) {
        hasPluginError = true;
        if (lineMs !== null) lastPluginErrorMs = lineMs;
        if (!sawPluginErrSample) { sawPluginErrSample = true; keep = true; }
        if (pluginErrors.length < 5) {
          pluginErrors.push(line.slice(0, 240));
        }
      }
    }
    if (diagRe.test(line)) {
      if (mcpDiagnosticLines.length < 5) {
        mcpDiagnosticLines.push(line.slice(0, 260));
      }
      keep = true;
    }
    if (httpDenyRe.test(line)) {
      httpDenied = true;
      if (!sawHttpSample) { sawHttpSample = true; keep = true; }
      if (pluginErrors.length < 5) {
        pluginErrors.push(line.slice(0, 240));
      }
    }
    if (keep && sampleLines.length < 60) {
      sampleLines.push(line.slice(0, 240));
    }
  }

  const editOpenedCount = editPlaceCount > 0 ? editPlaceCount : (fallbackEditTag ? 1 : 0);
  if (editPlaceCount === 0 && fallbackEditLine && sampleLines.length < 60) {
    sampleLines.push(fallbackEditLine.slice(0, 240));
  }
  const hasActiveEditDataModel = editOpenedCount > editClosedCount && !exited;
  return {
    firstTimestampMs,
    lastTimestampMs,
    logPid,
    hasStandalone,
    editOpenedCount,
    editClosedCount,
    hasActiveEditDataModel,
    mcpPluginLoaded,
    httpDenied,
    hasPluginError,
    lastPluginErrorMs,
    exited,
    pluginErrors,
    mcpDiagnosticLines,
    rawSample: sampleLines.join('\n').slice(0, 4000),
  };
}

function detectStudioLogDir({ platform = process.platform, homeDir = os.homedir(), env = process.env } = {}) {
  if (platform === 'darwin') return path.join(homeDir, 'Library', 'Logs', 'Roblox');
  if (platform === 'win32') return path.join(env.LOCALAPPDATA || path.join(homeDir, 'AppData', 'Local'), 'Roblox', 'logs');
  return null;
}

function inspectLatestStudioLog({
  logDir = null,
  targetStudio = null,
  toleranceMs = 45000,
} = {}) {
  const dir = logDir || detectStudioLogDir();
  if (!dir) {
    return { matched: false, logPath: null, reason: 'unsupported_platform', error: null };
  }
  try {
    if (!fs.existsSync(dir)) {
      return { matched: false, logPath: null, reason: 'log_dir_missing', error: null };
    }
    const entries = fs.readdirSync(dir)
      .filter((name) => /_Studio_.*\.log$/i.test(name))
      .map((name) => {
        const fullPath = path.join(dir, name);
        let mtimeMs = 0;
        try { mtimeMs = fs.statSync(fullPath).mtimeMs; } catch { mtimeMs = 0; }
        return { name, fullPath, mtimeMs };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs)
      .slice(0, 5);

    if (entries.length === 0) {
      return { matched: false, logPath: null, reason: 'no_studio_logs', error: null };
    }
    if (!targetStudio || !Number.isInteger(targetStudio.pid)) {
      return { matched: false, logPath: null, reason: 'no_target_studio_pid', error: null };
    }

    for (const entry of entries) {
      const content = fs.readFileSync(entry.fullPath, 'utf8');
      const parsed = parseStudioLogContent(content);
      const logStartMs = parsed.firstTimestampMs !== null
        ? parsed.firstTimestampMs
        : parseLogFilenameTimestampMs(entry.name);
      const pidMatches = parsed.logPid !== null && parsed.logPid === targetStudio.pid;
      const timeMatches = (
        typeof logStartMs === 'number' &&
        typeof targetStudio.startedAtMs === 'number' &&
        Number.isFinite(targetStudio.startedAtMs) &&
        Math.abs(logStartMs - targetStudio.startedAtMs) <= toleranceMs
      );
      if (pidMatches || timeMatches) {
        if (parsed.exited) {
          return {
            matched: false,
            logPath: entry.fullPath,
            reason: 'latest_log_exited',
            ...parsed,
            isOnlyStartPage: false,
            error: null,
          };
        }
        return {
          matched: true,
          logPath: entry.fullPath,
          reason: pidMatches ? 'matched_by_pid' : 'matched_by_start_time',
          ...parsed,
          isOnlyStartPage: parsed.hasStandalone && !parsed.hasActiveEditDataModel,
          error: null,
        };
      }
    }
    return { matched: false, logPath: null, reason: 'no_matching_active_log', error: null };
  } catch (err) {
    return { matched: false, logPath: null, reason: 'log_read_error', error: err.message };
  }
}

async function spawnLocalBridge({
  port = 38890,
  repoRoot = REPO_ROOT,
  spawnFn = spawn,
  probeFn = probeBridgeHttp,
  sleepFn = defaultSleep,
  waitMs = 6000,
} = {}) {
  const entryFile = path.join(repoRoot, 'index.js');
  if (!fs.existsSync(entryFile)) {
    return { ok: false, started: false, pid: null, error: `Missing bridge entrypoint: ${entryFile}` };
  }
  try {
    const child = spawnFn(process.execPath, [entryFile, '--serve-prompt', '--port', String(port)], {
      cwd: repoRoot,
      detached: true,
      stdio: 'ignore',
    });
    if (child && typeof child.unref === 'function') child.unref();
    const sched = buildBackoffSchedule(waitMs, { baseMs: 250, capMs: 1200 });
    for (const delay of sched) {
      await sleepFn(delay);
      const probe = await probeFn(port, { timeoutMs: 1500, ping: false });
      if (probe && probe.reachable) {
        return { ok: true, started: true, pid: child ? child.pid : null, error: null };
      }
    }
    return { ok: false, started: true, pid: child ? child.pid : null, error: `Bridge did not answer on 127.0.0.1:${port} within ${waitMs}ms.` };
  } catch (err) {
    return { ok: false, started: false, pid: null, error: err.message };
  }
}

function openPlaceInStudio({
  rbxlxPath,
  platform = process.platform,
  execFileSyncFn = execFileSync,
  spawnFn = spawn,
} = {}) {
  if (!rbxlxPath || !fs.existsSync(rbxlxPath)) {
    return { ok: false, opened: false, error: `Place file not found: ${rbxlxPath}` };
  }
  const check = validatePlaceFileBuffer(rbxlxPath);
  if (!check.ok) {
    return { ok: false, opened: false, error: check.error };
  }
  try {
    if (platform === 'darwin') {
      const appTarget = fs.existsSync('/Applications/RobloxStudio.app')
        ? '/Applications/RobloxStudio.app'
        : 'RobloxStudio';
      execFileSyncFn('open', ['-a', appTarget, rbxlxPath], { timeout: 10000 });
      return { ok: true, opened: true, platform, target: appTarget, rbxlxPath, error: null };
    }
    if (platform === 'win32') {
      const child = spawnFn('cmd.exe', ['/c', 'start', '', rbxlxPath], {
        detached: true,
        stdio: 'ignore',
      });
      if (child && typeof child.unref === 'function') child.unref();
      return { ok: true, opened: true, platform, target: 'shell_start', rbxlxPath, error: null };
    }
    return { ok: false, opened: false, platform, rbxlxPath, error: `Unsupported platform for Studio auto-open: ${platform}` };
  } catch (err) {
    return { ok: false, opened: false, platform, rbxlxPath, error: err.message };
  }
}

// --- 3. Formal Deduction, Certificates & Replay ---

function hasActivePluginError(studioLog, plugin) {
  if (!studioLog || studioLog.matched !== true) return false;
  const hasErr = Boolean(
    studioLog.hasPluginError === true ||
    (studioLog.httpDenied !== true && Array.isArray(studioLog.pluginErrors) && studioLog.pluginErrors.length > 0)
  );
  if (!hasErr) return false;
  if (
    typeof studioLog.lastPluginErrorMs === 'number' &&
    Number.isFinite(studioLog.lastPluginErrorMs) &&
    plugin &&
    typeof plugin.installedMtimeMs === 'number' &&
    Number.isFinite(plugin.installedMtimeMs) &&
    studioLog.lastPluginErrorMs < plugin.installedMtimeMs - 1000
  ) {
    return false;
  }
  return true;
}

function computeCausalDiagnosis({ bridge, plugin, studioMainPids, targetStudio, port, studioLog = null }) {
  let state;
  let remediation;
  if (!bridge.reachable) {
    state = 'BRIDGE_UNREACHABLE';
    remediation = `Local bridge on 127.0.0.1:${port} is unreachable. Start "npm run bridge" or run with bootstrap=true.`;
  } else if (bridge.studioConnected && bridge.pingOk) {
    state = 'CONNECTED_VERIFIED';
    remediation = 'Roblox Studio is connected and verified with a live ping round-trip.';
  } else if (studioMainPids.length === 0) {
    state = 'STUDIO_NOT_RUNNING';
    remediation = 'No Roblox Studio main executable PID detected. Run with bootstrap=true or open the .rbxlx place file.';
  } else if (!plugin.installed || !plugin.upToDate) {
    state = 'PLUGIN_MISSING';
    remediation = 'Install or update RobloxStudioMCP.lua into the Roblox Studio Plugins folder ("npm run setup").';
  } else if (studioLog && studioLog.matched === true && studioLog.httpDenied === true) {
    state = 'PLUGIN_HTTP_DENIED';
    const detail = Array.isArray(studioLog.pluginErrors) && studioLog.pluginErrors[0]
      ? ` (${studioLog.pluginErrors[0]})`
      : '';
    remediation = `Studio log reported HTTP request denial for the plugin${detail}. Allow HTTP requests to 127.0.0.1:${port} in Studio Plugin Management / Game Settings.`;
  } else if (hasActivePluginError(studioLog, plugin)) {
    state = 'PLUGIN_LOAD_ERROR';
    const detail = Array.isArray(studioLog.pluginErrors) && studioLog.pluginErrors[0]
      ? ` (${studioLog.pluginErrors[0]})`
      : '';
    remediation = `RobloxStudioMCP.lua failed to compile or run inside Roblox Studio${detail}. Fix the plugin error, reinstall with "npm run setup", and reload plugins in Studio.`;
  } else if (
    studioLog &&
    studioLog.matched === true &&
    studioLog.hasStandalone === true &&
    studioLog.hasActiveEditDataModel === false
  ) {
    state = 'STUDIO_ON_START_PAGE';
    remediation = `Roblox Studio PID ${targetStudio ? targetStudio.pid : '?'} is on the Start Page (Standalone DataModel only). Local plugins do not load until an Edit place is open; run with bootstrap=true to open the certified .rbxlx place automatically.`;
  } else if (
    targetStudio &&
    typeof targetStudio.startedAtMs === 'number' &&
    Number.isFinite(targetStudio.startedAtMs) &&
    typeof plugin.installedMtimeMs === 'number' &&
    Number.isFinite(plugin.installedMtimeMs) &&
    targetStudio.startedAtMs < plugin.installedMtimeMs - 2000
  ) {
    const deltaMin = ((plugin.installedMtimeMs - targetStudio.startedAtMs) / 60000).toFixed(1);
    state = 'STALE_STUDIO_PID_PRE_PLUGIN';
    remediation = `Roblox Studio PID ${targetStudio.pid} started ${deltaMin}m before RobloxStudioMCP.lua was installed/updated. Reopen the place once (or run with bootstrap=true) so McpAutoConnect loads; future launches connect automatically.`;
  } else {
    state = 'HTTP_HANDSHAKE_PENDING';
    remediation = `Roblox Studio PID ${targetStudio ? targetStudio.pid : '?'} is running with an up-to-date plugin, but the bridge has not received a /poll heartbeat. Check Studio Plugin Management permissions for 127.0.0.1:${port} and macOS Files & Folders access to Documents.`;
  }
  return {
    state,
    connected: state === 'CONNECTED_VERIFIED',
    remediation,
  };
}

function validateDfaTracePrimary(dfaTrace, finalState, maxTransitions) {
  if (!Array.isArray(dfaTrace) || dfaTrace.length < 2) return { ok: false, reason: 'trace_too_short' };
  if (dfaTrace[0] !== 'INIT') return { ok: false, reason: `bad_start:${dfaTrace[0]}` };
  if (dfaTrace.length > maxTransitions) return { ok: false, reason: 'max_transitions_exceeded' };
  for (let i = 0; i < dfaTrace.length; i++) {
    const st = dfaTrace[i];
    if (!DFA_VALID_STATES.has(st)) return { ok: false, reason: `unknown_state:${st}` };
    if (i > 0) {
      const allowed = DFA_TRANSITIONS[dfaTrace[i - 1]];
      if (!allowed || !allowed.has(st)) {
        return { ok: false, reason: `illegal_transition:${dfaTrace[i - 1]}->${st}` };
      }
    }
  }
  const last = dfaTrace[dfaTrace.length - 1];
  if (!DFA_TERMINAL_STATES.has(last)) return { ok: false, reason: `non_terminal:${last}` };
  if (last !== finalState) return { ok: false, reason: `terminal_mismatch:${last}!=${finalState}` };
  return { ok: true, reason: null };
}

function verifyAutoConnectWitnessCertificates(witness, { includeRuntimeAxioms = true } = {}) {
  const challenge = witness.challenge || AUTOCONNECT_CHALLENGE_SPEC;
  const snapshot = witness.snapshot || { processes: [], studioMainPids: [], selectedTargetPid: null };
  const plugin = witness.plugin || {};
  const bridge = witness.bridge || {};
  const studioLog = witness.studioLog || null;
  const bootstrap = witness.bootstrap || null;
  const dfaTrace = witness.dfaTrace || [];
  const diagnosis = witness.diagnosis || {};
  const waitSchedule = witness.waitSchedule || [];
  const maxWaitMs = witness.maxWaitMs ?? 0;

  const procs = Array.isArray(snapshot.processes) ? snapshot.processes : [];
  const pids = new Set();
  let dupPid = null;
  let badPid = null;
  const primaryMain = [];
  for (const p of procs) {
    if (!p || !Number.isInteger(p.pid) || p.pid <= 0) {
      badPid = p && p.pid;
      break;
    }
    if (pids.has(p.pid)) {
      dupPid = p.pid;
      break;
    }
    pids.add(p.pid);
    if (classifyProcessEntry(p).role === 'roblox_studio_main') {
      primaryMain.push(p.pid);
    }
  }
  const claimedMain = Array.isArray(snapshot.studioMainPids) ? snapshot.studioMainPids : [];
  const mainMatch =
    !badPid &&
    !dupPid &&
    claimedMain.length === primaryMain.length &&
    [...claimedMain].sort((a, b) => a - b).every((v, idx) => v === [...primaryMain].sort((a, b) => a - b)[idx]);

  const dfaCheck = validateDfaTracePrimary(dfaTrace, diagnosis.state, challenge.maxTransitions);
  const connWitnessOk =
    Boolean(diagnosis.connected) ===
    Boolean(diagnosis.state === 'CONNECTED_VERIFIED' && bridge.studioConnected === true && bridge.pingOk === true);

  let scheduleOk = true;
  if (waitSchedule.length > 0) {
    const sum = waitSchedule.reduce((s, v) => s + (typeof v === 'number' ? v : NaN), 0);
    scheduleOk =
      waitSchedule.every((v) => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= challenge.backoffCapMs + 1e-6) &&
      sum <= maxWaitMs + 1e-6;
  }

  const mathObligations = [
    makeObligation('AC_PID_CLASSIFICATION_DISJOINT', mainMatch, {
      metric: { processCount: procs.length, studioMainCount: primaryMain.length },
      threshold: 'unique positive PIDs, exact main executable set',
      detail: 'All OS process entries have unique positive PIDs and disjoint main/helper/bridge classifications.',
      counterexample: mainMatch ? null : { badPid, dupPid, claimedMain, primaryMain },
    }),
    makeObligation('AC_DFA_TRANSITION_SOUND', dfaCheck.ok, {
      metric: { transitions: dfaTrace.length, finalState: dfaTrace[dfaTrace.length - 1] || null },
      threshold: `valid DFA trace <= ${challenge.maxTransitions} transitions`,
      detail: 'AutoConnect execution strictly followed valid DFA state transitions to a terminal state.',
      counterexample: dfaCheck.ok ? null : dfaCheck.reason,
    }),
    makeObligation('AC_FAIL_CLOSED_CONNECTED_WITNESS', connWitnessOk, {
      metric: { connected: Boolean(diagnosis.connected), studioConnected: Boolean(bridge.studioConnected), pingOk: Boolean(bridge.pingOk) },
      threshold: 'connected iff CONNECTED_VERIFIED && studioConnected && pingOk',
      detail: 'Tool never reports connected=true without a verified live ping round-trip.',
    }),
    makeObligation('AC_BACKOFF_SCHEDULE_BOUNDED', scheduleOk, {
      metric: { steps: waitSchedule.length, totalMs: waitSchedule.reduce((s, v) => s + v, 0) },
      threshold: `sum <= ${maxWaitMs}ms, each <= ${challenge.backoffCapMs}ms`,
      detail: 'Golden-ratio retry backoff schedule stays strictly within latency and cap bounds.',
    }),
  ];

  const indep = independentCheckAutoConnectWitness({
    challenge,
    snapshot,
    plugin,
    bridge,
    studioLog,
    bootstrap,
    dfaTrace,
    diagnosis,
    waitSchedule,
    maxWaitMs,
  });

  const primaryCoreOk = mathObligations.every((o) => o.status === 'PASS');
  const parityOk = indep.ok && indep.ok === primaryCoreOk;
  mathObligations.push(makeObligation('AC_DUAL_KERNEL_PARITY', parityOk, {
    metric: { primaryCoreOk, secondaryOk: indep.ok, expectedState: indep.expectedState },
    threshold: 'primary == secondary (zero-import)',
    detail: 'Zero-shared-import process/DFA/causal verifier agrees with primary AutoConnect kernel.',
    counterexample: parityOk ? null : { failures: indep.failures },
  }));

  const mathAxioms = [
    'kernel:pid_executable_classifier_v1',
    'kernel:autoconnect_dfa_v1',
    'kernel:causal_diagnosis_v1',
    'secondary_kernel:independent_autoconnect_v1',
  ];

  const mathCertificate = finalizeCertificate('autoconnect_math', mathObligations, mathAxioms, {
    finalState: diagnosis.state || null,
    verificationConfig: { includeRuntimeAxioms: false },
  });

  if (!includeRuntimeAxioms) {
    return { mathCertificate, certificate: mathCertificate };
  }

  const readonlySafe = !(
    bootstrap &&
    bootstrap.readonly === true &&
    (bootstrap.bridgeStarted || bootstrap.placeOpened || bootstrap.pluginInstalled || plugin.updatedNow)
  );
  const sessionObligations = [
    ...mathObligations,
    makeObligation('AC_CHALLENGE_NON_DESTRUCTIVE', challenge.nonDestructiveDefault === true && readonlySafe, {
      metric: { nonDestructiveDefault: challenge.nonDestructiveDefault === true, readonlySafe },
      threshold: 'nonDestructiveDefault == true && readonlySafe == true',
      detail: 'AutoConnect diagnoses stale Studio PIDs without killing user sessions and performs zero mutations in readonly mode.',
    }),
  ];
  const sessionAxioms = [
    ...mathAxioms,
    'runtime_assumption:os_process_table_snapshot',
    'runtime_assumption:loopback_http_bridge',
  ];
  const certificate = finalizeCertificate('autoconnect_session', sessionObligations, sessionAxioms, {
    finalState: diagnosis.state || null,
    witnessSha256: sha256Hex({ snapshot, plugin, bridge, studioLog, bootstrap, dfaTrace, diagnosis, waitSchedule }),
    verificationConfig: { includeRuntimeAxioms: true },
  });

  return { mathCertificate, certificate };
}

function replayAutoConnectCertificate(certificate, witness) {
  if (!certificate || typeof certificate !== 'object' || !certificate.digestSha256 || !certificate.kind) {
    return { ok: false, kind: null, tampered: true, expectedDigest: null, actualDigest: null, replayed: null };
  }
  const res = verifyAutoConnectWitnessCertificates(witness, {
    includeRuntimeAxioms: certificate.kind === 'autoconnect_session',
  });
  const replayed = certificate.kind === 'autoconnect_math' ? res.mathCertificate : res.certificate;
  const match = replayed.digestSha256 === certificate.digestSha256 && replayed.status === certificate.status;
  return {
    ok: match,
    kind: certificate.kind,
    tampered: !match,
    expectedDigest: certificate.digestSha256,
    actualDigest: replayed.digestSha256,
    replayed,
  };
}

// --- 4. DFA Orchestrator & MCP Tool Registration ---

async function runStudioAutoConnect({
  port = 38890,
  waitMs = 4000,
  installPlugin = true,
  bootstrap = false,
  autoStartBridge = true,
  autoOpenPlace = true,
  placePath = null,
  targetPid = null,
  dryRun = false,
  readonly = false,
  bridge = null,
  processCollector = collectOsProcesses,
  bridgePidDetector = detectListeningBridgePid,
  pluginInspector = inspectPluginStatus,
  bridgeProber = probeBridgeHttp,
  logInspector = null,
  bridgeStarter = spawnLocalBridge,
  placeBuilder = buildDddBootstrapPlace,
  placeOpener = openPlaceInStudio,
  sleepFn = defaultSleep,
  nowFn = () => Date.now(),
} = {}) {
  const effectivePort = Number.isInteger(Number(port)) && Number(port) > 0 ? Number(port) : 38890;
  const effectiveWaitMs = dryRun ? 0 : Math.max(0, Math.min(60000, Math.floor(Number(waitMs) || 0)));
  const allowInstall = Boolean(installPlugin && !readonly && !dryRun);
  const allowBootstrap = Boolean(bootstrap && !readonly && !dryRun);
  const useLogInspector = Boolean(logInspector || processCollector === collectOsProcesses);
  const effectiveLogInspector = logInspector || inspectLatestStudioLog;
  const challenge = { ...AUTOCONNECT_CHALLENGE_SPEC };
  const dfaTrace = ['INIT'];

  const buildSnapshot = (osRes, listeningPid) => {
    const procs = Array.isArray(osRes.processes) ? osRes.processes : [];
    const mains = procs.filter((p) => p.role === 'roblox_studio_main');
    const helpers = procs.filter((p) => p.role === 'roblox_studio_helper');
    const bridges = procs.filter((p) => p.role === 'mcp_bridge');
    const selected = selectPrimaryStudioProcess(mains, targetPid);
    return {
      studioMains: mains,
      selectedTarget: selected,
      snapshot: {
        osScanOk: Boolean(osRes.ok),
        sandboxBlocked: Boolean(osRes.sandboxBlocked),
        osScanError: osRes.error || null,
        platform: osRes.platform || process.platform,
        snapshotTimeMs: osRes.snapshotTimeMs || nowFn(),
        processes: procs,
        studioMainPids: mains.map((p) => p.pid),
        studioHelperPids: helpers.map((p) => p.pid),
        bridgePids: bridges.map((p) => p.pid),
        listeningBridgePid: listeningPid,
        targetPidOverride: targetPid,
        selectedTargetPid: selected ? selected.pid : null,
      },
    };
  };

  dfaTrace.push('SCAN_PIDS');
  let scan = buildSnapshot(
    processCollector({ nowMs: nowFn() }),
    bridgePidDetector ? bridgePidDetector(effectivePort) : null
  );

  dfaTrace.push('CHECK_PLUGIN');
  let plugin = pluginInspector({ installIfMissing: allowInstall });

  let studioLog = null;
  if (useLogInspector) {
    dfaTrace.push('INSPECT_STUDIO_LOG');
    studioLog = effectiveLogInspector({ targetStudio: scan.selectedTarget });
  }

  dfaTrace.push('PROBE_BRIDGE');
  const fullSchedule = buildBackoffSchedule(effectiveWaitMs, {
    baseMs: challenge.backoffBaseMs,
    capMs: challenge.backoffCapMs,
    factor: challenge.backoffFactor,
  });
  const usedSchedule = [];

  const doProbe = async () => bridgeProber(effectivePort, { timeoutMs: 4000, ping: true });
  let bridgeProbe = await doProbe();

  const bootstrapState = {
    requested: Boolean(bootstrap),
    readonly: Boolean(readonly),
    dryRun: Boolean(dryRun),
    bridgeStarted: false,
    bridgeStartError: null,
    pluginInstalled: Boolean(plugin && plugin.updatedNow),
    placePath: placePath || null,
    placeBuilt: false,
    placeUpdated: false,
    placeXmlSha256: null,
    placeCertificateStatus: null,
    placeOpened: false,
    placeError: null,
  };

  if (allowBootstrap && !bridgeProbe.reachable && autoStartBridge !== false) {
    dfaTrace.push('BOOTSTRAP_BRIDGE');
    const startRes = await bridgeStarter({ port: effectivePort });
    bootstrapState.bridgeStarted = Boolean(startRes && startRes.started);
    bootstrapState.bridgeStartError = startRes && startRes.error ? startRes.error : null;
    dfaTrace.push('PROBE_BRIDGE');
    bridgeProbe = await doProbe();
  }

  const isStalePrePlugin = () => Boolean(
    scan.selectedTarget &&
    typeof scan.selectedTarget.startedAtMs === 'number' &&
    typeof plugin.installedMtimeMs === 'number' &&
    scan.selectedTarget.startedAtMs < plugin.installedMtimeMs - 2000
  );
  const isStartPageOnly = () => Boolean(
    studioLog &&
    studioLog.matched === true &&
    studioLog.hasStandalone === true &&
    studioLog.hasActiveEditDataModel === false
  );

  if (
    allowBootstrap &&
    bridgeProbe.reachable &&
    !(bridgeProbe.studioConnected && bridgeProbe.pingOk) &&
    autoOpenPlace !== false &&
    (scan.studioMains.length === 0 || isStartPageOnly() || isStalePrePlugin())
  ) {
    dfaTrace.push('BOOTSTRAP_PLACE');
    let targetPlacePath = placePath;
    if (targetPlacePath) {
      const val = validatePlaceFileBuffer(targetPlacePath);
      if (!val.ok) {
        bootstrapState.placeError = val.error;
        targetPlacePath = null;
      } else {
        bootstrapState.placeXmlSha256 = val.sha256;
      }
    } else {
      const built = placeBuilder();
      if (!built || !built.ok) {
        bootstrapState.placeError = (built && built.error) || 'Failed to compile bootstrap .rbxlx place.';
      } else {
        targetPlacePath = built.rbxlxPath;
        bootstrapState.placeBuilt = true;
        bootstrapState.placeUpdated = Boolean(built.updated);
        bootstrapState.placeXmlSha256 = built.xmlSha256;
        bootstrapState.placeCertificateStatus = built.certificate ? built.certificate.status : null;
      }
    }
    bootstrapState.placePath = targetPlacePath;

    if (targetPlacePath) {
      dfaTrace.push('OPEN_STUDIO_PLACE');
      const openRes = placeOpener({ rbxlxPath: targetPlacePath });
      bootstrapState.placeOpened = Boolean(openRes && openRes.opened);
      if (!openRes || !openRes.ok) {
        bootstrapState.placeError = (openRes && openRes.error) || 'Failed to open .rbxlx in Roblox Studio.';
      }
      dfaTrace.push('SCAN_PIDS');
      scan = buildSnapshot(
        processCollector({ nowMs: nowFn() }),
        bridgePidDetector ? bridgePidDetector(effectivePort) : null
      );
      dfaTrace.push('CHECK_PLUGIN');
      plugin = pluginInspector({ installIfMissing: false });
      if (useLogInspector) {
        dfaTrace.push('INSPECT_STUDIO_LOG');
        studioLog = effectiveLogInspector({ targetStudio: scan.selectedTarget });
      }
      dfaTrace.push('PROBE_BRIDGE');
      bridgeProbe = await doProbe();
    } else {
      dfaTrace.push('PROBE_BRIDGE');
    }
  }

  if (bridgeProbe.reachable && bridgeProbe.studioConnected) {
    dfaTrace.push('VERIFY_PING');
  }

  let schedIdx = 0;
  const shouldKeepWaiting = () => {
    if (dryRun || !bridgeProbe.reachable || (bridgeProbe.studioConnected && bridgeProbe.pingOk)) {
      return false;
    }
    if (schedIdx >= fullSchedule.length || dfaTrace.length + 3 > challenge.maxTransitions) {
      return false;
    }
    if (hasActivePluginError(studioLog, plugin) && !plugin.updatedNow) {
      return false;
    }
    if (studioLog && studioLog.matched === true && studioLog.httpDenied === true) {
      return false;
    }
    if (bootstrapState.placeOpened) return true;
    return Boolean(
      scan.studioMains.length > 0 &&
      plugin.installed &&
      plugin.upToDate &&
      !isStalePrePlugin() &&
      !(studioLog && studioLog.matched === true && isStartPageOnly())
    );
  };

  while (shouldKeepWaiting()) {
    const delay = fullSchedule[schedIdx++];
    usedSchedule.push(delay);
    dfaTrace.push('WAIT_HANDSHAKE');
    await sleepFn(delay);
    if (bootstrapState.placeOpened || useLogInspector) {
      scan = buildSnapshot(
        processCollector({ nowMs: nowFn() }),
        bridgePidDetector ? bridgePidDetector(effectivePort) : null
      );
      if (useLogInspector) {
        studioLog = effectiveLogInspector({ targetStudio: scan.selectedTarget });
      }
    }
    dfaTrace.push('PROBE_BRIDGE');
    bridgeProbe = await doProbe();
    if (bridgeProbe.reachable && bridgeProbe.studioConnected) {
      dfaTrace.push('VERIFY_PING');
    }
  }

  const diagnosis = computeCausalDiagnosis({
    bridge: bridgeProbe,
    plugin,
    studioMainPids: scan.snapshot.studioMainPids,
    targetStudio: scan.selectedTarget,
    port: effectivePort,
    studioLog,
  });
  dfaTrace.push(diagnosis.state);

  const witness = {
    challenge,
    snapshot: scan.snapshot,
    plugin,
    bridge: bridgeProbe,
    studioLog,
    bootstrap: bootstrapState,
    dfaTrace,
    diagnosis,
    waitSchedule: usedSchedule,
    maxWaitMs: effectiveWaitMs,
  };
  const { mathCertificate, certificate } = verifyAutoConnectWitnessCertificates(witness, {
    includeRuntimeAxioms: true,
  });

  return {
    ok: certificate.ok,
    connected: diagnosis.connected,
    state: diagnosis.state,
    remediation: diagnosis.remediation,
    port: effectivePort,
    targetStudio: scan.selectedTarget
      ? {
          pid: scan.selectedTarget.pid,
          ppid: scan.selectedTarget.ppid,
          executable: scan.selectedTarget.executable,
          executableName: scan.selectedTarget.executableName,
          rssKb: scan.selectedTarget.rssKb,
          elapsedSec: scan.selectedTarget.elapsedSec,
          startedAtMs: scan.selectedTarget.startedAtMs,
        }
      : null,
    pids: {
      studioMainPids: scan.snapshot.studioMainPids,
      studioHelperPids: scan.snapshot.studioHelperPids,
      bridgePids: scan.snapshot.bridgePids,
      listeningBridgePid: scan.snapshot.listeningBridgePid,
    },
    plugin,
    bridge: bridgeProbe,
    studioLog,
    bootstrap: bootstrapState,
    dfaTrace,
    waitScheduleMs: usedSchedule,
    osScan: {
      ok: scan.snapshot.osScanOk,
      sandboxBlocked: scan.snapshot.sandboxBlocked,
      error: scan.snapshot.osScanError,
      totalProcesses: scan.snapshot.processes.length,
    },
    mathCertificate,
    certificate,
    witness,
  };
}

function buildAutoConnectToolDescriptor({ readonly = false } = {}) {
  return {
    name: 'studio_autoconnect',
    description: 'Detect the real Roblox Studio main executable PID (filtering out RobloxCrashHandler/installers/shells/grep), inspect Studio logs for StartPage/HTTP denial, optionally bootstrap the bridge + certified .rbxlx place (disabled in --readonly mode), install or verify RobloxStudioMCP.lua, probe localhost bridge with golden-ratio backoff, and emit a dual-kernel SHA-256 certificate.',
    inputSchema: {
      type: 'object',
      properties: {
        port: { type: 'number', description: 'Localhost Studio bridge port (default: 38890).' },
        waitMs: { type: 'number', description: 'Max bounded wait time in ms for handshake (0..60000, default: 4000).' },
        installPlugin: { type: 'boolean', description: 'Auto-install/update RobloxStudioMCP.lua when missing or outdated (disabled in --readonly mode).' },
        bootstrap: { type: 'boolean', description: 'Zero-touch bootstrap: start bridge if down, compile certified .rbxlx, and open Studio into Edit DataModel (disabled in --readonly mode).' },
        autoStartBridge: { type: 'boolean', description: 'When bootstrap=true, start detached local bridge if unreachable (default: true).' },
        autoOpenPlace: { type: 'boolean', description: 'When bootstrap=true, open certified .rbxlx when Studio is closed, on Start Page, or pre-plugin (default: true).' },
        placePath: { type: 'string', description: 'Optional existing .rbxl/.rbxlx place path to open instead of compiling the default DDD bootstrap place.' },
        targetPid: { type: 'number', description: 'Optional explicit Roblox Studio main PID to target.' },
        dryRun: { type: 'boolean', description: 'Inspect PIDs, plugin, logs, and bridge once without waiting, installing, or bootstrapping.' },
      },
    },
    annotations: {
      readOnlyHint: Boolean(readonly),
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  };
}

function registerAutoConnectTool(server, { bridge = null, readonly = false, deps = {} } = {}) {
  const spec = buildAutoConnectToolDescriptor({ readonly });
  server.registerTool({
    ...spec,
    handler: async (args = {}) => {
      const port = args.port !== undefined ? args.port : (bridge && bridge.port ? bridge.port : 38890);
      const res = await runStudioAutoConnect({
        port,
        waitMs: args.waitMs !== undefined ? args.waitMs : 4000,
        installPlugin: readonly ? false : (args.installPlugin !== false),
        bootstrap: readonly ? false : Boolean(args.bootstrap),
        autoStartBridge: readonly ? false : (args.autoStartBridge !== false),
        autoOpenPlace: readonly ? false : (args.autoOpenPlace !== false),
        placePath: typeof args.placePath === 'string' ? args.placePath : null,
        targetPid: Number.isInteger(args.targetPid) ? args.targetPid : null,
        dryRun: Boolean(args.dryRun),
        readonly: Boolean(readonly),
        bridge,
        ...deps,
      });
      return {
        ...res,
        toolOk: res.ok,
        ok: true,
      };
    },
  });
}

module.exports = {
  AUTOCONNECT_CHALLENGE_SPEC,
  parseElapsedTimeSec,
  extractExecutablePath,
  classifyProcessEntry,
  parsePsOutput,
  parseWindowsProcessJson,
  selectPrimaryStudioProcess,
  buildBackoffSchedule,
  parseLogFilenameTimestampMs,
  parseStudioLogContent,
  detectStudioLogDir,
  inspectLatestStudioLog,
  spawnLocalBridge,
  openPlaceInStudio,
  collectOsProcesses,
  detectListeningBridgePid,
  detectLuauAmbiguousParenSyntax,
  preparePluginSourceForStudio,
  deploySafeStudioPlugin,
  inspectPluginStatus,
  probeBridgeHttp,
  computeCausalDiagnosis,
  verifyAutoConnectWitnessCertificates,
  replayAutoConnectCertificate,
  runStudioAutoConnect,
  buildAutoConnectToolDescriptor,
  registerAutoConnectTool,
};
