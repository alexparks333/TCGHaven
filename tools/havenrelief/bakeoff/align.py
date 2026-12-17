"""How well does each AI map line up with the art? Edges of the art vs edges of the map, phase
correlation in a 4×4 grid of tiles: the shift (px at 2048) each tile needs. Generated maps
(Nano Banana 3, Hi3D, Meshy…) can drift; a relief that doesn't sit on its own art looks wrong.

    python align.py path/to/art.jpeg   -> prints a table, writes out/bakeoff/<art>/sheet/align.json
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage
from skimage.registration import phase_cross_correlation

from common import OUT

N = 2048


def edges(a):
    a = ndimage.gaussian_filter(a.astype(np.float32), 1.2)
    g = np.hypot(ndimage.sobel(a, 0), ndimage.sobel(a, 1))
    return g / (np.percentile(g, 99) + 1e-6)


def load(p, kind):
    im = Image.open(p)
    if im.mode in ("I;16", "I;16B", "I"):
        a = np.asarray(im, np.float32)
    elif kind == "normals":
        a = np.asarray(im.convert("RGB"), np.float32)
        a = a[..., 0] * 0.5 + a[..., 1] * 0.5  # slopes show the shapes' edges
    else:
        a = np.asarray(im.convert("L"), np.float32)
    if a.shape != (N, N):
        a = np.asarray(Image.fromarray(a, "F").resize((N, N), Image.BILINEAR))
    return a


def main(art):
    base = OUT / Path(art).stem
    ref = edges(np.asarray(Image.open(art).convert("L").resize((N, N)), np.float32))
    cands = {
        "current normals (Marigold v1.1)": (base / "current/normal.png", "normals"),
        "current depth (Marigold v1.1)": (base / "current/layers.png", "packed"),
        "Hi3D relief": (base / "fal-hi3d-relief/00.png", "height"),
        "Meshy relief": (base / "fal-meshy-relief-low/00.png", "height"),
        "NB3 normals": (base / "fal-nb3-normals/00.png", "normals"),
        "NB3 instances": (base / "fal-nb3-instances/00.png", "normals"),
        "NB3 edit height": (base / "fal-nb3-edit-height/00.png", "height"),
        "PATINA height": (base / "fal-patina/04.png", "height"),
        "PATINA normal": (base / "fal-patina/01.png", "normals"),
        "Iris-Z depth": (base / "fal-iris-z/00.png", "height"),
    }
    for i in range(1, 6):
        cands[f"NB3 layer {i - 1}"] = (base / f"fal-nb3-layers/{i - 1:02d}.png", "height")
    out = {}
    print(f"{'map':34} {'global dx,dy':>14} {'tiles: median':>14} {'max':>6}  (px at 2048)")
    for name, (p, kind) in cands.items():
        if not p.exists():
            continue
        if kind == "packed":
            a = np.asarray(Image.open(p).convert("RGB"), np.float32)
            a = a[..., 0] * 256 + a[..., 1]
        else:
            a = load(p, kind)
        e = edges(a)
        g = phase_cross_correlation(ref, e, upsample_factor=4, normalization=None)[0]
        T = N // 4
        shifts = []
        for ty in range(4):
            for tx in range(4):
                sl = (slice(ty * T, (ty + 1) * T), slice(tx * T, (tx + 1) * T))
                if ref[sl].mean() < 0.05 or e[sl].mean() < 0.02:
                    continue
                s = phase_cross_correlation(ref[sl], e[sl], upsample_factor=4, normalization=None)[0]
                shifts.append(float(np.hypot(*s)))
        med, mx = (float(np.median(shifts)), float(np.max(shifts))) if shifts else (None, None)
        out[name] = {"global": [float(g[1]), float(g[0])], "tile_median": med, "tile_max": mx, "tiles": len(shifts)}
        print(f"{name:34} {g[1]:6.1f},{g[0]:6.1f} {med if med is not None else float('nan'):14.1f} {mx if mx is not None else float('nan'):6.1f}")
    (base / "sheet" / "align.json").write_text(json.dumps(out, indent=1))


if __name__ == "__main__":
    main(sys.argv[1])
