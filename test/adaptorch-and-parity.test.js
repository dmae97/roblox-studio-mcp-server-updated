'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { planRobloxAdaptOrchDag, ADAPTORCH_SYNTHESIS_MODES } = require('../lib/adaptorch-planner');
const { installHarnessConfig, installAdaptOrchConfig, renderAdaptOrchSnippet, installBlenderConfig, renderBlenderSnippet } = require('../lib/harnesses');
const { createRuntime } = require('../index');

const ENTRY = path.join(__dirname, '..', 'index.js');

test('adaptorch_plan_roblox_dag outputs valid AdaptOrch DAG payload with from/to edges and prefer_ensemble_singleton=false', () => {
  const full = planRobloxAdaptOrchDag({ goal: '상점과 데이터스토어가 있는 전체 게임 시스템 만들어줘' });
  assert.equal(full.ok, true);
  assert.equal(full.workflow, 'full_game');
  assert.equal(full.adaptorchRouteTopologyArgs.prefer_ensemble_singleton, false);
  assert.ok(full.adaptorchRouteTopologyArgs.subtasks.length >= 5);
  assert.ok(full.adaptorchRouteTopologyArgs.dependencies.every((e) => e.from && e.to));
  assert.ok(ADAPTORCH_SYNTHESIS_MODES.includes(full.recommendedSynthesisMode));

  const dbg = planRobloxAdaptOrchDag({ goal: 'DataStore 저장 오류 수정' });
  assert.equal(dbg.workflow, 'debug');
  assert.ok(dbg.robloxToolMapping.t1_collect_logs.includes('studio_console_output'));

  const noPlay = planRobloxAdaptOrchDag({ goal: 'HUD UI 만들기', includePlaytest: false });
  assert.equal(noPlay.adaptorchRouteTopologyArgs.subtasks.some((s) => /playtest/.test(s.id)), false);
});

test('installAdaptOrchConfig writes AdaptOrch companion alongside roblox-studio across JSON, TOML, and YAML harnesses', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'roblox-mcp-ao-'));
  const fakeHome = path.join(tmp, 'home');
  const fakeWs = path.join(tmp, 'ws');
  fs.mkdirSync(fakeHome, { recursive: true });
  fs.mkdirSync(fakeWs, { recursive: true });

  try {
    const opts = { entryFile: ENTRY, workspaceDir: fakeWs, homeDir: fakeHome, platform: 'linux', port: 38890 };

    for (const id of ['codex', 'opencode', 'vscode', 'zed', 'goose', 'continue', 'omk']) {
      installHarnessConfig(id, opts);
      const ao = installAdaptOrchConfig(id, opts);
      assert.equal(fs.existsSync(ao.path), true, `AdaptOrch file missing for ${id}`);
      const txt = fs.readFileSync(ao.path, 'utf8');
      assert.ok(txt.includes('adaptorch'), `${id} config missing adaptorch`);
      if (id !== 'continue') {
        assert.ok(txt.includes('roblox-studio'), `${id} clobbered roblox-studio`);
      }
    }

    const codexToml = fs.readFileSync(path.join(fakeHome, '.codex', 'config.toml'), 'utf8');
    assert.match(codexToml, /\[mcp_servers\.roblox-studio\]/);
    assert.match(codexToml, /\[mcp_servers\.adaptorch\]/);

    const opencodeJson = JSON.parse(fs.readFileSync(path.join(fakeHome, '.config', 'opencode', 'opencode.json'), 'utf8'));
    assert.equal(opencodeJson.mcp.adaptorch.type, 'local');
    assert.equal(opencodeJson.mcp.adaptorch.command[0], 'uvx');

    const snippet = renderAdaptOrchSnippet('claude-code', opts);
    assert.match(snippet.cliCommand, /claude mcp add adaptorch/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('installBlenderConfig writes rust-blender-mcp companion alongside roblox-studio and planner detects asset_3d_pipeline', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'roblox-mcp-blender-'));
  const fakeHome = path.join(tmp, 'home');
  const fakeWs = path.join(tmp, 'ws');
  fs.mkdirSync(fakeHome, { recursive: true });
  fs.mkdirSync(fakeWs, { recursive: true });

  try {
    const opts = { entryFile: ENTRY, workspaceDir: fakeWs, homeDir: fakeHome, platform: 'linux', port: 38890 };
    for (const id of ['codex', 'opencode', 'vscode', 'zed', 'goose', 'continue', 'omk']) {
      installHarnessConfig(id, opts);
      const bl = installBlenderConfig(id, opts);
      assert.equal(fs.existsSync(bl.path), true, `Blender config missing for ${id}`);
      const txt = fs.readFileSync(bl.path, 'utf8');
      assert.ok(txt.includes('rust-blender-mcp'), `${id} missing rust-blender-mcp`);
      assert.ok(txt.includes('--exec'), `${id} missing --exec off guardrail`);
      if (id !== 'continue') {
        assert.ok(txt.includes('roblox-studio'), `${id} clobbered roblox-studio`);
      }
    }
    const blSnippet = renderBlenderSnippet('claude-code', opts);
    assert.match(blSnippet.cliCommand, /claude mcp add blender -- rust-blender-mcp serve --exec off/);

    const roSnippet = renderBlenderSnippet('claude-code', { ...opts, readonly: true });
    assert.match(roSnippet.cliCommand, /--read-only/);

    const assetPlan = planRobloxAdaptOrchDag({ goal: '블렌더로 검 3D 에셋 모델링해서 로블록스에 적용해줘' });
    assert.equal(assetPlan.ok, true);
    assert.equal(assetPlan.workflow, 'asset_3d_pipeline');
    assert.equal(assetPlan.certificate.status, 'CERTIFIED');
    assert.ok(assetPlan.robloxToolMapping.t1_blender_model.includes('blender__mesh_edit'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('--readonly Inspector Edition registers only read-only tools and excludes mutating/destructive tools', async () => {
  const rt = await createRuntime({ workspaceRoot: path.join(__dirname, '..'), bridgeDisabled: true, readonly: true });
  try {
    const listRes = await rt.server.handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });
    const tools = listRes.result.tools;
    assert.ok(tools.length >= 10);
    assert.ok(tools.every((t) => t.annotations && t.annotations.readOnlyHint === true));
    const names = new Set(tools.map((t) => t.name));
    assert.ok(names.has('studio_console_output'));
    assert.ok(names.has('studio_get_properties'));
    assert.ok(names.has('adaptorch_plan_roblox_dag'));
    assert.equal(names.has('studio_delete_instance'), false);
    assert.equal(names.has('studio_run_luau'), false);
    assert.equal(names.has('studio_write_script'), false);
  } finally {
    await rt.bridge.close();
  }
});
