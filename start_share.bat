@echo off
chcp 65001 >nul
title UniMart CV - Chia se Web ra Internet
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start_share.ps1"
pause
