# Roblox Studio MCP Server (100% Free, All 19 Harnesses + AdaptOrch Ready)

외부 패키지 설치(`npm install`), API 키, 유료 플랜 없이 바로 실행되는 100% 무료 로블록스 스튜디오 MCP 서버입니다. GitHub 상위 1·2위 로블록스 MCP(`Roblox/studio-rust-mcp-server`, `boshyxd/robloxstudio-mcp` / `Chrrxs/robloxstudio-mcp`)의 핵심 실전 기능을 모두 제로 의존성 순수 Node.js + Luau로 재구현하고, 19종 에이전트 하네스 자동 설정과 **AdaptOrch MCP 동반 오케스트레이션**을 기본 내장했습니다.

## 30초 빠른 시작

```bash
# 1) 감지된 모든 에이전트 하네스 + Roblox Studio 플러그인 한 번에 등록
npm run setup:all

# 2) Roblox Studio MCP + AdaptOrch MCP를 함께 한 번에 등록 (추천)
npm run setup:adaptorch

# 3) 읽기 전용 Inspector 모드로 안전 실행 (쓰기/삭제 도구 숨김)
npm run start:readonly

# 4) 지원 하네스 19종 확인 및 자가 진단
npm run harnesses
npm run doctor
```

## 차별성: 왜 이 로블록스 MCP인가

| 구분 | 기존 상위 로블록스 MCP (#1/#2) | 이 프로젝트 (`roblox-studio-mcp`) |
| --- | --- | --- |
| 설치/의존성 | Rust 컴파일 또는 npm 패키지 설치 필요 | **의존성 0개** (Node 18+ 즉시 실행, 100% 무료) |
| Studio 없이 사용 | Studio 연결 필수 | **오프라인 Luau 생성·정적 보안 검증·Rojo 스캐폴드 즉시 사용** |
| 에이전트 하네스 지원 | 2~4종 일부 수동/CLI 안내 | **19종 하네스 자동 감지 + JSON/TOML/YAML 1-커맨드 등록** |
| AdaptOrch 연동 | 미지원 | **`adaptorch_plan_roblox_dag` + `--with-adaptorch` 동시 설정** |
| Inspector 읽기 전용 | 별도 패키지 설치 필요 | **`--readonly` 플래그 하나로 즉시 전환** |
| 프리모델 백도어 방지 | 일부 도구만 지원 | **`studio_insert_model` 기본 `stripScripts: true` 안전 삽입** |

## AdaptOrch MCP와 함께 편하게 쓰기

복잡한 로블록스 게임 시스템(상점 + DataStore + RemoteEvent + HUD + 맵 배치 등)을 만들 때 AdaptOrch MCP와 자연스럽게 이어집니다.

1. `npm run setup:adaptorch`로 현재 하네스에 `roblox-studio`와 `adaptorch` MCP를 한 번에 등록합니다(커스텀 명령은 `--adaptorch-cmd "..."`로 지정).
2. 에이전트에서 `adaptorch_plan_roblox_dag`를 호출하면 목표를 서버·클라·공유 모듈·검증·플레이테스트 DAG(`subtasks` + `from`/`to` `dependencies` + `prefer_ensemble_singleton: false`)와 Roblox 도구 매핑으로 자동 분해합니다.
3. 반환된 `adaptorchRouteTopologyArgs`를 `adaptorch__adaptorch_route_topology`에 그대로 넘겨 최적 실행 토폴로지(`parallel`, `sequential`, `hierarchical`, `hybrid`)를 받습니다.
4. 단계별로 Roblox Studio MCP 도구를 실행하고 `luau_validate_script` + `studio_playtest` + `studio_console_output`으로 검증합니다.

## 지원 코딩 에이전트 하네스 전체 (19종 + 범용 stdio)

`claude-code`, `claude-desktop`, `codex`, `gemini`, `opencode`, `cursor`, `vscode`, `windsurf`, `cline`, `roo-code`, `zed`, `kiro`, `antigravity`, `omk`, `pi`, `amp`, `goose`, `continue`, `trae`

- MCP 프로토콜 `2025-11-25`, `2025-06-18`, `2025-03-26`, `2024-11-05` 자동 협상
- 표준 줄바꿈 JSON-RPC와 LSP 스타일 `Content-Length:` 프레이밍 동시 지원

## 무료 제공 기능 전체 (33개 도구 + 6개 리소스 + 4개 프롬프트)

### 오프라인 Luau 스크립팅 · AdaptOrch 플래너 · 워크스페이스 (11개)

- `luau_list_templates` — `--!strict` Luau 템플릿 10종 조회
- `luau_generate_script` — 템플릿/커스텀 Script·LocalScript·ModuleScript 생성 및 파일/Studio 저장
- `luau_validate_script` — 문법, 구형 API, 클라-서버 보안 경계, DataStore `pcall`, 무한 루프 정적 검증
- `roblox_api_reference` — Roblox API 및 보안/성능 베스트 프랙티스 오프라인 조회
- `adaptorch_plan_roblox_dag` — Roblox 작업 목표를 AdaptOrch 라우팅용 DAG + 도구 매핑으로 자동 분해
- `luau_scaffold_project` — Rojo/Argon 호환 프로젝트 스캐폴딩
- `luau_file_list`, `luau_file_read`, `luau_file_write`, `luau_file_patch`, `luau_file_search`

### 실시간 Roblox Studio 제어 · 디버깅 · 대량 편집 (22개)

- 탐색/디버깅: `studio_status`, `studio_get_tree`, `studio_get_properties`, `studio_read_script`(라인 범위 지원), `studio_search_instances`, `studio_console_output`(`LogService` 실시간 캡처), `studio_selection`
- 스크립트/인스턴스 편집(모두 `Ctrl+Z` Undo 지원): `studio_write_script`, `studio_patch_script`, `studio_edit_script_lines`, `studio_create_instance`, `studio_bulk_create`, `studio_set_properties`, `studio_mass_set_properties`, `studio_attributes`, `studio_tags`, `studio_delete_instance`, `studio_clone_move`
- 에셋/플레이테스트/동기화: `studio_insert_model`(기본 `stripScripts: true`), `studio_playtest`(`get_mode`/`start_play`/`run_server`/`stop`), `studio_run_luau`, `studio_sync_scripts`

### 리소스 & 프롬프트

- 리소스: `roblox://status`, `roblox://plugin/source`, `roblox://guides/quick-start`, `roblox://guides/luau-best-practices`, `roblox://setup/harnesses`, `roblox://guides/adaptorch-workflow`
- 프롬프트: `create-roblox-script`, `debug-roblox-script`, `build-roblox-feature`, `adaptorch-roblox-workflow`

## 테스트

```bash
npm test
npm run doctor
```
