<div align="center">

# Roblox Studio MCP Server v3.1

**100% 무료 · 외부 의존성 0개 · API 키 불필요 · 게임 · 리깅 · 애니메이션 · AI 프롬프트 창 · Rust Blender MCP 연동**

[![Version](https://img.shields.io/badge/version-3.1.0-0969DA?style=flat-square)](./package.json)
[![Node](https://img.shields.io/badge/node-%3E%3D18.0.0-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![Dependencies](https://img.shields.io/badge/dependencies-0-2ea44f?style=flat-square)](./package.json)
[![MCP Protocol](https://img.shields.io/badge/MCP-2025--11--25-6f42c1?style=flat-square)](https://modelcontextprotocol.io)
[![Tools](https://img.shields.io/badge/tools-52-007ec6?style=flat-square)](#도구-카탈로그-52개)
[![Harnesses](https://img.shields.io/badge/harnesses-19-orange?style=flat-square)](#지원-코딩-에이전트-하네스-19종)
[![Blender Companion](https://img.shields.io/badge/3D%20assets-rust--blender--mcp-EA7600?style=flat-square&logo=blender&logoColor=white)](https://github.com/EL4CTEO/rust-blender-mcp)
[![License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](./package.json)

외부 npm 패키지 설치 없이 즉시 실행되는 Roblox Studio MCP 서버입니다.  
**수학 기반 리깅/IK/애니메이션 커널**, **SHA-256 형식 검증 인증서**, **Studio 내장 `AI Prompt` 창**, **8종 Agent CLI 디스패처**, **Primary/Relay 공유 브리지**, 그리고 3D 에셋 제작용 **`EL4CTEO/rust-blender-mcp` 동반 연동**을 한 번에 제공합니다.

[빠른 시작](#30초-빠른-시작) · [아키텍처](#시스템-아키텍처) · [Rust Blender MCP 권장](#3d-에셋-제작-권장-rust-blender-mcp) · [AI Prompt 창](#studio-내장-ai-prompt-창--멀티-agent-cli) · [도구 52개](#도구-카탈로그-52개)

</div>

---

## 시스템 아키텍처

```mermaid
flowchart TB
  subgraph Studio["Roblox Studio (plugin/RobloxStudioMCP.lua v3.1)"]
    UI["AI Prompt DockWidget (에이전트 선택 · 프리셋 · 실시간 로그)"]
    LIVE["Explorer · Script · Rig · Animation · VFX · Terrain · UI (Atomic Undo)"]
  end

  subgraph Bridge["공유 로컬 브리지 (127.0.0.1:38890)"]
    PRI["Primary Bridge (HTTP long-poll + CSRF Guard)"]
    REL["Relay Clients (다중 IDE/CLI 자동 합류)"]
    KERN["Shared Kernel (math-kernel · rigging · animation · formal-verifier · luau-lexer)"]
  end

  subgraph Agents["프롬프트 CLI & 19종 에이전트 하네스"]
    CLI["claude · agy · cursor · codex · gemini · opencode · omk · pi · mcp-inbox"]
  end

  subgraph Assets["권장 3D 에셋 동반 MCP"]
    BLD["EL4CTEO/rust-blender-mcp (Blender 4.2+/5.x · --exec off)"]
  end

  UI -->|"POST /prompt (Context + Errors)"| PRI
  PRI <-->|"GET /poll · POST /result"| LIVE
  REL <-->|"POST /relay/command"| PRI
  PRI -->|"shell: false"| CLI
  CLI <-->|"MCP stdio"| REL
  CLI <-->|"MCP stdio"| BLD
  PRI --- KERN
```

---

## 30초 빠른 시작

```bash
# 1) 감지된 모든 에이전트 하네스 + Roblox Studio 플러그인 한 번에 등록
npm run setup:all

# 2) Roblox Studio MCP + Rust Blender MCP (3D 에셋 동반) 동시 등록 (추천)
npm run setup:blender

# 3) Roblox Studio + Rust Blender MCP + AdaptOrch 전체 동시 등록
npm run setup:full

# 4) Studio 내장 AI Prompt 창용 공유 브리지 데몬 실행
npm run bridge

# 5) 터미널에서 프롬프트로 바로 수정 (dry-run으로 실행 인자 미리 확인)
npm run agents
node index.js --prompt "R15 리깅하고 3연타 콤보 애니메이션 만들어줘" --agent auto --dry-run

# 6) 읽기 전용 Inspector 모드 & 자가 진단
npm run start:readonly
npm run doctor
```

---

## 3D 에셋 제작 권장: Rust Blender MCP

스크립트·리깅·애니메이션·게임 로직은 **`roblox-studio-mcp`**가 전담하고, 커스텀 **메쉬 모델링 · UV 언랩 · PBR 텍스처 · 3D 프롭/캐릭터 에셋 제작**에는 키리스·오픈소스 **[`EL4CTEO/rust-blender-mcp`](https://github.com/EL4CTEO/rust-blender-mcp)**(Apache-2.0)를 함께 사용하는 것을 권장합니다.

```mermaid
flowchart LR
  M["Blender Modeling (mesh_edit · nodes)"] --> QA["Game QA (check profile=game)"]
  QA --> LOOK["4-Angle Visual Check (look)"]
  LOOK --> EXP["Export FBX / GLB (export)"]
  EXP --> IMP["Roblox 3D Importer (MeshPart · Bone · SurfaceAppearance)"]
  IMP --> RIG["rig_build_blueprint · rig_verify (C0/C1 폐합)"]
  RIG --> ANIM["anim_generate · CurveAnimation · retarget"]
  ANIM --> CERT["certify_artifact (SHA-256 인증서)"]
  CERT --> PLAY["studio_playtest · console_output"]
```

### 왜 `rust-blender-mcp`인가

| 항목 | `EL4CTEO/rust-blender-mcp` 강점 |
| --- | --- |
| **성능** | 순수 Rust 네이티브 MCP 서버로 Python 전용 브리지 대비 빠른 기동과 저지연 도구 호출 |
| **배치 트랜잭션** | 21개 이상의 타입화된 도구(`mesh_edit`, `nodes`, `check`, `look`, `export`) 및 단일 Undo 배치 실행 |
| **게임 QA 게이트** | `check(profile=game)`으로 폴리곤/노멀/UV/매니폴드 사전 검증 후 `look` 4각도 시각 확인 |
| **안전 기본값** | `rust-blender-mcp serve --exec off`로 임의 코드 실행 차단, `127.0.0.1` 로컬 바인딩 |
| **비용/라이선스** | API 키 0개 · 100% 무료 · Apache-2.0 (Blender 4.2+ / 5.x 지원) |

### 설치 및 동시 등록

```bash
# 1) Rust Blender MCP CLI 설치 (npm 또는 cargo 중 택1)
npm install -g @el4cteo/rust-blender-mcp
# 또는: cargo install rust-blender-mcp

# 2) 설치 확인 & Blender 애드온 설치 (Blender 4.2+ 설치 시)
rust-blender-mcp --version
rust-blender-mcp install
rust-blender-mcp doctor

# 3) 감지된 모든 에이전트 하네스에 roblox-studio + blender 동시 등록
npm run setup:blender
```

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

> **참고**: `rust-blender-mcp`는 선택형 권장 동반 서버입니다. `roblox-studio-mcp` 본체는 Blender 없이도 외부 의존성 0개로 오프라인 Luau·리깅·IK·애니메이션·인증 기능을 즉시 실행합니다. `claude` CLI를 `--prompt`로 실행할 때 `rust-blender-mcp`가 설치되어 있으면 임시 `--mcp-config`에 자동으로 함께 등록됩니다.

---

## Studio 내장 `AI Prompt` 창 & 멀티 Agent CLI

Roblox Studio 툴바의 **`AI Prompt`** 버튼을 열거나 터미널에서 `npm run prompt`를 실행해 원하는 에이전트 CLI를 붙여 곧바로 게임/리깅/애니메이션을 수정합니다.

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

- **Primary / Relay 자동 전환**: `127.0.0.1:38890`이 이미 `roblox-studio-mcp` 서버로 열려 있으면 추가 MCP 클라이언트와 스폰된 CLI가 자동으로 `relay` 모드로 합류해 **하나의 Studio 연결과 Prompt Inbox**를 공유합니다(타 서비스 점유 시 `port_in_use` fail-closed).
- **컨텍스트 자동 첨부**: 선택 인스턴스(스크립트 소스 최대 4,000자, 모델 파트/조인트 수)와 최근 `LogService` 오류/경고 15건을 자동 포함합니다.
- **실행 보안**: 모든 CLI는 `shell: false`로만 호출되며 HTTP `/prompt`는 루프백 `Host`/`Origin` 검사 및 `customCommand` 무시, `--readonly` 모드 403 차단을 적용합니다.

---

## 차별성: 왜 이 로블록스 MCP인가

| 구분 | 일반 Roblox Studio MCP | **`roblox-studio-mcp` v3.1** |
| --- | --- | --- |
| 설치/의존성 | Rust 빌드 또는 다수 npm 패키지 필요 | **의존성 0개** (Node 18+ 즉시 실행, 100% 무료) |
| Studio 미연결 사용 | 대부분 연결 필수 | **오프라인 Luau · 리깅 · IK · 애니메이션 · 인증 즉시 실행** |
| 리깅/IK/애니메이션 | 기본 스크립트 작성 수준 | **6종 리그 프리셋 · 2-Bone/FABRIK/CCD IK · 13종 모션 · `CurveAnimation` · 리타기팅** |
| 검증 품질 | 단순 텍스트/문법 확인 | **실제 Luau 렉서/스코프 CFG + SHA-256 인증서(`roblox-mcp-cert/v1`)** |
| 프롬프트 창 & 다중 CLI | 단일 MCP 클라이언트 의존 | **Studio 내장 `AI Prompt` 창 + 8종 CLI 디스패처 + Primary/Relay 브리지** |
| 3D 에셋 제작 파이프라인 | 미지원 | **`EL4CTEO/rust-blender-mcp` 권장 · 원커맨드 동시 설정(`npm run setup:blender`)** |
| 에이전트 하네스 지원 | 2~4종 수동 안내 | **19종 자동 감지 및 JSON/TOML/YAML 1-커맨드 등록** |
| 안전 가드 | 일부 도구 제한 | **`--readonly`, 심볼릭 링크 차단, CSRF 차단, `stripScripts: true` 기본값** |

---

## 형식 검증 인증서 (`roblox-mcp-cert/v1`)

| 대상 | 의무 수 | 핵심 검증 항목 |
| --- | --- | --- |
| **Luau 스크립트** | 8개 | 문자 단위 렉서/중첩 보간/인라인 `if` 균형, 클라-서버 경계, 스코프별 무한 루프/RemoteEvent/`pcall`, 구형 API(`wait`/`Humanoid:LoadAnimation`/`PhysicsService`), 스텁 검출 |
| **리그 블루프린트** | 7개 | 비순환 트리, 단일 루트 도달성, `SO(3)` 직교성/`det=1`, `Motor6D`/`Bone` `C0/C1` 폐합, R15/R6 표준 스키마, 래그돌 각도 제한, `IKControl` 조상 체인 |
| **애니메이션 클립** | 6개 | 엄밀 증가 타임라인, `S^3` 단위 쿼터니언, 타깃 리그 조인트 커버리지, 루프 연속성, 최대 각속도 상한, `KeyframeMarker` 무결성 |
| **작업 DAG** | 3개 | 고유 노드 ID, 유효 간선 끝점, 3-색 DFS 사이클 증인 및 Kahn 병렬 웨이브/임계경로 |
| **번들(`bundle`)** | 통합 | 하위 인증서 전체 집계 + 전이적 `axioms` 원장 + 정규화 정렬 키 SHA-256 해시 |

---

## 도구 카탈로그 (52개)

<details>
<summary><b>오프라인 Luau · AdaptOrch 플래너 · 워크스페이스 (11개)</b></summary>

- `luau_list_templates` (18종 `--!strict` 템플릿)
- `luau_generate_script` (템플릿/커스텀 생성 + 정적 검증 + 파일/Studio 저장)
- `luau_validate_script` (렉서 + 식 인지 블록 파서 + 스코프별 보안/성능 검증)
- `roblox_api_reference` (17개 토픽: `services`, `client-server`, `task-library`, `datastore`, `tween`, `physics`, `luau-types`, `collectionservice`, `rigging`, `animation`, `curve-animation`, `ik-control`, `constraints`, `terrain-lighting`, `vfx-audio`, `ui-layout`, `blender-3d-assets`)
- `adaptorch_plan_roblox_dag` (`full_game`, `feature`, `debug`, `world_build`, `rig_and_animate`, `combat_game`, `asset_3d_pipeline` + 사이클/누락 노드 검증 및 임계경로 스케줄)
- `luau_scaffold_project` (Rojo/Argon 호환 프로젝트 생성)
- `luau_file_list`, `luau_file_read`, `luau_file_write`, `luau_file_patch`, `luau_file_search` (`realpath` 심볼릭 링크 탈출 차단)

</details>

<details>
<summary><b>인증 리깅 · IK · 애니메이션 · 번들 검증 (7개)</b></summary>

- `rig_build_blueprint` (`r15`, `r6`, `quadruped`, `winged_creature`, `mecha`, `skinned_bone`, 커스텀, 래그돌, IKControl, `--!strict` Luau 빌더)
- `rig_verify` (7개 의무 + SHA-256 인증서)
- `rig_solve_ik` (해석적 2-Bone / 제약형 FABRIK / CCD)
- `anim_generate` (13종 절차적 모션 + 커스텀, `KeyframeSequence` + `CurveAnimation` 동시 출력)
- `anim_verify` (6개 의무 + SHA-256 인증서)
- `anim_retarget` (`R15 <-> R6 <-> SkinnedBone` 쿼터니언 합성/SLERP 분할 + HipHeight 스케일)
- `certify_artifact` (`luau` / `rig` / `animation` / `dag` / `bundle`)

</details>

<details>
<summary><b>실시간 Roblox Studio 제어 · 월드 · 물리 · VFX · UI · AI Prompt (34개)</b></summary>

- **탐색/디버깅 (7개)**: `studio_status`, `studio_get_tree`, `studio_get_properties`, `studio_read_script`, `studio_search_instances`, `studio_console_output`, `studio_selection`
- **스크립트/인스턴스 편집 (11개)**: `studio_write_script`, `studio_patch_script`, `studio_edit_script_lines`, `studio_create_instance`, `studio_bulk_create`, `studio_set_properties`, `studio_mass_set_properties`, `studio_attributes`, `studio_tags`, `studio_delete_instance`, `studio_clone_move`
- **에셋/플레이테스트/동기화 (4개)**: `studio_insert_model`(기본 `stripScripts: true`), `studio_playtest`, `studio_run_luau`, `studio_sync_scripts`
- **리깅/애니메이션/월드/물리/VFX/UI (8개)**: `studio_rig_inspect`, `studio_rig_apply`, `studio_animation_apply`, `studio_animation_preview`, `studio_environment`, `studio_physics_constraints`, `studio_vfx_audio`, `studio_ui_build`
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
