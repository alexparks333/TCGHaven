# TCGHaven

A collector app (web + iPhone + Android) for tracking TCG cards across Pokémon (EN + Japanese), Lorcana,
Riftbound, One Piece, Magic, Yu-Gi-Oh!, Star Wars: Unlimited, Gundam, Flesh and Blood, Digimon,
Palworld and Cyberpunk, plus a staff portal for the shared card catalog and Haven Badges.
Next.js 14 App Router · TypeScript · Tailwind v3 · Firebase Auth + Firestore + Storage · Zustand ·
three.js. Deployed on Vercel.

**This file is the short core. The detail lives in `docs/` — read the matching doc before working
in that area:**

| Working on… | Read |
|---|---|
| The card catalog, caching, staff portal / Admin Catalog, syncs, the price cron | `docs/catalog.md` |
| **Anything about one game** — how it works (sets, rarities, variants), where its cards, prices and images come from, how accurate, its sync, tests and gaps — one case study per game, same headings | `docs/individualgames/{game}.md` (start at its `README.md`; live numbers: `npm run game-scorecard`) |
| **Adding a whole new game** — every game is its own case: write its case study first (`docs/individualgames/_TEMPLATE.md`), then every phase and file, step by step | `docs/adding-a-game.md` |
| Card search ranking, raw-copy condition pricing, price history, the Cardex (per-game prices: the game's case study) | `docs/search-prices-cardex.md` |
| Graded card prices from PriceCharting (licensed; pre-built, switched off with GRADED_PRICES) | `docs/PriceCharting.md` |
| Friends, profiles, Haven Badges, the pin book, 3D pins, HavenRelief, the Relief Studio, badge tiers | `docs/community-and-badges.md` |
| Pin Museum scenes: the room contract, making a scene in Blender (.glb), unlocks | `docs/pin-museum-scenes.md` |
| Firestore collections, the Card object, inventory caching, the Zustand store | `docs/user-data.md` |
| The Creator Studio, Creator Books, the 3D maker's GPU (tickets, hosting options and costs) | `docs/creators.md` |
| The iPhone app (Capacitor: `capacitor.config.ts`, `ios/`), the site↔app bridge (`lib/nativeApp.ts`) — how it works, then its status and plan | `docs/ios-app.md` |
| The Android app (`android/`, Capacitor) — building, the phone over Wi-Fi, its plan | `docs/android-app.md` |
| The card scanner (`ios/App/App/CardScanner.swift`, `lib/scan/`, `/api/cards/scan`) | `docs/card-scanner.md` |
| The scanner's picture AI — the trained model, the fingerprint index, after a training run | `docs/scanner-ai.md` |
| Training the scanner's picture AI on the RTX 4090 PC | `docs/training-ai.md` |
| Staff portal Statistics & Finances, usage tracking (`usage_days`, `user_stats`, `stats_daily`) | `docs/insights.md` |
| Push notifications (friend requests / accepted): FCM, `push_devices`, the notify route, the APNs key and service account | `docs/push-notifications.md` |
| Haven Premium: what it unlocks, the locks, payments (Stripe + RevenueCat), promo codes, Apple's cut, the Small Business Program, automatic costs | `docs/premium-business.md` |
| The App Store listing text (v1.0, submitted 2026-12-11) | `docs/app-store-listing.md` |
| **"Use NRR Agent"** (Needs Review Research) — the Owner quotes a review / card ID (`YGO-0007`, `YGO-0007-12`); look it up, research where each card belongs, recommend (never change anything) | `docs/needs-review-research.md` (`npm run review -- <ID> --sets`) |
| Pricing stagnant cards by hand (the update-stagnant-prices command follows it) | `docs/stagnant-prices-agent.md` |
| The support page (`/support`), support reports and the staff Support tab | `docs/support.md` |
| **Coming soon**: Badges and Communities hidden on the live site, shown on localhost (`lib/comingSoon.ts`) | `docs/coming-soon.md` |
| Where a file lives | `docs/file-map.md` |
| The full story behind any gotcha below | `docs/quirks.md` |

## Running the app

**Port 4000 belongs to a different project (AuctionHous-TCG). Never kill, restart or touch anything
on port 4000.** TCGHaven is port 3000 only; scope any kill to 3000 (Mac: `lsof -ti tcp:3000 -sTCP:LISTEN |
xargs -r kill -9` — the listener only: plain `lsof -ti :3000` also lists the browser's connections; Windows: `netstat -ano | findstr :3000` then `taskkill /PID <pid> /T /F`). Never use broad
kills like `pkill -f "next dev"`.

```bash
npm run dev            # port 3000, hot reload (scripts/dev.mjs — works on Mac and Windows; 4GB heap)
npm run build && npm run start   # production on 3000; rebuild after any CODE change
npm run typecheck      # tsc --noEmit — run before trusting a change
npm run lint
npm run scanner-index -- status   # the scanner's picture index (docs/scanner-ai.md); publish / update too
npm run download-cards # re-sync catalogs into Firestore (MTG only with -- --include-mtg; MTG also syncs daily via .github/workflows/sync-mtg.yml)
npm run check-images -- <game>|all
npm run test:search / test:snapshot / test:pricecharting / test:variants / test:pokemon-source / test:onepiece-source / test:yugioh-source / test:tcgplayer-games / test:scan
npm run test:realscans -- http://localhost:3000   # the scanner on 64 real phone scans (needs a running server; CI runs it on every deploy)
```

- The owner works on both a Mac and a Windows PC (RTX 4090). `.env.local` is gitignored and must be
  copied between them by hand.
- Catalog data is live in Firestore — no rebuild needed for a sync or an Admin Catalog edit. The
  staff portal's Sync buttons do the same as `download-cards`; Pokémon's can outrun a Vercel
  function limit, so `npm run download-cards` locally is its reliable fallback.
- Removed on purpose — don't bring back: Pack Analysis (2026-10-08) and Spending (2026-10-24).
  Leftover `registry/main` `packAnalysis` fields and `users/{uid}/purchases` docs are unread.
- **Deploy gate:** every push to main runs `.github/workflows/checks.yml` (typecheck, lint, 15 test
  suites, production build, the scanner's real-scan check, ~2 min); Vercel holds the new version off www.tcghaven.org until it
  passes. Failed → fix and push again (`gh run watch` shows why); Vercel's Force Promote is the
  emergency override. CI uses only the six public `NEXT_PUBLIC_FIREBASE_*` repo variables — never real secrets.
- A change to any `route.ts`'s exports or handler signature needs a real `npm run build` too:
  `tsc` alone won't catch an invalid Next.js route export (quirk 24).
- HavenRelief (the pin AI): `tools/havenrelief/` (README there). `python server.py` serves the Relief
  Studio at `http://127.0.0.1:7861`; the models run on fal.ai (`FAL_KEY` in `.env.local`), so any
  machine will do — no GPU. Its `engine=old` route is a TEMPORARY comparison with the old pipeline.

## The big picture

- **Shared catalog** — every card's name, image, set, rarity and price lives in Firestore
  `catalog/{game}/cards/{id}` (public read, staff write), read through an in-memory per-process
  cache (`lib/api/catalog.ts`). Kept fresh by per-game syncs (`scripts/lib/catalog-sync.mjs`),
  twice a day via the cron route — Vercel Cron at 16:00 + 21:15 UTC (`vercel.json`; tcgcsv publishes ~20:05 UTC), with GitHub's `sync-prices.yml` at 09:00 + 21:00 UTC as the backup (each game's case study has its schedule). Every catalog write must stamp `updatedAt: serverTimestamp()`.
- **Inventory** — `users/{uid}/cards/*`, written only through `lib/firebase/db.ts`. Prices are never
  stored per user: they're laid over cards from the catalog (`lib/pricing.ts` `copyPrice()` is
  the one pricing rule). Catalog ↔ inventory link: `card.apiId` = catalog `id`.
- **Staff portal** — `/admin`, its own app and sign-in (`lib/firebase/staff.ts`): Catalog, Sync,
  Needs Review, Badges, Team. Admin-only API routes check the caller with `verifyAdminRequest()`;
  the client sends `adminFetch()`.
- **Community** — Friends, profiles (`/u/{username}`), shared Cardex, Haven Badges (pin books,
  3D pins, two looks by progress), Pin Display.

## Rules that bite (one line each — full write-ups in `docs/quirks.md`)

1. Code changes need a rebuild in production; catalog data doesn't.
2. Firestore rejects `undefined` — strip it (`clean()` in db.ts; badge catalog saves via JSON round-trip).
3. External card APIs are called server-side only (CORS); search goes through `/api/cards/search`.
4. Lorcana Enchanted/Epic/Iconic only come from lorcast's rarity queries — never drop Phase 2.
5. Riftbound Alt Art / Overnumbered / Signature share a collector number — match by `apiId`.
6. Lorcana images are AVIF.
8. `apiId` is the catalog card's `id`.
9. Pokémon / One Piece / MTG Cardex groups are automatic (series / code prefix / set_type), not the registry.
11. The catalog cache self-heals after ~2 minutes via `updatedAt` deltas.
12. Lorcana matching uses the set *name*, not the numeric code.
14. A catalog write from client code must go through `regenerateSnapshot()` (it invalidates the *server's* cache).
15. `getSetsForGame()`'s cache never expires — invalidate it when writing the registry.
16. Riftbound number matching against TCGCSV must check `publicCode`, not just `number`.
17. Admin Catalog (shared truth) ≠ Personal Collections (a user's own lists).
18. Riftbound rarities are "Alt Art" and "Overnumbered", not "Showcase".
19. Prices live only in the shared catalog; inventory is cached per device (IndexedDB + change cursor).
20. Adding a game means updating every `GAMES` array by hand — grep, don't trust tsc (`docs/adding-a-game.md` lists them all).
21. Every early return in the Cardex fetch effect must reset `loading`.
22. Merge `registry/main` over `EMPTY_REGISTRY` — stored docs can lag the type.
23. A `$` in an env value must be escaped `\$`; the download script parses `.env.local` itself.
24. A `route.ts` may only export Next's allowed names — shared logic goes in a sibling `sync.ts`.
25. Two writers to one Firestore doc need `{ merge: true }`.
26. eBay ⌘/Ctrl-click is copied by hand at each card tile — follow the convention.
27. Requests to `cards.scryfall.io` need a `User-Agent`.
28. Never split a tcgcsv CSV on newlines; read columns by header name; send an honest User-Agent.
29. Catalog map fields: write with `update()`, compare with `stableStringify()`.
30. A `page.tsx` wraps its lazy component (`export default function Page()`), never exports it directly.
31. `sharpImageUrl()` upgrades old thumbnail-size inventory images.
32. Every card `<img>` goes through `cardImage(url, size)`.
33. Shared docs (registry, badge catalog, Text Keys) are saved as a change on the latest copy — `updateSetRegistry()`, `saveBadgeCatalog(db, base, next)` — never `setDoc` of a copy.
34. Pokémon EN: TCGplayer decides which cards exist, GitHub is the check; a card's id never changes (`pokemon-tcgplayer.mjs`, run `npm run pokemon-source-report` before touching matching).
36. Yu-Gi-Oh!: every card = one TCGplayer product (`tcg-{productId}`); editions are `variantPrices`; rarity versions are separate cards (`yugioh-tcgplayer.mjs`, `npm run yugioh-source-report`).
37. Star Wars: Unlimited / Gundam / Flesh and Blood / Digimon / Palworld / Cyberpunk: one shared TCGplayer engine, a settings block per game (`tcgplayer-games.mjs` `TCGPLAYER_GAMES`, `npm run tcgplayer-games-report`) — add the next TCGplayer-only game there, don't copy.
38. The scanner's picture AI: the model and the fingerprint index are published together (`npm run scanner-index -- publish`, same model for both); the picture never adds a card on its own (`decide.ts`); never commit models or indexes (`docs/scanner-ai.md`).
39. PriceCharting adds graded prices only — TCGplayer stays the truth for cards, images, numbers and raw prices (one exception: a stagnant card's raw price may be PriceCharting's ungraded price — rule 42); graded prices live in `graded_prices/{catalog}` (history: `graded_history/{catalog}`, `GRADED_ORDER` append-only), never on catalog cards; one copy, one price — a graded-priced slab uses graded prices and graded history everywhere (Cardex hover = raw); never show one without the PriceCharting citation link (`docs/PriceCharting.md`).
40. A raw copy = the Near Mint price × its condition's discount (`CONDITION_MULTIPLIER`, applied in `copyPrice()`, which requires the copy's `condition` and `grading`) everywhere a copy is valued, history and `priceAtEntry` included; slabs ignore it; a card (not a copy) — the Cardex grid and its hover — uses `nearMintPrice()` (`docs/search-prices-cardex.md`).
41. Haven Premium locks are checked on the server (`lib/premiumServer.ts` `callerAccess`) as well as in the app (`usePremiumAccess`), and all of them stay open while the Owner's launch switch `premium/launch` is off; only the server writes `entitlements/{uid}` (`docs/premium-business.md`).
42. A stagnant card (nothing updates its price, including a TCGplayer product that has never sold — reason `unsold`, since 2026-12-14 — `scripts/lib/stagnant.mjs`; Magic left out of the staff list) may be priced by hand: `priceSource: 'manual'` + a note; every sync keeps it until a live price turns up — TCGplayer first, else PriceCharting's ungraded price (`priceSource: 'pricecharting'` + `pcUrl`, always shown with its citation); hand-added Riftbound cards are linked to their TCGplayer product once it's listed (`hand-added-tcgplayer.mjs`); staff only (`/admin/stagnant`, `npm run stagnant-prices`, docs/catalog.md).
43. A card's rarity or set can be set by hand in Admin Catalog (Rarity dropdown / Rarity groups / Edit card → Set): `rarityOverride` / `setOverride` win over every sync (`applyHandOverrides()` in `syncToFirestore()`), `rarityAuto` / `setAuto` keep the sync's own (`scripts/lib/rarity-override.mjs`, docs/catalog.md "Rarity overrides").
44. Printings (Edition / Finish chips in Add Card) are one rule for every game — `lib/printings.ts` `printingsOf()` over `variantPrices` (`scripts/lib/pokemon-variants.mjs` keys), games in `PRINTING_GAMES`; a printing sold but unpriced is `unpricedPrintings` ("no price", never hidden, never another printing's price); a "(…)" variant product never fills a printing the card isn't sold in; the classic `marketPrice` / `marketPriceFoil` pair keeps meaning what it did (copies saved without a printing). A new game maps its printings from real tcgcsv data first (`docs/adding-a-game.md` Phase 6).
45. Money is one rule — `lib/entryBaseline.ts`: invested = paid + grading fees; a gain is measured from what was paid (nothing paid: the price the day added) + grading fees; Sent to Grade adds the fee and keeps the raw entry price (`gradedOn`) — never compute a gain from `purchasePrice` directly (docs/search-prices-cardex.md "How money is counted").
46. A TCGplayer row's price is `tcgRowPrice()` (`scripts/lib/tcgplayer-price.mjs`): market, else the listings' middle only when the listings agree — never the low listing; a slab price is believed only through `gradedPriceFor()` (grade cliffs → Raw est.) and a PriceCharting row far under the raw card is another printing's (`dropMismatchedRows()`) (docs/search-prices-cardex.md "Reading a TCGplayer row", docs/PriceCharting.md "Prices that can't be right").
35. One Piece: every card = one TCGplayer product (`tcgProductId`); existing cards never change what they show (`onepiece-tcgplayer.mjs`, `npm run onepiece-source-report`).

## Badges & the Relief Studio — the essentials

(Full detail: `docs/community-and-badges.md`.)

- Books and badges are one Firestore doc, `badge_catalog/main`, edited in the staff portal
  (`components/admin/BadgesAdmin.tsx`); read live via `useBadgeCatalog()`.
- **Tiers** (`lib/badges.ts` `badgeTier()`): Grayscale (1) / Full (3), unlocked by current
  progress at each badge's `tiers` percentages (default 75 / 90). No Painted look any more (removed
  2026-11-03) — read old saved settings only through `tierPercents()` / `looksOn()`. Followed by the pin book,
  phone book, shelf counts, Pin Display and the 3D view. The Dev panel's "Preview badge progress"
  slider fakes progress on this device (dev server only).
- **3D pins** (`components/badges/pinRelief.ts` + `PinInspector.tsx`): a relief built from the art
  with a height map and an object-space normal map, gold skirt edges, a per-pixel finish map
  (RGBA: R = finish id + 16 × coverage, G/B = settings) and a tier look.
- **Relief Studio** (`components/admin/ReliefStudio.tsx` + `lib/reliefStudio.ts`): the AI runs once
  per picture (HavenRelief server, cached); all sculpting and finishes are live in the browser.
  "Save relief to badge" saves the badge in the same click; unsaved work is kept per badge in
  localStorage. Kits are stored in Storage under `badges/{id}/kit-*/` (rules allow subfolders).
- **HavenRelief pipeline** (2026-12-17 bake-off, `tools/havenrelief/fal_engine.py`, all on fal.ai):
  Nano Banana 3 surface normals (x flipped to the kit's axes), Hi3D image-to-relief (layers),
  BiRefNet outline, PATINA `material.png` (shown and saved by the Studio: Metallic / Roughness views,
  On pin switches); pieces cut where the sculpt changes (normals' creases, layers' steps), grouped by
  SAM 2 part masks + named objects (Claude Haiku lists them, Moondream 3 outlines each) — the masks only
  vote, every border is the sculpt's (`sculpt_pieces()`, fal4); PATINA's height too (`patina.png`, fal5). The Studio's
  Smooth = Hi3D (+ PATINA) broad + normals fine (`smoothHeight()`), Stepped = a flat top per piece + Engraving;
  the old Relief controls wait behind `OLD_SHAPE`. ~$0.60 and ~2¾ min a pin. The old SAM 2.1 + Marigold pipeline was removed (git
  history); the Studio's New / Old switch (`ReliefPipeline`) reads it from the not-yet-redeployed
  Modal app until the comparison is done — then remove the switch and redeploy. Check a model's licence before
  swapping one in (Depth Anything V2 Base/Large and Depth Anything 3 Large/Giant are
  non-commercial). Stepped levels are ranked by borders (`lib/reliefLevels.ts`, Python twin
  `piece_heights()` — keep the two in step; `npm run test:relief`).
- **Relief Studio ADV** (staff only, the badge editor's one Studio button): `components/admin/PinSceneEditor.tsx`.
  A badge's 3D pin is **From the art** (Simple) or **Layered** (`BadgeDef.pinMode`): Layered = built from parts,
  the Pin Art is only the book's picture (ADV can render it from the 3D). Designer tab = the parts (art → maps →
  Relief Studio, saved at once; Mesh detail per part); Animate tab = layers (parts + built-in shapes like Hinge),
  per-channel keys + Graph Editor → `BadgeDef.scene` (`lib/pinScene.ts`), built by `pin3d.ts` `buildScenePin()`.
