@echo off
setlocal
title Delivery Website - keep this window open
cd /d "%~dp0"
rem Use installed Python, with no Codex or VS Code environment required.
where py >nul 2>nul
if not errorlevel 1 (
  py -3 "%~dp0open_website.py" %*
  if errorlevel 1 pause
  exit /b
)
where python >nul 2>nul
if not errorlevel 1 (
  python "%~dp0open_website.py" %*
  if errorlevel 1 pause
  exit /b
)
echo Install Python 3 or create a .venv in the Website-Code folder.
echo Then run: python server.py
pause
exit /b 1
