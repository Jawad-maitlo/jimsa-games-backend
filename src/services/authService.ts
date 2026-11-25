import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import { Response } from "express";
import { env } from "../config/env";

export interface AuthTokenPayload {
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  isGuest?: boolean;
}

export const AUTH_COOKIE_NAME = "jimsa_token";

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(
  password: string,
  hash: string
): Promise<boolean> {
  if (!hash) return false;
  return bcrypt.compare(password, hash);
}

export function signAuthToken(payload: AuthTokenPayload): string {
  return jwt.sign(payload, env.jwtSecret, { expiresIn: "7d" });
}

export function verifyAuthToken(token: string): AuthTokenPayload | null {
  try {
    return jwt.verify(token, env.jwtSecret) as AuthTokenPayload;
  } catch {
    return null;
  }
}

export function setAuthCookie(res: Response, token: string): void {
  const isProd = env.nodeEnv === "production";
  res.cookie(AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? "none" : "lax",
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: "/",
  });
}

export function clearAuthCookie(res: Response): void {
  const isProd = env.nodeEnv === "production";
  res.clearCookie(AUTH_COOKIE_NAME, {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? "none" : "lax",
    path: "/",
  });
}

export function createGuestPayload(displayName?: string): AuthTokenPayload {
  const suffix = crypto.randomBytes(2).toString("hex").toUpperCase();
  const cleanName =
    displayName && displayName.trim().length >= 2
      ? displayName.trim().slice(0, 20)
      : `Guest_${suffix}`;
  const userId = `guest_${crypto.randomBytes(6).toString("hex")}`;
  return {
    userId,
    username: `guest_${suffix.toLowerCase()}`,
    displayName: cleanName,
    avatarUrl: cleanName.slice(0, 2).toUpperCase(),
    isGuest: true,
  };
}
