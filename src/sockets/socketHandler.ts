import crypto from "crypto";
import { Server, Socket } from "socket.io";
import { SOCKET_EVENTS } from "../../shared/events/socketEvents";
import { ChatMessagePayload, ReactionPayload } from "../../shared/types/room";
import {
  AUTH_COOKIE_NAME,
  AuthTokenPayload,
  verifyAuthToken,
} from "../services/authService";
import { roomManager } from "../rooms/RoomManager";

interface AuthedSocket extends Socket {
  data: {
    user?: AuthTokenPayload;
    currentRoomId?: string;
    eventTimestamps?: number[];
  };
}

function parseCookies(cookieHeader?: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  cookieHeader.split(";").forEach((part) => {
    const [k, ...rest] = part.trim().split("=");
    if (k) result[k] = decodeURIComponent(rest.join("="));
  });
  return result;
}

function checkSocketRateLimit(socket: AuthedSocket, maxPerSecond = 40): boolean {
  const now = Date.now();
  const list = (socket.data.eventTimestamps || []).filter((t) => now - t < 1000);
  if (list.length >= maxPerSecond) return false;
  list.push(now);
  socket.data.eventTimestamps = list;
  return true;
}

export function initializeSockets(io: Server): void {
  roomManager.attachIO(io);

  io.use((socket: AuthedSocket, next) => {
    const authToken = socket.handshake.auth?.token as string | undefined;
    const cookies = parseCookies(socket.handshake.headers.cookie);
    const token = authToken || cookies[AUTH_COOKIE_NAME];

    if (!token) {
      next(new Error("Authentication required for multiplayer socket"));
      return;
    }

    const payload = verifyAuthToken(token);
    if (!payload) {
      next(new Error("Invalid or expired authentication token"));
      return;
    }

    socket.data.user = payload;
    next();
  });

  io.on("connection", (socket: AuthedSocket) => {
    const user = socket.data.user!;
    roomManager.registerSocket(user.userId, socket.id);

    socket.on(SOCKET_EVENTS.ROOM_JOIN, (payload: { roomId?: string; pin?: string }, ack?: Function) => {
      try {
        const key = payload?.roomId || payload?.pin;
        if (!key) throw new Error("Room ID or PIN is required");

        const room = roomManager.joinRoom(key, {
          id: user.userId,
          username: user.username,
          displayName: user.displayName,
          avatarUrl: user.avatarUrl,
        });

        socket.join(room.id);
        socket.data.currentRoomId = room.id;

        socket.emit(SOCKET_EVENTS.ROOM_STATE, roomManager.serializeRoom(room));
        if (room.gameState) {
          roomManager.sendGameStateToSocket(room, user.userId, socket.id);
        }

        room.chatHistory.slice(-25).forEach((msg) => {
          socket.emit(SOCKET_EVENTS.CHAT_NEW_MESSAGE, msg);
        });

        ack?.({ ok: true, room: roomManager.serializeRoom(room) });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Failed to join room";
        socket.emit(SOCKET_EVENTS.ROOM_ERROR, { message });
        ack?.({ ok: false, error: message });
      }
    });

    socket.on(SOCKET_EVENTS.ROOM_LEAVE, (payload: { roomId?: string }) => {
      const roomId = payload?.roomId || socket.data.currentRoomId;
      if (!roomId) return;
      socket.leave(roomId);
      socket.data.currentRoomId = undefined;
      roomManager.leaveRoom(roomId, user.userId);
    });

    socket.on(SOCKET_EVENTS.ROOM_READY, (payload: { roomId: string; isReady: boolean }) => {
      try {
        roomManager.setReady(payload.roomId, user.userId, Boolean(payload.isReady));
      } catch (err) {
        socket.emit(SOCKET_EVENTS.ROOM_ERROR, {
          message: err instanceof Error ? err.message : "Unable to update ready state",
        });
      }
    });

    socket.on(SOCKET_EVENTS.ROOM_ADD_BOT, (payload: { roomId: string }) => {
      try {
        roomManager.addBot(payload.roomId, user.userId);
      } catch (err) {
        socket.emit(SOCKET_EVENTS.ROOM_ERROR, {
          message: err instanceof Error ? err.message : "Unable to add bot",
        });
      }
    });

    socket.on(SOCKET_EVENTS.ROOM_KICK, (payload: { roomId: string; targetUserId: string }) => {
      try {
        roomManager.kickPlayer(payload.roomId, user.userId, payload.targetUserId);
      } catch (err) {
        socket.emit(SOCKET_EVENTS.ROOM_ERROR, {
          message: err instanceof Error ? err.message : "Unable to kick player",
        });
      }
    });

    socket.on(SOCKET_EVENTS.ROOM_SETTINGS, (payload: { roomId: string; settings: Record<string, any> }) => {
      try {
        roomManager.updateSettings(payload.roomId, user.userId, payload.settings || {});
      } catch (err) {
        socket.emit(SOCKET_EVENTS.ROOM_ERROR, {
          message: err instanceof Error ? err.message : "Unable to update settings",
        });
      }
    });

    socket.on(SOCKET_EVENTS.ROOM_START, (payload: { roomId: string }) => {
      try {
        roomManager.startGame(payload.roomId, user.userId);
      } catch (err) {
        socket.emit(SOCKET_EVENTS.ROOM_ERROR, {
          message: err instanceof Error ? err.message : "Unable to start game",
        });
      }
    });

    socket.on(SOCKET_EVENTS.ROOM_REMATCH, (payload: { roomId: string }) => {
      try {
        roomManager.resetToLobby(payload.roomId, user.userId);
      } catch (err) {
        socket.emit(SOCKET_EVENTS.ROOM_ERROR, {
          message: err instanceof Error ? err.message : "Unable to reset room",
        });
      }
    });

    socket.on(SOCKET_EVENTS.GAME_ACTION, (payload: { roomId: string; action: any }, ack?: Function) => {
      if (!checkSocketRateLimit(socket, 40)) {
        ack?.({ ok: false, error: "Rate limit exceeded" });
        return;
      }
      const res = roomManager.handleGameAction(payload.roomId, user.userId, payload.action);
      if (!res.accepted && res.error !== "Moving too fast") {
        socket.emit(SOCKET_EVENTS.ROOM_ERROR, { message: res.error || "Invalid move" });
      }
      ack?.({ ok: res.accepted, error: res.error });
    });

    socket.on(SOCKET_EVENTS.CHAT_MESSAGE, (payload: { roomId: string; text: string }) => {
      if (!checkSocketRateLimit(socket, 6)) return;
      const room = roomManager.getRoomById(payload.roomId);
      if (!room) return;
      const cleanText = String(payload.text || "").trim().slice(0, 240);
      if (!cleanText) return;

      const msg: ChatMessagePayload = {
        id: crypto.randomBytes(4).toString("hex"),
        roomId: room.id,
        userId: user.userId,
        displayName: user.displayName,
        text: cleanText,
        timestamp: Date.now(),
      };
      room.chatHistory.push(msg);
      if (room.chatHistory.length > 60) room.chatHistory.shift();
      io.to(room.id).emit(SOCKET_EVENTS.CHAT_NEW_MESSAGE, msg);
    });

    socket.on(SOCKET_EVENTS.REACTION_SEND, (payload: { roomId: string; emoji: string }) => {
      if (!checkSocketRateLimit(socket, 8)) return;
      const allowed = ["🔥", "👏", "😂", "😱", "🏆", "💀", "⚡", "👑"];
      if (!allowed.includes(payload.emoji)) return;
      const reaction: ReactionPayload = {
        id: crypto.randomBytes(4).toString("hex"),
        roomId: payload.roomId,
        userId: user.userId,
        displayName: user.displayName,
        emoji: payload.emoji,
        timestamp: Date.now(),
      };
      io.to(payload.roomId).emit(SOCKET_EVENTS.REACTION_RECEIVED, reaction);
    });

    socket.on("disconnect", () => {
      roomManager.unregisterSocket(user.userId, socket.id);
      roomManager.handleDisconnect(user.userId);
    });
  });
}
