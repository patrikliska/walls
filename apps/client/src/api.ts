import type { ApiErrorCode, BuildRequest, CityView, HouseView } from "@hradby/shared";

export class ApiRequestError extends Error {
  constructor(readonly code: ApiErrorCode | "network") {
    super(code);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new ApiRequestError("network");
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: ApiErrorCode } | null;
    throw new ApiRequestError(body?.error ?? "network");
  }
  return (await response.json()) as T;
}

const post = (body?: unknown): RequestInit => ({
  method: "POST",
  headers: body === undefined ? {} : { "content-type": "application/json" },
  body: body === undefined ? null : JSON.stringify(body),
});

export const api = {
  city: () => request<CityView>("/api/city"),
  house: () => request<HouseView>("/api/house"),
  build: (body: BuildRequest) => request<HouseView>("/api/house/build", post(body)),
  upgrade: (buildingId: string) => request<HouseView>(`/api/house/buildings/${buildingId}/upgrade`, post()),
};
