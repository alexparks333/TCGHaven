# Full file map

A partial guide to where things live and why — not every file is listed (`git ls-files` is the full
list). Doc names in brackets point to where each area is written up.

## Full File Map

```
TCGHaven/
├── firestore.rules                ← Firestore security rules — public read/admin write on
│                                     catalog/*, catalog_snapshot/*, catalog_meta/*, registry/*,
│                                     sync_status/*; per-user read/write on users/{uid}/**
│                                     (catalog.md) — this is the real write gate for the client
│                                     SDK writes Admin Catalog makes directly; the several Next.js
│                                     API routes that also need admin-only writes have their own
│                                     separate caller check now too, see catalog.md's "Auth model" note
├── storage.rules                  ← Firebase Storage rules — catalog image uploads (Admin
│                                     Catalog's ImageUploadField)
├── firebase.json, .firebaserc     ← Just enough config for `firebase deploy --only
│                                     firestore:rules` (this app has no Firebase Hosting/Functions
│                                     — those sections of firebase.json don't exist here)
│
├── tools/scanner-ai/              ← The scanner's picture AI, Python side: scoring, Core ML conversion,
│                                     packing, the CI fingerprinter, the PC's train_cuda.py (README there;
│                                     docs/scanner-ai.md). Models and images stay outside the repo.
├── scripts/
│   ├── logo-animation.mjs         ← Builds public/logo-anim.webp + logo-sprite(-sm).webp from the After
│   │                                 Effects PNG render: node scripts/logo-animation.mjs "<folder>"
│   ├── download-card-catalog.mjs  ← Thin CLI entry point (`npm run download-cards`) — calls
│   │                                 scripts/lib/catalog-sync.mjs, no local file writes anymore.
│   ├── check-image-health.mjs     ← `npm run check-images -- <game>|all` (catalog.md) — full one-time
│   │                                 catalog scan seeding catalog_meta/{game}.brokenImageIds;
│   │                                 the ongoing per-sync check only covers new/already-flagged
│   │                                 cards, so this is what gives it a real baseline.
│   ├── gen-icons.mjs              ← Generates PWA icons at multiple sizes
│   ├── scanner-index.mjs          ← `npm run scanner-index -- status|publish|update` — the scanner's
│   │                                 picture index in Storage (docs/scanner-ai.md; CI: scanner-index.yml)
│   ├── gen-pokemon-ja-names.mjs   ← Regenerates lib/scan/pokemonJaNames.ts from PokéAPI
│   └── lib/
│       ├── catalog-sync.mjs       ← The actual per-game scraping + Firestore-sync logic
│       │                             (downloadPokemon/downloadLorcana/downloadRiftbound/
│       │                             downloadOnePiece/downloadMTG/syncToFirestore/ensureSignedIn),
│       │                             shared by both the CLI script and each
│       │                             app/api/sync/{game}/sync.ts (catalog.md — not route.ts directly,
│       │                             see catalog.md's "Auth model" note for why that split exists)
│       ├── text-norm.mjs          ← normSetName(), levenshtein(), matchSetName() — fuzzy set
│       │                             matching (Riftbound only — One Piece needs none, individualgames/onepiece.md)
│       ├── pokemon-groups.mjs     ← fallbackPokemonSetId() — TCGplayer's older Pokémon group
│       │                             names → set ids (individualgames/pokemon.md)
│       ├── pokemon-variants.mjs   ← editions × finishes: subtype classifier, variantPrices,
│       │                             default printing (individualgames/pokemon.md) — shared with
│       │                             lib/pricing.ts; tests: `npm run test:variants`
│       ├── mtg-printings.mjs      ← Magic Nonfoil / Foil / Foil Etched printings, shared-number
│       │                             special foils priced from tcgcsv (individualgames/mtg.md);
│       │                             tests: `npm run test:mtg-printings`
│       ├── pokemon-jp.mjs         ← Japanese catalog building blocks (individualgames/pokemon.md)
│       ├── onepiece-tcgplayer.mjs ← One Piece: every card = a TCGplayer product (`tcgProductId`),
│       │                             apitcg secondary; existing cards never change (individualgames/
│       │                             onepiece.md) — tests: `npm run test:onepiece-source`
│       ├── tcgplayer-games.mjs    ← Star Wars: Unlimited / Gundam / Flesh and Blood / Digimon /
│       │                             Palworld / Cyberpunk: one engine, a settings block per game
│       │                             (individualgames/README.md "Source types") — tests: `npm run test:tcgplayer-games`
│       ├── yugioh-tcgplayer.mjs   ← Yu-Gi-Oh!: every English single = a TCGplayer product
│       │                             (`tcg-{productId}`), editions in variantPrices, set types
│       │                             (individualgames/yugioh.md) — tests: `npm run test:yugioh-source`
│       ├── pokemon-tcgplayer.mjs  ← English catalog: TCGplayer primary + GitHub secondary — linking,
│       │                             variants, new sets, claimed sets, id collisions (individualgames/
│       │                             pokemon.md) — tests: `npm run test:pokemon-source`
│       ├── snapshot-codec.mjs     ← gzipped catalog snapshots (catalog.md) — `npm run test:snapshot`
│       └── price-fallback.mjs     ← fillPokemonPriceGaps() — gap-only backup prices from
│                                     pokemontcg.io / tcgdex (individualgames/pokemon.md)
│
├── lib/
│   ├── accountRoles.ts             ← Account titles (Regular / Premium / Creator / Staff), useAccountRole();
│   │                                 staff writes in firebase/accountRolesStaff.ts (community-and-badges.md)
│   ├── usage.ts                    ← Counts-only usage tracking written by each app (docs/insights.md)
│   ├── stats/aggregate.ts          ← The Statistics totals job (stats_daily); types in stats/types.ts
│   ├── finance.ts                  ← Finances: the Owner's cost tracker (finance/costs)
│   ├── premium.ts                  ← Haven Premium prices (premium/config) and promo codes (promo_codes)
│   ├── push.ts                     ← Push notifications in the app: permission, this phone's token
│   │                                 (push_devices/{uid}), taps, sign-out (docs/push-notifications.md)
│   ├── pushServer.ts               ← Sends pushes through FCM (service-account JWT, no firebase-admin)
│   ├── pushRules.ts                ← Push kinds (PUSH_KINDS) and the push_devices shape
│   ├── creatorBooks.ts             ← Creator Books + communities (creator_books/{uid}, communities/{uid}; docs/creators.md)
│   ├── pagePatterns.ts             ← Creator Book page patterns (Inside look → Pattern; docs/creators.md)
│   ├── pageFrames.ts               ← Creator Book page borders (Inside look → Border)
│   ├── bookEdges.ts                ← Creator Book outer edge textures (Inside look → Book edge)
│   ├── pageEdges.ts                ← Creator Book page edges (Cover → Page edges)
│   ├── studioDevice.ts             ← The Creator Studio is computers-only (not in the app, not on phones)
│   ├── creatorShelf.ts             ← Joined communities' creator books: earned by members, on their shelf
│   ├── communityBlocks.ts          ← Community page blocks (About, Badge Achievements, Creator Wall, Announcements, Highlighted Cards, Text, Picture)
│   ├── scan/                       ← The card scanner's site side (card-scanner.md):
│   │   ├── scanMatch.ts            ←   OCR lines → catalog candidates (pure; `npm run test:scan`)
│   │   ├── decide.ts               ←   text score + picture (tiles, AI similarity) → matched / pick / none
│   │   ├── server.ts               ←   loads catalogs, adds Add-Card rows + picture finds (for the route)
│   │   ├── picture.ts              ←   the picture AI's search over every catalog card (scanner-ai.md)
│   │   ├── pokemonJaNames.ts       ←   Japanese → English Pokémon names (generated by scripts/gen-pokemon-ja-names.mjs)
│   │   └── scanner.ts              ←   talks to the native scanner (CardScanner plugin)
│   ├── types.ts                   ← Card, SoldCard, Game, Condition, GAME_COLORS, etc. — user-data.md has
│   │                                 the full current Card shape
│   ├── store.ts                   ← Zustand store — mostly in-memory, persists a small
│   │                                 filter/display-prefs slice to localStorage (user-data.md)
│   ├── csv.ts                     ← parseCSVText()/parseCsvRecords() for API routes (quirk #28)
│   ├── printings.ts               ← printingsOf(): the Edition / Finish chips a card is offered in
│   │                                 (every PRINTING_GAMES game), edition / finish labels (CLAUDE.md rule 44)
│   ├── utils.ts                   ← cn(), formatCurrency(), cardIdentityKey()/isFirstCopyOfCard()
│   │                                 (inventory grouping + "Card Unlocked" detection — user-data.md),
│   │                                 riftboundVariantFlags()/riftboundInherentFoil() (the shared
│   │                                 Riftbound foil-classifier — individualgames/riftbound.md), openEbaySearch()
│   ├── firebase/
│   │   ├── config.ts              ← Firebase app init, auth, db, storage instances, ADMIN_UID
│   │   ├── adminAuth.ts           ← ensureAdminAuth() — signs the server-process auth instance
│   │   │                             in as the ADMIN_EMAIL/PASSWORD sync account, once per
│   │   │                             process, for server-side admin Firestore writes (catalog.md)
│   │   ├── verifyAdminRequest.ts  ← verifyAdminRequest(request) — the real per-request caller
│   │   │                             check every admin-only write route now runs first (catalog.md)
│   │   ├── authFetch.ts           ← adminFetch() — client-side fetch wrapper that attaches the
│   │   │                             caller's Firebase ID token for the above (catalog.md)
│   │   ├── db.ts                  ← loadCards, saveCard, editCard, removeCard, removeCards
│   │   │                             (writeBatch'd multi-delete — Inventory's "delete all lots"),
│   │   │                             newCardRef, loadSoldCards/saveSoldCard/deleteSoldCard (user-data.md),
│   │   │                             addPricePoint/applyPriceUpdatesBatch (dedupe to one
│   │   │                             price-history point per day — search-prices-cardex.md, catalog.md)
│   │   └── collections.ts         ← Personal Collections CRUD (catalog.md) — users/{uid}/collections/*
│   ├── auth-errors.ts             ← friendlyAuthError() — shared Firebase error messages
│   ├── api/
│   │   ├── syncStatus.ts          ← recordSyncStatus()/getSyncStatus()/getAllSyncStatuses() —
│   │   │                             durable per-job success/failure record at sync_status/{id},
│   │   │                             read by Admin Catalog's Sync panel (catalog.md)
│   │   ├── syncHealth.ts          ← findNewRarities() — diffs a sync's rarity values against
│   │   │                             CARDEX_RARITY_ORDER, used by every game's sync.ts (catalog.md)
│   │   ├── catalog.ts             ← loadCatalog()/loadVisibleCatalog()/regenerateSnapshot()/
│   │   │                             invalidateCatalogCache() — Firestore-backed
│   │   │                             catalog read/write core shared by every game (catalog.md)
│   │   ├── cardSearch.ts          ← searchCatalog()/rankCards() — the eBay-style search
│   │   │                             ranking every card search uses (search-prices-cardex.md); tests in
│   │   │                             cardSearch.test.mts (`npm run test:search`)
│   │   ├── searchTerms.ts         ← searchOptionsFor(game) — per-game extra searchable words
│   │   │                             (rarity labels, Riftbound cardType, One Piece "parallel")
│   │   ├── registry.ts            ← loadSetRegistry()/updateSetRegistry() etc. — Firestore
│   │                             registry/main doc, short in-process staleness cache (catalog.md)
│   │   ├── search.ts              ← searchCards(), getSetsForGame()/invalidateSetsCache() —
│   │   │                             unified entry point (catalog.md's New Set cache note)
│   │   ├── pokemon.ts             ← searchPokemonCards()
│   │   ├── lorcana.ts             ← searchLorcanaCards(), getLorcanaSets() (merges in manual/
│   │   │                             registry-only sets — catalog.md)
│   │   ├── riftbound.ts           ← searchRiftboundCards(), getRiftboundSets()
│   │   ├── onepiece.ts            ← searchOnePieceCards(), getOnePieceSets() (registry-backed,
│   │   │                             no live sets API — mirrors riftbound.ts's shape, individualgames/onepiece.md)
│   │   ├── tcgplayerGames.ts      ← the TCGplayer-sourced games: sets (catalog_meta/{game}),
│   │   │                             search, display name
│   │   ├── tcgplayerGameRoutes.ts ← their shared price + sync handlers (app/api/prices|sync/{game})
│   │   ├── yugioh.ts              ← searchYugiohCards(), getYugiohSets() (catalog_meta/yugioh,
│   │   │                             written by the sync), yugiohDisplayName()
│   │   └── mtg.ts                 ← searchMtgCards(), getMtgSets() (live api.scryfall.com/sets +
│   │                             manual-registry merge — mirrors pokemon.ts's shape, individualgames/mtg.md)
│
├── app/
│   ├── layout.tsx                 ← Root HTML layout, ClientWrapper (SSR disabled)
│   ├── page.tsx                   ← Portfolio page (root route "/")
│   ├── inventory/page.tsx         ← Inventory page wrapper
│   ├── cardex/page.tsx            ← Cardex page wrapper (includes Personal Collections tab, catalog.md)
│   ├── admin/page.tsx             ← Admin Catalog page wrapper (catalog.md)
│   ├── admin/accounts/page.tsx    ← Staff portal Accounts: give accounts their title (AccountsPage.tsx)
│   ├── creator/page.tsx           ← Creator Studio (CreatorPage.tsx) — Creators only
│   ├── admin/statistics, admin/finances, admin/premium ← Insights pages (docs/insights.md)
│   ├── admin/locations/page.tsx   ← Staff portal 3D → Locations: the Pin Museum's scenes (LocationsAdmin.tsx, docs/pin-museum-scenes.md)
│   ├── api/cron/stats, api/admin/stats ← The Statistics totals job (cron secret / staff "Refresh now")
│   ├── api/cron/price-alarm   ← The price-stall alarm: emails support@ when a game's prices stop updating (lib/priceAlarm.ts)
│   ├── settings/page.tsx          ← Redirects to /profile?settings=1 (Settings is a panel on the
│   │                                 profile now — see the staff-portal note in catalog.md)
│   ├── portfolio/
│   │   ├── [cardId]/page.tsx      ← Individual card detail page → CardDetailPage.tsx
│   │   └── analytics/page.tsx     ← Portfolio analytics (dynamic-imported, ssr:false) →
│   │                                 components/portfolio/PortfolioAnalyticsPage.tsx — linked
│   │                                 from every Portfolio stat tile, undocumented elsewhere
│   ├── sold/page.tsx              ← Sold cards tracker → components/pages/SoldPage.tsx (user-data.md)
│   ├── login/page.tsx
│   ├── signup/page.tsx            ← Sign-up (open to everyone since 2026-12-04)
│   └── api/
│       ├── cards/search/route.ts  ← Unified search proxy (avoids browser CORS), capped at 40
│       │                             results (search-prices-cardex.md)
│       ├── cards/scan/route.ts    ← POST — the iPhone card scanner: OCR lines (+ the picture AI's
│       │                             fingerprint) → ranked catalog candidates (lib/scan/server.ts;
│       │                             card-scanner.md); GET ?model=1 — the picture model to download
│       ├── cardex/route.ts        ← Cardex grid data (?game=&set=)
│       ├── sets/route.ts          ← Set list for AddCardDialog autocomplete (?game=)
│       ├── set-registry/route.ts  ← GET full registry (public); PUT a structured patch to one set
│       │                             (Needs Review editor); POST registers a brand new set
│       │                             (Admin Catalog "New Set"); DELETE removes a `source:
│       │                             "manual"` set. PUT/POST/DELETE all admin-gated via
│       │                             verifyAdminRequest() (catalog.md)
│       ├── admin/catalog/
│       │   ├── route.ts           ← GET read-only listing incl. hidden cards (catalog.md), no auth check
│       │   ├── search/route.ts    ← GET whole-catalog cross-set search, capped at 300 results
│       │   │                         (catalog.md), no auth check (read-only)
│       │   ├── lookup/route.ts    ← POST exact-match external price/image lookup (catalog.md) — One
│       │                             Piece's case needs a live tcgcsv group lookup by
│       │                             `abbreviation` first (no registry group-id to read, individualgames/onepiece.md).
│       │                             Admin-gated (verifyAdminRequest()) since it proxies live
│       │                             external requests on the caller's behalf.
│       │   ├── invalidate/route.ts← POST — drops the server's catalog cache for a game (catalog.md).
│       │   │                         Admin-gated.
│       │   └── raw-source/route.ts← GET — Raw Source Check diff, Riftbound-only (catalog.md)
│       ├── sync/
│       │   ├── pokemon-jp/{route.ts,sync.ts} ← Japanese Pokémon catalog (individualgames/pokemon.md); cron runs it at
│       │   │                         most once a day
│       │   ├── pokemon/{route.ts,sync.ts} ← POST — syncs Pokémon via scripts/lib/catalog-sync.mjs.
│       │   │                         route.ts's POST checks the caller (verifyAdminRequest) then
│       │   │                         calls sync.ts's runPokemonSync(), which has no auth check of
│       │   │                         its own — that's what the cron route imports directly (catalog.md,
│       │   │                         catalog.md; see catalog.md's "Auth model" note for why the split exists).
│       │   │                         Every other game's sync route below follows this same
│       │   │                         route.ts/sync.ts split.
│       │   ├── lorcana/{route.ts,sync.ts} ← syncs Lorcana + registers any new sets (catalog.md)
│       │   ├── riftbound/{route.ts,sync.ts} ← syncs Riftbound + TCGPlayer group-matching (catalog.md)
│       │   ├── onepiece/{route.ts,sync.ts} ← syncs One Piece + registers any new sets, no
│       │   │                         group-matching needed (individualgames/onepiece.md, catalog.md)
│       │   ├── mtg/{route.ts,sync.ts} ← syncs MTG (individualgames/mtg.md, catalog.md). Not on the cron below — the daily
│       │   │                         job .github/workflows/sync-mtg.yml runs the CLI
│       │   ├── {swu,gundam,fab,digimon,palworld}/route.ts ← one-liners → lib/api/tcgplayerGameRoutes.ts
│       │   └── yugioh/{route.ts,sync.ts} ← syncs Yu-Gi-Oh! (may outrun the function limit —
│       │                             the daily job .github/workflows/sync-yugioh.yml runs the CLI)
│       ├── cron/
│       │   └── sync-prices/route.ts ← GET/POST, secret-protected — calls the pokemon/pokemon-jp/
│       │                             lorcana/riftbound/onepiece sync.ts functions above, plus the
│       │                             read-only checkForNewMtgSets() (catalog.md); Vercel Cron 16:00 +
│       │                             21:15 UTC (vercel.json), GitHub sync-prices.yml as backup
│       └── prices/
│           ├── pokemon/route.ts   ← Batch Pokémon price lookup (PriceAutoUpdater) — catalog-only
│           ├── lorcana/route.ts   ← Batch Lorcana price lookup — catalog-only
│           ├── riftbound/route.ts ← Batch Riftbound price lookup — catalog-only
│           ├── onepiece/route.ts  ← Batch One Piece price lookup — catalog-only, no isFoil
│           │                         branching (no foil/non-foil duality — individualgames/onepiece.md)
│           ├── {swu,gundam,fab,digimon,palworld}/route.ts ← one-liners → tcgplayerGameRoutes.ts
│           ├── yugioh/route.ts    ← Batch Yu-Gi-Oh! price lookup — catalog-only, by edition
│           └── mtg/route.ts       ← Batch MTG price lookup — catalog-only, isFoil-branching
│                                     (same shape as lorcana/route.ts — individualgames/mtg.md)
│
└── components/
    ├── GamePicker.tsx             ← The game bubbles on Inventory and the Cardex: one swipeable line on phones, spread out on desktop
    ├── UsageTracker.tsx           ← Feeds Statistics: time, sessions, pages used + a counts-only account summary
    ├── admin/insights/            ← Staff portal Insights: StatisticsPage, FinancesPage, PremiumPage, charts.tsx
    ├── CardUnlockToast.tsx        ← "Card Unlocked" celebration toast, mounted once in
    │                                 ClientWrapper.tsx — see user-data.md's note
    ├── auth/
    │   ├── AuthProvider.tsx        ← Firebase auth context + data loading on login (user-data.md)
    │   └── AuthGuard.tsx           ← Redirects unauthenticated users to /login
    ├── LogoLoader.tsx             ← The one loading screen: the animated doorway (public/logo-anim.webp) + wordmark
    ├── LogoFrames.tsx             ← The doorway played frame by frame from a strip (public/logo-sprite*.webp):
    │                                 20 → 0 → 20 with a rest — sidebar logo hover, sign-in/up pages
    ├── push/                      ← PushSetup (first-open "Allow notifications?", token, taps),
    │                                 PushSettings (Settings → Notifications), PushPrompt (Friends page card)
    ├── layout/
    │   ├── Sidebar.tsx             ← Desktop sidebar + mobile bottom nav
    │   ├── LogoHover.tsx           ← The sidebar logo: links home, animates on hover (LogoFrames)
    │   ├── SplashIntro.tsx         ← Phones: the doorway plays once per visit before the app (~1.3 s)
    │   └── ClientWrapper.tsx       ← Mounts CardUnlockToast, SplashIntro, PushSetup globally
    ├── inventory/
    │   ├── AddCardDialog.tsx       ← Add/edit card modal with live search dropdown; fires the
    │   │                             "Card Unlocked" toast on a genuinely new print (user-data.md)
    │   ├── ScanFromPhoneDialog.tsx ← The website's Scan button: a QR code that opens the phone's
    │   │                             scanner; shows the cards arriving (card-scanner.md)
    │   └── ScanReviewDialog.tsx    ← After the iPhone scanner: printing, condition, quantity,
    │                                 then "Add N cards" (saves like AddCardDialog — keep in step)
    ├── creator/                    ← The Creator Studio's parts (docs/creators.md): CoverDesigner,
    │                                 BookPlanner (the open book with "+" spots), BadgeMaker, (badges/CoverSpine: cover spines),
    │                                 StudioHero (header, checklist, tabs), StudioBar (top bar, Exit), CommunityStudio
    ├── pages/
    │   ├── ScanLinkPage.tsx        ← /scan — the QR code's page: opens the app's scanner
    │   ├── InventoryPage.tsx       ← Card list, search, filter, delete
    │   ├── PortfolioPage.tsx       ← P&L tracking, price refresh, sort/filter
    │   ├── CardDetailPage.tsx      ← Individual card detail (app/portfolio/[cardId]/page.tsx)
    │   ├── SoldPage.tsx            ← Sold-cards tracker (app/sold/page.tsx, user-data.md) — sell a card
    │   │                             out of Inventory into users/{uid}/soldCards, or restore one
    │   │                             back (reuses AddCardDialog's addCard path, not a "new
    │   │                             unlock" — see user-data.md)
    │   ├── CardexPage.tsx          ← Pokédex-style collection tracker (Pokemon + One Piece + MTG +
    │   │                             Lorcana + Riftbound + the Personal Collections tab, catalog.md)
    │   ├── PersonalCollectionsView.tsx ← Per-user custom collections UI (catalog.md, Lorcana/Riftbound
    │   │                             only today) — rendered inside CardexPage's "Personalized
    │   │                             Collections" tab
    │   ├── AdminCatalogPage.tsx    ← Admin Catalog page (catalog.md): SyncPanel (catalog.md), CatalogBrowser
    │   │                             (incl. whole-catalog search), CardTable, AddCardForm,
    │   │                             EditCardForm, NewSetForm, RawSourceCheckPanel
    │   └── ProfilePage.tsx         ← Your profile / someone else's (community-and-badges.md) — banner ⚙️ opens
    │                                 Settings (components/friends/SettingsDialog.tsx)
    └── portfolio/
        ├── PortfolioPieChart.tsx  ← Portfolio's "Value by Game" circle chart (all screens; replaced the By Game cards 2026-11-15)
        ├── PriceHistoryChart.tsx   ← Recharts line chart for price over time
        └── PortfolioAnalyticsPage.tsx ← app/portfolio/analytics/page.tsx's real component,
                                      dynamic-imported with ssr:false — linked from every
                                      Portfolio stat tile
```

---
