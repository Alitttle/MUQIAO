import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Download,
  LoaderCircle,
  SlidersHorizontal,
} from "lucide-react";
import {
  api,
  apiRoot,
  detail,
  epLabel,
  fileUrl,
  langs,
  lipProgress,
  sampleBed,
  suspectTranslation,
  type Cue,
  type Job,
  type Loc,
  type StudioData,
  type Take,
  type Workspace,
} from "./api";
import { Loading, Modal, Problem, type Navigate, type Notify } from "./ui";
import { ConvertRevision } from "./ConvertRevision";
import { useStudioDraft } from "./studioDraft";
import { useTranslationMode } from "./TranslationMode";
import { SourceLanguage } from "./SourceLanguage";
import { GuidedPlayback } from "./GuidedPlayback";
import { FlowSteps } from "./FlowSteps";
import { LipSync, LipResult, useLipSync } from "./LipSync";
import "./guided-studio.css";

type Props = {
  w: Workspace;
  lid: string;
  go: Navigate;
  refresh: () => Promise<void>;
  notify: Notify;
  onDirty: (value: boolean) => void;
};
const waiting = (job: Job) => job.state === "queued" || job.state === "running";
const processing: Record<string, string> = {
  inspect: "正在读取视频",
  asr: "正在识别对白",
  translate: "正在翻译字幕",
  tts: "正在生成配音",
  render: "正在合成成片",
};

export function GuidedStudio(props: Props) {
  const { w, lid, go } = props;
  const loc = w.localizations.find((l) => l.id === lid);
  const ep = w.episodes.find((e) => e.id === loc?.episode);
  const jobs = w.jobs.filter(
    (j) =>
      j.episode === ep?.id &&
      (j.loc === lid || j.kind === "inspect" || j.kind === "asr"),
  );
  const stamp = [
    loc?.latest,
    loc?.recorded,
    loc?.review,
    loc?.pending_takes,
    loc?.approved_takes,
    ep?.source,
    ep?.state,
    ep?.transcript_count,
    ...jobs.slice(0, 4).map((j) => j.id + j.state),
  ].join("/");
  const [detailData, load] = useState<StudioData>();
  const [error, fail] = useState("");
  const [round, reload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [editing, edit] = useState(false);
  const [languages, showLanguages] = useState(false);
  const update = useCallback(() => reload((i) => i + 1), []);
  const current = useRef(0);
  useEffect(() => {
    if (!loc || !ep || editing || busy) return;
    let valid = true;
    const ticket = ++current.current;
    void api<StudioData>("/localizations/" + lid)
      .then((result) => {
        if (valid && ticket === current.current) {
          fail("");
          load(result);
        }
      })
      .catch((e) => {
        if (valid) fail(detail(e));
      });
    return () => {
      valid = false;
    };
  }, [stamp, lid, round, editing, busy]);
  if (!loc || !ep)
    return (
      <>
        <h1>未找到这个版本</h1>
        <button onClick={() => go("library")}>返回我的项目</button>
      </>
    );
  return (
    <div className="guided">
      {error && (
        <div role="alert">
          {error} <button onClick={update}>重新加载</button>
        </div>
      )}
      {detailData ? (
        <Step
          {...props}
          loc={loc}
          data={detailData}
          jobs={jobs}
          editing={editing}
          languages={languages}
          showLanguages={showLanguages}
          edit={edit}
          busy={busy}
          setBusy={setBusy}
          reload={update}
          key={detailData.revision?.id ?? "untranslated"}
        />
      ) : (
        !error && <Loading />
      )}
    </div>
  );
}

function Step({
  w,
  go,
  refresh,
  notify,
  onDirty,
  data,
  loc,
  jobs,
  languages,
  showLanguages,
  editing,
  edit,
  busy,
  setBusy,
  reload,
}: Props & {
  loc: Loc;
  data: StudioData;
  jobs: Job[];
  languages: boolean;
  showLanguages: (open: boolean) => void;
  editing: boolean;
  edit: (dirty: boolean) => void;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  reload: () => void;
}) {
  const { revision: rev, episode: ep, locale } = data;
  const project = w.projects.find((p) => p.id === ep.project);
  const archived = !!project?.archived;
  const editor = !archived && ["Editor", "Owner"].includes(w.user.role);
  const reviewer = !archived && ["Reviewer", "Owner"].includes(w.user.role);
  const lang = langs[locale];
  const versions = w.localizations.filter((item) => item.episode === ep.id);
  const [rain, setRain] = useState(true);
  const sound = sampleBed(w, ep);
  const url = "/localizations/" + data.id;
  const { mode } = useTranslationMode(w.context_mt);
  const [stageView, setView] = useState<number>();
  const [draft, write] = useState<Cue[]>();
  const [highlight, choose] = useState(-1);
  const [source, selectSource] = useState<string>();
  const detected =
    source ?? (ep.source || ep.detection.language || project?.source || "");
  const [problem, fail] = useState("");
  const locked = useRef(false);
  const pending = jobs.find(waiting);
  const failed = jobs.find(
    (j) => j.state === "failed" && (!j.base || j.base === rev?.id),
  );
  const notice = jobs.find((j) => j.kind === "inspect")?.result.notice;
  const approved = rev?.review === "approved";
  const film = w.media.find((m) => m.loc === data.id && m.revision === rev?.id);
  const lip = useLipSync(w, data, film);
  // A lip-only revision must not silently restore ambience the editor removed.
  const background = film ? film.manifest.background : rain ? sound : undefined;
  const filmPlayer = useRef<HTMLVideoElement>(null);
  const stageAvailable = !approved ? 1 : film ? 3 : 2;
  const stage =
    pending?.kind === "inspect"
      ? 0
      : pending?.kind === "render"
        ? 3
        : pending?.kind === "tts"
          ? 2
          : pending
            ? 1
            : Math.min(stageView ?? stageAvailable, stageAvailable);
  const lines = draft ?? rev?.segments ?? data.transcript;
  const touched = useStudioDraft({
    user: w.user.id,
    lid: "guided-" + data.id,
    enabled: editor,
    dirty: editing,
    cues: lines,
    base: rev?.id ?? null,
    source: ep.source,
    active: Math.max(highlight, 0),
  });
  const recover = touched.backup;
  const stale =
    (rev?.id ?? null) !== loc.latest ||
    ep.source !== w.episodes.find((e) => e.id === ep.id)?.source;
  const assignments: Record<string, Take | undefined> = Object.create(null);
  for (const take of data.takes) {
    if (
      !take.return_reason &&
      (!assignments[take.cue] ||
        (!assignments[take.cue]?.approved && take.approved) ||
        (take.approved && take.id === film?.manifest.takes[take.cue]))
    )
      assignments[take.cue] = take;
  }
  const missing = lines.filter((c) => !assignments[c.key]).map((c) => c.key);
  const unapproved = lines.filter((c) => !assignments[c.key]?.approved);
  const takes = Object.fromEntries(
    lines.map((c) => [c.key, assignments[c.key]?.id]),
  );
  const missingText = lines.findIndex((c) => !c.target.trim());
  const suspect = suspectTranslation(lines, locale);
  const invalid = missingText >= 0 ? missingText : suspect;
  const mismatch = !!rev && rev.language !== ep.source;
  const valid = invalid === -1 && !mismatch && !!rev;
  const canChange = stage === 1 && !!rev && editor && !mismatch && !pending;
  const advanced = (tab: string) => go("studio/" + data.id + "/" + tab);
  const advancedStage = stage === 3 ? "make" : stage === 2 ? "voice" : "text";
  const inFlight = busy || !!pending || (stale && !editing);
  const readonlyJob = archived || inFlight;
  useEffect(() => {
    onDirty(editing || busy);
    return () => onDirty(false);
  }, [editing, busy, onDirty]);
  function change(key: string, value: string) {
    const next = lines.map((c) =>
      c.key === key ? { ...c, target: value } : c,
    );
    const dirty = next.some((c, i) => c.target !== rev?.segments[i]?.target);
    write(dirty ? next : undefined);
    edit(dirty);
    if (!dirty) touched.forget();
    fail("");
  }
  function discard() {
    write(undefined);
    edit(false);
    touched.forget();
    fail("");
  }
  function jump(index: number) {
    if (editing || inFlight) return;
    setView(index === stageAvailable ? undefined : index);
    choose(-1);
    fail("");
  }
  function focusInvalid() {
    choose(invalid);
    document.getElementById("guided-word-" + invalid)?.focus();
  }
  async function run(
    work: () => Promise<unknown>,
    saved = false,
    message = "",
  ) {
    if (locked.current || readonlyJob) return;
    locked.current = true;
    notify("");
    setBusy(true);
    fail("");
    let success = false;
    try {
      await work();
      success = true;
      if (saved) {
        // Keep the saved text visible until the new revision is loaded.
        edit(false);
        touched.forget();
      }
      setView(undefined);
      choose(-1);
      await refresh();
      if (message) notify(message);
    } catch (e) {
      fail((success ? "已提交，请刷新查看结果。" : "") + detail(e));
      if (!success) await refresh().catch(() => {});
    } finally {
      locked.current = false;
      setBusy(false);
      reload();
    }
  }
  const job = (kind: string, extra: Record<string, unknown> = {}) =>
    api(url + "/jobs", "POST", {
      kind,
      key: crypto.randomUUID(),
      base: rev?.id ?? null,
      ...extra,
    });
  function save() {
    if (!editing || !rev || !editor || stale) return;
    return run(
      () => api(url + "/revisions", "POST", { segments: lines, base: rev.id }),
      true,
      "字幕已保存，可继续制作。",
    );
  }
  function confirm(stage: "subtitles" | "voices") {
    if (!rev || stale || !reviewer || !valid) return;
    return run(
      () =>
        api(url + "/confirm", "POST", {
          key: crypto.randomUUID(),
          stage,
          base: rev.id,
          start_next: editor,
          ...(stage === "voices"
            ? {
                takes,
                background: editor ? background : undefined,
                ...(editor ? lip.payload : {}),
              }
            : editing
              ? { segments: lines }
              : {}),
        }),
      stage === "subtitles" && editing,
      editor ? "" : "已确认，请通知编辑继续制作。",
    );
  }
  function translate() {
    return run(async () => {
      if (!ep.source && detected)
        await api("/episodes/" + ep.id + "/source", "PUT", {
          source: detected,
        });
      await job("translate", { translation_mode: mode });
    });
  }
  function approveFilm() {
    if (!film || !reviewer) return;
    return run(() =>
      api("/media/" + film.id + "/review", "POST", { decision: "approved" }),
    );
  }
  const action = (label: string, perform: () => unknown, disabled = false) => (
    <button
      className="primary guided-next"
      disabled={disabled || inFlight || stale}
      onClick={() => void perform()}
    >
      {busy ? (
        <>
          <LoaderCircle size={17} className="qt-spin" />
          正在提交…
        </>
      ) : (
        <>
          {label}
          <ArrowRight size={17} />
        </>
      )}
    </button>
  );
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "s" &&
        editing &&
        !document.querySelector("dialog[open],.sidebar.open")
      ) {
        e.preventDefault();
        if (!e.repeat) void save();
      }
    };
    addEventListener("keydown", handler);
    return () => removeEventListener("keydown", handler);
  });
  let title = "",
    hint: ReactNode = "",
    primary: ReactNode,
    extra: ReactNode,
    secondary: ReactNode;
  if (archived) {
    title = "这个项目已归档";
    hint = "恢复项目后才能继续制作。";
    primary = <button onClick={() => go("projects")}>查看项目</button>;
  } else if (pending) {
    title = pending.lip_sync
      ? "正在同步口型并合成成片"
      : (processing[pending.kind] ?? "正在制作");
    hint =
      (pending.state === "queued"
        ? "已排队。"
        : lipProgress(pending)
          ? lipProgress(pending) + "。"
          : "完成后会自动进入下一步。") +
      "可以先离开，稍后从「我的项目」继续。";
    primary = (
      <button onClick={() => go("tasks/" + pending.id)}>
        查看进度
        <ChevronRight size={16} />
      </button>
    );
  } else if (ep.state === "failed") {
    title = "视频检测未通过";
    hint = failed?.error || "请检查视频格式或选择另一份素材。";
    if (editor)
      primary =
        failed && failed.attempts < 3
          ? action("重新检测", () =>
              run(() => api("/jobs/" + failed.id + "/retry", "POST")),
            )
          : action("更换视频", () => go("start"));
  } else if (ep.state !== "ready") {
    title = "正在读取视频";
    hint = "完成后会自动更新。";
    primary = <button onClick={() => go("tasks")}>查看任务</button>;
  } else if (mismatch) {
    title = "原声语言已更改";
    hint = "请在精细编辑中核对原声与当前字幕，再保存新版本。";
    primary = action("打开精细编辑", () => advanced("text"));
  } else if (!rev && !lines.length) {
    title = "准备字幕";
    hint =
      typeof notice === "string"
        ? notice
        : ep.meta.audio_tracks
          ? "从原声自动识别对白，或导入你已有的字幕。"
          : "视频没有音轨，可以在编辑器导入字幕。";
    if (editor && ep.meta.audio_tracks)
      primary = action("识别对白", () => run(() => job("asr")));
    if (editor)
      secondary = (
        <button onClick={() => advanced("text")}>导入或手写字幕</button>
      );
  } else if (!rev) {
    title = ep.source ? "翻译成" + lang : "确认视频原声";
    hint = ep.source
      ? "请核对下方原文，翻译会保留时间码。"
      : "已识别 " + lines.length + " 句对白。听一段原声，检查语言是否正确。";
    if (!ep.source)
      extra = (
        <label className="guided-original">
          视频原声语言
          <SourceLanguage
            label="视频原声语言"
            value={detected}
            onChange={selectSource}
            disabled={!editor || busy}
          />
        </label>
      );
    if (editor)
      primary = action(
        (ep.source ? "一键翻译为" : "确认并翻译为") + lang,
        translate,
        !ep.source && !detected,
      );
    else hint = "请由编辑确认原声并翻译。";
  } else if (stage === 1) {
    title = "校对" + lang + "字幕";
    hint = editor
      ? "对照原声检查译文，点击译文就能修改。"
      : "请对照原声检查译文。";
    if (approved && !editing) {
      hint = "已确认的字幕可下载。修改后需要重新生成配音。";
      primary = action(stageAvailable === 3 ? "返回成片" : "返回配音", () =>
        jump(stageAvailable),
      );
    } else if (rev.review === "changes" && !editing) {
      hint = "审核意见：" + rev.return_reason;
      primary = editor
        ? action("打开精细编辑", () => advanced("text"))
        : undefined;
    } else if (reviewer) {
      primary = action(
        editor ? "确认字幕并生成配音" : "确认字幕通过",
        () => confirm("subtitles"),
        !valid,
      );
    } else if (!editing) {
      hint = editor
        ? "修改后保存，请审核员确认字幕再配音。"
        : "等待审核员确认字幕。";
    }
    if (editing) {
      secondary = (
        <>
          <button disabled={busy || stale} onClick={save}>
            保存修改
          </button>
          <button disabled={busy} onClick={discard}>
            撤销修改
          </button>
        </>
      );
    } else if (valid && !inFlight && !draft) {
      // After saving, the editor still shows the draft until the new revision
      // mounts. The previous export URL must never be presented in that gap.
      secondary = (
        <a
          className="button-link"
          href={apiRoot + "/revisions/" + rev.id + "/export"}
          download
        >
          <Download size={16} />
          下载字幕
        </a>
      );
    }
    if (invalid >= 0)
      extra = (
        <button className="text-button guided-issue" onClick={focusInvalid}>
          第 {invalid + 1} 句{missingText >= 0 ? "缺少译文" : "没有检测到日文"}
          ，点击检查
          <ChevronRight size={15} />
        </button>
      );
  } else if (stage === 2) {
    title = "试听" + lang + "配音";
    if (missing.length) {
      hint =
        (missing.length === lines.length
          ? "字幕已通过。"
          : "还有 " + missing.length + " 句没有配音。") +
        (editor ? "将按项目中的角色声音生成。" : "请编辑生成或上传录音。");
      if (editor)
        primary = action(
          missing.length === lines.length ? "生成配音" : "生成缺少的配音",
          () => run(() => job("tts", { cues: missing })),
        );
    } else if (!unapproved.length) {
      hint =
        film && !lip.modified
          ? "配音已确认，可返回成片预览。"
          : lip.modified
            ? "口型设置有更改。重新合成会保留之前的版本。"
            : "配音已确认，合成后会生成带字幕的视频。";
      primary =
        film && !lip.modified
          ? action("返回成片", () => jump(3))
          : editor
            ? action(film ? "按新设置合成" : "合成成片", () =>
                run(() =>
                  job("render", {
                    takes,
                    background,
                    quality: film?.manifest.quality,
                    ...lip.payload,
                  }),
                ),
              )
            : undefined;
    } else {
      hint = reviewer
        ? editor
          ? "试听对白或试看口型，确认后合成整集。"
          : "请试听并确认 " + unapproved.length + " 句待审配音。"
        : "等待审核员确认配音。";
      if (reviewer)
        primary = action(editor ? "确认配音并合成" : "确认配音通过", () =>
          confirm("voices"),
        );
    }
    secondary = (
      <>
        <button onClick={() => advanced("voice")}>更换配音</button>
        {sound && editor && !film && (
          <label className="check">
            <input
              type="checkbox"
              checked={rain}
              disabled={inFlight}
              onChange={(e) => setRain(e.target.checked)}
            />
            合成时保留站台雨声
          </label>
        )}
      </>
    );
  } else if (film) {
    title =
      film.review === "approved" ? lang + "成片可下载" : "预览" + lang + "成片";
    if (film.review === "approved") {
      hint = "已通过成片审核。交付包还包含字幕和配音等文件。";
      primary = (
        <a
          className="primary button-link guided-next"
          href={fileUrl(film.asset, true)}
          download
        >
          <Download size={17} />
          下载成片
        </a>
      );
      secondary = (
        <a
          className="button-link"
          href={apiRoot + "/media/" + film.id + "/package"}
          download
        >
          下载交付包
        </a>
      );
    } else {
      hint =
        film.review === "pending"
          ? reviewer
            ? "播放成片核对字幕和声音，审核通过后即可下载。"
            : "等待审核员确认成片。"
          : "审核意见：" + film.comment;
      if (film.review === "pending" && reviewer)
        primary = action("审核通过", approveFilm);
      if (film.review !== "pending" && editor)
        primary = action("修改成片", () => advanced("make"));
      secondary = (
        <button onClick={() => go("review/" + film.id)}>批注与审核</button>
      );
    }
  }
  const reason =
    failed &&
    !pending &&
    failed === jobs[0] &&
    ep.state === "ready" &&
    (!film || failed.kind === "render")
      ? failed.error
      : "";
  return (
    <>
      <div className="guided-top">
        <button className="text-button" onClick={() => go("library")}>
          <ChevronLeft size={16} />
          我的项目
        </button>
        <span className="guided-scope">
          <span title={ep.title}>
            {epLabel(ep.number)} · {ep.title}
          </span>
          {versions.length > 1 || (editor && rev) ? (
            <button
              className="text-button"
              disabled={busy}
              aria-haspopup="dialog"
              aria-label={"切换或翻译语言，当前" + lang}
              onClick={() => showLanguages(true)}
            >
              <span>切换语言</span> {lang} <ChevronRight size={14} />
            </button>
          ) : (
            lang
          )}
        </span>
        <button
          disabled={busy}
          onClick={() => advanced(advancedStage)}
          className="text-button"
        >
          <SlidersHorizontal size={16} />
          精细编辑
        </button>
      </div>
      {languages && (
        <Modal title="切换或翻译语言" onClose={() => showLanguages(false)}>
          <div className="guided-languages">
            <h3>打开本集已有语言</h3>
            <div className="actions">
              {versions.map((item) => (
                <button
                  key={item.id}
                  aria-pressed={item.id === data.id}
                  disabled={item.id === data.id || busy}
                  onClick={() => {
                    showLanguages(false);
                    go("produce/" + item.id);
                  }}
                >
                  {langs[item.locale]}
                </button>
              ))}
            </div>
            {editor && rev && (
              <section>
                <h3>用这份{lang}字幕翻译</h3>
                {!valid || stale ? (
                  <p role="alert">请先核对并保存当前字幕。</p>
                ) : editing ? (
                  <>
                    <p>保存当前修改后，即可用新译文转换语言。</p>
                    <Problem text={problem} />
                    <button
                      className="primary"
                      disabled={inFlight}
                      onClick={save}
                    >
                      保存当前字幕
                    </button>
                  </>
                ) : (
                  <ConvertRevision
                    guided
                    mode={mode}
                    w={w}
                    episode={ep.id}
                    locale={locale}
                    revision={rev}
                    dirty={editing}
                    refresh={refresh}
                    go={go}
                    notify={notify}
                    disabled={inFlight}
                  />
                )}
              </section>
            )}
          </div>
        </Modal>
      )}
      <FlowSteps
        stage={stage}
        available={pending ? stage : stageAvailable}
        jump={editing || inFlight ? undefined : jump}
      />
      <div className="guided-heading">
        <div>
          <h1 aria-live="polite">{title}</h1>
          <p>{hint}</p>
        </div>
        {extra}
        {primary}
      </div>
      <div className="guided-notes" data-notice-slot>
        {pending && (
          <progress
            aria-label={title}
            value={
              pending.result.progress?.total
                ? pending.result.progress.done
                : undefined
            }
            max={pending.result.progress?.total || 1}
          />
        )}
        {!pending &&
          stage === 2 &&
          valid &&
          !archived &&
          (editor || reviewer) && (
            <LipSync
              state={lip}
              data={data}
              takes={takes}
              disabled={inFlight}
              active={highlight >= 0 ? highlight : undefined}
            />
          )}
        {!pending && stage === 3 && film && (
          <LipResult
            report={film.manifest.qc.lip_sync}
            lines={lines}
            player={filmPlayer}
            select={choose}
          />
        )}
        {!inFlight &&
          stage === 3 &&
          film &&
          !film.manifest.qc.lip_sync &&
          lip.support?.available &&
          editor &&
          valid &&
          !unapproved.length && (
            <div className="mq-lip-control">
              <div className="mq-lip-name">
                <div>
                  <strong>这版保留了原画</strong>
                  <span>沿用现有配音，另存一版同步口型的成片</span>
                </div>
              </div>
              <div className="mq-lip-actions">
                <button
                  type="button"
                  onClick={() => {
                    if (!lip.enabled) lip.toggle();
                    jump(2);
                  }}
                >
                  补做口型
                </button>
              </div>
            </div>
          )}
        <Problem text={problem || reason} />
        {stale && editing && (
          <p role="alert">
            字幕已有更新。当前改动仍保留，请复制修改内容，再撤销修改以查看最新稿。
          </p>
        )}
        {touched.error && <p role="alert">浏览器无法暂存修改，请及时保存。</p>}
        {!editing && recover && rev && (
          <div className="guided-restore">
            发现未保存的校对记录。
            {recover.base === rev.id &&
            recover.source === ep.source &&
            recover.cues.length === lines.length ? (
              <button
                onClick={() => {
                  write(recover.cues);
                  edit(true);
                  choose(recover.cursor);
                  setView(1);
                  touched.forget();
                }}
              >
                恢复修改
              </button>
            ) : (
              <button
                onClick={() => {
                  const url = URL.createObjectURL(
                    new Blob([recover.cues.map((c) => c.target).join("\n")], {
                      type: "text/plain;charset=utf-8",
                    }),
                  );
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = "校对草稿.txt";
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(url), 1500);
                }}
              >
                下载旧稿
              </button>
            )}
            <button onClick={touched.forget}>忽略</button>
          </div>
        )}
      </div>
      <GuidedPlayback
        workspace={w}
        video={filmPlayer}
        canSync={!!w.lip_sync?.available}
        key={stage + ":" + (film?.id ?? "")}
        episode={ep}
        stage={stage}
        film={film}
        previewId={
          stage === 1 && valid && !inFlight && !stale && (editor || reviewer)
            ? data.id
            : undefined
        }
        lines={lines}
        recordings={assignments}
        locale={locale}
        canChange={canChange}
        change={change}
        invalid={rev && stage === 1 ? invalid : -1}
        select={choose}
        highlight={highlight}
        locked={inFlight}
      />
      <div className="guided-actions">
        <div className="guided-other">
          {stage > 1 && !inFlight && (
            <button className="text-button" onClick={() => jump(stage - 1)}>
              <ChevronLeft size={15} />
              {stage === 2 ? "返回字幕" : "返回配音"}
            </button>
          )}
          {secondary}
        </div>
      </div>
    </>
  );
}
