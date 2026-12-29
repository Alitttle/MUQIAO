import { ChevronDown } from "lucide-react";
import {
  languageKeys,
  localized,
  siteLanguages,
  type Lang,
} from "./site-language";
import "./language-picker.css";

export function LanguagePicker({
  lang,
  onChange,
}: {
  lang: Lang;
  onChange: (next: Lang) => void;
}) {
  return (
    <label className="mq-language-picker">
      <span className="mq-language-value" aria-hidden="true">
        <span lang={siteLanguages[lang].tag}>{siteLanguages[lang].short}</span>
        <ChevronDown size={13} />
      </span>
      <select
        aria-label={localized(lang)("选择语言", "Choose language")}
        value={lang}
        onChange={(event) => onChange(event.currentTarget.value as Lang)}
      >
        {languageKeys.map((key) => (
          <option key={key} value={key} lang={siteLanguages[key].tag}>
            {siteLanguages[key].name}
          </option>
        ))}
      </select>
    </label>
  );
}
