"""HavenRelief's fal.ai engine — the relief kit from hosted models instead of our own GPU.

Chosen in the 2026-12-17 bake-off (tools/havenrelief/bakeoff/, report in docs/community-and-badges.md):
  Outline   BiRefNet v2 (fal-ai/birefnet/v2) for art on white — the old white flood fill cut white
            strokes touching the border (the "3" of the 30th Anniversary pin) out of the pin
  Normals   Nano Banana 3 dense perception, surface normals (google/nano-banana-3/dense-perception) —
            crisp sculpting, pixel-aligned; its x axis is flipped to the kit's (x right, y up, z out)
  Layers    Hi3D image to relief (hitem3d/hi3d/image-to-relief) — a 16-bit bas-relief height map
  Pieces    cut where the sculpt changes — the normals' creases and the height's steps — then grouped
            by what the art shows (`sculpt_pieces()`, 2026-12-29): SAM 2's automatic masks on the art and
            2 x 2 crops (fal-ai/sam2/auto-segment, the parts) and named whole objects — Claude Haiku lists
            them (openrouter/router/vision), Moondream 3 outlines each (fal-ai/moondream3-preview/segment).
            The masks only vote; every border is the sculpt's. (Nano Banana 3's instance map did this
            until then and cut along fur, shading and colour; SAM 3, EVF-SAM, Florence-2 and Moondream's
            detect were tried and missed letters and numbers.)
  Material  PATINA (fal-ai/patina) metalness + roughness -> material.png (R = metal, G = rough),
            and its height -> patina.png (a second broad shape beside Hi3D's, since 2026-12-29),
            the start of automatic finishes; the Studio ignores it until it reads it
(The engine was HavenRelief's second; the first, SAM 2.1 + Marigold on our own GPU, was removed.)

The calls run at once on fal (~2¾ min, set by Hi3D; ~$0.50 a pin). Needs FAL_KEY (environment, or
the repo's .env.local). No GPU, no torch: numpy, scipy, scikit-image and Pillow only.
"""
import base64
import io
import json
import os
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

QUEUE = "https://queue.fal.run"
NB3 = "google/nano-banana-3/dense-perception"
_ssl_ctx = None


def log(msg):
    print(f"[havenrelief:fal] {msg}", flush=True)


# ── fal's queue API (stdlib only) ───────────────────────────────────────────────────────────

def fal_key():
    if os.environ.get("FAL_KEY"):
        return os.environ["FAL_KEY"]
    env = Path(__file__).resolve().parents[2] / ".env.local"
    if env.exists():
        for line in env.read_text(encoding="utf-8").splitlines():
            if line.startswith("FAL_KEY="):
                v = line.split("=", 1)[1].strip()
                return v[1:-1] if len(v) > 1 and v[0] == v[-1] and v[0] in "\"'" else v
    raise RuntimeError("FAL_KEY isn't set (environment or .env.local) — the fal engine needs it")


def _open(req, timeout):
    global _ssl_ctx
    if _ssl_ctx is None:
        import ssl
        try:
            import certifi  # python.org's Python on macOS ships without root certificates
            _ssl_ctx = ssl.create_default_context(cafile=certifi.where())
        except ImportError:
            _ssl_ctx = ssl.create_default_context()
    return urllib.request.urlopen(req, timeout=timeout, context=_ssl_ctx)


def _req(url, body=None):
    req = urllib.request.Request(url, data=json.dumps(body).encode() if body is not None else None,
                                 method="POST" if body is not None else "GET",
                                 headers={"Authorization": f"Key {fal_key()}", "Content-Type": "application/json",
                                          "User-Agent": "havenrelief"})
    try:
        with _open(req, 120) as r:
            return r.status, json.load(r)
    except urllib.error.HTTPError as e:
        txt = e.read().decode(errors="replace")
        try:
            return e.code, json.loads(txt)
        except ValueError:
            return e.code, {"error": txt[:500]}


CACHE = Path(__file__).resolve().parent / "cache" / "fal"  # gitignored (cache/)


# The kit's parts, each made by its own model(s) — what the staff portal can redo one at a time
# (analyze's `redo`): a part redone skips cache/fal/ (and gets a new seed where the model takes one);
# every other part is answered from it, free. Its new answer replaces the stored one.
PARTS = {
    "outline": ("BiRefNet v2", ("fal-ai/birefnet/v2",)),
    "depth": ("Hi3D", ("hitem3d/hi3d/image-to-relief",)),
    "normals": ("Nano Banana 3", (NB3,)),
    "material": ("PATINA", ("fal-ai/patina",)),
    "pieces": ("SAM 2 + Claude Haiku + Moondream 3", ("fal-ai/sam2/auto-segment", "openrouter/router/vision", "fal-ai/moondream3-preview/segment")),
}
# which analyze job(s) make each part, and which endpoints each job calls
PART_JOBS = {"outline": ("outline",), "depth": ("height",), "normals": ("normals",), "material": ("material",), "pieces": ("parts", "objects")}
JOB_ENDPOINTS = {"outline": PARTS["outline"][1], "height": PARTS["depth"][1], "normals": PARTS["normals"][1],
                 "material": PARTS["material"][1], "parts": ("fal-ai/sam2/auto-segment",),
                 "objects": ("openrouter/router/vision", "fal-ai/moondream3-preview/segment")}


def picture_key(uri):
    """The picture the models were shown, as a short hash: a kept answer is only reused for the same one."""
    import hashlib
    return hashlib.sha256(uri.encode()).hexdigest()[:24]


def pack_answer(answer, key, binary=False):
    """One job's answer (pictures, lists, dicts, numbers, text — what its call returns) -> .npz bytes,
    pictures as their pixels (fal's own links expire in days). `binary`: masks, stored as bits."""
    arrays = {}

    def enc(o):
        if isinstance(o, Image.Image):
            name = f"a{len(arrays)}"
            if binary:
                a = np.asarray(o.convert("L")) > 127
                arrays[name] = np.packbits(a)
                return {"__bits__": name, "shape": list(a.shape)}
            arrays[name] = np.asarray(o)
            return {"__img__": name, "mode": o.mode}
        if isinstance(o, dict):
            return {"__dict__": {str(k): enc(v) for k, v in o.items()}}
        if isinstance(o, (list, tuple)):
            return {"__list__": [enc(v) for v in o]}
        return o
    meta = json.dumps({"answer": enc(answer), "key": key}).encode()
    buf = io.BytesIO()
    np.savez_compressed(buf, __meta__=np.frombuffer(meta, np.uint8), **arrays)
    return buf.getvalue()


def unpack_answer(data):
    """pack_answer's bytes -> (answer, picture key)."""
    z = np.load(io.BytesIO(data), allow_pickle=False)
    meta = json.loads(bytes(z["__meta__"]).decode())

    def dec(o):
        if isinstance(o, dict):
            if "__img__" in o:
                return Image.fromarray(z[o["__img__"]], o["mode"])
            if "__bits__" in o:
                h, w = o["shape"]
                return Image.fromarray((np.unpackbits(z[o["__bits__"]])[:h * w].reshape(h, w) * 255).astype(np.uint8), "L")
            if "__dict__" in o:
                return {k: dec(v) for k, v in o["__dict__"].items()}
            if "__list__" in o:
                return [dec(v) for v in o["__list__"]]
        return o
    return dec(meta["answer"]), meta["key"]


_FRESH = set()   # endpoints to ask afresh during this analysis
_MADE = {}       # endpoint -> when its answer (as used) was made, epoch seconds
_MADE_LOCK = threading.Lock()
ANALYZE_LOCK = threading.Lock()  # one analysis at a time: _FRESH / _MADE are per analysis


def run(endpoint, args, timeout=900):
    """Submit to fal's queue and wait: (result, seconds). The same request again is answered from
    cache/fal/ (fal keeps its output files for days; a stale one is fetched again). Retries a
    submit that fails to connect. An endpoint in _FRESH is asked again (a new seed where it takes
    one), and its answer stored under the usual key, so later analyses reuse the new one."""
    import hashlib
    key = hashlib.sha256(json.dumps([endpoint, args], sort_keys=True).encode()).hexdigest()[:32]
    hit = CACHE / f"{key}.json"
    fresh = endpoint in _FRESH
    if fresh and ("seed" in args or endpoint == NB3):
        import random
        args = {**args, "seed": random.randrange(1, 2**31)}
    if hit.exists() and not fresh:
        res = json.loads(hit.read_text())
        try:
            for f in _files(res):
                if not f["url"].startswith("data:"):
                    _open(urllib.request.Request(f["url"], method="HEAD", headers={"User-Agent": "havenrelief"}), 30).close()
            _made(endpoint, hit.stat().st_mtime)
            return res, 0.0
        except Exception:  # noqa: BLE001 — expired on fal's side: ask again
            pass
    res, secs = _run(endpoint, args, timeout)
    CACHE.mkdir(parents=True, exist_ok=True)
    hit.write_text(json.dumps(res))
    _made(endpoint, time.time())
    return res, secs


def _made(endpoint, t):
    with _MADE_LOCK:
        _MADE[endpoint] = max(_MADE.get(endpoint, 0), t)


def _files(obj):
    if isinstance(obj, dict):
        if isinstance(obj.get("url"), str):
            yield obj
        for v in obj.values():
            yield from _files(v)
    elif isinstance(obj, list):
        for v in obj:
            yield from _files(v)


def _run(endpoint, args, timeout):
    t0 = time.time()
    for attempt in range(3):
        try:
            status, sub = _req(f"{QUEUE}/{endpoint}", args)
            break
        except (urllib.error.URLError, TimeoutError):
            if attempt == 2:
                raise
            time.sleep(3)
    if status >= 300 or "request_id" not in sub:
        raise RuntimeError(f"{endpoint}: {status} {json.dumps(sub)[:400]}")
    while time.time() - t0 < timeout:
        _, st = _req(sub["status_url"])
        if st.get("status") == "COMPLETED":
            code, res = _req(sub["response_url"])
            if code >= 300:
                raise RuntimeError(f"{endpoint}: {code} {json.dumps(res)[:400]}")
            return res, time.time() - t0
        time.sleep(2)
    raise TimeoutError(f"{endpoint}: no answer after {timeout}s")


def fetch_image(url):
    if url.startswith("data:"):
        data = base64.b64decode(url.split(",", 1)[1])
    else:
        with _open(urllib.request.Request(url, headers={"User-Agent": "havenrelief"}), 300) as r:
            data = r.read()
    im = Image.open(io.BytesIO(data))
    im.load()
    return im


def data_uri(img, fmt="JPEG"):
    buf = io.BytesIO()
    if fmt == "JPEG":
        img.convert("RGB").save(buf, "JPEG", quality=95)
    else:
        img.save(buf, fmt)
    return f"data:image/{fmt.lower()};base64," + base64.b64encode(buf.getvalue()).decode()


# ── The five calls ──────────────────────────────────────────────────────────────────────────

NORMALS_PROMPT = ("A flat-backed sculpted metal pin badge photographed straight on: the surface normals of its "
                  "relief only. Ignore colour, enamel, reflections and specular highlights.")


def call_outline(uri):
    res, s = run("fal-ai/birefnet/v2", dict(image_url=uri, model="General Use (Heavy)", operating_resolution="2048x2048",
                                           mask_only=True, output_mask=True, refine_foreground=False, output_format="png"))
    return fetch_image((res.get("mask_image") or res["image"])["url"]), s, None


def call_normals(uri, seed=None):
    args = dict(image_url=uri, task="surface_normals", prompt=NORMALS_PROMPT, resolution="2K", aspect_ratio="1:1",
                thinking_level="high")
    if seed is not None:
        args["seed"] = seed
    res, s = run(NB3, args)
    return fetch_image(res["image"]["url"]), s, (res.get("usage") or {}).get("cost")


def call_height(uri):
    res, s = run("hitem3d/hi3d/image-to-relief", dict(image_url=uri, remove_background=True, output_format="png"))
    return fetch_image(res["depth_map"]["url"]), s, 0.20


def call_material(uri):
    res, s = run("fal-ai/patina", dict(image_url=uri, maps=["metalness", "roughness", "height"], output_format="png", seed=1))
    maps = {i.get("map_type"): fetch_image(i["url"]) for i in res["images"]}
    return maps, s, None


SAM2_AUTO = dict(points_per_side=48, stability_score_thresh=0.86, pred_iou_thresh=0.75, min_mask_region_area=60,
                 output_format="png")


def _crops(n, overlap=0.25):
    """n x n overlapping square crops of the unit square: (x, y, side) as fractions."""
    if n == 1:
        return [(0.0, 0.0, 1.0)]
    side = 1 / (n - (n - 1) * overlap)
    step = (1 - side) / (n - 1)
    return [(i * step, j * step, side) for j in range(n) for i in range(n)]


def call_parts(img):
    """SAM 2's automatic masks on the whole art and on 2 x 2 overlapping crops (5 calls at once) —
    the parts: letters, bands, cells. [(x, y, side, mask image)], the box as fractions of the art.
    Three-by-three crops were tried (2026-12-29 tests) and cut the bigger shapes apart."""
    W = img.size[0]
    jobs = {}
    for (x, y, side) in _crops(1) + _crops(2):
        box = (round(x * W), round(y * W), round((x + side) * W), round((y + side) * W))
        crop = img.crop(box).resize((1024, 1024), Image.LANCZOS)
        jobs[(x, y, side)] = (lambda u: run("fal-ai/sam2/auto-segment", dict(image_url=u, **SAM2_AUTO)), (data_uri(crop),))
    out, errs = parallel(jobs, quiet=True)
    if errs:
        raise RuntimeError(f"{len(errs)} of {len(jobs)} SAM 2 calls failed: {next(iter(errs.values()))}")
    masks, secs = [], 0.0
    for (x, y, side), (res, s) in out.items():
        secs = max(secs, s)
        masks += [(x, y, side, m["url"]) for m in res.get("individual_masks") or []]
    paid = sum(s for _, s in out.values())

    def get(m):
        return (*m[:3], fetch_image(m[3]))
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(16) as ex:
        masks = list(ex.map(get, masks))
    return masks, secs, round(paid * 0.00111, 3)  # fal bills SAM 2 by GPU second (wall time: an upper bound)


OBJECTS_MODEL = "anthropic/claude-haiku-5.5"
OBJECTS_ASK = ("This is a struck metal enamel pin. List every separate sculpted object on it that a pin maker would "
               "cast as its own raised part, each as a short description an object-segmentation model can find, with "
               "its place, e.g. 'the large number 3 in the centre', 'the flame at the lower left', 'the bee's left "
               "eye', 'the honeycomb cell at the upper right', 'the ribbon banner at the bottom', 'the crown at the "
               "top'. Each number and letter on its own. Parts of the main subject separately (head, eyes, wings, "
               "body segments, legs). Repeated motifs (stars, leaves, cells): up to 6 of the biggest, one entry each. "
               "Frames and borders: one entry each. 25 to 45 entries. Answer with only a JSON array of strings.")


def call_objects(uri):
    """The named objects: a vision model lists the pin's separate objects with where each is (Claude
    Haiku, ~$0.0004), then Moondream 3 outlines each one (one call per object, all at once) — whole
    objects: the 3, a flame, a wing, the crown. [(description, mask image)]."""
    res, s0 = run("openrouter/router/vision", dict(model=OBJECTS_MODEL, prompt=OBJECTS_ASK, image_urls=[uri],
                                                    temperature=0, max_tokens=2000))
    txt = res.get("output") or ""
    names = json.loads(txt[txt.index("["): txt.rindex("]") + 1])[:50]
    cost = (res.get("usage") or {}).get("cost") or 0.0

    def seg(name):
        for attempt in (1, 2):  # a dropped connection now and then: once more, then go without it
            try:
                r, s = run("fal-ai/moondream3-preview/segment", dict(image_url=uri, object=name, preview=True))
                return (name, fetch_image(r["image"]["url"]), s) if r.get("image") else None
            except Exception as e:  # noqa: BLE001 — one object missing is fine
                if attempt == 2:
                    log(f"  object '{name}' failed: {e}")
        return None
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(12) as ex:
        found = [f for f in ex.map(seg, names) if f]
    fresh = sum(1 for f in found if f[2] > 0)
    secs = s0 + max([f[2] for f in found] or [0])
    return [(n, m) for n, m, _ in found], secs, round(cost + fresh * 0.002, 3)  # Moondream: tokens, ~$0.001-0.002 a call


def parallel(jobs, quiet=False):
    """{name: (fn, args)} run at once -> {name: result}; a failed job raises after all have finished."""
    out, errs, threads = {}, {}, []

    def go(name, fn, args):
        try:
            out[name] = fn(*args)
            if not quiet:
                log(f"  {name}: {out[name][1]:.0f}s")
        except Exception as e:  # noqa: BLE001 — reported below with the job's name
            errs[name] = e
            log(f"  {name} FAILED: {e}")
    for name, (fn, args) in jobs.items():
        t = threading.Thread(target=go, args=(name, fn, args))
        t.start()
        threads.append(t)
    for t in threads:
        t.join()
    return out, errs


# ── From the models' pictures to the kit's arrays ───────────────────────────────────────────

def to_size(im, size, mode=Image.BILINEAR):
    return im if im.size == (size, size) else im.resize((size, size), mode)


def outline_mask(mask_img, rgb, size):
    """BiRefNet's matte -> the pin's mask, its own speckles outside dropped. A hole inside stays
    only where the art really shows its backdrop through it (mostly near-white, low colour):
    BiRefNet also cuts dark gaps between parts (between the swirls of the 30th Anniversary pin)
    that are solid metal."""
    a = np.asarray(to_size(mask_img.convert("L"), size), np.float32) / 255
    m = a > 0.5
    lab, n = ndimage.label(m)
    if n > 1:
        sizes = ndimage.sum(np.ones_like(a), lab, np.arange(1, n + 1))
        m = np.isin(lab, 1 + np.nonzero(sizes >= 0.002 * sizes.max())[0])
    holes = ndimage.binary_fill_holes(m) & ~m
    hl, hn = ndimage.label(holes)
    if hn:
        backdrop = ((rgb.max(-1) - rgb.min(-1)) < 0.10) & (rgb.max(-1) > 0.80)
        share = ndimage.mean(backdrop.astype(np.float32), hl, np.arange(1, hn + 1))
        m |= np.isin(hl, 1 + np.nonzero(share < 0.7)[0])
    return ndimage.binary_erosion(m, iterations=1)


def height_layers(height_img, mask, size):
    """Hi3D's 16-bit relief -> layers 0..1 inside the pin (white = high), 0 outside."""
    im = height_img
    a = np.asarray(im, np.float32) if im.mode in ("I;16", "I;16B", "I", "F") else np.asarray(im.convert("L"), np.float32)
    if a.ndim == 3:
        a = a.mean(-1)
    a = np.asarray(Image.fromarray(a, "F").resize((size, size), Image.BILINEAR)) if a.shape != (size, size) else a
    lo, hi = np.percentile(a[mask], [0.5, 99.5])
    d = np.clip((a - lo) / max(hi - lo, 1e-6), 0, 1)
    d[~mask] = 0
    return d.astype(np.float32)


def kit_normals(normal_img, mask, size):
    """Nano Banana 3's camera-space normals -> the kit's (x right, y up, z out): its x points the
    other way (checked against Marigold's and the relief's slopes), so it's flipped."""
    n = np.asarray(to_size(normal_img.convert("RGB"), size), np.float32) / 127.5 - 1
    n[..., 0] *= -1
    n[..., 2] = np.maximum(n[..., 2], 0.05)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n.astype(np.float32)


def colour_grad(rgb):
    """The art's colour edges: the Lab gradient, lightly smoothed (rgb 0..255, H x W x 3)."""
    from skimage import color, filters
    lab = color.rgb2lab(np.clip(rgb[..., :3], 0, 255) / 255.0)
    return np.sqrt(sum(filters.sobel(ndimage.gaussian_filter(lab[..., c], 1.0)) ** 2 for c in range(3)))


def snap_borders(pieces, grad, mask, reach=6):
    """Every piece border moved onto the art's own colour edge within `reach` px (HavenRelief 1.4.1,
    fal6). The sculpt decides the pieces, but its borders wander: Hi3D's depth is soft and the normals
    are made at a lower resolution — on the 30th Anniversary pin a third of the border pixels were over
    3 px off the painted edge, so a raised 3 had a wobbly wall with its painted outline half on the top,
    half on the wall. Each piece keeps its core; the band round its borders is flooded again from the
    cores over the colour gradient (a watershed), so the border lands on the strongest edge near it.
    Where there's no edge near (inside a texture) it stays about where it was."""
    from skimage.segmentation import watershed
    b = np.zeros(pieces.shape, bool)
    d0, d1 = pieces[:, 1:] != pieces[:, :-1], pieces[1:, :] != pieces[:-1, :]
    b[:, 1:] |= d0; b[:, :-1] |= d0; b[1:, :] |= d1; b[:-1, :] |= d1
    dt = ndimage.distance_transform_edt(~b)
    deepest = np.asarray(ndimage.maximum(dt, pieces, np.arange(int(pieces.max()) + 1)))
    keep = (dt >= np.minimum(reach, 0.6 * deepest[pieces])) & (pieces > 0)
    out = watershed(grad, np.where(keep, pieces, 0), mask=mask)
    return np.where(mask, out, 0).astype(pieces.dtype)


def masks_at(parts, objects, mask):
    """The calls' mask pictures -> boolean arrays at the kit's size, inside the pin."""
    H = mask.shape[0]
    P, O = [], []
    for x, y, side, im in parts:
        x0, y0, w = round(x * H), round(y * H), round(side * H)
        w = min(w, H - x0, H - y0)
        a = np.zeros((H, H), bool)
        a[y0:y0 + w, x0:x0 + w] = np.asarray(im.convert("L").resize((w, w), Image.NEAREST)) > 127
        a &= mask
        if a.sum() > 40:
            P.append(a)
    for _, im in objects:
        a = (np.asarray(im.convert("L").resize((H, H), Image.NEAREST)) > 127) & mask
        if a.sum() > 40:
            O.append(a)
    return P, O


def sculpt_pieces(layers, detail, normals, mask, merge=0.85, parts=(), objects=(), same=0.6, keep=(0.7, 1.2)):
    """Pieces cut where the sculpt changes, grouped by what the art shows (2026-12-29, ANALYSIS_REV fal4).

    Cuts: on a struck pin each part is parted from the next by a crease (the normals' gradient) or a
    step (the height's gradient), so the edge map is those two together; every local calm spot of it
    seeds a region (each letter stroke, each honeycomb cell gets one) and the regions grow to the
    edges (watershed). Every border is the sculpt's own, so pieces stay in step with heights and normals.

    Grouping: neighbours whose shared border is weak are merged, weakest first, until every border left
    is at least `merge` strong (~1 = a typical crease). Alone (no masks), the sculpt's creases inside a
    busy shape — a flame's strokes, a wave's curls — shatter it into shards. So two sets of masks weigh
    each border (both are only evidence: no border of theirs is ever drawn):
      parts   — SAM 2's automatic masks (letters, bands, cells): the more of the small masks two
                neighbours share, the weaker their border (x 0.4 … x 1.6);
      objects — named whole objects (the 3, a flame, a wing; Moondream 3): two neighbours whose
                smallest holding object is the same lose up to `same` off their border — all of it
                below a raw strength of keep[0], none above keep[1] — so a soft crease inside the
                object dissolves while a real step (an eye's rim, a band's groove, a letter on its
                banner) stays; held by different objects (or one held, one not) it counts 1.8 x.
    Tuned on the bee, the 30th Anniversary and the Ultimate pins (scratchpad tests 2026-12-29): the 3,
    0 and 'th' whole, each flame and wing one piece, eyes and abdomen bands and letters still apart."""
    import heapq
    from skimage.feature import peak_local_max
    from skimage.segmentation import watershed
    H = mask.shape[0]
    k = H / 1024  # tuned at 1024 px
    h = layers + 0.15 * detail
    n = normals / (np.linalg.norm(normals, axis=-1, keepdims=True) + 1e-6)
    grad = lambda a: np.hypot(ndimage.sobel(a, 0), ndimage.sobel(a, 1))
    crease = sum(grad(ndimage.gaussian_filter(n[..., c], k)) for c in range(3))
    step = grad(ndimage.gaussian_filter(h, k)) * H / 40
    edge = crease / max(np.percentile(crease[mask], 98), 1e-6) + step / max(np.percentile(step[mask], 98), 1e-6)
    edge = np.clip(edge, 0, 2).astype(np.float32)
    edge[~mask] = 2
    calm = peak_local_max(-ndimage.gaussian_filter(edge, k), min_distance=max(2, round(3 * k)), labels=mask.astype(np.int32), exclude_border=False)
    markers = np.zeros(mask.shape, np.int32)
    markers[calm[:, 0], calm[:, 1]] = np.arange(1, len(calm) + 1)
    atom = watershed(edge, markers, mask=mask)

    A, tot, cover = atom.max() + 1, mask.sum(), 0.5
    P = [m for m in parts if 30 <= m.sum() <= tot * 0.5]          # not the "whole pin" masks
    O = sorted([m for m in objects if 30 <= m.sum() <= tot * 0.25], key=lambda m: m.sum())
    size = np.bincount(atom.ravel(), minlength=A).astype(np.float64)
    RP = np.stack([np.bincount(atom[m], minlength=A) for m in P], 1).astype(np.float32) if P else np.zeros((A, 0), np.float32)
    wp = np.array([1 / np.sqrt(m.sum()) for m in P], np.float32)   # small masks say more
    RO = np.stack([np.bincount(atom[m], minlength=A) for m in O], 1).astype(np.float32) if O else np.zeros((A, 0), np.float32)

    # every border between two regions: [sum of the edge along it, its length]
    nbr = [dict() for _ in range(A)]
    for a_, b_, e_ in ((atom[:, 1:], atom[:, :-1], np.maximum(edge[:, 1:], edge[:, :-1])),
                       (atom[1:], atom[:-1], np.maximum(edge[1:], edge[:-1]))):
        sel = (a_ != b_) & (a_ > 0) & (b_ > 0)
        lo, hi = np.minimum(a_[sel], b_[sel]).astype(np.int64), np.maximum(a_[sel], b_[sel]).astype(np.int64)
        key, inv = np.unique(lo * A + hi, return_inverse=True)
        sums, lens = np.bincount(inv, weights=e_[sel]), np.bincount(inv)
        for kk, s_, n_ in zip(key, sums, lens):
            i, j = int(kk // A), int(kk % A)
            e = nbr[i].get(j)
            if e is None:
                e = nbr[i][j] = nbr[j][i] = [0.0, 0]
            e[0] += s_
            e[1] += n_

    def smallest(i):
        held = np.nonzero(RO[i] >= cover * size[i])[0]
        return int(held[0]) if len(held) else -1

    def strength(i, j):
        s_, n_ = nbr[i][j]
        w = raw = s_ / max(n_, 1)
        if P:
            ci, cj = RP[i] >= cover * size[i], RP[j] >= cover * size[j]
            d = (wp * (ci | cj)).sum()
            if d > 0:
                w *= 1 + 0.6 * (1 - 2 * float((wp * (ci & cj)).sum() / d))
        if O:
            oi, oj = smallest(i), smallest(j)
            if oi >= 0 or oj >= 0:
                # same object: a soft crease dissolves; a real step (raw >= keep[1]) is kept whatever
                w = w - same * float(np.clip((keep[1] - raw) / (keep[1] - keep[0]), 0, 1)) if oi == oj else w * 1.8
        return w

    parent, ver = np.arange(A), np.zeros(A, np.int64)
    heap = [(strength(i, j), i, j, 0, 0) for i in range(1, A) for j in nbr[i] if j > i]
    heapq.heapify(heap)
    while heap:
        w, i, j, vi, vj = heapq.heappop(heap)
        if w >= merge:
            break
        if parent[i] != i or parent[j] != j or ver[i] != vi or ver[j] != vj:
            continue  # stale: one side has merged since
        parent[j] = i
        size[i] += size[j]
        RP[i] += RP[j]
        RO[i] += RO[j]
        ver[i] += 1
        for nb, e in nbr[j].items():
            if nb == i:
                continue
            f = nbr[i].get(nb)
            if f is None:
                nbr[i][nb] = nbr[nb][i] = e
            else:
                f[0] += e[0]
                f[1] += e[1]
            nbr[nb].pop(j, None)
            nbr[nb][i] = nbr[i][nb]
        nbr[i].pop(j, None)
        nbr[j] = {}
        for nb in nbr[i]:
            lo, hi = min(i, nb), max(i, nb)
            heapq.heappush(heap, (strength(i, nb), lo, hi, ver[lo], ver[hi]))
    root = parent.copy()
    while True:
        nxt = root[root]
        if np.array_equal(nxt, root):
            break
        root = nxt
    seg = root[atom]
    seg[~mask] = 0
    _, seg = np.unique(seg, return_inverse=True)
    return seg.reshape(atom.shape).astype(np.int32), len(calm)


def patina_png(hr, maps, mask, size):
    """PATINA's height map -> patina.png: 0..1 inside the pin (16-bit, as layers.png), 0 outside.
    8-bit and terraced as it comes, but crisp: the Studio takes only its broad shape (with Hi3D's) and
    the fine shape from the normals (lib/reliefStudio.ts smoothHeight, 2026-12-29 depth study)."""
    im = maps.get("height")
    if im is None:
        return None
    a = np.asarray(to_size(im.convert("L"), size), np.float64)
    lo, hi = np.percentile(a[mask], [0.5, 99.5])
    a = np.clip((a - lo) / max(hi - lo, 1e-9), 0, 1)
    a[~mask] = 0
    return hr.pack16(a)


def material_png(maps, mask, size):
    """PATINA's maps -> material.png: R = metalness, G = roughness (0 outside the pin)."""
    def ch(name):
        im = maps.get(name)
        if im is None:
            return np.zeros((size, size), np.uint8)
        a = np.asarray(to_size(im.convert("L"), size), np.uint8).copy()
        a[~mask] = 0
        return a
    return Image.fromarray(np.dstack([ch("metalness"), ch("roughness"), np.zeros((size, size), np.uint8)]), "RGB")


# ── The analysis ────────────────────────────────────────────────────────────────────────────

def analyze(hr, img, mask, has_alpha, redo=(), reuse=None):
    """The fal half of havenrelief.analyze(): (layers, detail, normals, pieces, mask, extras).
    `mask` is the art's own alpha when it had one; on-white art gets BiRefNet's outline instead.
    `redo`: names in PARTS to ask afresh (the rest come from cache/fal/ when they're there).
    `reuse`: {job: (answer, picture key, made_at epoch)} — answers kept with the pin, used instead of
    asking (a job of a part in `redo` is never reused).
    extras = {"material.png": image, "cost": dollars, "timings": {...}, "parts": {...}}."""
    with ANALYZE_LOCK:
        _FRESH.clear()
        _MADE.clear()
        for part in redo:
            _FRESH.update(PARTS[part][1])
        skip = {j for part in redo for j in PART_JOBS[part]}
        kept = {j: (a, k) for j, (a, k, _) in (reuse or {}).items() if j not in skip}
        try:
            out = _analyze(hr, img, mask, has_alpha, kept)
            for j in out[5].get("kept", []):  # a kept answer is as old as it is
                for e in JOB_ENDPOINTS[j]:
                    _made(e, reuse[j][2])
        finally:
            _FRESH.clear()
        # each part: its model(s) and when the answer used was made (the newest of its calls)
        parts = {}
        for name, (model, endpoints) in PARTS.items():
            made = max((_MADE.get(e, 0) for e in endpoints), default=0)
            if made:
                parts[name] = {"model": model, "made_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(made)), "redone": name in redo}
        out[5]["parts"] = parts
        return out


def _analyze(hr, img, mask, has_alpha, reuse=None):
    size = mask.shape[0]
    rgb = np.asarray(img, np.float32) / 255
    uri = data_uri(img)
    seen = picture_key(uri)
    jobs = {"normals": (call_normals, (uri,)), "height": (call_height, (uri,)),
            "material": (call_material, (uri,)), "parts": (call_parts, (img,)), "objects": (call_objects, (uri,))}
    if not has_alpha:
        jobs["outline"] = (call_outline, (uri,))
    # answers kept with the pin (raw-*.npz in Storage) for exactly this picture: used as they are, not bought
    kept = {}
    for job, (answer, key) in (reuse or {}).items():
        if job in jobs and key == seen:
            kept[job] = (answer, 0.0, 0)
            del jobs[job]
        elif job in jobs:
            log(f"  {job}: the kept answer was for a different picture — asking again")
    t0 = time.time()
    log("fal: " + (", ".join(jobs) or "nothing") + " (all at once)" + (f"; kept: {', '.join(kept)}" if kept else ""))
    out, errs = parallel(jobs) if jobs else ({}, {})
    fresh = set(out)
    out.update(kept)
    for need in ("normals", "height", "outline"):
        if need in errs:
            raise RuntimeError(f"{need} failed: {errs[need]}")
    if "outline" in out:
        mask = outline_mask(out["outline"][0], rgb, size)
    layers = height_layers(out["height"][0], mask, size)
    normals = kit_normals(out["normals"][0], mask, size)
    detail = hr.fine_detail(normals, mask)
    P, O = masks_at(out["parts"][0] if "parts" in out else [], out["objects"][0] if "objects" in out else [], mask)
    seg, n_seeds = sculpt_pieces(layers, detail, normals, mask, parts=P, objects=O)
    pieces = snap_borders(hr.tidy_pieces(seg, mask), colour_grad(rgb * 255), mask)
    normals = normals.copy()
    normals[~mask] = (0, 0, 1)
    extras = {"timings": {k: round(v[1]) for k, v in out.items()}, "seconds": round(time.time() - t0),
              # the answers bought this time, to keep with the pin (the kept ones are already there)
              "raw": {f"raw-{job}.npz": pack_answer(out[job][0], seen, binary=job in ("parts", "objects")) for job in fresh},
              "kept": sorted(kept),
              # BiRefNet ~$0.01; PATINA $0.01 a megapixel a map: three 2048² maps ~$0.12
              "cost": round(sum((v[2] or 0) + {"outline": 0.01, "material": 0.12}.get(k, 0) for k, v in out.items() if v[1] > 0), 2),
              "pieces_from": "sculpt+masks" if (P or O) else "sculpt", "seeds": n_seeds,
              "part_masks": len(P), "objects": len(O)}  # what fal charged this time (0 when every answer came from cache/fal/)
    if "material" in out:
        extras["material.png"] = material_png(out["material"][0], mask, size)
        patina = patina_png(hr, out["material"][0], mask, size)
        if patina is not None:
            extras["patina.png"] = patina
    log(f"fal done in {extras['seconds']}s, ~${extras['cost']} ({n_seeds} seeds, {len(P)} part masks, {len(O)} objects -> {pieces.max()} pieces)")
    return layers, detail, normals, pieces, mask, extras


def renormal(hr, img, mask, seed=None):
    """Just new normals (the Studio's "Recalculate Normals"): normal.png + detail.png."""
    n, _, _ = call_normals(data_uri(img), seed if seed is not None else int(time.time()) % 100000)
    normals = kit_normals(n, mask, mask.shape[0])
    detail = hr.fine_detail(normals, mask)
    normals[~mask] = (0, 0, 1)
    return normals, detail
