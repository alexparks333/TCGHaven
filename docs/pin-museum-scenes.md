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
| Scene files (Blender → .glb) | `rooms/glb.ts` (`glbRoom`) |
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

## Making a scene in Blender (or any 3D tool) — the artist's guide

1. **Scale and axes.** 1 unit ≈ one pin across (a pin is ~1.36 units tall at Display size 1). Y is up
   (Blender's glTF export converts Z-up for you). The camera looks toward −Z from the front, slightly
   above; it frames the pins automatically, so build the room around where they stand.
2. **Spots.** Add six empties named **`PIN_1` … `PIN_6`**. PIN_1–3 are the back row (left to right),
   PIN_4–6 the front — the order the display fills them. Each marks the point **the pin's bottom floats
   at**. If you'd rather have the gallery's marble plinths under them, set the scene property
   `plinths = true` and put the empties on the floor where each plinth should stand.
3. **Animation.** Anything animated in the file loops forever, in real time — bones, shape keys, object
   transforms (vines, banners, water, a slowly turning chandelier). Bake complex simulations to keyframes
   or shape keys. Keep loops seamless.
4. **Lights.** Point, spot and sun lights export with the file (KHR_lights_punctual) and light the
   pins too. The gallery adds its own key light on the pins from the right and a spotlight over each spot
   — light the room, not the pins. Bake as much of the room's lighting into its textures as you can
   (much cheaper than real-time lights on phones). No shadows in real time — bake them.
5. **The look** — custom properties on the Blender **scene** (exported as glTF extras):

   | Property | Example | Default |
   |---|---|---|
   | `background` | `"#0a1410"` | `#070d0b` |
   | `fog` | `1` (haze behind the front row) | off |
   | `exposure` | `1.0` | `0.98` |
   | `env` (studio reflections) | `0.2` | `0.16` |
   | `bloom` | `[0.15, 0.5, 1.0]` (strength, radius, threshold) | `[0.1, 0.5, 1.05]` |
   | `vignette` / `grain` | `0.6` / `0.03` | `0.62` / `0.035` |
   | `spotColor` / `spotPower` / `beams` | `"#ffdfb2"` / `16` / `1` | warm / 16 / off |
   | `key` (the pins' key light) | `1.6` — keep near this so pins look alike everywhere | `1.6` |
   | `plinths` | `1` | off |

6. **Budget** (phones run it too): under ~150k triangles for the room, textures ≤ 2048 px (1024 for
   anything small), a few materials, ≤ 4 real-time lights. Compress with `gltfpack -cc` (meshopt —
   supported); Draco and KTX2 textures aren't wired in yet.
7. **Export:** glTF Binary (.glb), +Y up, include custom properties, animations and punctual lights.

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
