import type { BuildingState, BuildingType, HouseState } from "@hradby/rules";
import { eq } from "drizzle-orm";
import type { DbOrTx } from "../db/client.ts";
import { buildings, houses } from "../db/schema.ts";

export type HouseRow = typeof houses.$inferSelect;
export type BuildingRow = typeof buildings.$inferSelect;

export function toBuildingState(row: BuildingRow): BuildingState {
  return {
    id: row.id,
    type: row.type as BuildingType,
    plotId: row.plotId,
    level: row.level,
    status: row.status,
    completesAt: row.completesAt ? row.completesAt.getTime() : null,
    order: row.workOrder,
  };
}

export interface LoadedHouse {
  row: HouseRow;
  state: HouseState;
}

/** Loads a house and its buildings; with `lock` the house row stays locked until the transaction ends. */
export async function loadHouse(db: DbOrTx, houseId: string, lock = false): Promise<LoadedHouse | null> {
  const query = db.select().from(houses).where(eq(houses.id, houseId));
  const [row] = lock ? await query.for("update") : await query;
  if (!row) return null;
  const buildingRows = await db.select().from(buildings).where(eq(buildings.houseId, houseId));
  return {
    row,
    state: {
      resources: row.resources,
      settledAt: row.settledAt.getTime(),
      retinue: row.retinue,
      buildings: buildingRows.map(toBuildingState),
    },
  };
}

/** Writes the house's resources and every building of the state back. */
export async function saveHouse(db: DbOrTx, row: HouseRow, state: HouseState): Promise<void> {
  await db
    .update(houses)
    .set({ resources: state.resources, settledAt: new Date(state.settledAt), retinue: state.retinue })
    .where(eq(houses.id, row.id));

  for (const b of state.buildings) {
    const values = {
      level: b.level,
      status: b.status,
      completesAt: b.completesAt === null ? null : new Date(b.completesAt),
      workOrder: b.order,
    };
    await db
      .insert(buildings)
      .values({
        id: b.id,
        worldId: row.worldId,
        cityId: row.cityId,
        houseId: row.id,
        plotId: b.plotId,
        type: b.type,
        ...values,
      })
      .onConflictDoUpdate({ target: buildings.id, set: values });
  }
}
