import { useEffect, useState } from "react";
import { api, fmt } from "../api";
import type { Row, UploadLog, UploadResult } from "../types";

interface Props { unlocked: boolean; onChanged: () => void; version: number }

export default function UpdateData({ unlocked, onChanged, version }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [asOf, setAsOf] = useState(new Date().toISOString().slice(0, 10));
  const [mode, setMode] = useState<"merge" | "replace">("merge");
  const [preview, setPreview] = useState<UploadResult | null>(null);
  const [done, setDone] = useState<UploadResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const [rows, setRows] = useState<Row[]>([]);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [newProv, setNewProv] = useState("");
  const [saved, setSaved] = useState("");
  const [history, setHistory] = useState<UploadLog[]>([]);

  useEffect(() => {
    api.summary().then((s) => setRows(s.rows)).catch(() => undefined);
    if (unlocked) api.uploads().then(setHistory).catch(() => undefined);
  }, [unlocked, version]);

  if (!unlocked) {
    return (
      <div className="panel">
        <h2>Update data</h2>
        <p>Select <b>Unlock editing</b> at the top right and enter the admin token to upload a new export or change baselines.</p>
      </div>
    );
  }

  const run = async (dry: boolean) => {
    if (!file) return;
    if (!dry && mode === "replace" && !window.confirm("Replace removes uploaded records that are not in this file. Continue?")) return;
    setBusy(true); setErr("");
    try {
      const r = await api.upload(file, mode, asOf, dry);
      if (dry) { setPreview(r); setDone(null); }
      else { setDone(r); setPreview(null); setFile(null); onChanged(); }
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };

  const saveBaselines = async () => {
    const items = Object.entries(edits).map(([province, v]) => ({
      province, baseline: v.trim() === "" ? null : Math.max(0, Math.round(Number(v.replace(/,/g, "")))),
    }));
    if (newProv.trim()) items.push({ province: newProv.trim(), baseline: null });
    if (items.some((i) => i.baseline !== null && Number.isNaN(i.baseline))) { setErr("Baselines must be numbers."); return; }
    try {
      const s = await api.saveBaselines(items);
      setRows(s.rows); setEdits({}); setNewProv(""); setErr(""); setSaved("Baselines saved"); onChanged();
      setTimeout(() => setSaved(""), 3000);
    } catch (e) { setErr((e as Error).message); }
  };

  return (
    <main>
      <section className="panel">
        <h2>Upload a new RSBSA export</h2>
        <p className="muted">
          RSBSA has no API, so export your registrations to Excel or CSV and upload them here.
          The file needs the columns <b>rsbsa_no</b>, <b>province</b> and <b>farmer</b> (YES/NO);
          municipality, barangay, sex, fisherfolk and farmworker are used when present.
        </p>
        <div className="form-grid">
          <label>File
            <input type="file" accept=".xlsx,.xls,.csv" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setPreview(null); setDone(null); }} />
          </label>
          <label>Export taken on
            <input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} />
          </label>
        </div>
        <fieldset>
          <legend>How should this file be applied?</legend>
          <label className="radio"><input type="radio" checked={mode === "merge"} onChange={() => setMode("merge")} />
            <span><b>Add and update</b>: new RSBSA numbers are added, existing ones are updated. Best for partial exports.</span></label>
          <label className="radio"><input type="radio" checked={mode === "replace"} onChange={() => setMode("replace")} />
            <span><b>Replace uploaded data</b>: use when the file is the complete list. Records added by hand are kept.</span></label>
        </fieldset>
        <div className="actions">
          <button className="ghost" disabled={!file || busy} onClick={() => run(true)}>Preview changes</button>
          <button disabled={!file || !preview || busy} onClick={() => run(false)}>Apply upload</button>
        </div>
        {err && <p className="err">{err}</p>}
        {preview && (
          <div className="result">
            <b>Preview. Nothing is saved yet.</b>
            <ul>
              <li>{fmt(preview.rows_read)} rows read, {fmt(preview.skipped)} skipped (no RSBSA number or province), {fmt(preview.duplicates)} repeated numbers merged</li>
              <li>{fmt(preview.inserted)} new records, {fmt(preview.updated)} existing records updated{preview.removed ? `, ${fmt(preview.removed)} removed` : ""}</li>
              <li>{fmt(preview.farmers_in_file)} farmers in this file</li>
              {preview.new_provinces.length > 0 && <li>New provinces that will appear: {preview.new_provinces.join(", ")}. Check the spelling if they look wrong.</li>}
            </ul>
          </div>
        )}
        {done && <div className="result ok"><b>Upload applied.</b> {fmt(done.inserted)} added, {fmt(done.updated)} updated. The dashboard now shows data as of {done.as_of}.</div>}
      </section>

      <section className="panel">
        <h2>Baselines</h2>
        <p className="muted">Total farmers expected per province. Leave blank if a baseline is not available yet.</p>
        <table>
          <thead><tr><th>Province</th><th className="r">Baseline farmers</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.province}>
                <td>{r.province}</td>
                <td className="r">
                  <input className="num-in" inputMode="numeric" aria-label={`Baseline for ${r.province}`}
                    value={edits[r.province] ?? (r.baseline ?? "")}
                    onChange={(e) => setEdits({ ...edits, [r.province]: e.target.value })} />
                </td>
              </tr>
            ))}
            <tr>
              <td><input placeholder="Add a province or group" value={newProv} onChange={(e) => setNewProv(e.target.value)} /></td>
              <td />
            </tr>
          </tbody>
        </table>
        <div className="actions">
          <button disabled={Object.keys(edits).length === 0 && !newProv.trim()} onClick={saveBaselines}>Save baselines</button>
          {saved && <span className="ok-text">{saved}</span>}
        </div>
      </section>

      <section className="panel">
        <h2>Upload history</h2>
        {history.length === 0 ? <p className="muted">No uploads yet.</p> : (
          <div className="scroll">
            <table>
              <thead><tr><th>Uploaded</th><th>File</th><th>Data as of</th><th>Mode</th><th className="r">Rows</th><th className="r">Added</th><th className="r">Updated</th></tr></thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.id}>
                    <td>{h.uploaded_at.slice(0, 16).replace("T", " ")}</td><td>{h.filename}</td><td>{h.as_of}</td>
                    <td>{h.mode === "merge" ? "Add and update" : "Replace"}</td>
                    <td className="r">{fmt(h.rows_read)}</td><td className="r">{fmt(h.inserted)}</td><td className="r">{fmt(h.updated)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
