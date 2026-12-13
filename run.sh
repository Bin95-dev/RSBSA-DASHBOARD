#!/usr/bin/env bash
# Starts the dashboard at http://localhost:8000
export ADMIN_TOKEN="${ADMIN_TOKEN:-change-this-password}"   # set your own before first use
cd "$(dirname "$0")/backend"
[ -d .venv ] || { python3 -m venv .venv && .venv/bin/pip install -r requirements.txt; }
exec .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000
