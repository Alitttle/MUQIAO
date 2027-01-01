import { Languages, Paperclip, X } from "lucide-react";
import { useRef } from "react";
import { sources, type Sheet } from "./subtitleFiles";
import { langs } from "./api";
import { Field } from "./ui";
import { SourceLanguage } from "./SourceLanguage";

export const isSub = (file: File) => /\.(srt|vtt)$/i.test(file.name);

export function splitSelection(files: FileList) {
  const all = Array.from(files);
  const videos = all.filter((f) => /\.(mp4|mov|mkv|webm)$/i.test(f.name));
  const subtitles = all.filter(isSub);
  if (videos.length + subtitles.length !== all.length)
    throw Error("请选择 SRT、VTT 字幕或 MP4、MOV、MKV、WebM 视频。");
  if (videos.length > 1 || subtitles.length > 1)
    throw Error(
      "一次可选择一集视频和一份字幕。多个视频请在项目工作台批量上传。",
    );
  return { video: videos[0], subtitle: subtitles[0] };
}
export function attachment(
  sheet: Sheet,
  original: string,
  target: string,
  linked: boolean,
) {
  const same = target.split("-")[0] === sheet.source;
  const words = linked
    ? sheet.drafts[sheet.source + "/" + target]?.words
    : null;
  if (
    linked &&
    (!words ||
      words.length !== sheet.lines.length ||
      words.some((w) => !w.trim()))
  )
    throw Error("译稿中有缺失的译文。请回到字幕快译核对。");
  return {
    action: linked || same ? "import" : "translate",
    original_language: original,
    source: sheet.source,
    segments: sheet.lines.map((c, i) => ({
      ...c,
      lang: sheet.source,
      target: words?.[i] ?? (same ? c.source : ""),
    })),
  };
}

export function PairedSubtitles({
  sheet,
  linked,
  disabled,
  attach,
  original,
  setOriginal,
  changeSource,
  reading,
  drop,
}: {
  sheet?: Sheet | null;
  linked: boolean;
  reading: boolean;
  drop: (files: FileList) => void;
  disabled: boolean;
  attach: (file?: File) => void;
  original: string;
  setOriginal: (language: string) => void;
  changeSource: (language: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div
      className={!linked && sheet ? "qs-subtitle qs-two-langs" : "qs-subtitle"}
    >
      {!linked && !sheet && (
        <>
          <input
            type="file"
            accept=".srt,.vtt"
            aria-label="随视频导入字幕文件"
            className="sr-only"
            ref={input}
            disabled={disabled || reading}
            onChange={(e) => {
              const selected = e.currentTarget.files?.[0];
              if (selected) attach(selected);
              e.currentTarget.value = "";
            }}
          />
          <button
            type="button"
            className="qs-sub-file"
            disabled={disabled || reading}
            onClick={() => input.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (!disabled && !reading) drop(e.dataTransfer.files);
            }}
          >
            <Paperclip size={16} />{" "}
            {reading ? "读取中…" : "选择或拖入 SRT / VTT"}
          </button>
          <small>也可以先打开编辑器，稍后再导入。</small>
        </>
      )}
      {sheet && (
        <>
          {!linked && (
            <>
              <div className="qs-attachment">
                <Languages size={18} />
                <span>
                  <strong>{sheet.file}</strong>
                  <small>{sheet.lines.length} 段 · 保留原时间码</small>
                </span>
                <button
                  type="button"
                  className="icon"
                  disabled={disabled}
                  aria-label="移除随片字幕"
                  onClick={() => attach()}
                >
                  <X size={16} />
                </button>
              </div>
              <Field label="字幕原文语言">
                <select
                  aria-label="字幕原文语言"
                  value={sheet.source}
                  disabled={disabled}
                  onChange={(e) => changeSource(e.target.value)}
                >
                  <option value="">请选择字幕语言</option>
                  {sources.map((lang) => (
                    <option key={lang} value={lang}>
                      {langs[lang]}
                    </option>
                  ))}
                </select>
              </Field>
            </>
          )}
          <Field label="视频原声语言">
            <SourceLanguage
              label="视频原声语言"
              value={original}
              onChange={setOriginal}
              disabled={disabled}
              placeholder={linked ? "稍后确认" : "选择原声语言"}
              allowSilent
            />
          </Field>
          {!original && sheet.source && (
            <button
              className="text-button qs-match"
              type="button"
              disabled={disabled}
              onClick={() =>
                setOriginal(sheet.source === "zh" ? "zh-CN" : sheet.source)
              }
            >
              原声也是{langs[sheet.source]}
            </button>
          )}
          {original &&
            original.split("-")[0] !== sheet.source &&
            sheet.source && (
              <small>
                保留
                {original === "und"
                  ? "无对白标记"
                  : (langs[original] || original) + "原声信息"}
                ，按{langs[sheet.source]}字幕处理。
              </small>
            )}
        </>
      )}
    </div>
  );
}
