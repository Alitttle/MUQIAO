"""Turn timed, editable dialogue into camera-safe selection windows."""

from dataclasses import dataclass
import math

# The demonstration drama has an edit decision list. Only the speaking shots
# appear here. Times are original half-open frame ranges at 24 fps. Bind the
# decisions to the actual source bytes, never an uploaded name or episode title.
SHOTS = {
    "b01bff879362f6ef8db34146f0acdcb4c2a9af9f08e228a239e4c3abf5f73938": (
        (57, 135, "auto"),
        (135, 228, "auto"),
        (228, 277, "right"),
        (347, 406, "auto"),
        (406, 513, "auto"),
        (555, 614, "auto"),
        (696, 783, "auto"),
    ),
    "c49d28d0f98ec3b1e8f047b8db6104a462db99c3928f3d8b7603ed4c0a239e2b": (
        (68, 169, "auto"),
        (206, 264, "auto"),
        (362, 457, "auto"),
        (498, 594, "auto"),
        (647, 713, "auto"),
    ),
    "c9491ffafa48870b17e3419bda6ce0cab311fa629a65c887ee646c15c9e81df1": (
        (36, 137, "auto"),
        (137, 207, "right"),
        (207, 261, "left"),
        (261, 332, "auto"),
        (332, 426, "auto"),
        (482, 574, "auto"),
        (574, 659, "auto"),
        (689, 749, "auto"),
    ),
    "8037d6a252357f3bd5fd5e69aabe48f4d11c193bbe08554a107515b91a5b6c06": (
        (0, 84, "auto"),
        (84, 196, "auto"),
        (295, 339, "auto"),
        (370, 460, "auto"),
        (498, 557, "auto"),
        (636, 680, "auto"),
    ),
}


@dataclass(frozen=True)
class Window:
    key: str
    target: str
    shot: int
    directed: bool = False


def timeline(cues, targets, digest, fps, length, offset=0):
    """Frame -> optional selection window. Offset and cue timings are in ms."""
    plan = [None] * length
    shots = SHOTS.get(digest)
    if not cues:
        return plan

    def frame(ms):
        return max(0, min(length, round((ms - offset) * fps / 1000)))

    if shots:
        for shot, (first, last, side) in enumerate(shots):
            start, end = first * 1000 / 24, last * 1000 / 24
            overlaps = [
                (cue, min(cue["end"], end) - max(cue["start"], start)) for cue in cues
            ]
            for cue, overlap in overlaps:
                if overlap < 90:
                    continue
                choice = targets.get(cue["key"], "auto")
                if choice == "skip":
                    continue
                target = side if choice == "auto" else choice
                # Close the original speaker's mouth between a short translated
                # sentence and the cut, without touching the next reaction shot.
                single = sum(size >= 90 for _, size in overlaps) == 1
                a = frame(start if single else max(start, cue["start"]))
                b = frame(end if single else min(end, cue["end"]))
                plan[a:b] = [Window(cue["key"], target, shot, True)] * (b - a)
    else:
        for i, cue in enumerate(cues):
            side = targets.get(cue["key"], "auto")
            if side == "skip":
                continue
            a, b = frame(cue["start"]), frame(cue["end"])
            plan[a:b] = [Window(cue["key"], side, i)] * (b - a)
    return plan


def timing_steps(cues, plan, found, delays, fps, origin=0):
    """Map frame numbers to signed 20 ms *audio context* shifts.

    A positive visual delay reads an earlier context. Keep the centre of each
    shifted window out of adjacent dialogue. Never retime frames, WAVs or SRTs.
    """
    if not delays:
        return {}
    limits = {}
    for j, cue in enumerate(cues):
        key = cue["key"]
        if not delays.get(key):
            continue
        start = (cues[j - 1]["end"] if j else origin) - origin
        end = cues[j + 1]["start"] - origin if j + 1 < len(cues) else None
        limits[key] = (
            max(0, math.ceil(start / 20)),
            math.ceil(end / 20) - 1 if end is not None else math.inf,
            -delays[key] // 20,
        )
    shifts = {}
    for i in found:
        key = plan[i].key
        if key not in limits:
            continue
        low, high, move = limits[key]
        centre = math.floor(i * (50 / fps))
        if low <= centre <= high:
            shifts[i] = max(low, min(high, centre + move)) - centre
    return shifts
