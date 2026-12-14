@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0七宫陪伴桌面版"
set "QIGONG_PY=D:\desktop\Qwen 3B Q4\voice-local\.venv\Scripts\python.exe"
if not exist "%QIGONG_PY%" (
  echo 找不到语音环境 %QIGONG_PY%
  pause
  exit /b 1
)
"%QIGONG_PY%" -X utf8 -u server.py --port 8779 --open
if errorlevel 1 pause
