import crypto from "crypto";
import { getDbConnected } from "../config/db";
import { UserModel } from "../models/User";
import { ResultModel } from "../models/Result";
import { WalletTransactionModel } from "../models/WalletTransaction";
import { RoomRecordModel } from "../models/RoomRecord";
import {
  LeaderboardEntry,
  MatchResultSummary,
  UserProfile,
} from "../../shared/types/user";
import { GAME_MAP } from "../../shared/constants/games";
import { GameId, GamePlayerResult } from "../../shared/types/game";

export interface StoredUser {
  id: string;
  username: string;
  email: string;
  passwordHash: string;
  displayName: string;
  avatarUrl: string;
  xp: number;
  level: number;
  coins: number;
  gamesPlayed: number;
  gamesWon: number;
  achievements: string[];
  createdAt: string;
}

export interface StoredResult {
  id: string;
  roomId: string;
  gameId: GameId;
  players: GamePlayerResult[];
  startedAt: string;
  finishedAt: string;
  durationSeconds: number;
}

// Pre-seeded realistic leaderboard players matching UI aesthetic for instant demo vibrancy
const SEED_USERS: StoredUser[] = [
  {
    id: "seed-1",
    username: "gamemaster101",
    email: "gamemaster101@jimsagames.local",
    passwordHash: "",
    displayName: "GameMaster101",
    avatarUrl: "GM",
    xp: 125430,
    level: 48,
    coins: 9400,
    gamesPlayed: 312,
    gamesWon: 198,
    achievements: ["First Victory", "Arena Veteran", "Glass Survivor", "Grandmaster"],
    createdAt: new Date("2025-01-12T10:00:00Z").toISOString(),
  },
  {
    id: "seed-2",
    username: "proplayerx",
    email: "proplayerx@jimsagames.local",
    passwordHash: "",
    displayName: "ProPlayerX",
    avatarUrl: "PX",
    xp: 112750,
    level: 44,
    coins: 8120,
    gamesPlayed: 280,
    gamesWon: 171,
    achievements: ["First Victory", "Card Shark", "Red Light Runner"],
    createdAt: new Date("2025-02-04T10:00:00Z").toISOString(),
  },
  {
    id: "seed-3",
    username: "legendary7",
    email: "legendary7@jimsagames.local",
    passwordHash: "",
    displayName: "Legendary7",
    avatarUrl: "L7",
    xp: 98210,
    level: 39,
    coins: 6500,
    gamesPlayed: 245,
    gamesWon: 142,
    achievements: ["First Victory", "Ludo Champion", "Master Mind"],
    createdAt: new Date("2025-03-19T10:00:00Z").toISOString(),
  },
  {
    id: "seed-4",
    username: "neonviper",
    email: "neonviper@jimsagames.local",
    passwordHash: "",
    displayName: "NeonViper",
    avatarUrl: "NV",
    xp: 84600,
    level: 35,
    coins: 5210,
    gamesPlayed: 210,
    gamesWon: 118,
    achievements: ["First Victory", "Speed Solver"],
    createdAt: new Date("2025-04-22T10:00:00Z").toISOString(),
  },
  {
    id: "seed-5",
    username: "skywalker99",
    email: "skywalker99@jimsagames.local",
    passwordHash: "",
    displayName: "SkyWalker99",
    avatarUrl: "SW",
    xp: 73150,
    level: 31,
    coins: 4180,
    gamesPlayed: 189,
    gamesWon: 97,
    achievements: ["First Victory"],
    createdAt: new Date("2025-05-10T10:00:00Z").toISOString(),
  },
];

const memoryUsers = new Map<string, StoredUser>(
  SEED_USERS.map((u) => [u.id, { ...u }])
);
const memoryResults: StoredResult[] = [];

export function calculateLevel(xp: number): number {
  return Math.max(1, Math.floor(Math.sqrt(xp / 100)) + 1);
}

export function toUserProfile(u: StoredUser): UserProfile {
  return {
    id: u.id,
    username: u.username,
    email: u.email,
    displayName: u.displayName,
    avatarUrl: u.avatarUrl || u.displayName.slice(0, 2).toUpperCase(),
    xp: u.xp,
    level: u.level,
    coins: u.coins,
    gamesPlayed: u.gamesPlayed,
    gamesWon: u.gamesWon,
    winRate: u.gamesPlayed > 0 ? Math.round((u.gamesWon / u.gamesPlayed) * 100) : 0,
    achievements: u.achievements,
    createdAt: u.createdAt,
  };
}

export const dataStore = {
  async findUserByEmailOrUsername(identifier: string): Promise<StoredUser | null> {
    const clean = identifier.trim().toLowerCase();
    if (getDbConnected()) {
      const doc = await UserModel.findOne({
        $or: [{ email: clean }, { username: clean }],
      }).lean<any>();
      if (!doc) return null;
      return {
        id: String(doc._id),
        username: doc.username,
        email: doc.email,
        passwordHash: doc.passwordHash,
        displayName: doc.displayName,
        avatarUrl: doc.avatarUrl || "",
        xp: doc.xp || 0,
        level: doc.level || 1,
        coins: doc.coins || 0,
        gamesPlayed: doc.gamesPlayed || 0,
        gamesWon: doc.gamesWon || 0,
        achievements: doc.achievements || [],
        createdAt: new Date(doc.createdAt).toISOString(),
      };
    }

    for (const user of memoryUsers.values()) {
      if (user.email === clean || user.username === clean) {
        return user;
      }
    }
    return null;
  },

  async findUserById(id: string): Promise<StoredUser | null> {
    if (id.startsWith("guest_") || id.startsWith("bot_")) return null;
    if (getDbConnected()) {
      try {
        const doc = await UserModel.findById(id).lean<any>();
        if (!doc) return null;
        return {
          id: String(doc._id),
          username: doc.username,
          email: doc.email,
          passwordHash: doc.passwordHash,
          displayName: doc.displayName,
          avatarUrl: doc.avatarUrl || "",
          xp: doc.xp || 0,
          level: doc.level || 1,
          coins: doc.coins || 0,
          gamesPlayed: doc.gamesPlayed || 0,
          gamesWon: doc.gamesWon || 0,
          achievements: doc.achievements || [],
          createdAt: new Date(doc.createdAt).toISOString(),
        };
      } catch {
        return null;
      }
    }
    return memoryUsers.get(id) || null;
  },

  async createUser(input: {
    username: string;
    email: string;
    passwordHash: string;
    displayName: string;
  }): Promise<StoredUser> {
    const username = input.username.trim().toLowerCase();
    const email = input.email.trim().toLowerCase();
    const avatarUrl = input.displayName.trim().slice(0, 2).toUpperCase();

    if (getDbConnected()) {
      const doc = await UserModel.create({
        username,
        email,
        passwordHash: input.passwordHash,
        displayName: input.displayName.trim(),
        avatarUrl,
        xp: 0,
        level: 1,
        coins: 250,
        gamesPlayed: 0,
        gamesWon: 0,
        achievements: ["Arena Newcomer"],
      });
      return {
        id: String(doc._id),
        username: doc.username,
        email: doc.email,
        passwordHash: doc.passwordHash,
        displayName: doc.displayName,
        avatarUrl: doc.avatarUrl,
        xp: doc.xp,
        level: doc.level,
        coins: doc.coins,
        gamesPlayed: doc.gamesPlayed,
        gamesWon: doc.gamesWon,
        achievements: doc.achievements,
        createdAt: doc.createdAt.toISOString(),
      };
    }

    const user: StoredUser = {
      id: `usr_${crypto.randomBytes(8).toString("hex")}`,
      username,
      email,
      passwordHash: input.passwordHash,
      displayName: input.displayName.trim(),
      avatarUrl,
      xp: 0,
      level: 1,
      coins: 250,
      gamesPlayed: 0,
      gamesWon: 0,
      achievements: ["Arena Newcomer"],
      createdAt: new Date().toISOString(),
    };
    memoryUsers.set(user.id, user);
    return user;
  },

  async updateUserProfile(
    userId: string,
    updates: { displayName?: string; avatarUrl?: string }
  ): Promise<StoredUser | null> {
    if (getDbConnected()) {
      const doc = await UserModel.findByIdAndUpdate(
        userId,
        { $set: updates },
        { new: true }
      ).lean<any>();
      if (!doc) return null;
      return {
        id: String(doc._id),
        username: doc.username,
        email: doc.email,
        passwordHash: doc.passwordHash,
        displayName: doc.displayName,
        avatarUrl: doc.avatarUrl || "",
        xp: doc.xp || 0,
        level: doc.level || 1,
        coins: doc.coins || 0,
        gamesPlayed: doc.gamesPlayed || 0,
        gamesWon: doc.gamesWon || 0,
        achievements: doc.achievements || [],
        createdAt: new Date(doc.createdAt).toISOString(),
      };
    }

    const existing = memoryUsers.get(userId);
    if (!existing) return null;
    if (updates.displayName) existing.displayName = updates.displayName;
    if (updates.avatarUrl !== undefined) existing.avatarUrl = updates.avatarUrl;
    return existing;
  },

  async saveRoomSnapshot(room: {
    roomId: string;
    pin: string;
    gameId: string;
    hostId: string;
    visibility: "public" | "private";
    status: string;
    maxPlayers: number;
    settings: Record<string, unknown>;
    finishedAt?: Date | null;
  }): Promise<void> {
    if (!getDbConnected()) return;
    try {
      await RoomRecordModel.findOneAndUpdate(
        { roomId: room.roomId },
        { $set: room },
        { upsert: true }
      );
    } catch {
      // Non-fatal persistence log
    }
  },

  async saveMatchResult(input: {
    roomId: string;
    gameId: GameId;
    players: GamePlayerResult[];
    startedAt: number;
    finishedAt: number;
  }): Promise<StoredResult> {
    const durationSeconds = Math.max(
      1,
      Math.round((input.finishedAt - input.startedAt) / 1000)
    );
    let resultId = `res_${crypto.randomBytes(6).toString("hex")}`;

    if (getDbConnected()) {
      const doc = await ResultModel.create({
        roomId: input.roomId,
        gameId: input.gameId,
        players: input.players,
        startedAt: new Date(input.startedAt),
        finishedAt: new Date(input.finishedAt),
        durationSeconds,
      });
      resultId = String(doc._id);
    }

    const stored: StoredResult = {
      id: resultId,
      roomId: input.roomId,
      gameId: input.gameId,
      players: input.players,
      startedAt: new Date(input.startedAt).toISOString(),
      finishedAt: new Date(input.finishedAt).toISOString(),
      durationSeconds,
    };

    if (!getDbConnected()) {
      memoryResults.unshift(stored);
      if (memoryResults.length > 200) memoryResults.pop();
    }

    // Apply XP, coins, stats, and achievements for registered users
    for (const p of input.players) {
      if (p.userId.startsWith("guest_") || p.userId.startsWith("bot_")) continue;
      const isWinner = p.result === "winner";
      await this.applyPlayerReward(
        p.userId,
        p.xpEarned,
        p.coinsEarned,
        isWinner,
        input.gameId,
        resultId
      );
    }

    return stored;
  },

  async applyPlayerReward(
    userId: string,
    xpGain: number,
    coinsGain: number,
    won: boolean,
    gameId: GameId,
    matchId: string
  ): Promise<void> {
    const gameAchievementMap: Partial<Record<GameId, string>> = {
      "red-light-green-light": "Red Light Runner",
      "glass-bridge": "Glass Survivor",
      chess: "Grandmaster",
      ludo: "Ludo Champion",
      "card-clash": "Card Shark",
      "trust-or-betray": "Master Manipulator",
      "treasure-hunt": "Treasure Seeker",
    };

    if (getDbConnected()) {
      const doc = await UserModel.findById(userId);
      if (!doc) return;
      doc.xp += xpGain;
      doc.level = calculateLevel(doc.xp);
      doc.coins += coinsGain;
      doc.gamesPlayed += 1;
      if (won) {
        doc.gamesWon += 1;
        if (!doc.achievements.includes("First Victory")) {
          doc.achievements.push("First Victory");
        }
        const badge = gameAchievementMap[gameId];
        if (badge && !doc.achievements.includes(badge)) {
          doc.achievements.push(badge);
        }
      }
      if (doc.gamesPlayed >= 5 && !doc.achievements.includes("Arena Veteran")) {
        doc.achievements.push("Arena Veteran");
      }
      await doc.save();
      if (coinsGain > 0) {
        await WalletTransactionModel.create({
          userId,
          type: "earn",
          amount: coinsGain,
          reason: `Match reward (${gameId})`,
          matchId,
        });
      }
      return;
    }

    const u = memoryUsers.get(userId);
    if (!u) return;
    u.xp += xpGain;
    u.level = calculateLevel(u.xp);
    u.coins += coinsGain;
    u.gamesPlayed += 1;
    if (won) {
      u.gamesWon += 1;
      if (!u.achievements.includes("First Victory")) {
        u.achievements.push("First Victory");
      }
      const badge = gameAchievementMap[gameId];
      if (badge && !u.achievements.includes(badge)) {
        u.achievements.push(badge);
      }
    }
    if (u.gamesPlayed >= 5 && !u.achievements.includes("Arena Veteran")) {
      u.achievements.push("Arena Veteran");
    }
  },

  async getGlobalLeaderboard(limit = 20): Promise<LeaderboardEntry[]> {
    let users: StoredUser[] = [];
    if (getDbConnected()) {
      const docs = await UserModel.find()
        .sort({ xp: -1 })
        .limit(limit)
        .lean<any[]>();
      users = docs.map((d) => ({
        id: String(d._id),
        username: d.username,
        email: d.email,
        passwordHash: "",
        displayName: d.displayName,
        avatarUrl: d.avatarUrl || d.displayName.slice(0, 2).toUpperCase(),
        xp: d.xp || 0,
        level: d.level || 1,
        coins: d.coins || 0,
        gamesPlayed: d.gamesPlayed || 0,
        gamesWon: d.gamesWon || 0,
        achievements: d.achievements || [],
        createdAt: new Date(d.createdAt).toISOString(),
      }));
      if (users.length === 0) {
        users = [...SEED_USERS];
      }
    } else {
      users = Array.from(memoryUsers.values())
        .sort((a, b) => b.xp - a.xp)
        .slice(0, limit);
    }

    return users.map((u, idx) => ({
      rank: idx + 1,
      userId: u.id,
      username: u.username,
      displayName: u.displayName,
      avatarUrl: u.avatarUrl || u.displayName.slice(0, 2).toUpperCase(),
      score: u.xp,
      xp: u.xp,
      level: u.level,
      gamesWon: u.gamesWon,
      gamesPlayed: u.gamesPlayed,
      winRate: u.gamesPlayed > 0 ? Math.round((u.gamesWon / u.gamesPlayed) * 100) : 0,
    }));
  },

  async getGameLeaderboard(gameId: GameId, limit = 20): Promise<LeaderboardEntry[]> {
    let results: StoredResult[] = [];
    if (getDbConnected()) {
      const docs = await ResultModel.find({ gameId })
        .sort({ finishedAt: -1 })
        .limit(200)
        .lean<any[]>();
      results = docs.map((d) => ({
        id: String(d._id),
        roomId: d.roomId,
        gameId: d.gameId,
        players: d.players,
        startedAt: new Date(d.startedAt).toISOString(),
        finishedAt: new Date(d.finishedAt).toISOString(),
        durationSeconds: d.durationSeconds,
      }));
    } else {
      results = memoryResults.filter((r) => r.gameId === gameId);
    }

    const stats = new Map<
      string,
      { displayName: string; score: number; wins: number; played: number }
    >();

    for (const r of results) {
      for (const p of r.players) {
        if (p.userId.startsWith("bot_")) continue;
        const curr = stats.get(p.userId) || {
          displayName: p.displayName,
          score: 0,
          wins: 0,
          played: 0,
        };
        curr.score += p.score;
        curr.played += 1;
        if (p.result === "winner") curr.wins += 1;
        stats.set(p.userId, curr);
      }
    }

    if (stats.size === 0) {
      return this.getGlobalLeaderboard(Math.min(limit, 5));
    }

    return Array.from(stats.entries())
      .sort((a, b) => b[1].wins - a[1].wins || b[1].score - a[1].score)
      .slice(0, limit)
      .map(([userId, s], idx) => ({
        rank: idx + 1,
        userId,
        username: s.displayName.toLowerCase().replace(/\s+/g, ""),
        displayName: s.displayName,
        avatarUrl: s.displayName.slice(0, 2).toUpperCase(),
        score: s.score,
        xp: s.score,
        level: calculateLevel(s.score),
        gamesWon: s.wins,
        gamesPlayed: s.played,
        winRate: s.played > 0 ? Math.round((s.wins / s.played) * 100) : 0,
      }));
  },

  async getUserMatches(userId: string, limit = 15): Promise<MatchResultSummary[]> {
    let docs: StoredResult[] = [];
    if (getDbConnected()) {
      const raw = await ResultModel.find({ "players.userId": userId })
        .sort({ finishedAt: -1 })
        .limit(limit)
        .lean<any[]>();
      docs = raw.map((d) => ({
        id: String(d._id),
        roomId: d.roomId,
        gameId: d.gameId,
        players: d.players,
        startedAt: new Date(d.startedAt).toISOString(),
        finishedAt: new Date(d.finishedAt).toISOString(),
        durationSeconds: d.durationSeconds,
      }));
    } else {
      docs = memoryResults
        .filter((r) => r.players.some((p) => p.userId === userId))
        .slice(0, limit);
    }

    return docs.map((d) => ({
      id: d.id,
      roomId: d.roomId,
      gameId: d.gameId,
      gameName: GAME_MAP[d.gameId]?.name || d.gameId,
      players: d.players,
      startedAt: d.startedAt,
      finishedAt: d.finishedAt,
      durationSeconds: d.durationSeconds,
    }));
  },

  async getResultById(id: string): Promise<MatchResultSummary | null> {
    if (getDbConnected()) {
      try {
        const d = await ResultModel.findById(id).lean<any>();
        if (!d) return null;
        return {
          id: String(d._id),
          roomId: d.roomId,
          gameId: d.gameId,
          gameName: GAME_MAP[d.gameId as GameId]?.name || d.gameId,
          players: d.players,
          startedAt: new Date(d.startedAt).toISOString(),
          finishedAt: new Date(d.finishedAt).toISOString(),
          durationSeconds: d.durationSeconds,
        };
      } catch {
        return null;
      }
    }
    const found = memoryResults.find((r) => r.id === id);
    if (!found) return null;
    return {
      id: found.id,
      roomId: found.roomId,
      gameId: found.gameId,
      gameName: GAME_MAP[found.gameId]?.name || found.gameId,
      players: found.players,
      startedAt: found.startedAt,
      finishedAt: found.finishedAt,
      durationSeconds: found.durationSeconds,
    };
  },
};
