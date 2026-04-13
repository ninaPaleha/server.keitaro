import net from "net";
import type { Request } from "express";

export const normalizeIp = (input: string): string => {
  const trimmed = input.trim();
  const first = trimmed.split(",")[0]?.trim() ?? trimmed;
  if (first === "::1") {
    return "127.0.0.1";
  }
  if (first.startsWith("::ffff:")) {
    return first.replace("::ffff:", "");
  }
  return first;
};

export const getRequestIp = (req: Request): string => {
  const candidate = req.ip || req.socket.remoteAddress || "";
  return normalizeIp(candidate);
};

export const isValidIp = (ip: string): boolean => net.isIP(ip) !== 0;
