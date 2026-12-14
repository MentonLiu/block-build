@echo off
cd /d "%~dp0"
if not exist node_modules\.bin\vite.cmd (
  call npm ci
  if errorlevel 1 goto failed
)
call npm start -- --open
if not errorlevel 1 exit /b
:failed
pause
