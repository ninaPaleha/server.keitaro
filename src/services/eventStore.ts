import type { IncomingEvent, EventStatus, AllowedEventName } from "../types";
import { getDb } from "../db";
import { truncateText } from "../utils/mask";

export interface EventListFilters {
  eventName?: AllowedEventName;
  status?: EventStatus;
  dateFrom?: string;
  dateTo?: string;
  page: number;
  perPage: number;
}

export interface EventRow {
  id: number;
  event_id: string;
  event_name: AllowedEventName;
  pixel_id: string;
  source_ip: string;
  status: EventStatus;
  is_duplicate: number;
  fb_status_code: number | null;
  fb_response: string | null;
  error_text: string | null;
  payload_json: string | null;
  queued_at: string | null;
  sent_at: string | null;
  created_at: string;
  updated_at: string;
}

const db = getDb();

export const createQueuedEvent = (event: IncomingEvent, sourceIp: string): number => {
  const payloadForStorage = { ...event, access_token: "[REDACTED]" };
  const result = db
    .prepare(
      `INSERT INTO events (
        event_id, event_name, pixel_id, source_ip, status, is_duplicate, payload_json, queued_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'queued', 0, ?, datetime('now'), datetime('now'), datetime('now'))`
    )
    .run(event.event_id, event.event_name, event.pixel_id, sourceIp, JSON.stringify(payloadForStorage));

  return Number(result.lastInsertRowid);
};

export const createDuplicateEvent = (
  event: IncomingEvent,
  sourceIp: string,
  reason = "Duplicate event_id within dedup TTL"
): number => {
  const payloadForStorage = { ...event, access_token: "[REDACTED]" };
  const result = db
    .prepare(
      `INSERT INTO events (
        event_id, event_name, pixel_id, source_ip, status, is_duplicate, error_text, payload_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'duplicate', 1, ?, ?, datetime('now'), datetime('now'))`
    )
    .run(event.event_id, event.event_name, event.pixel_id, sourceIp, reason, JSON.stringify(payloadForStorage));
  return Number(result.lastInsertRowid);
};

export const markEventProcessing = (id: number): void => {
  db.prepare(`UPDATE events SET status = 'processing', updated_at = datetime('now') WHERE id = ?`).run(id);
};

export const markEventRetrying = (id: number, errorText: string): void => {
  db.prepare(
    `UPDATE events
     SET status = 'queued', error_text = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(truncateText(errorText, 1500), id);
};

export const markEventSent = (
  id: number,
  statusCode: number,
  responseBody: string
): void => {
  db.prepare(
    `UPDATE events
     SET status = 'sent',
         fb_status_code = ?,
         fb_response = ?,
         error_text = NULL,
         sent_at = datetime('now'),
         updated_at = datetime('now')
     WHERE id = ?`
  ).run(statusCode, truncateText(responseBody, 2000), id);
};

export const markEventFailed = (
  id: number,
  errorText: string,
  statusCode?: number,
  responseBody?: string
): void => {
  db.prepare(
    `UPDATE events
     SET status = 'failed',
         error_text = ?,
         fb_status_code = ?,
         fb_response = ?,
         updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    truncateText(errorText, 1500),
    statusCode ?? null,
    responseBody ? truncateText(responseBody, 2000) : null,
    id
  );
};

export const resetProcessingEvents = (): number => {
  const result = db.prepare(
    `UPDATE events
     SET status = 'queued',
         error_text = 'Worker restarted before completion; re-queued',
         updated_at = datetime('now')
     WHERE status = 'processing'`
  ).run();
  return result.changes;
};

export const listEvents = (filters: EventListFilters): { total: number; rows: EventRow[] } => {
  const where: string[] = [];
  const params: Array<string | number> = [];

  if (filters.eventName) {
    where.push("event_name = ?");
    params.push(filters.eventName);
  }
  if (filters.status) {
    where.push("status = ?");
    params.push(filters.status);
  }
  if (filters.dateFrom) {
    where.push("created_at >= datetime(?)");
    params.push(`${filters.dateFrom} 00:00:00`);
  }
  if (filters.dateTo) {
    where.push("created_at <= datetime(?)");
    params.push(`${filters.dateTo} 23:59:59`);
  }

  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const totalRow = db
    .prepare(`SELECT COUNT(*) as total FROM events ${whereSql}`)
    .get(...params) as { total: number };

  const offset = (filters.page - 1) * filters.perPage;
  const rows = db
    .prepare(
      `SELECT *
       FROM events
       ${whereSql}
       ORDER BY id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, filters.perPage, offset) as EventRow[];

  return { total: totalRow.total, rows };
};

export const getStatusCounters = (): Record<EventStatus, number> => {
  const rows = db
    .prepare(`SELECT status, COUNT(*) as cnt FROM events GROUP BY status`)
    .all() as Array<{ status: EventStatus; cnt: number }>;

  const base: Record<EventStatus, number> = {
    queued: 0,
    processing: 0,
    sent: 0,
    failed: 0,
    duplicate: 0
  };

  for (const row of rows) {
    base[row.status] = row.cnt;
  }
  return base;
};

export const getDashboard24hStats = (): {
  lead: number;
  purchase: number;
  failed: number;
  duplicate: number;
  sent: number;
  queued: number;
} => {
  const row = db
    .prepare(
      `SELECT
        SUM(CASE WHEN event_name = 'Lead' THEN 1 ELSE 0 END) AS lead,
        SUM(CASE WHEN event_name = 'Purchase' THEN 1 ELSE 0 END) AS purchase,
        SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed,
        SUM(CASE WHEN status = 'duplicate' THEN 1 ELSE 0 END) AS duplicate,
        SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) AS sent,
        SUM(CASE WHEN status = 'queued' OR status = 'processing' THEN 1 ELSE 0 END) AS queued
       FROM events
       WHERE created_at >= datetime('now', '-24 hours')`
    )
    .get() as
    | {
        lead: number | null;
        purchase: number | null;
        failed: number | null;
        duplicate: number | null;
        sent: number | null;
        queued: number | null;
      }
    | undefined;

  return {
    lead: row?.lead ?? 0,
    purchase: row?.purchase ?? 0,
    failed: row?.failed ?? 0,
    duplicate: row?.duplicate ?? 0,
    sent: row?.sent ?? 0,
    queued: row?.queued ?? 0
  };
};
