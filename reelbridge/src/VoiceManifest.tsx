import { useEffect, useRef, useState } from "react";
import {
  Play,
  Pause,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { duration, fileUrl, type Cue, type Take } from "./api";
import { type Notify } from "./ui";
import "./voice-manifest.css";

type Props = {
  cues: Cue[];
  recordings: Map<string, Take[]>;
  selected: Record<string, string>;
  approved: boolean;
  choose: (key: string, take: string) => void;
  locate: (cue: Cue) => void;
  notify: Notify;
};

const size = 8;
type Filter = "all" | "missing" | "choices";

export function VoiceManifest({
  cues,
  recordings,
  selected,
  approved,
  choose,
  locate,
  notify,
}: Props) {
  const [filter, setFilter] = useState<Filter>("all");
  const [page, setPage] = useState(0);
  const player = useRef<HTMLAudioElement>(null);
  const [listening, listen] = useState("");
  const entries = cues.map((cue, index) => {
    const all = recordings.get(cue.key) || [];
    const candidates = all.filter((t) => t.approved);
    return {
      cue,
      index,
      candidates,
      pending: all.some((t) => !t.approved && !t.return_reason),
    };
  });
  const missing = entries.filter((row) => !row.candidates.length);
  const choices = entries.filter((row) => row.candidates.length > 1);
  const mode =
    filter === "choices" && choices.length
      ? "choices"
      : filter === "missing" && missing.length
        ? "missing"
        : "all";
  const items =
    mode === "choices" ? choices : mode === "missing" ? missing : entries;
  const pages = Math.ceil(items.length / size);
  const current = Math.max(0, Math.min(page, pages - 1));
  const visible = items.slice(current * size, current * size + size);
  useEffect(() => {
    const audio = player.current;
    return () => {
      audio?.pause();
    };
  }, [current, mode]);
  function toggle(take: Take) {
    const audio = player.current;
    if (!audio) return;
    if (listening === take.id) {
      audio.pause();
      return;
    }
    audio.pause();
    audio.src = fileUrl(take.asset);
    listen(take.id);
    void audio.play().catch((e) => {
      if (e?.name !== "AbortError") {
        listen("");
        notify("这条音轨暂时无法播放。请返回片段配音检查录音。");
      }
    });
  }
  return (
    <>
      <div className="mq-manifest-head">
        <div>
          <h2>成片输入清单</h2>
          <p>
            {!approved
              ? "先核对字幕并完成审核，再为每句准备配音。"
              : missing.length
                ? "点击缺少录音的片段，可直接前往配音或审核。"
                : choices.length
                  ? "有 " +
                    choices.length +
                    " 段可选不同录音。已默认选中最近通过的音轨，可以逐条试听。"
                  : "每句都已选好审核通过的配音。确认后就能合成视频。"}
          </p>
        </div>
        {approved && (
          <strong className={missing.length ? "" : "is-ready"}>
            {!missing.length && <CheckCircle2 size={16} />}已选{" "}
            {cues.length - missing.length} / {cues.length} 段
          </strong>
        )}
      </div>
      {approved && (!!missing.length || !!choices.length) && (
        <div
          className="mq-manifest-filters"
          role="group"
          aria-label="筛选配音选段"
        >
          {(
            [
              ["all", "全部", entries.length],
              ["missing", "需处理", missing.length],
              ["choices", "可切换", choices.length],
            ] as const
          ).map(
            ([key, label, n]) =>
              n > 0 && (
                <button
                  key={key}
                  aria-pressed={mode === key}
                  onClick={() => {
                    setFilter(key);
                    setPage(0);
                  }}
                >
                  {label} {n}
                </button>
              ),
          )}
        </div>
      )}
      <audio
        ref={player}
        preload="none"
        onEnded={() => listen("")}
        onPause={(e) => {
          if (e.currentTarget.paused) listen("");
        }}
      />
      {visible.map(({ cue, index, candidates, pending }) => {
        const take = candidates.find((t) => t.id === selected[cue.key]);
        const playing = take?.id === listening;
        const short = (t: Take) =>
          t.mode === "human" ? "真人录音" : "合成 · " + t.voice;
        return (
          <div className="manifest-row mq-track" key={cue.key}>
            <span>{duration(cue.start)}</span>
            <div>
              <strong>{cue.speaker || "未指定角色"}</strong>
              <p>{cue.target || cue.source}</p>
            </div>
            <div className="mq-track-choice">
              {take ? (
                <>
                  <button
                    className="icon"
                    aria-label={
                      (playing ? "暂停" : "试听") +
                      "第 " +
                      (index + 1) +
                      " 段已选配音"
                    }
                    onClick={() => toggle(take)}
                  >
                    {playing ? <Pause size={15} /> : <Play size={15} />}
                  </button>
                  {candidates.length === 1 ? (
                    <span title={take.voice}>{short(take)}</span>
                  ) : (
                    <select
                      aria-label={"第 " + (index + 1) + " 段配音选段"}
                      value={take.id}
                      onChange={(e) => {
                        if (playing) player.current?.pause();
                        choose(cue.key, e.target.value);
                      }}
                    >
                      {candidates.map((t, i) => (
                        <option key={t.id} value={t.id}>
                          录音 {candidates.length - i} · {short(t)}
                        </option>
                      ))}
                    </select>
                  )}
                </>
              ) : approved ? (
                <button
                  className="text-button"
                  aria-label={
                    "第 " +
                    (index + 1) +
                    " 段" +
                    (pending ? "审核录音" : "补充配音")
                  }
                  onClick={() => locate(cue)}
                >
                  {pending ? "审核录音" : "补充配音"} <ArrowRight size={14} />
                </button>
              ) : (
                <span>等待字幕审核</span>
              )}
            </div>
          </div>
        );
      })}
      {pages > 1 && (
        <div className="mq-manifest-pager">
          <button
            aria-label="上一页音轨"
            disabled={current === 0}
            onClick={() => setPage(current - 1)}
          >
            <ChevronLeft size={16} />
          </button>
          <span>
            第 {current + 1} / {pages} 页
          </span>
          <button
            aria-label="下一页音轨"
            disabled={current >= pages - 1}
            onClick={() => setPage(current + 1)}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      )}
    </>
  );
}
