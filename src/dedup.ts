import { config } from "./config";
import { redis } from "./redis";

const dedupKey = (eventId: string): string => `dedup:event_id:${eventId}`;

export const reserveEventId = async (eventId: string): Promise<boolean> => {
  const result = await redis.set(dedupKey(eventId), "1", "EX", config.dedupTtlSeconds, "NX");
  return result === "OK";
};

export const releaseEventIdReservation = async (eventId: string): Promise<void> => {
  await redis.del(dedupKey(eventId));
};
