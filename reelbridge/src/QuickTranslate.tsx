import { useSubtitleReader } from "./SubtitleReader";
import { Proofread } from "./Proofread";
import { TranslateLine } from "./TranslateLine";
import { Audition, stopAudition } from "./Audition";
import { useTranslationMode } from "./TranslationMode";
import { SaveTranslation } from "./SaveTranslation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowRightLeft,
  Check,
  ClipboardPaste,
  Copy,
  Download,
  FileText,
  Languages,
  LoaderCircle,
  Search,
  Upload,
  X,
  ChevronDown,
  RotateCcw,
  Film,
  FileCheck2,
  SlidersHorizontal,
} from "lucide-react";
import {
  api,
  detail,
  langs,
  suspectTranslations,
  type Cue,
  type Workspace,
} from "./api";
import {
  blank,
  readSheet,
  restoreSheet,
  sampleSheet,
  sheetKey,
  saveFile,
  sources,
  stamp,
  type Sheet,
} from "./subtitleFiles";
import {
  Empty,
  Field,
  Modal,
  Problem,
  Title,
  type Navigate,
  type Notify,
} from "./ui";
import "./quick-translate.css";

type Props = {
  w: Workspace;
  onDirty: (v: boolean) => void;
  notify: Notify;
  go: Navigate;
  refresh: () => Promise<void>;
  incoming?: File;
  consume?: () => void;
  example?: boolean;
  attach?: string;
};
type Filter = "all" | "review" | "edited";

export function QuickTranslate({
  w,
  onDirty,
  notify,
  go,
  refresh,
  incoming,
  consume,
  example,
  attach,
}: Props) {
  const reader = useSubtitleReader();
  const key = sheetKey(w.user.id);
  const canEdit = w.user.role === "Owner" || w.user.role === "Editor";
  const [saved] = useState(() =>
    canEdit ? restoreSheet(key, Object.keys(w.markets)) : null,
  );
  const [sheet, setSheet] = useState<Sheet>(() => saved ?? blank());
  const { source, target, file, lines, drafts } = sheet;
  const pair = source + "/" + target;
  const draft = drafts[pair];
  const cues = useMemo(
    () =>
      lines.map((c, i) => ({
        ...c,
        lang: source,
        target: draft?.words[i] ?? "",
      })),
    [lines, draft, source],
  );
  const currentDirty = Object.values(drafts).some((d) => d.dirty);
  const dirty =
    currentDirty ||
    Object.values(sheet.origin?.drafts ?? {}).some((d) => d.dirty);
  const attachment = w.episodes.find((ep) => ep.id === attach);
  const { mode, control } = useTranslationMode(w.context_mt);
  const [saving, setSaving] = useState(false),
    [clip, setClip] = useState(false);
  const [paste, setPaste] = useState(""),
    [pasteError, setPasteError] = useState("");
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [elapsed, setElapsed] = useState(0);
  const [restored, setRestored] = useState(!!saved),
    [cacheError, setCacheError] = useState(false);
  const [query, setQuery] = useState(""),
    [filter, setFilter] = useState<Filter>("all"),
    [bilingual, setBilingual] = useState(false);
  const [over, setOver] = useState(false);
  const [undo, setUndo] = useState<{ prior: Sheet; label: string } | null>(
    null,
  );
  const [tools, open] = useState<"engine" | "search" | "files" | "">("");
  function toggle(key: "engine" | "search" | "files") {
    open((current) => (current === key ? "" : key));
  }
  const [proof, openProof] = useState(false);
  const input = useRef<HTMLInputElement>(null),
    busyRef = useRef(false),
    init = useRef(false),
    attached = useRef("");
  const same = target.split("-")[0] === source;
  const [editingLine, holdLine] = useState(-1);
  const flagged = useMemo(
    () => suspectTranslations(cues, target),
    [cues, target],
  );
  const suspect = flagged.values().next().value ?? -1;
  const missing = cues.findIndex((c) => !c.target.trim());
  const reviewMessage = !draft
    ? ""
    : missing >= 0
      ? "第 " + (missing + 1) + " 段译文为空，请补齐后再下载。"
      : suspect >= 0
        ? "第 " + (suspect + 1) + " 段未检测到日文，请检查译文。"
        : "";
  const canExport = !!draft && !reviewMessage && !busy;
  const chars = lines.reduce((sum, c) => sum + c.source.length, 0);
  const filtered = cues
    .map((c, i) => ({ c, i }))
    .filter(
      ({ c, i }) =>
        i === editingLine ||
        ((!query.trim() ||
          (c.source + " " + c.target + " " + c.speaker)
            .toLowerCase()
            .includes(query.trim().toLowerCase())) &&
          (filter === "all" ||
            (filter === "review" && (!c.target.trim() || flagged.has(i))) ||
            (filter === "edited" && draft?.manual?.includes(i)))),
    );
  const [copied, setCopied] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const [completedAttach, setCompletedAttach] = useState("");
  const shouldCache =
    !!file &&
    (dirty ||
      !!sheet.origin ||
      (!!attach && attach !== completedAttach) ||
      !Object.keys(drafts).length);
  useEffect(() => {
    try {
      if (shouldCache) sessionStorage.setItem(key, JSON.stringify(sheet));
      else sessionStorage.removeItem(key);
      setCacheError(false);
    } catch {
      setCacheError(shouldCache);
    }
  }, [key, sheet, shouldCache]);
  useEffect(() => {
    onDirty(busy || (cacheError && shouldCache));
    return () => onDirty(false);
  }, [busy, cacheError, shouldCache, onDirty]);
  useEffect(() => {
    if (!busy) return;
    const started = Date.now();
    setElapsed(0);
    const timer = window.setInterval(
      () => setElapsed(Math.floor((Date.now() - started) / 1000)),
      1000,
    );
    return () => window.clearInterval(timer);
  }, [busy]);
  useEffect(() => {
    if (incoming) {
      consume?.();
      void load(incoming);
    }
  }, [incoming]);
  useEffect(() => {
    if (!example) {
      init.current = false;
      return;
    }
    if (init.current) return;
    init.current = true;
    if (!sheet.file && canEdit && !incoming) void startExample(true);
    else if (sheet.file) notify("已保留当前草稿。移除文件后可以试译样片。");
  }, [example]);
  useEffect(() => {
    if (!attach) {
      attached.current = "";
      return;
    }
    if (attached.current === attach || !canExport) return;
    if (attachment?.state === "ready") {
      setSaving(true);
      attached.current = attach;
    }
  }, [attach, attachment?.state, canExport]);
  function startWithDraft() {
    try {
      sessionStorage.setItem(key, JSON.stringify(sheet));
      setSaving(false);
      go("start/translated");
    } catch {
      setSaving(false);
      setCacheError(true);
      setError(
        "无法暂存这份译稿，请先下载字幕并在视频导入时选择「我有字幕文件」。",
      );
    }
  }
  function clearView() {
    holdLine(-1);
    open("");
    stopAudition();
    setFilter("all");
    setQuery("");
    setError("");
    setRestored(false);
    setCopied(false);
    setUndo(null);
    list.current?.scrollTo(0, 0);
  }
  function replace(next: Sheet) {
    if (dirty && !confirm("当前文件还有未下载的译稿，确定移除全部语言草稿吗？"))
      return false;
    clearView();
    setBilingual(false);
    setSheet(next);
    return true;
  }
  async function startExample(run: boolean) {
    const next = sampleSheet();
    if (!canEdit || busyRef.current || !replace(next)) return;
    if (run) await translate(next);
  }
  async function load(f?: File) {
    if (!f || busyRef.current || !canEdit) return;
    setError("");
    try {
      const content = await reader.load(f, { prior: sheet });
      if (content) replace(content);
    } catch (e) {
      setError(detail(e));
    } finally {
      if (input.current) input.current.value = "";
    }
  }
  function insert() {
    try {
      const next = readSheet(
        paste,
        /^\s*WEBVTT/.test(paste) ? "粘贴字幕.vtt" : "粘贴对白.srt",
        sheet,
        true,
      );
      if (replace(next)) {
        setPaste("");
        setClip(false);
      }
    } catch (e) {
      setPasteError(detail(e));
    }
  }
  function switchLanguage(s: string, t: string) {
    const next = drafts[s + "/" + t];
    clearView();
    setSheet({ ...sheet, source: s, target: t });
    if (next) notify("已切回这份" + langs[t] + "译稿。");
  }
  async function translate(current: Sheet = sheet) {
    const { source: src, target: to, lines: rows } = current;
    if (!rows.length || busyRef.current || src === to.split("-")[0] || !canEdit)
      return;
    const id = src + "/" + to,
      previous = current.drafts[id];
    if (previous?.dirty && !confirm("重新翻译会替换这份译稿。要继续吗？"))
      return;
    setError("");
    setBusy(true);
    busyRef.current = true;
    stopAudition();
    try {
      const result = await api<{ segments: Cue[]; provider: string }>(
        "/subtitles/translate",
        "POST",
        {
          source: src,
          target: to,
          translation_mode: mode,
          segments: rows.map((c) => ({ ...c, lang: src, target: "" })),
        },
      );
      if (
        result.segments.length !== rows.length ||
        result.segments.some(
          (c, i) =>
            c.start !== rows[i].start ||
            c.end !== rows[i].end ||
            c.key !== rows[i].key,
        )
      )
        throw Error("译文与原始时间码不一致，已保留原稿，请重试。");
      clearView();
      if (previous) setUndo({ prior: current, label: "撤销重译" });
      setSheet({
        ...current,
        drafts: {
          ...current.drafts,
          [id]: {
            words: result.segments.map((c) => c.target),
            provider: result.provider,
            dirty: true,
          },
        },
      });
    } catch (e) {
      setError(detail(e));
    } finally {
      setBusy(false);
      busyRef.current = false;
    }
  }
  function update(i: number, text: string) {
    setUndo(null);
    setCopied(false);
    setSheet((prev) => {
      const d = prev.drafts[pair],
        manual = d.manual?.includes(i) ? d.manual : [...(d.manual ?? []), i];
      return {
        ...prev,
        drafts: {
          ...prev.drafts,
          [pair]: {
            ...d,
            dirty: true,
            manual,
            words: d.words.map((x, k) => (k === i ? text : x)),
          },
        },
      };
    });
  }
  function markSaved() {
    setSheet((prev) => ({
      ...prev,
      drafts: {
        ...prev.drafts,
        [pair]: { ...prev.drafts[pair], dirty: false },
      },
    }));
  }
  function download(format: string) {
    if (!canExport) return;
    saveFile(
      file.replace(/\.[^.]+$/, "") + "." + target,
      format,
      cues,
      bilingual,
    );
    markSaved();
    notify(
      "已发起" +
        (bilingual ? "双语" : "") +
        format.toUpperCase() +
        " 下载，原字幕保持不变。",
    );
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(
        cues
          .map((c) =>
            (bilingual ? c.target + "\n" + c.source : c.target).trim(),
          )
          .join("\n"),
      );
      setCopied(true);
      notify("已复制译文，不含时间码。");
    } catch {
      setError("浏览器未允许复制。可以下载 SRT 或 VTT，或手动选择译文。");
    }
  }
  const reversible = Object.keys(w.markets).find(
    (t) => t.split("-")[0] === source,
  );
  const swapLabel = sheet.origin
    ? "换回原稿"
    : !file
      ? "互换语言设置"
      : !draft
        ? "有译文后可以互换原文和译文"
        : "以译文为原文，反向翻译";
  function swap() {
    if (sheet.origin) {
      if (
        currentDirty &&
        !confirm(
          "反向翻译中有未下载的译稿。确定放弃反向译稿，返回保留的原稿吗？",
        )
      )
        return;
      clearView();
      setSheet(sheet.origin);
      return;
    }
    if (!reversible || same || busy) return;
    const lang = target.split("-")[0];
    if (!file) return switchLanguage(lang, reversible);
    if (!draft || !canExport) return;
    if (
      draft.words.reduce((n, t) => n + t.length, 0) > 25000 ||
      draft.words.some((t) => t.length > 1000)
    ) {
      setError("反向翻译的原文过长，请先下载分段处理。");
      return;
    }
    clearView();
    const next: Sheet = {
      file: file.replace(/\.[^.]+$/, "") + "." + target + ".srt",
      source: lang,
      target: reversible,
      timing: sheet.timing,
      lines: cues.map((c) => ({ ...c, source: c.target, lang, target: "" })),
      drafts: {},
      origin: sheet,
    };
    setSheet(next);
    void translate(next);
  }
  function writeManually() {
    if (draft || busy || !canEdit || same || !lines.length) return;
    clearView();
    setSheet({
      ...sheet,
      drafts: {
        ...drafts,
        [pair]: {
          words: lines.map(() => ""),
          provider: "手动填写",
          dirty: true,
        },
      },
    });
    jumpTo(0);
  }
  function replaceWords(changed: Map<number, string>) {
    if (!draft || !changed.size || busy || !canEdit) return;
    openProof(false);
    clearView();
    setUndo({ prior: sheet, label: "撤销替换" });
    const manual = [...new Set([...(draft.manual ?? []), ...changed.keys()])];
    const words = draft.words.map((w, i) => changed.get(i) ?? w);
    setSheet({
      ...sheet,
      drafts: { ...drafts, [pair]: { ...draft, manual, words, dirty: true } },
    });
    notify("已替换 " + changed.size + " 段译文。");
  }
  function jumpTo(index: number) {
    openProof(false);
    setFilter("all");
    setQuery("");
    requestAnimationFrame(() =>
      document.getElementById("qt-word-" + index)?.focus(),
    );
  }
  return (
    <div
      className={
        "qt" + (draft ? " qt-ready" : file ? " qt-import" : " qt-start")
      }
      onKeyDown={(e) => {
        if (e.key === "Escape" && !document.querySelector("dialog[open]"))
          open("");
      }}
    >
      {reader.dialog}
      <Title
        title="字幕快译"
        sub={
          draft
            ? undefined
            : file
              ? "确认翻译方向，再点「一键翻译」。"
              : "选择字幕文件或粘贴对白，翻译后直接下载。"
        }
      >
        {draft && (
          <button onClick={() => setSaving(true)} disabled={!canExport}>
            <Film size={16} />
            保存到剧集
          </button>
        )}
      </Title>
      {!canEdit && <Problem text="请由项目所有者或编辑翻译字幕。" />}
      <input
        type="file"
        ref={input}
        className="sr-only"
        aria-label="选择字幕文件"
        accept=".srt,.vtt"
        disabled={busy || !canEdit}
        onChange={(e) => load(e.currentTarget.files?.[0])}
      />
      {sheet.origin && (
        <div className="qt-context">
          <span>正在反向翻译，原文件与之前的译稿已保留。</span>
          <button onClick={swap} disabled={busy}>
            <RotateCcw size={15} />
            返回原稿
          </button>
        </div>
      )}
      {attach && (
        <div className="qt-context" role="status">
          {!attachment
            ? "未找到要保存的剧集。可在「保存到剧集」中重新选择。"
            : attachment.state === "ready"
              ? "已导入「" + attachment.title + "」，请先核对原声再保存译稿。"
              : attachment.state === "failed"
                ? "原片检测失败，译稿已保留。请到任务列表查看原因。"
                : "正在检测「" +
                  attachment.title +
                  "」，完成后将打开译稿保存设置。"}
          <button
            className="text-button"
            onClick={() =>
              go(attachment?.state === "failed" ? "tasks" : "convert")
            }
          >
            {attachment?.state === "failed" ? "查看任务" : "取消关联"}
          </button>
        </div>
      )}
      <div className="qt-pane">
        <div data-notice-slot />
        <div className="qt-bar">
          <Field label="原文语言">
            <select
              aria-label="原文语言"
              value={source}
              disabled={busy}
              onChange={(e) => switchLanguage(e.target.value, target)}
            >
              {sources.map((l) => (
                <option key={l} value={l}>
                  {langs[l]}
                </option>
              ))}
            </select>
          </Field>
          <button
            className="qt-swap icon"
            disabled={
              busy ||
              (!sheet.origin && (same || !reversible || (!!file && !canExport)))
            }
            title={
              !sheet.origin && !reversible
                ? "当前原文语言尚不支持作为目标"
                : swapLabel
            }
            aria-label={swapLabel}
            onClick={swap}
          >
            <ArrowRightLeft size={18} />
          </button>
          <Field label="翻译成">
            <select
              aria-label="翻译成"
              value={target}
              disabled={busy}
              onChange={(e) => switchLanguage(source, e.target.value)}
            >
              {Object.keys(w.markets).map((l) => (
                <option key={l} value={l}>
                  {langs[l]} · {w.markets[l]}
                  {drafts[source + "/" + l] ? "（有译稿）" : ""}
                </option>
              ))}
            </select>
          </Field>
          {control && (
            <button
              className="qt-settings text-button"
              disabled={busy}
              aria-expanded={tools === "engine"}
              aria-controls="qt-engine"
              onClick={() => toggle("engine")}
            >
              <SlidersHorizontal size={16} />
              翻译设置
            </button>
          )}
          {file && (
            <button
              className={draft ? "qt-translate" : "qt-translate primary"}
              aria-label={
                busy
                  ? "正在翻译…"
                  : (draft ? "重新翻译为" : "一键翻译为") + langs[target]
              }
              disabled={same || busy || !canEdit}
              onClick={() => translate()}
            >
              {busy ? (
                <LoaderCircle className="qt-spin" size={16} />
              ) : (
                <Languages size={17} />
              )}
              {busy
                ? "正在翻译…"
                : draft
                  ? "重新翻译"
                  : "一键翻译为" + langs[target]}
            </button>
          )}
        </div>
        {control && (
          <fieldset
            id="qt-engine"
            className="qt-options"
            hidden={tools !== "engine"}
            disabled={busy}
          >
            {control}
          </fieldset>
        )}
        <Problem
          text={error || (same ? "原文和目标语言相同，请换一种语言。" : "")}
        />
        {!file ? (
          <div className="qt-empty">
            <div
              className={"qt-load" + (over ? " is-over" : "")}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(true);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node))
                  setOver(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setOver(false);
                if (e.dataTransfer.files.length === 1)
                  void load(e.dataTransfer.files[0]);
                else setError("快译一次处理一份字幕，请选择单个文件。");
              }}
            >
              <button
                disabled={!canEdit}
                className="qt-drop"
                onClick={() => input.current?.click()}
              >
                <Upload size={27} />
                <strong>拖入一份字幕</strong>
                <span>SRT / VTT · 最大 1 MiB</span>
                <b>选择文件</b>
              </button>
              <button
                className="text-button"
                disabled={!canEdit}
                onClick={() => {
                  setPasteError("");
                  setClip(true);
                }}
              >
                <ClipboardPaste size={16} />
                粘贴字幕或对白
              </button>
            </div>
            <div className="qt-demo">
              <img alt="" src="/station.jpg" />
              <h2>没有字幕文件？</h2>
              <p>用《末班站台》的 6 句西语对白试试。</p>
              <div className="actions">
                <button
                  className="qt-try"
                  disabled={!canEdit || busy}
                  onClick={() => startExample(true)}
                >
                  西语一键译日语 <ArrowRight size={15} />
                </button>
                <button
                  className="text-button"
                  disabled={!canEdit || busy}
                  onClick={() => startExample(false)}
                >
                  <FileText size={14} />
                  载入西语样例
                </button>
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="qt-file">
              <div className="qt-name">
                <div>
                  <strong title={file}>{file}</strong>
                  <button
                    className="icon"
                    title="移除文件与全部语言草稿"
                    aria-label="移除字幕文件"
                    disabled={busy}
                    onClick={() => replace(blank())}
                  >
                    <X size={16} />
                  </button>
                </div>
                <small>
                  {cues.length} 段 ·{" "}
                  {sheet.timing === "estimated"
                    ? "按每句 3 秒生成参考时间，请自行校时"
                    : "保留原时间码"}
                </small>
              </div>
              {draft && (
                <div className="actions">
                  <button
                    className="primary"
                    onClick={() => download("srt")}
                    disabled={!canExport}
                  >
                    <Download size={16} />
                    {bilingual ? "下载双语 SRT" : "下载 SRT"}
                  </button>
                  <button
                    onClick={() => toggle("files")}
                    aria-expanded={tools === "files"}
                    aria-controls="qt-files"
                  >
                    更多导出 <ChevronDown size={14} />
                  </button>
                </div>
              )}
            </div>
            {draft && (
              <div id="qt-files" hidden={tools !== "files"}>
                <label className="check qt-dual">
                  <input
                    type="checkbox"
                    checked={bilingual}
                    onChange={(e) => {
                      setCopied(false);
                      setBilingual(e.target.checked);
                    }}
                  />
                  双语导出
                </label>
                <button onClick={() => download("vtt")} disabled={!canExport}>
                  {bilingual ? "下载双语 VTT" : "下载 VTT"}
                </button>
                <button onClick={copy} disabled={!canExport}>
                  {copied ? <Check size={16} /> : <Copy size={16} />}
                  {copied ? "已复制" : bilingual ? "复制双语" : "复制译文"}
                </button>
              </div>
            )}
            <div className="qt-meta">
              <div role="status" className="qt-note">
                {busy ? (
                  <>
                    <LoaderCircle className="qt-spin" size={14} />
                    本机正在翻译 {cues.length} 段对白，已用 {elapsed} 秒
                  </>
                ) : !draft ? (
                  <>
                    {canEdit && !same && (
                      <button className="text-button" onClick={writeManually}>
                        手动填写译文
                      </button>
                    )}
                  </>
                ) : reviewMessage ? (
                  <button
                    className="text-button qt-attention"
                    onClick={() => jumpTo(missing >= 0 ? missing : suspect)}
                  >
                    {reviewMessage} 定位 <ChevronDown size={14} />
                  </button>
                ) : (
                  <>
                    <FileCheck2 size={16} />
                    {cues.length} 段已译 · {draft.manual?.length ?? 0} 段已修改
                  </>
                )}
                {draft && !busy && (
                  <button
                    className="text-button"
                    onClick={() => {
                      stopAudition();
                      openProof(true);
                    }}
                  >
                    校对与替换
                  </button>
                )}
                {undo && !busy && (
                  <button
                    className="text-button"
                    onClick={() => {
                      setSheet(undo.prior);
                      clearView();
                    }}
                  >
                    <RotateCcw size={14} />
                    {undo.label}
                  </button>
                )}
              </div>
              {draft && (
                <button
                  className="text-button qt-search"
                  aria-expanded={tools === "search"}
                  aria-controls="qt-find"
                  onClick={() => toggle("search")}
                >
                  <Search size={15} />
                  {query || filter !== "all"
                    ? "筛选中 · " + filtered.length + " 段"
                    : "查找与筛选"}
                </button>
              )}
            </div>
            {draft && (
              <div id="qt-find" className="qt-find" hidden={tools !== "search"}>
                <label>
                  <Search size={14} />
                  <input
                    type="search"
                    aria-label="查找原文和译文"
                    placeholder="查找对白"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
                <select
                  value={filter}
                  aria-label="筛选快译对白"
                  onChange={(e) => setFilter(e.target.value as Filter)}
                >
                  <option value="all">全部对白</option>
                  <option value="edited">已修改</option>
                  <option value="review">需要检查</option>
                </select>
                <button
                  className="text-button"
                  onClick={() => {
                    setFilter("all");
                    setQuery("");
                    open("");
                  }}
                >
                  清除筛选
                </button>
              </div>
            )}
            <div className="qt-lines" ref={list}>
              {!filtered.length && (
                <Empty>
                  没有符合条件的对白。
                  <button
                    className="text-button"
                    onClick={() => {
                      setFilter("all");
                      setQuery("");
                    }}
                  >
                    显示全部
                  </button>
                </Empty>
              )}
              {filtered.map(({ c, i }) => (
                <div
                  className="qt-line"
                  key={c.key}
                  onFocusCapture={() => holdLine(i)}
                  onBlurCapture={(e) => {
                    if (
                      !e.currentTarget.contains(e.relatedTarget as Node | null)
                    )
                      holdLine(-1);
                  }}
                >
                  <div className="qt-original">
                    <small>
                      {String(i + 1).padStart(2, "0")}　{stamp(c.start)} –{" "}
                      {stamp(c.end)} {c.speaker && " · " + c.speaker}
                    </small>
                    <p lang={source}>{c.source}</p>
                  </div>
                  {draft ? (
                    <div className="qt-output">
                      <textarea
                        id={"qt-word-" + i}
                        lang={target}
                        disabled={busy}
                        aria-label={"第 " + (i + 1) + " 段译文"}
                        aria-invalid={!c.target.trim() || flagged.has(i)}
                        maxLength={1000}
                        value={c.target}
                        rows={2}
                        onChange={(ev) => update(i, ev.target.value)}
                      />
                      <div className="qt-line-tools">
                        {draft.manual?.includes(i) && <small>已修改</small>}
                        <TranslateLine
                          cue={c}
                          index={i}
                          source={source}
                          target={target}
                          mode={mode}
                          contextual={w.context_mt}
                          disabled={busy || saving || !canEdit}
                          apply={(value) => {
                            update(i, value);
                            notify("已替换第 " + (i + 1) + " 段译文。");
                          }}
                        />
                        <Audition
                          index={i}
                          text={c.target}
                          target={target}
                          disabled={busy || saving}
                        />
                      </div>
                    </div>
                  ) : (
                    <span>{busy ? "翻译中…" : "等待翻译"}</span>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
      <div data-notice-slot />
      <div className="qt-foot">
        {cacheError ? (
          <Problem text="此浏览器无法暂存草稿，离开前请先下载译文。" />
        ) : (
          <span>
            {restored ? "已恢复上次草稿。" : ""}
            {shouldCache
              ? "草稿仅暂存在当前标签页，关闭前请下载或保存。"
              : file
                ? chars + " 字符 · 字幕在本机处理。"
                : "字幕在本机处理，每次最多 500 段、25,000 字符。"}
            {draft && " · " + draft.provider}
          </span>
        )}
        {!file && (
          <button className="text-button" onClick={() => go("start")}>
            <Film size={15} />
            从视频开始 <ArrowRight size={15} />
          </button>
        )}
        {file && draft && (
          <button
            className="text-button"
            onClick={() => input.current?.click()}
            disabled={busy}
          >
            更换文件
          </button>
        )}
      </div>
      {proof && draft && (
        <Proofread
          cues={cues}
          locale={target}
          editable={canEdit && !busy}
          close={() => openProof(false)}
          locate={jumpTo}
          apply={replaceWords}
        />
      )}
      {clip && (
        <Modal title="粘贴字幕或对白" onClose={() => setClip(false)}>
          <div className="form">
            <Field label="SRT、VTT 或每行一句的纯文本">
              <textarea
                data-initial-focus=""
                rows={8}
                placeholder={"Hola, ¿cómo estás?\nGracias por tu ayuda."}
                value={paste}
                onChange={(e) => {
                  setPaste(e.target.value);
                  setPasteError("");
                }}
              />
            </Field>
            <small>
              纯文本按每行 3 秒分配参考时间，字幕文件会保留原时间码。
            </small>
            <Problem text={pasteError} />
            <div className="actions end">
              <button onClick={() => setClip(false)}>取消</button>
              <button
                className="primary"
                disabled={!paste.trim()}
                onClick={insert}
              >
                导入对白
              </button>
            </div>
          </div>
        </Modal>
      )}
      {saving && (
        <SaveTranslation
          w={w}
          cues={cues}
          source={source}
          target={target}
          preferredEpisode={attach}
          start={startWithDraft}
          close={() => {
            setSaving(false);
            if (attach) go("convert");
          }}
          saved={async (loc, version) => {
            if (attach) setCompletedAttach(attach);
            setSaving(false);
            markSaved();
            onDirty(false);
            try {
              await refresh();
              go("produce/" + loc);
              notify("已保存" + langs[target] + "字幕 V" + version + "。");
            } catch {
              setError("字幕已保存在剧集内。刷新工作区后可打开新版本。");
            }
          }}
        />
      )}
    </div>
  );
}
