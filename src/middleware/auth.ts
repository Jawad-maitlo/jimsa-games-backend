import { Request, Response, NextFunction } from "express";
import {
  AUTH_COOKIE_NAME,
  AuthTokenPayload,
  verifyAuthToken,
} from "../services/authService";

export interface AuthenticatedRequest extends Request {
  user?: AuthTokenPayload;
}

export function extractTokenFromRequest(req: Request): string | null {
  const cookieToken = req.cookies?.[AUTH_COOKIE_NAME];
  if (cookieToken) return cookieToken;

  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    return authHeader.slice(7);
  }
  return null;
}

export function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const token = extractTokenFromRequest(req);
  if (!token) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }

  const payload = verifyAuthToken(token);
  if (!payload) {
    res.status(401).json({ error: "Invalid or expired session token" });
    return;
  }

  req.user = payload;
  next();
}

export function optionalAuth(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
): void {
  const token = extractTokenFromRequest(req);
  if (token) {
    const payload = verifyAuthToken(token);
    if (payload) req.user = payload;
  }
  next();
}
