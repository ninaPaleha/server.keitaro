import type { Request, Response, NextFunction } from "express";
import { config } from "../config";
import { logger } from "../logger";
import { getRequestIp } from "../utils/ip";
import { safeCompare } from "../utils/security";

export const requireApiKey = (req: Request, res: Response, next: NextFunction): void => {
  const incoming = req.get("x-api-key") || "";
  if (!incoming || !safeCompare(incoming, config.apiKey)) {
    logger.warn({ path: req.path, sourceIp: getRequestIp(req) }, "Rejected by API key");
    res.status(401).json({
      ok: false,
      error: "Unauthorized: invalid API key"
    });
    return;
  }
  next();
};
