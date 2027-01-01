import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { api, detail, type Workspace } from "./api";
import { Problem, type Navigate } from "./ui";

// Signed-in workspaces never gain new material just by following a link.
export function SampleIntro({
  w,
  go,
  choose,
  refresh,
}: {
  w: Workspace;
  go: Navigate;
  choose: (id: string) => void;
  refresh: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false),
    [error, fail] = useState("");
  const editor = ["Owner", "Editor"].includes(w.user.role);
  const current = w.episodes.find(
    (e) => e.sample && e.filename === w.sample_edition,
  );
  const archived =
    current && w.projects.find((p) => p.id === current.project)?.archived;
  async function add() {
    if (busy) return;
    setBusy(true);
    fail("");
    try {
      const { project } = await api<{ project: string }>(
        "/samples/current",
        "POST",
      );
      choose(project);
      await refresh();
    } catch (e) {
      fail(detail(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="sample-intro">
      <img src="/platform-night.webp" alt="雨夜，林夏在站台等车" />
      <div>
        <h1>用《末班站台》体验制作</h1>
        <p>
          {archived
            ? "这部样片已归档，恢复后可继续制作。"
            : editor
              ? "添加独立的三集样片，先从第一集的日语字幕开始。已有项目和旧版样片都会保留。"
              : "请联系项目所有者或编辑添加体验样片。"}
        </p>
        <Problem text={error} />
        <div className="actions">
          {archived ? (
            <button
              onClick={() => {
                choose(current!.project);
                go("projects");
              }}
            >
              前往项目管理
            </button>
          ) : (
            editor &&
            w.sample_edition && (
              <button className="primary" disabled={busy} onClick={add}>
                {busy ? "添加中…" : "添加样片并开始"}
                <ArrowRight size={15} />
              </button>
            )
          )}
          {editor && (
            <button onClick={() => go("convert/try")}>只试译字幕</button>
          )}
        </div>
      </div>
    </section>
  );
}
