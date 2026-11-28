import type { HouseBuildingView, LiveMessage, MeView } from "@hradby/shared";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Provider } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { t } from "../src/i18n/index.ts";
import {
  FREE_PLOT,
  HOUSE_ID,
  PROPOSAL_ID,
  cityView,
  councilView,
  houseView,
  marketView,
  meView,
  treasuryView,
} from "./fixtures.ts";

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
    expect(calls.find((c) => c.url === "/api/world/join")?.body).toEqual({ houseName: "Rod Vydrů" });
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
    expect(await screen.findByText(new RegExp(t("status.constructing")))).toBeTruthy();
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

describe("council", () => {
  it("shows an open vote and sends my vote", async () => {
    override = (url) =>
      url === `/api/council/proposals/${PROPOSAL_ID}/vote` ? { status: 200, body: { resolved: false } } : undefined;
    renderApp();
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
    fireEvent.click(await screen.findByRole("button", { name: t("council.new") }));
    fireEvent.change(screen.getByLabelText(t("council.taxPercent")), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: t("council.submit") }));
    await waitFor(() =>
      expect(calls.find((c) => c.url === "/api/council/proposals")?.body).toEqual({ type: "set_tax", rate: 0.1 }),
    );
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
});
