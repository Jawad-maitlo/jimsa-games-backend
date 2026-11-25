import { Router } from "express";
import { getGameById, listGames } from "../controllers/gameController";

const router = Router();

router.get("/", listGames);
router.get("/:id", getGameById);

export default router;
