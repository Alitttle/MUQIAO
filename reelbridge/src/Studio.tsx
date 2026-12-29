import { Audition } from "./Audition";
import { useTranslationMode } from "./TranslationMode";
import { SourceLanguage } from "./SourceLanguage";
import { useEffect, useRef, useState } from "react";
import {
  AudioLines,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  MoreHorizontal,
  Film,
  Languages,
  ListFilter,
  ArrowRight,
  SlidersHorizontal,
  ScanFace,
  Plus,
  Save,
  Upload,
} from "lucide-react";
import {
  api,
  apiRoot,
  detail,
  duration,
  epLabel,
  fileUrl,
  langs,
  kinds,
  states,
  parseSubs,
  suspectTranslation,
  upload,
  type Cue,
  type StudioData,
  type Workspace,
} from "./api";
import {
  Badge,
  Empty,
  Field,
  Loading,
  Modal,
  Problem,
  useAction,
  type Navigate,
  type Notify,
} from "./ui";

import { ConvertRevision } from "./ConvertRevision";
import { StudioPreview } from "./StudioPreview";
import { StudioReferences, LipStudy } from "./StudioReferences";
import "./studio-workbench.css";

type Props = {
  lid: string;
  tab: string;
  w: Workspace;
  go: Navigate;
  refresh: () => Promise<void>;
  notify: Notify;
  onDirty: (value: boolean) => void;
  focusTool?: string;
};
const pages = [
  ["text", "语言与字幕"],
  ["voice", "片段配音"],
  ["make", "成片合成"],
];

export function Studio({
  lid,
  tab,
  w,
  go,
  refresh,
  notify,
  onDirty,
  focusTool,
}: Props) {
  const { mode, control } = useTranslationMode(w.context_mt);
  const [data, setData] = useState<StudioData | null>(null),
    [version, setVersion] = useState(""),
    [epoch, reload] = useState(0),
    [err, setErr] = useState("");
  const [cues, setCues] = useState<Cue[]>([]),
    [active, setActive] = useState(0),
    [dirty, setDirty] = useState(false),
    [source, setSource] = useState("");
  const [position, setPosition] = useState(0),
    [modal, setModal] = useState(""),
    [voice, setVoice] = useState("project"),
    [speed, setSpeed] = useState(1),
    [filter, setFilter] = useState("");
  const [takes, setTakes] = useState<Record<string, string>>({}),
    [bg, setBg] = useState(""),
    [rights, setRights] = useState(false);
  const [record, setRecord] = useState<File | null>(null),
    [recordError, setRecordError] = useState("");
  const [quality, setQuality] = useState("standard");
  const [returnTarget, setReturnTarget] = useState<{
      path: string;
      title: string;
    } | null>(null),
    [reason, setReason] = useState("");
  const video = useRef<HTMLVideoElement>(null),
    input = useRef<HTMLInputElement>(null),
    dirtyRef = useRef(false),
    editBase = useRef<string | null>(null);
  const loc = w.localizations.find((x) => x.id === lid),
    ep = w.episodes.find((e) => e.id === loc?.episode),
    pr = w.projects.find((p) => p.id === ep?.project);
  const sibling = w.localizations.filter((l) => l.episode === ep?.id);
  const jobs = w.jobs.filter(
    (j) =>
      j.loc === lid ||
      (j.episode === ep?.id && ["asr", "inspect"].includes(j.kind)),
  );
  const stamp = jobs.map((j) => j.id + j.state).join(":");
  const editor = !pr?.archived && ["Owner", "Editor"].includes(w.user.role),
    reviewer = !pr?.archived && ["Owner", "Reviewer"].includes(w.user.role);
  const { run, pending } = useAction(async () => {
    await refresh();
    reload((x) => x + 1);
  }, notify);
  function mark(value: boolean) {
    dirtyRef.current = value;
    setDirty(value);
    onDirty(value);
  }
  useEffect(() => () => onDirty(false), [onDirty]);
  useEffect(() => {
    let live = true;
    api<StudioData>(
      "/localizations/" + lid + (version ? "?revision=" + version : ""),
    )
      .then((d) => {
        if (!live) return;
        setData(d);
        setErr("");
        if (!dirtyRef.current) {
          setCues(d.revision?.segments ?? d.transcript);
          editBase.current = d.versions[0]?.id ?? null;
          setActive((n) =>
            Math.min(
              n,
              Math.max(
                0,
                (d.revision?.segments.length ?? d.transcript.length) - 1,
              ),
            ),
          );
        }
      })
      .catch((e) => {
        if (live) setErr(detail(e));
      });
    return () => {
      live = false;
    };
  }, [lid, version, epoch, stamp, ep?.source]);
  useEffect(() => {
    setSource(ep?.source || ep?.detection.language || pr?.source || "");
  }, [ep?.id, ep?.source, ep?.detection.language, pr?.source]);
  const hasData = Boolean(data);
  const waitingForRender = useRef(false);
  const completed = w.media.find(
    (m) => m.loc === lid && m.revision === data?.revision?.id,
  );
  const renderRunning = jobs.some(
    (j) => j.kind === "render" && ["queued", "running"].includes(j.state),
  );
  useEffect(() => {
    if (tab !== "make") return;
    if (renderRunning) {
      waitingForRender.current = true;
      return;
    }
    if (
      waitingForRender.current &&
      completed &&
      jobs.find((j) => j.kind === "render")?.state === "succeeded"
    ) {
      document
        .querySelector(".rb-rendered")
        ?.scrollIntoView({ block: "center" });
      notify("审核片已生成。请播放视频，检查配音和字幕。");
    }
    waitingForRender.current = false;
  }, [tab, renderRunning, completed?.id, stamp, notify]);
  useEffect(() => {
    if (!hasData || !focusTool) return;
    const target = document.getElementById("tool-" + focusTool);
    target?.scrollIntoView({ block: "center" });
    target?.focus({ preventScroll: true });
  }, [hasData, focusTool]);
  if (!loc || !ep || !pr)
    return <Empty>请从项目中选择一个剧集和目标市场。</Empty>;
  if (!data)
    return err ? (
      <>
        <Problem text={err} />
        <button onClick={() => reload((x) => x + 1)}>重试</button>
      </>
    ) : (
      <Loading />
    );
  const revision = data.revision,
    approved =
      revision?.review === "approved" && revision.language === ep.source,
    cue = cues[active],
    total = ep.meta.duration ?? 0;
  const saveBlocked = pr.archived
    ? "项目已归档，恢复项目后即可编辑字幕。"
    : !editor
      ? "当前成员没有字幕编辑权限。"
      : ep.state !== "ready"
        ? "媒体检测完成后才能保存字幕版本。"
        : !ep.source
          ? "请先确认本集源语言。片段源语言只用于当前这段对白。"
          : pending
            ? "正在处理，请稍候。"
            : "";
  const currentTakes = data.takes.filter((t) => t.cue === cue?.key);
  const chosen = Object.fromEntries(
    (revision?.segments ?? []).flatMap((c) => {
      const preferred = takes[c.key];
      const t =
        data.takes.find(
          (t) => t.id === preferred && t.cue === c.key && t.approved,
        ) ?? data.takes.find((t) => t.cue === c.key && t.approved);
      return t ? [[c.key, t.id]] : [];
    }),
  );
  const submitted = jobs.filter(
    (j) => j.state === "queued" || j.state === "running",
  );
  const translating = submitted.some((j) => j.kind === "translate");
  const missing = cues.findIndex((c) => !c.target.trim());
  const suspect = suspectTranslation(cues, loc.locale);
  const busyAsr = submitted.some((j) => j.kind === "asr");
  const creating = tab === "text" && !cues.length && !revision;
  const invalidCue = cues.findIndex(
    (c, i) =>
      !c.source.trim() ||
      c.start < 0 ||
      c.start >= c.end ||
      c.end > total ||
      (i > 0 && c.start < cues[i - 1].end),
  );
  const invalidReason =
    invalidCue < 0
      ? ""
      : !cues[invalidCue].source.trim()
        ? "原文为空"
        : "时间重叠或超出片长";
  const isDraftInvalid = invalidCue >= 0 || !cues.length;
  const warning =
    invalidCue >= 0
      ? "第 " + (invalidCue + 1) + " 段" + invalidReason + "。"
      : suspect >= 0
        ? "第 " + (suspect + 1) + " 段未检测到日文，核对后再审核或导出。"
        : "";
  const rendered = w.media
    .filter((m) => m.loc === lid && m.revision === revision?.id)
    .sort((a, b) => b.number - a.number)[0];
  const isCurrent = revision?.language === ep.source;
  const lastJob = jobs.find((j) =>
    tab === "voice"
      ? j.kind === "tts"
      : tab === "make"
        ? j.kind === "render"
        : ["translate", "asr", "inspect"].includes(j.kind),
  );
  const dubbingQueued = submitted.some((j) => j.kind === "tts");
  const approveSubtitles = () =>
    run(
      () => api("/revisions/" + revision!.id + "/approve", "POST"),
      "字幕已审核并冻结。",
    );
  const query = filter.trim().toLowerCase();
  const filtered = cues
    .map((cue, index) => ({ cue, index }))
    .filter(
      ({ cue }) =>
        !query ||
        [cue.source, cue.target, cue.speaker].some((value) =>
          value.toLowerCase().includes(query),
        ),
    );
  const page = Math.floor(
    Math.max(
      0,
      filtered.findIndex((item) => item.index === active),
    ) / 12,
  );
  const projectEpisodes = w.episodes
    .filter((e) => e.project === pr.id)
    .sort((a, b) => a.number - b.number);
  const masters = w.media
    .filter((m) => m.loc === lid)
    .sort((a, b) => b.number - a.number);
  const history = !!version && version !== data.versions[0]?.id;
  function requestChanges(path: string, title: string) {
    setReason("");
    setReturnTarget({ path, title });
  }
  function pick(index: number) {
    setActive(index);
    if (modal === "cues") setModal("");
    const t = cues[index]?.start ?? 0;
    setPosition(t);
    if (video.current) video.current.currentTime = t / 1000;
  }
  function follow(ms: number, select: boolean) {
    setPosition(ms);
    if (select) {
      const index = cues.findIndex((c) => c.start <= ms && ms < c.end);
      if (index >= 0) setActive(index);
    }
  }
  function seek(ms: number) {
    if (video.current) video.current.currentTime = ms / 1000;
    follow(ms, true);
  }
  function edit(change: Partial<Cue>) {
    video.current?.pause();
    mark(true);
    setCues((list) =>
      list.map((c, i) => (i === active ? { ...c, ...change } : c)),
    );
  }
  function save() {
    return run(async () => {
      await api("/localizations/" + lid + "/revisions", "POST", {
        base: editBase.current,
        segments: cues,
      });
      mark(false);
      setVersion("");
    }, "已保存新的字幕版本。");
  }
  function job(kind: string, more: Record<string, unknown> = {}) {
    return run(
      () =>
        api("/localizations/" + lid + "/jobs", "POST", {
          kind,
          key: crypto.randomUUID(),
          base: revision?.id ?? null,
          ...more,
        }),
      "已加入本地任务队列。",
    );
  }
  async function translateAll() {
    if (isDraftInvalid) return;
    if (!dirty) return job("translate", { translation_mode: mode });
    await run(async () => {
      const saved = await api<{ id: string }>(
        "/localizations/" + lid + "/revisions",
        "POST",
        { base: editBase.current, segments: cues },
      );
      editBase.current = saved.id;
      mark(false);
      setVersion("");
      try {
        await api("/localizations/" + lid + "/jobs", "POST", {
          kind: "translate",
          translation_mode: mode,
          key: crypto.randomUUID(),
          base: saved.id,
        });
      } catch (e) {
        await refresh();
        reload((x) => x + 1);
        throw new Error("字幕已保存，翻译未提交。" + detail(e));
      }
    }, "已保存当前稿。翻译完成后将生成新版本。");
  }
  function changeVersion(v: string) {
    if (dirty && !confirm("切换版本将放弃未保存的字幕修改，继续吗？")) return;
    mark(false);
    setVersion(v);
    setActive(0);
    setFilter("");
    setTakes({});
  }
  async function importFile(file?: File) {
    if (!file) return;
    try {
      if (file.size > 1024 * 1024) throw new Error("字幕文件最大 1 MiB。");
      const raw = await file.text();
      if (raw.includes("�")) throw new Error("请将文件保存为 UTF-8 后重试。");
      const next = parseSubs(raw, ep!.source);
      if (next.length > 500) throw new Error("本集最多 500 段字幕。");
      const problem = next.findIndex(
        (c, i) => c.end > total || (i > 0 && c.start < next[i - 1].end),
      );
      if (problem >= 0)
        throw new Error(
          "第 " +
            (problem + 1) +
            " 段时间超出片长或与上一段重叠，请检查时间码。",
        );
      if (
        cues.length &&
        !confirm("用导入字幕替换当前编辑区？已保存的版本将保留。")
      )
        return;
      setCues(next);
      setFilter("");
      setActive(0);
      mark(true);
    } catch (e) {
      notify(detail(e));
    } finally {
      if (input.current) input.current.value = "";
    }
  }
  async function sendRecording() {
    if (!record || !revision || !rights) return;
    setRecordError("");
    const form = new FormData();
    form.set("file", record);
    form.set("rights", "true");
    form.set("cue", cue?.key ?? "");
    form.set("background", String(modal === "bg"));
    const ok = await run(
      () => upload("/revisions/" + revision.id + "/recordings", form),
      "音轨已导入。",
    );
    if (ok) setModal("");
    else setRecordError("导入未完成，请检查文件和授权。");
  }
  function recordDialog(mode: string) {
    setRights(false);
    setRecord(null);
    setRecordError("");
    setModal(mode);
  }
  function addCue() {
    const start = cues.at(-1)?.end ?? 0;
    if (total - start < 100) {
      notify("末段已到片尾，请先缩短上一片段。");
      return;
    }
    setCues([
      ...cues,
      {
        key: crypto.randomUUID(),
        start,
        end: Math.min(start + 2500, total),
        speaker: "",
        lang: ep!.source,
        source: "",
        target: "",
      },
    ]);
    setActive(cues.length);
    setFilter("");
    mark(true);
  }
  const selectors = (
    <div className="rb-scope">
      <Field label="制作剧集">
        <select
          aria-label="制作剧集"
          value={ep.id}
          onChange={(e) => {
            const targets = w.localizations.filter(
              (l) => l.episode === e.target.value,
            );
            const next =
              targets.find((l) => l.locale === loc.locale) ?? targets[0];
            if (next) go("studio/" + next.id + "/" + tab);
          }}
        >
          {projectEpisodes.map((item) => (
            <option
              key={item.id}
              value={item.id}
              disabled={!w.localizations.some((l) => l.episode === item.id)}
            >
              {epLabel(item.number)} · {item.title}
            </option>
          ))}
        </select>
      </Field>
      <Field label="目标市场与语言">
        <select
          aria-label="目标市场版本"
          value={lid}
          onChange={(e) => go("studio/" + e.target.value + "/" + tab)}
        >
          {pr.locales.map((l) => {
            const s = sibling.find((x) => x.locale === l);
            return (
              s && (
                <option key={l} value={s.id}>
                  {langs[l]} · {w.markets[l]}
                </option>
              )
            );
          })}
        </select>
      </Field>
    </div>
  );
  const confirmSource = () =>
    run(
      () =>
        api("/episodes/" + ep.id + "/source", "PUT", { source: source.trim() }),
      "源语言已确认。",
    );
  const inspection = (
    <details
      className="inspect"
      open={
        focusTool === "detection" ||
        !ep.source ||
        ep.state !== "ready" ||
        !cues.length
          ? true
          : undefined
      }
    >
      <summary id="tool-detection">
        媒体检测与源语言{" "}
        <span>
          {ep.meta.width
            ? ep.meta.width + " × " + ep.meta.height + " · " + duration(total)
            : ep.state === "failed"
              ? "检测失败"
              : "等待检测"}{" "}
          · {langs[ep.source] || ep.source || "待确认"}
        </span>
      </summary>
      <div className="inspection-body">
        {creating && ep.state === "ready" && (
          <p className="rb-start-hint">
            {ep.meta.audio_tracks === 0
              ? "原片没有音轨。"
              : "有对白时可直接识别并转录。"}
            {!ep.source
              ? "已有字幕文件？先选择并确认本集源语言，再导入字幕。"
              : "也可以直接导入字幕或手动添加对白。"}
          </p>
        )}
        <p>
          {ep.filename} · {(ep.bytes / 1048576).toFixed(1)} MiB ·{" "}
          {ep.meta.video_codec || "—"} · {ep.meta.fps ?? "—"} fps ·{" "}
          {ep.meta.audio_tracks ?? "—"} 条音轨 ·{" "}
          {ep.meta.subtitle_tracks ?? "—"} 条内封字幕轨
        </p>
        <p>
          检测建议　
          {ep.detection.language
            ? (langs[ep.detection.language] || ep.detection.language) +
              " · 置信度 " +
              Math.round((ep.detection.confidence ?? 0) * 100) +
              "%"
            : "尚无识别结果"}
          。
          {ep.detection.speaker_method
            ? ep.detection.speaker_method + "。"
            : ""}
          {ep.detection.language && "请在字幕中核对说话人并填写角色名。"}
        </p>
        <div className="actions">
          <Field label="本集源语言">
            <SourceLanguage
              value={source}
              onChange={setSource}
              disabled={!editor || pending || translating || busyAsr}
            />
          </Field>
          <button
            disabled={
              !editor ||
              pending ||
              ep.state !== "ready" ||
              !source.trim() ||
              source === ep.source ||
              busyAsr ||
              translating ||
              dirty
            }
            onClick={confirmSource}
          >
            {source === ep.source && ep.source ? "已确认" : "确认源语言"}
          </button>
          <button
            className={creating ? "primary" : ""}
            disabled={
              !editor ||
              dirty ||
              translating ||
              pending ||
              ep.meta.audio_tracks === 0 ||
              ep.state !== "ready" ||
              busyAsr
            }
            onClick={() => job("asr")}
          >
            {busyAsr ? "正在识别对白…" : "识别语言并转录"}
          </button>
          {creating && editor && (
            <>
              <button
                disabled={!ep.source || pending || busyAsr || translating}
                onClick={() => input.current?.click()}
              >
                <Upload size={15} />
                导入 SRT / VTT
              </button>
              <button
                disabled={
                  !ep.source || !total || pending || busyAsr || translating
                }
                onClick={addCue}
              >
                <Plus size={15} />
                添加第一段
              </button>
            </>
          )}
          <a href={fileUrl(ep.original, true)}>下载原片</a>
        </div>
      </div>
    </details>
  );
  const rail = (
    <section className="cue-panel">
      <div className="panel-title">
        <h2>对白片段</h2>
        <small>{cues.length} 段</small>
      </div>
      <label className="rb-cue-filter">
        <ListFilter size={14} />
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="查找对白或角色"
          aria-label="筛选对白片段"
        />
      </label>
      <div className="cue-list">
        {filtered.slice(page * 12, page * 12 + 12).map(({ cue: c, index }) => (
          <button
            key={c.key}
            className={"cue " + (active === index ? "on" : "")}
            aria-pressed={active === index}
            onClick={() => pick(index)}
          >
            <span>
              <b>{duration(c.start)}</b> {c.speaker || "待标注角色"}
              {tab === "voice" && (
                <span className={chosen[c.key] ? "rb-voice-approved" : ""}>
                  {chosen[c.key]
                    ? " · 已通过"
                    : data.takes.some(
                          (t) => t.cue === c.key && !t.return_reason,
                        )
                      ? " · 待审"
                      : " · 待录"}
                </span>
              )}
            </span>
            <strong>{c.source || "空白片段"}</strong>
            {c.target && <small className="rb-cue-target">{c.target}</small>}
          </button>
        ))}
        {cues.length > 0 && !filtered.length && (
          <Empty>没有匹配的对白片段。</Empty>
        )}
        {!cues.length && <Empty>转录视频、导入字幕或添加首段对白。</Empty>}
      </div>
      <div className="actions paginate">
        {filtered.length > 12 && (
          <>
            <button
              disabled={!page}
              onClick={() => pick(filtered[(page - 1) * 12].index)}
              aria-label="上一页片段"
            >
              <ChevronLeft size={15} />
            </button>
            <small>
              {page + 1} / {Math.ceil(filtered.length / 12)}
            </small>
            <button
              disabled={(page + 1) * 12 >= filtered.length}
              onClick={() => pick(filtered[(page + 1) * 12].index)}
              aria-label="下一页片段"
            >
              <ChevronRight size={15} />
            </button>
          </>
        )}
        {tab === "text" && (
          <button disabled={!editor || !total || translating} onClick={addCue}>
            <Plus size={14} />
            添加片段
          </button>
        )}
      </div>
    </section>
  );
  const stepHint = pr.archived
    ? "已归档，恢复项目后才能编辑。"
    : ep.state !== "ready"
      ? "等待媒体检测完成。"
      : !ep.source
        ? "确认本集源语言，或先识别对白。"
        : tab === "text"
          ? translating
            ? revision
              ? "正在翻译。完成前显示的是上一稿。"
              : "正在翻译，完成后会自动显示译文。"
            : !cues.length
              ? "先识别对白，或导入 SRT / VTT。"
              : dirty
                ? "修改后请先保存，再审核或切换版本。"
                : !revision
                  ? "翻译全稿，或填写译文并保存。"
                  : !isCurrent
                    ? "原片语言有变动，请核对片段语言并另存新版本。"
                    : missing >= 0
                      ? "还有 " +
                        cues.filter((c) => !c.target.trim()).length +
                        " 段待翻译。"
                      : approved
                        ? "字幕已通过，可以为角色配音。"
                        : revision.review === "changes"
                          ? "按退回意见修改后，另存新版本。"
                          : reviewer
                            ? "请核对全部 " +
                              cues.length +
                              " 段译文，再通过审核。"
                            : "译文已保存，等待审核员通过。"
          : rendered && tab === "make"
            ? "已生成" + langs[loc.locale] + "成片 V" + rendered.number + "。"
            : !approved
              ? "需要先通过字幕审核。"
              : Object.keys(chosen).length === cues.length
                ? "配音已齐，可以合成。"
                : "已通过配音 " +
                  Object.keys(chosen).length +
                  " / " +
                  cues.length +
                  " 段，请逐段试听并审核。";
  return (
    <div className="rb-studio" data-tab={tab}>
      <div className="rb-context">
        <div className="rb-title">
          <button className="text-button" onClick={() => go("projects")}>
            <ChevronLeft size={15} />
            项目工作台
          </button>
          <h1>{ep.title}</h1>
          <span>{pr.name}</span>
        </div>
        {selectors}
      </div>
      <div className="rb-phase">
        <div className="tabs" aria-label="制作工序">
          {pages.map(([key, label]) => (
            <button
              aria-current={tab === key ? "step" : undefined}
              className={tab === key ? "selected" : ""}
              key={key}
              onClick={() => go("studio/" + lid + "/" + key)}
            >
              {key === "text" ? (
                <Languages size={16} />
              ) : key === "voice" ? (
                <AudioLines size={16} />
              ) : (
                <Film size={16} />
              )}{" "}
              {label}
            </button>
          ))}
        </div>
        <span className="rb-phase-info">{stepHint}</span>
      </div>
      <Problem text={err} />
      {lastJob?.state === "failed" && !submitted.length && (
        <div className="rb-failure" role="alert">
          {kinds[lastJob.kind]}失败 · {lastJob.error}
          <button className="text-button" onClick={() => go("tasks")}>
            查看任务
          </button>
        </div>
      )}
      {tab === "text" &&
        (!ep.source ||
          ep.state !== "ready" ||
          focusTool === "detection" ||
          !cues.length) &&
        inspection}
      {tab === "text" && warning && (
        <div className="rb-failure" role="alert">
          {warning}
          <button
            onClick={() => {
              setFilter("");
              pick(invalidCue >= 0 ? invalidCue : suspect);
            }}
          >
            定位片段
          </button>
        </div>
      )}
      {tab === "text" && revision && !isCurrent && editor && (
        <div className="notice">
          原片语言已改为{langs[ep.source] || ep.source}
          。旧版本的片段语言会保留。
          <button
            disabled={pending || translating || ep.source === "mixed"}
            onClick={() => {
              setCues(cues.map((c) => ({ ...c, lang: ep.source })));
              mark(true);
            }}
          >
            将全部片段设为{langs[ep.source] || ep.source}
          </button>
        </div>
      )}
      {tab === "text" && !creating && (
        <div className="rb-action-row">
          {editor && revision && (
            <ConvertRevision
              mode={mode}
              w={w}
              episode={ep.id}
              locale={loc.locale}
              revision={revision}
              dirty={dirty}
              refresh={refresh}
              go={go}
              notify={notify}
              disabled={
                !!saveBlocked || translating || suspect >= 0 || !isCurrent
              }
            />
          )}

          <section className="rb-tools">
            <div className="actions">
              {(!revision || missing >= 0 || dirty) && editor && (
                <button
                  className="primary"
                  disabled={
                    !!saveBlocked ||
                    translating ||
                    isDraftInvalid ||
                    (history && !dirty)
                  }
                  onClick={translateAll}
                >
                  {dirty
                    ? "保存并翻译全稿"
                    : translating
                      ? "正在翻译…"
                      : "机器翻译全稿"}
                </button>
              )}
              {!cues.length && editor && (
                <button
                  disabled={!ep.source || pending}
                  onClick={() => input.current?.click()}
                >
                  <Upload size={15} />
                  导入 SRT / VTT
                </button>
              )}
              {approved && !dirty ? (
                <button
                  className="primary"
                  onClick={() => go("studio/" + lid + "/voice")}
                >
                  开始配音
                  <ArrowRight size={15} />
                </button>
              ) : (
                reviewer &&
                revision?.review === "draft" && (
                  <button
                    className={missing < 0 && !dirty ? "primary" : ""}
                    disabled={
                      !reviewer ||
                      pending ||
                      dirty ||
                      translating ||
                      missing >= 0 ||
                      suspect >= 0 ||
                      !isCurrent ||
                      revision?.review !== "draft"
                    }
                    onClick={approveSubtitles}
                  >
                    <Check size={15} />
                    通过字幕审核
                  </button>
                )
              )}

              <button onClick={() => setModal("tools")}>
                <MoreHorizontal size={16} />
                字幕工具
              </button>
            </div>
          </section>
        </div>
      )}
      {!!data.repair_cues?.length && !dirty && (
        <div role="status" className="rb-failure">
          <span>
            已停用 {data.repair_cues.length}{" "}
            段发音异常的旧版日语录音，原文件保留。新配音需要重新试听审核。
          </span>
          {approved && editor && (
            <button
              disabled={pending || dubbingQueued}
              onClick={() =>
                job("tts", { cues: data.repair_cues, voice, speed })
              }
            >
              {dubbingQueued ? "正在重生成…" : "重新生成日语配音"}
            </button>
          )}
          {tab !== "voice" && (
            <button onClick={() => go("studio/" + lid + "/voice")}>
              前往配音试听
            </button>
          )}
        </div>
      )}
      {tab === "voice" && (
        <div className="rb-tools actions">
          <button
            className={approved && !data.repair_cues?.length ? "primary" : ""}
            disabled={!approved || !editor || pending || dubbingQueued}
            onClick={() => {
              if (confirm("按角色声线生成本版本全部片段？系统将保留已有录音。"))
                job("tts", { voice, speed });
            }}
          >
            生成全稿配音
          </button>
          <button onClick={() => go("studio/" + lid + "/make")}>
            选择音轨并合成
          </button>
        </div>
      )}
      {!creating && (
        <div className="versionbar">
          <div className="actions">
            <label>
              字幕版本{" "}
              <select
                value={version}
                onChange={(e) => changeVersion(e.target.value)}
              >
                <option value="">
                  最新版本
                  {data.versions[0] ? " · V" + data.versions[0].number : ""}
                </option>
                {data.versions.map((v) => (
                  <option key={v.id} value={v.id}>
                    V{v.number} · {v.origin}
                  </option>
                ))}
              </select>
            </label>
            {revision && <Badge value={revision.review} />}
            <small>
              {dirty
                ? "有未保存修改"
                : revision
                  ? revision.origin + " · " + revision.author
                  : "尚无已保存字幕"}
            </small>
          </div>
          {revision && !dirty && (
            <button disabled={translating} onClick={() => setModal("export")}>
              <Download size={14} />
              导出字幕
            </button>
          )}
        </div>
      )}
      {tab === "text" && (
        <input
          className="sr-only"
          type="file"
          ref={input}
          accept=".srt,.vtt"
          aria-label="导入原文字幕文件"
          onChange={(e) => importFile(e.target.files?.[0])}
        />
      )}
      {modal === "tools" && (
        <Modal title="字幕工具" onClose={() => setModal("")}>
          <div className="form">
            {ep.source &&
              ep.state === "ready" &&
              focusTool !== "detection" &&
              cues.length > 0 &&
              inspection}
            {control}
            <p>
              导入或载入原文只会更换编辑区内容。保存时会新建版本，原有版本保留。
            </p>
            <div className="actions">
              <button
                disabled={!editor || !ep.source || pending || translating}
                onClick={() => {
                  setModal("");
                  input.current?.click();
                }}
              >
                <Upload size={15} />
                导入 SRT / VTT
              </button>
              {data.transcript.length > 0 && (
                <button
                  disabled={!editor || pending || translating}
                  onClick={() => {
                    if (
                      confirm("载入剧集原文，替换当前编辑区？历史版本保留。")
                    ) {
                      setModal("");
                      setCues(data.transcript);
                      setFilter("");
                      setActive(0);
                      mark(true);
                    }
                  }}
                >
                  载入原文转录
                </button>
              )}
              <button
                disabled={
                  !editor ||
                  pending ||
                  (history && !dirty) ||
                  !ep.source ||
                  isDraftInvalid ||
                  submitted.some((j) => j.kind === "translate")
                }
                className={missing >= 0 ? "primary" : ""}
                onClick={() => {
                  setModal("");
                  void translateAll();
                }}
              >
                {dirty
                  ? "保存并翻译全稿"
                  : translating
                    ? "正在翻译…"
                    : "机器翻译全稿"}
              </button>
            </div>
            {reviewer && revision?.review === "draft" && <h3>审核意见</h3>}
            {reviewer && revision?.review === "draft" && (
              <button
                disabled={pending || dirty || translating}
                onClick={() => {
                  setModal("");
                  requestChanges(
                    "/revisions/" + revision.id,
                    "退回字幕 V" + revision.number,
                  );
                }}
              >
                退回字幕
              </button>
            )}
          </div>
        </Modal>
      )}
      {modal === "export" && (
        <Modal
          title={"导出字幕 · V" + revision?.number}
          onClose={() => setModal("")}
        >
          <div className="form rb-export">
            {missing >= 0 && <p>译文尚未补齐，可以先下载原文。</p>}
            {suspect >= 0 && <p>{warning}</p>}
            {translating && <p>翻译完成后可下载新译稿。</p>}
            {revision &&
              !dirty &&
              missing < 0 &&
              suspect < 0 &&
              !translating && (
                <div className="actions">
                  <span>下载{langs[loc.locale]}</span>
                  <a
                    href={
                      apiRoot +
                      "/revisions/" +
                      revision.id +
                      "/export?format=srt"
                    }
                  >
                    SRT
                  </a>
                  <a
                    href={
                      apiRoot +
                      "/revisions/" +
                      revision.id +
                      "/export?format=vtt"
                    }
                  >
                    VTT
                  </a>
                  <a
                    href={
                      apiRoot +
                      "/revisions/" +
                      revision.id +
                      "/export?format=script"
                    }
                  >
                    <Download size={14} />
                    台本
                  </a>
                </div>
              )}
            {revision && !dirty && (
              <a
                href={
                  apiRoot +
                  "/revisions/" +
                  revision.id +
                  "/export?track=source&format=srt"
                }
              >
                原文 SRT
              </a>
            )}
          </div>
        </Modal>
      )}

      {submitted.length > 0 && (
        <div className="notice rb-live-work" role="status">
          <AudioLines size={16} aria-hidden="true" />
          <span>
            {submitted
              .map(
                (j) =>
                  (kinds[j.kind] || j.kind) +
                  " · " +
                  (states[j.state] || j.state),
              )
              .join("、")}
          </span>
          {translating && <small>完成后将自动更新，可先切换到其他页面。</small>}
          <button className="text-button" onClick={() => go("tasks")}>
            查看任务
          </button>
        </div>
      )}
      {revision?.return_reason && (
        <p className="review-feedback">
          <strong>
            字幕 V{revision.number} 退回意见 · {revision.reviewer}
          </strong>
          {revision.return_reason}
        </p>
      )}
      {creating && (
        <section className="rb-prepare">
          <video
            controls
            playsInline
            preload="metadata"
            aria-label="上传原片预览"
            poster={ep.poster ? fileUrl(ep.poster) : undefined}
            src={fileUrl(ep.original)}
          />
          <div>
            <h2>制作{langs[loc.locale]}字幕</h2>
            <ol>
              <li>确认原片语言，识别对白或导入字幕。</li>
              <li>核对原文和时间码，点击「机器翻译全稿」。</li>
              <li>校对后可下载字幕。需要配音时，再通过字幕审核。</li>
            </ol>
            <p>源文件会保留。各语言的字幕和配音分别管理。</p>
          </div>
        </section>
      )}
      {tab !== "make" && !creating && (
        <button className="rb-compact-nav" onClick={() => setModal("cues")}>
          <ListFilter size={15} />
          剧集与对白{" "}
          <small>
            {epLabel(ep.number)} · {cues.length} 段
          </small>
        </button>
      )}
      {tab !== "make" && !creating && (
        <div className="editor-grid">
          {modal !== "cues" && <div className="rb-rail">{rail}</div>}

          <section
            className="edit-panel"
            aria-busy={translating}
            id={tab === "voice" ? "tool-dub-review" : "tool-translation"}
            tabIndex={-1}
          >
            <div className="panel-title">
              <h2>
                <SlidersHorizontal size={15} />
                {tab === "text" ? "双语校对" : "配音与试听"}
              </h2>
              <span>{loc.locale}</span>
            </div>
            {cue ? (
              tab === "text" ? (
                <div className="form rb-translation-form">
                  <div className="rb-cue-state">
                    <div className="rb-jump">
                      <button
                        className="icon"
                        aria-label="上一段"
                        disabled={active === 0}
                        onClick={() => pick(active - 1)}
                      >
                        <ChevronLeft size={16} />
                      </button>
                      <span>
                        片段 {active + 1} / {cues.length}
                      </span>
                      <button
                        className="icon"
                        aria-label="下一段"
                        disabled={active + 1 === cues.length}
                        onClick={() => pick(active + 1)}
                      >
                        <ChevronRight size={16} />
                      </button>
                    </div>
                    {(editor || reviewer) && cue.target.trim() ? (
                      <Audition
                        key={cue.key}
                        target={loc.locale}
                        text={cue.target}
                        voice={pr.voices[cue.speaker] || "A"}
                        disabled={translating}
                      />
                    ) : (
                      <span>{cue.target.trim() ? "已填写译文" : "待翻译"}</span>
                    )}
                  </div>
                  <details className="rb-cue-settings">
                    <summary>
                      {cue.speaker || "设置角色"} · {duration(cue.start)} –{" "}
                      {duration(cue.end)}　编辑时间与语言
                    </summary>
                    <div className="form-pair rb-timing">
                      <Field label="开始（秒）">
                        <input
                          type="number"
                          step=".001"
                          min="0"
                          value={cue.start / 1000}
                          onChange={(e) =>
                            edit({
                              start: Math.round(Number(e.target.value) * 1000),
                            })
                          }
                          disabled={!editor || pending || translating}
                        />
                      </Field>
                      <Field label="结束（秒）">
                        <input
                          type="number"
                          step=".001"
                          min="0"
                          value={cue.end / 1000}
                          onChange={(e) =>
                            edit({
                              end: Math.round(Number(e.target.value) * 1000),
                            })
                          }
                          disabled={!editor || pending || translating}
                        />
                      </Field>
                    </div>
                    <div className="form-pair rb-speaker">
                      <Field label="角色">
                        <input
                          value={cue.speaker}
                          onChange={(e) => edit({ speaker: e.target.value })}
                          disabled={!editor || pending || translating}
                          placeholder="说话人"
                        />
                      </Field>
                      <Field label="片段源语言">
                        <SourceLanguage
                          key={cue.key}
                          value={cue.lang}
                          onChange={(value) => edit({ lang: value })}
                          disabled={!editor || pending || translating}
                          placeholder={langs[ep.source] || "跟随本集"}
                          perCue
                        />
                      </Field>
                    </div>
                  </details>
                  <Field
                    label={
                      "原文 · " +
                      (langs[cue.lang || ep.source] ||
                        cue.lang ||
                        ep.source ||
                        "待确认")
                    }
                  >
                    <textarea
                      rows={2}
                      value={cue.source}
                      lang={cue.lang || ep.source}
                      maxLength={1000}
                      onChange={(e) => edit({ source: e.target.value })}
                      disabled={!editor || pending || translating}
                    />
                  </Field>
                  <Field label={"译文 · " + langs[loc.locale]}>
                    <textarea
                      rows={3}
                      value={cue.target}
                      lang={loc.locale}
                      maxLength={1000}
                      onChange={(e) => edit({ target: e.target.value })}
                      disabled={!editor || pending || translating}
                      placeholder="输入译文或使用机器翻译"
                    />
                  </Field>
                  {saveBlocked && (
                    <div className="rb-save-status">
                      <p className="hint" id="rb-save-blocked" role="status">
                        {saveBlocked}
                      </p>
                      {editor && ep.state === "ready" && !ep.source && (
                        <div className="actions">
                          <Field label="剧集源语言（待确认）">
                            <SourceLanguage
                              value={source}
                              onChange={setSource}
                            />
                          </Field>
                          <button
                            disabled={pending || !source.trim()}
                            onClick={confirmSource}
                          >
                            确认本集源语言
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                  <div className="actions">
                    <button
                      className="primary"
                      disabled={
                        Boolean(saveBlocked) ||
                        translating ||
                        isDraftInvalid ||
                        (!dirty && !!revision && !history && isCurrent)
                      }
                      aria-describedby={
                        saveBlocked ? "rb-save-blocked" : undefined
                      }
                      onClick={save}
                    >
                      <Save size={15} />
                      {history ? "另存为新版本" : "保存新版本"}
                    </button>
                    <button
                      disabled={!editor || pending || translating}
                      onClick={() => {
                        if (confirm("从当前草稿移除此片段？")) {
                          setCues(cues.filter((_, i) => i !== active));
                          setActive(Math.max(0, active - 1));
                          mark(true);
                        }
                      }}
                    >
                      移除片段
                    </button>
                  </div>
                  <StudioReferences
                    key={
                      cue.key +
                      "|" +
                      cue.source +
                      "|" +
                      cue.lang +
                      "|" +
                      (revision?.id ?? "")
                    }
                    w={w}
                    project={pr}
                    data={data}
                    cue={cue}
                    editor={editor && !pending && !translating}
                    apply={(target) => edit({ target })}
                  />
                </div>
              ) : (
                <div className="form">
                  <div className="rb-jump">
                    <button
                      className="icon"
                      aria-label="上一段"
                      disabled={active === 0}
                      onClick={() => pick(active - 1)}
                    >
                      <ChevronLeft size={16} />
                    </button>
                    <span>
                      片段 {active + 1} / {cues.length}
                    </span>
                    <button
                      className="icon"
                      aria-label="下一段"
                      disabled={active + 1 === cues.length}
                      onClick={() => pick(active + 1)}
                    >
                      <ChevronRight size={16} />
                    </button>
                  </div>
                  <p lang={loc.locale} className="quote">
                    {cue.target || "请先完成字幕译文。"}
                  </p>
                  <small>
                    {cue.speaker || "待标注角色"} · {duration(cue.start)} –{" "}
                    {duration(cue.end)}
                  </small>
                  {pr.archived ? (
                    <p className="hint">项目已归档，恢复后可制作配音。</p>
                  ) : !approved ? (
                    <div className="actions">
                      <p className="hint">
                        {!revision
                          ? "请先在「语言与字幕」保存字幕版本。"
                          : revision.review === "changes"
                            ? `字幕 V${revision.number} 已退回，请修改并保存新版本，再审核。`
                            : `字幕 V${revision.number} 待审核。审核通过后可生成配音。`}
                        {revision?.review === "draft" &&
                          !reviewer &&
                          " 请由项目所有者或审核员通过此版本。"}
                      </p>
                      {revision?.review === "draft" &&
                      reviewer &&
                      !!ep.source &&
                      suspect < 0 &&
                      revision.language === ep.source &&
                      revision.segments.every((segment) =>
                        segment.target.trim(),
                      ) ? (
                        <button
                          disabled={pending}
                          onClick={() => {
                            if (
                              confirm(
                                `已核对字幕 V${revision.number} 的全部片段，确认审核通过？`,
                              )
                            ) {
                              void approveSubtitles();
                            }
                          }}
                        >
                          通过字幕审核
                        </button>
                      ) : (
                        <button onClick={() => go("studio/" + lid + "/text")}>
                          返回语言与字幕
                        </button>
                      )}
                    </div>
                  ) : !editor ? (
                    <p className="hint">请由项目所有者或编辑生成配音。</p>
                  ) : dubbingQueued ? (
                    <p className="hint" role="status">
                      配音任务已排队或正在合成，请稍候。
                    </p>
                  ) : null}
                  {loc.locale === "ja-JP" && (
                    <small>
                      本地日语声线默认使用 Open JTalk · Mei，A / B
                      区分音高。可替换为真人录音。
                    </small>
                  )}
                  <Field label="合成声线">
                    <select
                      value={voice}
                      onChange={(e) => setVoice(e.target.value)}
                    >
                      <option value="project">跟随项目角色</option>
                      <option value="A">预设 A</option>
                      <option value="B">预设 B</option>
                    </select>
                  </Field>
                  <Field label="合成语速">
                    <select
                      value={speed}
                      onChange={(e) => setSpeed(Number(e.target.value))}
                      disabled={!editor || pending}
                    >
                      {[0.75, 0.9, 1, 1.1, 1.25, 1.5].map((n) => (
                        <option key={n} value={n}>
                          {n}×{n === 1 ? " · 标准" : ""}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <div className="actions">
                    <button
                      className="primary"
                      disabled={
                        !approved || !editor || pending || dubbingQueued
                      }
                      onClick={() =>
                        job("tts", { cues: [cue.key], voice, speed })
                      }
                    >
                      生成本段配音
                    </button>
                    <button
                      disabled={!approved || !editor || pending}
                      id="tool-human"
                      onClick={() => recordDialog("human")}
                    >
                      <Upload size={15} />
                      导入真人录音
                    </button>
                  </div>
                  {currentTakes.map((t) => (
                    <div className="take" key={t.id}>
                      <strong>
                        {t.mode === "human" ? "真人录音" : "合成配音"}
                      </strong>
                      <small>{t.voice}</small>
                      <audio
                        controls
                        preload="metadata"
                        aria-label={cue.speaker + "配音试听"}
                        src={fileUrl(t.asset)}
                      />
                      {t.return_reason ? (
                        <>
                          <Badge value="changes" />
                          <p className="review-feedback">
                            <strong>配音退回意见 · {t.reviewer}</strong>
                            {t.return_reason}
                          </p>
                        </>
                      ) : t.approved ? (
                        <Badge value="approved" />
                      ) : (
                        <div className="actions">
                          <button
                            disabled={!reviewer || pending}
                            onClick={() =>
                              run(
                                () =>
                                  api("/takes/" + t.id + "/approve", "POST"),
                                "配音已审核。",
                              )
                            }
                          >
                            <Check size={14} />
                            通过配音
                          </button>
                          {reviewer &&
                            cues.some(
                              (c, i) => i !== active && !chosen[c.key],
                            ) && (
                              <button
                                disabled={pending}
                                onClick={async () => {
                                  const next = [...cues.keys()]
                                    .map((i) => (i + 1 + active) % cues.length)
                                    .find(
                                      (i) =>
                                        i !== active && !chosen[cues[i].key],
                                    );
                                  if (next === undefined) return;
                                  if (
                                    await run(
                                      () =>
                                        api(
                                          "/takes/" + t.id + "/approve",
                                          "POST",
                                        ),
                                      "已通过配音，已定位到下一段。",
                                    )
                                  ) {
                                    setFilter("");
                                    pick(next);
                                  }
                                }}
                              >
                                通过并继续 <ArrowRight size={14} />
                              </button>
                            )}
                          {reviewer && (
                            <button
                              disabled={pending}
                              onClick={() =>
                                requestChanges(
                                  "/takes/" + t.id,
                                  "退回配音 · " + cue.speaker,
                                )
                              }
                            >
                              退回配音
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                  {!currentTakes.length && <small>该片段尚无录音版本。</small>}
                  <details className="rb-lip-options">
                    <summary>
                      <ScanFace size={14} />
                      口型同步
                    </summary>
                    <p>
                      可查看已生成的二维口型实验和时间轴。真人镜头口型生成尚未接入。
                    </p>
                    <button onClick={() => setModal("lip")}>
                      查看二维口型实验
                    </button>
                  </details>
                </div>
              )
            ) : (
              <Empty>
                暂无对白。
                {tab === "text"
                  ? "导入字幕、识别视频对白，或手动添加第一段。"
                  : "返回「语言与字幕」准备译稿。"}
              </Empty>
            )}
          </section>
          <StudioPreview
            ep={ep}
            previewId={
              tab === "text" &&
              (editor || reviewer) &&
              ep.source &&
              !isDraftInvalid &&
              missing < 0 &&
              suspect < 0 &&
              !translating
                ? lid
                : undefined
            }
            locale={loc.locale}
            masters={masters}
            revisionId={dirty ? undefined : revision?.id}
            cues={cues}
            takes={data.takes}
            active={active}
            pick={pick}
            video={video}
            position={position}
            seek={seek}
            follow={follow}
          />
        </div>
      )}
      {tab === "make" && (
        <section className="production">
          {rendered && (
            <section className="rb-rendered">
              <video
                controls
                playsInline
                preload="metadata"
                aria-label={langs[loc.locale] + "审核片预览"}
                src={fileUrl(rendered.asset)}
              />
              <div>
                <h2>
                  {langs[loc.locale]}成片 V{rendered.number}{" "}
                  <Badge value={rendered.review} />
                </h2>
                <p>
                  使用字幕 V{rendered.manifest.subtitle_version}{" "}
                  和已选配音合成。播放视频检查发音和字幕同步。
                </p>
                <div className="actions">
                  <button
                    className="primary"
                    onClick={() => go("review/" + rendered.id)}
                  >
                    打开成片审核 <ArrowRight size={15} />
                  </button>
                  {rendered.review === "approved" && (
                    <a
                      className="button-link"
                      href={fileUrl(rendered.asset, true)}
                    >
                      下载 MP4
                    </a>
                  )}
                </div>
              </div>
            </section>
          )}
          {!approved ? (
            <button onClick={() => go("studio/" + lid + "/text")}>
              前往字幕审核
            </button>
          ) : Object.keys(chosen).length !== cues.length ? (
            <button onClick={() => go("studio/" + lid + "/voice")}>
              继续配音与审核
            </button>
          ) : null}
          <div className="section-head">
            <div>
              <h2>成片输入清单</h2>
              <p>每段选用一条已审核音轨，合成后生成独立的 MP4 版本。</p>
            </div>
            <Badge value={approved ? "approved" : "待字幕审核"} />
          </div>
          {revision?.segments.map((c) => {
            const available = data.takes.filter(
              (t) => t.cue === c.key && t.approved,
            );
            return (
              <div className="manifest-row" key={c.key}>
                <span>{duration(c.start)}</span>
                <div>
                  <strong>{c.speaker || "未指定角色"}</strong>
                  <p>{c.target}</p>
                </div>
                <select
                  aria-label={c.key + " 配音选段"}
                  value={chosen[c.key] ?? ""}
                  onChange={(e) =>
                    setTakes({ ...takes, [c.key]: e.target.value })
                  }
                >
                  {!available.length && <option value="">待审核配音</option>}
                  {available.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.mode === "human" ? "真人" : "合成"} · {t.voice} ·{" "}
                      {t.id.slice(-4)}
                    </option>
                  ))}
                </select>
              </div>
            );
          })}
          {!revision && <Empty>先保存并审核字幕，再准备片段配音。</Empty>}
          <div className="toolstrip">
            <div className="actions">
              <Field label="背景声音处理">
                <select value={bg} onChange={(e) => setBg(e.target.value)}>
                  <option value="">整轨替换原声</option>
                  {w.backgrounds
                    .filter((a) => a.project === pr.id)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                </select>
              </Field>
              <Field label="视频编码质量">
                <select
                  value={quality}
                  onChange={(e) => setQuality(e.target.value)}
                >
                  <option value="preview">预览 · CRF 28</option>
                  <option value="standard">标准 · CRF 22</option>
                  <option value="high">高画质 · CRF 18</option>
                </select>
              </Field>
              <button
                disabled={!editor || !revision}
                onClick={() => recordDialog("bg")}
              >
                导入独立背景音
              </button>
              <button
                className="primary"
                disabled={
                  !editor ||
                  pending ||
                  !approved ||
                  Object.keys(chosen).length !== revision?.segments.length ||
                  submitted.some((j) => j.kind === "render")
                }
                onClick={() =>
                  job("render", {
                    takes: chosen,
                    background: bg || null,
                    quality,
                  })
                }
              >
                <Film size={15} />
                {submitted.some((j) => j.kind === "render")
                  ? "合成中…"
                  : rendered
                    ? "重新合成审核片"
                    : "合成审核片"}
              </button>
            </div>
            <p>
              输出 H.264 / AAC，烧录目标字幕。对白以所选配音替换，独立背景音按
              22% 音量混入。
            </p>
          </div>
          <div className="actions">
            {!rendered && masters.length > 0 && (
              <button onClick={() => go("review/" + masters[0].id)}>
                查看其他版本成片
              </button>
            )}
            <button onClick={() => go("tasks")}>查看制作任务</button>
          </div>
        </section>
      )}
      {jobs.length > 0 && (
        <details className="rb-job-status">
          <summary>本版本任务记录 · {jobs.length}</summary>
          {jobs.slice(0, 8).map((j) => (
            <div key={j.id}>
              <span>{kinds[j.kind] || j.kind}</span>
              <span>{states[j.state] || j.state}</span>
              {j.error && <small>{j.error}</small>}
            </div>
          ))}
        </details>
      )}
      {modal === "cues" && (
        <Modal title="剧集与对白" onClose={() => setModal("")}>
          {rail}
        </Modal>
      )}
      {modal === "lip" && <LipStudy close={() => setModal("")} />}
      {returnTarget && (
        <Modal
          title={returnTarget.title}
          onClose={() => {
            if (!pending) setReturnTarget(null);
          }}
        >
          <form
            className="form"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!reason.trim()) return;
              if (
                await run(
                  () =>
                    api(returnTarget.path + "/request-changes", "POST", {
                      comment: reason.trim(),
                    }),
                  "已退回，编辑员可查看修改意见。",
                )
              )
                setReturnTarget(null);
            }}
          >
            <Field label="退回原因">
              <textarea
                autoFocus
                required
                maxLength={2000}
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
            <button className="primary" disabled={pending || !reason.trim()}>
              确认退回
            </button>
          </form>
        </Modal>
      )}
      {(modal === "human" || modal === "bg") && (
        <Modal
          title={modal === "bg" ? "导入独立背景音" : "导入真人录音"}
          onClose={() => {
            if (!pending) setModal("");
          }}
        >
          <div className="form">
            <Field label="音频文件">
              <input
                type="file"
                accept=".wav,.mp3,.ogg,.m4a"
                onChange={(e) => setRecord(e.target.files?.[0] ?? null)}
              />
            </Field>
            <label className="check">
              <input
                type="checkbox"
                checked={rights}
                onChange={(e) => setRights(e.target.checked)}
              />
              我已取得这段录音的使用授权。
            </label>
            <Problem text={recordError} />
            <button
              className="primary"
              disabled={!rights || !record || pending}
              onClick={sendRecording}
            >
              保存音轨
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
