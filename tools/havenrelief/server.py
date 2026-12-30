#!/usr/bin/env python3
"""HavenRelief server — the staff portal's Relief Studio sends pin art here and gets the relief
kit back (see havenrelief.py for what's in it). The models run on fal.ai, so any computer will do:

    python server.py                       # http://127.0.0.1:7861 (FAL_KEY in the environment or .env.local)

  GET  /health                -> { ok, device: "fal", version }
  POST /analyze?quality=high  body: the image file -> { meta, files: { "layers.png": base64, ... } }
  POST /normals?quality=high  body: a kit's art.webp -> just { normal.png, detail.png } again
                              (&alpha=0: ignore the art's transparency, cut out only the white around it)
  POST /analyze?engine=old    THE OLD PIPELINE, for the Studio's New / Old comparison only (temporary):
                              the same art sent on to the cloud GPU still running SAM 2.1 + Marigold
                              (HAVENRELIEF_URL + HAVENRELIEF_SECRET in .env.local — the Modal app as
                              deployed before 2026-12-17; redeploying it ends this)

Every analysis is kept in cache/ by the image's exact bytes + quality: the same art again is
answered instantly from disk — and it's saved before it's sent, so an analysis whose page was
closed half-way (the browser gives up on the request) still counts next time.

Only this computer can reach it (127.0.0.1). Pages allowed to call it: localhost:3000, plus any
origins in HAVENRELIEF_ORIGINS (comma-separated, e.g. the deployed site).

Creators (docs/creators.md): with HAVENRELIEF_SECRET set (the same value as the site's), every
analysis needs an X-Relief-Ticket header from the site's /api/relief/ticket — "{uid}.{expires}.
{hmac-sha256}" — so only TCG Haven creators and staff can use it. Unset = no check (this PC).
"""
import argparse
import base64
import hashlib
import hmac
import io
import json
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

from PIL import Image

import havenrelief as hr

ORIGINS = {"http://localhost:3000", "http://127.0.0.1:3000"} | {
    o.strip().rstrip("/") for o in os.environ.get("HAVENRELIEF_ORIGINS", "").split(",") if o.strip()
}
MAX_UPLOAD = 40 * 1024 * 1024
SECRET = os.environ.get("HAVENRELIEF_SECRET", "")


def ticket_ok(ticket):
    """A ticket from the site's /api/relief/ticket: signed by the shared secret and not expired"""
    if not SECRET:
        return True
    try:
        uid, expires, sig = ticket.split(".")
        good = hmac.new(SECRET.encode(), f"{uid}.{expires}".encode(), hashlib.sha256).hexdigest()
        return hmac.compare_digest(good, sig) and int(expires) > time.time()
    except Exception:
        return False
CACHE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "cache")
# One run per cache entry: the same art sent again while it's still being analyzed waits for that run
# and is answered from its cache file (2026-12-28: four copies of one pin ran at once — four Hi3D bills)
_running, _running_lock = {}, threading.Lock()


def run_lock(key):
    with _running_lock:
        return _running.setdefault(key, threading.Lock())


def old_pipeline(data, quality, use_alpha):
    """The old analysis (SAM 2.1 + Marigold) from the cloud GPU as it was deployed — only for the
    Studio's New / Old comparison. Signs its own ticket with the site's secret, like the site does."""
    import urllib.error
    import urllib.request

    import fal_engine

    def env(name):
        if os.environ.get(name):
            return os.environ[name]
        p = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".env.local")
        for line in open(p, encoding="utf-8").read().splitlines():
            if line.startswith(name + "="):
                return line.split("=", 1)[1].strip().strip("\"'").replace("\\$", "$")
        raise RuntimeError(f"{name} isn't in .env.local — the old pipeline lives on the cloud GPU")
    base, secret = env("HAVENRELIEF_URL").rstrip("/"), env("HAVENRELIEF_SECRET")
    expires = int(time.time()) + 3600
    tk = f"staff-compare.{expires}." + hmac.new(secret.encode(), f"staff-compare.{expires}".encode(), hashlib.sha256).hexdigest()

    def call(url, body=None):
        req = urllib.request.Request(url, data=body, method="POST" if body else "GET",
                                     headers={"X-Relief-Ticket": tk, "Content-Type": "application/octet-stream"})
        try:
            with fal_engine._open(req, 180) as r:
                return r.status, json.load(r)
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"{}")
    status, body = call(f"{base}/analyze?quality={quality}&alpha={1 if use_alpha else 0}", data)
    job, t0 = body.get("job"), time.time()
    while status == 202 and time.time() - t0 < 25 * 60:
        status, body = call(f"{base}/job/{job}")
    if status != 200:
        raise RuntimeError(body.get("error") or f"the cloud GPU replied {status}")
    body["meta"]["engine"] = "old"
    return body


KEPT_HOSTS = ("firebasestorage.googleapis.com", "storage.googleapis.com")


def fetch_kept(kept):
    """The raw answers kept with a pin, downloaded from Firebase Storage (only there: these are URLs
    the page sent): {job: (answer, picture key, made_at epoch)}."""
    import calendar
    import urllib.request
    import fal_engine
    out = {}
    for job, v in (kept or {}).items():
        if job not in fal_engine.JOB_ENDPOINTS or not isinstance(v, dict):
            continue
        u = urlparse(v.get("url", ""))
        if u.scheme != "https" or u.hostname not in KEPT_HOSTS:
            continue
        with urllib.request.urlopen(urllib.request.Request(v["url"], headers={"User-Agent": "havenrelief"}), timeout=120) as r:
            answer, key = fal_engine.unpack_answer(r.read())
        try:
            made = calendar.timegm(time.strptime(v.get("made_at", ""), "%Y-%m-%dT%H:%M:%SZ"))
        except ValueError:
            made = time.time()
        out[job] = (answer, key, made)
    if out:
        hr.log(f"kept answers from Storage: {', '.join(out)}")
    return out


class Handler(BaseHTTPRequestHandler):
    def cors(self):
        origin = self.headers.get("Origin", "")
        if origin in ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Relief-Ticket, X-Relief-Reuse")
            # Chrome's Private Network Access: a page on the internet calling localhost asks first
            self.send_header("Access-Control-Allow-Private-Network", "true")

    def reply(self, code, body):
        data = json.dumps(body).encode()
        self.send_response(code)
        self.cors()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        self.send_response(204)
        self.cors()
        self.end_headers()

    def do_GET(self):
        if urlparse(self.path).path == "/health":
            return self.reply(200, {"ok": True, "device": "fal", "version": hr.KIT_VERSION, "relief_version": hr.HAVENRELIEF_VERSION, "compare": True})
        self.reply(404, {"error": "not found"})

    def do_POST(self):
        url = urlparse(self.path)
        if url.path not in ("/analyze", "/normals"):
            return self.reply(404, {"error": "not found"})
        just_normals = url.path == "/normals"
        if self.headers.get("Origin") and self.headers.get("Origin") not in ORIGINS:
            return self.reply(403, {"error": "origin not allowed"})
        if not ticket_ok(self.headers.get("X-Relief-Ticket", "")):
            return self.reply(401, {"error": "the 3D maker needs a ticket from TCG Haven — reopen the Creator Studio"})
        size = int(self.headers.get("Content-Length") or 0)
        if not 0 < size <= MAX_UPLOAD:
            return self.reply(413, {"error": "send the image as the body (max 40MB)"})
        quality = parse_qs(url.query).get("quality", ["normal"])[0]
        if quality not in hr.QUALITY:
            return self.reply(400, {"error": f"quality must be one of {list(hr.QUALITY)}"})
        use_alpha = parse_qs(url.query).get("alpha", ["1"])[0] != "0"
        old = parse_qs(url.query).get("engine", [""])[0] == "old" and not just_normals
        # redo=depth,normals: those parts asked afresh, the rest reused (fal_engine.PARTS)
        import fal_engine
        redo = tuple(p for p in parse_qs(url.query).get("redo", [""])[0].split(",") if p)
        if any(p not in fal_engine.PARTS for p in redo):
            return self.reply(400, {"error": f"redo takes {list(fal_engine.PARTS)}"})
        # answers kept with the pin in Storage: {job: {"url": ..., "made_at": ISO}} (lib/reliefStudio.ts analyzeArt)
        try:
            reuse = fetch_kept(json.loads(self.headers.get("X-Relief-Reuse") or "{}"))
        except Exception as e:  # noqa: BLE001 — one unreadable: buy that part again rather than fail
            hr.log(f"kept answers unreadable ({e!r}): asking the models")
            reuse = {}
        data = self.rfile.read(size)
        cached = os.path.join(CACHE, f"{hashlib.sha256(data).hexdigest()}-{quality}{'' if use_alpha else '-noalpha'}{'-normals' if just_normals else ''}-v{hr.KIT_VERSION}{'old' if old else hr.ANALYSIS_REV}.json")
        with run_lock(cached):
            self.analyze(data, cached, quality, use_alpha, old, just_normals, redo, reuse)

    def analyze(self, data, cached, quality, use_alpha, old, just_normals, redo=(), reuse=None):
        if os.path.exists(cached) and not redo and not reuse:
            hr.log("same art as before: answered from the cache")
            with open(cached, encoding="utf-8") as f:
                return self.reply(200, json.load(f))
        try:
            src = Image.open(io.BytesIO(data))
            src.load()
        except Exception:
            return self.reply(400, {"error": "that isn't an image"})
        try:
            t0 = time.time()
            if old:
                hr.log("the OLD pipeline (cloud GPU), for comparing")
                body = old_pipeline(data, quality, use_alpha)
            else:
                img, on_white, mask = hr.prepare(src, use_alpha)
                if just_normals:
                    hr.log("normals again")
                    images, meta = hr.renormal(img, mask), {"version": hr.KIT_VERSION, "size": hr.MAX_SIDE}
                else:
                    if redo:
                        hr.log("redoing " + ", ".join(redo) + " (the rest reused)")
                    images, meta, _ = hr.make_kit(src, img, on_white, mask, use_alpha, redo, reuse)
                files = {}
                for name, im in images.items():
                    if isinstance(im, bytes):  # a raw answer, already packed
                        files[name] = base64.b64encode(im).decode()
                        continue
                    buf = io.BytesIO()
                    hr.save_image(im, buf, name)
                    files[name] = base64.b64encode(buf.getvalue()).decode()
                body = {"meta": meta, "files": files}
            meta = body["meta"]
            hr.log(f"{'normals' if just_normals else 'analyzed'} in {time.time() - t0:.0f}s" + (f" ({meta['pieces']} pieces)" if 'pieces' in meta else ''))
            os.makedirs(CACHE, exist_ok=True)
            with open(cached + ".tmp", "w", encoding="utf-8") as f:
                json.dump(body, f)
            os.replace(cached + ".tmp", cached)
            self.reply(200, body)
        except Exception as e:  # report it to the Studio rather than dropping the connection
            hr.log(f"analysis failed: {e!r}")
            self.reply(500, {"error": f"analysis failed: {e}"})

    def log_message(self, fmt, *args):  # noqa: D401
        pass  # hr.log covers what matters


def main():
    ap = argparse.ArgumentParser(description="HavenRelief server for the staff portal's Relief Studio")
    ap.add_argument("--port", type=int, default=7861)
    args = ap.parse_args()
    import fal_engine
    fal_engine.fal_key()  # fail now, not on the first pin, when the key is missing
    hr.log(f"ready on http://127.0.0.1:{args.port} (models on fal.ai); pages allowed: {', '.join(sorted(ORIGINS))}")
    ThreadingHTTPServer(("127.0.0.1", args.port), Handler).serve_forever()


if __name__ == "__main__":
    main()
