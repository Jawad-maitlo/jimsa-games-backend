import { GameId, GamePlayerResult } from "../../shared/types/game";
import { RoomPlayer, RoomSettings } from "../../shared/types/room";

export interface ActionValidationResult<TState> {
  state: TState;
  accepted: boolean;
  error?: string;
  broadcastRequired?: boolean;
}

export interface GameEngine<TState = any, TAction = any, TPublicState = any> {
  readonly gameId: GameId;
  readonly minPlayers: number;
  readonly maxPlayers: number;
  readonly tickIntervalMs?: number;

  initialize(players: RoomPlayer[], settings: RoomSettings): TState;
  handleAction(
    state: TState,
    playerId: string,
    action: TAction
  ): ActionValidationResult<TState>;
  onTick?(state: TState, now: number): { state: TState; changed: boolean };
  getPublicState(state: TState, viewerPlayerId: string): TPublicState;
  checkGameOver(state: TState): boolean;
  getGameOverReason(state: TState): string;
  calculateResults(state: TState): GamePlayerResult[];
  getBotAction?(state: TState, botPlayerId: string): TAction | null;
}

export function buildRewards(
  rank: number,
  totalPlayers: number,
  isDraw = false
): { xpEarned: number; coinsEarned: number; result: GamePlayerResult["result"] } {
  if (isDraw) {
    return { xpEarned: 75, coinsEarned: 35, result: "draw" };
  }
  if (rank === 1) {
    return { xpEarned: 150 + totalPlayers * 15, coinsEarned: 80 + totalPlayers * 10, result: "winner" };
  }
  if (rank === 2) {
    return { xpEarned: 90 + totalPlayers * 8, coinsEarned: 45, result: "runner-up" };
  }
  return { xpEarned: 45, coinsEarned: 20, result: "participant" };
}
