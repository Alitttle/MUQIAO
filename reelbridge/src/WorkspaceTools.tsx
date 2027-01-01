import { useState, useEffect, useCallback, useRef } from "react";
import { ReferenceFields, checkGlossary, getVoices } from "./ReferenceFields";
import {
  api,
  ApiError,
  detail,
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
import { EpisodeQueue, toolDescriptions } from "./EpisodeQueue";
import { ProductionPath } from "./ProductionPath";
import { publishingData } from "./DistributionData";
import { roleNames } from "./roles";
import { navItems } from "./WorkspaceNav";

type Props = {
  page: string;
  w: Workspace;
  selected: string;
  onDirty: (v: boolean) => void;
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
  onDirty,
  voices,
  canEdit,
  refresh,
  notify,
}: {
  p: Project;
  onDirty: (v: boolean) => void;
  voices: boolean;
  canEdit: boolean;
  refresh: () => Promise<void>;
  notify: Notify;
}) {
  const current = voices
    ? Object.entries(p.voices)
        .map(([k, v]) => k + " = " + v)
        .join("\n")
    : p.glossary;
  const [base, baseline] = useState(current);
  const [value, set] = useState(current);
  const [reset, remount] = useState(0);
  const editing = value !== base;
  const changed = current !== base && value !== current;
  function restore() {
    set(current);
    baseline(current);
    remount((n) => n + 1);
    fail("");
  }
  useEffect(() => {
    onDirty(editing);
    return () => onDirty(false);
  }, [editing, onDirty]);
  const [busy, wait] = useState(false),
    [error, fail] = useState("");
  useEffect(() => {
    if (!busy && !editing && changed) restore();
  }, [busy, editing, changed, current]);
  return (
    <form
      className="form mq-ref-panel"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy || changed) return;
        wait(true);
        fail("");
        try {
          const entries = voices ? getVoices(value) : {};
          if (!voices) checkGlossary(value);
          await api(
            "/projects/" + p.id + "/references",
            "PATCH",
            voices
              ? { voices: entries, previous: { voices: getVoices(base) } }
              : { glossary: value, previous: { glossary: base } },
          );
          await refresh();
          const normalized = voices
            ? Object.entries(entries)
                .map(([k, v]) => k + " = " + v)
                .join("\n")
            : value;
          set(normalized);
          baseline(normalized);
          notify(
            voices
              ? "角色声线已保存，将用于下次配音。"
              : "译法已保存，将用于下次翻译。",
          );
        } catch (e) {
          if (e instanceof ApiError && e.status === 409)
            await refresh().catch(() => {});
          fail(detail(e));
        } finally {
          wait(false);
        }
      }}
    >
      <ReferenceFields
        key={reset}
        value={value}
        change={(v) => {
          set(v);
          fail("");
        }}
        voice={voices}
        markets={p.locales}
        disabled={!canEdit || busy}
      />
      {!canEdit && (
        <small>
          {p.archived
            ? "恢复项目后可修改设置。"
            : "仅项目所有者或编辑可修改设置。"}
        </small>
      )}
      {changed && editing && (
        <div className="mq-merge" role="status">
          <strong>其他窗口更新了项目设置</strong>
          <p>下方是当前项目保存的内容。你上方的输入仍然保留。</p>
          <pre>{current || "目前没有设置"}</pre>
          <div className="actions">
            <button
              disabled={busy}
              type="button"
              onClick={() => {
                if (confirm("确定放弃当前输入，采用最新设置吗？")) restore();
              }}
            >
              采用最新设置
            </button>
            <button
              disabled={busy}
              type="button"
              onClick={() => {
                baseline(current);
                fail("");
              }}
            >
              继续编辑我的版本
            </button>
          </div>
        </div>
      )}
      <div data-notice-slot />
      <Problem text={error} />
      {canEdit && (
        <div>
          <button className="primary" disabled={busy || changed}>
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
  onDirty,
  choose,
  go,
  refresh,
  notify,
}: Props) {
  const [saving, setSaving] = useState(false);
  const p = w.projects.find((p) => p.id === selected);
  const editing = useRef(false);
  const mark = useCallback(
    (value: boolean) => {
      editing.current = value;
      onDirty(value);
    },
    [onDirty],
  );
  const scope = [
    "detection",
    "translation",
    "human",
    "dub-review",
    "glossary",
    "voices",
  ].includes(page);
  const canPublish = ["Owner", "Publisher"].includes(w.user.role);
  const ready = page === "prepare" ? publishingData(w).approved : [];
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
        sub={toolDescriptions[page] || w.organization}
      />
      <section className="rb-card mq-dash-card">
        {scope && (
          <>
            {!!p && (
              <div className="project-picker">
                <label>
                  当前项目{" "}
                  <select
                    value={selected}
                    onChange={(e) => {
                      if (
                        !editing.current ||
                        confirm("切换项目会放弃未保存的设置，确定继续吗？")
                      )
                        choose(e.target.value);
                    }}
                  >
                    {w.projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            {!p ? (
              <div className="tool-callout">
                <p>请先创建项目或导入第一集。</p>
                {["Owner", "Editor"].includes(w.user.role) ? (
                  <button onClick={() => go("start")}>从视频开始</button>
                ) : (
                  <button onClick={() => go("projects")}>查看项目</button>
                )}
              </div>
            ) : page === "voices" || page === "glossary" ? (
              <References
                key={p.id + page}
                onDirty={mark}
                p={p}
                voices={page === "voices"}
                canEdit={
                  !p.archived && ["Owner", "Editor"].includes(w.user.role)
                }
                refresh={refresh}
                notify={notify}
              />
            ) : (
              <EpisodeQueue key={p.id} p={p} w={w} page={page} go={go} />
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
              当前成员 · {w.user.name}（{roleNames[w.user.role] || w.user.role}
              ）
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
            <ProductionPath
              w={w}
              go={go}
              goal={page === "quality-reports" ? "report" : "history"}
            />
          ))}
        {["publish-history", "prepare"].includes(page) && (
          <>
            {page === "prepare" &&
              (ready.length ? (
                <div className="prep-list">
                  <h2>可用于发布的版本</h2>
                  {ready.map((v) => (
                    <div key={v.media.id} className="mq-dash-row">
                      <span>
                        <strong>{v.episode.title}</strong>
                        <small>{v.label}</small>
                      </span>
                      <button onClick={() => go("delivery/" + v.media.id)}>
                        交付文件
                      </button>
                      {canPublish && (
                        <button
                          className="primary"
                          onClick={() => go("publish/new/" + v.media.id)}
                        >
                          准备发布稿件
                        </button>
                      )}
                    </div>
                  ))}
                  {!canPublish && (
                    <p className="muted">发行员和负责人可准备发布稿件。</p>
                  )}
                </div>
              ) : (
                <ProductionPath w={w} go={go} goal="publish" />
              ))}
            {page === "prepare" && !!posts.length && <h2>已准备的稿件</h2>}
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
            ) : page === "prepare" ? null : (
              <div className="tool-callout">
                <p>登记平台发布结果后，这里会留下作品链接和回执。</p>
                <button onClick={() => go("publish")}>查看发布任务</button>
              </div>
            )}
          </>
        )}
      </section>
    </>
  );
}
