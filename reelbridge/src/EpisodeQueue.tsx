import { useState } from "react";
import { ArrowRight, FileVideo, Search } from "lucide-react";
import {
  epLabel,
  fileUrl,
  langs,
  type Episode,
  type Loc,
  type Project,
  type Workspace,
} from "./api";
import { nextStep } from "./nextStep";
import type { Navigate } from "./ui";

export const toolDescriptions: Record<string, string> = {
  detection: "按集检查原声语言和识别出的台词。确认后就可以翻译。",
  translation: "按剧集和目标语言选一份字幕，接着上次的进度编辑。",
  human: "选择字幕已通过的剧集，直接录制台词或导入音频，逐段回听。",
  "dub-review": "按剧集和语言试听待审录音，全部通过后再合成。",
  glossary: "为剧中人名和专有名词设定译法，保持每一集的用词一致。",
  voices: "按角色试听和分配声线，后续剧集可以沿用。",
  organization: "查看工作区资料，管理团队成员和权限。",
  "review-history": "查看已审核成片的结论和时间点批注。",
  "quality-reports": "按成片版本查看实际画面尺寸、帧率和编码。",
  prepare: "选一版已通过审核的成片，准备各平台的资料。",
  "publish-history": "核对已经登记的结果和平台链接。",
  audit: "查看近期成员操作、制作任务和审核结果。",
  markets: "查看已启用的语言、目标地区和关联项目数。",
};

export function EpisodeQueue({
  page,
  p,
  w,
  go,
}: {
  page: string;
  p: Project;
  w: Workspace;
  go: Navigate;
}) {
  const [locale, setLocale] = useState(""),
    [query, search] = useState(""),
    [only, setOnly] = useState(false);
  const single = page === "detection",
    review = page === "dub-review",
    voice = review || page === "human";
  const editor = !p.archived && ["Owner", "Editor"].includes(w.user.role);
  const reviewer = !p.archived && ["Owner", "Reviewer"].includes(w.user.role);
  const byEpisode = new Map<string, Map<string, Loc>>();
  for (const l of w.localizations) {
    let files = byEpisode.get(l.episode);
    if (!files) {
      files = new Map();
      byEpisode.set(l.episode, files);
    }
    files.set(l.locale, l);
  }
  const episodes = w.episodes
    .filter((e) => e.project === p.id)
    .sort((a, b) => a.number - b.number);
  const key = query.trim().toLowerCase();
  const usable = (l: Loc, e: Episode) =>
    l.review === "approved" && l.script_language === e.source && !!e.source;
  function needed(l: Loc, e: Episode) {
    if (single) return !e.source;
    if (!voice)
      return (
        !l.latest ||
        !l.complete ||
        l.review === "changes" ||
        l.script_language !== e.source
      );
    if (!usable(l, e)) return false;
    return review ? l.pending_takes > 0 : l.recorded < l.segments;
  }
  const groups = episodes.flatMap((ep) => {
    if (
      key &&
      ![ep.title, epLabel(ep.number), ep.filename]
        .join(" ")
        .toLowerCase()
        .includes(key)
    )
      return [];
    const list = byEpisode.get(ep.id);
    const tracks = p.locales.flatMap((m) => {
      const l = list?.get(m);
      return l && (!locale || locale === m) && (!only || needed(l, ep))
        ? [l]
        : [];
    });
    return tracks.length
      ? [{ ep, tracks: single ? tracks.slice(0, 1) : tracks }]
      : [];
  });
  function describe(ep: Episode, l: Loc) {
    const step = nextStep(w, ep, l),
      route = "studio/" + l.id + "/";
    if (ep.state !== "ready")
      return { text: step.progress, link: step.route, label: step.label };
    if (single)
      return {
        text: ep.source
          ? (langs[ep.source] || ep.source) + " · 已确认"
          : ep.transcript_count
            ? "已识别 " + ep.transcript_count + " 句 · 待确认"
            : "未确认原声",
        link: route + "text/detection",
        label: editor ? "查看识别与确认" : "查看识别结果",
      };
    if (!voice)
      return {
        text: l.latest
          ? "V" + l.version + " · " + l.segments + " 句 · " + step.progress
          : step.progress,
        link: route + "text/translation",
        label: editor ? "编辑翻译" : "查看字幕",
      };
    if (!usable(l, ep))
      return {
        text: !l.latest
          ? "等待字幕"
          : l.review === "changes"
            ? "字幕需修改"
            : "等待字幕审核",
        link: route + "text",
        label: !l.latest
          ? editor
            ? "准备字幕"
            : "查看字幕"
          : reviewer
            ? "检查字幕"
            : "查看字幕",
      };
    const text =
      l.approved_takes +
      " / " +
      l.segments +
      " 段已审 · " +
      (review ? l.pending_takes + " 条待审" : l.recorded + " 段有录音");
    if (review && !l.recorded)
      return {
        text: "字幕已通过 · 暂无录音",
        link: route + "voice",
        label: editor ? "去配音" : "查看配音",
      };
    return {
      text,
      link: route + "voice/" + page,
      label: review
        ? reviewer && l.pending_takes > 0
          ? "审核录音"
          : "试听录音"
        : editor
          ? "录音与试听"
          : "试听录音",
    };
  }
  if (!episodes.length)
    return (
      <div className="tool-callout">
        <p>
          {p.archived
            ? "该归档项目没有剧集。"
            : editor
              ? "添加第一集原片，随后可在这里选择版本。"
              : "编辑上传剧集后，这里会显示可查看的版本。"}
        </p>
        <button onClick={() => go("projects")}>打开项目工作台</button>
      </div>
    );
  const filterLabel = single
    ? "只看待确认"
    : review
      ? "只看待审录音"
      : voice
        ? "只看待录音"
        : "只看待翻译";
  return (
    <div className="episode-queue">
      <div className="queue-filters">
        <label className="queue-query">
          <Search size={16} />
          <input
            type="search"
            aria-label="搜索剧集或文件名"
            placeholder="集数、标题或文件名"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        {!single && (
          <select
            aria-label="筛选目标语言"
            value={locale}
            onChange={(e) => setLocale(e.target.value)}
          >
            <option value="">全部语言</option>
            {p.locales.map((l) => (
              <option key={l} value={l}>
                {langs[l] || l}
              </option>
            ))}
          </select>
        )}
        <label className="check">
          <input
            type="checkbox"
            checked={only}
            onChange={(e) => setOnly(e.target.checked)}
          />
          {filterLabel}
        </label>
        <small role="status">
          {groups.length} 集
          {single
            ? ""
            : " · " +
              groups.reduce((n, g) => g.tracks.length + n, 0) +
              " 个版本"}
        </small>
      </div>
      {!groups.length && (
        <div className="tool-callout">
          <p>
            {query || locale
              ? "没有匹配的剧集或语言。"
              : review
                ? "暂无待审核的录音。先通过字幕审核，再生成或导入配音。"
                : voice
                  ? "没有符合条件的版本。通过字幕审核后才能开始录音。"
                  : "当前项目没有待处理的版本。"}
          </p>
          <button
            onClick={() => {
              setOnly(false);
              search("");
              setLocale("");
            }}
          >
            查看全部剧集
          </button>
        </div>
      )}
      {groups.map(({ ep, tracks }) => (
        <article key={ep.id} className="queue-episode">
          <header>
            {ep.poster || ep.sample ? (
              <img
                loading="lazy"
                src={ep.poster ? fileUrl(ep.poster) : "/station.jpg"}
                alt=""
              />
            ) : (
              <FileVideo size={22} />
            )}
            <span>
              <small>{epLabel(ep.number)}</small>
              <strong>{ep.title}</strong>
            </span>
          </header>
          <div>
            {tracks.map((l) => {
              const row = describe(ep, l);
              return (
                <button
                  className="queue-track"
                  key={l.id}
                  onClick={() => go(row.link)}
                >
                  {!single && <strong>{langs[l.locale] || l.locale}</strong>}
                  <span>{row.text}</span>
                  <span>
                    {row.label}
                    <ArrowRight size={15} />
                  </span>
                </button>
              );
            })}
          </div>
        </article>
      ))}
    </div>
  );
}
