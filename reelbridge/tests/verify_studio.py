"""Run acceptance in a disposable organization with a real worker. Never use the daily server."""

import argparse
import asyncio
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))


@contextmanager
def local_studio():
    import uvicorn
    from app.db import engine
    from app.schema import upgrade
    from app.worker import serve

    upgrade()
    if os.name == "nt":
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        server = uvicorn.Server(uvicorn.Config("app.main:app", log_level="warning", access_log=False))
        worker_stop = threading.Event()
        api = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
        worker = threading.Thread(target=serve, args=(worker_stop,), daemon=True)
        try:
            api.start()
            worker.start()
            for _ in range(200):
                if server.started and worker.is_alive():
                    break
                if not api.is_alive() or not worker.is_alive():
                    raise RuntimeError("Test service exited before startup")
                time.sleep(0.1)
            else:
                raise TimeoutError("Test service did not become ready")
            yield f"http://127.0.0.1:{port}"
        finally:
            server.should_exit = True
            worker_stop.set()
            api.join(timeout=30)
            worker.join(timeout=30)
            engine.dispose()
            if worker.is_alive() or api.is_alive():
                raise RuntimeError("A test request is still active")


def verify():
    parser = argparse.ArgumentParser(description="使用独立数据库检查幕桥工作台，包括语种和浏览器回归。")
    parser.add_argument("--lip-sync", action="store_true", help="在三集四语合成矩阵中启用真实口型模型")
    parser.add_argument("--matrix", action="store_true", help="额外用 ASR 重新制作三集四语成片")
    parser.add_argument("--evidence", action="store_true", help="使用本次矩阵结果更新 evidence/ 的样片和截图")
    args = parser.parse_args()
    if args.lip_sync and not args.matrix:
        parser.error("--lip-sync 请搭配 --matrix 使用")
    if args.evidence and not args.matrix:
        parser.error("--evidence 请搭配 --matrix 使用")
    if not (ROOT / "dist/app/index.html").is_file():
        parser.error("请先执行 npm.cmd run build")
    node = os.environ.get("REEL_NODE") or shutil.which("node")
    if not node:
        parser.error("请安装 Node.js 或配置 REEL_NODE")
    os.chdir(ROOT)
    # Do not inherit external DB, mail origin, cache, object storage, or model service settings.
    for key in (
        "REEL_DATABASE_URL",
        "REEL_REDIS_URL",
        "REEL_S3_ENDPOINT",
        "REEL_OLLAMA_MODEL",
        "REEL_ACCOUNT_ORIGIN",
        "REEL_BASE_URL",
        "REEL_TEST_TICKET",
    ):
        os.environ.pop(key, None)
    out = ROOT / ".qa" / datetime.now().strftime("verify-%Y%m%d-%H%M%S-%f")
    out.mkdir(parents=True)
    print(f"验收记录 {out}", flush=True)
    os.environ.update(
        PYTHONUTF8="1",
        PYTHONPATH=str(ROOT) + (os.pathsep + os.environ["PYTHONPATH"] if os.environ.get("PYTHONPATH") else ""),
        REEL_STUDIO_FULL="1",
        REEL_STUDIO_EVIDENCE=str(out / "studio"),
        REEL_TEST_OUTPUT=str(out / "distribution"),
        REEL_AUDIO_EVIDENCE=str(out / "audio-verification.json"),
    )
    report = {"started": datetime.now(timezone.utc).isoformat(), "tests": []}
    failed = []

    def run(name, *flags):
        start = time.monotonic()
        log = out / (name + ".log")
        path = "tests/" + name
        env = dict(os.environ, REEL_UI_EVIDENCE=str(out / name))
        command = [node if name.endswith(".mjs") else sys.executable, path, *flags]
        with log.open("w", encoding="utf8") as stream:
            result = subprocess.run(command, env=env, stdout=stream, stderr=subprocess.STDOUT)
        row = {"name": name, "code": result.returncode, "seconds": round(time.monotonic() - start, 2)}
        report["tests"].append(row)
        if result.returncode:
            failed.append(name)
            print(log.read_text(encoding="utf8", errors="replace")[-1400:], flush=True)
        print("FAIL" if result.returncode else "PASS", name, row["seconds"], flush=True)
        (out / "summary.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf8")

    with tempfile.TemporaryDirectory(prefix="muqiao-verify-") as folder:
        os.environ.update(REEL_DATA=folder, REEL_TEST_ACCOUNT_DATA=folder)
        with local_studio() as base:
            os.environ["REEL_BASE_URL"] = base
            for test in (
                "layout-stress",
                "language-journey",
                "first-project",
                "onboarding",
                "guided",
                "guided-languages",
                "lip-sync",
                "voice-credits",
                "human-recording",
                "production-tools",
                "browser",
                "review-progress",
                "studio-workbench",
                "timing-tools",
                "proofreading",
                "subtitle-import",
                "workspace-navigation",
                "project-resources",
                "marketing-pages",
                "premiere",
                "hero-motion",
                "accounts-browser",
            ):
                run(test + ".mjs")
        os.environ.pop("REEL_BASE_URL", None)
        for test in ("guided", "quick_start", "translation", "accounts", "project_resources", "review_notes", "ops", "ops_browser"):
            run(test + ".py")
        run("lip_selection.py")
        if args.lip_sync:
            run("lip_import.py")
        run("distribution.py", "--browser")
        clips = out / "language-journey.mjs"
        run("check_delivery.py", str(clips))
        matrix = out / "matrix"
        if args.matrix:
            run("acceptance.py", "--matrix", "--output", str(matrix), *(["--lip-sync"] if args.lip_sync else []))
        run(
            "check_samples.py",
            str(clips / "converted-ja.mp4"),
            str(clips / "preview-ja.mp4"),
            *(["--matrix-dir", str(matrix)] if args.matrix else []),
        )
        if args.evidence and not failed:
            (ROOT / "evidence").mkdir(exist_ok=True)
            for item in matrix.iterdir():
                shutil.copyfile(item, ROOT / "evidence" / item.name)
            for file in ("browser.json", "项目工作台.png", "字幕工作台.png"):
                shutil.copyfile(out / "browser.mjs" / file, ROOT / "evidence" / file)
    report.update(finished=datetime.now(timezone.utc).isoformat(), failed=failed)
    (out / "summary.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf8")
    if failed:
        raise SystemExit("失败项目 " + ", ".join(failed))
    print(f"通过 {len(report['tests'])} 组。详见 {out / 'summary.json'}")


if __name__ == "__main__":
    verify()
