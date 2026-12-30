# HavenRelief

Turns flat pin art into a sculpted bas-relief pin for TCG Haven, with hosted models on fal.ai
(`fal_engine.py`) — no GPU needed; ~$0.50 and ~2½ min a pin. Needs `FAL_KEY` (in the repo's
`.env.local`, or the environment).

- **Normals:** Nano Banana 3 dense perception (surface normals).
- **Layers:** Hi3D image to relief (16-bit).
- **Pieces:** cut where the sculpt changes (creases + steps), grouped by SAM 2 part masks and named
  objects (Claude Haiku lists them, Moondream 3 outlines each) — `fal_engine.sculpt_pieces()`.
- **Outline:** BiRefNet v2 (art on white). **material.png:** PATINA metalness + roughness.

```bash
pip install -r requirements.txt            # numpy, scipy, scikit-image, Pillow, certifi — no torch
python server.py                           # the Studio's server
python havenrelief.py art.png              # one pin from the command line
```

The old pipeline (SAM 2.1 + Marigold on our own GPU) was removed on 2026-12-17. Until the comparison
is done, the Studio's "Compare new vs old pipeline" fetches it from the cloud GPU as it was deployed
(server.py `engine=old`).

The bake-off that chose the fal models, and its scripts, are in `bakeoff/`.

The AI makes a **relief kit** (raw results, no styling choices); the staff portal's **Relief
Studio** turns it into a pin with live controls. Run the server for the Studio:

```powershell
.venv\Scripts\python server.py                  # http://127.0.0.1:7861 — the Studio analyzes through it
```

Every analysis is cached in `cache/` by the image's bytes, so the same art again is instant.

## Setup (Mac, Windows or Linux — any machine)

```bash
uv venv --python 3.11 .venv && source .venv/bin/activate   # Windows: py -3.11 -m venv .venv; .venv\Scripts\activate
# Python 3.11-3.13 only: on 3.14, numpy < 2.3.2 silently corrupts the maps (havenrelief.py refuses to start)
pip install -r requirements.txt
```

`FAL_KEY` goes in the repo's `.env.local` (from 1Password — never in git).

## Make a pin

```bash
python havenrelief.py "C:\path\to\jinx.png"
python havenrelief.py jinx.png --levels 0     # the default pin smooth instead of 8 levels
```

The five fal calls run at once; Hi3D sets the pace (~2½ min). Every fal answer is kept in
`cache/fal/`, so the same art again costs nothing.

Output goes to `out/<art name>/`:

| File | What it is | Where it goes |
|---|---|---|
| `art.webp` | the colours, transparent around the pin | badge editor → **Pin art** |
| `height.png` | relief height (white = high) | badge editor → **Depth map** |
| `normal.png` | full-detail lighting for the relief | badge editor → **Normal map** |
| `clay.png`, `color.png` | previews, to judge it before uploading | none |
| `layers.png`, `detail.png`, `pieces.png`, `kit.json` | the kit the Relief Studio works from | uploaded by the Studio |

Then in the staff portal: **Badges → edit the badge**.
1. Upload the three files.
2. Remove any 3D model; a model takes priority over the relief.
3. Save.

## Art tips (consistent input → consistent pins)

- **Framing:** straight-on, the whole pin in frame.
- **Background:** plain white or transparent.
- **Lighting:** even and soft, with no strong cast shadows or perspective.
- **Size:** square, 2048×2048 is best. Other sizes are fitted onto a 2048 square.

## Keep in sync with the app

- **Relief height** is set by the app alone (`RELIEF_DEPTH` in `components/badges/pinRelief.ts`). The normal map is Nano Banana 3's object-space normals, so it fits any height.
- **Height map orientation:** white = high, black = the pin's base. Outside the cutout it's 0.

## Versions and redoing one part

`HAVENRELIEF_VERSION` (havenrelief.py, MAJOR.MINOR.PATCH — MINOR with every ANALYSIS_REV, PATCH
when the maps don't change; every release listed with its date in lib/reliefStudio.ts RELIEF_RELEASES) goes out in every kit's meta with `made_at` and,
per part (`fal_engine.PARTS`: outline, depth, normals, material, pieces), its model and when its
answer was made. `POST /analyze?redo=depth,material` asks just those models again (a new seed where
the model takes one) and reuses every other answer from `cache/fal/`; the new answers replace the
stored ones. The staff portal's badge editor drives it (Redo ticks).

Raw answers kept with the pin: each generation returns what it bought as `raw-{job}.npz` files (saved
in Storage with the kit); send them back as `X-Relief-Reuse: {"height": {"url": ..., "made_at": ...}, ...}`
and they're reused (when made from the same picture) instead of bought. URLs must be Firebase Storage.
