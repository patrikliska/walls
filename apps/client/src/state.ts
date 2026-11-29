import type {
  CityView,
  CouncilView,
  HouseView,
  InfluenceView,
  LoansView,
  MarketView,
  MeView,
  RegionView,
  SeasonView,
  SiegeView,
  TreasuryView,
  WarView,
} from "@hradby/shared";
import { atom } from "jotai";
import type { MessageKey } from "./i18n/index.ts";

/** The signed-in user; undefined while unknown, null when signed out. */
export const meAtom = atom<MeView | null | undefined>(undefined);

export const cityAtom = atom<CityView | null>(null);
export const houseAtom = atom<HouseView | null>(null);
export const treasuryAtom = atom<TreasuryView | null>(null);
export const marketAtom = atom<MarketView | null>(null);
export const councilAtom = atom<CouncilView | null>(null);
export const influenceAtom = atom<InfluenceView | null>(null);
export const loansAtom = atom<LoansView | null>(null);
export const warAtom = atom<WarView | null>(null);
export const regionAtom = atom<RegionView | null>(null);
export const seasonAtom = atom<SeasonView | null>(null);

/** What the main area shows: the city plan or the regional map. */
export type MainView = "city" | "region";
export const mainViewAtom = atom<MainView>("city");
/** The city selected on the regional map. */
export const selectedCityIdAtom = atom<string | null>(null);

/** A siege being replayed: the log from the server and how far the replay got (0 = before the first round). */
export interface Replay {
  siege: SiegeView;
  step: number;
  playing: boolean;
}
export const replayAtom = atom<Replay | null>(null);

/** Server time minus local time, measured when the last house view arrived. Used only for display. */
export const serverOffsetAtom = atom(0);
/** Stores a fresh house view together with the clock offset. */
export const receiveHouseAtom = atom(null, (_get, set, house: HouseView) => {
  set(houseAtom, house);
  set(serverOffsetAtom, house.asOf - Date.now());
});

export const selectedPlotIdAtom = atom<string | null>(null);
/** Last action error to show, as a translation key. */
export const actionErrorAtom = atom<MessageKey | null>(null);

export type PanelTab = "district" | "market" | "loans" | "influence" | "city" | "war";
export const panelTabAtom = atom<PanelTab>("district");

/** Clears everything that belongs to a signed-in player. */
export const resetGameAtom = atom(null, (_get, set) => {
  set(cityAtom, null);
  set(houseAtom, null);
  set(treasuryAtom, null);
  set(marketAtom, null);
  set(councilAtom, null);
  set(influenceAtom, null);
  set(loansAtom, null);
  set(warAtom, null);
  set(regionAtom, null);
  set(seasonAtom, null);
  set(mainViewAtom, "city");
  set(selectedCityIdAtom, null);
  set(replayAtom, null);
  set(selectedPlotIdAtom, null);
  set(actionErrorAtom, null);
  set(panelTabAtom, "district");
});

/** The house's plots with whatever stands on them, sorted with city plots first. */
export const myPlotsAtom = atom((get) => {
  const city = get(cityAtom);
  const house = get(houseAtom);
  if (!city || !house) return [];
  return city.plots
    .filter((p) => p.ownerHouseId === house.id)
    .map((plot) => ({ plot, building: house.buildings.find((b) => b.plotId === plot.id) ?? null }))
    .toSorted((a, b) =>
      a.plot.kind === b.plot.kind ? a.plot.y - b.plot.y || a.plot.x - b.plot.x : a.plot.kind === "city" ? -1 : 1,
    );
});
