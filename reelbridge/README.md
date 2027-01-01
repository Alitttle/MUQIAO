# 幕桥 MUQIAO

AI 短剧出海本地化工作台，包含字幕翻译、角色配音、数字人口型同步和成片审核。官网和账号页提供中文、英语、墨西哥西语、巴西葡语和日语。制作界面为中文，可交付英语、西语、葡语和日语四种版本。

## 在这台电脑上使用

双击上一级的 **启动幕桥.cmd**，或本目录的 **启动工作台.cmd**。若服务已运行，启动程序会复用它。通过 [官网](http://127.0.0.1:8716/) 试听四种语言，或从下方选一个入口。

| 手上有什么 | 从哪里开始 | 会得到什么 |
| --- | --- | --- |
| SRT / VTT 字幕 | [字幕快译](http://127.0.0.1:8716/app/?demo=1#/convert) | 保留毫秒时间码的译文文件，也能保存进剧集 |
| 想先体验制作 | [用样片体验](http://127.0.0.1:8716/app/?demo=1#/sample) | 《末班站台》三集样片和可编辑的字幕稿 |
| 自己的短剧 | [导入视频](http://127.0.0.1:8716/app/?demo=1#/start) | 工作区、项目、授权上传、转录和多语言制作 |
| 需要管理服务 | [运营后台](http://127.0.0.1:8716/admin/) | 独立运营账号、组织、用量、任务、配置和审计 |

样片入口在未登录的浏览器内创建独立演示组织。已有登录会话继续使用原工作区。希望跨浏览器继续制作时，先在工作区设置中绑定本机账号。验证和重置邮件进入 [本机开发信箱](docs/local-accounts.md)，没有真实邮件投递。运营账号需先按 [后台说明](docs/运营后台.md) 在本机初始化。

## 第一次试做

官网可直接看《末班站台》。点「播放样片」，可看 32 秒预告，或选择任意一集。每集 36 秒，选一行台词会跳到对应画面，切换语言可以重听这句话。这里播放的是已完成的样片。

进入工作台，选「用样片体验」会打开第一集的日语稿。老工作区可单独添加动态版，已有项目、旧样片和审核记录都会保留。试改一句，点「试听整集日语」即可听到当前草稿。返回编辑后，改动仍在。正式配音和交付另需确认。

想先看不同语言下人物嘴部的变化，可打开[四语口型对比](../outputs/幕桥体验升级/lip-sync.html)。已启用本机模型时，整集试配可继续点「同步整集口型试播」。

## 最快完成西语转日语

- **想先看效果**　打开 [用样例试译日语](http://127.0.0.1:8716/app/?demo=1#/convert/try)。首次进入会直接翻译六句西语台词。如果已有快译草稿，会先保留它。
- **只有字幕**　从首页点「只翻译字幕」。拖入一个 SRT 或 VTT，也可粘贴字幕或逐行对白。需要时预览并选择文件编码。确认原文和目标语言后点「一键翻译为日语」。纯文本按每句 3 秒设置参考时间，交付前要校时。
- **已经有项目**　打开西语字幕，保存修改并选好版本。点「一键转为日语」，缺少目标市场时可以直接新增并翻译。系统保留选定稿的角色、时间码和已有版本。视频原声语言与字幕原文语言可以不同。
- **准备交付**　试听、修改后直接下载 SRT 或 VTT，可勾选双语导出。若需要配音，点「保存到剧集」选择已有剧集，或接着导入视频。快译在当前标签页暂存未下载的稿件，关页前先下载或保存。

### 校对与改稿

1. 在快译或编辑器点「校对与替换」。可以定位空译、疑似原文残留、数字差异和时间重叠。查找替换按字面和大小写匹配当前语言的全部译文，可取消选中例外行，预览后再替换。操作可撤销。
2. 当前翻译不合适时，点「重译」查看候选，确认采用才修改。模型不可用时，在快译选「手动填写译文」保留时间码逐句补译。切换语言可以保留多个译稿。
3. 在「语言与字幕」用「校时与剪辑」调整毫秒、整体平移、拆分或合并。保存会生成新版本。发现另一份新稿时，先「对照最新稿」选择保留哪些更改，再保存。旧版本保留。
4. 预览中「原声」播放上传视频，「样片」为预制脚本，「成片」来自已合成版本。首次改稿后会从成片切回当前字幕预览。「试听整集日语」包含当前改动，不会替代正式审核。

旧项目里如有日语 eSpeak 录音，界面会提示数量。字幕审核通过后点「重新生成日语配音」，试听审核后再合成。原录音和已有成片保留。

## 从自己的视频出发

1. **导入视频**　点 [导入视频](http://127.0.0.1:8716/app/?demo=1#/start)。支持有使用权限的 MP4、MOV、MKV、WebM，单文件最多 250 MiB、5 分钟。可以同时拖入一份 SRT 或 VTT。分别确认视频原声和字幕原文语言。
2. **校对字幕**　仅有视频时可识别对白，核对人物和文字后再翻译。静音视频可导入原文。选择目标语言，对照原声修改译文，也可以先下载字幕。如果要制作配音，先试听整集，再点「确认字幕并生成配音」。
3. **试听配音**　逐句或连续试听。启用「数字人口型同步」后，可用「试看片段」先生成一句，选择说话人或设为画外音。点「确认配音并合成」生成带字幕的预览片。样片可保留站台雨声。正式合成使用 H.264 / AAC，烧录目标字幕，配音替换原音轨，独立背景音按 22% 混入。
4. **预览下载**　展开口型处理结果，点对白可跳到成片中的复查位置。播放核对后点「审核通过」，可以直接下载成片。交付包另含 SRT、VTT、双语字幕、角色台词和说明。交付始终使用这版成片对应的字幕。多人项目会按当前账号的编辑与审核权限给出下一步提示。

需要校时、单段重录、上传授权配音、导入背景音或处理历史版本，可以进入「精细编辑」。浏览器录音需要麦克风权限。审片时可按时间点批注和退回。发布准备支持登记渠道、日历和回执，实际发布需到外部平台手工提交。

### 快捷操作

按 Ctrl + K（Mac 使用 ⌘ + K）打开搜索，例如「第1集 日语」「下载成片」。Esc 关闭弹窗或导航。精细编辑中 Ctrl + S 保存，Alt + ↑ / ↓ 切换片段，Alt + 空格播放暂停。聚焦输入框时保留原生文字撤销。移出后 Ctrl + Z 和 Ctrl + Shift + Z 撤销和重做片段操作。窄屏点「剧集与对白」选段，右上角问号可随时打开新手指南。

## 处理能力及限制

| 环节 | 本机行为 |
| --- | --- |
| 文件快译 | 最多 1 MiB、500 段、25,000 个原文字符，每段最多 1,000 字符。可选中、英、西、葡、日、法、韩原文。保存到剧集还要满足时间顺序、不重叠和片长限制 |
| 语音识别 | faster-whisper tiny 在 CPU 运行，逐词对齐后保留短暂阅读时间。CAM++ 在一集内建议匿名说话人。重叠对白与角色名需人工校正 |
| 自动翻译 | 已安装语境模型时，最多 24 段且总计不超过 1,800 字符的短稿优先用 Qwen3 4B。长稿或模型不可用时使用快速翻译。配置了 REEL_OLLAMA_MODEL 时自动模式优先调用本机 Ollama |
| 语境翻译 | 本机 llama.cpp 读取 Qwen3-4B-Instruct-2507 Q5_K_M，使用相邻台词、剧情、角色和匹配术语。手动选择时上限为 72 段、4,800 字符，超限须切换快速或拆分 |
| 快速翻译 | CTranslate2 加载 M2M100 或 Argos。部分语对通过英语中转。术语可写为 `ja-JP \| platform = ホーム`。相同语种可作为项目校对底稿，独立快译会提示改选语言 |
| 配音 | 安装 Kokoro 后，四个目标语言各有 A、B 两款本地声线。可用 `REEL_PIPER_ES_MX_A` 等环境变量优先指定已有的 Piper 模型。未安装双声线时，日语使用 Open JTalk / Mei，其他语言优先使用 Piper，备用预设可能仅音高或语速有异。试听后仍可换成授权录音 |
| 临时试配 | 最多 120 段、5,000 个译文字符，最长边 720 像素。画面带试配标识，关闭后不生成项目资产。长稿可逐句试听，再走常规配音流程 |
| [数字人口型同步](docs/数字人口型同步.md) | 按选定的配音和镜头重绘嘴部。校对页可直接用最新译稿试播。支持按句选人、跳过画外音或微调嘴部动作时间，录音和字幕时间不变。使用本机 NVIDIA 显卡，可关闭。换电脑时需另装口型组件 |
| 正式合成 | 音频超出时间窗时自动压缩时长，超过两倍会指出具体片段。需精简译文、调整时码或重录。合成记录来源摘要、字幕版本、配音、背景音与编码规格 |

自动译文、角色分组和音频语种复检均需人工核对。日语会拦截空稿和明显整段拉丁文字，汉字、人名及夹杂外语仍可能需要人工判断。多语言版本间不自动同步改稿。目前不支持混合人声分离、硬字幕 OCR 和声线克隆。口型同步会保留一部分侧脸、遮挡或无法确定说话人的画面。请在交付前复核说话人、发音和表情。

## 项目位置

| 目录 | 内容 |
| --- | --- |
| `src/` | React / TypeScript 官网、客户工作区、账号和运营后台，详见 [页面与组件](docs/页面与组件.md) |
| `app/`、`migrations/` | FastAPI、SQLAlchemy、Alembic、权限、版本、队列和媒体处理。任务按提交编号去重，工作进程在独立子进程中执行 |
| `samples/` | 三集动态短剧，每集 36 秒，另有横屏预告和四语字幕与音轨。详见 [样片制作记录](samples/film/MOTION.md)。90 秒分镜版只供旧项目和历史对照 |
| `tests/`、`evidence/` | 测试脚本及既有记录。本次结果见 [离线报告](../outputs/幕桥体验升级/index.html) 和 [完整回归](../outputs/幕桥体验升级/evidence/summary.json) |
| `.local-data/` | 本机工作数据库、素材、开发信箱。服务停止后备份整个目录。请勿打包进公开源码或演示资料 |
| `.tools/`、`../.venv/` | 本机解释器、依赖、FFmpeg 和离线模型。现有启动器优先使用 `.tools/python312/python.exe`，并从上一级虚拟环境读取依赖，请一并保留 |
| `docs/` | 使用与维护说明、[Gemini 文案交接](docs/Gemini文案交接.md) 和 [早期设计记录](docs/产品架构与阶段验收.md) |

## 本机开发与复验

在本目录用 PowerShell 运行。日常打开无需重新安装模型或构建。

```powershell
npm.cmd run build
$py = ".\.tools\python312\python.exe"
& $py run.py --port 8716 --open
```

以下命令启动临时数据库、独立端口及真实媒体工作进程。需要已构建前端、可用的浏览器和离线模型。可以用 `REEL_BROWSER` 指定 Chrome / Edge，`REEL_NODE` 指定 Node 可执行文件。每次结果写入独立的 `.qa/verify-*/`，请查看 `summary.json` 和各条日志。

```powershell
$py = ".\.tools\python312\python.exe"
& $py tests/verify_studio.py
```

追加 `--matrix` 可重新执行三集 × 四语种制作。已装模型时，使用 `--matrix --lip-sync` 让这 12 次合成都运行本机口型模型。若要同步更新 `evidence/`，追加 `--matrix --evidence`。验收脚本在机器翻译后以剧本校对时间和角色，模拟审核与发布回执。另有从空项目开始的浏览器测试，直接检验自动转录时间与西语转日语。试听及成片检查会从 MP4 解码音频，再用 Whisper 识别实际语种。测试不向外部平台发帖。

已有演示页可单独复测。打包脚本只收录名单中的样片、字幕、截图和演示记录。下方最后一条命令测试本地网页，解压包验证时可在命令末尾传入解压后的「打开演示.html」路径。

```powershell
& $py scripts/package_voice_credits.py
& $py scripts/lip_showcase.py
& $py scripts/package_demo.py
node tests/offline-showcase.mjs
```

## 在新环境从源码安装

本机验证环境为 Windows x64、Python 3.12、Node.js 22、Chrome。准备包含 libass 和 libx264 的 FFmpeg 与 FFprobe，放入 `.tools/` 或加入 PATH。日语烧录需系统具有 Yu Gothic 或对应日文字体。以下命令供新环境使用，首次下载依赖和模型需要网络及数 GB 磁盘空间。

```powershell
py -3.12 -m venv .venv
$py = ".\.venv\Scripts\python.exe"
& $py -m pip install -r requirements-ai.txt
& $py scripts/fetch_models.py whisper-tiny speaker-campplus m2m100 zh-en en-es en-pt en-ja es-en pt-en ja-en voice-en-US voice-pt-BR voice-es-MX kokoro
& $py scripts/fetch_context_model.py
npm.cmd ci
npm.cmd run build
& $py run.py --open
```

语境模型安装脚本使用 Windows x64 Vulkan 版 llama.cpp。缺少兼容显卡时可设 `$env:REEL_CONTEXT_DEVICE="cpu"`，或使用 `$env:REEL_CONTEXT_MT="0"` 只运行快速翻译。`REEL_WHISPER_MODEL` 可指定本地识别模型。默认地址仅绑定本机，`REEL_DATA` 可指定独立数据目录。

可选的 PostgreSQL、Redis 和 MinIO 配置见 `compose.yaml` 和 `requirements-infra.txt`。默认 SQLite 和本地文件不需要 Docker。服务版联合运行、外部平台发布和 Ollama 没有纳入本次离线验收。

### 模型和工具来源

- [faster-whisper](https://github.com/SYSTRAN/faster-whisper)、[Sherpa 说话人模型](https://k2-fsa.github.io/sherpa/onnx/speaker-identification/)、[Argos 模型目录](https://github.com/argosopentech/argospm-index) 与 [BPE 分词实现](https://raw.githubusercontent.com/argosopentech/argos-translate/master/argostranslate/tokenizer.py)。
- [M2M100 CTranslate2 权重](https://huggingface.co/mydubber-org/m2m100-418M-ct2-int8)、[Qwen3 模型](https://huggingface.co/Qwen/Qwen3-4B-Instruct-2507)、[GGUF 权重](https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF) 和 [llama.cpp 构建](https://github.com/ggml-org/llama.cpp/releases/tag/b13727)。
- [Kokoro 语音模型](https://huggingface.co/hexgrad/Kokoro-82M) 和 [Kokoro ONNX 版本](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX)。安装脚本固定图、词表和八个声线文件的版本及 SHA-256。运行时不下载语音资源。
- [pyopenjtalk-plus](https://github.com/tsukumijima/pyopenjtalk-plus)、[Mei 日语声线授权说明](public/voice-credits.html)、[Piper 模型](https://huggingface.co/rhasspy/piper-voices) 与 [Rhubarb](https://github.com/DanielSWolf/rhubarb-lip-sync)。Piper 各声线目录保留模型卡。
