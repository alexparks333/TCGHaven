# Riftbound — case study

**Catalog key(s):** `riftbound` · **Status:** Live since 2026-08-02 (the app's first game)
**Source type:** B — TCGplayer + a checking source (Riot's official card gallery is the card list; TCGplayer via tcgcsv prices it and fills in what the gallery lacks)
**Last reviewed:** 2026-12-13 (scorecard 2026-12-14)

## 1. At a glance

| | |
|---|---|
| **Card list from** | Riot's official gallery `playriftbound.com/en-us/card-gallery/` (the `__NEXT_DATA__` JSON blob), plus TCGplayer (tcgcsv category 89) for Runes, Signatures the gallery lacks, TCGplayer-only promo sets and auto-placed promos |
| **Raw price from** | TCGplayer `marketPrice` via tcgcsv `ProductsAndPrices.csv`, per set group, at every catalog sync (twice a day) |
| **Printing prices** | Commons/Uncommons: `marketPrice` (Normal) + `marketPriceFoil` on the same card. Rares/Epics print foil only (foil price lands in `marketPrice`). Alt Art / Signature: foil-only, one price in `marketPrice`. Overnumbered / Ultimate: one price point. No `variantPrices` |
| **Graded prices** | PriceCharting `other-tcg-cards` list, matched by `tcgProductId` (set + name + number matching is off for Riftbound) |
| **Images from** | Riot's Sanity CDN `cmsassets.rgpub.io` (744×1039 PNG, ~780 KB, re-encoded to WebP by `cardImage()`); TCGplayer `_in_1000x1000.jpg` photos for TCGplayer-sourced cards |
| **Card id** | Gallery cards: Riot's own id, verbatim (e.g. `ogn-001-298`; Signatures `ven-189-star-166`). Runes `{set}-r01a`; TCGplayer-only sets `{set}-{productId}`; auto-placed promos `tcg-{productId}`; Signature stubs `{set}-{num}-star`. Never changes |
| **Sync** | Vercel Cron `/api/cron/sync-prices` at 16:00 and 21:15 UTC (`vercel.json`), GitHub `sync-prices.yml` at 09:00 and 21:00 UTC as backup; staff portal Sync button; `npm run download-cards` |
| **Scanner** | Supported. Reads "OGN • 048/298"; "★" picks the Signature, "• P" the promo; the picture AI decides between look-alikes |
| **Live numbers** (2026-12-14) | 1,747 cards (47 hidden) · 24 sets · 96.3% priced · 99.3% with image · 452 graded-priced · 82.2% with TCGplayer product id · 7 hand-priced · 65 rarity overrides |
| **Accuracy** | ★★★★☆ — main sets and their Alt Art / Overnumbered / Signature cards are each a priced entry; promos depend on auto-placement plus staff review, and a few hand-added CN/KR exclusives have no market |
| **Ease of data** | ★★★☆☆ — two sources matched card by card on collector number plus suffix; TCGplayer mis-labels (Ultimates, mis-numbered Signatures, gallery rarity errors) have needed code fixes on new sets |
| **Biggest risk** | The gallery is a scraped web page, not an API. If Riot changes the page's `__NEXT_DATA__` shape, the sync throws (`Card array not found`) and no Riftbound card updates until the code is fixed |

## 2. The game in brief

Riftbound is the League of Legends trading card game by **Riot Games**, published in English by
UVS Games and in mainland China by Shining Soul. It is a playable TCG: each deck is built around a
**Champion Legend** and plays across **Battlefields**, with **Runes** as the resource cards. Chinese
launched first (Origins on 2025-08-01); English Origins followed on **2025-10-31**.

There are about four main sets a year. Each English set so far:

| Code | Set | English release | Printed set size |
|---|---|---|---|
| OGN | Origins | 2025-10-31 | 298 |
| OGS | Proving Grounds | starter / event product | 24 |
| SFD | Spiritforged | 2026-02-13 | 221 |
| UNL | Unleashed | 2026-05-08 | 219 |
| VEN | Vendetta | 2026-07-31 (the first same-day EN/CN launch) | 166 |
| RAD | Radiance | 2026-10-23 ([press release](https://www.gamespress.com/Step-Into-the-Spotlight-in-Riftbound-Radiance-Available-Now)) | 167 |
| — | Legacy (next) | 2027-01-29 (announced) | — |

Promos also come from organized play. **Nexus Night** is the weekly store event, with promo packs and
Nexus Night Runes. There are also judge cards, regional prizes, Metal cards (Best Of and Prize Wall),
Worlds bundles and Lunar Revel. **We cover English only.** Riot's gallery uses the same card ids in
every language, so Chinese copies of regular cards are the same cards. China-only promos are
hand-added (§11).

## 3. How the cards are structured

### Set and card numbering
The printed code reads **`OGN • 048/298`**: set code, collector number, set size. The catalog stores
`publicCode` "OGN-048/298" and a bare `number` "48". Suffixes and numbers above the set size mark the
variants ([glossary: overnumbered](./rarity-glossary.md)):

| Printed | Meaning |
|---|---|
| `066/298` | Base card |
| `066a/298` | **Alt Art**: same number, different art (an "a" before the slash; "b"/"c" mark later promo arts, e.g. Nexus Night Grails `197b/298`) |
| `299/298` and up | **Overnumbered**: a chase version numbered above the set size. In Origins these are the Champion Legends |
| `305*/298` | **Signature**: the Overnumbered card with a foil artist signature, same number plus `*` |
| `238/219` "(Ultimate)" | **Ultimate**: an above-the-set card of its own (Unleashed's Baron Nashor, Radiance's Packed Amphitheater) |
| `R01`–`R06`, `R01a`, `R01b`, `R01c` | **Runes** (Fury, Calm, Mind, Body, Chaos, Order) and their alt and promo arts |
| `SP3/006` | Vendetta's foil-only "SP" subset: its own number line, unrelated to plain #3 |
| `T01` | Tokens. Never in the catalog (`tcgKey()` returns null) |

Promo reprints (Metal, Judge, Nexus) print the **original** card's code, so `193/221` on a Metal card
means Spiritforged #193. Rule 5: Alt Art, Overnumbered and Signature share a bare number with their
base card, so anything that matches must use `apiId` (or `publicCode`), never `number` alone.

### Rarity ladder
The gem at the bottom centre of the card shows the rarity
([Riot, Collectability in Origins](https://playriftbound.com/en-us/news/announcements/collectability-in-riftbound-origins/)).
An Origins booster holds 14 cards: 7 Common, 3 Uncommon, 2 Rare-or-better, 1 foil, 1 Token/Rune.

| Code / name | What it is | How you spot it | Roughly how rare |
|---|---|---|---|
| Common | Base tier | Round gem, bronze frame | 7 per pack |
| Uncommon | Includes every Origins Battlefield | Triangle gem, silver frame | 3 per pack |
| Rare | Includes every Champion Legend and the paired Champion Units | Square gem, gold frame, **always foil** | 2 slots per pack |
| Epic | Mostly Champion Units and Signature Spells (Riot's "Signature Spell" is a card type, not our Signature) | Pentagon gem, minimal gold frame, **always foil** | ~1 in 4 packs (replaces a Rare) |
| Alt Art | Champion Unit in a League skin, intricate foil | Hexagon gem, "a" number | ~2 per box |
| Overnumbered | Artist versions of the Champion Legends, foil, UV and texture | Number above the set size | ~1 per 3 boxes |
| Signature (catalog: `Star`) | An Overnumbered with a foil artist signature | `*` after the number | ~1 in 10 Overnumbereds |
| Ultimate | An above-the-set special card | TCGplayer names it "(Ultimate)" | Rarer than Overnumbered |
| Runes | The resource cards, in the Token/Rune slot; foil and alt-art ones are rare | R-number | Alt-art basic runes "very rare" |

Riot and collectors call the top three tiers **Showcase**. Rule 18: our catalog never stores
"Showcase" for a champion card. It stores **`Alt Art`**, **`Overnumbered`**, **`Star`** and
**`Ultimate`**. The only "Showcase" left is a Rune print label that comes from TCGplayer's
`extRarity`, shown as "Rune (Showcase)".

**Catalog rarity values** (scorecard 2026-12-14, top 12 of 13): Common 308 · Uncommon 305 · Rare 302 ·
Epic 180 · Promo 155 · Alt Art 115 · Overnumbered 108 · Metal 86 · Event Promo 61 · Star 60 · Rune 54 ·
SP 11 · … (Ultimate and the Rune "Showcase" make up the tail).
- `Promo`: auto-placed organized-play promos and Nexus Night Runes.
- `Event Promo`: cards from TCGplayer-only bundle sets.
- `Metal`: the Metal Cards set.
- `SP`: the Vendetta subset.
- Labels: `lib/utils.ts` `RIFTBOUND_RARITY_LABELS` (Star → "Overnumbered Signature", Showcase →
  "Rune (Showcase)").
- Sort order: `lib/api/catalog.ts` `CARDEX_RARITY_ORDER` (Alt Art / Overnumbered 90, Star 91,
  Ultimate 91.5, Event Promo 92, Metal 93).
- Zoom glow: `lib/utils.ts` `ZOOM_GLOW_COLORS`.

### Variants and printings
| Variant | In our catalog |
|---|---|
| Foil Common / Uncommon | **Price on the same card** (`marketPriceFoil`). Search shows a separate "✦ Foil" row with the same id |
| Rare / Epic (always foil) | One card. The foil price becomes `marketPrice` when no Normal row exists |
| Alt Art, Overnumbered, Signature, Ultimate | **Separate cards**, each its own id |
| Foil / alt-art Runes, Nexus Night Runes | Separate cards (`ogn-r01a`, "Fury Rune (Nexus Night)") |
| Promo reprints (Metal, Judge, Nexus Night Grails, Worlds, Regional) | Separate cards in their own sets |
| Serial-numbered bundle copies (T1 Worlds) | Separate cards (one per TCGplayer product) |
| Chinese / other languages | Not separate. CN/KR-only cards are hand-added (set `CKX`) |
| Nexus Night promo-foil flag | Legacy `nexus?: boolean` on a user's **copy** (`lib/types.ts`). It still splits inventory identity (`lib/utils.ts` `getCardKey`, `::nexus`) and shows a "Nexus" tag, but Add Card no longer offers it (removed 2026-11-10): Nexus promos are their own catalog cards now |

## 4. How our catalog models it

`catalog/riftbound/cards/{id}`. The fields Riftbound adds are:
- `publicCode`: the printed code, the source of truth for suffixes.
- `setCode`.
- `cardType`: Unit, Spell, Gear, Legend, Battlefield, Rune.
- `tags`: champion tags, e.g. "Deceiver" → `["LeBlanc"]`. Search uses them.
- `tcgProductId`, `lowPriceNM` / `lowPriceNMFoil`. These are lowest listings in any condition and
  are never used for pricing (`lib/pricing.ts`).

Hand-added cards also carry `source: 'manual'` and `tcgGroupId`.

- **Variant classification** is one shared function, `lib/utils.ts` `riftboundVariantFlags()`. It
  re-derives Alt Art from "a/" and Overnumbered from number > set size in `publicCode`. It does not
  trust the rarity string alone, because UNL and VEN alt arts keep the base rarity on Riot's side.
  `riftboundInherentFoil()` (true for Alt Art / Star, false for Overnumbered) and
  `riftboundDisplayNumber()` ("92a", "SP6") build on it.
- **Sets** live in the registry `registry/main` `riftbound.sets` (`RiftboundRegistrySet`,
  `lib/api/registry.ts`). The registry is merged over `EMPTY_REGISTRY` (rule 22) and saved with
  `updateSetRegistry()` (rule 33). Cardex groups come from `cardexGroup`: "Main Sets", "Promos" and
  "Special". "Special" also holds the inventory-only "Other Special Cards" bucket. Per-set options
  are `tcgplayerOnly`, `tcgplayerNameFilter`, `tcgplayerProductIds`, `tcgplayerRarity` and
  `extraTcgplayerProducts`.
- **Placements** (`riftbound.placements`, `RiftboundPlacement`) record every auto-placed TCGplayer
  promo: set, reviewed, ignored, denied, `displayName`, `image`.
- **Hand overrides (rule 43):** 65 rarity overrides, 0 set overrides (2026-12-14). The set-override
  feature was first used here: Unleashed's Nexus Night "c" runes, which Riot files under
  Spiritforged.
- **Personal Collections** only support Lorcana and Riftbound (docs/catalog.md).

## 5. Card data source

`downloadRiftbound()` in `scripts/lib/catalog-sync.mjs` runs three fetches in parallel:

1. **Gallery scrape.** It fetches the gallery HTML, parses `__NEXT_DATA__` and finds the card
   array with `findCardsInNextData()`. Rarity comes from `publicCode`: `*/` → `Star`, `a/` →
   `Alt Art`, number > size → `Overnumbered`, otherwise Riot's label.
2. **Prices: `fetchRiftboundPrices()`.** It downloads each main set's tcgcsv group. Group ids
   come from the `TCGCSV_GROUPS` bootstrap (OGN 24344, SFD 24519, UNL 24560, OGS 24439) merged with
   the registry's `tcgcsvGroupId` (`getTcgcsvGroups()`), which now also holds VEN and RAD.
   - Rows are read by header name (`parseCsv`, rule 28).
   - Each row is keyed by `tcgKey()` (`scripts/lib/riftbound-tcgplayer.mjs`): `SET:num:regular |
     altart | over | star`, or `SET:spN`. The extNumber suffix and the set size decide the key, not
     just the number (rule 16).
   - On the catalog side, `catalogKey()` builds the same key from `publicCode`.
   - Runes (R-numbers) become their own cards here.
3. **`fetchTcgplayerOnlyRiftboundSets()`** builds the cards for sets marked `tcgplayerOnly`:
   - T1 Worlds Champion 2025 `T1` (group 24861).
   - Worlds Bundle 2025 `RWB` (24502).
   - Metal Cards `MTL` (24528, filter "(Metal)").
   - Nexus Night Grails `NXG` and Regional Promos `RGP`, both hand-picked productIds.
   - It also places `extraTcgplayerProducts` (the Nexus Night Runes) into their main sets via
     `placedExtraCard()`.

Then, in order:
- **Gallery rarity errors:** when the gallery and TCGplayer both name one of
  Common/Uncommon/Rare/Epic and disagree, TCGplayer wins (six Vendetta cards). Variant rarities are
  never touched.
- **Ultimates:** `isUltimate()` turns a TCGplayer "(Ultimate)" product's Overnumbered card into
  `Ultimate`.
- **Mis-numbered Signatures:** `signatureNumberFixes()` moves a Signature listed under another
  card's number to the number of the Overnumbered card with its name (Radiance Jarvan IV 179* →
  176*).
- **Signature stubs:** a Signature on TCGplayer but not in the gallery gets a stub `{set}-{num}-star`,
  cloned from the base card. When the gallery catches up, the stub is hidden (`supersededStubIds`).
- **Hand-added cards:** `linkRiftboundHandAdded()` links them to their TCGplayer product (§6).
- **New TCGplayer products:** `discoverRiftboundProducts()` reads the whole group list.
  - Promo-pool groups (promo, organized play, judge, prize): each uncovered numbered product is
    placed into the main set its denominator belongs to (`052/298` → Origins). Rarity `Promo`,
    id `tcg-{productId}`.
  - A new group with fewer than 60 numbered cards becomes a `tcgplayerOnly` set with
    `needsReview: true`.
  - Staff review both on Needs Review (`components/admin/PlacementsReview.tsx`,
    `POST /api/set-registry/placements`): Accept / Ignore / Deny / move / rename / choose a picture.
- **Left out on purpose:** sealed products (no extNumber), "(Oversized)" display cards and tokens.
- **Completeness:** 82.2% of cards have a TCGplayer product id (2026-12-14). The rest are mostly
  gallery cards whose key matched two products (`productId` set to null on a collision), unsold
  Signatures and hand-added cards.
- **New sets:** the gallery creates them with no code change. `runRiftboundSync()` (`app/api/sync/riftbound/sync.ts`) registers new set names and matches a tcgcsv group conservatively (`matchSetName()`, ≥90%). Anything uncertain goes to Needs Review. Admin Catalog → "Check Raw Source" diffs the raw gallery and CSV against the catalog, independent of `tcgKey()`.

### TCGplayer-only promo sets
Some real Riftbound products never appear on Riot's gallery, so the scrape can't create them. A
registry set with `tcgplayerOnly: true` + `tcgcsvGroupId` is built straight from that TCGplayer group
by `fetchTcgplayerOnlyRiftboundSets()` on every sync:
- One card per TCGplayer product (sealed products and "(Oversized)" display cards skipped), id
  `{setCode}-{productId}`, rarity `"Event Promo"` (or the set's `tcgplayerRarity`).
- Name = TCGplayer's base name plus the distinguishing part of its parentheticals ("Galio,
  Indefatigable (Signature Edition Bundle, Serial Numbered)"); parentheticals that only repeat the set
  name ("(Metal)") are dropped.
- Price = market price only (no lowest-listing fallback).
- Optional registry fields: `tcgplayerNameFilter` (only products whose name contains it),
  `tcgplayerProductIds` (exactly these products — a hand-picked set), `tcgplayerRarity`.
- These groups are kept out of the gallery price merge (`getTcgcsvGroups()` skips them), and their
  CSV is parsed as a whole with `parseCSVText()` because some product descriptions contain line
  breaks (rule 28).

What the current ones hold:

| Set | Code | Group | Contents |
|---|---|---|---|
| T1 Worlds Champion 2025 ("Promos") | `T1` | 24861 | 5 cards × Player Bundle / Signature Edition / Serial Numbered |
| Worlds Bundle 2025 ("Promos") | `RWB` | 24502 | 4 foil promos |
| Metal Cards ("Special") | `MTL` | 24528, filter "(Metal)", rarity "Metal" | 86: Best Of foil + Prize Wall non-foil printings |
| Nexus Night Grails ("Special") | `NXG` | 24528, picked by productId | The Nexus Night chase cards: GG EZ Teemo 197b/298, Lee Sin, Centered 151b/298, Mel, Newly Awakened 069b/166 |
| Regional Promos ("Special") | `RGP` | picked by productId | Boneshiver 118a/221 (Regional Qualifier), Poppy alt art 178a/219 (Unleashed Regionals) |

### Extra products placed in a main set
A main set's registry entry can list `extraTcgplayerProducts: [{ groupId, productIds, nameSuffix }]`
— TCGplayer products filed under another group that really belong to that set. `placedExtraCard()`
makes each one: id `{set}-{extNumber}` (lower-case), rarity "Promo", photo → the set's own alt-art
copy of the same card when TCGplayer has none. Used for the **Nexus Night Runes** (only in Nexus
Night packs), named "X Rune (Nexus Night)":
- Origins: `007b/298`-style (the "b" of the alt rune).
- Spiritforged: `R01c`–`R06c` (that set's "b" was already a different promo rune).
- Vendetta: `R01b`–`R06b`.

They are not in Nexus Night Grails on purpose. To add another, add a registry entry like those and
sync.

### Needs Review placements
`discoverRiftboundProducts()` runs on every Riftbound sync. It reads TCGplayer's whole group list
and skips the main sets' groups and any group a `tcgplayerOnly` set takes whole.
- **Promo "pool" groups** (already referenced by a set, or named promo / organized play / judge /
  prize): every numbered product nothing covers yet is placed into the main set its collector-number
  denominator belongs to (learned from the gallery's `publicCode`s), rarity "Promo", named
  `Base (parentheticals)` or `Base (Promo)` (`placementDefaultName()`). Tokens and unparseable
  numbers are recorded but left out.
- **Any other new group** with fewer than 60 numbered cards (a bundle) becomes a new `tcgplayerOnly`
  set in "Promos", `needsReview`, `source: 'auto-detected'`. Bigger groups are main sets the gallery
  will create; sealed-only groups are rechecked next sync.
- **Saved** to `registry/main` as `riftbound.placements` (`RiftboundPlacement`: `productId`,
  `groupId`, `setName | null`, `auto`, `reviewed`, plus the review fields below) and new
  `riftbound.sets`. The sync module writes these itself, so `sync.ts` reads the registry *after*
  `downloadRiftbound()`. A placed card's id is `tcg-{productId}` whatever set it's in; left-out
  ones are passed to `hideIds`.
- **Dry run:** `discoverRiftboundProducts(registry, gallery, undefined, { save: false })`.
- First run (2026-11-02) placed 172 backlog products (Organized Play, Promotional Cards, Judge
  groups).

Staff review them under Needs Review → "New Riftbound cards from TCGplayer"
(`components/admin/PlacementsReview.tsx`, `POST /api/set-registry/placements`). Pokémon, Lorcana
and One Piece reuse this same board for their promos (their case studies link here).
- **Per sync:** one node per sync that found cards (placements sharing `addedAt`); opening one shows
  its board.
- **Accept** marks it reviewed. **Ignore** (`ignored`) hides it; the next sync's discovery offers it
  again with a new `addedAt` (so in that sync's node), and `syncToFirestore({ unhideIds })` shows it
  again despite the staff-edit protection. **Deny** (`denied`) hides it and keeps it in
  `placements`, so discovery never offers it again; it can be recovered into `previousSetName` or
  any set. A placement with no set that's already reviewed (old "Leave out") counts as denied; an
  unreviewed one is "Couldn't place".
- **Move / rename:** move to any set or start a new one. `displayName` is the name the website
  shows (`placementCard()` applies it every sync; default = `placementDefaultName()`, duplicated in
  the route and the board).
- **Picture choice:** a placement's `image` (`'tcgplayer' | 'riot' | 'none'`; unset = TCGplayer's
  photo, else the same card's gallery art). `placementCard()` sets `keepImage` so no fallback
  overrides it. Only Riftbound offers "Riot art".
- **How edits land:** the placements route applies each edit to the catalog card directly and only
  drops its own server's catalog cache (`invalidateCatalogCache()`, no snapshot rebuild); every other
  server picks the change up through the `updatedAt` delta pull (rule 11). The board applies each
  change locally first (`applyLocal()`).

## 6. Prices

### Raw (ungraded)
TCGplayer `marketPrice` from tcgcsv. tcgcsv publishes around 20:05 UTC, so the 21:15 run picks up
the day's prices. How the sync slots prices in `downloadRiftbound()`:

| Card | `marketPrice` | `marketPriceFoil` |
|---|---|---|
| Regular | Normal market, else Normal low (listed, unsold), else foil | Foil market |
| Alt Art / Signature / SP | Foil market, else Normal | 0 |
| Signature stub | Foil, else Normal, else lowest listing (so a $500 card doesn't show $0) | 0 |
| TCGplayer-only / placed | Market only, no lowest-listing fallback (a serial-numbered card's ask is not a price) | 0 |

`lib/pricing.ts` `copyPrice()`: for Star / Overnumbered / Alt Art it takes `marketPrice ||
marketPriceFoil` whatever `isFoil` says. Otherwise a foil copy takes foil-else-base. A raw copy is
then multiplied by its condition's discount (rule 40).

- **A failed source never zeroes prices.** A set whose CSV fails goes into `failedSets`, and its
  cards are passed as `keepIds`, so they are left exactly as they were.
- **Stagnant cards** (rule 42, `scripts/lib/stagnant.mjs`): 7 are hand-priced (`priceSource:
  'manual'`, 2026-12-14). Staff price them on `/admin/stagnant` or with `npm run stagnant-prices`.
  A live price takes over by itself: TCGplayer first, else PriceCharting's ungraded price
  (`priceSource: 'pricecharting'` + `pcUrl`, always cited).
- **Bundles fold (2026-12-14 → repaired 2026-12-29):** TCGplayer folded the T1 Worlds Champion
  2025, x K/DA, Worlds Bundle 2025 and Secret Garden groups into one group, "Riftbound Bundles"
  (24977). The sync made a "Bundles" (RFTB) set of 27 duplicates and the originals stopped pricing.
  Admin Catalog → Riftbound → **Fix Bundles** (`lib/api/riftboundBundleRepair.ts`) points T1 /
  RXKDA / RWB at 24977 with `tcgplayerProductIds`, links the hand-added Secret Garden cards by
  `tcgProductId`, merges each duplicate into its original (`lib/cardMerges.ts`) and drops RFTB from
  the registry. If TCGplayer folds groups again, the same shape applies: point the set at the new
  group with its product ids, merge any duplicates.
- **Hand-added cards** (`scripts/lib/hand-added-tcgplayer.mjs` `matchHandAdded()`): each sync looks
  for the card across every Riftbound TCGplayer group. The match needs the same number with suffix
  and set size, the same name (or champion head-name), and a product not already taken.
  - One candidate: the card is linked (`tcgProductId`, `tcgGroupId`) and priced live from then on.
  - Several: listed on Stagnant prices (`sync_status/riftbound.handAddedMatches`) for staff to pick.
- **Unpriced:** 65 cards (3.7%) have no price, shown as no value. Mostly the CN/KR exclusives,
  unsold serial-numbered copies and brand-new promos.

### Graded (PriceCharting)
`scripts/pricecharting-sync.mjs` reads the `other-tcg-cards` list ("Riftbound", "Riftbound Promo"
under Other TCG Cards). It matches by the card's `tcgProductId`, or by the product id inside a
TCGplayer image URL. Set + name + number matching passed only 2 of 76 in its self-check, so for
Riftbound it only makes suggestions (staff link by hand under Graded links). 452 cards are
graded-priced (2026-12-14). Graded prices live in `graded_prices/riftbound`, never on the card
(rule 39).

### Price history
The generic daily catalog history (`scripts/lib/price-history.mjs`). Nothing is special for
Riftbound, except that a card whose key collided keeps its own history under its own id.

## 7. Images

- **Gallery cards:** Riot's Sanity CDN (`cmsassets.rgpub.io`), 744×1039 PNG of ~780 KB.
  `lib/cardImage.ts` asks the CDN for WebP (`fm=webp`, `w=` per size, q 80, full size q 90). An
  Origins #1 grid tile drops from 779 KB to 30 KB.
- **TCGplayer-sourced cards** use `tcgPhoto()` (`_in_1000x1000.jpg`). It returns `''` when
  `imageCount` is 0, because those thumbnails return 403 forever.
- **Fallbacks, in order:**
  1. Riot's art beats TCGplayer's for Runes the gallery lists.
  2. Signature stubs use the base card's art.
  3. Serial-numbered copies borrow their sibling's photo (`borrowMissingPhotos()`).
  4. Photoless Metal cards and placed promos use the original card's gallery art
     (`useGalleryArtForPhotoless()`).
  5. Staff can pin a placement's picture.
  6. Anything else shows the app-wide "No Image" card, `NO_CARD_IMAGE` (`lib/cardImage.ts`). Cardex
     tiles use it directly, and `components/layout/ClientWrapper.tsx`'s image error listener swaps
     it in for any card-CDN image that fails to load.
- **Coverage:** 99.3% have an image (12 missing, 2026-12-14). `catalog_meta/riftbound.brokenImageIds`
  tracks bad links (`npm run check-images -- riftbound`).

## 8. Sync and operations

- **Schedule:** `vercel.json` cron → `/api/cron/sync-prices` (16:00 and 21:15 UTC), which runs
  `runRiftboundSync()` alongside Pokémon, Lorcana and One Piece. `.github/workflows/sync-prices.yml`
  (09:00 and 21:00 UTC) is the backup.
- **Manual:** staff portal → Sync → Riftbound, or `npm run download-cards`. One run downloads the
  gallery, each main set's tcgcsv group, and every other Riftbound group for discovery and
  hand-added matching (cached per run by `tcgplayerRowCache()`). Its duration is not measured; it
  runs inside the cron's 5-minute budget.
- **Guards:**
  - `failedSets` → `keepIds`.
  - Stale Signature stubs are hidden.
  - Denied or ignored placements are passed as `hideIds`; returned ones as `unhideIds`.
  - Discovery and hand-added linking each catch their own errors and never fail the sync.
  - Writes go through `syncToFirestore()`, with staff-edit protection, `keepHandPrice()`, rarity /
    set overrides and the `updatedAt` stamp.
  - The sync status is saved to `sync_status/riftbound`. New rarities are flagged
    (`findNewRarities`).
- **When it fails:** "Gallery fetch failed" or "__NEXT_DATA__ not found" means Riot changed the page.
  Fix `findCardsInNextData()` and the field paths (`cardImage.url`, `set.value.id`,
  `rarity.value.label`, `cardType.type[0].label`, `tags.tags`). A tcgcsv failure is safe to leave
  for the next run.

### Adding a new set
Card data needs no code change: the gallery scrape picks up every card in `__NEXT_DATA__` whatever
its set, as soon as Riot adds it. The only piece that can need a hand is the set's TCGplayer group
id, for prices. Four routes in, from least to most manual:
1. **Admin Catalog → "New Set"** — fastest for a set with no tcgcsv group yet, or a curated/custom
   one; created with `tcgcsvGroupId: null`.
2. **Admin Catalog → "Check Raw Source"** — once a set exists, catches individual cards the scrape
   skipped, independent of whether the set-level sync worked.
3. **Sync** (staff portal or cron) — `runRiftboundSync()` registers the new set name and tries to
   match its tcgcsv group (`matchSetName()` in `scripts/lib/text-norm.mjs`, confident matches only).
   Anything uncertain goes to the staff portal's Needs Review instead of guessing.
4. **By hand** — find the group id at `https://tcgcsv.com/tcgplayer/89/` (a number like `24344`),
   then add or edit the set in the registry (`registry/main` `riftbound.sets`):

```json
{ "setName": "Vendetta", "setCode": "VEN", "releaseDate": "2026-07-31", "cardCount": 228,
  "cardexGroup": "Main Sets", "tcgcsvGroupId": 12345, "groupMatchConfidence": null,
  "needsReview": false, "source": "manual" }
```

- `setName` must exactly match the cards' `setName` (check in Admin Catalog, or
  `GET /api/sets?game=riftbound`).
- `tcgcsvGroupId` is merged over the `TCGCSV_GROUPS` bootstrap in `scripts/lib/catalog-sync.mjs`
  at run time by `getTcgcsvGroups()`, so no script edit is needed. `groupMatchConfidence` is what an
  automatic match scored (shown on Needs Review); `null` for a hand entry.
- `cardexGroup` must be one of the Cardex's labels ("Main Sets", "Promos", "Special"); a set in the
  registry is automatically "known".
- Then sync (`npm run download-cards` or the Sync button). No rebuild is needed: catalog data is live
  in Firestore.

## 9. Accuracy and tests

- `npm run test:riftbound-tcgplayer` (in CI, `checks.yml`) covers:
  - the key shapes: regular, altart, star, over, SP and token → null;
  - Heartsteel Overnumbered and Ultimate keyed by number;
  - a card at the last number staying regular;
  - the Jarvan IV Signature number fix.
  It passed on 2026-12-13.
- `npm run test:stagnant`: stagnant reasons, hand-price keeping and hand-added matching. Passed on
  2026-12-13.
- `npm run test:rarity`: overrides survive syncs.
- `npm run test:scan` and `npm run test:realscans`: real Riftbound phone scans on every deploy.
- **There is no `riftbound-source-report`.** Unlike Pokémon, One Piece and Yu-Gi-Oh!, nothing prints
  a read-only list of gallery ↔ TCGplayer mismatches. The closest is the staff portal's Check Raw
  Source.
- **Known mismatches:**
  - A key that two TCGplayer products share loses its product id (and its graded price).
  - Gallery-vs-TCGplayer rarity disagreements on the four regular tiers are settled for TCGplayer
    silently.
  - Radiance's Signatures needed a by-name fix.
- **Rating ★★★★☆:** every printing collectors chase is its own priced entry from TCGplayer.
  Promos rely on heuristic placement plus review, and the CN/KR exclusives can't be priced.

## 10. Scanner

Supported (`lib/scan/scanMatch.ts`, the Riftbound branch; `riftboundParts()` indexes `num/den`):
- **Reading the number:** it reads the "num/den" fraction plus a set token. A set hit scores 65.
- **Reprints:** a card in another set with the same code scores 59 (a Metal card prints
  "SFD • 193/221").
- **Signature:** `226*/219` gives +10 to the Signature and −10 to the others.
- **Promo mark:** "• P" after the number (`riftboundPromo`) gives +8 to promo, Nexus or judge
  cards and −8 to the rest.
- **Names:** Legend names with or without the champion prefix ("Master Yi, Wuju Bladesman") both
  match.
- **Picture AI:** the DINOv2 picture index (docs/scanner-ai.md) breaks ties between Alt Art and base
  cards (they look different) and between Overnumbered and Signature copies (nearly identical).
- **Results:** in the 180-scan check, Riftbound added 24 right and **0 wrong**, asked about 6, and
  missed none.
- **Weak spots:** prerelease promos (asked, the right card listed) and stamped copies that print no
  words.

## 11. Known gaps and ideas

- **No read-only source report.** A `riftbound-source-report` like `pokemon-source-report` would list
  gallery cards with no TCGplayer key, TCGplayer rows with no card, key collisions (lost product
  ids) and rarity disagreements before a new set's first sync. Today these surface only as $0
  cards or by eye.
- **The gallery is scraped, with a disguised browser User-Agent.** That is fragile, and it breaks
  the spirit of rule 28's "honest User-Agent" (which is written for tcgcsv). An honest UA, plus a
  test fixture of a saved `__NEXT_DATA__`, would make a layout change obvious in CI rather than in
  the cron.
- **Per-set lists in code (mostly harmless now).** Sorting: since 2026-12-14 a set `SET_ORDER` doesn't
  know (Legacy, 2027-01-29) sorts after the known ones by the registry's `releaseDate` — no code
  change needed. `TCGCSV_GROUPS` is only a bootstrap: the registry's `tcgcsvGroupId` values override
  and extend it. `SET_NAMES_MAP` is only the Rune name fallback when the gallery has no card of that
  set yet.
- **Key collisions drop the product id.** When two TCGplayer products share one key
  (`entry.productId = null`), the card loses graded prices and the stagnant check's live link.
  Logging these would show how many of the 17.8% without an id are collisions rather than true
  gaps.
- **Chinese copies.** `reports/Chinese Riftbound card data.md` found that Chinese Riftbound shares
  Riot's card ids and numbering with English, so it needs a language flag on the copy, not a second
  catalog. It also found that no legal price source exists for Chinese-only cards, so they would be
  "priced as English" with a label. Not built. Only the hand-added **Chinese/Korean Exclusives**
  (`CKX`, "Promos" group, added 2026-11-23) exist: cards printed only in Chinese or Korean, with no
  TCGplayer or PriceCharting listing (so no price) and not on Riot's per-language galleries either.
  It holds the Korean Ahri "Gumiho" OGN-303a and the Chinese Lunar Revel Irelia SFD-195a (moved from
  "Lunar Revel 2026").
- **The legacy `nexus` flag.** It still splits inventory identity, but users can no longer set it.
  Old flagged copies may sit apart from the real Nexus Night catalog card. A one-time review
  (relinking to the Nexus Night card) would tidy this. Read-only first, per the never-change-logged-cards rule.
- **Promo placement is a guess by denominator.** A promo whose denominator matches no main set, or
  a reprint numbered into a different set, lands as "Couldn't place" and needs staff. The review
  queue must actually be worked.
- **65 rarity overrides is a lot for 1,747 cards.** These are likely VEN/UNL alt arts or promo
  relabels. If a pattern shows (e.g. the gallery's labels for a set), fix it in the sync instead.

## 12. Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-08-02 | Riftbound is the first game: Riot gallery for cards, tcgcsv for prices | Riot has no API, but the gallery embeds every card; tcgcsv mirrors TCGplayer |
| 2026-08-06 | Check Raw Source diagnostic | To find cards the scrape silently skipped, independently of the sync's matching |
| 2026-08-08 | `nexus` flag on a user's copy | Nexus Night promo foils had no catalog card yet |
| by 2026-09-07 | "Showcase" split into `Alt Art` and `Overnumbered` (rule 18); Signature = `Star` | Collectors name them differently, and they price differently (foil-only vs one price point) |
| 2026-09-22 | Duplicate Signature stubs hidden once the gallery lists the real card | Stale stubs sat next to the real card with a duplicate price |
| 2026-10-09 | TCGplayer-only sets (Worlds bundles, Metal); hand-picked productIds | Real products Riot's gallery never lists |
| 2026-10-11 | `extraTcgplayerProducts`: Nexus Night Runes placed into main sets | They're numbered as that set's next Rune variant |
| 2026-10-12 | TCGplayer's rarity wins over the gallery's for the four regular tiers | Six Vendetta cards were wrong on Riot's side |
| 2026-11-02 | `discoverRiftboundProducts()` plus Needs Review placements | New promos used to need a code or registry edit; 172 backlog products were placed |
| 2026-11-10 | Add Card drops the Nexus toggle | Nexus promos are their own catalog cards |
| 2026-11-18 | Sync saves `tcgProductId` | PriceCharting graded prices match on it (35 → ~450) |
| 2026-11-23 | Above-the-set numbers match by number; `Ultimate` is its own rarity; Signature number fix | Radiance Heartsteel Overnumbereds and Ultimates sat at $0; Jarvan IV took Aphelios's price |
| 2026-11-23 | Chinese/Korean Exclusives (`CKX`) hand-added | Real cards with no English listing |
| 2026-11-24 | Hand-added cards auto-link to TCGplayer; stagnant prices page; first set override (UNL "c" runes) | The Owner's call: hand prices hand over to live ones |
| 2026-11-25 | A failed tcgcsv set leaves its cards unchanged (`keepIds`) | A failed download used to zero prices |
| 2026-12-16 | Cards priced Normal **and** Foil (Commons / Uncommons) are one search row with Finish chips in Add Card, not a second "✦ Foil" row; Alt Art / Signature / Overnumbered and foil-only Rares stay single rows (`lib/printings.ts`) | The Owner: "Fix Lorcana and Riftbound" |

## 13. Where the code lives

| File | What it does |
|---|---|
| `scripts/lib/catalog-sync.mjs` | `downloadRiftbound()`, `fetchRiftboundPrices()`, `catalogKey()`, `fetchTcgplayerOnlyRiftboundSets()`, `discoverRiftboundProducts()`, `linkRiftboundHandAdded()`, `placementCard()`, `useGalleryArtForPhotoless()` |
| `scripts/lib/riftbound-tcgplayer.mjs` (+ `.test.mjs`) | `tcgKey()`, `isUltimate()`, `signatureNumberFixes()` |
| `scripts/lib/hand-added-tcgplayer.mjs` | `matchHandAdded()`, `linkedHandCard()` (tests in `stagnant.test.mjs`) |
| `scripts/lib/stagnant.mjs` | `stagnantReason()`, `keepHandPrice()`, `livePriceFromPriceCharting()` |
| `scripts/lib/rarity-override.mjs` | Rarity and set overrides applied at every write |
| `app/api/sync/riftbound/sync.ts` / `route.ts` | `runRiftboundSync()`: new-set registration and tcgcsv group matching |
| `app/api/cron/sync-prices/route.ts`, `vercel.json`, `.github/workflows/sync-prices.yml` | Schedule |
| `app/api/admin/catalog/raw-source/route.ts` | Check Raw Source diff |
| `app/api/set-registry/placements`, `components/admin/PlacementsReview.tsx` | Needs Review for placed promos |
| `lib/api/registry.ts` | `RiftboundRegistrySet`, `RiftboundPlacement` |
| `lib/utils.ts` | `riftboundVariantFlags()`, `riftboundInherentFoil()`, `riftboundDisplayNumber()`, `RIFTBOUND_RARITY_LABELS`, `getCardKey()` (nexus) |
| `lib/pricing.ts` | `copyPrice()` Riftbound branch |
| `lib/api/catalog.ts` | `CARDEX_RARITY_ORDER` |
| `lib/cardImage.ts` | `cmsassets.rgpub.io` WebP resizing |
| `lib/scan/scanMatch.ts` | Riftbound scan matching |
| `scripts/pricecharting-sync.mjs`, `scripts/lib/pricecharting.mjs` | Graded and ungraded prices |
| `docs/quirks.md` #5, #16, #18, `reports/Chinese Riftbound card data.md` | Gotchas and the Chinese-copies research |
