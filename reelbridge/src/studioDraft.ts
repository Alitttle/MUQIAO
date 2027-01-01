import { useEffect, useState } from "react";
import type { Cue } from "./api";

type LocalDraft = {
  base: string | null;
  source: string;
  cues: Cue[];
  cursor: number;
  time: number;
};

function readBackup(key: string): LocalDraft | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const value = JSON.parse(raw) as LocalDraft;
    if (
      !Array.isArray(value.cues) ||
      value.cues.length > 500 ||
      !value.cues.length ||
      !Number.isInteger(value.cursor) ||
      !Number.isFinite(value.time) ||
      !value.cues.every(
        (c) =>
          Number.isFinite(c.start) &&
          Number.isFinite(c.end) &&
          [c.key, c.speaker, c.lang, c.source, c.target].every(
            (x) => typeof x === "string",
          ),
      )
    )
      return null;
    return value;
  } catch {
    return null;
  }
}

// Session copies never enter the review history. Even after a refresh, restoring
// a draft is a deliberate action and the API still checks the revision base.
export function useStudioDraft({
  user,
  lid,
  enabled,
  dirty,
  cues,
  base,
  source,
  active,
}: {
  user: string;
  lid: string;
  enabled: boolean;
  dirty: boolean;
  cues: Cue[];
  base: string | null;
  source: string;
  active: number;
}) {
  const key = "mq-studio:" + user + ":" + lid;
  const [backup, setBackup] = useState(() =>
    enabled ? readBackup(key) : null,
  );
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!enabled || !dirty || !cues.length) return;
    const entry: LocalDraft = {
      base,
      source,
      cues,
      cursor: active,
      time: Date.now(),
    };
    try {
      sessionStorage.setItem(key, JSON.stringify(entry));
      setError(false);
    } catch {
      setError(true);
    }
  }, [base, source, enabled, dirty, cues, key, active]);
  function forget() {
    try {
      sessionStorage.removeItem(key);
    } catch {
      /* Browser storage is optional. */
    }
    setBackup(null);
    setError(false);
  }
  return { backup, forget, error };
}

export function useStudioKeys({
  enabled,
  save,
  move,
  toggle,
  change,
}: {
  enabled: boolean;
  save: () => void;
  move: (delta: number) => void;
  toggle: () => void;
  change: (direction: "undo" | "redo") => boolean;
}) {
  useEffect(() => {
    if (!enabled) return;
    const handle = (e: KeyboardEvent) => {
      if (
        e.isComposing ||
        e.defaultPrevented ||
        document.querySelector("dialog[open],.sidebar.open")
      )
        return;
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === "s"
      ) {
        e.preventDefault();
        if (!e.repeat) save();
        return;
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        !(
          e.target instanceof HTMLElement &&
          (e.target.closest("textarea,input,select") ||
            e.target.isContentEditable)
        )
      ) {
        const key = e.key.toLowerCase();
        if (key === "z" || key === "y") {
          const action = key === "y" || e.shiftKey ? "redo" : "undo";
          if (!e.repeat && change(action)) e.preventDefault();
          return;
        }
      }
      if (!e.altKey || e.shiftKey || e.metaKey || e.ctrlKey) return;
      if (e.code === "Space") {
        e.preventDefault();
        if (!e.repeat) toggle();
      } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        move(e.key === "ArrowUp" ? -1 : 1);
      }
    };
    document.addEventListener("keydown", handle);
    return () => document.removeEventListener("keydown", handle);
  }, [enabled, save, move, toggle, change]);
}
