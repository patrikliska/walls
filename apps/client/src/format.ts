import { BALANCE } from "@hradby/rules";
import { getLocale } from "./i18n/index.ts";

export function formatAmount(value: number): string {
  return Math.floor(value).toLocaleString(getLocale());
}

/** A rate per game hour (as the rules and the server give it), shown per real hour. */
export function formatRate(value: number): string {
  const rounded = Math.round(value * BALANCE.time.SPEED * 10) / 10;
  const text = rounded.toLocaleString(getLocale(), { maximumFractionDigits: 1 });
  return rounded > 0 ? `+${text}` : text;
}

/** A long duration as days and hours, falling back to h:mm:ss under a day. */
export function formatLongDuration(ms: number): string {
  const totalHours = Math.max(0, Math.floor(ms / 3_600_000));
  const days = Math.floor(totalHours / 24);
  return days > 0 ? `${days} d ${totalHours % 24} h` : formatDuration(ms);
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
