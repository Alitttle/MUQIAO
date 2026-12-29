import { useEffect, useState } from "react";
import {
  api,
  detail,
  fileUrl,
  upload,
  type Person,
  type Project,
  type Workspace,
} from "./api";
import { Empty, Field, Loading, Problem } from "./ui";

const categories = {
  audio: "音频",
  subtitle: "字幕文件",
  script: "剧本",
  character: "角色资料",
};
type Kind = keyof typeof categories;
const formats = {
  audio: ".wav,.mp3,.m4a",
  subtitle: ".srt,.vtt",
  script: ".txt,.md",
  character: ".txt,.md,.jpg,.jpeg,.png",
};
type Material = {
  id: string;
  name: string;
  kind: Kind;
  mime: string;
  size: number;
  series: string;
  version: number;
  meta: { preview?: string; duration?: number };
};
type Data = {
  members: Person[];
  team: { member: string; responsibility: string }[];
  files: Material[];
};
export function ProjectResources({
  p,
  w,
  team = false,
}: {
  p: Project;
  w: Workspace;
  team?: boolean;
}) {
  const [data, setData] = useState<Data | null>(null),
    [error, setError] = useState(""),
    [tick, reload] = useState(0),
    [busy, setBusy] = useState(false);
  const [kind, setKind] = useState<Kind>("script"),
    [previous, setPrevious] = useState(""),
    [uploadKey, reset] = useState(0);
  const url = "/projects/" + p.id;
  useEffect(() => {
    let alive = true;
    setError("");
    api<Data>(url + "/resources")
      .then((x) => {
        if (alive) setData(x);
      })
      .catch((e) => {
        if (alive) setError(detail(e));
      });
    return () => {
      alive = false;
    };
  }, [url, tick]);
  const canEdit =
    !p.archived &&
    (team
      ? w.user.role === "Owner"
      : ["Owner", "Editor"].includes(w.user.role));
  async function save(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
      reload((v) => v + 1);
      reset((v) => v + 1);
      setPrevious("");
    } catch (e) {
      setError(detail(e));
    } finally {
      setBusy(false);
    }
  }
  const latest =
    data?.files.filter(
      (f) =>
        !data.files.some((x) => x.series === f.series && x.version > f.version),
    ) ?? [];
  return (
    <section className="rb-card mq-dash-card mq-resources">
      <h2>{team ? "项目成员与制作职责" : "项目素材库"}</h2>
      <Problem text={error} />
      {!data &&
        (error ? (
          <button onClick={() => reload((v) => v + 1)}>重新加载</button>
        ) : (
          <Loading />
        ))}
      {data &&
        (team ? (
          <>
            <p className="muted">
              按项目分配制作职责，组织角色控制数据访问与审核权限。
            </p>
            {data.team.length ? (
              data.team.map((a) => (
                <div className="mq-dash-row" key={a.member}>
                  <strong>
                    {data.members.find((m) => m.id === a.member)?.name}
                  </strong>
                  <span>{a.responsibility}</span>
                  {canEdit && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        save(() => api(url + "/team/" + a.member, "DELETE"))
                      }
                    >
                      移除
                    </button>
                  )}
                </div>
              ))
            ) : (
              <Empty>尚未分配项目成员。</Empty>
            )}
            {canEdit && (
              <form
                className="mq-inline-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  const fields = Object.fromEntries(
                    new FormData(e.currentTarget),
                  );
                  void save(() => api(url + "/team", "PUT", fields));
                }}
              >
                <Field label="组织成员">
                  <select name="member">
                    {data.members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} · {m.role}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="项目职责">
                  <select name="responsibility">
                    {["制片", "译审", "配音", "合成", "发行"].map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </Field>
                <button disabled={busy}>保存分工</button>
              </form>
            )}
          </>
        ) : (
          <>
            <p className="muted">
              上传配音参考、字幕、剧本和角色资料。每次替换保留独立版本。
            </p>
            {canEdit && (
              <form
                key={uploadKey}
                className="mq-inline-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  void save(() => upload(url + "/resources", f));
                }}
              >
                <Field label="素材类别">
                  <select
                    name="kind"
                    value={kind}
                    onChange={(e) => {
                      setKind(e.target.value as Kind);
                      setPrevious("");
                    }}
                  >
                    {Object.entries(categories).map(([k, v]) => (
                      <option value={k} key={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="保存位置">
                  <select
                    name="previous"
                    value={previous}
                    onChange={(e) => setPrevious(e.target.value)}
                  >
                    <option value="">作为新素材</option>
                    {latest
                      .filter((f) => f.kind === kind)
                      .map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name} · V{f.version + 1}
                        </option>
                      ))}
                  </select>
                </Field>
                <Field label="选择文件">
                  <input
                    key={kind}
                    name="file"
                    type="file"
                    accept={formats[kind]}
                    required
                  />
                </Field>
                <button className="primary" disabled={busy}>
                  {busy ? "正在保存…" : "上传素材"}
                </button>
              </form>
            )}
            {data.files.length ? (
              data.files.map((f) => (
                <details key={f.id}>
                  <summary>
                    {f.name} · V{f.version}{" "}
                    <small>
                      {categories[f.kind]} · {Math.ceil(f.size / 1024)} KiB
                    </small>
                  </summary>
                  {f.meta.preview && (
                    <p className="preserve">{f.meta.preview}</p>
                  )}
                  {f.mime.startsWith("image/") && (
                    <img loading="lazy" src={fileUrl(f.id)} alt={f.name} />
                  )}
                  {f.kind === "audio" && (
                    <audio controls preload="none" src={fileUrl(f.id)} />
                  )}
                  <a href={fileUrl(f.id, true)}>下载此版本</a>
                </details>
              ))
            ) : (
              <Empty>尚无项目参考素材。</Empty>
            )}
          </>
        ))}
    </section>
  );
}
