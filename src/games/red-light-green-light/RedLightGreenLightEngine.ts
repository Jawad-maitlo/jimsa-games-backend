import { GameEngine, ActionValidationResult, buildRewards } from "../GameEngine";
import { GamePlayerResult } from "../../../shared/types/game";
import { RoomPlayer, RoomSettings } from "../../../shared/types/room";

export interface RLGLPlayerState {
  id: string;
  displayName: string;
  avatarUrl: string;
  x: number; // -12 to +12 arena width
  z: number; // 0 (start) to 100 (finish)
  yaw: number; // facing angle in radians
  position: number; // 0..100 progress percentage
  eliminated: boolean;
  finished: boolean;
  finishTimeMs: number | null;
  lastMoveAt: number;
  color: string;
}

export interface RLGLState {
  phase: "GREEN" | "WARNING" | "RED";
  phaseStartedAt: number;
  phaseDurationMs: number;
  startedAt: number;
  endsAt: number;
  finishLine: number;
  arenaHalfWidth: number;
  players: Record<string, RLGLPlayerState>;
  playerOrder: string[];
  winMode: "first" | "ranked";
  lastEvent: string;
  finished: boolean;
  reason: string;
}

const COLORS = ["#7C3AED", "#EC4899", "#10B981", "#F59E0B", "#3B82F6", "#EF4444", "#06B6D4", "#84CC16"];

function randomDuration(phase: "GREEN" | "WARNING" | "RED"): number {
  if (phase === "GREEN") return 2600 + Math.floor(Math.random() * 2800);
  if (phase === "WARNING") return 550; // brief 3D head-turn warning!
  return 1900 + Math.floor(Math.random() * 1900);
}

export class RedLightGreenLightEngine implements GameEngine<RLGLState> {
  readonly gameId = "red-light-green-light" as const;
  readonly minPlayers = 2;
  readonly maxPlayers = 30;
  readonly tickIntervalMs = 120;

  initialize(players: RoomPlayer[], settings: RoomSettings): RLGLState {
    const now = Date.now();
    const limitSec = Math.min(180, Math.max(30, settings.timeLimitSeconds || 75));
    const playerMap: Record<string, RLGLPlayerState> = {};
    const playerOrder: string[] = [];
    const halfWidth = 11;

    players.forEach((p, idx) => {
      playerOrder.push(p.id);
      const spread = players.length <= 1 ? 0 : -7 + (14 * idx) / Math.max(1, players.length - 1);
      playerMap[p.id] = {
        id: p.id,
        displayName: p.displayName,
        avatarUrl: p.avatarUrl,
        x: Number(spread.toFixed(2)),
        z: 0,
        yaw: 0,
        position: 0,
        eliminated: false,
        finished: false,
        finishTimeMs: null,
        lastMoveAt: 0,
        color: COLORS[idx % COLORS.length],
      };
    });

    return {
      phase: "GREEN",
      phaseStartedAt: now,
      phaseDurationMs: randomDuration("GREEN"),
      startedAt: now,
      endsAt: now + limitSec * 1000,
      finishLine: 100,
      arenaHalfWidth: halfWidth,
      players: playerMap,
      playerOrder,
      winMode: settings.winMode || "first",
      lastEvent: "GREEN LIGHT! Use WASD / Arrows or Joystick to sprint to the finish!",
      finished: false,
      reason: "",
    };
  }

  handleAction(
    state: RLGLState,
    playerId: string,
    action: { type: "move"; dx?: number; dz?: number; sprint?: boolean }
  ): ActionValidationResult<RLGLState> {
    if (state.finished) {
      return { state, accepted: false, error: "Match has already ended" };
    }
    const player = state.players[playerId];
    if (!player) {
      return { state, accepted: false, error: "Player is not part of this match" };
    }
    if (player.eliminated || player.finished) {
      return { state, accepted: false, error: "You cannot move right now" };
    }
    if (action?.type !== "move") {
      return { state, accepted: false, error: "Invalid action type" };
    }

    const now = Date.now();
    // Smooth 3D movement tick rate (~18 updates/sec max per player)
    if (now - player.lastMoveAt < 50) {
      return { state, accepted: false, error: "Moving too fast" };
    }
    player.lastMoveAt = now;

    // 220ms latency grace window right after RED triggers
    const redGraceMs = 220;
    if (state.phase === "RED" && now - state.phaseStartedAt > redGraceMs) {
      player.eliminated = true;
      state.lastEvent = `LASER LOCK! ${player.displayName} moved during RED LIGHT and was eliminated!`;
      this.evaluateEndCondition(state);
      return { state, accepted: true, broadcastRequired: true };
    }

    // Normalize direction vector so diagonal movement isn't faster
    let dx = typeof action.dx === "number" ? action.dx : 0;
    let dz = typeof action.dz === "number" ? action.dz : 1;
    const mag = Math.hypot(dx, dz);
    if (mag === 0) return { state, accepted: false, error: "Zero movement" };
    dx /= mag;
    dz /= mag;

    const speed = action.sprint ? 1.85 : 1.15;
    player.x = Math.max(-state.arenaHalfWidth, Math.min(state.arenaHalfWidth, player.x + dx * speed));
    player.z = Math.max(0, Math.min(state.finishLine, player.z + dz * speed));
    player.yaw = Math.atan2(dx, dz);
    player.position = Math.round((player.z / state.finishLine) * 100);

    if (player.z >= state.finishLine) {
      player.finished = true;
      player.finishTimeMs = now - state.startedAt;
      state.lastEvent = `${player.displayName} crossed the finish line!`;
    }

    this.evaluateEndCondition(state);
    return { state, accepted: true, broadcastRequired: true };
  }

  onTick(state: RLGLState, now: number): { state: RLGLState; changed: boolean } {
    if (state.finished) return { state, changed: false };
    let changed = false;

    if (now >= state.endsAt) {
      state.finished = true;
      state.reason = "Time expired!";
      state.lastEvent = "Time is up! Final standings locked.";
      return { state, changed: true };
    }

    if (now - state.phaseStartedAt >= state.phaseDurationMs) {
      if (state.phase === "GREEN") {
        state.phase = "WARNING";
        state.lastEvent = "GUARDIAN TURNING — PREPARE TO FREEZE!";
      } else if (state.phase === "WARNING") {
        state.phase = "RED";
        state.lastEvent = "RED LIGHT — FREEZE!";
      } else {
        state.phase = "GREEN";
        state.lastEvent = "GREEN LIGHT — RUN!";
      }
      state.phaseStartedAt = now;
      state.phaseDurationMs = randomDuration(state.phase);
      changed = true;
    }

    return { state, changed };
  }

  private evaluateEndCondition(state: RLGLState): void {
    const all = Object.values(state.players);
    const finishers = all.filter((p) => p.finished);
    const active = all.filter((p) => !p.eliminated && !p.finished);

    if (state.winMode === "first" && finishers.length >= 1) {
      state.finished = true;
      state.reason = `${finishers[0].displayName} reached the finish line first!`;
      return;
    }

    if (active.length === 0) {
      state.finished = true;
      state.reason =
        finishers.length > 0
          ? "All surviving runners finished the arena!"
          : "All runners were eliminated!";
    }
  }

  getPublicState(state: RLGLState, viewerPlayerId: string) {
    const now = Date.now();
    return {
      gameId: this.gameId,
      phase: state.phase,
      remainingSeconds: Math.max(0, Math.ceil((state.endsAt - now) / 1000)),
      finishLine: state.finishLine,
      arenaHalfWidth: state.arenaHalfWidth,
      lastEvent: state.lastEvent,
      finished: state.finished,
      players: state.playerOrder.map((id) => state.players[id]),
      me: state.players[viewerPlayerId] || null,
    };
  }

  checkGameOver(state: RLGLState): boolean {
    return state.finished;
  }

  getGameOverReason(state: RLGLState): string {
    return state.reason || "Match finished";
  }

  calculateResults(state: RLGLState): GamePlayerResult[] {
    const players = Object.values(state.players).sort((a, b) => {
      if (a.finished && b.finished) return (a.finishTimeMs || 0) - (b.finishTimeMs || 0);
      if (a.finished) return -1;
      if (b.finished) return 1;
      if (!a.eliminated && b.eliminated) return -1;
      if (a.eliminated && !b.eliminated) return 1;
      return b.z - a.z;
    });

    return players.map((p, idx) => {
      const rank = idx + 1;
      const reward = buildRewards(rank, players.length);
      const score = p.finished
        ? Math.max(100, 300 - Math.floor((p.finishTimeMs || 0) / 500))
        : Math.round(p.z * 2);
      return {
        userId: p.id,
        displayName: p.displayName,
        score,
        rank,
        result: p.eliminated && rank > 1 ? "eliminated" : reward.result,
        xpEarned: reward.xpEarned,
        coinsEarned: reward.coinsEarned,
      };
    });
  }

  getBotAction(state: RLGLState, botPlayerId: string) {
    const bot = state.players[botPlayerId];
    if (!bot || bot.eliminated || bot.finished || state.finished) return null;
    if (state.phase === "GREEN") {
      const weave = (Math.random() - 0.5) * 0.45;
      return { type: "move", dx: weave, dz: 1, sprint: Math.random() < 0.45 };
    } else if (state.phase === "RED" && Math.random() < 0.025) {
      return { type: "move", dx: 0, dz: 1, sprint: false };
    }
    return null;
  }
}
