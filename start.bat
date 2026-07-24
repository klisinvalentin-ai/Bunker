@echo off
chcp 65001 >nul
title Bunker - Game Server
color 0A

echo.
echo  ===============================================
echo    BUNKER - Multiplayer Game Server
echo  ===============================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo  [!] Node.js not found.
    echo.
    echo  Please install Node.js from: https://nodejs.org
    echo  Then run this file again.
    echo.
    pause
    exit /b 1
)

echo  Starting server...
echo.
node "%~dp0server\index.js"

echo.
echo  Server stopped. Press any key to close this window.
pause >nul
