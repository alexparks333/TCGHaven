# Pin Museum scenes

The Pin Museum (the profile's 3D Pin Display, Haven Premium) stands its pins in a **scene**: the Haven
Gallery by default, and more to collect. Started 2026-11-30 with two scenes: the Haven Gallery (free with
the museum) and the Overgrown Conservatory (with Haven Premium).

## How it fits together

| Piece | File |
|---|---|
| The scene list, unlock rules, labels | `lib/galleryScenes.ts` (built-in `GALLERY_SCENES`, `mergeScenes`, `canUseScene`, `unlockLabel`) |
| The live list (`gallery_scenes/main`), and saving it | `lib/galleryScenesLive.ts` (`useGalleryScenes`, `saveGalleryScenes`) |
| **Editing scenes: staff portal → 3D → Locations** | `components/admin/LocationsAdmin.tsx` (`/admin/locations`) |
| Picking one (profile → Pin Museum → "Scene: …"), and who may use what | `components/badges/ScenePicker.tsx` (`useSceneAccess`) |
| Where the choice is saved | `profiles/{uid}.galleryScene` (≤ 40 chars; `firestore.rules`) |
| The room contract every scene fulfils | `components/badges/rooms/types.ts` (`RoomMaker`, `Room`, `RoomLook`) |
| Picking the room for a scene (each one its own download) | `components/badges/rooms/index.ts` (`loadRoom`) |
| Code-built rooms | `rooms/haven.ts`, `rooms/conservatory.ts` |
| Scene files (.glb): the naming, cameras, lens, cues | `rooms/glb.ts` (`glbRoom`, `NAMES`) |
| The import check | `rooms/sceneCheck.ts` (`checkSceneFile`) |
| The starter scene (download) | `rooms/starterScene.ts` (`makeStarterScene`) |
| Everything that stays the same in every scene | `components/badges/PinGallery.tsx` |

**PinGallery owns** the pins and everything that happens to them (building, the loading screen and
reveal, hover, the close-up camera, the picker), the pins' key light from the right and the fill, the
spotlight over each spot, the plinths and plaques (unless the scene brings its own), the camera framing
and the film look (bloom, vignette, grain). **A room owns** everything around them: floor, walls, its
own lights, and anything that moves (dust, vines, fireflies, a file's animations), plus its `look`
(background, fog, exposure, reflections, bloom, spotlight colour and strength).

Who sees what: your own museum shows your chosen scene only while you can still use it (Premium ended →
the Haven Gallery; the choice is kept). Visitors see the owner's saved scene. The Owner (both accounts)
and the dev server can use every scene, to try them.

## Unlocks

Each scene lists ways to unlock it; any one is enough (`SceneUnlock`):

- `{ kind: 'premium' }` — with any active Haven Premium (while the launch switch is off, everyone).
- `{ kind: 'tenure', months: n }` — after n months of Premium, counted from `entitlements/{uid}.premiumSince`.
  **Not recorded yet:** the server must start writing `premiumSince` (the first day of a collector's
  current run of Premium) before tenure scenes can unlock for anyone but the Owner.
- `{ kind: 'purchase', usd, productId }` — bought on its own. **Not built yet.** Needs: Stripe one-off
  checkout on the web, an Apple / Google in-app purchase (RevenueCat non-consumable) in the apps — Apple
  requires in-app purchase for digital content — an `owned scenes` list the server writes (like
  entitlements), and `useSceneAccess().owned` reading it. The picker already shows the price and
  "Coming soon".

Unlocks are checked in the app only for now (choosing a scene); the scene itself is cosmetic. Once scenes
are sold, the server should refuse saving a `galleryScene` the collector can't use (a callable / API route
instead of the direct profile write, or a rule that reads their owned list).

## Making a scene — the artist's guide (Houdini, Blender, Maya)

**Start from the starter scene:** staff portal → 3D → Locations → **Download starter scene**. It's a
small rotunda with every name below in use and working (made by `components/badges/rooms/starterScene.ts`),
so open it in your package and build on it. Everything is driven by **names** (matched without caring
about case; a camera or light may sit inside a null of that name — Houdini's usual export):

| Name | Kind | What the museum does |
|---|---|---|
| `PIN_1` … `PIN_6` | null / empty / locator | Where each pin floats (its bottom). Its rotation turns the pin — **+Z is the pin's front**. 1–3 back row, 4–6 front. |
| `CAM_MAIN` | camera | The overview, replacing the gallery's own framing. Animated = it loops (a slow drift). |
| `CAM_INTRO` | camera, animated | The opening shot, played once as the museum opens, handing over to `CAM_MAIN`. |
| `CAM_PIN_n` | camera, animated | The flight in to pin n — played forwards to fly in, **backwards to fly out**. Start it near `CAM_MAIN`'s framing (the museum eases from wherever the camera is over the first ~0.45 s); 1.5–3 s. A still `CAM_PIN_n` is glided to. Pin to pin (‹ ›) is always a straight glide. |
| `CAM_…_LENS` | null | Beside any camera (`CAM_PIN_2_LENS`…): **translate X = focal length in mm** (36 × 24 mm sensor), **Y = f-stop** (0 = no depth of field), **Z = focus distance** in scene units (0 = on the pin). Animate it. |
| `LIGHT_KEY` | light | Your key light on the pins (the gallery's own switches off). |
| `PINLIGHT_n` | spot light | Lights pin n yourself (the gallery's spotlight there switches off). |
| `INTRO_…` | anything animated | Plays once as the museum opens (curtain rising, doors opening). |
| `FOCUS_PIN_n_…` | anything animated | Plays while pin n is close up; reverses on the way out. |
| `…_desktop` | anything | Left out on phones (heavy extras). |
| anything else animated | | Loops forever, each object on its own length. |

**Why a lens null?** glTF can only animate an object's move / rotate / scale — focal length, f-stop and
focus aren't in the format (every exporter drops depth of field; animated focal length is lost too). A
null's translation always exports, from every package, so the museum reads the lens from it every frame.
Set your cameras' sensor to 36 mm wide (Houdini Aperture 36, Blender Sensor 36, Maya Film Back 1.417 in)
so the numbers match what you see. Depth of field is drawn on computers only (it renders the scene twice).

**Bake everything.** Constraints, follow-paths, rigs and simulations become plain keyframes on export —
bake them (and remove keys that never change; the checker counts them). Curves don't export: put the
camera on your path and bake it.

**Exporting:**
- **Houdini** — ROP glTF (or the LOP glTF export) as glTF Binary (.glb). Name the objects at the OBJ level
  (or `name` attributes become node names). Check in Locations what made it through — the checker lists
  every name it recognised.
- **Blender** — File → Export → glTF 2.0, format glTF Binary; include Cameras, Punctual Lights, Custom
  Properties; Animation → bake all, sampling on; +Y up.
- **Maya** — no built-in glTF export: use the maya2glTF or Babylon.js exporter, or round-trip through
  Blender (FBX in, glTF out). Bake cameras before exporting.
- Compress with `gltfpack -cc` (meshopt — supported). **Draco and KTX2 textures aren't supported yet** (the
  checker blocks them).

**The look** (exposure, reflections, key and spot strength, glow, vignette, grain, background, haze,
beams, marble plinths) is tuned in Locations under each scene, live in the preview — not in the file. (A
file's own custom properties are still read as its defaults: background, fog, exposure, env, bloom,
vignette, grain, spotColor, spotPower, beams, key, plinths.)

**Budget — does complexity matter? Yes; phones are the limit.** In order of cost:
1. **Live lights** — each costs on every surface, every frame; no real-time shadows. Bake lighting and
   shadows into textures; ≤ 4 point / spot lights.
2. **Draws** (objects × materials) — merge static geometry by material, instance repeats; < 150.
3. **Texture memory** — a 4K texture is ~90 MB on the graphics card; 2K at most, atlas small ones; < 200 MB.
4. **Transparency** — layered see-through (foliage cards, glass, smoke) is slow on phones; use alpha-clip.
5. **Triangles** — < 150k on phones (name extras `…_desktop`), < 500k on computers.
6. **Download** — < 20 MB (60 MB is the hard limit).

**The checker** (Locations → Choose .glb) reads the file in the browser before it uploads
(`components/badges/rooms/sceneCheck.ts`): **Recognised** (every name it understood, flight lengths,
lenses, lights, animations), **Needs fixing** (missing pins, cameras with no camera in them, duplicate
names, near-miss names like `Cam_Pin1` with the fix, unsupported formats — red blocks the upload),
**Speed** (all the budgets above, uncompressed data, oversized textures, constant animation channels),
and **where the megabytes go** (textures / geometry / animation).

### Adding a finished scene — no code, no deploy (staff portal → 3D → Locations)

1. **New scene** → a name. It starts as a **Draft** (only the Owner can pick it) unlocked by Premium.
2. **Choose .glb** — the file is read in the browser first and checked: the six PIN_n spots, triangles,
   texture sizes, lights, animations, file size and look settings, against the phone budget. Red items
   block the upload; amber ones are warnings. **Upload and preview** puts it in Storage
   (`scenes/{id}/scene-{time}.glb`, 60 MB cap in `storage.rules`) and the live preview — the real Pin
   Museum with six pins from the badge catalog — shows it at once.
3. Description, how it unlocks (Haven Premium / after N months of Premium / a price), its order in the
   picker (the ↑ ↓ arrows).
4. **Picture in the picker:** frame the preview (hover or click a pin), **Take it from the preview** (a
   WebP of the 3D view, without the title), or upload one.
5. **Save** (only your changes are written onto the latest list, so two people can work at once), try it
   on your own profile, then switch it to **Live**.

Removing a scene takes it off the list (collectors using it go back to the Haven Gallery); its files stay
in Storage. The two built-in scenes can be renamed, re-described, re-priced and drafted (not the Haven
Gallery, which is always live and included), but not removed — their look lives in code.

## Code-built scenes

For effects a file can't carry — shaders, particles that react to the pins. Write a `RoomMaker` in
`components/badges/rooms/` (see `conservatory.ts`: GPU-swayed vines in one draw each for stems and
leaves, fireflies, light shafts), add it to `SceneSource`'s `room` names and to `loadRoom`, then list it.
Keep `update()` cheap — it runs every frame.
