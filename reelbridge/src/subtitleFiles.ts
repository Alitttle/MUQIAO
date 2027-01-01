import { parseSubs, type Cue } from "./api";
import script from "../samples/script.json";

export const sources = ["es", "en", "pt", "ja", "zh", "fr", "ko"];
export const sheetKey = (user: string) => "mq-qt-v2:" + user;
type SourceSheet = {
  file: string;
  lines: Cue[];
  source: string;
  target: string;
  timing: "original" | "estimated";
  drafts: Record<
    string,
    { words: string[]; provider: string; dirty: boolean; manual?: number[] }
  >;
};
// Keep the original file and its language variants when a translation becomes the new source.
export type Sheet = SourceSheet & { origin?: SourceSheet };
export const blank = (target = "ja-JP"): Sheet => ({
  file: "",
  lines: [],
  source: "es",
  target,
  timing: "original",
  drafts: {},
});
export function sampleSheet(): Sheet {
  return {
    ...blank(),
    file: "末班站台-01.es.srt",
    lines: script[0].lines.map(([start, end, speaker, , es], i) => ({
      key: "s" + i,
      start: +start,
      end: +end,
      speaker: String(speaker),
      source: String(es),
      target: "",
      lang: "es",
    })),
  };
}
function language(name: string, text: string) {
  const hint = name
    .match(/[._-](en|es|pt|zh|ja|ko|fr)(?:-[a-z]{2})?\.(?:srt|vtt)$/i)?.[1]
    ?.toLowerCase();
  return (
    hint ||
    (/[ぁ-ゖァ-ヺ]/.test(text)
      ? "ja"
      : /[가-힣]/.test(text)
        ? "ko"
        : /[一-鿿]/.test(text)
          ? "zh"
          : /[¿¡ñ]|\b(hola|gracias|dónde|buenos|días|usted|quiero|tren|pero|cómo|estás|último|billete|desde|tengo|noche)\b/i.test(
                text,
              )
            ? "es"
            : /[ãõ]|\b(você|obrigad[ao]|não|bom|trem)\b/i.test(text)
              ? "pt"
              : /\b(merci|bonjour|vous|nous|avec|comment|pour)\b/i.test(text)
                ? "fr"
                : /\b(hello|thank|the|where|when|good|you|this|that|is|my|your|are|please|train)\b/i.test(
                      text,
                    )
                  ? "en"
                  : "")
  );
}
export function checkFile(file: File) {
  if (!/\.(srt|vtt)$/i.test(file.name))
    throw Error("请选择 .srt 或 .vtt 字幕文件。");
  if (file.size > 1048576) throw Error("文件超过 1 MiB，请按剧集拆分。");
  if (!file.size) throw Error("这个文件是空的。请选择有对白的字幕文件。");
}
export function readSheet(
  raw: string,
  name: string,
  prior: Sheet,
  paste = false,
  studio = false,
): Sheet {
  if (raw.includes("�"))
    throw Error("无法按 UTF-8 读取，请转换文件编码后重试。");
  if (!raw.trim()) throw Error("没有读到对白，请检查字幕内容。");
  if (raw.length > 1048576) throw Error("内容过长，请先拆分字幕。");
  const plain =
    paste && !/^\s*WEBVTT\b|-->|(?:\d+:){1,2}\d+[.,]\d+\s*-/.test(raw);
  const rows = plain
    ? raw
        .split(/\r\n?|\n/)
        .map((t) => t.trim())
        .filter(Boolean)
        .map((source, i) => ({
          start: i * 3000,
          end: (i + 1) * 3000,
          source,
          target: "",
          speaker: "",
          lang: prior.source,
          key: "s" + (i + 1),
        }))
    : parseSubs(raw, prior.source);
  if (rows.length > 500) throw Error("每份字幕最多 500 段，请先按剧集拆分。");
  if (!studio && rows.reduce((n, c) => n + c.source.length, 0) > 25000)
    throw Error("每份快译文件最多 25,000 个字符，请先拆分。");
  const long = rows.findIndex((c) => c.source.length > 1000);
  if (long >= 0)
    throw Error("第 " + (long + 1) + " 段超过 1,000 个字符，请按句拆分。");
  const source =
    language(
      name,
      rows
        .map((c) => c.source)
        .join(" ")
        .slice(0, 3000),
    ) || prior.source;
  return {
    ...blank(prior.target),
    file: name,
    source,
    lines: rows.map((c) => ({ ...c, lang: source })),
    timing: plain ? "estimated" : "original",
  };
}
function validSheet(s: SourceSheet, targets: string[]) {
  return (
    !!s &&
    typeof s.file === "string" &&
    !!s.file &&
    sources.includes(s.source) &&
    targets.includes(s.target) &&
    Array.isArray(s.lines) &&
    s.lines.length > 0 &&
    s.lines.length <= 500 &&
    s.lines.every(
      (c) =>
        typeof c.source === "string" &&
        typeof c.key === "string" &&
        Number.isSafeInteger(c.start) &&
        c.start >= 0 &&
        Number.isSafeInteger(c.end) &&
        c.end > c.start,
    ) &&
    s.drafts &&
    typeof s.drafts === "object" &&
    Object.entries(s.drafts).every(([id, d]) => {
      const [from, to] = id.split("/");
      return (
        sources.includes(from) &&
        targets.includes(to) &&
        typeof d.provider === "string" &&
        Array.isArray(d.words) &&
        d.words.length === s.lines.length &&
        d.words.every((t) => typeof t === "string") &&
        (!d.manual ||
          (Array.isArray(d.manual) && d.manual.every(Number.isInteger)))
      );
    })
  );
}
export function restoreSheet(key: string, targets: string[]): Sheet | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const s = JSON.parse(raw) as Sheet;
    if (!validSheet(s, targets) || (s.origin && !validSheet(s.origin, targets)))
      return null;
    return s;
  } catch {
    return null;
  }
}
export function stamp(ms: number, format = "vtt") {
  const pad = (n: number, len = 2) => String(Math.floor(n)).padStart(len, "0");
  return (
    pad(ms / 3600000) +
    ":" +
    pad((ms / 60000) % 60) +
    ":" +
    pad((ms / 1000) % 60) +
    (format === "srt" ? "," : ".") +
    pad(ms % 1000, 3)
  );
}
export function subtitleContent(
  cues: Cue[],
  format: string,
  bilingual = false,
) {
  const lines = cues.map((c, i) => {
    const text = (
      bilingual ? c.target.trim() + "\n" + c.source.trim() : c.target.trim()
    )
      .replace(/\n\s*\n/g, "\n")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
    return [
      i + 1,
      stamp(c.start, format) + " --> " + stamp(c.end, format),
      text,
    ].join("\n");
  });
  return (format === "vtt" ? "WEBVTT\n\n" : "") + lines.join("\n\n") + "\n";
}
export function saveFile(
  name: string,
  format: string,
  cues: Cue[],
  bilingual = false,
) {
  const a = document.createElement("a");
  const url = URL.createObjectURL(
    new Blob([subtitleContent(cues, format, bilingual)], {
      type:
        format === "vtt"
          ? "text/vtt;charset=utf-8"
          : "application/x-subrip;charset=utf-8",
    }),
  );
  a.href = url;
  a.download = name + (bilingual ? ".dual" : "") + "." + format;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
