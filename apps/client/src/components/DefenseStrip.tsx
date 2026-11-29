import type { CityView } from "@hradby/shared";
import { useAtomValue } from "jotai";
import { formatDuration } from "../format.ts";
import { t } from "../i18n/index.ts";
import { warAtom } from "../state.ts";
import { useServerNow } from "../useNow.ts";

function Chip({ label, value, danger = false }: { label: string; value: string | number; danger?: boolean }) {
  return (
    <div className={`flex min-h-control flex-col justify-center rounded-lg px-3 py-1 ${danger ? "bg-danger" : "bg-black/30"}`}>
      <span className="text-xs text-on-wood-muted">{label}</span>
      <span className="font-semibold text-[#fff6e0] tabular-nums">{value}</span>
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
    <footer className="wood flex flex-col gap-2 rounded-[14px] px-3 py-2 ring-2 ring-danger">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-[15px] font-extrabold text-gold-light">{t("strip.defense")}</h2>
        <span className="rounded-full bg-danger px-3 py-0.5 text-sm font-semibold text-white">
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
