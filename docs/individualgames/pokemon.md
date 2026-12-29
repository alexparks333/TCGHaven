# Pokémon (English + Japanese) — case study

**Catalog key(s):** `pokemon` (English) · `pokemon-jp` (Japanese) · **Status:** English live since 2026-08-04 (TCGplayer-primary since 2026-11-06); Japanese live since 2026-10-26
**Source type:** English: B (TCGplayer + a checking source: the pokemontcg GitHub data) · Japanese: TCGplayer only. It has the shape of A but runs its own builder (`pokemon-jp.mjs`), not the shared engine (see README "Source types")
**Last reviewed:** 2026-12-13 (scorecard 2026-12-14)

## 1. At a glance

| | English (`pokemon`) | Japanese (`pokemon-jp`) |
|---|---|---|
| **Card list from** | TCGplayer category 3 via tcgcsv decides which cards exist; `PokemonTCG/pokemon-tcg-data` on GitHub supplies ids, names, images and rarities for the cards it has, and is the check (rule 34) | TCGplayer category 85 via tcgcsv: one catalog card per TCGplayer product. No check source |
| **Raw price from** | tcgcsv `marketPrice` (else `midPrice`), per printing. Gaps are filled from pokemontcg.io, then tcgdex (TCGplayer block, else Cardmarket EUR→USD) | tcgcsv `marketPrice` (else `midPrice`), per printing. No backup source |
| **Printing prices** | `variantPrices` `{edition}:{finish}`: editions unlimited / shadowless / 1st × finishes normal / holofoil / reverse. Patterns, Cosmos, stamped and staff copies are separate `tcg-` cards | `variantPrices` with editions unlimited / 1st × normal / holofoil. Mirror holos and ball patterns are separate `jp-` cards (TCGplayer lists them as their own products) |
| **Graded prices** | PriceCharting `pokemon-cards` list, matched by `tcgProductId` (linked GitHub cards) or the `tcg-{id}` id; set + name + number backup match is on | The same `pokemon-cards` list (Japanese is inside it), matched by the `jp-{productId}` id; backup match is on |
| **Images from** | `images.pokemontcg.io` `_hires.png` (19,783), `images.scrydex.com` (852, the newest GitHub sets), TCGplayer CDN `_in_1000x1000.jpg` (7,097 `tcg-` cards) | TCGplayer CDN `_in_1000x1000.jpg`; none when TCGplayer's `imageCount` is 0 |
| **Card id** | GitHub `{setId}-{number}` (`sv7-1`) for linked cards; `tcg-{productId}` for everything else. Decided once, never changes | `jp-{productId}`. Decided once, never changes |
| **Sync** | Twice a day through `/api/cron/sync-prices` (Vercel Cron 16:00 + 21:15 UTC; GitHub Actions backup 09:00 + 21:00 UTC); `npm run download-cards -- --only pokemon`; staff Sync button | The same cron, but at most once per 20 h (`minIntervalHours: 20`); `-- --only pokemon-jp`; staff Sync button |
| **Scanner** | Yes. Reads the number (`025/198`, `TG05/TG30`, `SVP 085`) and name, plus the picture AI | Yes. Reads the number, set mark and katakana name (translated by `pokemonJaNames.ts`), plus the picture AI. The weakest game |
| **Live numbers** (2026-12-14) | 28,701 cards · 220 sets · 99.0% priced · 96.6% with image · 22,684 graded-priced | 30,728 cards (2 hidden) · 458 sets · 89.0% priced · 91.7% with image · 16,733 graded-priced |
| **Accuracy** | ★★★★☆: every printing is priced from TCGplayer and checked against GitHub on every sync. The weak corners are 34 backup-priced cards, ~280 unpriced (mostly promos) and coarse TCGplayer rarities on `tcg-` cards | ★★★☆☆: the cards are right, but 11% are unpriced, 34% have no rarity, 8% have no photo, and nothing cross-checks them |
| **Ease of data** | ★★★☆☆: two sources matched card by card (three link passes, name tolerance rules, group aliases). New sets need no code, but drift needs care | ★★★★☆: one feed with no matching, and a new set appears by itself. Singles vs sealed is guessed by regex for unnumbered vintage rows |
| **Biggest risk** | A matching change that relinks or duplicates cards. Ids are permanent, so a bad run leaves permanent `tcg-` duplicates. Run `npm run pokemon-source-report` first | Unpriced cards are invisible to the stagnant tooling: every `jp-` id carries a TCGplayer product id, so `stagnantReason()` treats them as "live" (§6) |

## 2. The game in brief

The Pokémon Trading Card Game is published by The Pokémon Company (Pokémon Company International
for English; developed by Creatures). It is a playable two-player TCG, and also the largest
collector market of any card game. Since 1999 in English (1996 in Japan) it has been through named
**eras** (series): Original/WotC, e-Card, EX, Diamond & Pearl, Platinum, HGSS, Black & White, XY,
Sun & Moon, Sword & Shield, Scarlet & Violet (2023–2025) and Mega Evolution (2025–).

- **English rhythm:** about four main expansions a year, plus one or two "special" sets (151,
  Paldean Fates, Prismatic Evolutions) with no booster-box format and heavy chase rarities. Add Black
  Star promo series (`SWSH`, `SVP`, `MEP`), Prize Pack series, World Championship Decks, trainer
  kits, McDonald's sets and box exclusives.
- **Japanese rhythm:** more, smaller sets (often 60–100 base cards, sometimes a pair like
  SV11B/SV11W, Black Bolt/White Flare), "high class packs" (SV4a Shiny Treasure ex, M2a MEGA Dream
  ex) and start decks. English sets are usually two Japanese sets merged and released months later,
  so Japanese cards come first and are numbered differently.
- **We cover:** English (all of TCGplayer's category 3) and Japanese (all of TCGplayer's category 85,
  Japanese TCGplayer singles). Other languages (Korean, Chinese, European) are not covered.

## 3. How the cards are structured

### Set and card numbering

**English:** a card prints `number/printed total`, e.g. `045/198`, with the set symbol and (since
Sword & Shield) a regulation-mark letter beside it. The scanner copes with the letter glued on, as
in `F091`.
- **Secret rares are overnumbered:** `199/198` and up. Older sets also printed totals that leave out
  their secrets (Neo Destiny prints "/105" but has 113 cards). The sync keeps that as `printedTotal`
  on the set (from GitHub's `printedTotal`) for the scanner.
- **Subset prefixes** share a set but number separately: `TG01/TG30` Trainer Gallery,
  `GG01/GG70` Galarian Gallery (Crown Zenith), `SV001/SV122` Shiny Vault (Hidden Fates / Shining
  Fates), `RC1/RC32` Radiant Collection.
- **Promos:** `SWSH123`, `SM210`, `XY95`, `BW95`, `SVP 085`, `MEP 012`, with no total.
- **Shared numbers:** variants share the card's number (a Poké Ball pattern of `025/191`, Charizard
  "(Black Dot Error)" at `4/102`), and a few GitHub sets reuse a number for different cards
  (Celebrations Classic Collection #15 is four cards). Old Unowns print a letter instead of a
  number ("B/28").
- **Catalog form:** GitHub style without leading zeros. `catalogNumber()` turns `011/084` into `11`
  and keeps `TG01`. Matching uses `normCardNum()`, which turns `TG01/TG30` into `TG1`.

**Japanese:** also `001/066`, with the set code printed bottom-left (`SV4K`, `SM2+`, `S8b`). Secret
rares are overnumbered the same way. SV2a Pokémon Card 151 has 165 base cards, and its Art Rares
start at 166 (live data shows `166 Art Rare`…). Promos read `001/SV-P` or `SV-P 123`.
- WotC-era Japanese cards (Expansion Pack, Jungle, Neo…) **have no printed number at all**:
  2,469 catalog cards have none.
- `jpNumber()` keeps the number as printed, leading zeros included (`001`). That differs from
  English (`1`).
- The set code exists only inside `setName` (`"SV4a: Shiny Treasure ex"`). It is not a field.

### Rarity ladder

Rarity is the symbol at the bottom-left. Pull rates are not officially published; the ones below are
community estimates, so only rough order is given.

**Scarlet & Violet / Mega Evolution (English, 2023–).** See
[pokemon.com: SV card revamp](https://www.pokemon.com/us/pokemon-news/pokemon-tcg-scarlet-and-violet-revamps-pokemon-tcg-card-aesthetic)
and Bulbapedia's [Illustration rare](https://bulbapedia.bulbagarden.net/wiki/Illustration_rare_(TCG))
and [Special illustration rare](https://bulbapedia.bulbagarden.net/wiki/Special_illustration_rare_card_(TCG)) pages.

| Code / name | What it is | How you spot it | Roughly how rare |
|---|---|---|---|
| Common | Base cards | ● | several per pack |
| Uncommon | | ◆ | ~3 per pack |
| Rare | Rare-slot card, holo in SV | ★ (black) | 1 per pack floor |
| Double Rare | Pokémon ex (regular art) | ★★ black | ~1 in 5 packs |
| ACE SPEC Rare | One-per-deck Trainer | ★ black, pink "ACE SPEC" banner | ~1 in 20 |
| Ultra Rare | Full-art ex / full-art Supporter | ★★ silver, overnumbered | ~1 in 15 |
| Illustration Rare | Full-bleed art of a regular Pokémon | ★ gold, overnumbered | ~1 in 13 |
| Special Illustration Rare | Full-bleed art of an ex or Supporter, the top chase | ★★ gold, overnumbered | ~1 in 60–90 |
| Hyper Rare | Gold-etched card | ★★★ gold, highest numbers | ~1 in 150 |
| Shiny Rare / Shiny Ultra Rare | Shiny Pokémon (Paldean Fates and similar) | gold/silver star with "S" | special sets |
| Black White Rare / Mega Hyper Rare / Mega Attack Rare | Special-set and Mega-era chase tiers | new symbols per set | very rare |

**Older eras (short):** Rare Holo (holo art box, WotC–SwSh) → secret rares (overnumbered;
"Rare Secret") → EX / ex / LV.X / Prime / LEGEND / BREAK / GX / V / VMAX / VSTAR (mechanics that
were also rarity tiers) → **Full Art** ("Rare Ultra", BW–SwSh) → **Rainbow Rare** ("Rare Rainbow",
SM–SwSh) → **Gold** secrets (GitHub calls them "Rare Secret") → **Trainer Gallery** (SwSh subsets
`TG01`, "Trainer Gallery Rare Holo") → **Shiny Vault** (`SV001`, "Rare Shiny" / "Rare Shiny GX") →
Amazing Rare, Radiant Rare, Classic Collection, Prism Star, Gold Star ("Rare Holo Star"), Shining.

**Japanese codes** (printed as letters on the card; our catalog stores TCGplayer's English *names*,
not the codes). See [Samurai Sword Tokyo: Japanese rarity symbols](https://samuraiswordtokyo.com/blogs/news/japanese-pokemon-rarity-symbols).

| Code | Our catalog value (TCGplayer) | English equivalent |
|---|---|---|
| C / U / R | Common / Uncommon / Rare (older sets: "Holo Rare") | same |
| RR | Double Rare | Double Rare |
| RRR | Triple Rare | (SwSh VMAX/VSTAR — no English tier) |
| AR | Art Rare | **Illustration Rare** |
| SR | Super Rare | **Ultra Rare** (full art) |
| SAR | Special Art Rare | **Special Illustration Rare** |
| UR | Ultra Rare | **Hyper Rare** (gold) |
| HR | Hyper Rare | **Rainbow Rare** (SwSh) |
| S / SSR | Shiny Rare / Shiny Secret Rare | Shiny Rare / Shiny Ultra Rare |
| CHR / CSR | Character Rare / Character Super Rare | Trainer Gallery-style |
| K / A / ACE | Kagayaku / Amazing Rare / ACE Rare | Radiant / Amazing / ACE SPEC |
| MUR, BWR, PR | Mega Ultra Rare, Black White Rare, Promo | Mega Hyper Rare, Black White Rare, Promo |

**The trap:** the same words mean different cards in the two catalogs. "Ultra Rare" is a
silver full art in English SV, but a gold card in Japanese. "Hyper Rare" is a gold card in English
SV, but a SwSh rainbow in Japanese. "Super Rare" exists only in Japanese. The commons in Japanese
high-class packs and start decks print **no rarity mark**, which is most of the Japanese "(none)"
count (SV4a: 293 of 484, M2a: 373 of 486, Start Deck 100: 517).

**Our values (2026-12-14):**
- **English, 45 values:** GitHub's taxonomy as-is (Common 7,047, Uncommon 6,712, Promo 3,764, Rare
  3,638, Rare Holo 1,848, Rare Ultra 799, Ultra Rare 675, Illustration Rare 531, Double Rare 526,
  (none) 365, Rare Secret 327, Rare Rainbow 324…). The rest include one-offs (`Holo Rare V/VMAX/VSTAR`,
  `Rare Holo ex`: newer GitHub spellings next to the old `Rare Holo V`…) and `MEGA_ATTACK_RARE`
  (relabelled "Mega Attack Rare" by `POKEMON_RARITY_LABELS`).
- **Japanese, 36 values:** (none) 10,483, Common 8,153, Uncommon 4,339, Rare 1,877, Super Rare
  1,196, Holo Rare 903, Double Rare 896, Art Rare 582, Promo 380, Ultra Rare 342, Hyper Rare 332,
  Shiny Rare 298, Special Art Rare 276…

### Variants and printings

| Printing | English | Japanese |
|---|---|---|
| Normal / Holo / Reverse Holo (frame shiny, art not; since 2002) | price on the same card (`unlimited:normal` 16,774 · `:holofoil` 11,206 · `:reverse` 13,906) | normal/holo a price on the card; **Mirror holo (Japanese reverse) is a separate card**, e.g. "Budew (Mirror Foil)" (~1,830 cards) |
| 1st Edition (stamp, WotC era) / Unlimited | price on the same card (`1st:normal` 760, `1st:holofoil` 175; 933 cards with >1 edition) | price on the same card (`1st:normal` 4,379, `1st:holofoil` 1,338; 2,826 cards) |
| Shadowless (Base Set only: no drop shadow right of the art box) | price on the same card (`shadowless:*`, 101) | — |
| Poké Ball / Master Ball / Energy Symbol patterns (reverse-holo patterns, 151 / Prismatic Evolutions / Black Bolt…) | separate `tcg-` cards (255 / 211 / 140). A card with no plain reverse takes its first pattern's price as its `reverse` | separate `jp-` cards (433 / 401 / 118) |
| Cosmos / Cracked Ice holo, stamped, prerelease, staff, league, championship, error | separate `tcg-` cards (Cosmos 598, Prerelease 195, …) | separate `jp-` cards |
| World Championship Deck cards (player names, gold border) | separate `tcg-` cards in "World Championship Decks" | — |

**Ghost Normals (2026-12-29).** TCGplayer prices a "Normal" beside the Holo on 65 holo-only cards (Rare Holo, ex …) — holos sellers filed as Normal; almost all FireRed & LeafGreen (20), Emerald (19), Deoxys (14), Team Rocket Returns (11). `lib/printings.ts` `ghostPrintings()` hides that printing from Add Card, search and the scanner (`hiddenPrintings`); the catalog keeps its price, so a copy already saved as Normal keeps it and still sees its chip when edited. A holo-only card priced *only* as Normal (metal / jumbo cards, "(Non-Holo)" products, Evolutions' secret rares, World Championship Decks — 259) is left alone.

**Prices that can't be right (2026-12-29).** A printing priced only from the middle of listings far apart (no sales; a $90 and a $69,420 listing) is unpriced, and the card doesn't keep that price as its last one — `tcgplayer-price.mjs`, docs/search-prices-cardex.md "Reading a TCGplayer row" (22 English, 91 Japanese prices). English 1st Edition / Shadowless prices under 75% of Unlimited (and $5+ below) are old, thin sales and unpriced too (Base Set 1st Edition Charizard $500, Neo Discovery 1st Edition Espeon $175, Team Rocket 1st Edition Dark Charizard $265.83). Japanese: 39 duplicate TCGplayer listings (the smI Flareon/Vaporeon/Jolteon-GX starter sets, Pokémon VS Janine's Arbok — same page, no photo, no price) were merged into the listing with the photo.

Inventory copies save `edition` / `finish`. `cardIdentityKey()` keeps a non-Unlimited edition and a
Reverse Holo as their own Inventory rows. Cardex ownership ignores edition.

## 4. How our catalog models it

- **Docs:** `catalog/pokemon/cards/{id}` and `catalog/pokemon-jp/cards/{id}`. Fields: `id, name,
  set, setName, number, rarity, imageUrl, marketPrice, marketPriceFoil, lowPriceNM,
  lowPriceNMFoil, variantPrices` (always present, `{}` when unpriced), plus:
  - English: `tcgProductId` (linked GitHub cards, display/PriceCharting only), `priceSource`
    (`''` / `tcgplayer-backup` / `cardmarket` / `manual` / `pricecharting`), `fromReview`
    (6,563 cards placed through Needs Review).
  - Japanese: nothing extra. The product id lives inside the id.
- **Ids (rule 8, 34):** English has 20,636 GitHub-id cards and 8,065 `tcg-` cards; Japanese has
  30,728 `jp-` cards. `resolveIdCollisions()` keeps a shared GitHub id on the card the catalog already
  shows, and gives the others GitHub's own id (`cel25c-15_A1`).
- **Legacy price fields:** `legacyFields()` fills `marketPrice` / `marketPriceFoil` for the
  **default edition** (Unlimited when priced): regular = normal, else holo; foil = holo, else
  reverse. Cards logged before editions existed price exactly as before.
- **Inventory:** both are `game: 'pokemon'`. Japanese copies add `language: 'ja'`, and
  `catalogKeyFor(game, language)` (`lib/types.ts`) picks `pokemon-jp`. Price routes, history
  (`price_history/pokemon-jp`), search (`?lang=ja`), sets and Cardex all take the language.
- **Sets:**
  - English: `catalog_meta/pokemon.sets`, GitHub's sets plus TCGplayer-built ones. Those carry
    `source: 'tcgplayer'`, `tcgplayerGroupId` (keeps the set "claimed") and `kind: 'set' | 'special'`.
  - Japanese: `catalog_meta/pokemon-jp.sets` `{ code, name, releaseDate, cardCount, series }`.
- **Cardex grouping (rule 9):** automatic, by `series`, newest era first
  (`buildPokemonGroups()` in `components/pages/CardexPage.tsx`). No registry `cardexGroup` is involved.
  - English series come from GitHub, or from `tcgSeries()` for TCGplayer sets (the `ME`/`SV`/`SWSH`/`SM`
    prefix, else the era by release date).
  - Japanese eras come from release date (`jpSetMeta()` `ERAS`).
  - "Promos & Special" goes last in both. That covers English promo groups and Japanese promo or
    placeholder-dated sets.
  - The Japanese catalog has its own Cardex tab, "Pokémon (Japanese)" (`baseGameOf()` maps it back to
    `pokemon`).
- **Rarity order and labels:** `CARDEX_RARITY_ORDER` (`lib/api/catalog.ts`) has every GitHub value.
  `POKEMON_RARITY_LABELS` (`lib/utils.ts`) only relabels `MEGA_ATTACK_RARE`. Japanese-only values
  (Art Rare, Super Rare, Special Art Rare, Triple Rare…) are **not** in the order map, so they sort
  at the fallback weight (§11).
  - **Why this order:** the English values are weighted by *first real-world appearance* (Common 0
    … Rare Holo 10 … Rare Holo ex 49). There is no single value ranking that makes sense across 25+
    years of different rarity systems, so the order is objective and reproducible rather than a
    guess at value.
  - **Unknown rarities sort last:** there is no fixed rarity enum upstream and new sets add tiers
    regularly. A value not in the map still shows (the Cardex's rarity toggle lists whatever a set
    actually has) and sorts at the fallback weight 50, after every known Pokémon value, instead of
    disappearing from sorting and filtering.
- **Staff:** Admin Catalog edits, hand overrides (`rarityOverride` / `setOverride`, rule 43, 0 in use
  in either catalog), Needs Review for English promo groups (`registry/pokemon-review`: baseline 6,540
  ids, 23 placements, 7 completed reviews), stagnant hand prices (rule 42).

### In the app: Add Card, tags and eBay

- **Search** (`searchPokemonCards()`, `lib/api/pokemon.ts`) is catalog-first: it reads
  `loadVisibleCatalog('pokemon' | 'pokemon-jp')` like every other game and only falls back to a live
  `api.pokemontcg.io` call when the catalog is empty (before any sync has run).
- **Add Card** (`components/inventory/AddCardDialog.tsx`): an **English | Japanese** toggle above the
  search switches catalogs. A card with per-printing prices is **one** dropdown row (only
  backup-priced cards without `variantPrices` still get a separate "✦ Holo" row). Picking it shows the
  **Edition** picker (only when TCGplayer prices more than one edition) and the **Finish** picker (only
  the finishes that card comes in), each button showing that printing's price; the copy saves its
  `edition` / `finish`. The stored `apiId` is the catalog id (`sv7-1`); prices are laid over from the
  catalog (rule 19).
- **Printing tags:** `components/PrintingTags.tsx` shows 1st Ed / Shadowless / Reverse Holo /
  Japanese beside the name in Inventory, Portfolio and card detail.
- **eBay ⌘/Ctrl-click** (`ebaySearchUrl()`, `lib/utils.ts`) appends `1st Edition`,
  `Shadowless -1st`, `-1st -shadowless` (an Unlimited vintage copy, so pricier printings' sales
  don't crowd out its own), `Reverse Holo` and `Japanese`.
- **Add Missing Card** (Admin Catalog) adds a single card by hand, e.g. to a custom set made with
  "New Set" or a card no source has yet.

## 5. Card data source

### English: `planPokemonCatalog()` + `buildPokemonCatalog()` (`scripts/lib/pokemon-tcgplayer.mjs`)

1. **Fetch.**
   - `fetchGithubPokemon()` reads `sets/en.json` (aborts if <100 sets) and each `cards/en/{set}.json`.
     A file that fails three tries marks its set as unavailable.
   - `fetchTcgplayerPokemon()` reads `tcgcsv.com/tcgplayer/3/groups` (aborts if <150 groups) and
     every group's `ProductsAndPrices.csv`, 20 at a time with retries. It aborts if more than 10% fail.
   - `productOf()` drops code cards, and rows with neither a number nor a rarity (sealed product).
2. **Groups → sets.** `matchGroupsToSets()` tries these in order:
   1. The name with TCGplayer's code prefix stripped (and "Trainer Gallery", "Shiny Vault" … suffixes).
   2. The abbreviation.
   3. `pokemon-groups.mjs` aliases.
   4. `matchGroupsByContent()`: ≥60% of a group's numbered products are one GitHub set's cards.

   `EDITION_GROUPS` maps "Base Set (Shadowless)" onto `base1`. Its "Unlimited" rows mean Shadowless.
3. **Link (pass 1).** A link needs the same card, not only the same number. Each pass uses
   `namesAgree()`, which tolerates ★/Star, ♀/F, type letters, δ/Delta and bracketed English:
   - **A:** same set + number + agreeing name.
   - **B:** same set + a name unique on both sides. This catches the SV Black Star promo drift past #100.
   - **C:** any group, same number + name, exactly one GitHub card fits (Best of Game, Alternate Art
     Promos, the EX Trainer Kits).

   The plain product is the card. A `SPECIAL_COPY` (Staff, Winner, Misprint, Stamped…) never is.
4. **Everything else (pass 2)** becomes a `tcg-{productId}` card:
   - **In a GitHub set:** a variant, placed in that set. An unnumbered one goes to review.
   - **In an unmatched numbered set** (`isNumberedSet()`: ≥20 cards, ≥90% `NNN/TTT` with one total):
     a new set `tcg-{groupId}`, added automatically. This is how Delta Reign arrived on release day.
   - **In any other group:** a "special" set, with every card going through Needs Review
     (`reviewTcgplayerPromos('pokemon', …)`).
5. **Claimed sets.** A set built from TCGplayer stays TCGplayer's. When GitHub catches up, its copy is
   only compared against (`shadowedGithubSets`). For example, Delta Reign / GitHub `me6` kept TCGplayer.
6. **The check.** Linked cards are compared on number, name and rarity *tier* (Common / Uncommon /
   rarer, `rarityTier()`). The counts go to `sync_status/pokemon.sourceReport`, which the staff Sync
   panel shows.
   - Last run (2026-12-14): 20,606 linked, 1,242 variants GitHub lacks, 41 odd groups, 29 GitHub-only
     cards, 144 differences.
   - The differences are mostly harmless number formats, such as `001/005` vs `1` for Futsal and the
     trainer kits.
   - New sets were Delta Reign (141) and Trading Card Game Classic (102).
7. **Left out:** sealed, code cards, accessories. Nothing is ever deleted (`syncToFirestore()` never
   drops a card). GitHub cards TCGplayer doesn't list stay as they are.

**Why TCGplayer leads:** GitHub is days behind on new sets and never has whole kinds of cards. It had
180 Prismatic Evolutions cards to TCGplayer's 347, and lacks Prize Pack, Jumbo, League and WCD.

### English promo review (`registry/pokemon-review`)

Promo and special groups go through the same Needs Review board as Riftbound's placements
(see [riftbound.md §5 "Needs Review placements"](./riftbound.md#needs-review-placements)), via
`reviewTcgplayerPromos('pokemon', …)`. Pokémon's review lives in its **own doc**,
`registry/pokemon-review` (`{ placements, completedReviews, baseline }`), not in `registry/main`:
that is one Firestore doc with a 1 MiB cap (~311 bytes per placement) and Pokémon has ~6.5k promo
products.
- The first run recorded the existing promos as accepted by id only (`baseline`); only promos
  TCGplayer adds after that are reviewed.
- `lib/api/review.ts` says where each game's review lives (`REVIEW_DOCS`, mirrored in
  `catalog-sync.mjs`: Pokémon and One Piece have their own docs; Lorcana and Riftbound use
  `registry/main`).
- `GET /api/set-registry/placements?game=pokemon` returns the review with Pokémon's sets
  (the `catalog_meta` set list plus custom sets).
- Review cards carry `fromReview: true`, so Admin Catalog edits them through their review record.

### Japanese: `downloadPokemonJapanese()` + `scripts/lib/pokemon-jp.mjs`

- Reads every group of category 85 (~458), one CSV each, 20 at a time with retries. It aborts if more
  than 10% fail, and keeps a failed set's existing cards and set-list entry.
- **Single or sealed:** a row is a card if it has a number or a rarity, or its name doesn't match
  the `SEALED` regex (`isSingleRow()`). Rows recognised as sealed are hidden (2 today).
- **The card:** `jpCard()` keeps TCGplayer's **English** names (so search works unchanged), cleaned
  by `cleanJpCardName()` of number tails like "- 001/172" and "-GX" spacing.
- **Release dates:** a release date shared by ≥10 groups is a TCGplayer placeholder
  (`placeholderDates()`). Those sets get no date and land in "Promos & Special".

## 6. Prices

### Raw (ungraded)

- **Source of truth:** tcgcsv, one row per printing (`subTypeName`). `classifySubtype()` maps "1st
  Edition Holofoil", "Unlimited", "Reverse Holofoil" … to `{edition, finish}`. A row with no subtype
  is a weak "normal", used only when nothing better prices the card.
- **Plain beats variant:** `addPriceRow()` never lets a "(…)" variant product overwrite a printing
  the plain product prices.
- **Copies (rule 40):** `copyPrice()` / `nearMintPrice()` (`lib/pricing.ts`, via `variantPrice()`)
  price exactly the copy's printing. A printing TCGplayer doesn't price returns 0 rather than
  borrowing another. Raw copies are discounted by `CONDITION_MULTIPLIER`.
- **No price today:** a rebuilt `tcg-` / `jp-` card keeps its last price (`keepLastPrices()`). GitHub
  cards in a set whose TCGplayer group failed are left out of that run, so they keep today's prices.
- **English backup layers** (`scripts/lib/price-fallback.mjs` `fillPokemonPriceGaps()`):
  - Only GitHub-id cards that are still unpriced get looked up: pokemontcg.io (by our id, batches of
    40), then tcgdex (its TCGplayer block, else Cardmarket trend, spike-guarded and converted EUR→USD
    at the ECB rate).
  - Data older than 45 days is ignored. Each gap is re-checked at most daily, up to 1,500 lookups or
    90 s per run, cached in `catalog_meta/pokemon-price-backup`.
  - Tags: `priceSource: 'tcgplayer-backup'` (10 cards) or `'cardmarket'` (24 cards, shown as Est.).
    `syncToFirestore()`'s `fieldDefaults: { priceSource: '' }` resets the tag once TCGplayer prices
    the card again, without rewriting every other doc.
  - `cardmarket` estimates are left out of price history (exchange-rate moves would look like price
    changes). Cardmarket's normal/holo split is unreliable for single-print rarities, so those take
    the higher of the two.
  - The cache keeps "nothing found" only when both sources answered; bump `CACHE_VERSION` when the
    rules change.
  - Backup prices fill only `marketPrice` / `marketPriceFoil`, never `variantPrices`.
- **Stagnant (rule 42):**
  - Hand prices (`priceSource: 'manual'`, 9 English cards) survive every sync.
  - PriceCharting's ungraded price (`livePriceFromPriceCharting()`) applies only to cards
    `stagnantReason()` flags. A card with a TCGplayer product id (every `jp-` and `tcg-` card, and
    every linked GitHub card) is never flagged.
- **Unpriced:**
  - English: ~280 cards, mostly Promo (226).
  - Japanese: 3,392 (11%), mostly unrated rows (1,855), then Common (547) and Promo (204).

### Graded (PriceCharting)

- **Matching:** the daily job (`scripts/pricecharting-sync.mjs`, 10:30 UTC) matches by TCGplayer id
  via `productIdOf()`:
  - English: `tcgProductId` (saved since 2026-11-18), else `tcg-{n}`.
  - Japanese: `jp-{n}`.
- **Backup match:** set + name + number (`backupMatch()`) is on for both catalogs (self-check
  2026-11-21: English 7 wrong of 11,530, Japanese 3 of 11,829).
- **Versions:** "[1st Edition]", "[Shadowless]" and "[Reverse Holo]" are kept per card
  (`gradedVariantKey()`), so a 1st Edition slab uses the 1st Edition price. Base Set's
  1st Edition/Shadowless rows, filed under TCGplayer's Shadowless product, are joined by set + name + number.
- **Coverage:** 22,684 English and 16,733 Japanese cards (2026-12-14).
- **Display:** shown only while `GRADED_PRICES=on`, always with the citation (rule 39).

### Price history

`price_history/pokemon` and `price_history/pokemon-jp`. A day's tuple gains a fifth element (the
card's `variantPrices`) only when `[m, mf]` can't express a printing: another edition, or holo + reverse
(`historyNeedsVariants()`). Graded history: `graded_history/{catalog}`.

- `scripts/fix-vintage-history.mjs` is a one-off from the editions fix (2026-10-26): it removes the
  inflated pre-fix history entries of the affected vintage cards (whose regular price had been the
  1st Edition one). Dry run by default, `--apply` to write; idempotent.
- **Known upstream oddities, left as TCGplayer reports them:** Base Set 1st Edition Charizard's
  `1st:holofoil` is a $100,000 listing (TCGplayer reports no market price and the mid-price fallback
  picks the listing); Team Rocket Dark Charizard's 1st Edition "market" price is stale (~$75 while
  listings start near $1,000).

## 7. Images

- **English:**
  - GitHub cards use `images.pokemontcg.io/{set}/{n}_hires.png`. `cardImage()` sends tiles through
    the wsrv.nl proxy (WebP, sized) and the full view to the original.
  - The newest GitHub sets (Ascended Heroes, 30th Celebration, Perfect Order, Chaos Rising, Pitch
    Black) use `images.scrydex.com`. `cardImage()` has no case for it, so grids load full size.
  - `tcg-` cards use TCGplayer's `_in_1000x1000.jpg`, swapped to `200w` / `in_400x400` per size.
  - 968 cards have no image (World Championship Decks 328, White Flare 149, Black Bolt 76 patterns,
    trainer kits). The last sync counted 1,064 broken images.
- **Japanese:** TCGplayer only. `jpImageUrl()` leaves the URL empty when `imageCount` is 0. There are
  no per-sync image checks (`checkImages: false`). 2,538 cards have no photo, mostly new pattern
  products (SV2a 152, White Flare 152, Black Bolt 151) and older decks and collections.
- Missing images render `NO_CARD_IMAGE` (`lib/cardImage.ts`, a parchment card back).

## 8. Sync and operations

- **Schedule:** `vercel.json` crons call `/api/cron/sync-prices` at 16:00 and 21:15 UTC.
  `.github/workflows/sync-prices.yml` is the backup at 09:00 and 21:00 UTC. The route runs
  `runPokemonSync()` and `runPokemonJapaneseSync({ minIntervalHours: 20 })` in parallel with the other
  games (`maxDuration` 300 s).
- **By hand:** `npm run download-cards -- --only pokemon` / `--only pokemon-jp`, or the staff portal
  Sync buttons (`app/api/sync/pokemon{,-jp}/route.ts` → `sync.ts`). English can outrun a Vercel
  function limit, and the local command is its reliable fallback.
- **Guards:**
  - Partial-list aborts: <100 GitHub sets, <150 TCGplayer groups, >10% failed CSVs.
  - A failed GitHub set file skips its TCGplayer groups. While any set is unavailable, unlinked
    numbered products are held back (`heldBackProducts`) so they can't become permanent duplicates.
  - A failed group leaves its GitHub set's prices as they were (`stalePriceSets`).
  - Never delete; keep the last price.
- **After a sync:** the English sync drops both set caches (`invalidatePokemonSetsCache`,
  `invalidateSetsCache`, rule 15) and the catalog cache. It records `newSets`, `newRarities`
  (`findNewRarities()`), `newPlacements` and the source report in `sync_status/pokemon`. The Japanese
  sync records only `setCount` / `newSets`.
- **When it fails:** read `sync_status/{catalog}` on the Sync panel, then re-run locally. Before
  changing English matching, run `npm run pokemon-source-report -- --out report.json`. It is read-only,
  but it reads every catalog card.

## 9. Accuracy and tests

| Check | What it proves |
|---|---|
| `npm run test:pokemon-source` (`scripts/lib/pokemon-tcgplayer.test.mjs`, in CI) | Linking passes, name tolerance, special copies, id collisions, claimed sets, failed-source safety, keep-last-price |
| `npm run test:variants` (`scripts/lib/pokemon-variants.test.mjs`, in CI) | Subtype → edition/finish, plain-beats-variant, default edition, legacy fields, history needs |
| `npm run test:pricecharting` | `jp-` / `tcg-` id parsing, versions (1st Edition kept), matching |
| `npm run pokemon-source-report` | The whole English plan diffed against the live catalog, read-only. Run before any matching change |
| `sync_status/pokemon.sourceReport` | Every sync's GitHub-vs-TCGplayer differences (144 on 2026-12-14) |
| `npm run test:scan`, `test:realscans` | Scanner matching, including real Pokémon phone scans |

Both unit suites passed on 2026-12-13. Japanese has no source check. Its only protection is the
shared price/variant code and the 10% failure guard. Ratings: English ★★★★☆ (prices are per printing
and checked, but rarities on 8k `tcg-` cards are TCGplayer's coarse names). Japanese ★★★☆☆ (cards
right, prices and rarities thin in places).

## 10. Scanner

- **Supported for both** (`lib/scan/scanMatch.ts`, `server.ts`, `decide.ts`).
  - English reads `025/198`, `TG05/TG30`, `SVP 085`, regulation letters and Unown letters, and checks
    the set total against `printedTotal`.
  - Japanese reads the number + set mark (`SV4K`) or promo `388/SM-P`, plus the katakana name,
    translated by `lib/scan/pokemonJaNames.ts` (1,025 names, `scripts/gen-pokemon-ja-names.mjs`).
- **Picture AI:** DINOv2-small fingerprints every catalog photo (`index-pokemon` /
  `index-pokemon-jp`, refreshed by `scanner-index.yml` twice a day). Holo twins (the same art as holo
  and non-holo, Jungle/Fossil) are never added on the picture alone.
- **2026-11-08 test (30 per game):** English added 24 right / 0 wrong. Japanese added 20 right /
  0 wrong, but 10 of 30 were not found. Weak spots are unnumbered vintage Japanese cards, same-number
  cards across hundreds of Japanese sets, and English WCD/Deck Exclusive reprints with the same number.

## 11. Known gaps and ideas

- **Japanese unpriced cards never reach the stagnant tools.** `stagnantReason()` treats any card
  with a TCGplayer product id as live, and every `jp-` id has one. So 3,392 unpriced Japanese
  cards never get PriceCharting's ungraded price or a staff list entry. The same applies to English
  `tcg-` and linked cards, ~280 of them. Possible fix: count "has product id but no price for N days"
  as stagnant.
- **Japanese rarities don't sort.** Art Rare, Super Rare, Special Art Rare, Triple Rare, Character
  Rare, Kagayaku… aren't in `CARDEX_RARITY_ORDER`, so they all sort at the fallback. The Japanese sync
  also doesn't run `findNewRarities()`. Fix: add the Japanese ladder with its own weights.
- **Same word, different card.** "Ultra Rare" and "Hyper Rare" mean different tiers in the English and
  Japanese catalogs, and English `tcg-` cards use TCGplayer's coarse "Ultra Rare" (319 cards, any ex/V/GX)
  next to GitHub's SV-specific "Ultra Rare". Filters and badges by rarity name mislead across them.
  Consider per-catalog labels (`RARITY_LABELS_BY_GAME` has no `pokemon-jp` key).
- **34% of Japanese cards have no rarity.** Most are genuine (unmarked high-class-pack commons, start
  decks, promos), but the UI can't tell "unmarked" from "unknown".
- **Japanese has no check source.** A TCGplayer listing error goes straight in. A second source such as
  tcgdex's Japanese data or the official card database would catch wrong numbers and names.
- **Japanese mirror holos are separate cards** while English reverse holos are a finish. Collectors
  switching languages see two models, and Cardex completion counts each mirror as a card.
- **No `tcgProductId` field on Japanese cards.** The scorecard reports 0%, and anything reading the field
  rather than `productIdOf()` misses them.
- **scrydex images aren't resized** (852 cards). Add a `cardImage()` case or proxy them.
- **Backup prices skip `variantPrices`**, so a backup-priced card has no edition or finish picker
  prices.
- **Base Set 1st Edition Charizard shows $100,000** (a lone listing via the mid-price fallback). A
  sanity cap or a hand price would fix it.
- **`Secret Anniversary Rare`** is in `CARDEX_RARITY_ORDER` for the 30th Celebration RGB Mews, but
  no live card carries it and 0 rarity overrides exist, so the correction it describes isn't in force.

## 12. Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-08-04 | English catalog moved to Firestore (GitHub pokemon-tcg-data cards, tcgcsv prices) | Shared catalog |
| 2026-10-25 | Gap-only backup prices (pokemontcg.io → tcgdex/Cardmarket); all Pokémon sets matched (`pokemon-groups.mjs`) | ~60 sets had no TCGplayer price; fill gaps without re-pricing |
| 2026-10-26 | Editions × finishes in `variantPrices`; Japanese catalog from TCGplayer category 85 | Vintage cards showed 1st Edition prices (Jungle Snorlax $445 vs $164); Japanese collectors |
| 2026-11-06 | TCGplayer becomes the English primary source; GitHub the check; ids never change (rule 34) | GitHub lagged new sets and lacked ~8k cards (patterns, Prize Pack, WCD) |
| 2026-11-06 | English promos reviewed in their own doc `registry/pokemon-review` | ~6.5k promos would overflow `registry/main` (1 MiB) |
| 2026-11-08 | Sync twice a day after tcgcsv publishes; Japanese at most daily | tcgcsv updates once a day |
| 2026-11-10 | Picture AI scanner; Japanese names translated | Text alone failed on Japanese and vintage |
| 2026-11-13 | `printedTotal` kept on sets | Scanner matches "/105" on Neo Destiny-style sets |
| 2026-11-18 | English sync saves `tcgProductId` | PriceCharting graded coverage 2,375 → ~22k |
| 2026-11-19 | Graded versions (1st Edition / Shadowless / Reverse) | A 1st Edition slab showed the raw price |
| 2026-11-24 | PriceCharting ungraded price for stagnant cards | Cards nothing else prices |
| 2026-11-25 | `tcg-` / `jp-` cards keep their last price; failed sources never zero prices | A missing feed row wrote $0 |
| 2026-12-01 | Vercel Cron becomes the main scheduler, GitHub Actions the backup | GitHub ran schedules hours late |
| 2026-12-16 | A ball / energy **pattern** product always counts as a reverse holo when it fills a printing the plain card lacks (`isPatternProduct`); printings sold but unpriced are kept as `unpricedPrintings` and offered as "no price" | Prismatic Evolutions / Black Bolt file patterns as "Holofoil": ~150 plain commons showed a Holo priced as the pattern (Eevee 074: $1.33); Base Set 1st Edition Mewtwo couldn't be logged |

## 13. Where the code lives

| File | What it does |
|---|---|
| `scripts/lib/pokemon-tcgplayer.mjs` | English build: `buildPokemonCatalog()`, `matchGroupsToSets()`, `namesAgree()`, `resolveIdCollisions()`, `isNumberedSet()`, `tcgSeries()` |
| `scripts/lib/pokemon-groups.mjs` | Last-resort TCGplayer group → GitHub set aliases |
| `scripts/lib/pokemon-variants.mjs` | Editions × finishes, `classifySubtype()`, `legacyFields()`, `keepLastPrices()`, `historyNeedsVariants()` (shared with `lib/pricing.ts`) |
| `scripts/lib/pokemon-jp.mjs` | Japanese build: `isSingleRow()`, `jpCard()`, `jpSetMeta()`, `placeholderDates()` |
| `scripts/lib/price-fallback.mjs` | English backup prices, `fillPokemonPriceGaps()` |
| `scripts/lib/catalog-sync.mjs` | `planPokemonCatalog()`, `downloadPokemon()`, `downloadPokemonJapanese()`, `syncToFirestore()` |
| `scripts/pokemon-source-report.mjs` | Read-only English plan vs live catalog |
| `app/api/sync/pokemon{,-jp}/{route,sync}.ts`, `app/api/cron/sync-prices/route.ts`, `vercel.json`, `.github/workflows/sync-prices.yml` | Sync entry points and schedule |
| `lib/api/pokemon.ts`, `lib/api/catalog.ts` (`CARDEX_RARITY_ORDER`), `lib/utils.ts` (`POKEMON_RARITY_LABELS`) | Search, sets, rarity order and labels |
| `components/pages/CardexPage.tsx` (`buildPokemonGroups()`) | Cardex era grouping, both catalogs |
| `lib/pricing.ts`, `scripts/lib/pricecharting.mjs`, `scripts/lib/stagnant.mjs` | Copy pricing, graded matching, stagnant rules |
| `lib/scan/scanMatch.ts`, `lib/scan/pokemonJaNames.ts` | Scanner text matching, Japanese names |
