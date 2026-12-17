"""Turns every method's raw output into like-for-like pictures: each height map lit by the same
light as a clay relief, each normal map lit the same way, each set of pieces in random colours.

    python compare.py path/to/art.jpeg      -> out/bakeoff/<art>/sheet/*.png + index.json
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import havenrelief as hr  # noqa: E402  (numpy/scipy only until a model is used)
from common import OUT  # noqa: E402

S = 1024  # sheet size
L = np.array([-0.55, 0.6, 0.58]); L /= np.linalg.norm(L)


def load_gray(p):
    """Any depth picture as floats 0..1 at S×S (16-bit PNG kept 16-bit; colour -> luminance)."""
    p = Path(p)
    if p.suffix == ".npy":
        a = np.load(p).astype(np.float32)
    elif p.suffix.lower() == ".exr":
        import imageio.v3 as iio
        a = np.asarray(iio.imread(p), np.float32)
        a = a[..., 0] if a.ndim == 3 else a
    else:
        im = Image.open(p)
        if im.mode in ("I;16", "I;16B", "I"):
            a = np.asarray(im, np.float32)
        else:
            a = np.asarray(im.convert("RGB"), np.float32).mean(-1)
    a = np.nan_to_num(a, nan=np.nanmin(a) if np.isfinite(a).any() else 0)
    im = Image.fromarray(a.astype(np.float32), "F").resize((S, S), Image.BILINEAR)
    return np.asarray(im, np.float32)


def norm01(a, mask):
    lo, hi = np.percentile(a[mask], [1, 99])
    return np.clip((a - lo) / max(hi - lo, 1e-9), 0, 1)


def shade_height(h, mask, relief=40.0):
    """Clay render of a height field (0..1): normals from its slopes, one light, a touch of spec."""
    gy, gx = np.gradient(ndimage.gaussian_filter(h, 0.6) * relief)
    n = np.dstack([-gx, gy, np.ones_like(h)])
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return shade_normals(n, mask)


def shade_normals(n, mask):
    dif = np.clip((n * L).sum(-1), 0, 1)
    Hv = L + [0, 0, 1]; Hv /= np.linalg.norm(Hv)
    spec = np.clip((n * Hv).sum(-1), 0, 1) ** 60
    clay = np.where(mask, 0.14 + 0.8 * dif + 0.3 * spec, 0.08)
    return Image.fromarray((np.clip(clay, 0, 1) * 255).astype(np.uint8))


def load_normals(p, flip_y=False):
    a = np.asarray(Image.open(p).convert("RGB").resize((S, S), Image.BILINEAR), np.float32) / 127.5 - 1
    if flip_y:
        a[..., 1] *= -1
    a /= np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-6)
    return a


def gray_img(a, mask):
    return Image.fromarray((np.where(mask, a, 0) * 255).astype(np.uint8))


def unpack16(p):
    a = np.asarray(Image.open(p).convert("RGB"), np.float32)
    return (a[..., 0] * 256 + a[..., 1]) / 65535


def pieces_img(ids):
    rng = np.random.default_rng(3)
    pal = rng.integers(40, 255, (ids.max() + 1, 3)).astype(np.uint8)
    pal[0] = 10
    return Image.fromarray(pal[ids])


def main(art):
    base = OUT / Path(art).stem
    sheet = base / "sheet"; sheet.mkdir(exist_ok=True)
    _, on_white, mask2k = hr.prepare(Image.open(art))
    mask = np.asarray(Image.fromarray(mask2k).resize((S, S), Image.NEAREST))
    Image.fromarray((on_white * 255).astype(np.uint8)).resize((S, S)).save(sheet / "art.png")
    index = []

    def add(key, label, kind, img, note=""):
        img.save(sheet / f"{key}.png")
        index.append({"key": key, "label": label, "kind": kind, "note": note})

    # ── current (our live pipeline) ──
    cur = base / "current"
    if cur.exists():
        layers = unpack16(cur / "layers.png"); detail = unpack16(cur / "detail.png") * 2 - 1
        pieces = np.asarray(Image.open(cur / "pieces.png").convert("RGB"), np.int64)
        pieces = pieces[..., 0] + pieces[..., 1] * 256 + pieces[..., 2] * 65536
        nrm = np.asarray(Image.open(cur / "normal.png").convert("RGB"), np.float32) / 127.5 - 1
        h8 = hr.compose(mask2k, layers, detail, pieces, levels=8)
        hs = hr.compose(mask2k, layers, detail, pieces, levels=0)
        sm = lambda a: np.asarray(Image.fromarray(a.astype(np.float32), "F").resize((S, S), Image.BILINEAR))
        add("current-layers", "Current · Marigold v1.1 depth (layers)", "height", gray_img(norm01(sm(layers), mask), mask))
        add("current-layers-lit", "Current · depth lit", "height-lit", shade_height(norm01(sm(layers), mask), mask))
        add("current-smooth-lit", "Current · default smooth pin (layers + detail) lit", "height-lit", shade_height(sm(hs), mask))
        add("current-8lv-lit", "Current · default 8-level pin lit", "height-lit", shade_height(sm(h8), mask))
        n = np.asarray(Image.fromarray(((nrm * .5 + .5) * 255).astype(np.uint8)).resize((S, S), Image.BILINEAR), np.float32) / 127.5 - 1
        add("current-normals", "Current · Marigold v1.1 normals", "normals", Image.open(cur / "normal.png").resize((S, S)))
        add("current-normals-lit", "Current · normals lit", "normals-lit", shade_normals(n / np.linalg.norm(n, axis=-1, keepdims=True), mask))
        add("current-pieces", f"Current · SAM 2.1 pieces ({pieces.max()})", "pieces",
            pieces_img(np.asarray(Image.fromarray(pieces.astype(np.int32)).resize((S, S), Image.NEAREST))))

    # ── fal height maps ──
    def first(d, exts):
        for f in sorted(d.glob("*")):
            if f.suffix.lower().lstrip(".") in exts:
                return f

    heights = {  # method -> (label, file picker, invert?)
        "hi3d-relief": ("Hi3D image-to-relief (PNG)", ("png",), False),
        "hi3d-relief-exr": ("Hi3D image-to-relief (EXR)", ("exr",), False),
        "meshy-relief-low": ("Meshy Relief (low, 16-bit)", ("png",), False),
        "marigold-v2-depth": ("Marigold V2 depth (colour-mapped PNG)", ("png", "jpg", "jpeg", "webp"), False),
        "nb3-depth": ("Nano Banana 3 metric depth (rainbow)", ("png",), False),
        "nb3-edit-height": ("Nano Banana 3 edit, prompted height", ("png", "jpg", "jpeg", "webp"), False),
        "iris-z": ("Iris-Z depth (float, ensemble 4)", ("npy",), True),
        "moge-3": ("MoGe-3 depth (NON-COMMERCIAL, reference)", ("png",), True),
        "patina": ("PATINA height (material model)", ("png",), False),
    }
    for m, (label, exts, inv) in heights.items():
        d = base / f"fal-{m}"
        f = first(d, exts) if d.exists() else None
        if m == "patina" and d.exists():
            f = d / "04.png"
        if not f:
            continue
        try:
            a = load_gray(f)
            if m == "iris-z":
                a = -a  # log depth, larger = farther
            h = norm01(a, mask)
            if inv:
                pass
            add(f"{m}", label, "height", gray_img(h, mask), note=f.name)
            add(f"{m}-lit", label + " · lit", "height-lit", shade_height(h, mask))
        except Exception as e:
            print(m, "skipped:", e)

    # ── fal normals ──
    for m, label in {"nb3-normals": "Nano Banana 3 surface normals", "patina": "PATINA normal",
                     "moge-3": "MoGe-3 normals (NON-COMMERCIAL)"}.items():
        d = base / f"fal-{m}"
        if not d.exists():
            continue
        files = sorted(d.glob("*.png")) + sorted(d.glob("*.jpg")) + sorted(d.glob("*.webp"))
        f = files[1] if m == "moge-3" and len(files) > 1 else (files[0] if files else None)
        if m in ("moge-3", "patina"):
            f = d / "01.png"
        if f:
            add(m, label, "normals", Image.open(f).convert("RGB").resize((S, S)), note=f.name)
            add(m + "-lit", label + " · lit", "normals-lit", shade_normals(load_normals(f), mask))
    (sheet / "index.json").write_text(json.dumps(index, indent=1))
    print(f"{len(index)} panels -> {sheet}")


if __name__ == "__main__":
    main(sys.argv[1])
