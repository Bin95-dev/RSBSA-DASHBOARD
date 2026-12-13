"""Reads an RSBSA export (xlsx/csv) and turns it into clean record rows."""
import io
import re

import pandas as pd

# Accepted header names for each field, after lower-casing and replacing symbols with "_".
ALIASES = {
    "rsbsa_no": ["rsbsa_no", "rsbsa_number", "rsbsa_num", "rsbsa_ref_no", "rsbsa_id", "reference_no", "ref_no"],
    "province": ["province", "province_name", "prov"],
    "municipality": ["municipality", "municipality_city", "city_municipality", "municipality_name", "city", "mun"],
    "barangay": ["barangay", "barangay_name", "brgy"],
    "sex": ["sex", "gender"],
    "farmer": ["farmer", "is_farmer"],
    "fisherfolk": ["fisherfolk", "fisher_folk", "is_fisherfolk"],
    "farmworker": ["farmworker", "farm_worker", "farmworker_laborer", "is_farmworker"],
}
REQUIRED = ["rsbsa_no", "province", "farmer"]
TRUTHY = {"yes", "y", "true", "1", "x", "t"}


class IngestError(ValueError):
    pass


def norm_col(c) -> str:
    return re.sub(r"[^a-z0-9]+", "_", str(c).strip().lower()).strip("_")


def to_flag(v) -> int:
    return 1 if str(v).strip().lower() in TRUTHY else 0


def clean(v) -> str:
    if v is None or (isinstance(v, float) and pd.isna(v)):
        return ""
    s = str(v).strip()
    return "" if s.lower() in ("nan", "none", "null") else re.sub(r"\s+", " ", s)


def norm_sex(v) -> str:
    s = clean(v).lower()
    if s.startswith("m"):
        return "Male"
    if s.startswith("f"):
        return "Female"
    return ""


def _mapping(columns) -> dict[str, str]:
    by_norm = {norm_col(c): c for c in columns}
    out = {}
    for field, names in ALIASES.items():
        for n in names:
            if n in by_norm:
                out[field] = by_norm[n]
                break
    return out


def _read(raw: bytes, filename: str) -> pd.DataFrame:
    ext = filename.lower().rsplit(".", 1)[-1]
    if ext in ("xlsx", "xlsm", "xls"):
        sheets = pd.read_excel(io.BytesIO(raw), sheet_name=None, dtype=str)
        for df in sheets.values():  # use the first sheet that has the required columns
            if all(f in _mapping(df.columns) for f in REQUIRED):
                return df
        first = next(iter(sheets.values()), pd.DataFrame())
        return first
    if ext in ("csv", "txt"):
        return pd.read_csv(io.BytesIO(raw), dtype=str, encoding_errors="replace")
    raise IngestError("Upload an .xlsx or .csv file.")


def parse_file(raw: bytes, filename: str, known_provinces: list[str]):
    """Returns (rows, stats). Raises IngestError with a plain message if columns are missing."""
    df = _read(raw, filename)
    m = _mapping(df.columns)
    missing = [f for f in REQUIRED if f not in m]
    if missing:
        raise IngestError(
            f"Missing column(s): {', '.join(missing)}. Columns found: {', '.join(map(str, df.columns)) or 'none'}."
        )

    canon = {p.lower(): p for p in known_provinces}
    rows: dict[str, dict] = {}
    skipped = 0
    for rec in df.to_dict("records"):
        rsbsa_no = clean(rec.get(m["rsbsa_no"]))
        province = clean(rec.get(m["province"]))
        if not rsbsa_no or not province:
            skipped += 1
            continue
        province = canon.get(province.lower(), province)
        rows[rsbsa_no] = {  # later duplicates in the file win
            "rsbsa_no": rsbsa_no,
            "province": province,
            "municipality": clean(rec.get(m.get("municipality", ""))),
            "barangay": clean(rec.get(m.get("barangay", ""))),
            "sex": norm_sex(rec.get(m.get("sex", ""))),
            "farmer": to_flag(rec.get(m["farmer"])),
            "fisherfolk": to_flag(rec.get(m["fisherfolk"])) if "fisherfolk" in m else 0,
            "farmworker": to_flag(rec.get(m["farmworker"])) if "farmworker" in m else 0,
        }
    stats = {
        "rows_read": len(df),
        "skipped": skipped,
        "duplicates": len(df) - skipped - len(rows),
        "columns_used": {k: str(v) for k, v in m.items()},
    }
    return list(rows.values()), stats
