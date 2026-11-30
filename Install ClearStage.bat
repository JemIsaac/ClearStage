@echo off
title Installing ClearStage
rem Double-click to install or update ClearStage (opens the installer window). No admin rights or extra software needed.
set "BP_SETUP=%~dp0app\setup"
set "BP_ERR=%~dp0app\setup\install-errors.txt"
echo.
echo   Starting the ClearStage installer...
powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command "& ([scriptblock]::Create([IO.File]::ReadAllText($env:BP_SETUP + '\install.ps1')))" 2> "%BP_ERR%"
if errorlevel 2 goto done
if not errorlevel 1 goto done
echo.
echo   First method didn't work - trying another way...
powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%BP_SETUP%\install.ps1" 2>> "%BP_ERR%"
if errorlevel 2 goto done
if not errorlevel 1 goto done
powershell.exe -NoProfile -WindowStyle Normal -Command "exit"
echo.
echo   ------------------------------------------------------------
echo   The installer could not finish. Details:
echo.
type "%BP_ERR%"
echo   ------------------------------------------------------------
echo   (These details are saved in app\setup\install-errors.txt)
echo.
pause
exit /b 1
:done
del "%BP_ERR%" >nul 2>nul
exit /b 0
