import { useAtom, useAtomValue } from "jotai";
import { useCallback, type ReactNode } from "react";
import { AuthScreen, JoinScreen } from "./components/AuthScreen.tsx";
import { CityMap } from "./components/CityMap.tsx";
import { CityPanel } from "./components/CityPanel.tsx";
import { CouncilCard } from "./components/CouncilCard.tsx";
import { DistrictPanel } from "./components/DistrictPanel.tsx";
import { MarketPanel } from "./components/MarketPanel.tsx";
import { ProductionStrip } from "./components/ProductionStrip.tsx";
import { TopBar } from "./components/TopBar.tsx";
import { Button } from "./components/ui.tsx";
import { t } from "./i18n/index.ts";
import { cityAtom, houseAtom, meAtom, panelTabAtom, selectedPlotIdAtom, type PanelTab } from "./state.ts";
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
  return <Game key={me.house.id} onLogout={() => void session.logout()} />;
}

const TABS: PanelTab[] = ["district", "market", "city"];

function Game({ onLogout }: { onLogout: () => void }) {
  const { state, reload } = useGameData();
  const city = useAtomValue(cityAtom);
  const house = useAtomValue(houseAtom);
  const [selectedPlotId, setSelectedPlotId] = useAtom(selectedPlotIdAtom);
  const [tab, setTab] = useAtom(panelTabAtom);
  const selectPlot = useCallback(
    (plotId: string) => {
      setSelectedPlotId(plotId);
      setTab("district");
    },
    [setSelectedPlotId, setTab],
  );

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
        <main className="aspect-[4/3] w-full lg:aspect-auto lg:min-h-0 lg:flex-1">
          <CityMap
            city={city}
            houseId={house.id}
            selectedPlotId={selectedPlotId}
            onSelectPlot={selectPlot}
          />
        </main>
        <aside className="flex w-full flex-col gap-4 lg:w-96 lg:overflow-y-auto">
          <div role="tablist" className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-card p-1">
            {TABS.map((id) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                className={`min-h-control rounded-md font-medium ${tab === id ? "bg-text text-card" : "text-text-muted hover:text-text"}`}
                onClick={() => setTab(id)}
              >
                {t(`tab.${id}`)}
              </button>
            ))}
          </div>
          {tab === "district" && <DistrictPanel house={house} />}
          {tab === "market" && <MarketPanel house={house} />}
          {tab === "city" && <CityPanel city={city} house={house} />}
          <CouncilCard house={house} />
        </aside>
      </div>
      <ProductionStrip house={house} />
    </div>
  );
}
