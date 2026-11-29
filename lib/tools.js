'use strict';

const { analyzeLuau } = require('./luau-analyzer');
const { listTemplates, generateLuauScript, lookupApiReference } = require('./luau-templates');
const { planRobloxAdaptOrchDag } = require('./adaptorch-planner');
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

function registerAllTools(server, { bridge, workspaceRoot, readonly = false }) {
  const tools = [
    // --- Free Instant Offline Luau Scripting, Planning & Reference Tools ---
    {
      name: 'luau_list_templates',
      description: 'List all free built-in modern --!strict Roblox Luau script templates (leaderstats, datastore, remote_event, shop, obby_checkpoint, tool, npc_patrol, ui_hud, module_service, inventory).',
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
          workflow: { type: 'string', enum: ['auto', 'full_game', 'feature', 'debug', 'world_build'], description: 'Optional DAG pattern override (default: auto).' },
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
      handler: async (args) => patchWorkspaceFile(workspaceRoot, args.path, args),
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
        bridge: bridge.getStatus(),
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
      description: 'Get currently selected Instances in Roblox Studio, or set Selection to specific paths.',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['get', 'set'], description: '"get" reads current Studio selection; "set" selects given paths (default: get).' },
          paths: { type: 'array', items: { type: 'string' }, description: 'Instance paths to select when action="set".' },
        },
      },
      annotations: READ_ONLY,
      handler: async (args) => bridge.sendCommand('selection', {
        action: args.action || 'get',
        paths: Array.isArray(args.paths) ? args.paths : [],
      }),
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
