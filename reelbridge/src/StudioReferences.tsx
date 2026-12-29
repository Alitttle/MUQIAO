import { useEffect, useRef, useState } from "react";
import { BookOpen, GitCompareArrows } from "lucide-react";
import {
  api,
  apiRoot,
  detail,
  duration,
  epLabel,
  type Cue,
  type Project,
  type StudioData,
  type Workspace,
} from "./api";
import { Field, Modal, Problem } from "./ui";

type TranslationHit = {
  revision: string;
  episode: string;
  number: number;
  target: string;
};
export function StudioReferences({
  w,
  project,
  data,
  cue,
  editor,
  apply,
}: {
  w: Workspace;
  project: Project;
  data: StudioData;
  cue: Cue;
  editor: boolean;
  apply: (target: string) => void;
}) {
  const [hits, setHits] = useState<TranslationHit[] | null>(null);
  const [searching, setSearching] = useState(false),
    [error, setError] = useState("");
  const [compare, setCompare] = useState(""),
    [comparison, setComparison] = useState<StudioData["revision"]>(null);
  const [compareError, setCompareError] = useState("");
  const request = useRef(0);
  useEffect(
    () => () => {
      request.current++;
    },
    [],
  );
  useEffect(() => {
    setComparison(null);
    setCompareError("");
    if (!compare) return;
    let live = true;
    api<StudioData>("/localizations/" + data.id + "?revision=" + compare)
      .then((d) => {
        if (live) setComparison(d.revision);
      })
      .catch((e) => {
        if (live) setCompareError(detail(e));
      });
    return () => {
      live = false;
    };
  }, [data.id, compare]);
  async function search() {
    const seq = ++request.current;
    setSearching(true);
    setError("");
    setHits(null);
    const needle = cue.source.trim();
    const episodes = new Map(
      w.episodes.filter((e) => e.project === project.id).map((e) => [e.id, e]),
    );
    const localizations = w.localizations.filter(
      (l) => episodes.has(l.episode) && l.locale === data.locale,
    );
    const matches: TranslationHit[] = [];
    try {
      for (let i = 0; i < localizations.length; i += 4) {
        const batch = await Promise.all(
          localizations.slice(i, i + 4).map(async (l) => {
            const current =
              l.id === data.id
                ? data
                : await api<StudioData>("/localizations/" + l.id);
            const rev = current.versions.find(
              (v) => v.review === "approved" && v.id !== data.revision?.id,
            );
            if (!rev) return [];
            const saved =
              current.revision?.id === rev.id
                ? current.revision
                : (
                    await api<StudioData>(
                      "/localizations/" + l.id + "?revision=" + rev.id,
                    )
                  ).revision;
            const targets = new Set(
              saved?.segments
                .filter(
                  (c) =>
                    c.source.trim() === needle &&
                    (c.lang || saved.language) ===
                      (cue.lang || data.episode.source) &&
                    c.target.trim(),
                )
                .map((c) => c.target),
            );
            return [...targets].map((target) => ({
              revision: rev.id,
              episode: epLabel(episodes.get(l.episode)!.number),
              number: rev.number,
              target,
            }));
          }),
        );
        if (seq !== request.current) return;
        matches.push(...batch.flat());
      }
      setHits(matches);
    } catch (e) {
      if (seq === request.current) setError(detail(e));
    } finally {
      if (seq === request.current) setSearching(false);
    }
  }
  const prior = comparison?.segments.find((c) => c.key === cue.key);
  const options = data.versions.filter((v) => v.id !== data.revision?.id);
  return (
    <div className="rb-reference">
      <details>
        <summary>
          <BookOpen size={14} />
          术语与翻译记忆
        </summary>
        <h4>项目术语与用词</h4>
        <p className="preserve">{project.glossary || "项目尚未添加术语。"}</p>
        {project.context && (
          <>
            <h4>剧情语境</h4>
            <p className="preserve">{project.context}</p>
          </>
        )}
        <h4>相同原文的已审译例</h4>
        <p>检索本项目各集同语种最近的其他已审核稿。</p>
        <button
          type="button"
          onClick={() => void search()}
          disabled={!cue.source.trim() || searching}
        >
          {searching ? "正在检索…" : "查找已审核译例"}
        </button>
        <Problem text={error} />
        {hits && !hits.length && (
          <p role="status">未找到相同原文的已审译例。</p>
        )}
        {hits?.map((hit) => (
          <div className="rb-hit" key={hit.revision + hit.target}>
            <small>
              {hit.episode} · V{hit.number}
            </small>
            <p>{hit.target}</p>
            <button disabled={!editor} onClick={() => apply(hit.target)}>
              采用此译文
            </button>
          </div>
        ))}
      </details>
      <details>
        <summary>
          <GitCompareArrows size={14} />
          字幕版本对比
        </summary>
        {options.length ? (
          <Field label="选择对照字幕版本">
            <select
              value={compare}
              onChange={(e) => setCompare(e.target.value)}
            >
              <option value="">选择历史版本</option>
              {options.map((v) => (
                <option key={v.id} value={v.id}>
                  V{v.number} · {v.author}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <p>保存另一版本后可逐段对照。</p>
        )}
        <Problem text={compareError} />
        {compare && !comparison && !compareError && (
          <p role="status">正在读取历史版本…</p>
        )}
        {comparison && (
          <div className="rb-comparison">
            <h4>V{comparison.number} · 同一片段</h4>
            {prior ? (
              <>
                <small>
                  {duration(prior.start)} – {duration(prior.end)} ·{" "}
                  {prior.speaker || "待标注角色"}
                </small>
                <p>{prior.source}</p>
                <p>{prior.target || "尚无译文"}</p>
              </>
            ) : (
              <p>所选版本未包含此片段。</p>
            )}
            <h4>当前编辑稿</h4>
            <p>{cue.target || "尚无译文"}</p>
          </div>
        )}
      </details>
    </div>
  );
}

type Visemes = {
  metadata: {
    duration: number;
    sourceOffset: number;
    frames_per_second: number;
    method: string;
  };
  mouthCues: { start: number; end: number; value: string }[];
};
export function LipStudy({ close }: { close: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [score, setScore] = useState<Visemes | null>(null),
    [error, setError] = useState(""),
    [time, setTime] = useState(0);
  useEffect(() => {
    let live = true;
    api<Visemes>("/examples/lipsync-cues")
      .then((d) => {
        if (live) setScore(d);
      })
      .catch((e) => {
        if (live) setError(detail(e));
      });
    return () => {
      live = false;
    };
  }, []);
  return (
    <Modal title="二维口型实验" onClose={close}>
      <p>
        样片《末班站台》第一集 ·
        墨西哥西语。此处预览离线生成的二维口型与音素时间，当前项目未接入真人镜头口型生成。
      </p>
      <video
        className="rb-lip-video"
        aria-label="二维口型实验预览"
        controls
        playsInline
        preload="metadata"
        src={apiRoot + "/examples/lipsync-demo"}
        ref={video}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onError={() => setError("无法加载实验视频。")}
      />
      <Problem text={error} />
      {score && (
        <>
          <p>
            {score.metadata.method} · {score.metadata.frames_per_second} fps ·
            源片 {score.metadata.sourceOffset} 秒起 · {score.metadata.duration}{" "}
            秒
          </p>
          <div className="rb-visemes" aria-label="实验口型时间轴">
            {score.mouthCues.map((c) => (
              <button
                key={c.start}
                aria-pressed={c.start <= time && time < c.end}
                title={c.start + " – " + c.end + " 秒"}
                aria-label={"口型 " + c.value + "，" + c.start + " 秒"}
                onClick={() => {
                  if (video.current) video.current.currentTime = c.start;
                  setTime(c.start);
                }}
              >
                {c.value}
              </button>
            ))}
          </div>
        </>
      )}
    </Modal>
  );
}
