import { and, asc, eq, lte } from "drizzle-orm";
import type { Clock } from "../clock.ts";
import type { Db, DbOrTx, Tx } from "../db/client.ts";
import type { Change } from "../live/hub.ts";
import { scheduledEvents } from "../db/schema.ts";

export type EventRow = typeof scheduledEvents.$inferSelect;

export interface NewEvent {
  worldId: string;
  type: string;
  dueAt: number;
  payload: Record<string, unknown>;
}

/** Handles one event inside its transaction; the returned changes are published after commit. */
export type EventHandler = (tx: Tx, event: EventRow) => Promise<Change | Change[] | void>;
export type EventHandlers = Record<string, EventHandler>;

export async function scheduleEvent(db: DbOrTx, event: NewEvent): Promise<void> {
  await db.insert(scheduledEvents).values({ ...event, dueAt: new Date(event.dueAt) });
}

/**
 * Processes every pending event due by `now`, oldest first, each in its own transaction.
 * A failing handler marks its event as failed and does not stop the others.
 */
export async function processDueEvents(
  db: Db,
  clock: Clock,
  handlers: EventHandlers,
  onCommitted: (change: Change) => void = () => {},
): Promise<number> {
  let processed = 0;
  for (;;) {
    const now = new Date(clock.now());
    let changes: Change[] = [];
    const handled = await db.transaction(async (tx) => {
      const [event] = await tx
        .select()
        .from(scheduledEvents)
        .where(and(eq(scheduledEvents.status, "pending"), lte(scheduledEvents.dueAt, now)))
        .orderBy(asc(scheduledEvents.dueAt))
        .limit(1)
        .for("update", { skipLocked: true });
      if (!event) return false;

      const handler = handlers[event.type];
      try {
        if (!handler) throw new Error(`No handler for event type "${event.type}"`);
        changes = [(await tx.transaction(async (inner) => handler(inner, event))) ?? []].flat();
        await tx
          .update(scheduledEvents)
          .set({ status: "done", processedAt: now })
          .where(eq(scheduledEvents.id, event.id));
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await tx
          .update(scheduledEvents)
          .set({ status: "failed", processedAt: now, lastError: message })
          .where(eq(scheduledEvents.id, event.id));
      }
      return true;
    });

    if (!handled) return processed;
    for (const change of changes) onCommitted(change);
    processed += 1;
  }
}

export async function nextDueAt(db: DbOrTx): Promise<number | null> {
  const [next] = await db
    .select({ dueAt: scheduledEvents.dueAt })
    .from(scheduledEvents)
    .where(eq(scheduledEvents.status, "pending"))
    .orderBy(asc(scheduledEvents.dueAt))
    .limit(1);
  return next ? next.dueAt.getTime() : null;
}

const MAX_TIMEOUT_MS = 2 ** 31 - 1;

/**
 * Wakes up exactly when the next event is due; there is no periodic tick (architecture rule 2).
 * Call `notify` after scheduling an event so an earlier one re-arms the timer.
 */
export class EventScheduler {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private armedFor: number | null = null;
  private chain: Promise<void> = Promise.resolve();
  private stopped = false;

  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly handlers: EventHandlers,
    private readonly onError: (error: unknown) => void = () => {},
    private readonly onCommitted: (change: Change) => void = () => {},
  ) {}

  async start(): Promise<void> {
    this.stopped = false;
    await this.run();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.armedFor = null;
  }

  /**
   * Processes due events now (also used by requests to catch up before reading).
   * Runs are chained, so a caller always gets a run that started after its call.
   */
  run(): Promise<void> {
    this.chain = this.chain.then(async () => {
      try {
        await processDueEvents(this.db, this.clock, this.handlers, this.onCommitted);
        const next = await nextDueAt(this.db);
        if (next !== null) this.arm(next);
      } catch (error) {
        this.onError(error);
      }
    });
    return this.chain;
  }

  notify(dueAt: number): void {
    if (this.armedFor === null || dueAt < this.armedFor) this.arm(dueAt);
  }

  private arm(at: number): void {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    this.armedFor = at;
    const delay = Math.min(MAX_TIMEOUT_MS, Math.max(0, at - this.clock.now()));
    this.timer = setTimeout(() => {
      this.timer = null;
      this.armedFor = null;
      void this.run();
    }, delay);
  }
}
