import { epLabel, type Master, type Post, type Workspace } from "./api";

export const platformUrls: Record<string, string> = {
  TikTok: "https://www.tiktok.com/tiktokstudio/upload",
  YouTube: "https://studio.youtube.com/",
  Facebook: "https://www.facebook.com/",
  Instagram: "https://www.instagram.com/",
  LinkedIn: "https://www.linkedin.com/feed/",
};
export const platformNames = Object.keys(platformUrls);

export function publishingData(w: Workspace) {
  const projects = new Map(w.projects.map((p) => [p.id, p]));
  const locales = new Map(w.localizations.map((l) => [l.id, l]));
  const episodes = new Map(w.episodes.map((e) => [e.id, e]));
  const versions = w.media.map((media) => {
    const loc = locales.get(media.loc)!;
    const episode = episodes.get(loc.episode)!;
    const project = projects.get(episode.project)!;
    const market = w.markets[loc.locale] ?? loc.locale;
    const label = [
      project.name,
      epLabel(episode.number) + " " + episode.title,
      market + " · " + loc.locale,
      "V" + media.number,
    ].join(" / ");
    return { media, loc, episode, project, market, label };
  });
  const byMedia = new Map(versions.map((v) => [v.media.id, v]));
  const rows = w.publications.map((post) => ({
    post,
    ...byMedia.get(post.media)!,
  }));
  return {
    rows,
    approved: versions.filter(
      (v) => v.media.review === "approved" && !v.project.archived,
    ),
  };
}
export type DistributionData = ReturnType<typeof publishingData>;
export type PublishingRow = DistributionData["rows"][number];
export type ApprovedVersion = DistributionData["approved"][number];
export function localDay(date: Date) {
  const pad = (x: number) => String(x).padStart(2, "0");
  return [
    String(date.getFullYear()).padStart(4, "0"),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
  ].join("-");
}
export function localInput(sec: number | null) {
  if (sec === null) return "";
  const date = new Date(sec * 1000);
  return (
    localDay(date) +
    "T" +
    String(date.getHours()).padStart(2, "0") +
    ":" +
    String(date.getMinutes()).padStart(2, "0")
  );
}
export const seconds = (value: string) =>
  value ? Math.floor(new Date(value).getTime() / 1000) : null;
export const scheduledDate = (post: Post) =>
  post.scheduled_at ? new Date(post.scheduled_at * 1000) : null;
export const technicalLabel = (m: Master) =>
  [
    m.manifest.qc.width && m.manifest.qc.height
      ? m.manifest.qc.width + "×" + m.manifest.qc.height
      : "",
    m.manifest.qc.duration
      ? Math.round(m.manifest.qc.duration / 1000) + " 秒"
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
