@echo off
setlocal EnableDelayedExpansion
REM ============================================================
REM  JobLai one-click installer (Windows, ASCII only)
REM  What it does: check Node22 -> config -> deploy DSH plugin
REM               -> optional DSH pull -> start everything
REM  Re-run safe: every step is idempotent.
REM ============================================================
cd /d "%~dp0"
echo ============================================
echo   JobLai installer  (job-hunting companion)
echo ============================================

REM ---- 1. Node 22 ----
set "NODE22="
where node >nul 2>&1 && for /f "tokens=*" %%v in ('node --version') do set "NV=%%v"
if defined NV set "NV22=%NV:~1,2%"
if "%NV22%"=="22" set "NODE22=node"
if not defined NODE22 (
  if exist "D:\Users\%USERNAME%\AppData\Local\nvm\v22.20.0\node.exe" set "NODE22=D:\Users\%USERNAME%\AppData\Local\nvm\v22.20.0\node.exe"
)
if not defined NODE22 (
  if exist "%LOCALAPPDATA%\nvm" for /d %%d in ("%LOCALAPPDATA%\nvm\v22*") do if not defined NODE22 set "NODE22=%%d\node.exe"
)
if not defined NODE22 (
  echo [MISS] Node.js 22 not found.
  echo   Install it first (pick ONE):
  echo     winget install OpenJS.NodeJS.LTS   (then re-run this script)
  echo     or https://nodejs.org/ download v22
  pause & exit /b 1
)
for /f "tokens=*" %%p in ('where node 2^>nul') do if not defined NODEDIR set "NODEDIR=%%~dpp"
echo [OK] Node: %NODE22%

REM ---- 2. config ----
if not exist config.json (
  copy config.example.json config.json >nul
  echo [OK] config.json created from example
) else (
  echo [OK] config.json already exists, keep it
)

REM ---- 3. deploy DSH UI plugin + skill + preset ----
if exist "%USERPROFILE%\.dsh" (
  xcopy /E /I /Y "apps\dsh-ui" "%USERPROFILE%\.dsh\profiles\web\node_modules\@joblai\dsh-ui" >nul 2>&1
  echo [OK] DSH dock plugin deployed
) else (
  echo [SKIP] DSH not detected - will be pulled at first run ^(LLM features need it^)
)
if not exist "%USERPROFILE%\.agents\skills\joblai" (
  xcopy /E /I /Y "skills\joblai" "%USERPROFILE%\.agents\skills\joblai" >nul
  echo [OK] joblai skill deployed ^(DSH chat control^)
)

REM ---- 4. patch DSH roster (if DSH npx cache exists) ----
if exist "%LOCALAPPDATA%\npm-cache\_npx" (
  node scripts\install-dsh-ui.mjs 2>nul && echo [OK] DSH roster patched || echo [WARN] roster patch skipped (run install-dsh-ui.mjs after first dsh web)
) else (
  echo [INFO] DSH not installed yet. After first "dsh web" run, re-run this installer to patch roster.
)

REM ---- 5. start ----
echo.
echo All set. Starting JobLai ...
start "" http://127.0.0.1:8601
"%NODE22%" --experimental-sqlite apps\job-server\src\index.js
pause
