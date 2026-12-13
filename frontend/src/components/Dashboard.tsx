import { useEffect, useState } from "react";
import {
  Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { api, fmt, pct } from "../api";
import type { MunRow, Summary, TrendPoint } from "../types";

function daysOld(iso: string | null): number | null {
  if (!iso) return null;
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
}

export default function Dashboard({ version }: { version: number }) {
  const [s, setS] = useState<Summary | null>(null);
  const [trend, setTrend] = useState<TrendPoint[]>([]);
  const [pick, setPick] = useState<string>("");
  const [muns, setMuns] = useState<MunRow[]>([]);
  const [err, setErr] = useState("");

  useEffect(() => {
    Promise.all([api.summary(), api.trend()])
      .then(([sum, tr]) => { setS(sum); setTrend(tr); setErr(""); })
      .catch((e: Error) => setErr(e.message));
  }, [version]);

  useEffect(() => {
    if (pick) api.province(pick).then(setMuns).catch(() => setMuns([]));
  }, [pick, version]);

  if (err) return <p className="err">Could not load the dashboard: {err}</p>;
  if (!s) return <p className="muted">Loading…</p>;

  const age = daysOld(s.data_as_of);
  const empty = s.totals.total_records === 0;

  return (
    <main>
      <p className="asof">
        {s.data_as_of ? <>Registration data as of <b>{s.data_as_of}</b></> : "No RSBSA export uploaded yet"}
        {age !== null && age > 30 && <span className="chip warn">{age} days old: upload a newer export</span>}
      </p>

      {empty && (
        <div className="panel">
          <h2>No registrations yet</h2>
          <p>Open <b>Update data</b>, unlock editing, and upload your latest RSBSA export to fill this dashboard.</p>
        </div>
      )}

      <section className="kpis">
        <div><span>Baseline farmers</span><b>{fmt(s.totals.baseline)}</b></div>
        <div><span>RSBSA-registered farmers</span><b>{fmt(s.totals.registered)}</b></div>
        <div><span>Coverage</span><b>{pct(s.totals.coverage)}</b></div>
        <div><span>Still to register</span><b>{fmt(s.totals.gap)}</b></div>
      </section>

      <section className="panel">
        <h2>Coverage by province</h2>
        <p className="muted">Registered farmers against each province’s baseline. Select a province to see its municipalities.</p>
        <div className="board">
          {s.rows.map((r) => (
            <button key={r.province} className={`board-row ${pick === r.province ? "sel" : ""}`}
              onClick={() => setPick(pick === r.province ? "" : r.province)}>
              <span className="name">{r.province}</span>
              <span className="track" aria-hidden>
                <span className="fill" style={{ width: `${Math.min(r.coverage ?? 0, 100)}%` }} />
              </span>
              <span className="num">{r.baseline ? `${fmt(r.registered)} of ${fmt(r.baseline)}` : `${fmt(r.registered)} · no baseline`}</span>
              <span className="pct">{pct(r.coverage)}</span>
            </button>
          ))}
        </div>
      </section>

      {pick && (
        <section className="panel">
          <h2>{pick}: farmers by municipality</h2>
          {muns.length === 0 ? <p className="muted">No records for this province yet.</p> : (
            <div className="chart" style={{ height: Math.max(180, Math.min(muns.length, 15) * 28) }}>
              <ResponsiveContainer>
                <BarChart data={muns.slice(0, 15)} layout="vertical" margin={{ left: 40, right: 16 }}>
                  <CartesianGrid horizontal={false} stroke="#dfe7e3" />
                  <XAxis type="number" tickFormatter={(v: number) => fmt(v)} />
                  <YAxis type="category" dataKey="municipality" width={150} tick={{ fontSize: 12 }} />
                  <Tooltip formatter={(v: number) => fmt(v)} />
                  <Bar dataKey="farmers" name="Farmers" fill="#0b6e5f" radius={[0, 3, 3, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      )}

      <section className="panel">
        <div className="row-between">
          <h2>Table 1. Baseline and RSBSA-registered farmers</h2>
          <a className="btn" href="/api/export/table1.xlsx">Download Excel</a>
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr><th>Province</th><th className="r">Baseline</th><th className="r">Registered</th><th className="r">Coverage</th><th className="r">Remaining</th></tr>
            </thead>
            <tbody>
              {s.rows.map((r) => (
                <tr key={r.province}>
                  <td>{r.province}</td><td className="r">{fmt(r.baseline)}</td><td className="r">{fmt(r.registered)}</td>
                  <td className="r">{pct(r.coverage)}</td><td className="r">{fmt(r.gap)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>Total</td><td className="r">{fmt(s.totals.baseline)}</td><td className="r">{fmt(s.totals.registered)}</td>
                <td className="r">{pct(s.totals.coverage)}</td><td className="r">{fmt(s.totals.gap)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="muted small">
          Counted by unique RSBSA number with farmer = YES. Coverage and remaining use only provinces that have a baseline.
        </p>
      </section>

      <div className="two">
        <section className="panel">
          <h2>Registered farmers over time</h2>
          {trend.length < 2 ? (
            <p className="muted">The trend appears after two or more uploads on different dates.</p>
          ) : (
            <div className="chart" style={{ height: 240 }}>
              <ResponsiveContainer>
                <LineChart data={trend} margin={{ left: 8, right: 16 }}>
                  <CartesianGrid stroke="#dfe7e3" />
                  <XAxis dataKey="day" tick={{ fontSize: 12 }} />
                  <YAxis tickFormatter={(v: number) => fmt(v)} width={70} />
                  <Tooltip formatter={(v: number) => fmt(v)} />
                  <Line type="monotone" dataKey="farmers" name="Farmers" stroke="#0b6e5f" strokeWidth={2.5} dot />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
        <section className="panel">
          <h2>Who is registered</h2>
          <table>
            <tbody>
              {s.by_sex.map((x) => (<tr key={x.sex}><td>Farmers: {x.sex.toLowerCase()}</td><td className="r">{fmt(x.n)}</td></tr>))}
              <tr><td>Fisherfolk</td><td className="r">{fmt(s.totals.fisherfolk)}</td></tr>
              <tr><td>Farmworkers</td><td className="r">{fmt(s.totals.farmworkers)}</td></tr>
              <tr><td>All unique records</td><td className="r">{fmt(s.totals.total_records)}</td></tr>
            </tbody>
          </table>
        </section>
      </div>
    </main>
  );
}
