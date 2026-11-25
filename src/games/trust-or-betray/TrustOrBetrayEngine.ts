import { GameEngine, ActionValidationResult, buildRewards } from "../GameEngine";
import { GamePlayerResult } from "../../../shared/types/game";
import { RoomPlayer, RoomSettings } from "../../../shared/types/room";

export type Decision = "COOPERATE" | "BETRAY";

export interface RoundHistoryEntry {
  round: number;
  choices: Record<string, Decision>;
  deltas: Record<string, number>;
}

export interface TrustOrBetrayState {
  round: number;
  totalRounds: number;
  phase: "DECIDE" | "REVEAL";
  phaseEndsAt: number;
  players: Record<string, { id: string; displayName: string; avatarUrl: string; score: number }>;
  playerOrder: string[];
  // STRICTLY PRIVATE until round resolves!
  pendingChoices: Record<string, Decision>;
  history: RoundHistoryEntry[];
  lastEvent: string;
  finished: boolean;
  reason: string;
}

const DECIDE_MS = 20000;
const REVEAL_MS = 4500;

export class TrustOrBetrayEngine implements GameEngine<TrustOrBetrayState> {
  readonly gameId = "trust-or-betray" as const;
  readonly minPlayers = 2;
  readonly maxPlayers = 12;
  readonly tickIntervalMs = 500;

  initialize(players: RoomPlayer[], settings: RoomSettings): TrustOrBetrayState {
    const totalRounds = Math.min(10, Math.max(3, settings.rounds || 5));
    const playerMap: Record<string, { id: string; displayName: string; avatarUrl: string; score: number }> = {};
    const playerOrder = players.map((p) => p.id);
    players.forEach((p) => {
      playerMap[p.id] = { id: p.id, displayName: p.displayName, avatarUrl: p.avatarUrl, score: 0 };
    });

    return {
      round: 1,
      totalRounds,
      phase: "DECIDE",
      phaseEndsAt: Date.now() + DECIDE_MS,
      players: playerMap,
      playerOrder,
      pendingChoices: {},
      history: [],
      lastEvent: "Round 1: Secretly choose COOPERATE or BETRAY.",
      finished: false,
      reason: "",
    };
  }

  handleAction(
    state: TrustOrBetrayState,
    playerId: string,
    action: { type: "decide"; choice: Decision }
  ): ActionValidationResult<TrustOrBetrayState> {
    if (state.finished) return { state, accepted: false, error: "Game already ended" };
    if (state.phase !== "DECIDE") return { state, accepted: false, error: "Round is currently revealing results" };
    if (!state.players[playerId]) return { state, accepted: false, error: "Player not in match" };
    if (action?.type !== "decide" || (action.choice !== "COOPERATE" && action.choice !== "BETRAY")) {
      return { state, accepted: false, error: "Choose COOPERATE or BETRAY" };
    }
    if (state.pendingChoices[playerId]) {
      return { state, accepted: false, error: "Decision already locked in for this round" };
    }

    state.pendingChoices[playerId] = action.choice;

    // Resolve immediately once everyone has locked in
    if (Object.keys(state.pendingChoices).length === state.playerOrder.length) {
      this.resolveRound(state);
    }

    return { state, accepted: true, broadcastRequired: true };
  }

  private resolveRound(state: TrustOrBetrayState): void {
    const choices: Record<string, Decision> = {};
    const deltas: Record<string, number> = {};

    for (const id of state.playerOrder) {
      choices[id] = state.pendingChoices[id] || "COOPERATE";
      deltas[id] = 0;
    }

    // Pairwise payoff matrix across all opponents in the round
    for (let i = 0; i < state.playerOrder.length; i++) {
      for (let j = i + 1; j < state.playerOrder.length; j++) {
        const a = state.playerOrder[i];
        const b = state.playerOrder[j];
        const ca = choices[a];
        const cb = choices[b];
        if (ca === "COOPERATE" && cb === "COOPERATE") {
          deltas[a] += 3;
          deltas[b] += 3;
        } else if (ca === "BETRAY" && cb === "COOPERATE") {
          deltas[a] += 5;
          deltas[b] += 0;
        } else if (ca === "COOPERATE" && cb === "BETRAY") {
          deltas[a] += 0;
          deltas[b] += 5;
        } else {
          deltas[a] += 1;
          deltas[b] += 1;
        }
      }
    }

    for (const id of state.playerOrder) {
      state.players[id].score += deltas[id];
    }

    state.history.push({ round: state.round, choices, deltas });
    state.pendingChoices = {};
    state.phase = "REVEAL";
    state.phaseEndsAt = Date.now() + REVEAL_MS;

    const betrayers = state.playerOrder.filter((id) => choices[id] === "BETRAY").length;
    state.lastEvent =
      betrayers === 0
        ? `Round ${state.round} Revealed: Total peace! Everyone cooperated!`
        : betrayers === state.playerOrder.length
          ? `Round ${state.round} Revealed: Total chaos! Everyone betrayed!`
          : `Round ${state.round} Revealed: ${betrayers} player(s) betrayed!`;
  }

  onTick(state: TrustOrBetrayState, now: number) {
    if (state.finished) return { state, changed: false };
    if (now < state.phaseEndsAt) return { state, changed: false };

    if (state.phase === "DECIDE") {
      this.resolveRound(state);
      return { state, changed: true };
    }

    if (state.round >= state.totalRounds) {
      state.finished = true;
      const top = Object.values(state.players).sort((a, b) => b.score - a.score)[0];
      state.reason = `${top.displayName} dominated Trust or Betray with ${top.score} pts!`;
      return { state, changed: true };
    }

    state.round += 1;
    state.phase = "DECIDE";
    state.phaseEndsAt = now + DECIDE_MS;
    state.lastEvent = `Round ${state.round}: Lock in your secret decision!`;
    return { state, changed: true };
  }

  // Strictly hides other players' pendingChoices during DECIDE phase!
  getPublicState(state: TrustOrBetrayState, viewerPlayerId: string) {
    return {
      gameId: this.gameId,
      round: state.round,
      totalRounds: state.totalRounds,
      phase: state.phase,
      remainingSeconds: Math.max(0, Math.ceil((state.phaseEndsAt - Date.now()) / 1000)),
      myChoice: state.pendingChoices[viewerPlayerId] || null,
      players: state.playerOrder.map((id) => ({
        ...state.players[id],
        hasDecided: Boolean(state.pendingChoices[id]),
      })),
      history: state.history,
      lastEvent: state.lastEvent,
      finished: state.finished,
    };
  }

  checkGameOver(state: TrustOrBetrayState): boolean {
    return state.finished;
  }

  getGameOverReason(state: TrustOrBetrayState): string {
    return state.reason || "Trust or Betray completed";
  }

  calculateResults(state: TrustOrBetrayState): GamePlayerResult[] {
    const sorted = Object.values(state.players).sort((a, b) => b.score - a.score);
    return sorted.map((p, idx) => {
      const rank = idx + 1;
      const reward = buildRewards(rank, sorted.length);
      return {
        userId: p.id,
        displayName: p.displayName,
        score: p.score * 10,
        rank,
        result: reward.result,
        xpEarned: reward.xpEarned,
        coinsEarned: reward.coinsEarned,
      };
    });
  }

  getBotAction(state: TrustOrBetrayState, botPlayerId: string) {
    if (state.finished || state.phase !== "DECIDE") return null;
    if (state.pendingChoices[botPlayerId]) return null;
    return { type: "decide", choice: Math.random() < 0.52 ? "COOPERATE" : "BETRAY" };
  }
}
