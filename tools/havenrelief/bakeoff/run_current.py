"""Baseline: the art through our live HavenRelief (Modal, the same as the Relief Studio uses).

    python3 tools/havenrelief/bakeoff/run_current.py path/to/art.jpeg [--quality high]

Saves the kit (layers / detail / normal / pieces / art) + timing to out/bakeoff/<art>/current/.
"""
import argparse
import base64
import hashlib
import hmac
import json
import time
import urllib.error
import urllib.request

from common import env, out_dir


def ticket(secret):
    expires = int(time.time()) + 3600
    payload = f"bakeoff.{expires}"
    return payload + "." + hmac.new(secret.encode(), payload.encode(), hashlib.sha256).hexdigest()


def call(url, t, data=None):
    req = urllib.request.Request(url, data=data, method="POST" if data else "GET",
                                 headers={"X-Relief-Ticket": t, "Content-Type": "application/octet-stream"})
    try:
        with urllib.request.urlopen(req, timeout=180) as r:
            return r.status, json.load(r)
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("art")
    ap.add_argument("--quality", default="high")
    a = ap.parse_args()
    base = env("HAVENRELIEF_URL").rstrip("/")
    t = ticket(env("HAVENRELIEF_SECRET"))
    data = open(a.art, "rb").read()
    t0 = time.time()
    status, body = call(f"{base}/analyze?quality={a.quality}&alpha=1", t, data)
    job = body.get("job")
    while status == 202:
        print(f"  waiting… {time.time() - t0:.0f}s", flush=True)
        status, body = call(f"{base}/job/{job}", t)
    if status != 200:
        raise SystemExit(f"failed ({status}): {body.get('error')}")
    d = out_dir(a.art, "current")
    for name, b64 in body["files"].items():
        (d / name).write_bytes(base64.b64decode(b64))
    secs = time.time() - t0
    (d / "run.json").write_text(json.dumps({"method": "current (SAM 2.1 L + Marigold depth/normals, Modal L40S)",
                                            "quality": a.quality, "seconds": round(secs), "meta": body["meta"],
                                            "est_cost_usd": round(secs / 3600 * 1.95, 3)}, indent=2))
    print(f"done in {secs:.0f}s -> {d} ({body['meta'].get('pieces')} pieces)")


if __name__ == "__main__":
    main()
