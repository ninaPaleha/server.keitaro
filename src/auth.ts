import type { Request, Response, NextFunction } from "express";
import { getDb } from "./db";
import { config } from "./config";
import { logger } from "./logger";
import { randomToken, safeCompare } from "./utils/security";

interface SessionRow {
  session_id: string;
  username: string;
  csrf_token: string;
  expires_at: number;
}

const db = getDb();

const SESSION_EXTENSION_MS = config.adminSessionTtlHours * 60 * 60 * 1000;

const findSession = (sessionId: string): SessionRow | null => {
  const row = db
    .prepare(
      "SELECT session_id, username, csrf_token, expires_at FROM admin_sessions WHERE session_id = ? LIMIT 1"
    )
    .get(sessionId) as SessionRow | undefined;
  if (!row) {
    return null;
  }
  if (row.expires_at < Date.now()) {
    db.prepare("DELETE FROM admin_sessions WHERE session_id = ?").run(sessionId);
    return null;
  }
  return row;
};

export const verifyAdminCredentials = (username: string, password: string): boolean => {
  return safeCompare(username, config.adminUsername) && safeCompare(password, config.adminPassword);
};

export const createAdminSession = (username: string): { sessionId: string; csrfToken: string } => {
  const sessionId = randomToken(32);
  const csrfToken = randomToken(24);
  const now = Date.now();
  const expiresAt = now + SESSION_EXTENSION_MS;

  db.prepare(
    `INSERT INTO admin_sessions (session_id, username, csrf_token, expires_at, created_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(sessionId, username, csrfToken, expiresAt, now, now);

  return { sessionId, csrfToken };
};

export const destroyAdminSession = (sessionId: string): void => {
  db.prepare("DELETE FROM admin_sessions WHERE session_id = ?").run(sessionId);
};

export const requireAdminAuth = (req: Request, res: Response, next: NextFunction): void => {
  const sessionId = req.cookies?.[config.adminSessionCookieName] as string | undefined;
  if (!sessionId) {
    res.redirect("/admin/login");
    return;
  }

  const session = findSession(sessionId);
  if (!session) {
    res.clearCookie(config.adminSessionCookieName);
    res.redirect("/admin/login");
    return;
  }

  const renewedExpiresAt = Date.now() + SESSION_EXTENSION_MS;
  db.prepare(
    `UPDATE admin_sessions
     SET last_seen_at = ?, expires_at = ?
     WHERE session_id = ?`
  ).run(Date.now(), renewedExpiresAt, sessionId);

  req.adminSession = {
    sessionId: session.session_id,
    username: session.username,
    csrfToken: session.csrf_token,
    expiresAt: renewedExpiresAt
  };

  res.locals.adminUser = session.username;
  res.locals.csrfToken = session.csrf_token;
  next();
};

export const requireAdminCsrf = (req: Request, res: Response, next: NextFunction): void => {
  if (!req.adminSession) {
    res.status(401).send("Unauthorized");
    return;
  }

  const incomingToken = (req.body?._csrf || req.get("x-csrf-token") || "").toString();
  if (!incomingToken || !safeCompare(incomingToken, req.adminSession.csrfToken)) {
    logger.warn({ path: req.path, admin: req.adminSession.username }, "Admin CSRF validation failed");
    res.status(403).send("Invalid CSRF token");
    return;
  }
  next();
};

export const setAdminAuthCookie = (res: Response, sessionId: string): void => {
  res.cookie(config.adminSessionCookieName, sessionId, {
    httpOnly: true,
    secure: config.adminSessionSecure,
    sameSite: "lax",
    maxAge: SESSION_EXTENSION_MS,
    path: "/"
  });
};
