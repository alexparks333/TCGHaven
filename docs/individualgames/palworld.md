# Palworld OFFICIAL CARD GAME — case study

**Catalog key(s):** `palworld` · **Status:** Live since 2026-11-10
**Source type:** A — shared TCGplayer engine
**Last reviewed:** 2026-12-13 (scorecard 2026-12-14)

## 1. At a glance

| | |
|---|---|
| **Card list from** | TCGplayer category 91 through tcgcsv (`ProductsAndPrices.csv` per set). No check source |
| **Raw price from** | TCGplayer `marketPrice` per sub-type (Normal → `marketPrice`, Foil → `marketPriceFoil`), once a day |
| **Printing prices** | Normal / Foil pair on each card. Parallels (SR, OSR, SP, SSP, TSR, TSP), **2nd Edition** reprints and the serial-numbered card are separate TCGplayer products, so separate cards |
| **Graded prices** | PriceCharting `other-tcg-cards` list, matched by `tcgProductId`. **0 cards today**: few Palworld rows carry a TCGplayer id and there are no graded sales yet |
| **Images from** | TCGplayer CDN, resized by `cardImage()` |
| **Card id** | `tcg-{productId}`, set on the first sync and never changed |
| **Sync** | Daily at 21:45 UTC (`.github/workflows/sync-tcgplayer-games.yml`) plus the staff portal Sync button |
| **Scanner** | Yes. The printed code (`EBP01-001`) is read anywhere. A suffixed version (`EBP01-095SP`) is found by its base code and ties with the base card |
| **Live numbers** (2026-12-14) | 744 cards · 9 sets · **64% priced** · 100% with image · 0 graded-priced |
| **Accuracy** | ★★☆☆☆ — the cards are right but prices are thin: 267 of 744 cards have no TCGplayer market price |
| **Ease of data** | ★★★★★ — one small feed, no matching, and new sets appear by themselves |
| **Biggest risk** | A collector logs a **2nd Edition** copy (a separate, unpriced card) and sees $0, with no fallback price |

## 2. The game in brief

The Palworld OFFICIAL CARD GAME is a playable TCG by **Bushiroad**, licensed from Pocketpair's survival
game Palworld ([Pocketpair](https://pocketpair.jp/en/news/bushiroad-announces-palworld-official-card-game/)).
It launched worldwide on **30 July 2026** in English, Japanese and Simplified Chinese at the same time
([Anime News Network](https://www.animenewsnetwork.com/press-release/2026-01-12/announcement-of-palworld-official-card-game-scheduled-for-release-on-july-30-2026/.232978)).
Players deploy Pals and pay for them with **Soul** cards drawn from a separate soul deck
([palworld.wiki.gg](https://palworld.wiki.gg/wiki/Palworld_Official_Card_Game)). Booster boxes hold 12 packs
of 7 cards.

The release rhythm is roughly one booster (BP) per quarter, each with paired **Trial Decks** (TD). Read
from TCGplayer's set list on 2026-12-13:

| TCGplayer set | Code | Released | Singles |
|---|---|---|---|
| BP01: Dawn of Palpagos | BP01 | 2026-07-30 | 324 (162 + 162 "2nd Edition") |
| TD01 Red•Blue / TD02 Green•Purple | TD01 / TD02 | 2026-07-30 | 39 / 38 |
| Palworld Promo Cards | PR | 2026-07-30 | 56 |
| Palworld Prototype Cards | PW_PC | 2026-07-30 | 16 (15 without number or rarity code) |
| Sleeve and Card Set Vol. 1 | ESS01 | 2026-10-16 | 10 |
| BP02: Legends Awaken | BP02 | 2026-10-30 | 165 |
| TD03 Red•Green / TD04 Blue•Purple (Eternal Ascent) | TD03 / TD04 | 2026-12-18 (presale) | 48 / 48 |
| BP03: Eternal Ascent | BP03 | 2027-01-29 | 0 (only sealed listed so far) |

That is 10 TCGplayer groups, 9 with singles (scorecard: 9 sets). We cover **English singles only** (owner's scope,
2026-11-10).

## 3. How the cards are structured

### Set and card numbering
TCGplayer's number reads **`E{set}-{number}{rarity suffix}`**:
- `EBP01-001` is English, Booster Pack 01, card 001. `ETD04-003` is Trial Deck 04, card 3.
- Promos are `EPR-017`. Numbered Soul promos are `ESOUL-004`.
- A **parallel** keeps the base number and adds its rarity: `EBP01-095SP`, `EBP01-027OSR`, `EBP01-001SSP`,
  `ETD04-003TSR`. So `EBP01-001` is printed on the base card, its SSP and its serial-numbered version.
- Fan guides write the same codes without the `E` (`BP01-001SSP`,
  [tcgstacked](https://www.tcgstacked.com/guides/palworld-tcg-rarities)). We store TCGplayer's form, and whether
  the `E` is printed on English cards isn't verified.
- **2nd Edition** reprints keep exactly the 1st Edition's number.
- The Prototype cards and the "Soul (SSS)" chase cards have **no number** (17 cards in all).

### Rarity ladder
| Code / name | What it is | How you spot it | Roughly how rare |
|---|---|---|---|
| C — Common | Base | `C` | Most of a pack |
| U — Uncommon | Base | `U` | Several per pack |
| R — Rare | Base | `R` | ~1 per pack |
| RR — Double Rare | Base, the top base rarity | `RR` | ~4 per box (community estimate) |
| SR — Super Rare | Parallel of a base card (30 in BP01 and in BP02) | `SR` suffix; foil | A few per box |
| OSR — Over Super Rare | Parallel; effectively the "box card" | `OSR` suffix | ~1 per box |
| SP — Special parallel | Alt-art parallel | `SP` suffix | ~1 per 2 boxes |
| SSP — Super Special parallel | Top alt-art parallel (4 in BP01, 5 in BP02) | `SSP` suffix | ~1 per 5 boxes ($100–$500) |
| SSS — Soul | A chase **Soul** card, one design per booster | "Soul (SSS)"; no number in BP01 | Rarest pull ($2,368 market, BP01) |
| TD — Trial Deck | Trial-deck cards | `TD` | Fixed deck contents |
| TDR | TCGplayer's code for the trial-deck lead cards that have a TSP parallel | `TDR` | 2 per deck |
| TSR — Trial Deck Super Rare | Trial-deck parallel | `TSR` suffix | 1 guaranteed per deck |
| TSP — Trial Deck Super Parallel | Top trial-deck parallel | `TSP` suffix | 1 guaranteed per deck |
| PR — Promo | Promos | `EPR-` / `ESOUL-` number | Events, products |
| Serial Numbered | A stamped, limited version ("Jormuntide Ignis - Savage Lava Dragon (Serial Numbered)", `EBP01-001`) | Serial stamp | Tiny print run ($3,000 market) |

**Sources.** Bushiroad publishes no pull rates. The box rates above are TCGTalk's 60-pack sample, flagged
small by its author ([TCGTalk](https://tcgtalk.com/guides/dawn-of-palpagos-pull-rates)). Names and parallel
counts come from [tcgstacked](https://www.tcgstacked.com/guides/palworld-tcg-rarities). "TDR" isn't spelled
out by any source found. Treat it as TCGplayer's code.

**What our catalog stores** (scorecard 2026-12-14, completed from tcgcsv 2026-12-13): TD 109 · C 102 · SR 90 ·
U 90 · R 77 · PR 57 · TSR 52 · OSR 51 · SP 37 · RR 36 · None 15 · SSP 13 · TSP 8 · TDR 4 · SSS 3.
- These are TCGplayer's codes verbatim.
- "None" is the 15 Prototype cards.
- The SR, OSR, SP and SSP counts include the 2nd Edition reprints.

**Codes that mean different things elsewhere.** Palworld's **SR** (Super Rare) matches One Piece's. Its
**SP** here is a parallel, not Digimon's "Special Rare" product label. Its **RR** is not Pokémon's Double Rare
ex. See [rarity-glossary.md](./rarity-glossary.md).

### Variants and printings
| Version | In our catalog |
|---|---|
| Parallels: SR / OSR / SP / SSP / TSR / TSP (`… (OSR)`) | Separate card. The tag goes to `variant` and also stays in `rarity` |
| **2nd Edition** (`… (2nd Edition)`, 162 in BP01, every rarity) | Separate card, `variant: "2nd Edition"` (or `"SP · 2nd Edition"`). Same number as the 1st Edition |
| Serial Numbered | Separate card |
| Soul (SSS), Soul promos (`ESOUL-…`, e.g. "Masters League 1st Place", "Bushiroad EXPO 2026") | Separate cards |
| Prototype cards | Separate cards, no number, rarity "None" |
| Normal vs foil of one product | One card, `marketPrice` + `marketPriceFoil` (275 cards carry a foil price) |

## 4. How our catalog models it

**The shared engine, in one paragraph.** Six games (Star Wars: Unlimited, Gundam, Flesh and Blood,
[Digimon](./digimon.md), Palworld, [Cyberpunk](./cyberpunk.md)) are built by one pure module,
`scripts/lib/tcgplayer-games.mjs`, with a settings block per game in `TCGPLAYER_GAMES` (rule 37):
- One TCGplayer product becomes one card, `catalog/palworld/cards/tcg-{productId}`.
- A trailing `(…)` in the product name becomes `variant`.
- The number is TCGplayer's `Number`. The set code is TCGplayer's abbreviation.
- Prices are the Normal / Foil pair.
- An existing card never changes what it shows. Only prices refresh, and a missing price keeps its last value.

**Palworld's settings block** (`TCGPLAYER_GAMES.palworld`):
- `category: 91`.
- `minGroups: 6`: refuse a sync if TCGplayer lists fewer sets.
- `priceModel: 'foil'`.
- `keepInName: null`: no bracket is part of a name.
- `tightBrackets: true`. TCGplayer sometimes types the tag with no space ("Pengullet - Frequent Flyer(TSR)"),
  so `splitName()` also splits brackets glued to the name. Palworld is the only game with this setting.
- `number: (n) => n`: kept as given, suffix included.
- `extras: { color: 'Color', element: 'Element' }`: Palworld cards also get `color` and `element` fields.
- `setTypes`: `promo` matches promo / prototype / sleeve, so Sleeve and Card Set Vol. 1 counts as a promo set.
  `starter` matches `^TD\d` / trial deck. Anything else is `booster`.
- `setTypeLabels`: "Booster Packs", "Trial Decks", "Promos & Specials".

**Other fields** (`cardFromProduct()`):
- `set` is TCGplayer's abbreviation (`BP01`, `TD03`, `PR`, `PW_PC`, `ESS01`).
- `rarity` is TCGplayer's code.
- `cardType` is set when TCGplayer gives one.
- `tcgProductId` and `tcgGroupId` are saved.

The set list lives in `catalog_meta/palworld.sets` and drives the Cardex groups (`META_SET_GAMES`).

**Rarity display.** Palworld has no `RARITY_LABELS_BY_GAME` entry, so the Cardex shows the raw codes ("OSR",
"TSP"). The sort comes from `CARDEX_RARITY_ORDER` (`lib/api/catalog.ts`):
- Palworld's own codes are U 200, RR 201, OSR 202, TSR 203, SP 204, TSP 205, SSP 206, SSS 207, TD 208, TDR 209.
- C, R, SR and PR take **One Piece's** places (1, 3, 4, 93). So **SR and PR sort before U**.

The game colour is `#2a9d8f`.

**Hand overrides (rule 43)** are available in Admin Catalog. There are none today.

## 5. Card data source

`fetchTcgplayerCategory('palworld')` (`scripts/lib/catalog-sync.mjs`) works in three steps:
1. It reads tcgcsv's groups for category 91 and refuses if there are fewer than 6.
2. It downloads every set's `ProductsAndPrices.csv` (12 at a time, 3 tries each) and aborts if more than 10% fail.
3. `buildTcgplayerCatalog()` keeps singles: a product with a number **or** a rarity (`isSingle()`). That rule catches
   the numberless "Soul (SSS)" and the Prototype cards. Sealed product has neither.

The result is exactly TCGplayer's list: 744 singles on 2026-12-13, the same as the scorecard. Of those, 17 have
no number (expected) and 2 had no photo yet. `npm run tcgplayer-games-report -- --only palworld` showed 0 duplicate ids
and 0 existing cards that would change. New sets appear by themselves. TD03 and TD04 were listed with
all 96 cards ahead of their 18 December release.

## 6. Prices

### Raw (ungraded)
- `priceFieldsOf()` puts a `Foil` sub-type into `marketPriceFoil` and `Normal` into `marketPrice`. `copyPrice()`
  (`lib/pricing.ts`) uses the pair: foil copy `foil || base`, otherwise `base || foil`. After that comes the condition
  discount (rule 40). A price TCGplayer lacks today keeps its last one (`mergePrices()`).
- **Why only 64% is priced (477 of 744, scorecard 2026-12-14).** All 267 unpriced cards fall into three groups,
  read from tcgcsv on 2026-12-13:

  | Unpriced | Cards | Why |
  |---|---:|---|
  | BP01 **2nd Edition** reprints | 162 | TCGplayer lists them as separate products, but none has a market price yet. Every 1st Edition twin is priced |
  | **TD03 / TD04** Eternal Ascent trial decks | 96 | Presale, releasing 2026-12-18. No sales yet |
  | Newer promos | 9 | Event Souls (Bushiroad EXPO 2026, Masters League placings) and recent `EPR-` promos with no sales |

  Leaving those out, the rest of the catalog is priced. BP02, TD01, TD02, ESS01 and Prototype are 100%. BP01 1st Edition is 162/162.
- **No fallback reaches these cards.**
  - Every one has a `tcgProductId`, so `stagnantReason()` (`scripts/lib/stagnant.mjs`) returns null.
    They are "waiting for a sale", not stagnant. The PriceCharting ungraded fallback and the staff stagnant list skip them.
  - PriceCharting couldn't fill most of them anyway (see below).
  - Staff can still set a hand price (rule 42) from Admin Catalog.
- **Outliers to expect.** TCGplayer's own market prices are used as-is, which gives the serial-numbered
  Jormuntide Ignis $3,000 and Soul (SSS) $2,368. The report flags both as real chase cards.

### Graded (PriceCharting)
- PriceCharting has **no `palworld-cards` list**. Asking for one quietly returns its video-game list, and the job
  rejects it. Palworld sits inside **`other-tcg-cards`**: 272 rows, only 16 with a TCGplayer id, and 0 graded
  prices when probed on 2026-11-18 (`docs/PriceCharting.md`).
- The job matches by `tcgProductId`, so at most those 16 cards can match automatically. Today none has graded sales:
  **0 graded-priced** (scorecard 2026-12-14).
- Backup matching by set + name + number needs at least 20 id-bearing rows to pass its daily self-check
  (`backupAllowed()` in `scripts/lib/pricecharting.mjs`), so it **can't switch on for Palworld**. Staff can link cards by hand
  on the Graded links page.
- Graded prices flow in by themselves once PriceCharting records graded sales against id'd rows.

### Price history
Recorded daily in `price_history/palworld/months/*` by `writeDailyPriceHistory()`, the same as every catalog. The game launched
2026-07-30 and was added 2026-11-10, so the history starts 2026-11-10.

## 7. Images

- The `imageUrl` is TCGplayer's product photo (`tcgplayer-cdn.tcgplayer.com/product/{id}_200w.jpg`). `cardImage()` serves
  `200w`, `in_400x400` and `in_1000x1000` per size.
- 742 of 744 have an image (scorecard: 100% rounded). The 2 without one are the serial-numbered
  Jormuntide Ignis and one Soul promo, stored empty (`imageCount` 0). They show the No Image card until a later sync
  picks up TCGplayer's photo.
- No per-sync HEAD checks (`checkImages: false`).

## 8. Sync and operations

- **Schedule:** daily at 21:45 UTC (`sync-tcgplayer-games.yml`, with the other five TCGplayer games). It is not in the
  twice-daily cron.
- **By hand:** `npm run download-cards -- --only palworld`, or the staff portal's Palworld Sync button
  (`app/api/sync/palworld/route.ts`). Palworld is small (10 sets), so the button finishes well inside the limit.
- **Guards:** `minGroups` 6 (TCGplayer listed 10), more than 10% failed sets aborts, a failed set keeps its
  `catalog_meta` entry, and syncs never delete. A staff edit since the last bulk sync is never overwritten. Each run writes `sync_status/palworld`.
- **Failure:** rerun the workflow or the CLI. The usual cause is tcgcsv being slow or down.

## 9. Accuracy and tests

- `npm run test:tcgplayer-games` (in CI) covers Palworld specifically:
  - `"Pengullet - Frequent Flyer(TSR)"` splits to name + `TSR` (`tightBrackets`).
  - `"Digtoise - Seismic Drillback (SP) (2nd Edition)"` splits to variant `"SP · 2nd Edition"`.
  - `TD01: …` counts as starter and `BP02: …` as booster.
- `npm run tcgplayer-games-report -- --only palworld` (read-only), run 2026-12-13:
  - 744 cards, 0 duplicates.
  - 17 without a number (promos and art cards), 2 without a photo.
  - 477 priced (64.1%). Sets under half priced: TD03 0/48, TD04 0/48.
  - 0 existing cards would change.
- **Scanner tests:** `lib/scan/scanMatch.test.mts` has a Palworld catalog fixture for the dash-code reader. There are no real Palworld scans.
- **Why ★★☆☆☆:** the card list is exactly TCGplayer's and the cards are right. But a third of the catalog has no
  price, most of that permanently for now (2nd Edition), and no graded prices exist.
  This should rise to ★★★☆☆–★★★★☆ once TD03 / TD04 sell and if 2nd Edition gets a price rule.

## 10. Scanner

- **Supported.** In `lib/scan/scanMatch.ts`, Palworld is a `DASH_CODE_GAMES` game. A dash code (`EBP01-001`) is
  read anywhere on the card. `catalogIndex()` indexes each card under its number **and** its number with
  trailing letters stripped, so `EBP01-095SP` is also found by `EBP01-095`.
- A code hit scores 60 for every card with that code. The base card, its SR / OSR / SP / SSP parallels, the
  serial-numbered copy and the **2nd Edition** reprint all **tie**. The picture AI or the person picks
  (rule 38: the picture never adds a card on its own).
- The numberless Soul (SSS) and Prototype cards can only be found by name or picture.
- **Picture AI:** Palworld is in the fingerprint index (`scripts/scanner-index.mjs`) but was never trained on.
  Untrained games score 96% top-1 on synthetic shots (`docs/scanner-ai.md`).
- **Weak spot:** 1st and 2nd Edition share art and number. Unless the 2nd Edition mark is visible to the picture
  model, the person must choose, and choosing 2nd Edition gives a $0 card today.

## 11. Known gaps and ideas

- **2nd Edition has no price and no rule.** There are 162 cards (22% of the catalog), all unpriced, each with a
  priced 1st Edition twin of the same number. Options for the owner:
  - (a) hide 2nd Edition until TCGplayer prices it;
  - (b) show the 1st Edition price as a labelled estimate, which needs a rule-40-style exception;
  - (c) keep it as-is with a "no sales yet" note.

  This matters because collectors who pick it see $0 and a portfolio that undercounts.
- **The "waiting for a sale" state is invisible.** `stagnantReason()` treats any card with a TCGplayer id as
  live, so 267 Palworld cards are on no staff list. Idea: a "linked but never priced for N days" report, so presale
  cards that never sell get a hand price.
- **Raw rarity codes in the UI.** "OSR", "TSP", "TDR" mean nothing to a new collector. Add
  `RARITY_LABELS_BY_GAME.palworld` (Over Super Rare, Trial Deck Super Parallel…) and fix the sort so U
  comes before SR / PR (give Palworld its own C / R / SR / PR places, or a per-game order).
- **Rarity is duplicated in `variant`.** A parallel's tag is in both `rarity` and `variant` ("(OSR)"), so names read
  "Jormuntide - Surging Sea Serpent (OSR)". That's harmless, but it could be dropped from display when it equals the rarity.
- **The `E` prefix isn't verified against printed cards.** If English cards print `BP01-001` without the `E`, the scanner's
  dash-code hit misses. Check one real card and add a real scan fixture.
- **PriceCharting coverage is structural.** With 16 id'd rows, graded prices will stay near zero until PriceCharting adds
  TCGplayer ids. Staff links (Graded links page) are the only lever.

## 12. Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-11-10 | Palworld added on the shared TCGplayer engine (tcgcsv 91), English singles, id `tcg-{productId}` (5bb0775) | Owner request. No free card database exists |
| 2026-11-10 | `tightBrackets` setting: split version tags typed without a space | TCGplayer writes "Name(TSR)" for some products |
| 2026-11-10 | A single = number **or** rarity | So the numberless "Soul (SSS)" and Prototype cards are kept |
| 2026-11-10 | 2nd Edition reprints stored as their own cards, like every TCGplayer product | Rule 37: one product, one card. They were "just listed and unpriced" then and still are on 2026-12-13 |
| 2026-11-10 | Foil checkbox removed for every game (da2d0fe) | Foil is picked from search's foil row or the version's own card |
| 2026-11-18 | No `palworld-cards` PriceCharting list. Palworld flows from `other-tcg-cards` by TCGplayer id | Probe found 272 rows, 16 with ids, 0 graded |
| 2026-11-24 | PriceCharting ungraded may price stagnant cards (all games) | Palworld's unpriced cards have TCGplayer ids, so they don't qualify |

## 13. Where the code lives

| File | What it does |
|---|---|
| `scripts/lib/tcgplayer-games.mjs` | The shared engine; `TCGPLAYER_GAMES.palworld` is this game's settings block (`tightBrackets`, extras) |
| `scripts/lib/tcgplayer-games.test.mjs` | Unit tests (`npm run test:tcgplayer-games`) |
| `scripts/lib/catalog-sync.mjs` | `fetchTcgplayerCategory`, `planTcgplayerGame`, `downloadTcgplayerGame`, `downloadPalworld`, `syncToFirestore` |
| `scripts/tcgplayer-games-report.mjs` | Read-only checks (`-- --only palworld`) |
| `.github/workflows/sync-tcgplayer-games.yml` | Daily sync, 21:45 UTC |
| `app/api/sync/palworld/route.ts`, `app/api/prices/palworld/route.ts` | Staff Sync button; live prices for a user's cards |
| `lib/api/tcgplayerGameRoutes.ts`, `lib/api/tcgplayerGames.ts` | Shared handlers; set list, search, display name |
| `lib/pricing.ts` | `copyPrice()`: Normal / Foil pair |
| `lib/api/catalog.ts` | `CARDEX_RARITY_ORDER` (Palworld codes 200–209) |
| `lib/scan/scanMatch.ts` | Dash-code reader; base-code index for suffixed versions |
| `scripts/pricecharting-sync.mjs`, `scripts/lib/pricecharting.mjs` | Graded prices via `other-tcg-cards`; `backupAllowed()` |
| `scripts/lib/stagnant.mjs` | `stagnantReason()`: why unpriced Palworld cards aren't "stagnant" |
