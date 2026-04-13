import "express";

declare global {
  namespace Express {
    interface Request {
      adminSession?: {
        sessionId: string;
        username: string;
        csrfToken: string;
        expiresAt: number;
      };
    }
  }
}

export {};
