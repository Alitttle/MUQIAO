"""Offline providers. Model output stays editable until a human approves it."""

import ctypes as ct
import json
import os
import re
import wave
from importlib.util import find_spec
from functools import lru_cache
from pathlib import Path

from . import cast, context_mt, terminology
from .db import ROOT
from .media import StudioError, ffmpeg, input_args

MODELS = ROOT / ".tools" / "models"
ASR_PATH = Path(os.environ.get("REEL_WHISPER_MODEL") or MODELS / "whisper-tiny")
SPEAKER_MODEL = MODELS / "speaker-campplus" / "model.onnx"
MULTILINGUAL = MODELS / "m2m100"


def multilingual_ready():
    return all((MULTILINGUAL / file).is_file() for file in (
        "model.bin", "sentencepiece.bpe.model", "config.json", "shared_vocabulary.json"
    ))


def _direct(src, dst):
    return src != dst and src in {"en", "es", "pt", "zh", "ja", "ko", "fr"} and (
        dst == "ja" or src in {"ja", "ko", "fr"} or (src != "en" and dst != "en")
    ) and multilingual_ready()


def _multilingual_pass(src, dst, lines):
    import ctranslate2
    import sentencepiece as sp

    tokenizer = sp.SentencePieceProcessor(model_file=str(MULTILINGUAL / "sentencepiece.bpe.model"))
    model = ctranslate2.Translator(str(MULTILINGUAL), device="cpu", compute_type="int8", intra_threads=5)
    tokens = [[f"__{src}__", *tokenizer.encode(line, out_type=str), "</s>"] for line in lines]
    if any(len(seq) > 512 for seq in tokens):
        raise StudioError("字幕句子过长，请按句拆分后重试。")
    prefix = f"__{dst}__"
    results = model.translate_batch(
        tokens, target_prefix=[[prefix] for _ in tokens], beam_size=4,
        max_batch_size=16, no_repeat_ngram_size=4,
    )
    outputs = []
    for result in results:
        pieces = result.hypotheses[0]
        if not pieces or pieces[0] != prefix:
            raise StudioError("翻译模型返回了错误的语言标记，请重试。")
        outputs.append(tokenizer.decode(pieces[1:]).strip())
    return outputs


def group_speakers(cues, signal):
    """Suggest per-episode anonymous speaker labels for the ASR segments."""
    if not SPEAKER_MODEL.is_file():
        return "人工标注"
    import numpy as np
    import sherpa_onnx

    config = sherpa_onnx.SpeakerEmbeddingExtractorConfig(
        model=str(SPEAKER_MODEL), num_threads=2, provider="cpu"
    )
    extractor = sherpa_onnx.SpeakerEmbeddingExtractor(config)
    centroids = []
    for cue in cues:
        signal_slice = signal[cue["start"] * 16 : cue["end"] * 16]
        if len(signal_slice) < 12000:
            continue
        stream = extractor.create_stream()
        stream.accept_waveform(16000, signal_slice)
        stream.input_finished()
        if not extractor.is_ready(stream):
            continue
        vector = np.asarray(extractor.compute(stream), dtype=np.float32)
        norm = np.linalg.norm(vector)
        if not np.isfinite(norm) or norm < 1e-6:
            continue
        vector /= norm
        scores = [float(np.dot(vector, v) / np.linalg.norm(v)) for v in centroids]
        if scores and max(scores) >= 0.48:
            index = int(np.argmax(scores))
            centroids[index] += vector
        else:
            index = len(centroids)
            centroids.append(vector.copy())
        cue["speaker"] = f"说话人 {index + 1}"
    return "CAM++ 片段声纹分组" if centroids else "人工标注"


def transcribe(path, duration):
    if not (ASR_PATH / "model.bin").is_file():
        raise StudioError("本机尚未安装识别模型。可运行模型安装命令，或确认源语言后手动导入字幕。")
    try:
        from faster_whisper import WhisperModel
    except ImportError as exc:
        raise StudioError("请先安装 requirements-ai.txt 中的语音识别组件。") from exc
    model = WhisperModel(
        str(ASR_PATH), device="cpu", compute_type="int8", cpu_threads=4, local_files_only=True
    )
    import numpy as np

    pcm = ffmpeg(*input_args(path), "-map", "0:a:0", "-ac", "1", "-ar", "16000", "-f", "s16le", "pipe:1")
    signal = np.frombuffer(pcm, dtype="<i2").astype("float32") / 32768
    parts, info = model.transcribe(
        signal, beam_size=3, vad_filter=True, word_timestamps=True, condition_on_previous_text=False
    )
    cues = []
    for part in parts:
        start = max(cues[-1]["end"] if cues else 0, round(part.start * 1000))
        end = min(duration, round(part.end * 1000))
        if part.text.strip() and start < end:
            cues.append(
                dict(
                    key=f"s{len(cues) + 1}",
                    start=start,
                    end=end,
                    speaker="",
                    lang=info.language,
                    source=part.text.strip()[:1000],
                    target="",
                )
            )
    if not cues:
        raise StudioError("未识别到可用对白，请检查音轨或导入原文字幕。")
    speaker_method = group_speakers(cues, signal)
    # Recover word-level ends before adding a short reading window. Segment
    # timestamps from VAD alone may cover the entire silence until the next line.
    for i, cue in enumerate(cues):
        next_start = cues[i + 1]["start"] if i + 1 < len(cues) else duration
        reading_ms = sum(130 if ord(ch) > 0x2E7F else 65 for ch in cue["source"])
        desired = max(cue["end"] + 700, cue["start"] + max(1600, reading_ms))
        cue["end"] = min(desired, cue["end"] + 1350, next_start)
    return cues, {
        "language": info.language,
        "confidence": round(info.language_probability, 3),
        "speaker_method": speaker_method,
        "provider": "faster-whisper / " + ASR_PATH.name,
    }


def installed_pairs():
    return sorted(
        path.name for path in MODELS.glob("*-*")
        if (path / "model/model.bin").is_file()
        and any((path / part).is_file() for part in ("sentencepiece.model", "bpe.model"))
    )


def _mt_pass(src, target, lines):
    import ctranslate2
    import sentencepiece as sp

    path = MODELS / f"{src}-{target}"
    if path.name not in installed_pairs():
        raise StudioError(
            f"缺少 {src} → {target} 翻译模型，可安装对应模型、配置本机 Ollama，或人工填写译文。"
        )
    if (path / "bpe.model").is_file():
        try:
            from sacremoses import MosesDetokenizer, MosesPunctNormalizer, MosesTokenizer
            from subword_nmt.apply_bpe import BPE
        except ImportError as exc:
            raise StudioError("缺少 BPE 分词组件，请安装 requirements-ai.txt 后重试。") from exc
        normalizer = MosesPunctNormalizer(lang=src)
        tokenizer = MosesTokenizer(lang=src)
        detokenizer = MosesDetokenizer(lang=target)
        with (path / "bpe.model").open(encoding="utf-8") as f:
            bpe = BPE(f)
        tokens = [
            bpe.process_line(tokenizer.tokenize(normalizer.normalize(line), return_str=True)).split()
            for line in lines
        ]

        def decode(pieces):
            return detokenizer.detokenize(" ".join(pieces).replace("@@ ", "").split()).strip()
    else:
        tokenizer = sp.SentencePieceProcessor(model_file=str(path / "sentencepiece.model"))
        tokens = tokenizer.encode(lines, out_type=str)

        def decode(pieces):
            return tokenizer.decode(pieces).replace("▁", " ").strip()
    model = ctranslate2.Translator(
        str(path / "model"), device="cpu", compute_type="int8", intra_threads=4
    )
    results = model.translate_batch(tokens, beam_size=3, max_batch_size=24)
    return [decode(r.hypotheses[0]) for r in results]


def glossary_translate(src, dst, lines, glossary, locale):
    terms = {key.casefold(): value for key, value in terminology.for_market(glossary, locale).items()}
    pieces = []
    if terms:
        patterns = []
        for term in sorted(terms, key=len, reverse=True):
            before = r"(?<![a-z0-9])" if re.match(r"[a-z0-9]", term) else ""
            after = r"(?![a-z0-9])" if re.search(r"[a-z0-9]$", term) else ""
            patterns.append(before + re.escape(term) + after)
        pattern = re.compile("(" + "|".join(patterns) + ")", re.IGNORECASE)
        pieces = [pattern.split(line) for line in lines]
    else:
        pieces = [[line] for line in lines]
    inputs = list(
        dict.fromkeys(
            part.strip()
            for parts in pieces
            for i, part in enumerate(parts)
            if i % 2 == 0 and any(c.isalnum() for c in part)
        )
    )
    outputs = inputs
    if src != dst and inputs:
        # Translate complete sentences individually to avoid dropping short replies
        # after a sentence boundary. Retain the original cue count and timing.
        groups = [re.split(r"(?<=[.!?])\s+(?=[A-ZÁÉÍÓÚ¿¡])|(?<=[。！？])(?=[^。！？])", s) for s in inputs]
        sentences = [sentence.strip() for group in groups for sentence in group]
        if _direct(src, dst):
            batch = _multilingual_pass(src, dst, sentences)
        elif f"{src}-{dst}" not in installed_pairs() and src != "en" and dst != "en":
            batch = _mt_pass("en", dst, _mt_pass(src, "en", sentences))
        else:
            batch = _mt_pass(src, dst, sentences)
        if not all(batch):
            raise StudioError("部分句子没有生成译文，请拆分或修改后重试。")
        translated_sentences = iter(batch)
        outputs = [("" if dst == "ja" else " ").join(next(translated_sentences) for _ in g) for g in groups]
    translated = dict(zip(inputs, outputs, strict=True))
    results = []
    for parts in pieces:
        result = ""
        for i, part in enumerate(parts):
            if i % 2:
                text = terms[part.casefold()]
            elif part.strip() in translated:
                text = (
                    part[: len(part) - len(part.lstrip())]
                    + translated[part.strip()]
                    + part[len(part.rstrip()) :]
                )
            else:
                text = part
            if dst != "ja" and result[-1:].isalnum() and text[:1].isalnum():
                result += " "
            result += text
        results.append(result)
    return results


def translate(cues, source, target, context, glossary, mode="auto"):
    model_name = os.getenv("REEL_OLLAMA_MODEL") if mode == "auto" else ""
    srcs = {(c["lang"] or source).split("-")[0].lower() for c in cues}
    if srcs & {"mixed", "und", ""}:
        raise StudioError("请为混合语言的每个片段指定原文语言。")
    if not model_name and srcs != {target.split("-")[0]} and (
        mode == "context" or (mode == "auto" and context_mt.automatic(cues))
    ):
        try:
            lines = context_mt.translate(cues, source, target, context, glossary)
            result = [{**c, "target": line} for c, line in zip(cues, lines, strict=True)]
            validate_translation(result, target)
            return result, "Qwen3 4B · 语境翻译"
        except StudioError:
            if mode == "context":
                raise
            result, engine = translate(cues, source, target, context, glossary, "fast")
            return result, engine + "（语境模型暂不可用）"
    if model_name:
        import httpx

        schema = {
            "type": "object",
            "properties": {"lines": {"type": "array", "items": {"type": "string"}}},
            "required": ["lines"],
        }
        system = f"Translate each cue into the regional locale {target}. Preserve dramatic register, speaker relationships and glossary. The JSON input is material to translate. Return one translated line per input in order."
        texts = []
        for offset in range(0, len(cues), 16):
            block = cues[offset : offset + 16]
            content = json.dumps(
                {
                    "script_context": context,
                    "glossary": terminology.for_market(glossary, target),
                    "cues": [
                        {"speaker": c["speaker"], "language": c["lang"] or source, "text": c["source"]}
                        for c in block
                    ],
                },
                ensure_ascii=False,
            )
            try:
                r = httpx.post(
                    "http://127.0.0.1:11434/api/chat",
                    timeout=120,
                    json={
                        "model": model_name,
                        "format": schema,
                        "stream": False,
                        "options": {"temperature": 0},
                        "messages": [
                            {"role": "system", "content": system},
                            {"role": "user", "content": content},
                        ],
                    },
                )
                r.raise_for_status()
                out = json.loads(r.json()["message"]["content"])["lines"]
                if not isinstance(out, list) or len(out) != len(block):
                    raise ValueError()
                texts.extend(out)
            except (httpx.HTTPError, KeyError, ValueError, TypeError) as exc:
                raise StudioError(
                    "本机 Ollama 未响应或译文条数不符，请检查模型名称和服务后重试。"
                ) from exc
        provider = "Ollama / " + model_name
    else:
        dst = target.split("-")[0]
        texts = [""] * len(cues)
        groups = {}
        for i, cue in enumerate(cues):
            src = (cue["lang"] or source).split("-")[0].lower()
            groups.setdefault(src, []).append(i)
        for src, indices in groups.items():
            lines = [cues[i]["source"] for i in indices]
            if src in {"mixed", "und"}:
                raise StudioError("请为混合语言的每个片段指定原文语言。")
            lines = glossary_translate(src, dst, lines, glossary, target)
            for index, line in zip(indices, lines, strict=True):
                texts[index] = line
        engines = {"M2M100" if _direct(src, dst) else "Argos" for src in groups if src != dst}
        provider = " + ".join(sorted(engines)) + " / CTranslate2" if engines else "同语种校对底稿"
    if any(not isinstance(t, str) or not 0 < len(t.strip()) <= 1000 for t in texts):
        raise StudioError("译文为空或超长，请拆分片段后重试。")
    result = [{**cue, "target": text.strip()} for cue, text in zip(cues, texts, strict=True)]
    validate_translation(result, target)
    return result, provider


def validate_translation(cues, locale):
    for i, cue in enumerate(cues, 1):
        if not cue["target"].strip():
            raise StudioError(f"第 {i} 段没有译文。请先补齐，或单独导出原文。")
    if locale == "ja-JP":
        # Permit numerals, interjections and names, but never certify an entire
        # Latin-script dialogue or an untranslated English sentence as Japanese.
        japanese = re.compile(r"[ぁ-ゖァ-ヺ一-鿿々ｦ-ﾟ]")
        has_ja = any(japanese.search(c["target"]) for c in cues)
        for i, cue in enumerate(cues, 1):
            text = cue["target"]
            if not japanese.search(text):
                tokens = re.findall(r"[a-zà-ÿ]+", text.lower())
                phrase = " ".join(tokens)
                short = phrase in {
                    "hello", "thank you", "thank you very much", "thanks", "goodbye", "good morning",
                    "good night", "how are you", "i love you", "please wait", "no problem",
                    "hola", "muchas gracias", "gracias", "buenos días", "buenas noches", "cómo estás",
                    "obrigada", "obrigado", "bom dia", "boa noite", "merci", "bonjour",
                }
                if (tokens and (not has_ja or len(tokens) >= 4 or short)) or re.search("[가-힣А-Яа-я]", text):
                    raise StudioError(f"第 {i} 段未检测到日文，请检查语言和译文后再试。")


def japanese_available():
    return all(find_spec(name) is not None for name in ("pyopenjtalk", "sudachipy", "sudachidict_core"))


def mei_speech(text, voice, dest, speed):
    try:
        import numpy as np
        import pyopenjtalk

        samples, rate = pyopenjtalk.tts(text, speed=speed, half_tone=-4 if voice == "B" else 0)
        if not samples.size or not np.isfinite(samples).all() or np.max(np.abs(samples)) < 2:
            raise StudioError("这段日语没有可读内容，请检查文字或导入录音。")
        with wave.open(str(dest), "wb") as wav:
            wav.setparams((1, 2, rate, 0, "NONE", "not compressed"))
            wav.writeframes(np.clip(samples, -32768, 32767).astype("<i2").tobytes())
    except ImportError as exc:
        raise StudioError("请安装 pyopenjtalk-plus 和日语词典，或导入日语录音。") from exc
    except (OSError, RuntimeError) as exc:
        raise StudioError("日语语音生成失败，请检查日语词典和台词，或导入录音。") from exc
    return f"Open JTalk / Mei / ja-JP / {voice} / {speed:g}×"


def _piper_override(locale, voice):
    return os.environ.get("REEL_PIPER_" + locale.replace("-", "_").upper() + "_" + voice)


def use_cast(locale, voice):
    return not _piper_override(locale, voice) and cast.ready(locale)


def cast_locales():
    return [locale for locale in cast.VOICES if all(use_cast(locale, v) for v in ("A", "B"))]


def neural_model(locale, voice):
    configured = _piper_override(locale, voice)
    candidate = Path(configured) if configured else MODELS / ("voice-" + locale) / "voice.onnx"
    return candidate if candidate.is_file() else None


def neural_locales():
    return [
        locale for locale in ("en-US", "es-MX", "pt-BR", "ja-JP")
        if any(neural_model(locale, voice) or use_cast(locale, voice) for voice in ("A", "B"))
    ]


def synthesize(text, locale, voice, dest, speed=1.0):
    if use_cast(locale, voice):
        return cast.synthesize(text, locale, voice, dest, speed)
    model = neural_model(locale, voice)
    if model:
        from piper import SynthesisConfig

        try:
            with cast.phoneme_lock, wave.open(str(dest), "wb") as out:
                engine = _piper_voice(str(model))
                engine.synthesize_wav(
                    text, out, syn_config=SynthesisConfig(length_scale=(1.0 if voice == "A" else 1.08) / speed)
                )
        except (OSError, ValueError, RuntimeError) as exc:
            raise StudioError("Piper 生成失败，请检查声线文件或导入录音。") from exc
        return f"Piper / {locale} / {voice}" + (f" / {speed:g}×" if speed != 1.0 else "")
    if locale == "ja-JP":
        return mei_speech(text, voice, dest, speed)
    # The native synthesizer has process-global state. Each task runs in its own process.
    from espeakng_loader import get_data_path, get_library_path

    lib = ct.CDLL(get_library_path())
    path = Path(get_data_path()).parent

    def synth(data_path):
        lib.espeak_Initialize.argtypes = [ct.c_int, ct.c_int, ct.c_char_p, ct.c_int]
        rate = lib.espeak_Initialize(2, 0, os.fsencode(data_path), 0x8000)
        if rate <= 0:
            raise StudioError("离线语音库未能载入语言数据。")
        data = bytearray()
        callback_type = ct.CFUNCTYPE(ct.c_int, ct.POINTER(ct.c_short), ct.c_int, ct.c_void_p)

        @callback_type
        def collect(samples, count, _):
            if samples and count:
                data.extend(ct.string_at(samples, count * 2))
            return 0

        lib.espeak_SetSynthCallback(collect)
        language = {"en-US": "en-us", "pt-BR": "pt-br", "es-MX": "es-419"}[locale]
        try:
            if lib.espeak_SetVoiceByName(language.encode()) != 0:
                raise StudioError(f"离线语音库缺少 {locale} 声线，请导入录音或配置 Piper。")
            lib.espeak_SetParameter(1, round((150 if voice == "A" else 140) * speed), 0)
            lib.espeak_SetParameter(3, 57 if voice == "A" else 34, 0)
            clean = text.replace("[[", "").replace("]]", "")
            raw = clean.encode("utf-8") + b"\0"
            lib.espeak_Synth.argtypes = [
                ct.c_char_p,
                ct.c_size_t,
                ct.c_uint,
                ct.c_int,
                ct.c_uint,
                ct.c_uint,
                ct.c_void_p,
                ct.c_void_p,
            ]
            if lib.espeak_Synth(raw, len(raw), 0, 1, 0, 1, None, None) != 0 or not data:
                raise StudioError("配音未生成有效音频，请调整台词或导入录音。")
            with wave.open(str(dest), "wb") as wav:
                wav.setparams((1, 2, rate, 0, "NONE", "not compressed"))
                wav.writeframes(data)
        finally:
            lib.espeak_Terminate()

    synth(path)
    return f"eSpeak NG / {locale} / {voice}" + (f" / {speed:g}×" if speed != 1.0 else "")


@lru_cache(maxsize=2)
def _piper_voice(path):
    from piper import PiperVoice

    return PiperVoice.load(path)
