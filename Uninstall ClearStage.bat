@echo off
title Uninstall ClearStage
rem Double-click to remove ClearStage from this PC. It asks first: remove the app only, or everything.
set "BP_SETUP=%~dp0app\setup"
echo.
echo   Opening the ClearStage uninstaller...
powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command "& ([scriptblock]::Create([IO.File]::ReadAllText($env:BP_SETUP + '\uninstall.ps1')))"
if errorlevel 1 (
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%BP_SETUP%\uninstall.ps1"
)
exit /b 0
