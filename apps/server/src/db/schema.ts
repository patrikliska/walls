import type { ResourceId } from "@hradby/rules";
import { index, integer, jsonb, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
};

/** One independent game instance lasting one season. Every other game table references it via world_id. */
export const worlds = pgTable("worlds", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  ...timestamps,
});

const worldId = () =>
  uuid("world_id")
    .notNull()
    .references(() => worlds.id, { onDelete: "cascade" });

export const cities = pgTable("cities", {
  id: uuid("id").primaryKey().defaultRandom(),
  worldId: worldId(),
  name: text("name").notNull(),
  ...timestamps,
});

export const houses = pgTable(
  "houses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    worldId: worldId(),
    cityId: uuid("city_id")
      .notNull()
      .references(() => cities.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    district: integer("district").notNull(),
    retinue: integer("retinue").notNull(),
    /** Amounts as of settled_at; current amounts are computed on read (architecture rule 3). */
    resources: jsonb("resources").$type<Record<ResourceId, number>>().notNull(),
    settledAt: timestamp("settled_at", { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (t) => [index("houses_city_idx").on(t.cityId)],
);

export const plots = pgTable(
  "plots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    worldId: worldId(),
    cityId: uuid("city_id")
      .notNull()
      .references(() => cities.id, { onDelete: "cascade" }),
    x: integer("x").notNull(),
    y: integer("y").notNull(),
    kind: text("kind", { enum: ["city", "rural"] }).notNull(),
    district: integer("district").notNull(),
    gate: text("gate").notNull(),
    ownerHouseId: uuid("owner_house_id").references(() => houses.id, { onDelete: "set null" }),
  },
  (t) => [unique("plots_city_xy_unique").on(t.cityId, t.x, t.y), index("plots_owner_idx").on(t.ownerHouseId)],
);

export const buildings = pgTable(
  "buildings",
  {
    id: uuid("id").primaryKey(),
    worldId: worldId(),
    cityId: uuid("city_id")
      .notNull()
      .references(() => cities.id, { onDelete: "cascade" }),
    /** Null for shared city buildings. */
    houseId: uuid("house_id").references(() => houses.id, { onDelete: "cascade" }),
    plotId: uuid("plot_id")
      .notNull()
      .unique()
      .references(() => plots.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    level: integer("level").notNull(),
    status: text("status", { enum: ["constructing", "upgrading", "active"] }).notNull(),
    completesAt: timestamp("completes_at", { withTimezone: true }),
    workOrder: integer("work_order").notNull(),
    ...timestamps,
  },
  (t) => [index("buildings_house_idx").on(t.houseId), index("buildings_city_idx").on(t.cityId)],
);

/** The event queue (architecture rule 2): everything that takes time is a row here. */
export const scheduledEvents = pgTable(
  "scheduled_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    worldId: worldId(),
    type: text("type").notNull(),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    status: text("status", { enum: ["pending", "done", "failed"] })
      .notNull()
      .default("pending"),
    lastError: text("last_error"),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index("scheduled_events_pending_idx").on(t.status, t.dueAt)],
);
