import { z } from "zod";
import { maskSecret } from "./utils/mask";

export const allowedEventNames = ["Lead", "Purchase"] as const;
export const allowedStatuses = ["queued", "processing", "sent", "failed", "duplicate"] as const;

export type AllowedEventName = (typeof allowedEventNames)[number];
export type EventStatus = (typeof allowedStatuses)[number];

export const incomingEventSchema = z
  .object({
    pixel_id: z
      .union([z.string(), z.number()])
      .transform((value) => String(value))
      .pipe(z.string().min(8).max(32)),
    access_token: z.string().min(10),
    event_name: z.enum(allowedEventNames),
    event_id: z.string().min(3).max(200),
    event_time: z.coerce.number().int().optional(),
    value: z.coerce.number().nonnegative().optional(),
    currency: z.string().length(3).optional(),
    fbp: z.string().max(500).optional(),
    fbc: z.string().max(500).optional(),
    ip: z.string().max(64).optional(),
    user_agent: z.string().max(1000).optional(),
    event_source_url: z.string().max(2000).optional(),
    test_event_code: z.string().max(128).optional()
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.event_name === "Purchase" && (value.value === undefined || value.value <= 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["value"],
        message: "Purchase requires value > 0"
      });
    }
  });

export type IncomingEvent = z.infer<typeof incomingEventSchema>;

export interface QueueJobData {
  eventDbId: number;
  payload: IncomingEvent;
}

export interface TrackResponse {
  status: "queued" | "duplicate";
  event_id: string;
  message?: string;
}

export const sanitizeIncomingEventForLog = (event: Partial<IncomingEvent>) => ({
  ...event,
  access_token: event.access_token ? maskSecret(event.access_token, 6, 4) : undefined
});
