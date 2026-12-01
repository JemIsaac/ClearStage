@echo off
title Installing ClearStage
rem Double-click to install or update ClearStage. No admin rights or extra software needed.
rem ClearStage installs into your own AppData folder and keeps all its data there, so this folder can be deleted afterwards.
set "BP_SETUP=%~dp0source code\app\setup"
if not exist "%BP_SETUP%\install.ps1" set "BP_SETUP=%~dp0app\setup"
set "BP_ERR=%LOCALAPPDATA%\ClearStage\logs\install-errors.txt"
if not exist "%LOCALAPPDATA%\ClearStage\logs" mkdir "%LOCALAPPDATA%\ClearStage\logs" >nul 2>nul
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
echo   (These details are saved in %BP_ERR%)
echo.
pause
exit /b 1
:done
del "%BP_ERR%" >nul 2>nul
exit /b 0
