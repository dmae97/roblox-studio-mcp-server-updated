'use strict';

const { analyzeLuau } = require('./luau-analyzer');
const { listTemplates, generateLuauScript, lookupApiReference } = require('./luau-templates');
const { planRobloxAdaptOrchDag, WORKFLOW_KINDS } = require('./adaptorch-planner');
const { listRigPresets, RIG_PRESET_NAMES, normalizeRigSpec, buildRigBlueprint, solveRigIK } = require('./rigging-engine');
const { listAnimationPresets, generateAnimation, retargetAnimation } = require('./animation-engine');
const {
  ASSET_PRESET_NAMES,
  ASSET_STYLES,
  listAssetPresets,
  buildAssetBlueprint,
  buildBlenderAssetPrompt,
} = require('./asset-engine');
const {
  verifyLuauCertificate,
  verifyRigCertificate,
  verifyAnimationCertificate,
  verifyDagCertificate,
  verifyBundleCertificate,
  verifyAssetCertificate,
  compareChallengeSolution,
  verifyCertificateReplay,
  repairArtifact,
} = require('./formal-verifier');
const { verifyReleaseCertificate, prepareReleasePackage, RELEASE_FEATURE_TEMPLATES } = require('./release-engine');
const { openCloudPublishPlace, openCloudLuauExecute, openCloudLiveOps } = require('./open-cloud');
const {
  listWorkspaceFiles,
  readWorkspaceFile,
  writeWorkspaceFile,
  patchWorkspaceFile,
  searchWorkspaceFiles,
  scaffoldRobloxProject,
} = require('./workspace-files');

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const LOCAL_WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const STUDIO_WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const STUDIO_DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false };

function inferScriptTypeFromPath(filePath) {
  if (filePath.endsWith('.server.luau') || filePath.endsWith('.server.lua')) return 'Script';
  if (filePath.endsWith('.client.luau') || filePath.endsWith('.client.lua')) return 'LocalScript';
  return 'ModuleScript';
}

function registerAllTools(server, { bridge, workspaceRoot, readonly = false, promptManager = null }) {
  const tools = [
    // --- Free Instant Offline Luau Scripting, Planning & Reference Tools ---
    {
      name: 'luau_list_templates',
      description: 'List all free built-in modern --!strict Roblox Luau script templates (23 templates including rigging, animation, combat, ragdoll, camera, quest, round manager, VFX, audio, monetization ProcessReceipt, PolicyService compliance, AnalyticsService funnel, TextChatService, and MemoryStore leaderboard).',
      inputSchema: { type: 'object', properties: {} },
      annotations: READ_ONLY,
      handler: async () => ({ ok: true, free: true, templates: listTemplates() }),
    },
    {
      name: 'luau_generate_script',
      description: 'Generate a modern --!strict Roblox Luau script from a built-in template or custom Script/LocalScript/ModuleScript. Optionally saves directly to a local file (savePath) or live Roblox Studio (studioPath). 100% free.',
      inputSchema: {
        type: 'object',
        properties: {
          template: {
            type: 'string',
            description: 'Optional template name from luau_list_templates (e.g. leaderstats, datastore, remote_event, shop, obby_checkpoint, tool, npc_patrol, ui_hud, module_service, inventory).',
          },
          name: { type: 'string', description: 'Script or module identifier name.' },
          scriptType: { type: 'string', enum: ['Script', 'LocalScript', 'ModuleScript'], description: 'Roblox script class.' },
          description: { type: 'string', description: 'Short purpose comment for custom scripts.' },
          stats: { type: 'array', items: { type: 'string' }, description: 'Optional stat names for leaderstats template.' },
          savePath: { type: 'string', description: 'Optional workspace-relative file path to write the generated script.' },
          studioPath: { type: 'string', description: 'Optional Roblox Studio path (e.g. ServerScriptService/Leaderstats) to write directly if Studio is connected.' },
        },
      },
      annotations: LOCAL_WRITE,
      handler: async (args) => {
        const generated = generateLuauScript(args);
        const analysis = analyzeLuau(generated.source, { scriptType: generated.scriptType });
        const result = { ...generated, validation: { valid: analysis.valid, counts: analysis.counts } };

        if (args.savePath) {
          result.savedFile = writeWorkspaceFile(workspaceRoot, args.savePath, generated.source);
        }
        if (args.studioPath) {
          result.studioWrite = await bridge.sendCommand('write_script', {
            path: args.studioPath,
            scriptType: generated.scriptType,
            source: generated.source,
          });
        }
        return result;
      },
    },
    {
      name: 'luau_validate_script',
      description: 'Statically validate Roblox Luau code for syntax balance, deprecated APIs (wait/spawn/delay/BodyMovers), client-server security violations, missing DataStore pcall, unvalidated RemoteEvents, and infinite loops.',
      inputSchema: {
        type: 'object',
        properties: {
          source: { type: 'string', description: 'Luau source code to analyze. Omit if filePath is given.' },
          filePath: { type: 'string', description: 'Workspace-relative path to a .luau/.lua file to read and validate.' },
          scriptType: { type: 'string', enum: ['auto', 'Script', 'LocalScript', 'ModuleScript'], description: 'Script context for client-server boundary checks.' },
        },
      },
      annotations: READ_ONLY,
      handler: async (args) => {
        let source = args.source;
        let scriptType = args.scriptType || 'auto';
        if (!source && args.filePath) {
          const loaded = readWorkspaceFile(workspaceRoot, args.filePath);
          if (!loaded.ok) return loaded;
          source = loaded.content;
          if (scriptType === 'auto' && ['Script', 'LocalScript', 'ModuleScript'].includes(loaded.scriptType)) {
            scriptType = loaded.scriptType;
          }
        }
        if (typeof source !== 'string') {
          return { ok: false, error: 'Provide either source or filePath.' };
        }
        return analyzeLuau(source, { scriptType });
      },
    },
    {
      name: 'roblox_api_reference',
      description: 'Instant offline Roblox Studio API and modern Luau best-practice lookup (services, client-server, task-library, datastore, tween, physics, luau-types, collectionservice).',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Topic or keyword (e.g. "datastore", "remote", "tween", "physics"). Empty lists all topics.' },
        },
      },
      annotations: READ_ONLY,
      handler: async (args) => lookupApiReference(args.query || ''),
    },
    {
      name: 'adaptorch_plan_roblox_dag',
      description: 'Build an AdaptOrch-ready DAG payload (subtasks + from/to dependencies + prefer_ensemble_singleton=false) for any Roblox game feature, bug fix, or world build, mapped to Roblox Studio MCP tools for seamless AdaptOrch MCP orchestration.',
      inputSchema: {
        type: 'object',
        properties: {
          goal: { type: 'string', description: 'What to build, refactor, or debug in Roblox Studio (Korean or English).' },
          workflow: { type: 'string', enum: [...WORKFLOW_KINDS], description: 'Optional DAG pattern override (default: auto).' },
          includePlaytest: { type: 'boolean', description: 'Include final playtest + console verification node (default: true).' },
          customSubtasks: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                description: { type: 'string' },
                dependsOn: { type: 'array', items: { type: 'string' } },
              },
              required: ['id', 'description'],
            },
            description: 'Optional custom subtask list instead of auto-decomposition.',
          },
        },
        required: ['goal'],
      },
      annotations: READ_ONLY,
      handler: async (args) => planRobloxAdaptOrchDag(args),
    },
    {
      name: 'luau_scaffold_project',
      description: 'Create a free Rojo/Argon-compatible Roblox project layout (default.project.json, src/server, src/client, src/shared starter Luau scripts).',
      inputSchema: {
        type: 'object',
        properties: {
          projectName: { type: 'string', description: 'Roblox project name (default: MyRobloxGame).' },
          dir: { type: 'string', description: 'Optional relative subfolder inside workspace (default: ".").' },
        },
      },
      annotations: LOCAL_WRITE,
      handler: async (args) => scaffoldRobloxProject(workspaceRoot, args),
    },
    {
      name: 'luau_file_list',
      description: 'List local .luau, .lua, and project config files inside the workspace.',
      inputSchema: {
        type: 'object',
        properties: {
          dir: { type: 'string', description: 'Optional relative directory (default: ".").' },
          maxFiles: { type: 'number', description: 'Maximum files to return (default: 200).' },
        },
      },
      annotations: READ_ONLY,
      handler: async (args) => listWorkspaceFiles(workspaceRoot, args),
    },
    {
      name: 'luau_file_read',
      description: 'Read a local .luau, .lua, or project file inside the workspace.',
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Workspace-relative file path.' },
        },
        required: ['path'],
      },
      annotations: READ_ONLY,
      handler: async (args) => readWorkspaceFile(workspaceRoot, args.path),
    },
    {
      name: 'luau_file_write',
      description: 'Create or overwrite a local .luau, .lua, or project file in the workspace. Automatically runs static Luau checks on .luau/.lua files.',
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Workspace-relative file path (e.g. src/server/Main.server.luau).' },
          content: { type: 'string', description: 'Complete file content.' },
        },
        required: ['path', 'content'],
      },
      annotations: LOCAL_WRITE,
      handler: async (args) => {
        const res = writeWorkspaceFile(workspaceRoot, args.path, args.content);
        if (res.ok && /\.(luau|lua)$/i.test(res.path)) {
          res.validation = analyzeLuau(args.content, { scriptType: inferScriptTypeFromPath(res.path) });
        }
        return res;
      },
    },
    {
      name: 'luau_file_patch',
      description: 'Replace an exact snippet inside a local workspace script without rewriting the entire file.',
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Workspace-relative file path.' },
          find: { type: 'string', description: 'Exact text to find.' },
          replace: { type: 'string', description: 'Replacement text.' },
          replaceAll: { type: 'boolean', description: 'Replace every match instead of only the first (default: false).' },
        },
        required: ['path', 'find', 'replace'],
      },
      annotations: LOCAL_WRITE,
      handler: async (args) => {
        const res = patchWorkspaceFile(workspaceRoot, args.path, args);
        if (res.ok && /\.(luau|lua)$/i.test(res.path)) {
          const updated = readWorkspaceFile(workspaceRoot, res.path);
          if (updated.ok) {
            res.validation = analyzeLuau(updated.content, { scriptType: inferScriptTypeFromPath(res.path) });
          }
        }
        return res;
      },
    },
    {
      name: 'luau_file_search',
      description: 'Case-insensitive text search across local workspace scripts and project files.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Text to search for.' },
          dir: { type: 'string', description: 'Optional relative subfolder.' },
          maxMatches: { type: 'number', description: 'Maximum matches to return (default: 50).' },
        },
        required: ['query'],
      },
      annotations: READ_ONLY,
      handler: async (args) => searchWorkspaceFiles(workspaceRoot, args),
    },

    // --- Free Live Roblox Studio Inspection & Debugging Tools (Parity with #1 & #2) ---
    {
      name: 'studio_status',
      description: 'Check live Roblox Studio plugin connection status, bridge port, place metadata, read-only mode, and local workspace root.',
      inputSchema: { type: 'object', properties: {} },
      annotations: READ_ONLY,
      handler: async () => ({
        ok: true,
        free: true,
        readonly,
        workspaceRoot,
        bridge: await bridge.getLiveStatus(),
        setupCommand: 'npm run setup:all',
      }),
    },
    {
      name: 'studio_get_tree',
      description: 'Inspect the Roblox Studio Explorer hierarchy starting from a path (e.g. "game", "Workspace", "ServerScriptService", "ReplicatedStorage").',
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Starting Instance path (default: "game").' },
          depth: { type: 'number', description: 'Max recursion depth (1-6, default: 3).' },
          classFilter: { type: 'string', description: 'Optional Roblox ClassName filter (e.g. "Script", "BasePart").' },
        },
      },
      annotations: READ_ONLY,
      handler: async (args) => bridge.sendCommand('get_tree', {
        path: args.path || 'game',
        depth: Math.max(1, Math.min(6, Number(args.depth) || 3)),
        classFilter: args.classFilter || null,
      }),
    },
    {
      name: 'studio_get_properties',
      description: 'Read property values, Attributes, and CollectionService Tags of an Instance in live Roblox Studio.',
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Studio path of the target Instance.' },
          properties: {
            type: 'array',
            items: { type: 'string' },
            description: 'Optional list of specific property names to read (defaults to common properties for the ClassName).',
          },
        },
        required: ['path'],
      },
      annotations: READ_ONLY,
      handler: async (args) => bridge.sendCommand('get_properties', {
        path: args.path,
        properties: Array.isArray(args.properties) ? args.properties : null,
      }),
    },
    {
      name: 'studio_read_script',
      description: 'Read the Luau source code (with line count) of a Script, LocalScript, or ModuleScript inside live Roblox Studio.',
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Studio path, e.g. "ServerScriptService/Main" or "ReplicatedStorage/Shared/Config".' },
          startLine: { type: 'number', description: 'Optional 1-based start line for reading large scripts.' },
          endLine: { type: 'number', description: 'Optional 1-based end line.' },
        },
        required: ['path'],
      },
      annotations: READ_ONLY,
      handler: async (args) => bridge.sendCommand('read_script', {
        path: args.path,
        startLine: Number.isFinite(Number(args.startLine)) ? Number(args.startLine) : null,
        endLine: Number.isFinite(Number(args.endLine)) ? Number(args.endLine) : null,
      }),
    },
    {
      name: 'studio_search_instances',
      description: 'Search live Roblox Studio instances by name substring, ClassName, or Luau script source text (with matching line numbers).',
      inputSchema: {
        type: 'object',
        properties: {
          rootPath: { type: 'string', description: 'Search scope root (default: "game").' },
          nameContains: { type: 'string', description: 'Case-insensitive instance name substring.' },
          className: { type: 'string', description: 'Exact or IsA class filter (e.g. "Script", "BasePart").' },
          sourceContains: { type: 'string', description: 'Case-insensitive substring inside Script/LocalScript/ModuleScript Source.' },
          limit: { type: 'number', description: 'Max matches (default: 50).' },
        },
      },
      annotations: READ_ONLY,
      handler: async (args) => bridge.sendCommand('search_instances', {
        rootPath: args.rootPath || 'game',
        nameContains: args.nameContains || null,
        className: args.className || null,
        sourceContains: args.sourceContains || null,
        limit: Math.max(1, Math.min(200, Number(args.limit) || 50)),
      }),
    },
    {
      name: 'studio_console_output',
      description: 'Read recent live Roblox Studio console output captured from LogService (info, warnings, errors with timestamps).',
      inputSchema: {
        type: 'object',
        properties: {
          level: { type: 'string', enum: ['all', 'info', 'warning', 'error'], description: 'Filter by log level (default: all).' },
          limit: { type: 'number', description: 'Maximum log entries to return (default: 100).' },
          clear: { type: 'boolean', description: 'Clear buffered logs after reading (default: false).' },
        },
      },
      annotations: READ_ONLY,
      handler: async (args) => bridge.sendCommand('console_output', {
        level: args.level || 'all',
        limit: Math.max(1, Math.min(200, Number(args.limit) || 100)),
        clear: Boolean(args.clear),
      }),
    },
    {
      name: 'studio_selection',
      description: readonly
        ? 'Get currently selected Instances in Roblox Studio (read-only mode disables action="set").'
        : 'Get currently selected Instances in Roblox Studio, or set Selection to specific paths.',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: readonly ? ['get'] : ['get', 'set'], description: readonly ? '"get" reads current Studio selection.' : '"get" reads current Studio selection; "set" selects given paths (default: get).' },
          paths: { type: 'array', items: { type: 'string' }, description: 'Instance paths to select when action="set".' },
        },
      },
      annotations: READ_ONLY,
      handler: async (args) => {
        const action = args.action || 'get';
        if (readonly && action === 'set') {
          return { ok: false, error: 'studio_selection action="set" is disabled in --readonly mode.' };
        }
        return bridge.sendCommand('selection', {
          action,
          paths: Array.isArray(args.paths) ? args.paths : [],
        });
      },
    },

    // --- Free Live Roblox Studio Authoring, Bulk Ops, Assets & Playtest Tools ---
    {
      name: 'studio_write_script',
      description: 'Create or update a Script, LocalScript, or ModuleScript in live Roblox Studio (with Ctrl+Z Undo support and automatic Luau static validation).',
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Studio path, e.g. "ServerScriptService/Leaderstats". Intermediate Folders are created automatically if missing.' },
          source: { type: 'string', description: 'Complete Luau source code.' },
          scriptType: { type: 'string', enum: ['Script', 'LocalScript', 'ModuleScript'], description: 'Script class when creating a new script (default: Script).' },
          disabled: { type: 'boolean', description: 'Optional Disabled flag for Script/LocalScript.' },
        },
        required: ['path', 'source'],
      },
      annotations: STUDIO_WRITE,
      handler: async (args) => {
        const scriptType = args.scriptType || 'Script';
        const validation = analyzeLuau(args.source, { scriptType });
        const res = await bridge.sendCommand('write_script', {
          path: args.path,
          source: args.source,
          scriptType,
          disabled: typeof args.disabled === 'boolean' ? args.disabled : undefined,
        });
        return { ...res, validation: { valid: validation.valid, counts: validation.counts, issues: validation.issues } };
      },
    },
    {
      name: 'studio_patch_script',
      description: 'Apply an exact find-and-replace patch inside an existing Roblox Studio script (with Ctrl+Z Undo support).',
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Studio path of the existing script.' },
          find: { type: 'string', description: 'Exact substring to find.' },
          replace: { type: 'string', description: 'Replacement string.' },
          replaceAll: { type: 'boolean', description: 'Replace all occurrences (default: false).' },
        },
        required: ['path', 'find', 'replace'],
      },
      annotations: STUDIO_WRITE,
      handler: async (args) => bridge.sendCommand('patch_script', {
        path: args.path,
        find: args.find,
        replace: args.replace,
        replaceAll: Boolean(args.replaceAll),
      }),
    },
    {
      name: 'studio_edit_script_lines',
      description: 'Edit specific 1-based line ranges in a Roblox Studio script (replace, insert_before, insert_after, or delete) without resending the whole file (Undo-safe).',
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Studio path of the existing script.' },
          mode: { type: 'string', enum: ['replace', 'insert_before', 'insert_after', 'delete'], description: 'Line edit operation.' },
          startLine: { type: 'number', description: '1-based start line number.' },
          endLine: { type: 'number', description: '1-based end line number (defaults to startLine).' },
          text: { type: 'string', description: 'New Luau lines (ignored when mode="delete").' },
        },
        required: ['path', 'mode', 'startLine'],
      },
      annotations: STUDIO_WRITE,
      handler: async (args) => bridge.sendCommand('edit_script_lines', {
        path: args.path,
        mode: args.mode,
        startLine: Number(args.startLine),
        endLine: Number(args.endLine || args.startLine),
        text: typeof args.text === 'string' ? args.text : '',
      }),
    },
    {
      name: 'studio_create_instance',
      description: 'Create any Roblox Instance (Part, Model, Folder, RemoteEvent, ScreenGui, TextLabel, Tool, etc.) in live Roblox Studio with initial properties and Undo support.',
      inputSchema: {
        type: 'object',
        properties: {
          className: { type: 'string', description: 'Roblox ClassName (e.g. "Part", "Folder", "RemoteEvent", "ScreenGui").' },
          parentPath: { type: 'string', description: 'Parent path in Studio (e.g. "Workspace", "ReplicatedStorage/Remotes").' },
          name: { type: 'string', description: 'Instance Name.' },
          properties: {
            type: 'object',
            description: 'Properties map. Supports primitives plus typed objects: {Vector3:[x,y,z]}, {Color3:[r,g,b]}, {UDim2:[xs,xo,ys,yo]}, {CFrame:[x,y,z]}, {Enum:"Material.Neon"}, {BrickColor:"Bright red"}.',
          },
        },
        required: ['className', 'parentPath'],
      },
      annotations: STUDIO_WRITE,
      handler: async (args) => bridge.sendCommand('create_instance', {
        className: args.className,
        parentPath: args.parentPath,
        name: args.name || null,
        properties: args.properties || {},
      }),
    },
    {
      name: 'studio_bulk_create',
      description: 'Create multiple Roblox Instances in one atomic Ctrl+Z Undo step (ideal for grids, obby stages, UI layouts, and NPC spawns).',
      inputSchema: {
        type: 'object',
        properties: {
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                className: { type: 'string' },
                parentPath: { type: 'string' },
                name: { type: 'string' },
                properties: { type: 'object' },
              },
              required: ['className', 'parentPath'],
            },
            description: 'List of instances to create (1-200).',
          },
          label: { type: 'string', description: 'Optional Undo history label.' },
        },
        required: ['items'],
      },
      annotations: STUDIO_WRITE,
      handler: async (args) => bridge.sendCommand('bulk_create', {
        items: Array.isArray(args.items) ? args.items.slice(0, 200) : [],
        label: args.label || 'MCP Bulk Create',
      }, 25000),
    },
    {
      name: 'studio_set_properties',
      description: 'Set one or more properties on an existing Instance in live Roblox Studio (with Undo support).',
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Studio path of the target Instance.' },
          properties: {
            type: 'object',
            description: 'Property key/value map (primitives or {Vector3:[x,y,z]}, {Color3:[r,g,b]}, {UDim2:[xs,xo,ys,yo]}, {CFrame:[x,y,z]}, {Enum:"EnumType.Item"}, {BrickColor:"Name"}).',
          },
        },
        required: ['path', 'properties'],
      },
      annotations: STUDIO_WRITE,
      handler: async (args) => bridge.sendCommand('set_properties', {
        path: args.path,
        properties: args.properties || {},
      }),
    },
    {
      name: 'studio_mass_set_properties',
      description: 'Apply property updates to many Roblox Studio Instances in one atomic Ctrl+Z Undo step.',
      inputSchema: {
        type: 'object',
        properties: {
          paths: { type: 'array', items: { type: 'string' }, description: 'Studio paths to update.' },
          properties: { type: 'object', description: 'Properties to apply to every listed path.' },
          label: { type: 'string', description: 'Optional Undo history label.' },
        },
        required: ['paths', 'properties'],
      },
      annotations: STUDIO_WRITE,
      handler: async (args) => bridge.sendCommand('mass_set_properties', {
        paths: Array.isArray(args.paths) ? args.paths.slice(0, 300) : [],
        properties: args.properties || {},
        label: args.label || 'MCP Mass Set Properties',
      }, 25000),
    },
    {
      name: 'studio_attributes',
      description: 'Get, set, or delete custom Attributes on any Roblox Studio Instance (with Undo support for mutations).',
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Studio path of the Instance.' },
          action: { type: 'string', enum: ['get', 'set', 'delete'], description: '"get" reads all attributes; "set" applies attributes map; "delete" removes attribute name.' },
          attributes: { type: 'object', description: 'Key/value map when action="set".' },
          name: { type: 'string', description: 'Attribute name to delete when action="delete".' },
        },
        required: ['path', 'action'],
      },
      annotations: STUDIO_WRITE,
      handler: async (args) => bridge.sendCommand('attributes', {
        path: args.path,
        action: args.action,
        attributes: args.attributes || {},
        name: args.name || null,
      }),
    },
    {
      name: 'studio_tags',
      description: 'Manage CollectionService tags on Roblox Studio Instances (get_tags, add_tag, remove_tag, get_tagged).',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['get_tags', 'add_tag', 'remove_tag', 'get_tagged'], description: 'Tag operation.' },
          path: { type: 'string', description: 'Instance path (required for get_tags, add_tag, remove_tag).' },
          tag: { type: 'string', description: 'Tag name (required for add_tag, remove_tag, get_tagged).' },
        },
        required: ['action'],
      },
      annotations: STUDIO_WRITE,
      handler: async (args) => bridge.sendCommand('tags', {
        action: args.action,
        path: args.path || null,
        tag: args.tag || null,
      }),
    },
    {
      name: 'studio_insert_model',
      description: 'Insert a Roblox Creator Store model/asset by numeric assetId into Studio (Undo-safe, strips embedded scripts by default to block free-model backdoors).',
      inputSchema: {
        type: 'object',
        properties: {
          assetId: { type: 'number', description: 'Numeric Roblox Asset ID.' },
          parentPath: { type: 'string', description: 'Destination parent path (default: "Workspace").' },
          name: { type: 'string', description: 'Optional rename for the inserted root instance.' },
          position: { type: 'array', items: { type: 'number' }, description: 'Optional [x, y, z] world position to PivotTo.' },
          stripScripts: { type: 'boolean', description: 'Remove embedded Script/LocalScript/ModuleScript instances for safety (default: true).' },
        },
        required: ['assetId'],
      },
      annotations: STUDIO_WRITE,
      handler: async (args) => bridge.sendCommand('insert_model', {
        assetId: Number(args.assetId),
        parentPath: args.parentPath || 'Workspace',
        name: args.name || null,
        position: Array.isArray(args.position) ? args.position : null,
        stripScripts: args.stripScripts !== false,
      }, 25000),
    },
    {
      name: 'studio_playtest',
      description: 'Control or inspect Roblox Studio playtest mode (get_mode, start_play, run_server, stop).',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['get_mode', 'start_play', 'run_server', 'stop'], description: 'Playtest control action.' },
        },
        required: ['action'],
      },
      annotations: STUDIO_WRITE,
      handler: async (args) => bridge.sendCommand('playtest', { action: args.action }),
    },
    {
      name: 'studio_delete_instance',
      description: 'Delete an Instance inside live Roblox Studio (wrapped in ChangeHistoryService for Ctrl+Z Undo).',
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Studio path of the Instance to delete.' },
        },
        required: ['path'],
      },
      annotations: STUDIO_DESTRUCTIVE,
      handler: async (args) => bridge.sendCommand('delete_instance', { path: args.path }),
    },
    {
      name: 'studio_clone_move',
      description: 'Clone or move/reparent/rename an Instance in live Roblox Studio (with Undo support).',
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Source Instance path in Studio.' },
          targetParentPath: { type: 'string', description: 'Destination parent path (optional if only renaming).' },
          newName: { type: 'string', description: 'Optional new Name for the moved or cloned instance.' },
          clone: { type: 'boolean', description: 'If true, clones instead of moving (default: false).' },
        },
        required: ['path'],
      },
      annotations: STUDIO_WRITE,
      handler: async (args) => bridge.sendCommand('clone_move', {
        path: args.path,
        targetParentPath: args.targetParentPath || null,
        newName: args.newName || null,
        clone: Boolean(args.clone),
      }),
    },
    {
      name: 'studio_run_luau',
      description: 'Execute a Luau snippet inside Roblox Studio plugin context (wrapped in pcall + ChangeHistoryService Undo) and capture return value plus print/warn logs.',
      inputSchema: {
        type: 'object',
        properties: {
          code: { type: 'string', description: 'Luau snippet to execute in Studio.' },
          label: { type: 'string', description: 'Optional Undo history label.' },
        },
        required: ['code'],
      },
      annotations: STUDIO_DESTRUCTIVE,
      handler: async (args) => bridge.sendCommand('run_luau', {
        code: args.code,
        label: args.label || 'MCP Run Luau',
      }, 20000),
    },
    {
      name: 'studio_sync_scripts',
      description: 'Free two-way script sync between live Roblox Studio and local Rojo-named .luau files (direction="export" writes Studio scripts to disk; direction="import" pushes local .luau files into Studio).',
      inputSchema: {
        type: 'object',
        properties: {
          direction: { type: 'string', enum: ['export', 'import'], description: '"export" (Studio -> local files) or "import" (local files -> Studio).' },
          localDir: { type: 'string', description: 'Relative local directory (default: "studio-sync").' },
          studioRoots: {
            type: 'array',
            items: { type: 'string' },
            description: 'Studio service roots to export (default: ["ServerScriptService","ReplicatedStorage","StarterGui","StarterPlayer/StarterPlayerScripts","StarterPlayer/StarterCharacterScripts"]).',
          },
        },
        required: ['direction'],
      },
      annotations: STUDIO_WRITE,
      handler: async (args) => {
        const localDir = (args.localDir || 'studio-sync').replace(/^\/+|\/+$/g, '');
        if (args.direction === 'export') {
          const res = await bridge.sendCommand('export_scripts', {
            roots: Array.isArray(args.studioRoots) && args.studioRoots.length > 0
              ? args.studioRoots
              : ['ServerScriptService', 'ReplicatedStorage', 'StarterGui', 'StarterPlayer/StarterPlayerScripts', 'StarterPlayer/StarterCharacterScripts'],
          }, 25000);
          if (!res.ok) return res;
          const scripts = (res.data && res.data.scripts) || [];
          const written = [];
          for (const item of scripts) {
            let ext = '.luau';
            if (item.className === 'Script') ext = '.server.luau';
            else if (item.className === 'LocalScript') ext = '.client.luau';
            const rel = `${localDir}/${item.path}${ext}`;
            writeWorkspaceFile(workspaceRoot, rel, item.source || '');
            written.push(rel);
          }
          return { ok: true, direction: 'export', count: written.length, files: written };
        }

        if (args.direction === 'import') {
          const listed = listWorkspaceFiles(workspaceRoot, { dir: localDir, maxFiles: 500 });
          const scriptsToImport = [];
          for (const file of listed.files) {
            if (!/\.(luau|lua)$/i.test(file.path)) continue;
            const loaded = readWorkspaceFile(workspaceRoot, file.path);
            if (!loaded.ok) continue;
            const relInside = file.path.startsWith(`${localDir}/`)
              ? file.path.slice(localDir.length + 1)
              : file.path;
            const studioPath = relInside
              .replace(/\.(server|client)\.(luau|lua)$/i, '')
              .replace(/\.(luau|lua)$/i, '');
            scriptsToImport.push({
              path: studioPath,
              scriptType: loaded.scriptType === 'File' ? 'ModuleScript' : loaded.scriptType,
              source: loaded.content,
            });
          }
          const res = await bridge.sendCommand('import_scripts', { scripts: scriptsToImport }, 25000);
          return { ...res, direction: 'import', attempted: scriptsToImport.length };
        }

        return { ok: false, error: 'direction must be "export" or "import".' };
      },
    },

    // --- v3.0 Certified Rigging, IK, Animation, Verification & Game-Making Tools ---
    {
      name: 'rig_build_blueprint',
      description: 'Build a mathematically verified Roblox rig blueprint (r15, r6, quadruped, winged_creature, mecha, skinned_bone, or custom parts/joints) with exact Motor6D C0/C1 closure, optional ragdoll BallSocketConstraints, IKControl specs, and --!strict Luau builder.',
      inputSchema: {
        type: 'object',
        properties: {
          preset: { type: 'string', enum: [...RIG_PRESET_NAMES], description: 'Built-in rig preset (default: r15).' },
          name: { type: 'string', description: 'Optional Model name.' },
          scale: { type: 'number', description: 'Uniform positive scale factor (default: 1).' },
          origin: { type: 'array', items: { type: 'number' }, description: 'World root origin [x, y, z] (default: [0, 5, 0]).' },
          includeRagdoll: { type: 'boolean', description: 'Include BallSocketConstraint + NoCollisionConstraint specs (default: false).' },
          includeIK: { type: 'boolean', description: 'Include IKControl specs (default: false).' },
          customParts: { type: 'array', items: { type: 'object' }, description: 'Optional custom part definitions.' },
          customJoints: { type: 'array', items: { type: 'object' }, description: 'Optional custom Motor6D joint definitions.' },
          savePath: { type: 'string', description: 'Optional workspace-relative path to save the generated Luau builder script.' },
        },
      },
      annotations: LOCAL_WRITE,
      handler: async (args) => {
        const built = buildRigBlueprint(args);
        if (!built.ok) return built;
        const certificate = verifyRigCertificate(built.rigSpec);
        const out = { ...built, presets: listRigPresets(), certificate };
        if (args.savePath) {
          out.savedFile = writeWorkspaceFile(workspaceRoot, args.savePath, built.luauBuilder);
        }
        return out;
      },
    },
    {
      name: 'rig_verify',
      description: 'Formally verify a Roblox rig blueprint across 7 obligations (acyclic tree, single-root reachability, SO(3) rotation orthogonality, C0/C1 seam closure, R15/R6 schema, ragdoll limits, IK ancestor chains) with SHA-256 certificate digest.',
      inputSchema: {
        type: 'object',
        properties: {
          rigSpec: { type: 'object', description: 'Rig blueprint object from rig_build_blueprint or studio_rig_inspect.' },
          strictStandard: { type: 'boolean', description: 'Enforce R15/R6 required limb names (default: true).' },
          seamTolerance: { type: 'number', description: 'Max allowable seam error (default: 1e-3).' },
          orthoTolerance: { type: 'number', description: 'Max allowable SO(3) matrix error (default: 1e-5).' },
        },
        required: ['rigSpec'],
      },
      annotations: READ_ONLY,
      handler: async (args) => verifyRigCertificate(args.rigSpec, args),
    },
    {
      name: 'rig_solve_ik',
      description: 'Solve inverse kinematics analytically (2-bone law of cosines with pole vector) or iteratively (FABRIK / CCD) on any rig preset limb, custom chain, or raw 3D joint positions.',
      inputSchema: {
        type: 'object',
        properties: {
          preset: { type: 'string', description: 'Rig preset when rigSpec is omitted (default: r15).' },
          rigSpec: { type: 'object', description: 'Optional rigSpec object.' },
          limb: { type: 'string', description: 'Named limb (e.g. left_arm, right_arm, left_leg, right_leg, left_wing, head).' },
          chain: { type: 'array', items: { type: 'string' }, description: 'Optional explicit ordered part/bone name chain.' },
          positions: { type: 'array', description: 'Optional raw array of [x, y, z] joint positions.' },
          target: { type: 'array', items: { type: 'number' }, description: 'Target world position [x, y, z].' },
          pole: { type: 'array', items: { type: 'number' }, description: 'Optional pole vector position [x, y, z] guiding elbow/knee bend.' },
          solver: { type: 'string', enum: ['auto', 'analytical', 'fabrik', 'ccd', 'dls'], description: 'IK solver selection (default: auto).' },
          damping: { type: 'number', description: 'Optional damping factor for DLS solver (default: 0.08).' },
          maxIterations: { type: 'number', description: 'Max iterations for FABRIK/CCD.' },
          tolerance: { type: 'number', description: 'Convergence tolerance (default: 1e-4).' },
          maxJointAngleRad: { type: 'number', description: 'Optional per-joint cone limit in radians for FABRIK.' },
        },
        required: ['target'],
      },
      annotations: READ_ONLY,
      handler: async (args) => solveRigIK(args),
    },
    {
      name: 'anim_generate',
      description: 'Generate procedural Roblox animations (13 presets: idle, walk, run, jump, fall, land, attack_slash, combo_3hit, dash, sit, wave, swim, climb, or customKeyframes) in both KeyframeSequence and CurveAnimation formats with markers and --!strict Luau builder.',
      inputSchema: {
        type: 'object',
        properties: {
          preset: { type: 'string', description: 'Animation preset name (default: walk).' },
          name: { type: 'string', description: 'Animation clip name.' },
          rigType: { type: 'string', enum: ['R15', 'R6', 'SkinnedBone'], description: 'Target rig type (default: R15).' },
          duration: { type: 'number', description: 'Optional duration override in seconds.' },
          fps: { type: 'number', description: 'Optional sampling fps (2-60).' },
          loop: { type: 'boolean', description: 'Override looping flag.' },
          priority: { type: 'string', enum: ['Core', 'Idle', 'Movement', 'Action', 'Action2', 'Action3', 'Action4'], description: 'AnimationPriority.' },
          intensity: { type: 'number', description: 'Motion amplitude multiplier (0.05-3.0, default: 1.0).' },
          customKeyframes: { type: 'array', items: { type: 'object' }, description: 'Optional custom keyframe array.' },
          format: { type: 'string', enum: ['keyframe', 'curve', 'both'], description: 'Output format (default: both).' },
          includeLuau: { type: 'boolean', description: 'Include --!strict Luau builder script (default: true).' },
          optimizeTolerance: { type: 'number', description: 'Optional RDP curve compression tolerance (default: 0, disabled).' },
          savePath: { type: 'string', description: 'Optional workspace-relative path to save the generated Luau builder.' },
        },
      },
      annotations: LOCAL_WRITE,
      handler: async (args) => {
        const gen = generateAnimation(args);
        if (!gen.ok) return gen;
        const certificate = verifyAnimationCertificate(gen);
        const out = { ...gen, presets: listAnimationPresets(), certificate };
        if (args.savePath && gen.luauBuilder) {
          out.savedFile = writeWorkspaceFile(workspaceRoot, args.savePath, gen.luauBuilder);
        }
        return out;
      },
    },
    {
      name: 'anim_verify',
      description: 'Formally verify a Roblox animation clip across 6 obligations (finite increasing timeline, unit quaternions, rig joint coverage, loop continuity, peak angular velocity, marker integrity) with SHA-256 certificate digest.',
      inputSchema: {
        type: 'object',
        properties: {
          animation: { type: 'object', description: 'Animation output object or keyframeSequence.' },
          rigSpec: { type: 'object', description: 'Optional target rigSpec for joint coverage verification.' },
          maxAngularVelRadPerSec: { type: 'number', description: 'Peak angular velocity limit in rad/s (default: 35).' },
          loopPosTolerance: { type: 'number', description: 'Loop seam position tolerance (default: 1e-3).' },
          loopRotTolerance: { type: 'number', description: 'Loop seam rotation tolerance in radians (default: 1e-2).' },
        },
        required: ['animation'],
      },
      annotations: READ_ONLY,
      handler: async (args) => verifyAnimationCertificate(args.animation, args),
    },
    {
      name: 'anim_retarget',
      description: 'Retarget a Roblox animation clip across rigs (R15 -> R6, R6 -> R15, R15 <-> SkinnedBone, or custom jointMap) using quaternion composition/SLERP splitting, rest-pose conjugation, and hip-height translation scaling.',
      inputSchema: {
        type: 'object',
        properties: {
          animation: { type: 'object', description: 'Source animation object or keyframeSequence.' },
          sourceRigType: { type: 'string', description: 'Source rig type (defaults to animation.rigType).' },
          targetRigType: { type: 'string', description: 'Target rig type (e.g. R6, R15, SkinnedBone).' },
          sourceRig: { type: 'object', description: 'Optional source rigSpec for rest-pose conjugation and hip scaling.' },
          targetRig: { type: 'object', description: 'Optional target rigSpec for rest-pose conjugation and hip scaling.' },
          jointMap: { type: 'object', description: 'Optional custom source->target joint name map.' },
          hipScale: { type: 'number', description: 'Optional explicit root translation scale factor.' },
        },
        required: ['animation', 'targetRigType'],
      },
      annotations: READ_ONLY,
      handler: async (args) => {
        const res = retargetAnimation(args);
        if (!res.ok) return res;
        return {
          ...res,
          certificate: verifyAnimationCertificate(res, { rigSpec: args.targetRig || null }),
        };
      },
    },
    {
      name: 'certify_artifact',
      description: 'Run the formal certificate comparator on a Luau script, rig blueprint, animation clip, task DAG, or full project bundle, returning obligations, counterexamples, transitive axioms ledger, and SHA-256 digest.',
      inputSchema: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['luau', 'rig', 'animation', 'dag', 'bundle', 'asset', 'release'], description: 'Artifact kind to certify.' },
          source: { type: 'string', description: 'Luau source code when kind="luau".' },
          scriptType: { type: 'string', enum: ['auto', 'Script', 'LocalScript', 'ModuleScript'], description: 'Script type when kind="luau".' },
          rigSpec: { type: 'object', description: 'Rig blueprint when kind="rig".' },
          assetSpec: { type: 'object', description: 'Asset blueprint when kind="asset".' },
          animation: { type: 'object', description: 'Animation clip when kind="animation".' },
          subtasks: { type: 'array', description: 'DAG subtasks when kind="dag".' },
          dependencies: { type: 'array', description: 'DAG dependencies when kind="dag".' },
          bundle: { type: 'object', description: '{ scripts, rigs, animations, dag } when kind="bundle".' },
          challenge: { type: 'object', description: 'Optional challenge spec to cross-check via compareChallengeSolution.' },
          luauSource: { type: 'string', description: 'Optional generated Luau builder source for comparator fidelity check.' },
          dualKernel: { type: 'boolean', description: 'Run independent zero-shared-import secondary checker (default: true).' },
          expectedDigestSha256: { type: 'string', description: 'Optional prior certificate digestSha256 for replay tamper verification.' },
          autoRepair: { type: 'boolean', description: 'When REFUTED, attempt bounded certificate-guided mathematical auto-repair and re-verify (default: false).' },
          strictNoPlaceholders: { type: 'boolean', description: 'Reject TODO/FIXME/sorry/stub markers (default: false).' },
        },
        required: ['kind'],
      },
      annotations: READ_ONLY,
      handler: async (args) => {
        const dualKernel = args.dualKernel !== false;
        let cert;
        let replayTarget = null;
        let compKind = args.kind;
        let compSolution = null;

        switch (args.kind) {
          case 'luau':
            cert = verifyLuauCertificate(args.source || '', {
              scriptType: args.scriptType || 'auto',
              strictNoPlaceholders: Boolean(args.strictNoPlaceholders),
              dualKernel,
            });
            replayTarget = { source: args.source || '', scriptType: args.scriptType || 'auto' };
            compSolution = args.source || '';
            break;
          case 'rig':
            cert = verifyRigCertificate(args.rigSpec, { strictStandard: true, dualKernel });
            replayTarget = args.rigSpec;
            compSolution = args.rigSpec;
            break;
          case 'animation':
            cert = verifyAnimationCertificate(args.animation, { rigSpec: args.rigSpec || null, dualKernel });
            replayTarget = args.animation;
            compSolution = args.animation;
            break;
          case 'dag':
            cert = verifyDagCertificate(args.subtasks, args.dependencies, { dualKernel });
            replayTarget = { subtasks: args.subtasks, dependencies: args.dependencies };
            compSolution = replayTarget;
            break;
          case 'bundle':
            cert = verifyBundleCertificate({
              ...(args.bundle || {}),
              strictNoPlaceholders: Boolean(args.strictNoPlaceholders),
              dualKernel,
            });
            replayTarget = args.bundle || {};
            break;
          case 'asset':
            cert = verifyAssetCertificate(args.assetSpec, { luauSource: args.luauSource || null, dualKernel });
            replayTarget = { assetSpec: args.assetSpec, luauSource: args.luauSource || null };
            compKind = 'asset';
            compSolution = args.assetSpec;
            break;
          case 'release': {
            const releaseInput = {
              workspaceRoot,
              ...(args.bundle && typeof args.bundle === 'object' ? args.bundle : {}),
              strictNoPlaceholders: Boolean(args.strictNoPlaceholders),
              dualKernel,
            };
            cert = verifyReleaseCertificate(releaseInput);
            replayTarget = releaseInput;
            compKind = 'bundle';
            break;
          }
          default:
            return { ok: false, error: `Unsupported kind: ${args.kind}` };
        }

        const out = { ...cert };
        if (args.challenge && typeof args.challenge === 'object' && compKind !== 'bundle') {
          const comparator = compareChallengeSolution({
            kind: compKind,
            challenge: args.challenge,
            solution: compSolution,
            luauSource: args.luauSource || null,
          });
          out.comparator = comparator;
          if (!comparator.ok) out.ok = false;
        }
        if (typeof args.expectedDigestSha256 === 'string' && args.expectedDigestSha256.trim()) {
          const replay = verifyCertificateReplay(
            { kind: cert.kind, status: cert.status, verificationConfig: cert.verificationConfig, digestSha256: args.expectedDigestSha256.trim() },
            replayTarget,
            { strictNoPlaceholders: Boolean(args.strictNoPlaceholders), dualKernel, rigSpec: args.rigSpec || null }
          );
          out.replay = replay;
          if (!replay.ok) out.ok = false;
        }
        if (args.autoRepair && !out.ok && ['luau', 'rig', 'animation', 'asset'].includes(args.kind)) {
          const repairTarget = args.kind === 'luau' ? (args.source || '') : (args.kind === 'rig' ? args.rigSpec : (args.kind === 'animation' ? args.animation : args.assetSpec));
          const rep = repairArtifact({
            kind: args.kind,
            artifact: repairTarget,
            rigSpec: args.rigSpec || null,
            scriptType: args.scriptType || 'auto',
            strictNoPlaceholders: Boolean(args.strictNoPlaceholders),
            dualKernel,
          });
          out.repair = rep;
          out.afterCertificate = rep.afterCertificate;
          out.ok = rep.ok;
        }
        return out;
      },
    },
    {
      name: 'studio_rig_inspect',
      description: 'Inspect a live Roblox Studio Model rig hierarchy (parts, Motor6D joints, Bones, Attachments, Constraints, IKControls, Humanoid, Animator).',
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Studio path to the rig Model.' },
        },
        required: ['path'],
      },
      annotations: READ_ONLY,
      handler: async (args) => {
        const res = await bridge.sendCommand('rig_inspect', { path: args.path });
        if (res.ok && res.data) {
          const normalized = normalizeRigSpec(res.data);
          return { ...res, data: normalized || res.data };
        }
        return res;
      },
    },
    {
      name: 'studio_rig_apply',
      description: 'Create a rig Model in live Roblox Studio from a rigSpec (Undo-safe). Runs pre-flight verifyRigCertificate before pushing unless skipVerify=true.',
      inputSchema: {
        type: 'object',
        properties: {
          rigSpec: { type: 'object', description: 'Rig blueprint from rig_build_blueprint.' },
          parentPath: { type: 'string', description: 'Parent path in Studio (default: "Workspace").' },
          name: { type: 'string', description: 'Optional override Model name.' },
          skipVerify: { type: 'boolean', description: 'Bypass pre-flight certificate check (default: false).' },
        },
        required: ['rigSpec'],
      },
      annotations: STUDIO_WRITE,
      handler: async (args) => {
        const certificate = verifyRigCertificate(args.rigSpec);
        if (!args.skipVerify && !certificate.ok) {
          return {
            ok: false,
            error: 'Pre-flight rig verification REFUTED; refusing to apply invalid rig to Studio.',
            certificate,
          };
        }
        const res = await bridge.sendCommand('rig_apply', {
          rigSpec: args.rigSpec,
          parentPath: args.parentPath || 'Workspace',
          name: args.name || null,
        }, 25000);
        return { ...res, certificate };
      },
    },
    {
      name: 'studio_animation_apply',
      description: 'Create a KeyframeSequence or CurveAnimation in live Roblox Studio (Undo-safe). Runs pre-flight verifyAnimationCertificate unless skipVerify=true.',
      inputSchema: {
        type: 'object',
        properties: {
          keyframeSequence: { type: 'object', description: 'KeyframeSequence blueprint.' },
          curveAnimation: { type: 'object', description: 'CurveAnimation blueprint.' },
          format: { type: 'string', enum: ['curve', 'keyframe'], description: 'Format to construct in Studio (default: curve).' },
          parentPath: { type: 'string', description: 'Destination path (default: "ReplicatedStorage/Animations").' },
          skipVerify: { type: 'boolean', description: 'Bypass pre-flight certificate check (default: false).' },
        },
      },
      annotations: STUDIO_WRITE,
      handler: async (args) => {
        const certTarget = args.keyframeSequence || args.curveAnimation;
        if (!certTarget) {
          return { ok: false, error: 'Provide keyframeSequence or curveAnimation.' };
        }
        const certificate = verifyAnimationCertificate({
          keyframeSequence: args.keyframeSequence || null,
          curveAnimation: args.curveAnimation || null,
        });
        if (!args.skipVerify && !certificate.ok) {
          return {
            ok: false,
            error: 'Pre-flight animation verification REFUTED; refusing to apply invalid animation to Studio.',
            certificate,
          };
        }
        const res = await bridge.sendCommand('animation_apply', {
          format: args.format || 'curve',
          parentPath: args.parentPath || 'ReplicatedStorage/Animations',
          keyframeSequence: args.keyframeSequence || null,
          curveAnimation: args.curveAnimation || null,
        }, 25000);
        return { ...res, certificate };
      },
    },
    {
      name: 'studio_animation_preview',
      description: 'Register and preview a KeyframeSequence locally on a Studio rig Animator via KeyframeSequenceProvider:RegisterKeyframeSequence, or stop active preview.',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['play', 'stop'], description: 'Preview action (default: play).' },
          rigPath: { type: 'string', description: 'Studio path to target rig Model.' },
          animationPath: { type: 'string', description: 'Studio path to KeyframeSequence or Animation (required for play).' },
          loop: { type: 'boolean', description: 'Loop track (default: true).' },
          speed: { type: 'number', description: 'Playback speed multiplier (default: 1).' },
          weight: { type: 'number', description: 'Track weight (default: 1).' },
          fadeTime: { type: 'number', description: 'Fade-in time in seconds (default: 0.1).' },
        },
        required: ['rigPath'],
      },
      annotations: STUDIO_WRITE,
      handler: async (args) => bridge.sendCommand('animation_preview', args),
    },
    {
      name: 'studio_environment',
      description: 'Configure Roblox Lighting properties, post-processing effects (Atmosphere, Sky, BloomEffect, ColorCorrectionEffect, DepthOfFieldEffect, SunRaysEffect), and Terrain voxel fills in one Undo step.',
      inputSchema: {
        type: 'object',
        properties: {
          lighting: { type: 'object', description: 'Lighting property map (e.g. ClockTime, Brightness, Ambient).' },
          effects: { type: 'array', items: { type: 'object' }, description: 'List of { className, name, properties } Lighting children.' },
          terrainOps: { type: 'array', items: { type: 'object' }, description: 'List of terrain ops: fill_block, fill_ball, fill_cylinder, fill_wedge, clear.' },
        },
      },
      annotations: STUDIO_WRITE,
      handler: async (args) => bridge.sendCommand('environment_apply', args, 25000),
    },
    {
      name: 'studio_physics_constraints',
      description: 'Register CollisionGroups via workspace APIs, configure collision pairs, and create physics constraints (BallSocketConstraint, HingeConstraint, SpringConstraint, AlignPosition, LinearVelocity, IKControl, etc.) in one Undo step.',
      inputSchema: {
        type: 'object',
        properties: {
          collisionGroups: { type: 'array', items: { type: 'object' }, description: 'List of { name } collision groups.' },
          collisionPairs: { type: 'array', items: { type: 'object' }, description: 'List of { groupA, groupB, collidable }.' },
          constraints: { type: 'array', items: { type: 'object' }, description: 'List of { className, parentPath, name, properties }.' },
        },
      },
      annotations: STUDIO_WRITE,
      handler: async (args) => bridge.sendCommand('physics_constraints', args, 25000),
    },
    {
      name: 'studio_vfx_audio',
      description: 'Create VFX and spatial audio instances (ParticleEmitter, Beam, Trail, Highlight, PointLight/SpotLight/SurfaceLight, Sound, SoundGroup) with sequence/range decoding in one Undo step.',
      inputSchema: {
        type: 'object',
        properties: {
          items: {
            type: 'array',
            items: { type: 'object' },
            description: 'List of { className, parentPath, name, properties }.',
          },
        },
        required: ['items'],
      },
      annotations: STUDIO_WRITE,
      handler: async (args) => bridge.sendCommand('vfx_audio', args, 25000),
    },
    {
      name: 'studio_ui_build',
      description: 'Recursively build declarative Roblox UI trees (ScreenGui/BillboardGui/SurfaceGui, Frames, Labels, Buttons, UICorner, UIStroke, UIGradient, UIListLayout, UIGridLayout, UIPadding) in one atomic Undo step.',
      inputSchema: {
        type: 'object',
        properties: {
          parentPath: { type: 'string', description: 'Parent path in Studio (default: "StarterGui").' },
          root: { type: 'object', description: 'Root UI node { className, name, properties, children }.' },
        },
        required: ['root'],
      },
      annotations: STUDIO_WRITE,
      handler: async (args) => bridge.sendCommand('ui_build', args, 25000),
    },

    // --- v3.2 Procedural & Blender 3D Asset Studio Tools ---
    {
      name: 'asset_build_blueprint',
      description: 'Generate a certified ground-snapped multi-part Roblox 3D asset (16 presets across weapons, environment, props, gameplay in 5 styles) with --!strict Luau builder, OR compile a rust-blender-mcp 3D mesh production brief.',
      inputSchema: {
        type: 'object',
        properties: {
          engine: { type: 'string', enum: ['roblox', 'blender'], description: 'Asset engine: instant procedural Roblox parts or Blender mesh brief (default: roblox).' },
          preset: { type: 'string', enum: [...ASSET_PRESET_NAMES], description: 'Procedural Roblox preset when engine="roblox" (default: sword).' },
          name: { type: 'string', description: 'Optional asset Model/Tool name.' },
          style: { type: 'string', enum: [...ASSET_STYLES], description: 'Visual material palette style.' },
          scale: { type: 'number', description: 'Uniform positive scale factor (default: 1).' },
          origin: { type: 'array', items: { type: 'number' }, description: 'Ground-snapped world origin [x, y, z] (default: [0, 0, 0]).' },
          asTool: { type: 'boolean', description: 'Package asset as equippable Tool with Handle (default: false).' },
          description: { type: 'string', description: 'Mesh & PBR brief when engine="blender".' },
          format: { type: 'string', enum: ['glb', 'fbx'], description: 'Blender export format when engine="blender" (default: glb).' },
          savePath: { type: 'string', description: 'Optional workspace-relative path to save generated Luau builder.' },
        },
      },
      annotations: LOCAL_WRITE,
      handler: async (args) => {
        if (args.engine === 'blender') {
          return buildBlenderAssetPrompt({
            name: args.name || 'hero_asset',
            description: args.description || args.name || 'hero_asset',
            style: args.style || 'stylized',
            format: args.format || 'glb',
            workspaceRoot,
          });
        }
        const built = buildAssetBlueprint({
          preset: args.preset || 'sword',
          name: args.name || null,
          style: args.style || null,
          scale: args.scale !== undefined ? args.scale : 1,
          origin: args.origin || [0, 0, 0],
          asTool: typeof args.asTool === 'boolean' ? args.asTool : null,
        });
        if (!built.ok) return built;
        const certificate = verifyAssetCertificate(built.assetSpec, { luauSource: built.luauBuilder });
        const out = { ...built, certificate, presets: listAssetPresets() };
        if (args.savePath) {
          out.savedFile = writeWorkspaceFile(workspaceRoot, args.savePath, built.luauBuilder);
        }
        return out;
      },
    },
    {
      name: 'studio_asset_apply',
      description: 'Apply a certified Roblox 3D asset blueprint (Model or Tool with welds, hinges, VFX, lights, tags, and ProximityPrompts) directly into live Roblox Studio in one atomic Ctrl+Z Undo step.',
      inputSchema: {
        type: 'object',
        properties: {
          assetSpec: { type: 'object', description: 'Asset blueprint object from asset_build_blueprint.' },
          parentPath: { type: 'string', description: 'Destination Studio parent path (default: "Workspace").' },
          useCameraFocus: { type: 'boolean', description: 'Place asset in front of Studio camera when connected (default: true).' },
          skipVerify: { type: 'boolean', description: 'Bypass pre-flight certificate check (default: false).' },
        },
        required: ['assetSpec'],
      },
      annotations: STUDIO_WRITE,
      handler: async (args) => {
        const certificate = verifyAssetCertificate(args.assetSpec);
        if (!args.skipVerify && !certificate.ok) {
          return {
            ok: false,
            error: 'Pre-flight asset verification REFUTED; refusing to apply invalid asset to Studio.',
            certificate,
          };
        }
        const res = await bridge.sendCommand('asset_apply', {
          assetSpec: args.assetSpec,
          parentPath: args.parentPath || 'Workspace',
          useCameraFocus: args.useCameraFocus !== false,
        }, 25000);
        return { ...res, certificate };
      },
    },

    // --- v3.1 Studio Prompt Window & Multi-Agent CLI Dispatcher Tools ---
    {
      name: 'studio_list_agents',
      description: 'List installed Agent CLIs (claude, agy, cursor, codex, gemini, opencode, omk, pi, mcp-inbox) ready to execute Roblox Studio prompts, along with live bridge mode (listening or relay).',
      inputSchema: { type: 'object', properties: {} },
      annotations: READ_ONLY,
      handler: async () => {
        const status = await bridge.getLiveStatus();
        const agentInfo = status.bridgeState === 'relay'
          ? await bridge.relayPromptApi('GET', '/agents')
          : (promptManager ? promptManager.listAgents() : { ok: false, error: 'Prompt manager unavailable.' });
        return {
          ...agentInfo,
          bridge: status,
        };
      },
    },
    {
      name: 'studio_prompt_run',
      description: 'Compile a natural-language Roblox edit prompt with optional live Studio selection/console context and dispatch it to any installed Agent CLI (auto, claude, agy, cursor, codex, gemini, opencode, omk, pi) or mcp-inbox.',
      inputSchema: {
        type: 'object',
        properties: {
          prompt: { type: 'string', description: 'Natural-language Roblox edit request (Korean or English).' },
          agent: {
            type: 'string',
            enum: ['auto', 'claude', 'agy', 'cursor', 'codex', 'gemini', 'opencode', 'omk', 'pi', 'mcp-inbox'],
            description: 'Target Agent CLI or mcp-inbox (default: auto).',
          },
          model: { type: 'string', description: 'Optional model override passed to the CLI.' },
          includeContext: { type: 'boolean', description: 'Attach live Studio selection and console errors when connected (default: true).' },
          dryRun: { type: 'boolean', description: 'Compile prompt and show exact CLI invocation without executing (default: false).' },
          wait: { type: 'boolean', description: 'Wait until the job completes before returning (default: false).' },
          waitTimeoutMs: { type: 'number', description: 'Max milliseconds to wait when wait=true (default: 180000).' },
          timeoutMs: { type: 'number', description: 'Max agent execution timeout in milliseconds (default: 180000).' },
        },
        required: ['prompt'],
      },
      annotations: STUDIO_WRITE,
      handler: async (args) => {
        const context = {};
        if (args.includeContext !== false) {
          const live = await bridge.getLiveStatus();
          if (live.studioConnected) {
            if (live.studioInfo) {
              context.placeName = live.studioInfo.placeName;
              context.placeId = live.studioInfo.placeId;
            }
            const [selRes, logRes] = await Promise.all([
              bridge.sendCommand('selection', { action: 'get', paths: [] }, 4000).catch(() => null),
              bridge.sendCommand('console_output', { level: 'error', limit: 10, clear: false }, 4000).catch(() => null),
            ]);
            if (selRes && selRes.ok && selRes.data && Array.isArray(selRes.data.selection)) {
              context.selection = selRes.data.selection;
            }
            if (logRes && logRes.ok && logRes.data && Array.isArray(logRes.data.logs)) {
              context.errors = logRes.data.logs;
            }
          }
        }

        const payload = {
          prompt: args.prompt,
          agent: args.agent || 'auto',
          model: args.model || null,
          context,
          dryRun: Boolean(args.dryRun),
          timeoutMs: args.timeoutMs,
        };

        const status = bridge.getStatus();
        let res;
        if (status.bridgeState === 'relay') {
          res = await bridge.relayPromptApi('POST', '/prompt', payload);
          if (res && res.promotedToPrimary && bridge.getStatus().bridgeState === 'listening' && promptManager) {
            res = promptManager.submitPrompt(payload);
            if (args.wait && res && res.ok && res.job && !args.dryRun && res.job.mode === 'cli') {
              const finalJob = await promptManager.waitForJob(res.job.id, Math.min(600000, Number(args.waitTimeoutMs) || 180000));
              return { ok: finalJob ? finalJob.status === 'completed' : false, job: finalJob, promotedToPrimary: true };
            }
            return { ...res, promotedToPrimary: true };
          }
          if (args.wait && res && res.ok && res.job && !args.dryRun) {
            const deadline = Date.now() + Math.min(600000, Number(args.waitTimeoutMs) || 180000);
            while (Date.now() < deadline) {
              const polled = await bridge.relayPromptApi('GET', `/prompt/status?id=${encodeURIComponent(res.job.id)}`);
              if (!polled || !polled.ok || !polled.job) break;
              res = polled;
              if (['completed', 'failed', 'cancelled'].includes(polled.job.status)) break;
              await new Promise((r) => setTimeout(r, 250));
            }
          }
          return res;
        }

        if (!promptManager) {
          return { ok: false, error: 'Prompt manager unavailable.' };
        }
        res = promptManager.submitPrompt(payload);
        if (args.wait && res && res.ok && res.job && !args.dryRun && res.job.mode === 'cli') {
          const finalJob = await promptManager.waitForJob(res.job.id, Math.min(600000, Number(args.waitTimeoutMs) || 180000));
          return { ok: finalJob ? finalJob.status === 'completed' : false, job: finalJob };
        }
        return res;
      },
    },
    {
      name: 'studio_prompt_inbox',
      description: 'Read prompts submitted from Roblox Studio\'s built-in AI Prompt DockWidget (queued inbox jobs or recent history across all agents).',
      inputSchema: {
        type: 'object',
        properties: {
          includeAll: { type: 'boolean', description: 'Include CLI jobs as well as mcp-inbox jobs (default: false).' },
          status: { type: 'string', enum: ['queued', 'running', 'completed', 'failed', 'cancelled'], description: 'Optional status filter.' },
          limit: { type: 'number', description: 'Max jobs to return (default: 20).' },
        },
      },
      annotations: READ_ONLY,
      handler: async (args) => {
        const limit = Math.max(1, Math.min(100, Number(args.limit) || 20));
        const includeAll = Boolean(args.includeAll);
        if (bridge.getStatus().bridgeState === 'relay') {
          const qs = new URLSearchParams();
          qs.set('limit', String(limit));
          if (includeAll) qs.set('all', '1');
          if (args.status) qs.set('status', args.status);
          const relayRes = await bridge.relayPromptApi('GET', `/prompt/inbox?${qs.toString()}`);
          if (!(relayRes && relayRes.promotedToPrimary && bridge.getStatus().bridgeState === 'listening' && promptManager)) {
            return relayRes;
          }
        }
        if (!promptManager) return { ok: false, error: 'Prompt manager unavailable.' };
        const jobs = promptManager.listJobs({
          limit,
          mode: includeAll ? null : 'inbox',
          status: args.status || null,
        });
        return { ok: true, count: jobs.length, jobs };
      },
    },
    {
      name: 'studio_prompt_reply',
      description: 'Send a status update or final completion reply (with modified Studio paths) back to a Studio Prompt job so it appears directly inside Roblox Studio\'s AI Prompt DockWidget.',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Prompt job ID from studio_prompt_inbox or studio_prompt_run.' },
          status: { type: 'string', enum: ['queued', 'running', 'completed', 'failed', 'cancelled'], description: 'Updated job status (default: completed).' },
          reply: { type: 'string', description: 'Summary message shown inside Studio Prompt Window.' },
          modifiedPaths: { type: 'array', items: { type: 'string' }, description: 'Optional list of modified Studio Instance paths.' },
        },
        required: ['id', 'reply'],
      },
      annotations: STUDIO_WRITE,
      handler: async (args) => {
        const payload = {
          id: args.id,
          status: args.status || 'completed',
          reply: args.reply,
          modifiedPaths: Array.isArray(args.modifiedPaths) ? args.modifiedPaths : [],
        };
        if (bridge.getStatus().bridgeState === 'relay') {
          const relayRes = await bridge.relayPromptApi('POST', '/prompt/reply', payload);
          if (!(relayRes && relayRes.promotedToPrimary && bridge.getStatus().bridgeState === 'listening' && promptManager)) {
            return relayRes;
          }
        }
        if (!promptManager) return { ok: false, error: 'Prompt manager unavailable.' };
        return promptManager.replyJob(args.id, payload);
      },
    },
    // --- One-Stop Production Release Gate & Official 2026 Open Cloud v1/v2 Tools ---
    {
      name: 'release_audit_project',
      description: 'Run the 10-obligation dual-kernel production release audit across workspace or supplied scripts (single ProcessReceipt, RemoteEvent call graph, DataStore BindToClose + load guard, Paid Random Items 100% odds + PolicyService gate, AnalyticsService contiguous funnel, StreamingEnabled & memory budget, metadata, and SHA-256 certificate).',
      inputSchema: {
        type: 'object',
        properties: {
          scripts: { type: 'array', description: 'Optional explicit list of { name, path, scriptType, source } instead of scanning workspaceRoot.' },
          lootTables: { type: 'array', description: 'Optional Paid Random Items odds tables [{ name, entries: [{ item, percent }] }].' },
          metadata: { type: 'object', description: 'Optional Creator Hub store metadata { name, description, genre, maturityQuestionnaireCompleted }.' },
          worldStats: { type: 'object', description: 'Optional { partCount, triangleCount, textureCount, extentStuds }.' },
          streamingEnabled: { type: 'boolean', description: 'Whether Workspace.StreamingEnabled is enabled.' },
          targetPlatform: { type: 'string', enum: ['mobile', 'desktop'], description: 'Memory budget target (default: mobile <= 600 MB).' },
          strictNoPlaceholders: { type: 'boolean', description: 'Fail on TODO/FIXME/stub markers (default: false).' },
          requirePublishReady: { type: 'boolean', description: 'Require genre & maturityQuestionnaireCompleted=true (default: false).' },
          allowEmptyScripts: { type: 'boolean', description: 'Allow auditing 0 scripts (default: false).' },
          dualKernel: { type: 'boolean', description: 'Cross-check with independent zero-shared-import release checker (default: true).' },
        },
      },
      annotations: READ_ONLY,
      handler: async (args) => verifyReleaseCertificate({
        ...args,
        workspaceRoot: args.scripts ? null : workspaceRoot,
      }),
    },
    {
      name: 'release_prepare_package',
      description: 'Prepare a production-release package with safe DataStore, ProcessReceipt monetization, PolicyService compliance, AnalyticsService funnel, modern TextChatService, MemoryStore leaderboard, release-manifest.json, and default.project.json, then run release audit.',
      inputSchema: {
        type: 'object',
        properties: {
          projectName: { type: 'string', description: 'Roblox project name (default: MyRobloxGame).' },
          features: { type: 'array', items: { type: 'string', enum: [...RELEASE_FEATURE_TEMPLATES] }, description: 'Subset of production templates to include.' },
          metadata: { type: 'object', description: 'Creator Hub metadata { name, description, genre, maturityQuestionnaireCompleted }.' },
          lootTables: { type: 'array', description: 'Optional Paid Random Items tables to store in release-manifest.json.' },
          streamingEnabled: { type: 'boolean', description: 'Set Workspace.StreamingEnabled in Rojo project & manifest (default: true).' },
          writeFiles: { type: 'boolean', description: 'Write generated files into workspace (default: false preview).' },
        },
      },
      annotations: LOCAL_WRITE,
      handler: async (args) => prepareReleasePackage({ ...args, workspaceRoot }),
    },
    {
      name: 'opencloud_publish_place',
      description: 'Validate a local .rbxl/.rbxlx file and prepare or execute official Roblox Open Cloud Place Publishing API (universes/v1/.../versions?versionType=Saved|Published). Defaults to execute=false dry-run; reads ROBLOX_OPEN_CLOUD_API_KEY strictly from env; blocks Published uploads when release audit is REFUTED.',
      inputSchema: {
        type: 'object',
        properties: {
          universeId: { type: 'string', description: 'Numeric Roblox Universe ID.' },
          placeId: { type: 'string', description: 'Numeric Roblox Place ID.' },
          filePath: { type: 'string', description: 'Workspace-relative .rbxl or .rbxlx path.' },
          versionType: { type: 'string', enum: ['Saved', 'Published'], description: 'Saved (draft) or Published (live). Default: Saved.' },
          execute: { type: 'boolean', description: 'Actually call apis.roblox.com using ROBLOX_OPEN_CLOUD_API_KEY (default: false dry-run).' },
          allowUncertified: { type: 'boolean', description: 'Explicit override to publish even when release audit is REFUTED (default: false).' },
        },
        required: ['universeId', 'placeId', 'filePath'],
      },
      annotations: { ...LOCAL_WRITE, openWorldHint: true },
      handler: async (args) => openCloudPublishPlace({ ...args, workspaceRoot }),
    },
    {
      name: 'opencloud_luau_execute',
      description: 'Pre-validate a Luau script locally and prepare or execute it headlessly on Roblox Cloud via official Open Cloud v2 Luau Execution API (<= 300s). Defaults to execute=false dry-run; reads ROBLOX_OPEN_CLOUD_API_KEY strictly from env.',
      inputSchema: {
        type: 'object',
        properties: {
          universeId: { type: 'string', description: 'Numeric Roblox Universe ID.' },
          placeId: { type: 'string', description: 'Numeric Roblox Place ID.' },
          versionId: { type: 'string', description: 'Optional specific Place Version ID.' },
          script: { type: 'string', description: 'Luau script to run headlessly inside Roblox engine.' },
          timeoutSeconds: { type: 'number', description: '1..300 seconds (default: 60).' },
          execute: { type: 'boolean', description: 'Actually submit task & poll logs (default: false dry-run).' },
        },
        required: ['universeId', 'placeId', 'script'],
      },
      annotations: { ...LOCAL_WRITE, openWorldHint: true },
      handler: async (args) => openCloudLuauExecute(args),
    },
    {
      name: 'opencloud_liveops',
      description: 'Official Roblox Open Cloud v2 LiveOps client (universe_get, universe_update, restart_servers, messaging_publish, developer_products_list, datastore_entry_get). Validates MessagingService limits (topic <= 80 chars, msg <= 1024 bytes). Defaults to execute=false dry-run; reads ROBLOX_OPEN_CLOUD_API_KEY strictly from env.',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['universe_get', 'universe_update', 'restart_servers', 'messaging_publish', 'developer_products_list', 'datastore_entry_get'] },
          universeId: { type: 'string', description: 'Numeric Roblox Universe ID.' },
          topic: { type: 'string', description: 'Topic (1..80 chars) for messaging_publish.' },
          message: { type: 'string', description: 'Message payload (<= 1024 UTF-8 bytes) for messaging_publish.' },
          patch: { type: 'object', description: 'Universe update payload for universe_update.' },
          dataStoreName: { type: 'string', description: 'DataStore name for datastore_entry_get.' },
          entryKey: { type: 'string', description: 'Entry key for datastore_entry_get.' },
          execute: { type: 'boolean', description: 'Actually call apis.roblox.com using ROBLOX_OPEN_CLOUD_API_KEY (default: false dry-run).' },
        },
        required: ['action', 'universeId'],
      },
      annotations: { ...LOCAL_WRITE, openWorldHint: true },
      handler: async (args) => openCloudLiveOps(args),
    },
  ];

  for (const tool of tools) {
    if (readonly && !(tool.annotations && tool.annotations.readOnlyHint)) {
      continue;
    }
    server.registerTool(tool);
  }
}

module.exports = {
  registerAllTools,
};
