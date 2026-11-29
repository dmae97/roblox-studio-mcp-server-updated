'use strict';

const fs = require('fs');
const path = require('path');

const PLUGIN_PATH = path.join(__dirname, '..', 'plugin', 'RobloxStudioMCP.lua');

const QUICK_START_GUIDE = `# Roblox Studio MCP Quick Start (100% Free)

## 1. Zero-Cost, Zero-API-Key Guarantee
All features — Luau script generation, static validation, local workspace editing, Rojo scaffolding, and live Roblox Studio control — are 100% free and run locally with zero external dependencies or API keys.

## 2. Instant Mode (No Plugin Required)
Start writing, checking, and organizing Roblox Luau scripts immediately:
- \`luau_generate_script\` — Generate modern \`--!strict\` Luau scripts (DataStore, RemoteEvent, Shop, Obby, Tool, NPC, HUD, Inventory, ModuleScript).
- \`luau_validate_script\` — Check syntax, deprecated APIs, client/server security boundaries, and performance bugs.
- \`luau_scaffold_project\` — Create a Rojo-compatible Roblox project in one call.
- \`luau_file_read\` / \`luau_file_write\` / \`luau_file_patch\` / \`luau_file_search\` — Edit local \`.luau\` files safely.

## 3. Live Roblox Studio Mode (30-Second Setup)
1. Run \`npm run setup\` (auto-installs \`plugin/RobloxStudioMCP.lua\` into your Roblox Studio Plugins folder and prints client MCP configs).
2. Open Roblox Studio -> Game Settings -> Security -> enable **Allow HTTP Requests** (or allow localhost when prompted).
3. Click **MCP Connect** in the Plugins toolbar.
4. Use \`studio_get_tree\`, \`studio_write_script\`, \`studio_create_instance\`, \`studio_set_properties\`, \`studio_run_luau\`, and \`studio_sync_to_files\` directly with Ctrl+Z Undo support!
`;

const LUAU_BEST_PRACTICES = `# Modern Roblox Luau Best Practices

1. Start scripts with \`--!strict\` for static type safety.
2. Always use \`task.wait()\`, \`task.spawn()\`, \`task.delay()\`, \`task.defer()\` instead of deprecated \`wait()\`, \`spawn()\`, \`delay()\`.
3. Enforce Client-Server Security:
   - Never trust client-sent prices, damage, or rewards.
   - Validate every \`RemoteEvent.OnServerEvent\` argument with \`typeof()\` and per-player cooldowns.
   - Keep \`ServerStorage\`, \`ServerScriptService\`, and \`DataStoreService\` strictly in Server Scripts.
4. Wrap every \`DataStoreService\` call in \`pcall()\` with retries and flush saves in \`game:BindToClose()\`.
5. Avoid \`Instance.new("Part", parent)\` — configure properties first, then assign \`part.Parent = parent\` last.
6. Use \`CollectionService\` tags to drive repeated objects (coins, kill bricks, doors) from a single script.
7. Use \`LinearVelocity\` / \`AlignPosition\` / \`VectorForce\` instead of deprecated \`BodyVelocity\` / \`BodyPosition\`.
`;

function registerResourcesAndPrompts(server, { bridge, workspaceRoot }) {
  server.registerResource({
    uri: 'roblox://status',
    name: 'Roblox Studio MCP Status',
    description: 'Live bridge status, connected Roblox Studio place info, and workspace directory.',
    mimeType: 'application/json',
    read: async () => JSON.stringify({
      free: true,
      workspaceRoot,
      bridge: bridge.getStatus(),
    }, null, 2),
  });

  server.registerResource({
    uri: 'roblox://plugin/source',
    name: 'RobloxStudioMCP.lua Plugin Source',
    description: 'Single-file Roblox Studio plugin source code for free localhost live bridge.',
    mimeType: 'text/plain',
    read: async () => fs.readFileSync(PLUGIN_PATH, 'utf8'),
  });

  server.registerResource({
    uri: 'roblox://guides/quick-start',
    name: 'Quick Start Guide',
    description: '30-second setup guide for offline Luau tools and live Roblox Studio bridge.',
    mimeType: 'text/markdown',
    read: async () => QUICK_START_GUIDE,
  });

  server.registerResource({
    uri: 'roblox://guides/luau-best-practices',
    name: 'Modern Luau Best Practices',
    description: 'Security, performance, and modern Luau idioms for Roblox Studio.',
    mimeType: 'text/markdown',
    read: async () => LUAU_BEST_PRACTICES,
  });

  server.registerResource({
    uri: 'roblox://setup/harnesses',
    name: 'Supported Agent Harness Setup Matrix',
    description: 'Auto-detected and supported coding agent harnesses (19 harnesses across JSON/TOML/YAML/CLI) with config paths and snippets.',
    mimeType: 'application/json',
    read: async () => {
      const { listHarnesses, renderHarnessSnippet } = require('./harnesses');
      const entryFile = path.join(__dirname, '..', 'index.js');
      const port = bridge.getStatus().port || 38890;
      const items = listHarnesses({ workspaceDir: workspaceRoot }).map((h) => ({
        ...h,
        config: renderHarnessSnippet(h.id, { entryFile, workspaceDir: workspaceRoot, port }),
      }));
      return JSON.stringify({ count: items.length, harnesses: items }, null, 2);
    },
  });

  server.registerResource({
    uri: 'roblox://guides/adaptorch-workflow',
    name: 'AdaptOrch + Roblox Studio MCP Orchestration Guide',
    description: 'How to combine AdaptOrch MCP topology routing with Roblox Studio MCP tools for reliable multi-script game builds.',
    mimeType: 'text/markdown',
    read: async () => [
      '# AdaptOrch + Roblox Studio MCP Workflow',
      '',
      '1. Call `adaptorch_plan_roblox_dag` with your Roblox game goal (e.g. shop + DataStore + HUD).',
      '2. Pass its `adaptorchRouteTopologyArgs` into `adaptorch__adaptorch_route_topology` (free, local, read-only) to select `parallel`, `sequential`, `hierarchical`, or `hybrid` execution order.',
      '3. Execute each stage with Roblox Studio MCP tools (`luau_generate_script`, `studio_write_script`, `studio_bulk_create`, `studio_tags`, `studio_attributes`).',
      '4. Validate every script with `luau_validate_script` and check `studio_playtest` + `studio_console_output`.',
      '5. Optional: install both MCP servers together into your harness in one command via `npm run setup:adaptorch`.',
      '',
      'Note: AdaptOrch routing is advisory and never replaces static Luau validation or live Studio console verification. Check `adaptorch__adaptorch_usage` before calling `adaptorch__adaptorch_run`.',
    ].join('\n'),
  });
  server.registerPrompt({
    name: 'create-roblox-script',
    description: 'Design, write, validate, and install a modern --!strict Roblox Luau script.',
    arguments: [
      { name: 'feature', description: 'What the script should do (Korean or English)', required: true },
      { name: 'scriptType', description: 'Script, LocalScript, or ModuleScript', required: false },
    ],
    get: async (args) => ({
      description: 'Generate and validate a production-ready Roblox Luau script',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Create a modern --!strict Roblox Luau ${args.scriptType || 'Script'} for: ${args.feature || 'gameplay system'}.\n1. Check roblox_api_reference or luau_list_templates first if helpful.\n2. Write clean, exploit-safe Luau using task.* and proper Client-Server separation.\n3. Validate the final code with luau_validate_script until there are 0 errors.\n4. Save it to Roblox Studio via studio_write_script if connected, or to the local workspace via luau_file_write.`,
          },
        },
      ],
    }),
  });

  server.registerPrompt({
    name: 'debug-roblox-script',
    description: 'Inspect and fix errors, client-server issues, or deprecated APIs in a Luau script.',
    arguments: [
      { name: 'target', description: 'Studio path (e.g. ServerScriptService/Main) or local file path', required: true },
      { name: 'symptom', description: 'Error message or unexpected behavior', required: false },
    ],
    get: async (args) => ({
      description: 'Diagnose and fix a Roblox Luau script',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Debug the Roblox script at "${args.target || ''}". Symptom: ${args.symptom || 'not specified'}.\n1. Read the script with studio_read_script (if Studio is connected) or luau_file_read.\n2. Run luau_validate_script with the matching scriptType.\n3. Explain the root cause concisely and apply the minimal fix with studio_patch_script or luau_file_patch.\n4. Re-validate with luau_validate_script.`,
          },
        },
      ],
    }),
  });

  server.registerPrompt({
    name: 'build-roblox-feature',
    description: 'End-to-end Roblox feature builder across Server, Client, and Shared ModuleScripts.',
    arguments: [
      { name: 'goal', description: 'Game system to build (e.g. pet gacha, obby, combat, shop)', required: true },
    ],
    get: async (args) => ({
      description: 'Build a complete multi-script Roblox feature',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Build a complete, exploit-safe Roblox feature for: ${args.goal || 'new game system'}.\n1. Check studio_status to see whether Roblox Studio is live-connected or working in local workspace mode.\n2. Design Shared types/constants (ReplicatedStorage), Server authoritative logic (ServerScriptService), and Client UI/input (StarterPlayerScripts).\n3. Validate every script with luau_validate_script before saving.\n4. Verify all created files or Studio instances exist and report exact paths.`,
          },
        },
      ],
    }),
  });

  server.registerPrompt({
    name: 'adaptorch-roblox-workflow',
    description: 'Plan a Roblox task DAG with adaptorch_plan_roblox_dag, route it via AdaptOrch MCP, execute Roblox Studio tools, and verify via Luau validation + console output.',
    arguments: [
      { name: 'goal', description: 'Roblox game system, bug fix, or world build goal', required: true },
      { name: 'workflow', description: 'auto, full_game, feature, debug, or world_build', required: false },
    ],
    get: async (args) => ({
      description: 'AdaptOrch-orchestrated Roblox Studio build and verification workflow',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Use AdaptOrch MCP + Roblox Studio MCP together for: ${args.goal || 'Roblox feature'}.\n1. Call adaptorch_plan_roblox_dag({ goal, workflow: "${args.workflow || 'auto'}" }).\n2. Pass its adaptorchRouteTopologyArgs directly to adaptorch__adaptorch_route_topology (prefer_ensemble_singleton=false).\n3. Follow the routed stages using Roblox Studio MCP tools (luau_generate_script, studio_write_script, studio_bulk_create, studio_tags, studio_attributes).\n4. Validate all scripts with luau_validate_script and verify runtime via studio_playtest + studio_console_output.`,
          },
        },
      ],
    }),
  });
}

module.exports = {
  registerResourcesAndPrompts,
};
