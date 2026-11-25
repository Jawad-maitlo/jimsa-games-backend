import http from "http";
import { Server } from "socket.io";
import { createApp } from "./app";
import { env } from "./config/env";
import { connectDatabase } from "./config/db";
import { initializeSockets } from "./sockets/socketHandler";

async function bootstrap() {
  await connectDatabase();

  const app = createApp();
  const server = http.createServer(app);

  const io = new Server(server, {
    cors: {
      origin: env.nodeEnv === "production" ? env.frontendUrls : true,
      methods: ["GET", "POST"],
      credentials: true,
    },
    pingTimeout: 20000,
    pingInterval: 10000,
  });

  initializeSockets(io);

  server.listen(env.port, "0.0.0.0", () => {
    console.log(`[Jimsa Games] Backend listening on http://0.0.0.0:${env.port}`);
  });
}

bootstrap().catch((err) => {
  console.error("[Jimsa Games] Fatal startup error:", err);
  process.exit(1);
});
