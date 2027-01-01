"""Select at most one speaker in each continuous shot. No identity profiles are stored."""

from dataclasses import dataclass, replace
from itertools import groupby
from math import hypot

import cv2
import numpy as np

from . import MODELS

# Points retained for the lower-face matte, in clockwise order.
JAW = [
    234,
    93,
    132,
    58,
    172,
    136,
    150,
    149,
    176,
    148,
    152,
    377,
    400,
    378,
    379,
    365,
    397,
    288,
    361,
    323,
    454,
    263,
    33,
]


@dataclass
class Face:
    x: float
    y: float
    height: float
    gap: float
    box: np.ndarray
    mouth: np.ndarray
    jaw: np.ndarray
    strength: float = 1.0

    def distance(self, other):
        size = min(self.height, other.height)
        return (
            hypot(self.x - other.x, self.y - other.y) + abs(self.height - other.height)
        ) / size


def measure(points, rotation, width, height):
    yaw = np.degrees(np.arcsin(np.clip(rotation[0, 2], -1, 1)))
    pitch = np.degrees(np.arcsin(np.clip(rotation[1, 2], -1, 1)))
    roll = np.degrees(np.arctan2(rotation[1, 0], rotation[0, 0]))
    if abs(yaw) > 54 or abs(pitch) > 38 or abs(roll) > 33:
        return None
    length = np.linalg.norm(points[10] - points[152])
    lips = np.linalg.norm(points[61] - points[291])
    if length < 86 or lips < 20 or lips < length * 0.119:
        return None
    center = (points[13] + points[14]) / 2
    x, y = center
    if min(x, width - x) < lips * 0.53 or min(y, height - y) < 0.16 * length:
        return None
    chin = max(points[JAW, 1])
    top = max(0, 2 * points[5, 1] - chin)
    box = np.array(
        [
            max(0, points[:, 0].min()),
            top,
            min(width, points[:, 0].max()),
            min(height, chin + 0.035 * length),
        ],
        np.float32,
    )
    if box[2] - box[0] < 0.43 * length or box[3] - top < 0.58 * length:
        return None
    mouth = np.vstack((center, points[[61, 291, 2, 0, 17, 152]]))
    return Face(
        float(points[1, 0]),
        float(points[1, 1]),
        float(length),
        float(np.linalg.norm(points[13] - points[14]) / length),
        box,
        mouth,
        points[JAW],
    )


def detector():
    import mediapipe as mp

    task = mp.tasks.vision
    return task.FaceLandmarker.create_from_options(
        task.FaceLandmarkerOptions(
            base_options=mp.tasks.BaseOptions(
                model_asset_buffer=(MODELS / "face_landmarker.task").read_bytes()
            ),
            num_faces=4,
            min_face_detection_confidence=0.34,
            min_face_presence_confidence=0.47,
            output_facial_transformation_matrixes=True,
        )
    )


def detect(image, model, width, height):
    import mediapipe as mp

    result = model.detect(
        mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(image))
    )
    found = []
    for landmarks, transform in zip(
        result.face_landmarks, result.facial_transformation_matrixes
    ):
        xy = np.array([(p.x * width, p.y * height) for p in landmarks], np.float32)
        face = measure(xy, transform, width, height)
        if face is not None:
            found.append(face)
    return found


def tracks(detections):
    paths = []
    for index, faces in detections:
        # A short missed detection may be bridged within a shot, never across a cut.
        pairs = [
            (p[next(reversed(p))].distance(face), k, j)
            for k, p in enumerate(paths)
            if index - next(reversed(p)) <= 3
            for j, face in enumerate(faces)
        ]
        used, taken = set(), set()
        for dist, k, j in sorted(pairs):
            if dist > 0.37 or k in used or j in taken:
                continue
            paths[k][index] = faces[j]
            used.add(k)
            taken.add(j)
        for j, face in enumerate(faces):
            if j not in taken:
                paths.append({index: face})
    return [p for p in paths if len(p) >= 4]


def choose(paths, window, width):
    """Be conservative on imports. An ambiguous counter-shot stays untouched."""
    choices = []
    for path in paths:
        faces = list(path.values())
        x = float(np.median([f.x for f in faces])) / width
        side = window.target
        if (
            (side == "left" and x > 0.54)
            or (side == "right" and x < 0.46)
            or (side == "center" and not 0.24 <= x <= 0.76)
        ):
            continue
        activity = float(np.ptp(np.percentile([f.gap for f in faces], [8, 92])))
        prominence = float(np.median([f.height for f in faces])) * len(path) ** 0.5
        if side != "auto":
            dest = {"left": 0, "center": 0.5, "right": 1}[side]
            score = 1 - abs(x - dest)
        else:
            score = prominence * (1 if window.directed else max(0.008, activity))
        choices.append((score, activity, path))
    if not choices:
        return None, "no_face"
    choices.sort(key=lambda e: -e[0])
    score, activity, best = choices[0]
    if not window.directed and window.target == "auto":
        if activity < 0.018:
            return None, "uncertain"
        if len(choices) > 1 and score < 2.1 * choices[1][0]:
            return None, "multiple"
    return best, None


def stable_path(path):
    for i, j in zip(sorted(path), sorted(path)[1:]):
        if j == i + 1:
            continue
        left, right = path[i], path[j]
        for n in range(i + 1, j):
            t = (n - i) / (j - i)
            path[n] = replace(
                left,
                **{
                    name: getattr(left, name) * (1 - t) + getattr(right, name) * t
                    for name in ("box", "jaw", "mouth", "height", "x", "y")
                },
            )
    first, last = min(path), max(path)
    for i in range(first, last + 1):
        face = path[i]
        neighbors = [path[k] for k in range(max(first, i - 2), min(i + 3, last + 1))]
        # Smooth the crop scale and location but keep this frame's own mouth contour.
        box = 0.6 * face.box + 0.4 * np.mean([f.box for f in neighbors], axis=0)
        yield i, replace(face, box=np.rint(box).astype(int))


def analyze(images, plan, width, height, progress=None):
    chosen, reasons = {}, {}

    def assign(window, group):
        paths = tracks(group)
        # When an actor leaves and comes back, decide independently on either
        # side of a gap. Simultaneously visible faces compete for one track.
        for _, bundle in groupby_overlap(paths):
            path, reason = choose(bundle, window, width)
            if reason:
                reasons[window.key] = reason
                continue
            for index, face in stable_path(path):
                chosen[index] = face

    with detector() as model:
        last, prev, group = None, None, []
        for i, image in enumerate(images):
            if i >= len(plan):
                break
            if progress and i % 12 == 0:
                progress("scan", i, len(plan))
            window = plan[i]
            thumb = (
                None
                if not window
                else cv2.resize(image, (32, 24), interpolation=cv2.INTER_AREA)
            )
            cut = window != last or (
                thumb is not None
                and prev is not None
                and cv2.absdiff(thumb, prev).mean() > 24
            )
            if cut and group:
                assign(last, group)
                group = []
            if window:
                group.append((i, detect(image, model, width, height)))
            last, prev = window, thumb
        if group:
            assign(last, group)
    return chosen, reasons


def groupby_overlap(paths):
    end, group = -1, 0

    def section(path):
        nonlocal group, end
        if min(path) > end:
            group += 1
        end = max(end, max(path))
        return group

    return groupby(paths, section)
