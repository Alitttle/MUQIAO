# 幕桥 MUQIAO

短剧字幕翻译、角色配音和成片审核工作台。官网和账号页提供中文、英语、墨西哥西语、巴西葡语和日语。制作界面为中文，可交付英语、西语、葡语和日语四种版本。

## 在这台电脑上使用

双击上一级的 **启动幕桥.cmd**，或本目录的 **启动工作台.cmd**。若服务已运行，启动程序会复用它。通过 [官网](http://127.0.0.1:8716/) 试听四种语言，或从下方选一个入口。

| 手上有什么 | 从哪里开始 | 会得到什么 |
| --- | --- | --- |
| SRT / VTT 字幕 | [字幕快译](http://127.0.0.1:8716/app/?demo=1#/convert) | 保留毫秒时间码的译文文件，也能保存进剧集 |
| 想先体验制作 | [样片工作区](http://127.0.0.1:8716/app/?demo=1#/dashboard) | 《末班站台》三集样片和可编辑的字幕稿 |
| 自己的短剧 | [登录](http://127.0.0.1:8716/account/#login) 或 [注册](http://127.0.0.1:8716/account/#register) | 工作区、项目、授权上传、转录和多语言制作 |
| 需要管理服务 | [运营后台](http://127.0.0.1:8716/admin/) | 独立运营账号、组织、用量、任务、配置和审计 |

样片入口在未登录的浏览器内创建独立演示组织。已有登录会话继续使用原工作区。希望跨浏览器继续制作时，先在工作区设置中绑定本机账号。验证和重置邮件进入 [本机开发信箱](docs/local-accounts.md)，没有真实邮件投递。运营账号需先按 [后台说明](docs/运营后台.md) 在本机初始化。

## 最快完成西语转日语

1. 打开「字幕快译」，选「载入西语样例」，或直接拖入 UTF-8 的 SRT、VTT 文件。检查原文语言为西班牙语，目标为日语。
2. 点击「一键翻译为日语」。文件名和文字只用于建议原文语种，选择框的值决定本次输入。逐句试听或改稿后下载 SRT 或 VTT，原文件保留。
3. 要给视频配音，点「保存到剧集」。选择匹配的剧集，核对原片语言，保存为新版本。无匹配剧集时可先下载译文，再建项目上传视频。仅翻译、试听和下载文件不会写入剧集。
4. 在已有项目里，打开该集的西语字幕。保存修改后点「一键转为日语」。如果项目还没有日本市场，按钮会显示「新增并翻译为日语」。工作台以当时选中的西语版本为来源，保留角色、时间码与旧稿。
5. 日语草稿打开后，点「试听日语」朗读当前句，或「试听整集日语」观看带 PREVIEW 标识的临时试配。**原声**按钮播放上传视频的声音，**样片**使用预制稿，**成片**来自已合成版本。试配使用当前编辑内容，不会改变审批结果。

旧版本使用过日语 eSpeak 合成的项目，打开对应版本时会提示停用的录音数量。核对并审核字幕后点「重新生成日语配音」，试听通过后再合成。原录音文件和已有成片保留，新合成只接受可用且已审核的录音。

## 从自己的视频出发

1. 「新建项目」中填名称、目标市场，可选填剧情背景和原片语言。创建后自动进入上传。支持已获授权的 MP4、MOV、MKV、WebM，单文件最多 250 MiB，时长最多 5 分钟。
2. 在剧集与语言版本表中进入对应市场。检测完成后选择「识别语言并转录」，核对并确认原声语言。已有原文字幕时也可确认语言后直接导入。静音原片请导入或手动添加。
3. 对照画面修正识别文字、角色及时间，点击「机器翻译全稿」。编辑后保存新版本。折叠面板提供时间、角色、术语、翻译记忆及版本比较。宽屏显示对白、编辑和预览三栏，窄屏通过「剧集与对白」切换。Ctrl K 或 Command K 打开搜索。
4. 核对译文后通过字幕审核，进入「片段配音」。可按角色生成全稿、调整速度、单句重录或上传授权录音。逐段通过，对需要返工的片段留下原因。
5. 「成片合成」中逐段选取已审核录音，按需导入独立背景音，再合成审核片。输出使用 H.264 / AAC，烧录目标字幕。新对白替换原音轨，单独提供的背景音按 22% 混入。审核片可加时间点批注、退回和复审。通过后在「交付管理」下载。
6. 「发布任务」可为不同平台设置标题、封面和排期。团队在平台实际发布后回填回执。分发分析只使用已登记数据，未接入自动发帖与平台观看数据。

## 处理能力及限制

| 环节 | 本机行为 |
| --- | --- |
| 文件快译 | 最多 1 MiB、500 段、25,000 个原文字符，每段最多 1,000 字符。可选中、英、西、葡、日、法、韩原文。保存到剧集还要满足时间顺序、不重叠和片长限制 |
| 语音识别 | faster-whisper tiny 在 CPU 运行，逐词对齐后保留短暂阅读时间。CAM++ 在一集内建议匿名说话人。重叠对白与角色名需人工校正 |
| 自动翻译 | 已安装语境模型时，最多 24 段且总计不超过 1,800 字符的短稿优先用 Qwen3 4B。长稿或模型不可用时使用快速翻译。配置了 REEL_OLLAMA_MODEL 时自动模式优先调用本机 Ollama |
| 语境翻译 | 本机 llama.cpp 读取 Qwen3-4B-Instruct-2507 Q5_K_M，使用相邻台词、剧情、角色和匹配术语。手动选择时上限为 72 段、4,800 字符，超限须切换快速或拆分 |
| 快速翻译 | CTranslate2 加载 M2M100 或 Argos。部分语对通过英语中转。术语可写为 `ja-JP \| platform = ホーム`。相同语种可作为项目校对底稿，独立快译会提示改选语言 |
| 配音 | 日语使用 Open JTalk / Mei，B 在同一声线基础上调低音高。美式英语、墨西哥西语和巴西葡语使用 Piper。角色 A/B 不等于两个不同演员。可通过 `REEL_PIPER_ES_MX_A` 等变量指定另一个合规模型 |
| 临时试配 | 最多 120 段、5,000 个译文字符，最长边 720 像素。画面带试配标识，关闭后不生成项目资产。长稿可逐句试听，再走常规配音流程 |
| 正式合成 | 音频超出时间窗时自动压缩时长，超过两倍会指出具体片段。需精简译文、调整时码或重录。合成记录来源摘要、字幕版本、配音、背景音与编码规格 |

自动译文、角色分组和音频语种复检均需人工核对。日语会拦截空稿和明显整段拉丁文字，汉字、人名及夹杂外语仍可能需要人工判断。多语言版本间不自动同步改稿。系统不做混合人声分离、硬字幕 OCR 或真人嘴部重建。西语首集提供 [二维口型实验](evidence/ep01-es-MX-mouth.mp4) 和 [对应时间轴](evidence/ep01-es-MX-mouth.json)。

## 项目位置

| 目录 | 内容 |
| --- | --- |
| `src/` | React / TypeScript 官网、客户工作区、账号和运营后台，详见 [页面与组件](docs/页面与组件.md) |
| `app/`、`migrations/` | FastAPI、SQLAlchemy、Alembic、权限、版本、队列和媒体处理。任务按提交编号去重，工作进程在独立子进程中执行 |
| `samples/` | 剧本、三个 90 秒原片、四语成片。`film/` 包含 [四张分镜与提示词](samples/film/PROMPTS.md)、四种 32 秒静帧剪辑及时间轴 |
| `tests/`、`evidence/` | 独立验收脚本、[制作矩阵](evidence/acceptance.json)、[浏览器操作](evidence/browser.json)、[项目截图](evidence/项目工作台.png) 和 [字幕截图](evidence/字幕工作台.png) |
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

追加 `--matrix` 可重新执行三集 × 四语种制作。若要同步更新 `evidence/`，追加 `--matrix --evidence`。验收脚本在机器翻译后以剧本校对时间和角色，模拟审核与发布回执。另有从空项目开始的浏览器测试，直接检验自动转录时间与西语转日语。试听及成片检查会从 MP4 解码音频，再用 Whisper 识别实际语种。测试不向外部平台发帖。

## 在新环境从源码安装

本机验证环境为 Windows x64、Python 3.12、Node.js 22、Chrome。准备包含 libass 和 libx264 的 FFmpeg 与 FFprobe，放入 `.tools/` 或加入 PATH。日语烧录需系统具有 Yu Gothic 或对应日文字体。以下命令供新环境使用，首次下载依赖和模型需要网络及数 GB 磁盘空间。

```powershell
py -3.12 -m venv .venv
$py = ".\.venv\Scripts\python.exe"
& $py -m pip install -r requirements-ai.txt
& $py scripts/fetch_models.py whisper-tiny speaker-campplus m2m100 zh-en en-es en-pt en-ja es-en pt-en ja-en voice-en-US voice-pt-BR voice-es-MX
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
- [pyopenjtalk-plus](https://github.com/tsukumijima/pyopenjtalk-plus)、[Mei 声线说明](public/voice-credits.txt)、[Piper 模型](https://huggingface.co/rhasspy/piper-voices) 与 [Rhubarb](https://github.com/DanielSWolf/rhubarb-lip-sync)。Piper 各声线目录保留模型卡。
