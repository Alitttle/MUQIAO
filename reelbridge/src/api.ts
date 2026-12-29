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
export type Metadata = {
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
  detection: {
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
  result: Record<string, unknown>;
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
  context_mt?: boolean;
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
  backgrounds: { id: string; project: string; name: string }[];
};
export type Config = {
  email_verified: boolean;
  members: Person[];
  database: string;
  asr: boolean;
  translation: string[];
  ollama: string;
  neural: string[];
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
  });
  const data = await res.json();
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
export function suspectTranslation(cues: Cue[], locale: string): number {
  if (locale !== "ja-JP") return -1;
  const japanese = /[ぁ-ゖァ-ヺ一-鿿々ｦ-ﾟ]/;
  const hasJapanese = cues.some((c) => japanese.test(c.target));
  return cues.findIndex(
    ({ target }) =>
      !japanese.test(target) &&
      /[A-Za-zÀ-ÿ]/.test(target) &&
      (!hasJapanese || (target.match(/[A-Za-zÀ-ÿ]+/g) || []).length >= 4),
  );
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
    /^((?:\d{2,}:)?[0-5]\d:[0-5]\d[.,]\d{3})[ \t]+-->[ \t]+((?:\d{2,}:)?[0-5]\d:[0-5]\d[.,]\d{3})(?:[ \t]+.*)?$/;
  const stamp = (s: string) =>
    Math.round(
      s
        .replace(",", ".")
        .split(":")
        .reduce((total, part) => total * 60 + Number(part), 0) * 1000,
    );
  const cues: Cue[] = [];
  for (const block of vtt ? blocks.slice(1) : blocks) {
    const lines = block.split("\n");
    if (
      vtt &&
      (/^NOTE(?:[ \t]|$)/.test(lines[0]) ||
        (/^(STYLE|REGION)[ \t]*$/.test(lines[0]) && !lines[1]?.includes("-->")))
    )
      continue;
    const i = lines[0].includes("-->") ? 0 : 1;
    if (!lines[i]?.includes("-->")) throw new Error("无法识别字幕时间行。");
    const m = lines[i].trim().match(times);
    if (!m || (vtt && (m[1].includes(",") || m[2].includes(","))))
      throw new Error("时间码格式无效。");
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
    if (!text.trim()) throw new Error("字幕片段缺少文字。");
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
