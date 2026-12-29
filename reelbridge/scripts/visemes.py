"""Experimental audio-to-viseme timeline and a schematic front-view animation."""

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.db import ROOT
from app.media import ffmpeg, input_args, probe

# Width, height and vertical offset of each 2-D mouth pose in the demonstration rig.
POSES = {
    "X": (17, 1.5, 0),
    "A": (20, 2, 0),
    "B": (25, 5, 0),
    "C": (23, 12, 2),
    "D": (20, 21, 5),
    "E": (15, 12, 3),
    "F": (10, 8, 1),
    "G": (22, 5, 1),
    "H": (22, 11, 2),
}


def pose_image(symbol, dest):
    y, x = np.mgrid[0:480, 0:480] / 2
    pixels = np.zeros((480, 480, 3), dtype=np.uint8)
    pixels[:] = [232, 237, 237]

    def oval(cx, cy, rx, ry, color):
        mask = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1
        pixels[mask] = color
        return mask

    oval(120, 126, 77, 87, (36, 58, 63))
    oval(120, 125, 75, 85, (240, 203, 170))
    oval(96, 109, 4, 5, (39, 37, 34))
    oval(144, 109, 4, 5, (39, 37, 34))
    oval(120, 133, 5, 2, (193, 142, 110))
    rx, ry, shift = POSES[symbol]
    cy = 157 + shift
    mouth = oval(120, cy, rx, ry, (89, 45, 44))
    if symbol in {"B", "C", "D", "G", "H"}:
        pixels[mouth & (y < cy - ry * 0.40)] = (249, 237, 218)
    if symbol in {"C", "D", "H"}:
        pixels[mouth & (y > cy + ry * (0.0 if symbol == "H" else 0.55))] = (198, 112, 110)
    dest.write_bytes(b"P6\n480 480\n255\n" + pixels.tobytes())


def main():
    parser = argparse.ArgumentParser(description="将已授权对白转换为二维口型时间轴与同步示意视频。")
    parser.add_argument("input", type=Path)
    parser.add_argument("--out", type=Path, required=True, help="Output file prefix")
    parser.add_argument("--start", type=float, default=0)
    parser.add_argument("--seconds", type=float, default=10)
    parser.add_argument("--recognizer", choices=["phonetic", "pocketSphinx"], default="phonetic")
    args = parser.parse_args()
    if args.start < 0 or not 0 < args.seconds <= 60:
        parser.error("实验窗口须为 0–60 秒且起点非负。")
    src = args.input.resolve()
    clip, timeline = args.out.with_suffix(".mp4").resolve(), args.out.with_suffix(".json").resolve()
    if src in (clip, timeline):
        parser.error("输出名称必须与输入素材不同。")
    exe = os.getenv("REEL_RHUBARB") or shutil.which("rhubarb")
    if not exe:
        local = next((ROOT / ".tools").glob("Rhubarb-Lip-Sync-*/rhubarb.exe"), None)
        exe = str(local) if local else None
    if not exe:
        parser.error("请安装 Rhubarb Lip Sync 1.14，并设置 REEL_RHUBARB 为可执行文件路径。")
    clip.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        ffmpeg(
            "-ss",
            str(args.start),
            *input_args(src),
            "-t",
            str(args.seconds),
            "-vn",
            "-ac",
            "1",
            "-ar",
            "16000",
            "line.wav",
            cwd=work,
        )
        run = subprocess.run(
            [exe, "-r", args.recognizer, "-f", "json", "-o", "poses.json", "line.wav"],
            cwd=work,
            timeout=120,
            capture_output=True,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        if run.returncode:
            raise RuntimeError("Rhubarb 未能识别片段。请检查音频时长与工具安装。")
        result = json.loads((work / "poses.json").read_text("utf-8"))
        cues = result["mouthCues"]
        if not cues or not any(c["value"] not in {"A", "X"} for c in cues):
            raise ValueError("所选片段缺少可辨识口型。请选择包含对白的时间段。")
        if any(c["value"] not in POSES or c["end"] <= c["start"] for c in cues):
            raise ValueError("无效的口型或持续时间。")
        for symbol in {c["value"] for c in cues}:
            pose_image(symbol, work / f"{symbol}.ppm")
        track = "".join(f"file '{c['value']}.ppm'\nduration {c['end'] - c['start']:.3f}\n" for c in cues)
        (work / "poses.txt").write_text(track + f"file '{cues[-1]['value']}.ppm'\n", "ascii")
        ffmpeg(
            "-f",
            "concat",
            "-safe",
            "1",
            "-i",
            "poses.txt",
            "-i",
            "line.wav",
            "-map",
            "0:v",
            "-map",
            "1:a",
            "-vf",
            "fps=25,scale=360:360:flags=lanczos",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-shortest",
            "-movflags",
            "+faststart",
            "preview.mp4",
            cwd=work,
        )
        qc = probe(work / "preview.mp4")
        if abs(qc["duration"] / 1000 - result["metadata"]["duration"]) > 0.12:
            raise ValueError("预览时长与口型时间轴不匹配。")
        result["metadata"].update(
            soundFile=src.name,
            sourceOffset=args.start,
            recognizer=args.recognizer,
            method="Rhubarb Lip Sync 1.14.0",
            preview="二维正面示意图",
            frames_per_second=25,
        )
        shutil.copyfile(work / "preview.mp4", clip)
        timeline.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", "utf-8")
        print(f"{len(cues)} cues, {qc['duration']} ms, {len({c['value'] for c in cues})} shapes")


if __name__ == "__main__":
    main()
