import { Chess } from "chess.js";
import { GameEngine, ActionValidationResult, buildRewards } from "../GameEngine";
import { GamePlayerResult } from "../../../shared/types/game";
import { RoomPlayer, RoomSettings } from "../../../shared/types/room";

export interface ChessState {
  fen: string;
  whiteId: string;
  blackId: string;
  players: Record<string, { id: string; displayName: string; avatarUrl: string; color: "w" | "b" }>;
  history: string[];
  lastMove: { from: string; to: string } | null;
  winnerId: string | null;
  isDraw: boolean;
  finished: boolean;
  reason: string;
}

export class ChessEngine implements GameEngine<ChessState> {
  readonly gameId = "chess" as const;
  readonly minPlayers = 2;
  readonly maxPlayers = 2;

  initialize(players: RoomPlayer[], _settings: RoomSettings): ChessState {
    const chess = new Chess();
    const white = players[0];
    const black = players[1];

    return {
      fen: chess.fen(),
      whiteId: white.id,
      blackId: black.id,
      players: {
        [white.id]: { id: white.id, displayName: white.displayName, avatarUrl: white.avatarUrl, color: "w" },
        [black.id]: { id: black.id, displayName: black.displayName, avatarUrl: black.avatarUrl, color: "b" },
      },
      history: [],
      lastMove: null,
      winnerId: null,
      isDraw: false,
      finished: false,
      reason: "",
    };
  }

  handleAction(
    state: ChessState,
    playerId: string,
    action: { type: "move"; from: string; to: string; promotion?: string } | { type: "resign" }
  ): ActionValidationResult<ChessState> {
    if (state.finished) {
      return { state, accepted: false, error: "Chess match is already over" };
    }
    const player = state.players[playerId];
    if (!player) {
      return { state, accepted: false, error: "You are not a player in this match" };
    }

    if (action?.type === "resign") {
      state.finished = true;
      state.winnerId = player.color === "w" ? state.blackId : state.whiteId;
      state.reason = `${player.displayName} resigned.`;
      return { state, accepted: true, broadcastRequired: true };
    }

    if (action?.type !== "move") {
      return { state, accepted: false, error: "Invalid chess action" };
    }

    const chess = new Chess(state.fen);
    if (chess.turn() !== player.color) {
      return { state, accepted: false, error: "It is not your turn" };
    }

    try {
      const move = chess.move({
        from: action.from,
        to: action.to,
        promotion: (action.promotion as "q" | "r" | "b" | "n") || "q",
      });
      if (!move) {
        return { state, accepted: false, error: "Illegal move" };
      }

      state.fen = chess.fen();
      state.history.push(move.san);
      state.lastMove = { from: move.from, to: move.to };

      if (chess.isCheckmate()) {
        state.finished = true;
        state.winnerId = playerId;
        state.reason = `Checkmate! ${player.displayName} wins!`;
      } else if (chess.isDraw() || chess.isStalemate() || chess.isThreefoldRepetition() || chess.isInsufficientMaterial()) {
        state.finished = true;
        state.isDraw = true;
        state.reason = chess.isStalemate() ? "Draw by stalemate." : "Match ended in a draw.";
      }

      return { state, accepted: true, broadcastRequired: true };
    } catch {
      return { state, accepted: false, error: "Illegal chess move" };
    }
  }

  getPublicState(state: ChessState, viewerPlayerId: string) {
    const chess = new Chess(state.fen);
    const viewer = state.players[viewerPlayerId];
    const legalMoves = !state.finished && viewer && chess.turn() === viewer.color
      ? chess.moves({ verbose: true }).map((m) => ({ from: m.from, to: m.to, san: m.san }))
      : [];

    return {
      gameId: this.gameId,
      fen: state.fen,
      board: chess.board(),
      turn: chess.turn(),
      inCheck: chess.inCheck(),
      white: state.players[state.whiteId],
      black: state.players[state.blackId],
      myColor: viewer?.color || null,
      history: state.history,
      lastMove: state.lastMove,
      legalMoves,
      finished: state.finished,
      reason: state.reason,
    };
  }

  checkGameOver(state: ChessState): boolean {
    return state.finished;
  }

  getGameOverReason(state: ChessState): string {
    return state.reason || "Chess match completed";
  }

  calculateResults(state: ChessState): GamePlayerResult[] {
    const list = [state.players[state.whiteId], state.players[state.blackId]];
    if (state.isDraw) {
      return list.map((p) => {
        const reward = buildRewards(1, 2, true);
        return {
          userId: p.id,
          displayName: p.displayName,
          score: 120,
          rank: 1,
          result: "draw",
          xpEarned: reward.xpEarned,
          coinsEarned: reward.coinsEarned,
        };
      });
    }

    const sorted = list.sort((a, b) => (a.id === state.winnerId ? -1 : b.id === state.winnerId ? 1 : 0));
    return sorted.map((p, idx) => {
      const rank = idx + 1;
      const reward = buildRewards(rank, 2);
      return {
        userId: p.id,
        displayName: p.displayName,
        score: rank === 1 ? 300 : 80,
        rank,
        result: reward.result,
        xpEarned: reward.xpEarned,
        coinsEarned: reward.coinsEarned,
      };
    });
  }

  getBotAction(state: ChessState, botPlayerId: string) {
    if (state.finished) return null;
    const bot = state.players[botPlayerId];
    if (!bot) return null;
    const chess = new Chess(state.fen);
    if (chess.turn() !== bot.color) return null;
    const moves = chess.moves({ verbose: true });
    if (moves.length === 0) return null;
    // Prefer captures if available, else random legal move
    const captures = moves.filter((m) => Boolean(m.captured));
    const chosen = captures.length > 0
      ? captures[Math.floor(Math.random() * captures.length)]
      : moves[Math.floor(Math.random() * moves.length)];
    return { type: "move", from: chosen.from, to: chosen.to, promotion: "q" };
  }
}
