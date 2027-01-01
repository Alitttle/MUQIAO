import { useState } from "react";

import { preference, remember } from "./preferences";
const key = "muqiao-translation-mode";
export function useTranslationMode(enabled?: boolean) {
  const [mode, select] = useState(() => {
    const saved = preference(key);
    return saved === "fast" || saved === "context" ? saved : "auto";
  });
  function change(value: string) {
    select(value);
    remember(key, value);
  }
  const control = enabled ? (
    <div className="translation-mode">
      <label>
        翻译方式
        <select
          aria-label="翻译方式"
          value={mode}
          onChange={(e) => change(e.target.value)}
        >
          <option value="auto">自动选择</option>
          <option value="context">语境翻译</option>
          <option value="fast">快速翻译</option>
        </select>
      </label>
      <small>
        {mode === "fast"
          ? "逐句翻译，适合先看大意。"
          : mode === "context"
            ? "参考相邻对白，每次最多 72 段、4,800 字。"
            : "短字幕参考上下文，超过 24 段或 1,800 字时使用快速翻译。"}
      </small>
    </div>
  ) : null;
  return { mode: enabled ? mode : "auto", control };
}
