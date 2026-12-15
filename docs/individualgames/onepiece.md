# One Piece Card Game — case study

**Catalog key(s):** `onepiece` · **Status:** Live since 2026-09-07
**Source type:** B — TCGplayer + a checking source (apitcg)
**Last reviewed:** 2026-12-13 (scorecard 2026-12-14)

## 1. At a glance

| | |
|---|---|
| **Card list from** | TCGplayer category 68 via tcgcsv: every catalog card is one TCGplayer product (+ finish). apitcg's GitHub dataset (`github.com/apitcg/one-piece-tcg-data`) supplies names, rarities and set names for the cards it has, and acts as the secondary check |
| **Raw price from** | The card's own TCGplayer product (`tcgProductId` + `tcgSubType`): `marketPrice`, else `midPrice`, never `lowPrice`. Synced twice a day |
| **Printing prices** | One price per card. Parallels, alternate arts, Manga, SP, Wanted Poster, Gold and every promo are separate cards. 12 products that TCGplayer sells as both Normal and Foil are two cards (`tcg-{id}` + `tcg-{id}-{finish}`). No `marketPriceFoil`, no `variantPrices` |
| **Graded prices** | PriceCharting `one-piece-cards`, matched by TCGplayer product id. Products split over two of our cards (Normal/Foil pairs) are skipped. Set + name + number backup matching is **off** for One Piece (its self-check fails) |
| **Images from** | TCGplayer CDN (`tcgplayer-cdn.tcgplayer.com/product/{id}_…`), JPG. Older cards use `_200w`, cards created since 2026-11-08 use `_in_1000x1000`. Bandai's official gallery is never used |
| **Card id** | Old cards keep apitcg's id (`OP01-120`, `OP01-120_p1`…). Every card created since 2026-11-08 is `tcg-{productId}` (`tcg-{productId}-{finish}` for a second finish). Set once, never changed |
| **Sync** | Vercel Cron `/api/cron/sync-prices` at 16:00 + 21:15 UTC, backed up by `.github/workflows/sync-prices.yml` at 09:00 + 21:00 UTC. Also `npm run download-cards` and Admin Catalog's Sync button |
| **Scanner** | Supported. It reads the printed code (`OP05-119`, `ST01-012`, `P-001`), then the picture AI separates parallels |
| **Live numbers** (2026-12-14) | 7,402 cards · 316 sets · 96.8% priced · 97.8% with image · 100% with a TCGplayer id · 2,730 graded-priced |
| **Accuracy** | ★★★★☆. Every card is priced from its own TCGplayer product. The documented corner is ~211 legacy apitcg versions whose photo/price may be a different version than their description (2026-11-08) |
| **Ease of data** | ★★★★☆. One feed plus a check source, and new sets need no code. Promo buckets cost staff time in Needs Review |
| **Biggest risk** | Mixed naming for the same thing. Legacy apitcg cards and newer `tcg-` cards label versions and rarities differently (`SP CARD` vs `SR` + "(SP)", `P` vs `PR`, and the search label "(Parallel N)" built from `_pN`). Collectors and filters can be misled |

## 2. The game in brief

The **One Piece Card Game** is a playable TCG published by **Bandai** (Bandai Namco). It launched in
Japan in July 2022 and in English on 2022-12-02 (OP-01 *Romance Dawn* and starter decks ST-01 to ST-04;
the TCGplayer group publish dates confirm it). Each player builds a 50-card deck around one **Leader**
card and plays **DON!!** cards (a separate 10-card resource deck) to pay costs. Cards come in six
colours.

Release rhythm, English:
- **Booster sets (OP-xx):** about four a year, ~120 card numbers each plus parallels. OP-18 *The
  Dominance of God* released 2026-11-20. TCGplayer already lists OP-19 *Come In, World* (2027-03-05).
- **Extra Boosters (EB-xx):** smaller themed sets (EB-01 *Memorial Collection*, EB-03/EB-05
  *Heroines Edition*, EB-06 *East Blue* due 2027-01-29). Some recent ones were folded into a booster's
  print run (TCGplayer groups "OP14-EB04", "OP15-EB04").
- **Premium Boosters (PRB-xx):** *ONE PIECE CARD THE BEST* reprint sets with new treatments (PRB-01, PRB-02).
- **Starter Decks (ST-xx):** ready-to-play decks, up to ST-38 (2026-12-18). There are also "Ultra
  Decks", deck sets (SD01, LT01) and Beginners Deck Party decks.
- **Promos (P-xxx):** tournament packs, regionals, Treasure Cups, Judge packs, release events,
  pre-releases, film tie-ins, Premium Card Collections. These are a large, messy share of the game.

Languages: Bandai prints Japanese, English, Simplified Chinese and French editions. **We cover English
only**, as TCGplayer lists it.

## 3. How the cards are structured

### Set and card numbering
- The printed code is `{SET}-{NUMBER}`, for example **`OP09-118`** (OP-09, card 118) or `ST01-012`,
  `EB02-061`, `PRB01-001`, `P-001`. There is **no denominator**: no "/121". Product codes on the box
  use a hyphen (OP-09); card codes don't (OP09).
- **Reprints keep their original code.** A card reprinted in PRB-01, a starter deck or a promo pack
  still says `OP01-120`. So the code tells you the card, not the product you got it from. That is
  why one code can have nine or more versions (`OP05-119` has nine arts).
- **Every version of a card shares its number.** The base card, the Parallel, the Manga and the
  SP all print the same code. The only way to tell them apart is the art, the foil and small marks.
- **Overnumbered** in the Pokémon sense (numbers above a set total) doesn't exist here. Secret Rares
  sit at the end of the normal range (OP09-118 to OP09-120). See [the glossary](./rarity-glossary.md#numbers-and-sets).

### Rarity ladder
Bandai publishes no pull rates. The rates below are community estimates
([tcgtalk rarity guide](https://tcgtalk.com/guides/one-piece-tcg-rarity-guide),
[geekydomain guide](https://geekydomain.com/blogs/guides/one-piece-card-game-rarity-guide-chase-cards-explained)).

| Code / name | What it is | How you spot it | Roughly how rare | In our catalog (2026-12-14) |
|---|---|---|---|---|
| **L** — Leader | The deck's leader, with life and no cost | "L" rarity, LEADER card type | 1 or more per pack slot in some sets; Parallel Leaders are rarer | `L` 398 |
| **C** — Common | Base card | "C" | Most of a pack | `C` 2,600 |
| **UC** — Uncommon | | "UC" | Several per pack | `UC` 1,428 |
| **R** — Rare | | "R", foil | ~1 per pack | `R` 1,332 |
| **SR** — Super Rare | Strong or popular characters | "SR", foil | ~4–7 per box | `SR` 871 |
| **SEC** — Secret Rare | Top rarity of a set (usually 2–3 cards per set at the end of the range) | "SEC", textured foil | ~6–8 per case | `SEC` 166 |
| **TR** — Treasure Rare | A premium treatment of an existing card | "TR" rarity mark | Very rare; few in English | `TR` 10 |
| **SP** — Special card | A card from an earlier set re-illustrated with new art and inserted into a later booster. It keeps its original code and rarity letter, and carries an "SP" mark | Gold/silver "SP" mark | Roughly 1 per case | apitcg: `SP CARD` 65. TCGplayer keeps the base rarity with "(SP)" in the name (107 names) |
| **P / PR** — Promo | Promotion cards (`P-xxx`), and promo versions of set cards | "P" | Event/product-only | `P` 109 (apitcg's code), `PR` 423 (TCGplayer's code; also on 131 apitcg ids) |
| **Parallel / Alternate Art** | The same card with full or alternate art. Not a rarity letter: it keeps the base card's code and letter | Different art, often borderless; TCGplayer "(Parallel)" / "(Alternate Art)" | ~1 per few packs for R/SR parallels; SEC/L parallels much rarer | No rarity of its own. Separate cards with the base rarity |
| **Manga Rare** | A parallel of a SEC or SR card set on a black-and-white manga panel background. The chase card of a set | Manga-panel background; TCGplayer "(Manga)" | Rarest pack card, roughly a case or more each | Separate cards with the base rarity (`OP09-118_p2` Gol.D.Roger Manga $6,000; `OP01-120_p2` Shanks Manga $3,999) |
| **Others** | Wanted Poster, Gold, Red/Super Alternate Art, Serial, Textured, Winner/Finalist versions | TCGplayer name qualifiers | Promo or very low print runs | Separate cards, base rarity |
| **DON!!** | The resource cards (a separate deck) | No card code | One per pack, alt arts rarer | **Not in the catalog**: no card code (see section 5) |

Chase cards are SEC, Manga, SP, TR, Alt-Art Leaders and high-end promos (Winner versions, serials).
"SR" and "SEC" mean something different in other games; see
[the same letters, different meanings](./rarity-glossary.md#the-same-letters-different-meanings).

Labels and order:
- `lib/utils.ts` `ONEPIECE_RARITY_LABELS` maps L, C, UC, R, SR, TR, SEC, `SP CARD` (as "Special Rare"),
  P (as "Promo") and PR (as "Promo (PR)").
- `lib/api/catalog.ts` sets the sort order (L 0 … TR 5, SEC 90, SP CARD 91, P 92, PR 93).
- `components/pages/CardexPage.tsx` sets the toggle colours.
- Every rarity in the live catalog is covered (10 values).

### Variants and printings
| Variant | Separate card? | Notes |
|---|---|---|
| Parallel / Alternate Art / Manga / SP / TR / Gold / Wanted Poster / Serial | **Yes**, one TCGplayer product each | Same `number` as the base card. Legacy ids are `_p1`, `_p2`…; newer ones are `tcg-{productId}` |
| Reprints (PRB, starter deck, Premium Card Collection, promo packs) | **Yes** | Same printed code as the original. `setName` is the product it came from |
| Event versions (Winner, Finalist, Release Event, Pre-Release, Treasure Cup…) | **Yes** | Come through Needs Review (section 5) |
| Normal vs Foil | No, with one exception | TCGplayer sells most products in one finish (`tcgSubType` `Normal` 3,818 / `Foil` 3,333 / blank 251). 12 products sold in both are two cards |
| DON!! cards | Not carried | |
| Japanese / Chinese / French | Not carried | English only |

## 4. How our catalog models it

`catalog/onepiece/cards/{id}`:
- **id:** apitcg's id for the 4,975 cards created before 2026-11-08 (2,912 bases like `OP01-120`,
  2,063 versions like `OP01-120_p3`). `tcg-{productId}` for the 2,415 created since, plus 12
  `tcg-{productId}-{finish}` second finishes. The id is never re-derived. That is the rule-35 promise:
  *a card already in the catalog never changes what a collector sees* (id, name, set, number, rarity,
  photo).
- **Fields:**
  - `name`, `set` (the code prefix: `OP09`, `ST01`, `PRB01`, `P`), `setName`, `number` (bare digits), `rarity`
  - `imageUrl`, `marketPrice`
  - `tcgProductId`, `tcgSubType` (the finish shown; 100% have a product id)
  - `fromReview` (1,731 cards placed through Needs Review)
- **Variants map to separate ids.** There is no `marketPriceFoil` and no `variantPrices`.
  - `lib/pricing.ts` returns `card.marketPrice` for One Piece. The finish branch is skipped.
  - `AddCardDialog` hides the Foil toggle for One Piece.
  - Search (`lib/api/search.ts`) adds " (Parallel)" / " (Parallel N)" to a legacy id ending `_pN`.
  - `tcg-` cards carry TCGplayer's own qualifiers in the name ("(Alternate Art)", "(SP)", "(Manga)").
- **Inventory ownership** (`CardexPage.tsx`) matches by `apiId`. A hand-typed card with no `apiId` falls
  back to setName + number, which can land on the base card instead of its parallel.
- **Sets and the Cardex (rule 9):** grouping is automatic, by code prefix, not a curated `cardexGroup`.
  - The registry `registry/main`'s `onepiece.sets` (`{ setName, code, cardCount, source: 'auto-detected' }`)
    is filled by `app/api/sync/onepiece/sync.ts` from the sync's `setCodesBySetName`.
  - A set's `code` comes from apitcg's bracket (`"-ROMANCE DAWN- [OP01]"` → `OP01`, via
    `parseApitcgSetName()` in `scripts/lib/onepiece-tcgplayer.mjs`). For a set born from a TCGplayer
    group, it's the code prefix that ≥ 80% of the group's cards share. Promo groups and `P` sets get null.
  - **Cardex groups (since 2026-12-15, `lib/onepieceSets.ts`, shared by `buildOnePieceGroups()` and
    `/api/cardex`):** Main Sets (`OP\d+`, newest first, "Romance Dawn · OP-01"), Extra & Premium Boosters
    (EB / PRB), Starter Decks (ST / GC, "ST-15 · Red Edward.newgate"), Pre-Release & Release Events,
    Promos & Event Sets — and every promo / event set of **10 cards or fewer shares one bubble**
    ("Other promos & events", `OP_SMALL_SETS_ID`; /api/cardex returns all their cards, grouped by set).
    Display only — no card's set changes. 315 bubbles → ~103 (213 small sets in the shared one).
  - Set card counts come from the live catalog (`getOnePieceSets()` in `lib/api/onepiece.ts`), not the
    registry's (written once, 74 of 324 stale), and sets with no visible cards are left out (9 empty
    duplicates like "Starter Deck 31: …" beside the real "St-31: …").
  - A TCGplayer group whose name starts with a code takes it (`groupCode()`: "OP15-EB04: Adventure on
    Kami's Island" → OP15) before the card-prefix vote — combined OP/EB boxes are only ~75% OP cards,
    so the vote gave none (or EB04) and OP-15 fell out of Main Sets. OP-05 had the same fate under its
    stored name "Op-05"; both registry codes were corrected 2026-12-15 (the sync only adds new sets, it
    never rewrites an existing set's code).
  - A card's own `set` field is separate from the registry `code`. It always has a prefix, even for a
    promo printed from OP09's pool. Grouping on it would misfile Treasure Cup sets as OP09.
- **Hand overrides (rule 43):** `rarityOverride` / `setOverride` from Admin Catalog win over every sync
  (none used today). Staff can also price stagnant cards by hand (rule 42).

## 5. Card data source

**Fetch** (`scripts/lib/catalog-sync.mjs`):
- `fetchTcgplayerOnePiece()` reads `tcgcsv.com/tcgplayer/68/groups` (92 groups on 2026-12-13; it aborts
  under 50). It then reads each group's `ProductsAndPrices.csv`, 20 at a time with 3 retries, using an
  honest User-Agent (rule 28).
- `fetchApitcgOnePiece()` reads every `cards/en/*.json` from apitcg through the GitHub API. Files are
  processed in name order and the first copy of an id wins.

**Build** (the pure function `buildOnePieceCatalog()` in `scripts/lib/onepiece-tcgplayer.mjs`):
1. **Products.** `productOf()` keeps a row only if `extNumber` matches `CARD_CODE` (`/^[A-Z0-9]+-\d+$/`).
   That drops sealed product. **DON!! cards** (TCGplayer's rarity "DON!!", no number) are kept since
   2026-12-15 with a placeholder code (`productOf()` → `don: true`): each is its own `tcg-{productId}`
   card, number `DON`, set `DON`, in the set of the box it came from (promo-group DON!!s through Needs
   Review, under the group's set — their brackets name the art, not an event); left out of the set-code
   vote; sorted after every other rarity (`'DON!!': 94` in `CARDEX_RARITY_ORDER`). 233 added.
   It keeps one price per finish: market, else mid. `cleanOpName()` strips the code and number tails
   from names.
2. **Existing cards keep their product.** The link is the saved `tcgProductId`, else the product id in
   the current photo's URL (`productIdFromImage()`). Duplicates from the old position pairing stay;
   both are priced by the same product.
3. **New apitcg versions** (apitcg catching up) link to the product their description names
   (`linkApitcgVersions()`).
   - It scores words from apitcg's `set.name` against the product's qualifiers + group name. A
     contradicting month costs 0.5.
   - The base card takes the best plain product.
   - The set's own `_pN` versions are matched in rarity order (`versionTier()`: Parallel/Alt Art,
     then Manga, then SP/Gold/Serial/Treasure).
   - A version whose product is already a card is not added.
4. **Every unclaimed product becomes `tcg-{productId}`.**
   - Its set is the name that ≥ 60% of the group's existing cards carry. Otherwise it's the group name,
     cleaned by `groupSetName()` ("ST-29: Starter Deck 29 Egghead" → "Egghead").
   - Products in `PROMO_POOL` groups (Promotion Cards, Release Event / Pre-Release, Anniversary
     Tournament, Demo Deck, Revision Pack, Collection Sets) are marked `_review`.
     `promoEvent()` reads the event from the name's round brackets ("(Treasure Cup 2024)"). It is
     matched to a known set at ≥ 75% word overlap.
5. **Needs Review.** `reviewTcgplayerPromos('onepiece', …)` (stored in `registry/onepiece-review`, its
   own doc like Pokémon's; the first run accepted the existing backlog as `baseline`) holds promo-pool
   cards until staff accept, ignore, deny or move them — the same board as Riftbound's
   ([riftbound.md §5 "Needs Review placements"](./riftbound.md#needs-review-placements)).

**What apitcg is today:** a text source for the cards it has (it stops around OP12 / EB02 / ST28) and
the **secondary check**. `report.mismatches` lists existing apitcg versions whose description names a
different product than the one their photo shows (211 on 2026-11-08). They are reported, never changed.

**How a new set arrives:** TCGplayer opens the group, often months early (OP19 and EB06 are already
listed). The next sync creates the cards, sometimes with no photo yet. The sync route registers the
set. No code change is needed.

## 6. Prices

### Raw (ungraded)
- **Source:** the card's own product and finish in tcgcsv: `marketPrice` → `midPrice`, rounded to cents.
- **No price today** (sold out, new listing): the card keeps its last price.
- **Cards whose product is gone** are listed in `report.lostProducts` and left as they are.
- **Rule 40:** a raw copy is valued at this price × the condition discount (`CONDITION_MULTIPLIER` in
  `copyPrice()`).
- **Fallbacks:** One Piece has no backup price API (`scripts/lib/price-fallback.mjs` is Pokémon-only).
  - A stagnant card (`scripts/lib/stagnant.mjs`) can take PriceCharting's ungraded price
    (`priceSource: 'pricecharting'` + `pcUrl`) or a staff hand price (`priceSource: 'manual'`).
  - On 2026-12-14 every card is `tcgplayer`-priced (7,402). No hand or PriceCharting raw prices are in use.
- **Unpriced:** 234 cards (3.2%) on 2026-12-14. Most are promos with thin markets (regionals, CS 2023
  packs) and unreleased starter decks ST-37/ST-38.

### Graded (PriceCharting)
- `scripts/pricecharting-sync.mjs` downloads `one-piece-cards` and matches each row by TCGplayer product
  id to `tcgProductId` / `tcg-{id}`. Results go to `graded_prices/onepiece`.
- 2,730 cards have graded prices (2026-12-14).
- Half of PriceCharting's One Piece graded rows have no TCGplayer id (measured 2026-11-21). The set +
  name + number backup (`backupMatch()`) is off for One Piece (13 wrong of 223 in its self-check). Those
  rows only reach staff as suggestions on `/admin/graded`.
- A TCGplayer id shared by two of our cards (Normal/Foil pairs) is skipped.
- Always shown with the citation link (rule 39).

### Price history
Recorded like every catalog (from `marketPrice`). Nothing game-specific. Manga and SP prices move a
lot, so big moves are normal here.

## 7. Images
- All images come from the TCGplayer CDN. `jpImageUrl()` (`scripts/lib/pokemon-jp.mjs`) turns a CSV
  `imageUrl` into `_in_1000x1000.jpg`. It returns '' when `imageCount` is 0, so a placeholder is never
  saved.
- Cards created before 2026-11-08 keep their `_200w.jpg` URL: changing it would change what they show.
  `sharpImageUrl()` / `cardImage()` upgrade the size when displayed (rules 31–32).
- **Why not Bandai's gallery:** `en.onepiece-cardgame.com` sends `Cross-Origin-Resource-Policy:
  same-site`, so its images never render in a browser `<img>`, even though curl gets a 200. Using
  them would need an image proxy, and they only exist for released base cards anyway, not for event
  or promo versions. A base card's art is never shown for a promo version either: the promo's art
  may differ, so a photoless promo stays on "No Image" until TCGplayer photographs it.
- **Missing:** 166 cards (2.2%, 2026-12-14), mostly where TCGplayer has no photo:
  - 75 OP18 Release Event cards
  - 31 *One Piece Card The Best*
  - 11 Demo Deck
  - 11 *East Blue*
  - 10 *CS 2023 Event Pack Finalist*
  - 10 Judge Pack Vol. 8
  - 10 Beginners Deck Party
- An empty photo is filled once TCGplayer adds one. An existing photo is never replaced.

## 8. Sync and operations
- **Schedule:**
  - Vercel Cron (`vercel.json`) calls `/api/cron/sync-prices` at 16:00 and 21:15 UTC.
  - `.github/workflows/sync-prices.yml` calls the same route at 09:00 and 21:00 UTC as a backup.
  - The route runs `runOnePieceSync()` (`app/api/sync/onepiece/sync.ts`) in-process, next to Pokémon,
    Lorcana, Riftbound and Pokémon JP.
- **By hand:** `npm run download-cards`, or Admin Catalog → Sync (`POST /api/sync/onepiece`, staff only,
  `maxDuration` 120).
- **After the download** the route:
  - registers new set names (`updateSetRegistry()` with `invalidateSetsCache('onepiece')`, rule 15)
  - invalidates the catalog cache
  - records `findNewRarities()`, new sets, placements waiting for review and image health in sync status
- **Guards:**
  - Under 50 groups aborts.
  - More than 10% of groups failing aborts.
  - A failed group's cards are left as they are and nothing new comes from it.
  - `syncToFirestore()` never deletes.
  - Hand prices and overrides survive (`keepHandPrice()`, `applyHandOverrides()`).
- **When it fails:** check the staff portal's sync status. Run `npm run onepiece-source-report` (read-only;
  exits 2 if any existing card would visibly change). Re-run locally with `npm run download-cards`.

## 9. Accuracy and tests
- **`npm run test:onepiece-source`** (`scripts/lib/onepiece-tcgplayer.test.mjs`, run in CI by `checks.yml`;
  passes 2026-12-13) covers:
  - the rule-35 promise
  - keeping the last price when there is none
  - filling a missing photo once
  - Normal + Foil products (P-066 Boa Hancock)
  - set placement for new cards and promo events
  - apitcg catching up on a card that already exists
  - saved links being final
  - failed groups
  - the foil-first `tcg-500` id collision
  - market → mid, never low
- **`npm run onepiece-source-report`** (`scripts/onepiece-source-report.mjs`, reads Firestore and the
  sources, writes nothing) reports visible changes to existing cards, price moves (big = > 25%), new
  cards by set, cards for review, mismatches and lost products. `node scripts/check-collection.mjs --all`
  checks logged cards.
- **Known mismatches:**
  - The ~211 legacy versions above.
  - The search label "(Parallel N)" comes from the `_pN` index, so it is wrong for reprints. For
    example, `OP01-120_p3`/`_p4`/`_p5` are PRB-01 *The Best* versions, not parallels 3–5. `_p2` is the
    Manga.
- **Rating ★★★★☆:** every card has its own product and price (100% `tcgProductId`), with tests and a
  report. The approximate corner is the legacy apitcg versions and their labels.

## 10. Scanner
- Supported (`lib/scan/scanMatch.ts`, `ScanCatalogKey` includes `onepiece`). "ONE PIECE" on the card
  hints the game.
- OCR'd codes (`opCodes`) are looked up in `byOpCode`. `onePiecePrintedCode()` takes the code from a
  legacy id (`OP01-006_p2` sold in PRB01 still prints OP01-006). For `tcg-` cards it uses `set-number`
  (`P-` for promos).
- Parallels tie on code and name. The picture AI (DINOv2-small pass 7, `lib/scan/decide.ts`) separates
  them:
  - 100% right on the nine arts of OP05-119 in normal light, 87% with harsh glare and blur.
  - In the 30-card pipeline test: 15 added right, 0 added wrong, 13 asked with the right card first
    (docs/card-scanner.md).
- **Weak spots:**
  - Event versions that differ from the base only by a stamp.
  - Cards with no TCGplayer photo, which have no picture fingerprint.
  - The picture index covers One Piece only as of its training run, so cards added since have no
    fingerprint until the next `scanner-index` update.

## 11. Known gaps and ideas
- **Two naming systems side by side.** For SP, legacy cards say rarity `SP CARD`, while `tcg-` cards say
  `SR` + "(SP)" in the name. For promos, the codes are `P` vs `PR`. Version labels are "(Parallel 2)"
  vs "(Manga) (Alternate Art)". The rarity filter therefore splits SP cards and promos in two. A
  display-only label from `tcgProductId` qualifiers (not a data change, so rule 35 holds) would unify it.
- **The "(Parallel N)" search label is wrong for reprints and Manga** (`lib/api/search.ts`). Collectors
  pick versions by this label, so a $1,200 *The Best* Manga can read "Parallel 5". Derive the label from
  the product's own qualifiers instead.
- **Broken legacy names and sets.** Some apitcg-id cards keep raw text: names like "Crocodile - OP14-120
  (CS26-27 Regionals Season 1)", `setName` "P" or "Op-05". `BROKEN_SET` avoids them for new cards but
  doesn't fix old ones. Staff can fix them with `setOverride`.
- **The ~211 description ≠ photo mismatches** are still unreviewed. They need a staff page or a list
  from the report, ranked by value.
- **Combined groups (OP14-EB04, OP15-EB04)** mix two prefixes. If no prefix reaches 80%, the set's
  `code` is null and it falls into Special Sets instead of Main Sets. Check the registry.
- **DON!! cards aren't collectable in the app**, though alt-art and promo DON!! sell (38 in the promo
  group alone). Adding them needs an id rule, since there is no code: use `tcg-{productId}`.
- **Unreleased sets appear early** (OP19, EB06, ST-37/38), unpriced and often photo-less. A "not
  released yet" tag from the group's `publishedOn` would set expectations.
- **The PriceCharting backup match is off.** Half of the One Piece graded rows have no TCGplayer id, so
  graded coverage depends on staff linking on `/admin/graded`.
- **apitcg is shrinking in value.** Once it stops updating, step 3 and the secondary check do nothing. It
  could be retired to a report-only role, keeping the legacy text.

## 12. Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-09-07 | One Piece added. apitcg for cards, prices and photos paired from tcgcsv by code + position | First version. apitcg had clean ids and names |
| 2026-09-07 | Images from TCGplayer's CDN, not Bandai's gallery | Bandai's CORP header blocks every browser `<img>` |
| 2026-09-22 | Cardex rarity toggle; `TR`, `P`, `PR` added to labels | Live data had rarities the docs missed |
| 2026-11-08 | TCGplayer becomes primary: every card is one product (`tcgProductId`), `tcg-{id}` for new cards, apitcg secondary. 2,184 missing versions added | Position pairing showed the wrong version on ~1 in 9 cards, and apitcg lacked OP13+, promos and reprints |
| 2026-11-08 | Rule 35: existing cards never change what they show; promos go through Needs Review | Collectors logged cards by their photo |
| 2026-11-08 | Photo-less cards pick up a photo once TCGplayer has one; sync twice a day after tcgcsv publishes | OP18 was listed before it was photographed |
| 2026-11-21 | PriceCharting set + name + number backup left off for One Piece | Self-check failed (13 wrong of 223) |
| 2026-11-25 | Foil-first product that later lists Normal gets `tcg-{id}-normal`, never a second `tcg-{id}` | An id collision overwrote a card |
| 2026-12-15 | Cardex grouped by set kind, tiny promo sets share one bubble; live set counts; codes from group names; OP05 / OP15 registry codes fixed | The Owner: "lots of cards missing" (OP-05 and OP-15 weren't in Main Sets) and "1000 mini sets" (78 one-card sets) |
| 2026-12-15 | DON!! cards added (233) | The Owner — collectors track them; TCGplayer prices them (gold DON!!s up to ~$780) |
| 2026-12-15 | 17 garbled set names renamed to TCGplayer's (436 cards, as set overrides — every sync keeps them; ids unchanged): "Op-05" → Awakening of the New Era, "Purple Monkey.d.luffy" → Purple Monkey.D.Luffy, "St-29: Starter Deck 29 Egghead" → Egghead… | The Owner's OK; the old apitcg source shouted names in capitals that title-casing mangled. New decks come from TCGplayer groups, already clean |
| 2026-12-15 | Pre-release / release-event cards left where they are | OP-02–OP-12 and OP-18 have their own "Pre-Release / Release Event Cards" sets (stamped versions are separate products and prices); OP-13–OP-17's were filed into the main set when they arrived. Moving ~375 cards collectors may have logged costs more than the inconsistency, and the Cardex's "Pre-Release & Release Events" group already gathers the separate ones. New sets keep getting their own release-event set |

## 13. Where the code lives

| File | What it does |
|---|---|
| `scripts/lib/onepiece-tcgplayer.mjs` | Pure planner: `buildOnePieceCatalog()`, `productOf()`, `linkApitcgVersions()`, `parseApitcgSetName()`, `groupSetName()`, `promoEvent()`, `PROMO_POOL` |
| `scripts/lib/onepiece-tcgplayer.test.mjs` | `npm run test:onepiece-source` |
| `scripts/lib/catalog-sync.mjs` | `fetchApitcgOnePiece()`, `fetchTcgplayerOnePiece()`, `planOnePieceCatalog()`, `downloadOnePiece()`, `syncToFirestore()`, `reviewTcgplayerPromos()` |
| `scripts/onepiece-source-report.mjs` | Read-only report (`npm run onepiece-source-report`) |
| `app/api/sync/onepiece/route.ts`, `sync.ts` | Staff Sync button; `runOnePieceSync()` registers new sets and records status |
| `app/api/cron/sync-prices/route.ts`, `vercel.json`, `.github/workflows/sync-prices.yml` | Schedules |
| `lib/utils.ts` (`ONEPIECE_RARITY_LABELS`), `lib/api/catalog.ts` (rarity order) | Rarity labels and order |
| `components/pages/CardexPage.tsx` (`buildOnePieceGroups()`) | Main Sets / Special Sets, rarity colours, ownership fallback |
| `lib/api/search.ts` | One Piece search and the "(Parallel N)" label |
| `lib/pricing.ts` | `marketPrice` only for One Piece |
| `lib/api/registry.ts` | `onepiece.sets` registry type |
| `lib/scan/scanMatch.ts` (`onePiecePrintedCode()`), `lib/scan/decide.ts` | Scanner |
| `scripts/pricecharting-sync.mjs`, `scripts/lib/pricecharting.mjs` | Graded prices |
| `scripts/lib/stagnant.mjs` | Stagnant / hand / PriceCharting raw price rules |
