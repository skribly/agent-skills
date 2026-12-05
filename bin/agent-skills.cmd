@echo off
rem agent-skills launcher for Windows (cmd and PowerShell).
setlocal
set NoDefaultCurrentDirectoryInExePath=1
where node >nul 2>nul
if errorlevel 1 (
  echo agent-skills: Node.js 20+ is required ^(https://nodejs.org^) 1>&2
  exit /b 1
)
node "%~dp0..\cli\agent-skills.mjs" %*
