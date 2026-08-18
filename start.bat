@echo off
REM ============================================================
REM  JobLai launcher (ASCII only - cmd parser breaks on UTF-8)
REM  Requires: Node.js 22+ (nvm path below, or edit to your own)
REM  Web UI: http://127.0.0.1:8601  |  Stop: Ctrl+C
REM ============================================================
set "NODE22=D:\Users\44162\AppData\Local\nvm\v22.20.0"
if not exist "%NODE22%\node.exe" (
  echo [ERROR] Node 22 not found: %NODE22%
  echo         Edit NODE22 in this file to your Node 22 path.
  pause & exit /b 1
)
set "PATH=%NODE22%;%PATH%"

if not exist "%~dp0config.json" (
  echo [INFO] First run: copying config.example.json -^> config.json
  copy "%~dp0config.example.json" "%~dp0config.json" >nul
)

echo [INFO] Starting JobLai job-server ...
start "" http://127.0.0.1:8601
"%NODE22%\node.exe" --experimental-sqlite "%~dp0apps\job-server\src\index.js"
pause
