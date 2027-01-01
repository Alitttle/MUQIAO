import {
  kinds,
  langs,
  lipProgress,
  type Episode,
  type Loc,
  type Workspace,
} from "./api";

export type NextStep = {
  label: string;
  hint: string;
  route: string;
  stage: number;
  progress: string;
};
export const phases = ["导入原片", "翻译字幕", "角色配音", "成片审核", "交付"];
export function nextStep(w: Workspace, ep: Episode, loc: Loc): NextStep {
  const editor = "/" + loc.id + "/",
    text = "studio" + editor + "text",
    voice = "studio" + editor + "voice",
    make = "studio" + editor + "make";
  const language = langs[loc.locale] || loc.locale;
  const project = w.projects.find((p) => p.id === ep.project);
  const review = ["Owner", "Reviewer"].includes(w.user.role);
  const edit = ["Owner", "Editor"].includes(w.user.role);
  const film = w.media.find(
    (m) => m.loc === loc.id && m.revision === loc.latest,
  );
  const pending = w.jobs.find(
    (j) =>
      j.episode === ep.id &&
      (j.loc === loc.id || j.kind === "inspect" || j.kind === "asr") &&
      ["running", "queued"].includes(j.state),
  );
  const audio =
    (loc.approved_takes || 0) + " / " + loc.segments + " 段配音已审";
  const card = (
    label: string,
    hint: string,
    route: string,
    stage: number,
    progress: string,
  ) => ({ label, hint, route, stage, progress });
  if (project?.archived)
    return card(
      "查看项目",
      "项目已归档，恢复后可继续制作。",
      "projects",
      0,
      "已归档",
    );
  if (ep.state === "failed")
    return card(
      "查看任务",
      "原片检测未完成，请检查素材或重试。",
      "tasks",
      0,
      "检测失败",
    );
  if (pending) {
    if (pending.kind === "render") {
      return card(
        "查看制作进度",
        lipProgress(pending) ||
          (pending.state === "queued"
            ? "正在等待合成。"
            : "正在写入画面、字幕和音轨。"),
        make,
        3,
        pending.state === "queued"
          ? "成片排队中"
          : pending.lip_sync
            ? "正在同步口型"
            : "成片合成中",
      );
    }
    const stage =
      pending.kind === "inspect" ? 0 : pending.kind === "tts" ? 2 : 1;
    return card(
      "查看制作进度",
      "可以先处理其他剧集，任务在本机继续。",
      pending.kind === "tts" ? voice : text,
      stage,
      (kinds[pending.kind] || pending.kind) +
        (pending.state === "queued" ? "排队中" : "进行中"),
    );
  }
  if (ep.state !== "ready")
    return card(
      "查看检测进度",
      "正在读取画面、音轨和视频时长。",
      text,
      0,
      "检测中",
    );
  if (!ep.source)
    return ep.transcript_count
      ? card(
          "确认原声语言",
          "识别出 " +
            ep.transcript_count +
            " 句对白。核对原声后可直接翻译成" +
            language +
            "。",
          text,
          1,
          "等待确认",
        )
      : card(
          "准备原文",
          "识别对白，或确认原声后导入字幕文件。",
          text,
          1,
          "等待原文",
        );
  if (!loc.latest)
    return card(
      "打开字幕编辑器",
      ep.transcript_count
        ? "已转录 " +
            ep.transcript_count +
            " 句对白，下一步翻译成" +
            language +
            "。"
        : "可以转录原声，也可以自己导入 SRT 或 VTT。",
      text,
      1,
      ep.transcript_count ? "等待翻译" : "等待原文",
    );
  if (loc.script_language !== ep.source)
    return card(
      "核对原声语言",
      "原片语言有变动，请核对字幕再制作。",
      text,
      1,
      "需核对原文",
    );
  if (film?.review === "approved")
    return card(
      "下载交付文件",
      "成片已通过，可下载视频和配套字幕。",
      "delivery/" + film.id,
      4,
      "可交付",
    );
  if (film?.review === "pending")
    return card(
      review ? "审核成片" : "查看成片",
      "核对画面、字幕和配音后，由审核员确认。",
      "review/" + film.id,
      3,
      "待审核",
    );
  if (film)
    return card(
      "查看修改意见",
      "根据审核意见修改并重新合成。",
      "review/" + film.id,
      3,
      "需返工",
    );
  if (loc.review === "approved") {
    if (loc.segments && loc.approved_takes === loc.segments)
      return card(
        edit ? "合成成片" : "查看音轨",
        loc.pending_takes
          ? "每段已有可用录音。还有 " + loc.pending_takes + " 条备选录音待审。"
          : "已审完全部配音，可以合成审核片。",
        make,
        2,
        audio,
      );
    if (loc.pending_takes && review)
      return card(
        "试听并审核",
        loc.pending_takes + " 条录音待审。每段至少需要一条已通过的录音。",
        voice + "/dub-review",
        2,
        audio,
      );
    if (loc.recorded)
      return card(
        edit ? "继续配音" : "查看配音",
        loc.pending_takes
          ? "还有 " + loc.pending_takes + " 条录音待审核。"
          : "还有 " + (loc.segments - loc.recorded) + " 段需要配音。",
        voice,
        2,
        audio,
      );
    return card(
      edit ? "开始配音" : "查看配音",
      edit
        ? "字幕已通过。可按角色生成配音，或录制真人配音。"
        : "字幕已通过，等待编辑制作配音。",
      voice,
      2,
      "待配音",
    );
  }
  return card(
    "打开字幕编辑器",
    loc.review === "changes"
      ? "查看退回意见，修改后保存新版本。"
      : loc.complete
        ? "对照画面校对 " + loc.segments + " 句译文，审核后可配音。"
        : "补齐译文并检查时间码。",
    text,
    1,
    loc.review === "changes" ? "字幕需修改" : loc.stage,
  );
}
