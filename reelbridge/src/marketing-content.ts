import { copy as c, type Copy } from "./site-language";
export const groups = {
  product: c("产品", "Product"),
  solutions: c("解决方案", "Solutions"),
  workflow: c("工作流程", "Workflow"),
  resources: c("资源", "Resources"),
  about: c("关于我们", "About"),
};
export type Visual =
  | "upload"
  | "detect"
  | "localize"
  | "subtitles"
  | "voice"
  | "produce"
  | "review"
  | "distribute"
  | "calendar"
  | "check"
  | "listen"
  | "download";
export type Product = {
  slug: string;
  name: Copy;
  aim: Copy;
  problem: Copy;
  features: Copy[];
  process: Copy;
  context: Copy;
  visual: Visual;
};
export const products: Product[] = [
  {
    slug: "localization",
    name: c("AI 本地化", "AI Localization"),
    aim: c(
      "先听懂原片，再把每句台词交给合适的市场。",
      "Start with the original dialogue, then adapt it for each market.",
    ),
    problem: c(
      "混合语种、专名和台词语气都需要上下文。同一句对白在不同市场也可能有不同的说法。",
      "Mixed-language scenes, proper names and tone require context. One line can need a different reading in each market.",
    ),
    features: [
      c(
        "检测源语言，由编辑确认或逐段修订。",
        "Detect the source language and let an editor confirm it per episode or segment.",
      ),
      c(
        "为每集建立独立的目标市场译稿。",
        "Keep a distinct translation for each episode and market.",
      ),
      c(
        "用术语表和已审核的译文对照专名与表达。",
        "Compare names and phrasing against the glossary and reviewed translations.",
      ),
    ],
    process: c(
      "上传原片，确认源语言和角色，选择市场生成草稿，再逐段校对。",
      "Upload the cut, confirm its language and speakers, choose a market and review the draft line by line.",
    ),
    context: c(
      "同一集需要交付给墨西哥与巴西团队时，保留两套译文和审核记录。",
      "When an episode goes to Mexico and Brazil, keep separate scripts and review histories.",
    ),
    visual: "detect",
  },
  {
    slug: "subtitle-studio",
    name: c("字幕工作台", "Subtitle Studio"),
    aim: c(
      "看着画面改字幕，让一句台词落在对的时间。",
      "Edit dialogue against the picture, one timecode at a time.",
    ),
    problem: c(
      "脱离视频修改表格，很难判断字幕出现的瞬间，也容易覆盖已经通过的译稿。",
      "A spreadsheet hides the moment a line appears and makes it easy to overwrite an approved script.",
    ),
    features: [
      c(
        "原片与成片对照预览，点选对白定位时间轴。",
        "Jump from a line to its timecode and compare the original with a rendered cut.",
      ),
      c(
        "编辑译文、角色和起止时间。",
        "Edit the translation, speaker and in/out points.",
      ),
      c(
        "保留历史版本，导出 SRT、VTT 或配音台本。",
        "Save a revision for review and export SRT, VTT or a recording script.",
      ),
    ],
    process: c(
      "选择剧集与市场，逐句预览并校准时间码，保存新版本后提交审核。",
      "Pick an episode and market, time each line against the picture, then save a revision for review.",
    ),
    context: c(
      "当两位角色交替说话时，逐句确认字幕交接和说话人。",
      "When two characters trade lines, check each speaker change against the picture.",
    ),
    visual: "subtitles",
  },
  {
    slug: "ai-dubbing",
    name: c("AI 配音", "AI Dubbing"),
    aim: c(
      "保留角色的声音，也给关键台词留下真人表演的空间。",
      "Keep character voices consistent and give pivotal lines room for a human performance.",
    ),
    problem: c(
      "单一音轨难以兼顾批量出稿和情绪细节。重录一句话时，团队需要知道该替换哪一段。",
      "One track rarely suits every scene. A retake should replace the intended line without disturbing the rest.",
    ),
    features: [
      c(
        "为角色指定声线，按段生成并试听 AI 录音。",
        "Assign character voices, generate takes and audition individual lines.",
      ),
      c(
        "把已获授权的真人录音导入对应片段。",
        "Import an authorized human recording into the matching segment.",
      ),
      c(
        "选定配音，试看数字人口型，再合成整集。",
        "Choose the take and preview lip sync before rendering the episode.",
      ),
    ],
    process: c(
      "先审核字幕，选择声线和语速，逐段试听，导入需要的补录，再审核录音。",
      "Approve the subtitles, set voice and pace, audition takes, import pickups and review the recording.",
    ),
    context: c(
      "日常对白用 AI 配音，情绪转折处采用演员补录。",
      "Use generated dialogue for the scene and an actor’s take for the emotional turn.",
    ),
    visual: "voice",
  },
  {
    slug: "video-production",
    name: c("视频制作", "Video Production"),
    aim: c(
      "把选定的字幕、配音与背景声合成可追溯的成片。",
      "Render an identifiable cut from the chosen subtitles, voices and background track.",
    ),
    problem: c(
      "用文件名区分成片，很难回查实际采用的字幕版本和录音。",
      "Filenames alone cannot tell an editor which subtitles and takes went into a cut.",
    ),
    features: [
      c(
        "确认已审核字幕和每段使用的录音。",
        "Confirm the approved subtitle revision and the take for every segment.",
      ),
      c(
        "选择背景音处理方式，生成独立 MP4。",
        "Select background handling and render a separate MP4.",
      ),
      c(
        "查看任务结果、输出规格与成片输入清单。",
        "Inspect job results, output specifications and the input manifest.",
      ),
    ],
    process: c(
      "核对输入清单，选定音轨并提交合成，待任务完成后送审成片。",
      "Review the manifest, select tracks, submit the render and send the resulting cut for review.",
    ),
    context: c(
      "某句配音重录后生成一个新版本，让审核员对照旧版。",
      "Render a new version after a voice pickup so a reviewer can compare it with the previous cut.",
    ),
    visual: "produce",
  },
  {
    slug: "quality-control",
    name: c("质量审核", "Quality Control"),
    aim: c(
      "把修改意见落到具体的一版、具体的一秒。",
      "Attach feedback to a specific cut and a specific moment.",
    ),
    problem: c(
      "聊天里一句“这句慢了”无法说明是哪一集、哪种语言和哪一个时间点。",
      "A message saying a line is late rarely identifies the cut, locale or frame.",
    ),
    features: [
      c(
        "在时间点记录问题、类型和处理状态。",
        "Record an issue with its timecode, category and resolution state.",
      ),
      c(
        "同步对照成片版本，查看媒体技术检测结果。",
        "Compare versions in sync and inspect media checks.",
      ),
      c(
        "登记通过或退回意见，按审核结论安排交付。",
        "Approve or return the cut with a reason before delivery.",
      ),
    ],
    process: c(
      "选择待审成片，检查画面、字幕与声音，定位问题并复核修订版。",
      "Open a cut, inspect its picture, subtitles and sound, then verify the changes in the next revision.",
    ),
    context: c(
      "审核员可标记对白提前进入的位置，让配音编辑直接定位返工。",
      "A reviewer can mark an early voice cue so the editor can return to that exact moment.",
    ),
    visual: "review",
  },
  {
    slug: "distribution",
    name: c("分发中心", "Distribution Center"),
    aim: c(
      "为不同渠道准备独立稿件，把上线结果带回同一张日历。",
      "Prepare a distinct package for each channel and bring the receipt back to one calendar.",
    ),
    problem: c(
      "平台的账号、标题、封面和排期各不相同。共用一份发布清单容易发错版本。",
      "Accounts, titles, covers and schedules vary by platform. A shared checklist can send the wrong cut.",
    ),
    features: [
      c(
        "逐平台选择账号、已审核成片与目标市场。",
        "Select an account, approved cut and locale per platform.",
      ),
      c(
        "准备标题、说明、标签、封面与发布日期。",
        "Prepare title, description, tags, cover and schedule.",
      ),
      c(
        "人工发布后登记链接、状态与回执。",
        "Record the link, status and receipt after publishing manually.",
      ),
    ],
    process: c(
      "创建发布稿，按日历执行，到对应平台发布后登记回执。自动发布需逐平台验证官方 API 与权限。",
      "Create channel drafts, follow the schedule, publish on the platform and log receipts. Automation requires separate official API and permission checks.",
    ),
    context: c(
      "同一集交给多个渠道时，为各账号保留独立排期和发布结果。",
      "Give each account its own schedule and outcome when a single episode goes to several channels.",
    ),
    visual: "distribute",
  },
];
export const solutions = [
  {
    slug: "drama-studios",
    name: c("短剧制作公司", "Short Drama Studios"),
    need: c(
      "锁定一集的剪辑版本后，为多个市场准备交付。",
      "Prepare a locked episode for several markets.",
    ),
    flow: [
      c("建立剧集、角色和术语。", "Set up episodes, characters and terms."),
      c(
        "分市场完善译稿与角色声线。",
        "Refine scripts and character voices per market.",
      ),
      c("按集审核并导出成片。", "Review and export each finished episode."),
    ],
    result: c(
      "制片人可逐集看到哪些版本已经具备交付条件。",
      "A producer can see which market versions of each episode are ready for delivery.",
    ),
    product: 3,
  },
  {
    slug: "distribution-teams",
    name: c("全球发行团队", "Global Distribution Teams"),
    need: c(
      "把已审成片交给对应账号，按地区排期发布。",
      "Deliver approved cuts to the right accounts on a regional schedule.",
    ),
    flow: [
      c(
        "按市场核对成片和字幕。",
        "Check the cut and subtitles for each market.",
      ),
      c(
        "逐账号准备封面、文案和排期。",
        "Prepare a cover, copy and schedule per account.",
      ),
      c(
        "人工发布并登记作品链接。",
        "Publish manually and record the live link.",
      ),
    ],
    result: c(
      "发行负责人可以按日历核对漏发任务，按回执追踪结果。",
      "A coordinator can check the calendar for missed slots and track outcomes by receipt.",
    ),
    product: 5,
  },
  {
    slug: "localization-agencies",
    name: c("本地化制作机构", "Localization Agencies"),
    need: c(
      "让翻译、校对和配音团队共同维护同一套交付版本。",
      "Keep translators, reviewers and voice editors on a shared delivery version.",
    ),
    flow: [
      c(
        "确认源语言和专名术语。",
        "Confirm source languages and approved terminology.",
      ),
      c(
        "逐段双语校对，保存译文版本。",
        "Review bilingual lines and save a subtitle revision.",
      ),
      c(
        "试听 AI 与真人片段，核对最终交付。",
        "Audition generated and human takes and verify the final delivery.",
      ),
    ],
    result: c(
      "编辑能沿着具体版本追查退回原因，复核修改。",
      "Editors can trace a returned line to its revision and verify the fix.",
    ),
    product: 1,
  },
  {
    slug: "content-teams",
    name: c("海外内容运营团队", "Content Production Teams"),
    need: c(
      "为不同地区准备适合当地受众的文案、封面和视频。",
      "Prepare video, artwork and copy for audiences in different markets.",
    ),
    flow: [
      c("在项目中确认目标语言版本。", "Select the appropriate locale version."),
      c(
        "为各渠道分别编辑发布资料。",
        "Edit publishing materials separately for each channel.",
      ),
      c(
        "回填发布状态并复盘执行结果。",
        "Log the release status and review how the schedule was executed.",
      ),
    ],
    result: c(
      "运营人员能够区分正在准备、已经发布和需要补发的稿件。",
      "Operators can distinguish drafts in preparation, published items and releases that need another attempt.",
    ),
    product: 5,
  },
];
type Step = { id: string; name: Copy; text: Copy; visual: Visual };
export const guidedSteps: Step[] = [
  {
    id: "upload",
    name: c("导入视频", "Import video"),
    text: c(
      "选择目标语言。有字幕就和视频一起导入，没有字幕可自动识别对白。",
      "Choose a language. Add your subtitles with the video or let the studio transcribe the dialogue.",
    ),
    visual: "upload",
  },
  {
    id: "check",
    name: c("校对字幕", "Check subtitles"),
    text: c(
      "点击时间码听原声，直接修改译文。只需要字幕的话，这一步就能下载。",
      "Play the original line by clicking its timecode. Edit the translation in place or download the subtitles now.",
    ),
    visual: "check",
  },
  {
    id: "listen",
    name: c("试听配音", "Listen to voices"),
    text: c(
      "试听角色配音，点「试看片段」对比同步前后的口型。多人同框时可指定说话人。",
      "Listen to the dub and preview a line before and after lip sync. Choose the speaker when several people are on screen.",
    ),
    visual: "listen",
  },
  {
    id: "download",
    name: c("预览下载", "Preview and download"),
    text: c(
      "检查画面、声音和字幕。审核通过后，下载成片或包含字幕与配音的交付包。",
      "Check the picture, sound and captions. After approval, download the video or the package with subtitles and voice tracks.",
    ),
    visual: "download",
  },
];
export const steps: Step[] = [
  {
    id: "upload",
    name: c("上传", "Upload"),
    text: c(
      "为每集上传已经剪辑完成的原片，并指定目标市场。",
      "Upload the edited master for each episode and choose its target markets.",
    ),
    visual: "upload",
  },
  {
    id: "detect",
    name: c("识别", "Detect"),
    text: c(
      "检测媒体规格与源语言，人工确认角色和对白时间。",
      "Inspect the media and detect its language. Confirm speakers and dialogue timings.",
    ),
    visual: "detect",
  },
  {
    id: "localize",
    name: c("本地化", "Localize"),
    text: c(
      "结合角色与术语整理目标市场译稿，逐句校对并审核字幕。",
      "Adapt the script for the market, then review and approve subtitles line by line.",
    ),
    visual: "localize",
  },
  {
    id: "dub",
    name: c("配音", "Dub"),
    text: c(
      "为每段选择角色声线或导入真人录音，逐条试听。",
      "Assign a character voice or import a human take, then audition each line.",
    ),
    visual: "voice",
  },
  {
    id: "produce",
    name: c("合成", "Produce"),
    text: c(
      "选用已审核音轨、字幕和背景声，输出独立的成片版本。",
      "Render a distinct cut from the approved voices, subtitles and background audio.",
    ),
    visual: "produce",
  },
  {
    id: "review",
    name: c("审核", "Review"),
    text: c(
      "对照版本，在时间点记录问题，确认该版可以交付。",
      "Compare cuts, mark issues by timecode and approve the version for delivery.",
    ),
    visual: "review",
  },
  {
    id: "distribute",
    name: c("分发", "Distribute"),
    text: c(
      "为各平台准备稿件，人工发布后登记作品链接和回执。",
      "Prepare each channel package, publish manually and record the live link and receipt.",
    ),
    visual: "calendar",
  },
];
export const faq: [Copy, Copy][] = [
  [
    c(
      "只有西语字幕，能直接转成日语吗？",
      "Can I translate Spanish subtitles into Japanese without a video?",
    ),
    c(
      "可以。把西语 SRT、VTT 文件拖进字幕快译，也可以直接粘贴对白。选择日语，逐句校对后就能下载字幕，或保存到剧集。",
      "Yes. Drop a Spanish SRT or VTT file into Subtitle Translator, or paste the lines. Choose Japanese, check the translation, then export the file or add it to an episode.",
    ),
  ],
  [
    c("原片必须是中文吗？", "Does the source have to be Chinese?"),
    c(
      "源语言由识别模型检测，编辑可按集确认、按段修订。可识别语种取决于本地安装的模型。",
      "The installed model detects the source language. Editors can confirm it for an episode or correct it per line. Coverage depends on the local model.",
    ),
  ],
  [
    c("首批支持哪些目标市场？", "Which target markets are supported?"),
    c(
      "美国英语（en-US）、巴西葡语（pt-BR）、墨西哥西语（es-MX）和日语（ja-JP）。",
      "US English (en-US), Brazilian Portuguese (pt-BR), Mexican Spanish (es-MX) and Japanese (ja-JP).",
    ),
  ],
  [
    c("能使用真人配音吗？", "Can I use human voice recordings?"),
    c(
      "可以。导入已获授权的真人录音，绑定到对应片段；同一集可以混用真人录音和 AI 配音。",
      "Yes. Import an authorized recording and attach it to a segment. A single episode can mix human and generated voices.",
    ),
  ],
  [
    c("支持多个剧集吗？", "Can I work on multiple episodes?"),
    c(
      "一个项目可以管理多个剧集，并按目标市场分别制作、审核和跟进。上传剧集时可以选择多个文件。",
      "One project can hold multiple episodes, each with its own market versions and reviews. The episode upload accepts multiple files.",
    ),
  ],
  [
    c("口型同步开放到什么程度？", "What is available for lip sync?"),
    c(
      "在配音页打开「数字人口型同步」，先试看一句，再合成整集。可指定画面中的说话人，也可跳过画外音。处理需要本地模型和 NVIDIA 显卡，遮挡或大幅侧脸会保留原画。",
      "Turn on lip sync in Dubbing. Preview a line, choose the speaker or skip a voice-over before rendering the episode. Local models and an NVIDIA GPU are required. Obscured faces and extreme profiles are left unchanged.",
    ),
  ],
  [
    c("能发布到哪些平台？", "Which platforms can I publish to?"),
    c(
      "支持为 TikTok、YouTube、Facebook、Instagram 和 LinkedIn 准备物料、排期及登记人工发布回执。自动发布需逐平台完成官方 API 和权限验证。",
      "Prepare materials, schedules and manual receipts for TikTok, YouTube, Facebook, Instagram and LinkedIn. Automatic publishing requires separate official API and permission validation.",
    ),
  ],
  [
    c("视频文件如何处理？", "How are video files handled?"),
    c(
      "本地开发版接收已剪辑的成片，单集建议 1–3 分钟，上限 5 分钟、250 MiB。原片和生成版本分别保存，合成不会覆盖原片。",
      "The local edition accepts edited cuts, normally 1–3 minutes, up to 5 minutes and 250 MiB. Source media and generated versions are stored separately.",
    ),
  ],
  [
    c("如何进行质量审核？", "How does quality review work?"),
    c(
      "分别审核字幕、配音和成片。审核员可按时间点留评，对照历史版本，通过或注明原因退回。",
      "Review subtitles, takes and final cuts separately. Reviewers can annotate timecodes, compare revisions, approve or return work with a reason.",
    ),
  ],
];
export const resources = [
  {
    slug: "first-episode",
    title: c("制作第一集多语言样片", "Make your first multilingual episode"),
    group: c("产品教程", "Tutorial"),
    body: [
      c(
        "打开《末班站台》项目，选择第一集「遗落的车票」和墨西哥市场。点选对白，试听原片，检查字幕出现的时间。",
        "Open The Last Platform, choose episode one and the Mexico market. Select a line, play the original and check its subtitle timing.",
      ),
      c(
        "修改一行译文，保存新版本并提交审核。通过后选择角色声线，生成并逐段试听配音，再进入成片合成。",
        "Edit one translation, save a new revision and submit it for review. After approval, choose character voices, generate and audition takes, then open production.",
      ),
    ],
  },
  {
    slug: "media-preparation",
    title: c("上传前的素材准备", "Prepare media for upload"),
    group: c("使用文档", "Documentation"),
    body: [
      c(
        "准备剪辑完成的 MP4、MOV、MKV 或 WebM 文件。单集建议 1–3 分钟，每个文件最长 5 分钟、最大 250 MiB。横、竖画幅都可上传。",
        "Prepare an edited MP4, MOV, MKV or WebM file. Aim for 1–3 minutes per episode, with limits of 5 minutes and 250 MiB. Landscape and portrait cuts are accepted.",
      ),
      c(
        "将授权录音与对应角色、片段关联。需要保留环境声时，准备一条独立背景音轨，并在合成前试听。",
        "Match licensed recordings to the intended character and segment. To preserve ambience, prepare a separate background track and audition it before rendering.",
      ),
    ],
  },
  {
    slug: "market-adaptation",
    title: c(
      "同一句台词，怎样跨市场校对？",
      "Review the same line across markets",
    ),
    group: c("行业笔记", "Field notes"),
    body: [
      c(
        "先核对角色关系、称呼和专名，再听译文放回画面后是否自然。剧中固有名词可登记到项目术语表里，使上下集保持一致。",
        "Check character relationships, forms of address and names before listening to the line against the picture. Keep recurring proper nouns in the project glossary.",
      ),
      c(
        "请熟悉当地表达的编辑审读双关、敬语与文化暗示。字幕可读时间和演员语速要与目标语言一起复核。",
        "Ask a market editor to review wordplay, honorifics and cultural references. Check reading time and speaking pace in the target language.",
      ),
    ],
  },
  {
    slug: "questions",
    title: c(
      "关于语言、配音与分发的常见问题",
      "Questions about language, voice and release",
    ),
    group: c("常见问题", "FAQ"),
    body: [],
  },
  {
    slug: "local-edition",
    title: c(
      "本地版的能力与实验进展",
      "Local edition and experimental features",
    ),
    group: c("技术更新", "Technical updates"),
    body: [
      c(
        "本地版按字幕版本和片段音轨生成独立的 MP4。制作任务留存状态与失败原因，审核意见可以定位到时间点。",
        "The local edition renders a separate MP4 from a subtitle revision and selected takes. Production jobs retain status and failure reasons, and review notes can point to timecodes.",
      ),
      c(
        "口型同步可按对白指定说话人。发布由人工在各平台完成，工作台记录排期和回执。",
        "Choose the speaker for each line of lip sync. Publish on each platform and keep schedules and receipts in the workspace.",
      ),
    ],
  },
];
