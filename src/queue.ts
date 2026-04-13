import { Queue } from "bullmq";
import { config } from "./config";
import { logger } from "./logger";
import { createRedisConnection } from "./redis";
import type { QueueJobData } from "./types";

const queueConnection = createRedisConnection("queue");

export const capiQueue = new Queue<QueueJobData>(config.queueName, {
  connection: queueConnection,
  defaultJobOptions: {
    attempts: config.queueAttempts,
    backoff: {
      type: "exponential",
      delay: config.queueBackoffMs
    },
    removeOnComplete: {
      count: 1000
    },
    removeOnFail: {
      count: 5000
    }
  }
});

capiQueue.on("error", (error) => {
  logger.error({ error }, "Queue error");
});

export const enqueueEvent = async (data: QueueJobData) => {
  return capiQueue.add("send-to-meta", data);
};

export const closeQueue = async (): Promise<void> => {
  await capiQueue.close();
  await queueConnection.quit();
};
