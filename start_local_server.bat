@echo off
cd /d "%~dp0"
set PORT=8765
set PY=python
python --version >nul 2>nul || set PY=py
%PY% --version >nul 2>nul
if errorlevel 1 (
  echo Python was not found. Install Python and enable "Add python.exe to PATH".
  pause
  exit /b 1
)
start "YUNICO Clip Server" cmd /k %PY% -m http.server %PORT% --bind 127.0.0.1
timeout /t 2 >nul
start "" "http://127.0.0.1:%PORT%/clip.html"
exit
