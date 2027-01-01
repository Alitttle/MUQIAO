import { useMemo, useState, type FormEvent } from "react";
import {
  CalendarClock,
  Clock3,
  ExternalLink,
  Plus,
  Search,
} from "lucide-react";
import {
  api,
  detail,
  epLabel,
  fileUrl,
  states,
  time,
  type Workspace,
} from "./api";
import {
  Badge,
  Empty,
  Field,
  Modal,
  Problem,
  Title,
  useAction,
  type Navigate,
  type Notify,
} from "./ui";
import {
  publishingData,
  platformNames,
  platformUrls,
  localInput,
  seconds,
  type PublishingRow,
} from "./DistributionData";
import { DistributionCalendar } from "./DistributionCalendar";
import { DistributionAnalytics } from "./DistributionAnalytics";
import { DistributionComposer } from "./DistributionComposer";
import { ProductionPath } from "./ProductionPath";
import "./distribution.css";

export type DistributionView =
  | "publish"
  | "calendar"
  | "channels"
  | "analytics";
type Props = {
  w: Workspace;
  refresh: () => Promise<void>;
  notify: Notify;
  go: Navigate;
  view?: DistributionView;
  prepare?: boolean;
  initialMedia?: string;
  onDirty: (value: boolean) => void;
};
const titles = {
  publish: "人工分发",
  calendar: "发布日历",
  channels: "渠道账号",
  analytics: "分发分析",
};
const subtitles = {
  publish: "准备各渠道稿件，跟踪人工发布回执。",
  calendar: "按本地日期查看发布计划与待排期任务。",
  channels: "管理发行团队在各平台使用的账号名称。",
  analytics: "按回执统计已发布内容与发行结果。",
};

function PublicationRecord({
  row,
  can,
  receipt,
  schedule,
}: {
  row: PublishingRow;
  can: boolean;
  receipt: () => void;
  schedule: () => void;
}) {
  const { post: r, media, project, market, loc, episode } = row;
  return (
    <article className="dp-record">
      <div className="dp-record-image">
        {r.cover || episode.poster ? (
          <img
            src={fileUrl((r.cover || episode.poster)!)}
            alt={r.cover ? r.title + "封面" : episode.title + "剧集海报"}
          />
        ) : (
          <CalendarClock size={20} />
        )}
      </div>
      <div className="dp-record-main">
        <div className="dp-record-top">
          <strong>{r.title}</strong>
          <Badge value={r.status} />
        </div>
        <p>
          {r.platform} · {r.account}
        </p>
        <small>
          {project.name} / {epLabel(episode.number)} / {market} · {loc.locale} /
          V{media.number}
        </small>
        {r.description && <p>{r.description}</p>}
        {r.tags && <small>{r.tags}</small>}
        {project.archived && <small>项目已归档，发布记录只读。</small>}
      </div>
      <div className="dp-record-extra">
        <span>
          <Clock3 size={14} />
          {r.scheduled_at ? time(r.scheduled_at) : "未排期"}
        </span>
        <div className="actions">
          <a href={fileUrl(media.asset, true)}>下载成片</a>
          {r.cover && <a href={fileUrl(r.cover, true)}>下载封面</a>}
          <a
            href={r.url || platformUrls[r.platform]}
            target="_blank"
            rel="noreferrer"
          >
            {r.url ? "查看作品" : "平台入口"}
            <ExternalLink size={12} />
          </a>
          {can && !project.archived && r.status !== "published" && (
            <>
              <button onClick={schedule}>调整排期</button>
              <button onClick={receipt}>登记结果</button>
            </>
          )}
        </div>
      </div>
    </article>
  );
}

export function Distribution({
  w,
  go,
  refresh,
  notify,
  view = "publish",
  prepare = false,
  initialMedia,
  onDirty,
}: Props) {
  const { rows, approved } = useMemo(() => publishingData(w), [w]);
  const can = ["Owner", "Publisher"].includes(w.user.role);
  const [search, setSearch] = useState(""),
    [platform, setPlatform] = useState(""),
    [market, setMarket] = useState(""),
    [queue, setQueue] = useState("all");
  const requested = initialMedia
    ? approved.find((row) => row.media.id === initialMedia)
    : undefined;
  const missing = !!initialMedia && !requested;
  const [composer, setComposer] = useState<string | null>(
      prepare && can && approved.length && !missing ? "" : null,
    ),
    [channelForm, setChannelForm] = useState(false);
  const [target, setTarget] = useState(""),
    [mode, setMode] = useState<"detail" | "receipt" | "schedule">("detail");
  const [url, setUrl] = useState(""),
    [status, setStatus] = useState("published"),
    [schedule, setSchedule] = useState("");
  const [prior, setPrior] = useState<number | null>(null),
    [error, setError] = useState("");
  const { run, pending } = useAction(refresh, notify);
  const chosen = rows.find((r) => r.post.id === target);
  const key = search.trim().toLocaleLowerCase();
  const filtered = rows.filter(
    (r) =>
      (!platform || r.post.platform === platform) &&
      (!market || r.market === market) &&
      (!key ||
        [
          r.post.title,
          r.post.account,
          r.episode.title,
          r.project.name,
          r.loc.locale,
        ]
          .join(" ")
          .toLocaleLowerCase()
          .includes(key)),
  );
  const marketNames = [...new Set(Object.values(w.markets))];
  function matchesQueue(r: PublishingRow) {
    if (queue === "all") return true;
    if (queue === "unscheduled")
      return !r.post.scheduled_at && r.post.status !== "published";
    if (queue === "scheduled")
      return !!r.post.scheduled_at && r.post.status !== "published";
    return r.post.status === queue;
  }
  const queueRows = filtered.filter(matchesQueue);
  function open(r: PublishingRow, next: typeof mode) {
    setError("");
    setTarget(r.post.id);
    setMode(next);
    setUrl(r.post.url);
    setStatus("published");
    setPrior(r.post.scheduled_at);
    setSchedule(localInput(r.post.scheduled_at));
  }
  function close() {
    setError("");
    setTarget("");
    setChannelForm(false);
  }
  async function change(
    e: FormEvent,
    work: () => Promise<unknown>,
    message: string,
  ) {
    e.preventDefault();
    if (
      await run(async () => {
        try {
          await work();
        } catch (e) {
          setError(detail(e));
          await refresh().catch(() => {});
          throw e;
        }
      }, message)
    )
      close();
  }
  const renderRow = (r: PublishingRow) => (
    <PublicationRecord
      key={r.post.id}
      row={r}
      can={can}
      receipt={() => open(r, "receipt")}
      schedule={() => open(r, "schedule")}
    />
  );
  const ready = can && approved.length > 0;
  const activeChannels = w.channels.filter(
    (c) =>
      (!platform || c.platform === platform) &&
      (!key || c.account.toLocaleLowerCase().includes(key)),
  );
  if (view === "publish" && !approved.length && !rows.length)
    return (
      <div className="dp-workspace">
        <Title title={titles[view]} sub={subtitles[view]} />
        <ProductionPath w={w} go={go} goal="publish" />
      </div>
    );
  return (
    <div className="dp-workspace">
      <Title title={titles[view]} sub={subtitles[view]}>
        {view === "channels" ? (
          <button
            className="primary"
            disabled={!can}
            onClick={() => {
              setError("");
              setChannelForm(true);
            }}
          >
            <Plus size={16} />
            登记渠道账号
          </button>
        ) : (
          view !== "analytics" && (
            <button
              className="primary"
              disabled={!ready}
              onClick={() => setComposer("")}
            >
              <Plus size={16} />
              准备发布
            </button>
          )
        )}
      </Title>
      {missing && (
        <p className="dp-help" role="status">
          指定的版本不可用。请先核对审核结论和项目归档状态，再选择其他成片。
        </p>
      )}
      {!can ? (
        <p className="dp-help">
          当前为只读模式。工作区负责人和发行员可以登记账号、编辑稿件和回执。
        </p>
      ) : (
        !ready &&
        view !== "channels" &&
        view !== "analytics" && (
          <div className="dp-help">
            有审核通过的成片后，即可添加发布稿件。
            <button onClick={() => go("review")}>查看审核进度</button>
          </div>
        )
      )}
      <div className="dp-filters">
        <label className="dp-search">
          <Search size={16} />
          <input
            aria-label="搜索发行内容"
            value={search}
            placeholder={
              view === "channels" ? "搜索账号名称" : "搜索作品、剧集或账号"
            }
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <select
          aria-label="平台筛选"
          value={platform}
          onChange={(e) => setPlatform(e.target.value)}
        >
          <option value="">所有平台</option>
          {platformNames.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
        {view !== "channels" && (
          <select
            aria-label="市场筛选"
            value={market}
            onChange={(e) => setMarket(e.target.value)}
          >
            <option value="">所有市场</option>
            {marketNames.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        )}
        {(search ||
          platform ||
          (view !== "channels" && market) ||
          queue !== "all") && (
          <button
            onClick={() => {
              setSearch("");
              setPlatform("");
              setMarket("");
              setQueue("all");
            }}
          >
            清除筛选
          </button>
        )}
      </div>
      {view === "calendar" && (
        <>
          <DistributionCalendar
            rows={filtered}
            can={ready}
            add={setComposer}
            open={(id) => {
              const row = rows.find((r) => r.post.id === id);
              if (row) open(row, "detail");
            }}
          />
          <details className="dp-panel dp-backlog">
            <summary>
              未排期任务 ·{" "}
              {
                filtered.filter(
                  (r) => !r.post.scheduled_at && r.post.status !== "published",
                ).length
              }
            </summary>
            {filtered
              .filter(
                (r) => !r.post.scheduled_at && r.post.status !== "published",
              )
              .map(renderRow)}
          </details>
        </>
      )}
      {view === "publish" && (
        <section className="dp-panel">
          <div className="dp-panel-head">
            <h2>
              发布记录 <small>{queueRows.length} 条</small>
            </h2>
            <select
              aria-label="发布状态筛选"
              value={queue}
              onChange={(e) => setQueue(e.target.value)}
            >
              <option value="all">所有任务</option>
              <option value="unscheduled">待排期</option>
              <option value="scheduled">已排期</option>
              {["ready", "manual", "published", "failed", "unknown"].map(
                (s) => (
                  <option key={s} value={s}>
                    {states[s]}的任务
                  </option>
                ),
              )}
            </select>
          </div>
          {queueRows.length ? (
            queueRows.map(renderRow)
          ) : (
            <Empty>
              {rows.length
                ? "当前筛选范围内没有发布任务。"
                : approved.length
                  ? "已有 " +
                    approved.length +
                    " 个审核通过的版本，可准备首次发布。"
                  : "审核通过的成片会出现在发布选择器中。"}
            </Empty>
          )}
        </section>
      )}
      {view === "channels" && (
        <section className="dp-panel">
          <div className="dp-panel-head">
            <h2>
              发行账号 <small>{activeChannels.length} 个</small>
            </h2>
            <span className="dp-muted">人工分发</span>
          </div>
          {activeChannels.length ? (
            <div className="dp-table-wrap">
              <table className="dp-table">
                <thead>
                  <tr>
                    <th>渠道账号</th>
                    <th>平台</th>
                    <th>发布任务</th>
                    <th>已发布</th>
                  </tr>
                </thead>
                <tbody>
                  {activeChannels.map((c) => {
                    const assigned = rows.filter(
                      (r) => r.post.channel_id === c.id,
                    );
                    return (
                      <tr key={c.id}>
                        <th>{c.account}</th>
                        <td>{c.platform}</td>
                        <td>{assigned.length}</td>
                        <td>
                          {
                            assigned.filter(
                              (r) => r.post.status === "published",
                            ).length
                          }
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty>
              {w.channels.length
                ? "没有匹配的渠道账号。"
                : "登记一个发布账号，或在准备发布时填写账号名称。"}
            </Empty>
          )}
        </section>
      )}
      {view === "analytics" && <DistributionAnalytics rows={filtered} />}
      {composer !== null && can && (
        <DistributionComposer
          w={w}
          approved={approved}
          date={composer}
          initialMedia={requested?.media.id}
          onDirty={onDirty}
          close={() => {
            onDirty(false);
            setComposer(null);
            if (prepare) go("publish");
          }}
          refresh={refresh}
          notify={notify}
        />
      )}
      {channelForm && (
        <Modal title="登记渠道账号" onClose={close}>
          <form
            className="form"
            onSubmit={(e) => {
              const f = new FormData(e.currentTarget);
              void change(
                e,
                () =>
                  api("/channels", "POST", {
                    platform: f.get("platform"),
                    account: f.get("account"),
                  }),
                "渠道账号已登记。",
              );
            }}
          >
            <Field label="平台">
              <select name="platform">
                {platformNames.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </Field>
            <Field label="账号名称">
              <input name="account" required maxLength={120} />
            </Field>
            <p className="dp-muted">
              账号名称用于整理人工发布任务，无需填写密码。
            </p>
            <Problem text={error} />
            <button className="primary" disabled={pending || !can}>
              保存账号
            </button>
          </form>
        </Modal>
      )}
      {chosen && (
        <Modal
          title={
            mode === "receipt"
              ? "登记人工发布结果"
              : mode === "schedule"
                ? "调整发布排期"
                : "发布任务详情"
          }
          onClose={close}
        >
          {mode === "detail" ? (
            renderRow(chosen)
          ) : (
            <form
              className="form"
              onSubmit={(e) => {
                void change(
                  e,
                  () =>
                    mode === "receipt"
                      ? api("/publications/" + target, "PUT", { status, url })
                      : api("/publications/" + target + "/schedule", "PUT", {
                          scheduled_at: seconds(schedule),
                          previous: prior,
                        }),
                  mode === "receipt" ? "发布记录已更新。" : "发布排期已更新。",
                );
              }}
            >
              {mode === "receipt" ? (
                <>
                  <Field label="状态">
                    <select
                      value={status}
                      disabled={chosen.project.archived || !can}
                      onChange={(e) => setStatus(e.target.value)}
                    >
                      {["published", "manual", "failed", "unknown"].map((s) => (
                        <option value={s} key={s}>
                          {states[s]}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="作品链接">
                    <input
                      type="url"
                      value={url}
                      placeholder="https://"
                      disabled={chosen.project.archived || !can}
                      required={status === "published"}
                      onChange={(e) => setUrl(e.target.value)}
                    />
                  </Field>
                </>
              ) : (
                <>
                  <p>
                    {chosen.post.title} · {chosen.post.platform} /{" "}
                    {chosen.post.account}
                  </p>
                  <Field label="计划发布时间（本地时间）">
                    <input
                      type="datetime-local"
                      value={schedule}
                      disabled={chosen.project.archived || !can}
                      onChange={(e) => setSchedule(e.target.value)}
                    />
                  </Field>
                  <small>清空时间可将任务移回待排期队列。</small>
                </>
              )}
              <Problem
                text={
                  chosen.project.archived
                    ? mode === "receipt"
                      ? "项目已归档，恢复后才能登记回执。"
                      : "项目已归档，恢复后才能调整排期。"
                    : error
                }
              />
              <button
                className="primary"
                disabled={
                  pending ||
                  !can ||
                  chosen.project.archived ||
                  chosen.post.status === "published"
                }
              >
                {mode === "receipt" ? "保存回执" : "保存排期"}
              </button>
            </form>
          )}
        </Modal>
      )}
    </div>
  );
}
