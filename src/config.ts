import path from "path";
import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().default("127.0.0.1"),
  PORT: z.coerce.number().int().positive().default(3000),
  TRUST_PROXY: z.string().default("1"),
  REQUEST_BODY_LIMIT: z.string().default("100kb"),

  API_KEY: z.string().min(16, "API_KEY must be at least 16 chars"),

  REDIS_URL: z.string().url().default("redis://127.0.0.1:6379"),
  QUEUE_NAME: z.string().min(1).default("meta-capi"),
  QUEUE_CONCURRENCY: z.coerce.number().int().positive().default(5),
  QUEUE_ATTEMPTS: z.coerce.number().int().positive().default(5),
  QUEUE_BACKOFF_MS: z.coerce.number().int().positive().default(3000),

  DEDUP_TTL_SECONDS: z.coerce.number().int().positive().default(86400),

  EVENT_TIME_MAX_AGE_SECONDS: z.coerce.number().int().positive().default(604800),
  EVENT_TIME_FUTURE_TOLERANCE_SECONDS: z.coerce.number().int().nonnegative().default(300),

  META_GRAPH_VERSION: z.string().min(1).default("v20.0"),

  DB_PATH: z.string().default("./data/app.sqlite"),
  LOG_DIR: z.string().default("./logs"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  ADMIN_LOGS_TAIL_LINES: z.coerce.number().int().positive().default(250),

  ADMIN_USERNAME: z.string().min(1),
  ADMIN_PASSWORD: z.string().min(8),
  ADMIN_SESSION_COOKIE_NAME: z.string().default("capi_admin_session"),
  ADMIN_SESSION_TTL_HOURS: z.coerce.number().int().positive().default(12),
  ADMIN_SESSION_SECURE: z.string().default("true")
});

const env = envSchema.parse(process.env);

const parseTrustProxy = (raw: string): boolean | number | string => {
  if (raw === "true") {
    return true;
  }
  if (raw === "false") {
    return false;
  }
  const asNumber = Number(raw);
  if (!Number.isNaN(asNumber)) {
    return asNumber;
  }
  return raw;
};

const parseEnvBoolean = (raw: string): boolean => {
  return ["1", "true", "yes", "on"].includes(raw.trim().toLowerCase());
};

export const config = {
  nodeEnv: env.NODE_ENV,
  isProduction: env.NODE_ENV === "production",
  host: env.HOST,
  port: env.PORT,
  trustProxy: parseTrustProxy(env.TRUST_PROXY),
  requestBodyLimit: env.REQUEST_BODY_LIMIT,

  apiKey: env.API_KEY,

  redisUrl: env.REDIS_URL,
  queueName: env.QUEUE_NAME,
  queueConcurrency: env.QUEUE_CONCURRENCY,
  queueAttempts: env.QUEUE_ATTEMPTS,
  queueBackoffMs: env.QUEUE_BACKOFF_MS,

  dedupTtlSeconds: env.DEDUP_TTL_SECONDS,
  eventTimeMaxAgeSeconds: env.EVENT_TIME_MAX_AGE_SECONDS,
  eventTimeFutureToleranceSeconds: env.EVENT_TIME_FUTURE_TOLERANCE_SECONDS,

  metaGraphVersion: env.META_GRAPH_VERSION,

  dbPath: path.resolve(process.cwd(), env.DB_PATH),
  logDir: path.resolve(process.cwd(), env.LOG_DIR),
  logLevel: env.LOG_LEVEL,
  adminLogsTailLines: env.ADMIN_LOGS_TAIL_LINES,

  adminUsername: env.ADMIN_USERNAME,
  adminPassword: env.ADMIN_PASSWORD,
  adminSessionCookieName: env.ADMIN_SESSION_COOKIE_NAME,
  adminSessionTtlHours: env.ADMIN_SESSION_TTL_HOURS,
  adminSessionSecure: parseEnvBoolean(env.ADMIN_SESSION_SECURE)
};

export type AppConfig = typeof config;
