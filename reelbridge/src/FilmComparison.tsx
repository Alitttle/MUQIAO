import { useRef, useState, type RefObject } from "react";
import { ArrowLeftRight, ScanFace } from "lucide-react";
import {
  apiRoot,
  fileUrl,
  langs,
  type Episode,
  type Master,
  type Workspace,
} from "./api";
import {
  Comparison,
  pauseStudioForComparison,
  type PlaybackPosition,
} from "./LipSync";
import { Modal } from "./ui";

type Track = {
  locale: string;
  url: string;
  label: string;
  version: string;
};

// Comparing another language must never change the active draft, the selected
// take or the export target. Keep sample mixes separate from project renders.
export function FilmComparison({
  episode,
  locale,
  film,
  workspace,
  player,
  firstLine = 0,
}: {
  episode: Episode;
  locale: string;
  film?: Master;
  workspace: Workspace;
  player: RefObject<HTMLVideoElement | null>;
  firstLine?: number;
}) {
  const [session, open] = useState<{
    tracks: Track[];
    resume: PlaybackPosition;
  }>();
  const sample =
    !film &&
    episode.sample &&
    episode.filename === "motion-ep" + episode.number + ".mp4";
  if (!film && !sample) return null;
  const tracks: Track[] = [];
  if (sample) {
    for (const code of ["ja-JP", "es-MX", "pt-BR", "en-US"]) {
      tracks.push({
        locale: code,
        url: apiRoot + "/examples/" + episode.number + "/" + code,
        label: langs[code] + "样片",
        version: "预制样片使用原剧本，未包含当前修改。",
      });
    }
  } else {
    for (const loc of workspace.localizations.filter(
      (l) => l.episode === episode.id,
    )) {
      const item =
        loc.locale === locale
          ? film
          : workspace.media
              .filter((m) => m.loc === loc.id)
              .sort((a, b) => b.number - a.number)[0];
      if (!item) continue;
      const report = item.manifest.qc.lip_sync;
      tracks.push({
        locale: loc.locale,
        url: fileUrl(item.asset),
        label: langs[loc.locale] + "成片 V" + item.number,
        version:
          "字幕 V" +
          item.manifest.subtitle_version +
          " · " +
          (item.review === "approved"
            ? "已审核"
            : item.review === "changes"
              ? "已退回"
              : "待审核") +
          " · " +
          (report?.frames
            ? "已处理 " + report.segments + " / " + report.total + " 句口型"
            : "保留原画"),
      });
    }
  }
  if (
    !tracks.some((t) => t.locale === locale) ||
    (!sample && tracks.length === 1 && !film?.manifest.qc.lip_sync?.frames)
  )
    return null;
  function view() {
    const at = player.current?.currentTime || 0;
    pauseStudioForComparison();
    open({
      tracks,
      resume: {
        at: at > 0.05 ? at : firstLine / 1000,
        playing: true,
        muted: false,
        slow: false,
      },
    });
  }
  return (
    <>
      <button type="button" className="mq-compare-open" onClick={view}>
        {sample ? (
          <ScanFace size={16} aria-hidden />
        ) : (
          <ArrowLeftRight size={16} aria-hidden />
        )}
        {sample
          ? "看四语样片"
          : tracks.length > 1
            ? "对比多语成片"
            : "与原画对比"}
      </button>
      {session && (
        <Modal
          title={sample ? "四语口型对比" : "成片对比"}
          onClose={() => open(undefined)}
        >
          <Screen
            {...session}
            initial={locale}
            episode={episode}
            variant={sample ? "sample" : "master"}
          />
        </Modal>
      )}
    </>
  );
}

// A synchronized draft already contains the new dialogue. Reuse its audio
// when showing the original, without requesting another temporary render.
export function DraftComparison({
  episode,
  locale,
  src,
  frames,
  resume,
}: {
  episode: Episode;
  locale: string;
  src: string;
  frames: number;
  resume: PlaybackPosition;
}) {
  return (
    <Screen
      variant="draft"
      episode={episode}
      initial={locale}
      resume={resume}
      tracks={[
        {
          locale,
          url: src,
          label: langs[locale] + "试配",
          version:
            "已处理 " + frames + " 帧。只在本次试播中可见，未保存到成片。",
        },
      ]}
    />
  );
}

function Screen({
  tracks,
  initial,
  episode,
  variant,
  resume,
}: {
  tracks: Track[];
  initial: string;
  episode: Episode;
  variant: "sample" | "draft" | "master";
  resume: PlaybackPosition;
}) {
  const [choice, choose] = useState({
    track: tracks.find((t) => t.locale === initial)!,
    resume,
  });
  const [after, setAfter] = useState(true);
  const [missingOriginal, setMissingOriginal] = useState(false);
  const driver = useRef<HTMLVideoElement>(null);
  const { track } = choice;
  function change(next: Track) {
    if (track === next) return;
    const v = driver.current;
    const position =
      v && v.readyState >= 1
        ? {
            at: v.ended ? 0 : v.currentTime,
            playing: !v.paused,
            muted: v.muted,
            slow: v.playbackRate === 0.5,
          }
        : choice.resume;
    v?.pause();
    // Show the new language's picture along with its audio even after
    // inspecting the source, so one is never mistaken for the other.
    setAfter(true);
    choose({ track: next, resume: position });
  }
  return (
    <div className="mq-screen">
      {tracks.length > 1 && (
        <div
          className="mq-screen-languages"
          role="group"
          aria-label="切换对比语言"
        >
          {tracks.map((row) => (
            <button
              key={row.locale}
              type="button"
              aria-pressed={track === row}
              onClick={() => change(row)}
            >
              {langs[row.locale]}
            </button>
          ))}
        </div>
      )}
      <Comparison
        key={track.url}
        original={episode.original}
        cue={{ start: 0, end: episode.meta.duration || 0 }}
        preview={{ src: track.url, start: 0, frames: 0, crop: [] }}
        full={{
          driver,
          label: track.label,
          resume: choice.resume,
          ariaLabel:
            variant === "draft" ? langs[track.locale] + "整集试配" : undefined,
          onMissingOriginal() {
            setAfter(true);
            setMissingOriginal(true);
          },
        }}
        after={after}
      />
      <div className="mq-screen-views" role="group" aria-label="切换对比画面">
        <button
          type="button"
          aria-pressed={!after}
          disabled={missingOriginal}
          onClick={() => setAfter(false)}
        >
          原画
        </button>
        <button
          type="button"
          aria-pressed={after}
          onClick={() => setAfter(true)}
        >
          {variant === "master" ? "成片" : "同步后"}
        </button>
        <span>
          {missingOriginal
            ? "无法播放原片"
            : "共用" + langs[track.locale] + "配音"}
        </span>
      </div>
      <p role="status">
        {track.version}
        {tracks.length > 1 && " 切换语言时保留播放位置。"}
      </p>
    </div>
  );
}
