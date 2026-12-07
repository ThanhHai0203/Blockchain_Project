@echo off
setlocal
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  echo Python environment not found. See README.md for setup.
  echo Run: python -m venv .venv
  echo Then: .venv\Scripts\python.exe -m pip install -r backend\requirements.txt
  pause
  exit /b 1
)
if not exist "dist\ui1.html" (
  echo Web build not found. Run npm.cmd ci and npm.cmd run build:web first.
  pause
  exit /b 1
)
if not exist "dist\ui2.html" (
  echo Admin page build not found. Run npm.cmd run build:web first.
  pause
  exit /b 1
)
set ELECTION_DEPLOYMENT=
echo Open Ganache and deploy the contract before voting.
echo Open http://127.0.0.1:5000 in Chrome or Edge.
echo Press Ctrl+C to stop the server.
".venv\Scripts\python.exe" -m flask --app backend.app run --host 127.0.0.1 --port 5000
pause
