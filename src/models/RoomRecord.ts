import mongoose, { Schema, Document } from "mongoose";

export interface IRoomRecord extends Document {
  roomId: string;
  pin: string;
  gameId: string;
  hostId: string;
  visibility: "public" | "private";
  status: string;
  maxPlayers: number;
  settings: Record<string, unknown>;
  createdAt: Date;
  finishedAt?: Date | null;
}

const RoomRecordSchema = new Schema<IRoomRecord>({
  roomId: { type: String, required: true, unique: true },
  pin: { type: String, required: true, index: true },
  gameId: { type: String, required: true },
  hostId: { type: String, required: true },
  visibility: { type: String, enum: ["public", "private"], default: "private" },
  status: { type: String, default: "WAITING", index: true },
  maxPlayers: { type: Number, required: true },
  settings: { type: Schema.Types.Mixed, default: {} },
  createdAt: { type: Date, default: Date.now },
  finishedAt: { type: Date, default: null },
});

export const RoomRecordModel =
  mongoose.models.RoomRecord ||
  mongoose.model<IRoomRecord>("RoomRecord", RoomRecordSchema);
