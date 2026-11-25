import { Request, Response } from "express";
import { dataStore } from "../services/dataStore";
import { GAME_MAP } from "../../shared/constants/games";
import { GameId } from "../../shared/types/game";

export async function getGlobalLeaderboard(
  req: Request,
  res: Response
): Promise<void> {
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
  const leaderboard = await dataStore.getGlobalLeaderboard(limit);
  res.json({ leaderboard });
}

export async function getGameLeaderboard(
  req: Request,
  res: Response
): Promise<void> {
  const gameId = req.params.gameId as GameId;
  if (!GAME_MAP[gameId]) {
    res.status(404).json({ error: "Invalid game ID" });
    return;
  }
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
  const leaderboard = await dataStore.getGameLeaderboard(gameId, limit);
  res.json({ gameId, leaderboard });
}

export async function getMatchResult(
  req: Request,
  res: Response
): Promise<void> {
  const result = await dataStore.getResultById(req.params.id);
  if (!result) {
    res.status(404).json({ error: "Match result not found" });
    return;
  }
  res.json({ result });
}
