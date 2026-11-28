import type { CityView } from "@hradby/shared";
import { useAtomValue } from "jotai";
import { formatDuration } from "../format.ts";
import { t } from "../i18n/index.ts";
import { warAtom } from "../state.ts";
import { useServerNow } from "../useNow.ts";

function Chip({ label, value, danger = false }: { label: string; value: string | number; danger?: boolean }) {
  return (
    <div className={`flex min-h-control flex-col justify-center rounded-md border bg-card px-3 py-1 ${danger ? "border-danger/60" : "border-border"}`}>
      <span className="text-xs text-text-muted">{label}</span>
      <span className={`font-medium tabular-nums ${danger ? "text-danger" : ""}`}>{value}</span>
    </div>
  );
}

/** The bottom strip during a siege: the besiegers against the city's defense. */
export function DefenseStrip({ city }: { city: CityView }) {
  const war = useAtomValue(warAtom);
  const now = useServerNow();
  const siege = war?.incoming.find((c) => c.status === "besieging");
  if (!siege) return null;
  const { defense } = siege;
  return (
    <footer className="flex flex-col gap-2 border-t border-danger/40 bg-bg px-4 py-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-danger">{t("strip.defense")}</h2>
        <span className="text-sm font-medium text-danger">
          {t("strip.assault", { time: formatDuration((siege.assaultAt ?? now) - now) })}
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        <Chip label={`${t("strip.attackers")} · ${t(`gate.${siege.gate}`)}`} value={siege.men} danger />
        <Chip label={t("war.post.wall")} value={defense.wall} />
        <Chip label={t("war.post.gate")} value={defense.gate} />
        <Chip label={t("war.post.fire")} value={defense.fire} />
        <Chip label={t("war.sortie")} value={defense.sortie} />
        <Chip label={t("fort.title")} value={t("strip.walls", { level: city.fortifications.walls })} />
        <Chip label={t(`gate.${siege.gate}`)} value={t("panel.level", { level: city.fortifications.gates[siege.gate] })} />
      </div>
    </footer>
  );
}
