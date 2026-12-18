@echo off
chcp 65001 >nul
setlocal
title Moss Agent Server
cd /d "%~dp0"
echo ======================================================
echo   Moss Agent Server (DeepSeek + Qwen3-TTS)
echo   PC:    http://localhost:3456
echo   Phone: http://192.168.100.235:3456
echo   APK:   http://192.168.100.235:3456/download/Moss.apk
echo ======================================================
node server\index.mjs
pause
endlocal
