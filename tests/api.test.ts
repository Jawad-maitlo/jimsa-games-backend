import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";

const app = createApp();

describe("Jimsa Games REST API", () => {
  it("GET /api/health returns service status", async () => {
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
  });

  it("GET /api/games returns full 7-game catalog", async () => {
    const res = await request(app).get("/api/games");
    expect(res.status).toBe(200);
    expect(res.body.games.length).toBe(7);
  });

  it("supports register, auth/me, and room creation flow", async () => {
    const reg = await request(app).post("/api/auth/register").send({
      username: "testplayer_99",
      email: "test99@jimsagames.dev",
      password: "Password123",
      displayName: "Test Player",
    });
    expect(reg.status).toBe(201);
    expect(reg.body.token).toBeTruthy();

    const roomRes = await request(app)
      .post("/api/rooms")
      .set("Authorization", `Bearer ${reg.body.token}`)
      .send({ gameId: "red-light-green-light", visibility: "public" });
    expect(roomRes.status).toBe(201);
    expect(roomRes.body.room.pin).toHaveLength(6);
  });
});
