@echo off
setlocal
cd /d "%~dp0"
if exist "%LOCALAPPDATA%\YarshaByte\runtime\node.exe" set "PATH=%LOCALAPPDATA%\YarshaByte\runtime;%PATH%"
".venv\Scripts\python.exe" run.py %1
if errorlevel 1 pause
