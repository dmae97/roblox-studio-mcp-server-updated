# Roblox Studio MCP 초보자 빠른 시작 가이드

터미널 명령어를 여러 번 칠 필요 없이 **한 번의 더블클릭(또는 한 줄 명령어)** 으로 플러그인 자동 설치, 브릿지 실행, Roblox Studio 자동 실행, 자동 연결까지 완료할 수 있습니다.

## 1. 한 번에 시작하기

- **macOS**: 폴더의 `Start_Roblox_MCP.command` 파일을 더블클릭합니다. (최초 1회 권한 안내가 뜨면 우클릭 -> 열기를 누르세요.)
- **Windows**: 폴더의 `Start_Roblox_MCP.bat` 파일을 더블클릭합니다.
- **터미널 (공통)**:
  ```bash
  node scripts/easy-start.js
  ```

자동으로 처리되는 6단계:
1. Node.js 18+ 환경 확인
2. Luau 구문 검증 및 안전 보정 후 Studio 플러그인(`RobloxStudioMCP.lua`) 자동 설치/업데이트
3. 설치된 AI 코딩 클라이언트(Claude, Cursor, VS Code, Codex, Gemini 등)에 `scripts/mcp-auto-entry.js` 자동 등록(`--no-install-mcp`로 건너뛰기 가능)
4. 로컬 브릿지(`127.0.0.1:38890`) 자동 실행
5. `HttpEnabled=true`, `StreamingEnabled=true`가 사전 설정된 검증 완료 `.rbxlx` 플레이스로 Roblox Studio 자동 열기
6. 라이브 핑(ping)과 `ReplicatedStorage/Shared` 트리 조회로 연결 최종 확인

## 2. AI 클라이언트 자동 등록 동작

기본 실행(`Start_Roblox_MCP.command`, `Start_Roblox_MCP.bat`, `node scripts/easy-start.js`)만으로 감지된 AI 클라이언트에 자동 진입점(`scripts/mcp-auto-entry.js`)이 등록됩니다. 기존 다른 MCP 서버 설정은 보존됩니다.

설정을 건드리지 않고 실행하려면 `--no-install-mcp`를 붙이세요.

```bash
node scripts/easy-start.js --no-install-mcp
```

이후부터는 AI 도구를 켤 때마다 플러그인이 자동으로 최신 상태로 동기화되고, `studio_autoconnect` 도구를 바로 사용할 수 있습니다. Studio까지 자동 실행하고 싶다면 `ROBLOX_AUTO_OPEN_STUDIO=1` 환경변수 또는 `--auto-open-studio` 플래그를 추가하세요.

## 3. 자주 쓰는 옵션

| 옵션 | 설명 |
| --- | --- |
| `--dry-run` | 파일을 수정하거나 Studio를 열지 않고 현재 상태만 점검 |
| `--no-install-mcp` | 감지된 AI 클라이언트 설정 파일 수정을 건너뜀 |
| `--no-open-studio` | 플러그인 설치와 브릿지만 준비하고 Studio는 직접 열기 |
| `--lang en` | 영어로 상태 메시지 출력 |
| `--json` | 자동화/검증용 JSON 출력 |

## 4. 문제 해결

- **Studio에서 플러그인이 아직 로드되지 않음**: 플러그인이 업데이트된 직후 기존 창이 열려 있다면 Studio를 한 번 닫았다가 다시 열거나 `Plugins -> Reload`를 눌러 주세요. 다음 실행부터는 자동 연결됩니다.
- **macOS `Documents` 폴더 접근 경고**: 최초 1회 시스템 설정 -> 개인정보 보호 및 보안 -> 파일 및 폴더에서 `RobloxStudio`의 `문서 폴더` 접근을 허용하세요.
- **HTTP 요청 허용 알림**: Studio에서 `127.0.0.1:38890` 요청 허용 창이 뜨면 `Allow`를 한 번만 눌러 주세요.
