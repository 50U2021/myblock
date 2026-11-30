@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-updater.ps1" %*
pause
