import { useState } from "react";
import { ArrowRight, Languages } from "lucide-react";
import { api, detail, langs, type Rev, type Workspace } from "./api";
import type { Navigate, Notify } from "./ui";

export function ConvertRevision({
  mode,
  guided = false,
  w,
  episode,
  locale,
  revision,
  dirty,
  refresh,
  go,
  notify,
  disabled,
}: {
  mode: string;
  guided?: boolean;
  w: Workspace;
  episode: string;
  locale: string;
  revision: Rev;
  dirty: boolean;
  refresh: () => Promise<void>;
  go: Navigate;
  notify: Notify;
  disabled: boolean;
}) {
  const [target, setTarget] = useState(locale === "ja-JP" ? "es-MX" : "ja-JP");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const next = w.localizations.find(
    (l) => l.episode === episode && l.locale === target,
  );
  const working =
    next &&
    w.jobs.some(
      (j) =>
        j.loc === next.id &&
        j.kind === "translate" &&
        ["queued", "running"].includes(j.state),
    );
  const missing = revision.segments.findIndex((c) => !c.target.trim());
  async function submit() {
    if (sending || dirty || disabled || working || missing >= 0) return;
    const origin = location.href;
    setSending(true);
    setError("");
    try {
      const job = await api<{ loc: string }>(
        "/episodes/" + episode + "/translate/" + target,
        "POST",
        {
          kind: "translate",
          translation_mode: mode,
          base: next?.latest ?? null,
          from_revision: revision.id,
          key: crypto.randomUUID(),
        },
      );
      await refresh();
      if (location.href === origin)
        go(guided ? "produce/" + job.loc : "studio/" + job.loc + "/text");
      notify(
        "正在从" +
          langs[locale] +
          " V" +
          revision.number +
          " 生成" +
          langs[target] +
          "草稿，原有版本会保留。",
      );
    } catch (e) {
      setError(detail(e));
    } finally {
      setSending(false);
    }
  }
  return (
    <div className="rb-convert">
      <div className="rb-convert-main">
        <span>
          <Languages size={17} />
          {langs[locale]} V{revision.number}
        </span>
        <ArrowRight size={16} aria-hidden="true" />
        <select
          aria-label="字幕转换目标语言"
          value={target}
          disabled={sending}
          onChange={(e) => {
            setTarget(e.target.value);
            setError("");
          }}
        >
          {Object.keys(w.markets)
            .filter((l) => l !== locale)
            .map((l) => (
              <option key={l} value={l}>
                {langs[l]} · {w.markets[l]}
              </option>
            ))}
        </select>
        <button
          className="rb-convert-button"
          disabled={disabled || dirty || sending || working || missing >= 0}
          onClick={submit}
        >
          {sending || working
            ? "正在翻译…"
            : (next ? "一键转为" : "新增并翻译为") + langs[target]}
        </button>
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : (
        <small
          className={dirty || missing >= 0 || working ? "is-required" : ""}
        >
          {dirty
            ? "有未保存修改，请先保存。"
            : missing >= 0
              ? "先补齐第 " + (missing + 1) + " 段译文，再转换语种。"
              : !next
                ? "将为项目新增" + w.markets[target] + "市场，并转换本集。"
                : working
                  ? "目标语言有任务正在排队或翻译。"
                  : "按当前译文生成" +
                    langs[target] +
                    " V" +
                    (next.version + 1) +
                    "，保留历史版本。"}
        </small>
      )}
    </div>
  );
}
