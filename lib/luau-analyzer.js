'use strict';

function stripStringsAndComments(source) {
  let out = '';
  let i = 0;
  const n = source.length;
  let line = 1;
  const unclosed = [];

  const matchLongBracket = (pos) => {
    if (source[pos] !== '[') return -1;
    let j = pos + 1;
    while (j < n && source[j] === '=') j++;
    return source[j] === '[' ? j - pos - 1 : -1;
  };

  const skipLongString = (pos, eqCount, startLine, kind) => {
    const closeToken = ']' + '='.repeat(eqCount) + ']';
    const endIdx = source.indexOf(closeToken, pos);
    if (endIdx === -1) {
      unclosed.push({
        severity: 'error',
        code: kind === 'comment' ? 'UNCLOSED_LONG_COMMENT' : 'UNCLOSED_LONG_STRING',
        line: startLine,
        message: `Unclosed multi-line ${kind} starting at line ${startLine}.`,
        suggestion: `Close it with ${closeToken}.`,
      });
      const rest = source.slice(pos);
      for (const ch of rest) {
        if (ch === '\n') {
          line++;
          out += '\n';
        } else {
          out += ' ';
        }
      }
      return n;
    }
    const span = source.slice(pos, endIdx + closeToken.length);
    for (const ch of span) {
      if (ch === '\n') {
        line++;
        out += '\n';
      } else {
        out += ' ';
      }
    }
    return endIdx + closeToken.length;
  };

  while (i < n) {
    const ch = source[i];
    const next = source[i + 1];

    if (ch === '\n') {
      line++;
      out += '\n';
      i++;
      continue;
    }

    // Comments
    if (ch === '-' && next === '-') {
      const eqCount = matchLongBracket(i + 2);
      if (eqCount >= 0) {
        out += '  ';
        i = skipLongString(i + 4 + eqCount, eqCount, line, 'comment');
        continue;
      }
      while (i < n && source[i] !== '\n') {
        out += ' ';
        i++;
      }
      continue;
    }

    // Long string [[ ... ]]
    const eqCount = matchLongBracket(i);
    if (eqCount >= 0) {
      out += '"';
      i = skipLongString(i + 2 + eqCount, eqCount, line, 'string');
      continue;
    }

    // Quoted or interpolated string
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      const startLine = line;
      out += '"';
      i++;
      let closed = false;
      while (i < n) {
        const c = source[i];
        if (c === '\\') {
          out += '  ';
          i += 2;
          continue;
        }
        if (c === '\n') {
          if (quote !== '`') break;
          line++;
          out += '\n';
          i++;
          continue;
        }
        if (c === quote) {
          out += '"';
          i++;
          closed = true;
          break;
        }
        out += ' ';
        i++;
      }
      if (!closed) {
        unclosed.push({
          severity: 'error',
          code: 'UNCLOSED_STRING',
          line: startLine,
          message: `Unclosed string literal (${quote}) at line ${startLine}.`,
          suggestion: `Add a matching closing ${quote}.`,
        });
      }
      continue;
    }

    out += ch;
    i++;
  }

  return { cleaned: out, unclosed };
}

function checkDelimitersAndBlocks(cleaned) {
  const issues = [];
  const delimStack = [];
  const pairs = { '(': ')', '[': ']', '{': '}' };
  const closeToOpen = { ')': '(', ']': '[', '}': '{' };

  let line = 1;
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (ch === '\n') {
      line++;
      continue;
    }
    if (pairs[ch]) {
      delimStack.push({ ch, line });
    } else if (closeToOpen[ch]) {
      const top = delimStack[delimStack.length - 1];
      if (!top || top.ch !== closeToOpen[ch]) {
        issues.push({
          severity: 'error',
          code: 'UNMATCHED_DELIMITER',
          line,
          message: `Unexpected closing "${ch}" at line ${line}.`,
          suggestion: 'Check matching parentheses, brackets, or braces.',
        });
      } else {
        delimStack.pop();
      }
    }
  }
  for (const unclosed of delimStack) {
    issues.push({
      severity: 'error',
      code: 'UNCLOSED_DELIMITER',
      line: unclosed.line,
      message: `Unclosed "${unclosed.ch}" opened at line ${unclosed.line}.`,
      suggestion: `Add matching "${pairs[unclosed.ch]}".`,
    });
  }

  // Block balance tracking (supports Luau inline if-expressions!)
  const blockStack = [];
  const tokenRe = /"[^"]*"|\b[A-Za-z_]\w*\b|\b\d+\b|[=({,;)\]}]/g;
  const lines = cleaned.split('\n');
  let functionCount = 0;
  let prevToken = null;

  for (let idx = 0; idx < lines.length; idx++) {
    const lineNo = idx + 1;
    const text = lines[idx];
    let match;
    tokenRe.lastIndex = 0;
    while ((match = tokenRe.exec(text)) !== null) {
      const tok = match[0];

      if (tok === 'function') {
        functionCount++;
        blockStack.push({ kind: 'function', line: lineNo });
      } else if (tok === 'if') {
        // Inline Luau expression: `local x = if cond then a else b` has no `end`
        const isInlineExpr = prevToken === '=' || prevToken === '(' || prevToken === ',' || prevToken === '{' || prevToken === 'return';
        if (!isInlineExpr) {
          blockStack.push({ kind: 'if', line: lineNo });
        }
      } else if (tok === 'for' || tok === 'while') {
        blockStack.push({ kind: tok, line: lineNo, waitingDo: true });
      } else if (tok === 'do') {
        const top = blockStack[blockStack.length - 1];
        if (top && (top.kind === 'for' || top.kind === 'while') && top.waitingDo) {
          top.waitingDo = false;
        } else {
          blockStack.push({ kind: 'do', line: lineNo });
        }
      } else if (tok === 'repeat') {
        blockStack.push({ kind: 'repeat', line: lineNo });
      } else if (tok === 'until') {
        const top = blockStack[blockStack.length - 1];
        if (!top || top.kind !== 'repeat') {
          issues.push({
            severity: 'error',
            code: 'UNMATCHED_UNTIL',
            line: lineNo,
            message: `Unexpected "until" without matching "repeat" at line ${lineNo}.`,
            suggestion: 'Pair every "until" with an earlier "repeat".',
          });
        } else {
          blockStack.pop();
        }
      } else if (tok === 'end') {
        const top = blockStack[blockStack.length - 1];
        if (!top || top.kind === 'repeat') {
          issues.push({
            severity: 'error',
            code: 'UNMATCHED_END',
            line: lineNo,
            message: `Extra "end" with no open block at line ${lineNo}.`,
            suggestion: 'Remove the extra "end" or add the missing block opener.',
          });
        } else {
          blockStack.pop();
        }
      }

      prevToken = tok;
    }
  }

  for (const open of blockStack) {
    issues.push({
      severity: 'error',
      code: 'UNCLOSED_BLOCK',
      line: open.line,
      message: `Unclosed "${open.kind}" block started at line ${open.line}.`,
      suggestion: open.kind === 'repeat' ? 'Close with "until <condition>".' : 'Close with "end".',
    });
  }

  return { issues, functionCount };
}

function analyzeLuau(source, { scriptType = 'auto' } = {}) {
  if (typeof source !== 'string') {
    return {
      ok: false,
      error: 'source must be a string',
    };
  }

  const issues = [];
  const { cleaned, unclosed } = stripStringsAndComments(source);
  issues.push(...unclosed);

  const { issues: structuralIssues, functionCount } = checkDelimitersAndBlocks(cleaned);
  issues.push(...structuralIssues);

  const lines = cleaned.split('\n');
  const rawLines = source.split('\n');
  const hasStrictMode = /^\s*--!strict\b/m.test(source);

  // Detect services used
  const serviceSet = new Set();
  const svcRe = /GetService\s*\(\s*["']([^"']+)["']\s*\)/g;
  let m;
  while ((m = svcRe.exec(source)) !== null) {
    serviceSet.add(m[1]);
  }

  // Line-by-line Roblox API, security, and performance checks
  for (let idx = 0; idx < lines.length; idx++) {
    const lineNo = idx + 1;
    const line = lines[idx];
    const raw = rawLines[idx];

    // Deprecated globals
    if (/(^|[^\w.:])wait\s*\(/.test(line)) {
      issues.push({
        severity: 'warning',
        code: 'DEPRECATED_WAIT',
        line: lineNo,
        message: 'Legacy wait() is deprecated in Roblox Luau.',
        suggestion: 'Replace wait() with task.wait().',
      });
    }
    if (/(^|[^\w.:])spawn\s*\(/.test(line)) {
      issues.push({
        severity: 'warning',
        code: 'DEPRECATED_SPAWN',
        line: lineNo,
        message: 'Legacy spawn() is deprecated in Roblox Luau.',
        suggestion: 'Replace spawn() with task.spawn().',
      });
    }
    if (/(^|[^\w.:])delay\s*\(/.test(line)) {
      issues.push({
        severity: 'warning',
        code: 'DEPRECATED_DELAY',
        line: lineNo,
        message: 'Legacy delay() is deprecated in Roblox Luau.',
        suggestion: 'Replace delay() with task.delay().',
      });
    }
    if (/\bgame\.Workspace\b/.test(line)) {
      issues.push({
        severity: 'info',
        code: 'PREFER_WORKSPACE_GLOBAL',
        line: lineNo,
        message: 'Prefer the built-in `workspace` global over `game.Workspace`.',
        suggestion: 'Use `workspace` directly.',
      });
    }
    if (/\bInstance\.new\s*\(\s*"[^"]*"\s*,/.test(line)) {
      issues.push({
        severity: 'warning',
        code: 'INSTANCE_NEW_PARENT_ARG',
        line: lineNo,
        message: 'Passing parent as the second argument to Instance.new() hurts performance.',
        suggestion: 'Configure properties first, then set `instance.Parent = parent` last.',
      });
    }
    if (/\b(BodyVelocity|BodyPosition|BodyGyro|BodyForce)\b/.test(raw)) {
      issues.push({
        severity: 'warning',
        code: 'DEPRECATED_BODY_MOVER',
        line: lineNo,
        message: 'Legacy BodyMover instances are deprecated.',
        suggestion: 'Use constraint-based movers: LinearVelocity, AlignPosition, AlignOrientation, or VectorForce.',
      });
    }
    if (/\bloadstring\s*\(/.test(line)) {
      issues.push({
        severity: 'warning',
        code: 'LOADSTRING_SECURITY',
        line: lineNo,
        message: 'loadstring() is a security risk and disabled by default in Roblox.',
        suggestion: 'Use ModuleScripts or declarative tables instead of dynamic code execution.',
      });
    }

    // Client-server boundary checks
    if (scriptType === 'LocalScript') {
      if (/\b(ServerStorage|ServerScriptService|DataStoreService|MessagingService)\b/.test(raw)) {
        issues.push({
          severity: 'error',
          code: 'CLIENT_SERVER_BOUNDARY',
          line: lineNo,
          message: 'LocalScript cannot access server-only services (ServerStorage, ServerScriptService, DataStoreService, MessagingService).',
          suggestion: 'Move this logic to a Server Script and communicate via RemoteEvent or RemoteFunction in ReplicatedStorage.',
        });
      }
    } else if (scriptType === 'Script') {
      if (/\bPlayers\.LocalPlayer\b|\bLocalPlayer\b/.test(line)) {
        issues.push({
          severity: 'error',
          code: 'SERVER_LOCALPLAYER_ACCESS',
          line: lineNo,
          message: 'Players.LocalPlayer is always nil in a Server Script.',
          suggestion: 'Get the player from PlayerAdded, RemoteEvent.OnServerEvent, or Players:GetPlayerFromCharacter().',
        });
      }
      if (/\bUserInputService\b/.test(raw)) {
        issues.push({
          severity: 'error',
          code: 'SERVER_INPUT_SERVICE',
          line: lineNo,
          message: 'UserInputService only works on the client (LocalScript).',
          suggestion: 'Capture input in a LocalScript and send validated intent to the server via RemoteEvent.',
        });
      }
    }
  }

  // Whole-file pattern checks
  const whileMatch = /\bwhile\s+true\s+do\b/.exec(cleaned);
  if (whileMatch) {
    const afterLoopStart = cleaned.slice(whileMatch.index + whileMatch[0].length);
    if (!/\b(task\.wait|wait|RunService|break|return)\b/.test(afterLoopStart)) {
      issues.push({
        severity: 'error',
        code: 'INFINITE_LOOP_NO_YIELD',
        line: lines.findIndex((l) => /\bwhile\s+true\s+do\b/.test(l)) + 1,
        message: '`while true do` loop has no task.wait() or break and will exhaust script execution timeout.',
        suggestion: 'Add `task.wait(...)` inside the loop or use `RunService.Heartbeat:Connect(...)`.',
      });
    }
  }

  if (/[:.](GetAsync|SetAsync|UpdateAsync|RemoveAsync)\s*\(/.test(cleaned) && !/\b(pcall|xpcall)\b/.test(cleaned)) {
    issues.push({
      severity: 'warning',
      code: 'DATASTORE_WITHOUT_PCALL',
      line: lines.findIndex((l) => /[:.](GetAsync|SetAsync|UpdateAsync|RemoveAsync)\s*\(/.test(l)) + 1,
      message: 'DataStore network calls can fail and must be wrapped in pcall().',
      suggestion: 'Wrap DataStore calls in `local success, result = pcall(function() ... end)` with retries.',
    });
  }

  if (/\.OnServerEvent\s*:\s*Connect\s*\(/.test(cleaned) && !/\btypeof\s*\(/.test(cleaned)) {
    issues.push({
      severity: 'warning',
      code: 'UNVALIDATED_REMOTE_EVENT',
      line: lines.findIndex((l) => /\.OnServerEvent\s*:\s*Connect\s*\(/.test(l)) + 1,
      message: 'RemoteEvent.OnServerEvent handler should validate client arguments with typeof() and bounds checks.',
      suggestion: 'Never trust client input; verify argument types, ranges, and rate limits on the server.',
    });
  }

  if (/\.Touched\s*:\s*Connect\s*\(/.test(cleaned) && !/debounce|cooldown|lastTouch|os\.clock|tick/i.test(source)) {
    issues.push({
      severity: 'info',
      code: 'TOUCHED_WITHOUT_DEBOUNCE',
      line: lines.findIndex((l) => /\.Touched\s*:\s*Connect\s*\(/.test(l)) + 1,
      message: 'BasePart.Touched fires rapidly multiple times per contact; consider adding a debounce table.',
      suggestion: 'Track per-player cooldown timestamps with `os.clock()` before running the touch action.',
    });
  }

  if (scriptType === 'ModuleScript' && !/\breturn\b/.test(cleaned)) {
    issues.push({
      severity: 'error',
      code: 'MODULE_MISSING_RETURN',
      line: Math.max(1, lines.length),
      message: 'ModuleScript must return exactly one value (typically a table or function).',
      suggestion: 'Add `return ModuleName` at the end of the file.',
    });
  }

  const counts = {
    errors: issues.filter((x) => x.severity === 'error').length,
    warnings: issues.filter((x) => x.severity === 'warning').length,
    info: issues.filter((x) => x.severity === 'info').length,
  };

  return {
    ok: counts.errors === 0,
    valid: counts.errors === 0,
    scriptType,
    counts,
    issues,
    stats: {
      lines: rawLines.length,
      functions: functionCount,
      servicesUsed: Array.from(serviceSet),
      hasStrictMode,
    },
  };
}

module.exports = {
  analyzeLuau,
};
