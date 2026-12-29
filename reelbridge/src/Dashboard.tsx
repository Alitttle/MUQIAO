import { useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronRight,
  Clapperboard,
  FileVideo,
  Languages,
  Plus,
  Upload,
} from "lucide-react";
import {
  epLabel,
  fileUrl,
  kinds,
  langs,
  states,
  time,
  type Workspace,
} from "./api";
import { Badge, Empty, Title, type Navigate } from "./ui";

type Props = {
  w: Workspace;
  go: Navigate;
  selected: string;
  choose: (id: string) => void;
};

export function Dashboard({ w, go, selected, choose }: Props) {
  const [draft, setDraft] = useState("");
  const recent = [...w.projects].sort(
    (a, b) => Number(a.archived) - Number(b.archived) || b.created - a.created,
  );
  const current =
    recent.find((p) => p.id === selected && !p.archived) ||
    recent.find((p) => !p.archived);
  const episodes = w.episodes.filter((e) => e.project === current?.id);
  const options = episodes.flatMap((ep) =>
    (current?.locales || []).flatMap((locale) => {
      const l = w.localizations.find(
        (o) => o.episode === ep.id && o.locale === locale,
      );
      return l ? [{ ep, loc: l }] : [];
    }),
  );
  const previous = current && localStorage.getItem("mq-last-" + current.id);
  const chosen =
    options.find((o) => o.loc.id === draft) ||
    options.find((o) => o.loc.id === previous) ||
    options[0];
  const ep = chosen?.ep,
    loc = chosen?.loc;
  const pending = w.media.filter((m) => m.review === "pending").length;
  const ready = w.media.find(
    (m) => m.loc === loc?.id && m.manifest.subtitle_version === loc.version,
  );
  const stage = !ep
    ? 0
    : ready?.review === "approved"
      ? 4
      : ready?.review === "pending"
        ? 3
        : loc.stage === "配音制作" || ready
          ? 2
          : 1;
  const canEdit = ["Owner", "Editor"].includes(w.user.role);
  const canReview = ["Owner", "Reviewer"].includes(w.user.role);
  const actions = [
    "上传第一集",
    "打开字幕编辑器",
    "继续配音",
    "查看成片",
    "下载交付文件",
  ];
  const waypoints = ["导入剧集", "翻译字幕", "配音合成", "审核成片", "交付"];
  const hint =
    ep?.state === "failed"
      ? "文件检测失败。请在制作任务中查看原因。"
      : ep?.state === "inspecting"
        ? "正在读取视频信息，请稍候。"
        : !ep?.source
          ? "先确认这集对白的语言，再识别或导入原文字幕。"
          : stage === 1
            ? loc.complete
              ? "逐句核对译文，审核后可为角色配音。"
              : "识别对白或导入字幕，翻译后即可校对。"
            : stage === 2
              ? "试听每段配音，全部通过后即可合成。"
              : stage === 3
                ? "成片已生成。检查字幕和声音，留下修改意见或通过审核。"
                : "成片已通过，可下载视频和配套字幕。";
  const openProject = (route: string) => {
    if (current) choose(current.id);
    go(route);
  };
  const openLoc = () => {
    if (ep.state === "failed") return go("tasks");
    if (stage === 4) return go("delivery");
    if (stage === 3) return go("review/" + ready!.id);
    openProject("studio/" + loc.id + "/" + (stage === 2 ? "voice" : "text"));
  };
  const release = new Map<string, number>();
  for (const post of w.publications)
    release.set(post.status, (release.get(post.status) ?? 0) + 1);
  return (
    <div className="desk">
      <Title
        title="工作区总览"
        sub={
          current
            ? "继续上次的制作，或开始一部新剧。"
            : "先建一个项目并上传视频，也可以直接翻译字幕文件。"
        }
      >
        {canEdit && (
          <button className="primary" onClick={() => go("projects/new")}>
            <Plus size={16} />
            新建项目
          </button>
        )}
      </Title>
      <div className="desk-first">
        <section className="desk-current">
          {ep && current ? (
            <>
              <div className="desk-image">
                {ep.sample || ep.poster ? (
                  <img
                    src={ep.sample ? "/station.jpg" : fileUrl(ep.poster!)}
                    alt={ep.title + " 剧照"}
                  />
                ) : (
                  <FileVideo size={36} />
                )}
              </div>
              <div className="desk-info">
                <small>
                  {ep.sample ? "样片 · " : ""}
                  {current.name}　/　{epLabel(ep.number)}
                </small>
                <h2>{ep.title}</h2>
                <label className="desk-choice">
                  <select
                    aria-label="继续制作的剧集与语言"
                    value={loc.id}
                    onChange={(e) => setDraft(e.target.value)}
                  >
                    {options.map(({ ep: e, loc: l }) => (
                      <option key={l.id} value={l.id}>
                        {epLabel(e.number)} · {langs[l.locale]} · {l.stage}
                      </option>
                    ))}
                  </select>
                </label>
                <p>{hint}</p>
                <button className="primary" onClick={openLoc}>
                  {ep.state === "failed" ? "查看任务" : actions[stage]}
                  <ArrowRight size={16} />
                </button>
              </div>
            </>
          ) : (
            <div className="desk-start">
              <h2>{current ? current.name : "从第一集开始"}</h2>
              <p>
                {current
                  ? "可以批量上传剧集。之后为每集选择字幕语言。"
                  : "一个项目对应一部剧。创建时选择目标语言，之后可以随时增加市场。"}
              </p>
              {canEdit ? (
                <button
                  onClick={() =>
                    openProject(current ? "projects/upload" : "projects/new")
                  }
                >
                  {current ? "上传第一集" : "创建第一个项目"}
                  <ArrowRight size={15} />
                </button>
              ) : (
                <small>请联系项目编辑添加剧集。</small>
              )}
            </div>
          )}
          <ol className="desk-progress">
            {waypoints.map((label, i) => (
              <li
                key={label}
                aria-current={i === stage ? "step" : undefined}
                className={i < stage ? "done" : ""}
              >
                <span>{i < stage ? <Check size={14} /> : i + 1}</span>
                {label}
              </li>
            ))}
          </ol>
        </section>
        <section className="desk-quick">
          <h2>快速开始</h2>
          {canEdit && (
            <button onClick={() => go("convert")}>
              <Languages size={19} />
              <span>
                <strong>字幕快译</strong>
                <small>SRT / VTT 互译，无需视频</small>
              </span>
              <ChevronRight size={16} />
            </button>
          )}
          {canEdit && (
            <button
              onClick={() =>
                openProject(current ? "projects/upload" : "projects/new")
              }
            >
              <Upload size={18} />
              <span>
                <strong>上传剧集</strong>
                <small>
                  {current
                    ? "添加到《" + current.name + "》"
                    : "先创建项目，再上传视频"}
                </small>
              </span>
              <ChevronRight size={16} />
            </button>
          )}
          <button onClick={() => go("projects")}>
            <Clapperboard size={19} />
            <span>
              <strong>打开项目工作台</strong>
              <small>选择剧集、切换语言版本</small>
            </span>
            <ChevronRight size={16} />
          </button>
        </section>
      </div>
      <div className="desk-counts">
        {(
          [
            ["项目", w.projects.length, "projects"],
            ["剧集", w.episodes.length, "assets"],
            [canReview ? "待审成片" : "等待审核", pending, "review"],
            ["失败任务", w.job_counts.failed ?? 0, "tasks"],
          ] as const
        ).map(([name, n, path]) => (
          <button key={path} onClick={() => go(path)}>
            <span>{name}</span>
            <strong>{n}</strong>
          </button>
        ))}
      </div>
      <div className="desk-lists">
        <section>
          <h2>最近项目</h2>
          {recent.length ? (
            recent.slice(0, 5).map((p) => {
              const list = w.episodes.filter((e) => e.project === p.id);
              const poster = list.find((e) => e.poster);
              return (
                <button
                  className="mq-dash-row"
                  key={p.id}
                  onClick={() => {
                    choose(p.id);
                    go("projects");
                  }}
                >
                  {poster?.poster ? (
                    <img src={fileUrl(poster.poster)} alt="" />
                  ) : (
                    <Clapperboard size={17} />
                  )}
                  <span className="desk-grow">
                    <strong>{p.name}</strong>
                    <small>
                      {list.length} 集 ·{" "}
                      {p.locales.map((l) => langs[l]).join("、")}
                      {p.archived ? " · 已归档" : ""}
                    </small>
                  </span>
                  <ArrowUpRight size={16} />
                </button>
              );
            })
          ) : (
            <Empty>创建项目后，剧集和语言版本会显示在这里。</Empty>
          )}
        </section>
        <section>
          <h2>最近生产任务</h2>
          {w.jobs.length ? (
            w.jobs.slice(0, 5).map((j) => (
              <button
                className="mq-dash-row"
                key={j.id}
                onClick={() => go("tasks")}
              >
                <span>
                  <strong>
                    {kinds[j.kind] ?? j.kind}　
                    {
                      langs[
                        w.localizations.find((l) => l.id === j.loc)?.locale ||
                          ""
                      ]
                    }
                  </strong>
                  <small>
                    {w.episodes.find((e) => e.id === j.episode)?.title} ·{" "}
                    {time(j.created)}
                  </small>
                </span>
                <Badge value={j.state} />
              </button>
            ))
          ) : (
            <Empty>上传、翻译和配音的进度会显示在这里。</Empty>
          )}
        </section>
      </div>
      <details className="desk-more">
        <summary>发布状态与 AI 用量记录</summary>
        <div className="desk-lists">
          <section>
            <h2>发布状态</h2>
            {release.size ? (
              [...release].map(([state, count]) => (
                <div key={state} className="mq-dash-row">
                  <span>{states[state] || state}</span>
                  <b>{count}</b>
                </div>
              ))
            ) : (
              <Empty>暂无发布稿。</Empty>
            )}
            <button className="text-button" onClick={() => go("publish")}>
              查看发布任务
              <ArrowUpRight size={16} />
            </button>
          </section>
          <section>
            <h2>AI 用量记录</h2>
            {w.ai_usage.length ? (
              w.ai_usage.map((a) => (
                <div className="mq-dash-row" key={a.kind + a.provider}>
                  <span>
                    {kinds[a.kind]} · {a.provider}
                    <small>累计处理 {Math.round(a.seconds)} 秒</small>
                  </span>
                  {a.calls} 次
                </div>
              ))
            ) : (
              <Empty>暂无制作记录。</Empty>
            )}
          </section>
        </div>
      </details>
    </div>
  );
}
