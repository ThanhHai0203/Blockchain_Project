@echo off
setlocal
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  echo Chua cai moi truong Python. Xem docs\HUONG_DAN_CHAY_WEB.md
  echo Chay: python -m venv .venv
  echo Sau do: .venv\Scripts\python.exe -m pip install -r backend\requirements.txt
  pause
  exit /b 1
)
if not exist "dist\ui1.html" (
  echo Chua build giao dien. Chay npm.cmd ci va npm.cmd run build:web truoc.
  pause
  exit /b 1
)
if not exist "dist\ui2.html" (
  echo Chua build day du giao dien. Chay npm.cmd run build:web truoc.
  pause
  exit /b 1
)
set ELECTION_DEPLOYMENT=
echo Mo Ganache va deploy hop dong truoc khi bau cu.
echo Mo Chrome hoac Edge tai http://127.0.0.1:5000
echo Nhan Ctrl+C de dung web.
".venv\Scripts\python.exe" -m flask --app backend.app run --host 127.0.0.1 --port 5000
pause
