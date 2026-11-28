import type { DefenderCounts } from "@hradby/rules";
import { useAtom } from "jotai";
import { useEffect } from "react";
import { t } from "../i18n/index.ts";
import type { SiegeOverlay } from "../map/drawCity.ts";
import { replayAtom, type Replay } from "../state.ts";
import { Button } from "./ui.tsx";

/** Time each round stays on screen while the replay plays. */
export const REPLAY_STEP_MS = 1200;

const defendersOf = (d: DefenderCounts) => d.wall + d.gate + d.fire;

/** What the map shows at the replay's current step: only what the log says (architecture rule 6). */
export function replayOverlay(replay: Replay): SiegeOverlay {
  const rounds = replay.siege.log.rounds.slice(0, replay.step);
  const last = rounds.at(-1);
  return {
    gate: replay.siege.campaign.gate,
    attackers: last ? last.attackers : replay.siege.log.start.attackers,
    burned: new Set(rounds.flatMap((r) => r.burned)),
    saved: new Set(rounds.flatMap((r) => r.saved)),
    breached: last ? last.gateHp === 0 : false,
  };
}

/** Replays a siege log round by round over the map of the besieged city. */
export function SiegeReplay() {
  const [replay, setReplay] = useAtom(replayAtom);
  const total = replay?.siege.log.rounds.length ?? 0;

  useEffect(() => {
    if (!replay?.playing) return;
    const timer = setTimeout(
      () => setReplay((r) => r && { ...r, step: Math.min(total, r.step + 1), playing: r.step + 1 < total }),
      REPLAY_STEP_MS,
    );
    return () => clearTimeout(timer);
  }, [replay, setReplay, total]);

  if (!replay) return null;
  const { log, campaign } = replay.siege;
  const round = replay.step > 0 ? log.rounds[replay.step - 1] : undefined;
  const attackers = round?.attackers ?? log.start.attackers;
  const defenders = defendersOf(round?.defenders ?? log.start.defenders);
  const gateHp = round?.gateHp ?? log.gateMaxHp;
  const finished = replay.step >= total;

  return (
    <section
      aria-label={t("replay.title", { city: campaign.target.name })}
      className="absolute top-2 left-2 flex w-[min(24rem,calc(100%-4.5rem))] flex-col gap-2 rounded-lg border border-danger/50 bg-card/95 p-3 shadow-md"
    >
      <h2 className="font-semibold text-danger">{t("replay.title", { city: campaign.target.name })}</h2>
      <p className="text-sm font-medium" aria-live="polite">
        {round ? `${t("replay.round", { round: round.round })} · ${t(`replay.phase.${round.phase}`)}` : t("replay.start")}
      </p>
      <div className="grid grid-cols-2 gap-2 text-sm tabular-nums">
        <p>
          {t("replay.attackers", { men: attackers })}
          {round && round.attackersLost > 0 && <span className="text-danger"> {t("replay.lost", { men: round.attackersLost })}</span>}
        </p>
        <p>
          {t("replay.defenders", { men: defenders })}
          {round && round.defendersLost > 0 && <span className="text-danger"> {t("replay.lost", { men: round.defendersLost })}</span>}
        </p>
      </div>
      <div>
        <p className="text-xs text-text-muted">{t("replay.gate", { hp: gateHp, max: log.gateMaxHp })}</p>
        <div className="h-2 rounded bg-border" aria-hidden>
          <div className="h-2 rounded bg-shared" style={{ width: `${(100 * gateHp) / Math.max(1, log.gateMaxHp)}%` }} />
        </div>
      </div>
      {round && (round.burned.length > 0 || round.saved.length > 0) && (
        <p className="text-sm">
          {round.burned.length > 0 && t("replay.burned", { count: round.burned.length })}
          {round.burned.length > 0 && round.saved.length > 0 && " · "}
          {round.saved.length > 0 && t("replay.saved", { count: round.saved.length })}
        </p>
      )}
      {finished && <p className="font-semibold">{t(`replay.winner.${log.winner}`)}</p>}
      <div className="grid grid-cols-3 gap-1">
        {finished ? (
          <Button variant="secondary" className="px-2 text-sm" onClick={() => setReplay({ ...replay, step: 0, playing: true })}>
            {t("replay.restart")}
          </Button>
        ) : (
          <Button
            variant="secondary"
            className="px-2 text-sm"
            onClick={() => setReplay({ ...replay, playing: !replay.playing })}
          >
            {t(replay.playing ? "replay.pause" : "replay.play")}
          </Button>
        )}
        <Button
          variant="secondary"
          className="px-2 text-sm"
          disabled={finished}
          onClick={() => setReplay({ ...replay, step: replay.step + 1, playing: false })}
        >
          {t("replay.next")}
        </Button>
        <Button variant="secondary" className="px-2 text-sm" onClick={() => setReplay(null)}>
          {t("replay.close")}
        </Button>
      </div>
    </section>
  );
}
