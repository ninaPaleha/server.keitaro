import IORedis from "ioredis";
import { config } from "./config";
import { logger } from "./logger";

export const createRedisConnection = (name: string): IORedis => {
  const client = new IORedis(config.redisUrl, {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    lazyConnect: false
  });

  client.on("connect", () => logger.info({ redis: name }, "Redis connected"));
  client.on("error", (error) => logger.error({ redis: name, error }, "Redis error"));

  return client;
};

export const redis = createRedisConnection("main");
