"""Install the optional Windows Vulkan build of llama.cpp and Qwen locally."""

import concurrent.futures
import hashlib
import shutil
import tempfile
import urllib.request
import zipfile
from pathlib import Path

TOOLS = Path(__file__).resolve().parents[1] / ".tools"
ENGINE = TOOLS / "llama"
WEIGHTS = TOOLS / "models" / "Qwen3-4B-Instruct-2507-Q5_K_M.gguf"
ENGINE_URL = (
    "https://github.com/ggml-org/llama.cpp/releases/download/b13727/llama-b13727-bin-win-vulkan-x64.zip"
)
WEIGHTS_URL = (
    "https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF/resolve/"
    "a06e946bb6b655725eafa393f4a9745d460374c9/" + WEIGHTS.name
)


def get_checked(url, dest, checksum):
    digest = hashlib.sha256()
    request = urllib.request.Request(url, headers={"User-Agent": "MUQIAO/1.0"})
    with urllib.request.urlopen(request, timeout=90) as response, dest.open("wb") as stream:
        size = 0
        while data := response.read(2**20):
            digest.update(data)
            stream.write(data)
            size += len(data)
            if size % (256 * 2**20) == 0:
                print(dest.name, size // 2**20, "MiB", flush=True)
    if digest.hexdigest() != checksum:
        raise ValueError("Checksum mismatch: " + dest.name)
    print(dest.name, "SHA-256 verified", flush=True)


def engine():
    if (ENGINE / "llama-completion.exe").is_file():
        return
    with tempfile.TemporaryDirectory(dir=TOOLS) as temp:
        stage = Path(temp)
        path = stage / "llama.cpp.zip"
        get_checked(ENGINE_URL, path, "7c0b32b1b8a233a6e86c4f77746270b923a37d0de0fb4191d4613fc0974f96de")
        payload = stage / "engine"
        payload.mkdir()
        with zipfile.ZipFile(path) as archive:
            for entry in archive.infolist():
                name = Path(entry.filename).name
                if (
                    not name.endswith(".dll")
                    and not name.startswith("LICENSE")
                    and name
                    not in {
                        "llama-completion.exe",
                        "llama-cli.exe",
                        "llama-server.exe",
                    }
                ):
                    continue
                if entry.is_dir() or not name or entry.file_size > 300_000_000:
                    continue
                with archive.open(entry) as src, (payload / name).open("xb") as dest:
                    shutil.copyfileobj(src, dest)
        if not (payload / "llama.dll").exists():
            raise RuntimeError("llama.cpp archive incomplete")
        # TemporaryDirectory is owner-only on Windows. Copy into a directory
        # that inherits the workspace ACL so the local account can use it.
        shutil.copytree(payload, ENGINE, copy_function=shutil.copyfile)
    print("llama.cpp installed", flush=True)


def weights():
    if WEIGHTS.exists():
        return
    WEIGHTS.parent.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=WEIGHTS.parent) as temp:
        path = Path(temp) / WEIGHTS.name
        get_checked(WEIGHTS_URL, path, "5bde5e9d883622acb02bf77fe7dcbc56a8b9a9ad4be78a72ca23a532658b4ecb")
        staging = WEIGHTS.with_suffix(".install")
        shutil.copyfile(path, staging)
        staging.rename(WEIGHTS)


if __name__ == "__main__":
    TOOLS.mkdir(exist_ok=True)
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        tasks = [pool.submit(fn) for fn in (engine, weights)]
        for task in tasks:
            task.result()
