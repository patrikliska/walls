import { getLocale } from "./i18n/index.ts";

export function formatAmount(value: number): string {
  return Math.floor(value).toLocaleString(getLocale());
}

export function formatRate(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  const text = rounded.toLocaleString(getLocale(), { maximumFractionDigits: 1 });
  return rounded > 0 ? `+${text}` : text;
}

/** Duration as h:mm:ss or m:ss. */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}
