@echo off
setlocal
chcp 65001 >nul
set "QIGONG_PY=D:\desktop\Qwen 3B Q4\voice-local\.venv\Scripts\python.exe"
if exist "%QIGONG_PY%" (
    "%QIGONG_PY%" "%~dp0server.py" --open
) else (
    py -3 "%~dp0server.py" --open
)
if errorlevel 1 pause
