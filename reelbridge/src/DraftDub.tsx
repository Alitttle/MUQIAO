import { useEffect, useRef, useState } from "react";
import { Headphones, LoaderCircle, ScanFace } from "lucide-react";
import { apiRoot, langs, type Cue, type Episode } from "./api";
import { Modal, Problem } from "./ui";
import { DraftComparison } from "./FilmComparison";
import { pauseStudioForComparison, type PlaybackPosition } from "./LipSync";

export function fitsDubPreview(cues: Cue[]) {
  return (
    cues.length > 0 &&
    cues.length <= 120 &&
    cues.reduce((n, c) => n + c.target.length, 0) <= 5000
  );
}

export function DraftDub({
  episode,
  directSync = false,
  lid,
  locale,
  cues,
  canSync,
}: {
  canSync?: boolean;
  episode: Episode;
  directSync?: boolean;
  lid: string;
  locale: string;
  cues: Cue[];
}) {
  const [snapshot, setSnapshot] = useState<Cue[] | null>(null);
  const [src, setSrc] = useState("");
  const [frames, setFrames] = useState(0);
  const plain = useRef<HTMLVideoElement>(null);
  const resume = useRef<PlaybackPosition>({
    at: 0,
    playing: true,
    muted: false,
    slow: false,
  });
  const [lips, sync] = useState(false);
  const [error, setError] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const name = langs[locale];
  useEffect(() => {
    if (!snapshot) return;
    const controller = new AbortController();
    let url = "";
    const started = Date.now();
    const interval = window.setInterval(
      () => setElapsed(Math.floor((Date.now() - started) / 1000)),
      1000,
    );
    async function render() {
      try {
        const res = await fetch(
          apiRoot + "/localizations/" + lid + "/dub-preview",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Reel-Request": "studio",
            },
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
            body: JSON.stringify({ segments: snapshot, lip_sync: lips }),
          },
        );
        if (!res.ok) {
          const reason = await res.json().catch(() => null);
          throw new Error(
            typeof reason?.detail === "string"
              ? reason.detail
              : "试配失败，请检查字幕与时间码。",
          );
        }
        if (
          (lips && !Number(res.headers.get("X-Lip-Frames"))) ||
          res.headers.get("Content-Language") !== locale ||
          res.headers.get("Content-Type") !== "video/mp4"
        )
          throw new Error("试配语言或媒体格式不符合要求，请重试。");
        const file = await res.blob();
        if (!controller.signal.aborted) {
          url = URL.createObjectURL(file);
          setFrames(Number(res.headers.get("X-Lip-Frames")) || 0);
          setSrc(url);
        }
      } catch (e) {
        if (!controller.signal.aborted)
          setError(
            e instanceof Error && e.name === "Error"
              ? e.message
              : "无法准备试配，请检查本机服务。",
          );
      } finally {
        window.clearInterval(interval);
      }
    }
    void render();
    return () => {
      controller.abort();
      window.clearInterval(interval);
      if (url) URL.revokeObjectURL(url);
    };
  }, [lid, locale, snapshot, lips]);
  function show(withLips = false) {
    const current = plain.current;
    resume.current =
      current && current.readyState >= 1
        ? {
            at: current.ended ? 0 : current.currentTime,
            playing: current.ended || !current.paused,
            muted: current.muted,
            slow: current.playbackRate === 0.5,
          }
        : { at: 0, playing: true, muted: false, slow: false };
    sync(withLips);
    pauseStudioForComparison();
    setSrc("");
    setElapsed(0);
    setError("");
    // A retry of the same line set must start a fresh, cancellable request.
    setSnapshot([...cues]);
  }
  return (
    <>
      <button className="rb-listen-dub" type="button" onClick={() => show()}>
        <Headphones size={15} />
        试听整集{name}
      </button>
      {canSync && directSync && (
        <button
          className="mq-compare-open"
          type="button"
          onClick={() => show(true)}
        >
          <ScanFace size={16} aria-hidden />
          同步口型试播
        </button>
      )}
      {snapshot && (
        <Modal
          title={name + (lips ? "试配 · 同步口型" : "试配 · 原画")}
          onClose={() => setSnapshot(null)}
        >
          {lips && src && !error ? (
            <DraftComparison
              episode={episode}
              locale={locale}
              src={src}
              frames={frames}
              resume={resume.current}
            />
          ) : (
            <div className="rb-dub-preview">
              {error ? (
                <Problem text={error} />
              ) : src ? (
                <video
                  ref={plain}
                  playsInline
                  autoPlay
                  controls
                  controlsList="nodownload"
                  src={src}
                  aria-label={name + "整集试配"}
                  onError={() => setError("浏览器无法播放试配，请重新生成。")}
                />
              ) : (
                <div className="rb-dub-loading" role="status">
                  <LoaderCircle size={23} className="qt-spin" />
                  <strong>
                    {lips
                      ? "正在为当前译稿同步口型"
                      : "正在合成 " + snapshot.length + " 段" + name + "配音"}
                  </strong>
                  <span>已用 {elapsed} 秒</span>
                </div>
              )}
              <p>
                {lips
                  ? "按实际配音处理可识别的说话人，关闭后不保存。"
                  : "使用当前译稿试听配音，保留原画。关闭后不会保存。"}
              </p>
              {!src && !error && (
                <button type="button" onClick={() => setSnapshot(null)}>
                  停止试配
                </button>
              )}
              {error && (
                <button type="button" onClick={() => show(lips)}>
                  重新试播
                </button>
              )}
              {canSync && ((!error && src) || (error && lips)) && (
                <button type="button" onClick={() => show(!lips)}>
                  {lips ? <Headphones size={16} /> : <ScanFace size={16} />}
                  {lips ? "返回原画试音" : "同步整集口型试播"}
                </button>
              )}
            </div>
          )}
        </Modal>
      )}
    </>
  );
}
