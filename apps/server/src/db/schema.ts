import { BALANCE, GATE_SIDES, type FortificationTarget, type GateSide, type ProposalAction, type ResourceId } from "@hradby/rules";
import { sql } from "drizzle-orm";
import { index, integer, jsonb, pgTable, primaryKey, real, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
};

/** Player accounts are global; a user has one house per world. */
export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  username: text("username").notNull(),
  /** Lower-cased username, unique. */
  usernameKey: text("username_key").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  ...timestamps,
});

export const sessions = pgTable(
  "sessions",
  {
    /** SHA-256 of the token in the cookie; the token itself is never stored. */
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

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
  taxRate: real("tax_rate").notNull().default(BALANCE.treasury.defaultTaxRate),
  /** Resources in the city's treasury; tax still owed by houses is added on read. */
  treasury: jsonb("treasury").$type<Partial<Record<ResourceId, number>>>().notNull().default(sql`'{}'::jsonb`),
  wallsLevel: integer("walls_level").notNull().default(BALANCE.fortifications.startLevel),
  gateLevels: jsonb("gate_levels")
    .$type<Record<GateSide, number>>()
    .notNull()
    .default(Object.fromEntries(GATE_SIDES.map((side) => [side, BALANCE.fortifications.startLevel])) as Record<GateSide, number>),
  /** Walls or a gate being raised, if any. */
  fortificationWork: jsonb("fortification_work").$type<{ target: FortificationTarget; completesAt: number } | null>(),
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
    /** Null for houses without an account (the M1 dev house, later bots). */
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    district: integer("district").notNull(),
    retinue: integer("retinue").notNull(),
    /** Amounts as of settled_at; current amounts are computed on read (architecture rule 3). */
    resources: jsonb("resources").$type<Record<ResourceId, number>>().notNull(),
    settledAt: timestamp("settled_at", { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (t) => [index("houses_city_idx").on(t.cityId), unique("houses_world_user_unique").on(t.worldId, t.userId)],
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

export const marketOrders = pgTable(
  "market_orders",
  {
    id: uuid("id").primaryKey(),
    worldId: worldId(),
    cityId: uuid("city_id")
      .notNull()
      .references(() => cities.id, { onDelete: "cascade" }),
    houseId: uuid("house_id")
      .notNull()
      .references(() => houses.id, { onDelete: "cascade" }),
    side: text("side", { enum: ["buy", "sell"] }).notNull(),
    resource: text("resource").$type<ResourceId>().notNull(),
    price: integer("price").notNull(),
    /** Still unfilled. */
    quantity: integer("quantity").notNull(),
    originalQuantity: integer("original_quantity").notNull(),
    status: text("status", { enum: ["open", "filled", "cancelled"] }).notNull(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    index("market_orders_book_idx").on(t.cityId, t.resource, t.status),
    index("market_orders_house_idx").on(t.houseId, t.status),
  ],
);

export const trades = pgTable(
  "trades",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    worldId: worldId(),
    cityId: uuid("city_id")
      .notNull()
      .references(() => cities.id, { onDelete: "cascade" }),
    resource: text("resource").$type<ResourceId>().notNull(),
    price: integer("price").notNull(),
    quantity: integer("quantity").notNull(),
    buyOrderId: uuid("buy_order_id").notNull(),
    sellOrderId: uuid("sell_order_id").notNull(),
    buyerHouseId: uuid("buyer_house_id").notNull(),
    sellerHouseId: uuid("seller_house_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("trades_city_idx").on(t.cityId, t.createdAt)],
);
/** A council proposal; `action` holds what happens if it passes. */
export const proposals = pgTable(
  "proposals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    worldId: worldId(),
    cityId: uuid("city_id")
      .notNull()
      .references(() => cities.id, { onDelete: "cascade" }),
    proposerHouseId: uuid("proposer_house_id")
      .notNull()
      .references(() => houses.id, { onDelete: "cascade" }),
    type: text("type").$type<ProposalAction["type"]>().notNull(),
    action: jsonb("action").$type<ProposalAction>().notNull(),
    status: text("status", { enum: ["open", "passed", "rejected", "failed"] }).notNull(),
    closesAt: timestamp("closes_at", { withTimezone: true }).notNull(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    /** Votes as counted at the close. */
    yes: integer("yes"),
    no: integer("no"),
    /** Why a passed proposal could not be carried out. */
    failure: text("failure"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("proposals_city_status_idx").on(t.cityId, t.status, t.closesAt)],
);

export const votes = pgTable(
  "votes",
  {
    worldId: worldId(),
    proposalId: uuid("proposal_id")
      .notNull()
      .references(() => proposals.id, { onDelete: "cascade" }),
    houseId: uuid("house_id")
      .notNull()
      .references(() => houses.id, { onDelete: "cascade" }),
    choice: text("choice", { enum: ["yes", "no"] }).notNull(),
    castAt: timestamp("cast_at", { withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.proposalId, t.houseId] })],
);