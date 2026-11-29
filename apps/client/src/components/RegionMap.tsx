import type { RegionArmyView, RegionCityView, RegionView } from "@hradby/shared";
import { t } from "../i18n/index.ts";
import { regionColors } from "../theme.ts";
import { useServerNow } from "../useNow.ts";

/** Room around the sites in leagues, so names at the edge stay readable. */
const PADDING = 8;
const CITY_SIZE = 4.4;

interface RegionMapProps {
  region: RegionView;
  selectedCityId?: string | null;
  onSelectCity?: (cityId: string) => void;
  /** When set, free sites are shown as choices (founding a city). */
  selectedSite?: number | null;
  onSelectSite?: (site: number) => void;
  className?: string;
}

/** Where an army is drawn now: along the road between the two cities, by the server's times (display only). */
export function armyPosition(army: RegionArmyView, from: RegionCityView, to: RegionCityView, now: number): { x: number; y: number } {
  const march = (army.arrivesAt ?? army.departsAt) - army.departsAt;
  let progress: number;
  let a = from;
  let b = to;
  if (army.status === "marching") {
    progress = march > 0 ? (now - army.departsAt) / march : 1;
  } else if (army.status === "besieging") {
    progress = 0.85;
  } else {
    // Returning: same road back, ending at home.
    a = to;
    b = from;
    const end = army.returnsAt ?? now;
    progress = march > 0 ? 1 - (end - now) / march : 1;
  }
  const p = Math.min(1, Math.max(0, progress)) * (army.status === "marching" ? 0.85 : 1);
  return { x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p };
}

/** The regional map: sites, cities, overlords and alliances, armies on the move. Only displays server state. */
export function RegionMap({ region, selectedCityId = null, onSelectCity, selectedSite, onSelectSite, className = "" }: RegionMapProps) {
  const now = useServerNow();
  const xs = region.sites.map((s) => s.x);
  const ys = region.sites.map((s) => s.y);
  const minX = Math.min(...xs) - PADDING;
  const minY = Math.min(...ys) - PADDING;
  const width = Math.max(...xs) - minX + PADDING;
  const height = Math.max(...ys) - minY + PADDING;
  const byId = new Map(region.cities.map((c) => [c.id, c]));
  const occupied = new Set(region.cities.map((c) => c.site));
  const founding = onSelectSite !== undefined;
  const allyIds = new Set(region.alliances.filter((a) => a.status === "active").map((a) => a.cityId));

  return (
    <svg
      role="img"
      aria-label={t("region.map")}
      viewBox={`${minX} ${minY} ${width} ${height}`}
      className={`h-full w-full rounded-lg ${className}`}
      style={{ background: regionColors.ground }}
    >
      {/* Free sites: faint marks, or choices when founding. */}
      {region.sites
        .filter((s) => !occupied.has(s.site))
        .map((s) =>
          founding ? (
            <g
              key={s.site}
              role="button"
              tabIndex={0}
              aria-label={t("region.site", { site: s.site + 1 })}
              aria-pressed={selectedSite === s.site}
              className="cursor-pointer outline-none"
              onClick={() => onSelectSite?.(s.site)}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onSelectSite?.(s.site)}
            >
              <circle cx={s.x} cy={s.y} r={4.5} fill="transparent" />
              <circle
                cx={s.x}
                cy={s.y}
                r={2.6}
                fill={selectedSite === s.site ? "var(--color-own)" : "var(--color-card)"}
                stroke="var(--color-text-muted)"
                strokeWidth={0.4}
                strokeDasharray="1 0.8"
              />
            </g>
          ) : (
            <circle key={s.site} cx={s.x} cy={s.y} r={0.8} fill={regionColors.site} />
          ),
        )}

      {/* Overlords to their vassals, allies to each other. */}
      {region.cities
        .filter((c) => c.overlordCityId && byId.has(c.overlordCityId))
        .map((c) => {
          const lord = byId.get(c.overlordCityId ?? "");
          return lord ? (
            <line key={`v-${c.id}`} x1={lord.x} y1={lord.y} x2={c.x} y2={c.y} stroke="var(--color-danger)" strokeWidth={0.6} strokeDasharray="2 1.2" />
          ) : null;
        })}
      {region.myCityId &&
        [...allyIds].map((id) => {
          const mine = byId.get(region.myCityId ?? "");
          const ally = byId.get(id);
          return mine && ally ? (
            <line key={`a-${id}`} x1={mine.x} y1={mine.y} x2={ally.x} y2={ally.y} stroke="var(--color-shared)" strokeWidth={0.9} />
          ) : null;
        })}

      {/* Armies: a red pennant with the number of men. */}
      {region.armies.map((army) => {
        const from = byId.get(army.fromCityId);
        const to = byId.get(army.toCityId);
        if (!from || !to) return null;
        const p = armyPosition(army, from, to, now);
        return (
          <g key={army.campaignId} aria-label={t("region.army", { men: army.men })}>
            <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="var(--color-own)" strokeWidth={0.3} strokeDasharray="0.8 0.8" opacity={0.6} />
            <circle cx={p.x} cy={p.y} r={1.6} fill="var(--color-own)" stroke="var(--color-card)" strokeWidth={0.4} />
            <text x={p.x} y={p.y - 2.2} textAnchor="middle" fontSize={2.2} fill="var(--color-danger)" fontWeight={600}>
              {army.men}
            </text>
          </g>
        );
      })}

      {/* Cities. */}
      {region.cities.map((c) => {
        const mine = c.id === region.myCityId;
        const selected = c.id === selectedCityId;
        const isProtected = c.protectedUntil !== null && c.protectedUntil > now;
        const fill = mine ? "var(--color-own)" : allyIds.has(c.id) ? "var(--color-shared)" : regionColors.city;
        const half = CITY_SIZE / 2;
        return (
          <g
            key={c.id}
            role={onSelectCity ? "button" : undefined}
            tabIndex={onSelectCity ? 0 : undefined}
            aria-label={t("region.city", { city: c.name, count: c.houseCount })}
            aria-pressed={onSelectCity ? selected : undefined}
            className={onSelectCity ? "cursor-pointer outline-none" : undefined}
            onClick={() => onSelectCity?.(c.id)}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onSelectCity?.(c.id)}
          >
            <circle cx={c.x} cy={c.y} r={5} fill="transparent" />
            {isProtected && <circle cx={c.x} cy={c.y} r={4} fill="none" stroke="var(--color-shared)" strokeWidth={0.35} strokeDasharray="1 0.6" />}
            {selected && <circle cx={c.x} cy={c.y} r={4.6} fill="none" stroke="var(--color-text)" strokeWidth={0.5} />}
            {c.walls < 1 ? (
              /* No walls yet: a cluster of houses in the open. */
              <g aria-hidden="true">
                {[
                  [-1.3, 0.6],
                  [1.2, 0.8],
                  [0, -0.9],
                ].map(([dx = 0, dy = 0]) => (
                  <path
                    key={`${dx},${dy}`}
                    d={`M ${c.x + dx - 1} ${c.y + dy + 0.8} V ${c.y + dy - 0.2} L ${c.x + dx} ${c.y + dy - 1.1} L ${c.x + dx + 1} ${c.y + dy - 0.2} V ${c.y + dy + 0.8} Z`}
                    fill={fill}
                    stroke="var(--color-text)"
                    strokeWidth={0.25}
                    strokeLinejoin="round"
                  />
                ))}
              </g>
            ) : (
              <>
                {/* A walled square: a wooden palisade at level 1, stone with four towers from level 2. */}
                <rect
                  x={c.x - half}
                  y={c.y - half}
                  width={CITY_SIZE}
                  height={CITY_SIZE}
                  fill={fill}
                  stroke={c.walls < 2 ? regionColors.palisade : "var(--color-text)"}
                  strokeWidth={c.walls < 2 ? 0.55 : 0.3}
                  strokeDasharray={c.walls < 2 ? "0.5 0.25" : undefined}
                  rx={0.4}
                />
                {c.walls >= 2 &&
                  [-1, 1].flatMap((dx) =>
                    [-1, 1].map((dy) => (
                      <rect key={`${dx},${dy}`} x={c.x + dx * half - 0.7} y={c.y + dy * half - 0.7} width={1.4} height={1.4} fill={regionColors.tower} />
                    )),
                  )}
              </>
            )}
            <text x={c.x} y={c.y + half + 3} textAnchor="middle" fontSize={2.4} fill="var(--color-text)" fontWeight={mine ? 700 : 500}>
              {c.name}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
