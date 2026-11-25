import { Response, NextFunction } from "express";
import { z } from "zod";
import { AuthenticatedRequest } from "../middleware/auth";
import { roomManager } from "../rooms/RoomManager";
import { GameId } from "../../shared/types/game";

const createRoomSchema = z.object({
  gameId: z.enum([
    "red-light-green-light",
    "glass-bridge",
    "chess",
    "ludo",
    "card-clash",
    "trust-or-betray",
    "treasure-hunt",
  ]),
  visibility: z.enum(["public", "private"]).optional(),
  maxPlayers: z.number().int().min(2).max(30).optional(),
  settings: z.record(z.any()).optional(),
});

const joinRoomSchema = z.object({
  pin: z.string().min(4).max(12),
});

export function listPublicRooms(_req: AuthenticatedRequest, res: Response): void {
  res.json({ rooms: roomManager.listPublicRooms() });
}

export function createRoom(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  try {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }
    const data = createRoomSchema.parse(req.body);
    const room = roomManager.createRoom({
      gameId: data.gameId as GameId,
      host: {
        id: req.user.userId,
        username: req.user.username,
        displayName: req.user.displayName,
        avatarUrl: req.user.avatarUrl,
      },
      visibility: data.visibility,
      maxPlayers: data.maxPlayers,
      settings: data.settings,
    });

    res.status(201).json({ room: roomManager.serializeRoom(room) });
  } catch (err) {
    next(err);
  }
}

export function getRoomDetails(req: AuthenticatedRequest, res: Response): void {
  const room =
    roomManager.getRoomById(req.params.id) ||
    roomManager.getRoomByPin(req.params.id);
  if (!room) {
    res.status(404).json({ error: "Room not found" });
    return;
  }
  res.json({ room: roomManager.serializeRoom(room) });
}

export function joinRoomByPin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  try {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }
    const { pin } = joinRoomSchema.parse(req.body);
    const room = roomManager.joinRoom(pin, {
      id: req.user.userId,
      username: req.user.username,
      displayName: req.user.displayName,
      avatarUrl: req.user.avatarUrl,
    });
    res.json({ room: roomManager.serializeRoom(room) });
  } catch (err) {
    if (err instanceof Error && err.message.includes("Room")) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
}

export function closeRoom(req: AuthenticatedRequest, res: Response): void {
  if (!req.user) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }
  const room = roomManager.getRoomById(req.params.id);
  if (!room) {
    res.status(404).json({ error: "Room not found" });
    return;
  }
  if (room.hostId !== req.user.userId) {
    res.status(403).json({ error: "Only the room host can close this room" });
    return;
  }
  roomManager.closeRoom(room.id);
  res.json({ success: true });
}
