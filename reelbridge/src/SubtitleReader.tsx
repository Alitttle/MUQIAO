import { useEffect, useMemo, useRef, useState } from "react";
import { detail, langs } from "./api";
import {
  blank,
  checkFile,
  readSheet,
  sources,
  stamp,
  type Sheet,
} from "./subtitleFiles";
import { Field, Modal, Problem } from "./ui";
import "./subtitle-reader.css";

const encodings: Record<string, string> = {
  "utf-8": "UTF-8",
  "utf-16le": "UTF-16 LE",
  "utf-16be": "UTF-16 BE",
  "windows-1252": "西欧 · Windows-1252",
  shift_jis: "日语 · Shift JIS",
  gb18030: "简体中文 · GB18030",
  big5: "繁体中文 · Big5",
  "euc-kr": "韩语 · EUC-KR",
};
type Options = {
  prior: Sheet;
  studio?: { total: number; original: string };
  paired?: boolean;
};
type Selection = {
  name: string;
  bytes: Uint8Array;
  encoding: string;
  options: Options;
  resume: (sheet: Sheet | null) => void;
};

function decode(bytes: Uint8Array, encoding: string) {
  let raw: string;
  try {
    raw = new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    throw new Error("当前编码无法读取文件，请换一种编码预览。");
  }
  if (/[\x00-\x08\x0B\x0E-\x1F\uFFFD]/.test(raw))
    throw Error("内容中有无法识别的字符，请核对文件编码。");
  return raw;
}

function detect(bytes: Uint8Array, name: string) {
  const [a, b, c, d] = bytes;
  if (a === 0xff && b === 0xfe) return "utf-16le";
  if (a === 0xfe && b === 0xff) return "utf-16be";
  if (!b && !d && a && c) return "utf-16le";
  if (!a && !c && b && d) return "utf-16be";
  try {
    decode(bytes, "utf-8");
    return "utf-8";
  } catch {
    if (/[._-]ja([_-]jp)?\./i.test(name)) return "shift_jis";
    if (/[._-]zh[_-](tw|hk)\./i.test(name)) return "big5";
    if (/[._-]zh([_-]cn)?\./i.test(name)) return "gb18030";
    if (/[._-]ko([_-]kr)?\./i.test(name)) return "euc-kr";
    return "windows-1252";
  }
}

function readContent(raw: string, name: string, options: Options) {
  const sheet = readSheet(raw, name, options.prior, false, !!options.studio);
  if (options.paired || options.studio) {
    const invalid = sheet.lines.findIndex(
      (c, i) => i > 0 && c.start < sheet.lines[i - 1].end,
    );
    if (invalid >= 0)
      throw Error(
        "第 " + (invalid + 1) + " 段与上一段时间重叠。请先核对这两段的时间码。",
      );
  }
  if (options.studio) {
    const total = options.studio.total;
    const index = sheet.lines.findIndex((c) => c.end > total);
    if (index >= 0)
      throw Error(
        "第 " +
          (index + 1) +
          " 段结束于 " +
          stamp(sheet.lines[index].end) +
          "，已超出片长 " +
          stamp(total) +
          "。请核对剧集和时间码。",
      );
  }
  return sheet;
}

function SubtitlePreview({
  pending,
  finish,
}: {
  pending: Selection;
  finish: (result: Sheet | null) => void;
}) {
  const { name, bytes, options } = pending;
  const [encoding, change] = useState(pending.encoding);
  const [chosen, setLanguage] = useState("");
  const { sheet, warning } = useMemo(() => {
    try {
      return {
        sheet: readContent(decode(bytes, encoding), name, options),
        warning: "",
      };
    } catch (e) {
      return { sheet: null, warning: detail(e) };
    }
  }, [bytes, encoding, name, options]);
  const original = options.studio?.original;
  const language = chosen || sheet?.source || "";
  const requireLanguage = !!options.studio || !options.paired;
  return (
    <Modal
      title={options.studio ? "导入原文字幕" : "核对字幕编码"}
      onClose={() => finish(null)}
    >
      <div className="mq-subtitle-reader">
        <p>{name}</p>
        {pending.encoding !== "utf-8" && (
          <p>这份字幕使用其他编码。请核对下方文字，若有乱码可切换编码。</p>
        )}
        <Field label="文件编码">
          <select
            value={encoding}
            onChange={(e) => {
              change(e.currentTarget.value);
              setLanguage("");
            }}
          >
            {Object.entries(encodings).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        {sheet && (
          <>
            <Field label="文件原文语言">
              <select
                value={language}
                onChange={(e) => setLanguage(e.currentTarget.value)}
              >
                <option disabled value="">
                  请选择原文语言
                </option>
                {sources.map((code) => (
                  <option key={code} value={code}>
                    {langs[code]}
                  </option>
                ))}
              </select>
            </Field>
            <div className="mq-read-example">
              <small>
                共 {sheet.lines.length} 段 · {stamp(sheet.lines[0].start)} –{" "}
                {stamp(sheet.lines.at(-1)!.end)}
              </small>
              {sheet.lines.slice(0, 3).map((c) => (
                <div key={c.key} lang={language}>
                  {c.source}
                </div>
              ))}
            </div>
            {options.studio && (
              <p>
                本集原声仍为{original && (langs[original] || original)}
                。导入后只替换当前编辑区，保留时间码和已保存的版本，保存前可以撤销。
              </p>
            )}
          </>
        )}
        {warning && <Problem text={warning} />}
        <div className="actions">
          <button className="text-button" onClick={() => finish(null)}>
            取消
          </button>
          <button
            className="primary"
            disabled={!sheet || (!language && requireLanguage)}
            onClick={() =>
              sheet &&
              finish({
                ...sheet,
                source: language,
                lines: sheet.lines.map((c) => ({ ...c, lang: language })),
              })
            }
          >
            {options.studio ? "载入编辑区" : "确认导入"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

// Keep file bytes in memory only until the user has confirmed the preview.
// An unambiguous UTF-8 input takes the direct path in quick and paired modes.
export function useSubtitleReader() {
  const [selection, setSelection] = useState<Selection | null>(null);
  const reading = useRef(0),
    awaiting = useRef<Selection | null>(null);
  useEffect(
    () => () => {
      reading.current++;
      awaiting.current?.resume(null);
    },
    [],
  );
  function finish(result: Sheet | null) {
    awaiting.current?.resume(result);
    awaiting.current = null;
    setSelection(null);
  }
  async function load(
    file: File,
    options: Options = { prior: blank() },
  ): Promise<Sheet | null> {
    const seq = ++reading.current;
    checkFile(file);
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (seq !== reading.current) return null;
    if (
      bytes.length > 4 &&
      bytes.filter((x) => x === 0).length > bytes.length * 0.7
    )
      throw Error("这个文件不像字幕，请选择 SRT 或 VTT 文本。");
    const encoding = detect(bytes, file.name);
    if (encoding === "utf-8") {
      const sheet = readContent(decode(bytes, encoding), file.name, options);
      if (!options.studio) return sheet;
    }
    return new Promise((resolve) => {
      awaiting.current?.resume(null);
      const pending = {
        name: file.name,
        bytes,
        options,
        encoding,
        resume: resolve,
      };
      awaiting.current = pending;
      setSelection(pending);
    });
  }
  return {
    load,
    dialog: selection && (
      <SubtitlePreview pending={selection} finish={finish} />
    ),
  };
}
