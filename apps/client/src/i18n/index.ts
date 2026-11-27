import { cs, type MessageKey } from "./cs.ts";

export type Locale = "cs";

/** Every locale must provide every key that Czech defines. */
const messages: Record<Locale, Record<MessageKey, string>> = { cs };

let currentLocale: Locale = "cs";

export function setLocale(locale: Locale): void {
  currentLocale = locale;
}

export function t(key: MessageKey): string {
  return messages[currentLocale][key];
}

export type { MessageKey };
