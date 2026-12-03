@echo off
title LORA WhatsApp sender
chcp 65001 >nul
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1"
echo.
echo You can close this window now.
pause >nul
