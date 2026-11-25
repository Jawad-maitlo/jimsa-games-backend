import { Router } from "express";
import {
  guestLogin,
  login,
  logout,
  me,
  register,
} from "../controllers/authController";
import { requireAuth } from "../middleware/auth";
import { authRateLimiter } from "../middleware/rateLimit";

const router = Router();

router.post("/register", authRateLimiter, register);
router.post("/login", authRateLimiter, login);
router.post("/guest", authRateLimiter, guestLogin);
router.post("/logout", logout);
router.get("/me", requireAuth, me);

export default router;
