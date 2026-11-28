import type { CityView, HouseView } from "@hradby/shared";
import { atom } from "jotai";
import type { MessageKey } from "./i18n/index.ts";

export const cityAtom = atom<CityView | null>(null);
export const houseAtom = atom<HouseView | null>(null);
/** Server time minus local time, measured when the last house view arrived. Used only for countdowns. */
export const serverOffsetAtom = atom(0);
/** Stores a fresh house view together with the clock offset. */
export const receiveHouseAtom = atom(null, (_get, set, house: HouseView) => {
  set(houseAtom, house);
  set(serverOffsetAtom, house.asOf - Date.now());
});
export const selectedPlotIdAtom = atom<string | null>(null);
/** Last action error to show, as a translation key. */
export const actionErrorAtom = atom<MessageKey | null>(null);

/** The house's plots with whatever stands on them, sorted with city plots first. */
export const myPlotsAtom = atom((get) => {
  const city = get(cityAtom);
  const house = get(houseAtom);
  if (!city || !house) return [];
  return city.plots
    .filter((p) => p.ownerHouseId === house.id)
    .map((plot) => ({ plot, building: house.buildings.find((b) => b.plotId === plot.id) ?? null }))
    .toSorted((a, b) => (a.plot.kind === b.plot.kind ? a.plot.y - b.plot.y || a.plot.x - b.plot.x : a.plot.kind === "city" ? -1 : 1));
});
