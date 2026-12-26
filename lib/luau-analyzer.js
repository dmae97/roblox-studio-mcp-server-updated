'use strict';

const LUAU_KEYWORDS = new Set([
  'and', 'break', 'do', 'else', 'elseif', 'end', 'false', 'for', 'function',
  'if', 'in', 'local', 'nil', 'not', 'or', 'repeat', 'return', 'then',
  'true', 'until', 'while',
]);

const INLINE_IF_TRIGGERS = new Set([
  '=', '(', '[', ',', '{', 'return', 'and', 'or', 'not', '::', 'interp_open',
  '+', '-', '*', '/', '//', '%', '^', '..', '==', '~=', '<', '<=', '>', '>=',
  '#', '+=', '-=', '*=', '/=', '//=', '%=', '^=', '..=',
]);

const STMT_BOUNDARY_KEYWORDS = new Set(['local', 'return', 'for', 'while', 'repeat', 'break', 'continue']);
const SERVER_ONLY_SERVICES = new Set([
  'ServerStorage', 'ServerScriptService', 'DataStoreService', 'MessagingService',
  'MemoryStoreService', 'AnalyticsService',
]);
const SERVER_ONLY_METHOD_CALLS = new Set([
  'RequestAsync', 'GetAsync', 'PostAsync',
  'AwardBadge', 'TeleportAsync', 'TeleportPartyAsync', 'ReserveServer',
]);
const PROTECTED_NETWORK_ASYNC_METHODS = new Set([
  'GetPolicyInfoForPlayerAsync', 'UserOwnsGamePassAsync', 'UserHasBadgeAsync',
  'AwardBadge', 'TeleportAsync', 'FilterStringAsync',
]);
const DEPRECATED_BODY_MOVERS = new Set(['BodyVelocity', 'BodyPosition', 'BodyGyro', 'BodyForce']);
const DATASTORE_METHODS = new Set(['GetAsync', 'SetAsync', 'UpdateAsync', 'RemoveAsync', 'IncrementAsync']);
const DEPRECATED_COLLISION_METHODS = new Set([
  'SetPartCollisionGroup',
  'RegisterCollisionGroup',
  'CollisionGroupSetCollidable',
]);

const MULTI_CHAR_OPS = [
  '...', '..=', '//=', '+=', '-=', '*=', '/=', '%=', '^=',
  '==', '~=', '<=', '>=', '..', '//', '::', '->',
];

function isIdentStart(ch) {
  return /[A-Za-z_]/.test(ch);
}

function isIdentPart(ch) {
  return /[A-Za-z0-9_]/.test(ch);
}

function isDigit(ch) {
  return ch >= '0' && ch <= '9';
}

function matchLongBracket(source, pos) {
  if (source[pos] !== '[') return -1;
  let j = pos + 1;
  while (j < source.length && source[j] === '=') j++;
  return source[j] === '[' ? j - pos - 1 : -1;
}

function unquoteString(raw) {
  if (raw.length >= 2 && (raw[0] === '"' || raw[0] === "'")) {
    return raw.slice(1, -1).replace(/\\(.)/g, '$1');
  }
  const eq = matchLongBracket(raw, 0);
  if (eq >= 0) {
    const close = ']' + '='.repeat(eq) + ']';
    const endIdx = raw.lastIndexOf(close);
    if (endIdx > eq + 1) return raw.slice(eq + 2, endIdx);
  }
  return raw;
}

function tokenizeLuau(source) {
  const tokens = [];
  const comments = [];
  const errors = [];
  const interpStack = [];
  const n = source.length;
  let i = 0;
  let line = 1;
  let col = 1;

  const advance = (count = 1) => {
    for (let k = 0; k < count && i < n; k++) {
      if (source[i] === '\n') {
        line++;
        col = 1;
      } else {
        col++;
      }
      i++;
    }
  };

  const lastMeaningful = () => tokens.length > 0 ? tokens[tokens.length - 1] : null;

  const scanLongSpan = (startLine, startCol, eqCount, kind) => {
    const closeToken = ']' + '='.repeat(eqCount) + ']';
    const startIdx = i;
    const endIdx = source.indexOf(closeToken, i);
    if (endIdx === -1) {
      errors.push({
        severity: 'error',
        code: kind === 'comment' ? 'UNCLOSED_LONG_COMMENT' : 'UNCLOSED_LONG_STRING',
        line: startLine,
        message: `Unclosed multi-line ${kind} starting at line ${startLine}.`,
        suggestion: `Close it with ${closeToken}.`,
      });
      const text = source.slice(startIdx);
      advance(n - i);
      return { text, closed: false };
    }
    const text = source.slice(startIdx, endIdx + closeToken.length);
    advance(endIdx + closeToken.length - i);
    return { text, closed: true };
  };

  const scanInterpolatedChunk = (startLine, startCol, opened) => {
    const chunkStart = i;
    while (i < n) {
      const ch = source[i];
      if (ch === '\\') {
        advance(Math.min(2, n - i));
        continue;
      }
      if (ch === '`') {
        const text = source.slice(chunkStart, i);
        if (opened) {
          tokens.push({ type: 'string', value: text, raw: '`' + text + '`', line: startLine, col: startCol, interp: true });
        } else {
          tokens.push({ type: 'interp_delim', value: 'interp_close', raw: text + '`', line, col });
        }
        advance(1);
        return 'closed';
      }
      if (ch === '{') {
        tokens.push({ type: 'interp_delim', value: 'interp_open', raw: source.slice(chunkStart, i) + '{', line, col });
        interpStack.push({ braceDepth: 0, startLine });
        advance(1);
        return 'expr';
      }
      advance(1);
    }
    errors.push({
      severity: 'error',
      code: 'UNCLOSED_STRING',
      line: startLine,
      message: `Unclosed interpolated string (\`) at line ${startLine}.`,
      suggestion: 'Add a matching closing `.',
    });
    return 'eof';
  };

  while (i < n) {
    const ch = source[i];
    const next = source[i + 1];

    // Whitespace
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\v') {
      advance(1);
      continue;
    }

    // Comments
    if (ch === '-' && next === '-') {
      const startLine = line;
      const startCol = col;
      advance(2);
      const eqCount = matchLongBracket(source, i);
      if (eqCount >= 0) {
        advance(2 + eqCount);
        const span = scanLongSpan(startLine, startCol, eqCount, 'comment');
        comments.push({ line: startLine, text: span.text });
        continue;
      }
      const cStart = i;
      while (i < n && source[i] !== '\n') advance(1);
      comments.push({ line: startLine, text: source.slice(cStart, i) });
      continue;
    }

    // Interpolated string backtick
    if (ch === '`') {
      const startLine = line;
      const startCol = col;
      advance(1);
      scanInterpolatedChunk(startLine, startCol, true);
      continue;
    }

    // Track braces when inside an interpolation expression
    if (ch === '{' && interpStack.length > 0) {
      interpStack[interpStack.length - 1].braceDepth++;
      tokens.push({ type: 'punct', value: '{', line, col });
      advance(1);
      continue;
    }

    if (ch === '}' && interpStack.length > 0) {
      const top = interpStack[interpStack.length - 1];
      if (top.braceDepth === 0) {
        interpStack.pop();
        const resumeLine = top.startLine;
        const resumeCol = col;
        advance(1);
        scanInterpolatedChunk(resumeLine, resumeCol, false);
        continue;
      }
      top.braceDepth--;
      tokens.push({ type: 'punct', value: '}', line, col });
      advance(1);
      continue;
    }

    // Long string [[ ... ]]
    const eqCount = matchLongBracket(source, i);
    if (eqCount >= 0) {
      const startLine = line;
      const startCol = col;
      const opener = '[' + '='.repeat(eqCount) + '[';
      advance(2 + eqCount);
      const span = scanLongSpan(startLine, startCol, eqCount, 'string');
      tokens.push({ type: 'string', value: opener + span.text, raw: opener + span.text, line: startLine, col: startCol });
      continue;
    }

    // Quoted string '...' or "..."
    if (ch === '"' || ch === "'") {
      const quote = ch;
      const startLine = line;
      const startCol = col;
      const startIdx = i;
      advance(1);
      let closed = false;
      while (i < n) {
        const c = source[i];
        if (c === '\\') {
          advance(Math.min(2, n - i));
          continue;
        }
        if (c === '\n') {
          break;
        }
        if (c === quote) {
          advance(1);
          closed = true;
          break;
        }
        advance(1);
      }
      const raw = source.slice(startIdx, i);
      if (!closed) {
        errors.push({
          severity: 'error',
          code: 'UNCLOSED_STRING',
          line: startLine,
          message: `Unclosed string literal (${quote}) at line ${startLine}.`,
          suggestion: `Add a matching closing ${quote}.`,
        });
      }
      tokens.push({ type: 'string', value: unquoteString(raw), raw, line: startLine, col: startCol });
      continue;
    }

    // Numbers
    if (isDigit(ch) || (ch === '.' && isDigit(next))) {
      const startLine = line;
      const startCol = col;
      const startIdx = i;
      if (ch === '0' && (next === 'x' || next === 'X')) {
        advance(2);
        while (i < n && /[0-9A-Fa-f_]/.test(source[i])) advance(1);
      } else if (ch === '0' && (next === 'b' || next === 'B')) {
        advance(2);
        while (i < n && /[01_]/.test(source[i])) advance(1);
      } else {
        while (i < n && /[0-9_]/.test(source[i])) advance(1);
        if (source[i] === '.' && source[i + 1] !== '.') {
          advance(1);
          while (i < n && /[0-9_]/.test(source[i])) advance(1);
        }
        if (source[i] === 'e' || source[i] === 'E') {
          advance(1);
          if (source[i] === '+' || source[i] === '-') advance(1);
          while (i < n && /[0-9_]/.test(source[i])) advance(1);
        }
      }
      tokens.push({ type: 'number', value: source.slice(startIdx, i), line: startLine, col: startCol });
      continue;
    }

    // Identifiers & keywords (member names after `.` or `:` are field_ident!)
    if (isIdentStart(ch)) {
      const startLine = line;
      const startCol = col;
      const startIdx = i;
      advance(1);
      while (i < n && isIdentPart(source[i])) advance(1);
      const val = source.slice(startIdx, i);
      const prev = lastMeaningful();
      if (prev && (prev.value === '.' || prev.value === ':')) {
        tokens.push({ type: 'field_ident', value: val, line: startLine, col: startCol });
      } else if (LUAU_KEYWORDS.has(val)) {
        tokens.push({ type: 'keyword', value: val, line: startLine, col: startCol });
      } else {
        tokens.push({ type: 'ident', value: val, line: startLine, col: startCol });
      }
      continue;
    }

    // Multi-char operators
    let matchedOp = null;
    for (const op of MULTI_CHAR_OPS) {
      if (source.startsWith(op, i)) {
        matchedOp = op;
        break;
      }
    }
    if (matchedOp) {
      tokens.push({ type: 'op', value: matchedOp, line, col });
      advance(matchedOp.length);
      continue;
    }

    // Single-char punctuation / operators
    if ('(){}[],;.:'.includes(ch)) {
      tokens.push({ type: 'punct', value: ch, line, col });
      advance(1);
      continue;
    }
    if ('+-*/%^#=<>~'.includes(ch)) {
      tokens.push({ type: 'op', value: ch, line, col });
      advance(1);
      continue;
    }

    // Unknown/other character
    tokens.push({ type: 'other', value: ch, line, col });
    advance(1);
  }

  for (const openInterp of interpStack) {
    errors.push({
      severity: 'error',
      code: 'UNCLOSED_STRING',
      line: openInterp.startLine,
      message: `Unclosed interpolation expression in string starting at line ${openInterp.startLine}.`,
      suggestion: 'Close the `{...}` expression and matching backtick.',
    });
  }

  return { tokens, comments, errors };
}

function parseBlocksAndDelimiters(tokens) {
  const issues = [];
  const delimStack = [];
  const blockStack = [];
  const inlineIfStack = [];
  const spans = [];
  const pairs = { '(': ')', '[': ']', '{': '}' };
  const closeToOpen = { ')': '(', ']': '[', '}': '{' };

  let functionCount = 0;

  const popFinishedInlineIfs = (depth, bDepth) => {
    while (
      inlineIfStack.length > 0 &&
      inlineIfStack[inlineIfStack.length - 1].delimDepth === depth &&
      inlineIfStack[inlineIfStack.length - 1].blockDepth === bDepth &&
      inlineIfStack[inlineIfStack.length - 1].state === 'else'
    ) {
      inlineIfStack.pop();
    }
  };

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const prev = i > 0 ? tokens[i - 1] : null;
    const prevVal = prev ? prev.value : null;

    if (tok.type === 'interp_delim') {
      if (tok.value === 'interp_open') {
        delimStack.push({ ch: 'interp', line: tok.line, tokenIdx: i });
      } else if (tok.value === 'interp_close') {
        popFinishedInlineIfs(delimStack.length, blockStack.length);
        const top = delimStack[delimStack.length - 1];
        if (top && top.ch === 'interp') {
          delimStack.pop();
        } else {
          issues.push({
            severity: 'error',
            code: 'UNMATCHED_DELIMITER',
            line: tok.line,
            message: `Unexpected closing interpolation at line ${tok.line}.`,
            suggestion: 'Check matching backtick and brace expressions.',
          });
        }
      }
      continue;
    }

    if (tok.type === 'punct' && pairs[tok.value]) {
      delimStack.push({ ch: tok.value, line: tok.line, tokenIdx: i });
      continue;
    }

    if (tok.type === 'punct' && closeToOpen[tok.value]) {
      popFinishedInlineIfs(delimStack.length, blockStack.length);
      const top = delimStack[delimStack.length - 1];
      if (!top || top.ch !== closeToOpen[tok.value]) {
        issues.push({
          severity: 'error',
          code: 'UNMATCHED_DELIMITER',
          line: tok.line,
          message: `Unexpected closing "${tok.value}" at line ${tok.line}.`,
          suggestion: 'Check matching parentheses, brackets, or braces.',
        });
      } else {
        delimStack.pop();
      }
      continue;
    }

    if (tok.type === 'punct' && (tok.value === ',' || tok.value === ';')) {
      popFinishedInlineIfs(delimStack.length, blockStack.length);
      continue;
    }

    if (tok.type === 'ident' && STMT_BOUNDARY_KEYWORDS.has(tok.value)) {
      popFinishedInlineIfs(delimStack.length, blockStack.length);
      continue;
    }

    if (tok.type !== 'keyword') continue;

    if (STMT_BOUNDARY_KEYWORDS.has(tok.value) && tok.value !== 'for' && tok.value !== 'while' && tok.value !== 'repeat') {
      popFinishedInlineIfs(delimStack.length, blockStack.length);
    }

    if (tok.value === 'function') {
      functionCount++;
      blockStack.push({ kind: 'function', line: tok.line, startIdx: i });
    } else if (tok.value === 'if') {
      const topInline = inlineIfStack[inlineIfStack.length - 1];
      const inInlineBranch = Boolean(
        topInline &&
        topInline.delimDepth === delimStack.length &&
        topInline.blockDepth === blockStack.length &&
        (prevVal === 'then' || prevVal === 'else' || prevVal === 'elseif')
      );
      const triggeredByOp = Boolean(prevVal && INLINE_IF_TRIGGERS.has(prevVal));
      if (triggeredByOp || inInlineBranch) {
        inlineIfStack.push({
          state: 'cond',
          delimDepth: delimStack.length,
          blockDepth: blockStack.length,
          line: tok.line,
        });
      } else {
        blockStack.push({ kind: 'if', line: tok.line, startIdx: i });
      }
    } else if (tok.value === 'then') {
      const topInline = inlineIfStack[inlineIfStack.length - 1];
      if (
        topInline &&
        topInline.delimDepth === delimStack.length &&
        topInline.blockDepth === blockStack.length &&
        topInline.state === 'cond'
      ) {
        topInline.state = 'then';
      }
    } else if (tok.value === 'elseif') {
      const topInline = inlineIfStack[inlineIfStack.length - 1];
      if (
        topInline &&
        topInline.delimDepth === delimStack.length &&
        topInline.blockDepth === blockStack.length &&
        (topInline.state === 'then' || topInline.state === 'else')
      ) {
        if (topInline.state === 'else') {
          inlineIfStack.pop();
          const outer = inlineIfStack[inlineIfStack.length - 1];
          if (outer && outer.delimDepth === delimStack.length && outer.blockDepth === blockStack.length) {
            outer.state = 'cond';
          }
        } else {
          topInline.state = 'cond';
        }
      }
    } else if (tok.value === 'else') {
      // Unwind completed inner inline-if expressions waiting in `else` state
      while (
        inlineIfStack.length > 0 &&
        inlineIfStack[inlineIfStack.length - 1].delimDepth === delimStack.length &&
        inlineIfStack[inlineIfStack.length - 1].blockDepth === blockStack.length &&
        inlineIfStack[inlineIfStack.length - 1].state === 'else'
      ) {
        inlineIfStack.pop();
      }
      const topInline = inlineIfStack[inlineIfStack.length - 1];
      if (
        topInline &&
        topInline.delimDepth === delimStack.length &&
        topInline.blockDepth === blockStack.length &&
        topInline.state === 'then'
      ) {
        topInline.state = 'else';
      }
    } else if (tok.value === 'for' || tok.value === 'while') {
      popFinishedInlineIfs(delimStack.length, blockStack.length);
      blockStack.push({ kind: tok.value, line: tok.line, startIdx: i, waitingDo: true });
    } else if (tok.value === 'do') {
      const top = blockStack[blockStack.length - 1];
      if (top && (top.kind === 'for' || top.kind === 'while') && top.waitingDo) {
        top.waitingDo = false;
        top.bodyStartIdx = i + 1;
      } else {
        blockStack.push({ kind: 'do', line: tok.line, startIdx: i, bodyStartIdx: i + 1 });
      }
    } else if (tok.value === 'repeat') {
      popFinishedInlineIfs(delimStack.length, blockStack.length);
      blockStack.push({ kind: 'repeat', line: tok.line, startIdx: i, bodyStartIdx: i + 1 });
    } else if (tok.value === 'until') {
      popFinishedInlineIfs(delimStack.length, blockStack.length);
      const top = blockStack[blockStack.length - 1];
      if (!top || top.kind !== 'repeat') {
        issues.push({
          severity: 'error',
          code: 'UNMATCHED_UNTIL',
          line: tok.line,
          message: `Unexpected "until" without matching "repeat" at line ${tok.line}.`,
          suggestion: 'Pair every "until" with an earlier "repeat".',
        });
      } else {
        blockStack.pop();
        spans.push({
          kind: 'repeat',
          startIdx: top.startIdx,
          bodyStartIdx: top.bodyStartIdx,
          endIdx: i,
          startLine: top.line,
          endLine: tok.line,
        });
      }
    } else if (tok.value === 'end') {
      popFinishedInlineIfs(delimStack.length, blockStack.length);
      const top = blockStack[blockStack.length - 1];
      if (!top || top.kind === 'repeat') {
        issues.push({
          severity: 'error',
          code: 'UNMATCHED_END',
          line: tok.line,
          message: `Extra "end" with no open block at line ${tok.line}.`,
          suggestion: 'Remove the extra "end" or add the missing block opener.',
        });
      } else {
        blockStack.pop();
        spans.push({
          kind: top.kind,
          startIdx: top.startIdx,
          bodyStartIdx: top.bodyStartIdx ?? top.startIdx + 1,
          endIdx: i,
          startLine: top.line,
          endLine: tok.line,
        });
      }
    }
  }

  for (const unclosed of delimStack) {
    if (unclosed.ch === 'interp') continue;
    issues.push({
      severity: 'error',
      code: 'UNCLOSED_DELIMITER',
      line: unclosed.line,
      message: `Unclosed "${unclosed.ch}" opened at line ${unclosed.line}.`,
      suggestion: `Add matching "${pairs[unclosed.ch]}".`,
    });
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

  return { issues, functionCount, spans };
}

function findMatchingCloseParen(tokens, openParenIdx) {
  let depth = 0;
  for (let i = openParenIdx; i < tokens.length; i++) {
    if (tokens[i].type === 'punct' && tokens[i].value === '(') depth++;
    else if (tokens[i].type === 'punct' && tokens[i].value === ')') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function collectCallArgRanges(tokens, fnNames) {
  const ranges = [];
  for (let i = 0; i < tokens.length - 1; i++) {
    const t = tokens[i];
    if (t.type === 'ident' && fnNames.has(t.value) && tokens[i + 1].type === 'punct' && tokens[i + 1].value === '(') {
      const closeIdx = findMatchingCloseParen(tokens, i + 1);
      if (closeIdx > i + 1) {
        ranges.push({ fn: t.value, startIdx: i + 1, endIdx: closeIdx });
      }
    } else if (
      t.type === 'ident' &&
      tokens[i + 1] && (tokens[i + 1].value === '.' || tokens[i + 1].value === ':') &&
      tokens[i + 2] && tokens[i + 2].type === 'field_ident' &&
      tokens[i + 3] && tokens[i + 3].type === 'punct' && tokens[i + 3].value === '(' &&
      fnNames.has(`${t.value}.${tokens[i + 2].value}`)
    ) {
      const closeIdx = findMatchingCloseParen(tokens, i + 3);
      if (closeIdx > i + 3) {
        ranges.push({ fn: `${t.value}.${tokens[i + 2].value}`, startIdx: i + 3, endIdx: closeIdx });
      }
    }
  }
  return ranges;
}

function resolveFunctionBindings(tokens, spans) {
  const map = new Map();
  for (const s of spans) {
    if (s.kind !== 'function') continue;
    const names = [];
    const t1 = tokens[s.startIdx + 1];
    const t2 = tokens[s.startIdx + 2];
    const t3 = tokens[s.startIdx + 3];
    if (t1 && t1.type === 'ident' && t2 && (t2.value === '.' || t2.value === ':') && t3 && t3.type === 'field_ident') {
      names.push(`${t1.value}.${t3.value}`, t3.value);
    } else if (t1 && t1.type === 'ident') {
      names.push(t1.value);
    } else {
      const p1 = s.startIdx > 0 ? tokens[s.startIdx - 1] : null;
      const p2 = s.startIdx > 1 ? tokens[s.startIdx - 2] : null;
      const p3 = s.startIdx > 2 ? tokens[s.startIdx - 3] : null;
      const p4 = s.startIdx > 3 ? tokens[s.startIdx - 4] : null;
      if (p1 && p1.value === '=') {
        if (p2 && p2.type === 'field_ident' && p3 && p3.value === '.' && p4 && p4.type === 'ident') {
          names.push(`${p4.value}.${p2.value}`, p2.value);
        } else if (p2 && p2.type === 'ident') {
          names.push(p2.value);
        }
      }
    }
    if (names.length > 0) map.set(s, names);
  }
  return map;
}

function stripOuterParens(tokList) {
  let start = 0;
  let end = tokList.length - 1;
  while (start < end && tokList[start].value === '(' && tokList[end].value === ')') {
    let depth = 0;
    let wrapsAll = true;
    for (let i = start; i <= end; i++) {
      if (tokList[i].value === '(') depth++;
      else if (tokList[i].value === ')') depth--;
      if (depth === 0 && i < end) {
        wrapsAll = false;
        break;
      }
    }
    if (!wrapsAll) break;
    start++;
    end--;
  }
  return tokList.slice(start, end + 1);
}

function isAlwaysTrueCondition(condTokens) {
  const core = stripOuterParens(condTokens);
  if (core.length === 1 && core[0].type === 'keyword' && core[0].value === 'true') return true;
  if (core.length === 2 && core[0].type === 'keyword' && core[0].value === 'not' && core[1].type === 'keyword' && core[1].value === 'false') return true;
  return false;
}

function isAlwaysFalseCondition(tokens, untilIdx) {
  const condTokens = [];
  const startLine = tokens[untilIdx].line;
  for (let i = untilIdx + 1; i < tokens.length; i++) {
    const tk = tokens[i];
    if (tk.value === ';' || tk.value === 'end' || (STMT_BOUNDARY_KEYWORDS.has(tk.value) && tk.line !== startLine)) break;
    if (tk.line !== startLine && condTokens.length > 0) break;
    condTokens.push(tk);
  }
  const core = stripOuterParens(condTokens);
  if (core.length === 1 && core[0].type === 'keyword' && core[0].value === 'false') return true;
  if (core.length === 2 && core[0].type === 'keyword' && core[0].value === 'not' && core[1].type === 'keyword' && core[1].value === 'true') return true;
  return false;
}

function isInsideRanges(idx, ranges) {
  return ranges.some((r) => idx > r.startIdx && idx < r.endIdx);
}

function findEnclosingFunctionNames(tokens, spans, idx) {
  const names = new Set();
  for (const s of spans) {
    if (s.kind !== 'function') continue;
    if (idx > s.startIdx && idx < s.endIdx) {
      const prev = s.startIdx > 0 ? tokens[s.startIdx - 1] : null;
      const prev2 = s.startIdx > 1 ? tokens[s.startIdx - 2] : null;
      if (prev && prev.value === '=') {
        if (prev2 && prev2.type === 'ident') names.add(prev2.value);
      } else {
        const next = tokens[s.startIdx + 1];
        if (next && (next.type === 'ident' || next.type === 'field_ident')) names.add(next.value);
      }
    }
  }
  return names;
}

function countTopLevelArgs(tokens, openParenIdx, closeParenIdx) {
  if (closeParenIdx <= openParenIdx + 1) return 0;
  let depth = 0;
  let count = 1;
  for (let i = openParenIdx + 1; i < closeParenIdx; i++) {
    const v = tokens[i].value;
    if (tokens[i].type === 'punct') {
      if (v === '(' || v === '[' || v === '{') depth++;
      else if (v === ')' || v === ']' || v === '}') depth--;
      else if (v === ',' && depth === 0) count++;
    }
  }
  return count;
}

function isInsideFunctionSpan(spans, idx) {
  return spans.some((s) => s.kind === 'function' && idx > s.startIdx && idx < s.endIdx);
}

function hasYieldOrExitInRange(tokens, startIdx, endIdx, spans = []) {
  const nestedFnRanges = spans.filter((s) => s.kind === 'function' && s.startIdx >= startIdx && s.endIdx <= endIdx);
  const nestedLoopRanges = spans.filter((s) => (s.kind === 'while' || s.kind === 'for' || s.kind === 'repeat') && s.startIdx >= startIdx && s.endIdx <= endIdx);
  const inRanges = (idx, list) => list.some((s) => idx >= s.startIdx && idx <= s.endIdx);

  for (let i = startIdx; i < endIdx; i++) {
    if (inRanges(i, nestedFnRanges)) continue;
    const t = tokens[i];
    if (t.type === 'keyword' && t.value === 'return') return true;
    if (t.type === 'keyword' && t.value === 'break' && !inRanges(i, nestedLoopRanges)) return true;
    const next = tokens[i + 1];
    if (t.type === 'ident' && t.value === 'wait' && next && next.value === '(') return true;
    if (t.type === 'field_ident' && (t.value === 'wait' || t.value === 'Wait' || t.value === 'yield')) {
      const prev = i > 0 ? tokens[i - 1] : null;
      const owner = i > 1 ? tokens[i - 2] : null;
      if (prev && prev.value === ':' && t.value === 'Wait' && next && next.value === '(') return true;
      if (prev && prev.value === '.' && t.value === 'wait' && owner && owner.value === 'task' && next && next.value === '(') return true;
      if (prev && prev.value === '.' && t.value === 'yield' && owner && owner.value === 'coroutine' && next && next.value === '(') return true;
    }
  }
  return false;
}

function collectTypeAliasTokenIndices(tokens) {
  const indices = new Set();
  const contPrev = new Set(['=', '|', '&', '->', '::', ',']);
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type === 'ident' && t.value === 'type' && tokens[i + 1] && tokens[i + 1].type === 'ident') {
      const prev = i > 0 ? tokens[i - 1] : null;
      const isStmtStart = !prev || prev.line !== t.line || prev.value === ';' ||
        (prev.type === 'ident' && prev.value === 'export') ||
        (prev.type === 'keyword' && (prev.value === 'then' || prev.value === 'do' || prev.value === 'else' || prev.value === 'repeat')) ||
        prev.value === ')';
      if (!isStmtStart) continue;
      let eqIdx = -1;
      for (let j = i + 2; j < Math.min(tokens.length, i + 16); j++) {
        if (tokens[j].value === '=') { eqIdx = j; break; }
        if (tokens[j].line !== t.line && tokens[j].value !== '<' && tokens[j].value !== '>') break;
      }
      if (eqIdx === -1) continue;
      indices.add(i);
      let depth = 0;
      for (let j = eqIdx + 1; j < tokens.length; j++) {
        const cur = tokens[j];
        const prevTok = tokens[j - 1];
        if (cur.value === '(' || cur.value === '{' || cur.value === '<') depth++;
        else if ((cur.value === ')' || cur.value === '}' || cur.value === '>') && depth > 0) depth--;
        else if (depth === 0 && cur.line !== prevTok.line && !contPrev.has(prevTok.value) && !(prevTok.value === 'typeof' && cur.value === '(')) {
          break;
        }
        indices.add(j);
        if (depth === 0 && cur.value === ';') break;
      }
    }
  }
  return indices;
}

function hasValidationInRange(tokens, startIdx, endIdx, helperFnNames, typeAliasTokens = null) {
  const aliasSet = typeAliasTokens || collectTypeAliasTokenIndices(tokens);
  for (let i = startIdx; i < endIdx; i++) {
    if (aliasSet.has(i)) continue;
    const t = tokens[i];
    const next = tokens[i + 1];
    if (t.type === 'ident' && (t.value === 'typeof' || t.value === 'type' || t.value === 'assert' || t.value === 'tonumber')) {
      if (t.value === 'typeof') {
        const prev = i > 0 ? tokens[i - 1] : null;
        if (prev && (prev.value === ':' || prev.value === '::' || prev.value === '->')) continue;
        if (!next || next.value !== '(') continue;
      }
      return true;
    }
    if (t.type === 'ident' && helperFnNames.has(t.value)) {
      return true;
    }
    if (
      t.type === 'ident' &&
      next && (next.value === '.' || next.value === ':') &&
      tokens[i + 2] && tokens[i + 2].type === 'field_ident' &&
      helperFnNames.has(`${t.value}.${tokens[i + 2].value}`)
    ) {
      return true;
    }
  }
  return false;
}

function collectServiceAndClassAliases(tokens) {
  const physicsServiceVars = new Set();
  const humanoidVars = new Set();
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type === 'ident' && tokens[i + 1] && tokens[i + 1].value === '=') {
      let j = i + 2;
      while (j < tokens.length && j < i + 10 && tokens[j].line === t.line) {
        const cur = tokens[j];
        if (cur.type === 'field_ident' && cur.value === 'GetService' && tokens[j + 1] && tokens[j + 1].value === '(' && tokens[j + 2] && tokens[j + 2].type === 'string' && tokens[j + 2].value === 'PhysicsService') {
          physicsServiceVars.add(t.value);
          break;
        }
        if (cur.type === 'field_ident' && (cur.value === 'FindFirstChildOfClass' || cur.value === 'FindFirstChildWhichIsA' || cur.value === 'FindFirstChild' || cur.value === 'WaitForChild') && tokens[j + 1] && tokens[j + 1].value === '(' && tokens[j + 2] && tokens[j + 2].type === 'string' && tokens[j + 2].value === 'Humanoid') {
          humanoidVars.add(t.value);
          break;
        }
        if (cur.type === 'ident' && cur.value === 'Instance' && tokens[j + 1] && tokens[j + 1].value === '.' && tokens[j + 2] && tokens[j + 2].value === 'new' && tokens[j + 3] && tokens[j + 3].value === '(' && tokens[j + 4] && tokens[j + 4].type === 'string' && tokens[j + 4].value === 'Humanoid') {
          humanoidVars.add(t.value);
          break;
        }
        j++;
      }
    } else if (t.type === 'ident' && tokens[i + 1] && tokens[i + 1].value === ':' && tokens[i + 2] && tokens[i + 2].type === 'field_ident') {
      if (tokens[i + 2].value === 'PhysicsService') physicsServiceVars.add(t.value);
      if (tokens[i + 2].value === 'Humanoid') humanoidVars.add(t.value);
    }
  }
  return { physicsServiceVars, humanoidVars };
}

function analyzeLuau(source, { scriptType = 'auto', strictNoPlaceholders = false } = {}) {
  if (typeof source !== 'string') {
    return {
      ok: false,
      error: 'source must be a string',
    };
  }

  const issues = [];
  const { tokens, comments, errors: lexErrors } = tokenizeLuau(source);
  issues.push(...lexErrors);

  const { issues: structuralIssues, functionCount, spans } = parseBlocksAndDelimiters(tokens);
  issues.push(...structuralIssues);

  const rawLines = source.split('\n');
  const hasStrictMode = /^\s*--!strict\b/m.test(source);
  const serviceSet = new Set();

  // Detect wrapper functions that invoke pcall/xpcall on a passed callback (supports named, local = function, M.fn)
  const fnBindings = resolveFunctionBindings(tokens, spans);
  const typeAliasTokens = collectTypeAliasTokenIndices(tokens);
  const pcallWrapperFns = new Set();
  const pcallArgRanges = collectCallArgRanges(tokens, new Set(['pcall', 'xpcall']));
  for (const s of spans) {
    if (s.kind !== 'function') continue;
    let callsPcall = false;
    for (let i = s.startIdx; i < s.endIdx; i++) {
      if (tokens[i].type === 'ident' && (tokens[i].value === 'pcall' || tokens[i].value === 'xpcall')) {
        callsPcall = true;
        break;
      }
    }
    if (callsPcall) {
      for (const bound of fnBindings.get(s) || []) pcallWrapperFns.add(bound);
    }
  }
  const wrapperArgRanges = pcallWrapperFns.size > 0 ? collectCallArgRanges(tokens, pcallWrapperFns) : [];
  const protectedRanges = [...pcallArgRanges, ...wrapperArgRanges];

  // Track variable aliases for PhysicsService & Humanoid deprecation checks
  const { physicsServiceVars, humanoidVars } = collectServiceAndClassAliases(tokens);

  // Track validation helper functions that use runtime typeof/assert/type (supports named, local = function, M.fn)
  const validationHelpers = new Set();
  for (const s of spans) {
    if (s.kind !== 'function') continue;
    const boundList = fnBindings.get(s);
    if (boundList && boundList.length > 0) {
      if (hasValidationInRange(tokens, s.startIdx + 1, s.endIdx, new Set(), typeAliasTokens)) {
        for (const bound of boundList) validationHelpers.add(bound);
      }
    }
  }

  // Token-level semantic, deprecation, and client/server checks (comments never pollute!)
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const next = tokens[i + 1];
    const prev = i > 0 ? tokens[i - 1] : null;

    // GetService("...")
    if (tok.type === 'field_ident' && tok.value === 'GetService' && next && next.value === '(') {
      const svcTok = tokens[i + 2];
      if (svcTok && svcTok.type === 'string') {
        serviceSet.add(svcTok.value);
        if (scriptType === 'LocalScript' && SERVER_ONLY_SERVICES.has(svcTok.value)) {
          issues.push({
            severity: 'error',
            code: 'CLIENT_SERVER_BOUNDARY',
            line: tok.line,
            message: `LocalScript cannot access server-only service "${svcTok.value}".`,
            suggestion: 'Move this logic to a Server Script and communicate via RemoteEvent or RemoteFunction in ReplicatedStorage.',
          });
        }
        if (svcTok.value === 'Chat') {
          issues.push({
            severity: 'warning',
            code: 'DEPRECATED_LEGACY_CHAT',
            line: tok.line,
            message: 'Legacy Chat service is deprecated and replaced by TextChatService.',
            suggestion: 'Migrate to game:GetService("TextChatService") with TextChatCommand and TextChannel APIs.',
          });
        }
        if (scriptType === 'Script' && svcTok.value === 'UserInputService') {
          issues.push({
            severity: 'error',
            code: 'SERVER_INPUT_SERVICE',
            line: tok.line,
            message: 'UserInputService only works on the client (LocalScript).',
            suggestion: 'Capture input in a LocalScript and send validated intent to the server via RemoteEvent.',
          });
        }
      }
      continue;
    }

    // Standalone deprecated wait / spawn / delay
    if (tok.type === 'ident' && next && next.value === '(') {
      if (tok.value === 'wait') {
        issues.push({
          severity: 'warning',
          code: 'DEPRECATED_WAIT',
          line: tok.line,
          message: 'Legacy wait() is deprecated in Roblox Luau.',
          suggestion: 'Replace wait() with task.wait().',
        });
      } else if (tok.value === 'spawn') {
        issues.push({
          severity: 'warning',
          code: 'DEPRECATED_SPAWN',
          line: tok.line,
          message: 'Legacy spawn() is deprecated in Roblox Luau.',
          suggestion: 'Replace spawn() with task.spawn().',
        });
      } else if (tok.value === 'delay') {
        issues.push({
          severity: 'warning',
          code: 'DEPRECATED_DELAY',
          line: tok.line,
          message: 'Legacy delay() is deprecated in Roblox Luau.',
          suggestion: 'Replace delay() with task.delay().',
        });
      } else if (tok.value === 'loadstring') {
        issues.push({
          severity: 'warning',
          code: 'LOADSTRING_SECURITY',
          line: tok.line,
          message: 'loadstring() is a security risk and disabled by default in Roblox.',
          suggestion: 'Use ModuleScripts or declarative tables instead of dynamic code execution.',
        });
      }
    }

    // game.Workspace
    if (tok.type === 'ident' && tok.value === 'game' && next && next.value === '.' && tokens[i + 2] && tokens[i + 2].value === 'Workspace') {
      issues.push({
        severity: 'info',
        code: 'PREFER_WORKSPACE_GLOBAL',
        line: tok.line,
        message: 'Prefer the built-in `workspace` global over `game.Workspace`.',
        suggestion: 'Use `workspace` directly.',
      });
    }

    // Instance.new("...", parent) and Instance.new("BodyVelocity")
    if (tok.type === 'ident' && tok.value === 'Instance' && next && next.value === '.' && tokens[i + 2] && tokens[i + 2].value === 'new' && tokens[i + 3] && tokens[i + 3].value === '(') {
      const openIdx = i + 3;
      const closeIdx = findMatchingCloseParen(tokens, openIdx);
      const classArg = tokens[openIdx + 1];
      if (classArg && classArg.type === 'string' && DEPRECATED_BODY_MOVERS.has(classArg.value)) {
        issues.push({
          severity: 'warning',
          code: 'DEPRECATED_BODY_MOVER',
          line: tok.line,
          message: `Legacy ${classArg.value} instance is deprecated.`,
          suggestion: 'Use constraint-based movers: LinearVelocity, AlignPosition, AlignOrientation, or VectorForce.',
        });
      }
      if (closeIdx > openIdx && countTopLevelArgs(tokens, openIdx, closeIdx) >= 2) {
        issues.push({
          severity: 'warning',
          code: 'INSTANCE_NEW_PARENT_ARG',
          line: tok.line,
          message: 'Passing parent as the second argument to Instance.new() hurts performance.',
          suggestion: 'Configure properties first, then set `instance.Parent = parent` last.',
        });
      }
    }

    // Identifier-form deprecated BodyMovers (not inside strings/comments)
    if (tok.type === 'ident' && DEPRECATED_BODY_MOVERS.has(tok.value)) {
      issues.push({
        severity: 'warning',
        code: 'DEPRECATED_BODY_MOVER',
        line: tok.line,
        message: `Legacy ${tok.value} is deprecated.`,
        suggestion: 'Use constraint-based movers: LinearVelocity, AlignPosition, AlignOrientation, or VectorForce.',
      });
    }

    // Client-server boundary identifier checks
    if (scriptType === 'LocalScript' && tok.type === 'ident' && SERVER_ONLY_SERVICES.has(tok.value)) {
      const alreadyReported = issues.some((x) => x.code === 'CLIENT_SERVER_BOUNDARY' && x.line === tok.line);
      if (!alreadyReported) {
        issues.push({
          severity: 'error',
          code: 'CLIENT_SERVER_BOUNDARY',
          line: tok.line,
          message: `LocalScript cannot access server-only service "${tok.value}".`,
          suggestion: 'Move this logic to a Server Script and communicate via RemoteEvent or RemoteFunction in ReplicatedStorage.',
        });
      }
    } else if (scriptType === 'Script') {
      if ((tok.type === 'ident' || tok.type === 'field_ident') && tok.value === 'LocalPlayer') {
        issues.push({
          severity: 'error',
          code: 'SERVER_LOCALPLAYER_ACCESS',
          line: tok.line,
          message: 'Players.LocalPlayer is always nil in a Server Script.',
          suggestion: 'Get the player from PlayerAdded, RemoteEvent.OnServerEvent, or Players:GetPlayerFromCharacter().',
        });
      }
      if (tok.type === 'ident' && tok.value === 'UserInputService') {
        const alreadyReported = issues.some((x) => x.code === 'SERVER_INPUT_SERVICE' && x.line === tok.line);
        if (!alreadyReported) {
          issues.push({
            severity: 'error',
            code: 'SERVER_INPUT_SERVICE',
            line: tok.line,
            message: 'UserInputService only works on the client (LocalScript).',
            suggestion: 'Capture input in a LocalScript and send validated intent to the server via RemoteEvent.',
          });
        }
      }
    }

    // Deprecated Humanoid:LoadAnimation() (tracks variable aliases too)
    if (tok.type === 'field_ident' && tok.value === 'LoadAnimation' && prev && prev.value === ':') {
      const owner = i >= 2 ? tokens[i - 2] : null;
      if (owner && (/humanoid/i.test(owner.value) || humanoidVars.has(owner.value))) {
        issues.push({
          severity: 'warning',
          code: 'DEPRECATED_HUMANOID_LOAD_ANIMATION',
          line: tok.line,
          message: 'Humanoid:LoadAnimation() is deprecated in Roblox Luau.',
          suggestion: 'Use Animator:LoadAnimation() (ensure an Animator exists inside Humanoid or AnimationController).',
        });
      }
    }

    // Deprecated PhysicsService collision group methods (tracks variable aliases too)
    if (tok.type === 'field_ident' && DEPRECATED_COLLISION_METHODS.has(tok.value) && prev && prev.value === ':') {
      const owner = i >= 2 ? tokens[i - 2] : null;
      if (owner && (/physicsservice/i.test(owner.value) || physicsServiceVars.has(owner.value))) {
        issues.push({
          severity: 'warning',
          code: 'DEPRECATED_COLLISION_GROUP_API',
          line: tok.line,
          message: `PhysicsService:${tok.value}() is deprecated in Roblox Luau.`,
          suggestion: 'Use BasePart.CollisionGroup and workspace:RegisterCollisionGroup() / workspace:CollisionGroupSetCollidable().',
        });
      }
    }

    // Deprecated LegacyChatService identifier
    if ((tok.type === 'ident' || tok.type === 'field_ident') && tok.value === 'LegacyChatService') {
      issues.push({
        severity: 'warning',
        code: 'DEPRECATED_LEGACY_CHAT',
        line: tok.line,
        message: 'LegacyChatService is deprecated and removed from modern Roblox experiences.',
        suggestion: 'Use TextChatService (Enum.ChatVersion.TextChatService) instead.',
      });
    }

    // Deprecated KeyframeSequenceProvider:RegisterKeyframeSequence()
    if (tok.type === 'field_ident' && tok.value === 'RegisterKeyframeSequence' && prev && prev.value === ':' && next && next.value === '(') {
      issues.push({
        severity: 'warning',
        code: 'DEPRECATED_KEYFRAME_PROVIDER',
        line: tok.line,
        message: 'KeyframeSequenceProvider:RegisterKeyframeSequence() is deprecated.',
        suggestion: 'Use AnimationClipProvider:RegisterAnimationClip(clip) for both CurveAnimation and KeyframeSequence previews.',
      });
    }

    // Client-server boundary checks for server-only methods and ProcessReceipt
    if (scriptType === 'LocalScript') {
      if (tok.type === 'field_ident' && SERVER_ONLY_METHOD_CALLS.has(tok.value) && prev && prev.value === ':' && next && next.value === '(') {
        issues.push({
          severity: 'error',
          code: 'CLIENT_SERVER_BOUNDARY',
          line: tok.line,
          message: `LocalScript cannot call server-only method :${tok.value}().`,
          suggestion: 'Move this call to a Server Script and trigger it via a validated RemoteEvent.',
        });
      }
      if (tok.type === 'field_ident' && tok.value === 'ProcessReceipt' && prev && prev.value === '.' && next && next.value === '=') {
        issues.push({
          severity: 'error',
          code: 'CLIENT_SERVER_BOUNDARY',
          line: tok.line,
          message: 'MarketplaceService.ProcessReceipt can only be assigned on the server (Script).',
          suggestion: 'Handle Developer Product purchases exclusively in ServerScriptService with PurchaseId idempotency.',
        });
      }
    }

    // Server ProcessReceipt safety & PromptProductPurchaseFinished warning
    if (scriptType === 'Script') {
      if (tok.type === 'field_ident' && tok.value === 'ProcessReceipt' && prev && prev.value === '.' && next && next.value === '=') {
        const rhs = tokens[i + 2];
        let span = null;
        if (rhs && rhs.type === 'keyword' && rhs.value === 'function') {
          span = spans.find((s) => s.kind === 'function' && s.startIdx === i + 2) || null;
        } else if (rhs && rhs.type === 'ident') {
          span = spans.find((s) => s.kind === 'function' && (fnBindings.get(s) || []).includes(rhs.value)) || null;
        }
        if (span) {
          let hasGranted = false;
          let hasNotProcessed = false;
          let hasPurchaseId = false;
          for (let k = span.startIdx; k < span.endIdx; k++) {
            const v = tokens[k].value;
            if (v === 'PurchaseGranted') hasGranted = true;
            else if (v === 'NotProcessedYet') hasNotProcessed = true;
            else if (v === 'PurchaseId') hasPurchaseId = true;
          }
          if (!hasGranted || !hasNotProcessed) {
            issues.push({
              severity: 'warning',
              code: 'PROCESS_RECEIPT_MISSING_DECISION',
              line: tok.line,
              message: 'ProcessReceipt handler must return both PurchaseGranted (on durable commit) and NotProcessedYet (on failure/missing player).',
              suggestion: 'Return Enum.ProductPurchaseDecision.NotProcessedYet when player is absent or DataStore save fails.',
            });
          }
          if (!hasPurchaseId) {
            issues.push({
              severity: 'warning',
              code: 'PROCESS_RECEIPT_NO_IDEMPOTENCY',
              line: tok.line,
              message: 'ProcessReceipt handler does not reference receiptInfo.PurchaseId for idempotency.',
              suggestion: 'Persist receiptInfo.PurchaseId via DataStore UpdateAsync so retried receipts never double-grant.',
            });
          }
        }
      }
      if (tok.type === 'field_ident' && tok.value === 'PromptProductPurchaseFinished' && next && next.value === ':' && tokens[i + 2] && tokens[i + 2].value === 'Connect') {
        issues.push({
          severity: 'warning',
          code: 'UNSAFE_PURCHASE_FINISHED_GRANT',
          line: tok.line,
          message: 'Do not fulfill Developer Product grants via PromptProductPurchaseFinished.',
          suggestion: 'Use MarketplaceService.ProcessReceipt on the server as the authoritative purchase callback.',
        });
      }
    }

    // Scoped network/policy/marketplace/teleport async pcall check
    if (tok.type === 'field_ident' && PROTECTED_NETWORK_ASYNC_METHODS.has(tok.value) && prev && prev.value === ':' && next && next.value === '(') {
      if (!isInsideRanges(i, protectedRanges)) {
        const enclosing = findEnclosingFunctionNames(tokens, spans, i);
        let protectedByCaller = false;
        for (const range of protectedRanges) {
          for (let k = range.startIdx + 1; k < range.endIdx; k++) {
            if (tokens[k].type === 'ident' && enclosing.has(tokens[k].value)) {
              protectedByCaller = true;
              break;
            }
          }
          if (protectedByCaller) break;
        }
        if (!protectedByCaller) {
          issues.push({
            severity: 'warning',
            code: 'NETWORK_ASYNC_WITHOUT_PCALL',
            line: tok.line,
            message: `Network/platform async call :${tok.value}() must be wrapped in pcall() or xpcall().`,
            suggestion: 'Wrap :GetPolicyInfoForPlayerAsync/:UserOwnsGamePassAsync/:AwardBadge/:TeleportAsync in pcall().',
          });
        }
      }
    }

    // Scoped DataStore pcall check
    if (tok.type === 'field_ident' && DATASTORE_METHODS.has(tok.value) && prev && (prev.value === ':' || prev.value === '.') && next && next.value === '(') {
      if (!isInsideRanges(i, protectedRanges)) {
        // Also check if called inside a helper function that is itself invoked inside pcall/xpcall
        const enclosing = findEnclosingFunctionNames(tokens, spans, i);
        let protectedByCaller = false;
        for (const range of protectedRanges) {
          for (let k = range.startIdx + 1; k < range.endIdx; k++) {
            if (tokens[k].type === 'ident' && enclosing.has(tokens[k].value)) {
              protectedByCaller = true;
              break;
            }
          }
          if (protectedByCaller) break;
        }
        if (!protectedByCaller) {
          issues.push({
            severity: 'warning',
            code: 'DATASTORE_WITHOUT_PCALL',
            line: tok.line,
            message: `DataStore call :${tok.value}() must be wrapped in pcall() or xpcall().`,
            suggestion: 'Wrap DataStore calls in `local success, result = pcall(function() ... end)` with retries.',
          });
        }
      }
    }

    // Per-callback OnServerEvent validation check
    if (tok.type === 'field_ident' && tok.value === 'OnServerEvent' && next && next.value === ':' && tokens[i + 2] && tokens[i + 2].value === 'Connect' && tokens[i + 3] && tokens[i + 3].value === '(') {
      const openIdx = i + 3;
      const closeIdx = findMatchingCloseParen(tokens, openIdx);
      const firstArg = tokens[openIdx + 1];
      if (firstArg && firstArg.type === 'keyword' && firstArg.value === 'function' && closeIdx > openIdx) {
        if (!hasValidationInRange(tokens, openIdx + 1, closeIdx, validationHelpers, typeAliasTokens)) {
          issues.push({
            severity: 'warning',
            code: 'UNVALIDATED_REMOTE_EVENT',
            line: tok.line,
            message: 'RemoteEvent.OnServerEvent handler should validate client arguments with typeof() and bounds checks.',
            suggestion: 'Never trust client input; verify argument types, ranges, and rate limits on the server.',
          });
        }
      } else if (firstArg && firstArg.type === 'ident') {
        const fnSpan = spans.find((s) => s.kind === 'function' && (fnBindings.get(s) || []).includes(firstArg.value));
        if (fnSpan && !hasValidationInRange(tokens, fnSpan.startIdx, fnSpan.endIdx, validationHelpers, typeAliasTokens)) {
          issues.push({
            severity: 'warning',
            code: 'UNVALIDATED_REMOTE_EVENT',
            line: tok.line,
            message: `RemoteEvent.OnServerEvent handler "${firstArg.value}" should validate client arguments with typeof() and bounds checks.`,
            suggestion: 'Never trust client input; verify argument types, ranges, and rate limits on the server.',
          });
        }
      }
    }

    // Touched debounce check
    if (tok.type === 'field_ident' && tok.value === 'Touched' && next && next.value === ':' && tokens[i + 2] && tokens[i + 2].value === 'Connect') {
      const openIdx = i + 3;
      const closeIdx = tokens[openIdx] && tokens[openIdx].value === '(' ? findMatchingCloseParen(tokens, openIdx) : -1;
      let hasDebounce = /debounce|cooldown|lastTouch|os\.clock|tick/i.test(source);
      if (!hasDebounce && closeIdx > openIdx) {
        for (let k = openIdx; k < closeIdx; k++) {
          if (/debounce|cooldown|lastTouch|clock|tick/i.test(tokens[k].value)) {
            hasDebounce = true;
            break;
          }
        }
      }
      if (!hasDebounce) {
        issues.push({
          severity: 'info',
          code: 'TOUCHED_WITHOUT_DEBOUNCE',
          line: tok.line,
          message: 'BasePart.Touched fires rapidly multiple times per contact; consider adding a debounce table.',
          suggestion: 'Track per-player cooldown timestamps with `os.clock()` before running the touch action.',
        });
      }
    }
  }

  // Per-loop INFINITE_LOOP_NO_YIELD checks on parsed block spans
  for (const s of spans) {
    if (s.kind === 'while') {
      const condTokens = tokens.slice(s.startIdx + 1, Math.max(s.startIdx + 1, s.bodyStartIdx - 1));
      if (isAlwaysTrueCondition(condTokens)) {
        if (!hasYieldOrExitInRange(tokens, s.bodyStartIdx, s.endIdx, spans)) {
          issues.push({
            severity: 'error',
            code: 'INFINITE_LOOP_NO_YIELD',
            line: s.startLine,
            message: '`while true do` loop has no task.wait() or break inside its body and will exhaust script execution timeout.',
            suggestion: 'Add `task.wait(...)` inside the loop or use `RunService.Heartbeat:Connect(...)`.',
          });
        }
      }
    } else if (s.kind === 'repeat') {
      if (isAlwaysFalseCondition(tokens, s.endIdx) && !hasYieldOrExitInRange(tokens, s.bodyStartIdx, s.endIdx, spans)) {
        issues.push({
          severity: 'error',
          code: 'INFINITE_LOOP_NO_YIELD',
          line: s.startLine,
          message: '`repeat ... until false` loop has no task.wait() or break inside its body and will exhaust script execution timeout.',
          suggestion: 'Add `task.wait(...)` inside the loop or break out explicitly.',
        });
      }
    }
  }

  // Handle unclosed `while true / (true) / not false do` loops whose span never closed
  for (let i = 0; i < tokens.length - 2; i++) {
    if (tokens[i].type === 'keyword' && tokens[i].value === 'while') {
      let doIdx = -1;
      for (let j = i + 1; j < Math.min(tokens.length, i + 12); j++) {
        if (tokens[j].type === 'keyword' && tokens[j].value === 'do') { doIdx = j; break; }
      }
      if (doIdx === -1) continue;
      if (!isAlwaysTrueCondition(tokens.slice(i + 1, doIdx))) continue;
      const line = tokens[i].line;
      const alreadyChecked = spans.some((s) => s.kind === 'while' && s.startIdx === i);
      if (!alreadyChecked && !hasYieldOrExitInRange(tokens, doIdx + 1, tokens.length, spans)) {
        issues.push({
          severity: 'error',
          code: 'INFINITE_LOOP_NO_YIELD',
          line,
          message: '`while true do` loop has no task.wait() or break and will exhaust script execution timeout.',
          suggestion: 'Add `task.wait(...)` inside the loop or use `RunService.Heartbeat:Connect(...)`.',
        });
      }
    }
  }

  // ModuleScript must return a value at top level (not only inside nested helper functions)
  const hasTopLevelReturn = tokens.some(
    (t, idx) => t.type === 'keyword' && t.value === 'return' && !isInsideFunctionSpan(spans, idx)
  );
  if (scriptType === 'ModuleScript' && !hasTopLevelReturn) {
    issues.push({
      severity: 'error',
      code: 'MODULE_MISSING_RETURN',
      line: Math.max(1, rawLines.length),
      message: 'ModuleScript must return exactly one value (typically a table or function).',
      suggestion: 'Add `return ModuleName` at the end of the file.',
    });
  }

  // Optional strict placeholder/stub check (for certification gate)
  if (strictNoPlaceholders) {
    for (const c of comments) {
      if (/\b(TODO|FIXME|PLACEHOLDER|STUB|HACK)\b/i.test(c.text)) {
        issues.push({
          severity: 'error',
          code: 'PLACEHOLDER_STUB',
          line: c.line,
          message: `Placeholder marker found in comment at line ${c.line}.`,
          suggestion: 'Replace placeholder/stub comments with complete implementation before certification.',
        });
      }
    }
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok.type === 'ident' && tok.value === 'error' && tokens[i + 1] && tokens[i + 1].value === '(' && tokens[i + 2] && tokens[i + 2].type === 'string') {
        if (/not implemented|todo|placeholder|stub/i.test(tokens[i + 2].value)) {
          issues.push({
            severity: 'error',
            code: 'PLACEHOLDER_STUB',
            line: tok.line,
            message: `Unimplemented stub error() call at line ${tok.line}.`,
            suggestion: 'Implement the function body before certification.',
          });
        }
      }
      if (tok.type === 'ident' && tok.value === 'sorry') {
        issues.push({
          severity: 'error',
          code: 'PLACEHOLDER_STUB',
          line: tok.line,
          message: `Forbidden "sorry" stub identifier at line ${tok.line}.`,
          suggestion: 'Remove placeholder stub before certification.',
        });
      }
    }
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
      tokens: tokens.length,
      functions: functionCount,
      servicesUsed: Array.from(serviceSet),
      hasStrictMode,
    },
  };
}

module.exports = {
  analyzeLuau,
  tokenizeLuau,
};
