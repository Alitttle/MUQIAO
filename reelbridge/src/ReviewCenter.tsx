import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronRight,
  Clock3,
  Download,
  FileVideo,
  ListChecks,
  MessageSquarePlus,
  Search,
  SplitSquareHorizontal,
  Subtitles,
} from "lucide-react";
import {
  api,
  apiRoot,
  detail,
  duration,
  epLabel,
  fileUrl,
  langs,
  states,
  time,
  type Master,
  type Workspace,
} from "./api";
import {
  Badge,
  Empty,
  Field,
  Loading,
  Problem,
  Title,
  useAction,
  type Navigate,
  type Notify,
} from "./ui";
import "./review-center.css";

type Props = {
  w: Workspace;
  refresh: () => Promise<void>;
  go: Navigate;
  notify: Notify;
  initialMedia?: string;
};
type Note = {
  id: string;
  at_ms: number;
  text: string;
  author: string;
  created: number;
  category: string;
  resolved_at: number | null;
  resolved_by: string | null;
};
const categories: Record<string, string> = {
  comment: "评论",
  subtitle: "字幕问题",
  audio: "配音问题",
  picture: "画面问题",
};

function describe(w: Workspace, m: Master) {
  const loc = w.localizations.find((x) => x.id === m.loc)!;
  const ep = w.episodes.find((x) => x.id === loc.episode)!;
  const project = w.projects.find((x) => x.id === ep.project)!;
  return {
    loc,
    ep,
    project,
    label: [
      project.name,
      epLabel(ep.number),
      ep.title,
      w.markets[loc.locale],
      loc.locale,
      "V" + m.number,
    ].join(" · "),
  };
}
function revisionFile(id: string, format: string) {
  return (
    apiRoot +
    "/revisions/" +
    encodeURIComponent(id) +
    "/export?format=" +
    format
  );
}
function stamp(ms: number) {
  return duration(ms) + "." + String(Math.floor((ms % 1000) / 100));
}
function MediaSearch({
  query,
  set,
}: {
  query: string;
  set: (s: string) => void;
}) {
  return (
    <label className="rc-search">
      <Search size={16} />
      <input
        type="search"
        aria-label="搜索项目、剧集或语言"
        placeholder="搜索项目、剧集或语言"
        value={query}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );
}

export function Review({ w, refresh, go, notify, initialMedia }: Props) {
  const [filter, setFilter] = useState(initialMedia ? "all" : "pending");
  const [selected, select] = useState(initialMedia || "");
  const [query, search] = useState("");
  useEffect(() => {
    if (initialMedia) {
      select(initialMedia);
      setFilter("all");
      search("");
    }
  }, [initialMedia]);
  const list = w.media.filter(
    (m) =>
      (filter === "all" || m.review === filter) &&
      describe(w, m).label.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const current = list.find((m) => m.id === selected) ?? list[0];
  function pickHistory(id: string) {
    setFilter("all");
    search("");
    select(id);
  }
  return (
    <div className="rc-page">
      <Title
        title="成片审核"
        sub="按成片版本核对画面、字幕与配音，记录时间点和审核结论。"
      />
      <div className="rc-tools">
        <MediaSearch query={query} set={search} />
        <label>
          审核状态{" "}
          <select value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="pending">待审核</option>
            <option value="all">全部成片</option>
            <option value="approved">已通过</option>
            <option value="changes">要求修改</option>
            <option value="rejected">已拒绝</option>
          </select>
        </label>
        <small>{list.length} 个版本</small>
      </div>
      {current ? (
        <div className="rc-layout">
          <aside className="rc-queue">
            <h2>版本队列</h2>
            <div className="rc-queue-items">
              {list.map((item) => {
                const { ep, loc, project } = describe(w, item);
                return (
                  <button
                    key={item.id}
                    className={
                      "rc-item" + (current.id === item.id ? " selected" : "")
                    }
                    aria-pressed={current.id === item.id}
                    onClick={() => select(item.id)}
                  >
                    {ep.poster ? (
                      <img src={fileUrl(ep.poster)} alt="" />
                    ) : (
                      <FileVideo size={22} />
                    )}
                    <span>
                      <small>
                        {project.name} · {epLabel(ep.number)}
                      </small>
                      <strong>{ep.title}</strong>
                      <small>
                        {loc.locale} · V{item.number} · {states[item.review]}
                      </small>
                    </span>
                  </button>
                );
              })}
            </div>
          </aside>
          <ReviewWorkspace
            key={current.id}
            w={w}
            m={current}
            refresh={refresh}
            go={go}
            notify={notify}
            pick={pickHistory}
          />
        </div>
      ) : (
        <div className="rc-empty">
          <FileVideo aria-hidden="true" size={30} />
          <Empty>
            此状态下暂无成片。
            {query
              ? "请调整搜索条件。"
              : "完成字幕和配音审核后，在制作台提交「合成审核片」。"}
          </Empty>
          {w.media.length > 0 && (filter !== "all" || query) ? (
            <button
              onClick={() => {
                setFilter("all");
                search("");
              }}
            >
              查看全部成片
            </button>
          ) : (
            !w.media.length && (
              <button onClick={() => go("projects")}>前往项目工作台</button>
            )
          )}
        </div>
      )}
    </div>
  );
}

function ReviewWorkspace({
  w,
  m,
  refresh,
  notify,
  go,
  pick,
}: Props & { m: Master; pick: (id: string) => void }) {
  const { ep, loc, project } = describe(w, m);
  const versions = w.media
    .filter((v) => v.loc === m.loc)
    .sort((a, b) => b.number - a.number);
  const others = versions.filter((v) => v.id !== m.id);
  const qc = m.manifest.qc;
  const player = useRef<HTMLVideoElement>(null),
    comparison = useRef<HTMLVideoElement>(null);
  const [compare, setCompare] = useState("");
  const other = others.find((v) => v.id === compare);
  const [position, setPosition] = useState(0),
    [length, setLength] = useState(qc.duration || 0);
  const [comment, setComment] = useState("");
  const [notes, setNotes] = useState<Note[] | null>(null),
    [fetchError, setError] = useState(""),
    [reload, reloadNotes] = useState(0);
  const [point, mark] = useState<number | null>(null),
    [text, setText] = useState(""),
    [category, setCategory] = useState("comment");
  const [onlyIssues, showIssues] = useState(false);
  const { run, pending } = useAction(refresh, notify);
  const canWrite =
    ["Owner", "Reviewer"].includes(w.user.role) && !project.archived;
  const url = "/media/" + m.id + "/notes";
  useEffect(() => {
    let live = true,
      seq = 0;
    async function load() {
      const req = ++seq;
      try {
        const data = await api<Note[]>(url);
        if (live && seq === req) {
          setNotes(data);
          setError("");
        }
      } catch (e) {
        if (live && seq === req) setError(detail(e));
      }
    }
    void load();
    const sync = () => {
      if (!document.hidden) void load();
    };
    const timer = window.setInterval(sync, 8000);
    window.addEventListener("focus", sync);
    return () => {
      live = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", sync);
    };
  }, [url, reload]);
  function seek(ms: number) {
    const next = Math.min(length, Math.max(0, ms));
    if (player.current) player.current.currentTime = next / 1000;
    if (comparison.current) comparison.current.currentTime = next / 1000;
    setPosition(next);
  }
  function syncCompare(play: boolean) {
    const a = player.current,
      b = comparison.current;
    if (!a || !b || b.readyState === 0) return;
    b.playbackRate = a.playbackRate;
    b.currentTime = Math.min(
      a.currentTime,
      Number.isFinite(b.duration) ? b.duration : a.currentTime,
    );
    if (play) void b.play().catch(() => {});
    else b.pause();
  }
  async function decide(decision: string) {
    await run(
      () => api("/media/" + m.id + "/review", "POST", { decision, comment }),
      "成片审核结论已保存。",
    );
  }
  async function addNote() {
    if (point === null || !text.trim()) return;
    await run(async () => {
      await api(url, "POST", { at_ms: point, category, text: text.trim() });
      mark(null);
      setText("");
      reloadNotes((n) => n + 1);
    }, "时间点批注已保存。");
  }
  async function resolve(id: string) {
    if (
      await run(
        () => api(url + "/" + id + "/resolve", "POST"),
        "质量问题已标记为已解决。",
      )
    )
      reloadNotes((n) => n + 1);
  }
  return (
    <>
      <section className="rc-view">
        <header className="rc-heading">
          <div>
            <small>
              {project.name} / {epLabel(ep.number)}
            </small>
            <h2>
              {ep.title} <span>V{m.number}</span>
            </h2>
          </div>
          <Badge value={m.review} />
        </header>
        <div className={"rc-screen" + (other ? " comparing" : "")}>
          <div>
            <video
              key={m.asset}
              ref={player}
              aria-label="审核成片"
              controls
              playsInline
              preload="metadata"
              src={fileUrl(m.asset)}
              onLoadedMetadata={(e) => {
                const d = e.currentTarget.duration;
                if (Number.isFinite(d)) setLength(Math.round(d * 1000));
              }}
              onTimeUpdate={(e) => {
                const primary = e.currentTarget,
                  reference = comparison.current;
                setPosition(Math.round(primary.currentTime * 1000));
                if (
                  reference &&
                  reference.readyState > 1 &&
                  !reference.seeking &&
                  Math.abs(primary.currentTime - reference.currentTime) > 0.35
                ) {
                  syncCompare(!primary.paused);
                }
              }}
              onSeeking={() => syncCompare(!(player.current?.paused ?? true))}
              onPlaying={() => syncCompare(true)}
              onRateChange={() =>
                syncCompare(!(player.current?.paused ?? true))
              }
              onWaiting={() => comparison.current?.pause()}
              onPause={() => syncCompare(false)}
            />
            {other && <small>当前成片 · V{m.number}</small>}
          </div>
          {other && (
            <div>
              <video
                key={other.id}
                ref={comparison}
                aria-label="对照成片"
                muted
                playsInline
                preload="auto"
                src={fileUrl(other.asset)}
                onLoadedMetadata={() =>
                  syncCompare(!(player.current?.paused ?? true))
                }
              />
              <small>静音对照 · V{other.number}</small>
            </div>
          )}
        </div>
        <div className="rc-timeline">
          <div className="rc-line-label">
            <span>
              <Clock3 size={14} />
              审核时间轴
            </span>
            <b>
              {stamp(position)} <small>/ {duration(length)}</small>
            </b>
          </div>
          <input
            aria-label="审核时间轴"
            type="range"
            min="0"
            max={length || 1}
            step="1"
            value={Math.min(position, length)}
            disabled={!length}
            onChange={(e) => seek(Number(e.target.value))}
          />
          {!!notes?.length && length > 0 && (
            <div className="rc-markers">
              {notes.map((n) => (
                <button
                  key={n.id}
                  aria-label={"跳到 " + stamp(n.at_ms) + " " + n.text}
                  title={stamp(n.at_ms) + " " + n.text}
                  style={{ left: Math.min(n.at_ms / length, 1) * 100 + "%" }}
                  onClick={() => seek(n.at_ms)}
                />
              ))}
            </div>
          )}
          <div className="rc-versions">
            <label>
              成片版本{" "}
              <select
                aria-label="成片版本"
                value={m.id}
                onChange={(e) => pick(e.target.value)}
              >
                {versions.map((v) => (
                  <option key={v.id} value={v.id}>
                    V{v.number} · {states[v.review]}
                  </option>
                ))}
              </select>
            </label>
            {others.length > 0 && (
              <label>
                <SplitSquareHorizontal size={15} /> 对照{" "}
                <select
                  aria-label="历史对照版本"
                  value={compare}
                  onChange={(e) => setCompare(e.target.value)}
                >
                  <option value="">关闭对照</option>
                  {others.map((v) => (
                    <option key={v.id} value={v.id}>
                      V{v.number} · {states[v.review]}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </div>
        <details className="rc-specs">
          <summary>制作与质量信息</summary>
          <dl>
            <dt>目标市场 / 语言</dt>
            <dd>
              {w.markets[loc.locale]} / {langs[loc.locale]} · {loc.locale}
            </dd>
            <dt>画面</dt>
            <dd>
              {qc.width} × {qc.height} · {qc.fps} fps
            </dd>
            <dt>编码</dt>
            <dd>
              {qc.video_codec} / {qc.audio_codecs?.join(", ")}
            </dd>
            <dt>抽帧检测</dt>
            <dd>{qc.frame_decoded ? "已通过" : "待检测"}</dd>
            <dt>字幕与配音</dt>
            <dd>
              字幕 V{m.manifest.subtitle_version} ·{" "}
              {Object.keys(m.manifest.takes).length} 条配音 ·{" "}
              {m.manifest.background ? "含独立背景音" : "整轨替换"}
            </dd>
          </dl>
        </details>
        <div className="rc-foot">
          <a href={fileUrl(m.asset, true)}>
            <Download size={15} />
            下载此版本
          </a>
          <button onClick={() => go("studio/" + m.loc + "/make")}>
            查看制作台 <ChevronRight size={14} />
          </button>
        </div>
      </section>
      <aside className="rc-comments">
        <header>
          <h2>时间点批注</h2>
          {notes && <small>{notes.length} 条</small>}
        </header>
        <div className="rc-tabs">
          <button aria-pressed={!onlyIssues} onClick={() => showIssues(false)}>
            全部批注
          </button>
          <button aria-pressed={onlyIssues} onClick={() => showIssues(true)}>
            未解决问题
            {notes
              ? " · " +
                notes.filter((n) => n.category !== "comment" && !n.resolved_at)
                  .length
              : ""}
          </button>
        </div>
        {fetchError && (
          <>
            <Problem text={fetchError} />
            <button onClick={() => reloadNotes((n) => n + 1)}>
              重新读取批注
            </button>
          </>
        )}
        {!notes && !fetchError && <Loading />}
        {notes && (
          <div className="rc-note-list">
            {notes
              .filter(
                (n) =>
                  !onlyIssues || (n.category !== "comment" && !n.resolved_at),
              )
              .map((n) => (
                <article key={n.id}>
                  <div>
                    <button className="rc-time" onClick={() => seek(n.at_ms)}>
                      {stamp(n.at_ms)}
                    </button>
                    <strong>{n.author}</strong>
                  </div>
                  <p>{n.text}</p>
                  <small>
                    {categories[n.category]} · {time(n.created)}
                  </small>
                  {n.category !== "comment" &&
                    (n.resolved_at ? (
                      <small className="rc-resolved">
                        已解决 · {n.resolved_by}
                      </small>
                    ) : (
                      canWrite && (
                        <button
                          className="rc-resolve"
                          disabled={pending}
                          onClick={() => resolve(n.id)}
                        >
                          标记已解决
                        </button>
                      )
                    ))}
                </article>
              ))}
            {!notes.some(
              (n) =>
                !onlyIssues || (n.category !== "comment" && !n.resolved_at),
            ) && (
              <p className="rc-quiet">
                {onlyIssues
                  ? "当前版本没有未解决的质量问题。"
                  : "当前版本还没有时间点批注。"}
              </p>
            )}
          </div>
        )}
        {canWrite &&
          (point === null ? (
            <button
              className="rc-note-trigger"
              onClick={() => {
                player.current?.pause();
                mark(
                  Math.min(
                    Math.round((player.current?.currentTime ?? 0) * 1000),
                    length,
                  ),
                );
                setCategory("comment");
              }}
            >
              <MessageSquarePlus size={15} />
              添加时间点批注
            </button>
          ) : (
            <form
              className="rc-note-form"
              onSubmit={(e) => {
                e.preventDefault();
                void addNote();
              }}
            >
              <div className="rc-line-label">
                <strong>{stamp(point)}</strong>
                <select
                  aria-label="批注类别"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  {Object.entries(categories).map(([key, value]) => (
                    <option key={key} value={key}>
                      {value}
                    </option>
                  ))}
                </select>
              </div>
              <textarea
                autoFocus
                aria-label="时间点批注内容"
                maxLength={2000}
                rows={3}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              <div className="actions">
                <button className="primary" disabled={pending || !text.trim()}>
                  保存批注
                </button>
                <button
                  type="button"
                  onClick={() => {
                    mark(null);
                    setText("");
                  }}
                >
                  取消
                </button>
              </div>
            </form>
          ))}
        <div className="rc-decision">
          <h2>审核结论</h2>
          {m.comment && <p className="rc-conclusion">{m.comment}</p>}
          {canWrite && m.review === "pending" ? (
            <>
              <Field label="审核意见，可注明时间点">
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="填写通过或返工意见"
                />
              </Field>
              <div className="actions">
                <button
                  className="primary"
                  disabled={pending}
                  onClick={() => decide("approved")}
                >
                  <Check size={15} />
                  通过成片
                </button>
                <button
                  disabled={pending || !comment.trim()}
                  onClick={() => decide("changes")}
                >
                  要求修改
                </button>
                <button
                  disabled={pending || !comment.trim()}
                  onClick={() => decide("rejected")}
                >
                  拒绝
                </button>
              </div>
            </>
          ) : (
            <p className="rc-quiet">
              {states[m.review]}
              {project.archived ? " · 项目已归档" : ""}
            </p>
          )}
        </div>
      </aside>
    </>
  );
}

export function Delivery({ w, go }: Props) {
  const [query, search] = useState(""),
    [market, setMarket] = useState("");
  const approved = w.media.filter((m) => m.review === "approved");
  const list = approved.filter((m) => {
    const info = describe(w, m);
    return (
      (!market || market === info.loc.locale) &&
      info.label.toLowerCase().includes(query.trim().toLowerCase())
    );
  });
  return (
    <div className="rc-page">
      <Title
        title="交付管理"
        sub="下载已通过审核的成片，以及该成片实际使用的字幕与配音台本。"
      />
      <div className="rc-tools">
        <MediaSearch query={query} set={search} />
        <label>
          目标市场{" "}
          <select value={market} onChange={(e) => setMarket(e.target.value)}>
            <option value="">全部市场</option>
            {Object.entries(w.markets).map(([key, value]) => (
              <option key={key} value={key}>
                {value} · {key}
              </option>
            ))}
          </select>
        </label>
        <small>{list.length} 个可交付版本</small>
      </div>
      {list.length ? (
        <div className="rc-deliveries">
          {list.map((m) => {
            const { ep, loc, project } = describe(w, m);
            return (
              <article key={m.id}>
                {ep.poster ? (
                  <img src={fileUrl(ep.poster)} alt="" />
                ) : (
                  <FileVideo size={30} />
                )}
                <div className="rc-delivery-info">
                  <small>
                    {project.name} · {epLabel(ep.number)}
                    {project.archived ? " · 已归档" : ""}
                  </small>
                  <h2>
                    {ep.title} <span>V{m.number}</span>
                  </h2>
                  <p>
                    {w.markets[loc.locale]} · {loc.locale}　
                    {duration(m.manifest.qc.duration)}　字幕 V
                    {m.manifest.subtitle_version}
                  </p>
                </div>
                <div className="rc-downloads">
                  <a href={fileUrl(m.asset, true)}>
                    <Download size={15} />
                    成片 MP4
                  </a>
                  <details>
                    <summary>
                      <Subtitles size={15} />
                      字幕与台本
                    </summary>
                    <div>
                      <a href={revisionFile(m.revision, "srt")}>SRT 字幕</a>
                      <a href={revisionFile(m.revision, "vtt")}>WebVTT 字幕</a>
                      <a href={revisionFile(m.revision, "script")}>配音台本</a>
                    </div>
                  </details>
                  <button onClick={() => go("review/" + m.id)}>
                    审核记录 <ChevronRight size={14} />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="rc-empty">
          <ListChecks size={30} />
          <Empty>
            {approved.length
              ? "没有符合筛选条件的交付版本。"
              : "审核通过的成片会显示在这里。"}
          </Empty>
          <button
            onClick={() => {
              if (!approved.length) return go("review");
              search("");
              setMarket("");
            }}
          >
            {approved.length ? "清除筛选" : "查看成片审核"}
          </button>
        </div>
      )}
    </div>
  );
}
