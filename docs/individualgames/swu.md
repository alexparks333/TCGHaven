# Star Wars: Unlimited — case study

**Catalog key(s):** `swu` · **Status:** Live since 2026-11-10
**Source type:** A — shared TCGplayer engine
**Last reviewed:** 2026-12-13 (scorecard 2026-12-14)

## 1. At a glance

| | |
|---|---|
| **Card list from** | TCGplayer category 79 via tcgcsv: every single in it. No check source. |
| **Raw price from** | TCGplayer market price (tcgcsv `ProductsAndPrices.csv`), once a day |
| **Printing prices** | Normal / Foil pair on the same card (`marketPrice` / `marketPriceFoil`). Hyperspace, Hyperspace Foil, Showcase, Prestige and Serialized are each **their own card** |
| **Graded prices** | PriceCharting `star-wars-cards` list, matched by TCGplayer product id |
| **Images from** | TCGplayer CDN (`tcgplayer-cdn.tcgplayer.com/product/{id}_200w.jpg`), JPG |
| **Card id** | `tcg-{productId}`, set on first sync and never changed |
| **Sync** | Daily 21:45 UTC, `.github/workflows/sync-tcgplayer-games.yml` (`npm run download-cards -- --only swu,…`), plus the staff portal Sync button |
| **Scanner** | Yes. Reads the set code and number together (`LAW` + `017/264`), plus the picture index |
| **Live numbers** (2026-12-14) | 9,788 cards · 34 sets · 95.4% priced · 99.9% with image · 268 graded-priced |
| **Accuracy** | ★★★★☆: every printing TCGplayer sells is its own priced card. The thin corners are Serialized cards, new sets and some promos (about 450 unpriced). |
| **Ease of data** | ★★★★★: one feed, no matching. A new set appears by itself. |
| **Biggest risk** | TCGplayer is the only source, so a product it lists wrongly (a bad name, a missing number, a duplicate listing) reaches collectors as-is. Nothing checks it independently. |

## 2. The game in brief

Star Wars: Unlimited (SWU) is a playable TCG from **Fantasy Flight Games** (Asmodee), launched in March 2024
with *Spark of Rebellion*. Each player builds around one **Leader** and one **Base**, plus a 50-card deck of
units (ground or space **arena**), events and upgrades, coloured by six **aspects** (Vigilance, Command,
Aggression, Cunning, Heroism, Villainy).

There are three main sets a year, each with about 250–270 base cards and a much larger count once
Hyperspace and Showcase versions are added. Each set also brings a run of **Weekly Play promos**.
Alongside the sets there are starter products (Twin Suns, Intro Battle: Hoth), Organized Play, Judge,
Sector/Regional and Galactic Championship prizes, convention exclusives and gift boxes. *Icons 2027
Edition* (listed 2026-11-20) is filed as a main set. From *A Lawless Time* (set 7) onward, Carbonite packs carry
Prestige cards ([official](https://starwarsunlimited.com/articles/packs-of-prestige)).

We cover the **English** printing only: TCGplayer's category, scoped by the owner on 2026-11-10.

## 3. How the cards are structured

### Set and card numbering
- Set codes are three letters: `SOR` (Spark of Rebellion), `SHD`, `TWI`, `JTL`, `LOF`, `SEC`, `LAW`,
  `ASH`, `HMW`, `IC27`. A card prints the code and its number at the bottom, e.g. `SOR • 010/252`.
- **Base cards** are `number/total` (`228/262`). **Hyperspace and Showcase** versions are numbered
  **above the total with no `/total`**. For example, Showcase Director Krennic is `253` in SOR (total 252),
  and the highest SOR number in our catalog is `510`. Serialized cards sit higher still (JTL `1087`).
  These are SWU's overnumbered cards (see the [glossary](./rarity-glossary.md)).
- Double-sided leader/base tokens carry two numbers: `19/272 // T03/05` (Homeworlds).
- Promo sets have their own TCGplayer abbreviation (`LAW-WPP`, `JTL-WPP`, `OPP`, `JDG`, `P26`).
  40 promo/art products have **no number** at all on TCGplayer (e.g. `tcg-660661`, Cantwell Arrestor
  Cruiser). They are kept because they have a rarity.

### Rarity ladder
| Code / name | What it is | How you spot it | Roughly how rare |
|---|---|---|---|
| C — Common | Base commons | Rarity symbol by the number | Most of each pack |
| U — Uncommon | Base uncommons | Rarity symbol | Several per pack |
| R — Rare | Base rares | Rarity symbol | The rare slot (shared with Legendary) |
| L — Legendary | Chase base cards, often key leaders/units | Rarity symbol | Takes the rare slot in a minority of packs |
| S — Special | Cards sold in starter/special products but numbered in the main set (e.g. SOR's Luke's Lightsaber `053/252`) | Rarity symbol | Not in boosters |

Our catalog has exactly these five (2026-12-14): Common 3,707 · Rare 2,331 · Uncommon 2,240 ·
Legendary 1,003 · Special 507. **Rarity names the base card's tier only.** A Hyperspace Legendary is still
`Legendary`, and its treatment goes in `variant` (below). Pull rates are not published by the publisher.
The figures here are community estimates ([cardgamer](https://cardgamer.com/guides/star-wars-unlimited-pull-rates/)).

### Variants and printings
| Treatment | What it is | In our catalog |
|---|---|---|
| **Normal / Foil** | Every base card exists non-foil and foil (about 1 foil per pack) | **One card**: `marketPrice` (Normal) + `marketPriceFoil` (Foil). 1,340 cards have both prices |
| **Hyperspace** | Same card, borderless "hyperspace" art, overnumbered | Separate card, `variant: 'Hyperspace'` (2,715) |
| **Hyperspace Foil** | Hyperspace in foil. One guaranteed per pack from *A Lawless Time* on | Separate card, `variant: 'Hyperspace Foil'` (1,604), foil price only |
| **Showcase** | Full-art leader, about 1 per 12 boxes ([cardgamer](https://cardgamer.com/guides/star-wars-unlimited-card-rarities/)) | Separate card, `variant: 'Showcase'` (168), foil price only |
| **Prestige / Prestige Foil** | Carbonite-pack treatment. Non-foil also in standard packs from set 7 | Separate cards (259 each) |
| **Serialized** | Prestige foil numbered to 250, 100 or 50 | Separate card, `variant: 'Serialized'` (301). Mostly unpriced |
| **(Foil)** product | TCGplayer lists some foils as their own product (JTL/LOF/SEC main sets, Weekly Play promos) | Separate card, `variant: 'Foil'` (866) |
| **Prize / event** | Top 8, Top 4, Finalist, Champion, Prize Wall, Judge, Gold / Rose Gold, Plastic | Separate cards, the label in `variant` |

The rule: **anything TCGplayer sells as its own product is its own card**. This includes Hyperspace,
which shares its art with the base card but has a different number.

## 4. How our catalog models it

`catalog/swu/cards/{id}`, built by `scripts/lib/tcgplayer-games.mjs` `cardFromProduct()`:

- **id** `tcg-{productId}`, so the catalog ↔ inventory link (`card.apiId`) never moves (rules 8, 36).
- **name**: TCGplayer's product name with the trailing bracket split off (`splitName()`). For example,
  "Orbiting K-Wing (Hyperspace Foil)" becomes name "Orbiting K-Wing", `variant: 'Hyperspace Foil'`.
  SWU has no `keepInName`, so every trailing bracket is a version. Search, Add Card and the Cardex show
  `name (variant)` (`lib/api/tcgplayerGames.ts` `tcgplayerGameDisplayName()`).
- **number** as TCGplayer prints it (`number: (n) => n`). **set** = TCGplayer's abbreviation
  (`setCodeOf()`). **setName**, **rarity**, **cardType**, `tcgProductId`, `tcgGroupId`.
- SWU extras (`extras` in the settings block): **`aspect`** ← "Aspect", **`arena`** ← "Arena Type".
- Prices: `marketPrice`, `marketPriceFoil`, `lowPriceNM`, `lowPriceNMFoil` (`priceModel: 'foil'`).
- **Sets and Cardex**: there is no registry. The sync writes `catalog_meta/swu.sets`, and each set gets a
  `setType` from its name (`setTypeOf()`): `promo` for /promo|judge|exclusive|championship|gift box|prize/,
  `starter` for /intro battle|twin suns|starter/, and `booster` for everything else. The Cardex groups are
  "Main Sets" (10), "Starter & Intro Decks" (2) and "Promos & Events" (22), via `META_SET_GAMES` in
  `components/pages/CardexPage.tsx`.
- Rarity sort order: `CARDEX_RARITY_ORDER` in `lib/api/catalog.ts` (`Special: 160`; the other four are shared
  with older games). There is no `RARITY_LABELS_BY_GAME` entry, so TCGplayer's rarity words are shown as-is.
- Colour `#2f4f6f` (`lib/types.ts` `GAME_COLORS`).
- Hand overrides (rule 43): rarity/set overrides work as for every game. None are set today.

## 5. Card data source

**The shared engine (all six Type A games).** `planTcgplayerGame()` / `downloadTcgplayerGame()` in
`scripts/lib/catalog-sync.mjs` fetch `tcgcsv.com/tcgplayer/{category}/groups`, then each group's
`ProductsAndPrices.csv` (12 at a time, 3 attempts each). `buildTcgplayerCatalog()` in
`tcgplayer-games.mjs` turns every product into a card. A product counts as a single if it has a
printed number **or** a rarity (`isSingle()`), and sealed product has neither. **An existing card keeps its
name, number, set, rarity, version and photo exactly as first saved. Only prices refresh.** The other
Type A games share this engine: [gundam.md](./gundam.md), [fab.md](./fab.md), `digimon.md`, `palworld.md`,
`cyberpunk.md`.

**SWU's settings block** (`TCGPLAYER_GAMES.swu`): category 79, `minGroups: 25`, `priceModel: 'foil'`,
no `keepInName`, numbers unchanged, extras aspect/arena, and the set-type regexes above.

- SWU-specific behaviour: numberless Weekly Play / Secrets of Power promos are kept because they have a
  rarity. `dropNumberSuffix()` leaves subtitles alone ("Han Solo - I Got a Really Good Feeling").
- Completeness is TCGplayer's own. On 2026-12-13 tcgcsv had 35 groups, which made 9,788 cards in 34 sets
  (one group held only sealed product). 0 new cards, 0 duplicate ids, 0 existing cards would change
  (`npm run tcgplayer-games-report -- --only swu`).
- New sets appear on TCGplayer before release, unpriced. Icons 2027 Edition and Homeworlds are mostly
  unpriced for that reason.

## 6. Prices

### Raw (ungraded)
- TCGplayer **market price** per sub-type. "Normal" goes to `marketPrice`, and any foil/holo sub-type goes to
  `marketPriceFoil` (`priceFieldsOf()`, `isFoilSubtype()`). `lowPrice*` is stored but never used for value
  (it is the lowest listing in any condition; see `lib/pricing.ts`).
- A copy's price: `nearMintPrice()` takes the foil price for a foil copy (falling back to Normal), else Normal
  (falling back to Foil). That is then × `CONDITION_MULTIPLIER` for raw copies (rule 40, `copyPrice()`).
  Hyperspace Foil, Showcase and Prestige Foil cards carry only a foil price (3,274 foil-only cards), so
  they price correctly whatever the copy's foil flag says.
- A price TCGplayer lacks today **keeps its last value** (`mergePrices()`).
- Fallbacks: every SWU card has a TCGplayer product, so `stagnantReason()` (`scripts/lib/stagnant.mjs`)
  never marks one stagnant just for having no price. PriceCharting's ungraded price and staff hand prices
  (rule 42) only apply if staff add a card by hand or set `priceSource: 'manual'`.
- Unpriced: 446 cards on 2026-12-13, mostly Homeworlds (109), Secrets of Power (60), Serialized cards and
  prize promos. They show no price until TCGplayer has sales.

### Graded (PriceCharting)
The `star-wars-cards` list (`scripts/pricecharting-sync.mjs` `CATEGORIES`, added 2026-11-18) is matched by
`tcgProductId` (100% of cards carry one). 268 cards are graded-priced (2026-12-14), all chase cards
(Showcase leaders, Hyperspace Legendaries). Shown only with the PriceCharting citation (rule 39), and only
while `GRADED_PRICES` is on.

### Price history
`writeDailyPriceHistory()` stores `[m, mf, l, lf]` per card per day in `price_history/swu/months/{set}__{YYYY-MM}`.
That covers SWU fully, because each treatment is its own card with at most two prices.

## 7. Images

TCGplayer product photos (`…/product/{id}_200w.jpg`) are passed through `cardImage(url, size)` (rule 32),
which asks for a larger size. 9,782 of 9,788 have one (99.9%). A product TCGplayer hasn't photographed
(`imageCount` 0) is stored with `imageUrl: ''`, which shows the site's No Image card. A later sync fills it in
(`buildTcgplayerCatalog()`: `old.imageUrl || fresh.imageUrl`). The sync makes no per-card image HEAD checks
(`checkImages: false`).

## 8. Sync and operations

- **Daily** `.github/workflows/sync-tcgplayer-games.yml` runs at 21:45 UTC, after tcgcsv publishes (~20:05)
  and after the 21:00 `sync-prices` run. It is not part of the twice-daily cron route.
- Manual: `npm run download-cards -- --only swu`, or the staff portal Sync button
  (`app/api/sync/swu` → `lib/api/tcgplayerGameRoutes.ts`). With 35 groups, SWU fits a Vercel function.
- **Guards**: the sync refuses if TCGplayer lists fewer than `minGroups` (25) sets, or if more than 10% of
  set downloads fail. A failed set keeps its `catalog_meta` entry. `syncToFirestore()` never deletes a card,
  never overwrites a staff edit made since the last sync, and writes only changed fields.
- Failure: the job fails (GitHub emails the owner) and `sync_status/swu` shows it on the Sync panel. Re-run
  it with the Actions tab's "Run workflow" button or the CLI.

## 9. Accuracy and tests

- `npm run test:tcgplayer-games` (`scripts/lib/tcgplayer-games.test.mjs`, in CI on every push) covers name
  splitting ("Grogu - Yes. Yes. Yes. (Top 8)", "(Hyperspace Foil)"), the set code, set types and the
  Normal/Foil price fields.
- `npm run tcgplayer-games-report -- --only swu` is read-only. It checks fields, duplicate ids, price coverage
  per set, outliers over $2,000, and whether any existing card would change. It also prints a seeded spot
  check with TCGplayer links. On 2026-12-13: no problems, 0 sets under half priced, 0 over $2,000.
- `npm run test:scan` (`lib/scan/scanMatch.test.mts`) covers set code + number matching.
- **The rating:** every product is its own priced card from the market of record, so the cards are right. It is
  not five stars because nothing independent checks TCGplayer, and 4.6% of cards (Serialized, new sets,
  prize promos) have no price.

## 10. Scanner

`lib/scan/scanMatch.ts`: SWU needs **the set code and the number together**. A bottom-edge token matching a
set code (`LAW`), plus a number read anywhere, gives a strong offer (60). A number alone is in every set, so
it is not enough. Hyperspace/Showcase cards have their own numbers, so they don't tie with the base card.
The base card's Normal/Foil choice is left to the person. The picture index (`docs/scanner-ai.md`)
fingerprints every SWU card. The model was **not trained on SWU**, but on the never-trained games it found
the right card first 96% of the time (fake phone shots, 2026-11-10). There are no real SWU phone scans in
`scripts/scanner-realscans.json`.

## 11. Known gaps and ideas

- **No independent check.** TCGplayer is the only list. A wiki or official card database comparison (like
  Yu-Gi-Oh!'s YGOPRODeck check) would catch missing or mislabelled products. This matters most for promos.
- **Serialized cards are mostly unpriced** (thin sales). A collector logging a /50 sees no value. These are
  candidates for staff hand prices (rule 42), but `stagnantReason()` never lists them, because they have a
  product id. Consider listing "linked but unpriced for 30+ days" cards on `/admin/stagnant`.
- **40 numberless promos** show a blank number. Promo cards can't be told apart by number in the Cardex, and the
  scanner can't find them by text.
- **Duplicate set codes**: TCGplayer gives both "Sector and Regional Promos: Season 2" and "Galactic
  Championship 2026" the abbreviation `P26`. The Cardex keys sets by name, so this is harmless today, but
  anything keyed on `set` (price history's `setKeyOf()`) files both sets together.
- **Prize variants as free text** (`T03`, `Top 8`, `Prize Wall`, plain numbers like `70`). There are 162 distinct
  `variant` values. Filtering by treatment (all Hyperspace) is not possible beyond text search.
- **No real-scan regression set** for SWU. Adding a handful of phone scans to `scanner-realscans.json` would
  protect the code + number rule.

## 12. Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-11-10 | SWU added on the shared TCGplayer engine (`5bb0775`), English singles only | No free card database; TCGplayer is the market of record (owner) |
| 2026-11-10 | One TCGplayer product = one card, id `tcg-{productId}`; Hyperspace/Showcase/Prestige are separate cards | Matches how TCGplayer sells and prices them; ids never move |
| 2026-11-10 | Normal/Foil pair on the base card; the Add Card Foil checkbox removed for every game (`da2d0fe`) | Most foil versions are separate products; the price comes from the product picked |
| 2026-11-18 | PriceCharting `star-wars-cards` list added (graded prices by product id) | The list exists although it is not on PriceCharting's download page |
| 2026-11-25 | A price TCGplayer lacks today keeps its last value; a failed source never zeroes prices (`a4f0bed`) | No false drops to $0 in collections or history |

## 13. Where the code lives

| File | What it does |
|---|---|
| `scripts/lib/tcgplayer-games.mjs` | The shared engine; `TCGPLAYER_GAMES.swu` is SWU's settings block |
| `scripts/lib/catalog-sync.mjs` | `planTcgplayerGame()` / `downloadTcgplayerGame()` / `downloadSWU()`; `syncToFirestore()` |
| `scripts/lib/tcgplayer-games.test.mjs` | `npm run test:tcgplayer-games` |
| `scripts/tcgplayer-games-report.mjs` | Read-only catalog check (`npm run tcgplayer-games-report -- --only swu`) |
| `.github/workflows/sync-tcgplayer-games.yml` | Daily 21:45 UTC sync |
| `lib/api/tcgplayerGames.ts` | Set list, search, display name |
| `lib/api/tcgplayerGameRoutes.ts` | Price + sync handlers behind `app/api/prices/swu`, `app/api/sync/swu` |
| `lib/pricing.ts` | `nearMintPrice()` / `copyPrice()`: the pricing rule |
| `lib/api/catalog.ts` | `CARDEX_RARITY_ORDER` (rarity sort) |
| `lib/scan/scanMatch.ts` | Set code + number matching for SWU |
| `scripts/pricecharting-sync.mjs` | Graded prices (`star-wars-cards`) |
| `docs/games.md` | "TCGplayer-sourced games": the long-form history |
