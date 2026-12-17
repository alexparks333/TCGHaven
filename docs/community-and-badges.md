# Friends, profiles, Haven Badges, the pin book & the Relief Studio

## Friends (2026-10-26)

The first community feature (Creators/Communities come next). `lib/firebase/friends.ts` +
`components/friends/`:

- **Collections** (rules in `firestore.rules`): `profiles/{uid}` (name, `@username`, photo —
  never email; readable by any signed-in user, created/kept in step on sign-in by
  `ensureProfile()`), `usernames/{name}` (claim doc — its id makes usernames unique; rules allow create, never
  update, so no one can take a held name. Renaming keeps your last 3 old names (`KEEP_OLD_USERNAMES`,
  `profile.previousUsernames`, newest first): `/u/{old}` still resolves to you and the address bar is
  swapped to your current name, and you can switch back. On each rename `changeUsername()` deletes
  every claim you hold beyond those (including leftovers), which frees it for anyone),
  `friendships/{uidA_uidB}` (sorted pair id; `{ users, requester, addressee, status:
  'pending'|'accepted' }` — only the addressee can accept, either side can delete = decline /
  cancel / unfriend), `invite_codes/{code}` → `{ uid }` (get-only, never listable; the owner's
  current code lives in `users/{uid}/private/invite`).
- **Haven link** — "Your Haven link" in the Friends popup/page (and the QR code) is just your
  profile address, `/u/{username}`: it opens your Haven, where they tap "Add" and you get a
  request to accept. There is no way to become someone's friend without their say-so — the rules
  only allow creating a friendship as `pending` (2026-10-27; invite links used to create it
  already accepted). Old `/invite/{code}` links (`InvitePage.tsx`) now just redirect to that
  person's Haven. Signed-out visitors go through `/login?next=…` and come back
  (`AuthGuard` + `lib/authRedirect.ts`); sign-up is open (the invite code was removed 2026-12-04).
- **UI:** the Friends page `/friends` (`components/pages/FriendsPage.tsx` — profile header with
  editable @username and counts, requests waiting on you, friend cards, sent requests, and the
  invite link + "Find people" search (name or @username, prefix match) on the right). Deep links:
  `?focus={uid}`, `?add=1`, `?tab=requests`. `FriendsProvider` (mounted in `ClientWrapper.tsx`)
  keeps live listeners on the two friendship queries and the open state of the quick Friends
  popup (`FriendsDialog.tsx`: Friends / Requests / Add Friends tabs). Sidebar card above the account
  box (`FriendsSidebar.tsx`): its inner controls (invite, ➕, requests, a friend) open the popup; the
  card itself goes to `/friends`. The phone top bar's Friends button goes to the page.
- **Push notifications** (2026-11-19, the apps only): a friend request and a request accepted
  send a push to the other person's phone — `sendFriendRequest()` / `acceptFriendRequest()` call
  `/api/notify/friend`, which checks the friendship doc first. Full story: `docs/push-notifications.md`.

### Friend request popup & dev tools

- **Popup** (`components/friends/FriendRequestToast.tsx`, mounted in `ClientWrapper.tsx`): top right
  (full width under the status bar on phones) whenever a request arrives — Accept / Decline in
  place, tap the person for their profile; auto-hides after 9s (paused on hover). Each request pops
  once: shown ids are remembered per account in localStorage (`tcghaven-seen-requests:{uid}`), so a
  request that arrived while you were away pops on your next visit. Also pops "X accepted your
  friend request" when one you sent is accepted while the app is open.
- **Dev panel** (`components/dev/DevPanel.tsx`): a minimizable "Dev" pill bottom left (under pop-up windows) (next to the
  sidebar on desktop, above the bottom bar on phones), shown only to the Owner (`ADMIN_UID`) and **only on a local dev server** — `ClientWrapper`
  renders it only when `NODE_ENV === 'development'` (so it's compiled out of production builds) and
  the route returns 404 outside development. Drives
  a test collector, **Tess Tester** (`tess.tester@tcghaven.test`, @tesstester), through
  `POST /api/dev/test-friend` (`verifyOwnerRequest()` — Owner only): send you a request, accept the
  one you sent her, unfriend/cancel, toggle her Cardex sharing, open her profile, and replay request
  popups. The route signs in **as Tess** in its own Firebase app instance, so her writes go through
  the normal `firestore.rules`; her password is derived from `CRON_SECRET` (HMAC), never stored. Her
  first request creates the account, a profile and a shared Cardex: ~half of Riftbound Origins and
  Pokémon Base Set plus a few chase cards (seeded, so it's the same every time; top 3 PSA 10).
  **From the command line** (2026-12-13), the same Tess, any account: `node scripts/test-friend.mjs
  status | request <username> | reset [n] | add-cards [n] | who <uid>` — `reset` swaps her whole list for n cheap cards (backup file first); `add-cards` gives her n new cheap Pokémon cards
  dated today and sets her `newestCard`, to try the "New" tags and the "new cards" dot.

### Haven Badges — the pin book (2026-10-27)

Trophies for collecting milestones, made only by TCG Haven and added over time.
- **Managed in the staff portal: `/admin/badges`** (`components/admin/BadgesAdmin.tsx`). Books and
  badges live in ONE Firestore doc, `badge_catalog/main` = `{ sets, badges }` (public read, staff
  write), read live everywhere through `useBadgeCatalog()` (`lib/badgeCatalog.ts`);
  `DEFAULT_BADGE_CATALOG` in `lib/badges.ts` is only the fallback until that doc exists. main is a
  few hundred KB, so apps listen to the tiny `badge_catalog/version` (`{ v }`, stamped in the same
  batch by `saveBadgeCatalog()`) and fetch main only when `v` differs from the copy kept in
  localStorage — always save through `saveBadgeCatalog(db, base, next)`, or open apps won't see the
  change. It replays only base → next onto the latest catalog in a transaction, and the badge/book
  editors merge field-by-field, asking before overwriting a field someone else changed (quirk 33).
  The admin page: book tabs (add/edit/delete — name, subtitle, monogram, game, cover colours with a
  live cover preview), the book's badges by page (preview in 3D, move up/down, edit, delete), and a
  badge editor — name (id is slugged from it once), book, page, description, slot noun, requirement
  slots (each: a label + cards found with the admin catalog search; picked cards' name/photo are
  saved on the slot as `cards` for display), and uploads to Storage `badges/{id}/…`: pin art
  (`imageUrl`, PNG with transparency — the book shows it, its holes and glint use its shape as a
  mask), a `.glb` model, a normal map. Uploaded files are loaded through `/api/badge-asset`
  (`lib/badgeAssets.ts`) because WebGL/masks need same-origin files and the bucket has no CORS;
  its `s-maxage` lets Vercel's CDN serve repeats without the function or a Storage download. Pin
  art in books and shelves (`trimmedArt.ts`) goes through `badgeArt()` — Next's image optimizer,
  ~8× smaller (1.9MB PNG → 240KB WebP) — falling back to the full file; the 3D view keeps the full one.
  Square art is drawn **exactly as uploaded** (the pin where the artist framed it); other shapes
  are centred in a square. Until 2026-11-14 it was cropped to its visible pixels, which re-centred
  every pin — don't bring that back (the device cache was bumped to `tcghaven-pin-art-v2`).
  A badge with no slots can't be earned (0/0 isn't "complete").
- **Definitions** (`lib/badges.ts`): each badge is "collect one of each" — `slots`, each
  filled by owning ANY of its catalog ids (matched on inventory `apiId`). First badge: **Origins
  Overnumbered** — for each of the 12 Origins Legends, own its Overnumbered (`ogn-{n}-298`) or
  Signature (`ogn-{n}-star-298`) printing (n = 299–310). Add a badge = add an entry (+ pin art).
- **Earning** (`lib/firebase/badges.ts`): `FriendsProvider` recomputes on every collection change
  and saves `shared_badges/{uid}` = `{ earned: { id: earnedAtMs }, progress: { id: [have, total] } }`.
  Earned badges are kept for good (a trophy — selling the cards doesn't take it back). Computed on
  the owner's device, like the shared Cardex. Rules: owner reads/writes; any signed-in user reads
  while `privacy.badges` is on (Everyone, the default); accepted friends always can (Friends).
- **Badges page** `/badges` (`BadgesPage.tsx`, sidebar + phone bar under Cardex): your own book,
  `full` size — the page drops the usual `max-w-7xl` content cap (`ClientWrapper.tsx`) and on desktop
  the book stretches to fill the window below the title (phones keep a book's proportions); pins
  size to the tighter of page width/height.
- **Pin book** (`components/badges/BadgeBook.tsx`, also a profile's Badges tab for friends; styles `.pinbook-*` in
  `globals.css`): a collector's album (restyled 2026-10-28) — the book's own
  leather (its set's `cover` colours as CSS vars, grain, saddle stitching in its accent, gold corner
  protectors, matching strap), velvet pages in a gold-foil double frame with engraved corner
  ornaments, gilded page edges, a riveted ring mechanism, engraved serif lettering (Cinzel —
  `--font-engraved` from app/layout.tsx, `.pinbook-serif`), and a brass nameplate under every spot
  (the badge's name once earned, "? ? ?" before). No title page — pins start on page one (the book's name + earned count
  sit next to "All pin books" instead). Each badge has a `page` (e.g. "Origins"): badges are grouped
  by page, 6 a page (2 × 3 grid), and each page's name is across its top
  (gold engraved lettering between gold rules, `PageTitle`). Spots no badge uses yet are left blank (no placeholders); always ≥4 pages so it turns.
  The Badges page has no heading — the book gets the room. The arrows (or ←/→) turn
  the page in 3D: a two-faced leaf hinged at the spine rotates 180° (front = page being turned,
  back = page landing), then the spread changes. Nothing may change when the turn ends (that read as
  a jump cut): the stacked page edges fade to their new counts during the turn, the turning page has
  the same styling as a flat page (no extra shadow), and lighting overlays run during it — the front
  darkens toward upright, the back brightens as it lays down, the uncovered page starts in its
  shadow (`TurnShadow`) — all ending exactly at the flat look. An unearned badge is a pin-shaped hole in the felt;
  hover/tap shows the pin (greyed), name, how to earn it and progress (e.g. 2 / 12 Legends).
  **Two looks** (`lib/badges.ts`): Grayscale (default 75%) and Full (default 90%), per badge in
  `tiers`; Grayscale can be switched off (`tiersOff: [1]` — the pin stays a hole until Full). The
  tier numbers are 1 and 3: a middle Painted look (2) was removed 2026-11-03, and badges saved
  before still hold three percentages / old `tiersOff` values — always read them through
  `tierPercents()` / `looksOn()`, which skip the old middle look.
  **Percentage or Amount** (staff portal toggle, 2026-11-14): Amount stores `tierCounts`
  ([Grayscale, Full] as a number of slots), which wins over `tiers` (kept, so switching back to
  Percentage restores it). Every count goes through `tierNeed()`, which caps an amount at the
  badge's current slots — an amount stays put when cards are added. Creators get the same
  choice (BadgeMaker UnlockEditor: "% / Cards" — Cards stores `tierCounts`).
  **Progress fill is tiered** (`tierFill()`): it measures from the current look to the next, not
  the whole badge. A hole ghosts in toward Grayscale (Grayscale at 50% of 10 cards: 3 cards = 60%
  filled); an earned Grayscale pin has the Full pin rising over it from the bottom (`TierRise` in
  `BadgeBook.tsx`), starting again at 0. The hover card reads "To Full · 8 / 9" over a bar of the
  whole badge split into one coloured stretch per look (`TierBar`); the hole's ghost is drawn in
  the look it heads for (Grayscale). Every count goes through `tierNeed()` (whole cards). The phone book uses the same `BadgeSpot`.
- **Badge Sets & the shelf** (`BADGE_SETS` in `lib/badges.ts`; each badge has a `set`): every set
  is its own pin book — one per game: Riftbound (holds Origins Overnumbered), Pokémon, Lorcana,
  One Piece, Magic. A book with no badges yet shows its `monogram` medallion and "Coming soon". `components/badges/BadgeLibrary.tsx` (Badges page + profile Badges tab)
  starts on a shelf of closed books (`BookCover`: leather in the set's `cover` colors, stitched
  spine, strap + snap, the set's first pin or its monogram, earned count; everything centred on the
  stitched frame, not the whole cover). Under each book, `CompletionBar`: pins earned / total in the
  book's colours (animates in), gold with a shine (`.badge-bar-complete`) once the book is complete. Clicking one: the open
  book is laid out invisibly to measure where its cover lands → the closed book flies there from
  the shelf (FLIP: translate+scale) → its cover swings open around the spine (rotateY −180°; back
  face = the book's first page: `BadgeBook coverOnly` drawn at full width, clipped to its left
  half — so the page is visible as the cover swings over and lands exactly on the real one) while
  the right page shows through → the flyer is swapped for the real book (no wipe). "All pin books" goes back to the shelf. Reduced motion skips straight to open.
  Choreography: the closed book flies to the middle (centred = the open book's right half shifted
  left by half a page), then the cover swings open WHILE everything glides right into place (same
  duration + easing). All positions are relative to the library's own box and the flying book is
  drawn inside it (not `position: fixed`) — window-relative coordinates drifted whenever the page
  scrolled. The flying book is three nested layers, one motion each — fly (translate+scale),
  glide (translateX + the perspective), swing (pure rotateY 0→−180°). When the fly's scale and the
  swing shared one element and their timing overlapped, the browser interpolated the two matrices
  and squashed the cover flat instead of turning it (it looked right only some of the time).
  The 3D perspective lives on the moving book, looking from the spine, so the cover
  doesn't warp as it glides; the book scrolls into view (centred) once laid out.
  Closing ("All pin books") runs it backwards (`mode: 'closing'`): the shelf is laid out unseen to
  find the book's spot, the open cover (showing the spread you were on — BadgeBook `startSpread`)
  swings shut while the book glides back to the middle, then flies home; the shelf stays mounted
  and doesn't replay its fade-in (`Shelf intro`). In a profile the
  book is capped by window height so it always fits on screen.
- **Display size (staff badge editor, 2026-11-14):** 30–150%, 100% = the pin fills its spot in the
  book (`pinDrawSize`, `HAVEN_MAX_SCALE` 1.5 — it was capped at 100%). The editor previews the
  badge's actual book page (`BookPagePreview` in `BadgesAdmin.tsx`: the page's 0.71 shape, the same
  2 × 3 spots and `pagePin` rule, the chapter's other badges around it) — big beside the centred
  editor on screens ≥ 1400px wide (Modal `side`), small inside it on narrower ones. The editor keeps
  its rule-of-thirds square too (`SpotSquare`: one book spot close up — a 100% pin fills it as in
  the book, `pinDrawSize` of the square ÷ 1.25; it was a fixed 80px pin, a third of the square).
- **Collections (2026-11-09):** each book has an optional `collection` (a name; unset = "Haven
  Badges", `HAVEN_COLLECTION` — TCG Haven's own books). The shelf shows one collection at a time,
  picked from a dropdown above it (`CollectionPicker` in BadgeLibrary — a native `<select>` laid
  over the title, so phones get their own picker), remembered per device in localStorage
  (`tcghaven-badge-collection`). Staff set it in the book editor (a text field suggesting the
  existing names). Always read it through `bookCollection()`; `badgeCollections()` lists them, Haven
  first. Meant for creators' books later ("PewDiePie Badges") — who can make or earn those isn't
  built yet.
- **Phones held upright** (`components/badges/PhoneBook.tsx`, 2026-10-29): a two-page spread made
  every pin tiny, so on `(max-width: 767px) and (orientation: portrait)` BadgeLibrary opens the book
  full screen (a portal over the app) one page at a time. The closed book flies from the shelf to
  fill the screen, its cover swings open on the spine while the camera glides with it, landing on
  the first (left) page. Next on a left page = the camera pans across the spread to the right page;
  next on a right page = the page turns over in 3D while the camera follows it onto the next left
  page (the same motion as the cover). Back reverses each; swipes work too; a chapter menu in the
  top bar jumps (the new page slides in). Close (✕) is opening backwards: the cover swings shut over
  the page you're on, then the closed book flies home into its spot (left empty while it's out —
  `Shelf away`). Timing: page turn 640ms, pan 420ms, cover 820ms. It's one "scene" — the spread as two screen-wide pages
  either side of the spine, with a translateX camera — and every motion's end state is laid out
  exactly as the motion finishes. Page turns (here and in BadgeBook) are two flat halves, not one 3D
  sheet: the front swings up to edge-on and hides, then the back swings down — iPhone/iPad Safari
  broke the sheet's hidden back face (black patches, pins blinking) when pages hold pin shadows and
  pinhole filters. Swipes turn as soon as they're clear (touchmove), not on lift. Every page is ONE
  element keyed by page number that only changes role (flat / under / front / back / ready — the
  next turn's pages are already drawn, out of sight); remounting pages mid-turn re-loaded their pin
  images and masks (pins blinking). The flight keeps the book's shape: a pure scale between the
  shelf and the middle of the screen, and only there grows to fill it / settles back (`grow`,
  `shrink`) — re-sizing in flight morphed the art (looked squished). The flight animates the real
  size (left/top/width/height) at the shelf book's aspect, never a scale, so the cover (art crop,
  title, earned pill) is drawn exactly like the shelf's the whole way. Desktop does the same
  (BadgeLibrary `Flyer` `at: shelf | mid | cover`; phases `grow` / `settle`), and both flights draw
  `BookThickness` (the shelf book's page block + shadow) under the cover until it opens.
  **Smooth turns on iPhone (2026-11-03)** — the turn used to stall and then snap. Four rules now:
  every page is its own layer at all times (`will-change: transform`) and a page out of sight waits
  edge-on at the spine, never `opacity: 0` (Safari doesn't draw a see-through layer ahead, so the
  landing page was drawn mid-turn); a motion settles on the `transitionend` of the element marked
  `data-end` (the timer is only a fallback — firing on time while the phone started late snapped
  the page); in-book motions start in the same frame (styles flushed, no two-frame wait); pages are
  memoized (`Half`, stable `pageProps`) so starting a turn redraws no pins. The page area has
  `touch-action: none` so iOS can't take a swipe as a scroll or back gesture.
  **Never run an endless paint animation over a moving page.** (The platinum highlight below is gone
  since 2026-11-15, along with `phonebook-live`; the lesson stands.) The (old) mastered pins' platinum
  highlight (`--plat-a` in a conic gradient) repaints its pin every frame; over a turning page iPhone
  Safari couldn't redraw in time and the pins blinked and swapped mid-turn. It now runs only on the
  phone book page on screen with the book still (`phonebook-page` / `phonebook-live`), pauses during
  desktop turns (`pinbook-turning`), and the shelf's bar shine pauses under the open phone book
  (`html.phonebook-open`).
  Page titles size to the page (`cqw`, `.pinbook-page` is a size container), shrinking for long names. A slight pull-back (scale ~0.93–0.95) during moves; the moving
  layers are `will-change: transform` (without it the pan stalled ~600ms re-drawing the pinhole SVG
  filters every frame). Uses `PinPage`/`PinholeFilter`/`buildPages` exported from BadgeBook.
- **3D inspect view** (`components/badges/PinInspector.tsx`, three.js — loaded only when a pin is
  clicked; `next/dynamic` from `BadgeBook`): click a pin or its hole in the book → full-screen viewer,
  drag to turn it over, scroll/pinch to zoom, slow auto-turn until you touch it (OrbitControls,
  RoomEnvironment reflections, ACES tone mapping). A badge's `model` (.glb/.gltf in /public) is shown
  when set (centred + scaled to fit); otherwise a **stand-in** built from the 2D art: bevelled gold
  body (the silhouette extruded), an enamel face textured with the SVG art (outer band metal, middle
  glossy enamel via a roughness/metalness map + bump), the star and ribbon (`PIN_STAR`/`PIN_RIBBON`)
  raised in relief, and a back with a brushed "TCG HAVEN" back stamp, post and clutch. Dev server
  only: the Dev panel's "Show all badges as earned" (localStorage, this device only). The camera is
  fitted to the pin (fills ~84% of the shorter side of the view, refitted on resize).
  In the book, an earned pin tilts toward the pointer with a moving glint (`.pinbook-glint`).
- **3D models from Meshy (the real pins, 2026-10-28)** — the relief below can't sculpt figures, so
  pins are made as models: art → Meshy image-to-3D (GLB + base colour/metal-rough/normal maps) →
  upload the raw .glb in the badge editor — the upload field compresses it in the browser first
  (`lib/pinOptimize.ts`: gltf-transform dedup/weld/prune, WebP textures via OffscreenCanvas,
  meshopt; same mesh; loaded on demand; Umbreon 31MB → 8MB). `next.config.js` strips the `node:`
  scheme on the client so gltf-transform's Node-only reader doesn't break the bundle. The CLI
  equivalent is `npm run optimize-pin -- in.glb out.glb` (gltf-transform: the exact mesh, no simplifying — the
  owner wants the Meshy mesh as generated — meshopt-compressed, WebP textures at 2048: Meshy's
  118MB/1.2M-triangle file → 20.4MB; the Storage rule caps uploads at 25MB) → upload as the badge's
  3D model → "Book picture from 3D model" in the badge editor (`pinSnapshot.ts`: a straight-on,
  transparent render of the assembled pin saved as `imageUrl`, so the book shows exactly that pin).
  The model is shown as-is: no displacement or extra normal map (those are only for the relief). `PinInspector` loads it with the meshopt decoder and
  `assemblePin()` (`components/badges/pinBacks.ts`) makes it a pin: Meshy's back is a mirror of the
  front and Meshy is NOT consistent about which side is the real one (Origins' faces −z,
  Umbreon's +z) — so the badge editor's "Front of the pin" (`ModelFront` in BadgesAdmin.tsx)
  renders both sides (`renderPinSides`), auto-picks the one matching the uploaded pin art
  (`guessFront`: cropped 48px greyscale correlation — the wrong side is the art's mirror image),
  lets staff click the other, and remakes the book picture from the choice (saved as
  `picture-*.png`; uploaded art is `art-*.png`, which is how the art is told apart). The choice is
  `modelFrontPositiveZ` (unset = −z). The model is turned to its front, cut through its middle with the back half flattened, and given a
  standard back — a brushed-gold plate cut to the pin's own silhouette (vertex splat → close → fill
  holes → `traceOutline`) with the TCG HAVEN stamp, plus the badge's `pinBack` hardware
  (`PIN_BACKS` in `lib/badges.ts`: post & clutch, two posts, magnet). Back plates are built facing −z
  with reversed winding and mirrored UVs (`backPlateGeometry()`) — rotating a front-facing shape
  180° mirrors it, which only looked right on symmetric pins. Plan: Creators make pins by prompt →
  image → Meshy API → preview/confirm → this same assembly.
- **Art → 3D relief, no mesh** (`components/badges/pinRelief.ts`): a badge with uploaded art (and no
  `model`) is built into a 3D pin from the image in the browser: cut-out (alpha, or flood-fill of a
  white background), outline traced (Moore-neighbour) and extruded into a bevelled gold body, a
  560×560 grid (320 on phones) displaced by the broad shape only, while the fine detail (filigree,
  fur, lettering) is a 1024px normal map — putting fine detail in the mesh made it spiky. The broad
  shape comes from the badge's **depth map** when it has one (`depthMapUrl`, uploaded in the admin;
  white = near): made from the art with a depth model (Depth Anything V2 — `transformers`
  `pipeline('depth-estimation', 'depth-anything/Depth-Anything-V2-Base-hf')` on the art over white,
  normalised inside the opaque area). Without one it's guessed from colour (gold raised, figures
  mid, scene recessed), which gives flat, even-height plateaus per colour — always add a depth map.
  Relief height: 0.03 with a depth map, 0.018 guessed, on a 0.047 body; eased to 0 at the outline.
  Maps read from colour: gold → metal (roughness from brightness), small saturated
  blobs touching gold → gems (very glossy, faint inner glow), pale cyan → emissive glow, the rest
  enamel. Fixes that matter: transparent PNG pixels get the edge colours bled into them (else hidden
  white leaks in as a pale rim), gold is "de-lit" toward a true gold tone (art with painted-in
  highlights otherwise reflects as white), pale bands at the outline count as gold (AI art paints
  the coin's side in perspective), light clear coat only. Limits: depth is guessed from colour, so
  faces/figures aren't truly sculpted — a depth map or a .glb gets past that.
- **Earned is for good:** never taken away — not when cards are sold, not when a badge gains cards.
  **A pin only ever looks Grayscale or Full**, by its tiers. There's no "growing" or "Mastered"
  any more (removed 2026-11-15 at the owner's request: the staff portal's "Growing badge" switch,
  `isMastered()`, the "✦ Mastered" / "N more to master it" lines, and before that the platinum
  rim and nameplate; glows, rays and flames were rejected earlier too — don't bring any of it back).
  Old badge docs may still hold `growing: true`; it's unread. Any badge can still have cards added.
- **Cover pictures:** a book can have `coverImage` (staff portal → edit book → "Cover image"): a
  picture of the cover on a plain light background, cut out in the browser (`lib/coverCutout.ts`:
  light colourless pixels connected to the border — backdrop and shadow — go transparent, then
  cropped, WebP). It replaces the plain leather on the shelf (`BookCover`) and is the open book's
  cover/rim (the leather stitching and gold corners are hidden — the picture has its own frame).
- **Chapters (2026-10-29):** a book is in ordered chapters — `BadgeSet.chapters` (e.g. Riftbound:
  "Overnumbers", "Alternative Arts"); a badge's `page` is its chapter (`chaptersOf()` = the book's
  list + any chapter a badge names that isn't listed). Each chapter starts on a fresh page and grows
  pages as it fills (6 a page), so adding a badge never reorders later chapters; an empty chapter
  still gets its titled page. Chapter tabs (`ChapterTabs`, `.pinbook-tab*`) run down the book's right
  edge (replacing the strap): numeral + name, the open one gilded and standing out (names hide on
  phones). Clicking one turns straight to it (a turn has a target spread, `to`); one already on the
  open spread just becomes the highlighted tab (`focus`) and its title glints.
  Staff portal: `components/admin/ChaptersBoard.tsx` — each chapter is a leather card with its pages
  as mini velvet pages of pins: rename inline, reorder, add/delete (only when empty), drag pins to
  reorder or move between chapters, click a pin to edit; the badge editor picks a chapter (or starts
  a new one, which joins the book's list).
- **HavenRelief** (`tools/havenrelief/`, 2026-10-28) — our own image → bas-relief tool, replacing
  paid ones (bas-relief.ai) and Meshy for flat-art pins: Depth Anything V2 Small (Apache-2.0) for
  layers + Marigold Normals v1.1 (Open-RAIL++) for detail, integrated and linearly scaled to 0..1
  — no compression, clipping, rims or smoothing (2026-10-29: all of that made pins look gummy).
  One command (`python havenrelief.py art.png`; README has Windows/Linux + NVIDIA setup —
  seconds on the owner's RTX 4090, ~1h on the Intel MacBook) writes `art.webp` (Pin art),
  `height.png` (Depth map) and `normal.png` (Normal map) for the badge editor. A badge with a
  depth map (and no `model`) is built by `buildRelief()` in "clean" mode: the height used as made
  (read at 2048, meshed at 1100², cut cleanly at the outline), the art's own colours, metal only
  in solid gold areas (`solidifyGold`), no invented detail. `normal.png` is Marigold's raw normals,
  applied as an **object-space** map that replaces the displaced mesh's normals — a tangent-space
  map of the same relief on top of the displaced mesh counted every slope twice (pillowy, molten).
  **Since 2026-11-14 the Studio saves its own maps instead (`relief.maps: 2`):** the normal map is
  the *sculpted* shape's (`shapeNormals()` in `lib/reliefStudio.ts`: slopes of the final height map
  at the saved depth, one-sided at the pin's edge) with only the AI normals' fine detail on top
  (`KitArrays.fine`: Marigold's x/y tilt minus an 8 px blur; Normal strength scales it, baked in —
  the viewer then applies strength 1). Marigold's map alone described the original picture, so
  steps, raises and softening changed the outline side-on but never the lighting. The depth map is
  16-bit (R high byte, G low, B = R; read exactly via `createImageBitmap` with no colour conversion
  — 8 bits was 256 heights, stair-stepped on gentle slopes). Badges saved before keep their 8-bit
  map and Marigold's normals until they're re-saved. The Studio previews the same normals live
  (rebuilt on every shape, depth or strength change) on a 1100² mesh — the collector's computer
  grid (it was 512, coarser than what got saved).
  `RELIEF_DEPTH` is 0.026 (the default; the Studio sets it per badge — 0.055 stood taller than the
  body). Steep walls (`setWalls()`) are plain gold lit by the mesh's real normal, since the head-on
  art and normals only smear down them; the relief's cut edge is snapped onto the smooth outline
  with a gold skirt down into the body (no see-through gap, no stair-steps). Since 2026-11-14 a
  real relief's body has no bevel (`addFlushBody()`): the skirt *is* the side, one straight wall
  from the face's edge to the back plate with smooth level normals — the bevel bulged past the
  face as a lip and its join with the skirt showed as a seam. The body's thickness is the Studio's
  Global → Backing → Depth (`ReliefSettings.backing`, moved by `setBacking()`: only the back
  moves); its default `DEFAULT_BACKING` 0.059 is the old bevelled body's, so saved badges keep
  their size. The wall's top edge is clean because the face's edge vertices read their height
  1.5–3.5 px in from the cut (on it, the height map is half art, half the empty 0 — the edge
  zigzagged pixel by pixel), and the art texture is opaque 3 px past its edge (the mesh does the
  cutting; the alpha test was nibbling the rim). (Rounding the edge over was tried 2026-11-14 and
  looked worse — don't.) Holes (the Hole finish, the art's own transparency) are built exactly
  like the outside (`cutHoles()`, on load — not in the saved build, so no re-save is needed): the
  face's mesh is cut at them, its edge pulled onto each hole's lightly smoothed loop, and the same
  skirt runs round them. The cap and back plate are shaped from the wall's own footprint
  (`rimLoops()`: the rim chained into loops, holes included), not the traced outline — that stuck
  out past the wall at corners and tips, a lip round the back; the hole map still cuts them per
  pixel too (`holeDiscard`) as a safety. The Studio keeps the pin hidden as it opens until it has
  its heights and holes (it used to show it flat, then hole-less, then right).
  Holes used to be cut from the face per pixel with a separate wall standing in each — wavy and
  jagged next to the smooth outside. The stand-in (no relief) keeps its bevelled body. Body gold stays
  shiny (roughness 0.3 + mirror clear coat); the studio environment is rendered at 1024px
  (`ENV_SIZE`, 512 on phones) because three.js's default 256 showed as staircase blocks in it.
  Run on a Windows PC: `.venv` built with Python 3.13 + cu124 torch + torchvision works.
  Never swap in Depth Anything V2 Base/Large: they're non-commercial.
- **HavenRelief analysis rework** (2026-11-08, tested on the Signature Mastery and Pokémon 151
  pins). Depth Anything V2 Small saw every pin tilted (the bottom nearer), barely saw raised
  lettering, and Segment Anything ViT-B left 40–55% of a pin with no piece — which the Studio then
  cut into diagonal depth-band wedges. Now: **pieces** = Segment Anything 2.1 Large (Apache-2.0,
  `transformers` 5) on the whole picture + 2×2 and 3×3 overlapping crops, de-duplicated, painted
  largest first; what it leaves is split by colour (Felzenszwalb, scikit-image), so every pixel has
  a piece. **Layers** = Marigold Depth v1.1 (Open-RAIL++, the normals' licence) at 768 (right
  layering) and 1536 (fine raised parts), combined piece by piece at half weight (`fuse_depth()` —
  full weight sank small raised figures). Normals unchanged. **Levels** are ranked by the change
  across each piece's own borders (depth + detail, solved together; `lib/reliefLevels.ts` and its
  Python twin `piece_heights()`), then spread by rank so all 8 levels get used. Reliefs saved
  before this keep the old median-depth rule (`levelRule: 'depth'`) so their per-piece level moves
  stay put; the Studio offers "Rank by borders instead". Rejected: Marigold at 1536 alone (tilted
  plate), a blur-based depth blend (halos round letters), k-means on raw heights (one tall group
  takes the top level). MoGe-2 (MIT) and Depth Anything 3 Mono-Large (Apache-2.0) are untested —
  they only install from GitHub. About 2½ min a pin at `high` on the 4090.
- **HavenRelief fal engine** (2026-12-17, now the default — `tools/havenrelief/fal_engine.py`). A
  bake-off on the 30th Anniversary Classic Collection pin (`tools/havenrelief/bakeoff/`, report
  https://claude.ai/artifact/8ht8KX3L1VVq3rBLh9qEVc) ran our analysis against every fal.ai model for
  heights, normals and pieces, each lit the same way and measured for how far it sits off the art.
  The kit is made the same way, with the same files (the Studio didn't change), from five calls run at once:
  **normals** = Nano Banana 3 dense perception `surface_normals` (crisp; 0.5 px off; its x axis
  points the other way, so it's flipped); **layers** = Hi3D image-to-relief (16-bit bas-relief,
  0.4 px off); **pieces** = Nano Banana 3 `instance_segmentation` (whole objects: the 3, each wave;
  ~3 px off, so each piece keeps its inside and regrows along the art's edges — a watershed —
  then the colour split fills the rest); **outline** = BiRefNet v2 for art on white, keeping a hole
  only where the art shows white through it; **material.png** = PATINA metalness (R) + roughness
  (G), not read by the Studio yet (meant for automatic finishes). ~$0.50 a pin (local GPU ~$0.08),
  ~2½ min (Hi3D sets the pace), no GPU or cold start. fal answers are cached in
  `tools/havenrelief/cache/fal/`. Watch: Nano Banana 3 is generative — two runs of the same pin gave
  234 and 451 pieces. Rejected: Meshy Relief ($0.80, 2 px off), MoGe-2/3 (non-commercial weights
  despite fal's badge), Iris-Z (soft), SAM 3.1 text prompts (missed most parts), Marigold V2 (gone
  from fal). The old white flood-fill `cutout()` cut the white "3" out of that pin (white strokes
  touching the border) — BiRefNet's outline fixes it. The old pipeline was then removed from the code
  (2026-12-17, the owner's call: no fallback). **Comparing (temporary):** Relief Studio → Analyze →
  "Compare new vs old pipeline" runs the art through both and puts a New / Old switch in the 3D view
  (piece edits reset on a switch; "Save relief" saves the kit shown). The old kit comes from the
  Modal app as deployed before the switch, via the PC's `server.py` (`/analyze?engine=old`, signing
  its own ticket from `.env.local`). Redeploying `modal_app.py` ends it; remove the switch then
  (`comparePipelines` / `showPipeline` in ReliefStudio.tsx, `ReliefPipeline`, `old_pipeline()`).
- **Relief Studio** (staff portal → Badges → edit badge → Relief Studio, 2026-10-29) —
  `components/admin/ReliefStudio.tsx` + `lib/reliefStudio.ts`. The AI runs **once per picture**
  on `tools/havenrelief/server.py` (`http://127.0.0.1:7861`, this PC's GPU for now —
  `NEXT_PUBLIC_HAVENRELIEF_URL` points it at a cloud GPU later), which returns a **kit**: art,
  depth layers, integrated detail, Marigold normals, and Segment Anything **pieces** (16-bit
  values split across two 8-bit channels; see havenrelief.py). The server caches every analysis
  on disk by the image's bytes (`cache/`, git-ignored) and frees GPU memory between models (with
  all three resident the card spilled into system RAM: 150s → 58s). **Staff pick the GPU**
  (2026-11-14): uploading pin art no longer analyzes by itself (it clears the old art's kit).
  Under the pin art, **Start Relief Studio On Local** (this computer's GPU, `server.py` on
  `127.0.0.1:7861` — from the live site, start it with `HAVENRELIEF_ORIGINS=https://www.tcghaven.org`)
  or **Generate Relief Studio On Cloud** (the Modal GPU Creators use — docs/creators.md "The 3D
  maker's GPU"; billed per pin) analyzes and saves the kit with the badge (`reliefKit`). Both go
  through `connectRelief()` (lib/reliefStudio.ts), which gets a ticket from `/api/relief/ticket`
  (staff pass `verifyCreatorRequest`) — the local server checks it only if it has the secret set.
  The Studio opened from the editor has the same two buttons (its empty state and "Re-analyze the
  art"). Creators never choose: always the cloud. The Studio then opens straight onto live
  controls — everything below runs in the browser, no AI re-run:
  - **Relief tab:** smooth (the default since 2026-11-14) / stepped, levels (2–24, default 16, each can be switched off; colours spread along one ramp), soften steps
    (default 15% since 2026-11-14), depth (default 4%), detail (default 100%), metal walls (was "Gold walls" — renamed 2026-11-14, they take the Global metal colour; default 0 = off: the art runs down every slope); per piece
    raise/lower, flatten, smooth edges. The "Flatten all pieces" slider was removed 2026-11-14:
    new reliefs get `flatDefault` 1 (every piece flat — the stepped look); saved ones keep theirs.
    Raise/lower reaches `LEVEL_REACH` (4) levels past the highest and below the lowest; the pin's
    height map stays 0..1, so `compose()` reports `scale` and the depth is multiplied by it
    (saved with the badge as `depthScale`, only when over 1). With several pieces selected,
    stepped raise/lower puts them all on the same level and moves them together. `scale` compares
    the pin's height range with the same pin with every piece clamped into the levels (a second
    `composeRaw` pass, only when a piece is outside), so other pieces keep their height. The Levels
    view paints pieces above the highest level white, below the lowest navy.
  - **Studio conveniences (2026-11-14):** camera buttons Front / Angle / Side / Back (keys 1–4);
    Undo / Redo buttons in the header; Esc steps back (leave a text box → clear the selection →
    close) and is ignored while saving or analysing, when the side panel is locked too; −/+ nudges
    on Raise / lower; "Select" on each level row and "Select pieces" on an open layer; an
    "Unsaved changes" line by Save; "Building the 3D pin…" while the pin is hidden as it opens.
    `depthScale` is never in the Studio's settings, draft or unsaved check — only added on save. Kits from before 2026-11-08 have gaps between Segment Anything objects; those are split
    into pieces here (`splitGaps`), so every area is selectable.
  - **Material tab:** Photoshop-style Layers (one per piece; thumbnail, rename, eye = hide its
    finish) + Material properties: a finish per layer — Auto, Regular, Gold, Gemstone (real light
    transmission), Holographic, Color Fresnel, Hole (cut through relief, body and back, one gold
    wall), Lenticular (named picture sets, each layer picks one, seamless crossfade driven by the
    whole pin's tilt), Pattern Foil (micro-ridges steered by Swirl/Perlin/Turbulence/Cracked
    Ice/Gem Facets/Sunburst noise + seed) — each with its own settings and Feather edges.
  - Selection: click; Ctrl/⌘-click adds; Shift-click ranges rows; **hold Tab to paint** pieces
    into the selection (Alt erases, scroll/[ ] resizes). Edits apply to every selected layer.
    Undo/redo: Ctrl+Z / Ctrl+X, Y, Shift+Z. H toggles the selection highlight.
  - **Finish map** (`finishMapUrl`, also read by the collector's 3D view): RGBA, R = finish id
    (0–15) + 16 × coverage (0–15, feathered edges), G/B = that finish's settings (some packed two
    per channel). Coverage rides in R, not alpha — a PNG's alpha gets premultiplied and scrambled
    the ids. Narrow unfinished slivers between same-finish pieces are closed (`closeSlivers`).
    Holes are cut by geometry only (a shader discard by this pixel map left a pixel staircase).
  - "Save relief to badge" bakes the full-size height + finish maps, uploads them with the kit,
    and **saves the badge** in the same click. Unsaved Studio work is kept per badge in
    localStorage (`tcghaven-relief-draft:{id}`), so a reload never loses it.
  - Storage: kits live in `badges/{id}/kit-{time}/` — `storage.rules` matches `{path=**}`.
  - **Saved build (2026-11-03)** — the slow part of building a relief pin (holes, outline, the
    face mesh cut to the pin with its edge snapped onto the outline, the band round each hole the
    height is carried into: ~5–8 s per open) depends only on the art, the finish map's Hole pixels
    and `holeSmooth` / `artHoles`. "Save relief to badge" works it out once
    (`pinRelief.ts bakeReliefBuild`, both grids: 1100 fine, 640 phones) and uploads it as
    `badges/{id}/build-{time}.bin` (gzipped typed arrays, ~0.7 MB) → `reliefBuildUrl` +
    `reliefBuildKey`. The 3D view loads it (`loadReliefBuild`, cached per session) only while the
    key (`lib/reliefBuild.ts reliefBuildKey`: version + art URL + finish URL + hole settings) still
    matches the badge; otherwise `cleanRelief` works it out live as before. The result is identical
    (checked point for point). Every badge was built once (2026-11-03); the one-off "Build 3D pins"
    button that did it was removed after. Changing any step in `reliefShape` / `reliefMesh` /
    `holeBand`? Bump `RELIEF_BUILD_VERSION` so old builds are ignored — each pin then builds live
    (slow) until it's re-saved in the Relief Studio (or bring back a bulk button: git `e9921aa`).
- **Pin Display (profile Badges tab, 2026-10-29; a 3D museum gallery since 2026-11-30)** —
  `components/badges/BadgeShowcase.tsx` + `PinGallery.tsx`: `PIN_DISPLAY_SPOTS` (6 — 4 on a free
  profile, 6 with Premium; 8 until 2026-11-30) spots the owner fills: click an empty spot → pick one of your earned pins;
  click a pin → swap / take off / view in 3D (visitors: view in 3D). Saved as `profiles/{uid}.pinDisplay`
  (badge ids, '' = empty; rules allow a list ≤ 6) via `updateProfileDetails`, shown at once and put back
  if the save fails. Only earned pins show, in their tier's look.
  - **The gallery** (`PinGallery.tsx`, three.js, lazy-loaded), shot like a film: a dark room, each pin
    floating over a black marble plinth (brass trim, engraved plaque: name + "Earned {Mon Year}") in its
    own real SpotLight (soft edge, falloff, a haze beam that fades in near the pin — kept low, a pool on
    the plinth: from straight above it blew out the pins' tops), a soft warm **key light from the right**
    (low, to the front: it rakes the relief and the foil catches it as the pins sway) with a faint fill
    from the left, a cool rim light for edge glints, a warm halo on the wall behind the back row, drifting dust, then post: a clamp pass
    (hot glints overflowed half-float → NaN → the bloom blacked the whole frame), soft bloom, vignette +
    film grain. Camera low (10°) and close: pins fill the frame, plinths crop at the bottom; the haze
    scales with the camera distance. Title card = HTML over the top-left corner. Rows on tall steps
    (back rows 1.5 higher). **No shadow maps** (8 shadow-casting spots + the relief's maps passed the
    GPU's 16 texture units) — a painted soft shadow under each pin instead. Pins = the inspect view's
    own (`pin3d.ts` `buildPinObject`), built one at a time front row first. **Only the spots that
    change are rebuilt** (2026-11-30): the room is rebuilt only when the layout changes; placing, taking
    off or moving a pin swaps just those plinths' content (`setSpots`), and a pin moving between spots
    keeps its built model. Built light (`buildPinObject(…, { light: true })`, 2026-11-30): the build's 640 mesh (not the
    1100 — a million vertices nobody sees at a plinth's distance) and a 1024 colour texture; every pin's pictures start downloading at
    once (`prefetchPin`), and a relief's own pictures load in parallel (also faster in the inspector). Textures are scaled down (1024,
    phones 512 — `shrinkTextures`, incl. the relief's shader-only maps via `group.userData.shaderTextures`),
    **clear-gem transmission off** (rendered pins black at random here, and costs a pass). They sway
    (face toward you), bob, and turn square + lift + light up on hover; lights fade up on first show.
    Owner's empty spots: a dim light, faint gold ring + floating "+"; a free display's Premium spots:
    dark, behind a velvet rope.
  - **Scenes** (2026-11-30): the room around the pins is swappable — the Haven Gallery, the Overgrown
    Conservatory, and scenes made in Blender as .glb. Everything in this section stays the same in every
    scene; the room, its lights and its motion change. `docs/pin-museum-scenes.md`.
  - **Opening** (2026-11-30): a "Lighting the gallery" loading screen (CSS spinner + progress bar, so it
    keeps moving while a pin builds) until every pin is built **and** on the GPU (`warm()`: shaders
    compiled, every texture `initTexture`d, one draw for the meshes); then the lights come up and the
    pins rise in one after another (1.4 s each, growing from nothing on a smootherstep ease in and out — no jump on the first frame — front row first). Before this, each pin popped
    in while the next one's build froze the page — every pop stuttered. A pin placed later is warmed
    the same way before it rises.
  - **Close-up** (2026-11-30): a click on a pin flies the camera in to it (1.15 s ease, the pin ~60% of
    the frame, `focus()`): the other spotlights dim, the pin turns slowly so the foil catches the key, the
    title fades; a bar shows its name, ‹ › (arrow keys) to step through the pins, View in 3D (the
    inspector) and, on your own profile, Change (the picker). A click anywhere, Back or Esc flies out.
    Empty and Premium spots still act straight away.
  - Clicks / hover / keyboard go through invisible buttons over each spot's projected box. Draws only
    on screen, pauses under the picker / inspector, still for reduce-motion, frees its GPU context.
  - Layout (`galleryLayout.ts`, kept apart so the profile doesn't load three.js early): 3 columns,
    2 under 560px; height from the rows. No WebGL → the flat parchment tiles (`PedestalPin`,
    `EmptyDisplaySpot`, globals.css `pedestal-*`).
  The tab's top-right switch "Pin Museum | Full Badges" (Full = the shelf of books). **Premium only**
  (2026-11-30, docs/premium-business.md): free profiles open on Full Badges; visitors get no switch.
- **Banner pins — REMOVED from profiles 2026-12-10** (the Owner didn't want badges across the top of
  profiles; ProfilePage no longer renders them, the Premium lists no longer offer them). The component
  and saved `profiles/{uid}.bannerPins` are left in place, unread — don't bring them back without asking.
  How it worked: `components/badges/BannerPins.tsx`: up to
  `BANNER_PIN_SPOTS` (3) earned pins pinned straight onto the profile banner, left of Settings, sized
  to fill the banner top to bottom (ProfilePage measures it; capped on phones so they clear the
  avatar). Same picker as the Pin Display (`PinPicker`, exported from BadgeShowcase.tsx). Saved as
  `profiles/{uid}.bannerPins` (rules allow a list ≤ 3; the field is never written at profile
  creation, so older rules can't block sign-up). Visitors see them only while the owner's Badges are
  public, since a pin's look needs their progress. The banner is `.haven-banner` (darker aged
  parchment) in globals.css. Each pin has a silhouette shadow (`.banner-pin-backing`), tilts toward
  the mouse with a glint like the pin book, and a visitor's click opens the 3D view. The picker
  (shared with the Pin Display) is in the same parchment look and has a name search.
- **Pin art** (`components/badges/BadgePin.tsx`): temporary SVG enamel pins (gold hexagon rim,
  enamel, emblem, ribbon) keyed by `art`; `PIN_SILHOUETTE` is the hole's shape.

### Report & block (2026-12-05 — App Store guideline 1.2)

Apple requires apps where people make profiles to let you **report** and **block** other users, to have
**terms** ruling out abuse (`/terms`, linked from sign-up, Settings and Premium), and staff who act on
reports within 24 hours.

- **Where:** the **⋯** next to the friend button on someone's profile (`ProfileMoreMenu` in
  `components/friends/ReportBlock.tsx`) — Report / Block / Unblock; and the ⋯ on a friend in the Friends
  popup → "Report or block".
- **A report is a support ticket** of kind `'report'` (`lib/support.ts`: `reportedUid`, `reportedUsername`,
  `reason` — photo / name / harassment / spam / other; any details in `message`). So staff are emailed at
  once (with "Act in Accounts" and the profile link), the reporter gets the "thank you" receipt with a
  ticket number and sees it under "Your tickets". The report dialog ticks "Also block" by default.
- **Staff:** Support tab → **Reports** filter (red pill). "View their profile" and "Act in Accounts"
  (`/admin/accounts?find=username` starts the search) → Ban / Remove photo & block. Mark done.
- **Blocking** (`lib/firebase/blocks.ts`): `users/{me}/blocked/{them}` `{ username, at }`, only the blocker
  can read it. Blocking deletes any friendship or request between the two; `firestore.rules` refuses a
  new friend request while either has blocked the other. The blocked person drops out of the blocker's
  lists and people search, and their profile shows "You blocked @…" (Unblock / Report) instead of their
  Haven. They aren't told. Deleting an account deletes its `blocked` folder.

### Accounts: titles, Creators, suspensions & bans (2026-11-09)

Every collector account is **Regular**, **Premium**, **Creator** or **Staff** (`lib/accountRoles.ts`),
plus two holds that never delete anything: a Creator can be **suspended**, and any account **banned**.
- **Stored** in `account_roles/{uid}` = `{ role, creatorSince?, formerCreator?, suspended?, banned?,
  updatedAt }` (no doc = Regular, in good standing). Any signed-in collector reads it (titles show
  on profiles); only staff write it. `account_roles/{uid}/history/*` (`{ at, by, byName, action:
  title|suspend|restore|ban|unban, from?, to?, note }`) is staff-only — notes can be about
  investigations.
- **Premium** comes free with Creator and Staff (`hasPremium()`); paid Premium isn't built yet.
- **The staff team's own accounts:** a collector account whose uid is on the staff team (the
  Owner's — their portal login is the same Google account) is always Staff, shown with its job
  title (`staffTitle`, e.g. "Owner" in gold — `titleLabel()` / `titleColor()`), and can't be changed
  or banned on Accounts (Team page instead). Staff side: `onTeam()` in accountRolesStaff.ts. The
  collector app can't read the staff list, so it knows only the Owner (`withOwner()`, by
  `NEXT_PUBLIC_ADMIN_UID`).
- **Staff portal → Accounts** (`components/admin/AccountsPage.tsx`, `/admin/accounts`, any staff
  member): search any account by name, @username or user id; two areas switched at the top —
  **Account Type** (Regular — paged, "Load more" — Premium, Creators, Staff) and **Bans and
  Suspensions** (Suspended creators, Banned). Each account is in exactly one list (`listOf()`);
  Suspended creators holds both Creators on hold and anyone whose Creator title was taken away
  (`formerCreator`) — to staff they're the same. Manage = title cards, Suspend / Restore Creator, Ban / Unban, a note
  (required to suspend, ban or take Creator away) and the history. Writes go through
  `changeAccount()` in `lib/firebase/accountRolesStaff.ts` (the staff session).
- **Creators:** `isCreator()` = Creator, not suspended, not banned. Rule for everything creators
  will make (communities, badge books, follows): show it only while `isCreator()` holds for its
  maker, so a suspended or former creator's work is hidden from them and their followers and comes
  back unchanged. `creatorSince` is kept for good.
- **Bans:** `BanGate` (`components/auth/BanGate.tsx`, in `ClientWrapper`) shows a full-screen
  "This account has been banned" with Sign out; `firestore.rules` `notBanned()` refuses their
  writes (profiles, usernames, shared Cardex/badges, friendships, `users/{uid}`) — deletes stay
  allowed so they can still delete the account. Their profile reads as "not found" to others.
- **Collector app:** `useAccountRole(uid)` (live). Creators — and staff (`canUseCreatorStudio()`) —
  get a **Creator** tab under a line in the desktop sidebar and a wand button in the phone top bar,
  both to `/creator` (`components/pages/CreatorPage.tsx` — the Creator Studio: their Creator Book
  and community; **`docs/creators.md`**; suspended / former creators see it paused). Profiles show the title beside the @username (your own always,
  someone else's unless Regular).
- Deleting an account leaves its `account_roles` doc (only staff can delete it).

### Profiles & what friends can see

`/profile` (`components/pages/ProfilePage.tsx`) is your profile — exactly what friends see — opened
from the sidebar's profile button (its own box; Sign out sits separately below it). You curate it:
a bio (≤160 chars) and `privacy` on `profiles/{uid}` — `cardex` and `badges`, each **Everyone** (`true`,
the default since 2026-10-28: any signed-in collector, friend or not) or **Friends** (`false`: only the
friends you've added and accepted — "Who can see it" in Settings → Profile Settings, `components/friends/PrivacySettings.tsx`, since 2026-11-24 — it was a box in your profile header). Until 2026-11-16 `false` meant
*no one*, not even friends. **The Portfolio is never shared** ("Only you") — there is
no shared copy of values, prices or purchase info anywhere. `/u/{username}` (`profilePath()`; the
profile's "Share profile" button copies it) — or `/profile/{uid}` as a fallback — shows someone else's
profile with only what they share (non-friends see name/bio and an Add button).

**Friends / Communities lists (2026-11-24).** A profile's "N Friends" / "N Communities" buttons open a
searchable list (`components/friends/PeopleListDialog.tsx`): communities from `useMyCommunities()`;
friends — yours live from FriendsProvider, anyone else's from `GET /api/friends/list?uid=` (the
server reads the friendships as the bot; they stay private in firestore.rules). Who may see someone's
friend list is their `privacy.friends` ("Friends list" in Who can see it): Everyone (`true`, the
default — also when the field is missing) or Friends. Each row has Add friend (or Friends / Requested),
and Add friend at the top opens the Friends popup's search of every collector. The rules allow the
`friends` key from 2026-11-24 — the app must not ship before those rules are deployed (a new profile
saves `privacy` with it).

Layout: header card (banner, avatar, name, bio — and on your own profile the compact "Friends can
see" switches on its right), then the **showcase**, framed in the parchment palette
(`.showcase-frame` / `.showcase-inner` in `globals.css`) with Cardex | Badges tabs. The profile is
**standalone** — it's for other people, so nothing on it links into app pages a visitor can't open.
The Cardex tab is a self-contained mini Cardex: card / set / game counts, game chips, a set picker,
cards best-first (yours by today's price; a friend's shared copy is stored most-valuable-first,
without prices) paged in place with "Show more", and a click opens the Cardex's own spin-around
`CardZoomOverlay` (exported from `CardexPage.tsx`) — with the card's market price (since 2026-11-14:
the shared catalog's price, looked up on open by `fetchCardPrice()` in `PriceAutoUpdater.tsx`, since
a friend's shared copy carries none; never what its owner paid). The grid itself shows no prices.
Badges is a "coming soon" preview.
A **Top cards | Full Cardex** switch sits at the top of the Cardex tab: Full Cardex renders the
real `CardexPage` inside the profile with a `viewer` prop — the profile owner's cards drive
ownership (owned in color, missing grey, per-set progress), and it's read-only: no page header,
no Personalized Collections, no Shift+Click/double-tap add or eBay ⌘-click, prices zeroed (so no
tooltip/zoom prices), view-only zoom, and it never touches the URL (no ?game=&set= deep links).

- **Shared Cardex:** `FriendsProvider` always keeps `shared_cardex/{uid}` =
  `{ cards: JSON }` in step with the inventory (debounced, skips unchanged writes) — only the fields
  ownership needs (`toSharedCards()`: apiId, set, number, quantity, foil, grade… no prices, purchase
  info or groups; since 2026-12-13 the *day* each card was added, `createdAt` cut to YYYY-MM-DD). **"New" tag:**
  a card added in the **last week** gets a parchment NEW tag hanging off its top-left corner — the
  one rule `lib/newCards.ts` (`isNewCard()` / `anyNewCard()`, `NEW_CARD_DAYS = 7`; was 10 days until
  later on 2026-12-13) and the one tag `components/NewCardTag.tsx`, used everywhere cards show: your
  Cardex and a friend's Full Cardex (`CardTile` / `InventoryCardTile` in CardexPage.tsx) and every
  Haven's Top cards (ProfilePage.tsx, plus a "New n" chip to show only those). Time-based, not "seen by
  you" — the Owner's call, so nothing is tracked per viewer. Cards with no `createdAt` (very old) are
  never New; a friend's copy gains the dates the next time they open the app. The tag must sit outside
  the tile's overflow-hidden box or its corner is clipped.
- **"New cards" dot** (2026-12-13): a small green dot on a friend's photo in the Friends lists
  (`FriendAvatar` — sidebar, popup, /friends; the sidebar puts dotted friends first) while they've
  added a card in the last week that's newer than your last visit to their Haven. No count. Their
  app keeps `profiles/{uid}.newestCard` (ms, FriendsProvider; allowed by firestore.rules, deployed 2026-12-13); your visits
  are private, `users/{uid}/private/havenVisits = { friendUid: ms }`. Just opening their Haven clears
  it (ProfilePage → `markHavenVisited`). Friends' profiles are read once a session, so a card they add
  while your app is open shows its dot after a reopen. Rules (`shared_cardex`, `shared_badges`): readable by the owner, by any signed-in user while
  the profile's setting is true (Everyone), and always by accepted friends (`isFriendOf`). Before
  2026-11-16 switching Cardex off deleted the copy and stopped updating it. One doc (~150 bytes/card, so the
  1MiB limit is ~6k distinct inventory rows — chunk it if someone gets close).
- The Filters summary bar (Floor / Games / Hidden · Edit) shows only on Portfolio pages
  (`FilterPanel.tsx`) — the filters don't affect anything else.
