import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  ArrowRight,
  Building2,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Database,
  FileClock,
  Film,
  Globe2,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  Menu,
  RefreshCw,
  Eye,
  EyeOff,
  Sun,
  Moon,
  Search,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  X,
} from "lucide-react";
import { Modal } from "./ui";
import { useAppearance } from "./preferences";
import { roleNames as roles } from "./roles";
import { BrandLogo } from "./BrandLogo";
import { kinds, states } from "./api";
import "./admin.css";

const pages = {
  overview: { title: "运营总览", icon: LayoutDashboard },
  organizations: { title: "客户组织", icon: Building2 },
  users: { title: "客户用户", icon: Users },
  providers: { title: "AI 服务商", icon: SlidersHorizontal },
  usage: { title: "AI 用量与成本", icon: CircleDollarSign },
  tasks: { title: "任务监控", icon: Activity },
  media: { title: "媒体处理", icon: Film },
  platforms: { title: "平台接入", icon: Globe2 },
  config: { title: "系统配置", icon: Settings2 },
  audit: { title: "操作审计", icon: FileClock },
} as const;
type Page = keyof typeof pages;
type Table = Exclude<Page, "overview" | "config"> | "inquiries";
type RecordRow = Record<string, string | number | boolean | null>;
type Items = {
  rows: RecordRow[];
  total: number;
  limit: number;
  offset: number;
  hourly_usd?: number;
  totals?: RecordRow;
};
type Operator = { id: string; login: string };
type Config = { hourly_usd: number; session_hours: number };
type Format =
  | "date"
  | "money"
  | "seconds"
  | "bytes"
  | "state"
  | "kind"
  | "link"
  | "id";
type Column = [string, string, Format?];
const columns: Record<Table, Column[]> = {
  inquiries: [
    ["created", "提交时间", "date"],
    ["kind", "类型", "kind"],
    ["name", "联系人"],
    ["email", "邮箱"],
    ["message", "咨询内容"],
  ],
  organizations: [
    ["name", "组织名称"],
    ["members", "成员"],
    ["projects", "项目"],
    ["active", "状态", "state"],
    ["created", "创建时间", "date"],
    ["id", "组织 ID", "id"],
  ],
  users: [
    ["name", "姓名"],
    ["login", "登录名"],
    ["organization", "所属组织"],
    ["role", "角色"],
    ["active", "状态", "state"],
    ["created", "创建时间", "date"],
    ["id", "用户 ID", "id"],
  ],
  providers: [
    ["name", "能力"],
    ["engine", "引擎"],
    ["availability", "本机状态"],
    ["enabled", "运营状态", "state"],
    ["completed", "已完成调用"],
  ],
  usage: [
    ["created", "记录时间", "date"],
    ["organization", "组织"],
    ["kind", "调用类型", "kind"],
    ["provider", "引擎"],
    ["elapsed_seconds", "处理耗时", "seconds"],
    ["media_seconds", "媒体时长", "seconds"],
    ["input_characters", "输入字符"],
    ["estimated_usd", "估算成本", "money"],
    ["local_api_fee_usd", "本地 API 费", "money"],
  ],
  tasks: [
    ["id", "任务 ID", "id"],
    ["organization", "组织"],
    ["kind", "类型", "kind"],
    ["state", "进度", "state"],
    ["attempts", "尝试次数"],
    ["started", "开始", "date"],
    ["finished", "结束", "date"],
    ["elapsed", "耗时", "seconds"],
    ["error", "错误记录"],
  ],
  media: [
    ["name", "素材名称"],
    ["organization", "组织"],
    ["kind", "用途", "kind"],
    ["mime", "媒体类型"],
    ["size", "文件大小", "bytes"],
    ["created", "登记时间", "date"],
    ["id", "素材 ID", "id"],
  ],
  platforms: [
    ["name", "平台"],
    ["mode", "发布方式"],
    ["enabled", "运营状态", "state"],
    ["accounts", "渠道账号"],
    ["publications", "发布记录"],
    ["upload_url", "发布入口", "link"],
  ],
  audit: [
    ["created", "操作时间", "date"],
    ["operator", "运营员"],
    ["action", "操作"],
    ["target", "操作对象", "id"],
    ["reason", "原因"],
  ],
};
const searchable = new Set<Table>([
  "organizations",
  "users",
  "tasks",
  "media",
  "inquiries",
  "audit",
]);
const switchable = new Set<Table>([
  "organizations",
  "users",
  "providers",
  "platforms",
]);
const pageSize = 20;
const descriptions: Record<Page, string> = {
  overview: "查看工作区规模、制作进度和官网留言。",
  organizations: "按名称或编号查找工作区。暂停组织会影响整个团队。",
  users: "查看成员角色和所属组织，按账号单独管理访问权限。",
  providers: "确认各项处理服务的可用状态，变更会写入操作审计。",
  usage: "核对处理用量与估算成本。费用按本机配置估算。",
  tasks: "按组织或任务编号查找处理进度，查看失败原因。",
  media: "核对各工作区的素材、音轨与成片占用的存储空间。",
  platforms: "查看各平台的接入状态，按需管理可用渠道。",
  config: "管理本机的估算单价与运营登录时长。请注明调整原因。",
  audit: "按操作人、变更对象或原因回查运营操作。",
};
const searchHints: Partial<Record<Table, string>> = {
  organizations: "组织名称或编号",
  users: "成员、登录名或组织",
  tasks: "任务编号、组织或状态",
  media: "文件名、素材编号或组织",
  inquiries: "联系人、邮箱或留言",
  audit: "操作人、对象或原因",
};
const typeNames: Record<string, string> = {
  ...kinds,
  contact: "产品咨询",
  demo: "预约演示",
  video: "视频",
  poster: "海报",
  human: "真人录音",
  background: "背景音",
  source: "原片",
  master: "成片",
  subtitle: "字幕",
};
const currency = new Intl.NumberFormat("zh-CN", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 6,
});
function bytes(n: number) {
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  let unit = 0;
  while (n >= 1024 && unit < units.length - 1) {
    n /= 1024;
    unit++;
  }
  return (
    n.toLocaleString("zh-CN", { maximumFractionDigits: 1 }) + " " + units[unit]
  );
}
function cell(row: RecordRow, [key, , format]: Column): ReactNode {
  const v = row[key];
  if (v === null || v === undefined || v === "") return "—";
  if (format === "date")
    return new Date(Number(v) * 1000).toLocaleString("zh-CN", {
      hour12: false,
    });
  if (format === "money") return currency.format(Number(v));
  if (format === "bytes") return bytes(Number(v));
  if (format === "seconds")
    return (
      Number(v).toLocaleString("zh-CN", { maximumFractionDigits: 2 }) + " 秒"
    );
  if (format === "kind") return typeNames[String(v)] || String(v);
  if (format === "id") return <span className="ops-code">{String(v)}</span>;
  if (format === "link") {
    const url = String(v);
    return url.startsWith("https://") ? (
      <a href={url} target="_blank" rel="noreferrer">
        官方发布页 ↗
      </a>
    ) : (
      "—"
    );
  }
  if (format === "state") {
    const label =
      typeof v === "boolean"
        ? v
          ? "启用"
          : "暂停"
        : states[String(v)] || String(v);
    const tone =
      v === true || v === "succeeded"
        ? "good"
        : v === false || v === "failed"
          ? "muted-alert"
          : "neutral";
    return <span className={"ops-status " + tone}>{label}</span>;
  }
  return key === "role" ? roles[String(v)] || String(v) : String(v);
}
class OpsError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
async function ops<T>(
  path: string,
  options: { method?: string; data?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  const res = await fetch("/api/v1/ops" + path, {
    method: options.method || "GET",
    credentials: "same-origin",
    cache: "no-store",
    signal: options.signal,
    headers: {
      "X-Reel-Request": "studio",
      ...(options.data ? { "Content-Type": "application/json" } : {}),
    },
    body: options.data ? JSON.stringify(options.data) : undefined,
  });
  const body = await res.json().catch(() => null);
  if (!res.ok)
    throw new OpsError(
      res.status,
      typeof body?.detail === "string"
        ? body.detail
        : res.status === 422
          ? "请检查输入格式和数值范围。"
          : "未能完成请求，请重试。",
    );
  return body;
}
const message = (e: unknown) =>
  e instanceof OpsError ? e.message : "连接失败，请检查本地服务后重试。";
function Brand() {
  return (
    <div className="ops-brand">
      <BrandLogo />
      <span>内部运营</span>
    </div>
  );
}
function Login({
  done,
  notice,
}: {
  done: (op: Operator) => void;
  notice: string;
}) {
  const [visible, toggle] = useState(false);
  const [pending, setPending] = useState(false),
    [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    setPending(true);
    setError("");
    try {
      done(
        await ops<Operator>("/login", {
          method: "POST",
          data: Object.fromEntries(new FormData(e.currentTarget)),
        }),
      );
    } catch (e) {
      setError(message(e));
    } finally {
      setPending(false);
    }
  }
  return (
    <main className="ops-access">
      <Brand />
      <section>
        <LockKeyhole aria-hidden="true" />
        <h1>运营员登录</h1>
        <p>请使用本机配置的运营账号登录，管理团队和制作服务。</p>
        {notice && <p role="status">{notice}</p>}
        <form onSubmit={submit} aria-busy={pending}>
          <label>
            运营登录名
            <input
              name="login"
              required
              maxLength={100}
              autoComplete="username"
            />
          </label>
          <div className="ops-secret">
            <label htmlFor="operator-password">运营密码</label>
            <div>
              <input
                id="operator-password"
                type={visible ? "text" : "password"}
                name="password"
                required
                maxLength={128}
                autoComplete="current-password"
              />
              <button
                type="button"
                aria-label={visible ? "隐藏密码" : "显示密码"}
                onClick={() => toggle(!visible)}
              >
                {visible ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
          </div>
          {error && (
            <p className="ops-error" role="alert">
              {error}
            </p>
          )}
          <button className="ops-primary" disabled={pending}>
            {pending ? "登录中…" : "登录运营后台"}
            <ArrowRight size={16} />
          </button>
        </form>
        <div className="ops-switch-login">
          需要制作短剧？<a href="/account/#login">前往用户登录</a>
        </div>
      </section>
    </main>
  );
}
function Overview({ stats }: { stats: RecordRow }) {
  const links: Record<string, string> = {
    organizations: "organizations",
    users: "users",
    media: "media",
  };
  return (
    <div className="ops-overview">
      <dl className="ops-metrics">
        {[
          ["organizations", "客户组织"],
          ["users", "客户用户"],
          ["projects", "客户项目"],
          ["media", "成片版本"],
        ].map(([k, label]) => (
          <div key={k}>
            <dt>
              {links[k] ? (
                <a href={"#/" + links[k]} aria-label={"查看全部" + label}>
                  {label}
                  <ChevronRight size={14} />
                </a>
              ) : (
                label
              )}
            </dt>
            <dd>{String(stats[k])}</dd>
          </div>
        ))}
      </dl>
      <div className="ops-summary-line">
        <div>
          <Activity size={19} />
          <h2>
            <a href="#/tasks">
              制作任务
              <ChevronRight size={16} />
            </a>
          </h2>
        </div>
        <dl>
          {[
            ["jobs", "总任务"],
            ["queued", "排队"],
            ["running", "运行中"],
            ["failed", "失败"],
          ].map(([k, label]) => (
            <div
              key={k}
              className={
                k === "failed" && Number(stats[k]) > 0
                  ? "ops-failed"
                  : undefined
              }
            >
              <dt>{label}</dt>
              <dd>{String(stats[k])}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="ops-storage">
        <Database size={16} />
        <a href="#/media">
          已登记素材 <strong>{bytes(Number(stats.storage_bytes))}</strong>
          <ChevronRight size={14} />
        </a>
      </div>
    </div>
  );
}
function Usage({ items }: { items: Items }) {
  if (!items.totals) return null;
  return (
    <section aria-label="用量合计">
      <dl className="ops-metrics">
        {(
          [
            ["jobs", "已完成 AI 调用"],
            ["elapsed_seconds", "累计耗时", "seconds"],
            ["estimated_usd", "本机估算成本", "money"],
            ["local_api_fee_usd", "本地 API 费用", "money"],
          ] as Column[]
        ).map((col) => (
          <div key={col[0]}>
            <dt>{col[1]}</dt>
            <dd>
              {col[0] === "estimated_usd" && !items.hourly_usd
                ? "—"
                : cell(items.totals!, col)}
            </dd>
          </div>
        ))}
      </dl>
      <p className="ops-note">
        {items.hourly_usd
          ? "本机成本按处理时间及每小时 " +
            currency.format(items.hourly_usd) +
            " 估算。"
          : "本机估算费率尚未配置。"}
        已记录本地 API 金额的任务有{" "}
        {String(items.totals.known_api_fee_jobs ?? 0)}{" "}
        项。外部服务账单需另行核对。
      </p>
    </section>
  );
}
type Handlers = { expired: () => void; notify: (s: string) => void };
function ChangeStatus({
  table,
  row,
  close,
  updated,
  expired,
}: {
  table: Table;
  row: RecordRow;
  close: () => void;
  updated: () => void;
  expired: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const entity = table === "organizations" || table === "users";
  const field = entity ? "active" : "enabled",
    previous = Boolean(row[field]),
    verb = previous ? "暂停" : "启用";
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const reason = String(
      new FormData(e.currentTarget).get("reason") || "",
    ).trim();
    if (!reason) {
      setError("请填写变更原因。");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await ops(
        "/" +
          table +
          "/" +
          encodeURIComponent(String(row.id)) +
          (entity ? "/status" : ""),
        { method: "PUT", data: { [field]: !previous, previous, reason } },
      );
      updated();
    } catch (e) {
      if (e instanceof OpsError && e.status === 401) expired();
      else setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={verb + " · " + String(row.name || row.login || row.id)}
      onClose={() => {
        if (!busy) close();
      }}
    >
      <form className="ops-form" onSubmit={save}>
        <label>
          变更原因
          <textarea
            name="reason"
            required
            maxLength={300}
            rows={3}
            data-initial-focus=""
          />
        </label>
        {error && (
          <p role="alert" className="ops-error">
            {error}
          </p>
        )}
        <div className="ops-actions">
          <button type="button" onClick={close} disabled={busy}>
            取消
          </button>
          <button className="ops-primary" disabled={busy}>
            {busy ? "保存中…" : "确认" + verb}
          </button>
        </div>
      </form>
    </Modal>
  );
}
function ListPage({
  page,
  expired,
  notify,
  revision,
}: { page: Exclude<Page, "config">; revision: number } & Handlers) {
  const table: Table = page === "overview" ? "inquiries" : page;
  const [items, setItems] = useState<Items | null>(null),
    [stats, setStats] = useState<RecordRow | null>(null);
  const [offset, setOffset] = useState(0),
    [draft, setDraft] = useState(""),
    [query, setQuery] = useState(""),
    [error, setError] = useState("");
  const [editing, setEditing] = useState<RecordRow | null>(null),
    [refresh, reload] = useState(0);
  useEffect(() => {
    const controller = new AbortController(),
      signal = controller.signal;
    setItems(null);
    setError("");
    const params = new URLSearchParams({
      limit: String(pageSize),
      offset: String(offset),
      q: query,
    });
    Promise.all([
      ops<Items>("/" + table + "?" + params, { signal }),
      page === "overview" ? ops<RecordRow>("/overview", { signal }) : null,
    ])
      .then(([rows, numbers]) => {
        if (!signal.aborted) {
          setItems(rows);
          setStats(numbers);
        }
      })
      .catch((e) => {
        if (!signal.aborted) {
          if (e instanceof OpsError && e.status === 401) expired();
          else setError(message(e));
        }
      });
    return () => controller.abort();
  }, [page, table, offset, query, refresh, revision, expired]);
  function clearFilter() {
    setDraft("");
    setQuery("");
    setOffset(0);
  }
  function search(e: FormEvent) {
    e.preventDefault();
    setOffset(0);
    if (query === draft.trim()) reload((v) => v + 1);
    setQuery(draft.trim());
  }
  const activeCol =
    table === "organizations" || table === "users" ? "active" : "enabled";
  return (
    <>
      {page === "overview" && stats && <Overview stats={stats} />}
      {table === "usage" && items && <Usage items={items} />}
      <section className="ops-panel">
        <div className="ops-panel-head">
          <h2>
            {page === "overview"
              ? "官网咨询与演示预约"
              : page === "usage"
                ? "调用明细"
                : "记录"}{" "}
            {items && <span>{items.total}</span>}
          </h2>
          {searchable.has(table) && (
            <form className="ops-search" role="search" onSubmit={search}>
              <input
                aria-label="搜索记录"
                placeholder={searchHints[table] || "搜索记录"}
                maxLength={160}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
              {(query || draft) && (
                <button
                  type="button"
                  onClick={clearFilter}
                  aria-label="清除搜索"
                >
                  <X size={16} />
                </button>
              )}
              <button aria-label="搜索">
                <Search size={17} />
              </button>
            </form>
          )}
        </div>
        {error ? (
          <div className="ops-empty">
            <p className="ops-error" role="alert">
              {error}
            </p>
            <button onClick={() => reload((x) => x + 1)}>重试</button>
          </div>
        ) : !items ? (
          <p className="ops-empty" role="status">
            正在读取记录…
          </p>
        ) : !items.rows.length ? (
          <p className="ops-empty">
            {query ? (
              <>
                没有匹配的记录。
                <button type="button" onClick={clearFilter}>
                  返回全部记录
                </button>
              </>
            ) : page === "overview" ? (
              "尚未收到咨询或演示预约。"
            ) : (
              "暂无记录。"
            )}
          </p>
        ) : (
          <div className="ops-table-wrap">
            <table>
              <caption className="ops-sr">
                {page === "overview" ? "咨询与演示" : pages[page].title}
              </caption>
              <thead>
                <tr>
                  {columns[table].map(([k, label]) => (
                    <th key={k} scope="col">
                      {label}
                    </th>
                  ))}
                  {switchable.has(table) && <th scope="col">管理</th>}
                </tr>
              </thead>
              <tbody>
                {items.rows.map((row) => (
                  <tr key={String(row.id)}>
                    {columns[table].map((col) => (
                      <td data-label={col[1]} key={col[0]}>
                        {col[0] === "estimated_usd" && !items.hourly_usd
                          ? "—"
                          : cell(row, col)}
                      </td>
                    ))}
                    {switchable.has(table) && (
                      <td data-label="管理">
                        <button onClick={() => setEditing(row)}>
                          {row[activeCol] ? "暂停" : "启用"}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {items && (items.total > pageSize || offset > 0) && (
          <nav className="ops-pagination" aria-label="运营记录分页">
            <span>
              {offset + 1}–{Math.min(offset + pageSize, items.total)} /{" "}
              {items.total}
            </span>
            <button
              aria-label="上一页"
              disabled={!offset}
              onClick={() => setOffset(Math.max(0, offset - pageSize))}
            >
              <ChevronLeft size={16} />
            </button>
            <button
              aria-label="下一页"
              disabled={offset + pageSize >= items.total}
              onClick={() => setOffset(offset + pageSize)}
            >
              <ChevronRight size={16} />
            </button>
          </nav>
        )}
      </section>
      {editing && (
        <ChangeStatus
          table={table}
          row={editing}
          close={() => setEditing(null)}
          expired={expired}
          updated={() => {
            setEditing(null);
            reload((n) => n + 1);
            notify("状态已更新，变更原因已写入运营审计。");
          }}
        />
      )}
    </>
  );
}
function ConfigPage({
  onDirty,
  expired,
  notify,
  revision,
}: Handlers & { revision: number; onDirty: (value: boolean) => void }) {
  const [data, setData] = useState<Config | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [refresh, reload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    setData(null);
    ops<Config>("/config", { signal: controller.signal })
      .then((v) => {
        if (!controller.signal.aborted) setData(v);
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          if (e instanceof OpsError && e.status === 401) expired();
          else setError(message(e));
        }
      });
    return () => controller.abort();
  }, [revision, refresh, expired]);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!data || busy) return;
    const f = new FormData(e.currentTarget),
      reason = String(f.get("reason") || "").trim();
    const hourly_usd = Number(f.get("hourly_usd")),
      session_hours = Number(f.get("session_hours"));
    if (!reason) {
      setError("请填写变更原因。");
      return;
    }
    if (
      hourly_usd === data.hourly_usd &&
      session_hours === data.session_hours
    ) {
      setError("当前配置没有变化。");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await ops("/config", {
        method: "PUT",
        data: { hourly_usd, session_hours, previous: data, reason },
      });
      reload((x) => x + 1);
      onDirty(false);
      notify("系统配置已保存。");
    } catch (e) {
      if (e instanceof OpsError && e.status === 401) expired();
      else setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="ops-panel ops-config">
      <h2>计价与会话</h2>
      {error && (
        <p className="ops-error" role="alert">
          {error}
        </p>
      )}
      {data ? (
        <form
          className="ops-form"
          onSubmit={save}
          key={refresh}
          onChange={(e) => {
            const f = new FormData(e.currentTarget);
            onDirty(
              !!String(f.get("reason") || "").trim() ||
                Number(f.get("hourly_usd")) !== data.hourly_usd ||
                Number(f.get("session_hours")) !== data.session_hours,
            );
          }}
        >
          <label>
            本机处理单价（USD / 小时）
            <input
              name="hourly_usd"
              type="number"
              min={0}
              max={10000}
              step={0.0001}
              defaultValue={data.hourly_usd}
              required
            />
          </label>
          <label>
            运营会话有效期（小时）
            <input
              name="session_hours"
              type="number"
              min={1}
              max={24}
              step={1}
              defaultValue={data.session_hours}
              required
            />
          </label>
          <label>
            变更原因
            <textarea name="reason" required maxLength={300} rows={3} />
          </label>
          <button className="ops-primary" disabled={busy}>
            {busy ? "保存中…" : "保存系统配置"}
          </button>
        </form>
      ) : !error ? (
        <p role="status">正在读取系统配置…</p>
      ) : (
        <button onClick={() => reload((v) => v + 1)}>重试</button>
      )}
    </section>
  );
}
function readPage(): Page | null {
  const raw = location.hash.slice(1).replace(/^\//, "") || "overview";
  return Object.hasOwn(pages, raw) ? (raw as Page) : null;
}
function Admin() {
  const [light, setLight] = useAppearance();
  const [dirty, setDirty] = useState(false);
  const allowLeave = useCallback(
    () => !dirty || window.confirm("系统配置尚未保存，确定放弃修改吗？"),
    [dirty],
  );
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const [operator, setOperator] = useState<Operator | null>(null),
    [checking, setChecking] = useState(true),
    [notice, setNotice] = useState(""),
    [loginError, setLoginError] = useState("");
  const [sessionCheck, recheck] = useState(0),
    [page, setPage] = useState<Page | null>(readPage),
    [menu, setMenu] = useState(false),
    [refresh, reload] = useState(0),
    [loggingOut, setLoggingOut] = useState(false);
  const expired = useCallback(() => {
    setOperator(null);
    setDirty(false);
    setNotice("运营会话已结束，请重新登录。");
  }, []);
  useEffect(() => {
    const c = new AbortController();
    setChecking(true);
    setLoginError("");
    ops<Operator>("/session", { signal: c.signal })
      .then((v) => {
        if (!c.signal.aborted) setOperator(v);
      })
      .catch((e) => {
        if (!c.signal.aborted && !(e instanceof OpsError && e.status === 401))
          setLoginError(message(e));
      })
      .finally(() => {
        if (!c.signal.aborted) setChecking(false);
      });
    return () => c.abort();
  }, [sessionCheck]);
  useEffect(() => {
    const go = () => {
      if (!allowLeave()) {
        history.replaceState(null, "", "#/config");
        return;
      }
      setDirty(false);
      setPage(readPage());
      setMenu(false);
      setNotice("");
      window.scrollTo(0, 0);
    };
    addEventListener("hashchange", go);
    return () => removeEventListener("hashchange", go);
  }, [allowLeave]);
  useEffect(() => {
    document.title =
      (operator && page ? pages[page].title : "运营员登录") + " · 幕桥内部运营";
  }, [operator, page]);
  async function logout() {
    if (loggingOut || !allowLeave()) return;
    setLoggingOut(true);
    try {
      await ops("/logout", { method: "POST", data: {} });
      setOperator(null);
      setMenu(false);
      setDirty(false);
      setNotice("已退出运营账号。");
    } catch (e) {
      if (e instanceof OpsError && e.status === 401) expired();
      else setNotice(message(e));
    } finally {
      setLoggingOut(false);
    }
  }
  if (checking)
    return (
      <main className="ops-access">
        <Brand />
        <p role="status">正在验证运营身份…</p>
      </main>
    );
  if (loginError)
    return (
      <main className="ops-access">
        <Brand />
        <p role="alert">{loginError}</p>
        <button onClick={() => recheck((v) => v + 1)}>重新连接</button>
      </main>
    );
  if (!operator)
    return (
      <Login
        notice={notice}
        done={(op) => {
          setOperator(op);
          setNotice("");
        }}
      />
    );
  return (
    <div className="ops-shell">
      <a
        className="ops-skip"
        href="#ops-content"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("ops-content")?.focus();
        }}
      >
        跳转至内容
      </a>
      <aside className="ops-sidebar">
        <div className="ops-side-head">
          <Brand />
          <button
            className="ops-menu"
            aria-label={menu ? "收起运营导航" : "展开运营导航"}
            aria-expanded={menu}
            aria-controls="ops-nav"
            onClick={() => setMenu((v) => !v)}
          >
            {menu ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
        <nav id="ops-nav" className={menu ? "open" : ""} aria-label="运营导航">
          {(Object.keys(pages) as Page[]).map((k) => {
            const Icon = pages[k].icon;
            return (
              <a
                key={k}
                data-id={k}
                href={"#/" + k}
                aria-current={k === page ? "page" : undefined}
                onClick={() => setMenu(false)}
              >
                <Icon size={17} />
                {pages[k].title}
              </a>
            );
          })}
        </nav>
      </aside>
      <div className="ops-main">
        <header className="ops-bar">
          <span>
            <ShieldCheck size={16} /> 运营控制台
          </span>
          <div>
            <span>{operator.login}</span>
            <button
              aria-label={light ? "切换到深色" : "切换到浅色"}
              title={light ? "切换到深色" : "切换到浅色"}
              onClick={() => setLight(!light)}
            >
              {light ? <Moon size={16} /> : <Sun size={16} />}
            </button>
            <a className="ops-home" href="/">
              幕桥官网
            </a>
            <button disabled={loggingOut} onClick={logout}>
              <LogOut size={15} />
              退出
            </button>
          </div>
        </header>
        <main id="ops-content" tabIndex={-1}>
          <div className="ops-heading">
            <div>
              <h1>{page ? pages[page].title : "页面不存在"}</h1>
              {page && <p>{descriptions[page]}</p>}
            </div>
            {page && (
              <button
                onClick={() => {
                  if (!allowLeave()) return;
                  setDirty(false);
                  setNotice("");
                  reload((v) => v + 1);
                }}
              >
                <RefreshCw size={15} />
                刷新
              </button>
            )}
          </div>
          {dirty && (
            <p className="ops-editing" role="status">
              有未保存的修改
            </p>
          )}
          {notice && (
            <p className="ops-feedback" role="status">
              {notice}
            </p>
          )}
          {page === "config" ? (
            <ConfigPage
              onDirty={setDirty}
              expired={expired}
              notify={setNotice}
              revision={refresh}
            />
          ) : page ? (
            <ListPage
              key={page}
              page={page}
              expired={expired}
              notify={setNotice}
              revision={refresh}
            />
          ) : (
            <a href="#/overview">返回运营总览</a>
          )}
        </main>
      </div>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<Admin />);
