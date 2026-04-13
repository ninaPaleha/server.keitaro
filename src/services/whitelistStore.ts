import { getDb } from "../db";

export interface WhitelistIpRow {
  id: number;
  ip: string;
  comment: string | null;
  created_at: string;
}

const db = getDb();

export const listWhitelistIps = (): WhitelistIpRow[] => {
  return db.prepare("SELECT * FROM whitelist_ips ORDER BY id DESC").all() as WhitelistIpRow[];
};

export const isIpAllowed = (ip: string): boolean => {
  const row = db
    .prepare("SELECT id FROM whitelist_ips WHERE ip = ? LIMIT 1")
    .get(ip) as { id: number } | undefined;
  return Boolean(row);
};

export const addWhitelistIp = (ip: string, comment: string): number => {
  const result = db
    .prepare("INSERT INTO whitelist_ips (ip, comment, created_at) VALUES (?, ?, datetime('now'))")
    .run(ip, comment || null);
  return Number(result.lastInsertRowid);
};

export const deleteWhitelistIp = (id: number): void => {
  db.prepare("DELETE FROM whitelist_ips WHERE id = ?").run(id);
};

export const countWhitelistIps = (): number => {
  const row = db.prepare("SELECT COUNT(*) as total FROM whitelist_ips").get() as { total: number };
  return row.total;
};
