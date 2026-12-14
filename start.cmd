@echo off
rem Doppelklick startet COL und oeffnet den Browser.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" -OpenBrowser
pause
