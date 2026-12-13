@echo off
REM Starts the dashboard at http://localhost:8000
REM Change the password below before first use.
set ADMIN_TOKEN=change-this-password
cd backend
if not exist .venv ( python -m venv .venv && .venv\Scripts\pip install -r requirements.txt )
.venv\Scripts\uvicorn app.main:app --host 0.0.0.0 --port 8000
