import { config } from "./config";
import type { IncomingEvent } from "./types";
import { truncateText } from "./utils/mask";

export class MetaApiError extends Error {
  public readonly statusCode?: number;
  public readonly retryable: boolean;
  public readonly responseBody?: string;

  constructor(message: string, retryable: boolean, statusCode?: number, responseBody?: string) {
    super(message);
    this.name = "MetaApiError";
    this.retryable = retryable;
    this.statusCode = statusCode;
    this.responseBody = responseBody;
  }
}

export const normalizeEventTime = (
  incomingEventTime: number | undefined,
  nowUnix = Math.floor(Date.now() / 1000)
): { eventTime: number; normalized: boolean; reason?: string } => {
  if (!incomingEventTime) {
    return { eventTime: nowUnix, normalized: true, reason: "missing" };
  }

  if (incomingEventTime > nowUnix + config.eventTimeFutureToleranceSeconds) {
    return { eventTime: nowUnix, normalized: true, reason: "future" };
  }

  if (incomingEventTime < nowUnix - config.eventTimeMaxAgeSeconds) {
    return { eventTime: nowUnix, normalized: true, reason: "too_old" };
  }

  return { eventTime: incomingEventTime, normalized: false };
};

const createMetaPayload = (event: IncomingEvent) => {
  const userData: Record<string, string> = {};
  if (event.ip) {
    userData.client_ip_address = event.ip;
  }
  if (event.user_agent) {
    userData.client_user_agent = event.user_agent;
  }
  if (event.fbp) {
    userData.fbp = event.fbp;
  }
  if (event.fbc) {
    userData.fbc = event.fbc;
  }

  const payload: Record<string, unknown> = {
    data: [
      {
        event_name: event.event_name,
        event_time: event.event_time,
        event_id: event.event_id,
        action_source: "website",
        event_source_url: event.event_source_url,
        user_data: userData,
        custom_data: {
          value: event.value ?? 0,
          currency: (event.currency ?? "USD").toUpperCase()
        }
      }
    ]
  };

  if (event.test_event_code) {
    payload.test_event_code = event.test_event_code;
  }

  return payload;
};

export interface MetaSuccessResult {
  statusCode: number;
  responseBody: string;
}

export const sendEventToMeta = async (event: IncomingEvent): Promise<MetaSuccessResult> => {
  const url = `https://graph.facebook.com/${config.metaGraphVersion}/${encodeURIComponent(
    event.pixel_id
  )}/events?access_token=${encodeURIComponent(event.access_token)}`;

  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(createMetaPayload(event))
    });
  } catch (error) {
    throw new MetaApiError(
      `Network error while calling Meta API: ${(error as Error).message}`,
      true
    );
  }

  const responseBody = truncateText(await response.text(), 2000);

  if (!response.ok) {
    const retryable = response.status === 429 || response.status >= 500;
    throw new MetaApiError(
      `Meta API error ${response.status}`,
      retryable,
      response.status,
      responseBody
    );
  }

  return {
    statusCode: response.status,
    responseBody
  };
};
