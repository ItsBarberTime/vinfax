@echo off
REM Double-click this file to start the website on Windows.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Get the LTS version from https://nodejs.org then run this again.
  pause
  exit /b 1
)
if not exist .env (
  copy .env.example .env >nul
  echo Created .env - open it in Notepad to add your keys.
)
if not exist node_modules (
  echo Installing, this takes about a minute...
  call npm install
)
echo.
echo Website: http://localhost:3000   (press Ctrl+C to stop)
start "" http://localhost:3000
node server.js
pause
