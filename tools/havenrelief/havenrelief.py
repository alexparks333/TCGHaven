#!/usr/bin/env python3
"""HavenRelief — the AI half of TCG Haven's pin relief tool.

    python havenrelief.py path/to/art.png            # -> out/<name>/ : the relief kit + a default pin
    python havenrelief.py art.png --levels 0         # the default pin smooth instead of in 8 levels
    python server.py                                 # the same analysis for the staff portal (see server.py)

The AI runs once per picture and makes no styling choices: it saves a "relief kit" of raw results,
and the staff portal's Relief Studio turns that into a pin with live controls (depth, smooth or
stepped, detail, raising/lowering single pieces) — no AI re-run per tweak. The models are hosted on
fal.ai (fal_engine.py, chosen in the 2026-12-17 bake-off — bakeoff/): no GPU needed here.
  1. Outline   BiRefNet v2 for art on white; art with transparency keeps its own alpha
  2. Pieces    no model: cut where the sculpt changes — the normals' creases and the layers' steps
               (fal_engine.sculpt_pieces, since 2026-12-29)
  3. Layers    Hi3D image to relief (16-bit)
  4. Detail    Nano Banana 3 surface normals, also integrated into fine height detail
  5. Material  PATINA metalness + roughness (material.png) and height (patina.png)

The kit (all 2048², 16-bit values split across two 8-bit channels since browsers only read 8-bit
PNGs: value = (R·256 + G) / 65535):
  art.webp     the colours, transparent around the pin                      -> "Pin art"
  layers.png   depth, 0..1 inside the cutout (0 outside)
  detail.png   fine detail, -1..1 stored as (d + 1) / 2
  normal.png   the normals, object space (x right, y up, z out)             -> "Normal map"
  pieces.png   object id per pixel, R + G·256 + B·65536 (0 = no object)
  material.png R = metalness, G = roughness (the Studio shows it: Metallic / Roughness views, On pin switches)
  patina.png   PATINA's height, 0..1 inside the cutout — with layers.png, the broad shape of the Smooth
               relief (the normals give its fine shape: lib/reliefStudio.ts smoothHeight)
  kit.json     { version, size, pieces, ai }
plus a pin made with default settings, for checking or uploading by hand:
  height.png   -> "Depth map"   and   clay.png / color.png previews

Needs FAL_KEY (environment or the repo's .env.local). The previous SAM 2.1 + Marigold analysis
(our own GPU) was removed on 2026-12-17; it's in git history before that date.
"""
import argparse
import json
import os
import sys
import time

import numpy as np
from PIL import Image
from scipy import ndimage

# numpy before 2.3.2 reuses temporary arrays in place by their reference count, which Python 3.14
# no longer keeps the same way inside functions: on 2048² maps it silently overwrites arrays still in
# use (2026-12-28: a bee pin came out as one giant piece and a flat detail map). Refuse to run on it.
if sys.version_info >= (3, 14) and tuple(int(x) for x in np.__version__.split(".")[:3] if x.isdigit()) < (2, 3, 2):
    raise SystemExit(f"HavenRelief: numpy {np.__version__} gives wrong answers on Python {sys.version.split()[0]}. "
                     "Make the venv with Python 3.11-3.13 (the cloud uses 3.11): uv venv --python 3.11 .venv")

MAX_SIDE = 2048
KIT_VERSION = 1
# HavenRelief's own version, MAJOR.MINOR.PATCH, shown in the staff portal with every kit (meta
# "relief_version"): MINOR with every ANALYSIS_REV (the maps change), MAJOR for a new pipeline, PATCH for
# anything that leaves the maps as they were. Every release is listed in lib/reliefStudio.ts
# RELIEF_RELEASES (with when it went live — older kits are dated by it): keep the two in step.
HAVENRELIEF_VERSION = "1.4.1"
ANALYSIS_REV = "fal6"  # in the server's cache key: changed when the analysis itself changes (the GPU era ended at r3;
                      # fal2 2026-12-28: pieces split where the colour jumps, not by exact colour;
                      # fal3 2026-12-29: pieces cut where the sculpt changes, no AI call — fal_engine.sculpt_pieces;
                      # fal4 2026-12-29: the same cuts, grouped by SAM 2 part masks + named objects (Moondream 3);
                      # fal5 2026-12-29: PATINA's height too (patina.png);
                      # fal6 2026-12-29: piece borders snapped onto the art's colour edges (snap_borders))
QUALITY = ("fast", "normal", "high")  # accepted for the Studio's requests; the hosted models have one quality


def log(msg):
    print(f"[havenrelief] {msg}", flush=True)


# ── Input ───────────────────────────────────────────────────────────────────────────────────

def prepare(src, use_alpha=True):
    """The art fitted onto a 2048 square: (the art over white as the models see it, its RGB as
    floats, the pin's mask). use_alpha=False ignores the art's transparency: it's laid on white and
    only the backdrop around the pin is cut out, as for any picture on white."""
    rgba = src.convert("RGBA")
    has_alpha = uses_alpha(src, use_alpha)
    if max(rgba.size) != MAX_SIDE or rgba.size[0] != rgba.size[1]:
        canvas = Image.new("RGBA", (MAX_SIDE, MAX_SIDE), (255, 255, 255, 0 if has_alpha else 255))
        rgba.thumbnail((MAX_SIDE, MAX_SIDE), Image.LANCZOS)
        canvas.paste(rgba, ((MAX_SIDE - rgba.size[0]) // 2, (MAX_SIDE - rgba.size[1]) // 2), rgba)
        rgba = canvas
    arr = np.asarray(rgba).astype(np.float32) / 255
    on_white = arr[..., :3] * arr[..., 3:4] + (1 - arr[..., 3:4])
    if has_alpha:
        mask = ndimage.binary_erosion(arr[..., 3] > 0.5, iterations=1)
    else:
        mask = cutout(on_white)
    return Image.fromarray((on_white * 255).astype(np.uint8)), on_white, mask


def uses_alpha(src, use_alpha=True):
    """An alpha channel only counts when it's used: a fully opaque RGBA picture on white is cut out
    like any other picture on white."""
    return bool(use_alpha and np.asarray(src.convert("RGBA"))[..., 3].min() < 128)


def cutout(a):
    """Mask of the pin: everything except the backdrop connected to the border. The backdrop is
    near-white or its grey drop shadow (low saturation, fairly light). Art that already has
    transparency uses its alpha instead — its holes included: anything transparent inside the pin
    is cut right through it."""
    mx, mn = a.max(-1), a.min(-1)
    lab, _ = ndimage.label(((mx - mn) < 0.10) & (mx > 0.45))
    border = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
    mask = ~np.isin(lab, border[border > 0])
    mask = ndimage.binary_fill_holes(ndimage.binary_opening(mask, iterations=3))
    return ndimage.binary_erosion(mask, iterations=2)


# ── Pieces: masks -> one piece id per pixel ─────────────────────────────────────────────────

def tidy_pieces(seg, mask, min_frac=0.0003):
    """Every piece one connected area of a sensible size: fragments (a big mask's leftovers
    between the parts painted over it, slivers along borders) become pieces of their own if
    they're big enough, otherwise join the piece next to them. Numbered 1..n."""
    min_area = mask.sum() * min_frac
    out = np.zeros_like(seg)
    nxt = seg.max()
    for p, sl in enumerate(ndimage.find_objects(seg), 1):
        if sl is None:
            continue
        lab, n = ndimage.label(seg[sl] == p)
        sizes = ndimage.sum(np.ones(lab.shape), lab, np.arange(1, n + 1))
        biggest = int(np.argmax(sizes)) + 1
        view = out[sl]
        for i in range(1, n + 1):
            if sizes[i - 1] < min_area:
                continue
            if i == biggest:
                view[lab == i] = p
            else:
                nxt += 1
                view[lab == i] = nxt
    hole = mask & (out == 0)
    if hole.any():
        _, (iy, ix) = ndimage.distance_transform_edt(out == 0, return_indices=True)
        out = np.where(hole, out[iy, ix], out)
    out[~mask] = 0
    ids = np.unique(out[out > 0])
    remap = np.zeros(out.max() + 1, np.int32)
    remap[ids] = np.arange(1, len(ids) + 1)
    return remap[out]


# ── Analysis: picture -> kit ────────────────────────────────────────────────────────────────

def integrate(gx, gy):
    """Least-squares surface from slopes (Poisson, FFT on a mirror-padded domain)."""
    H, W = gx.shape
    px = np.pad(gx, ((0, H), (0, W)))
    py = np.pad(gy, ((0, H), (0, W)))
    px[:, W:] = -px[:, W - 1::-1]
    px[H:, :] = px[H - 1::-1, :]
    py[H:, :] = -py[H - 1::-1, :]
    py[:, W:] = py[:, W - 1::-1]
    HH, WW = px.shape
    WX, WY = np.meshgrid(np.fft.fftfreq(WW) * 2 * np.pi, np.fft.fftfreq(HH) * 2 * np.pi)
    den = WX ** 2 + WY ** 2
    den[0, 0] = 1
    Z = (-1j * WX * np.fft.fft2(px) - 1j * WY * np.fft.fft2(py)) / den
    Z[0, 0] = 0
    return np.real(np.fft.ifft2(Z))[:H, :W]


def fine_detail(normals, mask):
    """Fine detail (-1..1): the normals' slopes integrated into height. Integrating predicted normals
    always leaves a broad drift (a false tilt across the pin), so it's removed — the layers give the
    big shape instead."""
    inside = mask.astype(np.float32)
    nz = np.clip(normals[..., 2], 0.3, 1)
    z = integrate(-normals[..., 0] / nz * inside, normals[..., 1] / nz * inside)
    s = MAX_SIDE / 40
    drift = ndimage.gaussian_filter(z * inside, s) / np.maximum(ndimage.gaussian_filter(inside, s), 1e-3)
    detail = z - drift
    detail /= max(np.abs(detail[mask]).max(), 1e-6)
    detail[~mask] = 0
    return detail


def renormal(img, mask):
    """Just the normals again, and the fine detail made from them (the Studio's "Recalculate
    Normals"): the kit's normal.png and detail.png, as images — its pieces and layers stay."""
    import fal_engine
    normals, detail = fal_engine.renormal(sys.modules[__name__], img, mask)
    return {
        "normal.png": Image.fromarray(((normals * 0.5 + 0.5) * 255).round().astype(np.uint8), "RGB"),
        "detail.png": pack16((detail + 1) / 2),
    }


def pack16(v):
    """0..1 floats -> an RGB PNG image carrying 16 bits: R = high byte, G = low byte."""
    q = np.round(np.clip(v, 0, 1) * 65535).astype(np.uint32)
    return Image.fromarray(np.dstack([q >> 8, q & 255, np.zeros_like(q)]).astype(np.uint8), "RGB")


def make_kit(src, img, on_white, mask, use_alpha=True, redo=(), reuse=None):
    """Picture -> the kit: (images, meta, raw arrays). Art on white gets its outline from BiRefNet,
    so the mask can change here. `redo`: parts to ask the models for afresh (fal_engine.PARTS)."""
    import fal_engine
    layers, detail, normals, pieces, mask, extras = fal_engine.analyze(sys.modules[__name__], img, mask, uses_alpha(src, use_alpha), redo, reuse)
    images, meta = kit_images(on_white, mask, layers, detail, normals, pieces)
    for extra in ("material.png", "patina.png"):
        if extra in extras:
            images[extra] = extras.pop(extra)
    meta["parts"] = extras.pop("parts", {})
    images.update(extras.pop("raw", {}))  # bytes: the raw answers bought this time (raw-{job}.npz)
    meta["ai"] = extras
    meta["relief_version"], meta["rev"] = HAVENRELIEF_VERSION, ANALYSIS_REV
    meta["made_at"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    return images, meta, (layers, detail, normals, pieces, mask)


def kit_images(on_white, mask, layers, detail, normals, pieces):
    """The kit's files as PIL images (name -> image), plus its kit.json."""
    alpha = (ndimage.gaussian_filter(mask.astype(np.float32), 0.8) * 255).astype(np.uint8)
    p = pieces.astype(np.uint32)
    images = {
        "art.webp": Image.fromarray(np.dstack([(on_white * 255).astype(np.uint8), alpha]), "RGBA"),
        "layers.png": pack16(layers),
        "detail.png": pack16((detail + 1) / 2),
        "normal.png": Image.fromarray(((normals * 0.5 + 0.5) * 255).round().astype(np.uint8), "RGB"),
        "pieces.png": Image.fromarray(np.dstack([p & 255, (p >> 8) & 255, (p >> 16) & 255]).astype(np.uint8), "RGB"),
    }
    meta = {"version": KIT_VERSION, "size": MAX_SIDE, "pieces": int(pieces.max())}
    return images, meta


def save_image(im, path_or_file, name):
    if name.endswith(".webp"):
        im.save(path_or_file, "WEBP", quality=92, method=6)
    else:
        im.save(path_or_file, "PNG", optimize=False, compress_level=6)


# ── A pin from the kit with fixed settings (the Studio does this live, in the browser) ──────

def piece_heights(layers, detail, pieces, mask):
    """Each piece's height for stepping (index = piece id), from the height change across its own
    borders — not its depth over the whole pin, where any tilt in the depth (the bottom of the pin
    looking nearer) pushed whole regions up a level. Along every border, the depth and the fine
    detail just inside each piece are compared; all borders are solved together (least squares),
    with a weak pull toward each piece's median depth. The detail half sees raised lettering the
    depth model misses. The heights are then spread by rank so every level gets used, instead of
    one tall group taking the top level and the rest crowding the bottom one.
    Mirrors pieceHeights() in lib/reliefLevels.ts — keep the two in step."""
    size = pieces.shape[0]
    B = max(2, round(12 * size / 2048))
    P = pieces.max() + 1
    keys, dl, dd = [], [], []
    for dy, dx in ((0, 1), (1, 0)):
        H, W = pieces.shape
        a = pieces[:H - dy, :W - dx]
        b = pieces[dy:, dx:]
        ys, xs = np.nonzero((a != b) & (a > 0) & (b > 0))
        pa, pb = pieces[ys, xs], pieces[ys + dy, xs + dx]
        sides = []
        for v in (layers, detail):
            sa = np.zeros(len(ys)); na = np.zeros(len(ys)); sb = np.zeros(len(ys)); nb = np.zeros(len(ys))
            for t in range(2, B + 1, 2):
                ya, xa = ys - dy * t, xs - dx * t
                ok = (ya >= 0) & (xa >= 0)
                ok[ok] &= pieces[ya[ok], xa[ok]] == pa[ok]
                sa[ok] += v[ya[ok], xa[ok]]; na[ok] += 1
                yb, xb = ys + dy * (t + 1), xs + dx * (t + 1)
                ok = (yb < H) & (xb < W)
                ok[ok] &= pieces[yb[ok], xb[ok]] == pb[ok]
                sb[ok] += v[yb[ok], xb[ok]]; nb[ok] += 1
            good = (na > 0) & (nb > 0)
            sides.append((np.where(good, sa / np.maximum(na, 1) - sb / np.maximum(nb, 1), 0), good))
        good = sides[0][1] & sides[1][1]
        flip = np.where(pa < pb, 1, -1)
        keys.append((np.minimum(pa, pb).astype(np.int64) * P + np.maximum(pa, pb))[good])
        dl.append((sides[0][0] * flip)[good]); dd.append((sides[1][0] * flip)[good])
    keys, dl, dd = np.concatenate(keys), np.concatenate(dl), np.concatenate(dd)
    o = np.argsort(keys, kind="stable")
    keys, dl, dd = keys[o], dl[o], dd[o]
    uk, start, count = np.unique(keys, return_index=True, return_counts=True)
    edges = []
    for k, s, n in zip(uk, start, count):
        if n >= 4:
            edges.append((k // P, k % P, float(np.median(dl[s:s + n])), float(np.median(dd[s:s + n])), int(n)))
    area = ndimage.sum(np.ones(pieces.shape), pieces, np.arange(P))
    med = np.zeros(P)
    ids = np.arange(1, P)[area[1:] > 0]
    med[ids] = ndimage.median(layers, pieces, ids)
    if edges:
        e = np.array(edges)
        den = (e[:, 4] * e[:, 3] ** 2).sum()
        k = (e[:, 4] * e[:, 2] * e[:, 3]).sum() / den if den > 0 else 0
        s = 0.5 * e[:, 2] + 0.5 * k * e[:, 3]
        a, b, n = e[:, 0].astype(int), e[:, 1].astype(int), e[:, 4]
    else:
        a = b = np.zeros(0, int); s = n = np.zeros(0)
    lam = np.where(area > 0, 2 * area / max(area[1:].sum(), 1), 0)
    rhs = lam * med
    np.add.at(rhs, a, n * s)
    np.add.at(rhs, b, -n * s)

    def A(h):
        out = lam * h
        d = n * (h[a] - h[b])
        np.add.at(out, a, d)
        np.add.at(out, b, -d)
        return out

    h = med.copy()  # conjugate gradient, from the medians
    r = rhs - A(h)
    p = r.copy()
    rr = r @ r
    for _ in range(1000):
        if rr < 1e-20:
            break
        Ap = A(p)
        alpha = rr / max(p @ Ap, 1e-30)
        h += alpha * p
        r -= alpha * Ap
        rr2 = r @ r
        p = r + (rr2 / rr) * p
        rr = rr2
    out = np.zeros(P)
    if len(ids):
        hv = h[ids]
        o = np.argsort(hv, kind="stable")
        cw = np.cumsum(area[ids][o]) - area[ids][o] / 2
        pct = np.empty(len(ids))
        pct[o] = cw / max(area[ids].sum(), 1)
        out[ids] = 0.5 * pct + 0.5 * (hv - hv.min()) / max(np.ptp(hv), 1e-9)
    return out


def compose(mask, layers, detail, pieces, levels=8, detail_amount=1.0, flat=0.0, soften=0.06):
    """Height 0..1. Stepped (levels >= 2): every piece at one of N evenly spaced heights (its
    piece_heights() value, snapped to the nearest level from area-weighted 1-D k-means), with the
    sculpted detail riding on top. Smooth (levels < 2): layers + detail. Mirrors compose() in
    lib/reliefStudio.ts at the Studio's default settings — keep the two in step."""
    if levels >= 2:
        hp = piece_heights(layers, detail, pieces, mask)
        ids = np.unique(pieces[pieces > 0])
        med = hp[ids]
        wts = np.array(ndimage.sum(np.ones_like(layers), pieces, ids))
        c = np.quantile(med, (np.arange(levels) + 0.5) / levels)
        for _ in range(50):
            k = np.abs(med[:, None] - c[None, :]).argmin(1)
            c = np.array([np.average(med[k == j], weights=wts[k == j]) if (k == j).any() else c[j] for j in range(levels)])
        rank = np.empty(levels, int)
        rank[np.argsort(c)] = np.arange(levels)
        height = np.zeros(pieces.max() + 1, np.float32)
        height[ids] = rank[np.abs(med[:, None] - c[None, :]).argmin(1)] / (levels - 1)
        sd = detail_amount * 0.3
        h = (1 - sd) * height[pieces] + sd * detail
        # Flatten, then soften only the steps (each piece's average); the detail rides on top
        P = pieces.max() + 1
        cnt = np.maximum(ndimage.sum(np.ones_like(h), pieces, np.arange(P)), 1)
        if flat > 0:
            h = h * (1 - flat) + (ndimage.sum(h, pieces, np.arange(P)) / cnt)[pieces] * flat
        steps = (ndimage.sum(h, pieces, np.arange(P)) / cnt)[pieces]
        h = ndimage.gaussian_filter(steps, max(0.5, soften * 16)) + (h - steps)
    else:
        h = 0.62 * layers + detail_amount * 0.6 * detail
    h = (h - h[mask].min()) / max(h[mask].max() - h[mask].min(), 1e-6)
    h[~mask] = 0
    return h


def previews(a, mask, n):
    L = np.array([-0.55, 0.6, 0.58])
    L /= np.linalg.norm(L)
    dif = np.clip((n * L).sum(-1), 0, 1)
    Hv = L + [0, 0, 1]
    Hv /= np.linalg.norm(Hv)
    spec = np.clip((n * Hv).sum(-1), 0, 1) ** 60
    clay = np.where(mask, 0.16 + 0.78 * dif + 0.3 * spec, 0.10)
    col = np.where(mask[..., None], a * (0.25 + 0.9 * dif)[..., None] + 0.35 * spec[..., None], 0.10)
    u8 = lambda x: (np.clip(x, 0, 1) * 255).astype(np.uint8)
    return Image.fromarray(u8(clay)), Image.fromarray(u8(col))


# ── Command line ────────────────────────────────────────────────────────────────────────────

def main():
    ap = argparse.ArgumentParser(description="HavenRelief: pin art -> relief kit (+ a default pin) for TCG Haven")
    ap.add_argument("art", help="pin art (PNG/JPEG/WebP), straight-on, on a plain white or transparent background")
    ap.add_argument("--out", default="out", help="output folder (a subfolder per art file)")
    ap.add_argument("--no-alpha", action="store_true", help="ignore the art's transparency: cut out only the white around it")
    ap.add_argument("--levels", type=int, default=8,
                    help="the default pin stepped in N evenly spaced levels (2-8, as the Studio starts: 8); 0 = smooth")
    ap.add_argument("--reuse", action="store_true", help="reuse this art's saved kit instead of re-running the AI")
    args = ap.parse_args()

    name = os.path.splitext(os.path.basename(args.art))[0]
    out = os.path.join(args.out, name)
    os.makedirs(out, exist_ok=True)
    t0 = time.time()
    src = Image.open(args.art)
    img, on_white, mask = prepare(src, not args.no_alpha)
    raw = os.path.join(out, "raw.npz")
    if args.reuse and os.path.exists(raw):
        log("reusing the saved analysis")
        r = np.load(raw)
        layers, detail, normals, pieces, mask = r["layers"], r["detail"], r["normals"], r["pieces"], r["mask"]
        images, meta = kit_images(on_white, mask, layers, detail, normals, pieces)
    else:
        log(f"{args.art} -> fal")
        images, meta, (layers, detail, normals, pieces, mask) = make_kit(src, img, on_white, mask, not args.no_alpha)
        np.savez_compressed(raw, layers=layers, detail=detail, normals=normals.astype(np.float32), pieces=pieces, mask=mask)

    for fname, im in images.items():
        save_image(im, os.path.join(out, fname), fname)
    with open(os.path.join(out, "kit.json"), "w") as f:
        json.dump(meta, f)

    h = compose(mask, layers, detail, pieces, levels=args.levels)
    Image.fromarray((h * 255).round().astype(np.uint8)).save(os.path.join(out, "height.png"))
    clay, col = previews(on_white, mask, normals)
    clay.save(os.path.join(out, "clay.png"))
    col.save(os.path.join(out, "color.png"))
    log(f"done in {time.time() - t0:.0f}s -> {out} ({meta['pieces']} pieces)")
    log("the Relief Studio (staff portal) takes it from here; or upload by hand: art.webp = Pin art, height.png = Depth map, normal.png = Normal map")


if __name__ == "__main__":
    sys.exit(main())
