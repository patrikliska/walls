import type { HouseView } from "@hradby/shared";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { formatDuration } from "../format.ts";
import { t } from "../i18n/index.ts";
import { warAtom } from "../state.ts";
import { useActions } from "../useGame.ts";
import { useServerNow } from "../useNow.ts";
import { Button, Card } from "./ui.tsx";
import { DefensePicker } from "./WarPanel.tsx";

/** Armies marching on the city or besieging it; shown on top of the right panel. */
export function SiegeCard({ house }: { house: HouseView }) {
  const war = useAtomValue(warAtom);
  const now = useServerNow();
  const { propose, pending } = useActions();
  const [proposed, setProposed] = useState<string | null>(null);
  if (!war || war.incoming.length === 0) return null;

  return (
    <Card className="border-danger/60 bg-danger/5">
      {war.incoming.map((c) => {
        const besieging = c.status === "besieging";
        const params = {
          city: c.attacker.name,
          men: c.men,
          gate: t(`gate.${c.gate}`),
          time: formatDuration(((besieging ? c.assaultAt : c.arrivesAt) ?? now) - now),
        };
        return (
          <div key={c.id} role="status" className="flex flex-col gap-2">
            <h2 className="text-lg font-semibold text-danger">{t(besieging ? "siege.besieged" : "siege.incoming", params)}</h2>
            <p className="text-sm">{t(besieging ? "siege.besiegedText" : "siege.incomingText", params)}</p>
            <p className="text-sm text-text-muted">{t("siege.defense", { ...c.defense })}</p>
            {besieging &&
              (proposed === c.id ? (
                <p className="text-sm">{t("council.proposed")}</p>
              ) : (
                <>
                  <Button
                    variant="shared"
                    disabled={pending}
                    onClick={async () => {
                      if (await propose({ type: "accept_peace", campaignId: c.id })) setProposed(c.id);
                    }}
                  >
                    {t("siege.peace")}
                  </Button>
                  <p className="text-xs text-text-muted">{t("siege.peaceHint")}</p>
                </>
              ))}
          </div>
        );
      })}
      <DefensePicker house={house} />
    </Card>
  );
}
