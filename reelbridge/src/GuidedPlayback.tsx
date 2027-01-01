import { useEffect, useRef, useState, type RefObject } from "react";
import {
  ChevronDown,
  ChevronUp,
  CirclePlay,
  Pause,
  Play,
  Volume2,
} from "lucide-react";
import { FilmComparison } from "./FilmComparison";
import { releaseMedia } from "./releaseMedia";
import { DraftDub, fitsDubPreview } from "./DraftDub";
import {
  duration,
  fileUrl,
  langs,
  type Episode,
  type Cue,
  type Take,
  type Master,
  type Workspace,
} from "./api";

// A visible way through long scripts, including when the OS hides scrollbars.
function LineNavigation({
  list,
  count,
}: {
  list: RefObject<HTMLDivElement | null>;
  count: number;
}) {
  const [above, setAbove] = useState(false),
    [below, setBelow] = useState(false);
  useEffect(() => {
    const box = list.current;
    if (!box) return;
    function measure() {
      if (!box) return;
      setAbove(box.scrollTop > 1);
      setBelow(box.scrollHeight - box.clientHeight - box.scrollTop > 1);
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    for (const child of box.children) observer.observe(child);
    box.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      box.removeEventListener("scroll", measure);
    };
  }, [list, count]);
  function move(direction: number) {
    const box = list.current;
    if (box)
      box.scrollBy({ top: direction * Math.max(1, box.clientHeight - 42) });
  }
  return (
    <div className="guided-navigation">
      <span>共 {count} 句</span>
      {(above || below) && (
        <>
          <button
            type="button"
            aria-label="向上翻阅台词"
            title="向上翻阅台词"
            onClick={() => move(-1)}
            disabled={!above}
          >
            <ChevronUp size={17} />
          </button>
          <button
            type="button"
            aria-label="向下翻阅台词"
            title="向下翻阅台词"
            onClick={() => move(1)}
            disabled={!below}
          >
            <ChevronDown size={17} />
          </button>
        </>
      )}
    </div>
  );
}

// Keep all playback local to this stage. Only one of the original, the selected
// recordings or the rendered film can be audible at a time.
export function GuidedPlayback({
  workspace,
  video,
  episode,
  lines,
  recordings,
  previewId,
  canSync,
  locale,
  stage,
  canChange,
  change,
  film,
  invalid,
  highlight,
  select,
  locked,
}: {
  workspace: Workspace;
  video: RefObject<HTMLVideoElement | null>;
  episode: Episode;
  previewId?: string;
  canSync?: boolean;
  lines: Cue[];
  recordings: Record<string, Take | undefined>;
  locale: string;
  stage: number;
  canChange: boolean;
  change: (key: string, text: string) => void;
  film?: Master;
  invalid: number;
  highlight: number;
  select: (i: number) => void;
  locked: boolean;
}) {
  const hasExamples =
    episode.sample &&
    episode.filename === "motion-ep" + episode.number + ".mp4";
  const audio = useRef<HTMLAudioElement>(null),
    list = useRef<HTMLDivElement>(null);
  const [error, fail] = useState(""),
    [time, seek] = useState(-1),
    [playing, listen] = useState(-1),
    [continuous, all] = useState(false);
  const audition = useRef(-1);
  const follow = useRef(false);
  const priorMuted = useRef(false);
  const [solo, playLine] = useState(-1);
  // A line's play button should return control at its last frame. Native
  // playback remains free to play the whole episode after this preview.
  useEffect(() => {
    const v = video.current,
      cue = lines[solo];
    if (!v || !cue) return;
    let id = 0;
    const stopAtEnd = () => {
      if (!v.seeking && v.currentTime * 1000 >= cue.end) {
        v.pause();
        playLine(-1);
        return;
      }
      id = requestAnimationFrame(stopAtEnd);
    };
    id = requestAnimationFrame(stopAtEnd);
    return () => cancelAnimationFrame(id);
  }, [solo, lines]);
  const [previewError, setPreviewError] = useState(false);
  const stageVoice = stage === 2;
  const frame = lines.findIndex((c) => c.start <= time && time < c.end);
  const focus = playing >= 0 ? playing : frame;
  const rendered = stage === 3 ? film : undefined;
  const showLines = !rendered && lines.length > 0;
  const ready = lines.some((c) => !!recordings[c.key]);
  const lang = langs[locale];
  const source = episode.source || episode.detection.language;
  const track = rendered
    ? lang + "成片"
    : playing >= 0
      ? lang + "配音试听 · 原画"
      : episode.meta.audio_tracks === 0
        ? "无声原片"
        : (langs[source || ""] || "") + "原声";
  function scroll(i: number) {
    const parent = list.current;
    const item = parent?.children.item(i) as HTMLElement | null;
    if (!parent || !item) return;
    const rect = item.getBoundingClientRect(),
      box = parent.getBoundingClientRect();
    if (rect.top < box.top || rect.bottom > box.bottom)
      parent.scrollTop += rect.top - box.top - 12;
  }
  function stop() {
    const player = video.current;
    if (audition.current >= 0 && player) {
      player.pause();
      player.muted = priorMuted.current;
    }
    audio.current?.pause();
    follow.current = false;
    audition.current = -1;
    listen(-1);
    all(false);
  }
  useEffect(() => {
    const pausePlayback = () => {
      stop();
      playLine(-1);
    };
    window.addEventListener("mq-lip-preview", pausePlayback);
    return () => window.removeEventListener("mq-lip-preview", pausePlayback);
  }, []);
  function show(i: number, play = false) {
    stop();
    playLine(-1);
    fail("");
    select(i);
    const v = video.current;
    if (!v || !lines[i]) return;
    if (!v.paused) v.pause();
    if (previewError) return;
    v.currentTime = lines[i].start / 1000;
    if (play) {
      playLine(i);
      void v.play().catch((e) => {
        if (e.name === "AbortError") return;
        playLine(-1);
        if (v.isConnected && v.paused)
          fail("原片暂时无法播放，可尝试在电脑上打开原视频。");
      });
    }
  }
  function nextVoice(from: number, many: boolean) {
    const i = many
      ? lines.findIndex((c, n) => n >= from && !!recordings[c.key])
      : from;
    const a = audio.current,
      v = video.current;
    const take = lines[i] && recordings[lines[i].key];
    if (!a || !v || !take) {
      stop();
      return;
    }
    if (audition.current === -1) priorMuted.current = v.muted;
    follow.current = many;
    audition.current = i;
    a.pause();
    a.src = fileUrl(take.asset);
    v.muted = true;
    if (!previewError) v.currentTime = lines[i].start / 1000;
    select(i);
    listen(i);
    all(many);
    scroll(i);
    fail("");
    void a
      .play()
      .then(() => {
        if (audition.current === i && !previewError)
          void v.play().catch(() => {
            /* The separate voice track still plays if the video codec isn't supported. */
          });
      })
      .catch(() => {
        if (audition.current !== i) return;
        stop();
        fail("这句录音无法播放，请重试或在精细编辑中更换配音。");
      });
  }
  useEffect(() => {
    if (
      !stageVoice &&
      frame >= 0 &&
      !video.current?.paused &&
      !list.current?.contains(document.activeElement)
    )
      scroll(frame);
  }, [frame, stageVoice]);
  useEffect(() => {
    if (highlight < 0) return;
    scroll(highlight);
  }, [highlight]);
  useEffect(() => {
    const v = video.current,
      a = audio.current;
    return () => {
      audition.current = -1;
      releaseMedia(v);
      releaseMedia(a);
    };
  }, []);
  return (
    <div className={"guided-layout" + (showLines ? "" : " no-lines")}>
      <div className="guided-watch">
        <div
          className={
            "guided-frame" +
            (episode.meta.height! > episode.meta.width! ? " vertical" : "")
          }
        >
          <video
            ref={video}
            aria-label={rendered ? "成片预览" : "原片预览"}
            controls={playing < 0}
            playsInline
            preload={episode.sample || rendered ? "auto" : "metadata"}
            onPause={() => {
              if (solo >= 0 && !video.current?.seeking && video.current?.paused)
                playLine(-1);
            }}
            poster={
              !rendered && episode.poster ? fileUrl(episode.poster) : undefined
            }
            src={fileUrl(rendered?.asset ?? episode.original)}
            onTimeUpdate={(e) =>
              seek(Math.round(e.currentTarget.currentTime * 1000))
            }
            onError={() => setPreviewError(true)}
            onLoadedData={() => setPreviewError(false)}
          />
          {!previewError && <span className="guided-track">{track}</span>}
          {!rendered && focus >= 0 && (
            <div
              className="guided-caption"
              lang={lines[focus].target ? locale : lines[focus].lang}
            >
              <span>{lines[focus].target || lines[focus].source}</span>
            </div>
          )}
          {playing >= 0 && (
            <button className="guided-stop" onClick={stop}>
              <Pause size={16} />
              停止试听
            </button>
          )}
        </div>
        {previewError && (
          <p role="alert">
            浏览器无法预览这个格式。
            <a href={fileUrl(rendered?.asset ?? episode.original, true)}>
              下载视频查看
            </a>
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        {previewId && fitsDubPreview(lines) && (
          <div className="guided-audio">
            <DraftDub
              key={previewId}
              episode={episode}
              directSync={!hasExamples}
              lid={previewId}
              locale={locale}
              cues={lines}
              canSync={canSync}
            />
            {hasExamples ? (
              <FilmComparison
                episode={episode}
                workspace={workspace}
                locale={locale}
                player={video}
                firstLine={lines[0]?.start}
              />
            ) : (
              !canSync && (
                <span className="guided-trial-note">使用当前译文试配</span>
              )
            )}
          </div>
        )}
        {rendered && !locked && (
          <FilmComparison
            episode={episode}
            workspace={workspace}
            locale={locale}
            film={rendered}
            player={video}
            firstLine={lines[0]?.start}
          />
        )}
        {stageVoice && (
          <div className="guided-audio">
            <audio
              ref={audio}
              onEnded={() =>
                follow.current ? nextVoice(audition.current + 1, true) : stop()
              }
            />
            <button
              disabled={!ready}
              onClick={() => (playing >= 0 ? stop() : nextVoice(0, true))}
            >
              {playing >= 0 ? <Pause size={16} /> : <Volume2 size={17} />}
              {playing >= 0
                ? continuous
                  ? "停止连播"
                  : "停止试听"
                : "连续试听" + lang + "配音"}
            </button>
            {locale === "ja-JP" && (
              <a
                className="mq-mei-link"
                target="_blank"
                rel="noreferrer"
                href="/voice-credits.html"
              >
                日语音色授权
              </a>
            )}
          </div>
        )}
      </div>
      {showLines && (
        <section
          className="guided-dialogue"
          aria-label={stageVoice ? "配音列表" : "对白列表"}
        >
          <header>
            <h2>
              {stageVoice
                ? lang + "配音"
                : canChange
                  ? "原文与" + lang + "译文"
                  : lines.some((c) => c.target)
                    ? "字幕对照"
                    : "识别结果"}
            </h2>
            <LineNavigation list={list} count={lines.length} />
          </header>
          <div className="guided-lines" ref={list} tabIndex={0}>
            {lines.map((c, i) => {
              const take = recordings[c.key],
                on = playing === i;
              return (
                <div
                  className={
                    "guided-line" +
                    (focus === i ? " current" : "") +
                    (invalid === i ? " invalid" : "")
                  }
                  key={c.key}
                >
                  {stageVoice ? (
                    <button
                      className="guided-speaker"
                      disabled={!take}
                      aria-label={
                        (on ? "停止试听第 " : "试听第 ") + (i + 1) + " 句配音"
                      }
                      onClick={() => (on ? stop() : nextVoice(i, false))}
                    >
                      {on ? (
                        <Pause size={16} />
                      ) : (
                        <Play size={16} fill="currentColor" />
                      )}
                    </button>
                  ) : (
                    <button
                      className="guided-seek"
                      onClick={() =>
                        solo === i ? video.current?.pause() : show(i, true)
                      }
                      aria-label={
                        (solo === i ? "暂停第 " : "播放第 ") +
                        (i + 1) +
                        " 句原声"
                      }
                    >
                      {solo === i ? (
                        <Pause size={17} />
                      ) : (
                        <CirclePlay size={17} />
                      )}
                      {duration(c.start)}
                    </button>
                  )}
                  <div>
                    {stageVoice ? (
                      <>
                        <small>
                          {[
                            c.speaker || "对白 " + (i + 1),
                            duration(c.start),
                            !take
                              ? "待生成"
                              : take.mode === "human"
                                ? "真人配音"
                                : "合成配音",
                            take?.approved && "已审核",
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </small>
                        <p lang={locale}>{c.target}</p>
                      </>
                    ) : (
                      <>
                        <p lang={c.lang}>{c.source}</p>
                        {canChange ? (
                          <textarea
                            lang={locale}
                            autoComplete="off"
                            id={"guided-word-" + i}
                            rows={1}
                            maxLength={1000}
                            aria-label={"第 " + (i + 1) + " 句" + lang + "译文"}
                            value={c.target}
                            disabled={locked}
                            placeholder="在这里填写译文"
                            onFocus={() => show(i)}
                            onChange={(e) => change(c.key, e.target.value)}
                          />
                        ) : (
                          c.target && <p lang={locale}>{c.target}</p>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
