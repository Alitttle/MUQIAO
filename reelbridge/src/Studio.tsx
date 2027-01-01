import { Proofread } from "./Proofread";
import { VoiceManifest } from "./VoiceManifest";
import { useSubtitleReader } from "./SubtitleReader";
import { blank, sources } from "./subtitleFiles";
import { SubtitleConflict } from "./SubtitleConflict";
import { TimingTools } from "./TimingTools";
import { useCueHistory } from "./useCueHistory";
import { preciseTime } from "./cueTiming";
import { RecordingDialog, type RecordingSession } from "./RecordingDialog";
import { useStudioDraft, useStudioKeys } from "./studioDraft";
import { TranslateLine } from "./TranslateLine";
import { Audition } from "./Audition";
import { useTranslationMode } from "./TranslationMode";
import { SourceLanguage } from "./SourceLanguage";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Undo2,
  Redo2,
  Clock3,
  AudioLines,
  Check,
  ChevronLeft,
  ChevronDown,
  ChevronRight,
  Download,
  MoreHorizontal,
  Film,
  Languages,
  ListFilter,
  ArrowRight,
  SlidersHorizontal,
  Plus,
  Save,
  Upload,
  Mic,
} from "lucide-react";
import {
  api,
  ApiError,
  apiRoot,
  detail,
  duration,
  epLabel,
  fileUrl,
  langs,
  kinds,
  states,
  suspectTranslation,
  type Cue,
  type Take,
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
import { sampleBed, lipProgress } from "./api";
import { StudioPreview } from "./StudioPreview";
import { StudioReferences } from "./StudioReferences";
import { FilmComparison } from "./FilmComparison";
import { LipSync, LipResult, useLipSync } from "./LipSync";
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

// A pinned revision belongs to the selected episode and language. Changing
// stages should reset transient editors but never silently pick a different cut.
export function Studio(props: Props) {
  const [version, setVersion] = useState("");
  return (
    <StudioStep
      key={props.tab + "/" + (props.focusTool || "")}
      {...props}
      version={version}
      setVersion={setVersion}
    />
  );
}
function StudioStep({
  lid,
  tab,
  w,
  go,
  refresh,
  notify,
  onDirty,
  focusTool,
  version,
  setVersion,
}: Props & { version: string; setVersion: (value: string) => void }) {
  const { mode, control } = useTranslationMode(w.context_mt);
  const [data, setData] = useState<StudioData | null>(null),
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
    [chosenBed, setBg] = useState<string>();
  const [recording, setRecording] = useState<RecordingSession | null>(null);
  const [scopeOpen, setScopeOpen] = useState(false);
  const [chosenQuality, setQuality] = useState<string>();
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
  const draftCopy = useStudioDraft({
    user: w.user.id,
    lid,
    enabled: tab === "text" && editor,
    dirty,
    cues,
    source: ep?.source || "",
    base: editBase.current,
    active,
  });
  const cueList = useRef<HTMLDivElement>(null);
  const changes = useCueHistory();
  const reader = useSubtitleReader();
  const loadedDraft = useRef("");
  const initialCues = useRef<Cue[] | null>(null);
  const [comparison, setComparison] = useState<StudioData | null>(null);
  const [playhead, setPlayhead] = useState(0);
  const { run, pending } = useAction(async () => {
    await refresh();
    reload((x) => x + 1);
  }, notify);
  function mark(value: boolean) {
    if (!value && dirtyRef.current) draftCopy.forget();
    dirtyRef.current = value;
    setDirty(value);
    onDirty(value);
  }
  useEffect(() => () => onDirty(false), [onDirty]);
  const setRecordingDirty = useCallback(
    (value: boolean) => onDirty(value || dirtyRef.current),
    [onDirty],
  );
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
          const origin = JSON.stringify([
            d.versions[0]?.id,
            d.revision?.id,
            ep?.source,
            d.revision ? null : d.transcript,
          ]);
          if (loadedDraft.current !== origin) {
            changes.reset();
            loadedDraft.current = origin;
          }
          initialCues.current =
            d.revision && d.revision.id !== d.versions[0]?.id
              ? null
              : (d.revision?.segments ?? d.transcript);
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
  }, [
    lid,
    version,
    epoch,
    stamp,
    ep?.source,
    loc?.latest,
    loc?.review,
    loc?.recorded,
    loc?.approved_takes,
    loc?.pending_takes,
  ]);
  useEffect(() => {
    setSource(ep?.source || ep?.detection.language || pr?.source || "");
  }, [ep?.id, ep?.source, ep?.detection.language, pr?.source]);
  const hasData = Boolean(data);
  const waitingForRender = useRef(false);
  const openedQueue = useRef("");
  useEffect(() => {
    const id = lid + "/" + focusTool + "/" + (data?.revision?.id || "");
    const jumpToCue = focusTool?.startsWith("cue-") ? focusTool.slice(4) : "";
    if (
      tab !== "voice" ||
      (!jumpToCue && focusTool !== "dub-review" && focusTool !== "human")
    )
      return;
    if (
      openedQueue.current === id ||
      data?.id !== lid ||
      !cues.length ||
      !data.revision
    )
      return;
    openedQueue.current = id;
    const available = new Set(
      data.takes.filter((t) => !t.return_reason).map((t) => t.cue),
    );
    const pendingKeys = new Set(
      data.takes
        .filter((t) => !t.return_reason && !t.approved)
        .map((t) => t.cue),
    );
    const index = cues.findIndex((c) =>
      jumpToCue
        ? c.key === jumpToCue
        : focusTool === "human"
          ? !available.has(c.key)
          : pendingKeys.has(c.key),
    );
    if (index >= 0) {
      setFilter("");
      pick(index);
    }
  }, [tab, focusTool, lid, data, cues]);
  const completed = w.media.find(
    (m) => m.loc === lid && m.revision === data?.revision?.id,
  );
  const bg =
    chosenBed ??
    (completed ? completed.manifest.background : sampleBed(w, ep)) ??
    "";
  const quality = chosenQuality ?? completed?.manifest.quality ?? "standard";
  const lip = useLipSync(w, data, completed);
  const filmPlayer = useRef<HTMLVideoElement>(null);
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
  useEffect(() => {
    const list = cueList.current;
    const selected = list?.querySelector<HTMLElement>(".cue.on");
    if (!list || !selected || !list.clientHeight) return;
    // Keep page position fixed; only scroll the list that owns the active row.
    const row = selected.getBoundingClientRect(),
      viewport = list.getBoundingClientRect();
    if (row.top < viewport.top) list.scrollTop += row.top - viewport.top;
    else if (row.bottom > viewport.bottom)
      list.scrollTop += row.bottom - viewport.bottom;
  }, [active, filter, modal, hasData]);
  useStudioKeys({
    enabled: hasData && !!loc && !!ep && !!pr && tab !== "make",
    save: () => {
      if (tab !== "text") return notify("在「语言与字幕」中保存字幕版本。");
      if (saveBlocked || translating || isDraftInvalid)
        return notify(
          saveBlocked ||
            warning ||
            (translating ? "正在翻译，请稍后保存。" : "请先添加字幕。"),
        );
      if (!dirty && !!revision && !history && isCurrent)
        return notify("已是最新版本，没有未保存的修改。");
      void save();
    },
    change: stepHistory,
    move: (delta) => {
      const next = active + delta;
      if (cues[next]) {
        setFilter("");
        pick(next);
      }
    },
    toggle: () => {
      const player = video.current;
      if (player?.paused)
        void player.play().catch((e) => {
          if (e?.name !== "AbortError") notify("视频尚未就绪，请稍后重试。");
        });
      else player?.pause();
    },
  });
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
  const stale = dirty && editBase.current !== (data.versions[0]?.id ?? null);
  const saveBlocked = stale
    ? "剧集已有新版本，请先对照最新稿再保存。"
    : pr.archived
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
  const recordings = new Map<string, Take[]>();
  for (const t of data.takes) {
    const found = recordings.get(t.cue);
    if (found) found.push(t);
    else recordings.set(t.cue, [t]);
  }
  const currentTakes = recordings.get(cue?.key) || [];
  const chosen: Record<string, string> = Object.create(null);
  const unrecorded: string[] = [];
  for (const row of revision?.segments ?? []) {
    const options = recordings.get(row.key) || [];
    const selected =
      options.find((t) => t.approved && t.id === takes[row.key]) ??
      options.find(
        (t) => t.approved && t.id === completed?.manifest.takes[row.key],
      ) ??
      options.find((t) => t.approved);
    if (selected) chosen[row.key] = selected.id;
    if (!options.some((t) => !t.return_reason)) unrecorded.push(row.key);
  }
  const soundReady =
    !!approved && !!cues.length && Object.keys(chosen).length === cues.length;
  const partiallyRecorded =
    unrecorded.length > 0 && unrecorded.length < cues.length;
  const pendingKeys = new Set(
    data.takes.filter((t) => !t.approved && !t.return_reason).map((t) => t.cue),
  );
  const nextReview = [...cues.keys()]
    .map((i) => (i + 1 + active) % cues.length)
    .find((i) => i !== active && pendingKeys.has(cues[i].key));
  const submitted = jobs.filter(
    (j) => j.state === "queued" || j.state === "running",
  );
  const translating = submitted.some((j) => j.kind === "translate");
  const missing = cues.findIndex((c) => !c.target.trim());
  const suspect = suspectTranslation(cues, loc.locale);
  const busyAsr = submitted.some((j) => j.kind === "asr");
  const creating = tab === "text" && !cues.length && !revision && !dirty;
  const inspectionNotice = jobs.find((j) => j.kind === "inspect")?.result
    ?.notice;
  const canConfirmTranslate =
    tab === "text" &&
    !!editor &&
    !!ep.transcript_count &&
    !revision &&
    !ep.source &&
    !!cues.length &&
    !dirty &&
    source !== "mixed";
  const langDraft = draftCopy.backup;
  const conflicting =
    !!langDraft &&
    (langDraft.base !== (data.versions[0]?.id ?? null) ||
      langDraft.source !== ep.source);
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
  function remember(label: string, field = "") {
    video.current?.pause();
    changes.remember({ cues, active, dirty }, label, field);
  }
  function showCues(lines: Cue[], index: number, modified = true) {
    const cursor = Math.max(0, Math.min(index, lines.length - 1));
    const at = Math.max(0, lines[cursor]?.start ?? 0);
    setFilter("");
    setCues(lines);
    setActive(cursor);
    setPosition(at);
    if (video.current) video.current.currentTime = at / 1000;
    mark(modified);
  }
  function stepHistory(direction: "undo" | "redo") {
    if (
      tab !== "text" ||
      !editor ||
      pending ||
      translating ||
      busyAsr ||
      !!modal ||
      !changes.labels[direction]
    )
      return false;
    const snapshot = changes.move({ cues, active, dirty }, direction);
    if (!snapshot) return false;
    video.current?.pause();
    showCues(snapshot.cues, snapshot.active, snapshot.dirty);
    if (!snapshot.dirty && stale) reload((x) => x + 1);
    return true;
  }
  function edit(change: Partial<Cue>, single = false) {
    const field = Object.keys(change)[0];
    const label = single
      ? "单句重译"
      : field === "speaker"
        ? "修改角色"
        : field === "source"
          ? "修改原文"
          : field === "lang"
            ? "更改原文语言"
            : "修改译文";
    remember(label, single || field === "lang" ? "" : cue.key + ":" + field);
    mark(true);
    setCues((list) =>
      list.map((c, i) => (i === active ? { ...c, ...change } : c)),
    );
  }
  function openProof() {
    video.current?.pause();
    setModal("proof");
  }
  function focusTranslation(index: number) {
    setModal("");
    setFilter("");
    pick(index);
    requestAnimationFrame(() =>
      document.getElementById("studio-target-text")?.focus(),
    );
  }
  function openTiming() {
    video.current?.pause();
    setPlayhead(
      video.current?.readyState
        ? Math.round(video.current.currentTime * 1000)
        : position,
    );
    setModal("timing");
  }
  async function persistText() {
    try {
      const saved = await api<{ id: string }>(
        "/localizations/" + lid + "/revisions",
        "POST",
        { base: editBase.current, segments: cues },
      );
      editBase.current = saved.id;
      changes.reset();
      mark(false);
      setVersion("");
      return saved.id;
    } catch (error) {
      if (error instanceof ApiError && error.status === 409)
        reload((x) => x + 1);
      throw error;
    }
  }
  function save() {
    return run(persistText, "已保存新的字幕版本。");
  }
  async function compareLatest() {
    video.current?.pause();
    try {
      const fresh = await api<StudioData>("/localizations/" + lid);
      if (!fresh.revision || fresh.revision.id === editBase.current)
        return reload((x) => x + 1);
      setComparison(fresh);
      setModal("compare-latest");
    } catch (error) {
      notify(detail(error));
    }
  }
  function applyComparedText(lines: Cue[], changed: boolean) {
    if (!comparison?.revision) return;
    const fresh = comparison.revision;
    changes.reset();
    remember("对照最新稿");
    initialCues.current = fresh.segments;
    loadedDraft.current = JSON.stringify([
      fresh.id,
      fresh.id,
      ep?.source,
      null,
    ]);
    editBase.current = fresh.id;
    setData(comparison);
    setVersion("");
    setModal("");
    setComparison(null);
    showCues(lines, active, changed);
    reload((n) => n + 1);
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
    if (isDraftInvalid || saveBlocked || translating) return;
    if (!dirty) return job("translate", { translation_mode: mode });
    await run(async () => {
      const saved = await persistText();
      try {
        await api("/localizations/" + lid + "/jobs", "POST", {
          kind: "translate",
          translation_mode: mode,
          key: crypto.randomUUID(),
          base: saved,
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
    changes.reset();
    mark(false);
    video.current?.pause();
    setData(null);
    setVersion(v);
    setActive(0);
    setFilter("");
    setTakes({});
  }
  async function importFile(file?: File) {
    if (!file) return;
    try {
      const defaultSource = ep!.source?.split("-")[0] || "";
      const sheet = await reader.load(file, {
        prior: {
          ...blank(loc!.locale),
          source: sources.includes(defaultSource) ? defaultSource : "",
        },
        studio: { total, original: ep!.source },
      });
      if (!sheet) return;
      const next = sheet.lines;
      remember("导入原文");
      showCues(next, 0);
    } catch (e) {
      notify(detail(e));
    } finally {
      if (input.current) input.current.value = "";
    }
  }
  function recordDialog(mode: "human" | "bg") {
    if (!revision || !loc || (mode === "human" && !cue)) return;
    document
      .querySelectorAll<HTMLMediaElement>(".rb-studio video,.rb-studio audio")
      .forEach((el) => el.pause());
    setRecording({
      revision: revision.id,
      locale: loc.locale,
      cue: mode === "human" ? cue : undefined,
    });
  }
  function addCue() {
    const start = cues.at(-1)?.end ?? 0;
    if (total - start < 100) {
      notify("末段已到片尾，请先缩短上一片段。");
      return;
    }
    if (cues.length >= 500)
      return notify("本集已达 500 段上限，请先合并或移除片段。");
    remember("添加片段");
    showCues(
      [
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
      ],
      cues.length,
    );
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
  function confirmAndTranslate() {
    if (
      !canConfirmTranslate ||
      !source.trim() ||
      busyAsr ||
      translating ||
      pending ||
      ep?.state !== "ready"
    )
      return;
    return run(
      async () => {
        await api("/episodes/" + ep.id + "/source", "PUT", {
          source: source.trim(),
        });
        try {
          await api("/localizations/" + lid + "/jobs", "POST", {
            kind: "translate",
            key: crypto.randomUUID(),
            translation_mode: mode,
            base: null,
          });
        } catch (e) {
          await refresh();
          reload((x) => x + 1);
          throw new Error("原声语言已确认，翻译未提交。" + detail(e));
        }
      },
      "原声已确认，正在生成" + langs[loc!.locale] + "字幕。",
    );
  }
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
        {typeof inspectionNotice === "string" && !busyAsr && !cues.length && (
          <p className="rb-start-hint" role="status">
            {inspectionNotice}
          </p>
        )}
        {creating && ep.state === "ready" && !busyAsr && (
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
        {ep.detection.subtitle_language ? (
          <p>
            随视频导入了
            {langs[ep.detection.subtitle_language] ||
              ep.detection.subtitle_language}
            字幕，共 {ep.transcript_count}{" "}
            段。调整视频原声语言不会更改字幕原文语言。
          </p>
        ) : (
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
        )}
        <div className="actions">
          <Field label="本集源语言">
            <SourceLanguage
              value={source}
              onChange={setSource}
              disabled={!editor || pending || translating || busyAsr}
            />
          </Field>
          {canConfirmTranslate && (
            <button
              className="primary"
              onClick={confirmAndTranslate}
              disabled={
                pending ||
                translating ||
                busyAsr ||
                !source.trim() ||
                isDraftInvalid
              }
            >
              确认并翻译为{langs[loc.locale]} <ArrowRight size={15} />
            </button>
          )}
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
      <div className="cue-list" ref={cueList}>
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
                  {pendingKeys.has(c.key)
                    ? chosen[c.key]
                      ? " · 备选待审"
                      : " · 待审"
                    : chosen[c.key]
                      ? " · 已通过"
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
          <button
            disabled={!editor || !total || translating || pending || busyAsr}
            onClick={addCue}
          >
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
    <div
      className="rb-studio"
      data-tab={tab}
      onPlayCapture={(e) => {
        if (tab === "text" || !(e.target instanceof HTMLMediaElement)) return;
        const onlyAudio = e.target instanceof HTMLVideoElement;
        e.currentTarget
          .querySelectorAll<HTMLMediaElement>(
            onlyAudio ? "audio" : "audio,video",
          )
          .forEach((media) => {
            if (media !== e.target && !media.paused) media.pause();
          });
      }}
    >
      <div className="rb-context">
        <div className="rb-title">
          <button
            className="text-button"
            aria-label="返回简易制作"
            onClick={() => go("produce/" + lid)}
          >
            <ChevronLeft size={15} />
            <span>简易制作</span>
          </button>
          <h1>{ep.title}</h1>
          <span>{pr.name}</span>
          <button
            type="button"
            className="rb-switch"
            aria-label="切换剧集、语言与版本"
            aria-controls="rb-choices"
            aria-expanded={scopeOpen}
            onClick={() => setScopeOpen((v) => !v)}
          >
            {epLabel(ep.number)} · {langs[loc.locale]}
            {revision ? " V" + revision.number : ""}
            {dirty ? " · 未保存" : ""}
            <ChevronDown size={15} />
          </button>
        </div>
        <div
          id="rb-choices"
          className={"rb-choices" + (scopeOpen ? " is-open" : "")}
        >
          {selectors}
          {!creating && (
            <div className="versionbar">
              <label className="field">
                <span>字幕版本</span>
                <select
                  title={
                    revision
                      ? revision.origin + " · " + revision.author
                      : "尚无已保存字幕"
                  }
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
              {dirty ? (
                <small
                  className="rb-unsaved"
                  title={
                    draftCopy.error
                      ? "未能暂存"
                      : "当前标签页已暂存，按 Ctrl / ⌘ + S 保存"
                  }
                >
                  有未保存修改
                </small>
              ) : (
                revision && <Badge value={revision.review} />
              )}
            </div>
          )}
        </div>
      </div>
      <div data-notice-slot />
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
        <div className="rb-phase-next">
          <span className="rb-phase-info">{stepHint}</span>
          {tab === "text" &&
            editor &&
            (changes.labels.undo || changes.labels.redo) && (
              <div
                className="mq-cue-history"
                role="group"
                aria-label="编辑历史"
              >
                {(["undo", "redo"] as const).map((key) => {
                  const undo = key === "undo";
                  const label = undo ? "撤销" : "重做";
                  return (
                    <button
                      key={key}
                      disabled={
                        pending ||
                        translating ||
                        busyAsr ||
                        !changes.labels[key]
                      }
                      aria-label={label}
                      onClick={() => stepHistory(key)}
                      title={
                        label +
                        changes.labels[key] +
                        (undo ? " (Ctrl / ⌘ + Z)" : " (Ctrl / ⌘ + Shift + Z)")
                      }
                    >
                      {undo ? <Undo2 size={14} /> : <Redo2 size={14} />}
                      {label}
                    </button>
                  );
                })}
              </div>
            )}
          {revision && !dirty && (
            <button disabled={translating} onClick={() => setModal("export")}>
              <Download size={14} />
              导出字幕
            </button>
          )}
        </div>
      </div>
      <Problem text={err} />
      {history && revision && (
        <div className="rb-recover" role="status">
          <div>
            <strong>正在使用历史字幕 V{revision.number}</strong>
            <small>
              切换制作工序会继续使用这版字幕。最新版本为 V
              {data.versions[0].number}。
            </small>
          </div>
          <button disabled={pending} onClick={() => changeVersion("")}>
            回到最新版本
          </button>
        </div>
      )}
      {editor && tab === "text" && !dirty && langDraft && !history && (
        <section className="rb-recover" role="status">
          <div>
            <strong>发现未保存的字幕草稿</strong>
            <small>
              {new Date(langDraft.time).toLocaleString("zh-CN", {
                month: "numeric",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}{" "}
              · {langDraft.cues.length} 段
              {conflicting
                ? " · 剧集已有更新，恢复后请对照最新版本再保存。"
                : " · 只在当前标签页暂存，未改动已保存的版本。"}
            </small>
          </div>
          <div className="actions">
            <button
              disabled={pending || translating || busyAsr}
              onClick={() => {
                if (
                  conflicting &&
                  !confirm(
                    "草稿基于不同版本或原声。确定载入草稿并以当前版本为基础另存吗？已保存的版本会保留。",
                  )
                )
                  return;
                remember("恢复草稿");
                showCues(langDraft.cues, langDraft.cursor);
              }}
            >
              恢复草稿
            </button>
            <button
              className="text-button"
              onClick={() => {
                if (confirm("确定丢弃当前标签页暂存的这份草稿？"))
                  draftCopy.forget();
              }}
            >
              丢弃
            </button>
          </div>
        </section>
      )}
      {dirty && draftCopy.error && (
        <Problem text="无法暂存草稿。离开或刷新前，请先保存新版本。" />
      )}
      {lastJob?.state === "failed" && !submitted.length && (
        <div className="rb-failure" role="alert">
          {kinds[lastJob.kind]}失败 · {lastJob.error}
          <button
            className="text-button"
            onClick={() => go("tasks/" + lastJob.id)}
          >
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
      {tab === "text" &&
        ep.detection.subtitle_language &&
        !!cues.length &&
        !revision &&
        !translating &&
        typeof inspectionNotice === "string" && (
          <div className="notice" role="status">
            {inspectionNotice}
          </div>
        )}
      {tab === "text" && stale && editor && (
        <section className="rb-recover" role="status">
          <div>
            <strong>字幕已有新版本 V{data.versions[0]?.number}</strong>
            <small>
              你的改动还在。对照两份稿子后，可以继续修改，再保存新版本。
            </small>
          </div>
          <button disabled={pending || translating} onClick={compareLatest}>
            对照最新稿
          </button>
        </section>
      )}
      {modal === "compare-latest" && comparison?.revision && (
        <SubtitleConflict
          key={comparison.revision.id}
          original={initialCues.current}
          local={cues}
          latest={comparison.revision}
          total={total}
          close={() => {
            setModal("");
            setComparison(null);
          }}
          apply={applyComparedText}
        />
      )}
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
              remember("统一原文语言");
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
              {missing >= 0 && editor && (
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
        <div className="rb-tools actions mq-voice-tools">
          {editor &&
            approved &&
            partiallyRecorded &&
            !data.repair_cues?.length && (
              <button
                className="primary"
                disabled={pending || dubbingQueued}
                onClick={() => job("tts", { cues: unrecorded, voice, speed })}
              >
                <AudioLines size={15} />
                补齐 {unrecorded.length} 段配音
              </button>
            )}
          {approved && reviewer && pendingKeys.size > 0 && (
            <button
              className={!soundReady && !unrecorded.length ? "primary" : ""}
              disabled={pending}
              onClick={() => {
                const cursor =
                  nextReview ?? cues.findIndex((c) => pendingKeys.has(c.key));
                if (cursor < 0) return;
                setFilter("");
                pick(cursor);
                requestAnimationFrame(() =>
                  document
                    .querySelector<HTMLAudioElement>(
                      ".take[data-pending] audio",
                    )
                    ?.focus(),
                );
              }}
            >
              定位待审录音 · {pendingKeys.size} 段
            </button>
          )}
          <button
            className={
              approved &&
              unrecorded.length === cues.length &&
              !data.repair_cues?.length
                ? "primary"
                : ""
            }
            disabled={!approved || !editor || pending || dubbingQueued}
            onClick={() => {
              if (confirm("按角色声线生成本版本全部片段？系统将保留已有录音。"))
                job("tts", { voice, speed });
            }}
          >
            生成全稿配音
          </button>
          <button
            className={soundReady ? "primary" : ""}
            onClick={() => go("studio/" + lid + "/make")}
          >
            选择音轨并合成 {soundReady && <ArrowRight size={14} />}
          </button>
          {approved && (
            <span className="mq-track-total">
              可用配音 {Object.keys(chosen).length} / {cues.length} 段
            </span>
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
      {reader.dialog}
      {modal === "timing" && cue && (
        <TimingTools
          key={cue.key}
          cues={cues}
          total={total}
          source={ep.source}
          index={active}
          position={playhead}
          disabled={!editor || pending || translating || busyAsr}
          close={() => setModal("")}
          apply={(lines, label) => {
            remember(label);
            showCues(lines, active);
            setModal("");
          }}
        />
      )}
      {modal === "proof" && tab === "text" && (
        <Proofread
          cues={cues}
          locale={loc.locale}
          editable={
            editor && !pending && !translating && !busyAsr && !pr.archived
          }
          close={() => setModal("")}
          locate={focusTranslation}
          apply={(changed) => {
            if (
              !editor ||
              pending ||
              translating ||
              busyAsr ||
              pr.archived ||
              !changed.size
            )
              return;
            remember("批量替换");
            const updated = cues.map((c, i) =>
              changed.has(i) ? { ...c, target: changed.get(i)! } : c,
            );
            setModal("");
            showCues(updated, changed.keys().next().value ?? active);
            notify("已替换 " + changed.size + " 段译文。保存后将生成新版本。");
          }}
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
            {cues.length > 0 && <button onClick={openProof}>校对与替换</button>}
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
                      remember("载入原文");
                      showCues(data.transcript, 0);
                    }
                  }}
                >
                  {ep.detection.subtitle_language
                    ? "载入随片原文"
                    : "载入原文转录"}
                </button>
              )}
              <button
                disabled={
                  !editor ||
                  pending ||
                  (history && !dirty) ||
                  !!saveBlocked ||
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
            <h2>
              {busyAsr
                ? "正在转录原声"
                : ep.state === "failed"
                  ? "需要重新检查视频"
                  : "制作" + langs[loc.locale] + "字幕"}
            </h2>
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
        <div className="editor-grid">
          {modal !== "cues" && <div className="rb-rail">{rail}</div>}

          <section
            className="edit-panel"
            aria-busy={translating}
            id={tab === "voice" ? "tool-dub-review" : "tool-translation"}
            tabIndex={-1}
          >
            <div data-notice-slot />
            <div className="panel-title">
              <h2>
                <SlidersHorizontal size={15} />
                {tab === "text" ? "双语校对" : "配音与试听"}
              </h2>
              <button
                className="rb-compact-nav"
                onClick={() => setModal("cues")}
              >
                <ListFilter size={14} /> 剧集与对白{" "}
                <small>{cues.length} 段</small>
              </button>
              {tab === "text" && missing >= 0 && !translating ? (
                <button
                  className="text-button rb-issue-link"
                  onClick={() => {
                    const n = [...cues.keys()]
                      .map((i) => (active + i + 1) % cues.length)
                      .find((i) => !cues[i].target.trim());
                    if (n !== undefined) focusTranslation(n);
                  }}
                >
                  待译 {cues.filter((c) => !c.target.trim()).length} 段{" "}
                  <ChevronRight size={14} />
                </button>
              ) : tab === "voice" &&
                approved &&
                Object.keys(chosen).length < cues.length ? (
                <button
                  className="text-button rb-issue-link"
                  onClick={() => {
                    const n = [...cues.keys()]
                      .map((i) => (active + i + 1) % cues.length)
                      .find((i) => !chosen[cues[i].key]);
                    if (n !== undefined) {
                      setFilter("");
                      pick(n);
                    }
                  }}
                >
                  未通过 {cues.length - Object.keys(chosen).length} 段{" "}
                  <ChevronRight size={14} />
                </button>
              ) : tab === "text" && cues.length > 0 ? (
                <button
                  className="text-button rb-issue-link"
                  onClick={openProof}
                >
                  校对与替换
                </button>
              ) : (
                <span>{loc.locale}</span>
              )}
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
                  <div className="mq-cue-controls">
                    <button
                      className="mq-open-timing"
                      aria-label="校时与剪辑"
                      title="调整时间、平移、拆分与合并台词"
                      disabled={
                        !editor || pending || translating || busyAsr || !total
                      }
                      onClick={openTiming}
                    >
                      <Clock3 size={14} />
                      <span>
                        {preciseTime(cue.start)} – {preciseTime(cue.end)}
                      </span>
                      校时与剪辑
                    </button>
                    <details className="rb-cue-settings">
                      <summary>
                        {cue.speaker || "设置角色"} ·{" "}
                        {langs[cue.lang || ep.source] || "原文语言"}
                      </summary>
                      <div className="form-pair rb-speaker">
                        <Field label="角色">
                          <input
                            maxLength={80}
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
                  </div>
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
                      id="studio-target-text"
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
                      {stale && editor && (
                        <button
                          disabled={pending || translating}
                          onClick={compareLatest}
                        >
                          核对版本差异
                        </button>
                      )}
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
                      title="保存为新版本（Ctrl / ⌘ + S）"
                      onClick={save}
                    >
                      <Save size={15} />
                      {history ? "另存为新版本" : "保存新版本"}
                    </button>
                    {editor && ep.source && (
                      <TranslateLine
                        cue={cue}
                        index={active}
                        source={cue.lang || ep.source}
                        target={loc.locale}
                        mode={mode}
                        contextual={w.context_mt}
                        project={pr.id}
                        disabled={
                          pending || translating || busyAsr || isDraftInvalid
                        }
                        apply={(target) => edit({ target }, true)}
                      />
                    )}
                    <button
                      disabled={
                        !editor || pending || translating || cues.length < 2
                      }
                      title={
                        cues.length < 2
                          ? "请至少保留一段对白"
                          : "从当前编辑稿移除"
                      }
                      onClick={() => {
                        if (confirm("从当前草稿移除此片段？")) {
                          remember("移除片段");
                          showCues(
                            cues.filter((_, i) => i !== active),
                            active - 1,
                          );
                        }
                      }}
                    >
                      移除片段
                    </button>
                  </div>
                  <button
                    className="rb-phone-jump text-button"
                    onClick={() =>
                      document
                        .querySelector(".rb-monitor")
                        ?.scrollIntoView({ block: "start" })
                    }
                  >
                    <Film size={15} />
                    查看画面与时间轴
                  </button>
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
                    apply={(target) => edit({ target }, true)}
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
                      可先试听角色声线，也可以导入真人录音。{" "}
                      <a
                        href="/voice-credits.html"
                        target="_blank"
                        rel="noopener"
                        className="mq-mei-link"
                      >
                        日语声线授权说明
                      </a>
                    </small>
                  )}
                  {approved && !dirty && (editor || reviewer) && (
                    <LipSync
                      state={lip}
                      data={data}
                      active={active}
                      disabled={pending || renderRunning || !!history}
                      takes={Object.fromEntries(
                        revision.segments.map((row) => [
                          row.key,
                          chosen[row.key] ??
                            recordings
                              .get(row.key)
                              ?.find((t) => !t.return_reason)?.id,
                        ]),
                      )}
                    />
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
                      <Mic size={15} />
                      录音或导入
                    </button>
                  </div>
                  {currentTakes.map((t) => (
                    <div
                      className="take"
                      data-pending={
                        !t.approved && !t.return_reason ? "" : undefined
                      }
                      key={t.id}
                    >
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
                          {reviewer && nextReview !== undefined && (
                            <button
                              disabled={pending}
                              onClick={async () => {
                                const next = nextReview;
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
            canSync={!!w.lip_sync?.available}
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
            editing={dirty}
            cues={cues}
            takes={dirty ? [] : data.takes}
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
          <div data-notice-slot>
            {lipProgress(lastJob) && (
              <p role="status">{lipProgress(lastJob)}</p>
            )}
          </div>
          {rendered && (
            <section className="rb-rendered">
              <video
                controls
                playsInline
                preload="metadata"
                ref={filmPlayer}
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
                <LipResult
                  report={rendered.manifest.qc.lip_sync}
                  player={filmPlayer}
                  lines={cues}
                />
                <div className="actions">
                  <button
                    className="primary"
                    onClick={() => go("review/" + rendered.id)}
                  >
                    打开成片审核 <ArrowRight size={15} />
                  </button>
                  <FilmComparison
                    episode={data.episode}
                    workspace={w}
                    locale={loc.locale}
                    film={rendered}
                    player={filmPlayer}
                    firstLine={cues[0]?.start}
                  />
                  {rendered.review === "approved" && (
                    <>
                      <button onClick={() => go("delivery/" + rendered.id)}>
                        交付文件
                      </button>
                      <a
                        className="button-link"
                        href={fileUrl(rendered.asset, true)}
                      >
                        下载 MP4
                      </a>
                    </>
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
          {revision && (
            <VoiceManifest
              key={revision.id}
              cues={revision.segments}
              recordings={recordings}
              selected={chosen}
              approved={approved}
              choose={(key, id) => setTakes((prev) => ({ ...prev, [key]: id }))}
              notify={notify}
              locate={(row) => go("studio/" + lid + "/voice/cue-" + row.key)}
            />
          )}
          {!revision && <Empty>先保存并审核字幕，再准备片段配音。</Empty>}
          {approved && (editor || reviewer) && (
            <LipSync
              state={lip}
              data={data}
              takes={chosen}
              disabled={pending || renderRunning || !!history}
            />
          )}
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
                    ...lip.payload,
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
                data-initial-focus=""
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
      {recording && (
        <RecordingDialog
          session={recording}
          run={run}
          pending={pending}
          onDirty={setRecordingDirty}
          close={() => setRecording(null)}
        />
      )}
    </div>
  );
}
