import { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { dataStore, toUserProfile } from "../services/dataStore";
import {
  clearAuthCookie,
  createGuestPayload,
  hashPassword,
  setAuthCookie,
  signAuthToken,
  verifyPassword,
} from "../services/authService";
import { AuthenticatedRequest } from "../middleware/auth";

const registerSchema = z.object({
  username: z
    .string()
    .min(3, "Username must be at least 3 characters")
    .max(20)
    .regex(/^[a-zA-Z0-9_]+$/, "Username may only contain letters, numbers, and underscores"),
  email: z.string().email("Invalid email address"),
  password: z.string().min(6, "Password must be at least 6 characters").max(100),
  displayName: z.string().min(2).max(24).optional(),
});

const loginSchema = z.object({
  identifier: z.string().min(2, "Username or email is required"),
  password: z.string().min(1, "Password is required"),
});

const guestSchema = z.object({
  displayName: z.string().min(2).max(20).optional(),
});

export async function register(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = registerSchema.parse(req.body);
    const existingEmail = await dataStore.findUserByEmailOrUsername(data.email);
    if (existingEmail) {
      res.status(409).json({ error: "Email is already registered" });
      return;
    }
    const existingUsername = await dataStore.findUserByEmailOrUsername(data.username);
    if (existingUsername) {
      res.status(409).json({ error: "Username is already taken" });
      return;
    }

    const passwordHash = await hashPassword(data.password);
    const user = await dataStore.createUser({
      username: data.username,
      email: data.email,
      passwordHash,
      displayName: data.displayName || data.username,
    });

    const token = signAuthToken({
      userId: user.id,
      username: user.username,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      isGuest: false,
    });
    setAuthCookie(res, token);

    res.status(201).json({
      user: toUserProfile(user),
      token,
    });
  } catch (err) {
    next(err);
  }
}

export async function login(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = loginSchema.parse(req.body);
    const user = await dataStore.findUserByEmailOrUsername(data.identifier);
    if (!user) {
      res.status(401).json({ error: "Invalid credentials" });
      return;
    }

    const valid = await verifyPassword(data.password, user.passwordHash);
    if (!valid) {
      res.status(401).json({ error: "Invalid credentials" });
      return;
    }

    const token = signAuthToken({
      userId: user.id,
      username: user.username,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      isGuest: false,
    });
    setAuthCookie(res, token);

    res.json({
      user: toUserProfile(user),
      token,
    });
  } catch (err) {
    next(err);
  }
}

export async function guestLogin(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = guestSchema.parse(req.body || {});
    const payload = createGuestPayload(data.displayName);
    const token = signAuthToken(payload);
    setAuthCookie(res, token);

    res.status(201).json({
      user: {
        id: payload.userId,
        username: payload.username,
        displayName: payload.displayName,
        avatarUrl: payload.avatarUrl,
        isGuest: true,
        xp: 0,
        level: 1,
        coins: 100,
        gamesPlayed: 0,
        gamesWon: 0,
        winRate: 0,
        achievements: [],
        createdAt: new Date().toISOString(),
      },
      token,
    });
  } catch (err) {
    next(err);
  }
}

export function logout(_req: Request, res: Response): void {
  clearAuthCookie(res);
  res.json({ success: true });
}

export async function me(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }

  if (req.user.isGuest) {
    res.json({
      user: {
        id: req.user.userId,
        username: req.user.username,
        displayName: req.user.displayName,
        avatarUrl: req.user.avatarUrl,
        isGuest: true,
        xp: 0,
        level: 1,
        coins: 100,
        gamesPlayed: 0,
        gamesWon: 0,
        winRate: 0,
        achievements: [],
        createdAt: new Date().toISOString(),
      },
    });
    return;
  }

  const user = await dataStore.findUserById(req.user.userId);
  if (!user) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  res.json({ user: toUserProfile(user) });
}
