#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "[오류] Node.js(18 이상)가 설치되어 있지 않습니다."
  echo "https://nodejs.org 에서 LTS 버전을 설치한 뒤 다시 더블클릭하세요."
  if [ -t 0 ]; then
    read -r -p "엔터를 누르면 창을 닫습니다..." _
  fi
  exit 1
fi

set +e
node scripts/easy-start.js "$@"
code=$?
set -e

if [ -t 0 ]; then
  echo ""
  read -r -p "엔터를 누르면 창을 닫습니다..." _
fi
exit "$code"
