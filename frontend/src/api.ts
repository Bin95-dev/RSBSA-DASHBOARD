import type {
  MunRow, RecordInput, RecordPage, Summary, TrendPoint, UploadLog, UploadResult,
} from "./types";

const TOKEN_KEY = "rsbsa_admin_token";
export const getToken = (): string => localStorage.getItem(TOKEN_KEY) ?? "";
export const setToken = (t: string): void => {
  if (t) localStorage.setItem(TOKEN_KEY, t);
  else localStorage.removeItem(TOKEN_KEY);
};

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const t = getToken();
  if (t) headers.set("X-Admin-Token", t);
  const res = await fetch(path, { ...init, headers });
  if (!res.ok) {
    let msg = res.statusText;
    try {
      const j = await res.json();
      msg = typeof j.detail === "string" ? j.detail : JSON.stringify(j.detail);
    } catch { /* keep status text */ }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const api = {
  summary: () => req<Summary>("/api/summary"),
  trend: () => req<TrendPoint[]>("/api/trend"),
  province: (p: string) => req<MunRow[]>(`/api/province/${encodeURIComponent(p)}`),
  checkToken: () => req<{ ok: boolean }>("/api/auth/check"),
  saveBaselines: (items: { province: string; baseline: number | null }[]) =>
    req<Summary>("/api/baselines", json("PUT", items)),
  upload: (file: File, mode: string, asOf: string, dryRun: boolean) => {
    const f = new FormData();
    f.append("file", file);
    f.append("mode", mode);
    f.append("as_of", asOf);
    f.append("dry_run", String(dryRun));
    return req<UploadResult>("/api/upload", { method: "POST", body: f });
  },
  uploads: () => req<UploadLog[]>("/api/uploads"),
  records: (q: string, province: string, page: number) =>
    req<RecordPage>(`/api/records?q=${encodeURIComponent(q)}&province=${encodeURIComponent(province)}&page=${page}`),
  addRecord: (r: RecordInput) => req<{ ok: boolean }>("/api/records", json("POST", r)),
  editRecord: (oldNo: string, r: RecordInput) =>
    req<{ ok: boolean }>(`/api/records/${encodeURIComponent(oldNo)}`, json("PUT", r)),
  deleteRecord: (no: string) =>
    req<{ ok: boolean }>(`/api/records/${encodeURIComponent(no)}`, { method: "DELETE" }),
};

export const fmt = (n: number | null | undefined): string =>
  n === null || n === undefined ? "–" : n.toLocaleString("en-PH");
export const pct = (n: number | null | undefined): string =>
  n === null || n === undefined ? "–" : `${n.toFixed(1)}%`;
