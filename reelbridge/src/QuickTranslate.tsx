import { Audition } from "./Audition";
import { useTranslationMode } from "./TranslationMode";
import { SaveTranslation } from "./SaveTranslation";
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Download,
  FileText,
  Languages,
  LoaderCircle,
  Upload,
  X,
} from "lucide-react";
import script from "../samples/script.json";
import {
  api,
  detail,
  duration,
  langs,
  parseSubs,
  suspectTranslation,
  type Cue,
  type Workspace,
} from "./api";
import { Field, Problem, Title, type Navigate, type Notify } from "./ui";
import "./quick-translate.css";

function timecode(ms: number, format: string) {
  const pad = (n: number, len = 2) => String(Math.floor(n)).padStart(len, "0");
  return (
    pad(ms / 3600000) +
    ":" +
    pad((ms / 60000) % 60) +
    ":" +
    pad((ms / 1000) % 60) +
    (format === "srt" ? "," : ".") +
    pad(ms % 1000, 3)
  );
}
function saveFile(name: string, format: string, cues: Cue[]) {
  const lines = cues.map((c, i) => {
    const text = c.target
      .trim()
      .replace(/\n\s*\n/g, "\n")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
    return [
      i + 1,
      timecode(c.start, format) + " --> " + timecode(c.end, format),
      text,
    ].join("\n");
  });
  const content =
    (format === "vtt" ? "WEBVTT\n\n" : "") + lines.join("\n\n") + "\n";
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([content], {
      type:
        format === "vtt"
          ? "text/vtt;charset=utf-8"
          : "application/x-subrip;charset=utf-8",
    }),
  );
  a.download = name + "." + format;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
export function QuickTranslate({
  w,
  onDirty,
  notify,
  go,
  refresh,
}: {
  w: Workspace;
  onDirty: (v: boolean) => void;
  notify: Notify;
  go: Navigate;
  refresh: () => Promise<void>;
}) {
  const [saving, setSaving] = useState(false);
  const { mode, control } = useTranslationMode(w.context_mt);
  const [elapsed, setElapsed] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState("");
  const [source, setSource] = useState("es"),
    [target, setTarget] = useState("ja-JP");
  const [cues, setCues] = useState<Cue[]>([]);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [provider, setProvider] = useState("");
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!busy) return;
    const started = Date.now();
    setElapsed(0);
    const interval = window.setInterval(
      () => setElapsed(Math.floor((Date.now() - started) / 1000)),
      1000,
    );
    return () => clearInterval(interval);
  }, [busy]);
  const canEdit = w.user.role === "Owner" || w.user.role === "Editor";
  const same = target.split("-")[0] === source;
  const missing = cues.findIndex((c) => !c.target.trim());
  const suspect = suspectTranslation(cues, target);
  const wrong = suspect >= 0;
  const chars = cues.reduce((n, c) => n + c.source.length, 0);
  useEffect(() => {
    onDirty(dirty || busy);
    return () => onDirty(false);
  }, [dirty, busy, onDirty]);
  function reset() {
    if (dirty && !confirm("当前译文尚未下载，确定清空吗？")) return false;
    setDirty(false);
    setProvider("");
    setError("");
    setCues([]);
    setFile("");
    return true;
  }
  function demo() {
    if (!reset()) return;
    setSource("es");
    setTarget("ja-JP");
    setFile("末班站台-01.es.srt");
    setCues(
      script[0].lines.map(([start, end, speaker, , es], i) => ({
        key: "s" + i,
        start: +start,
        end: +end,
        speaker: String(speaker),
        source: String(es),
        target: "",
        lang: "es",
      })),
    );
  }
  async function load(file?: File) {
    if (!file || busy) return;
    setError("");
    try {
      if (!/\.(srt|vtt)$/i.test(file.name))
        throw Error("请选择 .srt 或 .vtt 字幕文件。");
      if (file.size > 1048576) throw Error("文件超过 1 MiB，请按剧集拆分。");
      const raw = await file.text();
      if (raw.includes("�"))
        throw Error("无法按 UTF-8 读取，请转换文件编码后重试。");
      const rows = parseSubs(raw, source);
      if (
        rows.length > 500 ||
        rows.reduce((a, c) => a + c.source.length, 0) > 25000
      )
        throw Error("请将文件拆分为每份最多 500 段、25,000 个字符。");
      if (!reset()) return;
      const hint = file.name
        .match(/[._-](en|es|pt|zh|ja|ko|fr)(?:-[a-z]{2})?\.(?:srt|vtt)$/i)?.[1]
        ?.toLowerCase();
      const text = rows
        .map((r) => r.source)
        .join(" ")
        .slice(0, 3000);
      const suggested =
        hint ||
        (/[ぁ-ゖァ-ヺ]/.test(text)
          ? "ja"
          : /[가-힣]/.test(text)
            ? "ko"
            : /[一-鿿]/.test(text)
              ? "zh"
              : /[¿¡ñ]|\b(hola|gracias|dónde|buenos|días|usted|quiero|tren)\b/i.test(
                    text,
                  )
                ? "es"
                : /[ãõ]|\b(você|obrigad[ao]|não)\b/i.test(text)
                  ? "pt"
                  : /\b(merci|bonjour|vous|nous)\b/i.test(text)
                    ? "fr"
                    : /\b(hello|thank|the|where|when|good|you)\b/i.test(text)
                      ? "en"
                      : "");
      if (suggested) setSource(suggested);
      setFile(file.name);
      setCues(rows);
    } catch (e) {
      setError(detail(e));
    } finally {
      if (input.current) input.current.value = "";
    }
  }
  async function translate() {
    if (!file || busy || same || !canEdit) return;
    if (dirty && !confirm("重新翻译会替换当前译文，继续吗？")) return;
    setBusy(true);
    setError("");
    try {
      const next = await api<{ segments: Cue[]; provider: string }>(
        "/subtitles/translate",
        "POST",
        {
          source,
          target,
          translation_mode: mode,
          segments: cues.map((c) => ({ ...c, lang: source, target: "" })),
        },
      );
      setCues(next.segments);
      setProvider(next.provider);
      setDirty(true);
    } catch (e) {
      setError(detail(e));
    } finally {
      setBusy(false);
    }
  }
  function change(set: (s: string) => void, value: string) {
    if (dirty && !confirm("切换语言会清空当前译文，继续吗？")) return;
    set(value);
    setDirty(false);
    setProvider("");
    setError("");
    setCues(cues.map((c) => ({ ...c, target: "" })));
  }
  function download(format: string) {
    if (missing >= 0 || wrong) return;
    saveFile(file.replace(/\.[^.]+$/, "") + "." + target, format, cues);
    setDirty(false);
    notify("已发起下载。原字幕文件保持不变。");
  }
  return (
    <div className="qt">
      <Title
        title="字幕快译"
        sub="只需字幕文件。翻译后可逐句修改，导出时保留原时间码。"
      >
        {provider ? (
          <button
            className="primary"
            disabled={busy || missing >= 0 || wrong}
            onClick={() => setSaving(true)}
          >
            保存到剧集 <ArrowRight size={15} />
          </button>
        ) : (
          <button onClick={() => go("projects")}>
            给视频配音 <ArrowRight size={15} />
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
        onChange={(e) => load(e.target.files?.[0])}
      />
      <section className="qt-bar">
        <Field label="原文语言">
          <select
            value={source}
            disabled={busy}
            onChange={(e) => change(setSource, e.target.value)}
          >
            {["es", "en", "pt", "ja", "zh", "fr", "ko"].map((l) => (
              <option key={l} value={l}>
                {langs[l]}
              </option>
            ))}
          </select>
        </Field>
        <ArrowRight size={18} aria-hidden="true" />
        <Field label="翻译成">
          <select
            value={target}
            disabled={busy}
            onChange={(e) => change(setTarget, e.target.value)}
          >
            {Object.keys(w.markets).map((l) => (
              <option key={l} value={l}>
                {langs[l]} · {w.markets[l]}
              </option>
            ))}
          </select>
        </Field>
        <button
          className="primary"
          disabled={!file || same || busy || !canEdit}
          onClick={translate}
        >
          {busy ? (
            <LoaderCircle className="qt-spin" size={16} />
          ) : (
            <Languages size={17} />
          )}
          {busy
            ? "正在翻译…"
            : (provider ? "重新翻译为" : "一键翻译为") + langs[target]}
        </button>
      </section>
      <fieldset className="qt-options" disabled={busy}>
        {control}
      </fieldset>
      <Problem
        text={error || (same ? "原文和目标语言相同，请换一种语言。" : "")}
      />
      {!file ? (
        <section className="qt-empty">
          <button
            disabled={!canEdit}
            className="qt-drop"
            onClick={() => input.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (canEdit) void load(e.dataTransfer.files[0]);
            }}
          >
            <Upload size={27} />
            <strong>点击选择或拖入字幕文件</strong>
            <span>UTF-8 编码的 SRT 或 VTT，最多 1 MiB</span>
            <small>每次最多 500 段，共 25,000 个字符</small>
          </button>
          <div>
            <h2>试译《末班站台》</h2>
            <p>
              从第一集的六句西班牙语对白开始。选好语言，翻译并核对后即可下载。
            </p>
            <button disabled={!canEdit} onClick={demo}>
              <FileText size={15} />
              载入西语样例
            </button>
          </div>
        </section>
      ) : (
        <>
          <div className="qt-file">
            <div>
              <strong>{file}</strong>
              <small>
                {cues.length} 段 · {chars} 字符 · {duration(cues.at(-1)?.end)}{" "}
                结束
              </small>
            </div>
            <div className="actions">
              {provider &&
                ["srt", "vtt"].map((f) => (
                  <button
                    key={f}
                    onClick={() => download(f)}
                    disabled={busy || missing >= 0 || wrong}
                  >
                    <Download size={15} />
                    下载 {f.toUpperCase()}
                  </button>
                ))}
              <button
                className="icon"
                aria-label="移除字幕文件"
                disabled={busy}
                onClick={reset}
              >
                <X size={17} />
              </button>
            </div>
          </div>
          <p role="status" className="qt-note">
            {busy
              ? "正在本机翻译 " +
                cues.length +
                " 段对白 · 已用 " +
                elapsed +
                " 秒。请保持页面打开。"
              : !provider
                ? "请核对原文语言，再点击上方翻译按钮。"
                : wrong
                  ? "第 " + (suspect + 1) + " 段未检测到日文，请检查译文。"
                  : missing >= 0
                    ? "第 " + (missing + 1) + " 段译文为空，请补齐后再下载。"
                    : provider +
                      " · " +
                      (dirty
                        ? "请核对机器译稿，下载后再离开。"
                        : "如需继续校对，请在修改后重新下载。")}
          </p>
          <div className="qt-lines">
            {cues.map((c, i) => (
              <div className="qt-line" key={c.key}>
                <small>
                  {String(i + 1).padStart(2, "0")}　{timecode(c.start, "vtt")} –{" "}
                  {timecode(c.end, "vtt")}
                </small>
                <p lang={source}>{c.source}</p>
                {provider ? (
                  <div className="qt-output">
                    <textarea
                      lang={target}
                      disabled={busy}
                      aria-label={"第 " + (i + 1) + " 段译文"}
                      maxLength={1000}
                      value={c.target}
                      rows={2}
                      onChange={(e) => {
                        setDirty(true);
                        setCues(
                          cues.map((r, k) =>
                            k === i ? { ...r, target: e.target.value } : r,
                          ),
                        );
                      }}
                    />
                    <Audition
                      index={i}
                      text={c.target}
                      target={target}
                      disabled={busy || saving}
                    />
                  </div>
                ) : (
                  <span>{busy ? "翻译中…" : "待翻译"}</span>
                )}
              </div>
            ))}
          </div>
        </>
      )}
      <p className="qt-foot">
        字幕在本机处理。只有选择「保存到剧集」才会写入项目。请在离开前下载或保存译稿。
      </p>
      {saving && (
        <SaveTranslation
          w={w}
          cues={cues}
          source={source}
          target={target}
          close={() => setSaving(false)}
          saved={async (loc, version) => {
            setSaving(false);
            setDirty(false);
            onDirty(false);
            try {
              await refresh();
              go("studio/" + loc + "/text");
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
