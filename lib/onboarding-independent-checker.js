'use strict';

const ONBOARDING_STAGE_IDS = [
  'ENV_CHECK',
  'PLUGIN_DEPLOY',
  'HARNESS_CONFIG',
  'BRIDGE_START',
  'STUDIO_OPEN',
  'LIVE_VERIFY',
];

const VALID_STAGE_STATUSES = new Set(['PASS', 'SKIPPED', 'WARN', 'FAIL']);

function findCommentStartIndep(line) {
  let inQuote = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuote) {
      if (ch === '\\') {
        i++;
      } else if (ch === inQuote) {
        inQuote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuote = ch;
    } else if (ch === '-' && line[i + 1] === '-') {
      return i;
    }
  }
  return -1;
}

function appendSemicolonBeforeCommentIndep(line) {
  const commentIdx = findCommentStartIndep(line);
  const codePart = commentIdx === -1 ? line : line.slice(0, commentIdx);
  const tailPart = commentIdx === -1 ? '' : line.slice(commentIdx);
  const trimmedRight = codePart.replace(/[ \t]+$/, '');
  const wsAfterCode = codePart.slice(trimmedRight.length);
  if (trimmedRight.endsWith(';')) return line;
  return trimmedRight + ';' + wsAfterCode + tailPart;
}

function findAmbiguousParensIndep(source) {
  const lines = String(source || '').split(/\r?\n/);
  const nonExprEnd = /(?:^$|;\s*$|\b(?:then|do|else|repeat|end|return|local|function)\s*$|\)\s*->\s*[^\s]+\s*$|\bfunction\s*\([^)]*\)\s*(?::\s*[^\s]+)?\s*$|[({\[,=+\-*\/%^#.:]\s*$)/;
  const issues = [];
  for (let i = 1; i < lines.length; i++) {
    if (/^\s*\(/.test(lines[i])) {
      let j = i - 1;
      while (j >= 0 && (/^\s*$/.test(lines[j]) || /^\s*--/.test(lines[j]))) j--;
      const prevRaw = j >= 0 ? lines[j] : '';
      const cIdx = findCommentStartIndep(prevRaw);
      const prevCode = (cIdx === -1 ? prevRaw : prevRaw.slice(0, cIdx)).trim();
      if (!nonExprEnd.test(prevCode)) {
        issues.push({ line: i + 1, prevLine: j + 1, prevText: prevCode, text: lines[i].trim() });
      }
    }
  }
  return issues;
}

const TELEMETRY_TRANSFORMS_INDEP = [
  {
    from: 'return "http://127.0.0.1:" .. tostring(getPort())',
    to: 'return "http://localhost:" .. tostring(getPort())',
  },
  {
    from: 'local okConn = pcall(function()',
    to: 'local okConn, connErr = pcall(function()',
  },
  {
    from: 'setLog("Start the MCP server (node index.js) on port " .. tostring(getPort()) .. ".")',
    to: 'warn("[RobloxStudioMCP] connect failed (" .. baseUrl() .. "): " .. tostring(connErr)); setLog("Start the MCP server (node index.js) on port " .. tostring(getPort()) .. ".")',
  },
  {
    from: 'setLog("Waiting for local MCP server... (" .. tostring(if okReq then resp.StatusCode else resp) .. ")")',
    to: 'if retryDelay == 0.5 then warn("[RobloxStudioMCP] poll failed (" .. url .. "): " .. tostring(if okReq then (tostring(resp.StatusCode) .. " " .. tostring(resp.StatusMessage or "")) else resp)) end; setLog("Waiting for local MCP server... (" .. tostring(if okReq then resp.StatusCode else resp) .. ")")',
  },
  {
    from: 'if plugin:GetSetting("McpAutoConnect") ~= false then',
    to: 'warn("[RobloxStudioMCP] boot McpAutoConnect=" .. tostring(plugin:GetSetting("McpAutoConnect")) .. " port=" .. tostring(getPort())); if plugin:GetSetting("McpAutoConnect") ~= false then',
  },
];

function isWhitelistedTelemetryEditIndep(rawLine, depLine) {
  const leadRaw = (/^[ \t]*/.exec(rawLine) || [''])[0];
  const leadDep = (/^[ \t]*/.exec(depLine) || [''])[0];
  if (leadRaw !== leadDep) return false;
  const trimRaw = rawLine.slice(leadRaw.length);
  const trimDep = depLine.slice(leadDep.length);
  return TELEMETRY_TRANSFORMS_INDEP.some((t) => trimRaw === t.from && trimDep === t.to);
}

function independentCheckPluginDeploy({ rawSource, deployedSource, appliedFixes = [] } = {}) {
  const failures = [];
  const rawStr = String(rawSource ?? '');
  const depStr = String(deployedSource ?? '');
  const rawLines = rawStr.split(/\r?\n/);
  const depLines = depStr.split(/\r?\n/);

  if (rawLines.length !== depLines.length) {
    failures.push(`line_count_mismatch:${rawLines.length}!=${depLines.length}`);
  }

  const remainingAmbiguous = findAmbiguousParensIndep(depStr);
  if (remainingAmbiguous.length > 0) {
    failures.push(`remaining_ambiguous_parens:${remainingAmbiguous.map((x) => x.line).join(',')}`);
  }

  const fixLines = new Set();
  for (const fix of Array.isArray(appliedFixes) ? appliedFixes : []) {
    if (!fix || !Number.isInteger(fix.line) || fix.line < 1 || fix.line > rawLines.length) {
      failures.push(`invalid_fix_entry:${String(fix && fix.line)}`);
      continue;
    }
    fixLines.add(fix.line);
  }

  const minLen = Math.min(rawLines.length, depLines.length);
  let changedCount = 0;
  for (let i = 0; i < minLen; i++) {
    if (rawLines[i] === depLines[i]) {
      if (fixLines.has(i + 1)) {
        failures.push(`declared_fix_did_not_change_line:${i + 1}`);
      }
      continue;
    }
    changedCount++;
    const lineNum = i + 1;
    if (!fixLines.has(lineNum)) {
      failures.push(`undeclared_line_edit:${lineNum}`);
      continue;
    }
    const expectedLine = appendSemicolonBeforeCommentIndep(rawLines[i]);
    if (depLines[i] !== expectedLine && !isWhitelistedTelemetryEditIndep(rawLines[i], depLines[i])) {
      failures.push(`non_whitelisted_edit_on_line:${lineNum}`);
    }
  }

  if (!depStr.includes('McpAutoConnect')) {
    failures.push('missing_mcp_autoconnect_marker');
  }
  if (!depStr.includes('HttpService:RequestAsync')) {
    failures.push('missing_http_request_async_marker');
  }

  return {
    ok: failures.length === 0,
    checker: 'independent_plugin_deploy_v1',
    lineCount: depLines.length,
    fixCount: Array.isArray(appliedFixes) ? appliedFixes.length : 0,
    changedCount,
    remainingAmbiguousCount: remainingAmbiguous.length,
    failures,
  };
}

function independentCheckOnboardingWitness({
  stages = [],
  pluginDeploy = null,
  autoconnect = null,
  overallReady = false,
  harnessWrittenCount = 0,
  readonly = false,
} = {}) {
  const failures = [];
  if (!Array.isArray(stages) || stages.length !== ONBOARDING_STAGE_IDS.length) {
    failures.push(`stage_count_mismatch:${Array.isArray(stages) ? stages.length : 'non_array'}!=${ONBOARDING_STAGE_IDS.length}`);
  } else {
    for (let i = 0; i < ONBOARDING_STAGE_IDS.length; i++) {
      const st = stages[i];
      if (!st || st.id !== ONBOARDING_STAGE_IDS[i]) {
        failures.push(`stage_order_mismatch:${i}:${st ? st.id : 'missing'}!=${ONBOARDING_STAGE_IDS[i]}`);
      } else if (!VALID_STAGE_STATUSES.has(st.status)) {
        failures.push(`stage_invalid_status:${st.id}:${String(st.status)}`);
      }
    }
  }

  const expectedReady = Boolean(
    pluginDeploy &&
    pluginDeploy.ok === true &&
    autoconnect &&
    autoconnect.connected === true &&
    autoconnect.state === 'CONNECTED_VERIFIED'
  );
  if (Boolean(overallReady) !== expectedReady) {
    failures.push(`overall_ready_mismatch:${String(overallReady)}!=${String(expectedReady)}`);
  }

  if (readonly === true) {
    if (pluginDeploy && pluginDeploy.updatedNow === true) {
      failures.push('readonly_mutated_plugin');
    }
    if (Number(harnessWrittenCount) > 0) {
      failures.push(`readonly_mutated_harnesses:${harnessWrittenCount}`);
    }
    if (autoconnect && autoconnect.bootstrap && (autoconnect.bootstrap.bridgeStarted || autoconnect.bootstrap.placeOpened)) {
      failures.push('readonly_mutated_runtime');
    }
  }

  return {
    ok: failures.length === 0,
    checker: 'independent_onboarding_v1',
    expectedReady,
    failures,
  };
}

module.exports = {
  independentCheckPluginDeploy,
  independentCheckOnboardingWitness,
};
