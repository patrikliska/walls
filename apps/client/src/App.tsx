import { useAtom, useAtomValue } from "jotai";
import { CityMap } from "./components/CityMap.tsx";
import { CouncilCard } from "./components/CouncilCard.tsx";
import { DistrictPanel } from "./components/DistrictPanel.tsx";
import { ProductionStrip } from "./components/ProductionStrip.tsx";
import { TopBar } from "./components/TopBar.tsx";
import { t } from "./i18n/index.ts";
import { cityAtom, houseAtom, selectedPlotIdAtom } from "./state.ts";
import { useGameData } from "./useGame.ts";

export function App() {
  const { state, reload } = useGameData();
  const city = useAtomValue(cityAtom);
  const house = useAtomValue(houseAtom);
  const [selectedPlotId, setSelectedPlotId] = useAtom(selectedPlotIdAtom);

  if (state === "failed" && (!city || !house)) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-3 p-4">
        <h1 className="text-lg font-semibold">{t("app.title")}</h1>
        <p role="alert">{t("app.loadFailed")}</p>
        <button type="button" className="min-h-control rounded-md bg-own px-4 text-card" onClick={reload}>
          {t("app.retry")}
        </button>
      </main>
    );
  }

  if (!city || !house) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-3 p-4">
        <h1 className="text-lg font-semibold">{t("app.title")}</h1>
        <p className="text-text-muted">{t("app.loading")}</p>
      </main>
    );
  }

  return (
    <div className="flex min-h-screen flex-col lg:h-screen">
      <TopBar city={city} house={house} />
      <div className="flex flex-1 flex-col gap-4 p-4 lg:min-h-0 lg:flex-row">
        <main className="aspect-square w-full lg:aspect-auto lg:min-h-0 lg:flex-1">
          <CityMap city={city} houseId={house.id} selectedPlotId={selectedPlotId} onSelectPlot={setSelectedPlotId} />
        </main>
        <aside className="flex w-full flex-col gap-4 lg:w-96 lg:overflow-y-auto">
          <DistrictPanel house={house} />
          <CouncilCard />
        </aside>
      </div>
      <ProductionStrip house={house} />
    </div>
  );
}
