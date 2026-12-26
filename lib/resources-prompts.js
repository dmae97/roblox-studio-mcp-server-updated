'use strict';

const fs = require('fs');
const path = require('path');
const { WORKFLOW_KINDS } = require('./adaptorch-planner');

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
4. Use \`studio_get_tree\`, \`studio_write_script\`, \`studio_create_instance\`, \`studio_set_properties\`, \`studio_run_luau\`, and \`studio_sync_scripts\` directly with Ctrl+Z Undo support!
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

function registerResourcesAndPrompts(server, { bridge, workspaceRoot, promptManager = null }) {
  server.registerResource({
    uri: 'roblox://status',
    name: 'Roblox Studio MCP Status',
    description: 'Live bridge status, connected Roblox Studio place info, and workspace directory.',
    mimeType: 'application/json',
    read: async () => JSON.stringify({
      free: true,
      workspaceRoot,
      bridge: await bridge.getLiveStatus(),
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

  server.registerResource({
    uri: 'roblox://guides/rigging-animation',
    name: 'Rigging, IK & CurveAnimation Guide',
    description: 'End-to-end guide for R15/R6/Quadruped/Winged/Mecha/Skinned rigs, IK solvers, KeyframeSequence & CurveAnimation generation, and cross-rig retargeting.',
    mimeType: 'text/markdown',
    read: async () => [
      '# Rigging, IK & Animation Workflow (v3.0)',
      '',
      '1. `rig_build_blueprint`: Generate R15, R6, Quadruped, Winged Creature, Mecha, or Skinned Bone rigs with exact Motor6D C0/C1 rest-pose closure, optional ragdoll BallSocketConstraints, and IKControl specs.',
      '2. `rig_verify`: Certify kinematic tree acyclicity, single-root reachability, SO(3) rotation matrices, and seam closure error.',
      '3. `rig_solve_ik`: Solve limbs or custom chains analytically (2-bone law of cosines) or iteratively (FABRIK / CCD).',
      '4. `anim_generate`: Synthesize 13 procedural presets (idle, walk, run, jump, fall, land, attack_slash, combo_3hit, dash, sit, wave, swim, climb) into both KeyframeSequence and CurveAnimation.',
      '5. `anim_retarget`: Retarget clips across R15 <-> R6 <-> SkinnedBone with quaternion composition/SLERP splitting and hip-height scaling.',
      '6. `studio_rig_apply` / `studio_animation_apply` / `studio_animation_preview`: Push verified assets into Studio (Undo-safe) and preview via KeyframeSequenceProvider + Animator.',
    ].join('\n'),
  });

  server.registerResource({
    uri: 'roblox://guides/formal-verification',
    name: 'Formal Verification & Certificate Schema Guide',
    description: 'Explains SHA-256 tamper-evident certificates, explicit axioms ledger, and obligation checks across Luau, rigs, animations, and DAGs.',
    mimeType: 'text/markdown',
    read: async () => [
      '# Certified Verification Schema (`roblox-mcp-cert/v1`)',
      '',
      '- **Luau scripts**: 8 obligations (syntax/lexer balance, client-server boundary, scoped loop yield/exit, ModuleScript return, placeholder-free gate, deprecated APIs, security hardening, Instance.new anti-pattern).',
      '- **Rig blueprints**: 7 obligations (acyclic tree, single-root reachability, SO(3) orthogonality & det=1, Motor6D/Bone seam closure, R15/R6 schema, ragdoll limits, IK ancestor chain).',
      '- **Animation clips**: 6 obligations (finite strictly increasing timeline, unit quaternions, rig joint coverage, loop continuity, peak angular velocity, marker integrity).',
      '- **Task DAGs**: 3 obligations (unique nodes, valid edge endpoints, acyclicity with DFS cycle witness + Kahn critical path).',
      '- **Bundle**: Aggregates all sub-certificates, unions transitive axioms, and produces a canonical sorted-key SHA-256 digest.',
    ].join('\n'),
  });

  server.registerResource({
    uri: 'roblox://prompts/inbox',
    name: 'Studio AI Prompt Inbox',
    description: 'Live queue of prompts sent from the built-in Roblox Studio AI Prompt DockWidget (shared across Primary/Relay bridges).',
    mimeType: 'application/json',
    read: async () => {
      let data;
      if (bridge.getStatus().bridgeState === 'relay') {
        data = await bridge.relayPromptApi('GET', '/prompt/inbox?limit=20');
      } else if (promptManager) {
        const jobs = promptManager.listJobs({ limit: 20, mode: 'inbox' });
        data = { ok: true, count: jobs.length, jobs };
      } else {
        data = { ok: true, count: 0, jobs: [] };
      }
      return JSON.stringify(data, null, 2);
    },
  });

  server.registerResource({
    uri: 'roblox://guides/blender-3d-assets',
    name: 'Rust Blender MCP -> Roblox Studio 3D Asset Pipeline Guide',
    description: 'Recommended EL4CTEO/rust-blender-mcp setup and end-to-end FBX/GLB -> MeshPart/Bone/SurfaceAppearance -> certified rigging & animation workflow.',
    mimeType: 'text/markdown',
    read: async () => [
      '# Rust Blender MCP -> Roblox Studio 3D Asset Pipeline',
      '',
      'Recommended companion: **EL4CTEO/rust-blender-mcp** (Apache-2.0, keyless, localhost-only, Blender 4.2+/5.x).',
      '',
      '## 1. Install',
      '```bash',
      'npm install -g @el4cteo/rust-blender-mcp   # or: cargo install rust-blender-mcp',
      'rust-blender-mcp install                    # requires Blender 4.2+',
      'rust-blender-mcp doctor',
      'npm run setup:blender                       # registers blender MCP beside roblox-studio',
      '```',
      '',
      '## 2. Pipeline',
      '1. Author hero mesh, UV unwrap, and PBR shaders in Blender (`mesh_edit`, `nodes`, batched undo transactions).',
      '2. Validate game-ready topology (`check(profile=game)`) and inspect 4-angle render (`look`).',
      '3. Export FBX/GLB (`export`) with safe `--exec off` stdio server.',
      '4. Import into Roblox Studio via 3D Importer (`MeshPart`, `Bone` skinning, `SurfaceAppearance` PBR).',
      '5. Rig/animate/verify with `rig_build_blueprint`, `rig_verify`, `anim_generate`, `anim_verify`, `certify_artifact`, and `studio_playtest`.',
    ].join('\n'),
  });

  server.registerResource({
    uri: 'roblox://guides/game-release-publishing',
    name: 'One-Stop Game Release & Open Cloud v1/v2 Publishing Guide',
    description: 'End-to-end 2026 official Roblox docs checklist for monetization, PolicyService, AnalyticsService, StreamingEnabled, dual-kernel release audit, and Open Cloud v1/v2 publishing/LiveOps.',
    mimeType: 'text/markdown',
    read: async () => [
      '# One-Stop Roblox Game Release & Publishing Guide (2026 Official Docs)',
      '',
      '1. **Prepare Package**: `release_prepare_package({ projectName, writeFiles: true })` scaffolds `datastore` (load-failure safe), `monetization_receipt` (single `ProcessReceipt` + `PurchaseId` idempotency), `policy_compliance`, `analytics_funnel`, `textchat_modern`, `memorystore_leaderboard`, `release-manifest.json`, and `default.project.json`.',
      '2. **Dual-Kernel Release Audit**: `release_audit_project({ strictNoPlaceholders: true, requirePublishReady: true })` checks 10 obligations with zero-shared-import `independentCheckRelease` parity and returns SHA-256 certificate.',
      '3. **Draft Upload (Saved)**: `opencloud_publish_place({ universeId, placeId, filePath: "build/game.rbxl", versionType: "Saved", execute: false })` previews curl command & SHA-256 (`ROBLOX_OPEN_CLOUD_API_KEY` env required when `execute: true`).',
      '4. **Cloud Headless Smoke Test**: `opencloud_luau_execute({ universeId, placeId, script, execute: false })` runs Open Cloud v2 Luau Execution (<=300s, pre-validated locally).',
      '5. **Publish & LiveOps**: Switch `versionType: "Published"` (gate-blocked if `REFUTED`), then use `opencloud_liveops` (`restart_servers`, `messaging_publish`, `developer_products_list`).',
      '6. **Manual Creator Hub Checks**: Complete Content Ratings / Maturity & Compliance questionnaire, icons/thumbnails, Localization Table, and real low-end mobile device QA.',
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
      { name: 'workflow', description: WORKFLOW_KINDS.join(', '), required: false },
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

  server.registerPrompt({
    name: 'build-rig-and-animation',
    description: 'Build a certified rig, synthesize procedural animations, retarget if needed, and preview in Roblox Studio.',
    arguments: [
      { name: 'preset', description: 'r15, r6, quadruped, winged_creature, mecha, or skinned_bone', required: true },
      { name: 'motions', description: 'Comma-separated animation presets (e.g. idle,walk,run,combo_3hit)', required: false },
    ],
    get: async (args) => ({
      description: 'Build, certify, and preview a rigged character with animations',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Create a certified ${args.preset || 'r15'} rig with animations (${args.motions || 'idle,walk,attack_slash'}).\n1. Call rig_build_blueprint({ preset: "${args.preset || 'r15'}", includeRagdoll: true, includeIK: true }).\n2. Verify kinematics with rig_verify.\n3. Generate each motion with anim_generate and verify with anim_verify.\n4. Push into Studio with studio_rig_apply and studio_animation_apply, then preview with studio_animation_preview.`,
          },
        },
      ],
    }),
  });

  server.registerPrompt({
    name: 'certify-roblox-game',
    description: 'Run full bundle formal certification across scripts, rigs, animations, and task DAGs before shipping.',
    arguments: [
      { name: 'scope', description: 'Directory or system scope to certify', required: true },
    ],
    get: async (args) => ({
      description: 'Certify a Roblox project bundle with zero placeholders and verified invariants',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Certify all Roblox artifacts in scope: ${args.scope || '.'}.\n1. Collect scripts via luau_file_list/luau_file_read or studio_sync_scripts.\n2. Run certify_artifact with strictNoPlaceholders=true across scripts, rigs, animations, and DAG.\n3. Fix any REFUTED obligations at the root cause and re-run until status is CERTIFIED.\n4. Report SHA-256 digest and exact obligation pass/fail counts.`,
          },
        },
      ],
    }),
  });

  server.registerPrompt({
    name: 'studio-prompt-copilot',
    description: 'Poll the Roblox Studio AI Prompt Inbox, execute requested Undo-safe edits, validate/certify, and reply directly to Studio.',
    arguments: [
      { name: 'jobId', description: 'Optional specific prompt job ID to process', required: false },
    ],
    get: async (args) => ({
      description: 'Process a prompt sent from Roblox Studio AI Prompt Window',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Process Roblox Studio AI Prompt job ${args.jobId || '(latest queued)'}.\n1. Read studio_prompt_inbox to inspect the user request, selected instances, script source, and recent console errors.\n2. Apply Undo-safe changes using roblox-studio MCP tools.\n3. Verify scripts with luau_validate_script/certify_artifact and inspect studio_console_output.\n4. Send final reply and modifiedPaths via studio_prompt_reply.`,
          },
        },
      ],
    }),
  });

  server.registerPrompt({
    name: 'ship-roblox-game',
    description: 'Run the one-stop certified Roblox release pipeline from scaffolding and dual-kernel audit through Open Cloud v1/v2 dry-run publishing and LiveOps.',
    arguments: [
      { name: 'projectName', description: 'Roblox experience name', required: true },
      { name: 'universeId', description: 'Optional numeric Universe ID for Open Cloud dry-run', required: false },
      { name: 'placeId', description: 'Optional numeric Place ID for Open Cloud dry-run', required: false },
    ],
    get: async (args) => ({
      description: 'One-stop certified Roblox game release pipeline',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Prepare and audit "${args.projectName || 'MyRobloxGame'}" for production release on Roblox:\n1. Call adaptorch_plan_roblox_dag({ goal: "Release ${args.projectName || 'MyRobloxGame'}", workflow: "game_release" }).\n2. Call release_prepare_package({ projectName: "${args.projectName || 'MyRobloxGame'}", writeFiles: false }) to inspect missing release systems.\n3. Call release_audit_project({ strictNoPlaceholders: true, requirePublishReady: true }) and resolve every REFUTED obligation at root cause.\n4. Verify .rbxl/.rbxlx upload plan via opencloud_publish_place (default execute=false, versionType="Saved") and headless smoke test via opencloud_luau_execute (universeId="${args.universeId || '<UNIVERSE_ID>'}", placeId="${args.placeId || '<PLACE_ID>'}").\n5. Ask the user explicitly before running execute=true with versionType="Published".`,
          },
        },
      ],
    }),
  });
}

module.exports = {
  registerResourcesAndPrompts,
};
