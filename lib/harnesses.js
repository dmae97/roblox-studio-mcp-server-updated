'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const SERVER_NAME = 'roblox-studio';

function buildBaseArgs({ entryFile, workspaceDir, port = 38890, bridgeDisabled = false, readonly = false }) {
  const args = [path.resolve(entryFile), '--workspace', path.resolve(workspaceDir)];
  if (bridgeDisabled) {
    args.push('--no-bridge');
  } else {
    args.push('--port', String(port));
  }
  if (readonly) {
    args.push('--readonly');
  }
  return args;
}

function appDataDir(homeDir, platform) {
  if (platform === 'win32') return process.env.APPDATA || path.join(homeDir, 'AppData', 'Roaming');
  if (platform === 'darwin') return path.join(homeDir, 'Library', 'Application Support');
  return process.env.XDG_CONFIG_HOME || path.join(homeDir, '.config');
}

function vscodeGlobalStorageDir(homeDir, platform) {
  return path.join(appDataDir(homeDir, platform), 'Code', 'User', 'globalStorage');
}

function standardMcpEntry(opts) {
  return { command: 'node', args: buildBaseArgs(opts) };
}

function stdioTypedEntry(opts) {
  return { type: 'stdio', command: 'node', args: buildBaseArgs(opts) };
}

function enabledFalseDisabledEntry(opts) {
  return { command: 'node', args: buildBaseArgs(opts), disabled: false };
}

function escapeTomlString(str) {
  return String(str)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t');
}

function escapeShellDoubleQuoted(str) {
  return String(str).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function escapeYamlString(str) {
  return JSON.stringify(String(str));
}

function upsertTomlMcpServer(existingContent, serverName, { command, args }) {
  const header = `[mcp_servers.${serverName}]`;
  const block = [
    header,
    `command = "${escapeTomlString(command)}"`,
    `args = [${args.map((a) => `"${escapeTomlString(a)}"`).join(', ')}]`,
  ].join('\n');

  const lines = existingContent ? existingContent.replace(/\r\n/g, '\n').split('\n') : [];
  const startIdx = lines.findIndex((line) => line.trim() === header);

  if (startIdx === -1) {
    const trimmed = existingContent ? existingContent.trimEnd() : '';
    return (trimmed ? `${trimmed}\n\n` : '') + `${block}\n`;
  }

  let endIdx = startIdx + 1;
  while (endIdx < lines.length && !/^\s*\[/.test(lines[endIdx])) {
    endIdx++;
  }
  const before = lines.slice(0, startIdx).join('\n').trimEnd();
  const after = lines.slice(endIdx).join('\n').trimStart();
  const parts = [before, block, after].filter(Boolean);
  return parts.join('\n\n') + '\n';
}

function upsertGooseYamlExtension(existingContent, serverName, { command, args }) {
  const blockLines = [
    `  ${serverName}:`,
    `    name: ${serverName}`,
    '    type: stdio',
    `    cmd: ${escapeYamlString(command)}`,
    '    args:',
    ...args.map((a) => `      - ${escapeYamlString(a)}`),
    '    enabled: true',
  ];
  const block = blockLines.join('\n');

  if (!existingContent || !existingContent.trim()) {
    return `extensions:\n${block}\n`;
  }

  const lines = existingContent.replace(/\r\n/g, '\n').split('\n');
  const extIdx = lines.findIndex((l) => /^extensions\s*:/.test(l));
  if (extIdx === -1) {
    return `${existingContent.trimEnd()}\n\nextensions:\n${block}\n`;
  }

  let extEnd = extIdx + 1;
  while (extEnd < lines.length && (lines[extEnd].trim() === '' || /^\s+/.test(lines[extEnd]))) {
    extEnd++;
  }

  const keyRe = new RegExp(`^  ${serverName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:`);
  let keyStart = -1;
  for (let i = extIdx + 1; i < extEnd; i++) {
    if (keyRe.test(lines[i])) {
      keyStart = i;
      break;
    }
  }

  if (keyStart !== -1) {
    let keyEnd = keyStart + 1;
    while (keyEnd < extEnd && (lines[keyEnd].trim() === '' || /^    /.test(lines[keyEnd]))) {
      keyEnd++;
    }
    const updated = [...lines.slice(0, keyStart), ...blockLines, ...lines.slice(keyEnd)];
    return updated.join('\n').trimEnd() + '\n';
  }

  const inserted = [...lines.slice(0, extEnd), ...blockLines, ...lines.slice(extEnd)];
  return inserted.join('\n').trimEnd() + '\n';
}

function renderContinueYaml(serverName, { command, args }) {
  return [
    `name: ${serverName}`,
    'version: 2.0.0',
    'schema: v1',
    'mcpServers:',
    `  - name: ${serverName}`,
    `    command: ${escapeYamlString(command)}`,
    '    args:',
    ...args.map((a) => `      - ${escapeYamlString(a)}`),
  ].join('\n') + '\n';
}

function mergeJsonConfig(configPath, rootKey, serverName, serverEntry) {
  let existing = {};
  if (fs.existsSync(configPath)) {
    const raw = fs.readFileSync(configPath, 'utf8');
    if (raw.trim()) {
      try {
        existing = JSON.parse(raw);
      } catch (err) {
        throw new Error(`Invalid JSON in ${configPath}: ${err.message}`);
      }
    }
  }
  if (!existing || typeof existing !== 'object' || Array.isArray(existing)) {
    existing = {};
  }
  if (!existing[rootKey] || typeof existing[rootKey] !== 'object' || Array.isArray(existing[rootKey])) {
    existing[rootKey] = {};
  }
  existing[rootKey][serverName] = serverEntry;
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  fs.writeFileSync(configPath, JSON.stringify(existing, null, 2) + '\n', 'utf8');
  return configPath;
}

const HARNESSES = [
  {
    id: 'claude-code',
    name: 'Claude Code',
    format: 'json',
    rootKey: 'mcpServers',
    scopes: ['project', 'user'],
    defaultScope: 'project',
    resolvePath: ({ homeDir, workspaceDir, scope }) =>
      scope === 'user' ? path.join(homeDir, '.claude.json') : path.join(workspaceDir, '.mcp.json'),
    detectDirs: ({ homeDir }) => [path.join(homeDir, '.claude.json'), path.join(homeDir, '.claude')],
    buildEntry: stdioTypedEntry,
    cliCommand: (opts) => `claude mcp add ${SERVER_NAME} -- node ${buildBaseArgs(opts).map((a) => `"${escapeShellDoubleQuoted(a)}"`).join(' ')}`,
  },
  {
    id: 'claude-desktop',
    name: 'Claude Desktop',
    format: 'json',
    rootKey: 'mcpServers',
    scopes: ['user'],
    defaultScope: 'user',
    resolvePath: ({ homeDir, platform }) => path.join(appDataDir(homeDir, platform), 'Claude', 'claude_desktop_config.json'),
    detectDirs: ({ homeDir, platform }) => [path.join(appDataDir(homeDir, platform), 'Claude')],
    buildEntry: standardMcpEntry,
  },
  {
    id: 'codex',
    name: 'OpenAI Codex CLI',
    format: 'toml',
    scopes: ['user', 'project'],
    defaultScope: 'user',
    resolvePath: ({ homeDir, workspaceDir, scope }) =>
      scope === 'project' ? path.join(workspaceDir, '.codex', 'config.toml') : path.join(homeDir, '.codex', 'config.toml'),
    detectDirs: ({ homeDir }) => [path.join(homeDir, '.codex')],
    buildEntry: standardMcpEntry,
    cliCommand: (opts) => `codex mcp add ${SERVER_NAME} -- node ${buildBaseArgs(opts).map((a) => `"${escapeShellDoubleQuoted(a)}"`).join(' ')}`,
  },
  {
    id: 'gemini',
    name: 'Gemini CLI',
    format: 'json',
    rootKey: 'mcpServers',
    scopes: ['user', 'project'],
    defaultScope: 'user',
    resolvePath: ({ homeDir, workspaceDir, scope }) =>
      scope === 'project' ? path.join(workspaceDir, '.gemini', 'settings.json') : path.join(homeDir, '.gemini', 'settings.json'),
    detectDirs: ({ homeDir }) => [path.join(homeDir, '.gemini')],
    buildEntry: standardMcpEntry,
    cliCommand: (opts) => `gemini mcp add ${SERVER_NAME} node ${buildBaseArgs(opts).map((a) => `"${escapeShellDoubleQuoted(a)}"`).join(' ')}`,
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    format: 'json',
    rootKey: 'mcp',
    scopes: ['project', 'user'],
    defaultScope: 'user',
    resolvePath: ({ homeDir, workspaceDir, scope, platform }) =>
      scope === 'project'
        ? path.join(workspaceDir, 'opencode.json')
        : path.join(appDataDir(homeDir, platform), 'opencode', 'opencode.json'),
    detectDirs: ({ homeDir, platform }) => [path.join(appDataDir(homeDir, platform), 'opencode')],
    buildEntry: (opts) => ({
      type: 'local',
      command: ['node', ...buildBaseArgs(opts)],
      enabled: true,
    }),
  },
  {
    id: 'cursor',
    name: 'Cursor',
    format: 'json',
    rootKey: 'mcpServers',
    scopes: ['project', 'user'],
    defaultScope: 'project',
    resolvePath: ({ homeDir, workspaceDir, scope }) =>
      scope === 'user' ? path.join(homeDir, '.cursor', 'mcp.json') : path.join(workspaceDir, '.cursor', 'mcp.json'),
    detectDirs: ({ homeDir }) => [path.join(homeDir, '.cursor')],
    buildEntry: standardMcpEntry,
  },
  {
    id: 'vscode',
    name: 'VS Code / GitHub Copilot',
    format: 'json',
    rootKey: 'servers',
    scopes: ['project', 'user'],
    defaultScope: 'project',
    resolvePath: ({ homeDir, workspaceDir, scope, platform }) =>
      scope === 'user'
        ? path.join(appDataDir(homeDir, platform), 'Code', 'User', 'mcp.json')
        : path.join(workspaceDir, '.vscode', 'mcp.json'),
    detectDirs: ({ homeDir, platform }) => [path.join(appDataDir(homeDir, platform), 'Code', 'User')],
    buildEntry: stdioTypedEntry,
  },
  {
    id: 'windsurf',
    name: 'Windsurf',
    format: 'json',
    rootKey: 'mcpServers',
    scopes: ['user'],
    defaultScope: 'user',
    resolvePath: ({ homeDir }) => path.join(homeDir, '.codeium', 'windsurf', 'mcp_config.json'),
    detectDirs: ({ homeDir }) => [path.join(homeDir, '.codeium', 'windsurf')],
    buildEntry: standardMcpEntry,
  },
  {
    id: 'cline',
    name: 'Cline',
    format: 'json',
    rootKey: 'mcpServers',
    scopes: ['user', 'project'],
    defaultScope: 'user',
    resolvePath: ({ homeDir, workspaceDir, scope, platform }) =>
      scope === 'project'
        ? path.join(workspaceDir, '.cline', 'mcp.json')
        : path.join(vscodeGlobalStorageDir(homeDir, platform), 'saoudrizwan.claude-dev', 'settings', 'cline_mcp_settings.json'),
    detectDirs: ({ homeDir, platform }) => [
      path.join(vscodeGlobalStorageDir(homeDir, platform), 'saoudrizwan.claude-dev'),
    ],
    buildEntry: enabledFalseDisabledEntry,
  },
  {
    id: 'roo-code',
    name: 'Roo Code',
    format: 'json',
    rootKey: 'mcpServers',
    scopes: ['project', 'user'],
    defaultScope: 'project',
    resolvePath: ({ homeDir, workspaceDir, scope, platform }) =>
      scope === 'project'
        ? path.join(workspaceDir, '.roo', 'mcp.json')
        : path.join(vscodeGlobalStorageDir(homeDir, platform), 'rooveterinaryinc.roo-cline', 'settings', 'mcp_settings.json'),
    detectDirs: ({ homeDir, platform }) => [
      path.join(vscodeGlobalStorageDir(homeDir, platform), 'rooveterinaryinc.roo-cline'),
    ],
    buildEntry: enabledFalseDisabledEntry,
  },
  {
    id: 'zed',
    name: 'Zed',
    format: 'json',
    rootKey: 'context_servers',
    scopes: ['user', 'project'],
    defaultScope: 'user',
    resolvePath: ({ homeDir, workspaceDir, scope, platform }) =>
      scope === 'project'
        ? path.join(workspaceDir, '.zed', 'settings.json')
        : path.join(appDataDir(homeDir, platform), 'zed', 'settings.json'),
    detectDirs: ({ homeDir, platform }) => [path.join(appDataDir(homeDir, platform), 'zed')],
    buildEntry: (opts) => ({
      command: {
        path: 'node',
        args: buildBaseArgs(opts),
        env: {},
      },
    }),
  },
  {
    id: 'kiro',
    name: 'Kiro',
    format: 'json',
    rootKey: 'mcpServers',
    scopes: ['project', 'user'],
    defaultScope: 'project',
    resolvePath: ({ homeDir, workspaceDir, scope }) =>
      scope === 'user' ? path.join(homeDir, '.kiro', 'settings', 'mcp.json') : path.join(workspaceDir, '.kiro', 'settings', 'mcp.json'),
    detectDirs: ({ homeDir }) => [path.join(homeDir, '.kiro')],
    buildEntry: enabledFalseDisabledEntry,
  },
  {
    id: 'antigravity',
    name: 'Antigravity',
    format: 'json',
    rootKey: 'mcpServers',
    scopes: ['user'],
    defaultScope: 'user',
    resolvePath: ({ homeDir }) => path.join(homeDir, '.gemini', 'antigravity', 'mcp_config.json'),
    detectDirs: ({ homeDir }) => [path.join(homeDir, '.gemini', 'antigravity')],
    buildEntry: standardMcpEntry,
  },
  {
    id: 'omk',
    name: 'OMK',
    format: 'json',
    rootKey: 'mcpServers',
    scopes: ['user', 'project'],
    defaultScope: 'user',
    resolvePath: ({ homeDir, workspaceDir, scope }) =>
      scope === 'project' ? path.join(workspaceDir, '.omk', 'mcp.json') : path.join(homeDir, '.omk', 'agent', 'mcp.json'),
    detectDirs: ({ homeDir }) => [path.join(homeDir, '.omk', 'agent')],
    buildEntry: standardMcpEntry,
  },
  {
    id: 'pi',
    name: 'Pi Coding Agent',
    format: 'json',
    rootKey: 'mcpServers',
    scopes: ['user', 'project'],
    defaultScope: 'user',
    resolvePath: ({ homeDir, workspaceDir, scope }) =>
      scope === 'project' ? path.join(workspaceDir, '.pi', 'mcp.json') : path.join(homeDir, '.pi', 'agent', 'mcp.json'),
    detectDirs: ({ homeDir }) => [path.join(homeDir, '.pi', 'agent')],
    buildEntry: standardMcpEntry,
  },
  {
    id: 'amp',
    name: 'Amp',
    format: 'json',
    rootKey: 'amp.mcpServers',
    scopes: ['user', 'project'],
    defaultScope: 'user',
    resolvePath: ({ homeDir, workspaceDir, scope, platform }) =>
      scope === 'project'
        ? path.join(workspaceDir, '.amp', 'settings.json')
        : path.join(appDataDir(homeDir, platform), 'amp', 'settings.json'),
    detectDirs: ({ homeDir, platform }) => [path.join(appDataDir(homeDir, platform), 'amp')],
    buildEntry: standardMcpEntry,
  },
  {
    id: 'goose',
    name: 'Goose',
    format: 'yaml-goose',
    scopes: ['user'],
    defaultScope: 'user',
    resolvePath: ({ homeDir, platform }) => path.join(appDataDir(homeDir, platform), 'goose', 'config.yaml'),
    detectDirs: ({ homeDir, platform }) => [path.join(appDataDir(homeDir, platform), 'goose')],
    buildEntry: standardMcpEntry,
  },
  {
    id: 'continue',
    name: 'Continue',
    format: 'yaml-continue',
    scopes: ['project', 'user'],
    defaultScope: 'project',
    resolvePath: ({ homeDir, workspaceDir, scope }) =>
      scope === 'user'
        ? path.join(homeDir, '.continue', 'mcpServers', `${SERVER_NAME}.yaml`)
        : path.join(workspaceDir, '.continue', 'mcpServers', `${SERVER_NAME}.yaml`),
    detectDirs: ({ homeDir }) => [path.join(homeDir, '.continue')],
    buildEntry: standardMcpEntry,
  },
  {
    id: 'trae',
    name: 'Trae',
    format: 'json',
    rootKey: 'mcpServers',
    scopes: ['project', 'user'],
    defaultScope: 'project',
    resolvePath: ({ homeDir, workspaceDir, scope }) =>
      scope === 'user' ? path.join(homeDir, '.trae', 'mcp.json') : path.join(workspaceDir, '.trae', 'mcp.json'),
    detectDirs: ({ homeDir }) => [path.join(homeDir, '.trae')],
    buildEntry: standardMcpEntry,
  },
];

const HARNESS_MAP = new Map(HARNESSES.map((h) => [h.id, h]));

function getHarness(id) {
  return HARNESS_MAP.get(String(id || '').toLowerCase()) || null;
}

function listHarnesses({ homeDir = os.homedir(), workspaceDir = process.cwd(), platform = process.platform } = {}) {
  return HARNESSES.map((h) => {
    const detected = h.detectDirs({ homeDir, workspaceDir, platform }).some((p) => fs.existsSync(p));
    return {
      id: h.id,
      name: h.name,
      format: h.format,
      scopes: h.scopes,
      defaultScope: h.defaultScope,
      detected,
      defaultPath: h.resolvePath({ homeDir, workspaceDir, platform, scope: h.defaultScope }),
    };
  });
}

function renderHarnessSnippet(harnessId, opts) {
  const h = getHarness(harnessId);
  if (!h) {
    throw new Error(`Unknown harness "${harnessId}". Supported: ${HARNESSES.map((x) => x.id).join(', ')}`);
  }
  const entry = h.buildEntry(opts);
  const scope = opts.scope && h.scopes.includes(opts.scope) ? opts.scope : h.defaultScope;
  const targetPath = h.resolvePath({
    homeDir: opts.homeDir || os.homedir(),
    workspaceDir: opts.workspaceDir || process.cwd(),
    platform: opts.platform || process.platform,
    scope,
  });

  let snippet;
  if (h.format === 'toml') {
    snippet = upsertTomlMcpServer('', SERVER_NAME, entry).trim();
  } else if (h.format === 'yaml-goose') {
    snippet = upsertGooseYamlExtension('', SERVER_NAME, entry).trim();
  } else if (h.format === 'yaml-continue') {
    snippet = renderContinueYaml(SERVER_NAME, entry).trim();
  } else {
    snippet = JSON.stringify({ [h.rootKey]: { [SERVER_NAME]: entry } }, null, 2);
  }

  return {
    id: h.id,
    name: h.name,
    format: h.format,
    scope,
    targetPath,
    snippet,
    cliCommand: h.cliCommand ? h.cliCommand(opts) : null,
  };
}

function installHarnessConfig(harnessId, opts) {
  const h = getHarness(harnessId);
  if (!h) {
    throw new Error(`Unknown harness "${harnessId}". Supported: ${HARNESSES.map((x) => x.id).join(', ')}`);
  }
  const scope = opts.scope && h.scopes.includes(opts.scope) ? opts.scope : h.defaultScope;
  const targetPath = opts.customPath
    ? path.resolve(opts.customPath)
    : h.resolvePath({
        homeDir: opts.homeDir || os.homedir(),
        workspaceDir: opts.workspaceDir || process.cwd(),
        platform: opts.platform || process.platform,
        scope,
      });

  const entry = h.buildEntry(opts);

  if (h.format === 'toml') {
    const prev = fs.existsSync(targetPath) ? fs.readFileSync(targetPath, 'utf8') : '';
    const next = upsertTomlMcpServer(prev, SERVER_NAME, entry);
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, next, 'utf8');
  } else if (h.format === 'yaml-goose') {
    const prev = fs.existsSync(targetPath) ? fs.readFileSync(targetPath, 'utf8') : '';
    const next = upsertGooseYamlExtension(prev, SERVER_NAME, entry);
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, next, 'utf8');
  } else if (h.format === 'yaml-continue') {
    const next = renderContinueYaml(SERVER_NAME, entry);
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, next, 'utf8');
  } else {
    mergeJsonConfig(targetPath, h.rootKey, SERVER_NAME, entry);
  }

  return {
    id: h.id,
    name: h.name,
    scope,
    path: targetPath,
    format: h.format,
  };
}
const ADAPTORCH_SERVER_NAME = 'adaptorch';
const DEFAULT_ADAPTORCH_COMMAND = 'uvx';
const DEFAULT_ADAPTORCH_ARGS = ['--from', 'adaptorch-mcp', 'adaptorch-mcp'];

const BLENDER_SERVER_NAME = 'blender';
const DEFAULT_BLENDER_COMMAND = 'rust-blender-mcp';
const DEFAULT_BLENDER_ARGS = ['serve', '--exec', 'off'];

function buildCustomServerEntry(harness, { command, args }) {
  if (harness.id === 'opencode') {
    return { type: 'local', command: [command, ...args], enabled: true };
  }
  if (harness.id === 'zed') {
    return { command: { path: command, args, env: {} } };
  }
  if (harness.id === 'vscode' || harness.id === 'claude-code') {
    return { type: 'stdio', command, args };
  }
  if (harness.id === 'cline' || harness.id === 'roo-code' || harness.id === 'kiro') {
    return { command, args, disabled: false };
  }
  return { command, args };
}

function resolveAdaptOrchSpec(opts = {}) {
  const command = opts.adaptorchCommand || DEFAULT_ADAPTORCH_COMMAND;
  const args = Array.isArray(opts.adaptorchArgs) && opts.adaptorchArgs.length > 0
    ? opts.adaptorchArgs
    : DEFAULT_ADAPTORCH_ARGS;
  return { command, args };
}

function renderAdaptOrchSnippet(harnessId, opts = {}) {
  const h = getHarness(harnessId);
  if (!h) {
    throw new Error(`Unknown harness "${harnessId}". Supported: ${HARNESSES.map((x) => x.id).join(', ')}`);
  }
  const spec = resolveAdaptOrchSpec(opts);
  const entry = buildCustomServerEntry(h, spec);
  const scope = opts.scope && h.scopes.includes(opts.scope) ? opts.scope : h.defaultScope;
  const targetPath = h.resolvePath({
    homeDir: opts.homeDir || os.homedir(),
    workspaceDir: opts.workspaceDir || process.cwd(),
    platform: opts.platform || process.platform,
    scope,
  });

  let snippet;
  if (h.format === 'toml') {
    snippet = upsertTomlMcpServer('', ADAPTORCH_SERVER_NAME, spec).trim();
  } else if (h.format === 'yaml-goose') {
    snippet = upsertGooseYamlExtension('', ADAPTORCH_SERVER_NAME, spec).trim();
  } else if (h.format === 'yaml-continue') {
    snippet = renderContinueYaml(ADAPTORCH_SERVER_NAME, spec).trim();
  } else {
    snippet = JSON.stringify({ [h.rootKey]: { [ADAPTORCH_SERVER_NAME]: entry } }, null, 2);
  }

  let cliCommand = null;
  if (h.id === 'claude-code') cliCommand = `claude mcp add ${ADAPTORCH_SERVER_NAME} -- ${spec.command} ${spec.args.join(' ')}`;
  else if (h.id === 'codex') cliCommand = `codex mcp add ${ADAPTORCH_SERVER_NAME} -- ${spec.command} ${spec.args.join(' ')}`;
  else if (h.id === 'gemini') cliCommand = `gemini mcp add ${ADAPTORCH_SERVER_NAME} ${spec.command} ${spec.args.join(' ')}`;

  return {
    id: h.id,
    name: h.name,
    serverName: ADAPTORCH_SERVER_NAME,
    format: h.format,
    scope,
    targetPath,
    snippet,
    cliCommand,
  };
}

function installAdaptOrchConfig(harnessId, opts = {}) {
  const h = getHarness(harnessId);
  if (!h) {
    throw new Error(`Unknown harness "${harnessId}". Supported: ${HARNESSES.map((x) => x.id).join(', ')}`);
  }
  const scope = opts.scope && h.scopes.includes(opts.scope) ? opts.scope : h.defaultScope;
  const basePath = opts.customPath
    ? path.resolve(opts.customPath)
    : h.resolvePath({
        homeDir: opts.homeDir || os.homedir(),
        workspaceDir: opts.workspaceDir || process.cwd(),
        platform: opts.platform || process.platform,
        scope,
      });
  const targetPath = h.format === 'yaml-continue' && !opts.customPath
    ? path.join(path.dirname(basePath), `${ADAPTORCH_SERVER_NAME}.yaml`)
    : basePath;

  const spec = resolveAdaptOrchSpec(opts);
  const entry = buildCustomServerEntry(h, spec);

  if (h.format === 'toml') {
    const prev = fs.existsSync(targetPath) ? fs.readFileSync(targetPath, 'utf8') : '';
    const next = upsertTomlMcpServer(prev, ADAPTORCH_SERVER_NAME, spec);
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, next, 'utf8');
  } else if (h.format === 'yaml-goose') {
    const prev = fs.existsSync(targetPath) ? fs.readFileSync(targetPath, 'utf8') : '';
    const next = upsertGooseYamlExtension(prev, ADAPTORCH_SERVER_NAME, spec);
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, next, 'utf8');
  } else if (h.format === 'yaml-continue') {
    const next = renderContinueYaml(ADAPTORCH_SERVER_NAME, spec);
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, next, 'utf8');
  } else {
    mergeJsonConfig(targetPath, h.rootKey, ADAPTORCH_SERVER_NAME, entry);
  }

  return {
    id: h.id,
    name: h.name,
    serverName: ADAPTORCH_SERVER_NAME,
    scope,
    path: targetPath,
    format: h.format,
  };
}

function resolveBlenderSpec(opts = {}) {
  const command = opts.blenderCommand || DEFAULT_BLENDER_COMMAND;
  const baseArgs = Array.isArray(opts.blenderArgs) && opts.blenderArgs.length > 0
    ? opts.blenderArgs.slice()
    : DEFAULT_BLENDER_ARGS.slice();
  if (opts.readonly && !baseArgs.includes('--read-only')) {
    baseArgs.push('--read-only');
  }
  return { command, args: baseArgs };
}

function renderBlenderSnippet(harnessId, opts = {}) {
  const h = getHarness(harnessId);
  if (!h) {
    throw new Error(`Unknown harness "${harnessId}". Supported: ${HARNESSES.map((x) => x.id).join(', ')}`);
  }
  const spec = resolveBlenderSpec(opts);
  const entry = buildCustomServerEntry(h, spec);
  const scope = opts.scope && h.scopes.includes(opts.scope) ? opts.scope : h.defaultScope;
  const targetPath = h.resolvePath({
    homeDir: opts.homeDir || os.homedir(),
    workspaceDir: opts.workspaceDir || process.cwd(),
    platform: opts.platform || process.platform,
    scope,
  });

  let snippet;
  if (h.format === 'toml') {
    snippet = upsertTomlMcpServer('', BLENDER_SERVER_NAME, spec).trim();
  } else if (h.format === 'yaml-goose') {
    snippet = upsertGooseYamlExtension('', BLENDER_SERVER_NAME, spec).trim();
  } else if (h.format === 'yaml-continue') {
    snippet = renderContinueYaml(BLENDER_SERVER_NAME, spec).trim();
  } else {
    snippet = JSON.stringify({ [h.rootKey]: { [BLENDER_SERVER_NAME]: entry } }, null, 2);
  }

  let cliCommand = null;
  if (h.id === 'claude-code') cliCommand = `claude mcp add ${BLENDER_SERVER_NAME} -- ${spec.command} ${spec.args.join(' ')}`;
  else if (h.id === 'codex') cliCommand = `codex mcp add ${BLENDER_SERVER_NAME} -- ${spec.command} ${spec.args.join(' ')}`;
  else if (h.id === 'gemini') cliCommand = `gemini mcp add ${BLENDER_SERVER_NAME} ${spec.command} ${spec.args.join(' ')}`;

  return {
    id: h.id,
    name: h.name,
    serverName: BLENDER_SERVER_NAME,
    format: h.format,
    scope,
    targetPath,
    snippet,
    cliCommand,
  };
}

function installBlenderConfig(harnessId, opts = {}) {
  const h = getHarness(harnessId);
  if (!h) {
    throw new Error(`Unknown harness "${harnessId}". Supported: ${HARNESSES.map((x) => x.id).join(', ')}`);
  }
  const scope = opts.scope && h.scopes.includes(opts.scope) ? opts.scope : h.defaultScope;
  const basePath = opts.customPath
    ? path.resolve(opts.customPath)
    : h.resolvePath({
        homeDir: opts.homeDir || os.homedir(),
        workspaceDir: opts.workspaceDir || process.cwd(),
        platform: opts.platform || process.platform,
        scope,
      });
  const targetPath = h.format === 'yaml-continue' && !opts.customPath
    ? path.join(path.dirname(basePath), `${BLENDER_SERVER_NAME}.yaml`)
    : basePath;

  const spec = resolveBlenderSpec(opts);
  const entry = buildCustomServerEntry(h, spec);

  if (h.format === 'toml') {
    const prev = fs.existsSync(targetPath) ? fs.readFileSync(targetPath, 'utf8') : '';
    const next = upsertTomlMcpServer(prev, BLENDER_SERVER_NAME, spec);
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, next, 'utf8');
  } else if (h.format === 'yaml-goose') {
    const prev = fs.existsSync(targetPath) ? fs.readFileSync(targetPath, 'utf8') : '';
    const next = upsertGooseYamlExtension(prev, BLENDER_SERVER_NAME, spec);
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, next, 'utf8');
  } else if (h.format === 'yaml-continue') {
    const next = renderContinueYaml(BLENDER_SERVER_NAME, spec);
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, next, 'utf8');
  } else {
    mergeJsonConfig(targetPath, h.rootKey, BLENDER_SERVER_NAME, entry);
  }

  return {
    id: h.id,
    name: h.name,
    serverName: BLENDER_SERVER_NAME,
    scope,
    path: targetPath,
    format: h.format,
  };
}

module.exports = {
  SERVER_NAME,
  ADAPTORCH_SERVER_NAME,
  DEFAULT_ADAPTORCH_COMMAND,
  DEFAULT_ADAPTORCH_ARGS,
  BLENDER_SERVER_NAME,
  DEFAULT_BLENDER_COMMAND,
  DEFAULT_BLENDER_ARGS,
  HARNESSES,
  getHarness,
  listHarnesses,
  renderHarnessSnippet,
  installHarnessConfig,
  renderAdaptOrchSnippet,
  installAdaptOrchConfig,
  renderBlenderSnippet,
  installBlenderConfig,
  mergeJsonConfig,
  upsertTomlMcpServer,
  upsertGooseYamlExtension,
  renderContinueYaml,
  buildBaseArgs,
};
