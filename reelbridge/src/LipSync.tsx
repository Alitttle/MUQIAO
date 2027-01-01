import { useEffect, useRef, useState, type RefObject } from "react";
import {
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  LoaderCircle,
  Pause,
  Play,
  ScanFace,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  apiRoot,
  duration,
  fileUrl,
  langs,
  type Cue,
  type LipReport,
  type LipTarget,
  type Master,
  type StudioData,
  type Workspace,
} from "./api";
import { Modal, Problem } from "./ui";
import { stopAudition } from "./Audition";
import { releaseMedia } from "./releaseMedia";
import "./lip-sync.css";

type Preferences = {
  enabled: boolean;
  targets: Record<string, LipTarget>;
  delays: Record<string, number>;
};
const stepMs = 40,
  maxMs = 240;
function validDelay(ms: unknown): ms is number {
  return (
    typeof ms === "number" &&
    Number.isInteger(ms) &&
    Math.abs(ms) <= maxMs &&
    ms % stepMs === 0
  );
}
function delayLabel(ms: number) {
  return ms ? (ms < 0 ? "提前 " : "推迟 ") + Math.abs(ms) + " 毫秒" : "自动";
}
const modes: Record<LipTarget, string> = {
  auto: "自动",
  left: "左侧",
  center: "中间",
  right: "右侧",
  skip: "画外音",
};
const directions = Object.keys(modes) as LipTarget[];

function remembered(key: string): Preferences | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) || "null");
    if (
      typeof value?.enabled === "boolean" &&
      value.targets &&
      Object.values(value.targets).every((side) =>
        directions.includes(side as LipTarget),
      ) &&
      Object.values(value.delays ?? {}).every(validDelay)
    )
      return { ...value, delays: value.delays ?? {} };
  } catch {
    /* Private sessions can disable storage. */
  }
  return null;
}

// Only ids and the per-line selections are shared between guided and advanced views.
export function useLipSync(
  w: Workspace,
  data?: StudioData | null,
  film?: Master,
) {
  const key = ["mq-lips", w.user.id, data?.id, data?.revision?.id].join("/");
  const support = w.lip_sync;
  const [changed, set] = useState<{ key: string; value: Preferences }>();
  const saved = changed?.key === key ? changed.value : remembered(key);
  const value = saved ?? {
    enabled: !film || !!film.manifest.qc.lip_sync,
    targets: film?.manifest.lip_targets ?? {},
    delays: film?.manifest.lip_delays ?? {},
  };
  const enabled = !!support?.available && value.enabled;
  const { targets, delays } = value;
  function update(next: Preferences) {
    set({ key, value: next });
    try {
      sessionStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* In-memory fallback. */
    }
  }
  function direct(id: string, side: LipTarget) {
    const items = { ...targets };
    if (side === "auto") delete items[id];
    else items[id] = side;
    const next = { ...delays };
    if (side === "skip") delete next[id];
    update({ enabled: true, targets: items, delays: next });
  }
  function retime(id: string, ms: number) {
    if (!validDelay(ms) || targets[id] === "skip") return;
    const next = { ...delays };
    if (ms) next[id] = ms;
    else delete next[id];
    update({ enabled: true, targets, delays: next });
  }
  const modified =
    !!support?.available &&
    !!film &&
    (enabled !== !!film.manifest.qc.lip_sync ||
      (enabled &&
        !!data?.revision?.segments.some(
          ({ key }) =>
            (targets[key] ?? "auto") !==
              (film.manifest.lip_targets?.[key] ?? "auto") ||
            (delays[key] ?? 0) !== (film.manifest.lip_delays?.[key] ?? 0),
        )));
  return {
    enabled,
    targets,
    delays,
    direct,
    retime,
    support,
    modified,
    toggle: () => update({ ...value, enabled: !enabled }),
    payload: enabled
      ? { lip_sync: true, lip_targets: targets, lip_delays: delays }
      : {},
  };
}

type PanelProps = {
  state: ReturnType<typeof useLipSync>;
  data: StudioData;
  takes: Record<string, string | undefined>;
  active?: number;
  disabled?: boolean;
  beforeOpen?: () => void;
};

export function pauseStudioForComparison() {
  window.dispatchEvent(new Event("mq-lip-preview"));
  stopAudition();
  for (const media of document.querySelectorAll<HTMLMediaElement>(
    "audio,video",
  ))
    media.pause();
}

export function LipSync({
  state,
  data,
  takes,
  active,
  disabled,
  beforeOpen,
}: PanelProps) {
  const [opened, show] = useState(false);
  const available = !!state.support?.available;
  const count = new Set([
    ...Object.keys(state.targets),
    ...Object.keys(state.delays),
  ]).size;
  const lines = data.revision?.segments ?? [];
  const hasRecording = lines.some((item) => !!takes[item.key]);
  function open() {
    beforeOpen?.();
    pauseStudioForComparison();
    show(true);
  }
  return (
    <div className="mq-lip-control" data-enabled={state.enabled}>
      <div className="mq-lip-name">
        <ScanFace aria-hidden size={19} />
        <div>
          <strong>
            {available ? (
              <a
                className="mq-lip-help"
                href="/lip-sync.html"
                target="_blank"
                rel="noreferrer"
                aria-label="数字人口型同步使用说明与样片对比"
                title="查看口型对比与使用说明"
              >
                数字人口型同步
              </a>
            ) : (
              "数字人口型同步"
            )}
          </strong>
          <span>
            {!available
              ? state.support?.reason || "本机未启用口型模型。"
              : !state.enabled
                ? "保留原画，只替换声音和字幕"
                : count
                  ? "已单独设置 " + count + " 句"
                  : "合成时跟随" + langs[data.locale] + "配音调整口型"}
          </span>
        </div>
      </div>
      <div className="mq-lip-actions">
        {available && state.enabled && (
          <button
            type="button"
            onClick={open}
            disabled={disabled || !lines.length}
            title="指定每句的说话人，生成口型预览"
          >
            <SlidersHorizontal size={15} aria-hidden />
            {hasRecording ? "试看片段" : "选择人物"}
          </button>
        )}
        {!available && (
          <a href="/lip-sync.html" target="_blank" rel="noreferrer">
            如何启用
          </a>
        )}
        <button
          type="button"
          role="switch"
          className="mq-lip-switch"
          disabled={!available || disabled}
          aria-label="数字人口型同步"
          aria-checked={state.enabled}
          onClick={state.toggle}
        >
          <span />
        </button>
      </div>
      {opened && !!lines.length && data.revision && (
        <LipDialog
          key={data.revision.id}
          data={data}
          active={active}
          takes={takes}
          state={state}
          close={() => show(false)}
        />
      )}
    </div>
  );
}

function LipDialog({
  data,
  takes,
  state,
  active,
  close,
}: PanelProps & { close: () => void }) {
  const lines = data.revision!.segments;
  const [index, select] = useState(() =>
    active !== undefined && lines[active]
      ? active
      : Math.max(
          0,
          lines.findIndex((c) => !!takes[c.key]),
        ),
  );
  const current = lines[index];
  const side = state.targets[current.key] ?? "auto";
  const take = takes[current.key];
  const delay = state.delays[current.key] ?? 0;
  // A preview belongs to one approved line, recording, actor and timing.
  // Closing the dialog releases all the temporary videos, including unselected lines.
  const cache = useRef(new Map<string, Sample>());
  const cacheKey = JSON.stringify([current.key, side, take, delay]);
  useEffect(() => {
    const clips = cache.current;
    return () => {
      clips.forEach((item) => URL.revokeObjectURL(item.src));
      clips.clear();
    };
  }, []);
  function remember(item: Sample) {
    const clips = cache.current;
    if (clips.size >= 6) {
      const first = clips.keys().next().value;
      if (first !== undefined) {
        URL.revokeObjectURL(clips.get(first)!.src);
        clips.delete(first);
      }
    }
    clips.set(cacheKey, item);
  }
  return (
    <Modal title="数字人口型同步" closeLabel="完成设置" onClose={close}>
      <div className="mq-lip-dialog">
        <div className="mq-lip-select">
          <button
            type="button"
            aria-label="上一句"
            disabled={index <= 0}
            onClick={() => select(index - 1)}
          >
            <ChevronLeft size={17} />
          </button>
          <select
            aria-label="选择对白"
            value={index}
            onChange={(e) => select(Number(e.target.value))}
          >
            {lines.map((line, i) => (
              <option value={i} key={line.key}>
                {i + 1} / {lines.length} · {line.speaker || "未标角色"} ·{" "}
                {duration(line.start)}　{line.target.slice(0, 40)}
              </option>
            ))}
          </select>
          <button
            type="button"
            aria-label="下一句"
            disabled={index + 1 >= lines.length}
            onClick={() => select(index + 1)}
          >
            <ChevronRight size={17} />
          </button>
        </div>
        <div className="mq-lip-settings">
          <p className="mq-lip-line" lang={data.locale}>
            {current.target}
          </p>
          <fieldset>
            <legend>这句是谁在说话？</legend>
            <div className="mq-lip-positions">
              {directions.map((item) => (
                <button
                  key={item}
                  type="button"
                  aria-pressed={side === item}
                  onClick={() => state.direct(current.key, item)}
                >
                  {modes[item]}
                </button>
              ))}
            </div>
          </fieldset>
          <p className="mq-lip-note">
            {side === "skip"
              ? "只播放这句配音，保留原画。"
              : side === "auto"
                ? "多人同框时可指定位置。看不清嘴部的画面会保留原样。"
                : "按画面中的位置选人。切换镜头后，请检查人物是否换了位置。"}
          </p>
          {take && side !== "skip" && (
            <details className="mq-lip-timing" key={current.key}>
              <summary>
                <ChevronRight size={15} aria-hidden />
                微调这句口型
                <span role="status" data-adjusted={!!delay}>
                  {delayLabel(delay)}
                </span>
              </summary>
              <div role="group" aria-label="调整口型时间">
                <button
                  type="button"
                  disabled={delay <= -maxMs}
                  onClick={() => state.retime(current.key, delay - stepMs)}
                >
                  提前 {stepMs} 毫秒
                </button>
                <button
                  type="button"
                  disabled={!delay}
                  onClick={() => state.retime(current.key, 0)}
                >
                  重置
                </button>
                <button
                  type="button"
                  disabled={delay >= maxMs}
                  onClick={() => state.retime(current.key, delay + stepMs)}
                >
                  推迟 {stepMs} 毫秒
                </button>
              </div>
              <p>
                先听见声音就提前口型，先看见嘴动就推迟。只调整嘴部动作，配音和字幕不变。
              </p>
            </details>
          )}
        </div>
        <Clip
          key={cacheKey}
          recall={() => cache.current.get(cacheKey)}
          remember={remember}
          data={data}
          take={take}
          cue={current}
          target={side}
          delay={delay}
        />
        <div className="mq-lip-done">
          <span>只在本机处理，请使用已获授权的素材。</span>
        </div>
      </div>
    </Modal>
  );
}

type Crop = [number, number, number, number];
type Sample = { src: string; start: number; frames: number; crop: Crop[] };

function readCrop(value: string | null): Crop[] {
  try {
    const rows = JSON.parse(value || "[]");
    if (
      Array.isArray(rows) &&
      rows.length <= 48 &&
      rows.every(
        (r) =>
          Array.isArray(r) &&
          r.length === 4 &&
          r.every((n) => Number.isFinite(n)) &&
          r[3] > 0,
      )
    )
      return rows;
  } catch {
    // Older servers provide only the full frame.
  }
  return [];
}

// Scale both players identically. Keep the crop still through normal head
// movement, changing it at cuts only. All coordinates are relative to the image.
function closeUp(
  crop: Crop[],
  now: number,
  width: number,
  height: number,
  ratio: number,
) {
  if (!crop.length || !width || !height || !ratio) return undefined;
  let point = crop[0];
  for (const p of crop) if (p[0] <= now * 1000) point = p;
  const [, x, y, face] = point;
  const h = Math.min(height, width / ratio),
    w = h * ratio;
  const scale = Math.min(
    5,
    Math.max(1.5, Math.min(1.25 * height, 1.3 * width) / ((h * face) / 1000)),
  );
  function bound(distance: number, excess: number) {
    const max = Math.max(0, excess / 2);
    return Math.min(max, Math.max(-max, distance));
  }
  const left = bound((0.5 - x / 1000) * w * scale, w * scale - width);
  const top = bound(
    (0.5 - y / 1000) * h * scale + height * 0.12,
    h * scale - height,
  );
  return {
    transform: "translate(" + left + "px," + top + "px) scale(" + scale + ")",
  };
}
function Clip({
  data,
  take,
  cue,
  target,
  delay,
  recall,
  remember,
}: {
  recall: () => Sample | undefined;
  remember: (item: Sample) => void;
  data: StudioData;
  take?: string;
  cue: Cue;
  target: LipTarget;
  delay: number;
}) {
  const job = useRef<AbortController | null>(null);
  const [busy, pending] = useState(false);
  const [error, fail] = useState("");
  const [preview, setPreview] = useState<Sample | undefined>(recall);
  const [after, view] = useState(!!preview);
  const [elapsed, tick] = useState(0);
  useEffect(() => {
    if (!busy) return;
    const start = Date.now();
    const timer = setInterval(
      () => tick(Math.floor((Date.now() - start) / 1000)),
      1000,
    );
    return () => clearInterval(timer);
  }, [busy]);
  useEffect(
    () => () => {
      job.current?.abort();
    },
    [],
  );
  function cancel() {
    job.current?.abort();
    pending(false);
  }

  async function generate() {
    if (busy || !take) return;
    const ctl = new AbortController();
    job.current = ctl;
    pending(true);
    tick(0);
    fail("");
    try {
      const response = await fetch(
        apiRoot + "/localizations/" + data.id + "/lip-preview",
        {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          signal: ctl.signal,
          headers: {
            "X-Reel-Request": "studio",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            base: data.revision!.id,
            take,
            cue: cue.key,
            target,
            delay_ms: delay,
          }),
        },
      );
      if (!response.ok) {
        const why = await response.json().catch(() => null);
        throw new Error(
          typeof why?.detail === "string"
            ? why.detail
            : "口型预览失败，请稍后重试。",
        );
      }
      const frames = Number(response.headers.get("X-Lip-Frames"));
      const start = Number(response.headers.get("X-Clip-Start")) / 1000;
      if (
        response.headers.get("Content-Language") !== data.locale ||
        response.headers.get("Content-Type") !== "video/mp4" ||
        !frames ||
        !Number.isFinite(start)
      )
        throw new Error("预览与当前语言不匹配，请重新生成。");
      const file = await response.blob();
      if (!ctl.signal.aborted) {
        const item = {
          src: URL.createObjectURL(file),
          start,
          frames,
          crop: readCrop(response.headers.get("X-Lip-Crop")),
        };
        remember(item);
        setPreview(item);
        view(true);
      }
    } catch (e) {
      if (!ctl.signal.aborted)
        fail(
          e instanceof Error && e.name === "Error"
            ? e.message
            : "无法连接本机服务。",
        );
    } finally {
      if (!ctl.signal.aborted) pending(false);
    }
  }
  return (
    <div className="mq-lip-sample">
      <Comparison
        preview={preview}
        after={after}
        original={data.episode.original}
        cue={cue}
      />
      {preview ? (
        <div className="mq-lip-compare" role="group" aria-label="对比口型">
          <button
            type="button"
            aria-pressed={!after}
            onClick={() => view(false)}
          >
            原画
          </button>
          <button type="button" aria-pressed={after} onClick={() => view(true)}>
            同步后
          </button>
          <span role="status">已处理 {preview.frames} 帧</span>
        </div>
      ) : (
        target !== "skip" && (
          <>
            <button
              type="button"
              className="primary mq-lip-generate"
              disabled={!take}
              onClick={busy ? cancel : generate}
            >
              {busy ? (
                <LoaderCircle className="qt-spin" size={16} />
              ) : (
                <ScanFace size={16} />
              )}
              {busy ? "停止生成" : "生成这句口型"}
            </button>
            <small role="status">
              {!take
                ? "这句还没有配音，请先生成或选择录音。"
                : busy
                  ? `正在同步口型 · 已用 ${elapsed} 秒`
                  : "使用当前配音试做，最多 6 秒，不影响成片。"}
            </small>
          </>
        )
      )}
      <Problem text={error} />
    </div>
  );
}

export type PlaybackPosition = {
  at: number;
  playing: boolean;
  muted: boolean;
  slow: boolean;
};

export function Comparison({
  original,
  cue,
  preview,
  after,
  full,
}: {
  original: string;
  cue: Pick<Cue, "start" | "end">;
  preview?: Sample;
  after: boolean;
  full?: {
    label: string;
    driver: RefObject<HTMLVideoElement | null>;
    resume: PlaybackPosition;
    ariaLabel?: string;
    onMissingOriginal: () => void;
  };
}) {
  const raw = useRef<HTMLVideoElement>(null);
  const rawFailed = useRef(false);
  function sourceError() {
    if (full) {
      rawFailed.current = true;
      full.onMissingOriginal();
    } else fail("浏览器无法预览原片，请更换兼容格式。");
  }
  const local = useRef<HTMLVideoElement>(null);
  const dub = full?.driver ?? local;
  const [now, update] = useState(full?.resume.at ?? 0);
  const [playing, play] = useState(false);
  const [muted, mute] = useState(full?.resume.muted ?? false);
  const [length, setLength] = useState(0);
  const [error, fail] = useState("");
  const frame = useRef<HTMLDivElement>(null);
  const [zoom, enlarge] = useState(true);
  const [slow, setSlow] = useState(full?.resume.slow ?? false);
  const [ratio, setRatio] = useState(0);
  const [[width, height], size] = useState([0, 0]);
  const lens =
    zoom && preview
      ? closeUp(preview.crop, now, width, height, ratio)
      : undefined;
  useEffect(() => {
    if (!frame.current) return;
    const observer = new ResizeObserver(([rect]) =>
      size([rect.contentRect.width, rect.contentRect.height]),
    );
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    for (const player of [raw.current, dub.current]) {
      if (player) player.playbackRate = slow ? 0.5 : 1;
    }
  }, [slow, preview?.src]);
  const from = preview?.start ?? cue.start / 1000;
  const span =
    length ||
    (full ? cue.end / 1000 : Math.min(6, (cue.end - cue.start) / 1000));
  function move(t: number) {
    if (raw.current && !rawFailed.current) raw.current.currentTime = from + t;
    if (dub.current) dub.current.currentTime = t;
    update(t);
  }
  function pause() {
    const driver = dub.current;
    raw.current?.pause();
    driver?.pause();
    if (driver && !driver.ended) move(driver.currentTime);
    play(false);
  }
  useEffect(() => {
    if (!preview || full) return;
    raw.current?.pause();
    play(false);
    update(0);
    if (raw.current) raw.current.currentTime = from;
  }, [from, preview?.src]);
  useEffect(() => {
    const source = raw.current,
      track = dub.current;
    return () => {
      releaseMedia(source);
      releaseMedia(track);
    };
  }, [preview?.src]);
  useEffect(() => {
    if (!playing) return;
    let id = 0;
    function sync() {
      const source = raw.current;
      const driver = dub.current;
      if (!source) return;
      const point =
        driver?.currentTime ?? Math.max(0, source.currentTime - from);
      if (point >= span || driver?.ended || (!driver && source.ended)) {
        pause();
        update(span);
        return;
      }
      update(point);
      if (
        driver &&
        !rawFailed.current &&
        !source.seeking &&
        Math.abs(source.currentTime - from - point) > 0.044
      )
        source.currentTime = from + point;
      id = requestAnimationFrame(sync);
    }
    id = requestAnimationFrame(sync);
    return () => cancelAnimationFrame(id);
  }, [playing, from, span]);
  function toggle() {
    if (playing) return pause();
    begin(now >= span - 0.04 ? 0 : now);
  }
  function begin(at: number) {
    move(at);
    fail("");
    play(true);
    // An imported video can be decodable by FFmpeg but not by this browser.
    // In that case keep the new MP4 playable on its own.
    const startSource = rawFailed.current ? undefined : raw.current?.play();
    const source = full
      ? startSource?.catch((err) => {
          if (err?.name !== "AbortError") sourceError();
        })
      : startSource;
    void Promise.all([source, dub.current?.play()]).catch((err) => {
      if (err?.name !== "AbortError") {
        pause();
        fail("浏览器无法播放这个片段。");
      }
    });
  }
  return (
    <>
      <div className="mq-lip-frame" ref={frame}>
        <video
          style={lens}
          ref={raw}
          aria-label="口型原画"
          aria-hidden={after}
          playsInline
          muted
          preload="auto"
          src={fileUrl(original)}
          onLoadedMetadata={(e) => {
            e.currentTarget.currentTime =
              from + (dub.current?.currentTime || full?.resume.at || 0);
            setRatio(e.currentTarget.videoWidth / e.currentTarget.videoHeight);
          }}
          onError={sourceError}
        />
        {preview && (
          <video
            style={lens}
            ref={dub}
            aria-label={
              full ? (full.ariaLabel ?? "对比版本视频") : "同步口型预览"
            }
            playsInline
            src={preview.src}
            preload="auto"
            muted={muted}
            data-visible={after}
            onLoadedMetadata={(e) => {
              const total = e.currentTarget.duration;
              setLength(total);
              if (full) {
                const start =
                  full.resume.at < total - 0.04 ? full.resume.at : 0;
                if (full.resume.playing) begin(start);
                else move(start);
              }
            }}
            onError={() => {
              pause();
              fail(
                full
                  ? "无法读取当前版本，请切换语言或重新打开。"
                  : "无法读取口型预览，请重新生成。",
              );
            }}
          />
        )}
        <span>
          {after
            ? (full?.label ?? "同步后")
            : preview
              ? "原画 · 同一配音"
              : "原画 · 静音"}
        </span>
        {!!preview?.crop.length && (
          <button
            type="button"
            className="mq-lip-zoom"
            onClick={() => enlarge(!zoom)}
          >
            {zoom ? (
              <ZoomOut aria-hidden size={15} />
            ) : (
              <ZoomIn aria-hidden size={15} />
            )}
            {zoom ? "看全景" : "放大口型"}
          </button>
        )}
      </div>
      <div className="mq-lip-player">
        <button
          type="button"
          aria-label={playing ? "暂停片段" : "播放片段"}
          onClick={toggle}
        >
          {playing ? <Pause size={16} /> : <Play size={16} />}
        </button>
        <input
          aria-label="片段进度"
          type="range"
          value={now}
          min="0"
          max={span}
          step=".01"
          onChange={(e) => move(Number(e.target.value))}
        />
        <span>
          {full
            ? duration(now * 1000) + " / " + duration(span * 1000)
            : now.toFixed(1) + " / " + span.toFixed(1) + "s"}
        </span>
        {preview && (
          <button
            type="button"
            className="mq-lip-rate"
            aria-pressed={slow}
            aria-label={slow ? "恢复原速" : "半速回看"}
            title={slow ? "恢复原速" : "半速回看"}
            onClick={() => setSlow(!slow)}
          >
            {slow ? "0.5×" : "1×"}
          </button>
        )}
        {preview && (
          <button
            type="button"
            onClick={() => mute(!muted)}
            aria-label={muted ? "打开配音" : "静音"}
          >
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
        )}
      </div>
      <Problem text={error} />
    </>
  );
}

export function LipResult({
  report,
  lines,
  player,
  select,
}: {
  report?: LipReport;
  lines: Cue[];
  player: RefObject<HTMLVideoElement | null>;
  select?: (index: number) => void;
}) {
  if (!report) return null;
  const reviewCount =
    Object.keys(report.partial ?? {}).length +
    Object.values(report.skipped).filter((reason) => reason !== "skip").length;
  const reasons: Record<string, string> = {
    multiple: "多人同框，未确定说话人",
    uncertain: "未检测到清晰的说话动作",
    skip: "已设为画外音",
    no_face: "未检测到清晰正脸",
  };
  return (
    <details className="mq-lip-result">
      <summary>
        {report.frames && !reviewCount ? (
          <CircleCheck size={16} />
        ) : (
          <ScanFace size={16} />
        )}
        {report.frames
          ? "口型已处理 " +
            report.segments +
            " / " +
            report.total +
            " 句" +
            (reviewCount ? " · 建议复查 " + reviewCount + " 句" : "")
          : "本次未改口型，已保留原画"}
      </summary>
      <p>
        {report.engine} · 重绘 {report.frames}{" "}
        帧。点击下方对白，可在成片中复查。部分保留的对白会跳到第一处未改动画面。
      </p>
      <div className="mq-lip-reviews">
        {lines.map((line, i) => {
          const why = report.skipped[line.key];
          const adjusted = report.delay_ms?.[line.key];
          const keep = report.partial?.[line.key];
          const point = keep
            ? Math.round((keep.first * 1000) / report.fps)
            : line.start;
          return (
            <button
              type="button"
              key={line.key}
              aria-label={
                "复查第 " +
                (i + 1) +
                " 句，" +
                duration(point) +
                "，" +
                (why
                  ? (reasons[why] ?? "保留原画")
                  : keep
                    ? "有画面保留原样"
                    : "已同步") +
                (adjusted ? "，口型" + delayLabel(adjusted) : "")
              }
              onClick={() => {
                const video = player.current;
                if (!video) return;
                select?.(i);
                video.pause();
                video.currentTime = point / 1000;
                video.focus({ preventScroll: true });
                video.scrollIntoView({ block: "nearest" });
              }}
            >
              <time>{duration(point)}</time>
              <span>
                第 {i + 1} 句 · {line.speaker || "未标角色"}
                {"　"}
                {why
                  ? (reasons[why] ?? "保留原画")
                  : keep
                    ? "保留 " + keep.preserved + " 帧原画"
                    : "已同步"}
                {adjusted ? " · 口型" + delayLabel(adjusted) : null}
              </span>
              <ChevronRight aria-hidden size={15} />
            </button>
          );
        })}
      </div>
    </details>
  );
}
