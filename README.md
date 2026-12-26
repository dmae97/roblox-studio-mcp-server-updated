<div align="center">

# Roblox Studio MCP Server v3.1

[English](./README.en.md) | **한국어**

**100% 무료 · 외부 의존성 0개 · API 키 불필요 · 게임 · 리깅 · 애니메이션 · 선택형 GUI & 3D 에셋 스튜디오 · Rust Blender MCP 연동**

[![Version](https://img.shields.io/badge/version-3.1.0-0969DA?style=flat-square)](./package.json)
[![Node](https://img.shields.io/badge/node-%3E%3D18.0.0-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![Dependencies](https://img.shields.io/badge/dependencies-0-2ea44f?style=flat-square)](./package.json)
[![MCP Protocol](https://img.shields.io/badge/MCP-2025--11--25-6f42c1?style=flat-square)](https://modelcontextprotocol.io)
[![Tools](https://img.shields.io/badge/tools-54-007ec6?style=flat-square)](#도구-카탈로그-54개)
[![Assets](https://img.shields.io/badge/assets-16x5%20presets-8A2BE2?style=flat-square)](#선택형-desktop-gui--3d-에셋-스튜디오)
[![GUI](https://img.shields.io/badge/GUI-optional%20(opt--in)-2EA043?style=flat-square)](#2가지-사용-모드-헤드리스-기본-vs-선택형-gui)
[![Harnesses](https://img.shields.io/badge/harnesses-19-orange?style=flat-square)](#지원-코딩-에이전트-하네스-19종)
[![Blender Companion](https://img.shields.io/badge/3D%20assets-rust--blender--mcp-EA7600?style=flat-square&logo=blender&logoColor=white)](https://github.com/EL4CTEO/rust-blender-mcp)
[![License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](./package.json)

<br>

<img src="docs/images/npc-sword-showcase.png" alt="Certified Sword-Wielding R15 Hero NPCs rendered in Blender 5.3.1 Cycles" width="100%">

<sub>실제 <code>lib/npc-character-engine.js</code>가 생성한 검 장착 R15 NPC 3종(<b>NovaGuide</b> · <b>LyraGuardian</b> · <b>SolisKnight</b>)을 Blender 5.3.1 Cycles로 1:1 렌더링한 쇼케이스입니다. R15 본체 16파트 + <code>Motor6D</code> 15개 + <code>Massless</code> 외형/검 파츠 42개(총 58파트) + <code>WedgePart</code> 칼날 끝 + <code>BladeSlashTrail</code> + 4상태 FSM이 <code>T0_DUAL_KERNEL_PROVED</code>(8/8 의무 · <code>HipHeight</code> 오차 <code>0</code> · 다리 겹침 <code>0</code> · 3D OBB SAT 검 자가충돌 <code>0</code>)로 인증되었습니다.</sub>

<br>

<img src="docs/images/roblox-asset-showcase.png" alt="Roblox Studio MCP 3D Asset Showcase rendered in Blender 5.3.1 Cycles" width="100%">

<sub>실제 <code>asset_build_blueprint</code> (<code>lib/asset-engine.js</code>)가 생성한 7종 에셋(WatchTower · CyberPortal · LootChest · ArcaneStaff · HeroSword · CampFire · PulseBlaster)을 Blender 5.3.1 Cycles로 렌더링한 쇼케이스입니다.</sub>

<br>

[1클릭 한방 설치](#초보자-1클릭-한방-설치--스튜디오-플러그인-자동-연결) · [검 장착 NPC 쇼케이스](#검-장착-히어로-npc-novaguide--3종-스타일) · [2가지 사용 모드](#2가지-사용-모드-헤드리스-기본-vs-선택형-gui) · [30초 빠른 시작](#30초-빠른-시작) · [Desktop GUI & 에셋 스튜디오](#선택형-desktop-gui--3d-에셋-스튜디오) · [연결 & Refresh 가이드](#연결--refresh-재연결-가이드) · [Blender 3D 파이프라인](#blender-3d-에셋-파이프라인-rust-blender-mcp) · [도구 54개](#도구-카탈로그-54개)

</div>

---

## 초보자 1클릭 한방 설치 & 스튜디오 플러그인 자동 연결

**복잡한 JSON 편집이나 수동 플러그인 복사 없이 한 번만 실행하면 자동 설치·배포·연결됩니다.**

| 환경 | 한방 실행 방법 | 자동 수행 내용 |
| --- | --- | --- |
| **macOS Finder** | [`Start_Roblox_MCP.command`](./Start_Roblox_MCP.command) 더블 클릭 | 플러그인 안전 배포 → 에이전트 MCP 자동 등록 → Studio 자동 실행 및 연결 확인 |
| **Windows 탐색기** | [`Start_Roblox_MCP.bat`](./Start_Roblox_MCP.bat) 더블 클릭 | 플러그인 안전 배포 → 에이전트 MCP 자동 등록 → Studio 자동 실행 및 연결 확인 |
| **터미널 (공통)** | `node scripts/easy-start.js` | 동일 6단계 자동 온보딩(옵션: `--no-open-studio`, `--dry-run`, `--lang en`) |

1. **안전한 플러그인 자동 배포**: `~/Documents/Roblox/Plugins/RobloxStudioMCP.lua`에 모호한 구문(`;`) 분리와 Studio `0.751.0` 루프백 호환(`http://localhost:38890`)을 적용한 뒤 자동 설치·검증합니다.
2. **에이전트 클라이언트 자동 등록**: 감지된 AI 클라이언트(Claude Code/Desktop, Codex, Gemini, Antigravity, OMK, Pi 등) 사용자 설정에 [`scripts/mcp-auto-entry.js`](./scripts/mcp-auto-entry.js)(`studio_autoconnect` 포함 60개 도구)를 자동 등록합니다.
3. **무클릭 스튜디오 실행 & 연결**: StartPage에서는 로컬 플러그인이 로드되지 않는 문제를 피하기 위해 인증된 `.rbxlx` 부트스트랩 플레이스를 열어 `CONNECTED_VERIFIED` 상태까지 자동 연결합니다. 자세한 안내는 [`BEGINNER_QUICKSTART.md`](./BEGINNER_QUICKSTART.md)를 참고하세요.

---

## 검 장착 히어로 NPC (`NovaGuide` · 3종 스타일)

외부 메쉬 업로드(`rbxassetid://`) 없이도 Studio Edit/Play 모드에서 즉시 보이는 **SE(3) 에너지 검 장착 R15 NPC**입니다.

```bash
# 1) 단독 .rbxmx 번들 생성 + 이중 커널 8/8 인증 (assets/npcs/nova-guide/)
node scripts/build-npc-character.js

# 2) 연결된 Roblox Studio에 즉시 스폰 + 카메라 Focus/CFrame 정면 포커싱 + 뷰포트 가시성 검증
node scripts/build-npc-character.js --sync-studio

# 3) 스타일/이름/스케일 선택 (cyber_guide | arcane_guardian | solar_knight)
node scripts/build-npc-character.js --style arcane_guardian --name LyraGuardian --sync-studio
node scripts/build-npc-character.js --style solar_knight --name SolisKnight --sync-studio

# 4) 정량 벤치마크 (N=100, 기준 R15 대비 접지·다리 겹침·검 자가충돌 비교)
node scripts/build-npc-character.js --benchmark
```

| 항목 | 기존 기본 `r15` 리그 | 신규 검 장착 R15 NPC (`NovaGuide`) |
| --- | --- | --- |
| **파트 구성** | 회색 박스 16개 | R15 본체 16 + `Massless` 갑옷·망토·바이저·헤드폰·검 42 = **총 58파트** |
| **접지 `HipHeight` 오차 (`N=100`)** | 평균 `0.45606` studs 침하 | 평균 **`0` studs** (정확한 `HipHeight: 2.5 * scale`) |
| **다리 수직 겹침 (`N=100`)** | 최대 `1.316206` studs | 최대 **`1e-9` studs** |
| **장착 무기 / 충돌 검증** | 없음 | 10파트 SE(3) 에너지 검 + `WedgePart` 끝 + `BladeSlashTrail` (3D OBB SAT 자가충돌 **`0`**) |
| **행동 FSM & 상호작용** | 없음 | `Idle` 가드 · `Patrol` 순찰 · `Greet` 검 경례 · `Celebrate` 대각선 베기 + E 키 6초 가속 버프 |
| **배포 형식** | 메모리 블루프린트만 | 드래그앤드롭 [`assets/npcs/nova-guide/NovaGuide.rbxmx`](./assets/npcs/nova-guide/NovaGuide.rbxmx) + `--!strict` 빌더 + 인증서 |

---

## 2가지 사용 모드 (헤드리스 기본 vs 선택형 GUI)

**GUI는 완전히 선택사항입니다.** 켜고 싶은 사람만 실행합니다.

| 모드 | 실행 명령 | GUI 상태 | 적합한 사용자 |
| --- | --- | --- | --- |
| **헤드리스 MCP (기본)** | `npm start` (또는 IDE 자동 실행) | 브라우저 자동 실행 없음. Studio `AI Prompt` DockWidget도 기본 닫힘(`opt-in`). | Claude Code · Cursor · Codex · Gemini 등 에이전트 CLI에서만 쓰고 싶은 사용자 |
| **완전 헤드리스 (`--no-gui`)** | `node index.js --no-gui` (또는 `ROBLOX_NO_GUI=1`) | `/`, `/ui` 웹 엔드포인트 자체를 `404`로 비활성화 | 웹 UI 포트를 전혀 노출하고 싶지 않은 환경 |
| **Desktop Web GUI (선택)** | `npm run gui` (`node index.js --gui`) | `http://127.0.0.1:38890/ui` 3단 다크 스튜디오 창 실행 | 마우스로 에셋 제작·검증·프롬프트·Refresh 상태를 보고 싶은 사용자 |
| **Studio `AI Prompt` 창 (선택)** | Roblox Studio 툴바 **`AI Prompt`** 클릭 | 기본 닫힘. 클릭할 때만 우측에 4탭 DockWidget 오픈 | Studio 안에서 직접 프롬프트·에셋·오류 수정을 실행하고 싶은 사용자 |

- **백그라운드 연결 유지**: 플러그인의 `McpAutoConnect`가 기본 켜져 있으므로 **두 GUI 창을 모두 닫아도** 헤드리스 MCP 명령은 정상 동작합니다.

---

## 30초 빠른 시작

```bash
# 1) 감지된 에이전트 하네스 + Roblox Studio 플러그인 한 번에 등록
npm run setup:all

# 2) Roblox Studio MCP + Rust Blender MCP (3D 에셋 동반) 동시 등록 (추천)
npm run setup:blender

# 3) Roblox Studio + Rust Blender MCP + AdaptOrch 동시 등록
npm run setup:full

# 4) [선택] Desktop Prompt & 3D Asset Studio GUI 실행 (키고 싶은 사람만)
npm run gui

# 5) [선택] GUI 없이 백그라운드 브리지 데몬만 실행
npm run bridge
# 완전 차단 시: node index.js --no-gui

# 6) 터미널에서 프롬프트로 바로 수정 (dry-run 미리보기)
npm run agents
node index.js --prompt "R15 리깅하고 3연타 콤보 애니메이션 만들어줘" --agent auto --dry-run

# 7) 읽기 전용 Inspector 모드 & 자가 진단
npm run start:readonly
npm run doctor
```

---

## 선택형 Desktop GUI & 3D 에셋 스튜디오

<img src="docs/images/gui-asset-studio.png" alt="Roblox Studio MCP Desktop GUI Asset Studio" width="100%">

<sub><code>npm run gui</code> 실행 시 열리는 3단 다크 스튜디오 화면. 좌측 레시피/탐색기/생성 에셋 미리보기, 중앙 AI Prompt 콘솔, 우측 <code>Roblox 3D</code> · <code>Blender 3D</code> · <code>Rig &amp; Anim</code> 스튜디오.</sub>

### GUI로 3D 에셋 만드는 3단계

1. 우측 **`Roblox 3D`** 탭에서 **16종 절차적 프리셋**(`sword`, `axe`, `staff`, `sci_fi_blaster`, `tree`, `rock_cluster`, `house`, `tower`, `portal`, `campfire`, `chest`, `street_lamp`, `crate_barrel`, `vehicle_chassis`, `obby_stage`, `collectible_coin`) 중 하나를 고릅니다.
2. **5종 머티리얼 스타일**(`stylized`, `realistic`, `scifi`, `fantasy`, `lowpoly`), 이름, 스케일, `Tool (Handle)` 여부를 고릅니다.
3. **`Save Luau`**를 누르면 이중 커널 검증(`CERTIFIED` · `groundErr=0`) 후 `assets/generated/*.luau`가 저장되고 코드 미리보기가 표시됩니다. **`Spawn in Studio`**를 누르면 연결된 Roblox Studio 카메라 앞 지면에 즉시 생성됩니다(`Ctrl+Z` 단일 Undo 지원).

### 좌측·중앙 기능 요약

- **Game Recipes (8종)**: `Obby Stage`, `Combat + Rig`, `Shop + Data`, `NPC Boss`, `UI HUD`, `Light + VFX`, `Fix Errors`, `Blender Mesh` 원클릭 프롬프트 채우기.
- **Studio Explorer**: 연결된 Studio 트리를 탐색하고 클릭한 인스턴스를 프롬프트 컨텍스트로 즉시 첨부합니다.
- **Generated Assets**: 저장된 `.luau` 코드 열기(`Open`)와 렌더링 프리뷰 이미지(`View`)를 즉시 확인합니다.
- **AI Prompt Console**: 감지된 Agent CLI(`claude`, `agy`, `cursor`, `codex`, `gemini`, `opencode`, `omk`, `pi`, `mcp-inbox`) 중 하나를 선택해 `Cmd/Ctrl + Enter`로 실행합니다.
- **워크스페이스 표기**: 상단에는 전체 로컬 경로 대신 폴더 이름(`workspace: <folder>`)만 표시합니다.

---

## 연결 & Refresh 재연결 가이드

Studio를 나중에 열었거나 브리지를 재시작했을 때 **강제 재시작 없이 `Refresh` 한 번으로 재연결**됩니다.

### 최초 1회 연결 순서

1. `npm run setup`을 실행해 `plugin/RobloxStudioMCP.lua`를 Roblox Studio Plugins 폴더에 설치합니다.
2. Roblox Studio의 **Game Settings → Security → Allow HTTP Requests**를 켭니다.
3. Studio 상단 Plugins 툴바에서 **`MCP Connect`**(또는 필요 시 **`AI Prompt`**)를 확인합니다.

### 안 붙거나 끊겼을 때 `Refresh` 사용법

| 위치 | 버튼 | 내부 동작 |
| --- | --- | --- |
| **Desktop GUI 상단 리본** | **`Refresh / Reconnect`** (또는 좌측 `Waiting Studio` / `Studio:` 상태 배지 클릭) | `POST /bridge/refresh`로 만료 대기열 정리 및 Studio `ping` RTT(ms) 측정 후 CLI · Blender · 에셋 · 히스토리 · Explorer를 일괄 갱신 |
| **Desktop GUI 자동 동기화** | 자동 (별도 클릭 불필요) | Studio가 `false -> true`로 연결되거나 브라우저 창에 다시 포커스될 때 Explorer와 상태를 자동 새로고침 |
| **Studio `MCP Connect` 창** | **`Refresh`** | 포트 설정을 저장하고 `loopToken`을 갱신해 백오프(`0.5s -> 2.0s`)를 즉시 초기화하고 재연결 |
| **Studio `AI Prompt` 창 상단 바** | **`Sync`** | 브리지 재연결(`reconnectBridge`), CLI 목록 갱신, 작업 히스토리 재조회를 한 번에 실행 |

- **즉시 연결 해제 반영**: Studio에서 `Disconnect`를 누르거나 플러그인을 내리면 `POST /disconnect`가 전송되어 30초 대기 없이 즉시 `Waiting Studio` 상태로 전환됩니다.
- **`--readonly` 모드 호환**: 읽기 전용 `ping`은 `--readonly` 모드에서도 허용되어 상태 점검이 막히지 않습니다.
- **연결 상태 배지**: Studio 상단 텔레메트리는 실제 연결 상태(`ON` / `WAIT` / `OFF`)만 표시하며, GUI는 응답 지연 시 `Studio stale (click Refresh)`로 안내합니다.

---

## Blender 3D 에셋 파이프라인 (`rust-blender-mcp`)

<img src="docs/images/gui-blender-and-prompt.png" alt="Roblox Studio MCP Blender 3D Asset Brief Generator" width="100%">

<sub>우측 <code>Blender 3D</code> 탭에서 이름·PBR 설명·포맷(<code>GLB</code>/<code>FBX</code>)·스타일을 입력해 <code>rust-blender-mcp</code> 작업 브리프를 컴파일한 화면(Dry Run).</sub>

스크립트·리깅·애니메이션·게임 로직은 **`roblox-studio-mcp`**가 담당하고, 커스텀 **메쉬 모델링 · UV 언랩 · PBR 텍스처** 제작은 키리스·오픈소스 **[`EL4CTEO/rust-blender-mcp`](https://github.com/EL4CTEO/rust-blender-mcp)**(Apache-2.0)와 함께 사용합니다.

```mermaid
flowchart LR
  M["Blender Modeling (mesh_edit · nodes)"] --> QA["Game QA (check profile=game)"]
  QA --> LOOK["4-Angle Visual Check (look)"]
  LOOK --> EXP["Export GLB / FBX (export)"]
  EXP --> IMP["Roblox 3D Importer (MeshPart · SurfaceAppearance)"]
  IMP --> RIG["rig_build_blueprint · rig_verify (SO(3) · C0/C1)"]
  RIG --> ANIM["anim_generate · CurveAnimation · retarget"]
  ANIM --> CERT["certify_artifact (Dual-Kernel T0)"]
  CERT --> PLAY["studio_playtest · console_output"]
```

### 설치 및 실행

```bash
# 1) Rust Blender MCP CLI 설치 (npm 또는 cargo 중 택1)
npm install -g @el4cteo/rust-blender-mcp
# 또는: cargo install rust-blender-mcp

# 2) Blender 4.2+ / 5.x 애드온 설치 및 진단
rust-blender-mcp --version
rust-blender-mcp install
rust-blender-mcp doctor

# 3) 감지된 모든 에이전트 하네스에 roblox-studio + blender 동시 등록
npm run setup:blender
```

GUI에서는 **`Launch Blender`**로 Blender를 띄운 뒤 **`Blender 3D`** 탭에서 에셋 이름과 설명을 적고 **`Build in Blender`**를 누르면 `mesh_edit` → `nodes` → `check(profile="game")` → `look`(4면 프리뷰) → `export`(GLB/FBX) 작업 브리프가 선택된 Agent CLI로 전달됩니다. `Dry Run`을 켜면 실제 실행 전 브리프 전문만 확인할 수 있습니다.

<details>
<summary><b>수동 MCP JSON 설정 예시 (roblox-studio + blender 동반 구성)</b></summary>

```json
{
  "mcpServers": {
    "roblox-studio": {
      "command": "node",
      "args": ["<path-to-repo>/index.js", "--workspace", "<your-project-dir>", "--port", "38890"]
    },
    "blender": {
      "command": "rust-blender-mcp",
      "args": ["serve", "--exec", "off"]
    }
  }
}
```

</details>

> **참고**: `rust-blender-mcp`는 선택형 권장 동반 서버입니다. 본체(`roblox-studio-mcp`)는 Blender 없이도 외부 의존성 0개로 오프라인 Luau·리깅·IK·애니메이션·에셋 블루프린트·검증 기능을 바로 실행합니다.

---

## 시스템 아키텍처

```mermaid
flowchart TB
  subgraph Studio["Roblox Studio (plugin/RobloxStudioMCP.lua v3.1)"]
    CONN["MCP Connect Widget (Connect · Refresh)"]
    UI["AI Prompt & Asset Studio (Opt-In · 4 Tabs · Sync)"]
    LIVE["Explorer · Script · Rig · Anim · Asset · VFX · UI (Undo)"]
  end

  subgraph Bridge["공유 로컬 브리지 (127.0.0.1:38890)"]
    PRI["Primary Bridge (long-poll · /bridge/refresh · /disconnect · CSRF)"]
    WEB["Optional Desktop GUI (/ui · --no-gui disabled)"]
    REL["Relay Clients (다중 IDE/CLI 자동 Failover)"]
    KERN["Shared Kernel (math · rig · anim · asset · dual-kernel verifier)"]
  end

  subgraph Agents["프롬프트 CLI & 19종 에이전트 하네스"]
    CLI["claude · agy · cursor · codex · gemini · opencode · omk · pi · mcp-inbox"]
  end

  subgraph Assets["권장 3D 에셋 동반 MCP"]
    BLD["EL4CTEO/rust-blender-mcp (Blender 4.2+/5.x · --exec off)"]
  end

  CONN <-->|"GET /poll · POST /connect · /disconnect · /result"| PRI
  UI -->|"POST /prompt · /asset/generate · /verify/luau"| PRI
  WEB <--> PRI
  REL <-->|"POST /relay/command"| PRI
  PRI -->|"shell: false"| CLI
  CLI <-->|"MCP stdio"| REL
  CLI <-->|"MCP stdio"| BLD
  PRI --- KERN
```

---

## Studio 내장 `AI Prompt` 창 & 멀티 Agent CLI

Roblox Studio 툴바의 **`AI Prompt`** 버튼을 누른 사용자에게만 우측 4탭(`Prompt` | `Assets` | `Studio` | `History`) 창이 열립니다.

| 에이전트 ID | 바이너리 | 비대화형 실행 방식 | 비고 |
| --- | --- | --- | --- |
| `claude` | `claude` | `-p --mcp-config <tmp> --permission-mode acceptEdits` | `roblox-studio`(+ 설치 시 `blender`) 자동 주입, 종료 시 임시 파일 삭제 |
| `agy` | `agy` | `-p --mode accept-edits --add-dir <ws>` | Antigravity CLI 연동 |
| `cursor` | `agent` / `cursor-agent` | `-p --workspace <ws> --approve-mcps --trust --force` | Cursor 헤드리스 CLI 연동 |
| `codex` | `codex` | `-a never exec` | OpenAI Codex CLI 연동 |
| `gemini` | `gemini` | `-p --yolo` | Gemini CLI 연동 |
| `opencode` | `opencode` | `run --auto` | OpenCode CLI 연동 |
| `omk` | `omk` | `-p --no-session --mode text` | OMK CLI 연동 |
| `pi` | `pi` | `-p --no-session` | Pi Coding Agent CLI 연동 |
| `mcp-inbox` | 내장 큐 | `studio_prompt_inbox` / `studio_prompt_reply` | CLI 미설치 시에도 활성 IDE MCP 클라이언트와 즉시 협업 |

- **Primary / Relay 자동 전환**: `127.0.0.1:38890`이 이미 열려 있으면 추가 MCP 클라이언트와 CLI가 `relay` 모드로 합류해 하나의 Studio 연결을 공유합니다. Primary 종료 시 생존 Relay가 자동으로 승격합니다.
- **실행 보안**: 모든 CLI는 `shell: false`로만 호출되며 루프백 `Host`/`Origin` CSRF 차단, `--readonly` 모드 변이 액션 `403` 차단, `realpath` 심볼릭 링크 탈출 차단을 적용합니다.

---

## 알고리즘 & 이중 커널 형식 검증 (`roblox-mcp-cert/v1`)

| 영역 | 핵심 구현 및 검증 수준 |
| --- | --- |
| **이중 커널 검증** | 공유 import가 0개인 독립 검증기(`lib/independent-checker.js`) 교차 통과 시에만 `T0_DUAL_KERNEL_PROVED` 부여 |
| **리깅 & IK** | 6종 리그 프리셋, 2-Bone 해석적 IK · 제약형 FABRIK · 콘 제한 CCD · 적응형 Levenberg-Marquardt DLS(null-space pole projection) |
| **애니메이션** | 13종 모션 프리셋, 2-상태 DP 이중 분기 `SO(3)` Euler 언래핑, 해석적 3차 Hermite 오버슈트 검사, `KeyframeSequence` + `CurveAnimation`(`AnimationClipProvider` 프리뷰) + `MarkerCurve` |
| **3D 에셋 지오메트리** | 16종 × 5종 스타일, Roblox `Cylinder` 로컬 X축 규격 및 방향 반영 지지함수(`Ball`/`Cylinder`/`Block`) 지면 정밀 스냅(`groundErr < 1e-4`), `luauSourceSha256` 해시 봉인 |
| **자동 수리 (`autoRepair`)** | `certify_artifact`의 `autoRepair: true` 옵션으로 `rig` · `animation` · `asset` · `luau` 결함을 제한된 루프 내에서 자동 수리 후 재인증 |
| **Luau 정적 분석** | 문자 단위 렉서, 중첩 문자열 보간, 멀티라인 타입 별칭, 스코프별 무한 루프/RemoteEvent/`pcall`/익명·멤버 래퍼 추적 |
| **인증서 리플레이** | `luau` · `rig` · `animation` · `asset` · `dag` · `bundle` · `spec_comparator` 전 종류 자급자족 SHA-256 검증 재현 |

---

## 도구 카탈로그 (54개)

<details>
<summary><b>오프라인 Luau · 플래너 · 에셋 설계 · 워크스페이스 (12개)</b></summary>

- `luau_list_templates` (18종 `--!strict` 템플릿)
- `luau_generate_script` (템플릿/커스텀 생성 + 정적 검증 + 파일/Studio 저장)
- `luau_validate_script` (렉서 + 식 인지 블록 파서 + 스코프별 보안/성능 검증)
- `roblox_api_reference` (17개 토픽: `services`, `client-server`, `task-library`, `datastore`, `tween`, `physics`, `luau-types`, `collectionservice`, `rigging`, `animation`, `curve-animation`, `ik-control`, `constraints`, `terrain-lighting`, `vfx-audio`, `ui-layout`, `blender-3d-assets`)
- `adaptorch_plan_roblox_dag` (`full_game`, `feature`, `debug`, `world_build`, `rig_and_animate`, `combat_game`, `asset_3d_pipeline` + 사이클/누락 노드 검증 및 임계경로 스케줄)
- `asset_build_blueprint` (16종 × 5종 절차적 Roblox 3D 에셋 블루프린트 + `--!strict` 빌더 + Blender 브리프 컴파일)
- `luau_scaffold_project` (Rojo/Argon 호환 프로젝트 생성)
- `luau_file_list`, `luau_file_read`, `luau_file_write`, `luau_file_patch`, `luau_file_search` (`realpath` 심볼릭 링크 탈출 차단)

</details>

<details>
<summary><b>인증 리깅 · IK · 애니메이션 · 번들 검증 (7개)</b></summary>

- `rig_build_blueprint` (`r15`, `r6`, `quadruped`, `winged_creature`, `mecha`, `skinned_bone`, 커스텀, 래그돌, `IKControl`, `--!strict` Luau 빌더)
- `rig_verify` (이중 커널 `T0` + SHA-256 인증서)
- `rig_solve_ik` (해석적 2-Bone / 제약형 FABRIK / 콘 제한 CCD / LM 적응형 DLS)
- `anim_generate` (13종 절차적 모션 + 커스텀, `KeyframeSequence` + `CurveAnimation` 동시 출력)
- `anim_verify` (해석적 Hermite 오버슈트 + 이중 커널 `T0` + SHA-256 인증서)
- `anim_retarget` (`R15 <-> R6 <-> SkinnedBone` 쿼터니언 합성/SLERP 분할 + HipHeight 스케일)
- `certify_artifact` (`luau` / `rig` / `animation` / `asset` / `dag` / `bundle` + `autoRepair: true`)

</details>

<details>
<summary><b>실시간 Roblox Studio 제어 · 에셋 적용 · 월드 · 물리 · VFX · UI · AI Prompt (35개)</b></summary>

- **탐색/디버깅 (7개)**: `studio_status`, `studio_get_tree`, `studio_get_properties`, `studio_read_script`, `studio_search_instances`, `studio_console_output`, `studio_selection`
- **스크립트/인스턴스 편집 (11개)**: `studio_write_script`, `studio_patch_script`, `studio_edit_script_lines`, `studio_create_instance`, `studio_bulk_create`, `studio_set_properties`, `studio_mass_set_properties`, `studio_attributes`, `studio_tags`, `studio_delete_instance`, `studio_clone_move`
- **에셋/플레이테스트/동기화 (5개)**: `studio_asset_apply`(이중 커널 검증 후 지면 정밀 스냅 적용), `studio_insert_model`(기본 `stripScripts: true`), `studio_playtest`, `studio_run_luau`, `studio_sync_scripts`
- **리깅/애니메이션/월드/물리/VFX/UI (8개)**: `studio_rig_inspect`, `studio_rig_apply`, `studio_animation_apply`, `studio_animation_preview`(`AnimationClipProvider` 기반 `CurveAnimation` 지원), `studio_environment`, `studio_physics_constraints`, `studio_vfx_audio`, `studio_ui_build`
- **AI Prompt 창 & 멀티 Agent CLI (4개)**: `studio_list_agents`, `studio_prompt_run`, `studio_prompt_inbox`, `studio_prompt_reply`

</details>

### 리소스 (10개) & 프롬프트 (7개)

- **리소스**: `roblox://status`, `roblox://plugin/source`, `roblox://guides/quick-start`, `roblox://guides/luau-best-practices`, `roblox://setup/harnesses`, `roblox://guides/adaptorch-workflow`, `roblox://guides/rigging-animation`, `roblox://guides/formal-verification`, `roblox://prompts/inbox`, `roblox://guides/blender-3d-assets`
- **프롬프트**: `create-roblox-script`, `debug-roblox-script`, `build-roblox-feature`, `adaptorch-roblox-workflow`, `build-rig-and-animation`, `certify-roblox-game`, `studio-prompt-copilot`

---

## 지원 코딩 에이전트 하네스 (19종)

`claude-code` · `claude-desktop` · `codex` · `gemini` · `opencode` · `cursor` · `vscode` · `windsurf` · `cline` · `roo-code` · `zed` · `kiro` · `antigravity` · `omk` · `pi` · `amp` · `goose` · `continue` · `trae`

- MCP 프로토콜 `2025-11-25`, `2025-06-18`, `2025-03-26`, `2024-11-05` 자동 협상
- 표준 줄바꿈 JSON-RPC와 LSP 스타일 `Content-Length:` / `Content-Type:` 헤더 프레이밍 동시 지원

---

## 테스트 & 진단

```bash
npm test
npm run doctor
npm run agents
npm run harnesses
```
