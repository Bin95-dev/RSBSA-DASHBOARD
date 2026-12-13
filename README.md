# RSBSA Registration Dashboard

Python (FastAPI + SQLite) backend, TypeScript (React + Vite) frontend. One process serves both.
RSBSA has no API, so the data is updated by hand: upload an export, edit baselines, or add/edit single records.

## Run it (Windows or Linux/Mac)
1. Install Python 3.10+.
2. Open `run.bat` (Windows) or `run.sh` and **change `ADMIN_TOKEN`** to your own password.
3. Run it, then open http://localhost:8000. The built UI is already in `frontend/dist`.

Everyone who opens the page can view the dashboard. Only people who select **Unlock editing** and enter the token can change data.

## Updating the data (the manual workflow)
- **Update data → Upload**: choose the RSBSA Excel/CSV export, set the date it was exported, select **Preview changes**, then **Apply upload**.
  - *Add and update*: new RSBSA numbers are added, existing ones updated (use for partial exports).
  - *Replace uploaded data*: use when the file is the full list. Records added by hand are kept.
- **Update data → Baselines**: edit the baseline farmers per province, or add a province/group.
- **Records**: search, add, edit or delete single records.

Required columns: `rsbsa_no`, `province`, `farmer` (YES/NO). Optional: `municipality`, `barangay`, `sex`, `fisherfolk`, `farmworker`.
Common header variations (e.g. "RSBSA No.", "Municipality_city") are recognised. Province spelling is matched ignoring capitals.
Counting rule: unique `rsbsa_no` with farmer = YES. Each upload also saves a snapshot, which feeds the trend chart.

## Keeping it permanent
- All data lives in `data/rsbsa.db`. **Back it up by copying that one file.**
- To run on a server, keep `run.sh` going with a service manager (systemd, Windows Task Scheduler "at startup", or NSSM) and put HTTPS (nginx/IIS) in front of it before exposing it beyond your office network.

## Changing the UI
```
cd frontend
npm install
npm run dev      # http://localhost:5173, forwards /api to the Python server on :8000
npm run build    # rebuilds frontend/dist
```
API docs are at http://localhost:8000/docs.
