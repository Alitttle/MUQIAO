# 《末班站台》动态版制作记录

[直接看三集](../../../outputs/幕桥体验升级/index.html) · [日语第一集](../localized/ep01-ja-JP.mp4) · [四语口型对比](../../../outputs/幕桥体验升级/lip-sync.html) · [横屏预告](trailer-ja-JP.mp4) · [台词与时间轴](../script.json)

林夏拿着母亲留下的旧车票，来到停运二十年的车站。周叔认出了那张票。午夜将近，一段录音在站台响起。

| 正片 | 时长 | 镜头段数 | 对白数 | 画面与声音 |
| --- | --- | --- | --- | --- |
| [遗落的车票](../motion-ep1.mp4) | 36 秒 | 13 | 6 | 进站、询问末班车、递票、听见来人 |
| [失物窗口](../motion-ep2.mp4) | 36 秒 | 13 | 5 | 走近窗口、查看旧照、认出周叔的字 |
| [零点广播](../motion-ep3.mp4) | 36 秒 | 12 | 6 | 钟到零点、录音播放、母亲留言、离站 |

三集原片使用英语对白，画面 540 × 960、24 fps。横屏预告独立剪辑 13 段，共 32 秒，1152 × 768。三集和预告均有英语、西班牙语、葡萄牙语、日语四种版本。每种语言使用相同的剪辑点，切换时可从当前句开头重听。

## 镜头怎么来

角色、车站和物件的视觉参考来自原创分镜，包括 [进站](platform-strip.png)、[旧物](keepsakes-strip.png)、[笔迹](handwriting-strip.png)、[录音](recording-strip.png) 和 [广播](broadcast-strip.png)。选取画面作为首帧条件，使用本地视频模型生成连续的运动画面。生成后挑选表演、检查人物与道具的连贯性，按剧本剪出正片和预告。首屏另带一段 117 帧静音视频，开启减少动态效果或省流量时使用静态海报。

- 生成使用 [Wan2.2 TI2V 5B](https://huggingface.co/Wan-AI/Wan2.2-TI2V-5B) 系列、[Turbo 量化权重](https://huggingface.co/Kiijoku/Wan2.2-TI2V-5B-Turbo-GGUF)、[UMT5 编码器](https://huggingface.co/city96/umt5-xxl-encoder-gguf) 和 [Wan 2.2 解码器](https://huggingface.co/Comfy-Org/Wan-2.2)。模型仅用于制作示例，日常使用幕桥不需要视频生成模型。
- [剪辑表](edit-list.json) 中的每行依次记录成片起始帧、镜头名、素材入点帧。下一行决定该段的结束位置。素材记录包含画面尺寸、帧数、随机种子和提示词。竖屏镜头主素材为 448 × 800，剪辑后输出 540 × 960。
- [媒体清单](../motion.json) 记录成片 SHA-256、探测参数、镜头起点与海报。[脚本](../../tests/check_samples.py) 会逐段检查帧间运动，并解码视频音轨验证实际语种。自动检查不能评价人物表演或逐句翻译质量。
- 部分镜头会出现生成式视频常见的手部、物件细节和连续性偏差。保留无口型处理的原片供工作台重新制作。

## 数字人口型同步

[三集正片](../localized/)和预告片的四语播放版本按各自的音轨，用 [MuseTalk 1.5](https://github.com/TMElyralab/MuseTalk) 局部重绘说话人的嘴部。对照页左右共用一条配音，林夏的镜头裁自第一集第 57 至 134 帧，周叔的镜头取自第 426 至 521 帧，含结尾的短切镜。旧的二维实验仅作历史素材。

每种语言在第一集处理 439 帧、第二集 393 帧、第三集 538 帧、预告 343 帧，共 6,852 帧。仅在选定的发言镜头中处理可以跟踪的脸。人脸离开画面、大幅侧转、部分遮挡、旧照片和听者反应镜头可能保留原画。可核对[逐片处理清单](lip-sync.json)及[检测记录](../../../outputs/幕桥体验升级/evidence/lip-sync.json)。

在 16 条视频上分别对比原画与重绘画面，使用同一配音检查音画匹配。按 40 毫秒的步长计算，各视频整体最佳偏移均为 0。该检测只覆盖选取的说话画面，不能判断每个音节或人物表情是否自然。可以[逐句复看](../../../outputs/幕桥体验升级/index.html#lipEvidence)，具体方法见[复核说明](../../docs/数字人口型同步.md)。

## 配音和字幕

原片为本剧创作了英语对白、母亲的录音与站台环境声。英语发布版保留原混音。其他三个语种使用 [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) 的本地角色声线，日语由 Open JTalk 提供读音，西语与葡语使用 eSpeak NG 前端。西语采用拉美发音配置，目标市场是墨西哥。母亲的留言单独处理成旧广播效果。环境声以独立音源混入，无背景音乐。

日语版第三集的母亲留言使用 HTS Voice “Mei”，由 MMDAgent 项目组发布。Copyright (c) 2009–2013 Nagoya Institute of Technology, Department of Computer Science。[项目主页](https://www.mmdagent.jp/) · [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) · [中文说明与随附英文原文](../../../outputs/幕桥体验升级/voice-credits.html)。这段语音在合成后经过变速、滤波、压缩和回声处理。

正式样片根据已校对的 [剧本](../script.json) 制作。浏览器中用于验证「改写西语后转日语」的 [测试片](../../../outputs/幕桥体验升级/converted-ja.mp4) 故意将第一句改成“列车明天出发”，与正片分开。工作台中的临时试配采用用户当前改稿，制作时需另行确认字幕与配音。

## 本地复核

在已配置本地模型、FFmpeg 和字体的 `reelbridge` 目录中，可重新生成四语正片到独立目录。横屏原始混音为 [preview-source.mp4](preview-source.mp4)，重做配音或重剪后，须重新[生成、检查并发布口型版本](../../docs/数字人口型同步.md#重做四语样片)。

```powershell
$py = ".\.tools\python312\python.exe"
& $py scripts/localize_samples.py --output .qa/rebuilt-episodes
& $py tests/check_samples.py
```

若手头保留原始镜头和分轨，可用 `scripts/edit_motion.py --takes <镜头目录> --mix <混音目录> --output <新的输出目录>` 复剪。混音输入为 `episode-1.wav` 至 `episode-3.wav`、`station-bed.wav` 和 `trailer.wav`。原始生成素材、中间文件和模型不随演示包分发。早期 90 秒的 [分镜剪辑](STORYBOARDS.md) 仍保留，供旧项目读取对应的原片与时间码。
