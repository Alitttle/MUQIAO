import { useState } from "react";
import { langs } from "./api";

export function SourceLanguage({
  value,
  onChange,
  disabled = false,
  placeholder = "请选择语言",
  perCue = false,
  allowSilent = false,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
  perCue?: boolean;
  allowSilent?: boolean;
  label?: string;
}) {
  const [custom, setCustom] = useState(false);
  const options = [
    "zh-CN",
    "en",
    "es",
    "pt",
    "ja",
    "fr",
    "ko",
    ...(perCue ? [] : ["mixed"]),
    ...(allowSilent ? ["und"] : []),
  ];
  if (value && !options.includes(value)) options.push(value);
  return (
    <>
      <select
        aria-label={label}
        disabled={disabled}
        value={custom ? "custom" : value}
        onChange={(e) => {
          const next = e.target.value;
          setCustom(next === "custom");
          onChange(next === "custom" ? "" : next);
        }}
      >
        <option value="">{placeholder}</option>
        {options.map((code) => (
          <option value={code} key={code}>
            {allowSilent && code === "und"
              ? "无对白或无法确定"
              : langs[code] || code}
          </option>
        ))}
        <option value="custom">其他语言…</option>
      </select>
      {custom && (
        <input
          disabled={disabled}
          aria-label="其他语言代码"
          maxLength={32}
          placeholder="例如 de、it"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </>
  );
}
