import { preference } from "./preferences";
import { useState } from "react";
import {
  api,
  detail,
  duration,
  epLabel,
  langs,
  type Cue,
  type Workspace,
} from "./api";
import { Field, Modal, Problem } from "./ui";
import { SourceLanguage } from "./SourceLanguage";

type Props = {
  w: Workspace;
  cues: Cue[];
  source: string;
  target: string;
  preferredEpisode?: string;
  start: () => void;
  close: () => void;
  saved: (loc: string, version: number) => void;
};

export function SaveTranslation({
  w,
  cues,
  source,
  target,
  close,
  start,
  preferredEpisode,
  saved,
}: Props) {
  const projects = w.projects.filter(
    (p) =>
      !p.archived &&
      w.episodes.some((ep) => ep.project === p.id && ep.state === "ready"),
  );
  const preferred = w.episodes.find(
    (ep) => ep.id === preferredEpisode && ep.state === "ready",
  );
  const previous = preferred?.project ?? preference("reel-project");
  const [project, setProject] = useState(
    projects.find((p) => p.id === previous)?.id ?? projects[0]?.id ?? "",
  );
  const [selected, setSelected] = useState(preferred?.id ?? ""),
    [language, setLanguage] = useState("");
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const episodes = w.episodes.filter(
    (ep) => ep.project === project && ep.state === "ready",
  );
  const episode = episodes.find((ep) => ep.id === selected) ?? episodes[0];
  const loc = w.localizations.find(
    (l) => l.episode === episode?.id && l.locale === target,
  );
  const original = episode?.source || language;
  const invalid = cues.findIndex(
    (c, i) =>
      c.end > (episode?.meta.duration ?? 0) ||
      (i > 0 && c.start < cues[i - 1].end),
  );
  const blocked =
    invalid >= 0
      ? "第 " +
        (invalid + 1) +
        " 段超出剧集时长或与前一段重叠。请选择匹配的视频，或先调整原文件时间码。"
      : "";
  function change(id: string) {
    setSelected(id);
    setError("");
    setLanguage("");
  }
  async function submit() {
    if (busy || !episode || blocked || !original) return;
    try {
      setBusy(true);
      setError("");
      const result = await api<{ loc: string; number: number }>(
        "/episodes/" + episode.id + "/subtitles/" + target,
        "POST",
        {
          base: loc?.latest ?? null,
          source,
          original_language: original,
          segments: cues,
        },
      );
      saved(result.loc, result.number);
    } catch (e) {
      setError(detail(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title="保存到剧集"
      onClose={() => {
        if (!busy) close();
      }}
    >
      {episode ? (
        <div className="form">
          <Field label="选择项目">
            <select
              disabled={busy}
              value={project}
              onChange={(e) => {
                setProject(e.target.value);
                change("");
              }}
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="选择剧集">
            <select
              disabled={busy}
              value={episode.id}
              onChange={(e) => change(e.target.value)}
            >
              {episodes.map((e) => (
                <option key={e.id} value={e.id}>
                  {epLabel(e.number)} · {e.title} · {duration(e.meta.duration)}
                </option>
              ))}
            </select>
          </Field>
          {!episode.source && (
            <Field label="请确认视频原声语言">
              <SourceLanguage
                value={language}
                disabled={busy}
                onChange={setLanguage}
              />
            </Field>
          )}
          <div className="qt-confirm">
            <strong>
              {langs[source]} → {langs[target]} · {cues.length} 段
            </strong>
            <p>
              {loc
                ? "将新建字幕 V" + (loc.version + 1) + "，保留所有旧稿。"
                : "将为此项目添加" +
                  w.markets[target] +
                  "市场，保存为本集字幕 V1。"}
            </p>
            <p>原文、译文和时间码一起保存。进入工作台后，请核对角色和画面。</p>
          </div>
          <Problem text={error || blocked} />
          <div className="actions">
            <button
              disabled={busy || !original || !!blocked}
              className="primary"
              onClick={submit}
            >
              {busy ? "正在保存…" : "保存并打开编辑器"}
            </button>
            {!preferred && (
              <button disabled={busy} onClick={start}>
                导入新视频
              </button>
            )}
            <button disabled={busy} onClick={close}>
              取消
            </button>
          </div>
        </div>
      ) : (
        <div className="form">
          <p>
            还没有可用的剧集。导入对应视频后，可以把这份译稿和原时间码一起保存。
          </p>
          <button className="primary" onClick={start}>
            带着译稿导入视频
          </button>
          <button onClick={close}>返回字幕快译</button>
        </div>
      )}
    </Modal>
  );
}
