import { useMemo, useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronRight,
  ListChecks,
  Replace,
} from "lucide-react";
import { langs, suspectTranslations, type Cue } from "./api";
import { stamp } from "./subtitleFiles";
import { Field, Modal } from "./ui";
import "./proofread.css";

const titles = {
  missing: "译文为空",
  foreign: "未检测到日文",
  same: "译文与原文相同",
  script: "请核对语种或专名",
  number: "原文与译文的数字不同",
  time: "请核对时间码",
};
type Kind = keyof typeof titles;
const digits = (s: string) =>
  s
    .normalize("NFKC")
    .match(/\p{Nd}+/gu)
    ?.sort()
    .join(" ") || "";
const words = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{Nd}]/gu, "");

function review(cues: Cue[], locale: string) {
  const wrong = suspectTranslations(cues, locale);
  return cues.flatMap((c, i) => {
    const flags: Kind[] = [];
    const value = c.target.trim();
    if (!value) flags.push("missing");
    else {
      const text = words(value);
      if (wrong.has(i)) flags.push("foreign");
      else if (
        c.lang?.split("-")[0] !== locale.split("-")[0] &&
        /\p{L}/u.test(text) &&
        words(c.source) === text
      )
        flags.push("same");
      else if (
        locale === "ja-JP"
          ? /[a-zÀ-ÿ]{2,}(?:\s+[a-zÀ-ÿ]+)+/i.test(value)
          : /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Han}]{2,}/u.test(
              value,
            )
      )
        flags.push("script");
      if (digits(c.source) !== digits(value)) flags.push("number");
    }
    if (c.start < 0 || c.end <= c.start || (i > 0 && c.start < cues[i - 1].end))
      flags.push("time");
    return flags.length ? [{ cue: c, index: i, flags }] : [];
  });
}

type Props = {
  cues: Cue[];
  locale: string;
  editable: boolean;
  close: () => void;
  locate: (index: number) => void;
  apply: (changed: Map<number, string>) => void;
};

export function Proofread({
  cues,
  locale,
  editable,
  close,
  locate,
  apply,
}: Props) {
  const [replace, setReplace] = useState(false);
  const [filter, select] = useState<Kind | "all">("all");
  const [term, find] = useState(""),
    [replacement, substitute] = useState("");
  const [omit, exclude] = useState(new Set<number>());
  const warnings = useMemo(() => review(cues, locale), [cues, locale]);
  const types = Array.from(new Set(warnings.flatMap((w) => w.flags)));
  const shown = warnings.filter(
    (w) => filter === "all" || w.flags.includes(filter),
  );
  const hits = useMemo(
    () =>
      !term
        ? []
        : cues.flatMap((cue, index) => {
            if (!cue.target.includes(term)) return [];
            const parts = cue.target.split(term);
            // Bound the preview even for a one-letter query in a long document.
            const length =
              cue.target.length +
              (parts.length - 1) * (replacement.length - term.length);
            const next = length > 1000 ? "" : parts.join(replacement);
            const error =
              length > 1000
                ? "替换后超过 1,000 字符"
                : !next.trim()
                  ? "替换后译文为空"
                  : "";
            return [{ index, cue, next, error, count: parts.length - 1 }];
          }),
    [cues, term, replacement],
  );
  const selected = hits.filter((h) => !omit.has(h.index));
  const canApply =
    editable &&
    term !== replacement &&
    selected.length > 0 &&
    !selected.some((h) => h.error);
  return (
    <Modal title="校对与替换" onClose={close}>
      <div className="mq-proof">
        <div className="mq-proof-tabs">
          <button aria-pressed={!replace} onClick={() => setReplace(false)}>
            <ListChecks size={16} />
            检查译文
          </button>
          {editable && (
            <button aria-pressed={replace} onClick={() => setReplace(true)}>
              <Replace size={16} />
              查找替换
            </button>
          )}
        </div>
        {replace && editable ? (
          <>
            <div className="mq-proof-fields">
              <Field label="查找译文">
                <input
                  type="text"
                  value={term}
                  maxLength={160}
                  onChange={(e) => {
                    find(e.target.value);
                    exclude(new Set());
                  }}
                  placeholder="输入人名或术语"
                />
              </Field>
              <Field label="替换为">
                <input
                  type="text"
                  value={replacement}
                  maxLength={160}
                  onChange={(e) => substitute(e.target.value)}
                  placeholder="留空会删除匹配文字"
                />
              </Field>
            </div>
            <p>
              在全部{langs[locale]}
              译文中精确匹配，区分大小写。原文、角色和时间码保持不变。
            </p>
            {term && (
              <div className="mq-proof-info">
                <span role="status">
                  匹配 {hits.length} 段，共{" "}
                  {hits.reduce((s, h) => s + h.count, 0)} 处
                </span>
                {hits.length > 0 && (
                  <button
                    className="text-button"
                    onClick={() =>
                      exclude(
                        selected.length === hits.length
                          ? new Set(hits.map((h) => h.index))
                          : new Set(),
                      )
                    }
                  >
                    {selected.length === hits.length ? "取消全选" : "全选"}
                  </button>
                )}
              </div>
            )}
            {hits.length > 0 && (
              <div className="mq-proof-results" key={term}>
                {hits.map(({ index, cue, next, error, count }) => (
                  <label className="mq-proof-option" key={cue.key}>
                    <input
                      type="checkbox"
                      aria-label={"替换第 " + (index + 1) + " 段"}
                      checked={!omit.has(index)}
                      onChange={() =>
                        exclude((prev) => {
                          const s = new Set(prev);
                          if (s.has(index)) s.delete(index);
                          else s.add(index);
                          return s;
                        })
                      }
                    />
                    <span className="mq-proof-copy">
                      <small>
                        第 {index + 1} 段 · {stamp(cue.start)} · {count} 处
                      </small>
                      <span lang={locale}>{cue.target}</span>
                      {error ? (
                        <strong className="mq-proof-error">{error}</strong>
                      ) : (
                        <strong lang={locale}>
                          <ArrowRight size={13} /> {next}
                        </strong>
                      )}
                    </span>
                  </label>
                ))}
              </div>
            )}
            <div className="mq-proof-footer">
              <small>替换后可撤销，确认后再保存。</small>
              <button
                className="primary"
                disabled={!canApply}
                onClick={() => {
                  if (canApply)
                    apply(new Map(selected.map((h) => [h.index, h.next])));
                }}
              >
                替换选中 {selected.length} 段
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="mq-proof-info">
              <strong>
                {cues.length} 段中有 {warnings.length} 段建议核对
              </strong>
              {types.length > 0 && (
                <select
                  aria-label="按检查项筛选"
                  value={filter}
                  onChange={(e) => select(e.target.value as Kind | "all")}
                >
                  <option value="all">全部建议</option>
                  {types.map((t) => (
                    <option key={t} value={t}>
                      {titles[t]} (
                      {warnings.filter((w) => w.flags.includes(t)).length})
                    </option>
                  ))}
                </select>
              )}
            </div>
            <p>
              检查空译、疑似漏译、文字种类、数字和时间重叠。专名和数字写法可能不同，请结合剧情判断。
            </p>
            {shown.length ? (
              <div className="mq-proof-results" key={filter}>
                {shown.map(({ index, cue, flags }) => (
                  <button
                    className="mq-proof-item"
                    key={cue.key}
                    aria-label={"定位第 " + (index + 1) + " 段"}
                    onClick={() => locate(index)}
                  >
                    <span className="mq-proof-copy">
                      <small>
                        第 {index + 1} 段 · {stamp(cue.start)}{" "}
                        {cue.speaker && " · " + cue.speaker}
                      </small>
                      <strong className="mq-proof-error">
                        {flags.map((f) => titles[f]).join(" · ")}
                      </strong>
                      <span lang={cue.lang}>{cue.source}</span>
                      {cue.target.trim() && (
                        <strong lang={locale}>{cue.target}</strong>
                      )}
                    </span>
                    <ChevronRight size={16} />
                  </button>
                ))}
              </div>
            ) : (
              <div className="mq-proof-clean">
                <Check size={18} />
                这些检查没有发现问题，语义和语气还需人工确认。
              </div>
            )}
            <div className="mq-proof-footer">
              <small>选择一段可回到对应对白。</small>
              <button onClick={close}>返回</button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
