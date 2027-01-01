import { useEffect, useRef, useState, type RefObject } from "react";
import { preciseTime } from "./cueTiming";
import { PreviewTransport } from "./PreviewTransport";
import { DraftDub, fitsDubPreview } from "./DraftDub";
import {
  AudioLines,
  Captions,
  Clock3,
  Film,
  PanelsTopLeft,
} from "lucide-react";
import {
  apiRoot,
  duration,
  fileUrl,
  langs,
  type Cue,
  type Episode,
  type Master,
  type Take,
} from "./api";

export function StudioPreview({
  ep,
  previewId,
  canSync,
  locale,
  masters,
  revisionId,
  editing,
  cues,
  takes,
  active,
  pick,
  video,
  position,
  seek,
  follow,
}: {
  ep: Episode;
  previewId?: string;
  canSync?: boolean;
  locale: string;
  masters: Master[];
  revisionId?: string;
  editing: boolean;
  cues: Cue[];
  takes: Take[];
  active: number;
  pick: (index: number) => void;
  video: RefObject<HTMLVideoElement | null>;
  position: number;
  seek: (ms: number) => void;
  follow: (ms: number, select: boolean) => void;
}) {
  const [mode, setMode] = useState<"original" | "localized" | "compare">(
    masters.some((m) => m.revision === revisionId) ? "localized" : "original",
  );
  const [asset, setAsset] = useState(
    masters.find((m) => m.revision === revisionId)?.asset || "",
  );
  const player = useRef<HTMLDivElement>(null);
  const [loop, setLoop] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);
  const [mediaError, setMediaError] = useState("");
  const [auditionId, setAuditionId] = useState("");
  const draftAllowed = previewId && fitsDubPreview(cues);
  const audioPlayer = useRef<HTMLAudioElement>(null);
  const partner = useRef<HTMLVideoElement>(null);
  const restore = useRef<number | null>(null);
  const firstLoad = useRef(true);
  const choices = masters.map((m) => ({
    id: m.asset,
    url: fileUrl(m.asset),
    label: "成片 V" + m.number + " · 字幕 V" + m.manifest.subtitle_version,
  }));
  // Legacy sample timelines have different cuts and keep their own masters.
  if (ep.sample && ep.filename === `motion-ep${ep.number}.mp4`)
    choices.push({
      id: "example",
      url: apiRoot + "/examples/" + ep.number + "/" + locale,
      label: langs[locale] + "预制样片（独立于当前编辑稿）",
    });
  const selected = choices.find((c) => c.id === asset) ?? choices[0];
  const paired = mode === "compare" && !!selected;
  const localized = mode === "localized" && !!selected;
  const source = localized ? selected.url : fileUrl(ep.original);
  const total = ep.meta.duration || 0;
  // The transport remains a full-film scrubber. The lower timeline zooms
  // around the playhead and follows it only when it leaves the current span.
  const [zoom, setZoom] = useState(0);
  const [anchor, setAnchor] = useState(0);
  const span = zoom ? Math.min(zoom, total) : total;
  const centered = Math.max(
    0,
    Math.min(total - span, position - Math.floor(span / 2)),
  );
  const from = !zoom
    ? 0
    : position < anchor || position > anchor + span
      ? centered
      : Math.min(anchor, total - span);
  const until = from + span;
  useEffect(() => {
    if (anchor !== from) setAnchor(from);
  }, [anchor, from]);
  const spoken = cues.find((c) => c.start <= position && position < c.end);
  const audition = takes.find(
    (t) => t.id === auditionId && t.cue === cues[active]?.key,
  );
  useEffect(() => {
    if (auditionId && !audition) setAuditionId("");
  }, [auditionId, audition]);
  const recorded = new Map<string, number>();
  for (const take of takes)
    recorded.set(take.cue, (recorded.get(take.cue) ?? 0) + 1);
  function togglePlayback() {
    const media = video.current;
    if (!media) return;
    if (!media.paused) {
      media.pause();
      return;
    }
    setMediaError("");
    void media.play().catch((error) => {
      if (error?.name !== "AbortError")
        setMediaError("无法播放当前视频，请确认素材可用后重试。");
    });
  }
  function prepareSwitch(nextSource: string) {
    video.current?.pause();
    if (video.current && nextSource !== source)
      restore.current = video.current.currentTime;
    setMediaError("");
  }
  function syncPartner(force = false) {
    const a = video.current,
      b = partner.current;
    if (!a || !b || !b.readyState) return;
    if (force || Math.abs(a.currentTime - b.currentTime) > 0.2)
      b.currentTime = Math.min(a.currentTime, b.duration || a.currentTime);
    b.playbackRate = a.playbackRate;
    if (a.paused) b.pause();
    else if (b.paused) void b.play().catch(() => {});
  }
  function changeMode(next: typeof mode) {
    prepareSwitch(
      next === "localized" && selected ? selected.url : fileUrl(ep.original),
    );
    setMode(next);
  }
  // Burned-in subtitles cannot reflect a draft. Switch once on first edit,
  // leaving the comparison buttons available if the editor wants to look back.
  const wasEditing = useRef(false);
  useEffect(() => {
    if (editing && !wasEditing.current && localized) {
      changeMode("original");
      setShowCaptions(true);
    }
    wasEditing.current = editing;
  }, [editing, localized]);

  function track(audio: boolean) {
    return (
      <div className="rb-track">
        <span>
          {audio ? <AudioLines size={13} /> : <Captions size={13} />}{" "}
          {audio ? "配音" : "字幕"}
        </span>
        <div className="rb-track-lane">
          {cues.map((cue, i) => {
            const count = recorded.get(cue.key) ?? 0;
            if (audio && !count) return null;
            const start = Math.max(from, cue.start);
            const width = Math.max(0, Math.min(until, cue.end) - start);
            if (!span || !width) return null;
            return (
              <button
                key={cue.key}
                type="button"
                aria-label={
                  audio
                    ? "试听第 " + (i + 1) + " 段配音"
                    : "定位第 " + (i + 1) + " 段"
                }
                title={
                  (cue.speaker || "对白") +
                  " · " +
                  duration(cue.start) +
                  (audio ? " · " + count + " 条录音" : "")
                }
                aria-pressed={i === active}
                className={audio ? "rb-audio-block" : "rb-sub-block"}
                style={{
                  left: ((start - from) / span) * 100 + "%",
                  width: (width / span) * 100 + "%",
                }}
                onClick={() => {
                  video.current?.pause();
                  setLoop(false);
                  pick(i);
                  if (!audio) return;
                  const take =
                    takes.find((t) => t.cue === cue.key && t.approved) ??
                    takes.find((t) => t.cue === cue.key);
                  if (take?.id === auditionId && audioPlayer.current) {
                    audioPlayer.current.currentTime = 0;
                    void audioPlayer.current.play().catch(() => {});
                  } else if (take) setAuditionId(take.id);
                }}
              />
            );
          })}
          {audio && recorded.size === 0 && <small>暂无录音</small>}
          {total > 0 && (
            <i
              aria-hidden="true"
              className="rb-playhead"
              style={{
                left:
                  "min(calc(100% - 2px)," +
                  Math.max(0, ((position - from) / span) * 100) +
                  "%)",
              }}
            />
          )}
        </div>
      </div>
    );
  }
  return (
    <>
      <section className="preview-panel rb-monitor">
        <div className="panel-title">
          <h2>
            <Film size={16} />
            片段预览
          </h2>
          {draftAllowed && previewId ? (
            <DraftDub
              key={previewId}
              episode={ep}
              lid={previewId}
              locale={locale}
              cues={cues}
              canSync={canSync}
            />
          ) : (
            <small>
              {ep.meta.width && ep.meta.height
                ? ep.meta.width + " × " + ep.meta.height
                : "尺寸待检测"}
            </small>
          )}
        </div>
        <div className="rb-sourcebar">
          <div className="rb-segments" aria-label="视频预览方式">
            <button
              aria-label="原片"
              aria-pressed={mode === "original"}
              onClick={() => changeMode("original")}
            >
              {langs[ep.source] || "原片"}原声
            </button>
            <button
              aria-label="本地化成片"
              aria-pressed={localized}
              disabled={!selected}
              onClick={() => changeMode("localized")}
            >
              {langs[locale]}
              {!selected
                ? "待合成"
                : selected.id === "example"
                  ? "样片"
                  : "成片"}
            </button>
            <button
              aria-pressed={paired}
              disabled={!selected}
              onClick={() => changeMode("compare")}
            >
              <PanelsTopLeft size={13} />
              对照
            </button>
          </div>
          {mode !== "original" && selected && (
            <select
              aria-label="对照成片版本"
              value={selected.id}
              onChange={(e) => {
                const next = choices.find((c) => c.id === e.target.value);
                if (next) {
                  prepareSwitch(localized ? next.url : source);
                  setAsset(next.id);
                }
              }}
            >
              {choices.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="rb-player" ref={player}>
          <div className={"rb-screens" + (paired ? " rb-two" : "")}>
            <div className="video-well">
              <video
                ref={video}
                onClick={togglePlayback}
                playsInline
                preload="metadata"
                src={source}
                poster={
                  !localized && ep.poster ? fileUrl(ep.poster) : undefined
                }
                aria-label={localized ? "本地化成片预览" : "原片视频预览"}
                onError={() =>
                  setMediaError("视频读取失败，请检查素材或切换版本。")
                }
                onLoadedMetadata={(e) => {
                  const a = e.currentTarget;
                  if (firstLoad.current && restore.current === null)
                    restore.current = (cues[active]?.start ?? 0) / 1000;
                  firstLoad.current = false;
                  if (restore.current !== null) {
                    a.currentTime = Math.min(
                      restore.current,
                      a.duration || restore.current,
                    );
                    restore.current = null;
                  }
                  follow(Math.round(a.currentTime * 1000), false);
                  syncPartner(true);
                }}
                onPlay={() => {
                  audioPlayer.current?.pause();
                  syncPartner(true);
                }}
                onPause={() => syncPartner(true)}
                onSeeked={() => syncPartner(true)}
                onRateChange={() => syncPartner(true)}
                onTimeUpdate={(e) => {
                  if (restore.current !== null) return;
                  follow(
                    Math.round(e.currentTarget.currentTime * 1000),
                    !e.currentTarget.paused && !loop,
                  );
                  syncPartner();
                }}
              />
              {showCaptions && !localized && spoken && (
                <div className="overlay-caption">
                  {spoken.target || "原文 · " + spoken.source}
                </div>
              )}
              {paired && <span className="rb-screen-label">原片 · 主声轨</span>}
            </div>
            {paired && (
              <div className="video-well">
                <video
                  ref={partner}
                  aria-label="同步成片画面"
                  muted
                  playsInline
                  preload="auto"
                  src={selected.url}
                  onLoadedData={() => syncPartner(true)}
                  onError={() =>
                    setMediaError("对照成片读取失败，请切换版本。")
                  }
                />
                <span className="rb-screen-label">{selected.label} · 静音</span>
              </div>
            )}
          </div>
          <PreviewTransport
            video={video}
            player={player}
            cue={cues[active]}
            position={position}
            total={total}
            loop={loop}
            changeLoop={setLoop}
            seek={seek}
            toggle={togglePlayback}
            onError={setMediaError}
          />
        </div>
        <div data-notice-slot />
        <div className="rb-monitor-meta">
          <span>
            {localized
              ? langs[locale] + "配音 · " + selected.label
              : (langs[ep.source] || ep.source || "原片") +
                "原声 · " +
                (showCaptions
                  ? spoken?.target
                    ? langs[locale] + "字幕"
                    : spoken
                      ? "原文字幕"
                      : "字幕已开启"
                  : "字幕已关闭")}
          </span>
          {!localized && (
            <button
              aria-pressed={showCaptions}
              onClick={() => setShowCaptions((v) => !v)}
            >
              <Captions size={14} />
              字幕预览
            </button>
          )}
        </div>
        {localized && selected && (
          <p className="rb-audio-hint">
            {selected.id === "example"
              ? "正在播放预制样片，不会随编辑更新。"
              : masters.find((m) => m.asset === selected.id)?.revision !==
                  revisionId
                ? "播放的是已合成版本，当前编辑未包含在内。"
                : "音轨和画面来自当前字幕版本的成片。"}
          </p>
        )}
        {!localized && ep.source.split("-")[0] !== locale.split("-")[0] && (
          <p className="rb-audio-hint">
            {paired
              ? "左侧播放原声，右侧成片静音。"
              : draftAllowed
                ? "原片保留原声。点击「试听整集" +
                  langs[locale] +
                  "」听当前译稿。"
                : previewId
                  ? "整集试配上限为 120 段、5,000 字。长稿可逐句试听，审核后再合成。"
                  : selected
                    ? selected.id === "example"
                      ? "样片使用预制配音。编辑后需重新配音并合成。"
                      : "切换到「" + langs[locale] + "成片」可听已合成的配音。"
                    : "当前仅预览字幕。审核译文后，前往「片段配音」生成" +
                      langs[locale] +
                      "音轨。"}
          </p>
        )}
        <button
          className="rb-phone-jump text-button"
          onClick={() =>
            document
              .querySelector(".edit-panel")
              ?.scrollIntoView({ block: "start" })
          }
        >
          回到当前对白
        </button>
        {mediaError && (
          <p role="alert" className="rb-inline-error">
            {mediaError}
          </p>
        )}
      </section>
      <section className="rb-timeboard" aria-label="字幕时间轴">
        <header>
          <h3>
            <Clock3 size={14} />
            剪辑时间线
          </h3>
          <output>
            {preciseTime(position)} <span>/ {duration(total)}</span>
          </output>
          {total > 5000 && (
            <label className="mq-track-scale">
              范围
              <select
                aria-label="时间轴显示范围"
                value={zoom}
                onChange={(e) => {
                  const value = Number(e.target.value);
                  setZoom(value);
                  setAnchor(
                    value
                      ? Math.max(
                          0,
                          Math.min(total - value, position - value / 2),
                        )
                      : 0,
                  );
                }}
              >
                <option value="0">全片</option>
                {[30000, 10000, 5000]
                  .filter((ms) => ms < total)
                  .map((ms) => (
                    <option key={ms} value={ms}>
                      {ms / 1000} 秒
                    </option>
                  ))}
              </select>
            </label>
          )}
        </header>
        <input
          aria-label="预览播放位置（秒）"
          type="range"
          min={from / 1000}
          max={until / 1000}
          step={zoom ? ".001" : ".01"}
          value={Math.min(position, total) / 1000}
          aria-valuetext={preciseTime(position)}
          disabled={!total}
          onChange={(e) => {
            setLoop(false);
            video.current?.pause();
            seek(Math.round(Number(e.target.value) * 1000));
          }}
        />
        <div className="rb-ruler" aria-hidden="true">
          {[0, 0.25, 0.5, 0.75, 1].map((n) => (
            <span key={n}>
              {zoom
                ? preciseTime(Math.round(from + span * n))
                : duration(total * n)}
            </span>
          ))}
        </div>
        {track(false)}
        {track(true)}
        {audition && (
          <div className="rb-track-audition">
            <small>
              {audition.voice} ·{" "}
              {audition.approved
                ? "已通过"
                : audition.return_reason
                  ? "要求修改"
                  : "待审核"}
            </small>
            <audio
              key={audition.id}
              ref={audioPlayer}
              controls
              autoPlay
              src={fileUrl(audition.asset)}
              aria-label="当前片段配音轨试听"
              onPlay={() => video.current?.pause()}
            />
          </div>
        )}
      </section>
    </>
  );
}
