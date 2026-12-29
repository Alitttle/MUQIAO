import type { Lang } from "./site-language";

// Text only. Keep the locale keys and the speaker names aligned with the sample script.
type Intro = {
  title: string;
  lead: string;
  tryDemo: string;
  file: string;
  episode: string;
  audio: string;
  play: string;
  looking: string;
  sample: string;
  voices: string[];
};
export const landingCopy: Record<Lang, Intro> = {
  zh: {
    title: "同一幕戏，四种语言。",
    lead: "翻译短剧字幕，按角色配音，再把声音和画面合成一集。切换语言，听听同一句台词的不同版本。",
    tryDemo: "用样片开始制作",
    file: "翻译字幕文件",
    episode: "末班站台",
    audio: "配音与字幕",
    play: "播放精剪",
    looking: "点击台词，跳到对应画面",
    sample: "第一集 · 遗落的车票",
    voices: ["英语", "葡萄牙语", "西班牙语", "日语"],
  },
  en: {
    title: "One scene, four languages.",
    lead: "Translate subtitles, dub each role and render the episode. Switch languages to hear the same scene in four voices.",
    tryDemo: "Edit a sample episode",
    file: "Translate subtitles",
    episode: "The Last Platform",
    audio: "Audio and subtitles",
    play: "Play preview",
    looking: "Select a line to jump to the scene",
    sample: "Episode 1 · The Lost Ticket",
    voices: ["English", "Portuguese", "Spanish", "Japanese"],
  },
  "es-MX": {
    title: "Una escena, cuatro idiomas.",
    lead: "Traduce subtítulos, dobla a cada personaje y exporta el episodio. Cambia de idioma para escuchar la misma escena.",
    tryDemo: "Editar el ejemplo",
    file: "Traducir subtítulos",
    episode: "El último andén",
    audio: "Audio y subtítulos",
    play: "Ver avance",
    looking: "Elige una frase para ir a la escena",
    sample: "Episodio 1 · El boleto perdido",
    voices: ["Inglés", "Portugués", "Español", "Japonés"],
  },
  "pt-BR": {
    title: "Uma cena, quatro idiomas.",
    lead: "Traduza as legendas, dê voz a cada personagem e exporte o episódio. Troque o idioma para ouvir a mesma cena.",
    tryDemo: "Editar o exemplo",
    file: "Traduzir legendas",
    episode: "A última plataforma",
    audio: "Áudio e legendas",
    play: "Ver prévia",
    looking: "Selecione uma fala para ir à cena",
    sample: "Episódio 1 · A passagem perdida",
    voices: ["Inglês", "Português", "Espanhol", "Japonês"],
  },
  "ja-JP": {
    title: "ひとつの場面を、4言語で。",
    lead: "字幕の翻訳から、登場人物ごとの吹き替え、映像の書き出しまで。言語を切り替えて、同じセリフを聴き比べてください。",
    tryDemo: "サンプルを編集",
    file: "字幕を翻訳",
    episode: "終電のホーム",
    audio: "音声と字幕",
    play: "予告編を再生",
    looking: "セリフを選んで該当シーンへ",
    sample: "第1話 · 忘れられた切符",
    voices: ["英語", "ポルトガル語", "スペイン語", "日本語"],
  },
};
