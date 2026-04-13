import express from "express";
import { config } from "./config";
import {
  createAdminSession,
  destroyAdminSession,
  requireAdminAuth,
  requireAdminCsrf,
  setAdminAuthCookie,
  verifyAdminCredentials
} from "./auth";
import {
  countWhitelistIps,
  addWhitelistIp,
  deleteWhitelistIp,
  listWhitelistIps
} from "./services/whitelistStore";
import {
  getDashboard24hStats,
  getStatusCounters,
  listEvents
} from "./services/eventStore";
import { isValidIp, normalizeIp } from "./utils/ip";
import { logger, logFilePath } from "./logger";
import { readLastLogLines } from "./utils/logTail";
import type { AllowedEventName, EventStatus } from "./types";
import { maskSecret, truncateText } from "./utils/mask";

const parsePositiveInt = (value: unknown, fallback: number): number => {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
};

const makeQuery = (params: Record<string, string | number | undefined>): string => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      search.set(key, String(value));
    }
  }
  return search.toString();
};

export const adminRouter = express.Router();

adminRouter.get("/login", (req, res) => {
  if (req.cookies?.[config.adminSessionCookieName]) {
    res.redirect("/admin");
    return;
  }
  res.render("login", {
    title: "Admin Login",
    error: req.query.error
  });
});

adminRouter.post("/login", (req, res) => {
  const username = String(req.body.username || "").trim();
  const password = String(req.body.password || "");

  if (!username || !password) {
    res.redirect("/admin/login?error=Username%20and%20password%20are%20required");
    return;
  }

  if (!verifyAdminCredentials(username, password)) {
    logger.warn({ username }, "Admin login failed");
    res.redirect("/admin/login?error=Invalid%20credentials");
    return;
  }

  const { sessionId } = createAdminSession(username);
  setAdminAuthCookie(res, sessionId);
  logger.info({ username }, "Admin logged in");
  res.redirect("/admin");
});

adminRouter.post("/logout", requireAdminAuth, requireAdminCsrf, (req, res) => {
  if (req.adminSession) {
    destroyAdminSession(req.adminSession.sessionId);
    logger.info({ username: req.adminSession.username }, "Admin logged out");
  }
  res.clearCookie(config.adminSessionCookieName, { path: "/" });
  res.redirect("/admin/login");
});

adminRouter.use(requireAdminAuth);

adminRouter.get("/", (req, res) => {
  const dashboard = getDashboard24hStats();
  const statuses = getStatusCounters();
  const whitelistCount = countWhitelistIps();

  res.render("dashboard", {
    title: "Dashboard",
    dashboard,
    statuses,
    whitelistCount,
    currentPath: req.path
  });
});

adminRouter.get("/whitelist", (req, res) => {
  const rows = listWhitelistIps();
  res.render("whitelist", {
    title: "IP Whitelist",
    rows,
    message: req.query.message || "",
    error: req.query.error || "",
    currentPath: req.path
  });
});

adminRouter.post("/whitelist/add", requireAdminCsrf, (req, res) => {
  const rawIp = String(req.body.ip || "").trim();
  const comment = truncateText(String(req.body.comment || "").trim(), 255);
  const ip = normalizeIp(rawIp);

  if (!isValidIp(ip)) {
    res.redirect("/admin/whitelist?error=Invalid%20IP%20address");
    return;
  }

  try {
    addWhitelistIp(ip, comment);
    logger.info({ admin: req.adminSession?.username, ip }, "IP added to whitelist");
    res.redirect("/admin/whitelist?message=IP%20added");
  } catch (error) {
    const errText = (error as Error).message.toLowerCase();
    if (errText.includes("unique")) {
      res.redirect("/admin/whitelist?error=IP%20already%20exists");
      return;
    }
    logger.error({ error }, "Failed to add whitelist IP");
    res.redirect("/admin/whitelist?error=Failed%20to%20add%20IP");
  }
});

adminRouter.post("/whitelist/:id/delete", requireAdminCsrf, (req, res) => {
  const id = parsePositiveInt(req.params.id, 0);
  if (!id) {
    res.redirect("/admin/whitelist?error=Invalid%20record%20ID");
    return;
  }
  deleteWhitelistIp(id);
  logger.info({ admin: req.adminSession?.username, id }, "IP removed from whitelist");
  res.redirect("/admin/whitelist?message=IP%20deleted");
});

adminRouter.get("/events", (req, res) => {
  const eventName = req.query.event_name as AllowedEventName | undefined;
  const status = req.query.status as EventStatus | undefined;
  const dateFrom = (req.query.date_from as string | undefined) || undefined;
  const dateTo = (req.query.date_to as string | undefined) || undefined;

  const page = parsePositiveInt(req.query.page, 1);
  const perPage = Math.min(parsePositiveInt(req.query.per_page, 25), 100);

  const { rows, total } = listEvents({
    eventName: eventName === "Lead" || eventName === "Purchase" ? eventName : undefined,
    status:
      status === "queued" ||
      status === "processing" ||
      status === "sent" ||
      status === "failed" ||
      status === "duplicate"
        ? status
        : undefined,
    dateFrom,
    dateTo,
    page,
    perPage
  });

  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const baseParams = {
    event_name: eventName,
    status,
    date_from: dateFrom,
    date_to: dateTo,
    per_page: perPage
  };

  const prevPage = page > 1 ? `/admin/events?${makeQuery({ ...baseParams, page: page - 1 })}` : null;
  const nextPage =
    page < totalPages ? `/admin/events?${makeQuery({ ...baseParams, page: page + 1 })}` : null;

  res.render("events", {
    title: "Events",
    rows,
    total,
    page,
    perPage,
    totalPages,
    filters: { eventName, status, dateFrom, dateTo },
    prevPage,
    nextPage,
    maskSecret,
    currentPath: req.path
  });
});

adminRouter.get("/queue", (req, res) => {
  const statuses = getStatusCounters();
  const recentFailed = listEvents({
    status: "failed",
    page: 1,
    perPage: 20
  });

  res.render("queue", {
    title: "Queue / Delivery",
    statuses,
    rows: recentFailed.rows,
    currentPath: req.path
  });
});

adminRouter.get("/logs", (req, res) => {
  const lines = readLastLogLines(logFilePath, config.adminLogsTailLines);
  res.render("logs", {
    title: "Logs",
    lines,
    logFilePath,
    currentPath: req.path
  });
});

adminRouter.use((req, res) => {
  res.status(404).render("404", {
    title: "Not Found",
    currentPath: req.path
  });
});
