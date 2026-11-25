import { describe, it, expect } from "vitest";
import { RedLightGreenLightEngine } from "../src/games/red-light-green-light/RedLightGreenLightEngine";
import { GlassBridgeEngine } from "../src/games/glass-bridge/GlassBridgeEngine";
import { CardClashEngine } from "../src/games/card-clash/CardClashEngine";
import { ChessEngine } from "../src/games/chess/ChessEngine";
import { LudoEngine } from "../src/games/ludo/LudoEngine";
import { TrustOrBetrayEngine } from "../src/games/trust-or-betray/TrustOrBetrayEngine";
import { TreasureHuntEngine } from "../src/games/treasure-hunt/TreasureHuntEngine";
import { RoomPlayer } from "../shared/types/room";

const mockPlayers: RoomPlayer[] = [
  { id: "p1", username: "alice", displayName: "Alice", avatarUrl: "AL", isHost: true, isReady: true, isConnected: true, joinedAt: 1 },
  { id: "p2", username: "bob", displayName: "Bob", avatarUrl: "BO", isHost: false, isReady: true, isConnected: true, joinedAt: 2 },
];

describe("Server-Authoritative Game Engines", () => {
  it("Red Light Green Light eliminates players moving during RED phase", () => {
    const engine = new RedLightGreenLightEngine();
    const state = engine.initialize(mockPlayers, {});
    state.phase = "RED";
    state.phaseStartedAt = Date.now() - 1000;
    const res = engine.handleAction(state, "p1", { type: "move" });
    expect(res.accepted).toBe(true);
    expect(res.state.players["p1"].eliminated).toBe(true);
  });

  it("Glass Bridge never leaks secretSafeTiles in public state", () => {
    const engine = new GlassBridgeEngine();
    const state = engine.initialize(mockPlayers, { bridgeLength: 6 });
    const pub = engine.getPublicState(state, "p1") as Record<string, unknown>;
    expect(pub.secretSafeTiles).toBeUndefined();
    expect(pub.rows).toBe(6);
  });

  it("Card Clash strictly isolates private hands per player", () => {
    const engine = new CardClashEngine();
    const state = engine.initialize(mockPlayers, {});
    const pub1 = engine.getPublicState(state, "p1");
    const pub2 = engine.getPublicState(state, "p2");
    expect(pub1.myHand).toHaveLength(7);
    expect(pub2.myHand).toHaveLength(7);
    expect(pub1.myHand[0].id).not.toBe(pub2.myHand[0].id);
    expect((pub1 as any).hands).toBeUndefined();
  });

  it("Chess validates legal moves and rejects illegal moves", () => {
    const engine = new ChessEngine();
    const state = engine.initialize(mockPlayers, {});
    const illegal = engine.handleAction(state, "p1", { type: "move", from: "e2", to: "e5" });
    expect(illegal.accepted).toBe(false);
    const legal = engine.handleAction(state, "p1", { type: "move", from: "e2", to: "e4" });
    expect(legal.accepted).toBe(true);
  });

  it("Ludo validates server-generated dice and turn order", () => {
    const engine = new LudoEngine();
    const state = engine.initialize(mockPlayers, {});
    const wrongTurn = engine.handleAction(state, "p2", { type: "roll" });
    expect(wrongTurn.accepted).toBe(false);
    const validRoll = engine.handleAction(state, "p1", { type: "roll" });
    expect(validRoll.accepted).toBe(true);
  });

  it("Trust or Betray keeps decisions hidden until all players submit", () => {
    const engine = new TrustOrBetrayEngine();
    const state = engine.initialize(mockPlayers, { rounds: 3 });
    engine.handleAction(state, "p1", { type: "decide", choice: "BETRAY" });
    const p2View = engine.getPublicState(state, "p2");
    expect(p2View.myChoice).toBeNull();
    expect((p2View as any).pendingChoices).toBeUndefined();

    engine.handleAction(state, "p2", { type: "decide", choice: "COOPERATE" });
    expect(state.phase).toBe("REVEAL");
    expect(state.players["p1"].score).toBe(5);
    expect(state.players["p2"].score).toBe(0);
  });

  it("Treasure Hunt validates answers on server without leaking solutions", () => {
    const engine = new TreasureHuntEngine();
    const state = engine.initialize(mockPlayers, {});
    const pub = engine.getPublicState(state, "p1") as any;
    expect(pub.currentStage.acceptedAnswers).toBeUndefined();
    const bad = engine.handleAction(state, "p1", { type: "answer", answer: "wrong" });
    expect(bad.accepted).toBe(false);
    const good = engine.handleAction(state, "p1", { type: "answer", answer: "echo" });
    expect(good.accepted).toBe(true);
    expect(state.players["p1"].stageIndex).toBe(1);
  });
});
