import { useEffect, useState } from "react";
import { api, fmt } from "../api";
import type { RecordInput, RecordItem, RecordPage } from "../types";

interface Props { unlocked: boolean; onChanged: () => void; version: number }

const blank: RecordInput = {
  rsbsa_no: "", province: "", municipality: "", barangay: "", sex: "", farmer: true, fisherfolk: false, farmworker: false,
};

export default function Records({ unlocked, onChanged, version }: Props) {
  const [q, setQ] = useState("");
  const [province, setProvince] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<RecordPage | null>(null);
  const [provinces, setProvinces] = useState<string[]>([]);
  const [form, setForm] = useState<RecordInput | null>(null);
  const [editing, setEditing] = useState<string | null>(null); // original RSBSA number when editing
  const [err, setErr] = useState("");

  useEffect(() => { api.summary().then((s) => setProvinces(s.rows.map((r) => r.province))).catch(() => undefined); }, [version]);
  useEffect(() => {
    api.records(q, province, page).then(setData).catch((e: Error) => setErr(e.message));
  }, [q, province, page, version]);

  const edit = (r: RecordItem) => {
    setEditing(r.rsbsa_no);
    setForm({ rsbsa_no: r.rsbsa_no, province: r.province, municipality: r.municipality, barangay: r.barangay,
      sex: r.sex, farmer: !!r.farmer, fisherfolk: !!r.fisherfolk, farmworker: !!r.farmworker });
  };
  const save = async () => {
    if (!form) return;
    try {
      if (editing) await api.editRecord(editing, form); else await api.addRecord(form);
      setForm(null); setEditing(null); setErr(""); onChanged();
    } catch (e) { setErr((e as Error).message); }
  };
  const remove = async (no: string) => {
    if (!window.confirm(`Delete RSBSA number ${no}?`)) return;
    try { await api.deleteRecord(no); onChanged(); } catch (e) { setErr((e as Error).message); }
  };
  const set = <K extends keyof RecordInput>(k: K, v: RecordInput[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));
  const pages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;

  return (
    <main>
      <section className="panel">
        <div className="row-between">
          <h2>Records</h2>
          {unlocked && <button onClick={() => { setEditing(null); setForm({ ...blank }); }}>Add a record</button>}
        </div>
        <div className="filters">
          <input placeholder="Search RSBSA no., municipality or barangay" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          <select value={province} onChange={(e) => { setProvince(e.target.value); setPage(1); }} aria-label="Province">
            <option value="">All provinces</option>
            {provinces.map((p) => <option key={p}>{p}</option>)}
          </select>
        </div>
        {err && <p className="err">{err}</p>}

        {form && (
          <div className="panel nested">
            <h3>{editing ? "Edit record" : "Add a record"}</h3>
            <div className="form-grid">
              <label>RSBSA number<input value={form.rsbsa_no} onChange={(e) => set("rsbsa_no", e.target.value)} /></label>
              <label>Province<input list="prov-list" value={form.province} onChange={(e) => set("province", e.target.value)} /></label>
              <label>Municipality<input value={form.municipality} onChange={(e) => set("municipality", e.target.value)} /></label>
              <label>Barangay<input value={form.barangay} onChange={(e) => set("barangay", e.target.value)} /></label>
              <label>Sex
                <select value={form.sex} onChange={(e) => set("sex", e.target.value)}>
                  <option value="">Not stated</option><option>Male</option><option>Female</option>
                </select>
              </label>
            </div>
            <datalist id="prov-list">{provinces.map((p) => <option key={p} value={p} />)}</datalist>
            <div className="checks">
              <label><input type="checkbox" checked={form.farmer} onChange={(e) => set("farmer", e.target.checked)} /> Farmer</label>
              <label><input type="checkbox" checked={form.fisherfolk} onChange={(e) => set("fisherfolk", e.target.checked)} /> Fisherfolk</label>
              <label><input type="checkbox" checked={form.farmworker} onChange={(e) => set("farmworker", e.target.checked)} /> Farmworker</label>
            </div>
            <div className="actions">
              <button onClick={save} disabled={!form.rsbsa_no.trim() || !form.province.trim()}>Save record</button>
              <button className="ghost" onClick={() => { setForm(null); setEditing(null); }}>Cancel</button>
            </div>
          </div>
        )}

        <div className="scroll">
          <table>
            <thead><tr><th>RSBSA no.</th><th>Province</th><th>Municipality</th><th>Barangay</th><th>Farmer</th><th>Source</th>{unlocked && <th />}</tr></thead>
            <tbody>
              {data?.items.map((r) => (
                <tr key={r.rsbsa_no}>
                  <td>{r.rsbsa_no}</td><td>{r.province}</td><td>{r.municipality}</td><td>{r.barangay}</td>
                  <td>{r.farmer ? "Yes" : "No"}</td><td>{r.source === "manual" ? "Added by hand" : "Upload"}</td>
                  {unlocked && (
                    <td className="r nowrap">
                      <button className="link" onClick={() => edit(r)}>Edit</button>
                      <button className="link danger" onClick={() => remove(r.rsbsa_no)}>Delete</button>
                    </td>
                  )}
                </tr>
              ))}
              {data && data.items.length === 0 && <tr><td colSpan={7} className="muted">No records match. Upload an export or add a record by hand.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="pager">
          <span className="muted">{fmt(data?.total ?? 0)} records</span>
          <button className="ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Page {page} of {pages}</span>
          <button className="ghost" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      </section>
    </main>
  );
}
