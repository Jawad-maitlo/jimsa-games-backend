import crypto from "crypto";
import { GameEngine, ActionValidationResult, buildRewards } from "../GameEngine";
import { GamePlayerResult } from "../../../shared/types/game";
import { RoomPlayer, RoomSettings } from "../../../shared/types/room";

export type TileSide = "LEFT" | "RIGHT";

export interface GlassBridgePlayer {
  id: string;
  displayName: string;
  avatarUrl: string;
  row: number; // -1 = start platform, 0..rows-1 = bridge row, rows = crossed
  eliminated: boolean;
  finished: boolean;
  finishOrder: number | null;
}

export interface GlassBridgeState {
  rows: number;
  // SECRET: never serialized directly to client!
  secretSafeTiles: TileSide[];
  revealedRows: Array<{
    rowIndex: number;
    leftState: "hidden" | "safe" | "broken";
    rightState: "hidden" | "safe" | "broken";
  }>;
  players: Record<string, GlassBridgePlayer>;
  turnOrder: string[];
  currentTurnIndex: number;
  finishCounter: number;
  endsAt: number;
  lastEvent: string;
  finished: boolean;
  reason: string;
}

export class GlassBridgeEngine implements GameEngine<GlassBridgeState> {
  readonly gameId = "glass-bridge" as const;
  readonly minPlayers = 2;
  readonly maxPlayers = 20;
  readonly tickIntervalMs = 1000;

  initialize(players: RoomPlayer[], settings: RoomSettings): GlassBridgeState {
    const rows = Math.min(12, Math.max(6, settings.bridgeLength || 8));
    const secretSafeTiles: TileSide[] = Array.from({ length: rows }, () =>
      crypto.randomInt(0, 2) === 0 ? "LEFT" : "RIGHT"
    );

    const revealedRows = Array.from({ length: rows }, (_, idx) => ({
      rowIndex: idx,
      leftState: "hidden" as const,
      rightState: "hidden" as const,
    }));

    const playerMap: Record<string, GlassBridgePlayer> = {};
    const turnOrder = players.map((p) => p.id);
    players.forEach((p) => {
      playerMap[p.id] = {
        id: p.id,
        displayName: p.displayName,
        avatarUrl: p.avatarUrl,
        row: -1,
        eliminated: false,
        finished: false,
        finishOrder: null,
      };
    });

    const limitSec = Math.min(300, Math.max(60, settings.timeLimitSeconds || 180));
    return {
      rows,
      secretSafeTiles,
      revealedRows,
      players: playerMap,
      turnOrder,
      currentTurnIndex: 0,
      finishCounter: 0,
      endsAt: Date.now() + limitSec * 1000,
      lastEvent: `${playerMap[turnOrder[0]].displayName} steps up to the bridge first!`,
      finished: false,
      reason: "",
    };
  }

  handleAction(
    state: GlassBridgeState,
    playerId: string,
    action: { type: "step"; side: TileSide }
  ): ActionValidationResult<GlassBridgeState> {
    if (state.finished) {
      return { state, accepted: false, error: "Game already ended" };
    }
    const activePlayerId = state.turnOrder[state.currentTurnIndex];
    if (playerId !== activePlayerId) {
      return { state, accepted: false, error: "Wait for your turn" };
    }
    if (action?.type !== "step" || (action.side !== "LEFT" && action.side !== "RIGHT")) {
      return { state, accepted: false, error: "Choose LEFT or RIGHT tile" };
    }

    const player = state.players[playerId];
    if (!player || player.eliminated || player.finished) {
      return { state, accepted: false, error: "Player is no longer active" };
    }

    const targetRow = player.row + 1;
    const safeSide = state.secretSafeTiles[targetRow];
    const rowView = state.revealedRows[targetRow];

    if (action.side === safeSide) {
      if (action.side === "LEFT") rowView.leftState = "safe";
      else rowView.rightState = "safe";

      player.row = targetRow;
      if (player.row >= state.rows - 1) {
        player.finished = true;
        state.finishCounter += 1;
        player.finishOrder = state.finishCounter;
        state.lastEvent = `${player.displayName} crossed the entire Glass Bridge safely!`;
        this.advanceTurn(state);
      } else {
        state.lastEvent = `${player.displayName} stepped safely on Row ${targetRow + 1} (${action.side})!`;
      }
    } else {
      if (action.side === "LEFT") rowView.leftState = "broken";
      else rowView.rightState = "broken";
      player.eliminated = true;
      state.lastEvent = `CRASH! ${player.displayName} shattered Row ${targetRow + 1} (${action.side}) and fell!`;
      this.advanceTurn(state);
    }

    this.checkEnd(state);
    return { state, accepted: true, broadcastRequired: true };
  }

  private advanceTurn(state: GlassBridgeState): void {
    const total = state.turnOrder.length;
    for (let i = 1; i <= total; i++) {
      const nextIdx = (state.currentTurnIndex + i) % total;
      const candidate = state.players[state.turnOrder[nextIdx]];
      if (!candidate.eliminated && !candidate.finished) {
        state.currentTurnIndex = nextIdx;
        return;
      }
    }
  }

  private checkEnd(state: GlassBridgeState): void {
    const all = Object.values(state.players);
    const active = all.filter((p) => !p.eliminated && !p.finished);
    const finishers = all.filter((p) => p.finished);

    if (active.length === 0) {
      state.finished = true;
      state.reason =
        finishers.length > 0
          ? `${finishers.sort((a, b) => (a.finishOrder || 99) - (b.finishOrder || 99))[0].displayName} conquered the Glass Bridge!`
          : "No players survived the Glass Bridge!";
    }
  }

  onTick(state: GlassBridgeState, now: number) {
    if (!state.finished && now >= state.endsAt) {
      state.finished = true;
      state.reason = "Bridge timer expired!";
      return { state, changed: true };
    }
    return { state, changed: false };
  }

  // Strictly omits secretSafeTiles!
  getPublicState(state: GlassBridgeState, viewerPlayerId: string) {
    return {
      gameId: this.gameId,
      rows: state.rows,
      revealedRows: state.revealedRows,
      players: state.turnOrder.map((id) => state.players[id]),
      currentTurnPlayerId: state.turnOrder[state.currentTurnIndex],
      remainingSeconds: Math.max(0, Math.ceil((state.endsAt - Date.now()) / 1000)),
      lastEvent: state.lastEvent,
      finished: state.finished,
      isMyTurn: !state.finished && state.turnOrder[state.currentTurnIndex] === viewerPlayerId,
    };
  }

  checkGameOver(state: GlassBridgeState): boolean {
    return state.finished;
  }

  getGameOverReason(state: GlassBridgeState): string {
    return state.reason || "Glass Bridge concluded";
  }

  calculateResults(state: GlassBridgeState): GamePlayerResult[] {
    const sorted = Object.values(state.players).sort((a, b) => {
      if (a.finished && b.finished) return (a.finishOrder || 99) - (b.finishOrder || 99);
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.row - a.row;
    });

    return sorted.map((p, idx) => {
      const rank = idx + 1;
      const reward = buildRewards(rank, sorted.length);
      const score = p.finished ? 250 + (state.rows - (p.finishOrder || 1)) * 20 : Math.max(0, (p.row + 1) * 25);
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

  getBotAction(state: GlassBridgeState, botPlayerId: string) {
    if (state.finished) return null;
    if (state.turnOrder[state.currentTurnIndex] !== botPlayerId) return null;
    const bot = state.players[botPlayerId];
    const nextRow = state.revealedRows[bot.row + 1];
    if (!nextRow) return null;
    if (nextRow.leftState === "safe") return { type: "step", side: "LEFT" };
    if (nextRow.rightState === "safe") return { type: "step", side: "RIGHT" };
    if (nextRow.leftState === "broken") return { type: "step", side: "RIGHT" };
    if (nextRow.rightState === "broken") return { type: "step", side: "LEFT" };
    return { type: "step", side: Math.random() < 0.5 ? "LEFT" : "RIGHT" };
  }
}
