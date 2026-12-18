@echo off
chcp 65001 >nul
setlocal
title Moss Remote 5G Tunnel Launcher
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
    echo [Moss Remote] Node.js not found. Please install Node.js v18+ first.
    pause
    exit /b 1
)
echo ========================================================================
echo   Moss Remote 5G Tunnel Launcher - Starting...
echo ========================================================================
echo.
node server\scripts\start-remote-tunnel.mjs
set "EXIT_CODE=%ERRORLEVEL%"
echo.
echo [Moss Remote] Exited with code %EXIT_CODE%.
pause
endlocal & exit /b %EXIT_CODE%
