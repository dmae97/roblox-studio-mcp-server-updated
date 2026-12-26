'use strict';

const { verifyDagCertificate } = require('./formal-verifier');

// Derived strictly from AdaptOrch's real engine surface (adaptorch.synthesis / adaptorch.types)
const ADAPTORCH_TOPOLOGY_VALUES = [
  'parallel',
  'sequential',
  'hierarchical',
  'hybrid',
  'multi_model_ensemble',
  'multi_turn_debate',
];

const ADAPTORCH_SYNTHESIS_MODES = ['paper', 'robust', 'robust_lite', 'stable_hybrid'];

const PRESET_PIPELINES = {
  full_game: (goal) => ({
    subtasks: [
      { id: 't1_shared_types', description: `Define shared Luau types, constants, and RemoteEvents in ReplicatedStorage for: ${goal}` },
      { id: 't2_server_core', description: `Implement server-authoritative gameplay & anti-exploit validation in ServerScriptService for: ${goal}` },
      { id: 't3_client_ui', description: `Build responsive client HUD, input handling, and TweenService feedback in StarterPlayerScripts for: ${goal}` },
      { id: 't4_world_assets', description: `Create or organize Workspace parts, checkpoints, CollectionService tags, and Attributes for: ${goal}` },
      { id: 't5_validate_and_sync', description: 'Run luau_validate_script across all generated scripts and sync/write into Roblox Studio with Undo safety' },
      { id: 't6_playtest_verify', description: 'Run studio_playtest and inspect studio_console_output for zero runtime errors' },
    ],
    dependencies: [
      { from: 't1_shared_types', to: 't2_server_core' },
      { from: 't1_shared_types', to: 't3_client_ui' },
      { from: 't2_server_core', to: 't5_validate_and_sync' },
      { from: 't3_client_ui', to: 't5_validate_and_sync' },
      { from: 't4_world_assets', to: 't5_validate_and_sync' },
      { from: 't5_validate_and_sync', to: 't6_playtest_verify' },
    ],
    toolMapping: {
      t1_shared_types: ['luau_generate_script', 'studio_create_instance', 'studio_write_script'],
      t2_server_core: ['luau_generate_script', 'studio_write_script', 'roblox_api_reference'],
      t3_client_ui: ['luau_generate_script', 'studio_write_script'],
      t4_world_assets: ['studio_bulk_create', 'studio_mass_set_properties', 'studio_tags', 'studio_attributes'],
      t5_validate_and_sync: ['luau_validate_script', 'studio_sync_scripts'],
      t6_playtest_verify: ['studio_playtest', 'studio_console_output'],
    },
    recommendedSynthesisMode: 'robust',
  }),

  feature: (goal) => ({
    subtasks: [
      { id: 't1_inspect', description: `Inspect existing Studio hierarchy, scripts, and selection relevant to: ${goal}` },
      { id: 't2_server', description: `Write server Luau logic with typeof() validation and pcall safety for: ${goal}` },
      { id: 't3_client', description: `Write client LocalScript UI/input bindings for: ${goal}` },
      { id: 't4_verify', description: 'Validate Luau scripts with luau_validate_script and verify live Studio console output' },
    ],
    dependencies: [
      { from: 't1_inspect', to: 't2_server' },
      { from: 't1_inspect', to: 't3_client' },
      { from: 't2_server', to: 't4_verify' },
      { from: 't3_client', to: 't4_verify' },
    ],
    toolMapping: {
      t1_inspect: ['studio_status', 'studio_get_tree', 'studio_search_instances', 'studio_selection'],
      t2_server: ['luau_generate_script', 'studio_write_script'],
      t3_client: ['luau_generate_script', 'studio_write_script'],
      t4_verify: ['luau_validate_script', 'studio_playtest', 'studio_console_output'],
    },
    recommendedSynthesisMode: 'robust',
  }),

  debug: (goal) => ({
    subtasks: [
      { id: 't1_collect_logs', description: `Capture Studio console logs and search affected scripts for: ${goal}` },
      { id: 't2_static_audit', description: 'Run luau_validate_script on suspected scripts to isolate syntax, boundary, or deprecated API defects' },
      { id: 't3_patch_fix', description: 'Apply minimal Undo-safe fix using studio_edit_script_lines or studio_patch_script' },
      { id: 't4_retest', description: 'Re-run studio_playtest and confirm clean studio_console_output' },
    ],
    dependencies: [
      { from: 't1_collect_logs', to: 't2_static_audit' },
      { from: 't2_static_audit', to: 't3_patch_fix' },
      { from: 't3_patch_fix', to: 't4_retest' },
    ],
    toolMapping: {
      t1_collect_logs: ['studio_console_output', 'studio_search_instances', 'studio_read_script'],
      t2_static_audit: ['luau_validate_script'],
      t3_patch_fix: ['studio_edit_script_lines', 'studio_patch_script'],
      t4_retest: ['studio_playtest', 'studio_console_output'],
    },
    recommendedSynthesisMode: 'robust_lite',
  }),

  rig_and_animate: (goal) => ({
    subtasks: [
      { id: 't1_rig_blueprint', description: `Build and verify kinematic rig blueprint (Motor6D/Bone, Ragdoll, IK) for: ${goal}` },
      { id: 't2_anim_clips', description: `Generate and certify procedural KeyframeSequence/CurveAnimation clips for: ${goal}` },
      { id: 't3_ik_and_ragdoll', description: 'Solve IK chains and configure BallSocketConstraint ragdoll limits' },
      { id: 't4_apply_studio', description: 'Apply verified rig and animations into Roblox Studio with Undo safety' },
      { id: 't5_preview_verify', description: 'Preview animations on Animator and inspect console output' },
    ],
    dependencies: [
      { from: 't1_rig_blueprint', to: 't2_anim_clips' },
      { from: 't1_rig_blueprint', to: 't3_ik_and_ragdoll' },
      { from: 't2_anim_clips', to: 't4_apply_studio' },
      { from: 't3_ik_and_ragdoll', to: 't4_apply_studio' },
      { from: 't4_apply_studio', to: 't5_preview_verify' },
    ],
    toolMapping: {
      t1_rig_blueprint: ['rig_build_blueprint', 'rig_verify'],
      t2_anim_clips: ['anim_generate', 'anim_verify', 'anim_retarget'],
      t3_ik_and_ragdoll: ['rig_solve_ik', 'studio_physics_constraints'],
      t4_apply_studio: ['studio_rig_apply', 'studio_animation_apply'],
      t5_preview_verify: ['studio_animation_preview', 'studio_console_output'],
    },
    recommendedSynthesisMode: 'robust',
  }),

  combat_game: (goal) => ({
    subtasks: [
      { id: 't1_shared_contracts', description: `Define shared combat types, cooldowns, and RemoteEvents for: ${goal}` },
      { id: 't2_rig_and_anims', description: 'Build character rig, combo_3hit/dash/attack_slash animations, and hit markers' },
      { id: 't3_server_combat', description: 'Implement server-authoritative hitbox validation, damage, and ragdoll state' },
      { id: 't4_client_vfx_ui', description: 'Wire Animator controller, VFX/Audio feedback, camera shake, and HUD' },
      { id: 't5_certify_bundle', description: 'Certify scripts, rig, animations, and DAG with certify_artifact' },
      { id: 't6_playtest_verify', description: 'Run studio_playtest and inspect studio_console_output for zero errors' },
    ],
    dependencies: [
      { from: 't1_shared_contracts', to: 't3_server_combat' },
      { from: 't1_shared_contracts', to: 't4_client_vfx_ui' },
      { from: 't2_rig_and_anims', to: 't3_server_combat' },
      { from: 't2_rig_and_anims', to: 't4_client_vfx_ui' },
      { from: 't3_server_combat', to: 't5_certify_bundle' },
      { from: 't4_client_vfx_ui', to: 't5_certify_bundle' },
      { from: 't5_certify_bundle', to: 't6_playtest_verify' },
    ],
    toolMapping: {
      t1_shared_contracts: ['luau_generate_script', 'studio_create_instance'],
      t2_rig_and_anims: ['rig_build_blueprint', 'anim_generate', 'studio_rig_apply', 'studio_animation_apply'],
      t3_server_combat: ['luau_generate_script', 'studio_write_script', 'studio_physics_constraints'],
      t4_client_vfx_ui: ['luau_generate_script', 'studio_vfx_audio', 'studio_ui_build'],
      t5_certify_bundle: ['certify_artifact', 'luau_validate_script'],
      t6_playtest_verify: ['studio_playtest', 'studio_console_output'],
    },
    recommendedSynthesisMode: 'robust',
  }),

  asset_3d_pipeline: (goal) => ({
    subtasks: [
      { id: 't1_blender_model', description: `Model hero 3D mesh, UVs, and PBR materials in Blender (rust-blender-mcp) for: ${goal}` },
      { id: 't2_blender_qa_export', description: 'Run rust-blender-mcp check(profile=game), inspect 4-angle look render, and export FBX/GLB' },
      { id: 't3_roblox_rig_anim', description: 'Import MeshPart into Studio, build/verify rig blueprint, and generate CurveAnimation clips' },
      { id: 't4_roblox_scripts_vfx', description: 'Wire gameplay scripts, SurfaceAppearance/VFX/Audio, and UI bindings' },
      { id: 't5_certify_playtest', description: 'Certify artifacts (certify_artifact) and verify runtime with studio_playtest + console output' },
    ],
    dependencies: [
      { from: 't1_blender_model', to: 't2_blender_qa_export' },
      { from: 't2_blender_qa_export', to: 't3_roblox_rig_anim' },
      { from: 't3_roblox_rig_anim', to: 't4_roblox_scripts_vfx' },
      { from: 't4_roblox_scripts_vfx', to: 't5_certify_playtest' },
    ],
    toolMapping: {
      t1_blender_model: ['asset_build_blueprint', 'blender__mesh_edit', 'blender__nodes'],
      t2_blender_qa_export: ['blender__check', 'blender__look', 'blender__export'],
      t3_roblox_rig_anim: ['studio_asset_apply', 'rig_build_blueprint', 'rig_verify', 'anim_generate', 'studio_rig_apply', 'studio_animation_apply'],
      t4_roblox_scripts_vfx: ['luau_generate_script', 'studio_write_script', 'studio_vfx_audio', 'studio_ui_build'],
      t5_certify_playtest: ['certify_artifact', 'studio_playtest', 'studio_console_output'],
    },
    recommendedSynthesisMode: 'robust',
  }),

  world_build: (goal) => ({
    subtasks: [
      { id: 't1_layout_plan', description: `Inspect Workspace tree and plan spatial coordinates/tags for: ${goal}` },
      { id: 't2_bulk_build', description: `Create parts/models in batches via studio_bulk_create and studio_insert_model for: ${goal}` },
      { id: 't3_style_and_tag', description: 'Apply materials, colors, Attributes, and CollectionService tags in bulk' },
      { id: 't4_attach_scripts', description: 'Attach CollectionService-driven Server Scripts and verify via luau_validate_script' },
    ],
    dependencies: [
      { from: 't1_layout_plan', to: 't2_bulk_build' },
      { from: 't2_bulk_build', to: 't3_style_and_tag' },
      { from: 't2_bulk_build', to: 't4_attach_scripts' },
    ],
    toolMapping: {
      t1_layout_plan: ['studio_get_tree', 'studio_selection'],
      t2_bulk_build: ['asset_build_blueprint', 'studio_asset_apply', 'studio_bulk_create', 'studio_insert_model'],
      t3_style_and_tag: ['studio_mass_set_properties', 'studio_attributes', 'studio_tags'],
      t4_attach_scripts: ['luau_generate_script', 'studio_write_script', 'luau_validate_script'],
    },
    recommendedSynthesisMode: 'robust_lite',
  }),

  game_release: (goal) => ({
    subtasks: [
      { id: 't1_prepare_package', description: `Prepare production DataStore, ProcessReceipt, PolicyService, AnalyticsService, TextChatService, and release-manifest.json for: ${goal}` },
      { id: 't2_release_audit', description: 'Run dual-kernel release_audit_project (single ProcessReceipt, RemoteEvent contracts, DataStore durability, 100% odds, funnel contiguity, StreamingEnabled/memory budget)' },
      { id: 't3_studio_smoke', description: 'Run studio_playtest and inspect studio_console_output for zero runtime errors (plus device QA checklist)' },
      { id: 't4_upload_saved', description: 'Upload .rbxl/.rbxlx as Saved version via opencloud_publish_place (release-gate protected)' },
      { id: 't5_cloud_luau_test', description: 'Run headless Open Cloud v2 smoke tests via opencloud_luau_execute on Saved version' },
      { id: 't6_publish_liveops', description: 'Publish versionType=Published, restartServers if needed, and broadcast announcement via opencloud_liveops' },
    ],
    dependencies: [
      { from: 't1_prepare_package', to: 't2_release_audit' },
      { from: 't2_release_audit', to: 't3_studio_smoke' },
      { from: 't2_release_audit', to: 't4_upload_saved' },
      { from: 't3_studio_smoke', to: 't5_cloud_luau_test' },
      { from: 't4_upload_saved', to: 't5_cloud_luau_test' },
      { from: 't5_cloud_luau_test', to: 't6_publish_liveops' },
    ],
    toolMapping: {
      t1_prepare_package: ['release_prepare_package', 'luau_generate_script'],
      t2_release_audit: ['release_audit_project', 'certify_artifact'],
      t3_studio_smoke: ['studio_playtest', 'studio_console_output'],
      t4_upload_saved: ['opencloud_publish_place'],
      t5_cloud_luau_test: ['opencloud_luau_execute'],
      t6_publish_liveops: ['opencloud_publish_place', 'opencloud_liveops'],
    },
    recommendedSynthesisMode: 'robust',
  }),
};

function inferWorkflowKind(goal, explicitKind) {
  if (explicitKind && PRESET_PIPELINES[explicitKind]) return explicitKind;
  const g = String(goal || '').toLowerCase();
  if (/release|publish|launch|ship|open\s*cloud|발매|출시|퍼블리시|오픈클라우드|monetiz|수익화|상용화/.test(g)) return 'game_release';
  if (/debug|fix|error|bug|버그|오류|수정|고쳐/.test(g)) return 'debug';
  if (/blender|블렌더|fbx|glb|gltf|3d\s*에셋|메쉬|mesh|모델링|modeling|pbr/.test(g)) return 'asset_3d_pipeline';
  if (/rig|리깅|애니메이션|anim|ik|ragdoll|래그돌/.test(g)) return 'rig_and_animate';
  if (/전투|combat|스킬|콤보|combo|weapon|sword|무기/.test(g)) return 'combat_game';
  if (/map|obby|terrain|build|world|맵|건축|배치|모델/.test(g)) return 'world_build';
  if (/game|system|full|rpg|simulator|tycoon|게임|전체|상점.*데이터|가챠/.test(g)) return 'full_game';
  return 'feature';
}

function planRobloxAdaptOrchDag({ goal, workflow = 'auto', customSubtasks = null, includePlaytest = true } = {}) {
  const cleanGoal = String(goal || '').trim();
  if (!cleanGoal) {
    return { ok: false, error: 'goal must be a non-empty description of what you want to build or fix in Roblox.' };
  }

  let subtasks;
  let dependencies;
  let toolMapping = {};
  let recommendedSynthesisMode = 'robust';
  let resolvedWorkflow = workflow;

  if (Array.isArray(customSubtasks) && customSubtasks.length > 0) {
    resolvedWorkflow = 'custom';
    subtasks = customSubtasks.map((item, idx) => ({
      id: String(item.id || `t${idx + 1}`),
      description: String(item.description || item),
    }));
    dependencies = [];
    for (let i = 0; i < subtasks.length; i++) {
      const rawDeps = customSubtasks[i] && Array.isArray(customSubtasks[i].dependsOn) ? customSubtasks[i].dependsOn : [];
      for (const dep of rawDeps) {
        dependencies.push({ from: String(dep), to: subtasks[i].id });
      }
    }
  } else {
    resolvedWorkflow = inferWorkflowKind(cleanGoal, workflow === 'auto' ? null : workflow);
    const built = PRESET_PIPELINES[resolvedWorkflow](cleanGoal);
    subtasks = built.subtasks;
    dependencies = built.dependencies;
    toolMapping = built.toolMapping;
    recommendedSynthesisMode = built.recommendedSynthesisMode;

    if (!includePlaytest) {
      const removed = new Set(subtasks.filter((s) => /playtest|retest/.test(s.id)).map((s) => s.id));
      subtasks = subtasks.filter((s) => !removed.has(s.id));
      dependencies = dependencies.filter((d) => !removed.has(d.from) && !removed.has(d.to));
    }
  }

  const certificate = verifyDagCertificate(subtasks, dependencies);
  if (!certificate.ok) {
    const failedObl = certificate.obligations.filter((o) => o.status === 'FAIL');
    const cycleObl = failedObl.find((o) => o.id === 'DAG_ACYCLIC');
    const edgeObl = failedObl.find((o) => o.id === 'DAG_VALID_EDGES');
    return {
      ok: false,
      error: `Invalid DAG: ${failedObl.map((o) => o.id).join(', ')}`,
      cycle: cycleObl && cycleObl.counterexample ? cycleObl.counterexample.cycle : null,
      missingReferences: edgeObl && edgeObl.counterexample ? edgeObl.counterexample : null,
      certificate,
    };
  }

  return {
    ok: true,
    free: true,
    workflow: resolvedWorkflow,
    adaptorchRouteTopologyArgs: {
      subtasks,
      dependencies,
      prefer_ensemble_singleton: false,
    },
    schedule: certificate.schedule,
    certificate,
    recommendedSynthesisMode,
    supportedSynthesisModes: ADAPTORCH_SYNTHESIS_MODES,
    supportedTopologies: ADAPTORCH_TOPOLOGY_VALUES,
    robloxToolMapping: toolMapping,
    nextSteps: [
      '1) Call adaptorch__adaptorch_route_topology with adaptorchRouteTopologyArgs (local, free, read-only) to get the recommended execution topology.',
      '2) Execute each stage using the mapped Roblox Studio MCP tools (parallel branches can run concurrently; validation runs after writes).',
      '3) If you want AdaptOrch cloud synthesis (adaptorch__adaptorch_run), check adaptorch__adaptorch_usage first — routing is advisory and never proves correctness by itself.',
    ],
  };
}

module.exports = {
  ADAPTORCH_TOPOLOGY_VALUES,
  ADAPTORCH_SYNTHESIS_MODES,
  WORKFLOW_KINDS: Object.freeze(['auto', ...Object.keys(PRESET_PIPELINES)]),
  planRobloxAdaptOrchDag,
};
