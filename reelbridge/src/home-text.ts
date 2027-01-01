import type { Lang } from "./site-language";

// Keep the homepage text together so each locale can be edited independently.
type HomeText = {
  lead: string;
  video: string;
  watch: string;
  listenTitle: string;
  listenLead: string;
  subtitle: string;
  subtitleBody: string;
  trySix: string;
  download: string;
  steps: string;
  cast: string;
  castBody: string;
  lin: string;
  zhou: string;
  hear: string;
  stop: string;
  audition: string;
  enlarge: string;
  close: string;
  ending: string;
  workspace: string;
  openSample: string;
  source: string;
};
export const homeText: Record<Lang, HomeText> = {
  zh: {
    lead: "翻译字幕，试听四种语言的配音。让口型跟上新对白，再导出成片。",
    video: "导入视频",
    watch: "播放样片",
    listenTitle: "切换语言，听同一句对白。",
    listenLead:
      "选一行台词，画面会跳到那一刻。切换语种，可以从这句话的开头再听一遍。",
    subtitle: "只有字幕，也能直接翻译。",
    subtitleBody:
      "导入 SRT、VTT，或直接粘贴对白。逐句核对译文，原有时间码会保留。需要两种语言时，勾选双语导出就好。",
    trySix: "试译六句西语对白",
    download: "下载西语原稿",
    steps: "从一集原片到交付。",
    cast: "两个人，两种声音。",
    castBody:
      "为角色指定声线，后面的剧集可以接着用。也可以导入自己的录音，和生成的配音逐段搭配。",
    lin: "林夏",
    zhou: "周叔",
    hear: "试听",
    stop: "停止",
    audition: "试听语言",
    enlarge: "放大工作台截图",
    close: "关闭预览",
    ending: "从你的第一集开始。",
    workspace: "进入工作台",
    openSample: "用样片体验",
    source: "32 秒预告和三集正片均可切换语言。留意人物说话时的口型变化。",
  },
  en: {
    lead: "Translate subtitles, dub each character and sync their lips to the new dialogue before export.",
    video: "Import video",
    watch: "Play preview",
    listenTitle: "One line, four performances.",
    listenLead:
      "Pick a line to jump to the scene. Switch languages to replay that line from the beginning.",
    subtitle: "Just subtitles? Start there.",
    subtitleBody:
      "Open an SRT or VTT file, or paste your dialogue. Edit each translation without changing the original timing. Keep both languages with bilingual export.",
    trySix: "Try six lines in Spanish",
    download: "Download the Spanish SRT",
    steps: "From first cut to delivery.",
    cast: "Two roles, two voices.",
    castBody:
      "Assign a voice to a character and reuse it across episodes. Bring in your own recordings and mix them with generated voices, line by line.",
    lin: "Lin Xia",
    zhou: "Uncle Zhou",
    hear: "Listen",
    stop: "Stop",
    audition: "Voice language",
    enlarge: "Enlarge workspace view",
    close: "Close preview",
    ending: "Start with your first episode.",
    workspace: "Open workspace",
    openSample: "Open sample workspace",
    source:
      "Switch languages in the 32-second trailer or any episode and watch the speaker’s lips.",
  },
  "es-MX": {
    lead: "Traduce los subtítulos y sincroniza los labios de cada personaje con el nuevo doblaje.",
    video: "Importar video",
    watch: "Ver avance",
    listenTitle: "La misma frase en cuatro voces.",
    listenLead:
      "Elige una frase para ir a la escena. Cambia de idioma para oírla desde el principio.",
    subtitle: "También puedes traducir solo los subtítulos.",
    subtitleBody:
      "Abre un archivo SRT o VTT, o pega el diálogo. Edita cada frase sin alterar los tiempos originales. Puedes exportar los dos idiomas juntos.",
    trySix: "Probar con seis frases",
    download: "Descargar el SRT en español",
    steps: "Del primer corte a la entrega.",
    cast: "Dos personajes, dos voces.",
    castBody:
      "Asigna una voz a cada personaje y úsala en los demás episodios. Combina tus grabaciones con voces generadas, frase por frase.",
    lin: "Lin Xia",
    zhou: "Tío Zhou",
    hear: "Escuchar",
    stop: "Detener",
    audition: "Idioma de la voz",
    enlarge: "Ampliar la vista del editor",
    close: "Cerrar vista previa",
    ending: "Empieza con tu primer episodio.",
    workspace: "Abrir el espacio de trabajo",
    openSample: "Editar el ejemplo",
    source:
      "Cambia de idioma en el avance de 32 segundos o en los episodios y observa el movimiento de los labios.",
  },
  "pt-BR": {
    lead: "Traduza as legendas, duble os personagens e sincronize os lábios com as novas falas.",
    video: "Importar vídeo",
    watch: "Ver prévia",
    listenTitle: "Uma fala em quatro vozes.",
    listenLead:
      "Escolha uma fala para ir à cena. Troque o idioma para ouvir a mesma frase desde o início.",
    subtitle: "Também dá para traduzir só as legendas.",
    subtitleBody:
      "Abra um arquivo SRT ou VTT ou cole o diálogo. Edite as traduções sem alterar os tempos originais. A exportação bilíngue reúne os dois idiomas.",
    trySix: "Testar seis falas em espanhol",
    download: "Baixar o SRT em espanhol",
    steps: "Do primeiro corte à entrega.",
    cast: "Dois personagens, duas vozes.",
    castBody:
      "Escolha uma voz para cada personagem e mantenha-a nos outros episódios. Combine gravações próprias com vozes geradas, fala por fala.",
    lin: "Lin Xia",
    zhou: "Tio Zhou",
    hear: "Ouvir",
    stop: "Parar",
    audition: "Idioma da voz",
    enlarge: "Ampliar a tela de edição",
    close: "Fechar prévia",
    ending: "Comece com seu primeiro episódio.",
    workspace: "Abrir espaço de trabalho",
    openSample: "Editar o exemplo",
    source:
      "Alterne o idioma na prévia de 32 segundos ou nos episódios e observe os movimentos dos lábios.",
  },
  "ja-JP": {
    lead: "字幕を翻訳し、登場人物ごとに吹き替えます。新しい台詞に合わせて口の動きを調整し、言語別に書き出せます。",
    video: "動画を読み込む",
    watch: "予告編を再生",
    listenTitle: "同じセリフを4言語で聴き比べる。",
    listenLead:
      "セリフを選ぶと、その場面に移動します。言語を切り替えると同じセリフを最初から聴けます。",
    subtitle: "字幕だけでも翻訳できます。",
    subtitleBody:
      "SRT や VTT を読み込むか、セリフを貼り付けます。時間情報を保ったまま訳文を編集し、原文と訳文を併記して書き出せます。",
    trySix: "スペイン語の6行を試訳",
    download: "スペイン語の SRT を保存",
    steps: "映像の読み込みから納品まで。",
    cast: "二人の登場人物、それぞれの声。",
    castBody:
      "役ごとに声を設定すれば、次の話でも同じ声を使えます。収録した音声と生成音声をセリフごとに組み合わせることもできます。",
    lin: "リン・シア",
    zhou: "周さん",
    hear: "試聴",
    stop: "停止",
    audition: "試聴する言語",
    enlarge: "作業画面を拡大",
    close: "プレビューを閉じる",
    ending: "最初の1話から始めましょう。",
    workspace: "ワークスペースへ",
    openSample: "サンプルを編集",
    source:
      "32秒の予告編と本編全3話で言語を切り替えて、話している人の口元を見比べてください。",
  },
};
