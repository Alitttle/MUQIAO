import { useEffect, useState } from "react";
import { roleNames } from "./roles";
import { ProductionPath } from "./ProductionPath";
import { RotateCcw } from "lucide-react";
import {
  api,
  detail,
  kinds,
  lipProgress,
  states,
  time,
  type Config,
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

type Props = {
  w: Workspace;
  refresh: () => Promise<void>;
  go: Navigate;
  notify: Notify;
};
export function Tasks({
  w,
  refresh,
  go,
  notify,
  jobId,
}: Props & { jobId?: string }) {
  const [filter, set] = useState("all");
  const { run, pending } = useAction(refresh, notify);
  const pinned = jobId && w.jobs.find((j) => j.id === jobId);
  const jobs = w.jobs.filter((j) => filter === "all" || j.state === filter);
  if (pinned)
    jobs.sort((a, b) => Number(b.id === jobId) - Number(a.id === jobId));
  return (
    <>
      <Title title="制作任务" sub="本地队列 · 媒体检测、模型推理与视频合成">
        <button onClick={() => refresh().catch((e) => notify(detail(e)))}>
          <RotateCcw size={15} />
          刷新
        </button>
      </Title>
      {Object.keys(w.usage ?? {}).length > 0 && (
        <details className="inspect">
          <summary>单集用量与成本</summary>
          <div className="inspection-body">
            <p>
              累计已结束任务的处理时间。所有推理均在本机执行，外部接口费用为 0
              美元。用电和设备成本另计。
            </p>
            {Object.entries(w.usage ?? {}).map(([id, u]) => (
              <div className="audit-line" key={id}>
                <strong>{w.episodes.find((e) => e.id === id)?.title}</strong>
                <span>
                  {u.seconds.toFixed(1)} 秒 · {u.completed} 项完成 · {u.failed}{" "}
                  项失败
                </span>
                <small>
                  失败率{" "}
                  {u.completed + u.failed
                    ? Math.round((100 * u.failed) / (u.completed + u.failed)) +
                      "%"
                    : "—"}
                </small>
              </div>
            ))}
          </div>
        </details>
      )}
      {jobId && !pinned && (
        <p className="muted">这项任务已不在最近的记录中。</p>
      )}
      {!!w.jobs.length && (
        <div className="toolbar">
          <label>
            任务状态{" "}
            <select value={filter} onChange={(e) => set(e.target.value)}>
              <option value="all">全部状态</option>
              {["queued", "running", "succeeded", "failed", "cancelled"].map(
                (x) => (
                  <option key={x} value={x}>
                    {states[x]}
                  </option>
                ),
              )}
            </select>
          </label>
          <small>显示 {jobs.length} 项 · 最近 150 项任务</small>
        </div>
      )}
      {jobs.length ? (
        <div className="record-list">
          {jobs.map((j) => {
            const ep = w.episodes.find((e) => e.id === j.episode);
            const l =
              w.localizations.find((l) => l.id === j.loc) ??
              w.localizations.find((l) => l.episode === ep?.id);
            const film =
              j.kind === "render" && j.state === "succeeded"
                ? w.media.find((m) => m.id === j.result.media)
                : undefined;
            const archived = w.projects.find(
              (p) => p.id === ep?.project,
            )?.archived;
            return (
              <article
                className="record"
                data-current={j.id === jobId || undefined}
                key={j.id}
              >
                <div className="record-copy">
                  <strong>{kinds[j.kind]}</strong>
                  {lipProgress(j) && <p>{lipProgress(j)}</p>}
                  <p>
                    {ep?.title} · {(j.loc && l?.locale) || "原片"} ·{" "}
                    {time(j.created)}
                  </p>
                  <small>
                    {j.provider || "本地 Worker"} · 尝试 {j.attempts}/3 ·{" "}
                    {j.elapsed != null
                      ? j.elapsed.toFixed(2) + " 秒"
                      : "等待计时"}
                  </small>
                  {j.error && <p className="bad-text">{j.error}</p>}
                </div>
                <div className="actions">
                  <Badge value={j.state} />
                  {film && (
                    <button
                      className="primary"
                      onClick={() =>
                        go(
                          film.review === "approved"
                            ? "delivery/" + film.id
                            : "review/" + film.id,
                        )
                      }
                    >
                      {film.review === "approved" ? "查看交付" : "查看成片"}
                    </button>
                  )}
                  {l && (
                    <button
                      onClick={() =>
                        go(
                          "studio/" +
                            l.id +
                            "/" +
                            (j.kind === "tts"
                              ? "voice"
                              : j.kind === "render"
                                ? "make"
                                : "text"),
                        )
                      }
                    >
                      定位剧集
                    </button>
                  )}
                  {["Owner", "Editor"].includes(w.user.role) &&
                    !archived &&
                    j.state === "failed" &&
                    j.attempts < 3 && (
                      <button
                        disabled={pending}
                        onClick={() =>
                          run(() => api("/jobs/" + j.id + "/retry", "POST"))
                        }
                      >
                        重试
                      </button>
                    )}
                  {["Owner", "Editor"].includes(w.user.role) &&
                    ["running", "queued"].includes(j.state) && (
                      <button
                        disabled={pending}
                        onClick={() => {
                          if (confirm("取消这项任务？已保存的版本会保留。"))
                            run(() => api("/jobs/" + j.id + "/cancel", "POST"));
                        }}
                      >
                        取消
                      </button>
                    )}
                </div>
              </article>
            );
          })}
        </div>
      ) : w.jobs.length ? (
        <div className="task-reset">
          <Empty>没有符合筛选条件的任务。</Empty>
          <button onClick={() => set("all")}>查看全部任务</button>
        </div>
      ) : (
        <ProductionPath w={w} go={go} goal="tasks" />
      )}
    </>
  );
}
export function Settings({
  w,
  refresh,
  notify,
  environment = false,
}: Props & { environment?: boolean }) {
  const [cfg, setCfg] = useState<Config | null>(null),
    [error, setError] = useState(""),
    [modal, setModal] = useState(""),
    [tick, reload] = useState(0);
  const { run, pending } = useAction(refresh, notify);
  useEffect(() => {
    api<Config>("/settings")
      .then(setCfg)
      .catch((e) => setError(detail(e)));
  }, [w.user.id, tick]);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    if (
      await run(
        () =>
          api(
            modal === "member" ? "/members" : "/session/" + modal,
            "POST",
            fields,
          ),
        "已保存。",
      )
    ) {
      setModal("");
      reload((v) => v + 1);
    }
  }
  return (
    <>
      <Title
        title={environment ? "本地制作环境" : "工作区设置"}
        sub={w.organization}
      />
      <Problem text={error} />
      {environment ? (
        <>
          <div className="settings-section">
            <div>
              <h2>本地制作服务</h2>
              <p>模型在本机执行，声线按目标地区选择。</p>
            </div>
            <dl>
              <dt>数据库</dt>
              <dd>{cfg?.database || "读取中"}</dd>
              <dt>语音识别</dt>
              <dd>{cfg?.asr ? "Whisper · 本地模型就绪" : "待安装模型"}</dd>
              <dt>机器翻译</dt>
              <dd>
                {cfg?.ollama ||
                  [
                    cfg?.context_mt ? "Qwen3 4B 语境翻译" : "",
                    cfg?.multilingual ? "M2M100 多语直译" : "",
                    cfg?.translation.join("、"),
                  ]
                    .filter(Boolean)
                    .join(" · ") ||
                  "可用人工校对"}
              </dd>
              <dt>神经配音</dt>
              <dd>{cfg?.neural.join("、") || "待安装声线"}</dd>
              <dt>日语配音</dt>
              <dd>
                {cfg?.cast?.includes("ja-JP")
                  ? "Kokoro · 双声线 "
                  : cfg?.neural.includes("ja-JP")
                    ? "Piper "
                    : ""}
                {cfg?.japanese_tts ? (
                  <a
                    href="/voice-credits.html"
                    target="_blank"
                    rel="noopener"
                    className="mq-mei-link"
                  >
                    Mei 声线授权说明
                  </a>
                ) : (
                  !cfg?.neural.includes("ja-JP") &&
                  "未安装日语词典或声线，请导入录音"
                )}
              </dd>
              <dt>离线备选声线</dt>
              <dd>eSpeak NG · 英语、西班牙语、葡萄牙语</dd>
            </dl>
          </div>
        </>
      ) : (
        <>
          <div className="settings-section">
            <div>
              <h2>成员与访问</h2>
              <p>
                {w.user.name} · {roleNames[w.user.role] || w.user.role}
              </p>
            </div>
            <div>
              <div className="member-list">
                {cfg?.members.map((m) => (
                  <div key={m.id}>
                    <strong>{m.name}</strong>
                    {w.user.role === "Owner" && m.role !== "Owner" ? (
                      <select
                        aria-label={m.name + "的组织角色"}
                        value={m.role}
                        disabled={pending}
                        onChange={async (e) => {
                          const role = e.target.value;
                          if (
                            await run(
                              () =>
                                api("/members/" + m.id + "/role", "PATCH", {
                                  role,
                                }),
                              "成员角色已更新。",
                            )
                          )
                            reload((v) => v + 1);
                        }}
                      >
                        {["Editor", "Reviewer", "Publisher", "Viewer"].map(
                          (r) => (
                            <option key={r} value={r}>
                              {roleNames[r]}
                            </option>
                          ),
                        )}
                      </select>
                    ) : (
                      <small>{roleNames[m.role] || m.role}</small>
                    )}
                  </div>
                ))}
              </div>
              <div className="actions">
                {!w.user.login && w.user.role === "Owner" && (
                  <button onClick={() => setModal("claim")}>
                    设置本机账号
                  </button>
                )}
                {w.user.role === "Owner" && (
                  <button onClick={() => setModal("member")}>添加成员</button>
                )}
                {w.user.login?.includes("@") &&
                  cfg?.email_verified === false && (
                    <a className="button-link" href="/account/#verify">
                      验证找回密码的邮箱
                    </a>
                  )}
                <button onClick={() => setModal("login")}>登录其他账号</button>
                {w.user.login && (
                  <button
                    onClick={async () => {
                      if (confirm("退出当前工作区？可以用账号密码重新登录。")) {
                        await api("/session/logout", "POST");
                        try {
                          for (const k of Object.keys(sessionStorage))
                            if (
                              k.startsWith("mq-qt-v2:") ||
                              k.startsWith("mq-studio:")
                            )
                              sessionStorage.removeItem(k);
                        } catch {
                          /* Optional browser storage. */
                        }
                        location.assign("/");
                      }
                    }}
                  >
                    退出登录
                  </button>
                )}
              </div>
            </div>
          </div>
          <section>
            <div className="section-head">
              <h2>操作记录</h2>
              <small>最近 80 条</small>
            </div>
            {w.audit.map((a) => (
              <div key={a.id} className="audit-line">
                <strong>{a.action}</strong>
                <span>
                  {a.actor} · {a.note || a.resource.slice(0, 8)}
                </span>
                <small>{time(a.created)}</small>
              </div>
            ))}
          </section>
        </>
      )}
      {modal && (
        <Modal
          title={
            modal === "claim"
              ? "设置登录账号"
              : modal === "member"
                ? "添加成员"
                : "登录工作区"
          }
          onClose={() => setModal("")}
        >
          <form className="form" onSubmit={submit}>
            {modal === "member" && (
              <>
                <Field label="显示名称">
                  <input name="name" required />
                </Field>
                <Field label="成员角色">
                  <select name="role">
                    {["Editor", "Reviewer", "Publisher", "Viewer"].map((r) => (
                      <option key={r} value={r}>
                        {roleNames[r]}
                      </option>
                    ))}
                  </select>
                </Field>
              </>
            )}
            <Field
              label={
                modal === "login" ? "邮箱或用户名" : "团队用户名（不含 @）"
              }
            >
              <input
                name="login"
                minLength={3}
                maxLength={100}
                required
                autoComplete="username"
                pattern={
                  modal === "login"
                    ? "[A-Za-z0-9_.+@\\-]+"
                    : "[A-Za-z0-9_.+\\-]+"
                }
              />
            </Field>
            <Field label="密码（至少 8 位）">
              <input
                type="password"
                name="password"
                minLength={8}
                required
                autoComplete={
                  modal === "login" ? "current-password" : "new-password"
                }
              />
            </Field>
            <button className="primary" disabled={pending}>
              {modal === "login" ? "登录" : "保存"}
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}
