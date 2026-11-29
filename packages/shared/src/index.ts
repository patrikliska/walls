import {
  BALANCE,
  BUILDING_TYPES,
  DEFENSE_POSTS,
  GATE_SIDES,
  RESOURCE_IDS,
  SHARED_BUILDING_TYPES,
  type FortificationTarget,
  type GateSide,
  type ProposalAction,
  type SharedBuildingType,
  type VoteChoice,
  type CouncilError,
  type DefensePost,
  type ExileError,
  type LoanError,
  type SiegeLog,
  type SiegeWinner,
  type BuildingStatus,
  type BuildingType,
  type CityLayout,
  type DistrictIndex,
  type OrderSide,
  type FoundingError,
  type PlotKind,
  type RankedCity,
  type RankedHouse,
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
  /** The city to join; without it the oldest city with room. */
  cityId: z.uuid().optional(),
});
export type JoinRequest = z.infer<typeof joinRequestSchema>;

export interface MeView {
  user: { id: string; username: string };
  /** Null until the user joins the current world. */
  house: { id: string; name: string; cityId: string } | null;
}

/** A city of the current world as the join screen lists it. */
export interface WorldCityView {
  id: string;
  name: string;
  houseCount: number;
  maxHouses: number;
  /** A camp of exiles (M8): new players join it only by choosing it. */
  camp: boolean;
}

/** Founding a new city: the founder's house is its first. */
export const foundRequestSchema = z.object({
  houseName: z.string().trim().min(2).max(HOUSE_NAME_MAX_LENGTH),
  cityName: z.string().trim().min(BALANCE.world.cityNameMinLength).max(BALANCE.world.cityNameMaxLength),
  site: z.number().int().min(0).max(BALANCE.world.sites - 1),
});
export type FoundRequest = z.infer<typeof foundRequestSchema>;

// ---- Regional map and season

export interface RegionCityView {
  id: string;
  name: string;
  site: number;
  /** Position on the regional map in leagues. */
  x: number;
  y: number;
  houseCount: number;
  overlordCityId: string | null;
  /** Until when a newly founded city cannot be attacked. */
  protectedUntil: Millis | null;
  /** A camp of exiles (M8). */
  camp: boolean;
  /** Level of its walls: 0 none, 1 a palisade, 2 and up stone (M8). */
  walls: number;
  /** Too few houses to take part in the war (M8). */
  outOfWar: boolean;
}

/** An army on the move or before a city, for the regional map. */
export interface RegionArmyView {
  campaignId: string;
  fromCityId: string;
  toCityId: string;
  status: "marching" | "besieging" | "returning";
  departsAt: Millis;
  arrivesAt: Millis | null;
  returnsAt: Millis | null;
  men: number;
}

export interface AllianceView {
  cityId: string;
  status: "active" | "offered_by_us" | "offered_to_us";
}

export interface RegionView {
  sites: { site: number; x: number; y: number }[];
  cities: RegionCityView[];
  armies: RegionArmyView[];
  /** The viewer's city; null before the viewer has a house in this world. */
  myCityId: string | null;
  /** The viewer's city's alliances and offers. */
  alliances: AllianceView[];
}

export interface SeasonView {
  world: { id: string; name: string; startsAt: Millis; endsAt: Millis };
  /** The ranking as it stands now. */
  cities: RankedCity[];
  /** Houses of the viewer's city, best first; empty without a house. */
  houses: RankedHouse[];
  /** Final results of the season before. */
  previous: { name: string; endedAt: Millis; cities: RankedCity[] } | null;
}

// ---- City and house

export interface PlotView {
  id: string;
  x: number;
  y: number;
  kind: PlotKind;
  district: DistrictIndex;
  ownerHouseId: string | null;
  /** Set when an NPC house owns the plot (M7); a plot is free only without either owner. */
  npcHouseId?: string | null;
}

export interface BuildingView {
  id: string;
  plotId: string;
  /** Null for shared city buildings and buildings of NPC houses. */
  ownerHouseId: string | null;
  /** Set for buildings of NPC houses (M7); their level grows with the NPC house's age. */
  npcHouseId?: string | null;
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
  /** NPC houses still standing in the city (M7). */
  npcs: { id: string; name: string; district: DistrictIndex }[];
  fortifications: FortificationsView;
  /** The city this one is a vassal of. */
  overlord: { id: string; name: string } | null;
  /** Set for a camp of exiles (M8): the city they were driven from. */
  camp: { from: { id: string; name: string } | null } | null;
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
  /** Men of the retinue at home. */
  retinue: number;
  /** Men of the retinue away on a campaign. */
  away: number;
  /** Where the retinue stands during a siege and whether it joins a sortie. */
  defense: { post: DefensePost; sortie: boolean };
  fed: number;
  taxRate: number;
  /** Tax paid per hour. */
  tax: Record<ResourceId, number>;
  buildings: HouseBuildingView[];
  flows: BuildingFlowView[];
}

export interface GrudgeView {
  city: { id: string; name: string };
  since: Millis;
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
  z.object({ type: z.literal("campaign"), targetCityId: uuid, gate: z.enum(GATE_SIDES) }),
  z.object({ type: z.literal("accept_peace"), campaignId: uuid }),
  z.object({ type: z.literal("alliance"), cityId: uuid }),
  z.object({ type: z.literal("end_alliance"), cityId: uuid }),
  z.object({ type: z.literal("depose_lord") }),
  z.object({ type: z.literal("exile"), houseId: uuid }),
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
  /** Influence for and against (M7: votes weigh by influence), in whole points. */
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
  /** Influence that must vote for a result to count, in whole points. */
  quorum: number;
  /** Influence of all the houses that vote, and of the house asking. */
  voting: number;
  myInfluence: number;
  /** The lord ruling the city: while there is one, only its vote counts (except on deposing it). */
  lord: { id: string; name: string; since: Millis } | null;
  open: ProposalView[];
  /** Recently closed proposals, newest first. */
  recent: ProposalView[];
}

// ---- War

export const retinueRequestSchema = z.object({
  action: z.enum(["recruit", "dismiss"]),
  men: z.number().int().min(1).max(BALANCE.war.maxRecruitAtOnce),
});
export type RetinueRequest = z.infer<typeof retinueRequestSchema>;

export const defenseRequestSchema = z.object({ post: z.enum(DEFENSE_POSTS), sortie: z.boolean() });
export type DefenseRequest = z.infer<typeof defenseRequestSchema>;

/** Men a house pledges to a mustering campaign; 0 withdraws the pledge. */
export const contributionRequestSchema = z.object({ men: z.number().int().min(0).max(100_000) });
export type ContributionRequest = z.infer<typeof contributionRequestSchema>;

export type CampaignStatus = "mustering" | "marching" | "besieging" | "returning" | "done" | "disbanded";
export type CampaignOutcome = "victory" | "defeat" | "peace";

export interface CampaignView {
  id: string;
  attacker: { id: string; name: string };
  target: { id: string; name: string };
  gate: GateSide;
  status: CampaignStatus;
  departsAt: Millis;
  arrivesAt: Millis | null;
  assaultAt: Millis | null;
  returnsAt: Millis | null;
  /** Men pledged while mustering, men who set out afterwards. */
  men: number;
  /** Men the viewing house pledged or sent (attackers only). */
  myMen: number;
  outcome: CampaignOutcome | null;
  /** What the victors carry home. */
  loot: Record<ResourceId, number> | null;
  /** Whether a siege log can be replayed. */
  hasLog: boolean;
}

/** Where the besieged city's men stand, summed over its houses. */
export interface DefenseTotals {
  wall: number;
  gate: number;
  fire: number;
  sortie: number;
}

export interface WarCityView {
  id: string;
  name: string;
  houseCount: number;
  /** Leagues from the viewer's city. */
  distance: number;
  marchMs: Millis;
  overlordCityId: string | null;
  /** Too few houses to take part in the war (M8): it cannot be attacked. */
  outOfWar: boolean;
}

export interface VassalView {
  id: string;
  name: string;
  since: Millis;
  nextTributeAt: Millis;
}

export interface WarView {
  cityId: string;
  /** The viewer's city has too few houses to lead campaigns or be attacked (M8), and how many it needs. */
  outOfWar: boolean;
  minHouses: number;
  /** The other cities of the world. */
  cities: WarCityView[];
  overlord: VassalView | null;
  vassals: VassalView[];
  /** The city's own campaigns that are not over yet. */
  outgoing: CampaignView[];
  /** Armies marching on the city or besieging it. */
  incoming: (CampaignView & { defense: DefenseTotals })[];
  /** Finished campaigns and sieges the city took part in, newest first. */
  history: CampaignView[];
  /** Cities that drove the viewer's house out and that it bears a grudge against (M8). */
  grudges: GrudgeView[];
  /** Strength the grudge adds to the house's men in battles against those cities, 0..1. */
  grudgeBonus: number;
}

/** One siege for the replay. */
export interface SiegeView {
  campaign: CampaignView;
  /** The besieged city, as it is now. */
  city: CityView;
  log: SiegeLog;
  winner: SiegeWinner;
}

// ---- Influence (M7)

export const shareTradeSchema = z.object({
  npcHouseId: uuid,
  count: z.number().int().min(1).max(BALANCE.shares.perHouse),
});
export type ShareTradeRequest = z.infer<typeof shareTradeSchema>;

export const shareOfferSchema = shareTradeSchema.extend({
  /** Silver per share. */
  price: z.number().int().min(1).max(BALANCE.market.maxPrice * 10),
});
export type ShareOfferRequest = z.infer<typeof shareOfferSchema>;

export const acceptOfferSchema = z.object({ count: z.number().int().min(1).max(BALANCE.shares.perHouse) });

export type InfluenceError =
  | "no_market"
  | "not_enough_shares"
  | "shares_sold_out"
  | "daily_share_limit"
  | "own_offer"
  | "no_town_hall"
  | "not_enough_influence"
  | "lord_cooldown"
  | "already_lord";

export interface NpcView {
  id: string;
  name: string;
  district: DistrictIndex;
  /** Its estate's value now, in influence points. */
  value: number;
  /** Shares held by players (offers included), and by the house asking. */
  held: number;
  mine: number;
  /** Silver for the next share bought from it, and got for one sold back, fees included. */
  buyPrice: number;
  sellPrice: number;
  /** Silver per game hour one share pays. */
  dividendPerShare: number;
  /** Shares of it the house asking may still buy this game day. */
  canBuyToday: number;
}

export interface ShareOfferView {
  id: string;
  npcHouseId: string;
  seller: { id: string; name: string };
  count: number;
  price: number;
}

export interface InfluenceView {
  cityId: string;
  /** Influence of the whole city (NPC houses included) and of the houses that vote, in points. */
  total: number;
  voting: number;
  houses: { id: string; name: string; influence: number; share: number }[];
  npcs: NpcView[];
  offers: ShareOfferView[];
  /** Fee on share trades; null without a market. */
  fee: number | null;
  lord: { id: string; name: string; since: Millis; conspiracyBar: number } | null;
  me: {
    influence: number;
    share: number;
    /** Why the house cannot declare itself lord now, or null if it can. */
    declare: InfluenceError | null;
    cooldownUntil: Millis | null;
  };
}

// ---- Debts (M8)

export const loanRequestSchema = z.object({
  amount: z.number().int().min(1).max(BALANCE.loans.maxAmount),
  repay: z.number().int().min(1).max(BALANCE.loans.maxAmount * BALANCE.loans.maxRepayFactor),
  termDays: z.number().int().min(BALANCE.loans.minTermDays).max(BALANCE.loans.maxTermDays),
  plotIds: z.array(uuid).min(1).max(50),
});
export type LoanRequest = z.infer<typeof loanRequestSchema>;

export type LoanStatus = "open" | "active" | "repaid" | "defaulted" | "void" | "withdrawn";

export interface LoanView {
  id: string;
  borrower: { id: string; name: string };
  /** Null until another house takes the request up. */
  lender: { id: string; name: string } | null;
  amount: number;
  repay: number;
  termDays: number;
  status: LoanStatus;
  createdAt: Millis;
  fundedAt: Millis | null;
  dueAt: Millis | null;
  closedAt: Millis | null;
  /** The pledged plots, with what stands on them. */
  collateral: { plotId: string; x: number; y: number; kind: PlotKind; building: { type: BuildingType; level: number } | null }[];
  /** What the pledge is worth, in influence points (what its plots and buildings cost). */
  value: number;
}

export interface LoansView {
  cityId: string;
  /** Requests nobody has taken up yet, the viewer's own included. */
  requests: LoanView[];
  /** Running loans the viewer lent or owes. */
  mine: LoanView[];
  /** The viewer's loans that ended lately, newest first. */
  recent: LoanView[];
  /** Plots of the viewer already pledged. */
  pledgedPlotIds: string[];
}

// ---- Live updates

export type LiveTopic =
  | "city"
  | "house"
  | "market"
  | "treasury"
  | "council"
  | "war"
  | "region"
  | "season"
  | "influence"
  | "loans";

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
  | "city_full"
  | "city_name_taken"
  | "world_full"
  | FoundingError
  | CouncilError
  | InfluenceError
  | LoanError
  | ExileError;

export interface ApiError {
  error: ApiErrorCode;
}
