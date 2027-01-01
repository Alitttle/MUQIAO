import { HeroMotion } from "./HeroMotion";
import { useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  Clapperboard,
  Film,
  FolderOpen,
  Languages,
  Search,
  Upload,
  X,
} from "lucide-react";
import {
  duration,
  epLabel,
  fileUrl,
  langs,
  type Workspace,
  type Project,
  type Loc,
  type Episode,
} from "./api";
import { Empty, type Navigate } from "./ui";
import { nextStep } from "./nextStep";
import { preference } from "./preferences";
import { videoTypes } from "./StartVideo";
import { splitSelection } from "./PairedSubtitles";

type Props = {
  w: Workspace;
  go: Navigate;
  selected: string;
  choose: (id: string) => void;
};
type Cut = { ep: Episode; loc: Loc };

function ordered(w: Workspace, selected: string) {
  return [...w.projects]
    .filter((p) => !p.archived)
    .sort(
      (a, b) =>
        Number(b.id === selected) - Number(a.id === selected) ||
        b.created - a.created,
    );
}
function cuts(w: Workspace, project: Project) {
  const byId = new Map(
    w.episodes.filter((e) => e.project === project.id).map((e) => [e.id, e]),
  );
  const last = preference("mq-last-" + project.id);
  return w.localizations
    .flatMap((loc) => {
      const ep = byId.get(loc.episode);
      return ep ? [{ ep, loc }] : [];
    })
    .sort(
      (a, b) =>
        Number(b.loc.id === last) - Number(a.loc.id === last) ||
        a.ep.number - b.ep.number ||
        (a.ep.sample
          ? Number(b.loc.locale === "ja-JP") - Number(a.loc.locale === "ja-JP")
          : 0) ||
        project.locales.indexOf(a.loc.locale) -
          project.locales.indexOf(b.loc.locale),
    );
}

function Resume({
  w,
  go,
  choose,
  project,
  cut,
}: { project: Project; cut?: Cut } & Omit<Props, "selected">) {
  const step = cut && nextStep(w, cut.ep, cut.loc);
  const edit = ["Owner", "Editor"].includes(w.user.role);
  const work = !!step && !!cut;
  const label = !work
    ? edit
      ? "上传剧集"
      : "查看项目"
    : step.stage === 4
      ? "下载成片"
      : step.stage === 3
        ? "查看成片"
        : step.stage === 2
          ? "继续配音"
          : step.stage === 0
            ? "查看进度"
            : !cut.loc.latest
              ? "继续制作"
              : "校对字幕";
  return (
    <button
      type="button"
      className="desk-resume"
      onClick={() => {
        choose(project.id);
        go(
          cut ? "produce/" + cut.loc.id : edit ? "projects/upload" : "projects",
        );
      }}
    >
      <span className="desk-thumb">
        {cut?.ep.poster ? (
          <img src={fileUrl(cut.ep.poster)} alt="" />
        ) : (
          <Film size={24} />
        )}
      </span>
      <span className="desk-cut">
        <strong>
          {project.name}
          {cut && cut.ep.title !== project.name ? " · " + cut.ep.title : ""}
        </strong>
        <small>
          {work
            ? [
                cut.ep.sample && "样片",
                epLabel(cut.ep.number),
                duration(cut.ep.meta.duration),
                langs[cut.loc.locale],
                step.progress,
              ]
                .filter(Boolean)
                .join("　")
            : "还没有可制作的剧集"}
        </small>
      </span>
      <span className="desk-resume-action">
        {label}
        <ArrowRight size={16} />
      </span>
    </button>
  );
}

export function Dashboard({
  w,
  go,
  selected,
  choose,
  onFile,
}: Props & { onFile: (file: File, subtitle?: File) => void }) {
  const [over, setOver] = useState(false),
    [warning, setWarning] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const projects = ordered(w, selected);
  const current = projects[0],
    cut = current && cuts(w, current)[0];
  const canEdit = ["Owner", "Editor"].includes(w.user.role);
  const pending = w.media.filter((m) => m.review === "pending").length;
  const working = (w.job_counts.queued || 0) + (w.job_counts.running || 0);
  function pick(files: FileList | null) {
    if (!files?.length || !canEdit) return;
    try {
      const { video, subtitle } = splitSelection(files);
      setWarning("");
      if (video) onFile(video, subtitle);
      else if (subtitle) onFile(subtitle);
    } catch (e) {
      setWarning(e instanceof Error ? e.message : "无法读取所选文件。");
    }
  }
  return (
    <div className="desk">
      <section
        className={"desk-stage" + (over ? " is-over" : "")}
        onDragOver={(e) => {
          e.preventDefault();
          if (canEdit) setOver(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node))
            setOver(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          pick(e.dataTransfer.files);
        }}
      >
        <HeroMotion className="desk-art" />
        <div className="desk-begin">
          <h1>{canEdit ? "AI 短剧出海本地化" : "短剧审核与交付"}</h1>
          <p>
            {canEdit
              ? w.lip_sync?.available
                ? "导入短剧，校对字幕，试听配音并同步口型。"
                : "导入短剧，校对字幕、试听配音，再下载成片。"
              : pending
                ? "有 " + pending + " 个版本等待审核。"
                : "查看团队制作的多语言版本。"}
          </p>
          {canEdit ? (
            <>
              <input
                type="file"
                className="sr-only"
                ref={input}
                accept={videoTypes + ",.srt,.vtt"}
                multiple
                aria-label="选择字幕或视频"
                onChange={(e) => {
                  pick(e.target.files);
                  e.target.value = "";
                }}
              />
              <div className="desk-begin-actions">
                <button
                  className="desk-drop"
                  onClick={() => input.current?.click()}
                >
                  <Upload size={18} /> 导入视频
                </button>
                <button onClick={() => go("convert")}>
                  <Languages size={19} /> 只翻译字幕
                </button>
              </div>
              <small>
                {over ? "松开即可导入" : "可将视频和配套字幕一起拖到这里"}
              </small>
            </>
          ) : (
            <div className="desk-begin-actions">
              <button onClick={() => go("review")}>
                成片审核 <ArrowRight size={16} />
              </button>
              <button onClick={() => go("delivery")}>下载成片</button>
            </div>
          )}
        </div>
        {canEdit && (
          <button onClick={() => go("sample")} className="desk-play">
            <Clapperboard size={17} />
            用样片体验
            <ArrowUpRight size={15} />
          </button>
        )}
      </section>
      {warning && <p role="alert">{warning}</p>}
      <section className="desk-continue">
        <div className="desk-section">
          <h2>{current ? "继续制作" : "我的项目"}</h2>
          <button className="text-button" onClick={() => go("library")}>
            全部项目 <ChevronRight size={15} />
          </button>
        </div>
        {current ? (
          <Resume w={w} choose={choose} go={go} project={current} cut={cut} />
        ) : (
          <p>导入后，最近制作的剧集会显示在这里。</p>
        )}
        {working > 0 && (
          <button className="text-button" onClick={() => go("tasks")}>
            {working} 项任务正在处理，查看进度 <ArrowRight size={14} />
          </button>
        )}
      </section>
      {canEdit && (
        <div className="desk-lesson">
          <span>只想试试字幕翻译？</span>
          <button
            className="text-button desk-trial"
            onClick={() => go("convert/try")}
          >
            用西语样例一键译日语 <ArrowRight size={15} />
          </button>
        </div>
      )}
    </div>
  );
}

export function Library({ w, go, selected, choose }: Props) {
  const [query, setQuery] = useState(""),
    [chosen, pick] = useState(""),
    [locale, filter] = useState("");
  const all = ordered(w, selected);
  const list = all.filter((p) => !chosen || p.id === chosen);
  const match = (text: string) =>
    text.toLowerCase().includes(query.trim().toLowerCase());
  const edit = ["Owner", "Editor"].includes(w.user.role);
  return (
    <div className="short-library">
      <div className="desk-section">
        <h1>我的项目</h1>
        <div className="actions">
          <button onClick={() => go("projects")}>
            <FolderOpen size={17} />
            项目管理
          </button>
          {edit && (
            <button className="primary" onClick={() => go("start")}>
              <Upload size={16} /> 导入视频
            </button>
          )}
        </div>
      </div>
      <div className="desk-lookup">
        <label>
          <Search size={17} />
          <input
            type="search"
            placeholder="搜索项目或剧集"
            aria-label="搜索项目或剧集"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <select
          aria-label="选择项目"
          value={chosen}
          onChange={(e) => pick(e.target.value)}
        >
          <option value="">全部项目</option>
          {all.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <select
          aria-label="筛选目标语言"
          value={locale}
          onChange={(e) => filter(e.target.value)}
        >
          <option value="">全部语言</option>
          {Object.keys(w.markets).map((l) => (
            <option key={l} value={l}>
              {langs[l]}
            </option>
          ))}
        </select>
      </div>
      <div className="desk-results">
        {list.map((project) => {
          const allCuts = cuts(w, project);
          const matches = allCuts.filter(
            ({ ep, loc }) =>
              (!locale || loc.locale === locale) &&
              match(
                [
                  ep.title,
                  ep.filename,
                  project.name,
                  langs[loc.locale],
                  "第" + ep.number + "集",
                ].join(" "),
              ),
          );
          if (!allCuts.length && !locale && match(project.name))
            return (
              <Resume
                key={project.id}
                project={project}
                w={w}
                go={go}
                choose={choose}
              />
            );
          if (!matches.length) return null;
          return (
            <section key={project.id}>
              <Resume
                project={project}
                cut={matches[0]}
                w={w}
                go={go}
                choose={choose}
              />
              <div className="desk-versions">
                {matches.length > 1 && (
                  <details open={!!query || !!chosen || !!locale}>
                    <summary>其他剧集与语言（{matches.length - 1}）</summary>
                    {matches.slice(1).map((cut) => (
                      <Resume
                        key={cut.loc.id}
                        project={project}
                        cut={cut}
                        w={w}
                        go={go}
                        choose={choose}
                      />
                    ))}
                  </details>
                )}
                <button
                  className="text-button"
                  onClick={() => {
                    choose(project.id);
                    go("projects");
                  }}
                >
                  管理项目 <ChevronRight size={15} />
                </button>
              </div>
            </section>
          );
        })}
        <div className="desk-missing">
          <Empty>
            {all.length ? "没有找到匹配的剧集。" : "暂时没有制作中的项目。"}
          </Empty>
          {(query || locale || chosen) && (
            <button
              onClick={() => {
                setQuery("");
                pick("");
                filter("");
              }}
            >
              <X size={15} />
              清除筛选
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
