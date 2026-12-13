"""SQLite storage. The database is one file (data/rsbsa.db), so backing up = copying it."""
import os
import sqlite3
from contextlib import contextmanager
from datetime import date, datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DB_PATH = Path(os.environ.get("RSBSA_DB", ROOT / "data" / "rsbsa.db"))

SCHEMA = """
CREATE TABLE IF NOT EXISTS records (
  rsbsa_no     TEXT PRIMARY KEY,
  province     TEXT NOT NULL,
  municipality TEXT NOT NULL DEFAULT '',
  barangay     TEXT NOT NULL DEFAULT '',
  sex          TEXT NOT NULL DEFAULT '',
  farmer       INTEGER NOT NULL DEFAULT 0,
  fisherfolk   INTEGER NOT NULL DEFAULT 0,
  farmworker   INTEGER NOT NULL DEFAULT 0,
  source       TEXT NOT NULL DEFAULT 'upload',
  updated_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_records_province ON records(province);
CREATE TABLE IF NOT EXISTS baselines (
  province   TEXT PRIMARY KEY,
  baseline   INTEGER,
  updated_at TEXT
);
CREATE TABLE IF NOT EXISTS uploads (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  filename    TEXT,
  uploaded_at TEXT,
  as_of       TEXT,
  mode        TEXT,
  rows_read   INTEGER,
  inserted    INTEGER,
  updated     INTEGER,
  skipped     INTEGER,
  note        TEXT
);
CREATE TABLE IF NOT EXISTS snapshots (
  day      TEXT,
  province TEXT,
  farmers  INTEGER,
  total    INTEGER,
  PRIMARY KEY (day, province)
);
"""

# Starting baselines (farmers per province). Editable later from the Update data screen.
SEED_BASELINES = [
    ("Basilan", 64810),
    ("Lanao del Sur", 116476),
    ("Maguindanao del Norte", 324042),
    ("Maguindanao del Sur", None),
    ("Sulu", 50114),
    ("Tawi-Tawi", 25561),
    ("SGA", None),
]


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def connect() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    return conn


@contextmanager
def get_db():
    conn = connect()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    with get_db() as conn:
        conn.executescript(SCHEMA)
        if conn.execute("SELECT COUNT(*) FROM baselines").fetchone()[0] == 0:
            conn.executemany(
                "INSERT INTO baselines(province, baseline, updated_at) VALUES (?,?,?)",
                [(p, b, now()) for p, b in SEED_BASELINES],
            )


def take_snapshot(conn: sqlite3.Connection, day: str | None = None) -> None:
    """Store today's (or the data's as-of) counts per province so the trend chart has history."""
    day = day or date.today().isoformat()
    conn.execute("DELETE FROM snapshots WHERE day = ?", (day,))
    conn.execute(
        "INSERT INTO snapshots(day, province, farmers, total) "
        "SELECT ?, province, SUM(farmer), COUNT(*) FROM records GROUP BY province",
        (day,),
    )
