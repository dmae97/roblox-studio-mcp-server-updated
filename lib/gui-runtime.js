'use strict';

const path = require('path');

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderStudioGuiHtml({ port = 38890, workspaceRoot = '', version = '3.1.0' } = {}) {
  const safePort = Number.isFinite(Number(port)) ? Math.floor(Number(port)) : 38890;
  const wsName = workspaceRoot ? (path.basename(String(workspaceRoot)) || 'workspace') : 'workspace';
  const safeWs = escapeHtml(wsName);
  const safeVer = escapeHtml(version);

  return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Crect x='4' y='4' width='16' height='16' rx='2' transform='rotate(15 12 12)' fill='%2300A2FF'/%3E%3Crect x='9.5' y='9.5' width='5' height='5' transform='rotate(15 12 12)' fill='%23181A1F'/%3E%3C/svg%3E">
<title>Roblox Studio MCP — AI Prompt &amp; Asset Studio</title>
<style>
  :root {
    --bg: #181A1F;
    --panel: #20232A;
    --card: #282C35;
    --input: #1B1D24;
    --border: #363C49;
    --text: #E6ECF5;
    --muted: #98A2B3;
    --blue: #00A2FF;
    --blue-dim: rgba(0, 162, 255, 0.16);
    --green: #2EA043;
    --green-dim: rgba(46, 160, 67, 0.18);
    --amber: #D29922;
    --red: #F85149;
    --radius: 6px;
    --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    height: 100%;
    background: var(--bg);
    color: var(--text);
    font-family: var(--sans);
    font-size: 13px;
    overflow: hidden;
  }
  button, input, select, textarea {
    font-family: inherit;
    font-size: 12px;
    color: var(--text);
  }
  button {
    cursor: pointer;
    border: 1px solid var(--border);
    background: var(--card);
    border-radius: var(--radius);
    padding: 6px 10px;
    transition: background 0.12s, border-color 0.12s;
  }
  button:hover { border-color: var(--blue); background: #303541; }
  button.primary { background: var(--blue); border-color: var(--blue); color: #fff; font-weight: 600; }
  button.primary:hover { background: #14adff; }
  button.play { background: var(--green); border-color: var(--green); color: #fff; font-weight: 600; }
  button.play:hover { background: #38b44f; }
  button.danger { background: rgba(248, 81, 73, 0.18); border-color: var(--red); color: #ffaba6; }
  button.danger:hover { background: rgba(248, 81, 73, 0.32); }
  button.active { background: var(--blue-dim); border-color: var(--blue); color: #8ad6ff; }
  button.small { padding: 4px 8px; font-size: 11px; }
  input, select, textarea {
    background: var(--input);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 6px 8px;
    outline: none;
  }
  input:focus, select:focus, textarea:focus { border-color: var(--blue); }
  .app {
    display: flex;
    flex-direction: column;
    height: 100vh;
  }
  .ribbon {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 14px;
    background: var(--panel);
    border-bottom: 1px solid var(--border);
    flex-wrap: wrap;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 8px;
    font-weight: 700;
    font-size: 14px;
    margin-right: 6px;
  }
  .brand-mark {
    width: 18px;
    height: 18px;
    background: var(--blue);
    transform: rotate(15deg);
    border-radius: 3px;
    position: relative;
    flex-shrink: 0;
  }
  .brand-mark::after {
    content: "";
    position: absolute;
    inset: 6px;
    background: var(--panel);
    border-radius: 1px;
  }
  .ver { font-size: 11px; color: var(--muted); font-weight: 400; font-family: var(--mono); }
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 9px;
    border-radius: 999px;
    background: var(--card);
    border: 1px solid var(--border);
    font-size: 11px;
    white-space: nowrap;
  }
  .pill.clickable { cursor: pointer; }
  .pill.clickable:hover { border-color: var(--blue); }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--muted); }
  .dot.ok { background: var(--green); }
  .dot.warn { background: var(--amber); }
  .dot.err { background: var(--red); }
  .spacer { flex: 1; }
  .grid {
    flex: 1;
    display: grid;
    grid-template-columns: 270px minmax(360px, 1fr) 360px;
    min-height: 0;
  }
  .col {
    display: flex;
    flex-direction: column;
    min-height: 0;
    border-right: 1px solid var(--border);
    background: var(--panel);
  }
  .col:last-child { border-right: none; }
  .col-center { background: var(--bg); }
  .section {
    padding: 10px 12px;
    border-bottom: 1px solid var(--border);
  }
  .section.grow {
    flex: 1;
    min-height: 0;
    overflow: auto;
  }
  .section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--muted);
    margin-bottom: 8px;
  }
  .recipe-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 5px;
  }
  .recipe-btn {
    text-align: left;
    padding: 6px 8px;
    font-size: 11px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .tree-node {
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 3px 6px;
    border-radius: 4px;
    cursor: pointer;
    font-family: var(--mono);
    font-size: 11px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .tree-node:hover { background: var(--card); color: #8ad6ff; }
  .tree-cls { color: var(--muted); font-size: 10px; }
  .prompt-controls {
    display: flex;
    gap: 6px;
    align-items: center;
    flex-wrap: wrap;
    margin-bottom: 8px;
  }
  .prompt-controls select { min-width: 155px; }
  .prompt-controls input.model-input { width: 130px; }
  .prompt-box {
    width: 100%;
    min-height: 112px;
    max-height: 220px;
    resize: vertical;
    font-family: var(--sans);
    font-size: 13px;
    line-height: 1.45;
  }
  .action-row {
    display: flex;
    gap: 6px;
    align-items: center;
    margin-top: 8px;
    flex-wrap: wrap;
  }
  .status-strip {
    margin-top: 8px;
    padding: 5px 8px;
    background: var(--card);
    border-radius: 4px;
    font-family: var(--mono);
    font-size: 11px;
    color: var(--muted);
    display: flex;
    justify-content: space-between;
    gap: 8px;
  }
  .log-pane {
    background: #121419;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 10px;
    font-family: var(--mono);
    font-size: 11.5px;
    line-height: 1.45;
    white-space: pre-wrap;
    word-break: break-word;
    margin: 0;
    min-height: 140px;
    max-height: 360px;
    overflow: auto;
  }
  .chips { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 8px; }
  .chip {
    background: var(--blue-dim);
    border: 1px solid rgba(0, 162, 255, 0.45);
    color: #96dcff;
    padding: 3px 7px;
    border-radius: 4px;
    font-family: var(--mono);
    font-size: 11px;
    cursor: pointer;
  }
  .chip:hover { background: rgba(0, 162, 255, 0.3); }
  .tabs {
    display: grid;
    grid-template-columns: 1fr 1fr 1fr;
    border-bottom: 1px solid var(--border);
    background: #1B1E24;
  }
  .tab {
    border: none;
    border-bottom: 2px solid transparent;
    border-radius: 0;
    background: transparent;
    padding: 9px 6px;
    font-size: 11.5px;
    font-weight: 600;
    color: var(--muted);
  }
  .tab.active {
    color: var(--text);
    border-bottom-color: var(--blue);
    background: var(--panel);
  }
  .tab-pane { display: none; padding: 12px; overflow: auto; flex: 1; }
  .tab-pane.active { display: block; }
  .field { margin-bottom: 9px; }
  .field label {
    display: block;
    font-size: 11px;
    color: var(--muted);
    margin-bottom: 4px;
  }
  .field input[type="text"],
  .field input[type="number"],
  .field select,
  .field textarea { width: 100%; }
  .row-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .style-pills { display: flex; flex-wrap: wrap; gap: 4px; }
  .cert-box {
    margin-top: 10px;
    padding: 8px;
    border-radius: var(--radius);
    background: var(--card);
    border: 1px solid var(--border);
    font-family: var(--mono);
    font-size: 11px;
  }
  .cert-box.ok { border-color: var(--green); background: var(--green-dim); }
  .cert-box.err { border-color: var(--red); background: rgba(248, 81, 73, 0.14); }
  .code-preview {
    margin-top: 8px;
    background: #121419;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 8px;
    font-family: var(--mono);
    font-size: 10.5px;
    max-height: 180px;
    overflow: auto;
    white-space: pre;
    color: #c9d4e5;
  }
  .history-item {
    padding: 6px 8px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--card);
    margin-bottom: 6px;
    cursor: pointer;
  }
  .history-item:hover { border-color: var(--blue); }
  .history-meta { display: flex; justify-content: space-between; font-size: 10.5px; color: var(--muted); font-family: var(--mono); margin-bottom: 2px; }
  .asset-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 5px 6px;
    border-radius: 4px;
    background: var(--card);
    margin-bottom: 4px;
    font-size: 11px;
    font-family: var(--mono);
    gap: 6px;
  }
  .asset-thumb {
    width: 100%;
    max-height: 160px;
    object-fit: contain;
    border-radius: 4px;
    margin-top: 6px;
    background: #121419;
    border: 1px solid var(--border);
  }
  .chk { display: inline-flex; align-items: center; gap: 5px; font-size: 11px; color: var(--muted); cursor: pointer; }
  .muted { color: var(--muted); font-size: 11px; }
  @media (max-width: 1080px) {
    html, body { overflow: auto; }
    .app { height: auto; min-height: 100vh; }
    .grid { grid-template-columns: 1fr; }
    .col { border-right: none; border-bottom: 1px solid var(--border); max-height: none; }
  }
</style>
</head>
<body>
<div class="app">
  <header class="ribbon">
    <div class="brand">
      <span class="brand-mark" aria-hidden="true"></span>
      <span>Roblox Studio MCP</span>
      <span class="ver">v${safeVer}</span>
    </div>
    <span class="pill clickable" id="pillBridge" title="Click to refresh &amp; reconnect"><span class="dot" id="dotBridge"></span><span id="txtBridge">Bridge :${safePort}</span></span>
    <button class="small" id="btnReconnectAll" type="button" title="Ping Studio bridge and refresh Explorer, CLIs, Blender, assets, and history">Refresh / Reconnect</button>
    <span class="pill" id="pillBlender"><span class="dot" id="dotBlender"></span><span id="txtBlender">Blender checking</span></span>
    <span class="pill" id="pillAgents"><span class="dot ok"></span><span id="txtAgents">CLIs --</span></span>
    <span class="spacer"></span>
    <button class="small" id="btnLaunchBlenderHeader" type="button">Launch Blender</button>
    <button class="small play" id="btnPlaytest" type="button">Playtest</button>
    <button class="small danger" id="btnStopPlay" type="button">Stop</button>
  </header>

  <main class="grid">
    <!-- Left Column: Explorer + Recipes + Generated Assets -->
    <aside class="col">
      <div class="section">
        <div class="section-head">
          <span>Game Recipes</span>
          <span class="muted">10</span>
        </div>
        <div class="recipe-grid" id="recipeGrid"></div>
      </div>

      <div class="section grow">
        <div class="section-head">
          <span>Studio Explorer</span>
          <button class="small" id="btnRefreshTree" type="button">Refresh</button>
        </div>
        <div id="explorerTree" class="muted">Connect Roblox Studio plugin to inspect Explorer.</div>
      </div>

      <div class="section" style="max-height: 220px; overflow: auto;">
        <div class="section-head">
          <span>Generated Assets</span>
          <button class="small" id="btnRefreshAssets" type="button">Refresh</button>
        </div>
        <div id="assetsList" class="muted">No saved assets yet.</div>
        <img id="assetPreviewImg" class="asset-thumb" alt="Asset preview" style="display:none;">
      </div>
    </aside>

    <!-- Center Column: AI Prompt Console -->
    <section class="col col-center">
      <div class="section">
        <div class="section-head">
          <span>AI Prompt Console</span>
          <span class="muted" style="text-transform:none;font-family:var(--mono);max-width:65%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="Active workspace">workspace: ${safeWs}</span>
        </div>
        <div class="prompt-controls">
          <select id="agentSelect" aria-label="Target Agent CLI"></select>
          <input id="modelInput" class="model-input" type="text" placeholder="Model (optional)">
          <label class="chk"><input type="checkbox" id="chkContext" checked> Studio Context</label>
          <label class="chk"><input type="checkbox" id="chkDryRun"> Dry Run</label>
        </div>
        <textarea id="promptBox" class="prompt-box" placeholder="로블록스 게임 수정 또는 제작 프롬프트 입력 (Cmd/Ctrl + Enter 실행)"></textarea>
        <div class="action-row">
          <button class="primary" id="btnRunPrompt" type="button">Run Prompt</button>
          <button class="danger" id="btnCancelPrompt" type="button">Cancel</button>
          <button id="btnClearPrompt" type="button">Clear</button>
          <span class="spacer"></span>
          <span class="muted" id="ctxBadge">Context: none</span>
        </div>
        <div class="status-strip">
          <span id="jobStatus">Ready</span>
          <span id="jobMeta">port ${safePort}</span>
        </div>
      </div>

      <div class="section grow">
        <div class="section-head">
          <span>Output &amp; Logs</span>
          <button class="small" id="btnCopyLog" type="button">Copy</button>
        </div>
        <pre class="log-pane" id="outputLog">Start typing a prompt, pick a Game Recipe, or build a 3D asset on the right.</pre>
        <div id="modifiedChips" class="chips"></div>

        <div class="section-head" style="margin-top: 14px;">
          <span>Recent History</span>
          <button class="small" id="btnRefreshHistory" type="button">Refresh</button>
        </div>
        <div id="historyList" class="muted">No jobs yet.</div>
      </div>
    </section>

    <!-- Right Column: 3D Asset & Rig Studio -->
    <aside class="col">
      <div class="tabs">
        <button class="tab active" data-tab="roblox" type="button">Roblox 3D</button>
        <button class="tab" data-tab="blender" type="button">Blender 3D</button>
        <button class="tab" data-tab="rig" type="button">Rig &amp; Anim</button>
      </div>

      <!-- Tab 1: Procedural Roblox 3D Assets -->
      <div class="tab-pane active" id="tab-roblox">
        <div class="field">
          <label for="assetPresetSelect">Asset Preset (16)</label>
          <select id="assetPresetSelect"></select>
        </div>
        <div class="muted" id="assetPresetDesc" style="margin-bottom: 10px;"></div>
        <div class="field">
          <label>Material Style</label>
          <div class="style-pills" id="assetStylePills"></div>
        </div>
        <div class="row-2">
          <div class="field">
            <label for="assetNameInput">Name (optional)</label>
            <input id="assetNameInput" type="text" placeholder="HeroSword">
          </div>
          <div class="field">
            <label for="assetScaleInput">Scale</label>
            <input id="assetScaleInput" type="number" step="0.1" min="0.1" max="20" value="1">
          </div>
        </div>
        <div class="field">
          <label class="chk"><input type="checkbox" id="chkAsTool"> Build as equippable Tool (Handle)</label>
        </div>
        <div class="action-row">
          <button class="primary" id="btnAssetSpawn" type="button">Spawn in Studio</button>
          <button id="btnAssetSave" type="button">Save Luau</button>
        </div>
        <div id="assetCertBox" class="cert-box" style="display:none;"></div>
        <div id="assetLuauPreview" class="code-preview" style="display:none;"></div>
      </div>

      <!-- Tab 2: Blender 3D Asset Pipeline -->
      <div class="tab-pane" id="tab-blender">
        <div class="field">
          <label for="blenderNameInput">Asset Name</label>
          <input id="blenderNameInput" type="text" placeholder="dragon_greatsword">
        </div>
        <div class="field">
          <label for="blenderDescInput">Mesh &amp; PBR Description</label>
          <textarea id="blenderDescInput" rows="4" style="width:100%;" placeholder="판타지 드래곤 대검, 흑철 날과 룬 발광 홈, Roblox 게임용 로우/미드 폴리"></textarea>
        </div>
        <div class="row-2">
          <div class="field">
            <label for="blenderFormatSelect">Export Format</label>
            <select id="blenderFormatSelect">
              <option value="glb">GLB (PBR)</option>
              <option value="fbx">FBX (Studio Rig)</option>
            </select>
          </div>
          <div class="field">
            <label for="blenderStyleSelect">Style</label>
            <select id="blenderStyleSelect"></select>
          </div>
        </div>
        <div class="action-row">
          <button id="btnBlenderLaunchTab" type="button">Launch Blender</button>
          <button class="primary" id="btnBlenderBuild" type="button">Build in Blender</button>
        </div>
        <div class="cert-box" id="blenderStatusBox">Checking Blender environment...</div>
      </div>

      <!-- Tab 3: Rig & Animation -->
      <div class="tab-pane" id="tab-rig">
        <div class="field">
          <label for="rigPresetSelect">Rig Preset (6)</label>
          <select id="rigPresetSelect"></select>
        </div>
        <div class="action-row" style="margin-top:0; margin-bottom:10px;">
          <label class="chk"><input type="checkbox" id="chkRagdoll" checked> Ragdoll</label>
          <label class="chk"><input type="checkbox" id="chkIK" checked> IKControl</label>
        </div>
        <div class="field">
          <label for="animPresetSelect">Animation Preset (13)</label>
          <select id="animPresetSelect"></select>
        </div>
        <div class="action-row">
          <button class="primary" id="btnPromptRigAnim" type="button">Build &amp; Apply via AI</button>
        </div>
        <p class="muted" style="margin-top:10px; line-height:1.5;">
          Generates certified rig + CurveAnimation clips using the dual-kernel verifier and pushes them to Roblox Studio with Ctrl+Z Undo safety.
        </p>
      </div>
    </aside>
  </main>
</div>

<script>
(function() {
  const RECIPES = [
    { label: "Obby Stage", text: "점프 발판, KillBrick, Checkpoint, CollectionService 태그가 포함된 Obby 스테이지를 만들어줘" },
    { label: "Combat + Rig", text: "R15 리깅(래그돌+IK)을 만들고 combo_3hit, dash, HitboxOn 마커가 있는 전투 시스템을 구성해줘" },
    { label: "Shop + Data", text: "pcall/BindToClose 안전한 DataStore와 서버 검증 상점 RemoteEvent 시스템을 만들어줘" },
    { label: "NPC Boss", text: "패트롤, 추적, 공격 상태머신과 Animator가 있는 보스 NPC를 생성해줘" },
    { label: "UI HUD", text: "UICorner/UIStroke/UIListLayout을 쓴 깔끔한 반응형 ScreenGui HUD를 만들어줘" },
    { label: "Light + VFX", text: "Atmosphere, Bloom, SunRays 라이팅과 파티클/사운드 연출을 세팅해줘" },
    { label: "Fix Errors", text: "최근 Studio 콘솔 오류와 선택된 스크립트를 분석해서 최소 수정하고 0 오류 검증해줘" },
    { label: "Blender Mesh", text: "rust-blender-mcp로 게임용 로우폴리 판타지 대검 GLB 에셋과 4면 프리뷰를 만들어줘" },
    { label: "Monetize+Policy", text: "단일 ProcessReceipt(PurchaseId 멱등성/UpdateAsync), PolicyService 확률 공개 준수, AnalyticsService 온보딩 퍼널을 준비하고 release_audit_project로 검증해줘" },
    { label: "Ship Release", text: "release_prepare_package와 release_audit_project(strictNoPlaceholders=true)로 출시 감사하고 opencloud_publish_place(Saved dry-run)와 출시 체크리스트를 만들어줘" }
  ];

  const state = {
    assetStyle: "stylized",
    assetPresets: [],
    selectedContext: [],
    studioConnected: false,
    prevStudioConnected: null,
    prevBridgeOnline: null,
    activeJobId: null,
    pollTimer: null
  };

  function el(id) { return document.getElementById(id); }

  function mk(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  async function api(method, url, body) {
    const opts = { method, headers: {} };
    if (body !== undefined) {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body);
    }
    const res = await fetch(url, opts);
    const text = await res.text();
    let json = {};
    try { json = text ? JSON.parse(text) : {}; } catch { json = { ok: false, error: text }; }
    return { status: res.status, json };
  }

  function renderRecipes() {
    const grid = el("recipeGrid");
    grid.replaceChildren();
    for (const r of RECIPES) {
      const b = mk("button", "recipe-btn", r.label);
      b.type = "button";
      b.title = r.text;
      b.addEventListener("click", () => {
        el("promptBox").value = r.text;
        el("promptBox").focus();
      });
      grid.appendChild(b);
    }
  }

  function setupTabs() {
    const tabs = document.querySelectorAll(".tab");
    tabs.forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.getAttribute("data-tab");
        tabs.forEach((t) => t.classList.toggle("active", t === btn));
        document.querySelectorAll(".tab-pane").forEach((p) => {
          p.classList.toggle("active", p.id === "tab-" + target);
        });
      });
    });
  }

  function updateBridgePill(json, extra) {
    const dot = el("dotBridge");
    const txt = el("txtBridge");
    const opts = extra || {};
    state.studioConnected = Boolean(json && json.studioConnected);
    if (json && json.studioStale) {
      dot.className = "dot warn";
      txt.textContent = "Studio stale (click Refresh)";
    } else if (state.studioConnected) {
      dot.className = "dot ok";
      const place = (json.studioInfo && json.studioInfo.placeName) || "Studio";
      const rtt = (opts.pingOk && typeof opts.pingMs === "number") ? " (" + opts.pingMs + "ms)" : "";
      txt.textContent = "Studio: " + place + rtt;
    } else {
      dot.className = "dot warn";
      txt.textContent = "Waiting Studio (:" + ((json && json.port) || ${safePort}) + ")";
    }
  }

  async function refreshHealth() {
    try {
      const { json } = await api("GET", "/health");
      const bridgeOnline = true;
      const wasConnected = state.prevStudioConnected;
      const wasOnline = state.prevBridgeOnline;
      updateBridgePill(json);
      state.prevStudioConnected = state.studioConnected;
      state.prevBridgeOnline = bridgeOnline;
      if ((wasOnline === false && bridgeOnline) || (wasConnected === false && state.studioConnected)) {
        Promise.allSettled([refreshTree(false), refreshAgents(), refreshAssets(), refreshHistory()]);
      } else if (wasConnected === true && !state.studioConnected) {
        el("explorerTree").textContent = "Studio disconnected. Click MCP Connect or Refresh in Roblox Studio, then click Refresh here.";
      }
      return json;
    } catch {
      state.studioConnected = false;
      state.prevStudioConnected = false;
      state.prevBridgeOnline = false;
      el("dotBridge").className = "dot err";
      el("txtBridge").textContent = "Bridge offline";
      return null;
    }
  }

  async function reconnectAll() {
    const btn = el("btnReconnectAll");
    btn.disabled = true;
    btn.textContent = "Refreshing...";
    try {
      const { json } = await api("POST", "/bridge/refresh", { ping: true });
      updateBridgePill(json, { pingOk: json.pingOk, pingMs: json.pingMs });
      state.prevStudioConnected = state.studioConnected;
      state.prevBridgeOnline = true;
      await Promise.allSettled([
        refreshAgents(),
        refreshBlender(),
        refreshAssets(),
        refreshHistory(),
        refreshTree(false)
      ]);
      const ts = new Date().toLocaleTimeString();
      if (json.pingOk) {
        el("jobStatus").textContent = "Synced " + ts + ": Studio connected (" + json.pingMs + "ms)";
      } else if (json.studioStale) {
        el("jobStatus").textContent = "Refreshed " + ts + ": Studio stale, click Sync in plugin";
      } else {
        el("jobStatus").textContent = "Refreshed " + ts + ": bridge ready, waiting for Studio plugin";
      }
    } catch {
      state.studioConnected = false;
      el("dotBridge").className = "dot err";
      el("txtBridge").textContent = "Bridge offline";
      el("jobStatus").textContent = "Refresh failed: bridge unreachable";
    } finally {
      btn.disabled = false;
      btn.textContent = "Refresh / Reconnect";
    }
  }

  async function refreshAgents() {
    try {
      const { json } = await api("GET", "/agents");
      const sel = el("agentSelect");
      const prev = sel.value;
      sel.replaceChildren();
      const autoOpt = document.createElement("option");
      autoOpt.value = "auto";
      autoOpt.textContent = "auto (" + (json.recommendedDefault || "mcp-inbox") + ")";
      sel.appendChild(autoOpt);
      let readyCount = 0;
      for (const a of (json.agents || [])) {
        if (a.available && a.mode === "cli") readyCount++;
        const opt = document.createElement("option");
        opt.value = a.id;
        opt.textContent = (a.available ? "[READY] " : "[--] ") + a.id;
        sel.appendChild(opt);
      }
      if (prev) sel.value = prev;
      el("txtAgents").textContent = readyCount + " CLIs (+ inbox)";
    } catch {
      el("txtAgents").textContent = "CLIs unavailable";
    }
  }

  async function refreshBlender() {
    try {
      const { json } = await api("GET", "/blender/status");
      const dot = el("dotBlender");
      const txt = el("txtBlender");
      const box = el("blenderStatusBox");
      if (json.installed) {
        const running = json.runningCount || 0;
        dot.className = running > 0 ? "dot ok" : "dot warn";
        txt.textContent = running > 0 ? "Blender live (" + running + ")" : "Blender ready";
        box.className = running > 0 ? "cert-box ok" : "cert-box";
        box.textContent = "rust-blender-mcp: OK | blender: " + (json.blenderBin || "found") + " | running instances: " + running;
      } else {
        dot.className = "dot err";
        txt.textContent = "Blender missing";
        box.className = "cert-box err";
        box.textContent = "Install rust-blender-mcp and Blender 4.2+ to enable mesh generation.";
      }
    } catch (err) {
      el("txtBlender").textContent = "Blender error";
    }
  }

  async function refreshPresets() {
    const { json } = await api("GET", "/assets/presets");
    if (!json.ok) return;
    state.assetPresets = json.assetPresets || [];
    const assetSel = el("assetPresetSelect");
    assetSel.replaceChildren();
    for (const p of state.assetPresets) {
      const opt = document.createElement("option");
      opt.value = p.preset;
      opt.textContent = "[" + p.category + "] " + p.preset + " (" + p.partCount + " parts)";
      assetSel.appendChild(opt);
    }
    const updateDesc = () => {
      const found = state.assetPresets.find((x) => x.preset === assetSel.value);
      el("assetPresetDesc").textContent = found ? found.description : "";
    };
    assetSel.onchange = updateDesc;
    updateDesc();

    const pills = el("assetStylePills");
    pills.replaceChildren();
    const blStyle = el("blenderStyleSelect");
    blStyle.replaceChildren();
    for (const s of (json.assetStyles || [])) {
      const b = mk("button", "small" + (s === state.assetStyle ? " active" : ""), s);
      b.type = "button";
      b.addEventListener("click", () => {
        state.assetStyle = s;
        pills.querySelectorAll("button").forEach((x) => x.classList.toggle("active", x.textContent === s));
      });
      pills.appendChild(b);
      const o = document.createElement("option");
      o.value = s;
      o.textContent = s;
      blStyle.appendChild(o);
    }

    const rigSel = el("rigPresetSelect");
    rigSel.replaceChildren();
    for (const r of (json.rigPresets || [])) {
      const o = document.createElement("option");
      o.value = r.preset;
      o.textContent = r.preset + " (" + r.rigType + ")";
      rigSel.appendChild(o);
    }

    const animSel = el("animPresetSelect");
    animSel.replaceChildren();
    for (const a of (json.animPresets || [])) {
      const o = document.createElement("option");
      o.value = a.preset;
      o.textContent = a.preset + " (" + a.duration + "s" + (a.loop ? ", loop" : "") + ")";
      animSel.appendChild(o);
    }
  }

  function renderTreeNode(container, node, depth) {
    if (!node) return;
    const row = mk("div", "tree-node");
    row.style.paddingLeft = (6 + depth * 12) + "px";
    const icon = node.isScript ? "[S]" : (node.className === "Model" ? "[M]" : "[+]");
    row.appendChild(mk("span", "", icon + " " + node.name));
    row.appendChild(mk("span", "tree-cls", node.className));
    row.title = node.path;
    row.addEventListener("click", () => {
      const exists = state.selectedContext.some((x) => x.path === node.path);
      if (!exists) {
        state.selectedContext.push({ name: node.name, className: node.className, path: node.path });
        el("ctxBadge").textContent = "Context: " + state.selectedContext.length + " instance(s)";
      }
      api("POST", "/relay/command", { action: "selection", params: { action: "set", paths: [node.path] } }).catch(() => {});
    });
    container.appendChild(row);
    if (Array.isArray(node.children)) {
      for (const ch of node.children.slice(0, 60)) {
        renderTreeNode(container, ch, depth + 1);
      }
    }
  }

  async function refreshTree(force) {
    const box = el("explorerTree");
    if (!force && !state.studioConnected) {
      box.textContent = "Connect Roblox Studio plugin to inspect Explorer.";
      return;
    }
    try {
      const { json } = await api("POST", "/relay/command", { action: "get_tree", params: { path: "game", depth: 2 } });
      if (!json.ok || !json.data) {
        box.textContent = json.error || "Studio plugin not connected yet.";
        return;
      }
      box.replaceChildren();
      renderTreeNode(box, json.data, 0);
    } catch {
      box.textContent = "Unable to query Studio Explorer.";
    }
  }

  async function refreshAssets() {
    const box = el("assetsList");
    const { json } = await api("GET", "/assets");
    if (!json.ok || !Array.isArray(json.files) || json.files.length === 0) {
      box.textContent = "No saved assets yet.";
      return;
    }
    box.replaceChildren();
    for (const f of json.files) {
      const row = mk("div", "asset-item");
      const nameSpan = mk("span", "", f.name);
      nameSpan.style.overflow = "hidden";
      nameSpan.style.textOverflow = "ellipsis";
      row.appendChild(nameSpan);
      const btn = mk("button", "small", f.isImage ? "View" : "Open");
      btn.type = "button";
      btn.addEventListener("click", async () => {
        const url = "/assets/file?name=" + encodeURIComponent(f.name);
        if (f.isImage) {
          const img = el("assetPreviewImg");
          img.src = url;
          img.style.display = "block";
        } else {
          const resp = await fetch(url);
          const txt = await resp.text();
          el("outputLog").textContent = txt.slice(0, 12000);
        }
      });
      row.appendChild(btn);
      box.appendChild(row);
    }
  }

  function renderModifiedChips(paths) {
    const box = el("modifiedChips");
    box.replaceChildren();
    for (const p of (paths || [])) {
      const chip = mk("button", "chip", p);
      chip.type = "button";
      chip.title = "Click to select in Roblox Studio";
      chip.addEventListener("click", async () => {
        await api("POST", "/relay/command", { action: "selection", params: { action: "set", paths: [p] } });
      });
      box.appendChild(chip);
    }
  }

  async function refreshHistory() {
    const box = el("historyList");
    const { json } = await api("GET", "/prompt/history?limit=12");
    if (!json.ok || !Array.isArray(json.jobs) || json.jobs.length === 0) {
      box.textContent = "No jobs yet.";
      return;
    }
    box.replaceChildren();
    for (const job of json.jobs) {
      const item = mk("div", "history-item");
      const meta = mk("div", "history-meta");
      meta.appendChild(mk("span", "", "[" + job.agent + "] " + job.status));
      meta.appendChild(mk("span", "", job.workflow || ""));
      item.appendChild(meta);
      item.appendChild(mk("div", "", String(job.prompt || "").slice(0, 80)));
      item.addEventListener("click", () => {
        el("promptBox").value = job.prompt || "";
        const lines = (job.logs || []).slice();
        if (job.reply) lines.push("---", job.reply);
        el("outputLog").textContent = lines.join("\\n") || "(empty)";
        renderModifiedChips(job.modifiedPaths || []);
        el("jobStatus").textContent = "[" + job.agent + "] " + job.status;
      });
      box.appendChild(item);
    }
  }

  function stopPolling() {
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  }

  function startPolling(jobId) {
    stopPolling();
    state.activeJobId = jobId;
    state.pollTimer = setInterval(async () => {
      const { json } = await api("GET", "/prompt/status?id=" + encodeURIComponent(jobId));
      if (!json.ok || !json.job) return;
      const job = json.job;
      const secs = Math.floor((job.durationMs || 0) / 1000);
      el("jobStatus").textContent = "[" + job.agent + "] " + job.status + " (" + secs + "s)";
      el("jobMeta").textContent = "workflow=" + (job.workflow || "auto");
      const lines = (job.logs || []).slice();
      if (job.reply) lines.push("---", job.reply);
      el("outputLog").textContent = lines.join("\\n") || "Running...";
      renderModifiedChips(job.modifiedPaths || []);
      if (["completed", "failed", "cancelled"].includes(job.status)) {
        stopPolling();
        state.activeJobId = null;
        refreshHistory();
        refreshAssets();
      }
    }, 800);
  }

  async function runPrompt(overridePrompt, overrideAgent) {
    const prompt = (overridePrompt !== undefined ? overridePrompt : el("promptBox").value).trim();
    if (!prompt) {
      el("jobStatus").textContent = "Enter a prompt first.";
      return;
    }
    const payload = {
      prompt,
      agent: overrideAgent || el("agentSelect").value || "auto",
      model: el("modelInput").value.trim() || null,
      dryRun: el("chkDryRun").checked,
      context: el("chkContext").checked ? { selection: state.selectedContext } : {}
    };
    el("jobStatus").textContent = "Submitting to " + payload.agent + "...";
    el("outputLog").textContent = "Dispatching prompt...";
    const { json } = await api("POST", "/prompt", payload);
    if (!json.ok) {
      el("jobStatus").textContent = "Error";
      el("outputLog").textContent = json.error || JSON.stringify(json, null, 2);
      return;
    }
    if (json.dryRun) {
      el("jobStatus").textContent = "Dry run (" + json.agent + ")";
      el("outputLog").textContent = JSON.stringify(json, null, 2);
      return;
    }
    if (json.job && json.job.id) {
      el("jobStatus").textContent = "[" + json.job.agent + "] " + json.job.status;
      startPolling(json.job.id);
      refreshHistory();
    }
  }

  async function generateRobloxAsset(applyToStudio) {
    const payload = {
      engine: "roblox",
      preset: el("assetPresetSelect").value,
      style: state.assetStyle,
      name: el("assetNameInput").value.trim() || null,
      scale: Number(el("assetScaleInput").value) || 1,
      asTool: el("chkAsTool").checked,
      applyToStudio,
      saveToWorkspace: true
    };
    const box = el("assetCertBox");
    box.style.display = "block";
    box.className = "cert-box";
    box.textContent = "Generating & certifying asset...";
    const { json } = await api("POST", "/asset/generate", payload);
    const cert = json.certificate || {};
    if (json.ok) {
      box.className = "cert-box ok";
      const stats = json.stats || {};
      box.textContent = cert.status + " | parts=" + (stats.partCount || 0) + " welds=" + (stats.weldCount || 0) + " joints=" + (stats.jointCount || 0) + " groundErr=" + (cert.groundError ?? 0) + (json.savedFile ? " | saved " + json.savedFile.path : "");
      if (json.studioResult && !json.studioResult.ok) {
        box.className = "cert-box err";
        box.textContent += " | Studio: " + json.studioResult.error;
      }
      refreshAssets();
    } else {
      box.className = "cert-box err";
      box.textContent = json.error || "Asset generation failed.";
    }
    if (json.luauBuilder) {
      const prev = el("assetLuauPreview");
      prev.style.display = "block";
      prev.textContent = json.luauBuilder;
    }
  }

  async function buildInBlender() {
    const name = el("blenderNameInput").value.trim() || "hero_asset";
    const description = el("blenderDescInput").value.trim() || name;
    const payload = {
      engine: "blender",
      name,
      description,
      style: el("blenderStyleSelect").value || "stylized",
      format: el("blenderFormatSelect").value || "glb",
      agent: el("agentSelect").value || "auto",
      dryRun: el("chkDryRun").checked
    };
    const { json } = await api("POST", "/asset/generate", payload);
    if (!json.ok) {
      el("outputLog").textContent = json.error || "Blender dispatch failed.";
      return;
    }
    if (json.dryRun) {
      el("jobStatus").textContent = "Blender dry run";
      el("outputLog").textContent = json.blenderBrief ? json.blenderBrief.prompt : JSON.stringify(json, null, 2);
      return;
    }
    if (json.job && json.job.id) {
      el("jobStatus").textContent = "[blender/" + json.job.agent + "] " + json.job.status;
      startPolling(json.job.id);
      refreshHistory();
    }
  }

  async function launchBlender() {
    const { json } = await api("POST", "/blender/launch", {});
    el("jobStatus").textContent = json.ok ? "Blender launched (pid " + json.pid + ")" : ("Blender launch failed: " + (json.error || ""));
    setTimeout(refreshBlender, 1500);
  }

  el("btnRunPrompt").addEventListener("click", () => runPrompt());
  el("promptBox").addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      runPrompt();
    }
  });
  el("btnCancelPrompt").addEventListener("click", async () => {
    stopPolling();
    if (state.activeJobId) {
      await api("POST", "/prompt/cancel", { id: state.activeJobId });
      state.activeJobId = null;
      el("jobStatus").textContent = "Cancelled";
      refreshHistory();
    }
  });
  el("btnClearPrompt").addEventListener("click", () => {
    el("promptBox").value = "";
    el("outputLog").textContent = "Cleared.";
    renderModifiedChips([]);
    state.selectedContext = [];
    el("ctxBadge").textContent = "Context: none";
  });
  el("btnCopyLog").addEventListener("click", () => {
    navigator.clipboard && navigator.clipboard.writeText(el("outputLog").textContent || "");
  });
  el("btnRefreshTree").addEventListener("click", () => refreshTree(true));
  el("btnReconnectAll").addEventListener("click", reconnectAll);
  el("pillBridge").addEventListener("click", reconnectAll);
  window.addEventListener("focus", () => { refreshHealth(); });
  el("btnRefreshAssets").addEventListener("click", refreshAssets);
  el("btnRefreshHistory").addEventListener("click", refreshHistory);
  el("btnAssetSpawn").addEventListener("click", () => generateRobloxAsset(true));
  el("btnAssetSave").addEventListener("click", () => generateRobloxAsset(false));
  el("btnBlenderBuild").addEventListener("click", buildInBlender);
  el("btnBlenderLaunchTab").addEventListener("click", launchBlender);
  el("btnLaunchBlenderHeader").addEventListener("click", launchBlender);
  el("btnPlaytest").addEventListener("click", async () => {
    const { json } = await api("POST", "/relay/command", { action: "playtest", params: { action: "start_play" } });
    el("jobStatus").textContent = json.ok ? "Playtest requested" : (json.error || "Playtest failed");
  });
  el("btnStopPlay").addEventListener("click", async () => {
    const { json } = await api("POST", "/relay/command", { action: "playtest", params: { action: "stop" } });
    el("jobStatus").textContent = json.ok ? "Stop requested" : (json.error || "Stop failed");
  });
  el("btnPromptRigAnim").addEventListener("click", () => {
    const rig = el("rigPresetSelect").value || "r15";
    const anim = el("animPresetSelect").value || "walk";
    const rag = el("chkRagdoll").checked;
    const ik = el("chkIK").checked;
    runPrompt(rig + " 리깅(ragdoll=" + rag + ", ik=" + ik + ")을 rig_build_blueprint/rig_verify로 만들고 " + anim + " 애니메이션을 anim_generate/anim_verify 후 Studio에 적용 및 프리뷰해줘");
  });

  renderRecipes();
  setupTabs();
  refreshHealth().then(() => refreshTree(false));
  refreshAgents();
  refreshBlender();
  refreshPresets();
  refreshAssets();
  refreshHistory();
  setInterval(refreshHealth, 3000);
  setInterval(refreshBlender, 10000);
})();
</script>
</body>
</html>`;
}

module.exports = {
  renderStudioGuiHtml,
};
