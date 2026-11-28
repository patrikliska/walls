import {
  BUILDING_TYPES,
  type BuildingStatus,
  type BuildingType,
  type CityLayout,
  type DistrictIndex,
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
  type: BuildingType;
  level: number;
  status: BuildingStatus;
  completesAt: Millis | null;
}

export interface CityView {
  id: string;
  name: string;
  state: "peace" | "siege";
  layout: CityLayout;
  plots: PlotView[];
  buildings: BuildingView[];
  houses: { id: string; name: string }[];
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
  rates: Record<ResourceId, number>;
  capacity: number;
  residents: number;
  workers: number;
  retinue: number;
  fed: number;
  buildings: BuildingView[];
  flows: BuildingFlowView[];
}

export const buildRequestSchema = z.object({
  plotId: z.uuid(),
  type: z.enum(BUILDING_TYPES),
});
export type BuildRequest = z.infer<typeof buildRequestSchema>;

export type ApiErrorCode = RuleError | "invalid_request" | "not_found";

export interface ApiError {
  error: ApiErrorCode;
}
