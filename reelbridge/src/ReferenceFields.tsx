import { useState } from "react";
import { Plus, X } from "lucide-react";
import { langs } from "./api";
import { Audition } from "./Audition";
import { Field } from "./ui";

// Keep the historical text format for imports and the API. Projects that use
// custom notation open in the text editor; unrecognised lines are never dropped.
const locales = ["es-MX", "en-US", "pt-BR", "ja-JP"];
const examples: Record<string, string> = {
  "es-MX": "¿Todavía está aquí el último tren?",
  "en-US": "Is the last train still here?",
  "ja-JP": "終電はもう出ましたか？",
  "pt-BR": "O último trem ainda está aqui?",
};
type Entry = { id: string; scope: string; name: string; result: string };
const newRow = (scope: string, voice = false): Entry => ({
  id: crypto.randomUUID(),
  scope,
  name: "",
  result: voice ? "A" : "",
});

function parse(text: string, voice: boolean) {
  const rows: Entry[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    if (voice) {
      const m = /^(.+?)\s*=\s*([AB])\s*$/.exec(line);
      if (!m || !m[1].trim() || m[1].trim().length > 80) return null;
      rows.push({ ...newRow("*"), name: m[1].trim(), result: m[2] });
    } else {
      const m = /^\s*([\w*-]+)\s*\|\s*([^=]+?)\s*=\s*(.+)$/.exec(line);
      if (
        !m ||
        !["*", ...locales].includes(m[1]) ||
        !m[2].trim() ||
        !m[3].trim()
      )
        return null;
      rows.push({ ...newRow(m[1]), name: m[2].trim(), result: m[3].trim() });
    }
  }
  return rows;
}
export function checkGlossary(text: string) {
  if (text.length > 6000) throw Error("术语合计最多 6,000 字，请删减后保存。");
  const list = parse(text, false);
  if (!list) return; // Preserve existing project notes with their own notation.
  const used = new Map<string, number>();
  for (const [i, row] of list.entries()) {
    const key = row.scope + "|" + row.name.toLowerCase();
    if (used.has(key))
      throw Error(
        "第 " +
          used.get(key) +
          " 和第 " +
          (i + 1) +
          " 条在同一市场重复设置了「" +
          row.name +
          "」，请只保留一条。",
      );
    used.set(key, i + 1);
  }
}
export function getVoices(text: string) {
  const items = parse(text, true);
  if (!items)
    throw Error("请补齐角色名和声线。每个名字最多 80 字，声线可选 A 或 B。");
  if (items.length > 100) throw Error("请将角色数量控制在 100 位内。");
  const voices: Record<string, string> = Object.create(null);
  for (const row of items) {
    if (row.name in voices)
      throw Error("角色「" + row.name + "」有多个声线设置，请只保留一项。");
    voices[row.name] = row.result;
  }
  return voices;
}
export function ReferenceFields({
  value,
  change,
  voice = false,
  markets,
  disabled = false,
}: {
  value: string;
  change: (next: string) => void;
  voice?: boolean;
  markets: string[];
  disabled?: boolean;
}) {
  const [parsed] = useState(() => parse(value, voice));
  const [rows, setRows] = useState<Entry[]>(parsed ?? []);
  const [textMode, setTextMode] = useState(!parsed);
  const [sample, setSample] = useState(markets[0] || "ja-JP");
  const [issue, warn] = useState("");
  function push(next: Entry[]) {
    warn("");
    setRows(next);
    change(
      next
        .map(
          (r) =>
            (voice ? "" : r.scope + " | ") +
            r.name.trim() +
            " = " +
            r.result.trim(),
        )
        .join("\n"),
    );
  }
  function patch(id: string, fields: Partial<Entry>) {
    push(rows.map((r) => (r.id === id ? { ...r, ...fields } : r)));
  }
  function toggle() {
    if (textMode) {
      const list = parse(value, voice);
      if (!list) {
        warn(
          voice
            ? "请按示例补齐每行的角色名和声线，再切换到表格。"
            : "有些行暂时无法转成表格。请核对格式，或保留原文继续编辑。",
        );
        return;
      }
      setRows(list);
    }
    warn("");
    setTextMode(!textMode);
  }
  const label = voice ? "角色声线" : "术语与地区译法";
  return (
    <div className={"mq-reference" + (voice ? " is-voice" : "")}>
      <div className="mq-ref-title">
        <strong>{label}</strong>
        {voice && !textMode && !disabled && (
          <select
            value={sample}
            aria-label="声线试听语言"
            onChange={(e) => setSample(e.currentTarget.value)}
          >
            {locales.map((l) => (
              <option value={l} key={l}>
                {langs[l]}试听
              </option>
            ))}
          </select>
        )}
        <button type="button" onClick={toggle} className="text-button">
          {textMode ? "表格编辑" : "按行编辑"}
        </button>
      </div>
      {textMode ? (
        <>
          <Field
            label={
              voice
                ? "每行填写一个角色，如 林夏 = A"
                : "每行填写一个译法，如 ja-JP | Lin Xia = リン・シア"
            }
          >
            <textarea
              rows={6}
              value={value}
              maxLength={voice ? 8500 : 6000}
              readOnly={disabled}
              onChange={(e) => {
                warn("");
                change(e.target.value);
              }}
            />
          </Field>
        </>
      ) : (
        <>
          <p>
            {voice
              ? "同名角色共用声线。可先试听 A 和 B，再给不同角色分配声音。"
              : "地区译法优先于所有市场的通用译法。只影响后续翻译，已保存的版本不变。"}
          </p>
          {rows.length > 0 && (
            <div className="mq-ref-rows">
              {rows.map((r, i) => {
                const name = (voice ? "角色" : "术语") + (i + 1);
                return (
                  <div className="mq-ref-entry" key={r.id}>
                    {!voice && (
                      <select
                        disabled={disabled}
                        aria-label={name + "的适用市场"}
                        value={r.scope}
                        onChange={(e) => patch(r.id, { scope: e.target.value })}
                      >
                        <option value="*">所有市场</option>
                        {locales.map((l) => (
                          <option key={l} value={l}>
                            {langs[l]}
                          </option>
                        ))}
                      </select>
                    )}
                    <input
                      aria-label={name + (voice ? "的名字" : "的原文")}
                      type="text"
                      placeholder={voice ? "角色名" : "原词"}
                      disabled={disabled}
                      maxLength={voice ? 80 : 6000}
                      required
                      value={r.name}
                      onChange={(e) => patch(r.id, { name: e.target.value })}
                      pattern={voice ? undefined : "[^=]+"}
                      title={voice ? undefined : "原词不能包含等号"}
                    />
                    {voice ? (
                      <select
                        disabled={disabled}
                        aria-label={name + "的声线"}
                        value={r.result}
                        onChange={(e) =>
                          patch(r.id, { result: e.target.value })
                        }
                      >
                        <option value="A">声线 A</option>
                        <option value="B">声线 B</option>
                      </select>
                    ) : (
                      <input
                        type="text"
                        placeholder="译法"
                        required
                        value={r.result}
                        disabled={disabled}
                        aria-label={name + "的译法"}
                        onChange={(e) =>
                          patch(r.id, { result: e.target.value })
                        }
                      />
                    )}
                    {voice && !disabled && (
                      <Audition
                        text={examples[sample]}
                        voice={r.result}
                        target={sample}
                        index={i}
                      />
                    )}
                    {!disabled && (
                      <button
                        type="button"
                        className="icon"
                        aria-label={"删除" + name}
                        onClick={() =>
                          push(rows.filter((item) => item.id !== r.id))
                        }
                      >
                        <X size={15} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {disabled && !rows.length && <small>暂无设置</small>}
          {!disabled && (
            <button
              className="mq-ref-add"
              type="button"
              onClick={(e) => {
                const parent = e.currentTarget.parentElement;
                push([...rows, newRow(markets[0] || "*", voice)]);
                requestAnimationFrame(() =>
                  parent
                    ?.querySelector<HTMLInputElement>(
                      ".mq-ref-entry:last-child input",
                    )
                    ?.focus(),
                );
              }}
            >
              <Plus size={15} />
              {voice ? "添加角色" : "添加术语"}
            </button>
          )}
        </>
      )}
      {(issue || (!voice && value.length > 6000)) && (
        <small role="alert">
          {issue || "术语合计最多 6,000 字，请删减后保存。"}
        </small>
      )}
    </div>
  );
}
