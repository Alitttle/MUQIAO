# ruff: noqa: E402
"""Offline A/V alignment check for the original film and its released dubs.

Independent of the lip generator. Uses the SyncNet v2 reference architecture
(https://github.com/joonson/syncnet_python) and an explicitly supplied, verified
evaluation model. No downloads, face profiles or source videos in the report.
"""

import argparse
import hashlib
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app import lipsync, media

lipsync.activate()

import cv2
import numpy as np
import torch
import torch.nn.functional as F
from app.lipsync.pipeline import Video, frames, prepare
from scripts.sync_samples import LANGS, PLAYS, digest, mix_file, takes

EXPECTED = "961e8696f888fce4f3f3a6c3d5b3267cf5b343100b238e79b2659bff2c605442"
torch.set_num_threads(2)


class Score:
    def __init__(self, file, device="cuda"):
        self.device = device
        if digest(file) != EXPECTED:
            raise ValueError("Unexpected SyncNet v2 model")
        self.w = torch.load(file, map_location=device, weights_only=True)

    def run(self, x, lip):
        # Parallel audio and video towers, then a 1024-D embedding.
        s = "lip" if lip else "aud"

        def params(block, i):
            return {
                k.rsplit(".", 1)[-1]: v
                for k, v in self.w.items()
                if k.startswith("net" + block + s + "." + str(i) + ".")
            }

        def bn(x, block, i):
            p = params(block, i)
            return F.relu(
                F.batch_norm(
                    x, p["running_mean"], p["running_var"], p["weight"], p["bias"]
                )
            )

        for i in [0, 4, 8, 11, 14, 18]:
            layer = params("cnn", i)
            if lip:
                x = F.conv3d(
                    x,
                    layer["weight"],
                    layer["bias"],
                    (1, 2, 2) if i in [0, 4] else 1,
                    (0, 1, 1) if i not in [0, 18] else 0,
                )
                x = bn(x, "cnn", i + 1)
                if i in [0, 4, 14]:
                    x = F.max_pool3d(
                        x, (1, 3, 3), (1, 2, 2), (0, 1, 1) if i == 4 else 0
                    )
            else:
                x = bn(
                    F.conv2d(
                        x, layer["weight"], layer["bias"], padding=1 if i != 18 else 0
                    ),
                    "cnn",
                    i + 1,
                )
                if i in [4, 14]:
                    x = F.max_pool2d(x, 3, (1, 2) if i == 4 else 2)
        x = x.flatten(1)
        for i in [0, 3]:
            layer = params("fc", i)
            x = F.linear(x, layer["weight"], layer["bias"])
            if i == 0:
                x = bn(x, "fc", 1)
        return x.float().cpu().numpy()

    def sound(self, path):
        # 25 ms MFCC, hop 10 ms, 26 triangular filters, energy and 12 cepstra.
        s = np.frombuffer(
            media.ffmpeg(
                *media.input_args(path),
                "-map",
                "0:a:0",
                "-vn",
                "-ac",
                "1",
                "-ar",
                "16000",
                "-f",
                "s16le",
                "pipe:1",
            ),
            "<i2",
        ).astype(np.float64)
        x = np.pad(np.r_[s[0], s[1:] - 0.97 * s[:-1]], (0, 1000))
        spec = (
            np.abs(
                np.fft.rfft(
                    np.lib.stride_tricks.sliding_window_view(x, 400)[::160], 512, axis=1
                )
            )
            ** 2
            / 512
        )
        h = np.linspace(0, np.log(1 + 8000 / 700), 28)
        edge = np.floor(700 * np.expm1(h) * 513 / 16000).astype(int)
        m = np.zeros((257, 26))
        for i, (left, center, right) in enumerate(zip(edge, edge[1:], edge[2:])):
            m[left:center, i] = np.arange(center - left) / (center - left)
            m[center:right, i] = np.arange(right - center, 0, -1) / (right - center)
        u = np.log(np.maximum(spec @ m, np.finfo(float).eps))
        n = np.arange(13)
        dct = np.cos(np.pi / 26 * (np.arange(26)[:, None] + 0.5) * n) * np.sqrt(2 / 26)
        mf = u @ dct * (1 + 11 * np.sin(n * np.pi / 22))
        mf[:, 0] = np.log(np.maximum(spec.sum(axis=1), np.finfo(float).eps))
        inputs = np.lib.stride_tricks.sliding_window_view(mf, 20, axis=0)[::4, None]
        return np.concatenate(
            [
                self.run(
                    torch.tensor(v, dtype=torch.float32, device=self.device), False
                )
                for v in np.array_split(inputs, 6)
            ]
        )

    def lips(self, patches):
        # Each vector describes five successive frames at 25 Hz.
        if not patches:
            return {}
        keys = sorted([i for i in patches if all(i + k in patches for k in range(5))])
        result = {}
        for k in range(0, len(keys), 24):
            batch = keys[k : k + 24]
            x = np.stack(
                [np.stack([patches[j] for j in range(i, i + 5)]) for i in batch]
            )
            feat = self.run(
                torch.as_tensor(x, device=self.device).permute(0, 4, 1, 2, 3).float(),
                True,
            )
            result.update(dict(zip(batch, feat)))
        return result


def view(img, face):
    length = face.height
    cx = (face.box[0] + face.box[2]) * 0.5
    top = face.mouth[-1, 1] - length * 1.02
    patch = cv2.warpAffine(
        img,
        np.array([[1, 0, -cx + length * 0.7], [0, 1, -top]], np.float32),
        (round(length * 1.4), round(length * 1.4)),
        borderMode=cv2.BORDER_REPLICATE,
    )
    return np.ascontiguousarray(cv2.resize(patch, (224, 224))[:, :, ::-1])


def comparison(sound, lips, steps=12):
    idx = np.array(sorted(j for j in lips if j >= steps and j + steps < len(sound)))
    if not len(idx):
        return None
    offsets = np.arange(-steps, steps + 1)
    dist = np.linalg.norm(
        np.stack([lips[i] for i in idx])[:, None] - sound[idx[:, None] + offsets],
        axis=-1,
    )
    mean = dist.mean(axis=0)
    med = np.median(mean)
    return dict(
        n=len(idx),
        offset_ms=int(offsets[mean.argmin()] * 40),
        matched=round(float(mean[steps]), 3),
        min=round(float(mean.min()), 3),
        score=round(float(med - mean[steps]), 3),
        best=round(float(med - mean.min()), 3),
        curve=[round(float(v), 3) for v in mean],
    )


def at25(patches, fps=24):
    return {
        i: patches[round(i * fps / 25)]
        for i in range(round(max(patches) * 25 / fps) + 1)
        if round(i * fps / 25) in patches
    }


def picture(scorer, path, found, fps, plan):
    video = Video.load(path, media.probe(path))
    patches = {
        i: view(image, found[i]) for i, image in enumerate(frames(video)) if i in found
    }
    features = scorer.lips(at25(patches, fps))
    # Ignore windows crossing a cut between two speaking shots.
    return {
        j: v
        for j, v in features.items()
        if plan[round(j * fps / 25)] == plan[round((j + 4) * fps / 25)]
    }


def by_dialogue(cues, plan, fps, signal, original, result):
    """Surface local mismatches that an episode-level average could hide."""
    selected = {}
    for j in result:
        window = plan[round(j * fps / 25)]
        if window:
            selected.setdefault(window.key, []).append(j)
    rows = []
    for cue in cues:
        indices = selected.get(cue["key"], [])
        baseline = comparison(signal, {i: original[i] for i in indices})
        generated = comparison(signal, {i: result[i] for i in indices})
        row = {
            "cue": cue["key"],
            "from_ms": cue["start"],
            "to_ms": cue["end"],
            "windows": 0,
        }
        if generated and baseline:
            row.update(
                windows=generated["n"],
                source_score=baseline["score"],
                localized_score=generated["score"],
                offset_ms=generated["offset_ms"],
            )
        rows.append(row)
    return rows


def audio_digest(path):
    data = media.ffmpeg(
        *media.input_args(path), "-map", "0:a:0", "-c:a", "copy", "-f", "adts", "pipe:1"
    )
    return hashlib.sha256(data).hexdigest()


def verification_files(folder, play, plan, found, cues):
    """Check fresh renders against the receipt, not just against their names."""
    matrix = folder / "matrix"
    receipt = json.loads((matrix / "acceptance.json").read_bytes())
    rows = [r for r in receipt["renders"] if r["episode"] == int(play[-1])]
    if len(rows) != len(LANGS) or {r["locale"] for r in rows} != set(LANGS):
        raise ValueError("Missing a studio render for " + play)
    for row in rows:
        path = matrix / mix_file(play, row["locale"]).name
        if row["file"] != path.name or row["sha256"] != digest(path):
            raise ValueError("Render no longer matches its receipt: " + path.name)
        recorded = {
            n: span["key"].removeprefix("s")
            for span in row["lip_sync"]["ranges"]
            for n in range(span["start"], span["end"])
        }
        if recorded != {n: plan[n].key for n in found}:
            raise ValueError("Speaking windows changed for " + path.name)
        yield path
    if play == "ep01":
        journey = folder / "language-journey.mjs"
        path = journey / "converted-ja.mp4"
        package = json.loads((journey / "package-check.json").read_bytes())
        edits = json.loads((journey / "approved-script.json").read_bytes())
        if package["sha256"] != digest(path) or [
            (c["start"], c["end"]) for c in edits["segments"]
        ] != [(c["start"], c["end"]) for c in cues]:
            raise ValueError("Edited dialogue or MP4 no longer matches the test")
        yield path


def measure(scorer, play, args):
    source, cues = takes(play)
    video = Video.load(source, media.probe(source))
    plan, found, _ = prepare(video, cues, {}, digest(source))
    original = picture(scorer, source, found, video.fps, plan)
    rows = []
    if args.verification:
        files = verification_files(args.verification, play, plan, found, cues)
    else:
        files = (mix_file(play, locale) for locale in LANGS)
    for file in files:
        if args.staged:
            file = args.staged / file.name
        info = media.probe(file)
        if (info["width"], info["height"], info["fps"]) != (
            video.width,
            video.height,
            video.fps,
        ):
            raise ValueError("Video dimensions or frame rate changed: " + file.name)
        signal = scorer.sound(file)
        result = picture(scorer, file, found, video.fps, plan)
        if result.keys() != original.keys():
            raise RuntimeError("Missing matching frames: " + file.name)
        old = comparison(signal, original)
        new = comparison(signal, result)
        audio = audio_digest(file)
        if args.before and audio != audio_digest(args.before / file.name):
            raise RuntimeError("The approved audio changed: " + file.name)
        row = {
            "video": file.name,
            "sha256": digest(file),
            "audio_sha256": audio,
            "processed_frames": len(found),
            "source": old,
            "localized": new,
            "dialogue": by_dialogue(cues, plan, video.fps, signal, original, result),
        }
        rows.append(row)
        print(
            file.name,
            "frames",
            len(found),
            "baseline",
            old["score"],
            "sync",
            new["score"],
            "best offset (ms)",
            new["offset_ms"],
            flush=True,
        )
    return rows


def manual_timing(scorer, folder):
    """Two previews use the same recording and differ only by 160 ms of mouth timing."""
    source, cues = takes("ep01")
    clips = folder / "lip-sync.mjs"
    files = [clips / "preview-ja.mp4", clips / "preview-delay160.mp4"]
    original, delayed = files
    audio = audio_digest(original)
    if audio_digest(delayed) != audio or media.probe(original) != media.probe(delayed):
        raise ValueError(
            "A visual adjustment changed the approved audio or clip duration"
        )
    meta = media.probe(original)
    start = cues[0]["start"] - 160
    video = Video.load(source, meta, start)
    plan, found, _ = prepare(video, cues[:1], {}, digest(source))
    if len(found) != 78:
        raise ValueError("Unexpected speaking window in preview")
    signal = scorer.sound(original)
    results = []
    for path in files:
        visual = picture(scorer, path, found, video.fps, plan)
        sample = comparison(signal, visual)
        if not sample or sample["best"] < 0.5:
            raise ValueError(
                "The audio/video comparison is inconclusive for " + path.name
            )
        results.append({"clip": path.name, "sha256": digest(path), **sample})
    # A visually late mouth matches earlier audio. Compare the difference,
    # not the absolute best bin of either clip.
    delta = results[0]["offset_ms"] - results[1]["offset_ms"]
    if abs(delta - 160) > 40:
        raise ValueError(f"Expected a 160 ms visual delay, estimated {delta} ms")
    print("PASS identical AAC, requested +160 ms mouth delay, estimated", delta, "ms")
    return {
        "说明": "同一句日语录音，只在第二次试做时把口型推迟 160 毫秒。两条视频内的 AAC 字节相同，检测结果为两次最佳偏移之差。",
        "aac_sha256": audio,
        "requested_delay_ms": 160,
        "observed_delay_ms": delta,
        "previews": results,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--device", choices=("cpu", "cuda"), default="cuda")
    parser.add_argument(
        "--before", type=Path, help="Optional folder of approved pre-sync audio mixes"
    )
    parser.add_argument(
        "--staged", type=Path, help="Generated samples before publication"
    )
    parser.add_argument(
        "--verification",
        type=Path,
        help="Measure the 12 newly rendered episodes and edited Japanese MP4 from a --matrix --lip-sync test directory",
    )
    parser.add_argument("--output", type=Path, default=ROOT / ".qa/lip-alignment.json")
    parser.add_argument("--play", nargs="+", choices=PLAYS)
    args = parser.parse_args()
    if args.verification and (args.before or args.staged or args.play):
        parser.error(
            "Use --verification on its own without --before, --play or --staged"
        )
    args.play = args.play or [
        p for p in PLAYS if not args.verification or p.startswith("ep")
    ]
    report = {
        "说明": "以同一配音对照原画和同步后画面。正片三集和预告按镜头选择可见说话人，连续五帧组成检测窗口，不跨镜头。仅代表所测画面整体的时间匹配，不能证明每个音节、人物选择或表情都正确。",
        "方法": "SyncNet v2，25 Hz，前后各 12 帧。offset_ms 是平均音画距离最小时的音频相对位移，步长 40 ms。score 是位移距离中位数减去零偏移距离，越大表示同一时点对其它时差的匹配优势越强。原画信号弱时不解读其时差。",
        "逐句": "dialogue 按台词单独计算，短镜头和静音段的匹配分差可能很小。windows 为有效连续窗口数，0 表示没有足够画面，不能推断同步情况。",
        "device": args.device,
        "model_sha256": EXPECTED,
        "checked_audio_against_previous_version": bool(args.before),
        "videos": [],
    }
    if args.verification:
        report["说明"] = (
            "工作台新合成的三集四语成片，加上改写西语再转日语的导出结果。对照组沿用同一条新配音，画面取自原片。按原片可见说话人位置连续取五帧，不跨切镜。结果只反映所测窗口的匹配关系。"
        )
    scorer = Score(args.model, args.device)
    args.output.parent.mkdir(exist_ok=True, parents=True)
    with torch.inference_mode():
        if args.verification:
            report["manual_timing"] = manual_timing(scorer, args.verification)
        for play in args.play:
            report["videos"].extend(measure(scorer, play, args))
            args.output.write_text(
                json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
            )


if __name__ == "__main__":
    main()
