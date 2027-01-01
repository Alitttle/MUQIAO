import type { Lang } from "./site-language";

// Text only. Keep the locale keys and the speaker names aligned with the sample script.
type Intro = {
  title: [string, string];

  file: string;
  episode: string;
  audio: string;
  play: string;

  sample: string;
  voices: string[];
};
export const landingCopy: Record<Lang, Intro> = {
  zh: {
    title: ["AI 短剧出海", "本地化工作台"],

    file: "只翻译字幕",
    episode: "末班站台",
    audio: "配音与字幕",
    play: "播放精剪",

    sample: "第一集 · 遗落的车票",
    voices: ["英语", "葡萄牙语", "西班牙语", "日语"],
  },
  en: {
    title: ["AI localization", "for short dramas"],

    file: "Translate subtitles",
    episode: "The Last Platform",
    audio: "Audio and subtitles",
    play: "Play preview",

    sample: "Episode 1 · The Lost Ticket",
    voices: ["English", "Portuguese", "Spanish", "Japanese"],
  },
  "es-MX": {
    title: ["Microdramas", "en otros idiomas"],

    file: "Traducir subtítulos",
    episode: "El último andén",
    audio: "Audio y subtítulos",
    play: "Ver avance",

    sample: "Episodio 1 · El boleto perdido",
    voices: ["Inglés", "Portugués", "Español", "Japonés"],
  },
  "pt-BR": {
    title: ["Séries curtas", "em outros idiomas"],

    file: "Traduzir legendas",
    episode: "A última plataforma",
    audio: "Áudio e legendas",
    play: "Ver prévia",

    sample: "Episódio 1 · A passagem perdida",
    voices: ["Inglês", "Português", "Espanhol", "Japonês"],
  },
  "ja-JP": {
    title: ["ショートドラマを", "AIで多言語化"],

    file: "字幕を翻訳",
    episode: "終電のホーム",
    audio: "音声と字幕",
    play: "予告編を再生",

    sample: "第1話 · 忘れられた切符",
    voices: ["英語", "ポルトガル語", "スペイン語", "日本語"],
  },
};
