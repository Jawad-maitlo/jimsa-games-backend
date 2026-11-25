import { Request, Response } from "express";
import { GAME_CATALOG, GAME_MAP } from "../../shared/constants/games";
import { GameId } from "../../shared/types/game";

export function listGames(req: Request, res: Response): void {
  const category = typeof req.query.category === "string" ? req.query.category : "";
  const search = typeof req.query.search === "string" ? req.query.search.toLowerCase() : "";

  let games = GAME_CATALOG;
  if (category && category !== "all") {
    games = games.filter((g) => g.category === category);
  }
  if (search) {
    games = games.filter(
      (g) =>
        g.name.toLowerCase().includes(search) ||
        g.description.toLowerCase().includes(search)
    );
  }

  res.json({ games });
}

export function getGameById(req: Request, res: Response): void {
  const game = GAME_MAP[req.params.id as GameId];
  if (!game) {
    res.status(404).json({ error: "Game not found" });
    return;
  }
  res.json({ game });
}
