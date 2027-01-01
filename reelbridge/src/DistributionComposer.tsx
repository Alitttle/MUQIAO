import { useEffect, useState, type FormEvent } from "react";
import { Clapperboard, Plus, X } from "lucide-react";
import { api, detail, epLabel, fileUrl, type Workspace } from "./api";
import { Field, Modal, Problem, useAction, type Notify } from "./ui";
import {
  platformNames,
  seconds,
  technicalLabel,
  type ApprovedVersion,
} from "./DistributionData";

type Variant = {
  media: string;
  platform: string;
  account: string;
  title: string;
  description: string;
  tags: string;
  cover: string;
  schedule: string;
};
type Props = {
  w: Workspace;
  approved: ApprovedVersion[];
  date: string;
  initialMedia?: string;
  onDirty: (v: boolean) => void;
  close: () => void;
  refresh: () => Promise<void>;
  notify: Notify;
};
const layout: Record<string, { kind: string; description: string }> = {
  TikTok: { kind: "短视频", description: "视频说明" },
  YouTube: { kind: "视频详情", description: "视频描述" },
  Instagram: { kind: "Reels", description: "帖子说明" },
  Facebook: { kind: "视频动态", description: "动态正文" },
  LinkedIn: { kind: "专业动态", description: "动态正文" },
};
function ChannelPreview({
  variant,
  version,
}: {
  variant: Variant;
  version: ApprovedVersion;
}) {
  const { platform, account, title, description, tags, cover } = variant;
  const image = cover || version.episode.poster;
  const copy = (
    <div className="dp-preview-copy">
      <b>{title.trim() || version.episode.title}</b>
      {description && <p>{description}</p>}
      {tags && <small>{tags}</small>}
    </div>
  );
  const media = image ? (
    <img src={fileUrl(image)} alt={cover ? "所选发布封面" : "剧集预览海报"} />
  ) : (
    <Clapperboard size={32} />
  );
  const social = ["Facebook", "LinkedIn"].includes(platform);
  return (
    <aside
      className={"dp-preview dp-" + platform.toLowerCase()}
      aria-label="渠道预览"
    >
      <div className="dp-preview-label">
        渠道预览{" "}
        <span>
          {platform} · {layout[platform].kind}
        </span>
      </div>
      <div className="dp-preview-inner">
        <header>{account || "发布账号"}</header>
        {social && copy}
        <div className="dp-preview-media">
          {media}
          {platform === "TikTok" && copy}
        </div>
        {!social && platform !== "TikTok" && copy}
      </div>
      <small>
        {version.market} · {version.loc.locale} · V{version.media.number} ·{" "}
        {technicalLabel(version.media)}
      </small>
    </aside>
  );
}
export function DistributionComposer({
  w,
  approved,
  date,
  initialMedia,
  onDirty,
  close,
  refresh,
  notify,
}: Props) {
  function suggestedTitle(id: string) {
    const v = approved.find((item) => item.media.id === id);
    return v
      ? (
          v.project.name +
          " · " +
          epLabel(v.episode.number) +
          " " +
          v.episode.title
        ).slice(0, 180)
      : "";
  }
  const fresh = (media: string, platform: string): Variant => ({
    media,
    platform,
    account: "",
    title: suggestedTitle(media),
    description: "",
    tags: "",
    cover: "",
    schedule: date ? date + "T09:00" : "",
  });
  const [drafts, setDrafts] = useState<Variant[]>(() => [
    fresh(initialMedia || approved[0]?.media.id || "", platformNames[0]),
  ]);
  const [active, setActive] = useState(0),
    [error, setError] = useState("");
  const { run, pending } = useAction(refresh, notify);
  const [initial] = useState(() => JSON.stringify(drafts));
  const dirty = JSON.stringify(drafts) !== initial;
  useEffect(() => {
    onDirty(dirty || pending);
    return () => onDirty(false);
  }, [dirty, pending, onDirty]);
  const draft = drafts[active],
    selected = approved.find((v) => v.media.id === draft.media);
  function change(updates: Partial<Variant>) {
    setDrafts((list) =>
      list.map((d, i) => (i === active ? { ...d, ...updates } : d)),
    );
    setError("");
  }
  function addVariant() {
    const platform =
      platformNames.find((p) => !drafts.some((d) => d.platform === p)) ??
      draft.platform;
    setDrafts([...drafts, { ...draft, platform, account: "" }]);
    setActive(drafts.length);
    setError("");
  }
  function removeVariant() {
    if (!window.confirm("移除当前平台稿件？本次编辑的其他平台稿件会保留。"))
      return;
    setDrafts(drafts.filter((_, i) => i !== active));
    setActive(Math.max(0, active - 1));
    setError("");
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    for (const [i, d] of drafts.entries()) {
      if (
        !d.account.trim() ||
        !d.title.trim() ||
        !approved.some((v) => v.media.id === d.media)
      ) {
        setActive(i);
        setError("请为该平台稿件选择已审核成片，并填写发布账号和作品标题。");
        return;
      }
    }
    const variants = drafts.map(({ schedule, cover, ...v }) => ({
      ...v,
      cover: cover || null,
      scheduled_at: seconds(schedule),
    }));
    const ok = await run(
      async () => {
        try {
          if (variants.length === 1)
            await api("/publications", "POST", variants[0]);
          else await api("/publication-batches", "POST", { variants });
        } catch (e) {
          setError(detail(e));
          throw e;
        }
      },
      "已建立 " + variants.length + " 条人工发布任务。",
    );
    if (ok) close();
  }
  const first = approved.find((v) => v.media.id === drafts[0].media);
  const options =
    drafts.length > 1 && first
      ? approved.filter((v) => v.episode.id === first.episode.id)
      : approved;
  return (
    <Modal
      title="准备人工发布"
      onClose={() => {
        if (
          !pending &&
          (!dirty || window.confirm("稿件尚未保存，确定放弃本次编辑吗？"))
        )
          close();
      }}
    >
      <div className="dp-composer">
        <div className="dp-variant-strip">
          {drafts.map((v, i) => (
            <button
              type="button"
              aria-pressed={i === active}
              key={i}
              onClick={() => setActive(i)}
            >
              {v.platform} · {i + 1}
            </button>
          ))}
          {drafts.length < 20 && (
            <button type="button" onClick={addVariant}>
              <Plus size={14} />
              添加平台稿
            </button>
          )}
        </div>
        <form className="dp-composer-layout form" onSubmit={submit}>
          <div className="dp-fields">
            <Field label="已审核成片">
              <select
                name="media"
                value={draft.media}
                required
                onChange={(e) =>
                  change({
                    media: e.target.value,
                    cover: "",
                    title:
                      draft.title === suggestedTitle(draft.media) ||
                      !draft.title
                        ? suggestedTitle(e.target.value)
                        : draft.title,
                  })
                }
              >
                {options.map((v) => (
                  <option key={v.media.id} value={v.media.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </Field>
            <div className="form-pair">
              <Field label="平台">
                <select
                  name="platform"
                  value={draft.platform}
                  onChange={(e) =>
                    change({ platform: e.target.value, account: "" })
                  }
                >
                  {platformNames.map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </Field>
              <Field label="发布账号">
                <input
                  name="account"
                  list="dp-registered-accounts"
                  required
                  maxLength={120}
                  value={draft.account}
                  onChange={(e) => change({ account: e.target.value })}
                />
              </Field>
            </div>
            <datalist id="dp-registered-accounts">
              {w.channels
                .filter((c) => c.platform === draft.platform)
                .map((c) => (
                  <option key={c.id} value={c.account} />
                ))}
            </datalist>
            <Field label="作品标题">
              <input
                name="title"
                required
                maxLength={180}
                value={draft.title}
                onChange={(e) => change({ title: e.target.value })}
              />
            </Field>
            <Field label={"描述 · " + layout[draft.platform].description}>
              <textarea
                name="description"
                rows={3}
                maxLength={4000}
                value={draft.description}
                onChange={(e) => change({ description: e.target.value })}
              />
            </Field>
            <Field label="标签">
              <input
                name="tags"
                placeholder="#短剧"
                maxLength={500}
                value={draft.tags}
                onChange={(e) => change({ tags: e.target.value })}
              />
            </Field>
            <div className="form-pair">
              <Field label="发布封面（可选）">
                <select
                  name="cover"
                  value={draft.cover}
                  onChange={(e) => change({ cover: e.target.value })}
                >
                  <option value="">不附封面</option>
                  {w.episodes
                    .filter(
                      (ep) => ep.project === selected?.project.id && ep.poster,
                    )
                    .map((ep) => (
                      <option key={ep.id} value={ep.poster!}>
                        {epLabel(ep.number)} · {ep.title}
                      </option>
                    ))}
                </select>
              </Field>
              <Field label="计划发布时间（本地时间）">
                <input
                  name="schedule"
                  type="datetime-local"
                  value={draft.schedule}
                  onChange={(e) => change({ schedule: e.target.value })}
                />
              </Field>
            </div>
            {drafts.length > 1 && (
              <button
                type="button"
                className="dp-remove"
                onClick={removeVariant}
              >
                <X size={14} />
                移除此平台稿
              </button>
            )}
          </div>
          {selected && <ChannelPreview variant={draft} version={selected} />}
          <div className="dp-composer-footer">
            <Problem text={error} />
            <small>
              保存后会创建本机任务。到期时，请到平台手动发布，再回来登记回执。
            </small>
            <button className="primary" disabled={pending || !selected}>
              保存发布资料
            </button>
          </div>
        </form>
      </div>
    </Modal>
  );
}
