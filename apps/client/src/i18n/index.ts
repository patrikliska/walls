import { cs, type MessageKey } from "./cs.ts";

export type Locale = "cs";

/** Every locale must provide every key that Czech defines. */
const messages: Record<Locale, Record<MessageKey, string>> = { cs };

let currentLocale: Locale = "cs";

export function setLocale(locale: Locale): void {
  currentLocale = locale;
}

export function getLocale(): Locale {
  return currentLocale;
}

/** Translates a key; `{name}` placeholders are replaced from `params`. */
export function t(key: MessageKey, params: Record<string, string | number> = {}): string {
  return messages[currentLocale][key].replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

export type { MessageKey };
