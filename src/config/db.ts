import mongoose from "mongoose";
import { env } from "./env";

let isMongoConnected = false;

export async function connectDatabase(): Promise<boolean> {
  if (!env.mongodbUri) {
    console.log(
      "[DB] MONGODB_URI not set — running in Local In-Memory Mode (zero-config dev). Set MONGODB_URI in backend/.env to enable MongoDB Atlas."
    );
    isMongoConnected = false;
    return false;
  }

  try {
    await mongoose.connect(env.mongodbUri, {
      serverSelectionTimeoutMS: 5000,
    });
    isMongoConnected = true;
    console.log("[DB] Connected to MongoDB Atlas successfully.");
    return true;
  } catch (err) {
    console.error(
      "[DB] MongoDB connection failed — falling back to Local In-Memory Mode:",
      err instanceof Error ? err.message : err
    );
    isMongoConnected = false;
    return false;
  }
}

export function getDbConnected(): boolean {
  return isMongoConnected && mongoose.connection.readyState === 1;
}
