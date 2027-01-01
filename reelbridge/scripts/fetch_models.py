"""Explicit one-time download of public models. Runtime inference stays offline."""

import argparse
import concurrent.futures
import hashlib
import json
import shutil
import tempfile
import urllib.request
import zipfile
from pathlib import Path

MODELS = Path(__file__).resolve().parents[1] / ".tools" / "models"
INDEX = "https://raw.githubusercontent.com/argosopentech/argospm-index/main/index.json"
VOICES = {
    "voice-en-US": "en/en_US/lessac/low/en_US-lessac-low",
    "voice-es-MX": "es/es_MX/ald/medium/es_MX-ald-medium",
    "voice-pt-BR": "pt/pt_BR/faber/medium/pt_BR-faber-medium",
}


# Pin the graph, vocabulary and the two different voices per language together.
KOKORO_REV = "1939ad2a8e416c0acfeecc08a694d14ef25f2231"
KOKORO = {
    "onnx/model_quantized.onnx": "fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478",
    "tokenizer.json": "77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34",
    "voices/af_heart.bin": "d583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b",
    "voices/am_michael.bin": "1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1",
    "voices/ef_dora.bin": "f66ec66bd295acb18372e37008533a9a3228483ccd294e7538d5d9294ac9a532",
    "voices/em_alex.bin": "27809e9eafdcbcfff90a3016c697568676531de2a2c39cee29c96c7bd6b83e95",
    "voices/pf_dora.bin": "3da7b5b2d91847ebf5646f57631af6ececae3c29a89cd300f06edf9aa6cfe9ee",
    "voices/pm_alex.bin": "0175c753f59c54e7fd5a995bedef0c5ff2fb67e0043dd3dcb2ae74ec2acbeb2a",
    "voices/jf_alpha.bin": "56b479360aad9f367aeb8cef908f9201cf48b4555e488c5f4590c9dfcd978bb6",
    "voices/jm_kumo.bin": "09e959d239724c734d65661f06f14cdabcddfd476bfaaad905a937099ae9e64f"
}


def install_cast(content):
    for name, expected in KOKORO.items():
        target = content / Path(name).name
        fetch(f"https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/{KOKORO_REV}/{name}", target)
        with target.open("rb") as f:
            if hashlib.file_digest(f, "sha256").hexdigest() != expected:
                raise ValueError(f"Voice model checksum mismatch: {name}")


def fetch(url, dest):
    req = urllib.request.Request(url, headers={"User-Agent": "ReelBridge-local/0.1"})
    with urllib.request.urlopen(req, timeout=45) as response, dest.open("wb") as f:
        shutil.copyfileobj(response, f, length=1024 * 1024)


def install(name):
    dest = MODELS / name
    translation = name not in {*VOICES, "kokoro", "whisper-tiny", "speaker-campplus", "m2m100"}
    if dest.is_dir() and (
        not translation
        or (
            (dest / "model/model.bin").is_file()
            and any((dest / part).is_file() for part in ("bpe.model", "sentencepiece.model"))
        )
    ):
        return f"{name} already installed"
    with tempfile.TemporaryDirectory(dir=MODELS) as staging:
        stage = Path(staging)
        content = stage / "content"
        content.mkdir()
        if name == "kokoro":
            install_cast(content)
        elif name == "m2m100":
            repo = "mydubber-org/m2m100-418M-ct2-int8"
            with urllib.request.urlopen(f"https://huggingface.co/api/models/{repo}", timeout=30) as response:
                commit = json.load(response)["sha"]
            for file in [
                "LICENSE",
                "README.md",
                "config.json",
                "sentencepiece.bpe.model",
                "shared_vocabulary.json",
                "model.bin",
            ]:
                fetch(f"https://huggingface.co/{repo}/resolve/{commit}/{file}", content / file)
            with (content / "model.bin").open("rb") as f:
                if hashlib.file_digest(f, "sha256").hexdigest() != (
                    "590e9c7e229e84de8affe7b15487660a286d3d76e44a4ca10e33099b198d9a76"
                ):
                    raise ValueError("Translation model checksum mismatch")
        elif name == "whisper-tiny":
            repo = "Systran/faster-whisper-tiny"
            with urllib.request.urlopen(f"https://huggingface.co/api/models/{repo}", timeout=30) as response:
                commit = json.load(response)["sha"]
            for file in ["config.json", "model.bin", "tokenizer.json", "vocabulary.txt"]:
                fetch(f"https://huggingface.co/{repo}/resolve/{commit}/{file}", content / file)
        elif name == "speaker-campplus":
            url = "https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx"
            model = content / "model.onnx"
            fetch(url, model)
            with model.open("rb") as f:
                if (
                    hashlib.file_digest(f, "sha256").hexdigest()
                    != "98daf9bcf1c8abf3db374fec4c27a5eda7c58705bb3f180d057b085a72a88bb5"
                ):
                    raise ValueError("Speaker model checksum mismatch")
        elif name in VOICES:
            repo = "https://huggingface.co/rhasspy/piper-voices/resolve/main/"
            prefix = VOICES[name]
            for suffix in [".onnx", ".onnx.json"]:
                fetch(repo + prefix + suffix, content / ("voice" + suffix))
            fetch(repo + prefix.rsplit("/", 1)[0] + "/MODEL_CARD", content / "MODEL_CARD")
        else:
            with urllib.request.urlopen(INDEX, timeout=30) as response:
                packages = json.load(response)
            src, target = name.split("-")
            item = next(p for p in packages if p["from_code"] == src and p["to_code"] == target)
            url = next(u for u in item["links"] if u.startswith("https://"))
            fetch(url, stage / "package.zip")
            with zipfile.ZipFile(stage / "package.zip") as archive:
                for entry in archive.infolist():
                    parts = Path(entry.filename).parts[1:]
                    if not parts or entry.is_dir():
                        continue
                    # Only the runtime model, tokenizer and model documentation.
                    if parts[0] != "model" and parts[-1] not in {
                        "sentencepiece.model",
                        "bpe.model",
                        "source.spm",
                        "target.spm",
                        "metadata.json",
                        "README.md",
                        "LICENSE",
                    }:
                        continue
                    out = (content / Path(*parts)).resolve()
                    if not out.is_relative_to(content) or entry.file_size > 750_000_000:
                        raise ValueError("Invalid model archive")
                    out.parent.mkdir(parents=True, exist_ok=True)
                    with archive.open(entry) as inp, out.open("wb") as dst:
                        shutil.copyfileobj(inp, dst)
            if not (content / "model" / "model.bin").is_file() or not any(
                (content / name).is_file() for name in ("bpe.model", "sentencepiece.model")
            ):
                raise ValueError("Missing translation model or tokenizer")
            if dest.is_dir():
                for entry in content.rglob("*"):
                    if entry.is_file():
                        existing = dest / entry.relative_to(content)
                        if not existing.exists():
                            existing.parent.mkdir(parents=True, exist_ok=True)
                            shutil.copyfile(entry, existing)
                return f"{name} repaired"
        # Use the model directory's inherited ACL, including on Windows.
        import uuid

        transfer = MODELS / f".install-{uuid.uuid4().hex}"
        try:
            shutil.copytree(content, transfer, copy_function=shutil.copyfile)
            transfer.rename(dest)
        finally:
            if transfer.exists():
                shutil.rmtree(transfer)
    return f"{name} installed"


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "models",
        nargs="+",
        choices=[
            "m2m100",
            "kokoro",
            "whisper-tiny",
            "speaker-campplus",
            "en-es",
            "en-pt",
            "en-ja",
            "zh-en",
            "ja-en",
            "es-en",
            "pt-en",
            *VOICES,
        ],
    )
    args = parser.parse_args()
    MODELS.mkdir(parents=True, exist_ok=True)
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        futures = {pool.submit(install, n): n for n in set(args.models)}
        errors = []
        for future in concurrent.futures.as_completed(futures):
            try:
                print(future.result(), flush=True)
            except Exception as exc:
                errors.append(futures[future])
                print(f"{futures[future]}: {type(exc).__name__}: {exc}", flush=True)
        raise SystemExit(bool(errors))
