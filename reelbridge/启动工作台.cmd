@echo off
setlocal
cd /d "%~dp0"
set "REEL_PY=python"
if exist "..\.venv\Scripts\python.exe" set "REEL_PY=..\.venv\Scripts\python.exe"
if exist ".venv\Scripts\python.exe" set "REEL_PY=.venv\Scripts\python.exe"
if exist ".tools\python312\python.exe" set "REEL_PY=.tools\python312\python.exe"
set "PYTHONUTF8=1"
if "%~1"=="" (
  "%REEL_PY%" run.py --open
) else (
  "%REEL_PY%" run.py %*
)
if errorlevel 1 pause
