import crypto from "crypto";
import { Server } from "socket.io";
import { GameId, GameFinishedPayload } from "../../shared/types/game";
import {
  ChatMessagePayload,
  PublicRoomSummary,
  RoomPlayer,
  RoomSettings,
  RoomStatePayload,
  RoomStatus,
  RoomVisibility,
} from "../../shared/types/room";
import { GAME_MAP } from "../../shared/constants/games";
import { SOCKET_EVENTS } from "../../shared/events/socketEvents";
import { getGameEngine } from "../games/registry";
import { dataStore } from "../services/dataStore";

export interface ActiveRoom {
  id: string;
  pin: string;
  gameId: GameId;
  hostId: string;
  visibility: RoomVisibility;
  status: RoomStatus;
  maxPlayers: number;
  minPlayers: number;
  settings: RoomSettings;
  players: RoomPlayer[];
  createdAt: number;
  startedAt?: number;
  gameState: any | null;
  tickTimer?: NodeJS.Timeout;
  botTimer?: NodeJS.Timeout;
  disconnectTimers: Map<string, NodeJS.Timeout>;
  chatHistory: ChatMessagePayload[];
  lastFinishedPayload?: GameFinishedPayload;
}

const PIN_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // Excludes ambiguous O/0/I/1
const RECONNECT_GRACE_MS = 35_000;

export class RoomManager {
  private rooms = new Map<string, ActiveRoom>();
  private pinToRoomId = new Map<string, string>();
  private userToSocketIds = new Map<string, Set<string>>();
  private io: Server | null = null;

  attachIO(io: Server): void {
    this.io = io;
  }

  registerSocket(userId: string, socketId: string): void {
    const set = this.userToSocketIds.get(userId) || new Set<string>();
    set.add(socketId);
    this.userToSocketIds.set(userId, set);
  }

  unregisterSocket(userId: string, socketId: string): void {
    const set = this.userToSocketIds.get(userId);
    if (!set) return;
    set.delete(socketId);
    if (set.size === 0) this.userToSocketIds.delete(userId);
  }

  generateUniquePin(): string {
    for (let attempt = 0; attempt < 50; attempt++) {
      let pin = "";
      for (let i = 0; i < 6; i++) {
        pin += PIN_CHARS[crypto.randomInt(0, PIN_CHARS.length)];
      }
      if (!this.pinToRoomId.has(pin)) return pin;
    }
    return crypto.randomBytes(3).toString("hex").toUpperCase();
  }

  createRoom(input: {
    gameId: GameId;
    host: { id: string; username: string; displayName: string; avatarUrl: string };
    visibility?: RoomVisibility;
    maxPlayers?: number;
    settings?: RoomSettings;
  }): ActiveRoom {
    const gameDef = GAME_MAP[input.gameId];
    if (!gameDef) {
      throw new Error(`Unsupported game: ${input.gameId}`);
    }

    const id = `room_${crypto.randomBytes(5).toString("hex")}`;
    const pin = this.generateUniquePin();
    const maxPlayers = Math.min(
      gameDef.maxPlayers,
      Math.max(gameDef.minPlayers, input.maxPlayers || gameDef.maxPlayers)
    );

    const room: ActiveRoom = {
      id,
      pin,
      gameId: input.gameId,
      hostId: input.host.id,
      visibility: input.visibility || "public",
      status: "WAITING",
      maxPlayers,
      minPlayers: gameDef.minPlayers,
      settings: input.settings || {},
      players: [
        {
          id: input.host.id,
          username: input.host.username,
          displayName: input.host.displayName,
          avatarUrl: input.host.avatarUrl,
          isHost: true,
          isReady: true,
          isConnected: true,
          joinedAt: Date.now(),
        },
      ],
      createdAt: Date.now(),
      gameState: null,
      disconnectTimers: new Map(),
      chatHistory: [],
    };

    this.rooms.set(id, room);
    this.pinToRoomId.set(pin, id);

    void dataStore.saveRoomSnapshot({
      roomId: room.id,
      pin: room.pin,
      gameId: room.gameId,
      hostId: room.hostId,
      visibility: room.visibility,
      status: room.status,
      maxPlayers: room.maxPlayers,
      settings: room.settings as Record<string, unknown>,
    });

    this.broadcastPublicLobby();
    return room;
  }

  getRoomById(roomId: string): ActiveRoom | undefined {
    return this.rooms.get(roomId);
  }

  getRoomByPin(pin: string): ActiveRoom | undefined {
    const id = this.pinToRoomId.get(pin.trim().toUpperCase());
    return id ? this.rooms.get(id) : undefined;
  }

  listPublicRooms(): PublicRoomSummary[] {
    const result: PublicRoomSummary[] = [];
    for (const room of this.rooms.values()) {
      if (room.visibility === "public" && room.status === "WAITING") {
        const host = room.players.find((p) => p.id === room.hostId);
        result.push({
          id: room.id,
          pin: room.pin,
          gameId: room.gameId,
          hostId: room.hostId,
          hostName: host?.displayName || "Host",
          visibility: room.visibility,
          status: room.status,
          playerCount: room.players.length,
          maxPlayers: room.maxPlayers,
          createdAt: room.createdAt,
        });
      }
    }
    return result.sort((a, b) => b.createdAt - a.createdAt);
  }

  serializeRoom(room: ActiveRoom): RoomStatePayload {
    return {
      id: room.id,
      pin: room.pin,
      gameId: room.gameId,
      hostId: room.hostId,
      visibility: room.visibility,
      status: room.status,
      maxPlayers: room.maxPlayers,
      minPlayers: room.minPlayers,
      settings: room.settings,
      players: room.players,
      createdAt: room.createdAt,
      startedAt: room.startedAt,
    };
  }

  joinRoom(
    roomIdOrPin: string,
    user: { id: string; username: string; displayName: string; avatarUrl: string }
  ): ActiveRoom {
    const room =
      this.getRoomById(roomIdOrPin) || this.getRoomByPin(roomIdOrPin);
    if (!room) throw new Error("Room not found. Check the PIN and try again.");

    const existing = room.players.find((p) => p.id === user.id);
    if (existing) {
      existing.isConnected = true;
      existing.disconnectedAt = null;
      const timer = room.disconnectTimers.get(user.id);
      if (timer) {
        clearTimeout(timer);
        room.disconnectTimers.delete(user.id);
      }
      this.broadcastRoomState(room);
      return room;
    }

    if (room.status !== "WAITING") {
      throw new Error("This match has already started.");
    }
    if (room.players.length >= room.maxPlayers) {
      throw new Error("This room is already full.");
    }

    room.players.push({
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      isHost: false,
      isReady: false,
      isConnected: true,
      joinedAt: Date.now(),
    });

    this.broadcastRoomState(room);
    this.broadcastPublicLobby();
    return room;
  }

  addBot(roomId: string, requesterId: string): ActiveRoom {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error("Room not found");
    if (room.hostId !== requesterId) throw new Error("Only the host can add a practice bot");
    if (room.status !== "WAITING") throw new Error("Cannot add bots after match starts");
    if (room.players.length >= room.maxPlayers) throw new Error("Room is full");

    const botNames = ["NovaBot", "CipherAI", "ApexBot", "VortexAI", "TitanBot", "PulseAI"];
    const botNum = room.players.filter((p) => p.isBot).length;
    const name = botNames[botNum % botNames.length];
    const botId = `bot_${crypto.randomBytes(4).toString("hex")}`;

    room.players.push({
      id: botId,
      username: name.toLowerCase(),
      displayName: `${name} [AI]`,
      avatarUrl: "AI",
      isHost: false,
      isReady: true,
      isConnected: true,
      isBot: true,
      joinedAt: Date.now(),
    });

    this.broadcastRoomState(room);
    this.broadcastPublicLobby();
    return room;
  }

  setReady(roomId: string, userId: string, isReady: boolean): ActiveRoom {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error("Room not found");
    const player = room.players.find((p) => p.id === userId);
    if (!player) throw new Error("You are not in this room");
    player.isReady = isReady;
    this.broadcastRoomState(room);
    return room;
  }

  kickPlayer(roomId: string, hostId: string, targetUserId: string): ActiveRoom {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error("Room not found");
    if (room.hostId !== hostId) throw new Error("Only the host can remove players");
    if (targetUserId === hostId) throw new Error("Host cannot kick themselves");

    room.players = room.players.filter((p) => p.id !== targetUserId);
    this.broadcastRoomState(room);
    this.broadcastPublicLobby();
    return room;
  }

  updateSettings(roomId: string, hostId: string, settings: RoomSettings): ActiveRoom {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error("Room not found");
    if (room.hostId !== hostId) throw new Error("Only the host can change room settings");
    if (room.status !== "WAITING") throw new Error("Settings can only be edited in waiting lobby");
    room.settings = { ...room.settings, ...settings };
    this.broadcastRoomState(room);
    return room;
  }

  leaveRoom(roomId: string, userId: string): void {
    const room = this.rooms.get(roomId);
    if (!room) return;

    const timer = room.disconnectTimers.get(userId);
    if (timer) {
      clearTimeout(timer);
      room.disconnectTimers.delete(userId);
    }

    room.players = room.players.filter((p) => p.id !== userId);
    const remainingHumans = room.players.filter((p) => !p.isBot);

    if (remainingHumans.length === 0) {
      this.closeRoom(room.id);
      return;
    }

    if (room.hostId === userId) {
      const nextHost = remainingHumans[0];
      room.hostId = nextHost.id;
      nextHost.isHost = true;
      nextHost.isReady = true;
    }

    this.broadcastRoomState(room);
    this.broadcastPublicLobby();
  }

  handleDisconnect(userId: string): void {
    for (const room of this.rooms.values()) {
      const player = room.players.find((p) => p.id === userId);
      if (!player) continue;
      player.isConnected = false;
      player.disconnectedAt = Date.now();
      this.broadcastRoomState(room);

      const existingTimer = room.disconnectTimers.get(userId);
      if (existingTimer) clearTimeout(existingTimer);

      const timer = setTimeout(() => {
        const current = room.players.find((p) => p.id === userId);
        if (current && !current.isConnected) {
          this.leaveRoom(room.id, userId);
        }
      }, RECONNECT_GRACE_MS);

      room.disconnectTimers.set(userId, timer);
    }
  }

  startGame(roomId: string, hostId: string): ActiveRoom {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error("Room not found");
    if (room.hostId !== hostId) throw new Error("Only the room host can start the game");
    if (room.status !== "WAITING" && room.status !== "FINISHED") {
      throw new Error("Room is not ready to start");
    }

    const engine = getGameEngine(room.gameId);
    if (!engine) throw new Error("Game engine not available");

    if (room.players.length < engine.minPlayers) {
      throw new Error(
        `Need at least ${engine.minPlayers} players to start ${GAME_MAP[room.gameId].name}. Tip: Invite a friend or click "+ Add Bot"!`
      );
    }

    this.stopTimers(room);
    room.status = "STARTING";
    this.broadcastRoomState(room);

    room.gameState = engine.initialize(room.players, room.settings);
    room.status = "PLAYING";
    room.startedAt = Date.now();
    room.lastFinishedPayload = undefined;

    this.broadcastRoomState(room);
    this.io?.to(room.id).emit(SOCKET_EVENTS.GAME_START, {
      roomId: room.id,
      gameId: room.gameId,
      startedAt: room.startedAt,
    });
    this.broadcastGameState(room);
    this.broadcastPublicLobby();

    // Start engine tick loop if needed
    if (engine.onTick && engine.tickIntervalMs) {
      room.tickTimer = setInterval(() => {
        if (room.status !== "PLAYING" || !room.gameState) return;
        const result = engine.onTick!(room.gameState, Date.now());
        room.gameState = result.state;
        if (result.changed) {
          this.broadcastGameState(room);
          if (engine.checkGameOver(room.gameState)) {
            void this.finishGame(room);
          }
        }
      }, engine.tickIntervalMs);
    }

    // Start AI bot loop if bots are present
    const hasBots = room.players.some((p) => p.isBot);
    if (hasBots && engine.getBotAction) {
      const botInterval = room.gameId === "red-light-green-light" ? 380 : 1100;
      room.botTimer = setInterval(() => {
        if (room.status !== "PLAYING" || !room.gameState) return;
        for (const p of room.players) {
          if (!p.isBot) continue;
          const botAction = engine.getBotAction!(room.gameState, p.id);
          if (botAction) {
            this.handleGameAction(room.id, p.id, botAction);
            if (room.status !== "PLAYING") break;
          }
        }
      }, botInterval);
    }

    return room;
  }

  resetToLobby(roomId: string, hostId: string): ActiveRoom {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error("Room not found");
    if (room.hostId !== hostId) throw new Error("Only the host can start a rematch");
    this.stopTimers(room);
    room.status = "WAITING";
    room.gameState = null;
    room.lastFinishedPayload = undefined;
    room.players.forEach((p) => {
      if (!p.isHost && !p.isBot) p.isReady = false;
    });
    this.broadcastRoomState(room);
    this.broadcastPublicLobby();
    return room;
  }

  handleGameAction(
    roomId: string,
    playerId: string,
    action: any
  ): { accepted: boolean; error?: string } {
    const room = this.rooms.get(roomId);
    if (!room || room.status !== "PLAYING" || !room.gameState) {
      return { accepted: false, error: "No active match in this room" };
    }
    const member = room.players.find((p) => p.id === playerId);
    if (!member) {
      return { accepted: false, error: "You are not a member of this room" };
    }

    const engine = getGameEngine(room.gameId);
    if (!engine) return { accepted: false, error: "Game engine missing" };

    const outcome = engine.handleAction(room.gameState, playerId, action);
    if (!outcome.accepted) {
      return { accepted: false, error: outcome.error || "Invalid action" };
    }

    room.gameState = outcome.state;
    if (outcome.broadcastRequired !== false) {
      this.broadcastGameState(room);
    }

    if (engine.checkGameOver(room.gameState)) {
      void this.finishGame(room);
    }

    return { accepted: true };
  }

  private async finishGame(room: ActiveRoom): Promise<void> {
    if (room.status === "FINISHED") return;
    this.stopTimers(room);
    room.status = "FINISHED";

    const engine = getGameEngine(room.gameId);
    if (!engine || !room.gameState) return;

    const rankings = engine.calculateResults(room.gameState);
    const reason = engine.getGameOverReason(room.gameState);
    const finishedAt = Date.now();
    const startedAt = room.startedAt || finishedAt;

    const saved = await dataStore.saveMatchResult({
      roomId: room.id,
      gameId: room.gameId,
      players: rankings,
      startedAt,
      finishedAt,
    });

    await dataStore.saveRoomSnapshot({
      roomId: room.id,
      pin: room.pin,
      gameId: room.gameId,
      hostId: room.hostId,
      visibility: room.visibility,
      status: "FINISHED",
      maxPlayers: room.maxPlayers,
      settings: room.settings as Record<string, unknown>,
      finishedAt: new Date(finishedAt),
    });

    const payload: GameFinishedPayload = {
      roomId: room.id,
      gameId: room.gameId,
      resultId: saved.id,
      rankings,
      durationSeconds: saved.durationSeconds,
      reason,
    };
    room.lastFinishedPayload = payload;

    this.broadcastRoomState(room);
    this.broadcastGameState(room);
    this.io?.to(room.id).emit(SOCKET_EVENTS.GAME_FINISHED, payload);
  }

  broadcastRoomState(room: ActiveRoom): void {
    this.io?.to(room.id).emit(SOCKET_EVENTS.ROOM_STATE, this.serializeRoom(room));
  }

  // Sends player-specific serialized state to each connected player's socket(s)
  broadcastGameState(room: ActiveRoom): void {
    if (!this.io || !room.gameState) return;
    const engine = getGameEngine(room.gameId);
    if (!engine) return;

    for (const player of room.players) {
      if (player.isBot) continue;
      const socketIds = this.userToSocketIds.get(player.id);
      if (!socketIds) continue;
      const publicState = engine.getPublicState(room.gameState, player.id);
      for (const sid of socketIds) {
        this.io.to(sid).emit(SOCKET_EVENTS.GAME_STATE, publicState);
      }
    }
  }

  sendGameStateToSocket(room: ActiveRoom, userId: string, socketId: string): void {
    if (!this.io || !room.gameState) return;
    const engine = getGameEngine(room.gameId);
    if (!engine) return;
    const publicState = engine.getPublicState(room.gameState, userId);
    this.io.to(socketId).emit(SOCKET_EVENTS.GAME_STATE, publicState);
    if (room.status === "FINISHED" && room.lastFinishedPayload) {
      this.io.to(socketId).emit(SOCKET_EVENTS.GAME_FINISHED, room.lastFinishedPayload);
    }
  }

  broadcastPublicLobby(): void {
    this.io?.emit(SOCKET_EVENTS.LOBBY_ROOMS_UPDATE, this.listPublicRooms());
  }

  private stopTimers(room: ActiveRoom): void {
    if (room.tickTimer) {
      clearInterval(room.tickTimer);
      room.tickTimer = undefined;
    }
    if (room.botTimer) {
      clearInterval(room.botTimer);
      room.botTimer = undefined;
    }
  }

  closeRoom(roomId: string): void {
    const room = this.rooms.get(roomId);
    if (!room) return;
    this.stopTimers(room);
    for (const t of room.disconnectTimers.values()) clearTimeout(t);
    room.disconnectTimers.clear();
    this.pinToRoomId.delete(room.pin);
    this.rooms.delete(roomId);
    this.broadcastPublicLobby();
  }

  getActiveStats() {
    let activePlayers = 0;
    for (const r of this.rooms.values()) {
      activePlayers += r.players.filter((p) => !p.isBot && p.isConnected).length;
    }
    return {
      activeRooms: this.rooms.size,
      activePlayers,
    };
  }
}

export const roomManager = new RoomManager();
