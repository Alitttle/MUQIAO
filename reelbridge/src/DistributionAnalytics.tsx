import { useState } from "react";
import { epLabel } from "./api";
import type { PublishingRow } from "./DistributionData";

const dimensions = ["平台", "市场", "剧集", "语言版本"] as const;
type Dimension = (typeof dimensions)[number];
export function DistributionAnalytics({ rows }: { rows: PublishingRow[] }) {
  const [dimension, setDimension] = useState<Dimension>("平台");
  const published = rows.filter((r) => r.post.status === "published"),
    failed = rows.filter((r) => r.post.status === "failed").length;
  const terminal = published.length + failed;
  const groups = new Map<
    string,
    {
      name: string;
      label: string;
      total: number;
      published: number;
      failed: number;
    }
  >();
  for (const r of rows) {
    const id =
      dimension === "平台"
        ? r.post.platform
        : dimension === "市场"
          ? r.market
          : dimension === "剧集"
            ? r.episode.id
            : r.media.id;
    const name =
      dimension === "剧集"
        ? epLabel(r.episode.number) + " · " + r.episode.title
        : dimension === "语言版本"
          ? r.loc.locale + " · V" + r.media.number
          : id;
    const label =
      dimension === "剧集"
        ? r.project.name
        : dimension === "语言版本"
          ? r.project.name +
            " / " +
            epLabel(r.episode.number) +
            " / " +
            r.market
          : "";
    const g = groups.get(id) ?? {
      name,
      label,
      total: 0,
      published: 0,
      failed: 0,
    };
    g.total++;
    if (r.post.status === "published") g.published++;
    if (r.post.status === "failed") g.failed++;
    groups.set(id, g);
  }
  const sorted = [...groups.entries()].sort(
    (a, b) =>
      b[1].published - a[1].published ||
      b[1].total - a[1].total ||
      a[1].name.localeCompare(b[1].name),
  );
  return (
    <>
      <div className="dp-metrics">
        {[
          ["已发布任务", String(published.length)],
          [
            "已发行成片",
            String(new Set(published.map((r) => r.media.id)).size),
          ],
          [
            "发布成功率",
            terminal
              ? Math.round((100 * published.length) / terminal) + "%"
              : "—",
          ],
          ["失败回执", String(failed)],
        ].map(([name, value]) => (
          <div key={name}>
            <small>{name}</small>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <section className="dp-panel">
        <div className="dp-panel-head">
          <h2>发布表现</h2>
          <div className="dp-segments">
            {dimensions.map((d) => (
              <button
                key={d}
                aria-pressed={d === dimension}
                onClick={() => setDimension(d)}
              >
                {d}
              </button>
            ))}
          </div>
        </div>
        <p className="dp-muted">
          成功率按已发布与失败回执计算，待确认和未完成任务单独保留。
        </p>
        {sorted.length ? (
          <div className="dp-table-wrap">
            <table className="dp-table">
              <thead>
                <tr>
                  <th>{dimension}</th>
                  <th>发布任务</th>
                  <th>已发布</th>
                  <th>失败</th>
                  <th>成功率</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map(([id, g]) => (
                  <tr key={id}>
                    <th scope="row">
                      {g.name}
                      {g.label && <small>{g.label}</small>}
                    </th>
                    <td>{g.total}</td>
                    <td>{g.published}</td>
                    <td>{g.failed}</td>
                    <td>
                      {g.published + g.failed
                        ? Math.round(
                            (g.published * 100) / (g.published + g.failed),
                          ) + "%"
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="dp-empty">当前筛选范围内没有发布记录。</p>
        )}
      </section>
      <section className="dp-panel">
        <div className="dp-panel-head">
          <h2>平台互动</h2>
          <small>平台数据未接入</small>
        </div>
        <dl className="dp-unavailable">
          <div>
            <dt>播放量</dt>
            <dd>暂无</dd>
          </div>
          <div>
            <dt>互动量</dt>
            <dd>暂无</dd>
          </div>
        </dl>
        <p className="dp-muted">
          工作台保存人工发布回执，播放与互动数据需在对应平台查看。
        </p>
      </section>
    </>
  );
}
