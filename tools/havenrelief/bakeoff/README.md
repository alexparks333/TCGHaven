# Relief bake-off

The comparison that picked HavenRelief's fal engine (2026-12-17): one pin through our live
analysis and through every fal.ai model for heights, normals and pieces. Report:
https://claude.ai/artifact/8ht8KX3L1VVq3rBLh9qEVc

```bash
pip install -r ../requirements-fal.txt
python run_current.py <pin>   # the live analysis (Modal; HAVENRELIEF_URL/SECRET from .env.local)
python run_fal.py <pin>       # every fal candidate at once (FAL_KEY) — about $3 a pin
python compare.py <pin>       # each map lit the same way -> ../out/bakeoff/<pin>/sheet/
python align.py <pin>         # how many pixels each map sits off the art
```

Outputs go to `../out/bakeoff/` (gitignored). Keys are read from `.env.local`, never printed.
