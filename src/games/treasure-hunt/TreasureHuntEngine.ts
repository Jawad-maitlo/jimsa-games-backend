import { GameEngine, ActionValidationResult, buildRewards } from "../GameEngine";
import { GamePlayerResult } from "../../../shared/types/game";
import { RoomPlayer, RoomSettings } from "../../../shared/types/room";

interface TreasureStage {
  id: string;
  chamberName: string;
  clue: string;
  hint: string;
  acceptedAnswers: string[]; // SECRET: never sent to client!
  basePoints: number;
}

const PUZZLE_BANK: TreasureStage[] = [
  {
    id: "st1",
    chamberName: "Gate of Echoes",
    clue: "I speak without a mouth and hear without ears. I have nobody, but I come alive with wind. What am I?",
    hint: "You hear it bounce back in a canyon (4 letters).",
    acceptedAnswers: ["echo", "an echo"],
    basePoints: 100,
  },
  {
    id: "st2",
    chamberName: "Hall of Maps",
    clue: "I have cities, but no houses. I have mountains, but no trees. I have water, but no fish. What am I?",
    hint: "Travelers fold it or open it on a phone (3 letters).",
    acceptedAnswers: ["map", "a map"],
    basePoints: 120,
  },
  {
    id: "st3",
    chamberName: "Cipher Vault",
    clue: "What has keys that open no locks, space but no room, and lets you enter yet never go inside?",
    hint: "You are typing on one right now.",
    acceptedAnswers: ["keyboard", "a keyboard"],
    basePoints: 140,
  },
  {
    id: "st4",
    chamberName: "Clockwork Sanctum",
    clue: "The more of this there is, the less you see. What is it?",
    hint: "It arrives when all the lights go out.",
    acceptedAnswers: ["darkness", "dark"],
    basePoints: 160,
  },
  {
    id: "st5",
    chamberName: "Crown Chamber",
    clue: "Decode the sequence to open the final chest: 2, 6, 12, 20, 30, __ ?",
    hint: "Look at the differences: +4, +6, +8, +10, +12...",
    acceptedAnswers: ["42"],
    basePoints: 200,
  },
];

export interface TreasurePlayerState {
  id: string;
  displayName: string;
  avatarUrl: string;
  stageIndex: number;
  score: number;
  hintUsedForStage: boolean;
  finished: boolean;
  finishTimeMs: number | null;
}

export interface TreasureHuntState {
  stages: TreasureStage[];
  players: Record<string, TreasurePlayerState>;
  playerOrder: string[];
  startedAt: number;
  endsAt: number;
  lastEvent: string;
  finished: boolean;
  reason: string;
}

export class TreasureHuntEngine implements GameEngine<TreasureHuntState> {
  readonly gameId = "treasure-hunt" as const;
  readonly minPlayers = 2;
  readonly maxPlayers = 20;
  readonly tickIntervalMs = 1000;

  initialize(players: RoomPlayer[], settings: RoomSettings): TreasureHuntState {
    const now = Date.now();
    const limitSec = Math.min(360, Math.max(90, settings.timeLimitSeconds || 210));
    const playerMap: Record<string, TreasurePlayerState> = {};
    const playerOrder = players.map((p) => p.id);

    players.forEach((p) => {
      playerMap[p.id] = {
        id: p.id,
        displayName: p.displayName,
        avatarUrl: p.avatarUrl,
        stageIndex: 0,
        score: 0,
        hintUsedForStage: false,
        finished: false,
        finishTimeMs: null,
      };
    });

    return {
      stages: PUZZLE_BANK,
      players: playerMap,
      playerOrder,
      startedAt: now,
      endsAt: now + limitSec * 1000,
      lastEvent: "The Treasure Hunt has begun! Solve all 5 chambers to unlock the vault!",
      finished: false,
      reason: "",
    };
  }

  handleAction(
    state: TreasureHuntState,
    playerId: string,
    action: { type: "answer"; answer: string } | { type: "hint" }
  ): ActionValidationResult<TreasureHuntState> {
    if (state.finished) return { state, accepted: false, error: "Hunt has ended" };
    const player = state.players[playerId];
    if (!player || player.finished) return { state, accepted: false, error: "You already completed the hunt" };

    const stage = state.stages[player.stageIndex];
    if (!stage) return { state, accepted: false, error: "No active chamber" };

    if (action?.type === "hint") {
      player.hintUsedForStage = true;
      return { state, accepted: true, broadcastRequired: true };
    }

    if (action?.type === "answer") {
      const normalized = String(action.answer || "").trim().toLowerCase();
      if (!normalized) return { state, accepted: false, error: "Enter an answer first" };

      if (!stage.acceptedAnswers.includes(normalized)) {
        return { state, accepted: false, error: "Incorrect answer! Check the clue carefully." };
      }

      const penalty = player.hintUsedForStage ? 30 : 0;
      const elapsedSec = Math.floor((Date.now() - state.startedAt) / 1000);
      const speedBonus = Math.max(0, 50 - Math.floor(elapsedSec / 4));
      player.score += Math.max(40, stage.basePoints - penalty + speedBonus);
      player.stageIndex += 1;
      player.hintUsedForStage = false;

      if (player.stageIndex >= state.stages.length) {
        player.finished = true;
        player.finishTimeMs = Date.now() - state.startedAt;
        state.finished = true;
        state.reason = `${player.displayName} unlocked the Crown Chamber and claimed the Treasure!`;
        state.lastEvent = state.reason;
      } else {
        state.lastEvent = `${player.displayName} unlocked Chamber ${player.stageIndex + 1}!`;
      }

      return { state, accepted: true, broadcastRequired: true };
    }

    return { state, accepted: false, error: "Unknown action" };
  }

  onTick(state: TreasureHuntState, now: number) {
    if (!state.finished && now >= state.endsAt) {
      state.finished = true;
      state.reason = "Expedition time expired!";
      return { state, changed: true };
    }
    return { state, changed: false };
  }

  // Strictly omits acceptedAnswers!
  getPublicState(state: TreasureHuntState, viewerPlayerId: string) {
    const me = state.players[viewerPlayerId];
    const currentStage = me && !me.finished ? state.stages[me.stageIndex] : null;

    return {
      gameId: this.gameId,
      totalStages: state.stages.length,
      remainingSeconds: Math.max(0, Math.ceil((state.endsAt - Date.now()) / 1000)),
      currentStage: currentStage
        ? {
            index: me.stageIndex,
            chamberName: currentStage.chamberName,
            clue: currentStage.clue,
            hint: me.hintUsedForStage ? currentStage.hint : null,
            basePoints: currentStage.basePoints,
          }
        : null,
      players: state.playerOrder.map((id) => state.players[id]),
      lastEvent: state.lastEvent,
      finished: state.finished,
    };
  }

  checkGameOver(state: TreasureHuntState): boolean {
    return state.finished;
  }

  getGameOverReason(state: TreasureHuntState): string {
    return state.reason || "Treasure Hunt finished";
  }

  calculateResults(state: TreasureHuntState): GamePlayerResult[] {
    const sorted = Object.values(state.players).sort((a, b) => {
      if (a.finished && b.finished) return (a.finishTimeMs || 0) - (b.finishTimeMs || 0);
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.stageIndex - a.stageIndex || b.score - a.score;
    });

    return sorted.map((p, idx) => {
      const rank = idx + 1;
      const reward = buildRewards(rank, sorted.length);
      return {
        userId: p.id,
        displayName: p.displayName,
        score: p.score,
        rank,
        result: reward.result,
        xpEarned: reward.xpEarned,
        coinsEarned: reward.coinsEarned,
      };
    });
  }

  getBotAction(state: TreasureHuntState, botPlayerId: string) {
    if (state.finished) return null;
    const bot = state.players[botPlayerId];
    if (!bot || bot.finished) return null;
    // Bot solves roughly one stage every ~12-18 seconds
    if (Math.random() < 0.08) {
      const stage = state.stages[bot.stageIndex];
      if (stage) return { type: "answer", answer: stage.acceptedAnswers[0] };
    }
    return null;
  }
}
