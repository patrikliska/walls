import type { AddressInfo } from "node:net";
import type { LiveMessage } from "@hradby/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestGame, type TestGame } from "./fixtures.ts";

let game: TestGame;

beforeEach(async () => {
  game = await createTestGame();
});

afterEach(async () => {
  await game.close();
});

async function connect(cookie: string): Promise<{ messages: LiveMessage[]; socket: WebSocket }> {
  const { port } = game.app.server.address() as AddressInfo;
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { cookie } } as unknown as string[]);
  const messages: LiveMessage[] = [];
  socket.addEventListener("message", (event) => messages.push(JSON.parse(String(event.data))));
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener("open", () => resolve());
    socket.addEventListener("error", () => reject(new Error("WebSocket failed")));
  });
  return { messages, socket };
}

describe("live updates", () => {
  it("tells the other houses in the city about market changes and the trading houses about their own", async () => {
    const seller = await game.player();
    const watcher = await game.player();
    await game.app.listen({ port: 0, host: "127.0.0.1" });

    const watching = await connect(watcher.cookie);
    const selling = await connect(seller.cookie);
    await expect.poll(() => game.hub.connections()).toBe(2);

    await seller.request("POST", "/api/market/orders", { side: "sell", resource: "wood", price: 2, quantity: 5 });

    await expect.poll(() => watching.messages).toEqual([{ type: "changed", topics: ["market"] }]);
    await expect.poll(() => selling.messages).toEqual([{ type: "changed", topics: ["market", "house"] }]);
    watching.socket.close();
    selling.socket.close();
  });

  it("refuses a connection without a session", async () => {
    await game.app.listen({ port: 0, host: "127.0.0.1" });
    const { port } = game.app.server.address() as AddressInfo;
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const outcome = await new Promise<string>((resolve) => {
      socket.addEventListener("open", () => resolve("open"));
      socket.addEventListener("error", () => resolve("error"));
    });
    expect(outcome).toBe("error");
  });
});
