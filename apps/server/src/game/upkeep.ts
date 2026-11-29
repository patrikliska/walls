import { BALANCE, afterUpkeep, withResources } from "@hradby/rules";
import { eq } from "drizzle-orm";
import { cities, worlds } from "../db/schema.ts";
import { scheduleEvent, type EventHandlers } from "../events/queue.ts";
import type { Change } from "../live/hub.ts";
import { settleLord } from "./lord.ts";
import { loadInfluence } from "./npc.ts";
import { flushTreasury, lockCities } from "./repository.ts";
import { TREASURY_UPKEEP } from "./setup.ts";
import { sharedLevels } from "./war.ts";

interface UpkeepPayload {
  worldId: string;
}

/**
 * Once a day, every city of a world spends `BALANCE.treasury.upkeepShare` of its treasury, above what its
 * granaries keep safe, on its upkeep; then the next day's upkeep is scheduled, until the season ends.
 */
export function upkeepEventHandlers(onScheduled: (dueAt: number) => void = () => {}): EventHandlers {
  return {
    [TREASURY_UPKEEP]: async (tx, event) => {
      const { worldId } = event.payload as unknown as UpkeepPayload;
      const now = event.dueAt.getTime();
      const [world] = await tx.select().from(worlds).where(eq(worlds.id, worldId));
      if (!world || world.status !== "running") return;

      const rows = await tx.select({ id: cities.id }).from(cities).where(eq(cities.worldId, worldId));
      const locked = await lockCities(
        tx,
        rows.map((r) => r.id),
      );
      const changes: Change[] = [];
      for (const cityId of locked.keys()) {
        const city = await flushTreasury(tx, cityId, now);
        const granary = await sharedLevels(tx, cityId, "granary");
        // A lord's city pays the upkeep of keeping order several times over.
        const { influence } = await loadInfluence(tx, cityId, now);
        const times = (await settleLord(tx, city, influence)) ? BALANCE.lord.upkeepFactor : 1;
        let treasury = withResources(city.treasury);
        for (let k = 0; k < times; k++) treasury = afterUpkeep(treasury, granary);
        await tx.update(cities).set({ treasury }).where(eq(cities.id, cityId));
        changes.push({ cityId, city: ["treasury"] });
      }

      const next = now + BALANCE.treasury.upkeepIntervalMs;
      if (next < world.endsAt.getTime()) {
        await scheduleEvent(tx, { worldId, type: TREASURY_UPKEEP, dueAt: next, payload: { worldId } });
        onScheduled(next);
      }
      return changes;
    },
  };
}
