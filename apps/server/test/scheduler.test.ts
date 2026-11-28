import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { systemClock } from "../src/clock.ts";
import { createDb } from "../src/db/client.ts";
import { scheduledEvents } from "../src/db/schema.ts";
import { EventScheduler, processDueEvents, scheduleEvent } from "../src/events/queue.ts";
import { createWorld } from "../src/game/setup.ts";
import { testDatabaseUrl } from "./db-url.ts";

const db = createDb(testDatabaseUrl());
let scheduler: EventScheduler | null = null;

afterEach(() => scheduler?.stop());

describe("event queue", () => {
  it("wakes up when the next event is due, without a tick", async () => {
    const worldId = await createWorld(db, "Scheduler", Date.now());
    const handled: string[] = [];
    scheduler = new EventScheduler(db, systemClock, {
      ping: async (_tx, event) => {
        if (event.worldId === worldId) handled.push(String(event.payload.name));
      },
    });
    await scheduler.start();

    const dueAt = Date.now() + 100;
    await scheduleEvent(db, { worldId, type: "ping", dueAt, payload: { name: "a" } });
    scheduler.notify(dueAt);

    expect(handled).toEqual([]);
    await expect.poll(() => handled, { timeout: 3000 }).toEqual(["a"]);
  });

  it("marks an event without a handler as failed and carries on", async () => {
    const worldId = await createWorld(db, "Failing", 0);
    await scheduleEvent(db, { worldId, type: "unknown", dueAt: 1, payload: {} });
    await scheduleEvent(db, { worldId, type: "ok", dueAt: 2, payload: {} });

    let okCalls = 0;
    await processDueEvents(db, { now: () => 10 }, {
      ok: async (_tx, event) => {
        if (event.worldId === worldId) okCalls += 1;
      },
    });

    const rows = await db.select().from(scheduledEvents).where(eq(scheduledEvents.worldId, worldId));
    expect(rows.find((r) => r.type === "unknown")).toMatchObject({ status: "failed" });
    expect(rows.find((r) => r.type === "ok")).toMatchObject({ status: "done" });
    expect(okCalls).toBe(1);
  });
});
