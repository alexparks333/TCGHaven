# Magic: The Gathering — case study

**Catalog key(s):** `mtg` · **Status:** Live since 2026-09-07 (code); daily automatic sync since 2026-11-08
**Source type:** B — TCGplayer + a checking source (here Scryfall is the whole feed and carries TCGplayer's prices — see README "Source types")
**Last reviewed:** 2026-12-13 (scorecard 2026-12-14)

## 1. At a glance

| | |
|---|---|
| **Card list from** | Scryfall bulk data, `default_cards` (one object per paper printing) — no second source to check against |
| **Raw price from** | Scryfall's `prices.usd` / `usd_foil` / `usd_etched` (TCGplayer market prices, refreshed by Scryfall once a day), read by our sync once a day |
| **Printing prices** | Two fields on one card: `marketPrice` (non-foil) and `marketPriceFoil` (foil, else etched), plus `variantPrices` (Nonfoil / Foil / Foil Etched) where those can't say it — picked with Finish chips in Add Card since 2026-12-16 (`scripts/lib/mtg-printings.mjs`). Every art / frame / promo treatment is its own card |
| **Graded prices** | PriceCharting `magic-cards`, matched by `tcgProductId` (Scryfall's `tcgplayer_id`); set + name + number backup matching is **off** for Magic (suggestions only) |
| **Images from** | `cards.scryfall.io`, JPG, `normal` (488×680) stored; `cardImage()` swaps to `small` / `large` |
| **Card id** | Scryfall's UUID for the printing (`c.id`), as-is |
| **Sync** | Daily 09:00 UTC, `.github/workflows/sync-mtg.yml` → `npm run download-cards -- --only mtg`; locally also `-- --include-mtg`; staff portal Sync button (may time out) |
| **Scanner** | Yes — set code + collector number from the bottom-left line ("BLB • EN" + "0280"), name as fallback; in the picture-AI index |
| **Live numbers** (2026-12-14) | 102,075 cards · 670 sets · 96.6% priced · 100.0% with image · 15,269 graded-priced |
| **Accuracy** | ★★★★☆ — every printing is its own card with TCGplayer's price; etched copies of ~330 printings that also come in foil are priced as foil, and a missing day writes $0 |
| **Ease of data** | ★★★★★ — one feed, no matching; a new set appears by itself |
| **Biggest risk** | Scryfall changes its bulk-data shape (it has before) or the GitHub Actions schedule runs late / not at all — prices go stale for 102k cards at once |

## 2. The game in brief

Magic: The Gathering is published by Wizards of the Coast (Hasbro) since 1993 — the original trading
card game and still one of the biggest. It is a fully playable game (two or more players, decks of
lands and spells; formats such as Standard, Modern, Commander) and a very large collectible market.

Release rhythm today: roughly four "premier" expansions a year plus a summer/autumn **Universes
Beyond** crossover set (Final Fantasy, Marvel…), one or two **Masters** reprint sets, a **Commander**
precon product for nearly every set, **Secret Lair** direct-to-consumer drops all year, and a long
tail of promos. Since *Murders at Karlov Manor* (February 2024) the main booster is the 14-card
**Play Booster**; **Collector Boosters** hold only premium treatments and foils.

Printed in about ten languages; Scryfall's `default_cards` file gives each printing once, in English
where an English version exists. **We cover paper English printings only** (plus the odd
foreign-only printing Scryfall lists in `default_cards`). Arena / MTGO digital cards are left out.
A non-English printing that shares an English printing's set and collector number isn't a card of its
own (`dropForeignTwins()`, `mtg-printings.mjs`): Scryfall once listed the Japanese copies of Japan
Showcase cards that way, and 80 sat in the catalog unpriced beside their English twins (Foundations,
Teenage Mutant Ninja Turtles, Aetherdrift, Edge of Eternities, Reality Fracture, Lorwyn Eclipsed) until
they were merged into them on 2026-12-29.

Scryfall (scryfall.com) is an independent, free fan database — the de-facto Magic reference. It is not
Wizards and not TCGplayer, but it carries TCGplayer product ids and prices on every card.

## 3. How the cards are structured

### Set and card numbering

- **Set code:** three to five letters, printed on the card and used by Scryfall in lowercase —
  `blb` Bloomburrow, `mkm`, `fdn`, `tdm`. Promo sets add a `p` in front (`pmh3` = Modern Horizons 3
  Promos); Secret Lair is `sld`, The List `plst`.
- **Collector number:** bottom-left. Older cards print `123/264`; newer ones (since about 2023) print
  only the number, padded — `0280` — next to the rarity letter, set code and language (`R • BLB • EN`).
  A number can carry a suffix: `150a` / `150b` (split / double-faced halves), `222s` (a prerelease or
  promo-stamped copy in the `p…` set), `★`, `†`, and so on. Our catalog stores `collector_number` as
  text, unchanged.
- **"Overnumbered"** in Magic means the treatment block after the main set — numbers above the
  "booster" total (e.g. Bloomburrow's main set ends at 261; borderless, showcase, extended-art and
  bundle cards run to 398+). Unlike Riftbound or One Piece, **each treatment gets its own number**,
  so nothing in the main sets shares a number (see [glossary](./rarity-glossary.md) "Overnumbered").

### Rarity ladder

| Code / name | What it is | How you spot it | Roughly how rare |
|---|---|---|---|
| C — Common | The bulk of every set | **Black** set symbol; letter C | ~6–7 per Play Booster |
| U — Uncommon | Second tier | **Silver** set symbol; U | ~3 per Play Booster |
| R — Rare | One per pack (rare slot) | **Gold** set symbol; R | ~6 in 7 rare slots |
| M — Mythic rare | Since *Shards of Alara* (2008); the set's chase rares | **Orange-red** set symbol; M | ~1 in 7 rare slots |
| S — Special | Off-ladder: *Time Spiral* "timeshifted" cards and a few others | **Purple** set symbol | per product |
| Bonus | Scryfall's label for a bonus-sheet rarity (e.g. Vintage Masters' Power Nine — digital) | — | — |

Pull rates are Wizards' approximate published figures for Play Boosters (they vary by set; see each
set's "Collecting" article on magic.wizards.com). Rarity in Magic is **only** the symbol colour — a
borderless or serialized card keeps its base rarity (a borderless *common* is still `common`). The
chase cards are mythics and the premium treatments of rares/mythics, not a higher rarity code.

**Our catalog's values** (scorecard 2026-12-14): `rare` 38,958 · `common` 28,697 · `uncommon`
24,296 · `mythic` 9,765 · `special` 359. No `bonus` (no paper card has it). Scryfall's lowercase
strings are stored as-is; `MTG_RARITY_LABELS` in `lib/utils.ts` title-cases them (`mythic` →
"Mythic"), `RARITY_COLORS` in `components/pages/CardexPage.tsx` colours them, and
`CARDEX_RARITY_ORDER` in `lib/api/catalog.ts` sorts them (common 0 … bonus 5).

### Variants and printings

| Variant | What it is | In our catalog |
|---|---|---|
| **Foil / non-foil** | Most cards printed in both | One card: `marketPrice` + `marketPriceFoil` |
| **Etched foil** | A matte etched foil (Commander Legends 2020 on) | Same card; `marketPriceFoil` falls back to `usd_etched` only when there's no `usd_foil` |
| **Galaxy / surge / textured / confetti / rainbow foil…** | Special foil patterns, usually Collector-Booster only | A separate printing (own number) when Scryfall lists one; priced as its foil |
| **Borderless / showcase / extended art / retro frame / full art** | Alternate art or frame treatments | Each a separate card (own collector number, own Scryfall id) |
| **Serialized** (`001/500`) | Fixed-run numbered cards (from *The Brothers' War*, 2022) — 298 paper printings on Scryfall (2026-12-13) | Separate card per treatment; the serial number itself isn't tracked |
| **Prerelease / promo-pack stamps** | Set-stamped copies | Separate card in the `p…` promo set (`222s`) |
| **The List** (`plst`) | Reprints with a small planeswalker symbol, found in some boosters | Separate cards; Scryfall files it as `set_type: masters` |
| **Secret Lair** (`sld`) | Direct-to-consumer drops, ~2,900 printings | Separate cards; `set_type: box` |
| **Languages** | Same card in other languages | Not covered (English `default_cards` only) |

## 4. How our catalog models it

`catalog/mtg/cards/{id}`, written by `planMtgCatalog()` in `scripts/lib/catalog-sync.mjs`:

```
id               Scryfall UUID (globally unique, stable — no set prefix)
name             "Front // Back" for multi-faced cards (Scryfall's own)
set / setName    lowercase code / name
number           collector_number as text ("280", "150a", "222s")
rarity           Scryfall lowercase rarity
imageUrl         image_uris.normal, else card_faces[0].image_uris.normal (double-faced)
marketPrice      parseFloat(prices.usd) || 0
marketPriceFoil  usd_foil || usd_etched || 0
tcgProductId     tcgplayer_id, when > 0
```

No `variantPrices`, `finish`, `edition` or `priceSource` (scorecard: 0 printing prices, all
counted as TCGplayer). `set_type`, `finishes`, `frame_effects`, `promo_types` and artist are **not**
stored on cards.

- **Pricing a copy:** `copyPrice()` (`lib/pricing.ts`) — the generic branch: foil copy →
  `marketPriceFoil || marketPrice`, non-foil → `marketPrice || marketPriceFoil`, then the condition
  discount (rule 40).
- **Sets and the Cardex:** no registry curation. `getMtgSets()` (`lib/api/mtg.ts`) reads Scryfall's
  live `/sets` (non-digital, minus `MTG_EXCLUDED_SET_TYPES`), cached in-process for an hour
  (`STALE_MS` — Scryfall adds sets only a few times a year, far less often than the catalog's
  2-minute window), and merges in custom
  sets staff made with Admin Catalog "New Set" (`registry/main` `mtg.sets`, `source: 'manual'`).
  `buildMtgGroups()` in `components/pages/CardexPage.tsx` groups by `set_type` (rule 9):
  Expansions, Core Sets, Masters & Reprint Sets, Commander, Draft Innovation, Un-Sets, Promos; every
  other type (box, duel_deck, masterpiece, eternal, starter, from_the_vault, …) falls into
  **Special Sets**, plus Custom Sets and Other / Unmatched.
- **Staff edits:** Admin Catalog edits and rule-43 overrides work (none in use: rarity 0 · set 0).
  Admin Catalog's lookup (`app/api/admin/catalog/lookup/route.ts`) fetches one card from
  `api.scryfall.com/cards/{set}/{number}`.
- **Stagnant prices:** Magic is left out (`STAGNANT_SKIP_GAMES` in `scripts/lib/stagnant.mjs`,
  Owner 2026-11-23), so no staff hand prices or PriceCharting-ungraded fallback.

## 5. Card data source

1. `GET https://api.scryfall.com/bulk-data` → the `default_cards` entry's **`jsonl_download_uri`**
   (not `download_uri`): a ~75–77 MB gzipped JSON-lines file. **Why `default_cards`:** it has one
   object per paper printing, which is the "one catalog row per physical card" model every game
   uses. `oracle_cards` has one row per unique card (no reprints, so per-printing prices and images
   would be lost) and `all_cards` adds every language (far bigger, for nothing we use). Scryfall has
   changed the bulk-data shape before, so re-check `GET /bulk-data` if this code is touched.
2. Streamed — `Readable.fromWeb` → gunzip → `readline`, one card per line — because decompressed it
   is larger than a V8 string can hold. A malformed line is counted and skipped; a stream error fails
   the run.
3. Kept only when: it has a name, set and collector number; `games` includes `'paper'` (drops Arena /
   MTGO-only, so every Alchemy set); `set_type` is not `token`, `memorabilia`, `art_series` or
   `minigame` (`MTG_EXCLUDED_SET_TYPES`, duplicated in `lib/api/mtg.ts`); and it has an image.
4. Sorted by set then number, handed to `syncToFirestore('mtg', …)`.

There is no matching step: Scryfall's id is the catalog id. Out of scope on purpose: tokens, emblems,
art cards, World Championship / oversized memorabilia, minigames, digital cards, sealed product,
non-English printings.

**Completeness:** Scryfall lists every printing Wizards releases, usually from spoiler season.
Scryfall's `/sets` on 2026-12-13 had 690 paper sets of kept types; the catalog has 670 (some
promo sets hold only digital or image-less cards). 98.1% of cards carry a TCGplayer product id.

**A new set** appears on `/sets` the day it is spoiled and its cards arrive with the next daily run.
`checkForNewMtgSets()` (`lib/api/mtg.ts`), run read-only by the twice-daily price cron, records
unseen set codes on `sync_status/mtg-new-set-check`.

## 6. Prices

### Raw (ungraded)

- **Source:** Scryfall's `prices.usd`, `usd_foil`, `usd_etched` — TCGplayer market prices that
  Scryfall refreshes about once a day. Read once a day at 09:00 UTC.
- **Printing:** non-foil copy uses `marketPrice`; foil uses `marketPriceFoil`; each falls back to the
  other when empty (`copyPrice()`). Foil-only Collector Booster cards are therefore priced correctly
  whichever way the copy is logged.
- **Etched:** `usd_etched` is used only when there is no `usd_foil`. 879 paper printings are
  etched-only (fine); about 326 come in etched **and** another finish, and for those with a foil
  price (210 have all three) the etched price is dropped — an etched copy shows the foil price.
- **Condition:** NM × `CONDITION_MULTIPLIER` (rule 40).
- **Fallbacks:** none. No backup API, no PriceCharting ungraded, no stagnant hand prices
  (`STAGNANT_SKIP_GAMES`). A card with no Scryfall price is $0 — 3,436 cards (3.4%) on 2026-12-14,
  mostly old promos, oversized and obscure printings with no TCGplayer listing.
- **No last-price memory:** `keepLastPrices()` applies only to Pokémon's `tcg-`/`jp-` cards, so a
  day when Scryfall has no price for a card writes `0` over yesterday's value.

### Graded (PriceCharting)

`magic-cards` list, joined on `tcgProductId` (`scripts/pricecharting-sync.mjs`,
`scripts/lib/pricecharting.mjs`). PriceCharting files Magic foils as separate "[Foil]" rows under the
same TCGplayer id; they are kept as the card's `foil` version and `gradedVariantKey()` picks it for a
foil slab. **15,269 cards** graded-priced (2026-12-14). Automatic set + name + number backup matching
is off for Magic (self-check 137 wrong of 3,245 on 2026-11-21 — near-identical reprints); those rows
go to the staff Graded links page as suggestions. Etched-only printings have no `tcgplayer_id`
(Scryfall puts it in `tcgplayer_etched_id`, which we don't read), so they never get graded prices.

### Price history

Generic: `writeDailyPriceHistory()` / `writeDailyPriceSnapshot()` (`scripts/lib/price-history.mjs`)
record `marketPrice` and `marketPriceFoil` per day. Magic is the one catalog whose daily snapshot
(`price_history/mtg/days/{date}__{n}`) needs **two** gzipped chunks to stay under Firestore's 1 MiB
doc limit.

## 7. Images

Scryfall's CDN `cards.scryfall.io`, JPG. The sync stores `normal` (488×680); `cardImage()`
(`lib/cardImage.ts`) rewrites the path to `small` (thumb), `normal` (grid) or `large` (zoom) and turns
a `png` link into `.jpg`. Double-faced cards show the front face. Cards with no image are not
synced, so the scorecard reads 100.0%.

**Rule 27:** `cards.scryfall.io` rejects requests without a `User-Agent`. The image-health check
(`findBrokenImageUrls()`, `IMAGE_CHECK_HEADERS` in `catalog-sync.mjs`) sends `TCGHaven/1.0`; it
once reported all ~100k images broken because Node's `fetch` sends none. Separately, `api.scryfall.com`
needs both `User-Agent` and `Accept` (`SCRYFALL_HEADERS` in `lib/api/mtg.ts`, duplicated in
`catalog-sync.mjs` and the lookup route).

## 8. Sync and operations

- **Daily:** `.github/workflows/sync-mtg.yml`, cron `0 9 * * *` on GitHub Actions (plus a manual
  "Run workflow" button), runs `npm run download-cards -- --only mtg` with the staff sync account's
  `ADMIN_EMAIL` / `ADMIN_PASSWORD` repo secrets (never in code — see 1Password / engineering).
  ~4.5 minutes; 30-minute job timeout.
- **Why not the Vercel cron:** a run is too close to the 5-minute function limit, so the
  twice-daily `app/api/cron/sync-prices` only runs `checkForNewMtgSets()`.
- **By hand:** `npm run download-cards -- --only mtg`, or `-- --include-mtg` together with the other
  default games (a plain `download-cards` skips Magic). Staff portal Sync → Magic calls
  `app/api/sync/mtg/route.ts` (`maxDuration` 300) and can time out — the CLI is the reliable route.
- **Read-only preview:** `node scripts/mtg-source-report.mjs` — what a run would create / update,
  which fields, prices moved >25%.
- **Guards:** `syncToFirestore()` never deletes a card; writes only changed fields; skips cards staff
  edited since the last sync; rule-43 overrides win; image check distrusts a >25% failure rate.
  There is no "too few cards" guard — a truncated stream throws, but a short-but-valid file would
  simply update fewer cards (nothing is lost because nothing is deleted).
- **Watching:** `recordCliSyncStatus()` writes `sync_status/mtg`; `lib/api/priceStatus.ts` flags Magic
  stale after 50 h; the daily price-stall alarm (`lib/priceAlarm.ts`, 23:30 UTC) emails support@.
  A failed workflow also emails the repo owner.
- **Cost:** ~102k reads + ~40–70k writes a day ≈ $3–6/month (2026-11-08 estimate).

## 9. Accuracy and tests

- No unit test covers `planMtgCatalog()` — the feed needs no matching logic to test.
- `npm run test:scan` (`lib/scan/scanMatch.test.mts`) has Magic clue and match cases ("BLB • EN",
  name-only Forest). `npm run test:realscans` includes `mtg` among its games.
- `npm run test:pricecharting` covers the "[Foil]" version handling Magic relies on.
- `scripts/mtg-source-report.mjs` is the source report (read-only).

**Rating ★★★★☆:** every printing is its own card with TCGplayer's own price via Scryfall, and images
are complete. Held back from five stars by: the etched-vs-foil corner (~330 printings), $0 on a
missing day, no fallback for the 3.4% unpriced, and no automated check after each sync.

## 10. Scanner

Supported (`lib/scan/scanMatch.ts`). The bottom-left line gives the set code (`mtgSets`, "BLB • EN" →
`blb`) and the collector number (bare `0280` or `123/264`; `176a` matches `176`). Set + number scores
65; a same-numbered card in the `p{set}` promo set (`222s`) is offered as a close second, because a
stamp is tiny. Old cards with no code go by name (Magic's name sits along the top). Magic is in the
picture-AI training set and fingerprint index (`docs/scanner-ai.md`). 2026-11 full-pipeline test: 18
of 30 added right, 0 added wrong, 11 asked with the right card listed (`docs/card-scanner.md`).
Weak spots: reprints with identical art across sets, and foil vs non-foil (the person picks the
finish).

## 11. Known gaps and ideas

- ~~Etched price lost when a foil price exists~~ — fixed 2026-12-16: the 285 printings sold etched
  and foil/nonfoil carry `variantPrices` (`unlimited:normal|foil|etched`) and Add Card offers Nonfoil /
  Foil / Foil Etched chips. Copies logged before keep the classic pair's price.
- ~~Etched-only printings never get graded prices~~ — fixed 2026-12-16: `tcgplayer_etched_id` is saved
  as `tcgProductId` when `tcgplayer_id` is empty; the 879 are labelled `foilLabel: 'Foil Etched'`.
- ~~Shared-number special foils priced as non-foil~~ — fixed 2026-12-16: ~1,296 Surge / Ripple / Rainbow /
  Galaxy foils that share a collector number with the nonfoil (TCGplayer sells the foil as its own
  product, so Scryfall has no `usd_foil`) are priced from that product on tcgcsv category 1
  (`matchSpecialFoils`, 1,264 matched on the first run); `foilLabel` names the chip ("Ripple Foil").
- **Treatment labels.** `promo_types`, `frame_effects` and `border_color` aren't stored, so search
  rows can't say "Borderless" or "Surge Foil" for the many foil-only treatment cards.
- **$0 on a missing day.** Apply `keepLastPrices()` to Magic too, as the other engines do — a Scryfall
  hiccup on one card currently zeroes its value and its history point.
- **GitHub Actions schedule.** The main price sync left GitHub schedules on 2026-12-01 because they ran
  hours late or not at all; Magic still depends on one. The alarm catches a dead day after 50 h, but
  moving the trigger to Vercel Cron (calling a dispatch) would be steadier.
- **`mtg-source-report.mjs` is O(n²)** in its `notInScryfallAnyMore` count (`fresh.some` per live
  card, ~10⁹–10¹⁰ comparisons); use a `Set` of fresh ids.
- **Cards Scryfall drops stay forever** (nothing is deleted, nothing is hidden). Rare, but a merged or
  removed Scryfall printing lingers with its last price; the source report's count shows how many.
- **No serialized / treatment info on the card.** `frame_effects`, `promo_types`, `finishes`,
  `border_color` aren't stored, so the app can't label "Borderless", "Serialized" or "Surge foil" or
  filter by them. Cheap to add (a few short fields), but 102k rewrites on the first run.
- **Unpriced 3.4% with no fallback.** The stagnant skip (`STAGNANT_SKIP_GAMES`) was chosen because most
  are worthless memorabilia-like printings; worth re-checking which sets the 3,436 are in.
- **The List and Secret Lair grouping.** `plst` lands under "Masters & Reprint Sets" and `sld` under
  "Special Sets" by Scryfall's `set_type`; collectors may expect Secret Lair as its own group.
- **Staff Sync button** for Magic is likely to time out on Vercel; consider hiding it or pointing it
  at the workflow's dispatch.

## 12. Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-09-07 | Magic added from Scryfall `default_cards`; id = Scryfall UUID; foil on the same card; tokens / memorabilia / art series / minigames and digital-only cards excluded | One printing per row, prices and images inline, no matching needed |
| 2026-09-07 | Full sync kept out of the automatic cron and the default `download-cards` (`--include-mtg`) | First run writes ~99k docs — feared Spark-plan write quota |
| 2026-09-22 | Image check sends a `User-Agent` (rule 27) | `cards.scryfall.io` 400s requests without one; a run reported all images broken |
| 2026-10-29 | `cardImage()` sizes Scryfall images (small / normal / large) | Right-sized images on phones |
| 2026-11-08 | Daily sync in its own GitHub Actions job (`sync-mtg.yml`), 09:00 UTC; `mtg-source-report.mjs` | Prices had been 10 days old; a run is too long for Vercel's 5-minute limit |
| 2026-11-18 | Save `tcgplayer_id` as `tcgProductId` | Lets PriceCharting graded prices match Magic |
| 2026-11-21 | Automatic PriceCharting backup matching off for Magic | Self-check 137 wrong of 3,245 |
| 2026-11-23 | Magic left out of stagnant prices | ~1,100 cards, mostly with no market |
| 2026-12-16 | Finish chips (Nonfoil / Foil / Foil Etched) in Add Card; etched price kept (`variantPrices`) where a foil price exists; shared-number Surge / Ripple / Rainbow / Galaxy foils priced from tcgcsv; `tcgplayer_etched_id` read (`scripts/lib/mtg-printings.mjs`, `npm run test:mtg-printings`) | The Owner: "add the etched Magic stuff" — etched copies were priced as foil and ~1,290 special foils as non-foil (`reports/Card variants in the add card flow.md`) |

## 13. Where the code lives

| File | What it does |
|---|---|
| `scripts/lib/catalog-sync.mjs` | `planMtgCatalog()` (download, filter, map), `downloadMTG()`, `syncToFirestore()`, `findBrokenImageUrls()` |
| `scripts/download-card-catalog.mjs` | `npm run download-cards`; `--include-mtg`, `--only mtg` |
| `.github/workflows/sync-mtg.yml` | The daily 09:00 UTC sync |
| `scripts/mtg-source-report.mjs` | Read-only "what would a sync write" report |
| `lib/api/mtg.ts` | `SCRYFALL_HEADERS`, `MTG_EXCLUDED_SET_TYPES`, `getMtgSets()`, `checkForNewMtgSets()`, `searchMtgCards()` |
| `app/api/sync/mtg/route.ts`, `sync.ts` | Staff portal Sync button |
| `app/api/cron/sync-prices/route.ts` | Runs the read-only new-set check |
| `app/api/prices/mtg/route.ts` | Price refresh for owned Magic cards |
| `app/api/admin/catalog/lookup/route.ts` | Admin Catalog Scryfall lookup by set + number |
| `components/pages/CardexPage.tsx` | `buildMtgGroups()`, `MTG_SET_TYPE_LABELS`, `RARITY_COLORS` |
| `lib/utils.ts` | `MTG_RARITY_LABELS` |
| `lib/api/catalog.ts` | `CARDEX_RARITY_ORDER` for Magic |
| `lib/pricing.ts` | `copyPrice()` foil / non-foil branch |
| `lib/cardImage.ts` | Scryfall image sizes |
| `lib/scan/scanMatch.ts` | Magic scanner clues and matching |
| `scripts/lib/pricecharting.mjs`, `scripts/pricecharting-sync.mjs` | Graded prices (`magic-cards`) |
| `scripts/lib/stagnant.mjs` | `STAGNANT_SKIP_GAMES` (Magic left out) |
| `lib/api/priceStatus.ts`, `lib/priceAlarm.ts` | 50 h staleness flag and the email alarm |
