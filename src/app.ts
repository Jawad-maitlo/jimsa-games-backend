import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { env } from "./config/env";
import { getDbConnected } from "./config/db";
import { apiRateLimiter } from "./middleware/rateLimit";
import { errorHandler } from "./middleware/errorHandler";
import authRoutes from "./routes/authRoutes";
import userRoutes from "./routes/userRoutes";
import gameRoutes from "./routes/gameRoutes";
import roomRoutes from "./routes/roomRoutes";
import leaderboardRoutes from "./routes/leaderboardRoutes";
import { roomManager } from "./rooms/RoomManager";

export function createApp() {
  const app = express();

  app.set("trust proxy", 1);
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (
          env.frontendUrls.includes(origin) ||
          env.nodeEnv !== "production"
        ) {
          return callback(null, true);
        }
        return callback(new Error("Origin not allowed by CORS"));
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());
  app.use("/api", apiRateLimiter);

  app.get("/api/health", (_req, res) => {
    const live = roomManager.getActiveStats();
    res.json({
      status: "ok",
      service: "jimsa-games-backend",
      database: getDbConnected() ? "mongodb" : "in-memory-fallback",
      activeRooms: live.activeRooms,
      activePlayers: live.activePlayers,
      timestamp: new Date().toISOString(),
    });
  });

  app.use("/api/auth", authRoutes);
  app.use("/api/users", userRoutes);
  app.use("/api/games", gameRoutes);
  app.use("/api/rooms", roomRoutes);
  app.use("/api", leaderboardRoutes);

  app.use(errorHandler);
  return app;
}
