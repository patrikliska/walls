import { BALANCE } from "@hradby/rules";

export interface SeasonOptions {
  seed: number;
  startAt: number;
}

export interface SeasonResult {
  seed: number;
  startAt: number;
  endAt: number;
}

/** Simulates one season with bots. Bots arrive in M6; for now it only spans the season. */
export function simulateSeason(options: SeasonOptions): SeasonResult {
  return {
    seed: options.seed,
    startAt: options.startAt,
    endAt: options.startAt + BALANCE.season.durationMs,
  };
}
