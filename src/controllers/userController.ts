import { Response, NextFunction } from "express";
import { z } from "zod";
import { AuthenticatedRequest } from "../middleware/auth";
import { dataStore, toUserProfile } from "../services/dataStore";

const updateProfileSchema = z.object({
  displayName: z.string().min(2).max(24).optional(),
  avatarUrl: z.string().max(300).optional(),
});

export async function getUserProfile(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const user = await dataStore.findUserById(req.params.id);
  if (!user) {
    res.status(404).json({ error: "Player profile not found" });
    return;
  }
  const profile = toUserProfile(user);
  delete profile.email;
  res.json({ user: profile });
}

export async function updateMyProfile(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user || req.user.isGuest) {
      res.status(403).json({ error: "Create an account to customize your profile" });
      return;
    }
    const data = updateProfileSchema.parse(req.body);
    const updated = await dataStore.updateUserProfile(req.user.userId, data);
    if (!updated) {
      res.status(404).json({ error: "User not found" });
      return;
    }
    res.json({ user: toUserProfile(updated) });
  } catch (err) {
    next(err);
  }
}

export async function getMyStats(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  if (req.user.isGuest) {
    res.json({
      xp: 0,
      level: 1,
      coins: 100,
      gamesPlayed: 0,
      gamesWon: 0,
      winRate: 0,
      achievements: [],
    });
    return;
  }
  const user = await dataStore.findUserById(req.user.userId);
  if (!user) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  const profile = toUserProfile(user);
  res.json({
    xp: profile.xp,
    level: profile.level,
    coins: profile.coins,
    gamesPlayed: profile.gamesPlayed,
    gamesWon: profile.gamesWon,
    winRate: profile.winRate,
    achievements: profile.achievements,
  });
}

export async function getMyMatches(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const matches = await dataStore.getUserMatches(req.user.userId);
  res.json({ matches });
}
