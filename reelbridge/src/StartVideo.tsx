import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  AudioLines,
  Check,
  FileVideo,
  Film,
  Subtitles,
  UploadCloud,
  X,
} from "lucide-react";
import { FlowSteps } from "./FlowSteps";
import { useSubtitleReader } from "./SubtitleReader";
import { blank, restoreSheet, sheetKey, type Sheet } from "./subtitleFiles";
import {
  PairedSubtitles,
  attachment,
  splitSelection,
  isSub,
} from "./PairedSubtitles";
import { detail, langs, upload, type Workspace } from "./api";
import { Field, Problem, Title, type Navigate, type Notify } from "./ui";
export const videoTypes = ".mp4,.mov,.mkv,.webm";
export { isSub };
function validate(file: File) {
  if (!/\.(mp4|mov|mkv|webm)$/i.test(file.name))
    return "请选择 MP4、MOV、MKV 或 WebM 视频。";
  if (!file.size) return "视频是空文件，请换一个文件。";
  if (file.size > 250 * 1024 * 1024)
    return "文件超过 250 MiB，请先压缩或拆分视频。";
  return "";
}
type ImportResult = {
  loc: string;
  project: string;
  episode: string;
  job: string;
};
type Props = {
  w: Workspace;
  go: Navigate;
  choose: (id: string) => void;
  notify: Notify;
  refresh: () => Promise<void>;
  incoming?: File;
  incomingSubtitle?: File;
  translated?: boolean;
  consume: () => void;
  onDirty: (v: boolean) => void;
  onFile: (f: File) => void;
};
export function StartVideo({
  w,
  go,
  choose,
  notify,
  refresh,
  incoming,
  incomingSubtitle,
  translated,
  consume,
  onDirty,
  onFile,
}: Props) {
  const reader = useSubtitleReader();
  const [linked] = useState(() => {
    if (!translated) return null;
    const saved = restoreSheet(sheetKey(w.user.id), Object.keys(w.markets));
    return saved?.drafts[saved.source + "/" + saved.target] ? saved : null;
  });
  const [file, setFile] = useState<File>(),
    [name, setName] = useState(""),
    [target, setTarget] = useState(linked?.target ?? "ja-JP");
  const [url, setUrl] = useState(""),
    [duration, setDuration] = useState(0),
    [rights, setRights] = useState(false),
    [transcribe, setTranscribe] = useState(!linked);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [progress, setProgress] = useState(0),
    [over, setOver] = useState(false);
  const [subtitle, setSubtitle] = useState<Sheet>();
  const [original, setOriginal] = useState("");
  const [reading, setReading] = useState(false);
  const readTurn = useRef(0);
  const [created, setCreated] = useState<ImportResult>();
  const input = useRef<HTMLInputElement>(null);
  const request = useRef(""),
    saving = useRef(false);
  const canEdit = ["Editor", "Owner"].includes(w.user.role);
  async function attach(chosen?: File) {
    if (!canEdit || busy || created || linked) return;
    const turn = ++readTurn.current;
    setError("");
    setTranscribe(false);
    if (!chosen) {
      setSubtitle(undefined);
      setOriginal("");
      setRights(false);
      setReading(false);
      return;
    }
    setReading(true);
    try {
      const attached = await reader.load(chosen, {
        prior: { ...blank(), source: "" },
        paired: true,
      });
      if (readTurn.current === turn && attached) {
        setOriginal("");
        setRights(false);
        setSubtitle(attached);
      }
    } catch (e) {
      if (readTurn.current === turn) setError(detail(e));
    } finally {
      if (readTurn.current === turn) setReading(false);
    }
  }
  function select(chosen: File, sub?: File) {
    if (!canEdit || busy || created) return;
    if (isSub(chosen)) {
      if (linked) setError("当前已经关联译稿，请选择匹配的视频。");
      else if (file) void attach(chosen);
      else onFile(chosen);
      return;
    }
    if (linked && sub) {
      setError("已关联快译译稿，只需选择视频。");
      return;
    }
    const warning = validate(chosen);
    if (warning) {
      setError(warning);
      return;
    }
    setError("");
    setFile(chosen);
    setRights(false);
    setOriginal("");
    setDuration(0);
    setName(chosen.name.replace(/\.[^.]+$/, "").slice(0, 140));
    if (sub) void attach(sub);
  }
  function dropSubtitle(files: FileList) {
    if (files.length !== 1 || !isSub(files[0])) {
      setError("请拖入一份 SRT 或 VTT 字幕文件。");
      return;
    }
    void attach(files[0]);
  }
  function pick(files: FileList | null) {
    if (!files?.length) return;
    try {
      const { video, subtitle } = splitSelection(files);
      if (video) select(video, subtitle);
      else if (subtitle) select(subtitle);
    } catch (e) {
      setError(detail(e));
    }
  }
  useEffect(() => {
    if (incoming) {
      select(incoming, incomingSubtitle);
      consume();
    }
  }, [incoming, incomingSubtitle]);
  const paired = linked || (!transcribe ? subtitle : undefined);
  const direct = !!(paired && original && paired.source);
  const same = paired?.source === target.split("-")[0];
  const missingLang = !!paired && !linked && (!original || !paired.source);
  useEffect(() => {
    request.current = crypto.randomUUID();
  }, [file, name, target, transcribe, paired, original]);
  useEffect(() => {
    if (!file) {
      setUrl("");
      return;
    }
    const src = URL.createObjectURL(file);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [file]);
  useEffect(() => {
    onDirty(busy || (!created && !!(file || subtitle)));
    return () => onDirty(false);
  }, [busy, file, subtitle, created, onDirty]);
  const disabled = busy || !!created || !canEdit;
  const tooShort =
    !!paired &&
    duration > 0 &&
    paired.lines.some((c) => c.end > Math.round(duration * 1000) + 150);
  const problem = !canEdit
    ? "只有项目所有者和编辑可以导入视频。"
    : translated && !linked
      ? "暂存的译稿已失效。请返回字幕快译，或直接导入视频。"
      : tooShort
        ? "这份字幕的结束时间超过视频时长，请检查是否选择了同一集。"
        : duration > 300
          ? "视频时长超过 5 分钟，请先分集。"
          : error;
  async function submit() {
    if (
      saving.current ||
      reading ||
      missingLang ||
      !file ||
      !name.trim() ||
      !rights ||
      duration > 300 ||
      tooShort ||
      !canEdit
    )
      return;
    setBusy(true);
    saving.current = true;
    setError("");
    setProgress(0);
    let result = created;
    try {
      if (!result) {
        const form = new FormData();
        form.set("file", file);
        form.set("rights", String(rights));
        form.set("name", name.trim());
        form.set("target", target);
        form.set("transcribe", String(transcribe));
        form.set("key", request.current);
        if (paired && direct)
          form.set(
            "subtitles",
            JSON.stringify(attachment(paired, original, target, !!linked)),
          );
        result = await upload<ImportResult>("/start", form, setProgress);
        setCreated(result);
      }
      await refresh();
      choose(result.project);
      onDirty(false);
      if (linked && !direct) {
        go("convert/attach/" + result.episode);
        notify("视频已导入。检测后请确认原声语言，保存本集译稿。");
        return;
      }
      go("produce/" + result.loc);
    } catch (e) {
      setError(
        result
          ? "已收到视频，暂时无法打开项目。请重试打开，无需重新上传。"
          : detail(e),
      );
    } finally {
      setBusy(false);
      saving.current = false;
    }
  }
  return (
    <div className={"qs-page" + (file ? " ready" : " awaiting")}>
      <FlowSteps stage={0} />
      {reader.dialog}
      <Title
        title="从视频开始"
        sub={
          linked ? (
            file ? (
              "确认视频原声语言，即可保存现有译稿。"
            ) : (
              <span className="qs-pair-ready">
                已带入「{linked.file}」的{langs[linked.target]}
                译稿，请选择对应的视频。
              </span>
            )
          ) : file ? (
            "选择成片语言，确认后开始处理。"
          ) : (
            "选择一集短剧，有字幕可和视频一起导入。"
          )
        }
      >
        <button disabled={busy} onClick={() => go("convert")}>
          <Subtitles size={16} />
          {linked ? "返回字幕快译" : "只翻译字幕文件"}
        </button>
      </Title>
      {!file && <Problem text={problem} />}
      <div className="qs-layout">
        <div
          className="qs-preview"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (file && !disabled && !linked && !reading)
              dropSubtitle(e.dataTransfer.files);
          }}
        >
          <input
            ref={input}
            className="sr-only"
            type="file"
            accept={videoTypes + (linked ? "" : ",.srt,.vtt")}
            multiple={!linked}
            aria-label="选择原片"
            disabled={disabled}
            onChange={(e) => {
              pick(e.target.files);
              e.target.value = "";
            }}
          />
          {!file ? (
            <button
              disabled={disabled}
              className={"qs-drop" + (over ? " is-over" : "")}
              onClick={() => input.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(true);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node))
                  setOver(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setOver(false);
                pick(e.dataTransfer.files);
              }}
            >
              <UploadCloud size={32} />
              <strong>选择或拖入一集视频</strong>
              <b>选择视频</b>
              <span>MP4 · MOV · MKV · WebM</span>
              <span>最长 5 分钟，最大 250 MiB</span>
              {!linked && <span>可同时选择一份 SRT 或 VTT 字幕</span>}
            </button>
          ) : (
            <>
              {url && (
                <video
                  key={url}
                  src={url}
                  controls
                  playsInline
                  preload="metadata"
                  aria-label="所选视频预览"
                  onLoadedMetadata={(e) =>
                    setDuration(e.currentTarget.duration)
                  }
                />
              )}
              <div className="qs-file">
                <FileVideo size={20} />
                <span>
                  <strong>{file.name}</strong>
                  <small>
                    {(file.size / 1048576).toFixed(1)} MiB
                    {Number.isFinite(duration) && duration > 0
                      ? " · " + Math.ceil(duration) + " 秒"
                      : " · 以本机检测为准"}
                  </small>
                </span>
                <button
                  disabled={disabled}
                  className="icon"
                  aria-label="移除所选视频"
                  onClick={() => {
                    setFile(undefined);
                    setName("");
                    setDuration(0);
                    setOriginal("");
                    setError("");
                    setRights(false);
                  }}
                >
                  <X size={18} />
                </button>
              </div>
            </>
          )}
          <div className="qs-help">
            <span>已有项目或多集素材？</span>
            <button
              className="text-button"
              disabled={busy}
              onClick={() => go("projects")}
            >
              打开项目工作台 <ArrowRight size={14} />
            </button>
          </div>
        </div>
        {file && (
          <form
            className="qs-options form"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <Field label="项目名称">
              <input
                placeholder="选片后自动填写，可修改"
                value={name}
                disabled={disabled}
                maxLength={140}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <Field label="目标语言">
              <select
                aria-label="目标语言"
                value={target}
                disabled={disabled || !!linked}
                onChange={(e) => setTarget(e.target.value)}
              >
                {Object.entries(w.markets).map(([tag, region]) => (
                  <option key={tag} value={tag}>
                    {langs[tag]} · {region}
                  </option>
                ))}
              </select>
            </Field>
            {linked ? (
              <div className="qs-linked">
                <strong>
                  <Subtitles size={17} /> 使用已有译稿
                </strong>
                <p>
                  {linked.file} · {linked.lines.length} 段 ·{" "}
                  {langs[linked.source]} → {langs[linked.target]}
                </p>
                <small>将使用现有译稿，保留原时间码。</small>
              </div>
            ) : (
              !paired && (
                <fieldset className="qs-route" disabled={disabled}>
                  <legend>字幕来源</legend>
                  {[true, false].map((auto) => (
                    <label key={String(auto)}>
                      <input
                        type="radio"
                        name="transcribe"
                        checked={transcribe === auto}
                        onChange={() => {
                          setError("");
                          setTranscribe(auto);
                          setRights(false);
                        }}
                      />
                      {auto ? <AudioLines size={18} /> : <Film size={18} />}
                      <span>{auto ? "自动识别对白" : "我有字幕文件"}</span>
                      {transcribe === auto && <Check size={17} />}
                    </label>
                  ))}
                </fieldset>
              )
            )}
            {!transcribe && (
              <PairedSubtitles
                sheet={paired}
                linked={!!linked}
                attach={attach}
                reading={reading}
                drop={dropSubtitle}
                disabled={disabled}
                original={original}
                setOriginal={setOriginal}
                changeSource={(source) =>
                  setSubtitle((s) => s && { ...s, source })
                }
              />
            )}
            <label className="check">
              <input
                type="checkbox"
                disabled={disabled}
                checked={rights}
                onChange={(e) => setRights(e.target.checked)}
              />
              我有权处理、翻译并为该视频配音。
            </label>
            <Problem text={problem} />
            {busy && (
              <div role="status">
                {created
                  ? "正在打开项目…"
                  : progress === 100
                    ? "正在检查素材…"
                    : "已上传 " + progress + "%"}
                <progress value={progress} max={100} />
              </div>
            )}
            <button
              className="primary"
              disabled={
                busy ||
                reading ||
                missingLang ||
                !file ||
                !name.trim() ||
                !rights ||
                duration > 300 ||
                tooShort ||
                !canEdit
              }
            >
              {created
                ? "打开已创建的项目"
                : busy
                  ? "正在导入…"
                  : direct || (paired && !linked)
                    ? linked || same
                      ? "导入并保存字幕"
                      : "导入并翻译为" + langs[target]
                    : transcribe
                      ? "导入并识别对白"
                      : linked
                        ? "导入并关联译稿"
                        : "导入并打开编辑器"}
              <ArrowRight size={16} />
            </button>
            {!busy && file && (!name.trim() || missingLang || !rights) && (
              <small>
                {!name.trim()
                  ? "请填写项目名称。"
                  : missingLang
                    ? "请确认字幕原文和视频原声语言。"
                    : "请先勾选素材授权。"}
              </small>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
