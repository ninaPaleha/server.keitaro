import fs from "fs";
import path from "path";
import pino from "pino";
import { config } from "./config";

fs.mkdirSync(config.logDir, { recursive: true });

export const logFilePath = path.join(config.logDir, "app.log");

const fileStream = pino.destination({
  dest: logFilePath,
  sync: false,
  mkdir: true
});

const streams = pino.multistream([
  { stream: process.stdout },
  { stream: fileStream }
]);

export const logger = pino(
  {
    level: config.logLevel,
    base: undefined,
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: [
        "access_token",
        "payload.access_token",
        "body.access_token",
        "event.access_token",
        "req.body.access_token",
        "job.data.payload.access_token"
      ],
      censor: "[REDACTED]"
    }
  },
  streams
);
