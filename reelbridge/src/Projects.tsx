import { preference } from "./preferences";
import { ReferenceFields, checkGlossary, getVoices } from "./ReferenceFields";
import { nextStep } from "./nextStep";
import { SourceLanguage } from "./SourceLanguage";
import { ProjectResources } from "./ProjectResources";
import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Archive,
  ArrowUpRight,
  SlidersHorizontal,
  Clapperboard,
  Globe2,
  Play,
  Plus,
  Settings2,
  Upload,
} from "lucide-react";
import {
  api,
  detail,
  duration,
  epLabel,
  fileUrl,
  langs,
  upload,
  time,
  type Project,
  type Workspace,
} from "./api";
import {
  Empty,
  Field,
  Modal,
  Problem,
  Title,
  type Navigate,
  type Notify,
} from "./ui";

import {
  AssetList,
  ProjectPulse,
  ProjectShelf,
  Totals,
  VersionWorkflow,
  projectActivity,
} from "./ProjectOverview";

type Props = {
  view: "projects" | "assets" | "versions";
  initial?: string;
  w: Workspace;
  selected: string;
  choose: (id: string) => void;
  go: Navigate;
  refresh: () => Promise<void>;
  notify: Notify;
  onDirty: (v: boolean) => void;
};

function ProjectForm({
  w,
  p: initial,
  onDirty,
  done,
  close,
}: {
  w: Workspace;
  p?: Project;
  onDirty: Props["onDirty"];
  done: (id: string) => Promise<void>;
  close: () => void;
}) {
  const [p] = useState(initial);
  const [name, setName] = useState(p?.name ?? "");
  const [context, setContext] = useState(p?.context ?? "");
  const [locales, setLocales] = useState<string[]>(p?.locales ?? ["es-MX"]);
  const [source, setSource] = useState(p?.source ?? "");
  const [glossary, setGlossary] = useState(p?.glossary ?? "");
  const [voices, setVoices] = useState(
    Object.entries(p?.voices ?? {})
      .map(([k, v]) => k + " = " + v)
      .join("\n"),
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lockMarkets = p && w.episodes.some((ep) => ep.project === p.id);
  const changed =
    name !== (p?.name ?? "") ||
    context !== (p?.context ?? "") ||
    source !== (p?.source ?? "") ||
    glossary !== (p?.glossary ?? "") ||
    voices !==
      Object.entries(p?.voices ?? {})
        .map(([k, v]) => k + " = " + v)
        .join("\n") ||
    locales.join() !== (p?.locales ?? ["es-MX"]).join();
  useEffect(() => {
    onDirty(changed || busy);
    return () => onDirty(false);
  }, [changed, busy, onDirty]);
  function cancel() {
    if (!busy && (!changed || confirm("放弃尚未保存的项目设置？"))) close();
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const map = getVoices(voices);
      if (!name.trim()) throw Error("请填写项目名称。");
      if (glossary !== p?.glossary) checkGlossary(glossary);
      const previous = p
        ? {
            name: p.name,
            context: p.context,
            source: p.source,
            locales: p.locales,
            glossary: p.glossary,
            voices: p.voices,
          }
        : undefined;
      const data = await api<{ id: string }>(
        p ? "/projects/" + p.id : "/projects",
        p ? "PUT" : "POST",
        {
          name: name.trim(),
          context,
          source,
          glossary,
          voices: map,
          locales,
          previous,
        },
      );
      onDirty(false);
      await done(data.id);
    } catch (e) {
      setError(detail(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={p ? "项目资料" : "新建项目"} onClose={cancel}>
      <form onSubmit={submit} className="form mq-project-form">
        <Field label="项目名称">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={140}
            data-initial-focus=""
          />
        </Field>
        <fieldset>
          <legend>目标市场 · 可多选</legend>
          <div className="check-grid">
            {Object.entries(w.markets).map(([l, m]) => (
              <label key={l}>
                <input
                  type="checkbox"
                  checked={locales.includes(l)}
                  disabled={busy || !!(lockMarkets && p?.locales.includes(l))}
                  onChange={() =>
                    setLocales(
                      locales.includes(l)
                        ? locales.filter((k) => k !== l)
                        : [...locales, l],
                    )
                  }
                />
                {m} <small>{langs[l]}</small>
              </label>
            ))}
          </div>
        </fieldset>
        {!locales.length ? (
          <small role="alert">请至少选择一个目标市场。</small>
        ) : lockMarkets ? (
          <small>
            已有剧集会保留原市场。新增市场后，各集都会增加对应的语言版本。
          </small>
        ) : !p ? (
          <small>创建后可一次上传多集。稍后也可以增加目标市场。</small>
        ) : null}
        <details className="mq-context-edit" open={p ? true : undefined}>
          <summary>
            {p ? "原片与翻译背景" : "添加剧情与原声提示（选填）"}
          </summary>
          <div className="form">
            <Field label="原片的对白语言（选填）">
              <SourceLanguage
                value={source}
                onChange={setSource}
                placeholder="上传后识别"
              />
            </Field>
            <Field label="剧情与翻译上下文">
              <textarea
                value={context}
                maxLength={4000}
                onChange={(e) => setContext(e.target.value)}
                rows={3}
                placeholder="人物关系、时代背景、台词口吻"
              />
            </Field>
          </div>
        </details>
        {p && (
          <>
            <ReferenceFields
              value={glossary}
              change={setGlossary}
              markets={locales}
              disabled={busy}
            />
            <ReferenceFields
              value={voices}
              change={setVoices}
              voice
              markets={locales}
              disabled={busy}
            />
          </>
        )}
        <Problem text={error} />
        <div className="actions end">
          <button type="button" onClick={cancel} disabled={busy}>
            取消
          </button>
          <button
            className="primary"
            disabled={busy || !locales.length || !name.trim()}
          >
            {p ? "保存项目" : "创建项目"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function Uploader({
  p,
  onDirty,
  refresh,
  close,
}: {
  p: Project;
  onDirty: Props["onDirty"];
  refresh: () => Promise<void>;
  close: () => void;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [rights, setRights] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [active, setActive] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    onDirty(!!files.length || busy);
    return () => onDirty(false);
  }, [files, busy, onDirty]);
  function add(items: File[]) {
    if (busy || !items.length) return;
    const next = [...files],
      rejected: string[] = [];
    for (const f of items) {
      const issue = !/\.(mp4|mov|mkv|webm)$/i.test(f.name)
        ? "格式不支持"
        : !f.size
          ? "文件为空"
          : f.size > 250 * 1024 * 1024
            ? "超过 250 MiB"
            : next.some(
                  (x) =>
                    x.name === f.name &&
                    x.size === f.size &&
                    x.lastModified === f.lastModified,
                )
              ? "已在列表"
              : "";
      if (issue) rejected.push(f.name + "（" + issue + "）");
      else next.push(f);
    }
    if (next.length !== files.length) {
      const sorted = next
        .slice(files.length)
        .sort((a, b) =>
          a.name.localeCompare(b.name, "zh-CN", { numeric: true }),
        );
      setFiles([...files, ...sorted]);
      setRights(false);
    }
    setError(
      rejected.length
        ? "已跳过 " +
            rejected.length +
            " 个文件。" +
            rejected.slice(0, 3).join("、")
        : "",
    );
    if (input.current) input.current.value = "";
  }
  function move(index: number, dir: number) {
    const next = [...files];
    const [item] = next.splice(index, 1);
    next.splice(index + dir, 0, item);
    setFiles(next);
  }
  async function send() {
    setBusy(true);
    setError("");
    let finished = 0;
    try {
      for (const f of files) {
        setActive(f.name);
        setProgress(0);
        const form = new FormData();
        form.set("file", f);
        form.set("rights", String(rights));
        await upload("/projects/" + p.id + "/episodes", form, setProgress);
        finished++;
        setFiles((list) => list.filter((x) => x !== f));
      }
      await refresh();
      close();
    } catch (e) {
      setError((finished ? "已收下 " + finished + " 集。" : "") + detail(e));
      try {
        await refresh();
      } catch {
        /* Keep the original error and pending file list. */
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title="上传剧集"
      onClose={() => {
        if (!busy) close();
      }}
    >
      <div className="form">
        <p className="muted">
          {p.name} · 单集最长 5 分钟，每个文件最多 250 MiB。
        </p>
        <input
          ref={input}
          className="sr-only"
          aria-label="选择剧集文件"
          type="file"
          accept=".mp4,.mov,.mkv,.webm"
          multiple
          disabled={busy}
          onChange={(e) => add(Array.from(e.target.files ?? []))}
        />
        <button
          className="dropzone"
          disabled={busy}
          onClick={() => input.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (!busy) add(Array.from(e.dataTransfer.files));
          }}
        >
          <Upload size={26} />
          <strong>选择或拖入视频</strong>
          <span>MP4、MOV、MKV、WebM · 可批量上传</span>
        </button>
        {files.length > 1 && (
          <small>本批视频按文件名排序。可以在上传前调整先后顺序。</small>
        )}
        {files.map((f, i) => (
          <div
            className="file-line mq-upload-order"
            key={f.name + ":" + f.size + ":" + f.lastModified}
          >
            {files.length > 1 && <strong>{i + 1}</strong>}
            <span>{f.name}</span>
            <small>{(f.size / 1048576).toFixed(1)} MiB</small>
            {files.length > 1 && (
              <div className="actions">
                <button
                  aria-label={"上移 " + f.name}
                  className="icon"
                  disabled={busy || i === 0}
                  onClick={() => move(i, -1)}
                >
                  <ArrowUp size={14} />
                </button>
                <button
                  aria-label={"下移 " + f.name}
                  className="icon"
                  disabled={busy || i === files.length - 1}
                  onClick={() => move(i, 1)}
                >
                  <ArrowDown size={14} />
                </button>
              </div>
            )}
            <button
              disabled={busy}
              onClick={() => setFiles(files.filter((x) => x !== f))}
            >
              移除
            </button>
          </div>
        ))}
        <label className="check">
          <input
            type="checkbox"
            checked={rights}
            disabled={busy}
            onChange={(e) => setRights(e.target.checked)}
          />
          我有权处理、翻译、配音及发行所选素材。
        </label>
        {busy && (
          <div role="status">
            {active} · {progress}%<progress max={100} value={progress} />
          </div>
        )}
        <Problem text={error} />
        <div className="actions end">
          <button
            className="primary"
            disabled={!files.length || !rights || busy}
            onClick={send}
          >
            上传并检测{files.length ? "（" + files.length + " 集）" : ""}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function playOpenedSample(player: HTMLVideoElement | null) {
  if (player)
    void player.play().catch(() => {
      /* Native controls remain available. */
    });
}

export function Projects({
  w,
  selected,
  choose,
  go,
  refresh,
  notify,
  view,
  initial,
  onDirty,
}: Props) {
  const [modal, setModal] = useState("");
  const [filter, setFilter] = useState("");
  const [showArchived, setArchived] = useState(false);
  const [exampleNumber, setExampleNumber] = useState(1);
  const [exampleLocale, setExampleLocale] = useState("es-MX");
  const p = w.projects.find((x) => x.id === selected);
  const episodes = w.episodes.filter((e) => e.project === p?.id);
  const locs = w.localizations.filter((l) =>
    episodes.some((e) => e.id === l.episode),
  );
  const done = locs.filter((l) => l.stage === "成片已通过").length;
  const overview = view === "projects";
  const activity = p && projectActivity(w, p);
  const sample = episodes.some((e) => e.sample);
  const currentSample = episodes.some(
    (e) => e.sample && e.filename === w.sample_edition,
  );
  const canEdit = ["Owner", "Editor"].includes(w.user.role);
  const live = canEdit && !p?.archived;
  useEffect(() => {
    if (view !== "projects" || !initial) return;
    if (initial === "new" && canEdit) setModal("new");
    if (initial === "upload" && live && p) setModal("upload");
    go("projects");
  }, [view, initial]);
  const list = w.projects.filter(
    (x) => showArchived || !x.archived || x.id === selected,
  );
  const last = p && preference("mq-last-" + p.id);
  const first =
    locs.find((l) => l.id === last) ??
    locs.find(
      (l) => l.episode === episodes[0]?.id && l.locale === p?.locales[0],
    ) ??
    locs[0];
  const selectedEp = episodes.find((ep) => ep.id === first?.episode);
  const resume = first && selectedEp ? nextStep(w, selectedEp, first) : null;
  const [market, showMarket] = useState("");
  const activeMarket = p?.locales.includes(market) ? market : "";
  const visibleLocales = activeMarket ? [activeMarket] : (p?.locales ?? []);
  useEffect(() => {
    setFilter("");
    showMarket("");
  }, [selected]);
  async function saved(id: string) {
    await refresh();
    choose(id);
    const isNew = modal === "new";
    setModal(isNew ? "upload" : "");
    notify(
      isNew ? "项目已创建。现在可上传第一集，也可以稍后再传。" : "项目已保存。",
    );
  }
  async function archive() {
    try {
      await api(
        "/projects/" + p!.id + "/archive?archived=" + !p!.archived,
        "POST",
      );
      await refresh();
      setModal("");
    } catch (e) {
      notify(detail(e));
    }
  }
  return (
    <>
      <Title
        title={
          overview
            ? "项目工作台"
            : view === "assets"
              ? "剧集与素材"
              : "多语言版本"
        }
        sub={
          overview
            ? "项目进度、剧集与各市场的交付状态"
            : view === "assets"
              ? "查看项目原片、媒体规格与检测结果"
              : "按剧集和目标市场查看本地化版本"
        }
      >
        <button onClick={() => setModal("new")} disabled={!canEdit}>
          <Plus size={16} />
          新建项目
        </button>
        {p && (
          <button
            className="primary"
            onClick={() => setModal("upload")}
            disabled={!live}
          >
            <Upload size={16} />
            上传剧集
          </button>
        )}
      </Title>
      {!p ? (
        <div className="mq-project-empty">
          <h2>{canEdit ? "从手上的文件开始" : "工作区还没有项目"}</h2>
          <p>
            {canEdit
              ? "单集视频可以直接导入，系统会建立项目。要一次管理多集、多个语言版本，请选「新建项目」。"
              : "项目所有者或编辑添加剧集后，可以在这里查看各语言的进度。"}
          </p>
          {canEdit && (
            <div className="actions">
              <button className="primary" onClick={() => go("start")}>
                导入一集视频
              </button>
              <button onClick={() => go("convert")}>只翻译字幕</button>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="project-picker">
            <label>
              当前项目{" "}
              <select value={selected} onChange={(e) => choose(e.target.value)}>
                {list.map((x) => (
                  <option value={x.id} key={x.id}>
                    {x.name}
                    {x.archived ? "（已归档）" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => setArchived(e.target.checked)}
              />
              显示归档
            </label>
          </div>
          {overview && (
            <ProjectShelf
              w={w}
              projects={list}
              selected={selected}
              choose={choose}
            />
          )}
          {overview && (
            <div className="project-spotlight">
              <section className="project-card" aria-label="项目概况">
                <div className="cover">
                  {sample ? (
                    <img
                      src="/station.jpg"
                      alt="《末班站台》剧照，雨夜站台上的两名角色"
                    />
                  ) : episodes[0]?.poster ? (
                    <img
                      src={fileUrl(episodes[0].poster)}
                      alt={p.name + "片帧"}
                    />
                  ) : (
                    <Clapperboard size={54} />
                  )}
                  <div className="cover-caption">
                    <span className="cover-status">
                      <span />
                      {p.archived ? "已归档" : "当前项目"}
                    </span>
                    <h2>{p.name}</h2>
                    {sample && <span lang="en">The Last Platform</span>}
                  </div>
                  {sample && (
                    <button
                      className="cover-play"
                      onClick={() =>
                        currentSample ? setModal("sample") : go("sample")
                      }
                    >
                      <Play size={15} fill="currentColor" />
                      {currentSample ? "观看样片" : "体验新版样片"}
                    </button>
                  )}
                </div>
                <div className="project-intro">
                  <div className="row spread">
                    <span className="project-section-label">项目资料</span>
                    <button
                      className="icon"
                      aria-label="项目资料"
                      disabled={!live}
                      onClick={() => setModal("edit")}
                    >
                      <SlidersHorizontal size={15} />
                    </button>
                  </div>
                  <p>{p.context || "可在项目资料中补充角色关系与用词习惯。"}</p>
                  <div className="meta">
                    <span>
                      <Clapperboard size={15} />
                      {episodes.length} 集
                    </span>
                    <span>
                      <Globe2 size={15} />
                      {p.locales.map((l) => w.markets[l] || l).join("、")}
                    </span>
                    <span>{activity?.pending ?? 0} 项待办</span>
                  </div>
                  <div className="project-foot">
                    <span>
                      已审核成片{" "}
                      <b>
                        {done} / {locs.length}
                      </b>
                    </span>
                    <div className="actions">
                      {resume && !p.archived ? (
                        <button
                          className="text-button strong"
                          onClick={() => go(resume.route)}
                          title={resume.hint}
                        >
                          {resume.label}
                          <ArrowUpRight size={14} />
                        </button>
                      ) : !episodes.length && live ? (
                        <button
                          className="text-button"
                          onClick={() => setModal("upload")}
                        >
                          上传第一集 <ArrowUpRight size={14} />
                        </button>
                      ) : null}
                    </div>
                  </div>
                  <progress
                    className="rb-project-progress"
                    aria-label="本项目已审核成片比例"
                    max={locs.length || 1}
                    value={done}
                  />
                  {activity && (
                    <small className="project-updated">
                      {first && selectedEp && !p.archived
                        ? epLabel(selectedEp.number) +
                          " · " +
                          langs[first.locale] +
                          " · "
                        : ""}
                      最近活动 · {time(activity.latest)}
                    </small>
                  )}
                </div>
              </section>
              <ProjectPulse w={w} go={go} />
            </div>
          )}
          {view === "assets" && (
            <AssetList w={w} episodes={episodes} go={go} initial={initial} />
          )}
          {view === "assets" && <ProjectResources key={p.id} p={p} w={w} />}
          {view !== "assets" && (
            <section className="rb-card rb-matrix">
              <div className="section-head">
                <div>
                  <h2>剧集与语言版本</h2>
                  <p>点击语言版本，继续校对、配音或审核。</p>
                </div>
                <div className="actions mq-project-filter">
                  {p.locales.length > 1 && (
                    <select
                      value={activeMarket}
                      aria-label="筛选目标语言"
                      onChange={(e) => showMarket(e.target.value)}
                    >
                      <option value="">所有语言</option>
                      {p.locales.map((l) => (
                        <option key={l} value={l}>
                          {langs[l]}
                        </option>
                      ))}
                    </select>
                  )}
                  <input
                    className="search"
                    type="search"
                    aria-label="搜索剧集"
                    placeholder="搜索剧集…"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  />
                </div>
              </div>
              <div
                className="matrix"
                style={
                  { "--locales": visibleLocales.length } as React.CSSProperties
                }
              >
                <div className="matrix-row matrix-head">
                  <span>剧集</span>
                  {visibleLocales.map((l) => (
                    <span key={l}>
                      {w.markets[l]}
                      <small>{langs[l]}</small>
                    </span>
                  ))}
                </div>
                {episodes
                  .filter((e) =>
                    (e.title + " " + epLabel(e.number))
                      .toLowerCase()
                      .includes(filter.toLowerCase()),
                  )
                  .map((ep) => (
                    <div key={ep.id} className="matrix-row">
                      <div className="episode-name">
                        {ep.poster ? (
                          <img src={fileUrl(ep.poster)} alt="" />
                        ) : (
                          <Clapperboard size={24} />
                        )}
                        <div>
                          <strong>{ep.title}</strong>
                          <small>
                            {epLabel(ep.number)} · {duration(ep.meta.duration)}{" "}
                            · {langs[ep.source] || ep.source || "待确认源语言"}
                          </small>
                        </div>
                      </div>
                      {visibleLocales.map((locale) => {
                        const l = locs.find(
                          (x) => x.episode === ep.id && x.locale === locale,
                        );
                        const action = l ? nextStep(w, ep, l) : null;
                        const status = p.archived ? l?.stage : action?.progress;
                        return (
                          <button
                            className="market-cell"
                            key={locale}
                            disabled={!l}
                            data-progress={action?.stage}
                            onClick={() =>
                              l &&
                              go(
                                p.archived
                                  ? "studio/" + l.id + "/text"
                                  : action!.route,
                              )
                            }
                            title={action?.hint}
                            aria-label={[
                              ep.title,
                              w.markets[locale],
                              status,
                              p.archived ? "查看记录" : action?.label,
                            ].join(" ")}
                          >
                            <span className="market-on-phone">
                              {langs[locale]} · {w.markets[locale]}
                            </span>
                            <span className="mq-market-info">
                              <strong>
                                <i
                                  className={
                                    "stage-mark " +
                                    (l?.version ? "has-version" : "")
                                  }
                                />
                                {status || "待制作"}
                              </strong>
                              <small>
                                {p.archived
                                  ? "查看记录"
                                  : l?.version
                                    ? "V" +
                                      l.version +
                                      " · " +
                                      (action?.stage === 1 && l.complete
                                        ? l.segments + " 句"
                                        : action?.label)
                                    : action?.label}
                              </small>
                            </span>
                            <ArrowUpRight size={14} />
                          </button>
                        );
                      })}
                    </div>
                  ))}
              </div>
              {!episodes.length && (
                <Empty>上传第一集，系统会为所选市场分别建立语言版本。</Empty>
              )}
              {episodes.length > 0 &&
                !episodes.some((e) =>
                  (e.title + " " + epLabel(e.number))
                    .toLowerCase()
                    .includes(filter.toLowerCase()),
                ) && (
                  <Empty>
                    没有匹配的剧集。
                    <button
                      className="text-button"
                      onClick={() => setFilter("")}
                    >
                      清除搜索
                    </button>
                  </Empty>
                )}
            </section>
          )}
          {view === "versions" && (
            <VersionWorkflow w={w} p={p} episodes={episodes} go={go} />
          )}
          {overview && (
            <details className="mq-project-team">
              <summary>项目成员与制作职责</summary>
              <ProjectResources key={p.id} p={p} w={w} team />
            </details>
          )}
          {overview && (
            <details className="mq-project-team">
              <summary>工作区统计</summary>
              <Totals w={w} />
            </details>
          )}
          {overview && (
            <section className="project-bottom rb-card">
              <div>
                <div className="row spread">
                  <h2>项目术语</h2>
                  <button
                    className="text-button"
                    onClick={() => go("glossary")}
                  >
                    {live ? "管理译法" : "查看译法"} <ArrowUpRight size={14} />
                  </button>
                </div>
                <p className="preserve">
                  {p.glossary || "在项目资料中添加角色名称与地区译法。"}
                </p>
              </div>
              <div>
                <div className="row spread">
                  <h2>角色声线</h2>
                  <button className="text-button" onClick={() => go("voices")}>
                    {live ? "设置与试听" : "查看声线"}{" "}
                    <ArrowUpRight size={14} />
                  </button>
                </div>
                {Object.entries(p.voices).length ? (
                  Object.entries(p.voices).map(([n, v]) => (
                    <span key={n} className="role-chip">
                      {n} · 声线 {v}
                    </span>
                  ))
                ) : (
                  <p>在项目资料中设置跨集复用的角色声线。</p>
                )}
              </div>
            </section>
          )}
          {overview && w.user.role === "Owner" && (
            <button
              className="text-button subtle"
              onClick={() => setModal("archive")}
            >
              <Archive size={15} />
              {p.archived ? "恢复项目" : "归档项目"}
            </button>
          )}
        </>
      )}
      {(modal === "new" || modal === "edit") && (
        <ProjectForm
          onDirty={onDirty}
          w={w}
          p={modal === "edit" ? p : undefined}
          done={saved}
          close={() => setModal("")}
        />
      )}
      {modal === "upload" && p && (
        <Uploader
          onDirty={onDirty}
          p={p}
          close={() => setModal("")}
          refresh={refresh}
        />
      )}
      {modal === "sample" && (
        <Modal title="观看本地化样片" onClose={() => setModal("")}>
          <div className="form-pair">
            <Field label="示例剧集">
              <select
                value={exampleNumber}
                onChange={(e) => setExampleNumber(Number(e.target.value))}
              >
                {episodes
                  .filter((e) => e.sample)
                  .map((e) => (
                    <option value={e.number} key={e.id}>
                      {epLabel(e.number)} · {e.title}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="示例市场">
              <select
                value={exampleLocale}
                onChange={(e) => setExampleLocale(e.target.value)}
              >
                {Object.entries(w.markets).map(([l, m]) => (
                  <option value={l} key={l}>
                    {m} · {l}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <video
            ref={playOpenedSample}
            controls
            playsInline
            preload="auto"
            className="master-video"
            aria-label="已验证的本地化样片"
            src={"/api/v1/examples/" + exampleNumber + "/" + exampleLocale}
          />
          <p className="muted">
            36 秒 AI 短剧 · {langs[exampleLocale]}配音与字幕 · 预制示例
          </p>
        </Modal>
      )}
      {modal === "archive" && p && (
        <Modal
          title={p.archived ? "恢复项目" : "归档项目"}
          onClose={() => setModal("")}
        >
          <p>
            《{p.name}》
            {p.archived
              ? "将恢复制作。"
              : "将转为只读，素材和历史成片均可查看。"}
          </p>
          <div className="actions end">
            <button onClick={() => setModal("")}>取消</button>
            <button className="primary" onClick={archive}>
              确认{p.archived ? "恢复" : "归档"}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
