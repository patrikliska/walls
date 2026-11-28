import { BALANCE } from "@hradby/rules";
import type { CityView, MeView } from "@hradby/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "../src/auth/password.ts";
import { createTestGame, sessionCookie, type TestGame } from "./fixtures.ts";

let game: TestGame;

beforeEach(async () => {
  game = await createTestGame();
});

afterEach(async () => {
  await game.close();
});

describe("passwords", () => {
  it("verifies the right password only", async () => {
    const hash = await hashPassword("tajné-heslo");
    expect(hash).not.toContain("tajné-heslo");
    expect(await verifyPassword("tajné-heslo", hash)).toBe(true);
    expect(await verifyPassword("jiné-heslo", hash)).toBe(false);
  });
});

describe("accounts", () => {
  it("registers, logs out, logs in and keeps one house per world", async () => {
    const username = `Karel_${Date.now().toString(36)}`;
    const register = await game.app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { username, password: "dlouhé-heslo" },
    });
    expect(register.statusCode).toBe(200);
    expect((register.json() as MeView).house).toBeNull();
    const cookie = sessionCookie(register);
    expect(register.cookies[0]).toMatchObject({ httpOnly: true, sameSite: "Lax" });

    const join = await game.app.inject({
      method: "POST",
      url: "/api/world/join",
      headers: { cookie },
      payload: { houseName: "Rod Karlů" },
    });
    expect((join.json() as MeView).house?.name).toBe("Rod Karlů");
    const again = await game.app.inject({
      method: "POST",
      url: "/api/world/join",
      headers: { cookie },
      payload: { houseName: "Rod Druhý" },
    });
    expect(again.json()).toEqual({ error: "already_joined" });

    const logout = await game.app.inject({ method: "POST", url: "/api/auth/logout", headers: { cookie } });
    expect(logout.statusCode).toBe(204);
    expect((await game.app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie } })).statusCode).toBe(401);

    const login = await game.app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { username: username.toUpperCase(), password: "dlouhé-heslo" },
    });
    expect(login.statusCode).toBe(200);
    expect((login.json() as MeView).house?.name).toBe("Rod Karlů");
  });

  it("rejects a taken username, a wrong password and requests without a session", async () => {
    const first = await game.player();
    const taken = await game.app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { username: first.username, password: "cokoli-123" },
    });
    expect(taken.json()).toEqual({ error: "username_taken" });

    const wrong = await game.app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { username: first.username, password: "spatne-heslo" },
    });
    expect(wrong.statusCode).toBe(401);
    expect(wrong.json()).toEqual({ error: "invalid_credentials" });

    expect((await game.app.inject({ method: "GET", url: "/api/house" })).json()).toEqual({ error: "unauthorized" });
  });

  it("says when a signed-in user has no house yet", async () => {
    const register = await game.app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { username: `bez_rodu_${Date.now().toString(36)}`, password: "heslo-123" },
    });
    const response = await game.app.inject({
      method: "GET",
      url: "/api/house",
      headers: { cookie: sessionCookie(register) },
    });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: "no_house" });
  });
});

describe("many houses in one city", () => {
  it("spreads houses over districts and shows them all on the city", async () => {
    const players = [await game.player(), await game.player(), await game.player(), await game.player()];
    expect(new Set(players.map((p) => p.house.cityId)).size).toBe(1);

    const city: CityView = (await players[0]!.request("GET", "/api/city")).json();
    expect(city.houses.map((h) => h.district).toSorted()).toEqual([0, 1, 2, 3]);
    for (const p of players) {
      const owned = city.plots.filter((plot) => plot.ownerHouseId === p.house.id);
      expect(owned).toHaveLength(BALANCE.house.startingCityPlots + BALANCE.house.startingRuralPlots);
    }
  });
});
