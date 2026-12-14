# Digimon Card Game — case study

**Catalog key(s):** `digimon` · **Status:** Live since 2026-11-10
**Source type:** A — shared TCGplayer engine
**Last reviewed:** 2026-12-13 (scorecard 2026-12-14)

## 1. At a glance

| | |
|---|---|
| **Card list from** | TCGplayer category 63 through tcgcsv (`ProductsAndPrices.csv` per set). No check source: TCGplayer is the whole list |
| **Raw price from** | TCGplayer `marketPrice` per price sub-type (Normal → `marketPrice`, Foil → `marketPriceFoil`), once a day |
| **Printing prices** | Normal / Foil pair on each card. Alternate arts, SP, Rare Pull, Box Topper, Gold Border, Textured, Limited Foil, reprints and event stamps are separate TCGplayer products, so separate cards |
| **Graded prices** | PriceCharting `digimon-cards` list, matched by TCGplayer product id (`tcgProductId`) |
| **Images from** | TCGplayer CDN (`tcgplayer-cdn.tcgplayer.com/product/{id}_200w.jpg`), resized by `cardImage()` |
| **Card id** | `tcg-{productId}`, set on the first sync and never changed |
| **Sync** | Daily at 21:45 UTC (`.github/workflows/sync-tcgplayer-games.yml`, `npm run download-cards -- --only …,digimon,…`) plus the staff portal Sync button |
| **Scanner** | Yes. The printed code (`BT26-066`, starter `ST1-01`) is read from anywhere on the card. Versions that share a code tie, and the picture or the person picks |
| **Live numbers** (2026-12-14) | 9,660 cards · 106 sets · 97.3% priced · 95.1% with image · 280 graded-priced |
| **Accuracy** | ★★★★☆ — every TCGplayer product is its own priced card. The known corners are ~30 rarity mislabels copied from TCGplayer and 477 pre-release cards with no photo |
| **Ease of data** | ★★★★★ — one feed, no matching, and new sets appear by themselves |
| **Biggest risk** | TCGplayer's own `Rarity` field is taken as-is and frozen on the first sync. A mislabel ("Secret Rare" on an `SR` card) shows wrong until staff override it |

## 2. The game in brief

The Digimon Card Game is Bandai's playable TCG based on the Digimon franchise. It launched in Japan in
April 2020 (Start Decks ST-1 / ST-2), with the English edition following in early 2021
([Wikimon](https://wikimon.net/Digimon_Card_Game)). TCGplayer dates its first English listings
2020-01-24, which is a listing date, not a release date. Players build a 50-card deck and a separate
Digi-Egg deck, then digivolve Digimon level by level.

Release rhythm, read from TCGplayer's set list on 2026-12-13:
- **Main boosters (BT)**: about four a year (BT-24 Time Stranger, BT-25 Dual Revolution, BT-26 Timeless Bonds, BT27
  Ignition of X in 2026). Each comes with a **Release Event / Pre-Release** card set.
- **Extra / theme boosters (EX)**: about three a year (EX-11 to EX-13 in 2026, EX-14 listed for January 2027).
- **Starter / Advanced decks (ST, now BD/ED)**: two or three a year. Each has its own event cards.
- **Special products**: Release Special Boosters (1.0 / 1.5 / 2.0 / 2.5), Resurgence Booster
  (RB-01), Advanced Booster (AD-01), Limited Card Packs (LM-xx), Revision Pack, Demo decks.
- **Promos (P-xxx)**: tournament packs, event packs, regionals, magazines.

We cover **English singles only** (owner's scope, 2026-11-10). Japanese printings are not carried.

## 3. How the cards are structured

### Set and card numbering
A printed number reads **`{set}-{number} {rarity}`**, e.g. `BT4-084 R`: booster 4, card 84, Rare. The
rarity letter is printed next to the number.
- Boosters and extra boosters use three digits: `BT1-084`, `EX3-060`, `RB1-012`, `AD1-…`, `LM-…`.
- Starter decks use **two** digits: `ST1-01`, `ST17-12`. The newest starters print `ED01-10`.
- Promos: `P-001` … `P-191`.
- The **set code TCGplayer gives a set** has a hyphen and padding (`BT-04`, `EX-13`, `D-PR`), but the
  **printed** code has neither (`BT4-…`). Our `set` field takes TCGplayer's abbreviation. Our `number`
  field takes the printed code.
- Digimon has no "overnumbered" idea. Versions (alternate art, SP…) **share the base card's
  number**, so `BT27-035` is printed on the plain Ultimate Rare, its Alternate Art and its SP.
- A pre-release / release-event set repeats the booster's numbers with an event stamp.
  TCGplayer gives some of these the same abbreviation as the booster (both Timeless Bonds sets are
  `BT-26`).

### Rarity ladder
| Code / name | What it is | How you spot it | Roughly how rare |
|---|---|---|---|
| C — Common | Base cards | `C` after the number; not foil | ~7 per 12-card pack |
| U — Uncommon | Base cards | `U` | ~3 per pack |
| R — Rare | Foil rare slot | `R`; foil | ~1–2 per pack |
| SR — Super Rare | Chase-level foil | `SR` | Several per box |
| SEC — Secret Rare | Top rarity of a normal booster | `SEC` | About 1 per box or less |
| UR — Ultimate Rare | Newest boosters only (BT-25, BT-26, BT27, EX-12, EX-13) | `UR` | Not published |
| P — Promo | Outside boosters | `P-xxx` number, `P` | Event / product dependent |
| Special Rare (SP) | TCGplayer's label for the "(SP)" special-art version of an SR / UR / SEC | Shares the base card's number; TCGplayer name ends "(SP)" | Very rare (often $250+) |

Pull rates aren't published by Bandai. The per-pack shape above comes from fan guides
([delightfultcg](https://delightfultcg.com/blogs/articles/digimon-card-rarity-tiers-explained)).

**What our catalog stores.** It keeps TCGplayer's long rarity names. The scorecard (2026-12-14) has
Uncommon 2,404 · Rare 2,193 · Common 2,056 · Promo 1,321 · Super Rare 1,304 · Secret Rare 277 ·
Special Rare 46 · Ultimate Rare 41 · None 18. Two of these need reading carefully:
- **Promo 1,321** includes ~650 event-stamped copies of booster cards. TCGplayer files a pre-release
  `BT4-096 R` as "Promo", while the printed letter says R.
- **None 18** are box-promotion and similar cards TCGplayer lists without a rarity.

**Mislabels.** On 2026-12-13, 678 TCGplayer products had a printed rarity letter that differed from
their `Rarity` field. About 647 are the event-stamped "Promo" cases above. About 31 are plain mistakes, for example
`BT27-067 SR` "Artiomon" is labelled **Secret Rare** and `BT26-075 R` "ScourgeChiropmon" is labelled **Super Rare**.
We copy TCGplayer's field, so these show wrong.

Note: Digimon's **SR = Super Rare** and **SEC = Secret Rare** match One Piece. They don't match the Kayou
MLP TCG's SR (Silver Rare), and Yu-Gi-Oh!'s "Secret Rare" is a foil treatment
(see [rarity-glossary.md](./rarity-glossary.md)).

### Variants and printings
TCGplayer adds a bracketed tag to the product name for a version. Counts from TCGplayer's product names
on 2026-12-13:

| Version (TCGplayer tag) | What it is | In our catalog |
|---|---|---|
| Alternate Art (900) | Parallel art of the same card and number | Separate card, `variant: "Alternate Art"` |
| Limited Foil (266) | Foil printing from a limited product | Separate card |
| Reprint (190) / Resurgence Booster Reprint (84) | The same card reprinted in a later product | Separate card (in the later set) |
| Box Topper (106) | Box-topper versions | Separate card |
| Rare Pull (64) | Very rare version (the chase "Rare Pull" in newer boosters) | Separate card |
| Gold Border (61) | Gold-bordered reprint (e.g. AD-01) | Separate card |
| SP (59) | Special-art version, TCGplayer rarity "Special Rare" | Separate card |
| Textured (52), Foil (42) | Finish versions sold as their own product | Separate card |
| Event / regionals labels | "2024 Regionals Champion", "Event Pack 3", "Official Tournament Pack Vol.3"… | Separate promo cards |
| **X Antibody** (253) | **Part of the Digimon's name**, not a version ("Omnimon (X Antibody)") | Kept in `name` (`keepInName`) |
| Normal vs foil of one product | The same product in two finishes | One card, `marketPrice` + `marketPriceFoil` |

## 4. How our catalog models it

Each card is a doc at `catalog/digimon/cards/tcg-{productId}`. The id is TCGplayer's product id, set once. An existing card
**never changes what it shows**: on every later sync, `buildTcgplayerCatalog()` keeps the stored `name`, `number`,
`set`, `setName`, `rarity`, `variant` and photo, and only the prices refresh. Fields, from
`cardFromProduct()` in `scripts/lib/tcgplayer-games.mjs`:
- `name`: the printed name. Trailing `(…)` groups move to `variant` (`splitName()`), except
  `(X Antibody)`. A number TCGplayer appends to the name ("MetalTyrannomon - BT2-046") is dropped
  when it equals the card's number (`dropNumberSuffix()`).
- `number`: TCGplayer's `Number` with the glued rarity removed (`"BT26-066 C"` → `"BT26-066"`), set by the
  `number` setting `(n) => n.split(/\s+/)[0]`.
- `set`: TCGplayer's set abbreviation (`BT-26`), else the number's prefix, else the set name (`setCodeOf()`).
- `rarity`: TCGplayer's `Rarity` text, verbatim.
- `color`: TCGplayer's `Color` (the `extras` setting). `cardType` comes from `CardType`.
- `tcgProductId`, `tcgGroupId`.
- Price fields `marketPrice`, `marketPriceFoil`, `lowPriceNM`, `lowPriceNMFoil` (the low prices are never used
  for pricing — see section 6).

**Sets and the Cardex.** `downloadTcgplayerGame()` writes `catalog_meta/digimon.sets`, one entry per
TCGplayer group. Each set's `setType` comes from `setTypeOf()` and the Digimon `setTypes` regexes:
- `promo` matches promotion, pre-release, release event, celebration event, demo deck and revision pack.
- `starter` matches starter deck and premium deck set.
- `special` matches limited card pack, special booster, resurgence, classic collection, alternative being and advanced booster.
- Anything else is `booster`.

The Cardex groups these as "Booster Sets", "Special Boosters & Packs", "Starter Decks" and
"Promos & Events" (`setTypeLabels`; `META_SET_GAMES`). Staff can add custom sets in the registry.

**Rarity display.** Digimon has no `RARITY_LABELS_BY_GAME` entry. The long names are shown as stored.
Sort order comes from `CARDEX_RARITY_ORDER` in `lib/api/catalog.ts`:
- Common 0, Uncommon 1, Rare 2, Promo 8
- Super Rare 120, Secret Rare 122 and Ultimate Rare 123 (shared with Yu-Gi-Oh!)
- Special Rare 190

The game colour is `#e07b1a` (`lib/types.ts`).

**Hand overrides (rule 43).** Staff can set `rarityOverride` / `setOverride` in Admin Catalog. That is
the fix for TCGplayer's mislabels. The scorecard shows 0 overrides today.

## 5. Card data source

`fetchTcgplayerCategory('digimon')` in `scripts/lib/catalog-sync.mjs` works in four steps:
1. It reads `tcgcsv.com/tcgplayer/63/groups`. If fewer than **80** sets come back (`minGroups`), it refuses to sync.
2. It downloads each set's `ProductsAndPrices.csv`, 12 at a time with 3 tries each, parsed by header name (rule 28).
3. If more than 10% of sets fail, it aborts.
4. `planTcgplayerGame()` reads the existing catalog and passes both to `buildTcgplayerCatalog()`.

**Single vs sealed.** A product is a single if it has a `Number` or a `Rarity` (`isSingle()`), so
sealed boxes and packs drop out. Two of TCGplayer's 108 groups (Premium Deck Set, the Yukinamon event
set) had no singles on 2026-12-13, which leaves the scorecard's 106 sets.

**Completeness.** It is exactly TCGplayer's list: 9,660 singles on tcgcsv on 2026-12-13, which is the
scorecard's 9,660. There is no second card list to check against. `npm run tcgplayer-games-report -- --only digimon`
checks fields, duplicates, price coverage and that no existing card would change.

**New sets** arrive by themselves once TCGplayer lists them, often weeks before release with no
prices or photos. EX-14 Malevolent VII was listed for 2027-01-22 with 2 cards on 2026-12-13.

## 6. Prices

### Raw (ungraded)
- Each CSV row is a product × sub-type. `priceFieldsOf()` puts any sub-type matching
  `/foil|holo/i` into `marketPriceFoil` and the rest (`Normal`) into `marketPrice`. On 2026-12-13 Digimon had
  3,647 Normal rows and 6,264 Foil rows (Rares and up are foil). 6,170 cards carry a foil price (scorecard).
- `copyPrice()` in `lib/pricing.ts` uses the classic pair. For a foil copy that is `foil || base`; for any other copy it is
  `base || foil`. A foil-only version therefore prices correctly without a foil flag. A raw copy is then
  discounted by condition (rule 40). The Cardex grid uses `nearMintPrice()`.
- `lowPriceNM*` is TCGplayer's lowest listing in **any** condition and is never used for a price.
- **A price TCGplayer lacks today keeps its last value** (`mergePrices()`). That's why the scorecard's
  97.3% (9,400 cards) is slightly above the 9,375 that had a market price on tcgcsv on 2026-12-13.
- **Unpriced cards** (about 260) are mostly new event sets before their first sales (Ignition of X
  Release Event Cards: 20 of 48 priced) and old one-off promos. Each still has a `tcgProductId`, so it isn't
  "stagnant" (`stagnantReason()` in `scripts/lib/stagnant.mjs`) and PriceCharting's ungraded price doesn't
  fill it. It shows no price until TCGplayer records a sale. Staff can price one by hand (rule 42).
- All 9,660 cards have `priceSource` tcgplayer (scorecard). No manual or backup prices.

### Graded (PriceCharting)
- The daily PriceCharting job (`scripts/pricecharting-sync.mjs`, `.github/workflows/sync-graded-prices.yml` at
  10:30 UTC) downloads the `digimon-cards` list. That list isn't on PriceCharting's download page but works (added 2026-11-18).
- Rows match to our cards by `tcgProductId`, and the result is written to `graded_prices/digimon`.
- **280 cards** are graded-priced (scorecard 2026-12-14), mostly chase SEC / SP / Alternate Arts.
- Backup matching by set + name + number only switches on for a catalog whose daily self-check passes
  (`backupAllowed()`).
- Graded prices are shown only when graded pricing is switched on (`GRADED_PRICES`), and always with the citation (rule 39).

### Price history
`syncToFirestore()` → `writeDailyPriceHistory()` records each day's prices in
`price_history/digimon/months/*`, like every catalog. Nothing is special to Digimon. A kept price (above) is
recorded again unchanged.

## 7. Images

- The `imageUrl` is TCGplayer's product photo (`…/product/{id}_200w.jpg`). `cardImage()` swaps the size per use:
  `200w` for thumb, `in_400x400` for grid, `in_1000x1000` for full.
- A product TCGplayer hasn't photographed (`imageCount` 0) is stored with an empty `imageUrl` and shows the
  No Image card. A later sync fills it in (`old.imageUrl || fresh.imageUrl`).
- **9,183 of 9,660 have an image (95.1%).** The 477 without one are almost all whole **pre-release /
  release-event sets** TCGplayer never photographed:
  - Great Legend, Battle of Omni and Double Diamond Pre-Release (56 each)
  - Release Special Booster 2.5 Celebration Event (76 of 79)
  - Timeless Bonds Release Event (47 of 49) and Ignition of X Release Event (48 of 48)
  - scattered promos and demo-deck cards

  The 2021 ones will likely never get photos. The 2026 ones usually fill in within weeks.
- No per-sync image HEAD checks (`checkImages: false`). `npm run check-images -- digimon` exists for a manual sweep.

## 8. Sync and operations

- **Schedule:** daily at **21:45 UTC** (`sync-tcgplayer-games.yml`, after tcgcsv publishes ~20:05 UTC). It runs
  `npm run download-cards -- --only swu,gundam,fab,digimon,palworld,cyberpunk`. Digimon is **not** in the
  twice-daily cron (`app/api/cron/sync-prices/route.ts`).
- **By hand:**
  - CLI: `npm run download-cards -- --only digimon`, the reliable path.
  - Staff portal: Catalog → Sync → Digimon (`app/api/sync/digimon/route.ts`, `maxDuration` 300). It downloads ~108 sets and **may outrun the function limit**.
    Writes already made are kept.
- **Guards:**
  - Fewer than 80 sets → no sync.
  - More than 10% of sets failing → no sync.
  - A set that failed this run keeps its `catalog_meta` entry from last time.
  - `syncToFirestore()` never deletes a card, skips cards staff edited since the last bulk sync, and writes only changed fields.
- **Status:** each run writes `sync_status/digimon`, shown on the staff Sync panel. A failed workflow emails the
  repo owner.
- **When it fails:** run `gh run view` on the workflow to see why. Usually tcgcsv is down or slow. Re-run the
  workflow or the CLI. A partial download aborts safely.

## 9. Accuracy and tests

- `npm run test:tcgplayer-games` (`scripts/lib/tcgplayer-games.test.mjs`, in CI) covers Digimon specifically:
  - `(X Antibody)` stays in the name, including `"BeelStarmon (X Antibody) (Textured)"`.
  - `"Agumon (Alternate Art)"` splits to name + version.
  - The rarity letter is dropped from `"BT26-066 C"` and `"ST17-01 U"`.
  - Set types: event cards → promo, starter, Limited Card Pack → special, Ignition of X → booster.
- `npm run tcgplayer-games-report -- --only digimon` is read-only. It plans the sync and checks fields,
  duplicate ids, per-set price coverage, outliers above $2,000, and that **no existing card would change**.
  It also prints a seeded sample with TCGplayer links to check by hand.
- **Known mismatches:**
  - TCGplayer `Rarity` versus the printed letter (section 3): ~31 real mislabels.
  - Event cards are filed as Promo.
  - None of this is checked automatically.
- **Why ★★★★☆:** every printing TCGplayer sells is its own priced card (97.3%). The corner is
  rarity labels and photos copied from TCGplayer, with no second source to catch them.

## 10. Scanner

- **Supported.** In `lib/scan/scanMatch.ts`, Digimon is a `DASH_CODE_GAMES` game. Dash codes like
  `BT26-066` are read from anywhere on the card (the Yu-Gi-Oh! code reader, `clues.ygoCodes`). A second
  pattern catches the two-digit starter numbers (`ST1-01`, `ST17-12`). An O read for a 0 is accepted.
- A code hit scores 60 for every catalog card with that number. Alternate Art, SP, Rare Pull, Box Topper,
  reprints and event copies all share the number and **tie**. The picture AI or the person then picks
  (`decide.ts`: the picture never adds a card on its own, rule 38).
- **Picture AI:** Digimon is in the fingerprint index (`scripts/scanner-index.mjs` `CATALOGS`). The model
  was never trained on Digimon, but it scored 96% top-1 on synthetic shots of untrained games
  (`docs/scanner-ai.md`).
- **No real Digimon scans** are in `npm run test:realscans` (`scripts/scanner-realscans.json`).
- **Weak spots:**
  - The 477 cards with no photo have no fingerprint, so their event-stamped versions can only be told
    apart by the person.
  - Alternate arts printed with the same number depend wholly on the picture.

## 11. Known gaps and ideas

- **Rarity comes only from TCGplayer's field and is frozen on the first sync.** About 31 cards show the wrong
  rarity, and a later TCGplayer fix never reaches us, because existing cards keep `rarity`. Idea: derive the rarity
  from the printed letter `cleanNumber()` currently throws away (`C/U/R/SR/SEC/UR/P`). Then either store it as a
  `printedRarity` or list the disagreements in the report so staff can set `rarityOverride`.
  This matters for the Cardex rarity filter and badge progress.
- **The ~650 event-stamped copies are labelled "Promo"** while the card prints R/U/C. That is arguably
  right for collectors (they *are* event promos), but the rarity filter can't find "all Rares including
  pre-release stamps". Decide one rule and write it down.
- **The 477 cards without a photo will never fill in** for the 2021 pre-release sets. Idea: fall back to the
  base card's photo (same number, non-event set) with an "event stamp not shown" note. Staff could also upload
  photos through Admin Catalog.
- **Stale kept prices.** `mergePrices()` keeps a price forever if TCGplayer drops it, and nothing records
  its age. A delisted card can show a months-old price as current. Idea: stamp `priceAt` per card and
  flag prices older than N days.
- **The staff Sync button can time out** on ~108 sets. It's harmless, since writes are kept, but it looks
  like a failure. The workflow/CLI is the real path. A per-set resume would fix it.
- **No rarity labels or colours tuned for Digimon.** "Ultimate Rare" and "Special Rare" sort by Yu-Gi-Oh!'s
  numbers (123 and 190), and Promo sorts between Rare and Super Rare.
- **No real-scan fixtures.** Adding 5–10 real phone scans (one alternate art, one starter `ST` card)
  would protect the dash-code reader.

## 12. Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-11-10 | Digimon added on the shared TCGplayer engine (tcgcsv 63), English singles only, id `tcg-{productId}` (commit 5bb0775) | No free Digimon card database. The owner asked for Digimon with SWU, Gundam, FaB and Palworld |
| 2026-11-10 | `(X Antibody)` kept in the name; the glued rarity letter dropped from the number | It is part of the Digimon's printed name. The number should match the card |
| 2026-11-10 | Add Card's Foil checkbox removed for every game: foil is picked from search's foil row or the version's own card (da2d0fe) | Most foil versions are their own TCGplayer product |
| 2026-11-10 | Daily job at 21:45 UTC (`sync-tcgplayer-games.yml`), not the twice-daily cron | ~280 set downloads across the six games are too long for the cron |
| 2026-11-18 | PriceCharting `digimon-cards` list added, matched by `tcgProductId` | Graded prices for chase cards |
| 2026-11-24 | PriceCharting ungraded prices may price *stagnant* cards (all games) | Cards with no live price. Digimon's unpriced cards have TCGplayer ids, so they don't qualify |
| 2026-11-25 | Price/history review: a failed source never zeroes prices; last prices kept (a4f0bed) | Never show $0 because of a bad run |

## 13. Where the code lives

| File | What it does |
|---|---|
| `scripts/lib/tcgplayer-games.mjs` | The shared engine; `TCGPLAYER_GAMES.digimon` is this game's settings block |
| `scripts/lib/tcgplayer-games.test.mjs` | Unit tests (`npm run test:tcgplayer-games`) |
| `scripts/lib/catalog-sync.mjs` | `fetchTcgplayerCategory`, `planTcgplayerGame`, `downloadTcgplayerGame`, `downloadDigimon`, `syncToFirestore` |
| `scripts/tcgplayer-games-report.mjs` | Read-only checks (`npm run tcgplayer-games-report -- --only digimon`) |
| `.github/workflows/sync-tcgplayer-games.yml` | Daily sync, 21:45 UTC |
| `app/api/sync/digimon/route.ts`, `app/api/prices/digimon/route.ts` | Staff Sync button; live prices for a user's cards |
| `lib/api/tcgplayerGameRoutes.ts` | Shared sync and price handlers behind those routes |
| `lib/api/tcgplayerGames.ts` | Set list (`catalog_meta/digimon`), search, display name (`name (variant)`) |
| `lib/api/search.ts` | Search rows: Normal / foil-only rows for the TCGplayer games |
| `lib/pricing.ts` | `copyPrice()`: the classic Normal / Foil pair |
| `lib/api/catalog.ts` | `CARDEX_RARITY_ORDER` (Digimon's Special Rare; shared names) |
| `lib/types.ts` | `TCGPLAYER_SOURCED_GAMES`, label and colour |
| `lib/scan/scanMatch.ts` | Dash-code and starter-code readers, `DASH_CODE_GAMES` |
| `scripts/pricecharting-sync.mjs`, `scripts/lib/pricecharting.mjs` | Graded prices (`digimon-cards`) |
| `scripts/lib/stagnant.mjs` | Which cards count as stagnant (PriceCharting ungraded / hand prices) |
