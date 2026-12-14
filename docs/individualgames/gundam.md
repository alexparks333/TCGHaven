# Gundam Card Game — case study

**Catalog key(s):** `gundam` · **Status:** Live since 2026-11-10
**Source type:** A — shared TCGplayer engine
**Last reviewed:** 2026-12-13 (scorecard 2026-12-14)

## 1. At a glance

| | |
|---|---|
| **Card list from** | TCGplayer category 86 via tcgcsv: every single in it. No check source. |
| **Raw price from** | TCGplayer market price (tcgcsv `ProductsAndPrices.csv`), once a day |
| **Printing prices** | One price per card in practice. Each product has either a Normal or a Holofoil price (only 1 card has both). Parallels (`+`, `++`) are their own cards |
| **Graded prices** | PriceCharting `other-tcg-cards` list: by TCGplayer product id, plus set + name + number backup matching where the daily self-check passes |
| **Images from** | TCGplayer CDN (`tcgplayer-cdn.tcgplayer.com/product/{id}_200w.jpg`), JPG |
| **Card id** | `tcg-{productId}`, set on first sync and never changed |
| **Sync** | Daily 21:45 UTC, `.github/workflows/sync-tcgplayer-games.yml` (`npm run download-cards -- --only gundam,…`), plus the staff portal Sync button |
| **Scanner** | Yes. Reads the dash code (`GD01-118`) anywhere on the card; parallels tie and the picture or the person picks |
| **Live numbers** (2026-12-14) | 2,201 cards · 27 sets · 99.2% priced · 99.8% with image · 454 graded-priced |
| **Accuracy** | ★★★★☆: every parallel and promo TCGplayer sells is its own priced card. A few thin-market chase prices are wildly off ($9,999 Wing Gundam LR+). |
| **Ease of data** | ★★★★☆: one feed, no matching, but the name parser needs a hand-tuned `variantOnly` list to tell mobile-suit forms from versions. A new promo label can need a regex tweak. |
| **Biggest risk** | Absurd TCGplayer market prices on single sales of rare parallels (7 cards over $2,000 on 2026-12-13) inflate collection values, and we use them as-is. |

## 2. The game in brief

The **Gundam Card Game** is a playable TCG from **Bandai**, released worldwide in English in July 2025
(Newtype Rising, `GD01`), after the *Edition Beta* preview in early 2025. Players field Units (mobile
suits), Pilots that pair with them, Commands and Bases, coloured by series (blue, green, red, white,
purple…), with a resource deck alongside the main deck.

The release rhythm is a main booster about every three months (`GD01` Newtype Rising … `GD06` Stardust
Trails, 2026-10-30), several **Starter Decks** around each (`ST01`–`ST14`), an extra booster (`EB01`
Eternal Nexus), a Deck Build Box (`SC01`), and a large stream of promos: store tournament
participant/winner packs, championship packs, event and expo exclusives, Premium Card Collections, and
resource/EX Base **tokens**.

We cover the **English** printing only: TCGplayer's category, scoped by the owner on 2026-11-10.

## 3. How the cards are structured

### Set and card numbering
- The number is the set code plus a three-digit card number: **`GD01-118`**, `ST07-011`, `EB01-…`.
  There is no `/total` and no overnumbering. Rarer versions **share the base card's number**.
- Tokens use their own prefixes: `EXBP-001` (EX Base), `EXRP-001` (EX Resource), `RP-001` (Resource),
  `T-005` (unit tokens).
- Promos keep the number of the card they reprint (e.g. "Destined Battle" `GD04-107` in Gundam
  Promotional Cards). The promo is told apart by the label in its name ("Store Tournament Winner Pack 01").
- TCGplayer abbreviations become our set codes: `GD01`…`GD06`, `ST01`…`ST14`, `EB01`, `SC01`,
  `GCG-PR` (promos), `EXBP` / `EXRP` / `RP` (tokens), `GD01_b` (Edition Beta).

### Rarity ladder
| Code / name | What it is | How you spot it | Roughly how rare |
|---|---|---|---|
| C — Common | Base commons | Rarity letter by the number | Most of each pack |
| U — Uncommon | Base uncommons | `U` | Several per pack |
| R — Rare | Base rares | `R` | About one per pack |
| LR — Legend Rare | The set's chase base cards | `LR`, special frame | A few per box (community estimates) |
| C+ / U+ / R+ | **Parallels** of the lower rarities: alternate art, foil, same number | A `+` after the rarity | Share the premium slot with LR; can be rarer than LR+ |
| LR+ | Parallel of a Legend Rare | `LR+` | Premium slot |
| LR++ / C++ | The rarest parallels in a set | `++` | Roughly a case-level pull |
| Promo | Event, store and product promos and tokens | Promo stamp or label | Not in boosters |

**`+` is a version, not a different card**: it plays the same as the base. Rarity facts and slot
behaviour are from [Beckett](https://www.beckett.com/news/gundam-card-game-rarities-explained/) and
[geekydomain](https://geekydomain.com/blogs/guides/gundam-tcg-rarity-guide). Bandai publishes no official
pull rates, so all odds above are community estimates.

Our catalog's rarities (2026-12-14) are TCGplayer's words: Common 769 · Uncommon 298 · C+ 282 · Rare 274 ·
R+ 152 · Legend Rare 141 · LR+ 113 · Promo 110 · U+ 42 · LR++ 16 · C++ 4. TCGplayer spells the base
tiers out ("Legend Rare") and keeps the parallels as codes (`LR+`). Both appear as-is, because there is no
`RARITY_LABELS_BY_GAME` entry for Gundam.

### Variants and printings
| Version | In our catalog |
|---|---|
| Base card (C / U / R / LR) | One card, one price (Normal or Holofoil, whichever TCGplayer has) |
| Parallels `C+` `U+` `R+` `LR+` `LR++` `C++` | Separate cards: `rarity` and `variant` both carry the mark (`variant: 'LR+'`) |
| `SP`, `EX`, `GQ`, `Link Rare` treatments | Separate cards, the label in `variant`, often combined: `EX · LR+`, `R+ · Link Rare` |
| Promo packs and events (Store Tournament Winner Pack 01, Championship Participation Pack, Premium Card Collection, Anime Expo 2025…) | Separate cards, the source in `variant` |
| Serialized | Separate card (`EX Base (EXBP-028 · 1st Anniversary Event · Serialized)`) |
| Mobile-suit forms and factions ("(Destroy Mode)", "(MA Mode)", "(EW)", "(Neil)") | **Part of the name**, not a version |

There are 290 distinct `variant` strings. 1,019 of 2,201 cards have one.

## 4. How our catalog models it

`catalog/gundam/cards/{id}`, built by `scripts/lib/tcgplayer-games.mjs` `cardFromProduct()`:

- **id** `tcg-{productId}`, never changes (rules 8, 37). `card.apiId` = this id.
- **name / variant**: `splitName()` peels trailing `(…)` groups off TCGplayer's product name, but **only those
  matching Gundam's `variantOnly` regex**: a `+`, a bare rarity code (`SP|EX|GQ|LR|R|U|C|Link Rare|…`), a
  number, a card code (`ST07-001`), or a where-it-came-from word (pack, collection, set, sleeves, event,
  championship, tournament, promo, premium, resource, serial, newtype challenge, expo…). Anything else, like
  "(Destroy Mode)", stays in the name. So "Chaos Gundam (MA Mode) (R+)" becomes name
  "Chaos Gundam (MA Mode)", `variant: 'R+'` (tested in `tcgplayer-games.test.mjs`).
- **number** unchanged. **set** = TCGplayer abbreviation, else the number's prefix (`GD01-118` → `GD01`,
  `setCodeOf()`). **rarity**, **cardType**, `tcgProductId`, `tcgGroupId`.
- Gundam extras: **`color`** ← "Color" (1,926 cards).
- Prices: `marketPrice` / `marketPriceFoil` (+ the unused lows), `priceModel: 'foil'`.
- **Sets and Cardex**: `catalog_meta/gundam.sets` comes from the sync. `setTypeOf()` maps `promo` to
  /promo|token/, `starter` to /starter deck|deck build box/, `special` to /edition beta/, and `booster` to
  everything else. The groups are "Booster Sets" (7), "Starter Decks" (15), "Edition Beta" (1) and
  "Promos & Tokens" (4).
- Rarity sort: `CARDEX_RARITY_ORDER` (`lib/api/catalog.ts`) puts each `+` right after its base:
  `C+ 170, C++ 171, U+ 172, R+ 173, Legend Rare 174, LR+ 175, LR++ 176`.
- Colour `#b0283c`. Hand overrides (rule 43) are available; none are set.

## 5. Card data source

**The shared engine (all six Type A games).** `planTcgplayerGame()` / `downloadTcgplayerGame()`
(`scripts/lib/catalog-sync.mjs`) download TCGplayer's group list and each group's `ProductsAndPrices.csv`
from tcgcsv. `buildTcgplayerCatalog()` (`tcgplayer-games.mjs`) makes one card per single (a product with a
number or a rarity; `isSingle()`). **Existing cards never change what they show. Only prices refresh.**
Siblings on the same engine: [swu.md](./swu.md), [fab.md](./fab.md), `digimon.md`, `palworld.md`, `cyberpunk.md`.

**Gundam's settings block** (`TCGPLAYER_GAMES.gundam`): category 86, `minGroups: 20`, `priceModel: 'foil'`,
the `variantOnly` whitelist (Gundam is the only game that whitelists versions rather than blacklisting
name brackets), numbers unchanged, extras `color`, set types as above.

- `dropNumberSuffix()` removes a trailing number TCGplayer sometimes appends ("… - GD01-046") when it is the
  card's own number.
- On 2026-12-13: 28 tcgcsv groups made 2,201 cards in 27 sets. 0 new, 0 duplicates, 0 would change, 18
  unpriced, 5 without a photo (new tokens, `tcg-711500` Tallgeese Token).
- New sets and new promo packs arrive by themselves. A promo label whose words aren't in `variantOnly`
  (say, a new event name) stays in the **name**. It is still a correct separate card, just displayed with the
  label in the name instead of as a version.

## 6. Prices

### Raw (ungraded)
- TCGplayer market price. A "Normal" row goes to `marketPrice`, and "Holofoil" (TCGplayer's word for Gundam's
  foil) goes to `marketPriceFoil` (`isFoilSubtype()`). On 2026-12-14: 1,204 cards are foil-only, 978 are
  normal-only, and 1 has both. So each product effectively has **one price**, and `nearMintPrice()`
  (`base || foil`, or `foil || base` for a foil copy) returns it whatever the copy's foil flag says.
- Raw copies are × `CONDITION_MULTIPLIER` (rule 40). A price missing today keeps its last value (`mergePrices()`).
- No stagnant fallback in practice. Every card has a product id, so `stagnantReason()` never lists an
  unpriced one. Staff hand prices (rule 42) are possible.
- **Outliers are used as-is.** Report over $2,000 on 2026-12-13: EX Base Serialized $10,000, Wing Gundam
  (LR+, Edition Beta) $9,999, Wing Gundam Zero (EW) (LR++) $3,811, Freedom Gundam (Newtype Challenge 2026
  Mission 1) $3,093, Gundam (GD01-001 · LR++) $2,603, Strike Freedom Gundam (LR++) $2,322, Char Aznable
  (C+) $2,300. Some are real Edition Beta and serialized chase cards. Others look like single odd sales.

### Graded (PriceCharting)
Gundam is inside PriceCharting's `other-tcg-cards` list (`scripts/pricecharting-sync.mjs`). Cards match by
`tcgProductId`, and rows **without** a TCGplayer id match by set + name + number (`backupMatch()`) whenever
the daily self-check `validateBackup()` passes. On 2026-11-21 Gundam scored 0 wrong of 53, so backup matching
was on. 454 cards are graded-priced (2026-12-14). Rule 39 applies: shown only with the citation, only while
`GRADED_PRICES` is on.

### Price history
`[m, mf, l, lf]` per card per day (`price_history/gundam/…`). This is complete for Gundam (one price per card).

## 7. Images

TCGplayer product photos through `cardImage()` (rule 32): 2,196 of 2,201 (99.8%). The 5 without a photo are
new tokens/cards TCGplayer hasn't photographed (`imageCount` 0). They show No Image and fill in on a later sync.

## 8. Sync and operations

- Daily at **21:45 UTC** (`sync-tcgplayer-games.yml`), together with the other five Type A games.
- Manual: `npm run download-cards -- --only gundam`, or the staff portal Sync button (`app/api/sync/gundam`).
  With 28 groups it is quick.
- Guards: refuses if fewer than **20** groups come back or more than 10% of downloads fail. Failed groups keep
  their set entry. `syncToFirestore()` never deletes, respects staff edits, and writes only changes.
- Failure: the GitHub job fails and is emailed; `sync_status/gundam` shows it on the Sync panel.

## 9. Accuracy and tests

- `npm run test:tcgplayer-games` (CI) has the most Gundam cases of any game: forms kept in the name
  ("Full Armor Unicorn Gundam (Destroy Mode)", "(EW)"), parallels split ("The-O (LR+)"), card-code and promo
  versions, serialized multi-bracket names, the `GD01` code fallback, set types, and a foil-only parallel's
  price fields.
- `npm run tcgplayer-games-report -- --only gundam` (read-only): on 2026-12-13, no problems, but 7 cards over
  $2,000 to eyeball.
- `npm run test:scan` covers `ST02-001` beating a name read.
- **The rating:** right card for every product. Prices come from the market of record but include a handful of
  single-sale outliers, and there is no independent card list.

## 10. Scanner

`lib/scan/scanMatch.ts` puts Gundam in `DASH_CODE_GAMES`. Any `GD01-118` / `ST07-011` read **anywhere** on the
card offers every card with that code (strength 60). The base card and its parallels and promos share the
code, so they **tie**. The picture search (`docs/scanner-ai.md`; Gundam is fingerprinted but was never trained
on, 96% #1 across the untrained games in fake phone shots) or the person picks. Parallels often have
different art, which helps the picture. Same-art promos (winner packs) don't.

## 11. Known gaps and ideas

- **Outlier prices.** A guard that flags or caps a parallel priced more than N× its base card (or with too few
  sales) would stop a $9,999 single sale inflating a portfolio. Today the report only lists them.
- **`variantOnly` is a whitelist.** Every new promo vocabulary word ("Fest", "Expo", "Mission 2") needs a regex
  edit, or the label lands in the name. A report line listing products whose name keeps an unrecognised
  bracket would catch these.
- **Two vocabularies for rarity**: "Legend Rare" spelled out, `LR+` as a code. A `RARITY_LABELS_BY_GAME.gundam`
  map (e.g. LR+ → "Legend Rare Parallel") would read better in filters and tooltips.
- **Promos tie on code** with the base card in the scanner and look identical in the grid apart from `variant`.
  Collectors must pick the right promo by hand.
- **The foil flag carries no real choice** for Gundam (one price per product). Search already shows a
  foil-only product as one row (`lib/api/search.ts`), but a copy's `isFoil` just mirrors which field TCGplayer
  used ("Holofoil" for most LRs and parallels). eBay links then add "Foil" to the search, which may narrow it
  wrongly for cards that aren't visibly foil.

## 12. Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-11-10 | Gundam added on the shared TCGplayer engine (`5bb0775`), English singles only | No free card database (owner) |
| 2026-11-10 | `variantOnly` whitelist instead of `keepInName` | Mobile-suit forms ("(Destroy Mode)") are part of the printed name; only rarity marks and source labels are versions |
| 2026-11-10 | Parallels (`+`, `++`) are separate cards with the mark in `variant` | TCGplayer sells each as its own product |
| 2026-11-18 | Graded prices from `other-tcg-cards` (439 matched in the first dry run) | Gundam isn't a named PriceCharting list |
| 2026-11-21 | Set + name + number backup matching on for Gundam (0 wrong of 53) | About 1 in 5 PriceCharting rows have no TCGplayer id |
| 2026-11-25 | Missing prices keep their last value (`a4f0bed`) | No false $0 days |

## 13. Where the code lives

| File | What it does |
|---|---|
| `scripts/lib/tcgplayer-games.mjs` | Shared engine; `TCGPLAYER_GAMES.gundam` (incl. `variantOnly`) |
| `scripts/lib/catalog-sync.mjs` | `planTcgplayerGame()` / `downloadTcgplayerGame()` / `downloadGundam()`; `syncToFirestore()` |
| `scripts/lib/tcgplayer-games.test.mjs` | `npm run test:tcgplayer-games` |
| `scripts/tcgplayer-games-report.mjs` | Read-only check (`-- --only gundam`) |
| `.github/workflows/sync-tcgplayer-games.yml` | Daily sync |
| `lib/api/tcgplayerGames.ts` · `lib/api/tcgplayerGameRoutes.ts` | Sets/search/display name · price and sync routes |
| `lib/api/catalog.ts` | `CARDEX_RARITY_ORDER` (the `+` ordering) |
| `lib/pricing.ts` | `nearMintPrice()` / `copyPrice()` |
| `lib/scan/scanMatch.ts` | `DASH_CODE_GAMES` code matching |
| `scripts/pricecharting-sync.mjs` · `scripts/lib/pricecharting.mjs` | Graded prices, `backupMatch()` / `validateBackup()` |
| `docs/games.md` | "TCGplayer-sourced games": long-form history |
