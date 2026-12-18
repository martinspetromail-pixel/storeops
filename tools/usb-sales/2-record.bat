@echo off
cd /d "%~dp0"
set "PYTHONPATH=%~dp0lib"
set "PLAYWRIGHT_BROWSERS_PATH=%~dp0data\browsers"
"%~dp0python\python.exe" "%~dp0sales.py" record
pause
