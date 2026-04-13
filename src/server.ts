import path from "path";
import express from "express";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { config } from "./config";
import { logger } from "./logger";
import { initDb } from "./db";
import { redis } from "./redis";
import { closeQueue, enqueueEvent } from "./queue";
import { releaseEventIdReservation, reserveEventId } from "./dedup";
import { incomingEventSchema, sanitizeIncomingEventForLog, type IncomingEvent } from "./types";
import { normalizeEventTime } from "./meta";
import { requireApiKey } from "./middleware/apiKey";
import { requireTrackIpWhitelist } from "./middleware/ipWhitelist";
import { getRequestIp } from "./utils/ip";
import { adminRouter } from "./admin";
import { createDuplicateEvent, createQueuedEvent, markEventFailed } from "./services/eventStore";

initDb();

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", config.trustProxy);
app.set("view engine", "ejs");
app.set("views", path.resolve(process.cwd(), "views"));

app.use(
  helmet({
    contentSecurityPolicy: false
  })
);
app.use(express.json({ limit: config.requestBodyLimit }));
app.use(express.urlencoded({ extended: false }));
app.use(cookieParser());
app.use("/public", express.static(path.resolve(process.cwd(), "public"), { maxAge: "1h" }));

app.get("/", (_req, res) => {
  res.json({
    ok: true,
    service: "keitaro-meta-capi-bridge",
    endpoints: ["/health", "POST /capi/track", "/admin"]
  });
});

app.get("/health", async (_req, res) => {
  try {
    const redisPing = await redis.ping();
    const isRedisOk = redisPing === "PONG";

    res.status(isRedisOk ? 200 : 503).json({
      ok: isRedisOk,
      app: "up",
      redis: isRedisOk ? "up" : "down",
      uptime_seconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    logger.error({ error }, "Healthcheck failed");
    res.status(503).json({
      ok: false,
      app: "up",
      redis: "down",
      timestamp: new Date().toISOString()
    });
  }
});

app.post("/capi/track", requireApiKey, requireTrackIpWhitelist, async (req, res) => {
  const sourceIp = getRequestIp(req);
  const parseResult = incomingEventSchema.safeParse(req.body);

  if (!parseResult.success) {
    logger.warn(
      {
        sourceIp,
        errors: parseResult.error.flatten(),
        body: sanitizeIncomingEventForLog(req.body)
      },
      "Validation error on /capi/track"
    );
    res.status(400).json({
      ok: false,
      error: "Validation error",
      details: parseResult.error.flatten()
    });
    return;
  }

  const incoming = parseResult.data;
  const normalizedTime = normalizeEventTime(incoming.event_time);

  const normalizedEvent: IncomingEvent = {
    ...incoming,
    event_time: normalizedTime.eventTime,
    value: incoming.value ?? 0,
    currency: (incoming.currency ?? "USD").toUpperCase(),
    ip: incoming.ip ?? sourceIp,
    user_agent: incoming.user_agent ?? req.get("user-agent") ?? "unknown"
  };

  if (normalizedTime.normalized) {
    logger.info(
      {
        event_id: normalizedEvent.event_id,
        event_name: normalizedEvent.event_name,
        reason: normalizedTime.reason
      },
      "event_time normalized"
    );
  }

  logger.info(
    {
      sourceIp,
      event: sanitizeIncomingEventForLog(normalizedEvent)
    },
    "Incoming CAPI event"
  );

  let eventDbId: number | null = null;
  let dedupReserved = false;

  try {
    const isNew = await reserveEventId(normalizedEvent.event_id);
    if (!isNew) {
      createDuplicateEvent(normalizedEvent, sourceIp);
      logger.info(
        { event_id: normalizedEvent.event_id, sourceIp },
        "Duplicate event rejected by dedup"
      );
      res.status(200).json({
        ok: true,
        status: "duplicate",
        event_id: normalizedEvent.event_id,
        message: "Duplicate event_id (already received in dedup TTL)"
      });
      return;
    }
    dedupReserved = true;

    eventDbId = createQueuedEvent(normalizedEvent, sourceIp);
    const job = await enqueueEvent({ eventDbId, payload: normalizedEvent });

    logger.info(
      { eventDbId, event_id: normalizedEvent.event_id, jobId: job.id },
      "Event queued for Meta delivery"
    );

    res.status(202).json({
      ok: true,
      status: "queued",
      event_id: normalizedEvent.event_id
    });
  } catch (error) {
    if (eventDbId) {
      markEventFailed(eventDbId, (error as Error).message);
    }
    if (dedupReserved) {
      try {
        await releaseEventIdReservation(normalizedEvent.event_id);
      } catch (releaseError) {
        logger.error({ releaseError }, "Failed to release dedup reservation");
      }
    }
    logger.error({ error, sourceIp }, "Failed to queue event");
    res.status(503).json({
      ok: false,
      error: "Service unavailable: cannot enqueue event"
    });
  }
});

app.use("/admin", adminRouter);

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  logger.error({ err }, "Unhandled server error");
  res.status(500).json({ ok: false, error: "Internal server error" });
});

const server = app.listen(config.port, config.host, () => {
  logger.info(
    {
      host: config.host,
      port: config.port,
      trustProxy: config.trustProxy
    },
    "HTTP server started"
  );
});

const shutdown = async (signal: string): Promise<void> => {
  logger.info({ signal }, "Shutdown signal received");
  server.close(async () => {
    await closeQueue();
    await redis.quit();
    logger.info("Server shutdown complete");
    process.exit(0);
  });
};

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
