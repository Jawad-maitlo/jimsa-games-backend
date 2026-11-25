import { Router } from "express";
import {
  getGameLeaderboard,
  getGlobalLeaderboard,
  getMatchResult,
} from "../controllers/leaderboardController";

const router = Router();

router.get("/leaderboards/global", getGlobalLeaderboard);
router.get("/leaderboards/:gameId", getGameLeaderboard);
router.get("/results/:id", getMatchResult);

export default router;
