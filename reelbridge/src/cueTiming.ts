import { duration, type Cue } from "./api";

export function preciseTime(ms: number) {
  return duration(ms) + "." + String(Math.round(ms) % 1000).padStart(3, "0");
}

export const seconds = (ms: number) => String(ms / 1000);

export function milliseconds(value: string) {
  const cleaned = value.trim().replace(",", ".");
  if (!/^[+-]?(?:\d+(?:\.\d{0,3})?|\.\d{1,3})$/.test(cleaned)) return NaN;
  const ms = Math.round(Number(cleaned) * 1000);
  return Number.isSafeInteger(ms) ? ms : NaN;
}

export function timeProblem(
  start: number,
  end: number,
  low: number,
  high: number,
) {
  if (!Number.isFinite(start) || !Number.isFinite(end))
    return "请填写有效秒数，最多保留三位小数。";
  if (start < low)
    return (
      "开始时间不能早于 " + preciseTime(low) + (low ? "，请避开上一段。" : "。")
    );
  if (end > high)
    return "结束时间不能超过 " + preciseTime(high) + "，请留意下一段或片尾。";
  if (end <= start) return "结束时间需要晚于开始时间。";
  return "";
}

// Pick a boundary near the proposed cut. Never split a grapheme cluster,
// including combining marks, a flag emoji, or a joined family emoji.
export function splitText(text: string, fraction: number): [string, string] {
  const trimmed = text.trim();
  if (!trimmed) return ["", ""];
  const clusters =
    typeof Intl.Segmenter === "function"
      ? Array.from(
          new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(
            trimmed,
          ),
          (s) => s.segment,
        )
      : Array.from(trimmed);
  if (clusters.length === 1) return [trimmed, ""];
  const near = clusters.length * Math.min(0.85, Math.max(0.15, fraction));
  const candidates = clusters.slice(1).map((next, i) => {
    const prev = clusters[i];
    const boundary =
      /\s|[.,;:!?。，、？！；：…]/u.test(prev) || /\s/u.test(next);
    const word =
      /[\p{L}\p{N}]/u.test(next) &&
      /[\p{L}\p{N}]/u.test(prev) &&
      /[\p{Script=Latin}\p{Number}]/u.test(prev);
    const punctuation = /^[.,;:!?。，、？！；：…]/u.test(next);
    return {
      index: i + 1,
      weight:
        Math.abs(i + 1 - near) +
        (boundary ? 0 : Math.min(5, clusters.length / 6)) +
        (word || punctuation ? clusters.length : 0),
    };
  });
  const cut = candidates.reduce((best, item) =>
    best.weight <= item.weight ? best : item,
  ).index;
  return [
    clusters.slice(0, cut).join("").trimEnd(),
    clusters.slice(cut).join("").trimStart(),
  ];
}

function joinText(a: string, b: string) {
  const left = a.trimEnd(),
    right = b.trimStart();
  const separator =
    !left ||
    !right ||
    /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}。！？、，]$/u.test(
      left,
    ) ||
    /^[.,;:!?。，、？！；：…]/u.test(right)
      ? ""
      : " ";
  return left + separator + right;
}

export function mergedCue(first: Cue, second: Cue): Cue {
  return {
    ...first,
    end: second.end,
    source: joinText(first.source, second.source),
    target: joinText(first.target, second.target),
  };
}

export function mergeProblem(
  first: Cue,
  next: Cue | undefined,
  language: string,
) {
  if (!next) return "这已经是最后一段。请选中前一段再合并。";
  if (first.speaker.trim() !== next.speaker.trim())
    return "两段角色不同。若确实由同一人说出，请先统一角色。";
  if ((first.lang || language) !== (next.lang || language))
    return "两段原文语言不同，请先核对片段源语言。";
  if (Boolean(first.target.trim()) !== Boolean(next.target.trim()))
    return "只有一段有译文。请先译完另一段，再合并。";
  if (!first.source.trim() || !next.source.trim())
    return "原文为空。请填写原文，或移除多余的空白片段。";
  const merged = mergedCue(first, next);
  if (Math.max(merged.source.length, merged.target.length) > 1000)
    return "合并后会超过每段 1,000 个字符的限制，请保留两段。";
  return "";
}
