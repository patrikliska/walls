import type { ProposalAction, VoteChoice } from "@hradby/rules";
import type {
  ApiErrorCode,
  BuildRequest,
  CityView,
  CouncilView,
  Credentials,
  DefenseRequest,
  FoundRequest,
  HouseView,
  InfluenceView,
  JoinRequest,
  LoanRequest,
  LoansView,
  MarketView,
  MeView,
  OrderPlacedView,
  OrderRequest,
  RegionView,
  RetinueRequest,
  SeasonView,
  ShareOfferRequest,
  ShareTradeRequest,
  SiegeView,
  TreasuryView,
  WarView,
  WorldCityView,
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
  worldCities: () => request<WorldCityView[]>("/api/world/cities"),
  region: () => request<RegionView>("/api/world/region"),
  season: () => request<SeasonView>("/api/world/season"),
  found: (body: FoundRequest) => request<MeView>("/api/world/found", send("POST", body)),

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

  influence: () => request<InfluenceView>("/api/influence"),
  buyShares: (body: ShareTradeRequest) => request<{ takenOver: boolean }>("/api/shares/buy", send("POST", body)),
  sellShares: (body: ShareTradeRequest) => request<{ silver: number }>("/api/shares/sell", send("POST", body)),
  offerShares: (body: ShareOfferRequest) => request<{ id: string }>("/api/shares/offers", send("POST", body)),
  acceptOffer: (offerId: string, count: number) =>
    request<{ takenOver: boolean }>(`/api/shares/offers/${offerId}/accept`, send("POST", { count })),
  withdrawOffer: (offerId: string) => request<{ ok: true }>(`/api/shares/offers/${offerId}`, send("DELETE")),
  declareLord: () => request<{ ok: true }>("/api/lord", send("POST")),

  loans: () => request<LoansView>("/api/loans"),
  requestLoan: (body: LoanRequest) => request<{ id: string }>("/api/loans", send("POST", body)),
  fundLoan: (loanId: string) => request<{ dueAt: number }>(`/api/loans/${loanId}/fund`, send("POST")),
  repayLoan: (loanId: string) => request<{ ok: true }>(`/api/loans/${loanId}/repay`, send("POST")),
  withdrawLoan: (loanId: string) => request<{ ok: true }>(`/api/loans/${loanId}/withdraw`, send("POST")),

  war: () => request<WarView>("/api/war"),
  siege: (campaignId: string) => request<SiegeView>(`/api/war/sieges/${campaignId}`),
  retinue: (body: RetinueRequest) => request<HouseView>("/api/house/retinue", send("POST", body)),
  defense: (body: DefenseRequest) => request<HouseView>("/api/house/defense", send("POST", body)),
  contribute: (campaignId: string, men: number) =>
    request<{ men: number }>(`/api/war/campaigns/${campaignId}/contribution`, send("POST", { men })),
};
