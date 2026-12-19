@echo off
setlocal
cd /d "%~dp0"
set "NODE=node"
if exist "%LOCALAPPDATA%\YarshaByte\runtime\node.exe" set "NODE=%LOCALAPPDATA%\YarshaByte\runtime\node.exe"
"%NODE%" server.js %1
if errorlevel 1 pause
