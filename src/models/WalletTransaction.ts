import mongoose, { Schema, Document } from "mongoose";

export interface IWalletTransaction extends Document {
  userId: string;
  type: "earn" | "spend" | "bonus";
  amount: number;
  reason: string;
  matchId?: string;
  createdAt: Date;
}

const WalletTransactionSchema = new Schema<IWalletTransaction>(
  {
    userId: { type: String, required: true, index: true },
    type: { type: String, enum: ["earn", "spend", "bonus"], required: true },
    amount: { type: Number, required: true },
    reason: { type: String, required: true },
    matchId: { type: String },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export const WalletTransactionModel =
  mongoose.models.WalletTransaction ||
  mongoose.model<IWalletTransaction>("WalletTransaction", WalletTransactionSchema);
