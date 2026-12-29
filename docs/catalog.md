# Card catalog, staff portal & syncing

## How Card Data Works (The Big Picture)

There are **two completely separate data concerns**:

### 1. Card Catalog (Search & Display) — shared, admin-owned, Firestore-backed

All card names, images, set names, prices, and collector numbers live in **Firestore**, under `catalog/{game}/cards/{cardId}` — one document per card,
readable by anyone, writable only by the admin account (see `firestore.rules`). This is what
makes it a genuinely *shared* catalog: every user's copy of the app reads the same live data,
and an admin edit (hide a card, fix a name, add a missing card, register a whole new set)
applies to everyone immediately, no rebuild/redeploy required. See
[the Deep Dive](#card-catalog-system--deep-dive-firestore-backed) for the caching mechanics and
[Admin Catalog Page](#admin-catalog-page--architecture-caching--diagnostics) for the admin-facing page that
edits it.

When a collector types in the AddCardDialog search box, the app hits a Next.js server
route (`/api/cards/search`) which searches this Firestore-backed catalog (via an in-memory
cache, not a live Firestore read per keystroke) and returns matches. No external card-database
API call happens during a normal search.

`npm run download-cards` (`scripts/download-card-catalog.mjs`) is what keeps this catalog in
sync with each game's upstream sources (TCGplayer via tcgcsv, the pokemontcg GitHub data, lorcast,
the Riftbound gallery, apitcg, Scryfall — each game's case study in `docs/individualgames/` has the
detail) — it fetches fresh data and **writes it into Firestore**, never clobbering an admin edit
made since the last sync. It's for picking up new upstream cards/sets, not a prerequisite for the
catalog to work at all. Magic, Yu-Gi-Oh! and the six TCGplayer-engine games sync in their own daily
GitHub Actions jobs (`sync-mtg.yml`, `sync-yugioh.yml`, `sync-tcgplayer-games.yml`).

### 2. User Collection (Inventory)
When Alex adds a card, the card data is written to **Firestore** under
`users/{uid}/cards/{cardId}`. The Zustand store is updated immediately (optimistic UI),
and the Firestore write happens in the background. On next login, Firestore is read and
Zustand is populated.

The catalog and the user collection are connected only by the `apiId` field — the catalog's
unique card ID that gets stored on the Card object when a card is selected from search results.

---

---

## Card Catalog System — Deep Dive (Firestore-backed)

### Firestore collections

```
catalog/{game}/cards/{cardId}          — one doc per card, full schema (see per-game sections
                                          below). `hidden: boolean` controls visibility;
                                          `updatedAt` (serverTimestamp) drives both admin-edit-
                                          wins-over-resync logic and the delta-sync below.
catalog_snapshot/{game}/chunks/{0,1,…} — pre-sharded full-catalog snapshot, ~1500 cards/chunk
                                          (Firestore's 1MiB/doc limit), JSON-stringified in a
                                          `cards` field. What a cold app instance reads instead
                                          of scanning every card doc individually.
catalog_meta/{game}                    — { lastBulkSyncAt, editedDuringSync, brokenImageIds } —
                                          lastBulkSyncAt lets the sync know whether an admin edit
                                          happened since its last run, so it never clobbers one;
                                          editedDuringSync lists the cards staff edited while the
                                          last sync ran (left alone next sync too — only those);
                                          brokenImageIds is the image-health check's own bookkeeping
                                          (Image Health Check) — card ids whose imageUrl doesn't actually resolve,
                                          re-verified every sync.
```

`game` is any catalog key (`lib/types.ts` `CatalogKey`: every game in `ALL_GAMES`, plus `pokemon-jp`). Reads are public (`allow read: if true`);
writes require the admin UID (see `firestore.rules`).

### How reads work — `lib/api/catalog.ts`

`loadCatalog<T>(game)` is the shared entry point every real consumer goes through
(`lib/api/pokemon.ts`, `lorcana.ts`, `riftbound.ts` all call it under the hood via
`loadVisibleCatalog`, which is the same thing minus `hidden` cards). It keeps one **in-memory
cache per game, per Node.js server process** — the same "lives for the process lifetime" shape
the old static-JSON cache had, just fed from Firestore instead of a file:

1. **Cold cache** (first call, or after `invalidateCatalogCache()`): reads the full catalog from
   `catalog_snapshot/{game}/chunks/*` — cheap, a handful of doc reads instead of thousands.
2. **Warm cache, < 2 minutes old** (`STALE_MS`): served straight from memory, zero Firestore
   reads.
3. **Warm cache, ≥ 2 minutes old**: runs `pullDeltas()` — a single query for
   `catalog/{game}/cards where updatedAt > lastSyncAt` — and merges just the changed docs into
   the in-memory Map. This is why every catalog write (hide, edit, add, and the download
   script's own upserts) **must** stamp `updatedAt: serverTimestamp()` — a write that skips it
   is invisible to this delta mechanism forever, only fixable by a full cache invalidation.

**Compressed snapshot (2026-10-26) — `scripts/lib/snapshot-codec.mjs`.** A cold load used to
download the plain snapshot: 8.7MB/14 docs for Pokémon (12.9MB for Japanese), ~2–3s before the
first search on every new server instance. Every snapshot writer (`syncToFirestore()`,
`regenerateSnapshot()`) now also writes `catalog_snapshot/{game}_gz/chunks/{n}` = `{ gz: Bytes,
asOf, chunk, of }` — gzipped, without `updatedAt` (Pokémon: 0.92MB in 4 docs). `loadCatalog()`
reads that first (only when all chunks are from one write), then pulls cards with `updatedAt >
asOf`, so a snapshot that's behind still yields the current catalog; it falls back to the plain
format, which is still written for older deployments. Concurrent cold loads share one download
(`_loading`), and a warm-but-stale cache pulls deltas in the background (stale-while-revalidate)
instead of making a request wait. Add Card calls `GET /api/cards/search?warm=1` as it opens so a
cold instance loads the catalog + search index while the user types.
`scripts/backfill-compressed-snapshots.mjs` builds the compressed copies from the plain ones
(one-off; any sync also writes them). Tests: `npm run test:snapshot`.

**Pokémon set list:** `downloadPokemon()` saves the set list (GitHub's sets plus the ones built
from TCGplayer — `source: 'tcgplayer'`, `tcgplayerGroupId`, `kind` 'set' | 'special'; see
docs/individualgames/pokemon.md) to `catalog_meta/pokemon.sets`; `getPokemonSets()` reads
that first and only calls the live API if it's missing. That API failed 2 of 3 calls while this was
diagnosed, and its retry loop made a cold "Loading sets…" take ~9s.

`regenerateSnapshot(game)` rewrites `catalog_snapshot/{game}/chunks/*` from the current
`catalog/{game}/cards` collection and calls `invalidateCatalogCache(game)` — called after every
Admin Catalog write so a fresh app instance (or a stale one past the 2-minute window) sees the
change without a full resync.

### The cache-invalidation gotcha (client vs. server module instances)

**This bit is easy to get wrong and did in fact ship wrong once.** `regenerateSnapshot()` is
only ever called from Admin Catalog's client-side code (`AdminCatalogPage.tsx`, a `'use client'`
component) — meaning it executes in the **browser's** JS bundle, which has its own separate copy
of `lib/api/catalog.ts` (and therefore its own separate `_cache` module variable) from the copy
running in the Next.js **server** process that `/api/admin/catalog`, `/api/cards/search`,
`/api/cardex`, etc. actually read through. Calling `invalidateCatalogCache()` from the browser
only clears the browser's own unused copy — the server's cache, which is what matters, never
hears about it, and silently keeps serving pre-edit data until its own 2-minute staleness timer
happens to expire (and even then, only for cards whose write stamped `updatedAt`).

The fix (already applied): `regenerateSnapshot()` additionally does
`fetch('/api/admin/catalog/invalidate', { method: 'POST', body: { game } })` whenever
`typeof window !== 'undefined'` — a tiny server route (`app/api/admin/catalog/invalidate/route.ts`)
that calls `invalidateCatalogCache(game)` **in the server's own process**, which is what
actually needs to happen. If you ever add a new way to write to the catalog from client code,
route it through `regenerateSnapshot()` (or replicate this invalidate-fetch) rather than
inventing a new write path — otherwise the same silent-staleness bug reappears.

The exact same class of bug exists for `getSetsForGame()`'s `setsCache` in `lib/api/search.ts`
(a separate, never-expiring cache of the set picker's contents) — see
[Admin Catalog Page](#admin-catalog-page--architecture-caching--diagnostics)'s New Set section for how that one
gets invalidated (it's simpler, because that write path is server-side already).

---

---

## Admin Catalog Page — Architecture, Caching & Diagnostics

`/admin` (`components/pages/AdminCatalogPage.tsx`) is the UI for the shared, Firestore-backed
catalog described in [the Deep Dive](#card-catalog-system--deep-dive-firestore-backed). It is **the**
source of truth every user's search, inventory-add, and Cardex read from — not a personal
per-user thing (see [Personal Collections](#personal-collections-vs-the-admin-catalog) for the feature that
actually is per-user and easy to confuse this with). Gated by `isAdmin` (`user.uid ===
NEXT_PUBLIC_ADMIN_UID`, enforced for real by `firestore.rules`, not just hidden in the UI) —
anyone can browse the table read-only; only the admin sees the write controls.

### What it does

- **Hide / Unhide** (`toggleHideCard`) — flips `hidden` on a card's Firestore doc. Reversible,
  never deletes data. Hidden cards stay visible in this table (greyed out, "hidden" badge) but
  disappear from `loadVisibleCatalog()` — search, Cardex, everywhere else.
- **Edit** (`saveCardEdit`) — patches the catalog card's fields at once, no confirm gate. It does
  **not** change collectors' saved copies (only their owner may write them — firestore.rules; the
  old cascade is gone). To move copies onto another card, tick both and **Merge**
  (`lib/cardMerges.ts`: each collector's app moves its own copies).
- **No deletes** (2026-12-29). Catalog cards are never deleted — a collector who logged one would
  lose its price and picture. A card goes with **Hide**; a custom set with **Remove Set**, which takes
  it off the set lists (`DELETE /api/set-registry`, custom sets only; Needs Review cards placed in it
  go back to review) and then hides its cards. A duplicate goes with **Merge**.
- **Add Missing Card** (`AddCardForm`) — manually add a card the scrapers missed (or a fully
  custom one) to the currently-selected set. Supports an "Auto-fetch price & image" lookup
  (`POST /api/admin/catalog/lookup`) that does an *exact* number-match query against TCGCSV/
  lorcast/pokemontcg.io — this is a convenience prefill, not the diagnostic tool (see Raw Source
  Check below for why an exact-match lookup isn't enough to answer "is this card upstream at
  all?"). Accepts an optional `prefill` prop so other tools (Raw Source Check) can hand it a
  ready-made candidate.
- **New Set** (`NewSetForm`, `POST /api/set-registry`) — registers a brand new set in
  the registry (Firestore `registry/main`), for any game (Lorcana and Riftbound also need a
  `cardexGroup`; for the others a custom set lands in a custom/special Cardex group).
  Two real use cases: (a) a real upstream set the sync hasn't auto-detected/matched yet, or (b)
  a fully custom/curated set that will never come from any scraper. Either way it's created with
  `tcgcsvGroupId`/`lorcastId` left `null` and `source: "manual"`, so a future sync never mistakes
  it for something it should be overwriting or re-scraping — cards get added to it one at a time
  via "Add Missing Card" afterward. Requires picking an existing `cardexGroup` label from that
  game's `groupOrder` (see docs/search-prices-cardex.md, the Cardex) so the new set actually
  shows up in the Cardex set picker once it has cards.
  - **Cache gotcha, same shape as the one in the Deep Dive:** `getSetsForGame()` (`lib/api/search.ts`)
    caches the set picker's contents in a module-level `setsCache` that, unlike the catalog
    cache, **never expires on its own** — "only cache non-empty results so a transient API
    failure doesn't stick" means once populated it's permanent until server restart. The `POST
    /api/set-registry` route calls `invalidateSetsCache(game)` directly after writing — this one
    doesn't need the client-fetch dance the Deep Dive describes, because set creation is *already* a
    server-side round trip (unlike `regenerateSnapshot()`, which runs client-side).
  - Lorcana has its own extra wrinkle: `getLorcanaSets()` normally prefers the **live** lorcast
    `/sets` API over the registry, so a manually-created Lorcana set (which lorcast has never
    heard of) would never surface even with the registry correctly updated. Fixed by always
    merging in any `source: "manual"` registry sets that the live/fallback list doesn't already
    contain.
- **Check Raw Source** (`RawSourceCheckPanel`, `GET /api/admin/catalog/raw-source`) — Riftbound
  only, for now. Answers "is a card actually upstream and we're just silently skipping it?" by
  fetching the **raw** TCGCSV CSV and the **raw** official gallery (`playriftbound.com`)
  `__NEXT_DATA__` blob directly, then diffing each against the local catalog — deliberately
  independent of `download-card-catalog.mjs`'s own `tcgKey()`/`catalogKey()` matching logic, so
  a bug in that matching wouldn't hide the gap from this tool the way it hid it from the sync.
  Two independent diffs are shown:
  - **Gallery vs. local catalog**, matched by Riot's own card `id` (the catalog stores the
    gallery's `id` verbatim for gallery-sourced cards) — anything in the gallery with no
    matching local `id` is a card the scrape flow is missing entirely.
  - **TCGCSV rows vs. local catalog**, matched by collector number — **must** compare against
    both a card's bare `number` *and* the number+suffix embedded in its `publicCode`,
    not `number` alone. Alt Art/Overnumbered/Signature variants share their base card's bare
    `number` (the `a`/`*` suffix only ever lives in `publicCode` — see
    docs/individualgames/riftbound.md §3's variant table), while TCGCSV's
    `extNumber` column always carries that suffix (e.g. `"007a/298"`). Matching only against
    `number` produces a wall of false-positive "unmatched" Alt Art rows — this was caught and
    fixed the same session this tool was built; if you touch this matching logic again, test it
    against a set with Alt Art cards (e.g. Origins) before trusting the output.
  - Each finding has an "Add" button that opens Add Missing Card prefilled from the raw source
    entry (name/number/rarity/image — price is left for the admin to fill in, since the exact
    row that matched isn't surfaced through this button, only through the separate TCGCSV-only
    diff list).
  - Real example this tool caught on first use: Vendetta's TCGCSV feed has a priced
    "Zed - Master of Shadows (Signature)" row that doesn't exist under any name in the local
    catalog at all — a genuinely missing card the normal sync silently skipped.

- **Categories** (`components/admin/CatalogCategories.tsx`, `POST /api/set-registry/categories`
  — add / rename / delete (empty only) / reorder / assign) — Lorcana & Riftbound's Cardex
  categories = registry `groupOrder` + each set's `cardexGroup`. The set picker is grouped by them
  (Pokémon's by `series`), the set info bar has a Category select, and the Categories panel
  manages them. A rename updates every set in it. Riftbound's "Special" also holds the Cardex's
  inventory-only bucket (`buildGroups()` joins a group of that label), so renaming it splits them.
- **Whole-catalog Search** (`GET /api/admin/catalog/search?game=&q=`) — the search box at the top
  of `CatalogBrowser` that finds a card across every set for the active game at once (unlike the
  set-scoped table below it), capped at `MAX_RESULTS = 300` with a `truncated` flag the UI can
  check. Uses the same matching as every other search (`searchCatalog()` in
  `lib/api/cardSearch.ts`, see docs/search-prices-cardex.md) minus its "fewer words" fallback, and a
  collector number in the query narrows to that number instead of just ranking it first — no
  writes.

### Key files

- `components/pages/AdminCatalogPage.tsx` — the whole page: `SyncPanel` (Automated Sync), `CatalogBrowser`,
  `CardTable`, `AddCardForm`, `EditCardForm`, `NewSetForm`, `RawSourceCheckPanel`, `ImageUploadField`.
- `app/api/admin/catalog/route.ts` — `GET`, read-only listing (includes hidden cards, unlike
  every other catalog consumer — the admin table needs to show and un-hide them). No auth check
  of its own — browsing is harmless, this route never writes.
- `app/api/admin/catalog/search/route.ts` — the whole-catalog search above. Also unauthenticated
  (read-only), capped at 300 results.
- `app/api/admin/catalog/lookup/route.ts` — exact-match external price/image lookup, used by
  "Auto-fetch price & image" in Add Missing Card. Never writes anything, but does proxy live
  requests to TCGCSV/lorcast/pokemontcg.io/Scryfall on the caller's behalf, so it's admin-gated
  (`verifyAdminRequest()`, see below) to avoid becoming a free abuse vector against those quotas.
- `app/api/admin/catalog/invalidate/route.ts` — `POST { game }`, drops the **server's** catalog
  cache for a game. See the cache-invalidation gotcha in [the Deep Dive](#card-catalog-system--deep-dive-firestore-backed).
- `app/api/admin/catalog/raw-source/route.ts` — the Raw Source Check diff, Riftbound-only today.
- `app/api/set-registry/route.ts` — `GET` full registry (public, no auth); `PUT` a structured
  patch to one existing set entry (Settings "Needs Review" editor, itself gated behind `isAdmin`
  — see below); `POST` registers a brand new set entry (New Set form); `DELETE` removes one,
  restricted server-side to `source: "manual"` sets only (official/auto-detected sets would just
  reappear on the next sync). All four only ever touch the registry (Firestore `registry/main`),
  never TypeScript source.
- `lib/api/catalog.ts` — `loadCatalog`/`loadVisibleCatalog`/`regenerateSnapshot`/
  `invalidateCatalogCache`, plus `sortCatalogCards`. Search ranking itself lives in
  `lib/api/cardSearch.ts` (docs/search-prices-cardex.md).
- `lib/firebase/config.ts` — exports `ADMIN_UID` (from `NEXT_PUBLIC_ADMIN_UID`), used by both
  this page's `isAdmin` check and (independently, for real enforcement) `firestore.rules`.
- `lib/firebase/verifyAdminRequest.ts` / `lib/firebase/authFetch.ts` — the server-side check and
  client-side fetch wrapper behind every admin-only write route's real auth gate (see the next
  paragraph). Any route that writes shared/admin data — not just this page's own routes, but also
  every `sync/{game}` route (Automated Sync) — goes through these.

### Staff portal — `/admin` is its own app with its own sign-in

`/admin` is a separate **staff portal**, not a page of the collector app: `ClientWrapper.tsx` skips
the collector shell/session for `/admin/*`, and `app/admin/layout.tsx` renders `StaffPortal`
(`components/admin/`) — its own dark sidebar (Catalog `/admin`, Sync `/admin/sync`, Needs Review
`/admin/review`, Team `/admin/team`), sign-in screen, and gates.

- **Separate session.** `lib/firebase/staff.ts` runs a second Firebase app instance (`'staff'`)
  with its own `staffAuth`/`staffDb`/`staffStorage`, so a staff login never touches the collector
  session (Alex can be signed in to both in one browser). Every portal write goes through
  `staffDb`/`staffStorage` (AdminCatalogPage imports them as `db`/`storage`;
  `regenerateSnapshot(game, staffDb)`), and `adminFetch()` sends the **staff** session's token.
- **Team page (redone 2026-11-09):** member cards with a job title (`title`: Owner / Senior
  Developer / Developer / Junior Developer / Staff — `STAFF_TITLES`, a label only; the Owner sets it,
  only the Owner is "Owner"), joined date + who added them, and live status: each open portal
  writes `staff_presence/{uid}` = `{ lastSeen, page }` (StaffPortal `Presence`, every minute while in
  front and on each page change); "Online" = seen in the last 2.5 min, else "Last seen …". Stat tiles:
  members, in the portal now, haven't signed in yet.
- **Who's staff:** `staff/{uid}` docs `{ name, email, role: 'owner'|'staff', title, mustChangePassword }`.
  The Owner is `ADMIN_UID` in `lib/firebase/config.ts` (alexparks@tcghaven.org since 2026-11-21 —
  it was `NEXT_PUBLIC_ADMIN_UID`), also hardcoded in `firestore.rules`/`storage.rules` as the root
  of trust (never lockable-out; their record is created on first portal sign-in). **The sync bot
  is a different account** (`ADMIN_EMAIL`, alexparksbot@tcghaven.org — rules `isBot()`): its
  password lives in Vercel, GitHub and both computers, so it must never be the Owner. Only the
  Owner adds/removes staff (Team page). Adding someone creates a Firebase email/password login with
  a temporary password on a throwaway app instance (so the Owner's session is untouched); the
  employee must choose their own on first sign-in. Removing the `staff` doc revokes access
  everywhere at once. Employee staff logins are refused by the collector app's email sign-in.
- **Enforcement:** `firestore.rules` `isAdmin()` = Owner uid, the sync bot uid, or `isStaff()`
  (`exists(staff/{uid})`); `storage.rules` uses `firestore.exists()` for the same check.
  `verifyAdminRequest()` checks the caller's staff record via Firestore's REST API using the
  caller's own ID token (rules allow reading your own staff doc) — Owner uid always passes.
- Admin Catalog edits no longer cascade name/number/image into the editor's own inventory (the
  portal has no inventory), so the Inventory "catalog correction" banner is gone too. The collector
  app has no admin or sync UI at all anymore. There's no Settings page either (2026-10-27): Settings
  is a panel behind the ⚙️ on your profile banner (`components/friends/SettingsDialog.tsx` — three tabs
  since 2026-11-24: Account Settings (email, currency, notifications, Sign out), Cardex Settings (the
  Card animation: Full twists / 1 twist (the default) / No twist (fade in) — `cardSpin` on `users/{uid}/settings/preferences`)
  and Profile Settings (photo, name, @username)); `/settings` redirects to `/profile?settings=1`, which opens it. The
  old Riftbound "scan & fix numbers/foil/rarity" repair tool was removed with it.

### Auth model — `isAdmin` is UX, but every write route now checks the caller too

`isAdmin` (`user.uid === NEXT_PUBLIC_ADMIN_UID`) gates which controls the UI shows, and
`firestore.rules` is the real enforcement for any write this page makes with the client Firestore
SDK directly (hide/edit/add card, image upload) — this part was always correctly gated. What
wasn't, until a later audit pass caught it: every write that instead goes through a **Next.js API
route** (`set-registry`'s PUT/POST/DELETE, `admin/catalog/invalidate`, `admin/catalog/lookup`,
and every `sync/{game}` route) used to have no check of *who* was calling it — the route
itself signs in as the admin bot account (`ensureAdminAuth()`/`ensureSignedIn()`) purely so the
Firestore *write* is allowed, which is a completely different thing from verifying the *request*
came from the admin. Any anonymous caller who found one of these URLs could already trigger it.

**The fix:** every one of those routes' handlers now starts with
`const unauthorized = await verifyAdminRequest(request); if (unauthorized) return unauthorized`.
`verifyAdminRequest()` reads the caller's Firebase ID token from an `Authorization: Bearer <token>`
header and checks it against Firebase's Identity Toolkit REST API (`accounts:lookup`), rejecting
anyone whose uid isn't `ADMIN_UID` — no `firebase-admin` SDK/service account needed, matching this
codebase's existing "lightweight REST calls over a heavier server SDK" pattern
(`adminAuth.ts`). Every client-side call site that writes through one of these routes
(`AdminCatalogPage.tsx`, `SettingsPage.tsx`'s Needs Review editor, `regenerateSnapshot()` in
`catalog.ts`) uses `adminFetch()` instead of a plain `fetch()` to attach that token automatically.
Settings' "Needs Review" card is also now gated behind `isAdmin` itself — it used to be reachable
(and would attempt to write) for any signed-in user, not just the admin, even though the write
would previously have silently succeeded regardless.

---

---

### Text Key (styled keywords in card names)

The Catalog page's **Text Key** button (top right, `components/admin/TextKeys.tsx`) edits a list of
keywords — e.g. `(Nexus Promo)` → purple, slightly italic — stored in Firestore `registry/textKeys`
(`{ keys: [{ id, text, color, bold, italic }] }`, public read / staff write via the registry rules).
`lib/textKeys.ts` keeps one live listener per app session (cached in localStorage);
`components/CardName.tsx` renders a name with its keys styled. Use `<CardName name={…} />` instead of
`{card.name}` wherever a card's name is shown as text. Matching is case-insensitive and exact
(longest key first); until the doc is first saved, `DEFAULT_TEXT_KEYS` applies.

## Personal Collections (vs. the Admin Catalog)

`components/pages/PersonalCollectionsView.tsx` (a tab inside `/cardex`, backed by
`lib/firebase/collections.ts`) is **easy to confuse with the Admin Catalog and is a
fundamentally different feature** — worth stating plainly since a past conversation conflated
them before landing on the right design:

| | Admin Catalog | Personal Collections |
|---|---|---|
| Scope | Shared — every user reads the same data | Private — `users/{uid}/collections/{id}`, one user's own |
| Who can write | Admin only (`isAdmin`, enforced by `firestore.rules`) | Any signed-in user, their own collections only |
| What it holds | Real catalog card **documents** (name, image, price, `hidden`, etc.) | A named list of **references** to existing catalog card ids — no new card data, just curation |
| Can it add a brand-new, never-cataloged card? | Yes — that's the whole point of "Add Missing Card" / "New Set" | No — `AddCardToCollectionModal` only searches the existing catalog via `/api/cards/search` |
| Purpose | Be the ground truth the rest of the app (search, Cardex, inventory) reads from | Let a user build their own themed want-list/grouping ("Fury Runes", an alt-art wishlist, a champion's cards across every set) and track completion against their own inventory, Cardex-style |

If a request is "I want to track a themed group of cards I already own or want" → Personal
Collections. If a request is "the catalog is missing/wrong about a real card, or I want a whole
new *set* other users would see too" → Admin Catalog.

**Currently limited to Lorcana and Riftbound only** — `PersonalCollection['game']` is typed
`Extract<Game, 'lorcana' | 'riftbound'>`, and the game picker/create form hardcode the same two.
Pokémon/One Piece/MTG were all added to the rest of the app after this feature was built and
never got a Personal Collections equivalent; there's no technical blocker to adding the other
three games, just work not yet done.

**Foil-aware identity:** a `PersonalCollectionCard` carries its own `isFoil` field, because
Riftbound search can return two rows sharing the same catalog `id` (a non-foil and a foil
listing, when a card is priced both ways) — every place a collection card needs a stable identity
(the "already added" dedup check in the Add Card modal, drag-to-reorder, removal) keys on a
composite `${id}::${isFoil ? 'foil' : 'normal'}` (`cardKey()` in `PersonalCollectionsView.tsx`),
not the bare catalog id, so adding one variant doesn't collapse onto — or permanently block
re-adding — the other.

---

---

## Automated Sync — Admin Catalog

`/admin` has a **"Sync Card Data"** panel (admin-gated, same as the rest of the page) with one
button per game — Pokémon, Lorcana, Riftbound, One Piece, Magic: The Gathering, Yu-Gi-Oh! (its daily job, `sync-yugioh.yml`, runs the same sync from the CLI), Star Wars: Unlimited, Gundam, Flesh and Blood, Digimon, Palworld, Cyberpunk (one daily job for the six, `sync-tcgplayer-games.yml`). Each is a plain, synchronous `POST` to its own API
route that runs the download/diff/registry-update logic directly against Firestore and returns a
JSON result when done; there's no build, no server restart, and no local file writes, so this
works identically whether you're on `npm run dev`, `npm run start`, or the deployed Vercel app.
Each game's case study (`docs/individualgames/{game}.md` §8) has its sync, guards and how to add a
set by hand.

### What it does, per game

1. **Download** — calls the matching function in `scripts/lib/catalog-sync.mjs` (the same module
   `npm run download-cards` uses) to re-scrape that one game's catalog and sync it into Firestore.
2. **Diff** (Lorcana/Riftbound only) — compares the fresh catalog's distinct `setName` values
   against the registry (`registry/main` in Firestore) to find genuinely new sets.
3. **Riftbound group matching** — for any new (or previously unmatched) Riftbound set, fetches
   `https://tcgcsv.com/tcgplayer/89/groups` and fuzzy-matches the set name against it using
   `scripts/lib/text-norm.mjs`'s `matchSetName()` (exact match, or prefix-stripped/substring
   match, or a high-confidence Levenshtein fallback). Only confident matches are accepted —
   anything uncertain is left unmatched for manual review instead of guessing. If a match is
   found, the game re-downloads once more so that set's prices get merged in.
4. **Registry update** — appends new sets with conservative defaults (`needsReview: true`,
   Lorcana `cardexGroup: "Special Sets"`, Riftbound `cardexGroup: "Main Sets"`) and saves the
   updated registry back to Firestore.

**Pokémon** has no registry involvement (steps 2–4 don't apply): the sync writes its own set list to
`catalog_meta/pokemon.sets` (docs/individualgames/pokemon.md §8). It reads every TCGplayer group
and the whole existing catalog, so the button can outrun a Vercel function limit;
`npm run download-cards -- --only pokemon` locally is the reliable way.

**One Piece** does steps 1–2 (download + diff) but skips step 3 entirely — there's no group
matching to do, since every One Piece card is one TCGplayer product, linked once by `tcgProductId`
(rule 35, docs/individualgames/onepiece.md). `runOnePieceSync()` backfills the
registry with `{ setName, code, releaseDate: null, cardCount, source: 'auto-detected' }` for any
newly-discovered `setName`, with no `needsReview` flag. Its promos go through Needs Review like
Pokémon's.

**Yu-Gi-Oh! and the TCGplayer engine's games** (SWU, Gundam, Flesh and Blood, Digimon, Palworld,
Cyberpunk — 2026-12-28) go through Needs Review too: `reviewPromoSets()` in catalog-sync.mjs sends
the cards of every promo-type set (`setTypeOf(groupName) === 'promo'`) through
`reviewTcgplayerPromos()`, stored in `registry/{game}-review` (`META_REVIEW_GAMES` in catalog-sync.mjs
and lib/api/review.ts — keep the two in step). Regular sets still go straight in. The first run
records every promo already in the catalog as accepted (the `baseline`), so only promos new after
that wait for staff. Their review moves a card between TCGplayer's own sets (catalog_meta/{game}),
grouped by Cardex group; it can't make a new set (no registry side). The Needs Review page shows one
game at a time from its tabs, each with its waiting count. Not yet: Magic and My Little Pony (their
cards aren't TCGplayer products, so a placement needs a card id instead of a product id).

**Review IDs** (2026-12-29): every review and card has an ID staff quote to the NRR Agent —
`YGO-0007` (a game's 7th review, linear, oldest first) and `YGO-0007-12` (its 12th card). Numbered
by GET /api/set-registry/placements the first time a sync's cards are read, saved on the placement
(`reviewNo` / `cardNo` / `numberedAt`), never reused (`lib/reviewIds.ts`, `npm run test:review-ids`).
Looked up with `npm run review -- <ID>`; the research brief is docs/needs-review-research.md.

**Set clean-up tools** (Admin Catalog, One Piece / Lorcana / Riftbound — 2026-12-29): **Merge into…**
moves every card of the open set into another set — each a hand override the syncs keep (`setPatch`,
rule 43; a Needs Review card through its review record) — then removes the emptied set from the
registry. An amber notice lists **empty sets** (registry sets with no card under their name, hidden
ones included — they're also left out of the set picker) with a Remove button; each is re-checked
against Firestore before it goes (`lib/api/emptySets.ts`, `GET/POST /api/set-registry/empty`).
**Tick and move** — each card row has a tick box; ticked cards (kept across searches and sets) move
together into any set from the violet bar, the same way as Merge into… (`moveCardsInto()`); hidden
cards never move. **Merge two cards** works in **every game**: tick both, pick the one to keep
(`lib/cardMerges.ts`, docs/user-data.md "Merged catalog cards"). Outside Riftbound the synced card
must be the one kept — a hand-added card can't take over its live price. The
Categories panel can give a **lorcast-only Lorcana set** (Challenge Promo, Lorcana Challenge Year 3 —
no registry entry) a category: `assign` adds its registry entry (`source: 'lorcast'`). Lorcana's
"D23, Cruise & Special" bucket always joins "Promos & Other", so a category added later doesn't take
it. Used 2026-12-29 to gather Lorcana's Challenge seasons under one **Lorcana Challenge** category —
one set per season (C1 = Challenge Promo, C2 = Lorcana Challenge Year 3, C3 = Year 4), never one big
set (their numbers restart each season).

**Lorcana: Sort promos** (Admin Catalog → Lorcana, 2026-12-29 — `lib/api/lorcanaPromoSort.ts`,
`GET/POST /api/admin/catalog/lorcana-promos`). TCGplayer files every Lorcana promo under one group,
"Disney Lorcana Promo Cards"; lorcast lists the real series, but the sync keeps TCGplayer's copy, so
lorcast's series sets were empty. The button shows a plan, then applies it: a promo lorcast lists in
exactly one series (same name + number) moves there — Promo Set 1–4, Challenge Promo, Lorcana
Challenge Year 3, EPCOT Festival of the Arts, Curator's Collection; Challenge prizes lorcast doesn't
list go by a researched hand list (`HAND`: C1 extras, Year 3's twins, all of Year 4 = C3); the rest
stay in the catch-all, shown in the Cardex as **Other Promos**. Duplicate sets fold into their twin
(`FOLD`). Categories end as Booster Sets (every numbered set) · Special Sets · Lorcana Challenge ·
Promos & Other. TCGplayer cards move through their Needs Review record (accepted), lorcast cards as
hand overrides; a card whose twin is already in the target stays put. Run it again after new promos
sync — it only moves what isn't sorted yet; add the next Challenge season's prizes to `HAND`.
Lorcana's set list leaves out sets with no cards (lorcast's empty PD1, RPH…) unless staff made them.

**MTG** has no registry involvement at all either, exactly like Pokémon (its set list comes live
from `api.scryfall.com/sets`). It's by far the biggest sync (~102k printings) and runs daily in its
own GitHub Actions job, `.github/workflows/sync-mtg.yml` (09:00 UTC, `npm run download-cards --
--only mtg`), not in the twice-daily cron; the button runs the same sync on demand. See
docs/individualgames/mtg.md §8.

### Price-stall alarm (2026-12-06)

`lib/priceAlarm.ts`, run once a day at 23:30 UTC by Vercel Cron (`/api/cron/price-alarm`, after the
evening syncs). It runs the same check as Portfolio's "update failed" line (`loadPriceStatus()` in
`lib/api/priceStatus.ts`: the last attempt failed, or no successful sync for ~27 h — 50 h for the
once-a-day games) over **every** game, and emails support@ (Resend, `sendTeamAlertEmail()`) naming
each stalled game, when it last updated and its last error. It repeats daily while anything is
behind, then sends one "updating again" email. Its memory: `sync_status/price-alarm { failing, at }`
(written only after the email went, so a lost email is retried the next day). Without
`RESEND_API_KEY` it still runs and reports in its JSON response, but sends nothing.

### New-Rarity Detection & Image Health Check

Every sync (all 5 games, regardless of whether that game has a registry) also does two more
things, surfaced in the Sync panel's result and persisted in `sync_status/{game}` so they're
visible even from the "last known status" view, not just right after clicking Sync:

- **New rarity detection** (`findNewRarities()`, `lib/api/syncHealth.ts`) — diffs the sync's
  distinct `rarity` values against `CARDEX_RARITY_ORDER` (`lib/api/catalog.ts`). The Cardex's
  per-game rarity toggle (docs/search-prices-cardex.md) already derives its button
  list dynamically, so a brand-new rarity value works as a toggle immediately with zero code
  changes — this check exists purely to tell the admin "hey, go add a color/label for it" rather
  than leaving it a flat-gray, un-relabeled pill forever. This is exactly the kind of gap that
  already bit One Piece's `TR`/`P`/`PR` and Pokémon's RGB Mew cards before anyone happened to
  notice by eye — now a sync itself says so.
- **Image health check** — `syncToFirestore()` (`scripts/lib/catalog-sync.mjs`) HEAD-checks every
  card's `imageUrl` and tracks ids whose image doesn't actually resolve in
  `catalog_meta/{game}.brokenImageIds`. The real bug that motivated this: Riftbound's Vendetta Alt
  Rune cards synced with a completely well-formed `tcgplayer-cdn.tcgplayer.com` URL that 403'd
  (TCGPlayer hadn't uploaded that specific product's photo yet) — nothing about the synced *data*
  looked wrong, only an actual HTTP check catches it. To keep this cheap, the **ongoing per-sync
  check only re-verifies two bounded sets**: cards that are brand-new this run, and cards already
  in `brokenImageIds` from a previous run — never the whole catalog on every sync. A previously-
  broken card whose photo TCGPlayer/the source has since uploaded gets detected and dropped from
  the list automatically, reported as `newlyFixedImages`; a newly-broken one is `newlyBrokenImages`.
  Because the ongoing check is bounded to new + already-flagged cards, it has **nothing to catch
  for a card that was already broken before this feature shipped** — that's what
  `npm run check-images -- <game>|all` (`scripts/check-image-health.mjs`) is for: a full one-time
  (or occasional re-run) scan of every card in a game's catalog, seeding `brokenImageIds` with a
  real baseline. Run once per game when this feature is new, or any time you suspect a broader
  problem than the ongoing check would catch; the ongoing per-sync check keeps it current after
  that with no further manual scans needed. `SyncStatus` (`lib/api/syncStatus.ts`) carries
  `newRarities`/`totalBrokenImages`/`newlyBrokenImages`/`newlyFixedImages` alongside the existing
  `newSets`/`setCount` — like `newSets`, these are only meaningful on a successful run;
  `recordSyncStatus()` merges rather than replaces (see quirk #25), so a failed run's write
  leaves an earlier run's counts sitting in the doc, which is why the Sync panel only ever
  displays them next to `last.ok`.
- **Pokémon and MTG's `newSets`** — both lack a registry to diff against (their set lists come
  live from `api.pokemontcg.io`/`api.scryfall.com`), so unlike Lorcana/Riftbound/One Piece they
  never had a "new sets found" signal at all before this. `syncToFirestore()` now computes this
  generically for every game (pre-sync vs. post-sync distinct `setName`s, no extra Firestore read
  — it already has the pre-sync collection in memory for its own admin-edit-wins diffing) and
  returns it as `newSetNames`; Pokémon/MTG's `sync.ts` wire this straight into their `newSets`
  response field, while Lorcana/Riftbound/One Piece keep using their own registry-based `newNames`
  (the one that actually drives registering the set, not just reporting it) since that's a
  materially different, more authoritative signal for those three.

### Key files

- **Firestore `registry/main`** — the single source of truth this whole feature reads/writes
  (formerly `data/set-registry.json`, migrated because a Vercel serverless function can't durably
  write to a git-tracked file). Replaced the hardcoded `LORCANA_GROUPS`/`RIFTBOUND_GROUPS`/
  `LORCANA_KNOWN`/`RIFTBOUND_KNOWN` (`CardexPage.tsx`), `BOOSTER_SETS` (the since-removed Pack Analysis route),
  `RIFTBOUND_SETS` (`lib/api/riftbound.ts`), and `LORCANA_SETS_FALLBACK` (`lib/api/lorcana.ts`).
- `lib/api/registry.ts` — `loadSetRegistry`/`updateSetRegistry`/`invalidateRegistryCache` plus the
  per-game `getXRegistrySets` readers, all async now (a Firestore read
  isn't free the way a local fs read was) with a short in-process staleness cache, mirroring
  `lib/api/catalog.ts`'s shape just without the chunked-snapshot machinery (this doc is tiny).
  Every write goes through `updateSetRegistry(change)` — a transaction on the latest doc (quirk 33).
- `scripts/lib/catalog-sync.mjs` — the actual per-game scraping + Firestore-sync logic
  (`downloadPokemon`/`downloadLorcana`/`downloadRiftbound`/`downloadOnePiece`/`downloadMTG`/
  `syncToFirestore`/`ensureSignedIn`), shared verbatim by `scripts/download-card-catalog.mjs`
  (the CLI entry point, which skips `downloadMTG` unless run with `--include-mtg` — see "MTG
  Integration.md") and `app/api/sync/{pokemon,lorcana,riftbound,onepiece,mtg}/route.ts`.
  Deliberately plain ESM, not TypeScript, so a bare `node` process can still run it directly — it
  does its own Firebase init/sign-in rather than importing `lib/firebase/config.ts` (same
  "duplicated on purpose across the runtime boundary" reasoning as
  `app/api/admin/catalog/lookup/route.ts`'s CSV parser).
- `lib/firebase/adminAuth.ts` — `ensureAdminAuth()`, a small helper the plain `set-registry`
  route (writes that don't need the scraping module) signs in with before writing; the sync
  routes instead call `catalog-sync.mjs`'s own `ensureSignedIn()`, which authenticates the same
  underlying Firebase Auth singleton (both resolve to the same app instance within one process —
  see that file's header comment) so either path leaves the process equally signed in.
- `app/api/sync/{pokemon,lorcana,riftbound,onepiece,mtg}/route.ts` — one route per game, `export
  const maxDuration` set generously (see Vercel's function-timeout docs for what your plan
  allows). Each returns `{ ok, setCount, newSets?, groupMatches? }` directly — no polling, no
  status file.
- `app/api/set-registry/route.ts` — `GET` returns the full registry; `PUT` does a structured
  patch of one set entry (used by the "Needs Review" editor, still on the Settings page); `POST`
  registers a brand new set (Admin Catalog "New Set"). All three read/write the Firestore doc via
  `lib/api/registry.ts`, never touch TypeScript source.

### Guardrails

- The Riftbound group-matching threshold is deliberately conservative (≥90% similarity with a
  confidence margin over the next-best candidate) — an unmatched set is left for manual review
  rather than risking a silently-wrong price feed.
- A confident name match that nonetheless yields zero priced cards after the repricing pass gets
  flagged `needsReview` anyway, as a second safety net against a coincidentally-plausible but wrong
  group ID.
- `syncToFirestore()`'s existing admin-edit-wins-over-resync protection (see [the Deep Dive](#card-catalog-system--deep-dive-firestore-backed))
  is the only safety net now — there's no more pre-sync backup snapshot (`data/backups/<runId>/`
  doesn't exist anymore; it only made sense next to a local-file registry and local catalog JSON,
  both gone). Nothing is ever deleted by a sync, same as before, just no separate backup copy.

## Sync safety (2026-11-25 review)

- **A failed source never zeroes prices.** Riftbound: a set whose TCGplayer CSV fails is listed in
  `keepIds` and `syncToFirestore()` leaves its existing cards untouched (prices, rarity fixes,
  Ultimate, product id); if every group fails nothing is touched. Pokémon: while a group or a GitHub
  set file fails, cards it would price are left as they are and its products aren't turned into new
  `tcg-` cards (`report.stalePriceCards` / `heldBackProducts`).
- **Pokémon `tcg-` / Japanese `jp-` cards keep their last price** when a product has none today
  (`keepLastPrices()` at the write), like every other game.
- **PriceCharting:** an unreadable `graded_prices` doc means "no PriceCharting this run" (cards priced
  from it keep their price and citation); a day PriceCharting has no price keeps the last one with its
  `pcUrl`. An unreadable `graded_links` doc stops the PriceCharting job instead of running without
  staff links and blocks.
- **Staff edits during a sync:** the sync notes the time before reading the catalog and, before
  writing the snapshot, re-reads every card changed since (`catchUpSince()`), so the snapshot holds
  them and edits the sync didn't write keep admin-edit-wins protection.
- **Price history writes:** a failed batch (a month doc over 1 MiB) is retried doc by doc — only the
  doc that fails is skipped.
- **Lorcana cards Lorcast doesn't price** (no price, no TCGplayer id — the Illumineer's Quest cards) are
  linked to the TCGplayer product with the same name and number when exactly one matches, and priced
  live from it. TCGplayer's own group of them stays as staff accepted it in Needs Review (a second
  "Illumineer's Quest: The Great Hunny Rescue" set — a known duplicate, left for the Owner to decide).
- **Warm server caches** reload the snapshot every 6 hours (`RELOAD_MS`, lib/api/catalog.ts), so a
  deleted card drops out within 6 hours on every instance.

## Rarity overrides (2026-11-24)

A new set's cards are grouped by the rarity its sync reports (the Cardex's rarity bubbles). Staff fix
mistakes in Admin Catalog, and the fix survives every sync:
- **Per card:** the table's Rarity cell is a dropdown of the list's rarities. Picking one writes
  `rarity` (what everything shows and groups by), `rarityOverride` (the choice) and `rarityAuto` (what
  the sync reports). A ✋ marks it; picking the sync's own rarity — "(automatic)" — clears the override
  (`rarityPatch()`).
- **Per set — "Rarity groups"** on the set's line (`components/admin/RarityGroups.tsx`): rename a
  group (all its cards move to the new name), delete one (its cards move to a group you choose), or
  add an empty one to move cards into (kept only once a card is in it).
- **Syncs:** `syncToFirestore()` runs `applyRarityOverride()` (`scripts/lib/rarity-override.mjs`, tests:
  `npm run test:rarity`) on every existing card at the write: the override stays as `rarity`, the
  sync's latest goes to `rarityAuto`. Matching (TCGplayer keys, Signature stubs, Overnumbered numbers)
  all runs earlier on the source's own rarity, so an override never changes which product a card is.
- **Bubble order:** ↑ / ↓ in Rarity groups save the set's order to `catalog_meta/{game}_rarities`
  `{ order: { [setName]: rarity[] } }` (`lib/rarityOrder.ts`); Admin Catalog's bubbles and the Cardex's
  rarity bubbles follow it (`sortRarities()`), anything it doesn't list falls back to
  `CARDEX_RARITY_ORDER`. The Cardex's set API is cached 2 minutes at the CDN (was 10), so a staff fix
  shows about as fast as the catalog cache picks it up.
- **The set, too:** Edit card → Set is a lasting move the same way (`setOverride` / `setAuto`,
  `setPatch()` / `applySetOverride()`); the card's id never changes. First use (2026-11-24): Riot's
  gallery files Unleashed's Nexus Night "c" runes as Spiritforged (SFD-R01c…R06c) while TCGplayer
  lists them only under Unleashed (and prices them there) — all six moved to Unleashed.
- A renamed special rarity (Overnumbered, Star = Overnumbered Signature, Alt Art, Ultimate) loses that
  rarity's Cardex look (badges, glow); a brand-new name sorts mid-list (`CARDEX_RARITY_ORDER` default).

## Stagnant prices (2026-11-23, live pickup 2026-11-24)

A **stagnant** card is one whose price nothing updates on its own — a staff-only label, never shown
to collectors. The rule (`scripts/lib/stagnant.mjs` `stagnantReason()`, `npm run test:stagnant`):

| reason | meaning |
|---|---|
| `hand-added` | `source: 'manual'`, not linked to a TCGplayer product — no sync prices it (even when it has a price) |
| `manual` | `priceSource: 'manual'` — priced by hand because nothing live has a price; re-check now and then |
| `no-price` | no price from its sync and no TCGplayer product (`productIdOf()`) |
| `unsold` | linked to a TCGplayer product with no market price (since 2026-12-14) — PriceCharting's ungraded price fills in where it has one; staff can price the rest. Before, these ~7,000 cards (Japanese Pokémon 3,392, Flesh and Blood 1,625, Yu-Gi-Oh! 762 …) counted as live and never got a price |

Not stagnant (live): hidden cards, cards a sync prices (Cardmarket / backup prices included), cards
priced from PriceCharting's ungraded price (`priceSource: 'pricecharting'`), and hand-added cards
linked to a TCGplayer product that prices them. TCGplayer still wins: the moment an `unsold` card gets
a TCGplayer price, it takes over (`livePriceFromPriceCharting`, `keepHandPrice`). **Magic is left out** (`STAGNANT_SKIP_GAMES` — ~1,100 memorabilia cards with no
market). On 2026-11-23: 98 (Lorcana 46, Riftbound 39, Pokémon 13).

- **A hand price survives syncs.** It's written as `marketPrice` (+ `marketPriceFoil`) with
  `priceSource: 'manual'`, `manualPriceAt`, `manualPriceNote` (where it came from). `syncToFirestore()`
  runs every fresh card through `keepHandPrice()`: while the sync has no price, the card's price
  fields are left alone; once the sync has a real one it takes over and `priceSource` is cleared.
  (Before this, admin-edit-wins only protected an edit for one sync.)
- **Live prices take over on their own** — a stagnant card leaves the list as soon as one turns up:
  - **TCGplayer** (always first): a synced card's sync has a price → `keepHandPrice()` hands over.
  - **PriceCharting's ungraded price** (the Owner's call, 2026-11-24 — the one exception to "graded
    only", CLAUDE.md rule 39): the daily PriceCharting job (`pricecharting-sync.mjs`) works out
    `ungradedPrices()` (`scripts/lib/pricecharting.mjs`) for the cards `wantsPriceChartingPrice()`
    — the stagnant ones and those it already prices — and saves `{ cardId: { r, u, pc } }` as
    `graded_prices/{catalog}.raw`. Which PriceCharting row: the one staff linked (Graded links /
    Edit card → PriceCharting — works even for a row with no graded sales), the card's graded
    entry, or the plain row under its TCGplayer id. The next catalog sync (`syncToFirestore()` →
    `livePriceFromPriceCharting()`) puts it on any card it has no price for, as `marketPrice` with
    `priceSource: 'pricecharting'` and `pcUrl`; hand-added cards (in no sync's list) get it in the
    same pass. When TCGplayer has a price, or PriceCharting none, the source is dropped. Shown to
    collectors with the PriceCharting citation (Cardex zoom: "Ungraded · PriceCharting ↗").
  - **Hand-added Riftbound cards on TCGplayer** (`scripts/lib/hand-added-tcgplayer.mjs`,
    `linkRiftboundHandAdded()` in the Riftbound sync): every sync looks for each hand-added card
    among all of TCGplayer's Riftbound products — the same collector number (suffix and set size)
    and name, a product no catalog card already is. Exactly one → linked (`tcgProductId`,
    `tcgGroupId`) and priced live from then on (and never placed in Needs Review as a new card);
    several → "Found on TCGplayer — Link" on the Stagnant prices page (`sync_status/riftbound`
    `handAddedMatches`). Other games' hand-added cards (Pokémon has one) only get PriceCharting's.
- **Staff portal → Stagnant prices** (`/admin/stagnant`, `components/admin/StagnantPrices.tsx`,
  `GET /api/admin/catalog/stagnant?game=`): every stagnant card by game, filter by reason, "Set
  price" with a required note, and TCGplayer matches to link. Admin Catalog tags them **stagnant**, lets their price be typed in
  Edit (saved as a hand price), and shows "By hand" under a hand price.
- **The AI agent:** `/update-stagnant-prices [game] [set]` in Claude Code follows
  `docs/stagnant-prices-agent.md` — lists them (`npm run stagnant-prices -- list --game g --json`),
  researches recent sales, shows the proposed prices for an OK, then writes each with
  `npm run stagnant-prices -- set <game> <id> <price> [--foil p] --note "<source>"` (refuses a card
  that isn't stagnant). The app picks a change up within ~2 minutes (updatedAt deltas).

---

---

## Cron-Driven Price Sync

Live price fetches happen in one place — a scheduled sync — never on a collector's page visit or
click. Every price a collector sees is laid over from the shared catalog (rule 19).

- **`app/api/cron/sync-prices/route.ts`** — `GET`/`POST`, protected by a shared secret
  (`CRON_SECRET`, checked in constant time by `lib/cronAuth.ts`: the `x-cron-secret` header or
  Vercel's `Authorization: Bearer`). It calls `runPokemonSync` / `runLorcanaSync` /
  `runRiftboundSync` / `runOnePieceSync` / `runPokemonJapaneseSync({ minIntervalHours: 20 })` —
  plain functions in a sibling `sync.ts` next to each game's `route.ts` — in-process via
  `Promise.allSettled`, so one game failing doesn't block the others. The logic lives in `sync.ts`
  because a `route.ts` may only export Next's allowed names (rule 24); `route.ts`'s own `POST` is the
  admin-checked HTTP entry point (`verifyAdminRequest()`), `sync.ts`'s function the internal one the
  already-secret-checked cron calls. `maxDuration = 300`.
- **Magic syncs elsewhere:** its daily sync is `.github/workflows/sync-mtg.yml` (a full run takes
  ~4.5 minutes, too close to this route's 5-minute budget; docs/individualgames/mtg.md §8). What
  runs here is `checkForNewMtgSets()` (`lib/api/mtg.ts`), a read-only check that diffs Scryfall's
  live set list against a baseline in `sync_status/mtg-new-set-check`. That baseline write and
  `recordSyncStatus()`'s status write share the doc with disjoint fields, so both use
  `{ merge: true }` (rule 25 — without it each wiped the other). It calls `ensureAdminAuth()` itself
  rather than relying on another game's sign-in winning the race. Yu-Gi-Oh! (`sync-yugioh.yml`,
  21:30 UTC) and the six TCGplayer-engine games (`sync-tcgplayer-games.yml`, 21:45 UTC) also have
  their own daily jobs.
- **Two schedulers, same route** (since 2026-12-01). **Vercel Cron** (`vercel.json`) is the main one:
  `/api/cron/sync-prices` at 16:00 UTC (a sure morning refresh in the US) and 21:15 UTC (just after
  tcgcsv publishes, ~20:05 UTC: the day's new prices), `/api/cron/stats` at 21:45 UTC and
  `/api/cron/price-alarm` at 23:30 UTC (the Price-stall alarm above). The `?run=` on each path only
  tells the two runs apart in Vercel's list; the route ignores it. On the Hobby plan each Vercel cron
  runs once a day, somewhere within its hour. **`.github/workflows/sync-prices.yml`** is the backup
  (09:00 + 21:00 UTC, `x-cron-secret` from the `CRON_SECRET` repository secret, plus a manual "Run
  workflow" button). GitHub's scheduled runs are best effort (in late November 2026 they ran 4–13
  hours late, sometimes not at all). A repeat run is harmless — it rewrites the same prices.
- **Every `sync/{game}` route's `POST`** calls `verifyAdminRequest()` first, as do
  `/api/set-registry` (PUT/POST/DELETE) and `/api/admin/catalog/invalidate` / `lookup` — see
  [Auth model](#auth-model--isadmin-is-ux-but-every-write-route-now-checks-the-caller-too).

---
