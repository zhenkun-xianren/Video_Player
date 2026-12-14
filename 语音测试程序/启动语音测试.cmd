@echo off
py -3.13 -B -c "import tkinter, winsound" >nul 2>&1
if errorlevel 1 goto no_runtime
start "" pyw -3.13 -B "%~dp0audio_test.py"
exit /b
:no_runtime
echo Python 3.13 with Tkinter is required.
pause
