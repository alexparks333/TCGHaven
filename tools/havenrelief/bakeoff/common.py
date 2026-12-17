"""Shared bits for the relief bake-off: reading .env.local (without printing values) and output paths."""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]          # the repo
OUT = ROOT / "tools" / "havenrelief" / "out" / "bakeoff"   # gitignored


def env(name):
    """A value from the environment, else from .env.local. Never printed."""
    if os.environ.get(name):
        return os.environ[name]
    for line in (ROOT / ".env.local").read_text().splitlines():
        if line.startswith(name + "="):
            v = line.split("=", 1)[1].strip()
            if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'":
                v = v[1:-1]
            return v.replace("\\$", "$")
    raise SystemExit(f"{name} is not set in .env.local")


def out_dir(art, method):
    d = OUT / Path(art).stem / method
    d.mkdir(parents=True, exist_ok=True)
    return d


def _use_certifi():
    """python.org's Python on macOS ships without root certificates: use certifi's."""
    try:
        import ssl
        import urllib.request
        import certifi
        ctx = ssl.create_default_context(cafile=certifi.where())
        urllib.request.install_opener(urllib.request.build_opener(urllib.request.HTTPSHandler(context=ctx)))
    except ImportError:
        pass


_use_certifi()
