import type { ProposalAction, VoteChoice } from "@hradby/rules";
import type {
  ApiErrorCode,
  BuildRequest,
  CityView,
  CouncilView,
  Credentials,
  HouseView,
  JoinRequest,
  MarketView,
  MeView,
  OrderPlacedView,
  OrderRequest,
  TreasuryView,
} from "@hradby/shared";

export class ApiRequestError extends Error {
  constructor(readonly code: ApiErrorCode | "network") {
    super(code);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { credentials: "same-origin", ...init });
  } catch {
    throw new ApiRequestError("network");
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: ApiErrorCode } | null;
    throw new ApiRequestError(body?.error ?? "network");
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

const send = (method: "POST" | "DELETE", body?: unknown): RequestInit => ({
  method,
  headers: body === undefined ? {} : { "content-type": "application/json" },
  body: body === undefined ? null : JSON.stringify(body),
});

export const api = {
  me: () => request<MeView>("/api/auth/me"),
  register: (body: Credentials) => request<MeView>("/api/auth/register", send("POST", body)),
  login: (body: Credentials) => request<MeView>("/api/auth/login", send("POST", body)),
  logout: () => request<void>("/api/auth/logout", send("POST")),
  join: (body: JoinRequest) => request<MeView>("/api/world/join", send("POST", body)),

  city: () => request<CityView>("/api/city"),
  house: () => request<HouseView>("/api/house"),
  treasury: () => request<TreasuryView>("/api/treasury"),
  market: () => request<MarketView>("/api/market"),

  build: (body: BuildRequest) => request<HouseView>("/api/house/build", send("POST", body)),
  upgrade: (buildingId: string) => request<HouseView>(`/api/house/buildings/${buildingId}/upgrade`, send("POST")),
  placeOrder: (body: OrderRequest) => request<OrderPlacedView>("/api/market/orders", send("POST", body)),
  cancelOrder: (orderId: string) => request<HouseView>(`/api/market/orders/${orderId}`, send("DELETE")),

  council: () => request<CouncilView>("/api/council"),
  propose: (action: ProposalAction) => request<{ id: string }>("/api/council/proposals", send("POST", action)),
  vote: (proposalId: string, choice: VoteChoice) =>
    request<{ resolved: boolean }>(`/api/council/proposals/${proposalId}/vote`, send("POST", { choice })),
};
