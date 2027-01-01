"""Optional offline Kokoro voice pairs. Use the installed Japanese and Piper front ends."""

import json
import re
import threading
import wave
from functools import lru_cache
from importlib.util import find_spec

from .db import ROOT
from .media import StudioError

DIRECTORY = ROOT / ".tools" / "models" / "kokoro"
GRAPH = "model_quantized.onnx"
VOICES = {
    "en-US": ("af_heart", "am_michael"),
    "es-MX": ("ef_dora", "em_alex"),
    "pt-BR": ("pf_dora", "pm_alex"),
    "ja-JP": ("jf_alpha", "jm_kumo"),
}
LANGUAGE = {"en-US": "en-us", "es-MX": "es-419", "pt-BR": "pt-br"}
# eSpeak's native phonemizer uses process-wide language state, including in Piper.
phoneme_lock = threading.Lock()


def ready(locale):
    if locale not in VOICES or find_spec("onnxruntime") is None:
        return False
    packages = (
        ("pyopenjtalk", "sudachipy", "sudachidict_core")
        if locale == "ja-JP"
        else ("piper",)
    )
    return all(find_spec(pkg) for pkg in packages) and all(
        (DIRECTORY / name).is_file()
        for name in (GRAPH, "tokenizer.json", *(v + ".bin" for v in VOICES[locale]))
    )


@lru_cache(maxsize=1)
def _session():
    import onnxruntime as ort

    options = ort.SessionOptions()
    options.intra_op_num_threads = 3
    options.inter_op_num_threads = 1
    options.log_severity_level = 3
    model = ort.InferenceSession(
        str(DIRECTORY / GRAPH), sess_options=options, providers=["CPUExecutionProvider"]
    )
    vocab = json.loads((DIRECTORY / "tokenizer.json").read_text(encoding="utf8"))[
        "model"
    ]["vocab"]
    return model, vocab


@lru_cache(maxsize=8)
def _styles(name):
    import numpy as np

    return np.fromfile(DIRECTORY / (name + ".bin"), dtype="<f4").reshape(510, 256)


@lru_cache(maxsize=1)
def _phonemizer():
    from piper.phonemize_espeak import EspeakPhonemizer

    return EspeakPhonemizer()


# Convert Open JTalk's non-IPA labels to the symbols in this graph's tokenizer.
_JA = {
    "N": "ɴ",
    "cl": "ʔ",
    "pau": ", ",
    "r": "ɾ",
    "j": "ʥ",
    "sh": "ɕ",
    "ch": "ʨ",
    "ts": "ʦ",
    "U": "u",
    "I": "i",
    "g": "ɡ",
    "f": "ɸ",
    "y": "j",
    "ky": "kj",
    "gy": "ɡj",
    "ry": "ɾj",
    "hy": "ç",
    "ny": "ɲ",
    "by": "bj",
    "my": "mj",
    "py": "pj",
    "dy": "dj",
    "ty": "tj",
}


def _japanese(text):
    import pyopenjtalk

    clauses = []
    for phrase, mark in re.findall(r"([^。！？!?]+)([。！？!?]*)", text):
        phones = pyopenjtalk.g2p(phrase, join=False)
        words = "".join(_JA.get(p, p) for p in phones).strip(", ")
        if words:
            words = re.sub(r"([aiueo])\1", r"\1ː", words.replace("ɴn", "nn"))
            clauses.append(
                words + {"？": "?", "?": "?", "!": "!", "！": "!"}.get(mark[:1], ".")
            )
    return " ".join(clauses)


def _phonemes(text, locale):
    if locale == "ja-JP":
        return _japanese(text)
    with phoneme_lock:
        sentences = _phonemizer().phonemize(LANGUAGE[locale], text)
    result = " ".join("".join(chars) for chars in sentences)
    if locale == "es-MX":
        result = result.replace("ʲ", "")
    if locale == "pt-BR":
        result = result.replace("ɐ̃y", "ɐ̃ɪ̃")
    if locale == "en-US":
        result = result.replace("ː", "").replace("ɾ", "T")
    for pair, symbol in (
        ("tʃ", "ʧ"),
        ("dʒ", "ʤ"),
        ("aɪ", "I"),
        ("aʊ", "W"),
        ("oʊ", "O"),
        ("eɪ", "A"),
        ("ɔɪ", "Y"),
    ):
        result = result.replace(pair, symbol)
    return result


def _parts(phones, limit=290):
    """Split long lines at phrase boundaries, never truncate the end of a subtitle."""
    while len(phones) > limit:
        head = phones[:limit]
        cut = max(head.rfind(c) for c in ".!?;,") + 1
        if cut < limit // 2:
            cut = head.rfind(" ") + 1 or limit
        yield phones[:cut].strip()
        phones = phones[cut:].lstrip()
    if phones:
        yield phones


def synthesize(text, locale, voice, dest, speed):
    import numpy as np

    name = VOICES[locale][int(voice == "B")]
    try:
        phones = _phonemes(text, locale)
        model, vocab = _session()
        styles = _styles(name)
        pieces = []
        for part in _parts(phones):
            ids = [vocab[c] for c in part if c in vocab and vocab[c] != 0]
            if not any(c.isalpha() for c in part):
                continue
            result = model.run(
                None,
                {
                    "input_ids": np.array([[0, *ids, 0]], dtype=np.int64),
                    "style": styles[len(ids)][None, :],
                    "speed": np.array([speed], dtype=np.float32),
                },
            )[0].reshape(-1)
            if (
                not len(result)
                or not np.isfinite(result).all()
                or abs(result).max() < 0.001
            ):
                raise StudioError("这段对白没有生成有效语音，请检查文字或更换声线。")
            pieces.append(result)
        if not pieces:
            raise StudioError("这段对白没有可朗读的内容，请填写台词。")
        speech = np.concatenate(pieces)
        # Avoid clipping louder voices and keep conversational levels similar across speakers.
        speech *= min(
            2.0, 0.86 / abs(speech).max(), 0.105 / np.sqrt(np.mean(speech**2))
        )
        with wave.open(str(dest), "wb") as wav:
            wav.setparams((1, 2, 24000, 0, "NONE", "not compressed"))
            wav.writeframes((speech * 32767).astype("<i2").tobytes())
    except StudioError:
        raise
    except Exception as exc:
        raise StudioError(
            "本机角色配音失败，请检查 Kokoro 声线包和发音词典，或导入录音。"
        ) from exc
    return f"Kokoro / {name} / {locale} / {voice} / {speed:g}×"
