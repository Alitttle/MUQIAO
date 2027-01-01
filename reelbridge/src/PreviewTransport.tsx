import { useEffect, useState, type RefObject } from "react";
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  Repeat1,
} from "lucide-react";
import { duration, type Cue } from "./api";

type Props = {
  video: RefObject<HTMLVideoElement | null>;
  player: RefObject<HTMLDivElement | null>;
  cue?: Cue;
  position: number;
  total: number;
  loop: boolean;
  changeLoop: (v: boolean) => void;
  seek: (ms: number) => void;
  toggle: () => void;
  onError: (message: string) => void;
};

export function PreviewTransport({
  video,
  player,
  cue,
  position,
  total,
  loop,
  changeLoop,
  seek,
  toggle,
  onError,
}: Props) {
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(1);
  const [full, setFull] = useState(false);
  const valid =
    !!cue && cue.start >= 0 && cue.end <= total && cue.end > cue.start;
  const looping = loop && valid;
  useEffect(() => {
    const media = video.current;
    if (!media) return;
    const sync = () => {
      setPlaying(!media.paused && !media.ended);
      setMuted(media.muted || !media.volume);
      setRate(media.playbackRate);
    };
    const fullscreen = () =>
      setFull(document.fullscreenElement === player.current);
    const types = [
      "play",
      "pause",
      "ended",
      "volumechange",
      "ratechange",
      "emptied",
      "loadedmetadata",
    ];
    types.forEach((name) => media.addEventListener(name, sync));
    document.addEventListener("fullscreenchange", fullscreen);
    sync();
    return () => {
      types.forEach((name) => media.removeEventListener(name, sync));
      document.removeEventListener("fullscreenchange", fullscreen);
    };
  }, [player, video]);

  // A timeupdate event can arrive a quarter of a second late, enough to lose
  // the first syllable of the following line. Check boundaries while playing.
  useEffect(() => {
    const media = video.current;
    if (!media || !looping || !cue) return;
    const start = cue.start / 1000,
      end = cue.end / 1000;
    let frame = 0;
    const tick = () => {
      if (media.paused) return;
      if (media.currentTime >= end || media.currentTime + 0.025 < start)
        media.currentTime = start;
      frame = requestAnimationFrame(tick);
    };
    const restart = () => {
      media.currentTime = start;
      void media.play().catch(() => onError("无法循环播放，请再次点击播放。"));
    };
    if (playing) frame = requestAnimationFrame(tick);
    media.addEventListener("ended", restart);
    return () => {
      cancelAnimationFrame(frame);
      media.removeEventListener("ended", restart);
    };
  }, [video, playing, looping, cue?.start, cue?.end, onError]);
  async function zoom() {
    try {
      if (full) await document.exitFullscreen();
      else if (player.current?.requestFullscreen)
        await player.current.requestFullscreen();
      else {
        const v = video.current as
          | (HTMLVideoElement & { webkitEnterFullscreen?: () => void })
          | null;
        if (!v?.webkitEnterFullscreen) throw new Error();
        v.webkitEnterFullscreen();
      }
    } catch {
      onError("当前浏览器不允许全屏。可用顶部「收起侧栏」放大编辑区域。");
    }
  }
  return (
    <div className="rb-transport" role="group" aria-label="预览播放控制">
      <input
        type="range"
        min={0}
        max={total || 1}
        step={10}
        value={Math.min(position, total)}
        disabled={!total}
        aria-label="画面进度"
        aria-valuetext={duration(position) + " / " + duration(total)}
        onChange={(e) => {
          changeLoop(false);
          seek(Number(e.currentTarget.value));
        }}
      />
      <div>
        <button
          type="button"
          className="icon"
          aria-label={playing ? "暂停预览" : "播放预览"}
          title="播放或暂停（Alt + 空格）"
          onClick={toggle}
        >
          {playing ? (
            <Pause size={16} fill="currentColor" />
          ) : (
            <Play size={16} fill="currentColor" />
          )}
        </button>
        <span>
          {duration(position)} <span>/ {duration(total)}</span>
        </span>
        <button
          type="button"
          className="icon"
          disabled={!valid}
          aria-pressed={looping}
          aria-label="循环当前对白"
          title={looping ? "停止循环" : "循环当前对白"}
          onClick={() => {
            changeLoop(!looping);
            if (!looping && cue) {
              seek(cue.start);
              if (video.current?.paused) toggle();
            }
          }}
        >
          <Repeat1 size={17} />
        </button>
        <select
          aria-label="预览倍速"
          value={rate}
          onChange={(e) => {
            if (video.current)
              video.current.defaultPlaybackRate = video.current.playbackRate =
                Number(e.target.value);
          }}
        >
          {[0.5, 0.75, 1, 1.25, 1.5, 2].map((speed) => (
            <option key={speed} value={speed}>
              {speed}×
            </option>
          ))}
        </select>
        <button
          type="button"
          className="icon"
          aria-label={muted ? "开启预览声音" : "静音预览"}
          title={muted ? "开启声音" : "静音"}
          onClick={() => {
            const v = video.current;
            if (!v) return;
            if (v.volume === 0) v.volume = 1;
            v.muted = !muted;
          }}
        >
          {muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
        </button>
        <button
          type="button"
          className="icon"
          aria-label={full ? "退出全屏" : "全屏预览"}
          title={full ? "退出全屏" : "全屏预览"}
          onClick={zoom}
        >
          {full ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
        </button>
      </div>
    </div>
  );
}
