import type { BuildingView } from "@hradby/shared";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Provider } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { t } from "../src/i18n/index.ts";
import { FREE_PLOT, HOUSE_ID, cityView, houseView } from "./fixtures.ts";

// PixiJS needs WebGL, which jsdom lacks; the map is covered by the end-to-end test.
vi.mock("../src/components/CityMap.tsx", () => ({ CityMap: () => <div data-testid="map" /> }));

type Handler = (url: string, init?: RequestInit) => { status: number; body: unknown };
let handler: Handler;

function json(status: number, body: unknown) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
}

beforeEach(() => {
  handler = (url) => {
    if (url === "/api/city") return { status: 200, body: cityView() };
    if (url === "/api/house") return { status: 200, body: houseView() };
    return { status: 404, body: { error: "not_found" } };
  };
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init?: RequestInit) => {
      const { status, body } = handler(url, init);
      return json(status, body);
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

describe("App", () => {
  it("shows the city, the house's resources, its district and the production strip", async () => {
    renderApp();
    expect(await screen.findByText("Vranov")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(t("app.title"));
    expect(screen.getByText(t("city.state.peace"))).toBeTruthy();
    expect(screen.getByText(t("district.0"))).toBeTruthy();
    expect(screen.getByText(t("building.home"))).toBeTruthy();
    expect(screen.getByText(t("strip.title"))).toBeTruthy();
    expect(screen.getByText(t("council.noVote"))).toBeTruthy();
  });

  it("offers only city buildings on a city plot and sends the build request", async () => {
    const constructing: BuildingView = {
      id: "mill",
      plotId: FREE_PLOT,
      ownerHouseId: HOUSE_ID,
      type: "mill",
      level: 0,
      status: "constructing",
      completesAt: 15 * 60_000,
    };
    const calls: { url: string; body: unknown }[] = [];
    const base = handler;
    handler = (url, init) => {
      if (init?.method === "POST") {
        calls.push({ url, body: JSON.parse(String(init.body)) });
        return { status: 200, body: houseView({ buildings: [...houseView().buildings, constructing] }) };
      }
      return base(url, init);
    };

    renderApp();
    fireEvent.click(await screen.findByRole("button", { name: new RegExp(t("plot.city")) }));

    const options = screen.getByText(t("panel.buildTitle")).parentElement as HTMLElement;
    expect(within(options).queryByText(t("building.field"))).toBeNull();
    fireEvent.click(within(options).getByRole("button", { name: `${t("panel.build")}: ${t("building.mill")}` }));

    await waitFor(() => expect(calls).toEqual([{ url: "/api/house/build", body: { plotId: FREE_PLOT, type: "mill" } }]));
    expect(await screen.findByText(new RegExp(t("status.constructing")))).toBeTruthy();
  });

  it("shows the server's error in Czech", async () => {
    const base = handler;
    handler = (url, init) =>
      init?.method === "POST" ? { status: 409, body: { error: "not_enough_resources" } } : base(url, init);

    renderApp();
    fireEvent.click(await screen.findByRole("button", { name: new RegExp(t("plot.city")) }));
    fireEvent.click(screen.getByRole("button", { name: `${t("panel.build")}: ${t("building.mill")}` }));
    expect((await screen.findByRole("alert")).textContent).toContain(t("error.not_enough_resources"));
  });
});
