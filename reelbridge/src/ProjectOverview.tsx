import { useEffect, useState } from "react";
import {
  Activity,
  ArrowUpRight,
  ChevronRight,
  FileVideo,
  Search,
} from "lucide-react";
import {
  api,
  detail,
  duration,
  epLabel,
  fileUrl,
  langs,
  time,
  type Episode,
  type Loc,
  type Project,
  type StudioData,
  type Workspace,
} from "./api";
import { Empty, Loading, Problem } from "./ui";

export function Totals({ w }: { w: Workspace }) {
  const rows = [
    ["项目总数", w.projects.length],
    ["剧集总数", w.episodes.length],
    [
      "目标市场",
      new Set(
        w.projects.flatMap((p) => p.locales.map((l) => w.markets[l] || l)),
      ).size,
    ],
    ["本地化版本", w.localizations.length],
    ["待审成片", w.media.filter((m) => m.review === "pending").length],
  ];
  return (
    <dl className="rb-totals" aria-label="工作区统计">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
export function ProjectPulse({
  w,
  go,
}: {
  w: Workspace;
  go: (k: string) => void;
}) {
  const events = w.audit.slice(0, 3);
  return (
    <section className="rb-pulse">
      <div className="rb-panel-heading">
        <h2>工作区动态</h2>
        <button
          className="icon"
          aria-label="查看全部操作记录"
          onClick={() => go("audit")}
        >
          <ArrowUpRight size={16} />
        </button>
      </div>
      {events.length ? (
        <ol>
          {events.map((e) => (
            <li key={e.id}>
              <span className="pulse-dot" />
              <div>
                <strong>{e.action}</strong>
                <small>
                  {e.actor} · {time(e.created)}
                </small>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="muted">后续的制作和审核操作会按时间出现在这里。</p>
      )}
      <button className="pulse-link" onClick={() => go("tasks")}>
        <Activity size={15} />
        查看制作任务
        <ChevronRight size={14} />
      </button>
    </section>
  );
}
export function projectActivity(w: Workspace, p: Project) {
  const episodes = w.episodes.filter((e) => e.project === p.id);
  const ids = new Set(episodes.map((e) => e.id));
  const locs = new Set(
    w.localizations.filter((l) => ids.has(l.episode)).map((l) => l.id),
  );
  const media = w.media.filter((m) => locs.has(m.loc)),
    masters = new Set(media.map((m) => m.id));
  const jobs = w.jobs.filter((j) => ids.has(j.episode));
  const pubs = w.publications.filter((post) => masters.has(post.media));
  const resources = new Set([
    p.id,
    ...ids,
    ...locs,
    ...masters,
    ...jobs.map((j) => j.id),
    ...pubs.map((x) => x.id),
  ]);
  const latest = w.audit.find((a) => resources.has(a.resource));
  return {
    pending:
      jobs.filter((j) => ["queued", "running"].includes(j.state)).length +
      media.filter((m) => m.review === "pending").length,
    latest:
      latest?.created ??
      Math.max(
        p.created,
        ...jobs.map((j) => j.created),
        ...media.map((m) => m.created),
        ...pubs.map((post) => post.created),
      ),
  };
}
export function ProjectShelf({
  w,
  projects,
  selected,
  choose,
}: {
  w: Workspace;
  projects: Project[];
  selected: string;
  choose: (id: string) => void;
}) {
  if (projects.length < 2) return null;
  return (
    <details className="rb-project-shelf">
      <summary>
        浏览项目 <small>{projects.length}</small>
      </summary>
      <div>
        {projects.map((p) => {
          const episodes = w.episodes.filter((e) => e.project === p.id),
            ids = new Set(episodes.map((e) => e.id));
          const locs = w.localizations.filter((l) => ids.has(l.episode)),
            completed = locs.filter((l) => l.stage === "成片已通过").length;
          const poster = episodes.find((e) => e.poster)?.poster,
            activity = projectActivity(w, p);
          return (
            <button
              key={p.id}
              aria-pressed={selected === p.id}
              onClick={() => choose(p.id)}
            >
              {poster ? (
                <img src={fileUrl(poster)} alt="" />
              ) : (
                <FileVideo size={32} />
              )}
              <span>
                <strong>{p.name}</strong>
                <small>{p.context || "尚未填写项目简介"}</small>
                <small>
                  {episodes.length} 集 ·{" "}
                  {p.locales.map((l) => w.markets[l] || l).join("、")}
                </small>
                <small>
                  已审 {completed}/{locs.length} · 待办 {activity.pending} ·{" "}
                  {time(activity.latest)}
                </small>
              </span>
            </button>
          );
        })}
      </div>
    </details>
  );
}
export function AssetList({
  w,
  episodes,
  go,
  initial,
}: {
  w: Workspace;
  episodes: Episode[];
  go: (r: string) => void;
  initial?: string;
}) {
  const [filter, setFilter] = useState("");
  const rows = episodes.filter((e) =>
    (e.title + " " + e.filename + " " + epLabel(e.number))
      .toLowerCase()
      .includes(filter.trim().toLowerCase()),
  );
  return (
    <section className="rb-card rb-library">
      <div className="rb-panel-heading">
        <h2>原始媒体</h2>
        <label className="rb-filter">
          <Search size={15} />
          <input
            type="search"
            aria-label="搜索素材"
            placeholder="搜索剧集或文件名"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </label>
      </div>
      {rows.map((e) => {
        const loc = w.localizations.find((l) => l.episode === e.id);
        return (
          <details key={e.id} open={initial === e.id || undefined}>
            <summary>
              {e.poster ? (
                <img src={fileUrl(e.poster)} alt="" />
              ) : (
                <FileVideo />
              )}
              <span>
                <strong>{e.title}</strong>
                <small>
                  {epLabel(e.number)} · {e.filename}
                </small>
              </span>
              <span className="asset-duration">
                {duration(e.meta.duration)}
              </span>
              <ChevronRight size={16} />
            </summary>
            <div className="asset-detail">
              <video
                controls
                preload="none"
                poster={e.poster ? fileUrl(e.poster) : undefined}
                src={fileUrl(e.original)}
                aria-label={e.title + "原片"}
              />
              <div>
                <h3>{e.filename}</h3>
                <p>
                  {[
                    e.meta.width && e.meta.height
                      ? e.meta.width + " × " + e.meta.height
                      : null,
                    e.meta.video_codec,
                    langs[e.source] || e.source,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <p>
                  {(e.bytes / 1024 / 1024).toFixed(1)} MiB ·{" "}
                  {e.state === "ready"
                    ? "媒体已就绪"
                    : e.state === "failed"
                      ? "检测失败"
                      : "检测中"}
                </p>
                <div className="actions">
                  <a href={fileUrl(e.original, true)}>下载原片</a>
                  {loc && (
                    <button onClick={() => go("studio/" + loc.id + "/text")}>
                      进入制作
                    </button>
                  )}
                </div>
              </div>
            </div>
          </details>
        );
      })}
      {!rows.length && (
        <Empty>
          {episodes.length
            ? "没有匹配的素材。"
            : "上传剧集后可在这里预览原片和媒体信息。"}
        </Empty>
      )}
    </section>
  );
}

function ProductionPath({
  w,
  episode,
  loc,
  go,
}: {
  w: Workspace;
  episode: Episode;
  loc: Loc;
  go: (r: string) => void;
}) {
  const [data, setData] = useState<StudioData | null>(null),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    let current = true;
    setError("");
    api<StudioData>("/localizations/" + loc.id)
      .then((d) => {
        if (current) setData(d);
      })
      .catch((e) => {
        if (current) setError(detail(e));
      });
    return () => {
      current = false;
    };
  }, [loc.id, loc.version, loc.stage, retry, w.jobs, w.media]);
  if (error)
    return (
      <>
        <Problem text={error} />
        <button onClick={() => setRetry((n) => n + 1)}>重新读取流程</button>
      </>
    );
  if (!data) return <Loading />;
  const rev = data.revision,
    master = w.media.find((m) => m.loc === loc.id && m.revision === rev?.id);
  const posts = w.publications.filter((p) => p.media === master?.id);
  const jobs = w.jobs.filter(
    (j) =>
      (j.loc === loc.id &&
        (!["render", "tts"].includes(j.kind) || j.base === rev?.id)) ||
      (!j.loc && j.episode === episode.id),
  );
  const stage = (kind: string, fallback: string) => {
    const job = jobs.find((j) => j.kind === kind);
    return job?.state === "running"
      ? "处理中"
      : job?.state === "queued"
        ? "已排队"
        : job?.state === "failed"
          ? "任务失败"
          : fallback;
  };
  const approved = new Set(
    data.takes.filter((t) => t.approved).map((t) => t.cue),
  );
  const rows = [
    [
      "导入原片",
      episode.original ? "已导入" : "未开始",
      "assets/" + episode.id,
    ],
    [
      "检测音轨与字幕轨",
      stage(
        "inspect",
        episode.state === "ready"
          ? "已检测"
          : episode.state === "failed"
            ? "检测失败"
            : "未开始",
      ),
      "assets/" + episode.id,
    ],
    [
      "生成或载入转录",
      stage("asr", data.transcript.length ? "已有原稿" : "未开始"),
      "text",
    ],
    [
      "翻译与本地化",
      stage(
        "translate",
        rev?.review === "changes"
          ? "要求修改"
          : rev?.review === "approved"
            ? "已批准"
            : rev?.segments.some((c) => c.target)
              ? "待审核"
              : "待翻译",
      ),
      "text",
    ],
    [
      "生成或导入配音",
      stage(
        "tts",
        data.takes.length
          ? rev?.segments.every((c) => approved.has(c.key))
            ? "已审齐"
            : "待审校"
          : "未开始",
      ),
      "voice",
    ],
    [
      "数字人口型同步",
      master?.manifest.qc.lip_sync
        ? master.manifest.qc.lip_sync.frames
          ? "已处理 " + master.manifest.qc.lip_sync.segments + " 句"
          : "保留原画"
        : w.lip_sync?.available
          ? "可选"
          : "未启用",
      "voice",
    ],
    [
      "校对字幕与音轨",
      rev
        ? rev.review === "changes"
          ? "要求修改"
          : rev.review === "approved"
            ? "字幕已批准"
            : "字幕待校对"
        : "未开始",
      "text",
    ],
    [
      "成片审核与质检",
      stage(
        "render",
        master
          ? {
              approved: "已批准",
              pending: "待审核",
              changes: "要求修改",
              rejected: "已拒绝",
            }[master.review] || master.review
          : "未提交",
      ),
      master ? "review/" + master.id : "make",
    ],
    [
      "导出本地化版本",
      master?.review === "approved" ? "可交付" : "待成片批准",
      "delivery",
    ],
    ["适配渠道物料", posts.length ? "已准备" : "未开始", "publish"],
    [
      "安排人工发布",
      posts.some((p) => p.status === "published")
        ? "已有回执"
        : posts.some((p) => p.scheduled_at)
          ? "已排期"
          : "待排期",
      "calendar",
    ],
    [
      "跟踪发行表现",
      posts.length ? "可查看任务统计" : "待发布记录",
      "analytics",
    ],
  ];
  return (
    <ol className="rb-workflow">
      {rows.map(([label, state, route], i) => (
        <li key={label}>
          <button
            onClick={() =>
              go(
                ["text", "voice", "make"].includes(route)
                  ? "studio/" + loc.id + "/" + route
                  : route,
              )
            }
          >
            <span>{String(i + 1).padStart(2, "0")}</span>
            <div>
              <strong>{label}</strong>
              <small>{state}</small>
            </div>
            <ChevronRight size={13} />
          </button>
        </li>
      ))}
    </ol>
  );
}
export function VersionWorkflow({
  w,
  p,
  episodes,
  go,
}: {
  w: Workspace;
  p: Project;
  episodes: Episode[];
  go: (r: string) => void;
}) {
  const [selected, setSelected] = useState("");
  const locs = w.localizations.filter((l) =>
    episodes.some((e) => e.id === l.episode),
  );
  const loc = locs.find((l) => l.id === selected) || locs[0],
    episode = episodes.find((e) => e.id === loc?.episode);
  return (
    <section className="rb-card workflow-card">
      <div className="rb-panel-heading">
        <h2>版本制作流程</h2>
        {loc && (
          <select
            aria-label="选择流程版本"
            value={loc.id}
            onChange={(e) => setSelected(e.target.value)}
          >
            {locs.map((l) => (
              <option key={l.id} value={l.id}>
                {epLabel(episodes.find((e) => e.id === l.episode)!.number)} ·{" "}
                {w.markets[l.locale]} · {l.locale}
              </option>
            ))}
          </select>
        )}
      </div>
      {loc && episode ? (
        <ProductionPath
          key={p.id + loc.id}
          w={w}
          episode={episode}
          loc={loc}
          go={go}
        />
      ) : (
        <Empty>为项目上传剧集后可追踪每个市场版本。</Empty>
      )}
    </section>
  );
}
