# Flesh and Blood — case study

**Catalog key(s):** `fab` · **Status:** Live since 2026-11-10
**Source type:** A — shared TCGplayer engine
**Last reviewed:** 2026-12-13 (scorecard 2026-12-14)

## 1. At a glance

| | |
|---|---|
| **Card list from** | TCGplayer category 62 via tcgcsv: every single in it. No check source. |
| **Raw price from** | TCGplayer market price per **printing** (edition × finish), tcgcsv `ProductsAndPrices.csv`, once a day |
| **Printing prices** | `variantPrices` on the same card: `{1st, unlimited} × {normal, rainbow, cold}` (e.g. `"1st:rainbow"`). Marvels, Extended Arts and other TCGplayer products are their own cards |
| **Graded prices** | **Not on PriceCharting.** 0 graded-priced cards |
| **Images from** | TCGplayer CDN (`tcgplayer-cdn.tcgplayer.com/product/{id}_200w.jpg`), JPG |
| **Card id** | `tcg-{productId}`, set on first sync and never changed |
| **Sync** | Daily 21:45 UTC, `.github/workflows/sync-tcgplayer-games.yml` (`npm run download-cards -- --only fab,…`); the staff portal Sync button may outrun the function limit (111 sets) |
| **Scanner** | Yes. Reads `WTR040`-style codes (either side of a double-sided number) and the name on top; the edition and finish are offered as a Finish row |
| **Live numbers** (2026-12-14) | 11,051 cards · 111 sets · 85.3% priced · 99.8% with image · 0 graded-priced |
| **Accuracy** | ★★★☆☆: main-set printings are right and priced per edition × finish. Old Blitz / Hero / Historic decks and new sets are thinly priced (1,625 cards have no price), Alpha is merged into "1st Edition", and a cold-foil copy's history can show the rainbow price. |
| **Ease of data** | ★★★★☆: one feed, no matching. The settings block needs only the pitch rule and the printing parser; new sets need no code. |
| **Biggest risk** | A card's headline price is the **Unlimited** printing, so a valuable 1st Edition / Alpha cold foil logged without its printing is valued at a fraction of its worth. Heart of Fyendal shows $186.97 (Unlimited Rainbow) against $1,593.99 for its 1st (Alpha) Cold Foil. |

## 2. The game in brief

**Flesh and Blood (FaB)** is a playable TCG from **Legend Story Studios** (New Zealand), launched in October
2019 with *Welcome to Rathe*. Each player is a **hero** with a class (Warrior, Ninja, Wizard, Runeblade…)
plus weapons and equipment. Cards **pitch** for resources, and the pitch value is shown by colour: **Red = 1,
Yellow = 2, Blue = 3**. Many cards exist in all three colours as **separate cards** with the same name plus
"(Red)/(Yellow)/(Blue)".

The release rhythm is two to three main boosters a year (Welcome to Rathe, Arcane Rising, Crucible of War,
Monarch, Tales of Aria, Everfest, Uprising, Dynasty, Outsiders, Dusk till Dawn, Bright Lights, Heavy Hitters,
Part the Mistveil, Rosetta, The Hunted, High Seas, Omens of the Third Age, Usurp the Shadow Throne, Outbreak).
Around them come many preconstructed products: Hero, Blitz, Armory, Welcome and Classic Battles decks; History
/ Historic packs; GEM packs; Mastery packs; Silver Age; Compendium of Rathe; and promos. In our set list,
deck products (67) outnumber boosters (19).

We cover **English** only: TCGplayer's category, scoped by the owner on 2026-11-10.

## 3. How the cards are structured

### Set and card numbering
- The number is a **three-letter set code + three digits**: `WTR040`, `MON155`, `ROS111`. There is no `/total`.
  `000` is the set's Fabled (`WTR000` Heart of Fyendal).
- **Double-sided cards** carry two numbers, which we store as `WTR040 // WTR001` (`number` normalises
  TCGplayer's `//`). 304 cards have one.
- Deck products have their own codes (`1HP021` History Pack, `AGB008` Armory Deck: Gravy Bones, `BOL`, `CHN`…).
  Reprints keep the deck's code, not the original's.
- Many newer TCGplayer groups have **no abbreviation**, so our set code comes from the number's letters
  (`SFC001` → `SFC`, `setCodeOf()`), or else the set name. Several groups share a code (`GEM` for all six GEM
  packs; `IAR` for Usurp the Shadow Throne and its pre-release cards).
- 153 products (art cards, some promos) have no number on TCGplayer.

### Rarity ladder
| Code / name | What it is | How you spot it | Roughly how rare |
|---|---|---|---|
| T — Token | Tokens | `T` | Token slot |
| C — Common | Base commons | `C` | Most of each pack |
| R — Rare | Rares | `R` | Rare slots |
| S — Super Rare | A tier between Rare and Majestic in the first sets (WTR, ARC, …) and some later products | `S` | Mostly old sets (75 in our catalog) |
| M — Majestic | The usual chase tier | `M` | Roughly one per pack (community) |
| L — Legendary | Top chase cards | Orange `L` | ~1 in 96 packs (community) |
| F — Fabled | One per set, numbered `000` | Gold diamond | ~1 in 960+ packs (community) |
| V — Marvel | Alternate-art premium version of a card, introduced in Uprising | `V`, usually cold foil | Rare foil slot |
| P — Promo | Event and product promos | Promo mark | Not in boosters |
| B — Basic | Heroes' basic equipment in decks | `B` | Deck products |

Sources: [Thistle Tavern guide](https://thistletavern.com/blogs/news/guide-to-flesh-and-blood-card-rarities),
[vintageccg](https://www.vintageccg.com/guides/how-does-card-rarity-work-in-flesh-and-blood-tcg/).
LSS publishes rarity per set, but the pull rates are community estimates.

Our catalog (2026-12-14), as TCGplayer spells them: Common 4,752 · Rare 2,256 · Promo 1,410 · Majestic 1,186 ·
Token 456 · Marvel 352 · Legendary 169 · **None** 156 · Basic 135 · Super Rare 75 · **Pirate Booty** 51 · **Gold**
28 · Fabled 25. The extras: "Pirate Booty" is High Seas' treasure tier; "Gold" covers the Golden cold-foil
versions (e.g. Arcanite Skullcap (Golden)); "None" is TCGplayer's literal value for art cards and some deck
reprints. There is no `RARITY_LABELS_BY_GAME.fab`, so these strings appear as-is.

### Variants and printings
**Editions** (early sets only):

| Edition | Real meaning | TCGplayer | Our `edition` |
|---|---|---|---|
| **Alpha** | Welcome to Rathe's first print run (2019) | Listed as **"1st Edition"**. There is no separate Alpha group in category 62 (checked 2026-12-13) | `1st` — shown "Alpha (1st Ed)" on Welcome to Rathe cards since 2026-12-16 (`lib/printings.ts editionLabel`) |
| **1st Edition** | First print of Arcane Rising → Everfest | "1st Edition …" sub-types | `1st` |
| **Unlimited** | Later reprint of those sets | "Unlimited Edition …" | `unlimited` |
| *(none)* | Uprising (2022) onward: one print run | Plain "Normal" / "Rainbow Foil" / "Cold Foil" | `unlimited` |

Edition-priced cards in our catalog come from WTR, ARC, CRU, MON, ELE, EVR, the Hero decks, Welcome Deck: Ira
and the promo set.

**Finishes**: **Normal**, **Rainbow Foil** (the standard foil, `rainbow`) and **Cold Foil** (LSS's premium
etched-look foil for Legendaries, Fableds and Marvels, `cold`). In the early sets cold foils exist only in 1st
Edition / Alpha.

**In our catalog**: edition × finish are **prices on the same card** (`variantPrices`). On 2026-12-14 the
counts are unlimited:normal 7,244 · unlimited:rainbow 4,609 · unlimited:cold 1,198 · 1st:normal 1,078 ·
1st:rainbow 879 · 1st:cold 143. Everything TCGplayer sells as a separate product is a separate card with
`variant`: **Marvel** (264), **Extended Art** (194), **Treasure** (81), **Golden** (11), Alternate Art,
Japanese Alternate Art, the 3×3 puzzle art-card positions ("Top Left"…"Bottom Right"), "CC Tag" deck variants,
and reprint codes ("ANQ011"). **Pitch is never a variant**: "Rising Energy (Red)" and "(Blue)" are different
cards.

## 4. How our catalog models it

`catalog/fab/cards/{id}`, built by `scripts/lib/tcgplayer-games.mjs` `cardFromProduct()`:

- **id** `tcg-{productId}`, never changes (rules 8, 37).
- **name / variant**: `splitName()` with `keepInName: /^(Red|Yellow|Blue)$/`, so the pitch bracket stays in the
  name and the loop stops there. "Staunch Response (Blue) (Marvel)" becomes name
  "Staunch Response (Blue)", `variant: 'Marvel'`. `dropNumberSuffix()` drops "… - GEM008" when it is the
  card's own number. 16 promos whose suffix differs from their number keep TCGplayer's name.
- **number**: `number: (n) => n.replace(/\s*\/\/\s*/g, ' // ')`. **set** per `setCodeOf()` (above).
- FaB extras: **`cardClass`** ← "Class" (e.g. `Necromancer;Pirate`), **`pitch`** ← "Pitch Value". Plus
  `cardType`, `rarity`, `tcgProductId`, `tcgGroupId`.
- **Prices** (`priceModel: 'printings'`, the only Type A game with it): `variantPrices` keyed
  `${edition}:${finish}` by `printingKeyOf()` ("1st Edition Rainbow Foil" → `1st:rainbow`; anything without
  "1st edition" → `unlimited`). `printingFields()` also fills the classic fields from the **default edition**
  (`defaultEdition()` in `scripts/lib/pokemon-variants.mjs`: Unlimited if priced, else 1st):
  - `marketPrice` = that edition's Normal, else its first priced finish
  - `marketPriceFoil` = its Rainbow, else Cold
  - `lowPriceNM*` from the same printings
- `lib/types.ts` puts `fab` in `PRINTING_GAMES` (with Pokémon and Yu-Gi-Oh!). Finishes `rainbow` / `cold` live
  in `FINISHES` / `FINISH_LABELS` (`pokemon-variants.mjs`). A copy stores `edition` + `finish`. Add Card shows
  the printing picker from `variantPrices` (`components/inventory/AddCardDialog.tsx`). Search shows one row
  per card (`lib/api/search.ts`).
- **Sets and Cardex**: `catalog_meta/fab.sets`. `setTypeOf()` maps `promo` to /promo|pre-?release/, `deck` to
  /\bdeck\b|classic battles|round the table/, `special` to /history pack|historic|gem pack|mastery pack|compendium|1st
  strike|silver age|smash palace|super slam/, and `booster` to everything else. The groups are "Booster Sets"
  (19), "Special & Collector Sets" (22), "Blitz, Armory & Hero Decks" (67) and "Promos" (3).
- Rarity sort `CARDEX_RARITY_ORDER`: `Token 180, Basic 181, Majestic 182, Marvel 183, Fabled 184, Gold 185,
  Pirate Booty 186` (Common/Rare/Legendary/Promo/Super Rare shared). `None` is not listed. Colour `#7a5a2b`.
- Hand overrides (rule 43) available; none set.

## 5. Card data source

**The shared engine (all six Type A games).** `planTcgplayerGame()` / `downloadTcgplayerGame()`
(`scripts/lib/catalog-sync.mjs`) fetch TCGplayer's groups and every group's `ProductsAndPrices.csv` from
tcgcsv. `buildTcgplayerCatalog()` makes one card per single (`isSingle()`: has a number or a rarity). **An
existing card never changes what it shows. Only prices refresh.** Siblings: [swu.md](./swu.md),
[gundam.md](./gundam.md), `digimon.md`, `palworld.md`, `cyberpunk.md`.

**FaB's settings block** (`TCGPLAYER_GAMES.fab`): category 62, `minGroups: 80`, `priceModel: 'printings'`,
`keepInName` for pitch, the `//` number tidy, extras `cardClass` / `pitch`, and the four set types.

- On 2026-12-13: 111 tcgcsv groups made 11,051 cards in 111 sets. 0 new, 0 duplicates, 0 would change,
  1,623 unpriced, 20 without a photo (`npm run tcgplayer-games-report -- --only fab`).
- New sets appear before release, unpriced (Outbreak 0/81, Mastery Pack Brute dated 2027-04-02).

## 6. Prices

### Raw (ungraded)
- **A copy with a printing** (`edition` / `finish`) is priced as exactly that printing:
  `nearMintPrice()` → `variantPrice(vp, { edition, finish })` (`lib/pricing.ts`). A printing TCGplayer doesn't
  price returns 0, never another printing's price.
- **A copy without a printing** falls through to the classic pair: `marketPriceFoil` for a foil copy, else
  `marketPrice`. Both come from the default (Unlimited) edition.
- **A card** (Cardex grid, hover) uses `nearMintPrice()` with no printing, so it shows the Unlimited price.
- Raw copies are × `CONDITION_MULTIPLIER` (rule 40). `mergePrices()` keeps any printing TCGplayer lacks today
  and takes each low price from the same printing as its market price (fixed 2026-11-25).
- **Unpriced: 1,625 cards** (14.7%). By rarity: Common 845, Promo 240, Rare 205, Token 171, Marvel 72, Basic 38,
  None 24, Majestic 17. By set: mostly old Blitz / Hero / Historic decks and new sets (15 sets of 20+ cards are
  under half priced, e.g. the Historic Pack 1 Blitz decks at 2–10 of ~27). They aren't "stagnant"
  (`stagnantReason()` skips any card with a product id), so no PriceCharting or staff fallback finds them
  automatically. FaB isn't on PriceCharting anyway.

### Graded (PriceCharting)
**None.** PriceCharting has no Flesh and Blood list. `flesh-and-blood-cards`, `fab-cards` and
`flesh-blood-cards` all silently returned its video-game list, which the job rejects because the rows have no
TCGplayer ids (`docs/PriceCharting.md`, 2026-11-18). `fab` stays in `scripts/pricecharting-sync.mjs`
`CATALOGS`, so a future list would flow in by product id. Today a FaB slab is valued at its raw Near Mint price
("raw est.").

### Price history
`priceTuple()` (`scripts/lib/price-history.mjs`) stores `[m, mf, l, lf]`, plus the full `variantPrices` only
when `historyNeedsVariants()` is true: any non-Unlimited edition is priced (or Pokémon's holo + reverse pair).
So 1st Edition cards keep every printing's history. **An Unlimited-only card with both Rainbow and Cold Foil
(119 cards) records only Rainbow** as `mf`, so a Cold Foil copy's history reads the Rainbow price.

## 7. Images

TCGplayer photos through `cardImage()` (rule 32): 11,031 of 11,051 (99.8%). A product with no photo yet
(`imageCount` 0, e.g. `tcg-726321` Gate to i'Arathael) is stored empty, shown as No Image, and picked up later.
Double-sided cards show TCGplayer's front photo only.

## 8. Sync and operations

- Daily at **21:45 UTC** with the other Type A games (`sync-tcgplayer-games.yml`, 30-minute job limit).
- Manual: **`npm run download-cards -- --only fab`** is the reliable path. The staff portal Sync button
  (`app/api/sync/fab`) has to download 111 CSVs and may outrun Vercel's function limit (the CLI is the reliable path).
- Guards: refuses if fewer than **80** groups come back or more than 10% of downloads fail (failed groups keep
  their set entry). `syncToFirestore()` writes existing docs with `update()`, so a printing TCGplayer stops
  pricing is removed rather than lingering in a deep-merged map (rule 29). It never deletes cards and
  respects staff edits.
- Failure: the GitHub job fails and is emailed; `sync_status/fab` shows it on the Sync panel.

## 9. Accuracy and tests

- `npm run test:tcgplayer-games` (CI) covers: pitch kept in the name, "(Blue) (Marvel)", `printingKeyOf()` for
  all sub-type spellings, the default printing (Unlimited Normal), a cold-foil-only card priced by its one
  printing, the `//` number, set types (Blitz deck / History Pack / pre-release / booster), and low prices per
  printing.
- `npm run tcgplayer-games-report -- --only fab` (read-only): on 2026-12-13, no blocking problems, 15
  under-priced sets, and 2 cards over $2,000 (Fyendal's Spring Tunic $4,000; Arcanite Skullcap (Golden)
  $2,500), both plausible chase cards.
- `npm run test:variants` covers the shared `pokemon-variants.mjs` helpers. `npm run test:scan` covers FaB
  code reads.
- **The rating:** every printing is priced separately from the market of record, the best model among the
  Type A games. But about 15% of cards are unpriced, Alpha can't be told from 1st Edition, there are no graded
  prices, and the history and default-printing corners above apply.

## 10. Scanner

`lib/scan/scanMatch.ts`: three letters + three digits anywhere (`WTR040`, an O read as 0 allowed) offers every
card indexed under that code (`byFabCode`). Each side of a double-sided number is indexed. FaB is in
`NAME_ON_TOP`, so the name read at the top counts. Red/Yellow/Blue versions have **different numbers**, so the
code separates them. The picture alone struggles: FaB is the weakest game for the picture search at 77–80% #1
(top 5 100%), because the three pitch versions share art (`docs/scanner-ai.md`, 2026-11-10; not trained on FaB).
The scan review offers Rainbow / Cold Foil and 1st Edition as the Finish row (`docs/card-scanner.md`). No real
FaB scans are in `scripts/scanner-realscans.json`.

## 11. Known gaps and ideas

- **Headline price = Unlimited.** For early-set chase cards the 1st / Alpha cold foil is worth many times more
  (Heart of Fyendal $1,593.99 vs $186.97). A copy logged without a printing is undervalued, and so is the
  Cardex grid. Ideas: show "from $X" with the printing range, or require a printing for edition sets in Add Card.
- **Alpha is labelled "1st Edition".** WTR Alpha and Unlimited are priced correctly (TCGplayer's "1st Edition" =
  Alpha for WTR), but collectors call it Alpha. An `alpha` edition label for the WTR group (as
  `EDITION_GROUPS` does for Pokémon's Base Set Shadowless) would match what's printed.
- **Cold Foil history for Unlimited-only cards** (119 cards) records Rainbow. Extending `historyNeedsVariants()`
  to "more than one foil finish priced" fixes it, at a small storage cost.
- **No graded prices at all.** A FaB slab shows its raw price. Worth re-probing PriceCharting (or another graded
  source) now and then; the job picks a list up automatically once one exists.
- **15% unpriced, invisible to staff.** Old deck reprints have few sales. `stagnantReason()` never lists linked
  cards, so `/admin/stagnant` doesn't show them. A "linked, unpriced 30+ days" view would let staff hand-price the
  ones collectors own.
- **`None` rarity** (156 cards) isn't in `CARDEX_RARITY_ORDER`, so `findNewRarities()` (`lib/api/syncHealth.ts`)
  reports it as new on staff-portal syncs, and it sorts in the middle. Add it (or relabel it "Art Card").
- **Shared set codes** (`GEM` ×6, `IAR` ×2): price history files those sets together under one `setKeyOf()` key,
  so their month docs grow.
- **Staff Sync button** can time out for FaB. It needs the CLI, or a chunked sync.

## 12. Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-11-10 | FaB added on the shared TCGplayer engine (`5bb0775`), English singles only | No free card database (owner) |
| 2026-11-10 | FaB prices every edition × finish in `variantPrices` (Pokémon's scheme); `rainbow` / `cold` finishes added to `pokemon-variants.mjs` | Editions and foil types differ hugely in price; one pair can't express them |
| 2026-11-10 | Pitch "(Red)/(Yellow)/(Blue)" stays in the name (`keepInName`) | They are different cards, not versions |
| 2026-11-18 | No PriceCharting list for FaB | Every slug tried returned the video-game list |
| 2026-11-25 | Low prices taken from the same printing as the market price; missing printings keep their last price (`a4f0bed`) | Lows were coming from a different printing than the headline |
| 2026-12-16 | Welcome to Rathe's 1st Edition labelled "Alpha (1st Ed)"; printings sold but unpriced (an unsold Cold Foil) offered as "no price" instead of hidden | Variant study (`reports/Card variants in the add card flow.md`) |

## 13. Where the code lives

| File | What it does |
|---|---|
| `scripts/lib/tcgplayer-games.mjs` | Shared engine; `TCGPLAYER_GAMES.fab`, `printingKeyOf()`, `printingPricesOf()`, `printingFields()`, `mergePrices()` |
| `scripts/lib/pokemon-variants.mjs` | `EDITIONS`, `FINISHES` (`rainbow`, `cold`), `defaultEdition()`, `variantPrice()`, `historyNeedsVariants()` |
| `scripts/lib/catalog-sync.mjs` | `planTcgplayerGame()` / `downloadTcgplayerGame()` / `downloadFaB()`; `syncToFirestore()` |
| `scripts/lib/tcgplayer-games.test.mjs` | `npm run test:tcgplayer-games` |
| `scripts/tcgplayer-games-report.mjs` | Read-only check (`-- --only fab`) |
| `.github/workflows/sync-tcgplayer-games.yml` | Daily sync |
| `lib/types.ts` | `PRINTING_GAMES`, `TCGPLAYER_SOURCED_GAMES` / `isTcgplayerSourced()` (the six engine games: "Foil" not "Holo" in eBay terms, shared sets/search/routes) |
| `components/PrintingTags.tsx` | The "Rainbow Foil" / "Cold Foil" (and 1st Ed) tags beside a copy's name; labels from `FINISH_LABELS` in `pokemon-variants.mjs` |
| `lib/pricing.ts` | `nearMintPrice()` / `copyPrice()`: printing-exact pricing |
| `lib/api/search.ts` · `components/inventory/AddCardDialog.tsx` | One search row; the printing picker |
| `lib/utils.ts` | `printingText()`, eBay "Rainbow Foil" / "Cold Foil" / "1st Edition" terms |
| `scripts/lib/price-history.mjs` | `priceTuple()`: what history keeps |
| `lib/scan/scanMatch.ts` | `fabCodes` / `byFabCode` |
