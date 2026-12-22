# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "numpy"]
# ///
"""Lift a game menu off the scene behind it, for bit-perfect comparisons with the editor's look.

Screenshots must be the core's own frames (Flycast at 640x480, 1x, no filtering or AA, RetroArch's GPU Screenshot off),
the same menu page in each, taken over two different scenes (savestates make this repeatable).

uv run scripts/menu-matte.py A.png B.png OUT.png
    Pixels the same in both are the menu exactly as drawn (frame, text, icons); every other pixel is left transparent:
    the scene, or a see-through part of the menu, such as the window's stone fill.

uv run scripts/menu-matte.py A.png A-bare.png B.png B-bare.png OUT.png
    Adds each scene with the menu closed, which recovers see-through parts too, with their alpha: per pixel, shot =
    alpha * menu + (1 - alpha) * scene, solved from the two scenes (triangulation matting). Where the two scenes have
    the same colour it can't be solved; those pixels fall back to the two-shot rule. Screenshots are whole numbers, so
    alpha is only as exact as the scenes differ: about 0.5 / (difference) of the way, so pick very different scenes
    (dark against bright) for the see-through parts.

uv run scripts/menu-matte.py --test     # checks both on made-up images
"""

import sys

import numpy as np
from PIL import Image


def load(path: str) -> np.ndarray:
    return np.asarray(Image.open(path).convert('RGB'), dtype=np.float64)


def same(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    """RGBA: a's colour where a and b agree exactly, transparent elsewhere."""
    alpha = np.all(a == b, axis=2)
    return np.dstack([a, alpha * 255.0])


def solve(a: np.ndarray, a_bare: np.ndarray, b: np.ndarray, b_bare: np.ndarray) -> np.ndarray:
    """RGBA from two shots over two known scenes. With d = a_bare - b_bare, a - b = (1 - alpha) d in every channel, so
    1 - alpha is their least-squares ratio; then the menu's colour is (a - (1 - alpha) a_bare) / alpha, averaged over
    both shots. alpha is rounded to the 8 bits the game's blending has."""
    d = a_bare - b_bare
    dd = np.sum(d * d, axis=2)
    known = dd >= 3 * 8**2  # scenes at least 8 levels apart per channel: anything closer is all noise
    t = np.clip(np.sum((a - b) * d, axis=2) / np.where(known, dd, 1), 0, 1)
    alpha = np.round((1 - t) * 255) / 255
    keep = alpha > 0
    over = np.where(keep, alpha, 1)[..., None]
    t3 = (1 - alpha)[..., None]
    colour = ((a - t3 * a_bare) + (b - t3 * b_bare)) / (2 * over)
    out = np.dstack([np.clip(np.round(colour), 0, 255), alpha * 255])
    out[~keep] = 0
    fallback = same(a, b)
    out[~known] = fallback[~known]
    print(f'{np.count_nonzero(~known)} pixels had matching scenes and fell back to the two-shot rule', file=sys.stderr)
    return out


def save(rgba: np.ndarray, path: str) -> None:
    Image.fromarray(rgba.astype(np.uint8), 'RGBA').save(path)
    print(f'{path}: {np.count_nonzero(rgba[..., 3] == 255)} opaque, '
          f'{np.count_nonzero((rgba[..., 3] > 0) & (rgba[..., 3] < 255))} see-through, '
          f'{np.count_nonzero(rgba[..., 3] == 0)} transparent', file=sys.stderr)


def test() -> None:
    rng = np.random.default_rng(1)
    h, w = 8, 8
    menu = rng.integers(0, 256, (h, w, 3)).astype(np.float64)
    alpha = np.zeros((h, w))
    alpha[2:6, 2:6] = 1  # an opaque block
    alpha[0, :] = 128 / 255  # a see-through strip
    s1 = rng.integers(0, 64, (h, w, 3)).astype(np.float64)
    s2 = s1 + 192  # far from s1 everywhere, so alpha comes out within a level
    over = lambda s: np.round(alpha[..., None] * menu + (1 - alpha[..., None]) * s)
    a, b = over(s1), over(s2)

    two = same(a, b)
    assert np.array_equal(two[..., 3] == 255, alpha == 1), 'two shots: opaque where the menu is'
    assert np.array_equal(two[alpha == 1][:, :3], menu[alpha == 1]), 'two shots: exact colours'

    four = solve(a, s1, b, s2)
    assert np.all(np.abs(four[..., 3] - np.round(alpha * 255)) <= 1), 'four shots: alpha'
    for y, x in zip(*np.nonzero(alpha)):
        assert np.all(np.abs(four[y, x, :3] - menu[y, x]) <= 2), f'four shots: colour at {x},{y}'
    print('ok')


if __name__ == '__main__':
    args = sys.argv[1:]
    if args == ['--test']:
        test()
    elif len(args) == 3:
        save(same(load(args[0]), load(args[1])), args[2])
    elif len(args) == 5:
        save(solve(*(load(p) for p in args[:4])), args[4])
    else:
        sys.exit(__doc__)
