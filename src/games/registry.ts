import { GameId } from "../../shared/types/game";
import { GameEngine } from "./GameEngine";
import { RedLightGreenLightEngine } from "./red-light-green-light/RedLightGreenLightEngine";
import { GlassBridgeEngine } from "./glass-bridge/GlassBridgeEngine";
import { ChessEngine } from "./chess/ChessEngine";
import { LudoEngine } from "./ludo/LudoEngine";
import { CardClashEngine } from "./card-clash/CardClashEngine";
import { TrustOrBetrayEngine } from "./trust-or-betray/TrustOrBetrayEngine";
import { TreasureHuntEngine } from "./treasure-hunt/TreasureHuntEngine";

const engines: Record<GameId, GameEngine> = {
  "red-light-green-light": new RedLightGreenLightEngine(),
  "glass-bridge": new GlassBridgeEngine(),
  chess: new ChessEngine(),
  ludo: new LudoEngine(),
  "card-clash": new CardClashEngine(),
  "trust-or-betray": new TrustOrBetrayEngine(),
  "treasure-hunt": new TreasureHuntEngine(),
};

export function getGameEngine(gameId: GameId): GameEngine | null {
  return engines[gameId] || null;
}
