import { useState } from "react";
import {
  api,
  detail,
  epLabel,
  states,
  time,
  type Workspace,
  type Project,
} from "./api";
import {
  Badge,
  Empty,
  Field,
  Problem,
  Title,
  type Navigate,
  type Notify,
} from "./ui";
import { navItems } from "./WorkspaceNav";

type Props = {
  page: string;
  w: Workspace;
  selected: string;
  choose: (id: string) => void;
  go: Navigate;
  refresh: () => Promise<void>;
  notify: Notify;
};
export const toolRoutes = new Set([
  "detection",
  "translation",
  "human",
  "dub-review",
  "glossary",
  "voices",
  "review-history",
  "quality-reports",
  "publish-history",
  "prepare",
  "markets",
  "audit",
  "organization",
]);
function References({
  p,
  voices,
  canEdit,
  refresh,
  notify,
}: {
  p: Project;
  voices: boolean;
  canEdit: boolean;
  refresh: () => Promise<void>;
  notify: Notify;
}) {
  const [value, set] = useState(
    voices
      ? Object.entries(p.voices)
          .map(([k, v]) => k + " = " + v)
          .join("\n")
      : p.glossary,
  );
  const [busy, wait] = useState(false),
    [error, fail] = useState("");
  return (
    <form
      className="form"
      onSubmit={async (e) => {
        e.preventDefault();
        wait(true);
        fail("");
        try {
          const entries: Record<string, string> = Object.create(null);
          if (voices)
            for (const line of value.split("\n").filter((l) => l.trim())) {
              const m = /^(.+?)\s*=\s*([AB])\s*$/.exec(line);
              if (!m || !m[1].trim() || m[1].trim() in entries)
                throw Error("每行填写唯一的角色名及声线，例如 林夏 = A。");
              entries[m[1].trim()] = m[2];
            }
          await api(
            "/projects/" + p.id + "/references",
            "PATCH",
            voices ? { voices: entries } : { glossary: value },
          );
          await refresh();
          notify("项目参考已保存。");
        } catch (e) {
          fail(detail(e));
        } finally {
          wait(false);
        }
      }}
    >
      <Field
        label={voices ? "角色与声线（每行 角色 = A 或 B）" : "术语与地区译法"}
      >
        <textarea
          rows={8}
          value={value}
          maxLength={6000}
          readOnly={!canEdit}
          onChange={(e) => set(e.target.value)}
        />
      </Field>
      <Problem text={error} />
      {canEdit && (
        <div>
          <button className="primary" disabled={busy}>
            保存到项目
          </button>
        </div>
      )}
    </form>
  );
}
export function WorkspaceTools({
  page,
  w,
  selected,
  choose,
  go,
  refresh,
  notify,
}: Props) {
  const [saving, setSaving] = useState(false);
  const p = w.projects.find((p) => p.id === selected);
  const scope = [
    "detection",
    "translation",
    "human",
    "dub-review",
    "glossary",
    "voices",
  ].includes(page);
  const locs = w.localizations.filter((l) =>
    w.episodes.some((e) => e.id === l.episode && e.project === p?.id),
  );
  const history = w.media.filter(
    (m) => page === "quality-reports" || m.review !== "pending",
  );
  const posts = w.publications.filter((s) =>
    page === "prepare"
      ? ["ready", "manual"].includes(s.status)
      : !["ready", "manual"].includes(s.status),
  );
  return (
    <>
      <Title
        title={navItems.find((n) => n.key === page)?.label ?? "工作区"}
        sub={w.organization}
      />
      <section className="rb-card mq-dash-card">
        {scope && (
          <>
            <div className="project-picker">
              <label>
                当前项目{" "}
                <select
                  value={selected}
                  onChange={(e) => choose(e.target.value)}
                >
                  {w.projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {!p ? (
              <>
                <Empty>创建项目并上传剧集后即可开始制作。</Empty>
                <button onClick={() => go("projects")}>进入项目</button>
              </>
            ) : page === "voices" || page === "glossary" ? (
              <References
                key={p.id + page}
                p={p}
                voices={page === "voices"}
                canEdit={
                  !p.archived && ["Owner", "Editor"].includes(w.user.role)
                }
                refresh={refresh}
                notify={notify}
              />
            ) : (
              <>
                {(page === "detection"
                  ? w.episodes.filter((e) => e.project === p.id)
                  : locs
                ).map((item) => {
                  const ep =
                    "episode" in item
                      ? w.episodes.find((e) => e.id === item.episode)
                      : item;
                  const loc =
                    "locale" in item
                      ? item
                      : locs.find((l) => l.episode === item.id);
                  if (!ep || !loc) return null;
                  return (
                    <div className="mq-dash-row" key={item.id}>
                      <span>
                        <strong>
                          {epLabel(ep.number)} · {ep.title}
                        </strong>
                        <small>
                          {page === "detection"
                            ? ep.source || "尚未确认源语言"
                            : w.markets[loc.locale] + " · " + loc.stage}
                        </small>
                      </span>
                      <button
                        onClick={() =>
                          go(
                            "studio/" +
                              loc.id +
                              "/" +
                              (["human", "dub-review"].includes(page)
                                ? "voice"
                                : "text") +
                              "/" +
                              page,
                          )
                        }
                      >
                        {
                          {
                            detection: "查看识别与确认",
                            translation: "编辑翻译",
                            human: "导入与试听",
                            "dub-review": "审核录音",
                          }[page]
                        }
                      </button>
                    </div>
                  );
                })}
                {!locs.length && <Empty>请先上传剧集并选择目标语言。</Empty>}
              </>
            )}
          </>
        )}
        {page === "organization" && (
          <>
            <h2>{w.organization}</h2>
            {w.user.role === "Owner" && (
              <form
                className="mq-inline-form"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const name = new FormData(e.currentTarget).get("name");
                  setSaving(true);
                  try {
                    await api("/organization", "PATCH", { name });
                    await refresh();
                    notify("组织名称已保存。");
                  } catch (error) {
                    notify(detail(error));
                  } finally {
                    setSaving(false);
                  }
                }}
              >
                <Field label="组织名称">
                  <input
                    name="name"
                    required
                    maxLength={120}
                    defaultValue={w.organization}
                  />
                </Field>
                <button disabled={saving}>保存名称</button>
              </form>
            )}
            <p>
              当前成员 · {w.user.name}（{w.user.role}）
            </p>
            <button onClick={() => go("settings")}>管理成员与角色</button>
          </>
        )}
        {page === "markets" &&
          Object.entries(w.markets).map(([l, m]) => (
            <div key={l} className="mq-dash-row">
              <strong>{m}</strong>
              <span lang="en">{l}</span>
              <span>
                {w.projects.filter((p) => p.locales.includes(l)).length} 个项目
              </span>
            </div>
          ))}
        {page === "audit" &&
          (w.audit.length ? (
            w.audit.map((e) => (
              <div key={e.id} className="mq-dash-row">
                <span>
                  <strong>{e.action}</strong>
                  <small>
                    {e.actor} · {e.note || e.resource}
                  </small>
                </span>
                <small>{time(e.created)}</small>
              </div>
            ))
          ) : (
            <Empty>尚无组织操作记录。</Empty>
          ))}
        {["review-history", "quality-reports"].includes(page) &&
          (history.length ? (
            history.map((m) => {
              const l = w.localizations.find((l) => l.id === m.loc),
                ep = w.episodes.find((e) => e.id === l?.episode),
                qc = m.manifest.qc;
              return (
                <div className="mq-dash-row" key={m.id}>
                  <span>
                    <strong>
                      {ep?.title} · V{m.number} · {l?.locale}
                    </strong>
                    <small>
                      {page === "quality-reports"
                        ? [
                            qc.width + " × " + qc.height,
                            qc.video_codec,
                            qc.fps + " fps",
                          ]
                            .filter(Boolean)
                            .join(" · ")
                        : m.comment || states[m.review]}
                    </small>
                  </span>
                  <Badge value={m.review} />
                  <button onClick={() => go("review/" + m.id)}>查看版本</button>
                </div>
              );
            })
          ) : (
            <Empty>
              {page === "quality-reports"
                ? "生成成片后可查看其实测规格。"
                : "暂无已完成的审核。"}
            </Empty>
          ))}
        {["publish-history", "prepare"].includes(page) && (
          <>
            {page === "prepare" && (
              <button className="primary" onClick={() => go("publish/new")}>
                准备发布稿件
              </button>
            )}
            {posts.length ? (
              posts.map((s) => (
                <div key={s.id} className="mq-dash-row">
                  <span>
                    <strong>{s.title}</strong>
                    <small>
                      {s.platform} · {s.account}
                    </small>
                  </span>
                  <Badge value={s.status} />
                  {s.url && (
                    <a href={s.url} target="_blank" rel="noreferrer">
                      打开回执
                    </a>
                  )}
                </div>
              ))
            ) : (
              <Empty>暂无相应的发布记录。</Empty>
            )}
          </>
        )}
      </section>
    </>
  );
}
