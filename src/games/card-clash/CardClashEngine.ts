import crypto from "crypto";
import { GameEngine, ActionValidationResult, buildRewards } from "../GameEngine";
import { GamePlayerResult } from "../../../shared/types/game";
import { RoomPlayer, RoomSettings } from "../../../shared/types/room";

export type CardColor = "red" | "blue" | "green" | "yellow" | "wild";
export type CardValue =
  | "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9"
  | "SKIP" | "REVERSE" | "DRAW2" | "WILD" | "WILD4";

export interface ClashCard {
  id: string;
  color: CardColor;
  value: CardValue;
}

export interface CardClashState {
  deck: ClashCard[];
  discardPile: ClashCard[];
  hands: Record<string, ClashCard[]>; // STRICTLY PRIVATE PER PLAYER
  players: Record<string, { id: string; displayName: string; avatarUrl: string }>;
  turnOrder: string[];
  currentTurnIndex: number;
  direction: 1 | -1;
  activeColor: Exclude<CardColor, "wild">;
  lastEvent: string;
  winnerId: string | null;
  finished: boolean;
  reason: string;
}

const COLORS: Array<Exclude<CardColor, "wild">> = ["red", "blue", "green", "yellow"];

function createShuffledDeck(): ClashCard[] {
  const deck: ClashCard[] = [];
  let seq = 0;
  for (const color of COLORS) {
    deck.push({ id: `c_${seq++}`, color, value: "0" });
    const vals: CardValue[] = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "SKIP", "REVERSE", "DRAW2"];
    for (const value of vals) {
      deck.push({ id: `c_${seq++}`, color, value });
      deck.push({ id: `c_${seq++}`, color, value });
    }
  }
  for (let i = 0; i < 4; i++) {
    deck.push({ id: `c_${seq++}`, color: "wild", value: "WILD" });
    deck.push({ id: `c_${seq++}`, color: "wild", value: "WILD4" });
  }
  // Fisher-Yates using crypto.randomInt
  for (let i = deck.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

export class CardClashEngine implements GameEngine<CardClashState> {
  readonly gameId = "card-clash" as const;
  readonly minPlayers = 2;
  readonly maxPlayers = 10;

  initialize(players: RoomPlayer[], _settings: RoomSettings): CardClashState {
    const deck = createShuffledDeck();
    const hands: Record<string, ClashCard[]> = {};
    const playerMap: Record<string, { id: string; displayName: string; avatarUrl: string }> = {};
    const turnOrder = players.map((p) => p.id);

    for (const p of players) {
      playerMap[p.id] = { id: p.id, displayName: p.displayName, avatarUrl: p.avatarUrl };
      hands[p.id] = deck.splice(0, 7);
    }

    // Pick first non-wild card for discard pile
    let firstIdx = deck.findIndex((c) => c.color !== "wild");
    if (firstIdx < 0) firstIdx = 0;
    const [firstCard] = deck.splice(firstIdx, 1);

    return {
      deck,
      discardPile: [firstCard],
      hands,
      players: playerMap,
      turnOrder,
      currentTurnIndex: 0,
      direction: 1,
      activeColor: firstCard.color === "wild" ? "red" : firstCard.color,
      lastEvent: `Card Clash begins! ${playerMap[turnOrder[0]].displayName}'s turn.`,
      winnerId: null,
      finished: false,
      reason: "",
    };
  }

  private drawCards(state: CardClashState, playerId: string, count: number): void {
    for (let i = 0; i < count; i++) {
      if (state.deck.length === 0) {
        if (state.discardPile.length <= 1) break;
        const top = state.discardPile.pop()!;
        const recycled = state.discardPile.splice(0);
        for (let k = recycled.length - 1; k > 0; k--) {
          const j = crypto.randomInt(0, k + 1);
          [recycled[k], recycled[j]] = [recycled[j], recycled[k]];
        }
        state.deck = recycled;
        state.discardPile = [top];
      }
      const card = state.deck.pop();
      if (card) state.hands[playerId].push(card);
    }
  }

  private canPlay(card: ClashCard, top: ClashCard, activeColor: Exclude<CardColor, "wild">): boolean {
    if (card.color === "wild") return true;
    return card.color === activeColor || card.value === top.value;
  }

  private advance(state: CardClashState, steps = 1): void {
    const n = state.turnOrder.length;
    state.currentTurnIndex = (((state.currentTurnIndex + state.direction * steps) % n) + n) % n;
  }

  handleAction(
    state: CardClashState,
    playerId: string,
    action:
      | { type: "play"; cardId: string; chosenColor?: Exclude<CardColor, "wild"> }
      | { type: "draw" }
  ): ActionValidationResult<CardClashState> {
    if (state.finished) {
      return { state, accepted: false, error: "Game already ended" };
    }
    const activeId = state.turnOrder[state.currentTurnIndex];
    if (playerId !== activeId) {
      return { state, accepted: false, error: "Not your turn" };
    }

    const hand = state.hands[playerId];
    const playerName = state.players[playerId].displayName;

    if (action?.type === "draw") {
      this.drawCards(state, playerId, 1);
      state.lastEvent = `${playerName} drew a card.`;
      this.advance(state, 1);
      return { state, accepted: true, broadcastRequired: true };
    }

    if (action?.type === "play") {
      const cardIdx = hand.findIndex((c) => c.id === action.cardId);
      if (cardIdx < 0) {
        return { state, accepted: false, error: "Card not found in your hand" };
      }
      const card = hand[cardIdx];
      const top = state.discardPile[state.discardPile.length - 1];
      if (!this.canPlay(card, top, state.activeColor)) {
        return { state, accepted: false, error: "That card cannot be played on the current discard" };
      }

      hand.splice(cardIdx, 1);
      state.discardPile.push(card);

      if (card.color === "wild") {
        const chosen = action.chosenColor && COLORS.includes(action.chosenColor) ? action.chosenColor : "red";
        state.activeColor = chosen;
      } else {
        state.activeColor = card.color;
      }

      if (hand.length === 0) {
        state.finished = true;
        state.winnerId = playerId;
        state.reason = `${playerName} emptied their hand and won Card Clash!`;
        state.lastEvent = state.reason;
        return { state, accepted: true, broadcastRequired: true };
      }

      let step = 1;
      if (card.value === "REVERSE") {
        if (state.turnOrder.length === 2) {
          step = 2; // In 2-player mode, Reverse acts as Skip
          state.lastEvent = `${playerName} played REVERSE (acts as Skip)!`;
        } else {
          state.direction = state.direction === 1 ? -1 : 1;
          state.lastEvent = `${playerName} reversed turn direction!`;
        }
      } else if (card.value === "SKIP") {
        step = 2;
        state.lastEvent = `${playerName} played SKIP!`;
      } else if (card.value === "DRAW2") {
        const nextIdx = (((state.currentTurnIndex + state.direction) % state.turnOrder.length) + state.turnOrder.length) % state.turnOrder.length;
        const targetId = state.turnOrder[nextIdx];
        this.drawCards(state, targetId, 2);
        step = 2;
        state.lastEvent = `${playerName} hit ${state.players[targetId].displayName} with +2!`;
      } else if (card.value === "WILD4") {
        const nextIdx = (((state.currentTurnIndex + state.direction) % state.turnOrder.length) + state.turnOrder.length) % state.turnOrder.length;
        const targetId = state.turnOrder[nextIdx];
        this.drawCards(state, targetId, 4);
        step = 2;
        state.lastEvent = `${playerName} played WILD +4 (${state.activeColor.toUpperCase()}) on ${state.players[targetId].displayName}!`;
      } else {
        state.lastEvent = `${playerName} played ${card.color === "wild" ? "WILD → " + state.activeColor.toUpperCase() : card.color.toUpperCase() + " " + card.value}.`;
      }

      this.advance(state, step);
      return { state, accepted: true, broadcastRequired: true };
    }

    return { state, accepted: false, error: "Invalid action" };
  }

  // STRICT PRIVATE STATE FILTERING: only sends viewer's own hand!
  getPublicState(state: CardClashState, viewerPlayerId: string) {
    const topCard = state.discardPile[state.discardPile.length - 1];
    const activeId = state.turnOrder[state.currentTurnIndex];

    return {
      gameId: this.gameId,
      topCard,
      activeColor: state.activeColor,
      deckCount: state.deck.length,
      direction: state.direction,
      currentTurnPlayerId: activeId,
      isMyTurn: !state.finished && activeId === viewerPlayerId,
      myHand: state.hands[viewerPlayerId] || [],
      players: state.turnOrder.map((id) => ({
        ...state.players[id],
        cardCount: (state.hands[id] || []).length,
      })),
      lastEvent: state.lastEvent,
      finished: state.finished,
    };
  }

  checkGameOver(state: CardClashState): boolean {
    return state.finished;
  }

  getGameOverReason(state: CardClashState): string {
    return state.reason || "Card Clash concluded";
  }

  calculateResults(state: CardClashState): GamePlayerResult[] {
    const sorted = state.turnOrder
      .map((id) => ({
        ...state.players[id],
        cardsLeft: (state.hands[id] || []).length,
      }))
      .sort((a, b) => a.cardsLeft - b.cardsLeft);

    return sorted.map((p, idx) => {
      const rank = idx + 1;
      const reward = buildRewards(rank, sorted.length);
      return {
        userId: p.id,
        displayName: p.displayName,
        score: Math.max(20, 220 - p.cardsLeft * 20),
        rank,
        result: reward.result,
        xpEarned: reward.xpEarned,
        coinsEarned: reward.coinsEarned,
      };
    });
  }

  getBotAction(state: CardClashState, botPlayerId: string) {
    if (state.finished) return null;
    if (state.turnOrder[state.currentTurnIndex] !== botPlayerId) return null;
    const hand = state.hands[botPlayerId] || [];
    const top = state.discardPile[state.discardPile.length - 1];
    const playable = hand.find((c) => this.canPlay(c, top, state.activeColor));
    if (playable) {
      return {
        type: "play",
        cardId: playable.id,
        chosenColor: COLORS[Math.floor(Math.random() * COLORS.length)],
      };
    }
    return { type: "draw" };
  }
}
