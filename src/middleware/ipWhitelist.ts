import type { Request, Response, NextFunction } from "express";
import { isIpAllowed } from "../services/whitelistStore";
import { getRequestIp } from "../utils/ip";
import { logger } from "../logger";

export const requireTrackIpWhitelist = (req: Request, res: Response, next: NextFunction): void => {
  const sourceIp = getRequestIp(req);
  if (!isIpAllowed(sourceIp)) {
    logger.warn({ sourceIp, path: req.path }, "Rejected by IP whitelist");
    res.status(403).json({
      ok: false,
      error: "Forbidden: source IP is not whitelisted"
    });
    return;
  }
  next();
};
