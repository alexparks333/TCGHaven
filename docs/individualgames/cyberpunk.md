# Cyberpunk TCG — case study

**Catalog key(s):** `cyberpunk` · **Status:** Live since 2026-11-10
**Source type:** A — shared TCGplayer engine
**Last reviewed:** 2026-12-13 (scorecard 2026-12-14)

## 1. At a glance

| | |
|---|---|
| **Card list from** | TCGplayer category 92 through tcgcsv (`ProductsAndPrices.csv` per set). No check source |
| **Raw price from** | TCGplayer `marketPrice` per sub-type (Normal → `marketPrice`, Foil → `marketPriceFoil`), once a day |
| **Printing prices** | Normal / Foil pair on each card. The Kickstarter **Beta** and shop **Retail** printings are separate TCGplayer sets, so separate cards. Iconic alt arts are their own products too |
| **Graded prices** | PriceCharting `other-tcg-cards` list, matched by `tcgProductId` |
| **Images from** | TCGplayer CDN, resized by `cardImage()` |
| **Card id** | `tcg-{productId}`, set on the first sync and never changed |
| **Sync** | Daily at 21:45 UTC (`.github/workflows/sync-tcgplayer-games.yml`) plus the staff portal Sync button |
| **Scanner** | By name and picture only. The bare numbers (`001`) repeat in every set |
| **Live numbers** (2026-12-14) | 528 cards · 14 sets · 94% priced · 100% with image · 13 graded-priced |
| **Accuracy** | ★★★★☆ — the main sets and starter decks are fully priced. Event promos are thin (Edgerunner Open Season 1: 4 of 21) |
| **Ease of data** | ★★★★★ — one small feed, no matching, and new sets appear by themselves |
| **Biggest risk** | Beta and Retail copies of a card share the same name and art. A collector or the scanner can easily pick the wrong one, and their prices differ |

## 2. The game in brief

The Cyberpunk TCG is a playable TCG set in the world of *Cyberpunk 2077*. **WeirdCo** makes it with
**CD PROJEKT RED** ([CD PROJEKT RED press](https://press.cdprojektred.com/news/1816/cyberpunk-trading-card-game-launches-kickstarter-campaign)).
It was crowdfunded on Kickstarter (the campaign opened 17 March, [icv2](https://icv2.com/articles/sponsored/view/61881/sponsored-cyberpunk-tcg-launches-kickstarter-march-17))
and became the most-funded game on the platform
([icv2](https://icv2.com/articles/sponsored/view/62070/sponsored-cyberpunk-tcg-is-most-funded-game-kickstarter)).
Each player leads with **Legend** cards (Johnny Silverhand, Judy Alvarez, V…) and plays Units, Gear and
Programs.

There are two printings of the first set, *Welcome to Night City*:
- **Beta**: the Kickstarter edition, delivered to backers in September 2026 (TCGplayer: 2026-09-10).
- **Retail**: the shop edition, released 28–29 October 2026 (TCGplayer: 2026-11-06).

Beta has its own art variants, and Beta Iconics are painted by different artists
([Mythras rarity guide](https://gamertagmythras.com/blog/cyberpunk-tcg/cyberpunk-tcg-rarities-explained)).

Retail boosters hold 12 cards (about 7 Common, 3 Uncommon, 2 Rare or better). The release rhythm is too
young to judge: one set so far, plus starter decks, pre-release kits, box toppers and event promos.
TCGplayer's sets on 2026-12-13:

| TCGplayer set | Code (TCGplayer) | Released | Singles |
|---|---|---|---|
| Welcome to Night City - Beta / - Retail | — | 2026-09-10 / 2026-11-06 | 172 / 172 |
| The Heist / Embracing Power - Beta Starter Deck | — | 2026-09-10 | 20 / 20 |
| The Heist / Embracing Power - Retail Starter Deck | — | 2026-11-06 | 20 / 20 |
| Box Toppers - Beta / - Retail | — | 2026-09-10 / 2026-11-06 | 6 / 6 |
| Pre-Release Beta / Pre-Release Retail | PRR / PRR | 2026-09-10 / 2026-11-01 | 11 / 11 |
| Night City Brawl Season 1 | NCB01 | 2026-09-11 | 36 |
| Edgerunner Open Season 1 | EOR01 | 2026-09-04 | 21 |
| Judge Promos | JDG | 2026-11-01 | 5 |
| Set 1 Promos | — | 2026-11-06 | 8 |
| Alpha Kit | AK | 2026-09-04 | 0 (no singles listed) |

That is 15 TCGplayer groups, 14 with singles (scorecard: 14 sets). We cover **English singles only** (owner's scope, 2026-11-10).
TCGplayer also doesn't list the French Retail printing.

## 3. How the cards are structured

### Set and card numbering
- **Base cards** are three digits, **001–140**, with no set code printed in the number. One Rare has two
  printings, `005a` / `005b` (V: Streetkid).
- **Iconic** alternate arts continue past the base set at **141–171**. This is the Cyberpunk form of
  "overnumbered" (see [rarity-glossary.md](./rarity-glossary.md)).
- **Beta** cards print a **β** before the number (`β141`). TCGplayer writes it as **`B`** (`B018`, `B141`).
- **Promos, box toppers and event cards** restart at `001` in each promo set.

The same bare number therefore appears in nearly every set. A number only means something together with the set.

### Rarity ladder
| Code (TCGplayer) | Name | How you spot it (bottom-centre symbol) | Roughly how rare |
|---|---|---|---|
| C | Common | Downward chevron | 60 designs; ~7 per pack |
| UC | Uncommon | Upward chevron | 32 designs; ~3 per pack |
| R | Rare | Up-over-down chevrons | 33 printings |
| E | Epic Rare | Split diamond with a solid diamond inside | 12 designs; foil |
| S | Secret Rare | Epic diamond inside angled brackets; textured | 4 |
| IL | Iconic Rare — **Iconic Legend** | Spiked-diamond Iconic symbol; alt art of a Legend; numbers 141–158 | 18; $22–$104 |
| IO | Iconic Rare — **Iconic Other** | Same symbol; alt art of a non-Legend Epic or Rare; numbers 159–167 | 9; $6–$28 |
| IS | Iconic Rare — **Iconic Secret** | Same symbol; alt art of a Secret Rare; numbers 168–171 | 4; **$270–$473**, the chase cards |
| NR | **Nova Rare** | Striped square around a solid square | **Never in boosters**: promos, box toppers, event prizes |

Symbols and counts come from the [Mythras guide](https://gamertagmythras.com/blog/cyberpunk-tcg/cyberpunk-tcg-rarities-explained).
Prices are TCGplayer market prices for Retail on 2026-12-13. WeirdCo doesn't publish pull rates. All three
Iconic codes share one symbol on the card, so IL / IO / IS is a subdivision made by TCGplayer and the fan database, not something printed.

**What our catalog stores** (scorecard 2026-12-14): C 158 · UC 90 · R 86 · NR 84 · E 40 · IL 36 · IO 18 · S 8 · IS 8.
- These are TCGplayer's codes verbatim.
- Each booster rarity appears twice (Beta + Retail), plus the starter-deck copies.
- NR covers every promo, box topper and event card.

**Codes that mean different things elsewhere.**
- **S** is Secret Rare here. In SWU, "Special" is a different rarity.
- **E** is Epic Rare. In Lorcana, "Epic" is a different card.
- **UC** is Uncommon, as in One Piece.
- `lib/api/catalog.ts` comments NR as "New Rare". It is **Nova Rare**.

### Variants and printings
| Version | In our catalog |
|---|---|
| Beta vs Retail printing of the same card | **Separate cards**, told apart by set (and Beta's `B` number). Same name |
| Iconic Legend / Other / Secret (`… (ILegend)`, `(IO)`, `(ISecret)`) | Separate card; the tag goes to `variant` |
| Epic / Secret base (`… (Epic)`, `(Secret)`) | One card; TCGplayer's tag goes to `variant` |
| Starter-deck copies (Beta and Retail decks) | Separate cards in their deck's set |
| Pre-release, box topper, Night City Brawl, Edgerunner Open, judge promos | Separate promo cards (rarity NR, mostly foil) |
| Normal vs foil of one product | One card, `marketPrice` + `marketPriceFoil` (253 cards carry a foil price). Epic and above are foil-only |
| Leading bracket in a real name ("(Don't Fear) The Reaper") | Kept in `name`. Only a trailing bracket is a version |

## 4. How our catalog models it

**The shared engine, in one paragraph.** Six games (Star Wars: Unlimited, Gundam, Flesh and Blood,
[Digimon](./digimon.md), [Palworld](./palworld.md), Cyberpunk) are built by one pure module,
`scripts/lib/tcgplayer-games.mjs`, with a settings block per game in `TCGPLAYER_GAMES` (rule 37):
- One TCGplayer product becomes one card, `catalog/cyberpunk/cards/tcg-{productId}`.
- A trailing `(…)` in the product name becomes `variant`.
- The number is TCGplayer's `Number`. The set code is TCGplayer's abbreviation, else the number's prefix, else the set name.
- Prices are the Normal / Foil pair.
- An existing card never changes what it shows. Only prices refresh, and a missing price keeps its last value.

**Cyberpunk's settings block** (`TCGPLAYER_GAMES.cyberpunk`):
- `category: 92`.
- `minGroups: 10`.
- `priceModel: 'foil'`.
- `keepInName: null`.
- `number: (n) => n`: kept as given, `B` prefix included.
- `extras: { color: 'Color' }`.
- `setTypes`: `promo` matches promo / pre-release / box topper / open season / brawl / judge. `starter` matches starter deck. Anything else is `booster`.
- `setTypeLabels`: "Booster Sets", "Starter Decks", "Promos, Pre-Release & Events".

The block's comment records the key decision: Beta and Retail are separate TCGplayer sets, so they are
separate cards, told apart by set.

**Set codes.** Most Cyberpunk groups have **no TCGplayer abbreviation**, and the numbers have no letter prefix
(`setCodeOf()` needs 2–5 letters, and Beta's single `B` doesn't qualify). So `set` falls back to the **full set name**
("Welcome to Night City - Retail"). Groups with abbreviations use them: NCB01, EOR01, JDG, and **PRR for both
pre-release sets**.

The set list lives in `catalog_meta/cyberpunk.sets` and drives the Cardex groups (`META_SET_GAMES`).

**Rarity display.** Cyberpunk has no `RARITY_LABELS_BY_GAME` entry, so the Cardex shows the raw codes. The order
comes from `CARDEX_RARITY_ORDER`:
- C 1, UC 2 and R 3 are shared with One Piece.
- Cyberpunk's own codes are NR 210, E 211, IO 212, IL 213, S 214, IS 215. So promos (NR) sort between R and E.

The game colour is `#b03a7a`.

**Hand overrides (rule 43)** are available. There are none today.

## 5. Card data source

`fetchTcgplayerCategory('cyberpunk')` (`scripts/lib/catalog-sync.mjs`) works in three steps:
1. It reads tcgcsv's groups for category 92 and refuses if there are fewer than 10.
2. It downloads each set's `ProductsAndPrices.csv` and aborts if more than 10% fail.
3. `buildTcgplayerCatalog()` keeps every product with a number or rarity (`isSingle()`), so sealed product drops out.

The result is exactly TCGplayer's list: 528 singles on 2026-12-13, the same as the scorecard. All 528 have a name, number,
set, rarity and photo. That matches `npm run tcgplayer-games-report -- --only cyberpunk` on 2026-12-13, with 0 duplicates
and 0 existing cards that would change. There is no second source. WeirdCo runs an official card database,
but we don't read it.

**Coverage gaps outside TCGplayer:** the French Retail printing, and Nova Rare promos TCGplayer hasn't listed. The
Mythras guide counts 113 Nova printings; we have 84 NR.

## 6. Prices

### Raw (ungraded)
- `priceFieldsOf()` puts `Foil` into `marketPriceFoil` and `Normal` into `marketPrice`.
- `copyPrice()` (`lib/pricing.ts`) falls through to the classic pair: foil copy `foil || base`, otherwise `base || foil`.
  A foil-only Iconic therefore prices correctly whatever the copy's foil flag says. Then comes the condition discount (rule 40).
  The comment above that branch lists SWU, Gundam, Digimon and Palworld but not Cyberpunk. The code path is the same.
- A price TCGplayer lacks today keeps its last value (`mergePrices()`).
- **94% priced** (495 of 528, scorecard 2026-12-14). tcgcsv had 500 with a market price on 2026-12-13. The 28 unpriced:

  | Set | Unpriced |
  |---|---:|
  | Edgerunner Open Season 1 (event prizes) | 17 of 21 |
  | Embracing Power - Retail Starter Deck | 5 |
  | Judge Promos | 3 of 5 |
  | Set 1 Promos | 2 |
  | The Heist - Retail Starter Deck | 1 |

  Every booster set and every Beta product is 100% priced. The unpriced cards have TCGplayer ids, so they aren't
  "stagnant" (`stagnantReason()`, `scripts/lib/stagnant.mjs`) and the PriceCharting ungraded fallback skips them. Staff
  can hand-price (rule 42).
- **Beta vs Retail prices differ.** Beta Iconics are a different painting and sell differently. Logging the
  right printing matters.

### Graded (PriceCharting)
- PriceCharting lists Cyberpunk inside **`other-tcg-cards`** (no own list). The daily job
  (`scripts/pricecharting-sync.mjs`, 10:30 UTC) matches rows by `tcgProductId`.
- **13 cards graded-priced** (scorecard 2026-12-14; 4 in the first dry run, 2026-11-18). These are mostly Iconics.
- Backup matching by set + name + number only runs for catalogs whose self-check passes (`backupAllowed()`).
- Graded prices are shown when `GRADED_PRICES` is on, and always with the PriceCharting citation (rule 39).

### Price history
Recorded daily in `price_history/cyberpunk/months/*` (`writeDailyPriceHistory()`), as for every catalog. It starts
2026-11-10. Retail cards' history starts at their TCGplayer listing in early November.

## 7. Images

- The `imageUrl` is TCGplayer's product photo; `cardImage()` serves `200w`, `in_400x400` and `in_1000x1000`.
- **528 of 528 have an image** (scorecard 2026-12-14). A future product listed before it is photographed is stored with no image
  (No Image card) and picks the photo up on a later sync.
- Beta and Retail photos look nearly identical at grid size, apart from Iconic paintings and Beta art variants.

## 8. Sync and operations

- **Schedule:** daily at 21:45 UTC (`sync-tcgplayer-games.yml`, with the other five TCGplayer games). It is not in the
  twice-daily cron (`app/api/cron/sync-prices/route.ts`).
- **By hand:** `npm run download-cards -- --only cyberpunk`, or the staff portal's Cyberpunk Sync button
  (`app/api/sync/cyberpunk/route.ts`). It is small (15 sets) and finishes inside the function limit.
- **Guards:** `minGroups` 10 (TCGplayer listed 15), more than 10% failed sets aborts, a failed set keeps its
  `catalog_meta` entry, syncs never delete, and staff edits since the last bulk sync win. Each run writes `sync_status/cyberpunk`.
- **Failure:** rerun the workflow (`gh run watch`) or the CLI.

## 9. Accuracy and tests

- `npm run test:tcgplayer-games` (in CI) covers Cyberpunk specifically:
  - "Welcome to Night City - Beta" counts as booster, "The Heist - Retail Starter Deck" as starter, and "Box Toppers - Retail" / "Edgerunner Open Season 1" as promo.
  - `"… (ILegend)"` splits to a version.
  - `"(Don't Fear) The Reaper"` keeps its leading bracket in the name.
- `npm run tcgplayer-games-report -- --only cyberpunk` (read-only), run 2026-12-13: 528 cards, no field gaps, 500 priced
  (94.7%), one set under half priced (Edgerunner Open Season 1, 4/21), nothing over $2,000, and 0 existing cards would change.
- **No scanner tests** for Cyberpunk: no fixture in `lib/scan/scanMatch.test.mts` and no real scans.
- **Why ★★★★☆:** every TCGplayer product is its own correctly priced card and every booster card is priced. The
  documented corner is event promos (thin sales) and Nova Rares TCGplayer doesn't list.

## 10. Scanner

- **Name and picture only.** Cyberpunk has no special reader in `lib/scan/scanMatch.ts`. It isn't in
  `DASH_CODE_GAMES` or `NAME_ON_TOP`. Its bare numbers (`001`–`171`) appear in almost every set, so a number
  read alone would match many cards (`docs/card-scanner.md`).
- The text match finds the card name ("Judy Alvarez - Braindance Maestro"). The Beta copy, the Retail copy, its
  starter-deck copies and its Iconic all share that name. The **picture AI** or the person must pick (rule 38).
- **Picture AI:** Cyberpunk is in the fingerprint index (`scripts/scanner-index.mjs`) but was never trained on.
  Untrained games score 96% top-1 on synthetic shots (`docs/scanner-ai.md`). Beta and Retail base cards share a render
  (only the β differs), so the picture can't separate them. Only Iconic paintings and Beta art variants differ.
- **Idea:** read the `β` (or a `B` OCR) before the number to choose Beta vs Retail. Together with the name, that would
  resolve the most common tie.

## 11. Known gaps and ideas

- **Beta vs Retail is the main trap.** These are two cards with the same name and art but different prices. Search shows both with
  their set name. The scanner can't tell them apart. Ideas: show "Beta" / "Retail" as a chip (it's only in the set
  name today), and teach the scanner the β / `B` prefix.
- **Wrong comment in `lib/api/catalog.ts`.** It calls NR "New Rare" (it's **Nova Rare**) and doesn't name IO / IS. Fix the
  comment, and add `RARITY_LABELS_BY_GAME.cyberpunk` (Common, Uncommon, Rare, Epic Rare, Secret Rare, Iconic
  Legend / Other / Secret, Nova Rare) so collectors don't see bare "IL" or "NR".
- **Rarity sort:** NR (promos) sorts between Rare and Epic. Nova promos would read better after the booster
  rarities.
- **The set code is the full set name** for most sets, and both pre-release sets share `PRR`. That's harmless today (ids and
  set ids are unique), but anything that groups by `card.set` would merge the two pre-release sets. Idea: a
  per-game code map (e.g. `WNC-B`, `WNC-R`) applied only to new cards (existing cards never change).
- **Event promos are thinly priced** (Edgerunner Open 4/21, judge promos 2/5). These are low-volume prizes. They sit outside
  every staff list because they have TCGplayer ids. They are candidates for a "linked but never priced" report and hand prices.
- **Nova Rares missing from TCGplayer** (~113 printed vs 84 listed). Collectors with an unlisted promo can't log it.
  Staff can add it by hand in Admin Catalog. That makes a stagnant hand-added card, priced by hand or PriceCharting.
- **No scanner fixtures.** Add a couple of real scans (a Beta and a Retail copy of one card) to lock in whatever
  disambiguation is built.

## 12. Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-11-10 | Cyberpunk added on the shared TCGplayer engine (tcgcsv 92), English singles, id `tcg-{productId}` (da2d0fe) | Owner: "add cyberpunk in there as well". No free card database |
| 2026-11-10 | Kickstarter Beta and shop Retail printings kept as separate cards, told apart by set | They are separate TCGplayer sets with separate prices; Beta prints a β number |
| 2026-11-10 | Cyberpunk rarities given their own `CARDEX_RARITY_ORDER` places (NR, E, IO, IL, S, IS) | Codes unique to this game |
| 2026-11-10 | Foil checkbox removed for every game (same commit) | Foil is picked from search's foil row or the version's own card |
| 2026-11-18 | Graded prices from PriceCharting `other-tcg-cards` by TCGplayer id | Cyberpunk had no list of its own; 4 matched at the first dry run |
| 2026-11-24 | PriceCharting ungraded may price stagnant cards (all games) | Cyberpunk's unpriced promos have TCGplayer ids, so they don't qualify |

## 13. Where the code lives

| File | What it does |
|---|---|
| `scripts/lib/tcgplayer-games.mjs` | The shared engine; `TCGPLAYER_GAMES.cyberpunk` is this game's settings block |
| `scripts/lib/tcgplayer-games.test.mjs` | Unit tests (`npm run test:tcgplayer-games`) |
| `scripts/lib/catalog-sync.mjs` | `fetchTcgplayerCategory`, `planTcgplayerGame`, `downloadTcgplayerGame`, `downloadCyberpunk`, `syncToFirestore` |
| `scripts/tcgplayer-games-report.mjs` | Read-only checks (`-- --only cyberpunk`) |
| `.github/workflows/sync-tcgplayer-games.yml` | Daily sync, 21:45 UTC |
| `app/api/sync/cyberpunk/route.ts`, `app/api/prices/cyberpunk/route.ts` | Staff Sync button; live prices for a user's cards |
| `lib/api/tcgplayerGameRoutes.ts`, `lib/api/tcgplayerGames.ts` | Shared handlers; set list, search, display name |
| `lib/pricing.ts` | `copyPrice()`: Normal / Foil pair |
| `lib/api/catalog.ts` | `CARDEX_RARITY_ORDER` (Cyberpunk codes 210–215) |
| `lib/scan/scanMatch.ts` | Name / picture matching (no number reader for Cyberpunk) |
| `scripts/pricecharting-sync.mjs`, `scripts/lib/pricecharting.mjs` | Graded prices via `other-tcg-cards` |
| `scripts/lib/stagnant.mjs` | `stagnantReason()`: why unpriced promos aren't "stagnant" |
