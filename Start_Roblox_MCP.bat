@echo off
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js 18+ is not installed.
  echo Install the LTS version from https://nodejs.org and double-click again.
  pause
  exit /b 1
)

node scripts\easy-start.js %*
set EXIT_CODE=%ERRORLEVEL%
echo.
pause
exit /b %EXIT_CODE%
