import { useState } from "react";
import {
  Clock3,
  MoveHorizontal,
  Scissors,
  Combine,
  Minus,
  Plus,
  MapPin,
} from "lucide-react";
import { type Cue } from "./api";
import { Field, Modal, Problem } from "./ui";
import {
  preciseTime,
  seconds,
  milliseconds,
  splitText,
  mergeProblem,
  mergedCue,
  timeProblem,
} from "./cueTiming";
import "./cue-timing.css";

const modes = [
  ["trim", "起止时间", Clock3],
  ["shift", "整体平移", MoveHorizontal],
  ["split", "拆分台词", Scissors],
  ["merge", "合并台词", Combine],
] as const;
type Mode = (typeof modes)[number][0];
type Half = { source: string; target: string };
type Props = {
  cues: Cue[];
  index: number;
  total: number;
  source: string;
  position: number;
  disabled: boolean;
  close: () => void;
  apply: (lines: Cue[], label: string) => void;
};

function SecondsInput({
  label,
  value,
  change,
  position,
}: {
  label: string;
  value: string;
  change: (next: string) => void;
  position?: number;
}) {
  const ms = milliseconds(value);
  return (
    <div className="mq-seconds">
      <label className="field">
        <span>{label}</span>
        <input
          type="number"
          step=".001"
          inputMode="decimal"
          value={value}
          onChange={(e) => change(e.currentTarget.value)}
        />
      </label>
      <div>
        {[-100, 100].map((delta) => (
          <button
            type="button"
            key={delta}
            title={(delta < 0 ? "减去" : "加上") + " 0.1 秒"}
            aria-label={label + (delta < 0 ? "减去" : "加上") + " 0.1 秒"}
            disabled={!Number.isFinite(ms)}
            onClick={() => change(seconds(ms + delta))}
          >
            {delta < 0 ? <Minus size={13} /> : <Plus size={13} />}0.1
          </button>
        ))}
        {position !== undefined && (
          <button
            type="button"
            className="text-button"
            aria-label={label + "用播放位置"}
            onClick={() => change(seconds(position))}
          >
            <MapPin size={13} />
            用播放位置
          </button>
        )}
      </div>
    </div>
  );
}

export function TimingTools({
  cues,
  index,
  total,
  source,
  position,
  disabled,
  apply,
  close,
}: Props) {
  const cue = cues[index],
    next = cues[index + 1];
  const [mode, choose] = useState<Mode>("trim");
  const [start, setStart] = useState(seconds(cue.start)),
    [end, setEnd] = useState(seconds(cue.end));
  const [offset, setOffset] = useState("0");
  const [cut, setCut] = useState(
    seconds(
      cue.start < position && position < cue.end
        ? position
        : Math.round((cue.start + cue.end) / 2),
    ),
  );
  const [edited, setEdited] = useState<Half[] | null>(null);
  const first = cues[0],
    last = cues.at(-1)!;
  const low = cues[index - 1]?.end ?? 0,
    high = next?.start ?? total;
  const a = milliseconds(start),
    b = milliseconds(end),
    delta = milliseconds(offset),
    point = milliseconds(cut);
  const ratio = (point - cue.start) / (cue.end - cue.start);
  const halves = () => {
    const original = splitText(cue.source, ratio),
      translated = splitText(cue.target, ratio);
    return original.map((source, i) => ({ source, target: translated[i] }));
  };
  const pieces =
    edited ??
    (mode === "split" && Number.isFinite(ratio)
      ? halves()
      : [
          { source: "", target: "" },
          { source: "", target: "" },
        ]);
  const merged = next && mode === "merge" ? mergedCue(cue, next) : null;
  function validate() {
    if (disabled) return "当前稿暂时无法修改，请等任务完成后再试。";
    switch (mode) {
      case "trim":
        return timeProblem(a, b, low, high);
      case "shift":
        if (!Number.isFinite(delta)) return "请填写秒数，最多保留三位小数。";
        if (first.start + delta < 0)
          return "首段会早于片头。最多可提前 " + seconds(first.start) + " 秒。";
        if (last.end + delta > total)
          return (
            "末段会超出片尾。最多可推迟 " + seconds(total - last.end) + " 秒。"
          );
        return "";
      case "merge":
        return mergeProblem(cue, next, source);
      case "split":
        if (cues.length >= 500)
          return "本集已有 500 段。请先合并或移除不需要的片段。";
        if (!Number.isFinite(point) || point <= cue.start || point >= cue.end)
          return "拆分点需要在本段开始和结束之间。";
        if (pieces.some((p) => !p.source.trim()))
          return "请给前后两段都填上原文。";
        if (cue.target.trim() && pieces.some((p) => !p.target.trim()))
          return "请保留前后两段的译文，避免漏译。";
        return "";
    }
  }
  const issue = validate();
  const changed =
    mode === "trim"
      ? a !== cue.start || b !== cue.end
      : mode !== "shift" || delta !== 0;
  const action = {
    trim: "应用时间",
    shift: "平移 " + cues.length + " 段",
    split: "拆成两段",
    merge: "合并为一段",
  }[mode];
  function submit() {
    if (issue || !changed) return;
    const list = cues.slice();
    switch (mode) {
      case "trim":
        list[index] = { ...cue, start: a, end: b };
        apply(list, "调整起止时间");
        break;
      case "shift":
        apply(
          cues.map((c) => ({
            ...c,
            start: c.start + delta,
            end: c.end + delta,
          })),
          "整体平移",
        );
        break;
      case "split":
        list.splice(
          index,
          1,
          { ...cue, ...pieces[0], end: point },
          { ...cue, ...pieces[1], key: crypto.randomUUID(), start: point },
        );
        apply(list, "拆分台词");
        break;
      case "merge":
        if (!merged) return;
        list.splice(index, 2, merged);
        apply(list, "合并台词");
        break;
    }
  }
  return (
    <Modal title="校时与剪辑" onClose={close}>
      <div className="mq-timing-dialog">
        <div className="mq-timing-meta">
          <span>
            第 {index + 1} 段 · {cue.speaker || "未设角色"}
          </span>
          <span>
            播放位置 <b>{preciseTime(position)}</b>
          </span>
        </div>
        <div role="group" aria-label="剪辑方式" className="mq-timing-modes">
          {modes.map(([id, title, Icon]) => (
            <button
              key={id}
              aria-pressed={mode === id}
              onClick={() => choose(id)}
            >
              <Icon size={15} />
              {title}
            </button>
          ))}
        </div>
        {mode === "trim" && (
          <>
            <div className="mq-timing-inputs">
              <SecondsInput
                label="开始（秒）"
                position={position}
                value={start}
                change={setStart}
              />
              <SecondsInput
                label="结束（秒）"
                position={position}
                value={end}
                change={setEnd}
              />
            </div>
            <div className="mq-timing-readout">
              <span>
                可用区间　{preciseTime(low)} – {preciseTime(high)}
              </span>
              {!issue && <b>时长 {seconds(b - a)} 秒</b>}
            </div>
          </>
        )}
        {mode === "shift" && (
          <>
            <p>
              原声和字幕对不上时，可同时调整全部 {cues.length}{" "}
              段。负数让字幕提前，正数让字幕推迟。
            </p>
            <SecondsInput
              label="平移量（秒）"
              value={offset}
              change={setOffset}
            />
            <div className="mq-shift-presets">
              <button onClick={() => setOffset(seconds(position - cue.start))}>
                让第 {index + 1} 段从播放位置开始
              </button>
              <button onClick={() => setOffset("0")}>归零</button>
            </div>
            {!issue && (
              <div className="mq-timing-readout">
                <span>
                  首段开始 <b>{preciseTime(first.start + delta)}</b>
                </span>
                <span>
                  末段结束 <b>{preciseTime(last.end + delta)}</b>
                </span>
              </div>
            )}
          </>
        )}
        {mode === "split" && (
          <>
            <div className="mq-cut-meta">
              <SecondsInput
                label="拆分点（秒）"
                position={position}
                value={cut}
                change={setCut}
              />
              <span>
                {preciseTime(cue.start)} – {preciseTime(cue.end)}
              </span>
            </div>
            <p>
              核对两段文字后再拆分。角色和原文语言会保留。
              {edited && (
                <button
                  className="text-button"
                  onClick={() => {
                    if (
                      confirm("根据拆分点重新分配文字？本次手动调整将被替换。")
                    )
                      setEdited(null);
                  }}
                >
                  重新分配文字
                </button>
              )}
            </p>
            <div className="mq-timing-inputs">
              {pieces.map((piece, i) => (
                <div className="mq-cut-piece" key={i}>
                  {(["source", "target"] as const).map((field) => (
                    <Field
                      key={field}
                      label={
                        (i === 0 ? "前段" : "后段") +
                        (field === "source" ? "原文" : "译文")
                      }
                    >
                      <textarea
                        rows={2}
                        value={piece[field]}
                        maxLength={1000}
                        onChange={(e) =>
                          setEdited(
                            pieces.map((p, j) =>
                              i === j ? { ...p, [field]: e.target.value } : p,
                            ),
                          )
                        }
                      />
                    </Field>
                  ))}
                </div>
              ))}
            </div>
          </>
        )}
        {mode === "merge" && merged && (
          <>
            <p>
              把第 {index + 1} 段与第 {index + 2} 段合成一句，保留两段之间的{" "}
              {seconds(next.start - cue.end)} 秒间隔。合并后的字幕会持续显示。
            </p>
            <div className="mq-merged-text">
              <b>
                {preciseTime(cue.start)} – {preciseTime(merged.end)}
              </b>
              <div>{merged.source}</div>
              {merged.target && <div>{merged.target}</div>}
            </div>
          </>
        )}
        {issue ? (
          <Problem text={issue} />
        ) : (
          <small>先应用到编辑稿，保存新版本前可以撤销。</small>
        )}
        <div className="actions">
          <button onClick={close}>取消</button>
          <button
            className="primary"
            disabled={!!issue || !changed}
            onClick={submit}
          >
            {action}
          </button>
        </div>
      </div>
    </Modal>
  );
}
