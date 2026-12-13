export interface Row {
  province: string;
  baseline: number | null;
  registered: number;
  total_records: number;
  fisherfolk: number;
  farmworkers: number;
  coverage: number | null;
  gap: number | null;
}
export interface Summary {
  rows: Row[];
  totals: {
    baseline: number; registered: number; registered_comparable: number; coverage: number | null;
    gap: number | null; total_records: number; fisherfolk: number; farmworkers: number;
  };
  by_sex: { sex: string; n: number }[];
  data_as_of: string | null;
  last_upload: string | null;
  last_edit: string | null;
}
export interface TrendPoint { day: string; farmers: number; total: number }
export interface MunRow { municipality: string; farmers: number; total: number }
export interface UploadResult {
  rows_read: number; skipped: number; duplicates: number; inserted: number; updated: number; removed: number;
  farmers_in_file: number; new_provinces: string[]; dry_run: boolean; as_of: string;
  columns_used: Record<string, string>;
}
export interface UploadLog {
  id: number; filename: string; uploaded_at: string; as_of: string; mode: string;
  rows_read: number; inserted: number; updated: number; skipped: number;
}
export interface RecordItem {
  rsbsa_no: string; province: string; municipality: string; barangay: string; sex: string;
  farmer: number; fisherfolk: number; farmworker: number; source: string; updated_at: string;
}
export interface RecordInput {
  rsbsa_no: string; province: string; municipality: string; barangay: string; sex: string;
  farmer: boolean; fisherfolk: boolean; farmworker: boolean;
}
export interface RecordPage { total: number; page: number; page_size: number; items: RecordItem[] }
