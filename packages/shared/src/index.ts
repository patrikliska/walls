import {
  BALANCE,
  BUILDING_TYPES,
  GATE_SIDES,
  RESOURCE_IDS,
  SHARED_BUILDING_TYPES,
  type FortificationTarget,
  type GateSide,
  type ProposalAction,
  type SharedBuildingType,
  type VoteChoice,
  type CouncilError,
  type BuildingStatus,
  type BuildingType,
  type CityLayout,
  type DistrictIndex,
  type OrderSide,
  type PlotKind,
  type ResourceId,
  type RuleError,
} from "@hradby/rules";
import { z } from "zod";

export const healthResponseSchema = z.object({
  status: z.literal("ok"),
  version: z.string(),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;

/** All times in the API are epoch milliseconds. */
export type Millis = number;

// ---- Accounts

export const USERNAME_PATTERN = /^[\p{L}\p{N}_-]{3,24}$/u;
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 200;

export const credentialsSchema = z.object({
  username: z.string().regex(USERNAME_PATTERN),
  password: z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH),
});
export type Credentials = z.infer<typeof credentialsSchema>;

export const HOUSE_NAME_MAX_LENGTH = 40;
export const joinRequestSchema = z.object({
  houseName: z.string().trim().min(2).max(HOUSE_NAME_MAX_LENGTH),
});
export type JoinRequest = z.infer<typeof joinRequestSchema>;

export interface MeView {
  user: { id: string; username: string };
  /** Null until the user joins the current world. */
  house: { id: string; name: string; cityId: string } | null;
}

// ---- City and house

export interface PlotView {
  id: string;
  x: number;
  y: number;
  kind: PlotKind;
  district: DistrictIndex;
  ownerHouseId: string | null;
}

export interface BuildingView {
  id: string;
  plotId: string;
  /** Null for shared city buildings. */
  ownerHouseId: string | null;
  type: BuildingType | SharedBuildingType;
  level: number;
  status: BuildingStatus;
  completesAt: Millis | null;
}

/** A building of one house. */
export interface HouseBuildingView extends BuildingView {
  type: BuildingType;
}

export interface CityView {
  id: string;
  name: string;
  state: "peace" | "siege";
  layout: CityLayout;
  plots: PlotView[];
  buildings: BuildingView[];
  houses: { id: string; name: string; district: DistrictIndex }[];
  fortifications: FortificationsView;
}

export interface FortificationsView {
  walls: number;
  gates: Record<GateSide, number>;
  /** Walls or a gate being raised. */
  work: { target: FortificationTarget; completesAt: Millis } | null;
}

export interface BuildingFlowView {
  buildingId: string;
  staffing: number;
  efficiency: number;
}

export interface HouseView {
  id: string;
  name: string;
  cityId: string;
  district: DistrictIndex;
  /** Server time the amounts were computed for. */
  asOf: Millis;
  resources: Record<ResourceId, number>;
  /** Net change per hour; valid until `nextChangeAt`. */
  rates: Record<ResourceId, number>;
  /** When the rates change next because a resource runs out, if ever. */
  nextChangeAt: Millis | null;
  capacity: number;
  residents: number;
  workers: number;
  retinue: number;
  fed: number;
  taxRate: number;
  /** Tax paid per hour. */
  tax: Record<ResourceId, number>;
  buildings: HouseBuildingView[];
  flows: BuildingFlowView[];
}

export interface TreasuryView {
  cityId: string;
  asOf: Millis;
  taxRate: number;
  resources: Record<ResourceId, number>;
  /** Income per hour from all houses' tax. */
  rates: Record<ResourceId, number>;
}

export const buildRequestSchema = z.object({
  plotId: z.uuid(),
  type: z.enum(BUILDING_TYPES),
});
export type BuildRequest = z.infer<typeof buildRequestSchema>;

// ---- Market

export const orderRequestSchema = z.object({
  side: z.enum(["buy", "sell"]),
  resource: z.enum(BALANCE.market.tradableResources),
  price: z.number().int().min(BALANCE.market.minPrice).max(BALANCE.market.maxPrice),
  quantity: z.number().int().min(1).max(BALANCE.market.maxQuantity),
});
export type OrderRequest = z.infer<typeof orderRequestSchema>;

export interface OrderView {
  id: string;
  houseId: string;
  side: OrderSide;
  resource: ResourceId;
  price: number;
  quantity: number;
  originalQuantity: number;
  createdAt: Millis;
}

/** Open orders at one price, summed. */
export interface PriceLevel {
  price: number;
  quantity: number;
  orders: number;
}

export interface MarketView {
  cityId: string;
  books: {
    resource: ResourceId;
    /** Highest first. */
    bids: PriceLevel[];
    /** Lowest first. */
    asks: PriceLevel[];
    lastPrice: number | null;
  }[];
  myOrders: OrderView[];
  recentTrades: { resource: ResourceId; price: number; quantity: number; at: Millis }[];
}

export interface OrderPlacedView {
  house: HouseView;
  /** Units traded right away. */
  filled: number;
  /** The order left in the book, or null if it was filled at once. */
  order: OrderView | null;
}

// ---- Council

const uuid = z.uuid();
export const proposalActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("build_shared"), buildingType: z.enum(SHARED_BUILDING_TYPES), plotId: uuid }),
  z.object({ type: z.literal("upgrade_shared"), buildingId: uuid }),
  z.object({ type: z.literal("upgrade_fortification"), target: z.enum(["walls", ...GATE_SIDES]) }),
  z.object({ type: z.literal("set_tax"), rate: z.number().min(0).max(1) }),
  z.object({ type: z.literal("grant_plot"), plotId: uuid, houseId: uuid }),
  z.object({
    type: z.literal("grant_resources"),
    houseId: uuid,
    resources: z.partialRecord(z.enum(RESOURCE_IDS), z.number().int().min(1).max(1_000_000)),
  }),
]) satisfies z.ZodType<ProposalAction>;

export const voteRequestSchema = z.object({ choice: z.enum(["yes", "no"]) });

export interface ProposalView {
  id: string;
  proposer: { id: string; name: string };
  action: ProposalAction;
  status: "open" | "passed" | "rejected" | "failed";
  createdAt: Millis;
  closesAt: Millis;
  resolvedAt: Millis | null;
  yes: number;
  no: number;
  myVote: VoteChoice | null;
  /** Why a passed proposal could not be carried out. */
  failure: CouncilError | null;
  /** What it takes from the treasury, if anything. */
  cost: Record<ResourceId, number> | null;
}

export interface CouncilView {
  cityId: string;
  houseCount: number;
  quorum: number;
  open: ProposalView[];
  /** Recently closed proposals, newest first. */
  recent: ProposalView[];
}

// ---- Live updates

export type LiveTopic = "city" | "house" | "market" | "treasury" | "council";

export interface LiveMessage {
  type: "changed";
  topics: LiveTopic[];
}

// ---- Errors

export type ApiErrorCode =
  | RuleError
  | "invalid_request"
  | "not_found"
  | "unauthorized"
  | "username_taken"
  | "invalid_credentials"
  | "no_house"
  | "already_joined"
  | CouncilError;

export interface ApiError {
  error: ApiErrorCode;
}
