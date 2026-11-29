import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AuthScreen, JoinScreen } from "./components/AuthScreen.tsx";
import { CityMap } from "./components/CityMap.tsx";
import { CityPanel } from "./components/CityPanel.tsx";
import { CouncilCard } from "./components/CouncilCard.tsx";
import { DebtsPanel } from "./components/DebtsPanel.tsx";
import { DefenseStrip } from "./components/DefenseStrip.tsx";
import { DistrictPanel } from "./components/DistrictPanel.tsx";
import { Icon, type IconName } from "./components/icons.tsx";
import { InfluencePanel } from "./components/InfluencePanel.tsx";
import { MarketPanel } from "./components/MarketPanel.tsx";
import { PlotCard } from "./components/PlotCard.tsx";
import { ProductionStrip } from "./components/ProductionStrip.tsx";
import { RegionMap } from "./components/RegionMap.tsx";
import { RegionCityCard } from "./components/RegionPanel.tsx";
import { SiegeCard } from "./components/SiegeCard.tsx";
import { SiegeReplay, replayOverlay } from "./components/SiegeReplay.tsx";
import { Badge, TopBar, useUnvoted } from "./components/TopBar.tsx";
import { ActionError, Button } from "./components/ui.tsx";
import { WarPanel } from "./components/WarPanel.tsx";
import { t } from "./i18n/index.ts";
import type { SiegeOverlay } from "./map/drawCity.ts";
import {
  cityAtom,
  houseAtom,
  mainViewAtom,
  meAtom,
  panelTabAtom,
  plotAnchorAtom,
  regionAtom,
  replayAtom,
  selectedCityIdAtom,
  selectedPlotIdAtom,
  sheetOpenAtom,
  warAtom,
  type MainView,
  type PanelTab,
} from "./state.ts";
import { useGameData, useSession } from "./useGame.ts";
import type { CityView, HouseView } from "@hradby/shared";

function Centered({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 bg-bg p-4">{children}</main>
  );
}

export function App() {
  const session = useSession();
  const me = useAtomValue(meAtom);

  if (me === undefined) {
    return (
      <Centered>
        <h1 className="font-display text-2xl font-extrabold">{t("app.title")}</h1>
        <p className="text-text-muted">{t("app.loading")}</p>
      </Centered>
    );
  }
  if (me === null) return <AuthScreen session={session} />;
  if (me.house === null) return <JoinScreen session={session} />;
  // Keyed by the city too: an exiled house starts afresh in its camp.
  return <Game key={`${me.house.id}:${me.house.cityId}`} onLogout={() => void session.logout()} />;
}

/** The panel's tabs with their icons (M10), in the order of the rail. */
const TABS: { id: PanelTab; icon: IconName }[] = [
  { id: "district", icon: "district" },
  { id: "market", icon: "market" },
  { id: "council", icon: "council" },
  { id: "war", icon: "war" },
  { id: "influence", icon: "influence" },
  { id: "loans", icon: "loans" },
  { id: "city", icon: "city" },
];
/** On a phone the first four stay in the bar, the rest go under "More". */
const PHONE_BAR = 4;
const VIEWS: { id: MainView; icon: IconName }[] = [
  { id: "city", icon: "district" },
  { id: "region", icon: "region" },
];
/** Wide enough for the panel beside the map rather than a sheet over it. */
const WIDE = "(min-width: 1024px)";

/** Whether the screen is wide (a computer); true where the browser cannot tell, as in tests. */
function useWide(): boolean {
  const query = useMemo(() => (typeof window.matchMedia === "function" ? window.matchMedia(WIDE) : null), []);
  const [wide, setWide] = useState(query ? query.matches : true);
  useEffect(() => {
    if (!query) return;
    const update = () => setWide(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, [query]);
  return wide;
}

function TabContent({ tab, city, house }: { tab: PanelTab; city: CityView; house: HouseView }) {
  switch (tab) {
    case "district":
      return <DistrictPanel house={house} />;
    case "market":
      return <MarketPanel house={house} />;
    case "council":
      return <CouncilCard house={house} />;
    case "war":
      return <WarPanel house={house} />;
    case "influence":
      return <InfluencePanel />;
    case "loans":
      return <DebtsPanel house={house} />;
    case "city":
      return <CityPanel city={city} house={house} />;
  }
}

/** One tab of the panel: an icon over its name, the council's with the votes waiting. */
function TabButton({ id, icon, tab, onSelect, unvoted }: { id: PanelTab; icon: IconName; tab: PanelTab; onSelect: (tab: PanelTab) => void; unvoted: number }) {
  const on = tab === id;
  return (
    <button
      type="button"
      role="tab"
      aria-selected={on}
      className={`relative flex min-h-[54px] flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-[11px] font-semibold ${on ? "bg-card text-text shadow-[0_2px_0_var(--color-border)]" : "text-on-wood-muted hover:text-on-wood"}`}
      onClick={() => onSelect(id)}
    >
      <Icon name={icon} size={28} />
      {t(`tab.${id}`)}
      {id === "council" && <Badge count={unvoted} />}
    </button>
  );
}

/**
 * The card of the selected plot over the map (M10), hanging above the plot where the map says it is, kept clear
 * of the panel on the right; docked in the map's lower left corner while the map cannot say.
 */
function MapCallout({ house, clearRight }: { house: HouseView; clearRight: number }) {
  const anchor = useAtomValue(plotAnchorAtom);
  const selected = useAtomValue(selectedPlotIdAtom);
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const parent = box.current?.parentElement;
    if (!parent) return;
    setWidth(parent.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setWidth(parent.clientWidth));
    observer.observe(parent);
    return () => observer.disconnect();
  }, [selected]);
  if (!selected) return null;
  const cardWidth = 300;
  const docked = !anchor || width === 0;
  const left = docked ? 76 : Math.min(Math.max(anchor.x - cardWidth / 2, 76), width - clearRight - cardWidth - 12);
  // Above the plot when there is room, below it otherwise.
  const above = !docked && anchor.y > 360;
  const style = docked
    ? { left, bottom: 80 }
    : above
      ? { left, bottom: `calc(100% - ${anchor.y - 26}px)` }
      : { left, top: anchor.y + 40 };
  return (
    <div ref={box} className="parchment absolute z-10 max-h-[70%] overflow-y-auto rounded-[10px] p-3" style={{ ...style, width: cardWidth }}>
      <PlotCard house={house} />
    </div>
  );
}

function Game({ onLogout }: { onLogout: () => void }) {
  const { state, reload } = useGameData();
  const city = useAtomValue(cityAtom);
  const house = useAtomValue(houseAtom);
  const war = useAtomValue(warAtom);
  const replay = useAtomValue(replayAtom);
  const region = useAtomValue(regionAtom);
  const [view, setView] = useAtom(mainViewAtom);
  const [selectedCityId, setSelectedCityId] = useAtom(selectedCityIdAtom);
  // A replay always plays on the city plan.
  const showRegion = view === "region" && !replay && region !== null;
  const [selectedPlotId, setSelectedPlotId] = useAtom(selectedPlotIdAtom);
  const [tab, setTab] = useAtom(panelTabAtom);
  const [sheetOpen, setSheetOpen] = useAtom(sheetOpenAtom);
  const setAnchor = useSetAtom(plotAnchorAtom);
  const [more, setMore] = useState(false);
  const wide = useWide();
  // How much of the map the phone's sheet covers, so the map centres the house above it.
  const sheet = useRef<HTMLElement>(null);
  const [sheetHeight, setSheetHeight] = useState(0);
  useEffect(() => {
    const element = sheet.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setSheetHeight(element.offsetHeight + 8));
    observer.observe(element);
    return () => observer.disconnect();
  }, [wide]);
  const unvoted = useUnvoted();
  const selectPlot = useCallback(
    (plotId: string) => {
      setSelectedPlotId(plotId);
      setSheetOpen(true);
    },
    [setSelectedPlotId, setSheetOpen],
  );
  const selectTab = (next: PanelTab) => {
    setTab(next);
    setSheetOpen(true);
    setMore(false);
  };

  // A replay shows the besieged city with what the log says; a live siege shows the army before the gate.
  const besieging = war?.incoming.find((c) => c.status === "besieging");
  const overlay = useMemo<SiegeOverlay | null>(() => {
    if (replay) return replayOverlay(replay);
    if (!besieging) return null;
    return { gate: besieging.gate, attackers: besieging.men, burned: new Set(), saved: new Set(), breached: false };
  }, [replay, besieging]);
  // The replay moves the view to the attacked gate once, when it starts.
  const replayed = replay?.siege;
  const focus = useMemo(() => {
    const gate = replayed?.city.layout.gates.find((g) => g.side === replayed.campaign.gate);
    return gate ? { x: gate.rect.x + gate.rect.w / 2, y: gate.rect.y + gate.rect.h / 2 } : null;
  }, [replayed]);
  useEffect(() => {
    if (showRegion) setAnchor(null);
  }, [showRegion, setAnchor]);

  if (!city || !house) {
    return (
      <Centered>
        <h1 className="font-display text-2xl font-extrabold">{t("app.title")}</h1>
        {state === "failed" ? (
          <>
            <p role="alert">{t("app.loadFailed")}</p>
            <Button onClick={reload}>{t("app.retry")}</Button>
          </>
        ) : (
          <p className="text-text-muted">{t("app.loading")}</p>
        )}
      </Centered>
    );
  }

  const strip = city.state === "siege" && besieging ? <DefenseStrip city={city} /> : <ProductionStrip house={house} variant={wide ? "map" : "sheet"} />;
  const panel = (
    <>
      <SiegeCard house={house} />
      <ActionError />
      <TabContent tab={tab} city={city} house={house} />
    </>
  );
  const tabs = (
    <div role="tablist" aria-orientation={wide ? "vertical" : "horizontal"} className="contents">
      {(wide ? TABS : TABS.slice(0, PHONE_BAR)).map((item) => (
        <TabButton key={item.id} {...item} tab={tab} onSelect={selectTab} unvoted={unvoted} />
      ))}
    </div>
  );

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-forest">
      <TopBar city={city} house={house} onLogout={onLogout} />
      <div className="relative min-h-0 flex-1">
        <main className="absolute inset-0">
          {showRegion ? (
            <>
              <RegionMap region={region} selectedCityId={selectedCityId} onSelectCity={setSelectedCityId} />
              <RegionCityCard />
            </>
          ) : (
            <>
              <CityMap
                city={replay ? replay.siege.city : city}
                siege={overlay}
                focus={focus}
                houseId={house.id}
                selectedPlotId={selectedPlotId}
                onSelectPlot={selectPlot}
                insetBottom={wide ? 0 : sheetHeight}
              />
              <SiegeReplay />
              {wide && !replay && <MapCallout house={house} clearRight={500} />}
            </>
          )}
        </main>

        {!replay && (
          <div role="group" className="wood absolute top-3 left-3 flex gap-1 rounded-xl p-1">
            {VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                aria-pressed={view === v.id}
                className={`flex min-h-control items-center gap-1.5 rounded-lg px-3 text-sm font-semibold ${view === v.id ? "bg-card text-text shadow-[0_2px_0_var(--color-border)]" : "text-on-wood-muted hover:text-on-wood"}`}
                onClick={() => setView(v.id)}
              >
                <Icon name={v.icon} size={20} />
                {t(`view.${v.id}`)}
              </button>
            ))}
          </div>
        )}

        {wide ? (
          <>
            <aside className="absolute top-3 right-3 bottom-3 flex w-[470px]">
              <nav className="wood flex w-[76px] shrink-0 flex-col gap-1 rounded-l-xl p-1.5">{tabs}</nav>
              <div className="parchment flex min-w-0 flex-1 flex-col gap-3 overflow-y-auto rounded-r-[10px] p-4">{panel}</div>
            </aside>
            {!showRegion && <div className="absolute bottom-3 left-3 max-w-[calc(100%-510px)]">{strip}</div>}
          </>
        ) : (
          <section
            ref={sheet}
            className="parchment absolute inset-x-2 bottom-2 flex max-h-[60%] flex-col rounded-t-2xl rounded-b-[10px]"
            aria-label={t(`tab.${tab}`)}
          >
            <button
              type="button"
              className="flex h-11 w-full shrink-0 items-center justify-center"
              aria-label={t("sheet.toggle")}
              aria-expanded={sheetOpen}
              onClick={() => setSheetOpen((open) => !open)}
            >
              <span className="h-[5px] w-11 rounded-full bg-border" />
            </button>
            {sheetOpen && (
              <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pb-3">
                {selectedPlotId && tab === "district" ? (
                  <PlotCard house={house} />
                ) : (
                  <>
                    {tab === "district" && !showRegion && strip}
                    {panel}
                  </>
                )}
              </div>
            )}
          </section>
        )}
      </div>

      {!wide && (
        <nav className="wood relative grid shrink-0 grid-cols-5 gap-1 border-t-[3px] border-[#241910] px-1.5 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          {tabs}
          <button
            type="button"
            aria-expanded={more}
            className={`flex min-h-[54px] flex-col items-center justify-center gap-0.5 rounded-lg text-[11px] font-semibold ${TABS.slice(PHONE_BAR).some((x) => x.id === tab) ? "bg-card text-text" : "text-on-wood-muted"}`}
            onClick={() => setMore((open) => !open)}
          >
            <Icon name="more" size={28} />
            {t("tab.more")}
          </button>
          {more && (
            <div role="tablist" className="parchment absolute right-2 bottom-[calc(100%+8px)] z-30 grid w-44 gap-1 rounded-xl p-1.5 text-text">
              {TABS.slice(PHONE_BAR).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.id}
                  className={`flex min-h-control items-center gap-2 rounded-lg px-2 font-semibold ${tab === item.id ? "bg-paper" : ""}`}
                  onClick={() => selectTab(item.id)}
                >
                  <Icon name={item.icon} size={24} />
                  {t(`tab.${item.id}`)}
                </button>
              ))}
            </div>
          )}
        </nav>
      )}
    </div>
  );
}
