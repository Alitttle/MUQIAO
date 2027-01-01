import { useEffect, useState } from "react";

// These are convenience preferences, never authorization or the only copy of a draft.
const preferences = new Map<string, string>();
export function preference(key: string) {
  try {
    return localStorage.getItem(key) ?? preferences.get(key) ?? null;
  } catch {
    return preferences.get(key) ?? null;
  }
}
export function remember(key: string, value: string) {
  preferences.set(key, value);
  try {
    localStorage.setItem(key, value);
  } catch {
    /* this tab still works with storage blocked */
  }
}
export function useAppearance() {
  const [light, setLight] = useState(() => preference("mq-theme") === "light");
  useEffect(() => {
    const mode = light ? "light" : "dark";
    document.documentElement.dataset.appearance = mode;
    remember("mq-theme", mode);
  }, [light]);
  return [light, setLight] as const;
}
