import { useEffect, useRef, useState } from "react";
import { Languages, LoaderCircle } from "lucide-react";
import { Audition, stopAudition } from "./Audition";
import { api, detail, langs, type Cue } from "./api";
import { Modal, Problem } from "./ui";
import { sources, stamp } from "./subtitleFiles";
import "./translate-line.css";

type Props = {
  cue: Cue;
  source: string;
  target: string;
  index: number;
  project?: string;
  mode: string;
  contextual?: boolean;
  disabled?: boolean;
  apply: (text: string) => void;
};
type Suggestion = { text: string; engine: string };
export function TranslateLine({
  cue,
  source,
  target,
  index,
  project,
  mode,
  contextual,
  disabled,
  apply,
}: Props) {
  const language = source.split("-")[0].toLowerCase();
  const [open, show] = useState(false);
  const [pending, wait] = useState(false);
  const [result, set] = useState<Suggestion>();
  const [failure, fail] = useState("");
  const [method, choose] = useState(mode);
  const generation = useRef(0);
  const blocked = disabled || !cue.source.trim() || cue.end <= cue.start;
  const same = !!result && result.text.trim() === cue.target.trim();
  useEffect(() => {
    show(false);
    return () => {
      generation.current++;
    };
  }, [
    cue.key,
    cue.source,
    cue.target,
    cue.speaker,
    cue.start,
    cue.end,
    language,
    target,
    project,
  ]);
  if (!sources.includes(language) || language === target.split("-")[0])
    return null;
  function close() {
    generation.current++;
    show(false);
    wait(false);
    set(undefined);
  }
  async function request(preferred: string) {
    const style = preferred === "auto" ? "fast" : preferred;
    const turn = ++generation.current;
    stopAudition();
    document
      .querySelectorAll<HTMLMediaElement>("video,audio")
      .forEach((el) => el.pause());
    wait(true);
    show(true);
    choose(style);
    fail("");
    try {
      const r = await api<{ segments: Cue[]; provider: string }>(
        "/subtitles/translate",
        "POST",
        {
          source: language,
          target,
          project,
          translation_mode: style,
          segments: [{ ...cue, lang: language, target: "" }],
        },
      );
      if (turn !== generation.current) return;
      const row = r.segments[0];
      if (
        r.segments.length !== 1 ||
        row.key !== cue.key ||
        row.start !== cue.start ||
        row.end !== cue.end ||
        !row.target.trim()
      )
        throw Error("返回的时间码或译文有误，已保留当前版本。");
      set({ text: row.target, engine: r.provider });
    } catch (e) {
      if (turn === generation.current) fail(detail(e));
    } finally {
      if (turn === generation.current) wait(false);
    }
  }
  const label = cue.target.trim() ? "重译" : "翻译";
  const alt = method === "fast" ? "context" : "fast";
  return (
    <>
      <button
        type="button"
        className={
          project ? "rb-translate-one" : "text-button qt-translate-one"
        }
        aria-label={label + "第 " + (index + 1) + " 段"}
        title={label + "本段，对比后选择是否采用"}
        disabled={blocked}
        onClick={() => void request(mode)}
      >
        <Languages size={15} />
        {label}
        {project ? "本段" : ""}
      </button>
      {open && (
        <Modal
          title={
            "第 " +
            (index + 1) +
            " 段 · " +
            langs[language] +
            " → " +
            langs[target]
          }
          onClose={close}
        >
          <div className="mq-compare-line">
            <div>
              <small>
                原文　{stamp(cue.start)} – {stamp(cue.end)}
              </small>
              <p lang={language}>{cue.source}</p>
            </div>
            {cue.target.trim() && (
              <div>
                <small>当前译文</small>
                <p lang={target}>{cue.target}</p>
              </div>
            )}
            <div className="mq-proposal" aria-live="polite" aria-busy={pending}>
              {pending ? (
                <p role="status">
                  <LoaderCircle size={16} className="qt-spin" />
                  正在翻译本段…
                </p>
              ) : result ? (
                <>
                  <div>
                    <strong>{same ? "与当前译文相同" : "候选译文"}</strong>
                    <Audition target={target} text={result.text} />
                  </div>
                  <p lang={target}>{result.text}</p>
                  <small>{result.engine}</small>
                </>
              ) : (
                <small>暂无候选译文</small>
              )}
            </div>
            <Problem text={failure} />
            <small>
              采用后只改这一段，保留角色和时间码。
              {project ? "保存新版本后生效。" : ""}
            </small>
            <div className="actions">
              <button type="button" onClick={close}>
                {pending ? "取消" : "返回"}
              </button>
              {contextual && (
                <button
                  type="button"
                  disabled={pending || blocked}
                  onClick={() => void request(alt)}
                >
                  {alt === "fast" ? "试试快速翻译" : "试试语境翻译"}
                </button>
              )}
              {!contextual && failure && (
                <button
                  type="button"
                  disabled={pending || blocked}
                  onClick={() => void request(mode)}
                >
                  重试
                </button>
              )}
              <button
                type="button"
                className="primary"
                disabled={blocked || pending || !result || same}
                onClick={() => {
                  if (result && !same && !pending && !blocked) {
                    close();
                    apply(result.text);
                  }
                }}
              >
                采用译文
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
