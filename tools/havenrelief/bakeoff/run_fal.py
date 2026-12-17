"""The fal candidates for the relief's three AI jobs — height, normals, pieces/layers — on one pin.

    python run_fal.py path/to/art.jpeg [--only name,name] [--skip name]

Every method saves its raw files + run.json (endpoint, args, seconds, fal's own cost when it
reports one) to out/bakeoff/<art>/<method>/. Runs in parallel threads; a failure is recorded, not fatal.
"""
import argparse
import json
import threading
import time
import traceback

from common import out_dir
from fal import data_uri, download, run, urls

PIN_PARTS = ["frame", "ribbon", "number", "letter", "wave", "flame", "lightning", "leaf", "star", "waterfall",
             "rock", "scroll", "dot", "confetti"]

# name -> (endpoint, args builder(image uri) , approximate list price for the record)
def methods(img, img2k):
    nb3 = dict(resolution="2K", thinking_level="high", aspect_ratio="1:1")
    m = {
        # ── Height / depth ──
        "hi3d-relief": ("hitem3d/hi3d/image-to-relief", dict(image_url=img, remove_background=True, output_format="png")),
        "hi3d-relief-exr": ("hitem3d/hi3d/image-to-relief", dict(image_url=img, remove_background=True, output_format="exr")),
        "meshy-relief-low": ("meshy/relief", dict(image_url=img, variant="low", should_generate_model=False)),
        "moge-3": ("microsoft/moge-3", dict(image_url=img, export_ply=False, export_glb=False, apply_mask=False, resolution_level=9)),
        "iris-z": ("speridlabs/iris-z", dict(image_url=img, resolution="1024", ensemble_size=4, num_inference_steps=8, seed=1)),
        "marigold-v2-depth": ("fal-ai/marigold-v2", dict(image_url=img, prediction_type="depth", image_size={"width": 2048, "height": 2048})),
        "nb3-depth": ("google/nano-banana-3/dense-perception", dict(image_url=img2k, task="metric_depth",
                      prompt="This is a flat-backed metal enamel pin photographed straight on. Treat the frame, ribbon, lettering and every raised sculpted element as relief on one plate.", **nb3)),
        # ── Normals ──
        "marigold-v2-normals": ("fal-ai/marigold-v2", dict(image_url=img, prediction_type="normals", image_size={"width": 2048, "height": 2048})),
        "nb3-normals": ("google/nano-banana-3/dense-perception", dict(image_url=img2k, task="surface_normals",
                        prompt="A flat-backed sculpted metal pin seen straight on: the surface normals of its relief; ignore colour, reflections and specular highlights.", **nb3)),
        # ── Pieces / layers ──
        "nb3-instances": ("google/nano-banana-3/dense-perception", dict(image_url=img2k, task="instance_segmentation",
                          target="every separate sculpted element of the pin (each wave, flame, ribbon, letter, star, ornament)", **nb3)),
        "nb3-layers": ("google/nano-banana-3/layer-decomposition", dict(image_url=img2k, layers=[
            "the pin's flat background plate with its engraved landscape (inpainted where covered)",
            "the ornate metal border frame and corner stars",
            "the water, fire, lightning and leaves swirling across the middle",
            "the gold ribbon banner wrapping across the pin",
            "the white '30th' lettering"], **nb3)),
        # ── Materials (PBR): height + normal + roughness + metalness + basecolor, aligned to the art ──
        "patina": ("fal-ai/patina", dict(image_url=img, output_format="png", seed=1)),
        # ── A height map asked for in words (Nano Banana 3 edit) ──
        "nb3-edit-height": ("google/nano-banana-3/edit", dict(image_urls=[img2k], resolution="2K", aspect_ratio="1:1",
                            prompt="Convert this enamel pin into a grayscale bas-relief HEIGHT MAP for 3D printing, perfectly pixel-aligned with the input: "
                                   "white = highest, black = lowest. The outer ornate frame and the 30th lettering are highest, the gold ribbon high, the waves/fire/leaves mid-height "
                                   "with their own sculpted roundness, the engraved background plate lowest and flat. No colour, no lighting, no shadows, no reflections, keep every edge exactly where it is.")),
        "albedo": ("fal-ai/marigold-v2", dict(image_url=img, prediction_type="albedo", image_size={"width": 2048, "height": 2048})),
    }
    for i, part in enumerate(PIN_PARTS):
        m[f"sam3.1-{part}"] = ("fal-ai/sam-3-1/image", dict(image_url=img, prompt=part, return_multiple_masks=True,
                                                          max_masks=32, include_scores=True, apply_mask=False))
    return m


def one(art, name, endpoint, args, lock, summary):
    d = out_dir(art, "fal-" + name)
    rec = {"method": name, "endpoint": endpoint,
           "args": {k: (v[:40] + "…" if isinstance(v, str) and v.startswith("data:") else v) for k, v in args.items()}}
    try:
        res, secs = run(endpoint, args, log=lambda s: print(f"[{name}] {s}", flush=True))
        rec["seconds"] = round(secs, 1)
        rec["usage"] = res.get("usage")
        files = []
        for i, f in enumerate(urls(res)):
            ext = (f.get("file_name") or f["url"].split("?")[0]).rsplit(".", 1)[-1][:5] if "." in (f.get("file_name") or f["url"].split("?")[0][-6:]) else "bin"
            p = d / f"{i:02d}.{ext}"
            download(f["url"], p)
            files.append(p.name)
        rec["files"] = files
        slim = json.loads(json.dumps(res, default=str))
        (d / "result.json").write_text(json.dumps(slim, indent=1)[:200000])
        print(f"[{name}] done {secs:.0f}s, {len(files)} files", flush=True)
    except Exception as e:
        rec["error"] = f"{e}"[:1500]
        print(f"[{name}] FAILED: {e}"[:400], flush=True)
        traceback.print_exc()
    (d / "run.json").write_text(json.dumps(rec, indent=1))
    with lock:
        summary.append(rec)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("art")
    ap.add_argument("--only", default="")
    ap.add_argument("--skip", default="")
    a = ap.parse_args()
    img = data_uri(a.art)
    img2k = img
    ms = methods(img, img2k)
    only = [s for s in a.only.split(",") if s]
    skip = [s for s in a.skip.split(",") if s]
    ms = {k: v for k, v in ms.items() if (not only or any(k.startswith(o) for o in only)) and not any(k.startswith(s) for s in skip)}
    print("running:", ", ".join(ms))
    lock, summary, threads = threading.Lock(), [], []
    t0 = time.time()
    for name, (ep, args) in ms.items():
        t = threading.Thread(target=one, args=(a.art, name, ep, args, lock, summary))
        t.start()
        threads.append(t)
        time.sleep(0.3)
    for t in threads:
        t.join()
    from common import OUT
    from pathlib import Path
    p = OUT / Path(a.art).stem / f"fal-summary-{int(t0)}.json"
    p.write_text(json.dumps(summary, indent=1))
    print(f"all done in {time.time() - t0:.0f}s -> {p}")


if __name__ == "__main__":
    main()
