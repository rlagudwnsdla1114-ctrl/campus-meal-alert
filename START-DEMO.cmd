@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 24.12 or later from https://nodejs.org then run again.
  pause
  exit /b 1
)
if not exist "node_modules\tsx" (
  call npm ci
  if errorlevel 1 goto failed
)
if not exist "ai-recommendation\node_modules\@google\genai" (
  call npm --prefix ai-recommendation ci
  if errorlevel 1 goto failed
)
set PORT=3100
echo Open http://localhost:3100 after the server starts.
echo Keep this window open. Press Ctrl+C to stop.
call npm run demo
if errorlevel 1 goto failed
exit /b 0
:failed
echo Demo could not start. Read the error above and docs/DEMO_GUIDE.md.
pause
exit /b 1
