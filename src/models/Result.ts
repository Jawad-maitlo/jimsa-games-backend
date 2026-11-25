import mongoose, { Schema, Document } from "mongoose";

export interface IResultPlayer {
  userId: string;
  displayName: string;
  avatarUrl?: string;
  score: number;
  rank: number;
  result: "winner" | "runner-up" | "eliminated" | "draw" | "participant";
  xpEarned: number;
  coinsEarned: number;
}

export interface IResult extends Document {
  roomId: string;
  gameId: string;
  players: IResultPlayer[];
  startedAt: Date;
  finishedAt: Date;
  durationSeconds: number;
}

const ResultSchema = new Schema<IResult>({
  roomId: { type: String, required: true, index: true },
  gameId: { type: String, required: true, index: true },
  players: [
    {
      userId: { type: String, required: true },
      displayName: { type: String, required: true },
      avatarUrl: { type: String },
      score: { type: Number, required: true },
      rank: { type: Number, required: true },
      result: { type: String, required: true },
      xpEarned: { type: Number, default: 0 },
      coinsEarned: { type: Number, default: 0 },
    },
  ],
  startedAt: { type: Date, required: true },
  finishedAt: { type: Date, required: true, index: true },
  durationSeconds: { type: Number, required: true },
});

ResultSchema.index({ "players.userId": 1, finishedAt: -1 });

export const ResultModel =
  mongoose.models.Result || mongoose.model<IResult>("Result", ResultSchema);
