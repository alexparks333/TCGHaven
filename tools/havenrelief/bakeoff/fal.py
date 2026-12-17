"""A tiny fal.ai queue client (stdlib only). The key comes from FAL_KEY in .env.local, never printed.

    from fal import run, data_uri, download
    result, secs = run("fal-ai/some/endpoint", {"image_url": data_uri("art.jpeg")})
"""
import base64
import json
import mimetypes
import time
import urllib.error
import urllib.request

from common import env

QUEUE = "https://queue.fal.run"


def _req(url, body=None, method=None):
    req = urllib.request.Request(url, data=json.dumps(body).encode() if body is not None else None,
                                 method=method or ("POST" if body is not None else "GET"),
                                 headers={"Authorization": f"Key {env('FAL_KEY')}", "Content-Type": "application/json",
                                          "User-Agent": "havenrelief-bakeoff"})
    try:
        with urllib.request.urlopen(req, timeout=300) as r:
            return r.status, json.load(r)
    except urllib.error.HTTPError as e:
        txt = e.read().decode(errors="replace")
        try:
            return e.code, json.loads(txt)
        except ValueError:
            return e.code, {"error": txt[:500]}


def data_uri(path, max_side=None):
    """The image as a data URI (optionally shrunk to max_side, as PNG)."""
    if max_side:
        import io
        from PIL import Image
        im = Image.open(path).convert("RGB")
        im.thumbnail((max_side, max_side), Image.LANCZOS)
        buf = io.BytesIO()
        im.save(buf, "PNG")
        return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()
    mime = mimetypes.guess_type(str(path))[0] or "image/png"
    return f"data:{mime};base64," + base64.b64encode(open(path, "rb").read()).decode()


def run(endpoint, args, timeout=900, log=print):
    """Submit to fal's queue, wait, return (result json, seconds)."""
    t0 = time.time()
    status, sub = _req(f"{QUEUE}/{endpoint}", args)
    if status >= 300 or "request_id" not in sub:
        raise RuntimeError(f"{endpoint}: submit failed ({status}): {json.dumps(sub)[:600]}")
    status_url, response_url = sub["status_url"], sub["response_url"]
    last = None
    while time.time() - t0 < timeout:
        _, st = _req(status_url)
        s = st.get("status")
        if s != last:
            log(f"  {endpoint}: {s} ({time.time() - t0:.0f}s)")
            last = s
        if s == "COMPLETED":
            code, res = _req(response_url)
            if code >= 300:
                raise RuntimeError(f"{endpoint}: failed ({code}): {json.dumps(res)[:800]}")
            return res, time.time() - t0
        time.sleep(2)
    raise TimeoutError(f"{endpoint}: still running after {timeout}s")


def download(url, path):
    if url.startswith("data:"):
        open(path, "wb").write(base64.b64decode(url.split(",", 1)[1]))
        return path
    req = urllib.request.Request(url, headers={"User-Agent": "havenrelief-bakeoff"})
    with urllib.request.urlopen(req, timeout=300) as r:
        open(path, "wb").write(r.read())
    return path


def urls(obj, found=None):
    """Every file URL anywhere in a fal result (images, masks, meshes…), with its json path."""
    found = [] if found is None else found
    if isinstance(obj, dict):
        if isinstance(obj.get("url"), str):
            found.append(obj)
        for v in obj.values():
            urls(v, found)
    elif isinstance(obj, list):
        for v in obj:
            urls(v, found)
    return found
