# Yu-Gi-Oh! — case study

**Catalog key(s):** `yugioh` · **Status:** Live since 2026-11-10
**Source type:** B — TCGplayer + a checking source (TCGplayer is the whole card list and price; YGOPRODeck is the independent check)
**Last reviewed:** 2026-12-13 (scorecard 2026-12-14)

## 1. At a glance

| | |
|---|---|
| **Card list from** | TCGplayer (tcgcsv category 2), one `ProductsAndPrices.csv` per set. Checked against YGOPRODeck (`db.ygoprodeck.com/api/v7/cardinfo.php`) by `npm run yugioh-source-report` |
| **Raw price from** | TCGplayer `marketPrice` per edition row, via tcgcsv, once a day (21:30 UTC) |
| **Printing prices** | Editions (1st Edition / Unlimited / Limited) are printings of one card, priced in `variantPrices` (`"1st:normal"` …). No foil toggle: foil *is* the rarity, and each rarity version is its own card |
| **Graded prices** | PriceCharting `yugioh-cards` list, matched by `tcgProductId`; editions as versions (`[1st Edition]`, `[Limited]`); a few by set + name + number (`backupMatch()`, self-check passes) |
| **Images from** | TCGplayer CDN, `tcgplayer-cdn.tcgplayer.com/product/{id}_200w.jpg` (JPG) |
| **Card id** | `tcg-{productId}` — one TCGplayer product = one card, set once, never changes (rule 36) |
| **Sync** | `.github/workflows/sync-yugioh.yml`, daily 21:30 UTC → `npm run download-cards -- --only yugioh`; staff portal Sync button (`app/api/sync/yugioh`, may time out) |
| **Scanner** | Yes — reads the set code (`MAMS-EN001`) anywhere on the card plus the name on top; picture AI has a Yu-Gi-Oh! index; rarity versions tie on text |
| **Live numbers** (2026-12-14) | 44,703 cards · 589 sets · 98.3% priced · 100.0% with an image URL · 29,003 graded-priced |
| **Accuracy** | ★★★★★ — every rarity version is its own TCGplayer product and every edition its own TCGplayer price; tests in CI and a source report check it |
| **Ease of data** | ★★★★☆ — one feed with no card-by-card matching; new sets arrive by themselves. Not 5★ because the Cardex group comes from regexes on set names and there is a second source to reconcile in the report |
| **Biggest risk** | The "never change what collectors see" rule also freezes TCGplayer's *corrections* (a fixed rarity, name or number never reaches an existing card), and nothing reports the drift |

## 2. The game in brief

Yu-Gi-Oh! is a playable trading card game published by **Konami** (based on Kazuki Takahashi's manga),
sold in the West since 2002. It is one of the largest TCGs by card count: over 12,000 distinct cards,
most reprinted many times, so TCGplayer lists ~45,000 English single products.

Two regions print it separately: the **OCG** (Japan / Asia) and the **TCG** (North America, Europe,
Oceania — English plus German, French, Italian, Spanish, Portuguese). Release rhythm in the TCG:

- **Four core booster sets a year** (names like *Rage of the Abyss*, *Supreme Darkness*), each
  ~100 cards, sold in 24-pack boxes; every pack has at least one Super Rare.
- **Side sets**: Battles of Legend, Rarity Collection, Legendary Collection, Duelist Packs, Maximum
  Gold, Mega-Tins, the "Maestros"-style premium packs (*Magnificent Maestros*, MAMS) and box sets.
- **Structure Decks** (~3–4 a year), starter decks, promos (tournament prizes, magazine/video-game
  promos, Sneak Peek and OTS packs).
- **Speed Duel** (a smaller format, own sets) and **Rush Duel** (a separate game) also exist.

**We cover:** English TCG singles only (owner, 2026-11-10). Speed Duel, Rush Duel, sealed product and
non-English prints are left out. Japanese / OCG is on hold: TCGplayer sells no Japanese Yu-Gi-Oh! (0
`-JP` numbers in category 2) and no free, permitted feed has OCG prices (§11 has the options).

## 3. How the cards are structured

### Set and card numbering

The printed number is a **set code + region + number**, printed just **below the artwork on the
right** (not along the bottom edge):

```
MAMS - EN 001
 │      │   └── card number in the set (3 digits; some sets use letters, e.g. BETB-ENSP1)
 │      └────── region / language code
 └───────────── set code (2–5 letters/digits: LOB, MAMS, RA03, DB1)
```

- **Region codes:** `EN` = English (all English prints since the mid-2000s); `E` = early European
  English (`LOB-E001`); no region at all on the earliest North American prints (`LOB-001`). Other
  languages: `DE`, `FR`, `IT`, `SP`, `PT`, plus OCG-side `JP`, `KR`, `AE` (Asian-English), `TC`/`SC`
  (Chinese). `isEnglishCard()` in `scripts/lib/yugioh-tcgplayer.mjs` drops exactly that non-English
  list — which means **Asian-English (`AE`) prints are out** even though they are in English.
- **No "overnumbered".** Unlike Pokémon, a Yu-Gi-Oh! secret rare is *not* numbered above a set total —
  there is no printed total. Rarity is a foil treatment, and **the same number can exist in several
  rarities**: `MAMS-EN001` is sold as the plain Ultra Rare, an Extended Art, a Starlight Rare and a
  Grand Master Rare — four TCGplayer products, four catalog cards, one printed number.
- Reprints get a **new** set code (Blue-Eyes White Dragon is `LOB-001`, `SDK-001`, `LCKC-EN001`, …).
- The **8-digit passcode** bottom-left is the card's identity across every printing (not used by us).
- TCGplayer sometimes types a letter **O for a zero** (`LAVD-ENO09`, ~51 cards). We keep it as listed;
  search and the scanner compare with O read as 0 (`ygoKey()`, in both `yugioh-tcgplayer.mjs` and
  `lib/scan/scanMatch.ts`).

### Rarity ladder

Rarity in Yu-Gi-Oh! is **how the card is foiled**, shown on the name, the art, the Level/Attribute
icons and sometimes the whole card. Sources: TCGplayer's seller guide
(https://seller.tcgplayer.com/articles/understanding-yu-gi-oh-rarities/), Yugipedia
(https://yugipedia.com/wiki/Quarter_Century_Secret_Rare). Konami does not publish exact pull rates;
the column below is the rough shape, not measured odds. Counts are our catalog's (scorecard 2026-12-14).

| Code / name | What it is | How you spot it | Roughly how rare (our count) |
|---|---|---|---|
| C — Common | Base card | Black/white name, no foil | About half a modern core pack (17,264) |
| R — Rare | Retired from core sets (~2020) | Silver foil name only | Was the guaranteed slot in old packs (4,714) |
| SR — Super Rare | The guaranteed foil | Holofoil artwork (modern: foil Level/Attribute too), plain name | At least one per core pack (5,464) |
| UR — Ultra Rare | | Holofoil art + **gold** foil name | A few per box (6,687) |
| ScR — Secret Rare | | **Rainbow** foil on art, name, Attribute, Level | ~1–2 per box (3,027) |
| UtR — Ultimate Rare | Retired, revived in Rarity Collections | Gold name, foil art and icons **embossed** | Old core sets, now side sets (752) |
| GR — Ghost Rare | Retired from core | Silvery-white name, 3D holographic "ghost" art | Very rare in its sets (not in top 12 shown) |
| StR — Starlight Rare | Since *Rising Rampage* (2019) | Horizontal lattice foil over almost the whole card incl. border; text box plain | About one per few boxes (689) |
| QCSR — Quarter Century Secret Rare | 25th-anniversary rarity, 2023–2025 (replaced Starlight in core sets) | Champagne-gold speckled name + translucent "25th" watermark in the text box | About one per box in its sets (1,092) |
| PScR — Prismatic Secret Rare | | Starlight-style lattice, **art only** | Side sets (455) |
| CR — Collector's Rare | | Muted platinum rainbow, raised "fingerprint" grain on art and border | Side sets |
| PlScR — Platinum Secret Rare | | Platinum-coloured Secret foil on art, borders, icons | Mega-Tin promos 2014–15 etc. (806) |
| PlR — Platinum Rare | | Foil over nearly the whole card outside the text box | One box set |
| GUR / GScR / GGR / PGR — Gold family | Maximum Gold, Gold Series | Gold borders; Secret / Ghost / embossed variants | Every card in those sets is gold |
| Parallel rares (Starfoil, Shatterfoil, Mosaic, Duel Terminal Parallels) | A film over a normal card; the underlying rarity stays | Dotted / star / shatter film over the whole card | Battle Packs, Star Packs, Duel Terminal (Starfoil 442, DT Normal Parallel 444) |
| GMR — Grand Master Rare, Pharaoh's Rares, Emblazoned, 10000 Secret | Set-specific one-offs | Named on TCGplayer | A handful each |

Chase cards today: Starlight, Quarter Century Secret, Ghost and high-demand Secrets, plus vintage 1st
Editions. Note **"Secret Rare" here is a foil treatment**, not a number above the set total as in
Pokémon, and **"SR" means Super Rare** here but Secret Rare to some collectors elsewhere (see
[rarity-glossary.md](./rarity-glossary.md), "The same letters, different meanings").

**Our catalog's values:** 36 distinct rarity strings, exactly TCGplayer's `extRarity` (top 12 above in
the scorecard). They are stored and shown as TCGplayer's full names — Yu-Gi-Oh! has **no entry in
`RARITY_LABELS_BY_GAME`** (`lib/utils.ts`); the short codes collectors type live in
`YUGIOH_RARITY_CODES` and are used only to make "qcsr", "utr", "str" searchable
(`lib/api/searchTerms.ts`). Cardex order: `CARDEX_RARITY_ORDER` in `lib/api/catalog.ts` (entries
120–152).

### Variants and printings

| Variant | What it is | In our catalog |
|---|---|---|
| **Rarity version** (same number, different foil: UR / StR / QCSR / GMR …) | A different physical card | **Separate card** — separate TCGplayer product, `tcg-{productId}` |
| **Extended Art / Alternate Art** | Different art crop or picture | Separate card (TCGplayer's bracketed name → `variant`) |
| **1st Edition** | First print run; "1st Edition" printed below the art on the left | **Price on the same card**: `variantPrices["1st:normal"]` |
| **Unlimited** | Later runs, no mark | `variantPrices["unlimited:normal"]` |
| **Limited Edition** | "LIMITED EDITION" printed — tins, promos, Sneak Peek, special packs | `variantPrices["limited:normal"]` (the `limited` edition was added to `pokemon-variants.mjs` for this game) |
| Foil / non-foil | Doesn't exist as a choice — the foil *is* the rarity | No foil toggle; `marketPriceFoil` always 0 |
| Languages | German, French… and OCG | Not covered |
| Speed Duel / Rush Duel | Other formats | Not covered (`isExcludedGroup()`) |

## 4. How our catalog models it

`catalog/yugioh/cards/{id}`, built by `cardFromProduct()` in `scripts/lib/yugioh-tcgplayer.mjs`:

```jsonc
{
  "id": "tcg-731471",                 // tcg-{productId}: decided once, never changes
  "name": "Blue-Eyes White Dragon, the White Phantom Beast",  // as printed (brackets split off)
  "variant": "Starlight Rare",        // TCGplayer's trailing "(…)" groups, joined with " · "
  "number": "MAMS-EN001",             // exactly as TCGplayer lists it (O-for-0 typos kept)
  "set": "MAMS",                      // code before the dash (else the group abbreviation)
  "setName": "Magnificent Maestros",
  "rarity": "Starlight Rare",         // TCGplayer extRarity
  "cardType": "Effect Monster", "attribute": "LIGHT",
  "imageUrl": "https://tcgplayer-cdn.tcgplayer.com/product/731471_200w.jpg",
  "tcgProductId": 731471, "tcgGroupId": 24808,
  "variantPrices": { "1st:normal": 900 },
  "marketPrice": 900, "lowPriceNM": 850, "marketPriceFoil": 0, "lowPriceNMFoil": 0
}
```

- **Why one product = one card:** TCGplayer already sells each rarity version as its own product, so
  the product id is a stable, unique identity with no matching to get wrong. The name stays as printed;
  the version goes in `variant`, shown after the name — "Blue-Eyes … (Starlight Rare)" —
  by `yugiohDisplayName()` (`lib/api/yugioh.ts`) in search, Add Card and `/api/cardex`.
- **Editions** use Pokémon's printing scheme (`scripts/lib/pokemon-variants.mjs`): `printingKeyOf()`
  maps TCGplayer's sub-type "1st Edition" / "Unlimited" / "Limited" → `1st:normal` /
  `unlimited:normal` / `limited:normal`; a plain "Normal" row counts as Unlimited but never overrides
  a real edition row. `marketPrice` = the **default edition** (`defaultEdition()`: Unlimited if
  priced, else 1st Edition, else Limited). `PRINTING_GAMES` in `lib/types.ts` opts the game into
  printings, which turns on Add Card's Edition picker and the scanner's Finish row.
- **Sets and the Cardex:** the sync writes the set list to `catalog_meta/yugioh.sets` (newest first),
  read by `getYugiohSets()` → `/api/sets?game=yugioh` (10-minute cache). TCGplayer has no set type, so
  `setTypeOf()` assigns one of six groups by regex on the set name, first match wins: Promos & Prizes,
  Tins & Mega Packs, Structure Decks, Starter & Theme Decks, Collections & Special Sets, else Booster
  Sets (`SET_TYPE_LABELS`). A reprint or regional printing ("(25th Anniversary Edition)", "(Worldwide
  English)", "(2020 Date Reprint)") is typed by the name before its bracket, so it sits with its
  original. Clean-up 2026-12-29: 58 sets misfiled in Booster Sets (Champion / Sneak Preview packs, "… SE"
  packs, video-game and book promos, Dark Beginning / Dark Revelation, Advent Calendars, Demo Pack…)
  named in the rules — Booster Sets 224 → 180. Promo-type sets go through Needs Review; cards already
  live when their set became a promo count as accepted (`existingIds`). Groups change with the next sync
  (it rewrites `catalog_meta/yugioh`). Custom sets made with Admin Catalog's "New Set" live in `registry/main`
  `yugioh.sets`. In a set, cards sort by number (numeric), then rarity.
- **Colour / label:** "Yu-Gi-Oh!", `#5b4a8a` (`lib/types.ts`).
- **Hand overrides (rule 43):** `rarityOverride` / `setOverride` from Admin Catalog win over the sync
  (`applyHandOverrides()` in `syncToFirestore()`); none set today (scorecard 2026-12-14). A staff edit
  made since the last bulk sync is never overwritten by the next one.

## 5. Card data source

**Fetch** (`fetchTcgplayerYugioh()` in `scripts/lib/catalog-sync.mjs`): `tcgcsv.com/tcgplayer/2/groups`,
then each group's `ProductsAndPrices.csv`, 16 at a time, 3 attempts each, with an honest User-Agent
(rule 28). CSVs are parsed by header name (`parseCsv()`), rows grouped into products by
`productsFromRows()` (one row per product × price sub-type). A card product's TCGplayer extended data
carries `Number`, `Rarity`, `Attribute`, `Card Type`, `Description` (the full card text),
`MonsterType`, `Attack`, `Defense`, `LinkRating` and `LinkArrows`; sealed products have no `Number`.
YGOPRODeck's terms ask clients to cache its data and not hotlink its images — the source report reads
it once per run and no YGOPRODeck image is ever shown.

**Build** (`buildYugiohCatalog()`, pure): for every group that isn't Speed Duel / Rush Duel and didn't
fail to download, every product with a printed number (sealed products have none) that passes
`isEnglishCard()` (no `(German)`-style name, no non-English region code) becomes a card.

**What's left out:** sealed product, Speed Duel and Rush Duel sets, non-English prints (including
Asian-English). At launch (2026-11-10): 26 Speed/Rush sets, 1,313 sealed products, 51 non-English
prints. Today: ~660 TCGplayer groups → 589 sets with at least one card (scorecard 2026-12-14).

**What the check source catches** (`scripts/yugioh-source-report.mjs`, read-only): YGOPRODeck lists
every card's English set codes; the report counts how many codes in sets TCGplayer sells are cards here
(97.9% at launch — the rest are European-only printings such as `MRD-E098`, or printings TCGplayer
files under another number, e.g. War of the Giants Reinforcements as `BPW2-…`). Missing codes are
reported, never invented. It also checks every card's fields, duplicates, price coverage per set,
printings over $5,000, and that no existing card would change what collectors see; then prints a
seeded 50-card sample with TCGplayer links for a hand check. Exit 1 on duplicates, missing name/set,
or a changed existing card.

**How a new set arrives:** it appears as a new TCGplayer group and syncs in on the next daily run — no
code change. A pre-release listing can arrive with few prices and no photos.

## 6. Prices

### Raw (ungraded)

- **Source:** TCGplayer `marketPrice` per edition row (`pricesOf()`); `lowPrice` is kept as
  `lowPriceNM` but never used for value (it's the lowest listing in any condition — `lib/pricing.ts`).
- **Which printing:** a copy logged with an edition is priced from `variantPrices` for exactly that
  edition — never another edition's price (`nearMintPrice()` in `lib/pricing.ts`; returns 0 for an
  unpriced non-Unlimited edition). A copy without an edition gets `marketPrice` (the default edition).
- **Condition (rule 40):** raw copies × `CONDITION_MULTIPLIER` in `copyPrice()`; slabs ignore it.
- **No price today → keep the last:** an existing card merges today's `variantPrices` over its old
  ones, so an edition with no sale today keeps its last price (`buildYugiohCatalog()`, plus
  `keepLastPrices` in `syncToFirestore()`).
- **Fallbacks:** none apply in practice. The backup-API filler (`scripts/lib/price-fallback.mjs`) is
  Pokémon-only, and the stagnant flow (rule 42) never fires because every Yu-Gi-Oh! card has a
  TCGplayer product id, so `stagnantReason()` (`scripts/lib/stagnant.mjs`) treats an unpriced one as
  "waiting for a sale", not stagnant. Price source: tcgplayer 44,703 (scorecard 2026-12-14).
- **Unpriced:** 762 cards (1.7%) have no market price yet — shown as no value until TCGplayer records a
  sale.

### Graded (PriceCharting)

`scripts/pricecharting-sync.mjs` downloads the `yugioh-cards` list (~79,500 rows on 2026-11-18) and
matches by TCGplayer product id (`tcgProductId`, present on 100% of cards). Edition versions
(`[1st Edition]`, `[Limited]`) are kept beside the plain row and `gradedVariantKey()` picks the one a
slab is (8,114 Yu-Gi-Oh! versions on 2026-11-19). Rows with no TCGplayer id (~20%) can join by set +
name + number (`backupMatch()`), on for Yu-Gi-Oh! because its self-check passed (0 wrong of 102,
2026-11-21). **29,003 cards graded-priced** (scorecard 2026-12-14). Stored in
`graded_prices/yugioh`, shown only with the PriceCharting citation, and only while `GRADED_PRICES=on`
(rule 39, docs/PriceCharting.md).

### Price history

Daily snapshots of each card's prices, per printing key, like every catalog (docs/search-prices-cardex.md).
Graded history in `graded_history/yugioh`, edition versions as `{id}~{version}`. Nothing else special.

## 7. Images

TCGplayer CDN JPGs, 200px wide as stored (`_200w.jpg`); `cardImage(url, size)` (rule 32) asks for
the size each view needs. The scorecard's 100.0% counts cards *with an image URL*: TCGplayer puts a URL
on every product even when no photo exists, and **~1,850 products have no real TCGplayer photo**
(docs/scanner-ai.md, the scanner index skips them). The sync skips per-card image checks
(`checkImages: false` in `downloadYugioh()` — ~45k HEAD requests); `npm run check-images -- yugioh`
does it on demand. A card saved before TCGplayer photographed it gets the photo once one exists; after
that its image never changes.

## 8. Sync and operations

- **Schedule:** `.github/workflows/sync-yugioh.yml`, daily **21:30 UTC** (after tcgcsv's ~20:05 publish
  and the 21:00 sync-prices run), 30-minute timeout, runs `npm run download-cards -- --only yugioh`.
  It is **not** in the twice-daily cron (`OWN_JOB` in `scripts/download-card-catalog.mjs`) — ~660 set
  downloads are too long. `lib/api/priceStatus.ts` treats it as "own schedule" (stale after 50 h).
- **Manual:** `npm run download-cards -- --only yugioh` (the reliable path), or the staff portal's Sync
  button (`app/api/sync/yugioh/route.ts` → `sync.ts`, `maxDuration` 300 s — may time out).
- **Guards:** refuses to run if TCGplayer returns under 400 groups, or if more than 10% of group
  downloads fail. A set whose download failed is skipped this run (its cards are left untouched — the
  sync never drops a card) and keeps its entry in `catalog_meta/yugioh.sets`. Only changed fields are
  written, each stamped `updatedAt: serverTimestamp()`.
- **Never deleted:** a product that disappears from TCGplayer stays in the catalog, just no longer
  updated.
- **When it fails:** GitHub emails the owner and `sync_status/yugioh` shows it on the staff Sync panel.
  Re-run from the Actions tab ("Run workflow") or locally.

## 9. Accuracy and tests

| Check | What it proves | Where it runs |
|---|---|---|
| `npm run test:yugioh-source` (`scripts/lib/yugioh-tcgplayer.test.mjs`) | Name/variant splitting, English filter, edition keys, price merging, keep-what-collectors-see, set types | CI (`.github/workflows/checks.yml`) on every push; passes 2026-12-13 |
| `npm run yugioh-source-report` | Completeness vs YGOPRODeck, field sanity, price coverage, outliers, existing cards unchanged, 50-card hand sample | By hand (needs `.env.local`); not in CI, not run by the daily sync |
| `npm run test:scan` (`lib/scan/scanMatch.test.mts`) | Set-code reading incl. O-for-0, old `LOB-001` style, rarity versions tying, name beats a misread code | CI |
| `npm run test:realscans` | Real phone scans | CI — but its 71 scans contain **no Yu-Gi-Oh! card** |

Known mismatches: ~2% of YGOPRODeck's English codes aren't TCGplayer products (European-only prints,
other numbering). **Accuracy ★★★★★:** each rarity version and each edition is its own entry, priced
from the market of record, with no matching step that can mis-assign a price.

## 10. Scanner

Supported (`lib/scan/scanMatch.ts`):

- `readClues()` reads the set code **anywhere** on the card (`ygoCodes`; pattern `XXXX-EN001`,
  `LOB-001`, `LOB-E001`; O read as 0), because it sits under the art, not along the bottom.
- The name is along the top (`NAME_ON_TOP`); "ATK/", "DEF/", "[Spell Card]" mark the game
  (`yugiohWords` → `gameHints`); attribute words (DARK, LIGHT) and card-type banners aren't names
  (`NOT_A_NAME`).
- A code hit offers every card with that code (score 60). **Rarity versions share a code and tie** —
  the picture AI (`lib/scan/decide.ts`) or the person picks. The scan review's Finish row offers the
  editions ("1st Edition" / "Unlimited" / "Limited Edition", `lib/scan/server.ts` `printingsOf()`);
  the scanner does not read the "1st Edition" stamp itself.
- **Picture AI:** Yu-Gi-Oh! is in the fingerprint index (`scripts/scanner-index.mjs`) but was never in
  training — on fake phone shots of the untrained games it finds the right card first 96% of the time
  (docs/scanner-ai.md). The ~1,850 products with no photo can only be matched by text.
- Not used: the 8-digit passcode, TCGplayer's card text (`extDescription`).

## 11. Known gaps and ideas

1. **TCGplayer corrections never land.** `buildYugiohCatalog()` keeps name, number, set, rarity and
   variant of every existing card forever. That protects logged cards, but when TCGplayer fixes a typo
   or a wrong rarity we keep the mistake, silently. Idea: have the source report list "TCGplayer now
   says X" diffs for staff to accept via Admin Catalog overrides.
2. **No Yu-Gi-Oh! real scans** in `scripts/scanner-realscans.json` (49 Pokémon, 14 Riftbound, 6
   Lorcana, 2 JP). The CI scanner gate can't catch a Yu-Gi-Oh! regression. Add a dozen real scans,
   including rarity versions of one number.
3. **Rarity-version ties.** Several products per code means the text alone can't pick; the picture AI
   is untrained on this game. Reading the foil cues isn't possible from text, but the `variant`
   (Extended Art) and 1st Edition stamp could be read to narrow it.
4. **Edition not detected.** The "1st Edition" / "LIMITED EDITION" stamp is printed text; reading it
   would preselect the right printing (1st Editions are often worth several times Unlimited).
5. **Cardex rarity order is off for parallels.** `CARDEX_RARITY_ORDER` puts Starfoil (137), Shatterfoil,
   Mosaic and the Duel Terminal parallels *above* Quarter Century Secret Rare (136), though they are
   low-tier film treatments of commons/rares. Re-rank them near Rare/Super.
6. **Set groups come from name regexes** (`SET_TYPE_RULES`). A new product line with an unusual name
   lands in the wrong Cardex group or in Booster Sets; nothing flags it. Idea: print each new set's
   group in the sync log / source report.
7. **The source report isn't run automatically.** Its exit-1 checks only protect a sync someone ran it
   before. Running its pure checks (fields, duplicates, existing cards unchanged) inside the daily job
   would stop a bad run instead of finding it later.
8. **762 unpriced cards have no fallback** by design (they have a TCGplayer product). Fine for new
   prints, but long-unsold old cards stay $0 forever; PriceCharting's ungraded price could fill those
   if `stagnantReason()` allowed "has a product but no sale for N days".
9. **Missing-photo cards look complete in the scorecard** (image 100%), though ~1,850 have no real
   photo. The scorecard should count `brokenImageIds`, not URLs.
10. **Asian-English (`AE`) prints are excluded** with the foreign languages. TCGplayer lists few, so
   low impact — but the comment in `isEnglishCard()` should say it's deliberate.
11. **Japanese / OCG** remains on hold (owner, 2026-11-10). Unlike Japanese Pokémon (tcgcsv 85),
   TCGplayer sells no Japanese Yu-Gi-Oh! and no free, permitted feed has OCG prices. Options if it is
   picked up: a card list from Yugipedia-derived community data (YGOJSON, yaml-yugi); prices would
   mean scraping a Japanese shop (Yuyu-tei, bigweb — terms risk) or a paid API (Japanese coverage
   unconfirmed). Model it on `catalog/pokemon-jp` (`catalogKeyFor()`, `language: 'ja'`).
12. **Speed Duel** cards can't be logged; collectors of that format have nowhere to put them.

## 12. Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-11-10 | Added as the sixth game (commit a223320): English TCG singles from TCGplayer, `tcg-{productId}` ids | TCGplayer already splits every rarity version into its own product — no matching needed |
| 2026-11-10 | Speed Duel, Rush Duel, sealed and non-English left out | Owner's scope |
| 2026-11-10 | Editions as `variantPrices` using Pokémon's scheme; `limited` edition added to `pokemon-variants.mjs` | One copy = one printing price; reuse the existing printing UI and pricing |
| 2026-11-10 | YGOPRODeck as the read-only check source | Free, independent card list with set codes |
| 2026-11-10 | Own daily workflow at 21:30 UTC, outside the twice-daily cron | ~660 downloads are too long for the web sync |
| 2026-11-10 | Japanese / OCG on hold (commit 598a3db) | No TCGplayer category, no free permitted price source |
| 2026-11-19 | PriceCharting edition versions kept per card | A 1st Edition slab showed the Unlimited/raw price before |
| 2026-11-21 | Set + name + number backup matching on for Yu-Gi-Oh! | Self-check 0 wrong of 102 |
| 2026-11-25 | Low prices refresh daily, last kept only when today has none (commit a4f0bed) | The old low price never refreshed |
| 2026-12-16 | Editions sold but never priced (`unpricedPrintings`) are offered in Add Card as "no price" | LOB 1st Edition Blue-Eyes (listed, no sales) couldn't be logged as 1st Edition |

## 13. Where the code lives

| File | What it does |
|---|---|
| `scripts/lib/yugioh-tcgplayer.mjs` | Pure planner: `isEnglishCard()`, `splitName()`, `ygoKey()`, `printingKeyOf()`, `pricesOf()`, `setTypeOf()`, `cardFromProduct()`, `buildYugiohCatalog()` |
| `scripts/lib/yugioh-tcgplayer.test.mjs` | `npm run test:yugioh-source` |
| `scripts/lib/catalog-sync.mjs` | `fetchTcgplayerYugioh()`, `planYugiohCatalog()`, `downloadYugioh()`, `syncToFirestore()` |
| `scripts/yugioh-source-report.mjs` | Read-only check against YGOPRODeck + field/price checks |
| `scripts/lib/pokemon-variants.mjs` | Edition keys, `defaultEdition()`, `variantPrice()` |
| `.github/workflows/sync-yugioh.yml` | Daily sync, 21:30 UTC |
| `app/api/sync/yugioh/route.ts`, `sync.ts` | Staff portal Sync button |
| `lib/api/yugioh.ts` | `getYugiohSets()`, `searchYugiohCards()`, `yugiohDisplayName()` |
| `lib/api/searchTerms.ts` | Searchable variant, rarity, rarity code, card type |
| `lib/utils.ts` | `YUGIOH_RARITY_CODES` |
| `lib/api/catalog.ts` | `CARDEX_RARITY_ORDER` (Yu-Gi-Oh! entries 120–152) |
| `lib/types.ts` | `PRINTING_GAMES`, labels, colour |
| `lib/pricing.ts` | `nearMintPrice()` Yu-Gi-Oh! branch, `copyPrice()` |
| `lib/scan/scanMatch.ts` | `readClues()` `ygoCodes`, `ygoKey()`, `byYgoCode` index, code offers |
| `lib/scan/server.ts`, `lib/scan/scanner.ts` | Edition labels in the scan result |
| `scripts/pricecharting-sync.mjs` | Graded (and stagnant ungraded) prices from PriceCharting |
| `lib/api/priceStatus.ts` | Own-schedule freshness (50 h) |
