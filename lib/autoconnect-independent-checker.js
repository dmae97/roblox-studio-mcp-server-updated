'use strict';

const VALID_STATES = new Set([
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

const TERMINAL_STATES = new Set([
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

const ALLOWED_TRANSITIONS = {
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

const STUDIO_MAIN_BINS = new Set([
  'robloxstudio',
  'robloxstudiobeta',
  'robloxstudio.exe',
  'robloxstudiobeta.exe',
]);

const HELPER_SUBSTRINGS = [
  'robloxcrashhandler',
  'robloxstudioinstaller',
  'robloxstudiolauncher',
  'robloxplayer',
  'crashpad',
  'webview',
  'cefhelper',
  'robloxstudioappex',
];

const NODE_BINS = new Set(['node', 'node.exe', 'bun', 'bun.exe']);

function extractExecutableIndep(rawArgs) {
  const s = String(rawArgs || '').trim();
  if (!s) return '';
  if (s.startsWith('"')) {
    const end = s.indexOf('"', 1);
    if (end > 1) return s.slice(1, end);
  }
  const macMatch = /^(.+?\.app\/Contents\/MacOS\/[^\s]+)/i.exec(s);
  if (macMatch) return macMatch[1];
  const winMatch = /^([A-Za-z]:\\.+?\.exe)(?=\s|$)/i.exec(s);
  if (winMatch) return winMatch[1];
  const firstSpace = s.search(/\s/);
  return firstSpace === -1 ? s : s.slice(0, firstSpace);
}

function basenameIndep(exePath) {
  const s = String(exePath || '').trim().replace(/\\/g, '/');
  if (!s) return '';
  const idx = s.lastIndexOf('/');
  return (idx === -1 ? s : s.slice(idx + 1)).toLowerCase();
}

function independentClassifyProcess(proc) {
  if (!proc || typeof proc !== 'object') return 'unrelated';
  const args = String(proc.args || '').trim();
  const exe = String(proc.executable || extractExecutableIndep(args)).trim();
  const base = basenameIndep(exe);
  const argsLower = args.toLowerCase();
  const exeLower = exe.toLowerCase();

  if (!base) return 'unrelated';

  // Shells, grep, and diagnostic wrappers are never Studio or bridge executables
  if (base === 'sh' || base === 'bash' || base === 'zsh' || base === 'grep' || base === 'rg' || base === 'pgrep' || base === 'cmd.exe' || base === 'powershell.exe' || base === 'pwsh') {
    return 'unrelated';
  }

  if (NODE_BINS.has(base)) {
    const isSelfTool =
      argsLower.includes('studio-autoconnect') ||
      argsLower.includes('sync-ddd-to-studio') ||
      /\s--test\b/.test(argsLower) ||
      /\s-e\s/.test(argsLower);
    const isBridgeEntry =
      /\bindex\.js\b/.test(argsLower) ||
      /\broblox-studio-mcp\b/.test(argsLower);
    if (isBridgeEntry && !isSelfTool) {
      return 'mcp_bridge';
    }
    return 'unrelated';
  }

  const hasHelperFlag = argsLower.includes('--type=') || argsLower.includes('crashhandler') || argsLower.includes('crashpad');
  const isHelperBin = HELPER_SUBSTRINGS.some((tok) => base.includes(tok));
  const isRobloxPath = exeLower.includes('roblox') || base.includes('roblox');

  if (STUDIO_MAIN_BINS.has(base)) {
    if (hasHelperFlag) return 'roblox_studio_helper';
    return 'roblox_studio_main';
  }

  if (isHelperBin || (isRobloxPath && hasHelperFlag)) {
    return 'roblox_studio_helper';
  }

  return 'unrelated';
}

function independentDetectLuauAmbiguousParen(source) {
  const lines = String(source || '').split(/\r?\n/);
  const nonExprEnd = /(?:^$|;\s*$|\b(?:then|do|else|repeat|end|return|local|function)\s*$|\)\s*->\s*[^\s]+\s*$|\bfunction\s*\([^)]*\)\s*(?::\s*[^\s]+)?\s*$|[({\[,=+\-*\/%^#.:]\s*$)/;
  const issues = [];
  for (let i = 1; i < lines.length; i++) {
    if (/^\s*\(/.test(lines[i])) {
      let j = i - 1;
      while (j >= 0 && (/^\s*$/.test(lines[j]) || /^\s*--/.test(lines[j]))) j--;
      const prev = j >= 0 ? lines[j].replace(/--.*$/, '').trim() : '';
      if (!nonExprEnd.test(prev)) {
        issues.push({ line: i + 1, prevLine: j + 1, prevText: prev, text: lines[i].trim() });
      }
    }
  }
  return issues;
}

function independentParseStudioLog(logText) {
  const text = String(logText || '');
  const hasStandalone = /StandaloneDataModel|dm=Standalone|StartPageOpenTime|gst 'Standalone'/i.test(text);
  const editPlaceMatches = text.match(/PlaceManager::createAndShowIDEDoc with task EditPlace/g);
  const editOpenedCount = editPlaceMatches
    ? editPlaceMatches.length
    : (/\[dm=Edit\b/.test(text) ? 1 : 0);
  const editCloseMatches = text.match(/Unloading all plugins and shutting down plugin manager for datamodel Edit|Unloading \d+ plugin\(s\) in datamodel StudioGameStateType_Edit/g);
  const editClosedCount = editCloseMatches ? editCloseMatches.length : 0;
  const exited = /About to exit the application, doing cleanup\.|Destructing UIThreadNotifier for process|About to close app, cleaning up child processes/i.test(text);
  const hasActiveEditDataModel = editOpenedCount > editClosedCount && !exited;
  const mcpPluginLoaded = /RobloxStudioMCP\.lua|user_RobloxStudioMCP|Running plugin [^\n]*RobloxStudioMCP|loadPlugin [^\n]*RobloxStudioMCP/i.test(text);
  const httpDenied = /Http requests are not enabled|HttpService is not allowed|RequestAsync[^\n]*(?:denied|not allowed|blocked)|HttpEnabled\s*=\s*false|\[RobloxStudioMCP\][^\n]*(?:connect failed|poll failed)[^\n]*(?:not allowed|denied|permission|Trust check)/i.test(text);
  const hasPluginError = /Exception:[^\n]*(?:RobloxStudioMCP\.lua|user_RobloxStudioMCP)|Error:[^\n]*(?:RobloxStudioMCP\.lua|user_RobloxStudioMCP)|(?:RobloxStudioMCP\.lua|user_RobloxStudioMCP)[^\n]*(?:Exception|Error|Ambiguous syntax|failed)/i.test(text);
  const pidMatch = /process '(\d+)'/.exec(text);
  const logPid = pidMatch ? Number(pidMatch[1]) : null;
  return {
    logPid,
    hasStandalone,
    editOpenedCount,
    editClosedCount,
    hasActiveEditDataModel,
    mcpPluginLoaded,
    httpDenied,
    hasPluginError,
    exited,
  };
}

function hasActivePluginErrorIndep(studioLog, plugin) {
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

function deriveExpectedDiagnosisState({ bridge, plugin, studioMainPids, targetStudio, studioLog }) {
  if (!bridge || bridge.reachable !== true) return 'BRIDGE_UNREACHABLE';
  if (bridge.studioConnected === true && bridge.pingOk === true) return 'CONNECTED_VERIFIED';
  if (!Array.isArray(studioMainPids) || studioMainPids.length === 0) return 'STUDIO_NOT_RUNNING';
  if (!plugin || plugin.installed !== true || plugin.upToDate !== true) return 'PLUGIN_MISSING';
  if (studioLog && studioLog.matched === true && studioLog.httpDenied === true) {
    return 'PLUGIN_HTTP_DENIED';
  }
  if (hasActivePluginErrorIndep(studioLog, plugin)) {
    return 'PLUGIN_LOAD_ERROR';
  }
  if (
    studioLog &&
    studioLog.matched === true &&
    studioLog.hasStandalone === true &&
    studioLog.hasActiveEditDataModel === false
  ) {
    return 'STUDIO_ON_START_PAGE';
  }
  if (
    targetStudio &&
    typeof targetStudio.startedAtMs === 'number' &&
    Number.isFinite(targetStudio.startedAtMs) &&
    typeof plugin.installedMtimeMs === 'number' &&
    Number.isFinite(plugin.installedMtimeMs) &&
    targetStudio.startedAtMs < plugin.installedMtimeMs - 2000
  ) {
    return 'STALE_STUDIO_PID_PRE_PLUGIN';
  }
  return 'HTTP_HANDSHAKE_PENDING';
}

function setsEqual(a, b) {
  if (a.length !== b.length) return false;
  const sa = [...a].sort((x, y) => x - y);
  const sb = [...b].sort((x, y) => x - y);
  for (let i = 0; i < sa.length; i++) {
    if (sa[i] !== sb[i]) return false;
  }
  return true;
}

function independentCheckAutoConnectWitness({
  challenge = {},
  snapshot,
  plugin,
  bridge,
  studioLog = null,
  bootstrap = null,
  dfaTrace,
  diagnosis,
  waitSchedule = [],
  maxWaitMs = null,
} = {}) {
  const failures = [];
  const independentMainPids = [];
  const independentHelperPids = [];
  const independentBridgePids = [];

  if (!snapshot || !Array.isArray(snapshot.processes)) {
    return {
      ok: false,
      checker: 'independent_autoconnect_v1',
      expectedState: null,
      independentMainPids,
      independentHelperPids,
      failures: ['missing_snapshot_processes'],
    };
  }

  const seenPids = new Set();
  const procByPid = new Map();
  for (const p of snapshot.processes) {
    if (!p || !Number.isInteger(p.pid) || p.pid <= 0) {
      failures.push(`invalid_pid:${String(p && p.pid)}`);
      continue;
    }
    if (seenPids.has(p.pid)) {
      failures.push(`duplicate_pid:${p.pid}`);
      continue;
    }
    seenPids.add(p.pid);
    procByPid.set(p.pid, p);
    const role = independentClassifyProcess(p);
    if (role === 'roblox_studio_main') independentMainPids.push(p.pid);
    else if (role === 'roblox_studio_helper') independentHelperPids.push(p.pid);
    else if (role === 'mcp_bridge') independentBridgePids.push(p.pid);
  }

  const claimedMain = Array.isArray(snapshot.studioMainPids) ? snapshot.studioMainPids : [];
  if (!setsEqual(claimedMain, independentMainPids)) {
    failures.push(`main_pid_mismatch:claimed=${claimedMain.join(',')}!=indep=${independentMainPids.join(',')}`);
  }

  const targetPid = snapshot.selectedTargetPid ?? null;
  let targetStudio = null;
  if (independentMainPids.length === 0) {
    if (targetPid !== null) {
      failures.push(`unexpected_target_pid:${String(targetPid)}`);
    }
  } else {
    if (!Number.isInteger(targetPid) || !independentMainPids.includes(targetPid)) {
      failures.push(`invalid_target_pid:${String(targetPid)}`);
    } else {
      targetStudio = procByPid.get(targetPid) || null;
      const best = independentMainPids
        .map((pid) => procByPid.get(pid))
        .filter(Boolean)
        .sort((a, b) => (Number(b.rssKb) || 0) - (Number(a.rssKb) || 0) || a.pid - b.pid)[0];
      if (!targetStudio || (snapshot.targetPidOverride == null && best && targetPid !== best.pid)) {
        failures.push(`non_primary_target_pid:${targetPid}!=${best ? best.pid : 'none'}`);
      }
    }
  }

  const maxTransitions = Number.isInteger(challenge.maxTransitions) ? challenge.maxTransitions : 32;
  if (!Array.isArray(dfaTrace) || dfaTrace.length < 2) {
    failures.push('invalid_dfa_trace_length');
  } else {
    if (dfaTrace[0] !== 'INIT') failures.push(`dfa_bad_start:${dfaTrace[0]}`);
    if (dfaTrace.length > maxTransitions) failures.push(`dfa_exceeded_max_transitions:${dfaTrace.length}`);
    for (let i = 0; i < dfaTrace.length; i++) {
      const st = dfaTrace[i];
      if (!VALID_STATES.has(st)) {
        failures.push(`dfa_unknown_state:${st}`);
        continue;
      }
      if (i > 0) {
        const prev = dfaTrace[i - 1];
        const allowed = ALLOWED_TRANSITIONS[prev];
        if (!allowed || !allowed.has(st)) {
          failures.push(`dfa_illegal_transition:${prev}->${st}`);
        }
      }
    }
    const last = dfaTrace[dfaTrace.length - 1];
    if (!TERMINAL_STATES.has(last)) {
      failures.push(`dfa_non_terminal_end:${last}`);
    }
    if (!diagnosis || last !== diagnosis.state) {
      failures.push(`dfa_diagnosis_mismatch:${last}!=${diagnosis && diagnosis.state}`);
    }
  }

  if (studioLog && studioLog.matched === true && typeof studioLog.rawSample === 'string') {
    const parsedIndep = independentParseStudioLog(studioLog.rawSample);
    if (Boolean(studioLog.hasStandalone) !== parsedIndep.hasStandalone) {
      failures.push('studio_log_standalone_mismatch');
    }
    if (Boolean(studioLog.hasActiveEditDataModel) !== parsedIndep.hasActiveEditDataModel) {
      failures.push('studio_log_edit_dm_mismatch');
    }
    if (Boolean(studioLog.httpDenied) !== parsedIndep.httpDenied) {
      failures.push('studio_log_http_denied_mismatch');
    }
    if (Boolean(studioLog.hasPluginError) !== parsedIndep.hasPluginError) {
      failures.push('studio_log_plugin_error_mismatch');
    }
    if (Boolean(studioLog.exited) !== parsedIndep.exited) {
      failures.push('studio_log_exited_mismatch');
    }
  }

  if (bootstrap && bootstrap.readonly === true) {
    if (bootstrap.bridgeStarted || bootstrap.placeOpened || bootstrap.pluginInstalled || (plugin && plugin.updatedNow)) {
      failures.push('readonly_mode_mutated_state');
    }
  }

  const expectedState = deriveExpectedDiagnosisState({
    bridge,
    plugin,
    studioMainPids: independentMainPids,
    targetStudio,
    studioLog,
  });
  if (!diagnosis || diagnosis.state !== expectedState) {
    failures.push(`causal_state_mismatch:${diagnosis && diagnosis.state}!=${expectedState}`);
  }

  const expectedConnected =
    Boolean(diagnosis && diagnosis.state === 'CONNECTED_VERIFIED') &&
    Boolean(bridge && bridge.studioConnected === true) &&
    Boolean(bridge && bridge.pingOk === true);
  if (!diagnosis || Boolean(diagnosis.connected) !== expectedConnected) {
    failures.push(`connected_witness_mismatch:${String(diagnosis && diagnosis.connected)}!=${String(expectedConnected)}`);
  }

  if (Array.isArray(waitSchedule) && waitSchedule.length > 0) {
    const baseMs = Number.isFinite(Number(challenge.backoffBaseMs)) ? Number(challenge.backoffBaseMs) : 250;
    const capMs = Number.isFinite(Number(challenge.backoffCapMs)) ? Number(challenge.backoffCapMs) : 2500;
    let sum = 0;
    for (let i = 0; i < waitSchedule.length; i++) {
      const d = waitSchedule[i];
      if (typeof d !== 'number' || !Number.isFinite(d) || d <= 0) {
        failures.push(`schedule_invalid_delay:${i}:${String(d)}`);
        continue;
      }
      if (d > capMs + 1e-6) {
        failures.push(`schedule_exceeds_cap:${i}:${d}`);
      }
      if (i > 0 && i < waitSchedule.length - 1 && d < waitSchedule[i - 1] - 1e-6 && waitSchedule[i - 1] < capMs) {
        failures.push(`schedule_non_monotone:${i}:${d}<${waitSchedule[i - 1]}`);
      }
      if (i === 0 && waitSchedule.length > 1 && d < baseMs - 1e-6) {
        failures.push(`schedule_below_base:${d}`);
      }
      sum += d;
    }
    if (typeof maxWaitMs === 'number' && Number.isFinite(maxWaitMs) && sum > maxWaitMs + 1e-6) {
      failures.push(`schedule_sum_exceeds_budget:${sum}>${maxWaitMs}`);
    }
  }

  return {
    ok: failures.length === 0,
    checker: 'independent_autoconnect_v1',
    expectedState,
    independentMainPids,
    independentHelperPids,
    independentBridgePids,
    failures,
  };
}

module.exports = {
  independentClassifyProcess,
  independentDetectLuauAmbiguousParen,
  independentParseStudioLog,
  independentCheckAutoConnectWitness,
};
