import crypto from "crypto";

export const safeCompare = (a: string, b: string): boolean => {
  const aBuffer = Buffer.from(a);
  const bBuffer = Buffer.from(b);

  if (aBuffer.length !== bBuffer.length) {
    return false;
  }
  return crypto.timingSafeEqual(aBuffer, bBuffer);
};

export const randomToken = (bytes = 32): string => crypto.randomBytes(bytes).toString("hex");
