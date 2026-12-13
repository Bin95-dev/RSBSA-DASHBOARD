"""RSBSA dashboard API. Reads are open; every change needs the admin token."""
import hmac
import io
import os
from datetime import date
from pathlib import Path

import pandas as pd
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .db import ROOT, get_db, init_db, now, take_snapshot
from .ingest import IngestError, parse_file

app = FastAPI(title="RSBSA Dashboard")
init_db()


def require_admin(x_admin_token: str = Header(default="")):
    expected = os.environ.get("ADMIN_TOKEN", "")
    if not expected:
        raise HTTPException(503, "Set the ADMIN_TOKEN environment variable to turn on data updates.")
    if not hmac.compare_digest(x_admin_token.encode(), expected.encode()):
        raise HTTPException(401, "Wrong admin token.")


admin = [Depends(require_admin)]


# ---------- dashboard ----------

def build_summary(conn):
    base = {r["province"]: r["baseline"] for r in conn.execute("SELECT province, baseline FROM baselines ORDER BY rowid")}
    agg = {
        r["province"]: r
        for r in conn.execute(
            "SELECT province, COUNT(*) total, SUM(farmer) farmers, SUM(fisherfolk) fisherfolk, "
            "SUM(farmworker) farmworkers FROM records GROUP BY province"
        )
    }
    names = list(base) + [p for p in agg if p not in base]
    rows = []
    for p in names:
        a = agg.get(p)
        farmers = int(a["farmers"] or 0) if a else 0
        b = base.get(p)
        rows.append({
            "province": p,
            "baseline": b,
            "registered": farmers,
            "total_records": int(a["total"]) if a else 0,
            "fisherfolk": int(a["fisherfolk"] or 0) if a else 0,
            "farmworkers": int(a["farmworkers"] or 0) if a else 0,
            "coverage": round(farmers / b * 100, 1) if b else None,
            "gap": (b - farmers) if b else None,
        })
    with_base = [r for r in rows if r["baseline"]]
    tb = sum(r["baseline"] for r in with_base)
    tr_cmp = sum(r["registered"] for r in with_base)
    last = conn.execute("SELECT as_of, uploaded_at FROM uploads ORDER BY id DESC LIMIT 1").fetchone()
    edited = conn.execute("SELECT MAX(updated_at) m FROM records").fetchone()["m"]
    return {
        "rows": rows,
        "totals": {
            "baseline": tb,
            "registered": sum(r["registered"] for r in rows),
            "registered_comparable": tr_cmp,
            "coverage": round(tr_cmp / tb * 100, 1) if tb else None,
            "gap": tb - tr_cmp if tb else None,
            "total_records": sum(r["total_records"] for r in rows),
            "fisherfolk": sum(r["fisherfolk"] for r in rows),
            "farmworkers": sum(r["farmworkers"] for r in rows),
        },
        "by_sex": [dict(r) for r in conn.execute(
            "SELECT CASE WHEN sex='' THEN 'Not stated' ELSE sex END sex, COUNT(*) n FROM records WHERE farmer=1 GROUP BY 1 ORDER BY n DESC")],
        "data_as_of": last["as_of"] if last and last["as_of"] else None,
        "last_upload": last["uploaded_at"] if last else None,
        "last_edit": edited,
    }


@app.get("/api/summary")
def summary():
    with get_db() as conn:
        return build_summary(conn)


@app.get("/api/province/{province}")
def province_detail(province: str):
    with get_db() as conn:
        rows = conn.execute(
            "SELECT CASE WHEN municipality='' THEN '(no municipality)' ELSE municipality END municipality, "
            "SUM(farmer) farmers, COUNT(*) total FROM records WHERE province = ? "
            "GROUP BY 1 ORDER BY farmers DESC", (province,)).fetchall()
        return [{"municipality": r["municipality"], "farmers": int(r["farmers"] or 0), "total": r["total"]} for r in rows]


@app.get("/api/trend")
def trend():
    with get_db() as conn:
        rows = conn.execute(
            "SELECT day, SUM(farmers) farmers, SUM(total) total FROM snapshots GROUP BY day ORDER BY day").fetchall()
        return [dict(r) for r in rows]


@app.get("/api/export/table1.xlsx")
def export_table1():
    with get_db() as conn:
        s = build_summary(conn)
    df = pd.DataFrame(s["rows"])[["province", "baseline", "registered", "coverage", "gap"]]
    df.columns = ["Province", "Baseline farmers", "RSBSA-registered farmers", "Coverage (%)", "Remaining to register"]
    buf = io.BytesIO()
    df.to_excel(buf, index=False, sheet_name="Table 1")
    buf.seek(0)
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="rsbsa_table1_{date.today()}.xlsx"'},
    )


# ---------- manual updates ----------

@app.get("/api/auth/check", dependencies=admin)
def auth_check():
    return {"ok": True}


class BaselineIn(BaseModel):
    province: str = Field(min_length=1)
    baseline: int | None = Field(default=None, ge=0)


@app.put("/api/baselines", dependencies=admin)
def save_baselines(items: list[BaselineIn]):
    with get_db() as conn:
        for it in items:
            conn.execute(
                "INSERT INTO baselines(province, baseline, updated_at) VALUES (?,?,?) "
                "ON CONFLICT(province) DO UPDATE SET baseline=excluded.baseline, updated_at=excluded.updated_at",
                (it.province.strip(), it.baseline, now()),
            )
        return build_summary(conn)


@app.delete("/api/baselines/{province}", dependencies=admin)
def delete_baseline(province: str):
    with get_db() as conn:
        conn.execute("DELETE FROM baselines WHERE province = ?", (province,))
    return {"ok": True}


@app.post("/api/upload", dependencies=admin)
async def upload(
    file: UploadFile = File(...),
    mode: str = Form("merge"),          # merge = add new + update existing; replace = swap all uploaded records
    as_of: str = Form(""),              # date the export was taken from RSBSA (YYYY-MM-DD)
    dry_run: bool = Form(False),        # true = preview only, nothing saved
):
    if mode not in ("merge", "replace"):
        raise HTTPException(400, "mode must be merge or replace")
    as_of = as_of or date.today().isoformat()
    try:
        date.fromisoformat(as_of)
    except ValueError:
        raise HTTPException(400, "Date must look like 2026-12-13.")
    raw = await file.read()
    with get_db() as conn:
        known = [r["province"] for r in conn.execute("SELECT province FROM baselines")]
        try:
            rows, stats = parse_file(raw, file.filename or "upload.xlsx", known)
        except IngestError as e:
            raise HTTPException(400, str(e))
        except Exception as e:
            raise HTTPException(400, f"Could not read the file: {e}")
        existing = {r["rsbsa_no"] for r in conn.execute("SELECT rsbsa_no FROM records")}
        uploaded_existing = {r["rsbsa_no"] for r in conn.execute("SELECT rsbsa_no FROM records WHERE source='upload'")}
        keys = {r["rsbsa_no"] for r in rows}
        inserted = len(keys - existing)
        updated = len(keys & existing)
        removed = len(uploaded_existing - keys) if mode == "replace" else 0
        result = {**stats, "inserted": inserted, "updated": updated, "removed": removed,
                  "farmers_in_file": sum(r["farmer"] for r in rows),
                  "new_provinces": sorted({r["province"] for r in rows} - set(known)),
                  "dry_run": dry_run, "as_of": as_of}
        if dry_run:
            return result
        ts = now()
        if mode == "replace":
            conn.execute("DELETE FROM records WHERE source='upload'")
        conn.executemany(
            "INSERT INTO records(rsbsa_no, province, municipality, barangay, sex, farmer, fisherfolk, farmworker, source, updated_at) "
            "VALUES (:rsbsa_no,:province,:municipality,:barangay,:sex,:farmer,:fisherfolk,:farmworker,'upload',:ts) "
            "ON CONFLICT(rsbsa_no) DO UPDATE SET province=excluded.province, "
            "municipality=COALESCE(NULLIF(excluded.municipality,''), records.municipality), "
            "barangay=COALESCE(NULLIF(excluded.barangay,''), records.barangay), "
            "sex=COALESCE(NULLIF(excluded.sex,''), records.sex), "
            "farmer=excluded.farmer, fisherfolk=excluded.fisherfolk, farmworker=excluded.farmworker, "
            "source='upload', updated_at=excluded.updated_at",
            [{**r, "ts": ts} for r in rows],
        )
        conn.execute(
            "INSERT INTO uploads(filename, uploaded_at, as_of, mode, rows_read, inserted, updated, skipped) VALUES (?,?,?,?,?,?,?,?)",
            (file.filename, ts, as_of, mode, stats["rows_read"], inserted, updated, stats["skipped"]),
        )
        take_snapshot(conn, as_of)
        return result


@app.get("/api/uploads", dependencies=admin)
def upload_history():
    with get_db() as conn:
        return [dict(r) for r in conn.execute("SELECT * FROM uploads ORDER BY id DESC LIMIT 50")]


class RecordIn(BaseModel):
    rsbsa_no: str = Field(min_length=1)
    province: str = Field(min_length=1)
    municipality: str = ""
    barangay: str = ""
    sex: str = ""
    farmer: bool = True
    fisherfolk: bool = False
    farmworker: bool = False


def _row(r: RecordIn):
    return {**r.model_dump(), "rsbsa_no": r.rsbsa_no.strip(), "province": r.province.strip(),
            "farmer": int(r.farmer), "fisherfolk": int(r.fisherfolk), "farmworker": int(r.farmworker), "ts": now()}


@app.get("/api/records")
def list_records(q: str = "", province: str = "", page: int = Query(1, ge=1), page_size: int = Query(25, le=200)):
    where, args = ["1=1"], []
    if q:
        where.append("(rsbsa_no LIKE ? OR municipality LIKE ? OR barangay LIKE ?)")
        args += [f"%{q}%"] * 3
    if province:
        where.append("province = ?")
        args.append(province)
    w = " AND ".join(where)
    with get_db() as conn:
        total = conn.execute(f"SELECT COUNT(*) FROM records WHERE {w}", args).fetchone()[0]
        rows = conn.execute(
            f"SELECT * FROM records WHERE {w} ORDER BY updated_at DESC, rsbsa_no LIMIT ? OFFSET ?",
            args + [page_size, (page - 1) * page_size]).fetchall()
    return {"total": total, "page": page, "page_size": page_size, "items": [dict(r) for r in rows]}


@app.post("/api/records", dependencies=admin, status_code=201)
def add_record(rec: RecordIn):
    with get_db() as conn:
        if conn.execute("SELECT 1 FROM records WHERE rsbsa_no=?", (rec.rsbsa_no.strip(),)).fetchone():
            raise HTTPException(409, "That RSBSA number is already recorded. Edit it instead.")
        conn.execute(
            "INSERT INTO records(rsbsa_no, province, municipality, barangay, sex, farmer, fisherfolk, farmworker, source, updated_at) "
            "VALUES (:rsbsa_no,:province,:municipality,:barangay,:sex,:farmer,:fisherfolk,:farmworker,'manual',:ts)", _row(rec))
        take_snapshot(conn)
    return {"ok": True}


@app.put("/api/records/{rsbsa_no}", dependencies=admin)
def edit_record(rsbsa_no: str, rec: RecordIn):
    with get_db() as conn:
        if not conn.execute("SELECT 1 FROM records WHERE rsbsa_no=?", (rsbsa_no,)).fetchone():
            raise HTTPException(404, "Record not found.")
        data = _row(rec)
        data["old"] = rsbsa_no
        conn.execute(
            "UPDATE records SET rsbsa_no=:rsbsa_no, province=:province, municipality=:municipality, barangay=:barangay, "
            "sex=:sex, farmer=:farmer, fisherfolk=:fisherfolk, farmworker=:farmworker, source='manual', updated_at=:ts "
            "WHERE rsbsa_no=:old", data)
        take_snapshot(conn)
    return {"ok": True}


@app.delete("/api/records/{rsbsa_no}", dependencies=admin)
def delete_record(rsbsa_no: str):
    with get_db() as conn:
        conn.execute("DELETE FROM records WHERE rsbsa_no=?", (rsbsa_no,))
        take_snapshot(conn)
    return {"ok": True}


# ---------- serve the built frontend (one process in production) ----------

DIST = ROOT / "frontend" / "dist"
if DIST.exists():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        f = (DIST / path).resolve()
        if path and f.is_file() and DIST in f.parents:
            return FileResponse(f)
        return FileResponse(DIST / "index.html")
