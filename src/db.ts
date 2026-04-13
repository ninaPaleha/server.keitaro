import fs from "fs";
import path from "path";
import Database from "better-sqlite3";
import { config } from "./config";
import { logger } from "./logger";

let dbInstance: Database.Database | null = null;

const schemaPath = path.resolve(process.cwd(), "sql/schema.sql");

const ensureParentDir = (filePath: string): void => {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
};

const runMigrations = (db: Database.Database): void => {
  if (!fs.existsSync(schemaPath)) {
    throw new Error(`SQL schema file not found: ${schemaPath}`);
  }
  const schemaSql = fs.readFileSync(schemaPath, "utf8");
  db.exec(schemaSql);

  // Lightweight cleanup of old admin sessions on startup.
  const nowMs = Date.now();
  db.prepare("DELETE FROM admin_sessions WHERE expires_at < ?").run(nowMs);
};

export const getDb = (): Database.Database => {
  if (dbInstance) {
    return dbInstance;
  }

  ensureParentDir(config.dbPath);
  dbInstance = new Database(config.dbPath);
  dbInstance.pragma("journal_mode = WAL");
  dbInstance.pragma("foreign_keys = ON");
  dbInstance.pragma("busy_timeout = 5000");

  runMigrations(dbInstance);
  logger.info({ dbPath: config.dbPath }, "SQLite initialized");

  return dbInstance;
};

export const initDb = (): void => {
  getDb();
};
