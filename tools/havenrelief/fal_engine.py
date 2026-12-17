"""HavenRelief's fal.ai engine — the relief kit from hosted models instead of our own GPU.

Chosen in the 2026-12-17 bake-off (tools/havenrelief/bakeoff/, report in docs/community-and-badges.md):
  Outline   BiRefNet v2 (fal-ai/birefnet/v2) for art on white — the old white flood fill cut white
            strokes touching the border (the "3" of the 30th Anniversary pin) out of the pin
  Normals   Nano Banana 3 dense perception, surface normals (google/nano-banana-3/dense-perception) —
            crisp sculpting, pixel-aligned; its x axis is flipped to the kit's (x right, y up, z out)
  Layers    Hi3D image to relief (hitem3d/hi3d/image-to-relief) — a 16-bit bas-relief height map
  Pieces    Nano Banana 3 instance segmentation — whole objects (each letter, wave, flame); drawn by
            the model a few pixels off, so each piece is snapped back onto the art's own edges
            (watershed from its inside), and what it leaves is split by colour as before
  Material  PATINA (fal-ai/patina) metalness + roughness -> material.png (R = metal, G = rough),
            the start of automatic finishes; the Studio ignores it until it reads it
(The engine was HavenRelief's second; the first, SAM 2.1 + Marigold on our own GPU, was removed.)

All five run at once on fal (~2½ min, set by Hi3D; ~$0.55 a pin). Needs FAL_KEY (environment, or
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


def run(endpoint, args, timeout=900):
    """Submit to fal's queue and wait: (result, seconds). The same request again is answered from
    cache/fal/ (fal keeps its output files for days; a stale one is fetched again). Retries a
    submit that fails to connect."""
    import hashlib
    key = hashlib.sha256(json.dumps([endpoint, args], sort_keys=True).encode()).hexdigest()[:32]
    hit = CACHE / f"{key}.json"
    if hit.exists():
        res = json.loads(hit.read_text())
        try:
            for f in _files(res):
                if not f["url"].startswith("data:"):
                    _open(urllib.request.Request(f["url"], method="HEAD", headers={"User-Agent": "havenrelief"}), 30).close()
            return res, 0.0
        except Exception:  # noqa: BLE001 — expired on fal's side: ask again
            pass
    res, secs = _run(endpoint, args, timeout)
    CACHE.mkdir(parents=True, exist_ok=True)
    hit.write_text(json.dumps(res))
    return res, secs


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


def call_instances(uri):
    res, s = run(NB3, dict(image_url=uri, task="instance_segmentation", resolution="2K", aspect_ratio="1:1", thinking_level="high",
                           target="every separate sculpted element of the pin: each letter and number, wave, flame, ribbon, "
                                  "star, gem, character part, frame band and ornament"))
    return fetch_image(res["image"]["url"]), s, (res.get("usage") or {}).get("cost")


def call_height(uri):
    res, s = run("hitem3d/hi3d/image-to-relief", dict(image_url=uri, remove_background=True, output_format="png"))
    return fetch_image(res["depth_map"]["url"]), s, 0.20


def call_material(uri):
    res, s = run("fal-ai/patina", dict(image_url=uri, maps=["metalness", "roughness"], output_format="png", seed=1))
    maps = {i.get("map_type"): fetch_image(i["url"]) for i in res["images"]}
    return maps, s, None


def parallel(jobs):
    """{name: (fn, args)} run at once -> {name: result}; a failed job raises after all have finished."""
    out, errs, threads = {}, {}, []

    def go(name, fn, args):
        try:
            out[name] = fn(*args)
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


def instance_pieces(inst_img, rgb, mask, snap=4):
    """Nano Banana 3's flat-colour instance map -> pieces snapped to the art. Each colour's
    connected areas are pieces; black (nothing) is left for the colour split. The model draws its
    map a few pixels off the art, so every piece keeps only its inside (`snap` px in from its
    edge) and grows back out along the art's own edges (watershed on the art's gradient)."""
    from skimage.segmentation import watershed
    H = mask.shape[0]
    c = np.asarray(to_size(inst_img.convert("RGB"), H, Image.NEAREST), np.int32)
    q = (c[..., 0] // 16) * 256 + (c[..., 1] // 16) * 16 + (c[..., 2] // 16)  # 4 bits a channel: merges near-equal colours
    dark = c.max(-1) < 40
    min_area = mask.sum() * 0.0002
    labels = np.zeros(mask.shape, np.int32)
    nxt = 0
    vals, counts = np.unique(q[mask & ~dark], return_counts=True)
    for v in vals[counts >= min_area]:
        lab, n = ndimage.label((q == v) & mask & ~dark)
        if not n:
            continue
        sizes = ndimage.sum(np.ones(mask.shape), lab, np.arange(1, n + 1))
        for i in np.nonzero(sizes >= min_area)[0]:
            nxt += 1
            labels[lab == i + 1] = nxt
    # the rest (black / tiny) is one more marker class, so the snap doesn't let pieces flood it
    rest = nxt + 1
    labels[mask & (labels == 0)] = rest
    inner = np.zeros_like(labels)
    for p, sl in enumerate(ndimage.find_objects(labels), 1):
        if sl is None:
            continue
        own = labels[sl] == p
        core = ndimage.distance_transform_edt(own) > snap
        if core.sum() < 16:  # thin pieces (a line, a dot) keep their middle
            core = own & (ndimage.distance_transform_edt(own) >= ndimage.distance_transform_edt(own).max() * 0.5)
        inner[sl][core] = p
    lum = ndimage.gaussian_filter(rgb.mean(-1), 1.0)
    grad = np.hypot(ndimage.sobel(lum, 0), ndimage.sobel(lum, 1))
    seg = watershed(grad, markers=inner, mask=mask)
    seg[seg == rest] = 0
    seg[~mask] = 0
    return seg, nxt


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

def analyze(hr, img, mask, has_alpha):
    """The fal half of havenrelief.analyze(): (layers, detail, normals, pieces, mask, extras).
    `mask` is the art's own alpha when it had one; on-white art gets BiRefNet's outline instead.
    extras = {"material.png": image, "cost": dollars, "timings": {...}}."""
    size = mask.shape[0]
    rgb = np.asarray(img, np.float32) / 255
    uri = data_uri(img)
    jobs = {"normals": (call_normals, (uri,)), "height": (call_height, (uri,)),
            "pieces": (call_instances, (uri,)), "material": (call_material, (uri,))}
    if not has_alpha:
        jobs["outline"] = (call_outline, (uri,))
    t0 = time.time()
    log("fal: " + ", ".join(jobs) + " (all at once)")
    out, errs = parallel(jobs)
    for need in ("normals", "height", "pieces", "outline"):
        if need in errs:
            raise RuntimeError(f"{need} failed: {errs[need]}")
    if "outline" in out:
        mask = outline_mask(out["outline"][0], rgb, size)
    layers = height_layers(out["height"][0], mask, size)
    normals = kit_normals(out["normals"][0], mask, size)
    detail = hr.fine_detail(normals, mask)
    seg, n_ai = instance_pieces(out["pieces"][0], rgb, mask)
    seg = hr.fill_gaps(seg, mask, rgb)
    pieces = hr.tidy_pieces(seg, mask)
    normals = normals.copy()
    normals[~mask] = (0, 0, 1)
    extras = {"timings": {k: round(v[1]) for k, v in out.items()}, "seconds": round(time.time() - t0),
              "cost": round(sum((v[2] or 0) + (0.01 if k in ("outline", "material") else 0) for k, v in out.items() if v[1] > 0), 2),
              "ai_pieces": n_ai}  # what fal charged this time (0 when every answer came from cache/fal/)
    if "material" in out:
        extras["material.png"] = material_png(out["material"][0], mask, size)
    log(f"fal done in {extras['seconds']}s, ~${extras['cost']} ({n_ai} AI pieces -> {pieces.max()} pieces)")
    return layers, detail, normals, pieces, mask, extras


def renormal(hr, img, mask, seed=None):
    """Just new normals (the Studio's "Recalculate Normals"): normal.png + detail.png."""
    n, _, _ = call_normals(data_uri(img), seed if seed is not None else int(time.time()) % 100000)
    normals = kit_normals(n, mask, mask.shape[0])
    detail = hr.fine_detail(normals, mask)
    normals[~mask] = (0, 0, 1)
    return normals, detail
