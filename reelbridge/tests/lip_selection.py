"""Camera decisions, imports, dual actors and invisible speech, without a GPU."""

from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from isolated_runtime import temp  # noqa: E402
from app.lipsync import MODELS, activate  # noqa: E402
from app.lipsync.directions import SHOTS, timeline  # noqa: E402
from scripts.sync_samples import PLAYS, digest, takes  # noqa: E402


def editorial():
    for play in PLAYS:
        path, cues = takes(play)
        key = digest(path)
        frame_count = 768 if play == "trailer" else 864
        assert key in SHOTS
        plan = timeline(cues, {}, key, 24, frame_count)
        assert {w.key for w in plan if w} == {cue["key"] for cue in cues}
        assert not any(
            timeline(cues, {c["key"]: "skip" for c in cues}, key, 24, frame_count)
        )
        if play == "ep02":
            assert not any(plan[169:206]) and not any(plan[457:498])  # photograph
            assert not any(plan[713:763])  # reaction shot
        if play == "ep03":
            assert all(w.target == "right" for w in plan[137:207])
            assert all(w.target == "left" for w in plan[207:261])
            assert not any(plan[659:689])
        if play == "ep01":
            single = timeline(cues[:1], {}, key, 24, 83, 2340)
            assert [i for i, cell in enumerate(single) if cell] == list(range(1, 79))
    print(
        "PASS camera cuts, protected photos, listeners, manual skips and preview offsets"
    )


def timing():
    from app.lipsync.directions import timing_steps

    cues = [
        {"key": "one", "start": 0, "end": 1000},
        {"key": "two", "start": 1000, "end": 2000},
        {"key": "three", "start": 2000, "end": 3000},
    ]
    for fps in (24, 25, 29.97, 30):
        plan = timeline(cues, {}, None, fps, round(3 * fps))
        all_frames = range(len(plan))
        assert timing_steps(cues, plan, all_frames, {}, fps) == {}
        for delay in (-240, -40, 40, 240):
            ticks = timing_steps(cues, plan, all_frames, {"two": delay}, fps)
            assert ticks[round(1.5 * fps)] == -delay // 20
            for i, step in ticks.items():
                assert plan[i].key == "two" and 50 <= int(i * (50 / fps)) + step < 100
        local = timeline([cues[1]], {}, None, fps, round(fps), 1000)
        mid = round(fps / 2)
        assert timing_steps([cues[1]], local, [mid], {"two": 80}, fps, 1000) == {
            mid: -4
        }
    print(
        "PASS signed acoustic shifts at 24/25/29.97/30 fps, preview origin and dialogue boundaries"
    )


def surface():
    import cv2
    import numpy as np
    from app.lipsync.matte import _surface

    lips = np.zeros((112, 128), np.uint8)
    lips[24:88, 16:112] = 255
    original = np.empty((*lips.shape, 3), dtype=np.uint8)
    original[:] = [150, 56, 58]
    original[68:73, 42:86] = 8  # old dark opening
    generated = np.empty(original.shape, dtype=np.float32)
    generated[:] = [130, 68, 66]
    generated[34:46, 42:86] = [206, 204, 199]  # new teeth

    def gray(image):
        return cv2.cvtColor(image, cv2.COLOR_RGB2GRAY).astype(np.float32)

    area, delta = _surface(original, generated, lips, gray(original), gray(generated))
    corrected = generated.copy()
    corrected[area] += delta
    assert np.isfinite(corrected).all()
    assert np.array_equal(corrected[34:46, 42:86], generated[34:46, 42:86])
    assert gray(corrected)[68:73, 42:86].min() > 78  # no ghost opening
    assert corrected[56, 30, 0] > generated[56, 30, 0] + 5
    print(
        "PASS local lip colour follows actor while new teeth and closed mouth are preserved"
    )


def imports():
    from app import media
    from app.lipsync.matte import composite
    from app.lipsync.pipeline import Video, frames, prepare, report
    from app.lipsync.tracking import choose
    import numpy as np

    # Every test in this part treats the material as an unannotated upload.
    one, _ = takes("ep01")
    clip = Video.load(one, {**media.probe(one), "duration": 3000}, 2500)
    cues = [{"start": 2500, "end": 5500, "key": "line"}]
    plan, found, why = prepare(clip, cues, {}, None)
    assert len(found) >= 60, why
    face = found[12]
    assert choose([{j: face for j in range(12)}], plan[12], clip.width)[0] is None
    assert choose([found, found], plan[12], clip.width)[1] == "multiple"
    # Replacing a patch with a conspicuous colour proves the blend cannot alter eyes or background.
    for i, image in enumerate(frames(clip)):
        if i == 12:
            output = composite(image, face, np.full((256, 256, 3), 238, dtype=np.uint8))
            assert np.array_equal(output[: int(face.y) - 5], image[: int(face.y) - 5])
            assert np.array_equal(
                output[:, : int(face.box[0])], image[:, : int(face.box[0])]
            )
            assert np.any(output != image)
    selection = prepare(clip, cues, {"line": "skip"}, None)
    assert report(clip, cues, {"line": "skip"}, selection)["state"] == "skipped"
    two, _ = takes("ep03")
    group = Video.load(two, {**media.probe(two), "duration": 2350}, 6010)
    for side in ("left", "right"):
        dialogue = [{"start": 6010, "end": 8360, "key": "dialogue"}]
        _, found, _ = prepare(group, dialogue, {"dialogue": side}, None)
        assert len(found) >= 27, (side, len(found))
        xs = [face.mouth[0, 0] / group.width for face in found.values()]
        assert max(xs) < 0.55 if side == "left" else min(xs) > 0.60, (side, xs)
    photo, _ = takes("ep02")
    still = Video.load(photo, {**media.probe(photo), "duration": 1300}, 7080)
    _, found, _ = prepare(
        still, [{"start": 7080, "end": 8380, "key": "photo"}], {}, None
    )
    assert not found, len(found)
    print(
        "PASS unknown clip, two moving heads, ambiguous tracks, unchanged eyes/background and photo"
    )


if __name__ == "__main__":
    try:
        editorial()
        timing()
        if (MODELS / "face_landmarker.task").is_file():
            activate()
            surface()
            imports()
        else:
            print("SKIP optional face model was not installed")
    finally:
        temp.cleanup()
