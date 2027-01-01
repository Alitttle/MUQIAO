import { ArrowRight, Clapperboard } from "lucide-react";
import { epLabel, fileUrl, langs, type Workspace } from "./api";
import { nextStep } from "./nextStep";
import type { Navigate } from "./ui";

import { preference } from "./preferences";
const copy = {
  tasks: [
    "还没有制作任务",
    "导入视频或开始翻译后，可以在这里查看进度、重试失败的任务。",
  ],
  review: ["还没有待审成片", "完成字幕和配音审核后，合成的版本会出现在这里。"],
  delivery: [
    "还没有可交付的版本",
    "成片通过审核后，可以一并下载视频、字幕和配音台本。",
  ],
  publish: [
    "先准备一版审核通过的成片",
    "选择已通过的版本，填写平台、账号和发布资料，再安排日期。",
  ],
  report: ["还没有质量报告", "合成后可以查看视频尺寸、帧率和音频编码。"],
  history: ["还没有审核记录", "审核完成后，可以按版本查看结论和修改意见。"],
};
export function ProductionPath({
  w,
  go,
  goal,
}: {
  w: Workspace;
  go: Navigate;
  goal: keyof typeof copy;
}) {
  const [title, description] = copy[goal];
  const editor = ["Owner", "Editor"].includes(w.user.role);
  const selected = preference("reel-project");
  const projects = new Map(
    w.projects.filter((p) => !p.archived).map((p) => [p.id, p]),
  );
  const episodes = new Map(
    w.episodes.filter((e) => projects.has(e.project)).map((e) => [e.id, e]),
  );
  const recent = selected ? preference("mq-last-" + selected) : null;
  const priority = (a: { stage: number; project: string; id: string }) =>
    a.stage * 10 + Number(a.project === selected) * 2 + Number(a.id === recent);
  const best = w.localizations
    .flatMap((loc) => {
      const ep = episodes.get(loc.episode);
      if (!ep) return [];
      const step = nextStep(w, ep, loc);
      return [
        {
          loc,
          ep,
          step,
          score: priority({
            stage: step.stage,
            project: ep.project,
            id: loc.id,
          }),
        },
      ];
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        (projects.get(b.ep.project)?.created ?? 0) -
          (projects.get(a.ep.project)?.created ?? 0) ||
        a.ep.number - b.ep.number ||
        (projects.get(a.ep.project)?.locales.indexOf(a.loc.locale) || 0) -
          (projects.get(b.ep.project)?.locales.indexOf(b.loc.locale) || 0),
    )[0];
  const hasProjects = projects.size > 0;
  const ep = best?.ep;
  const step = best?.step;
  const poster = ep?.sample
    ? "/platform-night.webp"
    : ep?.poster
      ? fileUrl(ep.poster)
      : "";
  const action =
    step ||
    (editor
      ? hasProjects
        ? { route: "projects", label: "去上传剧集" }
        : { route: "start", label: "从视频开始" }
      : { route: "projects", label: "查看项目" });
  return (
    <div className="production-path">
      {poster ? (
        <img src={poster} alt="" />
      ) : (
        <div className="path-placeholder">
          <Clapperboard size={30} aria-hidden="true" />
        </div>
      )}
      <div className="path-body">
        <h2>{title}</h2>
        <p>{description}</p>
        {best && step && ep && (
          <div className="path-next">
            <strong>
              {projects.get(ep.project)?.name} · {epLabel(ep.number)} {ep.title}{" "}
              · {langs[best.loc.locale]}
            </strong>
            <span>
              {step.progress}　{step.hint}
            </span>
          </div>
        )}
        <div className="actions">
          <button className="primary" onClick={() => go(action.route)}>
            {action.label}
            <ArrowRight size={15} />
          </button>
          {step && <button onClick={() => go("projects")}>查看其他剧集</button>}
        </div>
      </div>
    </div>
  );
}
