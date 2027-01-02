@echo off
rem Starts Duskreader for PC with a window that shows its log. "Duskreader PC.exe" does the same without one.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Start-DuskreaderPC.ps1" %*
if errorlevel 1 pause
