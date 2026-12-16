# Disney Lorcana — case study

**Catalog key(s):** `lorcana` · **Status:** Live since 2026-08-02 (in the first commit; catalog moved to Firestore 2026-08-04)
**Source type:** B — TCGplayer + a checking source (lorcast is the card list; TCGplayer via tcgcsv fills the promo groups lorcast lacks)
**Last reviewed:** 2026-12-13 (scorecard 2026-12-14)

## 1. At a glance

| | |
|---|---|
| **Card list from** | lorcast (`api.lorcast.com/v0/cards/search`) for every numbered set and the promo sets lorcast knows. TCGplayer's Lorcana category (tcgcsv category 71) adds the groups lorcast lacks (D23, Disney Lorcana Promo Cards, Illumineer's Quest). There is no separate check source: the two lists are matched only to avoid adding a card twice |
| **Raw price from** | lorcast's `prices.usd` / `prices.usd_foil`, which follow TCGplayer's market price (spot check 2026-12-13: Aladdin – Heroic Outlaw Enchanted, lorcast $112.31 vs tcgcsv $111.32). `tcg-` cards take tcgcsv `marketPrice`, falling back to `midPrice`. The cron runs twice a day |
| **Printing prices** | One card per printing number. Normal and foil are two prices on the same card (`marketPrice` / `marketPriceFoil`), picked with Finish chips (Normal / Cold Foil, plus Holofoil where TCGplayer sells one — `variantPrices`) in Add Card since 2026-12-16. Epic, Enchanted and Iconic exist only in foil, so their price is in `marketPriceFoil` |
| **Graded prices** | PriceCharting `lorcana-cards`, matched by `tcgProductId` (lorcast's `tcgplayer_id`), plus automatic set + name + number backup matching (on for Lorcana). "[Foil]" rows are kept as the foil version |
| **Images from** | `cards.lorcast.io`, AVIF, `digital/large` (~50 KB). `tcg-` cards use TCGplayer photos (JPG) |
| **Card id** | lorcast's card id (`crd_…`) for lorcast cards; `tcg-{productId}` for TCGplayer-only cards. Never changes |
| **Sync** | `/api/cron/sync-prices` (Vercel Cron 16:00 + 21:15 UTC; GitHub `sync-prices.yml` 09:00 + 21:00 UTC as backup), `npm run download-cards`, the staff portal's Sync button |
| **Scanner** | Supported. It reads "143/204 • EN • 10" (number / total • language • set number), then the picture AI checks the match |
| **Live numbers** (2026-12-14) | 3,679 cards · 24 sets · 99.3% priced · 100.0% with image · 1,214 graded-priced |
| **Accuracy** | ★★★★☆ — every main-set printing is its own priced card, and foil is a real second price. The weak corner is the TCGplayer-only promo groups: their rarity names differ from lorcast's, one set is in twice, and they go through hand review |
| **Ease of data** | ★★★☆☆ — two sources joined by name text (no shared id until lorcast's `tcgplayer_id`). lorcast hides its top rarities from text search, and one lorcast outage already caused 2,942 duplicate cards |
| **Biggest risk** | A new rarity lorcast hides from text search (rule 4) — missing until someone adds it to the rarity query list. (New sets listed on TCGplayer first are now held, not duplicated — 2026-12-14.) |

## 2. The game in brief

Disney Lorcana is a playable trading card game from **Ravensburger**, using Disney characters
("Glimmers"). It launched in August 2023 with *The First Chapter*. Players race to collect 20 lore.
Cards are inked into an "inkwell" to pay for others. A deck may use at most two of the six **ink
colours**: Amber, Amethyst, Emerald, Ruby, Sapphire and Steel. Each set has 36 cards of each colour
(lorcast, set 1). We don't store ink in the catalog.

**Release rhythm:** about four main sets a year, numbered 1, 2, 3 and so on (lorcast `set.code`).
Each is sold as 12-card boosters, starter decks and an "Illumineer's Trove". Main sets so far
(lorcast `/v0/sets`, 2026-12-13): The First Chapter (1), Rise of the Floodborn (2), Into the
Inklands (3), Ursula's Return (4), Shimmering Skies (5), Azurite Sea (6), Archazia's Island (7),
Reign of Jafar (8), Fabled (9), Whispers in the Well (10), Winterspell (11), Wilds Unknown (12),
Attack of the Vine! (13) and Hyperia City (14). Into the Inkdark (15, 2027-02-05) is listed on
TCGplayer. Other products:

- **Promo sets:** Promo Set 1–4 (`P1`–`P4`), Challenge Promo (`cp`), D23 Collection, Lorcana
  Challenge Year 3 (`C2`), EPCOT Festival of the Arts (`DIS`).
- **Illumineer's Quest:** co-op boxed products (Deep Trouble, Palace Heist, The Great Hunny Rescue).
- **Collector boxes:** e.g. Curator's Collection: Heroines Edition.

We cover **English only**. Lorcana is also printed in French, German, Italian and Japanese, and those
printings aren't tracked.

Booster structure (12 cards): 6 Commons, 3 Uncommons, 2 Rare-or-better (Rare / Super Rare /
Legendary) and 1 foil slot. Epic, Enchanted and Iconic appear only in the foil slot
([NerdSnack rarity guide](https://nerdsnack.com/lorcana-rarity-guide/),
[Dexerto](https://dexerto.com/gaming/disney-lorcana-rarities-explained-booster-contents-pull-rates-more-2824420)).

## 3. How the cards are structured

### Set and card numbering
The bottom of a card reads e.g. **`143/204 • EN • 10`**: collector number / set size, language, set
number. Every main set has **204** base cards. The chase cards are numbered **above** 204
(overnumbered, see the [glossary](./rarity-glossary.md)). These ranges are from lorcast's set lists,
checked 2026-12-13:

| Sets | 1–204 | Above 204 |
|---|---|---|
| 1–8 (before Fabled) | C / U / R / SR / L | **205–216**: 12 Enchanted |
| 9 Fabled onward | C / U / R / SR / L | **205–222**: 18 Epic · **223–240**: 18 Enchanted · **241–242**: 2 Iconic |

Small oddities seen in the data: set 9 has a Super Rare numbered `0`, and set 12 has a Legendary
`243`. Some cards carry letter suffixes, like `4a`. Promo sets number from 1 within their own set
(`P1` 1–40, D23 1–16). TCGplayer writes the number as `211/204`, and Illumineer's Quest cards look
like `14/37` or even `225/204`. A promo can therefore share a number with a main-set card, but never
within the same set.

### Rarity ladder
| Code / name | What it is | How you spot it | Roughly how rare |
|---|---|---|---|
| Common (`Common`) | Base cards | Rarity symbol at the bottom centre: a plain circle | 72 per set, 6 per pack |
| Uncommon (`Uncommon`) | | Symbol: a triangle-style mark | 54 per set, 3 per pack |
| Rare (`Rare`) | | Symbol: a bronze/coloured mark | 48 per set; shares the 2 rare slots |
| Super Rare (`Super_rare` from lorcast; `Super Rare` on TCGplayer rows) | | Silver symbol | 18 per set |
| Legendary (`Legendary`) | Top base rarity | Gold pentagon symbol | 12 per set |
| Epic (`Epic`) — since Fabled (set 9) | Frameless art, rainbow foil, tinted text | Rainbow shell symbol, number 205–222 | 18 per set; foil slot only |
| Enchanted (`Enchanted`) | Full-art alternate art of a base card | Rainbow hexagon symbol, number above 204 | 12 per set (sets 1–8), 18 from set 9; about 1 in 70–99 packs (community estimate, NerdSnack) |
| Iconic (`Iconic`) — since Fabled | New full-card art, lore-star foil, 3D hot stamp | Rainbow ring symbol, number 241–242 | 2 per set; about 1 in 1,600 packs (rough estimate, NerdSnack) |
| Promo (`Promo`) | Promo-set cards, event prizes, D23, Disney100 | Promo set code, own numbering | Not packed |
| Quest (`Quest`) | TCGplayer's rarity for Illumineer's Quest cards | Only on `tcg-` cards | Boxed product |

Sources for Epic and Iconic: [Ravensburger's Fabled page](https://www.disneylorcana.com/en-US/product/fabled)
(18 Epic and 2 Iconic per set) and [Rare Candy](https://rarecandy.com/blog/collectors-guide-lorcanas-new-card-rarities).
The chase cards are Enchanted, Iconic and, to a lesser extent, Epic and Legendary.

**What our catalog holds** (scorecard 2026-12-14): Common 1,026 · Uncommon 767 · Rare 684 ·
Promo 299 · Enchanted 241 · Super_rare 240 · Legendary 177 · Epic 108 · Quest 103 · Super Rare 22 ·
Iconic 12. `Super Rare` (with a space) and `Quest` come from TCGplayer rows (`extRarity`) on `tcg-`
cards. lorcast spells it `Super_rare`. The two spellings mean the same tier but aren't merged (see
§11).

### Variants and printings
- **Foil / non-foil** (TCGplayer: "Normal" / "Cold Foil"): every C–L card exists in both. In our
  catalog this is **one card with two prices**, `marketPrice` and `marketPriceFoil`. A copy's
  `isFoil` picks which one it uses.
- **Epic / Enchanted / Iconic** are always foil (TCGplayer: "Holofoil"). Each is a **separate card**
  with its own number above 204, even when it shows the same character as a base card.
- **Promo reprints** (a base card reissued with a promo stamp or number) are separate cards in their
  promo set.
- **Languages:** not covered.

## 4. How our catalog models it

Each card is a doc at `catalog/lorcana/cards/{id}`, built in `downloadLorcana()`
(`scripts/lib/catalog-sync.mjs`):

| Field | From | Notes |
|---|---|---|
| `id` | lorcast `id` (`crd_…`) or `tcg-{productId}` | Fixed once, never changes. `apiId` on inventory = this (rule 8) |
| `name` | `"{name} - {version}"` | e.g. "Mickey Mouse - Bob Cratchit". Code splits on `" - "` to get the parts back (`searchLorcanaCards()`, the scanner) |
| `set` | lorcast `set.code` ("1", "P2", "D23"); `tcg-` cards use the TCGplayer `groupId` | The scanner matches this against the printed set number |
| `setName` | lorcast `set.name` / the TCGplayer group name | **The match key** everywhere: inventory, the Cardex, the registry (rule 12) |
| `number` | `collector_number`, as text | `tcg-` cards: `parseInt(extNumber)` |
| `rarity` | lorcast `rarity` (or TCGplayer `extRarity`, defaulting to `Promo`) | Raw values, see §3 |
| `imageUrl` | `image_uris.digital.large` → `normal` → `small` | AVIF (rule 6) |
| `marketPrice` / `marketPriceFoil` | `prices.usd` / `prices.usd_foil` | 0 when lorcast has none |
| `tcgProductId` | lorcast `tcgplayer_id` (since 2026-11-18) | Used by PriceCharting. 84.2% of cards have it |

Notes on the model:

- **No `variantPrices` and no finish/edition.** Lorcana is a "classic pair" game in `nearMintPrice()`
  (`lib/pricing.ts`): `isFoil ? (foil || base) : (base || foil)`.
- **Inventory match:** by `apiId`. If a copy has none, the fallback is `card.set === setName &&
  number` (`getOwnedInfo()`, `components/pages/CardexPage.tsx`). Inventory `card.set` is the set name
  and `card.setCode` is lorcast's numeric code.
- **Sets and the Cardex:** grouping comes from the registry (`registry/main` → `lorcana.sets[]`, each
  with `cardexGroup`), not automatic. Groups are "Booster Sets", "Special Sets" and "Promos & Other",
  plus a "D23, Cruise & Special" bucket for unmatched copies (`buildGroupsByGame()`). A set name the
  sync hasn't seen before is added as `cardexGroup: 'Special Sets', needsReview: true`
  (`app/api/sync/lorcana/sync.ts`). `getLorcanaSets()` (`lib/api/lorcana.ts`) takes lorcast's live
  `/sets` list and merges in the registry's manual sets.
- **Rarity labels and colours:** Lorcana has no entry in `RARITY_LABELS_BY_GAME` (`lib/utils.ts`).
  Labels are the raw value with its first `_` replaced by a space ("Super rare"). Colours live in
  `RARITY_COLORS` (`CardexPage.tsx`). Sort order is `CARDEX_RARITY_ORDER` (`lib/api/catalog.ts`):
  Common → Uncommon → Rare → Super_rare → Legendary → Enchanted → Epic → Iconic → Promo. `Quest` and
  `Super Rare` aren't in either map, so they sort last and are shown in the default grey.
- **Staff can change:** rarity and set by hand (rule 43, `rarityOverride` / `setOverride`; none in use
  on 2026-12-14), any field in Admin Catalog (wins until the next change), hide/unhide, a hand price
  for a stagnant card (rule 42), and every `tcg-` card's placement in Needs Review.

## 5. Card data source

`downloadLorcana()` runs in three phases:

1. **Text searches**: `q=a, e, i, o, u, y, th`, `page_size=500`. lorcast returns every match in one
   response with no paging (`q=a` returned 2,279 cards on 2026-12-13). This picks up Common through
   Legendary, plus Promo.
2. **Rarity searches** (rule 4): `rarity:enchanted, epic, iconic, mythic, special`. Epic and Iconic
   **only** come back from these queries, and most Enchanted cards do too (`q=a` returns 3 of 241).
   `mythic` and `special` now return an error (not lorcast rarities) and are swallowed. A future new
   rarity must be added here by hand. `findNewRarities()` only notices a new rarity if some query
   returned it.
3. **TCGplayer-only groups**: lists every tcgcsv group in category 71 (21 on 2026-12-13) and reads
   each `ProductsAndPrices.csv` by header name (rule 28). Rows without `extNumber` (sealed product)
   are skipped. A group is kept only if **at least half** its rows don't match a lorcast card on
   `name|setName`. Each kept row becomes `tcg-{productId}`, with Normal and Foil rows merged into one
   card's two prices.

Rows in a kept group then go through **Needs Review** (`reviewTcgplayerPromos('lorcana', …)`), which
records a `registry.lorcana.placements` entry for each. Staff Accept, Ignore (hidden until offered
again) or Deny (hidden for good), and can move, rename or set a picture — the same board as
Riftbound's ([riftbound.md §5 "Needs Review placements"](./riftbound.md#needs-review-placements)),
without the "Riot art" picture and keeping TCGplayer's name as-is. **New rows are visible
before anyone reviews them.** This phase is skipped entirely when lorcast returned fewer than
`LORCAST_HEALTHY_MIN` (2,500) cards, so an outage can't make real sets look "unknown".

**Linking unpriced lorcast cards:** a lorcast card with no price and no `tcgplayer_id` (in practice
the Illumineer's Quest cards) is linked to the `tcg-` product with the same loose name and number,
when exactly one priced product matches. It takes that product's id and prices. Each sync redoes this.

**Left out:** sealed product, and Into the Inkdark (sealed only on TCGplayer so far). Non-English
printings aren't covered.

**Completeness:** lorcast lists 27 sets (2026-12-13). The scorecard counts 24 sets in the catalog
(2026-12-14). The gap between the two wasn't measured set by set. A new main set appears on lorcast within days of release, and the
next sync adds it with no code change. Its registry entry is auto-added for review.

## 6. Prices

### Raw (ungraded)
- **Source:** lorcast `prices.usd` (normal) and `prices.usd_foil` (foil), which follow TCGplayer's
  market price. lorcast updates once a day ([lorcast API docs](https://lorcast.com/docs/api)), so the
  09:00 UTC cron mostly re-reads yesterday's figures. `tcg-` cards are priced from tcgcsv's
  `marketPrice`, or `midPrice` when `marketPrice` is empty.
- **Printing:** `copyPrice()` → `nearMintPrice()`. A foil copy uses `marketPriceFoil`, falling back to
  `marketPrice`, and a non-foil copy the reverse. Foil-only rarities have `marketPrice: 0`, so they
  always end up on the foil price. Add Card's search (`lib/api/search.ts`) offers one entry per foil-only
  card (`FOIL_ONLY_RARITIES`), or a normal row plus a "✦ Foil" row.
- **Condition:** a raw copy = the NM price × `CONDITION_MULTIPLIER` (rule 40).
- **Fallbacks:** stagnant cards (rule 42, `scripts/lib/stagnant.mjs`; Lorcana is included) can take a
  staff price (`priceSource: 'manual'`, 2 cards on 2026-12-14). Failing that, they take
  PriceCharting's ungraded price (`priceSource: 'pricecharting'`, 0 today). No backup API covers
  Lorcana (`price-fallback.mjs` is Pokémon only).
- **Unpriced:** 26 of 3,679 cards (0.7%) have no price. They show no value. A lorcast card whose price
  drops to 0 is written as 0, because there's no `keepLastPrices` for lorcast cards.

### Graded (PriceCharting)
- List `lorcana-cards` (`scripts/pricecharting-sync.mjs`). PriceCharting rows are matched by TCGplayer
  product id (`productIdOf()`: `tcgProductId`, else the `tcg-` id). A "[Foil]" row is stored as the
  `foil` version, and `gradedVariantKey()` gives a foil slab the foil grade prices (352 such rows
  on 2026-11-19).
- About 9% of PriceCharting's Lorcana rows have no TCGplayer id (2026-11-21). `backupMatch()` matches
  those by set + name + number, because Lorcana passed the daily self-check (0 wrong of 372).
- **1,214 cards** have graded prices (2026-12-14). Every graded price shows with its PriceCharting
  citation (rule 39).

### Price history
Generic (`scripts/lib/price-history.mjs`). Each day's `marketPrice` and `marketPriceFoil` are
recorded per card, keyed by `set`. A graded slab uses `graded_history/lorcana`. Nothing
Lorcana-specific. The tcgcsv archive backfill uses category 71 (`scripts/backfill-price-history.mjs`).

## 7. Images

- **lorcast cards:** `cards.lorcast.io/card/digital/{small|normal|large}/crd_….avif`, AVIF (rule 6).
  Older browsers won't show them: Safari 16+, Chrome 85+ and Firefox 93+ are needed. `cardImage()`
  maps thumb → `small`, grid → `normal`, full → `large`. `sharpImageUrl()` upgrades old inventory
  `digital/small` links to `large`. lorcast's file host isn't rate-limited.
- **`tcg-` cards:** TCGplayer photos (`tcgPhoto()`). The link is left empty while TCGplayer hasn't
  photographed the product, and the parchment placeholder shows instead.
- **Coverage:** 3,678 of 3,679 cards have an image (2026-12-14). Every sync re-checks broken images
  (`syncToFirestore`, `brokenImageIds`). `npm run check-images -- lorcana` checks them on demand.

## 8. Sync and operations

- **Schedule:** `/api/cron/sync-prices` runs `runLorcanaSync()` alongside Pokémon, Riftbound, One
  Piece and Japanese Pokémon (`Promise.allSettled`, 300 s budget). Vercel Cron runs it at 16:00 and
  21:15 UTC (`vercel.json`). `.github/workflows/sync-prices.yml` runs 09:00 and 21:00 UTC as a backup.
- **By hand:** staff portal → Sync → Lorcana (`app/api/sync/lorcana/route.ts`), or
  `npm run download-cards`. Both are read-only toward lorcast and tcgcsv.
- **After the download:** `sync.ts` auto-registers unknown set names and invalidates the registry,
  sets and catalog caches (rules 14 and 15). It then records `syncStatus.lorcana`: new sets, new
  rarities, new placements and image health.
- **Guards:**
  - `LORCAST_HEALTHY_MIN` (2,500): with fewer cards than that, Phase 3 is skipped.
  - The 50% unmatched-ratio rule per TCGplayer group.
  - `syncToFirestore` never deletes, keeps staff edits made since the last sync, keeps hand prices
    and hand overrides, and has `catchUpSince()`.
- **When it fails:** a lorcast outage leaves the cards as they were. One lorcast query failing
  quietly only shrinks `seen`, but a *rarity* query failing would leave that rarity's new cards out
  for the run. Check the sync status panel, and re-run `npm run download-cards` locally.

### Adding a set by hand
A real new set needs nothing: lorcast adds it within days of release, the next sync pulls its cards,
and `sync.ts` auto-registers its name for review. The registry entry is what makes a set show up in
the Cardex, and it is a plain Firestore write (no rebuild). Three routes, from least to most manual:
1. **Admin Catalog → "New Set"** — for a set that isn't synced yet, or a curated/custom one. A set
   made this way (`source: "manual"`) doesn't exist on lorcast at all; `getLorcanaSets()` merges it
   into lorcast's live `/sets` list.
2. **Sync** — does the steps below for real, newly detected sets, with review-required defaults
   (`cardexGroup: 'Special Sets', needsReview: true`).
3. **By hand** — add an entry to `registry/main` `lorcana.sets` (`LorcanaRegistrySet`,
   `lib/api/registry.ts`):

```json
{ "setName": "New Set Name", "code": "XYZ", "lorcastId": "14", "releaseDate": "2026-08-01",
  "cardexGroup": "Booster Sets", "needsReview": false, "source": "manual" }
```

- `setName` must exactly match the cards' `setName` (rule 12) — check in Admin Catalog or
  `GET /api/sets?game=lorcana`.
- `lorcastId` is lorcast's set id, from `api.lorcast.com/v0/sets`.
- `cardexGroup` must be one of the registry's `lorcana.groupOrder` labels ("Booster Sets",
  "Special Sets", "Promos & Other" today), or the Cardex set picker won't show it.
- Save through `updateSetRegistry()` (rule 33). `lib/api/lorcana.ts` and the Cardex read the
  registry at run time, so no code change is needed.

## 9. Accuracy and tests

- **Tests:** there's no Lorcana planner test and no `lorcana-source-report`. Indirect coverage:
  - `npm run test:search` (`lib/api/cardSearch.test.mts`) — Lorcana name + version ranking ("mickey
    enchanted", "elsa 207").
  - `npm run test:scan` — reading "143/204 • EN • 10".
  - `npm run test:realscans` — 30 real Lorcana scans in the CI deploy gate.
  - `npm run test:pricecharting` — Lorcana "[Foil]" rows and link suggestions.
  - `npm run test:stagnant`, `npm run test:rarity` — generic.
- **Known mismatches:**
  - `Super_rare` vs `Super Rare`.
  - Illumineer's Quest: The Great Hunny Rescue exists twice. lorcast has it as "Hunny Rescue –
    Illumineer's Quest" and TCGplayer's group was accepted in Needs Review, so it's a second set (left
    for the Owner, docs/catalog.md).
- **Rating ★★★★☆:** main-set cards and both foil states are priced from TCGplayer's market every day.
  99.3% are priced, and Epic/Enchanted/Iconic are complete (108 / 241 / 12, matching lorcast's
  rarity queries). Points off for the promo corner: hand review, the duplicate Quest set, TCGplayer
  rarity names, and no automatic check against a source.

## 10. Scanner

Supported (`lib/scan/scanMatch.ts`):

- **Detection:** the bottom line `143/204 • EN • 10` gives the fraction plus a set number (`clues.lorcanaSet`).
  A set number after the language is printed only on Lorcana, so it identifies the game.
- **Scoring:** candidates come from `byNum`. A card scores 62 when its `set` equals the read set
  number, else 28.
- **Name check:** the name check uses the part before `" - "`, because the card prints name and version
  on separate lines.
- **Picture AI:** the picture AI index includes Lorcana (`scripts/scanner-index.mjs`), and the
  DINOv2-small pass 7 model was trained with Lorcana in its data.
- **Real scans (`docs/card-scanner.md`):** 28 of 30 added right, 0 added wrong, 2 asked.
- **Weak spots:**
  - `tcg-` promo cards store the TCGplayer `groupId` as `set`, so they never get the set-number bonus.
  - Promos have no "/204"-style total, so a number match alone is ambiguous across promo sets.
  - Foil and non-foil look identical to the picture, so the person chooses.

## 11. Known gaps and ideas

- **Fixed 2026-12-14 — duplicates.** Phase 3 now matches TCGplayer rows to lorcast cards **by
  TCGplayer product id** (lorcast's `tcgplayer_id`, plus the products the quest-card linking step
  finds), not by name alone, and every `tcg-` copy of a product a lorcast card already is gets
  hidden on each sync. That hides 43 live duplicates (the whole Hunny Rescue quest set — lorcast's
  "Hunny Rescue – Illumineer's Quest" stays —, Palace Heist's four 224/204 cards, two promos).
  And a TCGplayer group **shaped like a main set** (120+ singles, most numbered "n/T" with T ≥ 150)
  that lorcast doesn't cover yet is **held** with a warning instead of added, so a new set (Into the
  Inkdark) never goes live twice.
- **Still open — 37 look-alikes:** `tcg-` cards with the same name and number as a lorcast card but
  a different TCGplayer product — mostly TCGplayer's separate "(Foil)" listings in Wilds Unknown,
  Attack of the Vine! and Reign of Jafar, plus reprint-number coincidences (Fabled). Not certain
  duplicates, so left alone; Admin Catalog can hide any that are.
- **Fixed 2026-12-14 — Super Rare spelling:** TCGplayer's `Super Rare` is saved as lorcast's
  `Super_rare`, so the Cardex has one Super Rare toggle. `Quest` is still missing from `RARITY_COLORS`
  and `CARDEX_RARITY_ORDER`.
- **The rarity query list is hand-kept** (rule 4). `mythic` and `special` are dead queries. The next
  new rarity will be missing until someone notices. A check comparing lorcast's per-set `card_count`
  to our count would catch it.
- **No source report or planner test** like Pokémon, One Piece and Yu-Gi-Oh! have.
  `downloadLorcana()` is one ~220-line function inside catalog-sync.mjs. Moving it into
  `scripts/lib/lorcana-*.mjs` with a test would protect rule 4 and the duplicate guard.
- **The duplicate Hunny Rescue set:** resolved 2026-12-14 (the Owner's call) — the lorcast set stays,
  TCGplayer's 37 copies are hidden; its 6 TCGplayer-only extras stay in TCGplayer's group.
- ~~`FOIL_ONLY_RARITIES` lacks `Iconic`~~ — fixed 2026-12-16 (`lib/printings.ts`
  `LORCANA_FOIL_ONLY_RARITIES`).
- **The Holofoil printing** (from Fabled on, a few cards per set — Ariel, Max Goof, Powerline and Mulan in
  Fabled): TCGplayer prices Normal, Cold Foil **and** Holofoil; since 2026-12-16 those cards carry
  all three in `variantPrices` and Add Card offers a Holofoil chip. What this printing physically is
  hasn't been confirmed with a card in hand. Note lorcast's `usd_foil` can be the Holofoil price, not
  the Cold Foil one (Ariel 15/204: $1.19 = Holofoil; Cold Foil $0.53) — the sync takes Cold Foil from
  TCGplayer when they match; the classic foil price (old copies) stays lorcast's.
- **Lost lorcast prices go to $0** instead of keeping the last price, which could make a collection's
  value dip for a day.
- **Ink colour isn't stored**, although lorcast provides `ink`/`inks`. It would allow filtering by
  colour, which collectors use a lot.
- **Non-English printings** aren't covered.

## 12. Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-08-02 | Lorcana in the first commit, from lorcast | Free API with prices inline |
| 2026-08-04 | Catalog moved to Firestore `catalog/lorcana` | One shared truth instead of per-user live calls |
| 2026-09-22 | Rarity toggle on; new-rarity detection on every sync | Iconic had been missing from the Phase 2 queries unnoticed |
| 2026-09-22 | TCGplayer-only groups auto-discovered (50% unmatched rule) | A hardcoded group list needed a deploy per new promo group (Hyperia City) |
| 2026-11-02 | Promo review on Needs Review (`lorcana.placements`); 356 existing promos accepted | Odd cards get a staff look; regular sets don't |
| 2026-11-16 | `LORCAST_HEALTHY_MIN` guard; 2,942 duplicates hidden | A short lorcast answer on 11-14 re-added every real set as `tcg-` cards |
| 2026-11-18 | Save lorcast `tcgplayer_id` as `tcgProductId`; PriceCharting `lorcana-cards` | Graded prices match by TCGplayer id |
| 2026-11-19 | 3,141 duplicate placements removed from Needs Review | They took ~650 KB of `registry/main`'s 1 MiB |
| 2026-11-21 | Backup set + name + number matching on for Lorcana | Self-check 0 wrong of 372 |
| 2026-11-24 | The 2,942 hidden duplicates deleted (Owner's OK; a JSON backup of them is in `~/Developer/TCGHaven-backups/` on the Mac) | No collector held one |
| 2026-11-25 | Unpriced lorcast cards linked to the matching TCGplayer product | Illumineer's Quest cards had no price |
| 2026-12-14 | Exact product-id dedup, main-set hold, `Super Rare` → `Super_rare`; 43 duplicates hidden by the sync | The Owner asked to clean up duplicates for good (Hunny Rescue, Palace Heist, promos) |
| 2026-12-16 | One search row per card with Finish chips (Normal / Cold Foil / Holofoil) instead of a separate "✦ Foil" row; a Cold Foil with no sale yet is offered as "no price"; Holofoil third price kept from TCGplayer; Iconic foil-only | The Owner: "Fix Lorcana and Riftbound" (`reports/Card variants in the add card flow.md`) |

## 13. Where the code lives

| File | What it does |
|---|---|
| `scripts/lib/catalog-sync.mjs` `downloadLorcana()` | The three phases, the duplicate guard, linking, writing |
| `scripts/lib/catalog-sync.mjs` `reviewTcgplayerPromos()` | Needs Review placements for `tcg-` cards |
| `app/api/sync/lorcana/sync.ts` / `route.ts` | Sync entry; auto-registers new set names; sync status |
| `app/api/cron/sync-prices/route.ts`, `vercel.json`, `.github/workflows/sync-prices.yml` | Twice-daily schedule |
| `lib/api/lorcana.ts` | Catalog search (`searchLorcanaCards()`), `getLorcanaSets()` |
| `lib/api/search.ts` (`game === 'lorcana'`) | Add Card rows: normal / "✦ Foil" / foil-only |
| `lib/pricing.ts` `nearMintPrice()` | Normal/foil pair |
| `lib/api/catalog.ts` `CARDEX_RARITY_ORDER`; `components/pages/CardexPage.tsx` `RARITY_COLORS`, `getOwnedInfo()`, `buildGroupsByGame()` | Rarity sort and colour, inventory match, registry groups |
| `lib/api/registry.ts` | `lorcana.sets` / `groupOrder` / `placements` |
| `lib/cardImage.ts`, `lib/utils.ts` `sharpImageUrl()` | lorcast image sizes |
| `lib/scan/scanMatch.ts` | Lorcana scan clues and matching |
| `scripts/pricecharting-sync.mjs`, `scripts/lib/pricecharting.mjs` | Graded prices (`lorcana-cards`) |
| `scripts/hide-lorcana-duplicates.mjs` | One-off 2026-11-16 cleanup (history) |
| `docs/quirks.md` #4, #6, #12 | The gotchas' full story |
