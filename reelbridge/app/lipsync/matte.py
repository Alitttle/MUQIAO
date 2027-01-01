"""Blend only the lower-face region inside the original jawline."""

import cv2
import numpy as np


def crop(image, face):
    x, y, r, b = face.box
    return cv2.resize(image[y:b, x:r], (256, 256), interpolation=cv2.INTER_LANCZOS4)


def matte(face):
    x, y, r, b = face.box
    # Work on the same 256px canvas for a consistent-feather edge on large sources.
    scale = np.array([256 / (r - x), 256 / (b - y)])
    jaw = np.rint((face.jaw - (x, y)) * scale).astype(np.int32)
    # In three-quarter views, the lips project beyond the cheek contour.
    # Include their visible outline so an old lip or tooth cannot show through.
    outline = np.rint((face.mouth[[1, 2, 4, 5]] - (x, y)) * scale).astype(np.int32)
    reach = round(0.075 * face.height * scale[0])
    sides = np.array([reach, 0], np.int32)
    polygon = cv2.convexHull(np.vstack([jaw, outline + sides, outline - sides]))
    inside = np.zeros((256, 256), np.uint8)
    cv2.fillConvexPoly(inside, polygon, 255)
    margin = cv2.distanceTransform(
        cv2.copyMakeBorder(inside, 1, 1, 1, 1, cv2.BORDER_CONSTANT), cv2.DIST_L2, 3
    )[1:-1, 1:-1]
    mid, left, right, nose, upper, lower, chin = (face.mouth - (x, y)) * scale
    origin = 0.55 * mid + 0.45 * ((left + right) / 2)
    span = max(36, np.linalg.norm(left - right))
    rx = max(
        0.84 * span,
        0.33 * span + max(abs(left[0] - origin[0]), abs(right[0] - origin[0])),
        42,
    )
    ry = max(
        36,
        min(56, 0.82 * np.linalg.norm(chin - origin)),
        1.22 * np.linalg.norm(lower - mid),
    )
    angle = np.arctan2(right[1] - left[1], right[0] - left[0])
    u, v = np.cos(angle), np.sin(angle)
    dy, dx = np.ogrid[:256, :256]
    dx, dy = dx - origin[0], dy - origin[1]
    across, down = dx * u + dy * v, dy * u - dx * v
    radius = np.sqrt((across / rx) ** 2 + (down / ry) ** 2)
    # Protect the underside of the nose, beard boundary and entire silhouette.
    border = min(nose[1] - 4, upper[1] - 13, left[1] - 14, right[1] - 14)
    nose_edge = np.clip((dy + origin[1] - border) / 12, 0, 1)
    alpha = (
        np.clip((1 - radius) / 0.37, 0, 1)
        * np.clip((margin - 1) / 10, 0, 1)
        * nose_edge
    )
    return (alpha * alpha * (3 - 2 * alpha)).astype(np.float32)


def _surface(source, prediction, lips, lum, sharp):
    """Match this frame's pigment and fine texture, never its opening or teeth."""
    x, y, w, h = cv2.boundingRect(lips)
    # The 16 px margin gives the local flow some unmodified skin to follow.
    area = np.s_[max(0, y - 16) : y + h + 16, max(0, x - 16) : x + w + 16]
    actual, generated = lum[area], sharp[area]

    def blur(pixels, sigma):
        return cv2.GaussianBlur(pixels, (0, 0), sigma)

    # Displacements map the predicted patch to its own reference frame.
    # They never move the generated silhouette, eyes, teeth or jaw.
    flow = cv2.calcOpticalFlowFarneback(
        blur(generated, 0.9), blur(actual, 1.45), None, 0.5, 3, 19, 4, 7, 1.5, 0
    )
    grid = np.indices(actual.shape, dtype=np.float32)[::-1].transpose(1, 2, 0)
    points = grid + blur(flow, 1.5)

    def sample(pixels):
        return cv2.remap(
            pixels, points, None, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE
        )

    # A newly visible tooth is often brighter and less saturated than the
    # corresponding lip. Do not tint it when the original mouth is closed.
    palette = prediction[area]
    pale = np.clip((68 - np.ptp(palette, axis=2)) / 18, 0, 1)
    protect = np.clip((generated - 79) / 27, 0, 1) * pale
    matched = sample(actual)
    visible = (1 - protect) * blur(
        np.clip((48 - abs(matched - generated)) / 27, 0, 1), 0.8
    )
    confidence = np.clip(
        (44 - abs(blur(matched, 1.1) - blur(generated, 1.1))) / 29, 0, 1
    )

    # A bilateral residual rejects edges such as a dark mouth on white teeth.
    grain = actual - cv2.bilateralFilter(actual, 9, 16, 2.3)
    detail = confidence * sample(np.clip(grain, -10, 10))
    old_color = sample(source[area].astype(np.float32) - actual[:, :, None])
    new_color = palette - generated[:, :, None]
    tint = blur((old_color - new_color) * visible[:, :, None], 4.1)
    return area, visible[:, :, None] * (
        1.14 * detail[:, :, None] + 0.9 * np.clip(tint, -14, 14)
    )


def texture(source, prediction, face):
    x, y, r, b = face.box
    scale = np.array([256 / (r - x), 256 / (b - y)])
    mid, left, right, _, upper, lower, _ = (face.mouth - (x, y)) * scale
    span = max(28, np.linalg.norm(right - left))
    height = max(18, np.linalg.norm(upper - lower) * 0.55 + 4)
    lips = np.zeros((256, 256), np.uint8)
    angle = np.degrees(np.arctan2(right[1] - left[1], right[0] - left[0]))
    middle = (0.38 * mid + 0.31 * (left + right)).round().astype(int)
    cv2.ellipse(
        lips, tuple(middle), (round(span * 0.59), round(height)), angle, 0, 360, 255, -1
    )
    core = cv2.GaussianBlur(lips, (0, 0), 4).astype(np.float32) / 255
    lum = cv2.cvtColor(source, cv2.COLOR_RGB2GRAY).astype(np.float32)
    sharp = cv2.cvtColor(prediction, cv2.COLOR_RGB2GRAY)
    skin = np.clip(lum - cv2.GaussianBlur(lum, (0, 0), 1.3), -16, 16)
    edges = np.clip(sharp - cv2.GaussianBlur(sharp, (0, 0), 1.65), -18, 18)
    result = prediction + (0.78 * edges + skin * (1 - core))[:, :, None]
    area, surface = _surface(source, prediction, lips, lum, sharp)
    result[area] += core[area][:, :, None] * surface
    return result


def composite(image, face, patch):
    x, y, r, b = face.box
    result = image.copy()
    alpha = matte(face)
    original = image[y:b, x:r]
    ref = cv2.resize(original, (256, 256), interpolation=cv2.INTER_AREA)
    # Match the colour at the feathered boundary without copying old lips or teeth.
    ring = ((alpha > 0.04) & (alpha < 0.64)).astype(np.uint8)
    correction = np.array(cv2.mean(ref, mask=ring)[:3]) - np.array(
        cv2.mean(patch, mask=ring)[:3]
    )
    corrected = np.clip(
        patch.astype(np.float32) + np.clip(correction, -16, 16).astype(np.float32),
        0,
        255,
    )
    rendered = cv2.resize(
        texture(ref, corrected, face), (r - x, b - y), interpolation=cv2.INTER_CUBIC
    )
    opacity = cv2.resize(alpha, (r - x, b - y))[:, :, None] * face.strength
    result[y:b, x:r] = np.clip(
        original + opacity * (rendered - original) + 0.5, 0, 255
    ).astype(np.uint8)
    return result
