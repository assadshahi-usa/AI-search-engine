@echo off
title AI search engine
cd /d "%~dp0"
where node >nul 2>nul || (echo Please install Node.js from https://nodejs.org first. & pause & exit /b 1)
if not exist node_modules call npm.cmd install
if not exist .env copy .env.example .env >nul
rem Open the page once the server has had a moment to start
start "" /min cmd /c "ping -n 3 127.0.0.1 >nul & start http://localhost:3000"
echo Keep this window open while you use the app. Close it to stop.
call npm.cmd start
pause
