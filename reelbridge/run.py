import argparse
import asyncio
import multiprocessing as mp
import os
import json
import socket
import threading
import time
import urllib.request
import webbrowser

from app.db import ROOT
from app.infrastructure import prepare_store, signals
from app.schema import upgrade


def studio_ready(url):
    try:
        with urllib.request.urlopen(url + "/api/v1/health", timeout=0.8) as response:
            health = json.load(response)
            return health.get("name") == "ReelBridge Studio" and health.get("status") == "ok"
    except (OSError, ValueError):
        return False


def open_when_ready(url):
    for _ in range(50):
        if studio_ready(url):
            webbrowser.open(url + "/")
            return
        time.sleep(0.2)


def main():
    import uvicorn
    from app.worker import serve

    parser = argparse.ArgumentParser(description="本地启动幕桥制作工作台")
    parser.add_argument("--port", type=int, default=8716)
    parser.add_argument(
        "--open", action="store_true", help="Open the local workspace in the default browser"
    )
    args = parser.parse_args()
    url = f"http://127.0.0.1:{args.port}"
    with socket.socket() as check:
        if check.connect_ex(("127.0.0.1", args.port)) == 0:
            if studio_ready(url):
                if args.open:
                    webbrowser.open(url + "/")
                print(url, flush=True)
                return
            raise SystemExit(f"端口 {args.port} 已被其他程序占用。请使用 --port 选择空闲端口。")
    if not (ROOT / "dist/index.html").exists():
        raise SystemExit("请先运行 npm run build。")
    os.chdir(ROOT)
    upgrade()
    prepare_store()
    signals()
    stop = mp.Event()
    worker = mp.Process(target=serve, args=(stop,), name="reelbridge-worker")
    worker.start()
    print(f"幕桥 MUQIAO  {url}/", flush=True)
    if args.open:
        threading.Thread(target=open_when_ready, args=(url,), daemon=True).start()
    if os.name == "nt":
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
    try:
        uvicorn.run(
            "app.main:app", host="127.0.0.1", port=args.port, log_level="warning", access_log=False
        )
    finally:
        stop.set()
        worker.join(timeout=5)
        if worker.is_alive():
            worker.terminate()


if __name__ == "__main__":
    mp.freeze_support()
    main()
