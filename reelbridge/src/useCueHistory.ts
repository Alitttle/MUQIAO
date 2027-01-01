import { useRef, useState } from "react";
import type { Cue } from "./api";

// Arrays and unchanged cues are shared. A run of typing in the same field
// should be one undo step, while each import, cut or timing edit stands alone.
type Snapshot = { cues: Cue[]; active: number; dirty: boolean };
type Step = { before: Snapshot; label: string };
export function useCueHistory() {
  const undo = useRef<Step[]>([]);
  const redo = useRef<Step[]>([]);
  const typing = useRef({ key: "", time: 0 });
  const [labels, setLabels] = useState({ undo: "", redo: "" });
  function update() {
    setLabels({
      undo: undo.current.at(-1)?.label || "",
      redo: redo.current.at(-1)?.label || "",
    });
  }
  function remember(before: Snapshot, label: string, field = "") {
    const now = Date.now();
    if (
      !field ||
      typing.current.key !== field ||
      now - typing.current.time > 1400
    ) {
      undo.current.push({ before, label });
      if (undo.current.length > 50) undo.current.shift();
    }
    typing.current = { key: field, time: now };
    redo.current = [];
    update();
  }
  function move(current: Snapshot, direction: "undo" | "redo") {
    const [from, to] = direction === "undo" ? [undo, redo] : [redo, undo];
    const entry = from.current.pop();
    if (!entry) return;
    to.current.push({ label: entry.label, before: current });
    typing.current.key = "";
    update();
    return entry.before;
  }
  function reset() {
    undo.current = [];
    redo.current = [];
    typing.current.key = "";
    update();
  }
  return { labels, remember, move, reset };
}
