import { useMemo, useState } from "react";
import { langs, type Cue, type Rev } from "./api";
import { preciseTime } from "./cueTiming";
import { Modal, Problem } from "./ui";
import "./subtitle-conflict.css";

const sets = [
  { name: "台词", fields: ["source", "lang", "target"] },
  { name: "角色", fields: ["speaker"] },
  { name: "时间", fields: ["start", "end"] },
] as const;
type Group = (typeof sets)[number];
type Side = "local" | "latest";
type Choice = { index: number; group: Group; key: string; defaultSide?: Side };

function equal(a: Cue, b: Cue, group: Group) {
  return group.fields.every((key) => a[key] === b[key]);
}
function sameStructure(a: Cue[], b: Cue[]) {
  return a.length === b.length && a.every((line, i) => b[i].key === line.key);
}
function compare(original: Cue[] | null, local: Cue[], latest: Cue[]) {
  const choices: Choice[] = [];
  if (!sameStructure(local, latest)) return null;
  const base = original && sameStructure(original, local) ? original : null;
  for (let i = 0; i < local.length; i++) {
    for (const group of sets) {
      if (equal(local[i], latest[i], group)) continue;
      let defaultSide: Side | undefined;
      if (base && equal(local[i], base[i], group)) defaultSide = "latest";
      else if (base && equal(latest[i], base[i], group)) defaultSide = "local";
      choices.push({ index: i, group, key: i + "-" + group.name, defaultSide });
    }
  }
  return choices;
}

function description(c: Cue, group?: Group) {
  switch (group?.name) {
    case "时间":
      return preciseTime(c.start) + " – " + preciseTime(c.end);
    case "角色":
      return c.speaker || "未设角色";
    case "台词":
      return (
        (langs[c.lang] || c.lang || "跟随本集") +
        " · " +
        c.source +
        "\n" +
        (c.target || "尚无译文")
      );
    default:
      return [
        preciseTime(c.start) + " – " + preciseTime(c.end),
        c.speaker || "未设角色",
        c.source,
        c.target,
      ]
        .filter(Boolean)
        .join(" · ");
  }
}

export function SubtitleConflict({
  original,
  local,
  latest,
  total,
  close,
  apply,
}: {
  original: Cue[] | null;
  local: Cue[];
  latest: Rev;
  total: number;
  close: () => void;
  apply: (merged: Cue[], changed: boolean) => void;
}) {
  const incoming = latest.segments;
  const list = useMemo(
    () => compare(original, local, incoming),
    [original, local, incoming],
  );
  const [selected, select] = useState<Record<string, Side>>({});
  const [showAll, toggle] = useState(false);
  const [whole, choose] = useState<Side>();
  const conflicts = list?.filter((row) => !row.defaultSide) ?? [];
  const unresolved = conflicts.filter((row) => !selected[row.key]).length;
  const rows = list && (showAll || !conflicts.length ? list : conflicts);
  const draft = incoming.map((c) => ({ ...c }));
  for (const row of list || []) {
    if ((selected[row.key] ?? row.defaultSide) !== "local") continue;
    const cue = local[row.index],
      output = draft[row.index];
    const copy = (k: keyof Cue) => Object.assign(output, { [k]: cue[k] });
    row.group.fields.forEach(copy);
  }
  const result = list ? draft : whole === "local" ? local : incoming;
  const changed =
    !sameStructure(result, incoming) ||
    result.some((c, i) => sets.some((group) => !equal(c, incoming[i], group)));
  const invalid = result.findIndex(
    (cue, i) =>
      cue.start < 0 ||
      cue.end <= cue.start ||
      cue.end > total ||
      (i > 0 && result[i - 1].end > cue.start),
  );
  const disabled = !!unresolved || (!list && !whole) || invalid >= 0;
  const names = { local: "我的草稿", latest: "最新稿 V" + latest.number };
  return (
    <Modal title="对照最新稿" onClose={close}>
      <div className="mq-conflict">
        <p>
          {latest.author} 已保存 V{latest.number}
          。先核对差异，应用后仍可继续修改。已保存的版本和审核记录都会保留。
        </p>
        {list ? (
          <>
            <div className="mq-conflict-meta">
              <strong>
                {conflicts.length
                  ? "还需选择 " + unresolved + " 处"
                  : "没有需要手动选择的冲突"}
              </strong>
              <span>共 {list.length} 处差异 · 已预选单方改动</span>
              {conflicts.length > 0 && list.length > conflicts.length && (
                <button
                  className="text-button"
                  onClick={() => toggle(!showAll)}
                >
                  {showAll ? "只看冲突" : "查看全部差异"}
                </button>
              )}
            </div>
            {rows?.length ? (
              <div className="mq-conflict-list">
                {rows.map((row) => (
                  <fieldset key={row.key}>
                    <legend>
                      第 {row.index + 1} 段 · {row.group.name}　
                      {row.defaultSide ? "单方修改" : "请核对两稿"}
                    </legend>
                    <div className="mq-conflict-pair">
                      {(["local", "latest"] as const).map((side) => (
                        <label key={side}>
                          <strong>
                            <input
                              type="radio"
                              name={row.key}
                              aria-label={
                                "第 " +
                                (row.index + 1) +
                                " 段" +
                                row.group.name +
                                "采用" +
                                names[side]
                              }
                              checked={
                                (selected[row.key] ?? row.defaultSide) === side
                              }
                              onChange={() =>
                                select((prev) => ({ ...prev, [row.key]: side }))
                              }
                            />
                            {names[side]}
                          </strong>
                          <span>
                            {description(
                              (side === "local" ? local : incoming)[row.index],
                              row.group,
                            )}
                          </span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                ))}
              </div>
            ) : (
              <p>两份稿件内容一致，可直接查看最新版本。</p>
            )}
          </>
        ) : (
          <>
            <p>
              两份稿件的分段不同，无法逐句自动合并。请选择一份继续编辑。应用后可撤销。
            </p>
            <div className="mq-conflict-pair">
              {(["local", "latest"] as const).map((side) => {
                const lines = side === "local" ? local : incoming;
                return (
                  <div key={side}>
                    <label>
                      <strong>
                        <input
                          type="radio"
                          name="structure"
                          checked={whole === side}
                          onChange={() => choose(side)}
                        />
                        {names[side]} · {lines.length} 段
                      </strong>
                    </label>
                    <details>
                      <summary>查看对白</summary>
                      <ol>
                        {lines.map((c) => (
                          <li key={c.key}>{description(c)}</li>
                        ))}
                      </ol>
                    </details>
                  </div>
                );
              })}
            </div>
          </>
        )}
        {invalid >= 0 && (
          <Problem
            text={
              "第 " +
              (invalid + 1) +
              " 段时间不合适，请在全部差异中核对相邻片段。"
            }
          />
        )}
        <div className="actions">
          <button onClick={close}>保留草稿，稍后处理</button>
          <button
            className="primary"
            disabled={disabled}
            onClick={() => apply(result, changed)}
          >
            {!disabled && !changed ? "采用最新稿" : "应用到编辑稿"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
