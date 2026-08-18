@echo off
REM ============================================================
REM  JobLai daily task registration (ASCII only)
REM  Registers a Windows scheduled task: daily collect+enrich at 08:07
REM  Run as: double-click (admin rights may be needed)
REM  Remove : schtasks /delete /tn JobLai-Daily /f
REM ============================================================
set "NODE22=D:\Users\44162\AppData\Local\nvm\v22.20.0"
set "ROOT=%~dp0.."

schtasks /create /f /tn "JobLai-Daily" /tr "\"%NODE22%\node.exe\" --experimental-sqlite \"%ROOT%\scripts\daily.mjs\"" /sc daily /st 08:07
if errorlevel 1 (
  echo [ERROR] Register failed. Try running this file as Administrator.
) else (
  echo [OK] JobLai-Daily registered: every day 08:07 ^(built-in 0-10min random delay^)
  echo       Log: data\daily.log   Remove: schtasks /delete /tn JobLai-Daily /f
)
pause
