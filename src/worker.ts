import { QueueEvents, UnrecoverableError, Worker } from "bullmq";
import { config } from "./config";
import { logger } from "./logger";
import { initDb } from "./db";
import { createRedisConnection } from "./redis";
import { sendEventToMeta, MetaApiError } from "./meta";
import type { QueueJobData } from "./types";
import {
  markEventFailed,
  markEventProcessing,
  markEventRetrying,
  markEventSent,
  resetProcessingEvents
} from "./services/eventStore";

initDb();

const restored = resetProcessingEvents();
if (restored > 0) {
  logger.warn({ restored }, "Recovered processing events back to queued state");
}

const workerConnection = createRedisConnection("worker");
const queueEventsConnection = createRedisConnection("worker-events");

const worker = new Worker<QueueJobData>(
  config.queueName,
  async (job) => {
    const { eventDbId, payload } = job.data;
    markEventProcessing(eventDbId);

    try {
      const result = await sendEventToMeta(payload);
      markEventSent(eventDbId, result.statusCode, result.responseBody);
      logger.info(
        {
          eventDbId,
          event_id: payload.event_id,
          event_name: payload.event_name,
          statusCode: result.statusCode
        },
        "Event delivered to Meta"
      );
      return result;
    } catch (error) {
      if (error instanceof MetaApiError && !error.retryable) {
        throw new UnrecoverableError(error.message);
      }
      throw error;
    }
  },
  {
    connection: workerConnection,
    concurrency: config.queueConcurrency
  }
);

const queueEvents = new QueueEvents(config.queueName, {
  connection: queueEventsConnection
});

worker.on("ready", () => {
  logger.info(
    { queue: config.queueName, concurrency: config.queueConcurrency },
    "Worker started and ready"
  );
});

worker.on("error", (error) => {
  logger.error({ error }, "Worker runtime error");
});

worker.on("failed", async (job, error) => {
  if (!job) {
    logger.error({ error }, "Worker failed with missing job context");
    return;
  }

  const maxAttempts = job.opts.attempts ?? 1;
  const attemptsMade = job.attemptsMade;
  const eventDbId = job.data.eventDbId;
  const message = (error as Error).message;

  const isFinal = error instanceof UnrecoverableError || attemptsMade >= maxAttempts;

  if (isFinal) {
    let statusCode: number | undefined;
    let responseBody: string | undefined;
    if (error instanceof MetaApiError) {
      statusCode = error.statusCode;
      responseBody = error.responseBody;
    }
    markEventFailed(eventDbId, message, statusCode, responseBody);
    logger.error(
      {
        eventDbId,
        event_id: job.data.payload.event_id,
        attemptsMade,
        maxAttempts,
        error: message
      },
      "Event permanently failed"
    );
    return;
  }

  markEventRetrying(eventDbId, `Retry ${attemptsMade}/${maxAttempts}: ${message}`);
  logger.warn(
    {
      eventDbId,
      event_id: job.data.payload.event_id,
      attemptsMade,
      maxAttempts,
      error: message
    },
    "Event failed temporarily; will retry"
  );
});

queueEvents.on("error", (error) => {
  logger.error({ error }, "QueueEvents error");
});

const shutdown = async (signal: string): Promise<void> => {
  logger.info({ signal }, "Worker shutdown signal received");
  await worker.close();
  await queueEvents.close();
  await workerConnection.quit();
  await queueEventsConnection.quit();
  logger.info("Worker shutdown complete");
  process.exit(0);
};

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
