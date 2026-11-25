import crypto from "crypto";
import { GameEngine, ActionValidationResult, buildRewards } from "../GameEngine";
import { GamePlayerResult } from "../../../shared/types/game";
import { RoomPlayer, RoomSettings } from "../../../shared/types/room";

export type LudoColor = "red" | "green" | "yellow" | "blue";

// Start square on 0..51 main loop for each color
const START_OFFSETS: Record<LudoColor, number> = {
  red: 0,
  green: 13,
  yellow: 26,
  blue: 39,
};

// Safe squares on the 0..51 main loop
const SAFE_GLOBAL_SQUARES = new Set([0, 8, 13, 21, 26, 34, 39, 47]);
const COLOR_ORDER: LudoColor[] = ["red", "green", "yellow", "blue"];

export interface LudoPlayerState {
  id: string;
  displayName: string;
  avatarUrl: string;
  color: LudoColor;
  // Each token progress: -1 = in yard, 0..50 = main loop steps from color start, 51..55 = home stretch, 56 = finished home!
  tokens: [number, number, number, number];
  captures: number;
}

export interface LudoState {
  players: Record<string, LudoPlayerState>;
  turnOrder: string[];
  currentTurnIndex: number;
  diceValue: number | null;
  phase: "ROLL" | "MOVE";
  consecutiveSixes: number;
  lastEvent: string;
  winnerId: string | null;
  finished: boolean;
  reason: string;
}

export function getGlobalSquare(color: LudoColor, progress: number): number | null {
  if (progress < 0 || progress > 50) return null;
  return (START_OFFSETS[color] + progress) % 52;
}

export class LudoEngine implements GameEngine<LudoState> {
  readonly gameId = "ludo" as const;
  readonly minPlayers = 2;
  readonly maxPlayers = 4;

  initialize(players: RoomPlayer[], _settings: RoomSettings): LudoState {
    const playerMap: Record<string, LudoPlayerState> = {};
    const turnOrder = players.map((p) => p.id);
    // For 2 players, assign opposite corners (red & yellow)
    const assignedColors: LudoColor[] =
      players.length === 2 ? ["red", "yellow"] : COLOR_ORDER.slice(0, players.length);

    players.forEach((p, idx) => {
      playerMap[p.id] = {
        id: p.id,
        displayName: p.displayName,
        avatarUrl: p.avatarUrl,
        color: assignedColors[idx],
        tokens: [-1, -1, -1, -1],
        captures: 0,
      };
    });

    return {
      players: playerMap,
      turnOrder,
      currentTurnIndex: 0,
      diceValue: null,
      phase: "ROLL",
      consecutiveSixes: 0,
      lastEvent: `${playerMap[turnOrder[0]].displayName}'s turn — Roll the dice!`,
      winnerId: null,
      finished: false,
      reason: "",
    };
  }

  private getMovableTokens(player: LudoPlayerState, dice: number): number[] {
    const movable: number[] = [];
    player.tokens.forEach((pos, idx) => {
      if (pos === -1 && dice === 6) {
        movable.push(idx);
      } else if (pos >= 0 && pos < 56 && pos + dice <= 56) {
        movable.push(idx);
      }
    });
    return movable;
  }

  handleAction(
    state: LudoState,
    playerId: string,
    action: { type: "roll" } | { type: "move"; tokenIndex: number }
  ): ActionValidationResult<LudoState> {
    if (state.finished) {
      return { state, accepted: false, error: "Game already ended" };
    }
    const activeId = state.turnOrder[state.currentTurnIndex];
    if (playerId !== activeId) {
      return { state, accepted: false, error: "It is not your turn" };
    }
    const player = state.players[playerId];

    if (action?.type === "roll") {
      if (state.phase !== "ROLL") {
        return { state, accepted: false, error: "Select a token to move first" };
      }
      const dice = crypto.randomInt(1, 7);
      state.diceValue = dice;

      if (dice === 6) {
        state.consecutiveSixes += 1;
        if (state.consecutiveSixes >= 3) {
          state.lastEvent = `${player.displayName} rolled three 6s in a row — turn forfeited!`;
          this.nextTurn(state);
          return { state, accepted: true, broadcastRequired: true };
        }
      } else {
        state.consecutiveSixes = 0;
      }

      const movable = this.getMovableTokens(player, dice);
      if (movable.length === 0) {
        state.lastEvent = `${player.displayName} rolled ${dice} — no valid moves.`;
        this.nextTurn(state);
        return { state, accepted: true, broadcastRequired: true };
      }

      state.phase = "MOVE";
      state.lastEvent = `${player.displayName} rolled a ${dice}! Choose a token to move.`;
      return { state, accepted: true, broadcastRequired: true };
    }

    if (action?.type === "move") {
      if (state.phase !== "MOVE" || state.diceValue === null) {
        return { state, accepted: false, error: "Roll the dice first" };
      }
      const tokenIdx = action.tokenIndex;
      const movable = this.getMovableTokens(player, state.diceValue);
      if (!movable.includes(tokenIdx)) {
        return { state, accepted: false, error: "Invalid token move" };
      }

      const dice = state.diceValue;
      const currentPos = player.tokens[tokenIdx];
      let capturedOpponent = false;
      let reachedHome = false;

      if (currentPos === -1) {
        player.tokens[tokenIdx] = 0;
        state.lastEvent = `${player.displayName} deployed Token #${tokenIdx + 1}!`;
      } else {
        const nextPos = currentPos + dice;
        player.tokens[tokenIdx] = nextPos;

        if (nextPos === 56) {
          reachedHome = true;
          state.lastEvent = `${player.displayName}'s Token #${tokenIdx + 1} reached HOME!`;
        } else {
          const globalSq = getGlobalSquare(player.color, nextPos);
          if (globalSq !== null && !SAFE_GLOBAL_SQUARES.has(globalSq)) {
            // Check capture of any opponent token on same global square
            for (const opp of Object.values(state.players)) {
              if (opp.id === player.id) continue;
              opp.tokens.forEach((oppPos, oppIdx) => {
                if (getGlobalSquare(opp.color, oppPos) === globalSq) {
                  opp.tokens[oppIdx] = -1;
                  player.captures += 1;
                  capturedOpponent = true;
                  state.lastEvent = `${player.displayName} captured ${opp.displayName}'s token! Bonus roll!`;
                }
              });
            }
          }
          if (!capturedOpponent) {
            state.lastEvent = `${player.displayName} moved Token #${tokenIdx + 1} forward ${dice}.`;
          }
        }
      }

      // Check win condition: all 4 tokens at 56
      if (player.tokens.every((t) => t === 56)) {
        state.finished = true;
        state.winnerId = player.id;
        state.reason = `${player.displayName} brought all 4 tokens home!`;
        return { state, accepted: true, broadcastRequired: true };
      }

      // Bonus turn on rolling 6, capturing, or bringing a token home
      if (dice === 6 || capturedOpponent || reachedHome) {
        state.phase = "ROLL";
        state.diceValue = null;
      } else {
        this.nextTurn(state);
      }

      return { state, accepted: true, broadcastRequired: true };
    }

    return { state, accepted: false, error: "Unknown Ludo action" };
  }

  private nextTurn(state: LudoState): void {
    state.currentTurnIndex = (state.currentTurnIndex + 1) % state.turnOrder.length;
    state.phase = "ROLL";
    state.diceValue = null;
    state.consecutiveSixes = 0;
  }

  getPublicState(state: LudoState, viewerPlayerId: string) {
    const activeId = state.turnOrder[state.currentTurnIndex];
    const activePlayer = state.players[activeId];
    const validTokenIndices =
      !state.finished &&
      viewerPlayerId === activeId &&
      state.phase === "MOVE" &&
      state.diceValue !== null
        ? this.getMovableTokens(activePlayer, state.diceValue)
        : [];

    return {
      gameId: this.gameId,
      players: state.turnOrder.map((id) => state.players[id]),
      currentTurnPlayerId: activeId,
      diceValue: state.diceValue,
      phase: state.phase,
      validTokenIndices,
      isMyTurn: !state.finished && viewerPlayerId === activeId,
      lastEvent: state.lastEvent,
      finished: state.finished,
    };
  }

  checkGameOver(state: LudoState): boolean {
    return state.finished;
  }

  getGameOverReason(state: LudoState): string {
    return state.reason || "Ludo match finished";
  }

  calculateResults(state: LudoState): GamePlayerResult[] {
    const sorted = Object.values(state.players).sort((a, b) => {
      if (a.id === state.winnerId) return -1;
      if (b.id === state.winnerId) return 1;
      const aHome = a.tokens.filter((t) => t === 56).length;
      const bHome = b.tokens.filter((t) => t === 56).length;
      if (aHome !== bHome) return bHome - aHome;
      const aSum = a.tokens.reduce((s, t) => s + Math.max(0, t + 1), 0);
      const bSum = b.tokens.reduce((s, t) => s + Math.max(0, t + 1), 0);
      return bSum - aSum;
    });

    return sorted.map((p, idx) => {
      const rank = idx + 1;
      const reward = buildRewards(rank, sorted.length);
      const homeCount = p.tokens.filter((t) => t === 56).length;
      return {
        userId: p.id,
        displayName: p.displayName,
        score: homeCount * 60 + p.captures * 25 + p.tokens.reduce((s, t) => s + Math.max(0, t), 0),
        rank,
        result: reward.result,
        xpEarned: reward.xpEarned,
        coinsEarned: reward.coinsEarned,
      };
    });
  }

  getBotAction(state: LudoState, botPlayerId: string) {
    if (state.finished) return null;
    if (state.turnOrder[state.currentTurnIndex] !== botPlayerId) return null;
    if (state.phase === "ROLL") return { type: "roll" };
    if (state.phase === "MOVE" && state.diceValue !== null) {
      const bot = state.players[botPlayerId];
      const movable = this.getMovableTokens(bot, state.diceValue);
      if (movable.length === 0) return null;
      // Prefer deploying from yard or advancing furthest token
      const best = movable.sort((a, b) => bot.tokens[b] - bot.tokens[a])[0];
      return { type: "move", tokenIndex: best };
    }
    return null;
  }
}
