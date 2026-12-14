@echo off
setlocal
set "CHAT5_WARMUP=1"
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "D:\desktop\internship_program\Video\Video\tools\voice\start-board-service.ps1"
if errorlevel 1 pause
