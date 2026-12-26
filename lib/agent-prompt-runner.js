'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { planRobloxAdaptOrchDag } = require('./adaptorch-planner');

const MAX_PROMPT_BYTES = 32 * 1024;
const MAX_OUTPUT_BYTES = 256 * 1024;
const MAX_LOG_LINES = 300;
const AUTO_PRIORITY = ['claude', 'agy', 'cursor', 'codex', 'gemini', 'opencode', 'omk', 'pi'];
const ANSI_RE = /\x1B\[[0-9;]*[A-Za-z]/g;

function stripAnsi(str) {
  return String(str || '').replace(ANSI_RE, '');
}

const AGENT_CLI_ADAPTERS = {
  claude: {
    id: 'claude',
    name: 'Claude Code CLI',
    binaries: ['claude'],
    tempMcpConfig: true,
    buildArgs: ({ compiledPrompt, tempMcpPath, model }) => {
      const args = ['-p', compiledPrompt];
      if (tempMcpPath) args.push('--mcp-config', tempMcpPath);
      args.push('--permission-mode', 'acceptEdits', '--output-format', 'text');
      if (model) args.push('--model', model);
      return args;
    },
  },
  agy: {
    id: 'agy',
    name: 'Antigravity CLI',
    binaries: ['agy'],
    tempMcpConfig: false,
    buildArgs: ({ compiledPrompt, workspaceRoot, model }) => {
      const args = ['-p', compiledPrompt, '--mode', 'accept-edits', '--output-format', 'text'];
      if (workspaceRoot) args.push('--add-dir', workspaceRoot);
      if (model) args.push('--model', model);
      return args;
    },
  },
  cursor: {
    id: 'cursor',
    name: 'Cursor CLI',
    binaries: ['agent', 'cursor-agent'],
    tempMcpConfig: false,
    buildArgs: ({ compiledPrompt, workspaceRoot, model }) => {
      const args = ['-p', compiledPrompt, '--workspace', workspaceRoot, '--output-format', 'text', '--approve-mcps', '--trust', '--force'];
      if (model) args.push('--model', model);
      return args;
    },
  },
  codex: {
    id: 'codex',
    name: 'OpenAI Codex CLI',
    binaries: ['codex'],
    tempMcpConfig: false,
    buildArgs: ({ compiledPrompt, model }) => {
      const args = ['-a', 'never', 'exec'];
      if (model) args.push('-m', model);
      args.push(compiledPrompt);
      return args;
    },
  },
  gemini: {
    id: 'gemini',
    name: 'Gemini CLI',
    binaries: ['gemini'],
    tempMcpConfig: false,
    buildArgs: ({ compiledPrompt, model }) => {
      const args = ['-p', compiledPrompt, '--yolo'];
      if (model) args.push('-m', model);
      return args;
    },
  },
  opencode: {
    id: 'opencode',
    name: 'OpenCode CLI',
    binaries: ['opencode'],
    tempMcpConfig: false,
    buildArgs: ({ compiledPrompt, model }) => {
      const args = ['run', '--auto'];
      if (model) args.push('-m', model);
      args.push(compiledPrompt);
      return args;
    },
  },
  omk: {
    id: 'omk',
    name: 'OMK CLI',
    binaries: ['omk'],
    tempMcpConfig: false,
    buildArgs: ({ compiledPrompt, model }) => {
      const args = ['-p', compiledPrompt, '--no-session', '--mode', 'text'];
      if (model) args.push('--model', model);
      return args;
    },
  },
  pi: {
    id: 'pi',
    name: 'Pi Coding Agent CLI',
    binaries: ['pi'],
    tempMcpConfig: false,
    buildArgs: ({ compiledPrompt, model }) => {
      const args = ['-p', '--no-session'];
      if (model) args.push('--model', model);
      args.push(compiledPrompt);
      return args;
    },
  },
};

function defaultExtraBinDirs(homeDir = os.homedir(), platform = process.platform) {
  if (platform === 'win32') return [];
  const dirs = [
    path.join(homeDir, '.local', 'bin'),
    path.join(homeDir, '.npm-global', 'bin'),
    path.join(homeDir, '.bun', 'bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ];
  if (platform === 'darwin') {
    dirs.push('/Applications/Cursor.app/Contents/Resources/app/bin');
  }
  return dirs;
}

function isExecutableFile(filePath, platform = process.platform) {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return false;
    if (platform === 'win32') return true;
    fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function findBinaryInDirs(binaryName, dirs, platform = process.platform) {
  const candidates = platform === 'win32'
    ? [binaryName, `${binaryName}.exe`, `${binaryName}.cmd`, `${binaryName}.bat`]
    : [binaryName];

  for (const dir of dirs) {
    if (!dir) continue;
    for (const candidate of candidates) {
      const full = path.join(dir, candidate);
      if (isExecutableFile(full, platform)) return full;
    }
  }
  return null;
}

function detectInstalledAgents({
  pathEnv = process.env.PATH || '',
  extraDirs = null,
  platform = process.platform,
  homeDir = os.homedir(),
} = {}) {
  const sep = platform === 'win32' ? ';' : ':';
  const searchDirs = Array.from(new Set([
    ...String(pathEnv).split(sep).filter(Boolean),
    ...(Array.isArray(extraDirs) ? extraDirs : defaultExtraBinDirs(homeDir, platform)),
  ]));

  const agents = Object.values(AGENT_CLI_ADAPTERS).map((adapter) => {
    let resolvedBinary = null;
    for (const bin of adapter.binaries) {
      resolvedBinary = findBinaryInDirs(bin, searchDirs, platform);
      if (resolvedBinary) break;
    }
    return {
      id: adapter.id,
      name: adapter.name,
      binaries: adapter.binaries.slice(),
      resolvedBinary,
      available: Boolean(resolvedBinary),
      mode: 'cli',
    };
  });

  agents.push({
    id: 'mcp-inbox',
    name: 'Active MCP Client Inbox (IDE/Chat)',
    binaries: [],
    resolvedBinary: null,
    available: true,
    mode: 'inbox',
  });

  return agents;
}

function resolveAgent(requestedAgent = 'auto', detectedList = null) {
  const list = Array.isArray(detectedList) ? detectedList : detectInstalledAgents();
  const req = String(requestedAgent || 'auto').trim().toLowerCase();

  if (req === 'auto') {
    for (const id of AUTO_PRIORITY) {
      const found = list.find((a) => a.id === id && a.available);
      if (found) return { ok: true, agent: found };
    }
    const inbox = list.find((a) => a.id === 'mcp-inbox');
    return { ok: true, agent: inbox };
  }

  const found = list.find((a) => a.id === req);
  if (!found) {
    return {
      ok: false,
      error: `Unknown agent "${requestedAgent}". Supported: auto, ${list.map((a) => a.id).join(', ')}`,
      availableAgents: list.filter((a) => a.available).map((a) => a.id),
    };
  }
  if (!found.available) {
    return {
      ok: false,
      error: `Agent "${req}" CLI binary (${found.binaries.join(' / ')}) is not installed or not on PATH.`,
      availableAgents: list.filter((a) => a.available).map((a) => a.id),
    };
  }
  return { ok: true, agent: found };
}

function compileRobloxEditPrompt({
  prompt,
  context = {},
  bridgePort = 38890,
  workspaceRoot = process.cwd(),
  autoVerify = true,
} = {}) {
  const cleanPrompt = String(prompt || '').trim();
  const dagPlan = planRobloxAdaptOrchDag({ goal: cleanPrompt });
  const workflow = dagPlan.ok ? dagPlan.workflow : 'feature';
  const mappedTools = dagPlan.ok && dagPlan.robloxToolMapping
    ? Array.from(new Set(Object.values(dagPlan.robloxToolMapping).flat()))
    : ['studio_get_tree', 'studio_write_script', 'luau_validate_script'];
  const sep = process.platform === 'win32' ? ';' : ':';
  const searchDirs = Array.from(new Set([
    ...String(process.env.PATH || '').split(sep).filter(Boolean),
    ...defaultExtraBinDirs(),
  ]));
  const blenderAvailable = Boolean(findBinaryInDirs('rust-blender-mcp', searchDirs));

  const lines = [
    'You are executing a live Roblox Studio edit requested from the Roblox Studio Prompt Window or CLI.',
    '',
    '## User Request',
    cleanPrompt,
    '',
    '## Environment',
    `- MCP server: \`roblox-studio\` connected to \`http://127.0.0.1:${bridgePort}\``,
    `- Workspace root: \`${workspaceRoot}\``,
    `- Inferred workflow: \`${workflow}\``,
    `- Companion 3D asset MCP (\`rust-blender-mcp\`): ${blenderAvailable ? 'installed' : 'not detected on PATH'}`,
    `- Recommended tools: ${mappedTools.map((t) => `\`${t}\``).join(', ')}`,
  ];

  if (dagPlan.ok && dagPlan.schedule && Array.isArray(dagPlan.schedule.parallelWaves)) {
    lines.push('', '## Execution Schedule (DAG Waves)');
    dagPlan.schedule.parallelWaves.forEach((wave, idx) => {
      lines.push(`- Wave ${idx + 1}: ${wave.join(', ')}`);
    });
    if (Array.isArray(dagPlan.schedule.criticalPath) && dagPlan.schedule.criticalPath.length > 0) {
      lines.push(`- Critical path: ${dagPlan.schedule.criticalPath.join(' -> ')}`);
    }
  }

  if (context && typeof context === 'object') {
    const ctxLines = [];
    if (context.placeName || context.placeId !== undefined) {
      ctxLines.push(`- Place: ${context.placeName || 'Untitled'} (PlaceId: ${context.placeId ?? 0})`);
    }
    if (Array.isArray(context.selection) && context.selection.length > 0) {
      ctxLines.push('- Selected Instances:');
      for (const item of context.selection.slice(0, 10)) {
        const summary = `  - \`${item.path || item.name}\` (${item.className || 'Instance'})`;
        ctxLines.push(summary);
        if (typeof item.source === 'string' && item.source.trim()) {
          ctxLines.push('    ```luau');
          ctxLines.push(item.source.slice(0, 4000));
          ctxLines.push('    ```');
        }
        if (item.partCount !== undefined || item.jointCount !== undefined) {
          ctxLines.push(`    - parts=${item.partCount ?? 0}, joints=${item.jointCount ?? 0}`);
        }
      }
    }
    if (Array.isArray(context.errors) && context.errors.length > 0) {
      ctxLines.push('- Recent Studio Console Errors/Warnings:');
      for (const e of context.errors.slice(-15)) {
        ctxLines.push(`  - [${e.level || 'error'}] ${String(e.message || e).slice(0, 300)}`);
      }
    }
    if (typeof context.treeSummary === 'string' && context.treeSummary.trim()) {
      ctxLines.push(`- Explorer summary: ${context.treeSummary.slice(0, 1000)}`);
    }
    if (ctxLines.length > 0) {
      lines.push('', '## Live Studio Context', ...ctxLines);
    }
  }

  lines.push('', '## Execution Rules');
  lines.push('1. Use the `roblox-studio` MCP tools directly (Undo-safe ChangeHistoryService operations).');
  lines.push('2. For rigs/animations, use `rig_build_blueprint` -> `rig_verify` -> `anim_generate` -> `anim_verify` -> `studio_rig_apply` / `studio_animation_apply`.');
  lines.push('   For instant multi-part Roblox 3D assets (weapons, props, trees, houses, vehicles, obby stages), use `asset_build_blueprint` -> `studio_asset_apply`.');
  if (workflow === 'asset_3d_pipeline') {
    lines.push('   For 3D meshes/props/PBR assets, use the companion `blender` (`rust-blender-mcp`) MCP tools (`mesh_edit`, `nodes`, `check(profile=game)`, `look`, `export`) and import FBX/GLB into Roblox Studio.');
  }
  if (autoVerify) {
    lines.push('3. Validate every created or edited script with `luau_validate_script` or `certify_artifact` until there are 0 errors, then check `studio_console_output`.');
  }
  lines.push('4. Reply concisely in the same language as the user request, listing exact modified Studio paths and verification results.');

  return {
    compiledPrompt: lines.join('\n'),
    workflow,
    recommendedTools: mappedTools,
  };
}

function createTempMcpConfig({ entryFile, workspaceRoot, bridgePort }) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'roblox-mcp-cfg-'));
  const cfgPath = path.join(tmpDir, 'mcp.json');
  const mcpServers = {
    'roblox-studio': {
      type: 'stdio',
      command: process.execPath,
      args: [path.resolve(entryFile), '--workspace', path.resolve(workspaceRoot), '--port', String(bridgePort)],
    },
  };
  const sep = process.platform === 'win32' ? ';' : ':';
  const searchDirs = Array.from(new Set([
    ...String(process.env.PATH || '').split(sep).filter(Boolean),
    ...defaultExtraBinDirs(),
  ]));
  const blenderBin = findBinaryInDirs('rust-blender-mcp', searchDirs);
  if (blenderBin) {
    mcpServers.blender = {
      type: 'stdio',
      command: blenderBin,
      args: ['serve', '--exec', 'off'],
    };
  }
  const payload = { mcpServers };
  fs.writeFileSync(cfgPath, JSON.stringify(payload, null, 2), 'utf8');
  return {
    cfgPath,
    cleanup: () => {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        // Ignore cleanup errors
      }
    },
  };
}

function sanitizeJobView(job) {
  if (!job) return null;
  return {
    id: job.id,
    status: job.status,
    mode: job.mode,
    agent: job.agent,
    model: job.model,
    workflow: job.workflow,
    prompt: job.prompt,
    context: job.context,
    command: job.command,
    args: job.args,
    exitCode: job.exitCode,
    logs: job.logs,
    output: job.output,
    reply: job.reply,
    modifiedPaths: job.modifiedPaths,
    error: job.error,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    finishedAt: job.finishedAt,
    durationMs: job.finishedAt ? job.finishedAt - job.createdAt : Date.now() - job.createdAt,
  };
}

class PromptJobManager {
  constructor({
    workspaceRoot = process.cwd(),
    entryFile = path.join(__dirname, '..', 'index.js'),
    getBridgePort = () => 38890,
    readonly = false,
    maxJobs = 50,
    defaultTimeoutMs = 180000,
    customSpawn = null,
    detectAgentsFn = null,
  } = {}) {
    this.workspaceRoot = path.resolve(workspaceRoot);
    this.entryFile = path.resolve(entryFile);
    this.getBridgePort = getBridgePort;
    this.readonly = Boolean(readonly);
    this.maxJobs = maxJobs;
    this.defaultTimeoutMs = defaultTimeoutMs;
    this.spawnFn = customSpawn || spawn;
    this.detectAgentsFn = detectAgentsFn || detectInstalledAgents;
    this.jobs = new Map();
    this.order = [];
    this.activeProcs = new Map();
    this.cleanups = new Map();
  }

  listAgents() {
    const agents = this.detectAgentsFn();
    const resolved = resolveAgent('auto', agents);
    return {
      ok: true,
      readonly: this.readonly,
      recommendedDefault: resolved.ok ? resolved.agent.id : 'mcp-inbox',
      agents,
    };
  }

  _storeJob(job) {
    this.jobs.set(job.id, job);
    this.order.push(job.id);
    while (this.order.length > this.maxJobs) {
      const evictIdx = this.order.findIndex((id) => !this.activeProcs.has(id));
      if (evictIdx === -1) break;
      const [oldest] = this.order.splice(evictIdx, 1);
      this.jobs.delete(oldest);
    }
  }

  _appendLog(job, rawLine) {
    const clean = stripAnsi(rawLine).trimEnd();
    if (!clean) return;
    job.logs.push(clean.slice(0, 500));
    if (job.logs.length > MAX_LOG_LINES) {
      job.logs.splice(0, job.logs.length - MAX_LOG_LINES);
    }
    job.updatedAt = Date.now();
  }

  submitPrompt({
    prompt,
    agent = 'auto',
    model = null,
    context = {},
    dryRun = false,
    timeoutMs = null,
    autoVerify = true,
    customCommand = null,
  } = {}) {
    if (this.readonly) {
      return {
        ok: false,
        statusCode: 403,
        error: 'Prompt execution is disabled in --readonly mode.',
      };
    }
    const cleanPrompt = String(prompt || '').trim();
    if (!cleanPrompt) {
      return { ok: false, statusCode: 400, error: 'prompt must be a non-empty string.' };
    }
    if (Buffer.byteLength(cleanPrompt, 'utf8') > MAX_PROMPT_BYTES) {
      return { ok: false, statusCode: 400, error: `prompt exceeds ${MAX_PROMPT_BYTES} byte limit.` };
    }

    const bridgePort = this.getBridgePort() || 38890;
    const compiled = compileRobloxEditPrompt({
      prompt: cleanPrompt,
      context: context && typeof context === 'object' ? context : {},
      bridgePort,
      workspaceRoot: this.workspaceRoot,
      autoVerify,
    });

    let command = null;
    let args = [];
    let resolvedAgentId = null;
    let mode = 'cli';
    let needsTempMcp = false;

    if (customCommand && typeof customCommand === 'object' && typeof customCommand.bin === 'string') {
      command = customCommand.bin;
      args = Array.isArray(customCommand.args) ? customCommand.args.map(String) : [];
      resolvedAgentId = String(agent || 'custom');
      mode = 'cli';
    } else {
      const detected = this.detectAgentsFn();
      const resolved = resolveAgent(agent, detected);
      if (!resolved.ok) {
        return {
          ok: false,
          statusCode: 400,
          error: resolved.error,
          availableAgents: resolved.availableAgents,
        };
      }
      resolvedAgentId = resolved.agent.id;
      mode = resolved.agent.mode;

      if (mode === 'cli') {
        const adapter = AGENT_CLI_ADAPTERS[resolvedAgentId];
        command = resolved.agent.resolvedBinary;
        needsTempMcp = Boolean(adapter.tempMcpConfig);
        const placeholderCfg = needsTempMcp && dryRun ? '<temp-mcp-config.json>' : null;
        args = adapter.buildArgs({
          compiledPrompt: compiled.compiledPrompt,
          workspaceRoot: this.workspaceRoot,
          tempMcpPath: placeholderCfg,
          model: model || null,
        });
      }
    }

    if (dryRun) {
      return {
        ok: true,
        dryRun: true,
        agent: resolvedAgentId,
        mode,
        command,
        args,
        workflow: compiled.workflow,
        recommendedTools: compiled.recommendedTools,
        compiledPrompt: compiled.compiledPrompt,
      };
    }

    const now = Date.now();
    const id = crypto.randomUUID();

    if (mode === 'inbox') {
      const job = {
        id,
        status: 'queued',
        mode: 'inbox',
        agent: 'mcp-inbox',
        model: model || null,
        workflow: compiled.workflow,
        prompt: cleanPrompt,
        compiledPrompt: compiled.compiledPrompt,
        context: context && typeof context === 'object' ? context : {},
        command: null,
        args: [],
        exitCode: null,
        logs: ['Queued for active MCP client (read with studio_prompt_inbox, reply with studio_prompt_reply).'],
        output: '',
        reply: null,
        modifiedPaths: [],
        error: null,
        createdAt: now,
        updatedAt: now,
        finishedAt: null,
      };
      this._storeJob(job);
      return { ok: true, job: sanitizeJobView(job) };
    }

    let tempMcp = null;
    if (needsTempMcp && !customCommand) {
      tempMcp = createTempMcpConfig({
        entryFile: this.entryFile,
        workspaceRoot: this.workspaceRoot,
        bridgePort,
      });
      const adapter = AGENT_CLI_ADAPTERS[resolvedAgentId];
      args = adapter.buildArgs({
        compiledPrompt: compiled.compiledPrompt,
        workspaceRoot: this.workspaceRoot,
        tempMcpPath: tempMcp.cfgPath,
        model: model || null,
      });
    }

    const job = {
      id,
      status: 'running',
      mode: 'cli',
      agent: resolvedAgentId,
      model: model || null,
      workflow: compiled.workflow,
      prompt: cleanPrompt,
      compiledPrompt: compiled.compiledPrompt,
      context: context && typeof context === 'object' ? context : {},
      command,
      args,
      exitCode: null,
      logs: [`Started ${resolvedAgentId} (${path.basename(command)}) for workflow=${compiled.workflow}`],
      output: '',
      reply: null,
      modifiedPaths: [],
      error: null,
      createdAt: now,
      updatedAt: now,
      finishedAt: null,
    };
    this._storeJob(job);

    const effectiveTimeout = Number.isFinite(Number(timeoutMs)) && Number(timeoutMs) > 0
      ? Math.min(600000, Number(timeoutMs))
      : this.defaultTimeoutMs;

    let child;
    try {
      child = this.spawnFn(command, args, {
        shell: false,
        cwd: this.workspaceRoot,
        env: {
          ...process.env,
          ROBLOX_BRIDGE_PORT: String(bridgePort),
          ROBLOX_WORKSPACE: this.workspaceRoot,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      if (tempMcp) tempMcp.cleanup();
      job.status = 'failed';
      job.error = err.message;
      job.finishedAt = Date.now();
      job.updatedAt = job.finishedAt;
      this._appendLog(job, `[error] ${err.message}`);
      return { ok: false, statusCode: 500, error: err.message, job: sanitizeJobView(job) };
    }

    const cleanupOnce = () => {
      if (tempMcp) {
        tempMcp.cleanup();
        tempMcp = null;
      }
      this.cleanups.delete(id);
    };
    this.cleanups.set(id, cleanupOnce);

    let outBytes = 0;
    const appendOutput = (chunk, isErr = false) => {
      const text = stripAnsi(Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk));
      if (outBytes < MAX_OUTPUT_BYTES) {
        const remaining = MAX_OUTPUT_BYTES - outBytes;
        const slice = text.slice(0, remaining);
        job.output += slice;
        outBytes += Buffer.byteLength(slice, 'utf8');
      }
      for (const line of text.split(/\r?\n/)) {
        if (line.trim()) this._appendLog(job, isErr ? `[stderr] ${line}` : line);
      }
    };

    const timer = setTimeout(() => {
      if (job.status === 'running') {
        job.status = 'failed';
        job.error = `Timed out after ${effectiveTimeout}ms`;
        job.finishedAt = Date.now();
        job.updatedAt = job.finishedAt;
        this._appendLog(job, `[timeout] Killing process after ${effectiveTimeout}ms`);
        cleanupOnce();
        try {
          child.kill('SIGTERM');
        } catch {
          // Ignore kill errors
        }
        const killTimer = setTimeout(() => {
          if (this.activeProcs.has(id)) {
            try {
              child.kill('SIGKILL');
            } catch {
              // Ignore kill errors
            }
          }
        }, 2000);
        if (typeof killTimer.unref === 'function') killTimer.unref();
      }
    }, effectiveTimeout);

    this.activeProcs.set(id, { child, timer });

    if (child.stdout) child.stdout.on('data', (c) => appendOutput(c, false));
    if (child.stderr) child.stderr.on('data', (c) => appendOutput(c, true));

    child.on('error', (err) => {
      clearTimeout(timer);
      this.activeProcs.delete(id);
      cleanupOnce();
      if (job.status === 'running') {
        job.status = 'failed';
        job.error = err.message;
        job.finishedAt = Date.now();
        job.updatedAt = job.finishedAt;
        this._appendLog(job, `[error] ${err.message}`);
      }
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      this.activeProcs.delete(id);
      cleanupOnce();
      job.exitCode = code;
      if (job.status === 'running') {
        job.status = code === 0 ? 'completed' : 'failed';
        if (code !== 0 && !job.error) job.error = `Agent exited with code ${code}`;
        job.reply = job.output.trim() || job.reply;
        job.finishedAt = Date.now();
        job.updatedAt = job.finishedAt;
        this._appendLog(job, `[done] exitCode=${code}`);
      }
    });

    return { ok: true, job: sanitizeJobView(job) };
  }

  getJob(id) {
    const job = this.jobs.get(id);
    if (!job) return null;
    return sanitizeJobView(job);
  }

  listJobs({ limit = 20, status = null, mode = null } = {}) {
    const max = Math.max(1, Math.min(100, Number(limit) || 20));
    const items = [];
    for (let i = this.order.length - 1; i >= 0 && items.length < max; i--) {
      const job = this.jobs.get(this.order[i]);
      if (!job) continue;
      if (status && job.status !== status) continue;
      if (mode && job.mode !== mode) continue;
      items.push(sanitizeJobView(job));
    }
    return items;
  }

  replyJob(id, { status = 'completed', reply = '', modifiedPaths = [] } = {}) {
    const job = this.jobs.get(id);
    if (!job) return { ok: false, statusCode: 404, error: `Unknown prompt job id: ${id}` };
    const allowed = new Set(['queued', 'running', 'completed', 'failed', 'cancelled']);
    const nextStatus = allowed.has(status) ? status : 'completed';
    job.status = nextStatus;
    if (typeof reply === 'string' && reply.length > 0) {
      job.reply = reply;
      if (!job.output) job.output = reply;
      this._appendLog(job, `[reply] ${reply}`);
    }
    if (Array.isArray(modifiedPaths) && modifiedPaths.length > 0) {
      job.modifiedPaths = modifiedPaths.map(String);
    }
    job.updatedAt = Date.now();
    if (nextStatus === 'completed' || nextStatus === 'failed' || nextStatus === 'cancelled') {
      job.finishedAt = job.updatedAt;
    }
    return { ok: true, job: sanitizeJobView(job) };
  }

  cancelJob(id) {
    const job = this.jobs.get(id);
    if (!job) return { ok: false, statusCode: 404, error: `Unknown prompt job id: ${id}` };
    if (job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled') {
      return { ok: true, job: sanitizeJobView(job), alreadyFinished: true };
    }
    job.status = 'cancelled';
    job.finishedAt = Date.now();
    job.updatedAt = job.finishedAt;
    this._appendLog(job, '[cancelled] Job cancelled.');

    const active = this.activeProcs.get(id);
    if (active) {
      clearTimeout(active.timer);
      this.activeProcs.delete(id);
      const proc = active.child;
      try {
        proc.kill('SIGTERM');
      } catch {
        // Ignore kill errors
      }
      const killTimer = setTimeout(() => {
        if (proc && proc.exitCode === null) {
          try {
            proc.kill('SIGKILL');
          } catch {
            // Ignore kill errors
          }
        }
      }, 2000);
      if (typeof killTimer.unref === 'function') killTimer.unref();
    }
    const cleanup = this.cleanups.get(id);
    if (cleanup) cleanup();
    return { ok: true, job: sanitizeJobView(job) };
  }

  async waitForJob(id, timeoutMs = 180000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const job = this.jobs.get(id);
      if (!job) return null;
      if (job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled') {
        return sanitizeJobView(job);
      }
      await new Promise((r) => setTimeout(r, 80));
    }
    return this.getJob(id);
  }

  shutdown() {
    for (const [id, active] of this.activeProcs.entries()) {
      clearTimeout(active.timer);
      try {
        active.child.kill('SIGTERM');
      } catch {
        // Ignore kill errors
      }
      this.activeProcs.delete(id);
    }
    for (const cleanup of this.cleanups.values()) {
      cleanup();
    }
    this.cleanups.clear();
  }
}

module.exports = {
  AGENT_CLI_ADAPTERS,
  AUTO_PRIORITY,
  defaultExtraBinDirs,
  findBinaryInDirs,
  detectInstalledAgents,
  resolveAgent,
  compileRobloxEditPrompt,
  PromptJobManager,
};
