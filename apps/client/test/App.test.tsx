import type { HouseBuildingView, LiveMessage, MeView } from "@hradby/shared";
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { BALANCE } from "@hradby/rules";
import { Provider } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { t } from "../src/i18n/index.ts";
import {
  CAMPAIGN_ID,
  FREE_PLOT,
  HOUSE_ID,
  PROPOSAL_ID,
  TARGET_CITY,
  campaignView,
  cityView,
  councilView,
  houseView,
  marketView,
  meView,
  regionView,
  seasonView,
  siegeView,
  treasuryView,
  warView,
  influenceView,
  loansView,
  HOME_PLOT,
  NPC_ID,
} from "./fixtures.ts";

// Flows wait for several renders in a row; when every package's tests run at once, the default second per wait
// was sometimes not enough on a busy machine.
configure({ asyncUtilTimeout: 5000 });

// PixiJS needs WebGL, which jsdom lacks; the map is covered by the end-to-end test.
vi.mock("../src/components/CityMap.tsx", () => ({ CityMap: () => <div data-testid="map" /> }));

type Reply = { status: number; body?: unknown };
type Handler = (url: string, init?: RequestInit) => Reply | undefined;

let me: MeView | null;
let override: Handler;
let calls: { method: string; url: string; body: unknown }[];

function routes(url: string): Reply {
  if (url === "/api/auth/me") return me ? { status: 200, body: me } : { status: 401, body: { error: "unauthorized" } };
  if (url === "/api/city") return { status: 200, body: cityView() };
  if (url === "/api/house") return { status: 200, body: houseView() };
  if (url === "/api/treasury") return { status: 200, body: treasuryView() };
  if (url === "/api/market") return { status: 200, body: marketView() };
  if (url === "/api/council") return { status: 200, body: councilView() };
  if (url === "/api/war") return { status: 200, body: warView() };
  if (url === "/api/influence") return { status: 200, body: influenceView() };
  if (url === "/api/loans") return { status: 200, body: loansView() };
  if (url === "/api/world/region") return { status: 200, body: regionView() };
  if (url === "/api/world/season") return { status: 200, body: seasonView() };
  if (url === "/api/world/cities") return { status: 200, body: [{ id: "city", name: "Vranov", houseCount: 2, maxHouses: 50, camp: false }] };
  return { status: 404, body: { error: "not_found" } };
}

class FakeSocket extends EventTarget {
  static instances: FakeSocket[] = [];
  constructor(readonly url: string) {
    super();
    FakeSocket.instances.push(this);
  }
  close() {}
  receive(message: LiveMessage) {
    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(message) }));
  }
}

beforeEach(() => {
  me = meView();
  override = () => undefined;
  calls = [];
  FakeSocket.instances = [];
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const { status, body } = override(url, init) ?? routes(url);
      return new Response(body === undefined ? null : JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      });
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderApp() {
  return render(
    <Provider>
      <App />
    </Provider>,
  );
}

describe("signing in", () => {
  it("logs in, founds a house and enters the city", async () => {
    me = null;
    override = (url) => {
      if (url === "/api/auth/login") return { status: 200, body: meView(false) };
      if (url === "/api/world/join") return { status: 200, body: meView(true) };
      return undefined;
    };
    renderApp();

    fireEvent.change(await screen.findByLabelText(t("auth.username")), { target: { value: "karel" } });
    fireEvent.change(screen.getByLabelText(t("auth.password")), { target: { value: "heslo-123" } });
    fireEvent.click(screen.getByRole("button", { name: t("auth.login") }));

    fireEvent.change(await screen.findByLabelText(t("join.houseName")), { target: { value: "Rod Vydrů" } });
    fireEvent.click(screen.getByRole("button", { name: t("join.submit") }));

    expect(await screen.findByText(/Vranov/)).toBeTruthy();
    expect(calls.find((c) => c.url === "/api/auth/login")?.body).toEqual({ username: "karel", password: "heslo-123" });
    expect(calls.find((c) => c.url === "/api/world/join")?.body).toEqual({ houseName: "Rod Vydrů", cityId: "city" });
  });

  it("shows a wrong password in Czech", async () => {
    me = null;
    override = (url) =>
      url === "/api/auth/login" ? { status: 401, body: { error: "invalid_credentials" } } : undefined;
    renderApp();
    fireEvent.change(await screen.findByLabelText(t("auth.username")), { target: { value: "karel" } });
    fireEvent.change(screen.getByLabelText(t("auth.password")), { target: { value: "spatne-heslo" } });
    fireEvent.click(screen.getByRole("button", { name: t("auth.login") }));
    expect((await screen.findByRole("alert")).textContent).toBe(t("error.invalid_credentials"));
  });
});

describe("city screen", () => {
  it("shows the city, the house's resources, its district and the production strip", async () => {
    renderApp();
    expect(await screen.findByText(/Vranov/)).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(t("app.title"));
    expect(screen.getByText(t("city.state.peace"))).toBeTruthy();
    expect(screen.getByText(t("district.0"))).toBeTruthy();
    expect(screen.getByText(t("building.home"))).toBeTruthy();
    expect(screen.getByText(t("strip.title"))).toBeTruthy();
    // The council has its own tab (M10).
    fireEvent.click(screen.getByRole("tab", { name: t("tab.council") }));
    expect(screen.getByRole("heading", { name: t("council.title") })).toBeTruthy();
  });

  it("offers only city buildings on a city plot and sends the build request", async () => {
    const constructing: HouseBuildingView = {
      id: "mill",
      plotId: FREE_PLOT,
      ownerHouseId: HOUSE_ID,
      type: "mill",
      level: 0,
      status: "constructing",
      completesAt: Date.now() + 15 * 60_000,
    };
    override = (url, init) =>
      init?.method === "POST" && url === "/api/house/build"
        ? { status: 200, body: houseView({ buildings: [...houseView().buildings, constructing] }) }
        : undefined;

    renderApp();
    fireEvent.click(await screen.findByRole("button", { name: new RegExp(t("plot.city")) }));
    const options = screen.getByText(t("panel.buildTitle")).parentElement as HTMLElement;
    expect(within(options).queryByText(t("building.field"))).toBeNull();
    fireEvent.click(within(options).getByRole("button", { name: `${t("panel.build")}: ${t("building.mill")}` }));

    await waitFor(() =>
      expect(calls.find((c) => c.url === "/api/house/build")?.body).toEqual({ plotId: FREE_PLOT, type: "mill" }),
    );
    // On its tile and in the plot's card.
    expect((await screen.findAllByText(new RegExp(t("status.constructing")))).length).toBeGreaterThan(0);
  });

  it("shows the server's error in Czech", async () => {
    override = (_url, init) => (init?.method === "POST" ? { status: 409, body: { error: "not_enough_resources" } } : undefined);
    renderApp();
    fireEvent.click(await screen.findByRole("button", { name: new RegExp(t("plot.city")) }));
    fireEvent.click(screen.getByRole("button", { name: `${t("panel.build")}: ${t("building.mill")}` }));
    expect((await screen.findByRole("alert")).textContent).toContain(t("error.not_enough_resources"));
  });
});

describe("market and city tabs", () => {
  it("places an order and reports what was traded at once", async () => {
    override = (url, init) =>
      url === "/api/market/orders" && init?.method === "POST"
        ? { status: 200, body: { house: houseView(), filled: 10, order: null } }
        : undefined;
    renderApp();
    fireEvent.click(await screen.findByRole("tab", { name: t("tab.market") }));
    expect(screen.getByText(t("market.level", { quantity: "40", price: 2 }))).toBeTruthy();

    fireEvent.change(screen.getByLabelText(t("market.price")), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: t("market.submit.buy") }));

    expect(await screen.findByText(t("market.filled", { filled: 10 }))).toBeTruthy();
    expect(calls.find((c) => c.url === "/api/market/orders")?.body).toEqual({
      side: "buy",
      resource: "grain",
      quantity: 10,
      price: 2,
    });
  });

  it("lists the city's houses and its treasury", async () => {
    renderApp();
    fireEvent.click(await screen.findByRole("tab", { name: t("tab.city") }));
    expect(screen.getByText("Rod Sousedů")).toBeTruthy();
    expect(screen.getByText(t("treasury.tax", { percent: 15 }))).toBeTruthy();
  });
});

describe("influence tab", () => {
  it("shows who weighs what, buys NPC shares and buys from another house's offer", async () => {
    override = (url, init) =>
      init?.method === "POST" && (url === "/api/shares/buy" || url.startsWith("/api/shares/offers/"))
        ? { status: 200, body: { takenOver: false } }
        : undefined;
    renderApp();
    fireEvent.click(await screen.findByRole("tab", { name: t("tab.influence") }));
    expect(await screen.findByText(t("influence.title"))).toBeTruthy();
    expect(screen.getByText("Rod Kupců")).toBeTruthy();
    expect(screen.getByText(t("npc.takeover", { needed: BALANCE.shares.takeover - 4 }), { exact: false })).toBeTruthy();
    // Not enough influence: declaring is offered but disabled, with the reason.
    expect((screen.getByRole("button", { name: t("lord.declare") }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(t("error.not_enough_influence"))).toBeTruthy();

    fireEvent.change(screen.getByLabelText(t("npc.count")), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: t("npc.buy") }));
    await waitFor(() => expect(calls.find((c) => c.url === "/api/shares/buy")?.body).toEqual({ npcHouseId: NPC_ID, count: 2 }));

    fireEvent.click(screen.getByRole("button", { name: t("offer.buyOne", { price: "50" }) }));
    await waitFor(() => expect(calls.find((c) => c.url === "/api/shares/offers/offer/accept")?.body).toEqual({ count: 1 }));
  });
});

describe("council", () => {
  it("shows an open vote and sends my vote", async () => {
    override = (url) =>
      url === `/api/council/proposals/${PROPOSAL_ID}/vote` ? { status: 200, body: { resolved: false } } : undefined;
    renderApp();
    fireEvent.click(await screen.findByRole("tab", { name: t("tab.council") }));
    expect(await screen.findByText(t("proposal.set_tax", { percent: 20 }))).toBeTruthy();
    expect(screen.getByText(t("council.votes", { yes: 1, no: 0 }))).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: t("council.yes") }));
    await waitFor(() =>
      expect(calls.find((c) => c.url === `/api/council/proposals/${PROPOSAL_ID}/vote`)?.body).toEqual({ choice: "yes" }),
    );
  });

  it("proposes a tax change from the form", async () => {
    override = (url) => (url === "/api/council/proposals" ? { status: 200, body: { id: "new" } } : undefined);
    renderApp();
    fireEvent.click(await screen.findByRole("tab", { name: t("tab.council") }));
    fireEvent.click(await screen.findByRole("button", { name: t("council.new") }));
    fireEvent.change(screen.getByLabelText(t("council.taxPercent")), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: t("council.submit") }));
    await waitFor(() =>
      expect(calls.find((c) => c.url === "/api/council/proposals")?.body).toEqual({ type: "set_tax", rate: 0.1 }),
    );
  });
});

describe("debts", () => {
  const request = {
    id: "loan-1",
    borrower: { id: "other", name: "Rod Sousedů" },
    lender: null,
    amount: 50,
    repay: 60,
    termDays: 2,
    status: "open" as const,
    createdAt: Date.now(),
    fundedAt: null,
    dueAt: null,
    closedAt: null,
    collateral: [{ plotId: "x", x: 9, y: 9, kind: "city" as const, building: { type: "mill" as const, level: 2 } }],
    value: 420,
  };

  it("asks for a loan with a pledged plot and lends to another house", async () => {
    override = (url) => {
      if (url === "/api/loans") return { status: 200, body: loansView({ requests: [request] }) };
      if (url === "/api/loans/loan-1/fund") return { status: 200, body: { dueAt: Date.now() } };
      return undefined;
    };
    renderApp();
    fireEvent.click(await screen.findByRole("tab", { name: t("tab.loans") }));
    expect(await screen.findByText(t("loan.asks", { house: "Rod Sousedů" }))).toBeTruthy();
    expect(screen.getByText(t("loan.collateral", { plots: t("loan.collateralBuilding", { building: t("building.mill"), level: 2 }), value: "420" }))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t("loan.lend", { silver: "50" }) }));
    await waitFor(() => expect(calls.some((c) => c.url === "/api/loans/loan-1/fund" && c.method === "POST")).toBe(true));

    override = (url, init) =>
      url === "/api/loans" && init?.method === "POST" ? { status: 200, body: { id: "mine" } } : undefined;
    fireEvent.change(screen.getByLabelText(t("loan.amount")), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText(t("loan.repay")), { target: { value: "130" } });
    fireEvent.change(screen.getByLabelText(t("loan.days")), { target: { value: "4" } });
    fireEvent.click(screen.getByRole("checkbox", { name: t("loan.collateralBuilding", { building: t("building.home"), level: 1 }) }));
    fireEvent.click(screen.getByRole("button", { name: t("loan.ask") }));
    await waitFor(() =>
      expect(calls.find((c) => c.url === "/api/loans" && c.method === "POST")?.body).toEqual({
        amount: 100,
        repay: 130,
        termDays: 4,
        plotIds: [HOME_PLOT],
      }),
    );
  });
});

describe("exile", () => {
  it("proposes to drive another house out of the city", async () => {
    override = (url) => (url === "/api/council/proposals" ? { status: 200, body: { id: "new" } } : undefined);
    renderApp();
    fireEvent.click(await screen.findByRole("tab", { name: t("tab.council") }));
    fireEvent.click(await screen.findByRole("button", { name: t("council.new") }));
    fireEvent.change(screen.getByLabelText(t("council.type")), { target: { value: "exile" } });
    expect(screen.getByText(t("council.exileHint"))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t("council.submit") }));
    await waitFor(() => expect(calls.find((c) => c.url === "/api/council/proposals")?.body).toEqual({ type: "exile", houseId: "other" }));
  });

  it("shows the camp and the grudge after an exile", async () => {
    override = (url) => {
      if (url === "/api/city") return { status: 200, body: cityView({ name: "Tábor Vydrů", camp: { from: { id: "old", name: "Vranov" } } }) };
      if (url === "/api/war") return { status: 200, body: warView({ outOfWar: true, grudges: [{ city: { id: "old", name: "Vranov" }, since: 0 }] }) };
      return undefined;
    };
    renderApp();
    fireEvent.click(await screen.findByRole("tab", { name: t("tab.city") }));
    expect(await screen.findByText(t("camp.from", { city: "Vranov" }))).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: t("tab.war") }));
    expect(await screen.findByText(t("war.grudgeLine", { city: "Vranov" }))).toBeTruthy();
    expect(screen.getByText(t("war.outOfWar", { count: 3 }))).toBeTruthy();
    // A camp leads no campaigns.
    expect(screen.queryByRole("button", { name: t("war.propose") })).toBeNull();
  });
});

describe("war", () => {
  it("recruits men and proposes a campaign from the war tab", async () => {
    override = (url) => {
      if (url === "/api/house/retinue") return { status: 200, body: houseView({ retinue: 6 }) };
      if (url === "/api/council/proposals") return { status: 200, body: { id: "new" } };
      return undefined;
    };
    renderApp();
    fireEvent.click(await screen.findByRole("tab", { name: t("tab.war") }));
    fireEvent.change(await screen.findByLabelText(t("war.men")), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: t("war.recruit") }));
    await waitFor(() => expect(calls.find((c) => c.url === "/api/house/retinue")?.body).toEqual({ action: "recruit", men: 2 }));

    expect(screen.getByText("Lipník")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(t("war.gate")), { target: { value: "west" } });
    fireEvent.click(screen.getByRole("button", { name: t("war.propose") }));
    await waitFor(() =>
      expect(calls.find((c) => c.url === "/api/council/proposals")?.body).toEqual({
        type: "campaign",
        targetCityId: TARGET_CITY,
        gate: "west",
      }),
    );
    expect(await screen.findByText(t("war.proposed"))).toBeTruthy();
  });

  it("puts the siege on top, shows the defense strip and sets the retinue's post", async () => {
    const besieging = { ...campaignView(), defense: { wall: 4, gate: 0, fire: 0, sortie: 0 } };
    override = (url) => {
      if (url === "/api/city") return { status: 200, body: cityView({ state: "siege" }) };
      if (url === "/api/war") return { status: 200, body: warView({ incoming: [besieging] }) };
      if (url === "/api/house/defense") return { status: 200, body: houseView({ defense: { post: "gate", sortie: false } }) };
      if (url === "/api/council/proposals") return { status: 200, body: { id: "new" } };
      return undefined;
    };
    renderApp();
    expect(await screen.findByText(t("siege.besieged", { city: "Lipník" }))).toBeTruthy();
    expect(screen.getByText(t("city.state.siege"))).toBeTruthy();
    expect(screen.getByText(t("strip.defense"))).toBeTruthy();
    expect(screen.queryByText(t("strip.title"))).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: t("war.post.gate") }));
    await waitFor(() =>
      expect(calls.find((c) => c.url === "/api/house/defense")?.body).toEqual({ post: "gate", sortie: false }),
    );
    fireEvent.click(screen.getByRole("button", { name: t("siege.peace") }));
    await waitFor(() =>
      expect(calls.find((c) => c.url === "/api/council/proposals")?.body).toEqual({ type: "accept_peace", campaignId: CAMPAIGN_ID }),
    );
  });

  it("replays a siege round by round", async () => {
    const done = campaignView({ status: "done", outcome: "victory", hasLog: true });
    override = (url) => {
      if (url === "/api/war") return { status: 200, body: warView({ history: [done] }) };
      if (url === `/api/war/sieges/${CAMPAIGN_ID}`) return { status: 200, body: siegeView() };
      return undefined;
    };
    renderApp();
    fireEvent.click(await screen.findByRole("tab", { name: t("tab.war") }));
    fireEvent.click(await screen.findByRole("button", { name: t("war.replay") }));

    const replay = await screen.findByRole("region", { name: t("replay.title", { city: "Vranov" }) });
    expect(within(replay).getByText(t("replay.start"))).toBeTruthy();
    fireEvent.click(within(replay).getByRole("button", { name: t("replay.next") }));
    expect(within(replay).getByText(`${t("replay.round", { round: 1 })} · ${t("replay.phase.gate")}`)).toBeTruthy();
    expect(within(replay).getByText(t("replay.gate", { hp: 0, max: 100 }))).toBeTruthy();
    fireEvent.click(within(replay).getByRole("button", { name: t("replay.next") }));
    expect(within(replay).getByText(t("replay.burned", { count: 1 }))).toBeTruthy();
    expect(within(replay).getByText(t("replay.winner.attackers"))).toBeTruthy();
    fireEvent.click(within(replay).getByRole("button", { name: t("replay.close") }));
    expect(screen.queryByRole("region", { name: t("replay.title", { city: "Vranov" }) })).toBeNull();
  });
});

describe("world", () => {
  it("shows the regional map and proposes an alliance with a city chosen on it", async () => {
    override = (url) => (url === "/api/council/proposals" ? { status: 200, body: { id: "new" } } : undefined);
    renderApp();
    fireEvent.click(await screen.findByRole("button", { name: t("view.region") }));
    expect(screen.getByRole("img", { name: t("region.map") })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t("region.city", { city: "Lipník", count: 3 }) }));
    const card = screen.getByRole("region", { name: "Lipník" });
    expect(within(card).getByRole("button", { name: t("war.propose") })).toBeTruthy();
    fireEvent.click(within(card).getByRole("button", { name: t("alliance.propose") }));
    await waitFor(() =>
      expect(calls.find((c) => c.url === "/api/council/proposals")?.body).toEqual({ type: "alliance", cityId: TARGET_CITY }),
    );
    expect(await within(card).findByText(t("alliance.proposed"))).toBeTruthy();
  });

  it("shows the season ranking in the city tab", async () => {
    renderApp();
    fireEvent.click(await screen.findByRole("tab", { name: t("tab.city") }));
    expect(await screen.findByText(t("season.title", { world: "Svět 1" }))).toBeTruthy();
    expect(screen.getByText(t("season.cityLine", { rank: 1, city: "Vranov", vassals: 1, score: "1 500" }))).toBeTruthy();
    expect(screen.getByText(/1\. Rod Vydrů/)).toBeTruthy();
  });

  it("founds a new city on a free site from the join screen", async () => {
    me = meView(false);
    override = (url) => {
      if (url === "/api/world/season") {
        const previous = { name: "Svět 0", endedAt: 0, cities: [{ id: "x", name: "Hradec", vassals: 3, houseCount: 9, score: 1, rank: 1 }] };
        return { status: 200, body: seasonView({ previous }) };
      }
      if (url === "/api/world/found") {
        me = meView(true);
        return { status: 200, body: me };
      }
      return undefined;
    };
    renderApp();
    expect(await screen.findByText(t("season.previous", { world: "Svět 0", city: "Hradec" }))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t("join.mode.found") }));
    fireEvent.change(screen.getByLabelText(t("join.houseName")), { target: { value: "Rod Zakladatelů" } });
    fireEvent.change(screen.getByLabelText(t("join.cityName")), { target: { value: "Kutná Hora" } });
    fireEvent.click(await screen.findByRole("button", { name: t("region.site", { site: 4 }) }));
    fireEvent.click(screen.getByRole("button", { name: t("join.found") }));
    await waitFor(() =>
      expect(calls.find((c) => c.url === "/api/world/found")?.body).toEqual({
        houseName: "Rod Zakladatelů",
        cityName: "Kutná Hora",
        site: 3,
      }),
    );
    expect(await screen.findByText(/Vranov/)).toBeTruthy();
  });
});

describe("live updates", () => {
  it("refetches what the server says changed", async () => {
    renderApp();
    await screen.findByText(/Vranov/);
    await waitFor(() => expect(FakeSocket.instances).toHaveLength(1));
    const before = calls.filter((c) => c.url === "/api/market").length;

    act(() => FakeSocket.instances[0]?.receive({ type: "changed", topics: ["market"] }));
    await waitFor(() => expect(calls.filter((c) => c.url === "/api/market").length).toBe(before + 1));
    expect(FakeSocket.instances[0]?.url).toMatch(/\/ws$/);
  });

  it("sends the player to the join screen when the season ends", async () => {
    renderApp();
    await screen.findByText(/Vranov/);
    await waitFor(() => expect(FakeSocket.instances).toHaveLength(1));
    me = meView(false);
    act(() => FakeSocket.instances[0]?.receive({ type: "changed", topics: ["season"] }));
    expect(await screen.findByText(t("join.title"))).toBeTruthy();
  });
});
