@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0check-gas-prices.ps1" -Test
echo.
pause
