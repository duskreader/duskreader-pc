@echo off
rem Starts Duskreader for PC. Needs Java 21 or newer.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Start-DuskreaderPC.ps1" %*
if errorlevel 1 pause
