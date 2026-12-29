import { messages } from "./site-messages";

export const siteLanguages = {
  zh: { tag: "zh-CN", name: "简体中文", short: "中文" },
  en: { tag: "en", name: "English", short: "EN" },
  "es-MX": { tag: "es-MX", name: "Español (México)", short: "ES" },
  "pt-BR": { tag: "pt-BR", name: "Português (Brasil)", short: "PT" },
  "ja-JP": { tag: "ja-JP", name: "日本語", short: "JA" },
} as const;

export type Lang = keyof typeof siteLanguages;
export const languageKeys = Object.keys(siteLanguages) as Lang[];

export function parseLanguage(value: string | null | undefined) {
  const code = value?.toLowerCase();
  return languageKeys.find((lang) => {
    const tag = siteLanguages[lang].tag.toLowerCase();
    return (
      code === tag ||
      code === lang.toLowerCase() ||
      code === tag.split("-")[0] ||
      (lang === "en" && code === "en-us")
    );
  });
}

const preference = "muqiao-site-language";

export function preferredLanguage() {
  return (
    parseLanguage(new URLSearchParams(location.search).get("lang")) ??
    savedLanguage()
  );
}

function savedLanguage() {
  try {
    return parseLanguage(localStorage.getItem(preference)) ?? "zh";
  } catch {
    return "zh";
  }
}

export function rememberLanguage(lang: Lang) {
  try {
    localStorage.setItem(preference, lang);
  } catch {
    // The URL still carries the language when storage is unavailable.
  }
}

type Message = keyof typeof messages;
export type Copy = readonly [string, Message];
export const copy = (zh: string, en: Message): Copy => [zh, en];
const translatedIndex = { "es-MX": 0, "pt-BR": 1, "ja-JP": 2 } as const;

export function read([zh, en]: Copy, lang: Lang) {
  if (lang === "zh") return zh;
  if (lang === "en") return en;
  return messages[en][translatedIndex[lang]];
}

export const localized = (lang: Lang) => (zh: string, en: Message) =>
  read(copy(zh, en), lang);
