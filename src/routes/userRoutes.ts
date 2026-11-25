import { Router } from "express";
import {
  getMyMatches,
  getMyStats,
  getUserProfile,
  updateMyProfile,
} from "../controllers/userController";
import { requireAuth } from "../middleware/auth";

const router = Router();

router.patch("/me", requireAuth, updateMyProfile);
router.get("/me/stats", requireAuth, getMyStats);
router.get("/me/matches", requireAuth, getMyMatches);
router.get("/:id", getUserProfile);

export default router;
