import { useEffect, useState } from "react";
import { api, getToken, setToken } from "./api";
import Dashboard from "./components/Dashboard";
import UpdateData from "./components/UpdateData";
import Records from "./components/Records";

type Tab = "dashboard" | "update" | "records";

export default function App() {
  const [tab, setTab] = useState<Tab>("dashboard");
  const [unlocked, setUnlocked] = useState(false);
  const [version, setVersion] = useState(0); // bump after any change so screens reload
  const [asking, setAsking] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (getToken()) api.checkToken().then(() => setUnlocked(true)).catch(() => setToken(""));
  }, []);

  const unlock = async () => {
    setToken(draft);
    try {
      await api.checkToken();
      setUnlocked(true); setAsking(false); setDraft(""); setError("");
    } catch (e) {
      setToken(""); setError((e as Error).message);
    }
  };
  const lock = () => { setToken(""); setUnlocked(false); };
  const changed = () => setVersion((v) => v + 1);

  return (
    <div className="shell">
      <header className="top">
        <div>
          <h1>RSBSA registration dashboard</h1>
          <p className="muted">MAFAR-BARMM · farmers registered against the baseline</p>
        </div>
        <div className="lock">
          {unlocked ? (
            <button className="ghost" onClick={lock}>Lock editing</button>
          ) : (
            <button className="ghost" onClick={() => setAsking(!asking)}>Unlock editing</button>
          )}
        </div>
      </header>

      {asking && !unlocked && (
        <div className="panel inline-form">
          <label>
            Admin token
            <input type="password" value={draft} onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && unlock()} autoFocus />
          </label>
          <button onClick={unlock}>Unlock</button>
          {error && <span className="err">{error}</span>}
        </div>
      )}

      <nav className="tabs" role="tablist">
        {([["dashboard", "Dashboard"], ["update", "Update data"], ["records", "Records"]] as const).map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
      </nav>

      {tab === "dashboard" && <Dashboard version={version} />}
      {tab === "update" && <UpdateData unlocked={unlocked} onChanged={changed} version={version} />}
      {tab === "records" && <Records unlocked={unlocked} onChanged={changed} version={version} />}
    </div>
  );
}
