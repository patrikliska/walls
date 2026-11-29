import { useAtom, useAtomValue } from "jotai";
import { useCallback, useMemo, type ReactNode } from "react";
import { AuthScreen, JoinScreen } from "./components/AuthScreen.tsx";
import { CityMap } from "./components/CityMap.tsx";
import { CityPanel } from "./components/CityPanel.tsx";
import { CouncilCard } from "./components/CouncilCard.tsx";
import { DebtsPanel } from "./components/DebtsPanel.tsx";
import { DefenseStrip } from "./components/DefenseStrip.tsx";
import { DistrictPanel } from "./components/DistrictPanel.tsx";
import { InfluencePanel } from "./components/InfluencePanel.tsx";
import { MarketPanel } from "./components/MarketPanel.tsx";
import { RegionMap } from "./components/RegionMap.tsx";
import { RegionCityCard } from "./components/RegionPanel.tsx";
import { ProductionStrip } from "./components/ProductionStrip.tsx";
import { SiegeCard } from "./components/SiegeCard.tsx";
import { SiegeReplay, replayOverlay } from "./components/SiegeReplay.tsx";
import { TopBar } from "./components/TopBar.tsx";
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
  regionAtom,
  replayAtom,
  selectedCityIdAtom,
  selectedPlotIdAtom,
  warAtom,
  type MainView,
  type PanelTab,
} from "./state.ts";
import { useGameData, useSession } from "./useGame.ts";

function Centered({ children }: { children: ReactNode }) {
  return <main className="flex min-h-screen flex-col items-center justify-center gap-3 p-4">{children}</main>;
}

export function App() {
  const session = useSession();
  const me = useAtomValue(meAtom);

  if (me === undefined) {
    return (
      <Centered>
        <h1 className="text-lg font-semibold">{t("app.title")}</h1>
        <p className="text-text-muted">{t("app.loading")}</p>
      </Centered>
    );
  }
  if (me === null) return <AuthScreen session={session} />;
  if (me.house === null) return <JoinScreen session={session} />;
  // Keyed by the city too: an exiled house starts afresh in its camp.
  return <Game key={`${me.house.id}:${me.house.cityId}`} onLogout={() => void session.logout()} />;
}

const TABS: PanelTab[] = ["district", "market", "loans", "influence", "city", "war"];
const VIEWS: MainView[] = ["city", "region"];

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
  const selectPlot = useCallback(
    (plotId: string) => {
      setSelectedPlotId(plotId);
      setTab("district");
    },
    [setSelectedPlotId, setTab],
  );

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

  if (!city || !house) {
    return (
      <Centered>
        <h1 className="text-lg font-semibold">{t("app.title")}</h1>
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

  return (
    <div className="flex min-h-screen flex-col lg:h-screen">
      <TopBar city={city} house={house} onLogout={onLogout} />
      <div className="flex flex-1 flex-col gap-4 p-4 lg:min-h-0 lg:flex-row">
        <main className="relative aspect-[4/3] w-full lg:aspect-auto lg:min-h-0 lg:flex-1">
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
              />
              <SiegeReplay />
            </>
          )}
          {!replay && (
            <div role="group" className="absolute top-2 right-2 flex gap-1 rounded-lg border border-border bg-card p-1 shadow-sm">
              {VIEWS.map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={view === v}
                  className={`min-h-control rounded-md px-3 text-sm font-medium ${view === v ? "bg-text text-card" : "text-text-muted hover:text-text"}`}
                  onClick={() => setView(v)}
                >
                  {t(`view.${v}`)}
                </button>
              ))}
            </div>
          )}
        </main>
        <aside className="flex w-full flex-col gap-4 lg:w-96 lg:overflow-y-auto">
          <SiegeCard house={house} />
          <ActionError />
          <div role="tablist" className="grid grid-cols-6 gap-1 rounded-lg border border-border bg-card p-1">
            {TABS.map((id) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                className={`min-h-control rounded-md px-0.5 text-sm font-medium sm:text-base ${tab === id ? "bg-text text-card" : "text-text-muted hover:text-text"}`}
                onClick={() => setTab(id)}
              >
                {t(`tab.${id}`)}
              </button>
            ))}
          </div>
          {tab === "district" && <DistrictPanel house={house} />}
          {tab === "market" && <MarketPanel house={house} />}
          {tab === "loans" && <DebtsPanel house={house} />}
          {tab === "influence" && <InfluencePanel />}
          {tab === "city" && <CityPanel city={city} house={house} />}
          {tab === "war" && <WarPanel house={house} />}
          <CouncilCard house={house} />
        </aside>
      </div>
      {city.state === "siege" && besieging ? <DefenseStrip city={city} /> : <ProductionStrip house={house} />}
    </div>
  );
}
