import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { ArrowRight, Download, Play, Square } from "lucide-react";
import { HeroMotion } from "./HeroMotion";
import { releaseMedia } from "./releaseMedia";
import script from "../samples/script.json";
import timeline from "../samples/film/timeline.json";
import { landingCopy } from "./landing-copy";
import { homeText } from "./home-text";
import { localized, type Lang } from "./site-language";
import { sampleSheet, saveFile, stamp } from "./subtitleFiles";

const markets = ["en-US", "pt-BR", "es-MX", "ja-JP"] as const;
const marketColumn = [3, 5, 4, 6];
const clips = [
  new URL("../samples/film/trailer-en-US.mp4", import.meta.url).href,
  new URL("../samples/film/trailer-pt-BR.mp4", import.meta.url).href,
  new URL("../samples/film/trailer-es-MX.mp4", import.meta.url).href,
  new URL("../samples/film/trailer-ja-JP.mp4", import.meta.url).href,
];
// Vite emits these as individual assets. The player requests only the selected cut.
const episodes = [
  {
    poster: new URL("../samples/motion-ep1.jpg", import.meta.url).href,
    files: [
      new URL("../samples/localized/ep01-en-US.mp4", import.meta.url).href,
      new URL("../samples/localized/ep01-pt-BR.mp4", import.meta.url).href,
      new URL("../samples/localized/ep01-es-MX.mp4", import.meta.url).href,
      new URL("../samples/localized/ep01-ja-JP.mp4", import.meta.url).href,
    ],
  },
  {
    poster: new URL("../samples/motion-ep2.jpg", import.meta.url).href,
    files: [
      new URL("../samples/localized/ep02-en-US.mp4", import.meta.url).href,
      new URL("../samples/localized/ep02-pt-BR.mp4", import.meta.url).href,
      new URL("../samples/localized/ep02-es-MX.mp4", import.meta.url).href,
      new URL("../samples/localized/ep02-ja-JP.mp4", import.meta.url).href,
    ],
  },
  {
    poster: new URL("../samples/motion-ep3.jpg", import.meta.url).href,
    files: [
      new URL("../samples/localized/ep03-en-US.mp4", import.meta.url).href,
      new URL("../samples/localized/ep03-pt-BR.mp4", import.meta.url).href,
      new URL("../samples/localized/ep03-es-MX.mp4", import.meta.url).href,
      new URL("../samples/localized/ep03-ja-JP.mp4", import.meta.url).href,
    ],
  },
];
const lines = script[0].lines;
const defaultMarket = (lang: Lang) =>
  lang === "zh" || lang === "ja-JP"
    ? 3
    : lang === "es-MX"
      ? 2
      : lang === "pt-BR"
        ? 1
        : 0;
const unavailable = (lang: Lang) =>
  localized(lang)(
    "样片暂时无法加载。请再次播放。",
    "The sample could not load. Please try again.",
  );

function Tracks({
  lang,
  market,
  change,
  label,
}: {
  lang: Lang;
  market: number;
  change: (i: number) => void;
  label: string;
}) {
  return (
    <div className="mp-film-controls">
      <span>{label}</span>
      <div role="group" aria-label={label}>
        {markets.map((m, i) => (
          <button
            key={m}
            data-locale={m}
            aria-pressed={market === i}
            onClick={() => change(i)}
          >
            {landingCopy[lang].voices[i]}
          </button>
        ))}
      </div>
    </div>
  );
}

function Film({
  lang,
  video,
  audio,
  playRef,
}: {
  lang: Lang;
  video: RefObject<HTMLVideoElement | null>;
  audio: RefObject<HTMLAudioElement | null>;
  playRef: RefObject<(() => void) | null>;
}) {
  const t = localized(lang),
    copy = landingCopy[lang],
    text = homeText[lang];
  const [market, select] = useState(defaultMarket(lang));
  const [episode, selectEpisode] = useState(0);
  const [playing, play] = useState(false);
  const chapter = episodes[episode - 1];
  const choices = [
    t("精剪预告", "Trailer"),
    t("遗落的车票", "The Lost Ticket"),
    t("失物窗口", "Lost and Found"),
    t("零点广播", "Midnight Broadcast"),
  ];
  const chapterLines = script[episode ? episode - 1 : 0].lines;
  const starts = chapter
    ? chapterLines.map(([start]) => Number(start))
    : timeline.starts;
  const duration = chapter ? 36 : timeline.duration / 1000;
  const [at, setAt] = useState(0);
  const [mediaError, setMediaError] = useState(false);
  const initialSeek = useRef(0),
    resume = useRef(false);
  const active = starts.reduce(
    (last, start, i) => (start <= at * 1000 + 30 ? i : last),
    0,
  );
  function requestPlay(player: HTMLVideoElement) {
    void player.play().catch((err) => {
      if (player !== video.current || err.name === "AbortError") return;
      setMediaError(true);
      play(false);
      resume.current = false;
    });
  }
  function start(seconds: number) {
    audio.current?.pause();
    setMediaError(false);
    initialSeek.current = seconds;
    resume.current = true;
    setAt(seconds);
    play(true);
    const v = video.current;
    if (!v) return;
    if (v.error) v.load();
    if (v.readyState >= 1) v.currentTime = seconds;
    requestPlay(v);
  }
  useEffect(() => {
    playRef.current = () => (episode ? changeEpisode(0, true) : start(0));
    return () => {
      playRef.current = null;
    };
  });
  function changeEpisode(n: number, autoplay = false) {
    if (n === episode) return;
    const v = video.current;
    resume.current = autoplay || (!!v && !v.paused);
    initialSeek.current = 0;
    audio.current?.pause();
    v?.pause();
    play(resume.current);
    setMediaError(false);
    setAt(0);
    selectEpisode(n);
  }
  function changeLanguage(i: number) {
    if (market === i) return;
    const v = video.current;
    resume.current = !!v && !v.paused;
    initialSeek.current = v && v.readyState >= 1 ? v.currentTime : at;
    v?.pause();
    select(i);
    setMediaError(false);
    setAt(initialSeek.current);
  }
  return (
    <figure className="mp-film" data-ui>
      <div className="mp-print">
        <div
          className={
            "mp-screen" +
            (chapter ? " mp-portrait" : "") +
            (playing ? " is-playing" : "")
          }
        >
          {/* Reuse the element across language and episode changes so the browser
              cancels the previous transfer, even when switching rapidly. */}
          <video
            ref={video}
            controls={playing}
            playsInline
            aria-label={choices[episode] + " · " + copy.voices[market]}
            src={chapter ? chapter.files[market] : clips[market]}
            poster={chapter ? chapter.poster : "/station.jpg"}
            preload={playing ? "metadata" : "none"}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              v.currentTime = initialSeek.current;
              if (resume.current && v.paused) requestPlay(v);
            }}
            onPlay={() => {
              audio.current?.pause();
              play(true);
            }}
            onTimeUpdate={(e) => {
              if (e.currentTarget === video.current && !e.currentTarget.ended)
                setAt(e.currentTarget.currentTime);
            }}
            onEnded={(e) => {
              resume.current = false;
              initialSeek.current = 0;
              play(false);
              setAt(0);
              e.currentTarget.load();
            }}
            onError={() => {
              setMediaError(true);
              play(false);
              resume.current = false;
            }}
          />
          {!playing && (
            <button
              onClick={() => start(at)}
              aria-label={
                chapter
                  ? t("播放正片", "Play episode") + " · " + choices[episode]
                  : t(
                      "播放《末班站台》第一集",
                      "Play The Last Platform, episode one",
                    )
              }
            >
              <Play size={17} fill="currentColor" />
              {chapter ? t("播放正片", "Play episode") : copy.play}
              <span>00:{duration}</span>
            </button>
          )}
          {mediaError && <p role="alert">{unavailable(lang)}</p>}
        </div>
        <div className="mp-film-name">
          <strong>{copy.episode}</strong>
          <select
            aria-label={t("选择剧集", "Choose an episode")}
            value={episode}
            onChange={(e) => changeEpisode(Number(e.target.value))}
          >
            {choices.map((title, i) => (
              <option key={i} value={i}>
                {i ? "0" + i + " · " + title : title + " · 00:32"}
              </option>
            ))}
          </select>
        </div>
      </div>
      <figcaption className="mp-film-caption">
        <Tracks
          lang={lang}
          market={market}
          change={changeLanguage}
          label={copy.audio}
        />
        <div
          className="mp-cue-track"
          role="group"
          aria-label={t("跳至对白片段", "Jump to a dialogue cue")}
        >
          {chapterLines.map((line, i) => {
            const startMs = starts[i];
            return (
              <button
                key={startMs}
                onClick={() => start(startMs / 1000)}
                aria-pressed={active === i}
              >
                <time>{stamp(startMs).slice(3, 8)}</time>
                <span lang={markets[market]}>{line[marketColumn[market]]}</span>
                <Play size={13} fill="currentColor" />
              </button>
            );
          })}
        </div>
        <small>
          {text.source}
          {lang === "zh" && (
            <a
              href="/lip-sync.html"
              onClick={() => {
                video.current?.pause();
                audio.current?.pause();
              }}
            >
              对比同步前后 ↗
            </a>
          )}
        </small>
        <a className="mp-edit-sample" href="/app/?demo=1#/sample">
          {t("用第一集体验制作", "Edit the first episode")}
          <ArrowRight size={17} />
        </a>
      </figcaption>
    </figure>
  );
}

function Cast({
  lang,
  video,
  audio,
}: {
  lang: Lang;
  video: RefObject<HTMLVideoElement | null>;
  audio: RefObject<HTMLAudioElement | null>;
}) {
  const text = homeText[lang];
  const [market, select] = useState(defaultMarket(lang));
  const [current, listen] = useState<number | null>(null);
  const [failed, fail] = useState(false);
  const offset = useRef(0),
    active = useRef<number | null>(null);
  function stop() {
    active.current = null;
    audio.current?.pause();
    listen(null);
  }
  function hear(i: number) {
    const player = audio.current;
    if (!player) return;
    if (active.current === i) {
      stop();
      return;
    }
    video.current?.pause();
    fail(false);
    offset.current = timeline.starts[i] / 1000;
    active.current = i;
    listen(i);
    if (player.error) player.load();
    if (player.readyState >= 1) player.currentTime = offset.current;
    void player.play().catch((err) => {
      if (
        player !== audio.current ||
        err.name === "AbortError" ||
        active.current !== i
      )
        return;
      stop();
      fail(true);
    });
  }
  useEffect(() => {
    if (current == null) return;
    const player = audio.current;
    let frame: number;
    function limit() {
      if (
        !player ||
        player !== audio.current ||
        active.current !== current ||
        current === null
      )
        return;
      if (player.currentTime >= timeline.starts[current + 1] / 1000) {
        stop();
        return;
      }
      frame = requestAnimationFrame(limit);
    }
    function hide() {
      if (document.hidden) stop();
    }
    frame = requestAnimationFrame(limit);
    document.addEventListener("visibilitychange", hide);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [current, audio]);
  return (
    <section className="mp-band prem-cast">
      <div className="mp-wrap">
        <div className="prem-cast-top">
          <div>
            <h2>{text.cast}</h2>
            <p>{text.castBody}</p>
          </div>
          <Tracks
            market={market}
            lang={lang}
            change={(i) => {
              if (i !== market) {
                stop();
                fail(false);
                select(i);
              }
            }}
            label={text.audition}
          />
        </div>
        <audio
          ref={audio}
          src={clips[market]}
          preload="none"
          onLoadedMetadata={(e) => {
            e.currentTarget.currentTime = offset.current;
          }}
          onPause={(e) => {
            if (e.currentTarget === audio.current && e.currentTarget.paused)
              stop();
          }}
          onError={(e) => {
            if (e.currentTarget === audio.current && active.current != null) {
              stop();
              fail(true);
            }
          }}
        />
        {failed && <p role="alert">{unavailable(lang)}</p>}
        <div className="prem-portraits">
          {[text.lin, text.zhou].map((actor, i) => (
            <figure key={actor}>
              <button
                type="button"
                onClick={() => hear(i)}
                aria-pressed={current === i}
                aria-label={
                  (current === i ? text.stop : text.hear) +
                  " · " +
                  actor +
                  " · " +
                  landingCopy[lang].voices[market]
                }
              >
                <img
                  loading="lazy"
                  decoding="async"
                  src={i ? "/platform-zhou.webp" : "/platform-lin.webp"}
                  width="1536"
                  height="1024"
                  alt=""
                />
                <span className="prem-audition">
                  {current === i ? (
                    <Square size={14} fill="currentColor" />
                  ) : (
                    <Play size={15} fill="currentColor" />
                  )}
                  {current === i ? text.stop : text.hear}
                </span>
              </button>
              <figcaption>
                <strong>{actor}</strong>
                <span lang={markets[market]}>
                  {lines[i][marketColumn[market]]}
                </span>
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
    </section>
  );
}

function downloadSpanish() {
  const sample = sampleSheet();
  saveFile(
    sample.file.replace(/\.srt$/i, ""),
    "srt",
    sample.lines.map((c) => ({ ...c, target: c.source })),
  );
}

export function Premiere({
  lang,
  process,
  faq,
}: {
  lang: Lang;
  process: ReactNode;
  faq: ReactNode;
}) {
  const text = homeText[lang],
    copy = landingCopy[lang],
    t = localized(lang);
  const title = copy.title.join(lang === "zh" || lang === "ja-JP" ? "" : " ");
  const video = useRef<HTMLVideoElement>(null),
    audio = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const picture = video.current;
    const voice = audio.current;
    return () => {
      releaseMedia(picture);
      releaseMedia(voice);
    };
  }, []);
  const playRef = useRef<(() => void) | null>(null);
  const screening = useRef<HTMLDivElement>(null);
  function watch() {
    const target = screening.current;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
      block: "center",
    });
    playRef.current?.();
  }
  return (
    <>
      <section className="prem-hero">
        <HeroMotion className="prem-keyart" />
        <div className="mp-wrap prem-stage">
          <div className="prem-type">
            <h1 aria-label={title}>
              <span>{copy.title[0]}</span>
              <span>{copy.title[1]}</span>
            </h1>
            <p className="prem-lead">{text.lead}</p>
            <div className="mp-cta">
              <a className="mp-button primary" href="/app/?demo=1#/start">
                {text.video}
                <ArrowRight size={18} />
              </a>
              <a className="mp-button secondary" href="/app/?demo=1#/convert">
                {copy.file}
              </a>
            </div>
          </div>
          <button className="prem-watch" onClick={watch}>
            <span>
              <Play size={18} fill="currentColor" />
            </span>
            <span>
              <strong>{text.watch}</strong>
              <span>{copy.episode}　00:32</span>
            </span>
          </button>
        </div>
      </section>
      <section className="mp-band prem-theater" aria-labelledby="film-heading">
        <div className="mp-wrap">
          <div className="prem-intro">
            <h2 id="film-heading">{text.listenTitle}</h2>
            <p>{text.listenLead}</p>
          </div>
          <div tabIndex={-1} ref={screening} className="prem-screening">
            <Film lang={lang} video={video} audio={audio} playRef={playRef} />
          </div>
        </div>
      </section>
      <section className="mp-band prem-subtitles">
        <div className="mp-wrap">
          <figure>
            <img
              src="/platform-clock.webp"
              width="1536"
              height="1024"
              alt=""
              loading="lazy"
            />
            <figcaption>
              <span lang="es-MX">{lines[4][4]}</span>
              <span lang="ja-JP">{lines[4][6]}</span>
            </figcaption>
          </figure>
          <div>
            <h2>{text.subtitle}</h2>
            <p>{text.subtitleBody}</p>
            <div className="mp-cta">
              <a className="mp-button primary" href="/app/?demo=1#/convert/try">
                {text.trySix}
                <ArrowRight size={17} />
              </a>
              <button
                className="mp-link"
                type="button"
                onClick={downloadSpanish}
              >
                <Download size={17} />
                {text.download}
              </button>
            </div>
          </div>
        </div>
      </section>
      <section className="mp-band prem-process">
        <div className="mp-wrap">
          <h2>{text.steps}</h2>
          {process}
        </div>
      </section>
      <Cast lang={lang} video={video} audio={audio} />
      <section className="mp-band prem-questions">
        <div className="mp-wrap mp-faq-layout">
          <h2>{t("常见问题", "Frequently asked questions")}</h2>
          {faq}
        </div>
      </section>
      <section className="prem-outro">
        <img
          src="/platform-tracks.webp"
          width="1536"
          height="1024"
          alt=""
          loading="lazy"
        />
        <div className="mp-wrap">
          <h2>{text.ending}</h2>
          <div className="mp-cta">
            <a className="mp-button primary" href="/app/?demo=1#/dashboard">
              {text.workspace}
              <ArrowRight size={18} />
            </a>
            <a className="mp-button secondary" href="/app/?demo=1#/sample">
              {text.openSample}
            </a>
          </div>
        </div>
      </section>
    </>
  );
}
