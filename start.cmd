@echo off
rem Starts the control page with the site and the editorial panel (scripts/start.mjs). Close this window to stop them all.
cd /d "%~dp0"
chcp 65001 >nul
title KKHUI
where node >nul 2>nul || (echo Node.js is not installed: https://nodejs.org/ & pause & exit /b 1)
call npm start
if errorlevel 1 pause
