export type Person = {
  id: string;
  name: string;
  role: string;
  login: string | null;
};
export type Project = {
  id: string;
  name: string;
  context: string;
  source: string;
  locales: string[];
  glossary: string;
  voices: Record<string, "A" | "B">;
  archived: boolean;
  created: number;
};
export type LipTarget = "auto" | "left" | "center" | "right" | "skip";
export type LipReport = {
  state: "applied" | "partial" | "skipped";
  engine: string;
  segments: number;
  total: number;
  frames: number;
  fps: number;
  planned: number;
  skipped: Record<string, string>;
  delay_ms?: Record<string, number>;
  partial?: Record<string, { first: number; preserved: number }>;
  ranges: { key: string; start: number; end: number }[];
};
export type Metadata = {
  lip_sync?: LipReport;
  duration?: number;
  width?: number;
  height?: number;
  fps?: number;
  video_codec?: string;
  audio_codecs?: string[];
  audio_tracks?: number;
  subtitle_tracks?: number;
  frame_decoded?: boolean;
};
export type Episode = {
  id: string;
  project: string;
  number: number;
  title: string;
  source: string;
  state: string;
  original: string;
  poster: string | null;
  meta: Metadata;
  bytes: number;
  filename: string;
  sample: boolean;
  transcript_count: number;
  detection: {
    subtitle_language?: string;
    language?: string;
    confidence?: number;
    provider?: string;
    speaker_method?: string;
  };
};
export type Loc = {
  id: string;
  episode: string;
  locale: string;
  stage: string;
  version: number;
  latest: string | null;
  complete: boolean;
  review: string | null;
  script_language: string | null;
  segments: number;
  recorded: number;
  pending_takes: number;
  approved_takes: number;
};
export type Cue = {
  key: string;
  start: number;
  end: number;
  source: string;
  target: string;
  speaker: string;
  lang: string;
};
export type Rev = {
  id: string;
  number: number;
  language: string;
  author: string;
  origin: string;
  review: string;
  reviewer: string | null;
  return_reason: string | null;
  created: number;
  segments: Cue[];
};
export type Take = {
  id: string;
  cue: string;
  asset: string;
  mode: string;
  voice: string;
  approved: boolean;
  reviewer: string | null;
  return_reason: string | null;
  created: number;
};
export type StudioData = {
  id: string;
  episode: Episode;
  locale: string;
  revision: Rev | null;
  versions: Omit<Rev, "segments">[];
  transcript: Cue[];
  repair_cues?: string[];
  takes: Take[];
};
export type Job = {
  lip_sync?: boolean;
  id: string;
  base: string | null;
  episode: string;
  loc: string | null;
  kind: string;
  state: string;
  error: string;
  attempts: number;
  actor: string;
  provider: string | null;
  created: number;
  elapsed: number | null;
  result: Record<string, unknown> & {
    progress?: {
      phase: "scan" | "load" | "sync" | "compose";
      done: number;
      total: number;
    };
  };
};
export type Master = {
  id: string;
  loc: string;
  number: number;
  asset: string;
  revision: string;
  review: string;
  comment: string;
  created: number;
  manifest: {
    qc: Metadata;
    lip_targets?: Record<string, LipTarget>;
    lip_delays?: Record<string, number>;
    quality?: "preview" | "standard" | "high";
    subtitle_version: number;
    takes: Record<string, string>;
    background: string | null;
  };
};
export type Post = {
  id: string;
  channel_id: string | null;
  scheduled_at: number | null;
  media: string;
  cover: string | null;
  platform: string;
  account: string;
  title: string;
  description: string;
  tags: string;
  status: string;
  url: string;
  created: number;
};
export type Audit = {
  id: string;
  actor: string;
  action: string;
  resource: string;
  note: string;
  created: number;
};
export type Workspace = {
  sample_edition?: string;
  context_mt?: boolean;
  lip_sync?: { available: boolean; reason: string; engine: string };
  user: Person;
  organization: string;
  job_counts: Record<string, number>;
  ai_usage: {
    kind: string;
    provider: string;
    calls: number;
    seconds: number;
  }[];
  markets: Record<string, string>;
  usage?: Record<
    string,
    { completed: number; failed: number; seconds: number }
  >;
  projects: Project[];
  episodes: Episode[];
  localizations: Loc[];
  jobs: Job[];
  media: Master[];
  publications: Post[];
  channels: {
    id: string;
    platform: string;
    account: string;
    created: number;
  }[];
  audit: Audit[];
  backgrounds: {
    id: string;
    project: string;
    name: string;
    sample?: boolean;
  }[];
};
export function sampleBed(w: Workspace, ep?: Episode) {
  return ep?.sample
    ? w.backgrounds.find((a) => a.project === ep.project && a.sample)?.id
    : undefined;
}
export type Config = {
  email_verified: boolean;
  members: Person[];
  database: string;
  asr: boolean;
  translation: string[];
  ollama: string;
  neural: string[];
  cast: string[];
  japanese_tts: boolean;
  multilingual: boolean;
  context_mt: boolean;
  platforms: Record<string, string>;
};
export const apiRoot = "/api/v1";
export const fileUrl = (id: string, download = false) =>
  apiRoot +
  "/assets/" +
  encodeURIComponent(id) +
  (download ? "?download=true" : "");
export const langs: Record<string, string> = {
  "en-US": "英语",
  "es-MX": "西班牙语",
  "pt-BR": "葡萄牙语",
  "ja-JP": "日语",
  en: "英语",
  es: "西班牙语",
  pt: "葡萄牙语",
  ja: "日语",
  fr: "法语",
  ko: "韩语",
  zh: "中文",
  "zh-CN": "中文",
  mixed: "混合语言",
  und: "未确定",
};
export function lipProgress(job?: Job) {
  if (!job?.lip_sync || job.state !== "running") return "";
  const step = job.result.progress;
  switch (step?.phase) {
    case "scan":
      return (
        "正在定位说话人 · " +
        Math.round((step.done * 100) / Math.max(1, step.total)) +
        "%"
      );
    case "load":
      return "正在加载口型模型";
    case "sync":
      return "正在同步口型 · " + step.done + " / " + step.total + " 帧";
    case "compose":
      return "正在写入字幕和音轨";
    default:
      return "正在准备配音和画面";
  }
}

export const kinds: Record<string, string> = {
  inspect: "媒体检测",
  asr: "语言识别与转录",
  translate: "机器翻译",
  tts: "合成配音",
  render: "成片合成",
};
export const states: Record<string, string> = {
  queued: "排队中",
  running: "处理中",
  succeeded: "已完成",
  failed: "失败",
  cancelled: "已取消",
  draft: "草稿",
  approved: "已通过",
  pending: "待审核",
  changes: "要求修改",
  rejected: "已拒绝",
  ready: "准备就绪",
  manual: "人工发布中",
  published: "已发布",
  unknown: "待确认",
};
export const duration = (ms?: number) =>
  ms == null
    ? "—"
    : Math.floor(ms / 60000) +
      ":" +
      String(Math.floor(ms / 1000) % 60).padStart(2, "0");
export const time = (sec: number) =>
  new Date(sec * 1000).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
export const epLabel = (n: number) => "EP " + String(n).padStart(2, "0");
export function detail(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
function message(body: { detail?: unknown }, status: number) {
  return typeof body.detail === "string"
    ? body.detail
    : Array.isArray(body.detail)
      ? body.detail
          .map((x) => String(x.loc?.at(-1) ?? "字段") + " " + x.msg)
          .join("，")
      : "请求失败（" + status + "）";
}
export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const res = await fetch(apiRoot + path, {
    method,
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      "X-Reel-Request": "studio",
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => {
    throw new Error("本机服务暂时无法连接。请检查启动窗口，连接恢复后再试。");
  });
  const data = await res.json().catch(() => {
    throw new Error("服务返回异常（" + res.status + "），请稍后重试。");
  });
  if (!res.ok) throw new ApiError(res.status, message(data, res.status));
  return data;
}
export function upload<T>(
  path: string,
  form: FormData,
  progress?: (n: number) => void,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const req = new XMLHttpRequest();
    req.open("POST", apiRoot + path);
    req.setRequestHeader("X-Reel-Request", "studio");
    req.upload.onprogress = (e) => {
      if (e.lengthComputable)
        progress?.(Math.round((100 * e.loaded) / e.total));
    };
    req.onload = () => {
      try {
        const body = JSON.parse(req.responseText);
        if (req.status >= 200 && req.status < 300) resolve(body);
        else reject(new Error(message(body, req.status)));
      } catch {
        reject(new Error("上传响应异常，请检查本地服务。"));
      }
    };
    req.onerror = () => reject(new Error("上传中断，请重试。"));
    req.send(form);
  });
}
// A lightweight script check, shared in behaviour with providers.validate_translation.
// Single names and abbreviations can legitimately appear inside a Japanese script.
const foreignPhrases = new Set([
  "hello",
  "thank you",
  "thank you very much",
  "thanks",
  "goodbye",
  "good morning",
  "good night",
  "how are you",
  "i love you",
  "please wait",
  "no problem",
  "hola",
  "muchas gracias",
  "gracias",
  "buenos días",
  "buenas noches",
  "cómo estás",
  "obrigada",
  "obrigado",
  "bom dia",
  "boa noite",
  "merci",
  "bonjour",
]);
export function suspectTranslations(cues: Cue[], locale: string) {
  const indices = new Set<number>();
  if (locale !== "ja-JP") return indices;
  const japanese = /[ぁ-ゖァ-ヺ一-鿿々ｦ-ﾟ]/;
  const hasJapanese = cues.some((c) => japanese.test(c.target));
  cues.forEach(({ target }, index) => {
    if (japanese.test(target)) return;
    const terms = target.toLowerCase().match(/[a-zà-ÿ]+/g) ?? [];
    if (
      (terms.length &&
        (!hasJapanese ||
          terms.length >= 4 ||
          foreignPhrases.has(terms.join(" ")))) ||
      /[가-힣А-Яа-я]/.test(target)
    )
      indices.add(index);
  });
  return indices;
}
export function suspectTranslation(cues: Cue[], locale: string): number {
  return suspectTranslations(cues, locale).values().next().value ?? -1;
}
export function parseSubs(raw: string, lang: string): Cue[] {
  const blocks = raw
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .trim()
    .split(/\n[ \t]*\n(?:[ \t]*\n)*/);
  const vtt = /^WEBVTT(?:[ \t\n]|$)/.test(blocks[0]);
  const srtEntities: Record<string, string> = {
    "&amp;": "&",
    "&lt;": "<",
    "&gt;": ">",
  };
  const times =
    /^((?:\d{2,}:)?[0-5]\d:[0-5]\d[.,]\d{3})[ \t]*-->[ \t]*((?:\d{2,}:)?[0-5]\d:[0-5]\d[.,]\d{3})(?:[ \t]+.*)?$/;
  const stamp = (s: string) =>
    Math.round(
      s
        .replace(",", ".")
        .split(":")
        .reduce((total, part) => total * 60 + Number(part), 0) * 1000,
    );
  const cues: Cue[] = [];
  if (vtt && blocks[0].includes("-->"))
    throw Error("WEBVTT 文件头后需要留一个空行，再写第一段字幕。");
  // Some SRT tools omit the blank line between numbered entries. A second
  // timestamp must never disappear into a line of dialogue. Only consume a
  // numeric cue ID when it follows the previous ID and leaves text behind.
  function* entries() {
    for (const block of vtt ? blocks.slice(1) : blocks) {
      const lines = block.split("\n");
      if (vtt) {
        yield lines;
        continue;
      }
      let start = 0,
        clock = -1;
      for (const [index, rawLine] of lines.entries()) {
        if (!rawLine.includes("-->")) continue;
        const line = rawLine.trim();
        if (!times.test(line)) {
          if (clock >= 0 && /^\d+:\d+/.test(line))
            throw Error(
              "第 " +
                (cues.length + 2) +
                " 段时间码格式无效，请核对起止时间和空行。",
            );
          continue;
        }
        if (clock >= 0) {
          const possible = lines[index - 1].trim();
          let end = index;
          if (index > clock + 2 && /^\d+$/.test(possible)) {
            const prior = lines[start].trim();
            if (
              clock === start + 1 &&
              /^\d+$/.test(prior) &&
              Number(possible) === Number(prior) + 1
            )
              end--;
            else
              throw Error(
                "第 " +
                  (cues.length + 2) +
                  " 段前缺少空行，无法区分字幕序号和数字对白。",
              );
          }
          yield lines.slice(start, end);
          start = end;
        }
        clock = index;
      }
      yield lines.slice(start);
    }
  }
  for (const lines of entries()) {
    if (
      vtt &&
      (/^NOTE(?:[ \t]|$)/.test(lines[0]) ||
        (/^(STYLE|REGION)[ \t]*$/.test(lines[0]) && !lines[1]?.includes("-->")))
    )
      continue;
    const i = lines[0].includes("-->") ? 0 : 1;
    if (!lines[i]?.includes("-->"))
      throw new Error("无法识别第 " + (cues.length + 1) + " 段的字幕时间行。");
    const m = lines[i].trim().match(times);
    if (
      !m ||
      (vtt &&
        (m[1].includes(",") ||
          m[2].includes(",") ||
          !/[ \t]-->[ \t]/.test(lines[i])))
    )
      throw new Error("第 " + (cues.length + 1) + " 段时间码格式无效。");
    if (vtt && lines.slice(i + 1).some((line) => line.includes("-->")))
      throw Error(
        "第 " +
          (cues.length + 1) +
          " 段文字中出现时间行。请在相邻的 VTT 字幕间留一个空行。",
      );
    const start = stamp(m[1]),
      end = stamp(m[2]);
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      end <= start
    )
      throw new Error("字幕结束时间必须晚于开始时间，且时间码须有效。");
    const payload = lines.slice(i + 1).join("\n");
    const text = vtt
      ? (new VTTCue(start / 1000, end / 1000, payload).getCueAsHTML()
          .textContent ?? "")
      : payload
          .replace(/<\/?(?:b|i|u|s|font)(?:\s[^>]*)?>/gi, "")
          .replace(/&(?:amp|lt|gt);/g, (entity) => srtEntities[entity]);
    if (!text.trim())
      throw new Error("第 " + (cues.length + 1) + " 段字幕缺少文字。");
    if (text.trim().length > 1000)
      throw new Error(
        "第 " + (cues.length + 1) + " 段超过 1,000 个字符，请按句拆分。",
      );
    cues.push({
      key: "s" + (cues.length + 1),
      start,
      end,
      speaker: "",
      lang,
      source: text,
      target: "",
    });
  }
  if (!cues.length) throw new Error("未读到有效字幕。");
  return cues;
}
